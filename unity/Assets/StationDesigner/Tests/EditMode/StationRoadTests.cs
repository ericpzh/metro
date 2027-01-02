using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

/// <summary>
/// Packet G oracle tests. Every expected value in <c>road-oracle.json</c> comes from
/// the real TypeScript modules (<see cref="""tools/unity-parity/record-station-roads.mjs"""/>);
/// these tests parse the shipped Zoo save and the fixtures with JsonUtility and pin
/// the C# port against that output.
/// </summary>
public class StationRoadTests {
    [Serializable] public sealed class Vec2 { public double x, y; }
    [Serializable] public sealed class Span { public double lo, hi; }
    [Serializable] public sealed class HashRow { public string input; public long hash; }
    [Serializable] public sealed class ConstantsDto {
        public double nodeSnapRadius, crosswalkDepth, step, laneWidth, trafficSpacing, trafficDensity, trafficSpeed,
            maxCatchup, signalGreen, signalAmber, signalClear, followGap;
        public int trafficCapacity;
    }
    [Serializable] public sealed class RecordDto {
        public string id, type, direction, roadside;
        public int x, y, w, d, rot;
        public double z, width, length, laneWidth;
        public bool hasFrom, hasTo, acrossX;
        public int lanes;
        public Vec2 from, to;
        public Vec2[] endpoints;
    }
    [Serializable] public sealed class SegmentDto {
        public string id, sourceId, fromNode, toNode, direction;
        public int x, y, w, d, rot;
        public double z;
        public bool hasFrom, hasTo;
        public Vec2 from, to;
    }
    [Serializable] public sealed class NodeDto {
        public string id;
        public double x, y, z;
        public string[] segments;
    }
    [Serializable] public sealed class JunctionDto {
        public string id;
        public double x0, y0, x1, y1, z;
        public bool uncontrolled;
        public int verticalGreen, horizontalGreen;
    }
    [Serializable] public sealed class EdgeDto {
        public string road, laneKind;
        public int lane, sign, junction;
        public bool axis, hasControl, outerLane, innerFastLane;
        public Vec2 start, end, control;
        public double length;
        public int[] next;
    }
    [Serializable] public sealed class SideDto {
        public int junction;
        public string road;
        public bool axis;
        public int @out;
        public double boundary;
    }
    [Serializable] public sealed class NetworkDto {
        public JunctionDto[] junctions;
        public EdgeDto[] edges;
        public int[] entries;
        public SideDto[] sides;
    }
    [Serializable] public sealed class SnapDto {
        public Vec2 probe;
        public double z, radius;
        public Vec2 point;
        public bool hasNode;
        public string nodeId, roadId, atId;
    }
    [Serializable] public sealed class InkDto {
        public string road;
        public double across, margin;
        public Span[] spans;
    }
    [Serializable] public sealed class CarDto {
        public int id, edge, previousEdge, held;
        public double distance, previousDistance, size, speed, lateralOffset;
        public string kind, variant;
    }
    [Serializable] public sealed class PoseDto {
        public int id, edge;
        public string kind, variant;
        public double x, y, z, heading, lateralOffset;
    }
    [Serializable] public sealed class SignalDto {
        public string junction, phase;
        public bool uncontrolled, axis;
        public double time;
    }
    [Serializable] public sealed class TrafficDto {
        public double time, trafficTime;
        public CarDto[] cars;
        public PoseDto[] poses;
        public SignalDto[] signals;
    }
    [Serializable] public sealed class SectionDto {
        public RecordDto[] records;
        public SegmentDto[] segments;
        public NodeDto[] nodes;
        public NetworkDto network;
        public SnapDto[] snaps;
        public InkDto[] inks;
        public TrafficDto[] traffic;
    }
    [Serializable] public sealed class FixtureDto {
        public string name, description;
        public RoadInputDto[] input;
        public SectionDto expected;
    }
    [Serializable] public sealed class RoadInputDto {
        public string id, type;
        public int x, y, w, d, rot;
        public double z;
        public CfgInputDto cfg;
    }
    [Serializable] public sealed class CfgInputDto {
        public string direction, roadside;
        public double[] from, to;
    }
    [Serializable] public sealed class OracleDto {
        public int schemaVersion;
        public string generatedBy, sourceSha;
        public ConstantsDto constants;
        public HashRow[] hashes;
        public SectionDto zoo;
        public SectionDto tanwei;
        public FixtureDto[] fixtures;
    }
    [Serializable] public sealed class ZooSaveDto { public ZooStaticDto @static; }
    [Serializable] public sealed class ZooStaticDto { public ZooModuleDto[] modules; }
    [Serializable] public sealed class ZooModuleDto {
        public string id, type;
        public int x, y, w, d, rot;
        public double z;
        public CfgInputDto cfg;
    }

    static OracleDto oracle;
    static OracleDto Oracle => oracle ??= JsonUtility.FromJson<OracleDto>(File.ReadAllText(
        Path.Combine(Application.dataPath, "StationDesigner/Tests/EditMode/road-oracle.json")));

    static string ZooSavePath => Path.Combine(Application.dataPath, "StationDesigner/Zoo/ZooSave.json");

    static StationRoadRecord ToRecord(RoadInputDto r) {
        var record = new StationRoadRecord {
            Id = r.id, Type = "road", X = r.x, Y = r.y, Z = r.z, W = r.w, D = r.d,
            Rotation = ((r.rot % 4) + 4) % 4, Direction = r.cfg?.direction ?? "one-way",
            Roadside = StationRoadRecord.NormalizeRoadside(r.cfg?.roadside),
        };
        if (r.cfg?.from != null && r.cfg.from.Length == 2) {
            record.HasFrom = true;
            record.From = new RoadPosition(r.cfg.from[0], r.cfg.from[1]);
        }
        if (r.cfg?.to != null && r.cfg.to.Length == 2) {
            record.HasTo = true;
            record.To = new RoadPosition(r.cfg.to[0], r.cfg.to[1]);
        }
        return record;
    }

    static StationRoadRecord ToRecord(RecordDto r) {
        var record = new StationRoadRecord {
            Id = r.id, Type = "road", X = r.x, Y = r.y, Z = r.z, W = r.w, D = r.d,
            Rotation = ((r.rot % 4) + 4) % 4, Direction = r.direction,
            Roadside = StationRoadRecord.NormalizeRoadside(r.roadside),
            HasFrom = r.hasFrom, HasTo = r.hasTo,
        };
        if (r.hasFrom) record.From = new RoadPosition(r.from.x, r.from.y);
        if (r.hasTo) record.To = new RoadPosition(r.to.x, r.to.y);
        return record;
    }

    static StationRoadRecord ToRecord(ZooModuleDto r) {
        var record = new StationRoadRecord {
            Id = r.id, Type = "road", X = r.x, Y = r.y, Z = r.z, W = r.w, D = r.d,
            Rotation = ((r.rot % 4) + 4) % 4, Direction = r.cfg?.direction ?? "one-way",
            Roadside = StationRoadRecord.NormalizeRoadside(r.cfg?.roadside),
        };
        if (r.cfg?.from != null && r.cfg.from.Length == 2) { record.HasFrom = true; record.From = new RoadPosition(r.cfg.from[0], r.cfg.from[1]); }
        if (r.cfg?.to != null && r.cfg.to.Length == 2) { record.HasTo = true; record.To = new RoadPosition(r.cfg.to[0], r.cfg.to[1]); }
        return record;
    }

    static void Near(double actual, double expected, string message) =>
        Assert.AreEqual(expected, actual, 1e-6, message);

    /* --------------------------------------------------------------- G1 records */

    [Test]
    public void ReadsTheTwoZooRoadRecordsFromStaticModules() {
        var save = JsonUtility.FromJson<ZooSaveDto>(File.ReadAllText(ZooSavePath));
        Assert.NotNull(save?.@static?.modules, "Zoo save has no static.modules");
        var roads = save.@static.modules.Where(m => m.type == "road").Select(ToRecord).ToList();
        Assert.AreEqual(2, roads.Count, "Zoo should carry exactly the two authored roads");
        var fast = roads.Single(r => r.Id == "road-3717");
        var twoWay = roads.Single(r => r.Id == "road-3976");

        Assert.AreEqual("one-way", fast.Direction);
        Assert.AreEqual(3, fast.Rotation, "saved quarter turn");
        Assert.AreEqual(0, fast.Z, "elevation");
        Assert.AreEqual(6, StationRoadLayout.Layout(fast).Width, "carriageway width");
        Assert.AreEqual(86, StationRoadLayout.Layout(fast).Length);
        Assert.AreEqual(2, StationRoadLayout.Layout(fast).Lanes);
        Assert.IsTrue(fast.HasFrom && fast.HasTo);
        Assert.AreEqual(new RoadPosition(31, 3), fast.From, "authored from");
        Assert.AreEqual(new RoadPosition(111, 3), fast.To, "authored to");
        // rot >= 2 reverses one-way flow even though cfg.from/to stays authored left-to-right;
        // this is the source lane-sign rule and the reason the arrow must point -X.
        Assert.AreEqual(-1, StationRoadLayout.LaneSign(fast, 0), "one-way lane flow follows rot, not cfg.from");
        Assert.AreEqual(-1, StationRoadLayout.LaneSign(fast, 1));

        Assert.AreEqual("two-way", twoWay.Direction);
        Assert.AreEqual(3, twoWay.Rotation);
        Assert.AreEqual(12, StationRoadLayout.Layout(twoWay).Width);
        Assert.AreEqual(4, StationRoadLayout.Layout(twoWay).Lanes);
        Assert.AreEqual(new RoadPosition(34, -9), twoWay.From);
        Assert.AreEqual(new RoadPosition(108, -9), twoWay.To);
        CollectionAssert.AreEqual(new[] { 1, 1, -1, -1 },
            Enumerable.Range(0, 4).Select(lane => StationRoadLayout.LaneSign(twoWay, lane)).ToArray(),
            "two-way lanes split around the centre line");
    }

    [Test]
    public void FractionalEndpointsSurviveTheFactsAdapter() {
        var facts = new ModuleFacts {
            Id = "frac-facts", Type = "road", X = -3, Y = -1, Z = 0, Rotation = 1, Width = 17, Depth = 7,
            Config = new ModuleConfig(new Dictionary<string, string> {
                ["direction"] = "one-way", ["from"] = "[0.5,2.25]", ["to"] = "[10.5,2.25]",
            }),
        };
        var record = StationRoadRecord.FromFacts(facts);
        Assert.AreEqual(new RoadPosition(0.5, 2.25), record.From);
        Assert.AreEqual(new RoadPosition(10.5, 2.25), record.To);
        Assert.AreEqual(3.5, StationRoadLayout.Layout(record).LaneWidth, 1e-9, "padding follows roadBetween, not the authored 6 m");
    }

    /* ---------------------------------------------------------------- G1 layout */

    [Test]
    public void ZooSegmentsNodesSnapsAndInkMatchTheOracle() {
        var roads = JsonUtility.FromJson<ZooSaveDto>(File.ReadAllText(ZooSavePath)).@static.modules
            .Where(m => m.type == "road").Select(ToRecord).ToList();
        CompareSection(Oracle.zoo, roads, "zoo", 7654321);
    }

    [Test]
    public void TanweiMultiRoadNetworkAndTrafficMatchTheOracle() {
        var records = Oracle.tanwei.records.Select(ToRecord).ToList();
        Assert.AreEqual(10, records.Count, "Tanwei carries ten authored road records");
        Assert.IsTrue(records.Any(r => r.Id == "road-2186-segment-1"), "the shipped demo already contains a split segment");
        var graph = CompareSection(Oracle.tanwei, records, "tanwei", 7654321);
        var network = StationRoadLayout.Network(graph);
        Assert.AreEqual(2, network.Junctions.Count, "Tanwei's crossing forms two controlled junction rectangles");
        Assert.Greater(network.Edges.Count, 20);
        Assert.Greater(network.Edges.Count(e => e.Junction >= 0), 8, "turn connectors are derived for the crossing");
    }

    [Test]
    public void BikeLaneAvenueMatchesOracleWithDedicatedBikeEdgesAndTightStaggeredTraffic() {
        var fixture = Oracle.fixtures.Single(f => f.name == "bike-lane-avenue");
        var roads = fixture.input.Select(ToRecord).ToList();
        CompareSection(fixture.expected, roads, fixture.name, 2026);
        var net = StationRoadLayout.Network(roads);
        Assert.AreEqual(2, net.Edges.Count(e => e.LaneKind == RoadTrafficLaneKind.Motor), "2 motor carriageway lanes");
        Assert.AreEqual(2, net.Edges.Count(e => e.LaneKind == RoadTrafficLaneKind.Bike), "2 dedicated shoulder bike-lane edges");
        var traffic = StationRoadTrafficFor(net, 2026);
        traffic.Advance(16.2);
        var motorCars = traffic.Cars.Where(c => traffic.Network.Edges[c.Edge].LaneKind == RoadTrafficLaneKind.Motor).ToList();
        var bikeCars = traffic.Cars.Where(c => traffic.Network.Edges[c.Edge].LaneKind == RoadTrafficLaneKind.Bike).ToList();
        Assert.IsNotEmpty(motorCars, "motor lanes carry vehicles");
        Assert.IsNotEmpty(bikeCars, "bike lanes carry two-wheelers");
        Assert.IsTrue(motorCars.All(c => c.Kind != RoadVehicleKind.Scooter), "motor lanes on a bike-lane road carry zero two-wheelers");
        Assert.IsTrue(bikeCars.All(c => c.Kind == RoadVehicleKind.Scooter), "bike lanes carry 100% two-wheelers");
        Assert.IsTrue(bikeCars.Any(c => Math.Abs(c.LateralOffset) >= 0.39 && Math.Abs(c.LateralOffset) <= 0.49),
            "bike-lane two-wheelers occupy two parallel sub-streams cleanly within the 2 m shoulder");
        Assert.IsTrue(bikeCars.Any(c => c.SubStream == 0) && bikeCars.Any(c => c.SubStream == 1),
            "both left and right bike-lane sub-streams are populated");
        int sideBySidePairs = 0;
        for (int s = 0; s < 20; s++) {
            var t = StationRoadTrafficFor(net, 2026 + s);
            t.Advance(60);
            t.Advance(75);
            foreach (var group in t.Cars.Where(c => t.Network.Edges[c.Edge].LaneKind == RoadTrafficLaneKind.Bike).GroupBy(c => c.Edge)) {
                var s0 = group.Where(c => c.SubStream == 0).OrderBy(c => c.Distance).ToList();
                var s1 = group.Where(c => c.SubStream == 1).OrderBy(c => c.Distance).ToList();
                foreach (var stream in new[] { s0, s1 }) {
                    for (int i = 1; i < stream.Count; i++) {
                        double clearance = stream[i].Distance - stream[i - 1].Distance - (stream[i].Size + stream[i - 1].Size) / 2.0;
                        Assert.GreaterOrEqual(clearance, StationRoadTraffic.FollowGapFor(stream[i], stream[i - 1]) - 1e-6);
                    }
                }
                foreach (var a in s0) foreach (var b in s1) {
                    if (Math.Abs(a.Distance - b.Distance) < (a.Size + b.Size) / 2.0) {
                        sideBySidePairs++;
                        Assert.GreaterOrEqual(Math.Abs(a.LateralOffset - b.LateralOffset), 0.78 - 1e-6,
                            "side-by-side riders keep safe handlebar clearance");
                    }
                }
            }
        }
        Assert.Greater(sideBySidePairs, 0, "bikes & mopeds ride side-by-side 2-abreast inside the 2 m bike lane");
    }

