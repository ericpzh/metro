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
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

namespace Metro.EditModeTests {
    /// <summary>
    /// Packet C3's missing rolling stock: the generic player now draws one promoted
    /// consist per (line, track) the committed document runs, derives its berth from
    /// the document's own track records (never a hard-coded world position), places
    /// the cars on the source's own cadence, and drives only the platform-side door
    /// bank from the published <see cref="StationTrainFrame"/>.
    ///
    /// The Zoo world is built once for the class; the per-test reset applies a
    /// `Phase.None` frame, which is exactly the session's restart state (every
    /// consist back on its berth with the doors shut).
    /// </summary>
    public sealed class TrainConsistViewTests {
        const string ZooPath = "Assets/StationDesigner/Demos/zoo.metro.json";

        static GameObject root;
        static StationDocument zooDocument;
        static StationReadResult zooRead;
        static TrainCatalogue catalogue;
        static TrainConsistRenderer zooRenderer;
        static StationWorldView zooWorld;

        [OneTimeSetUp]
        public void OneTimeSetUp() {
            catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue, "the train catalogue asset is missing: " + TrainCatalogue.AssetPath);
            zooRead = StationDocumentReader.ReadFile(ZooPath);
            zooDocument = zooRead.Document;
            root = new GameObject("TrainConsistViewTests");
            zooRenderer = new TrainConsistRenderer();
            zooWorld = new StationWorldView(root.transform, "trains zoo",
                new IStationViewRenderer[] { zooRenderer }, ZooAssets());
            zooWorld.Build(zooDocument, zooRead.Index);
            zooWorld.Activate();
        }

        [OneTimeTearDown]
        public void OneTimeTearDown() {
            zooWorld?.Dispose();
            zooWorld = null;
            zooRenderer = null;
            if (root != null) UnityEngine.Object.DestroyImmediate(root);
            root = null;
            StationRenderers.Clear();
            StationFrameSinks.Clear();
        }

