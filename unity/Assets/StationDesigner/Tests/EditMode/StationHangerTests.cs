using System;
using Metro.App;
using Metro.Build;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Plan 27 §5: the steel hanger's body. The hanger used to be reported as an unverified
    /// reservation; the boxes are `sim/hangers.ts` `hangerBoxes`, so a block brush and another
    /// piece are held off the bar, the post and the foot exactly as the reference holds them.
    /// </summary>
    public sealed class StationHangerTests {
        StationGameHost host;
        GameObject hostObject;

        [SetUp]
        public void SetUp() {
            StationEditSession.Reset();
            StationToolSelection.Reset();
            hostObject = new GameObject(StationGameHost.ObjectName);
            host = hostObject.AddComponent<StationGameHost>();
            host.frameCameraOnCommit = false;
            var awake = typeof(StationGameHost).GetMethod("Awake",
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            awake.Invoke(host, null);
            var opened = host.OpenDocument(Save(), "file");
            Assert.IsTrue(opened.Accepted, opened.ToString());
        }

        [TearDown]
        public void TearDown() {
            StationEditHost.ResetForTests();
            if (hostObject != null) UnityEngine.Object.DestroyImmediate(hostObject);
            hostObject = null;
            host = null;
            StationEditSession.Reset();
            StationToolSelection.Reset();
            StationRenderers.Clear();
            StationCommandHandlers.Clear();
        }

        StationModuleRecord Hanger(string id) => host.Index.GetModule(id);

        [Test]
        public void ARoofHangerReservesItsBarNotItsWholeRunHeight() {
            var hanger = Hanger("hanger-roof");
            Assert.IsNotNull(hanger);
            Assert.IsTrue(StationFootprints.TryClearance(hanger, out var box, out var unsupported), unsupported);
            // w = 4 along x at rot 0: the bar spans the run, 0.2 m deep, at 4 m above the anchor.
            Assert.AreEqual(2, box.X0, 0.001);
            Assert.AreEqual(6, box.X1, 0.001);
            Assert.AreEqual(3.4, box.Y0, 0.001);
            Assert.AreEqual(3.6, box.Y1, 0.001);
            Assert.AreEqual(4.8, box.Z0, 0.001, "the beam hangs 0.2 m below its 4 m top");
            Assert.AreEqual(5.0, box.Z1, 0.001);
        }

        [Test]
        public void APostHangerCarriesItsPostAndFoot() {
            var hanger = Hanger("hanger-post");
            var boxes = StationHangerRules.Boxes(hanger);
            Assert.AreEqual(3, boxes.Count, "the bar, the post and its foot");
            Assert.IsTrue(StationFootprints.TryClearance(hanger, out var box, out var unsupported), unsupported);
            // The post hangs from the anchor's own level up to the bar top, so the union starts low.
            Assert.AreEqual(1.0, box.Z0, 0.001, "the post starts one course above the anchor");
            Assert.AreEqual(4.0, box.Z1, 0.001, "and reaches the 3 m bar top");
        }

        [Test]
        public void TheHangerClaimsItsLevelInsteadOfBeingReportedUnverified() {
            var world = StationCellEditWorld.Build(host.Index);
            Assert.IsFalse(world.Unverified.Contains("hanger-roof"), "the hanger's own boxes are known now");
            // Post hanger (w=5 at x=2,y=3) stands on single block (4,3) and only reserves that block,
            // never the overhanging crossbar cells (2,3), (3,3), (5,3), (6,3).
            var blocked1 = world.EquipmentBlockedAt(1);
            var blocked3 = world.EquipmentBlockedAt(3);
            Assert.IsTrue(blocked1.Contains(new StationCellKey(4, 3, 1)), "the post block is reserved at level 1");
            Assert.IsTrue(blocked3.Contains(new StationCellKey(4, 3, 3)), "the post block is reserved at level 3");
            Assert.IsFalse(blocked1.Contains(new StationCellKey(2, 3, 1)), "bar end is clear at level 1");
            Assert.IsFalse(blocked3.Contains(new StationCellKey(2, 3, 3)), "overhanging post-hanger bar does not block level 3");
            Assert.IsFalse(blocked3.Contains(new StationCellKey(6, 3, 3)), "overhanging post-hanger bar does not block far end");
        }

        [Test]
        public void APostHangerUsesOddLengthsAndOnlyChecksConflictsOnItsPostBlock() {
            Assert.AreEqual(3, StationHangerRules.PostLength(4));
            Assert.AreEqual(5, StationHangerRules.PostLength(6));
            Assert.AreEqual(7, StationHangerRules.PostLength(8));
            Assert.AreEqual(3, StationHangerRules.PostLength(3));
            Assert.AreEqual(5, StationHangerRules.PostLength(5));
            Assert.AreEqual(7, StationHangerRules.PostLength(7));

            var post = Hanger("hanger-post");
            var conflictBoxes = StationHangerRules.ConflictBoxes(post);
            Assert.AreEqual(2, conflictBoxes.Count, "post hanger conflicts only measure post + base, not the bar");
            var postCell = StationHangerRules.PostCell(post);
            Assert.AreEqual(4, postCell.X);
            Assert.AreEqual(3, postCell.Y);
            foreach (var b in conflictBoxes) {
                Assert.GreaterOrEqual(b.X0, postCell.X, "conflict box stays inside post block X0");
                Assert.LessOrEqual(b.X1, postCell.X + 1, "conflict box stays inside post block X1");
                Assert.GreaterOrEqual(b.Y0, postCell.Y, "conflict box stays inside post block Y0");
                Assert.LessOrEqual(b.Y1, postCell.Y + 1, "conflict box stays inside post block Y1");
            }
        }

        /// <summary>
        /// A 7 × 6 pavement with one roof-mounted hanger over it and one post-mounted hanger
        /// beside it; nothing else competes for the space.
        /// </summary>
        static string Save() {
            var cells = new JArray();
            for (int x = 0; x < 7; x++) {
                for (int y = 0; y < 6; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = 0, ["fill"] = "solid" });
                }
            }
            var modules = new JArray {
                new JObject {
                    ["id"] = "hanger-roof", ["type"] = "hanger", ["x"] = 2, ["y"] = 3, ["z"] = 0,
                    ["rot"] = 0, ["w"] = 4, ["cfg"] = new JObject { ["mount"] = "roof" },
                },
                new JObject {
                    ["id"] = "hanger-post", ["type"] = "hanger", ["x"] = 2, ["y"] = 3, ["z"] = 0,
                    ["rot"] = 0, ["w"] = 5, ["cfg"] = new JObject { ["mount"] = "post" },
                },
            };
            return new JObject {
                ["format"] = "metro-save", ["formatVersion"] = 1, ["gameVersion"] = "0.2.0",
                ["savedAt"] = "2026-01-01T00:00:00.000Z",
                ["name"] = "Hanger fixture", ["nameEn"] = "", ["city"] = "guangzhou", ["seed"] = 1234567,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject { ["cells"] = cells, ["modules"] = modules, ["lines"] = new JArray() },
            }.ToString(Newtonsoft.Json.Formatting.None);
        }
    }
}
