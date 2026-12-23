using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Metro.App {
    /// <summary>World-owned reflective panes and recolored instances of imported glass.</summary>
    internal sealed class StationGlassScene : IDisposable {
        readonly Dictionary<(Material Source, bool IsTrain), Material> imported = new Dictionary<(Material, bool), Material>();
        readonly HashSet<Renderer> panes = new HashSet<Renderer>();
        readonly HashSet<Renderer> mirrors = new HashSet<Renderer>();
        readonly List<Renderer> renderers = new List<Renderer>();
        readonly Plane[] reflectionFrustum = new Plane[6];
        readonly Plane[] mirrorReflectionFrustum = new Plane[6];
        Vector3 reflectionEye;
        Vector3 mirrorReflectionEye;
        int reflectionFrame = -2;
        int mirrorReflectionFrame = -2;

        public IEnumerable<Renderer> Panes => panes;
        public IEnumerable<Renderer> Mirrors => mirrors;

        public void Register(StationViewRecord record, StationIndex index) {
            if (!record.View || string.IsNullOrEmpty(record.ModuleId)) return;
            bool isTrain = record.Role == "trains";
            if (!isTrain && (index == null || !index.TryGetModule(record.ModuleId, out var module) || !HasGlazing(module.Type))) return;
            record.View.GetComponentsInChildren(true, renderers);
            foreach (var renderer in renderers) {
                if (panes.Contains(renderer) || mirrors.Contains(renderer)) continue;
                var materials = renderer.sharedMaterials;
                bool changed = false;
                bool foundPane = false;
                bool foundMirror = false;
                for (int i = 0; i < materials.Length; i++) {
                    var material = materials[i];
                    if (StationGlazing.IsMirror(material)) { foundMirror = true; continue; }
                    if (StationGlazing.IsPane(material)) { foundPane = true; continue; }
                    if (!IsImportedGlass(material)) continue;
                    materials[i] = ImportedPane(material, isTrain);
                    changed = true;
                    foundPane = true;
                }
                if (changed) renderer.sharedMaterials = materials;
                if (foundMirror) mirrors.Add(renderer);
                else if (foundPane) panes.Add(renderer);
            }
            renderers.Clear();
        }

        public void Prune() {
            panes.RemoveWhere(renderer => !renderer);
            mirrors.RemoveWhere(renderer => !renderer);
        }

        public void SetReflectionFrustum(Camera camera) {
            GeometryUtility.CalculateFrustumPlanes(camera, reflectionFrustum);
            reflectionEye = camera.transform.position;
            reflectionFrame = Time.frameCount;
        }

        public void ClearReflectionFrustum() => reflectionFrame = -2;

        public void SetMirrorReflectionFrustum(Camera camera) {
            GeometryUtility.CalculateFrustumPlanes(camera, mirrorReflectionFrustum);
            mirrorReflectionEye = camera.transform.position;
            mirrorReflectionFrame = Time.frameCount;
        }

        public void ClearMirrorReflectionFrustum() => mirrorReflectionFrame = -2;

        public bool KeepsNearbyPassenger(Vector3 position) {
            // The previous render's expanded frustum is enough to pose actors ahead of
            // time without running a second crowd update from the render callback.
            int frame = Time.frameCount;
            if (frame - reflectionFrame <= 1 && (position - reflectionEye).sqrMagnitude <= 25f * 25f) {
                var bounds = new Bounds(position + Vector3.up, new Vector3(1.5f, 2.5f, 1.5f));
                if (StationInstancedSurfaceDrawer.IntersectsFrustum(reflectionFrustum, in bounds, 1.2f)) return true;
            }
            if (frame - mirrorReflectionFrame <= 1 && (position - mirrorReflectionEye).sqrMagnitude <= 25f * 25f) {
                var bounds = new Bounds(position + Vector3.up, new Vector3(1.5f, 2.5f, 1.5f));
                if (StationInstancedSurfaceDrawer.IntersectsFrustum(mirrorReflectionFrustum, in bounds, 1.2f)) return true;
            }
            return false;
        }

        static bool HasGlazing(string type) => type switch {
            "platform-edge" or "psd-end" or "psd" or "glass" or "mirror" or "door" or "lift" or "escalator" or
            "stair" or "walkway" or "gate" or "fence" or "booth" or "exit" or "busstop" or "roof" or
            "track" or "checkout" or "shelf" or "vending" or "cctv" or "extinguisher" => true,
            _ => false,
        };

        static bool IsImportedGlass(Material material) {
            if (!material || material.renderQueue < StationGlass.TransparentQueue) return false;
            string name = material.name;
            return name.EndsWith("glass", StringComparison.OrdinalIgnoreCase) ||
                name.StartsWith("liftGlass", StringComparison.OrdinalIgnoreCase) ||
                name.StartsWith("gate-wing-glass", StringComparison.OrdinalIgnoreCase);
        }

        Material ImportedPane(Material source, bool isTrain) {
            var key = (source, isTrain);
            if (imported.TryGetValue(key, out var pane)) return pane;
            var tint = source.HasProperty("baseColorFactor") ? source.GetColor("baseColorFactor") : source.color;
            bool screen = !isTrain && source.name.StartsWith("psd", StringComparison.OrdinalIgnoreCase);
            Color? intentionalTint = !isTrain && source.name.StartsWith("gate-wing-glass", StringComparison.OrdinalIgnoreCase) ? tint : null;
            pane = isTrain
                ? StationGlazing.TrainPane(source.shader, source.name, tint.a)
                : StationGlazing.Pane(source.shader, source.name, screen ? StationGlazing.ScreenOpacity : tint.a, screen, intentionalTint);
            if (source.HasProperty("baseColorTexture") && pane.HasProperty("_BaseMap")) {
                var map = source.GetTexture("baseColorTexture");
                if (map) pane.SetTexture("_BaseMap", map);
            }
            if (pane.HasProperty("_Cull")) pane.SetFloat("_Cull", 0f);
            imported.Add(key, pane);
            return pane;
        }

        public void Dispose() {
            panes.Clear();
            mirrors.Clear();
            foreach (var pane in imported.Values) StationWorldView.DestroyUnityObject(pane);
            imported.Clear();
        }
    }

    /// <summary>One current-frame planar view for glass and one dedicated planar view for mirrors, with a local cubemap fallback.</summary>
    internal sealed class StationGlassReflections : IDisposable {
        const float PlaneTolerance = .17f;
        const float MirrorPlaneTolerance = .06f;
        const int ProbeSize = 32;
        static readonly Vector3 ProbeExtents = new Vector3(17f, 10f, 17f);
        static readonly int ActiveId = Shader.PropertyToID("_StationGlassPlaneActive");
        static readonly int MirrorActiveId = Shader.PropertyToID("_StationMirrorPlaneActive");
        static readonly int CaptureId = Shader.PropertyToID("_StationGlassCapture");
        static readonly int MapId = Shader.PropertyToID("_StationGlassReflection");
        static readonly int MirrorMapId = Shader.PropertyToID("_StationMirrorReflection");
        static readonly int MatrixId = Shader.PropertyToID("_StationGlassVP");
        static readonly int MirrorMatrixId = Shader.PropertyToID("_StationMirrorVP");
        static readonly int PlaneId = Shader.PropertyToID("_StationGlassPlane");
        static readonly int MirrorPlaneId = Shader.PropertyToID("_StationMirrorPlane");
        static readonly int ProbeId = Shader.PropertyToID("_StationGlassProbe");
        static readonly int ProbeCenterId = Shader.PropertyToID("_StationGlassProbeCenter");
        static readonly int ProbeExtentsId = Shader.PropertyToID("_StationGlassProbeExtents");
        static readonly ProfilerMarker PlanarMarker = new ProfilerMarker("Metro.Glass.Planar");
        static readonly ProfilerMarker MirrorPlanarMarker = new ProfilerMarker("Metro.Mirror.Planar");
        static readonly ProfilerMarker ProbeMarker = new ProfilerMarker("Metro.Glass.ProbeFace");
        // Cubemap face order (+X, -X, +Y, -Y, +Z, -Z). The GPU projection handles RT Y orientation.
        static readonly Vector3[] ProbeDirections = {
            Vector3.right, Vector3.left, Vector3.up, Vector3.down, Vector3.forward, Vector3.back,
        };
        static readonly Vector3[] ProbeUp = {
            Vector3.up, Vector3.up, Vector3.back, Vector3.forward, Vector3.up, Vector3.up,
        };

        struct Candidate {
            public Vector4 Plane;
            public Vector3 Point;
            public Rect Viewport;
            public float Weight;
            public float NearestDistance;
        }

        readonly Plane[] frustum = new Plane[6];
        readonly List<Candidate> candidates = new List<Candidate>();
        readonly List<Candidate> mirrorCandidates = new List<Candidate>();
        readonly List<PassengerCrowdActor> unhiddenActors = new List<PassengerCrowdActor>(64);
        readonly List<SkinnedMeshRenderer> unhiddenStaff = new List<SkinnedMeshRenderer>(32);
        Camera reflectionCamera;
        RenderTexture planar;
        RenderTexture mirrorPlanar;
        StationGlassScene scene;
        Vector4 previousPlane;
        Vector4 previousMirrorPlane;
        bool hasPlane;
        bool hasMirrorPlane;

        RenderTexture probe, stagingProbe, faceTarget;
        Vector3 probeCenter, stagingCenter, observedCenter;
        int probeLevel, probeFace;
        long probeRevision = -1;
        float probeDaylight = -1f;
        float probeReadyAfter;
        bool probeValid;

        public void Render(ScriptableRenderContext context, StationGlassScene glazing, Camera source, int level, long revision) {
            if (glazing == null || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) { Hide(); return; }
            if (!ReferenceEquals(glazing, scene)) {
                SwitchScene(glazing, level);
            }

            Shader.SetGlobalFloat(ActiveId, 0f);
            Shader.SetGlobalFloat(MirrorActiveId, 0f);
            float captureDistance = 48f;
            bool hasGlassCandidate = SelectPlane(glazing, source, captureDistance, out var glassCandidate);
            if (hasGlassCandidate) {
                using (PlanarMarker.Auto()) CapturePlane(context, source, glassCandidate, captureDistance);
                previousPlane = glassCandidate.Plane;
                hasPlane = true;
            } else {
                hasPlane = false;
                glazing.ClearReflectionFrustum();
            }

            bool hasMirrorCandidate = SelectMirrorPlane(glazing, source, captureDistance, out var mirrorCandidate);
            if (hasMirrorCandidate) {
                using (MirrorPlanarMarker.Auto()) CaptureMirrorPlane(context, source, mirrorCandidate, captureDistance);
                previousMirrorPlane = mirrorCandidate.Plane;
                hasMirrorPlane = true;
            } else {
                hasMirrorPlane = false;
                glazing.ClearMirrorReflectionFrustum();
            }

            if (Application.isPlaying) {
                if (hasGlassCandidate) UpdateProbe(context, source, glassCandidate, level, revision);
                else if (hasMirrorCandidate) UpdateProbe(context, source, mirrorCandidate, level, revision);
                else if (probeRevision < 0) probeValid = false;
            }
            Shader.SetGlobalVector(ProbeCenterId, new Vector4(probeCenter.x, probeCenter.y, probeCenter.z,
                probeValid && probeLevel == level ? 1f : 0f));
        }

        void SwitchScene(StationGlassScene next, int level) {
            scene?.ClearReflectionFrustum();
            scene?.ClearMirrorReflectionFrustum();
            scene = next;
            hasPlane = hasMirrorPlane = false;
            probeRevision = -1;
            if (!probeValid || probe == null || probeLevel != level) {
                probeValid = false;
                Shader.SetGlobalVector(ProbeCenterId, Vector4.zero);
            }
        }

        bool SelectPlane(StationGlassScene glazing, Camera camera, float distanceLimit, out Candidate selected) {
            candidates.Clear();
            glazing.Prune();
            GeometryUtility.CalculateFrustumPlanes(camera, frustum);
            Vector3 eye = camera.transform.position;
            foreach (var pane in glazing.Panes) {
                if (!pane.enabled || pane.forceRenderingOff || !pane.gameObject.activeInHierarchy ||
                    string.Equals(pane.name, "glass-inner", StringComparison.Ordinal) ||
                    (camera.cullingMask & (1 << pane.gameObject.layer)) == 0) continue;
                var bounds = pane.bounds;
                float distance = (bounds.ClosestPoint(eye) - eye).sqrMagnitude;
                if (distance > distanceLimit * distanceLimit || !GeometryUtility.TestPlanesAABB(frustum, bounds)) continue;
                var local = pane.localBounds;
                var transform = pane.transform;
                var size = local.size;
                if (Mathf.Min(size.x, Mathf.Min(size.y, size.z)) < .19f) {
                    int axis = size.y < size.x && size.y < size.z ? 1 : size.x < size.z ? 0 : 2;
                    AddFace(camera, local, transform, local.center, axis, distance);
                } else {
                    // Lift shafts and paired balustrades may share a renderer.
                    AddFace(camera, local, transform, local.center + Vector3.right * local.extents.x, 0, distance);
                    AddFace(camera, local, transform, local.center - Vector3.right * local.extents.x, 0, distance);
                    AddFace(camera, local, transform, local.center + Vector3.forward * local.extents.z, 2, distance);
                    AddFace(camera, local, transform, local.center - Vector3.forward * local.extents.z, 2, distance);
                }
            }

            selected = default;
            float bestWeight = 0f;
            foreach (var candidate in candidates) {
                float weight = candidate.Weight;
                if (hasPlane && Matches(previousPlane, candidate.Plane)) weight *= 1.18f;
                if (weight <= bestWeight) continue;
                bestWeight = weight;
                selected = candidate;
            }
            return bestWeight > 0f;
        }

        void AddFace(Camera camera, Bounds local, Transform transform, Vector3 localCenter, int axis, float distance) {
            var right = Vector3.zero;
            var up = Vector3.zero;
            right[(axis + 1) % 3] = local.extents[(axis + 1) % 3];
            up[(axis + 2) % 3] = local.extents[(axis + 2) % 3];
            var u = transform.TransformVector(right);
            var v = transform.TransformVector(up);
            var normal = Vector3.Cross(u, v).normalized;
            var point = transform.TransformPoint(localCenter);
            float side = Vector3.Dot(normal, camera.transform.position - point);
            if (Mathf.Abs(side) < .06f) return;
            if (side < 0f) normal = -normal;
            if (!TryViewport(camera, point, u, v, out var viewport)) return;

            float weight = viewport.width * viewport.height / (1f + .012f * distance);
            var plane = new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point));
            for (int i = 0; i < candidates.Count; i++) {
                var candidate = candidates[i];
                if (!Matches(candidate.Plane, plane)) continue;
                candidate.Viewport = Rect.MinMaxRect(
                    Mathf.Min(candidate.Viewport.xMin, viewport.xMin), Mathf.Min(candidate.Viewport.yMin, viewport.yMin),
                    Mathf.Max(candidate.Viewport.xMax, viewport.xMax), Mathf.Max(candidate.Viewport.yMax, viewport.yMax));
                candidate.Weight += weight;
                if (distance < candidate.NearestDistance) {
                    candidate.Point = point;
                    candidate.NearestDistance = distance;
                }
                candidates[i] = candidate;
                return;
            }
            candidates.Add(new Candidate { Plane = plane, Point = point, Viewport = viewport, Weight = weight, NearestDistance = distance });
        }

        static bool Matches(Vector4 a, Vector4 b) => Vector3.Dot(a, b) > .995f && Mathf.Abs(a.w - b.w) < PlaneTolerance;

        static bool MatchesMirror(Vector4 a, Vector4 b) => Vector3.Dot(a, b) > .998f && Mathf.Abs(a.w - b.w) < MirrorPlaneTolerance;

        bool SelectMirrorPlane(StationGlassScene glazing, Camera camera, float distanceLimit, out Candidate selected) {
            mirrorCandidates.Clear();
            selected = default;
            glazing.Prune();
            GeometryUtility.CalculateFrustumPlanes(camera, frustum);
            Vector3 eye = camera.transform.position;
            float maxDistSq = distanceLimit * distanceLimit;
            foreach (var mirror in glazing.Mirrors) {
                if (!mirror.enabled || mirror.forceRenderingOff || !mirror.gameObject.activeInHierarchy ||
                    (camera.cullingMask & (1 << mirror.gameObject.layer)) == 0) continue;
                var bounds = mirror.bounds;
                float distance = (bounds.ClosestPoint(eye) - eye).sqrMagnitude;
                if (distance > maxDistSq || !GeometryUtility.TestPlanesAABB(frustum, bounds)) continue;

                var local = mirror.localBounds;
                var transform = mirror.transform;
                var normal = transform.forward;
                if (normal.sqrMagnitude < 1e-6f) continue;
                normal.Normalize();
                var point = transform.TransformPoint(local.center);
                // Strictly front-facing: mirrors behind an opaque wall must never steal the planar pass.
                float side = Vector3.Dot(normal, eye - point);
                if (side < .04f) continue;

                var u = transform.TransformVector(new Vector3(local.extents.x, 0f, 0f));
                var v = transform.TransformVector(new Vector3(0f, local.extents.y, 0f));
                if (!TryViewport(camera, point, u, v, out var viewport)) continue;

                float weight = viewport.width * viewport.height / (1f + .012f * distance);
                var plane = new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point));
                bool merged = false;
                for (int i = 0; i < mirrorCandidates.Count; i++) {
                    var existing = mirrorCandidates[i];
                    if (!MatchesMirror(existing.Plane, plane)) continue;
                    existing.Viewport = Rect.MinMaxRect(
                        Mathf.Min(existing.Viewport.xMin, viewport.xMin), Mathf.Min(existing.Viewport.yMin, viewport.yMin),
                        Mathf.Max(existing.Viewport.xMax, viewport.xMax), Mathf.Max(existing.Viewport.yMax, viewport.yMax));
                    existing.Weight += weight;
                    if (distance < existing.NearestDistance) {
                        existing.Point = point;
                        existing.NearestDistance = distance;
                    }
                    mirrorCandidates[i] = existing;
                    merged = true;
                    break;
                }
                if (!merged) {
                    mirrorCandidates.Add(new Candidate { Plane = plane, Point = point, Viewport = viewport, Weight = weight, NearestDistance = distance });
                }
            }

            float bestWeight = 0f;
            for (int i = 0; i < mirrorCandidates.Count; i++) {
                var candidate = mirrorCandidates[i];
                float weight = candidate.Weight;
                if (hasMirrorPlane && MatchesMirror(previousMirrorPlane, candidate.Plane)) weight *= 1.18f;
                if (weight <= bestWeight) continue;
                bestWeight = weight;
                selected = candidate;
            }
            return bestWeight > 0f;
        }

        internal static bool TryViewport(Camera camera, Vector3 center, Vector3 u, Vector3 v, out Rect viewport) {
            var view = camera.worldToCameraMatrix;
            var projection = camera.projectionMatrix;
            var min = Vector2.positiveInfinity;
            var max = Vector2.negativeInfinity;
            var near = -camera.nearClipPlane;
            var start = view.MultiplyPoint3x4(center - u - v);
            for (int i = 0; i < 4; i++) {
                var point = i switch { 0 => center + u - v, 1 => center + u + v, 2 => center - u + v, _ => center - u - v };
                var end = view.MultiplyPoint3x4(point);
                if (start.z <= near) Include(start);
                if ((start.z <= near) != (end.z <= near))
                    Include(Vector3.LerpUnclamped(start, end, (near - start.z) / (end.z - start.z)));
                start = end;
            }
            viewport = Rect.MinMaxRect(Mathf.Clamp01(min.x), Mathf.Clamp01(min.y), Mathf.Clamp01(max.x), Mathf.Clamp01(max.y));
            return viewport.width * viewport.height >= .0005f && viewport.width > 0f && viewport.height > 0f;

            void Include(Vector3 p) {
                var clip = projection * new Vector4(p.x, p.y, p.z, 1f);
                var uv = new Vector2(clip.x, clip.y) / clip.w * .5f + Vector2.one * .5f;
                min = Vector2.Min(min, uv);
                max = Vector2.Max(max, uv);
            }
        }

        void CapturePlane(ScriptableRenderContext context, Camera source, Candidate candidate, float distanceLimit) {
            var rect = candidate.Viewport;
            // Pad for bilinear filtering and round to a small set of RT dimensions.
            rect = Rect.MinMaxRect(Mathf.Clamp01(rect.xMin - .025f), Mathf.Clamp01(rect.yMin - .025f),
                Mathf.Clamp01(rect.xMax + .025f), Mathf.Clamp01(rect.yMax + .025f));
            int pixelBudget = PlanarPixelBudget(source.pixelWidth, false);
            int width = TargetSize(pixelBudget * rect.width, planar ? planar.width : 0);
            int height = TargetSize(pixelBudget * rect.height / Mathf.Max(.5f, source.aspect), planar ? planar.height : 0);
            if (!planar || planar.width != width || planar.height != height) {
                if (reflectionCamera) reflectionCamera.targetTexture = null;
                StationWorldView.DestroyUnityObject(planar);
                planar = CreateTarget("Station glass planar", width, height);
            }

            float far = Mathf.Min(source.farClipPlane, Mathf.Max(source.nearClipPlane + 1f, distanceLimit));
            ConfigureCamera(source, planar, source.orthographic, far);
            Vector3 normal = candidate.Plane;
            var mirror = MirrorMatrix(normal, candidate.Plane.w);
            reflectionCamera.transform.SetPositionAndRotation(mirror.MultiplyPoint(source.transform.position),
                Quaternion.LookRotation(mirror.MultiplyVector(source.transform.forward), mirror.MultiplyVector(source.transform.up)));
            var view = source.worldToCameraMatrix * mirror;
            reflectionCamera.worldToCameraMatrix = view;
            reflectionCamera.projectionMatrix = CropProjection(source, rect, far);
            var clipPoint = view.MultiplyPoint(normal * (.025f - candidate.Plane.w));
            var clipNormal = view.MultiplyVector(normal).normalized;
            reflectionCamera.projectionMatrix = reflectionCamera.CalculateObliqueMatrix(new Vector4(
                clipNormal.x, clipNormal.y, clipNormal.z, -Vector3.Dot(clipPoint, clipNormal)));
            reflectionCamera.cullingMatrix = reflectionCamera.projectionMatrix * view;
            scene.SetReflectionFrustum(reflectionCamera);
            Draw(context, mirror: true);

            Shader.SetGlobalTexture(MapId, planar);
            Shader.SetGlobalMatrix(MatrixId, GL.GetGPUProjectionMatrix(reflectionCamera.projectionMatrix, true) * view);
            Shader.SetGlobalVector(PlaneId, candidate.Plane);
            Shader.SetGlobalFloat(ActiveId, 1f);
        }

        internal static int PlanarPixelBudget(int viewportWidth, bool web) {
            // Spend more texels as the main viewport grows. The cropped pane bounds
            // scale this budget down again for glass that covers little of the screen.
            return web
                ? Mathf.Clamp(Mathf.RoundToInt(viewportWidth * .42f), 224, 640)
                : Mathf.Clamp(Mathf.RoundToInt(viewportWidth * .60f), 384, 1152);
        }

        internal static int MirrorPlanarPixelBudget(int viewportWidth, bool web) {
            return web
                ? Mathf.Clamp(Mathf.RoundToInt(viewportWidth * .55f), 256, 768)
                : Mathf.Clamp(Mathf.RoundToInt(viewportWidth * .78f), 512, 1280);
        }

        void CaptureMirrorPlane(ScriptableRenderContext context, Camera source, Candidate candidate, float distanceLimit) {
            var rect = candidate.Viewport;
            rect = Rect.MinMaxRect(Mathf.Clamp01(rect.xMin - .025f), Mathf.Clamp01(rect.yMin - .025f),
                Mathf.Clamp01(rect.xMax + .025f), Mathf.Clamp01(rect.yMax + .025f));
            int pixelBudget = MirrorPlanarPixelBudget(source.pixelWidth, false);
            int width = TargetSize(pixelBudget * rect.width, mirrorPlanar ? mirrorPlanar.width : 0);
            int height = TargetSize(pixelBudget * rect.height / Mathf.Max(.5f, source.aspect), mirrorPlanar ? mirrorPlanar.height : 0);
            if (!mirrorPlanar || mirrorPlanar.width != width || mirrorPlanar.height != height) {
                if (reflectionCamera) reflectionCamera.targetTexture = null;
                StationWorldView.DestroyUnityObject(mirrorPlanar);
                mirrorPlanar = CreateTarget("Station mirror planar", width, height);
            }

            float far = Mathf.Min(source.farClipPlane, Mathf.Max(source.nearClipPlane + 1f, distanceLimit));
            ConfigureCamera(source, mirrorPlanar, source.orthographic, far);
            Vector3 normal = candidate.Plane;
            var mirror = MirrorMatrix(normal, candidate.Plane.w);
            reflectionCamera.transform.SetPositionAndRotation(mirror.MultiplyPoint(source.transform.position),
                Quaternion.LookRotation(mirror.MultiplyVector(source.transform.forward), mirror.MultiplyVector(source.transform.up)));
            var view = source.worldToCameraMatrix * mirror;
            reflectionCamera.worldToCameraMatrix = view;
            reflectionCamera.projectionMatrix = CropProjection(source, rect, far);
            // Tight 5 mm oblique clip offset keeps sinks and chrome faucets right in front of the mirror intact.
            var clipPoint = view.MultiplyPoint(normal * (.005f - candidate.Plane.w));
            var clipNormal = view.MultiplyVector(normal).normalized;
            reflectionCamera.projectionMatrix = reflectionCamera.CalculateObliqueMatrix(new Vector4(
                clipNormal.x, clipNormal.y, clipNormal.z, -Vector3.Dot(clipPoint, clipNormal)));
            reflectionCamera.cullingMatrix = reflectionCamera.projectionMatrix * view;
            scene.SetMirrorReflectionFrustum(reflectionCamera);
            DrawMirror(context, candidate.Plane, far);

            Shader.SetGlobalTexture(MirrorMapId, mirrorPlanar);
            Shader.SetGlobalMatrix(MirrorMatrixId, GL.GetGPUProjectionMatrix(reflectionCamera.projectionMatrix, true) * view);
            Shader.SetGlobalVector(MirrorPlaneId, candidate.Plane);
            Shader.SetGlobalFloat(MirrorActiveId, 1f);
        }

        void DrawMirror(ScriptableRenderContext context, Vector4 mirrorPlane, float maxDistance) {
            bool previousCulling = GL.invertCulling;
            unhiddenActors.Clear();
            unhiddenStaff.Clear();
            try {
                Shader.SetGlobalFloat(CaptureId, 2f);
                Shader.SetGlobalVector(MirrorPlaneId, mirrorPlane);
                SubmitDynamicGeometryForMirror(maxDistance);
                GL.invertCulling = !previousCulling;
#pragma warning disable CS0618
                UniversalRenderPipeline.RenderSingleCamera(context, reflectionCamera);
#pragma warning restore CS0618
            } finally {
                if (unhiddenActors.Count > 0) {
                    PassengerCrowdView.RestoreAfterCapture(unhiddenActors);
                    unhiddenActors.Clear();
                }
                if (unhiddenStaff.Count > 0) {
                    StationStaffView.RestoreAfterCapture(unhiddenStaff);
                    unhiddenStaff.Clear();
                }
                GL.invertCulling = previousCulling;
                Shader.SetGlobalFloat(CaptureId, 0f);
            }
        }

        void SubmitDynamicGeometryForMirror(float maxDistance) {
            var instancedDrawers = StationInstancedSurfaceDrawer.ActiveDrawers;
            for (int i = 0; i < instancedDrawers.Count; i++) {
                var drawer = instancedDrawers[i];
                if (drawer != null && drawer.isActiveAndEnabled && drawer.PauseDuringExplodedView) {
                    drawer.SubmitNow(reflectionCamera, restrictToCamera: true, skipGlobalSubmittedThisFrame: true);
                }
            }
            var escalatorDrawers = EscalatorStepInstancedDrawer.ActiveDrawers;
            for (int i = 0; i < escalatorDrawers.Count; i++) {
                var esc = escalatorDrawers[i];
                if (esc != null && esc.isActiveAndEnabled) {
                    esc.SubmitNow(reflectionCamera, restrictToCamera: true, skipGlobalSubmittedThisFrame: true);
                }
            }
            var crowdViews = PassengerCrowdView.ActiveViews;
            for (int i = 0; i < crowdViews.Count; i++) {
                var crowd = crowdViews[i];
                if (crowd != null && crowd.isActiveAndEnabled) {
                    crowd.PrepareForCaptureCamera(reflectionCamera, maxDistance, unhiddenActors);
                }
            }
            var staffViews = StationStaffView.ActiveViews;
            for (int i = 0; i < staffViews.Count; i++) {
                var staff = staffViews[i];
                if (staff != null && staff.isActiveAndEnabled) {
                    staff.PrepareForCaptureCamera(reflectionCamera, maxDistance, unhiddenStaff);
                }
            }
        }

        static int TargetSize(float pixels, int previous) {
            if (pixels <= previous && pixels >= previous * .70f) return previous;
            return Mathf.Max(32, Mathf.CeilToInt(pixels / 32f) * 32);
        }

        internal static Matrix4x4 CropProjection(Camera camera, Rect viewport, float far) {
            var projection = camera.projectionMatrix;
            float near = camera.nearClipPlane;
            projection.m22 = (camera.orthographic ? -2f : -(far + near)) / (far - near);
            projection.m23 = -(camera.orthographic ? far + near : 2f * far * near) / (far - near);
            var crop = Matrix4x4.identity;
            crop.m00 = 1f / viewport.width;
            crop.m11 = 1f / viewport.height;
            crop.m03 = (1f - 2f * viewport.center.x) / viewport.width;
            crop.m13 = (1f - 2f * viewport.center.y) / viewport.height;
            return crop * projection;
        }

        void ConfigureCamera(Camera source, RenderTexture target, bool orthographic, float far) {
            if (!reflectionCamera) {
                var go = new GameObject("Station glass reflection camera") { hideFlags = HideFlags.HideAndDontSave };
                reflectionCamera = go.AddComponent<Camera>();
                var data = go.AddComponent<UniversalAdditionalCameraData>();
                data.requiresColorOption = CameraOverrideOption.Off;
                data.requiresDepthOption = CameraOverrideOption.Off;
                data.renderShadows = false;
                data.renderPostProcessing = false;
                data.allowXRRendering = false;
            }

            reflectionCamera.CopyFrom(source);
            reflectionCamera.enabled = false;
            reflectionCamera.cameraType = CameraType.Reflection;
            reflectionCamera.allowMSAA = false;
            reflectionCamera.allowHDR = false;
            reflectionCamera.useOcclusionCulling = false;
            reflectionCamera.targetTexture = target;
            reflectionCamera.cullingMask = source.cullingMask & ~(1 << 5); // Exclude the UI layer.
            reflectionCamera.rect = new Rect(0, 0, 1, 1);
            reflectionCamera.orthographic = orthographic;
            reflectionCamera.farClipPlane = far;
            reflectionCamera.aspect = source.aspect;
        }

        void Draw(ScriptableRenderContext context, bool mirror) {
            bool previousCulling = GL.invertCulling;
            try {
                Shader.SetGlobalFloat(CaptureId, 1f);
                if (mirror) GL.invertCulling = !previousCulling;
                // Use the current render context. Submitting a separate pipeline render request
                // from beginCameraRendering would enter the render loop recursively.
#pragma warning disable CS0618
                UniversalRenderPipeline.RenderSingleCamera(context, reflectionCamera);
#pragma warning restore CS0618
            } finally {
                GL.invertCulling = previousCulling;
                Shader.SetGlobalFloat(CaptureId, 0f);
            }
        }

        internal static bool ShouldInvalidateProbe(int probeLevel, int level, float probeDaylight, float daylight) =>
            probeLevel != level || (probeDaylight >= 0f && Mathf.Abs(daylight - probeDaylight) > 0.25f);

        void UpdateProbe(ScriptableRenderContext context, Camera source, Candidate candidate, int level, long revision) {
            if ((SystemInfo.copyTextureSupport & CopyTextureSupport.DifferentTypes) == 0) return;
            Vector3 normal = candidate.Plane;
            float eyeDistance = Vector3.Dot(source.transform.position, normal) + candidate.Plane.w;
            var position = source.transform.position + normal * (Mathf.Clamp(eyeDistance, 1.5f, 4f) - eyeDistance);
            position.y = candidate.Point.y;
            float now = Time.unscaledTime;
            float daylight = RenderSettings.sun != null
                ? Mathf.Clamp01(RenderSettings.sun.intensity / StationRenderRig.KeyIntensity)
                : 1f;
            bool syncCapture = StationGameHost.PauseAutoTick;
            bool daylightShifted = probeDaylight < 0f || Mathf.Abs(daylight - probeDaylight) > 0.08f;
            if (probeRevision != revision || probeLevel != level || daylightShifted || (position - observedCenter).sqrMagnitude > 64f) {
                // Keep the existing same-level cubemap bound while stagingProbe rebakes so stainless
                // steel and glass never flash dark during single-component edits or pane shifts.
                if (ShouldInvalidateProbe(probeLevel, level, probeDaylight, daylight)) {
                    probeValid = false;
                }
                probeRevision = revision;
                probeLevel = level;
                probeDaylight = daylight;
                observedCenter = position;
                probeFace = 0;
                probeReadyAfter = (syncCapture || daylightShifted) ? now : now + .3f;
            }
            if (now < probeReadyAfter || probeFace == 6) return;

            using (ProbeMarker.Auto()) {
                int facesThisFrame = syncCapture ? 6 - probeFace : 1;
                for (int step = 0; step < facesThisFrame; step++) {
                    if (probeFace == 0) {
                        stagingCenter = observedCenter;
                        if (!faceTarget) faceTarget = CreateTarget("Station glass probe face", ProbeSize, ProbeSize);
                        if (!stagingProbe) stagingProbe = CreateTarget("Station glass local probe", ProbeSize, ProbeSize, cube: true);
                    }
                    ConfigureCamera(source, faceTarget, false, 22f);
                    reflectionCamera.nearClipPlane = .1f;
                    reflectionCamera.aspect = 1f;
                    reflectionCamera.fieldOfView = 90f;
                    reflectionCamera.transform.SetPositionAndRotation(stagingCenter, Quaternion.LookRotation(ProbeDirections[probeFace], ProbeUp[probeFace]));
                    reflectionCamera.ResetWorldToCameraMatrix();
                    reflectionCamera.ResetProjectionMatrix();
                    reflectionCamera.ResetCullingMatrix();
                    Draw(context, mirror: false);
                    Graphics.CopyTexture(faceTarget, 0, 0, stagingProbe, probeFace, 0);
                    if (++probeFace < 6) continue;
                    stagingProbe.GenerateMips();
                    (probe, stagingProbe) = (stagingProbe, probe);
                    probeCenter = stagingCenter;
                    probeValid = true;
                    Shader.SetGlobalTexture(ProbeId, probe);
                    Shader.SetGlobalVector(ProbeExtentsId, ProbeExtents);
                }
            }
        }

        static RenderTexture CreateTarget(string name, int width, int height, bool cube = false) {
            var target = new RenderTexture(width, height, cube ? 0 : 24, RenderTextureFormat.ARGB32) {
                name = name, wrapMode = TextureWrapMode.Clamp,
                filterMode = cube ? FilterMode.Trilinear : FilterMode.Bilinear,
                dimension = cube ? TextureDimension.Cube : TextureDimension.Tex2D,
                useMipMap = cube, autoGenerateMips = false,
            };
            target.Create();
            return target;
        }

        internal static Matrix4x4 MirrorMatrix(Vector3 normal, float distance) {
            var mirror = Matrix4x4.identity;
            for (int row = 0; row < 3; row++) {
                for (int column = 0; column < 3; column++) mirror[row, column] -= 2f * normal[row] * normal[column];
                mirror[row, 3] = -2f * distance * normal[row];
            }
            return mirror;
        }

        public void Hide() {
            Shader.SetGlobalFloat(ActiveId, 0f);
            Shader.SetGlobalFloat(MirrorActiveId, 0f);
            Shader.SetGlobalVector(ProbeCenterId, Vector4.zero);
            scene?.ClearReflectionFrustum();
            scene?.ClearMirrorReflectionFrustum();
            scene = null;
            hasPlane = hasMirrorPlane = probeValid = false;
            probeRevision = -1;
        }

        public void Dispose() {
            Hide();
            if (reflectionCamera) StationWorldView.DestroyView(reflectionCamera.gameObject);
            StationWorldView.DestroyUnityObject(planar);
            StationWorldView.DestroyUnityObject(mirrorPlanar);
            StationWorldView.DestroyUnityObject(probe);
            StationWorldView.DestroyUnityObject(stagingProbe);
            StationWorldView.DestroyUnityObject(faceTarget);
        }
    }
}
