using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using NUnit.Framework;

namespace Metro.Tests.EditMode {
    public class StationZoneOrientationTests {
        static StationReadResult BuildRotatedFloor(int axis, int z = -6, string initialZone = "") {
            var cellArr = new Newtonsoft.Json.Linq.JArray();
            for (int u = 0; u < 10; u++) {
                for (int v = 0; v < 10; v++) {
                    var tile = axis == 0
                        ? new AxisGridTile(u, v, z)
                        : StationBlockAxis.AxisAddress(axis, u, v, z, inverse: false);
                    var plan = axis == 0 ? null : StationBlockAxis.OrientedCellPlan(tile.X, tile.Y, z, axis);
                    var json = new Newtonsoft.Json.Linq.JObject {
                        ["x"] = tile.X,
                        ["y"] = tile.Y,
                        ["z"] = z,
                        ["fill"] = "solid",
                    };
                    if (axis != 0) {
                        json["axis"] = axis;
                        json["plan"] = new Newtonsoft.Json.Linq.JArray(plan);
                    }
                    if (!string.IsNullOrEmpty(initialZone)) json["zone"] = initialZone;
                    cellArr.Add(json);
                }
            }
            var raw = new Newtonsoft.Json.Linq.JObject {
                ["format"] = "station-designer",
                ["formatVersion"] = 1,
                ["name"] = "Oriented Zone Test",
                ["seed"] = 1,
                ["static"] = new Newtonsoft.Json.Linq.JObject {
                    ["cells"] = cellArr,
                    ["modules"] = new Newtonsoft.Json.Linq.JArray(),
                    ["lines"] = new Newtonsoft.Json.Linq.JArray(),
                },
            };
            return StationDocumentReader.Read(raw.ToString(Newtonsoft.Json.Formatting.None), new StationSource("test", ""), null);
        }

        [Test]
        public void ZeroDegreeZonesCleanlySeparateRotatedFloorAlongHorizontalLine() {
            const int z = -6;
            var read = BuildRotatedFloor(30, z);
            var world = StationZoneWorld.Build(read.Index);

            var unpaidTiles = new List<StationCellKey>();
            var paidTiles = new List<StationCellKey>();
            for (int x = -6; x <= 14; x++) {
                for (int y = 6; y <= 14; y++) unpaidTiles.Add(new StationCellKey(x, y, z));
                for (int y = -4; y <= 4; y++) paidTiles.Add(new StationCellKey(x, y, z));
            }

            var plan1 = StationZonePlanner.PlanOriented(world, read.Index, unpaidTiles, 0, "unpaid");
            Assert.IsTrue(plan1.HasWork, "unpaid cross-orientation plan has work");
            Assert.Greater(plan1.ZoneTileWrites.Count, 0);
            var step1 = StationLocalEdit.TryApplyCells(read, plan1.ToPatch(), "step1", out var code1);
            Assert.IsNotNull(step1, "step1 local edit succeeded: " + code1);

            var world2 = StationZoneWorld.Build(step1.Index);
            var plan2 = StationZonePlanner.PlanOriented(world2, step1.Index, paidTiles, 0, "paid");
            Assert.IsTrue(plan2.HasWork, "paid cross-orientation plan has work");
            var step2 = StationLocalEdit.TryApplyCells(step1, plan2.ToPatch(), "step2", out var code2);
            Assert.IsNotNull(step2, "step2 local edit succeeded: " + code2);
            Assert.Greater(step2.Document.ZoneTiles.Count, 0);

            var floors = StationZoneMap.FloorsAt(step2.Document, step2.Index, z);
            var resolved = StationZoneMap.ResolveOverlayPolygons(floors, step2.Document.ZoneTiles, step2.Index);
            Assert.IsNotNull(resolved);
            Assert.Greater(resolved.Count, 0);

            double floorArea = 0;
            for (int i = 0; i < floors.Count; i++) {
                var c = step2.Index.GetCell(floors[i].Key);
                foreach (var p in StationZoneTiles.CellWorldPolygons(c)) floorArea += StationBlockPlans.PolygonArea(p);
            }
            double resolvedArea = 0;
            int unpaidIdx = StationZoneMap.DisplayIndexOf("unpaid");
            int paidIdx = StationZoneMap.DisplayIndexOf("paid");
            int greenCount = 0, blueCount = 0;
            for (int i = 0; i < resolved.Count; i++) {
                var item = resolved[i];
                resolvedArea += StationBlockPlans.PolygonArea(item.Poly);
                StationBlockPlans.PolygonBounds(item.Poly, out _, out double y0, out _, out double y1);
                if (item.Display == unpaidIdx) {
                    greenCount++;
                    Assert.GreaterOrEqual(y0, 6.0 - 1e-6, "unpaid polygon must not leak below fence");
                } else if (item.Display == paidIdx) {
                    blueCount++;
                    Assert.LessOrEqual(y1, 5.0 + 1e-6, "paid polygon must not leak above fence");
                }
            }
            Assert.Greater(greenCount, 0);
            Assert.Greater(blueCount, 0);
            Assert.AreEqual(floorArea, resolvedArea, 1e-4, "watertight resolved area equals floor area");

            // Save/load round-trip preserves zoneTiles.
            string json = step2.Document.NormalizedJson;
            var reloaded = StationDocumentReader.Read(json, new StationSource("reloaded", ""), null);
            Assert.AreEqual(step2.Document.ZoneTiles.Count, reloaded.Document.ZoneTiles.Count);

            // Walk graph reflects painted oriented zones on each side of the fence.
            var simDoc = Metro.App.StationSessionProjection.Document(reloaded.Document, reloaded.Index);
            var graph = StationWalkGraphBuilder.Build(simDoc, new StationWalkGraphOptions { IncludeGround = false });
            int unpaidNodes = 0, paidNodes = 0;
            for (int i = 0; i < graph.NodeCount; i++) {
                if (Math.Abs(graph.NodeZ[i] - (z + 1)) > 1e-6) continue;
                if (graph.NodeY[i] >= 6.01 && graph.NodeZone[i] == 2) unpaidNodes++;
                if (graph.NodeY[i] <= 4.99 && graph.NodeZone[i] == 3) paidNodes++;
            }
            Assert.Greater(unpaidNodes, 0);
            Assert.Greater(paidNodes, 0);
        }

        [Test]
        public void SameOrientationPaintWritesDirectlyToCellWithoutZoneTiles() {
            const int z = -6;
            var read = BuildRotatedFloor(30, z);
            var world = StationZoneWorld.Build(read.Index);
            var first = read.Document.Cells[0].Key;
            var plan = StationZonePlanner.PlanOriented(world, read.Index, new[] { first }, 30, "paid");
            Assert.IsTrue(plan.HasWork);
            Assert.AreEqual(0, plan.ZoneTileWrites.Count);
            Assert.AreEqual(1, plan.Writes.Count);
        }
    }
}
