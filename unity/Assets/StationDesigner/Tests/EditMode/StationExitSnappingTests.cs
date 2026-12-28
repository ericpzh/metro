using System.Reflection;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

/// <summary>
/// Plan 16 §5 pins for the exit head-house's floor and the two edit-time snaps.
///
/// The expectations are the TypeScript source's own answers, recorded by
/// `tools/unity-parity/record-station-exits.mjs`:
///
/// * `station-exits-oracle.json` `zooExits` — `buildExit`'s real concrete pad
///   rectangles (`exit-concrete-base` meshes) and the `exitRunOpenings` /
///   `exitLandingBack` description, plus every saved floor contributor under the
///   plate. `StationExitOpenings` must reproduce the pad set exactly; the
///   heading above `Pads`/`LandingPads` explains why a stair landing is a pad the
///   escalator-only version was missing.
/// * `snapExitToRamp` / `exitRunSnap` rows — the real `sim/exits.ts` functions over
///   straight, two- and three-lane and Zoo's escalator geometry, every rotation,
///   clamped bays, wrong levels, and the families the source refuses (block and
///   turning stairs, a lift, a level run, doorway and virtual exits).
///
/// The renderer test then builds the live `StationStreetModuleRenderer` over the
/// Zoo save, retires the promoted plinth and checks the **composed** strips against
/// the same pad set: every cell the source floors is covered, every cell it leaves
/// open is a hole, and the pavers and the virtual ground are excluded from the same
/// plate. That is the "pad, cell ground and pavers isolated" evidence, recorded as
/// geometry rather than a screenshot so it is reproducible.
/// </summary>
public class StationExitSnappingTests {
    const string OraclePath = "StationDesigner/Tests/EditMode/station-exits-oracle.json";
    const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";
    const double Tolerance = 1e-6;

    static JObject oracle;
    static StationDocument zoo;

    static JObject Oracle => oracle ??= JObject.Parse(
        File.ReadAllText(Path.Combine(Application.dataPath, OraclePath)));

    static JArray ZooExits => (JArray)Oracle["zooExits"];

    static StationModuleRecord ZooExit(string id) =>
        zoo.Modules.First(module => module.Facts.Id == id);

    [OneTimeSetUp]
    public void LoadFixtures() {
        var read = StationDocumentReader.ReadFile(ZooPath);
        Assert.IsNotNull(read, "Zoo fixture missing: " + ZooPath);
        zoo = read.Document;
        Assert.IsNotNull((JArray)Oracle["zooExits"], "the exit oracle has no zoo rows");
    }

    // ------------------------------------------------------------ DTO → record

    static ModuleConfig ConfigOf(JToken cfg) {
        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        if (cfg is JObject obj) {
            foreach (var pair in obj) {
                var value = pair.Value;
                map[pair.Key] = value == null || value.Type == JTokenType.Null
                    ? ""
                    : value.Type == JTokenType.Object || value.Type == JTokenType.Array
                        ? value.ToString(Newtonsoft.Json.Formatting.None)
                        : Convert.ToString(((JValue)value).Value, CultureInfo.InvariantCulture);
            }
        }
        return new ModuleConfig(map);
    }

    static StationPoint? PointOf(JToken token) {
        if (!(token is JArray array) || array.Count < 3) return null;
        return new StationPoint((double)array[0], (double)array[1], (double)array[2]);
    }

    /// <summary>One oracle module DTO as the typed record the resolver's API takes.</summary>
    static StationModuleRecord RecordOf(JToken dto) {
        string id = (string)dto["id"];
        string type = (string)dto["type"];
        int x = (int)dto["x"], y = (int)dto["y"], z = (int)dto["z"];
        int rot = dto["rot"] == null ? 0 : (int)dto["rot"];
        int w = dto["w"] == null ? 1 : (int)dto["w"];
        int d = dto["d"] == null ? 1 : (int)dto["d"];
        int h = dto["h"] == null ? 1 : (int)dto["h"];
        var config = ConfigOf(dto["cfg"]);
        var from = PointOf(dto["from"]);
        var to = PointOf(dto["to"]);
        var facts = new ModuleFacts {
            Id = id, Type = type, X = x, Y = y, Z = z, Rotation = rot,
            Width = w, Depth = d, Config = config,
        };
        if (from.HasValue) facts.From = new ModuleFacts.Point { X = (int)Math.Round(from.Value.X), Y = (int)Math.Round(from.Value.Y), Z = (int)Math.Round(from.Value.Z), HasValue = true };
        if (to.HasValue) facts.To = new ModuleFacts.Point { X = (int)Math.Round(to.Value.X), Y = (int)Math.Round(to.Value.Y), Z = (int)Math.Round(to.Value.Z), HasValue = true };
        return new StationModuleRecord(id, type, x, y, z, rot, w, d, h, false, from, to,
            Array.Empty<string>(), "", facts);
    }

    static StationModuleRecord ExitRecord(string type, int x, int y, int z, int rot, int bays, string id = "fresh-exit") {
        string style = type.IndexOf("-doorway-", StringComparison.Ordinal) >= 0 ? "doorway"
            : type.IndexOf("-virtual", StringComparison.Ordinal) >= 0 ? "virtual" : "";
        var values = new Dictionary<string, string>(StringComparer.Ordinal) {
            ["name"] = "A", ["inRate"] = "900", ["open"] = "true",
            ["covered"] = type.IndexOf("-uncovered-", StringComparison.Ordinal) >= 0 ? "false" : "true",
            ["bays"] = bays.ToString(CultureInfo.InvariantCulture),
        };
        if (style.Length > 0) values["style"] = style;
        var config = new ModuleConfig(values);
        var facts = new ModuleFacts { Id = id, Type = "exit", X = x, Y = y, Z = z, Rotation = rot, Config = config };
        return new StationModuleRecord(id, "exit", x, y, z, rot, 1, 1, 1, false, null, null,
            Array.Empty<string>(), "", facts);
    }

    // ------------------------------------------------------------ pad helpers

    struct PadRow {
        public double X, Y, Width, Length, Height;
    }

    static List<PadRow> PadsOf(JToken row) {
        var pads = new List<PadRow>();
        foreach (var pad in (JArray)row["pads"]) {
            pads.Add(new PadRow {
                X = (double)pad["x"], Y = (double)pad["y"],
                Width = (double)pad["width"], Length = (double)pad["length"], Height = (double)pad["height"],
            });
        }
        pads.Sort((a, b) => {
            int order = a.X.CompareTo(b.X);
            if (order != 0) return order;
            order = a.Y.CompareTo(b.Y);
            if (order != 0) return order;
            order = a.Width.CompareTo(b.Width);
            if (order != 0) return order;
            order = a.Length.CompareTo(b.Length);
            return order != 0 ? order : a.Height.CompareTo(b.Height);
        });
        return pads;
    }

    static List<PadRow> ActualPads(StationExitOpenings openings) {
        var pads = new List<PadRow>();
        foreach (var pad in openings.Pads) pads.Add(new PadRow { X = pad.X, Y = pad.Y, Width = pad.Width, Length = pad.Length, Height = pad.Height });
        foreach (var pad in openings.LandingPads) pads.Add(new PadRow { X = pad.X, Y = pad.Y, Width = pad.Width, Length = pad.Length, Height = pad.Height });
        pads.Sort((a, b) => {
            int order = a.X.CompareTo(b.X);
            if (order != 0) return order;
            order = a.Y.CompareTo(b.Y);
            if (order != 0) return order;
            order = a.Width.CompareTo(b.Width);
            if (order != 0) return order;
            order = a.Length.CompareTo(b.Length);
            return order != 0 ? order : a.Height.CompareTo(b.Height);
        });
        return pads;
    }

    static bool Covers(IReadOnlyList<PadRow> pads, double x, double y) {
        for (int i = 0; i < pads.Count; i++) {
            var pad = pads[i];
            if (Math.Abs(x - pad.X) <= pad.Width / 2 + 1e-9 &&
                Math.Abs(y - pad.Y) <= pad.Length / 2 + 1e-9) return true;
        }
        return false;
    }

    static double Area(IReadOnlyList<PadRow> pads) {
        double area = 0;
        for (int i = 0; i < pads.Count; i++) area += pads[i].Width * pads[i].Length;
        return area;
    }

    /// <summary>The plan's floor cells, in the exit's own frame: centre offset from the model origin.</summary>
    static List<(int X, int Y, double LX, double LY)> PlateCells(StationModuleRecord exit, StationExitOpenings openings) {
        var cells = new List<(int, int, double, double)>();
        var box = StationFootprints.ExitFloorBounds(exit);
        for (int x = (int)Math.Floor(box.X0); x < box.X1; x++) {
            for (int y = (int)Math.Floor(box.Y0); y < box.Y1; y++) {
                StationExitSnapping.ExitLocal(x - exit.X, y - exit.Y, exit.Rotation, out var lx, out var ly);
                cells.Add((x, y, lx, ly));
            }
        }
        return cells;
    }

    // ================================================== §5.1 loaded well opening

