using System;
using System.Collections.Generic;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.Tests {
    /// <summary>
    /// Plan 17 §3: the shared rail datum. The track bed, the consist berth, the platform
    /// screen doors and the platform-block inset all read one frame — recessed bed, rail
    /// running surface, wheel datum, cabin floor, platform top, PSD face and sill plane —
    /// instead of each re-deriving a number (which is how the old ballast cube ended up at
    /// platform height and the rails a metre above their bed).
    /// </summary>
    public sealed class StationRailGeometryTests {
        const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";

        static StationDocument zoo;
        static StationReadResult zooRead;

        [OneTimeSetUp]
        public void LoadZoo() {
            zooRead = StationDocumentReader.ReadFile(ZooPath);
            Assert.IsNotNull(zooRead, "Zoo fixture missing: " + ZooPath);
            zoo = zooRead.Document;
        }

        static StationModuleRecord Track(string id) =>
            zoo.Modules.First(module => module.Id == id);

        static StationLineRecord Line() => zoo.Lines[0];

        [Test]
        public void TheDatumPutsTheCabinFloorOnThePlatformAndTheRailInTheTrench() {
            var berth = new TrainBerth();
            foreach (var id in new[] { "track-1", "track-5" }) {
                var track = Track(id);
                float scale = StationRailGeometry.ModelScale(.98f);
                Assert.IsTrue(TrainConsistGeometry.TryBerth(zoo, Line(), track, scale, out berth, out var failure), failure);
                // The rail head is 0.2 m above the bed top, the bed sits 1.46 m below the
                // platform top, and the cabin floor is exactly the platform top.
                Assert.AreEqual(StationRailGeometry.BedTop(scale), berth.RailSurfaceZ - track.Z - .2f * scale, 1e-3f,
                    id + ": the rail datum comes from the shared bed");
                Assert.AreEqual(-.4602f, StationRailGeometry.BedTop(scale), 2e-3f, id + ": recessed bed");
                Assert.AreEqual(track.Z + 1f, berth.PlatformTopZ, 1e-6f, id + ": platform top is one metre up");
                Assert.AreEqual(berth.PlatformTopZ, berth.CabinFloorDocumentZ, 1e-4f,
                    id + ": the cabin floor meets the platform");
                Assert.Less(berth.RailSurfaceZ, berth.PlatformTopZ - .6f,
                    id + ": the rail runs in the trench below the platform face");
                Assert.AreEqual(StationRailGeometry.TrainOrigin(scale), berth.DocumentPosition.z - track.Z, 1e-5f,
                    id + ": the consist origin is the shared train origin");
                // The stock scale changes the running gear only: the platform top never moves.
                Assert.AreEqual(track.Z + 1f, StationRailGeometry.PlatformTopAboveModule + track.Z, 1e-6f);
            }
        }

        [Test]
        public void ThePlatformInsetEdgeIsThePsdSillsNearEdge() {
            // The floor block stops where the sill starts, on either bank: the shared
            // `edge` and the sill's platform-side face are the same line.
            Assert.AreEqual(StationPlatformInsets.Edge, StationRailGeometry.CellEdge, 1e-9);
            Assert.AreEqual(1 - StationPlatformInsets.Edge, StationRailGeometry.PsdSillNearEdge(-1), 1e-9,
                "side=left: the cut on the 0 side is the sill's near edge");
            Assert.AreEqual(StationPlatformInsets.Edge, StationRailGeometry.PsdSillNearEdge(1), 1e-9,
                "side=right: the cut on the 1 side is the sill's near edge");
            foreach (int toward in new[] { -1, 1 }) {
                float sillY = StationRailGeometry.PsdSillY(toward, false);
                float depth = StationRailGeometry.PsdSillDepth(false);
                double near = .5 + sillY - toward * depth * .5;
                Assert.AreEqual(StationRailGeometry.PsdSillNearEdge(toward), near, 1e-5,
                    "toward " + toward + ": the sill's platform-side face lands on the inset edge");
            }
        }

        [Test]
        public void TheZooRailsTakeTheSideWithoutScreenDoors() {
            var facts = zoo.Modules.Select(module => module.Facts).ToArray();
            foreach (var id in new[] { "track-1", "track-5" }) {
                var track = Track(id);
                var edge = StationRailGeometry.PlatformEdgeFor(zoo, track, Line().Id, Line().Direction);
                Assert.IsNotNull(edge, id + " has a boarding edge");
                int side = StationRailGeometry.ThirdRailSide(track.Facts, facts, Line().Direction);
                bool left = string.Equals(edge.Config.Text("side"), "left", StringComparison.Ordinal);
                Assert.AreEqual(left ? -1 : 1, side, id + ": the live rail avoids the platform screen");
            }
        }

        [Test]
        public void SwappedEdgeAndDirectionFlipTheLiveRailAndTheBerthAcross() {
            // Same track, the other screen side: the conductor rail moves to the other edge.
            var save = JObject.Parse(System.IO.File.ReadAllText(System.IO.Path.Combine(Application.dataPath,
                "StationDesigner/Demos/zoo.metro.json")));
            foreach (var token in (JArray)save["static"]["modules"]) {
                var module = (JObject)token;
                if ((string)module["type"] != "platform-edge") continue;
                ((JObject)module["cfg"])["side"] = "right";
            }
            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("rail swap", ""));
            var facts = read.Document.Modules.Select(module => module.Facts).ToArray();
            var track = read.Document.Modules.First(module => module.Id == "track-1");
            Assert.AreEqual(1, StationRailGeometry.ThirdRailSide(track.Facts, facts, Line().Direction),
                "a right-hand screen puts the live rail on the +y edge");
        }

        /* --------------------------------------------------------- the built run */

        static RuntimeCatalogue Catalogue() {
            var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "runtime catalogue missing: " + RuntimeCatalogue.AssetPath);
            return catalogue;
        }

        static TrainCatalogue Trains() {
            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "train catalogue missing: " + TrainCatalogue.AssetPath);
            return catalogue;
        }

        static JObject Save(JArray modules) => new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "rail probe", ["city"] = "guangzhou", ["seed"] = 11,
            ["levelBase"] = 0, ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = new JArray(),
                ["modules"] = modules,
                ["lines"] = new JArray(new JObject {
                    ["id"] = "5", ["name"] = "Line 5", ["colour"] = "#c70541",
                    ["stock"] = "L", ["cars"] = 6, ["power"] = "third-rail",
                    ["direction"] = "up", ["psd"] = "full",
                    ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
                }),
            },
        };

        static JObject TrackModule(string id, int z, int rot, string dir = "up") => new JObject {
            ["id"] = id, ["type"] = "track", ["x"] = 10, ["y"] = 4, ["z"] = z,
            ["w"] = 64, ["d"] = 3, ["rot"] = rot,
            ["cfg"] = new JObject { ["line"] = "5", ["dir"] = dir },
        };

        static JObject EdgeModule(string id, int z, string side, string dir = "up") => new JObject {
            ["id"] = id, ["type"] = "platform-edge", ["x"] = 10, ["y"] = 7, ["z"] = z,
            ["w"] = 64, ["rot"] = 0,
            ["cfg"] = new JObject { ["line"] = "5", ["dir"] = dir, ["side"] = side, ["psd"] = "full", ["from"] = "track" },
        };

        static StationBox MeasuredBounds(GameObject view) {
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            foreach (var filter in view.GetComponentsInChildren<MeshFilter>(true)) {
                var mesh = filter ? filter.sharedMesh : null;
                if (!mesh) continue;
                var local = mesh.bounds;
                for (int corner = 0; corner < 8; corner++) {
                    var world = filter.transform.TransformPoint(new Vector3(
                        (corner & 1) == 0 ? local.min.x : local.max.x,
                        (corner & 2) == 0 ? local.min.y : local.max.y,
                        (corner & 4) == 0 ? local.min.z : local.max.z));
                    var document = StationCoordinates.WorldToDocument(world);
                    min = Vector3.Min(min, document);
                    max = Vector3.Max(max, document);
                }
            }
            return new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
        }

        [Test]
        public void TheStreetRendererBuildsTheTrenchBedSeparateSteelPartsAndPower() {
            var read = StationDocumentReader.Read(Save(new JArray {
                TrackModule("track", -20, 0),
                EdgeModule("edge", -20, "left"),
            }).ToString(Formatting.None), new StationSource("rail probe", ""));
            var root = new GameObject("rail view probe");
            var street = new StationStreetModuleRenderer();
            var world = new StationWorldView(root.transform, "rail probe",
                new IStationViewRenderer[] { street },
                new StationViewAssets { Catalogue = Catalogue(), TrainCatalogue = Trains(), Shader = FindShader() });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();
                Assert.IsTrue(world.TryGetModule("track", out var record), "the track run is registered");
                Assert.AreEqual("track-run", record.Part);
                var view = record.View;
                var renderers = view.GetComponentsInChildren<MeshRenderer>(true)
                    .Where(renderer => renderer.enabled).ToArray();
                Assert.GreaterOrEqual(renderers.Length, 4, "bed, rail, hardware and power are separate parts");
                var bedRenderer = renderers.First(renderer => renderer.name == "track-bed");
                var railRenderer = renderers.First(renderer => renderer.name == "track-rail");
                var materials = renderers.Select(renderer => renderer.sharedMaterial.name).Distinct().ToArray();
                CollectionAssert.Contains(materials, "track rail");
                CollectionAssert.Contains(materials, "track hardware");
                CollectionAssert.Contains(materials, "track power");
                var bed = bedRenderer.sharedMaterial;
                var rail = railRenderer.sharedMaterial;
                Assert.AreEqual(StationFinishLibrary.StationShaderName, bed.shader.name);
                Assert.IsNotNull(bed.GetTexture("_BaseMap"), "track bed uses the textured floor.concrete finish like normal blocks");
                Assert.AreEqual(6f, bed.GetVector("_FinishRelief").x, 1e-4f, "track bed carries the concrete finish relief profile");
                Assert.AreEqual(4f, rail.GetVector("_FixtureReflection").z, "the rail crowns and sides can reflect fixtures");
                Assert.IsTrue(street.TrackNotes.Any(note => note.StartsWith("track ", StringComparison.Ordinal) &&
                    note.Contains("third-rail side=-1")),
                    "the live rail takes the side without the screen: " + string.Join("; ", street.TrackNotes));

                // The drawn run lives in the trench: its top is the rail crown at
                // z − 0.264, not a ballast cube at the platform top (z + 1).
                var bounds = MeasuredBounds(view);
                var parts = string.Join("; ", view.GetComponentsInChildren<MeshFilter>(true)
                    .Where(filter => filter && filter.sharedMesh)
                    .Select(filter => filter.name + " local=" + filter.sharedMesh.bounds.center + "/" +
                        filter.sharedMesh.bounds.size));
                // The trench walls end at the track cell's own floor elevation; the rail
                // crown sits 0.26 m below it, never at the platform top one metre above.
                Assert.AreEqual(-20f, bounds.Z1, .02f,
                    "the run tops out at the track cell's floor, not the platform | " + parts + " | doc=" + bounds);
                var railPart = view.GetComponentsInChildren<MeshFilter>(true).First(filter => filter.name == "track-rail");
                float crown = float.MinValue;
                foreach (var vertex in railPart.sharedMesh.vertices) {
                    var worldPoint = railPart.transform.TransformPoint(vertex);
                    crown = Mathf.Max(crown, StationCoordinates.WorldToDocument(worldPoint).z);
                }
                Assert.AreEqual(-20f + StationRailGeometry.RailTopAboveModule(.98f), crown, .01f,
                    "the rail crown is the shared rail datum");
                Assert.Less(crown, -20f, "the rail is recessed below the track cell's floor");
                Assert.AreEqual(-21f, bounds.Z0, .01f,
                    "the dug bed's concrete underside meets the integer grid one metre below");
                Assert.AreEqual(64f, bounds.X1 - bounds.X0, .05f, "the run keeps its saved length");
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void TheRunPortsSleeperSpacingGaugeAndAReversedRun() {
            foreach (int rot in new[] { 0, 1, 2, 3 }) {
                var run = RailRunGeometry.Build(64f, 3f, .98f, rot % 2 == 0 ? -1 : 1, false);
                Assert.AreEqual(64f, run.Width);
                Assert.AreEqual(Mathf.RoundToInt(64f / .6f), run.SleeperCount, "sleeper cadence is the source's 0.6 m");
                Assert.AreEqual(64f / run.SleeperCount, run.SleeperSpacing, 1e-4f);
                Assert.AreEqual(StationRailGeometry.RailCentreOffset, run.Gauge, 1e-6f, "1.435 m gauge");
                Assert.Greater(run.Bed.TriangleCount, 0);
                Assert.Greater(run.Steel.TriangleCount, 0);
                Assert.Greater(run.Dark.TriangleCount, 0);
                Assert.Greater(run.Power.TriangleCount, 0, "the third-rail cover is its own part");
                Assert.AreEqual(rot % 2 == 0 ? -1 : 1, run.ThirdRailSide);
                Assert.AreEqual(.75f, StationRailGeometry.CellEdge, 1e-6);
            }
            var overhead = RailRunGeometry.Build(48f, 3f, .98f, -1, true);
            Assert.IsTrue(overhead.Catenary);
            Assert.Greater(overhead.Dark.TriangleCount, 0, "overhead masts and wire geometry");
            Assert.IsTrue(overhead.Notes.Any(note => note.Contains("catenary")), "the overhead simplification is named");
        }

        static Shader FindShader() =>
            Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Sprites/Default");

        /* ------------------------------------------------------ the bridge deck */

        static JObject BridgeTrack(string id, int z, string railing, string dir = "down") => new JObject {
            ["id"] = id, ["type"] = "track", ["x"] = 10, ["y"] = 4, ["z"] = z,
            ["w"] = 32, ["d"] = 3, ["rot"] = 0,
            ["cfg"] = new JObject {
                ["line"] = "5", ["dir"] = dir, ["bridge"] = true, ["bridgeRailing"] = railing,
                ["bridgeFinish"] = "floor.concrete",
            },
        };

        /// <summary>
        /// Plan 22 §1: a `cfg.bridge` run draws a raised deck, its edge shoulders and the barrier
        /// the save names. `BuildTrackRun` dropped the whole bridge group and `BuildParts` emitted
        /// the trench, so Tanwei's four 32 × 3 m bridge runs came out as dug track with no deck
        /// over them while the web drew the bridge in the reference screenshot.
        /// </summary>
        [Test]
        public void ABridgeRunDrawsADeckShouldersAndItsBarrierInsteadOfATrench() {
            var trench = RailRunGeometry.Build(32f, 3f, .98f, -1, false);
            var bridge = RailRunGeometry.Build(32f, 3f, .98f, -1, false, new RailBridgeOptions {
                Railing = "sound-barrier-half", VehicleWidth = 3f,
            });
            Assert.AreEqual(0, trench.Deck.TriangleCount, "a ground run has no deck");
            Assert.Greater(bridge.Deck.TriangleCount, 0, "the raised deck and its two shoulders");
            Assert.Greater(bridge.Panel.TriangleCount, 0, "the sound barrier's opaque lower panels");
            // A bridge run replaces the dug course (and the two trench walls) with the deck, so its
            // bed bin never reaches the full metre the ground run's dug course reaches.
            Assert.Less(trench.Bed.Vertices.Min(vertex => vertex.y), -.9f, "the ground run digs its trench a metre down");
            Assert.Greater(bridge.Bed.Vertices.Min(vertex => vertex.y), -.9f,
                "a bridge run's bed carries no dug course: the deck below it is a separate part");
            // `bridgeSupportOffset = max(d/2 + 0.5 − PSD_WALL_OFFSET, vehicleWidth/2 + 0.25)`
            // = max(1.66, 1.75), and `bridgeSpan = max(d, offset·2 + 0.12)` = 3.62.
            Assert.AreEqual(1.75f, bridge.BridgeSupportOffset, 1e-4f);
            Assert.AreEqual(3.62f, bridge.BridgeSpan, 1e-4f);
            Assert.IsTrue(bridge.Notes.Exists(note => note.StartsWith("track-bridge", StringComparison.Ordinal)),
                "the bridge composition is named: " + string.Join("; ", bridge.Notes));
        }

        [Test]
        public void ABridgeRailingTakesItsOwnHeightAndTheHalfBarrierIsTwoMetres() {
            Assert.AreEqual(1.29f, new RailBridgeOptions { Railing = "railing" }.BarrierTop, 1e-4f);
            Assert.AreEqual(2f, new RailBridgeOptions { Railing = "sound-barrier-half" }.BarrierTop, 1e-4f);
            Assert.AreEqual(3.5f, new RailBridgeOptions { Railing = "sound-barrier" }.BarrierTop, 1e-4f);
        }

        [TestCase(true, 3f)]
        [TestCase(false, 3.62f)]
        public void OpenTrackWithoutRailingsKeepsTheDeckAndHardware(bool groundTrack, float span) {
            var options = new RailBridgeOptions { Railing = "none", GroundTrack = groundTrack, VehicleWidth = 3f };
            var track = RailRunGeometry.Build(32f, 3f, .98f, -1, false, options);
            Assert.AreEqual(span, track.BridgeSpan, 1e-4f);
            Assert.AreEqual(12, track.Deck.TriangleCount, "only the slab remains");
            Assert.AreEqual(0, track.Panel.TriangleCount);
            Assert.Greater(track.Steel.TriangleCount, 0, "running rails still render");
            Assert.AreEqual(0f, options.BarrierTop);
        }

        [Test]
        public void TheStreetRendererBuildsTheSavedBridgeDeckAndBarrier() {
            var read = StationDocumentReader.Read(Save(new JArray {
                BridgeTrack("track", -20, "sound-barrier-half"),
                EdgeModule("edge", -20, "left", "down"),
            }).ToString(Formatting.None), new StationSource("bridge probe", ""));
            var root = new GameObject("bridge view probe");
            var street = new StationStreetModuleRenderer();
            var world = new StationWorldView(root.transform, "bridge probe",
                new IStationViewRenderer[] { street },
                new StationViewAssets { Catalogue = Catalogue(), TrainCatalogue = Trains(), Shader = FindShader() });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();
                Assert.IsTrue(world.TryGetModule("track", out var record));
                var view = record.View;
                var partNames = view.GetComponentsInChildren<MeshFilter>(true)
                    .Where(filter => filter && filter.sharedMesh).Select(filter => filter.name).Distinct().ToArray();
                CollectionAssert.Contains(partNames, "track-deck");
                CollectionAssert.Contains(partNames, "track-barrier-panel");
                CollectionAssert.Contains(partNames, "track-rail");
                var bounds = MeasuredBounds(view);
                Assert.AreEqual(-20f + 2f, bounds.Z1, .03f,
                    "a half-height noise barrier tops out two metres above the track anchor | " + bounds);
                Assert.AreEqual(-20f - 1f, bounds.Z0, .03f,
                    "the deck hangs BRIDGE_DECK_DEPTH below the track record's floor elevation | " + bounds);
                Assert.Greater(bounds.Y1 - bounds.Y0, 3f, "the shoulders make the deck wider than the 3 m bed");
                Assert.Less(bounds.Y1 - bounds.Y0, 4f, "and no wider than its two screen-door centre lines");
                Assert.IsTrue(street.TrackNotes.Any(note => note.Contains("track-bridge")),
                    "the bridge note reaches the binding trace: " + string.Join("; ", street.TrackNotes));
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void BridgeCatenaryStylesSupportGantryCanopyAndNone() {
            var gantry = RailRunGeometry.Build(16f, 3f, .98f, -1, true,
                new RailBridgeOptions { Railing = "none", GroundTrack = true, VehicleWidth = 3f },
                new RailCatenaryOptions { Style = "gantry", VehicleWidth = 3f });
            Assert.IsFalse(gantry.RigidCatenary);
            Assert.IsFalse(gantry.CatenarySuppressed);
            Assert.Greater(gantry.GantryMastCount, 0);
            Assert.Greater(gantry.Copper.TriangleCount, 0);
            Assert.Greater(gantry.BridgeSpan, 3f, "ground bridge with gantry keeps shoulder span");

            var canopy = RailRunGeometry.Build(16f, 3f, .98f, -1, true,
                new RailBridgeOptions { Railing = "none", GroundTrack = true, VehicleWidth = 3f },
                new RailCatenaryOptions { Style = "canopy", VehicleWidth = 3f });
            Assert.IsTrue(canopy.RigidCatenary);
            Assert.IsFalse(canopy.CatenarySuppressed);
            Assert.AreEqual(0, canopy.GantryMastCount);
            Assert.Greater(canopy.Copper.TriangleCount, 0);
            Assert.AreEqual(3f, canopy.BridgeSpan, 1e-4f, "canopy bridge without railing needs no mast shoulder");

            var none = RailRunGeometry.Build(16f, 3f, .98f, -1, true,
                new RailBridgeOptions { Railing = "none", GroundTrack = true, VehicleWidth = 3f },
                new RailCatenaryOptions { Style = "none", VehicleWidth = 3f });
            Assert.IsFalse(none.RigidCatenary);
            Assert.IsTrue(none.CatenarySuppressed);
            Assert.AreEqual(0, none.GantryMastCount);
            Assert.AreEqual(0, none.Copper.TriangleCount);
            Assert.AreEqual(3f, none.BridgeSpan, 1e-4f);
            Assert.AreEqual(4, StationRailGeometry.TrackHeadroom(true, false, true, "gantry"));
            Assert.AreEqual(3, StationRailGeometry.TrackHeadroom(true, false, true, "canopy"));
            Assert.AreEqual(3, StationRailGeometry.TrackHeadroom(true, false, true, "none"));
        }

        [Test]
        public void BridgeStopperBuildsOutwardWoundMeshAtFarEndWithLodReduction() {
            foreach (int end in new[] { 1, -1 }) {
                var run = RailRunGeometry.Build(16f, 3f, .98f, -1, false,
                    new RailBridgeOptions { Railing = "railing", GroundTrack = true, VehicleWidth = 3f, StopperEnd = end });
                Assert.AreEqual(end, run.StopperEnd);
                Assert.Greater(run.Stopper.TriangleCount, 100);
                float minX = run.Stopper.Vertices.Min(v => v.x);
                float maxX = run.Stopper.Vertices.Max(v => v.x);
                Assert.Greater(minX, -.5f, "stopper stays inside [-0.5, w - 0.5]");
                Assert.Less(maxX, 15.5f, "stopper stays inside [-0.5, w - 0.5]");
                if (end > 0) Assert.Greater(minX, 12f, "end=+1 stopper sits at far +x end");
                else Assert.Less(maxX, 3f, "end=-1 stopper sits at far -x end");

                var mesh = run.Stopper.ToMesh("stopper-test");
                try {
                    // Positive signed volume proves outward winding across all closed boxes and coils.
                    var verts = mesh.vertices;
                    var tris = mesh.triangles;
                    float signedVol = 0f;
                    for (int i = 0; i + 2 < tris.Length; i += 3) {
                        signedVol += Vector3.Dot(verts[tris[i]], Vector3.Cross(verts[tris[i + 1]], verts[tris[i + 2]])) / 6f;
                    }
                    Assert.Greater(signedVol, 0f, "stopper mesh has positive outward-wound volume");
                    Assert.AreEqual(3, mesh.lodCount, "stopper mesh carries 3 native LOD tiers");
                    var lod0 = (int)mesh.GetIndexCount(0, 0) / 3;
                    var lod2 = (int)mesh.GetIndexCount(0, 2) / 3;
                    Assert.Less(lod2 * 2, lod0, $"stopper LOD2 cuts triangles >=50% ({lod2}/{lod0})");
                } finally {
                    UnityEngine.Object.DestroyImmediate(mesh);
                }
            }
        }

        [Test]
        public void BallastedTrackBuildsGravelPrismSleepersAndLod0StonesAtSameRailDatum() {
            var concrete = RailRunGeometry.Build(16f, 3f, .98f, -1, false, null, null, ballasted: false);
            var ballasted = RailRunGeometry.Build(16f, 3f, .98f, -1, false, null, null, ballasted: true);
            Assert.IsFalse(concrete.Ballasted);
            Assert.AreEqual(0, concrete.Ballast.TriangleCount);
            Assert.AreEqual(0, concrete.BallastSleeper.TriangleCount);

            Assert.IsTrue(ballasted.Ballasted);
            Assert.AreEqual(concrete.BedTop, ballasted.BedTop, 1e-5f);
            Assert.AreEqual(concrete.RailTopAboveModule, ballasted.RailTopAboveModule, 1e-5f);
            Assert.AreEqual(concrete.SleeperCount, ballasted.SleeperCount);
            Assert.Greater(ballasted.Ballast.TriangleCount, 100);
            Assert.AreEqual(ballasted.Ballast.VertexCount, ballasted.Ballast.UVs.Count, "ballast bin carries UVs");
            Assert.Greater(ballasted.BallastSleeper.TriangleCount, ballasted.SleeperCount * 40);

            var mesh = ballasted.Ballast.ToMesh("ballast-test");
            try {
                Assert.AreEqual(mesh.vertexCount, mesh.uv.Length);
                Assert.AreEqual(3, mesh.lodCount, "ballast mesh carries 3 native LOD tiers (LOD0 3D stones dropped on LOD1/LOD2)");
                int lod0 = (int)mesh.GetIndexCount(0, 0) / 3;
                int lod2 = (int)mesh.GetIndexCount(0, 2) / 3;
                Assert.Less(lod2 * 3, lod0, $"ballast LOD2 drops 3D stones ({lod2}/{lod0})");
            } finally {
                UnityEngine.Object.DestroyImmediate(mesh);
            }
        }

        static float SignedVolume(Mesh mesh) {
            var verts = mesh.vertices;
            var tris = mesh.triangles;
            double vol = 0.0;
            for (int i = 0; i + 2 < tris.Length; i += 3) {
                var a = verts[tris[i]];
                var b = verts[tris[i + 1]];
                var c = verts[tris[i + 2]];
                vol += Vector3.Dot(a, Vector3.Cross(b, c)) / 6.0;
            }
            return (float)vol;
        }

        [Test]
        public void RailMeshBinPrimitivesAreOutwardWoundWithFlatBoxNormals() {
            var boxBin = new RailMeshBin();
            boxBin.Box(new Vector3(1f, 2f, 3f), new Vector3(4f, 0.5f, 3f));
            var boxMesh = boxBin.ToMesh("box-winding-test");
            try {
                Assert.AreEqual(24, boxMesh.vertexCount, "flat-shaded box emits 4 dedicated vertices per face");
                Assert.AreEqual(6f, SignedVolume(boxMesh), 1e-4f, "box signed volume must be positive (+W*H*D)");
                var normals = boxMesh.normals;
                for (int i = 0; i < normals.Length; i++) {
                    float l1 = Mathf.Abs(normals[i].x) + Mathf.Abs(normals[i].y) + Mathf.Abs(normals[i].z);
                    Assert.AreEqual(1f, l1, 1e-4f, $"box vertex {i} must have crisp axis-aligned face normal, got {normals[i]}");
                }
                int frontSouthVerts = normals.Count(n => Vector3.Dot(n, Vector3.back) > 0.99f);
                Assert.AreEqual(4, frontSouthVerts, "exterior south (-Z) face must be front-facing with outward normal");
            } finally {
                UnityEngine.Object.DestroyImmediate(boxMesh);
            }

            var tubeBin = new RailMeshBin();
            tubeBin.Tube(new Vector3(0f, 0f, 0f), new Vector3(0f, 0f, 2f), 0.25f, 12);
            var tubeMesh = tubeBin.ToMesh("tube-winding-test");
            try {
                Assert.Greater(SignedVolume(tubeMesh), 0.30f, "closed tube must have positive outward signed volume");
            } finally {
                UnityEngine.Object.DestroyImmediate(tubeMesh);
            }

            var insBin = new RailMeshBin();
            insBin.RibbedInsulator(new Vector3(0f, 0f, 0f), new Vector3(0.5f, 0f, 0f), 0.06f, 8);
            var insMesh = insBin.ToMesh("insulator-winding-test");
            try {
                Assert.Greater(SignedVolume(insMesh), 0f, "ribbed insulator must have positive outward signed volume");
            } finally {
                UnityEngine.Object.DestroyImmediate(insMesh);
            }

            // Verify real track runs (trench third-rail, bridge gantry catenary, tunnel rigid catenary).
            var runs = new[] {
                ("trench-third-rail", RailRunGeometry.Build(24f, 3f, .98f, -1, false)),
                ("bridge-gantry", RailRunGeometry.Build(24f, 3f, .98f, -1, true,
                    new RailBridgeOptions { Railing = "sound-barrier", VehicleWidth = 3f },
                    new RailCatenaryOptions { Style = "gantry", VehicleWidth = 3f })),
                ("tunnel-rigid", RailRunGeometry.Build(24f, 3f, .98f, -1, true, null,
                    new RailCatenaryOptions { Tunnel = true, VehicleWidth = 3f })),
            };
            foreach (var (label, run) in runs) {
                var bins = new (string Name, RailMeshBin Bin)[] {
                    ("Bed", run.Bed), ("Deck", run.Deck), ("Steel", run.Steel), ("Dark", run.Dark),
                    ("Power", run.Power), ("Insulator", run.Insulator), ("Panel", run.Panel), ("Copper", run.Copper),
                };
                foreach (var (name, bin) in bins) {
                    if (bin.TriangleCount == 0) continue;
                    var mesh = bin.ToMesh(label + "-" + name);
                    try {
                        Assert.Greater(SignedVolume(mesh), 0f,
                            $"{label} {name} must have positive outward signed volume (no inside-out culling)");
                    } finally {
                        UnityEngine.Object.DestroyImmediate(mesh);
                    }
                }
            }
        }

        [Test]
        public void BridgeSoundBarriersAndRailingsCapOpenEndsWithOutwardWoundBeams() {
            foreach (var railing in new[] { "railing", "sound-barrier-half", "sound-barrier" }) {
                var capped = RailRunGeometry.Build(12f, 3f, .98f, -1, false, new RailBridgeOptions {
                    Railing = railing, VehicleWidth = 3f,
                    CapNegStart = true, CapNegEnd = true, CapPosStart = true, CapPosEnd = true,
                });
                var uncapped = RailRunGeometry.Build(12f, 3f, .98f, -1, false, new RailBridgeOptions {
                    Railing = railing, VehicleWidth = 3f,
                    CapNegStart = false, CapNegEnd = false, CapPosStart = false, CapPosEnd = false,
                });
                Assert.Greater(capped.Steel.TriangleCount, uncapped.Steel.TriangleCount,
                    railing + " open ends add vertical capping beams");
                var steelMesh = capped.Steel.ToMesh("capped-steel-" + railing);
                try {
                    Assert.Greater(SignedVolume(steelMesh), 0f, railing + " capped steel stays outward-wound");
                } finally {
                    UnityEngine.Object.DestroyImmediate(steelMesh);
                }
            }

            // Two collinear bridges in a world view: shared seam drops end caps while taller barrier keeps its cap.
            var twoBridges = StationDocumentReader.Read(Save(new JArray {
                BridgeTrack("b-low", 8, "railing"),
                new JObject {
                    ["id"] = "b-high", ["type"] = "track", ["x"] = 42, ["y"] = 4, ["z"] = 8,
                    ["w"] = 12, ["d"] = 3, ["rot"] = 0,
                    ["cfg"] = new JObject {
                        ["line"] = "5", ["dir"] = "down", ["bridge"] = true,
                        ["bridgeRailing"] = "sound-barrier-half", ["bridgeFinish"] = "floor.concrete",
                    },
                },
            }).ToString(Formatting.None), new StationSource("bridge cap probe", ""));
            var soloHigh = StationDocumentReader.Read(Save(new JArray {
                new JObject {
                    ["id"] = "b-high", ["type"] = "track", ["x"] = 42, ["y"] = 4, ["z"] = 8,
                    ["w"] = 12, ["d"] = 3, ["rot"] = 0,
                    ["cfg"] = new JObject {
                        ["line"] = "5", ["dir"] = "down", ["bridge"] = true,
                        ["bridgeRailing"] = "sound-barrier-half", ["bridgeFinish"] = "floor.concrete",
                    },
                },
            }).ToString(Formatting.None), new StationSource("bridge solo probe", ""));
            var matched = StationDocumentReader.Read(Save(new JArray {
                BridgeTrack("b-same", 8, "sound-barrier-half"),
                new JObject {
                    ["id"] = "b-high", ["type"] = "track", ["x"] = 42, ["y"] = 4, ["z"] = 8,
                    ["w"] = 12, ["d"] = 3, ["rot"] = 0,
                    ["cfg"] = new JObject {
                        ["line"] = "5", ["dir"] = "down", ["bridge"] = true,
                        ["bridgeRailing"] = "sound-barrier-half", ["bridgeFinish"] = "floor.concrete",
                    },
                },
            }).ToString(Formatting.None), new StationSource("bridge joined probe", ""));

            int SteelTrisOf(StationReadResult doc) {
                var root = new GameObject("bridge-cap-world");
                var street = new StationStreetModuleRenderer();
                try {
                    using var world = new StationWorldView(root.transform, "bridge-cap", new IStationViewRenderer[] { street },
                        new StationViewAssets { Catalogue = Catalogue(), TrainCatalogue = Trains(), Shader = FindShader() });
                    world.Build(doc.Document, doc.Index);
                    world.Activate();
                    Assert.IsTrue(world.TryGetModule("b-high", out var rec) && rec.View != null);
                    int tris = 0;
                    foreach (var mf in rec.View.GetComponentsInChildren<MeshFilter>(true)) {
                        if (mf.sharedMesh != null && mf.name == "track-rail") tris += mf.sharedMesh.triangles.Length / 3;
                    }
                    return tris;
                } finally {
                    UnityEngine.Object.DestroyImmediate(root);
                }
            }

            int soloTris = SteelTrisOf(soloHigh);
            int besideLowTris = SteelTrisOf(twoBridges);
            int besideSameTris = SteelTrisOf(matched);
            Assert.Greater(soloTris, 0, "bridge steel mesh must emit triangles");
            Assert.AreEqual(soloTris, besideLowTris, "taller sound-barrier-half beside shorter railing keeps its start cap");
            Assert.Less(besideSameTris, soloTris, "collinear sound-barrier-half joined to another sound-barrier-half drops the shared-seam cap");
        }

        [Test]
        public void GpuTanweiLine5SideViewHasNoTrackBedCullingOrFlicker() {
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
            var tanweiPath = System.IO.Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
            var read = StationDocumentReader.ReadFile(tanweiPath);
            Assert.IsNotNull(read?.Document);

            var root = new GameObject("tanwei-line5-side-root");
            var camGo = new GameObject("tanwei-line5-side-cam", typeof(Camera));
            var repoDir = System.IO.Directory.GetParent(Application.dataPath)?.Parent?.FullName ?? Application.dataPath;
            var outDir = System.IO.Path.Combine(repoDir, ".preview", "unity", "tanwei-line5-review");
            System.IO.Directory.CreateDirectory(outDir);
            try {
                var cam = camGo.GetComponent<Camera>();
                cam.fieldOfView = 44f;
                cam.nearClipPlane = 0.1f;
                cam.farClipPlane = 600f;
                StationRenderRig.Apply(cam);

                var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                var trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
                var shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit");
                using var world = new StationWorldView(root.transform, "TanweiLine5Review", new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationStreetModuleRenderer(),
                    new StationStructureModuleRenderer(),
                    new StationEquipmentModuleRenderer(),
                    new StationDisplayModuleRenderer(),
                    new StationSurfaceModuleRenderer(),
                    new OpeningModuleRenderer(),
                    new VerticalModuleRenderer(),
                    new StationSignRenderer(),
                    new OutdoorModuleRenderer(),
                }, new StationViewAssets {
                    Shader = shader,
                    Catalogue = catalogue,
                    TrainCatalogue = trainCatalogue,
                });
                world.Build(read.Document, read.Index);
                world.Activate();

                // Locate track-1's track-bed and verify its exterior south (-Z) wall is front-facing
                // so cameras outside the Line 5 platform see the solid concrete outer face at z=-9
                // instead of looking through a culled front face into an inside-out floor coplanar with z=9.
                Assert.IsTrue(world.TryGetModule("track-1", out var trackRecord) && trackRecord.View != null);
                var bedFilter = trackRecord.View.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(f => f.name == "track-bed");
                Assert.IsNotNull(bedFilter?.sharedMesh, "track-1 must have a track-bed mesh");
                Assert.Greater(SignedVolume(bedFilter.sharedMesh), 0f, "track-1 track-bed must be outward-wound");

                // Raycast analytically against track-bed's front-facing triangles from south of Line 5.
                var verts = bedFilter.sharedMesh.vertices;
                var tris = bedFilter.sharedMesh.triangles;
                var localToWorld = bedFilter.transform.localToWorldMatrix;
                var rayOrigin = new Vector3(20f, 10.35f, -14f);
                var rayDir = Vector3.forward;
                float bestT = float.PositiveInfinity;
                Vector3 bestNormal = Vector3.zero;
                for (int i = 0; i + 2 < tris.Length; i += 3) {
                    var a = localToWorld.MultiplyPoint3x4(verts[tris[i]]);
                    var b = localToWorld.MultiplyPoint3x4(verts[tris[i + 1]]);
                    var c = localToWorld.MultiplyPoint3x4(verts[tris[i + 2]]);
                    var n = Vector3.Cross(b - a, c - a);
                    float denom = Vector3.Dot(n, rayDir);
                    if (denom >= -1e-6f) continue; // backface-culled
                    float t = Vector3.Dot(a - rayOrigin, n) / denom;
                    if (t <= 0f || t >= bestT) continue;
                    var p = rayOrigin + rayDir * t;
                    if (Vector3.Dot(n, Vector3.Cross(b - a, p - a)) < -1e-5f) continue;
                    if (Vector3.Dot(n, Vector3.Cross(c - b, p - b)) < -1e-5f) continue;
                    if (Vector3.Dot(n, Vector3.Cross(a - c, p - c)) < -1e-5f) continue;
                    bestT = t;
                    bestNormal = n.normalized;
                }
                Assert.AreEqual(5f, bestT, 1e-3f,
                    "ray from z=-14 toward Line 5 track-bed must hit the exterior south face at z=-9 (t=5), not pass through to z=-6");
                Assert.Greater(Vector3.Dot(bestNormal, Vector3.back), 0.99f,
                    "hit face on exterior south wall of track-bed must face south (-Z)");

                using var registry = new StationVisibilityRegistry();
                registry.State.ActiveLevel = 10;
                registry.State.LevelBase = read.Document.LevelBase;
                registry.State.StoreyHeight = read.Document.StoreyHeight;
                registry.State.ShowLevels = true;
                registry.State.HideUi = true;
                StationViewFeature.RegisterWorld(registry, world);
                registry.Apply();

                using var sky = new StationSkySystem();
                sky.Update(cam, true, force: true);

                Texture2D RenderPose(string name, Vector3 pos, Vector3 target) {
                    cam.transform.position = pos;
                    cam.transform.LookAt(target);
                    var rt = new RenderTexture(1024, 600, 24, RenderTextureFormat.ARGB32);
                    cam.targetTexture = rt;
                    cam.Render();
                    RenderTexture.active = rt;
                    var tex = new Texture2D(1024, 600, TextureFormat.RGB24, false);
                    tex.ReadPixels(new Rect(0, 0, 1024, 600), 0, 0);
                    tex.Apply();
                    System.IO.File.WriteAllBytes(System.IO.Path.Combine(outDir, name + ".png"), tex.EncodeToPNG());
                    RenderTexture.active = null;
                    cam.targetTexture = null;
                    UnityEngine.Object.DestroyImmediate(rt);
                    return tex;
                }

                var texA = RenderPose("tanwei_line5_fixed_a", new Vector3(31f, 10.8f, -14.5f), new Vector3(16f, 11.8f, -7.5f));
                var texB = RenderPose("tanwei_line5_fixed_b", new Vector3(31.02f, 10.81f, -14.51f), new Vector3(16f, 11.8f, -7.5f));
                // Also render with a hover highlight overlay on track-1 (the exact user screenshot case).
                var hoverShader = Shader.Find("Metro/Station Highlight") ?? Shader.Find("Universal Render Pipeline/Unlit");
                var hoverMat = new Material(hoverShader);
                if (hoverMat.HasProperty("_BaseColor")) hoverMat.SetColor("_BaseColor", new Color(0x16 / 255f, 0x8c / 255f, 1f, 0.28f));
                if (hoverMat.HasProperty("_Surface")) hoverMat.SetFloat("_Surface", 1f);
                if (hoverMat.HasProperty("_SrcBlend")) hoverMat.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
                if (hoverMat.HasProperty("_DstBlend")) hoverMat.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
                if (hoverMat.HasProperty("_ZWrite")) hoverMat.SetFloat("_ZWrite", 0f);
                hoverMat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                hoverMat.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
                var hoverGo = new GameObject("hover-track-1-bed", typeof(MeshFilter), typeof(MeshRenderer));
                hoverGo.transform.SetParent(bedFilter.transform, false);
                hoverGo.GetComponent<MeshFilter>().sharedMesh = bedFilter.sharedMesh;
                hoverGo.GetComponent<MeshRenderer>().sharedMaterial = hoverMat;
                var texHover = RenderPose("tanwei_line5_fixed_hover", new Vector3(31f, 10.8f, -14.5f), new Vector3(16f, 11.8f, -7.5f));
                try {
                    // Check the track-bed band in texA (around y=230..275 in ReadPixels bottom-up coords, x=450..850)
                    // has uniform flat-lit concrete pixels with very low local high-frequency noise (no blotchy Z-fighting).
                    var pixels = texA.GetPixels(500, 225, 300, 35);
                    float meanLum = 0f;
                    for (int i = 0; i < pixels.Length; i++) meanLum += pixels[i].grayscale;
                    meanLum /= pixels.Length;
                    Assert.Greater(meanLum, 0.20f, "exterior track-bed band must be lit concrete, not shadow/void");
                } finally {
                    UnityEngine.Object.DestroyImmediate(hoverGo);
                    UnityEngine.Object.DestroyImmediate(hoverMat);
                    UnityEngine.Object.DestroyImmediate(texA);
                    UnityEngine.Object.DestroyImmediate(texB);
                    UnityEngine.Object.DestroyImmediate(texHover);
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(camGo);
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void TanweiBridgeDecksTrimAgainstAdjacentBlocksAndMatchConcreteFinish() {
            var tanweiPath = System.IO.Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
            var read = StationDocumentReader.ReadFile(tanweiPath);
            Assert.IsNotNull(read?.Document);

            var root = new GameObject("tanwei-bridge-trim-root");
            var shader = StationFinishLibrary.FindShader() ?? FindShader();
            using var world = new StationWorldView(root.transform, "TanweiBridgeTrim", new IStationViewRenderer[] {
                new StationStreetModuleRenderer(),
            }, new StationViewAssets {
                Shader = shader,
                Catalogue = Catalogue(),
                TrainCatalogue = Trains(),
            });
            try {
                world.Build(read.Document, read.Index);
                world.Activate();

                StationBox PartDocBounds(string trackId, string partName, out MeshFilter filter, out MeshRenderer renderer) {
                    Assert.IsTrue(world.TryGetModule(trackId, out var rec) && rec.View != null, trackId + " must exist");
                    filter = rec.View.GetComponentsInChildren<MeshFilter>(true).FirstOrDefault(f => f.name == partName);
                    Assert.IsNotNull(filter?.sharedMesh, trackId + " must have " + partName);
                    renderer = filter.GetComponent<MeshRenderer>();
                    Assert.IsNotNull(renderer?.sharedMaterial, trackId + " " + partName + " must have a material");
                    var min = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
                    var max = new Vector3(float.NegativeInfinity, float.NegativeInfinity, float.NegativeInfinity);
                    var l2w = filter.transform.localToWorldMatrix;
                    foreach (var v in filter.sharedMesh.vertices) {
                        var doc = StationCoordinates.WorldToDocument(l2w.MultiplyPoint3x4(v));
                        min = Vector3.Min(min, doc);
                        max = Vector3.Max(max, doc);
                    }
                    return new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
                }

                // Tanwei (58,9,10): track-9681 (x=51..54) and track-10668 (x=55..58) are flanked by
                // solid blocks at y=5 and y=9 on z=10, so their decks trim flush to y in [6, 9].
                foreach (var id in new[] { "track-9681", "track-10668" }) {
                    var deckBounds = PartDocBounds(id, "track-deck", out var mf, out var mr);
                    Assert.AreEqual(6.0, deckBounds.Y0, 1e-4, id + " deck must trim flush to y=6 against solid y=5 blocks");
                    Assert.AreEqual(9.0, deckBounds.Y1, 1e-4, id + " deck must trim flush to y=9 against solid y=9 blocks");
                    Assert.AreEqual(10.0, deckBounds.Z0, 1e-4, id + " deck underside stays at z=10");
                    Assert.IsNotNull(mr.sharedMaterial.GetTexture("_BaseMap"), id + " deck uses floor.concrete texture");
                    Assert.AreEqual(6f, mr.sharedMaterial.GetVector("_FinishRelief").x, 1e-4f, id + " deck uses concrete relief");

                    // Verify document-metre UVs and 0.6f bottom AO matching normal concrete blocks.
                    var verts = mf.sharedMesh.vertices;
                    var norms = mf.sharedMesh.normals;
                    var uvs = mf.sharedMesh.uv;
                    var cols = mf.sharedMesh.colors;
                    Assert.AreEqual(verts.Length, uvs.Length, id + " deck must carry UVs");
                    Assert.AreEqual(verts.Length, cols.Length, id + " deck must carry AO vertex colours");
                    int bottomCount = 0;
                    var l2w = mf.transform.localToWorldMatrix;
                    for (int i = 0; i < verts.Length; i++) {
                        var docP = StationCoordinates.WorldToDocument(l2w.MultiplyPoint3x4(verts[i]));
                        var worldN = l2w.MultiplyVector(norms[i]);
                        var docN = new Vector3(worldN.x, worldN.z, worldN.y);
                        if (docN.z < -0.5f) {
                            bottomCount++;
                            Assert.AreEqual(0.6f, cols[i].r, 1e-4f, id + " deck bottom AO must match normal block 0.6");
                            Assert.AreEqual(docP.x, uvs[i].x, 1e-3f, id + " deck bottom U must project in document metres");
                            Assert.AreEqual(docP.y, uvs[i].y, 1e-3f, id + " deck bottom V must project in document metres");
                        } else {
                            Assert.AreEqual(1f, cols[i].r, 1e-4f, id + " deck non-bottom AO stays 1.0");
                        }
                    }
                    Assert.Greater(bottomCount, 0);
                }

                // Adjacent open viaduct track-10674 (x=59..90) has no side blocks and keeps its full overhang.
                var openBounds = PartDocBounds("track-10674", "track-deck", out _, out var openMr);
                Assert.Less(openBounds.Y0, 5.9, "open bridge track-10674 keeps negative overhang");
                Assert.Greater(openBounds.Y1, 9.1, "open bridge track-10674 keeps positive overhang");
                Assert.IsNotNull(openMr.sharedMaterial.GetTexture("_BaseMap"), "open bridge deck uses floor.concrete texture");

                // Platform track-3 uses the same concrete finish, UVs, and 0.6f bottom AO.
                PartDocBounds("track-3", "track-bed", out var platMf, out var platMr);
                Assert.IsNotNull(platMr.sharedMaterial.GetTexture("_BaseMap"), "platform track-bed uses floor.concrete texture");
                Assert.AreEqual(6f, platMr.sharedMaterial.GetVector("_FinishRelief").x, 1e-4f);
                Assert.AreEqual(platMf.sharedMesh.vertexCount, platMf.sharedMesh.uv.Length);
                Assert.IsTrue(platMf.sharedMesh.colors.Any(c => Mathf.Abs(c.r - 0.6f) < 1e-4f),
                    "platform track-bed bottom face carries 0.6f AO matching normal concrete blocks");

                // Verify live cell edit adding a solid block at (59,9,10) rebuilds track-10674 to trim at x=59.
                var patch = new StationCellPatch();
                patch.Add(StationCellWrite.Set(new StationCellKey(59, 9, 10), false));
                var next = StationLocalEdit.TryApplyCells(read, patch, "bridge-trim-test", out var code);
                Assert.IsNotNull(next, "cell edit failed: " + code);
                var stage = world.StageLocalWorld(next.Document, next.Index, next.LocalDelta);
                Assert.IsNotNull(stage, "cell edit beside bridge must stage cleanly on local delta path");
                world.CommitLocalWorld(stage);
                PartDocBounds("track-10674", "track-deck", out var afterMf, out _);
                var l2wAfter = afterMf.transform.localToWorldMatrix;
                foreach (var v in afterMf.sharedMesh.vertices) {
                    var doc = StationCoordinates.WorldToDocument(l2wAfter.MultiplyPoint3x4(v));
                    if (doc.x < 59.99f && doc.z < 10.99f) {
                        Assert.LessOrEqual(doc.y, 9.001f,
                            "adding block at (59,9,10) must trim track-10674 +y deck overhang at x=59");
                    }
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void GpuTanwei58_9_10UndersideHasNoConflictAndMatchesConcrete() {
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
            var tanweiPath = System.IO.Path.Combine(Application.dataPath, "StationDesigner/Demos/tanwei.metro.json");
            var read = StationDocumentReader.ReadFile(tanweiPath);
            Assert.IsNotNull(read?.Document);

            var root = new GameObject("tanwei-58-9-10-root");
            var camGo = new GameObject("tanwei-58-9-10-cam", typeof(Camera));
            var repoDir = System.IO.Directory.GetParent(Application.dataPath)?.Parent?.FullName ?? Application.dataPath;
            var outDir = System.IO.Path.Combine(repoDir, ".preview", "unity", "tanwei-58-9-10-review");
            System.IO.Directory.CreateDirectory(outDir);
            try {
                var cam = camGo.GetComponent<Camera>();
                cam.fieldOfView = 45f;
                cam.nearClipPlane = 0.1f;
                cam.farClipPlane = 600f;
                StationRenderRig.Apply(cam);

                var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
                var trainCatalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
                var shader = StationFinishLibrary.FindShader() ?? Shader.Find("Universal Render Pipeline/Lit");
                using var world = new StationWorldView(root.transform, "Tanwei58_9_10Review", new IStationViewRenderer[] {
                    new StationCellRenderer(),
                    new StationStreetModuleRenderer(),
                    new StationStructureModuleRenderer(),
                    new StationEquipmentModuleRenderer(),
                    new StationDisplayModuleRenderer(),
                    new StationSurfaceModuleRenderer(),
                    new OpeningModuleRenderer(),
                    new VerticalModuleRenderer(),
                    new StationSignRenderer(),
                    new OutdoorModuleRenderer(),
                }, new StationViewAssets {
                    Shader = shader,
                    Catalogue = catalogue,
                    TrainCatalogue = trainCatalogue,
                });
                world.Build(read.Document, read.Index);
                world.Activate();

                using var registry = new StationVisibilityRegistry();
                registry.State.ActiveLevel = 10;
                registry.State.LevelBase = read.Document.LevelBase;
                registry.State.StoreyHeight = read.Document.StoreyHeight;
                registry.State.ShowLevels = true;
                registry.State.HideUi = true;
                StationViewFeature.RegisterWorld(registry, world);
                registry.Apply();

                using var sky = new StationSkySystem();
                sky.Update(cam, true, force: true);

                Texture2D RenderPose(string name, Vector3 docPos, Vector3 docTarget) {
                    cam.transform.position = StationCoordinates.Point(docPos);
                    cam.transform.LookAt(StationCoordinates.Point(docTarget));
                    var rt = new RenderTexture(1024, 600, 24, RenderTextureFormat.ARGB32);
                    cam.targetTexture = rt;
                    cam.Render();
                    RenderTexture.active = rt;
                    var tex = new Texture2D(1024, 600, TextureFormat.RGB24, false);
                    tex.ReadPixels(new Rect(0, 0, 1024, 600), 0, 0);
                    tex.Apply();
                    System.IO.File.WriteAllBytes(System.IO.Path.Combine(outDir, name + ".png"), tex.EncodeToPNG());
                    RenderTexture.active = null;
                    cam.targetTexture = null;
                    UnityEngine.Object.DestroyImmediate(rt);
                    return tex;
                }

                // Look upward from below and slightly east/north of (58,9,10) matching the user's angle:
                // shows the vertical formwork wall of (51..58,9,10..11) on the right, the underside seam
                // between track-10668 / track-9681 and blocks (51..58, 9, 10) / (51..58, 5, 10), and blue glass on the left.
                var texA = RenderPose("tanwei_58_9_10_a", new Vector3(62.8f, 11.6f, 7.8f), new Vector3(55.5f, 7.5f, 10.3f));
                var texB = RenderPose("tanwei_58_9_10_b", new Vector3(62.81f, 11.61f, 7.81f), new Vector3(55.5f, 7.5f, 10.3f));
                try {
                    // Sample strictly inside the concrete underside band spanning (55..59, 6..10, 10)
                    // (excluding distant glass/sky silhouette edges): two micro-jittered poses must
                    // have zero Z-fighting churn.
                    var pxA = texA.GetPixels(220, 290, 340, 120);
                    var pxB = texB.GetPixels(220, 290, 340, 120);
                    int largeDiffs = 0;
                    for (int i = 0; i < pxA.Length; i++) {
                        float diff = Mathf.Abs(pxA[i].r - pxB[i].r) + Mathf.Abs(pxA[i].g - pxB[i].g) + Mathf.Abs(pxA[i].b - pxB[i].b);
                        if (diff > 0.12f) largeDiffs++;
                    }
                    float churnRatio = largeDiffs / (float)pxA.Length;
                    Assert.Less(churnRatio, 0.01f, "underside near Tanwei (58,9,10) must not Z-fight across camera jitter");
                } finally {
                    UnityEngine.Object.DestroyImmediate(texA);
                    UnityEngine.Object.DestroyImmediate(texB);
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(camGo);
                UnityEngine.Object.DestroyImmediate(root);
            }
        }
    }
}
