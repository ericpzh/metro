using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading.Tasks;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// One paint gesture's aimed face and cells: what the brush previews and what its release
    /// commits. A preview never writes — the document, revision and undo stack are untouched
    /// until <see cref="StationPaintTool.Finish"/>.
    /// </summary>
    public sealed class StationPaintPreview {
        /// <summary>The cells whose face would be painted, in region order.</summary>
        public readonly List<StationCellKey> Cells = new List<StationCellKey>();
        /// <summary>Derived oriented <c>z = 0</c> ground-face tiles that would be painted, in region order.</summary>
        public readonly List<StationGroundFaceKey> GroundFaces = new List<StationGroundFaceKey>();
        /// <summary>Multi-face targets (`整块` whole-volume mode), each with its own face.</summary>
        public readonly List<StationFaceTarget> FaceTargets = new List<StationFaceTarget>();
        /// <summary>The roof modules that would be painted by a roof click, flood, or drag.</summary>
        public readonly List<string> RoofIds = new List<string>();
        public StationCellKey Anchor;
        public StationFace Face;
        /// <summary>`single`, `surface`, `volume`, `erase` or `pick`.</summary>
        public string Mode = "single";
        public string Finish = "";
        public string TunnelId = "";
        public string PillarId = "";
        /// <summary>A stable code when the whole gesture is refused (`no-face`, `not-a-block`, `over-limit`).</summary>
        public string Notice = "";
        /// <summary>Dragged rectangle size in metres (`Length × Width`), zero on hover or non-rect modes.</summary>
        public int Length;
        public int Width;
        /// <summary>Monotonic counter incremented when progressive batches append to this preview.</summary>
        public int Version;

        public bool HasPlan => Cells.Count > 0 || GroundFaces.Count > 0 || FaceTargets.Count > 0 || Notice.Length > 0 || TunnelId.Length > 0 || PillarId.Length > 0 || RoofIds.Count > 0;

        public JObject ToJson() {
            if (!HasPlan) return null;
            var json = new JObject {
                ["mode"] = Mode,
                ["face"] = StationFaces.Name(Face),
                ["finish"] = Finish ?? "",
                ["anchor"] = new JArray(Anchor.X, Anchor.Y, Anchor.Z),
                ["notice"] = Notice ?? "",
            };
            if (Length > 0 && Width > 0) {
                json["measure"] = new JObject { ["length"] = Length, ["width"] = Width };
            }
            if (TunnelId.Length > 0) json["moduleId"] = TunnelId;
            else if (PillarId.Length > 0) json["moduleId"] = PillarId;
            if (RoofIds.Count > 0) json["roofIds"] = new JArray(RoofIds);
            var cells = new JArray();
            foreach (var cell in Cells) cells.Add(new JArray(cell.X, cell.Y, cell.Z));
            json["cells"] = cells;
            if (GroundFaces.Count > 0) {
                var gfs = new JArray();
                for (int i = 0; i < GroundFaces.Count; i++) {
                    var gf = GroundFaces[i];
                    gfs.Add(new JObject {
                        ["face"] = gf.Face,
                        ["axis"] = gf.Axis,
                        ["x"] = gf.X,
                        ["y"] = gf.Y,
                    });
                }
                json["groundFaces"] = gfs;
            }
            return json;
        }
    }

    /// <summary>
    /// The 材质 (paint) brush on the canvas (plan 27 §6). One port of
    /// `game/src/app/tools/PaintTool.ts`: press a face and release to paint it, drag to paint the
    /// rectangle on the anchor's plane (a line with Shift), and use the 整个 surface mode to
    /// flood the connected faces. The secondary button erases back to the bare finish; the
    /// eyedropper (`pick`) mode lifts a face's finish into the brush instead of editing.
    ///
    /// The face itself comes from the event's one scene hit — the authored face for an ordinary
    /// block, the dominant axis of the geometric normal for a slope — so the quad the ghost
    /// draws and the face the release paints are the same surface.
    /// </summary>
    public static class StationPaintTool {
        public const string PaintModeSetting = "paintMode";
        public const string PaintFinishSetting = "paintFinish";

        static StationPaintGesture gesture;
        static StationPaintPreview preview = new StationPaintPreview();
        static StationPaintSnapshot hoverSurfaceSnapshot;
        static int hoverSurfaceRevision = -1;
        static StationCellKey hoverSurfaceCell;
        static StationGroundFaceKey? hoverSurfaceGroundFace;
        static StationFace hoverSurfaceFace;
        static List<StationCellKey> hoverSurfaceRegion;
        static HashSet<StationCellKey> hoverSurfaceCellSet;
        static List<StationGroundFaceKey> hoverSurfaceGroundFaces;
        static HashSet<StationGroundFaceKey> hoverSurfaceGroundFaceSet;
        static bool hoverSurfaceOverLimit;
        static StationPaintSnapshot hoverVolumeSnapshot;
        static int hoverVolumeRevision = -1;
        static StationCellKey hoverVolumeCell;
        static List<StationFaceTarget> hoverVolumeFaces;
        static HashSet<StationCellKey> hoverVolumeCellSet;
        static bool hoverVolumeOverLimit;
        static int hoverRoofRevision = -1;
        static string hoverRoofAnchorId = "";
        static List<string> hoverRoofIds;
        static HashSet<string> hoverRoofIdSet;
        static ProgressivePreviewJob activeJob;

        sealed class ProgressivePreviewJob {
            public readonly StationPaintSnapshot Snapshot;
            public readonly int Revision;
            public readonly StationCellKey Anchor;
            public readonly StationGroundFaceKey? AnchorGroundFace;
            public readonly StationFace Face;
            public readonly string Mode;
            public readonly double? HitWorldX;
            public readonly double? HitWorldY;
            public volatile bool Cancelled;
            public volatile bool Completed;
            public volatile bool OverLimit;
            public volatile bool NotABlock;
            public volatile bool AnchorExposed;
            public readonly HashSet<StationCellKey> LoadedCells = new HashSet<StationCellKey>();
            public readonly HashSet<StationGroundFaceKey> LoadedGroundFaces = new HashSet<StationGroundFaceKey>();
            public readonly ConcurrentQueue<List<StationCellKey>> SurfaceBatches = new ConcurrentQueue<List<StationCellKey>>();
            public readonly ConcurrentQueue<List<StationGroundFaceKey>> SurfaceGroundFaceBatches = new ConcurrentQueue<List<StationGroundFaceKey>>();
            public readonly ConcurrentQueue<List<StationFaceTarget>> VolumeBatches = new ConcurrentQueue<List<StationFaceTarget>>();

            public ProgressivePreviewJob(StationPaintSnapshot snapshot, int revision, StationCellKey anchor, StationFace face, string mode,
                double? hitWorldX = null, double? hitWorldY = null, StationGroundFaceKey? anchorGroundFace = null) {
                Snapshot = snapshot;
                Revision = revision;
                Anchor = anchor;
                AnchorGroundFace = anchorGroundFace;
                Face = face;
                Mode = mode;
                HitWorldX = hitWorldX;
                HitWorldY = hitWorldY;
                if (anchorGroundFace.HasValue) LoadedGroundFaces.Add(anchorGroundFace.Value);
                else LoadedCells.Add(anchor);
            }
        }

        /// <summary>The last aimed region (null when the brush is not aiming a face).</summary>
        public static StationPaintPreview Preview => preview;
        public static bool HasGesture => gesture != null;
        public static bool IsRoofGesture => gesture != null && gesture.RoofId.Length > 0;
        public static bool IsGroundFaceGesture => gesture != null && gesture.HasGroundFace;
        public static bool HasActiveProgressiveJob => activeJob != null;

        sealed class StationPaintGesture {
            public StationCellKey Anchor;
            public bool HasGroundFace;
            public StationGroundFaceKey GroundFaceKey;
            public StationFace Face;
            public int Button;
            public string Mode = "single";
            public string Finish = "";
            public float PressX, PressY;
            public double PressTimeMs;
            public bool Shift;
            public bool Dragging;
            public int Revision;
            public string TunnelId = "";
            public string PillarId = "";
            public string RoofId = "";
            public string RoofVariant = "";
            public string RoofPlateSnap = "";
            public StationFace RoofFace = StationFace.Top;
            public List<string> RoofSurfaceIds;
            /// <summary>The flood region resolved once at the press, reused for preview and commit.</summary>
            public List<StationCellKey> Region;
            public List<StationGroundFaceKey> GroundFaceRegion;
            public bool RegionOverLimit;
            /// <summary>The whole-volume (`整块`) exposed faces resolved once at the press.</summary>
            public List<StationFaceTarget> VolumeFaces;
            public bool VolumeOverLimit;
        }

        public static void Reset() {
            CancelProgressiveJob();
            gesture = null;
            preview = new StationPaintPreview();
            hoverSurfaceSnapshot = null;
            hoverSurfaceRevision = -1;
            hoverSurfaceGroundFace = null;
            hoverSurfaceRegion = null;
            hoverSurfaceCellSet = null;
            hoverSurfaceGroundFaces = null;
            hoverSurfaceGroundFaceSet = null;
            hoverSurfaceOverLimit = false;
            hoverVolumeSnapshot = null;
            hoverVolumeRevision = -1;
            hoverVolumeFaces = null;
            hoverVolumeCellSet = null;
            hoverVolumeOverLimit = false;
            hoverRoofRevision = -1;
            hoverRoofAnchorId = "";
            hoverRoofIds = null;
            hoverRoofIdSet = null;
        }

        static HashSet<StationCellKey> BuildCellSet(List<StationCellKey> cells) {
            var set = new HashSet<StationCellKey>();
            if (cells != null) {
                for (int i = 0; i < cells.Count; i++) set.Add(cells[i]);
            }
            return set;
        }

        static HashSet<StationCellKey> BuildVolumeCellSet(List<StationFaceTarget> faces) {
            var set = new HashSet<StationCellKey>();
            if (faces != null) {
                for (int i = 0; i < faces.Count; i++) set.Add(faces[i].Cell);
            }
            return set;
        }

        static HashSet<StationGroundFaceKey> BuildGroundFaceSet(List<StationGroundFaceKey> gfs) {
            var set = new HashSet<StationGroundFaceKey>();
            if (gfs != null) {
                for (int i = 0; i < gfs.Count; i++) set.Add(gfs[i]);
            }
            return set;
        }

        static void CancelProgressiveJob() {
            if (activeJob != null) {
                activeJob.Cancelled = true;
                activeJob = null;
            }
        }

        static void ResolveHitXY(StationSceneHit hit, StationCellKey cell, out double? hitWorldX, out double? hitWorldY) {
            if (hit != null && hit.HasCell &&
                (hit.HasGroundFace ||
                 (Math.Abs(hit.Point.X - (cell.X + 0.5)) <= 2.0 &&
                  Math.Abs(hit.Point.Y - (cell.Y + 0.5)) <= 2.0))) {
                hitWorldX = hit.Point.X;
                hitWorldY = hit.Point.Y;
            } else {
                hitWorldX = null;
                hitWorldY = null;
            }
        }

        static void ResolveGroundFaceDragWorld(StationPaintGesture current, StationSceneHit hit, Ray ray,
            out double wx, out double wy) {
            float docZ = current.Face == StationFace.Top ? StationPaintSnapshot.GroundZ + 1f : StationPaintSnapshot.GroundZ;
            if (ray.direction.sqrMagnitude > 1e-12f) {
                float planeY = StationCoordinates.Point(new Vector3(0f, 0f, docZ)).y;
                var plane = new Plane(Vector3.up, new Vector3(0f, planeY, 0f));
                if (plane.Raycast(ray, out float dist) && dist >= 0f && dist < 5000f) {
                    var doc = StationCoordinates.WorldToDocument(ray.origin + ray.direction * dist);
                    wx = doc.x;
                    wy = doc.y;
                    return;
                }
            }
            if (hit != null && hit.HasCell) {
                wx = hit.Point.X;
                wy = hit.Point.Y;
                return;
            }
            Metro.Sim.StationBlockAxis.OrientedCellCenter(
                current.GroundFaceKey.X, current.GroundFaceKey.Y, current.GroundFaceKey.Axis, out wx, out wy);
        }

        static void StartProgressiveJob(StationPaintSnapshot snapshot, int revision, StationCellKey anchor, StationFace face, string mode,
            double? hitWorldX = null, double? hitWorldY = null, StationGroundFaceKey? anchorGroundFace = null) {
            CancelProgressiveJob();
            var job = new ProgressivePreviewJob(snapshot, revision, anchor, face, mode, hitWorldX, hitWorldY, anchorGroundFace);
            activeJob = job;
            Task.Run(() => RunProgressiveJob(job));
        }

        static void RunProgressiveJob(ProgressivePreviewJob job) {
            try {
                if (job.Cancelled) return;
                if (job.Mode == "surface") {
                    StationFinishEdits.FloodRegionProgressive(
                        job.Snapshot,
                        job.Anchor,
                        job.Face,
                        batch => {
                            if (!job.Cancelled && batch != null && batch.Count > 0) {
                                job.SurfaceBatches.Enqueue(batch);
                            }
                        },
                        gfBatch => {
                            if (!job.Cancelled && gfBatch != null && gfBatch.Count > 0) {
                                job.SurfaceGroundFaceBatches.Enqueue(gfBatch);
                            }
                        },
                        () => job.Cancelled,
                        out var overLimit,
                        out var anchorExposed,
                        StationFinishEdits.DefaultMaxRegionCells,
                        job.HitWorldX,
                        job.HitWorldY,
                        job.AnchorGroundFace);
                    job.OverLimit = overLimit;
                    job.AnchorExposed = anchorExposed;
                } else if (job.Mode == "volume") {
                    StationFinishEdits.VolumeFacesProgressive(
                        job.Snapshot,
                        job.Anchor,
                        job.Face,
                        batch => {
                            if (!job.Cancelled && batch != null && batch.Count > 0) {
                                job.VolumeBatches.Enqueue(batch);
                            }
                        },
                        () => job.Cancelled,
                        out var overLimit,
                        out var validVolume);
                    job.OverLimit = overLimit;
                    job.NotABlock = !overLimit && !validVolume;
                }
            } finally {
                job.Completed = true;
            }
        }

        /// <summary>
        /// Drain at most one progressive batch from the active background preview job onto the
        /// live preview mesh, so large surface/volume previews load smoothly across frames without
        /// blocking the main thread. Returns true when the preview changed on this frame.
        /// </summary>
        public static bool PumpProgressivePreview(StationGameHost host, StationEditHost editHost = null) {
            var job = activeJob;
            if (job == null) return false;
            if (job.Cancelled || host == null || job.Revision != host.CurrentRevision || gesture != null ||
                !string.Equals(StationToolSelection.Active, "paint", StringComparison.Ordinal)) {
                CancelProgressiveJob();
                return false;
            }
            if (job.Mode == "surface") {
                bool gotCells = job.SurfaceBatches.TryDequeue(out var batch);
                bool gotGfs = job.SurfaceGroundFaceBatches.TryDequeue(out var gfBatch);
                if (gotCells || gotGfs) {
                    if (job.Cancelled) return false;
                    if (gotCells && batch != null && batch.Count > 0) {
                        preview.Cells.AddRange(batch);
                        for (int i = 0; i < batch.Count; i++) job.LoadedCells.Add(batch[i]);
                    }
                    if (gotGfs && gfBatch != null && gfBatch.Count > 0) {
                        preview.GroundFaces.AddRange(gfBatch);
                        for (int i = 0; i < gfBatch.Count; i++) job.LoadedGroundFaces.Add(gfBatch[i]);
                    }
                    preview.Version++;
                    StationEditSession.Paint = preview;
                    var pv = (editHost ?? StationEditHost.Ensure())?.Preview;
                    if (gotCells && batch != null && batch.Count > 0) pv?.AppendFaceBatch(preview, batch);
                    if (gotGfs && gfBatch != null && gfBatch.Count > 0) pv?.AppendGroundFaceBatch(preview, gfBatch);
                    return true;
                }
                if (!job.Completed) return false;
                activeJob = null;
                if (job.OverLimit) {
                    var explored = new List<StationCellKey>(preview.Cells);
                    var exploredGfs = new List<StationGroundFaceKey>(preview.GroundFaces);
                    if (explored.Count == 0 && exploredGfs.Count == 0) {
                        if (job.AnchorGroundFace.HasValue) exploredGfs.Add(job.AnchorGroundFace.Value);
                        else explored.Add(job.Anchor);
                    }
                    hoverSurfaceSnapshot = job.Snapshot;
                    hoverSurfaceRevision = job.Revision;
                    hoverSurfaceCell = job.Anchor;
                    hoverSurfaceGroundFace = job.AnchorGroundFace;
                    hoverSurfaceFace = job.Face;
                    hoverSurfaceRegion = explored;
                    hoverSurfaceCellSet = job.LoadedCells.Count > 0 ? job.LoadedCells : BuildCellSet(explored);
                    hoverSurfaceGroundFaces = exploredGfs;
                    hoverSurfaceGroundFaceSet = job.LoadedGroundFaces.Count > 0 ? job.LoadedGroundFaces : BuildGroundFaceSet(exploredGfs);
                    hoverSurfaceOverLimit = true;
                    preview = new StationPaintPreview {
                        Anchor = job.Anchor,
                        Face = job.Face,
                        Mode = "surface",
                        Finish = ArmedFinish(),
                        Notice = "over-limit",
                    };
                    preview.Cells.AddRange(explored);
                    preview.GroundFaces.AddRange(exploredGfs);
                    StationEditSession.Paint = preview;
                    (editHost ?? StationEditHost.Ensure())?.Preview?.ShowFaces(preview);
                    return true;
                }
                hoverSurfaceSnapshot = job.Snapshot;
                hoverSurfaceRevision = job.Revision;
                hoverSurfaceCell = job.Anchor;
                hoverSurfaceGroundFace = job.AnchorGroundFace;
                hoverSurfaceFace = job.Face;
                hoverSurfaceRegion = job.AnchorExposed ? new List<StationCellKey>(preview.Cells) : new List<StationCellKey>();
                hoverSurfaceCellSet = job.AnchorExposed ? job.LoadedCells : null;
                hoverSurfaceGroundFaces = job.AnchorExposed ? new List<StationGroundFaceKey>(preview.GroundFaces) : new List<StationGroundFaceKey>();
                hoverSurfaceGroundFaceSet = job.AnchorExposed ? job.LoadedGroundFaces : null;
                hoverSurfaceOverLimit = false;
                return false;
            }
            if (job.Mode == "volume") {
                if (job.VolumeBatches.TryDequeue(out var batch)) {
                    if (job.Cancelled) return false;
                    preview.FaceTargets.AddRange(batch);
                    for (int i = 0; i < batch.Count; i++) job.LoadedCells.Add(batch[i].Cell);
                    preview.Version++;
                    StationEditSession.Paint = preview;
                    (editHost ?? StationEditHost.Ensure())?.Preview?.AppendFaceTargetBatch(preview, batch);
                    return true;
                }
                if (!job.Completed) return false;
                activeJob = null;
                if (job.OverLimit || job.NotABlock) {
                    hoverVolumeSnapshot = job.Snapshot;
                    hoverVolumeRevision = job.Revision;
                    hoverVolumeCell = job.Anchor;
                    hoverVolumeFaces = new List<StationFaceTarget>();
                    hoverVolumeCellSet = null;
                    hoverVolumeOverLimit = job.OverLimit;
                    preview = new StationPaintPreview {
                        Anchor = job.Anchor,
                        Face = job.Face,
                        Mode = "volume",
                        Finish = ArmedFinish(),
                        Notice = job.OverLimit ? "over-limit" : "not-a-block",
                    };
                    preview.Cells.Add(job.Anchor);
                    StationEditSession.Paint = preview;
                    (editHost ?? StationEditHost.Ensure())?.Preview?.ShowFaces(preview);
                    return true;
                }
                hoverVolumeSnapshot = job.Snapshot;
                hoverVolumeRevision = job.Revision;
                hoverVolumeCell = job.Anchor;
                hoverVolumeFaces = new List<StationFaceTarget>(preview.FaceTargets);
                hoverVolumeCellSet = job.LoadedCells;
                hoverVolumeOverLimit = false;
                return false;
            }
            return false;
        }

        static bool TryGetCachedSurfaceRegion(StationPaintSnapshot snapshot, int revision, StationCellKey cell, StationFace face,
            out List<StationCellKey> region, out List<StationGroundFaceKey> groundFaces, out bool overLimit,
            StationGroundFaceKey? groundFace = null) {
            if (ReferenceEquals(hoverSurfaceSnapshot, snapshot) && hoverSurfaceRevision == revision &&
                hoverSurfaceFace == face && (hoverSurfaceRegion != null || hoverSurfaceGroundFaces != null)) {
                bool match = groundFace.HasValue
                    ? ((hoverSurfaceGroundFace.HasValue && hoverSurfaceGroundFace.Value == groundFace.Value) ||
                       (hoverSurfaceGroundFaceSet != null && hoverSurfaceGroundFaceSet.Contains(groundFace.Value)))
                    : ((!hoverSurfaceGroundFace.HasValue && hoverSurfaceCell.Equals(cell)) ||
                       (hoverSurfaceCellSet != null && hoverSurfaceCellSet.Contains(cell)));
                if (match) {
                    region = hoverSurfaceRegion ?? new List<StationCellKey>();
                    groundFaces = hoverSurfaceGroundFaces ?? new List<StationGroundFaceKey>();
                    overLimit = hoverSurfaceOverLimit;
                    return true;
                }
            }
            region = null;
            groundFaces = null;
            overLimit = false;
            return false;
        }

        static bool TryGetCachedVolumeFaces(StationPaintSnapshot snapshot, int revision, StationCellKey cell,
            out List<StationFaceTarget> faces, out bool overLimit) {
            if (ReferenceEquals(hoverVolumeSnapshot, snapshot) && hoverVolumeRevision == revision &&
                hoverVolumeFaces != null &&
                (hoverVolumeCell.Equals(cell) || (!hoverVolumeOverLimit && hoverVolumeCellSet != null && hoverVolumeCellSet.Contains(cell)))) {
                faces = hoverVolumeFaces;
                overLimit = hoverVolumeOverLimit;
                return true;
            }
            faces = null;
            overLimit = false;
            return false;
        }

        static List<StationCellKey> CachedSurfaceRegion(StationPaintSnapshot snapshot, int revision, StationCellKey cell, StationFace face,
            out bool overLimit, out List<StationGroundFaceKey> groundFaces,
            double? hitWorldX = null, double? hitWorldY = null, StationGroundFaceKey? groundFace = null) {
            if (TryGetCachedSurfaceRegion(snapshot, revision, cell, face, out var cached, out groundFaces, out overLimit, groundFace)) {
                return cached;
            }
            var region = StationFinishEdits.FloodRegion(snapshot, cell, face, out overLimit, out groundFaces,
                StationFinishEdits.DefaultMaxRegionCells, hitWorldX, hitWorldY, groundFace);
            hoverSurfaceSnapshot = snapshot;
            hoverSurfaceRevision = revision;
            hoverSurfaceCell = cell;
            hoverSurfaceGroundFace = groundFace;
            hoverSurfaceFace = face;
            hoverSurfaceRegion = region;
            hoverSurfaceCellSet = region.Count > 0 ? BuildCellSet(region) : null;
            hoverSurfaceGroundFaces = groundFaces;
            hoverSurfaceGroundFaceSet = groundFaces != null && groundFaces.Count > 0 ? BuildGroundFaceSet(groundFaces) : null;
            hoverSurfaceOverLimit = overLimit;
            return region;
        }

        static List<StationFaceTarget> CachedVolumeFaces(StationPaintSnapshot snapshot, int revision, StationCellKey cell, out bool overLimit) {
            if (TryGetCachedVolumeFaces(snapshot, revision, cell, out var cached, out overLimit)) {
                return cached;
            }
            var faces = StationFinishEdits.VolumeFaces(snapshot, cell, out overLimit);
            hoverVolumeSnapshot = snapshot;
            hoverVolumeRevision = revision;
            hoverVolumeCell = cell;
            hoverVolumeFaces = faces;
            hoverVolumeCellSet = !overLimit && faces.Count > 0 ? BuildVolumeCellSet(faces) : null;
            hoverVolumeOverLimit = overLimit;
            return faces;
        }

        /// <summary>The brush's finish, from the committed settings, falling back to the palette default.</summary>
        public static string ArmedFinish() {
            var finish = StationToolSelection.Setting(PaintFinishSetting);
            return finish.Length > 0 ? finish : StationFinishIds.DefaultMaterial;
        }

        /// <summary>The brush's mode: `single` unless the player chose 整个 or 取色.</summary>
        public static string ArmedMode() {
            var mode = StationToolSelection.Setting(PaintModeSetting);
            return mode.Length > 0 ? mode : "single";
        }

        /// <summary>
        /// Arm a paint gesture from one press. In `pick` mode the press lifts the face's finish
        /// into the brush and arms nothing (the reference's momentary eyedropper).
        /// </summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string reason) {
            CancelProgressiveJob();
            reason = null;
            string mode = ArmedMode();
            string finish = ArmedFinish();
            if (button == 2) mode = "erase";
            if (IsTunnelCasing(hit) || IsTrackSurface(hit)) {
                preview = TunnelPreview(hit, mode, finish);
                StationEditSession.Paint = preview;
                if (mode == "pick") {
                    bool roundTunnel = StationTunnelRules.IsRound(hit.Module.Config);
                    string lifted = EffectiveTrackFaceFinish(hit.Module.Config, preview.Face, roundTunnel);
                    StationEditSession.PaintPick = new JObject {
                        ["cell"] = new JArray(hit.Module.X, hit.Module.Y, hit.Module.Z),
                        ["face"] = StationFaces.Name(preview.Face),
                        ["finish"] = lifted,
                    };
                    return true;
                }
                gesture = new StationPaintGesture {
                    TunnelId = hit.Module.Id, Face = preview.Face, Mode = mode, Finish = finish, Revision = host.CurrentRevision,
                };
                return true;
            }
            if (IsPillar(hit)) {
                if (mode == "pick") {
                    var painted = hit.Module.Config.Text("finish");
                    string fallback = string.Equals(hit.Module.Config.Text("size"), "thick", StringComparison.Ordinal)
                        ? StationFinishIds.DefaultMaterial
                        : "ceil.steel";
                    string lifted = painted.Length > 0 ? painted : fallback;
                    preview = PillarPreview(hit, mode, lifted);
                    StationEditSession.Paint = preview;
                    StationEditSession.PaintPick = new JObject {
                        ["cell"] = new JArray(hit.Module.X, hit.Module.Y, hit.Module.Z),
                        ["face"] = StationFaces.Name(preview.Face),
                        ["finish"] = lifted,
                    };
                    return true;
                }
                preview = PillarPreview(hit, mode, finish);
                StationEditSession.Paint = preview;
                gesture = new StationPaintGesture {
                    PillarId = hit.Module.Id, Mode = mode, Finish = finish, Revision = host.CurrentRevision,
                };
                return true;
            }
            if (IsRoof(hit)) {
                var roofFace = RoofTargetFace(hit.Module, hit.ModuleNormal);
                if (mode == "pick") {
                    string painted = roofFace == StationFace.Bottom
                        ? hit.Module.Config.Text("bottomFinish")
                        : "";
                    if (painted.Length == 0) painted = hit.Module.Config.Text("finish");
                    string lifted = painted.Length > 0 ? painted : StationStructureGeometry.DefaultRoofFinish;
                    StationEditSession.PaintPick = new JObject {
                        ["cell"] = new JArray(hit.Module.X, hit.Module.Y, hit.Module.Z),
                        ["face"] = StationFaces.Name(roofFace),
                        ["finish"] = lifted,
                    };
                    preview = RoofPreview(new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z), roofFace, mode, lifted, null);
                    StationEditSession.Paint = preview;
                    return true;
                }
                var anchor = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                var surfaceIds = mode == "surface" ? CachedFloodRoofs(host.Index, host.CurrentRevision, hit.Module) : null;
                gesture = new StationPaintGesture {
                    Anchor = anchor,
                    Face = roofFace,
                    Button = button,
                    Mode = mode,
                    Finish = finish,
                    PressX = pointer.X,
                    PressY = pointer.Y,
                    PressTimeMs = pointer.TimeMs,
                    Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                    Revision = host.CurrentRevision,
                    RoofId = hit.Module.Id,
                    RoofVariant = hit.Module.Config.Text("variant"),
                    RoofPlateSnap = hit.Module.Config.Text("plateSnap"),
                    RoofFace = roofFace,
                    RoofSurfaceIds = surfaceIds,
                };
                int roofMeasure = mode == "single" || mode == "erase" ? 1 : 0;
                IEnumerable<string> previewIds = surfaceIds != null ? (IEnumerable<string>)surfaceIds : new[] { hit.Module.Id };
                preview = RoofPreview(anchor, roofFace, mode, finish, previewIds, roofMeasure, roofMeasure);
                StationEditSession.Paint = preview;
                return true;
            }
            var game = StationPaintGame.Current();
            if (game == null) { reason = "no-session"; return false; }
            if (!TryResolveFace(hit, out var cell, out var face)) { reason = "no-face"; return false; }
            StationGroundFaceKey? groundFace = hit != null && hit.HasGroundFace ? hit.GroundFaceKey : (StationGroundFaceKey?)null;
            if (mode == "pick") {
                string liftedFinish = groundFace.HasValue
                    ? game.Snapshot.GroundFaceFinishOf(groundFace.Value)
                    : StationFinishEdits.ResolveHover(game.Snapshot, cell.X, cell.Y, cell.Z, face).Finish ?? "";
                StationEditSession.PaintPick = new JObject {
                    ["cell"] = new JArray(cell.X, cell.Y, cell.Z),
                    ["face"] = StationFaces.Name(face),
                    ["finish"] = liftedFinish,
                };
                preview = new StationPaintPreview { Anchor = cell, Face = face, Mode = "pick", Finish = liftedFinish };
                StationEditSession.Paint = preview;
                return true;
            }
            gesture = new StationPaintGesture {
                Anchor = cell,
                HasGroundFace = groundFace.HasValue,
                GroundFaceKey = groundFace ?? default,
                Face = face,
                Button = button,
                Mode = mode,
                Finish = finish,
                PressX = pointer.X,
                PressY = pointer.Y,
                PressTimeMs = pointer.TimeMs,
                Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0,
                Revision = host.CurrentRevision,
            };
            if (mode == "surface") {
                // The connected region is resolved once: a flood is the expensive half of the
                // gesture, and neither the preview nor the release can change during the drag.
                ResolveHitXY(hit, cell, out var hx, out var hy);
                gesture.Region = CachedSurfaceRegion(game.Snapshot, host.CurrentRevision, cell, face,
                    out gesture.RegionOverLimit, out gesture.GroundFaceRegion, hx, hy, groundFace);
                bool anyTarget = gesture.Region.Count > 0 || (gesture.GroundFaceRegion != null && gesture.GroundFaceRegion.Count > 0);
                if (gesture.RegionOverLimit || !anyTarget) {
                    preview = new StationPaintPreview {
                        Anchor = cell, Face = face, Mode = mode, Finish = finish,
                        Notice = gesture.RegionOverLimit ? "over-limit" : "no-face",
                    };
                    if (gesture.RegionOverLimit) {
                        if (gesture.Region.Count > 0) preview.Cells.AddRange(gesture.Region);
                        if (gesture.GroundFaceRegion != null && gesture.GroundFaceRegion.Count > 0) preview.GroundFaces.AddRange(gesture.GroundFaceRegion);
                        if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) {
                            if (groundFace.HasValue) preview.GroundFaces.Add(groundFace.Value);
                            else preview.Cells.Add(cell);
                        }
                    }
                    StationEditSession.Paint = preview;
                    return true;
                }
            } else if (mode == "volume") {
                if (groundFace.HasValue) {
                    gesture.VolumeFaces = new List<StationFaceTarget>(0);
                    preview = new StationPaintPreview {
                        Anchor = cell, Face = face, Mode = mode, Finish = finish, Notice = "not-a-block",
                    };
                    preview.GroundFaces.Add(groundFace.Value);
                    StationEditSession.Paint = preview;
                    return true;
                }
                gesture.VolumeFaces = CachedVolumeFaces(game.Snapshot, host.CurrentRevision, cell, out gesture.VolumeOverLimit);
                if (gesture.VolumeOverLimit || gesture.VolumeFaces.Count == 0) {
                    preview = new StationPaintPreview {
                        Anchor = cell, Face = face, Mode = mode, Finish = finish,
                        Notice = gesture.VolumeOverLimit ? "over-limit" : "not-a-block",
                    };
                    preview.Cells.Add(cell);
                    StationEditSession.Paint = preview;
                    return true;
                }
            }
            Aim(host, hit, pointer, true);
            return true;
        }

        /// <summary>Re-aim the brush at one fresh hit (a move, or a re-aimed cached pointer).</summary>
        public static void Aim(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            bool fresh = false, Ray ray = default) {
            if (gesture != null && (gesture.TunnelId.Length > 0 || gesture.PillarId.Length > 0)) return;
            if (gesture != null && gesture.RoofId.Length > 0) {
                if (host?.Index == null) return;
                var anchorRoof = host.Index.GetModule(gesture.RoofId);
                if (anchorRoof == null) return;
                gesture.Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0;
                gesture.Dragging = IsDeliberate(gesture, pointer);
                int roofLength = 0, roofWidth = 0;
                List<string> roofIds;
                if (gesture.Dragging) {
                    var target = ResolveRoofTarget(gesture, hit, ray);
                    roofIds = RoofsInRect(host.Index, anchorRoof, gesture.Anchor, target);
                    roofLength = Math.Abs(target.X - gesture.Anchor.X) + 1;
                    roofWidth = Math.Abs(target.Y - gesture.Anchor.Y) + 1;
                } else if (gesture.Mode == "surface" && gesture.RoofSurfaceIds != null && gesture.RoofSurfaceIds.Count > 0) {
                    roofIds = gesture.RoofSurfaceIds;
                } else {
                    roofIds = new List<string> { gesture.RoofId };
                    if (gesture.Mode == "single" || gesture.Mode == "erase") {
                        roofLength = 1;
                        roofWidth = 1;
                    }
                }
                preview = RoofPreview(gesture.Anchor, gesture.RoofFace, gesture.Mode, gesture.Finish, roofIds, roofLength, roofWidth);
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture == null && (IsTunnelCasing(hit) || IsTrackSurface(hit))) {
                CancelProgressiveJob();
                string mode = ArmedMode();
                if (mode == "pick") { preview = new StationPaintPreview(); StationEditSession.Paint = null; return; }
                preview = TunnelPreview(hit, mode, ArmedFinish());
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture == null && IsPillar(hit)) {
                CancelProgressiveJob();
                string mode = ArmedMode();
                if (mode == "pick") { preview = new StationPaintPreview(); StationEditSession.Paint = null; return; }
                preview = PillarPreview(hit, mode, ArmedFinish());
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture == null && IsRoof(hit)) {
                CancelProgressiveJob();
                string mode = ArmedMode();
                if (mode == "pick") { preview = new StationPaintPreview(); StationEditSession.Paint = null; return; }
                string armedFinish = ArmedFinish();
                var anchor = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z);
                var roofFace = RoofTargetFace(hit.Module, hit.ModuleNormal);
                if (mode == "surface" && host?.Index != null) {
                    var surfaceIds = CachedFloodRoofs(host.Index, host.CurrentRevision, hit.Module);
                    if (preview != null && preview.Mode == mode && preview.Face == roofFace && preview.Notice.Length == 0 &&
                        preview.RoofIds.Count == surfaceIds.Count && hoverRoofIdSet != null &&
                        preview.RoofIds.Count > 0 && hoverRoofIdSet.Contains(preview.RoofIds[0])) {
                        preview.Finish = armedFinish;
                        StationEditSession.Paint = preview;
                        return;
                    }
                    preview = RoofPreview(anchor, roofFace, mode, armedFinish, surfaceIds);
                } else {
                    if (preview != null && preview.Mode == mode && preview.Face == roofFace && preview.Notice.Length == 0 &&
                        preview.RoofIds.Count == 1 && string.Equals(preview.RoofIds[0], hit.Module.Id, StringComparison.Ordinal)) {
                        preview.Finish = armedFinish;
                        StationEditSession.Paint = preview;
                        return;
                    }
                    preview = RoofPreview(anchor, roofFace, mode, armedFinish, new[] { hit.Module.Id });
                }
                StationEditSession.Paint = preview;
                return;
            }
            var game = StationPaintGame.Current();
            if (game == null) return;
            if (gesture == null) {
                if (!TryResolveFace(hit, out var cell, out var face)) {
                    CancelProgressiveJob();
                    preview = new StationPaintPreview();
                    return;
                }
                string mode = ArmedMode();
                if (mode == "pick") {
                    CancelProgressiveJob();
                    return;
                }
                string armedFinish = ArmedFinish();
                int rev = host != null ? host.CurrentRevision : game.Snapshot.Revision;
                StationGroundFaceKey? hoverGf = hit != null && hit.HasGroundFace ? hit.GroundFaceKey : (StationGroundFaceKey?)null;
                if (mode == "volume") {
                    if (hoverGf.HasValue) {
                        CancelProgressiveJob();
                        if (preview != null && preview.Mode == "volume" && preview.Notice == "not-a-block" &&
                            preview.GroundFaces.Count == 1 && preview.GroundFaces[0] == hoverGf.Value) {
                            preview.Finish = armedFinish;
                            StationEditSession.Paint = preview;
                            return;
                        }
                        preview = new StationPaintPreview {
                            Anchor = cell, Face = face, Mode = mode, Finish = armedFinish, Notice = "not-a-block",
                        };
                        preview.GroundFaces.Add(hoverGf.Value);
                        StationEditSession.Paint = preview;
                        return;
                    }
                    if (!StationFinishEdits.IsVolumeCandidateCell(game.Snapshot, cell)) {
                        CancelProgressiveJob();
                        if (preview != null && preview.Mode == "volume" && preview.Notice == "not-a-block" &&
                            preview.Anchor.Equals(cell) && preview.Face == face && preview.Cells.Count == 1) {
                            preview.Finish = armedFinish;
                            StationEditSession.Paint = preview;
                            return;
                        }
                        preview = new StationPaintPreview {
                            Anchor = cell, Face = face, Mode = mode, Finish = armedFinish, Notice = "not-a-block",
                        };
                        preview.Cells.Add(cell);
                        StationEditSession.Paint = preview;
                        return;
                    }
                    if (activeJob != null && activeJob.Mode == "volume" &&
                        ReferenceEquals(activeJob.Snapshot, game.Snapshot) && activeJob.Revision == rev &&
                        (activeJob.Anchor.Equals(cell) || activeJob.LoadedCells.Contains(cell))) {
                        preview.Finish = armedFinish;
                        StationEditSession.Paint = preview;
                        return;
                    }
                    if (TryGetCachedVolumeFaces(game.Snapshot, rev, cell, out var cachedVol, out var cachedVolOver)) {
                        CancelProgressiveJob();
                        bool sameRenderedVolume = preview != null && preview.Mode == "volume" &&
                            ((cachedVolOver && preview.Notice == "over-limit" && preview.Anchor.Equals(cell)) ||
                             (!cachedVolOver && cachedVol.Count == 0 && preview.Notice == "not-a-block" && preview.Anchor.Equals(cell)) ||
                             (!cachedVolOver && cachedVol.Count > 0 && preview.Notice.Length == 0 && preview.FaceTargets.Count == cachedVol.Count &&
                              hoverVolumeCellSet != null && hoverVolumeCellSet.Contains(preview.Anchor)));
                        if (sameRenderedVolume) {
                            preview.Finish = armedFinish;
                            StationEditSession.Paint = preview;
                            return;
                        }
                        preview = new StationPaintPreview {
                            Anchor = cell, Face = face, Mode = mode, Finish = armedFinish,
                        };
                        if (cachedVolOver) {
                            preview.Notice = "over-limit";
                            preview.Cells.Add(cell);
                        } else if (cachedVol.Count > 0) {
                            preview.FaceTargets.AddRange(cachedVol);
                        } else {
                            preview.Notice = "not-a-block";
                            preview.Cells.Add(cell);
                        }
                        StationEditSession.Paint = preview;
                        return;
                    }
                    // Start with only the single aimed cell/face and search the volume asynchronously.
                    preview = new StationPaintPreview {
                        Anchor = cell, Face = face, Mode = mode, Finish = armedFinish,
                    };
                    preview.FaceTargets.Add(new StationFaceTarget(cell, face));
                    StationEditSession.Paint = preview;
                    StartProgressiveJob(game.Snapshot, rev, cell, face, "volume");
                    return;
                }
                if (mode == "surface") {
                    if (activeJob != null && activeJob.Mode == "surface" &&
                        ReferenceEquals(activeJob.Snapshot, game.Snapshot) && activeJob.Revision == rev &&
                        activeJob.Face == face &&
                        (hoverGf.HasValue
                            ? ((activeJob.AnchorGroundFace.HasValue && activeJob.AnchorGroundFace.Value == hoverGf.Value) ||
                               activeJob.LoadedGroundFaces.Contains(hoverGf.Value))
                            : ((!activeJob.AnchorGroundFace.HasValue && activeJob.Anchor.Equals(cell)) ||
                               activeJob.LoadedCells.Contains(cell)))) {
                        preview.Finish = armedFinish;
                        StationEditSession.Paint = preview;
                        return;
                    }
                    if (TryGetCachedSurfaceRegion(game.Snapshot, rev, cell, face, out var cachedSurf, out var cachedGfs, out var cachedSurfOver, hoverGf)) {
                        CancelProgressiveJob();
                        int expectedTotal = cachedSurf.Count + cachedGfs.Count;
                        bool sameRenderedSurface = preview != null && preview.Mode == "surface" && preview.Face == face &&
                            preview.Notice == (cachedSurfOver ? "over-limit" : "") &&
                            (preview.Cells.Count + preview.GroundFaces.Count) == expectedTotal &&
                            (hoverGf.HasValue
                                ? (preview.GroundFaces.Count > 0 && hoverSurfaceGroundFaceSet != null && hoverSurfaceGroundFaceSet.Contains(hoverGf.Value))
                                : (preview.Anchor.Equals(cell) || (hoverSurfaceCellSet != null && hoverSurfaceCellSet.Contains(preview.Anchor))));
                        if (sameRenderedSurface) {
                            preview.Finish = armedFinish;
                            StationEditSession.Paint = preview;
                            return;
                        }
                        preview = new StationPaintPreview {
                            Anchor = cell, Face = face, Mode = mode, Finish = armedFinish,
                        };
                        if (cachedSurfOver) {
                            preview.Notice = "over-limit";
                            if (cachedSurf.Count > 0) preview.Cells.AddRange(cachedSurf);
                            if (cachedGfs.Count > 0) preview.GroundFaces.AddRange(cachedGfs);
                            if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) {
                                if (hoverGf.HasValue) preview.GroundFaces.Add(hoverGf.Value);
                                else preview.Cells.Add(cell);
                            }
                        } else if (expectedTotal > 0) {
                            preview.Cells.AddRange(cachedSurf);
                            preview.GroundFaces.AddRange(cachedGfs);
                        } else if (hoverGf.HasValue) {
                            if (StationFinishEdits.GroundFacePresent(game.Snapshot, hoverGf.Value)) preview.GroundFaces.Add(hoverGf.Value);
                        } else {
                            var cells = StationFinishEdits.FaceTargets(game.Snapshot, new[] { cell }, face);
                            preview.Cells.AddRange(cells);
                        }
                        StationEditSession.Paint = preview;
                        return;
                    }
                    // Start with only the single aimed cell/ground-face tile and flood asynchronously in batches.
                    preview = new StationPaintPreview {
                        Anchor = cell, Face = face, Mode = mode, Finish = armedFinish,
                    };
                    if (hoverGf.HasValue) {
                        if (StationFinishEdits.GroundFacePresent(game.Snapshot, hoverGf.Value)) {
                            preview.GroundFaces.Add(hoverGf.Value);
                            ResolveHitXY(hit, cell, out var hx, out var hy);
                            StartProgressiveJob(game.Snapshot, rev, cell, face, "surface", hx, hy, hoverGf);
                        } else {
                            CancelProgressiveJob();
                        }
                    } else if (StationFinishEdits.FacePresent(game.Snapshot, cell, face)) {
                        preview.Cells.Add(cell);
                        ResolveHitXY(hit, cell, out var hx, out var hy);
                        StartProgressiveJob(game.Snapshot, rev, cell, face, "surface", hx, hy);
                    } else {
                        CancelProgressiveJob();
                    }
                    StationEditSession.Paint = preview;
                    return;
                }
                CancelProgressiveJob();
                preview = new StationPaintPreview {
                    Anchor = cell, Face = face, Mode = mode, Finish = armedFinish,
                };
                if (hoverGf.HasValue) {
                    if (StationFinishEdits.GroundFacePresent(game.Snapshot, hoverGf.Value)) {
                        preview.GroundFaces.Add(hoverGf.Value);
                    }
                } else {
                    var singleCells = StationFinishEdits.FaceTargets(game.Snapshot, new[] { cell }, face);
                    preview.Cells.AddRange(singleCells.Count > 0 ? singleCells : new List<StationCellKey>());
                }
                StationEditSession.Paint = preview;
                return;
            }
            gesture.Shift = (pointer.Modifiers & StationPointerModifiers.Shift) != 0;
            gesture.Dragging = IsDeliberate(gesture, pointer);
            if (gesture.Mode == "volume" && !gesture.Dragging) {
                preview = new StationPaintPreview {
                    Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish,
                };
                if (gesture.HasGroundFace) {
                    preview.Notice = "not-a-block";
                    preview.GroundFaces.Add(gesture.GroundFaceKey);
                } else if (gesture.VolumeOverLimit) {
                    preview.Notice = "over-limit";
                    preview.Cells.Add(gesture.Anchor);
                } else if (gesture.VolumeFaces != null && gesture.VolumeFaces.Count > 0) {
                    preview.FaceTargets.AddRange(gesture.VolumeFaces);
                } else {
                    preview.Notice = "not-a-block";
                    preview.Cells.Add(gesture.Anchor);
                }
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture.Mode == "surface" && !gesture.Dragging && gesture.RegionOverLimit) {
                preview = new StationPaintPreview {
                    Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish, Notice = "over-limit",
                };
                if (gesture.Region != null && gesture.Region.Count > 0) preview.Cells.AddRange(gesture.Region);
                if (gesture.GroundFaceRegion != null && gesture.GroundFaceRegion.Count > 0) preview.GroundFaces.AddRange(gesture.GroundFaceRegion);
                if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) {
                    if (gesture.HasGroundFace) preview.GroundFaces.Add(gesture.GroundFaceKey);
                    else preview.Cells.Add(gesture.Anchor);
                }
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture.HasGroundFace) {
                if (gesture.Mode == "surface" && !gesture.Dragging) {
                    preview = new StationPaintPreview {
                        Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish,
                    };
                    if (gesture.Region != null && gesture.Region.Count > 0) preview.Cells.AddRange(gesture.Region);
                    if (gesture.GroundFaceRegion != null && gesture.GroundFaceRegion.Count > 0) preview.GroundFaces.AddRange(gesture.GroundFaceRegion);
                    if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) preview.Notice = "no-face";
                    StationEditSession.Paint = preview;
                    return;
                }
                if (gesture.Dragging) {
                    ResolveGroundFaceDragWorld(gesture, hit, ray, out double wx, out double wy);
                    var gfTargets = StationFinishEdits.GroundFaceRectTargets(game.Snapshot, gesture.GroundFaceKey,
                        wx, wy, out int gfLen, out int gfWid, out bool gfOver);
                    preview = new StationPaintPreview {
                        Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish,
                        Length = gfLen, Width = gfWid,
                    };
                    if (gfOver) {
                        preview.Notice = "over-limit";
                        preview.GroundFaces.Add(gesture.GroundFaceKey);
                    } else {
                        if (gfTargets.Count == 0) preview.Notice = "no-face";
                        preview.GroundFaces.AddRange(gfTargets);
                    }
                    StationEditSession.Paint = preview;
                    return;
                }
                preview = new StationPaintPreview {
                    Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish,
                    Length = 1, Width = 1,
                };
                if (StationFinishEdits.GroundFacePresent(game.Snapshot, gesture.GroundFaceKey)) {
                    preview.GroundFaces.Add(gesture.GroundFaceKey);
                } else {
                    preview.Notice = "no-face";
                }
                StationEditSession.Paint = preview;
                return;
            }
            if (gesture.Dragging && hit != null && hit.HasCell) {
                var endKey = new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z);
                var frame = StationEditFrame.Create(game.Snapshot.PlanIndex, game.Snapshot.Cells, gesture.Anchor, endKey);
                if (StationFinishEdits.PlaneCellCount(frame.A, frame.B, gesture.Face) > StationFinishEdits.MaxPaintCells) {
                    PlaneMeasure(frame.A, frame.B, gesture.Face, out int overLen, out int overWid);
                    preview = new StationPaintPreview {
                        Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish, Notice = "over-limit",
                        Length = overLen, Width = overWid,
                    };
                    preview.Cells.Add(gesture.Anchor);
                    StationEditSession.Paint = preview;
                    return;
                }
            }
            var region = RegionFor(game, gesture, hit);
            var targets = StationFinishEdits.FaceTargets(game.Snapshot, region, gesture.Face);
            int length = 0, width = 0;
            if (gesture.Mode != "surface") {
                if (gesture.Dragging && hit != null && hit.HasCell) {
                    var frame = StationEditFrame.Create(game.Snapshot.PlanIndex, game.Snapshot.Cells, gesture.Anchor,
                        new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z));
                    PlaneMeasure(frame.A, frame.B, gesture.Face, out length, out width);
                } else if (gesture.Dragging || gesture.Mode == "single" || gesture.Mode == "erase") {
                    length = 1;
                    width = 1;
                }
            }
            preview = new StationPaintPreview {
                Anchor = gesture.Anchor, Face = gesture.Face, Mode = gesture.Mode, Finish = gesture.Finish,
                Length = length, Width = width,
            };
            preview.Cells.AddRange(targets);
            if (gesture.Mode == "surface" && !gesture.Dragging && gesture.GroundFaceRegion != null && gesture.GroundFaceRegion.Count > 0) {
                preview.GroundFaces.AddRange(gesture.GroundFaceRegion);
            }
            if (preview.Cells.Count == 0 && preview.GroundFaces.Count == 0) preview.Notice = "no-face";
            StationEditSession.Paint = preview;
        }

        /// <summary>The cells a gesture covers now: the single face, or the plane rectangle it dragged.</summary>
        static List<StationCellKey> RegionFor(StationPaintGame game, StationPaintGesture current, StationSceneHit hit) {
            if (current.Mode == "surface" && current.Region != null) return current.Region;
            if (!current.Dragging || hit == null || !hit.HasCell) return new List<StationCellKey> { current.Anchor };
            var end = new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z);
            var frame = StationEditFrame.Create(game.Snapshot.PlanIndex, game.Snapshot.Cells, current.Anchor, end);
            return frame.World(StationFinishEdits.PlaneCells(frame.A, frame.B, current.Face));
        }

        /// <summary>
        /// Commit the gesture: one `face.paint` through the same handler the material commands
        /// use, so the validation, the write set, the revision and the undo frame are shared.
        /// </summary>
        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            out string code, out string reason, Ray ray = default) {
            CancelProgressiveJob();
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            if (current == null) { reason = "no-gesture"; return false; }
            if (current.Revision != host.CurrentRevision) {
                StationEditSession.Paint = null;
                preview = new StationPaintPreview();
                reason = "stale-revision";
                return false;
            }
            if (current.TunnelId.Length > 0) {
                Cancel();
                var tunnel = host.Index.GetModule(current.TunnelId);
                if (tunnel == null) { reason = "no-face"; return false; }
                bool roundTunnel = StationTunnelRules.IsRound(tunnel.Config);
                string finish = current.Mode == "erase" ? "" : current.Finish;
                var draft = StationModulePlacement.DraftOf(tunnel);
                if (current.Mode == "volume") {
                    if (roundTunnel) {
                        if (tunnel.Config.Text("tunnelFinish") == finish && !tunnel.Config.Has("surfaceFinishes")) return false;
                        draft.Config.Remove("surfaceFinishes");
                        draft.JsonKeys.Remove("surfaceFinishes");
                        if (finish.Length == 0) draft.Config.Remove("tunnelFinish");
                        else draft.Set("tunnelFinish", finish);
                    } else {
                        var all = ReadSurfaceFinishes(tunnel.Config);
                        if (finish.Length == 0) {
                            if (all.Count == 0) return false;
                            draft.Config.Remove("surfaceFinishes");
                            draft.JsonKeys.Remove("surfaceFinishes");
                        } else {
                            bool same = all.Count == AllTrackFaces.Length;
                            if (same) {
                                foreach (var f in AllTrackFaces) {
                                    if (!string.Equals((string)all[f], finish, StringComparison.Ordinal)) { same = false; break; }
                                }
                            }
                            if (same) return false;
                            var nextAll = new JObject();
                            foreach (var f in AllTrackFaces) nextAll[f] = finish;
                            draft.SetJson("surfaceFinishes", nextAll.ToString(Newtonsoft.Json.Formatting.None));
                        }
                    }
                } else {
                    string faceKey = StationFaces.Name(current.Face);
                    var surfaceFinishes = ReadSurfaceFinishes(tunnel.Config);
                    string baseFinish = roundTunnel ? tunnel.Config.Text("tunnelFinish") : "";
                    string currentFace = surfaceFinishes.TryGetValue(faceKey, out var tok) ? (string)tok ?? "" : baseFinish;
                    if (string.Equals(currentFace, finish, StringComparison.Ordinal)) return false;
                    if (finish.Length == 0) {
                        if (roundTunnel && baseFinish.Length > 0) {
                            foreach (var f in AllTrackFaces) {
                                if (!string.Equals(f, faceKey, StringComparison.Ordinal) && !surfaceFinishes.ContainsKey(f)) {
                                    surfaceFinishes[f] = baseFinish;
                                }
                            }
                            draft.Config.Remove("tunnelFinish");
                        }
                        surfaceFinishes.Remove(faceKey);
                    } else if (roundTunnel && string.Equals(baseFinish, finish, StringComparison.Ordinal)) {
                        surfaceFinishes.Remove(faceKey);
                    } else {
                        surfaceFinishes[faceKey] = finish;
                    }
                    if (surfaceFinishes.Count > 0) {
                        draft.SetJson("surfaceFinishes", surfaceFinishes.ToString(Newtonsoft.Json.Formatting.None));
                    } else {
                        draft.Config.Remove("surfaceFinishes");
                        draft.JsonKeys.Remove("surfaceFinishes");
                    }
                }
                var patch = new StationCellPatch();
                patch.ReplaceModule(draft);
                return StationEditSession.TryApplyCells(host, patch, roundTunnel ? "paint tunnel" : "paint track", null, out _, out code);
            }
            if (current.PillarId.Length > 0) {
                Cancel();
                var pillar = host.Index?.GetModule(current.PillarId);
                if (pillar == null || !string.Equals(pillar.Type, "pillar", StringComparison.Ordinal)) {
                    reason = "no-face";
                    return false;
                }
                string finish = current.Mode == "erase" ? "" : current.Finish;
                if (string.Equals(pillar.Config.Text("finish"), finish, StringComparison.Ordinal)) return false;
                var draft = StationModulePlacement.DraftOf(pillar);
                if (finish.Length == 0) draft.Config.Remove("finish");
                else draft.Set("finish", finish);
                var patch = new StationCellPatch();
                patch.ReplaceModule(draft);
                return StationEditSession.TryApplyCells(host, patch, "paint pillar", null, out _, out code);
            }
            if (current.RoofId.Length > 0) {
                Cancel();
                var anchorRoof = host?.Index?.GetModule(current.RoofId);
                if (anchorRoof == null) { reason = "no-face"; return false; }
                current.Dragging = IsDeliberate(current, pointer);
                List<string> ids;
                if (!current.Dragging && current.Mode == "surface") {
                    ids = FloodRoofs(host.Index, anchorRoof);
                } else if (current.Dragging) {
                    ids = RoofsInRect(host.Index, anchorRoof, current.Anchor, ResolveRoofTarget(current, hit, ray));
                } else {
                    ids = new List<string> { current.RoofId };
                }
                string targetFinish = current.Mode == "erase" ? "" : current.Finish;
                bool targetBottom = current.RoofFace == StationFace.Bottom;
                bool targetBoth = current.Mode == "volume" && !current.Dragging;
                var patch = new StationCellPatch();
                int changed = 0;
                for (int i = 0; i < ids.Count; i++) {
                    var roof = host.Index.GetModule(ids[i]);
                    if (roof == null || !string.Equals(roof.Type, "roof", StringComparison.Ordinal)) continue;
                    bool isFlat = !StationRoofRules.IsVariant(roof.Config.Text("variant"));
                    if (isFlat && targetBoth) {
                        if (string.Equals(roof.Config.Text("finish"), targetFinish, StringComparison.Ordinal) &&
                            !roof.Config.Has("bottomFinish")) continue;
                        var draft = StationModulePlacement.DraftOf(roof);
                        if (targetFinish.Length == 0) draft.Config.Remove("finish");
                        else draft.Set("finish", targetFinish);
                        draft.Config.Remove("bottomFinish");
                        patch.ReplaceModule(draft);
                        changed++;
                    } else if (isFlat && targetBottom) {
                        if (string.Equals(roof.Config.Text("bottomFinish"), targetFinish, StringComparison.Ordinal)) continue;
                        var draft = StationModulePlacement.DraftOf(roof);
                        if (targetFinish.Length == 0) draft.Config.Remove("bottomFinish");
                        else draft.Set("bottomFinish", targetFinish);
                        patch.ReplaceModule(draft);
                        changed++;
                    } else {
                        if (string.Equals(roof.Config.Text("finish"), targetFinish, StringComparison.Ordinal)) continue;
                        var draft = StationModulePlacement.DraftOf(roof);
                        if (targetFinish.Length == 0) draft.Config.Remove("finish");
                        else draft.Set("finish", targetFinish);
                        patch.ReplaceModule(draft);
                        changed++;
                    }
                }
                if (changed == 0) return false;
                return StationEditSession.TryApplyCells(host, patch, "paint roof", null, out _, out code);
            }
            var game = StationPaintGame.Current();
            if (game == null) { reason = "no-session"; return false; }
            current.Dragging = IsDeliberate(current, pointer);
            if (current.Mode == "volume" && !current.Dragging) {
                if (current.VolumeOverLimit || current.VolumeFaces == null || current.VolumeFaces.Count == 0) {
                    code = current.VolumeOverLimit ? "over-limit" : "not-a-block";
                    reason = code;
                    preview = new StationPaintPreview();
                    StationEditSession.Paint = null;
                    return false;
                }
                var volRequest = new StationPaintRequest {
                    X = current.Anchor.X, Y = current.Anchor.Y, Z = current.Anchor.Z,
                    Face = current.Face,
                    Finish = current.Finish,
                    Mode = StationPaintMode.Volume,
                    ExpectedRevision = host.CurrentRevision,
                };
                var volResult = StationFinishEdits.Paint(game.Snapshot, volRequest);
                if (!volResult.Accepted) {
                    code = string.IsNullOrEmpty(volResult.Code) ? "rejected" : volResult.Code;
                    reason = code;
                    preview = new StationPaintPreview();
                    StationEditSession.Paint = null;
                    return false;
                }
                var volPayload = JObject.Parse(volResult.ToPayloadJson());
                if (!StationPaintCommit.TryCommit(volPayload, out code)) {
                    reason = code;
                    return false;
                }
                StationEditSession.Paint = null;
                preview = new StationPaintPreview();
                return true;
            }
            if (current.Mode == "surface" && !current.Dragging && current.RegionOverLimit) {
                code = "over-limit";
                reason = "over-limit";
                preview = new StationPaintPreview();
                StationEditSession.Paint = null;
                return false;
            }
            if (current.HasGroundFace) {
                var gfRequest = new StationPaintRequest {
                    X = current.Anchor.X, Y = current.Anchor.Y, Z = current.Anchor.Z,
                    Face = current.Face,
                    Finish = current.Finish,
                    Mode = current.Mode == "erase" ? StationPaintMode.Erase
                        : (current.Mode == "surface" && !current.Dragging) ? StationPaintMode.Surface
                        : StationPaintMode.Single,
                    HasGroundFace = true,
                    GroundFaceKey = current.GroundFaceKey,
                    ExpectedRevision = host.CurrentRevision,
                };
                if (current.Dragging) {
                    ResolveGroundFaceDragWorld(current, hit, ray, out double wx, out double wy);
                    gfRequest.HasDragWorld = true;
                    gfRequest.DragWorldX = wx;
                    gfRequest.DragWorldY = wy;
                }
                var gfResult = StationFinishEdits.Paint(game.Snapshot, gfRequest);
                if (!gfResult.Accepted) {
                    code = string.IsNullOrEmpty(gfResult.Code) ? "rejected" : gfResult.Code;
                    reason = code;
                    preview = new StationPaintPreview();
                    StationEditSession.Paint = null;
                    return false;
                }
                var gfPayload = JObject.Parse(gfResult.ToPayloadJson());
                if (!StationPaintCommit.TryCommit(gfPayload, out code)) {
                    reason = code;
                    return false;
                }
                StationEditSession.Paint = null;
                preview = new StationPaintPreview();
                return true;
            }
            if (current.Dragging && hit != null && hit.HasCell) {
                var endKey = new StationCellKey(hit.Cell.X, hit.Cell.Y, hit.Cell.Z);
                var frame = StationEditFrame.Create(game.Snapshot.PlanIndex, game.Snapshot.Cells, current.Anchor, endKey);
                if (StationFinishEdits.PlaneCellCount(frame.A, frame.B, current.Face) > StationFinishEdits.MaxPaintCells) {
                    code = "over-limit";
                    reason = "over-limit";
                    preview = new StationPaintPreview();
                    StationEditSession.Paint = null;
                    return false;
                }
            }
            var region = RegionFor(game, current, hit);
            var targets = StationFinishEdits.FaceTargets(game.Snapshot, region, current.Face);
            bool hasGfTargets = current.Mode == "surface" && !current.Dragging &&
                current.GroundFaceRegion != null && current.GroundFaceRegion.Count > 0;
            if (targets.Count == 0 && !hasGfTargets) { reason = "no-face"; StationEditSession.Paint = null; return false; }
            var request = new StationPaintRequest {
                X = current.Anchor.X, Y = current.Anchor.Y, Z = current.Anchor.Z,
                Face = current.Face,
                Finish = current.Finish,
                Mode = current.Mode == "erase" ? StationPaintMode.Erase
                    : current.Mode == "surface" ? StationPaintMode.Surface : StationPaintMode.Single,
                ExpectedRevision = host.CurrentRevision,
            };
            if (current.Dragging && hit != null && hit.HasCell) {
                request.HasDrag = true;
                request.ToX = hit.Cell.X;
                request.ToY = hit.Cell.Y;
                request.ToZ = hit.Cell.Z;
            }
            var result = StationFinishEdits.Paint(game.Snapshot, request);
            if (!result.Accepted) {
                reason = string.IsNullOrEmpty(result.Code) ? "rejected" : result.Code;
                preview = new StationPaintPreview();
                StationEditSession.Paint = null;
                return false;
            }
            var payload = JObject.Parse(result.ToPayloadJson());
            if (!StationPaintCommit.TryCommit(payload, out code)) {
                reason = code;
                return false;
            }
            StationEditSession.Paint = null;
            preview = new StationPaintPreview();
            return true;
        }

        public static void Cancel() {
            CancelProgressiveJob();
            gesture = null;
            preview = new StationPaintPreview();
            StationEditSession.Paint = null;
        }

        public static void Leave() {
            CancelProgressiveJob();
            if (gesture != null) return;
            preview = new StationPaintPreview();
            StationEditSession.Paint = null;
        }

        /// <summary>Publish the aimed region into the session snapshot.</summary>
        public static void Publish() => StationEditSession.Paint = preview.HasPlan ? preview : null;

        static readonly string[] AllTrackFaces = { "n", "s", "e", "w", "top", "bottom" };

        static JObject ReadSurfaceFinishes(ModuleConfig config) {
            var raw = config?.Json("surfaceFinishes");
            if (string.IsNullOrEmpty(raw)) return new JObject();
            try { return JObject.Parse(raw); } catch { return new JObject(); }
        }

        static string EffectiveTrackFaceFinish(ModuleConfig config, StationFace face, bool roundTunnel) {
            var surfaceFinishes = ReadSurfaceFinishes(config);
            string faceKey = StationFaces.Name(face);
            if (surfaceFinishes.TryGetValue(faceKey, out var tok)) {
                var value = (string)tok;
                if (!string.IsNullOrEmpty(value)) return value;
            }
            if (roundTunnel) {
                var legacy = config?.Text("tunnelFinish") ?? "";
                if (legacy.Length > 0) return legacy;
            }
            return StationFinishIds.DefaultMaterial;
        }

        static bool IsTunnelCasing(StationSceneHit hit) => hit != null && hit.HasModule && hit.ModuleWins &&
            hit.Module != null && hit.Module.Type == "track" && StationTunnelRules.IsRound(hit.Module.Config);

        static bool IsTrackSurface(StationSceneHit hit) => hit != null && hit.HasModule && hit.ModuleWins &&
            hit.Module != null && hit.Module.Type == "track" && !hit.Module.Config.Bool("bridge") &&
            !StationTunnelRules.IsRound(hit.Module.Config);

        static bool IsPillar(StationSceneHit hit) => hit != null && hit.HasModule && hit.ModuleWins &&
            hit.Module != null && string.Equals(hit.Module.Type, "pillar", StringComparison.Ordinal);

        static bool IsRoof(StationSceneHit hit) => hit != null && hit.HasModule && hit.ModuleWins &&
            hit.Module != null && string.Equals(hit.Module.Type, "roof", StringComparison.Ordinal);

        static StationPaintPreview TunnelPreview(StationSceneHit hit, string mode, string finish) => new StationPaintPreview {
            TunnelId = hit.Module.Id,
            Anchor = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z),
            Face = DominantFace(hit.ModuleNormal), Mode = mode, Finish = finish,
        };

        static StationPaintPreview PillarPreview(StationSceneHit hit, string mode, string finish) => new StationPaintPreview {
            PillarId = hit.Module.Id,
            Anchor = new StationCellKey(hit.Module.X, hit.Module.Y, hit.Module.Z),
            Face = DominantFace(hit.ModuleNormal), Mode = mode, Finish = finish,
        };

        static StationFace RoofTargetFace(StationModuleRecord roof, StationPoint normal) {
            if (roof != null && !StationRoofRules.IsVariant(roof.Config.Text("variant")) &&
                DominantFace(normal) == StationFace.Bottom) {
                return StationFace.Bottom;
            }
            return StationFace.Top;
        }

        static StationPaintPreview RoofPreview(StationCellKey anchor, StationFace face, string mode, string finish, IEnumerable<string> ids, int length = 0, int width = 0) {
            var p = new StationPaintPreview {
                Anchor = anchor,
                Face = face,
                Mode = mode,
                Finish = finish,
                Length = length,
                Width = width,
            };
            if (ids != null) p.RoofIds.AddRange(ids);
            return p;
        }

        static void PlaneMeasure(StationCellKey a, StationCellKey b, StationFace face, out int length, out int width) {
            switch (face) {
                case StationFace.Top:
                case StationFace.Bottom:
                    length = Math.Abs(b.X - a.X) + 1;
                    width = Math.Abs(b.Y - a.Y) + 1;
                    break;
                case StationFace.E:
                case StationFace.W:
                    length = Math.Abs(b.Y - a.Y) + 1;
                    width = Math.Abs(b.Z - a.Z) + 1;
                    break;
                default:
                    length = Math.Abs(b.X - a.X) + 1;
                    width = Math.Abs(b.Z - a.Z) + 1;
                    break;
            }
        }

        static float RoofPlaneZ(int anchorZ, string variant, string plateSnap) {
            if (!StationRoofRules.IsVariant(variant)) return anchorZ + 1f + StationStructureGeometry.FlatRoofZ(plateSnap);
            return anchorZ + (string.Equals(variant, "canopy", StringComparison.Ordinal) ? 5f : 6f);
        }

        static StationCellKey ResolveRoofTarget(StationPaintGesture current, StationSceneHit hit, Ray ray) {
            bool anchorIsVariant = StationRoofRules.IsVariant(current.RoofVariant);
            if (IsRoof(hit) && hit.Module.Z == current.Anchor.Z &&
                StationRoofRules.IsVariant(hit.Module.Config.Text("variant")) == anchorIsVariant &&
                (anchorIsVariant || string.Equals(hit.Module.Config.Text("plateSnap"), current.RoofPlateSnap, StringComparison.Ordinal))) {
                return new StationCellKey(hit.Module.X, hit.Module.Y, current.Anchor.Z);
            }
            if (StationCellTool.TryRayHorizontalCell(ray,
                    RoofPlaneZ(current.Anchor.Z, current.RoofVariant, current.RoofPlateSnap),
                    current.Anchor.Z, out var projected)) {
                return projected;
            }
            if (hit != null && hit.HasCell) {
                return new StationCellKey(hit.Cell.X, hit.Cell.Y, current.Anchor.Z);
            }
            return current.Anchor;
        }

        static List<string> RoofsInRect(StationIndex index, StationModuleRecord anchor, StationCellKey a, StationCellKey b) {
            var result = new List<string>();
            if (index?.Document == null || anchor == null) return result;
            int minX = Math.Min(a.X, b.X), maxX = Math.Max(a.X, b.X);
            int minY = Math.Min(a.Y, b.Y), maxY = Math.Max(a.Y, b.Y);
            bool anchorIsVariant = StationRoofRules.IsVariant(anchor.Config.Text("variant"));
            string anchorSnap = anchor.Config.Text("plateSnap");
            var modules = index.Document.Modules;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (!string.Equals(m.Type, "roof", StringComparison.Ordinal) || m.Z != anchor.Z) continue;
                if (StationRoofRules.IsVariant(m.Config.Text("variant")) != anchorIsVariant) continue;
                if (!anchorIsVariant && !string.Equals(m.Config.Text("plateSnap"), anchorSnap, StringComparison.Ordinal)) continue;
                var cells = StationFootprints.TrackCells(m);
                for (int c = 0; c < cells.Length; c++) {
                    var cell = cells[c];
                    if (cell.X >= minX && cell.X <= maxX && cell.Y >= minY && cell.Y <= maxY) {
                        result.Add(m.Id);
                        break;
                    }
                }
            }
            return result;
        }

        static List<string> CachedFloodRoofs(StationIndex index, int revision, StationModuleRecord anchor) {
            if (hoverRoofRevision == revision && hoverRoofIds != null &&
                (string.Equals(hoverRoofAnchorId, anchor.Id, StringComparison.Ordinal) ||
                 (hoverRoofIdSet != null && hoverRoofIdSet.Contains(anchor.Id)))) {
                return hoverRoofIds;
            }
            var ids = FloodRoofs(index, anchor);
            hoverRoofRevision = revision;
            hoverRoofAnchorId = anchor.Id;
            hoverRoofIds = ids;
            hoverRoofIdSet = new HashSet<string>(ids, StringComparer.Ordinal);
            return ids;
        }

        static List<string> FloodRoofs(StationIndex index, StationModuleRecord anchor) {
            var visited = new HashSet<string>(StringComparer.Ordinal) { anchor.Id };
            var result = new List<string> { anchor.Id };
            if (index?.Document == null) return result;
            bool anchorIsVariant = StationRoofRules.IsVariant(anchor.Config.Text("variant"));
            string anchorSnap = anchor.Config.Text("plateSnap");
            var byCell = new Dictionary<(int X, int Y), StationModuleRecord>();
            var modules = index.Document.Modules;
            for (int i = 0; i < modules.Count; i++) {
                var m = modules[i];
                if (!string.Equals(m.Type, "roof", StringComparison.Ordinal) || m.Z != anchor.Z) continue;
                if (StationRoofRules.IsVariant(m.Config.Text("variant")) != anchorIsVariant) continue;
                if (!anchorIsVariant && !string.Equals(m.Config.Text("plateSnap"), anchorSnap, StringComparison.Ordinal)) continue;
                var cells = StationFootprints.TrackCells(m);
                for (int c = 0; c < cells.Length; c++) {
                    byCell[((int)Math.Round(cells[c].X), (int)Math.Round(cells[c].Y))] = m;
                }
            }
            var queue = new Queue<StationModuleRecord>();
            queue.Enqueue(anchor);
            int[] dxs = { 1, -1, 0, 0 };
            int[] dys = { 0, 0, 1, -1 };
            while (queue.Count > 0) {
                var m = queue.Dequeue();
                var cells = StationFootprints.TrackCells(m);
                for (int c = 0; c < cells.Length; c++) {
                    int cx = (int)Math.Round(cells[c].X), cy = (int)Math.Round(cells[c].Y);
                    for (int d = 0; d < 4; d++) {
                        if (!byCell.TryGetValue((cx + dxs[d], cy + dys[d]), out var neighbour)) continue;
                        if (!visited.Add(neighbour.Id)) continue;
                        result.Add(neighbour.Id);
                        queue.Enqueue(neighbour);
                    }
                }
            }
            return result;
        }

        /// <summary>
        /// The face the brush would paint: the authored face for a plain block, the dominant axis
        /// of the geometric normal for a slope, and the same answer for a module's own surface
        /// (`PaintTool`'s `dominantFace`).
        /// </summary>
        public static bool TryResolveFace(StationSceneHit hit, out StationCellKey cell, out StationFace face) {
            cell = default;
            face = StationFace.Top;
            if (hit == null) return false;
            if (hit.HasModule && hit.ModuleWins) return false;
            if (hit.HasCell) {
                cell = hit.CellKey;
                if (hit.CellSlope) {
                    face = DominantFace(hit.CellNormal);
                } else {
                    face = hit.CellFace;
                }
                return true;
            }
            return false;
        }

        /// <summary>`dominantFace`: the axis with the largest normal component.</summary>
        public static StationFace DominantFace(StationPoint normal) {
            double ax = Math.Abs(normal.X), ay = Math.Abs(normal.Y), az = Math.Abs(normal.Z);
            if (az >= ax && az >= ay) return normal.Z >= 0 ? StationFace.Top : StationFace.Bottom;
            if (ax >= ay) return normal.X >= 0 ? StationFace.E : StationFace.W;
            return normal.Y >= 0 ? StationFace.N : StationFace.S;
        }

        /// <summary>
        /// The reference's click-versus-drag test: a deliberate press is 160 ms held **and** more
        /// than 4 px of travel, so a quick tap paints one face even if the pointer jitters.
        /// </summary>
        static bool IsDeliberate(StationPaintGesture current, StationPointerEvent pointer) {
            if (pointer.TimeMs < 0 || current.PressTimeMs < 0) return false;
            if (pointer.TimeMs - current.PressTimeMs < StationCellPlanner.LongPressMs) return false;
            float dx = pointer.X - current.PressX, dy = pointer.Y - current.PressY;
            return Mathf.Sqrt(dx * dx + dy * dy) > StationCellPlanner.DragPixels;
        }
    }

    /// <summary>
    /// The live paint snapshot the brush validates against: the committed document's cells plus
    /// the street's holes. It is rebuilt whenever the revision moves, so a commit is never
    /// validated against a document the station no longer has.
    /// </summary>
    public sealed class StationPaintGame {
        static StationPaintGame current;
        static int revision = int.MinValue;
        static string source = "";

        public static StationPaintGame Current() {
            var router = MonoShell.Host();
            if (router?.Index == null) return null;
            if (current != null && revision == router.CurrentRevision &&
                string.Equals(source, router.CurrentSourceId, StringComparison.Ordinal)) return current;
            current = new StationPaintGame(router);
            revision = router.CurrentRevision;
            source = router.CurrentSourceId ?? "";
            return current;
        }

        public static void Forget() {
            current = null;
            revision = int.MinValue;
        }

        public StationPaintSnapshot Snapshot { get; }

        StationPaintGame(StationGameHost host) {
            var cuts = StationRampOpenings.RampSlopeCuts(host.Index.Document.Modules);
            Snapshot = StationPaintSnapshot.FromIndex(host.Index, null, host.CurrentRevision)
                .SetSlopePatches(StationRampOpenings.SlopePatchesFromCuts(cuts))
                .SetStairCutCells(StationRampOpenings.StairCutKeysFromCuts(cuts));
        }

        /// <summary>The host the brush reads; a tiny indirection so tests can drive it directly.</summary>
        static class MonoShell {
            public static StationGameHost Host() => UnityEngine.Object.FindAnyObjectByType<StationGameHost>();
        }
    }
}
