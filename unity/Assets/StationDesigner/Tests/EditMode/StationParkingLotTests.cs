using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using NUnit.Framework;

namespace Metro.EditModeTests {
    public class StationParkingLotTests {
        [Test]
        public void ParkingLotArrangementsAndDeterministicVehiclesMatchWebContract() {
            Assert.IsTrue(StationParkingLot.IsParkingLotPalette("parking-lot-perpendicular"));
            Assert.IsTrue(StationParkingLot.IsParkingLotPalette("parking-lot-angled"));
            Assert.IsTrue(StationParkingLot.IsParkingLotPalette("parking-lot-bike"));
            Assert.IsFalse(StationParkingLot.IsParkingLotPalette("parking-gate"));

            var perp = StationParkingLot.Plan(26, 24, ParkingArrangement.Perpendicular, true);
            Assert.Greater(perp.Stalls.Count, 0);
            Assert.Greater(perp.Aisles.Count, 0);
            Assert.AreEqual(6.0, perp.Aisles[0].V1 - perp.Aisles[0].V0, 1e-6);
            Assert.Greater(perp.WhiteLines.Count, 0);
            Assert.Greater(perp.WheelStops.Count, 0);

            var noLines = StationParkingLot.Plan(26, 24, ParkingArrangement.Perpendicular, false);
            Assert.AreEqual(0, noLines.WhiteLines.Count);
            Assert.AreEqual(0, noLines.WheelStops.Count);

            var angled = StationParkingLot.Plan(20, 14, ParkingArrangement.Angled, true);
            Assert.Greater(angled.Stalls.Count, 0);
            Assert.Greater(angled.Aisles.Count, 0);
            Assert.AreEqual(4.0, angled.Aisles[0].V1 - angled.Aisles[0].V0, 1e-6);

            var none = StationParkingLot.PlanVehicles(0, 0, 0, 26, 24, 0, 0, false, 0, 0,
                ParkingArrangement.Perpendicular, true, ParkingVehicleDensity.None, 777);
            var sparse = StationParkingLot.PlanVehicles(0, 0, 0, 26, 24, 0, 0, false, 0, 0,
                ParkingArrangement.Perpendicular, true, ParkingVehicleDensity.Sparse, 777);
            var medium = StationParkingLot.PlanVehicles(0, 0, 0, 26, 24, 0, 0, false, 0, 0,
                ParkingArrangement.Perpendicular, true, ParkingVehicleDensity.Medium, 777);
            var dense = StationParkingLot.PlanVehicles(0, 0, 0, 26, 24, 0, 0, false, 0, 0,
                ParkingArrangement.Perpendicular, true, ParkingVehicleDensity.Dense, 777);
            Assert.AreEqual(0, none.Count);
            Assert.Greater(sparse.Count, 0);
            Assert.Less(sparse.Count, medium.Count);
            Assert.Less(medium.Count, dense.Count);
        }

        [Test]
        public void RoadConnectsFlushToParkingLotAisleAndSupportsRoadsideShoulders() {
            var lotDraft = new StationEditDraft {
                Id = "lot-1", Type = "parking-lot", X = 0, Y = 0, Z = 0, Width = 18, Depth = 16, Rotation = 0,
            };
            lotDraft.Set("arrangement", "perpendicular");
            var lotRec = StationModulePlacement.ToRecord(lotDraft);
            var exits = StationParkingLot.AisleExits(lotRec);
            Assert.GreaterOrEqual(exits.Count, 2);
            var rightExit = exits.Find(e => e.Nx > 0.5);

            var start = new RoadPosition(18, rightExit.Y + 0.4);
            var end = new RoadPosition(36, rightExit.Y + 0.4);
            StationParkingLot.SnapRoadSegmentToParkingLots(new[] { lotRec }, 0, ref start, ref end, 6, false);
            var road = StationRoadDocument.Between(start, end, 0, 6, "two-way", false, "road-out");
            Assert.AreEqual(18, road.X);

            var bikeRoad = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(0, 30), 0, 6, "two-way", false, "r-bike", true, "bike-lane");
            var bikeLayout = StationRoadLayout.Layout(bikeRoad);
            Assert.AreEqual(10.0, bikeLayout.Width, 1e-6);
            Assert.AreEqual(2.0, bikeLayout.Shoulder, 1e-6);
            Assert.AreEqual(6.0, bikeLayout.CarriageWidth, 1e-6);

            var bikePlan = StationRoadDetails.Plan(bikeRoad, new[] { bikeRoad }, StationRoadLayout.Network(StationRoadDocument.Read(new[] { bikeRoad })));
            Assert.GreaterOrEqual(bikePlan.BikeLanes.Count, 2);

