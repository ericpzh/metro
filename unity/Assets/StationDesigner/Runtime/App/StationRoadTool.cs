using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// The road tool's commit seam (plan 27 §6). One placement stroke is resolved by
    /// <see cref="StationRoadEdits"/>, written by <see cref="StationRoadWrites"/> and installed
    /// through <see cref="StationEditSession.TryApplyPatch"/>, so a road is one revision and one
    /// undo entry in the same history as every other edit — the plan's "route `road.commit` into
    /// the unified edit history to avoid separate stacks".
    ///
    /// The graph and the surface facts are rebuilt from the committed document on every call, so a
    /// preview and its release can never validate against two different stations.
    /// </summary>
    public static class StationRoadEditService {
        static StationDocument cachedGraphDoc;
        static RoadGraph cachedGraph;

        /// <summary>Resolve one stroke's ghost, with no document write.</summary>
        public static bool TryPreview(StationGameHost host, RoadEditRequest request,
            out RoadEditPreview preview, out string code) {
            preview = null;
            code = null;
            if (host == null || host.Index == null) { code = "no-session"; return false; }
            var graph = Graph(host.Index.Document);
            preview = StationRoadEdits.Preview(graph, request, new SurfaceFacts(host.Index), host.Index.ModulesOfType("parking-lot"));
            if (!preview.Valid) { code = preview.Code; return false; }
            return true;
        }

        /// <summary>Commit one stroke through the unified transaction.</summary>
        public static bool TryCommit(StationGameHost host, RoadEditRequest request, out string code, out string reason) {
            code = null;
            reason = null;
            if (host == null || !host.IsLoaded || host.Index == null) { code = "no-session"; reason = code; return false; }
            var document = host.Index.Document;
            var graph = Graph(document);
            request.expectedRevision = -1;
            var commit = StationRoadEdits.Commit(graph, request, host.CurrentRevision, document.Modules.Count,
                ModuleIds(document), new SurfaceFacts(host.Index), host.Index.ModulesOfType("parking-lot"));
            if (!commit.Accepted) {
                code = string.IsNullOrEmpty(commit.Code) ? "road-refused" : commit.Code;
                reason = code;
                return false;
            }
            if (!StationEditSession.TryApplyRoads(host, commit.Next, commit.Kind, null, out _, out code)) {
                reason = code;
                return false;
            }
            if (string.Equals(commit.Kind, "road.add", StringComparison.Ordinal) &&
                commit.Record != null &&
                string.Equals(commit.Record.Roadside, "parking", StringComparison.Ordinal)) {
                SpawnRoadsideParkedVehicles(host, commit.Record);
            }
            return true;
        }

        static void SpawnRoadsideParkedVehicles(StationGameHost host, StationRoadRecord road) {
            if (host?.Index == null || road == null) return;
            var nextGraph = Graph(host.Index.Document);
            var net = StationRoadLayout.Network(nextGraph);
            var plan = StationRoadDetails.Plan(road, Records(host.Index.Document), net, null, false, host.Index.Document.Modules);
            if (plan.RoadsideParkingBays.Count == 0) return;
            int seed = (Environment.TickCount ^ (road.X * 73856093) ^ (road.Y * 19349663)) & 0x7fffffff;
            if (seed == 0) seed = 1;
            var patch = new StationCellPatch();
            int added = 0;
            int nextNum = host.Index.Document.Modules.Count + 1;
            int rz = (int)Math.Round(road.Z, MidpointRounding.AwayFromZero);
            for (int i = 0; i < plan.RoadsideParkingBays.Count; i++) {
                var bay = plan.RoadsideParkingBays[i];
                int bx = (int)Math.Floor(bay.X * 10.0 + 0.5);
                int by = (int)Math.Floor(bay.Y * 10.0 + 0.5);
                uint h = StationParkingLot.Hash(bx, by, rz, seed, 11);
                if (((h >> 8) / 16777216.0) >= 0.55) continue;
                uint vh = StationParkingLot.Hash(bx, by, rz, seed, 12);
                string variant = StationParkingLot.CarPool[vh % (uint)StationParkingLot.CarPool.Length];
                var spawn = StationParkingLot.CreateCentredVehicle(variant, 5, 2, (int)Math.Round(road.Z),
                    bay.X, bay.Y, bay.AngleDeg);
                while (host.Index.GetModule("parked-vehicle-" + nextNum) != null) nextNum++;
                string id = "parked-vehicle-" + nextNum++;
                var draft = new StationEditDraft {
                    Id = id, Type = "parked-vehicle",
                    X = spawn.X, Y = spawn.Y, Z = spawn.Z,
                    Width = spawn.W, Depth = spawn.D, Rotation = spawn.Rot, Axis = spawn.Axis,
                    HasRailOffset = spawn.HasRailOffset, RailOffsetX = spawn.RailOffsetX, RailOffsetY = spawn.RailOffsetY,
                };
                draft.Set("variant", spawn.Variant);
                if (StationModulePlacement.ValidateDraft(host.Index, draft).Ok) {
                    patch.AddModule(draft);
                    added++;
                }
            }
            if (added > 0) {
                StationEditSession.TryApplyCells(host, patch, "roadside parked vehicles", null, out _, out _);
            }
        }

        static IEnumerable<string> ModuleIds(StationDocument document) {
            foreach (var module in document.Modules) yield return module.Id;
        }

        /// <summary>The authored road records, in document order.</summary>
        public static List<StationRoadRecord> Records(StationDocument document) {
            var records = new List<StationRoadRecord>();
            if (document == null) return records;
            foreach (var module in document.Modules) {
                if (module != null && string.Equals(module.Type, "road", StringComparison.Ordinal))
                    records.Add(StationRoadRecord.FromFacts(module.Facts));
            }
            return records;
        }

        public static RoadGraph Graph(StationDocument document) {
            if (document == null) return null;
            if (ReferenceEquals(cachedGraphDoc, document) && cachedGraph != null) return cachedGraph;
            var graph = StationRoadDocument.Read(Records(document), ModuleIds(document));
            cachedGraphDoc = document;
            cachedGraph = graph;
            return graph;
        }

        /// <summary>Placement facts from the committed document: floor, street holes, rotated slabs and rail beds.</summary>
        sealed class SurfaceFacts : IRoadPlanSurfaceContext {
            readonly StationIndex index;
            public SurfaceFacts(StationIndex index) { this.index = index; }

            public bool IsSolid(int x, int y, double z) {
                if (z != Math.Floor(z)) return false;
                var cell = index.GetCell(x, y, (int)z);
                return cell != null && cell.IsSolid;
            }

            public bool IsSolidAt(double wx, double wy, double z) {
                if (z != Math.Floor(z)) return false;
                int iz = (int)z;
                var planIdx = index.PlanIndex;
                if (planIdx != null && planIdx.HasPlans && planIdx.EntryAt(wx, wy, iz, 1e-4) != null) return true;
                int gx = (int)Math.Floor(wx), gy = (int)Math.Floor(wy);
                if (planIdx != null && planIdx.HasPlanAt(gx, gy, iz)) return false;
                var cell = index.GetCell(gx, gy, iz);
                return cell != null && cell.IsSolid;
            }

            public bool IsExitFloor(int x, int y, double z) =>
                z == Math.Floor(z) && StationFootprints.IsExitFloorAt(index, x, y, (int)z);

            public bool IsGroundHole(int x, int y, double z) {
                if (z != Math.Floor(z)) return false;
                var cell = index.GetCell(x, y, (int)z);
                if (cell != null) return !cell.IsSolid;
                return z == 0 && StationFootprints.IsGroundHole(index, x, y);
            }

            public bool IsTrack(int x, int y, double z) {
                if (z != Math.Floor(z)) return false;
                int iz = (int)z;
                var cell = index.GetCell(x, y, iz);
                if (cell != null && cell.IsSolid && cell.FinishOf(StationFinishFace.Top) == "floor.track") return true;
                var tracks = index.ModulesOfType("track");
                for (int i = 0; i < tracks.Count; i++) {
                    if (StationRailRules.Covers(tracks[i], x, y, iz)) return true;
                }
                return false;
            }

            public bool OverlapsModuleEnvelope(StationRoadRecord candidate) {
                // A road deck may run under nothing: any authored module whose clearance crosses the
                // candidate's tight oriented deck refuses it (the source's `equipmentReason`).
                if (candidate == null) return false;
                var deck = StationFootprints.RoadClearance(candidate, 1.01, 1.07);
                foreach (var module in index.Document.Modules) {
                    if (string.Equals(module.Type, "road", StringComparison.Ordinal)) continue;
                    if (string.Equals(module.Type, "parking-lot", StringComparison.Ordinal) &&
                        StationParkingLot.RoadConnectsToParkingLot(candidate, module)) continue;
                    if (!StationFootprints.TryClearance(module, out var box, out _)) continue;
                    if (StationFootprints.OverlapsModuleBody(module, box, deck)) return true;
                }
                return false;
            }
        }
    }

    /// <summary>
    /// The 道路 stroke on the canvas (plan 27 §6). One port of `RoadTool.ts`: press on a
    /// surface, drag a centreline and release to lay it; the node snap moves the start only, the
    /// player's width and direction survive a branch, and the secondary button lifts the segment
    /// under the pointer. The ghost is <see cref="StationRoadRenderer.ShowPreview"/>, the same
    /// preview the `road.preview` command draws.
    /// </summary>
    public static class StationRoadTool {
        static Gesture gesture;
        static bool hasAim;
        static RoadEditPreview preview;

        sealed class Gesture {
            public RoadEditRequest Request;
            public bool Remove;
            public int Revision;
            public Transform FixtureTransform;
        }

        public static bool HasGesture => gesture != null;
        public static bool IsRemoving => gesture != null && gesture.Remove;
        public static RoadEditPreview Preview => preview;
        public static Transform FixtureTransform => gesture?.FixtureTransform;

        public static void Reset() {
            gesture = null;
            hasAim = false;
            preview = null;
        }

        /// <summary>Arm a road stroke from one press.</summary>
        public static bool Begin(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            int button, out string reason) {
            reason = null;
            if (host == null || !host.IsLoaded) { reason = "no-session"; return false; }
            bool remove = button == 2;
            string pickedId = hit != null && hit.HasModule && hit.Module != null &&
                              string.Equals(hit.Module.Type, "road", StringComparison.Ordinal) ? hit.Module.Id : "";
            if (hit == null || (!hit.HasCell && !(remove && !string.IsNullOrEmpty(pickedId)))) { reason = "no-cell"; return false; }
            var point = hit.HasCell ? hit.Cell.Point : hit.ModulePoint;
            var request = new RoadEditRequest {
                mode = remove ? "delete" : "add",
                z = remove && hit.HasModule ? hit.Module.Z : hit.Cell.Z,
                from = new[] { point.X, point.Y },
                to = new[] { point.X, point.Y },
                width = Math.Max(1, StationToolSelection.SettingInt("roadWidth", 6)),
                direction = DirectionSetting(),
                rot = StationToolSelection.SettingInt("rotation", 0),
                buildAxis = StationToolSelection.BuildAxis,
                autoFixtures = StationToolSelection.SettingBool("roadAutoFixtures", true),
                roadside = StationRoadRecord.NormalizeRoadside(StationToolSelection.Setting("roadRoadside")),
                pickedId = pickedId,
                fixtureKey = remove && hit.HasRoadFixture ? hit.RoadFixtureKey : "",
                expectedRevision = -1,
            };
            gesture = new Gesture {
                Request = request,
                Remove = remove,
                Revision = host.CurrentRevision,
                FixtureTransform = remove && hit.HasRoadFixture ? hit.RoadFixtureTransform : null,
            };
            Aim(host, hit, pointer);
            return true;
        }

        static string DirectionSetting() {
            var direction = StationToolSelection.Setting("roadDirection");
            return direction.Length > 0 ? direction : "two-way";
        }

        /// <summary>Hover preview before pressing down (matches Web RoadTool single-node cap + node rings).</summary>
        public static void Hover(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer) {
            if (gesture != null) return;
            if (host == null || !host.IsLoaded || hit == null || !hit.HasCell) {
                preview = null;
                hasAim = false;
                StationRoadRenderer.Current?.ClearPreview();
                StationEditSession.Road = null;
                return;
            }
            var point = hit.Cell.Point;
            var request = new RoadEditRequest {
                mode = "add",
                z = hit.Cell.Z,
                from = new[] { point.X, point.Y },
                to = new[] { point.X, point.Y },
                width = Math.Max(1, StationToolSelection.SettingInt("roadWidth", 6)),
                direction = DirectionSetting(),
                rot = StationToolSelection.SettingInt("rotation", 0),
                buildAxis = StationToolSelection.BuildAxis,
                autoFixtures = StationToolSelection.SettingBool("roadAutoFixtures", true),
                roadside = StationRoadRecord.NormalizeRoadside(StationToolSelection.Setting("roadRoadside")),
                expectedRevision = -1,
            };
            StationRoadEditService.TryPreview(host, request, out var aimed, out _);
            hasAim = aimed != null && aimed.Candidate != null;
            preview = hasAim ? aimed : null;
            if (hasAim) StationRoadRenderer.Current?.ShowPreview(aimed, StationParkingLot.RoadNodes(host.Index?.ModulesOfType("parking-lot"), request.z));
            else StationRoadRenderer.Current?.ClearPreview();
            StationEditSession.Road = preview;
        }

        /// <summary>Re-aim the stroke at the pointer's surface point and redraw its ghost.</summary>
        public static void Aim(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer) {
            if (gesture == null) return;
            if (hit != null && hit.HasCell && !gesture.Remove) {
                gesture.Request.to = new[] { hit.Cell.Point.X, hit.Cell.Point.Y };
                // The stroke's own settings are re-read per aim, so Tab/Shift+Tab and R apply to a
                // stroke already in the air (the reference reads the store each move).
                gesture.Request.width = Math.Max(1, StationToolSelection.SettingInt("roadWidth", 6));
                gesture.Request.direction = DirectionSetting();
                gesture.Request.rot = StationToolSelection.SettingInt("rotation", 0);
                gesture.Request.buildAxis = StationToolSelection.BuildAxis;
                gesture.Request.autoFixtures = StationToolSelection.SettingBool("roadAutoFixtures", true);
                gesture.Request.roadside = StationRoadRecord.NormalizeRoadside(StationToolSelection.Setting("roadRoadside"));
            }
            hasAim = true;
            bool ok = StationRoadEditService.TryPreview(host, gesture.Request, out var aimed, out _);
            if (gesture.Remove) {
                preview = ok ? aimed : null;
                StationRoadRenderer.Current?.ClearPreview();
            } else if (aimed != null && aimed.Candidate != null) {
                // Keep drawing blocked / zero-length road candidates (tinted red when refused,
                // blue when valid) in parity with Web RoadTool.ts.
                preview = aimed;
                StationRoadRenderer.Current?.ShowPreview(aimed, StationParkingLot.RoadNodes(host.Index?.ModulesOfType("parking-lot"), gesture.Request.z));
            } else {
                preview = null;
                StationRoadRenderer.Current?.ClearPreview();
            }
            StationEditSession.Road = preview;
        }

        /// <summary>Commit the stroke (or the segment the secondary button aimed at).</summary>
        public static bool Finish(StationGameHost host, StationSceneHit hit, StationPointerEvent pointer,
            out string code, out string reason) {
            code = null;
            reason = null;
            var current = gesture;
            gesture = null;
            if (current == null) { reason = "no-gesture"; return false; }
            if (current.Revision != host.CurrentRevision) {
                StationRoadRenderer.Current?.ClearPreview();
                StationEditSession.Road = null;
                reason = "stale-revision";
                return false;
            }
            if (hit != null && hit.HasCell) {
                current.Request.to = new[] { hit.Cell.Point.X, hit.Cell.Point.Y };
                if (current.Remove) current.Request.z = hit.Cell.Z;
            }
            if (current.Remove && string.IsNullOrEmpty(current.Request.pickedId) && hit != null && hit.HasModule)
                current.Request.pickedId = hit.Module.Id;
            bool ok = StationRoadEditService.TryCommit(host, current.Request, out code, out reason);
            StationRoadRenderer.Current?.ClearPreview();
            StationEditSession.Road = null;
            preview = null;
            return ok;
        }

        public static void Cancel() {
            gesture = null;
            preview = null;
            hasAim = false;
            StationRoadRenderer.Current?.ClearPreview();
            StationEditSession.Road = null;
        }

        /// <summary>Publish the aimed stroke into the session snapshot.</summary>
        public static void Publish() => StationEditSession.Road = hasAim && preview != null ? preview : null;
    }
}
