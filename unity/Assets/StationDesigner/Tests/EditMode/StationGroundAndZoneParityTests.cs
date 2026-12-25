using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.EditModeTests {
    /// <summary>
    /// Domain D2 parity tests closing web suites:
    /// <c>ground</c>, <c>zones</c>, <c>save</c>, <c>grid</c>, <c>ceiling-cells</c>,
    /// <c>contact-finishes</c>, <c>walls</c>, <c>halfwall</c>, <c>triangle</c>,
    /// <c>wall-cuts</c>, <c>surfaces</c>, <c>local-cell-edit</c>, <c>facility</c>,
    /// <c>check-ceiling-floor</c>, and <c>check-tanwei-raised-floors</c>.
    /// </summary>
    public sealed class StationGroundAndZoneParityTests {
        static readonly string[] StockFinishes = {
            "floor.granite", "floor.concrete", "floor.marble", "floor.limestone",
            "floor.sandstone", "floor.slate", "floor.softwood", "floor.hardwood",
            "floor.tile", "floor.track", "floor.soil", "floor.obsidian", "floor.gravel", "floor.asphalt",
            "ceil.baffle", "ceil.baffle-cross", "ceil.metal-strips", "ceil.triangular-lattice", "ceil.metal", "ceil.steel",
            "wall.plaster", "wall.enamel", "wall.ceramic", "wall.stainless", "wall.aluminum", "wall.soil",
            "roof.aluzinc", "roof.tile",
        };

        GameObject rootObject;
        readonly List<Object> unityCleanup = new List<Object>();
        readonly List<StationCellView> cellViews = new List<StationCellView>();

        [SetUp]
        public void SetUp() {
            StationToolSelection.Reset();
            StationEditSession.Reset();
            rootObject = new GameObject("StationGroundAndZoneParityTests");
        }

        [TearDown]
        public void TearDown() {
            for (int i = cellViews.Count - 1; i >= 0; i--) {
                cellViews[i]?.ReleaseMeshes();
            }
            cellViews.Clear();
            for (int i = unityCleanup.Count - 1; i >= 0; i--) {
                if (unityCleanup[i] != null) Object.DestroyImmediate(unityCleanup[i]);
            }
            unityCleanup.Clear();
            StationEditHost.ResetForTests();
            if (rootObject != null) Object.DestroyImmediate(rootObject);
            rootObject = null;
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
            StationToolSelection.Reset();
            StationEditSession.Reset();
            PassengerPoseFeeds.Clear();
        }

        static JObject BaseSave(JArray cells = null, JArray modules = null, JArray lines = null, int? levelBase = 0) {
            var obj = new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["gameVersion"] = "0.2.0",
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = "Parity fixture",
                ["nameEn"] = "Parity",
                ["city"] = "guangzhou",
                ["seed"] = 1234567,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells ?? new JArray(),
                    ["modules"] = modules ?? new JArray(),
                    ["lines"] = lines ?? new JArray(),
                },
            };
            if (levelBase.HasValue) obj["levelBase"] = levelBase.Value;
            return obj;
        }

        static StationReadResult ReadSave(JObject save) {
            var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
            Assert.IsNotNull(read.Document);
            return read;
        }

        static JObject CellJson(int x, int y, int z, string fill = "solid", string[] tags = null, JObject finish = null, string zone = null, string room = null) {
            var obj = new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = fill };
            if (tags != null && tags.Length > 0) obj["tags"] = new JArray(tags);
            if (finish != null) obj["finish"] = finish;
            if (!string.IsNullOrEmpty(zone)) obj["zone"] = zone;
            if (!string.IsNullOrEmpty(room)) obj["room"] = room;
            return obj;
        }

        static StationGameHost CreateHost() {
            var hostGo = new GameObject(StationGameHost.ObjectName);
            hostGo.transform.SetParent(GameObject.Find("StationGroundAndZoneParityTests").transform, false);
            var host = hostGo.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake", BindingFlags.Instance | BindingFlags.NonPublic);
            Assert.IsNotNull(awake);
            awake.Invoke(host, null);
            StationEditFeature.Attach(host);
            StationEditHost.Ensure().Bind(host);
            return host;
        }

        static bool HasEdge(StationWalkGraph g, int fromX, int fromY, int fromZ, int toX, int toY, int toZ) {
            if (!g.TryNode(fromX, fromY, fromZ, out int u)) return false;
            if (!g.TryNode(toX, toY, toZ, out int v)) return false;
            var adj = g.AdjTo[u];
            for (int i = 0; i < adj.Length; i++) if (adj[i] == v) return true;
            return false;
        }

        static double SignedMeshVolumeAndCheckOutwardWinding(StationCellMeshResult result) {
            double vol6 = 0;
            int totalTris = 0;
            foreach (var g in result.Groups) {
                for (int t = 0; t < g.Indices.Length; t += 3) {
                    int i0 = g.Indices[t], i1 = g.Indices[t + 1], i2 = g.Indices[t + 2];
                    var a = g.Positions[i0];
                    var b = g.Positions[i1];
                    var c = g.Positions[i2];
                    var cross = Vector3.Cross(b - a, c - a);
                    Assert.Greater(Vector3.Dot(cross, g.Normals[i0]), 0f,
                        $"triangle {t / 3} in {g.GroupKey} must have outward winding matching normal");
                    vol6 += Vector3.Dot(a, Vector3.Cross(b, c));
                    totalTris++;
                }
            }
            Assert.Greater(totalTris, 0);
            return vol6 / 6.0;
        }

        /* ======================================================== 1. ZONES & GROUND */

        [Test]
        public void ZoneBarriersBlockUngatedPaidLineRestoreFlowWithGateAndApplyZoneMatrix() {
            StationSessionDocument CorridorDoc(bool withGate) {
                var doc = new StationSessionDocument { StationId = "zone-barriers", LevelBase = 0 };
                doc.Lines.Add(new StationLineFact {
                    Id = "line-1", Direction = "up", HeadwayPeak = 45, HeadwayOffpeak = 45, HeadwayLate = 45,
                    Stock = "L", Cars = 1, AlightPerTrain = 0, AuthoredAlight = true, ModelScale = 1,
                });
                // Corridor x=0..27, y=0, z=0: x=0..4 unpaid(2), x=5..7 paid(3), x=8..27 platform(4) matching 20 m L-stock track.
                for (int x = 0; x <= 27; x++) {
                    doc.Cells.Add(new StationCellFact {
                        X = x, Y = 0, Z = 0, Solid = true,
                        Zone = x <= 4 ? 2 : (x >= 8 ? 4 : 3),
                        Speed = 1.0,
                    });
                }
                doc.Modules.Add(new StationModuleFact {
                    Id = "exit-1", Type = "exit", X = 0, Y = 0, Z = 0, Rot = 0, Width = 1, Depth = 1, Height = 1,
                    Name = "A", ExitStyle = "virtual", HeadHouse = false, HasExitInRate = true, ExitInRate = 3600,
                });
                if (withGate) {
                    doc.Modules.Add(new StationModuleFact {
                        Id = "gate-1", Type = "gate", X = 5, Y = 0, Z = 0, Rot = 3, Width = 1, Depth = 1, Height = 1,
                        GateDir = 0, GateOpen = true, GateHasLane = true,
                    });
                }
                doc.Modules.Add(new StationModuleFact {
                    Id = "track-1", Type = "track", X = 8, Y = -1, Z = 0, Rot = 0, Width = 20, Depth = 1, Height = 1,
                    LineId = "line-1", Dir = "up",
                });
                doc.Modules.Add(new StationModuleFact {
                    Id = "edge-1", Type = "platform-edge", X = 8, Y = 0, Z = 0, Rot = 0, Width = 20, Depth = 1, Height = 1,
                    LineId = "line-1", RailId = "track-1", Side = "right", Dir = "up",
                });
                return doc;
            }

            // 1. Ungated unpaid|paid blocked when ZoneBarriers = true -> Boarded == 0, Stuck > 0.
            var blockedOpts = new StationWalkGraphOptions { ZoneBarriers = true, IncludeGround = false };
            var blockedDoc = CorridorDoc(withGate: false);
            var blockedGraph = StationWalkGraphBuilder.Build(blockedDoc, blockedOpts);
            Assert.IsFalse(HasEdge(blockedGraph, 4, 0, 0, 5, 0, 0),
                "ZoneBarriers=true must block ungated unpaid(4,0,0)->paid(5,0,0) edge");

            var blockedSession = new StationSimulationSession(new StationSessionSetup {
                Document = blockedDoc, Day = StationDayData.Default, StartSimTime = 7.5 * 3600,
                StartPlaying = true, Seed = 42, WalkOptions = blockedOpts,
            });
            blockedSession.Advance(90);
            Assert.AreEqual(0, blockedSession.Services.Boarded, "ungated fare line must prevent boarding");
            Assert.Greater(blockedSession.Services.Stuck, 0, "ungated fare line must produce stuck riders");

            // 2. Adding a fare gate at (5,0,0) restores flow across unpaid|paid.
            var gatedDoc = CorridorDoc(withGate: true);
            var gatedGraph = StationWalkGraphBuilder.Build(gatedDoc, blockedOpts);
            Assert.IsTrue(HasEdge(gatedGraph, 4, 0, 0, 5, 0, 0), "fare gate must bridge unpaid->gate");
            Assert.IsTrue(HasEdge(gatedGraph, 5, 0, 0, 6, 0, 0), "fare gate must bridge gate->paid");

            var gatedSession = new StationSimulationSession(new StationSessionSetup {
                Document = gatedDoc, Day = StationDayData.Default, StartSimTime = 7.5 * 3600,
                StartPlaying = true, Seed = 42, WalkOptions = blockedOpts,
            });
            gatedSession.Advance(90);
            Assert.Greater(gatedSession.GateFrames()[0].Served, 0, "adding fare gate must restore crowd flow through gate");
            Assert.Greater(gatedSession.Services.Boarded, 0, "adding fare gate must restore train boarding");

            // 3. Zone connectivity matrix: outside<->unpaid, none<->unpaid, none<->outside connect; none<->paid blocked; ZoneBarriers=false connects all.
            var matrixDoc = new StationSessionDocument { StationId = "zone-matrix", LevelBase = 0 };
            matrixDoc.Cells.Add(new StationCellFact { X = 0, Y = 0, Z = 0, Solid = true, Zone = 1, Speed = 1 }); // outside
            matrixDoc.Cells.Add(new StationCellFact { X = 1, Y = 0, Z = 0, Solid = true, Zone = 2, Speed = 1 }); // unpaid
            matrixDoc.Cells.Add(new StationCellFact { X = 2, Y = 0, Z = 0, Solid = true, Zone = 0, Speed = 1 }); // none
            matrixDoc.Cells.Add(new StationCellFact { X = 3, Y = 0, Z = 0, Solid = true, Zone = 1, Speed = 1 }); // outside
            matrixDoc.Cells.Add(new StationCellFact { X = 2, Y = 1, Z = 0, Solid = true, Zone = 3, Speed = 1 }); // paid

            var barrierGraph = StationWalkGraphBuilder.Build(matrixDoc, blockedOpts);
            Assert.IsTrue(HasEdge(barrierGraph, 0, 0, 0, 1, 0, 0), "outside <-> unpaid must connect");
            Assert.IsTrue(HasEdge(barrierGraph, 1, 0, 0, 2, 0, 0), "unpaid <-> none must connect");
            Assert.IsTrue(HasEdge(barrierGraph, 2, 0, 0, 3, 0, 0), "none <-> outside must connect");
            Assert.IsFalse(HasEdge(barrierGraph, 2, 0, 0, 2, 1, 0), "none <-> paid must be blocked under ZoneBarriers=true");

            var openGraph = StationWalkGraphBuilder.Build(matrixDoc, new StationWalkGraphOptions { ZoneBarriers = false, IncludeGround = false });
            Assert.IsTrue(HasEdge(openGraph, 2, 0, 0, 2, 1, 0), "ZoneBarriers=false must connect none <-> paid");
            var openCorridor = StationWalkGraphBuilder.Build(blockedDoc, new StationWalkGraphOptions { ZoneBarriers = false, IncludeGround = false });
            Assert.IsTrue(HasEdge(openCorridor, 4, 0, 0, 5, 0, 0), "ZoneBarriers=false must connect unpaid <-> paid");
        }

        [Test]
        public void ZonePlannerPreservesOverLimitReasonBucketFloods142x142AndRefusesWritingNone() {
            // Build a 142x142 room (20,164 explicit solid floor cells) at z=-5.
            const int side = 142;
            const int total = side * side; // 20,164 > MaxCells (10,000)
            var records = new StationCellRecord[total];
            int idx = 0;
            for (int y = 0; y < side; y++) {
                for (int x = 0; x < side; x++) {
                    records[idx++] = new StationCellRecord(x, y, -5, "full", "solid", "", null, null, "", "");
                }
            }
            var defaultDay = new StationDay(
                new StationSpan(23400, 84600),
                new StationSpan(27000, 32400),
                new StationSpan(63000, 68400),
                new StationDemand(1.0, 0.78, 1.0),
                new StationDemand(0.35, 0.4, 1.5),
                2026, 1, 1, Array.Empty<string>());
            var doc = new StationDocument("Large", "", "guangzhou", 1, 0, 5, defaultDay,
                records, Array.Empty<StationModuleRecord>(), Array.Empty<StationLineRecord>(),
                0, 0, StationSource.None, StationDocumentReader.FixedSavedAt, "");
            var world = StationZoneWorld.Build(doc);

            // 1. Rectangular drag Plan over > 10,000 cells preserves Reason == "over-limit" (surgical fix #1).
            var dragCells = new List<StationCellKey>(StationZonePlanner.MaxCells + 5);
            for (int i = 0; i < StationZonePlanner.MaxCells + 5; i++) {
                dragCells.Add(new StationCellKey(i % side, i / side, -5));
            }
            var overPlan = StationZonePlanner.Plan(world, dragCells, "paid");
            Assert.IsFalse(overPlan.HasWork, "overflow drag must emit no work");
            Assert.AreEqual(0, overPlan.Writes.Count);
            Assert.AreEqual("over-limit", overPlan.Reason, "Plan overflow must preserve Reason='over-limit'");

            // 2. Bucket flood over 142x142 (20,164 cells) succeeds completely without artificial 10k cap (surgical fix #1).
            var center = new StationCellKey(71, 71, -5);
            var bucketPlan = StationZonePlanner.Bucket(world, center, "paid");
            Assert.AreEqual("", bucketPlan.Reason, "142x142 bucket flood must not fail with over-limit");
            Assert.IsTrue(bucketPlan.HasWork);
            Assert.AreEqual(total, bucketPlan.Accepted.Count, "bucket must flood all 20,164 cells");
            Assert.AreEqual(total, bucketPlan.Writes.Count);
            var acceptedSet = new HashSet<StationCellKey>(bucketPlan.Accepted);
            Assert.IsTrue(acceptedSet.Contains(new StationCellKey(72, 71, -5)));
            Assert.IsTrue(acceptedSet.Contains(new StationCellKey(70, 71, -5)));
            Assert.IsTrue(acceptedSet.Contains(new StationCellKey(71, 72, -5)));
            Assert.IsTrue(acceptedSet.Contains(new StationCellKey(71, 70, -5)));

            // 3. Refuse writing 'none' onto unpainted cells and refuse bucket with 'none'.
            var nonePlan = StationZonePlanner.Plan(world, new[] { new StationCellKey(0, 0, -5) }, StationZoneIds.None);
            Assert.IsFalse(nonePlan.HasWork, "painting 'none' on unpainted cells must be a no-op");
            Assert.AreEqual("nothing-to-do", nonePlan.Reason);
            var noneBucket = StationZonePlanner.Bucket(world, new StationCellKey(0, 0, -5), StationZoneIds.None);
            Assert.IsFalse(noneBucket.HasWork);
            Assert.AreEqual("not-bucketable", noneBucket.Reason);
        }

        [Test]
        public void ZoneMapExcludesSoilCeilingsThinWallsMatchesOffGridBandAndImplicitStreetRules() {
            var cells = new JArray {
                CellJson(0, 0, -5, finish: new JObject { ["top"] = "floor.soil" }, zone: "unpaid"),
                CellJson(1, 0, -5, tags: new[] { "suspended-ceiling" }),
                CellJson(2, 0, -5, tags: new[] { "opening-ceiling" }),
                CellJson(3, 0, -5, tags: new[] { "half-wall:n" }),
                CellJson(4, 0, -5, zone: "paid"),                          // valid floor at -5
                CellJson(5, 0, -6, zone: "unpaid"),                        // off-grid -6 in levelBase=2 -> band -8!
                // Implicit street at z=0 with shapes above at z=1:
                CellJson(10, 0, 1, tags: new[] { "half-wall:n" }),         // thin wall leaves street (10,0,0) open
                CellJson(11, 0, 1),                                        // full block buries street (11,0,0)
                CellJson(12, 0, 1, tags: new[] { "tri-upper:n" }),         // tri-upper full base buries street (12,0,0)
                CellJson(13, 0, 1, tags: new[] { "tri-lower:n" }),         // tri-lower leaves street (13,0,0) open
            };
            var read = ReadSave(BaseSave(cells, levelBase: 2));
            var allFloors = new HashSet<StationCellKey>(
                StationZoneMap.Floors(read.Document).Select(f => new StationCellKey(f.X, f.Y, f.Z)));

            Assert.IsFalse(allFloors.Contains(new StationCellKey(0, 0, -5)), "floor.soil must be excluded from ZoneMap");
            Assert.IsFalse(allFloors.Contains(new StationCellKey(1, 0, -5)), "suspended-ceiling must be excluded from ZoneMap");
            Assert.IsFalse(allFloors.Contains(new StationCellKey(2, 0, -5)), "opening-ceiling must be excluded from ZoneMap");
            Assert.IsFalse(allFloors.Contains(new StationCellKey(3, 0, -5)), "thin wall course must be excluded from ZoneMap");
            Assert.IsTrue(allFloors.Contains(new StationCellKey(4, 0, -5)), "ordinary floor must be included");

            // With levelBase=2, storey bands are ..., -8, -3, 2; z=-6 belongs to band -8!
            var bandMinus8 = StationZoneMap.FloorsAt(read.Document, read.Index, -8);
            Assert.IsTrue(bandMinus8.Any(f => f.X == 5 && f.Y == 0 && f.Z == -6),
                "off-grid z=-6 must appear in band -8 when levelBase=2");

            // Implicit street under thin wall vs full / tri-upper.
            var zoneWorld = StationZoneWorld.Build(read.Index);
            Assert.IsTrue(zoneWorld.IsFloor(10, 0, 0), "implicit street under half-wall:n remains floor");
            Assert.IsFalse(zoneWorld.IsFloor(11, 0, 0), "implicit street under full block is buried");
            Assert.IsFalse(zoneWorld.IsFloor(12, 0, 0), "implicit street under tri-upper is buried");
            Assert.IsTrue(zoneWorld.IsFloor(13, 0, 0), "implicit street under tri-lower remains floor");
        }

        [Test]
        public void GroundRulesPreserveStreetUnderVirtualAndDoorwayExitsActAsCeilingRemoveIdempotentlyAndRestoreAfterTrack() {
            // 1. Only the wellway under a head-house with a run cuts grade.
            var modules = new JArray {
                new JObject { ["id"] = "exit-virt", ["type"] = "exit", ["x"] = 2, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["style"] = "virtual", ["name"] = "V" } },
                new JObject { ["id"] = "exit-door", ["type"] = "exit", ["x"] = 6, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["style"] = "doorway", ["name"] = "D" } },
                new JObject { ["id"] = "exit-head", ["type"] = "exit", ["x"] = 20, ["y"] = 2, ["z"] = 0, ["rot"] = 0, ["cfg"] = new JObject { ["covered"] = true, ["bays"] = 2, ["name"] = "H" } },
            };
            var exitRead = ReadSave(BaseSave(new JArray { CellJson(0, 0, -5) }, modules));
            var meshInput = StationCellRenderer.BuildInput(exitRead.Document, null, null, null);
            Assert.IsFalse(meshInput.GroundHoles.Contains(new StationCellKey(2, 2, 0)),
                "virtual exit at z=0 must leave street intact in BuildInput.GroundHoles");
            Assert.IsFalse(meshInput.GroundHoles.Contains(new StationCellKey(6, 2, 0)),
                "doorway exit at z=0 must leave street intact in BuildInput.GroundHoles");
            Assert.IsFalse(meshInput.GroundHoles.Contains(new StationCellKey(20, 2, 0)),
                "an empty head-house stands on intact pavement");
            modules.Add(new JObject {
                ["id"] = "stair", ["type"] = "stair", ["x"] = 20, ["y"] = -6, ["z"] = -5, ["rot"] = 0,
                ["from"] = new JObject { ["x"] = 20, ["y"] = -6, ["z"] = -5 },
                ["to"] = new JObject { ["x"] = 20, ["y"] = 2, ["z"] = 0 },
                ["cfg"] = new JObject { ["style"] = "straight", ["width"] = .68 },
            });
            var withRun = ReadSave(BaseSave(new JArray { CellJson(0, 0, -5) }, modules));
            var withRunMesh = StationCellRenderer.BuildInput(withRun.Document, null, null, null);
            Assert.IsTrue(withRunMesh.GroundHoles.Contains(new StationCellKey(21, 1, 0)),
                "the shared opening extends beside the run");
            Assert.IsFalse(withRunMesh.GroundHoles.Contains(new StationCellKey(22, 4, 0)),
                "pavement stays beneath the street apron");

            // 2. Virtual street at z=0 acts as ceiling for a clock at z=-5 unless (x,y,0) is explicit void.
            var clockMod = new JObject { ["id"] = "clk-1", ["type"] = "clock", ["x"] = 4, ["y"] = 4, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() };
            var intactStreetRead = ReadSave(BaseSave(new JArray { CellJson(4, 4, -5) }, new JArray { clockMod }));
            var intactMount = StationCeilingMounts.For(intactStreetRead.Document).Resolve(intactStreetRead.Document.Modules[0].Facts, 4.0);
            Assert.AreEqual(StationCeilingMounts.SupportKind.CeilingGround, intactMount.Support,
                "virtual street at z=0 must act as ceiling for z=-5 fixture");
            Assert.AreEqual(0.0, intactMount.Underside, 1e-9);

            var voidStreetRead = ReadSave(BaseSave(new JArray { CellJson(4, 4, -5), CellJson(4, 4, 0, fill: "void") }, new JArray { clockMod }));
            var voidMount = StationCeilingMounts.For(voidStreetRead.Document).Resolve(voidStreetRead.Document.Modules[0].Facts, 4.0);
            Assert.AreEqual(StationCeilingMounts.SupportKind.Fallback, voidMount.Support,
                "explicit void at z=0 removes virtual street ceiling");

            // 3. PlanRemoveCells is idempotent on existing void at grade and on empty non-grade coordinates.
            var voidRead = ReadSave(BaseSave(new JArray { CellJson(3, 3, 0, fill: "void") }));
            var voidWorld = StationCellEditWorld.Build(voidRead.Index);
            var removeVoid = StationCellPlanner.PlanRemoveCells(voidWorld, new[] { new StationCellKey(3, 3, 0) });
            Assert.IsFalse(removeVoid.HasWork, "removing an already-void grade cell must be a no-op");
            var removeAir = StationCellPlanner.PlanRemoveCells(voidWorld, new[] { new StationCellKey(3, 3, 2) });
            Assert.IsFalse(removeAir.HasWork, "removing empty non-grade cell must be a no-op");

            // 4. Ground-level track punches street hole; removing the track restores implicit street.
            var trackSave = BaseSave(null, new JArray {
                new JObject { ["id"] = "trk-1", ["type"] = "track", ["x"] = 0, ["y"] = 0, ["z"] = 0, ["rot"] = 0, ["w"] = 6, ["cfg"] = new JObject { ["line"] = "1" } },
            });
            var withTrack = ReadSave(trackSave);
            Assert.IsTrue(StationZoneWorld.Build(withTrack.Index).IsGroundHole(2, 0), "grade track must punch street hole");
            Assert.IsTrue(StationCellRenderer.BuildInput(withTrack.Document, null, null, null).GroundHoles.Contains(new StationCellKey(2, 0, 0)));

            var withoutTrackJson = StationModuleEdits.Apply(trackSave.ToString(Formatting.None), StationModuleEditMode.Remove, null, "trk-1", out var rmCode);
            Assert.IsNotNull(withoutTrackJson, rmCode);
            var withoutTrack = StationDocumentReader.Read(withoutTrackJson, StationSource.None);
            Assert.IsFalse(StationZoneWorld.Build(withoutTrack.Index).IsGroundHole(2, 0), "removing track must restore street");
            Assert.IsFalse(StationCellRenderer.BuildInput(withoutTrack.Document, null, null, null).GroundHoles.Contains(new StationCellKey(2, 0, 0)));
        }

        /* ======================================================== 2. SAVE & GRID */

        [Test]
        public void SaveReaderAndCandidateRejectAllFourErrorCasesAndRepairMetadataDayLinesAndGround() {
            // 1. All 4 error rejections on both StationSaveCandidate.InspectV1 and StationDocumentReader.Read.
            var badSaves = new[] {
                ("corrupt JSON", "{not-json"),
                ("non-metro-save", "{\"format\":\"other\",\"formatVersion\":1,\"static\":{\"cells\":[]}}"),
                ("formatVersion > 1", "{\"format\":\"metro-save\",\"formatVersion\":2,\"static\":{\"cells\":[]}}"),
                ("missing static.cells", "{\"format\":\"metro-save\",\"formatVersion\":1,\"static\":{}}"),
            };
            foreach (var (label, text) in badSaves) {
                Assert.Throws<FormatException>(() => StationSaveCandidate.InspectV1(text), $"InspectV1 must reject {label}");
                Assert.Throws<StationRejectedException>(() => StationDocumentReader.Read(text, StationSource.None),
                    $"StationDocumentReader.Read must reject {label}");
            }

            // 2. levelBase default 0 and round-trip.
            var defaultBase = ReadSave(BaseSave(levelBase: null));
            Assert.AreEqual(0, defaultBase.Document.LevelBase, "missing levelBase must default to 0");
            var base3 = ReadSave(BaseSave(levelBase: 3));
            Assert.AreEqual(3, base3.Document.LevelBase);
            var base3Reopen = StationDocumentReader.Read(StationDocumentReader.Write(base3.Document, DateTimeOffset.UtcNow), StationSource.None);
            Assert.AreEqual(3, base3Reopen.Document.LevelBase, "levelBase must round-trip through Write/Read");

            // 3. Missing/corrupt service, peaks, demand (incl. flat legacy demand), calendar (Feb 31->28, invalid holiday, workdays stripped).
            foreach (var badDay in new[] {
                new JObject(),
                new JObject { ["service"] = new JArray(), ["peaks"] = new JObject(), ["demand"] = new JArray(), ["calendar"] = new JArray() },
                new JObject {
                    ["service"] = new JObject { ["from"] = 80000, ["to"] = 10000 }, // inverted
                    ["peaks"] = new JArray {
                        new JObject { ["from"] = 70000, ["to"] = 60000 },          // inverted
                        new JObject { ["from"] = 50000, ["to"] = 40000 },          // inverted & before early
                    },
                    ["demand"] = new JObject { ["amPeak"] = 1.8, ["pmPeak"] = 1.2, ["sharpness"] = 0.9 }, // flat legacy demand
                    ["calendar"] = new JObject {
                        ["epoch"] = new JObject { ["year"] = 2026, ["month"] = 2, ["day"] = 31 },
                        ["holidays"] = new JArray { "2026-01-01", "not-a-date", 12345 },
                        ["workdays"] = new JArray { "2026-01-04" },
                    },
                },
            }) {
                var repaired = JObject.Parse(StationDayRepair.RepairJson(badDay.ToString(Formatting.None)));
                Assert.Less((int)repaired["service"]["from"], (int)repaired["service"]["to"]);
                var peaks = (JArray)repaired["peaks"];
                Assert.AreEqual(2, peaks.Count);
                Assert.Less((int)peaks[0]["from"], (int)peaks[0]["to"]);
                Assert.LessOrEqual((int)peaks[0]["to"], (int)peaks[1]["from"]);
                Assert.Less((int)peaks[1]["from"], (int)peaks[1]["to"]);
                Assert.IsNotNull(repaired["demand"]["workday"]);
                Assert.IsNotNull(repaired["demand"]["offday"]);
                Assert.IsNull(repaired["calendar"]["workdays"], "legacy workdays key must be stripped");
            }

            // Specific Feb 31 -> Feb 28, flat legacy demand -> workday, invalid holiday stripped.
            var specificDay = JObject.Parse(StationDayRepair.RepairJson(new JObject {
                ["demand"] = new JObject { ["amPeak"] = 1.8, ["pmPeak"] = 1.2, ["sharpness"] = 0.9 },
                ["calendar"] = new JObject {
                    ["epoch"] = new JObject { ["year"] = 2026, ["month"] = 2, ["day"] = 31 },
                    ["holidays"] = new JArray { "2026-05-01", "bad-holiday", "2026-1-1" },
                    ["workdays"] = new JArray { "2026-05-09" },
                },
            }.ToString(Formatting.None)));
            Assert.AreEqual(28, (int)specificDay["calendar"]["epoch"]["day"], "Feb 31 2026 must clamp to Feb 28");
            CollectionAssert.AreEqual(new[] { "2026-05-01" }, ((JArray)specificDay["calendar"]["holidays"]).Select(t => (string)t).ToArray());
            Assert.AreEqual(1.8, (double)specificDay["demand"]["workday"]["amPeak"], 1e-6, "flat legacy demand populates workday");
            Assert.IsNull(specificDay["calendar"]["workdays"]);

            // 4. nameEn trim & bad type, legacy upTerminus/downTerminus, modelScale normalized without mutating caller JSON.
            var callerSave = BaseSave(
                new JArray {
                    CellJson(1, 0, 0, zone: "unpaid", finish: new JObject { ["top"] = "floor.granite", ["bottom"] = "ceil.steel" }),
                    CellJson(2, 0, 0, tags: new[] { "painted-ground" }, finish: new JObject { ["bottom"] = "ceil.baffle" }),
                },
                null,
                new JArray {
                    new JObject { ["id"] = "1", ["name"] = "1号线", ["colour"] = "#f3d03e", ["stock"] = "A", ["cars"] = 5, ["modelScale"] = 1.25 },
                });
            callerSave["nameEn"] = "  Canton Tower  ";
            string callerBefore = callerSave.ToString(Formatting.None);

            var candidate = StationSaveCandidate.InspectV1(callerSave);
            Assert.AreEqual(callerBefore, callerSave.ToString(Formatting.None), "InspectV1(JObject) must not mutate caller JSON");
            var inspected = JObject.Parse(candidate.InspectJson());
            Assert.AreEqual("Canton Tower", (string)inspected["nameEn"], "nameEn must be trimmed");
            Assert.AreEqual(0.98, (double)inspected["lines"][0]["modelScale"], 1e-9, "modelScale must normalize to 0.98");
            Assert.AreEqual("", (string)inspected["lines"][0]["upTerminus"], "missing upTerminus defaults to empty string");
            Assert.AreEqual("", (string)inspected["lines"][0]["downTerminus"], "missing downTerminus defaults to empty string");

            var badNameEn = BaseSave();
            badNameEn["nameEn"] = 9999;
            Assert.AreEqual("", ReadSave(badNameEn).Document.NameEn, "non-string nameEn must normalize to empty string");

            // Implicit street vs painted/zoned street & finishes round-trip.
            var rtRead = ReadSave(callerSave);
            var rtWritten = StationDocumentReader.Write(rtRead.Document, DateTimeOffset.UtcNow);
            var rtAgain = StationDocumentReader.Read(rtWritten, StationSource.None);
            Assert.IsNull(rtAgain.Index.GetCell(0, 0, 0), "implicit street cell must stay absent from saved cells");
            var c1 = rtAgain.Index.GetCell(1, 0, 0);
            Assert.IsNotNull(c1);
            Assert.AreEqual("unpaid", c1.Zone);
            Assert.AreEqual("floor.granite", c1.FinishOf("top"));
            Assert.AreEqual("ceil.steel", c1.FinishOf("bottom"));
            var c2 = rtAgain.Index.GetCell(2, 0, 0);
            Assert.IsNotNull(c2);
            Assert.IsTrue(c2.HasTag("painted-ground"));
            Assert.AreEqual("ceil.baffle", c2.FinishOf("bottom"));
        }

        [Test]
        public void GridRepairDropsFractional3x3PatchAndSupportedModuleFamiliesCreateIntegerCoordinates() {
            // 1. StationGridRepair drops fractional 3x3 patch (9 cells) while keeping integer cells.
            var cells = new JArray {
                CellJson(0, 0, 0),
                CellJson(1, 0, 0),
            };
            for (int dx = 0; dx < 3; dx++) {
                for (int dy = 0; dy < 3; dy++) {
                    cells.Add(new JObject { ["x"] = dx + 0.5, ["y"] = dy + 0.25, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            var repaired = JObject.Parse(StationGridRepair.RepairJson(new JObject {
                ["cells"] = cells,
                ["modules"] = new JArray(),
            }.ToString(Formatting.None)));
            Assert.AreEqual(9, (int)repaired["droppedCells"], "fractional 3x3 patch (9 cells) must be dropped");
            Assert.AreEqual(2, ((JArray)repaired["cells"]).Count, "integer cells must survive grid repair");

            // 2. Integer-grid sweep over supported StationModuleFamilies.TryCreate options across rotations 0..3 & widths.
            var families = new[] {
                "bench", "bench-steel-2", "fence", "tactile-guide", "floor-mark-boarding",
                "tvm", "vending", "bin", "desk", "guidepost", "urinal", "sink", "tv", "vent",
                "clock", "clock-digital", "cctv", "monitor-ceiling", "monitor-wall",
                "curtain-wall", "glass-2x2", "door-steel-2", "gate", "billboard-wide",
                "calligraphy-kai-h", "sign-ceiling", "sign-wall", "pillar-slim", "pillar-thick",
                "hanger-roof", "hanger-post", "psd-end", "exit-covered-2", "stair", "escalator",
            };
            var hit = new StationPlacementHit(4, 5, 0, 4, 5, 0, true, new StationPoint(4.5, 5.5, 1.0), 1.0);
            int createdCount = 0;
            foreach (var tool in families) {
                foreach (int rot in new[] { 0, 1, 2, 3 }) {
                    foreach (int width in tool == "curtain-wall" ? new[] { 1, 2, 3, 4 } : tool == "hanger-roof" ? new[] { 4, 6, 8 } : new[] { 1 }) {
                        var req = new StationPlacementRequest { ToolType = tool, Rotation = rot, Width = width, Hit = hit };
                        Assert.IsTrue(StationModuleFamilies.TryCreate(req, out var draft, out var reason),
                            $"TryCreate failed for {tool} rot={rot} w={width}: {reason}");
                        Assert.IsNotNull(draft);
                        if (draft.From.HasValue) {
                            Assert.AreEqual(Math.Truncate(draft.From.Value.X), draft.From.Value.X, $"{tool} From.X must be integer");
                            Assert.AreEqual(Math.Truncate(draft.From.Value.Y), draft.From.Value.Y, $"{tool} From.Y must be integer");
                            Assert.AreEqual(Math.Truncate(draft.From.Value.Z), draft.From.Value.Z, $"{tool} From.Z must be integer");
                        }
                        if (draft.To.HasValue) {
                            Assert.AreEqual(Math.Truncate(draft.To.Value.X), draft.To.Value.X, $"{tool} To.X must be integer");
                            Assert.AreEqual(Math.Truncate(draft.To.Value.Y), draft.To.Value.Y, $"{tool} To.Y must be integer");
                            Assert.AreEqual(Math.Truncate(draft.To.Value.Z), draft.To.Value.Z, $"{tool} To.Z must be integer");
                        }
                        var modJson = StationModuleEdits.ToSaveRecord(draft);
                        Assert.IsTrue(StationGridRepair.KeepsModule(modJson),
                            $"created {tool} rot={rot} w={width} must survive StationGridRepair.KeepsModule");
                        createdCount++;
                    }
                }
            }
            Assert.Greater(createdCount, 100);
        }

        /* ================= 3. CEILING CELLS, TANWEI RAISED FLOORS & CONTACT FINISHES */

        [Test]
        public void CeilingClassificationMatchesTianheSlabExclusionsAndMinusFiveBoundary() {
            StationCellMeshResult MeshCells(IEnumerable<StationMeshCell> cells) {
                var input = new StationCellMeshInput {
                    LevelBase = 0, StoreyHeight = 5, VirtualGround = false, BuildGround = false, BuildCeilings = true,
                };
                input.Cells.AddRange(cells);
                return StationCellMesher.Mesh(input);
            }

            // 1. Tianhe -11 untagged ceiling slab above -15 floor classifies as StationSurfaceRole.Ceiling.
            var tianheSlab = new List<StationMeshCell>();
            for (int x = 19; x <= 21; x++) {
                for (int y = -103; y <= -101; y++) {
                    foreach (int z in new[] { -15, -11, -5 }) {
                        tianheSlab.Add(new StationMeshCell { X = x, Y = y, Z = z, Solid = true, Shape = StationCellShape.Full });
                    }
                }
            }
            var tianheMesh = MeshCells(tianheSlab);
            Assert.IsTrue(tianheMesh.Faces.Any(f => f.X == 20 && f.Y == -102 && f.Z == -11 && f.Role == StationSurfaceRole.Ceiling),
                "Tianhe untagged -11 slab above -15 floor must classify into Ceiling role");
            Assert.IsFalse(tianheMesh.Faces.Any(f => f.X == 20 && f.Y == -102 && f.Z == -15 && f.Role == StationSurfaceRole.Ceiling),
                "-15 floor must never classify as Ceiling");
            Assert.IsFalse(tianheMesh.Faces.Any(f => f.X == 20 && f.Y == -102 && f.Z == -5 && f.Role == StationSurfaceRole.Ceiling),
                "-5 floor must never classify as Ceiling");

            // 2. half-wall:n at -11 excluded from Ceiling pass.
            var halfWallSlab = new[] {
                new StationMeshCell { X = 0, Y = 0, Z = -15, Solid = true, Shape = StationCellShape.Full },
                new StationMeshCell { X = 0, Y = 0, Z = -11, Solid = true, Shape = StationCellShape.Half(StationWallSide.N), Flags = StationMeshCellFlags.Wall },
                new StationMeshCell { X = 1, Y = 0, Z = -11, Solid = true, Shape = StationCellShape.Full },
            };
            var halfWallMesh = MeshCells(halfWallSlab);
            Assert.IsFalse(halfWallMesh.Faces.Any(f => f.X == 0 && f.Y == 0 && f.Z == -11 && f.Role == StationSurfaceRole.Ceiling),
                "half-wall:n must be excluded from Ceiling pass");

            // 3. Unsupported slab at -11 (no -15 floor beneath) excluded from Ceiling pass.
            var unsupportedSlab = new[] {
                new StationMeshCell { X = 0, Y = 0, Z = -11, Solid = true, Shape = StationCellShape.Full },
                new StationMeshCell { X = 1, Y = 0, Z = -11, Solid = true, Shape = StationCellShape.Full },
            };
            var unsupportedMesh = MeshCells(unsupportedSlab);
            Assert.IsFalse(unsupportedMesh.Faces.Any(f => f.X == 0 && f.Y == 0 && f.Z == -11 && f.Role == StationSurfaceRole.Ceiling),
                "unsupported untagged slab with no floor beneath must be excluded from Ceiling pass");

            // 4. check-ceiling-floor: -5 floor tagged opening-ceiling / suspended-ceiling stays outside Ceiling pass!
            foreach (var flags in new[] { StationMeshCellFlags.None, StationMeshCellFlags.OpeningCeiling, StationMeshCellFlags.SuspendedCeiling }) {
                var minus5 = new[] {
                    new StationMeshCell { X = 97, Y = -99, Z = -20, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 97, Y = -99, Z = -15, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 97, Y = -99, Z = -5, Solid = true, Shape = StationCellShape.Full, Flags = flags },
                    new StationMeshCell { X = 97, Y = -100, Z = -5, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.OpeningCeiling },
                };
                var mesh = MeshCells(minus5);
                Assert.IsTrue(mesh.Faces.Any(f => f.X == 97 && f.Y == -99 && f.Z == -5 && f.Role != StationSurfaceRole.Ceiling),
                    $"floor at z=-5 (flags={flags}) must remain outside Ceiling pass");
                Assert.IsFalse(mesh.Faces.Any(f => f.X == 97 && f.Y == -99 && f.Z == -5 && f.Role == StationSurfaceRole.Ceiling),
                    $"floor at z=-5 (flags={flags}) must never emit Ceiling role");
            }
        }

        [Test]
        public void TanweiRaisedFloorsAtZ11RemainDrawableAndPickableAtActiveLevel10UnderAutoCeiling() {
            var tanweiPath = Path.Combine(Application.dataPath, "StationDesigner", "Demos", "tanwei.metro.json");
            Assert.IsTrue(File.Exists(tanweiPath), "Missing shipped tanwei.metro.json");
            var raw = JObject.Parse(File.ReadAllText(tanweiPath));

            var mat = new Material(Shader.Find("Hidden/InternalErrorShader") ?? Shader.Find("Standard"));
            unityCleanup.Add(mat);

            // Extract neighborhoods around (15, 2, 11) and (22, -5, 11) from the real Tanwei demo so all 3 tag variants run fast & exact.
            var origCells = (JArray)raw["static"]["cells"];
            var localCells = new JArray();
            foreach (var tok in origCells) {
                var c = (JObject)tok;
                int x = (int)c["x"], y = (int)c["y"];
                if ((Math.Abs(x - 15) <= 3 && Math.Abs(y - 2) <= 3) ||
                    (Math.Abs(x - 22) <= 3 && Math.Abs(y + 5) <= 3)) {
                    localCells.Add(c.DeepClone());
                }
            }
            Assert.IsTrue(localCells.Any(t => (int)t["x"] == 15 && (int)t["y"] == 2 && (int)t["z"] == 11),
                "Tanwei demo must contain raised floor (15,2,11)");
            Assert.IsTrue(localCells.Any(t => (int)t["x"] == 22 && (int)t["y"] == -5 && (int)t["z"] == 11),
                "Tanwei demo must contain raised floor (22,-5,11)");

            var registry = new StationVisibilityRegistry();
            try {
                registry.State.ActiveLevel = 10;
                registry.State.LevelBase = (int)(raw["levelBase"] ?? 0);
                registry.State.StoreyHeight = (int)(raw["storeyHeight"] ?? 5);
                registry.State.AutoCeiling = true;
                registry.State.ShowLevels = false;
                Assert.AreEqual(StationDrawMode.Base, registry.DecidePart(StationPartRole.Slab, new[] { 10 }),
                    "active level 10 slabs draw under AutoCeiling=true");

                foreach (var tag in new[] { null, "opening-ceiling", "suspended-ceiling" }) {
                    var mutated = (JArray)localCells.DeepClone();
                    if (tag != null) {
                        foreach (var tok in mutated) {
                            var c = (JObject)tok;
                            int x = (int)c["x"], y = (int)c["y"], z = (int)c["z"];
                            if (z == 11 && ((x == 15 && y == 2) || (x == 22 && y == -5))) {
                                c["tags"] = new JArray(tag);
                            }
                        }
                    }
                    var doc = ReadSave(BaseSave(mutated, levelBase: registry.State.LevelBase)).Document;
                    var meshInput = StationCellRenderer.BuildInput(doc, null, null, null);
                    meshInput.VirtualGround = false;
                    meshInput.BuildGround = false;

                    var view = StationCellView.Build(new StationCellViewRequest {
                        Mesh = meshInput,
                        ResolveFinish = _ => mat,
                        ToWorld = StationCoordinates.Point,
                        BuildPickMap = true,
                    }, rootObject.transform);
                    cellViews.Add(view);

                    // Apply ActiveLevel=10 + AutoCeiling=true (hide all Ceiling pass and non-level-10 storeys).
                    view.SetVisibleStoreys(new[] { 10 });
                    view.SetRoleVisible(StationSurfaceRole.Ceiling, false);

                    foreach (var (tx, ty) in new[] { (15, 2), (22, -5) }) {
                        // Document (tx + 0.5, ty + 0.5, 13) looking straight down (-Z doc == -Y world).
                        var origin = StationCoordinates.Point(new Vector3(tx + 0.5f, ty + 0.5f, 13f));
                        var ray = new Ray(origin, Vector3.down);
                        Assert.IsTrue(view.TryPick(ray, out var hit),
                            $"Tanwei raised floor ({tx},{ty},11) must stay drawable & pickable under AutoCeiling=true (tag={tag ?? "none"})");
                        Assert.AreEqual(tx, hit.X);
                        Assert.AreEqual(ty, hit.Y);
                        Assert.AreEqual(11, hit.Z);
                        Assert.AreEqual(StationFace.Top, hit.Face);
                        Assert.AreNotEqual(StationSurfaceRole.Ceiling, hit.Role,
                            $"raised floor ({tx},{ty},11) must not be classified as Ceiling (tag={tag ?? "none"})");
                    }
                }
            } finally {
                registry.Dispose();
            }
        }

        [Test]
        public void ContactFinishesSurviveVoidNeighborAndRoundTripThroughTryApplyCellsAndTryUndo() {
            // 1. Void neighbor preserves painted face in StationCellNormalization.NormalizeJson.
            var withVoid = new JArray {
                CellJson(0, 0, 0, finish: new JObject { ["e"] = "wall.enamel", ["top"] = "floor.marble" }),
                CellJson(1, 0, 0, fill: "void"),
            };
            var normVoid = JArray.Parse(StationCellNormalization.NormalizeJson(withVoid.ToString(Formatting.None)));
            Assert.AreEqual("wall.enamel", (string)normVoid[0]["finish"]["e"],
                "void neighbor must preserve painted contact face");
            Assert.AreEqual("floor.marble", (string)normVoid[0]["finish"]["top"]);

            // 2. StationEditSession.TryApplyCells adding solid neighbor clears contact face; TryUndo restores it!
            var host = CreateHost();
            var save = BaseSave(new JArray {
                CellJson(0, 0, -5, finish: new JObject { ["e"] = "wall.enamel", ["top"] = "floor.marble" }),
            });
            Assert.IsTrue(host.OpenDocument(save.ToString(Formatting.None), "contact-rt").Accepted);
            Assert.AreEqual("wall.enamel", host.Index.GetCell(0, 0, -5).FinishOf("e"));

            var addEast = new StationCellPatch();
            addEast.Add(StationCellWrite.Set(new StationCellKey(1, 0, -5), false));
            Assert.IsTrue(StationEditSession.TryApplyCells(host, addEast, "add-east", "cmd-add-east", out var applyRes, out var applyCode),
                applyCode ?? "TryApplyCells failed");
            Assert.IsTrue(applyRes.Accepted);
            Assert.AreEqual("", host.Index.GetCell(0, 0, -5).FinishOf("e"),
                "adding solid east neighbor must clear covered east contact finish");
            Assert.AreEqual("floor.marble", host.Index.GetCell(0, 0, -5).FinishOf("top"),
                "exposed top finish must remain intact");

            Assert.IsTrue(StationEditSession.TryUndo(host, out var undoRes, out var undoCode), undoCode ?? "TryUndo failed");
            Assert.IsTrue(undoRes.Accepted);
            Assert.IsNull(host.Index.GetCell(1, 0, -5), "undo must remove added east neighbor");
            Assert.AreEqual("wall.enamel", host.Index.GetCell(0, 0, -5).FinishOf("e"),
                "undo must restore previously cleared east contact finish");
        }

        /* ====== 4. WEDGES, HALF-WALLS, WALL-CUTS, WALLS, SURFACES, LOCAL-EDIT, FACILITY */

        [Test]
        public void AllTwelveWedgesMeshToExactHalfCubicMetreFiveFacesOutwardWindingAndDistinctSignatures() {
            var signatures = new HashSet<string>(StringComparer.Ordinal);
            foreach (var tri in new[] { StationTriangleKind.Upper, StationTriangleKind.Lower, StationTriangleKind.Plan }) {
                foreach (var side in new[] { StationWallSide.N, StationWallSide.E, StationWallSide.S, StationWallSide.W }) {
                    var input = new StationCellMeshInput { VirtualGround = false, BuildGround = false, BuildCeilings = false };
                    var slope = StationCellRules.TriangleSlopeFace(tri, side);
                    const string enamel = "wall.enamel";
                    var finish = tri != StationTriangleKind.Plan ? default :
                        slope == StationFace.E ? new StationFinishSet(e: enamel) : new StationFinishSet(w: enamel);
                    var shape = StationCellShape.Wedge(tri, side);
                    input.Cells.Add(new StationMeshCell {
                        X = 0, Y = 0, Z = 0, Solid = true, Shape = shape, Finish = finish,
                    });
                    var res = StationCellMesher.Mesh(input);
                    double volume = SignedMeshVolumeAndCheckOutwardWinding(res);
                    Assert.AreEqual(0.5, volume, 1e-5, $"wedge {tri}:{side} signed volume must be 0.5 m^3");

                    var distinctNormals = new HashSet<string>(StringComparer.Ordinal);
                    var verts = new List<string>();
                    foreach (var g in res.Groups) {
                        for (int i = 0; i < g.Normals.Length; i++) {
                            var n = g.Normals[i];
                            distinctNormals.Add(string.Format(CultureInfo.InvariantCulture, "{0:F3},{1:F3},{2:F3}", n.x, n.y, n.z));
                            var p = g.Positions[i];
                            verts.Add(string.Format(CultureInfo.InvariantCulture, "{0:F3},{1:F3},{2:F3}", p.x, p.y, p.z));
                        }
                    }
                    Assert.AreEqual(5, distinctNormals.Count, $"wedge {tri}:{side} must have exactly 5 distinct faces");
                    if (tri == StationTriangleKind.Plan) {
                        var painted = res.Groups.Single(group => group.FinishId == enamel);
                        Assert.AreEqual(6, painted.Indices.Length, "Only the diagonal quad is painted");
                        Assert.IsTrue(painted.Normals.All(n => Math.Abs(n.x) > 0.7f && Math.Abs(n.y) > 0.7f && n.z == 0),
                            "The painted diagonal is vertical in document coordinates");
                        Assert.AreEqual(slope, res.Faces.Single(face => face.FinishId == enamel).Face);
                    }
                    verts.Sort(StringComparer.Ordinal);
                    signatures.Add(string.Join("|", verts));
                }
            }
            Assert.AreEqual(12, signatures.Count, "all wedge orientations must produce distinct mesh signatures");
        }

        [Test]
        public void CutBitmasksQuartersLShapeOppositeUnionPlanCutMergeAndRefusalPreserveFinishAndZone() {
            // 1. All 4 half-corner quarters = 0.25 m^3, L-shape (3 quarters) = 0.75 m^3,
            //    adjacent corners -> Half (0.5 m^3), opposite corners -> Cuts (0.5 m^3), full union -> Full (1.0 m^3).
            double MeshShapeVolume(StationCellShape shape) {
                var input = new StationCellMeshInput { VirtualGround = false, BuildGround = false, BuildCeilings = false };
                input.Cells.Add(new StationMeshCell { X = 0, Y = 0, Z = 0, Solid = true, Shape = shape });
                return SignedMeshVolumeAndCheckOutwardWinding(StationCellMesher.Mesh(input));
            }

            foreach (var side in new[] { StationWallSide.N, StationWallSide.E, StationWallSide.S, StationWallSide.W }) {
                Assert.AreEqual(0.25, MeshShapeVolume(StationCellShape.Corner(side)), 1e-5, $"half-corner:{side}");
                Assert.AreEqual(0.5, MeshShapeVolume(StationCellShape.Half(side)), 1e-5, $"half-wall:{side}");
            }

            int nBit = StationCellRules.CornerMask(StationWallSide.N);
            int eBit = StationCellRules.CornerMask(StationWallSide.E);
            int sBit = StationCellRules.CornerMask(StationWallSide.S);
            int wBit = StationCellRules.CornerMask(StationWallSide.W);
            Assert.AreEqual(StationCellRules.HalfMask(StationWallSide.N), nBit | eBit);
            Assert.AreEqual(StationCellShape.Half(StationWallSide.N), StationCellRules.ShapeFromCutMask(nBit | eBit));
            Assert.AreEqual(StationCellShape.Cuts(nBit | sBit), StationCellRules.ShapeFromCutMask(nBit | sBit));
            Assert.AreEqual(StationCellShape.Cuts(nBit | eBit | sBit), StationCellRules.ShapeFromCutMask(nBit | eBit | sBit));
            Assert.AreEqual(StationCellShape.Full, StationCellRules.ShapeFromCutMask(nBit | eBit | sBit | wBit));
            Assert.AreEqual(15, StationCellRules.WallCutMask(new[] { "half-wall:n", "half-wall:s" }));
            Assert.AreEqual(0.75, MeshShapeVolume(StationCellShape.Cuts(nBit | eBit | sBit)), 1e-5, "L-shape 3 quarters = 0.75 m^3");
            Assert.AreEqual(0.50, MeshShapeVolume(StationCellShape.Cuts(nBit | sBit)), 1e-5, "opposite 2 quarters = 0.50 m^3");
            Assert.AreEqual(1.00, MeshShapeVolume(StationCellShape.Full), 1e-5, "full 4-quarter union = 1.00 m^3");

            // CutInnerFaces for L-shape missing SW (wBit): looks S from NW and W from SE.
            var lInner = StationCellRules.CutInnerFaces(nBit | eBit | sBit);
            CollectionAssert.AreEquivalent(new[] { StationFace.S, StationFace.W }, lInner);

            // 2. PlanCut / PlanWalls: merge 4 quarters sequentially -> Full (WallCutMask == 15), 5th piece refused/skipped, finish & zone preserved!
            var save = BaseSave(new JArray {
                CellJson(2, 2, -5, tags: new[] { "wall", "half-corner:n" },
                    finish: new JObject { ["top"] = "floor.marble" }, zone: "paid"),
            });
            string json = save.ToString(Formatting.None);
            var key = new StationCellKey(2, 2, -5);

            foreach (var nextCorner in new[] { StationWallSide.E, StationWallSide.S, StationWallSide.W }) {
                var r = StationDocumentReader.Read(json, StationSource.None);
                var w = StationCellEditWorld.Build(r.Index);
                var check = StationCellPlanner.CutCourseReason(w, 2, 2, -5, StationCellShape.Corner(nextCorner));
                Assert.AreEqual(StationCutVerdict.Merge, check.Verdict, $"merging corner {nextCorner} must succeed");
                var patch = StationCellPlanner.PlanCut(w, new[] { key }, StationCellShape.Corner(nextCorner));
                Assert.IsTrue(patch.HasWork);
                json = StationCellEdits.Apply(json, patch, out var err);
                Assert.IsNotNull(json, err);
            }

            var fullRead = StationDocumentReader.Read(json, StationSource.None);
            var mergedCell = fullRead.Index.GetCell(key);
            Assert.AreEqual(15, StationCellRules.WallCutMask(mergedCell.Tags), "4 merged quarters must have WallCutMask == 15");
            Assert.AreEqual(StationCellShape.Full, StationCellRules.ShapeOf(mergedCell.Tags), "4 merged quarters normalize to Full");
            Assert.AreEqual("floor.marble", mergedCell.FinishOf("top"), "merging cuts must preserve existing finish");
            Assert.AreEqual("paid", mergedCell.Zone, "merging cuts must preserve existing zone");

            // 5th overlapping piece is refused with StationBlockRefusal.Occupied!
            var fullWorld = StationCellEditWorld.Build(fullRead.Index);
            var fifth = StationCellPlanner.CutCourseReason(fullWorld, 2, 2, -5, StationCellShape.Corner(StationWallSide.N));
            Assert.AreEqual(StationCutVerdict.Refuse, fifth.Verdict);
            Assert.AreEqual(StationBlockRefusal.Occupied, fifth.Refusal);
            var fifthPatch = StationCellPlanner.PlanCut(fullWorld, new[] { key }, StationCellShape.Corner(StationWallSide.N));
            Assert.IsFalse(fifthPatch.HasWork, "5th overlapping cut must emit no writes");
        }

        [Test]
        public void AutoWallsSkipTrackAndPlatformEdgeWallSnapAndWallColumnAtMatchSpec() {
            // 1. PlannedAutoWalls skips track footprint and platform-edge cells.
            var autoSave = BaseSave(null, new JArray {
                new JObject { ["id"] = "trk-1", ["type"] = "track", ["x"] = 0, ["y"] = 1, ["z"] = -5, ["rot"] = 0, ["w"] = 4, ["cfg"] = new JObject { ["line"] = "1" } },
                new JObject { ["id"] = "psd-1", ["type"] = "platform-edge", ["x"] = 0, ["y"] = 0, ["z"] = -5, ["rot"] = 0, ["w"] = 4, ["cfg"] = new JObject { ["line"] = "1", ["from"] = "trk-1", ["side"] = "right" } },
            });
            var autoWorld = StationCellEditWorld.Build(ReadSave(autoSave).Index);
            var patchFloor = new List<StationCellKey>();
            for (int x = 0; x < 4; x++)
                for (int y = -2; y <= 0; y++)
                    patchFloor.Add(new StationCellKey(x, y, -5));
            var walls = StationCellPlanner.PlannedAutoWalls(autoWorld, patchFloor, 4);
            // y=0 has platform-edge -> MUST NOT raise wall columns at y=0, while y=-2 outer edge DOES!
            Assert.IsFalse(walls.Any(w => w.Y == 0), "PlannedAutoWalls must skip platform-edge cells");
            Assert.IsFalse(walls.Any(w => w.Y == 1), "PlannedAutoWalls must skip track footprint");
            Assert.IsTrue(walls.Any(w => w.Y == -2 && w.Z == -4), "non-PSD outer edge must still raise auto-walls");

            // 2. WallSnap corner / buried / pointer tie-break matrix.
            // 3x3 slab at z=-5 (x=0..2, y=0..2), plus 5x5 slab at z=-10 (x=0..4, y=0..4) for deep buried cell (2,2,-10).
            var snapCells = new JArray();
            for (int x = 0; x <= 2; x++)
                for (int y = 0; y <= 2; y++)
                    snapCells.Add(CellJson(x, y, -5));
            for (int x = 0; x <= 4; x++)
                for (int y = 0; y <= 4; y++)
                    snapCells.Add(CellJson(x, y, -10));
            var snapWorld = StationCellEditWorld.Build(ReadSave(BaseSave(snapCells)).Index);

            // Clean single edge (1,2,-5) open only on N.
            var singleEdge = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(1, 2, -5), 0, 0, false, 0);
            Assert.AreEqual(new StationCellKey(1, 2, -5), singleEdge.Base);
            Assert.AreEqual(StationWallSide.N, singleEdge.Dir);
            CollectionAssert.AreEqual(new[] { StationWallSide.N }, singleEdge.Dirs);

            // Corner (2,2,-5) open on N and E: offers both in Dirs, R wraps, pointer tie-breaks Dir while Dirs stays constant.
            var corner0 = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(2, 2, -5), 2.9, 2.55, true, 0);
            var corner1 = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(2, 2, -5), 2.9, 2.55, true, 1);
            var corner2 = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(2, 2, -5), 2.9, 2.55, true, 2);
            var cornerNorth = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(2, 2, -5), 2.55, 2.9, true, 0);
            Assert.AreEqual(new StationCellKey(2, 2, -5), corner0.Base);
            Assert.AreEqual(StationWallSide.E, corner0.Dir, "pointer leaning E breaks corner tie to E");
            Assert.AreEqual(StationWallSide.N, corner1.Dir, "R cycle=1 steps to N");
            Assert.AreEqual(StationWallSide.E, corner2.Dir, "R cycle=2 wraps back to E");
            Assert.AreEqual(StationWallSide.N, cornerNorth.Dir, "pointer leaning N breaks corner tie to N");
            CollectionAssert.AreEqual(new[] { StationWallSide.N, StationWallSide.E }, corner0.Dirs);
            CollectionAssert.AreEqual(corner0.Dirs, cornerNorth.Dirs, "pointer tie-break must leave Dirs constant");

            // Buried center of 3x3 (1,1,-5) steps to nearest ring cell (dist=1).
            var buried = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(1, 1, -5), 0, 0, false, 0);
            Assert.AreNotEqual(new StationCellKey(1, 1, -5), buried.Base, "shallow buried cell must step to ring edge");
            Assert.AreEqual(1, Math.Abs(buried.Base.X - 1) + Math.Abs(buried.Base.Y - 1));

            // Deep buried center of 5x5 (2,2,-10) stays put with all 4 dirs.
            var deepBuried = StationCellPlanner.WallSnap(snapWorld, new StationCellKey(2, 2, -10), 0, 0, false, 0);
            Assert.AreEqual(new StationCellKey(2, 2, -10), deepBuried.Base);
            Assert.AreEqual(StationWallSide.S, deepBuried.Dir);
            Assert.AreEqual(4, deepBuried.Dirs.Count);

            // 3. WallColumnAt: stacked half-wall across storeys lifts one storey at a time; doorway gap stops column.
            var colCells = new JArray();
            // Continuous half-wall across two storeys: band 0 (z=1..4) and band 5 (z=5..9).
            for (int z = 1; z <= 9; z++) colCells.Add(CellJson(0, 0, z, tags: new[] { "wall", "half-wall:n" }));
            // Wall with doorway gap at z=2: z=1, (gap at 2), z=3, 4.
            colCells.Add(CellJson(3, 0, 1, tags: new[] { "wall" }));
            colCells.Add(CellJson(3, 0, 3, tags: new[] { "wall" }));
            colCells.Add(CellJson(3, 0, 4, tags: new[] { "wall" }));

            var colWorld = StationCellEditWorld.Build(ReadSave(BaseSave(colCells)).Index);
            var lowerBand = StationCellPlanner.WallColumnAt(colWorld, 0, 0, 2);
            CollectionAssert.AreEqual(new[] { 1, 2, 3, 4 }, lowerBand.Select(c => c.Z).ToArray(),
                "stacked half-wall column must stop at storey boundary (band 0: z=1..4)");
            var upperBand = StationCellPlanner.WallColumnAt(colWorld, 0, 0, 6);
            CollectionAssert.AreEqual(new[] { 5, 6, 7, 8, 9 }, upperBand.Select(c => c.Z).ToArray(),
                "upper storey half-wall column must lift band 5 independently (z=5..9)");

            var aboveDoor = StationCellPlanner.WallColumnAt(colWorld, 3, 0, 3);
            CollectionAssert.AreEqual(new[] { 3, 4 }, aboveDoor.Select(c => c.Z).ToArray(),
                "doorway gap at z=2 must stop WallColumnAt from crossing into z=1");
        }

        [Test]
        public void SurfacesFlood142x142DoubleSuspendedCeilingNonWalkableFinishesAndAllStockFinishesOnSixFaces() {
            // 1. StationFinishEdits.FloodRegion caps at MaxPaintCells (30,000), refuses whole on Paint,
            //    and returns all explored cells when overLimit so the preview colors the whole explored surface red.
            const int width = 300;
            const int depth = 100;
            const int total = width * depth;
            var bigSnap = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            for (int y = 0; y < depth; y++)
                for (int x = 0; x < width; x++)
                    bigSnap.Add(x, y, -5, true);
            bigSnap.Index();
            var flood = StationFinishEdits.FloodRegion(bigSnap, new StationCellKey(150, 50, -5), StationFace.Top, out var atCapOver);
            Assert.IsFalse(atCapOver);
            Assert.AreEqual(total, flood.Count, "FloodRegion must flood full 300x100 (30,000 cells) surface");
            bigSnap.Add(width, 0, -5, true);
            bigSnap.Index();
            var overFlood = StationFinishEdits.FloodRegion(bigSnap, new StationCellKey(150, 50, -5), StationFace.Top, out var overLimit);
            Assert.IsTrue(overLimit, "FloodRegion past MaxPaintCells must report overLimit");
            Assert.AreEqual(total + 1, overFlood.Count, "over-limit FloodRegion must return every explored cell for red surface preview");
            var overPaint = StationFinishEdits.Paint(bigSnap, new StationPaintRequest {
                X = 150, Y = 50, Z = -5, Face = StationFace.Top, Finish = "floor.tile", Mode = StationPaintMode.Surface,
            });
            Assert.IsFalse(overPaint.Accepted);
            Assert.AreEqual("over-limit", overPaint.Code);

            // 2. Double suspended ceiling at z=-4 and z=-2 bounds vertical wall flood starting at z=-3 to exactly z=-3 and z=-2.
            var ceilSnap = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            for (int z = -10; z <= -1; z++) ceilSnap.Add(0, 0, z, true, new[] { "wall" });
            ceilSnap.Add(1, 0, -4, true, new[] { "suspended-ceiling" });
            ceilSnap.Add(1, 0, -2, true, new[] { "suspended-ceiling" });
            ceilSnap.Index();
            var wallBand = StationFinishEdits.FloodRegion(ceilSnap, new StationCellKey(0, 0, -3), StationFace.E);
            CollectionAssert.AreEquivalent(new[] { -3, -2 }, wallBand.Select(c => c.Z).ToArray(),
                "double suspended ceilings at z=-4,-2 must bound vertical wall flood to z=-3,-2");

            // 3. floor.track and floor.soil are non-walkable in StationWalkGraphBuilder.
            var walkSave = BaseSave(new JArray {
                CellJson(0, 0, -5, finish: new JObject { ["top"] = "floor.tile" }),
                CellJson(1, 0, -5, finish: new JObject { ["top"] = "floor.track" }),
                CellJson(2, 0, -5, finish: new JObject { ["top"] = "floor.soil" }),
                CellJson(3, 0, -5, finish: new JObject { ["top"] = "floor.concrete" }),
            });
            var walkRead = ReadSave(walkSave);
            var walkDoc = StationSessionProjection.Document(walkRead.Document, walkRead.Index);
            var graph = StationWalkGraphBuilder.Build(walkDoc, new StationWalkGraphOptions { IncludeGround = false });
            Assert.IsTrue(graph.TryNode(0, 0, -5, out _), "floor.tile must be walkable");
            Assert.IsFalse(graph.TryNode(1, 0, -5, out _), "floor.track must be non-walkable");
            Assert.IsFalse(graph.TryNode(2, 0, -5, out _), "floor.soil must be non-walkable");
            Assert.IsTrue(graph.TryNode(3, 0, -5, out _), "floor.concrete must be walkable");

            // 4. All stock finishes paint and mesh cleanly on all 6 faces.
            Assert.AreEqual(25, StockFinishes.Length);
            var singleSnap = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            singleSnap.Add(0, 0, -5, true);
            singleSnap.Index();

            foreach (var finishId in StockFinishes) {
                var faceFinish = new StationFinishSet(finishId, finishId, finishId, finishId, finishId, finishId);
                foreach (var face in StationFaces.All) {
                    var res = StationFinishEdits.Paint(singleSnap, new StationPaintRequest {
                        X = 0, Y = 0, Z = -5, Face = face, Finish = finishId, Mode = StationPaintMode.Single,
                    });
                    Assert.IsTrue(res.Accepted, $"Paint failed for {finishId} on {face}: {res.Code}");
                    if (finishId != StationFinishIds.DefaultMaterial) {
                        Assert.AreEqual(1, res.Writes.Count, $"expected 1 write for {finishId} on {face}");
                        Assert.AreEqual(finishId, res.Writes[0].Finish);
                    }
                }
                var meshInput = new StationCellMeshInput { VirtualGround = false, BuildGround = false, BuildCeilings = false };
                meshInput.Cells.Add(new StationMeshCell { X = 0, Y = 0, Z = -5, Solid = true, Shape = StationCellShape.Full, Finish = faceFinish });
                var meshed = StationCellMesher.Mesh(meshInput);
                Assert.AreEqual(6, meshed.Faces.Count, $"{finishId}: expected all 6 faces meshed");
                Assert.IsTrue(meshed.Faces.All(f => f.FinishId == finishId), $"{finishId}: every face must carry {finishId}");
            }
        }

        [Test]
        public void CellEditWorldApplyLocalDeltaMatchesFreshBuildAcrossCutCeilingAndModuleDeltas() {
            var initSave = BaseSave(new JArray {
                CellJson(0, 0, -5, tags: new[] { "auto-floor" }),
                CellJson(1, 0, -5, tags: new[] { "auto-floor" }),
                CellJson(2, 0, -5, tags: new[] { "opening-ceiling" }),
            });
            var r0 = ReadSave(initSave);
            var incWorld = StationCellEditWorld.Build(r0.Index, new StationCellReservations(r0.Index));

            void AssertWorldsAgree(string step, StationCellEditWorld inc, StationIndex idx) {
                var fresh = StationCellEditWorld.Build(idx, new StationCellReservations(idx));
                for (int x = -1; x <= 6; x++) {
                    for (int y = -1; y <= 2; y++) {
                        for (int z = -6; z <= 1; z++) {
                            var incB = StationCellPlanner.BlockReason(inc, x, y, z);
                            var freshB = StationCellPlanner.BlockReason(fresh, x, y, z);
                            Assert.AreEqual(freshB.Ok, incB.Ok, $"{step} BlockReason.Ok at ({x},{y},{z})");
                            Assert.AreEqual(freshB.Refusal, incB.Refusal, $"{step} BlockReason.Refusal at ({x},{y},{z})");
                            CollectionAssert.AreEqual(freshB.Blockers, incB.Blockers, $"{step} Blockers at ({x},{y},{z})");

                            var incC = StationCellPlanner.CutCourseReason(inc, x, y, z, StationCellShape.Corner(StationWallSide.E));
                            var freshC = StationCellPlanner.CutCourseReason(fresh, x, y, z, StationCellShape.Corner(StationWallSide.E));
                            Assert.AreEqual(freshC.Verdict, incC.Verdict, $"{step} CutCourseReason at ({x},{y},{z})");
                            Assert.AreEqual(freshC.Refusal, incC.Refusal, $"{step} CutRefusal at ({x},{y},{z})");
                        }
                    }
                }
            }

            // Step 1: Cut delta (add half-corner:n at (0,0,-4)).
            var cutPatch = StationCellPlanner.PlanCut(incWorld, new[] { new StationCellKey(0, 0, -4) }, StationCellShape.Corner(StationWallSide.N));
            var r1 = StationLocalEdit.TryApplyCells(r0, cutPatch, "local-delta", out var c1);
            Assert.IsNotNull(r1, c1);
            incWorld = incWorld.ApplyLocalDelta(r1.Index, r1.LocalDelta);
            AssertWorldsAgree("after-cut-delta", incWorld, r1.Index);

            // Step 2: Ceiling delta (add suspended-ceiling at (1,0,-1) + support block at (2,0,-6) clearing opening-ceiling).
            var ceilPatch = StationCellPlanner.PlanSuspendedCeiling(incWorld, new[] { new StationCellKey(1, 0, -1) });
            var supportPatch = StationCellPlanner.PlanAddCells(incWorld, new[] { new StationCellKey(2, 0, -6) });
            foreach (var w in supportPatch.Writes) ceilPatch.Add(w);
            var r2 = StationLocalEdit.TryApplyCells(r1, ceilPatch, "local-delta", out var c2);
            Assert.IsNotNull(r2, c2);
            incWorld = incWorld.ApplyLocalDelta(r2.Index, r2.LocalDelta);
            AssertWorldsAgree("after-ceiling-delta", incWorld, r2.Index);

            // Step 3: Module delta (add bench at (1,0,-5)).
            var benchDraft = new StationEditDraft { Id = "bench-local-1", Type = "bench", X = 1, Y = 0, Z = -5, Rotation = 0 };
            benchDraft.Set("variant", "steel-1");
            var r3 = StationLocalEdit.TryApplyModule(r2, StationModuleEditMode.Add, benchDraft, null, "local-delta", out var c3);
            Assert.IsNotNull(r3, c3);
            incWorld = incWorld.ApplyLocalDelta(r3.Index, r3.LocalDelta);
            AssertWorldsAgree("after-module-delta", incWorld, r3.Index);
        }

        [Test]
        public void FacilityBoothBenchSpotsUnionCornerClashRefusalAndInteriorUnwalkability() {
            // 1. BoothBenchSpots across all 4 rotations 0..3 on 4x4 rect (1,1)-(4,4).
            var rect = new StationFacilityRect(1, 1, 4, 4, 0);
            var expected = new[] {
                new[] { (2, 3, 2), (3, 3, 2) }, // front 0
                new[] { (1, 2, 3), (1, 3, 3) }, // front 1
                new[] { (2, 1, 0), (3, 1, 0) }, // front 2
                new[] { (3, 2, 1), (3, 3, 1) }, // front 3
            };
            for (int front = 0; front < 4; front++) {
                var spots = StationFacilityPlanner.BoothBenchSpots(rect, front)
                    .OrderBy(s => s.X).ThenBy(s => s.Y)
                    .Select(s => (s.X, s.Y, s.Rotation))
                    .ToArray();
                CollectionAssert.AreEqual(expected[front], spots, $"BoothBenchSpots mismatch for front={front}");
            }

            // 2. Union corner-clash refusal:
            //    Existing ticket booth at (0,0)-(2,2) and existing info booth at (4,4)-(6,6).
            //    Dragging a new ticket booth at (2,2)-(5,5) overlaps the ticket booth -> union becomes (0,0)-(5,5)
            //    which now catches the info booth at (4,4)-(6,6) -> MUST refuse with Reason == "clash" & BlockedBy == info booth!
            var floor = new JArray();
            for (int x = 0; x <= 8; x++)
                for (int y = 0; y <= 8; y++)
                    floor.Add(CellJson(x, y, -5));
            var mods = new JArray {
                new JObject { ["id"] = "booth-ticket-1", ["type"] = "booth", ["x"] = 0, ["y"] = 0, ["z"] = -5, ["w"] = 3, ["h"] = 3, ["rot"] = 0, ["cfg"] = new JObject { ["kind"] = "ticket" } },
                new JObject { ["id"] = "booth-info-1", ["type"] = "booth", ["x"] = 4, ["y"] = 4, ["z"] = -5, ["w"] = 3, ["h"] = 3, ["rot"] = 0, ["cfg"] = new JObject { ["kind"] = "info" } },
            };
            var clashRead = ReadSave(BaseSave(floor, mods));
            var clashPlan = StationFacilityPlanner.Plan(clashRead.Index, "ticket", new StationFacilityRect(2, 2, 5, 5, -5), 0);
            Assert.IsFalse(clashPlan.Ok, "union corner clash with different-kind booth must be refused");
            Assert.AreEqual("clash", clashPlan.Reason);
            Assert.IsNotNull(clashPlan.BlockedBy);
            Assert.AreEqual("booth-info-1", clashPlan.BlockedBy.Id);

            // 3. Booth interior & footprint unwalkability in StationWalkGraphBuilder.
            var simDoc = StationSessionProjection.Document(clashRead.Document, clashRead.Index);
            var walkGraph = StationWalkGraphBuilder.Build(simDoc, new StationWalkGraphOptions { IncludeGround = false });
            for (int x = 0; x <= 2; x++) {
                for (int y = 0; y <= 2; y++) {
                    Assert.IsFalse(walkGraph.TryNode(x, y, -5, out _),
                        $"booth footprint cell ({x},{y},-5) must be unwalkable in StationWalkGraph");
                }
            }
            Assert.IsTrue(walkGraph.TryNode(3, 0, -5, out _), "floor immediately outside booth must stay walkable");
        }

        [Test]
        public void GroundPlaneExtensionMatchesWebAcrossModulesTracksPaintedGroundAndLocalDeltas() {
            static bool HasGroundTopFace(IEnumerable<StationCellMeshGroup> groups, int x, int y) {
                var target = new StationCellKey(x, y, StationPaintSnapshot.GroundZ);
                foreach (var g in groups) {
                    if (g.Role != StationSurfaceRole.Ground || g.LocalFaces == null) continue;
                    for (int i = 0; i < g.LocalFaces.Length; i++) {
                        var f = g.LocalFaces[i];
                        if (f.CellKey.Equals(target) && f.Face == StationFace.Top) return true;
                    }
                }
                return false;
            }

            // 1. Extended grade + rotated underground tracks extend ground window +16 m beyond track tips,
            // matching Web `sim/ground.ts:groundWindow(cells, modules, 16)`.
            var baseCells = new JArray();
            for (int x = 0; x <= 5; x++)
                for (int y = 0; y <= 4; y++)
                    baseCells.Add(CellJson(x, y, 0));
            var trackMods = new JArray {
                new JObject { ["id"] = "trk-east", ["type"] = "track", ["x"] = 6, ["y"] = 1, ["z"] = 0, ["rot"] = 0, ["w"] = 40, ["d"] = 4, ["cfg"] = new JObject { ["line"] = "1", ["bridge"] = true } },
                new JObject { ["id"] = "trk-north", ["type"] = "track", ["x"] = 0, ["y"] = 5, ["z"] = -5, ["rot"] = 1, ["w"] = 20, ["d"] = 4, ["cfg"] = new JObject { ["line"] = "1", ["tunnel"] = true } },
            };
            var lines = new JArray {
                new JObject { ["id"] = "1", ["name"] = "1号线", ["colour"] = "#f3d03e", ["stock"] = "A", ["cars"] = 6 },
            };
            var trackRead = ReadSave(BaseSave(baseCells, trackMods, lines));

            // Content: cells [0,5]x[0,4], trk-east [6,45]x[1,4], trk-north [-3,0]x[5,24] -> [-3,45]x[0,24].
            // Padded +/-16: [-19, 61] x [-16, 40].
            trackRead.Index.GetPaddedGroundWindow(16, out int ix0, out int iy0, out int ix1, out int iy1);
            StationIndex.ComputePaddedGroundWindow(trackRead.Document, 16, out int dx0, out int dy0, out int dx1, out int dy1);
            Assert.AreEqual((-19, 61, -16, 40), (ix0, ix1, iy0, iy1), "StationIndex O(1) padded ground window");
            Assert.AreEqual((ix0, ix1, iy0, iy1), (dx0, dx1, dy0, dy1), "Document scan matches StationIndex");

            var input = StationCellRenderer.BuildInput(trackRead.Document, null, null, null);
            Assert.IsTrue(input.HasGroundWindow, "BuildInput must populate explicit padded ground window");
            Assert.AreEqual((-19, 61, -16, 40), (input.GroundX0, input.GroundX1, input.GroundY0, input.GroundY1));

            var meshed = StationCellMesher.Mesh(input);
            Assert.IsTrue(HasGroundTopFace(meshed.Groups, 61, 2), "ground slab reaches +16 m past extended track tip");
            Assert.IsFalse(HasGroundTopFace(meshed.Groups, 62, 2), "ground slab stops at +16 m past extended track tip");
            Assert.IsTrue(HasGroundTopFace(meshed.Groups, 40, 0), "ground slab flanks extended grade track south edge");
            Assert.IsTrue(HasGroundTopFace(meshed.Groups, 40, 5), "ground slab flanks extended grade track north edge");
            Assert.IsFalse(HasGroundTopFace(meshed.Groups, 40, 2), "extended grade track cuts trench through ground slab");
            Assert.IsTrue(HasGroundTopFace(meshed.Groups, -19, 40), "ground slab reaches +16 m past rotated underground track");
            Assert.IsFalse(HasGroundTopFace(meshed.Groups, -19, 41), "ground slab stops at +16 m past rotated underground track");

            var snapDoc = StationPaintSnapshot.FromDocument(trackRead.Document, input.GroundHoles);
            var snapIdx = StationPaintSnapshot.FromIndex(trackRead.Index, input.GroundHoles);
            Assert.AreEqual((-19, 61, -16, 40), (snapDoc.GroundX0, snapDoc.GroundX1, snapDoc.GroundY0, snapDoc.GroundY1));
            Assert.AreEqual((-19, 61, -16, 40), (snapIdx.GroundX0, snapIdx.GroundX1, snapIdx.GroundY0, snapIdx.GroundY1));
            Assert.IsTrue(snapIdx.IsGroundSurface(new StationCellKey(61, 2, 0)));
            Assert.IsFalse(snapIdx.IsGroundSurface(new StationCellKey(62, 2, 0)));

            var simDoc = StationSessionProjection.Document(trackRead.Document, trackRead.Index);
            var walkFull = StationWalkGraphBuilder.Build(simDoc, new StationWalkGraphOptions { IncludeGround = true });
            var walkWs = StationWalkGraphBuilder.BuildWorkspace(simDoc, new StationWalkGraphOptions { IncludeGround = true });
            Assert.AreEqual(walkFull.NodeCount, walkWs.Graph.NodeCount, "WalkGraphWorkspace matches WalkGraphBuilder node count");
            Assert.IsTrue(walkFull.TryNode(61, 2, 0, out _), "walk graph extends +16 m past extended track");
            Assert.IsFalse(walkFull.TryNode(62, 2, 0, out _), "walk graph stops at +16 m past extended track");
            Assert.IsTrue(walkWs.Graph.TryNode(-19, 40, 0, out _), "workspace walk graph extends past rotated track");
            Assert.IsFalse(walkWs.Graph.TryNode(-19, 41, 0, out _), "workspace walk graph stops past rotated track");

            // 2. Painted-ground cells union into the window WITHOUT adding +16 m margin.
            var paintedCells = new JArray(baseCells) {
                CellJson(80, 0, 0, tags: new[] { "painted-ground" }, finish: new JObject { ["top"] = "floor.granite" }),
            };
            var paintedRead = ReadSave(BaseSave(paintedCells, trackMods, lines));
            paintedRead.Index.GetPaddedGroundWindow(16, out int px0, out int py0, out int px1, out int py1);
            Assert.AreEqual((-19, 80, -16, 40), (px0, px1, py0, py1), "painted-ground cell must not receive +16 m margin");

            var paintedInput = StationCellRenderer.BuildInput(paintedRead.Document, null, null, null);
            Assert.AreEqual((-19, 80, -16, 40), (paintedInput.GroundX0, paintedInput.GroundX1, paintedInput.GroundY0, paintedInput.GroundY1));
            var paintedMeshed = StationCellMesher.Mesh(paintedInput);
            Assert.IsTrue(HasGroundTopFace(paintedMeshed.Groups, 80, 0), "painted-ground cell emits in Ground pass");
            Assert.IsFalse(HasGroundTopFace(paintedMeshed.Groups, 81, 0), "painted-ground must not grow street past x=80");

            // Standalone fallback (HasGroundWindow = false) also keeps painted-ground unpadded.
            var fallbackInput = new StationCellMeshInput {
                VirtualGround = true,
                GroundZ = 0,
                GroundMargin = 16,
                BuildGround = true,
                Cells = new List<StationMeshCell> {
                    new StationMeshCell { X = 0, Y = 0, Z = 0, Solid = true, Shape = StationCellShape.Full },
                    new StationMeshCell { X = 40, Y = 0, Z = 0, Solid = true, Shape = StationCellShape.Full, Flags = StationMeshCellFlags.PaintedGround },
                },
            };
            var fallbackMesh = StationCellMesher.Mesh(fallbackInput);
            Assert.IsTrue(HasGroundTopFace(fallbackMesh.Groups, 40, 0));
            Assert.IsFalse(HasGroundTopFace(fallbackMesh.Groups, 41, 0), "mesher fallback must not pad painted-ground");
            var fallbackWs = StationCellMeshWorkspace.Create(fallbackInput);
            fallbackWs.GetGroundWindow(out bool fbHas, out int fbx0, out int fbx1, out int fby0, out int fby1);
            Assert.IsTrue(fbHas);
            Assert.AreEqual((-16, 40, -16, 16), (fbx0, fbx1, fby0, fby1), "workspace fallback must not pad painted-ground");

            var paintedSimDoc = StationSessionProjection.Document(paintedRead.Document, paintedRead.Index);
            var paintedWalkFull = StationWalkGraphBuilder.Build(paintedSimDoc, new StationWalkGraphOptions { IncludeGround = true });
            var paintedWalkWs = StationWalkGraphBuilder.BuildWorkspace(paintedSimDoc, new StationWalkGraphOptions { IncludeGround = true });
            Assert.AreEqual(paintedWalkFull.NodeCount, paintedWalkWs.Graph.NodeCount);
            Assert.IsTrue(paintedWalkFull.TryNode(80, 0, 0, out _));
            Assert.IsFalse(paintedWalkFull.TryNode(81, 0, 0, out _), "walk graph must not pad painted-ground");

            // 3. Retained incremental deltas: adding/removing an extended track expands/shrinks both cell mesh
            // workspace and walk graph workspace, supports rollback, and classifies perimeter decor as Structural.
            var smallCells = new JArray();
            for (int x = 0; x <= 4; x++)
                for (int y = 0; y <= 4; y++)
                    smallCells.Add(CellJson(x, y, 0));
            var r0 = ReadSave(BaseSave(smallCells, new JArray(), lines));
            var wsInput = StationCellRenderer.BuildInput(r0.Document, null, null, null);
            var meshWs = StationCellMeshWorkspace.Create(wsInput, StationRampOpenings.PrepareOpenings(r0.Index));
            var initChunks = meshWs.MeshAll();
            meshWs.GetGroundWindow(out _, out int gx0, out int gx1, out int gy0, out int gy1);
            Assert.AreEqual((-16, 20, -16, 20), (gx0, gx1, gy0, gy1));

            var simWs0 = StationWalkGraphBuilder.BuildWorkspace(
                StationSessionProjection.Document(r0.Document, r0.Index),
                new StationWalkGraphOptions { IncludeGround = true });

            var addTrackDraft = new StationEditDraft { Id = "trk-ext", Type = "track", X = 5, Y = 1, Z = 0, Rotation = 0, Width = 32, Depth = 4 };
            addTrackDraft.Set("line", "1");
            var r1 = StationLocalEdit.TryApplyModule(r0, StationModuleEditMode.Add, addTrackDraft, null, "ext-track", out var err1);
            Assert.IsNotNull(r1, err1);

            // Rollback check before committing the real delta.
            var stagedRollback = meshWs.StageDocumentDelta(r1.Document, r1.Index, r1.LocalDelta, r0.Index);
            meshWs.GetGroundWindow(out _, out int rx0, out int rx1, out int ry0, out int ry1);
            Assert.AreEqual((-16, 52, -16, 20), (rx0, rx1, ry0, ry1));
            stagedRollback.Rollback();
            meshWs.GetGroundWindow(out _, out int afterRbX0, out int afterRbX1, out int afterRbY0, out int afterRbY1);
            Assert.AreEqual((-16, 20, -16, 20), (afterRbX0, afterRbX1, afterRbY0, afterRbY1), "rollback must restore previous ground window");

            var stagedAdd = meshWs.StageDocumentDelta(r1.Document, r1.Index, r1.LocalDelta, r0.Index);
            foreach (var kv in stagedAdd.GroupsByChunk) initChunks[kv.Key] = kv.Value;
            stagedAdd.Commit();
            Assert.AreEqual((-16, 52, -16, 20), (stagedAdd.GroundX0, stagedAdd.GroundX1, stagedAdd.GroundY0, stagedAdd.GroundY1));
            var allAfterAdd = initChunks.Values.SelectMany(list => list).ToList();
            Assert.IsTrue(HasGroundTopFace(allAfterAdd, 52, 2), "incremental delta meshes expanded ground chunks");
            Assert.IsFalse(HasGroundTopFace(allAfterAdd, 53, 2));
            Assert.IsFalse(HasGroundTopFace(allAfterAdd, 30, 2), "incremental delta cuts grade track ground hole");
            Assert.IsTrue(HasGroundTopFace(allAfterAdd, 30, 0), "incremental delta keeps ground beside grade track");

            var simDeltaAdd = StationSessionProjection.Delta(r1.LocalDelta, r1.Document, r0.Index, r1.Index);
            var simAddRes = StationWalkGraphBuilder.StageCellDelta(
                simWs0, StationSessionProjection.Document(r1.Document, r1.Index), simDeltaAdd);
            var simRefAdd = StationWalkGraphBuilder.Build(
                StationSessionProjection.Document(r1.Document, r1.Index),
                new StationWalkGraphOptions { IncludeGround = true });
            Assert.AreEqual(simRefAdd.NodeCount, simAddRes.Graph.NodeCount, "incremental walk graph expansion matches full build");
            Assert.IsTrue(simAddRes.Graph.TryNode(52, 2, 0, out _));
            Assert.IsFalse(simAddRes.Graph.TryNode(53, 2, 0, out _));

            // Distant sim-inert decor module grows groundWindow -> must classify as Structural;
            // decor inside the extended track's groundWindow stays Cosmetic.
            var innerBin = new StationEditDraft { Id = "bin-in", Type = "bin", X = 30, Y = 2, Z = 0, Rotation = 0 };
            var rInner = StationLocalEdit.TryApplyModule(r1, StationModuleEditMode.Add, innerBin, null, "inner-bin", out var errIn);
            Assert.IsNotNull(rInner, errIn);
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.ClassifyLocal(r1, rInner));
            Assert.AreEqual(StationDocumentEditKind.Cosmetic, StationEditClassifier.Classify(r1.Document, rInner.Document));

            var farBin = new StationEditDraft { Id = "bin-far", Type = "bin", X = 40, Y = 2, Z = 0, Rotation = 0 };
            var rFar = StationLocalEdit.TryApplyModule(r0, StationModuleEditMode.Add, farBin, null, "far-bin", out var errFar);
            Assert.IsNotNull(rFar, errFar);
            Assert.AreEqual(StationDocumentEditKind.Structural, StationEditClassifier.ClassifyLocal(r0, rFar));
            Assert.AreEqual(StationDocumentEditKind.Structural, StationEditClassifier.Classify(r0.Document, rFar.Document));

            // Remove extended track -> shrinks ground mesh and walk graph back cleanly.
            var r2 = StationLocalEdit.TryApplyModule(r1, StationModuleEditMode.Remove, null, "trk-ext", "rm-track", out var err2);
            Assert.IsNotNull(r2, err2);
            var stagedRm = meshWs.StageDocumentDelta(r2.Document, r2.Index, r2.LocalDelta, r1.Index);
            foreach (var kv in stagedRm.GroupsByChunk) initChunks[kv.Key] = kv.Value;
            stagedRm.Commit();
            Assert.AreEqual((-16, 20, -16, 20), (stagedRm.GroundX0, stagedRm.GroundX1, stagedRm.GroundY0, stagedRm.GroundY1));
            var allAfterRm = initChunks.Values.SelectMany(list => list).ToList();
            Assert.IsTrue(HasGroundTopFace(allAfterRm, 20, 2));
            Assert.IsFalse(HasGroundTopFace(allAfterRm, 21, 2), "shrunk ground chunks past x=20 must retire");

            var simDeltaRm = StationSessionProjection.Delta(r2.LocalDelta, r2.Document, r1.Index, r2.Index);
            var simRmRes = StationWalkGraphBuilder.StageCellDelta(
                simAddRes.Workspace, StationSessionProjection.Document(r2.Document, r2.Index), simDeltaRm);
            var simRefRm = StationWalkGraphBuilder.Build(
                StationSessionProjection.Document(r2.Document, r2.Index),
                new StationWalkGraphOptions { IncludeGround = true });
            Assert.AreEqual(simRefRm.NodeCount, simRmRes.Graph.NodeCount, "incremental walk graph shrink matches full build");
            Assert.IsFalse(simRmRes.Graph.TryNode(21, 2, 0, out _));

            // 4. Bundled shipped demos match Web `groundWindow(cells, modules, 16)` in BuildInput and PaintSnapshot.
            var demoCases = new[] {
                ("zoo.metro.json", -14, 148, -31, 55),
                ("tanwei.metro.json", -98, 98, -70, 100),
                ("tianhe.metro.json", -97, 267, -207, 126),
            };
            foreach (var (file, ex0, ex1, ey0, ey1) in demoCases) {
                string path = Path.Combine(Application.dataPath, "StationDesigner/Demos", file);
                if (!File.Exists(path)) continue;
                var demo = StationDocumentReader.ReadFile(path);
                var demoInput = StationCellRenderer.BuildInput(demo.Document, null, null, null);
                Assert.IsTrue(demoInput.HasGroundWindow, file + ": HasGroundWindow");
                Assert.AreEqual((ex0, ex1, ey0, ey1), (demoInput.GroundX0, demoInput.GroundX1, demoInput.GroundY0, demoInput.GroundY1),
                    file + ": BuildInput ground window must match Web");
                var demoSnap = StationPaintSnapshot.FromIndex(demo.Index, demoInput.GroundHoles);
                Assert.AreEqual((ex0, ex1, ey0, ey1), (demoSnap.GroundX0, demoSnap.GroundX1, demoSnap.GroundY0, demoSnap.GroundY1),
                    file + ": PaintSnapshot ground window must match Web");
            }
        }

        [Test]
        public void WholeWallFloodAndNormalizationPreserveFacesExposedByStairSlopeCut() {
            var stairModule = new JObject {
                ["id"] = "s-wall",
                ["type"] = "stair",
                ["x"] = 0, ["y"] = 1, ["z"] = -6,
                ["w"] = 1, ["d"] = 1, ["rot"] = 0,
                ["from"] = new JObject { ["x"] = 0, ["y"] = 1, ["z"] = -6 },
                ["to"] = new JObject { ["x"] = 7, ["y"] = 1, ["z"] = -1 },
                ["cfg"] = new JObject { ["width"] = 0.79 },
            };
            var cells = new JArray();
            var saveJson = BaseSave(cells, new JArray { stairModule });
            var read = ReadSave(saveJson);
            var slopeCuts = StationRampOpenings.RampSlopeCuts(read.Document.Modules);
            var slopePatches = StationRampOpenings.SlopePatchesFromCuts(slopeCuts);
            Assert.IsNotNull(slopePatches, "fixture stair must produce slope cuts");

            var exposedWall = new List<StationCellKey>();
            var coveredWall = new List<StationCellKey>();
            var wallCells = new JArray();
            for (int x = 0; x <= 7; x++) {
                for (int z = -6; z <= -1; z++) {
                    wallCells.Add(CellJson(x, 0, z, finish: new JObject { ["n"] = "wall.enamel#7a2614" }));
                    var cutKey = new StationCellKey(x, 1, z);
                    if (slopePatches.TryGetValue(cutKey, out var patches)) {
                        wallCells.Add(CellJson(x, 1, z));
                        if (StationCellRules.SlopePatchesExposeFace(patches, StationFace.N))
                            exposedWall.Add(new StationCellKey(x, 0, z));
                        else
                            coveredWall.Add(new StationCellKey(x, 0, z));
                    } else if (x == 7 && z == -6) {
                        wallCells.Add(CellJson(x, 1, z));
                        coveredWall.Add(new StationCellKey(x, 0, z));
                    }
                }
            }
            Assert.IsNotEmpty(exposedWall, "fixture stair must expose at least one solid wall face");
            Assert.IsNotEmpty(coveredWall, "fixture must include at least one fully covered wall face");

            // Save/load normalization must keep finishes on wall faces exposed by slope cuts and strip fully covered ones.
            StationCellRules.SlopePatchesResolver = StationRampOpenings.BuildSlopePatches;
            var candidate = StationSaveCandidate.InspectV1(BaseSave(wallCells, new JArray { stairModule }));
            var normalizedCells = (JArray)JObject.Parse(candidate.InspectJson())["cells"];
            var byCoord = normalizedCells.OfType<JObject>().ToDictionary(c => new StationCellKey((int)c["x"], (int)c["y"], (int)c["z"]));
            foreach (var wk in exposedWall) {
                Assert.AreEqual("wall.enamel#7a2614", (string)byCoord[wk]["finish"]?["n"],
                    $"normalization must preserve slope-exposed wall face at {wk}");
            }
            foreach (var wk in coveredWall) {
                Assert.IsNull(byCoord[wk]["finish"],
                    $"normalization must still strip a face fully covered by a neighbour at {wk}");
            }

            // Paint snapshot flood must reach every slope-exposed wall cell behind the stair.
            var snap = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            foreach (var c in byCoord.Values) {
                snap.Add((int)c["x"], (int)c["y"], (int)c["z"], true);
            }
            snap.Index();
            snap.SetSlopePatches(slopePatches);
            var region = StationFinishEdits.FloodRegion(snap, new StationCellKey(0, 0, -1), StationFace.N);
            foreach (var wk in exposedWall) {
                CollectionAssert.Contains(region, wk, $"FloodRegion must include slope-exposed wall face at {wk}");
                Assert.IsTrue(StationFinishEdits.FacePresent(snap, wk, StationFace.N),
                    $"FacePresent must allow single paint on slope-exposed wall face at {wk}");
            }
            foreach (var wk in coveredWall) {
                CollectionAssert.DoesNotContain(region, wk,
                    $"FloodRegion must stop at a fully covered neighbour at {wk}");
            }
        }

        [Test]
        public void WholeWallFloodStopsAtFloorLevelAndExcludesStairCutsAndModules() {
            // B4 at levelBase=4 covers [-21..-17]; B3 starts at -16 and B5 ends at -22.
            var bandSnap = new StationPaintSnapshot { LevelBase = 4, StoreyHeight = 5 };
            for (int z = -23; z <= -14; z++) bandSnap.Add(0, 0, z, true);
            bandSnap.Index();
            var bandRegion = StationFinishEdits.FloodRegion(bandSnap, new StationCellKey(0, 0, -19), StationFace.N);
            CollectionAssert.AreEquivalent(new[] { -21, -20, -19, -18, -17 }, bandRegion.Select(c => c.Z).ToArray(),
                "vertical FloodRegion must stop at floor level boundaries");

            // Horizontal Top flood must skip stair-owned slope-cut cells.
            var stairSnap = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            stairSnap.Add(0, 0, -5, true);
            stairSnap.Add(1, 0, -5, true);
            stairSnap.Add(2, 0, -5, true);
            stairSnap.Index();
            stairSnap.SetStairCutCells(new HashSet<StationCellKey> { new StationCellKey(1, 0, -5) });
            var floorRegion = StationFinishEdits.FloodRegion(stairSnap, new StationCellKey(0, 0, -5), StationFace.Top);
            CollectionAssert.Contains(floorRegion, new StationCellKey(0, 0, -5));
            CollectionAssert.DoesNotContain(floorRegion, new StationCellKey(1, 0, -5),
                "Top flood must exclude stair cut cells");
            CollectionAssert.DoesNotContain(floorRegion, new StationCellKey(2, 0, -5),
                "Top flood must not cross through excluded stair cut cells");

            // TryResolveFace must refuse a module hit (stair or object sitting on top of a face).
            var stairSave = BaseSave(new JArray { CellJson(0, 0, -5) }, new JArray {
                new JObject {
                    ["id"] = "s-hit",
                    ["type"] = "stair",
                    ["x"] = 0, ["y"] = 0, ["z"] = -5,
                    ["w"] = 1, ["d"] = 1, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 0, ["y"] = 0, ["z"] = -5 },
                    ["to"] = new JObject { ["x"] = 7, ["y"] = 0, ["z"] = 0 },
                    ["cfg"] = new JObject { ["width"] = 0.79 },
                },
            });
            var stairMod = ReadSave(stairSave).Document.Modules[0];
            var modHit = new StationSceneHit {
                Cell = new StationPlacementHit(0, 0, -5, 0, 0, -4, true, new StationPoint(0.5, 0.5, -4), -4),
                CellKey = new StationCellKey(0, 0, -5),
                CellFace = StationFace.Top,
                CellDistance = 10f,
                Module = stairMod,
                ModuleDistance = 5f,
            };
            Assert.IsTrue(modHit.ModuleWins);
            Assert.IsFalse(StationPaintTool.TryResolveFace(modHit, out _, out _),
                "TryResolveFace must not fall back to flooding the cell under a module");
        }

        [Test]
        public void WholeWallFloodFollowsCoplanar45DegreeTriPlanWalls() {
            var snapE = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            for (int i = 0; i < 4; i++)
                for (int z = -5; z <= 0; z++)
                    snapE.Add(i, -i, z, true, new[] { "tri-plan:e" });
            snapE.Add(-1, 0, -2, true); // flat neighbour sharing slot 'w'
            snapE.Index();

            var regionE = StationFinishEdits.FloodRegion(snapE, new StationCellKey(1, -1, -3), StationFace.W);
            Assert.AreEqual(20, regionE.Count, "tri-plan:e flood must cover 4 diagonal columns x 5 courses in B1 [-5..-1]");
            CollectionAssert.DoesNotContain(regionE, new StationCellKey(0, 0, 0), "45° flood must stop at floor boundary z=0");
            CollectionAssert.DoesNotContain(regionE, new StationCellKey(-1, 0, -2), "flat wall must not join tri-plan:e flood");

            var snapN = new StationPaintSnapshot { LevelBase = 0, StoreyHeight = 5 };
            for (int i = 0; i < 3; i++)
                for (int z = -4; z <= -2; z++)
                    snapN.Add(i, i, z, true, new[] { "tri-plan:n" });
            snapN.Add(1, 0, -3, true, new[] { "tri-plan:w" }); // perpendicular slope sharing slot 'e'
            snapN.Index();

            var regionN = StationFinishEdits.FloodRegion(snapN, new StationCellKey(0, 0, -3), StationFace.E);
            Assert.AreEqual(9, regionN.Count, "tri-plan:n flood must cover 3 diagonal columns x 3 courses");
            CollectionAssert.DoesNotContain(regionN, new StationCellKey(1, 0, -3), "perpendicular tri-plan:w must not join tri-plan:n flood");
        }

        [Test]
        public void WholeSurfaceFloodStopsAtTriPlanAndHalfWallPartitions() {
            // 1. Virtual-ground ceiling at z=0 enclosed by straight walls and a
            //    45-degree tri-plan:s / tri-plan:n diagonal wall at z=-1.
            var diag = new StationPaintSnapshot { VirtualGround = true, LevelBase = 0, StoreyHeight = 5 };
            for (int y = 0; y <= 5; y++) diag.Add(0, y, -1, true, new[] { "wall" });
            for (int x = 1; x <= 5; x++) diag.Add(x, 5, -1, true, new[] { "wall" });
            diag.Add(1, 0, -1, true, new[] { "wall" });
            diag.Add(5, 4, -1, true, new[] { "wall" });
            for (int y = 0; y <= 3; y++) {
                diag.Add(y + 1, y, -1, true, new[] { "wall", "tri-plan:s" });
                diag.Add(y + 2, y, -1, true, new[] { "wall", "tri-plan:n" });
            }
            diag.Index().BuildGroundWindow(4);

            var diagRegion = StationFinishEdits.FloodRegion(diag, new StationCellKey(1, 3, 0), StationFace.Bottom);
            CollectionAssert.Contains(diagRegion, new StationCellKey(2, 1, 0),
                "ceiling cell above tri-plan:s keeps its exposed NW side in the room flood");
            CollectionAssert.DoesNotContain(diagRegion, new StationCellKey(3, 1, 0),
                "ceiling flood must not cross sealed tri-plan:s / tri-plan:n edge");
            CollectionAssert.DoesNotContain(diagRegion, new StationCellKey(5, 0, 0),
                "ceiling flood must stay confined on the room side of the diagonal wall");

            // 2. Ceiling at z=-5 split by a half-wall:e along x=2 at z=-6.
            var hw = new StationPaintSnapshot { VirtualGround = false, LevelBase = 0, StoreyHeight = 5 };
            for (int x = 0; x <= 4; x++)
                for (int y = 0; y <= 2; y++)
                    hw.Add(x, y, -5, true);
            for (int y = 0; y <= 2; y++)
                hw.Add(2, y, -6, true, new[] { "wall", "half-wall:e" });
            hw.Index();

            var hwRegion = StationFinishEdits.FloodRegion(hw, new StationCellKey(0, 1, -5), StationFace.Bottom);
            CollectionAssert.Contains(hwRegion, new StationCellKey(2, 1, -5),
                "west-exposed half of ceiling over half-wall:e joins west room");
            CollectionAssert.DoesNotContain(hwRegion, new StationCellKey(3, 1, -5),
                "ceiling flood must not cross sealed east edge of half-wall:e");

            // 3. Floor at z=-5 split by a 45-degree tri-plan:s + tri-plan:n wall standing at z=-4.
            var floor = new StationPaintSnapshot { VirtualGround = false, LevelBase = 0, StoreyHeight = 5 };
            for (int x = 0; x <= 4; x++)
                for (int y = 0; y <= 3; y++)
                    floor.Add(x, y, -5, true);
            for (int y = 0; y <= 3; y++) {
                floor.Add(y, y, -4, true, new[] { "wall", "tri-plan:s" });
                floor.Add(y + 1, y, -4, true, new[] { "wall", "tri-plan:n" });
            }
            floor.Index();

            var floorRegion = StationFinishEdits.FloodRegion(floor, new StationCellKey(0, 2, -5), StationFace.Top);
            CollectionAssert.Contains(floorRegion, new StationCellKey(1, 1, -5),
                "floor cell under tri-plan:s keeps its exposed NW side in the room flood");
            CollectionAssert.DoesNotContain(floorRegion, new StationCellKey(2, 1, -5),
                "floor flood must not cross sealed tri-plan:s / tri-plan:n edge");

            // 4. Vertical wall (y=0, x=0..4, z=-4..-1, facing s) split by a perpendicular
            //    half-wall:w standing in front of it at (2, -1, -4..-1).
            var vw = new StationPaintSnapshot { VirtualGround = false, LevelBase = 0, StoreyHeight = 5 };
            for (int x = 0; x <= 4; x++)
                for (int z = -4; z <= -1; z++)
                    vw.Add(x, 0, z, true, new[] { "wall" });
            for (int z = -4; z <= -1; z++)
                vw.Add(2, -1, z, true, new[] { "wall", "half-wall:w" });
            vw.Index();

            var vwRight = StationFinishEdits.FloodRegion(vw, new StationCellKey(3, 0, -2), StationFace.S);
            foreach (var x in new[] { 2, 3, 4 })
                CollectionAssert.Contains(vwRight, new StationCellKey(x, 0, -2),
                    $"east room wall flood must reach exposed column x={x}");
            foreach (var x in new[] { 0, 1 })
                CollectionAssert.DoesNotContain(vwRight, new StationCellKey(x, 0, -2),
                    $"east room wall flood must not travel through perpendicular half-wall to x={x}");

            var vwLeft = StationFinishEdits.FloodRegion(vw, new StationCellKey(0, 0, -2), StationFace.S);
            foreach (var x in new[] { 0, 1 })
                CollectionAssert.Contains(vwLeft, new StationCellKey(x, 0, -2),
                    $"west wall flood must reach column x={x}");
            foreach (var x in new[] { 2, 3, 4 })
                CollectionAssert.DoesNotContain(vwLeft, new StationCellKey(x, 0, -2),
                    $"west wall flood must not travel through perpendicular half-wall to x={x}");

            var progRight = new HashSet<StationCellKey> { new StationCellKey(3, 0, -2) };
            StationFinishEdits.FloodRegionProgressive(
                vw, new StationCellKey(3, 0, -2), StationFace.S,
                batch => { foreach (var c in batch) progRight.Add(c); },
                () => false, out var progOver, out var progExposed);
            Assert.IsFalse(progOver);
            Assert.IsTrue(progExposed);
            CollectionAssert.AreEquivalent(vwRight, progRight,
                "progressive vertical wall flood must match FloodRegion exactly");

            // 5. Thin-wall inner face (half-wall:n, facing s) split by a perpendicular
            //    thin wall merged into a 3-quarter compound cut (NW|NE|SW filled) at x=2.
            var tw = new StationPaintSnapshot { VirtualGround = false, LevelBase = 0, StoreyHeight = 5 };
            for (int x = 0; x <= 4; x++)
                for (int z = -4; z <= -1; z++)
                    tw.Add(x, 0, z, true, x == 2 ? new[] { "wall", "half-wall:n", "half-wall:w" } : new[] { "wall", "half-wall:n" });
            tw.Index();

            var twRight = StationFinishEdits.FloodRegion(tw, new StationCellKey(3, 0, -2), StationFace.S);
            foreach (var x in new[] { 2, 3, 4 })
                CollectionAssert.Contains(twRight, new StationCellKey(x, 0, -2),
                    $"thin-wall inner face east flood must reach x={x}");
            foreach (var x in new[] { 0, 1 })
                CollectionAssert.DoesNotContain(twRight, new StationCellKey(x, 0, -2),
                    $"thin-wall inner face east flood must stop at compound-cut T-junction before x={x}");

            var twLeft = StationFinishEdits.FloodRegion(tw, new StationCellKey(0, 0, -2), StationFace.S);
            foreach (var x in new[] { 0, 1 })
                CollectionAssert.Contains(twLeft, new StationCellKey(x, 0, -2),
                    $"thin-wall inner face west flood must reach x={x}");
            foreach (var x in new[] { 2, 3, 4 })
                CollectionAssert.DoesNotContain(twLeft, new StationCellKey(x, 0, -2),
                    $"thin-wall inner face west flood must stop at compound-cut T-junction before x={x}");
        }

        [Test]
        public void WholeVolumePaintsRectangularPillarsWallsTrunksAndRefusesAmbiguousShapes() {
            var snap = new StationPaintSnapshot { VirtualGround = true, LevelBase = 0, StoreyHeight = 5 };
            for (int x = 0; x <= 12; x++) {
                for (int y = 0; y <= 12; y++) {
                    snap.Add(x, y, -5, true);
                    snap.Add(x, y, 0, true);
                }
            }
            // 1. 1x1x4 pillar at (2, 2, -4..-1) with suspended ceiling ring at z=-1.
            for (int z = -4; z <= -1; z++) snap.Add(2, 2, z, true, new[] { "wall" });
            snap.Add(3, 2, -1, true, new[] { "suspended-ceiling" });
            snap.Add(1, 2, -1, true, new[] { "suspended-ceiling" });
            snap.Add(2, 3, -1, true, new[] { "suspended-ceiling" });
            snap.Add(2, 1, -1, true, new[] { "suspended-ceiling" });
            // 2. 3x2x4 wall at (5..7, 2..3, -4..-1).
            for (int x = 5; x <= 7; x++)
                for (int y = 2; y <= 3; y++)
                    for (int z = -4; z <= -1; z++)
                        snap.Add(x, y, z, true, new[] { "wall" });
            // 3. 2x3x2 trunk on floor at (2..3, 6..8, -4..-3).
            for (int x = 2; x <= 3; x++)
                for (int y = 6; y <= 8; y++)
                    for (int z = -4; z <= -3; z++)
                        snap.Add(x, y, z, true, new[] { "wall" });
            // 4. L-wall at (9..10, 6) + (9, 7).
            for (int z = -4; z <= -1; z++) {
                snap.Add(9, 6, z, true, new[] { "wall" });
                snap.Add(10, 6, z, true, new[] { "wall" });
                snap.Add(9, 7, z, true, new[] { "wall" });
            }
            // 5. Stepped block: bottom 3x2 at (6..8, 10..11, -4) with top 2x2 at (6..7, 10..11, -3).
            for (int x = 6; x <= 8; x++)
                for (int y = 10; y <= 11; y++)
                    snap.Add(x, y, -4, true, new[] { "wall" });
            for (int x = 6; x <= 7; x++)
                for (int y = 10; y <= 11; y++)
                    snap.Add(x, y, -3, true, new[] { "wall" });
            // 6. Half-wall at (11, 2, -4..-1).
            for (int z = -4; z <= -1; z++) snap.Add(11, 2, z, true, new[] { "wall", "half-wall:e" });
            snap.Index().BuildGroundWindow(4);

            Assert.AreEqual(16, StationFinishEdits.VolumeFaces(snap, new StationCellKey(2, 2, -3)).Count,
                "1x1x4 pillar must expose 16 side faces");
            Assert.AreEqual(40, StationFinishEdits.VolumeFaces(snap, new StationCellKey(6, 2, -2)).Count,
                "3x2x4 wall must expose 40 side faces");
            var trunk = StationFinishEdits.VolumeFaces(snap, new StationCellKey(2, 7, -3));
            Assert.AreEqual(26, trunk.Count, "2x3x2 trunk on floor must expose 26 faces (5 sides, no bottom)");
            Assert.IsFalse(trunk.Any(t => t.Face == StationFace.Bottom), "trunk must not paint ground-facing bottom");
            Assert.AreEqual(6, trunk.Count(t => t.Face == StationFace.Top), "trunk must paint all 6 top faces");

            // Stepped 2x2 over 3x2: bottom 3x2 greedily paints z=-4 only (10 sides + 2 uncovered top = 12).
            var bottomStep = StationFinishEdits.VolumeFaces(snap, new StationCellKey(8, 10, -4));
            Assert.AreEqual(12, bottomStep.Count, "bottom 3x2 tier must expose 10 sides + 2 uncovered top faces");
            Assert.IsTrue(bottomStep.All(t => t.Cell.Z == -4), "bottom 3x2 tier must ignore top 2x2");
            Assert.AreEqual(2, bottomStep.Count(t => t.Face == StationFace.Top));
            Assert.AreEqual(12, StationFinishEdits.VolumeFaces(snap, new StationCellKey(6, 10, -3)).Count,
                "top 2x2 tier must expose 8 sides + 4 top faces");

            var paintOk = StationFinishEdits.Paint(snap, new StationPaintRequest {
                X = 2, Y = 2, Z = -3, Face = StationFace.N, Finish = "wall.tile", Mode = StationPaintMode.Volume,
            });
            Assert.IsTrue(paintOk.Accepted);
            Assert.AreEqual(16, paintOk.Writes.Count);

            // Over-limit drag rectangle refuses whole with "over-limit".
            var overDrag = StationFinishEdits.Paint(snap, new StationPaintRequest {
                X = 0, Y = 0, Z = -5, Face = StationFace.Top, Finish = "floor.tile", Mode = StationPaintMode.Single,
                HasDrag = true, ToX = 200, ToY = 150, ToZ = -5,
            });
            Assert.IsFalse(overDrag.Accepted);
            Assert.AreEqual("over-limit", overDrag.Code);

            // Refusals.
            foreach (var (bad, face) in new[] {
                (new StationCellKey(9, 6, -3), StationFace.S),  // L-wall
                (new StationCellKey(15, 15, 0), StationFace.Top), // virtual ground (within ground window)
                (new StationCellKey(3, 2, -1), StationFace.Bottom), // suspended ceiling
                (new StationCellKey(11, 2, -3), StationFace.E), // half-wall
            }) {
                Assert.AreEqual(0, StationFinishEdits.VolumeFaces(snap, bad).Count, $"Expected refusal at {bad}");
                var rej = StationFinishEdits.Paint(snap, new StationPaintRequest {
                    X = bad.X, Y = bad.Y, Z = bad.Z, Face = face, Finish = "wall.tile", Mode = StationPaintMode.Volume,
                });
                Assert.IsFalse(rej.Accepted, $"Paint must refuse at {bad}");
                Assert.AreEqual("not-a-block", rej.Code, $"Expected not-a-block at {bad}");
            }
        }
    }
}