            var parkRoad = StationRoadDocument.Between(new RoadPosition(0, 0), new RoadPosition(0, 30), 0, 6, "two-way", false, "r-park", true, "parking");
            var parkPlan = StationRoadDetails.Plan(parkRoad, new[] { parkRoad }, StationRoadLayout.Network(StationRoadDocument.Read(new[] { parkRoad })));
            Assert.GreaterOrEqual(parkPlan.RoadsideParkingBays.Count, 4);

            // Parking lot exposes road connection nodes and supports cross-orientation road endpoints.
            var lotNodes = StationParkingLot.RoadNodes(new[] { lotRec }, 0);
            Assert.GreaterOrEqual(lotNodes.Count, 2);
            Assert.IsTrue(StationParkingLot.TrySnapNode(new[] { lotRec }, rightExit.X + 0.4, rightExit.Y, 0, 3.0, out var snappedNode));
            double rad20 = 20.0 * System.Math.PI / 180.0;
            var ep = StationParkingLot.NodeRoadEndpoint(snappedNode, System.Math.Cos(rad20), System.Math.Sin(rad20), 6);
            Assert.Greater(ep.X, snappedNode.X);

            // Offset 90° road generates a bridged T-junction driveway apron and curb cut mouth.
            var offsetRoad = StationRoadDocument.Between(new RoadPosition(23, -4), new RoadPosition(23, 22), 0, 6, "two-way", false, "r-offset-90");
            var offsetDraft = new StationEditDraft {
                Id = offsetRoad.Id, Type = "road", X = offsetRoad.X, Y = offsetRoad.Y, Z = (int)offsetRoad.Z,
                Width = offsetRoad.W, Depth = offsetRoad.D, Rotation = offsetRoad.Rotation,
            };
            offsetDraft.Set("direction", "two-way");
            var offsetRec = StationModulePlacement.ToRecord(offsetDraft);
            var sideAprons = StationParkingLot.PlanDriveways(lotRec.Facts, new[] { lotRec, offsetRec });
            Assert.AreEqual(1, sideAprons.Count);
            Assert.IsTrue(sideAprons[0].IsSide);
            Assert.AreEqual(2, sideAprons[0].Curbs.Count);

            // Odd-depth 18x12 lot keeps its 6 m aisle on integer tiles [6..12] with exact integer node y=9.
            var lot12Draft = new StationEditDraft {
                Id = "lot-12", Type = "parking-lot", X = 0, Y = 0, Z = 0, Width = 18, Depth = 12, Rotation = 0,
            };
            lot12Draft.Set("arrangement", "perpendicular");
            var lot12Rec = StationModulePlacement.ToRecord(lot12Draft);
            var nodes12 = StationParkingLot.RoadNodes(new[] { lot12Rec }, 0);
            Assert.AreEqual(2, nodes12.Count);
            foreach (var n in nodes12) {
                Assert.AreEqual(System.Math.Round(n.X), n.X, 1e-6);
                Assert.AreEqual(System.Math.Round(n.Y), n.Y, 1e-6);
            }
            var right12 = nodes12.Find(n => n.Nx > 0.5);
            Assert.AreEqual(18.0, right12.X, 1e-6);
            Assert.AreEqual(9.0, right12.Y, 1e-6);
            var ep6 = StationParkingLot.NodeRoadEndpoint(right12, 1, 0, 6);
            var r6 = StationRoadDocument.Between(ep6, new RoadPosition(ep6.X + 12, ep6.Y), 0, 6, "two-way", false, "r6");
            Assert.AreEqual(18, r6.X);
            Assert.AreEqual(6, r6.Y);
            Assert.AreEqual(6, r6.D);

            // Deleting a parking lot finds every parked vehicle standing on top, and parked vehicles share one sweep family.
            var spawns = StationParkingLot.PlanVehicles(0, 0, 0, 18, 12, 0, 0, false, 0, 0,
                ParkingArrangement.Perpendicular, true, ParkingVehicleDensity.Dense, 77);
            var carRecs = new List<StationModuleRecord>();
            for (int i = 0; i < spawns.Count; i++) {
                var sp = spawns[i];
                var cd = new StationEditDraft {
                    Id = "car-" + i, Type = "parked-vehicle", X = sp.X, Y = sp.Y, Z = sp.Z,
                    Width = sp.W, Depth = sp.D, Rotation = sp.Rot, Axis = sp.Axis,
                    HasRailOffset = sp.HasRailOffset, RailOffsetX = sp.RailOffsetX, RailOffsetY = sp.RailOffsetY,
                };
                cd.Set("variant", sp.Variant);
                carRecs.Add(StationModulePlacement.ToRecord(cd));
            }
            var onLot = StationParkingLot.ParkedVehiclesOnLots(carRecs, new[] { lot12Rec });
            Assert.AreEqual(carRecs.Count, onLot.Count);
            Assert.IsFalse(StationModuleRuns.IsLineDeletable(carRecs[0]));
            Assert.AreEqual("parked-vehicle", StationSweep.FamilyOf(carRecs[0]));