    [Test]
    public void LoadedZooExitsMatchTheSourceOpeningAndPads() {
        Assert.AreEqual(2, ZooExits.Count, "two loaded Zoo head-houses are pinned");
        foreach (var row in ZooExits) {
            var exit = ZooExit((string)row["id"]);
            var openings = StationExitOpenings.For(zoo.Modules, exit);
            Assert.IsNotNull(openings, exit.Id + " has no opening description");
            Assert.AreEqual((bool)row["headHouse"], openings.IsHeadHouse, exit.Id + " head-house");
            Assert.AreEqual((int)row["bays"], StationFootprints.ExitBays(exit), exit.Id + " bays");
            Assert.AreEqual((double)row["span"]["centre"], openings.Centre, Tolerance, exit.Id + " span centre");
            Assert.AreEqual((double)row["span"]["half"], openings.Half, Tolerance, exit.Id + " span half");
            Assert.AreEqual((double)row["yHi"], openings.YHi, Tolerance, exit.Id + " street edge");
            Assert.AreEqual((double)row["landingBack"], openings.LandingBack, Tolerance, exit.Id + " exitLandingBack");

            // The run columns and half-widths are `exitRunOpenings`' own answer.
            var sourceRuns = (JArray)row["runs"];
            Assert.AreEqual(sourceRuns.Count, openings.Runs.Count, exit.Id + " run count");
            for (int i = 0; i < sourceRuns.Count; i++) {
                Assert.AreEqual((double)sourceRuns[i]["column"], openings.Runs[i].Column, Tolerance, exit.Id + " run " + i + " column");
                Assert.AreEqual((double)sourceRuns[i]["row"], openings.Runs[i].Row, Tolerance, exit.Id + " run " + i + " row");
                Assert.AreEqual((double)sourceRuns[i]["half"], openings.Runs[i].Half, Tolerance, exit.Id + " run " + i + " half");
            }

            // The concrete the real `buildExit` lays: strips **and** the per-run stair
            // landings, as one set. This is the parity the escalator-only version missed —
            // `exit-uncovered-2-258` holds a stair in one bay, so the source floors its 1 m
            // upper landing even though the corridor below it opens.
            var expected = PadsOf(row);
            var actual = ActualPads(openings);
            Assert.AreEqual(expected.Count, actual.Count, exit.Id + " concrete pad count " + Describe(actual));
            for (int i = 0; i < expected.Count; i++) {
                Assert.AreEqual(expected[i].X, actual[i].X, Tolerance, exit.Id + " pad " + i + " x");
                Assert.AreEqual(expected[i].Y, actual[i].Y, Tolerance, exit.Id + " pad " + i + " y");
                Assert.AreEqual(expected[i].Width, actual[i].Width, Tolerance, exit.Id + " pad " + i + " width");
                Assert.AreEqual(expected[i].Length, actual[i].Length, Tolerance, exit.Id + " pad " + i + " length");
                Assert.AreEqual(expected[i].Height, actual[i].Height, Tolerance, exit.Id + " pad " + i + " height");
            }

            // No pad overlaps another, and pad + open floor is exactly the plate.
            for (int i = 0; i < actual.Count; i++) {
                for (int j = i + 1; j < actual.Count; j++) {
                    bool overlap = Math.Abs(actual[i].X - actual[j].X) * 2 < actual[i].Width + actual[j].Width - 1e-9 &&
                                   Math.Abs(actual[i].Y - actual[j].Y) * 2 < actual[i].Length + actual[j].Length - 1e-9;
                    Assert.IsFalse(overlap, exit.Id + " pads " + i + " and " + j + " overlap");
                }
            }
            var cells = PlateCells(exit, openings);
            var length = StationFootprints.ExitLengthMetrics(exit);
            double plateArea = openings.Width * (openings.YHi - length.MouthEdge);
            double openingArea = (openings.OpeningHi - openings.OpeningLo) * (openings.OpeningFront - openings.CorridorBack);
            double landingArea = openings.LandingPads.Sum(landing => landing.Width * landing.Length);
            Assert.AreEqual(plateArea, Area(actual) + openingArea - landingArea, 1e-6,
                exit.Id + " pads and the remaining wellway must tile the plate");
            // Everything left open is a run's wellway — never a hole beside the runs — and the
            // stair landing really closes its own cell.
            foreach (var cell in cells) {
                if (Covers(actual, cell.LX, cell.LY)) continue;
                Assert.IsTrue(openings.IsWellwayCell(cell.X, cell.Y),
                    exit.Id + " opened " + cell.X + "," + cell.Y + " but no run descends there");
            }
            int stairRows = openings.Runs.Count(run => !run.Escalator);
            Assert.AreEqual(stairRows, openings.LandingPads.Count(pad => Math.Abs(pad.Length - 1) < Tolerance &&
                openings.Runs.Any(run => !run.Escalator && pad.X == run.Column && pad.Y == run.Row)),
                exit.Id + " one top landing pad per non-escalator run");
        }
        // The asymmetry the fixture records: C holds a stair, B does not.
        var c = StationExitOpenings.For(zoo.Modules, ZooExit("exit-uncovered-2-258"));
        var b = StationExitOpenings.For(zoo.Modules, ZooExit("exit-uncovered-2-398"));
        Assert.AreEqual(3, c.LandingPads.Count, "exit C has a stair landing and two approach strips");
        Assert.AreEqual(2, b.LandingPads.Count, "exit B has approaches to its two escalator decks");
        Assert.AreEqual(0, c.LandingPads[0].X, Tolerance, "the landing is on the stair's own column");
        Assert.AreEqual(1, c.LandingPads[0].Width, Tolerance, "one block wide");
        Assert.AreEqual(1, c.LandingPads[0].Length, Tolerance, "one block along the run");
    }

    [Test]
    public void RunTopsAndHalfWidthsMatchTheSourceOpenings() {
        foreach (var row in ZooExits) {
            var exit = ZooExit((string)row["id"]);
            foreach (var run in (JArray)row["runModules"]) {
                var record = zoo.Modules.First(module => module.Facts.Id == (string)run["id"]);
                // A one-run document isolates that run's `exitRunOpenings` answer, which is
                // `runTop` plus `exitRunHalf` — the view-layer port of both.
                var single = StationExitOpenings.For(new[] { record }, exit);
                var expected = (JArray)run["openings"];
                Assert.AreEqual(expected.Count, single.Runs.Count, record.Id + " opening count");
                for (int i = 0; i < expected.Count; i++) {
                    Assert.AreEqual((double)expected[i]["column"], single.Runs[i].Column, Tolerance, record.Id + " runTop column");
                    Assert.AreEqual((double)expected[i]["row"], single.Runs[i].Row, Tolerance, record.Id + " runTop row");
                    Assert.AreEqual((double)expected[i]["half"], single.Runs[i].Half, Tolerance, record.Id + " exitRunHalf");
                }
            }
        }
    }

