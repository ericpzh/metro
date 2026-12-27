using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Unity 6 runtime owner for First-Person Walk Mode and Google Maps Pegman drop-in.
    ///
    /// Shares the exact behavioral physics contract with Web (<see cref="StationWalkWorld"/>
    /// / <see cref="StationWalkSession"/>): 3D walkable-floor cyan highlight + green/red drop
    /// target ring during Pegman drop, smooth 0.35 s swoop into first-person walk mode,
    /// stairs/escalators/walkways/interactive multi-floor elevator riding with live cabin & door
    /// overrides, and full Bridge v2 command/state synchronization with <c>UnityWalkView.tsx</c>.
    /// </summary>
    public sealed class StationWalkMode : MonoBehaviour {
        public const string PhaseOff = "off";
        public const string PhaseDropping = "dropping";
        public const string PhaseWalking = "walking";

        static StationWalkMode activeInstance;
        public static StationWalkMode Active => activeInstance;
        public static bool ActiveIsWalking => activeInstance != null && activeInstance.IsWalking;
        public static bool ActiveIsDropping => activeInstance != null && activeInstance.IsDropping;
        public static bool ActiveIsExitSwooping => activeInstance != null && activeInstance.exitSwoopActive;
        public static bool ActiveIsCursorLocked => activeInstance != null && activeInstance.IsWalking && activeInstance.CursorLocked;

        StationGameHost host;
        StationViewRig viewRig;

        string phase = PhaseOff;
        int cachedRevision = -1;
        int cachedHighlightLevel = int.MinValue;
        bool cachedHighlightAllFloors;
        StationWalkWorld walkWorld;
        StationWalkSession walkSession;
        readonly List<StationWalkTrain> liveTrainsScratch = new List<StationWalkTrain>();
        StationWalkDropTarget lastDropTarget;
        bool hasDropTarget;
        double lastDropYaw;

        double inputForward;
        double inputRight;
        bool inputSprint;
        bool cursorLocked;

        // Google Maps Street View 2-stage parabolic dive-in (0.85 s) & reverse exit pull-out (0.52 s)
        bool swoopActive;
        Vector3 swoopFromPos;
        Vector3 swoopCtrlPos;
        Vector3 swoopFromTarget;
        Vector3 swoopGroundSpot;
        float swoopFromFov = 45f;
        float swoopT;
        const float SwoopDuration = 0.85f;

        bool exitSwoopActive;
        Vector3 exitFromPos;
        Vector3 exitCtrlPos;
        Vector3 exitToPos;
        Vector3 exitFromTarget;
        Vector3 exitToTarget;
        float exitFromFov = 75f;
        float exitToFov = 45f;
        float exitSwoopT;
        float exitSwoopDuration = 0.52f;
        Vector3 lastWalkCamPosDoc;
        Vector3 lastWalkCamLookDoc;
        float lastWalkFov = 75f;
        string lastPublishedHudKey = "";

        // Saved editor visibility & camera clip plane restored on exit
        bool savedEditorState;
        bool savedHideUi;
        bool savedAutoCeiling;
        bool savedCutaway;
        bool savedHideWalls;
        bool savedHideGround;
        bool savedHideRoof;
        bool savedZones;
        bool savedDensity;
        bool savedSectionSurface;
        float savedNearClip = 0.5f;
        float savedFov = 45f;

        // 3D Pegman drop-in visuals (rotating dashed halo + smooth glide + expanding ripple)
        GameObject dropRingRoot;
        MeshRenderer dropRingOuter;
        MeshRenderer dropRingInner;
        MeshRenderer dropRingCenter;
        MeshRenderer dropRingRipple;
        Material dropRingMat;
        Material dropDiscMat;
        Material dropRippleMat;
        Vector3 dropRingTargetPos;
        Vector3 dropRingCurPos;
        bool dropRingHasPos;
        bool dropRingValid = true;
        float dropRingAnimT;
        GameObject dropHighlightRoot;
        MeshFilter dropHighlightFilter;
        MeshRenderer dropHighlightRenderer;
        Material dropHighlightMat;
        Mesh dropHighlightMesh;

        static float SmoothStep01(float edge0, float edge1, float x) {
            float u = Mathf.Clamp01((x - edge0) / Mathf.Max(1e-6f, edge1 - edge0));
            return u * u * (3f - 2f * u);
        }

        public void CancelExitSwoop() {
            if (!exitSwoopActive) return;
            exitSwoopActive = false;
            if (viewRig?.Commands != null) {
                if (viewRig.Commands.ViewCamera != null && savedNearClip > 0f) {
                    viewRig.Commands.ViewCamera.nearClipPlane = savedNearClip;
                }
                viewRig.Commands.ApplyCamera();
            }
        }

        public string Phase => phase;
        public bool IsDropping => string.Equals(phase, PhaseDropping, StringComparison.Ordinal);
        public bool IsWalking => string.Equals(phase, PhaseWalking, StringComparison.Ordinal);
        public bool CursorLocked => cursorLocked;
        public StationWalkSession Session => walkSession;
        public StationWalkDropTarget LastDropTarget => lastDropTarget;
        public bool HasDropTarget => hasDropTarget;

        public static bool TryGetLiftOverride(string moduleId, out double cabinZ, out float doorFraction, out int sideMask, out int dirSign) {
            var inst = activeInstance;
            if (inst != null && inst.IsWalking && inst.walkSession != null &&
                inst.walkSession.TryGetLiftOverride(out var ov) &&
                string.Equals(ov.ModuleId, moduleId, StringComparison.Ordinal)) {
                cabinZ = ov.CabinZ;
                doorFraction = ov.DoorFraction;
                sideMask = ov.SideMask;
                dirSign = ov.DirectionSign;
                return true;
            }
            cabinZ = 0.0;
            doorFraction = 0f;
            sideMask = 1;
            dirSign = 0;
            return false;
        }

        public static bool TryGetDoorOverride(string moduleId, out float openFraction) {
            var inst = activeInstance;
            if (inst != null && inst.IsWalking && inst.walkSession != null &&
                inst.walkSession.TryGetDoorOverride(moduleId, out openFraction)) {
                return true;
            }
            openFraction = 0f;
            return false;
        }

        public void Bind(StationGameHost stationHost, StationViewRig rig) {
            host = stationHost;
            viewRig = rig;
            activeInstance = this;
        }

        void OnDestroy() {
            if (ReferenceEquals(activeInstance, this)) activeInstance = null;
            DestroyVisuals();
        }

        void EnsureWorld() {
            if (host == null || host.Document == null || host.Index == null) {
                walkWorld = null;
                cachedRevision = -1;
                return;
            }
            if (walkWorld != null && cachedRevision == host.CurrentRevision) return;
            walkWorld = StationWalkWorld.Build(host.Document, host.Index);
            cachedRevision = host.CurrentRevision;
            cachedHighlightLevel = int.MinValue;
        }

        public void BeginDrop() {
            if (IsWalking) {
                Exit(relocate: true);
                return;
            }
            EnsureWorld();
            phase = PhaseDropping;
            hasDropTarget = false;
            cursorLocked = false;
            RefreshDropHighlight();
            HideDropRing();
        }

        public void CancelDrop() {
            if (!IsDropping) return;
            phase = PhaseOff;
            hasDropTarget = false;
            HideDropRing();
            HideDropHighlight();
        }

        public StationWalkDropTarget HoverDrop(double viewportX, double viewportY, double viewportWidth, double viewportHeight) {
            if (!IsDropping) {
                hasDropTarget = false;
                return default;
            }
            EnsureWorld();
            RefreshDropHighlight();
            if (walkWorld == null || host?.Coordinator?.World == null || viewRig?.Commands?.ViewCamera == null) {
                hasDropTarget = false;
                HideDropRing();
                return default;
            }
            if (viewportWidth <= 0 || viewportHeight <= 0 ||
                viewportX < 0 || viewportX > viewportWidth || viewportY < 0 || viewportY > viewportHeight) {
                hasDropTarget = false;
                HideDropRing();
                return default;
            }
            var cam = viewRig.Commands.ViewCamera;
            float nx = (float)(viewportX / viewportWidth);
            float ny = (float)(1.0 - viewportY / viewportHeight);
            var ray = cam.ViewportPointToRay(new Vector3(nx, ny, 0f));
            int activeLevel = viewRig.Commands.Camera.ActiveLevel;
            bool allFloors = viewRig.Visibility != null && viewRig.Visibility.State.HideUi;
            StationWalkDropTarget target;
            if (allFloors) {
                // Camera Mode shows every floor solidly: raycast any visible floor in 3D.
                var pickCtx = StationPickContext.FromCamera(cam, ray, viewRig.Visibility, null, evaluateWorkPlane: true);
                var hit = StationScenePicker.PickRay(host.Coordinator.World, ray, activeLevel, pickCtx);
                if (hit == null || hit.TargetKind == StationSceneTargetKind.None) {
                    hasDropTarget = false;
                    HideDropRing();
                    return default;
                }
                var pt = hit.Point;
                target = walkWorld.ValidateDrop(pt.X, pt.Y, pt.Z);
            } else {
                // Normal level-sliced view: intersect the active highlighted floor surface plane (doc Z = activeLevel + 1)
                // directly so ghosted upper storeys / viaducts above activeLevel never hijack the drop.
                float planeY = activeLevel + 1f;
                if (Mathf.Abs(ray.direction.y) < 1e-6f) {
                    hasDropTarget = false;
                    HideDropRing();
                    return default;
                }
                float planeDist = (planeY - ray.origin.y) / ray.direction.y;
                if (planeDist < 0f) {
                    hasDropTarget = false;
                    HideDropRing();
                    return default;
                }
                var docHit = StationCoordinates.WorldToDocument(ray.origin + ray.direction * planeDist);
                target = walkWorld.ValidateDrop(docHit.x, docHit.y, docHit.z);
            }
            lastDropTarget = target;
            hasDropTarget = true;

            // Default facing yaw matches editor camera's horizontal look direction
            var camFwd = cam.transform.forward;
            double docFwdX = camFwd.x;
            double docFwdY = camFwd.z;
            lastDropYaw = (docFwdX * docFwdX + docFwdY * docFwdY) > 1e-6 ? Math.Atan2(docFwdY, docFwdX) : 0.0;

            ShowDropRing(target.X, target.Y, target.FootZ, target.Valid);
            return target;
        }

        public bool CommitDrop(double viewportX, double viewportY, double viewportWidth, double viewportHeight, out StationWalkDropTarget target) {
            target = HoverDrop(viewportX, viewportY, viewportWidth, viewportHeight);
            if (!hasDropTarget || !target.Valid) return false;
            return Enter(target.X, target.Y, target.FootZ, lastDropYaw);
        }

        public bool Enter(double x, double y, double footZ, double yaw) {
            EnsureWorld();
            if (walkWorld == null || viewRig?.Commands == null) return false;

            HideDropRing();
            HideDropHighlight();
            hasDropTarget = false;

            // Save editor view flags and camera pose once
            var vis = viewRig.Visibility.State;
            if (!savedEditorState) {
                savedEditorState = true;
                savedHideUi = vis.HideUi;
                savedAutoCeiling = vis.AutoCeiling;
                savedCutaway = vis.Cutaway;
                savedHideWalls = vis.HideWalls;
                savedHideGround = vis.HideGround;
                savedHideRoof = vis.HideRoof;
                savedZones = vis.Zones;
                savedDensity = vis.Density;
                savedSectionSurface = viewRig.Commands.SectionSurfaceVisible;
                if (viewRig.Commands.ViewCamera != null) {
                    savedNearClip = viewRig.Commands.ViewCamera.nearClipPlane;
                    savedFov = viewRig.Commands.ViewCamera.orthographic ? 48f : viewRig.Commands.ViewCamera.fieldOfView;
                }
            }

            exitSwoopActive = false;

            // Capture 2-stage Google Maps parabolic dive from current editor camera
            var camState = viewRig.Commands.Camera.State;
            var destEye = new Vector3((float)x, (float)y, (float)(footZ + StationWalkWorld.EyeHeight));
            var fromPos = camState.Position;
            var delta = fromPos - destEye;
            if (delta.magnitude > 34f) {
                fromPos = destEye + delta.normalized * 34f;
            }
            swoopFromPos = fromPos;
            swoopCtrlPos = new Vector3(
                Mathf.Lerp(destEye.x, fromPos.x, 0.34f),
                Mathf.Lerp(destEye.y, fromPos.y, 0.34f),
                Mathf.Max(destEye.z + 7.5f, Mathf.Lerp(destEye.z + 5.5f, fromPos.z, 0.58f)));
            swoopFromTarget = camState.Target;
            swoopGroundSpot = new Vector3((float)x, (float)y, (float)(footZ + 0.15));
            swoopFromFov = viewRig.Commands.ViewCamera != null && !viewRig.Commands.ViewCamera.orthographic
                ? viewRig.Commands.ViewCamera.fieldOfView
                : 48f;
            swoopT = 0f;
            swoopActive = true;
            lastWalkCamPosDoc = fromPos;
            lastWalkCamLookDoc = swoopFromTarget;
            lastWalkFov = swoopFromFov;

            // Full crisp station presentation (no grid, no cutaway, no overlays, all storeys visible)
            vis.SetHideUi(true);
            vis.AutoCeiling = false;
            vis.Cutaway = false;
            vis.HideWalls = false;
            vis.HideGround = false;
            vis.HideRoof = false;
            vis.Zones = false;
            vis.Density = false;
            vis.FollowPassenger = -1;
            viewRig.Visibility.SectionClipping = false;
            viewRig.Commands.SectionSurfaceVisible = false;
            viewRig.Visibility.SectionSurfaceVisible = false;
            viewRig.Visibility.Apply();
            viewRig.Commands.Camera.ClearHeld();

            walkSession = new StationWalkSession(walkWorld, x, y, footZ, yaw, 0.0);
            inputForward = 0.0;
            inputRight = 0.0;
            inputSprint = false;
            phase = PhaseWalking;
            cursorLocked = true;
            return true;
        }

        public void Exit(bool relocate = false, bool instant = false) {
            if (IsDropping) {
                CancelDrop();
                return;
            }
            if (!IsWalking && !savedEditorState) {
                if (instant) CancelExitSwoop();
                return;
            }

            bool wasWalking = IsWalking;
            phase = PhaseOff;
            cursorLocked = false;
            inputForward = 0.0;
            inputRight = 0.0;
            inputSprint = false;
            walkSession = null;
            swoopActive = false;

            if (viewRig?.Commands != null) {
                if (savedEditorState) {
                    var vis = viewRig.Visibility.State;
                    vis.SetHideUi(savedHideUi);
                    vis.AutoCeiling = savedAutoCeiling;
                    vis.Cutaway = savedCutaway;
                    vis.HideWalls = savedHideWalls;
                    vis.HideGround = savedHideGround;
                    vis.HideRoof = savedHideRoof;
                    vis.Zones = savedZones;
                    vis.Density = savedDensity;
                    viewRig.Visibility.SectionClipping = savedCutaway;
                    viewRig.Commands.SectionSurfaceVisible = savedSectionSurface;
                    viewRig.Visibility.SectionSurfaceVisible = savedSectionSurface;
                    viewRig.Visibility.Apply();
                    savedEditorState = false;
                }
                if (!instant && wasWalking && viewRig.Commands.ViewCamera != null) {
                    var camState = viewRig.Commands.Camera.State;
                    exitFromPos = lastWalkCamPosDoc;
                    exitFromTarget = lastWalkCamLookDoc;
                    exitToPos = camState.Position;
                    exitToTarget = camState.Target;
                    var delta = exitToPos - exitFromPos;
                    var clampedTo = delta.magnitude > 42f ? exitFromPos + delta.normalized * 42f : exitToPos;
                    exitCtrlPos = new Vector3(
                        Mathf.Lerp(exitFromPos.x, clampedTo.x, 0.45f),
                        Mathf.Lerp(exitFromPos.y, clampedTo.y, 0.45f),
                        Mathf.Max(exitFromPos.z + 5.5f, Mathf.Lerp(exitFromPos.z, clampedTo.z, 0.55f) + 3.5f));
                    exitFromFov = lastWalkFov;
                    exitToFov = savedFov > 1f ? savedFov : 45f;
                    exitSwoopT = 0f;
                    exitSwoopDuration = relocate ? 0.34f : 0.52f;
                    exitSwoopActive = true;
                } else {
                    exitSwoopActive = false;
                    if (viewRig.Commands.ViewCamera != null && savedNearClip > 0f) {
                        viewRig.Commands.ViewCamera.nearClipPlane = savedNearClip;
                    }
                    viewRig.Commands.ApplyCamera();
                }
            }

            if (relocate) {
                BeginDrop();
            }
        }

        public void SetInput(double forward, double right, bool sprint) {
            inputForward = Math.Max(-1.0, Math.Min(1.0, forward));
            inputRight = Math.Max(-1.0, Math.Min(1.0, right));
            inputSprint = sprint;
        }

        public void LookBy(double dx, double dy, double sensitivity = 0.0026) {
            if (!IsWalking || walkSession == null) return;
            walkSession.LookBy(dx, dy, sensitivity);
        }

        public bool IsLiftSelecting => IsWalking && walkSession != null && walkSession.IsLiftSelecting;

        public bool InteractElevator() {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.Interact();
        }

        public bool StepLiftSelection(int delta) {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.StepLiftSelection(delta);
        }

        public bool SetLiftSelection(int levelIndex) {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.SetLiftSelection(levelIndex);
        }

        public bool ConfirmLiftSelection() {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.ConfirmLiftSelection();
        }

        public bool CancelLiftSelection() {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.CancelLiftSelection();
        }

        public bool SelectLiftFloor(int levelIndex) {
            if (!IsWalking || walkSession == null) return false;
            return walkSession.SelectLiftFloor(levelIndex);
        }

        public bool SelectDisplayedLiftFloor(int displayIndex) {
            if (!IsWalking || walkSession == null) return false;
            var hud = walkSession.GetHudState();
            if (string.IsNullOrEmpty(hud.ActiveLiftId) || hud.ActiveLiftLevels.Count == 0) return false;
            int idx = hud.ActiveLiftLevels.Count - 1 - displayIndex;
            if (idx < 0 || idx >= hud.ActiveLiftLevels.Count) return false;
            return walkSession.SelectLiftFloor(hud.ActiveLiftLevels[idx].Index);
        }

        public void SetCursorLocked(bool locked) {
            if (!IsWalking) {
                cursorLocked = false;
                return;
            }
            cursorLocked = locked;
        }

        /// <summary>Advance first-person walk simulation, 3D drop ring, and camera transitions in <see cref="StationViewRig.Tick"/>.</summary>
        public void TickWalkCamera(float deltaSeconds) {
            float dt = Mathf.Clamp(deltaSeconds, 0f, 0.05f);
            if (IsDropping) {
                RefreshDropHighlight();
                TickDropRing(dt);
                if (exitSwoopActive) TickExitSwoop(dt);
                return;
            }
            if (exitSwoopActive) {
                TickExitSwoop(dt);
                return;
            }
            if (!IsWalking || walkSession == null || viewRig?.Commands?.ViewCamera == null) return;

            bool playing = host?.Simulation?.Playing ?? false;
            liveTrainsScratch.Clear();
            var consists = TrainConsistRenderer.Current?.Consists;
            if (consists != null) {
                for (int i = 0; i < consists.Count; i++) {
                    var c = consists[i];
                    if (c == null || !c.Visible || c.Berth == null) continue;
                    var front = c.Berth.Facing * c.Berth.DirectionSign;
                    double fLen = Math.Sqrt((double)front.x * front.x + (double)front.y * front.y);
                    double fx = fLen > 1e-6 ? front.x / fLen : 1.0;
                    double fy = fLen > 1e-6 ? front.y / fLen : 0.0;
                    float openPlus = c.Rig != null ? c.Rig.Plus : 0f;
                    float openMinus = c.Rig != null ? c.Rig.Minus : 0f;
                    liveTrainsScratch.Add(StationWalkTrain.Create(
                        c.TrainId,
                        c.DocumentPosition.x,
                        c.DocumentPosition.y,
                        c.DocumentPosition.z,
                        fx,
                        fy,
                        c.Stock,
                        c.Cars,
                        c.Scale,
                        openPlus,
                        openMinus));
                }
            }
            walkSession.Step(deltaSeconds, inputForward, inputRight, inputSprint, playing, liveTrainsScratch);

            var eyeDoc = walkSession.EyePosition;
            double yaw = walkSession.Yaw;
            double pitch = walkSession.Pitch;
            double horiz = Math.Cos(pitch);
            var lookDoc = new Vector3(
                (float)(eyeDoc.X + horiz * Math.Cos(yaw)),
                (float)(eyeDoc.Y + horiz * Math.Sin(yaw)),
                (float)(eyeDoc.Z + Math.Sin(pitch)));
            var posDoc = new Vector3((float)eyeDoc.X, (float)eyeDoc.Y, (float)eyeDoc.Z);
            float fov = 75f;

            if (swoopActive) {
                swoopT = Mathf.Min(SwoopDuration, swoopT + dt);
                float u = swoopT / SwoopDuration;
                // 2-stage Google Maps Street View parabolic dive:
                // Stage 1 sweeps overhead looking straight down onto the landing target;
                // Stage 2 dives down to eye height while rolling gaze up to the horizon and blooming FOV to 75°.
                float tPos = 1f - Mathf.Pow(1f - u, 3.2f);
                float inv = 1f - tPos;
                posDoc = inv * inv * swoopFromPos + 2f * inv * tPos * swoopCtrlPos + tPos * tPos * posDoc;
                float lockGround = SmoothStep01(0f, 0.42f, u);
                float rollHorizon = SmoothStep01(0.38f, 1.0f, u);
                var aimGround = Vector3.Lerp(swoopFromTarget, swoopGroundSpot, lockGround);
                lookDoc = Vector3.Lerp(aimGround, lookDoc, rollHorizon);
                fov = Mathf.Lerp(swoopFromFov, 75f, SmoothStep01(0.14f, 0.96f, u));
                if (swoopT >= SwoopDuration) swoopActive = false;
            }

            lastWalkCamPosDoc = posDoc;
            lastWalkCamLookDoc = lookDoc;
            lastWalkFov = fov;

            var cam = viewRig.Commands.ViewCamera;
            cam.orthographic = false;
            cam.fieldOfView = fov;
            cam.nearClipPlane = 0.05f;
            var worldPos = StationCoordinates.Point(posDoc);
            var worldLook = StationCoordinates.Point(lookDoc);
            var fwd = worldLook - worldPos;
            if (fwd.sqrMagnitude < 1e-8f) fwd = Vector3.forward;
            cam.transform.SetPositionAndRotation(worldPos, Quaternion.LookRotation(fwd.normalized, Vector3.up));

            // Keep active elevator visually synced even while station simulation is paused
            if (walkSession.TryGetLiftOverride(out var ov)) {
                var vertical = VerticalModuleRenderer.Current;
                if (vertical != null) {
                    vertical.Apply(new ModuleMotionState {
                        ModuleId = ov.ModuleId,
                        Seconds = 0,
                        Running = true,
                        DirectionSign = ov.DirectionSign,
                        CabinFraction = float.NaN,
                        DoorFraction = ov.DoorFraction,
                        PhaseMeters = double.NaN,
                        CabinHeight = ov.CabinZ,
                    });
                }
            }

            // Keep player-toggled swing doors animating smoothly even while station simulation is paused
            var doorOverrides = walkSession.DoorOverrides;
            if (doorOverrides != null && doorOverrides.Count > 0) {
                var openingViews = StationOpeningRenderers.Current?.Views;
                if (openingViews != null) {
                    foreach (var kv in doorOverrides) {
                        openingViews.Apply(kv.Key, OpeningState.Uniform(kv.Value));
                    }
                }
            }

            // Immediately push walk HUD state to React whenever gaze-gated elevator/door prompts,
            // floor labels, transport state, or elevator phases change (even while paused).
            var hud = walkSession.GetHudState();
            string hudKey = string.Concat(
                hud.FloorLabel, "|", hud.FloorZ.ToString(System.Globalization.CultureInfo.InvariantCulture), "|",
                ((int)hud.Transport).ToString(System.Globalization.CultureInfo.InvariantCulture), "|",
                hud.NearbyLiftId ?? "", "|",
                hud.NearbyDoorId ?? "", ":", hud.NearbyDoorOpen ? "1" : "0", "|",
                hud.ActiveLiftId ?? "", "|",
                ((int)hud.ActiveLiftPhase).ToString(System.Globalization.CultureInfo.InvariantCulture), "|",
                hud.ActiveLiftSelectedLevelIndex.ToString(System.Globalization.CultureInfo.InvariantCulture));
            if (!string.Equals(hudKey, lastPublishedHudKey, StringComparison.Ordinal)) {
                lastPublishedHudKey = hudKey;
                host?.PublishStateNow();
            }
        }

        void TickExitSwoop(float dt) {
            var cam = viewRig?.Commands?.ViewCamera;
            if (cam == null) {
                exitSwoopActive = false;
                return;
            }
            exitSwoopT = Mathf.Min(exitSwoopDuration, exitSwoopT + dt);
            float u = exitSwoopT / Mathf.Max(0.01f, exitSwoopDuration);
            float ease = 1f - (1f - u) * (1f - u) * (1f - u);
            float inv = 1f - ease;
            var posDoc = inv * inv * exitFromPos + 2f * inv * ease * exitCtrlPos + ease * ease * exitToPos;
            var lookDoc = Vector3.Lerp(exitFromTarget, exitToTarget, ease);
            cam.orthographic = false;
            cam.fieldOfView = Mathf.Lerp(exitFromFov, exitToFov, ease);
            cam.nearClipPlane = Mathf.Lerp(0.05f, savedNearClip > 0f ? savedNearClip : 0.5f, ease);
            var worldPos = StationCoordinates.Point(posDoc);
            var worldLook = StationCoordinates.Point(lookDoc);
            var fwd = worldLook - worldPos;
            if (fwd.sqrMagnitude < 1e-8f) fwd = Vector3.forward;
            cam.transform.SetPositionAndRotation(worldPos, Quaternion.LookRotation(fwd.normalized, Vector3.up));
            if (exitSwoopT >= exitSwoopDuration) {
                exitSwoopActive = false;
                if (savedNearClip > 0f) cam.nearClipPlane = savedNearClip;
                viewRig.Commands.ApplyCamera();
            }
        }

        public JObject BuildStatePayload() {
            var obj = new JObject {
                ["phase"] = phase,
                ["cursorLocked"] = cursorLocked,
            };
            if (IsDropping && hasDropTarget) {
                obj["dropTarget"] = new JObject {
                    ["valid"] = lastDropTarget.Valid,
                    ["x"] = Math.Round(lastDropTarget.X, 3),
                    ["y"] = Math.Round(lastDropTarget.Y, 3),
                    ["footZ"] = Math.Round(lastDropTarget.FootZ, 3),
                    ["floorZ"] = lastDropTarget.FloorZ,
                    ["floorLabel"] = lastDropTarget.FloorLabel,
                };
            }
            if (IsWalking && walkSession != null) {
                var hud = walkSession.GetHudState();
                string transport = hud.Transport switch {
                    StationWalkTransportKind.Stair => "stair",
                    StationWalkTransportKind.EscalatorUp => "escalator-up",
                    StationWalkTransportKind.EscalatorDown => "escalator-down",
                    StationWalkTransportKind.Walkway => "walkway",
                    StationWalkTransportKind.Lift => "lift",
                    StationWalkTransportKind.Train => "train",
                    _ => "none",
                };
                var hudObj = new JObject {
                    ["x"] = Math.Round(hud.X, 3),
                    ["y"] = Math.Round(hud.Y, 3),
                    ["footZ"] = Math.Round(hud.FootZ, 3),
                    ["floorZ"] = hud.FloorZ,
                    ["floorLabel"] = hud.FloorLabel,
                    ["transport"] = transport,
                };
                if (!string.IsNullOrEmpty(hud.NearbyLiftId)) {
                    var levels = new JArray();
                    for (int i = 0; i < hud.NearbyLiftLevels.Count; i++) {
                        var l = hud.NearbyLiftLevels[i];
                        levels.Add(new JObject {
                            ["index"] = l.Index,
                            ["cellZ"] = l.CellZ,
                            ["label"] = l.Label,
                            ["current"] = l.Current,
                        });
                    }
                    hudObj["nearbyLift"] = new JObject {
                        ["id"] = hud.NearbyLiftId,
                        ["canEnter"] = true,
                        ["currentLevelIndex"] = hud.NearbyLiftCurrentLevelIndex,
                        ["levels"] = levels,
                    };
                }
                if (!string.IsNullOrEmpty(hud.NearbyDoorId)) {
                    hudObj["nearbyDoor"] = new JObject {
                        ["id"] = hud.NearbyDoorId,
                        ["open"] = hud.NearbyDoorOpen,
                    };
                }
                if (!string.IsNullOrEmpty(hud.ActiveLiftId)) {
                    string lp = hud.ActiveLiftPhase switch {
                        StationWalkLiftPhase.Selecting => "selecting",
                        StationWalkLiftPhase.Calling => "calling",
                        StationWalkLiftPhase.Open => "open",
                        StationWalkLiftPhase.Closing => "closing",
                        StationWalkLiftPhase.Riding => "riding",
                        _ => "none",
                    };
                    var levels = new JArray();
                    for (int i = 0; i < hud.ActiveLiftLevels.Count; i++) {
                        var l = hud.ActiveLiftLevels[i];
                        levels.Add(new JObject {
                            ["index"] = l.Index,
                            ["cellZ"] = l.CellZ,
                            ["label"] = l.Label,
                            ["current"] = l.Current,
                            ["target"] = l.Target,
                        });
                    }
                    hudObj["activeLift"] = new JObject {
                        ["id"] = hud.ActiveLiftId,
                        ["phase"] = lp,
                        ["inside"] = hud.ActiveLiftInside,
                        ["dir"] = hud.ActiveLiftDir,
                        ["currentLevelIndex"] = hud.ActiveLiftCurrentLevelIndex,
                        ["targetLevelIndex"] = hud.ActiveLiftTargetLevelIndex,
                        ["selectedLevelIndex"] = hud.ActiveLiftSelectedLevelIndex,
                        ["levels"] = levels,
                    };
                }
                obj["hud"] = hudObj;
            }
            return obj;
        }

        // ------------------------------------------------------------------ 3D Pegman drop visuals

        static Material CreateUnlitTransparent(Color color) {
            var shader = Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Sprites/Default");
            var mat = new Material(shader);
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
            if (mat.HasProperty("_ZWrite")) mat.SetFloat("_ZWrite", 0f);
            if (mat.HasProperty("_Cull")) mat.SetFloat("_Cull", 0f);
            mat.SetInt("_SrcBlend", (int)UnityEngine.Rendering.BlendMode.SrcAlpha);
            mat.SetInt("_DstBlend", (int)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            mat.renderQueue = 3100;
            return mat;
        }

        static Mesh BuildRingMesh(float innerR, float outerR, int segs) {
            var mesh = new Mesh { name = "WalkDropRing" };
            var verts = new Vector3[segs * 2];
            var tris = new int[segs * 6];
            for (int i = 0; i < segs; i++) {
                float a = (float)(i * 2.0 * Math.PI / segs);
                float c = Mathf.Cos(a);
                float s = Mathf.Sin(a);
                verts[i * 2] = new Vector3(c * innerR, 0f, s * innerR);
                verts[i * 2 + 1] = new Vector3(c * outerR, 0f, s * outerR);
                int next = (i + 1) % segs;
                int t = i * 6;
                tris[t] = i * 2;
                tris[t + 1] = next * 2 + 1;
                tris[t + 2] = i * 2 + 1;
                tris[t + 3] = i * 2;
                tris[t + 4] = next * 2;
                tris[t + 5] = next * 2 + 1;
            }
            mesh.vertices = verts;
            mesh.triangles = tris;
            mesh.RecalculateNormals();
            return mesh;
        }

        static Mesh BuildDashedRingMesh(float innerR, float outerR, int dashes) {
            var mesh = new Mesh { name = "WalkDropDashedRing" };
            int segsPerDash = 3;
            int vertsPerDash = (segsPerDash + 1) * 2;
            var verts = new Vector3[dashes * vertsPerDash];
            var tris = new int[dashes * segsPerDash * 6];
            float span = (float)(2.0 * Math.PI / dashes);
            float arc = span * 0.58f;
            int vi = 0;
            int ti = 0;
            for (int d = 0; d < dashes; d++) {
                float a0 = d * span;
                int baseV = vi;
                for (int s = 0; s <= segsPerDash; s++) {
                    float a = a0 + arc * (s / (float)segsPerDash);
                    float c = Mathf.Cos(a);
                    float sn = Mathf.Sin(a);
                    verts[vi++] = new Vector3(c * innerR, 0f, sn * innerR);
                    verts[vi++] = new Vector3(c * outerR, 0f, sn * outerR);
                }
                for (int s = 0; s < segsPerDash; s++) {
                    int b = baseV + s * 2;
                    tris[ti++] = b;
                    tris[ti++] = b + 3;
                    tris[ti++] = b + 1;
                    tris[ti++] = b;
                    tris[ti++] = b + 2;
                    tris[ti++] = b + 3;
                }
            }
            mesh.vertices = verts;
            mesh.triangles = tris;
            mesh.RecalculateNormals();
            return mesh;
        }

        void EnsureDropRing() {
            if (dropRingRoot != null) return;
            dropRingRoot = new GameObject("WalkDropRing") { hideFlags = HideFlags.DontSave };
            dropRingMat = CreateUnlitTransparent(new Color(0.14f, 0.82f, 0.49f, 0.96f));
            dropDiscMat = CreateUnlitTransparent(new Color(0.14f, 0.82f, 0.49f, 0.28f));
            dropRippleMat = CreateUnlitTransparent(new Color(0.14f, 0.82f, 0.49f, 0.65f));

            var outerGo = new GameObject("Outer") { hideFlags = HideFlags.DontSave };
            outerGo.transform.SetParent(dropRingRoot.transform, false);
            outerGo.AddComponent<MeshFilter>().sharedMesh = BuildDashedRingMesh(0.42f, 0.55f, 16);
            dropRingOuter = outerGo.AddComponent<MeshRenderer>();
            dropRingOuter.sharedMaterial = dropRingMat;

            var innerGo = new GameObject("Inner") { hideFlags = HideFlags.DontSave };
            innerGo.transform.SetParent(dropRingRoot.transform, false);
            innerGo.AddComponent<MeshFilter>().sharedMesh = BuildRingMesh(0.001f, 0.42f, 32);
            dropRingInner = innerGo.AddComponent<MeshRenderer>();
            dropRingInner.sharedMaterial = dropDiscMat;

            var rippleGo = new GameObject("Ripple") { hideFlags = HideFlags.DontSave };
            rippleGo.transform.SetParent(dropRingRoot.transform, false);
            rippleGo.transform.localPosition = new Vector3(0f, 0.002f, 0f);
            rippleGo.AddComponent<MeshFilter>().sharedMesh = BuildRingMesh(0.48f, 0.57f, 32);
            dropRingRipple = rippleGo.AddComponent<MeshRenderer>();
            dropRingRipple.sharedMaterial = dropRippleMat;

            var centerGo = new GameObject("Center") { hideFlags = HideFlags.DontSave };
            centerGo.transform.SetParent(dropRingRoot.transform, false);
            centerGo.transform.localPosition = new Vector3(0f, 0.006f, 0f);
            centerGo.AddComponent<MeshFilter>().sharedMesh = BuildRingMesh(0.001f, 0.11f, 20);
            dropRingCenter = centerGo.AddComponent<MeshRenderer>();
            dropRingCenter.sharedMaterial = dropRingMat;

            dropRingRoot.SetActive(false);
        }

        void ShowDropRing(double x, double y, double footZ, bool valid) {
            EnsureDropRing();
            dropRingValid = valid;
            var col = valid ? new Color(0.14f, 0.82f, 0.49f, 0.96f) : new Color(1f, 0.29f, 0.26f, 0.96f);
            var discCol = new Color(col.r, col.g, col.b, 0.28f);
            dropRingMat.color = col;
            if (dropRingMat.HasProperty("_BaseColor")) dropRingMat.SetColor("_BaseColor", col);
            dropDiscMat.color = discCol;
            if (dropDiscMat.HasProperty("_BaseColor")) dropDiscMat.SetColor("_BaseColor", discCol);
            dropRingTargetPos = StationCoordinates.Point(new Vector3((float)x, (float)y, (float)(footZ + 0.04)));
            if (!dropRingHasPos || Vector3.Distance(dropRingCurPos, dropRingTargetPos) > 6f) {
                dropRingCurPos = dropRingTargetPos;
                dropRingHasPos = true;
            }
            dropRingRoot.transform.position = dropRingCurPos;
            dropRingRoot.SetActive(true);
        }

        void TickDropRing(float dt) {
            if (dropRingRoot == null || !dropRingRoot.activeSelf) return;
            dropRingAnimT += dt;
            float glide = 1f - Mathf.Exp(-dt * 22f);
            dropRingCurPos = Vector3.Lerp(dropRingCurPos, dropRingTargetPos, glide);
            dropRingRoot.transform.position = dropRingCurPos;
            if (dropRingOuter != null) {
                float rotDeg = (dropRingValid ? 78f : 26f) * dt;
                dropRingOuter.transform.Rotate(0f, rotDeg, 0f, Space.Self);
                float pulse = dropRingValid ? 1f + Mathf.Sin(dropRingAnimT * 5.2f) * 0.06f : 0.94f;
                dropRingOuter.transform.localScale = new Vector3(pulse, 1f, pulse);
            }
            if (dropRingCenter != null) {
                float cScale = 1f + Mathf.Sin(dropRingAnimT * 6.5f) * 0.16f;
                dropRingCenter.transform.localScale = new Vector3(cScale, 1f, cScale);
            }
            if (dropRingRipple != null && dropRippleMat != null) {
                if (dropRingValid) {
                    float cycle = (dropRingAnimT * 0.95f) % 1f;
                    float ease = 1f - (1f - cycle) * (1f - cycle);
                    float rScale = 0.9f + ease * 1.45f;
                    dropRingRipple.enabled = true;
                    dropRingRipple.transform.localScale = new Vector3(rScale, 1f, rScale);
                    var rCol = new Color(0.14f, 0.82f, 0.49f, (1f - cycle) * 0.65f);
                    dropRippleMat.color = rCol;
                    if (dropRippleMat.HasProperty("_BaseColor")) dropRippleMat.SetColor("_BaseColor", rCol);
                } else {
                    dropRingRipple.enabled = false;
                }
            }
        }

        void HideDropRing() {
            dropRingHasPos = false;
            if (dropRingRoot != null) dropRingRoot.SetActive(false);
        }

        void RefreshDropHighlight() {
            if (walkWorld == null || host?.Document == null || viewRig?.Commands == null) return;
            int level = viewRig.Commands.Camera.ActiveLevel;
            bool allFloors = viewRig.Visibility != null && viewRig.Visibility.State.HideUi;
            if (level == cachedHighlightLevel && allFloors == cachedHighlightAllFloors &&
                dropHighlightRoot != null && dropHighlightRoot.activeSelf) return;
            cachedHighlightLevel = level;
            cachedHighlightAllFloors = allFloors;

            var cells = walkWorld.WalkableHighlightCells(host.Document, level, allFloors);
            if (cells.Count == 0) {
                HideDropHighlight();
                return;
            }
            if (dropHighlightRoot == null) {
                dropHighlightRoot = new GameObject("WalkDropHighlight") { hideFlags = HideFlags.DontSave };
                dropHighlightFilter = dropHighlightRoot.AddComponent<MeshFilter>();
                dropHighlightRenderer = dropHighlightRoot.AddComponent<MeshRenderer>();
                dropHighlightMat = CreateUnlitTransparent(new Color(0.16f, 0.71f, 0.96f, 0.24f));
                dropHighlightRenderer.sharedMaterial = dropHighlightMat;
                dropHighlightMesh = new Mesh { name = "WalkDropHighlightMesh", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                dropHighlightFilter.sharedMesh = dropHighlightMesh;
            }
            int count = Math.Min(cells.Count, 131072);
            var verts = new Vector3[count * 4];
            var tris = new int[count * 6];
            const float h = 0.48f;
            for (int i = 0; i < count; i++) {
                var c = cells[i];
                var center = StationCoordinates.Point(new Vector3((float)c.X, (float)c.Y, (float)c.Z));
                int v = i * 4;
                verts[v] = center + new Vector3(-h, 0f, -h);
                verts[v + 1] = center + new Vector3(h, 0f, -h);
                verts[v + 2] = center + new Vector3(h, 0f, h);
                verts[v + 3] = center + new Vector3(-h, 0f, h);
                int t = i * 6;
                tris[t] = v;
                tris[t + 1] = v + 2;
                tris[t + 2] = v + 1;
                tris[t + 3] = v;
                tris[t + 4] = v + 3;
                tris[t + 5] = v + 2;
            }
            dropHighlightMesh.Clear();
            dropHighlightMesh.vertices = verts;
            dropHighlightMesh.triangles = tris;
            dropHighlightMesh.RecalculateBounds();
            dropHighlightRoot.SetActive(true);
        }

        void HideDropHighlight() {
            if (dropHighlightRoot != null) dropHighlightRoot.SetActive(false);
        }

        void DestroyVisuals() {
            if (dropRingRoot != null) { Destroy(dropRingRoot); dropRingRoot = null; }
            if (dropHighlightRoot != null) { Destroy(dropHighlightRoot); dropHighlightRoot = null; }
            if (dropRingMat != null) { Destroy(dropRingMat); dropRingMat = null; }
            if (dropDiscMat != null) { Destroy(dropDiscMat); dropDiscMat = null; }
            if (dropRippleMat != null) { Destroy(dropRippleMat); dropRippleMat = null; }
            if (dropHighlightMat != null) { Destroy(dropHighlightMat); dropHighlightMat = null; }
            if (dropHighlightMesh != null) { Destroy(dropHighlightMesh); dropHighlightMesh = null; }
        }
    }

    sealed class StationWalkStateContributor : IStationStateContributor {
        readonly StationWalkMode walk;
        public StationWalkStateContributor(StationWalkMode walk) { this.walk = walk; }
        public string Key => "walk";
        public JObject BuildPayload(StationDocument document, StationIndex index) =>
            walk != null ? walk.BuildStatePayload() : new JObject { ["phase"] = StationWalkMode.PhaseOff };
    }

    sealed class StationWalkCommandHandler : IStationCommandHandler {
        readonly StationWalkMode walk;
        readonly StationGameHost host;

        public StationWalkCommandHandler(StationWalkMode walk, StationGameHost host) {
            this.walk = walk;
            this.host = host;
        }

        public string Capability => "walk";

        public bool Handles(string type) =>
            !string.IsNullOrEmpty(type) && type.StartsWith("walk.", StringComparison.Ordinal);

        static double Num(JObject obj, string key, double fallback = 0.0) {
            var tok = obj?[key];
            if (tok == null || (tok.Type != JTokenType.Float && tok.Type != JTokenType.Integer)) return fallback;
            double v = (double)tok;
            return double.IsNaN(v) || double.IsInfinity(v) ? fallback : v;
        }

        public bool TryHandle(StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = null;
            rejectReason = null;
            if (walk == null) {
                rejectCode = "no-walk";
                rejectReason = "Walk mode is unavailable.";
                return false;
            }
            var p = command.Payload;
            switch (command.Type) {
                case "walk.dropStart":
                    walk.BeginDrop();
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.dropHover": {
                    walk.HoverDrop(Num(p, "x", -1), Num(p, "y", -1), Num(p, "viewportWidth", 1280), Num(p, "viewportHeight", 720));
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                }
                case "walk.dropCommit": {
                    bool ok = walk.CommitDrop(Num(p, "x", -1), Num(p, "y", -1), Num(p, "viewportWidth", 1280), Num(p, "viewportHeight", 720), out _);
                    payload["accepted"] = ok;
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                }
                case "walk.dropCancel":
                    walk.CancelDrop();
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.enter": {
                    bool ok = walk.Enter(Num(p, "x"), Num(p, "y"), Num(p, "footZ"), Num(p, "yaw"));
                    if (!ok) {
                        rejectCode = "walk-enter-failed";
                        rejectReason = "Could not enter walk mode.";
                        return false;
                    }
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                }
                case "walk.exit": {
                    bool relocate = p?["relocate"]?.Type == JTokenType.Boolean && (bool)p["relocate"];
                    walk.Exit(relocate);
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                }
                case "walk.input":
                    walk.SetInput(
                        Num(p, "forward"),
                        Num(p, "right"),
                        p?["sprint"]?.Type == JTokenType.Boolean && (bool)p["sprint"]);
                    return true;
                case "walk.look":
                    walk.LookBy(Num(p, "dx"), Num(p, "dy"));
                    return true;
                case "walk.interact":
                    walk.InteractElevator();
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.liftFloor":
                    walk.SelectLiftFloor((int)Math.Round(Num(p, "levelIndex", -1)));
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.liftStep":
                    walk.StepLiftSelection((int)Math.Round(Num(p, "delta", 0)));
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.liftHover":
                    walk.SetLiftSelection((int)Math.Round(Num(p, "levelIndex", -1)));
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.liftConfirm":
                    walk.ConfirmLiftSelection();
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.liftCancel":
                    walk.CancelLiftSelection();
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                case "walk.cursorLock":
                    walk.SetCursorLocked(p?["locked"]?.Type == JTokenType.Boolean && (bool)p["locked"]);
                    payload["walk"] = walk.BuildStatePayload();
                    return true;
                default:
                    return false;
            }
        }
    }
}
