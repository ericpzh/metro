using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Binds placed <c>monitor-wall</c> (12-pane 3×4 control-room wall) and
    /// <c>monitor-ceiling</c> (1-pane platform driver monitor) instances to real station
    /// CCTV camera feeds managed by <see cref="StationCctvCatalog"/> and captured on demand
    /// by <see cref="StationCctvCapture"/>.
    ///
    /// When the station contains at least one CCTV, hides the baked coplanar vector meshes
    /// (<c>monitor-view-*</c>, which otherwise Z-fight in glTFast imports) and attaches one
    /// clean upright screen quad per monitor backed by a GPU-only <see cref="RenderTexture"/>
    /// atlas plus a crisp pixel-font HUD overlay (<c>CAM-01 · B2</c>, bezels, standby tiles).
    /// </summary>
    public static class StationMonitorCctvArtwork {
        public const int WallTileWidth = 256;
        public const int WallTileHeight = 128;
        public const int CeilingTileWidth = 384;
        public const int CeilingTileHeight = 256;

        const string ScreenShaderName = "Metro/Station Monitor Screen";
        const string ScreenShaderResource = "StationMonitorScreen";

        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int HudMapId = Shader.PropertyToID("_HudMap");
        static readonly int GridDimsId = Shader.PropertyToID("_GridDims");
        static readonly int TileMaskId = Shader.PropertyToID("_TileMask");

        public sealed class MonitorBinding {
            public string ModuleId = "";
            public bool IsWall;
            public int Cols;
            public int Rows;
            public int TileWidth;
            public int TileHeight;
            public GameObject Root;
            public GameObject ScreenObject;
            public MeshRenderer ScreenRenderer;
            public Mesh ScreenMesh;
            public Material ScreenMaterial;
            public RenderTexture AtlasTarget;
            public Texture2D HudOverlay;
            public readonly List<GameObject> DecorativeViews = new List<GameObject>();
            public StationCctvCatalog.MonitorAssignment Assignment;
            public bool[] Dirty = Array.Empty<bool>();
            public string[] CapturedCameraIds = Array.Empty<string>();
            public int PopulatedMask;
            public int StrobeCursor;
            public bool ActiveCctvMode;
        }

        public sealed class ScopeData {
            public readonly List<MonitorBinding> Monitors = new List<MonitorBinding>();
            public readonly Dictionary<string, MonitorBinding> ByMonitorId =
                new Dictionary<string, MonitorBinding>(StringComparer.Ordinal);
            public StationCctvCatalog.CatalogResult Catalog = new StationCctvCatalog.CatalogResult();
            public long LastDocumentToken = long.MinValue;
            public bool CatalogValid;
            public bool HasCatalogSnapshot;
            public IReadOnlyList<StationModuleRecord> LastCctvRecords;
            public IReadOnlyList<StationModuleRecord> LastMonitorRecords;
            public int LastLevelBase;
            public int LastStoreyHeight;
            public IReadOnlyList<StationFloorDef> LastFloors;
        }

        static readonly Dictionary<StationDisplayArtwork.Scope, ScopeData> byScope =
            new Dictionary<StationDisplayArtwork.Scope, ScopeData>();

        static Color32[] wallHudScratch;
        static Color32[] ceilingHudScratch;

        static readonly byte[] Glyph0 = { 0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E };
        static readonly byte[] Glyph1 = { 0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E };
        static readonly byte[] Glyph2 = { 0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F };
        static readonly byte[] Glyph3 = { 0x1F, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0E };
        static readonly byte[] Glyph4 = { 0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02 };
        static readonly byte[] Glyph5 = { 0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E };
        static readonly byte[] Glyph6 = { 0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E };
        static readonly byte[] Glyph7 = { 0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08 };
        static readonly byte[] Glyph8 = { 0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E };
        static readonly byte[] Glyph9 = { 0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C };
        static readonly byte[] GlyphA = { 0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11 };
        static readonly byte[] GlyphB = { 0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E };
        static readonly byte[] GlyphC = { 0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E };
        static readonly byte[] GlyphD = { 0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C };
        static readonly byte[] GlyphF = { 0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10 };
        static readonly byte[] GlyphG = { 0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F };
        static readonly byte[] GlyphM = { 0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11 };
        static readonly byte[] GlyphN = { 0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11 };
        static readonly byte[] GlyphS = { 0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E };
        static readonly byte[] GlyphT = { 0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04 };
        static readonly byte[] GlyphY = { 0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04 };
        static readonly byte[] GlyphDash = { 0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00 };

        static Shader cachedScreenShader;

        static Shader ResolveScreenShader() {
            if (cachedScreenShader != null) return cachedScreenShader;
            cachedScreenShader = Resources.Load<Shader>(ScreenShaderResource)
                ?? Shader.Find(ScreenShaderName)
                ?? Shader.Find("Universal Render Pipeline/Unlit");
            return cachedScreenShader;
        }

        public static ScopeData GetScopeData(StationDisplayArtwork.Scope scope, bool create = false) {
            if (scope == null) return null;
            if (!byScope.TryGetValue(scope, out var data) && create) {
                data = new ScopeData();
                byScope[scope] = data;
            }
            return data;
        }

        /// <summary>Current world's bound monitor data (read by capture host and command handlers).</summary>
        public static ScopeData ActiveScopeData() {
            var scope = StationDisplayModuleRenderer.Active != null
                ? StationDisplayModuleRenderer.Active.Current?.Displays
                : null;
            return GetScopeData(scope, create: false);
        }

        /// <summary>
        /// Bind one emitted <c>monitor</c> root: collect its <c>monitor-view-*</c> children,
        /// build the clean upright screen quad, and bind its current CCTV assignment.
        /// </summary>
        public static bool Bind(StationDisplayArtwork.Scope scope, StationWorldView world,
            StationDocument document, StationIndex index, GameObject root, ModuleFacts module) {
            if (scope == null || root == null || module == null) return false;
            var data = GetScopeData(scope, create: true);
            EnsureCatalog(data, document, index);

            if (data.ByMonitorId.TryGetValue(module.Id ?? "", out var existing)) {
                DestroyBinding(existing);
                data.Monitors.Remove(existing);
                data.ByMonitorId.Remove(module.Id ?? "");
            }

            bool isWall = string.Equals(module.Config.Text("mount"), "wall", StringComparison.Ordinal);
            int cols = isWall ? StationCctvCatalog.WallCols : 1;
            int rows = isWall ? StationCctvCatalog.WallRows : 1;
            int tileW = isWall ? WallTileWidth : CeilingTileWidth;
            int tileH = isWall ? WallTileHeight : CeilingTileHeight;

            var binding = new MonitorBinding {
                ModuleId = module.Id ?? "",
                IsWall = isWall,
                Cols = cols,
                Rows = rows,
                TileWidth = tileW,
                TileHeight = tileH,
                Root = root,
                Dirty = new bool[cols * rows],
                CapturedCameraIds = new string[cols * rows],
            };

            // Collect decorative baked `monitor-view-*` / `low-planar-artwork` subtrees so we can hide them when CCTV feeds are active.
            foreach (var tr in root.GetComponentsInChildren<Transform>(true)) {
                if (tr != null && tr.name != null &&
                    (tr.name.StartsWith("monitor-view-", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(tr.name, "low-planar-artwork", StringComparison.OrdinalIgnoreCase))) {
                    binding.DecorativeViews.Add(tr.gameObject);
                }
            }

            if (data.Catalog.ByMonitorId.TryGetValue(binding.ModuleId, out var assignment)) {
                binding.Assignment = assignment;
            } else {
                binding.Assignment = new StationCctvCatalog.MonitorAssignment {
                    MonitorId = binding.ModuleId,
                    IsWall = isWall,
                    Cols = cols,
                    Rows = rows,
                    Slots = new StationCctvCatalog.CameraPose[cols * rows],
                };
            }

            data.Monitors.Add(binding);
            if (!string.IsNullOrEmpty(binding.ModuleId)) data.ByMonitorId[binding.ModuleId] = binding;

            ApplyModeAndHud(binding, world, hasCctvs: data.Catalog.Catalog.Count > 0, markDirty: true);
            return true;
        }

        /// <summary>Remove a monitor binding when its root is destroyed by a local delta edit.</summary>
        public static void Unbind(StationDisplayArtwork.Scope scope, string moduleId) {
            if (scope == null || string.IsNullOrEmpty(moduleId)) return;
            var data = GetScopeData(scope, create: false);
            if (data == null || !data.ByMonitorId.TryGetValue(moduleId, out var binding)) return;
            DestroyBinding(binding);
            data.Monitors.Remove(binding);
            data.ByMonitorId.Remove(moduleId);
        }

        /// <summary>
        /// Recompute CCTV catalog and assignments after any document commit (cell/module/CCTV edit)
        /// and mark affected monitor panes dirty for lazy re-capture.
        /// </summary>
        public static void Reconcile(StationDisplayArtwork.Scope scope, StationWorldView world,
            StationDocument document, StationIndex index, long documentToken) {
            var data = GetScopeData(scope, create: false);
            if (data == null) return;
            data.LastDocumentToken = documentToken;

            bool pruned = false;
            for (int i = data.Monitors.Count - 1; i >= 0; i--) {
                var binding = data.Monitors[i];
                if (binding == null || !binding.Root) {
                    if (binding != null) {
                        DestroyBinding(binding);
                        data.ByMonitorId.Remove(binding.ModuleId);
                    }
                    data.Monitors.RemoveAt(i);
                    pruned = true;
                }
            }

            if (!pruned && data.HasCatalogSnapshot && data.CatalogValid && document != null && index != null &&
                ReferenceEquals(index.ModulesOfType("cctv"), data.LastCctvRecords) &&
                ReferenceEquals(index.ModulesOfType("monitor"), data.LastMonitorRecords) &&
                document.LevelBase == data.LastLevelBase &&
                document.StoreyHeight == data.LastStoreyHeight &&
                (ReferenceEquals(document.Floors, data.LastFloors) ||
                 StationFloors.SequenceEqual(document.Floors, data.LastFloors))) {
                return;
            }

            data.CatalogValid = false;
            EnsureCatalog(data, document, index);
            bool hasCctvs = data.Catalog.Catalog.Count > 0;

            for (int i = data.Monitors.Count - 1; i >= 0; i--) {
                var binding = data.Monitors[i];
                if (data.Catalog.ByMonitorId.TryGetValue(binding.ModuleId, out var assignment)) {
                    binding.Assignment = assignment;
                }
                ApplyModeAndHud(binding, world, hasCctvs, markDirty: true);
            }
        }

        /// <summary>Mark one tile as populated with a fresh capture and update its shader mask.</summary>
        public static void MarkSlotCaptured(MonitorBinding binding, int slotIndex, string cameraId) {
            if (binding == null || slotIndex < 0 || slotIndex >= binding.Dirty.Length) return;
            binding.Dirty[slotIndex] = false;
            binding.CapturedCameraIds[slotIndex] = cameraId;
            if (slotIndex < 24) {
                binding.PopulatedMask |= (1 << slotIndex);
                if (binding.ScreenMaterial != null) {
                    binding.ScreenMaterial.SetVector(TileMaskId, new Vector4(binding.PopulatedMask, 0f, 0f, 0f));
                }
            }
        }

        /// <summary>Ensure the monitor's GPU atlas RenderTexture is allocated (skipped under null graphics).</summary>
        public static RenderTexture EnsureAtlasTarget(MonitorBinding binding) {
            if (binding == null || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) return null;
            int width = binding.Cols * binding.TileWidth;
            int height = binding.Rows * binding.TileHeight;
            if (binding.AtlasTarget != null && binding.AtlasTarget.width == width &&
                binding.AtlasTarget.height == height && binding.AtlasTarget.IsCreated()) {
                return binding.AtlasTarget;
            }
            if (binding.AtlasTarget != null) {
                if (binding.AtlasTarget.IsCreated()) binding.AtlasTarget.Release();
                SafeDestroy(binding.AtlasTarget);
            }
            var rt = new RenderTexture(width, height, 0, RenderTextureFormat.ARGB32) {
                name = "MonitorCctvAtlas_" + binding.ModuleId,
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                useMipMap = false,
                autoGenerateMips = false,
            };
            rt.Create();
            binding.AtlasTarget = rt;
            if (binding.ScreenMaterial != null) {
                binding.ScreenMaterial.SetTexture(BaseMapId, rt);
            }
            return rt;
        }

        public static void ReleaseScope(StationDisplayArtwork.Scope scope) {
            if (scope == null || !byScope.TryGetValue(scope, out var data)) return;
            for (int i = 0; i < data.Monitors.Count; i++) DestroyBinding(data.Monitors[i]);
            data.Monitors.Clear();
            data.ByMonitorId.Clear();
            byScope.Remove(scope);
        }

        static void EnsureCatalog(ScopeData data, StationDocument document, StationIndex index) {
            if (data.CatalogValid && data.Catalog != null) return;
            data.Catalog = StationCctvCatalog.Build(document, index);
            data.CatalogValid = true;
            if (document != null && index != null) {
                data.HasCatalogSnapshot = true;
                data.LastCctvRecords = index.ModulesOfType("cctv");
                data.LastMonitorRecords = index.ModulesOfType("monitor");
                data.LastLevelBase = document.LevelBase;
                data.LastStoreyHeight = document.StoreyHeight;
                data.LastFloors = document.Floors;
            } else {
                data.HasCatalogSnapshot = false;
            }
        }

        static void ApplyModeAndHud(MonitorBinding binding, StationWorldView world, bool hasCctvs,
            bool markDirty, bool resetPopulated = false) {
            if (binding == null || !binding.Root) return;
            bool wantCctv = hasCctvs && binding.Assignment != null;
            bool structureChanged = false;

            if (wantCctv) {
                for (int i = 0; i < binding.DecorativeViews.Count; i++) {
                    var view = binding.DecorativeViews[i];
                    if (view != null && view.activeSelf) {
                        view.SetActive(false);
                        structureChanged = true;
                    }
                }
                if (binding.ScreenObject == null) {
                    CreateScreenQuad(binding);
                    structureChanged = true;
                } else if (!binding.ScreenObject.activeSelf) {
                    binding.ScreenObject.SetActive(true);
                    structureChanged = true;
                }
                if (resetPopulated) {
                    binding.PopulatedMask = 0;
                    for (int s = 0; s < binding.CapturedCameraIds.Length; s++) binding.CapturedCameraIds[s] = null;
                }
                if (markDirty) {
                    for (int s = 0; s < binding.Dirty.Length; s++) {
                        var cam = binding.Assignment.Slots != null && s < binding.Assignment.Slots.Length
                            ? binding.Assignment.Slots[s]
                            : null;
                        if (cam == null) {
                            binding.Dirty[s] = false;
                            binding.CapturedCameraIds[s] = null;
                            binding.PopulatedMask &= ~(1 << s);
                        } else {
                            binding.Dirty[s] = true;
                            if (!string.Equals(binding.CapturedCameraIds[s], cam.ModuleId, StringComparison.Ordinal)) {
                                binding.PopulatedMask &= ~(1 << s);
                            }
                        }
                    }
                }
                if (binding.ScreenMaterial != null) {
                    binding.ScreenMaterial.SetVector(TileMaskId, new Vector4(binding.PopulatedMask, 0f, 0f, 0f));
                }
                PaintHudOverlay(binding);
            } else {
                for (int i = 0; i < binding.DecorativeViews.Count; i++) {
                    var view = binding.DecorativeViews[i];
                    if (view != null && !view.activeSelf) {
                        view.SetActive(true);
                        structureChanged = true;
                    }
                }
                if (binding.ScreenObject != null && binding.ScreenObject.activeSelf) {
                    binding.ScreenObject.SetActive(false);
                    structureChanged = true;
                }
            }

            binding.ActiveCctvMode = wantCctv;

            if (structureChanged) {
                var target = binding.Root.GetComponentInParent<StationVisibilityTarget>(true);
                if (target != null) target.Refresh();
            }
            if (wantCctv && binding.ScreenRenderer != null && binding.ScreenMaterial != null) {
                // Restore the authored opaque base material before RecaptureArtwork so a monitor
                // reconciled while Ghosted/Cleared on another storey never adopts its translucent
                // visibility clone as baseMaterials[i] (which otherwise compounds opacity decay
                // on every off-storey edit).
                binding.ScreenRenderer.sharedMaterial = binding.ScreenMaterial;
                world?.RecaptureArtwork(binding.ScreenRenderer);
            }
        }

        static void CreateScreenQuad(MonitorBinding binding) {
            // Measure exact viewing face height from decorative `monitor-view-*` meshes in root local space
            // so both wall cabinets and ceiling-mounted cabinets align to the millimetre.
            float centerY = binding.IsWall ? 1.5f : 3.1f;
            float faceZ = binding.IsWall ? -0.290f : -0.110f;
            float width = binding.IsWall ? 2.96f : 0.80f;
            float height = binding.IsWall ? 1.96f : 0.54f;

            bool hasBounds = false;
            var localBounds = new Bounds();
            var rootInv = binding.Root.transform.worldToLocalMatrix;
            for (int i = 0; i < binding.DecorativeViews.Count; i++) {
                var view = binding.DecorativeViews[i];
                if (!view) continue;
                foreach (var mf in view.GetComponentsInChildren<MeshFilter>(true)) {
                    if (!mf || !mf.sharedMesh) continue;
                    var b = mf.sharedMesh.bounds;
                    var toRoot = rootInv * mf.transform.localToWorldMatrix;
                    var c = toRoot.MultiplyPoint3x4(b.center);
                    var e = b.extents;
                    var rx = Mathf.Abs(toRoot.m00) * e.x + Mathf.Abs(toRoot.m01) * e.y + Mathf.Abs(toRoot.m02) * e.z;
                    var ry = Mathf.Abs(toRoot.m10) * e.x + Mathf.Abs(toRoot.m11) * e.y + Mathf.Abs(toRoot.m12) * e.z;
                    var rz = Mathf.Abs(toRoot.m20) * e.x + Mathf.Abs(toRoot.m21) * e.y + Mathf.Abs(toRoot.m22) * e.z;
                    var tb = new Bounds(c, new Vector3(rx * 2f, ry * 2f, rz * 2f));
                    if (!hasBounds) { localBounds = tb; hasBounds = true; }
                    else localBounds.Encapsulate(tb);
                }
            }
            if (hasBounds) {
                centerY = localBounds.center.y;
                faceZ = binding.IsWall ? localBounds.max.z + 0.004f : localBounds.min.z - 0.004f;
            }

            float halfW = width * 0.5f;
            float halfH = height * 0.5f;
            // Wall faces +Z (viewer right = -X); ceiling faces -Z (viewer right = +X).
            float leftX = binding.IsWall ? halfW : -halfW;
            float rightX = binding.IsWall ? -halfW : halfW;
            var normal = binding.IsWall ? Vector3.forward : Vector3.back;

            var mesh = new Mesh { name = "MonitorCctvQuad_" + binding.ModuleId };
            mesh.vertices = new[] {
                new Vector3(leftX, centerY - halfH, faceZ),
                new Vector3(rightX, centerY - halfH, faceZ),
                new Vector3(rightX, centerY + halfH, faceZ),
                new Vector3(leftX, centerY + halfH, faceZ),
            };
            mesh.normals = new[] { normal, normal, normal, normal };
            mesh.uv = new[] {
                new Vector2(0f, 0f),
                new Vector2(1f, 0f),
                new Vector2(1f, 1f),
                new Vector2(0f, 1f),
            };
            // Outward CW winding from viewer's perspective: BL -> TL -> TR, BL -> TR -> BR.
            mesh.triangles = new[] { 0, 3, 2, 0, 2, 1 };
            mesh.RecalculateBounds();

            var shader = ResolveScreenShader();
            var material = new Material(shader) {
                name = "monitor cctv screen " + binding.ModuleId,
            };
            material.SetTexture(BaseMapId, Texture2D.blackTexture);
            material.SetVector(GridDimsId, new Vector4(binding.Cols, binding.Rows, binding.TileWidth, binding.TileHeight));
            material.SetVector(TileMaskId, Vector4.zero);

            var go = new GameObject("MonitorCctvScreen");
            go.layer = binding.Root.layer;
            go.transform.SetParent(binding.Root.transform, false);
            var filter = go.AddComponent<MeshFilter>();
            filter.sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;

            binding.ScreenObject = go;
            binding.ScreenMesh = mesh;
            binding.ScreenRenderer = renderer;
            binding.ScreenMaterial = material;
        }

        /// <summary>
        /// Render crisp 5×7 pixel-bitmap HUD badges (<c>CAM-01 · B2</c>), pane bezels, and
        /// standby text into a static RGBA32 overlay texture (painted once per assignment).
        /// </summary>
        static void PaintHudOverlay(MonitorBinding binding) {
            if (binding == null || binding.ScreenMaterial == null) return;
            int w = binding.Cols * binding.TileWidth;
            int h = binding.Rows * binding.TileHeight;
            if (binding.HudOverlay == null || binding.HudOverlay.width != w || binding.HudOverlay.height != h) {
                if (binding.HudOverlay != null) SafeDestroy(binding.HudOverlay);
                binding.HudOverlay = new Texture2D(w, h, TextureFormat.RGBA32, mipChain: false, linear: false) {
                    name = "MonitorCctvHud_" + binding.ModuleId,
                    wrapMode = TextureWrapMode.Clamp,
                    filterMode = FilterMode.Point,
                };
            }

            int count = w * h;
            Color32[] pixels;
            if (binding.IsWall && count == StationCctvCatalog.WallCols * WallTileWidth * StationCctvCatalog.WallRows * WallTileHeight) {
                if (wallHudScratch == null || wallHudScratch.Length != count) wallHudScratch = new Color32[count];
                else Array.Clear(wallHudScratch, 0, count);
                pixels = wallHudScratch;
            } else if (!binding.IsWall && count == CeilingTileWidth * CeilingTileHeight) {
                if (ceilingHudScratch == null || ceilingHudScratch.Length != count) ceilingHudScratch = new Color32[count];
                else Array.Clear(ceilingHudScratch, 0, count);
                pixels = ceilingHudScratch;
            } else {
                pixels = new Color32[count];
            }
            var bezel = new Color32(4, 7, 10, 255);
            var pillBg = new Color32(6, 11, 16, 195);
            var labelColor = new Color32(212, 243, 246, 255);
            var standbyColor = new Color32(139, 212, 220, 190);
            var liveDot = new Color32(59, 232, 128, 255);

            var slots = binding.Assignment?.Slots;
            int cols = binding.Cols;
            int rows = binding.Rows;
            int tw = binding.TileWidth;
            int th = binding.TileHeight;
            int scale = 2;
            int bezelThickness = binding.IsWall ? 2 : 3;

            for (int slot = 0; slot < cols * rows; slot++) {
                int col = slot % cols;
                int row = slot / cols;
                int ox = col * tw;
                // Unity Texture2D y=0 is bottom, row=0 is top.
                int oy = (rows - 1 - row) * th;

                // Outer bezel frame around every pane.
                FillRect(pixels, w, h, ox, oy, tw, bezelThickness, bezel);
                FillRect(pixels, w, h, ox, oy + th - bezelThickness, tw, bezelThickness, bezel);
                FillRect(pixels, w, h, ox, oy, bezelThickness, th, bezel);
                FillRect(pixels, w, h, ox + tw - bezelThickness, oy, bezelThickness, th, bezel);

                var cam = slots != null && slot < slots.Length ? slots[slot] : null;
                if (cam != null) {
                    string tag = cam.Label + " " + cam.FloorCode;
                    int charStep = 6 * scale;
                    int textW = tag.Length * charStep - scale;
                    int textH = 7 * scale;
                    int padX = 4 * scale;
                    int padY = 3 * scale;
                    int boxX = ox + 5 * scale;
                    int boxTop = oy + th - 5 * scale;
                    int boxY = boxTop - (textH + padY * 2);
                    FillRect(pixels, w, h, boxX, boxY, textW + padX * 2, textH + padY * 2, pillBg);
                    DrawBitmapText(pixels, w, h, boxX + padX, boxY + padY, tag, scale, labelColor);

                    // Top-right green status indicator dot.
                    int dotSize = 5 * scale;
                    FillRect(pixels, w, h, ox + tw - 5 * scale - dotSize, boxTop - dotSize - scale, dotSize, dotSize, liveDot);
                } else {
                    const string standby = "STANDBY";
                    int charStep = 6 * scale;
                    int textW = standby.Length * charStep - scale;
                    int textH = 7 * scale;
                    DrawBitmapText(pixels, w, h, ox + (tw - textW) / 2, oy + (th - textH) / 2, standby, scale, standbyColor);
                }
            }

            binding.HudOverlay.SetPixels32(pixels);
            binding.HudOverlay.Apply(updateMipmaps: false, makeNoLongerReadable: false);
            binding.ScreenMaterial.SetTexture(HudMapId, binding.HudOverlay);
        }

        static void FillRect(Color32[] pixels, int w, int h, int x, int y, int rw, int rh, Color32 color) {
            int x0 = Math.Max(0, x);
            int y0 = Math.Max(0, y);
            int x1 = Math.Min(w, x + rw);
            int y1 = Math.Min(h, y + rh);
            for (int py = y0; py < y1; py++) {
                int row = py * w;
                for (int px = x0; px < x1; px++) pixels[row + px] = color;
            }
        }

        static void DrawBitmapText(Color32[] pixels, int w, int h, int x, int y, string text, int scale, Color32 color) {
            if (string.IsNullOrEmpty(text)) return;
            int cursorX = x;
            for (int i = 0; i < text.Length; i++) {
                var rows = GlyphRows(char.ToUpperInvariant(text[i]));
                if (rows != null) {
                    for (int r = 0; r < 7; r++) {
                        byte bits = rows[r];
                        int py = y + (6 - r) * scale;
                        for (int c = 0; c < 5; c++) {
                            if ((bits & (1 << (4 - c))) == 0) continue;
                            FillRect(pixels, w, h, cursorX + c * scale, py, scale, scale, color);
                        }
                    }
                }
                cursorX += 6 * scale;
            }
        }

        static byte[] GlyphRows(char ch) => ch switch {
            '0' => Glyph0,
            '1' => Glyph1,
            '2' => Glyph2,
            '3' => Glyph3,
            '4' => Glyph4,
            '5' => Glyph5,
            '6' => Glyph6,
            '7' => Glyph7,
            '8' => Glyph8,
            '9' => Glyph9,
            'A' => GlyphA,
            'B' => GlyphB,
            'C' => GlyphC,
            'D' => GlyphD,
            'F' => GlyphF,
            'G' => GlyphG,
            'M' => GlyphM,
            'N' => GlyphN,
            'S' => GlyphS,
            'T' => GlyphT,
            'Y' => GlyphY,
            '-' => GlyphDash,
            _ => null,
        };

        static void DestroyBinding(MonitorBinding binding) {
            if (binding == null) return;
            if (binding.AtlasTarget != null) {
                if (binding.AtlasTarget.IsCreated()) binding.AtlasTarget.Release();
                SafeDestroy(binding.AtlasTarget);
                binding.AtlasTarget = null;
            }
            if (binding.HudOverlay != null) { SafeDestroy(binding.HudOverlay); binding.HudOverlay = null; }
            if (binding.ScreenMaterial != null) { SafeDestroy(binding.ScreenMaterial); binding.ScreenMaterial = null; }
            if (binding.ScreenMesh != null) { SafeDestroy(binding.ScreenMesh); binding.ScreenMesh = null; }
            if (binding.ScreenObject != null) { SafeDestroy(binding.ScreenObject); binding.ScreenObject = null; }
            binding.ScreenRenderer = null;
            binding.DecorativeViews.Clear();
        }

        static void SafeDestroy(UnityEngine.Object obj) {
            if (!obj) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(obj);
            else UnityEngine.Object.DestroyImmediate(obj);
        }
    }
}
