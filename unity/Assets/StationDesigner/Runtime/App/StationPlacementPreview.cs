using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The canvas editor's ghost and selection pass (plan 16 §1.5). It draws the exact
    /// candidate the resolver returned — never a re-derived piece — plus the refusal
    /// tint and the blue selection box, and it parks the carried original while a move
    /// is in the air. Nothing here writes the document, the history or the simulation.
    ///
    /// The ghost is mounted through the same <see cref="ModulePlacement"/> pivot and
    /// catalogue entry the station's own module renderer uses, so a preview stands on
    /// the surface it will be committed to.
    /// </summary>
    public sealed class StationPlacementPreview : MonoBehaviour {
        sealed class Restorable {
            public GameObject View;
            public bool Active;
        }

        readonly struct RestorableInstanced {
            public readonly Views.StationInstancedSurfaceBatch Batch;
            public readonly int SourceIndex;
            public RestorableInstanced(Views.StationInstancedSurfaceBatch batch, int sourceIndex) {
                Batch = batch;
                SourceIndex = sourceIndex;
            }
        }

        /// <summary>
        /// The source's selection pad: `refreshSelection` grows the module's rendered box by
        /// 0.06 m on **every** side (`ModuleSystem.ts`, `box.expandByScalar(0.06)`), so the line
        /// box clears the geometry it wraps instead of z-fighting its faces.
        /// </summary>
        public const float SelectionPad = .06f;
        /// <summary>`#55b6ff`, the one colour the web's selection and hover boxes use.</summary>
        public static readonly Color SelectionColour = new Color(0x55 / 255f, 0xb6 / 255f, 1f, 1f);

        readonly List<GameObject> owned = new List<GameObject>();
        readonly List<StationSignView> previewSigns = new List<StationSignView>();
        readonly List<StationSignViewBinding> signBindings = new List<StationSignViewBinding>();
        readonly List<Views.StationCalligraphyArtwork.PreviewBinding> calligraphyBindings =
            new List<Views.StationCalligraphyArtwork.PreviewBinding>();
        Views.StationCalligraphyArtwork.Scope fallbackCalligraphyScope;
        /// <summary>The cell tool's own ghost objects, cleared independently of a module ghost.</summary>
        readonly List<GameObject> cellOwned = new List<GameObject>();
        /// <summary>The 1 m grid cell cursor ring, hidden alongside the lattice under 隐藏界面.</summary>
        readonly List<GameObject> cursorOwned = new List<GameObject>();
        readonly List<Restorable> hidden = new List<Restorable>();
        readonly List<RestorableInstanced> hiddenInstanced = new List<RestorableInstanced>();
        readonly List<Restorable> previewHidden = new List<Restorable>();
        readonly List<RestorableInstanced> previewHiddenInstanced = new List<RestorableInstanced>();
        readonly List<Restorable> surfacePreviewHidden = new List<Restorable>();
        readonly List<(Views.StationInstancedSurfaceBatch Batch, List<int> SourceIndices)> surfacePreviewHiddenInstanced =
            new List<(Views.StationInstancedSurfaceBatch, List<int>)>();
        readonly List<GameObject> selectedOwned = new List<GameObject>();
        readonly List<GameObject> hoverOwned = new List<GameObject>();
        readonly List<Mesh> previewMeshes = new List<Mesh>();
        readonly List<Mesh> cellPreviewMeshes = new List<Mesh>();
        sealed class SurfaceLink { public string Id; public MeshRenderer Source; public GameObject Overlay; }
        readonly List<SurfaceLink> surfaceLinks = new List<SurfaceLink>();
        readonly List<Mesh> overlayMeshes = new List<Mesh>();
        string selectedId = "", hoveredId = "", carriedId = "";
        Material selectedFill, hoverFill, removeFill;
        public string SelectedId => selectedId;
        public string HoveredId => hoveredId;
        GameObject eraseBatch;
        Mesh eraseMesh;
        readonly List<Vector3> eraseVertices = new List<Vector3>();
        readonly List<int> eraseTriangles = new List<int>();
        readonly Dictionary<(Vector3, Vector3), int> eraseFaces = new Dictionary<(Vector3, Vector3), int>();
        GameObject surfaceFillBatch;
        Mesh surfaceFillMesh;
        GameObject surfaceOutlineBatch;
        Mesh surfaceOutlineMesh;
        GameObject surfaceRefusedBatch;
        Mesh surfaceRefusedMesh;
        readonly List<Vector3> surfaceFillVerts = new List<Vector3>();
        readonly List<int> surfaceFillTris = new List<int>();
        readonly List<Vector3> surfaceOutlineVerts = new List<Vector3>();
        readonly List<int> surfaceOutlineIndices = new List<int>();
        readonly List<Vector3> surfaceRefusedVerts = new List<Vector3>();
        readonly List<int> surfaceRefusedTris = new List<int>();
        readonly List<string> surfaceEraseModuleIds = new List<string>();
        readonly List<Bounds> surfaceEraseBounds = new List<Bounds>();
        StationSurfacePreview lastSurfacePreview;
        StationPaintPreview lastFacePreview;
        int lastFacePreviewVersion = -1;

        public IReadOnlyList<string> SurfaceEraseModuleIds => surfaceEraseModuleIds;
        public IReadOnlyList<Bounds> SurfaceEraseBounds => surfaceEraseBounds;
        Mesh boxMesh;
        Mesh lineMesh;
        Mesh cellMesh;
        Mesh wedgeMesh;
        Material okMaterial;
        Material badMaterial;
        Material okLineMaterial;
        Material badLineMaterial;
        Material trackOkMaterial;
        Material trackBadMaterial;
        Material railCutSoftBadMaterial;
        Material railCutHardBadMaterial;
        Material railGuideOkMaterial;
        Material railGuideBadMaterial;
        Material railArrowOkMaterial;
        Material railArrowBadMaterial;
        Material escalatorArrowOkMaterial;
        Material escalatorArrowBadMaterial;
        Material platformAlightArrowMaterial;
        Material railEdgeOkMaterial;
        Material railEdgeBadMaterial;
        Material signOkFaceTemplate;
        Material signBadFaceTemplate;
        Material selectMaterial;
        Material trackSelectMaterial;
        Material eraseMaterial;
        Material cellOkMaterial;
        Material cellBadMaterial;
        Material cellRingMaterial;
        Material zoneMaterial;
        Material cursorOkMaterial;
        Material cursorBadMaterial;
        Material blockerOutlineMaterial;
        Material portalMaskMaterial;
        Material portalResetMaterial;
        Material bridgeRimOkMaterial;
        Material bridgeRimBadMaterial;
        Material bridgeArrowOkMaterial;
        Material bridgeArrowBadMaterial;
        Material bridgeTrenchWallOkMaterial;
        Material bridgeTrenchWallBadMaterial;
        bool hasBridgeOkPalette;
        bool hasBridgeBadPalette;
        Views.StationStreetModuleRenderer.TrackPreviewPalette bridgeOkPalette;
        Views.StationStreetModuleRenderer.TrackPreviewPalette bridgeBadPalette;
        readonly List<Material> bridgePaletteOwned = new List<Material>();
        readonly Dictionary<Material, Material> prefabOkMaterials = new Dictionary<Material, Material>();
        readonly Dictionary<Material, Material> prefabBadMaterials = new Dictionary<Material, Material>();
        readonly List<Material> deadPreviewMaterialKeys = new List<Material>();
        StationMaterials boothOkMaterials;
        StationMaterials boothBadMaterials;
        StationIndex index;
        bool bound;
        string lastGhostKey;
        StationIndex lastGhostIndex;
        int lastGhostRevision = int.MinValue;

        /// <summary>Bind the committed document the ghost resolves against.</summary>
        public void Bind(StationIndex stationIndex) {
            index = stationIndex;
            bound = stationIndex != null;
            RestoreCarried();
            ClearGhost();
            ReleaseFallbackCalligraphyScope();
            ClearCells();
            ClearHover();
            ClearLayer(selectedOwned);
            Select(index?.GetModule(selectedId));
        }

        /// <summary>True while a committed document is bound; a draw before this is a no-op.</summary>
        public bool Bound => bound;

        /// <summary>True while 隐藏界面 is active on the bound station's visibility registry.</summary>
        public bool UiHidden => IsUiHidden();

        bool IsUiHidden() {
            var host = StationEditHost.Host != null ? StationEditHost.Host : StationGameHost.ResolveActive();
            if (host != null) {
                var rig = host.GetComponent<StationViewRig>();
                if (rig != null && rig.Visibility != null) return rig.Visibility.State.HideUi;
                var worldVis = host.Coordinator?.World?.Visibility;
                if (worldVis != null) return worldVis.State.HideUi;
            }
            var activeVis = StationViewFeature.Active?.Visibility;
            return activeVis != null && activeVis.State.HideUi;
        }

        /// <summary>Drop every transient preview layer (module ghost, cell/cursor overlay and hover).</summary>
        public void ClearAll() {
            ClearGhost();
            ClearCells();
            ClearHover();
        }

        /// <summary>
        /// Hide only the 1 m grid cursor ring when <c>HideUi</c> turns on, matching Web's
        /// <c>GridSystem.setHideUI</c> while keeping build ghosts, hover highlights and selection
        /// active so the station stays editable in Hide UI mode.
        /// </summary>
        public void SyncVisibility() {
            if (!IsUiHidden()) return;
            if (cursorOwned.Count > 0) ClearLayer(cursorOwned);
        }

        /// <summary>Draw the candidate, or just the selection when there is none.</summary>
        public void Show(StationPlacementPlan plan) {
            if (plan?.OppositeTv != null) {
                ShowModules(new[] { plan, new StationPlacementPlan { Candidate = plan.OppositeTv } });
                return;
            }
            if (!bound || plan?.Candidate == null) {
                if (owned.Count > 0 || cellOwned.Count > 0 || lastGhostKey != null) {
                    var staleBindings = DetachSignBindings();
                    var staleCalligraphy = DetachCalligraphyBindings();
                    try {
                        ClearGhostObjects();
                        ClearCells();
                    } finally {
                        ReleaseSignBindings(staleBindings);
                        ReleaseCalligraphyBindings(staleCalligraphy);
                    }
                }
                return;
            }
            int revision = CurrentDocumentRevision();
            string ghostKey = BuildShowKey(plan);
            if (owned.Count > 0 && cellOwned.Count == 0 &&
                ReferenceEquals(index, lastGhostIndex) && revision == lastGhostRevision &&
                string.Equals(ghostKey, lastGhostKey, StringComparison.Ordinal)) {
                StationEditSession.Ghost = Summary("module");
                return;
            }
            var previousBindings = DetachSignBindings();
            var previousCalligraphy = DetachCalligraphyBindings();
            try {
                ClearGhostObjects();
                ClearCells();
                var colour = plan.Ok ? new Color(0.09f, 0.55f, 1f, 0.55f) : new Color(1f, 0.27f, 0.2f, 0.55f);
                StationFenceConnections fenceConns = null;
                if (plan.Ok && IsFenceDraft(plan.Candidate)) {
                    var draftFacts = StationModulePlacement.ToRecord(plan.Candidate).Facts;
                    fenceConns = StationFenceConnections.ForDocument(index.Document).WithPreviewFences(new[] { draftFacts });
                    RebuildAdjacentFencesForPreview(new[] { draftFacts }, fenceConns);
                }
                if (!TryBuildPrefabGhost(plan.Candidate, colour, fenceConns)) BuildBoxGhost(plan.Candidate, colour);
                if (!plan.Ok) {
                    foreach (var id in plan.ColliderIds) {
                        BuildModuleOutline(id, RefusalOutlineMaterial(), owned);
                    }
                }
                lastGhostKey = ghostKey;
                lastGhostIndex = index;
                lastGhostRevision = revision;
                StationEditSession.Ghost = Summary("module");
            } finally {
                ReleaseSignBindings(previousBindings);
                ReleaseCalligraphyBindings(previousCalligraphy);
            }
        }

        /// <summary>
        /// Draw a **dragged module or fence run** without emitting full 1×1×1 blue cell cubes:
        /// * Add runs draw only translucent 3D models (or live-composed, sealed fence runs plus
        ///   re-composed adjacent committed fences), red markers ONLY on blocked cells, red
        ///   outlines around blocking pieces, and the flat floor cursor ring (omitted on wall and
        ///   ceiling mounts).
        /// * Remove runs highlight the targeted placed modules in red (surface overlay + outline).
        /// </summary>
        public void ShowModuleRun(
            StationModuleRunPlan runPlan,
            StationCellKey cursorFloor,
            bool showCursor,
            bool overLimit = false,
            IReadOnlyList<StationCellKey> overLimitCells = null) {
            var previousBindings = DetachSignBindings();
            var previousCalligraphy = DetachCalligraphyBindings();
            try {
                ClearGhostObjects();
                ClearCells();
                if (!bound || runPlan == null) return;
                int runAxis = StationToolSelection.BuildAxis;
                if (overLimit) {
                    var red = CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f));
                    if (overLimitCells != null) {
                        int limit = Math.Min(overLimitCells.Count, 256);
                        for (int i = 0; i < limit; i++) {
                            BuildOrientedCellGhost(overLimitCells[i], StationCellShape.Full, runAxis, red, cellOwned);
                        }
                    }
                    if (showCursor) BuildCursorRing(cursorFloor, false, runAxis);
                    StationEditSession.Ghost = Summary("modules");
                    return;
                }
                if (string.Equals(runPlan.Kind, "remove", StringComparison.Ordinal)) {
                    var seen = new HashSet<string>(StringComparer.Ordinal);
                    for (int i = 0; i < runPlan.RemoveIds.Count; i++) {
                        var id = runPlan.RemoveIds[i];
                        if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
                        BuildModuleRemoveHighlight(id, owned);
                    }
                    if (showCursor) BuildCursorRing(cursorFloor, false);
                    StationEditSession.Ghost = Summary("modules");
                    return;
                }

                var okColour = new Color(0.09f, 0.55f, 1f, 0.55f);
                List<ModuleFacts> previewFences = null;
                for (int i = 0; i < runPlan.Accepted.Count; i++) {
                    var draft = runPlan.Accepted[i];
                    if (IsFenceDraft(draft)) {
                        previewFences ??= new List<ModuleFacts>(runPlan.Accepted.Count);
                        previewFences.Add(StationModulePlacement.ToRecord(draft).Facts);
                    }
                }
                StationFenceConnections mergedFences = null;
                if (previewFences != null && previewFences.Count > 0) {
                    mergedFences = StationFenceConnections.ForDocument(index.Document).WithPreviewFences(previewFences);
                    RebuildAdjacentFencesForPreview(previewFences, mergedFences);
                }

                for (int i = 0; i < runPlan.Accepted.Count; i++) {
                    var draft = runPlan.Accepted[i];
                    if (draft == null) continue;
                    if (!TryBuildPrefabGhost(draft, okColour, mergedFences)) BuildBoxGhost(draft, okColour);
                }

                if (runPlan.Blocked.Count > 0) {
                    var red = CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f));
                    for (int i = 0; i < runPlan.Blocked.Count; i++) {
                        BuildOrientedCellGhost(runPlan.Blocked[i], StationCellShape.Full, runAxis, red, cellOwned);
                    }
                }
                for (int i = 0; i < runPlan.ColliderIds.Count; i++) {
                    BuildModuleOutline(runPlan.ColliderIds[i], RefusalOutlineMaterial(), cellOwned);
                }
                if (showCursor) {
                    bool cursorOk = runPlan.Blocked.Count == 0 && runPlan.Accepted.Count > 0;
                    BuildCursorRing(cursorFloor, cursorOk, runAxis);
                }
                StationEditSession.Ghost = Summary("modules");
            } finally {
                ReleaseSignBindings(previousBindings);
                ReleaseCalligraphyBindings(previousCalligraphy);
            }
        }

        /// <summary>
        /// Highlight placed modules targeted for deletion using the single shared removal style
        /// (translucent red surface overlay + padded red wireframe bounding box, with no floor
        /// cursor square underneath) used by right-click removal.
        /// </summary>
        public void ShowModuleRemove(IReadOnlyList<string> moduleIds, string summaryKind = "modules") {
            var previousBindings = DetachSignBindings();
            var previousCalligraphy = DetachCalligraphyBindings();
            try {
                ClearGhostObjects();
                ClearCells();
                if (!bound || moduleIds == null) return;
                var seen = new HashSet<string>(StringComparer.Ordinal);
                for (int i = 0; i < moduleIds.Count; i++) {
                    var id = moduleIds[i];
                    if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
                    BuildModuleRemoveHighlight(id, owned);
                }
                StationEditSession.Ghost = Summary(summaryKind);
            } finally {
                ReleaseSignBindings(previousBindings);
                ReleaseCalligraphyBindings(previousCalligraphy);
            }
        }

        /// <summary>
        /// Highlight a document-space sub-region targeted for deletion (such as one split segment
        /// of a multi-segment road) with the same translucent red fill and padded red wireframe box.
        /// </summary>
        public void ShowBoxRemove(StationBox documentBox, string summaryKind = "modules") {
            var previousBindings = DetachSignBindings();
            var previousCalligraphy = DetachCalligraphyBindings();
            try {
                ClearGhostObjects();
                ClearCells();
                if (!bound || documentBox.IsEmpty) return;
                if (TryObbFromDocumentBox(documentBox, out var obbCenter, out var obbSize, out var obbRot)) {
                    BuildOrientedBox(obbCenter, obbSize, obbRot, RemoveFillMaterial(), owned);
                    var paddedSize = obbSize + Vector3.one * (SelectionPad * 2f);
                    BuildOrientedLineBox(obbCenter, paddedSize, obbRot, RefusalOutlineMaterial(), owned);
                } else {
                    var worldBox = WorldFromDocument(documentBox);
                    BuildBox(worldBox, RemoveFillMaterial(), owned);
                    var padded = worldBox;
                    padded.Expand(SelectionPad * 2f);
                    BuildLineBox(padded, RefusalOutlineMaterial(), owned);
                }
                StationEditSession.Ghost = Summary(summaryKind);
            } finally {
                ReleaseSignBindings(previousBindings);
                ReleaseCalligraphyBindings(previousCalligraphy);
            }
        }

        /// <summary>
        /// Draw a **batch** of planned pieces (plan 28 §3): the roof tile/bay gestures preview
        /// every piece the release would lay — or lift — with the piece's own dimensions, and
        /// the refused ones in the shared red. The whole batch owns the ghost layer and the
        /// cell layer is cleared, so one gesture draws one thing.
        /// </summary>
        public void ShowModules(IReadOnlyList<StationPlacementPlan> accepted, IReadOnlyList<StationPlacementPlan> refused = null) {
            if (!bound) {
                if (owned.Count > 0 || cellOwned.Count > 0 || lastGhostKey != null) {
                    var staleBindings = DetachSignBindings();
                    var staleCalligraphy = DetachCalligraphyBindings();
                    try {
                        ClearGhostObjects();
                        ClearCells();
                    } finally {
                        ReleaseSignBindings(staleBindings);
                        ReleaseCalligraphyBindings(staleCalligraphy);
                    }
                }
                return;
            }
            int revision = CurrentDocumentRevision();
            bool thinRoofBatch = IsThinRoofBatch(accepted, refused);
            string ghostKey = thinRoofBatch ? BuildThinRoofBatchKey(accepted, refused) : BuildModulesKey(accepted, refused);
            bool hasActiveBatch = (surfaceFillBatch != null && surfaceFillBatch.activeSelf) ||
                (surfaceRefusedBatch != null && surfaceRefusedBatch.activeSelf);
            if ((owned.Count > 0 || hasActiveBatch) && cellOwned.Count == 0 &&
                ReferenceEquals(index, lastGhostIndex) && revision == lastGhostRevision &&
                string.Equals(ghostKey, lastGhostKey, StringComparison.Ordinal)) {
                StationEditSession.Ghost = Summary("modules");
                return;
            }
            var previousBindings = DetachSignBindings();
            var previousCalligraphy = DetachCalligraphyBindings();
            try {
                ClearGhostObjects();
                ClearCells();
                var ok = new Color(0.09f, 0.55f, 1f, 0.55f);
                var bad = new Color(1f, 0.27f, 0.2f, 0.55f);
                if (thinRoofBatch) {
                    ShowThinRoofBatch(accepted, refused, ok, bad);
                } else {
                    if (accepted != null) {
                        foreach (var plan in accepted) {
                            if (plan?.Candidate == null) continue;
                            if (!TryBuildPrefabGhost(plan.Candidate, ok)) BuildBoxGhost(plan.Candidate, ok);
                        }
                    }
                    if (refused != null) {
                        foreach (var plan in refused) {
                            if (plan?.Candidate == null) continue;
                            if (!TryBuildPrefabGhost(plan.Candidate, bad)) BuildBoxGhost(plan.Candidate, bad);
                            // The pieces in the way are boxed beside it, so a refusal names its blocker.
                            foreach (var id in plan.ColliderIds) {
                                BuildModuleOutline(id, RefusalOutlineMaterial(), owned);
                            }
                        }
                    }
                }
                bool anyDrawn = owned.Count > 0 ||
                    (surfaceFillBatch != null && surfaceFillBatch.activeSelf) ||
                    (surfaceRefusedBatch != null && surfaceRefusedBatch.activeSelf);
                if (anyDrawn) {
                    lastGhostKey = ghostKey;
                    lastGhostIndex = index;
                    lastGhostRevision = revision;
                }
                StationEditSession.Ghost = Summary("modules");
            } finally {
                ReleaseSignBindings(previousBindings);
                ReleaseCalligraphyBindings(previousCalligraphy);
            }
        }

        /// <summary>Drop the ghost; the carried piece (if any) stays hidden.</summary>
        public void ClearGhost() {
            ReleaseSignBindings(DetachSignBindings());
            ReleaseCalligraphyBindings(DetachCalligraphyBindings());
            ClearGhostObjects();
        }

        void ClearGhostObjects() {
            lastGhostKey = null;
            lastGhostIndex = null;
            lastGhostRevision = int.MinValue;
            RestorePreviewHidden();
            previewSigns.Clear();
            ClearLayer(owned);
            for (int i = 0; i < previewMeshes.Count; i++) Destroy(previewMeshes[i]);
            previewMeshes.Clear();
            StationEditSession.Ghost = null;
        }

        static int CurrentDocumentRevision() {
            var host = StationEditHost.Host != null
                ? StationEditHost.Host
                : StationGameHost.ResolveActive();
            return host != null ? host.CurrentRevision : -1;
        }

        string BuildShowKey(StationPlacementPlan plan) {
            var sb = new System.Text.StringBuilder(160);
            sb.Append("single|").Append(carriedId ?? "").Append('|').Append(index?.Document?.City ?? "").Append('|');
            if (string.Equals(plan?.Candidate?.Type, "calligraphy", StringComparison.Ordinal)) {
                sb.Append("N:").Append(index?.Document?.Name ?? "").Append('|')
                  .Append(index?.Document?.NameEn ?? "").Append('|');
            }
            if (string.Equals(plan?.Candidate?.Type, "floor-mark", StringComparison.Ordinal) &&
                plan.Candidate.Config != null &&
                plan.Candidate.Config.TryGetValue("variant", out var fmVariant) &&
                string.Equals(fmVariant, "direction", StringComparison.Ordinal)) {
                plan.Candidate.Config.TryGetValue("line", out var fmLine);
                sb.Append("FM:").Append(Views.StationFloorMarkArtwork.ResolveLine(fmLine, index?.Document?.Lines).ContentKey).Append('|');
            }
            AppendPlanKey(sb, plan);
            return sb.ToString();
        }

        static bool IsThinRoofCandidate(StationEditDraft c) =>
            c != null && string.Equals(c.Type, "roof", StringComparison.Ordinal) &&
            !StationRoofRules.IsVariant(c.Text("variant")) && c.Width <= 1 && c.Depth <= 1;

        static bool IsThinRoofBatch(IReadOnlyList<StationPlacementPlan> accepted, IReadOnlyList<StationPlacementPlan> refused) {
            int total = (accepted?.Count ?? 0) + (refused?.Count ?? 0);
            if (total <= 1) return false;
            if (accepted != null) {
                for (int i = 0; i < accepted.Count; i++) {
                    if (!IsThinRoofCandidate(accepted[i]?.Candidate)) return false;
                }
            }
            if (refused != null) {
                for (int i = 0; i < refused.Count; i++) {
                    if (!IsThinRoofCandidate(refused[i]?.Candidate)) return false;
                }
            }
            return true;
        }

        string BuildThinRoofBatchKey(IReadOnlyList<StationPlacementPlan> accepted, IReadOnlyList<StationPlacementPlan> refused) {
            uint ha = 2166136261u, hr = 2166136261u;
            string snap = "";
            if (accepted != null) {
                for (int i = 0; i < accepted.Count; i++) {
                    var c = accepted[i]?.Candidate;
                    if (c == null) continue;
                    if (snap.Length == 0) snap = c.Text("plateSnap");
                    ha = unchecked((ha ^ (uint)(c.X + 4096)) * 16777619u);
                    ha = unchecked((ha ^ (uint)(c.Y + 4096)) * 16777619u);
                    ha = unchecked((ha ^ (uint)(c.Z + 4096)) * 16777619u);
                }
            }
            if (refused != null) {
                for (int i = 0; i < refused.Count; i++) {
                    var c = refused[i]?.Candidate;
                    if (c == null) continue;
                    if (snap.Length == 0) snap = c.Text("plateSnap");
                    hr = unchecked((hr ^ (uint)(c.X + 4096)) * 16777619u);
                    hr = unchecked((hr ^ (uint)(c.Y + 4096)) * 16777619u);
                    hr = unchecked((hr ^ (uint)(c.Z + 4096)) * 16777619u);
                }
            }
            return $"thin-roof-batch|{snap}|{accepted?.Count ?? 0}:{ha}|{refused?.Count ?? 0}:{hr}";
        }

        static void AppendThinRoofSlab(List<Vector3> verts, List<int> tris, StationEditDraft c) {
            string snap = c.Text("plateSnap");
            float z0;
            if (string.Equals(snap, "lower", StringComparison.Ordinal)) z0 = c.Z;
            else if (string.Equals(snap, "upper", StringComparison.Ordinal)) z0 = c.Z + 0.75f;
            else z0 = c.Z + 6.0f;
            var size = new Vector3(1f, 0.25f, 1f);
            if (c.Axis != 0) {
                Metro.Sim.StationBlockAxis.OrientedCellCenter(c.X, c.Y, c.Axis, out double cx, out double cy);
                var center = new Vector3((float)cx, z0 + 0.125f, (float)cy);
                var rot = Quaternion.Euler(0f, -c.Axis, 0f);
                int vStart = verts.Count;
                BoxFaces.AppendAxisAligned(verts, tris, Vector3.zero, size);
                for (int i = vStart; i < verts.Count; i++) verts[i] = center + rot * verts[i];
                return;
            }
            var axisCenter = new Vector3(c.X + 0.5f, z0 + 0.125f, c.Y + 0.5f);
            BoxFaces.AppendAxisAligned(verts, tris, axisCenter, size);
        }

        void ShowThinRoofBatch(IReadOnlyList<StationPlacementPlan> accepted, IReadOnlyList<StationPlacementPlan> refused,
            Color ok, Color bad) {
            if (accepted != null && accepted.Count > 0) {
                surfaceFillVerts.Clear();
                surfaceFillTris.Clear();
                for (int i = 0; i < accepted.Count; i++) {
                    var c = accepted[i]?.Candidate;
                    if (c != null) AppendThinRoofSlab(surfaceFillVerts, surfaceFillTris, c);
                }
                if (surfaceFillTris.Count > 0) {
                    UploadSurfaceBatch(ref surfaceFillBatch, ref surfaceFillMesh, "surface fill batch",
                        surfaceFillVerts, surfaceFillTris, MeshTopology.Triangles, CellMaterial(true, ok));
                }
            }
            if (refused != null && refused.Count > 0) {
                surfaceRefusedVerts.Clear();
                surfaceRefusedTris.Clear();
                HashSet<string> boxedBlockers = null;
                for (int i = 0; i < refused.Count; i++) {
                    var plan = refused[i];
                    if (plan?.Candidate != null) AppendThinRoofSlab(surfaceRefusedVerts, surfaceRefusedTris, plan.Candidate);
                    if (plan?.ColliderIds != null && plan.ColliderIds.Count > 0) {
                        boxedBlockers ??= new HashSet<string>(StringComparer.Ordinal);
                        for (int j = 0; j < plan.ColliderIds.Count; j++) {
                            var id = plan.ColliderIds[j];
                            if (!boxedBlockers.Add(id)) continue;
                            BuildModuleOutline(id, RefusalOutlineMaterial(), owned);
                        }
                    }
                }
                if (surfaceRefusedTris.Count > 0) {
                    UploadSurfaceBatch(ref surfaceRefusedBatch, ref surfaceRefusedMesh, "surface refused batch",
                        surfaceRefusedVerts, surfaceRefusedTris, MeshTopology.Triangles, CellMaterial(false, bad));
                }
            }
        }

        string BuildModulesKey(IReadOnlyList<StationPlacementPlan> accepted, IReadOnlyList<StationPlacementPlan> refused) {
            var sb = new System.Text.StringBuilder(256);
            sb.Append("modules|").Append(carriedId ?? "").Append('|').Append(index?.Document?.City ?? "")
              .Append('|').Append(index?.Document?.Name ?? "").Append('|').Append(index?.Document?.NameEn ?? "")
              .Append("|A:");
            if (accepted != null) {
                for (int i = 0; i < accepted.Count; i++) {
                    AppendPlanKey(sb, accepted[i]);
                    sb.Append(';');
                }
            }
            sb.Append("|R:");
            if (refused != null) {
                for (int i = 0; i < refused.Count; i++) {
                    AppendPlanKey(sb, refused[i]);
                    sb.Append(';');
                }
            }
            return sb.ToString();
        }

        static void AppendPlanKey(System.Text.StringBuilder sb, StationPlacementPlan plan) {
            if (plan?.Candidate == null) { sb.Append("null"); return; }
            var c = plan.Candidate;
            var inv = System.Globalization.CultureInfo.InvariantCulture;
            sb.Append(plan.Ok ? '1' : '0').Append('|')
              .Append(plan.Reason ?? "").Append('|')
              .Append(c.Id ?? "").Append('|')
              .Append(c.Type ?? "").Append('|')
              .Append(c.X).Append(',').Append(c.Y).Append(',').Append((c.ExactZ ?? c.Z).ToString("R", inv)).Append('|')
              .Append(c.Width).Append('x').Append(c.Depth).Append('x').Append(c.Height).Append('|')
              .Append(c.PanelHeight.ToString("R", inv)).Append('|')
              .Append(c.OffsetX.ToString("R", inv)).Append(',').Append(c.OffsetY.ToString("R", inv)).Append('|')
              .Append(c.Rotation).Append('|')
              .Append(c.CeilingAnchored ? '1' : '0');
            if (c.From.HasValue) {
                var f = c.From.Value;
                sb.Append("|F:").Append(f.X.ToString("R", inv)).Append(',')
                  .Append(f.Y.ToString("R", inv)).Append(',').Append(f.Z.ToString("R", inv));
            }
            if (c.To.HasValue) {
                var t = c.To.Value;
                sb.Append("|T:").Append(t.X.ToString("R", inv)).Append(',')
                  .Append(t.Y.ToString("R", inv)).Append(',').Append(t.Z.ToString("R", inv));
            }
            if (string.Equals(c.Type, "sign", StringComparison.Ordinal)) {
                sb.Append("|L:").Append(StationSignSignage.Locale ?? "");
            }
            if (c.Config != null && c.Config.Count > 0) {
                var keys = new List<string>(c.Config.Keys);
                keys.Sort(StringComparer.Ordinal);
                sb.Append("|C:");
                for (int i = 0; i < keys.Count; i++) {
                    string k = keys[i];
                    sb.Append(k).Append('=').Append(c.Config[k] ?? "").Append(',');
                }
            }
            if (plan.ColliderIds != null && plan.ColliderIds.Count > 0) {
                sb.Append("|B:");
                for (int i = 0; i < plan.ColliderIds.Count; i++) {
                    sb.Append(plan.ColliderIds[i] ?? "").Append(',');
                }
            }
        }

        void TrackOwnedMeshes(GameObject root, List<GameObject> into = null) {
            if (root == null) return;
            var sink = ReferenceEquals(into, cellOwned) ? cellPreviewMeshes : previewMeshes;
            foreach (var filter in root.GetComponentsInChildren<MeshFilter>(true)) {
                if (filter != null && filter.sharedMesh != null) sink.Add(filter.sharedMesh);
            }
        }

        void TrackOwnedMeshes(List<Mesh> meshes, List<GameObject> into = null) {
            if (meshes == null || meshes.Count == 0) return;
            var sink = ReferenceEquals(into, cellOwned) ? cellPreviewMeshes : previewMeshes;
            for (int i = 0; i < meshes.Count; i++) {
                if (meshes[i] != null) sink.Add(meshes[i]);
            }
        }

        void RestorePreviewHidden() {
            for (int i = 0; i < previewHidden.Count; i++) {
                var entry = previewHidden[i];
                if (entry.View != null) entry.View.SetActive(entry.Active);
            }
            previewHidden.Clear();
            for (int i = 0; i < previewHiddenInstanced.Count; i++) {
                var entry = previewHiddenInstanced[i];
                if (entry.Batch != null) entry.Batch.UnhideSource(entry.SourceIndex);
            }
            previewHiddenInstanced.Clear();
        }

        void HidePreviewModule(StationWorldView world, string moduleId) {
            if (world == null || string.IsNullOrEmpty(moduleId)) return;
            foreach (var record in world.Records) {
                if (record?.View == null) continue;
                if (string.Equals(record.ModuleId, moduleId, StringComparison.Ordinal)) {
                    previewHidden.Add(new Restorable { View = record.View, Active = record.View.activeSelf });
                    record.View.SetActive(false);
                } else if (record.SourceIds != null && record.SourceIds.Length > 0) {
                    int sourceIndex = Array.IndexOf(record.SourceIds, moduleId);
                    if (sourceIndex < 0) continue;
                    var batches = record.View.GetComponentsInChildren<Views.StationInstancedSurfaceBatch>(true);
                    for (int b = 0; b < batches.Length; b++) {
                        var batch = batches[b];
                        if (batch == null) continue;
                        batch.HideSource(sourceIndex);
                        previewHiddenInstanced.Add(new RestorableInstanced(batch, sourceIndex));
                    }
                }
            }
        }

        static bool IsFenceDraft(StationEditDraft draft) =>
            draft != null && string.Equals(draft.Type, "fence", StringComparison.Ordinal);

        static bool IsComposableFenceDraft(StationEditDraft draft) =>
            IsFenceDraft(draft) && !OutdoorModuleViews.IsNoiseBarrier(draft.Text("variant"));

        /// <summary>
        /// Live-recompose committed fences immediately adjacent to the previewed fence run so
        /// existing run ends drop their caps and form clean corners before release (`GhostSystem.setFencePreview`).
        /// Ordinary fences only update adjacent ordinary fences; sound barriers only update adjacent
        /// collinear sound barriers standing on the same block edge.
        /// Originals are hidden only for the lifetime of the preview and restored on cancel/commit.
        /// </summary>
        void RebuildAdjacentFencesForPreview(IReadOnlyList<ModuleFacts> previewFences, StationFenceConnections merged) {
            if (index == null || previewFences == null || previewFences.Count == 0 || merged == null) return;
            var world = CurrentWorld();
            if (world == null || world.Catalogue == null) return;
            var baseConns = StationFenceConnections.ForDocument(index.Document);
            var seen = new HashSet<string>(StringComparer.Ordinal);
            int[,] steps = { { 1, 0 }, { -1, 0 }, { 0, 1 }, { 0, -1 } };

            void RebuildOneAdjacent(ModuleFacts adj, bool adjIsBarrier) {
                if (adj == null || string.IsNullOrEmpty(adj.Id)) return;
                if (!seen.Add(adj.Id)) return;
                if (string.Equals(adj.Id, carriedId, StringComparison.Ordinal)) return;
                var key = OutdoorModuleViews.ExpectedKey("fence", adj.Config.Text("variant")) ?? OutdoorModuleViews.GlassFenceKey;
                if (!world.Catalogue.TryGet(key, out var entry) || entry.prefab == null) return;
                HidePreviewModule(world, adj.Id);
                var holder = new GameObject("preview adj fence " + adj.Id);
                holder.transform.SetParent(transform, false);
                var pos = ModulePlacement.Position(adj, entry);
                pos.y += StationOutdoorSurfaceLift.ForIndex(index).LiftOf(adj);
                holder.transform.SetPositionAndRotation(pos, ModulePlacement.Rotation(adj));
                var req = new OutdoorModuleRequest {
                    ModuleId = adj.Id,
                    Type = "fence",
                    ViewKey = key,
                    Variant = adj.Config.Text("variant"),
                    X = adj.X, Y = adj.Y, Z = adj.Z,
                    Rotation = adj.Rotation,
                    Axis = adj.Axis,
                    Width = 1, Depth = 1,
                    Prefab = entry.prefab,
                    Catalogue = world.Catalogue,
                    Placement = OutdoorPlacement.ParentPlaced,
                    Neighbours = OutdoorModuleViews.Neighbours(adj, merged),
                };
                if (OutdoorModuleViews.TryBuild(req, holder.transform, null, out var built) && built.Instance != null) {
                    foreach (var r in built.Instance.GetComponentsInChildren<Renderer>(true)) {
                        if (r == null) continue;
                        r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        r.receiveShadows = false;
                    }
                    if (built.ComposedArms > 0 || (adjIsBarrier && req.Neighbours.HasBarrierCaps)) TrackOwnedMeshes(built.Instance);
                    owned.Add(holder);
                } else {
                    Destroy(holder);
                }
            }

            for (int i = 0; i < previewFences.Count; i++) {
                var pf = previewFences[i];
                bool pfIsBarrier = OutdoorModuleViews.IsNoiseBarrier(pf.Config.Text("variant"));
                string pfVariant = pfIsBarrier ? "" : StationFenceConnections.FenceSubVariant(pf.Config.Text("variant"));
                int pfAxis = pf.Axis;
                for (int s = 0; s < 4; s++) {
                    int nx, ny;
                    if (pfAxis != 0) {
                        Metro.Sim.StationBlockAxis.AxisStep(pf.X, pf.Y, pf.Z, pfAxis, steps[s, 0], steps[s, 1], out nx, out ny);
                    } else {
                        nx = pf.X + steps[s, 0];
                        ny = pf.Y + steps[s, 1];
                    }
                    var neighbours = baseConns.FencesAt(nx, ny, pf.Z);
                    for (int j = 0; j < neighbours.Count; j++) {
                        var adj = neighbours[j];
                        if (adj == null || string.IsNullOrEmpty(adj.Id)) continue;
                        bool adjIsBarrier = OutdoorModuleViews.IsNoiseBarrier(adj.Config.Text("variant"));
                        if (pfIsBarrier) {
                            if (!adjIsBarrier || !StationFenceConnections.IsNoiseBarrierAligned(pf, adj)) continue;
                        } else {
                            if (adjIsBarrier || adj.Axis != pfAxis) continue;
                            if (!string.Equals(StationFenceConnections.FenceSubVariant(adj.Config.Text("variant")), pfVariant, StringComparison.Ordinal)) continue;
                        }
                        RebuildOneAdjacent(adj, adjIsBarrier);
                    }
                }
                if (!pfIsBarrier) {
                    for (int dx = -2; dx <= 2; dx++) {
                        for (int dy = -2; dy <= 2; dy++) {
                            var neighbours = baseConns.FencesAt(pf.X + dx, pf.Y + dy, pf.Z);
                            for (int j = 0; j < neighbours.Count; j++) {
                                var adj = neighbours[j];
                                if (adj == null || string.IsNullOrEmpty(adj.Id) || adj.Axis == pfAxis) continue;
                                if (OutdoorModuleViews.IsNoiseBarrier(adj.Config.Text("variant"))) continue;
                                if (!string.Equals(StationFenceConnections.FenceSubVariant(adj.Config.Text("variant")), pfVariant, StringComparison.Ordinal)) continue;
                                RebuildOneAdjacent(adj, false);
                            }
                        }
                    }
                }
            }
        }

        List<StationSignViewBinding> DetachSignBindings() {
            if (signBindings.Count == 0) return null;
            var detached = new List<StationSignViewBinding>(signBindings);
            signBindings.Clear();
            return detached;
        }

        static void ReleaseSignBindings(List<StationSignViewBinding> bindings) {
            if (bindings == null) return;
            for (int i = 0; i < bindings.Count; i++) {
                try { bindings[i]?.Dispose(); } catch (Exception) { }
            }
            bindings.Clear();
        }

        List<Views.StationCalligraphyArtwork.PreviewBinding> DetachCalligraphyBindings() {
            if (calligraphyBindings.Count == 0) return null;
            var detached = new List<Views.StationCalligraphyArtwork.PreviewBinding>(calligraphyBindings);
            calligraphyBindings.Clear();
            return detached;
        }

        static void ReleaseCalligraphyBindings(List<Views.StationCalligraphyArtwork.PreviewBinding> bindings) {
            if (bindings == null) return;
            for (int i = 0; i < bindings.Count; i++) {
                try { bindings[i]?.Dispose(); } catch (Exception) { }
            }
            bindings.Clear();
        }

        void ReleaseFallbackCalligraphyScope() {
            if (fallbackCalligraphyScope == null) return;
            try { Views.StationCalligraphyArtwork.ReleaseScope(fallbackCalligraphyScope); } catch (Exception) { }
            fallbackCalligraphyScope = null;
        }

        Views.StationCalligraphyArtwork.Scope ResolveCalligraphyScope(StationWorldView world) {
            var scope = Views.StationDisplayModuleRenderer.Active?.EnsureCalligraphyScope(world);
            if (scope != null && scope.gameObject != null) return scope;
            var current = Views.StationCalligraphyArtwork.CurrentScope;
            if (current != null && current.gameObject != null && (world == null || current.World == world)) return current;
            if (fallbackCalligraphyScope == null || fallbackCalligraphyScope.gameObject == null) {
                fallbackCalligraphyScope = Views.StationCalligraphyArtwork.CreateScope(transform, world, world?.Font);
            }
            return fallbackCalligraphyScope;
        }

        /// <summary>
        /// The cell tool's ghost pass (plan 27 §3): accepted cells in the shared blue, refused
        /// ones red, the wall ring a floor patch would raise in a lighter blue, and every
        /// blocking piece boxed in red. A cut piece is drawn as the **thin** panel or the 45°
        /// wedge it will become, not as the whole block it shares a cell with, so the ghost is
        /// the piece the release lays. Overlays stay outside the pick registry: nothing here is
        /// a scene record, and no ray can hit it.
        /// </summary>
        public void ShowCells(StationCellPreview preview) {
            ClearCells();
            if (!bound || preview == null || !preview.HasPlan) return;
            var shape = preview.Check.Shape;
            // A removal gesture draws what it would take away, in the reference's own red
            // (`setGhost(..., 'remove')`), while an add keeps the shared blue: those cells are
            // exactly what the release will lay (`checkBlockCells`'s two lists).
            bool removing = string.Equals(preview.Kind, "erase", StringComparison.Ordinal) ||
                            string.Equals(preview.Kind, "delete", StringComparison.Ordinal);
            var okColour = removing
                ? new Color(1f, 0.36f, 0.24f, 0.36f)
                : new Color(0.09f, 0.55f, 1f, 0.34f);
            var ring = new HashSet<StationCellKey>(preview.AutoWalls);
            int previewAxis = preview.BuildAxis;
            if (preview.ShapedTiles.Count > 0) {
                var mat = removing
                    ? (eraseMaterial ??= CreateUnlitTransparent("edit erase surfaces", new Color(1f, 0.36f, 0.24f, 0.36f)))
                    : CellMaterial(true, okColour);
                BuildShapedPlanBatch(preview.ShapedTiles, mat, removing ? "partial erase batch" : "shaped preview batch");
                if (removing) {
                    var shapedKeys = new HashSet<StationCellKey>();
                    for (int si = 0; si < preview.ShapedTiles.Count; si++) shapedKeys.Add(preview.ShapedTiles[si].Key);
                    var srcList = preview.RemovedCells.Count > 0 ? preview.RemovedCells : preview.Check.Accepted;
                    var rest = new List<StationCellKey>();
                    for (int ri = 0; ri < srcList.Count; ri++) {
                        if (!shapedKeys.Contains(srcList[ri])) rest.Add(srcList[ri]);
                    }
                    if (rest.Count > 0) BuildEraseBatch(rest, mat);
                }
            } else {
                if (removing || preview.RemovedCells.Count > 0) {
                    if (eraseMaterial == null)
                        eraseMaterial = CreateUnlitTransparent("edit erase surfaces", new Color(1f, 0.36f, 0.24f, 0.36f));
                    BuildEraseBatch(preview.RemovedCells.Count > 0 ? preview.RemovedCells : preview.Check.Accepted, eraseMaterial);
                }
                foreach (var cell in preview.Check.Accepted) {
                    if (removing) continue;
                    if (ring.Contains(cell)) {
                        BuildOrientedCellGhost(cell, StationCellShape.Full, previewAxis, RingMaterial(), cellOwned);
                        continue;
                    }
                    BuildOrientedCellGhost(cell, PreviewCutShapeForCell(cell, shape), previewAxis, CellMaterial(!removing, okColour), cellOwned);
                }
                foreach (var cell in preview.AutoWalls) {
                    if (preview.Check.Accepted.Contains(cell)) continue;
                    BuildOrientedCellGhost(cell, StationCellShape.Full, previewAxis, RingMaterial(), cellOwned);
                }
            }
            foreach (var cell in preview.Check.Blocked) {
                BuildOrientedCellGhost(cell, shape, previewAxis, CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f)), cellOwned);
            }
            foreach (var id in preview.Check.ColliderIds) {
                BuildModuleOutline(id, RefusalOutlineMaterial(), cellOwned);
            }
            // A delete/erase gesture's pending pieces: the exact same red surface overlay +
            // padded red wireframe bounding box used by right-click module removal. When a
            // multi-storey lift delete targets an outer extension interval, highlight only that
            // extension segment instead of the entire shaft (`DeleteTool.ts:liftExtensionPreview`).
            if (preview.ModuleIds.Count > 0) {
                var seen = new HashSet<string>(StringComparer.Ordinal);
                for (int i = 0; i < preview.ModuleIds.Count; i++) {
                    var id = preview.ModuleIds[i];
                    if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
                    if (preview.LiftTrimDraft != null &&
                        string.Equals(id, preview.LiftTrimModuleId, StringComparison.Ordinal)) {
                        BuildLiftTrimRemoveHighlight(preview.LiftTrimDraft, cellOwned);
                        continue;
                    }
                    BuildModuleRemoveHighlight(id, cellOwned);
                }
            }
            // The reference's pointer ring (`grid.setCursor`): one flat square outline on the
            // cell under the pointer, cyan when the release would take it and red when not.
            // Omitted when removing placed modules alone (matching right-click module removal
            // and `DeleteTool.ts:scene.setCursor(null)`), so no floor square sits under the piece.
            bool hasCellTargets = preview.RemovedCells.Count > 0 ||
                                  preview.ShapedTiles.Count > 0 ||
                                  preview.Check.Accepted.Count > 0 ||
                                  preview.Check.Blocked.Count > 0 ||
                                  preview.AutoWalls.Count > 0;
            if (!(removing && preview.ModuleIds.Count > 0 && !hasCellTargets)) {
                bool cursorOk = !preview.OverLimit && !removing && preview.Check.Blocked.Count == 0 &&
                                (preview.Check.Accepted.Count > 0 || preview.Check.Ignored.Count > 0 || preview.ShapedTiles.Count > 0);
                BuildCursorRing(preview.Cursor, cursorOk, previewAxis, preview.MatchCursorShape || removing, preview.CursorShape);
            }
            StationEditSession.Ghost = Summary("cells");
        }

        void BuildShapedPlanBatch(IReadOnlyList<StationCellPlanDraft> tiles, Material material, string name) {
            if (tiles == null || tiles.Count == 0) return;
            var verts = new List<Vector3>(tiles.Count * 24);
            var tris = new List<int>(tiles.Count * 36);
            for (int i = 0; i < tiles.Count; i++) {
                var tile = tiles[i];
                if (tile == null) continue;
                var shape = StationCellRules.ShapeOf(tile.Tags);
                if (tile.HasPlan) {
                    if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                        StationPlanFaces.EmitWedgeFaces(tile.Key.X, tile.Key.Y, tile.Key.Z, tile.Plan, shape.Triangle, shape.Side,
                            (f, a, b, c, n, s) => {
                                int k = verts.Count;
                                verts.Add(StationCoordinates.Point(new Vector3((float)a.X, (float)a.Y, (float)a.Z)));
                                verts.Add(StationCoordinates.Point(new Vector3((float)b.X, (float)b.Y, (float)b.Z)));
                                verts.Add(StationCoordinates.Point(new Vector3((float)c.X, (float)c.Y, (float)c.Z)));
                                tris.Add(k); tris.Add(k + 2); tris.Add(k + 1);
                            });
                    } else {
                        StationPlanFaces.EmitFaces(tile, (f, a, b, c, n, s) => {
                            int k = verts.Count;
                            verts.Add(StationCoordinates.Point(new Vector3((float)a.X, (float)a.Y, (float)a.Z)));
                            verts.Add(StationCoordinates.Point(new Vector3((float)b.X, (float)b.Y, (float)b.Z)));
                            verts.Add(StationCoordinates.Point(new Vector3((float)c.X, (float)c.Y, (float)c.Z)));
                            tris.Add(k); tris.Add(k + 2); tris.Add(k + 1);
                        });
                    }
                } else {
                    var b = CellBounds(tile.Key, shape.IsFull ? StationCellShape.Full : shape);
                    BoxFaces.AppendAxisAligned(verts, tris, b.center, b.size);
                }
            }
            if (tris.Count == 0) return;
            var mesh = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(verts);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            AttachBatchedFaceMesh(name, mesh, material);
        }

        /// <summary>
        /// Draw the 1 m grid cell cursor ring into its own layer so <c>隐藏界面</c> hides only
        /// the grid cursor ring (matching Web's <c>GridSystem.setCursor</c>) without suppressing
        /// build ghosts.
        /// </summary>
        void BuildCursorRing(StationCellKey cell, bool ok, int buildAxis = 0, bool matchShape = false,
            StationCellPlanDraft explicitShape = null) {
            if (IsUiHidden()) return;
            var mat = CursorMaterial(ok);
            if (explicitShape != null && explicitShape.HasPlan) {
                BuildPlanCursorRing(explicitShape.Key.X, explicitShape.Key.Y, explicitShape.Key.Z, explicitShape.Plan, explicitShape.Patches, mat);
                return;
            }
            if (matchShape && index?.PlanIndex != null && index.PlanIndex.TryGetPlanCell(cell, out var planCell) && planCell.HasPlan) {
                BuildPlanCursorRing(planCell.X, planCell.Y, planCell.Z, planCell.Plan, planCell.Patches, mat);
                return;
            }
            int axis = buildAxis != 0 ? buildAxis : (!matchShape ? StationToolSelection.BuildAxis : 0);
            if (axis != 0 && !matchShape) {
                Metro.Sim.StationBlockAxis.OrientedCellCenter(cell.X, cell.Y, axis, out double cx, out double cy);
                var pos = StationCoordinates.Point(new Vector3((float)cx, (float)cy, cell.Z + 1.02f));
                BuildOrientedLineBox(pos, new Vector3(1f, 0.001f, 1f), Quaternion.Euler(0f, -axis, 0f), mat, cursorOwned);
                return;
            }
            BuildLineBox(CursorBounds(cell), mat, cursorOwned);
        }

        void BuildPlanCursorRing(int x, int y, int z, double[] plan, double[][] patches, Material material) {
            var polys = StationCellPlans.CellWorldPolygons(x, y, plan, patches, null);
            if (polys == null || polys.Length == 0) return;
            var verts = new List<Vector3>(polys.Length * 12);
            var indices = new List<int>(polys.Length * 12);
            float topZ = z + 1.02f;
            for (int p = 0; p < polys.Length; p++) {
                var poly = polys[p];
                if (poly == null || poly.Length < 3) continue;
                int baseIdx = verts.Count;
                for (int i = 0; i < poly.Length; i++) {
                    verts.Add(StationCoordinates.Point(new Vector3((float)poly[i].X, (float)poly[i].Y, topZ)));
                }
                for (int i = 0; i < poly.Length; i++) {
                    indices.Add(baseIdx + i);
                    indices.Add(baseIdx + ((i + 1) % poly.Length));
                }
            }
            if (indices.Count == 0) return;
            var mesh = new Mesh { name = "plan cursor ring" };
            mesh.SetVertices(verts);
            mesh.SetIndices(indices, MeshTopology.Lines, 0);
            mesh.RecalculateBounds();
            var go = new GameObject("plan cursor ring");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            cursorOwned.Add(go);
            cellPreviewMeshes.Add(mesh);
        }

        /// <summary>The pointer ring's own material: the web's `#6ee7ff` or its `#ff5d5d`.</summary>
        Material CursorMaterial(bool ok) {
            if (ok && cursorOkMaterial != null) return cursorOkMaterial;
            if (!ok && cursorBadMaterial != null) return cursorBadMaterial;
            var colour = ok ? new Color(0x6e / 255f, 0xe7 / 255f, 1f, 1f) : new Color(1f, 0x5d / 255f, 0x5d / 255f, 1f);
            var material = CreateUnlitTransparent(ok ? "edit cursor ring" : "edit cursor refusal", colour);
            if (ok) cursorOkMaterial = material; else cursorBadMaterial = material;
            return material;
        }

        /// <summary>A thin flat square outline on the aim cell's top face (`z + 1.02`).</summary>
        static Bounds CursorBounds(StationCellKey cell) {
            const double pad = 0.02;
            var a = StationCoordinates.Point(new Vector3(cell.X, cell.Y, cell.Z + 1f + (float)pad));
            var b = StationCoordinates.Point(new Vector3(cell.X + 1, cell.Y + 1, cell.Z + 1f + (float)pad));
            var min = Vector3.Min(a, b);
            var max = Vector3.Max(a, b);
            return new Bounds((min + max) * 0.5f, max - min);
        }

        /// <summary>Draw only the cyan/red pointer ring on one horizontal cell (e.g. empty work plane).</summary>
        public void ShowCursor(StationCellKey cell, bool ok = true) {
            ClearCells();
            if (!bound || IsUiHidden()) return;
            BuildCursorRing(cell, ok);
            StationEditSession.Ghost = Summary("cursor");
        }

        /// <summary>
        /// Highlight one solid block/wall cell itself (full block, half-wall, corner, compound
        /// cut, or 45° wedge) in the hover blue (`#168cff`) instead of drawing a flat horizontal
        /// cursor tile beside it.
        /// </summary>
        public void ShowCellHover(StationCellKey cell) {
            ClearCells();
            if (!bound) return;
            BuildEraseBatch(new[] { cell }, FillMaterial(true));
            StationEditSession.Ghost = Summary("cell-hover");
        }

        /// <summary>Drop the cell ghost (pointer leave, a tool change, a commit).</summary>
        void RestoreSurfacePreviewHidden() {
            for (int i = 0; i < surfacePreviewHidden.Count; i++) {
                var entry = surfacePreviewHidden[i];
                if (entry.View != null) entry.View.SetActive(entry.Active);
            }
            surfacePreviewHidden.Clear();
            for (int i = 0; i < surfacePreviewHiddenInstanced.Count; i++) {
                var entry = surfacePreviewHiddenInstanced[i];
                if (entry.Batch != null) entry.Batch.UnhideSources(entry.SourceIndices);
            }
            surfacePreviewHiddenInstanced.Clear();
        }

        void HideSurfacePreviewModules(StationWorldView world, IReadOnlyList<string> moduleIds) {
            if (world == null || moduleIds == null || moduleIds.Count == 0) return;
            var targets = new HashSet<string>(StringComparer.Ordinal);
            for (int i = 0; i < moduleIds.Count; i++) {
                var id = moduleIds[i];
                if (!string.IsNullOrEmpty(id)) targets.Add(id);
            }
            if (targets.Count == 0) return;
            foreach (var record in world.Records) {
                if (record?.View == null) continue;
                if (!string.IsNullOrEmpty(record.ModuleId) && targets.Contains(record.ModuleId)) {
                    surfacePreviewHidden.Add(new Restorable { View = record.View, Active = record.View.activeSelf });
                    record.View.SetActive(false);
                } else if (record.SourceIds != null && record.SourceIds.Length > 0) {
                    List<int> indices = null;
                    for (int s = 0; s < record.SourceIds.Length; s++) {
                        if (targets.Contains(record.SourceIds[s])) {
                            (indices ??= new List<int>()).Add(s);
                        }
                    }
                    if (indices == null) continue;
                    var batches = record.View.GetComponentsInChildren<Views.StationInstancedSurfaceBatch>(true);
                    for (int b = 0; b < batches.Length; b++) {
                        var batch = batches[b];
                        if (batch == null) continue;
                        batch.HideSources(indices);
                        surfacePreviewHiddenInstanced.Add((batch, indices));
                    }
                }
            }
        }

        public void ClearCells() {
            lastSurfacePreview = null;
            lastFacePreview = null;
            lastFacePreviewVersion = -1;
            surfaceEraseModuleIds.Clear();
            surfaceEraseBounds.Clear();
            RestoreSurfacePreviewHidden();
            if (eraseBatch != null) eraseBatch.SetActive(false);
            if (surfaceFillBatch != null) surfaceFillBatch.SetActive(false);
            if (surfaceOutlineBatch != null) surfaceOutlineBatch.SetActive(false);
            if (surfaceRefusedBatch != null) surfaceRefusedBatch.SetActive(false);
            ClearLayer(cellOwned);
            ClearLayer(cursorOwned);
            for (int i = 0; i < cellPreviewMeshes.Count; i++) Destroy(cellPreviewMeshes[i]);
            cellPreviewMeshes.Clear();
            StationEditSession.Ghost = null;
        }

        static int CountActiveBatch(GameObject batch, ref int count, ref int visible) {
            if (batch == null || !batch.activeSelf) return 0;
            count++;
            var r = batch.GetComponent<Renderer>();
            if (r != null && r.isVisible) visible++;
            return 1;
        }

        /// <summary>
        /// What the last draw really put on screen, for the verifier (plan 28 §5): the number of
        /// ghost objects built, how many of their renderers the render loop actually drew
        /// (`Renderer.isVisible` — the camera's own answer, not a plan array) and which layer
        /// owns them. A badge with `count = 0` is exactly the invisible-ghost defect this pins.
        /// </summary>
        public Newtonsoft.Json.Linq.JObject Summary(string kind) {
            int count = 0, visible = 0;
            CountLayer(cellOwned, ref count, ref visible);
            CountLayer(cursorOwned, ref count, ref visible);
            CountLayer(owned, ref count, ref visible);
            int activeBatches = 0;
            activeBatches += CountActiveBatch(eraseBatch, ref count, ref visible);
            activeBatches += CountActiveBatch(surfaceFillBatch, ref count, ref visible);
            activeBatches += CountActiveBatch(surfaceOutlineBatch, ref count, ref visible);
            activeBatches += CountActiveBatch(surfaceRefusedBatch, ref count, ref visible);
            return new Newtonsoft.Json.Linq.JObject {
                ["kind"] = kind ?? "",
                ["bound"] = bound,
                ["count"] = count,
                ["visible"] = visible,
                ["cells"] = cellOwned.Count + cursorOwned.Count + activeBatches,
                ["ghosts"] = owned.Count,
            };
        }

        static void CountLayer(List<GameObject> objects, ref int count, ref int visible) {
            for (int i = 0; i < objects.Count; i++) {
                var go = objects[i];
                if (go == null) continue;
                count++;
                var renderer = go.GetComponent<Renderer>();
                if (renderer != null) {
                    if (renderer.enabled && renderer.isVisible) visible++;
                    continue;
                }
                foreach (var child in go.GetComponentsInChildren<Renderer>(false)) {
                    if (child != null && child.enabled && child.isVisible) { visible++; break; }
                }
            }
        }

        /// <summary>
        /// The paint brush's face ghost (plan 27 §6): a thin quad on each face the release would
        /// paint, so the previewed surface is the painted one. It is the same `cellOwned` layer the
        /// cell tool uses, unlit and double-sided, and it never enters the pick registry.
        /// </summary>
        public void ShowFaces(StationPaintPreview preview) {
            if (preview != null && ReferenceEquals(lastFacePreview, preview) && lastFacePreviewVersion == preview.Version) {
                return;
            }
            ClearCells();
            if (!bound || preview == null || preview.Mode == "pick") return;
            lastFacePreview = preview;
            lastFacePreviewVersion = preview.Version;
            if (preview.TunnelId.Length > 0) {
                var trackMod = FindModule(preview.TunnelId);
                if (trackMod != null && string.Equals(trackMod.Type, "track", StringComparison.Ordinal) &&
                    !StationTunnelRules.IsRound(trackMod.Config) &&
                    (!Metro.Sim.StationBlockAxis.IsInteger(trackMod.ExactRotation) || trackMod.Diversion.HasValue)) {
                    var faceMat = PaintFaceMaterial(preview);
                    BuildTrackFaceHighlight(trackMod, preview.Mode == "volume" ? (StationFace?)null : preview.Face, faceMat);
                    StationEditSession.Ghost = Summary("faces");
                    return;
                }
                if (TryOrientedTrackPaintBox(preview.TunnelId, out var tCenter, out var tSize, out var tRot)) {
                    var faceMat = PaintFaceMaterial(preview);
                    if (preview.Mode == "volume") {
                        foreach (var f in new[] { StationFace.Top, StationFace.Bottom, StationFace.E, StationFace.W, StationFace.N, StationFace.S }) {
                            BuildOrientedBoxFace(tCenter, tSize, tRot, f, faceMat, cellOwned);
                        }
                    } else {
                        BuildOrientedBoxFace(tCenter, tSize, tRot, MapWorldFaceToLocal(preview.Face, tRot), faceMat, cellOwned);
                    }
                    StationEditSession.Ghost = Summary("faces");
                    return;
                }
            }
            if (preview.PillarId.Length > 0) {
                bool ok = preview.Mode != "erase";
                var colour = ok ? new Color(0.45f, 0.82f, 1f, 0.42f) : new Color(1f, 0.27f, 0.2f, 0.42f);
                var pillarMat = CellMaterial(ok, colour);
                var pillar = FindModule(preview.PillarId);
                if (pillar != null && Views.StationStructureModuleRenderer.TryBuildPreview(pillar.Facts, index, transform,
                        pillarMat, out var pillarGo, out var pillarMeshes)) {
                    TrackOwnedMeshes(pillarMeshes, cellOwned);
                    cellOwned.Add(pillarGo);
                    StationEditSession.Ghost = Summary("faces");
                    return;
                }
                if (TryOrientedSelectionBounds(CurrentWorld(), pillar, out var pCenter, out var pSize, out var pRot, pad: 0.005f)) {
                    BuildOrientedBox(pCenter, pSize, pRot, pillarMat, cellOwned);
                    StationEditSession.Ghost = Summary("faces");
                    return;
                }
            }
            if (preview.RoofIds.Count > 0) {
                var roofMat = PaintFaceMaterial(preview);
                var roofWorld = CurrentWorld();
                if (preview.RoofIds.Count == 1) {
                    if (TryOrientedSelectionBounds(roofWorld, FindModule(preview.RoofIds[0]), out var rCenter, out var rSize, out var rRot, pad: 0.005f)) {
                        BuildOrientedBox(rCenter, rSize, rRot, roofMat, cellOwned);
                    }
                } else {
                    var vertices = new List<Vector3>(preview.RoofIds.Count * 24);
                    var triangles = new List<int>(preview.RoofIds.Count * 36);
                    for (int i = 0; i < preview.RoofIds.Count; i++) {
                        if (!TryOrientedSelectionBounds(roofWorld, FindModule(preview.RoofIds[i]), out var rCenter, out var rSize, out var rRot, pad: 0.005f)) continue;
                        int vStart = vertices.Count;
                        BoxFaces.AppendAxisAligned(vertices, triangles, Vector3.zero, rSize);
                        for (int vi = vStart; vi < vertices.Count; vi++) vertices[vi] = rCenter + rRot * vertices[vi];
                    }
                    if (triangles.Count > 0) {
                        var mesh = new Mesh { name = "paint roof batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                        mesh.SetVertices(vertices);
                        mesh.SetTriangles(triangles, 0);
                        mesh.RecalculateNormals();
                        AttachBatchedFaceMesh("paint roof batch", mesh, roofMat);
                    }
                }
                StationEditSession.Ghost = Summary("faces");
                return;
            }
            if (preview.FaceTargets.Count > 0) {
                var volMat = PaintFaceMaterial(preview);
                if (preview.FaceTargets.Count == 1) {
                    var target = preview.FaceTargets[0];
                    if (index?.PlanIndex != null && index.PlanIndex.TryGetPlanCell(target.Cell, out var planTarget) && planTarget.HasPlan) {
                        BuildBatchedFaceTargets(preview.FaceTargets, volMat);
                    } else {
                        BuildBox(FaceBounds(target.Cell, target.Face), volMat, cellOwned);
                    }
                } else {
                    BuildBatchedFaceTargets(preview.FaceTargets, volMat);
                }
                StationEditSession.Ghost = Summary("faces");
                return;
            }
            if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) return;
            var material = PaintFaceMaterial(preview);
            if (preview.GroundFaces.Count > 0) {
                BuildBatchedGroundFaces(preview.GroundFaces, material);
                if (preview.Cells.Count == 0) {
                    StationEditSession.Ghost = Summary("faces");
                    return;
                }
            }
            bool singleCellHasGfClip = preview.Cells.Count == 1 &&
                preview.Cells[0].Z == StationPaintSnapshot.GroundZ &&
                (preview.Face == StationFace.Top || preview.Face == StationFace.Bottom) &&
                index?.GroundFaceField?.LayerFor(StationFaces.Name(preview.Face))?.HasTileNear(preview.Cells[0].X, preview.Cells[0].Y) == true;
            if (preview.Cells.Count > 1 || singleCellHasGfClip || (index?.PlanIndex != null && index.PlanIndex.HasPlanAt(preview.Cells[0]))) {
                BuildBatchedFaceCells(preview.Cells, preview.Face, material);
                StationEditSession.Ghost = Summary("faces");
                return;
            }
            var wedgeVertices = new List<Vector3>();
            var wedgeIndices = new List<int>();
            var world = CurrentWorld();
            var face = preview.Face;
            foreach (var cell in preview.Cells) {
                var shape = EffectiveCellShape(world, cell);
                if (shape.IsTriangle && shape.Triangle == StationTriangleKind.Plan &&
                    (face == StationFace.Top || face == StationFace.Bottom ||
                     face == StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side))) {
                    AppendPlanWedgeFacePreview(cell, shape, face, wedgeVertices, wedgeIndices);
                } else if (shape.IsTriangle &&
                    face == StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side)) {
                    AppendVerticalWedgeSlopePreview(cell, shape, wedgeVertices, wedgeIndices);
                } else if (shape.Kind == StationShapeKind.Cuts) {
                    BuildCutFacePreview(cell, face, shape.Mask, material);
                } else if (shape.Kind == StationShapeKind.Half || shape.Kind == StationShapeKind.Corner ||
                           shape.Kind == StationShapeKind.CenterHalf || shape.Kind == StationShapeKind.CenterCorner) {
                    BuildBox(FaceBounds(cell, face, StationCellRules.Bounds(shape)), material, cellOwned);
                } else {
                    BuildBox(FaceBounds(cell, face), material, cellOwned);
                }
            }
            if (wedgeIndices.Count > 0) {
                var mesh = new Mesh { name = "wedge paint surfaces", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                mesh.SetVertices(wedgeVertices);
                mesh.SetTriangles(wedgeIndices, 0);
                var group = new GameObject("wedge paint preview");
                group.transform.SetParent(transform, false);
                cellOwned.Add(group);
                AttachGuideMesh(group.transform, "wedge paint surfaces", mesh, material);
            }
            StationEditSession.Ghost = Summary("faces");
        }

        /// <summary>
        /// Append one progressive batch of surface cells to the active paint preview without
        /// clearing or rebuilding earlier batches.
        /// </summary>
        public void AppendFaceBatch(StationPaintPreview preview, IReadOnlyList<StationCellKey> batch) {
            if (!bound || preview == null || batch == null || batch.Count == 0) return;
            if (!ReferenceEquals(lastFacePreview, preview)) {
                ShowFaces(preview);
                return;
            }
            BuildBatchedFaceCells(batch, preview.Face, PaintFaceMaterial(preview));
            lastFacePreviewVersion = preview.Version;
            StationEditSession.Ghost = Summary("faces");
        }

        /// <summary>
        /// Append one progressive batch of derived oriented <c>z = 0</c> ground-face tiles to the
        /// active paint preview without clearing or rebuilding earlier batches.
        /// </summary>
        public void AppendGroundFaceBatch(StationPaintPreview preview, IReadOnlyList<StationGroundFaceKey> batch) {
            if (!bound || preview == null || batch == null || batch.Count == 0) return;
            if (!ReferenceEquals(lastFacePreview, preview)) {
                ShowFaces(preview);
                return;
            }
            BuildBatchedGroundFaces(batch, PaintFaceMaterial(preview));
            lastFacePreviewVersion = preview.Version;
            StationEditSession.Ghost = Summary("faces");
        }

        /// <summary>
        /// Append one progressive batch of volume face targets to the active paint preview without
        /// clearing or rebuilding earlier batches.
        /// </summary>
        public void AppendFaceTargetBatch(StationPaintPreview preview, IReadOnlyList<StationFaceTarget> batch) {
            if (!bound || preview == null || batch == null || batch.Count == 0) return;
            if (!ReferenceEquals(lastFacePreview, preview)) {
                ShowFaces(preview);
                return;
            }
            BuildBatchedFaceTargets(batch, PaintFaceMaterial(preview));
            lastFacePreviewVersion = preview.Version;
            StationEditSession.Ghost = Summary("faces");
        }

        Material PaintFaceMaterial(StationPaintPreview preview) =>
            preview.Mode == "erase" || preview.Notice.Length > 0
                ? CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f))
                : CellMaterial(true, new Color(0.45f, 0.82f, 1f, 0.42f));

        void BuildTrackFaceHighlight(StationModuleRecord track, StationFace? face, Material material) {
            int d = Math.Max(1, track.Depth);
            int w = Math.Max(1, track.Width);
            double cy = (d - 1) * 0.5;
            int steps = track.Diversion.HasValue ? Math.Max(1, (int)Math.Ceiling(w * 2.0)) : 1;
            double rot = track.EffectiveRotation;
            StationFace? localFace = face;
            if (face.HasValue && (face.Value == StationFace.E || face.Value == StationFace.N || face.Value == StationFace.W || face.Value == StationFace.S)) {
                StationFace[] sides = { StationFace.E, StationFace.N, StationFace.W, StationFace.S };
                int idx = Array.IndexOf(sides, face.Value);
                if (idx >= 0) localFace = sides[(idx + 4 - StationFootprints.NormRot(track.Rotation)) % 4];
            }
            void TrackEdgePt(int stepIdx, int side, out double px, out double py) {
                double x = w * (double)stepIdx / steps - 0.5;
                Metro.Sim.StationBlockAxis.TurnoutAt(w, track.Diversion, x, out double shift, out double slope);
                double offset = side * (d * 0.5) / Math.Sqrt(1.0 + slope * slope);
                Metro.Sim.StationBlockAxis.RailPoint(track.X, track.Y, rot, track.RailOffsetX, track.RailOffsetY,
                    x - offset * slope, cy + shift + offset, out double u, out double v);
                px = u + 0.5;
                py = v + 0.5;
            }
            var verts = new List<Vector3>(steps * 24);
            var tris = new List<int>(steps * 36);
            for (int i = 0; i < steps; i++) {
                TrackEdgePt(i, -1, out double x0, out double y0);
                TrackEdgePt(i + 1, -1, out double x1, out double y1);
                TrackEdgePt(i + 1, 1, out double x2, out double y2);
                TrackEdgePt(i, 1, out double x3, out double y3);
                double[] plan = { x0, y0, x1, y1, x2, y2, x3, y3 };
                int stepCopy = i;
                StationPlanFaces.EmitFacesCore(0, 0, track.Z - 1, plan, null, StationCellShape.Full, (f, a, b, c, n, s) => {
                    if ((f == StationFace.W && stepCopy > 0) || (f == StationFace.E && stepCopy + 1 < steps)) return;
                    const double push = 0.008;
                    int k = verts.Count;
                    verts.Add(StationCoordinates.Point(new Vector3((float)(a.X + n.X * push), (float)(a.Y + n.Y * push), (float)(a.Z + n.Z * push))));
                    verts.Add(StationCoordinates.Point(new Vector3((float)(b.X + n.X * push), (float)(b.Y + n.Y * push), (float)(b.Z + n.Z * push))));
                    verts.Add(StationCoordinates.Point(new Vector3((float)(c.X + n.X * push), (float)(c.Y + n.Y * push), (float)(c.Z + n.Z * push))));
                    tris.Add(k); tris.Add(k + 2); tris.Add(k + 1);
                }, localFace);
            }
            if (tris.Count == 0) return;
            var mesh = new Mesh { name = "paint track face batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(verts);
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            AttachBatchedFaceMesh("paint track face batch", mesh, material);
        }

        static void AppendPlanFacePreview(StationCellRecord record, StationFace face, float lift,
            List<Vector3> vertices, List<int> triangles) {
            if (record == null || !record.HasPlan) return;
            var shape = StationCellRules.ShapeOf(record.Tags);
            const double push = 0.008;
            PlanTriangleEmitter emitter = (f, a, b, c, n, s) => {
                int k = vertices.Count;
                double dz = face == StationFace.Top ? lift : 0.0;
                vertices.Add(StationCoordinates.Point(new Vector3((float)(a.X + n.X * push), (float)(a.Y + n.Y * push), (float)(a.Z + n.Z * push + dz))));
                vertices.Add(StationCoordinates.Point(new Vector3((float)(b.X + n.X * push), (float)(b.Y + n.Y * push), (float)(b.Z + n.Z * push + dz))));
                vertices.Add(StationCoordinates.Point(new Vector3((float)(c.X + n.X * push), (float)(c.Y + n.Y * push), (float)(c.Z + n.Z * push + dz))));
                triangles.Add(k); triangles.Add(k + 2); triangles.Add(k + 1);
            };
            if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                StationPlanFaces.EmitWedgeFaces(record.X, record.Y, record.Z, record.Plan, shape.Triangle, shape.Side, emitter, face);
            } else {
                StationPlanFaces.EmitFaces(record, emitter, face);
            }
        }

        void BuildBatchedFaceTargets(IReadOnlyList<StationFaceTarget> targets, Material material) {
            var vertices = new List<Vector3>(targets.Count * 24);
            var triangles = new List<int>(targets.Count * 36);
            var planIndex = index?.PlanIndex;
            for (int i = 0; i < targets.Count; i++) {
                var t = targets[i];
                if (planIndex != null && planIndex.TryGetPlanCell(t.Cell, out var planRec) && planRec.HasPlan) {
                    AppendPlanFacePreview(planRec, t.Face, 0f, vertices, triangles);
                    continue;
                }
                var bounds = FaceBounds(t.Cell, t.Face);
                BoxFaces.AppendAxisAligned(vertices, triangles, bounds.center, bounds.size);
            }
            if (triangles.Count == 0) return;
            var mesh = new Mesh { name = "paint volume batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            AttachBatchedFaceMesh("paint volume batch", mesh, material);
        }

        StationPaintSnapshot ResolvePaintSnapshotForPreview(StationWorldView world) {
            if (world != null && Views.StationCellRenderer.TryGetSnapshot(world, out var liveSnap) && liveSnap != null) {
                return liveSnap;
            }
            return index != null ? StationPaintSnapshot.FromIndex(index) : null;
        }

        static void AppendHorizontalPolygonsPreview(IReadOnlyList<Metro.Sim.PlanPoint[]> polys, bool isTop,
            List<Vector3> vertices, List<int> triangles) {
            if (polys == null || polys.Count == 0) return;
            float faceZ = isTop ? StationPaintSnapshot.GroundZ + 1.008f : StationPaintSnapshot.GroundZ - 0.008f;
            for (int pi = 0; pi < polys.Count; pi++) {
                var poly = polys[pi];
                if (poly == null || poly.Length < 3) continue;
                int v0 = vertices.Count;
                for (int i = 0; i < poly.Length; i++) {
                    vertices.Add(StationCoordinates.Point(new Vector3((float)poly[i].X, (float)poly[i].Y, faceZ)));
                }
                for (int i = 1; i + 1 < poly.Length; i++) {
                    if (isTop) {
                        triangles.Add(v0); triangles.Add(v0 + i + 1); triangles.Add(v0 + i);
                    } else {
                        triangles.Add(v0); triangles.Add(v0 + i); triangles.Add(v0 + i + 1);
                    }
                }
            }
        }

        void BuildBatchedGroundFaces(IReadOnlyList<StationGroundFaceKey> groundFaces, Material material) {
            if (groundFaces == null || groundFaces.Count == 0) return;
            var gfField = index?.GroundFaceField;
            if (gfField == null) return;
            var snap = ResolvePaintSnapshotForPreview(CurrentWorld());
            var vertices = new List<Vector3>(groundFaces.Count * 8);
            var triangles = new List<int>(groundFaces.Count * 12);
            for (int i = 0; i < groundFaces.Count; i++) {
                var gk = groundFaces[i];
                var layer = gfField.LayerFor(gk.Face);
                if (layer == null || !layer.ByKey.TryGetValue(gk, out var tile)) continue;
                IReadOnlyList<Metro.Sim.PlanPoint[]> polys = snap != null
                    ? (IReadOnlyList<Metro.Sim.PlanPoint[]>)StationFinishEdits.ExposedGroundFacePolys(snap, tile)
                    : tile.Polys;
                AppendHorizontalPolygonsPreview(polys, tile.IsTop, vertices, triangles);
            }
            if (triangles.Count == 0) return;
            var mesh = new Mesh { name = "paint ground face batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            AttachBatchedFaceMesh("paint ground face batch", mesh, material);
        }

        void BuildBatchedFaceCells(IReadOnlyList<StationCellKey> cells, StationFace face, Material material) {
            var vertices = new List<Vector3>(cells.Count * 24);
            var triangles = new List<int>(cells.Count * 36);
            var world = CurrentWorld();
            var planIndex = index?.PlanIndex;
            var gfLayer = (face == StationFace.Top || face == StationFace.Bottom)
                ? index?.GroundFaceField?.LayerFor(StationFaces.Name(face))
                : null;
            StationPaintSnapshot gfSnap = null;
            for (int i = 0; i < cells.Count; i++) {
                var cell = cells[i];
                if (planIndex != null && planIndex.TryGetPlanCell(cell, out var planRec) && planRec.HasPlan) {
                    AppendPlanFacePreview(planRec, face, 0f, vertices, triangles);
                    continue;
                }
                if (gfLayer != null && cell.Z == StationPaintSnapshot.GroundZ && gfLayer.HasTileNear(cell.X, cell.Y)) {
                    gfSnap ??= ResolvePaintSnapshotForPreview(world);
                    if (gfSnap != null) {
                        var polys = StationFinishEdits.ExposedZeroGroundPolys(gfSnap, cell, face);
                        AppendHorizontalPolygonsPreview(polys, face == StationFace.Top, vertices, triangles);
                        continue;
                    }
                }
                var shape = EffectiveCellShape(world, cell);
                if (shape.IsTriangle && shape.Triangle == StationTriangleKind.Plan &&
                    (face == StationFace.Top || face == StationFace.Bottom ||
                     face == StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side))) {
                    AppendPlanWedgeFacePreview(cell, shape, face, vertices, triangles);
                } else if (shape.IsTriangle &&
                    face == StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side)) {
                    AppendVerticalWedgeSlopePreview(cell, shape, vertices, triangles);
                } else if (shape.Kind == StationShapeKind.Cuts) {
                    AppendCutFacePreview(cell, face, shape.Mask, vertices, triangles);
                } else if (shape.Kind == StationShapeKind.Half || shape.Kind == StationShapeKind.Corner ||
                           shape.Kind == StationShapeKind.CenterHalf || shape.Kind == StationShapeKind.CenterCorner) {
                    var bounds = FaceBounds(cell, face, StationCellRules.Bounds(shape));
                    BoxFaces.AppendAxisAligned(vertices, triangles, bounds.center, bounds.size);
                } else {
                    var bounds = FaceBounds(cell, face);
                    BoxFaces.AppendAxisAligned(vertices, triangles, bounds.center, bounds.size);
                }
            }
            if (triangles.Count == 0) return;
            var mesh = new Mesh { name = "paint face batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            AttachBatchedFaceMesh("paint face batch", mesh, material);
        }

        void AttachBatchedFaceMesh(string name, Mesh mesh, Material material) {
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            cellOwned.Add(go);
            cellPreviewMeshes.Add(mesh);
        }

        static void AppendPlanWedgeFacePreview(StationCellKey cell, StationCellShape shape, StationFace face,
            List<Vector3> vertices, List<int> indices) {
            var (cx, cy) = StationCellRules.PlanTriangleCorner(shape.Side);
            int start = vertices.Count;
            void Point(float x, float y, float z) =>
                vertices.Add(StationCoordinates.Point(new Vector3(cell.X + x, cell.Y + y, cell.Z + z)));
            if (face == StationFace.Top || face == StationFace.Bottom) {
                float z = face == StationFace.Top ? 1.005f : -0.005f;
                Point(cx, cy, z);
                Point(1 - cx, cy, z);
                Point(cx, 1 - cy, z);
            } else {
                float dx = (1 - 2 * cx) * 0.0035f, dy = (1 - 2 * cy) * 0.0035f;
                Point(1 - cx + dx, cy + dy, 0);
                Point(cx + dx, 1 - cy + dy, 0);
                Point(cx + dx, 1 - cy + dy, 1);
                Point(1 - cx + dx, cy + dy, 1);
                indices.Add(start);
                indices.Add(start + 2);
                indices.Add(start + 3);
            }
            indices.Add(start);
            indices.Add(start + 1);
            indices.Add(start + 2);
        }

        void AppendCutFacePreview(StationCellKey cell, StationFace face, int mask, List<Vector3> vertices, List<int> triangles) {
            var rects = StationCellRules.CutRectangles(mask);
            if (face == StationFace.Top || face == StationFace.Bottom) {
                for (int i = 0; i < rects.Count; i++) {
                    var b = FaceBounds(cell, face, rects[i]);
                    BoxFaces.AppendAxisAligned(vertices, triangles, b.center, b.size);
                }
                return;
            }
            for (int i = 0; i < rects.Count; i++) {
                var r = rects[i];
                if ((face == StationFace.E && r.X1 == 1d) ||
                    (face == StationFace.W && r.X0 == 0d) ||
                    (face == StationFace.N && r.Y1 == 1d) ||
                    (face == StationFace.S && r.Y0 == 0d)) {
                    var b = FaceBounds(cell, face, r);
                    BoxFaces.AppendAxisAligned(vertices, triangles, b.center, b.size);
                }
            }
            int n = StationCellRules.CornerMask(StationWallSide.N);
            int e = StationCellRules.CornerMask(StationWallSide.E);
            int s = StationCellRules.CornerMask(StationWallSide.S);
            int w = StationCellRules.CornerMask(StationWallSide.W);
            void AddInner(StationCutRect rect) {
                var b = FaceBounds(cell, face, rect);
                BoxFaces.AppendAxisAligned(vertices, triangles, b.center, b.size);
            }
            switch (face) {
                case StationFace.E:
                    if ((mask & n) != 0 && (mask & e) == 0) AddInner(new StationCutRect(0, 0.5, 0.5, 1));
                    if ((mask & w) != 0 && (mask & s) == 0) AddInner(new StationCutRect(0, 0.5, 0, 0.5));
                    break;
                case StationFace.W:
                    if ((mask & e) != 0 && (mask & n) == 0) AddInner(new StationCutRect(0.5, 1, 0.5, 1));
                    if ((mask & s) != 0 && (mask & w) == 0) AddInner(new StationCutRect(0.5, 1, 0, 0.5));
                    break;
                case StationFace.N:
                    if ((mask & w) != 0 && (mask & n) == 0) AddInner(new StationCutRect(0, 0.5, 0, 0.5));
                    if ((mask & s) != 0 && (mask & e) == 0) AddInner(new StationCutRect(0.5, 1, 0, 0.5));
                    break;
                case StationFace.S:
                    if ((mask & n) != 0 && (mask & w) == 0) AddInner(new StationCutRect(0, 0.5, 0.5, 1));
                    if ((mask & e) != 0 && (mask & s) == 0) AddInner(new StationCutRect(0.5, 1, 0.5, 1));
                    break;
            }
        }

        StationCellShape EffectiveCellShape(StationWorldView world, StationCellKey cell) {
            if (world != null && Views.StationCellRenderer.TryGetCellShape(world, cell, out var effective)) {
                return effective;
            }
            var record = index?.GetCell(cell);
            return record == null ? StationCellShape.Full : StationCellRules.ShapeOf(record.Tags);
        }

        void BuildCutFacePreview(StationCellKey cell, StationFace face, int mask, Material material) {
            var rects = StationCellRules.CutRectangles(mask);
            if (face == StationFace.Top || face == StationFace.Bottom) {
                for (int i = 0; i < rects.Count; i++) {
                    BuildBox(FaceBounds(cell, face, rects[i]), material, cellOwned);
                }
                return;
            }
            for (int i = 0; i < rects.Count; i++) {
                var r = rects[i];
                if ((face == StationFace.E && r.X1 == 1d) ||
                    (face == StationFace.W && r.X0 == 0d) ||
                    (face == StationFace.N && r.Y1 == 1d) ||
                    (face == StationFace.S && r.Y0 == 0d)) {
                    BuildBox(FaceBounds(cell, face, r), material, cellOwned);
                }
            }
            int n = StationCellRules.CornerMask(StationWallSide.N);
            int e = StationCellRules.CornerMask(StationWallSide.E);
            int s = StationCellRules.CornerMask(StationWallSide.S);
            int w = StationCellRules.CornerMask(StationWallSide.W);
            switch (face) {
                case StationFace.E:
                    if ((mask & n) != 0 && (mask & e) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0, 0.5, 0.5, 1)), material, cellOwned);
                    if ((mask & w) != 0 && (mask & s) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0, 0.5, 0, 0.5)), material, cellOwned);
                    break;
                case StationFace.W:
                    if ((mask & e) != 0 && (mask & n) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0.5, 1, 0.5, 1)), material, cellOwned);
                    if ((mask & s) != 0 && (mask & w) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0.5, 1, 0, 0.5)), material, cellOwned);
                    break;
                case StationFace.N:
                    if ((mask & w) != 0 && (mask & n) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0, 0.5, 0, 0.5)), material, cellOwned);
                    if ((mask & s) != 0 && (mask & e) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0.5, 1, 0, 0.5)), material, cellOwned);
                    break;
                case StationFace.S:
                    if ((mask & n) != 0 && (mask & w) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0, 0.5, 0.5, 1)), material, cellOwned);
                    if ((mask & e) != 0 && (mask & s) == 0) BuildBox(FaceBounds(cell, face, new StationCutRect(0.5, 1, 0.5, 1)), material, cellOwned);
                    break;
            }
        }

        static void AppendVerticalWedgeSlopePreview(StationCellKey cell, StationCellShape shape,
            List<Vector3> vertices, List<int> indices) {
            const float d = 0.0035f;
            bool lower = shape.Triangle == StationTriangleKind.Lower;
            float z0 = lower ? 1f : 0f;
            float z1 = lower ? 0f : 1f;
            float dz = lower ? -d : d;
            int start = vertices.Count;
            void Point(float x, float y, float z) =>
                vertices.Add(StationCoordinates.Point(new Vector3(cell.X + x, cell.Y + y, cell.Z + z)));
            switch (shape.Side) {
                case StationWallSide.N:
                    Point(0f, -d, z0 + dz);
                    Point(1f, -d, z0 + dz);
                    Point(1f, 1f - d, z1 + dz);
                    Point(0f, 1f - d, z1 + dz);
                    break;
                case StationWallSide.S:
                    Point(0f, 1f + d, z0 + dz);
                    Point(1f, 1f + d, z0 + dz);
                    Point(1f, d, z1 + dz);
                    Point(0f, d, z1 + dz);
                    break;
                case StationWallSide.E:
                    Point(-d, 0f, z0 + dz);
                    Point(-d, 1f, z0 + dz);
                    Point(1f - d, 1f, z1 + dz);
                    Point(1f - d, 0f, z1 + dz);
                    break;
                default:
                    Point(1f + d, 0f, z0 + dz);
                    Point(1f + d, 1f, z0 + dz);
                    Point(d, 1f, z1 + dz);
                    Point(d, 0f, z1 + dz);
                    break;
            }
            indices.Add(start);
            indices.Add(start + 1);
            indices.Add(start + 2);
            indices.Add(start);
            indices.Add(start + 2);
            indices.Add(start + 3);
        }

        /// <summary>
        /// The 分区 / 房间 brush's live preview (plan 27 §6):
        /// * During a facility room drag (`ticket` / `info`), draws the translucent 3D booth
        ///   (through `BoothModuleViews.TryBuild`, keeping counter/screen/glass contrast) plus its
        ///   auto-stocked staff benches and the corner cursor ring — matching the web build's
        ///   `ZoneTool.showFacilityPreview`.
        /// * On hover or a fare/room-zone drag, draws a thin top-face slab on every covered floor
        ///   cell in the armed zone's own palette colour (or warning red when erasing), plus the
        ///   cursor ring.
        /// </summary>
        public void ShowZone(StationZonePreview preview) {
            ClearGhost();
            ClearCells();
            if (!bound || preview == null) return;
            if (preview.Facility.Length > 0 && preview.Width > 0 && preview.Height > 0 && preview.Notice != "booth_maximum_size") {
                bool ok = string.IsNullOrEmpty(preview.Notice);
                var tint = ok ? new Color(0x16 / 255f, 0x8c / 255f, 1f, 0.55f) : new Color(1f, 0.27f, 0.2f, 0.55f);
                var area = preview.FacilityRect;
                BuildBoothGhost(preview.Facility, area, preview.Front, ok, tint);
                var benches = StationFacilityPlanner.BoothBenchSpots(area, preview.Front, preview.Facility == "info");
                for (int i = 0; i < benches.Count; i++) {
                    var spot = benches[i];
                    var benchDraft = new StationEditDraft {
                        Id = "facility-preview-bench-" + i,
                        Type = "bench",
                        X = spot.X,
                        Y = spot.Y,
                        Z = area.Z,
                        Rotation = spot.Rotation,
                    };
                    benchDraft.Set(true, "auto");
                    benchDraft.SetJson("seatOffset", spot.SeatOffsetJson);
                    if (!TryBuildPrefabGhost(benchDraft, tint)) BuildBoxGhost(benchDraft, tint);
                }
                if (!string.IsNullOrEmpty(preview.BlockedBy)) {
                    BuildModuleOutline(preview.BlockedBy, RefusalOutlineMaterial(), cellOwned);
                }
                if (preview.HasCursor) {
                    BuildCursorRing(preview.Cursor, ok);
                }
                StationEditSession.Ghost = Summary("zone");
                return;
            }
            if (preview.Polygons.Count > 0) {
                var rgb = preview.Colour;
                var colour = new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 0.42f);
                var material = ZoneMaterial(colour);
                var planVerts = new List<Vector3>(preview.Polygons.Count * 6);
                var planTris = new List<int>(preview.Polygons.Count * 6);
                for (int i = 0; i < preview.Polygons.Count; i++) {
                    var item = preview.Polygons[i];
                    var poly = item.Poly;
                    if (poly == null || poly.Length < 3) continue;
                    float y = (float)(item.Z + 0.025);
                    int baseIdx = planVerts.Count;
                    for (int v = 0; v < poly.Length; v++) {
                        planVerts.Add(new Vector3((float)poly[v].X, y, (float)poly[v].Y));
                    }
                    for (int j = 1; j < poly.Length - 1; j++) {
                        planTris.Add(baseIdx);
                        planTris.Add(baseIdx + j + 1);
                        planTris.Add(baseIdx + j);
                    }
                }
                if (planTris.Count > 0) {
                    var mesh = new Mesh { name = "zone oriented preview batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                    mesh.SetVertices(planVerts);
                    mesh.SetTriangles(planTris, 0);
                    mesh.RecalculateNormals();
                    mesh.RecalculateBounds();
                    AttachBatchedFaceMesh("zone oriented preview batch", mesh, material);
                }
                if (preview.HasCursor) {
                    bool cursorOk = string.IsNullOrEmpty(preview.Notice) && !preview.Erase;
                    BuildCursorRing(preview.Cursor, cursorOk, StationToolSelection.BuildAxis, matchShape: false);
                }
                StationEditSession.Ghost = Summary("zone");
                return;
            }
            var tintCells = preview.Floor.Count > 0 ? preview.Floor : preview.Rect;
            if (tintCells.Count > 0) {
                var rgb = preview.Colour;
                var colour = new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 0.42f);
                var material = ZoneMaterial(colour);
                var surfaceLift = StationZoneSurfaceLiftIndex.Build(index);
                var planIndex = index?.PlanIndex;
                List<Vector3> planVerts = null;
                List<int> planTris = null;
                foreach (var cell in tintCells) {
                    float lift = (float)surfaceLift.LiftAt(cell.X, cell.Y, cell.Z);
                    if (planIndex != null && planIndex.TryGetPlanCell(cell, out var planRec) && planRec.HasPlan) {
                        planVerts ??= new List<Vector3>();
                        planTris ??= new List<int>();
                        AppendPlanFacePreview(planRec, StationFace.Top, lift + 0.012f, planVerts, planTris);
                        continue;
                    }
                    var bounds = FaceBounds(cell, StationFace.Top);
                    if (lift > 0f) bounds.center += new Vector3(0f, lift, 0f);
                    BuildBox(bounds, material, cellOwned);
                }
                if (planTris != null && planTris.Count > 0) {
                    var mesh = new Mesh { name = "zone plan preview batch", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                    mesh.SetVertices(planVerts);
                    mesh.SetTriangles(planTris, 0);
                    mesh.RecalculateNormals();
                    mesh.RecalculateBounds();
                    AttachBatchedFaceMesh("zone plan preview batch", mesh, material);
                }
            }
            if (preview.HasCursor) {
                bool cursorOk = string.IsNullOrEmpty(preview.Notice) && !preview.Erase;
                BuildCursorRing(preview.Cursor, cursorOk, 0, matchShape: true);
            }
            if (tintCells.Count > 0 || (preview.HasCursor && !IsUiHidden())) {
                StationEditSession.Ghost = Summary("zone");
            }
        }

        void BuildBoothGhost(string kind, StationFacilityRect area, int front, bool ok, Color tint) {
            var palette = GhostBoothMaterials(ok);
            if (palette != null) {
                var cfg = new Dictionary<string, string>(StringComparer.Ordinal) {
                    ["kind"] = kind ?? "ticket",
                    ["stocked"] = "true",
                    ["front"] = (((front % 4) + 4) % 4).ToString(System.Globalization.CultureInfo.InvariantCulture),
                };
                var facts = new ModuleFacts {
                    Id = "facility-preview",
                    Type = "booth",
                    X = area.X0,
                    Y = area.Y0,
                    Z = area.Z,
                    ExactZ = area.Z,
                    Width = area.Width,
                    Depth = area.Height,
                    Config = new ModuleConfig(cfg),
                };
                float boothLift = StationOutdoorSurfaceLift.ForIndex(index).LiftOf(facts);
                if (Views.BoothModuleViews.TryBuild(facts, transform, palette, out var view, out _, boothLift, index) && view != null) {
                    view.name = "ghost facility booth " + kind;
                    foreach (var renderer in view.GetComponentsInChildren<Renderer>(true)) {
                        if (renderer == null) continue;
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        renderer.receiveShadows = false;
                    }
                    TrackOwnedMeshes(view, owned);
                    owned.Add(view);
                    return;
                }
            }
            var fallback = new StationBox(area.X0, area.Y0, area.Z + 1, area.X1 + 1, area.Y1 + 1, area.Z + 3.4);
            BuildBox(WorldFromDocument(fallback), Tinted(ok, tint), owned);
        }

        StationMaterials GhostBoothMaterials(bool ok) {
            if (ok && boothOkMaterials != null) return boothOkMaterials;
            if (!ok && boothBadMaterials != null) return boothBadMaterials;
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            if (shader == null) return null;
            var tint = ok
                ? new Color(0x28 / 255f, 0x9e / 255f, 1f, 1f)
                : new Color(1f, 0x30 / 255f, 0x30 / 255f, 1f);
            var palette = StationMaterials.CreateGhost(
                shader,
                tint,
                solidOpacity: ok ? 0.76f : 0.68f,
                glassOpacity: ok ? 0.28f : 0.34f,
                tintStrength: ok ? 0.30f : 0.58f,
                doubleSided: false);
            if (ok) boothOkMaterials = palette; else boothBadMaterials = palette;
            return palette;
        }

        Material ZoneMaterial(Color colour) {
            if (zoneMaterial == null) {
                zoneMaterial = CreateUnlitTransparent("edit zone ghost", colour);
            } else {
                if (zoneMaterial.HasProperty("_BaseColor")) zoneMaterial.SetColor("_BaseColor", colour);
                if (zoneMaterial.HasProperty("_Color")) zoneMaterial.SetColor("_Color", colour);
            }
            return zoneMaterial;
        }

        /// <summary>
        /// The 站台 / 隧道 / 桥梁 rail piece (plan 27 §6):
        /// * Surface platforms (`!tunnel && !bridge`) draw a depth-tested cut-footprint volume on
        ///   the `[z, z + 1]` floor slab being carved (with specific failing cells tinted stronger
        ///   red), crisp perimeter outline + twin rail/sleeper guides + service direction arrows +
        ///   derived platform-edge (PSD) strips + anchor cursor ring on `z + 1.02`, and only
        ///   above-floor catenary hardware (depth-tested) — eliminating X-ray parallax misalignment
        ///   and valid-vs-blocked vertical jumps.
        /// * Tunnels and bridges draw their real <see cref="RailRunGeometry"/> mesh (bridges
        ///   depth-tested with round piers, tunnels depth-ignored so boring through walls stays
        ///   visible), plus red outlines around any blocking pieces.
        /// </summary>
        public void ShowRail(StationRailPlan plan, IReadOnlyList<StationEditDraft> piers = null) {
            ClearCells();
            var previewTrack = plan != null ? (plan.Track ?? plan.PreviewTrack) : null;
            if (!bound || plan == null || (plan.Bed.Count == 0 && previewTrack == null)) return;
            var previewFacts = previewTrack != null ? StationModulePlacement.ToRecord(previewTrack).Facts : null;
            bool isTunnel = plan.Tunnel || (previewFacts != null && previewFacts.Config.Bool("tunnel"));
            bool isBridge = previewFacts != null && previewFacts.Config.Bool("bridge");
            if (!isTunnel && !isBridge) {
                ShowSurfacePlatformRail(plan, previewTrack);
                return;
            }
            var colour = plan.Ok ? new Color(0.09f, 0.55f, 1f, 0.55f) : new Color(1f, 0.27f, 0.2f, 0.55f);
            bool builtTrack = previewTrack != null && TryBuildPrefabGhost(previewTrack, colour, null, cellOwned);
            bool hasPortal = false;
            if (!builtTrack) {
                var boxColour = plan.Ok ? new Color(0.09f, 0.55f, 1f, 0.4f) : new Color(1f, 0.27f, 0.2f, 0.42f);
                var material = CellMaterial(plan.Ok, boxColour);
                foreach (var cell in plan.Bed) BuildBox(CellBounds(cell, StationCellShape.Full), material, cellOwned);
            } else if (isBridge) {
                hasPortal = ShowBridgePortalCut(plan, previewFacts);
            }
            if (!hasPortal) {
                int width = Math.Max(1, plan.Width);
                int depth = Math.Max(1, plan.Depth);
                int stopperEnd = previewFacts != null
                    ? StationRailGeometry.BridgeStopperEnd(previewFacts.Config.Text("bridgeStopper"))
                    : 0;
                if (stopperEnd == 0 || width > 4) {
                    int inboundSign = string.Equals(plan.Direction, "terminal", StringComparison.Ordinal) && previewFacts != null
                        ? StationRailPlanner.TerminalApproachSignForTrack(index, previewFacts)
                        : 1;
                    var arrowRoot = new GameObject("rail direction arrows");
                    arrowRoot.transform.SetParent(transform, false);
                    float rOx = previewTrack != null && previewTrack.HasRailOffset ? (float)previewTrack.RailOffsetX : 0f;
                    float rOy = previewTrack != null && previewTrack.HasRailOffset ? (float)previewTrack.RailOffsetY : 0f;
                    arrowRoot.transform.SetPositionAndRotation(
                        StationCoordinates.Point(new Vector3(plan.X + 0.5f + rOx, plan.Y + 0.5f + rOy, plan.Z)),
                        ModulePlacement.Rotation(plan.EffectiveRotation));
                    cellOwned.Add(arrowRoot);
                    BuildPlatformDirectionArrows(arrowRoot.transform, width, depth, plan.Direction,
                        RailArrowMaterial(plan.Ok), 0, 0.82f, inboundSign, previewTrack?.Diversion);
                }
            }
            // A bridge's piers are part of the run the press builds, so they are part of the
            // ghost as real round pillar meshes (plan 28 §3c).
            if (piers != null) {
                foreach (var pier in piers) {
                    if (pier == null) continue;
                    if (!TryBuildPrefabGhost(pier, colour, null, cellOwned)) BuildBoxGhost(pier, colour, cellOwned);
                }
            }
            foreach (var id in plan.ColliderIds) {
                BuildModuleOutline(id, RefusalOutlineMaterial(), cellOwned);
            }
            StationEditSession.Ghost = Summary("rail");
        }

        void ShowSurfacePlatformRail(StationRailPlan plan, StationEditDraft previewTrack) {
            bool ok = plan.Ok;
            bool angled = !Metro.Sim.StationBlockAxis.IsInteger(plan.EffectiveRotation);
            // 1. Cut-footprint volume on the exact [z, z + 1] floor slab cells to be carved,
            //    with normal depth testing (StationHighlight Offset -1, -1) and zero internal faces.
            if (plan.Bed.Count > 0) {
                if (ok) {
                    if (angled) {
                        BuildMergedCellVolume(plan.Bed, CellMaterial(true, new Color(0.09f, 0.55f, 1f, 0.34f)),
                            "platform cut volume", cellOwned);
                    } else {
                        BuildBox(BedVolumeBounds(plan.Bed), CellMaterial(true, new Color(0.09f, 0.55f, 1f, 0.34f)), cellOwned,
                            "platform cut volume");
                    }
                } else if (plan.BlockedCells.Count > 0 && plan.BlockedCells.Count < plan.Bed.Count) {
                    var blockedSet = new HashSet<StationCellKey>(plan.BlockedCells);
                    var nonBlocked = new List<StationCellKey>(plan.Bed.Count - blockedSet.Count);
                    for (int i = 0; i < plan.Bed.Count; i++) {
                        if (!blockedSet.Contains(plan.Bed[i])) nonBlocked.Add(plan.Bed[i]);
                    }
                    if (nonBlocked.Count > 0) {
                        BuildMergedCellVolume(nonBlocked, RailCutSoftBadMaterial(), "platform cut volume", cellOwned);
                    }
                    BuildMergedCellVolume(plan.BlockedCells, RailCutHardBadMaterial(), "platform blocked cells", cellOwned);
                } else {
                    if (angled) {
                        BuildMergedCellVolume(plan.Bed, CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f)),
                            "platform cut volume", cellOwned);
                    } else {
                        BuildBox(BedVolumeBounds(plan.Bed), CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f)), cellOwned,
                            "platform cut volume");
                    }
                }
            }

            // 2. Floor-top alignment guides (z + 1.02..1.032) in the track's own rotated local frame:
            //    crisp perimeter frame, twin rail & sleeper schematic, direction arrows, and derived PSD edges.
            int width = Math.Max(1, plan.Width);
            int depth = Math.Max(1, plan.Depth);
            float pOx = previewTrack != null && previewTrack.HasRailOffset ? (float)previewTrack.RailOffsetX : 0f;
            float pOy = previewTrack != null && previewTrack.HasRailOffset ? (float)previewTrack.RailOffsetY : 0f;
            var overlayRoot = new GameObject("platform surface guides");
            overlayRoot.transform.SetParent(transform, false);
            overlayRoot.transform.SetPositionAndRotation(
                StationCoordinates.Point(new Vector3(plan.X + 0.5f + pOx, plan.Y + 0.5f + pOy, plan.Z)),
                ModulePlacement.Rotation(plan.EffectiveRotation));
            cellOwned.Add(overlayRoot);

            BuildPlatformPerimeterLines(overlayRoot.transform, width, depth, CursorMaterial(ok));
            BuildPlatformTrackGuides(overlayRoot.transform, width, depth, RailGuideMaterial(ok),
                ballasted: previewTrack != null && StationRailGeometry.IsBallasted(previewTrack.Text("trackBed")));
            int platformInboundSign = string.Equals(plan.Direction, "terminal", StringComparison.Ordinal) && previewTrack != null
                ? StationRailPlanner.TerminalApproachSignForTrack(index, StationModulePlacement.ToRecord(previewTrack).Facts)
                : 1;
            BuildPlatformDirectionArrows(overlayRoot.transform, width, depth, plan.Direction, RailArrowMaterial(ok), 0, 1.032f, platformInboundSign, previewTrack?.Diversion);
            if (previewTrack != null) {
                string previewAlight = previewTrack.Text("alightSide");
                string previewBoard = previewTrack.Text("boardSide");
                int previewFlowDirSign = string.Equals(plan.Direction, "terminal", StringComparison.Ordinal)
                    ? platformInboundSign
                    : (string.Equals(plan.Direction, "down", StringComparison.Ordinal) ? -1 : 1);
                var alightFlowMesh = BuildPlatformDoorFlowArrowMesh(width, depth, previewAlight, previewBoard, true, 1.032f, outsideEdge: true, dirSign: previewFlowDirSign);
                if (alightFlowMesh != null) {
                    AttachGuideMesh(overlayRoot.transform, "platform preview alight arrows", alightFlowMesh,
                        ok ? PlatformAlightArrowMaterial() : EscalatorArrowMaterial(false));
                }
                var boardFlowMesh = BuildPlatformDoorFlowArrowMesh(width, depth, previewAlight, previewBoard, false, 1.032f, outsideEdge: true, dirSign: previewFlowDirSign);
                if (boardFlowMesh != null) {
                    AttachGuideMesh(overlayRoot.transform, "platform preview board arrows", boardFlowMesh,
                        EscalatorArrowMaterial(ok));
                }
            }
            if (plan.PreviewDerivedEdges.Count > 0) {
                BuildPlatformDerivedEdges(overlayRoot.transform, plan, depth, RailEdgeMaterial(ok));
            }

            // 3. Above-floor catenary hardware only (rigid overhead rail / gantry masts starting at z + 1),
            //    rendered with normal depth testing so nothing bleeds through uncut floor slabs or walls.
            if (previewTrack != null && index != null) {
                var host = StationGameHost.ResolveActive();
                var world = host != null ? host.Coordinator?.World : null;
                var colour = ok ? new Color(0.09f, 0.55f, 1f, 0.55f) : new Color(1f, 0.27f, 0.2f, 0.55f);
                var facts = StationModulePlacement.ToRecord(previewTrack).Facts;
                if (Views.StationStreetModuleRenderer.TryBuildTrackPreview(index.Document, index,
                        world?.TrainCatalogue, facts, transform, Tinted(ok, colour),
                        out var catGo, out var catMeshes, aboveFloorOnly: true)) {
                    TrackOwnedMeshes(catMeshes, cellOwned);
                    cellOwned.Add(catGo);
                }
            }

            // 4. Hovered anchor cell cursor ring and red outlines on any colliding placed modules.
            if (plan.HasAnchor) {
                BuildCursorRing(new StationCellKey(plan.AnchorX, plan.AnchorY, plan.AnchorZ), ok, StationToolSelection.BuildAxis);
            }
            foreach (var id in plan.ColliderIds) {
                BuildModuleOutline(id, RefusalOutlineMaterial(), cellOwned);
            }
            StationEditSession.Ghost = Summary("rail");
        }

        static Bounds BedVolumeBounds(IReadOnlyList<StationCellKey> bed) {
            int minX = int.MaxValue, minY = int.MaxValue, minZ = int.MaxValue;
            int maxX = int.MinValue, maxY = int.MinValue, maxZ = int.MinValue;
            for (int i = 0; i < bed.Count; i++) {
                var c = bed[i];
                if (c.X < minX) minX = c.X;
                if (c.Y < minY) minY = c.Y;
                if (c.Z < minZ) minZ = c.Z;
                if (c.X > maxX) maxX = c.X;
                if (c.Y > maxY) maxY = c.Y;
                if (c.Z > maxZ) maxZ = c.Z;
            }
            return WorldFromDocument(new StationBox(minX, minY, minZ, maxX + 1, maxY + 1, maxZ + 1));
        }

        void BuildMergedCellVolume(IReadOnlyList<StationCellKey> cells, Material material, string name,
            List<GameObject> into) {
            if (cells == null || cells.Count == 0) return;
            var set = new HashSet<StationCellKey>(cells);
            var vertices = new List<Vector3>(cells.Count * 12);
            var triangles = new List<int>(cells.Count * 18);
            foreach (var c in set) {
                float x0 = c.X, x1 = c.X + 1f;
                float y0 = c.Z, y1 = c.Z + 1f;
                float z0 = c.Y, z1 = c.Y + 1f;
                if (!set.Contains(new StationCellKey(c.X, c.Y, c.Z + 1)))
                    AddQuad(vertices, triangles, new Vector3(x0, y1, z0), new Vector3(x0, y1, z1), new Vector3(x1, y1, z1), new Vector3(x1, y1, z0));
                if (!set.Contains(new StationCellKey(c.X, c.Y, c.Z - 1)))
                    AddQuad(vertices, triangles, new Vector3(x0, y0, z1), new Vector3(x0, y0, z0), new Vector3(x1, y0, z0), new Vector3(x1, y0, z1));
                if (!set.Contains(new StationCellKey(c.X - 1, c.Y, c.Z)))
                    AddQuad(vertices, triangles, new Vector3(x0, y0, z1), new Vector3(x0, y1, z1), new Vector3(x0, y1, z0), new Vector3(x0, y0, z0));
                if (!set.Contains(new StationCellKey(c.X + 1, c.Y, c.Z)))
                    AddQuad(vertices, triangles, new Vector3(x1, y0, z0), new Vector3(x1, y1, z0), new Vector3(x1, y1, z1), new Vector3(x1, y0, z1));
                if (!set.Contains(new StationCellKey(c.X, c.Y - 1, c.Z)))
                    AddQuad(vertices, triangles, new Vector3(x0, y0, z0), new Vector3(x0, y1, z0), new Vector3(x1, y1, z0), new Vector3(x1, y0, z0));
                if (!set.Contains(new StationCellKey(c.X, c.Y + 1, c.Z)))
                    AddQuad(vertices, triangles, new Vector3(x1, y0, z1), new Vector3(x1, y1, z1), new Vector3(x0, y1, z1), new Vector3(x0, y0, z1));
            }
            if (triangles.Count == 0) return;
            var mesh = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            TrackOwnedMeshes(new List<Mesh> { mesh }, into);
            into.Add(go);
        }

        static void AddQuad(List<Vector3> vertices, List<int> triangles, Vector3 a, Vector3 b, Vector3 c, Vector3 d) {
            int start = vertices.Count;
            vertices.Add(a); vertices.Add(b); vertices.Add(c); vertices.Add(d);
            triangles.Add(start); triangles.Add(start + 1); triangles.Add(start + 2);
            triangles.Add(start); triangles.Add(start + 2); triangles.Add(start + 3);
        }

        static void AddFlatRect(List<Vector3> vertices, List<int> triangles,
            float along0, float along1, float across0, float across1, float up) {
            if (along1 <= along0 || across1 <= across0) return;
            AddQuad(vertices, triangles,
                new Vector3(along0, up, across0),
                new Vector3(along0, up, across1),
                new Vector3(along1, up, across1),
                new Vector3(along1, up, across0));
        }

        void AttachGuideMesh(Transform parent, string name, Mesh mesh, Material material) {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            cellPreviewMeshes.Add(mesh);
        }

        /// <summary>
        /// Real 3D portal trench cutout for ground-level or floor-embedded open tracks (`bridge`),
        /// matching `TrackModel.ts:addBridgePortalCut`:
        /// 1. `bridge-portal-mask` (`3010`): depth-tested opening faces (`surfaceZ + 0.004f` + exposed
        ///    vertical seam faces) stamp stencil bit 64 so foreground walls reject it cleanly.
        /// 2. `bridge-portal-depth-reset` (`3012`): pushes depth to far ONLY where stencil bit 64 is
        ///    set and clears bit 64 back to 0 in one draw call.
        /// 3. `bridge-portal-trench-wall` (`3015`): inward-facing lit concrete walls seal the dug
        ///    sides/ends from `bedTop` up to `surfaceZ`, leaving open platform seams open.
        /// 4. `bridge-perimeter` + `bridge-direction-arrow` (`3018`): crisp hairline rim on the trench
        ///    lip and travel-direction arrow right over the real 3D rails inside the trench.
        /// </summary>
        bool ShowBridgePortalCut(StationRailPlan plan, ModuleFacts previewFacts) {
            if (index == null || plan == null || previewFacts == null) return false;
            int width = Math.Max(1, plan.Width);
            int depth = Math.Max(1, plan.Depth);
            int z = plan.Z;
            double rot = previewFacts.EffectiveRotation;
            double rOx = previewFacts.HasRailOffset ? previewFacts.RailOffsetX : 0.0;
            double rOy = previewFacts.HasRailOffset ? previewFacts.RailOffsetY : 0.0;
            var cutMap = new int[width * depth];
            bool anyCut = false;
            bool SolidAt(int wx, int wy, int wz) {
                var cell = index.GetCell(wx, wy, wz);
                if (cell != null) return cell.IsSolid;
                return wz == StationFootprints.GroundZ && !StationFootprints.IsGroundHole(index, wx, wy);
            }
            for (int i = 0; i < width; i++) {
                for (int j = 0; j < depth; j++) {
                    Metro.Sim.StationBlockAxis.RailPoint(plan.X, plan.Y, rot, rOx, rOy, i, j, out double ux, out double uy);
                    int wx = (int)Metro.Sim.StationBlockAxis.JsRound(ux);
                    int wy = (int)Metro.Sim.StationBlockAxis.JsRound(uy);
                    int lv = -1;
                    if (SolidAt(wx, wy, z)) lv = 1;
                    else if (SolidAt(wx, wy, z - 1)) lv = 0;
                    cutMap[i * depth + j] = lv;
                    if (lv >= 0) anyCut = true;
                }
            }
            if (!anyCut) return false;

            int LevelAt(int i, int j) =>
                i >= 0 && i < width && j >= 0 && j < depth ? cutMap[i * depth + j] : -1;

            var portalRoot = new GameObject("bridge portal cut");
            portalRoot.transform.SetParent(transform, false);
            portalRoot.transform.SetPositionAndRotation(
                StationCoordinates.Point(new Vector3(plan.X + 0.5f + (float)rOx, plan.Y + 0.5f + (float)rOy, plan.Z)),
                ModulePlacement.Rotation(rot));
            cellOwned.Add(portalRoot);

            var openV = new List<Vector3>(width * depth * 8);
            var openT = new List<int>(width * depth * 12);
            var wallV = new List<Vector3>((width + depth) * 8);
            var wallN = new List<Vector3>((width + depth) * 8);
            var wallT = new List<int>((width + depth) * 12);
            var rimV = new List<Vector3>((width + depth) * 8);
            var rimT = new List<int>((width + depth) * 12);

            void AddWallQuad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 n) {
                int s = wallV.Count;
                wallV.Add(a); wallV.Add(b); wallV.Add(c); wallV.Add(d);
                wallN.Add(n); wallN.Add(n); wallN.Add(n); wallN.Add(n);
                wallT.Add(s); wallT.Add(s + 1); wallT.Add(s + 2);
                wallT.Add(s); wallT.Add(s + 2); wallT.Add(s + 3);
            }

            const float eps = 0.004f;
            const float rimW = 0.05f;
            float wallBottom = StationRailGeometry.BedTop(StationRailGeometry.DefaultScale) - 0.01f;
            int[] dxs = { 1, -1, 0, 0 };
            int[] dys = { 0, 0, 1, -1 };

            for (int i = 0; i < width; i++) {
                for (int j = 0; j < depth; j++) {
                    int lv = LevelAt(i, j);
                    if (lv < 0) continue;
                    float x0 = i - 0.5f, x1 = i + 0.5f;
                    float z0 = j - 0.5f, z1 = j + 0.5f;
                    float topY = lv + eps;
                    AddFlatRect(openV, openT, x0, x1, z0, z1, topY);

                    int cutWorldZ = z + lv - 1;
                    for (int dir = 0; dir < 4; dir++) {
                        int di = dxs[dir], dj = dys[dir];
                        int ni = i + di, nj = j + dj;
                        int nLv = LevelAt(ni, nj);
                        if (nLv >= lv) continue;
                        Metro.Sim.StationBlockAxis.RailPoint(plan.X, plan.Y, rot, rOx, rOy, ni, nj, out double nux, out double nuy);
                        int nwx = (int)Metro.Sim.StationBlockAxis.JsRound(nux);
                        int nwy = (int)Metro.Sim.StationBlockAxis.JsRound(nuy);
                        bool neighborSolid = SolidAt(nwx, nwy, cutWorldZ);
                        if (!neighborSolid) {
                            float yLo = lv - 1f, yHi = lv;
                            if (di == 1) AddQuad(openV, openT, new Vector3(x1 + eps, yLo, z0), new Vector3(x1 + eps, yHi, z0), new Vector3(x1 + eps, yHi, z1), new Vector3(x1 + eps, yLo, z1));
                            else if (di == -1) AddQuad(openV, openT, new Vector3(x0 - eps, yLo, z1), new Vector3(x0 - eps, yHi, z1), new Vector3(x0 - eps, yHi, z0), new Vector3(x0 - eps, yLo, z0));
                            else if (dj == 1) AddQuad(openV, openT, new Vector3(x1, yLo, z1 + eps), new Vector3(x1, yHi, z1 + eps), new Vector3(x0, yHi, z1 + eps), new Vector3(x0, yLo, z1 + eps));
                            else AddQuad(openV, openT, new Vector3(x0, yLo, z0 - eps), new Vector3(x0, yHi, z0 - eps), new Vector3(x1, yHi, z0 - eps), new Vector3(x1, yLo, z0 - eps));
                        } else {
                            float yLo = wallBottom, yHi = lv;
                            if (di == 1) AddWallQuad(new Vector3(x1, yLo, z1), new Vector3(x1, yHi, z1), new Vector3(x1, yHi, z0), new Vector3(x1, yLo, z0), Vector3.left);
                            else if (di == -1) AddWallQuad(new Vector3(x0, yLo, z0), new Vector3(x0, yHi, z0), new Vector3(x0, yHi, z1), new Vector3(x0, yLo, z1), Vector3.right);
                            else if (dj == 1) AddWallQuad(new Vector3(x0, yLo, z1), new Vector3(x0, yHi, z1), new Vector3(x1, yHi, z1), new Vector3(x1, yLo, z1), Vector3.back);
                            else AddWallQuad(new Vector3(x1, yLo, z0), new Vector3(x1, yHi, z0), new Vector3(x0, yHi, z0), new Vector3(x0, yLo, z0), Vector3.forward);
                        }

                        if (nLv != lv) {
                            float ry = lv + 0.014f;
                            if (di == 1) AddFlatRect(rimV, rimT, x1 - rimW, x1, z0, z1, ry);
                            else if (di == -1) AddFlatRect(rimV, rimT, x0, x0 + rimW, z0, z1, ry);
                            else if (dj == 1) AddFlatRect(rimV, rimT, x0, x1, z1 - rimW, z1, ry);
                            else AddFlatRect(rimV, rimT, x0, x1, z0, z0 + rimW, ry);
                        }
                    }
                }
            }

            bool ok = plan.Ok;
            if (openT.Count > 0) {
                var maskMesh = new Mesh { name = "bridge-portal-mask", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                maskMesh.SetVertices(openV);
                maskMesh.SetTriangles(openT, 0);
                maskMesh.RecalculateBounds();
                AttachGuideMesh(portalRoot.transform, "bridge-portal-mask", maskMesh, PortalMaskMaterial());

                var resetMesh = new Mesh { name = "bridge-portal-depth-reset", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                resetMesh.SetVertices(openV);
                resetMesh.SetTriangles(openT, 0);
                resetMesh.RecalculateBounds();
                AttachGuideMesh(portalRoot.transform, "bridge-portal-depth-reset", resetMesh, PortalResetMaterial());
            }

            if (wallT.Count > 0) {
                var wallMesh = new Mesh { name = "bridge-portal-trench-wall", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                wallMesh.SetVertices(wallV);
                wallMesh.SetNormals(wallN);
                wallMesh.SetTriangles(wallT, 0);
                wallMesh.RecalculateBounds();
                AttachGuideMesh(portalRoot.transform, "bridge-portal-trench-wall", wallMesh, BridgeTrenchWallMaterial(ok));
            }

            if (rimT.Count > 0) {
                var rimMesh = new Mesh { name = "bridge-perimeter", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                rimMesh.SetVertices(rimV);
                rimMesh.SetTriangles(rimT, 0);
                rimMesh.RecalculateNormals();
                rimMesh.RecalculateBounds();
                AttachGuideMesh(portalRoot.transform, "bridge-perimeter", rimMesh, BridgeRimMaterial(ok));
            }

            int stopperEnd = StationRailGeometry.BridgeStopperEnd(previewFacts.Config.Text("bridgeStopper"));
            if (stopperEnd == 0 || width > 4) {
                int inboundSign = string.Equals(plan.Direction, "terminal", StringComparison.Ordinal)
                    ? StationRailPlanner.TerminalApproachSignForTrack(index, previewFacts)
                    : 1;
                BuildPlatformDirectionArrows(portalRoot.transform, width, depth, plan.Direction,
                    BridgeArrowMaterial(ok), 0, -0.14f, inboundSign);
            }
            return true;
        }

        void BuildPlatformPerimeterLines(Transform parent, int w, int d, Material material, int startI = 0, float up = 1.022f) {
            float x0 = startI - 0.5f, x1 = startI + w - 0.5f;
            float z0 = -0.5f, z1 = d - 0.5f;
            var vertices = new[] {
                new Vector3(x0, up, z0), new Vector3(x1, up, z0),
                new Vector3(x1, up, z0), new Vector3(x1, up, z1),
                new Vector3(x1, up, z1), new Vector3(x0, up, z1),
                new Vector3(x0, up, z1), new Vector3(x0, up, z0),
            };
            var indices = new[] { 0, 1, 2, 3, 4, 5, 6, 7 };
            var mesh = new Mesh { name = "platform perimeter outline" };
            mesh.SetVertices(vertices);
            mesh.SetIndices(indices, MeshTopology.Lines, 0);
            mesh.RecalculateBounds();
            AttachGuideMesh(parent, "platform perimeter outline", mesh, material);
        }

        void BuildPlatformTrackGuides(Transform parent, int w, int d, Material material, int startI = 0, float up = 1.025f, bool ballasted = false) {
            float cy = (d - 1f) * 0.5f;
            float gauge = StationRailGeometry.RailCentreOffset;
            float sleeperSpan = Mathf.Min(2.2f, Mathf.Max(1.4f, d - 0.42f));
            int sleepers = Mathf.Max(2, Mathf.RoundToInt(w / 1.2f));
            float x0 = startI - 0.5f, x1 = startI + w - 0.5f;
            var vertices = new List<Vector3>((2 + sleepers + (ballasted ? 2 : 0)) * 4);
            var triangles = new List<int>((2 + sleepers + (ballasted ? 2 : 0)) * 6);
            // Twin running-rail guide lines flush with the floor top.
            for (int sign = -1; sign <= 1; sign += 2) {
                float across = cy + sign * gauge;
                AddFlatRect(vertices, triangles, x0, x1, across - 0.045f, across + 0.045f, up);
            }
            if (ballasted) {
                float shoulderY = Mathf.Min(d * 0.5f - 0.16f, 1.24f);
                for (int sign = -1; sign <= 1; sign += 2) {
                    float across = cy + sign * shoulderY;
                    AddFlatRect(vertices, triangles, x0, x1, across - 0.09f, across + 0.09f, up - 0.001f);
                }
            }
            // Periodic sleeper ticks across the bed for immediate rail legibility.
            for (int i = 0; i < sleepers; i++) {
                float x = x0 + ((i + 0.5f) / sleepers) * w;
                AddFlatRect(vertices, triangles, x - 0.06f, x + 0.06f,
                    cy - sleeperSpan * 0.5f, cy + sleeperSpan * 0.5f, up - 0.002f);
            }
            var mesh = new Mesh { name = "platform track guides", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            AttachGuideMesh(parent, "platform track guides", mesh, material);
        }

        public static Mesh BuildTrackDirectionArrowMesh(int w, int d, string direction, int inboundSign = 1, int startI = 0, float up = 1.032f, Metro.Sim.TrackDiversion? diversion = null) {
            const float uturnStroke = 0.28f;
            const float uturnOuterR = 0.86f;
            const float uturnInnerR = uturnOuterR - uturnStroke;
            const float uturnMidR = (uturnOuterR + uturnInnerR) * 0.5f;
            const float uturnBendX = 0.55f;
            const float uturnTailX = -1.25f;
            const float uturnHeadBase = -0.60f;
            const float uturnTipX = -1.55f;
            const float uturnHeadHalf = 0.48f;
            const int uturnSegments = 12;
            float cy = (d - 1f) * 0.5f;
            float x0 = startI - 0.5f;
            bool terminal = string.Equals(direction, "terminal", StringComparison.Ordinal);
            bool flip = string.Equals(direction, "down", StringComparison.Ordinal);
            int inSign = inboundSign < 0 ? -1 : 1;
            int count = Mathf.Max(1, Mathf.Min(8, Mathf.RoundToInt(w / 18f)));
            var vertices = new List<Vector3>(count * (terminal ? (uturnSegments * 4 + 11) : 7));
            var triangles = new List<int>(count * (terminal ? (uturnSegments * 6 + 15) : 9));
            void AppendArrow(float cx, float cz, bool reverse, float slopeCos, float slopeSin) {
                float s = reverse ? -1f : 1f;
                Vector3 Pt(float lx, float lz) => new Vector3(
                    cx + lx * slopeCos - lz * slopeSin,
                    up,
                    cz + lx * slopeSin + lz * slopeCos);
                int qStart = vertices.Count;
                float a = s * (-1.1f), b = s * 0.4f;
                float lo = Mathf.Min(a, b), hi = Mathf.Max(a, b);
                vertices.Add(Pt(lo, -0.22f));
                vertices.Add(Pt(lo, 0.22f));
                vertices.Add(Pt(hi, 0.22f));
                vertices.Add(Pt(hi, -0.22f));
                triangles.Add(qStart); triangles.Add(qStart + 1); triangles.Add(qStart + 2);
                triangles.Add(qStart); triangles.Add(qStart + 2); triangles.Add(qStart + 3);
                int start = vertices.Count;
                if (!reverse) {
                    vertices.Add(Pt(0.4f, -0.72f));
                    vertices.Add(Pt(0.4f, 0.72f));
                    vertices.Add(Pt(1.6f, 0f));
                } else {
                    vertices.Add(Pt(-0.4f, 0.72f));
                    vertices.Add(Pt(-0.4f, -0.72f));
                    vertices.Add(Pt(-1.6f, 0f));
                }
                triangles.Add(start); triangles.Add(start + 1); triangles.Add(start + 2);
            }
            void AppendUTurn(float cx, float cz, int sign, float slopeCos, float slopeSin) {
                Vector3 Pt(float lx, float lz) {
                    float sx = sign * lx, sz = sign * lz;
                    return new Vector3(cx + sx * slopeCos - sz * slopeSin, up, cz + sx * slopeSin + sz * slopeCos);
                }
                void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 e) {
                    int st = vertices.Count;
                    vertices.Add(a); vertices.Add(b); vertices.Add(c); vertices.Add(e);
                    triangles.Add(st); triangles.Add(st + 1); triangles.Add(st + 2);
                    triangles.Add(st); triangles.Add(st + 2); triangles.Add(st + 3);
                }
                Quad(Pt(uturnTailX, -uturnOuterR), Pt(uturnTailX, -uturnInnerR),
                    Pt(uturnBendX, -uturnInnerR), Pt(uturnBendX, -uturnOuterR));
                for (int seg = 0; seg < uturnSegments; seg++) {
                    float a0 = -Mathf.PI * 0.5f + Mathf.PI * seg / uturnSegments;
                    float a1 = -Mathf.PI * 0.5f + Mathf.PI * (seg + 1) / uturnSegments;
                    float c0 = Mathf.Cos(a0), s0 = Mathf.Sin(a0);
                    float c1 = Mathf.Cos(a1), s1 = Mathf.Sin(a1);
                    Quad(
                        Pt(uturnBendX + c0 * uturnOuterR, s0 * uturnOuterR),
                        Pt(uturnBendX + c0 * uturnInnerR, s0 * uturnInnerR),
                        Pt(uturnBendX + c1 * uturnInnerR, s1 * uturnInnerR),
                        Pt(uturnBendX + c1 * uturnOuterR, s1 * uturnOuterR));
                }
                Quad(Pt(uturnHeadBase, uturnInnerR), Pt(uturnHeadBase, uturnOuterR),
                    Pt(uturnBendX, uturnOuterR), Pt(uturnBendX, uturnInnerR));
                int hs = vertices.Count;
                vertices.Add(Pt(uturnHeadBase, uturnMidR + uturnHeadHalf));
                vertices.Add(Pt(uturnHeadBase, uturnMidR - uturnHeadHalf));
                vertices.Add(Pt(uturnTipX, uturnMidR));
                triangles.Add(hs); triangles.Add(hs + 1); triangles.Add(hs + 2);
            }
            for (int i = 0; i < count; i++) {
                float x = x0 + ((i + 0.5f) / count) * w;
                float cz = cy;
                float slopeCos = 1f, slopeSin = 0f;
                if (diversion.HasValue) {
                    Metro.Sim.StationBlockAxis.TurnoutAt(w, diversion.Value, x, out double shift, out double slope);
                    cz = cy + (float)shift;
                    double angle = Math.Atan(slope);
                    slopeCos = (float)Math.Cos(angle);
                    slopeSin = (float)Math.Sin(angle);
                }
                if (terminal) {
                    AppendUTurn(x, cz, inSign, slopeCos, slopeSin);
                } else {
                    AppendArrow(x, cz, flip, slopeCos, slopeSin);
                }
            }
            var mesh = new Mesh { name = "platform direction arrows" };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        public static Mesh BuildPlatformDoorFlowArrowMesh(int w, int d, string alightSide, string boardSide, bool buildAlight, float up = 1.06f, bool outsideEdge = false, int dirSign = 1) {
            int count = Mathf.Max(1, Mathf.Min(6, Mathf.RoundToInt(w / 20f)));
            var vertices = new List<Vector3>(count * 14);
            var triangles = new List<int>(count * 18);
            void AppendLateralArrow(float cx, float cz, bool positiveZ) {
                const float shaftHalf = 0.14f;
                const float headBase = 0.12f;
                const float headHalf = 0.36f;
                if (positiveZ) {
                    AddFlatRect(vertices, triangles, cx - shaftHalf, cx + shaftHalf, cz - 0.52f, cz + headBase, up);
                    int s = vertices.Count;
                    vertices.Add(new Vector3(cx - headHalf, up, cz + headBase));
                    vertices.Add(new Vector3(cx, up, cz + 0.64f));
                    vertices.Add(new Vector3(cx + headHalf, up, cz + headBase));
                    triangles.Add(s); triangles.Add(s + 1); triangles.Add(s + 2);
                } else {
                    AddFlatRect(vertices, triangles, cx - shaftHalf, cx + shaftHalf, cz - headBase, cz + 0.52f, up);
                    int s = vertices.Count;
                    vertices.Add(new Vector3(cx + headHalf, up, cz - headBase));
                    vertices.Add(new Vector3(cx, up, cz - 0.64f));
                    vertices.Add(new Vector3(cx - headHalf, up, cz - headBase));
                    triangles.Add(s); triangles.Add(s + 1); triangles.Add(s + 2);
                }
            }
            for (int sideIdx = 0; sideIdx < 2; sideIdx++) {
                string side = sideIdx == 0 ? "left" : "right";
                float cz = sideIdx == 0
                    ? (outsideEdge ? d + 0.35f : d - 0.15f)
                    : (outsideEdge ? -1.35f : -0.85f);
                bool outPositive = sideIdx == 0;
                bool canAlight = Metro.Sim.StationTrainPose.PlatformSideAllowed(alightSide, side, true, dirSign);
                bool canBoard = Metro.Sim.StationTrainPose.PlatformSideAllowed(boardSide, side, true, dirSign);
                if (buildAlight && !canAlight) continue;
                if (!buildAlight && !canBoard) continue;
                float xShift = (canAlight && canBoard) ? (buildAlight ? -0.60f : 0.60f) : 0f;
                bool arrowPositive = buildAlight ? outPositive : !outPositive;
                for (int i = 0; i < count; i++) {
                    float cx = ((i + 0.5f) / count) * w - 0.5f + xShift;
                    AppendLateralArrow(cx, cz, arrowPositive);
                }
            }
            if (vertices.Count == 0) return null;
            var mesh = new Mesh { name = buildAlight ? "platform alight arrows" : "platform board arrows" };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        void BuildPlatformDirectionArrows(Transform parent, int w, int d, string direction, Material material, int startI = 0, float up = 1.032f, int inboundSign = 1, Metro.Sim.TrackDiversion? diversion = null) {
            var mesh = BuildTrackDirectionArrowMesh(w, d, direction, inboundSign, startI, up, diversion);
            AttachGuideMesh(parent, "platform direction arrows", mesh, material);
        }

        void BuildPlatformDerivedEdges(Transform parent, StationRailPlan plan, int depth, Material material) {
            const float up = 1.028f;
            var vertices = new List<Vector3>(plan.PreviewDerivedEdges.Count * 4);
            var triangles = new List<int>(plan.PreviewDerivedEdges.Count * 6);
            var track = plan.Track ?? plan.PreviewTrack;
            double tOx = track != null && track.HasRailOffset ? track.RailOffsetX : 0.0;
            double tOy = track != null && track.HasRailOffset ? track.RailOffsetY : 0.0;
            double tRot = plan.EffectiveRotation;
            for (int i = 0; i < plan.PreviewDerivedEdges.Count; i++) {
                var edge = plan.PreviewDerivedEdges[i];
                if (edge == null) continue;
                double ex = edge.X + (edge.HasRailOffset ? edge.RailOffsetX : 0.0);
                double ey = edge.Y + (edge.HasRailOffset ? edge.RailOffsetY : 0.0);
                Metro.Sim.StationBlockAxis.RailLocal(plan.X, plan.Y, tRot, tOx, tOy, ex, ey, out double alongStart, out _);
                float a0 = (float)Math.Round(alongStart) - 0.5f;
                float a1 = a0 + Math.Max(1, edge.Width);
                bool left = string.Equals(edge.Text("side"), "left", StringComparison.Ordinal);
                float c0 = left ? depth - 0.48f : -0.78f;
                float c1 = left ? depth - 0.22f : -0.52f;
                AddFlatRect(vertices, triangles, a0, a1, c0, c1, up);
            }
            if (triangles.Count == 0) return;
            var mesh = new Mesh { name = "platform derived edge guides" };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            AttachGuideMesh(parent, "platform derived edge guides", mesh, material);
        }

        /// <summary>
        /// The 人行道 / 草坪 tile brush's patch (plan 27 §5): a thin slab on each tile the drag
        /// would lay, in the finish's own colour, and the refusal red on the cells the outdoor
        /// rules turn away.
        /// </summary>
        public void ShowSurface(StationSurfacePreview preview) {
            if (bound && preview != null && ReferenceEquals(preview, lastSurfacePreview)) {
                StationEditSession.Ghost = Summary("surface");
                return;
            }
            ClearCells();
            if (!bound || preview == null) return;
            lastSurfacePreview = preview;
            if (preview.Erase) {
                ClearGhostObjects();
                surfaceFillVerts.Clear();
                surfaceFillTris.Clear();
                surfaceOutlineVerts.Clear();
                surfaceOutlineIndices.Clear();
                surfaceEraseModuleIds.Clear();
                surfaceEraseBounds.Clear();
                if (preview.RemoveModuleIds.Count > 0 && index != null) {
                    var seen = new HashSet<string>(preview.RemoveModuleIds.Count, StringComparer.Ordinal);
                    for (int i = 0; i < preview.RemoveModuleIds.Count; i++) {
                        var id = preview.RemoveModuleIds[i];
                        if (string.IsNullOrEmpty(id) || !seen.Add(id)) continue;
                        var mod = index.GetModule(id);
                        if (mod == null) continue;
                        bool modFlat = StationSurfaceRules.IsFlat(mod);
                        var bounds = SurfaceTileBounds(new StationCellKey(mod.X, mod.Y, mod.Z), modFlat);
                        if (StationSurfaceRules.TryReadPatches(mod.Config, out var modPatches) && modPatches.Length > 0) {
                            var polys = StationSurfacePlanner.SurfaceWorldPolygons(
                                mod.X, mod.Y, mod.HasRailOffset, mod.RailOffsetX, mod.RailOffsetY, mod.EffectiveRotation, modPatches);
                            AppendPatchedSurfaceTile(surfaceFillVerts, surfaceFillTris, surfaceOutlineVerts, surfaceOutlineIndices,
                                mod.Z, modFlat, polys, includeOutline: true);
                        } else if (mod.Axis != 0) {
                            AppendOrientedSurfaceTile(surfaceFillVerts, surfaceFillTris, surfaceOutlineVerts, surfaceOutlineIndices,
                                new StationCellKey(mod.X, mod.Y, mod.Z), modFlat, mod.Axis, includeOutline: true);
                        } else {
                            BoxFaces.AppendAxisAligned(surfaceFillVerts, surfaceFillTris, bounds.center, bounds.size);
                            bounds.Expand(SelectionPad * 2f);
                            AppendWireBoxLines(surfaceOutlineVerts, surfaceOutlineIndices, bounds);
                        }
                        surfaceEraseModuleIds.Add(id);
                        surfaceEraseBounds.Add(bounds);
                    }
                } else if (preview.Cells.Count > 0) {
                    for (int i = 0; i < preview.Cells.Count; i++) {
                        var cell = preview.Cells[i];
                        var held = index != null ? StationSurfacePlanner.ModuleAt(index, cell.X, cell.Y, cell.Z) : null;
                        bool flat = held != null ? StationSurfaceRules.IsFlat(held) : preview.Flat;
                        int tileAxis = held != null ? held.Axis : 0;
                        var bounds = SurfaceTileBounds(cell, flat);
                        if (tileAxis != 0) {
                            AppendOrientedSurfaceTile(surfaceFillVerts, surfaceFillTris, surfaceOutlineVerts, surfaceOutlineIndices,
                                cell, flat, tileAxis, includeOutline: true);
                        } else {
                            BoxFaces.AppendAxisAligned(surfaceFillVerts, surfaceFillTris, bounds.center, bounds.size);
                            bounds.Expand(SelectionPad * 2f);
                            AppendWireBoxLines(surfaceOutlineVerts, surfaceOutlineIndices, bounds);
                        }
                        if (held != null && !string.IsNullOrEmpty(held.Id)) {
                            surfaceEraseModuleIds.Add(held.Id);
                            surfaceEraseBounds.Add(bounds);
                        }
                    }
                }
                if (surfaceFillTris.Count > 0) {
                    UploadSurfaceBatch(ref surfaceFillBatch, ref surfaceFillMesh, "surface fill batch",
                        surfaceFillVerts, surfaceFillTris, MeshTopology.Triangles, RemoveFillMaterial());
                    UploadSurfaceBatch(ref surfaceOutlineBatch, ref surfaceOutlineMesh, "surface outline batch",
                        surfaceOutlineVerts, surfaceOutlineIndices, MeshTopology.Lines, RefusalOutlineMaterial());
                    StationEditSession.Ghost = Summary("surface");
                    return;
                }
            }
            if (!preview.Erase && preview.RemoveModuleIds.Count > 0) {
                // Cut replaced outdoor surface tiles out of the existing pavement so a flat
                // replacement preview (4 mm) is not buried inside a raised tile (10 cm).
                HideSurfacePreviewModules(CurrentWorld(), preview.RemoveModuleIds);
            }
            int addSurfaceAxis = StationToolSelection.BuildAxis;
            if (preview.Cells.Count > 0) {
                int rgb = StationSurfaceTool.ColourFor(preview.Type, preview.Variant, preview.Erase);
                var colour = new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 0.5f);
                var material = CellMaterial(!preview.Erase, colour);
                surfaceFillVerts.Clear();
                surfaceFillTris.Clear();
                for (int i = 0; i < preview.Cells.Count; i++) {
                    StationEditDraft draft = i < preview.Adds.Count ? preview.Adds[i] : null;
                    if (draft != null && StationSurfaceRules.TryReadPatches(draft, out var draftPatches) && draftPatches.Length > 0) {
                        var polys = StationSurfacePlanner.SurfaceWorldPolygons(
                            draft.X, draft.Y, draft.HasRailOffset, draft.RailOffsetX, draft.RailOffsetY, draft.EffectiveRotation, draftPatches);
                        AppendPatchedSurfaceTile(surfaceFillVerts, surfaceFillTris, null, null,
                            draft.Z, preview.Flat, polys, includeOutline: false);
                    } else if (addSurfaceAxis != 0) {
                        AppendOrientedSurfaceTile(surfaceFillVerts, surfaceFillTris, null, null,
                            preview.Cells[i], preview.Flat, addSurfaceAxis, includeOutline: false);
                    } else {
                        var bounds = SurfaceTileBounds(preview.Cells[i], preview.Flat);
                        BoxFaces.AppendAxisAligned(surfaceFillVerts, surfaceFillTris, bounds.center, bounds.size);
                    }
                }
                UploadSurfaceBatch(ref surfaceFillBatch, ref surfaceFillMesh, "surface fill batch",
                    surfaceFillVerts, surfaceFillTris, MeshTopology.Triangles, material);
            }
            if (preview.Refused.Count > 0) {
                var red = CellMaterial(false, new Color(1f, 0.27f, 0.2f, 0.42f));
                surfaceRefusedVerts.Clear();
                surfaceRefusedTris.Clear();
                for (int i = 0; i < preview.Refused.Count; i++) {
                    var cell = preview.Refused[i];
                    bool flatBounds = preview.Flat &&
                        !(index != null && StationSurfacePlanner.ModuleAt(index, cell.X, cell.Y, cell.Z) is { } held && !StationSurfaceRules.IsFlat(held));
                    if (addSurfaceAxis != 0) {
                        AppendOrientedSurfaceTile(surfaceRefusedVerts, surfaceRefusedTris, null, null,
                            cell, flatBounds, addSurfaceAxis, includeOutline: false);
                    } else {
                        var bounds = SurfaceTileBounds(cell, flatBounds);
                        BoxFaces.AppendAxisAligned(surfaceRefusedVerts, surfaceRefusedTris, bounds.center, bounds.size);
                    }
                }
                UploadSurfaceBatch(ref surfaceRefusedBatch, ref surfaceRefusedMesh, "surface refused batch",
                    surfaceRefusedVerts, surfaceRefusedTris, MeshTopology.Triangles, red);
            }
            StationEditSession.Ghost = Summary("surface");
        }

        void UploadSurfaceBatch(ref GameObject batch, ref Mesh mesh, string name,
            List<Vector3> verts, List<int> indices, MeshTopology topology, Material material) {
            if (mesh == null) {
                mesh = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                mesh.MarkDynamic();
                batch = new GameObject(name);
                batch.transform.SetParent(transform, false);
                batch.AddComponent<MeshFilter>().sharedMesh = mesh;
                var renderer = batch.AddComponent<MeshRenderer>();
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            mesh.Clear();
            if (indices.Count > 0) {
                mesh.SetVertices(verts);
                if (topology == MeshTopology.Triangles) {
                    mesh.SetTriangles(indices, 0);
                } else {
                    mesh.SetIndices(indices, topology, 0);
                }
                mesh.RecalculateBounds();
            }
            batch.GetComponent<MeshRenderer>().sharedMaterial = material;
            batch.SetActive(indices.Count > 0);
        }

        static void AppendWireBoxLines(List<Vector3> verts, List<int> indices, Bounds bounds) {
            int b = verts.Count;
            var min = bounds.min;
            var max = bounds.max;
            verts.Add(new Vector3(min.x, min.y, min.z));
            verts.Add(new Vector3(max.x, min.y, min.z));
            verts.Add(new Vector3(max.x, min.y, max.z));
            verts.Add(new Vector3(min.x, min.y, max.z));
            verts.Add(new Vector3(min.x, max.y, min.z));
            verts.Add(new Vector3(max.x, max.y, min.z));
            verts.Add(new Vector3(max.x, max.y, max.z));
            verts.Add(new Vector3(min.x, max.y, max.z));
            // Bottom loop
            indices.Add(b + 0); indices.Add(b + 1);
            indices.Add(b + 1); indices.Add(b + 2);
            indices.Add(b + 2); indices.Add(b + 3);
            indices.Add(b + 3); indices.Add(b + 0);
            // Top loop
            indices.Add(b + 4); indices.Add(b + 5);
            indices.Add(b + 5); indices.Add(b + 6);
            indices.Add(b + 6); indices.Add(b + 7);
            indices.Add(b + 7); indices.Add(b + 4);
            // Vertical edges
            indices.Add(b + 0); indices.Add(b + 4);
            indices.Add(b + 1); indices.Add(b + 5);
            indices.Add(b + 2); indices.Add(b + 6);
            indices.Add(b + 3); indices.Add(b + 7);
        }

        static void AppendPatchedSurfaceTile(List<Vector3> fillVerts, List<int> fillTris,
            List<Vector3> lineVerts, List<int> lineIndices, int z, bool flat,
            List<Metro.Sim.PlanPoint[]> polys, bool includeOutline) {
            float h = (float)(flat ? StationFootprints.OutdoorSurfaceFlatHeight : StationFootprints.OutdoorSurfaceHeight);
            float y0 = z + 1f;
            float y1 = y0 + h;
            for (int p = 0; p < polys.Count; p++) {
                var poly = polys[p];
                int n = poly.Length;
                if (n < 3) continue;
                // Top cap (+Y in Unity; CCW in doc XY -> CW in Unity XZ viewed from +Y => (0, i+1, i))
                int topBase = fillVerts.Count;
                for (int i = 0; i < n; i++) fillVerts.Add(new Vector3((float)poly[i].X, y1, (float)poly[i].Y));
                for (int i = 1; i + 1 < n; i++) {
                    fillTris.Add(topBase);
                    fillTris.Add(topBase + i + 1);
                    fillTris.Add(topBase + i);
                }
                // Bottom cap (-Y)
                int botBase = fillVerts.Count;
                for (int i = 0; i < n; i++) fillVerts.Add(new Vector3((float)poly[i].X, y0, (float)poly[i].Y));
                for (int i = 1; i + 1 < n; i++) {
                    fillTris.Add(botBase);
                    fillTris.Add(botBase + i);
                    fillTris.Add(botBase + i + 1);
                }
                // Side walls
                for (int i = 0; i < n; i++) {
                    var a = poly[i];
                    var b = poly[(i + 1) % n];
                    int s = fillVerts.Count;
                    fillVerts.Add(new Vector3((float)a.X, y0, (float)a.Y));
                    fillVerts.Add(new Vector3((float)b.X, y0, (float)b.Y));
                    fillVerts.Add(new Vector3((float)b.X, y1, (float)b.Y));
                    fillVerts.Add(new Vector3((float)a.X, y1, (float)a.Y));
                    fillTris.Add(s); fillTris.Add(s + 2); fillTris.Add(s + 1);
                    fillTris.Add(s); fillTris.Add(s + 3); fillTris.Add(s + 2);
                }
                if (!includeOutline || lineVerts == null || lineIndices == null) continue;
                int lb = lineVerts.Count;
                float oy0 = y0 - SelectionPad, oy1 = y1 + SelectionPad;
                for (int i = 0; i < n; i++) lineVerts.Add(new Vector3((float)poly[i].X, oy0, (float)poly[i].Y));
                for (int i = 0; i < n; i++) lineVerts.Add(new Vector3((float)poly[i].X, oy1, (float)poly[i].Y));
                for (int i = 0; i < n; i++) {
                    int next = (i + 1) % n;
                    lineIndices.Add(lb + i); lineIndices.Add(lb + next);
                    lineIndices.Add(lb + n + i); lineIndices.Add(lb + n + next);
                    lineIndices.Add(lb + i); lineIndices.Add(lb + n + i);
                }
            }
        }

        static void AppendOrientedSurfaceTile(List<Vector3> fillVerts, List<int> fillTris,
            List<Vector3> lineVerts, List<int> lineIndices, StationCellKey cell, bool flat, int axis, bool includeOutline) {
            float h = (float)(flat ? StationFootprints.OutdoorSurfaceFlatHeight : StationFootprints.OutdoorSurfaceHeight);
            Metro.Sim.StationBlockAxis.OrientedCellCenter(cell.X, cell.Y, axis, out double cx, out double cy);
            var center = StationCoordinates.Point(new Vector3((float)cx, (float)cy, cell.Z + 1f + h * 0.5f));
            var rot = Quaternion.Euler(0f, -axis, 0f);
            int vStart = fillVerts.Count;
            BoxFaces.AppendAxisAligned(fillVerts, fillTris, Vector3.zero, new Vector3(1f, h, 1f));
            for (int i = vStart; i < fillVerts.Count; i++) fillVerts[i] = center + rot * fillVerts[i];
            if (!includeOutline || lineVerts == null || lineIndices == null) return;
            float pad = SelectionPad;
            Vector3 half = new Vector3(0.5f + pad, h * 0.5f + pad, 0.5f + pad);
            int b = lineVerts.Count;
            lineVerts.Add(center + rot * new Vector3(-half.x, -half.y, -half.z));
            lineVerts.Add(center + rot * new Vector3( half.x, -half.y, -half.z));
            lineVerts.Add(center + rot * new Vector3( half.x, -half.y,  half.z));
            lineVerts.Add(center + rot * new Vector3(-half.x, -half.y,  half.z));
            lineVerts.Add(center + rot * new Vector3(-half.x,  half.y, -half.z));
            lineVerts.Add(center + rot * new Vector3( half.x,  half.y, -half.z));
            lineVerts.Add(center + rot * new Vector3( half.x,  half.y,  half.z));
            lineVerts.Add(center + rot * new Vector3(-half.x,  half.y,  half.z));
            lineIndices.Add(b + 0); lineIndices.Add(b + 1); lineIndices.Add(b + 1); lineIndices.Add(b + 2);
            lineIndices.Add(b + 2); lineIndices.Add(b + 3); lineIndices.Add(b + 3); lineIndices.Add(b + 0);
            lineIndices.Add(b + 4); lineIndices.Add(b + 5); lineIndices.Add(b + 5); lineIndices.Add(b + 6);
            lineIndices.Add(b + 6); lineIndices.Add(b + 7); lineIndices.Add(b + 7); lineIndices.Add(b + 4);
            lineIndices.Add(b + 0); lineIndices.Add(b + 4); lineIndices.Add(b + 1); lineIndices.Add(b + 5);
            lineIndices.Add(b + 2); lineIndices.Add(b + 6); lineIndices.Add(b + 3); lineIndices.Add(b + 7);
        }

        /// <summary>An outdoor paving tile's authored slab (10 cm raised, or 4 mm flush) standing on top of the floor cell.</summary>
        static Bounds SurfaceTileBounds(StationCellKey cell, bool flat = false) {
            float height = (float)(flat ? StationFootprints.OutdoorSurfaceFlatHeight : StationFootprints.OutdoorSurfaceHeight);
            var a = StationCoordinates.Point(new Vector3(cell.X, cell.Y, cell.Z + 1f));
            var b = StationCoordinates.Point(new Vector3(cell.X + 1f, cell.Y + 1f,
                cell.Z + 1f + height));
            var min = Vector3.Min(a, b);
            var max = Vector3.Max(a, b);
            return new Bounds((min + max) * 0.5f, max - min);
        }

        /// <summary>A 2 cm slab standing just proud of one cell face, in document axes.</summary>
        static Bounds FaceBounds(StationCellKey cell, StationFace face) =>
            FaceBounds(cell, face, new StationCutRect(0, 1, 0, 1));

        /// <summary>A 2 cm slab standing just proud of one cut rectangle's face, in document axes.</summary>
        static Bounds FaceBounds(StationCellKey cell, StationFace face, StationCutRect rect) {
            const double pad = 0.02;
            double x0 = cell.X + rect.X0, x1 = cell.X + rect.X1;
            double y0 = cell.Y + rect.Y0, y1 = cell.Y + rect.Y1;
            double z0 = cell.Z, z1 = cell.Z + 1;
            switch (face) {
                case StationFace.Top: z0 = z1; z1 = z1 + pad; break;
                case StationFace.Bottom: z1 = z0; z0 = z0 - pad; break;
                case StationFace.N: y0 = y1; y1 = y1 + pad; break;
                case StationFace.S: y1 = y0; y0 = y0 - pad; break;
                case StationFace.E: x0 = x1; x1 = x1 + pad; break;
                default: x1 = x0; x0 = x0 - pad; break;
            }
            var a = StationCoordinates.Point(new Vector3((float)x0, (float)y0, (float)z0));
            var b = StationCoordinates.Point(new Vector3((float)x1, (float)y1, (float)z1));
            var min = Vector3.Min(a, b);
            var max = Vector3.Max(a, b);
            return new Bounds((min + max) * 0.5f, max - min);
        }

        /// <summary>
        /// Hide the placed piece a move carries, so the player sees only the ghost. The
        /// original record is untouched: an invalid drop or a cancel restores this view.
        /// </summary>
        public void HideCarried(string moduleId) {
            RestoreCarried();
            carriedId = moduleId ?? "";
            ClearHover();
            ClearLayer(selectedOwned);
            if (string.IsNullOrEmpty(moduleId)) return;
            var world = CurrentWorld();
            if (world == null) return;
            foreach (var record in world.Records) {
                if (record?.View == null) continue;
                if (string.Equals(record.ModuleId, moduleId, StringComparison.Ordinal)) {
                    hidden.Add(new Restorable { View = record.View, Active = record.View.activeSelf });
                    record.View.SetActive(false);
                } else if (record.SourceIds != null && record.SourceIds.Length > 0) {
                    int sourceIndex = Array.IndexOf(record.SourceIds, moduleId);
                    if (sourceIndex >= 0) {
                        var batches = record.View.GetComponentsInChildren<Views.StationInstancedSurfaceBatch>(true);
                        for (int b = 0; b < batches.Length; b++) {
                            var batch = batches[b];
                            if (batch == null) continue;
                            batch.HideSource(sourceIndex);
                            hiddenInstanced.Add(new RestorableInstanced(batch, sourceIndex));
                        }
                    }
                }
            }
        }

        /// <summary>Put the carried original back (cancel, refusal, commit, station switch).</summary>
        public void RestoreCarried() {
            foreach (var entry in hidden) {
                if (entry.View != null) entry.View.SetActive(entry.Active);
            }
            hidden.Clear();
            for (int i = 0; i < hiddenInstanced.Count; i++) {
                var entry = hiddenInstanced[i];
                if (entry.Batch != null) entry.Batch.UnhideSource(entry.SourceIndex);
            }
            hiddenInstanced.Clear();
            carriedId = "";
            if (selectedId.Length > 0) Select(index?.GetModule(selectedId));
        }

        /// <summary>
        /// Draw the selection mark around one placed module: the source's **rendered** bounds
        /// padded by <see cref="SelectionPad"/> drawn as a thin `#55b6ff` line box (the web's
        /// `refreshSelection`). Two things were wrong here before (plan 22 §3):
        ///
        /// * Both branches passed the nullable <c>selectMaterial</c> field, which nothing ever
        ///   initialised; `BuildBox` then assigned a null material and every selection drew
        ///   Unity's magenta missing-material. The material is now acquired here, through
        ///   <see cref="SelectionMaterial"/>.
        /// * The geometry was a 12-prism cage built from the **clearance** box scaled by 1.06,
        ///   so a stair selected a volume three times its drawn size. The source pads by a fixed
        ///   0.06 m and draws a line box, and the module's own group is what it measures.
        /// </summary>
        public void Select(StationModuleRecord module) {
            ClearLayer(selectedOwned);
            selectedId = module?.Id ?? "";
            if (module == null) return;
            var world = CurrentWorld();
            bool isTrack = string.Equals(module.Type, "track", StringComparison.Ordinal);
            var outlineMat = isTrack ? TrackSelectionMaterial() : SelectionMaterial();
            BuildModuleOutline(module, outlineMat, selectedOwned);
            BuildDirectionArrowOverlay(module, selectedOwned, selected: true);
            if (world != null) BuildSurfaceOverlay(module.Id, selectedOwned, FillMaterial(false));
            if (hoveredId == selectedId) ClearLayer(hoverOwned);
        }

        void BuildModuleOutline(string moduleId, Material material, List<GameObject> into, float pad = SelectionPad) {
            if (string.IsNullOrEmpty(moduleId)) return;
            BuildModuleOutline(FindModule(moduleId), material, into, pad);
        }

        void BuildModuleOutline(StationModuleRecord module, Material material, List<GameObject> into, float pad = SelectionPad) {
            if (module == null) return;
            var world = CurrentWorld();
            bool isTrack = string.Equals(module.Type, "track", StringComparison.Ordinal);
            if (isTrack && module.Diversion.HasValue &&
                TryOrientedSelectionBounds(world, module, out var curveCenter, out var curveSize, out var curveRot, pad)) {
                BuildTurnoutSelectionOutline(module, curveCenter, curveSize, curveRot, material, into);
            } else if (TryOrientedSelectionBounds(world, module, out var obbCenter, out var obbSize, out var obbRot, pad)) {
                BuildOrientedLineBox(obbCenter, obbSize, obbRot, material, into);
            } else if (TrySelectionBounds(world, module, out var bounds)) {
                BuildLineBox(bounds, material, into);
            }
        }

        static Quaternion ObbRotation(double ux, double uy) =>
            Quaternion.Euler(0f, -(float)(Math.Atan2(uy, ux) * Metro.Sim.StationBlockAxis.RadToDeg), 0f);

        static bool TryObbFromDocumentBox(StationBox box, out Vector3 worldCenter, out Vector3 size, out Quaternion yawRotation) {
            worldCenter = default;
            size = default;
            yawRotation = Quaternion.identity;
            if (!box.HasObb) return false;
            worldCenter = StationCoordinates.Point(new Vector3(
                (float)box.ObbCx, (float)box.ObbCy, (float)((box.Z0 + box.Z1) * 0.5)));
            size = new Vector3(
                (float)(box.ObbHw * 2.0),
                (float)(box.Z1 - box.Z0),
                (float)(box.ObbHd * 2.0));
            yawRotation = ObbRotation(box.ObbUx, box.ObbUy);
            return true;
        }

        /// <summary>Native horizontal orientation of a placed module, including wall/bracket faces and custom axes.</summary>
        public static Quaternion ModuleOutlineRotation(StationModuleRecord module) {
            if (module == null) return Quaternion.identity;
            if (StationBracketFaces.TryPose(module.Config, out var face) ||
                StationBracketFaces.TryWallFace(module.Config, out face)) {
                return Quaternion.Euler(0f, -90f * (float)face.Turn, 0f);
            }
            if (string.Equals(module.Type, "road", StringComparison.Ordinal)) {
                var roadFrame = StationRoadLayout.Frame(StationRoadRecord.FromFacts(module.Facts));
                if (!roadFrame.Aligned) return ObbRotation(roadFrame.AlongX, roadFrame.AlongY);
                return Quaternion.identity;
            }
            if ((string.Equals(module.Type, "escalator", StringComparison.Ordinal) ||
                 string.Equals(module.Type, "walkway", StringComparison.Ordinal) ||
                 string.Equals(module.Type, "stair", StringComparison.Ordinal)) &&
                module.Axis == 0 && module.From.HasValue && module.To.HasValue) {
                double dx = module.To.Value.X - module.From.Value.X;
                double dy = module.To.Value.Y - module.From.Value.Y;
                if (dx * dx + dy * dy > 1e-8) {
                    return Quaternion.Euler(0f, -(float)(Math.Atan2(dy, dx) * Metro.Sim.StationBlockAxis.RadToDeg), 0f);
                }
            }
            return ModulePlacement.Rotation(module.Facts);
        }

        static bool IsAxisAlignedMatrix3x3(Matrix4x4 m) {
            for (int col = 0; col < 3; col++) {
                int nonZero = 0;
                if (Mathf.Abs(m[0, col]) > 1e-4f) nonZero++;
                if (Mathf.Abs(m[1, col]) > 1e-4f) nonZero++;
                if (Mathf.Abs(m[2, col]) > 1e-4f) nonZero++;
                if (nonZero > 1) return false;
            }
            return true;
        }

        static void EncapsulateMeshInFrame(Mesh mesh, Matrix4x4 toFrame, ref bool any, ref Bounds localBounds) {
            if (!mesh) return;
            if (!IsAxisAlignedMatrix3x3(toFrame) && mesh.isReadable) {
                var verts = mesh.vertices;
                if (verts != null && verts.Length > 0) {
                    for (int i = 0; i < verts.Length; i++) {
                        var lp = toFrame.MultiplyPoint3x4(verts[i]);
                        if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                        else localBounds.Encapsulate(lp);
                    }
                    return;
                }
            }
            var lb = mesh.bounds;
            for (int c = 0; c < 8; c++) {
                var lp = toFrame.MultiplyPoint3x4(new Vector3(
                    (c & 1) == 0 ? lb.min.x : lb.max.x,
                    (c & 2) == 0 ? lb.min.y : lb.max.y,
                    (c & 4) == 0 ? lb.min.z : lb.max.z));
                if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                else localBounds.Encapsulate(lp);
            }
        }

        static bool IsNonCardinalYaw(Quaternion rotation) {
            float yawRad = rotation.eulerAngles.y * Mathf.Deg2Rad;
            return Mathf.Abs(Mathf.Sin(2f * yawRad)) > 1e-4f;
        }

        Material TrackSelectionMaterial() {
            if (trackSelectMaterial != null) return trackSelectMaterial;
            trackSelectMaterial = CreateUnlitTransparent("edit track selection box", new Color(0x55 / 255f, 0xb6 / 255f, 1f, 1f));
            if (trackSelectMaterial.HasProperty("_ZTest"))
                trackSelectMaterial.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.Always);
            trackSelectMaterial.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Overlay;
            return trackSelectMaterial;
        }

        /// <summary>
        /// Measure the tight oriented bounding box of a placed module in its native orientation
        /// (exact vertices whenever a child mesh or batched span is non-axis-aligned relative to the
        /// module's yaw frame, and exact 8-corner bounds otherwise).
        /// </summary>
        public static bool TryOrientedSelectionBounds(StationWorldView world, StationModuleRecord module,
            out Vector3 worldCenter, out Vector3 size, out Quaternion yawRotation, float pad = SelectionPad) {
            worldCenter = default;
            size = default;
            if (module == null) { yawRotation = Quaternion.identity; return false; }
            yawRotation = ModuleOutlineRotation(module);
            if (!IsNonCardinalYaw(yawRotation) && !module.Diversion.HasValue) {
                yawRotation = Quaternion.identity;
            }
            var invRot = Quaternion.Inverse(yawRotation);
            var invRotMatrix = Matrix4x4.Rotate(invRot);
            bool isExit = string.Equals(module.Type, "exit", StringComparison.Ordinal);
            bool isRoad = string.Equals(module.Type, "road", StringComparison.Ordinal);
            bool any = false;
            var localBounds = default(Bounds);
            static bool IsRoadFixture(MeshFilter filter) {
                var piece = filter ? filter.GetComponentInParent<Views.RoadPiece>() : null;
                if (piece == null) return false;
                return string.Equals(piece.role, "signal", StringComparison.Ordinal) ||
                       string.Equals(piece.role, "pedestrian-signal", StringComparison.Ordinal) ||
                       string.Equals(piece.role, "street-lamp", StringComparison.Ordinal);
            }
            void EncapsulateFilter(MeshFilter filter) {
                var mesh = filter ? filter.sharedMesh : null;
                if (!mesh) return;
                if (isRoad && IsRoadFixture(filter)) return;
                if (filter.TryGetComponent<MeshRenderer>(out var mr) && mr.forceRenderingOff) return;
                if (string.Equals(filter.gameObject.name, "preview-direction-arrow", StringComparison.Ordinal)) return;
                EncapsulateMeshInFrame(mesh, invRotMatrix * filter.transform.localToWorldMatrix, ref any, ref localBounds);
            }
            if (world != null && !string.IsNullOrEmpty(module.Id)) {
                foreach (var record in world.Records) {
                    if (record?.View == null) continue;
                    if (string.Equals(record.ModuleId, module.Id, StringComparison.Ordinal)) {
                        foreach (var filter in record.View.GetComponentsInChildren<MeshFilter>(true)) {
                            if (isExit && IsInExitLiftShell(filter.transform, record.View.transform)) continue;
                            EncapsulateFilter(filter);
                        }
                        continue;
                    }
                    if (record.SourceIds != null && record.SourceIds.Length > 0) {
                        int sourceIndex = Array.IndexOf(record.SourceIds, module.Id);
                        if (sourceIndex < 0) continue;
                        if (record.View.TryGetComponent<Views.StationInstancedSurfaceBatch>(out var batch) &&
                            batch.SharedMesh != null &&
                            batch.TryGetSourceRange(sourceIndex, out int instStart, out int instCount)) {
                            for (int k = 0; k < instCount; k++) {
                                EncapsulateMeshInFrame(batch.SharedMesh, invRotMatrix * batch.Matrices[instStart + k], ref any, ref localBounds);
                            }
                        } else if (record.SourceSpans != null && record.SourceSpans.Length > 0) {
                            foreach (var filter in record.View.GetComponentsInChildren<MeshFilter>(true)) {
                                var mesh = filter ? filter.sharedMesh : null;
                                if (!mesh || !mesh.isReadable || mesh.subMeshCount != 1 || mesh.GetTopology(0) != MeshTopology.Triangles) continue;
                                var verts = mesh.vertices;
                                var tris = mesh.GetTriangles(0);
                                var toFrame = invRotMatrix * filter.transform.localToWorldMatrix;
                                for (int s = 0; s < record.SourceSpans.Length; s++) {
                                    var span = record.SourceSpans[s];
                                    if (span.SourceIndex != sourceIndex) continue;
                                    int end = Math.Min(tris.Length, (span.StartTriangle + span.TriangleCount) * 3);
                                    for (int ti = span.StartTriangle * 3; ti < end; ti++) {
                                        int vi = tris[ti];
                                        if ((uint)vi >= (uint)verts.Length) continue;
                                        var lp = toFrame.MultiplyPoint3x4(verts[vi]);
                                        if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                                        else localBounds.Encapsulate(lp);
                                    }
                                }
                            }
                        } else if (record.SourceBounds != null && sourceIndex < record.SourceBounds.Length &&
                                   !record.SourceBounds[sourceIndex].IsEmpty) {
                            var sb = record.SourceBounds[sourceIndex];
                            if (TryObbFromDocumentBox(sb, out var sbCenter, out var sbSize, out var sbRot)) {
                                var toFrame = invRotMatrix * Matrix4x4.TRS(sbCenter, sbRot, Vector3.one);
                                var half = sbSize * 0.5f;
                                for (int c = 0; c < 8; c++) {
                                    var lp = toFrame.MultiplyPoint3x4(new Vector3(
                                        (c & 1) == 0 ? -half.x : half.x,
                                        (c & 2) == 0 ? -half.y : half.y,
                                        (c & 4) == 0 ? -half.z : half.z));
                                    if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                                    else localBounds.Encapsulate(lp);
                                }
                            } else {
                                var wb = WorldFromDocument(sb);
                                for (int c = 0; c < 8; c++) {
                                    var lp = invRot * new Vector3(
                                        (c & 1) == 0 ? wb.min.x : wb.max.x,
                                        (c & 2) == 0 ? wb.min.y : wb.max.y,
                                        (c & 4) == 0 ? wb.min.z : wb.max.z);
                                    if (!any) { localBounds = new Bounds(lp, Vector3.zero); any = true; }
                                    else localBounds.Encapsulate(lp);
                                }
                            }
                        }
                    }
                }
                var attachedBay = FindAttachedExitLiftShell(world, world.Index, module);
                if (attachedBay != null) {
                    foreach (var filter in attachedBay.GetComponentsInChildren<MeshFilter>(true)) {
                        EncapsulateFilter(filter);
                    }
                }
            }
            if (!any && string.Equals(module.Type, "road", StringComparison.Ordinal) &&
                !string.IsNullOrEmpty(module.Id) &&
                Views.StationRoadRenderer.Current != null &&
                Views.StationRoadRenderer.Current.TryGetRoadView(module.Id, out var roadViewGo) &&
                roadViewGo != null) {
                foreach (var filter in roadViewGo.GetComponentsInChildren<MeshFilter>(true)) {
                    EncapsulateFilter(filter);
                }
            }
            if (!any) {
                if (string.Equals(module.Type, "track", StringComparison.Ordinal)) {
                    int w = Math.Max(1, module.Width);
                    int d = Math.Max(1, module.Depth);
                    Metro.Sim.StationBlockAxis.RailPoint(module.X, module.Y, module.EffectiveRotation,
                        module.RailOffsetX, module.RailOffsetY, (w - 1) * 0.5, (d - 1) * 0.5, out double cx, out double cy);
                    worldCenter = StationCoordinates.Point(new Vector3((float)(cx + 0.5), (float)(cy + 0.5), module.Z + 0.5f));
                    size = new Vector3(w + pad * 2f, 1f + pad * 2f, d + pad * 2f);
                    yawRotation = ModulePlacement.Rotation(module.Facts);
                    return true;
                }
                if (StationFootprints.TryClearance(module, out var box, out _) && !box.IsEmpty) {
                    if (TryObbFromDocumentBox(box, out worldCenter, out size, out yawRotation)) {
                        size += Vector3.one * (pad * 2f);
                        return true;
                    }
                    var fallback = WorldFromDocument(box);
                    fallback.Expand(pad * 2f);
                    worldCenter = fallback.center;
                    size = fallback.size;
                    yawRotation = Quaternion.identity;
                    return true;
                }
                return false;
            }
            localBounds.Expand(pad * 2f);
            worldCenter = yawRotation * localBounds.center;
            size = localBounds.size;
            return true;
        }

        void BuildTurnoutSelectionOutline(StationModuleRecord module, Vector3 worldCenter, Vector3 size,
            Quaternion yawRot, Material material, List<GameObject> into) {
            int w = Math.Max(1, module.Width);
            int d = Math.Max(1, module.Depth);
            int steps = Math.Max(2, w * 2);
            double cy = (d - 1) * 0.5;
            var origin = StationCoordinates.Point(new Vector3(module.X + 0.5f, module.Y + 0.5f, module.Z))
                + ModulePlacement.AnchorOffset(module.Facts);
            float yMin = worldCenter.y - size.y * 0.5f - origin.y;
            float yMax = worldCenter.y + size.y * 0.5f - origin.y;
            var verts = new List<Vector3>((steps + 1) * 4);
            var lines = new List<int>(steps * 8 + 12);
            for (int i = 0; i <= steps; i++) {
                double x = w * (double)i / steps - 0.5;
                Metro.Sim.StationBlockAxis.TurnoutAt(w, module.Diversion, x, out double shift, out double slope);
                double hyp = Math.Sqrt(1.0 + slope * slope);
                for (int sIdx = 0; sIdx < 2; sIdx++) {
                    int side = sIdx == 0 ? -1 : 1;
                    double lateral = side * (cy + 0.56) / hyp;
                    float lx = (float)(x - lateral * slope);
                    float lz = (float)(cy + shift + lateral);
                    int k = verts.Count;
                    verts.Add(new Vector3(lx, yMin, lz));
                    verts.Add(new Vector3(lx, yMax, lz));
                    if (i > 0) {
                        lines.Add(k - 4); lines.Add(k);
                        lines.Add(k - 3); lines.Add(k + 1);
                    }
                    if (i == 0 || i == steps) {
                        lines.Add(k); lines.Add(k + 1);
                        if (side == 1) {
                            lines.Add(k - 2); lines.Add(k);
                            lines.Add(k - 1); lines.Add(k + 1);
                        }
                    }
                }
            }
            var mesh = new Mesh { name = "turnout selection box" };
            mesh.SetVertices(verts);
            mesh.SetIndices(lines, MeshTopology.Lines, 0);
            mesh.RecalculateBounds();
            var go = new GameObject("selection box");
            go.transform.SetParent(transform, false);
            go.transform.SetPositionAndRotation(origin, yawRot);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            overlayMeshes.Add(mesh);
            (into ?? owned).Add(go);
        }

        public void ClearSelection() { selectedId = ""; ClearLayer(selectedOwned); }
        public void ClearHover() { hoveredId = ""; ClearLayer(hoverOwned); }

        public void Hover(StationModuleRecord module) {
            var id = module?.Id ?? "";
            if (id == hoveredId) return;
            ClearHover();
            hoveredId = id;
            if (id.Length > 0 && id != selectedId && id != carriedId) {
                BuildDirectionArrowOverlay(module, hoverOwned, selected: false);
                BuildSurfaceOverlay(id, hoverOwned, FillMaterial(true));
            }
        }

        /// <summary>Blue hover highlight over one sub-hierarchy (e.g. an auto-generated road street lamp or signal).</summary>
        public void HoverTransform(Transform target, string key) {
            var hoverKey = string.IsNullOrEmpty(key) ? "" : "road-fixture:" + key;
            if (hoverKey == hoveredId) return;
            ClearHover();
            if (target == null || hoverKey.Length == 0) return;
            hoveredId = hoverKey;
            foreach (var filter in target.GetComponentsInChildren<MeshFilter>(true)) {
                var source = filter.GetComponent<MeshRenderer>();
                var mesh = filter.sharedMesh;
                if (!source || !mesh) continue;
                AddSurfaceOverlayMesh(hoverKey, source, mesh, hoverOwned, FillMaterial(true));
            }
            RefreshSurfaceLinks();
        }

        /// <summary>Red delete highlight over one sub-hierarchy (e.g. an auto-generated road street lamp or signal).</summary>
        public void ShowTransformRemove(Transform target, string key) {
            ClearGhost();
            ClearCells();
            if (target == null) return;
            var yawRot = Quaternion.Euler(0f, target.eulerAngles.y, 0f);
            if (!IsNonCardinalYaw(yawRot)) yawRot = Quaternion.identity;
            var invRotMatrix = Matrix4x4.Rotate(Quaternion.Inverse(yawRot));
            var localBounds = default(Bounds);
            bool hasBounds = false;
            foreach (var filter in target.GetComponentsInChildren<MeshFilter>(true)) {
                var source = filter.GetComponent<MeshRenderer>();
                var mesh = filter.sharedMesh;
                if (!source || !mesh) continue;
                AddSurfaceOverlayMesh(key ?? "road-fixture", source, mesh, cellOwned, RemoveFillMaterial());
                EncapsulateMeshInFrame(mesh, invRotMatrix * filter.transform.localToWorldMatrix, ref hasBounds, ref localBounds);
            }
            if (hasBounds) {
                localBounds.Expand(SelectionPad * 2f);
                BuildOrientedLineBox(yawRot * localBounds.center, localBounds.size, yawRot, RefusalOutlineMaterial(), cellOwned);
            }
            RefreshSurfaceLinks();
        }

        void BuildDirectionArrowOverlay(StationModuleRecord module, List<GameObject> into, bool selected) {
            if (module == null || into == null) return;
            if (string.Equals(module.Type, "track", StringComparison.Ordinal)) {
                int width = Math.Max(1, module.Width);
                int depth = Math.Max(1, module.Depth);
                var pos = StationCoordinates.Point(new Vector3(module.X + 0.5f, module.Y + 0.5f, module.Z))
                    + ModulePlacement.AnchorOffset(module.Facts);
                var rot = ModulePlacement.Rotation(module.Facts);
                string lineId = module.Config.Text("line");
                string lineDir = "up";
                string linePsd = null;
                if (index != null && index.Document != null && index.Document.Lines != null) {
                    for (int li = 0; li < index.Document.Lines.Count; li++) {
                        if (string.Equals(index.Document.Lines[li].Id, lineId, StringComparison.Ordinal)) {
                            if (!string.IsNullOrEmpty(index.Document.Lines[li].Direction)) lineDir = index.Document.Lines[li].Direction;
                            linePsd = index.Document.Lines[li].Psd;
                            break;
                        }
                    }
                }
                string trackDir = module.Config.Text("dir");
                if (string.IsNullOrEmpty(trackDir)) trackDir = lineDir;
                int stopperEnd = StationRailGeometry.BridgeStopperEnd(module.Config.Text("bridgeStopper"));
                if (stopperEnd == 0 || width > 4) {
                    int inboundSign = string.Equals(trackDir, Metro.Sim.StationTrainPose.TerminalDirection, StringComparison.Ordinal)
                        ? StationRailPlanner.TerminalApproachSignForTrack(index, module.Facts)
                        : (string.Equals(trackDir, "down", StringComparison.Ordinal) ? -1 : 1);
                    var mesh = BuildTrackDirectionArrowMesh(width, depth, trackDir, inboundSign, 0, 0.82f, module.Diversion);
                    var go = new GameObject("track direction arrows");
                    go.transform.SetParent(transform, false);
                    go.transform.SetPositionAndRotation(pos, rot);
                    go.AddComponent<MeshFilter>().sharedMesh = mesh;
                    var renderer = go.AddComponent<MeshRenderer>();
                    renderer.sharedMaterial = EscalatorArrowMaterial(true);
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                    overlayMeshes.Add(mesh);
                    into.Add(go);
                }
                if (selected && index != null && !module.Config.Bool("tunnel") && !module.Config.Bool("bridge")) {
                    bool hasLeft = false, hasRight = false;
                    var edges = index.ModulesOfType("platform-edge");
                    for (int ei = 0; ei < edges.Count; ei++) {
                        var edge = edges[ei];
                        if (edge == null || !string.Equals(edge.Config.Text("from"), module.Id, StringComparison.Ordinal)) continue;
                        if (Metro.Sim.StationTrainPose.IsDeletedPsdEdge(linePsd, edge.Config.Text("psd"))) continue;
                        if (string.Equals(edge.Config.Text("side"), "left", StringComparison.Ordinal)) hasLeft = true;
                        else hasRight = true;
                    }
                    if (hasLeft && hasRight) {
                        string alightSide = module.Config.Text("alightSide");
                        string boardSide = module.Config.Text("boardSide");
                        int flowDirSign = string.Equals(trackDir, Metro.Sim.StationTrainPose.TerminalDirection, StringComparison.Ordinal)
                            ? StationRailPlanner.TerminalApproachSignForTrack(index, module.Facts)
                            : (string.Equals(trackDir, "down", StringComparison.Ordinal) ? -1 : 1);
                        var alightMesh = BuildPlatformDoorFlowArrowMesh(width, depth, alightSide, boardSide, true, 1.06f, dirSign: flowDirSign);
                        if (alightMesh != null) {
                            var go = new GameObject("platform alight arrows");
                            go.transform.SetParent(transform, false);
                            go.transform.SetPositionAndRotation(pos, rot);
                            go.AddComponent<MeshFilter>().sharedMesh = alightMesh;
                            var renderer = go.AddComponent<MeshRenderer>();
                            renderer.sharedMaterial = PlatformAlightArrowMaterial();
                            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                            renderer.receiveShadows = false;
                            overlayMeshes.Add(alightMesh);
                            into.Add(go);
                        }
                        var boardMesh = BuildPlatformDoorFlowArrowMesh(width, depth, alightSide, boardSide, false, 1.06f, dirSign: flowDirSign);
                        if (boardMesh != null) {
                            var go = new GameObject("platform board arrows");
                            go.transform.SetParent(transform, false);
                            go.transform.SetPositionAndRotation(pos, rot);
                            go.AddComponent<MeshFilter>().sharedMesh = boardMesh;
                            var renderer = go.AddComponent<MeshRenderer>();
                            renderer.sharedMaterial = EscalatorArrowMaterial(true);
                            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                            renderer.receiveShadows = false;
                            overlayMeshes.Add(boardMesh);
                            into.Add(go);
                        }
                    }
                }
                return;
            }
            if (!string.Equals(module.Type, "escalator", StringComparison.Ordinal) &&
                !string.Equals(module.Type, "walkway", StringComparison.Ordinal) &&
                !string.Equals(module.Type, "metal-detector", StringComparison.Ordinal) &&
                !string.Equals(module.Type, "gate", StringComparison.Ordinal) &&
                !string.Equals(module.Type, "cubicle", StringComparison.Ordinal) &&
                !string.Equals(module.Type, "lift", StringComparison.Ordinal)) return;
            if (!Views.VerticalModuleViews.TryBuildDirectionArrow(module, index, transform,
                    EscalatorArrowMaterial(true), out var arrowGo, out var arrowMesh)) return;
            overlayMeshes.Add(arrowMesh);
            into.Add(arrowGo);
        }

        Material FillMaterial(bool hover) {
            if (hover && hoverFill != null) return hoverFill;
            if (!hover && selectedFill != null) return selectedFill;
            var material = CreateUnlitTransparent(hover ? "edit hover fill" : "edit selected fill",
                new Color(0x16 / 255f, 0x8c / 255f, 1, hover ? .28f : .16f));
            if (hover) hoverFill = material; else selectedFill = material;
            return material;
        }

        Material RemoveFillMaterial() {
            if (removeFill != null) return removeFill;
            removeFill = CreateUnlitTransparent("edit remove fill", new Color(1f, 0x30 / 255f, 0x30 / 255f, .36f));
            return removeFill;
        }

        void BuildModuleRemoveHighlight(string id, List<GameObject> into) {
            if (string.IsNullOrEmpty(id)) return;
            var world = CurrentWorld();
            var module = world?.Index?.GetModule(id) ?? FindModule(id);
            if (module?.Type == "track" && StationTunnelRules.IsRound(module.Config)) {
                if (TryOrientedSelectionBounds(world, module, out var tCenter, out var tSize, out var tRot, pad: 0f)) {
                    BuildOrientedBox(tCenter, tSize, tRot, RemoveFillMaterial(), into);
                    BuildOrientedLineBox(tCenter, tSize + Vector3.one * (SelectionPad * 2f), tRot, RefusalOutlineMaterial(), into);
                    return;
                }
            }
            BuildSurfaceOverlay(id, into, RemoveFillMaterial());
            BuildModuleOutline(module, RefusalOutlineMaterial(), into);
        }

        void BuildLiftTrimRemoveHighlight(StationEditDraft segmentDraft, List<GameObject> into) {
            if (segmentDraft == null || !segmentDraft.From.HasValue || !segmentDraft.To.HasValue) return;
            var record = StationModulePlacement.ToRecord(segmentDraft);
            var world = CurrentWorld();
            int size = StationFootprints.LiftSize(record);
            double lo = Math.Min(segmentDraft.From.Value.Z, segmentDraft.To.Value.Z);
            double hi = Math.Max(segmentDraft.From.Value.Z, segmentDraft.To.Value.Z);
            double z0 = lo + 1.0 - 0.01;
            double z1 = hi + 1.0 - 0.01;
            Quaternion yawRot = segmentDraft.Axis != 0
                ? Quaternion.Euler(0f, -segmentDraft.Axis, 0f)
                : Quaternion.identity;
            double halfSpan = (size - 1) * 0.5;
            double ox = halfSpan, oy = halfSpan;
            if (segmentDraft.Axis != 0) {
                Metro.Sim.StationBlockAxis.RotateLocal(segmentDraft.Axis / 90.0, halfSpan, halfSpan, out ox, out oy);
            }
            double baseX = segmentDraft.X + 0.5 + (segmentDraft.HasRailOffset ? segmentDraft.RailOffsetX : 0.0) + ox;
            double baseY = segmentDraft.Y + 0.5 + (segmentDraft.HasRailOffset ? segmentDraft.RailOffsetY : 0.0) + oy;
            var worldCenter = StationCoordinates.Point(new Vector3((float)baseX, (float)baseY, (float)((z0 + z1) * 0.5)));
            var boxSize = new Vector3(size, (float)(z1 - z0), size);
            if (Views.VerticalModuleViews.TryBuildPreview(record, index, world?.Catalogue, transform,
                    RemoveFillMaterial(), out var vertGo, out var vertMeshes, null)) {
                vertGo.name = "surface highlight " + segmentDraft.Id;
                TrackOwnedMeshes(vertMeshes, into);
                into.Add(vertGo);
            } else {
                BuildOrientedBox(worldCenter, boxSize, yawRot, RemoveFillMaterial(), into);
            }
            BuildOrientedLineBox(worldCenter, boxSize + Vector3.one * (SelectionPad * 2f), yawRot, RefusalOutlineMaterial(), into);
        }

        void ClearLayer(List<GameObject> layer) {
            foreach (var go in layer) {
                if (go != null) {
                    go.SetActive(false);
                    if (go.TryGetComponent<MeshFilter>(out var mf) && mf.sharedMesh != null && overlayMeshes.Remove(mf.sharedMesh)) {
                        Destroy(mf.sharedMesh);
                    }
                }
                Destroy(go);
            }
            if (surfaceLinks.Count > 0) {
                if (layer.Count > 16) {
                    var layerSet = new HashSet<GameObject>(layer);
                    surfaceLinks.RemoveAll(link => link.Overlay == null || layerSet.Contains(link.Overlay));
                } else {
                    surfaceLinks.RemoveAll(link => link.Overlay == null || layer.Contains(link.Overlay));
                }
            }
            layer.Clear();
        }

        static bool IsInExitLiftShell(Transform node, Transform root) {
            for (var current = node; current != null && current != root; current = current.parent) {
                if (string.Equals(current.name, Views.StationStreetModuleRenderer.ExitLiftShellName, StringComparison.Ordinal))
                    return true;
            }
            return false;
        }

        static Transform FindAttachedExitLiftShell(StationWorldView world, StationIndex resolvedIndex, StationModuleRecord module) {
            if (world == null || resolvedIndex == null || module == null ||
                !string.Equals(module.Type, "lift", StringComparison.Ordinal)) return null;
            var attachedExit = StationExitSnapping.ExitForLift(resolvedIndex, module);
            if (attachedExit == null || !world.TryGetModule(attachedExit.Id, out var exitRecord) || exitRecord?.View == null)
                return null;
            return exitRecord.View.transform.Find(Views.StationStreetModuleRenderer.ExitLiftShellName);
        }

        void AddSurfaceOverlayMesh(string id, MeshRenderer source, Mesh mesh, List<GameObject> into, Material material) {
            var go = new GameObject("surface highlight " + id);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            var materials = new Material[mesh.subMeshCount];
            for (int i = 0; i < materials.Length; i++) materials[i] = material;
            renderer.sharedMaterials = materials;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            into.Add(go);
            surfaceLinks.Add(new SurfaceLink { Id = id, Source = source, Overlay = go });
        }

        // Copy only the draw binding. Source meshes and base materials remain untouched; no
        // overlay is registered with the scene picker. Batched paving uses its authored spans.
        void BuildSurfaceOverlay(string id, List<GameObject> into, Material material) {
            var world = CurrentWorld();
            if (world == null) return;
            var resolvedIndex = world.Index ?? index;
            var module = FindModule(id) ?? resolvedIndex?.GetModule(id);
            bool isExit = module != null && string.Equals(module.Type, "exit", StringComparison.Ordinal);
            foreach (var record in world.Records) {
                if (record.View == null) continue;
                int sourceIndex = record.SourceIds == null ? -1 : Array.IndexOf(record.SourceIds, id);
                if (record.ModuleId != id && sourceIndex < 0) continue;
                foreach (var filter in record.View.GetComponentsInChildren<MeshFilter>(true)) {
                    if (isExit && record.ModuleId == id && IsInExitLiftShell(filter.transform, record.View.transform)) continue;
                    var source = filter.GetComponent<MeshRenderer>();
                    var mesh = filter.sharedMesh;
                    if (!source || !mesh) continue;
                    if (record.ModuleId != id) {
                        var instanced = record.View.GetComponent<Views.StationInstancedSurfaceBatch>();
                        if (instanced != null) {
                            if (instanced.SharedMesh == null ||
                                !instanced.TryGetSourceRange(sourceIndex, out int instStart, out int instCount)) continue;
                            var combines = new CombineInstance[instCount];
                            for (int k = 0; k < instCount; k++) {
                                combines[k] = new CombineInstance {
                                    mesh = instanced.SharedMesh,
                                    subMeshIndex = instanced.SubmeshIndex,
                                    transform = instanced.Matrices[instStart + k],
                                };
                            }
                            var part = new Mesh { name = "highlight source " + id };
                            part.CombineMeshes(combines, true, true);
                            part.RecalculateBounds();
                            overlayMeshes.Add(part);
                            mesh = part;
                        } else {
                            if (record.SourceSpans == null || mesh.subMeshCount != 1 || mesh.GetTopology(0) != MeshTopology.Triangles) continue;
                            var indices = mesh.GetTriangles(0);
                            var selected = new List<int>();
                            foreach (var span in record.SourceSpans) {
                                if (span.SourceIndex != sourceIndex) continue;
                                for (int i = span.StartTriangle * 3; i < (span.StartTriangle + span.TriangleCount) * 3; i++) selected.Add(indices[i]);
                            }
                            if (selected.Count == 0) continue;
                            var part = new Mesh { name = "highlight source " + id, indexFormat = mesh.indexFormat };
                            part.vertices = mesh.vertices;
                            part.SetTriangles(selected, 0);
                            part.RecalculateBounds();
                            overlayMeshes.Add(part);
                            mesh = part;
                        }
                    }
                    AddSurfaceOverlayMesh(id, source, mesh, into, material);
                }
            }
            var attachedBay = FindAttachedExitLiftShell(world, resolvedIndex, module);
            if (attachedBay != null) {
                foreach (var filter in attachedBay.GetComponentsInChildren<MeshFilter>(true)) {
                    var source = filter.GetComponent<MeshRenderer>();
                    var mesh = filter.sharedMesh;
                    if (!source || !mesh) continue;
                    AddSurfaceOverlayMesh(id, source, mesh, into, material);
                }
            }
            RefreshSurfaceLinks();
        }

        void LateUpdate() {
            SyncVisibility();
            RefreshSurfaceLinks();
            var visibility = StationViewFeature.Active?.Visibility;
            if (visibility == null) return;
            var normal = StationCameraSpace.ToWorld(visibility.Section.Normal);
            var point = StationCameraSpace.ToWorld(visibility.Section.Point);
            var plane = new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point));
            ApplyClip(selectedFill, visibility.SectionClipping, plane); ApplyClip(hoverFill, visibility.SectionClipping, plane);
            ApplyClip(removeFill, visibility.SectionClipping, plane);
            ApplyClip(blockerOutlineMaterial, visibility.SectionClipping, plane);
            ApplyClip(cellOkMaterial, visibility.SectionClipping, plane); ApplyClip(cellBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(cellRingMaterial, visibility.SectionClipping, plane);
            ApplyClip(zoneMaterial, visibility.SectionClipping, plane);
            ApplyClip(eraseMaterial, visibility.SectionClipping, plane);
            ApplyClip(trackOkMaterial, visibility.SectionClipping, plane);
            ApplyClip(trackBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(railCutSoftBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(railCutHardBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(railGuideOkMaterial, visibility.SectionClipping, plane);
            ApplyClip(railGuideBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(railArrowOkMaterial, visibility.SectionClipping, plane);
            ApplyClip(railArrowBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(escalatorArrowOkMaterial, visibility.SectionClipping, plane);
            ApplyClip(escalatorArrowBadMaterial, visibility.SectionClipping, plane);
            ApplyClip(platformAlightArrowMaterial, visibility.SectionClipping, plane);
            ApplyClip(railEdgeOkMaterial, visibility.SectionClipping, plane);
            ApplyClip(railEdgeBadMaterial, visibility.SectionClipping, plane);
            for (int i = 0; i < previewSigns.Count; i++) {
                var signView = previewSigns[i];
                if (signView == null) continue;
                if (signView.Front != null) ApplyClip(signView.Front.Material, visibility.SectionClipping, plane);
                if (signView.Back != null) ApplyClip(signView.Back.Material, visibility.SectionClipping, plane);
            }
            for (int i = 0; i < calligraphyBindings.Count; i++) {
                ApplyClip(calligraphyBindings[i]?.Material, visibility.SectionClipping, plane);
            }
        }
        static void ApplyClip(Material material, bool clip, Vector4 plane) {
            if (material == null || !material.HasProperty("_SectionPlane")) return;
            material.SetVector("_SectionPlane", plane); material.SetFloat("_SectionClip", clip ? 1 : 0);
        }
        void RefreshSurfaceLinks() {
            bool selectedVisible = false;
            bool hoveredVisible = false;
            foreach (var link in surfaceLinks) {
                if (!link.Overlay) continue;
                bool visible = link.Source && link.Source.enabled && link.Source.gameObject.activeInHierarchy;
                link.Overlay.SetActive(visible);
                if (visible && link.Id == selectedId) selectedVisible = true;
                if (visible && link.Id == hoveredId) hoveredVisible = true;
                if (!visible) continue;
                var source = link.Source.transform;
                link.Overlay.transform.SetPositionAndRotation(source.position, source.rotation);
                link.Overlay.transform.localScale = source.lossyScale;
            }
            foreach (var go in selectedOwned) {
                if (go != null && (go.name == "selection box" || go.name == "preview-direction-arrow" ||
                    go.name == "track direction arrows" || go.name == "platform alight arrows" || go.name == "platform board arrows")) {
                    go.SetActive(selectedVisible);
                }
            }
            foreach (var go in hoverOwned) {
                if (go != null && (go.name == "preview-direction-arrow" || go.name == "track direction arrows")) {
                    go.SetActive(hoveredVisible);
                }
            }
        }

        /// <summary>
        /// The box a selection wraps: the drawn geometry's bounds, exactly as the source's
        /// `Box3().setFromObject(group)` measures it, padded by <see cref="SelectionPad"/>. A
        /// module with no view of its own — a paving tile lives in a combined surface batch
        /// whose record carries `SourceIds` instead of a `ModuleId` — falls back to its authored
        /// clearance envelope, the source's `bareSurfaceBox`. Public so a verifier can read the
        /// box a click would mark without driving a pointer.
        /// </summary>
        public static bool TrySelectionBounds(StationWorldView world, StationModuleRecord module, out Bounds bounds) {
            bounds = default;
            if (module == null) return false;
            if (TryRenderedBounds(world, module, out var rendered)) {
                bounds = rendered;
            } else if (StationFootprints.TryClearance(module, out var box, out _)) {
                bounds = WorldFromDocument(box);
            } else {
                return false;
            }
            bounds.Expand(SelectionPad * 2f);
            return true;
        }

        static void EncapsulateMeshFilter(MeshFilter filter, ref bool any, ref Bounds bounds) {
            var mesh = filter ? filter.sharedMesh : null;
            if (!mesh) return;
            var local = mesh.bounds;
            var matrix = filter.transform.localToWorldMatrix;
            for (int corner = 0; corner < 8; corner++) {
                var point = matrix.MultiplyPoint3x4(new Vector3(
                    (corner & 1) == 0 ? local.min.x : local.max.x,
                    (corner & 2) == 0 ? local.min.y : local.max.y,
                    (corner & 4) == 0 ? local.min.z : local.max.z));
                if (!any) { bounds = new Bounds(point, Vector3.zero); any = true; }
                else bounds.Encapsulate(point);
            }
        }

        /// <summary>
        /// World bounds of every mesh under one module's own registered view. Measured from
        /// `MeshFilter.sharedMesh` rather than `Renderer.bounds`, so it is also valid while a
        /// staged world root is still inactive.
        /// </summary>
        static bool TryRenderedBounds(StationWorldView world, StationModuleRecord module, out Bounds bounds) {
            bounds = default;
            string moduleId = module?.Id;
            if (world == null || string.IsNullOrEmpty(moduleId)) return false;
            bool isExit = string.Equals(module.Type, "exit", StringComparison.Ordinal);
            bool any = false;
            foreach (var record in world.Records) {
                if (record?.View == null) continue;
                if (string.Equals(record.ModuleId, moduleId, StringComparison.Ordinal)) {
                    foreach (var filter in record.View.GetComponentsInChildren<MeshFilter>(true)) {
                        if (isExit && IsInExitLiftShell(filter.transform, record.View.transform)) continue;
                        EncapsulateMeshFilter(filter, ref any, ref bounds);
                    }
                    continue;
                }
                if (record.SourceIds != null && record.SourceIds.Length > 0) {
                    int sourceIndex = Array.IndexOf(record.SourceIds, moduleId);
                    if (sourceIndex < 0) continue;
                    if (record.View.TryGetComponent<Views.StationInstancedSurfaceBatch>(out var batch) &&
                        batch.SharedMesh != null &&
                        batch.TryGetSourceRange(sourceIndex, out int instStart, out int instCount)) {
                        var local = batch.SharedMesh.bounds;
                        for (int k = 0; k < instCount; k++) {
                            var matrix = batch.Matrices[instStart + k];
                            for (int corner = 0; corner < 8; corner++) {
                                var point = matrix.MultiplyPoint3x4(new Vector3(
                                    (corner & 1) == 0 ? local.min.x : local.max.x,
                                    (corner & 2) == 0 ? local.min.y : local.max.y,
                                    (corner & 4) == 0 ? local.min.z : local.max.z));
                                if (!any) { bounds = new Bounds(point, Vector3.zero); any = true; }
                                else bounds.Encapsulate(point);
                            }
                        }
                    } else if (record.SourceBounds != null && sourceIndex < record.SourceBounds.Length &&
                               !record.SourceBounds[sourceIndex].IsEmpty) {
                        var wb = WorldFromDocument(record.SourceBounds[sourceIndex]);
                        if (!any) { bounds = wb; any = true; }
                        else bounds.Encapsulate(wb);
                    }
                }
            }
            var attachedBay = FindAttachedExitLiftShell(world, world.Index, module);
            if (attachedBay != null) {
                foreach (var filter in attachedBay.GetComponentsInChildren<MeshFilter>(true)) {
                    EncapsulateMeshFilter(filter, ref any, ref bounds);
                }
            }
            return any;
        }

        void OnDestroy() {
            ClearGhost();
            ReleaseFallbackCalligraphyScope();
            ClearCells();
            ClearLayer(selectedOwned);
            ClearHover();
            foreach (var mesh in overlayMeshes) Destroy(mesh);
            if (selectedFill) Destroy(selectedFill);
            if (hoverFill) Destroy(hoverFill);
            if (removeFill) Destroy(removeFill);
            if (eraseMesh != null) Destroy(eraseMesh);
            if (eraseBatch != null) Destroy(eraseBatch);
            if (surfaceFillMesh != null) Destroy(surfaceFillMesh);
            if (surfaceFillBatch != null) Destroy(surfaceFillBatch);
            if (surfaceOutlineMesh != null) Destroy(surfaceOutlineMesh);
            if (surfaceOutlineBatch != null) Destroy(surfaceOutlineBatch);
            if (surfaceRefusedMesh != null) Destroy(surfaceRefusedMesh);
            if (surfaceRefusedBatch != null) Destroy(surfaceRefusedBatch);
            if (boxMesh != null) Destroy(boxMesh);
            if (lineMesh != null) Destroy(lineMesh);
            if (cellMesh != null) Destroy(cellMesh);
            foreach (var mesh in wedges.Values) Destroy(mesh);
            wedges.Clear();
            if (okMaterial != null) Destroy(okMaterial);
            if (badMaterial != null) Destroy(badMaterial);
            if (okLineMaterial != null) Destroy(okLineMaterial);
            if (badLineMaterial != null) Destroy(badLineMaterial);
            if (trackOkMaterial != null) Destroy(trackOkMaterial);
            if (trackBadMaterial != null) Destroy(trackBadMaterial);
            if (railCutSoftBadMaterial != null) Destroy(railCutSoftBadMaterial);
            if (railCutHardBadMaterial != null) Destroy(railCutHardBadMaterial);
            if (railGuideOkMaterial != null) Destroy(railGuideOkMaterial);
            if (railGuideBadMaterial != null) Destroy(railGuideBadMaterial);
            if (railArrowOkMaterial != null) Destroy(railArrowOkMaterial);
            if (railArrowBadMaterial != null) Destroy(railArrowBadMaterial);
            if (escalatorArrowOkMaterial != null) Destroy(escalatorArrowOkMaterial);
            if (escalatorArrowBadMaterial != null) Destroy(escalatorArrowBadMaterial);
            if (platformAlightArrowMaterial != null) Destroy(platformAlightArrowMaterial);
            if (railEdgeOkMaterial != null) Destroy(railEdgeOkMaterial);
            if (railEdgeBadMaterial != null) Destroy(railEdgeBadMaterial);
            if (signOkFaceTemplate != null) Destroy(signOkFaceTemplate);
            if (signBadFaceTemplate != null) Destroy(signBadFaceTemplate);
            if (selectMaterial != null) Destroy(selectMaterial);
            if (trackSelectMaterial != null) Destroy(trackSelectMaterial);
            if (eraseMaterial != null) Destroy(eraseMaterial);
            if (cellOkMaterial != null) Destroy(cellOkMaterial);
            if (cellBadMaterial != null) Destroy(cellBadMaterial);
            if (cellRingMaterial != null) Destroy(cellRingMaterial);
            if (zoneMaterial != null) Destroy(zoneMaterial);
            if (cursorOkMaterial != null) Destroy(cursorOkMaterial);
            if (cursorBadMaterial != null) Destroy(cursorBadMaterial);
            if (blockerOutlineMaterial != null) Destroy(blockerOutlineMaterial);
            if (portalMaskMaterial != null) Destroy(portalMaskMaterial);
            if (portalResetMaterial != null) Destroy(portalResetMaterial);
            if (bridgeRimOkMaterial != null) Destroy(bridgeRimOkMaterial);
            if (bridgeRimBadMaterial != null) Destroy(bridgeRimBadMaterial);
            if (bridgeArrowOkMaterial != null) Destroy(bridgeArrowOkMaterial);
            if (bridgeArrowBadMaterial != null) Destroy(bridgeArrowBadMaterial);
            if (bridgeTrenchWallOkMaterial != null) Destroy(bridgeTrenchWallOkMaterial);
            if (bridgeTrenchWallBadMaterial != null) Destroy(bridgeTrenchWallBadMaterial);
            for (int i = 0; i < bridgePaletteOwned.Count; i++) {
                if (bridgePaletteOwned[i] != null) Destroy(bridgePaletteOwned[i]);
            }
            bridgePaletteOwned.Clear();
            hasBridgeOkPalette = false;
            hasBridgeBadPalette = false;
            boothOkMaterials?.Dispose();
            boothOkMaterials = null;
            boothBadMaterials?.Dispose();
            boothBadMaterials = null;
            ClearPrefabPreviewMaterials();
        }

        static void Destroy(UnityEngine.Object value) {
            if (value == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(value);
            else UnityEngine.Object.DestroyImmediate(value);
        }

        StationWorldView CurrentWorld() {
            var host = StationGameHost.ResolveActive();
            return host != null ? host.Coordinator?.World : null;
        }

        bool TryBuildPrefabGhost(StationEditDraft draft, Color colour, StationFenceConnections fenceConnections = null,
            List<GameObject> into = null) {
            if (index == null || draft == null) return false;
            var target = into ?? owned;
            if (string.Equals(draft.Type, "sign", StringComparison.Ordinal)) {
                return TryBuildSignGhost(draft, colour, target);
            }
            if (string.Equals(draft.Type, "calligraphy", StringComparison.Ordinal)) {
                return TryBuildCalligraphyGhost(draft, colour, target);
            }
            bool ok = colour.r < 0.5f;
            var material = Tinted(ok, colour);
            var record = StationModulePlacement.ToRecord(draft);
            var facts = record.Facts;

            if (draft.Type == "tunnel-fixture") {
                var meshes = new List<Mesh>();
                var fixture = Views.StationStreetModuleRenderer.BuildTunnelFixturePreview(facts, transform, material, meshes);
                TrackOwnedMeshes(meshes, target);
                target.Add(fixture);
                return true;
            }

            if (draft.Type == "parking-lot" || draft.Type == "parking-gate") {
                var meshes = new List<Mesh>();
                float lift = draft.Type == "parking-gate"
                    ? StationOutdoorSurfaceLift.ForIndex(index).LiftOf(facts, record)
                    : 0f;
                var parkingGo = Views.StationStreetModuleRenderer.BuildParkingPreview(facts, transform, material, meshes, lift);
                foreach (var renderer in parkingGo.GetComponentsInChildren<Renderer>(true)) {
                    if (renderer == null) continue;
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                }
                TrackOwnedMeshes(meshes, target);
                target.Add(parkingGo);
                return true;
            }

            if (IsComposableFenceDraft(draft)) {
                var conns = fenceConnections ?? StationFenceConnections.ForDocument(index.Document);
                var neighbours = OutdoorModuleViews.Neighbours(facts, conns);
                if (OutdoorModuleViews.TryBuildFencePreview("ghost " + draft.Id + " fence",
                    draft.Text("variant"), draft.Rotation, neighbours, transform, material, out var fenceGo)) {
                    var fencePos = StationCoordinates.FloorTop(draft.X, draft.Y, draft.Z)
                        + ModulePlacement.AnchorOffset(facts)
                        + ModulePlacement.AlignWorldOffset(facts);
                    fencePos.y += StationOutdoorSurfaceLift.ForIndex(index).LiftOf(facts, record);
                    fenceGo.transform.SetPositionAndRotation(fencePos, Quaternion.Euler(0f, -facts.Axis, 0f));
                    foreach (var renderer in fenceGo.GetComponentsInChildren<Renderer>(true)) {
                        if (renderer == null) continue;
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        renderer.receiveShadows = false;
                    }
                    TrackOwnedMeshes(fenceGo, target);
                    target.Add(fenceGo);
                    return true;
                }
            }

            if (IsFenceDraft(draft) && OutdoorModuleViews.IsNoiseBarrier(draft.Text("variant"))) {
                var conns = fenceConnections ?? StationFenceConnections.ForDocument(index.Document);
                var neighbours = OutdoorModuleViews.Neighbours(facts, conns);
                var barrierWorld = CurrentWorld();
                var key = OutdoorModuleViews.ExpectedKey("fence", draft.Text("variant"));
                if (neighbours.HasBarrierCaps && barrierWorld?.Catalogue != null && !string.IsNullOrEmpty(key) &&
                    barrierWorld.Catalogue.TryGet(key, out var barrierEntry) &&
                    OutdoorModuleViews.TryBuildNoiseBarrierPreview("ghost " + draft.Id + " barrier",
                        draft.Text("variant"), neighbours, transform, material, out var barrierGo)) {
                    var barrierPos = ModulePlacement.Position(facts, barrierEntry);
                    barrierPos.y += StationOutdoorSurfaceLift.ForIndex(index).LiftOf(facts, record);
                    barrierGo.transform.SetPositionAndRotation(barrierPos, ModulePlacement.Rotation(facts));
                    foreach (var renderer in barrierGo.GetComponentsInChildren<Renderer>(true)) {
                        if (renderer == null) continue;
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        renderer.receiveShadows = false;
                    }
                    TrackOwnedMeshes(barrierGo, target);
                    target.Add(barrierGo);
                    return true;
                }
            }

            // Structure families (`pillar`, `roof`, `hanger`) are procedurally generated from
            // their saved dimensions/config by `StationStructureModuleRenderer`: reuse the exact
            // same builder so round thick pillars, 9-spot slim pillars, truss/canopy/plateSnap
            // roofs, and variable-width ceiling hangers always preview with their true shape.
            if (string.Equals(draft.Type, "pillar", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "roof", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "hanger", StringComparison.Ordinal)) {
                if (Views.StationStructureModuleRenderer.TryBuildPreview(facts, index, transform, material,
                        out var structGo, out var structMeshes)) {
                    TrackOwnedMeshes(structMeshes, target);
                    target.Add(structGo);
                    return true;
                }
            }

            // Glass walls and floor-standing curtain walls are procedurally built with their
            // exact leading-edge offset, corner joins, door cutouts, and `curtainHeight`.
            if (string.Equals(draft.Type, "glass", StringComparison.Ordinal)) {
                if (Views.StationEquipmentModuleRenderer.TryBuildGlassPreview(record, index, transform, material,
                        out var glassGo, out var glassMeshes)) {
                    TrackOwnedMeshes(glassMeshes, target);
                    target.Add(glassGo);
                    return true;
                }
            }

            if (draft.Type == "mirror" || draft.Type == "exit-light" || StationFootprints.IsWallLight(record.Type, record.Config)) {
                if (Views.StationEquipmentModuleRenderer.TryBuildWallFixturePreview(record, transform, material,
                        out var mirrorGo, out var mirrorMeshes)) {
                    TrackOwnedMeshes(mirrorMeshes, target);
                    target.Add(mirrorGo);
                    return true;
                }
            }

            // Dimension-aware booths (`Move` and single-module preview) use `BoothModuleViews`
            // rather than the fixed-size canonical prefab.
            if (string.Equals(draft.Type, "booth", StringComparison.Ordinal)) {
                var palette = GhostBoothMaterials(ok);
                float boothLift = StationOutdoorSurfaceLift.ForIndex(index).LiftOf(facts, record);
                if (palette != null && Views.BoothModuleViews.TryBuild(facts, transform, palette, out var boothGo, out _, boothLift, index) &&
                    boothGo != null) {
                    boothGo.name = "ghost " + draft.Id + " booth";
                    foreach (var renderer in boothGo.GetComponentsInChildren<Renderer>(true)) {
                        if (renderer == null) continue;
                        renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        renderer.receiveShadows = false;
                    }
                    TrackOwnedMeshes(boothGo, target);
                    target.Add(boothGo);
                    return true;
                }
            }

            var host = StationGameHost.ResolveActive();
            var world = host != null ? host.Coordinator?.World : null;

            // Vertical circulation (`stair`, `stair-block`, `escalator`, `walkway`, `lift`) is
            // generated from authored endpoints, flights, widths, and rises.
            if (string.Equals(draft.Type, "stair", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "escalator", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "walkway", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "lift", StringComparison.Ordinal)) {
                if (Views.VerticalModuleViews.TryBuildPreview(record, index, world?.Catalogue, transform, material,
                        out var vertGo, out var vertMeshes, EscalatorArrowMaterial(ok))) {
                    TrackOwnedMeshes(vertMeshes, target);
                    target.Add(vertGo);
                    return true;
                }
            }

            // Track runs (bored tunnels and open tracks/bridges with decks/barriers/catenary/stoppers)
            // reuse `RailRunGeometry.Build`. Tunnels bore through solid walls so they use a
            // depth-ignored highlight material; open tracks/bridges render with realistic lit track
            // materials at queue 3015 (after the stencil+depth portal cut for ground-embedded runs).
            if (string.Equals(draft.Type, "track", StringComparison.Ordinal)) {
                if (facts.Config.Bool("bridge")) {
                    if (Views.StationStreetModuleRenderer.TryBuildTrackPreview(index.Document, index,
                            world?.TrainCatalogue, facts, transform, BridgePreviewPalette(ok),
                            out var trackGo, out var trackMeshes, out _)) {
                        TrackOwnedMeshes(trackMeshes, target);
                        target.Add(trackGo);
                        return true;
                    }
                } else {
                    var trackMat = facts.Config.Bool("tunnel") ? TintedTrack(ok, colour) : material;
                    if (Views.StationStreetModuleRenderer.TryBuildTrackPreview(index.Document, index,
                            world?.TrainCatalogue, facts, transform, trackMat, out var trackGo, out var trackMeshes)) {
                        TrackOwnedMeshes(trackMeshes, target);
                        target.Add(trackGo);
                        return true;
                    }
                }
            }

            // Openings (`psd-end` half/full/cover, `door` with leading-edge offset, `gate` with
            // doorless fence panel, `platform-edge`) reuse `OpeningModuleViews.TryBuildPreview`.
            if (string.Equals(draft.Type, "psd-end", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "door", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "gate", StringComparison.Ordinal) ||
                string.Equals(draft.Type, "platform-edge", StringComparison.Ordinal)) {
                if (OpeningModuleViews.TryBuildPreview(record, index, world?.Catalogue, transform, material,
                        out var openGo, out var openMeshes, src => GhostMaterialFor(src, ok, colour))) {
                    TrackOwnedMeshes(openMeshes, target);
                    if (string.Equals(draft.Type, "gate", StringComparison.Ordinal)) {
                        string gateDoor = record.Config.Text("door");
                        string gateDir = record.Config.Text("dir");
                        bool hasLane = !string.Equals(gateDoor, "fence", StringComparison.Ordinal) &&
                                       !string.Equals(gateDoor, "none", StringComparison.Ordinal);
                        if (hasLane && (string.Equals(gateDir, "in", StringComparison.Ordinal) ||
                                        string.Equals(gateDir, "out", StringComparison.Ordinal))) {
                            var gateArrowMesh = Views.VerticalModuleViews.BuildGateDirectionArrowMesh(
                                string.Equals(gateDir, "out", StringComparison.Ordinal) ? -1 : 1);
                            if (gateArrowMesh != null) {
                                var arrowGo = new GameObject("preview-direction-arrow");
                                arrowGo.transform.SetParent(openGo.transform, false);
                                arrowGo.transform.localPosition = Vector3.zero;
                                arrowGo.transform.localRotation = Quaternion.identity;
                                arrowGo.AddComponent<MeshFilter>().sharedMesh = gateArrowMesh;
                                var arrowRenderer = arrowGo.AddComponent<MeshRenderer>();
                                arrowRenderer.sharedMaterial = EscalatorArrowMaterial(ok);
                                arrowRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                                arrowRenderer.receiveShadows = false;
                                TrackOwnedMeshes(new List<Mesh> { gateArrowMesh }, target);
                            }
                        }
                    }
                    target.Add(openGo);
                    return true;
                }
            }

            if (world?.Catalogue == null) return false;
            var station = StationFacts(index);
            var visual = ModuleViews.Resolve(facts, station, world.Catalogue, index.Document?.City);
            if (visual.Kind == ModuleViewKind.None || !visual.HasModel) return false;
            if (!world.Catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) return false;
            var go = Instantiate(entry.prefab, transform, false);
            go.name = "ghost " + draft.Id + " " + draft.Type;
            var position = ModulePlacement.Resolve(record, entry, index);
            if (string.Equals(draft.Type, "floor-mark", StringComparison.Ordinal)) {
                position += StationCoordinates.Point(new Vector3((float)draft.OffsetX, (float)draft.OffsetY, 0f));
            }
            var rotation = ModulePlacement.Rotation(facts);
            if (string.Equals(draft.Type, "exit", StringComparison.Ordinal) &&
                string.Equals(facts.Config.Text("style"), "doorway", StringComparison.Ordinal)) {
                double mountZ = facts.Config.Number("mountZ", facts.Z + 1);
                position.y += (float)(mountZ - (facts.Z + 1));
            } else if (!string.Equals(draft.Type, "hanger", StringComparison.Ordinal) &&
                       StationFootprints.IsCeilingHung(facts) &&
                       OpeningModuleViews.MeshBoundsIn(entry.prefab.transform, entry.prefab.transform, out var prefabBounds)) {
                var ceilingMounts = StationCeilingMounts.ForIndex(index);
                var mount = ceilingMounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, index.Document));
                position.y = (float)mount.Underside - prefabBounds.max.y;
            }
            go.transform.SetPositionAndRotation(position, rotation);
            if (draft.Type == "exit") {
                Views.StationStreetModuleRenderer.FitExitPrefab(go, record, visual.Key);
                var openings = StationExitOpenings.For(index.Document.Modules, record);
                if (openings.IsHeadHouse) {
                    Views.StationStreetModuleRenderer.RetireExitPadRenderers(go, out _);
                    var pad = new GameObject("preview exit pad");
                    pad.transform.SetParent(go.transform, false);
                    var mesh = Views.StationStreetModuleRenderer.BuildExitPadMesh(openings, "preview exit pad");
                    pad.AddComponent<MeshFilter>().sharedMesh = mesh;
                    pad.AddComponent<MeshRenderer>().sharedMaterial = material;
                    TrackOwnedMeshes(new List<Mesh> { mesh }, target);
                }
            }
            if (string.Equals(draft.Type, "linemap", StringComparison.Ordinal)) {
                Views.StationLineMapArtwork.FitPreview(go, index.Document?.City, facts);
            }
            bool isDirectionFloorMark = Views.StationFloorMarkArtwork.IsDirectionMark(facts);
            var displayArrowMesh = TryBuildDisplayDirectionArrowMesh(go, facts, visual.Key);
            Material lineMaterial = null;
            foreach (var renderer in go.GetComponentsInChildren<Renderer>(true)) {
                if (renderer == null) continue;
                var filter = renderer.GetComponent<MeshFilter>();
                var mesh = filter != null ? filter.sharedMesh : null;
                var sourceMaterials = renderer.sharedMaterials;
                int count = sourceMaterials.Length;
                var materials = new Material[count];
                for (int i = 0; i < count; i++) {
                    bool isLine = mesh != null && mesh.subMeshCount > 0 &&
                        mesh.GetTopology(Mathf.Min(i, mesh.subMeshCount - 1)) != MeshTopology.Triangles;
                    var sourceMat = isDirectionFloorMark && !isLine
                        ? Views.StationFloorMarkArtwork.MaterialFor(sourceMaterials[i], facts, index?.Document)
                        : sourceMaterials[i];
                    materials[i] = isLine
                        ? (lineMaterial ??= TintedUnlit(ok, colour))
                        : GhostMaterialFor(sourceMat, ok, colour);
                }
                renderer.sharedMaterials = materials;
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            var directionArrowMesh = string.Equals(draft.Type, "metal-detector", StringComparison.Ordinal)
                ? Views.VerticalModuleViews.BuildMetalDetectorDirectionArrowMesh()
                : string.Equals(draft.Type, "cubicle", StringComparison.Ordinal)
                    ? Views.VerticalModuleViews.BuildCubicleDoorDirectionArrowMesh()
                    : displayArrowMesh;
            if (directionArrowMesh != null) {
                var arrowGo = new GameObject("preview-direction-arrow");
                arrowGo.transform.SetParent(go.transform, false);
                arrowGo.transform.localPosition = Vector3.zero;
                arrowGo.transform.localRotation = Quaternion.identity;
                arrowGo.AddComponent<MeshFilter>().sharedMesh = directionArrowMesh;
                var arrowRenderer = arrowGo.AddComponent<MeshRenderer>();
                arrowRenderer.sharedMaterial = EscalatorArrowMaterial(ok);
                arrowRenderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                arrowRenderer.receiveShadows = false;
                TrackOwnedMeshes(new List<Mesh> { directionArrowMesh }, target);
            }
            target.Add(go);
            return true;
        }

        static Mesh TryBuildDisplayDirectionArrowMesh(GameObject root, ModuleFacts facts, string visualKey) {
            if (root == null || facts == null) return null;
            bool frontNegZ;
            bool backPosZ;
            float scale;
            float centerX = 0f;
            float centerY;
            float minFaceZ;
            float maxFaceZ;

            if (string.Equals(facts.Type, "tv", StringComparison.Ordinal)) {
                bool isDouble = string.Equals(visualKey, "tv-double", StringComparison.Ordinal);
                frontNegZ = true;
                backPosZ = isDouble;
                scale = 1f;
                centerY = 2.15f;
                minFaceZ = isDouble ? -0.115f : -0.065f;
                maxFaceZ = isDouble ? 0.115f : 0.065f;
            } else if (string.Equals(facts.Type, "monitor", StringComparison.Ordinal)) {
                bool isWall = string.Equals(facts.Config.Text("mount"), "wall", StringComparison.Ordinal);
                frontNegZ = !isWall;
                backPosZ = isWall;
                scale = isWall ? 1.35f : 1f;
                centerY = isWall ? 1.50f : 2.10f;
                minFaceZ = isWall ? -0.49f : -0.105f;
                maxFaceZ = isWall ? -0.295f : 0.09f;
            } else if (string.Equals(facts.Type, "clock", StringComparison.Ordinal)) {
                bool isDigital = StationFootprints.ClockPaletteId(facts.Config) != "clock";
                frontNegZ = true;
                backPosZ = true;
                scale = isDigital ? 0.90f : 0.85f;
                centerY = isDigital ? 2.47f : 2.35f;
                minFaceZ = isDigital ? -0.086f : -0.075f;
                maxFaceZ = isDigital ? 0.086f : 0.075f;
            } else if (string.Equals(facts.Type, "cctv", StringComparison.Ordinal)) {
                string variant = facts.Config.Text("variant");
                if (string.Equals(variant, "post", StringComparison.Ordinal) ||
                    string.Equals(variant, "ptz", StringComparison.Ordinal) ||
                    string.Equals(variant, "dome", StringComparison.Ordinal)) return null;
                frontNegZ = true;
                backPosZ = false;
                scale = 0.65f;
                centerX = -0.05f;
                centerY = 2.63f;
                minFaceZ = -0.22f;
                maxFaceZ = 0.12f;
                if (OpeningModuleViews.MeshBoundsIn(root.transform, root.transform, out var cctvBounds)) {
                    centerY = cctvBounds.max.y - 0.37f;
                    minFaceZ = Mathf.Min(-0.18f, cctvBounds.min.z);
                }
                return Views.VerticalModuleViews.BuildDisplayFaceDirectionArrowMesh(
                    centerX, centerY, minFaceZ, maxFaceZ, frontNegZ, backPosZ, scale);
            } else {
                return null;
            }

            if (TryMeasureDisplayFaceBounds(root, facts.Type, out var faceBounds)) {
                centerX = faceBounds.center.x;
                centerY = faceBounds.center.y;
                minFaceZ = faceBounds.min.z;
                maxFaceZ = faceBounds.max.z;
            }

            return Views.VerticalModuleViews.BuildDisplayFaceDirectionArrowMesh(
                centerX, centerY, minFaceZ, maxFaceZ, frontNegZ, backPosZ, scale);
        }

        static bool TryMeasureDisplayFaceBounds(GameObject root, string type, out Bounds faceBounds) {
            faceBounds = default;
            if (root == null) return false;
            bool hasBounds = false;
            var measured = new Bounds();
            var rootInv = root.transform.worldToLocalMatrix;

            void EncapsulateFilter(MeshFilter mf) {
                if (mf == null || mf.sharedMesh == null) return;
                var b = mf.sharedMesh.bounds;
                var toRoot = rootInv * mf.transform.localToWorldMatrix;
                var c = toRoot.MultiplyPoint3x4(b.center);
                var e = b.extents;
                var rx = Mathf.Abs(toRoot.m00) * e.x + Mathf.Abs(toRoot.m01) * e.y + Mathf.Abs(toRoot.m02) * e.z;
                var ry = Mathf.Abs(toRoot.m10) * e.x + Mathf.Abs(toRoot.m11) * e.y + Mathf.Abs(toRoot.m12) * e.z;
                var rz = Mathf.Abs(toRoot.m20) * e.x + Mathf.Abs(toRoot.m21) * e.y + Mathf.Abs(toRoot.m22) * e.z;
                var tb = new Bounds(c, new Vector3(rx * 2f, ry * 2f, rz * 2f));
                if (!hasBounds) { measured = tb; hasBounds = true; }
                else measured.Encapsulate(tb);
            }

            if (string.Equals(type, "monitor", StringComparison.Ordinal)) {
                foreach (var tr in root.GetComponentsInChildren<Transform>(true)) {
                    if (tr == null || tr.name == null) continue;
                    if (!tr.name.StartsWith("monitor-view-", StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(tr.name, "low-planar-artwork", StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (var mf in tr.GetComponentsInChildren<MeshFilter>(true)) EncapsulateFilter(mf);
                }
                if (hasBounds) faceBounds = measured;
                return hasBounds;
            }

            if (string.Equals(type, "tv", StringComparison.Ordinal)) {
                foreach (var mr in root.GetComponentsInChildren<MeshRenderer>(true)) {
                    if (mr == null) continue;
                    bool match = false;
                    var mats = mr.sharedMaterials;
                    for (int i = 0; i < mats.Length; i++) {
                        var n = mats[i] != null ? mats[i].name : null;
                        if (n != null &&
                            (n.StartsWith(Views.StationDisplayTvArtwork.PlateTag, StringComparison.OrdinalIgnoreCase) ||
                             n.StartsWith(Views.StationDisplayTvArtwork.WindowTag, StringComparison.OrdinalIgnoreCase))) {
                            match = true;
                            break;
                        }
                    }
                    if (match) EncapsulateFilter(mr.GetComponent<MeshFilter>());
                }
                if (hasBounds) faceBounds = measured;
                return hasBounds;
            }

            if (string.Equals(type, "clock", StringComparison.Ordinal)) {
                foreach (var mr in root.GetComponentsInChildren<MeshRenderer>(true)) {
                    if (mr == null) continue;
                    bool match = false;
                    var mats = mr.sharedMaterials;
                    for (int i = 0; i < mats.Length; i++) {
                        var n = mats[i] != null ? mats[i].name : null;
                        if (n != null && n.StartsWith(Views.StationClockArtwork.DigitalPlane, StringComparison.OrdinalIgnoreCase)) {
                            match = true;
                            break;
                        }
                    }
                    if (match) EncapsulateFilter(mr.GetComponent<MeshFilter>());
                }
                if (hasBounds) { faceBounds = measured; return true; }
                foreach (var tr in root.GetComponentsInChildren<Transform>(true)) {
                    if (tr == null || tr.name == null) continue;
                    if (!string.Equals(tr.name, Views.StationClockArtwork.FrontFace, StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(tr.name, Views.StationClockArtwork.BackFace, StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (var mf in tr.GetComponentsInChildren<MeshFilter>(true)) EncapsulateFilter(mf);
                }
                if (hasBounds) faceBounds = measured;
                return hasBounds;
            }

            return false;
        }

        /// <summary>
        /// Build a 指示牌 preview through <see cref="StationSignView"/> so the ghost sits at the
        /// exact ceiling/hanger/wall/booth height and width <see cref="StationSignRenderer"/> will
        /// commit to, and prints its real front/back boards via <see cref="StationSignTextureCache"/>.
        /// </summary>
        bool TryBuildSignGhost(StationEditDraft draft, Color colour, List<GameObject> into = null) {
            var record = StationModulePlacement.ToRecord(draft);
            var mountKind = StationSignMounts.Of(record.Config.Text("mount"));
            bool hung = StationSignMounts.Hung(mountKind);
            float? hangCeilingLocal = null;
            if (hung) {
                var ceilingMounts = StationCeilingMounts.ForIndex(index);
                double fallback = StationCeilingMounts.FallbackFor(record.Facts, index.Document);
                hangCeilingLocal = (float)ceilingMounts.Resolve(record.Facts, fallback).Local;
            }
            var lines = StationSignViews.Lines(index.Document);
            var request = StationSignViews.RequestFor(record, lines, StationSignSignage.Locale, hangCeilingLocal, index.Document?.City);
            bool ok = colour.r < 0.5f;
            var body = Tinted(ok, colour);
            var faceTemplate = SignFaceTemplate(ok);
            var materials = StationSignMaterials.Create(body, body, body, faceTemplate);
            var view = StationSignView.Build(request, materials, default, transform);
            if (view == null) return false;
            if (!view.Supported || (view.BoardCount == 0 && !hung)) {
                Destroy(view.gameObject);
                return false;
            }
            view.gameObject.name = "ghost " + draft.Id + " sign";
            view.transform.SetPositionAndRotation(
                StationSignViews.Placement(record),
                StationSignViews.Rotation(record));
            var baseTint = ok
                ? new Color(0x28 / 255f, 0x9e / 255f, 1f, 1f)
                : new Color(1f, 0x30 / 255f, 0x30 / 255f, 1f);
            var faceTint = Color.Lerp(Color.white, baseTint, ok ? 0.30f : 0.55f);
            faceTint.a = 0.80f;
            view.SetFaceTint(faceTint);
            foreach (var renderer in view.GetComponentsInChildren<Renderer>(true)) {
                if (renderer == null) continue;
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            var cache = StationSignSignage.Cache;
            if (cache != null) {
                var binding = cache.BindView(view);
                if (binding != null) {
                    signBindings.Add(binding);
                    bool needsPaint = false;
                    foreach (var face in binding.Faces) {
                        if (face != null && !face.HasTexture) { needsPaint = true; break; }
                    }
                    if (needsPaint) cache.Pump();
                }
            }
            previewSigns.Add(view);
            (into ?? owned).Add(view.gameObject);
            return true;
        }

        /// <summary>
        /// Build a 站名 preview through <see cref="Views.StationCalligraphyArtwork.BindPreview"/>
        /// so the ghost prints the committed station name in the selected hand, axis, and English
        /// toggle on a transparent plate instead of a flat tinted quad, sharing the world's face
        /// cache with committed inscriptions.
        /// </summary>
        bool TryBuildCalligraphyGhost(StationEditDraft draft, Color colour, List<GameObject> into = null) {
            var world = CurrentWorld();
            if (world?.Catalogue == null) return false;
            var record = StationModulePlacement.ToRecord(draft);
            var facts = record.Facts;
            var station = StationFacts(index);
            var visual = ModuleViews.Resolve(facts, station, world.Catalogue, index.Document?.City);
            if (visual.Kind == ModuleViewKind.None || !visual.HasModel) return false;
            if (!world.Catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) return false;
            var target = into ?? owned;
            var go = Instantiate(entry.prefab, transform, false);
            go.name = "ghost " + draft.Id + " calligraphy";
            var position = ModulePlacement.Resolve(record, entry, index);
            var rotation = ModulePlacement.Rotation(facts);
            go.transform.SetPositionAndRotation(position, rotation);

            bool ok = colour.r < 0.5f;
            var inkTint = ok
                ? new Color(0.16f, 0.65f, 1f, 0.86f)
                : new Color(1f, 0.27f, 0.2f, 0.88f);
            var scope = ResolveCalligraphyScope(world);
            var calMeshes = new List<Mesh>(1);
            var binding = Views.StationCalligraphyArtwork.BindPreview(
                index.Document, scope, go, facts, draft.PanelHeight, inkTint, world.Font, calMeshes);
            if (calMeshes.Count > 0) TrackOwnedMeshes(calMeshes, target);
            if (binding != null) {
                calligraphyBindings.Add(binding);
                foreach (var renderer in go.GetComponentsInChildren<Renderer>(true)) {
                    if (renderer == null) continue;
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                }
                target.Add(go);
                return true;
            }

            // Fallback when the prefab lacks a recognizable ink surface (never silently invisible).
            var fallbackMaterial = Tinted(ok, colour);
            foreach (var renderer in go.GetComponentsInChildren<Renderer>(true)) {
                if (renderer == null) continue;
                int count = renderer.sharedMaterials.Length;
                var materials = new Material[count];
                for (int i = 0; i < count; i++) materials[i] = fallbackMaterial;
                renderer.sharedMaterials = materials;
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            target.Add(go);
            return true;
        }

        /// <summary>
        /// Unlit, single-sided, straight-alpha face template for sign ghosts: keeps front/back
        /// readable and orientation-honest (`Cull Back`), and queues above the ghost lightbox.
        /// </summary>
        Material SignFaceTemplate(bool ok) {
            if (ok && signOkFaceTemplate != null) return signOkFaceTemplate;
            if (!ok && signBadFaceTemplate != null) return signBadFaceTemplate;
            var shader = Shader.Find("Metro/Station Highlight")
                ?? Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Texture")
                ?? Shader.Find("Universal Render Pipeline/Lit");
            var material = new Material(shader) { name = ok ? "edit ghost sign face" : "edit refusal sign face" };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", Color.white);
            if (material.HasProperty("_Color")) material.SetColor("_Color", Color.white);
            if (material.HasProperty("_Surface")) material.SetFloat("_Surface", 1f);
            if (material.HasProperty("_Blend")) material.SetFloat("_Blend", 0f);
            if (material.HasProperty("_SrcBlend")) material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            if (material.HasProperty("_DstBlend")) material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 0f);
            if (material.HasProperty("_Cull")) material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Back);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.SetOverrideTag("RenderType", "Transparent");
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 5;
            if (ok) signOkFaceTemplate = material; else signBadFaceTemplate = material;
            return material;
        }

        /// <summary>The unresolved-candidate stand-in: the clearance body the verdict read.</summary>
        void BuildBoxGhost(StationEditDraft draft, Color colour, List<GameObject> into = null) {
            var record = StationModulePlacement.ToRecord(draft);
            if (!StationFootprints.TryClearance(record, out var box, out _)) {
                box = new StationBox(draft.X, draft.Y, draft.Z + 1, draft.X + 1, draft.Y + 1, draft.Z + 2);
            }
            var mat = Tinted(colour.r < 0.5f, colour);
            if (TryObbFromDocumentBox(box, out var obbCenter, out var obbSize, out var obbRot)) {
                BuildOrientedBox(obbCenter, obbSize, obbRot, mat, into ?? owned);
                return;
            }
            BuildBox(WorldFromDocument(box), mat, into ?? owned);
        }

        /// <summary>
        /// The source's selection box: twelve **line segments** on the box's edges, not twelve
        /// thin prisms. A line-topology mesh draws one device pixel wide at any zoom, which is
        /// what a `THREE.Box3Helper` does, and it costs one draw call instead of twelve.
        /// </summary>
        void BuildLineBox(Bounds bounds, Material material, List<GameObject> into = null) =>
            BuildOrientedLineBox(bounds.center, bounds.size, Quaternion.identity, material, into);

        void BuildOrientedLineBox(Vector3 center, Vector3 size, Quaternion rotation, Material material, List<GameObject> into = null) {
            if (lineMesh == null) {
                // A unit cube's twelve edges as line pairs, −0.5…+0.5.
                var corners = new Vector3[8];
                for (int i = 0; i < 8; i++)
                    corners[i] = new Vector3((i & 1) == 0 ? -0.5f : 0.5f, (i & 2) == 0 ? -0.5f : 0.5f,
                        (i & 4) == 0 ? -0.5f : 0.5f);
                int[,] edges = {
                    { 0, 1 }, { 2, 3 }, { 4, 5 }, { 6, 7 },
                    { 0, 2 }, { 1, 3 }, { 4, 6 }, { 5, 7 },
                    { 0, 4 }, { 1, 5 }, { 2, 6 }, { 3, 7 },
                };
                var vertices = new List<Vector3>(24);
                var indices = new List<int>(24);
                for (int edge = 0; edge < 12; edge++) {
                    vertices.Add(corners[edges[edge, 0]]);
                    vertices.Add(corners[edges[edge, 1]]);
                    indices.Add(edge * 2);
                    indices.Add(edge * 2 + 1);
                }
                lineMesh = new Mesh { name = "edit selection box" };
                lineMesh.SetVertices(vertices);
                lineMesh.SetIndices(indices.ToArray(), MeshTopology.Lines, 0);
                lineMesh.RecalculateBounds();
            }
            var go = new GameObject("selection box");
            go.transform.SetParent(transform, false);
            go.transform.SetPositionAndRotation(center, rotation);
            go.transform.localScale = size;
            go.AddComponent<MeshFilter>().sharedMesh = lineMesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            (into ?? owned).Add(go);
        }

        void BuildBox(Bounds bounds, Material material, List<GameObject> into = null, string name = "preview box") =>
            BuildOrientedBox(bounds.center, bounds.size, Quaternion.identity, material, into, name);

        void BuildOrientedBox(Vector3 center, Vector3 size, Quaternion rotation, Material material, List<GameObject> into = null, string name = "preview box") {
            if (boxMesh == null) {
                var vertices = new List<Vector3>();
                var triangles = new List<int>();
                BoxFaces.AppendAxisAligned(vertices, triangles, Vector3.zero, Vector3.one);
                boxMesh = new Mesh { name = "edit preview box" };
                boxMesh.SetVertices(vertices);
                boxMesh.SetTriangles(triangles, 0);
                boxMesh.RecalculateNormals();
            }
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.transform.SetPositionAndRotation(center, rotation);
            go.transform.localScale = size;
            go.AddComponent<MeshFilter>().sharedMesh = boxMesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            (into ?? owned).Add(go);
        }

        // -------------------------------------------------------------- cell ghost

        /// <summary>A cell's drawn box in document axes, narrowed to a cut piece's kept part.</summary>
        static Bounds CellBounds(StationCellKey cell, StationCellShape shape) {
            var rect = StationCellRules.Bounds(shape);
            var a = StationCoordinates.Point(new Vector3((float)(cell.X + rect.X0), (float)(cell.Y + rect.Y0), cell.Z));
            var b = StationCoordinates.Point(new Vector3((float)(cell.X + rect.X1), (float)(cell.Y + rect.Y1), cell.Z + 1));
            var min = Vector3.Min(a, b);
            var max = Vector3.Max(a, b);
            return new Bounds((min + max) * 0.5f, max - min);
        }

        /// <summary>One retained mesh for erase surfaces. Quarter patches cancel shared faces,
        /// including partial contacts between full, half and corner cells. Cut wedges keep their
        /// own sloped faces. Depth bias belongs to the highlight shader, so bounds stay exact.</summary>
        void BuildEraseBatch(IReadOnlyList<StationCellKey> cells, Material material) {
            eraseVertices.Clear(); eraseTriangles.Clear(); eraseFaces.Clear();
            foreach (var cell in cells) {
                var record = index != null ? index.GetCell(cell) : null;
                var shape = record == null ? StationCellShape.Full : StationCellRules.ShapeOf(record.Tags);
                if (record != null && record.HasPlan) {
                    PlanTriangleEmitter emitErase = (f, a, b, c, n, s) => {
                        int k = eraseVertices.Count;
                        eraseVertices.Add(StationCoordinates.Point(new Vector3((float)a.X, (float)a.Y, (float)a.Z)));
                        eraseVertices.Add(StationCoordinates.Point(new Vector3((float)b.X, (float)b.Y, (float)b.Z)));
                        eraseVertices.Add(StationCoordinates.Point(new Vector3((float)c.X, (float)c.Y, (float)c.Z)));
                        eraseTriangles.Add(k); eraseTriangles.Add(k + 2); eraseTriangles.Add(k + 1);
                    };
                    if (shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan) {
                        StationPlanFaces.EmitWedgeFaces(record.X, record.Y, record.Z, record.Plan, shape.Triangle, shape.Side, emitErase);
                    } else {
                        StationPlanFaces.EmitFaces(record, emitErase);
                    }
                    continue;
                }
                if (shape.Kind == StationShapeKind.Triangle) {
                    var wedge = WedgeMesh(shape.Side, shape.Triangle);
                    int start = eraseVertices.Count;
                    var origin = StationCoordinates.Point(new Vector3(cell.X, cell.Y, cell.Z));
                    foreach (var vertex in wedge.vertices) eraseVertices.Add(origin + vertex);
                    foreach (var triangle in wedge.triangles) eraseTriangles.Add(start + triangle);
                    continue;
                }
                if (shape.Kind == StationShapeKind.Cuts) {
                    foreach (var cut in StationCellRules.CutRectangles(shape.Mask)) {
                        AppendEraseRect(cell, cut);
                    }
                    continue;
                }
                AppendEraseRect(cell, StationCellRules.Bounds(shape));
            }
            eraseTriangles.RemoveAll(i => i < 0);
            if (eraseMesh == null) {
                eraseMesh = new Mesh { name = "retained erase surfaces", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                eraseMesh.MarkDynamic();
                eraseBatch = new GameObject("erase surface batch");
                eraseBatch.transform.SetParent(transform, false);
                eraseBatch.AddComponent<MeshFilter>().sharedMesh = eraseMesh;
                var renderer = eraseBatch.AddComponent<MeshRenderer>();
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
            }
            eraseMesh.Clear();
            eraseMesh.SetVertices(eraseVertices);
            eraseMesh.SetTriangles(eraseTriangles, 0);
            eraseMesh.RecalculateBounds();
            eraseBatch.GetComponent<MeshRenderer>().sharedMaterial = material;
            eraseBatch.SetActive(eraseTriangles.Count > 0);
        }

        void AppendEraseRect(StationCellKey cell, StationCutRect rect) {
            for (double x = rect.X0; x < rect.X1; x += .5)
                for (double y = rect.Y0; y < rect.Y1; y += .5) {
                    var a = StationCoordinates.Point(new Vector3(cell.X + (float)x, cell.Y + (float)y, cell.Z));
                    var b = a + new Vector3(.5f, 1, .5f);
                    int first = eraseVertices.Count, firstIndex = eraseTriangles.Count;
                    BoxFaces.AppendAxisAligned(eraseVertices, eraseTriangles, (a + b) / 2, b - a);
                    for (int face = 0; face < 6; face++) {
                        var min = eraseVertices[first + face * 4]; var max = min;
                        for (int v = 1; v < 4; v++) {
                            min = Vector3.Min(min, eraseVertices[first + face * 4 + v]);
                            max = Vector3.Max(max, eraseVertices[first + face * 4 + v]);
                        }
                        var key = (min, max);
                        int faceIndex = firstIndex + face * 6;
                        if (eraseFaces.TryGetValue(key, out var previous)) {
                            for (int i = 0; i < 6; i++) { eraseTriangles[previous + i] = -1; eraseTriangles[faceIndex + i] = -1; }
                            eraseFaces.Remove(key);
                        } else eraseFaces[key] = faceIndex;
                    }
                }
        }

        /// <summary>One cell's ghost: the whole block, a cut's thin panel, or a 三角's wedge.</summary>
        /// <summary>
        /// Narrow a partially overlapping cut preview (such as a perpendicular 半墙 meeting an
        /// existing 半墙 to form a 3-quarter corner) to the newly added quarter(s) so the ghost
        /// does not Z-fight with the wall already standing there (`walls.ts:thinGhost`).
        /// </summary>
        StationCellShape PreviewCutShapeForCell(StationCellKey cell, StationCellShape shape) {
            if (index == null || (shape.Kind != StationShapeKind.Half && shape.Kind != StationShapeKind.Corner)) {
                return shape;
            }
            var existing = index.GetCell(cell);
            if (existing == null || !existing.IsSolid) return shape;
            int existingMask = StationCellRules.WallCutMask(existing.Tags);
            int mask = StationCellPlanner.ShapeCutMask(shape);
            int added = mask & ~existingMask;
            if (existingMask == 0 || added == 0 || added == mask) return shape;
            var delta = StationCellRules.ShapeFromCutMask(added);
            return delta.IsFull ? shape : delta;
        }

        void BuildOrientedCellGhost(StationCellKey cell, StationCellShape shape, int buildAxis, Material material, List<GameObject> into) {
            if (buildAxis == 0) {
                BuildCellGhost(cell, shape, material, into);
                return;
            }
            Metro.Sim.StationBlockAxis.OrientedCellCenter(cell.X, cell.Y, buildAxis, out double cx, out double cy);
            var yaw = Quaternion.Euler(0f, -buildAxis, 0f);
            if (shape.Kind == StationShapeKind.Triangle) {
                var mesh = WedgeMesh(shape.Side, shape.Triangle);
                var go = new GameObject("preview wedge");
                go.transform.SetParent(transform, false);
                var center = StationCoordinates.Point(new Vector3((float)cx, (float)cy, cell.Z));
                go.transform.SetPositionAndRotation(center + yaw * new Vector3(-0.5f, 0f, -0.5f), yaw);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var renderer = go.AddComponent<MeshRenderer>();
                renderer.sharedMaterial = material;
                renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                renderer.receiveShadows = false;
                into.Add(go);
                return;
            }
            var rect = StationCellRules.Bounds(shape.IsFull ? StationCellShape.Full : shape);
            var localOff = new Vector3((float)((rect.X0 + rect.X1) * 0.5 - 0.5), 0f, (float)((rect.Y0 + rect.Y1) * 0.5 - 0.5));
            var worldCenter = StationCoordinates.Point(new Vector3((float)cx, (float)cy, cell.Z + 0.5f)) + yaw * localOff;
            var size = new Vector3((float)(rect.X1 - rect.X0), 1f, (float)(rect.Y1 - rect.Y0));
            BuildOrientedBox(worldCenter, size, yaw, material, into);
        }

        void BuildCellGhost(StationCellKey cell, StationCellShape shape, Material material, List<GameObject> into) {
            if (shape.Kind == StationShapeKind.Triangle) {
                BuildWedge(cell, shape, material, into);
                return;
            }
            BuildBox(CellBounds(cell, shape.IsFull ? StationCellShape.Full : shape), material, into);
        }

        /// <summary>
        /// A 三角's wedge, drawn as the prism it tags: the cross-section is the region under
        /// (or over) the slope in the cell's own 1 m frame, extruded across the cell. The
        /// meshes are unit prisms in **world** axes relative to the cell's document origin,
        /// cached per side and kind, and the ghost material is unlit and double-sided — so no
        /// winding or normal can make the piece read as a whole block.
        /// </summary>
        void BuildWedge(StationCellKey cell, StationCellShape shape, Material material, List<GameObject> into) {
            var mesh = WedgeMesh(shape.Side, shape.Triangle);
            var go = new GameObject("preview wedge");
            go.transform.SetParent(transform, false);
            go.transform.position = StationCoordinates.Point(new Vector3(cell.X, cell.Y, cell.Z));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            into.Add(go);
        }

        readonly Dictionary<(StationWallSide Side, StationTriangleKind Kind), Mesh> wedges =
            new Dictionary<(StationWallSide, StationTriangleKind), Mesh>();

        Mesh WedgeMesh(StationWallSide side, StationTriangleKind kind) {
            if (wedges.TryGetValue((side, kind), out var cached)) return cached;
            bool lower = kind == StationTriangleKind.Lower;
            var (cx, cy) = StationCellRules.PlanTriangleCorner(side);
            // Cross-section in (u, z): `u` is the plan axis the slope climbs across, `z` the
            // course. A wedge under the slope keeps z ≤ u; one over it keeps z ≥ 1 − u.
            var section = lower
                ? new[] { new Vector2(0f, 1f), new Vector2(1f, 0f), new Vector2(1f, 1f) }
                : new[] { new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f) };
            var vertices = new List<Vector3>(6);
            // Document → world is the repo's one swap, (x, y, z) → (x, z, y); the mesh is built
            // already swapped and relative to the cell origin.
            foreach (var point in section) {
                for (int v = 0; v <= 1; v++) {
                    float u = point.x, z = point.y;
                    float dx, dy;
                    if (kind == StationTriangleKind.Plan) {
                        dx = cx == 1 ? u : 1f - u;
                        dy = cy == 1 ? 1f - z : z;
                        vertices.Add(new Vector3(dx, v, dy));
                        continue;
                    }
                    switch (side) {
                        case StationWallSide.S: dx = v; dy = 1f - u; break;
                        case StationWallSide.E: dx = u; dy = v; break;
                        case StationWallSide.W: dx = 1f - u; dy = v; break;
                        default: dx = v; dy = u; break;
                    }
                    vertices.Add(new Vector3(dx, z, dy));
                }
            }
            var indices = new List<int>(24);
            indices.AddRange(new[] { 0, 2, 4 });
            indices.AddRange(new[] { 1, 5, 3 });
            for (int i = 0; i < 3; i++) {
                int a = i * 2, b = ((i + 1) % 3) * 2;
                indices.AddRange(new[] { a, b, b + 1, a, b + 1, a + 1 });
            }
            var mesh = new Mesh { name = "edit preview wedge " + side + " " + kind };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(indices, 0);
            mesh.RecalculateBounds();
            wedges[(side, kind)] = mesh;
            return mesh;
        }

        /// <summary>
        /// The cell ghost material: **unlit** and double-sided, so a translucent cell reads as
        /// a marking rather than a lit block and no backface can hide it.
        /// </summary>
        Material CellMaterial(bool ok, Color colour) {
            var material = ok ? cellOkMaterial : cellBadMaterial;
            if (material == null) {
                material = CreateUnlitTransparent(ok ? "edit cell ghost" : "edit cell refusal", colour);
                if (ok) cellOkMaterial = material; else cellBadMaterial = material;
            } else {
                if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", colour);
                if (material.HasProperty("_Color")) material.SetColor("_Color", colour);
            }
            return material;
        }

        /// <summary>The auto-wall ring: the same blue, slightly fainter, so it reads as generated.</summary>
        Material RingMaterial() {
            if (cellRingMaterial != null) return cellRingMaterial;
            cellRingMaterial = CreateUnlitTransparent("edit cell ring", new Color(0.42f, 0.72f, 1f, 0.22f));
            return cellRingMaterial;
        }

        /// <summary>Boxes the placed piece standing in a refused cell.</summary>
        Material RefusalOutlineMaterial() {
            if (blockerOutlineMaterial != null) return blockerOutlineMaterial;
            blockerOutlineMaterial = CreateUnlitTransparent("edit cell blocker", new Color(1f, 0.27f, 0.2f, 1f));
            return blockerOutlineMaterial;
        }

        static Material CreateUnlitTransparent(string name, Color colour) {
            var shader = Shader.Find("Metro/Station Highlight") ?? Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Universal Render Pipeline/Lit");
            var material = new Material(shader) { name = name };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", colour);
            if (material.HasProperty("_Color")) material.SetColor("_Color", colour);
            if (material.HasProperty("_Surface")) material.SetFloat("_Surface", 1f);
            if (material.HasProperty("_Blend")) material.SetFloat("_Blend", 0f);
            if (material.HasProperty("_SrcBlend")) material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            if (material.HasProperty("_DstBlend")) material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 0f);
            if (material.HasProperty("_Cull")) material.SetFloat("_Cull", 0f);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.SetOverrideTag("RenderType", "Transparent");
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
            return material;
        }

        void BuildOrientedBoxFace(Vector3 center, Vector3 size, Quaternion rotation, StationFace localFace,
            Material material, List<GameObject> into) {
            const float pad = 0.01f;
            const float thin = 0.015f;
            Vector3 localOffset;
            Vector3 faceSize;
            switch (localFace) {
                case StationFace.Top:
                    localOffset = new Vector3(0f, size.y * 0.5f + pad, 0f);
                    faceSize = new Vector3(size.x, thin, size.z);
                    break;
                case StationFace.Bottom:
                    localOffset = new Vector3(0f, -(size.y * 0.5f + pad), 0f);
                    faceSize = new Vector3(size.x, thin, size.z);
                    break;
                case StationFace.E:
                    localOffset = new Vector3(size.x * 0.5f + pad, 0f, 0f);
                    faceSize = new Vector3(thin, size.y, size.z);
                    break;
                case StationFace.W:
                    localOffset = new Vector3(-(size.x * 0.5f + pad), 0f, 0f);
                    faceSize = new Vector3(thin, size.y, size.z);
                    break;
                case StationFace.N:
                    localOffset = new Vector3(0f, 0f, size.z * 0.5f + pad);
                    faceSize = new Vector3(size.x, size.y, thin);
                    break;
                default:
                    localOffset = new Vector3(0f, 0f, -(size.z * 0.5f + pad));
                    faceSize = new Vector3(size.x, size.y, thin);
                    break;
            }
            BuildOrientedBox(center + rotation * localOffset, faceSize, rotation, material, into);
        }

        static StationFace MapWorldFaceToLocal(StationFace worldFace, Quaternion rotation) {
            if (worldFace == StationFace.Top || worldFace == StationFace.Bottom) return worldFace;
            Vector3 worldNormal = worldFace switch {
                StationFace.E => Vector3.right,
                StationFace.W => Vector3.left,
                StationFace.N => Vector3.forward,
                _ => Vector3.back,
            };
            Vector3 localNormal = Quaternion.Inverse(rotation) * worldNormal;
            if (Mathf.Abs(localNormal.x) >= Mathf.Abs(localNormal.z)) {
                return localNormal.x >= 0f ? StationFace.E : StationFace.W;
            }
            return localNormal.z >= 0f ? StationFace.N : StationFace.S;
        }

        /// <summary>Exact oriented exterior paint box for a round tunnel casing or non-bridge track bed.</summary>
        bool TryOrientedTrackPaintBox(string moduleId, out Vector3 worldCenter, out Vector3 size, out Quaternion rotation) {
            worldCenter = default;
            size = default;
            rotation = Quaternion.identity;
            var mod = FindModule(moduleId);
            if (mod == null || !string.Equals(mod.Type, "track", StringComparison.Ordinal)) {
                return TryOrientedSelectionBounds(CurrentWorld(), mod, out worldCenter, out size, out rotation, pad: 0f);
            }
            rotation = ModulePlacement.Rotation(mod.Facts);
            if (StationTunnelRules.IsRound(mod.Config)) {
                var host = StationGameHost.ResolveActive();
                var activeIndex = host?.Index ?? index;
                var all = activeIndex?.Document?.Modules;
                var neighbors = new List<ModuleFacts>();
                if (all != null) {
                    for (int i = 0; i < all.Count; i++) neighbors.Add(all[i].Facts);
                }
                var casing = StationTunnelRules.Casing(mod.Facts, neighbors);
                double centreY = (mod.Depth - 1) * 0.5;
                double localCx = (mod.Width - 1) * 0.5;
                double localCy = centreY + (casing.Positive - casing.Negative) * 0.5;
                Metro.Sim.StationBlockAxis.RailPoint(mod.X, mod.Y, mod.EffectiveRotation,
                    mod.RailOffsetX, mod.RailOffsetY, localCx, localCy, out double wx, out double wy);
                worldCenter = StationCoordinates.Point(new Vector3(
                    (float)(wx + 0.5),
                    (float)(wy + 0.5),
                    mod.Z + (casing.Bottom + casing.Top) * 0.5f));
                size = new Vector3(
                    Math.Max(1, mod.Width),
                    Math.Max(0.05f, casing.Top - casing.Bottom),
                    Math.Max(0.05f, casing.Positive + casing.Negative));
                return true;
            }
            Metro.Sim.StationBlockAxis.RailPoint(mod.X, mod.Y, mod.EffectiveRotation,
                mod.RailOffsetX, mod.RailOffsetY, (mod.Width - 1) * 0.5, (mod.Depth - 1) * 0.5, out double bx, out double by);
            worldCenter = StationCoordinates.Point(new Vector3((float)(bx + 0.5), (float)(by + 0.5), mod.Z - 0.5f));
            size = new Vector3(Math.Max(1, mod.Width), 1f, Math.Max(1, mod.Depth));
            return true;
        }

        /// <summary>The drawn bounds of one placed piece, for a refusal's red outline.</summary>
        bool TryBlockerBounds(string moduleId, out Bounds bounds) {
            bounds = default;
            var world = CurrentWorld();
            if (world == null || string.IsNullOrEmpty(moduleId)) return false;
            return TrySelectionBounds(world, FindModule(moduleId), out bounds);
        }

        StationModuleRecord FindModule(string moduleId) {
            var host = StationGameHost.ResolveActive();
            if (host != null && host.Index != null) return host.Index.GetModule(moduleId);
            return index != null ? index.GetModule(moduleId) : null;
        }

        /// <summary>
        /// Clone and lightly tint one prefab source material for placement previews, preserving
        /// textures, per-part colour contrast, glass transparency, alpha-cutout foliage, and
        /// backface culling so model detail stays clearly readable instead of turning into flat blue.
        /// </summary>
        Material GhostMaterialFor(Material source, bool ok, Color fallbackColour) {
            if (source == null) return Tinted(ok, fallbackColour);
            var cache = ok ? prefabOkMaterials : prefabBadMaterials;
            if (cache.TryGetValue(source, out var cached) && cached != null) return cached;
            if (cache.Count > 256) PruneDeadPreviewMaterials(cache);
            var clone = new Material(source) {
                name = source.name + (ok ? " (preview ok)" : " (preview bad)"),
                enableInstancing = source.enableInstancing,
            };
            ApplyPreviewTint(source, clone, ok);
            cache[source] = clone;
            return clone;
        }

        static void ApplyPreviewTint(Material source, Material clone, bool ok) {
            if (clone.HasProperty("_GlassOptics")) clone.SetVector("_GlassOptics", Vector4.zero);
            if (clone.HasProperty("_StainlessParams")) clone.SetVector("_StainlessParams", Vector4.zero);
            if (clone.HasProperty("_ShowcaseLight")) clone.SetVector("_ShowcaseLight", Vector4.zero);
            if (clone.HasProperty("_Surface")) clone.SetFloat("_Surface", 1f);
            if (clone.HasProperty("_Blend")) clone.SetFloat("_Blend", 0f);
            if (clone.HasProperty("_BlendModePreserveSpecular")) clone.SetFloat("_BlendModePreserveSpecular", 0f);
            if (clone.HasProperty("_SrcBlend")) clone.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            if (clone.HasProperty("_DstBlend")) clone.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (clone.HasProperty("_SrcBlendAlpha")) clone.SetFloat("_SrcBlendAlpha", (float)UnityEngine.Rendering.BlendMode.One);
            if (clone.HasProperty("_DstBlendAlpha")) clone.SetFloat("_DstBlendAlpha", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (clone.HasProperty("_AlphaDstBlend")) clone.SetFloat("_AlphaDstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (clone.HasProperty("_ZTestGBuffer")) clone.SetFloat("_ZTestGBuffer", (float)UnityEngine.Rendering.CompareFunction.Equal);
            if (clone.HasProperty("_CastShadows")) clone.SetFloat("_CastShadows", 0f);

            float baseAlpha = source.HasProperty("_BaseColor") ? source.GetColor("_BaseColor").a
                : source.HasProperty("_Color") ? source.GetColor("_Color").a
                : source.HasProperty("baseColorFactor") ? source.GetColor("baseColorFactor").a : 1f;
            bool sourceTransparent = baseAlpha < 0.999f ||
                source.IsKeywordEnabled("_SURFACE_TYPE_TRANSPARENT") ||
                string.Equals(source.GetTag("RenderType", false), "Transparent", StringComparison.OrdinalIgnoreCase);
            bool sourceAlphaCutout = source.IsKeywordEnabled("_ALPHATEST_ON");

            var tint = ok
                ? new Color(0.16f, 0.62f, 1f, 1f)
                : new Color(1f, 0.22f, 0.18f, 1f);
            float tintStrength = ok ? 0.28f : 0.58f;
            if (sourceTransparent) tintStrength *= 0.6f;

            float resolvedAlpha = sourceTransparent
                ? Mathf.Clamp01(baseAlpha * (ok ? 0.65f : 0.70f))
                : (ok ? 0.78f : 0.72f);

            if (clone.HasProperty("_BaseColor")) {
                var c = source.HasProperty("_BaseColor") ? source.GetColor("_BaseColor") : clone.GetColor("_BaseColor");
                c = Color.Lerp(c, tint, tintStrength);
                c.a = resolvedAlpha;
                clone.SetColor("_BaseColor", c);
            }
            if (clone.HasProperty("_Color")) {
                var c = source.HasProperty("_Color") ? source.GetColor("_Color") : clone.GetColor("_Color");
                c = Color.Lerp(c, tint, tintStrength);
                c.a = resolvedAlpha;
                clone.SetColor("_Color", c);
            }
            if (clone.HasProperty("baseColorFactor")) {
                var c = source.HasProperty("baseColorFactor") ? source.GetColor("baseColorFactor") : clone.GetColor("baseColorFactor");
                c = Color.Lerp(c, tint, tintStrength);
                c.a = resolvedAlpha;
                clone.SetColor("baseColorFactor", c);
            }
            if (clone.HasProperty("_EmissionColor") && source.HasProperty("_EmissionColor")) {
                var em = source.GetColor("_EmissionColor");
                if (em.maxColorComponent > 0.001f) {
                    clone.SetColor("_EmissionColor", Color.Lerp(em, tint * em.maxColorComponent, tintStrength) * 0.75f);
                }
            }
            if (clone.HasProperty("emissiveFactor") && source.HasProperty("emissiveFactor")) {
                var em = source.GetColor("emissiveFactor");
                if (em.maxColorComponent > 0.001f) {
                    clone.SetColor("emissiveFactor", Color.Lerp(em, tint * em.maxColorComponent, tintStrength) * 0.75f);
                }
            }
            if (clone.HasProperty("_Metallic")) {
                clone.SetFloat("_Metallic", Mathf.Min(clone.GetFloat("_Metallic"), 0.55f));
            }
            if (clone.HasProperty("metallicFactor")) {
                clone.SetFloat("metallicFactor", Mathf.Min(clone.GetFloat("metallicFactor"), 0.55f));
            }

            // Opaque-source preview parts write depth so front details (buttons, bezels, trim)
            // never get muddied by interior/back faces alpha-stacking over them, while still
            // blending translucently over the already-drawn opaque station behind them.
            bool writeDepth = !sourceTransparent && !sourceAlphaCutout;
            if (clone.HasProperty("_ZWrite")) clone.SetFloat("_ZWrite", writeDepth ? 1f : 0f);

            clone.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            clone.DisableKeyword("_ALPHAPREMULTIPLY_ON");
            if (clone.shader != null && clone.shader.name.StartsWith("Shader Graphs/glTF-", StringComparison.Ordinal)) {
                clone.EnableKeyword("_DISABLE_SSR_TRANSPARENT");
                clone.EnableKeyword("_ENABLE_FOG_ON_TRANSPARENT");
                clone.SetShaderPassEnabled("TransparentDepthPrepass", false);
                clone.SetShaderPassEnabled("TransparentDepthPostpass", false);
                clone.SetShaderPassEnabled("TransparentBackface", false);
                clone.SetShaderPassEnabled("RayTracingPrepass", false);
                clone.SetShaderPassEnabled("DepthOnly", false);
                clone.SetShaderPassEnabled("ShadowCaster", false);
            }
            if (!sourceAlphaCutout) {
                clone.DisableKeyword("_ALPHATEST_ON");
            } else {
                if (clone.HasProperty("alphaCutoff") && source.HasProperty("alphaCutoff"))
                    clone.SetFloat("alphaCutoff", source.GetFloat("alphaCutoff") * resolvedAlpha);
                if (clone.HasProperty("_Cutoff") && source.HasProperty("_Cutoff"))
                    clone.SetFloat("_Cutoff", source.GetFloat("_Cutoff") * resolvedAlpha);
            }
            clone.SetOverrideTag("RenderType", "Transparent");
            clone.renderQueue = sourceTransparent
                ? (int)UnityEngine.Rendering.RenderQueue.Transparent + 1
                : (int)UnityEngine.Rendering.RenderQueue.Transparent;
        }

        void PruneDeadPreviewMaterials(Dictionary<Material, Material> cache) {
            deadPreviewMaterialKeys.Clear();
            foreach (var kv in cache) {
                if (kv.Key == null || kv.Value == null) deadPreviewMaterialKeys.Add(kv.Key);
            }
            for (int i = 0; i < deadPreviewMaterialKeys.Count; i++) {
                var key = deadPreviewMaterialKeys[i];
                if (cache.TryGetValue(key, out var clone) && clone != null) Destroy(clone);
                cache.Remove(key);
            }
            deadPreviewMaterialKeys.Clear();
        }

        void ClearPrefabPreviewMaterials() {
            foreach (var clone in prefabOkMaterials.Values) {
                if (clone != null) Destroy(clone);
            }
            prefabOkMaterials.Clear();
            foreach (var clone in prefabBadMaterials.Values) {
                if (clone != null) Destroy(clone);
            }
            prefabBadMaterials.Clear();
        }

        /// <summary>The one accepted (blue) or refused (red) fallback ghost material, cached per preview.</summary>
        Material Tinted(bool ok, Color colour) {
            if (ok && okMaterial != null) return okMaterial;
            if (!ok && badMaterial != null) return badMaterial;
            var shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
            var tint = ok ? new Color(0.24f, 0.66f, 1f, 1f) : new Color(colour.r, colour.g, colour.b, 1f);
            float alpha = ok ? 0.56f : 0.58f;
            var material = shader != null
                ? StationGlass.Create(shader, ok ? "edit ghost" : "edit refusal",
                    tint, alpha, 0.32f, 0f, doubleSided: false)
                : new Material(Shader.Find("Sprites/Default")) { name = ok ? "edit ghost" : "edit refusal" };
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 1f);
            if (ok) okMaterial = material; else badMaterial = material;
            return material;
        }

        /// <summary>Depth-ignored translucent ghost material for bored tunnels passing through solid rock/walls.</summary>
        Material TintedTrack(bool ok, Color colour) {
            if (ok && trackOkMaterial != null) return trackOkMaterial;
            if (!ok && trackBadMaterial != null) return trackBadMaterial;
            var fill = new Color(colour.r, colour.g, colour.b, 0.42f);
            var material = CreateUnlitTransparent(ok ? "edit track ghost" : "edit track refusal", fill);
            if (material.HasProperty("_ZTest")) material.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.Always);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 2;
            if (ok) trackOkMaterial = material; else trackBadMaterial = material;
            return material;
        }

        const int BridgePortalMaskQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 10;
        const int BridgePortalResetQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 12;
        const int BridgePortalTrackQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 15;
        const int BridgePortalOverlayQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 18;

        static Shader PortalCutShader() =>
            Resources.Load<Shader>("StationTrackCutPortal") ??
            Shader.Find("Metro/Station Track Cut Portal") ??
            Shader.Find("Universal Render Pipeline/Unlit");

        Material PortalMaskMaterial() {
            if (portalMaskMaterial != null) return portalMaskMaterial;
            var material = new Material(PortalCutShader()) { name = "bridge portal mask" };
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 0f);
            if (material.HasProperty("_ZTest")) material.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.LessEqual);
            if (material.HasProperty("_StencilRef")) material.SetFloat("_StencilRef", 64f);
            if (material.HasProperty("_StencilComp")) material.SetFloat("_StencilComp", (float)UnityEngine.Rendering.CompareFunction.Always);
            if (material.HasProperty("_StencilPass")) material.SetFloat("_StencilPass", (float)UnityEngine.Rendering.StencilOp.Replace);
            if (material.HasProperty("_PushToFar")) material.SetFloat("_PushToFar", 0f);
            material.renderQueue = BridgePortalMaskQueue;
            portalMaskMaterial = material;
            return material;
        }

        Material PortalResetMaterial() {
            if (portalResetMaterial != null) return portalResetMaterial;
            var material = new Material(PortalCutShader()) { name = "bridge portal depth reset" };
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 1f);
            if (material.HasProperty("_ZTest")) material.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.Always);
            if (material.HasProperty("_StencilRef")) material.SetFloat("_StencilRef", 64f);
            if (material.HasProperty("_StencilComp")) material.SetFloat("_StencilComp", (float)UnityEngine.Rendering.CompareFunction.Equal);
            if (material.HasProperty("_StencilPass")) material.SetFloat("_StencilPass", (float)UnityEngine.Rendering.StencilOp.Zero);
            if (material.HasProperty("_PushToFar")) material.SetFloat("_PushToFar", 1f);
            material.renderQueue = BridgePortalResetQueue;
            portalResetMaterial = material;
            return material;
        }

        Material CreateBridgeLitMaterial(string name, Color baseColour, float smoothness, float metallic, bool ok) {
            var shader = Resources.Load<Shader>("StationSectionLit") ??
                Shader.Find("Metro/Station Section Lit") ??
                Shader.Find("Universal Render Pipeline/Lit") ??
                Shader.Find("Unlit/Color");
            var tint = ok ? new Color(0x56 / 255f, 0xc2 / 255f, 1f, 1f) : new Color(1f, 0.27f, 0.2f, 1f);
            var washed = Color.Lerp(baseColour, tint, ok ? 0.12f : 0.70f);
            washed.a = 1f;
            var material = new Material(shader) { name = name };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", washed.linear);
            else material.color = washed;
            if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", smoothness);
            if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", metallic);
            if (material.HasProperty("_Surface")) material.SetFloat("_Surface", 0f);
            if (material.HasProperty("_SrcBlend")) material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.One);
            if (material.HasProperty("_DstBlend")) material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.Zero);
            if (material.HasProperty("_SrcBlendAlpha")) material.SetFloat("_SrcBlendAlpha", (float)UnityEngine.Rendering.BlendMode.One);
            if (material.HasProperty("_DstBlendAlpha")) material.SetFloat("_DstBlendAlpha", (float)UnityEngine.Rendering.BlendMode.Zero);
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 1f);
            if (material.HasProperty("_ZTest")) material.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.LessEqual);
            if (material.HasProperty("_Cull")) material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Back);
            material.renderQueue = BridgePortalTrackQueue;
            return material;
        }

        Material BridgeTrenchWallMaterial(bool ok) {
            if (ok && bridgeTrenchWallOkMaterial != null) return bridgeTrenchWallOkMaterial;
            if (!ok && bridgeTrenchWallBadMaterial != null) return bridgeTrenchWallBadMaterial;
            var material = CreateBridgeLitMaterial(
                ok ? "bridge trench wall ok" : "bridge trench wall bad",
                StationMaterials.Colours[0], 0.18f, 0f, ok);
            if (ok) bridgeTrenchWallOkMaterial = material; else bridgeTrenchWallBadMaterial = material;
            return material;
        }

        Views.StationStreetModuleRenderer.TrackPreviewPalette BridgePreviewPalette(bool ok) {
            if (ok && hasBridgeOkPalette) return bridgeOkPalette;
            if (!ok && hasBridgeBadPalette) return bridgeBadPalette;
            string tag = ok ? " ok" : " bad";
            Material Make(string label, Color c, float smooth, float metal) {
                var m = CreateBridgeLitMaterial("preview " + label + tag, c, smooth, metal, ok);
                bridgePaletteOwned.Add(m);
                return m;
            }
            var palette = new Views.StationStreetModuleRenderer.TrackPreviewPalette {
                Bed = Make("track bed", StationMaterials.Colours[StationMaterials.Platform], .86f, .02f),
                Deck = Make("track deck", StationMaterials.Colours[StationMaterials.Platform], .86f, .02f),
                Ballast = Make("track ballast", new Color(.44f, .44f, .45f, 1f), .06f, .02f),
                BallastSleeper = Make("track ballast sleeper", new Color(.77f, .76f, .73f, 1f), .14f, .02f),
                RailWeb = Make("track rail web", new Color(0x5c / 255f, 0x53 / 255f, 0x4b / 255f, 1f), .48f, .62f),
                Steel = Make("track rail", new Color(0xd0 / 255f, 0xd6 / 255f, 0xdc / 255f, 1f), .82f, .88f),
                Dark = Make("track hardware", StationMaterials.Colours[StationMaterials.Dark], .5f, .4f),
                Power = Make("track power", StationMaterials.Colours[StationMaterials.Warm], .7f, .1f),
                Insulator = Make("track insulator", StationMaterials.Colours[StationMaterials.Light], .4f, .02f),
                Panel = Make("track barrier panel", StationMaterials.Colours[StationMaterials.Light], .55f, .04f),
                Copper = Make("track contact wire", new Color(.68f, .42f, .24f, 1f), .55f, .65f),
                Stopper = Make("track stopper", new Color(.784f, .290f, .212f, 1f), .42f, .05f),
            };
            if (ok) { bridgeOkPalette = palette; hasBridgeOkPalette = true; }
            else { bridgeBadPalette = palette; hasBridgeBadPalette = true; }
            return palette;
        }

        Material BridgeRimMaterial(bool ok) {
            if (ok && bridgeRimOkMaterial != null) return bridgeRimOkMaterial;
            if (!ok && bridgeRimBadMaterial != null) return bridgeRimBadMaterial;
            var colour = ok
                ? new Color(0x6e / 255f, 0xe7 / 255f, 1f, 0.88f)
                : new Color(1f, 0x5a / 255f, 0x52 / 255f, 0.90f);
            var material = CreateUnlitTransparent(ok ? "bridge portal rim ok" : "bridge portal rim bad", colour);
            material.renderQueue = BridgePortalOverlayQueue;
            if (ok) bridgeRimOkMaterial = material; else bridgeRimBadMaterial = material;
            return material;
        }

        Material BridgeArrowMaterial(bool ok) {
            if (ok && bridgeArrowOkMaterial != null) return bridgeArrowOkMaterial;
            if (!ok && bridgeArrowBadMaterial != null) return bridgeArrowBadMaterial;
            var colour = ok
                ? new Color(0xdc / 255f, 0xf8 / 255f, 1f, 0.88f)
                : new Color(1f, 0xd4 / 255f, 0xd0 / 255f, 0.90f);
            var material = CreateUnlitTransparent(ok ? "bridge portal arrow ok" : "bridge portal arrow bad", colour);
            material.renderQueue = BridgePortalOverlayQueue;
            if (ok) bridgeArrowOkMaterial = material; else bridgeArrowBadMaterial = material;
            return material;
        }

        Material RailCutSoftBadMaterial() =>
            railCutSoftBadMaterial ??= CreateUnlitTransparent("edit platform cut soft refusal", new Color(1f, 0.27f, 0.22f, 0.20f));

        Material RailCutHardBadMaterial() =>
            railCutHardBadMaterial ??= CreateUnlitTransparent("edit platform cut blocked cells", new Color(1f, 0.20f, 0.16f, 0.52f));

        Material RailGuideMaterial(bool ok) {
            if (ok && railGuideOkMaterial != null) return railGuideOkMaterial;
            if (!ok && railGuideBadMaterial != null) return railGuideBadMaterial;
            var colour = ok
                ? new Color(0x7e / 255f, 0xe8 / 255f, 1f, 0.80f)
                : new Color(1f, 0x72 / 255f, 0x6a / 255f, 0.80f);
            var material = CreateUnlitTransparent(ok ? "edit platform track guide" : "edit platform track guide bad", colour);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 1;
            if (ok) railGuideOkMaterial = material; else railGuideBadMaterial = material;
            return material;
        }

        Material RailArrowMaterial(bool ok) {
            if (ok && railArrowOkMaterial != null) return railArrowOkMaterial;
            if (!ok && railArrowBadMaterial != null) return railArrowBadMaterial;
            var colour = ok
                ? new Color(0xdc / 255f, 0xf8 / 255f, 1f, 0.94f)
                : new Color(1f, 0xd4 / 255f, 0xd0 / 255f, 0.94f);
            var material = CreateUnlitTransparent(ok ? "edit platform arrow" : "edit platform arrow bad", colour);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 2;
            if (ok) railArrowOkMaterial = material; else railArrowBadMaterial = material;
            return material;
        }

        /// <summary>
        /// Bright unlit travel-direction arrow material for escalator and walkway placement ghosts
        /// (matching <c>EscalatorModel.ts</c>'s <c>mats.ledGreen</c> <c>#48e08a</c>, switching to
        /// refusal red when blocked). Single-sided front faces avoid internal overdraw on the 3D arrow.
        /// </summary>
        Material EscalatorArrowMaterial(bool ok) {
            if (ok && escalatorArrowOkMaterial != null) return escalatorArrowOkMaterial;
            if (!ok && escalatorArrowBadMaterial != null) return escalatorArrowBadMaterial;
            var colour = ok
                ? new Color(0x48 / 255f, 0xe0 / 255f, 0x8a / 255f, 0.90f)
                : new Color(1f, 0x4b / 255f, 0x42 / 255f, 0.90f);
            var material = CreateUnlitTransparent(ok ? "edit escalator arrow" : "edit escalator arrow bad", colour);
            if (material.HasProperty("_Cull")) material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Back);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 2;
            if (ok) escalatorArrowOkMaterial = material; else escalatorArrowBadMaterial = material;
            return material;
        }

        Material PlatformAlightArrowMaterial() {
            if (platformAlightArrowMaterial != null) return platformAlightArrowMaterial;
            var colour = new Color(1f, 0xa7 / 255f, 0x26 / 255f, 0.92f);
            var material = CreateUnlitTransparent("edit platform alight arrow", colour);
            if (material.HasProperty("_Cull")) material.SetFloat("_Cull", (float)UnityEngine.Rendering.CullMode.Back);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 2;
            platformAlightArrowMaterial = material;
            return material;
        }

        Material RailEdgeMaterial(bool ok) {
            if (ok && railEdgeOkMaterial != null) return railEdgeOkMaterial;
            if (!ok && railEdgeBadMaterial != null) return railEdgeBadMaterial;
            var colour = ok
                ? new Color(0x4b / 255f, 0xe8 / 255f, 0xc8 / 255f, 0.72f)
                : new Color(1f, 0x70 / 255f, 0x66 / 255f, 0.28f);
            var material = CreateUnlitTransparent(ok ? "edit platform edge guide" : "edit platform edge guide bad", colour);
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + 1;
            if (ok) railEdgeOkMaterial = material; else railEdgeBadMaterial = material;
            return material;
        }

        /// <summary>Unlit translucent ghost material for line-topology submeshes (such as court nets).</summary>
        Material TintedUnlit(bool ok, Color colour) {
            if (ok && okLineMaterial != null) return okLineMaterial;
            if (!ok && badLineMaterial != null) return badLineMaterial;
            var shader = Shader.Find("Metro/Station Highlight") ?? Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Universal Render Pipeline/Lit");
            var material = new Material(shader) { name = ok ? "edit ghost line" : "edit refusal line" };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", colour);
            if (material.HasProperty("_Color")) material.SetColor("_Color", colour);
            if (material.HasProperty("_Surface")) material.SetFloat("_Surface", 1f);
            if (material.HasProperty("_Blend")) material.SetFloat("_Blend", 0f);
            if (material.HasProperty("_SrcBlend")) material.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            if (material.HasProperty("_DstBlend")) material.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (material.HasProperty("_ZWrite")) material.SetFloat("_ZWrite", 0f);
            material.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            material.SetOverrideTag("RenderType", "Transparent");
            material.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
            if (ok) okLineMaterial = material; else badLineMaterial = material;
            return material;
        }

        /// <summary>
        /// The one selection material, acquired on first use. **Unlit** and `#55b6ff`, like the
        /// source's `Box3Helper` line: a line primitive has no normals to shade, so a Lit
        /// material renders black on half the box and reads as a broken outline. The field used
        /// to start null and `Select` never called this, which is why the mark was magenta.
        /// </summary>
        Material SelectionMaterial() {
            if (selectMaterial != null) return selectMaterial;
            selectMaterial = CreateSelectionMaterial();
            return selectMaterial;
        }

        /// <summary>The selection material a selection mark draws with (`#55b6ff`, unlit).</summary>
        public static Material CreateSelectionMaterial() {
            var shader = Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? Shader.Find("Universal Render Pipeline/Lit")
                ?? Shader.Find("Sprites/Default");
            var material = new Material(shader) { name = "edit selection" };
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", SelectionColour);
            if (material.HasProperty("_Color")) material.SetColor("_Color", SelectionColour);
            return material;
        }

        static object cachedFactsPages;
        static ModuleFacts[] cachedFactsArray;

        static ModuleFacts[] StationFacts(StationIndex station) {
            if (station?.Document == null) return Array.Empty<ModuleFacts>();
            var pages = station.Document.ModulePages;
            if (cachedFactsArray != null && ReferenceEquals(pages, cachedFactsPages)) {
                return cachedFactsArray;
            }
            var modules = station.Document.Modules;
            var facts = new ModuleFacts[modules.Count];
            int idx = 0;
            foreach (var m in modules) facts[idx++] = m.Facts;
            cachedFactsPages = pages;
            cachedFactsArray = facts;
            return facts;
        }

        /// <summary>A document-axis box → a Unity world box (the one swap, once).</summary>
        static Bounds WorldFromDocument(StationBox box) {
            var a = StationCoordinates.Point(new Vector3((float)box.X0, (float)box.Y0, (float)box.Z0));
            var b = StationCoordinates.Point(new Vector3((float)box.X1, (float)box.Y1, (float)box.Z1));
            var min = Vector3.Min(a, b);
            var max = Vector3.Max(a, b);
            return new Bounds((min + max) * 0.5f, max - min);
        }
    }
}