    [Test]
    public void StreetRendererLeavesTheSourceWellwayOpenAndFloorsTheRest() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "runtime catalogue asset missing; run the catalogue generator first");
        var street = new StationStreetModuleRenderer();
        var surface = new StationSurfaceModuleRenderer();
        var capture = new ProbeRenderer();
        var host = new GameObject("exit well probe");
        StationWorldView world = null;
        try {
            world = new StationWorldView(host.transform, "probe", new IStationViewRenderer[] { street, surface, capture },
                new StationViewAssets { Catalogue = catalogue, Shader = ProbeShader() });
            world.Build(zoo, new StationIndex(zoo));

            // One composed note per head-house, and only C carries a stair landing. A pad-free
            // export adds its own `exit-pad-free` note beside it, so count the composed ones.
            var composed = street.ExitNotes.Where(note => note.StartsWith("exit-floor-composed:", StringComparison.Ordinal)).ToList();
            Assert.AreEqual(2, composed.Count, "one note per head-house: " + string.Join("; ", street.ExitNotes));
            Assert.AreEqual(1, composed.Count(note => note.EndsWith("3landing", StringComparison.Ordinal)),
                "the stair exit composes its landing and two approaches: " + string.Join("; ", street.ExitNotes));
            Assert.AreEqual(1, composed.Count(note => note.EndsWith("2landing", StringComparison.Ordinal)),
                "the escalator-only exit composes two approaches: " + string.Join("; ", street.ExitNotes));
            foreach (var note in composed) {
                StringAssert.StartsWith("exit-floor-composed:", note);
                StringAssert.Contains("6strips:2runs:retired", note);
            }

            // The live composed strip mesh must cover exactly the source's concrete cells and
            // leave exactly the source's open cells. Point-in-triangle at cell centres, in the
            // exit's own frame, is the deterministic stand-in for the isolated screenshot.
            foreach (var row in ZooExits) {
                string id = (string)row["id"];
                var exit = ZooExit(id);
                var openings = StationExitOpenings.For(zoo.Modules, exit);
                var expected = PadsOf(row);
                var built = street.Current.Modules.First(module => module.Type == "exit" && module.ModuleId == id);
                var filter = built.View.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(candidate => candidate.sharedMesh && candidate.sharedMesh.name.EndsWith(" pad"));
                Assert.IsNotNull(filter, id + " drew no composed pad");
                var mesh = filter.sharedMesh;
                var vertices = mesh.vertices;
                var triangles = mesh.triangles;
                foreach (var cell in PlateCells(exit, openings)) {
                    float top = cell.LY > openings.UpperEdge ? .30f : .45f;
                    bool covered = CoveredByTopFace(vertices, triangles, cell.LX, cell.LY, top);
                    bool expectedCovered = Covers(expected, cell.LX, cell.LY);
                    Assert.AreEqual(expectedCovered, covered,
                        id + " cell " + cell.X + "," + cell.Y + " (" + cell.LX + "," + cell.LY + ")" +
                        (expectedCovered ? " must be floored" : " must stay open over the run"));
                }

                // The promoted plinth is off, not merely hidden under ours.
                foreach (var renderer in built.View.GetComponentsInChildren<MeshRenderer>(true)) {
                    if (renderer.transform.name == "exit pad strips") continue;
                    bool concrete = renderer.sharedMaterials.Any(material =>
                        material && material.name.IndexOf("concrete", StringComparison.OrdinalIgnoreCase) >= 0);
                    if (concrete) Assert.IsFalse(renderer.enabled, id + " prefab plinth part must be retired");
                }
            }

            var notes = new List<string>();
            var input = StationCellRenderer.BuildInput(capture.Context, null, notes);
            var index = new StationIndex(zoo);
            var incremental = StationCellMeshWorkspace.ComputeGroundHoles(index, StationRampOpenings.PrepareOpenings(index), 0);
            Assert.That(incremental, Is.EquivalentTo(input.GroundHoles),
                "incremental and full mesh builds must agree on ground holes");
            foreach (var row in ZooExits) {
                var exit = ZooExit((string)row["id"]);
                var expected = row["openingCells"].Select(cell =>
                    new StationCellKey((int)cell[0], (int)cell[1], (int)cell[2])).ToArray();
                var opening = StationFootprints.ExitOpeningCells(zoo.Modules, exit, 0)
                    .Select(cell => new StationCellKey((int)cell.X, (int)cell.Y, (int)cell.Z));
                Assert.That(opening, Is.EquivalentTo(expected), exit.Id + " source wellway cells");
                Assert.That(input.GroundHoles, Is.SupersetOf(expected), exit.Id + " wellway is open at grade");
                Assert.IsTrue(StationFootprints.ExitFootprint(exit).Any(cell =>
                    !input.GroundHoles.Contains(new StationCellKey((int)cell.X, (int)cell.Y, (int)cell.Z))),
                    exit.Id + " has intact pavement beneath the rim");
            }

            // The paver exclusion is the same plate, and every saved tile under it is hidden
            // rather than drawn over the well.
            int oracleTiles = ZooExits.Sum(row => ((JArray)row["surfaceTiles"]).Count);
            Assert.GreaterOrEqual(surface.HiddenTiles, oracleTiles,
                "every saved paver under a plate is excluded (plus other module-derived holes)");
            foreach (var row in ZooExits) {
                foreach (var tile in (JArray)row["surfaceTiles"]) {
                    Assert.IsTrue((bool)tile["hidden"], tile["id"] + " disappeared in the source");
                    var hidden = surface.Current.Modules.FirstOrDefault(module => module.ModuleId == (string)tile["id"]);
                    Assert.IsNotNull(hidden, tile["id"] + " was not registered as a hidden tile");
                    StringAssert.EndsWith(" hidden", hidden.View.name);
                    Assert.AreEqual("", hidden.Key, tile["id"] + " carries no geometry, only its reason");
                }
            }
        } finally {
            world?.Dispose();
            UnityEngine.Object.DestroyImmediate(host);
        }
    }

    /// <summary>
    /// 18 §6  the street exits stay **open** over their wellways once the world is
    /// registered and the view-mode walk has run. The old defect was not the composed
    /// strip mesh (that was already right): `BuildExit` only switched the tagged plinth
    /// renderer off, and `StationVisibilityTarget.Apply` collected every child and set
    /// `renderer.enabled = visible`, so the next Hidden/Ghost/Base pass put the baked pad
    /// straight back over the well.
    ///
    /// The proof is an actual triangle hit from above, after the visibility pass: the
    /// first surface through a corridor cell must be below pad height (the ramp/tread or
    /// the storey below), while the composed strips and Exit C's stair landing must be the
    /// first surface at exactly the pad top. Candidates include the promoted prefab, the
    /// cell/ground meshes, the paver batches and the composed strips.
    /// </summary>
    [Test]
    public void TheWellwayStaysOpenAcrossTheVisibilityPassAndTheStripsStillFloor() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "runtime catalogue asset missing; run the catalogue generator first");
        var cells = new StationCellRenderer();
        var vertical = new VerticalModuleRenderer();
        var street = new StationStreetModuleRenderer();
        var surface = new StationSurfaceModuleRenderer();
        var capture = new ProbeRenderer();
        var host = new GameObject("exit visibility probe");
        StationWorldView world = null;
        StationVisibilityRegistry registry = null;
        try {
            world = new StationWorldView(host.transform, "probe",
                new IStationViewRenderer[] { cells, vertical, street, surface, capture },
                new StationViewAssets { Catalogue = catalogue, Shader = ProbeShader() });
            world.Build(zoo, new StationIndex(zoo));
            world.Activate();

            // The production registration: every record's own role and storey bands.
            var modules = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            foreach (var module in zoo.Modules) modules[module.Id] = module;
            registry = new StationVisibilityRegistry(ProbeShader());
            registry.State.LevelBase = zoo.LevelBase;
            registry.State.StoreyHeight = zoo.StoreyHeight;
            var grid = registry.State.Grid;
            foreach (var record in world.Records) {
                if (record?.View == null) continue;
                registry.Register(record.View.transform,
                    StationViewFeature.RoleOf(record, modules),
                    StationViewFeature.LevelsOf(record, modules, grid));
            }

            var exitIds = new HashSet<string>(ZooExits.Select(row => (string)row["id"]), StringComparer.Ordinal);
            var exitTargets = world.Records
                .Where(record => record.View != null && exitIds.Contains(record.ModuleId))
                .Select(record => record.View.GetComponent<StationVisibilityTarget>())
                .Where(target => target != null).ToArray();
            Assert.AreEqual(ZooExits.Count, exitTargets.Length, "one registered visibility target per head-house");

            // Cycle every view mode the player can produce and end on Base: the retired
            // plinth must not come back on the Hidden -> Ghost -> Base sequence.
            foreach (var target in exitTargets) {
                foreach (var mode in new[] { StationDrawMode.Hidden, StationDrawMode.Ghost, StationDrawMode.Base }) {
                    target.Apply(mode, null);
                }
            }
            registry.State.ActiveLevel = 0;
            registry.Apply();

            foreach (var row in ZooExits) {
                string id = (string)row["id"];
                var exit = ZooExit(id);
                var openings = StationExitOpenings.For(zoo.Modules, exit);
                // The root sits on the cell's floor top; the plinth adds its own height on
                // top of it, so the pad's document plane is `z + 1 + EXIT_BASE_HEIGHT`.
                float tops = (float)(exit.Facts.Z + 1 + StationExitOpenings.BaseHeight);
                var built = street.Current.Modules.First(module => module.Type == "exit" && module.ModuleId == id);
                var pad = built.View.GetComponentsInChildren<MeshFilter>(true)
                    .FirstOrDefault(candidate => candidate.sharedMesh &&
                        candidate.sharedMesh.name.EndsWith(" pad", StringComparison.Ordinal));
                Assert.IsNotNull(pad, id + " drew no composed pad");
                var padMesh = pad.sharedMesh;
                var top = PadTopTriangles(padMesh, pad.transform, tops);
                bool IsEscalatorTopLanding(double lx, double ly) =>
                    openings.Runs.Any(run => run.Escalator &&
                        Math.Abs(lx - run.Column) < 1e-6 && Math.Abs(ly - run.Row) < 1e-6);

                // Every cell of the plate, judged by the composed mesh's own triangle: the
                // geometry decides the expectation, so a coverage bug cannot agree with itself.
                foreach (var cell in PlateCells(exit, openings)) {
                    float cx = cell.X + .5f;
                    float cy = cell.Y + .5f;
                    // Probe underneath the lintel at the street row. Its cell centre
                    // crosses the middle tread and its 8 mm granite finish.
                    if (cell.LY > openings.UpperEdge) {
                        var step = FirstSurface(world, cx, cy, tops + .2f, exit.Facts.Z);
                        Assert.IsTrue(step.Found, id + " missing middle tread");
                        StringAssert.StartsWith("exit-granite-tread", step.Name);
                        Assert.AreEqual(exit.Facts.Z + 1.308f, step.Z, .001f);
                        continue;
                    }
                    bool floored = CoversTopFace(top, cx, cy);
                    var hit = FirstSurface(world, cx, cy, exit.Facts.Z + 8f, exit.Facts.Z - 14f);
                    string where = id + " cell " + cell.X + "," + cell.Y;
                    if (floored) {
                        Assert.IsTrue(hit.Found, where + " is floored but the ray hit nothing");
                        Assert.AreEqual(tops, hit.Z, 1e-3f,
                            where + " first surface is '" + hit.Name + "' at " + hit.Z + " not the composed pad top");
                        Assert.AreEqual("exit pad strips", hit.Name,
                            where + " must be floored by the composed strips, not '" + hit.Name + "'");
                    } else if (IsEscalatorTopLanding(cell.LX, cell.LY)) {
                        // `buildExit` + `exitLandingHeight`: escalators own their top landing deck lifted
                        // to `tops` (`z + 1 + EXIT_BASE_HEIGHT`), while the exit's plinth/ground/pavers stay open.
                        Assert.IsTrue(hit.Found, where + " escalator top landing hit nothing");
                        StringAssert.StartsWith("escalator-", hit.Owner,
                            where + " escalator top landing must belong to the escalator, not '" + hit.Name + "' (" + hit.Owner + ")");
                        Assert.AreNotEqual("exit pad strips", hit.Name, where + " is an escalator deck, not a concrete strip");
                        // The centre ray can hit a recessed upper tread before it reaches the comb.
                        Assert.GreaterOrEqual(hit.Z, tops - .12f, where + " escalator tread is below the lifted landing");
                        Assert.LessOrEqual(hit.Z, tops + .06f, where + " escalator top landing rose above step/comb height");
                    } else {
                        Assert.IsTrue(hit.Found, where + " is open but the ray hit nothing at all");
                        Assert.Less(hit.Z, tops - 1e-3f,
                            where + " is still capped at pad height by '" + hit.Name + "' (" + hit.Owner + ")");
                        Assert.AreNotEqual("exit pad strips", hit.Name, where + " is open but the strips floor it");
                    }
                }

                // The source's own predicate: a wellway cell that no landing floors must be
                // open, and B's two escalator corridors are exactly that (excluding the 1 m
                // upper landing cell where each lifted escalator owns its own flat deck).
                var openWells = openings.WellwayCells()
                    .Where(cell => !CoversTopFace(top, cell.X + .5f, cell.Y + .5f)).ToList();
                var plateByKey = PlateCells(exit, openings).ToDictionary(c => (c.X, c.Y));
                var descendingWells = openWells
                    .Where(cell => !plateByKey.TryGetValue((cell.X, cell.Y), out var local) ||
                        !IsEscalatorTopLanding(local.LX, local.LY))
                    .ToList();
                Assert.Greater(descendingWells.Count, 0, id + " exposes at least one open corridor cell");
                foreach (var cell in descendingWells) {
                    var hit = FirstSurface(world, cell.X + .5f, cell.Y + .5f, exit.Facts.Z + 8f, exit.Facts.Z - 14f);
                    Assert.IsTrue(hit.Found, id + " wellway " + cell.X + "," + cell.Y + " hit nothing below");
                    Assert.Less(hit.Z, tops - 1e-3f,
                        id + " wellway " + cell.X + "," + cell.Y + " is capped at " + hit.Z + " by '" +
                        hit.Name + "' (" + hit.Owner + ")");
                }

                // The opposite condition: Exit C's stair landing is the one floored run column.
                if (openings.LandingPads.Count > 0) {
                    foreach (var landing in openings.LandingPads.Where(pad => openings.Runs.Any(run =>
                        !run.Escalator && pad.X == run.Column && pad.Y == run.Row))) {
                        var cell = PlateCells(exit, openings).First(candidate =>
                            Math.Abs(candidate.LX - landing.X) < 1e-6 && Math.Abs(candidate.LY - landing.Y) < 1e-6);
                        var hit = FirstSurface(world, cell.X + .5f, cell.Y + .5f, exit.Facts.Z + 8f, exit.Facts.Z - 14f);
                        Assert.IsTrue(hit.Found, id + " stair landing " + cell.X + "," + cell.Y + " is open");
                        Assert.AreEqual(tops, hit.Z, 1e-3f,
                            id + " stair landing first surface is '" + hit.Name + "' at " + hit.Z);
                        Assert.AreEqual("exit pad strips", hit.Name,
                            id + " stair landing must be the composed concrete strip");
                    }
                }
            }
        } finally {
            registry?.Dispose();
            world?.Dispose();
            UnityEngine.Object.DestroyImmediate(host);
        }
    }

    /* -------------------------------------------- document-space surface probe */

    struct SurfaceHit {
        public bool Found;
        public float Z;
        public string Name;
        public string Owner;
    }

    /// <summary>The nearest enabled triangle a vertical document ray (from above) meets.</summary>
    static SurfaceHit FirstSurface(StationWorldView world, float x, float y, float fromZ, float toZ) {
        var best = new SurfaceHit { Z = float.MinValue };
        if (world == null) return best;
        foreach (var record in world.Records) {
            if (record?.View == null) continue;
            foreach (var renderer in record.View.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer || !renderer.enabled || !renderer.gameObject.activeInHierarchy) continue;
                // Cheap rejection: the renderer must span the cell column vertically.
                var bounds = renderer.bounds;
                var min = StationCoordinates.WorldToDocument(bounds.min);
                var max = StationCoordinates.WorldToDocument(bounds.max);
                if (x < min.x - .01f || x > max.x + .01f || y < min.y - .01f || y > max.y + .01f) continue;
                if (max.z < toZ || min.z > fromZ) continue;
                var filter = renderer.GetComponent<MeshFilter>();
                var mesh = filter ? filter.sharedMesh : null;
                if (!mesh || !mesh.isReadable) continue;
                var vertices = mesh.vertices;
                var triangles = mesh.triangles;
                var matrix = renderer.transform.localToWorldMatrix;
                for (int i = 0; i + 2 < triangles.Length; i += 3) {
                    var a = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i]]));
                    var b = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i + 1]]));
                    var c = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i + 2]]));
                    if (!VerticalHit(x, y, a, b, c, out float z)) continue;
                    if (z < toZ - 1e-4f || z > fromZ + 1e-4f) continue;
                    if (z <= best.Z) continue;
                    best = new SurfaceHit { Found = true, Z = z, Name = renderer.transform.name, Owner = record.ModuleId };
                }
            }
        }
        return best;
    }

    /// <summary>Barycentric hit of a vertical ray with one document-space triangle.</summary>
    static bool VerticalHit(float x, float y, Vector3 a, Vector3 b, Vector3 c, out float z) {
        z = 0f;
        float ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
        float bx = c.x - a.x, by = c.y - a.y, bz = c.z - a.z;
        float nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        if (Mathf.Abs(nz) < 1e-9f) return false;
        float e0 = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
        float e1 = (c.x - b.x) * (y - b.y) - (c.y - b.y) * (x - b.x);
        float e2 = (a.x - c.x) * (y - c.y) - (a.y - c.y) * (x - c.x);
        bool inside = (e0 >= 0f && e1 >= 0f && e2 >= 0f) || (e0 <= 0f && e1 <= 0f && e2 <= 0f);
        if (!inside) return false;
        z = a.z - (nx * (x - a.x) + ny * (y - a.y)) / nz;
        return true;
    }

    struct TopFace {
        public Vector3 A, B, C;
    }

    /// <summary>The composed pad's top-face triangles, measured in document space.</summary>
    static List<TopFace> PadTopTriangles(Mesh mesh, Transform transform, float top) {
        var faces = new List<TopFace>();
        var vertices = mesh.vertices;
        var triangles = mesh.triangles;
        var matrix = transform.localToWorldMatrix;
        for (int i = 0; i + 2 < triangles.Length; i += 3) {
            var a = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i]]));
            var b = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i + 1]]));
            var c = StationCoordinates.WorldToDocument(matrix.MultiplyPoint3x4(vertices[triangles[i + 2]]));
            if (Math.Abs(a.z - top) > 1e-4f || Math.Abs(b.z - top) > 1e-4f || Math.Abs(c.z - top) > 1e-4f) continue;
            faces.Add(new TopFace { A = a, B = b, C = c });
        }
        return faces;
    }

    static bool CoversTopFace(IReadOnlyList<TopFace> faces, float x, float y) {
        for (int i = 0; i < faces.Count; i++) {
            var face = faces[i];
            if (PointInTriangle(x, y, face.A.x, face.A.y, face.B.x, face.B.y, face.C.x, face.C.y)) return true;
        }
        return false;
    }

    /// <summary>True when a tread or landing triangle at the requested height covers the plan point.</summary>
    static bool CoveredByTopFace(Vector3[] vertices, int[] triangles, double lx, double ly, float top) {
        for (int i = 0; i + 2 < triangles.Length; i += 3) {
            var a = vertices[triangles[i]];
            var b = vertices[triangles[i + 1]];
            var c = vertices[triangles[i + 2]];
            if (Math.Abs(a.y - top) > 1e-4f || Math.Abs(b.y - top) > 1e-4f || Math.Abs(c.y - top) > 1e-4f) continue;
            if (PointInTriangle((float)lx, (float)ly, a.x, a.z, b.x, b.z, c.x, c.z)) return true;
        }
        return false;
    }

    static bool PointInTriangle(float px, float py, float ax, float ay, float bx, float by, float cx, float cy) {
        float d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
        float d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
        float d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
        bool hasNegative = d1 < -1e-6f || d2 < -1e-6f || d3 < -1e-6f;
        bool hasPositive = d1 > 1e-6f || d2 > 1e-6f || d3 > 1e-6f;
        return !(hasNegative && hasPositive);
    }

    static string Describe(IReadOnlyList<PadRow> pads) {
        var text = new System.Text.StringBuilder();
        foreach (var pad in pads) {
            if (text.Length > 0) text.Append(' ');
            text.Append('(').Append(pad.X.ToString("0.###", CultureInfo.InvariantCulture)).Append(',')
                .Append(pad.Y.ToString("0.###", CultureInfo.InvariantCulture)).Append(" ")
                .Append(pad.Width.ToString("0.###", CultureInfo.InvariantCulture)).Append('x')
                .Append(pad.Length.ToString("0.###", CultureInfo.InvariantCulture)).Append(" h")
                .Append(pad.Height.ToString("0.###", CultureInfo.InvariantCulture)).Append(')');
        }
        return text.ToString();
    }

    static Shader ProbeShader() {
        var shader = StationFinishLibrary.FindShader();
        if (shader) return shader;
        shader = Shader.Find("Universal Render Pipeline/Lit");
        return shader ? shader : Shader.Find("Standard");
    }

    // ========================================================== §5.2 exit snaps

    [Test]
    public void SnapExitToRampMatchesTheSourceOracle() {
        var reasons = new Dictionary<string, string> {
            ["block-stair-refused"] = "blocking-stair",
            ["turning-stair-refused"] = "turning-stair",
            ["lift-refused"] = "not-ramp",
            ["level-ramp-refused"] = "level-run",
            ["doorway-exit-refused"] = "not-head-house",
            ["virtual-exit-refused"] = "not-head-house",
        };
        foreach (var row in (JArray)Oracle["snapExitToRamp"]) {
            string id = (string)row["id"];
            var exitRow = row["exit"];
            var exit = ExitRecord((string)exitRow["type"], (int)exitRow["x"], (int)exitRow["y"], (int)exitRow["z"],
                (int)exitRow["rot"], (int)exitRow["bays"]);
            var ramp = RecordOf(row["ramp"]);
            bool ok = StationExitSnapping.TrySnapExitToRamp(exit, ramp, out var snap, out var reason);
            var expected = row["result"];
            if (expected == null || expected.Type == JTokenType.Null) {
                Assert.IsFalse(ok, id + " must refuse the snap, got " + (ok ? snap.ToString() : ""));
                if (reasons.TryGetValue(id, out var expectedReason))
                    Assert.AreEqual(expectedReason, reason, id + " refusal reason");
                continue;
            }
            Assert.IsTrue(ok, id + " must snap: " + reason);
            Assert.AreEqual((double)expected["x"], snap.X, Tolerance, id + " x");
            Assert.AreEqual((double)expected["y"], snap.Y, Tolerance, id + " y");
            Assert.AreEqual((double)expected["z"], snap.Z, Tolerance, id + " z");
            Assert.AreEqual((int)expected["rot"], snap.Rotation, id + " rotation");
            // The snapped description really reports the source's run set: rebuild the exit at
            // the snapped anchor and compare `exitRunOpenings` / `exitRunHalf` exactly.
            var snappedExit = ExitRecord((string)exitRow["type"], (int)Math.Round(snap.X), (int)Math.Round(snap.Y),
                (int)Math.Round(snap.Z), snap.Rotation, (int)exitRow["bays"]);
            var openings = StationExitOpenings.For(new[] { ramp }, snappedExit);
            Assert.IsNotNull(openings, id + " snapped exit has no opening description");
            var sourceOpenings = (JArray)row["openings"];
            Assert.AreEqual(sourceOpenings.Count, openings.Runs.Count, id + " snapped run count");
            for (int i = 0; i < sourceOpenings.Count; i++) {
                Assert.AreEqual((double)sourceOpenings[i]["column"], openings.Runs[i].Column, Tolerance, id + " snapped column");
                Assert.AreEqual((double)sourceOpenings[i]["row"], openings.Runs[i].Row, Tolerance, id + " snapped row");
                Assert.AreEqual((double)sourceOpenings[i]["half"], openings.Runs[i].Half, Tolerance, id + " snapped half");
            }
        }
    }

    [Test]
    public void ExitRunSnapMatchesTheSourceOracle() {
        // The fixture station: exits A and B plus two runs already linked to A, exactly as
        // the recorder built it. The doorway exit proves the snap is a head-house rule.
        var modules = new[] {
            ExitRecord("exit-uncovered-2", 10, 10, 0, 0, 2, "exit-a"),
            ExitRecord("exit-covered-3", 40, 40, 0, 2, 3, "exit-b"),
            ExitRecord("exit-doorway-2", 60, 60, 0, 0, 2, "exit-doorway"),
        };
        var exits = new Dictionary<string, StationModuleRecord> {
            ["10,10"] = modules[0], ["40,40"] = modules[1], ["60,60"] = modules[2],
        };
        var records = new List<StationModuleRecord>(modules);
        foreach (var row in (JArray)Oracle["exitRunSnap"]) {
            string id = (string)row["id"];
            var pointer = (JArray)row["pointer"];
            int x = (int)pointer[0], y = (int)pointer[1], z = (int)pointer[2];
            double run = row["run"] == null || row["run"].Type == JTokenType.Null
                ? StationExitSnapping.StairRun : (double)row["run"];
            double rise = row["rise"] == null || row["rise"].Type == JTokenType.Null
                ? StationExitSnapping.StairRise : (double)row["rise"];
            bool ok = StationExitSnapping.TrySnapRunToExitBay(records, x, y, z, run, rise, out var snap, out var reason);
            var expected = row["result"];
            if (expected == null || expected.Type == JTokenType.Null) {
                Assert.IsFalse(ok, id + " must not snap: " + (ok ? snap.ToString() : ""));
                continue;
            }
            Assert.IsTrue(ok, id + " must snap: " + reason);
            Assert.AreEqual((string)expected["exitId"], snap.ExitId, id + " exit");
            Assert.AreEqual((double)expected["bay"], snap.Bay, Tolerance, id + " bay");
            Assert.AreEqual(((JArray)expected["top"])[0].Value<double>(), snap.Top.X, Tolerance, id + " top x");
            Assert.AreEqual(((JArray)expected["top"])[1].Value<double>(), snap.Top.Y, Tolerance, id + " top y");
            Assert.AreEqual(((JArray)expected["top"])[2].Value<double>(), snap.Top.Z, Tolerance, id + " top z");
            Assert.AreEqual(((JArray)expected["base"])[0].Value<double>(), snap.Base.X, Tolerance, id + " base x");
            Assert.AreEqual(((JArray)expected["base"])[1].Value<double>(), snap.Base.Y, Tolerance, id + " base y");
            Assert.AreEqual(((JArray)expected["base"])[2].Value<double>(), snap.Base.Z, Tolerance, id + " base z");
            Assert.AreEqual((int)expected["rot"], snap.Rotation, id + " rotation");
        }
        // The defaults the resolver passes are the source's 长 rung and the 30° escalator run.
        Assert.AreEqual(8, StationExitSnapping.StairRun, "STAIR_RUN (长 5 m at 2:3)");
        Assert.AreEqual(5, StationExitSnapping.StairRise, "STAIR_RISE");
        Assert.AreEqual(9, StationExitSnapping.EscalatorRun, "ESCALATOR_RUN (30°)");
        Assert.AreEqual(5, StationExitSnapping.EscalatorRise, "ESCALATOR_RISE");
    }

    /// <summary>
    /// The lift source finding (plan 16 §5.2): the TypeScript tool has **no**
    /// lift-to-head-house snap. `snapExitToRamp` accepts only a stair or escalator, and the
    /// lift tool is a shaft/hover-extension path of its own (`EquipmentTool.liftHover` →
    /// `liftExtendedUp/Down`), never a bay snap. The recorder's `lift-refused` row is the
    /// source's own `null`; this pins that Unity must not invent the rule until the extra
    /// behaviour is specified separately.
    /// </summary>
    [Test]
    public void ALiftIsNotAnExitSnapRampInTheSourceOrHere() {
        var lift = RecordOf(((JArray)Oracle["snapExitToRamp"])
            .First(row => (string)row["id"] == "lift-refused")["ramp"]);
        Assert.AreEqual("lift", lift.Type, "fixture ramp");
        Assert.IsFalse(StationExitSnapping.IsSnapRamp(lift), "a lift is not a snap ramp");
        var exit = ExitRecord("exit-uncovered-2", 10, 10, 0, 0, 2);
        Assert.IsFalse(StationExitSnapping.TrySnapExitToRamp(exit, lift, out _, out var reason), "no lift snap");
        Assert.AreEqual("not-ramp", reason);
        var sourceRow = ((JArray)Oracle["snapExitToRamp"]).First(row => (string)row["id"] == "lift-refused");
        Assert.AreEqual(JTokenType.Null, sourceRow["result"].Type, "the source returns null for a lift");
    }

    sealed class ProbeRenderer : IStationViewRenderer {
        public StationViewBuildContext Context { get; private set; }
        public string Role => "probe";
        public void Build(StationViewBuildContext context) => Context = context;
        public void Release() => Context = null;
    }

    // ==================================================== §5.2 resolver wiring

    /// <summary>One oracle module DTO in the save's own shape, for a tiny probe document.</summary>
    static JObject SaveModule(JToken dto) {
        var module = new JObject {
            ["id"] = (string)dto["id"], ["type"] = (string)dto["type"],
            ["x"] = (int)dto["x"], ["y"] = (int)dto["y"], ["z"] = (int)dto["z"],
            ["rot"] = dto["rot"] == null ? 0 : (int)dto["rot"],
            ["w"] = dto["w"] == null ? 1 : (int)dto["w"],
            ["d"] = dto["d"] == null ? 1 : (int)dto["d"],
            ["h"] = dto["h"] == null ? 1 : (int)dto["h"],
            ["cfg"] = dto["cfg"]?.DeepClone() ?? new JObject(),
        };
        foreach (var key in new[] { "from", "to" }) {
            if (!(dto[key] is JArray point)) continue;
            module[key] = new JObject { ["x"] = point[0], ["y"] = point[1], ["z"] = point[2] };
        }
        return module;
    }

    static StationIndex Document(params JObject[] modules) => Document(new JArray(), modules);

    static StationIndex Document(JArray cells, params JObject[] modules) {
        var moduleArray = new JArray();
        foreach (var module in modules) moduleArray.Add(module);
        var save = new JObject {
            ["format"] = StationDocumentReader.SaveFormat,
            ["formatVersion"] = StationDocumentReader.SupportedVersion,
            ["savedAt"] = StationDocumentReader.FixedSavedAt,
            ["name"] = "exit snap probe",
            ["city"] = "guangzhou",
            ["seed"] = 7,
            ["levelBase"] = 0,
            ["storeyHeight"] = 5,
            ["static"] = new JObject {
                ["cells"] = cells,
                ["modules"] = moduleArray,
                ["lines"] = new JArray(),
            },
        };
        var read = StationDocumentReader.Read(save.ToString(Newtonsoft.Json.Formatting.None),
            new StationSource("exit snap probe", ""));
        Assert.IsNotNull(read?.Document, "the probe document must parse");
        return read.Index;
    }

    static JObject SolidCell(int x, int y, int z) =>
        new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid" };

    static StationPlacementHit Hit(int x, int y, int z) =>
        new StationPlacementHit(x, y, z, x, y, z, false, new StationPoint(x + .5, y + .5, z), z);

    static JObject SnapshotRow(string id) =>
        (JObject)((JArray)Oracle["snapExitToRamp"]).First(row => (string)row["id"] == id);

    [TestCase("High", "CityExitShanghai", "city-shanghai-exit-canopy")]
    [TestCase("Balanced", "CityExitHangzhou4", "city-hangzhou-exit-canopy-4")]
    [TestCase("Low", "ExitUncovered3", "exit-uncovered-3")]
    public void ExitFloodStepsKeepTheirGoingOnWideHouses(string tier, string prefab, string key) {
        var asset = Resources.Load<GameObject>("ModelTiers/" + tier + "/" + prefab);
        Assert.IsNotNull(asset);
        var model = UnityEngine.Object.Instantiate(asset);
        try {
            var exit = ExitRecord(key.StartsWith("city-") ? "exit" : "exit-uncovered-2", 0, 0, 0, 0, 6);
            var fit = typeof(StationStreetModuleRenderer).GetMethod("FitExitPrefab", BindingFlags.NonPublic | BindingFlags.Static);
            Assert.IsNotNull(fit);
            fit.Invoke(null, new object[] { model, exit, key });
            var parts = model.GetComponentsInChildren<MeshRenderer>();
            var steps = parts.Where(r => r.name.StartsWith("exit-granite-tread")).OrderBy(r => r.bounds.center.y).ToArray();
            Assert.AreEqual(3, steps.Length);
            float edge = (float)StationFootprints.ExitLengthMetrics(exit).StreetEdge;
            for (int i = 0; i < steps.Length; i++) {
                Assert.AreEqual(.30f, steps[i].bounds.size.z, .001f, "tread depth");
                Assert.AreEqual(edge - .30f * i, steps[i].bounds.max.z, .001f, "over the matching concrete step");
                Assert.AreEqual(.15f * (i + 1), steps[i].bounds.min.y, .001f, "seated at top of riser");
            }
            if (key.Contains("uncovered")) {
                Assert.IsFalse(parts.Any(r => r.name.StartsWith("exit-shutter-box") || r.name.StartsWith("exit-open-portal-")));
                Assert.IsTrue(parts.Any(r => r.name.StartsWith("exit-sign-board")));
            } else {
                Assert.IsTrue(parts.Any(r => r.name.StartsWith("exit-shutter-box")));
            }
            Assert.IsTrue(parts.Any(r => r.name.StartsWith("exit-drain-trench")));
            Assert.IsTrue(parts.All(r => r.sharedMaterial != null));
        } finally {
            UnityEngine.Object.DestroyImmediate(model);
        }
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void PickingEitherRunSnapsToOneContinuousOpening(string toolType) {
        var stair = RecordOf(new JObject {
            ["id"] = "left", ["type"] = "stair", ["x"] = 12, ["y"] = 4, ["z"] = -5, ["rot"] = 0,
            ["from"] = new JArray(12, 4, -5), ["to"] = new JArray(12, 12, 0),
            ["cfg"] = new JObject { ["style"] = "straight", ["width"] = .68 },
        });
        var escalator = RecordOf(new JObject {
            ["id"] = "right", ["type"] = "escalator", ["x"] = 16, ["y"] = 4, ["z"] = -5, ["rot"] = 0,
            ["from"] = new JArray(16, 13, 0), ["to"] = new JArray(16, 4, -5),
            ["cfg"] = new JObject { ["dir"] = "down" },
        });
        var bank = new[] { stair, escalator };
        var exit = ExitRecord(toolType, 12, 12, 0, 0, 5);
        foreach (var picked in bank) {
            Assert.IsTrue(StationExitSnapping.TrySnapExitToRamp(exit, picked, out var snap, out var reason, bank), reason);
            Assert.AreEqual(12, snap.X);
            Assert.AreEqual(12, snap.Y);
            Assert.AreEqual(0, snap.Rotation);
        }
        var openings = StationExitOpenings.For(bank, exit);
        Assert.AreEqual(2, openings.Runs.Count);
        Assert.AreEqual(StationExitOpenings.BaseHeight, StationRampOpenings.ExitLandingHeight(new[] { exit.Facts }, 16, 13, 0),
            "the Unity ramp renderer sees the far end of a wider exit");
        var hole = new JObject { ["x"] = 12, ["y"] = 12, ["z"] = 0, ["fill"] = "void" };
        Assert.IsTrue(StationFootprints.ModuleFloorOk(exit, Document(new JArray { hole })),
            "street access supports an exit over a carved shaft");
        Assert.IsTrue(openings.IsWellwayCell(14, 10));
        Assert.AreEqual(6, openings.Pads.Count, "three steps, rear pad and two side strips");
        Assert.IsTrue(openings.LandingPads.Any(p => p.X == 0 && Math.Abs(p.Y + p.Length / 2 - openings.OpeningFront) < Tolerance),
            "the lower stair landing connects to the street-side pad");
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void StaggeredStairAndTwoWideEscalatorsSnapIdenticallyFromAnyRun(string toolType) {
        var stair = RecordOf(new JObject {
            ["id"] = "stair-1", ["type"] = "stair", ["x"] = 12, ["y"] = 4, ["z"] = -5, ["rot"] = 0,
            ["from"] = new JArray(12, 4, -5), ["to"] = new JArray(12, 12, 0),
            ["cfg"] = new JObject { ["style"] = "straight", ["width"] = .68 },
        });
        var esc1 = RecordOf(new JObject {
            ["id"] = "esc-1", ["type"] = "escalator", ["x"] = 13, ["y"] = 4, ["z"] = -5, ["rot"] = 0,
            ["from"] = new JArray(13, 4, -5), ["to"] = new JArray(13, 13, 0),
            ["cfg"] = new JObject { ["dir"] = "up", ["width"] = 2 },
        });
        var esc2 = RecordOf(new JObject {
            ["id"] = "esc-2", ["type"] = "escalator", ["x"] = 15, ["y"] = 4, ["z"] = -5, ["rot"] = 0,
            ["from"] = new JArray(15, 13, 0), ["to"] = new JArray(15, 4, -5),
            ["cfg"] = new JObject { ["dir"] = "down", ["width"] = 2 },
        });
        var bank = new[] { stair, esc1, esc2 };
        var exit = ExitRecord(toolType, 12, 12, 0, 0, 5);
        foreach (var picked in bank) {
            Assert.IsTrue(StationExitSnapping.TrySnapExitToRamp(exit, picked, out var snap, out var reason, bank), reason);
            Assert.AreEqual(12, snap.X, picked.Id);
            Assert.AreEqual(12, snap.Y, picked.Id);
            Assert.AreEqual(0, snap.Rotation, picked.Id);
        }
        var openings = StationExitOpenings.For(bank, exit);
        Assert.AreEqual(3, openings.Runs.Count);
        Assert.AreEqual(1.5, openings.LandingBack, Tolerance);
        Assert.AreEqual(6, openings.Pads.Count, "three steps, rear pad and two outer side strips");
        Assert.AreEqual(4, openings.LandingPads.Count, "stair top landing plus one approach per run");
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void SixMetreRiseTwoCellStaggeredSixBayBankSnapsIdenticallyFromAnyRun(string toolType) {
        var stair = RecordOf(new JObject {
            ["id"] = "stair-6m", ["type"] = "stair", ["x"] = 12, ["y"] = 3, ["z"] = -6, ["rot"] = 0,
            ["from"] = new JArray(12, 3, -6), ["to"] = new JArray(12, 12, 0),
            ["cfg"] = new JObject { ["style"] = "straight", ["width"] = 1.36 },
        });
        var esc1 = RecordOf(new JObject {
            ["id"] = "esc-6m-1", ["type"] = "escalator", ["x"] = 14, ["y"] = 3, ["z"] = -6, ["rot"] = 0,
            ["from"] = new JArray(14, 3, -6), ["to"] = new JArray(14, 14, 0),
            ["cfg"] = new JObject { ["dir"] = "up", ["width"] = 2 },
        });
        var esc2 = RecordOf(new JObject {
            ["id"] = "esc-6m-2", ["type"] = "escalator", ["x"] = 16, ["y"] = 3, ["z"] = -6, ["rot"] = 0,
            ["from"] = new JArray(16, 14, 0), ["to"] = new JArray(16, 3, -6),
            ["cfg"] = new JObject { ["dir"] = "down", ["width"] = 2 },
        });
        var bank = new[] { stair, esc1, esc2 };
        var exit = ExitRecord(toolType, 12, 13, 0, 0, 6);
        foreach (var picked in bank) {
            Assert.IsTrue(StationExitSnapping.TrySnapExitToRamp(exit, picked, out var snap, out var reason, bank), reason);
            Assert.AreEqual(12, snap.X, picked.Id);
            Assert.AreEqual(13, snap.Y, picked.Id);
            Assert.AreEqual(0, snap.Rotation, picked.Id);
        }
        var openings = StationExitOpenings.For(bank, exit);
        Assert.AreEqual(3, openings.Runs.Count);
        Assert.AreEqual(1.5, openings.LandingBack, Tolerance);
        Assert.AreEqual(6, openings.Pads.Count, "three steps, rear pad and two outer side strips");
        Assert.IsTrue(openings.LandingPads.Any(p => Math.Abs(p.X - 0.5) < 1e-6 && Math.Abs(p.Y + p.Length / 2 - openings.OpeningFront) < 1e-6),
            "the 2-cell staggered stair landing bridges smoothly to the street-side pad");
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void FittingBanksCentreFromEveryPickedRun(string toolType) {
        // Every ordered sequence of up to three stair/escalator pieces at 1, 2 or 3 lanes.
        for (int count = 1; count <= 3; count++)
        for (int combination = 0; combination < (int)Math.Pow(6, count); combination++) {
            var codes = Enumerable.Range(0, count).Select(i => combination / (int)Math.Pow(6, i) % 6).ToArray();
            int total = codes.Sum(code => code % 3 + 1);
            for (int bays = total; bays <= 6; bays++)
            for (int turn = 0; turn < 4; turn++)
            for (int stagger = 0; stagger <= 2; stagger++) {
                var bank = new List<StationModuleRecord>();
                int lane = 0;
                for (int i = 0; i < count; i++) {
                    int lanes = codes[i] % 3 + 1;
                    bool stair = codes[i] < 3;
                    bool reversed = (i + turn) % 2 != 0;
                    int column = lane;
                    int row = stair ? 0 : stagger;
                    StationExitSnapping.ExitRotate(column, -8, turn, out var bx, out var by);
                    StationExitSnapping.ExitRotate(column, row, turn, out var tx, out var ty);
                    var lower = new JArray(40 + bx, 40 + by, -5);
                    var upper = new JArray(40 + tx, 40 + ty, 0);
                    bank.Add(RecordOf(new JObject {
                        ["id"] = "run-" + i, ["type"] = stair ? "stair" : "escalator",
                        ["x"] = 40 + bx, ["y"] = 40 + by, ["z"] = -5, ["rot"] = (4 - turn) % 4,
                        ["from"] = reversed ? upper : lower, ["to"] = reversed ? lower : upper,
                        ["cfg"] = new JObject { ["width"] = stair ? lanes * .68 : lanes },
                    }));
                    lane += lanes;
                }
                var exit = ExitRecord(toolType, 1, 1, 0, 0, bays);
                string label = $"{toolType} [{string.Join(",", codes)}] turn {turn} stagger {stagger} bays {bays}";
                StationExitSnap? first = null;
                foreach (var picked in bank) {
                    Assert.IsTrue(StationExitSnapping.TrySnapExitToRamp(exit, picked, out var snap, out var reason, bank), label + reason);
                    Assert.AreEqual(turn, snap.Rotation, label);
                    StationExitSnapping.ExitLocal(snap.X - 40, snap.Y - 40, turn, out var x, out var y);
                    Assert.That(Math.Abs(x + (bays - 1) / 2.0 - (total - 1) / 2.0), Is.LessThanOrEqualTo(.5), label);
                    int firstRow = codes.All(code => code >= 3) ? stagger : 0;
                    int lastRow = codes.Any(code => code >= 3) ? stagger : 0;
                    Assert.AreEqual(Math.Max(firstRow, lastRow - 1), y, label);
                    if (first.HasValue) {
                        Assert.AreEqual(first.Value.X, snap.X, label);
                        Assert.AreEqual(first.Value.Y, snap.Y, label);
                    }
                    first = snap;
                }
            }
        }
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void RampLanesAndLiftBaysFollowTheExitEdges(string toolType) {
        for (int bays = 1; bays <= 6; bays++)
        for (int rot = 0; rot < 4; rot++) {
            var exit = ExitRecord(toolType, 40, 40, 0, rot, bays);
            var length = StationFootprints.ExitLengthMetrics(exit);
            StationExitSnapping.ExitRotate(bays - 1, 0, rot, out var rx, out var ry);
            for (int lanes = 1; lanes <= 3; lanes++) {
                Assert.IsTrue(StationExitSnapping.TrySnapRunToExitBay(new[] { exit },
                    40 + (int)rx, 40 + (int)ry, 0, 8, 5, out var snap, out var reason, lanes), reason);
                Assert.AreEqual(Math.Max(0, bays - lanes), snap.Bay);
            }
            var index = Document(new JObject {
                ["id"] = exit.Id, ["type"] = "exit", ["x"] = 40, ["y"] = 40, ["z"] = 0, ["rot"] = rot,
                ["cfg"] = new JObject { ["bays"] = bays, ["covered"] = toolType == "exit" },
            });
            foreach (int size in new[] { 2, 3 })
            foreach (int side in new[] { -1, 0, 1 }) {
                double lx = side < 0 ? -1.5 : side > 0 ? bays + .5 : (bays - 1) * .5;
                double ly = side == 0 ? length.BackY : 0;
                StationExitSnapping.ExitRotate(lx, ly, rot, out var dx, out var dy);
                var draft = new StationEditDraft { Id = "lift", Type = "lift", X = 40, Y = 40, Z = 0 };
                draft.Set(size, "size");
                Assert.IsTrue(StationExitSnapping.TrySnapLift(index, draft, exit.Id,
                    new StationPoint(40.5 + dx, 40.5 + dy, 0)));
                var lift = RecordOf(new JObject {
                    ["id"] = "lift", ["type"] = "lift", ["x"] = draft.X, ["y"] = draft.Y, ["z"] = draft.Z, ["rot"] = draft.Rotation,
                    ["cfg"] = new JObject { ["size"] = size, ["exitId"] = exit.Id },
                });
                Assert.IsTrue(StationExitSnapping.TryLiftBay(exit, lift, out var bay), $"{toolType} {bays} {rot} {size} {side}");
                Assert.AreEqual(side, bay.Side);
                if (side == 0) Assert.AreEqual(length.MouthEdge, bay.Front);
            }
        }
    }

    [Test]
    public void XilangBankSnapsThroughSceneHoverAndMove() {
        JObject Point(int x, int y, double z) => new JObject { ["x"] = x, ["y"] = y, ["z"] = z };
        JObject Escalator(int x) => new JObject {
            ["id"] = x == 88 ? "escalator-349" : "escalator-342", ["type"] = "escalator",
            ["x"] = x, ["y"] = 16, ["z"] = -10, ["rot"] = 2,
            ["from"] = Point(x, -2, 0), ["to"] = Point(x, 16, -10),
            ["cfg"] = new JObject { ["width"] = 2, ["dir"] = "down", ["incline"] = 30, ["style"] = "glass" },
        };
        JObject Flight(int fromY, double fromZ, int toY, double toZ) => new JObject {
            ["from"] = Point(86, fromY, fromZ), ["to"] = Point(86, toY, toZ),
        };
        var stair = new JObject {
            ["id"] = "stair-346", ["type"] = "stair", ["x"] = 86, ["y"] = 14, ["z"] = -10, ["rot"] = 2,
            ["from"] = Point(86, 14, -10), ["to"] = Point(86, -2, 0),
            ["cfg"] = new JObject {
                ["style"] = "centerForward", ["width"] = 1.79,
                ["flights"] = new JArray(Flight(14, -10, 10, -7.5), Flight(10, -7.5, 2, -2.5), Flight(2, -2.5, -2, 0)),
            },
        };
        var exit = new JObject {
            ["id"] = "exit-559", ["type"] = "exit", ["x"] = 90, ["y"] = -1, ["z"] = 0, ["rot"] = 2,
            ["cfg"] = new JObject { ["bays"] = 6, ["width"] = 8, ["covered"] = true, ["name"] = "B" },
        };
        AssertXilangHover(Document(stair, Escalator(88), Escalator(90), exit));
    }

    static void AssertXilangHover(StationIndex index) {
        var go = new GameObject("Xilang exit hover probe");
        var prior = StationToolSelection.Settings;
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        var renderers = new IStationViewRenderer[] { new VerticalModuleRenderer(), new StationStreetModuleRenderer() };
        var world = new StationWorldView(go.transform, "xilang-hover", renderers,
            new StationViewAssets { Catalogue = catalogue, Shader = ProbeShader() });
        try {
            world.Build(index.Document, index);
            world.Activate();
            var carried = index.GetModule("exit-559");
            var requestFor = typeof(StationPointerRouter).GetMethod("RequestFor", BindingFlags.NonPublic | BindingFlags.Static);
            Assert.IsNotNull(requestFor);
            StationPlacementRequest Aim(Ray ray, StationPickContext pickContext, StationSceneHit hit, StationModuleRecord source) =>
                (StationPlacementRequest)requestFor.Invoke(null, new object[] { world, ray, pickContext, hit, source, 0 });
            var context = StationPickContext.Default(excludeModuleId: carried.Id);
            StationToolSelection.ApplySettings(new JObject { ["moduleType"] = "exit", ["exitWidth"] = 8 });
            foreach (var target in new[] { (86f, "stair-346"), (88f, "escalator-349"), (90f, "escalator-342") }) {
                bool aimed = false;
                foreach (float y in new[] { -1.6f, -1.35f, -1.1f, -0.85f, -0.6f, -0.35f, 0f, 0.5f, 1f }) {
                    var ray = new Ray(StationCoordinates.Point(new Vector3(target.Item1, y, 5)), Vector3.down);
                    var hit = StationScenePicker.PickRay(world, ray, 0, context);
                    var request = Aim(ray, context, hit, null);
                    if (request.TargetModuleId != target.Item2) continue;
                    aimed = true;
                    foreach (var mode in new[] { request, Aim(ray, context, hit, carried) }) {
                        var plan = StationModulePlacement.Resolve(index, mode);
                        Assert.IsNotNull(plan.Candidate, target.Item2 + ": " + plan.Reason);
                        Assert.AreEqual(8, plan.Candidate.Number("width"));
                        Assert.AreEqual((90, -2, 0, 2), (plan.Candidate.X, plan.Candidate.Y, plan.Candidate.Z, plan.Candidate.Rotation), target.Item2);
                        if (mode.Carried != null) Assert.IsTrue(plan.Ok, plan.Reason);
                    }
                }
                Assert.IsTrue(aimed, "No pointer sample picked " + target.Item2);
            }
        } finally {
            StationToolSelection.ApplySettings(new JObject {
                ["moduleType"] = prior["moduleType"]?.DeepClone() ?? JValue.CreateNull(),
                ["exitWidth"] = prior["exitWidth"]?.DeepClone() ?? JValue.CreateNull(),
            });
            world.Dispose();
            UnityEngine.Object.DestroyImmediate(go);
        }
    }

    [TestCase("guangzhou", 7, 5, "exit-covered-3")]
    [TestCase("guangzhou", 8, 6, "exit-covered-3")]
    [TestCase("hangzhou", 7, 5, "city:hangzhou:exit-canopy-4")]
    [TestCase("hangzhou", 8, 6, "city:hangzhou:exit-canopy-4")]
    [TestCase("shanghai", 7, 5, "city:shanghai:exit-canopy")]
    public void WideCoveredExitResolvesToWidestAvailableCanopy(string city, int width, int bays, string expectedKey) {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "runtime catalogue asset missing");
        var exit = RecordOf(new JObject {
            ["id"] = "wide-canopy", ["type"] = "exit", ["x"] = 12, ["y"] = 12, ["z"] = 0, ["rot"] = 0,
            ["cfg"] = new JObject { ["covered"] = true, ["bays"] = bays, ["width"] = width },
        });
        var visual = ModuleViews.Resolve(exit.Facts, System.Array.Empty<ModuleFacts>(), catalogue, city);
        Assert.IsTrue(visual.HasModel);
        Assert.AreEqual(expectedKey, visual.Key);
    }

    [TestCase("exit")]
    [TestCase("exit-uncovered-2")]
    public void ResolveUsesTheSelectedWidth(string toolType) {
        var index = Document(new JArray { SolidCell(12, 12, 0) });
        for (int width = 3; width <= 8; width++) {
            var plan = StationModulePlacement.Resolve(index, new StationPlacementRequest {
                ToolType = toolType, ExitWidth = width, Hit = Hit(12, 12, 0), Rotation = 1,
            });
            Assert.IsTrue(plan.Ok, plan.Reason);
            Assert.AreEqual(width, plan.Candidate.Number("width"));
            Assert.AreEqual(width - 2, plan.Candidate.Number("bays"));
        }
    }

    [TestCase("exit-doorway-1", "doorway", true)]
    [TestCase("exit-virtual", "virtual", false)]
    public void ExitSurfaceDraftOnlyStoresWidthForTheGroundVariant(string toolType, string style, bool sized) {
        for (int width = 3; width <= 8; width++) {
            var request = new StationPlacementRequest {
                ToolType = toolType, ExitWidth = width, Hit = Hit(12, 12, 0),
            };
            Assert.IsTrue(StationModuleFamilies.TryCreate(request, out var draft, out var reason), reason);
            Assert.AreEqual(style, draft.Text("style"));
            Assert.AreEqual(sized ? width : 0, draft.Number("width"));
        }
    }

    [Test]
    public void ResolveSnapsAFreshExitOntoThePickedRamp() {
        // The source's `buildPlacementModule` order: build at the pointer, then
        // `snapExitToRamp(mod, targetRamp) ?? mod`.
        var ramp = SnapshotRow("straight-stair-south")["ramp"];
        // The stair's upper landing is a ground hole where the run goes through the
        // street, so the fixture gives the head-house an authored solid at its anchor
        // cell — the same support the Zoo street provides.
        var index = Document(new JArray { SolidCell(10, 10, 0) }, SaveModule(ramp));
        var request = new StationPlacementRequest {
            ToolType = "exit-uncovered-2",
            TargetModuleId = "ramp-straight-south",
            Hit = Hit(12, 12, 0),
            Rotation = 0,
        };
        var plan = StationModulePlacement.Resolve(index, request);
        Assert.IsTrue(plan.Ok, "a head-house with a valid plate must resolve: " + plan.Reason);
        var expected = SnapshotRow("straight-stair-south")["result"];
        Assert.AreEqual((int)expected["x"], plan.Candidate.X, "the bay lands on the ramp's upper endpoint");
        Assert.AreEqual((int)expected["y"], plan.Candidate.Y);
        Assert.AreEqual((int)expected["z"], plan.Candidate.Z);
        Assert.AreEqual((int)expected["rot"], plan.Candidate.Rotation);
        Assert.AreEqual("exit", plan.Candidate.Type);
        Assert.AreEqual("A", plan.Candidate.Text("name"), "a fresh head-house takes the next available exit letter");
        Assert.AreEqual(2, (int)plan.Candidate.Number("bays"), "the palette id's bay count");
        Assert.AreEqual("false", plan.Candidate.Text("covered"), "the -uncovered- id drops the canopy");

        // Without the ramp pick the same request keeps the pointer's own cell — the source's
        // `?? mod` fallback, not a refusal.
        var unsnapped = StationModulePlacement.Resolve(index, new StationPlacementRequest {
            ToolType = "exit-uncovered-2", Hit = Hit(12, 12, 0), Rotation = 0,
        });
        Assert.IsTrue(unsnapped.Ok, "the unsnapped fallback still resolves: " + unsnapped.Reason);
        Assert.AreEqual(12, unsnapped.Candidate.X);
        Assert.AreEqual(12, unsnapped.Candidate.Y);
    }

    [Test]
    public void ResolveSnapsAFreshRampIntoTheExitBay() {
        // The bay is A at (10,10,0), two bays, with its two escalator runs already saved —
        // exactly the document the source's `exitRunSnap` reads.
        var exitModule = new JObject {
            ["id"] = "exit-a", ["type"] = "exit", ["x"] = 10, ["y"] = 10, ["z"] = 0, ["rot"] = 0,
            ["w"] = 1, ["d"] = 1, ["h"] = 1,
            ["cfg"] = new JObject { ["name"] = "A", ["inRate"] = 900, ["open"] = true, ["covered"] = false, ["bays"] = 2 },
        };
        var index = Document(exitModule);

        // A fresh straight stair: its base is the pointer cell's exit bay, one storey below
        // and a full run back toward the mouth — not the street cell the pointer hit.
        var stair = StationModulePlacement.Resolve(index, new StationPlacementRequest {
            ToolType = "stair", Hit = Hit(10, 10, 0), Rotation = 0,
        });
        Assert.IsNotNull(stair.Candidate, "the stair candidate is built: " + stair.Reason);
        Assert.AreEqual(10, stair.Candidate.X, "bay 0 column");
        Assert.AreEqual(2, stair.Candidate.Y, "the base is one 8-cell run back");
        Assert.AreEqual(-5, stair.Candidate.Z, "one 5 m rise down");
        Assert.AreEqual(0, stair.Candidate.Rotation, "the run climbs toward the exit's +y");
        Assert.AreEqual(new StationPoint(10, 2, -5), stair.Candidate.From.Value);
        Assert.AreEqual(new StationPoint(10, 10, 0), stair.Candidate.To.Value);
        StringAssert.Contains("\"from\"", stair.Candidate.Text("flights"), "the single flight is authored");
        // Plan 27 ported StationRampCarve corridor validation; this single-storey fixture has
        // no floor at z = -5, so the snapped stair is refused for missing lower landing floor.
        Assert.AreEqual("floor", stair.Reason,
            "a snapped ramp without a lower-storey floor at z = -5 is refused with floor");

        // The escalator's own 30° rung: 9 cells of run, the same 5 m rise.
        var escalator = StationModulePlacement.Resolve(index, new StationPlacementRequest {
            ToolType = "escalator", Hit = Hit(10, 10, 0), Rotation = 0,
        });
        Assert.IsNotNull(escalator.Candidate, "the escalator candidate is built: " + escalator.Reason);
        Assert.AreEqual(1, escalator.Candidate.Y, "9 cells back for the 30° run");
        Assert.AreEqual(-5, escalator.Candidate.Z, "the same storey");
        Assert.AreEqual("30", escalator.Candidate.Text("incline"));
        Assert.AreEqual("up", escalator.Candidate.Text("dir"));
    }
}
