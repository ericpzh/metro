using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    public sealed class StationStaffTests {
        static string WrapSave(string name, JArray cells, JArray modules, string city = "guangzhou") =>
            new JObject {
                ["format"] = "metro-save",
                ["formatVersion"] = 1,
                ["name"] = name,
                ["city"] = city,
                ["levelBase"] = 0,
                ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = cells,
                    ["modules"] = modules,
                    ["lines"] = new JArray(),
                },
            }.ToString();

        static JArray SolidFloor(int x0, int x1, int y0, int y1, int z = 0, string zone = "", string room = "") {
            var arr = new JArray();
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    var cell = new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid",
                    };
                    if (!string.IsNullOrEmpty(zone)) cell["zone"] = zone;
                    if (!string.IsNullOrEmpty(room)) cell["room"] = room;
                    arr.Add(cell);
                }
            }
            return arr;
        }

        static (StationDocument Doc, StationIndex Index, StationWalkGraph Graph) LoadWithGraph(string json) {
            var read = StationDocumentReader.Read(json, StationSource.None);
            Assert.IsNotNull(read.Document, "save accepted");
            var sessionDoc = StationSessionProjection.Document(read.Document, read.Index);
            var graph = StationWalkGraphBuilder.Build(sessionDoc);
            return (read.Document, read.Index, graph);
        }

        [Test]
        public void StaffEquipmentProducesExpectedRolesAndSharedScreeningLanes() {
            var cells = SolidFloor(0, 20, 0, 12, -5, "unpaid");
            var modules = new JArray {
                // Screening lane: screening desk + scanner + detector within 3m share 1 security worker.
                new JObject { ["id"] = "desk-scr", ["type"] = "desk", ["x"] = 2, ["y"] = 3, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "screening" } },
                new JObject { ["id"] = "scan-1", ["type"] = "xray-scanner", ["x"] = 2, ["y"] = 4, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "det-1", ["type"] = "metal-detector", ["x"] = 4, ["y"] = 4, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                // Standalone detector far away (> 3 m) gets its own security worker.
                new JObject { ["id"] = "det-far", ["type"] = "metal-detector", ["x"] = 14, ["y"] = 4, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                // Ticket booth & info booth
                new JObject { ["id"] = "booth-tkt", ["type"] = "booth", ["x"] = 6, ["y"] = 8, ["z"] = -5, ["w"] = 3, ["h"] = 3, ["rot"] = 0, ["cfg"] = new JObject { ["kind"] = "ticket", ["front"] = 0, ["stocked"] = true } },
                new JObject { ["id"] = "booth-info", ["type"] = "booth", ["x"] = 11, ["y"] = 8, ["z"] = -5, ["w"] = 3, ["h"] = 3, ["rot"] = 0, ["cfg"] = new JObject { ["kind"] = "info", ["front"] = 0, ["stocked"] = true } },
                // Checkout & cafe counter
                new JObject { ["id"] = "chk-1", ["type"] = "checkout", ["x"] = 16, ["y"] = 8, ["z"] = -5, ["w"] = 2, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "checkout" } },
                new JObject { ["id"] = "cafe-1", ["type"] = "checkout", ["x"] = 16, ["y"] = 2, ["z"] = -5, ["w"] = 2, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "cafe" } },
                // Bin (spawns a cleaner)
                new JObject { ["id"] = "bin-1", ["type"] = "bin", ["x"] = 9, ["y"] = 2, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
            };

            var (doc, index, graph) = LoadWithGraph(WrapSave("staff-roles", cells, modules));
            var posts = StationStaffPlanner.Build(doc, index, graph);

            var security = posts.Where(p => p.Role == StaffRole.Security).ToList();
            Assert.AreEqual(2, security.Count, "1 seated screening-desk worker sharing scanner+detector, plus 1 standalone far detector");
            Assert.IsTrue(security.Any(p => p.Id == "desk-scr" && p.Task == StaffTask.ScreeningDesk && p.Seated));
            Assert.IsTrue(security.Any(p => p.Id == "det-far" && p.Task == StaffTask.Detector && !p.Seated));

            var ticketing = posts.Where(p => p.Role == StaffRole.Ticketing).ToList();
            Assert.AreEqual(2, ticketing.Count);
            Assert.IsTrue(ticketing.Any(p => p.Id == "booth-tkt" && p.Task == StaffTask.TicketBooth));
            Assert.IsTrue(ticketing.Any(p => p.Id == "booth-info" && p.Task == StaffTask.HelpDesk));

            var store = posts.Where(p => p.Role == StaffRole.Store).ToList();
            Assert.AreEqual(2, store.Count);
            Assert.IsTrue(store.Any(p => p.Id == "chk-1" && p.Task == StaffTask.Checkout));
            Assert.IsTrue(store.Any(p => p.Id == "cafe-1" && p.Task == StaffTask.Counter));

            var cleaners = posts.Where(p => p.Role == StaffRole.Cleaner).ToList();
            Assert.AreEqual(1, cleaners.Count);
            Assert.That(cleaners[0].Patrol, Is.Not.Null.And.Not.Empty);
        }

        [Test]
        public void OfficeDesksRotateAndRestrictedZoneSpawnsMechanicAndBlocksPublicDoorCrossing() {
            var cells = SolidFloor(0, 12, 0, 8, -5, "unpaid");
            // Paint a restricted zone on x=8..12, y=0..4 and an office room on x=1..5, y=4..7
            foreach (JObject cell in cells) {
                int x = (int)cell["x"], y = (int)cell["y"];
                if (x >= 8 && y <= 4) cell["zone"] = "restricted";
                if (x >= 1 && x <= 5 && y >= 4 && y <= 7) cell["room"] = "office";
            }
            var modules = new JArray {
                // Two office desks in the same office room -> 1 patrolling office worker
                new JObject { ["id"] = "desk-a", ["type"] = "desk", ["x"] = 2, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "desk-b", ["type"] = "desk", ["x"] = 4, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                // Standing staff door at (6, 2, -5) facing -Y -> threshold between (6,2,-5) and (6,1,-5)
                new JObject { ["id"] = "door-staff", ["type"] = "door", ["x"] = 6, ["y"] = 2, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "steel-1" } },
                // Electrical cabinet in restricted zone
                new JObject { ["id"] = "cab-1", ["type"] = "electrical-cabinet", ["x"] = 10, ["y"] = 3, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
            };

            var (doc, index, graph) = LoadWithGraph(WrapSave("office-mech-door", cells, modules));

            // Verify standing door blocks public walk edge and records StaffDoorLinks in BOTH builder and workspace!
            Assert.IsTrue(graph.TryNode(6, 2, -5, out int insideNode));
            Assert.IsTrue(graph.TryNode(6, 1, -5, out int outsideNode));
            Assert.IsFalse(graph.AdjTo[insideNode].Contains(outsideNode), "public walk edge must not cross staff door");
            Assert.IsTrue(graph.StaffDoorLinks.TryGetValue(insideNode, out var links) &&
                links.Any(l => l.To == outsideNode && l.Key == "door-staff"), "builder must emit StaffDoorLinks");

            var sessionDoc = StationSessionProjection.Document(doc, index);
            var ws = StationWalkGraphWorkspace.Build(sessionDoc, new StationWalkGraphOptions());
            var wsGraph = ws.Graph;
            Assert.IsTrue(wsGraph.TryNode(6, 2, -5, out int wsIn));
            Assert.IsTrue(wsGraph.TryNode(6, 1, -5, out int wsOut));
            Assert.IsFalse(wsGraph.AdjTo[wsIn].Contains(wsOut), "workspace walk edge must not cross staff door");
            Assert.IsTrue(wsGraph.StaffDoorLinks.TryGetValue(wsIn, out var wsLinks) &&
                wsLinks.Any(l => l.To == wsOut && l.Key == "door-staff"), "workspace must emit StaffDoorLinks");

            var posts = StationStaffPlanner.Build(doc, index, wsGraph);
            var office = posts.Where(p => p.Role == StaffRole.Office).ToList();
            Assert.AreEqual(1, office.Count, "two desks in one room share one office worker");
            Assert.IsNotNull(office[0].Patrol, "office worker patrols between the two desks");
            Assert.GreaterOrEqual(office[0].Patrol.Length, 2);

            var mechanics = posts.Where(p => p.Role == StaffRole.Mechanic).ToList();
            Assert.AreEqual(1, mechanics.Count, "restricted zone spawns a patrolling mechanic");
            Assert.AreEqual("cab-1", mechanics[0].Id);
            Assert.IsNotNull(mechanics[0].Patrol);
        }

        [Test]
        public void AllTwelveCitiesAndSevenRolesHaveUniformsAndBuildUniformMeshPreservesBindAxes() {
            string[] cities = {
                "guangzhou", "shenzhen", "shanghai", "beijing", "chengdu", "chongqing",
                "wuhan", "nanjing", "tianjin", "hangzhou", "xian", "zhengzhou",
            };
            foreach (var city in cities) {
                Assert.AreEqual(city, StationStaffUniforms.NormalizeCity(city));
                foreach (StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                    var spec = StationStaffUniforms.For(city, role);
                    Assert.Greater(spec.Shirt, 0, $"{city}:{role} shirt");
                    Assert.Greater(spec.Trousers, 0, $"{city}:{role} trousers");
                }
            }

            // Verify BuildUniformMesh collapses multi-submesh passenger mesh into 1 submesh with (v.z, -v.x, v.y) UV2.
            var src = new Mesh { name = "mock-passenger" };
            src.vertices = new[] {
                new Vector3(0.1f, 1.6f, 0.2f), new Vector3(-0.1f, 1.6f, 0.2f), new Vector3(0f, 1.7f, 0.2f),
                new Vector3(0.2f, 1.2f, 0.1f), new Vector3(-0.2f, 1.2f, 0.1f), new Vector3(0f, 1.4f, 0.1f),
            };
            src.normals = Enumerable.Repeat(Vector3.forward, 6).ToArray();
            src.subMeshCount = 2;
            src.SetTriangles(new[] { 0, 1, 2 }, 0);
            src.SetTriangles(new[] { 3, 4, 5 }, 1);
            var mat0 = new Material(Shader.Find("Unlit/Color") ?? Shader.Find("Universal Render Pipeline/Unlit")) { name = "passenger-region-00-f2f1ed" };
            var mat1 = new Material(Shader.Find("Unlit/Color") ?? Shader.Find("Universal Render Pipeline/Unlit")) { name = "passenger-region-01-345346" };

            Mesh built = null;
            try {
                built = StationStaffUniforms.BuildUniformMesh(src, new[] { mat0, mat1 }, "test-staff");
                Assert.IsNotNull(built);
                Assert.AreEqual(1, built.subMeshCount, "collapsed to single submesh");
                var uv2 = new List<Vector3>();
                var uv3 = new List<Vector2>();
                built.GetUVs(1, uv2);
                built.GetUVs(2, uv3);
                Assert.AreEqual(6, uv2.Count);
                Assert.AreEqual(0.2f, uv2[0].x, 1e-5f, "bindPos.x == v.z (forward)");
                Assert.AreEqual(-0.1f, uv2[0].y, 1e-5f, "bindPos.y == -v.x (Three.js lateral)");
                Assert.AreEqual(1.6f, uv2[0].z, 1e-5f, "bindPos.z == v.y (height)");
                Assert.AreEqual(0f, uv3[0].x, 1e-5f, "submesh 0 -> region 0");
                Assert.AreEqual(1f, uv3[3].x, 1e-5f, "submesh 1 -> region 1");
            } finally {
                if (built != null) UnityEngine.Object.DestroyImmediate(built);
                UnityEngine.Object.DestroyImmediate(src);
                UnityEngine.Object.DestroyImmediate(mat0);
                UnityEngine.Object.DestroyImmediate(mat1);
            }
        }

        [Test]
        public void AllFourteenStaffWorkTasksPoseRigWithFiniteBoneRotations() {
            var root = new GameObject("mock-rig");
            try {
                var hips = new GameObject("Hips").transform; hips.SetParent(root.transform, false); hips.localPosition = new Vector3(0f, 0.85f, 0f);
                var chest = new GameObject("Chest").transform; chest.SetParent(hips, false); chest.localPosition = new Vector3(0f, 0.35f, 0f);
                var head = new GameObject("Head").transform; head.SetParent(chest, false); head.localPosition = new Vector3(0f, 0.25f, 0f);
                var rArm = new GameObject("RightArm").transform; rArm.SetParent(chest, false); rArm.localPosition = new Vector3(0.2f, 0.12f, 0f);
                var rFore = new GameObject("RightForearm").transform; rFore.SetParent(rArm, false); rFore.localPosition = new Vector3(0.18f, -0.26f, 0f);
                var lArm = new GameObject("LeftArm").transform; lArm.SetParent(chest, false); lArm.localPosition = new Vector3(-0.2f, 0.12f, 0f);
                var lFore = new GameObject("LeftForearm").transform; lFore.SetParent(lArm, false); lFore.localPosition = new Vector3(-0.18f, -0.26f, 0f);

                var bones = StaffRigBones.Bind(root.transform);
                foreach (StaffTask task in Enum.GetValues(typeof(StaffTask))) {
                    if (task == StaffTask.None) continue;
                    double dur = StaffRoleNames.ClipDuration(task);
                    StationStaffWorkPoser.ApplyOverlay(bones, task, (float)(dur * 0.4));
                    foreach (var t in new[] { chest, head, rArm, rFore, lArm, lFore }) {
                        var q = t.localRotation;
                        Assert.IsFalse(float.IsNaN(q.x) || float.IsNaN(q.y) || float.IsNaN(q.z) || float.IsNaN(q.w),
                            $"NaN rotation on {t.name} during {task}");
                    }
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        [Test]
        public void StaffSelectionPublishesRoleAndMovingInEditSessionSnapshot() {
            StationEditSession.Reset();
            StationEditSession.SelectStaff("desk-a", "office", moving: true);
            var json = StationEditSession.ToJson();
            Assert.AreEqual("staff", (string)json["selectionKind"]);
            Assert.AreEqual("desk-a", (string)json["selectionKey"]);
            Assert.AreEqual("office", (string)json["selectionRole"]);
            Assert.AreEqual(true, (bool)json["selectionMoving"]);

            StationEditSession.ClearSelection();
            var cleared = StationEditSession.ToJson();
            Assert.AreEqual("", (string)cleared["selectionKind"]);
            Assert.AreEqual("", (string)cleared["selectionRole"]);
            Assert.AreEqual(false, (bool)cleared["selectionMoving"]);
        }

        [Test]
        public void UniformShaderLoadsAndSupportsUrpMaterialCreation() {
            var shader = Shader.Find(StationStaffUniforms.ShaderName);
            Assert.IsNotNull(shader, "Metro/Station Staff Uniform shader must be found");
            Assert.IsTrue(shader.isSupported, "Metro/Station Staff Uniform shader must compile and be supported");
            var mat = StationStaffUniforms.CreateRoleMaterial("guangzhou", StaffRole.Security);
            try {
                Assert.AreEqual(StationStaffUniforms.ShaderName, mat.shader.name);
                Assert.IsTrue(mat.HasProperty("_SectionPlane"), "shader must declare _SectionPlane for cutaway");
                Assert.IsTrue(mat.HasProperty("_StaffStyle"), "shader must declare _StaffStyle");
                StationStaffUniforms.ApplyToMaterial(mat, "shanghai", StaffRole.Driver);
                Assert.Greater(mat.GetColor("_StaffShirt").maxColorComponent, 0f);
            } finally {
                UnityEngine.Object.DestroyImmediate(mat);
            }
        }

        [Test]
        public void ShippedDemosMatchWebAutomaticStaffCountsByRole() {
            var expected = new (string Demo, int Total, Dictionary<StaffRole, int> Roles)[] {
                ("zoo", 9, new Dictionary<StaffRole, int> {
                    [StaffRole.Office] = 6, [StaffRole.Mechanic] = 2, [StaffRole.Cleaner] = 1,
                }),
                ("tanwei", 15, new Dictionary<StaffRole, int> {
                    [StaffRole.Office] = 10, [StaffRole.Mechanic] = 4, [StaffRole.Cleaner] = 1,
                }),
                ("tianhe", 48, new Dictionary<StaffRole, int> {
                    [StaffRole.Store] = 24, [StaffRole.Ticketing] = 2, [StaffRole.Office] = 17,
                    [StaffRole.Mechanic] = 2, [StaffRole.Cleaner] = 3,
                }),
            };

            foreach (var (demo, total, expectedRoles) in expected) {
                string path = Path.Combine(Application.dataPath, $"StationDesigner/Demos/{demo}.metro.json");
                Assert.IsTrue(File.Exists(path), $"{demo} demo save must exist at {path}");
                var read = StationDocumentReader.ReadFile(path);
                Assert.IsNotNull(read.Document, $"{demo} demo must parse");
                var sessionDoc = StationSessionProjection.Document(read.Document, read.Index);
                var graph = StationWalkGraphBuilder.Build(sessionDoc);
                var posts = StationStaffPlanner.Build(read.Document, read.Index, graph);

                var actual = posts.GroupBy(p => p.Role).ToDictionary(g => g.Key, g => g.Count());
                string summary = string.Join(", ", actual.OrderBy(kv => kv.Key).Select(kv => $"{kv.Key}={kv.Value}"));
                string mechIds = string.Join(";", posts.Where(p => p.Role == StaffRole.Mechanic).Select(p => p.Id));
                Assert.AreEqual(total, posts.Count, $"{demo} total staff mismatch (got {summary}; doors={graph.StaffDoorLinks.Count}; mechs={mechIds})");
                foreach (var kv in expectedRoles) {
                    actual.TryGetValue(kv.Key, out int got);
                    Assert.AreEqual(kv.Value, got, $"{demo} role {kv.Key} mismatch (got {summary})");
                }
            }
        }

        [Test]
        public void ZooSimulationSessionSpawnsLivePassengersAndStaffFromWorkspaceGraph() {
            string path = Path.Combine(Application.dataPath, "StationDesigner/Demos/zoo.metro.json");
            var read = StationDocumentReader.ReadFile(path);
            Assert.IsNotNull(read.Document);
            var session = new StationSimulationSession(StationSessionProjection.Setup(read.Document, read.Index, "test:zoo"));
            session.SeekToSimTime(StationClock.ReferenceBootSeconds);
            session.Restart();
            session.SetPlaying(true);
            for (int i = 0; i < 30; i++) session.Advance(1.0);
            var feed = new SessionPassengerFeed(session);
            var poses = new List<PassengerPose>();
            Assert.IsTrue(feed.TryRead(poses), "feed must publish poses");
            Assert.Greater(poses.Count, 0, "Zoo simulation must spawn live passengers after 30 ticks");

            var posts = StationStaffPlanner.Build(read.Document, read.Index, session.WalkGraph);
            Assert.AreEqual(9, posts.Count, "Workspace graph must match Zoo's 9 automatic staff posts");
        }

        [Test]
        public void MechanicsTieToAccessibleMachinesSkipEmptyZonesAndAvoidRail() {
            // 1. Empty restricted zone spawns no mechanic.
            var emptyCells = SolidFloor(0, 5, 0, 6, -5, "unpaid");
            foreach (JObject c in emptyCells) if ((int)c["y"] >= 3) c["zone"] = "restricted";
            var (eDoc, eIdx, eGraph) = LoadWithGraph(WrapSave("empty-mech", emptyCells, new JArray()));
            Assert.AreEqual(0, StationStaffPlanner.Build(eDoc, eIdx, eGraph).Count(p => p.Role == StaffRole.Mechanic));

            // 2. Sealed room with a cabinet spawns no mechanic; adding a door or direct passage enables it.
            var roomCells = SolidFloor(0, 5, 0, 7, -5, "");
            foreach (JObject c in roomCells) if ((int)c["y"] <= 2) c["zone"] = "unpaid";
            for (int x = 0; x <= 5; x++) {
                roomCells.Add(new JObject { ["x"] = x, ["y"] = 3, ["z"] = -4, ["fill"] = "solid" });
            }
            var cabMod = new JArray {
                new JObject { ["id"] = "cab-1", ["type"] = "electrical-cabinet", ["x"] = 1, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
            };
            var (sDoc, sIdx, sGraph) = LoadWithGraph(WrapSave("sealed-mech", roomCells, cabMod));
            Assert.AreEqual(0, StationStaffPlanner.Build(sDoc, sIdx, sGraph).Count(p => p.Role == StaffRole.Mechanic), "sealed room has no mechanic");

            var openWallCells = new JArray(roomCells.Where(c => !((int)c["z"] == -4 && (int)c["x"] == 2 && (int)c["y"] == 3)));
            var doorMods = new JArray {
                new JObject { ["id"] = "cab-1", ["type"] = "electrical-cabinet", ["x"] = 1, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                new JObject { ["id"] = "entry-door", ["type"] = "door", ["x"] = 2, ["y"] = 3, ["z"] = -5, ["w"] = 1, ["rot"] = 0, ["cfg"] = new JObject { ["variant"] = "steel-1" } },
            };
            var (dDoc, dIdx, dGraph) = LoadWithGraph(WrapSave("door-mech", openWallCells, doorMods));
            var doorMechs = StationStaffPlanner.Build(dDoc, dIdx, dGraph).Where(p => p.Role == StaffRole.Mechanic).ToList();
            Assert.AreEqual(1, doorMechs.Count, "door access to station zone enables mechanic");
            Assert.AreEqual("cab-1", doorMechs[0].Id);

            var acMods = new JArray {
                new JObject { ["id"] = "ac-1", ["type"] = "ac-unit", ["x"] = 1, ["y"] = 6, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
            };
            var (pDoc, pIdx, pGraph) = LoadWithGraph(WrapSave("passage-mech", openWallCells, acMods));
            var passageMechs = StationStaffPlanner.Build(pDoc, pIdx, pGraph).Where(p => p.Role == StaffRole.Mechanic).ToList();
            Assert.AreEqual(1, passageMechs.Count, "direct passage without a door enables mechanic for ac-unit");
            Assert.AreEqual("ac-1", passageMechs[0].Id);

            // 3. Machine near track / tunnel / bridge spawns no mechanic.
            foreach (var cfg in new[] {
                new JObject { ["line"] = "L1", ["dir"] = 1 },
                new JObject { ["line"] = "L1", ["dir"] = 1, ["tunnel"] = true },
                new JObject { ["line"] = "L1", ["dir"] = 1, ["bridge"] = true },
            }) {
                var railCells = SolidFloor(0, 10, 0, 12, -5, "unpaid");
                foreach (JObject c in railCells) if ((int)c["y"] >= 9) c["zone"] = "restricted";
                var railMods = new JArray {
                    new JObject { ["id"] = "trk", ["type"] = "track", ["x"] = 0, ["y"] = 12, ["z"] = -5, ["w"] = 10, ["d"] = 3, ["rot"] = 0, ["cfg"] = cfg },
                    new JObject { ["id"] = "cab-near", ["type"] = "electrical-cabinet", ["x"] = 2, ["y"] = 10, ["z"] = -5, ["rot"] = 0, ["cfg"] = new JObject() },
                };
                var (rDoc, rIdx, rGraph) = LoadWithGraph(WrapSave("rail-mech", railCells, railMods));
                Assert.AreEqual(0, StationStaffPlanner.Build(rDoc, rIdx, rGraph).Count(p => p.Role == StaffRole.Mechanic), "no mechanic near track/tunnel/bridge");
            }
        }
    }
}