            // Tight bike/moped parking lot (0.85 m stall pitch) and tight 1.90 x 0.78 m two-wheeler OBB clearance.
            var bikePlan5 = StationParkingLot.Plan(5, 2, ParkingArrangement.Bike, true);
            Assert.AreEqual(5, bikePlan5.Stalls.Count, "5 m bike lot packs 5 stalls at 0.85 m pitch");
            Assert.AreEqual(StationParkingLot.BikeStallPitch, bikePlan5.Stalls[0].Width, 1e-6);
            Assert.AreEqual(StationParkingLot.BikeStallPitch, bikePlan5.Stalls[1].Cx - bikePlan5.Stalls[0].Cx, 1e-6);
            var bikePlan6 = StationParkingLot.Plan(6, 2, ParkingArrangement.Bike, true);
            Assert.AreEqual(6, bikePlan6.Stalls.Count, "6 m bike lot packs 6 stalls at 0.85 m pitch");
            var bikeSpawns = StationParkingLot.PlanVehicles(0, 0, 0, 6, 2, 0, 0, false, 0, 0,
                ParkingArrangement.Bike, true, ParkingVehicleDensity.Dense, 99);
            Assert.GreaterOrEqual(bikeSpawns.Count, 4);
            var bikeBoxes = new List<StationBox>();
            for (int i = 0; i < bikeSpawns.Count; i++) {
                var sp = bikeSpawns[i];
                Assert.IsFalse(sp.Variant.EndsWith("-rider"), "parked bike lot spawns unoccupied bikes/mopeds only");
                var bd = new StationEditDraft {
                    Id = "bike-" + i, Type = "parked-vehicle", X = sp.X, Y = sp.Y, Z = sp.Z,
                    Width = sp.W, Depth = sp.D, Rotation = sp.Rot, Axis = sp.Axis,
                    HasRailOffset = sp.HasRailOffset, RailOffsetX = sp.RailOffsetX, RailOffsetY = sp.RailOffsetY,
                };
                bd.Set("variant", sp.Variant);
                var rec = StationModulePlacement.ToRecord(bd);
                Assert.IsTrue(StationFootprints.TryClearance(rec, out var box, out var reason), reason);
                Assert.AreEqual(0.78, System.Math.Min(box.Width, box.Depth), 1e-4, "two-wheeler OBB width is tight 0.78 m");
                Assert.AreEqual(1.90, System.Math.Max(box.Width, box.Depth), 1e-4, "two-wheeler OBB length is 1.90 m");
                foreach (var prev in bikeBoxes) {
                    Assert.IsFalse(box.Overlaps(prev, 1e-4), "adjacent 0.85 m pitched bikes must not collide");
                }
                bikeBoxes.Add(box);
            }

            var gateDraft = new StationEditDraft { Id = "pg-1", Type = "parking-gate", X = 18, Y = 8, Z = 0, Width = 4, Depth = 1, Rotation = 0 };
            var gateRec = StationModulePlacement.ToRecord(gateDraft);
            Assert.AreEqual("parking-gate", StationSweep.FamilyOf(gateRec));

            // Angled (~75°) passing road generates a T-junction driveway apron and cuts curbs in StationRoadDetails.
            var angledRoad = StationRoadDocument.Between(new RoadPosition(22, -4), new RoadPosition(27, 20), 0, 6, "two-way", false, "r-angled-75");
            var angledEdgeMouths = StationParkingLot.RoadEdgeIntervals(angledRoad, new[] { lot12Rec }, 0);
            Assert.Greater(angledEdgeMouths.Count, 0);
            var angledSaved = Metro.Persistence.StationRoadWrites.Apply(
                "{\"v\":1,\"name\":\"t\",\"city\":\"guangzhou\",\"levelBase\":0,\"storeyHeight\":5,\"cells\":[],\"modules\":[],\"lines\":[]}",
                new[] { angledRoad }, out _);
            var angledDoc = Metro.Persistence.StationDocumentReader.Read(angledSaved, StationSource.None);
            var angledRec = angledDoc.Document.Modules[0];
            var angledAprons = StationParkingLot.PlanDriveways(lot12Rec.Facts, new[] { lot12Rec, angledRec });
            Assert.AreEqual(1, angledAprons.Count);
            Assert.IsTrue(angledAprons[0].IsSide);
        }
    }
}
