using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Where one (line, track) service stands, in **document axes**: the berth point,
    /// the unit vector along the track's run, the direction sign, and the run lengths
    /// the approach/depart easing needs.
    ///
    /// Every number is derived from the committed document's own track and platform
    /// edge records (the port of `World.computeLineAnchors` /
    /// `trackTrainCentreV` / `connectedRun`), never from a hard-coded world position.
    /// </summary>
    public sealed class TrainBerth {
        public string LineId = "";
        public string TrackId = "";
        public string Stock = "";
        public int Cars;
        /// <summary>The promoted formation's authored model scale (0.98 for Zoo L6).</summary>
        public float Scale = 1f;
        /// <summary>Consist origin on the rail surface: plan x, plan y, elevation.</summary>
        public Vector3 DocumentPosition;
        /// <summary>Unit run direction in the plan, from the track's saved rotation.</summary>
        public Vector2 Facing = Vector2.right;
        /// <summary>Base heading atan2(Facing.y, Facing.x) in radians.</summary>
        public float Yaw;
        /// <summary>Curved crossover/turnout path when this berth routes through a diverging switch.</summary>
        public RailPath Path;
        public bool HasCurve => Path != null && Path.Bends.Count > 0;
        /// <summary>The consist's orientation as it approaches and berths.</summary>
        public int DirectionSign = 1;
        public bool Terminal;
        /// <summary>Half the consist length along the run, metres.</summary>
        public float HalfLength;
        /// <summary>Metres of connected rail behind the berth (toward the −facing end).</summary>
        public float ApproachRun;
        /// <summary>Metres of connected rail ahead of the berth (toward the +facing end).</summary>
        public float DepartRun;
        /// <summary>A point on the platform that faces this track, in document axes.</summary>
        public Vector3 PlatformPoint;
        /// <summary>Document-space points of all platform edges bound to this track (zero, one, or both sides).</summary>
        public readonly List<Vector3> PlatformPoints = new List<Vector3>();
        /// <summary>True when the document binds a platform edge to this track.</summary>
        public bool HasPlatform;
        /// <summary>Track-local platform sides owned by this berth: bit 0 = left (+y), bit 1 = right (−y).</summary>
        public int TrackDoorSides;
        /// <summary>Consist door bank bitmask (bit 0 = +1, bit 1 = −1, 0..3).</summary>
        public int DoorBankMask;
        /// <summary>The bank that faces the platform when no edge exists (the source's `plus`).</summary>
        public int DefaultPlatformBank = 1;
        public StationModuleRecord Track;
        /// <summary>The shared rail datum for this berth (rail surface, cabin floor, platform top).</summary>
        public float RailSurfaceZ;
        public float CabinFloorDocumentZ;
        public float PlatformTopZ;
        /// <summary>The local ±1 edge the conductor rail sits on (0 for overhead).</summary>
        public int ThirdRailSide;

        public string TrainId => LineId + "|" + TrackId;

        public override string ToString() =>
            TrainId + " berth=(" + DocumentPosition.x.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            DocumentPosition.y.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            DocumentPosition.z.ToString("0.###", CultureInfo.InvariantCulture) + ") facing=(" +
            Facing.x.ToString("0.###", CultureInfo.InvariantCulture) + "," +
            Facing.y.ToString("0.###", CultureInfo.InvariantCulture) + ") dir=" + DirectionSign +
            " half=" + HalfLength.ToString("0.###", CultureInfo.InvariantCulture) +
            " run=" + ApproachRun.ToString("0.###", CultureInfo.InvariantCulture) + "/" +
            DepartRun.ToString("0.###", CultureInfo.InvariantCulture) +
            " platform=" + (HasPlatform ? "yes" : "no");
    }

    /// <summary>One instantiated car of a consist (a `Car&lt;n&gt;-…` node of the promoted formation).</summary>
    public sealed class TrainCarView {
        public int Index;
        /// <summary>The authored part the car node names (`TrainLCabLead`, `TrainLMid`, …).</summary>
        public string Part = "";
        public GameObject Root;
        /// <summary>Car centre in document axes when the consist is at its berth.</summary>
        public Vector3 DocumentPosition;
        public StationBox Bounds;
        public bool HasBounds;
        public int LevelMin, LevelMax;
        public Transform Transform => Root != null ? Root.transform : null;
    }

    /// <summary>
    /// One drawn consist, keyed by the session's `lineId|trackId`. It owns the
    /// instantiated promoted formation, the derived berth and the door rig; the
    /// per-frame pose is a pure function of the published
    /// <see cref="StationTrainFrame"/> (phase + phase seconds), exactly like the
    /// source's `World.trainAt`, so applying the same frame twice is the identity.
    /// </summary>
    public sealed class TrainConsistView {
        readonly List<TrainCarView> cars = new List<TrainCarView>();

        public string TrainId = "";
        public string LineId = "";
        public string TrackId = "";
        public string FormationKey = "";
        public string PrefabPath = "";
        public string Stock = "";
        public float Scale = 1f;
        public TrainBerth Berth;
        public GameObject Root;
        public TrainDoorRig Rig;
        StationVisibilityTarget cachedTarget;
        public StationVisibilityTarget Target => ResolveTarget();
        internal StationWorldView World;
        public TrainPhase Phase = TrainPhase.None;
        public double PhaseSeconds;
        public float PhaseAlpha;
        public double LivePhaseSeconds => PhaseSeconds + PhaseAlpha;
        /// <summary>The leaf fraction the frame commanded (before the rig's staging).</summary>
        public float DoorFraction;
        /// <summary>Signed metres along the track facing from the berth (negative on approach).</summary>
        public float OffsetMetres;
        /// <summary>Consist origin in document axes right now.</summary>
        public Vector3 DocumentPosition;
        /// <summary>The bank the document's platform faces today (+1 / −1).</summary>
        public int PlatformBank = 1;
        /// <summary>Bitmask of consist banks facing platforms (bit 0 = +1, bit 1 = −1, 0..3).</summary>
        public int DoorBankMask = 1;
        /// <summary>The standalone `Gangway&lt;n&gt;` roots the promoted formation carries.</summary>
        public readonly List<Transform> Gangways = new List<Transform>();
        /// <summary>The saved track's own storey band (the consist's visibility membership).</summary>
        public int LevelMin, LevelMax;
        public int[] LevelBands = Array.Empty<int>();
        /// <summary>The one world record this consist is registered under (`train:line|track`).</summary>
        public string VisibilityRecordId = "";
        /// <summary>Live line livery & city cab-mark renderer slots captured after compaction.</summary>
        public TrainLiveryBinding LiveryBinding;
        /// <summary>Volumetric headlight/taillight beam cones and optical lamp glares for this consist.</summary>
        public TrainLampRig LampRig;
        internal TrainLampLayout StockLamps;
        /// <summary>Measured passenger-cabin volumes (consist-local) lit by the interior ring lights.</summary>
        public TrainCabinBox[] CabinBoxes = Array.Empty<TrainCabinBox>();
        public bool CabinsUnderground;
        /// <summary>The saved track's document band, used for section classification.</summary>
        public StationBox ConsistBounds;
        public bool HasConsistBounds;
        /// <summary>Leading cab driver seat floor anchor in consist-local Unity coordinates.</summary>
        public bool HasDriverSeat;
        public Vector3 DriverSeatLocalPos;
        public bool DriverExpress;
        public Transform CrewPanel;
        public Vector3 DriverPosition;
        public float DriverYaw = 90f, DriverRise, DriverGait, DriverDistance, DriverDoorTime = -1f;
        public const float CrewDoorInteractStart = .38f;
        public const float CrewDoorPullStart = .44f;
        public const float CrewDoorPullEnd = .52f;
        public const float CrewDoorSwingEnd = .70f;
        public const float CrewReturnShare = .75f;
        public const float CrewOpenWarnProgress = .82f;
        public const float CrewDoorCloseCueProgress = .48f;
        public const float CrewDoorClipDuration = .9f;
        public const float CrewSeatForward = .22f;
        Vector3 panelClosed, threshold, crewHinge;
        Transform hingeCarrier, hingeStraps, hingeLever;
        readonly List<(Transform frame, Transform straps, int side)> crewMounts = new();
        const float LeverRadius = .098f, TopHinge = 2.29f;
        float HingeTravel => DriverExpress ? .13f : .08f;

        // Match crewHinges.ts. Mirror the assembly, including its rotation,
        // for the opposite side. Meshes share the lifetime of the primitive library.
        static readonly Dictionary<(int, int, Vector3), Mesh> hingeMeshes = new();
        Vector3 hingeSection;
        float hingeSetback;
        float HingeInset(float y) => Mathf.Max((hingeSection.x-y)*hingeSection.z, (y-hingeSection.x)*hingeSection.y);

        // Straight shared pin axis. Only the mounting blocks and rotating
        // straps vary in depth along the tapered wall.
        internal void FitCrewHinges(Vector3 section) {
            if (crewMounts.Count == 0 || section == hingeSection) return;
            hingeSection = section;
            float next = Mathf.Max(HingeInset(.90f), HingeInset(2.49f));
            float shift = Scale * (next - hingeSetback);
            crewHinge.z -= crewSide * shift;
            hingeSetback = next;
            foreach (var (frame, straps, side) in crewMounts) {
                frame.localPosition -= Vector3.forward * (side * shift);
                frame.GetComponent<MeshFilter>().sharedMesh = HingeMesh(0);
                straps.GetComponent<MeshFilter>().sharedMesh = HingeMesh(2);
            }
        }

        Mesh HingeMesh(int part) {
            int stock = DriverExpress ? 1 : 0;
            var key = (stock, part, hingeSection);
            if (hingeMeshes.TryGetValue(key, out var cached) && cached) return cached;
            var shapes = new List<CombineInstance>();
            void Add(float x, float y, float z, float w, float h, float d, bool pin = false) {
                shapes.Add(new CombineInstance {
                    mesh = pin ? BoothModuleViews.UnitCylinder(8, false) : BoothModuleViews.Cube(),
                    transform = Matrix4x4.TRS(new Vector3(x, y, z), Quaternion.identity, new Vector3(w, h, d))
                });
            }
            void Axle(float x, float y, float z, float radius, float length) {
                shapes.Add(new CombineInstance {
                    mesh = BoothModuleViews.UnitCylinder(8, false),
                    transform = Matrix4x4.TRS(new Vector3(x, y, z), Quaternion.Euler(0, 0, 90),
                        new Vector3(radius, length, radius))
                });
            }
            foreach (float y in new[] { 1.025f, 1.515f, TopHinge }) {
                bool drive = y == TopHinge;
                float extension = hingeSetback - HingeInset(y);
                float reach = DriverExpress ? (y < 1.1f ? .076f : drive ? .105f : .094f) : .022f + extension;
                if (part == 0) {
                    // Leave a 40 mm slot between the housing lips for the sliding shoe.
                    float back = drive ? -.103f : -.056f, front = -.022f;
                    float w = front - back, x = (front + back) / 2, z = -HingeTravel / 2;
                    float h = drive ? .227f : .096f, centre = y + h / 2 - .048f;
                    if (extension > 0) Add(back+.009f, centre, .028f+extension/2, .018f, h-.012f, extension+.008f);
                    Add(back + .004f, centre, z, .008f, h - .016f, HingeTravel + .04f);
                    Add(x, y - .044f, z, w, .008f, HingeTravel + .04f);
                    Add(x, y + h - .052f, z, w, .008f, HingeTravel + .04f);
                    Add(x, centre, -HingeTravel - .026f, w, h, .012f);
                    Add(x, centre, .026f, w, h, .012f);
                    Add(front - .004f, y - .03f, z, .008f, .02f, HingeTravel + .04f);
                    Add(front - .004f, y + h / 2 - .018f, z, .008f, h - .076f, HingeTravel + .04f);
                    foreach (float dy in new[] { -.023f, .023f }) {
                        Add(-.022f, y + dy, z, .006f, .006f, HingeTravel + .048f);
                        Add(-.031f, y + dy * .74f, z, .017f, .006f, HingeTravel + .04f);
                    }
                    foreach (float end in new[] { -HingeTravel - .023f, .023f })
                        Add(-.022f, y, end, .006f, .04f, .006f);
                    foreach (float dy in new[] { -.034f, h - .062f })
                        foreach (float end in new[] { -HingeTravel - .01f, .01f })
                            Axle(front, y + dy, end, .0045f, .004f);
                } else if (part == 1) {
                    float shoe = drive ? -.094f : -.046f;
                    Add(shoe / 2, y, 0, -shoe, .026f, .039f);
                    Add(-.043f, y, 0, .007f, .036f, .039f);
                    Add(shoe + .003f, y, 0, .006f, .078f, .038f);
                    Add(0, y, 0, .017f, .124f, .017f, true);
                } else if (part == 2) {
                    foreach (float dy in new[] { -.047f, .047f })
                        Add(0, y + dy, 0, .021f, .032f, .021f, true);
                    Add(.009f, y, reach / 2 + .009f, .021f, .116f, reach - .008f);
                    Add(.027f, y, reach, .04f, .118f, .022f);
                }
            }
            if (part == 0) {
                Axle(-.069f, TopHinge + .145f, -HingeTravel / 2, .01f, .062f);
            } else if (part == 1) {
                foreach (float dz in new[] { -.014f, .014f })
                    Add(-.076f, TopHinge + .05f, dz, .016f, .077f, .009f);
                Add(-.076f, TopHinge + .088f, 0, .016f, .008f, .037f);
            } else if (part == 3) {
                Add(0, -LeverRadius / 2, 0, .014f, LeverRadius, .026f);
                Axle(0, 0, 0, .021f, .021f);
                Axle(0, -LeverRadius, 0, .016f, .021f);
                Axle(-.016f, -LeverRadius, 0, .009f, .038f);
            }
            var mesh = new Mesh { name = "Crew hinge " + part };
            mesh.CombineMeshes(shapes.ToArray());
            return hingeMeshes[key] = mesh;
        }

        void MountHinges(Vector3 pivot, int nose, int side, bool active, Material lining) {
            Transform Part(string name, int index, Transform parent) {
                var go = new GameObject(name) { layer = Root.layer };
                go.transform.SetParent(parent, false);
                go.AddComponent<MeshFilter>().sharedMesh = HingeMesh(index);
                go.AddComponent<MeshRenderer>().sharedMaterial = lining && (index == 0 || index == 2)
                    ? lining : StationCommonMaterials.SharedStainless();
                return go.transform;
            }
            var frame = Part(active ? "CrewHingeTracks" : "CrewHingeTracksClosed", 0, Root.transform);
            frame.localPosition = new Vector3(pivot.x, 0, pivot.z);
            frame.localScale = new Vector3(nose * Scale, Scale, side * Scale);
            var carrier = Part("CrewHingePins", 1, frame);
            var straps = Part("CrewHingeStraps", 2, carrier);
            var lever = Part("CrewHingeLever", 3, frame);
            lever.localPosition = new Vector3(-.053f, TopHinge + .145f, -HingeTravel / 2);
            lever.localRotation = CrankRotation(0);
            crewMounts.Add((frame, straps, side));
            if (active) {
                hingeCarrier = carrier;
                hingeStraps = straps;
                hingeLever = lever;
            }
        }

        Quaternion CrankRotation(float pull) =>
            Quaternion.AngleAxis(-Mathf.Asin((HingeTravel / 2 - pull) / LeverRadius) * Mathf.Rad2Deg, Vector3.right);

        void PoseHinges(float pull, float angle) {
            hingeLever.localRotation = CrankRotation(pull);
            hingeCarrier.localPosition = Vector3.back * pull;
            hingeStraps.localRotation = Quaternion.AngleAxis(angle, Vector3.up);
        }
        Quaternion panelRotation;
        int crewSide;

        public void BindCrewPanel() {
            DriverPosition = DriverSeatLocalPos + new Vector3(CrewSeatForward * Scale, 0f, 0f);
            var nodes = Root.GetComponentsInChildren<Transform>(true);
            // Older D exports include passenger warning decals on both single cab leaves.
            if (DriverExpress) foreach (var node in nodes) {
                if (node.name != "d-door-motion" || Mathf.Abs(Mathf.Abs(node.localPosition.x) - .83f) > .001f) continue;
                var decal = node.parent.Find("cabin-door-leaf-warnings");
                if (decal) decal.gameObject.SetActive(false);
            }
            crewSide = (DoorBankMask & 1) != 0 ? 1 : -1;
            Material lining = null;
            var root = Root.transform;
            foreach (var node in nodes) {
                if (DriverExpress) {
                    if (node.name != "d-door-motion" || Mathf.Abs(Mathf.Abs(node.localPosition.x) - .83f) > .001f) continue;
                } else if (node.name != "metro-crew-door-plus" && node.name != "metro-crew-door-minus") continue;
                var panel = DriverExpress ? node.parent : node;
                if ((DriverExpress || Stock == "L") && !lining) {
                    foreach (var renderer in panel.GetComponentsInChildren<MeshRenderer>(true)) {
                        foreach (var mat in renderer.sharedMaterials)
                            if (mat && mat.name.StartsWith("cabinLining", StringComparison.Ordinal)) lining = mat;
                    }
                }
                // Measure in consist space, even when the car pivot is at the centreline.
                var bounds = new Bounds();
                bool found = false;
                foreach (var filter in panel.GetComponentsInChildren<MeshFilter>(true)) {
                    if (!filter.sharedMesh) continue;
                    var box = filter.sharedMesh.bounds;
                    var matrix = root.worldToLocalMatrix * filter.transform.localToWorldMatrix;
                    if (!found) bounds = new Bounds(matrix.MultiplyPoint3x4(box.center), Vector3.zero);
                    found = true;
                    for (int i = 0; i < 8; i++) bounds.Encapsulate(matrix.MultiplyPoint3x4(new Vector3(
                        (i & 1) == 0 ? box.min.x : box.max.x, (i & 2) == 0 ? box.min.y : box.max.y,
                        (i & 4) == 0 ? box.min.z : box.max.z)));
                }
                if (!found) continue;
                var centre = bounds.center;
                int nose = centre.x > 0 ? 1 : -1, side = centre.z > 0 ? 1 : -1;
                bool active = HasDriverSeat && DoorBankMask != 0 && nose > 0 && side == crewSide;
                var pivot = new Vector3((nose > 0 ? bounds.min.x : bounds.max.x) + nose * .010f * Scale,
                    centre.y, DriverExpress ? side * 1.49f * Scale : centre.z - side * .03f * Scale);
                MountHinges(pivot, nose, side, active, lining);
                if (!active) continue;
                CrewPanel = panel;
                panelClosed = root.InverseTransformPoint(panel.position);
                panelRotation = Quaternion.Inverse(root.rotation) * panel.rotation;
                crewHinge = pivot;
                threshold = centre;
            }
        }

        public Vector3 CrewDoorDocumentPosition() {
            if (CrewPanel != null) return StationCoordinates.WorldToDocument(CrewPanel.position);
            if (Root != null) return StationCoordinates.WorldToDocument(Root.transform.TransformPoint(DriverSeatLocalPos));
            return DocumentPosition;
        }

        static float LerpAngleRad(float a, float b, float t) {
            float d = (b - a) % (Mathf.PI * 2f);
            if (d > Mathf.PI) d -= Mathf.PI * 2f;
            else if (d < -Mathf.PI) d += Mathf.PI * 2f;
            return a + d * t;
        }

        // The passenger rig also writes D's single leaves. Apply crew travel last.
        public void PoseDriver(float alpha) {
            if (!CrewPanel) return;
            float seconds = (float)PhaseSeconds + Mathf.Clamp01(alpha);
            bool returning = Phase == TrainPhase.Hold;
            float p = Phase == TrainPhase.Berth ? Mathf.Clamp01(seconds / (float)StationSimConstants.TrainBerthHold) :
                returning ? Mathf.Clamp01(1f - seconds / ((float)StationSimConstants.TrainDepartHold * CrewReturnShare)) :
                Phase == TrainPhase.Opening || Phase == TrainPhase.Dwell || Phase == TrainPhase.Closing ? 1f : 0f;
            float Ease(float a, float b, float v) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(a, b, v));
            DriverRise = Ease(0f, .16f, p);
            float width = TrainConsist.TryStock(Stock, out var facts) ? facts.Width : 3f;
            float sitX = DriverSeatLocalPos.x + CrewSeatForward * Scale;
            float standX = threshold.x + (DriverExpress ? .14f : .06f) * Scale;
            float standZ = crewSide * (width * .5f - (DriverExpress ? .95f : .78f)) * Scale;
            float walkDx = standX - sitX;
            float walkDz = standZ - DriverSeatLocalPos.z;
            float walkDist = Mathf.Sqrt(walkDx * walkDx + walkDz * walkDz);
            float approach = Ease(.14f, .40f, p);
            // Match driverMotion.ts: driver walks to the door first, reaches out to unseat and swing it, then walks out.
            var pivot = crewHinge;
            float pull = HingeTravel * Ease(CrewDoorPullStart, CrewDoorPullEnd, p);
            float angle = 90f * Ease(CrewDoorPullEnd, CrewDoorSwingEnd, p);
            PoseHinges(pull, angle);
            pivot.z -= crewSide * Scale * pull;
            var swing = Quaternion.AngleAxis(crewSide * angle, Vector3.up);
            CrewPanel.SetPositionAndRotation(Root.transform.TransformPoint(pivot + swing * (panelClosed - crewHinge)),
                Root.transform.rotation * swing * panelRotation);
            bool interacting = p > CrewDoorInteractStart && p < CrewDoorSwingEnd;
            if (interacting) {
                float doorU = (p - CrewDoorInteractStart) / (CrewDoorSwingEnd - CrewDoorInteractStart);
                DriverDoorTime = (returning ? 1f - doorU : doorU) * CrewDoorClipDuration;
            } else {
                DriverDoorTime = -1f;
            }
            float exit = Ease(CrewDoorSwingEnd, .92f, p);
            float exitDx = threshold.x - standX;
            float exitDz = crewSide * (width * .5f + .52f) * Scale - standZ;
            float dx = walkDx * approach + exitDx * exit;
            float dz = walkDz * approach + exitDz * exit;
            float dy = (TrainConsistGeometry.CabinFloorZ * Scale - DriverSeatLocalPos.y) * approach;
            if (!DriverExpress) dy += Scale * .18f * Ease(.75f, .82f, p) * (1f - Ease(.82f, .90f, p));
            DriverPosition = new Vector3(sitX + dx, DriverSeatLocalPos.y + dy, DriverSeatLocalPos.z + dz);
            float doorYaw = crewSide * Mathf.PI * .5f;
            float watchYaw = crewSide * Mathf.PI;
            float toDoorYaw = walkDist > .25f * Scale ? Mathf.Atan2(walkDz, walkDx) : doorYaw;
            float toSeatYaw = walkDist > .25f * Scale ? Mathf.Atan2(-walkDz, -walkDx) : 0f;
            float yawRad;
            if (!returning) {
                yawRad = LerpAngleRad(0f, toDoorYaw, Ease(.04f, .20f, p));
                yawRad = LerpAngleRad(yawRad, doorYaw, Ease(.32f, .43f, p));
                yawRad = LerpAngleRad(yawRad, watchYaw, Ease(.86f, 1f, p));
            } else {
                float q = 1f - p;
                float inwardYaw = -doorYaw;
                yawRad = LerpAngleRad(watchYaw, inwardYaw, Ease(0f, .12f, q));
                yawRad += crewSide * Mathf.PI * Ease(.26f, .36f, q);
                yawRad = LerpAngleRad(yawRad, toSeatYaw, Ease(.58f, .68f, q));
                yawRad = LerpAngleRad(yawRad, 0f, Ease(.82f, .96f, q));
            }
            DriverYaw = 90f - yawRad * Mathf.Rad2Deg;
            float pathDist = walkDist * approach + Mathf.Sqrt(exitDx * exitDx + exitDz * exitDz) * exit;
            DriverDistance = pathDist * (returning ? -1f : 1f);
            float gait1 = walkDist > .08f * Scale ? Ease(.14f, .20f, p) * (1f - Ease(.34f, .40f, p)) : 0f;
            float gait2 = Ease(.70f, .76f, p) * (1f - Ease(.87f, .93f, p));
            DriverGait = Mathf.Max(gait1, gait2);
        }

        /// <summary>The service run this consist last showed; a new run never blends from the old.</summary>
        public int ServiceSequence;
        /// <summary>The last two tick targets, so a rendered frame can sample between them.</summary>
        bool hasSample;
        TrainPhase samplePhase;
        double samplePhaseSeconds;
        float sampleOffset;
        float previousSampleOffset;
        float lastVisibilityOffset = float.NaN;
        bool curveRestCaptured;
        Vector3[] carRestPosInRoot;
        Quaternion[] carRestRotInRoot;
        Vector3[] gangwayRestPosInRoot;
        Quaternion[] gangwayRestRotInRoot;

        internal void CaptureCurveRestPoses() {
            if (Root == null || cars.Count == 0) return;
            var rootT = Root.transform;
            var rootInvRot = Quaternion.Inverse(rootT.rotation);
            carRestPosInRoot = new Vector3[cars.Count];
            carRestRotInRoot = new Quaternion[cars.Count];
            for (int i = 0; i < cars.Count; i++) {
                var carT = cars[i]?.Transform;
                if (carT == null) continue;
                carRestPosInRoot[i] = rootT.InverseTransformPoint(carT.position);
                carRestRotInRoot[i] = rootInvRot * carT.rotation;
            }
            if (Gangways.Count > 0) {
                gangwayRestPosInRoot = new Vector3[Gangways.Count];
                gangwayRestRotInRoot = new Quaternion[Gangways.Count];
                for (int i = 0; i < Gangways.Count; i++) {
                    var gw = Gangways[i];
                    if (gw == null) continue;
                    gangwayRestPosInRoot[i] = rootT.InverseTransformPoint(gw.position);
                    gangwayRestRotInRoot[i] = rootInvRot * gw.rotation;
                }
            }
            curveRestCaptured = true;
        }

        public IReadOnlyList<TrainCarView> CarViews => cars;
        public int Cars => cars.Count;
        public bool Visible => Root != null && Root.activeSelf;
        public bool DoorsOpen => Rig != null &&
            (((DoorBankMask & 1) != 0 && Rig.Plus > 1e-4f) ||
             ((DoorBankMask & 2) != 0 && Rig.Minus > 1e-4f));

        internal void AddCar(TrainCarView car) => cars.Add(car);

        /// <summary>Forget the interpolation pair after a seek/restart/switch.</summary>
        public void ForgetSample() => hasSample = false;

        StationVisibilityTarget ResolveTarget() =>
            cachedTarget != null ? cachedTarget : (cachedTarget = Root != null ? Root.GetComponent<StationVisibilityTarget>() : null);

        /// <summary>
        /// Park the consist between services. The interpolation pair is dropped (the next
        /// dispatch starts from its own approach pose, never from the last departure), both
        /// door banks are shut, and the root — not a renderer flag — is the eligibility gate,
        /// so the level/section pass in `StationVisibilityTarget.Apply` cannot show it again.
        /// </summary>
        public void Retire() {
            ForgetSample();
            if (Rig != null) {
                Rig.SetBank(1, 0f);
                Rig.SetBank(-1, 0f);
            }
            DoorFraction = 0f;
            DoorWarningLights.ApplyTrainDoorLamps(LiveryBinding, DoorWarningMode.Off, 0f);
            Phase = TrainPhase.None;
            PhaseSeconds = 0;
            PhaseAlpha = 0f;
            PoseDriver(0f);
            ServiceSequence = 0;
            // Back on its mark: a parked consist has no pose of its own, and a restart that
            // publishes `None` leaves the previous departure offset in no place at all.
            OffsetMetres = 0f;
            lastVisibilityOffset = float.NaN;
            Place();
            if (Root != null && Root.activeSelf) Root.SetActive(false);
            var target = ResolveTarget();
            if (target != null && !target.parked) {
                target.parked = true;
                World?.Visibility?.ApplyTarget(target);
            }
        }

        /// <summary>
        /// Make the consist drawable. Called only after the frame's first pose and the door
        /// banks have been written, so a consist never flashes at the berth or with open
        /// doors from its previous service.
        /// </summary>
        public void Mount() {
            if (Root != null && !Root.activeSelf) Root.SetActive(true);
            var target = ResolveTarget();
            if (target == null) return;
            bool unparked = target.parked;
            target.parked = false;
            var visibility = World?.Visibility;
            bool sectionMoved = visibility != null && visibility.SectionClipping &&
                (float.IsNaN(lastVisibilityOffset) || Mathf.Abs(OffsetMetres - lastVisibilityOffset) > 1e-4f);
            if (unparked || sectionMoved) {
                lastVisibilityOffset = OffsetMetres;
                visibility?.ApplyTarget(target);
            }
        }

        /// <summary>
        /// Place the consist from one published frame. Nothing reads a wall clock:
        /// the offset is `trainAt(train)` on the derived berth, and the phase that has
        /// no run (berth/opening/dwell/closing/hold and a cleared `None`) stands at
        /// the mark exactly.
        /// </summary>
        public void Apply(StationTrainFrame frame) =>
            ApplyPose(frame.Phase, frame.PhaseSeconds, frame.ServiceSequence, frame.DoorFraction, 1f);

        /// <summary>
        /// Place the consist for a rendered frame that falls inside the tick interval:
        /// the target offset is refreshed only when the frame's phase/phase-seconds
        /// change (a tick), and the pose samples from the previous target to the current
        /// one by <paramref name="alpha"/>. That is what makes an approach or a departure
        /// continuous instead of one jump per simulated second (RCA 14 §5.2).
        ///
        /// It snaps rather than blends when the previous target is not a compatible
        /// adjacent position on the phase curve: a phase change or a backwards phase
        /// clock (a seek). The sink also calls <see cref="ForgetSample"/> for a session
        /// switch or a restart, so nothing blends across a station that no longer exists.
        /// </summary>
        public void Apply(StationTrainFrame frame, float alpha) =>
            ApplyPose(frame.Phase, frame.PhaseSeconds, frame.ServiceSequence, frame.DoorFraction, alpha);

        /// <summary>
        /// Scalar-argument pose application. Kept separate and non-inlined from the
        /// by-value <see cref="StationTrainFrame"/> overload to avoid an MSVC 14.51
        /// IL2CPP x64 optimizer bug that miscompiled store-forwarding of `frame.Phase`
        /// into `TrainConsistGeometry.OffsetMetres` as `mov ecx, ebx` (passing the
        /// low 32 bits of `&amp;frame` instead of `frame.Phase`, pinning every train
        /// to `OffsetMetres = 0`).
        /// </summary>
        [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
        public void ApplyPose(TrainPhase phase, double phaseSeconds, int serviceSequence, double doorFraction, float alpha) {
            float target = TrainConsistGeometry.OffsetMetres(phase, phaseSeconds, Berth);
            Phase = phase;
            PhaseSeconds = phaseSeconds;
            PhaseAlpha = Mathf.Clamp01(alpha);
            ServiceSequence = serviceSequence;
            DoorFraction = Mathf.Clamp01((float)doorFraction);
            if (!hasSample) {
                previousSampleOffset = sampleOffset = target;
                hasSample = true;
            } else if (phase != samplePhase || phaseSeconds < samplePhaseSeconds) {
                // Not an adjacent position on the same curve: a phase change (the
                // approach ends at the mark, a departure starts there, so the snap is
                // visually continuous) or a phase clock that went backwards (a seek).
                previousSampleOffset = sampleOffset = target;
            } else if (phaseSeconds != samplePhaseSeconds) {
                previousSampleOffset = sampleOffset;
                sampleOffset = target;
            }
            samplePhase = phase;
            samplePhaseSeconds = phaseSeconds;
            if (alpha >= 1f) OffsetMetres = sampleOffset;
            else if (alpha <= 0f) OffsetMetres = previousSampleOffset;
            else OffsetMetres = Mathf.Lerp(previousSampleOffset, sampleOffset, alpha);
            Place();
        }

        /// <summary>Write the current offset onto the transform (document → Unity once).</summary>
        public void Place() {
            if (Root == null || Berth == null) return;
            var front = Berth.Facing * Berth.DirectionSign;
            float baseFrontYawRad = Mathf.Atan2(front.y, front.x);
            var baseRootRot = Quaternion.Euler(0f, -baseFrontYawRad * Mathf.Rad2Deg, 0f);
            if (Berth.HasCurve) {
                var here = StationRailSwitch.EvalRailPose(Berth.Path, OffsetMetres);
                var doc = new Vector3(
                    Berth.DocumentPosition.x + (float)(here.X * Berth.Facing.x - here.Y * Berth.Facing.y),
                    Berth.DocumentPosition.y + (float)(here.X * Berth.Facing.y + here.Y * Berth.Facing.x),
                    Berth.DocumentPosition.z);
                Root.transform.SetPositionAndRotation(StationCoordinates.Point(doc), baseRootRot);
                DocumentPosition = doc;
                if (curveRestCaptured && carRestPosInRoot != null && carRestPosInRoot.Length == cars.Count) {
                    float carSpan = (TrainConsist.TryStock(Stock, out var stockFacts) ? stockFacts.Length : 22f) * (Scale > 0f ? Scale : 1f);
                    for (int i = 0; i < cars.Count; i++) {
                        var car = cars[i];
                        var carT = car?.Transform;
                        if (carT == null) continue;
                        var rest = carRestPosInRoot[i];
                        double carDist = OffsetMetres + rest.x * Berth.DirectionSign;
                        var cp = StationRailSwitch.EvalCarPose(Berth.Path, carDist, carSpan);
                        var carDoc = new Vector3(
                            Berth.DocumentPosition.x + (float)(cp.X * Berth.Facing.x - cp.Y * Berth.Facing.y),
                            Berth.DocumentPosition.y + (float)(cp.X * Berth.Facing.y + cp.Y * Berth.Facing.x),
                            Berth.DocumentPosition.z + rest.y);
                        float carYawDeg = -(baseFrontYawRad + (float)cp.Yaw) * Mathf.Rad2Deg;
                        carT.SetPositionAndRotation(StationCoordinates.Point(carDoc),
                            Quaternion.Euler(0f, carYawDeg, 0f) * carRestRotInRoot[i]);
                        car.DocumentPosition = carDoc;
                    }
                    if (gangwayRestPosInRoot != null && gangwayRestPosInRoot.Length == Gangways.Count) {
                        for (int i = 0; i < Gangways.Count; i++) {
                            var gw = Gangways[i];
                            if (gw == null) continue;
                            var rest = gangwayRestPosInRoot[i];
                            double gwDist = OffsetMetres + rest.x * Berth.DirectionSign;
                            var gp = StationRailSwitch.EvalRailPose(Berth.Path, gwDist);
                            var gwDoc = new Vector3(
                                Berth.DocumentPosition.x + (float)(gp.X * Berth.Facing.x - gp.Y * Berth.Facing.y),
                                Berth.DocumentPosition.y + (float)(gp.X * Berth.Facing.y + gp.Y * Berth.Facing.x),
                                Berth.DocumentPosition.z + rest.y);
                            float gwYawDeg = -(baseFrontYawRad + (float)gp.Yaw) * Mathf.Rad2Deg;
                            gw.SetPositionAndRotation(StationCoordinates.Point(gwDoc),
                                Quaternion.Euler(0f, gwYawDeg, 0f) * gangwayRestRotInRoot[i]);
                        }
                    }
                } else {
                    for (int i = 0; i < cars.Count; i++) {
                        var car = cars[i];
                        if (car.Root == null) continue;
                        car.DocumentPosition = StationCoordinates.WorldToDocument(car.Root.transform.position);
                    }
                }
                return;
            }
            var document = new Vector3(
                Berth.DocumentPosition.x + Berth.Facing.x * OffsetMetres,
                Berth.DocumentPosition.y + Berth.Facing.y * OffsetMetres,
                Berth.DocumentPosition.z);
            Root.transform.SetPositionAndRotation(StationCoordinates.Point(document), baseRootRot);
            DocumentPosition = document;
            for (int i = 0; i < cars.Count; i++) {
                var car = cars[i];
                if (car.Root == null) continue;
                car.DocumentPosition = StationCoordinates.WorldToDocument(car.Root.transform.position);
            }
        }

        public override string ToString() =>
            TrainId + " " + FormationKey + " cars=" + Cars + " " + Phase +
            " t=" + PhaseSeconds.ToString("0.##", CultureInfo.InvariantCulture) +
            " offset=" + OffsetMetres.ToString("0.###", CultureInfo.InvariantCulture) +
            " door=" + DoorFraction.ToString("0.###", CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// The derivations behind <see cref="TrainBerth"/>: ports of the TypeScript
    /// rolling-stock geometry (`sim/track.ts`, `World.computeLineAnchors`,
    /// `World.connectedRun`, `World.trainAt`). Pure functions over the committed
    /// document, so a test can prove a car sits on the rail without a scene.
    /// </summary>
    public static class TrainConsistGeometry {
        /// <summary>`CABIN_FLOOR_Z` (`sim/stock.ts`): the car floor above the model origin.</summary>
        public const float CabinFloorZ = StationRailGeometry.CabinFloorZ;
        /// <summary>`trackTrainCentreV`'s platform clearance, metres.</summary>
        public const float PlatformGap = StationRailGeometry.PlatformGap;

        public static int NormTurn(int rotation) => ((rotation % 4) + 4) % 4;

        /// <summary>`rotateLocal`: a track-local offset (along, across) → plan offset.</summary>
        public static Vector2 RotateLocal(int rotation, float along, float across) {
            switch (NormTurn(rotation)) {
                case 1: return new Vector2(-across, along);
                case 2: return new Vector2(-along, -across);
                case 3: return new Vector2(across, -along);
                default: return new Vector2(along, across);
            }
        }

        public static Vector2 RotateLocal(double rotation, float along, float across) {
            StationBlockAxis.RotateLocal(rotation, along, across, out double x, out double y);
            return new Vector2((float)x, (float)y);
        }

        /// <summary>`trackFacing`: the unit run direction of a track at this rotation.</summary>
        public static Vector2 Facing(int rotation) => RotateLocal(rotation, 1f, 0f);
        public static Vector2 Facing(double rotation) => RotateLocal(rotation, 1f, 0f);

        /// <summary>`trackSide`: the unit across direction (local +y) of a track.</summary>
        public static Vector2 Side(int rotation) => RotateLocal(rotation, 0f, 1f);
        public static Vector2 Side(double rotation) => RotateLocal(rotation, 0f, 1f);

        public static int Depth(StationModuleRecord track) => Mathf.Max(1, track.Depth);

        public static bool IsTunnelOrBridge(StationModuleRecord track) =>
            track.Config.Bool("tunnel") || track.Config.Bool("bridge");

        /// <summary>
        /// `StationSessionDocument.ServiceTracks`: the platform tracks a line runs a
        /// consist on, in document order; tunnel/bridge runs are extensions unless the
        /// line owns nothing else. The ids here are exactly the ids the session
        /// publishes, so a view always has a frame to answer.
        /// </summary>
        public static List<StationModuleRecord> ServiceTracks(StationDocument document, string lineId) {
            var bound = new List<StationModuleRecord>();
            if (document == null || string.IsNullOrEmpty(lineId)) return bound;
            for (int i = 0; i < document.Modules.Count; i++) {
                var module = document.Modules[i];
                if (module.Type != "track") continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                bound.Add(module);
            }
            var platforms = new List<StationModuleRecord>();
            for (int i = 0; i < bound.Count; i++) if (!IsTunnelOrBridge(bound[i])) platforms.Add(bound[i]);
            return platforms.Count > 0 ? platforms : bound;
        }

        /// <summary>Indexed overload of <see cref="ServiceTracks(StationDocument, string)"/> scanning only track modules.</summary>
        public static List<StationModuleRecord> ServiceTracks(StationIndex index, string lineId) {
            var bound = new List<StationModuleRecord>();
            if (index == null || string.IsNullOrEmpty(lineId)) return bound;
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (module == null) continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                bound.Add(module);
            }
            var platforms = new List<StationModuleRecord>();
            for (int i = 0; i < bound.Count; i++) if (!IsTunnelOrBridge(bound[i])) platforms.Add(bound[i]);
            return platforms.Count > 0 ? platforms : bound;
        }

        /// <summary>The platform edge that boards this track (`cfg.from`, else a direction match).</summary>
        public static StationModuleRecord PlatformEdgeFor(StationDocument document, StationModuleRecord track, string lineId, string direction) {
            if (document == null || track == null) return null;
            StationModuleRecord byDirection = null;
            for (int i = 0; i < document.Modules.Count; i++) {
                var module = document.Modules[i];
                if (module.Type != "platform-edge") continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                var from = module.Config.Text("from");
                if (from.Length > 0) {
                    if (string.Equals(from, track.Id, StringComparison.Ordinal)) return module;
                    continue;
                }
                if (byDirection != null) continue;
                if (string.Equals(module.Config.Text("dir"), direction, StringComparison.Ordinal)) byDirection = module;
            }
            return byDirection;
        }

        /// <summary>Indexed overload of <see cref="PlatformEdgeFor(StationDocument, StationModuleRecord, string, string)"/> scanning only platform-edge modules.</summary>
        public static StationModuleRecord PlatformEdgeFor(StationIndex index, StationModuleRecord track, string lineId, string direction) {
            if (index == null || track == null) return null;
            StationModuleRecord byDirection = null;
            var edges = index.ModulesOfType("platform-edge");
            for (int i = 0; i < edges.Count; i++) {
                var module = edges[i];
                if (module == null) continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                var from = module.Config.Text("from");
                if (from.Length > 0) {
                    if (string.Equals(from, track.Id, StringComparison.Ordinal)) return module;
                    continue;
                }
                if (byDirection != null) continue;
                if (string.Equals(module.Config.Text("dir"), direction, StringComparison.Ordinal)) byDirection = module;
            }
            return byDirection;
        }

        static void SelectBerthPlatformEdges(StationIndex index, StationModuleRecord track,
            string lineId, string direction, List<StationModuleRecord> output) {
            if (output == null) return;
            output.Clear();
            if (index == null || track == null || IsTunnelOrBridge(track)) return;
            var edges = index.ModulesOfType("platform-edge");
            List<StationModuleRecord> legacy = null;
            for (int i = 0; i < edges.Count; i++) {
                var module = edges[i];
                if (module == null) continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                var from = module.Config.Text("from");
                if (from.Length > 0) {
                    if (string.Equals(from, track.Id, StringComparison.Ordinal)) output.Add(module);
                    continue;
                }
                if (output.Count == 0 && string.Equals(module.Config.Text("dir"), direction, StringComparison.Ordinal)) {
                    if (legacy == null) legacy = new List<StationModuleRecord>(2);
                    legacy.Add(module);
                }
            }
            if (output.Count == 0 && legacy != null) {
                for (int i = 0; i < legacy.Count; i++) output.Add(legacy[i]);
            }
        }

        static float TrainCentreAcross(StationModuleRecord track, float vehicleWidth, StationIndex index,
            string lineId, string lineDirection) {
            if (track == null) return 0f;
            float depth = Depth(track);
            if (IsTunnelOrBridge(track)) return depth * .5f;
            var direction = track.Config.Text("dir");
            if (direction.Length == 0) direction = string.IsNullOrEmpty(lineDirection) ? "up" : lineDirection;
            var selected = new List<StationModuleRecord>(2);
            SelectBerthPlatformEdges(index, track, lineId, direction, selected);
            if (selected.Count == 0) return depth * .5f;
            bool hasLeft = false, hasRight = false;
            for (int i = 0; i < selected.Count; i++) {
                if (string.Equals(selected[i].Config.Text("side"), "left", StringComparison.Ordinal)) hasLeft = true;
                else hasRight = true;
            }
            if (hasLeft && hasRight) return depth * .5f;
            if (hasLeft) {
                float low = vehicleWidth * .5f;
                float high = depth - PlatformGap - vehicleWidth * .5f;
                return low <= high ? Mathf.Min(high, Mathf.Max(low, depth * .5f)) : low;
            }
            float rightLow = PlatformGap + vehicleWidth * .5f;
            float rightHigh = depth - vehicleWidth * .5f;
            return rightLow <= rightHigh ? Mathf.Min(rightHigh, Mathf.Max(rightLow, depth * .5f)) : rightHigh;
        }

        /// <summary>
        /// `trackTrainCentreV`: the vehicle centre across the bed, measured from the
        /// bed's local −y edge. A platform edge pulls the consist toward its own side;
        /// platforms on both sides (Spanish solution) keep it centred.
        /// </summary>
        public static float TrainCentreV(StationModuleRecord track, float vehicleWidth, StationDocument document,
            string lineId, string lineDirection) =>
            StationRailGeometry.TrainCentreAcross(track, vehicleWidth, document, lineId, lineDirection);

        /// <summary>
        /// `World.connectedRun`: how far the consist can run past its berth before the
        /// collinear rails of the same line and storey end, in metres. The berth sits
        /// half a cell in from the track record's origin corner (`centre = w/2`).
        /// </summary>
        public static void ConnectedRun(StationDocument document, StationModuleRecord track, out float back, out float forward) {
            ConnectedRunCore(document?.Modules, track, out back, out forward, out _, out _);
        }

        /// <summary>Indexed overload of <see cref="ConnectedRun(StationDocument, StationModuleRecord, out float, out float)"/> scanning only track modules.</summary>
        public static void ConnectedRun(StationIndex index, StationModuleRecord track, out float back, out float forward) {
            ConnectedRunCore(index?.ModulesOfType("track"), track, out back, out forward, out _, out _);
        }

        static void ConnectedRunCore(IReadOnlyList<StationModuleRecord> candidates, StationModuleRecord track,
            out float back, out float forward, out bool backStopped, out bool forwardStopped, out RailPath path) {
            float centre = track.Width * .5f;
            back = centre;
            forward = track.Width - centre;
            int trackStopper = StationRailGeometry.BridgeStopperEnd(track.Config.Text("bridgeStopper"));
            backStopped = trackStopper < 0;
            forwardStopped = trackStopper > 0;
            path = null;
            if (candidates == null) return;
            double rot = track.EffectiveRotation;
            double offX = track.HasRailOffset ? track.RailOffsetX : 0.0;
            double offY = track.HasRailOffset ? track.RailOffsetY : 0.0;
            float depth = Depth(track);
            string lineId = track.Config.Text("line");
            var spans = new List<(float lo, float hi, bool startStopped, bool endStopped)>();
            List<RailTrackSpec> lineTrackSpecs = null;
            bool anyDiversion = false;
            for (int i = 0; i < candidates.Count; i++) {
                var module = candidates[i];
                if (module == null || module.Type != "track") continue;
                if (!string.Equals(module.Config.Text("line"), lineId, StringComparison.Ordinal)) continue;
                if (module.Z != track.Z) continue;
                double mRot = module.EffectiveRotation;
                if (Math.Abs(mRot - rot) > 1e-6) continue;
                if (module.Diversion.HasValue || module.JunctionSide != 0) anyDiversion = true;
                (lineTrackSpecs ??= new List<RailTrackSpec>(8)).Add(new RailTrackSpec(
                    module.Id, lineId, module.X, module.Y, module.Z,
                    Math.Max(1, module.Width), Math.Max(1, module.Depth), mRot,
                    module.HasRailOffset ? module.RailOffsetX : 0.0,
                    module.HasRailOffset ? module.RailOffsetY : 0.0,
                    module.Diversion, module.JunctionSide));
                if (module.Diversion.HasValue) continue;
                double mOffX = module.HasRailOffset ? module.RailOffsetX : 0.0;
                double mOffY = module.HasRailOffset ? module.RailOffsetY : 0.0;
                StationBlockAxis.RailLocal(track.X, track.Y, rot, offX, offY, module.X + mOffX, module.Y + mOffY, out double alongD, out double acrossD);
                if (acrossD >= depth - 1e-4 || acrossD + Depth(module) <= 1e-4) continue;
                int stopper = StationRailGeometry.BridgeStopperEnd(module.Config.Text("bridgeStopper"));
                spans.Add(((float)alongD, (float)alongD + module.Width, stopper < 0, stopper > 0));
            }
            if (anyDiversion && lineTrackSpecs != null) {
                var originSpec = new RailTrackSpec(
                    track.Id, lineId, track.X, track.Y, track.Z,
                    Math.Max(1, track.Width), Math.Max(1, track.Depth), rot,
                    offX, offY, track.Diversion, track.JunctionSide);
                var built = StationRailSwitch.BuildRailPath(originSpec, lineTrackSpecs);
                if (built != null) {
                    path = built;
                    back = (float)built.Back;
                    forward = (float)built.Fwd;
                    return;
                }
            }
            spans.Sort((a, b) => a.lo.CompareTo(b.lo));
            float low = 0f, high = track.Width;
            for (int i = 0; i < spans.Count; i++) {
                var span = spans[i];
                if (span.lo > high + 1e-3f || span.hi < -1e-3f) continue;
                if (span.hi > high) {
                    high = span.hi;
                    forwardStopped = span.endStopped;
                } else if (Mathf.Abs(span.hi - high) < 1e-3f && span.endStopped) {
                    forwardStopped = true;
                }
            }
            for (int i = spans.Count - 1; i >= 0; i--) {
                var span = spans[i];
                if (span.hi < low - 1e-3f || span.lo > track.Width + 1e-3f) continue;
                if (span.lo < low) {
                    low = span.lo;
                    backStopped = span.startStopped;
                } else if (Mathf.Abs(span.lo - low) < 1e-3f && span.startStopped) {
                    backStopped = true;
                }
            }
            back = centre - low;
            forward = high - centre;
        }

        static void ConnectedRunCore(IReadOnlyList<StationModuleRecord> candidates, StationModuleRecord track,
            out float back, out float forward, out bool backStopped, out bool forwardStopped) =>
            ConnectedRunCore(candidates, track, out back, out forward, out backStopped, out forwardStopped, out _);

        /// <summary>The source's `dirSign`: the track's own direction, else the line's.</summary>
        public static int DirectionSign(StationModuleRecord track, StationLineRecord line) {
            var direction = track.Config.Text("dir");
            if (string.Equals(direction, "down", StringComparison.OrdinalIgnoreCase)) return -1;
            if (string.Equals(direction, "up", StringComparison.OrdinalIgnoreCase)) return 1;
            // The source falls back to `line.travelSign`; the typed line keeps the
            // direction label, which is the same sign for every authored save.
            return line != null && string.Equals(line.Direction, "down", StringComparison.OrdinalIgnoreCase) ? -1 : 1;
        }

        /// <summary>Stock width in metres, before the promoted model scale (`STOCK[stock].width`).</summary>
        public static float StockWidth(string stock) =>
            TrainConsist.TryStock(stock, out var facts) ? facts.Width : 3f;

        /// <summary>
        /// The whole berth derivation for one track. Returns false with a stable
        /// reason when the record cannot be placed (a line with no track, an empty box).
        /// </summary>
        public static bool TryBerth(StationDocument document, StationLineRecord line, StationModuleRecord track,
            float scale, out TrainBerth berth, out string failure) =>
            TryBerth(document, null, line, track, scale, out berth, out failure);

        /// <summary>
        /// Indexed overload of <see cref="TryBerth(StationDocument, StationLineRecord, StationModuleRecord, float, out TrainBerth, out string)"/>
        /// scanning only track and platform-edge modules when <paramref name="index"/> is supplied.
        /// </summary>
        public static bool TryBerth(StationDocument document, StationIndex index, StationLineRecord line, StationModuleRecord track,
            float scale, out TrainBerth berth, out string failure) {
            berth = null;
            failure = "";
            if (line == null) { failure = "no-line"; return false; }
            if (track == null) { failure = "no-track"; return false; }
            if (track.Width < 1) { failure = "track-width"; return false; }
            float modelScale = scale > 0f ? scale : 1f;
            double rotation = track.EffectiveRotation;
            var facing = Facing(rotation);
            float width = StationRailGeometry.StockWidth(line.Stock) * modelScale;
            float across = index != null
                ? TrainCentreAcross(track, width, index, line.Id, line.Direction)
                : StationRailGeometry.TrainCentreAcross(track, width, document, line.Id, line.Direction);
            StationBlockAxis.RailPoint(
                track.X, track.Y, rotation,
                track.HasRailOffset ? track.RailOffsetX : 0.0,
                track.HasRailOffset ? track.RailOffsetY : 0.0,
                (track.Width - 1) * .5, across - .5, out double px, out double py);
            var position = new Vector3(
                (float)px + .5f,
                (float)py + .5f,
                StationRailGeometry.TrainOriginFor(track, modelScale));
            float back, forward;
            bool backStopped, forwardStopped;
            RailPath railPath;
            if (index != null) ConnectedRunCore(index.ModulesOfType("track"), track, out back, out forward, out backStopped, out forwardStopped, out railPath);
            else ConnectedRunCore(document?.Modules, track, out back, out forward, out backStopped, out forwardStopped, out railPath);
            var direction = track.Config.Text("dir");
            if (direction.Length == 0) direction = line.Direction;
            var selectedEdges = new List<StationModuleRecord>(2);
            if (index != null) SelectBerthPlatformEdges(index, track, line.Id, direction, selectedEdges);
            else StationRailGeometry.SelectBerthPlatformEdges(document, track, line.Id, direction, selectedEdges);
            bool terminal = direction == StationTrainPose.TerminalDirection;
            int dirSign = terminal ? StationTrainPose.TerminalApproachSign(track.Width, back, forward, backStopped, forwardStopped) : DirectionSign(track, line);
            float approachRun = dirSign >= 0 ? back : forward;
            float departRun = terminal ? approachRun : (dirSign >= 0 ? forward : back);
            List<ModuleFacts> edgeFacts;
            if (index != null) {
                var edges = index.ModulesOfType("platform-edge");
                edgeFacts = new List<ModuleFacts>(edges.Count);
                for (int i = 0; i < edges.Count; i++) {
                    if (edges[i]?.Facts != null) edgeFacts.Add(edges[i].Facts);
                }
            } else {
                edgeFacts = new List<ModuleFacts>(document != null ? document.Modules.Count : 0);
                if (document != null) {
                    for (int i = 0; i < document.Modules.Count; i++) edgeFacts.Add(document.Modules[i].Facts);
                }
            }
            int trackSides = 0;
            StationModuleRecord activeEdge = null;
            var platformPoints = new List<Vector3>(selectedEdges.Count);
            for (int i = 0; i < selectedEdges.Count; i++) {
                var m = selectedEdges[i];
                if (StationTrainPose.IsDeletedPsdEdge(line.Psd, m.Config.Text("psd"))) continue;
                if (activeEdge == null) activeEdge = m;
                bool isLeft = string.Equals(m.Config.Text("side"), "left", StringComparison.Ordinal);
                int bit = isLeft ? 1 : 2;
                if ((trackSides & bit) == 0) {
                    trackSides |= bit;
                    platformPoints.Add(new Vector3(m.X + .5f, m.Y + .5f, m.Z + .5f));
                }
            }
            trackSides = StationTrainPose.FilterPlatformDoorSidesMask(
                trackSides,
                track.Config.Text("alightSide"),
                track.Config.Text("boardSide"),
                track.Config.Bool("tunnel"),
                track.Config.Bool("bridge"),
                dirSign);
            berth = new TrainBerth {
                LineId = line.Id, TrackId = track.Id, Stock = line.Stock, Cars = line.Cars, Scale = modelScale,
                DocumentPosition = position, Facing = facing,
                Yaw = Mathf.Atan2(facing.y, facing.x),
                Path = railPath,
                DirectionSign = dirSign,
                Terminal = terminal,
                HalfLength = TrainConsist.Length(line.Stock, line.Cars, modelScale) * .5f,
                ApproachRun = approachRun, DepartRun = departRun,
                HasPlatform = activeEdge != null,
                TrackDoorSides = trackSides,
                DoorBankMask = StationTrainPose.ConsistDoorBankMask(trackSides, dirSign),
                PlatformPoint = activeEdge != null
                    ? new Vector3(activeEdge.X + .5f, activeEdge.Y + .5f, activeEdge.Z + .5f)
                    : new Vector3(position.x, position.y - 1.5f, position.z),
                DefaultPlatformBank = 1,
                Track = track,
                RailSurfaceZ = StationRailGeometry.RailSurfaceZ(track, modelScale),
                CabinFloorDocumentZ = StationRailGeometry.CabinFloorFor(track, modelScale),
                PlatformTopZ = track.Z + StationRailGeometry.PlatformTopAboveModule,
                ThirdRailSide = StationRailGeometry.ThirdRailSide(track.Facts, edgeFacts,
                    StationRailGeometry.LineDirectionOf(document, track.Facts)),
            };
            berth.PlatformPoints.AddRange(platformPoints);
            return true;
        }

        /// <summary>
        /// The car centres a consist carries, in consist-root metres along the run:
        /// `c·L + L/2 − total/2` scaled by the promoted model scale (the source's
        /// `carCentre`, exactly the `Car&lt;n&gt;-…` node layout of the formation).
        /// </summary>
        public static float[] CarCentres(string stock, int cars, float scale) {
            if (cars <= 0) return Array.Empty<float>();
            float modelScale = scale > 0f ? scale : 1f;
            float length = TrainConsist.TryStock(stock, out var facts) ? facts.Length : 22f;
            length *= modelScale;
            float total = length * cars;
            var centres = new float[cars];
            for (int c = 0; c < cars; c++) centres[c] = c * length + length * .5f - total * .5f;
            return centres;
        }

        /// <summary>
        /// `approachProgress(t)`: ease-out that reaches 1 on the phase's **last drawn
        /// frame**, so the consist is at rest on the mark the tick the berth begins.
        /// </summary>
        public static float ApproachProgress(double phaseSeconds) {
            const double approach = StationSimConstants.TrainApproachSeconds;
            double steps = approach / StationSimConstants.SimSecondsPerTick;
            if (steps <= 2) return Clamp01((float)(phaseSeconds / approach));
            double p = Math.Min(1, phaseSeconds / approach);
            return Clamp01((float)((p * steps - 1) / (steps - 2)));
        }

        /// <summary>
        /// `drawnRunScale`: the depart phase's last drawn frame is `((S−1)/S)²` of the
        /// aimed distance, so the run is stretched by its reciprocal to end on the
        /// connected rail instead of a frame the sim never draws.
        /// </summary>
        public static float DrawnRunScale(double phaseSeconds) {
            double steps = phaseSeconds / StationSimConstants.SimSecondsPerTick;
            return steps > 1 ? (float)Math.Pow(steps / (steps - 1), 2) : 1f;
        }

        /// <summary>
        /// The signed metres from the berth along the track facing. Positive is the
        /// track's +facing end (departure), negative the −facing end (approach);
        /// the direction sign is folded in exactly as `World.trainAt` does.
        /// </summary>
        public static float OffsetMetres(TrainPhase phase, double phaseSeconds, TrainBerth berth) {
            if (berth == null) return 0f;
            switch (phase) {
                case TrainPhase.Approach: {
                    double q = ApproachProgress(phaseSeconds);
                    return -(float)StationTrainPose.ApproachRemaining(q) * (berth.HalfLength + berth.ApproachRun) * berth.DirectionSign;
                }
                case TrainPhase.Depart: {
                    float p = Mathf.Min(1f, (float)(phaseSeconds / StationSimConstants.TrainDepartSeconds));
                    return p * p * (berth.HalfLength + berth.DepartRun) *
                        DrawnRunScale(StationSimConstants.TrainDepartSeconds) * (berth.Terminal ? -berth.DirectionSign : berth.DirectionSign);
                }
                default:
                    // Berth, opening, dwell, closing, hold and a cleared phase all
                    // stand at the mark; a cleared phase is the restart contract.
                    return 0f;
            }
        }

        static float Clamp01(float value) => value < 0f ? 0f : value > 1f ? 1f : value;
    }

    /// <summary>
    /// One presented door event: what a bank actually applied, with the doorway and the
    /// leaf pose it wrote. Recorded only while <see cref="TrainConsistViews.LogDoorEvents"/>
    /// is on (a verifier or a test), never per frame in the player.
    /// </summary>
    public struct TrainDoorEvent {
        /// <summary>The stable `lineId|trackId` the consist is keyed by.</summary>
        public string TrainId;
        /// <summary>The consist run the frame belonged to (a new dispatch takes the next).</summary>
        public int ServiceSequence;
        public TrainPhase Phase;
        public double PhaseSeconds;
        /// <summary>`opening` (left shut), `open` (reached 1), `closed` (reached 0).</summary>
        public string Kind;
        /// <summary>`+1` or `-1`: the leaf bank, not the platform side.</summary>
        public int Bank;
        /// <summary>The fraction the frame commanded for the consist.</summary>
        public float Commanded;
        /// <summary>The fraction this bank actually holds.</summary>
        public float Applied;
        /// <summary>The doorway the observed leaf belongs to (−1 when unpaired).</summary>
        public int Doorway;
        /// <summary>The observed leaf's local x / z in the consist root — the written pose.</summary>
        public float LeafX, LeafZ;

        public override string ToString() =>
            TrainId + "#" + ServiceSequence + " " + Phase + " t=" +
            PhaseSeconds.ToString("0.##", CultureInfo.InvariantCulture) + " " + Kind +
            " bank=" + Bank + " cmd=" + Commanded.ToString("0.###", CultureInfo.InvariantCulture) +
            " applied=" + Applied.ToString("0.###", CultureInfo.InvariantCulture) +
            " door=" + Doorway + " leafX=" + LeafX.ToString("0.###", CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// The consists of one built station world. It instantiates the promoted
    /// formation for every (line, track) the committed document runs — so a consist
    /// exists before the first frame — and registers **one visibility record per
    /// track** (`train:&lt;lineId&gt;|&lt;trackId&gt;`) on the consist root, so the cars,
    /// gangways, roofs, pantographs and fittings are shown and hidden together by the
    /// saved track's own storey band. Per-car identity, bounds and document position
    /// stay on <see cref="TrainCarView"/>; they are metadata, not visibility targets.
    ///
    /// A missing formation is named and draws nothing; a formation whose car nodes
    /// disagree with the catalogue is reported. No stand-in box is ever substituted.
    /// </summary>
    public sealed class TrainConsistViews {
        readonly List<TrainConsistView> consists = new List<TrainConsistView>();
        readonly Dictionary<string, TrainConsistView> byId =
            new Dictionary<string, TrainConsistView>(StringComparer.Ordinal);
        readonly Dictionary<string, float> lastBankFraction = new Dictionary<string, float>(StringComparer.Ordinal);
        readonly List<TrainDoorEvent> doorEvents = new List<TrainDoorEvent>();
        readonly HashSet<string> activeIds = new HashSet<string>(StringComparer.Ordinal);
        float doorFlashTime;
        readonly ModuleMotionDispatch dispatch = new ModuleMotionDispatch { MeasureDisplacement = false };
        readonly Dictionary<string, StaticCombinedPart[]> staticBodyCache =
            new Dictionary<string, StaticCombinedPart[]>(StringComparer.Ordinal);
        readonly List<Mesh> staticBodyMeshes = new List<Mesh>();
        StationViewBuildContext context;

        internal readonly struct StaticCombinedPart {
            public readonly Mesh Mesh;
            public readonly Material Material;
            public readonly UnityEngine.Rendering.ShadowCastingMode Shadow;
            public readonly string Label;

            public StaticCombinedPart(Mesh mesh, Material material, UnityEngine.Rendering.ShadowCastingMode shadow, string label) {
                Mesh = mesh; Material = material; Shadow = shadow; Label = label;
            }
        }

        internal static void CompactConsistInstance(
            GameObject consist,
            string formationKey,
            Dictionary<string, StaticCombinedPart[]> cache,
            List<Mesh> ownedMeshes,
            UnityEngine.Rendering.ShadowCastingMode? forceShadowMode = null) {
            if (consist == null || cache == null || ownedMeshes == null) return;
            var carNodes = CollectCars(consist);
            for (int i = 0; i < carNodes.Count; i++) {
                var node = carNodes[i];
                if (node == null) continue;
                string originalName = node.name;
                int dash = originalName.IndexOf('-');
                string part = dash >= 0 && dash + 1 < originalName.Length ? originalName.Substring(dash + 1) : originalName;
                CompactSubtreeCore(node, (formationKey ?? "") + "|car|" + part, preserveDoors: true, cache, ownedMeshes, forceShadowMode);
            }
            var gangways = CollectGangways(consist);
            for (int i = 0; i < gangways.Count; i++) {
                var gw = gangways[i];
                if (gw == null) continue;
                CompactSubtreeCore(gw, (formationKey ?? "") + "|gangway", preserveDoors: false, cache, ownedMeshes, forceShadowMode);
            }
        }

        static readonly System.Text.RegularExpressions.Regex DoorLeafPattern =
            new System.Text.RegularExpressions.Regex(@"Door\d+$", System.Text.RegularExpressions.RegexOptions.CultureInvariant);

        sealed class StaticMatKey : IEquatable<StaticMatKey> {
            public readonly Material Material;
            public readonly UnityEngine.Rendering.ShadowCastingMode Shadow;
            public readonly string Detail;
            public StaticMatKey(Material material, UnityEngine.Rendering.ShadowCastingMode shadow, string detail) {
                Material = material; Shadow = shadow; Detail = detail;
            }
            public bool Equals(StaticMatKey other) =>
                other != null && ReferenceEquals(Material, other.Material) && Shadow == other.Shadow && Detail == other.Detail;
            public override bool Equals(object obj) => obj is StaticMatKey other && Equals(other);
            public override int GetHashCode() {
                unchecked {
                    int h = Material != null ? System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(Material) : 0;
                    return (h * 397) ^ (int)Shadow ^ (Detail?.GetHashCode() ?? 0);
                }
            }
        }

        sealed class StaticCombineBucket {
            public Material Material;
            public string Detail;
            public UnityEngine.Rendering.ShadowCastingMode Shadow;
            public readonly List<CombineInstance> Combines = new List<CombineInstance>();
            public int VertexCount;
        }

        static void MeasureDriverSeat(GameObject consist, TrainConsistView view) {
            if (consist == null || view == null) return;
            bool express = string.Equals(view.Stock, "D", StringComparison.OrdinalIgnoreCase);
            view.DriverExpress = express;
            float bestX = float.NegativeInfinity;
            Vector3 bestSeat = Vector3.zero;
            bool found = false;
            var rootTransform = consist.transform;
            var filters = consist.GetComponentsInChildren<MeshFilter>(true);
            for (int i = 0; i < filters.Length; i++) {
                var mf = filters[i];
                if (mf == null || mf.sharedMesh == null) continue;
                if (!string.Equals(mf.gameObject.name, "driver-cab-seat", StringComparison.Ordinal)) continue;
                Vector3 worldCenter = mf.transform.TransformPoint(mf.sharedMesh.bounds.center);
                Vector3 localCenter = rootTransform.InverseTransformPoint(worldCenter);
                if (localCenter.x > bestX) {
                    bestX = localCenter.x;
                    bestSeat = localCenter;
                    found = true;
                }
            }
            float scale = view.Scale > 0f ? view.Scale : 0.98f;
            if (found) {
                view.DriverSeatLocalPos = new Vector3(bestSeat.x, bestSeat.y - 0.427f * scale, bestSeat.z);
                view.HasDriverSeat = true;
            } else if (view.Berth != null && view.Berth.HalfLength > 0.5f) {
                float seatX = view.Berth.HalfLength - (express ? 3.20f : 1.33f) * scale;
                float seatY = (TrainConsistGeometry.CabinFloorZ + (express ? 0.47f : 0f)) * scale;
                float seatZ = string.Equals(view.Stock, "C", StringComparison.OrdinalIgnoreCase) ? -2.6f * 0.205f * scale : 0f;
                view.DriverSeatLocalPos = new Vector3(seatX, seatY, seatZ);
                view.HasDriverSeat = true;
            }
            view.BindCrewPanel();
        }

        static Mesh CombineSingleTier(string name, IReadOnlyList<CombineInstance> source, int vertexCount) {
            var combines = source is List<CombineInstance> list ? list.ToArray() : new List<CombineInstance>(source).ToArray();
            var mesh = new Mesh {
                name = name,
                indexFormat = vertexCount > 65535
                    ? UnityEngine.Rendering.IndexFormat.UInt32
                    : UnityEngine.Rendering.IndexFormat.UInt16,
            };
            mesh.CombineMeshes(combines, mergeSubMeshes: true, useMatrices: true);
            mesh.RecalculateBounds();
            return mesh;
        }

        void CompactConsistStaticBodies(string formationKey, IReadOnlyList<TrainCarView> carViews, List<Transform> gangways) =>
            CompactConsistStaticBodies(formationKey, carViews, gangways, staticBodyCache, staticBodyMeshes);

        static void CompactConsistStaticBodies(
            string formationKey,
            IReadOnlyList<TrainCarView> carViews,
            List<Transform> gangways,
            Dictionary<string, StaticCombinedPart[]> cache,
            List<Mesh> ownedMeshes) {
            if (carViews != null) {
                for (int i = 0; i < carViews.Count; i++) {
                    var car = carViews[i];
                    if (car?.Root == null) continue;
                    CompactSubtreeCore(car.Root.transform, (formationKey ?? "") + "|car|" + (car.Part ?? ""),
                        preserveDoors: true, cache, ownedMeshes, null);
                }
            }
            if (gangways != null) {
                for (int i = 0; i < gangways.Count; i++) {
                    var gw = gangways[i];
                    if (gw == null) continue;
                    CompactSubtreeCore(gw, (formationKey ?? "") + "|gangway",
                        preserveDoors: false, cache, ownedMeshes, null);
                }
            }
        }

        static bool IsAnchorName(string name) {
            if (string.IsNullOrEmpty(name)) return false;
            return name.StartsWith("DoorCentre", StringComparison.Ordinal) ||
                string.Equals(name, "AxisX", StringComparison.Ordinal) ||
                string.Equals(name, "Front", StringComparison.Ordinal) ||
                string.Equals(name, "Up", StringComparison.Ordinal) ||
                string.Equals(name, "Approach", StringComparison.Ordinal);
        }

        static void MarkSubtree(Transform root, HashSet<Transform> set) {
            set.Add(root);
            for (int i = 0; i < root.childCount; i++) MarkSubtree(root.GetChild(i), set);
        }

        static void MarkAncestors(Transform node, Transform stopAt, HashSet<Transform> set) {
            var cur = node;
            while (cur != null) {
                set.Add(cur);
                if (cur == stopAt) break;
                cur = cur.parent;
            }
        }

        static bool IsActiveUnder(Transform node, Transform stopAt) {
            var cur = node;
            while (cur != null) {
                if (!cur.gameObject.activeSelf) return false;
                if (cur == stopAt) return true;
                cur = cur.parent;
            }
            return true;
        }

        void CompactSubtree(Transform subtreeRoot, string baseKey, bool preserveDoors) =>
            CompactSubtreeCore(subtreeRoot, baseKey, preserveDoors, staticBodyCache, staticBodyMeshes, null);

        static void CompactSubtreeCore(
            Transform subtreeRoot,
            string baseKey,
            bool preserveDoors,
            Dictionary<string, StaticCombinedPart[]> cache,
            List<Mesh> ownedMeshes,
            UnityEngine.Rendering.ShadowCastingMode? forceShadowMode) {
            if (subtreeRoot == null) return;
            var protectedNodes = new HashSet<Transform> { subtreeRoot };
            var allTransforms = subtreeRoot.GetComponentsInChildren<Transform>(true);
            for (int i = 0; i < allTransforms.Length; i++) {
                var t = allTransforms[i];
                if (t == null || t == subtreeRoot) continue;
                if (preserveDoors && (DoorLeafPattern.IsMatch(t.name) || t.name.StartsWith("metro-runner-", StringComparison.Ordinal) ||
                    t.name == "metro-crew-door-plus" || t.name == "metro-crew-door-minus")) {
                    MarkSubtree(t, protectedNodes);
                    MarkAncestors(t, subtreeRoot, protectedNodes);
                } else if (IsAnchorName(t.name)) {
                    MarkAncestors(t, subtreeRoot, protectedNodes);
                }
            }

            var filters = subtreeRoot.GetComponentsInChildren<MeshFilter>(true);
            var eligible = new List<(MeshFilter Filter, MeshRenderer Renderer, Mesh Mesh, Material[] Mats)>(filters.Length);
            int totalVerts = 0;
            for (int i = 0; i < filters.Length; i++) {
                var mf = filters[i];
                if (mf == null || protectedNodes.Contains(mf.transform)) continue;
                if (!IsActiveUnder(mf.transform, subtreeRoot)) continue;
                var mr = mf.GetComponent<MeshRenderer>();
                if (mr == null || !mr.enabled) continue;
                var mesh = mf.sharedMesh;
                if (mesh == null || mesh.vertexCount == 0 || !mesh.isReadable) {
                    MarkAncestors(mf.transform, subtreeRoot, protectedNodes);
                    continue;
                }
                var mats = mr.sharedMaterials;
                if (mats == null || mats.Length == 0) continue;
                bool allTri = true;
                int subCount = Math.Max(1, mesh.subMeshCount);
                for (int s = 0; s < subCount; s++) {
                    if (mesh.GetTopology(s) != MeshTopology.Triangles) { allTri = false; break; }
                }
                if (!allTri) {
                    MarkAncestors(mf.transform, subtreeRoot, protectedNodes);
                    continue;
                }
                eligible.Add((mf, mr, mesh, mats));
                totalVerts += mesh.vertexCount;
            }

            if (eligible.Count < 4) return;

            string cacheKey = baseKey + "|" + eligible.Count + "|" + totalVerts;
            if (!cache.TryGetValue(cacheKey, out var cachedParts)) {
                var rootInv = subtreeRoot.worldToLocalMatrix;
                var buckets = new Dictionary<StaticMatKey, StaticCombineBucket>();
                var order = new List<StaticCombineBucket>();
                float? noseX = null;
                for (int i = 0; i < eligible.Count; i++) {
                    var item = eligible[i];
                    var localMat = rootInv * item.Filter.transform.localToWorldMatrix;
                    if (!noseX.HasValue &&
                        (string.Equals(item.Filter.name, "cab-shell", StringComparison.Ordinal) ||
                         item.Filter.name.StartsWith("cab-shell.", StringComparison.Ordinal))) {
                        var b = item.Mesh.bounds;
                        var c = localMat.MultiplyPoint3x4(b.center);
                        var e = b.extents;
                        float ex = Mathf.Abs(localMat.m00) * e.x + Mathf.Abs(localMat.m01) * e.y + Mathf.Abs(localMat.m02) * e.z;
                        float minX = c.x - ex, maxX = c.x + ex;
                        noseX = minX + maxX >= 0f ? minX + 2.0f : maxX - 2.0f;
                    }
                    int subCount = Math.Max(1, item.Mesh.subMeshCount);
                    var shadow = forceShadowMode ?? item.Renderer.shadowCastingMode;
                    string detail = TrainLiveryBinder.DetailSlot(item.Filter.name);
                    if (detail == "front" && baseKey.StartsWith("D", StringComparison.Ordinal)) detail = null;
                    for (int s = 0; s < subCount; s++) {
                        var mat = item.Mats[Math.Min(s, item.Mats.Length - 1)];
                        if (mat == null) continue;
                        var key = new StaticMatKey(mat, shadow, detail);
                        if (!buckets.TryGetValue(key, out var bucket)) {
                            bucket = new StaticCombineBucket { Material = mat, Shadow = shadow, Detail = detail };
                            buckets[key] = bucket;
                            order.Add(bucket);
                        }
                        bucket.Combines.Add(new CombineInstance {
                            mesh = item.Mesh,
                            subMeshIndex = s,
                            transform = localMat,
                        });
                        bucket.VertexCount += item.Mesh.vertexCount;
                    }
                }
                var builtParts = new List<StaticCombinedPart>(order.Count);
                for (int b = 0; b < order.Count; b++) {
                    var bucket = order[b];
                    if (bucket.Combines.Count == 0) continue;
                    var matName = bucket.Material != null ? bucket.Material.name : "mat";
                    var combined = CombineSingleTier(cacheKey + " [" + matName + "]", bucket.Combines, bucket.VertexCount);
                    if (matName == "trainBody" && preserveDoors && TrainConsist.TryStock(baseKey.Substring(0, 1), out var stock))
                        TrainLiveryBinder.ProjectBody(combined, stock.Width * .5f, noseX, bucket.Detail == "front");
                    ownedMeshes.Add(combined);
                    string label = bucket.Detail == null ? matName : "city_" + bucket.Detail;
                    builtParts.Add(new StaticCombinedPart(combined, bucket.Material, bucket.Shadow, label));
                }
                cachedParts = builtParts.ToArray();
                cache[cacheKey] = cachedParts;
            }

            if (cachedParts == null || cachedParts.Length == 0) return;

            var detachRoots = new HashSet<Transform>();
            for (int i = 0; i < eligible.Count; i++) {
                var cur = eligible[i].Filter.transform;
                while (cur != null && cur.parent != null && !protectedNodes.Contains(cur.parent)) {
                    cur = cur.parent;
                }
                if (cur != null && !protectedNodes.Contains(cur)) detachRoots.Add(cur);
            }
            foreach (var t in detachRoots) {
                if (t == null) continue;
                t.SetParent(null, false);
                t.gameObject.SetActive(false);
                DestroyNow(t.gameObject);
            }

            for (int p = 0; p < cachedParts.Length; p++) {
                var part = cachedParts[p];
                if (part.Mesh == null || part.Material == null) continue;
                var go = new GameObject("StaticBody " + part.Label);
                go.transform.SetParent(subtreeRoot, false);
                go.AddComponent<MeshFilter>().sharedMesh = part.Mesh;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = part.Material;
                mr.shadowCastingMode = part.Shadow;
                mr.receiveShadows = true;
            }
        }

        static int StaticDetailLastTier(string name) {
            if (name.StartsWith("bogie-wheel-face-bolt", StringComparison.Ordinal) ||
                name.StartsWith("bogie-primary-coil-spring", StringComparison.Ordinal))
                return 0;
            if (name.StartsWith("hanging-strap", StringComparison.Ordinal) ||
                name.StartsWith("cabin-ring-light", StringComparison.Ordinal) ||
                name.StartsWith("underframe-vent", StringComparison.Ordinal))
                return 1;
            return 2;
        }


        public IReadOnlyList<TrainConsistView> Consists => consists;
        readonly Dictionary<string, Material> liveryMaterials = new Dictionary<string, Material>(StringComparer.Ordinal);
        readonly List<Material> ownedLiveryMaterials = new List<Material>();
        StationDocument lastPresentationDoc;
        bool markListenerAttached;
        /// <summary>The per-world door dispatch; its probes measure the leaves' real travel.</summary>
        public ModuleMotionDispatch Dispatch => dispatch;
        /// <summary>Frames that positioned at least one consist.</summary>
        public int Applied { get; private set; }
        /// <summary>Record per-event door presentation (a verifier); off in the player.</summary>
        public bool LogDoorEvents { get; set; }
        /// <summary>The events recorded so far, oldest first.</summary>
        public IReadOnlyList<TrainDoorEvent> DoorEvents => doorEvents;
        public void ClearDoorEvents() { doorEvents.Clear(); lastBankFraction.Clear(); }

        public bool TryGet(string trainId, out TrainConsistView view) =>
            byId.TryGetValue(trainId ?? "", out view);

        public ModuleMotionProbe Probe(string trainId) => dispatch.Probe(trainId);

        /* ---------------------------------------------------------------- build */

        public void Build(StationViewBuildContext buildContext) {
            context = buildContext ?? throw new ArgumentNullException(nameof(buildContext));
            var document = context.Document;
            if (document == null) return;
            AttachMarkListener();
            var roleRoot = context.RoleRoot(TrainConsistRenderer.RoleName);
            BindBeamDriver(roleRoot);
            BuildAllCore(
                context.World,
                document,
                context.Index,
                context.TrainCatalogue,
                roleRoot,
                context.Root,
                context.ReportUnresolved,
                stagedRecords: null);
        }

        internal void BindBeamDriver(Transform roleRoot) {
            if (roleRoot == null) return;
            var driver = roleRoot.GetComponent<TrainBeamLightDriver>() ?? roleRoot.gameObject.AddComponent<TrainBeamLightDriver>();
            driver.Owner = this;
            driver.ConsistProvider = () => consists;
        }

        internal void StageBuild(
            StationWorldView world,
            StationDocument document,
            StationIndex index,
            Transform stagingRoot,
            Action<string, string, string, string> reportUnresolved,
            List<StationViewRecord> stagedRecords) {
            if (world == null || document == null || stagingRoot == null) return;
            BuildAllCore(
                world,
                document,
                index,
                world.TrainCatalogue,
                stagingRoot,
                world.Root,
                reportUnresolved,
                stagedRecords ?? new List<StationViewRecord>());
        }

        internal void AttachMarkListener() {
            if (!markListenerAttached) {
                TrainMarkTextureCache.TextureUpdated += OnTrainMarksUpdated;
                markListenerAttached = true;
            }
        }

        void BuildAllCore(
            StationWorldView world,
            StationDocument document,
            StationIndex index,
            TrainCatalogue catalogue,
            Transform parent,
            Transform boundsRoot,
            Action<string, string, string, string> reportUnresolved,
            List<StationViewRecord> stagedRecords) {
            lastPresentationDoc = document;
            for (int l = 0; l < document.Lines.Count; l++) {
                var line = document.Lines[l];
                if (line == null || string.IsNullOrEmpty(line.Id)) continue;
                var formationKey = TrainFormations.Select(line.Stock, line.Cars, line.Power, catalogue);
                var tracks = index != null
                    ? TrainConsistGeometry.ServiceTracks(index, line.Id)
                    : TrainConsistGeometry.ServiceTracks(document, line.Id);
                if (tracks.Count == 0) {
                    reportUnresolved?.Invoke("train-no-track", "line", line.Id,
                        "Line '" + line.Id + "' runs no saved track module, so no consist is drawn for it.");
                    continue;
                }
                for (int t = 0; t < tracks.Count; t++) {
                    try {
                        BuildConsist(world, document, index, line, tracks[t], formationKey, catalogue, parent, boundsRoot,
                            reportUnresolved, stagedRecords);
                    } catch (Exception error) {
                        reportUnresolved?.Invoke("train-build-failed", "train",
                            "train:" + line.Id + "|" + tracks[t].Id,
                            error.GetType().Name + ": " + error.Message);
                    }
                }
            }
        }

        void BuildConsist(
            StationWorldView world,
            StationDocument document,
            StationIndex index,
            StationLineRecord line,
            StationModuleRecord track,
            string formationKey,
            TrainCatalogue catalogue,
            Transform parent,
            Transform boundsRoot,
            Action<string, string, string, string> reportUnresolved,
            List<StationViewRecord> stagedRecords) {
            var trainId = line.Id + "|" + track.Id;
            var recordId = "train:" + trainId;
            if (catalogue == null) {
                reportUnresolved?.Invoke("no-train-catalogue", "train", recordId,
                    "No TrainCatalogue is bound to the scene, so no promoted formation can be drawn.");
                return;
            }
            if (!catalogue.TryGet(formationKey, out var entry) || entry == null || entry.prefab == null) {
                reportUnresolved?.Invoke("no-formation", "train", recordId,
                    "No promoted formation for key '" + formationKey + "' (line " + line.Id +
                    " stock " + line.Stock + ", " + line.Cars + " cars, " + line.Power +
                    "); nothing is drawn and no box stands in for it.");
                return;
            }
            float scale = ResolveModelScale(line);
            if (!TrainConsistGeometry.TryBerth(document, index, line, track, scale, out var berth, out var failure)) {
                reportUnresolved?.Invoke("train-berth", "train", recordId,
                    "The track record cannot give this consist a berth: " + failure + ".");
                return;
            }
            if (entry.cars != line.Cars) {
                reportUnresolved?.Invoke("formation-car-count", "train", recordId,
                    "Formation '" + formationKey + "' carries " + entry.cars + " cars but the line runs " +
                    line.Cars + "; the cars on the rails follow the promoted formation.");
            }
            var instance = UnityEngine.Object.Instantiate(entry.prefab, parent);
            instance.name = "consist " + trainId;
            // Apply the line's authored/storey model scale (default 0.98) onto the promoted
            // `Consist` node so every formation (not only Zoo's baked 0.98 livery) aligns its
            // car doors and cabin floor with the PSD run while keeping the wrapper at scale 1.
            float rigScale = ApplyConsistScale(instance, entry.bakedScale, scale);
            if (stagedRecords != null) StationEditTrace.AddInstantiatedPrefab();

            var view = new TrainConsistView {
                TrainId = trainId, LineId = line.Id, TrackId = track.Id,
                FormationKey = formationKey, PrefabPath = entry.prefabPath ?? "",
                Stock = line.Stock, Scale = scale, Berth = berth, Root = instance,
                World = world,
            };
            view.Place();

            var carNodes = CollectCars(instance);
            if (carNodes.Count == 0) {
                reportUnresolved?.Invoke("no-cars", "train", recordId,
                    "The promoted formation '" + formationKey + "' carries no Car<n> node; nothing is drawn.");
                DestroyNow(instance);
                return;
            }
            // The promoted prefab already lays the cars out on the source cadence in its
            // own `Consist` frame (`-car.centre` under the 180° Unity basis). Writing
            // `CarCentres` onto them here used the opposite sign in that basis and could
            // disagree with the gangways and doorway anchors that share the frame, so the
            // authored local positions are kept untouched. `CarCentres` remains the
            // independent expected cadence a test compares against.
            for (int i = 0; i < carNodes.Count; i++) {
                var node = carNodes[i];
                var originalName = node.name;
                var dash = originalName.IndexOf('-');
                var part = dash >= 0 && dash + 1 < originalName.Length ? originalName.Substring(dash + 1) : originalName;
                node.name = recordId + "|" + i;
                var car = new TrainCarView { Index = i, Part = part, Root = node.gameObject };
                view.AddCar(car);
                car.DocumentPosition = StationCoordinates.WorldToDocument(node.position);
                // A car rides one storey: its wheels dip just below the platform floor,
                // so the record's level comes from the car origin, not the raw bounds.
                int level = StationFloors.Band(car.DocumentPosition.z, document.Floors, document.LevelBase, document.StoreyHeight);
                car.LevelMin = car.LevelMax = level;
                if (TryDocumentBounds(node, boundsRoot, out var bounds)) {
                    car.Bounds = bounds;
                    car.HasBounds = true;
                }
            }

            // The rig measures the promoted leaves against the stock's own door width;
            // track-local platform sides are converted into consist-local door banks once
            // at the consist boundary via StationTrainPose.ConsistDoorBankMask.
            var rig = new TrainDoorRig(instance, TrainDoorRig.ForLine(line.Stock, line.Cars, rigScale));
            view.Rig = rig;
            int bankMask = berth.DoorBankMask;
            view.DoorBankMask = bankMask;
            view.PlatformBank = (bankMask & 1) != 0 ? 1 : ((bankMask & 2) != 0 ? -1 : berth.DefaultPlatformBank);
            rig.SetActiveBankMask(bankMask);
            rig.Reset();
            if (rig.Leaves == 0) {
                reportUnresolved?.Invoke("train-rig-no-leaves", "train", recordId,
                    "The promoted formation carries no DoorNN leaf the rig can bind; its body is still drawn.");
            } else if (!dispatch.BindTrainMask(trainId, rig, bankMask)) {
                reportUnresolved?.Invoke("train-rig-unbound", "train", recordId,
                    "The consist's door rig could not be bound for frame.Trains.");
            }

            // One visibility target per track, not one per `Car<n>` root. The Zoo
            // formation also carries standalone `Gangway1…5` roots (and the roof/pantograph
            // wrappers); registering only the car nodes left every other part always
            // enabled, which is how fragments of the −15 m consist stayed on screen while
            // its cars were hidden with the −20 m storey. The saved track's own storey band
            // is the membership — never a child's measured bounds.
            var gangways = CollectGangways(instance);
            for (int i = 0; i < gangways.Count; i++) view.Gangways.Add(gangways[i]);
            view.CaptureCurveRestPoses();
            StationCommonMaterials.UpgradePrefabHierarchy(instance, entry.prefab.name);
            var lampLayout = TrainLampRig.Measure(instance, view.CarViews);
            MeasureDriverSeat(instance, view);
            CompactConsistStaticBodies(formationKey, view.CarViews, gangways);
            view.LiveryBinding = TrainLiveryBinder.Capture(instance, line.Stock);
            view.LiveryBinding.FitCrewHinges = view.FitCrewHinges;
            TrainLiveryBinder.Apply(
                view.LiveryBinding,
                line.Id,
                string.IsNullOrEmpty(line.Colour) ? StationCityStyles.LineColourFor(line.Id, document.City) : line.Colour,
                document.City,
                liveryMaterials,
                ownedLiveryMaterials,
                recaptureVisibility: false,
                routeInfo: TrainScreenRouteInfo.FromDocument(document, line, berth.DirectionSign));
            view.StockLamps = lampLayout;
            view.LampRig = TrainLampRig.Attach(instance,
                TrainCityFront.Layout(view.LiveryBinding, instance.transform, lampLayout), track.Z < 0);
            view.CabinBoxes = lampLayout.Cabins.ToArray();
            view.CabinsUnderground = track.Z < 0;
            var grid = StationLevelGrid.FromDocument(document);
            var bands = StationModuleLevels.Of(track.Facts, grid);
            int trackLevel = bands.Length > 0 ? bands[0] : StationModuleLevels.Band(grid, track.Z);
            int trackLevelMax = bands.Length > 0 ? bands[bands.Length - 1] : trackLevel;
            view.LevelMin = trackLevel;
            view.LevelMax = trackLevelMax;
            view.LevelBands = bands;
            view.VisibilityRecordId = recordId;
            var consistBounds = TrackBandBounds(track, scale);
            view.ConsistBounds = consistBounds;
            view.HasConsistBounds = !consistBounds.IsEmpty;
            if (stagedRecords != null) {
                stagedRecords.Add(new StationViewRecord {
                    Role = TrainConsistRenderer.RoleName,
                    ModuleId = recordId,
                    Part = "consist",
                    View = instance,
                    Bounds = view.HasConsistBounds ? consistBounds : default,
                    HasBounds = view.HasConsistBounds,
                    LevelMin = trackLevel,
                    LevelMax = trackLevelMax,
                    LevelBands = bands,
                });
            } else {
                world.RegisterModule(TrainConsistRenderer.RoleName, recordId, instance, "consist",
                    view.HasConsistBounds ? consistBounds : (StationBox?)null, trackLevel, trackLevelMax, bands);
            }
            var initialTarget = instance.GetComponent<StationVisibilityTarget>() ?? instance.AddComponent<StationVisibilityTarget>();
            initialTarget.Configure(StationPartRole.Train, bands, isParked: true);
            initialTarget.Refresh();

            // The formation is staged before the first published frame, but it is not a train
            // at a platform until a service run samples a pose (18 §7): a station opened
            // before Play must not show a consist parked at its berth.
            view.Retire();

            consists.Add(view);
            byId[trainId] = view;
        }

        /// <summary>
        /// The **saved track band** a consist's visibility belongs to: the track's own
        /// footprint at its own elevation, raised by the stock envelope. A child's bounds
        /// never decide storey membership (RCA 14 §1/§3).
        /// </summary>
        static StationBox TrackBandBounds(StationModuleRecord track, float scale) {
            var cells = StationFootprints.TrackCells(track);
            if (cells.Length == 0) {
                return new StationBox(track.X, track.Y, track.Z,
                    track.X + Mathf.Max(1, track.Width), track.Y + Mathf.Max(1, track.Depth), track.Z + 1 + 3.8f * scale);
            }
            float x0 = float.MaxValue, y0 = float.MaxValue, x1 = float.MinValue, y1 = float.MinValue;
            for (int i = 0; i < cells.Length; i++) {
                var point = cells[i];
                x0 = Mathf.Min(x0, (float)point.X); y0 = Mathf.Min(y0, (float)point.Y);
                x1 = Mathf.Max(x1, (float)point.X + 1); y1 = Mathf.Max(y1, (float)point.Y + 1);
            }
            return new StationBox(x0, y0, track.Z, x1, y1, track.Z + 1 + 3.8f * scale);
        }

        /* ----------------------------------------------------------- per frame */

        /// <summary>
        /// One published station frame: every consist the frame names moves to its
        /// phase pose and the dispatch drives only its platform-side bank. A frame
        /// that names no consist (a released session) leaves the last pose alone.
        /// </summary>
        public bool Apply(StationMotionFrame frame) => Apply(frame, 1f, false);

        /// <summary>
        /// Sample one consist frame at <paramref name="alpha"/> between the previous and
        /// current tick targets. <paramref name="resetHistory"/> snaps every consist
        /// (and the door dispatch) instead of blending; the sink passes it for a
        /// session switch, a seek or a restart.
        /// </summary>
        public bool Apply(StationMotionFrame frame, float alpha, bool resetHistory = false) {
            int positioned = 0;
            if (resetHistory) {
                for (int i = 0; i < consists.Count; i++) consists[i].ForgetSample();
                dispatch.ForgetSamples();
            }
            var trains = frame.Trains;
            // A frame that names no consist (a released session) leaves the last pose alone.
            if (trains == null) return false;
            bool playing = frame.Clock.Playing;
            if (playing) {
                float dt = Time.unscaledDeltaTime;
                doorFlashTime += dt > 0f ? Mathf.Min(0.1f, dt) : 0f;
            }
            float flashClock = doorFlashTime > 0f ? doorFlashTime : (float)(frame.Clock.SimTimeSeconds % 3600.0);
            activeIds.Clear();
            for (int i = 0; i < trains.Length; i++) {
                var train = trains[i];
                if (string.IsNullOrEmpty(train.Id)) continue;
                if (!byId.TryGetValue(train.Id, out var view) || view.Root == null) continue;
                // `None` with sequence 0 is a scheduled service in the gap between two runs:
                // the snapshot keeps it for the clock and arrival forecast, but there is no
                // consist on the rails to draw. Before 18 it stayed parked at its berth.
                if (train.Phase == TrainPhase.None || train.ServiceSequence == 0) {
                    view.Retire();
                    continue;
                }
                // Another run of the same service: start from its own approach pose instead of
                // blending out of the previous departure.
                if (train.ServiceSequence != view.ServiceSequence) view.ForgetSample();
                view.ApplyPose(train.Phase, train.PhaseSeconds, train.ServiceSequence, train.DoorFraction, alpha);
                var warnMode = view.DoorBankMask == 0
                    ? DoorWarningMode.Off
                    : DoorWarningLights.ResolveMode(train.Phase, view.LivePhaseSeconds, view.DoorFraction);
                DoorWarningLights.ApplyTrainDoorLamps(view.LiveryBinding, warnMode, flashClock);
                activeIds.Add(train.Id);
                positioned++;
            }
            // A service the frame no longer names is parked rather than left in its last pose.
            for (int i = 0; i < consists.Count; i++) {
                var view = consists[i];
                if (view.Root == null || activeIds.Contains(view.TrainId)) continue;
                view.Retire();
            }
            if (positioned > 0) {
                dispatch.Apply(frame, alpha);
                // A track with no platform edge has no bank the source would open
                // (`doorSides` is 0); hold it shut rather than open a tunnel wall.
                for (int i = 0; i < consists.Count; i++) {
                    var view = consists[i];
                    if (view.Berth != null && view.DoorBankMask == 0) view.Rig?.Reset();
                    if (activeIds.Contains(view.TrainId)) view.PoseDriver(playing ? alpha : 0f);
                }
                // Only now, with the first pose and the door banks written, may a consist draw.
                for (int i = 0; i < consists.Count; i++) {
                    var view = consists[i];
                    if (view.Root != null && activeIds.Contains(view.TrainId)) view.Mount();
                }
                if (LogDoorEvents) RecordDoorEvents(trains);
                Applied++;
            }
            SyncBeamLights();
            return positioned > 0;
        }

        public void SyncBeamLights(Camera camera = null) {
            bool visible = !StationExplodedView.IsStandaloneActive;
            var cam = camera != null ? camera : (StationViewFeature.Active != null ? StationViewFeature.Active.viewCamera : Camera.main);
            TrainBeamLights.Sync(this, consists, cam, visible);
        }

        /// <summary>
        /// Record what each consist's door banks actually applied this frame — an event,
        /// not a sample: `opening` the moment a bank leaves shut, `open` when it reaches
        /// the frame's command, `closed` when it gets back to 0. A stop therefore has
        /// exactly one `opening` and one `closed` per platform-side bank unless something
        /// re-opened it, and the opposite bank contributes nothing at all.
        /// </summary>
        void RecordDoorEvents(StationTrainFrame[] trains) {
            if (trains == null) return;
            for (int i = 0; i < trains.Length; i++) {
                var train = trains[i];
                if (string.IsNullOrEmpty(train.Id)) continue;
                if (!byId.TryGetValue(train.Id, out var view) || view.Rig == null) continue;
                var rig = view.Rig;
                bool commandedOpen = (train.Phase == TrainPhase.Opening || train.Phase == TrainPhase.Dwell) &&
                    view.Berth != null && view.Berth.HasPlatform;
                for (int b = 0; b < 2; b++) {
                    int bank = b == 0 ? 1 : -1;
                    float applied = rig.BankFraction(bank);
                    string key = train.Id + "|" + bank;
                    bool had = lastBankFraction.TryGetValue(key, out float previous);
                    lastBankFraction[key] = applied;
                    if (!had) previous = 0f;
                    if (applied == previous) continue;
                    string kind = previous <= 0f && applied > 0f ? "opening"
                        : previous > 0f && applied <= 0f ? "closed"
                        : applied >= 1f && previous < 1f ? "open"
                        : "";
                    if (kind.Length == 0) continue;
                    bool bankActive = (view.DoorBankMask & (bank >= 0 ? 1 : 2)) != 0;
                    doorEvents.Add(new TrainDoorEvent {
                        TrainId = train.Id, ServiceSequence = train.ServiceSequence, Phase = train.Phase,
                        PhaseSeconds = train.PhaseSeconds, Kind = kind, Bank = bank,
                        Commanded = (float)train.DoorFraction, Applied = applied,
                        Doorway = bankActive ? rig.ObservedDoorwayFor(bank) : -1,
                        LeafX = bankActive ? rig.ObservedLeafXFor(bank) : 0f,
                        LeafZ = bankActive ? rig.ObservedLeafZFor(bank) : 0f,
                    });
                }
                // A bank the platform does not face must never move: report it as its own
                // event so a verifier cannot mistake silence for a missing binding.
                if (commandedOpen && rig.InactiveFraction > 0f) {
                    doorEvents.Add(new TrainDoorEvent {
                        TrainId = train.Id, ServiceSequence = train.ServiceSequence, Phase = train.Phase,
                        PhaseSeconds = train.PhaseSeconds, Kind = "inactive-open", Bank = rig.InactiveBank,
                        Commanded = (float)train.DoorFraction, Applied = rig.InactiveFraction,
                        Doorway = -1, LeafX = 0f, LeafZ = 0f,
                    });
                }
            }
        }

        public void RefreshPresentation(StationDocument document) {
            if (document == null) return;
            lastPresentationDoc = document;
            var lineById = new Dictionary<string, StationLineRecord>(document.Lines.Count, StringComparer.Ordinal);
            for (int i = 0; i < document.Lines.Count; i++) {
                var l = document.Lines[i];
                if (l != null && !string.IsNullOrEmpty(l.Id)) lineById[l.Id] = l;
            }
            for (int i = 0; i < consists.Count; i++) {
                var c = consists[i];
                if (c?.LiveryBinding == null || c.Root == null) continue;
                string colour = lineById.TryGetValue(c.LineId, out var line) && !string.IsNullOrEmpty(line.Colour)
                    ? line.Colour
                    : StationCityStyles.LineColourFor(c.LineId, document.City);
                int dirSign = c.Berth != null ? c.Berth.DirectionSign : 1;
                var previousCity = c.LiveryBinding.City;
                TrainLiveryBinder.Apply(
                    c.LiveryBinding, c.LineId, colour, document.City,
                    liveryMaterials, ownedLiveryMaterials, recaptureVisibility: true,
                    routeInfo: TrainScreenRouteInfo.FromDocument(document, line, dirSign));
                if (previousCity != c.LiveryBinding.City && c.LiveryBinding.Fronts.Count > 0 && c.StockLamps != null) {
                    if (c.LampRig?.Root != null) {
                        c.LampRig.Root.SetActive(false);
                        DestroyNow(c.LampRig.Root);
                    }
                    c.LampRig = TrainLampRig.Attach(c.Root,
                        TrainCityFront.Layout(c.LiveryBinding, c.Root.transform, c.StockLamps), c.CabinsUnderground);
                    c.Root.GetComponent<StationVisibilityTarget>()?.Refresh();
                }
            }
        }

        void OnTrainMarksUpdated() {
            if (lastPresentationDoc != null) RefreshPresentation(lastPresentationDoc);
        }

        /* -------------------------------------------------------------- teardown */

        internal void DisposeRetired(StationLocalViewCommit commit) {
            if (markListenerAttached) {
                TrainMarkTextureCache.TextureUpdated -= OnTrainMarksUpdated;
                markListenerAttached = false;
            }
            TrainBeamLights.ClearIfOwner(this);
            lastPresentationDoc = null;
            if (commit != null && consists.Count > 0) {
                var alreadyRetired = new HashSet<GameObject>();
                for (int i = 0; i < commit.RetiredViews.Count; i++) {
                    if (commit.RetiredViews[i] != null) alreadyRetired.Add(commit.RetiredViews[i]);
                }
                for (int i = 0; i < consists.Count; i++) {
                    var root = consists[i].Root;
                    if (root != null && !alreadyRetired.Contains(root)) commit.RetiredViews.Add(root);
                }
            }
            consists.Clear();
            byId.Clear();
            dispatch.Clear();
            for (int i = 0; i < staticBodyMeshes.Count; i++) {
                var mesh = staticBodyMeshes[i];
                if (mesh == null) continue;
                if (commit != null) commit.RetiredMeshes.Add(mesh);
                else DestroyNow(mesh);
            }
            staticBodyMeshes.Clear();
            staticBodyCache.Clear();
            for (int i = 0; i < ownedLiveryMaterials.Count; i++) {
                TrainLiveryBinder.ReleaseMaterial(ownedLiveryMaterials[i]);
            }
            ownedLiveryMaterials.Clear();
            liveryMaterials.Clear();
        }

        public void Dispose() {
            if (markListenerAttached) {
                TrainMarkTextureCache.TextureUpdated -= OnTrainMarksUpdated;
                markListenerAttached = false;
            }
            TrainBeamLights.ClearIfOwner(this);
            lastPresentationDoc = null;
            for (int i = 0; i < consists.Count; i++) {
                var root = consists[i].Root;
                if (root != null) DestroyNow(root);
            }
            consists.Clear();
            byId.Clear();
            dispatch.Clear();
            for (int i = 0; i < staticBodyMeshes.Count; i++) {
                if (staticBodyMeshes[i] != null) DestroyNow(staticBodyMeshes[i]);
            }
            staticBodyMeshes.Clear();
            staticBodyCache.Clear();
            for (int i = 0; i < ownedLiveryMaterials.Count; i++) {
                TrainLiveryBinder.ReleaseMaterial(ownedLiveryMaterials[i]);
            }
            ownedLiveryMaterials.Clear();
            liveryMaterials.Clear();
        }

        /* -------------------------------------------------------------- helpers */

        /// <summary>
        /// Target model scale for a line's rolling stock, matching <see cref="OpeningModuleViews.ModelScaleOf"/>
        /// and <c>sim/stock.ts:trainScaleForStorey</c> (0.98 unless the line authored an explicit scale).
        /// </summary>
        public static float ResolveModelScale(StationLineRecord line) => OpeningModuleViews.ModelScaleOf(line);

        /// <summary>
        /// Applies <paramref name="targetScale"/> onto the promoted formation's <c>Consist</c> child
        /// (keeping the outer wrapper at <see cref="Vector3.one"/> so root-local metres and
        /// <see cref="TrainDoorRig"/> stay in world-metre units). Returns the scale that
        /// <see cref="TrainDoorRig.ForLine"/> should use in consist-root space.
        /// </summary>
        public static float ApplyConsistScale(GameObject instance, float bakedScale, float targetScale) {
            float effectiveTarget = targetScale > 0f ? targetScale : StationRailGeometry.DefaultScale;
            float effectiveBaked = bakedScale > 0f ? bakedScale : 1f;
            if (instance == null) return effectiveTarget;
            instance.transform.localScale = Vector3.one;
            var consist = instance.transform.Find("Unity basis/Consist");
            if (consist == null) {
                foreach (var child in instance.GetComponentsInChildren<Transform>(true)) {
                    if (string.Equals(child.name, "Consist", StringComparison.Ordinal)) {
                        consist = child;
                        break;
                    }
                }
            }
            if (consist != null) {
                consist.localScale = Vector3.one * effectiveTarget;
                return effectiveTarget;
            }
            float ratio = effectiveTarget / effectiveBaked;
            instance.transform.localScale = Vector3.one * ratio;
            return effectiveBaked;
        }

        /// <summary>Every `Car&lt;n&gt;-…` node of the promoted formation, in car order.</summary>
        public static List<Transform> CollectCars(GameObject consist) {
            var found = new List<KeyValuePair<int, Transform>>();
            if (consist == null) return new List<Transform>();
            foreach (var node in consist.GetComponentsInChildren<Transform>(true)) {
                int index = CarIndex(node.name);
                if (index < 0) continue;
                found.Add(new KeyValuePair<int, Transform>(index, node));
            }
            found.Sort((a, b) => a.Key.CompareTo(b.Key));
            var cars = new List<Transform>(found.Count);
            for (int i = 0; i < found.Count; i++) cars.Add(found[i].Value);
            return cars;
        }

        /// <summary>Every standalone `Gangway&lt;n&gt;` root the promoted formation carries.</summary>
        public static List<Transform> CollectGangways(GameObject consist) {
            var gangways = new List<Transform>();
            if (consist == null) return gangways;
            foreach (var node in consist.GetComponentsInChildren<Transform>(true)) {
                if (!node.name.StartsWith("Gangway", StringComparison.Ordinal)) continue;
                gangways.Add(node);
            }
            return gangways;
        }

        /// <summary>The `<n>` of `Car&lt;n&gt;-Part`; −1 for any other node.</summary>
        public static int CarIndex(string name) {
            if (string.IsNullOrEmpty(name) || !name.StartsWith("Car", StringComparison.Ordinal)) return -1;
            int dash = name.IndexOf('-', 3);
            if (dash <= 3) return -1;
            return int.TryParse(name.Substring(3, dash - 3), NumberStyles.Integer, CultureInfo.InvariantCulture, out var index) &&
                index >= 0 ? index : -1;
        }

        /// <summary>The car's document-axis box, measured while the staged world may be inactive.</summary>
        static bool TryDocumentBounds(Transform node, Transform root, out StationBox bounds) {
            bounds = default;
            // Mesh bounds rather than Renderer.bounds: the staged root is inactive
            // until commit (OpeningModuleViews makes the same choice).
            if (!OpeningModuleViews.MeshBoundsIn(node, root, out var local)) return false;
            var min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
            var max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
            for (int corner = 0; corner < 8; corner++) {
                var point = new Vector3(
                    (corner & 1) == 0 ? local.min.x : local.max.x,
                    (corner & 2) == 0 ? local.min.y : local.max.y,
                    (corner & 4) == 0 ? local.min.z : local.max.z);
                var document = StationCoordinates.WorldToDocument(root.TransformPoint(point));
                min = Vector3.Min(min, document);
                max = Vector3.Max(max, document);
            }
            bounds = new StationBox(min.x, min.y, min.z, max.x, max.y, max.z);
            return !bounds.IsEmpty;
        }

        internal readonly struct StagedConsistEntry {
            public readonly TrainConsistView View;
            public readonly StationViewRecord Record;
            public readonly int BankMask;

            public StagedConsistEntry(TrainConsistView view, StationViewRecord record, int bankMask) {
                View = view;
                Record = record;
                BankMask = bankMask;
            }
        }

        internal Dictionary<string, StaticCombinedPart[]> CloneStaticBodyCache() =>
            new Dictionary<string, StaticCombinedPart[]>(staticBodyCache, StringComparer.Ordinal);

        internal Dictionary<string, Material> CloneLiveryMaterials() =>
            new Dictionary<string, Material>(liveryMaterials, StringComparer.Ordinal);

        internal bool TryStageSingleConsist(
            StationWorldView world,
            StationDocument document,
            StationIndex index,
            StationLineRecord line,
            StationModuleRecord track,
            string formationKey,
            TrainCatalogue catalogue,
            Transform stagingParent,
            Action<string, string, string, string> reportUnresolved,
            Dictionary<string, StaticCombinedPart[]> workingCache,
            List<Mesh> newMeshes,
            Dictionary<string, Material> workingLivery,
            List<Material> newLiveryMaterials,
            out StagedConsistEntry staged) {
            staged = default;
            var trainId = line.Id + "|" + track.Id;
            var recordId = "train:" + trainId;
            if (catalogue == null) {
                reportUnresolved?.Invoke("no-train-catalogue", "train", recordId,
                    "No TrainCatalogue is bound to the scene, so no promoted formation can be drawn.");
                return false;
            }
            if (!catalogue.TryGet(formationKey, out var entry) || entry == null || entry.prefab == null) {
                reportUnresolved?.Invoke("no-formation", "train", recordId,
                    "No promoted formation for key '" + formationKey + "' (line " + line.Id +
                    " stock " + line.Stock + ", " + line.Cars + " cars, " + line.Power +
                    "); nothing is drawn and no box stands in for it.");
                return false;
            }
            float scale = ResolveModelScale(line);
            if (!TrainConsistGeometry.TryBerth(document, index, line, track, scale, out var berth, out var failure)) {
                reportUnresolved?.Invoke("train-berth", "train", recordId,
                    "The track record cannot give this consist a berth: " + failure + ".");
                return false;
            }
            if (entry.cars != line.Cars) {
                reportUnresolved?.Invoke("formation-car-count", "train", recordId,
                    "Formation '" + formationKey + "' carries " + entry.cars + " cars but the line runs " +
                    line.Cars + "; the cars on the rails follow the promoted formation.");
            }
            var instance = UnityEngine.Object.Instantiate(entry.prefab, stagingParent);
            instance.name = "consist " + trainId;
            float rigScale = ApplyConsistScale(instance, entry.bakedScale, scale);
            StationEditTrace.AddInstantiatedPrefab();

            var view = new TrainConsistView {
                TrainId = trainId, LineId = line.Id, TrackId = track.Id,
                FormationKey = formationKey, PrefabPath = entry.prefabPath ?? "",
                Stock = line.Stock, Scale = scale, Berth = berth, Root = instance,
                World = world,
            };
            view.Place();

            var carNodes = CollectCars(instance);
            if (carNodes.Count == 0) {
                reportUnresolved?.Invoke("no-cars", "train", recordId,
                    "The promoted formation '" + formationKey + "' carries no Car<n> node; nothing is drawn.");
                DestroyNow(instance);
                return false;
            }
            var boundsRoot = world.Root;
            for (int i = 0; i < carNodes.Count; i++) {
                var node = carNodes[i];
                var originalName = node.name;
                var dash = originalName.IndexOf('-');
                var part = dash >= 0 && dash + 1 < originalName.Length ? originalName.Substring(dash + 1) : originalName;
                node.name = recordId + "|" + i;
                var car = new TrainCarView { Index = i, Part = part, Root = node.gameObject };
                view.AddCar(car);
                car.DocumentPosition = StationCoordinates.WorldToDocument(node.position);
                int level = StationFloors.Band(car.DocumentPosition.z, document.Floors, document.LevelBase, document.StoreyHeight);
                car.LevelMin = car.LevelMax = level;
                if (TryDocumentBounds(node, boundsRoot, out var bounds)) {
                    car.Bounds = bounds;
                    car.HasBounds = true;
                }
            }

            var rig = new TrainDoorRig(instance, TrainDoorRig.ForLine(line.Stock, line.Cars, rigScale));
            view.Rig = rig;
            int bankMask = berth.DoorBankMask;
            view.DoorBankMask = bankMask;
            view.PlatformBank = (bankMask & 1) != 0 ? 1 : ((bankMask & 2) != 0 ? -1 : berth.DefaultPlatformBank);
            rig.SetActiveBankMask(bankMask);
            rig.Reset();
            if (rig.Leaves == 0) {
                reportUnresolved?.Invoke("train-rig-no-leaves", "train", recordId,
                    "The promoted formation carries no DoorNN leaf the rig can bind; its body is still drawn.");
            }

            var gangways = CollectGangways(instance);
            for (int i = 0; i < gangways.Count; i++) view.Gangways.Add(gangways[i]);
            view.CaptureCurveRestPoses();
            StationCommonMaterials.UpgradePrefabHierarchy(instance, entry.prefab.name);
            var lampLayout = TrainLampRig.Measure(instance, view.CarViews);
            MeasureDriverSeat(instance, view);
            CompactConsistStaticBodies(formationKey, view.CarViews, gangways, workingCache, newMeshes);
            view.LiveryBinding = TrainLiveryBinder.Capture(instance, line.Stock);
            view.LiveryBinding.FitCrewHinges = view.FitCrewHinges;
            TrainLiveryBinder.Apply(
                view.LiveryBinding,
                line.Id,
                string.IsNullOrEmpty(line.Colour) ? StationCityStyles.LineColourFor(line.Id, document.City) : line.Colour,
                document.City,
                workingLivery,
                newLiveryMaterials,
                recaptureVisibility: false,
                routeInfo: TrainScreenRouteInfo.FromDocument(document, line, berth.DirectionSign));
            view.StockLamps = lampLayout;
            view.LampRig = TrainLampRig.Attach(instance,
                TrainCityFront.Layout(view.LiveryBinding, instance.transform, lampLayout), track.Z < 0);
            view.CabinBoxes = lampLayout.Cabins.ToArray();
            view.CabinsUnderground = track.Z < 0;

            var grid = StationLevelGrid.FromDocument(document);
            var bands = StationModuleLevels.Of(track.Facts, grid);
            int trackLevel = bands.Length > 0 ? bands[0] : StationModuleLevels.Band(grid, track.Z);
            int trackLevelMax = bands.Length > 0 ? bands[bands.Length - 1] : trackLevel;
            view.LevelMin = trackLevel;
            view.LevelMax = trackLevelMax;
            view.LevelBands = bands;
            view.VisibilityRecordId = recordId;
            var consistBounds = TrackBandBounds(track, scale);
            view.ConsistBounds = consistBounds;
            view.HasConsistBounds = !consistBounds.IsEmpty;

            var record = new StationViewRecord {
                Role = TrainConsistRenderer.RoleName,
                ModuleId = recordId,
                Part = "consist",
                View = instance,
                Bounds = view.HasConsistBounds ? consistBounds : default,
                HasBounds = view.HasConsistBounds,
                LevelMin = trackLevel,
                LevelMax = trackLevelMax,
                LevelBands = bands,
            };

            var initialTarget = instance.GetComponent<StationVisibilityTarget>() ?? instance.AddComponent<StationVisibilityTarget>();
            initialTarget.Configure(StationPartRole.Train, bands, isParked: true);
            initialTarget.Refresh();
            view.Retire();

            staged = new StagedConsistEntry(view, record, bankMask);
            return true;
        }

        internal void CommitIncrementalDelta(
            StationDocument nextDocument,
            List<string> removedTrainIds,
            Dictionary<string, TrainBerth> retainedBerths,
            List<StagedConsistEntry> addedConsists,
            Dictionary<string, StaticCombinedPart[]> workingCache,
            List<Mesh> newMeshes,
            Dictionary<string, Material> workingLivery,
            List<Material> newLiveryMaterials,
            StationLocalViewCommit commit) {
            lastPresentationDoc = nextDocument;
            if (workingCache != null) {
                foreach (var kv in workingCache) staticBodyCache[kv.Key] = kv.Value;
            }
            if (newMeshes != null && newMeshes.Count > 0) staticBodyMeshes.AddRange(newMeshes);
            if (workingLivery != null) {
                foreach (var kv in workingLivery) liveryMaterials[kv.Key] = kv.Value;
            }
            if (newLiveryMaterials != null && newLiveryMaterials.Count > 0) ownedLiveryMaterials.AddRange(newLiveryMaterials);

            if (removedTrainIds != null && removedTrainIds.Count > 0) {
                var removedSet = new HashSet<string>(removedTrainIds, StringComparer.Ordinal);
                HashSet<GameObject> alreadyRetired = null;
                if (commit != null) {
                    alreadyRetired = new HashSet<GameObject>();
                    for (int i = 0; i < commit.RetiredViews.Count; i++) {
                        if (commit.RetiredViews[i] != null) alreadyRetired.Add(commit.RetiredViews[i]);
                    }
                }
                for (int i = consists.Count - 1; i >= 0; i--) {
                    var view = consists[i];
                    if (view == null || !removedSet.Contains(view.TrainId)) continue;
                    dispatch.Unbind(view.TrainId);
                    byId.Remove(view.TrainId);
                    consists.RemoveAt(i);
                    if (view.Root != null) {
                        if (commit != null) {
                            if (alreadyRetired.Add(view.Root)) commit.RetiredViews.Add(view.Root);
                        } else {
                            DestroyNow(view.Root);
                        }
                    }
                }
            }

            if (retainedBerths != null && retainedBerths.Count > 0) {
                for (int i = 0; i < consists.Count; i++) {
                    var view = consists[i];
                    if (view != null && retainedBerths.TryGetValue(view.TrainId, out var nextBerth)) {
                        view.Berth = nextBerth;
                    }
                }
            }

            if (addedConsists != null && addedConsists.Count > 0) {
                for (int i = 0; i < addedConsists.Count; i++) {
                    var item = addedConsists[i];
                    var view = item.View;
                    if (view == null) continue;
                    if (view.Rig != null && view.Rig.Leaves > 0) {
                        dispatch.BindTrainMask(view.TrainId, view.Rig, item.BankMask);
                    }
                    consists.Add(view);
                    byId[view.TrainId] = view;
                }
            }
            AttachMarkListener();
        }

        internal void ApplyRefreshedBerths(StationDocument nextDocument, Dictionary<string, TrainBerth> refreshed) {
            lastPresentationDoc = nextDocument;
            if (refreshed == null) return;
            for (int i = 0; i < consists.Count; i++) {
                var view = consists[i];
                if (view != null && refreshed.TryGetValue(view.TrainId, out var nextBerth)) {
                    view.Berth = nextBerth;
                }
            }
        }

        static void DestroyNow(UnityEngine.Object value) {
            if (!value) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }
    }

    /// <summary>
    /// The generic player's rolling-stock renderer, role <c>trains</c>. Every build
    /// stages a complete consist set for the committed document's (line, track)
    /// services; the per-frame half lives in <see cref="TrainConsistFrameSink"/>.
    ///
    /// The host reuses renderer instances across staged worlds (the old world's
    /// `Release()` runs after the new world's `Build()`), so state is keyed by
    /// <see cref="StationWorldView"/> and a release drops only worlds already
    /// disposed — the same contract as `VerticalModuleRenderer`.
    /// </summary>
    public sealed class TrainConsistRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        public const string RoleName = "trains";

        sealed class TrainPresentationStage : IStationLocalRendererStage {
            readonly WorldState state;
            readonly StationDocument nextDocument;

            public TrainPresentationStage(WorldState state, StationDocument nextDocument) {
                this.state = state;
                this.nextDocument = nextDocument;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                state?.Views?.RefreshPresentation(nextDocument);
            }

            public void Dispose() { }
        }

        sealed class TrainBerthRefreshStage : IStationLocalRendererStage {
            readonly TrainConsistRenderer owner;
            readonly WorldState state;
            readonly StationDocument nextDocument;
            readonly Dictionary<string, TrainBerth> refreshedBerths;

            public TrainBerthRefreshStage(
                TrainConsistRenderer owner,
                WorldState state,
                StationDocument nextDocument,
                Dictionary<string, TrainBerth> refreshedBerths) {
                this.owner = owner;
                this.state = state;
                this.nextDocument = nextDocument;
                this.refreshedBerths = refreshedBerths;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                state?.Views?.ApplyRefreshedBerths(nextDocument, refreshedBerths);
                owner.ViewsGeneration++;
            }

            public void Dispose() { }
        }

        static bool SameConsistStructure(TrainConsistView view, string formationKey, float scale, TrainBerth next) {
            if (view == null || view.Berth == null || next == null) return false;
            var cur = view.Berth;
            if (!string.Equals(view.FormationKey, formationKey, StringComparison.Ordinal)) return false;
            if (Math.Abs(view.Scale - scale) > 1e-4f) return false;
            if (cur.DirectionSign != next.DirectionSign ||
                cur.HasPlatform != next.HasPlatform ||
                cur.TrackDoorSides != next.TrackDoorSides ||
                cur.DoorBankMask != next.DoorBankMask ||
                cur.DefaultPlatformBank != next.DefaultPlatformBank ||
                cur.ThirdRailSide != next.ThirdRailSide) return false;
            if (Math.Abs(cur.HalfLength - next.HalfLength) > 1e-3f ||
                Math.Abs(cur.RailSurfaceZ - next.RailSurfaceZ) > 1e-3f ||
                Math.Abs(cur.CabinFloorDocumentZ - next.CabinFloorDocumentZ) > 1e-3f ||
                Math.Abs(cur.PlatformTopZ - next.PlatformTopZ) > 1e-3f) return false;
            if ((cur.DocumentPosition - next.DocumentPosition).sqrMagnitude > 1e-5f) return false;
            if ((cur.Facing - next.Facing).sqrMagnitude > 1e-5f) return false;
            if (cur.HasCurve != next.HasCurve) return false;
            return true;
        }

        static bool TryMatchExistingConsists(
            TrainConsistViews existingViews,
            StationDocument nextDocument,
            StationIndex nextIndex,
            TrainCatalogue catalogue,
            out Dictionary<string, TrainBerth> refreshedBerths) {
            refreshedBerths = null;
            if (existingViews == null || nextDocument == null || nextIndex == null || catalogue == null) return false;
            var curConsists = existingViews.Consists;
            var matched = new Dictionary<string, TrainBerth>(curConsists.Count, StringComparer.Ordinal);
            for (int l = 0; l < nextDocument.Lines.Count; l++) {
                var line = nextDocument.Lines[l];
                if (line == null || string.IsNullOrEmpty(line.Id)) continue;
                var formationKey = TrainFormations.Select(line.Stock, line.Cars, line.Power, catalogue);
                var tracks = TrainConsistGeometry.ServiceTracks(nextIndex, line.Id);
                if (tracks.Count == 0) continue;
                if (!catalogue.TryGet(formationKey, out var entry) || entry == null || entry.prefab == null) return false;
                float scale = TrainConsistViews.ResolveModelScale(line);
                for (int t = 0; t < tracks.Count; t++) {
                    var track = tracks[t];
                    if (!TrainConsistGeometry.TryBerth(nextDocument, nextIndex, line, track, scale, out var berth, out _)) {
                        return false;
                    }
                    string trainId = line.Id + "|" + track.Id;
                    if (!existingViews.TryGet(trainId, out var curView) ||
                        !SameConsistStructure(curView, formationKey, scale, berth)) {
                        return false;
                    }
                    matched[trainId] = berth;
                }
            }
            if (matched.Count != curConsists.Count) return false;
            refreshedBerths = matched;
            return true;
        }

        sealed class StagedTrainRebuild : IStationLocalRendererStage {
            readonly TrainConsistRenderer owner;
            readonly WorldState state;
            readonly TrainConsistViews nextViews;
            readonly List<StationViewRecord> stagedRecords;
            bool committed;

            public StagedTrainRebuild(
                TrainConsistRenderer owner,
                WorldState state,
                TrainConsistViews nextViews,
                List<StationViewRecord> stagedRecords) {
                this.owner = owner;
                this.state = state;
                this.nextViews = nextViews;
                this.stagedRecords = stagedRecords;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                world.RetireRecordsWhere(r => r.Role == RoleName, commit, retireViewObjects: true);
                var oldViews = state.Views;
                if (oldViews != null) {
                    nextViews.LogDoorEvents = oldViews.LogDoorEvents;
                    oldViews.DisposeRetired(commit);
                }
                var roleRoot = world.RoleRoot(RoleName);
                var nextConsists = nextViews.Consists;
                for (int i = 0; i < nextConsists.Count; i++) {
                    var root = nextConsists[i]?.Root;
                    if (root != null && roleRoot != null) root.transform.SetParent(roleRoot, false);
                }
                for (int i = 0; i < stagedRecords.Count; i++) {
                    world.AddLocalRecord(stagedRecords[i], commit);
                }
                nextViews.AttachMarkListener();
                nextViews.BindBeamDriver(roleRoot);
                state.Views = nextViews;
                owner.ViewsGeneration++;
            }

            public void Dispose() {
                if (committed) return;
                nextViews?.Dispose();
                stagedRecords?.Clear();
            }
        }

        sealed class StagedTrainDelta : IStationLocalRendererStage {
            readonly TrainConsistRenderer owner;
            readonly WorldState state;
            readonly StationDocument nextDocument;
            readonly List<string> removedTrainIds;
            readonly Dictionary<string, TrainBerth> retainedBerths;
            readonly List<TrainConsistViews.StagedConsistEntry> addedConsists;
            readonly Dictionary<string, TrainConsistViews.StaticCombinedPart[]> workingCache;
            readonly List<Mesh> newMeshes;
            readonly Dictionary<string, Material> workingLivery;
            readonly List<Material> newLiveryMaterials;
            readonly bool refreshPresentation;
            bool committed;

            public StagedTrainDelta(
                TrainConsistRenderer owner,
                WorldState state,
                StationDocument nextDocument,
                List<string> removedTrainIds,
                Dictionary<string, TrainBerth> retainedBerths,
                List<TrainConsistViews.StagedConsistEntry> addedConsists,
                Dictionary<string, TrainConsistViews.StaticCombinedPart[]> workingCache,
                List<Mesh> newMeshes,
                Dictionary<string, Material> workingLivery,
                List<Material> newLiveryMaterials,
                bool refreshPresentation) {
                this.owner = owner;
                this.state = state;
                this.nextDocument = nextDocument;
                this.removedTrainIds = removedTrainIds;
                this.retainedBerths = retainedBerths;
                this.addedConsists = addedConsists;
                this.workingCache = workingCache;
                this.newMeshes = newMeshes;
                this.workingLivery = workingLivery;
                this.newLiveryMaterials = newLiveryMaterials;
                this.refreshPresentation = refreshPresentation;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                if (removedTrainIds != null && removedTrainIds.Count > 0) {
                    var removedRecordIds = new HashSet<string>(StringComparer.Ordinal);
                    for (int i = 0; i < removedTrainIds.Count; i++) removedRecordIds.Add("train:" + removedTrainIds[i]);
                    world.RetireRecordsWhere(r => r.Role == RoleName && removedRecordIds.Contains(r.ModuleId), commit, retireViewObjects: true);
                }
                var roleRoot = world.RoleRoot(RoleName);
                if (addedConsists != null) {
                    for (int i = 0; i < addedConsists.Count; i++) {
                        var root = addedConsists[i].View?.Root;
                        if (root != null && roleRoot != null) root.transform.SetParent(roleRoot, false);
                        if (addedConsists[i].Record != null) world.AddLocalRecord(addedConsists[i].Record, commit);
                    }
                }
                state.Views.CommitIncrementalDelta(
                    nextDocument,
                    removedTrainIds,
                    retainedBerths,
                    addedConsists,
                    workingCache,
                    newMeshes,
                    workingLivery,
                    newLiveryMaterials,
                    commit);
                if (refreshPresentation) {
                    state.Views.RefreshPresentation(nextDocument);
                }
                owner.ViewsGeneration++;
            }

            public void Dispose() {
                if (committed) return;
                if (addedConsists != null) {
                    for (int i = 0; i < addedConsists.Count; i++) {
                        var root = addedConsists[i].View?.Root;
                        if (root != null) {
                            if (Application.isPlaying) UnityEngine.Object.Destroy(root);
                            else UnityEngine.Object.DestroyImmediate(root);
                        }
                    }
                    addedConsists.Clear();
                }
                if (newMeshes != null) {
                    for (int i = 0; i < newMeshes.Count; i++) {
                        if (newMeshes[i] == null) continue;
                        if (Application.isPlaying) UnityEngine.Object.Destroy(newMeshes[i]);
                        else UnityEngine.Object.DestroyImmediate(newMeshes[i]);
                    }
                    newMeshes.Clear();
                }
                if (newLiveryMaterials != null) {
                    for (int i = 0; i < newLiveryMaterials.Count; i++) {
                        TrainLiveryBinder.ReleaseMaterial(newLiveryMaterials[i]);
                    }
                    newLiveryMaterials.Clear();
                }
            }
        }

        public bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            WorldState state = null;
            for (int i = worlds.Count - 1; i >= 0; i--) {
                if (worlds[i].World == context.World) { state = worlds[i]; break; }
            }
            if (state == null) {
                fallbackReason = "no-train-state";
                return false;
            }

            bool needsRebuild = context.LineStructureChanged;
            if (!needsRebuild && context.VisualChangedLineIds.Count > 0 &&
                context.PrevDocument != null && context.NextDocument != null) {
                for (int i = 0; i < context.NextDocument.Lines.Count; i++) {
                    var nextLine = context.NextDocument.Lines[i];
                    if (nextLine == null || !context.VisualChangedLineIds.Contains(nextLine.Id)) continue;
                    StationLineRecord prevLine = null;
                    for (int p = 0; p < context.PrevDocument.Lines.Count; p++) {
                        if (string.Equals(context.PrevDocument.Lines[p]?.Id, nextLine.Id, StringComparison.Ordinal)) {
                            prevLine = context.PrevDocument.Lines[p];
                            break;
                        }
                    }
                    if (prevLine != null && !string.Equals(prevLine.Psd, nextLine.Psd, StringComparison.Ordinal)) {
                        needsRebuild = true;
                        break;
                    }
                }
            }
            if (!needsRebuild) {
                var delta = context.Delta;
                for (int i = 0; i < delta.RemovedModules.Count; i++) {
                    if (context.PrevIndex.TryGetModule(delta.RemovedModules[i], out var oldMod) &&
                        oldMod != null && (oldMod.Type == "track" || oldMod.Type == "platform-edge")) {
                        needsRebuild = true;
                        break;
                    }
                }
            }
            if (!needsRebuild) {
                var delta = context.Delta;
                for (int i = 0; i < delta.ChangedModules.Count; i++) {
                    var mod = delta.ChangedModules[i];
                    if (mod != null && (mod.Type == "track" || mod.Type == "platform-edge")) {
                        needsRebuild = true;
                        break;
                    }
                }
            }

            if (needsRebuild) {
                if (!context.LineStructureChanged &&
                    !context.CityChanged &&
                    context.VisualChangedLineIds.Count == 0 &&
                    TryMatchExistingConsists(state.Views, context.NextDocument, context.NextIndex,
                        context.World.TrainCatalogue, out var refreshedBerths)) {
                    stage = new TrainBerthRefreshStage(this, state, context.NextDocument, refreshedBerths);
                    return true;
                }
                if (state.Views != null) {
                    var existingViews = state.Views;
                    var catalogue = context.World.TrainCatalogue;
                    var retainedBerths = new Dictionary<string, TrainBerth>(existingViews.Consists.Count, StringComparer.Ordinal);
                    var desiredIds = new HashSet<string>(StringComparer.Ordinal);
                    var addedConsists = new List<TrainConsistViews.StagedConsistEntry>();
                    var workingCache = existingViews.CloneStaticBodyCache();
                    var newMeshes = new List<Mesh>();
                    var workingLivery = existingViews.CloneLiveryMaterials();
                    var newLiveryMaterials = new List<Material>();
                    try {
                        var lines = context.NextDocument.Lines;
                        for (int l = 0; l < lines.Count; l++) {
                            var line = lines[l];
                            if (line == null || string.IsNullOrEmpty(line.Id)) continue;
                            var formationKey = TrainFormations.Select(line.Stock, line.Cars, line.Power, catalogue);
                            var tracks = TrainConsistGeometry.ServiceTracks(context.NextIndex, line.Id);
                            if (tracks.Count == 0) {
                                context.ReportUnresolved("train-no-track", "line", line.Id,
                                    "Line '" + line.Id + "' runs no saved track module, so no consist is drawn for it.");
                                continue;
                            }
                            bool hasEntry = catalogue != null && catalogue.TryGet(formationKey, out var entry) &&
                                entry != null && entry.prefab != null;
                            float scale = TrainConsistViews.ResolveModelScale(line);
                            for (int t = 0; t < tracks.Count; t++) {
                                var track = tracks[t];
                                string trainId = line.Id + "|" + track.Id;
                                desiredIds.Add(trainId);
                                if (hasEntry &&
                                    existingViews.TryGet(trainId, out var curView) &&
                                    TrainConsistGeometry.TryBerth(context.NextDocument, context.NextIndex, line, track, scale, out var berth, out _) &&
                                    SameConsistStructure(curView, formationKey, scale, berth)) {
                                    retainedBerths[trainId] = berth;
                                    continue;
                                }
                                if (existingViews.TryStageSingleConsist(
                                        context.World, context.NextDocument, context.NextIndex,
                                        line, track, formationKey, catalogue, context.StagingRoot,
                                        context.ReportUnresolved,
                                        workingCache, newMeshes, workingLivery, newLiveryMaterials,
                                        out var stagedEntry)) {
                                    addedConsists.Add(stagedEntry);
                                }
                            }
                        }
                        var removedTrainIds = new List<string>();
                        var curList = existingViews.Consists;
                        for (int i = 0; i < curList.Count; i++) {
                            var cur = curList[i];
                            if (cur == null) continue;
                            if (!retainedBerths.ContainsKey(cur.TrainId)) {
                                removedTrainIds.Add(cur.TrainId);
                            }
                        }
                        bool refreshPres = context.CityChanged || context.VisualChangedLineIds.Count > 0;
                        stage = new StagedTrainDelta(
                            this, state, context.NextDocument,
                            removedTrainIds, retainedBerths, addedConsists,
                            workingCache, newMeshes, workingLivery, newLiveryMaterials,
                            refreshPres);
                        return true;
                    } catch {
                        for (int i = 0; i < addedConsists.Count; i++) {
                            var root = addedConsists[i].View?.Root;
                            if (root != null) {
                                if (Application.isPlaying) UnityEngine.Object.Destroy(root);
                                else UnityEngine.Object.DestroyImmediate(root);
                            }
                        }
                        for (int i = 0; i < newMeshes.Count; i++) {
                            if (newMeshes[i] == null) continue;
                            if (Application.isPlaying) UnityEngine.Object.Destroy(newMeshes[i]);
                            else UnityEngine.Object.DestroyImmediate(newMeshes[i]);
                        }
                        for (int i = 0; i < newLiveryMaterials.Count; i++) {
                            TrainLiveryBinder.ReleaseMaterial(newLiveryMaterials[i]);
                        }
                        throw;
                    }
                }
                var nextViews = new TrainConsistViews();
                var stagedRecords = new List<StationViewRecord>();
                try {
                    nextViews.StageBuild(
                        context.World,
                        context.NextDocument,
                        context.NextIndex,
                        context.StagingRoot,
                        context.ReportUnresolved,
                        stagedRecords);
                } catch {
                    nextViews.Dispose();
                    throw;
                }
                stage = new StagedTrainRebuild(this, state, nextViews, stagedRecords);
                return true;
            }

            if ((context.CityChanged || context.VisualChangedLineIds.Count > 0) && state.Views != null) {
                stage = new TrainPresentationStage(state, context.NextDocument);
            }
            return true;
        }

        sealed class WorldState {
            public StationWorldView World;
            public StationViewBuildContext Context;
            public TrainConsistViews Views;
            public int Serial;
        }

        readonly List<WorldState> worlds = new List<WorldState>();
        int serial;

        public string Role => RoleName;
        /// <summary>The renderer of the active built world; the frame sink and the report use it.</summary>
        public static TrainConsistRenderer Current { get; private set; }
        /// <summary>The last failure, kept off the Console so a console-clean gate is not broken.</summary>
        public string LastError { get; internal set; } = "";
        /// <summary>Incremented whenever active consists are rebuilt so the frame sink snaps and mounts immediately.</summary>
        public int ViewsGeneration { get; private set; }

        public IReadOnlyList<TrainConsistView> Consists {
            get {
                var state = ActiveState();
                return state != null ? (IReadOnlyList<TrainConsistView>)state.Views.Consists : Array.Empty<TrainConsistView>();
            }
        }

        public bool TryGetConsist(string trainId, out TrainConsistView view) {
            var state = ActiveState();
            view = null;
            return state != null && state.Views.TryGet(trainId ?? "", out view);
        }

        public ModuleMotionProbe Probe(string trainId) {
            var state = ActiveState();
            return state != null ? state.Views.Probe(trainId) : default;
        }

        /// <summary>Record per-event door presentation for the active world (off in the player).</summary>
        public bool LogDoorEvents {
            get { var state = ActiveState(); return state != null && state.Views.LogDoorEvents; }
            set { var state = ActiveState(); if (state != null) state.Views.LogDoorEvents = value; }
        }

        /// <summary>The active world's recorded door events, oldest first.</summary>
        public IReadOnlyList<TrainDoorEvent> DoorEvents {
            get { var state = ActiveState(); return state != null ? state.Views.DoorEvents : Array.Empty<TrainDoorEvent>(); }
        }

        public void ClearDoorEvents() { ActiveState()?.Views.ClearDoorEvents(); }

        public void RefreshPresentation(StationDocument document) {
            ActiveState()?.Views.RefreshPresentation(document);
        }

        public void Build(StationViewBuildContext context) {
            if (context == null) throw new ArgumentNullException(nameof(context));
            DropDisposedWorlds();
            var state = new WorldState {
                World = context.World, Context = context, Views = new TrainConsistViews(), Serial = ++serial,
            };
            worlds.Add(state);
            Current = this;
            ViewsGeneration++;
            try {
                state.Views.Build(context);
            } catch (Exception error) {
                // A rendering family must never refuse the whole station install for
                // one malformed formation: name it and leave the rest standing.
                LastError = error.GetType().Name + ": " + error.Message;
                context.ReportUnresolved("train-build-failed", "renderer", RoleName, LastError);
            }
        }

        /// <summary>One published session frame; false when the active world has no consults.</summary>
        public bool Apply(StationMotionFrame frame) => Apply(frame, 1f, false);

        /// <summary>Sample the frame at a presentation fraction (see <see cref="TrainConsistViews.Apply"/>).</summary>
        public bool Apply(StationMotionFrame frame, float alpha, bool resetHistory = false) {
            var state = ActiveState();
            if (state == null) return false;
            try {
                return state.Views.Apply(frame, alpha, resetHistory);
            } catch (Exception error) {
                LastError = error.GetType().Name + ": " + error.Message;
                return false;
            }
        }

        public void Release() => DropDisposedWorlds();

        /// <summary>Drop one world explicitly (tests and a station switch that bypasses Dispose).</summary>
        public void ReleaseWorld(StationWorldView world) {
            for (int i = worlds.Count - 1; i >= 0; i--) {
                if (!ReferenceEquals(worlds[i].World, world)) continue;
                worlds[i].Views.Dispose();
                worlds.RemoveAt(i);
            }
            if (worlds.Count == 0 && ReferenceEquals(Current, this)) Current = null;
        }

        void DropDisposedWorlds() {
            for (int i = worlds.Count - 1; i >= 0; i--) {
                var state = worlds[i];
                if (state.World != null && !state.World.IsDisposed) continue;
                state.Views.Dispose();
                worlds.RemoveAt(i);
            }
            if (worlds.Count == 0 && ReferenceEquals(Current, this)) Current = null;
        }

        WorldState ActiveState() {
            for (int i = worlds.Count - 1; i >= 0; i--) {
                var state = worlds[i];
                if (state.World != null && !state.World.IsDisposed && state.World.IsActivated) return state;
            }
            for (int i = worlds.Count - 1; i >= 0; i--) {
                var state = worlds[i];
                if (state.World != null && !state.World.IsDisposed) return state;
            }
            return null;
        }
    }

    /// <summary>
    /// Per-frame half of the rolling stock: the host ticks frame sinks with the
    /// committed station, so the sink reads the live session's own
    /// <see cref="StationMotionFrame"/> through the same seam
    /// `ModuleMotionFrameSink` uses (no host or scene edit).
    ///
    /// The source frame is refreshed on a fixed-tick boundary only; every rendered
    /// frame then samples it at the scheduler's presentation fraction, so an approach
    /// or departure moves continuously instead of once a simulated second (RCA 14 §5).
    /// A paused station has a frozen fraction, which is the identity and holds the last
    /// presented pose; a seek, restart or session switch drops the interpolation pair.
    /// </summary>
    sealed class TrainConsistFrameSink : IStationFrameSink {
        StationSimulationSession session;
        StationMotionFrame frame;
        long lastTick = long.MinValue;
        long lastEpoch = long.MinValue;
        int lastViewsGeneration = -1;
        long tickSpan = 1;
        bool hasFrame;

        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
            var renderer = TrainConsistRenderer.Current;
            if (renderer == null || document == null) return;
            try {
                var host = StationGameHost.ResolveActive();
                if (host == null) return;
                var simHost = host.Simulation as StationSimulationHost;
                var published = simHost?.PresentationFrame;
                if (published == null) return;
                var live = simHost.Session;
                int viewsGen = renderer.ViewsGeneration;
                bool reset = !ReferenceEquals(live, session) || clock.Epoch != lastEpoch || viewsGen != lastViewsGeneration;
                if (reset) {
                    // A new session, invalidated history, or locally restaged consist set:
                    // snap to the frame's own pose instead of blending from a route the station no longer has.
                    session = live;
                    lastEpoch = clock.Epoch;
                    lastViewsGeneration = viewsGen;
                    lastTick = published.Tick;
                    tickSpan = 1;
                    frame = published.Motion;
                    hasFrame = true;
                    renderer.Apply(frame, 1f, true);
                    return;
                }
                if (!hasFrame || published.Tick != lastTick) {
                    tickSpan = hasFrame && published.Tick > lastTick ? published.Tick - lastTick : 1;
                    frame = published.Motion;
                    lastTick = published.Tick;
                    hasFrame = true;
                }
                // Match PassengerCrowdView's multi-tick span scaling so approaching/departing
                // consists stay locked 1:1 with their cabin riders during fast-forward.
                float alpha = tickSpan > 1
                    ? (float)(1.0 - (1.0 - clock.Fraction) / tickSpan)
                    : (float)clock.Fraction;
                renderer.Apply(frame, alpha, false);
            } catch (Exception error) {
                renderer.LastError = error.GetType().Name + ": " + error.Message;
            }
        }
    }

    /// <summary>Process-wide registration of the rolling-stock renderer and its frame sink.</summary>
    public static class TrainConsistFeature {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() => RegisterNow();

        /// <summary>Idempotent registration seam for an explicit host or a PlayMode test.</summary>
        public static void RegisterNow() {
            StationRenderers.Add(new TrainConsistRenderer());
            StationFrameSinks.Add(new TrainConsistFrameSink());
        }
    }
}
