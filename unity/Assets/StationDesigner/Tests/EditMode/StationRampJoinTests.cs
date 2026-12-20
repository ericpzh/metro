using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Parity tests for adjoining ramp seams and inner-railing suppression
    /// (<c>game/test/ramp-join.test.mjs</c> and <c>game/test/bay.test.mjs</c>):
    /// direct unit pins on <see cref="StationRampOpenings"/> and <see cref="VerticalModuleViews"/>
    /// covering escalator+escalator, stair+escalator, stair+stair, widened 1-block caps,
    /// obstacle suppression, and misaligned/opposing-direction rejections.
    /// </summary>
    public sealed class StationRampJoinTests {
        const string PrefabFolder = "Assets/StationDesigner/Generated/Prefabs/";

        readonly List<GameObject> parents = new List<GameObject>();
        readonly List<VerticalModuleView> views = new List<VerticalModuleView>();

        [TearDown]
        public void TearDown() {
            for (int i = 0; i < views.Count; i++) views[i]?.Dispose();
            views.Clear();
            for (int i = 0; i < parents.Count; i++) {
                if (parents[i] != null) UnityEngine.Object.DestroyImmediate(parents[i]);
            }
            parents.Clear();
        }

        /* ---------------------------------------------------------- helpers */

        static (int Dx, int Dy) StairFacing(int rot) {
            switch (((rot % 4) + 4) % 4) {
                case 1: return (1, 0);
                case 2: return (0, -1);
                case 3: return (-1, 0);
                default: return (0, 1);
            }
        }

        static JObject EscalatorJson(string id, int x, int y, int z, int rot = 0, int width = 1,
            string dir = "up", int run = 9, int rise = 5) {
            var (dx, dy) = StairFacing(rot);
            int lowX = x, lowY = y, lowZ = z;
            int highX = x + dx * run, highY = y + dy * run, highZ = z + rise;
            bool down = string.Equals(dir, "down", StringComparison.Ordinal);
            return new JObject {
                ["id"] = id, ["type"] = "escalator", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = rot,
                ["w"] = 1, ["d"] = 1,
                ["from"] = new JObject { ["x"] = down ? highX : lowX, ["y"] = down ? highY : lowY, ["z"] = down ? highZ : lowZ },
                ["to"] = new JObject { ["x"] = down ? lowX : highX, ["y"] = down ? lowY : highY, ["z"] = down ? lowZ : highZ },
                ["cfg"] = new JObject { ["incline"] = 30, ["dir"] = dir, ["width"] = width },
            };
        }

        static JObject StairJson(string id, int x, int y, int z, int rot = 0, double width = 0.68,
            int run = 8, int rise = 5, string flight = "") {
            var (dx, dy) = StairFacing(rot);
            var cfg = new JObject {
                ["width"] = width, ["style"] = "straight",
                ["flights"] = new JArray {
                    new JObject {
                        ["from"] = new JObject { ["x"] = x, ["y"] = y, ["z"] = z },
                        ["to"] = new JObject { ["x"] = x + dx * run, ["y"] = y + dy * run, ["z"] = z + rise },
                    },
                },
            };
            if (!string.IsNullOrEmpty(flight)) cfg["flight"] = flight;
            return new JObject {
                ["id"] = id, ["type"] = "stair", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = rot,
                ["w"] = 1, ["d"] = 1,
                ["from"] = new JObject { ["x"] = x, ["y"] = y, ["z"] = z },
                ["to"] = new JObject { ["x"] = x + dx * run, ["y"] = y + dy * run, ["z"] = z + rise },
                ["cfg"] = cfg,
            };
        }

        static JObject StairBlockJson(string id, int x, int y, int z, int rot = 0) => new JObject {
            ["id"] = id, ["type"] = "stair", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = rot,
            ["w"] = 1, ["d"] = 1,
            ["from"] = new JObject { ["x"] = x, ["y"] = y - 1, ["z"] = z },
            ["to"] = new JObject { ["x"] = x, ["y"] = y + 1, ["z"] = z + 1 },
            ["cfg"] = new JObject { ["width"] = 1, ["block"] = true, ["blockHeight"] = 1 },
        };

        static GameObject LoadPrefab(string name) =>
            AssetDatabase.LoadAssetAtPath<GameObject>(PrefabFolder + name + ".prefab");

        VerticalModuleView Build(JObject module, IReadOnlyList<ModuleFacts> neighbours,
            Func<int, int, int, bool> solid = null, bool withPrefab = false) {
            var parent = new GameObject("ramp-join-" + (string)module["id"]);
            parents.Add(parent);
            var facts = ModuleFactsReader.Read(module);
            GameObject prefab = null;
            string key = "";
            if (withPrefab) {
                if ((string)module["type"] == "escalator") { prefab = LoadPrefab("Escalator"); key = "escalator"; }
                else if ((string)module["type"] == "stair") { prefab = LoadPrefab("StairStraight"); key = "stair-straight"; }
            }
            var request = VerticalModuleRequest.FromFacts(facts, prefab, key, solid ?? ((_, __, ___) => false),
                null, null, null, neighbours);
            Assert.IsTrue(VerticalModuleViews.TryBuild(request, parent.transform, out var view),
                "build failed for " + (string)module["id"]);
            views.Add(view);
            return view;
        }

        static List<MeshFilter> JoinMeshes(VerticalModuleView view, string name = "ramp-join") =>
            view.Root.GetComponentsInChildren<MeshFilter>(true)
                .Where(f => f != null && string.Equals(f.name, name, StringComparison.Ordinal) && f.sharedMesh != null)
                .ToList();

        static (Vector3 Min, Vector3 Max) DocBoundsOf(MeshFilter filter) {
            var verts = filter.sharedMesh.vertices;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int i = 0; i < verts.Length; i++) {
                var p = StationCoordinates.WorldToDocument(filter.transform.TransformPoint(verts[i]));
                min = Vector3.Min(min, p);
                max = Vector3.Max(max, p);
            }
            return (min, max);
        }

        static Func<int, int, int, bool> SolidSet(params (int X, int Y, int Z)[] cells) {
            var set = new HashSet<(int, int, int)>(cells);
            return (x, y, z) => set.Contains((x, y, z));
        }

        /* --------------------------------------------- escalator + escalator */

        [Test]
        public void AdjacentEscalatorsShareOneSteelJoinCapAcrossRotationsWidthsAndDirections() {
            for (int rot = 0; rot < 4; rot++) {
                var (dx, dy) = StairFacing(rot);
                foreach (int width in new[] { 1, 2, 3 }) {
                    foreach (var dir in new[] { "up", "down" }) {
                        var a = EscalatorJson("a", 0, 0, 0, rot, width, dir);
                        var b = EscalatorJson("b", width * dy, -width * dx, 0, rot, 1, dir == "up" ? "down" : "up");
                        var facts = new List<ModuleFacts> { ModuleFactsReader.Read(a), ModuleFactsReader.Read(b) };

                        var viewA = Build(a, facts);
                        var viewB = Build(b, facts);
                        var capsA = JoinMeshes(viewA);
                        var capsB = JoinMeshes(viewB);

                        Assert.AreEqual(1, capsA.Count, $"rot={rot} w={width} dir={dir}: lower id owns the shared seam cap");
                        Assert.AreEqual(0, capsB.Count, $"rot={rot} w={width} dir={dir}: neighbour must not duplicate the seam");
                        Assert.AreEqual(1, JoinMeshes(viewA, "ramp-join-dome").Count,
                            $"rot={rot} w={width} dir={dir}: shared seam carries anti-slide domes");

                        var (min, max) = DocBoundsOf(capsA[0]);
                        var size = max - min;
                        float along = dx == 0 ? size.y : size.x;
                        float across = dx == 0 ? size.x : size.y;
                        Assert.Greater(along, 5f, $"rot={rot} w={width} dir={dir}: cap spans the incline");
                        float expectedAcross = (width == 3 ? 0.409f : width == 2 ? 0.239f : 0.099f) + 0.099f;
                        Assert.AreEqual(expectedAcross, across, 0.001f,
                            $"rot={rot} w={width} dir={dir}: flush cap stops at the facing rubber shoulders");

                        // Reversed neighbour list order must still assign the cap to "a" once.
                        var reversed = new List<ModuleFacts> { facts[1], facts[0] };
                        Assert.AreEqual(1, JoinMeshes(Build(a, reversed)).Count, "order-independent owner");
                        Assert.AreEqual(0, JoinMeshes(Build(b, reversed)).Count, "order-independent neighbour");

                        // Removing the neighbour removes the seam cap completely.
                        Assert.AreEqual(0, JoinMeshes(Build(a, new List<ModuleFacts> { facts[0] })).Count,
                            "solo escalator draws no seam cap");
                    }
                }
            }
        }

        [Test]
        public void EscalatorBankOfThreeCreatesTwoFlushCapsAndZeroOuterCaps() {
            var a = EscalatorJson("a", 0, 0, 0, 0, 1, "up");
            var b = EscalatorJson("b", 1, 0, 0, 0, 1, "down");
            var c = EscalatorJson("c", 2, 0, 0, 0, 1, "up");
            var facts = new List<ModuleFacts> {
                ModuleFactsReader.Read(a), ModuleFactsReader.Read(b), ModuleFactsReader.Read(c),
            };

            var capsA = JoinMeshes(Build(a, facts));
            var capsB = JoinMeshes(Build(b, facts));
            var capsC = JoinMeshes(Build(c, facts));

            Assert.AreEqual(1, capsA.Count, "a bridges only to b (not across b to c)");
            Assert.AreEqual(1, capsB.Count, "b bridges to c");
            Assert.AreEqual(0, capsC.Count, "outermost c owns no join cap");

            foreach (var cap in capsA.Concat(capsB)) {
                var (min, max) = DocBoundsOf(cap);
                Assert.AreEqual(0.198f, max.x - min.x, 0.001f,
                    "middle escalator stops a widened cap between outer pair");
            }
        }

        [Test]
        public void ParallelEscalatorsOneBlockApartShareWidenedCapAndObstaclesPreventIt() {
            var a = EscalatorJson("a", 0, 0, 0, 0, 1, "up");
            var b = EscalatorJson("b", 2, 0, 0, 0, 1, "down");
            var pair = new List<ModuleFacts> { ModuleFactsReader.Read(a), ModuleFactsReader.Read(b) };

            var widened = JoinMeshes(Build(a, pair));
            Assert.AreEqual(1, widened.Count, "one empty block between parallel escalators is bridged");
            var (min, max) = DocBoundsOf(widened[0]);
            Assert.AreEqual(1.198f, max.x - min.x, 0.001f, "widened cap spans the empty block plus rail overlaps");

            // Two empty blocks apart exceeds the widened cap span.
            var far = EscalatorJson("far", 3, 0, 0, 0, 1, "down");
            var farPair = new List<ModuleFacts> { ModuleFactsReader.Read(a), ModuleFactsReader.Read(far) };
            Assert.AreEqual(0, JoinMeshes(Build(a, farPair)).Count, "2-block clearance is not bridged");

            // Solid stacked wall in the middle gap suppresses the widened cap.
            var wallSolid = SolidSet((1, 3, 2), (1, 3, 3));
            Assert.AreEqual(0, JoinMeshes(Build(a, pair, wallSolid)).Count, "solid column blocks the widened cap");

            // A block deep beneath the incline does not block it.
            var deepBlock = SolidSet((1, 3, -5));
            Assert.AreEqual(1, JoinMeshes(Build(a, pair, deepBlock)).Count, "deep block below incline allows cap");

            // An isolated ceiling slab course over an open shaft allows the widened cap.
            var isolatedSlab = SolidSet((1, 3, 3));
            Assert.AreEqual(1, JoinMeshes(Build(a, pair, isolatedSlab)).Count,
                "isolated ceiling slab over cleared shaft allows cap");

            // A crossing stair in the gap blocks the widened cap.
            var crossing = StairJson("cross", 1, 3, 0, rot: 1);
            var withCrossing = new List<ModuleFacts> { pair[0], pair[1], ModuleFactsReader.Read(crossing) };
            Assert.AreEqual(0, JoinMeshes(Build(a, withCrossing)).Count, "crossing stair blocks widened cap");
        }

        /* ----------------------------------------------- stair + escalator */

        [Test]
        public void MixedJoinFitsTheSkirtOutsideTheHandrailAndKeepsTheLegacyInnerSteelPanel() {
            for (int rot = 0; rot < 4; rot++) {
                var (dx, dy) = StairFacing(rot);
                foreach (int side in new[] { -1, 1 }) {
                    // Pair an 8-cell escalator with an 8-cell straight stair so landings match exactly.
                    var esc = EscalatorJson("e", 0, 0, 0, rot, 1, "up", run: 8, rise: 5);
                    var st = StairJson("s", side * dy, -side * dx, 0, rot, 0.68, run: 8, rise: 5);
                    var facts = new List<ModuleFacts> { ModuleFactsReader.Read(esc), ModuleFactsReader.Read(st) };

                    var view = Build(esc, facts);
                    var caps = JoinMeshes(view);
                    Assert.AreEqual(1, caps.Count, $"rot={rot} side={side}: flush stair+escalator builds mixed join cap");
                    Assert.IsEmpty(JoinMeshes(view, "ramp-join-dome"), "the mixed seam has its own plain steel pan");
                    var filter = caps[0];
                    var widths = filter.sharedMesh.vertices.Select(vertex => {
                        var doc = StationCoordinates.WorldToDocument(filter.transform.TransformPoint(vertex));
                        return Mathf.Abs(-(doc.x - .5f) * dy + (doc.y - .5f) * dx);
                    }).ToArray();
                    Assert.That(widths.Min(), Is.EqualTo(.432f).Within(.001f), "the pan laps just inside the outer skirt");
                    Assert.That(widths.Max(), Is.EqualTo(.508f).Within(.001f), "the pan laps just inside the stair stringer");

                    // Facing escalator balustrade switches from glass to steel; outer remains glass.
                    var left = view.Root.GetComponentsInChildren<MeshRenderer>(true)
                        .FirstOrDefault(r => r.name == "balustrade-left");
                    var right = view.Root.GetComponentsInChildren<MeshRenderer>(true)
                        .FirstOrDefault(r => r.name == "balustrade-right");
                    Assert.IsNotNull(left);
                    Assert.IsNotNull(right);
                    var joinMat = caps[0].GetComponent<MeshRenderer>().sharedMaterial;
                    // `side = +1` places the stair along -Across (right side in BuildRampJoins), `side = -1` along +Across (left).
                    bool leftIsSteel = left.sharedMaterial == joinMat;
                    bool rightIsSteel = right.sharedMaterial == joinMat;
                    Assert.IsTrue(leftIsSteel ^ rightIsSteel,
                        $"rot={rot} side={side}: exactly the inner facing balustrade becomes steel while outer stays glass");
                }
            }

            // A stair separated by 1 empty block from an escalator is NOT bridged (mixed joins are flush only).
            var e0 = EscalatorJson("e0", 0, 0, 0, 0, 1, "up", run: 8, rise: 5);
            var sFar = StairJson("sFar", 2, 0, 0, 0, 0.68, run: 8, rise: 5);
            Assert.AreEqual(0, JoinMeshes(Build(e0, new List<ModuleFacts> {
                ModuleFactsReader.Read(e0), ModuleFactsReader.Read(sFar),
            })).Count, "separated stair and escalator do not bridge");
        }

        /* --------------------------------------------------- stair + stair */

        [Test]
        public void AdjacentStairsWithSharedFlightSuppressInnerRailingsWhileIndependentAndSeparatedStairsKeepThem() {
            // 1. Shared `cfg.flight` (one wide multi-lane flight): inner railings suppressed on the seam.
            var sharedA = StairJson("st-a", 0, 0, 0, rot: 0, width: 0.68, flight: "flight-1");
            var sharedB = StairJson("st-b", 1, 0, 0, rot: 0, width: 0.68, flight: "flight-1");
            var sharedFacts = new List<ModuleFacts> { ModuleFactsReader.Read(sharedA), ModuleFactsReader.Read(sharedB) };

            var matesA = StationRampOpenings.StairLaneMates(sharedFacts, sharedFacts[0]);
            var matesB = StationRampOpenings.StairLaneMates(sharedFacts, sharedFacts[1]);
            Assert.AreEqual(1, matesA.Count, "west stair detects east lane mate");
            Assert.IsTrue(matesA[0].SameFlight, "shared flight token flags SameFlight");
            Assert.AreEqual(1, matesA[0].StepX);
            Assert.AreEqual(1, matesB.Count, "east stair detects west lane mate");
            Assert.IsTrue(matesB[0].SameFlight);
            Assert.AreEqual(-1, matesB[0].StepX);

            var viewSharedA = Build(sharedA, sharedFacts, withPrefab: true);
            var viewSharedB = Build(sharedB, sharedFacts, withPrefab: true);
            Assert.IsFalse(viewSharedA.UsedPrefab, "lane-mated stair must not instance 2-rail prefab");
            Assert.AreEqual("lane-mates", viewSharedA.PrefabRejectReason);
            // rot 0 climbs +y: local left is -x (outer for A, inner for B), local right is +x (inner for A, outer for B).
            Assert.IsTrue(viewSharedA.TryGetPart("handrail-left-0", out _), "west stair keeps outer (-x) handrail");
            Assert.IsFalse(viewSharedA.TryGetPart("handrail-right-0", out _), "west stair suppresses inner (+x) handrail");
            Assert.IsFalse(viewSharedB.TryGetPart("handrail-left-0", out _), "east stair suppresses inner (-x) handrail");
            Assert.IsTrue(viewSharedB.TryGetPart("handrail-right-0", out _), "east stair keeps outer (+x) handrail");

            // 2. Adjacent independent stairs (no shared `cfg.flight`): treads meet at seam, inner railings STAY.
            var indepA = StairJson("ind-a", 0, 0, 0, rot: 0, width: 0.68);
            var indepB = StairJson("ind-b", 1, 0, 0, rot: 0, width: 0.68);
            var indepFacts = new List<ModuleFacts> { ModuleFactsReader.Read(indepA), ModuleFactsReader.Read(indepB) };

            var indepMates = StationRampOpenings.StairLaneMates(indepFacts, indepFacts[0]);
            Assert.AreEqual(1, indepMates.Count, "independent adjacent stairs still detect tread join");
            Assert.IsFalse(indepMates[0].SameFlight, "separate stairs are not SameFlight");

            var viewIndepA = Build(indepA, indepFacts);
            var viewIndepB = Build(indepB, indepFacts);
            Assert.IsTrue(viewIndepA.TryGetPart("handrail-left-0", out _));
            Assert.IsTrue(viewIndepA.TryGetPart("handrail-right-0", out _), "independent west stair keeps inner handrail");
            Assert.IsTrue(viewIndepB.TryGetPart("handrail-left-0", out _), "independent east stair keeps inner handrail");
            Assert.IsTrue(viewIndepB.TryGetPart("handrail-right-0", out _));

            // 3. Separated stairs (1-block gap): zero lane mates, both keep independent handrails.
            var sepB = StairJson("sep-b", 2, 0, 0, rot: 0, width: 0.68, flight: "flight-1");
            var sepFacts = new List<ModuleFacts> { ModuleFactsReader.Read(sharedA), ModuleFactsReader.Read(sepB) };
            Assert.AreEqual(0, StationRampOpenings.StairLaneMates(sepFacts, sepFacts[0]).Count,
                "separated stairs have no lane mates");
            var viewSepA = Build(sharedA, sepFacts);
            Assert.IsTrue(viewSepA.TryGetPart("handrail-left-0", out _));
            Assert.IsTrue(viewSepA.TryGetPart("handrail-right-0", out _), "separated stair keeps both handrails");
        }

        /* ---------------------------------------- opposing / misaligned / bad */

        [TestCase(0, 1)]
        [TestCase(1, 1)]
        [TestCase(2, 0)]
        public void DefaultStairJoinsLongerEscalatorWhenEitherLandingLinesUp(int offset, int expected) {
            var escalator = EscalatorJson("e", 0, 0, 0, rot: 0, width: 1, dir: "up", run: 9, rise: 5);
            var stair = StairJson("s", 1, offset, 0);
            var neighbours = new List<ModuleFacts> { ModuleFactsReader.Read(escalator), ModuleFactsReader.Read(stair) };
            Assert.AreEqual(expected, JoinMeshes(Build(escalator, neighbours)).Count);
        }

        [Test]
        public void OpposingDirectionMisalignedDifferentLengthOrBlockStairsDoNotJoin() {
            var baseEsc = EscalatorJson("e-base", 0, 0, 0, rot: 0, width: 1, dir: "up", run: 9, rise: 5);
            var baseFacts = ModuleFactsReader.Read(baseEsc);

            var nonJoining = new (string Label, JObject Other)[] {
                ("staggered landing y+1", EscalatorJson("z-stagger", 1, 1, 0, rot: 0)),
                ("opposing climb heading rot=2", EscalatorJson("z-oppose", 1, 9, 0, rot: 2)),
                ("crossing axis rot=1", EscalatorJson("z-cross", 1, 0, 0, rot: 1)),
                ("different elevation z=4", EscalatorJson("z-high", 1, 0, 4, rot: 0)),
                ("different run length short vs long", EscalatorJson("z-short", 1, 0, 0, rot: 0, run: 5, rise: 3)),
                ("stair block has no matching balustrade", StairBlockJson("z-block", 1, 0, 0, rot: 0)),
            };

            foreach (var (label, other) in nonJoining) {
                var neighbours = new List<ModuleFacts> { baseFacts, ModuleFactsReader.Read(other) };
                Assert.AreEqual(0, JoinMeshes(Build(baseEsc, neighbours)).Count,
                    label + " must not grow a ramp-join cap");
            }

            // Misaligned / opposing / diagonal stairs produce zero StairLaneMates.
            var baseStair = StairJson("s-base", 0, 0, 0, rot: 0, flight: "f");
            var baseStairFacts = ModuleFactsReader.Read(baseStair);
            var nonMateStairs = new (string Label, JObject Other)[] {
                ("opposing climb direction", StairJson("s-opp", 1, 8, 0, rot: 2, flight: "f")),
                ("different elevation", StairJson("s-hi", 1, 0, 5, rot: 0, flight: "f")),
                ("crossing axis", StairJson("s-cross", 1, 0, 0, rot: 1, flight: "f")),
                ("wide single-piece stair", StairJson("s-wide", 1, 0, 0, rot: 0, width: 1.36, flight: "f")),
                ("diagonal flight", new JObject {
                    ["id"] = "s-diag", ["type"] = "stair", ["x"] = 1, ["y"] = 0, ["z"] = 0, ["rot"] = 0,
                    ["from"] = new JObject { ["x"] = 1, ["y"] = 0, ["z"] = 0 },
                    ["to"] = new JObject { ["x"] = 4, ["y"] = 4, ["z"] = 5 },
                    ["cfg"] = new JObject { ["width"] = 0.68, ["style"] = "straight", ["flight"] = "f" },
                }),
            };
            foreach (var (label, other) in nonMateStairs) {
                var mates = StationRampOpenings.StairLaneMates(
                    new List<ModuleFacts> { baseStairFacts, ModuleFactsReader.Read(other) }, baseStairFacts);
                Assert.AreEqual(0, mates.Count, label + " must not be reported as a stair lane mate");
            }
        }

        /* ----------------------------- multi-run stair landing joins */

        static JObject MultiRunStairJson(string id, int x, int y, int z, int rot, string style,
            double paletteWidth = 0.68, string lengthId = "long", string span = "single") {
            double width = StationRampRules.StairBuildWidth(style, paletteWidth);
            var flights = StationRampRules.StairFlightsFor(new StationPoint(x, y, z), rot, style, paletteWidth, lengthId, span);
            var flightsArray = new JArray();
            for (int i = 0; i < flights.Count; i++) {
                flightsArray.Add(new JObject {
                    ["from"] = new JObject { ["x"] = flights[i].From.X, ["y"] = flights[i].From.Y, ["z"] = flights[i].From.Z },
                    ["to"] = new JObject { ["x"] = flights[i].To.X, ["y"] = flights[i].To.Y, ["z"] = flights[i].To.Z },
                });
            }
            var first = flights[0].From;
            var last = flights[flights.Count - 1].To;
            return new JObject {
                ["id"] = id, ["type"] = "stair", ["x"] = x, ["y"] = y, ["z"] = z, ["rot"] = rot,
                ["w"] = 1, ["d"] = 1,
                ["from"] = new JObject { ["x"] = first.X, ["y"] = first.Y, ["z"] = first.Z },
                ["to"] = new JObject { ["x"] = last.X, ["y"] = last.Y, ["z"] = last.Z },
                ["cfg"] = new JObject {
                    ["width"] = width,
                    ["style"] = style,
                    ["flights"] = flightsArray,
                },
            };
        }

        static List<Vector3> LandingMeshDocVertices(VerticalModuleView view, int landingIndex, string meshName) {
            Assert.IsTrue(view.TryGetPart("landing-" + landingIndex, out var landing), "missing landing-" + landingIndex);
            var result = new List<Vector3>();
            foreach (var mf in landing.GetComponentsInChildren<MeshFilter>(true)) {
                if (mf == null || mf.sharedMesh == null || !string.Equals(mf.name, meshName, StringComparison.Ordinal)) continue;
                var verts = mf.sharedMesh.vertices;
                for (int i = 0; i < verts.Length; i++) {
                    result.Add(StationCoordinates.WorldToDocument(mf.transform.TransformPoint(verts[i])));
                }
            }
            return result;
        }

        [Test]
        public void AlignedMultiRunStairLandingsDropMiddleRailingAndBridgeSlabGap() {
            // 1. Scissor pair of medium centerForward stairs meeting at x = 2, y ∈ [4, 5], z = 2.5.
            var front = MultiRunStairJson("cf-front", 0, 0, 0, rot: 0, style: "centerForward", paletteWidth: 1.36);
            var back = MultiRunStairJson("cf-back", 3, 8, 0, rot: 2, style: "centerForward", paletteWidth: 1.36);
            var frontFacts = ModuleFactsReader.Read(front);
            var backFacts = ModuleFactsReader.Read(back);
            var scissor = new List<ModuleFacts> { frontFacts, backFacts };

            var joinsFront = StationRunGeometry.StairLandingJoins(scissor, frontFacts, 0);
            var joinsBack = StationRunGeometry.StairLandingJoins(scissor, backFacts, 0);
            Assert.AreEqual(1, joinsFront.East.Count);
            Assert.AreEqual(4, joinsFront.East[0].Lo);
            Assert.AreEqual(5, joinsFront.East[0].Hi);
            Assert.AreEqual(0, joinsFront.West.Count);
            Assert.AreEqual(1, joinsBack.West.Count);
            Assert.AreEqual(4, joinsBack.West[0].Lo);
            Assert.AreEqual(5, joinsBack.West[0].Hi);

            var viewFront = Build(front, scissor);
            var viewBack = Build(back, scissor);
            var frontSurface = LandingMeshDocVertices(viewFront, 0, "landing-surface");
            var backSurface = LandingMeshDocVertices(viewBack, 0, "landing-surface");
            Assert.AreEqual(2.0f, frontSurface.Max(v => v.x), 1e-4f, "front slab bridges east to seam x=2");
            Assert.AreEqual(2.0f, backSurface.Min(v => v.x), 1e-4f, "back slab bridges west to seam x=2");

            var frontRails = LandingMeshDocVertices(viewFront, 0, "landing-rails");
            var backRails = LandingMeshDocVertices(viewBack, 0, "landing-rails");
            Assert.Greater(frontRails.Count, 0);
            Assert.Greater(backRails.Count, 0);
            Assert.Less(frontRails.Max(v => v.x), 0.2f, "front keeps only its outer west landing rail");
            Assert.Greater(backRails.Min(v => v.x), 3.8f, "back keeps only its outer east landing rail");

            // 2. Narrow 180° switchback (2×1) flush against medium 90° turn (2×2) on x = 5, y ∈ [0, 2], z = 2.5.
            var u180 = MultiRunStairJson("u180", 0, 1, 0, rot: 1, style: "right180", paletteWidth: 0.68);
            var turn90 = MultiRunStairJson("turn90", 5, -4, 0, rot: 0, style: "right90", paletteWidth: 1.36);
            var uFacts = ModuleFactsReader.Read(u180);
            var tFacts = ModuleFactsReader.Read(turn90);
            var mixed = new List<ModuleFacts> { uFacts, tFacts };

            var joinsU = StationRunGeometry.StairLandingJoins(mixed, uFacts, 0);
            var joinsT = StationRunGeometry.StairLandingJoins(mixed, tFacts, 0);
            Assert.AreEqual(1, joinsU.East.Count);
            Assert.AreEqual(0, joinsU.East[0].Lo);
            Assert.AreEqual(2, joinsU.East[0].Hi);
            Assert.AreEqual(1, joinsT.West.Count);
            Assert.AreEqual(0, joinsT.West[0].Lo);
            Assert.AreEqual(2, joinsT.West[0].Hi);

            var viewT = Build(turn90, mixed);
            var tRails = LandingMeshDocVertices(viewT, 0, "landing-rails");
            Assert.AreEqual(5.0f, tRails.Min(v => v.x), 1e-4f, "90° turn north rail extends cleanly to seam x=5");
            Assert.Greater(tRails.Min(v => v.y), 1.8f, "90° turn west seam rail is completely removed");

            // 3. Partial overlap at same height: medium left90 (2×2, y ∈ [0, 2]) + medium centerForward (1×2, y ∈ [1, 2]).
            var left90 = MultiRunStairJson("turn90-left", 6, -4, 0, rot: 0, style: "left90", paletteWidth: 1.36);
            var cfSide = MultiRunStairJson("cf-side", 7, -3, 0, rot: 0, style: "centerForward", paletteWidth: 1.36);
            var lFacts = ModuleFactsReader.Read(left90);
            var cFacts = ModuleFactsReader.Read(cfSide);
            var partial = new List<ModuleFacts> { lFacts, cFacts };

            var joinsL = StationRunGeometry.StairLandingJoins(partial, lFacts, 0);
            var joinsC = StationRunGeometry.StairLandingJoins(partial, cFacts, 0);
            Assert.AreEqual(1, joinsL.East.Count);
            Assert.AreEqual(1, joinsL.East[0].Lo);
            Assert.AreEqual(2, joinsL.East[0].Hi);
            Assert.AreEqual(1, joinsC.West.Count);
            Assert.AreEqual(1, joinsC.West[0].Lo);
            Assert.AreEqual(2, joinsC.West[0].Hi);

            var viewC = Build(cfSide, partial);
            Assert.AreEqual(7.0f, LandingMeshDocVertices(viewC, 0, "landing-surface").Min(v => v.x), 1e-4f,
                "1×2 centerForward bridges west to seam x=7");
        }

        [Test]
        public void MultiRunStairLandingsRequireExactHeightMatchAndEvaluateMultiStoreyPlatformsIndependently() {
            // 1. Height mismatch: 5 m centerForward (z = 2.5) beside 4 m left90 (z = 2.0) — must NOT join.
            var fiveM = MultiRunStairJson("five", 7, -3, 0, rot: 0, style: "centerForward", paletteWidth: 1.36, lengthId: "long");
            var fourM = MultiRunStairJson("four", 6, -3, 0, rot: 0, style: "left90", paletteWidth: 1.36, lengthId: "medium");
            var fiveFacts = ModuleFactsReader.Read(fiveM);
            var fourFacts = ModuleFactsReader.Read(fourM);
            var mismatch = new List<ModuleFacts> { fiveFacts, fourFacts };

            Assert.AreEqual(0, StationRunGeometry.StairLandingJoins(mismatch, fiveFacts, 0).West.Count);
            Assert.AreEqual(0, StationRunGeometry.StairLandingJoins(mismatch, fourFacts, 0).East.Count);
            var viewFive = Build(fiveM, mismatch);
            Assert.Greater(LandingMeshDocVertices(viewFive, 0, "landing-surface").Min(v => v.x), 7.05f,
                "height-mismatched landing keeps its inset slab");
            Assert.Less(LandingMeshDocVertices(viewFive, 0, "landing-rails").Min(v => v.x), 7.1f,
                "height-mismatched landing keeps its west rail");

            // 2. 3-storey centerForward (5 platforms at z = 2.5, 5, 7.5, 10, 12.5):
            //    indices 0 (z = 2.5) and 4 (z = 12.5) match; index 2 (z = 7.5) differs in height (7.0).
            var triple = MultiRunStairJson("triple", 0, 0, 0, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "triple");
            var match1 = MultiRunStairJson("m1", 1, 0, 0, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "single");
            var miss2 = MultiRunStairJson("m2", 1, 9, 5, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "medium", span: "single");
            var match3 = MultiRunStairJson("m3", 1, 16, 10, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "single");
            var tripleFacts = ModuleFactsReader.Read(triple);
            var all = new List<ModuleFacts> { tripleFacts, ModuleFactsReader.Read(match1), ModuleFactsReader.Read(miss2), ModuleFactsReader.Read(match3) };

            Assert.AreEqual(1, StationRunGeometry.StairLandingJoins(all, tripleFacts, 0).East.Count, "1st platform joins");
            Assert.AreEqual(0, StationRunGeometry.StairLandingJoins(all, tripleFacts, 2).East.Count, "middle platform does not join");
            Assert.AreEqual(1, StationRunGeometry.StairLandingJoins(all, tripleFacts, 4).East.Count, "5th platform joins");

            var viewTriple = Build(triple, all);
            // 1st platform (index 0): slab bridges east to 1.0, east rail dropped (only west rail < 0.2 remains).
            Assert.AreEqual(1.0f, LandingMeshDocVertices(viewTriple, 0, "landing-surface").Max(v => v.x), 1e-4f);
            Assert.Less(LandingMeshDocVertices(viewTriple, 0, "landing-rails").Max(v => v.x), 0.2f);
            // Middle platform (index 2): slab stays inset (< 0.95), both west and east rails kept (> 0.9).
            Assert.Less(LandingMeshDocVertices(viewTriple, 2, "landing-surface").Max(v => v.x), 0.95f);
            Assert.Greater(LandingMeshDocVertices(viewTriple, 2, "landing-rails").Max(v => v.x), 0.9f);
            // 5th platform (index 4): slab bridges east to 1.0, east rail dropped.
            Assert.AreEqual(1.0f, LandingMeshDocVertices(viewTriple, 4, "landing-surface").Max(v => v.x), 1e-4f);
            Assert.Less(LandingMeshDocVertices(viewTriple, 4, "landing-rails").Max(v => v.x), 0.2f);
        }

        static StationSessionDocument ProjectJsonStation(string name, JArray cells, JArray modules) {
            var save = new JObject {
                ["format"] = "metro-save",
                ["version"] = 1,
                ["static"] = new JObject {
                    ["name"] = name,
                    ["seed"] = 17,
                    ["storeyHeight"] = 5,
                    ["cells"] = cells,
                    ["modules"] = modules,
                    ["lines"] = new JArray(),
                },
            };
            var read = StationDocumentReader.Read(save.ToString(), StationSource.None);
            Assert.IsNotNull(read.Document, "Expected valid test save");
            return StationSessionProjection.Document(read.Document, read.Index);
        }

        static void AddSolidRect(JArray cells, int x0, int x1, int y0, int y1, int z) {
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) {
                    cells.Add(new JObject { ["x"] = x, ["y"] = y, ["z"] = z, ["fill"] = "solid" });
                }
            }
        }

        static JObject BareExitJson(string id, int x, int y, int z, string name, double inRate) => new JObject {
            ["id"] = id, ["type"] = "exit", ["x"] = x, ["y"] = y, ["z"] = z,
            ["rot"] = 0, ["w"] = 1, ["d"] = 1,
            ["cfg"] = new JObject { ["name"] = name, ["headHouse"] = false, ["open"] = true, ["inRate"] = inRate },
        };

        static StationDayData AlwaysOpenDay() => new StationDayData(
            new DaySpan(0, StationClock.ServiceLatest),
            new PeakSpans(new DaySpan(6 * 3600, 10 * 3600), new DaySpan(17 * 3600, 20 * 3600)),
            new DayDemand(new DemandKnobs(1.0, 0.78, 1), DemandKnobs.DefaultOffday),
            new SimCalendar(new SimDate(2026, 1, 1), Array.Empty<string>()));

        [Test]
        public void PassengersRouteAndWalkAcrossAlignedMiddleStairPlatformsInBothSparseAndLegacyModes() {
            // Isolated origin island (z = 5, y ∈ [-3, 0], Exit A -> Stair A) and destination island
            // (z = 10, y ∈ [-3, 0], Stair B -> Exit B) connected ONLY via a scissor pair's joined z = 7.5 middle landing.
            var cells = new JArray();
            AddSolidRect(cells, -1, 1, -3, 0, 5);   // origin island feeding Stair A bottom only
            AddSolidRect(cells, 0, 1, 8, 9, 10);    // isolated dead-end stub at Stair A top
            AddSolidRect(cells, 2, 3, 8, 9, 5);     // isolated dead-end stub at Stair B bottom
            AddSolidRect(cells, 2, 4, -3, 0, 10);   // destination island fed by Stair B top only

            var front = MultiRunStairJson("front", 0, 0, 5, rot: 0, style: "centerForward", paletteWidth: 1.36);
            var back = MultiRunStairJson("back", 3, 8, 5, rot: 2, style: "centerForward", paletteWidth: 1.36);
            var exitA = BareExitJson("exit-a", 0, -2, 5, "A", 3600);
            var exitB = BareExitJson("exit-b", 3, -2, 10, "B", 0);

            var doc = ProjectJsonStation("joined-middle-walk", cells, new JArray { front, back, exitA, exitB });
            var walkOpts = new StationWalkGraphOptions { IncludeGround = false };
            var built = StationWalkGraphBuilder.Build(doc, walkOpts);
            var ws = StationWalkGraphBuilder.BuildWorkspace(doc, walkOpts);
            Assert.AreEqual(built.NodeCount, ws.Graph.NodeCount, "builder and workspace emit identical node counts");
            Assert.AreEqual(built.Servers.Count, ws.Graph.Servers.Count, "builder and workspace emit identical server counts");

            Assert.IsTrue(ws.Graph.TryNode(0, -2, 5, out int startNode));
            Assert.IsTrue(ws.Graph.TryNode(3, -2, 10, out int goalNode));
            Assert.IsTrue(ws.Graph.TryNodeHalf(0, 4, 15, out int landingA0), "Stair A half-storey landing node exists");
            Assert.IsTrue(ws.Graph.TryNodeHalf(2, 4, 15, out int landingB0), "Stair B half-storey landing node exists");
            Assert.AreEqual(landingA0, StationServiceRuntime.NearestNode(ws.Graph, 0.5, 4.5, 8.5), "NearestNode resolves Stair A half-storey landing");
            Assert.AreEqual(landingB0, StationServiceRuntime.NearestNode(ws.Graph, 2.5, 4.5, 8.5), "NearestNode resolves Stair B half-storey landing");

            // 1. A* planner finds the route crossing the joined z = 7.5 middle landing.
            var route = new StationRoutePlanner(ws.Graph).Search(startNode, goalNode, StationRouteNeeds.Walking);
            Assert.IsTrue(route.Found, "A* must find a route across the joined middle platform");
            var midNodes = route.Nodes.Where(n => Math.Abs(ws.Graph.NodeZ[n] - 8.5) < 1e-6).ToArray();
            Assert.IsTrue(midNodes.Any(n => ws.Graph.NodeX[n] < 2.0), "route steps onto Stair A middle platform");
            Assert.IsTrue(midNodes.Any(n => ws.Graph.NodeX[n] >= 2.0), "route crosses onto Stair B middle platform");

            // 2. Sparse topology confirms exact reachability across the joined middle landing.
            var topo = StationSparseTopology.Build(ws.Graph, 17, null, null, out _);
            Assert.IsTrue(topo.CanReach(startNode, goalNode, false), "SparseTopology must reach Exit B across the joined middle landing");

            // 3. Live StationSimulationSession in BOTH Sparse and Legacy modes walks real passengers across.
            foreach (var mode in new[] { StationRoutingMode.Sparse, StationRoutingMode.Legacy }) {
                var session = new StationSimulationSession(new StationSessionSetup {
                    Document = doc,
                    Day = AlwaysOpenDay(),
                    Seed = 42,
                    StartSimTime = 8 * 3600,
                    StartPlaying = true,
                    WalkOptions = walkOpts,
                    Services = new StationServiceOptions { RoutingMode = mode },
                });
                bool sawLandingA = false, sawLandingB = false, sawDestIsland = false;
                for (int t = 0; t < 120; t++) {
                    session.Advance(1.0);
                    var pax = session.PassengerFrames();
                    for (int i = 0; i < pax.Length; i++) {
                        var p = pax[i];
                        if (Math.Abs(p.Z - 8.5) < 0.05) {
                            if (p.X < 2.0) sawLandingA = true;
                            if (p.X >= 2.0) sawLandingB = true;
                        }
                        if (Math.Abs(p.Z - 11.0) < 0.05 && p.X >= 2.0 && p.Y <= 0.0) sawDestIsland = true;
                    }
                }
                Assert.IsTrue(sawLandingA, mode + ": live passengers must walk onto Stair A's middle platform");
                Assert.IsTrue(sawLandingB, mode + ": live passengers must cross onto Stair B's middle platform");
                Assert.IsTrue(sawDestIsland, mode + ": live passengers must climb Stair B onto the destination island");
                Assert.Greater(session.Services.Exited, 0, mode + ": live passengers must complete the trip to Exit B");
                // Only the ~3% step-free cohort (who cannot use stairs without a lift) may be marked stuck at spawn.
                Assert.LessOrEqual(session.Services.Stuck, Math.Max(4, session.Services.Spawned / 8),
                    mode + ": non-step-free passengers must not get stuck on half-storey middle platforms");
            }

            // 4. Incremental StageCellDelta: placing Stair B next to Stair A opens the seam, removing it closes it again.
            var docOnlyA = ProjectJsonStation("only-a", cells, new JArray { front, exitA, exitB });
            var wsA = StationWalkGraphBuilder.BuildWorkspace(docOnlyA, walkOpts);
            Assert.IsTrue(wsA.Graph.TryNode(0, -2, 5, out int startA));
            Assert.IsTrue(wsA.Graph.TryNode(3, -2, 10, out int goalA));
            Assert.IsFalse(wsA.Graph.CanReach(startA, goalA, false), "Exit B is unreachable before Stair B is placed");

            var addDelta = new StationSessionDelta();
            addDelta.ChangedModules.Add(doc.Modules.First(m => m.Id == "back"));
            var stagedAdd = wsA.StageCellDelta(doc, addDelta);
            Assert.IsTrue(stagedAdd.Graph.TryNode(0, -2, 5, out int startAdd));
            Assert.IsTrue(stagedAdd.Graph.TryNode(3, -2, 10, out int goalAdd));
            Assert.AreEqual(ws.Graph.NodeCount, stagedAdd.Graph.NodeCount, "incremental add matches full NodeCount");
            Assert.IsTrue(stagedAdd.Graph.CanReach(startAdd, goalAdd, false), "adding Stair B opens the middle-landing seam");
            Assert.IsTrue(new StationRoutePlanner(stagedAdd.Graph).Search(startAdd, goalAdd, StationRouteNeeds.Walking).Found);

            var rmDelta = new StationSessionDelta();
            rmDelta.RemovedModules.Add("back");
            var stagedRm = stagedAdd.Workspace.StageCellDelta(docOnlyA, rmDelta);
            Assert.IsTrue(stagedRm.Graph.TryNode(0, -2, 5, out int startRm));
            Assert.IsTrue(stagedRm.Graph.TryNode(3, -2, 10, out int goalRm));
            Assert.AreEqual(wsA.Graph.NodeCount, stagedRm.Graph.NodeCount, "incremental remove matches original NodeCount");
            Assert.IsFalse(stagedRm.Graph.CanReach(startRm, goalRm, false), "removing Stair B closes the middle-landing seam");
        }

        [Test]
        public void MultiStoreyStairRoutingConnectsFirstAndThirdPlatformsIndependentlyAndBlocksHeightMismatches() {
            // 1. 3-storey centerForward (z = 5..20, platforms at 7.5, 10, 12.5, 15, 17.5):
            //    match1 (reversed, top at (1, 0, 10)) joins 1st platform (7.5),
            //    miss2 mismatches 3rd (12.0 != 12.5), match3 joins 5th (17.5).
            var cells = new JArray();
            AddSolidRect(cells, -1, 0, -1, 0, 5);   // triple bottom + origin exit
            AddSolidRect(cells, 0, 0, 24, 24, 20);  // triple top stub
            AddSolidRect(cells, 1, 1, 0, 0, 10);    // match1 top (bottom omitted so only reachable via 1st platform)
            AddSolidRect(cells, 1, 1, 15, 15, 14);  // miss2 top (bottom omitted)
            AddSolidRect(cells, 1, 1, 24, 25, 20);  // match3 top + destination exit

            var triple = MultiRunStairJson("triple", 0, 0, 5, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "triple");
            var match1 = MultiRunStairJson("m1", 1, 8, 5, rot: 2, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "single");
            var miss2 = MultiRunStairJson("m2", 1, 9, 10, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "medium", span: "single");
            var match3 = MultiRunStairJson("m3", 1, 16, 15, rot: 0, style: "centerForward", paletteWidth: 0.68, lengthId: "long", span: "single");
            var exitStart = BareExitJson("e-start", 0, -1, 5, "S", 3600);
            var exitTop3 = BareExitJson("e-top3", 1, 25, 20, "T3", 0);

            var doc = ProjectJsonStation("multi-storey-routing", cells, new JArray { triple, match1, miss2, match3, exitStart, exitTop3 });
            var walkOpts = new StationWalkGraphOptions { IncludeGround = false };
            var graph = StationWalkGraphBuilder.BuildWorkspace(doc, walkOpts).Graph;
            var planner = new StationRoutePlanner(graph);
            var topo = StationSparseTopology.Build(graph, 19, null, null, out _);

            Assert.IsTrue(graph.TryNode(0, -1, 5, out int nOrigin));
            Assert.IsTrue(graph.TryNode(1, 0, 10, out int nTop1));
            Assert.IsTrue(graph.TryNode(1, 15, 14, out int nTop2));
            Assert.IsTrue(graph.TryNode(1, 24, 20, out int nTop3));

            var r1 = planner.Search(nOrigin, nTop1, StationRouteNeeds.Walking);
            Assert.IsTrue(r1.Found && r1.Nodes.Any(n => Math.Abs(graph.NodeZ[n] - 8.5) < 1e-6 && graph.NodeX[n] > 1.0),
                "routes across 1st platform (z = 7.5) to match1");
            Assert.IsTrue(topo.CanReach(nOrigin, nTop1, false));

            Assert.IsFalse(planner.Search(nOrigin, nTop2, StationRouteNeeds.Walking).Found,
                "height-mismatched 2nd platform (z = 12.0 vs 12.5) must be unreachable");
            Assert.IsFalse(topo.CanReach(nOrigin, nTop2, false));

            var r3 = planner.Search(nOrigin, nTop3, StationRouteNeeds.Walking);
            Assert.IsTrue(r3.Found && r3.Nodes.Any(n => Math.Abs(graph.NodeZ[n] - 18.5) < 1e-6 && graph.NodeX[n] > 1.0),
                "routes across 3rd platform (z = 17.5) to match3");
            Assert.IsTrue(topo.CanReach(nOrigin, nTop3, false));

            // Live sparse session walks real passengers up triple, across the 3rd platform (z = 17.5 -> nodeZ 18.5), onto match3.
            var session = new StationSimulationSession(new StationSessionSetup {
                Document = doc,
                Day = AlwaysOpenDay(),
                Seed = 77,
                StartSimTime = 8 * 3600,
                StartPlaying = true,
                WalkOptions = walkOpts,
                Services = new StationServiceOptions { RoutingMode = StationRoutingMode.Sparse },
            });
            bool sawThirdPlatform = false, sawTop3 = false;
            for (int t = 0; t < 180; t++) {
                session.Advance(1.0);
                var pax = session.PassengerFrames();
                for (int i = 0; i < pax.Length; i++) {
                    if (Math.Abs(pax[i].Z - 18.5) < 0.05 && pax[i].X >= 1.0) sawThirdPlatform = true;
                    if (Math.Abs(pax[i].Z - 21.0) < 0.05 && pax[i].X >= 1.0 && pax[i].Y >= 24.0) sawTop3 = true;
                }
            }
            Assert.IsTrue(sawThirdPlatform, "live sparse passengers cross 3rd platform of multi-storey stair");
            Assert.IsTrue(sawTop3, "live sparse passengers reach match3 upper floor via 3rd platform");
            Assert.Greater(session.Services.Exited, 0, "live sparse passengers complete the trip via the 3rd platform");
            Assert.LessOrEqual(session.Services.Stuck, Math.Max(6, session.Services.Spawned / 8));

            // 2. Partial overlap (left90 2×2 landing y ∈ [0, 2] + centerForward 1×2 landing y ∈ [1, 2] at z = 7.5):
            //    routes strictly across joined row y = 1.
            var pCells = new JArray();
            AddSolidRect(pCells, 5, 6, -4, -4, 5);
            AddSolidRect(pCells, 7, 8, 5, 5, 10);
            var pDoc = ProjectJsonStation("partial-overlap-routing", pCells, new JArray {
                MultiRunStairJson("t90l", 6, -4, 5, rot: 0, style: "left90", paletteWidth: 1.36),
                MultiRunStairJson("cfs", 7, -3, 5, rot: 0, style: "centerForward", paletteWidth: 1.36),
            });
            var pGraph = StationWalkGraphBuilder.BuildWorkspace(pDoc, walkOpts).Graph;
            Assert.IsTrue(pGraph.TryNode(6, -4, 5, out int pFrom));
            Assert.IsTrue(pGraph.TryNode(7, 5, 10, out int pTo));
            Assert.IsTrue(pGraph.TryNodeHalf(6, 1, 15, out int pMidA));
            Assert.IsTrue(pGraph.TryNodeHalf(7, 1, 15, out int pMidB));
            var pRoute = new StationRoutePlanner(pGraph).Search(pFrom, pTo, StationRouteNeeds.Walking);
            Assert.IsTrue(pRoute.Found, "partial overlap routes across joined row y = 1");
            Assert.IsTrue(pRoute.Nodes.Contains(pMidA) && pRoute.Nodes.Contains(pMidB),
                "partial overlap crosses strictly through joined cells (6,1,7.5) -> (7,1,7.5)");
        }
    }
}