    [Test]
    public void RotatedCrossingMatchesTheOracle() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var roads = fixture.input.Select(ToRecord).ToList();
        var graph = CompareSection(fixture.expected, roads, fixture.name, 4242);
        var network = StationRoadLayout.Network(graph);
        Assert.AreEqual(1, network.Junctions.Count, "a crossing is one controlled junction");
        Assert.IsFalse(network.Junctions[0].Uncontrolled);
        Assert.AreEqual(16, network.Junctions[0].X0);
        Assert.AreEqual(24, network.Junctions[0].X1);
        Assert.AreEqual(3, network.Junctions[0].Y1);
    }

    [Test]
    public void OverpassAtAnotherElevationDoesNotIntersect() {
        var fixture = Oracle.fixtures.Single(f => f.name == "overpass");
        var roads = fixture.input.Select(ToRecord).ToList();
        var graph = CompareSection(fixture.expected, roads, fixture.name);
        Assert.AreEqual(4, graph.Nodes.Count, "two endpoint nodes per elevation");
        Assert.AreEqual(4, graph.Nodes.Select(node => node.Id).Distinct().Count(), "node ids include elevation");
        var lower = graph.Nodes.Where(node => node.Z == 0).ToArray();
        var upper = graph.Nodes.Where(node => node.Z == 4).ToArray();
        Assert.AreEqual(2, lower.Length);
        Assert.AreEqual(2, upper.Length);
        foreach (var node in lower)
            Assert.IsTrue(node.Segments.All(id => graph.Segment(id).Road.Id == "over-lower"));
        foreach (var node in upper)
            Assert.IsTrue(node.Segments.All(id => graph.Segment(id).Road.Id == "over-upper"));
        Assert.AreEqual(0, StationRoadLayout.Network(graph).Junctions.Count, "an overpass is not a junction");
    }

    [Test]
    public void LegacyRecordWithoutEndpointsDerivesInsetEndpoints() {
        var fixture = Oracle.fixtures.Single(f => f.name == "legacy-no-endpoints");
        var road = ToRecord(fixture.input[0]);
        Assert.IsFalse(road.HasFrom || road.HasTo);
        var ends = StationRoadDocument.Endpoints(road);
        Assert.AreEqual(new RoadPosition(4, 4), ends[0]);
        Assert.AreEqual(new RoadPosition(4, 26), ends[1]);
        CompareSection(fixture.expected, new List<StationRoadRecord> { road }, fixture.name);
    }

    [Test]
    public void FractionalEndpointsMatchTheOracle() {
        var fixture = Oracle.fixtures.Single(f => f.name == "fractional-endpoints");
        var road = ToRecord(fixture.input[0]);
        CompareSection(fixture.expected, new List<StationRoadRecord> { road }, fixture.name);
        var ends = StationRoadDocument.Endpoints(road);
        Assert.AreEqual(.5, ends[0].X);
        Assert.AreEqual(2.25, ends[0].Y);
        Assert.AreEqual(10.5, ends[1].X);
    }

    [Test]
    public void HashAndLaneTurnRulesMatchTheOracle() {
        foreach (var row in Oracle.hashes)
            Assert.AreEqual((uint)row.hash, StationRoadLayout.Hash(row.input), "FNV hash for " + row.input);
        Assert.AreEqual(-1, StationRoadLayout.DriverLaneOrder(false, 1), "increasing lanes run leftward for +X");
        Assert.AreEqual(RoadTurn.Left, StationRoadLayout.Turn(false, 1, true, 1));
        Assert.AreEqual(RoadTurn.Right, StationRoadLayout.Turn(false, 1, true, -1));
        Assert.IsNull(StationRoadLayout.Turn(true, 1, true, -1), "U turns are never offered");
        CollectionAssert.AreEqual(new[] { RoadTurn.Straight, RoadTurn.Right },
            StationRoadLayout.LaneMovements(1, 2, new[] { RoadTurn.Straight, RoadTurn.Right, RoadTurn.Left }).ToArray());
        CollectionAssert.AreEqual(new[] { RoadTurn.Left, RoadTurn.Straight },
            StationRoadLayout.LaneMovements(0, 1, new[] { RoadTurn.Left, RoadTurn.Straight }).ToArray());
    }

    [Test]
    public void UnresolvedRoadProducesAnExplicitDiagnosticAndNoView() {
        var root = new GameObject("road-diagnostic-test");
        try {
            var broken = StationRoadRecord.Create("road-broken", 0, 0, 0, 0, 6, 1, "one-way");
            var view = StationRoadView.BuildRecords(root.transform, new[] { broken },
                Shader.Find("Universal Render Pipeline/Lit"));
            Assert.AreEqual(0, view.Roads);
            Assert.IsTrue(view.Diagnostics.Any(d => d.ModuleId == "road-broken" && d.Code == "road-invalid-extent"),
                "diagnostic must name the module id: " + string.Join(";", view.Diagnostics));
            Assert.IsNull(root.transform.Find("road road-broken"), "no stand-in box may claim success");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    /* ----------------------------------------------------------------- G2 view */

    static StationRoadView BuildZooView(Transform parent, out List<StationRoadRecord> roads) {
        roads = JsonUtility.FromJson<ZooSaveDto>(File.ReadAllText(ZooSavePath)).@static.modules
            .Where(m => m.type == "road").Select(ToRecord).ToList();
        return StationRoadView.BuildRecords(parent, roads, Shader.Find("Universal Render Pipeline/Lit"));
    }

    [Test]
    public void RoadViewDrawsBothZooRoadsFromTheirTrueLayout() {
        var root = new GameObject("road-view-test");
        try {
            var view = BuildZooView(root.transform, out var roads);
            Assert.AreEqual(2, view.Roads);
            Assert.AreEqual(0, view.SignalsBuilt, "parallel Zoo roads have no junction");
            var fast = root.transform.Find("road road-3717");
            Assert.NotNull(fast, "road-3717 group missing");
            var deck = fast.Find("deck");
            Assert.NotNull(deck, "deck renderer missing");
            var mesh = deck.GetComponent<MeshFilter>().sharedMesh;
            Assert.NotNull(mesh);
            var bounds = mesh.bounds;
            Assert.AreEqual(86, bounds.size.x, .01, "authored length along x");
            Assert.AreEqual(6, bounds.size.z, .01, "authored width along plan y");
            Assert.AreEqual(71, bounds.center.x, .01);
            Assert.AreEqual(3, bounds.center.z, .01, "plan y maps to Unity z");
            Assert.GreaterOrEqual(bounds.max.y, 1.02f, "deck sits above the elevation-0 floor top (1.0)");
            Assert.NotNull(fast.GetComponent<BoxCollider>(), "each road needs a pick collider");
            Assert.NotNull(fast.GetComponent<RoadPiece>());
            Assert.AreEqual("road-3717", fast.GetComponent<RoadPiece>().moduleId);
            Assert.NotNull(fast.Find("curb"));
            Assert.NotNull(fast.Find("markings"));
            Assert.IsNull(fast.Find("markings-yellow"), "the one-way road has no centre line");
            Assert.Greater(view.MarkingSpans, 4);
            var twoWay = root.transform.Find("road road-3976");
            Assert.NotNull(twoWay);
            Assert.NotNull(twoWay.Find("markings-yellow"), "two-way centre line is on road-3976");
            var twoWayDeck = twoWay.Find("deck").GetComponent<MeshFilter>().sharedMesh;
            Assert.AreEqual(12, twoWayDeck.bounds.size.z, .01);
            var collider = fast.GetComponent<BoxCollider>();
            Assert.IsTrue(view.TryModuleId(collider, out var picked));
            Assert.AreEqual("road-3717", picked);
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void CrossingViewAddsSignalsCrosswalksStopLinesAndJunctionGaps() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var records = fixture.input.Select(ToRecord).ToList();
        var root = new GameObject("road-crossing-view-test");
        try {
            var view = StationRoadView.BuildRecords(root.transform, records, Shader.Find("Universal Render Pipeline/Lit"));
            Assert.AreEqual(2, view.Roads);
            Assert.AreEqual(4, view.Arrows, "one arrival arrow per approach lane");
            Assert.AreEqual(3, view.SignalsBuilt, "shared approach signals dedupe per junction/axis/sign");
            Assert.AreEqual(3, view.StopLines);
            Assert.AreEqual(28, view.Crosswalks, "zebra stripes on all four junction sides");
            view.SetSimTime(0);
            var phases = view.Signals.Select(head => StationRoadLayout.Signal(head.Junction, head.Axis, 0)).Distinct().ToArray();
            Assert.Greater(phases.Length, 0);
            foreach (var head in view.Signals) {
                var active = StationRoadLayout.Signal(head.Junction, head.Axis, 0);
                var expected = active == RoadSignalPhase.Red ? 0 : active == RoadSignalPhase.Amber ? 1 : 2;
                var unlit = view.Signals.Count == 0 ? null : head.Lenses[(expected + 1) % 3].sharedMaterial;
                Assert.NotNull(head.Lenses[expected].sharedMaterial);
                Assert.NotNull(unlit);
            }
            // Markings are clipped against the crossing, so no white vertex may sit
            // inside the junction rectangle: paint and zebra gaps are real geometry.
            var white = root.transform.Find("road cross-x").Find("markings").GetComponent<MeshFilter>().sharedMesh;
            Assert.LessOrEqual(white.bounds.size.x, 46f);
            foreach (var vertex in white.vertices)
                Assert.IsFalse(vertex.x > 16.2f && vertex.x < 23.8f && vertex.z > -2.8f && vertex.z < 2.8f,
                    $"paint vertex {vertex} enters the junction gap");
            Assert.Greater(view.MarkingSpans, 8);
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void RoadEditPreviewSnapsCommitsDeletesAndValidatesRevision() {
        var roads = JsonUtility.FromJson<ZooSaveDto>(File.ReadAllText(ZooSavePath)).@static.modules
            .Where(m => m.type == "road").Select(ToRecord).ToList();
        var graph = StationRoadDocument.Read(roads);
        var request = new RoadEditRequest {
            mode = "add", z = 0, from = new[] { 45.0, 2.0 }, to = new[] { 75.0, 2.0 },
            width = 6, direction = "one-way", rot = 1, expectedRevision = 7,
        };
        var preview = StationRoadEdits.Preview(graph, request);
        Assert.IsTrue(preview.Valid, "preview should be valid: " + preview.Code);
        Assert.AreEqual(new RoadPosition(45, 3), preview.Candidate.From, "start snaps to the existing centre line");
        Assert.AreEqual(new RoadPosition(75, 3), preview.Candidate.To);
        Assert.AreEqual(30, preview.Length, 1e-9);

        var rejected = StationRoadEdits.Commit(graph, request, 8, 4299, roads.Select(r => r.Id));
        Assert.IsFalse(rejected.Accepted);
        Assert.AreEqual("revision-mismatch", rejected.Code);
        Assert.AreEqual(0, rejected.Next.Count, "a rejected command cannot change the document");

        var committed = StationRoadEdits.Commit(graph, request, 7, 4299, roads.Select(r => r.Id));
        Assert.IsTrue(committed.Accepted, committed.Code);
        Assert.AreEqual("road.add", committed.Kind);
        Assert.AreEqual(3, committed.Next.Count);
        Assert.AreEqual(2, committed.Previous.Count);
        Assert.IsTrue(committed.Next.Any(r => r.Id == committed.Record.Id));
        Assert.IsFalse(string.IsNullOrEmpty(committed.Record.Id));
        var afterAdd = StationRoadDocument.Read(committed.Next);
        Assert.AreEqual(3, afterAdd.Authored.Count);

        var delete = new RoadEditRequest {
            mode = "delete", z = 0, from = new[] { 50.0, 2.0 }, expectedRevision = 7,
        };
        var deletePreview = StationRoadEdits.Preview(graph, delete);
        Assert.IsTrue(deletePreview.Valid, deletePreview.Code);
        Assert.AreEqual("road-3717", deletePreview.Candidate.Id);
        Assert.AreEqual("road-3717", deletePreview.SourceId, "the source module id is kept beside the derived segment");
        var removed = StationRoadEdits.Commit(graph, delete, 7, 4299, roads.Select(r => r.Id));
        Assert.IsTrue(removed.Accepted, removed.Code);
        Assert.AreEqual("road.delete", removed.Kind);
        Assert.AreEqual("road-3717", removed.SourceId, "commit reports the authored source id, not a split id");
        Assert.AreEqual(2, removed.Previous.Count);
        Assert.AreEqual(1, removed.Next.Count);
        Assert.IsFalse(removed.Next.Any(r => r.Id == "road-3717"));
        Assert.IsTrue(removed.Next.Any(r => r.Id == "road-3976"));

        var undo = StationRoadEdits.Undo(removed.Previous, 8, 8);
        Assert.IsTrue(undo.Accepted);
        Assert.AreEqual(2, undo.Next.Count);
        var staleUndo = StationRoadEdits.Undo(removed.Previous, 9, 8);
        Assert.IsFalse(staleUndo.Accepted);
        Assert.AreEqual("revision-mismatch", staleUndo.Code);

        // A delete on a split stroke must still report the authored source id: the
        // added road overlaps road-3717, so the hit rectangle is -segment-1.
        var splitDelete = new RoadEditRequest {
            mode = "delete", z = 0, from = new[] { 50.0, 2.0 }, expectedRevision = 7,
        };
        var splitPreview = StationRoadEdits.Preview(afterAdd, splitDelete);
        Assert.IsTrue(splitPreview.Valid, splitPreview.Code);
        Assert.AreEqual("road-3717", splitPreview.SourceId);
        var splitRemoved = StationRoadEdits.Commit(afterAdd, splitDelete, 7, 4299, committed.Next.Select(r => r.Id));
        Assert.IsTrue(splitRemoved.Accepted, splitRemoved.Code);
        Assert.AreEqual("road-3717", splitRemoved.SourceId);
        Assert.IsFalse(splitRemoved.Next.Any(r => r.Id == splitPreview.Candidate.Id));
        Assert.IsTrue(splitRemoved.Next.Any(r => r.Id == "road-3976"));
        Assert.IsTrue(splitRemoved.Next.Any(r => r.Id == committed.Record.Id));
    }

    [Test]
    public void RoadEditAllowsSupportedUndergroundAndRefusesUnsupportedOrOverlongDrags() {
        var graph = StationRoadDocument.Read(Array.Empty<StationRoadRecord>());
        var belowUnsupported = StationRoadEdits.Preview(graph, new RoadEditRequest {
            mode = "add", z = -5, from = new[] { 0.0, 0.0 }, to = new[] { 10.0, 0.0 }, width = 6, direction = "one-way", rot = 1,
        }, new EmptySurfaceContext());
        Assert.IsFalse(belowUnsupported.Valid);
        Assert.AreEqual("road-ground", belowUnsupported.Code);

        var belowSupported = StationRoadEdits.Preview(graph, new RoadEditRequest {
            mode = "add", z = -5, from = new[] { 0.0, 0.0 }, to = new[] { 10.0, 0.0 }, width = 6, direction = "one-way", rot = 1,
        }, new FlatFloorSurfaceContext(-5));
        Assert.IsTrue(belowSupported.Valid, "supported B1 road at z = -5 must be allowed: " + belowSupported.Code);
        Assert.AreEqual(-5.0, belowSupported.Candidate.Z, 1e-6);

        var huge = StationRoadEdits.Preview(graph, new RoadEditRequest {
            mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 2000.0, 0.0 }, width = 6, direction = "one-way", rot = 1,
        });
        Assert.IsFalse(huge.Valid);
        Assert.AreEqual("drag-too-large", huge.Code);
    }

    sealed class FlatFloorSurfaceContext : IRoadSurfaceContext {
        readonly double floorZ;
        public FlatFloorSurfaceContext(double floorZ) { this.floorZ = floorZ; }
        public bool IsSolid(int x, int y, double z) => z == floorZ;
        public bool IsExitFloor(int x, int y, double z) => false;
        public bool IsGroundHole(int x, int y, double z) => false;
        public bool IsTrack(int x, int y, double z) => false;
        public bool OverlapsModuleEnvelope(StationRoadRecord candidate) => false;
    }

    /* --------------------------------------------------------------- G3 traffic */

    [Test]
    public void TrafficSnapshotsMatchTheOracleAndKeepPosesOnTheDeck() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var roads = fixture.input.Select(ToRecord).ToList();
        var network = StationRoadLayout.Network(roads);
        var traffic = StationRoadTrafficFor(network, 4242);
        foreach (var row in fixture.expected.traffic) {
            traffic.Advance(row.time);
            Near(traffic.Time, row.trafficTime, "stepped traffic time at " + row.time);
            var cars = traffic.Cars;
            Assert.AreEqual(row.cars.Length, cars.Count, "cars at " + row.time);
            for (int i = 0; i < cars.Count; i++) {
                var car = cars[i];
                var expected = row.cars[i];
                Assert.AreEqual(expected.id, car.Id);
                Assert.AreEqual(expected.edge, car.Edge);
                Assert.AreEqual(expected.previousEdge, car.PreviousEdge);
                Near(car.Distance, expected.distance, "distance at " + row.time);
                Near(car.PreviousDistance, expected.previousDistance, "previous distance");
                Assert.AreEqual(expected.kind, car.Kind.ToString().ToLowerInvariant());
                Near(car.Size, expected.size, "size");
                Assert.AreEqual(expected.held, car.Held);
                Assert.AreEqual(expected.variant, traffic.VariantOf(car), "package variant");
            }
            var poses = new List<RoadVehiclePose>();
            traffic.Sample(row.time, poses);
            Assert.AreEqual(row.poses.Length, poses.Count);
            for (int i = 0; i < poses.Count; i++) {
                Near(poses[i].X, row.poses[i].x, "pose x");
                Near(poses[i].Y, row.poses[i].y, "pose y");
                Near(poses[i].Z, row.poses[i].z, "pose z");
                Near(poses[i].Heading, row.poses[i].heading, "pose heading");
                Assert.AreEqual(row.poses[i].variant, poses[i].Variant);
            }
            foreach (var signal in row.signals) {
                var junction = network.Junctions.Single(j => j.Id == signal.junction);
                Assert.AreEqual(signal.phase, StationRoadLayout.Signal(junction, signal.axis, row.time).ToString().ToLowerInvariant());
            }
        }
    }

    [Test]
    public void TrafficPausesResumesSeeksResetAndNeverCrossesAProhibitedTurn() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var network = StationRoadLayout.Network(fixture.input.Select(ToRecord).ToList());
        var traffic = StationRoadTrafficFor(network, 4242);
        traffic.Advance(9.9);
        var cars = traffic.Cars.Select(c => (c.Id, c.Edge, c.Distance)).ToArray();
        traffic.Advance(9.9);
        CollectionAssert.AreEqual(cars, traffic.Cars.Select(c => (c.Id, c.Edge, c.Distance)).ToArray(),
            "re-sending the same sim time must not step or respawn");
        traffic.Advance(9.7);
        Near(traffic.Time, 9.7, "a backwards seek resets the bounded history");
        var fresh = StationRoadTrafficFor(network, 4242);
        fresh.Advance(9.7);
        CollectionAssert.AreEqual(fresh.Cars.Select(c => (c.Id, c.Edge, c.Distance)).ToArray(),
            traffic.Cars.Select(c => (c.Id, c.Edge, c.Distance)).ToArray(), "seek reset is deterministic");
        // Every connector the network offers is a legal movement; U turns are absent.
        for (int i = 0; i < network.Edges.Count; i++) {
            var edge = network.Edges[i];
            if (edge.Junction < 0) continue;
            Assert.IsTrue(edge.Next.Count > 0, "connector has a destination");
            foreach (int next in edge.Next) {
                var exit = network.Edges[next];
                Assert.IsNotNull(StationRoadLayout.Turn(edge.Axis, edge.Sign, exit.Axis, exit.Sign),
                    $"edge {i} offers an illegal U turn via {next}");
            }
        }
        // Run a minute of traffic: every car stays on a real edge and the connectors
        // it may take are only the legal turns the network built.
        for (int step = 0; step < 600; step++) {
            traffic.Advance(9.7 + (step + 1) * .1);
            foreach (var car in traffic.Cars) {
                Assert.GreaterOrEqual(car.Edge, 0);
                Assert.Less(car.Edge, network.Edges.Count);
                var edge = network.Edges[car.Edge];
                foreach (int next in edge.Next) {
                    var exit = network.Edges[next];
                    Assert.IsNotNull(StationRoadLayout.Turn(edge.Axis, edge.Sign, exit.Axis, exit.Sign),
                        $"car {car.Id} could take an illegal turn {car.Edge}->{next}");
                }
            }
        }
        Assert.Greater(traffic.Cars.Count, 0, "traffic keeps flowing after a minute");
    }

    [Test]
    public void VehicleViewsRenderTheSampledPosesAtDeckHeight() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var network = StationRoadLayout.Network(fixture.input.Select(ToRecord).ToList());
        var traffic = StationRoadTrafficFor(network, 4242);
        traffic.Advance(17.7);
        var root = new GameObject("vehicle-view-test");
        try {
            var view = RoadVehicleViews.Build(root.transform, traffic, Shader.Find("Universal Render Pipeline/Lit"));
            view.Render(17.7);
            Assert.Greater(view.VisibleVehicles, 0, "ambient traffic should pose at least one car");
            Assert.AreEqual(view.VisibleVehicles, view.Cars + view.Buses + view.Scooters);
            foreach (var pose in view.Poses) {
                Assert.IsTrue(Metro.View.RoadVehicleViewKeys.MovingVariants.Contains(pose.Variant),
                    "unexpected variant " + pose.Variant);
                Assert.AreEqual(1.05, pose.Z, 1e-9, "vehicles ride above the elevation-0 deck");
            }
            var ids = view.Poses.Select(p => p.Id).Distinct().Count();
            Assert.AreEqual(view.Poses.Count, ids);
            view.Render(17.8);
            Assert.Greater(view.VisibleVehicles, 0, "re-render keeps pooled instances");
            Assert.AreEqual(view.Poses.Count, view.VisibleVehicles, "pool reuse must not leave stale vehicles");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void HiddenRoadPosesAreFilteredBeforeAPoolSlotIsEnabled() {
        var fixture = Oracle.fixtures.Single(f => f.name == "rotated-crossing");
        var network = StationRoadLayout.Network(fixture.input.Select(ToRecord).ToList());
        var traffic = StationRoadTrafficFor(network, 4242);
        traffic.Advance(17.7);
        var root = new GameObject("vehicle-filter-test");
        try {
            var view = RoadVehicleViews.Build(root.transform, traffic, Shader.Find("Universal Render Pipeline/Lit"));
            view.Render(17.7, _ => false);
            Assert.Greater(view.SampledVehicles, 0, "the simulation still sampled traffic");
            Assert.AreEqual(0, view.VisibleVehicles, "a refused level draws nobody");
            Assert.AreEqual(view.SampledVehicles, view.FilteredVehicles, "every pose was filtered");
            foreach (var pool in root.GetComponentsInChildren<Transform>(true)) {
                if (!pool.name.StartsWith("vehicle ", StringComparison.Ordinal)) continue;
                Assert.IsFalse(pool.gameObject.activeSelf, "a filtered pool slot cannot stay enabled");
            }

            // The same slots are reused when the storey comes back: the first visible pass
            // must re-pose and re-enable them, never leave the hidden frame's transforms.
            traffic.Advance(30.0);
            view.Render(30.0, pose => pose.RoadZ >= 0);
            Assert.Greater(view.VisibleVehicles, 0, "the street storey draws its traffic again");
            Assert.AreEqual(0, view.FilteredVehicles);
            var ids = new HashSet<int>();
            foreach (var pose in view.Poses) {
                Assert.IsFalse(string.IsNullOrEmpty(pose.RoadId), "a pose names its source road");
                Assert.AreEqual(0d, pose.RoadZ, 1e-9, "the Zoo road is at street level");
                Assert.IsTrue(ids.Add(pose.Id), "a pool slot shows one pose");
                Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance), "pose " + pose.Id + " is drawn");
                Assert.IsTrue(instance.gameObject.activeSelf);
            }
            Assert.AreEqual(view.Mopeds + view.Bicycles, view.Riders,
                "road riders are counted separately from the station crowd");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void StationRoadRendererRegistersBothZooRoadsInTheStagedWorld() {
        var read = Metro.Persistence.StationDocumentReader.Read(File.ReadAllText(ZooSavePath), Metro.Build.StationSource.None);
        Assert.NotNull(read.Document, "A's reader must accept the shipped Zoo save");
        var parent = new GameObject("road-renderer-world");
        Metro.App.StationWorldView world = null;
        try {
            var renderer = new StationRoadRenderer();
            world = new Metro.App.StationWorldView(parent.transform, "road-test-world",
                new Metro.App.IStationViewRenderer[] { renderer });
            world.Build(read.Document, read.Index);
            world.Activate();
            Assert.AreEqual(2, world.Summary().ByRole["roads"], "both Zoo roads register under the roads role");
            Assert.IsTrue(world.TryGetModule("road-3717", out var fast));
            Assert.NotNull(fast.View);
            Assert.IsTrue(fast.HasBounds);
            Assert.AreEqual(2, renderer.Records.Length);
            Assert.NotNull(renderer.View);
            renderer.Update(12.3);
            Assert.NotNull(renderer.View);
            Assert.NotNull(renderer.Traffic);
            Assert.AreEqual(0, renderer.View.SignalsBuilt, "no Zoo junction");
        } finally {
            world?.Dispose();
            UnityEngine.Object.DestroyImmediate(parent);
        }
    }

    [Test]
    public void RendererStateSurvivesThePreviousWorldsRelease() {
        var read = Metro.Persistence.StationDocumentReader.Read(File.ReadAllText(ZooSavePath), Metro.Build.StationSource.None);
        Assert.NotNull(read.Document);
        var renderer = new StationRoadRenderer();
        var parentA = new GameObject("world-a");
        var parentB = new GameObject("world-b");
        var worldA = new Metro.App.StationWorldView(parentA.transform, "world-a",
            new Metro.App.IStationViewRenderer[] { renderer });
        var worldB = (Metro.App.StationWorldView)null;
        try {
            worldA.Build(read.Document, read.Index);
            worldA.Activate();
            worldB = new Metro.App.StationWorldView(parentB.transform, "world-b",
                new Metro.App.IStationViewRenderer[] { renderer });
            worldB.Build(read.Document, read.Index);
            var stagedView = renderer.View;
            Assert.NotNull(stagedView);
            // This is the install order: the candidate builds first, then the previous
            // world is disposed. That Release must not clear the candidate's state.
            worldA.Dispose();
            Assert.IsNotNull(renderer.View, "the replaced world's Release cleared the candidate state");
            Assert.AreSame(stagedView, renderer.View);
            Assert.NotNull(renderer.Traffic);
            renderer.Update(2.0);
        } finally {
            worldB?.Dispose();
            UnityEngine.Object.DestroyImmediate(parentA);
            UnityEngine.Object.DestroyImmediate(parentB);
        }
    }

    /* ---------------------------------------------------------------- helpers */

    sealed class EmptySurfaceContext : IRoadSurfaceContext {
        public bool IsSolid(int x, int y, double z) => false;
        public bool IsExitFloor(int x, int y, double z) => false;
        public bool IsGroundHole(int x, int y, double z) => false;
        public bool IsTrack(int x, int y, double z) => false;
        public bool OverlapsModuleEnvelope(StationRoadRecord candidate) => false;
    }

    static StationRoadTraffic StationRoadTrafficFor(RoadNetwork network, int seed) =>
        new StationRoadTraffic(StationRoadLayout.TrafficNetwork(network), seed);

    static RoadGraph CompareSection(SectionDto expected, List<StationRoadRecord> input, string label, int? trafficSeed = null) {
        var graph = StationRoadDocument.Read(input);
        Assert.AreEqual(0, graph.Diagnostics.Count, label + " diagnostics: " + string.Join(";", graph.Diagnostics));
        Assert.AreEqual(expected.records.Length, input.Count, label + " record count");
        for (int i = 0; i < input.Count; i++) {
            var a = input[i];
            var e = expected.records[i];
            Assert.AreEqual(e.id, a.Id, $"{label} record {i} id");
            Assert.AreEqual(e.x, a.X, $"{label} {a.Id} x");
            Assert.AreEqual(e.y, a.Y, $"{label} {a.Id} y");
            Near(a.Z, e.z, $"{label} {a.Id} z");
            Assert.AreEqual(e.w, a.W, $"{label} {a.Id} w");
            Assert.AreEqual(e.d, a.D, $"{label} {a.Id} d");
            Assert.AreEqual(e.rot, a.Rotation, $"{label} {a.Id} rot");
            Assert.AreEqual(e.direction, a.Direction, $"{label} {a.Id} direction");
            var layout = StationRoadLayout.Layout(a);
            Assert.AreEqual(e.acrossX, layout.AcrossX, $"{label} {a.Id} acrossX");
            Near(layout.Width, e.width, $"{label} {a.Id} width");
            Near(layout.Length, e.length, $"{label} {a.Id} length");
            Assert.AreEqual(e.lanes, layout.Lanes, $"{label} {a.Id} lanes");
            Near(layout.LaneWidth, e.laneWidth, $"{label} {a.Id} laneWidth");
            var ends = StationRoadDocument.Endpoints(a);
            Near(ends[0].X, e.endpoints[0].x, $"{label} {a.Id} endpoint 0 x");
            Near(ends[0].Y, e.endpoints[0].y, $"{label} {a.Id} endpoint 0 y");
            Near(ends[1].X, e.endpoints[1].x, $"{label} {a.Id} endpoint 1 x");
            Near(ends[1].Y, e.endpoints[1].y, $"{label} {a.Id} endpoint 1 y");
        }

        Assert.AreEqual(expected.segments.Length, graph.Segments.Count, label + " segments");
        for (int i = 0; i < graph.Segments.Count; i++) {
            var a = graph.Segments[i];
            var e = expected.segments[i];
            Assert.AreEqual(e.id, a.Road.Id, $"{label} segment {i} id");
            Assert.AreEqual(e.sourceId, a.SourceId, $"{label} segment {i} source");
            Assert.AreEqual(e.fromNode, a.FromNodeId, $"{label} segment {i} from node");
            Assert.AreEqual(e.toNode, a.ToNodeId, $"{label} segment {i} to node");
            Assert.AreEqual(e.x, a.Road.X, $"{label} segment {i} x");
            Assert.AreEqual(e.y, a.Road.Y, $"{label} segment {i} y");
            Assert.AreEqual(e.w, a.Road.W, $"{label} segment {i} w");
            Assert.AreEqual(e.d, a.Road.D, $"{label} segment {i} d");
        }
        Assert.AreEqual(expected.nodes.Length, graph.Nodes.Count, label + " nodes");
        for (int i = 0; i < graph.Nodes.Count; i++) {
            var a = graph.Nodes[i];
            var e = expected.nodes[i];
            Assert.AreEqual(e.id, a.Id, $"{label} node {i} id");
            Near(a.X, e.x, $"{label} node {i} x");
            Near(a.Y, e.y, $"{label} node {i} y");
            Near(a.Z, e.z, $"{label} node {i} z");
            CollectionAssert.AreEqual(e.segments, a.Segments.ToArray(), $"{label} node {i} segments");
        }

        var network = StationRoadLayout.Network(graph);
        Assert.AreEqual(expected.network.junctions.Length, network.Junctions.Count, label + " junctions");
        for (int i = 0; i < network.Junctions.Count; i++) {
            var a = network.Junctions[i];
            var e = expected.network.junctions[i];
            Assert.AreEqual(e.id, a.Id, $"{label} junction {i} id");
            Near(a.X0, e.x0, $"{label} junction {i} x0");
            Near(a.Y0, e.y0, $"{label} junction {i} y0");
            Near(a.X1, e.x1, $"{label} junction {i} x1");
            Near(a.Y1, e.y1, $"{label} junction {i} y1");
            Near(a.Z, e.z, $"{label} junction {i} z");
            Assert.AreEqual(e.uncontrolled, a.Uncontrolled, $"{label} junction {i} uncontrolled");
            Assert.AreEqual(e.verticalGreen, a.VerticalGreen, $"{label} junction {i} vertical green");
            Assert.AreEqual(e.horizontalGreen, a.HorizontalGreen, $"{label} junction {i} horizontal green");
        }
        Assert.AreEqual(expected.network.edges.Length, network.Edges.Count, label + " edges");
        for (int i = 0; i < network.Edges.Count; i++) {
            var a = network.Edges[i];
            var e = expected.network.edges[i];
            Assert.AreEqual(e.road, a.Road.Id, $"{label} edge {i} road");
            Assert.AreEqual(e.lane, a.Lane, $"{label} edge {i} lane");
            Assert.AreEqual(e.sign, a.Sign, $"{label} edge {i} sign");
            Assert.AreEqual(e.axis, a.Axis, $"{label} edge {i} axis");
            Near(a.Start.X, e.start.x, $"{label} edge {i} start.x");
            Near(a.Start.Y, e.start.y, $"{label} edge {i} start.y");
            Near(a.End.X, e.end.x, $"{label} edge {i} end.x");
            Near(a.End.Y, e.end.y, $"{label} edge {i} end.y");
            Near(a.Length, e.length, $"{label} edge {i} length");
            Assert.AreEqual(e.junction, a.Junction, $"{label} edge {i} junction");
            Assert.AreEqual(e.hasControl, a.HasControl, $"{label} edge {i} control flag");
            if (a.HasControl) {
                Near(a.Control.X, e.control.x, $"{label} edge {i} control.x");
                Near(a.Control.Y, e.control.y, $"{label} edge {i} control.y");
            }
            CollectionAssert.AreEqual(e.next, a.Next.ToArray(), $"{label} edge {i} next");
        }
        CollectionAssert.AreEqual(expected.network.entries, network.Entries.ToArray(), label + " entries");
        var sides = StationRoadLayout.JunctionSides(network);
        Assert.AreEqual(expected.network.sides.Length, sides.Count, label + " junction sides");
        for (int i = 0; i < sides.Count; i++) {
            Assert.AreEqual(expected.network.sides[i].junction, sides[i].Junction, $"{label} side {i} junction");
            Assert.AreEqual(expected.network.sides[i].road, sides[i].Road, $"{label} side {i} road");
            Assert.AreEqual(expected.network.sides[i].axis, sides[i].Axis, $"{label} side {i} axis");
            Assert.AreEqual(expected.network.sides[i].@out, sides[i].Out, $"{label} side {i} out");
            Near(sides[i].Boundary, expected.network.sides[i].boundary, $"{label} side {i} boundary");
        }

        foreach (var e in expected.snaps) {
            var snap = StationRoadDocument.Snap(graph, new RoadPosition(e.probe.x, e.probe.y), e.z, e.radius);
            Near(snap.Point.X, e.point.x, $"{label} snap x");
            Near(snap.Point.Y, e.point.y, $"{label} snap y");
            Assert.AreEqual(e.hasNode, snap.HasNode, $"{label} snap hasNode");
            Assert.AreEqual(e.nodeId, snap.Node?.Id ?? "", $"{label} snap node");
            Assert.AreEqual(e.roadId, snap.Road?.Id ?? "", $"{label} snap road");
            var at = StationRoadDocument.SegmentAt(graph, new RoadPosition(e.probe.x, e.probe.y), e.z);
            Assert.AreEqual(e.atId, at?.Road.Id ?? "", $"{label} snap segment");
        }

        int inkIndex = 0;
        foreach (var road in input) {
            var layout = StationRoadLayout.Layout(road);
            var across = new List<double> { .16, layout.Width - .16, layout.Width / 2, layout.Width / 2 - .13, layout.Width / 2 + .13 };
            for (int lane = 1; lane < layout.Lanes; lane++) across.Add(lane * layout.LaneWidth);
            foreach (double a in across.Distinct()) foreach (double margin in new[] { 0.0, StationRoadLayout.CrosswalkDepth + 1.5 }) {
                var e = expected.inks[inkIndex++];
                Assert.AreEqual(e.road, road.Id, $"{label} ink road");
                Near(e.across, a, $"{label} ink across");
                var spans = StationRoadLayout.InkIntervals(road, input, a, margin);
                Assert.AreEqual(e.spans.Length, spans.Count, $"{label} ink {road.Id} {a} m{margin} spans");
                for (int s = 0; s < spans.Count; s++) {
                    Near(spans[s].Lo, e.spans[s].lo, $"{label} ink lo");
                    Near(spans[s].Hi, e.spans[s].hi, $"{label} ink hi");
                }
            }
        }

        if (trafficSeed.HasValue && expected.traffic.Length > 0) {
            var traffic = StationRoadTrafficFor(network, trafficSeed.Value);
            foreach (var row in expected.traffic) {
                traffic.Advance(row.time);
                Near(traffic.Time, row.trafficTime, $"{label} traffic time");
                Assert.AreEqual(row.cars.Length, traffic.Cars.Count, $"{label} traffic cars at " + row.time);
                for (int i = 0; i < traffic.Cars.Count; i++) {
                    var car = traffic.Cars[i];
                    var e = row.cars[i];
                    Assert.AreEqual(e.id, car.Id);
                    Assert.AreEqual(e.edge, car.Edge);
                    Assert.AreEqual(e.previousEdge, car.PreviousEdge);
                    Near(car.Distance, e.distance, $"{label} traffic distance");
                    Near(car.PreviousDistance, e.previousDistance, $"{label} traffic previous distance");
                    Assert.AreEqual(e.kind, car.Kind.ToString().ToLowerInvariant());
                    Near(car.Size, e.size, $"{label} traffic size");
                    Assert.AreEqual(e.held, car.Held);
                    Assert.AreEqual(e.variant, traffic.VariantOf(car));
                }
                var poses = new List<RoadVehiclePose>();
                traffic.Sample(row.time, poses);
                Assert.AreEqual(row.poses.Length, poses.Count);
                for (int i = 0; i < poses.Count; i++) {
                    Near(poses[i].X, row.poses[i].x, $"{label} pose x");
                    Near(poses[i].Y, row.poses[i].y, $"{label} pose y");
                    Near(poses[i].Z, row.poses[i].z, $"{label} pose z");
                    Near(poses[i].Heading, row.poses[i].heading, $"{label} pose heading");
                    Assert.AreEqual(row.poses[i].variant, poses[i].Variant);
                }
                foreach (var signal in row.signals) {
                    var junction = network.Junctions.Single(candidate => candidate.Id == signal.junction);
                    Assert.AreEqual(signal.phase, StationRoadLayout.Signal(junction, signal.axis, row.time).ToString().ToLowerInvariant(),
                        $"{label} signal phase");
                }
            }
        }
        return graph;
    }

    /* ------------------------------------------------- G3 promoted vehicle prefabs */

    sealed class VehicleExpectation {
        public string Variant, Kind, PrefabPath;
        public float Width, Height, Length;
    }

    /// <summary>
    /// The promoted family's measured bounds from <c>tools/unity-assets/export-vehicle.mjs</c>,
    /// repeated so a builder or import drift cannot pass the traffic renderer. Source
    /// space is X width, Y length, Z height with the tyres on z = 0; the promoted
    /// wrapper maps that to the vehicle-local +Z forward / +Y up convention.
    /// </summary>
    static readonly VehicleExpectation[] Vehicles = {
        new VehicleExpectation { Variant = "suv", Kind = "car", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleSuv.prefab", Width = 2.2211f, Height = 1.6327f, Length = 4.9869f },
        new VehicleExpectation { Variant = "sedan", Kind = "car", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleSedan.prefab", Width = 2.2252f, Height = 1.4429f, Length = 4.9884f },
        new VehicleExpectation { Variant = "bus-orange", Kind = "bus", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleBusOrange.prefab", Width = 2.9900f, Height = 3.2188f, Length = 10.1069f },
        new VehicleExpectation { Variant = "bus-mosaic", Kind = "bus", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleBusMosaic.prefab", Width = 2.9900f, Height = 3.2188f, Length = 10.0987f },
        new VehicleExpectation { Variant = "moped", Kind = "scooter", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleMoped.prefab", Width = .8060f, Height = 1.7126f, Length = 1.8611f },
        new VehicleExpectation { Variant = "bicycle", Kind = "scooter", PrefabPath = "Assets/StationDesigner/Generated/Prefabs/VehicleBicycle.prefab", Width = .6928f, Height = 1.7125f, Length = 1.8757f },
    };

    static Metro.View.RuntimeCatalogue VehicleCatalogue() {
        var catalogue = UnityEditor.AssetDatabase.LoadAssetAtPath<Metro.View.RuntimeCatalogue>(Metro.View.RuntimeCatalogue.AssetPath);
        Assert.IsNotNull(catalogue, "the runtime catalogue asset is missing; run Metro.Editor.RuntimeCatalogue.Generate");
        return catalogue;
    }

    static List<StationRoadRecord> ZooRecords() =>
        JsonUtility.FromJson<ZooSaveDto>(File.ReadAllText(ZooSavePath)).@static.modules
            .Where(m => m.type == "road").Select(ToRecord).ToList();

    static RoadVehicleViews BuildVehicleView(Transform parent, StationRoadTraffic traffic,
        Metro.View.RuntimeCatalogue catalogue, List<string> reports = null) {
        var view = RoadVehicleViews.Build(parent, traffic, Shader.Find("Universal Render Pipeline/Lit"), false, catalogue,
            reports == null ? (Action<string, string>)null : (code, detail) => reports.Add(code + ": " + detail));
        return view;
    }

    static Vector3 PoseForward(RoadVehiclePose pose) =>
        new Vector3((float)Math.Sin(-pose.Heading), 0f, (float)Math.Cos(-pose.Heading));

    /// <summary>Rendered transform == sampled pose for every visible vehicle.</summary>
    static void AssertRenderedPoses(RoadVehicleViews view, string label) {
        Assert.Greater(view.VisibleVehicles, 0, label + ": no vehicles are visible");
        Assert.AreEqual(view.Poses.Count, view.VisibleVehicles, label + ": visible counter matches the sample");
        foreach (var pose in view.Poses) {
            Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance),
                $"{label}: no rendered instance for vehicle {pose.Id}");
            var position = instance.localPosition;
            Assert.AreEqual((float)pose.X, position.x, 2e-4f, $"{label}: vehicle {pose.Id} rendered x");
            Assert.AreEqual((float)pose.Z, position.y, 2e-4f, $"{label}: vehicle {pose.Id} rendered deck height");
            Assert.AreEqual((float)pose.Y, position.z, 2e-4f, $"{label}: vehicle {pose.Id} rendered z");
            Assert.Greater(Vector3.Dot(instance.forward, PoseForward(pose)), .999f,
                $"{label}: vehicle {pose.Id} rendered forward does not follow its heading");
        }
    }

    [Test]
    public void VehicleCatalogueResolvesSixPromotedPrefabsAtTheirAuthoredScaleAndBasis() {
        var catalogue = VehicleCatalogue();
        Assert.GreaterOrEqual(catalogue.Count, 210, "the 204 generated views plus the six vehicle rows");
        var tail = catalogue.Entries.Skip(catalogue.Count - Vehicles.Length).Select(entry => entry.key).ToArray();
        CollectionAssert.AreEqual(Metro.View.RoadVehicleViewKeys.All, tail,
            "vehicle rows must be appended after the generated rows in source variant order");

        foreach (var expected in Vehicles) {
            var key = Metro.View.RoadVehicleViewKeys.ForVariant(expected.Variant);
            var entry = catalogue.Entries.Single(candidate => candidate.key == key);
            Assert.AreEqual("prefab", entry.kind, key + " kind");
            Assert.AreEqual(expected.PrefabPath, entry.prefabPath, key + " prefab path");
            Assert.IsNotNull(catalogue.VehiclePrefab(expected.Variant), key + " has no prefab reference");
            Assert.AreSame(entry.prefab, catalogue.VehiclePrefab(expected.Variant), key + " resolves by variant");
        }

        var roads = ZooRecords();
        var traffic = StationRoadTrafficFor(StationRoadLayout.Network(roads), 17);
        traffic.Advance(0);
        var root = new GameObject("vehicle-prefab-test");
        try {
            var view = BuildVehicleView(root.transform, traffic, catalogue);
            Assert.AreEqual(0, view.MissingPrefabCount, "resolved: " + string.Join(";", view.MissingPrefabs));
            foreach (var expected in Vehicles) {
                var key = Metro.View.RoadVehicleViewKeys.ForVariant(expected.Variant);
                var entry = catalogue.Entries.Single(candidate => candidate.key == key);
                var instance = view.InstantiateVehicle(expected.Variant, root.transform);
                try {
                    Assert.AreEqual(Vector3.one, instance.localScale, expected.Variant + " must not be scaled as a whole");
                    var identity = instance.GetComponent<RoadVehicleKey>();
                    Assert.IsNotNull(identity, expected.Variant + " instance lost its stable key");
                    Assert.AreEqual(expected.Kind, identity.kind, expected.Variant + " key kind");
                    Assert.AreEqual(expected.Variant, identity.variant);
                    Assert.Less(Quaternion.Angle(RoadVehicleViews.PoseCorrection(entry.prefab), Quaternion.identity), .01f,
                        expected.Variant + " prefab basis is already +Z forward / +Y up");

                    // Beam cones and flares extend beyond the physical body.
                    var renderers = instance.GetComponentsInChildren<Renderer>(true)
                        .Where(r => r.transform.parent == instance).ToArray();
                    Assert.Greater(renderers.Length, 0, expected.Variant + " has no renderers");
                    var bounds = renderers[0].bounds;
                    for (int i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
                    Assert.AreEqual(expected.Width, bounds.size.x, .02f, expected.Variant + " width");
                    Assert.AreEqual(expected.Height, bounds.size.y, .02f, expected.Variant + " height");
                    Assert.AreEqual(expected.Length, bounds.size.z, .03f, expected.Variant + " length along +Z");
                    Assert.AreEqual(0f, bounds.min.y, .002f, expected.Variant + " pivot is not on the tyre contact plane");
                    foreach (var renderer in renderers) {
                        Assert.IsNotNull(renderer.sharedMaterial, expected.Variant + " has a missing material");
                        Assert.IsNotNull(renderer.sharedMaterial.shader, expected.Variant + " material has no shader");
                        StringAssert.DoesNotContain("Error", renderer.sharedMaterial.shader.name,
                            expected.Variant + " material uses an error shader");
                        var materials = renderer.sharedMaterials;
                        Assert.AreEqual(1, materials.Length, expected.Variant + " opaque bin");
                        Assert.AreEqual(1f, materials[0].GetColor("_BaseColor").a, 1e-4f);
                    }

                    var front = instance.GetComponentsInChildren<Transform>(true).FirstOrDefault(child => child.name == "Front");
                    Assert.IsNotNull(front, expected.Variant + " lost its Front basis anchor");
                    Assert.Greater(Vector3.Dot((front.position - instance.position).normalized, Vector3.forward), .999f,
                        expected.Variant + " forward is not +Z");
                    var up = instance.GetComponentsInChildren<Transform>(true).FirstOrDefault(child => child.name == "Up");
                    Assert.IsNotNull(up, expected.Variant + " lost its Up basis anchor");
                    Assert.Greater(Vector3.Dot((up.position - instance.position).normalized, Vector3.up), .999f,
                        expected.Variant + " up is not +Y");
                } finally {
                    UnityEngine.Object.DestroyImmediate(instance.gameObject);
                }
            }
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void ZooTwoWayLanesRenderOppositeDirectionsAtTheSampledPoses() {
        var roads = ZooRecords();
        var network = StationRoadLayout.Network(roads);
        var twoWay = roads.Single(record => record.Id == "road-3976");
        var traffic = StationRoadTrafficFor(network, 4242);
        var poses = new List<RoadVehiclePose>();
        double time = 0;
        RoadVehiclePose positive = default, negative = default;
        bool foundPositive = false, foundNegative = false;
        for (; time <= 30; time += .5) {
            traffic.Advance(time);
            traffic.Sample(time, poses);
            foreach (var pose in poses) {
                var edge = network.Edges[pose.Edge];
                if (edge.Road.Id != twoWay.Id) continue;
                Assert.AreEqual(StationRoadLayout.LaneSign(twoWay, edge.Lane), edge.Sign,
                    "Zoo two-way lane sign at lane " + edge.Lane);
                if (edge.Sign > 0) { positive = pose; foundPositive = true; }
                if (edge.Sign < 0) { negative = pose; foundNegative = true; }
            }
            if (foundPositive && foundNegative) break;
        }
        Assert.IsTrue(foundPositive && foundNegative, "the Zoo two-way road must carry traffic in both lane directions");
        var positiveEdge = network.Edges[positive.Edge];
        var negativeEdge = network.Edges[negative.Edge];
        double pdx = positiveEdge.End.X - positiveEdge.Start.X, pdy = positiveEdge.End.Y - positiveEdge.Start.Y;
        double ndx = negativeEdge.End.X - negativeEdge.Start.X, ndy = negativeEdge.End.Y - negativeEdge.Start.Y;
        double dot = (pdx * ndx + pdy * ndy) / (Math.Sqrt(pdx * pdx + pdy * pdy) * Math.Sqrt(ndx * ndx + ndy * ndy));
        Assert.Less(dot, -.999, "opposite lanes must travel in opposite directions");
        Assert.AreEqual(Math.PI, Math.Abs(Math.IEEERemainder(positive.Heading - negative.Heading, Math.PI * 2)), .01,
            "opposite-lane headings differ by half a turn");

        var root = new GameObject("vehicle-two-way-test");
        try {
            var view = BuildVehicleView(root.transform, traffic, VehicleCatalogue());
            view.Render(time);
            Assert.AreEqual(view.VisibleVehicles, view.PrefabVehicleViews, "the passing path must draw prefabs");
            Assert.AreEqual(0, view.FallbackVehicleViews, "no generated box may be drawn when the catalogue is complete");
            AssertRenderedPoses(view, "Zoo two-way");
            var moved = 0;
            foreach (var pose in view.Poses) {
                Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance));
                var edge = network.Edges[pose.Edge];
                var forward = new Vector3((float)(edge.End.X - edge.Start.X), 0f, (float)(edge.End.Y - edge.Start.Y)).normalized;
                Assert.Greater(Vector3.Dot(instance.forward, forward), .999f,
                    "vehicle " + pose.Id + " faces against its lane");
                if (edge.Road.Id == twoWay.Id) moved++;
            }
            Assert.Greater(moved, 0, "at least one vehicle is on the Zoo two-way road");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void ControlledJunctionStopsThenGoesWhileRenderedPosesTrackTheSample() {
        var fixture = Oracle.fixtures.Single(candidate => candidate.name == "rotated-crossing");
        var records = fixture.input.Select(ToRecord).ToList();
        var network = StationRoadLayout.Network(records);
        var junction = network.Junctions.Single();
        Assert.IsFalse(junction.Uncontrolled, "the fixture junction must be signal controlled");
        var approach = network.Edges[0];
        Assert.AreEqual(RoadSignalPhase.Red, StationRoadLayout.Signal(junction, approach.Axis, 2.0),
            "the approach starts on red");
        Assert.AreEqual(RoadSignalPhase.Green, StationRoadLayout.Signal(junction, approach.Axis, 9.0),
            "the approach turns green on the signal phase");

        var traffic = StationRoadTrafficFor(network, 4242);
        var root = new GameObject("vehicle-junction-test");
        try {
            var view = BuildVehicleView(root.transform, traffic, VehicleCatalogue());
            int lastTick = -1;
            void StepTo(double time) {
                int target = (int)Math.Round(time / .1);
                while (lastTick < target) {
                    lastTick++;
                    traffic.Advance(lastTick * .1);
                }
                view.Render(time);
                AssertRenderedPoses(view, "junction t=" + time.ToString("F1", CultureInfo.InvariantCulture));
            }

            StepTo(2.0);
            var car = traffic.Cars.Single(candidate => candidate.Id == 0);
            Assert.AreEqual(0, car.Edge, "car 0 starts on the western approach");
            double held = car.Distance;
            Assert.Greater(held, 0);
            StepTo(8.9);
            car = traffic.Cars.Single(candidate => candidate.Id == 0);
            Assert.AreEqual(0, car.Edge, "a red approach must hold the car before the junction");
            Assert.AreEqual(held, car.Distance, 1e-9, "the car must not creep while the approach is red");
            StepTo(9.0);
            car = traffic.Cars.Single(candidate => candidate.Id == 0);
            Assert.AreEqual(held, car.Distance, 1e-9, "the signal turns green without teleporting the held car");
            StepTo(10.5);
            car = traffic.Cars.Single(candidate => candidate.Id == 0);
            Assert.AreNotEqual(0, car.Edge, "the car must cross once the approach is green");
            CollectionAssert.Contains(network.Edges[0].Next, car.Edge,
                "the crossing movement must be an allowed turn from the approach edge");
            StepTo(11.9);
            car = traffic.Cars.Single(candidate => candidate.Id == 0);
            Assert.AreEqual(1, car.Edge, "car 0 continues along the legal connector chain");
            CollectionAssert.Contains(network.Edges[8].Next, 1, "edge 8 -> 1 is an allowed movement");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void PauseHoldsRenderedPosesAndResumeDoesNotTeleport() {
        var network = StationRoadLayout.Network(ZooRecords());
        var traffic = StationRoadTrafficFor(network, 17);
        var root = new GameObject("vehicle-pause-test");
        try {
            var view = BuildVehicleView(root.transform, traffic, VehicleCatalogue());
            double time = 5.0;
            for (int tick = 0; tick <= 50; tick++) traffic.Advance(tick * .1);
            // Sample half a step past the stepped time: the source interpolates
            // previous -> current with fraction (time - traffic.time) / step, so the
            // same sample time must reproduce the same paused pose exactly.
            double heldSample = time + .05;
            view.Render(heldSample);
            AssertRenderedPoses(view, "pause");
            var held = new Dictionary<int, (Vector3 position, Quaternion rotation)>();
            foreach (var pose in view.Poses) {
                Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance));
                held[pose.Id] = (instance.localPosition, instance.localRotation);
            }

            // A paused host keeps publishing the same station time; every pooled
            // vehicle must keep its exact pose and nothing may respawn.
            traffic.Advance(time);
            view.Render(heldSample);
            AssertRenderedPoses(view, "paused repeat");
            foreach (var pose in view.Poses) {
                Assert.IsTrue(held.TryGetValue(pose.Id, out var before), "a paused frame changed the vehicle set");
                Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance));
                Assert.AreEqual(before.position, instance.localPosition, "paused position must not change");
                Assert.AreEqual(before.rotation, instance.localRotation, "paused rotation must not change");
            }

            traffic.Advance(time + .1);
            view.Render(time + .15);
            AssertRenderedPoses(view, "resume");
            int moved = 0;
            foreach (var pose in view.Poses) {
                if (!held.TryGetValue(pose.Id, out var before)) continue;
                Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance));
                float distance = Vector3.Distance(before.position, instance.localPosition);
                // CarSpeed (6.2 m/s) * Step (0.1 s) = 0.62 m per tick.
                Assert.LessOrEqual(distance, .65f,
                    "vehicle " + pose.Id + " jumped " + distance.ToString("F2", CultureInfo.InvariantCulture) + " m on resume");
                if (distance > .001f) moved++;
            }
            Assert.Greater(moved, 0, "resume must continue the simulation instead of freezing it");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void VehiclesKeepTheirWheelsOnTheDeckAndStayInsideTheCarriageway() {
        var roads = ZooRecords();
        var network = StationRoadLayout.Network(roads);
        var traffic = StationRoadTrafficFor(network, 17);
        // A's committed cells: the Zoo roads sit on ground z = 0 above the
        // underground station levels, so a solid cell at that elevation would mean
        // a vehicle entered a building volume rather than the carriageway.
        var read = Metro.Persistence.StationDocumentReader.Read(File.ReadAllText(ZooSavePath), Metro.Build.StationSource.None);
        Assert.NotNull(read.Document);
        var solidAtRoadLevel = new HashSet<(int x, int y)>();
        foreach (var cell in read.Document.Cells)
            if (cell.Z == 0 && cell.IsSolid) solidAtRoadLevel.Add((cell.X, cell.Y));
        var root = new GameObject("vehicle-deck-test");
        try {
            var view = BuildVehicleView(root.transform, traffic, VehicleCatalogue());
            double[] samples = { 0, 2.5, 7.3, 13.1 };
            double time = -1;
            foreach (double sample in samples) {
                time = Math.Max(time, sample);
                traffic.Advance(time);
                view.Render(time);
                AssertRenderedPoses(view, "deck t=" + time.ToString("F1", CultureInfo.InvariantCulture));
                foreach (var pose in view.Poses) {
                    var edge = network.Edges[pose.Edge];
                    var record = roads.Single(candidate => candidate.Id == edge.Road.Id);
                    Assert.AreEqual(edge.Road.Z + 1.05, pose.Z, 1e-9, "traffic rides the road's 1.05 m traffic plane");
                    int cellX = (int)Math.Floor(pose.X), cellY = (int)Math.Floor(pose.Y);
                    Assert.IsFalse(solidAtRoadLevel.Contains((cellX, cellY)),
                        "vehicle " + pose.Id + " entered solid building cell " + cellX + "," + cellY);
                    var layout = StationRoadLayout.Layout(record);
                    double across = layout.AcrossX ? pose.X - record.X : pose.Y - record.Y;
                    double along = layout.AcrossX ? pose.Y - record.Y : pose.X - record.X;
                    // The carriageway rectangle is the road record; the curb strips
                    // start at 0.06 m and the sidewalk is outside it entirely.
                    Assert.GreaterOrEqual(across, .0, "vehicle " + pose.Id + " left the carriageway across");
                    Assert.LessOrEqual(across, layout.Width, "vehicle " + pose.Id + " entered the sidewalk across");
                    Assert.GreaterOrEqual(along, .0, "vehicle " + pose.Id + " left the carriageway along");
                    Assert.LessOrEqual(along, layout.Length, "vehicle " + pose.Id + " left the carriageway along");
                    Assert.AreEqual((edge.Lane + .5) * layout.LaneWidth, across, layout.LaneWidth / 2 + .01,
                        "vehicle " + pose.Id + " is not inside its lane band");

                    Assert.IsTrue(view.TryGetRenderedVehicle(pose.Id, out var instance));
                    // Beam cones and flares extend beyond the physical body.
                    var renderers = instance.GetComponentsInChildren<Renderer>(true)
                        .Where(r => r.transform.parent == instance).ToArray();
                    // A rotated wheel's bounds include empty corners. Check the actual tread.
                    float bottom = float.PositiveInfinity;
                    foreach (var renderer in renderers) {
                        if (renderer.name != "wheel") continue;
                        foreach (var vertex in renderer.GetComponent<MeshFilter>().sharedMesh.vertices)
                            bottom = Mathf.Min(bottom, renderer.transform.TransformPoint(vertex).y);
                    }
                    Assert.AreEqual((float)pose.Z, bottom, .003f,
                        "vehicle " + pose.Id + " wheels are not on the traffic deck plane");
                    // Source traffic rides 0.025 m above the drawn asphalt (z + 1.025
                    // in RoadModel.ts); the wheels sit on that plane, not in it.
                    Assert.AreEqual(0.025, pose.Z - (record.Z + 1.025), .002,
                        "vehicle " + pose.Id + " deck offset drifted from the source");
                }
            }
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void MissingVehicleAssetsAreReportedByNameAndUseTheExplicitFallback() {
        var traffic = StationRoadTrafficFor(StationRoadLayout.Network(ZooRecords()), 17);
        traffic.Advance(0);
        var root = new GameObject("vehicle-fallback-test");
        var empty = ScriptableObject.CreateInstance<Metro.View.RuntimeCatalogue>();
        var reports = new List<string>();
        try {
            var view = BuildVehicleView(root.transform, traffic, empty, reports);
            Assert.AreEqual(Metro.View.RoadVehicleViewKeys.MovingVariants.Length, view.MissingPrefabCount,
                "every moving vehicle key must be reported once");
            Assert.AreEqual(Metro.View.RoadVehicleViewKeys.MovingVariants.Length, reports.Count,
                "the host must receive one diagnostic per missing key");
            foreach (var variant in Metro.View.RoadVehicleViewKeys.MovingVariants) {
                var key = Metro.View.RoadVehicleViewKeys.ForVariant(variant);
                Assert.IsTrue(view.MissingPrefabs.Any(name => name.Contains(key)),
                    "missing report does not name " + key);
                Assert.IsTrue(reports.Any(report => report.Contains(key)),
                    "host diagnostic does not name " + key);
            }
            view.Render(0);
            Assert.Greater(view.VisibleVehicles, 0);
            Assert.AreEqual(view.VisibleVehicles, view.FallbackVehicleViews,
                "the fallback path must count every drawn vehicle");
            Assert.AreEqual(0, view.PrefabVehicleViews, "no prefab can be drawn from an empty catalogue");
            AssertRenderedPoses(view, "fallback");
        } finally {
            UnityEngine.Object.DestroyImmediate(empty);
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void RoadsStatePayloadReportsGeometryTrafficAndSampleTime() {
        var read = Metro.Persistence.StationDocumentReader.Read(File.ReadAllText(ZooSavePath), Metro.Build.StationSource.None);
        Assert.NotNull(read.Document);
        var parent = new GameObject("roads-state-world");
        Metro.App.StationWorldView world = null;
        try {
            var renderer = new StationRoadRenderer();
            world = new Metro.App.StationWorldView(parent.transform, "roads-state-world",
                new Metro.App.IStationViewRenderer[] { renderer },
                new Metro.App.StationViewAssets {
                    Catalogue = VehicleCatalogue(),
                    Shader = Shader.Find("Universal Render Pipeline/Lit"),
                });
            world.Build(read.Document, read.Index);
            world.Activate();
            renderer.Update(12.3);

            var contributor = new StationRoadStateContributor(renderer);
            Assert.AreEqual("roads", contributor.Key);
            var payload = contributor.BuildPayload(read.Document, read.Index);
            Assert.IsNotNull(payload, "the roads contributor must publish a payload for a built world");
            Assert.AreEqual(2, (int)payload["records"], "both Zoo road records are committed");
            Assert.AreEqual(2, (int)payload["segments"], "both derived segments are drawn");
            Assert.AreEqual(2, (int)payload["drawn"], "both authored rectangles are drawn");
            Assert.AreEqual(12.3, (double)payload["simTime"], 1e-9, "the payload names the station-clock sample");
            var vehicles = payload["vehicles"] as Newtonsoft.Json.Linq.JObject;
            Assert.IsNotNull(vehicles, "payload.roads.vehicles is missing");
            Assert.Greater((int)vehicles["visible"], 0, "the traffic payload must report visible vehicles");
            Assert.AreEqual((int)vehicles["visible"],
                (int)vehicles["cars"] + (int)vehicles["buses"] + (int)vehicles["scooters"],
                "cars + buses + scooters must equal the visible count");
            Assert.LessOrEqual((int)vehicles["bikes"], (int)vehicles["scooters"]);
            Assert.AreEqual(0, (int)vehicles["fallback"], "the Zoo station resolves prefabs for every vehicle");
            Assert.AreEqual((int)vehicles["visible"], (int)vehicles["prefab"]);

            var endpoints = (Newtonsoft.Json.Linq.JArray)payload["endpoints"];
            Assert.AreEqual(2, endpoints.Count, "both authored Zoo roads carry explicit endpoints");
            var fast = endpoints.Single(row => (string)row["id"] == "road-3717");
            Assert.AreEqual(31.0, (double)fast["from"][0], 1e-9);
            Assert.AreEqual(3.0, (double)fast["from"][1], 1e-9);
            Assert.AreEqual(111.0, (double)fast["to"][0], 1e-9);
            var twoWay = endpoints.Single(row => (string)row["id"] == "road-3976");
            Assert.AreEqual(34.0, (double)twoWay["from"][0], 1e-9);
            Assert.AreEqual(-9.0, (double)twoWay["from"][1], 1e-9);
            Assert.AreEqual(108.0, (double)twoWay["to"][0], 1e-9);

            // The scene hook is the same self-service registration packet D uses:
            // AttachState is what the AfterSceneLoad install calls on the real host.
            var hostObject = new GameObject("roads-state-host");
            try {
                var host = hostObject.AddComponent<Metro.App.StationGameHost>();
                var attached = StationRoadFeature.AttachState(host);
                Assert.IsNotNull(attached);
                Assert.IsTrue(host.Contributors.Any(contributor => contributor.Key == "roads"),
                    "the host must carry the roads state contributor");
                Assert.IsNull(StationRoadFeature.AttachState(null), "no host means no registration");
            } finally {
                UnityEngine.Object.DestroyImmediate(hostObject);
            }
        } finally {
            world?.Dispose();
            UnityEngine.Object.DestroyImmediate(parent);
        }
    }

    [Test]
    public void RoadMarkingsAndSignalsFollowGroundVisibilityRules() {
        const string json = @"{
            ""format"": ""metro-save"",
            ""formatVersion"": 1,
            ""levelBase"": 0,
            ""storeyHeight"": 5,
            ""static"": {
                ""cells"": [],
                ""modules"": [
                    { ""id"": ""road-ew"", ""type"": ""road"", ""x"": 0, ""y"": 10, ""z"": 0, ""w"": 40, ""d"": 12, ""rot"": 1, ""cfg"": { ""direction"": ""two-way"", ""from"": [0, 16], ""to"": [40, 16] } },
                    { ""id"": ""road-ns"", ""type"": ""road"", ""x"": 14, ""y"": 0, ""z"": 0, ""w"": 12, ""d"": 32, ""rot"": 0, ""cfg"": { ""direction"": ""two-way"", ""from"": [20, 0], ""to"": [20, 32] } }
                ]
            }
        }";
        var read = Metro.Persistence.StationDocumentReader.Read(json, Metro.Build.StationSource.None);
        Assert.NotNull(read.Document);
        var parent = new GameObject("roads-visibility-world");
        Metro.App.StationWorldView world = null;
        Metro.View.StationVisibilityRegistry visibility = null;
        try {
            var lit = Shader.Find("Universal Render Pipeline/Lit");
            var roadRenderer = new StationRoadRenderer();
            world = new Metro.App.StationWorldView(parent.transform, "roads-visibility-world",
                new Metro.App.IStationViewRenderer[] { roadRenderer },
                new Metro.App.StationViewAssets { Shader = lit });
            world.Build(read.Document, read.Index);
            world.Activate();

            visibility = new Metro.View.StationVisibilityRegistry(lit);
            visibility.State.ActiveLevel = 0;
            visibility.State.ShowLevels = true;
            Metro.App.StationViewFeature.RegisterWorld(visibility, world);

            var roadTargets = world.Records
                .Where(r => r.Role == "roads" && r.View != null)
                .Select(r => r.View.GetComponent<Metro.View.StationVisibilityTarget>())
                .ToList();
            Assert.AreEqual(2, roadTargets.Count, "both crossing roads must be registered as visibility targets");

            // Base mode at 0 m: paint colors must be normalized [0, 1] sRGB, matching RoadModel.ts.
            var whiteRenderer = roadTargets.SelectMany(t => t.Renderers).First(r => r.name == "markings");
            var yellowRenderer = roadTargets.SelectMany(t => t.Renderers).First(r => r.name == "markings-yellow");
            var whiteBase = ReadColor(whiteRenderer.sharedMaterial);
            var yellowBase = ReadColor(yellowRenderer.sharedMaterial);
            Assert.AreEqual(0xee / 255f, whiteBase.r, 1e-3f, "white marking R");
            Assert.AreEqual(0xf1 / 255f, whiteBase.g, 1e-3f, "white marking G");
            Assert.AreEqual(0xf4 / 255f, whiteBase.b, 1e-3f, "white marking B");
            Assert.AreEqual(0xf7 / 255f, yellowBase.r, 1e-3f, "yellow marking R");
            Assert.AreEqual(0xc8 / 255f, yellowBase.g, 1e-3f, "yellow marking G");
            Assert.AreEqual(0x3c / 255f, yellowBase.b, 1e-3f, "yellow marking B");
            Assert.Greater(roadRenderer.View.SignalsBuilt, 0, "crossing two-way roads must build controlled signal heads");

            // Upper storey (10 m) with ShowLevels ON: roads ghost like other ground objects.
            visibility.State.ActiveLevel = 10;
            visibility.Apply();
            foreach (var target in roadTargets) {
                Assert.AreEqual(Metro.View.StationDrawMode.Ghost, target.LastMode, "ground road must ghost from 10 m");
                foreach (var r in target.Renderers) {
                    Assert.IsTrue(r.enabled, "ghosted road renderer stays enabled: " + r.name);
                    var c = ReadColor(r.sharedMaterial);
                    Assert.AreEqual(Metro.View.StationVisibilityPalette.GhostOpacity, c.a, 1e-3f,
                        "ghosted road renderer must use ghost alpha: " + r.name);
                    Assert.LessOrEqual(c.r, 1f, "ghosted road R must stay in [0, 1]: " + r.name);
                    Assert.LessOrEqual(c.g, 1f, "ghosted road G must stay in [0, 1]: " + r.name);
                    Assert.LessOrEqual(c.b, 1f, "ghosted road B must stay in [0, 1]: " + r.name);
                }
            }
            var whiteGhost = ReadColor(whiteRenderer.sharedMaterial);
            Assert.Less(whiteGhost.r, 0.7f, "ghosted white markings must be dimmed toward grey");

            // Stepping the traffic clock while ghosted must keep signal lenses ghosted.
            roadRenderer.Update(0.0);
            roadRenderer.Update(45.0);
            foreach (var head in roadRenderer.View.Signals) {
                foreach (var lens in head.Lenses) {
                    var c = ReadColor(lens.sharedMaterial);
                    Assert.AreEqual(Metro.View.StationVisibilityPalette.GhostOpacity, c.a, 1e-3f,
                        "signal lens must remain ghosted after phase swap");
                }
            }

            // ShowLevels OFF at 10 m: ground roads hide.
            visibility.State.ShowLevels = false;
            visibility.Apply();
            foreach (var target in roadTargets) {
                Assert.AreEqual(Metro.View.StationDrawMode.Hidden, target.LastMode);
                foreach (var r in target.Renderers) Assert.IsFalse(r.enabled, "road renderer hides when ShowLevels is off");
            }

            // HideGround ON at 0 m: ground roads hide.
            visibility.State.ActiveLevel = 0;
            visibility.State.ShowLevels = true;
            visibility.State.HideGround = true;
            visibility.Apply();
            foreach (var target in roadTargets) {
                Assert.AreEqual(Metro.View.StationDrawMode.Hidden, target.LastMode);
                foreach (var r in target.Renderers) Assert.IsFalse(r.enabled, "road renderer hides when HideGround is on");
            }
        } finally {
            visibility?.Dispose();
            world?.Dispose();
            UnityEngine.Object.DestroyImmediate(parent);
        }
    }

    [Test]
    public void ChineseRoadMarkingsDetailsAndUpwardNormalsMatchSpec() {
        var ns = StationRoadRecord.Create("ns", 0, -45, 0, 12, 102, 0, "two-way");
        var ew = StationRoadRecord.Create("ew", -45, 0, 0, 102, 12, 1, "two-way");
        var stem = StationRoadRecord.Create("stem", 28, -40, 0, 6, 46, 0, "two-way");
        var records = new[] { ns, ew, stem };
        var graph = StationRoadDocument.Read(records);
        var net = StationRoadLayout.Network(graph);
        var sides = StationRoadLayout.JunctionSides(net);

        var nsPlan = StationRoadDetails.Plan(ns, records, net, sides);
        var ewPlan = StationRoadDetails.Plan(ew, records, net, sides);
        var stemPlan = StationRoadDetails.Plan(stem, records, net, sides);

        // 1. GB 5768.3 centrelines: 4-lane uses double yellow, 2-lane uses single yellow.
        var nsYellowX = nsPlan.YellowStrips.Select(s => Math.Round(s.Across, 2)).Distinct().OrderBy(v => v).ToArray();
        CollectionAssert.AreEqual(new[] { 5.86, 6.14 }, nsYellowX, "4-lane two-way uses double yellow centreline");
        var stemYellowX = stemPlan.YellowStrips.Select(s => Math.Round(s.Across, 2)).Distinct().ToArray();
        CollectionAssert.AreEqual(new[] { 3.0 }, stemYellowX, "2-lane two-way uses single yellow centreline");

        // 2. Solid 导向车道线 on approaching multi-lane half + 2m/4m white dashes mid-block.
        var lane3 = nsPlan.WhiteStrips.Where(s => Math.Abs(s.Across - 9.0) < 0.05).ToList();
        Assert.IsTrue(lane3.Any(s => s.Hi - s.Lo >= 6.0), "arriving approach switches to solid 导向车道线");
        Assert.IsTrue(lane3.Any(s => s.Hi - s.Lo <= StationRoadDetails.DashLen + 0.05), "open runs use 2 m dashes");

        // 3. Repeat arrows, ◇ warning diamonds, wide-junction 路口导向线, and full-box T-junction clipping.
        Assert.IsTrue(nsPlan.Arrows.Any(a => !a.Primary), "long approach includes upstream repeat arrow");
        Assert.GreaterOrEqual(nsPlan.Diamonds.Count, 4, "long controlled approaches emit ◇ warning diamonds");
        Assert.GreaterOrEqual(nsPlan.GuideArcs.Count, 16, "wide 12 m × 12 m junction emits curved dashed 路口导向线");
        Assert.AreEqual(0, ewPlan.GuideArcs.Count, "horizontal road does not duplicate vertical-owned guide arcs");
        Assert.IsFalse(ewPlan.YellowStrips.Any(s => s.Hi > 73.1 && s.Lo < 78.9),
            "both double-yellow lines clip across the full T-junction box");
        Assert.IsTrue(ewPlan.WhiteStrips.Any(s => Math.Abs(s.Across - 11.74) < 0.05 && s.Hi > 74 && s.Lo < 78),
            "far continuous carriageway edge stays unbroken across T-junction back");

        // 4. Curbs, crosswalk barrier-free ramps, yellow-black approach curbs, wear, patches, cracks, covers & grates.
        Assert.IsTrue(nsPlan.Curbs.Any(c => c.Kind == RoadCurbKind.Granite));
        Assert.IsTrue(nsPlan.Curbs.Any(c => c.Kind == RoadCurbKind.Ramp));
        Assert.IsTrue(nsPlan.Curbs.Any(c => c.Kind == RoadCurbKind.NoParkingYellow));
        Assert.IsTrue(nsPlan.Curbs.Any(c => c.Kind == RoadCurbKind.NoParkingBlack));
        Assert.GreaterOrEqual(nsPlan.WheelTracks.Count, 8);
        Assert.GreaterOrEqual(nsPlan.BrakingPads.Count, 4);
        Assert.IsTrue(nsPlan.Patches.Any(p => p.Kind == RoadPatchKind.Concrete) || ewPlan.Patches.Any(p => p.Kind == RoadPatchKind.Concrete));
        Assert.IsTrue(nsPlan.Patches.Any(p => p.Kind == RoadPatchKind.Asphalt) || ewPlan.Patches.Any(p => p.Kind == RoadPatchKind.Asphalt));
        Assert.Greater(nsPlan.Cracks.Count + ewPlan.Cracks.Count, 0);
        Assert.GreaterOrEqual(nsPlan.Manholes.Count + ewPlan.Manholes.Count + stemPlan.Manholes.Count, 3);
        Assert.GreaterOrEqual(nsPlan.DrainGrates.Count, 6);

        // 5. Rendered Unity view carries procedural textures, outward upward normals, UVs and all detail meshes.
        var root = new GameObject("chinese-road-details-test");
        try {
            var view = StationRoadView.BuildRecords(root.transform, records,
                Shader.Find("Metro/Station Finish") ?? Shader.Find("Universal Render Pipeline/Lit"));
            var nsRoot = root.transform.Find("road ns");
            Assert.NotNull(nsRoot);
            foreach (string part in new[] { "deck", "curb", "curb-yellow", "curb-black", "markings", "markings-yellow",
                "road-wheel-wear", "road-brake-wear", "road-tar-seams", "road-concrete-patches", "road-drain-grates" }) {
                var child = nsRoot.Find(part);
                Assert.NotNull(child, "missing road detail child: " + part);
                var mesh = child.GetComponent<MeshFilter>().sharedMesh;
                Assert.NotNull(mesh);
                Assert.AreEqual(mesh.vertexCount, mesh.uv.Length, part + " must carry UVs");
                Assert.AreEqual(mesh.vertexCount, mesh.normals.Length, part + " must carry normals");
                var mat = child.GetComponent<MeshRenderer>().sharedMaterial;
                if (mat.HasProperty("_VertexColorWeight")) {
                    Assert.AreEqual(0f, mat.GetFloat("_VertexColorWeight"), 1e-5f, part + " vertex colour weight");
                }
            }
            var deckMesh = nsRoot.Find("deck").GetComponent<MeshFilter>().sharedMesh;
            foreach (var n in deckMesh.normals) Assert.Greater(n.y, 0.99f, "deck normal must point upward (+Y)");
            var markMesh = nsRoot.Find("markings").GetComponent<MeshFilter>().sharedMesh;
            foreach (var n in markMesh.normals) Assert.Greater(n.y, 0.99f, "marking normal must point upward (+Y)");
            Assert.NotNull(nsRoot.Find("deck").GetComponent<MeshRenderer>().sharedMaterial.GetTexture("_BaseMap"),
                "asphalt deck must bind procedural asphalt texture");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void RoadPreviewMatchesWebTranslucentDeckMarkingsAndNodeRings() {
        var existing = StationRoadRecord.Create("r-existing", 20, -10, 0, 6, 20, 0, "two-way",
            new RoadPosition(23, -7), new RoadPosition(23, 7));
        var root = new GameObject("road-preview-parity-test");
        try {
            var shader = Shader.Find("Metro/Station Finish") ?? Shader.Find("Universal Render Pipeline/Lit");
            var view = StationRoadView.BuildRecords(root.transform, new[] { existing }, shader);
            var graph = view.Graph;

            // 1. Valid 4-lane one-way drag preview: translucent blue-tinted asphalt deck + curbs + markings/arrows + node rings.
            var validPreview = StationRoadEdits.Preview(graph, new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 30.0 },
                width = 12, direction = "one-way", rot = 0,
            });
            Assert.IsTrue(validPreview.Valid);
            Assert.IsTrue(validPreview.SurfaceValid);
            view.ShowPreview(validPreview);

            var previewRoot = root.transform.Find("road-edit-preview");
            Assert.NotNull(previewRoot, "road-edit-preview root must exist");
            var deck = previewRoot.Find("preview deck");
            var curb = previewRoot.Find("preview curb");
            var markings = previewRoot.Find("preview markings");
            var arrows = previewRoot.Find("preview direction arrows");
            var existingNodes = previewRoot.Find("preview nodes");
            var activeNodes = previewRoot.Find("preview active nodes");
            Assert.NotNull(deck, "preview deck must be emitted");
            Assert.NotNull(curb, "preview curb must be emitted");
            Assert.NotNull(markings, "preview markings must be emitted");
            Assert.NotNull(arrows, "preview direction arrows must be emitted");
            Assert.NotNull(existingNodes, "existing road node rings must be emitted");
            Assert.NotNull(activeNodes, "active endpoint node rings must be emitted");

            var deckMat = deck.GetComponent<MeshRenderer>().sharedMaterial;
            var deckColor = ReadColor(deckMat);
            Assert.Less(deckColor.a, 0.8f, "preview deck must be translucent, not an opaque slab");
            Assert.Greater(deckColor.b, deckColor.r, "valid preview deck must be tinted blue like Web, not yellow");
            Assert.NotNull(deckMat.GetTexture("_BaseMap") ?? deckMat.GetTexture("_MainTex"),
                "preview deck must keep the procedural asphalt texture");

            var markMat = markings.GetComponent<MeshRenderer>().sharedMaterial;
            Assert.Greater(markMat.renderQueue, deckMat.renderQueue,
                "preview markings must draw in a higher transparent queue than the deck");
            var activeNodeColor = ReadColor(activeNodes.GetComponent<MeshRenderer>().sharedMaterial);
            Assert.Greater(activeNodeColor.r, 0.9f, "active endpoint rings must be gold (#ffdf70)");
            Assert.Greater(activeNodeColor.g, 0.8f, "active endpoint rings must be gold (#ffdf70)");
            var existingNodeColor = ReadColor(existingNodes.GetComponent<MeshRenderer>().sharedMaterial);
            Assert.Greater(existingNodeColor.b, 0.9f, "existing node rings must be cyan (#42caff)");

            // 2. Zero-length hover preview: SurfaceValid distinguishes blue (valid floor) vs red (blocked floor).
            var hoverOk = StationRoadEdits.Preview(graph, new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 0.0 },
                width = 6, direction = "two-way", rot = 0,
            });
            Assert.IsFalse(hoverOk.Valid);
            Assert.AreEqual("road-nodes-distinct", hoverOk.Code);
            Assert.IsTrue(hoverOk.SurfaceValid);
            view.ShowPreview(hoverOk);
            var hoverOkColor = ReadColor(root.transform.Find("road-edit-preview/preview deck").GetComponent<MeshRenderer>().sharedMaterial);
            Assert.Greater(hoverOkColor.b, hoverOkColor.r, "valid hover preview must tint blue");

            var hoverBad = StationRoadEdits.Preview(graph, new RoadEditRequest {
                mode = "add", z = -5, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 0.0 },
                width = 6, direction = "two-way", rot = 0,
            }, new EmptySurfaceContext());
            Assert.IsFalse(hoverBad.Valid);
            Assert.IsFalse(hoverBad.SurfaceValid);
            view.ShowPreview(hoverBad);
            var hoverBadColor = ReadColor(root.transform.Find("road-edit-preview/preview deck").GetComponent<MeshRenderer>().sharedMaterial);
            Assert.Greater(hoverBadColor.r, hoverBadColor.b, "blocked hover preview must tint red");

            view.ClearPreview();
            Assert.IsNull(root.transform.Find("road-edit-preview"), "ClearPreview removes preview hierarchy");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void RoadPreviewEmitsPerLaneDirectionArrowsMatchingTrafficFlow() {
        var root = new GameObject("road-preview-arrows-test");
        try {
            var shader = Shader.Find("Metro/Station Finish") ?? Shader.Find("Universal Render Pipeline/Lit");
            var view = StationRoadView.BuildRecords(root.transform, Array.Empty<StationRoadRecord>(), shader);
            var graph = view.Graph;

            void AssertPreviewArrows(RoadEditRequest req, string label) {
                var preview = StationRoadEdits.Preview(graph, req);
                Assert.NotNull(preview?.Candidate, label + ": preview candidate must exist");
                view.ShowPreview(preview);
                var previewRoot = root.transform.Find("road-edit-preview");
                Assert.NotNull(previewRoot, label + ": road-edit-preview must exist");
                var arrowsTf = previewRoot.Find("preview direction arrows");
                Assert.NotNull(arrowsTf, label + ": preview direction arrows mesh must exist");

                var deckMat = previewRoot.Find("preview deck").GetComponent<MeshRenderer>().sharedMaterial;
                var arrowMat = arrowsTf.GetComponent<MeshRenderer>().sharedMaterial;
                Assert.Greater(arrowMat.renderQueue, deckMat.renderQueue, label + ": arrows must render above deck");

                var mesh = arrowsTf.GetComponent<MeshFilter>().sharedMesh;
                Assert.NotNull(mesh, label + ": arrow mesh must be assigned");
                var verts = mesh.vertices;
                var norms = mesh.normals;
                Assert.Greater(verts.Length, 0, label + ": arrow mesh must have vertices");
                for (int i = 0; i < norms.Length; i++) {
                    Assert.Greater(norms[i].y, 0.99f, label + ": arrow normals must face upward (+Y)");
                }

                var record = preview.Candidate;
                var layout = StationRoadLayout.Layout(record);
                double scale = Math.Min(1.0, Math.Min(layout.LaneWidth / 3.0, layout.Length / 3.2));
                float expectedY = (float)record.Z + 1.025f + (layout.AcrossX ? 0f : 0.0005f) + 0.022f;

                for (int lane = 0; lane < layout.Lanes; lane++) {
                    int sign = StationRoadLayout.LaneSign(record, lane);
                    var center = StationRoadLayout.Point(record, (lane + 0.5) * layout.LaneWidth, layout.Length * 0.5);
                    float dirX = layout.AcrossX ? 0f : sign;
                    float dirZ = layout.AcrossX ? sign : 0f;
                    float perpX = layout.AcrossX ? 1f : 0f;
                    float perpZ = layout.AcrossX ? 0f : 1f;

                    float maxAlong = float.NegativeInfinity;
                    float minAlong = float.PositiveInfinity;
                    int forwardWings = 0;
                    int backwardWings = 0;
                    int laneVerts = 0;

                    for (int v = 0; v < verts.Length; v++) {
                        float dx = verts[v].x - (float)center.X;
                        float dz = verts[v].z - (float)center.Y;
                        float perp = Mathf.Abs(dx * perpX + dz * perpZ);
                        if (perp > layout.LaneWidth * 0.45f) continue;
                        laneVerts++;
                        Assert.AreEqual(expectedY, verts[v].y, 1e-3f, label + ": arrow elevation");
                        float along = dx * dirX + dz * dirZ;
                        if (along > maxAlong) maxAlong = along;
                        if (along < minAlong) minAlong = along;
                        if (perp > 0.30f * (float)scale) {
                            if (along > 0f) forwardWings++;
                            else backwardWings++;
                        }
                    }

                    Assert.Greater(laneVerts, 0, $"{label} lane {lane}: must have arrow vertices");
                    Assert.AreEqual(1.55f * (float)scale, maxAlong, 0.02f, $"{label} lane {lane}: arrow tip must point in flow direction");
                    Assert.AreEqual(-1.45f * (float)scale, minAlong, 0.02f, $"{label} lane {lane}: arrow tail must sit opposite flow direction");
                    Assert.Greater(forwardWings, 0, $"{label} lane {lane}: arrowhead wings must lie on the forward side");
                    Assert.AreEqual(0, backwardWings, $"{label} lane {lane}: arrowhead wings must not be reversed");
                }
            }

            // Two-way vertical (west lane south -Y, east lane north +Y) and horizontal (south lane east +X, north lane west -X).
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 30.0 },
                width = 6, direction = "two-way", rot = 0,
            }, "2-lane two-way vertical");
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 30.0, 0.0 },
                width = 12, direction = "two-way", rot = 0,
            }, "4-lane two-way horizontal");

            // One-way vertical forward vs reversed (R or reverse drag) and horizontal east vs west.
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 24.0 },
                width = 6, direction = "one-way", rot = 0,
            }, "2-lane one-way north");
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 0.0, 24.0 },
                width = 6, direction = "one-way", rot = 2,
            }, "2-lane one-way south (R flipped)");
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 0.0, 0.0 }, to = new[] { 24.0, 0.0 },
                width = 12, direction = "one-way", rot = 0,
            }, "4-lane one-way east");
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 24.0, 0.0 }, to = new[] { 0.0, 0.0 },
                width = 12, direction = "one-way", rot = 0,
            }, "4-lane one-way west (dragged west)");

            // Zero-length hover preview also displays lane flow arrows.
            AssertPreviewArrows(new RoadEditRequest {
                mode = "add", z = 0, from = new[] { 5.0, 5.0 }, to = new[] { 5.0, 5.0 },
                width = 6, direction = "two-way", rot = 0,
            }, "zero-length hover");
        } finally {
            UnityEngine.Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void IndividualRoadFixturesAreDeletableUndoableAndSaved() {
        var ns = StationRoadRecord.Create("road-ns", 0, -30, 0, 12, 72, 0, "two-way",
            new RoadPosition(6, -24), new RoadPosition(6, 36));
        var ew = StationRoadRecord.Create("road-ew", -24, 0, 0, 60, 12, 1, "two-way",
            new RoadPosition(-18, 6), new RoadPosition(30, 6));
        var initialRecords = new[] { ns, ew };
        var graph = StationRoadDocument.Read(initialRecords);
        var net = StationRoadLayout.Network(graph);
        var sides = StationRoadLayout.JunctionSides(net);
        var initialPlan = StationRoadDetails.Plan(ns, initialRecords, net, sides);

        Assert.GreaterOrEqual(initialPlan.StreetLamps.Count, 2, "arterial road auto-generates street lamps");
        Assert.AreEqual(2, initialPlan.Signals.Count, "intersection auto-generates 2 vehicle signals");
        Assert.AreEqual(4, initialPlan.PedestrianSignals.Count, "intersection auto-generates 4 pedestrian signals");

        string lampKey = initialPlan.StreetLamps[0].Key;
        string sigKey = initialPlan.Signals[0].FixtureKey;
        string pedKey = initialPlan.PedestrianSignals[0].FixtureKey;
        StringAssert.StartsWith("lamp:", lampKey);
        StringAssert.StartsWith("sig:", sigKey);
        StringAssert.StartsWith("ped:", pedKey);

        // Deleting a vehicle signal via StationRoadEdits keeps the road and does not spawn a street lamp in its keepout.
        var sigCommit = StationRoadEdits.Commit(graph, new RoadEditRequest {
            mode = "delete", z = 0, pickedId = ns.Id, fixtureKey = sigKey,
        }, actualRevision: 1, stationModuleCount: 2);
        Assert.IsTrue(sigCommit.Accepted);
        Assert.AreEqual("road.delete-fixture", sigCommit.Kind);
        Assert.AreEqual(2, sigCommit.Next.Count, "road stays intact when deleting a single fixture");
        var afterSigPlan = StationRoadDetails.Plan(sigCommit.Next[0], sigCommit.Next, net, sides);
        Assert.AreEqual(initialPlan.Signals.Count - 1, afterSigPlan.Signals.Count);
        Assert.AreEqual(initialPlan.StreetLamps.Count, afterSigPlan.StreetLamps.Count,
            "deleting a signal must not cause a street lamp to spawn in its keepout");

        // Save/load serialization round-trip preserves cfg.removedFixtures and StationRoadView omits removed fixtures.
        var withAllThree = ns.Clone();
        withAllThree.RemovedFixtures = new[] { lampKey, pedKey, sigKey };
        var savedObj = StationRoadWrites.ToSaveRecord(withAllThree);
        Assert.IsNotNull(savedObj["cfg"]?["removedFixtures"], "ToSaveRecord persists cfg.removedFixtures");
        var saveDoc = new JObject {
            ["format"] = "metro-save",
            ["version"] = 1,
            ["savedAt"] = "2026-01-01T00:00:00Z",
            ["static"] = new JObject {
                ["city"] = "guangzhou",
                ["name"] = "RoadFixtureTest",
                ["seed"] = 1,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["cells"] = new JArray(),
                ["modules"] = new JArray(
                    StationRoadWrites.ToSaveRecord(ns),
                    StationRoadWrites.ToSaveRecord(ew)),
                ["lines"] = new JArray(),
            },
        };
        var hostGo = new GameObject(StationGameHost.ObjectName);
        try {
            StationEditSession.Reset();
            StationRenderers.Add(new StationRoadRenderer());
            var host = hostGo.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            var open = host.OpenDocument(saveDoc.ToString(Formatting.None), "road-fixture-test");
            Assert.IsTrue(open.Accepted, open.Rejection?.Message);

            var roadViewBefore = StationRoadRenderer.Current?.View;
            Assert.NotNull(roadViewBefore);
            int lampsBefore = roadViewBefore.StreetLampsBuilt;
            int sigsBefore = roadViewBefore.SignalsBuilt;
            int pedsBefore = roadViewBefore.PedestrianSignalsBuilt;

            // Every rendered road fixture carries its stable fixtureKey on RoadPiece.
            var pieces = roadViewBefore.GetComponentsInChildren<RoadPiece>(true);
            Assert.IsTrue(pieces.Any(p => p.role == "street-lamp" && p.fixtureKey == lampKey), "lamp RoadPiece carries fixtureKey");
            Assert.IsTrue(pieces.Any(p => p.role == "signal" && p.fixtureKey == sigKey), "signal RoadPiece carries fixtureKey");
            Assert.IsTrue(pieces.Any(p => p.role == "pedestrian-signal" && p.fixtureKey == pedKey), "pedestrian RoadPiece carries fixtureKey");

            // Delete one lamp through the live local edit path (StationRoadEditService.TryCommit).
            Assert.IsTrue(StationRoadEditService.TryCommit(host, new RoadEditRequest {
                mode = "delete", z = 0, pickedId = ns.Id, fixtureKey = lampKey,
            }, out var code, out var reason), $"lamp delete failed: {code} / {reason}");
            Assert.AreEqual(2, host.Index.ModulesOfType("road").Count, "road stays in document");
            Assert.AreEqual(lampsBefore - 1, roadViewBefore.StreetLampsBuilt, "local delta removes exactly 1 street lamp");
            Assert.AreEqual(sigsBefore, roadViewBefore.SignalsBuilt);
            Assert.AreEqual(pedsBefore, roadViewBefore.PedestrianSignalsBuilt);

            // Saved JSON carries cfg.removedFixtures and survives reopen.
            string persisted = host.SaveDocument();
            StringAssert.Contains(lampKey, persisted, "saved document persists removedFixtures");

            // Undo restores the deleted street lamp incrementally.
            Assert.IsTrue(StationEditSession.TryUndo(host, out _, out var undoCode), $"undo failed: {undoCode}");
            Assert.AreEqual(lampsBefore, roadViewBefore.StreetLampsBuilt, "undo restores deleted street lamp");

            // Reopen from persisted JSON keeps the street lamp deleted.
            var reopened = host.OpenDocument(persisted, "road-fixture-reload");
            Assert.IsTrue(reopened.Accepted, reopened.Rejection?.Message);
            var roadViewAfter = StationRoadRenderer.Current?.View;
            Assert.NotNull(roadViewAfter);
            Assert.AreEqual(lampsBefore - 1, roadViewAfter.StreetLampsBuilt, "reloaded station keeps street lamp deleted");
        } finally {
            UnityEngine.Object.DestroyImmediate(hostGo);
            StationRenderers.Clear();
            StationEditSession.Reset();
        }
    }

    static Color ReadColor(Material material) {
        Assert.IsNotNull(material);
        if (material.HasProperty("_BaseColor")) return material.GetColor("_BaseColor");
        if (material.HasProperty("_Color")) return material.GetColor("_Color");
        return material.color;
    }
}
