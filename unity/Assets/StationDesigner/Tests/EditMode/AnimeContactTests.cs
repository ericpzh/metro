using System;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.Sim;
using Metro.View;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Tests {
    public sealed class AnimeContactTests {
        GameObject stage;
        PassengerCrowdView view;
        PassengerSupportResolver support;
        StationDocument document;
        static readonly string Folder = Path.GetFullPath("../.preview/unity/anime-people-review/contacts");

        [SetUp]
        public void Setup() {
            Directory.CreateDirectory(Folder);
            var read = StationDocumentReader.Read(@"{
                'format':'metro-save','formatVersion':1,'name':'contacts','city':'guangzhou',
                'levelBase':0,'storeyHeight':5,'static':{'cells':[],'lines':[],'modules':[
                    {'id':'pay','type':'gate','x':0,'y':0,'z':0,'rot':0,'cfg':{'dir':'both'}},
                    {'id':'modern','type':'gate','x':24,'y':0,'z':0,'rot':0,'cfg':{'dir':'both','variant':'new'}},
                    {'id':'turned','type':'gate','x':32,'y':0,'z':0,'rot':1,'cfg':{'dir':'both','variant':'new'}},
                    {'id':'vend','type':'vending','x':4,'y':0,'z':0,'rot':0,'cfg':{'variant':'wide'}},
                    {'id':'lift','type':'lift','x':8,'y':0,'z':0,'rot':1,
                        'from':{'x':8,'y':0,'z':0},'to':{'x':8,'y':0,'z':10},'cfg':{'size':2,'rises':[5,5]}},
                    {'id':'stairs','type':'stair','x':12,'y':0,'z':0,'rot':0,
                        'from':{'x':12,'y':0,'z':0},'to':{'x':12,'y':8,'z':5},'cfg':{'width':2}},
                    {'id':'rail','type':'escalator','x':16,'y':0,'z':0,'rot':0,
                        'from':{'x':16,'y':0,'z':0},'to':{'x':16,'y':9,'z':5},'cfg':{'incline':30,'dir':'up'}},
                    {'id':'rail-wide','type':'escalator','x':28,'y':0,'z':0,'rot':0,
                        'from':{'x':28,'y':9,'z':5},'to':{'x':28,'y':0,'z':0},'cfg':{'incline':30,'dir':'down','width':2}},
                    {'id':'street','type':'exit','x':20,'y':0,'z':0,'rot':0,'cfg':{}}
                ]}}".Replace('\'', '"'), StationSource.None);
            Assert.NotNull(read.Document);
            document = read.Document;
            support = new PassengerSupportResolver(read.Document, read.Index);
            stage = new GameObject("Contact test");
            view = PassengerCrowdView.Build(stage.transform, AnimePeopleCatalogueAnchor.Resolve());
            view.SetSupportResolver(support);
        }

        [TearDown]
        public void Cleanup() => Object.DestroyImmediate(stage);

        static int Id(AnimePersonBody body) => Enumerable.Range(1, 1000).First(i => {
            var p = AnimePeopleGenerator.GeneratePassenger(i);
            return p.Body == body && !p.HasModularBag;
        });

        PassengerCrowdActor Render(PassengerPose p) {
            p.Visible = true;
            p.HasWalkWeight = true;
            view.Render(new[] { p });
            Assert.True(view.TryGetActor(p.SimId, out var actor));
            return actor;
        }

        static Transform Bone(SkinnedMeshRenderer skin, string name) => skin.bones.First(b => b.name == name);
        static Vector3 Tip(SkinnedMeshRenderer skin, string side) {
            var end = Bone(skin, side + "IndexEnd");
            return end.TransformPoint(end.localPosition * .8f);
        }

        [TestCase(false)]
        [TestCase(true)]
        public void PaymentUsesApproachReaderAndKeepsBothLegsWalking(bool modern) {
            var prefab = modern ? "GateNew" : "Gate";
            var gate = Object.Instantiate(Resources.Load<GameObject>("ModelTiers/High/" + prefab), stage.transform);
            gate.transform.position = new Vector3(modern ? 24.5f : .5f, 1, .5f);
            var panels = gate.GetComponentsInChildren<MeshFilter>();
            foreach (AnimePersonBody body in Enum.GetValues(typeof(AnimePersonBody)))
            foreach (var activity in new[] { PassengerActivity.Card, PassengerActivity.Qr })
            foreach (int sign in new[] { 1, -1 }) {
                var p = new PassengerPose { SimId = Id(body), X = modern ? 24.5 : .5, Y = .5 - sign * .65, Z = 1,
                    Activity = activity, InteractionId = modern ? "modern" : "pay", GateDirection = sign, WalkWeight = 1 };
                var walk = p;
                walk.Activity = PassengerActivity.Walk;
                walk.InteractionId = null;
                var baseline = Render(walk).Skin.bones.Take(11).Select(b => (b.localPosition, b.localRotation)).ToArray();
                var a = Render(p);
                var foot = Bone(a.Skin, "LeftFoot");
                var first = a.Root.transform.InverseTransformPoint(foot.position);
                for (int i = 0; i < baseline.Length; i++) {
                    var bone = a.Skin.bones[i];
                    Assert.Less(Vector3.Distance(baseline[i].localPosition, bone.localPosition), .0001f, bone.name);
                    Assert.Less(Quaternion.Angle(baseline[i].localRotation, bone.localRotation), .1f, bone.name);
                }
                bool qr = activity == PassengerActivity.Qr;
                var prop = a.Root.GetComponentsInChildren<MeshRenderer>().Single(r => r.name == "Payment");
                Assert.AreSame(Bone(a.Skin, sign == 1 ? "LeftWrist" : "RightWrist"), prop.transform.parent);
                Assert.AreEqual(qr ? "Phone" : "Transit card", prop.GetComponent<MeshFilter>().sharedMesh.name);
                var panel = panels.Single(m => m.name.StartsWith(qr ? "gate-qr-window" : "reader-sticker")
                    && sign * (m.transform.position.z - gate.transform.position.z) < 0).transform;
                var normal = panel.forward;
                var surface = prop.transform.localToWorldMatrix;
                var outward = surface.inverse.transpose.MultiplyVector(Vector3.down).normalized;
                Assert.Less(Vector3.Angle(outward, -normal), .1f, prop.name);
                var reader = panel.position;
                var pad = prop.transform.TransformPoint(Vector3.forward * (qr ? .058f : .021f));
                var error = pad - reader - normal * (qr ? .08f : .016f);
                Assert.Less(error.magnitude, .015f, $"{body} {modern} {activity} {sign} {error:F4}");
                p.WalkDistance = a.Look.WalkStride * a.Look.Depth * (a.AnimeSpec.IsChild ? .32 : .48);
                p.Y += sign * .47;
                Render(p);
                Assert.That(a.ClipName, Does.StartWith("Walk"));
                Assert.Greater(Vector3.Distance(first, a.Root.transform.InverseTransformPoint(foot.position)), .15f);
                Render(walk);
                Assert.IsFalse(prop.gameObject.activeSelf, "Put payment away when leaving the gate");
            }
        }

        [Test]
        public void QueuedPaymentKeepsTheApproachFaceOnARotatedShiftedGate() {
            var gate = Object.Instantiate(Resources.Load<GameObject>("ModelTiers/High/GateNew"), stage.transform);
            var shift = new Vector3(5, 3, -2);
            gate.transform.SetPositionAndRotation(new Vector3(32.5f, 1, .5f) + shift, ModulePlacement.Rotation(1));
            var panels = gate.GetComponentsInChildren<MeshFilter>();
            foreach (int sign in new[] { -1, 1 })
            foreach (var activity in new[] { PassengerActivity.Card, PassengerActivity.Qr }) {
                bool phone = activity == PassengerActivity.Qr;
                int id = Enumerable.Range(1, 200).First(i => (StationServiceRuntime.IdentityUnit(i, 0x23ad) < .4) == phone);
                var start = gate.transform.TransformPoint(Vector3.back * (.65f * sign));
                var p = new PassengerPose { SimId = id, X = start.x, Y = start.z, Z = start.y,
                    PresentationOffsetX = shift.x, PresentationOffsetY = shift.z, PresentationOffsetZ = shift.y,
                    Activity = PassengerActivity.Wait, InteractionId = "turned", GateDirection = sign };
                var panel = panels.Single(m => m.name.StartsWith(phone ? "gate-qr-window" : "reader-sticker")
                    && sign * gate.transform.InverseTransformPoint(m.transform.position).z < 0).transform;
                foreach (var state in new[] { PassengerActivity.Wait, activity }) {
                    p.Activity = state;
                    var actor = Render(p);
                    var prop = actor.Root.GetComponentsInChildren<MeshRenderer>().Single(r => r.name == "Payment");
                    Assert.AreEqual(phone ? "Phone" : "Transit card", prop.GetComponent<MeshFilter>().sharedMesh.name);
                    var pad = prop.transform.TransformPoint(Vector3.forward * (phone ? .058f : .021f));
                    Assert.Less(Vector3.Distance(pad, panel.position + panel.forward * (phone ? .08f : .016f)), .045f);
                }
            }
        }

        [Test]
        public void VendingKeyAndRotatedLiftButtonUseIndexPad() {
            foreach (AnimePersonBody body in Enum.GetValues(typeof(AnimePersonBody))) {
                var p = new PassengerPose { SimId = Id(body), X = 5.5, Y = -.15, Z = 1, Heading = Math.PI / 2,
                    Activity = PassengerActivity.Vending, InteractionId = "vend", ActivitySeconds = 1.65 };
                var a = Render(p);
                var target = new Vector3(5.7925f + (p.SimId % 3 - 1.5f) * .036f, 2.047f, .196f);
                Assert.That(Vector3.Distance(Tip(a.Skin, "Right"), target), Is.LessThan(.012f), body + " " + Tip(a.Skin,"Right").ToString("F3"));
                var mesh = a.Skin.sharedMesh;
                var weights = mesh.boneWeights;
                var points = mesh.vertices;
                var bone = Array.IndexOf(a.Skin.bones, Bone(a.Skin, "RightIndexEnd"));
                var toWorld = a.Skin.bones[bone].localToWorldMatrix * mesh.bindposes[bone];
                float gap = float.PositiveInfinity;
                for (int v = 0; v < weights.Length; v++)
                    if (weights[v].boneIndex0 == bone && weights[v].weight0 > .999f)
                        gap = Mathf.Min(gap, Vector3.Distance(toWorld.MultiplyPoint3x4(points[v]), target));
                Assert.Less(gap, body == AnimePersonBody.Boy || body == AnimePersonBody.Girl ? .018f : .014f,
                    "Skinned surface missed key on " + body);
                Assert.Greater(Quaternion.Angle(Quaternion.identity, Bone(a.Skin, "RightMiddleMid").localRotation), 45);
                p.Activity = PassengerActivity.Lift;
                p.InteractionId = "lift";
                p.LiftButtonCount = 2;
                p.LiftButton = 1;
                p.ActivitySeconds = 1.2;
                p.X = 9;
                p.Y = .55;
                p.Z = 3;
                Render(p);
                Assert.True(VerticalModuleViews.FloorButton(1, 2, 1, true, out var face));
                target = new Vector3(9, 3, 1) + ModulePlacement.Rotation(1) * face;
                Assert.That(Vector3.Distance(Tip(a.Skin, "Left"), target), Is.LessThan(.014f), body + " " + Tip(a.Skin,"Left").ToString("F3"));
            }
        }

        [Test]
        public void FirstLiftRiderCanReachTheSelectedFloor() {
            foreach (AnimePersonBody body in Enum.GetValues(typeof(AnimePersonBody))) {
                var p = new PassengerPose { SimId = Id(body), X = 9, Y = 1.245, Z = 2.4,
                    Activity = PassengerActivity.Lift, InteractionId = "lift", ActivitySeconds = 1.2,
                    LiftButtonCount = 3, LiftButton = 2 };
                var a = Render(p);
                bool accessible = a.AnimeSpec.IsChild;
                Assert.True(VerticalModuleViews.FloorButton(1, 3, 2, accessible, out var button));
                var target = new Vector3(9, 2.4f, 1) + ModulePlacement.Rotation(1) * button;
                var pad = Tip(a.Skin, accessible ? "Left" : "Right");
                Assert.Less(Vector3.Distance(target, pad), .016f, $"{body} {target:F3} {pad:F3}");
            }
        }

        [Test]
        public void TreadsAndRaisedExitSupportShoes() {
            var path = new StationRidePath(new[] { (0d,0d,1d), (0d,7d,6d) });
            foreach (AnimePersonBody body in Enum.GetValues(typeof(AnimePersonBody))) {
                var p = new PassengerPose { SimId = Id(body), Heading = Math.PI / 2, WalkWeight = 1, RidePath = path };
                var mesh = Render(p).Skin.sharedMesh;
                var weights = mesh.boneWeights;
                var points = mesh.vertices;
                var bind = mesh.bindposes;
                foreach (bool reverse in new[] { false, true }) {
                    for (int i = 0; i < 32; i++) {
                        p.RideProgress = .3 + i / 240d;
                        p.RideReverse = reverse;
                        path.Sample(p.RideProgress, reverse, 0, out p.X, out p.Y, out p.Z, out p.Heading);
                        p.WalkDistance = p.RideProgress * path.Length;
                        var a = Render(p);
                        foreach (var name in new[] { "LeftFoot", "RightFoot" }) {
                            var foot = Bone(a.Skin, name);
                            int index = Array.IndexOf(a.Skin.bones, foot);
                            var toWorld = foot.localToWorldMatrix * bind[index];
                            float worst = 0;
                            Vector3 lowest = default;
                            for (int v = 0; v < points.Length; v++) {
                                if (weights[v].boneIndex0 != index || weights[v].weight0 < .999f) continue;
                                var pt = toWorld.MultiplyPoint3x4(points[v]);
                                float penetration = 1 + Mathf.Ceil((pt.z + .025f) * 30 / 7) / 6 - pt.y;
                                if (penetration > worst) { worst = penetration; lowest = pt; }
                            }
                            Assert.Less(worst, .012f, $"{body} {reverse} {i} {name} {foot.position:F3} {lowest:F3}");
                            float ankle = body == AnimePersonBody.Man ? .081f : body == AnimePersonBody.Woman ? .078f : body == AnimePersonBody.Girl ? .052f : .054f;
                            float sole = foot.position.y - ankle * a.Root.transform.localScale.y;
                            float top = 1 + Mathf.Ceil(foot.position.z * 30 / 7) / 6;
                            Assert.GreaterOrEqual(sole, top - .01f, $"{body} {reverse} {i} {name} {foot.position:F3}");
                        }
                    }
                }
                p.RidePath = null;
                p.X = 20.5; p.Y = .5; p.Z = 1;
                Assert.AreEqual(1.25f, Render(p).Position.y, 1e-4f);
            }
        }

        [Test]
        public void RailSideFollowsTravelAndKeepsElbowInsideGlass() {
            foreach (AnimePersonBody body in Enum.GetValues(typeof(AnimePersonBody)))
            foreach (float half in new[] { .36f, .72f, 1.05f }) {
                var path = new StationRidePath(new[] { (0d,0d,1d), (0d,9d,6d) }, half);
                foreach (bool reverse in new[] { false, true }) {
                    var p = new PassengerPose { SimId = Id(body), RidePath = path, RideProgress = .5,
                        RideColumn = half < .4f ? 0 : .35, RideReverse = reverse, Activity = PassengerActivity.Escalator };
                    path.Sample(.5, reverse, p.RideColumn, out p.X, out p.Y, out p.Z, out p.Heading);
                    var a = Render(p);
                    string side = reverse && p.RideColumn > 0 ? "Left" : "Right";
                    var shoulder = Bone(a.Skin, side + "Arm").position;
                    var elbow = Bone(a.Skin, side + "Forearm").position;
                    var wrist = Bone(a.Skin, side + "Wrist").position;
                    var knuckle = Bone(a.Skin, side + "Middle").position;
                    var indexTip = Tip(a.Skin, side);
                    Assert.Less(Mathf.Abs(elbow.x), half - .055f, $"{body} {reverse} {half} {a.Position:F3} shoulder {shoulder:F3} elbow {elbow:F3} wrist {wrist:F3}");
                    Assert.That(Mathf.Abs(wrist.x), Is.EqualTo(half).Within(.035f), $"{body} {reverse} {half} {wrist:F3}");
                    // Fingertip stays atop the 102 mm rubber belt (never overshooting past the rail into midair).
                    Assert.Less(Mathf.Abs(Mathf.Abs(indexTip.x) - half), .051f, $"{body} {reverse} {half} indexTip {indexTip:F3}");
                    // Forearm flows naturally into the palm without folding into a broken swan-neck wrist.
                    var foreDir = (wrist - elbow).normalized;
                    var palmDir = (knuckle - wrist).normalized;
                    float maxWristAngle = body == AnimePersonBody.Girl || body == AnimePersonBody.Boy ? 65f : 55f;
                    Assert.Less(Vector3.Angle(foreDir, palmDir), maxWristAngle, $"{body} {reverse} {half} foreDir {foreDir:F3} palmDir {palmDir:F3}");
                }
            }
            var purseRight = Enumerable.Range(1, 2000).Select(AnimePeopleGenerator.GeneratePassenger)
                .First(s => s.HasHandHeldBag && AnimeOutfitCatalog.BagSide(s.BagId) == "right");
            double wideTime = 8.0 / 23.0 * 10.0;
            Assert.AreEqual(PassengerActivity.EscalatorLeft, AnimePeopleGenerator.DisplayedActivity(PassengerActivity.Escalator, in purseRight, 0));
            Assert.AreEqual(PassengerActivity.Walk, AnimePeopleGenerator.DisplayedActivity(PassengerActivity.Escalator, in purseRight, wideTime));
            Assert.AreEqual(PassengerActivity.EscalatorLeft, AnimePeopleGenerator.DisplayedActivity(PassengerActivity.EscalatorLeft, in purseRight, wideTime));
        }

        [Test]
        public void ExplodedPresentationOffsetKeepsEscalatorAndStairContactsOnShiftedTray() {
            const double offX = 24.0, offY = 24.0, offZ = 3.5;
            // Both Y-running and X-running escalators must stay anchored to the shifted tray centreline
            // rather than snapping laterally back to the unshifted RidePath coordinates.
            var yPath = new StationRidePath(new[] { (51.5d, 14.5d, -19d), (51.5d, 23.5d, -14d) }, 0.36);
            var xPath = new StationRidePath(new[] { (73.5d, 38.5d, -14d), (64.5d, 38.5d, -9d) }, 0.36);
            foreach (var path in new[] { yPath, xPath }) {
                path.Sample(0.5, false, 0, out double cx, out double cy, out double cz, out double heading);
                var p = new PassengerPose {
                    SimId = Id(AnimePersonBody.Man),
                    X = cx + offX,
                    Y = cy + offY,
                    Z = cz + offZ,
                    PresentationOffsetX = offX,
                    PresentationOffsetY = offY,
                    PresentationOffsetZ = offZ,
                    Heading = heading,
                    RidePath = path,
                    RideProgress = 0.5,
                    Activity = PassengerActivity.Escalator,
                };
                var a = Render(p);
                var expectedCentre = new Vector3((float)(cx + offX), (float)(cz + offZ), (float)(cy + offY));
                Assert.Less(Vector3.Distance(a.Position, expectedCentre), 0.45f,
                    $"Escalator rider drifted off shifted tray: actual={a.Position:F3}, expectedCentre={expectedCentre:F3}");
                var wrist = Bone(a.Skin, "RightWrist").position;
                Assert.Less(Vector3.Distance(wrist, expectedCentre + Vector3.up * 1.15f), 0.75f,
                    $"Escalator handrail wrist reached off shifted tray: wrist={wrist:F3}, centre={expectedCentre:F3}");
            }

            // Stairs with vertical presentation offset must also shift flight StartY so feet stay near the actor root.
            var stairPath = new StationRidePath(new[] { (0d, 0d, 1d), (0d, 7d, 6d) });
            stairPath.Sample(0.5, false, 0, out double sx, out double sy, out double sz, out double sHeading);
            var sp = new PassengerPose {
                SimId = Id(AnimePersonBody.Woman),
                X = sx + offX,
                Y = sy + offY,
                Z = sz + offZ,
                PresentationOffsetX = offX,
                PresentationOffsetY = offY,
                PresentationOffsetZ = offZ,
                Heading = sHeading,
                WalkWeight = 1,
                WalkDistance = 0.5 * stairPath.Length,
                RidePath = stairPath,
                RideProgress = 0.5,
                Activity = PassengerActivity.Walk,
            };
            var sa = Render(sp);
            var leftFoot = Bone(sa.Skin, "LeftFoot").position;
            Assert.That(leftFoot.y, Is.InRange(sa.Position.y - 0.15f, sa.Position.y + 0.55f),
                $"Stair foot drifted from shifted tray elevation: foot={leftFoot:F3}, root={sa.Position:F3}");
        }

        [TestCase("lift")]
        [TestCase("stairs")]
        [TestCase("rail")]
        public void InspectStationContacts(string id) {
            var module = support.Interaction(id);
            var request = VerticalModuleRequest.FromFacts(module.Facts);
            Assert.True(VerticalModuleViews.TryBuild(request, stage.transform, out var building));
            try {
                var p = new PassengerPose { SimId = Id(AnimePersonBody.Man), InteractionId = id };
                Vector3 eye, focus;
                if (id == "lift") {
                    p.X = 9; p.Y = 1.245; p.Z = 1;
                    p.Activity = PassengerActivity.Lift;
                    p.ActivitySeconds = 1.2;
                    p.LiftButtonCount = 2;
                    p.LiftButton = 1;
                    eye = new Vector3(9.575f, 2.82f, .96f);
                    focus = new Vector3(9.48f, 2.46f, 1.61f);
                } else {
                    var path = StationSessionProjection.ModuleFact(module).RidePath;
                    p.RidePath = path;
                    p.RideProgress = .5;
                    p.Activity = id == "stairs" ? PassengerActivity.Walk : PassengerActivity.Escalator;
                    p.WalkWeight = id == "stairs" ? 1 : 0;
                    path.Sample(.5, false, 0, out p.X, out p.Y, out p.Z, out p.Heading);
                    focus = new Vector3((float)p.X, (float)p.Z, (float)p.Y);
                    if (id == "stairs") {
                        focus.y += .18f;
                        eye = focus + new Vector3(.36f, .69f, -1.08f);
                    } else {
                        focus += new Vector3(.23f, 1.18f, 0);
                        eye = focus + new Vector3(.74f, .63f, -.71f);
                    }
                }
                AnimePeopleGeneratorTests.CaptureLineup(Path.Combine(Folder, id + ".png"), 820, 720, eye, focus, 40, _ => {
                    var a = Render(p);
                    Assert.True(a.Skin.isVisible || a.Skin.enabled && a.Skin.gameObject.activeInHierarchy && !a.Skin.forceRenderingOff);
                    if (id == "stairs") {
                        var foot = Bone(a.Skin, "LeftFoot");
                        Assert.Less(Vector3.Distance(focus, foot.position), .52f, $"{focus:F3}, {foot.position:F3}");
                    }
                });
            } finally {
                building.Dispose();
            }
        }

        [Test]
        public void InspectWideDownEscalatorPoses() {
            var module = support.Interaction("rail-wide");
            var request = VerticalModuleRequest.FromFacts(module.Facts);
            Assert.True(VerticalModuleViews.TryBuild(request, stage.transform, out var building));
            try {
                var path = StationSessionProjection.ModuleFact(module).RidePath;
                var specs = new[] {
                    (Body: AnimePersonBody.Woman, Prog: 0.42, Col: 0.35, Act: PassengerActivity.Escalator),
                    (Body: AnimePersonBody.Man,   Prog: 0.50, Col: -0.35, Act: PassengerActivity.EscalatorLeft),
                    (Body: AnimePersonBody.Boy,   Prog: 0.58, Col: 0.35, Act: PassengerActivity.Escalator),
                    (Body: AnimePersonBody.Girl,  Prog: 0.65, Col: -0.35, Act: PassengerActivity.EscalatorLeft),
                };
                var poses = new PassengerPose[specs.Length];
                for (int i = 0; i < specs.Length; i++) {
                    var s = specs[i];
                    var p = new PassengerPose {
                        SimId = Id(s.Body),
                        InteractionId = "rail-wide",
                        RidePath = path,
                        RideProgress = s.Prog,
                        RideColumn = s.Col,
                        Activity = s.Act,
                        Visible = true,
                        HasWalkWeight = true,
                    };
                    path.Sample(s.Prog, false, s.Col, out p.X, out p.Y, out p.Z, out p.Heading);
                    poses[i] = p;
                }
                path.Sample(0.52, false, 0, out double cx, out double cy, out double cz, out _);
                var centre = new Vector3((float)cx, (float)cz + 1.0f, (float)cy);
                void Draw() => view.Render(poses);
                AnimePeopleGeneratorTests.CaptureLineup(
                    Path.Combine(Folder, "rail-wide-down-front.png"), 900, 800,
                    centre + new Vector3(0f, 0.9f, -3.4f), centre + new Vector3(0f, 0.1f, 0.2f), 42, _ => Draw());
                AnimePeopleGeneratorTests.CaptureLineup(
                    Path.Combine(Folder, "rail-wide-down-34.png"), 900, 800,
                    centre + new Vector3(1.55f, 1.05f, -1.85f), centre + new Vector3(0.15f, 0.15f, 0.15f), 40, _ => Draw());
            } finally {
                building.Dispose();
            }
        }

        [Test]
        public void InspectContactsOnPromotedModels() {
            void Capture(string name, string prefab, Vector3 position, Vector3 eye, Vector3 focus, Action pose) {
                AnimePeopleGeneratorTests.CaptureLineup(Path.Combine(Folder, name + ".png"), 820, 720, eye, focus, 31, root => {
                    var model = Object.Instantiate(Resources.Load<GameObject>("ModelTiers/High/" + prefab), root.transform);
                    model.transform.position = position;
                    pose();
                });
            }
            int id = Id(AnimePersonBody.Woman);
            void Pay() => Render(new PassengerPose { SimId = id, X = .5, Y = -.15, Z = 1, Heading = Math.PI / 2,
                    Activity = PassengerActivity.Card, InteractionId = "pay", GateDirection = 1, WalkWeight = 1 });
            var gate = new Vector3(.5f, 1, .5f);
            Capture("gate", "Gate", gate, new Vector3(-.31f, 2.48f, -.79f), new Vector3(.24f, 1.94f, -.29f), Pay);
            Capture("gate-posture", "Gate", gate, new Vector3(-2.7f, 2.32f, -1.87f), new Vector3(.48f, 1.84f, -.32f), Pay);
            view.TryGetActor(id, out var payer);
            payer.Root.SetActive(false);
            view = PassengerCrowdView.Build(stage.transform, AnimePeopleCatalogueAnchor.Resolve());
            view.SetSupportResolver(support);
            Capture("gate-phone", "Gate", gate, new Vector3(-.31f, 2.43f, -.99f), new Vector3(.24f, 1.84f, -.4f),
                () => Render(new PassengerPose { SimId = id, X = .5, Y = -.15, Z = 1, Heading = Math.PI / 2,
                    Activity = PassengerActivity.Qr, InteractionId = "pay", GateDirection = 1, WalkWeight = 1 }));
            view = PassengerCrowdView.Build(stage.transform, AnimePeopleCatalogueAnchor.Resolve());
            view.SetSupportResolver(support);
            Capture("vending", "VendingWide", new Vector3(4.5f, 1, .6f), new Vector3(6.34f, 2.31f, -.42f), new Vector3(5.75f, 2.06f, .12f),
                () => Render(new PassengerPose { SimId = id, X = 5.5, Y = -.15, Z = 1, Heading = Math.PI / 2,
                    Activity = PassengerActivity.Vending, InteractionId = "vend", ActivitySeconds = 1.65 }));
            Capture("desk", "Desk", new Vector3(0, 0, .10f), new Vector3(-.56f, 1.25f, .255f), new Vector3(.04f, .86f, .20f), () => {
                var staff = StationStaffView.Build(stage.transform, AnimePeopleCatalogueAnchor.Resolve(), "guangzhou");
                staff.SetRoster(new[] { new StaffPost { Id = "desk", Role = StaffRole.Office, Task = StaffTask.Office,
                    X = 0, Y = 0, Z = 0, Yaw = Math.PI / 2, Seated = true } });
                staff.Render(10 - StationStaffWorkPoser.WorkPhase("desk", StaffTask.Office), true, "guangzhou", null);
            });
        }

        // Optional review reel. Create contacts/record.flag and run this filter
        // alone, then encode contacts/frames/%04d.png at 24 fps.
        [UnityEngine.TestTools.UnityTest]
        public System.Collections.IEnumerator RecordContactMotion() {
            if (!File.Exists(Path.Combine(Folder, "record.flag"))) Assert.Ignore("Opt-in motion capture");
            var output = Directory.CreateDirectory(Path.Combine(Folder, "frames"));
            int frame = 0;
            foreach (string shot in new[] { "pay", "vend", "lift", "desk", "stairs", "rail" }) {
                var set = new GameObject(shot);
                set.transform.SetParent(stage.transform, false);
                var p = new PassengerPose { SimId = Id(shot == "pay" || shot == "vend" ? AnimePersonBody.Woman : AnimePersonBody.Man),
                    X = .5, Z = 1, Heading = Math.PI / 2, InteractionId = shot };
                StationStaffView staff = null;
                ModuleMotion gate = null;
                VerticalModuleView building = null;
                Vector3 eye = default, focus = default;
                void Model(string name, Vector3 pos) {
                    var obj = Object.Instantiate(Resources.Load<GameObject>("ModelTiers/High/" + name), set.transform);
                    obj.transform.position = pos;
                }
                if (shot == "desk") {
                    view.HideAll();
                    Model("Desk", new Vector3(0, 0, .10f));
                    staff = StationStaffView.Build(set.transform, AnimePeopleCatalogueAnchor.Resolve(), "guangzhou");
                    staff.SetRoster(new[] { new StaffPost { Id = "desk", Role = StaffRole.Office, Task = StaffTask.Office,
                        Yaw = Math.PI / 2, Seated = true } });
                    eye = new Vector3(-.56f, 1.25f, .255f);
                    focus = new Vector3(.04f, .86f, .20f);
                } else if (shot == "pay") {
                    Model("Gate", new Vector3(.5f, 1, .5f));
                    gate = set.AddComponent<ModuleMotion>();
                    gate.leaves = set.GetComponentsInChildren<Transform>(true)
                        .Where(x => x.name == "left-leaf" || x.name == "right-leaf").OrderBy(x => x.localPosition.x).ToArray();
                    gate.leavesClosed = gate.leaves.Select(x => x.localPosition).ToArray();
                    gate.leafWidth = gate.leavesClosed[1].x - gate.leavesClosed[0].x;
                    gate.leafSigns = new[] { 1f, -1f };
                    gate.leafEdges = new[] { gate.leavesClosed[0].x - gate.leafWidth / 2, gate.leavesClosed[1].x + gate.leafWidth / 2 };
                    p.GateDirection = 1;
                    p.Activity = PassengerActivity.Card;
                    p.WalkWeight = 1;
                } else if (shot == "vend") {
                    Model("VendingWide", new Vector3(4.5f, 1, .6f));
                    p.X = 5.5; p.Y = -.15; p.Activity = PassengerActivity.Vending;
                    eye = new Vector3(6.34f, 2.31f, -.42f);
                    focus = new Vector3(5.75f, 2.06f, .12f);
                } else {
                    var module = support.Interaction(shot);
                    Assert.True(VerticalModuleViews.TryBuild(VerticalModuleRequest.FromFacts(module.Facts), set.transform, out building));
                    if (shot == "lift") {
                        p.X = 9; p.Y = 1.245;
                        p.Activity = PassengerActivity.Lift;
                        p.Heading = 0;
                        p.LiftButtonCount = 2; p.LiftButton = 1;
                        eye = new Vector3(9.575f, 2.82f, .96f);
                        focus = new Vector3(9.48f, 2.46f, 1.61f);
                    } else {
                        p.RidePath = StationSessionProjection.ModuleFact(module).RidePath;
                        p.Activity = shot == "stairs" ? PassengerActivity.Walk : PassengerActivity.Escalator;
                        p.WalkWeight = shot == "stairs" ? 1 : 0;
                    }
                }
                try {
                    for (int i = 0; i < 72; i++) {
                        float t = i / 24f;
                        p.ActivitySeconds = t;
                        if (shot == "pay") {
                            gate.ApplyGate(Mathf.SmoothStep(0, 1, Mathf.InverseLerp(.68f, 1.04f, t)));
                            p.WalkDistance = 1.05 * t;
                            p.Y = -.92 + p.WalkDistance;
                            focus = new Vector3(.55f, 1.83f, (float)p.Y);
                            eye = focus + new Vector3(-2.10f, 1.14f, -1.36f);
                        } else if (p.RidePath != null) {
                            p.WalkDistance = t * (shot == "stairs" ? .74 : .5);
                            p.RideProgress = .5 + (p.WalkDistance - 1) / p.RidePath.Length;
                            p.RidePath.Sample(p.RideProgress, false, 0, out p.X, out p.Y, out p.Z, out p.Heading);
                            focus = new Vector3((float)p.X, (float)p.Z, (float)p.Y);
                            if (shot == "stairs") {
                                focus.y += .18f;
                                eye = focus + new Vector3(.36f, .69f, -1.08f);
                            } else {
                                focus += new Vector3(.23f, 1.18f, 0);
                                eye = focus + new Vector3(.74f, .63f, -.71f);
                            }
                        }
                        yield return null;
                        if (staff) staff.Render(10 + t - StationStaffWorkPoser.WorkPhase("desk", StaffTask.Office), true, "guangzhou", null);
                        else Render(p);
                        // Manual EditMode camera renders do not run the Player's skinning pass.
                        foreach (var skin in stage.GetComponentsInChildren<SkinnedMeshRenderer>()) {
                            skin.forceMatrixRecalculationPerRender = true;
                            skin.updateWhenOffscreen = true;
                            var mesh = skin.sharedMesh;
                            skin.sharedMesh = null;
                            skin.sharedMesh = mesh;
                        }
                        AnimePeopleGeneratorTests.CaptureLineup(Path.Combine(output.FullName, $"{frame++:D4}.png"),
                            800, 640, eye, focus, shot == "pay" ? 44 : 40, _ => { });
                    }
                } finally {
                    building?.Dispose();
                    Object.DestroyImmediate(set);
                }
            }
        }

        [TestCase(StaffTask.Office, .785f, .842f)]
        [TestCase(StaffTask.TicketBooth, .784f, .842f)]
        [TestCase(StaffTask.HelpDesk, .784f, .842f)]
        public void StaffFingersAlternateOnKeyboard(StaffTask task, float minY, float maxY) {
            var role = task == StaffTask.Office ? StaffRole.Office : StaffRole.Ticketing;
            var staff = StationStaffView.Build(stage.transform, AnimePeopleCatalogueAnchor.Resolve(), "guangzhou");
            staff.SetRoster(new[] { new StaffPost { Id = "desk-" + task, Role = role, Task = task,
                X = 0, Y = 0, Z = 0, Yaw = Math.PI / 2, Seated = true } });
            double phase = StationStaffWorkPoser.WorkPhase("desk-" + task, task);
            float min = 100, max = 0;
            for (int i = 0; i < 18; i++) {
                staff.Render(10 - phase + i * .05, true, "guangzhou", null);
                var skin = staff.Workers.First().Skin;
                float angle = Quaternion.Angle(Bone(skin, "RightIndex").localRotation, Quaternion.identity);
                min = Mathf.Min(min, angle); max = Mathf.Max(max, angle);
                var tip = Tip(skin, "Right");
                Assert.That(tip.y, Is.InRange(minY, maxY), $"{task} {tip:F3}");
                Assert.That(tip.z, Is.InRange(.18f, .31f), $"{task} {tip:F3}");
            }
            Assert.Greater(max - min, 6, task.ToString());
        }

        [Test]
        public void SkippedTicksUseTheLastSecondsFractionForBothRootAndFeet() {
            var previous = PassengerPoseFeeds.Source;
            var renderer = new PassengerCrowdRenderer();
            using var world = new StationWorldView(stage.transform, "skipped ticks", new IStationViewRenderer[] { renderer });
            var index = new StationIndex(document);
            world.Build(document, index);
            world.Activate();
            try {
                var p = new PassengerPose { SimId = Id(AnimePersonBody.Boy), X = 1, Y = 2.5, Z = 1,
                    WalkWeight = 1, HasWalkWeight = true, State = StationPassengerState.Walking, Visible = true };
                PassengerPoseFeeds.SetSource(new DelegatePassengerPoseFeed(poses => { poses.Add(p); return true; }));
                renderer.Tick(document, index, new StationFrameClock(1, 1, 1, 1, 1, true));
                p.X += 2.3;
                p.WalkDistance = 2.3;
                renderer.Tick(document, index, new StationFrameClock(3, 1, 3, 2.25, .25, true));
                Assert.True(renderer.IsAnime);
                Assert.True(renderer.View.TryGetActor(p.SimId, out var actor));
                double distance = 1.15 * 1.25;
                Assert.AreEqual(1 + distance, actor.Position.x, .0001);
                double stride = actor.Look.Depth * actor.Look.WalkStride * (.677 * 699 / (412 * 1.7));
                Assert.AreEqual(distance / stride % 1 * 1.12, actor.ClipTime, .0001);
            } finally {
                PassengerPoseFeeds.SetSource(previous);
                renderer.Release();
            }
        }

        [Test]
        public void TravelDistanceDrivesGaitAtEverySimulationSpeed() {
            foreach (int speed in StationSimConstants.SupportedSpeeds) {
                var p = new PassengerPose { SimId = Id(AnimePersonBody.Boy), WalkWeight = 1 };
                var a = Render(p);
                double scale = .677 * 699 / (412 * 1.7);
                for (int frame = 1; frame <= 12; frame++) {
                    p.X = p.WalkDistance = frame * speed * 1.15 / 60;
                    Render(p);
                    double phase = p.WalkDistance / (a.Look.Depth * a.Look.WalkStride * scale);
                    Assert.AreEqual((phase % 1) * 1.12, a.ClipTime, .0001, $"{speed}x frame {frame}");
                }
            }
        }
    }
}