        /// <summary>Every test starts from the restart pose: both consists on their berths, doors shut.</summary>
        [SetUp]
        public void ResetPose() {
            zooRenderer.Apply(Frame(false,
                Train("5|track-1", TrainPhase.None, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
        }

        /* ------------------------------------------------------------- fixtures */

        static StationViewAssets ZooAssets() => new StationViewAssets { TrainCatalogue = catalogue };

        static TrainConsistView Consist(string trainId) {
            Assert.IsTrue(zooRenderer.TryGetConsist(trainId, out var view), "no consist for " + trainId);
            return view;
        }

        static StationTrainFrame Train(string id, TrainPhase phase, double seconds, double door, int sequence = 1) {
            var parts = (id ?? "").Split('|');
            return new StationTrainFrame {
                Id = id ?? "", LineId = parts.Length > 0 ? parts[0] : "",
                TrackId = parts.Length > 1 ? parts[1] : "",
                ServiceSequence = sequence,
                Phase = phase, PhaseSeconds = seconds, DoorFraction = door,
            };
        }

        static StationMotionFrame Frame(bool playing, params StationTrainFrame[] trains) => new StationMotionFrame {
            Clock = new StationClockFrame { Playing = playing },
            Trains = trains ?? Array.Empty<StationTrainFrame>(),
            Escalators = Array.Empty<StationEscalatorFrame>(),
            Lifts = Array.Empty<StationLiftFrame>(),
            Doors = Array.Empty<StationDoorFrame>(),
            Passengers = Array.Empty<StationPassengerFrame>(),
            Gates = Array.Empty<StationGateFrame>(),
        };

        static JObject Track(string id, int x, int y, int z, int width, int depth, string line, string direction) =>
            new JObject {
                ["id"] = id, ["type"] = "track", ["x"] = x, ["y"] = y, ["z"] = z,
                ["w"] = width, ["d"] = depth, ["rot"] = 0,
                ["cfg"] = new JObject { ["line"] = line, ["dir"] = direction },
            };

        static JObject Edge(string id, int x, int y, int z, int width, string line, string direction, string trackId) =>
            new JObject {
                ["id"] = id, ["type"] = "platform-edge", ["x"] = x, ["y"] = y, ["z"] = z,
                ["w"] = width, ["rot"] = 0,
                ["cfg"] = new JObject {
                    ["line"] = line, ["dir"] = direction, ["side"] = "left",
                    ["psd"] = "full", ["from"] = trackId,
                },
            };

        static JObject Line(string id, string stock, int cars, string power, string direction) =>
            new JObject {
                ["id"] = id, ["name"] = "Line " + id, ["colour"] = "#c70541",
                ["stock"] = stock, ["cars"] = cars, ["power"] = power,
                ["direction"] = direction, ["psd"] = "full",
                ["headwayProfile"] = new JObject { ["peak"] = 150, ["offpeak"] = 240, ["late"] = 480 },
            };

        static StationReadResult ReadProbe(string name, JObject[] modules, JObject[] lines) {
            var envelope = new JObject {
                ["format"] = StationDocumentReader.SaveFormat,
                ["formatVersion"] = StationDocumentReader.SupportedVersion,
                ["savedAt"] = StationDocumentReader.FixedSavedAt,
                ["name"] = name, ["city"] = "guangzhou", ["seed"] = 7,
                ["levelBase"] = 0, ["storeyHeight"] = 5,
                ["static"] = new JObject {
                    ["cells"] = new JArray(),
                    ["modules"] = new JArray(modules),
                    ["lines"] = new JArray(lines),
                },
            };
            return StationDocumentReader.Read(envelope.ToString(Formatting.None), new StationSource("test:" + name, ""));
        }

        /// <summary>A one-line, one-track station with no platform (a pure geometry probe).</summary>
        static StationReadResult ReadSingleTrack(string lineId, string stock, int cars, string power, string direction,
            int trackY) => ReadProbe("train probe " + lineId,
            new[] {
                Track("track-1", 0, trackY, 0, 10, 3, lineId, direction),
                Edge("edge-1", 0, trackY + 3, 0, 10, lineId, direction, "track-1"),
            },
            new[] { Line(lineId, stock, cars, power, direction) });

        /* ------------------------------------------------------------- tests */

        [Test]
        public void EveryZooServiceTrackHasAConsistWithTheCatalogueCarsAndScale() {
            Assert.AreEqual(1, zooDocument.LineCount, "Zoo lines");
            Assert.AreEqual(2, zooRenderer.Consists.Count, "one consist per service track (track-1, track-5)");
            var key = TrainFormations.Select("L", 6, "third-rail", catalogue);
            Assert.AreEqual("L.6.third-rail@zoo", key, "Zoo's promoted livery variant");
            Assert.IsTrue(catalogue.TryGet(key, out var entry), "the promoted Zoo formation is in the catalogue");
            foreach (var trainId in new[] { "5|track-1", "5|track-5" }) {
                var view = Consist(trainId);
                Assert.AreEqual(key, view.FormationKey, trainId);
                Assert.AreEqual(entry.prefabPath, view.PrefabPath, trainId);
                Assert.AreEqual(entry.cars, view.Cars, "the catalogue's car count");
                Assert.AreEqual(6, view.Cars, trainId + " is a six-car set");
                Assert.AreEqual(entry.bakedScale, view.Scale, 1e-4f, trainId + " keeps the promoted scale");
                Assert.AreEqual(.98f, view.Scale, 1e-4f, trainId + " bakes Line 5's 0.98");
                // The wrapper stays unscaled; the promoted prefab's own Consist node
                // carries the authored model scale.
                Assert.AreEqual(Vector3.one, view.Root.transform.localScale, "the wrapper is never rescaled");
                var basis = view.Root.transform.Find("Unity basis");
                Assert.IsNotNull(basis, trainId + " keeps the promoted Unity basis");
                Assert.AreEqual(.98f, basis.GetChild(0).localScale.x, 1e-4f, "only the authored model scale");
            }
        }

        [TestCase("5|track-1")]
        [TestCase("5|track-5")]
        public void DriverChecksPlatformAndClosesCrewDoorBeforeDeparture(string id) {
            var view = Consist(id);
            Assert.IsTrue(view.CrewPanel != null, "leading panel survives static compaction");
            var closed = view.CrewPanel.localPosition;
            var closedRotation = view.CrewPanel.localRotation;
            var original = view.Phase;
            var seconds = view.PhaseSeconds;
            try {
                view.Phase = TrainPhase.Berth;
                view.PhaseSeconds = 0;
                view.PoseDriver(0);
                var start = view.CrewPanel.position;
                var frames = view.Root.GetComponentsInChildren<Transform>(true)
                    .Where(t => t.name.StartsWith("CrewHingeTracks", StringComparison.Ordinal)).ToArray();
                Assert.AreEqual(4, frames.Length, "both sides of both cabs have hinges");
                foreach (var mountPoint in frames) {
                    var p = mountPoint.localPosition;
                    Assert.IsTrue(frames.Any(other => Mathf.Abs(other.localPosition.x + p.x) < .002f &&
                        Mathf.Abs(other.localPosition.z - p.z) < .002f &&
                        other.localScale.x == -mountPoint.localScale.x), "mirrored cab hardware");
                }
                var housing = view.Root.transform.Find("CrewHingeTracks");
                var pins = housing.Find("CrewHingePins");
                var lever = housing.Find("CrewHingeLever");
                var mount = housing.localPosition;
                void CheckRoller() {
                    var roller = pins.InverseTransformPoint(lever.TransformPoint(Vector3.down * .098f));
                    Assert.AreEqual(0f, roller.z, .0001f, "crank roller stays in the vertical slot");
                    Assert.That(roller.y - 2.29f, Is.InRange(.04f, .075f));
                    Assert.AreEqual(mount, housing.localPosition);
                }
                CheckRoller();
                // Stage 1-2: driver gets up and walks to the door while the leaf stays shut.
                view.PhaseSeconds = .25 * StationSimConstants.TrainBerthHold;
                view.PoseDriver(0f);
                CheckRoller();
                Assert.Greater(view.DriverGait, 0f, "driver walks toward cab door");
                Assert.Less(Vector3.Distance(closed, view.CrewPanel.localPosition), .0001f, "door stays shut until driver arrives");
                Assert.Less(view.DriverDoorTime, 0f);
                // Stage 3: driver stops facing the door and reaches out to unseat and swing it open.
                view.PhaseSeconds = .48 * StationSimConstants.TrainBerthHold;
                view.PoseDriver(0f);
                CheckRoller();
                var travel = view.Root.transform.InverseTransformVector(view.CrewPanel.position - start);
                float side = (view.DoorBankMask & 1) != 0 ? 1f : -1f;
                Assert.AreEqual(-side * (view.DriverExpress ? .065f : .04f) * view.Scale, travel.z, .0001f);
                Assert.AreEqual(0f, travel.x, .0001f);
                Assert.Less(Quaternion.Angle(closedRotation, view.CrewPanel.localRotation), .01f);
                Assert.GreaterOrEqual(view.DriverDoorTime, 0f, "driver manually reaches for door while unseating");
                Assert.AreEqual(0f, view.DriverGait, 1e-4f);
                // Stage 4: door is open and driver walks out onto the platform.
                view.PhaseSeconds = .81 * StationSimConstants.TrainBerthHold;
                view.PoseDriver(0f);
                CheckRoller();
                Assert.Greater(view.DriverGait, 0f);
                Assert.Greater(Vector3.Distance(closed, view.CrewPanel.localPosition), .1f);
                Assert.AreEqual(90f, Quaternion.Angle(closedRotation, view.CrewPanel.localRotation), .01f);
                foreach (var phase in new[] { TrainPhase.Opening, TrainPhase.Dwell, TrainPhase.Closing }) {
                    view.Phase = phase;
                    view.PhaseSeconds = 0;
                    view.PoseDriver(0);
                    Assert.AreEqual(90f, Quaternion.Angle(closedRotation, view.CrewPanel.localRotation), .01f);
                    Assert.Greater(view.DriverPosition.z * ((view.DoorBankMask & 1) != 0 ? 1 : -1), 1.5f);
                    Assert.AreEqual(0f, view.DriverGait);
                    Assert.Less(Mathf.Cos((90f - view.DriverYaw) * Mathf.Deg2Rad), -.99f);
                }
                // Reverse: walk back in -> interact to close door -> walk back to seat -> sit down -> ready pause before launch.
                view.Phase = TrainPhase.Hold;
                double returnDur = StationSimConstants.TrainDepartHold * TrainConsistView.CrewReturnShare;
                view.PhaseSeconds = .19 * returnDur;
                view.PoseDriver(0f);
                Assert.Greater(view.DriverGait, 0f, "driver walks back into cab");
                Assert.AreEqual(90f, Quaternion.Angle(closedRotation, view.CrewPanel.localRotation), .01f);
                view.PhaseSeconds = .48 * returnDur;
                view.PoseDriver(0f);
                Assert.GreaterOrEqual(view.DriverDoorTime, 0f, "driver manually interacts to close door");
                view.PhaseSeconds = .75 * returnDur;
                view.PoseDriver(0f);
                Assert.Less(Vector3.Distance(closed, view.CrewPanel.localPosition), .0001f, "door closes before walking back to seat");
                Assert.Greater(view.DriverGait, 0f, "driver walks back to seat");
                view.PhaseSeconds = returnDur;
                view.PoseDriver(0f);
                Assert.AreEqual(0f, view.DriverRise, "driver seated before pre-departure pause");
                view.PhaseSeconds = StationSimConstants.TrainDepartHold;
                view.PoseDriver(0);
                CheckRoller();
                Assert.Less(Vector3.Distance(closed, view.CrewPanel.localPosition), .0001f);
                Assert.Less(Quaternion.Angle(closedRotation, view.CrewPanel.localRotation), .01f);
                Assert.AreEqual(
                    view.DriverSeatLocalPos + new Vector3(TrainConsistView.CrewSeatForward * view.Scale, 0f, 0f),
                    view.DriverPosition);
                Assert.AreEqual(0f, view.DriverRise);
                Assert.Less(view.DriverDoorTime, 0f);
            } finally {
                view.Phase = original;
                view.PhaseSeconds = seconds;
                view.PoseDriver(0);
            }
        }

        [Test]
        public void CarsSitOnTheDerivedTrackAndAtTheAuthoredBerth() {
            var view = Consist("5|track-1");
            // World.computeLineAnchors for track-1 (x 17, y −4, z −20, w 101, d 3,
            // rot 0, dir up): berth at the run centre, the bed centre across, and the
            // rail surface `track.z + 1 − CABIN_FLOOR_Z · scale`.
            Assert.AreEqual(67.5f, view.Berth.DocumentPosition.x, 1e-2f, "berth x");
            Assert.AreEqual(-2.5f, view.Berth.DocumentPosition.y, 1e-2f, "berth plan y (bed centre)");
            Assert.AreEqual(-20f + 1f - .62f * .98f, view.Berth.DocumentPosition.z, 1e-2f, "berth elevation");
            Assert.AreEqual(1f, view.Berth.Facing.x, 1e-6f);
            Assert.AreEqual(0f, view.Berth.Facing.y, 1e-6f);
            Assert.AreEqual(1, view.Berth.DirectionSign, "track-1 runs up");
            // Zoo has a 15 m connection and a further 32 m of track at each end.
            Assert.AreEqual(50.5f + 15f + 32f, view.Berth.ApproachRun, .01f, "connected rail behind the berth");
            Assert.AreEqual(50.5f + 15f + 32f, view.Berth.DepartRun, .01f, "connected rail ahead of the berth");
            Assert.AreEqual((16.8f * 6f + 2f * TrainConsist.CabEndExtension) * .98f * .5f, view.Berth.HalfLength, .02f, "half the stock envelope");
            Assert.AreEqual(6, view.Cars, "six cars drawn");
            var centres = TrainConsistGeometry.CarCentres("L", 6, .98f);
            Assert.AreEqual(6, centres.Length);
            Assert.AreEqual(-41.16f, centres[0], 1e-2f, "car 0 is the trailing cab");
            Assert.AreEqual(41.16f, centres[5], 1e-2f, "car 5 is the leading cab");
            for (int i = 0; i < view.Cars; i++) {
                var car = view.CarViews[i];
                Assert.AreEqual(view.Berth.DocumentPosition.x + centres[i], car.DocumentPosition.x, 1e-2f,
                    "car " + i + " centre sits on the source cadence");
                Assert.AreEqual(view.Berth.DocumentPosition.y, car.DocumentPosition.y, 1e-2f,
                    "car " + i + " is centred across the track bed");
                Assert.AreEqual(view.Berth.DocumentPosition.z, car.DocumentPosition.z, 1e-2f,
                    "car " + i + " rides the rail surface");
                Assert.GreaterOrEqual(car.DocumentPosition.x, 17f, "car " + i + " is on the saved track");
                Assert.LessOrEqual(car.DocumentPosition.x, 118f, "car " + i + " is on the saved track");
                Assert.IsTrue(car.HasBounds, "car " + i + " registered its document bounds");
                Assert.IsFalse(string.IsNullOrEmpty(car.Part), "car " + i + " kept its authored part");
            }
            var down = Consist("5|track-5");
            Assert.AreEqual(-1, down.Berth.DirectionSign, "track-5 runs down");
            Assert.AreEqual(-15f + 1f - .62f * .98f, down.Berth.DocumentPosition.z, 1e-2f, "the down platform's raise");
        }

        [Test]
        public void DoorPhaseOpensOnlyThePlatformBankOnBothTracks() {
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Dwell, 10, 1),
                Train("5|track-5", TrainPhase.Dwell, 10, 1)));
            var up = Consist("5|track-1");
            Assert.AreEqual(1, up.PlatformBank, "the up track's platform is the consist's local +z bank");
            Assert.AreEqual(1f, up.Rig.Plus, 1e-4f, "the platform bank opened");
            Assert.AreEqual(0f, up.Rig.Minus, 1e-6f, "the far bank stayed shut");
            Assert.Greater(up.Rig.Movement, .3f, "the platform leaf slid on the drawn consist");
            Assert.IsTrue(up.DoorsOpen);
            var down = Consist("5|track-5");
            Assert.AreEqual(-1, down.PlatformBank, "a down service presents its mirrored bank");
            Assert.AreEqual(1f, down.Rig.Minus, 1e-4f, "its platform (minus) bank opened");
            Assert.AreEqual(0f, down.Rig.Plus, 1e-6f, "its far bank stayed shut");
            Assert.Greater(down.Rig.Movement, .3f);
            // Both tracks' platforms are on the same side of the station, so the two
            // consists answer with mirrored local banks and neither tunnel side opens.
            Assert.AreEqual(0f, down.Rig.Plus, 1e-6f);
            // The closing phase's zero fraction shuts the platform bank again.
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Hold, 0, 0),
                Train("5|track-5", TrainPhase.Hold, 0, 0)));
            Assert.AreEqual(0f, up.Rig.Plus, 1e-6f);
            Assert.AreEqual(0f, up.Rig.Minus, 1e-6f);
            Assert.AreEqual(0f, down.Rig.Plus, 1e-6f);
            Assert.AreEqual(0f, down.Rig.Minus, 1e-6f);
            Assert.Less(up.Rig.Movement, 1e-4f, "the leaf parked exactly at its closed pose");
        }

        [Test]
        public void ApproachMovesTheConsistAndDwellHoldsTheBerth() {
            var view = Consist("5|track-1");
            var berth = view.Berth.DocumentPosition;
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Approach, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
            var start = view.DocumentPosition;
            Assert.Less(start.x, berth.x - 100f,
                "approach starts beyond the entrance end: half a consist plus the connected rail");
            Assert.AreEqual(-(view.Berth.HalfLength + view.Berth.ApproachRun), view.OffsetMetres, .01f);
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Approach, 7.5, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
            Assert.AreEqual(.5f, TrainConsistGeometry.ApproachProgress(7.5), 1e-4f);
            var midpoint = view.DocumentPosition;
            Assert.Greater(midpoint.x, start.x, "the consist moved toward the platform");
            Assert.Less(midpoint.x, berth.x, "and has not reached it yet");
            float expectedRem = (float)StationTrainPose.ApproachRemaining(0.5);
            Assert.AreEqual(berth.x - (view.Berth.HalfLength + view.Berth.ApproachRun) * expectedRem, midpoint.x, .05f);
            // The phase's last drawn frame lands exactly on the mark.
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Approach, StationSimConstants.TrainApproachSeconds - 1, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
            Assert.AreEqual(berth.x, view.DocumentPosition.x, 1e-3f, "approach ends at the berth");
            foreach (var phase in new[] { TrainPhase.Berth, TrainPhase.Opening, TrainPhase.Dwell, TrainPhase.Closing, TrainPhase.Hold }) {
                zooRenderer.Apply(Frame(true,
                    Train("5|track-1", phase, 1, 1),
                    Train("5|track-5", TrainPhase.None, 0, 0)));
                Assert.AreEqual(berth.x, view.DocumentPosition.x, 1e-4f, phase + " holds the berth");
                Assert.AreEqual(berth.y, view.DocumentPosition.y, 1e-4f, phase + " holds across");
            }
        }

        [Test]
        public void ASampleInsideTheTickIntervalMovesTheConsistBetweenTicks() {
            // RCA 14 §5.2: the published pose advances once per fixed second, but a
            // rendered frame samples between the previous and current tick targets, so
            // an approach is continuous instead of a 1 Hz jump.
            var view = Consist("5|track-1");
            var frame2 = Frame(true,
                Train("5|track-1", TrainPhase.Approach, 2, 0),
                Train("5|track-5", TrainPhase.None, 0, 0));
            var frame3 = Frame(true,
                Train("5|track-1", TrainPhase.Approach, 3, 0),
                Train("5|track-5", TrainPhase.None, 0, 0));
            zooRenderer.Apply(frame2, 1f, true);
            var atTwo = view.DocumentPosition.x;
            zooRenderer.Apply(frame3, 1f, false);
            var atThree = view.DocumentPosition.x;
            Assert.Greater(atThree, atTwo, "the approach moves toward the platform");

            zooRenderer.Apply(frame3, .25f, false);
            var inside = view.DocumentPosition.x;
            Assert.That(inside, Is.GreaterThan(atTwo).And.LessThan(atThree),
                "a frame inside the tick interval samples between the two tick poses");
            Assert.AreNotEqual(atTwo, inside, "the sample is not stuck on the previous frame");
            Assert.AreNotEqual(atThree, inside, "the sample is not the current frame's own value");

            // Re-sampling the same frame at the same fraction is the identity: a paused
            // station holds exactly the pose the player last saw.
            zooRenderer.Apply(frame3, .25f, false);
            Assert.AreEqual(inside, view.DocumentPosition.x, 1e-6f);
        }

        [Test]
        public void DepartureRunsTheTailOutOfTheConnectedRail() {
            var view = Consist("5|track-1");
            var berth = view.Berth.DocumentPosition;
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Depart, StationSimConstants.TrainDepartSeconds - 1, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
            float expected = (view.Berth.HalfLength + view.Berth.DepartRun) * view.Berth.DirectionSign;
            Assert.AreEqual(expected, view.OffsetMetres, .05f,
                "the last drawn depart frame leaves the tail on the connected rail's end");
            Assert.Greater(view.DocumentPosition.x, berth.x + 100f, "the consist pulled out");
            // Car 0 is the trailing end; it has cleared the far end of the connected
            // rail (track-1 u 116 → world x 133) at the last drawn frame.
            var tail = view.CarViews[0];
            Assert.Greater(tail.DocumentPosition.x, 133f, "the tail is past the tunnel portal");
        }

        [Test]
        public void PausedFramesHoldAndRestartReturnsToTheBerth() {
            var view = Consist("5|track-1");
            var half = Frame(true,
                Train("5|track-1", TrainPhase.Dwell, 10, .5),
                Train("5|track-5", TrainPhase.Dwell, 10, .5));
            zooRenderer.Apply(half);
            var heldPosition = view.DocumentPosition;
            float heldDoor = view.Rig.Plus;
            Assert.AreEqual(.5f, heldDoor, 1e-4f, "the half-open platform bank");
            // A paused station republishes the same frame: the pose is the identity.
            zooRenderer.Apply(half);
            Assert.AreEqual(heldPosition.x, view.DocumentPosition.x);
            Assert.AreEqual(heldPosition.y, view.DocumentPosition.y);
            Assert.AreEqual(heldPosition.z, view.DocumentPosition.z);
            Assert.AreEqual(heldDoor, view.Rig.Plus);
            // `session.Restart()` clears its actors: every consist is back on its
            // berth with the doors shut and no residual offset.
            zooRenderer.Apply(Frame(false,
                Train("5|track-1", TrainPhase.None, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0)));
            Assert.AreEqual(TrainPhase.None, view.Phase);
            Assert.AreEqual(0f, view.OffsetMetres);
            Assert.AreEqual(view.Berth.DocumentPosition.x, view.DocumentPosition.x, 1e-5f);
            Assert.AreEqual(view.Berth.DocumentPosition.y, view.DocumentPosition.y, 1e-5f);
            Assert.AreEqual(view.Berth.DocumentPosition.z, view.DocumentPosition.z, 1e-5f);
            Assert.AreEqual(0f, view.Rig.Plus, 1e-6f);
            Assert.AreEqual(0f, view.Rig.Minus, 1e-6f);
        }

        [Test]
        public void OneVisibilityRootPerTrackCoversEveryPartAndUsesTheSavedTrackBand() {
            var records = zooWorld.Records.Where(record => record.Role == "trains").ToArray();
            Assert.AreEqual(2, records.Length, "one visibility root per consist (track-1, track-5)");
            foreach (var pair in new[] {
                new { TrainId = "5|track-1", Band = -20 },
                new { TrainId = "5|track-5", Band = -15 },
            }) {
                var id = "train:" + pair.TrainId;
                var record = records.FirstOrDefault(candidate => candidate.ModuleId == id);
                Assert.IsNotNull(record, id + " is registered");
                Assert.AreEqual("consist", record.Part, id + " registers the whole consist, not a car");
                Assert.IsNotNull(record.View, id + " has a live view");
                Assert.AreSame(Consist(pair.TrainId).Root, record.View, id + " covers every child part");
                Assert.IsTrue(record.HasBounds, id + " carries the saved track band");
                Assert.AreEqual(pair.Band, record.LevelMin, id + " uses the saved track storey, not child bounds");
                Assert.AreEqual(pair.Band, record.LevelMax, id);
                CollectionAssert.AreEqual(new[] { pair.Band }, record.LevelBands, id + " level membership");
                Assert.IsTrue(zooWorld.TryGetModule(id, out var picked), id + " is addressable");
                Assert.AreSame(record.View, picked.View);
                Assert.IsFalse(records.Any(candidate => candidate.ModuleId.StartsWith(id + "|", StringComparison.Ordinal)),
                    id + " does not also register each car as its own visibility target");

                // The standalone gangway roots are children of the same consist root, so
                // they hide and show with the cars instead of being left always enabled.
                var view = Consist(pair.TrainId);
                Assert.AreEqual(5, view.Gangways.Count, id + " carries five standalone gangway roots");
                foreach (var gangway in view.Gangways) {
                    Assert.IsTrue(gangway.IsChildOf(view.Root.transform),
                        id + " gangway " + gangway.name + " belongs to the registered root");
                }
                // Per-car metadata is retained outside visibility registration.
                Assert.AreEqual(6, view.Cars, id + " still reports six cars");
                foreach (var car in view.CarViews) {
                    Assert.IsTrue(car.HasBounds, id + " car " + car.Index + " keeps its measured bounds");
                    Assert.IsFalse(string.IsNullOrEmpty(car.Part), id + " car " + car.Index + " keeps its authored part");
                }
            }
        }

        [Test]
        public void CarsKeepTheAuthoredFormationLayoutInsteadOfARecentredOverride() {
            // The promoted formation writes `-car.centre` in its own `Consist` frame under
            // the 180° Unity basis; that is exactly the source cadence the source's
            // `carCentre` gives. A runtime re-write in the opposite sign would move the
            // cars against the unchanged gangways and doorway anchors.
            var view = Consist("5|track-1");
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(view.PrefabPath);
            Assert.IsNotNull(prefab, "the promoted formation prefab resolves");
            var source = UnityEngine.Object.Instantiate(prefab);
            try {
                var sourceCars = TrainConsistViews.CollectCars(source);
                var sourceGangways = TrainConsistViews.CollectGangways(source);
                Assert.AreEqual(view.Cars, sourceCars.Count, "same car set");
                Assert.AreEqual(view.Gangways.Count, sourceGangways.Count, "same gangway set");
                var centres = TrainConsistGeometry.CarCentres("L", 6, .98f);
                for (int i = 0; i < view.Cars; i++) {
                    Assert.AreEqual(sourceCars[i].localPosition.x, view.CarViews[i].Transform.localPosition.x, 1e-4f,
                        "car " + i + " keeps the prefab's authored local x");
                    Assert.AreEqual(-centres[i], sourceCars[i].localPosition.x * .98f, 0.02f,
                        "the authored layout is the source's car centre in the mirrored Consist frame");
                }
            } finally {
                UnityEngine.Object.DestroyImmediate(source);
            }
        }

        [Test]
        public void MissingFormationIsNamedAndDrawsNothing() {
            var read = ReadSingleTrack("5", "A", 2, "overhead", "up", 0);
            var empty = ScriptableObject.CreateInstance<TrainCatalogue>();
            empty.entries = Array.Empty<TrainCatalogue.Entry>();
            var renderer = new TrainConsistRenderer();
            var probeRoot = new GameObject("missing formation root");
            var world = new StationWorldView(probeRoot.transform, "missing formation",
                new IStationViewRenderer[] { renderer }, new StationViewAssets { TrainCatalogue = empty });
            try {
                world.Build(read.Document, read.Index);
                Assert.AreEqual(0, renderer.Consists.Count, "a missing formation draws nothing");
                var diagnostic = world.Unresolved.FirstOrDefault(item => item.Code == "no-formation");
                Assert.IsNotNull(diagnostic, "the missing formation is named");
                StringAssert.Contains("train:5|track-1", diagnostic.RecordId);
                StringAssert.Contains("A.2.overhead", diagnostic.Message);
                StringAssert.Contains("no box", diagnostic.Message);
                Assert.AreEqual(0, world.RoleRoot("trains").childCount, "no stand-in box was substituted");
                Assert.AreEqual(0, world.Records.Count(record => record.Role == "trains"));
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(probeRoot);
                UnityEngine.Object.DestroyImmediate(empty);
            }
        }

        [Test]
        public void StationSwitchKeepsTheNewWorldAndDropsTheOldConsists() {
            var renderer = new TrainConsistRenderer();
            var parent = new GameObject("train switch");
            StationWorldView first = null;
            StationWorldView second = null;
            var missing = ReadSingleTrack("5", "A", 2, "overhead", "up", 0);
            var empty = ScriptableObject.CreateInstance<TrainCatalogue>();
            empty.entries = Array.Empty<TrainCatalogue.Entry>();
            try {
                first = new StationWorldView(parent.transform, "first", new IStationViewRenderer[] { renderer }, ZooAssets());
                first.Build(zooDocument, zooRead.Index);
                first.Activate();
                Assert.AreEqual(2, renderer.Consists.Count, "the first world drew both Zoo consists");
                var oldConsist = renderer.Consists[0];
                Assert.IsNotNull(oldConsist.Root);
                // A station switch: the same renderer stages a new world before the
                // old one is released.
                second = new StationWorldView(parent.transform, "second",
                    new IStationViewRenderer[] { renderer }, new StationViewAssets { TrainCatalogue = empty });
                second.Build(missing.Document, missing.Index);
                second.Activate();
                Assert.AreEqual(0, renderer.Consists.Count, "the new world's state replaced the old one");
                Assert.AreEqual(0, second.Records.Count(record => record.ModuleId.StartsWith("train:", StringComparison.Ordinal)),
                    "no old consist leaked into the new world");
                first.Dispose();
                first = null;
                renderer.Release();
                Assert.AreEqual(0, renderer.Consists.Count, "releasing the old world keeps the live state");
                Assert.IsTrue(oldConsist.Root == null, "the previous world's consist was destroyed with it");
                Assert.AreEqual(0, second.Records.Count(record => record.Role == "trains"));
            } finally {
                second?.Dispose();
                first?.Dispose();
                UnityEngine.Object.DestroyImmediate(parent);
                UnityEngine.Object.DestroyImmediate(empty);
            }
        }

        [Test]
        public void SecondLineStockKeepsItsOwnFormationAndScale() {
            var read = ReadProbe("two line stocks",
                new[] {
                    Track("track-1", 0, 0, 0, 10, 3, "5", "up"),
                    Track("track-2", 0, 8, 0, 10, 3, "6", "down"),
                    Track("track-3", 0, 16, 0, 10, 3, "7", "up"),
                },
                new[] {
                    Line("5", "A", 2, "overhead", "up"),
                    Line("6", "L", 6, "third-rail", "down"),
                    Line("7", "B", 4, "third-rail", "up"),
                });
            var renderer = new TrainConsistRenderer();
            var probeRoot = new GameObject("two line stocks root");
            var world = new StationWorldView(probeRoot.transform, "two stocks",
                new IStationViewRenderer[] { renderer }, ZooAssets());
            try {
                world.Build(read.Document, read.Index);
                Assert.AreEqual(3, renderer.Consists.Count, "one consist per line");
                var a = renderer.Consists.First(view => view.LineId == "5");
                var l = renderer.Consists.First(view => view.LineId == "6");
                var b = renderer.Consists.First(view => view.LineId == "7");
                Assert.AreEqual("A.2.overhead", a.FormationKey);
                Assert.AreEqual(2, a.Cars);
                Assert.AreEqual(.98f, a.Scale, 1e-4f, "non-Zoo formations inherit the 5 m storey 0.98 modelScale to align with PSDs");
                Assert.AreEqual(Vector3.one, a.Root.transform.localScale, "wrapper stays unscaled");
                Assert.AreEqual(.98f, a.Root.transform.Find("Unity basis/Consist").localScale.x, 1e-4f, "Consist carries the line scale");
                Assert.AreEqual("L.6.third-rail@zoo", l.FormationKey);
                Assert.AreEqual(6, l.Cars);
                Assert.AreEqual(.98f, l.Scale, 1e-4f, "the Zoo livery keeps its 0.98 model scale");
                Assert.AreEqual(-1, l.Berth.DirectionSign, "line 6's track runs down");
                Assert.AreEqual("B.4.third-rail", b.FormationKey);
                Assert.AreEqual(4, b.Cars);
                Assert.AreEqual(.98f, b.Scale, 1e-4f, "B-stock formation also applies 0.98 onto Consist");
                Assert.AreEqual(.98f, b.Root.transform.Find("Unity basis/Consist").localScale.x, 1e-4f);
            } finally {
                world.Dispose();
                UnityEngine.Object.DestroyImmediate(probeRoot);
            }
        }

        // ------------------------------------------- the stop's door trace (plan 16 §4)

        /// <summary>
        /// One Zoo Line 5 stop driven by the **real** session through the **real** renderer,
        /// one presented frame per fixed tick, with the rig's per-event log on. The stop is
        /// the source's own choreography (approach, berth, opening, dwell, closing, hold,
        /// depart), so the assertion is the one the screenshot needed: a stop opens once and
        /// closes once, the bank facing away from the platform never moves, and a second
        /// opening can only ever belong to another consist run.
        /// </summary>
        [Test]
        public void AStopOpensOnceAndClosesOnceAndTheOtherBankStaysShut() {
            var sessionDocument = StationSessionProjection.Document(zooDocument, zooRead.Index);
            var session = new StationSimulationSession(new StationSessionSetup {
                Document = sessionDocument,
                Day = StationDayData.Default,
                Seed = 7654321,
                StartSimTime = StationClock.ReferenceBootSeconds,
                StartPlaying = true,
                Services = new StationServiceOptions { Spawn = false },
            });
            zooRenderer.LogDoorEvents = true;
            zooRenderer.ClearDoorEvents();
            try {
                var sequences = new Dictionary<string, HashSet<int>>();
                for (int tick = 0; tick < 70; tick++) {
                    Assert.AreEqual(1, session.Advance(1.0), "fixed one-second ticks");
                    zooRenderer.Apply(session.Snapshot(), 1f, tick == 0);
                    foreach (var train in session.Snapshot().Trains) {
                        if (string.IsNullOrEmpty(train.Id) || train.ServiceSequence <= 0) continue;
                        if (!sequences.TryGetValue(train.Id, out var seen)) sequences[train.Id] = seen = new HashSet<int>();
                        seen.Add(train.ServiceSequence);
                    }
                }
                var events = zooRenderer.DoorEvents;
                Assert.Greater(events.Count, 0, "the stop logged its door events");

                // Nothing the platform does not face ever moved.
                foreach (var item in events)
                    Assert.AreNotEqual("inactive-open", item.Kind,
                        item.TrainId + " opened its tunnel-side bank: " + item);

                foreach (var pair in sequences) {
                    string trainId = pair.Key;
                    Assert.IsTrue(zooRenderer.TryGetConsist(trainId, out var view), "no consist for " + trainId);
                    var opens = new List<TrainDoorEvent>();
                    var closes = new List<TrainDoorEvent>();
                    var fulls = new List<TrainDoorEvent>();
                    foreach (var item in events) {
                        if (item.TrainId != trainId) continue;
                        Assert.AreEqual(view.PlatformBank, item.Bank,
                            "a bank event always addresses the platform bank: " + item);
                        if (item.Kind == "opening") opens.Add(item);
                        else if (item.Kind == "closed") closes.Add(item);
                        else if (item.Kind == "open") fulls.Add(item);
                    }
                    // One stop per consist run: exactly one opening and one closing, and the
                    // leaves were commanded fully open in between.
                    Assert.AreEqual(pair.Value.Count, opens.Count,
                        trainId + " has one opening per consist run (" + Describe(opens) + ")");
                    Assert.AreEqual(pair.Value.Count, closes.Count,
                        trainId + " has one closing per consist run (" + Describe(closes) + ")");
                    Assert.AreEqual(opens.Count, fulls.Count, trainId + " reached fully open once per stop");
                    var openSequences = new HashSet<int>();
                    foreach (var item in opens) {
                        Assert.IsTrue(openSequences.Add(item.ServiceSequence),
                            "the same consist run opened twice: " + item);
                        Assert.IsTrue(pair.Value.Contains(item.ServiceSequence),
                            "an opening belongs to a dispatched consist run: " + item);
                    }
                    // The phase that commanded it is the opening phase, never a re-entry.
                    foreach (var item in opens)
                        Assert.AreEqual(TrainPhase.Opening, item.Phase, "an opening is the opening phase: " + item);
                    foreach (var item in closes)
                        Assert.AreEqual(TrainPhase.Hold, item.Phase,
                            "the leaves are shut by the hold, after the closing phase ramped them: " + item);
                    // The pose follows the fraction: the observed leaf's x moves by the staged slide.
                    var opened = opens[0];
                    var shut = closes[0];
                    Assert.Greater(Mathf.Abs(opened.LeafX - shut.LeafX), 0f,
                        "the doorway's leaf wrote a pose between shut and open");
                    Assert.AreEqual(0f, view.Rig.BankFraction(-view.PlatformBank), 1e-6f,
                        "the inactive bank is still shut at the end of the run");
                    Assert.GreaterOrEqual(opened.Doorway, 0, "the event names the doorway its leaf belongs to");
                    Assert.AreEqual(shut.ServiceSequence, opened.ServiceSequence,
                        "the closing belongs to the same consist run that opened");
                }
            } finally {
                zooRenderer.LogDoorEvents = false;
                zooRenderer.ClearDoorEvents();
            }
        }

        // ------------------------------------------- idle consults (plan 18 §7)

        /// <summary>
        /// 18 §7  a station opened before Play shows **no consist**. The formation is staged
        /// inactive and only an active service run may mount it; the `None` record the session
        /// still publishes in the gap between runs (which the clock and arrival forecast need)
        /// is not a train at a platform.
        /// </summary>
        [Test]
        public void AStationOpenedBeforePlayAndTheGapBetweenRunsShowNoConsist() {
            foreach (var view in zooRenderer.Consists) {
                Assert.IsFalse(view.Visible, view.TrainId + " is staged hidden before any frame");
                Assert.IsTrue(view.Root != null && !view.Root.activeSelf, view.TrainId + " root is inactive, not just unfocused");
            }
            // The paused/restart frame and an idle service record both leave it parked.
            Assert.IsFalse(zooRenderer.Apply(Frame(false,
                Train("5|track-1", TrainPhase.None, 0, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0, 0))),
                "a frame of idle services positions no consist");
            foreach (var view in zooRenderer.Consists) {
                Assert.IsFalse(view.Visible, view.TrainId + " stays hidden through an idle frame");
                Assert.AreEqual(TrainPhase.None, view.Phase);
                Assert.AreEqual(0f, view.OffsetMetres, "a parked consist sits on its berth, not at its departure");
            }
        }

        /// <summary>
        /// A level/section pass writes renderers, never root active state, so the retired
        /// consist must stay hidden through Hidden, Ghost and Base  and a second dispatch of
        /// the same service must start beyond the approach rail instead of blending out of the
        /// previous departure.
        /// </summary>
        [Test]
        public void RetiredConsistsStayHiddenThroughVisibilityAndRestartAtTheRail() {
            var view = Consist("5|track-1");
            // The production walk registers every record; the root's active state, not a
            // renderer flag, is what a level toggle must not be able to override.
            using var registry = new StationVisibilityRegistry(Shader.Find("Universal Render Pipeline/Lit"));
            var modules = new Dictionary<string, StationModuleRecord>(StringComparer.Ordinal);
            foreach (var module in zooDocument.Modules) modules[module.Id] = module;
            var grid = registry.State.Grid;
            foreach (var record in zooWorld.Records) {
                if (record?.View == null) continue;
                registry.Register(record.View.transform,
                    StationViewFeature.RoleOf(record, modules),
                    StationViewFeature.LevelsOf(record, modules, grid));
            }
            var target = registry.Targets.FirstOrDefault(candidate =>
                candidate.Root != null && candidate.Root == view.Root.transform);
            Assert.IsNotNull(target, "the consist is registered with a visibility target");
            foreach (var mode in new[] { StationDrawMode.Hidden, StationDrawMode.Ghost, StationDrawMode.Base }) {
                target.Apply(mode, null);
                Assert.IsFalse(view.Visible, mode + " must not resurrect a retired consist");
            }

            // First service: approach, so the pose is live.
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Approach, 5, 0, 3),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            Assert.IsTrue(view.Visible, "an active run mounts the consist");
            Assert.AreEqual(3, view.ServiceSequence);
            // Depart, then the true gap: the root goes away and both door banks shut.
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Depart, 5, 0, 3),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            var departed = view.DocumentPosition.x;
            Assert.IsFalse(zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.None, 0, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0, 0))), "the gap positions nothing");
            Assert.IsFalse(view.Visible, "the departed consist is retired, not left parked");
            Assert.AreEqual(0f, view.Rig.Plus, 1e-6f);
            Assert.AreEqual(0f, view.Rig.Minus, 1e-6f);
            // The next dispatch of the same service: a new sequence, its own approach pose.
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Approach, 0, 0, 4),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            Assert.IsTrue(view.Visible, "the next dispatch mounts it again");
            Assert.AreEqual(4, view.ServiceSequence, "a new consist run is its own sequence");
            Assert.AreEqual(-(view.Berth.HalfLength + view.Berth.ApproachRun), view.OffsetMetres, .01f,
                "the next train starts beyond the approach rail");
            Assert.Less(view.DocumentPosition.x, departed - 100f,
                "it never interpolates from the previous departure");
        }

        // ------------------------------------------- shared consist pose (plan 18 §8.2)

        /// <summary>
        /// 18 §8.2  the passenger runtime and the consist view must sample **one** pose. The
        /// sim's `StationTrainPose` is the shared owner (the runtime cannot reference the view
        /// assembly); this pins it against the view's own berth derivation on both Zoo tracks,
        /// position, facing, direction, runs, half length and the cabin-floor datum, so the two
        /// cannot drift apart.
        /// </summary>
        [Test]
        public void TheSimConsistPoseMatchesTheViewBerthOnEveryZooTrack() {
            var sessionDocument = StationSessionProjection.Document(zooDocument, zooRead.Index);
            var lineFact = sessionDocument.Lines.First(candidate => candidate.Id == "5");
            foreach (var trackId in new[] { "track-1", "track-5" }) {
                var view = Consist("5|" + trackId);
                Assert.IsTrue(StationTrainPose.TryBerth(sessionDocument, lineFact, true, trackId,
                    StationTrainPose.DefaultScale, out var sim, out var failure), trackId + ": " + failure);
                Assert.AreEqual((double)view.Berth.DocumentPosition.x, sim.X, 1e-3, trackId + " berth x");
                Assert.AreEqual((double)view.Berth.DocumentPosition.y, sim.Y, 1e-3, trackId + " berth y");
                Assert.AreEqual((double)view.Berth.DocumentPosition.z, sim.Z, 1e-3, trackId + " berth z");
                Assert.AreEqual((double)view.Berth.Facing.x, sim.Fx, 1e-6, trackId + " facing x");
                Assert.AreEqual((double)view.Berth.Facing.y, sim.Fy, 1e-6, trackId + " facing y");
                Assert.AreEqual(view.Berth.DirectionSign, sim.DirectionSign, trackId + " direction sign");
                Assert.AreEqual((double)view.Berth.HalfLength, sim.HalfLength, 1e-3, trackId + " half length");
                Assert.AreEqual((double)view.Berth.ApproachRun, sim.ApproachRun, 1e-3, trackId + " approach run");
                Assert.AreEqual((double)view.Berth.DepartRun, sim.DepartRun, 1e-3, trackId + " depart run");
                Assert.AreEqual((double)view.Berth.CabinFloorDocumentZ, sim.CabinFloorZ, 1e-3,
                    trackId + " cabin-floor datum");
                foreach (var phase in new[] { TrainPhase.Approach, TrainPhase.Depart, TrainPhase.Dwell }) {
                    for (double t = 0; t <= 5; t += 1) {
                        Assert.AreEqual((double)TrainConsistGeometry.OffsetMetres(phase, t, view.Berth),
                            StationTrainPose.OffsetMetres(phase, t, sim), 1e-3,
                            trackId + " " + phase + " offset at " + t + " s");
                    }
                }
            }
        }

        [Test]
        public void AllFiveRollingStocksMeasureHeadAndTailLampClustersAndSyncBeamLights() {
            Assert.IsNotNull(TrainLampRig.FindBeamShader(), "Metro/Station Train Beam shader must load from Resources/");
            Assert.IsNotNull(TrainLampRig.FindFlareShader(), "Metro/Station Train Flare shader must load from Resources/");

            var catalogue = AssetDatabase.LoadAssetAtPath<TrainCatalogue>(TrainCatalogue.AssetPath);
            Assert.IsNotNull(catalogue);
            var keys = new[] {
                "A.2.overhead",
                "B.4.third-rail",
                "C.4.overhead",
                "D.4.overhead",
                "L.6.third-rail@zoo",
            };
            foreach (var key in keys) {
                Assert.IsTrue(catalogue.TryGet(key, out var entry) && entry?.prefab != null, "missing formation " + key);
                var instance = UnityEngine.Object.Instantiate(entry.prefab);
                try {
                    var layout = TrainLampRig.Measure(instance, null);
                    Assert.IsTrue(layout.HasAnyHead, key + " must detect front headlight meshes");
                    Assert.IsTrue(layout.HasAnyTail, key + " must detect rear taillight meshes");
                    Assert.AreEqual(-layout.HeadDirX, layout.TailDirX, 0.001f, key + " head and tail cabs face opposite ends");
                    var rig = TrainLampRig.Attach(instance, layout, underground: true);
                    Assert.IsNotNull(rig, key + " must build a TrainLampRig");
                    Assert.IsTrue(rig.HasHeadBeam, key + " must resolve a front headlight beam origin");
                    Assert.IsTrue(rig.HasTailBeam, key + " must resolve a rear taillight beam origin");
                    Assert.GreaterOrEqual(rig.BeamRendererCount, 6, key + " emits dual front cones + rear tail cones");
                    Assert.GreaterOrEqual(rig.FlareRendererCount, 4, key + " emits lamp optical flares");
                } finally {
                    UnityEngine.Object.DestroyImmediate(instance);
                }
            }

            // Mounted Zoo consist publishes both head & tail world beam spotlights; retiring clears them.
            TrainBeamLights.Clear();
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Dwell, 5, 0, 10),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            Assert.AreEqual(2, TrainBeamLights.LastBeamCount, "active consist publishes front headlight + rear taillight beams");
            Assert.AreEqual(2f, Shader.GetGlobalFloat("_StationTrainBeamCount"), 0.001f);

            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.None, 0, 0, 0),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            Assert.AreEqual(0, TrainBeamLights.LastBeamCount, "retiring all consists clears world beam spotlights");
            Assert.AreEqual(0f, Shader.GetGlobalFloat("_StationTrainBeamCount"), 0.001f);
        }

        [Test]
        public void TrainCabinLightsMeasuresCeilingLightStripsAndPublishesStripArray() {
            TrainBeamLights.Clear();
            zooRenderer.Apply(Frame(true,
                Train("5|track-1", TrainPhase.Dwell, 5, 0, 10),
                Train("5|track-5", TrainPhase.None, 0, 0, 0)));
            Assert.Greater(TrainCabinLights.LastCabinCount, 0, "active consist publishes cabin light volumes");
            Assert.AreEqual((float)TrainCabinLights.LastCabinCount, Shader.GetGlobalFloat("_StationTrainCabinCount"), 0.001f);
            var strips = Shader.GetGlobalVectorArray("_StationTrainCabinStrip");
            Assert.IsNotNull(strips);
            Assert.GreaterOrEqual(strips.Length, TrainCabinLights.LastCabinCount);
            for (int i = 0; i < TrainCabinLights.LastCabinCount; i++) {
                Assert.Greater(strips[i].y, 3.0f, "cabin " + i + " publishes ceiling strip half-length");
                Assert.Greater(strips[i].w, 0.45f, "cabin " + i + " publishes lateral ceiling strip half-spacing");
            }
            TrainBeamLights.Clear();
            Assert.AreEqual(0, TrainCabinLights.LastCabinCount);
        }

        [Test]
        public void GpuTrainHeadlightAndTaillightBeamsIlluminateDarkTunnel() {
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
            var cells = new List<JObject>();
            // Build an enclosed dark underground tunnel (z = -10.. -5, x = -20..50, y = -3..3) with zero ceiling lights.
            for (int x = -20; x <= 50; x++) {
                for (int y = -2; y <= 2; y++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -10, ["fill"] = "solid",
                        ["finish"] = new JObject { ["top"] = "floor.concrete" },
                    });
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = y, ["z"] = -5, ["fill"] = "solid",
                        ["finish"] = new JObject { ["bottom"] = "floor.concrete" },
                    });
                }
                for (int z = -9; z <= -6; z++) {
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = -3, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                    });
                    cells.Add(new JObject {
                        ["x"] = x, ["y"] = 3, ["z"] = z, ["fill"] = "solid",
                        ["finish"] = new JObject { ["n"] = "floor.concrete", ["s"] = "floor.concrete", ["e"] = "floor.concrete", ["w"] = "floor.concrete" },
                    });
                }
            }
            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU train beam tunnel";
            staticObj["city"] = "guangzhou";
            staticObj["levelBase"] = 0;
            staticObj["storeyHeight"] = 5;
            staticObj["cells"] = new JArray(cells);
            staticObj["modules"] = new JArray {
                Track("track-tunnel", -18, -1, -10, 66, 3, "11", "up"),
            };
            staticObj["lines"] = new JArray {
                new JObject { ["id"] = "11", ["name"] = "11号线", ["colour"] = "#c99700", ["stock"] = "A", ["cars"] = 2, ["power"] = "overhead", ["direction"] = "up" },
            };
            staticObj["roads"] = new JArray();
            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-train-beam", ""));
            var root = new GameObject("gpu train beam world");
            var camGo = new GameObject("gpu train beam camera", typeof(Camera));
            var camera = camGo.GetComponent<Camera>();
            var assets = new StationViewAssets {
                TrainCatalogue = catalogue,
                Catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(RuntimeCatalogue.AssetPath),
                Shader = Shader.Find("Universal Render Pipeline/Lit"),
            };
            var outDir = Path.Combine(RepoRoot(), ".preview/unity/train-beam-review");
            Directory.CreateDirectory(outDir);

            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(1280, 720, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(camera);
                camera.allowHDR = false;
                camera.allowMSAA = false;
                camera.nearClipPlane = 0.1f;
                camera.farClipPlane = 300f;

                var trainRenderer = new TrainConsistRenderer();
                using var world = new StationWorldView(root.transform, "gpu-train-beam",
                    new IStationViewRenderer[] {
                        new StationCellRenderer(),
                        new StationStreetModuleRenderer(),
                        new StationStructureModuleRenderer(),
                        new StationEquipmentModuleRenderer(),
                        trainRenderer,
                    }, assets);
                world.Build(read.Document, read.Index);
                world.Activate();

                trainRenderer.Apply(Frame(true, Train("11|track-tunnel", TrainPhase.Dwell, 5, 0, 1)));
                Assert.IsTrue(trainRenderer.TryGetConsist("11|track-tunnel", out var consist));
                Assert.IsNotNull(consist.LampRig);

                using var reflections = new StationFixtureReflections();
                reflections.Sync(read.Index, -10, visible: true);

                var xform = consist.Root.transform;
                var headNoseWS = xform.TransformPoint(consist.LampRig.HeadLocalOrigin);
                var headDirWS = xform.TransformDirection(consist.LampRig.HeadLocalDir).normalized;
                var tailNoseWS = xform.TransformPoint(consist.LampRig.TailLocalOrigin);
                var tailDirWS = xform.TransformDirection(consist.LampRig.TailLocalDir).normalized;
                var sideWS = Vector3.Cross(Vector3.up, headDirWS).normalized;

                // 1. Oncoming front cab inside dark tunnel (matching real Guangzhou tunnel photo).
                var frontCamPos = headNoseWS + headDirWS * 12.5f + sideWS * 1.45f + Vector3.up * 0.45f;
                var frontTarget = headNoseWS + Vector3.up * 0.35f;
                TrainBeamLights.Sync(trainRenderer, trainRenderer.Consists, camera, true);
                RenderTrainPng(camera, rt, readback, frontCamPos, frontTarget, 48f,
                    Path.Combine(outDir, "train-front-tunnel-oncoming.png"));
                float litTunnelWall = SampleMeanLuma(readback, 60, 260, 220, 520);

                // 2. Oblique 45-degree side-elevated angle (matching close-up tunnel cab review).
                var obliqueCamPos = headNoseWS + headDirWS * 6.8f - sideWS * 2.15f + Vector3.up * 1.45f;
                var obliqueTarget = headNoseWS + headDirWS * 1.6f + Vector3.up * 0.20f;
                RenderTrainPng(camera, rt, readback, obliqueCamPos, obliqueTarget, 48f,
                    Path.Combine(outDir, "train-front-tunnel-oblique.png"));

                // 3. 3/4 wide tunnel view looking down the headlight cone ahead of the cab.
                var wideCamPos = headNoseWS - headDirWS * 2.0f + sideWS * 2.15f + Vector3.up * 1.55f;
                var wideTarget = headNoseWS + headDirWS * 16.0f - Vector3.up * 0.3f;
                RenderTrainPng(camera, rt, readback, wideCamPos, wideTarget, 58f,
                    Path.Combine(outDir, "train-front-tunnel-cone-wide.png"));

                // 4. Departing rear cab showing subtle red taillights & restrained red tunnel glow.
                var rearCamPos = tailNoseWS + tailDirWS * 8.5f - sideWS * 1.5f + Vector3.up * 0.55f;
                var rearTarget = tailNoseWS + Vector3.up * 0.35f;
                RenderTrainPng(camera, rt, readback, rearCamPos, rearTarget, 48f,
                    Path.Combine(outDir, "train-rear-tunnel-taillights.png"));
                float rearWallRed = SampleMeanRed(readback, 980, 1220, 180, 480);

                // 5. Compare identical oncoming front tunnel shot with beam rig + world lights disabled.
                consist.LampRig.Root.SetActive(false);
                TrainBeamLights.Clear();
                RenderTrainPng(camera, rt, readback, frontCamPos, frontTarget, 48f,
                    Path.Combine(outDir, "train-front-tunnel-beams-off.png"));
                float darkTunnelWall = SampleMeanLuma(readback, 60, 260, 220, 520);

                Assert.Greater(litTunnelWall, darkTunnelWall + 14f,
                    "front headlight beam must dramatically illuminate the dark tunnel wall (" + litTunnelWall + " vs " + darkTunnelWall + ")");
                Assert.Greater(rearWallRed, 14f,
                    "rear red taillight beam must cast visible subtle crimson glow behind the cab (red=" + rearWallRed + ")");
                Assert.Less(rearWallRed, 120f,
                    "rear red taillight glow must stay subtle rather than flooding the tunnel wall (red=" + rearWallRed + ")");

                reflections.Hide();
            } finally {
                TrainBeamLights.Clear();
                rt.Release();
                UnityEngine.Object.DestroyImmediate(rt);
                UnityEngine.Object.DestroyImmediate(readback);
                UnityEngine.Object.DestroyImmediate(root);
                UnityEngine.Object.DestroyImmediate(camGo);
                foreach (var light in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
                    if (light.name == StationRenderRig.KeyLightName || light.name == StationRenderRig.FillLightName)
                        UnityEngine.Object.DestroyImmediate(light.gameObject);
                }
            }
        }

        [Test]
        public void TrainInteriorCabinLiningPreservesDoubleSidedCullingAcrossAllStocksAndRendersSolidly() {
            var stocksChecked = new HashSet<string>(StringComparer.Ordinal);
            foreach (var stock in new[] { "A", "B", "C", "L", "D" }) {
                var raw = catalogue.Entries.FirstOrDefault(e => e != null &&
                    string.Equals(e.stock, stock, StringComparison.Ordinal));
                Assert.IsNotNull(raw, "TrainCatalogue must contain a promoted entry for stock " + stock);
                Assert.IsTrue(catalogue.TryGet(raw.key, ModelDetailTier.High, out var entry) && entry?.prefab != null,
                    "TrainCatalogue must load High-tier formation prefab for stock " + stock);
                var inst = UnityEngine.Object.Instantiate(entry.prefab);
                try {
                    var renderers = inst.GetComponentsInChildren<MeshRenderer>(true);
                    var sourceDoubleSided = new Dictionary<(MeshRenderer, int), (string name, string info)>();
                    foreach (var mr in renderers) {
                        var mats = mr.sharedMaterials;
                        for (int m = 0; m < mats.Length; m++) {
                            var src = mats[m];
                            if (src != null && StationCommonMaterials.IsDoubleSidedSource(src)) {
                                string info = $"shader={src.shader?.name} hasCull={src.HasProperty("_Cull")} cull={(src.HasProperty("_Cull") ? src.GetFloat("_Cull") : -1f)} hasCullMode={src.HasProperty("_CullMode")} cullMode={(src.HasProperty("_CullMode") ? src.GetFloat("_CullMode") : -1f)} dsGI={src.doubleSidedGI}";
                                sourceDoubleSided[(mr, m)] = (StationCommonMaterials.CleanMaterialName(src), info);
                            }
                        }
                    }
                    Assert.Greater(sourceDoubleSided.Count, 0, stock + ": expected double-sided source materials");

                    StationCommonMaterials.UpgradePrefabHierarchy(inst, entry.prefab.name);

                    bool sawCabinLining = false;
                    foreach (var kv in sourceDoubleSided) {
                        var mr = kv.Key.Item1;
                        int slot = kv.Key.Item2;
                        var mat = mr.sharedMaterials[slot];
                        Assert.IsNotNull(mat, $"{stock}: upgraded slot {kv.Value.name} became null");
                        if (string.Equals(kv.Value.name, "cabinLining", StringComparison.Ordinal)) sawCabinLining = true;
                        Assert.IsTrue(mat.HasProperty("_Cull"),
                            $"{stock}: upgraded double-sided material '{kv.Value.name}' ({mat.shader.name}) must expose _Cull ({kv.Value.info})");
                        Assert.AreEqual(0f, mat.GetFloat("_Cull"), 1e-4f,
                            $"{stock}: upgraded double-sided material '{kv.Value.name}' ({mat.shader.name}) lost CullMode.Off ({kv.Value.info})");
                        Assert.IsTrue(mat.doubleSidedGI,
                            $"{stock}: upgraded double-sided material '{kv.Value.name}' must keep doubleSidedGI ({kv.Value.info})");
                    }
                    Assert.IsTrue(sawCabinLining, stock + ": must audit cabinLining on promoted formation");
                    stocksChecked.Add(stock);
                } finally {
                    UnityEngine.Object.DestroyImmediate(inst);
                }
            }
            Assert.AreEqual(5, stocksChecked.Count, "all five stock classes (A/B/C/L/D) must be verified");

            // Also verify cutaway section mode preserves double-sidedness on an opaque glTF material.
            var bRaw = catalogue.Entries.First(e => e != null && e.stock == "B");
            Assert.IsTrue(catalogue.TryGet(bRaw.key, ModelDetailTier.High, out var bEntry) && bEntry?.prefab != null);
            var bInst = UnityEngine.Object.Instantiate(bEntry.prefab);
            try {
                using var registry = new StationVisibilityRegistry();
                registry.State.ActiveLevel = 0;
                registry.State.Cutaway = true;
                registry.Section = StationSectionPlane.Default.WithAnchor(new Vector3(0f, 0f, 0f)).WithOffset(0f);
                registry.SectionClipping = true;
                registry.Register(bInst.transform, StationPartRole.Train, new[] { 0 }, 0);
                registry.Apply();
                var sectionLining = bInst.GetComponentsInChildren<MeshRenderer>(true)
                    .SelectMany(r => r.sharedMaterials)
                    .FirstOrDefault(m => m != null && m.name.StartsWith("cabinLining", StringComparison.Ordinal));
                Assert.IsNotNull(sectionLining, "B formation must retain cabinLining under section clipping");
                Assert.IsTrue(sectionLining.HasProperty("_Cull"));
                Assert.AreEqual(0f, sectionLining.GetFloat("_Cull"), 1e-4f,
                    "Section clipping must preserve CullMode.Off on double-sided glTF materials");
                Assert.IsTrue(sectionLining.doubleSidedGI,
                    "Section clipping must preserve doubleSidedGI on double-sided glTF materials");
            } finally {
                UnityEngine.Object.DestroyImmediate(bInst);
            }

            // Graphics pixel proof: render inside a Type B car facing a doorway and its flanking lower
            // wall panel against a bright magenta clear colour. With cabinLining double-sided and
            // backface normals flipped, zero magenta leaks through the lower wall beside the door.
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return;
            var save = JObject.Parse(File.ReadAllText(ZooPath));
            var staticObj = (JObject)save["static"];
            staticObj["name"] = "GPU train interior lining";
            staticObj["cells"] = new JArray();
            staticObj["modules"] = new JArray {
                Track("track-b", -25, -1, 0, 50, 3, "2", "up"),
            };
            staticObj["lines"] = new JArray {
                new JObject { ["id"] = "2", ["name"] = "2号线", ["colour"] = "#00679e", ["stock"] = "B", ["cars"] = 2, ["power"] = "third-rail", ["direction"] = "up" },
            };
            staticObj["roads"] = new JArray();
            var read = StationDocumentReader.Read(save.ToString(Formatting.None), new StationSource("gpu-train-interior", ""));
            var renderRoot = new GameObject("TrainInteriorLiningProof");
            var camGo = new GameObject("TrainInteriorLiningCam", typeof(Camera));
            var cam = camGo.GetComponent<Camera>();
            var rt = new RenderTexture(640, 360, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var readback = new Texture2D(640, 360, TextureFormat.RGBA32, false, false);
            try {
                StationRenderRig.Apply(cam);
                cam.allowHDR = false;
                cam.allowMSAA = false;
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = new Color(1f, 0f, 1f, 1f);
                cam.nearClipPlane = 0.05f;
                cam.farClipPlane = 40f;

                var trainRenderer = new TrainConsistRenderer();
                using var world = new StationWorldView(renderRoot.transform, "gpu-train-interior",
                    new IStationViewRenderer[] { trainRenderer }, ZooAssets());
                world.Build(read.Document, read.Index);
                world.Activate();
                trainRenderer.Apply(Frame(true, Train("2|track-b", TrainPhase.Dwell, 5, 0, 1)));
                Assert.IsTrue(trainRenderer.TryGetConsist("2|track-b", out var consist));

                var doors = TrainConsist.DoorCentres("B", 2, consist.Scale);
                float doorX = doors.OrderBy(Mathf.Abs).First();
                var xform = consist.Root.transform;
                var camPos = xform.TransformPoint(new Vector3(doorX, 1.48f * consist.Scale, -0.35f * consist.Scale));
                var targetPos = xform.TransformPoint(new Vector3(doorX, 1.12f * consist.Scale, 1.35f * consist.Scale));

                var outDir = Path.Combine(RepoRoot(), ".preview", "unity", "train-interior-proof");
                Directory.CreateDirectory(outDir);
                RenderTrainPng(cam, rt, readback, camPos, targetPos, 58f,
                    Path.Combine(outDir, "b-interior-doorway.png"));

                // Sample the two flanking lower-wall strips left and right of the door (between door jamb and seat divider).
                // Image is 640x360; bottom-left is (0,0). Door sits near center; flanking wall strips sit at x~180..215 and x~425..460, y~115..200.
                int magentaLeft = CountMagenta(readback, 180, 215, 115, 200);
                int magentaRight = CountMagenta(readback, 425, 460, 115, 200);
                float lumaLeft = SampleMeanLuma(readback, 180, 215, 115, 200);
                float lumaRight = SampleMeanLuma(readback, 425, 460, 115, 200);
                Assert.AreEqual(0, magentaLeft, "left lower cabin wall beside doorway must not leak exterior background");
                Assert.AreEqual(0, magentaRight, "right lower cabin wall beside doorway must not leak exterior background");
                Assert.Greater(lumaLeft, 120f, "left lower cabin wall lining must render bright cream, not dark/inverted");
                Assert.Greater(lumaRight, 120f, "right lower cabin wall lining must render bright cream, not dark/inverted");

                // Also render the inter-car gangway floor joint (x = 0 in a 2-car consist) looking down
                // across the sill between cabin-floor and cabin-gangway-bridge-plate so any coplanar
                // car-end-bulkhead / cabin-gangway-frame Z-fighting would appear as a bright cream bar.
                var jointCamPos = xform.TransformPoint(new Vector3(-1.15f * consist.Scale, 1.55f * consist.Scale, -0.35f * consist.Scale));
                var jointTargetPos = xform.TransformPoint(new Vector3(0.05f * consist.Scale, 0.62f * consist.Scale, 0.48f * consist.Scale));
                RenderTrainPng(cam, rt, readback, jointCamPos, jointTargetPos, 50f,
                    Path.Combine(outDir, "b-interior-gangway.png"));
                // Verify the near and far cabin-floor strips immediately flanking the grooved bridge plate
                // (outside cabin-aisle-floor) have zero bright cream car-end-bulkhead Z-fighting pixels.
                int nearCream = CountBrightCream(readback, 220, 300, 115, 160);
                int farCream = CountBrightCream(readback, 345, 430, 165, 192);
                Assert.AreEqual(0, nearCream,
                    "near-side inter-car gangway sill must show clean cabin floor without coplanar cream bulkhead Z-fighting");
                Assert.AreEqual(0, farCream,
                    "far-side inter-car gangway sill must show clean cabin floor without coplanar cream bulkhead Z-fighting");
            } finally {
                rt.Release();
                UnityEngine.Object.DestroyImmediate(rt);
                UnityEngine.Object.DestroyImmediate(readback);
                UnityEngine.Object.DestroyImmediate(renderRoot);
                UnityEngine.Object.DestroyImmediate(camGo);
                foreach (var light in UnityEngine.Object.FindObjectsByType<Light>(FindObjectsInactive.Include)) {
                    if (light.name == StationRenderRig.KeyLightName || light.name == StationRenderRig.FillLightName)
                        UnityEngine.Object.DestroyImmediate(light.gameObject);
                }
            }
        }

        static int CountMagenta(Texture2D tex, int x0, int x1, int y0, int y1) {
            var px = tex.GetPixels32();
            int count = 0;
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    var c = px[y * tex.width + x];
                    if (c.r > 200 && c.g < 40 && c.b > 200) count++;
                }
            }
            return count;
        }

        static int CountBrightCream(Texture2D tex, int x0, int x1, int y0, int y1) {
            var px = tex.GetPixels32();
            int count = 0;
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    var c = px[y * tex.width + x];
                    if (c.r > 215 && c.g > 210 && c.b > 195 && (c.r - c.b) >= 4) count++;
                }
            }
            return count;
        }

        static string RepoRoot() {
            var dir = new DirectoryInfo(Application.dataPath);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "package.json"))) dir = dir.Parent;
            return dir != null ? dir.FullName : Directory.GetCurrentDirectory();
        }

        static void RenderTrainPng(Camera camera, RenderTexture rt, Texture2D readback,
            Vector3 position, Vector3 target, float fov, string path) {
            camera.orthographic = false;
            camera.fieldOfView = fov;
            camera.transform.SetPositionAndRotation(position, Quaternion.LookRotation((target - position).normalized, Vector3.up));
            var prevTarget = camera.targetTexture;
            var prevActive = RenderTexture.active;
            try {
                camera.targetTexture = rt;
                camera.Render();
                RenderTexture.active = rt;
                readback.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0, false);
                readback.Apply(false, false);
                File.WriteAllBytes(path, readback.EncodeToPNG());
            } finally {
                camera.targetTexture = prevTarget;
                RenderTexture.active = prevActive;
            }
        }

        static float SampleMeanLuma(Texture2D tex, int x0, int x1, int y0, int y1) {
            var px = tex.GetPixels32();
            double sum = 0; int n = 0;
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    var c = px[y * tex.width + x];
                    sum += 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
                    n++;
                }
            }
            return n > 0 ? (float)(sum / n) : 0f;
        }

        static float SampleMeanRed(Texture2D tex, int x0, int x1, int y0, int y1) {
            var px = tex.GetPixels32();
            double sum = 0; int n = 0;
            for (int y = y0; y <= y1; y++) {
                for (int x = x0; x <= x1; x++) {
                    sum += px[y * tex.width + x].r;
                    n++;
                }
            }
            return n > 0 ? (float)(sum / n) : 0f;
        }

        [Test]
        public void AsymmetricDownTrackUsesForwardEndForApproachRunAndBackEndForDepartRun() {
            // Platform track [0..40], asymmetric bridge only on the +x (forward) end [40..100].
            // A `down` (dirSign = -1) train approaches from +x (forward = 80 m) and departs toward -x (back = 20 m).
            var bridge = Track("bridge-fwd", 40, 0, 10, 60, 3, "5", "down");
            ((JObject)bridge["cfg"])["bridge"] = true;
            var read = ReadProbe("asym-down",
                new[] {
                    Track("track-down", 0, 0, 10, 40, 3, "5", "down"),
                    bridge,
                    Edge("edge-down", 0, 3, 10, 40, "5", "down", "track-down"),
                },
                new[] { Line("5", "L", 4, "third-rail", "up") });
            Assert.IsNotNull(read?.Document);
            var line = read.Document.Lines[0];
            var track = read.Index.ModulesOfType("track")[0];

            Assert.IsTrue(TrainConsistGeometry.TryBerth(read.Document, read.Index, line, track, .98f, out var viewBerth, out var viewFail), viewFail);
            Assert.AreEqual(-1, viewBerth.DirectionSign, "down track runs along -x");
            Assert.AreEqual(80f, viewBerth.ApproachRun, 1e-3f, "view approachRun uses forward (+x) connected run for dirSign < 0");
            Assert.AreEqual(20f, viewBerth.DepartRun, 1e-3f, "view departRun uses back (-x) connected run for dirSign < 0");

            var simDoc = StationSessionProjection.Document(read.Document, read.Index);
            Assert.IsTrue(StationTrainPose.TryBerth(simDoc, simDoc.Lines[0], true, "track-down", .98, out var simBerth, out var simFail), simFail);
            Assert.AreEqual(-1, simBerth.DirectionSign, "sim down track runs along -x");
            Assert.AreEqual(80.0, simBerth.ApproachRun, 1e-3, "sim approachRun uses forward (+x) connected run for dirSign < 0");
            Assert.AreEqual(20.0, simBerth.DepartRun, 1e-3, "sim departRun uses back (-x) connected run for dirSign < 0");
        }

        /// <summary>
        /// Regression guard for the background-worker torn-read bug where a train approaching
        /// a platform could teleport forward ~1 tick and then snap backward on the next frame
        /// if the simulation worker published tick k+1 mid-frame while frame sinks were running.
        /// Latching <see cref="StationSimulationHost.BeginPresentationFrame"/> must keep
        /// <see cref="StationSimulationHost.PresentationFrame"/> pinned to <see cref="StationFrameClock.Tick"/>
        /// for the whole presentation pass so the train's approach offset stays monotonic.
        /// </summary>
        [Test]
        public void PresentationFrameLatchPreventsMidFrameWorkerTickFromTeleportingApproachingTrain() {
            var simHost = new StationSimulationHost();
            try {
                simHost.StageInstall(zooDocument, zooRead.Index);
                simHost.CommitInstall();
                Assert.IsTrue(simHost.ApplySimCommand("sim.play", new JObject { ["playing"] = true }, out var playErr), playErr);

                // Advance deterministically until a Zoo consist is mid-approach.
                string approachId = null;
                for (int step = 0; step < 30; step++) {
                    simHost.AdvanceOffline(1.0);
                    var trains = simHost.PublishedFrame?.Motion.Trains;
                    if (trains == null) continue;
                    for (int i = 0; i < trains.Length; i++) {
                        if (trains[i].Phase == TrainPhase.Approach && trains[i].PhaseSeconds >= 2.0 && trains[i].PhaseSeconds <= 6.0) {
                            approachId = trains[i].Id;
                            break;
                        }
                    }
                    if (approachId != null) break;
                }
                Assert.IsNotNull(approachId, "expected a Zoo train mid-approach");
                var consist = Consist(approachId);

                // Prime history with the current tick (k) at alpha = 1.
                var prev0 = simHost.BeginPresentationFrame(out var clock0);
                try {
                    zooRenderer.Apply(simHost.PresentationFrame.Motion, 1f, resetHistory: true);
                } finally {
                    simHost.EndPresentationFrame(prev0);
                }
                float offsetAtK = consist.OffsetMetres;
                long tickK = clock0.Tick;

                // Simulate a render frame near the end of tick k: BeginPresentationFrame latches
                // tick k, then BEFORE TrainConsistFrameSink runs, the worker publishes tick k+1.
                var prev1 = simHost.BeginPresentationFrame(out var clock1);
                try {
                    Assert.AreEqual(tickK, clock1.Tick);
                    // Worker publishes tick k+1 mid-frame.
                    Assert.AreEqual(1, simHost.AdvanceOffline(1.0));
                    Assert.AreEqual(tickK + 1, simHost.PublishedFrame.Tick, "PublishedFrame advanced mid-frame");
                    Assert.AreEqual(tickK, simHost.PresentationFrame.Tick,
                        "PresentationFrame must stay latched to clock1.Tick for the whole presentation pass");
                    zooRenderer.Apply(simHost.PresentationFrame.Motion, 0.95f, resetHistory: false);
                } finally {
                    simHost.EndPresentationFrame(prev1);
                }
                float offsetLateK = consist.OffsetMetres;
                Assert.AreEqual(offsetAtK, offsetLateK, 1e-4f,
                    "latched tick k must not jump forward into tick k+1 mid-frame");

                // Next render frame latches tick k+1 at alpha = 0 -> 0.5 -> 1.0 and must move
                // monotonically toward the berth (offset approaching 0 from the approach side).
                var prev2 = simHost.BeginPresentationFrame(out var clock2);
                try {
                    Assert.AreEqual(tickK + 1, clock2.Tick);
                    Assert.AreEqual(tickK + 1, simHost.PresentationFrame.Tick);
                    zooRenderer.Apply(simHost.PresentationFrame.Motion, 0f, resetHistory: false);
                    float offsetStartK1 = consist.OffsetMetres;
                    Assert.AreEqual(offsetAtK, offsetStartK1, 1e-4f,
                        "tick k+1 at alpha=0 starts cleanly at tick k's endpoint (no backward snap)");
                    zooRenderer.Apply(simHost.PresentationFrame.Motion, 0.5f, resetHistory: false);
                    float offsetMidK1 = consist.OffsetMetres;
                    zooRenderer.Apply(simHost.PresentationFrame.Motion, 1f, resetHistory: false);
                    float offsetEndK1 = consist.OffsetMetres;
                    Assert.Less(Mathf.Abs(offsetMidK1), Mathf.Abs(offsetStartK1),
                        "mid-tick interpolation moves closer to the berth");
                    Assert.Less(Mathf.Abs(offsetEndK1), Mathf.Abs(offsetMidK1),
                        "end-of-tick interpolation continues monotonically toward the berth");
                } finally {
                    simHost.EndPresentationFrame(prev2);
                }
            } finally {
                simHost.Release();
            }
        }

        static string Describe(List<TrainDoorEvent> events) {
            var builder = new System.Text.StringBuilder();
            for (int i = 0; i < events.Count; i++) {
                if (i > 0) builder.Append("; ");
                builder.Append(events[i].ToString());
            }
            return builder.ToString();
        }
    }
}
