using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.View;
using Unity.Profiling;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Metro.App {
    /// <summary>
    /// Captures real station CCTV fields of view into per-monitor <see cref="RenderTexture"/>
    /// atlases owned by <see cref="StationMonitorCctvArtwork"/>.
    ///
    /// Designed for zero steady-state cost when no monitor is in view:
    /// - Only triggers while a bound monitor is inside the main camera frustum and within 42 m.
    /// - Initial / post-edit / paged captures run in bounded bursts (up to 12 tiles per frame),
    ///   using a single temporary full-opaque visibility pass for cross-storey CCTVs so other
    ///   floors never render as empty voids or 35% ghosts.
    /// - Steady-state refresh runs an amortized security-cam strobe (1 tile every 14 frames)
    ///   strictly for cameras on currently opaque storeys (zero visibility walk).
    /// - Explicitly submits GPU-instanced surfaces/escalators restricted to the capture camera
    ///   and temporarily unhides frustum-culled passengers inside the CCTV's view.
    /// </summary>
    internal sealed class StationCctvCapture : IDisposable {
        const float MaxViewDistance = 42f;
        const int StrobeFrameInterval = 14;
        const int MaxBurstTilesPerFrame = 12;
        const int MaxFullOpaqueBurstTilesPerFrame = 2;
        const float WallFovDeg = 58f;
        const float CeilingFovDeg = 52f;
        const float CctvNear = 0.22f;
        const float CctvFar = 45f;

        static readonly int GlassActiveId = Shader.PropertyToID("_StationGlassPlaneActive");
        static readonly int MirrorActiveId = Shader.PropertyToID("_StationMirrorPlaneActive");
        static readonly int GlassCaptureId = Shader.PropertyToID("_StationGlassCapture");
        static readonly int FixtureBandId = Shader.PropertyToID("_StationFixtureBand");
        static readonly int AllFixtureParamsId = Shader.PropertyToID("_StationAllFixtureParams");
        static readonly int SurfaceLightCountId = Shader.PropertyToID("_StationSurfaceLightCount");
        static readonly int MainTexId = Shader.PropertyToID("_MainTex");
        static readonly ProfilerMarker CaptureMarker = new ProfilerMarker("Metro.Cctv.Capture");

        struct PendingTile {
            public StationMonitorCctvArtwork.MonitorBinding Monitor;
            public int SlotIndex;
            public StationCctvCatalog.CameraPose Camera;
        }

        readonly Plane[] mainFrustum = new Plane[6];
        readonly List<StationMonitorCctvArtwork.MonitorBinding> visibleMonitors =
            new List<StationMonitorCctvArtwork.MonitorBinding>();
        readonly List<PendingTile> inPlaceDirty = new List<PendingTile>();
        readonly List<PendingTile> fullOpaqueDirty = new List<PendingTile>();
        readonly List<PassengerCrowdActor> unhiddenActors = new List<PassengerCrowdActor>(64);
        readonly List<SkinnedMeshRenderer> unhiddenStaff = new List<SkinnedMeshRenderer>(32);

        Camera captureCamera;
        RenderTexture wallScratch;
        RenderTexture ceilingScratch;
        Material copyMaterial;
        Mesh unitQuad;
        CommandBuffer copyCmd;
        int frameCounter;
        bool capturing;

        public bool IsCapturing => capturing;

        public void Render(ScriptableRenderContext context, StationGameHost host, Camera source) {
            if (capturing || host == null || source == null ||
                SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) return;
            var scopeData = StationMonitorCctvArtwork.ActiveScopeData();
            if (scopeData == null || scopeData.Monitors.Count == 0 || scopeData.Catalog.Catalog.Count == 0) return;

            frameCounter++;
            GeometryUtility.CalculateFrustumPlanes(source, mainFrustum);
            var eye = source.transform.position;
            float maxDistSq = MaxViewDistance * MaxViewDistance;

            visibleMonitors.Clear();
            for (int i = 0; i < scopeData.Monitors.Count; i++) {
                var mon = scopeData.Monitors[i];
                if (mon == null || !mon.ActiveCctvMode || !mon.ScreenRenderer ||
                    !mon.ScreenRenderer.enabled || !mon.ScreenRenderer.gameObject.activeInHierarchy) continue;
                var bounds = mon.ScreenRenderer.bounds;
                if ((bounds.ClosestPoint(eye) - eye).sqrMagnitude > maxDistSq) continue;
                if (!GeometryUtility.TestPlanesAABB(mainFrustum, bounds)) continue;
                visibleMonitors.Add(mon);
            }
            if (visibleMonitors.Count == 0) return;

            var vis = StationViewFeature.Active?.Visibility;
            var visState = vis?.State;
            bool straightOpaqueNow = visState == null ||
                (visState.HideUi && !visState.Cutaway && !visState.HideWalls && !visState.AutoCeiling &&
                 !visState.HideRoof && !visState.HideGround);
            bool canSameStoreyInPlace = visState == null ||
                (!visState.Cutaway && !visState.HideWalls && !visState.AutoCeiling && !visState.HideRoof);
            int activeBand = visState != null ? visState.Grid.Band(visState.ActiveLevel) : 0;

            inPlaceDirty.Clear();
            fullOpaqueDirty.Clear();
            for (int m = 0; m < visibleMonitors.Count; m++) {
                var mon = visibleMonitors[m];
                var slots = mon.Assignment?.Slots;
                if (slots == null) continue;
                for (int s = 0; s < slots.Length && s < mon.Dirty.Length; s++) {
                    if (!mon.Dirty[s]) continue;
                    var cam = slots[s];
                    if (cam == null) { mon.Dirty[s] = false; continue; }
                    if (straightOpaqueNow || (canSameStoreyInPlace && cam.StoreyBandZ == activeBand)) {
                        inPlaceDirty.Add(new PendingTile { Monitor = mon, SlotIndex = s, Camera = cam });
                    } else {
                        fullOpaqueDirty.Add(new PendingTile { Monitor = mon, SlotIndex = s, Camera = cam });
                    }
                }
            }

            int levelBase = host.Document?.LevelBase ?? 0;

            if (inPlaceDirty.Count > 0) {
                using (CaptureMarker.Auto()) {
                    CaptureBatch(context, source, vis, inPlaceDirty, Math.Min(inPlaceDirty.Count, MaxBurstTilesPerFrame), forceFullOpaque: false, levelBase);
                }
                return;
            }

            if (fullOpaqueDirty.Count > 0) {
                using (CaptureMarker.Auto()) {
                    CaptureBatch(context, source, vis, fullOpaqueDirty, Math.Min(fullOpaqueDirty.Count, MaxFullOpaqueBurstTilesPerFrame), forceFullOpaque: true, levelBase);
                }
                return;
            }

            // Amortized security-cam strobe: 1 tile every N frames on currently opaque storeys (0 visibility cost).
            if (frameCounter % StrobeFrameInterval != 0) return;
            for (int m = 0; m < visibleMonitors.Count; m++) {
                var mon = visibleMonitors[m];
                var slots = mon.Assignment?.Slots;
                if (slots == null || slots.Length == 0) continue;
                for (int step = 0; step < slots.Length; step++) {
                    int idx = (mon.StrobeCursor + step) % slots.Length;
                    var cam = slots[idx];
                    if (cam == null) continue;
                    if (!straightOpaqueNow && !(canSameStoreyInPlace && cam.StoreyBandZ == activeBand)) continue;
                    mon.StrobeCursor = (idx + 1) % slots.Length;
                    inPlaceDirty.Add(new PendingTile { Monitor = mon, SlotIndex = idx, Camera = cam });
                    using (CaptureMarker.Auto()) {
                        CaptureBatch(context, source, vis, inPlaceDirty, 1, forceFullOpaque: false, levelBase);
                    }
                    return;
                }
            }
        }

        void CaptureBatch(ScriptableRenderContext context, Camera source, StationVisibilityRegistry vis,
            List<PendingTile> tiles, int count, bool forceFullOpaque, int levelBase) {
            if (count <= 0) return;
            EnsureResources();
            if (!captureCamera || !copyMaterial || !unitQuad) return;

            capturing = true;
            var visState = vis?.State;
            bool savedHideUi = false, savedCutaway = false, savedWalls = false,
                savedAutoCeil = false, savedRoof = false, savedGround = false, savedGrid = false;
            bool toggledVisibility = false;

            float prevGlassActive = Shader.GetGlobalFloat(GlassActiveId);
            float prevMirrorActive = Shader.GetGlobalFloat(MirrorActiveId);
            float prevGlassCapture = Shader.GetGlobalFloat(GlassCaptureId);
            Vector4 prevFixtureBand = Shader.GetGlobalVector(FixtureBandId);
            Vector4 prevAllFixtureParams = Shader.GetGlobalVector(AllFixtureParamsId);
            float prevSurfaceLights = Shader.GetGlobalFloat(SurfaceLightCountId);

            int hostLevelBase = StationLevelGrid.NormalizeBase(levelBase);
            try {
                if (forceFullOpaque && vis != null && visState != null) {
                    savedHideUi = visState.HideUi;
                    savedCutaway = visState.Cutaway;
                    savedWalls = visState.HideWalls;
                    savedAutoCeil = visState.AutoCeiling;
                    savedRoof = visState.HideRoof;
                    savedGround = visState.HideGround;
                    savedGrid = visState.HideGrid;
                    if (!savedHideUi || savedCutaway || savedWalls || savedAutoCeil || savedRoof || savedGround || !savedGrid) {
                        visState.HideUi = true;
                        visState.Cutaway = false;
                        visState.HideWalls = false;
                        visState.AutoCeiling = false;
                        visState.HideRoof = false;
                        visState.HideGround = false;
                        visState.HideGrid = true;
                        vis.Apply();
                        toggledVisibility = true;
                    }
                }

                // Isolate CCTV cameras from main-camera planar glass/mirror reflections and wrong-storey light bands.
                Shader.SetGlobalFloat(GlassActiveId, 0f);
                Shader.SetGlobalFloat(MirrorActiveId, 0f);
                Shader.SetGlobalFloat(GlassCaptureId, 1f);
                Shader.SetGlobalVector(FixtureBandId, Vector4.zero);
                Shader.SetGlobalVector(AllFixtureParamsId, Vector4.zero);
                Shader.SetGlobalFloat(SurfaceLightCountId, 0f);

                var instancedDrawers = UnityEngine.Object.FindObjectsByType<StationInstancedSurfaceDrawer>(FindObjectsInactive.Exclude);
                var escalatorDrawers = UnityEngine.Object.FindObjectsByType<EscalatorStepInstancedDrawer>(FindObjectsInactive.Exclude);
                var crowdViews = UnityEngine.Object.FindObjectsByType<PassengerCrowdView>(FindObjectsInactive.Exclude);
                var staffViews = UnityEngine.Object.FindObjectsByType<StationStaffView>(FindObjectsInactive.Exclude);

                for (int i = 0; i < count; i++) {
                    var item = tiles[i];
                    var atlas = StationMonitorCctvArtwork.EnsureAtlasTarget(item.Monitor);
                    if (!atlas) continue;
                    var scratch = item.Monitor.IsWall ? wallScratch : ceilingScratch;
                    if (!scratch) continue;

                    ConfigureCamera(source, scratch, item.Monitor, item.Camera, hostLevelBase);
                    SubmitDynamicGeometryForCapture(instancedDrawers, escalatorDrawers, crowdViews, staffViews);
                    try {
#pragma warning disable CS0618
                        UniversalRenderPipeline.RenderSingleCamera(context, captureCamera);
#pragma warning restore CS0618
                        BlitScratchIntoAtlas(context, scratch, atlas, item.Monitor, item.SlotIndex);
                        StationMonitorCctvArtwork.MarkSlotCaptured(item.Monitor, item.SlotIndex, item.Camera.ModuleId);
                    } finally {
                        RestoreCapturedPassengers(crowdViews);
                    }
                }
            } finally {
                Shader.SetGlobalFloat(GlassActiveId, prevGlassActive);
                Shader.SetGlobalFloat(MirrorActiveId, prevMirrorActive);
                Shader.SetGlobalFloat(GlassCaptureId, prevGlassCapture);
                Shader.SetGlobalVector(FixtureBandId, prevFixtureBand);
                Shader.SetGlobalVector(AllFixtureParamsId, prevAllFixtureParams);
                Shader.SetGlobalFloat(SurfaceLightCountId, prevSurfaceLights);

                if (toggledVisibility && vis != null && visState != null) {
                    visState.HideUi = savedHideUi;
                    visState.Cutaway = savedCutaway;
                    visState.HideWalls = savedWalls;
                    visState.AutoCeiling = savedAutoCeil;
                    visState.HideRoof = savedRoof;
                    visState.HideGround = savedGround;
                    visState.HideGrid = savedGrid;
                    vis.Apply();
                }
                capturing = false;
            }
        }

        void ConfigureCamera(Camera source, RenderTexture target,
            StationMonitorCctvArtwork.MonitorBinding mon, StationCctvCatalog.CameraPose pose, int levelBase) {
            captureCamera.CopyFrom(source);
            captureCamera.enabled = false;
            captureCamera.cameraType = CameraType.Game;
            captureCamera.orthographic = false;
            captureCamera.allowMSAA = false;
            captureCamera.allowHDR = false;
            captureCamera.useOcclusionCulling = false;
            // Outdoor ground/elevated CCTVs use the scene skybox when available; underground rooms keep solid void.
            captureCamera.clearFlags = pose.StoreyBandZ >= levelBase && RenderSettings.skybox != null
                ? CameraClearFlags.Skybox
                : CameraClearFlags.SolidColor;
            captureCamera.targetTexture = target;
            captureCamera.rect = new Rect(0f, 0f, 1f, 1f);
            captureCamera.cullingMask = source.cullingMask & ~(1 << 5); // Exclude UI layer.
            captureCamera.fieldOfView = mon.IsWall ? WallFovDeg : CeilingFovDeg;
            captureCamera.aspect = mon.TileWidth / (float)mon.TileHeight;
            captureCamera.nearClipPlane = CctvNear;
            captureCamera.farClipPlane = CctvFar;
            captureCamera.transform.SetPositionAndRotation(
                pose.WorldEye,
                Quaternion.LookRotation(pose.WorldForward, Vector3.up));
            captureCamera.ResetWorldToCameraMatrix();
            captureCamera.ResetProjectionMatrix();
            captureCamera.ResetCullingMatrix();
        }

        void SubmitDynamicGeometryForCapture(
            StationInstancedSurfaceDrawer[] instancedDrawers,
            EscalatorStepInstancedDrawer[] escalatorDrawers,
            PassengerCrowdView[] crowdViews,
            StationStaffView[] staffViews) {
            if (instancedDrawers != null) {
                for (int i = 0; i < instancedDrawers.Length; i++) {
                    var drawer = instancedDrawers[i];
                    if (drawer != null && drawer.isActiveAndEnabled && drawer.PauseDuringExplodedView) {
                        drawer.SubmitNow(captureCamera, restrictToCamera: true);
                    }
                }
            }
            if (escalatorDrawers != null) {
                for (int i = 0; i < escalatorDrawers.Length; i++) {
                    var esc = escalatorDrawers[i];
                    if (esc != null && esc.isActiveAndEnabled) {
                        esc.SubmitNow(captureCamera, restrictToCamera: true);
                    }
                }
            }
            unhiddenActors.Clear();
            if (crowdViews != null) {
                for (int i = 0; i < crowdViews.Length; i++) {
                    var crowd = crowdViews[i];
                    if (crowd != null && crowd.isActiveAndEnabled) {
                        crowd.PrepareForCaptureCamera(captureCamera, CctvFar, unhiddenActors);
                    }
                }
            }
            unhiddenStaff.Clear();
            if (staffViews != null) {
                for (int i = 0; i < staffViews.Length; i++) {
                    var staff = staffViews[i];
                    if (staff != null && staff.isActiveAndEnabled) {
                        staff.PrepareForCaptureCamera(captureCamera, CctvFar, unhiddenStaff);
                    }
                }
            }
        }

        void RestoreCapturedPassengers(PassengerCrowdView[] crowdViews) {
            if (unhiddenActors.Count > 0) {
                PassengerCrowdView.RestoreAfterCapture(unhiddenActors);
                unhiddenActors.Clear();
            }
            if (unhiddenStaff.Count > 0) {
                StationStaffView.RestoreAfterCapture(unhiddenStaff);
                unhiddenStaff.Clear();
            }
        }

        void BlitScratchIntoAtlas(ScriptableRenderContext context, RenderTexture scratch, RenderTexture atlas,
            StationMonitorCctvArtwork.MonitorBinding mon, int slotIndex) {
            int col = slotIndex % mon.Cols;
            int row = slotIndex / mon.Cols;
            int dstX = col * mon.TileWidth;
            int dstY = (mon.Rows - 1 - row) * mon.TileHeight;

            copyMaterial.SetTexture(MainTexId, scratch);
            copyCmd.Clear();
            copyCmd.SetRenderTarget(atlas, RenderBufferLoadAction.Load, RenderBufferStoreAction.Store);
            copyCmd.SetViewport(new Rect(dstX, dstY, mon.TileWidth, mon.TileHeight));
            // renderIntoTexture: false preserves the vertical orientation of `scratch` across both
            // top-down UV APIs (D3D11/D3D12/Vulkan/Metal) and bottom-up APIs (OpenGL/WebGL).
            var proj = GL.GetGPUProjectionMatrix(Matrix4x4.Ortho(0f, 1f, 0f, 1f, -1f, 1f), renderIntoTexture: false);
            copyCmd.SetViewProjectionMatrices(Matrix4x4.identity, proj);
            copyCmd.DrawMesh(unitQuad, Matrix4x4.identity, copyMaterial, 0, 0);
            context.ExecuteCommandBuffer(copyCmd);
            copyCmd.Clear();
        }

        void EnsureResources() {
            if (!captureCamera) {
                var go = new GameObject("Station CCTV capture camera") { hideFlags = HideFlags.HideAndDontSave };
                captureCamera = go.AddComponent<Camera>();
                captureCamera.enabled = false;
                var data = go.AddComponent<UniversalAdditionalCameraData>();
                data.requiresColorOption = CameraOverrideOption.Off;
                data.requiresDepthOption = CameraOverrideOption.Off;
                data.renderShadows = false;
                data.renderPostProcessing = false;
                data.allowXRRendering = false;
            }
            if (!wallScratch || !wallScratch.IsCreated()) {
                wallScratch = CreateScratch("Station CCTV wall scratch",
                    StationMonitorCctvArtwork.WallTileWidth, StationMonitorCctvArtwork.WallTileHeight);
            }
            if (!ceilingScratch || !ceilingScratch.IsCreated()) {
                ceilingScratch = CreateScratch("Station CCTV ceiling scratch",
                    StationMonitorCctvArtwork.CeilingTileWidth, StationMonitorCctvArtwork.CeilingTileHeight);
            }
            if (!copyMaterial) {
                var shader = Resources.Load<Shader>("StationMonitorCopy")
                    ?? Shader.Find("Hidden/Metro/StationMonitorCopy")
                    ?? Shader.Find("Universal Render Pipeline/Unlit");
                if (shader != null) {
                    copyMaterial = new Material(shader) {
                        name = "Station CCTV tile copy",
                        hideFlags = HideFlags.HideAndDontSave,
                    };
                }
            }
            if (!unitQuad) {
                unitQuad = new Mesh { name = "Station CCTV copy quad", hideFlags = HideFlags.HideAndDontSave };
                unitQuad.vertices = new[] {
                    new Vector3(0f, 0f, 0f),
                    new Vector3(1f, 0f, 0f),
                    new Vector3(1f, 1f, 0f),
                    new Vector3(0f, 1f, 0f),
                };
                unitQuad.uv = new[] {
                    new Vector2(0f, 0f),
                    new Vector2(1f, 0f),
                    new Vector2(1f, 1f),
                    new Vector2(0f, 1f),
                };
                unitQuad.triangles = new[] { 0, 2, 1, 0, 3, 2 };
            }
            copyCmd ??= new CommandBuffer { name = "Station CCTV Tile Blit" };
        }

        static RenderTexture CreateScratch(string name, int width, int height) {
            var rt = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32) {
                name = name,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                useMipMap = false,
                autoGenerateMips = false,
            };
            rt.Create();
            return rt;
        }

        public void Dispose() {
            if (captureCamera) StationWorldView.DestroyView(captureCamera.gameObject);
            captureCamera = null;
            ReleaseRt(ref wallScratch);
            ReleaseRt(ref ceilingScratch);
            StationWorldView.DestroyUnityObject(copyMaterial);
            copyMaterial = null;
            StationWorldView.DestroyUnityObject(unitQuad);
            unitQuad = null;
            copyCmd?.Release();
            copyCmd = null;
        }

        static void ReleaseRt(ref RenderTexture rt) {
            if (rt == null) return;
            if (rt.IsCreated()) rt.Release();
            StationWorldView.DestroyUnityObject(rt);
            rt = null;
        }
    }
}
