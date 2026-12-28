using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App.Views {
    /// <summary>One passenger cabin volume in consist-local space (X along the car, Y up, Z across).</summary>
    public struct TrainCabinBox {
        public Vector3 Center;
        public Vector3 Half;
        /// <summary>Measured ceiling light strip center offset along X from <see cref="Center"/>.</summary>
        public float StripCenterX;
        /// <summary>Measured half-length of the ceiling light strips along X (0 = derive from <see cref="Half"/>).</summary>
        public float StripHalfLen;
        /// <summary>Measured diffuser face Y offset from <see cref="Center"/>.</summary>
        public float StripLocalY;
        /// <summary>Measured lateral half-spacing |Z| of the twin ceiling light strips (~0.83 m).</summary>
        public float StripHalfZ;
    }

    /// <summary>Measured consist-local lamp clusters discovered on one train formation before static-body compaction.</summary>
    public sealed class TrainLampLayout {
        public readonly List<TrainCabinBox> Cabins = new List<TrainCabinBox>(8);
        public struct Cluster {
            public bool Present;
            public Vector3 Center;
            public float OuterX;
            public float SpanY;
            public float SpanZ;
        }

        public float HeadDirX = 1f;
        public float TailDirX = -1f;
        public Cluster HeadLowerLeft;
        public Cluster HeadLowerRight;
        public Cluster HeadUpperLeft;
        public Cluster HeadUpperRight;
        public Cluster TailLowerLeft;
        public Cluster TailLowerRight;
        public Cluster TailUpperLeft;
        public Cluster TailUpperRight;

        public bool HasAnyHead =>
            HeadLowerLeft.Present || HeadLowerRight.Present || HeadUpperLeft.Present || HeadUpperRight.Present;
        public bool HasAnyTail =>
            TailLowerLeft.Present || TailLowerRight.Present || TailUpperLeft.Present || TailUpperRight.Present;

        public bool TryHeadBeamOrigin(out Vector3 localOrigin, out Vector3 localDir) {
            if (HeadLowerLeft.Present && HeadLowerRight.Present) {
                float x = HeadDirX > 0f
                    ? Mathf.Max(HeadLowerLeft.OuterX, HeadLowerRight.OuterX)
                    : Mathf.Min(HeadLowerLeft.OuterX, HeadLowerRight.OuterX);
                localOrigin = new Vector3(
                    x + HeadDirX * 0.04f,
                    0.5f * (HeadLowerLeft.Center.y + HeadLowerRight.Center.y),
                    0.5f * (HeadLowerLeft.Center.z + HeadLowerRight.Center.z));
                localDir = new Vector3(HeadDirX, -0.052f, 0f).normalized;
                return true;
            }
            if (HeadLowerLeft.Present || HeadLowerRight.Present) {
                var c = HeadLowerLeft.Present ? HeadLowerLeft : HeadLowerRight;
                localOrigin = new Vector3(c.OuterX + HeadDirX * 0.04f, c.Center.y, c.Center.z);
                localDir = new Vector3(HeadDirX, -0.052f, 0f).normalized;
                return true;
            }
            localOrigin = Vector3.zero;
            localDir = Vector3.right;
            return false;
        }

        public bool TryTailBeamOrigin(out Vector3 localOrigin, out Vector3 localDir) {
            if (TailLowerLeft.Present && TailLowerRight.Present) {
                float x = TailDirX > 0f
                    ? Mathf.Max(TailLowerLeft.OuterX, TailLowerRight.OuterX)
                    : Mathf.Min(TailLowerLeft.OuterX, TailLowerRight.OuterX);
                localOrigin = new Vector3(
                    x + TailDirX * 0.04f,
                    0.5f * (TailLowerLeft.Center.y + TailLowerRight.Center.y),
                    0.5f * (TailLowerLeft.Center.z + TailLowerRight.Center.z));
                localDir = new Vector3(TailDirX, -0.055f, 0f).normalized;
                return true;
            }
            if (TailLowerLeft.Present || TailLowerRight.Present) {
                var c = TailLowerLeft.Present ? TailLowerLeft : TailLowerRight;
                localOrigin = new Vector3(c.OuterX + TailDirX * 0.04f, c.Center.y, c.Center.z);
                localDir = new Vector3(TailDirX, -0.055f, 0f).normalized;
                return true;
            }
            localOrigin = Vector3.zero;
            localDir = Vector3.left;
            return false;
        }
    }

    /// <summary>
    /// Per-consist volumetric headlight/taillight beam cones and optical lamp glare rig.
    /// Measures exact lamp positions from the promoted formation's <c>headlight</c> / <c>taillight</c>
    /// meshes across all five rolling-stock classes (A/B/C/D/L) before static compaction.
    /// </summary>
    public sealed class TrainLampRig {
        public const string BeamShaderName = "Metro/Station Train Beam";
        public const string BeamShaderResource = "StationTrainBeam";
        public const string FlareShaderName = "Metro/Station Train Flare";
        public const string FlareShaderResource = "StationTrainFlare";

        static readonly int BeamColorId = Shader.PropertyToID("_BeamColor");
        static readonly int BeamParamsId = Shader.PropertyToID("_BeamParams");
        static readonly int FlareColorId = Shader.PropertyToID("_FlareColor");
        static readonly int FlareParamsId = Shader.PropertyToID("_FlareParams");

        static Mesh headCoreConeMesh;
        static Mesh headOuterConeMesh;
        static Mesh tailConeMesh;
        static Mesh flareQuadMesh;

        sealed class MaterialSet {
            public Material HeadCoreBeam;
            public Material HeadOuterBeam;
            public Material TailBeam;
            public Material HeadMainFlare;
            public Material HeadMarkerFlare;
            public Material TailMainFlare;
            public Material TailMarkerFlare;
        }

        static MaterialSet undergroundMaterials;
        static MaterialSet surfaceMaterials;
        static float lastSurfaceNightFactor = -1f;

        public GameObject Root { get; private set; }
        public TrainLampLayout Layout { get; private set; }
        public bool Underground { get; private set; }
        public bool HasHeadBeam { get; private set; }
        public Vector3 HeadLocalOrigin { get; private set; }
        public Vector3 HeadLocalDir { get; private set; }
        public bool HasTailBeam { get; private set; }
        public Vector3 TailLocalOrigin { get; private set; }
        public Vector3 TailLocalDir { get; private set; }
        public int BeamRendererCount { get; private set; }
        public int FlareRendererCount { get; private set; }

        public static Shader FindBeamShader() =>
            Resources.Load<Shader>(BeamShaderResource) ?? Shader.Find(BeamShaderName);

        public static Shader FindFlareShader() =>
            Resources.Load<Shader>(FlareShaderResource) ?? Shader.Find(FlareShaderName);

        struct ClusterAcc {
            public bool Any;
            public Bounds Bounds;

            public void Include(Bounds b) {
                if (!Any) { Bounds = b; Any = true; }
                else Bounds.Encapsulate(b);
            }

            public TrainLampLayout.Cluster Finish(float dirX) {
                if (!Any) return default;
                return new TrainLampLayout.Cluster {
                    Present = true,
                    Center = Bounds.center,
                    OuterX = dirX > 0f ? Bounds.max.x : Bounds.min.x,
                    SpanY = Bounds.size.y,
                    SpanZ = Bounds.size.z,
                };
            }
        }

        static string BaseMaterialName(Material mat) {
            if (mat == null || string.IsNullOrEmpty(mat.name)) return "";
            string n = mat.name;
            const string inst = " (Instance)";
            if (n.EndsWith(inst, StringComparison.Ordinal)) n = n.Substring(0, n.Length - inst.Length);
            return n.Trim();
        }

        /// <summary>
        /// Measure every <c>headlight</c> and <c>taillight</c> mesh cluster in consist-local space
        /// prior to <c>CompactConsistStaticBodies</c>.
        /// </summary>
        public static TrainLampLayout Measure(GameObject consistRoot, IReadOnlyList<TrainCarView> cars) {
            var layout = new TrainLampLayout();
            if (consistRoot == null) return layout;

            var rootInv = consistRoot.transform.worldToLocalMatrix;
            var headSamples = new List<Bounds>(12);
            var tailSamples = new List<Bounds>(12);

            void ScanSubtree(Transform root) {
                if (root == null) return;
                var filters = root.GetComponentsInChildren<MeshFilter>(includeInactive: true);
                for (int i = 0; i < filters.Length; i++) {
                    var mf = filters[i];
                    if (mf == null || mf.sharedMesh == null) continue;
                    var mr = mf.GetComponent<MeshRenderer>();
                    if (mr == null || !mr.enabled) continue;
                    var mats = mr.sharedMaterials;
                    if (mats == null || mats.Length == 0) continue;
                    bool isHead = false, isTail = false;
                    for (int m = 0; m < mats.Length; m++) {
                        string name = BaseMaterialName(mats[m]);
                        if (string.Equals(name, "headlight", StringComparison.OrdinalIgnoreCase)) isHead = true;
                        else if (string.Equals(name, "taillight", StringComparison.OrdinalIgnoreCase)) isTail = true;
                    }
                    if (!isHead && !isTail) continue;
                    var localBounds = TransformBounds(mf.sharedMesh.bounds, rootInv * mf.transform.localToWorldMatrix);
                    if (isHead) headSamples.Add(localBounds);
                    if (isTail) tailSamples.Add(localBounds);
                }
            }

            if (cars != null && cars.Count > 0) {
                ScanSubtree(cars[0]?.Transform);
                if (cars.Count > 1) ScanSubtree(cars[cars.Count - 1]?.Transform);
            } else {
                ScanSubtree(consistRoot.transform);
            }

            if (headSamples.Count > 0) {
                float sumX = 0f;
                for (int i = 0; i < headSamples.Count; i++) sumX += headSamples[i].center.x;
                layout.HeadDirX = sumX >= 0f ? 1f : -1f;
                ClusterAcc loL = default, loR = default, hiL = default, hiR = default;
                for (int i = 0; i < headSamples.Count; i++) {
                    var b = headSamples[i];
                    // Upper brow markers sit at y >= 2.75 m across all five stock classes,
                    // while streamlined Type D lower lamps rise to ~2.35 m.
                    bool upper = b.center.y >= 2.55f;
                    bool left = b.center.z >= 0f;
                    if (upper) {
                        if (left) hiL.Include(b); else hiR.Include(b);
                    } else {
                        if (left) loL.Include(b); else loR.Include(b);
                    }
                }
                layout.HeadLowerLeft = loL.Finish(layout.HeadDirX);
                layout.HeadLowerRight = loR.Finish(layout.HeadDirX);
                layout.HeadUpperLeft = hiL.Finish(layout.HeadDirX);
                layout.HeadUpperRight = hiR.Finish(layout.HeadDirX);
            }

            if (tailSamples.Count > 0) {
                float sumX = 0f;
                for (int i = 0; i < tailSamples.Count; i++) sumX += tailSamples[i].center.x;
                layout.TailDirX = sumX >= 0f ? 1f : -1f;
                ClusterAcc loL = default, loR = default, hiL = default, hiR = default;
                for (int i = 0; i < tailSamples.Count; i++) {
                    var b = tailSamples[i];
                    bool upper = b.center.y >= 2.55f;
                    bool left = b.center.z >= 0f;
                    if (upper) {
                        if (left) hiL.Include(b); else hiR.Include(b);
                    } else {
                        if (left) loL.Include(b); else loR.Include(b);
                    }
                }
                layout.TailLowerLeft = loL.Finish(layout.TailDirX);
                layout.TailLowerRight = loR.Finish(layout.TailDirX);
                layout.TailUpperLeft = hiL.Finish(layout.TailDirX);
                layout.TailUpperRight = hiR.Finish(layout.TailDirX);
            }

            MeasureCabins(consistRoot, cars, layout);
            return layout;
        }

        /// <summary>Measure every car's passenger cabin from its `cabin-floor`, `cabin-ceiling`, and `cabin-light-strip` meshes.</summary>
        static void MeasureCabins(GameObject consistRoot, IReadOnlyList<TrainCarView> cars, TrainLampLayout layout) {
            if (cars == null) return;
            var rootInv = consistRoot.transform.worldToLocalMatrix;
            for (int c = 0; c < cars.Count; c++) {
                var carTransform = cars[c]?.Transform;
                if (carTransform == null) continue;
                ClusterAcc floor = default, ceiling = default, strips = default;
                float stripAbsZSum = 0f;
                int stripCount = 0;
                var filters = carTransform.GetComponentsInChildren<MeshFilter>(includeInactive: true);
                for (int i = 0; i < filters.Length; i++) {
                    var mf = filters[i];
                    if (mf == null || mf.sharedMesh == null) continue;
                    string n = mf.gameObject.name;
                    bool isFloor = n.StartsWith("cabin-floor", StringComparison.Ordinal);
                    bool isCeiling = !isFloor && n.StartsWith("cabin-ceiling", StringComparison.Ordinal);
                    bool isStrip = !isFloor && !isCeiling && n.StartsWith("cabin-light-strip", StringComparison.Ordinal);
                    if (!isFloor && !isCeiling && !isStrip) continue;
                    var b = TransformBounds(mf.sharedMesh.bounds, rootInv * mf.transform.localToWorldMatrix);
                    if (isFloor) floor.Include(b);
                    else if (isCeiling) ceiling.Include(b);
                    else {
                        strips.Include(b);
                        stripAbsZSum += Mathf.Abs(b.center.z);
                        stripCount++;
                    }
                }
                if (!floor.Any) continue;
                float floorTop = floor.Bounds.max.y;
                float ceilBottom = ceiling.Any ? ceiling.Bounds.min.y : floorTop + 2.2f;
                if (ceilBottom - floorTop < 1.2f) continue;
                var xr = floor.Bounds;
                if (ceiling.Any) xr.Encapsulate(ceiling.Bounds);
                var center = new Vector3(xr.center.x, 0.5f * (floorTop + ceilBottom), floor.Bounds.center.z);
                var half = new Vector3(xr.extents.x, 0.5f * (ceilBottom - floorTop), floor.Bounds.extents.z);
                float stripCenterX = 0f;
                float stripHalfLen = Mathf.Max(0.5f, half.x - 0.5f);
                float stripLocalY = half.y + 0.08f;
                float stripHalfZ = Mathf.Min(0.83f, half.z * 0.62f);
                if (strips.Any && stripCount > 0) {
                    stripCenterX = strips.Bounds.center.x - center.x;
                    stripHalfLen = Mathf.Max(0.5f, strips.Bounds.extents.x);
                    stripLocalY = strips.Bounds.min.y - center.y;
                    stripHalfZ = Mathf.Clamp(stripAbsZSum / stripCount, 0.35f, Mathf.Max(0.35f, half.z - 0.12f));
                }
                layout.Cabins.Add(new TrainCabinBox {
                    Center = center,
                    Half = half,
                    StripCenterX = stripCenterX,
                    StripHalfLen = stripHalfLen,
                    StripLocalY = stripLocalY,
                    StripHalfZ = stripHalfZ,
                });
            }
        }

        /// <summary>Build and attach volumetric beam cones and optical lamp glares onto one consist root.</summary>
        public static TrainLampRig Attach(GameObject consistRoot, TrainLampLayout layout, bool underground) {
            if (consistRoot == null || layout == null || (!layout.HasAnyHead && !layout.HasAnyTail)) return null;
            var mats = EnsureMaterials(underground);
            if (mats == null) return null;

            var rig = new TrainLampRig {
                Layout = layout,
                Underground = underground,
            };
            if (layout.TryHeadBeamOrigin(out var headOrig, out var headDir)) {
                rig.HasHeadBeam = true;
                rig.HeadLocalOrigin = headOrig;
                rig.HeadLocalDir = headDir;
            }
            if (layout.TryTailBeamOrigin(out var tailOrig, out var tailDir)) {
                rig.HasTailBeam = true;
                rig.TailLocalOrigin = tailOrig;
                rig.TailLocalDir = tailDir;
            }

            var root = new GameObject("TrainLampRig");
            root.transform.SetParent(consistRoot.transform, false);
            rig.Root = root;

            int beams = 0;
            int flares = 0;

            void AddHeadLower(TrainLampLayout.Cluster cluster, string sideName) {
                if (!cluster.Present) return;
                float dirX = layout.HeadDirX;
                var anchor = new Vector3(cluster.OuterX + dirX * 0.02f, cluster.Center.y, cluster.Center.z);
                float toeIn = cluster.Center.z >= 0f ? -0.012f : 0.012f;
                // Pitch volumetric cones gently (-1.1 deg / -0.7 deg) so the beams glide cleanly
                // above the sleepers without hard Z-intersection lines while world beam lighting
                // angles steeper onto the rails and track bed.
                var coreDir = new Vector3(dirX, -0.020f, toeIn).normalized;
                var outerDir = new Vector3(dirX, -0.012f, toeIn * 0.5f).normalized;

                AddPart(root.transform, "HeadBeamCore " + sideName, HeadCoreConeMesh(), mats.HeadCoreBeam,
                    anchor, Quaternion.LookRotation(coreDir, Vector3.up), Vector3.one);
                AddPart(root.transform, "HeadBeamOuter " + sideName, HeadOuterConeMesh(), mats.HeadOuterBeam,
                    anchor, Quaternion.LookRotation(outerDir, Vector3.up), Vector3.one);
                beams += 2;

                float fw = Mathf.Clamp(cluster.SpanZ * 3.8f, 1.05f, 1.56f);
                float fh = Mathf.Clamp(cluster.SpanY * 4.6f, 0.78f, 1.12f);
                AddPart(root.transform, "HeadFlare " + sideName, FlareQuadMesh(), mats.HeadMainFlare,
                    anchor, Quaternion.LookRotation(new Vector3(dirX, 0f, 0f), Vector3.up), new Vector3(fw, fh, 1f));
                flares++;
            }

            void AddHeadUpper(TrainLampLayout.Cluster cluster, string sideName) {
                if (!cluster.Present) return;
                float dirX = layout.HeadDirX;
                var anchor = new Vector3(cluster.OuterX + dirX * 0.015f, cluster.Center.y, cluster.Center.z);
                AddPart(root.transform, "HeadMarkerFlare " + sideName, FlareQuadMesh(), mats.HeadMarkerFlare,
                    anchor, Quaternion.LookRotation(new Vector3(dirX, 0f, 0f), Vector3.up), new Vector3(0.58f, 0.42f, 1f));
                flares++;
            }

            void AddTailLower(TrainLampLayout.Cluster cluster, string sideName) {
                if (!cluster.Present) return;
                float dirX = layout.TailDirX;
                var anchor = new Vector3(cluster.OuterX + dirX * 0.02f, cluster.Center.y, cluster.Center.z);
                var tailDir = new Vector3(dirX, -0.015f, 0f).normalized;
                AddPart(root.transform, "TailBeam " + sideName, TailConeMesh(), mats.TailBeam,
                    anchor, Quaternion.LookRotation(tailDir, Vector3.up), Vector3.one);
                beams++;

                float fw = Mathf.Clamp(cluster.SpanZ * 2.5f, 0.54f, 0.84f);
                float fh = Mathf.Clamp(cluster.SpanY * 3.0f, 0.40f, 0.58f);
                AddPart(root.transform, "TailFlare " + sideName, FlareQuadMesh(), mats.TailMainFlare,
                    anchor, Quaternion.LookRotation(new Vector3(dirX, 0f, 0f), Vector3.up), new Vector3(fw, fh, 1f));
                flares++;
            }

            void AddTailUpper(TrainLampLayout.Cluster cluster, string sideName) {
                if (!cluster.Present) return;
                float dirX = layout.TailDirX;
                var anchor = new Vector3(cluster.OuterX + dirX * 0.015f, cluster.Center.y, cluster.Center.z);
                AddPart(root.transform, "TailMarkerFlare " + sideName, FlareQuadMesh(), mats.TailMarkerFlare,
                    anchor, Quaternion.LookRotation(new Vector3(dirX, 0f, 0f), Vector3.up), new Vector3(0.50f, 0.26f, 1f));
                flares++;
            }

            AddHeadLower(layout.HeadLowerLeft, "L");
            AddHeadLower(layout.HeadLowerRight, "R");
            AddHeadUpper(layout.HeadUpperLeft, "L");
            AddHeadUpper(layout.HeadUpperRight, "R");
            AddTailLower(layout.TailLowerLeft, "L");
            AddTailLower(layout.TailLowerRight, "R");
            AddTailUpper(layout.TailUpperLeft, "L");
            AddTailUpper(layout.TailUpperRight, "R");

            rig.BeamRendererCount = beams;
            rig.FlareRendererCount = flares;
            return rig;
        }

        /// <summary>Adapt above-grade train beams smoothly between midday daylight and dusk/night.</summary>
        public static void SyncSurfaceDaylightFactor(float nightFactor) {
            nightFactor = Mathf.Clamp01(nightFactor);
            if (surfaceMaterials == null) return;
            if (Mathf.Abs(nightFactor - lastSurfaceNightFactor) < 0.01f) return;
            lastSurfaceNightFactor = nightFactor;
            ApplyPreset(surfaceMaterials, Mathf.Lerp(0.42f, 1f, nightFactor), Mathf.Lerp(0.72f, 1f, nightFactor));
        }

        static void AddPart(Transform parent, string name, Mesh mesh, Material material,
            Vector3 localPos, Quaternion localRot, Vector3 localScale) {
            if (mesh == null || material == null) return;
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localRotation = localRot;
            go.transform.localScale = localScale;
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterial = material;
            mr.shadowCastingMode = ShadowCastingMode.Off;
            mr.receiveShadows = false;
            mr.lightProbeUsage = LightProbeUsage.Off;
            mr.reflectionProbeUsage = ReflectionProbeUsage.Off;
            mr.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;
        }

        static MaterialSet EnsureMaterials(bool underground) {
            var existing = underground ? undergroundMaterials : surfaceMaterials;
            if (existing != null && existing.HeadCoreBeam != null && existing.HeadMainFlare != null) return existing;

            var beamShader = FindBeamShader();
            var flareShader = FindFlareShader();
            if (beamShader == null || flareShader == null) return null;

            string tag = underground ? "tunnel" : "surface";
            var set = new MaterialSet {
                HeadCoreBeam = NewMat(beamShader, "train-head-beam-core:" + tag),
                HeadOuterBeam = NewMat(beamShader, "train-head-beam-outer:" + tag),
                TailBeam = NewMat(beamShader, "train-tail-beam:" + tag),
                HeadMainFlare = NewMat(flareShader, "train-head-flare:" + tag),
                HeadMarkerFlare = NewMat(flareShader, "train-head-marker-flare:" + tag),
                TailMainFlare = NewMat(flareShader, "train-tail-flare:" + tag),
                TailMarkerFlare = NewMat(flareShader, "train-tail-marker-flare:" + tag),
            };
            if (underground) {
                ApplyPreset(set, beamScale: 1f, flareScale: 1f);
                undergroundMaterials = set;
            } else {
                lastSurfaceNightFactor = 0f;
                ApplyPreset(set, beamScale: 0.42f, flareScale: 0.72f);
                surfaceMaterials = set;
            }
            return set;
        }

        static Material NewMat(Shader shader, string name) => new Material(shader) {
            name = name,
            hideFlags = HideFlags.HideAndDontSave,
            enableInstancing = true,
        };

        static void ApplyPreset(MaterialSet set, float beamScale, float flareScale) {
            // Soft, airy Gaussian-feathered xenon/LED front beams: delicate visible air scatter
            // paired with blazing flares and strong analytical tunnel illumination.
            set.HeadCoreBeam.SetColor(BeamColorId, new Color(1.0f, 0.972f, 0.90f, 0.20f * beamScale));
            set.HeadCoreBeam.SetVector(BeamParamsId, new Vector4(3.2f, 2.1f, 0.45f, 0f));

            set.HeadOuterBeam.SetColor(BeamColorId, new Color(0.95f, 0.975f, 1.0f, 0.105f * beamScale));
            set.HeadOuterBeam.SetVector(BeamParamsId, new Vector4(4.0f, 2.4f, 0.35f, 0f));

            // Whisper-soft crimson mist immediately behind the rear tail markers.
            set.TailBeam.SetColor(BeamColorId, new Color(1.0f, 0.09f, 0.04f, 0.055f * beamScale));
            set.TailBeam.SetVector(BeamParamsId, new Vector4(4.0f, 2.8f, 0.30f, 0f));

            // Blazing optical flares directly on front headlight housings + upper markers.
            set.HeadMainFlare.SetColor(FlareColorId, new Color(1.0f, 0.978f, 0.92f, 1.20f * flareScale));
            set.HeadMainFlare.SetVector(FlareParamsId, new Vector4(18.0f, 14.0f, 0.36f, 0.055f));

            set.HeadMarkerFlare.SetColor(FlareColorId, new Color(1.0f, 0.985f, 0.94f, 0.86f * flareScale));
            set.HeadMarkerFlare.SetVector(FlareParamsId, new Vector4(22.0f, 14.5f, 0.28f, 0.045f));

            // Subtle, restrained crimson rear tail lamp glows + compact brow markers.
            set.TailMainFlare.SetColor(FlareColorId, new Color(1.0f, 0.11f, 0.05f, 0.58f * flareScale));
            set.TailMainFlare.SetVector(FlareParamsId, new Vector4(24.0f, 15.0f, 0.22f, 0.045f));

            set.TailMarkerFlare.SetColor(FlareColorId, new Color(1.0f, 0.10f, 0.04f, 0.50f * flareScale));
            set.TailMarkerFlare.SetVector(FlareParamsId, new Vector4(24.0f, 13.0f, 0.26f, 0.04f));
        }

        static Mesh HeadCoreConeMesh() => headCoreConeMesh ??= BuildConeMesh("train-head-beam-core", 0.12f, 0.88f, 13.5f, 32, 8);
        static Mesh HeadOuterConeMesh() => headOuterConeMesh ??= BuildConeMesh("train-head-beam-outer", 0.20f, 1.42f, 19.5f, 36, 10);
        static Mesh TailConeMesh() => tailConeMesh ??= BuildConeMesh("train-tail-beam", 0.08f, 0.52f, 3.2f, 24, 5);
        internal static Mesh FlareQuadMesh() => flareQuadMesh ??= BuildQuadMesh("train-lamp-flare-quad");

        internal static Mesh BuildConeMesh(string name, float r0, float r1, float length, int segments, int rings) {
            int cols = segments + 1;
            int rows = rings + 1;
            var verts = new Vector3[cols * rows];
            var norms = new Vector3[cols * rows];
            var uvs = new Vector2[cols * rows];
            var tris = new int[segments * rings * 6];
            float slope = -(r1 - r0);
            float invNormLen = 1f / Mathf.Sqrt(length * length + slope * slope);

            for (int row = 0; row < rows; row++) {
                float t = row / (float)rings;
                // Concentrate rings closer to the lens where brightness and curvature vary fastest.
                float axial = t * t * 0.55f + t * 0.45f;
                float z = axial * length;
                float r = Mathf.Lerp(r0, r1, axial);
                for (int col = 0; col < cols; col++) {
                    float u = col / (float)segments;
                    float ang = u * Mathf.PI * 2f;
                    float cs = Mathf.Cos(ang);
                    float sn = Mathf.Sin(ang);
                    int idx = row * cols + col;
                    verts[idx] = new Vector3(r * cs, r * sn, z);
                    norms[idx] = new Vector3(length * cs * invNormLen, length * sn * invNormLen, slope * invNormLen);
                    uvs[idx] = new Vector2(u, axial);
                }
            }
            int ti = 0;
            for (int row = 0; row < rings; row++) {
                for (int col = 0; col < segments; col++) {
                    int a = row * cols + col;
                    int b = a + 1;
                    int c = a + cols;
                    int d = c + 1;
                    // Outward-facing clockwise winding in Unity's left-handed frame so Cull Back
                    // renders only the near shell with positive N.V matching `norms[idx]`.
                    tris[ti++] = a; tris[ti++] = b; tris[ti++] = c;
                    tris[ti++] = b; tris[ti++] = d; tris[ti++] = c;
                }
            }
            var mesh = new Mesh { name = name, hideFlags = HideFlags.HideAndDontSave };
            mesh.vertices = verts;
            mesh.normals = norms;
            mesh.uv = uvs;
            mesh.triangles = tris;
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh BuildQuadMesh(string name) {
            var mesh = new Mesh { name = name, hideFlags = HideFlags.HideAndDontSave };
            mesh.vertices = new[] {
                new Vector3(-0.5f, -0.5f, 0f),
                new Vector3(-0.5f,  0.5f, 0f),
                new Vector3( 0.5f,  0.5f, 0f),
                new Vector3( 0.5f, -0.5f, 0f),
            };
            mesh.uv = new[] {
                new Vector2(0f, 0f),
                new Vector2(0f, 1f),
                new Vector2(1f, 1f),
                new Vector2(1f, 0f),
            };
            mesh.normals = new[] { Vector3.forward, Vector3.forward, Vector3.forward, Vector3.forward };
            mesh.triangles = new[] { 0, 1, 2, 0, 2, 3 };
            mesh.RecalculateBounds();
            return mesh;
        }

        static Bounds TransformBounds(Bounds local, Matrix4x4 matrix) {
            var bounds = new Bounds(matrix.MultiplyPoint3x4(local.center), Vector3.zero);
            for (int corner = 0; corner < 8; corner++) {
                var p = local.center + Vector3.Scale(local.extents, new Vector3(
                    (corner & 1) == 0 ? -1f : 1f,
                    (corner & 2) == 0 ? -1f : 1f,
                    (corner & 4) == 0 ? -1f : 1f));
                bounds.Encapsulate(matrix.MultiplyPoint3x4(p));
            }
            return bounds;
        }
    }

    /// <summary>
    /// Publishes active visible train cab beam spotlights into global shader arrays consumed by
    /// <c>StationTrainBeamLight.hlsl</c> / <c>StationFinish.shader</c>, zero-allocation per frame.
    /// </summary>
    public static class TrainBeamLights {
        public const int MaxBeams = 8;
        static readonly int CountId = Shader.PropertyToID("_StationTrainBeamCount");
        static readonly int PosId = Shader.PropertyToID("_StationTrainBeamPos");
        static readonly int DirId = Shader.PropertyToID("_StationTrainBeamDir");
        static readonly int ColorId = Shader.PropertyToID("_StationTrainBeamColor");
        static readonly int BandId = Shader.PropertyToID("_StationTrainBeamBand");

        static readonly float HeadCosOuter = Mathf.Cos(33f * Mathf.Deg2Rad);
        static readonly float HeadCosInner = Mathf.Cos(13f * Mathf.Deg2Rad);
        static readonly float TailCosOuter = Mathf.Cos(42f * Mathf.Deg2Rad);
        static readonly float TailCosInner = Mathf.Cos(18f * Mathf.Deg2Rad);

        struct Candidate {
            public float Priority;
            public Vector4 PosRange;
            public Vector4 DirOuter;
            public Vector4 ColorInner;
            public Vector4 Band;
        }

        static readonly List<Candidate> Candidates = new List<Candidate>(16);
        static readonly Vector4[] PosBuf = new Vector4[MaxBeams];
        static readonly Vector4[] DirBuf = new Vector4[MaxBeams];
        static readonly Vector4[] ColorBuf = new Vector4[MaxBeams];
        static readonly Vector4[] BandBuf = new Vector4[MaxBeams];

        static object currentOwner;
        static int publishedCount;

        public static int LastBeamCount => publishedCount;

        public static void Sync(object owner, IReadOnlyList<TrainConsistView> consists, Camera camera, bool visible) {
            if (!visible || consists == null || consists.Count == 0) {
                Clear();
                return;
            }

            float sunIntensity = RenderSettings.sun != null ? RenderSettings.sun.intensity : (1.5f / Mathf.PI);
            float nightFactor = Mathf.Clamp01(1f - sunIntensity / (1.5f / Mathf.PI));
            TrainLampRig.SyncSurfaceDaylightFactor(nightFactor);
            TrainCabinLights.Sync(consists, camera, nightFactor);

            bool hasCam = camera != null;
            Vector3 camPos = hasCam ? camera.transform.position : Vector3.zero;
            Candidates.Clear();

            for (int i = 0; i < consists.Count; i++) {
                var view = consists[i];
                if (view == null || view.Root == null || !view.Root.activeInHierarchy || view.LampRig == null) continue;
                var target = view.Target;
                if (target != null && (target.Parked || target.LastMode != StationDrawMode.Base)) continue;

                var rig = view.LampRig;
                var xform = view.Root.transform;
                float minY = view.LevelMin;
                float maxY = view.LevelMax + StationLevelGrid.LadderStep;
                float surfaceScale = rig.Underground ? 1f : Mathf.Lerp(0.38f, 1f, nightFactor);

                if (rig.HasHeadBeam) {
                    var posWS = xform.TransformPoint(rig.HeadLocalOrigin);
                    var dirWS = xform.TransformDirection(rig.HeadLocalDir).normalized;
                    float dist = hasCam ? Vector3.SqrMagnitude(posWS - camPos) : 0f;
                    float power = 3.25f * surfaceScale;
                    Candidates.Add(new Candidate {
                        Priority = dist * 0.45f,
                        PosRange = new Vector4(posWS.x, posWS.y, posWS.z, 34f),
                        DirOuter = new Vector4(dirWS.x, dirWS.y, dirWS.z, HeadCosOuter),
                        ColorInner = new Vector4(1.0f * power, 0.945f * power, 0.84f * power, HeadCosInner),
                        Band = new Vector4(minY, maxY, 3.65f, 1.45f),
                    });
                }

                if (rig.HasTailBeam) {
                    var posWS = xform.TransformPoint(rig.TailLocalOrigin);
                    var dirWS = xform.TransformDirection(rig.TailLocalDir).normalized;
                    float dist = hasCam ? Vector3.SqrMagnitude(posWS - camPos) : 0f;
                    float power = 0.56f * surfaceScale;
                    Candidates.Add(new Candidate {
                        Priority = dist + 250f,
                        PosRange = new Vector4(posWS.x, posWS.y, posWS.z, 6.2f),
                        DirOuter = new Vector4(dirWS.x, dirWS.y, dirWS.z, TailCosOuter),
                        ColorInner = new Vector4(1.0f * power, 0.08f * power, 0.03f * power, TailCosInner),
                        Band = new Vector4(minY, maxY, 2.8f, 0.75f),
                    });
                }
            }

            if (Candidates.Count == 0) {
                ClearBeams();
                return;
            }

            if (Candidates.Count > MaxBeams) {
                Candidates.Sort((a, b) => a.Priority.CompareTo(b.Priority));
            }
            int count = Mathf.Min(MaxBeams, Candidates.Count);
            for (int i = 0; i < count; i++) {
                var c = Candidates[i];
                PosBuf[i] = c.PosRange;
                DirBuf[i] = c.DirOuter;
                ColorBuf[i] = c.ColorInner;
                BandBuf[i] = c.Band;
            }
            for (int i = count; i < MaxBeams; i++) {
                PosBuf[i] = Vector4.zero;
                DirBuf[i] = Vector4.zero;
                ColorBuf[i] = Vector4.zero;
                BandBuf[i] = Vector4.zero;
            }
            currentOwner = owner;
            publishedCount = count;
            Shader.SetGlobalVectorArray(PosId, PosBuf);
            Shader.SetGlobalVectorArray(DirId, DirBuf);
            Shader.SetGlobalVectorArray(ColorId, ColorBuf);
            Shader.SetGlobalVectorArray(BandId, BandBuf);
            Shader.SetGlobalFloat(CountId, count);
        }

        public static void ClearIfOwner(object owner) {
            if (owner != null && ReferenceEquals(currentOwner, owner)) Clear();
        }

        public static void Clear() {
            TrainCabinLights.Clear();
            ClearBeams();
        }

        static void ClearBeams() {
            currentOwner = null;
            if (publishedCount == 0) {
                Shader.SetGlobalFloat(CountId, 0f);
                return;
            }
            publishedCount = 0;
            Shader.SetGlobalFloat(CountId, 0f);
        }
    }

    /// <summary>
    /// Publishes each train car's interior ring-light volume into global shader arrays consumed by
    /// <c>StationTrainCabinLighting</c> (<c>StationTrainBeamLight.hlsl</c>): the cabin's own surfaces are
    /// lit by the ceiling lights and the light spills out through the side windows onto the platform,
    /// rails and tunnel walls.
    /// </summary>
    public static class TrainCabinLights {
        public const int MaxCabins = 16;
        static readonly int CountId = Shader.PropertyToID("_StationTrainCabinCount");
        static readonly int PosId = Shader.PropertyToID("_StationTrainCabinPos");
        static readonly int AxisId = Shader.PropertyToID("_StationTrainCabinAxis");
        static readonly int SideId = Shader.PropertyToID("_StationTrainCabinSide");
        static readonly int ColorId = Shader.PropertyToID("_StationTrainCabinColor");
        static readonly int StripId = Shader.PropertyToID("_StationTrainCabinStrip");

        struct Candidate {
            public float Priority;
            public Vector4 Pos, Axis, Side, Color, Strip;
        }

        static readonly List<Candidate> Candidates = new List<Candidate>(32);
        static readonly Vector4[] PosBuf = new Vector4[MaxCabins];
        static readonly Vector4[] AxisBuf = new Vector4[MaxCabins];
        static readonly Vector4[] SideBuf = new Vector4[MaxCabins];
        static readonly Vector4[] ColorBuf = new Vector4[MaxCabins];
        static readonly Vector4[] StripBuf = new Vector4[MaxCabins];
        static int publishedCount;

        public static int LastCabinCount => publishedCount;

        public static void Sync(IReadOnlyList<TrainConsistView> consists, Camera camera, float nightFactor) {
            Candidates.Clear();
            bool hasCam = camera != null;
            Vector3 camPos = hasCam ? camera.transform.position : Vector3.zero;
            for (int i = 0; i < consists.Count; i++) {
                var view = consists[i];
                if (view == null || view.Root == null || !view.Root.activeInHierarchy) continue;
                var boxes = view.CabinBoxes;
                if (boxes == null || boxes.Length == 0) continue;
                var target = view.Target;
                if (target != null && (target.Parked || target.LastMode != StationDrawMode.Base)) continue;
                var xform = view.Root.transform;
                var scale = xform.lossyScale;
                var axisX = xform.TransformDirection(Vector3.right).normalized;
                var axisZ = xform.TransformDirection(Vector3.forward).normalized;
                // Interior lights are always on; the outward spill reads strongly only in tunnels and at night.
                float spill = view.CabinsUnderground ? 1f : Mathf.Lerp(0.30f, 1f, nightFactor);
                for (int b = 0; b < boxes.Length; b++) {
                    var box = boxes[b];
                    var centre = xform.TransformPoint(box.Center);
                    float dist = hasCam ? Vector3.SqrMagnitude(centre - camPos) : 0f;
                    float sx = Mathf.Abs(scale.x);
                    float sy = Mathf.Abs(scale.y);
                    float sz = Mathf.Abs(scale.z);
                    float hx = box.Half.x * sx;
                    float hy = box.Half.y * sy;
                    float hz = box.Half.z * sz;
                    float stripHalfLen = box.StripHalfLen > 0.01f ? box.StripHalfLen * sx : Mathf.Max(0.5f, hx - 0.5f);
                    float stripLocalY = box.StripHalfLen > 0.01f ? box.StripLocalY * sy : hy + 0.08f;
                    float stripHalfZ = box.StripHalfZ > 0.01f ? box.StripHalfZ * sz : Mathf.Min(0.83f * sz, hz * 0.62f);
                    Candidates.Add(new Candidate {
                        Priority = dist,
                        Pos = new Vector4(centre.x, centre.y, centre.z, hx),
                        Axis = new Vector4(axisX.x, axisX.y, axisX.z, hy),
                        Side = new Vector4(axisZ.x, axisZ.y, axisZ.z, hz),
                        Color = new Vector4(1.0f, 0.945f, 0.855f, spill),
                        Strip = new Vector4(box.StripCenterX * sx, stripHalfLen, stripLocalY, stripHalfZ),
                    });
                }
            }
            if (Candidates.Count == 0) {
                Clear();
                return;
            }
            if (Candidates.Count > MaxCabins) Candidates.Sort((a, b) => a.Priority.CompareTo(b.Priority));
            int count = Mathf.Min(MaxCabins, Candidates.Count);
            for (int i = 0; i < count; i++) {
                var c = Candidates[i];
                PosBuf[i] = c.Pos; AxisBuf[i] = c.Axis; SideBuf[i] = c.Side; ColorBuf[i] = c.Color; StripBuf[i] = c.Strip;
            }
            for (int i = count; i < MaxCabins; i++) {
                PosBuf[i] = AxisBuf[i] = SideBuf[i] = ColorBuf[i] = StripBuf[i] = Vector4.zero;
            }
            publishedCount = count;
            Shader.SetGlobalVectorArray(PosId, PosBuf);
            Shader.SetGlobalVectorArray(AxisId, AxisBuf);
            Shader.SetGlobalVectorArray(SideId, SideBuf);
            Shader.SetGlobalVectorArray(ColorId, ColorBuf);
            Shader.SetGlobalVectorArray(StripId, StripBuf);
            Shader.SetGlobalFloat(CountId, count);
        }

        public static void Clear() {
            if (publishedCount == 0) {
                Shader.SetGlobalFloat(CountId, 0f);
                return;
            }
            publishedCount = 0;
            Shader.SetGlobalFloat(CountId, 0f);
        }
    }

    /// <summary>Role-root driver that refreshes <see cref="TrainBeamLights"/> every rendered frame.</summary>
    internal sealed class TrainBeamLightDriver : MonoBehaviour {
        internal Func<IReadOnlyList<TrainConsistView>> ConsistProvider;
        internal object Owner;

        void LateUpdate() {
            if (ConsistProvider == null) return;
            bool visible = !StationExplodedView.IsStandaloneActive;
            var cam = StationViewFeature.Active != null ? StationViewFeature.Active.viewCamera : Camera.main;
            TrainBeamLights.Sync(Owner, ConsistProvider(), cam, visible);
        }

        void OnDisable() => TrainBeamLights.ClearIfOwner(Owner);
        void OnDestroy() => TrainBeamLights.ClearIfOwner(Owner);
    }
}
