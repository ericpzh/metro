using System;
using System.Collections.Generic;
using System.Globalization;

namespace Metro.Build {
    /// <summary>
    /// Bridge payload for the shared road tool. JSON is owned by the command
    /// router; this type mirrors the stable shape so the router can deserialize
    /// and hand it over without touching road math.
    /// <code>
    /// road.preview: { "mode":"add"|"delete", "z":0, "from":[x,y], "to":[x,y],
    ///                 "width":6, "direction":"one-way", "rot":0, "pickedId":"road-1" }
    /// road.commit:  preview fields + { "expectedRevision": 7 }
    /// road.undo:    { "expectedRevision": 7 }
    /// road.cancel:  {}
    /// </code>
    /// </summary>
    [Serializable]
    public sealed class RoadEditRequest {
        public string mode = "add";
        public double z;
        public double[] from;
        public double[] to;
        public int width = 6;
        public string direction = "one-way";
        public int rot;
        public int buildAxis;
        public bool autoFixtures = true;
        public string roadside = "none";
        public string pickedId;
        public string fixtureKey;
        public int expectedRevision = -1;
    }

    /// <summary>What the ghost should draw before the document commits.</summary>
    public sealed class RoadEditPreview {
        public bool Valid;
        /// <summary>True when the candidate's surface/width/headroom check passes (used to tint zero-length hover previews blue vs red).</summary>
        public bool SurfaceValid;
        public bool IsDelete;
        public string Code = "";
        public StationRoadRecord Candidate;
        /// <summary>Authored record the delete would remove (null for add).</summary>
        public string SourceId = "";
        /// <summary>When non-empty, deleting targets this single auto-generated road fixture instead of the road segment.</summary>
        public string FixtureKey = "";
        public RoadNode FromNode;
        public RoadNode ToNode;
        public double Length;
        public int Lanes;
        public double LaneWidth;

        public static RoadEditPreview Invalid(string code) => new RoadEditPreview { Valid = false, Code = code ?? "" };
    }

    /// <summary>A revisioned document transaction. <see cref="Next"/> is the authored
    /// module list to save; derived segments are recomputed by the document layer.</summary>
    public sealed class RoadEditCommit {
        public bool Accepted;
        public string Kind = "road.add";
        public string Code = "";
        public string Message = "";
        public StationRoadRecord Record;
        /// <summary>
        /// Authored source module ID for round trips. For a split stroke a delete can
        /// hit a derived <c>-segment-N</c> rectangle; this keeps the source identity.
        /// </summary>
        public string SourceId = "";
        public List<StationRoadRecord> Previous = new List<StationRoadRecord>();
        public List<StationRoadRecord> Next = new List<StationRoadRecord>();
        public RoadEditPreview Preview;
        public int Revision;

        public static RoadEditCommit Reject(string kind, string code, string message, int revision) =>
            new RoadEditCommit { Accepted = false, Kind = kind, Code = code, Message = message, Revision = revision };
    }

    /// <summary>
    /// Port of the source <c>RoadTool.ts</c> transaction: preview never mutates the
    /// document, commit is revision-checked, delete removes one derived segment
    /// (materializing only the surviving arms of a split stroke), and undo restores
    /// the authored snapshot the caller captured before the edit.
    /// </summary>
    public static class StationRoadEdits {
        public const double NodeSnapRadius = 3;
        public const int MaxDragCells = 10000;

        /// <summary>Source pointer rounding: cells sit at integer centres for roads.</summary>
        public static RoadPosition GridPoint(IReadOnlyList<double> point, RoadPosition fallback) {
            if (point == null || point.Count < 2) return fallback;
            return new RoadPosition(Math.Round(point[0], MidpointRounding.AwayFromZero),
                Math.Round(point[1], MidpointRounding.AwayFromZero));
        }

        public static RoadEditPreview Preview(RoadGraph graph, RoadEditRequest request, IRoadSurfaceContext surfaces = null,
            IReadOnlyList<StationModuleRecord> parkingLots = null) {
            if (graph == null) throw new ArgumentNullException(nameof(graph));
            if (request == null) return RoadEditPreview.Invalid("bad-request");
            bool remove = string.Equals(request.mode, "delete", StringComparison.OrdinalIgnoreCase);
            if (remove) return PreviewDelete(graph, request);
            return PreviewAdd(graph, request, surfaces, parkingLots);
        }

        static RoadPosition SnapToBuildAxisGrid(double x, double y, int axis) {
            int norm = Metro.Sim.StationBlockAxis.AxisDegrees(axis);
            if (norm == 0) {
                return new RoadPosition(Math.Round(x, MidpointRounding.AwayFromZero),
                    Math.Round(y, MidpointRounding.AwayFromZero));
            }
            double rad = norm * Metro.Sim.StationBlockAxis.DegToRad;
            double c = Math.Cos(rad), s = Math.Sin(rad);
            double u = Math.Round(x * c + y * s, MidpointRounding.AwayFromZero);
            double v = Math.Round(-x * s + y * c, MidpointRounding.AwayFromZero);
            return new RoadPosition(
                StationRoadLayout.RoundCoord(u * c - v * s),
                StationRoadLayout.RoundCoord(u * s + v * c));
        }

        static bool TryIntersectRayWithRoadCenterline(RoadPosition origin, double dx, double dy,
            StationRoadRecord road, out RoadPosition hit) {
            hit = default;
            var ends = StationRoadDocument.Endpoints(road);
            var a = ends[0];
            var b = ends[1];
            double sx = b.X - a.X, sy = b.Y - a.Y;
            double det = dx * sy - dy * sx;
            if (Math.Abs(det) < 1e-4) return false;
            double qpx = a.X - origin.X, qpy = a.Y - origin.Y;
            double t = (qpx * sy - qpy * sx) / det;
            double u = (qpx * dy - qpy * dx) / det;
            if (u < -1e-4 || u > 1 + 1e-4 || Math.Abs(t) < 0.5) return false;
            hit = new RoadPosition(
                StationRoadLayout.RoundCoord(origin.X + t * dx),
                StationRoadLayout.RoundCoord(origin.Y + t * dy));
            return true;
        }

        static RoadEditPreview PreviewAdd(RoadGraph graph, RoadEditRequest request, IRoadSurfaceContext surfaces,
            IReadOnlyList<StationModuleRecord> parkingLots) {
            if (request.from == null || request.from.Length < 2) return RoadEditPreview.Invalid("bad-request");
            int axis = Metro.Sim.StationBlockAxis.AxisDegrees(request.buildAxis);
            double z = request.z;
            int totalW = StationRoadLayout.TotalWidth(Math.Max(1, request.width), request.roadside);
            var rawFrom = new RoadPosition(request.from[0], request.from[1]);
            var startQuery = axis != 0 ? rawFrom : GridPoint(request.from, default);
            var startSnap = StationRoadDocument.Snap(graph, startQuery, z, NodeSnapRadius);
            bool startOnRoad = startSnap.Node != null || startSnap.Road != null;
            var start = startOnRoad ? startSnap.Point : SnapToBuildAxisGrid(rawFrom.X, rawFrom.Y, axis);
            double startRoadNodeDist = startSnap.Node != null
                ? Math.Sqrt((request.from[0] - startSnap.Node.X) * (request.from[0] - startSnap.Node.X) + (request.from[1] - startSnap.Node.Y) * (request.from[1] - startSnap.Node.Y))
                : double.PositiveInfinity;
            bool hasStartLotNode = false;
            StationParkingLot.ParkingRoadNode startLotNode = default;
            if (parkingLots != null && parkingLots.Count > 0 &&
                StationParkingLot.TrySnapNode(parkingLots, request.from[0], request.from[1], z, NodeSnapRadius, out var sLot)) {
                double dLot = Math.Sqrt((request.from[0] - sLot.X) * (request.from[0] - sLot.X) + (request.from[1] - sLot.Y) * (request.from[1] - sLot.Y));
                if (dLot < startRoadNodeDist) {
                    hasStartLotNode = true;
                    startLotNode = sLot;
                    start = new RoadPosition(sLot.X, sLot.Y);
                    startOnRoad = false;
                }
            }
            bool isHoverPoint = request.to == null || request.to.Length < 2 ||
                (Math.Abs(request.to[0] - request.from[0]) <= 1e-6 && Math.Abs(request.to[1] - request.from[1]) <= 1e-6);
            string dir = string.IsNullOrEmpty(request.direction) ? "one-way" : request.direction;
            int width = Math.Max(1, request.width);
            int effectiveRot = request.rot;

            StationRoadRecord candidate = null;
            RoadPosition end = default;
            if (isHoverPoint) {
                if (!startOnRoad && parkingLots != null && parkingLots.Count > 0 &&
                    StationParkingLot.TrySnapRoadHoverToParkingLots(parkingLots, z, request.from[0], request.from[1], totalW,
                        out double hx, out double hy, out int hRot, axis)) {
                    start = new RoadPosition(hx, hy);
                    if (hRot >= 0) effectiveRot = hRot;
                }
                end = start;
                candidate = StationRoadDocument.Between(start, start, z, width, dir,
                    StationRoadLayout.Turn(effectiveRot) >= 2, "road-preview",
                    request.autoFixtures, request.roadside, axis, effectiveRot);
            } else {
                var rawTo = new RoadPosition(request.to[0], request.to[1]);
                var targetQuery = axis != 0 ? rawTo : GridPoint(request.to, rawFrom);
                var targetSnap = StationRoadDocument.Snap(graph, targetQuery, z, NodeSnapRadius);
                var target = (targetSnap.HasNode || targetSnap.Road != null)
                    ? targetSnap.Point
                    : SnapToBuildAxisGrid(rawTo.X, rawTo.Y, axis);

                bool startIsNode = false;
                for (int i = 0; i < graph.Nodes.Count; i++) {
                    var n = graph.Nodes[i];
                    if (n.Z == z && Math.Sqrt((n.X - start.X) * (n.X - start.X) + (n.Y - start.Y) * (n.Y - start.Y)) < 0.05) {
                        startIsNode = true;
                        break;
                    }
                }
                double targetDist = Math.Sqrt((targetSnap.Point.X - start.X) * (targetSnap.Point.X - start.X) +
                                              (targetSnap.Point.Y - start.Y) * (targetSnap.Point.Y - start.Y));
                bool directNodeConnect = targetSnap.HasNode && targetDist >= 1.0 && (
                    axis != 0 ||
                    (targetSnap.Road != null && StationRoadLayout.IsAngled(targetSnap.Road)) ||
                    (startIsNode && Math.Sqrt((rawTo.X - targetSnap.Node.X) * (rawTo.X - targetSnap.Node.X) +
                                              (rawTo.Y - targetSnap.Node.Y) * (rawTo.Y - targetSnap.Node.Y)) <= 1.25));

                int rotTurn = StationRoadLayout.Turn(effectiveRot);
                bool snappedParkingEnd = false;
                if (parkingLots != null && parkingLots.Count > 0 &&
                    StationParkingLot.TrySnapNode(parkingLots, request.to[0], request.to[1], z, NodeSnapRadius, out var targetLotNode)) {
                    double tDist = Math.Sqrt((targetLotNode.X - start.X) * (targetLotNode.X - start.X) + (targetLotNode.Y - start.Y) * (targetLotNode.Y - start.Y));
                    double rNodeDist = targetSnap.Node != null
                        ? Math.Sqrt((request.to[0] - targetSnap.Node.X) * (request.to[0] - targetSnap.Node.X) + (request.to[1] - targetSnap.Node.Y) * (request.to[1] - targetSnap.Node.Y))
                        : double.PositiveInfinity;
                    double lNodeDist = Math.Sqrt((request.to[0] - targetLotNode.X) * (request.to[0] - targetLotNode.X) + (request.to[1] - targetLotNode.Y) * (request.to[1] - targetLotNode.Y));
                    if (tDist >= 1.0 && lNodeDist <= rNodeDist) {
                        double ddx = targetLotNode.X - start.X, ddy = targetLotNode.Y - start.Y;
                        end = StationParkingLot.NodeRoadEndpoint(targetLotNode, -ddx / tDist, -ddy / tDist, totalW);
                        if (hasStartLotNode) start = StationParkingLot.NodeRoadEndpoint(startLotNode, ddx / tDist, ddy / tDist, totalW);
                        double fdx = end.X - start.X, fdy = end.Y - start.Y;
                        bool cardinal = Math.Abs(fdx) <= 1e-6 || Math.Abs(fdy) <= 1e-6;
                        bool reverse = cardinal
                            ? ((Math.Abs(fdx) <= 1e-6 ? fdy < 0 : fdx < 0) != (rotTurn >= 2))
                            : (rotTurn >= 2);
                        candidate = StationRoadDocument.Between(start, end, z, width, dir, reverse,
                            "road-preview", request.autoFixtures, request.roadside, axis, effectiveRot);
                        snappedParkingEnd = true;
                    }
                }
                if (snappedParkingEnd) {
                } else if (directNodeConnect || (targetSnap.HasNode && hasStartLotNode && targetDist >= 1.0)) {
                    end = targetSnap.Point;
                    if (hasStartLotNode) {
                        double sd = Math.Sqrt((end.X - start.X) * (end.X - start.X) + (end.Y - start.Y) * (end.Y - start.Y));
                        if (sd > 1e-6) start = StationParkingLot.NodeRoadEndpoint(startLotNode, (end.X - start.X) / sd, (end.Y - start.Y) / sd, totalW);
                    }
                    double dx = end.X - start.X, dy = end.Y - start.Y;
                    bool cardinal = Math.Abs(dx) <= 1e-6 || Math.Abs(dy) <= 1e-6;
                    bool reverse = cardinal
                        ? ((Math.Abs(dx) <= 1e-6 ? dy < 0 : dx < 0) != (rotTurn >= 2))
                        : (rotTurn >= 2);
                    candidate = StationRoadDocument.Between(start, end, z, width, dir, reverse,
                        "road-preview", request.autoFixtures, request.roadside, axis, effectiveRot);
                } else if (axis == 0) {
                    bool vertical = Math.Abs(target.Y - start.Y) >= Math.Abs(target.X - start.X);
                    end = vertical ? new RoadPosition(start.X, target.Y) : new RoadPosition(target.X, start.Y);
                    if (parkingLots != null && parkingLots.Count > 0) {
                        if (hasStartLotNode) {
                            double dirX = vertical ? 0 : (end.X >= start.X ? 1 : -1);
                            double dirY = vertical ? (end.Y >= start.Y ? 1 : -1) : 0;
                            start = StationParkingLot.NodeRoadEndpoint(startLotNode, dirX, dirY, totalW);
                            end = vertical ? new RoadPosition(start.X, end.Y) : new RoadPosition(end.X, start.Y);
                        } else {
                            StationParkingLot.SnapRoadSegmentToParkingLots(parkingLots, z, ref start, ref end, totalW, startOnRoad);
                        }
                    }
                    if (targetSnap.Road != null && !targetSnap.HasNode && StationRoadLayout.IsAngled(targetSnap.Road) &&
                        TryIntersectRayWithRoadCenterline(start, vertical ? 0 : 1, vertical ? 1 : 0, targetSnap.Road, out var txHit)) {
                        double dxH = txHit.X - rawTo.X, dyH = txHit.Y - rawTo.Y;
                        if (Math.Sqrt(dxH * dxH + dyH * dyH) <= NodeSnapRadius) end = txHit;
                    }
                    bool reverse = (vertical ? end.Y < start.Y : end.X < start.X) != (rotTurn >= 2);
                    candidate = StationRoadDocument.Between(start, end, z, width, dir, reverse,
                        "road-preview", request.autoFixtures, request.roadside, 0, effectiveRot);
                } else {
                    double rad = axis * Metro.Sim.StationBlockAxis.DegToRad;
                    double ux = Math.Cos(rad), uy = Math.Sin(rad);
                    double vx = -uy, vy = ux;
                    double dx = target.X - start.X, dy = target.Y - start.Y;
                    double du = dx * ux + dy * uy;
                    double dv = dx * vx + dy * vy;
                    bool useV = Math.Abs(dv) > Math.Abs(du);
                    double dirX = useV ? vx : ux;
                    double dirY = useV ? vy : uy;
                    double rawProj = useV ? dv : du;
                    double outSign = rawProj >= 0 ? 1.0 : -1.0;
                    if (hasStartLotNode) {
                        start = StationParkingLot.NodeRoadEndpoint(startLotNode, dirX * outSign, dirY * outSign, totalW);
                    }
                    double along = Math.Round((target.X - start.X) * dirX + (target.Y - start.Y) * dirY, MidpointRounding.AwayFromZero);
                    end = new RoadPosition(
                        StationRoadLayout.RoundCoord(start.X + dirX * along),
                        StationRoadLayout.RoundCoord(start.Y + dirY * along));
                    if (targetSnap.Road != null && !targetSnap.HasNode &&
                        TryIntersectRayWithRoadCenterline(start, dirX, dirY, targetSnap.Road, out var txHit)) {
                        double dxH = txHit.X - rawTo.X, dyH = txHit.Y - rawTo.Y;
                        if (Math.Sqrt(dxH * dxH + dyH * dyH) <= NodeSnapRadius) end = txHit;
                    }
                    candidate = StationRoadDocument.Between(start, end, z, width, dir, rotTurn >= 2,
                        "road-preview", request.autoFixtures, request.roadside, axis, effectiveRot);
                }
            }

            var layout = StationRoadLayout.Layout(candidate);
            var preview = new RoadEditPreview {
                Candidate = candidate,
                Length = Math.Sqrt((end.X - start.X) * (end.X - start.X) + (end.Y - start.Y) * (end.Y - start.Y)),
                Lanes = layout.Lanes,
                LaneWidth = layout.LaneWidth,
            };
            var refusal = StationRoadLayout.PlacementRefusal(candidate, surfaces);
            preview.SurfaceValid = string.IsNullOrEmpty(refusal);
            if (preview.Length < 1) { preview.Code = "road-nodes-distinct"; return preview; }
            if (layout.Width * layout.Length > MaxDragCells) { preview.Code = "drag-too-large"; return preview; }
            if (!string.IsNullOrEmpty(refusal)) { preview.Code = refusal; return preview; }
            preview.Valid = true;
            preview.FromNode = graph.Node(StationRoadDocument.NodeId(candidate.From, z));
            preview.ToNode = graph.Node(StationRoadDocument.NodeId(candidate.To, z));
            return preview;
        }

        static RoadEditPreview PreviewDelete(RoadGraph graph, RoadEditRequest request) {
            if (!string.IsNullOrEmpty(request.fixtureKey)) {
                var source = ResolveSourceRoad(graph, request.pickedId);
                if (source == null) return RoadEditPreview.Invalid("no-road-to-remove");
                var flayout = StationRoadLayout.Layout(source);
                return new RoadEditPreview {
                    Valid = true, IsDelete = true, Candidate = source, SourceId = source.Id, FixtureKey = request.fixtureKey,
                    Length = flayout.Length, Lanes = flayout.Lanes, LaneWidth = flayout.LaneWidth,
                };
            }
            if (request.from == null || request.from.Length < 2) return RoadEditPreview.Invalid("bad-request");
            StationRoadRecord picked = null;
            if (!string.IsNullOrEmpty(request.pickedId)) picked = graph.Segment(request.pickedId)?.Road;
            double z = picked?.Z ?? request.z;
            var p = new RoadPosition(request.from[0], request.from[1]);
            var segment = StationRoadDocument.SegmentAt(graph, p, z, request.pickedId);
            if (segment == null) return RoadEditPreview.Invalid("no-road-to-remove");
            var layout = StationRoadLayout.Layout(segment.Road);
            return new RoadEditPreview {
                Valid = true, IsDelete = true, Candidate = segment.Road, SourceId = segment.SourceId,
                Length = layout.Length, Lanes = layout.Lanes, LaneWidth = layout.LaneWidth,
            };
        }

        static bool RevisionOk(int expected, int actual, out RoadEditCommit reject, string kind) {
            reject = null;
            if (expected < 0) return true;
            if (expected == actual) return true;
            reject = RoadEditCommit.Reject(kind, "revision-mismatch", $"expected revision {expected}, document is {actual}", actual);
            return false;
        }

        public static RoadEditCommit Commit(RoadGraph graph, RoadEditRequest request, int actualRevision,
            int stationModuleCount, IEnumerable<string> allModuleIds = null, IRoadSurfaceContext surfaces = null,
            IReadOnlyList<StationModuleRecord> parkingLots = null) {
            if (graph == null) throw new ArgumentNullException(nameof(graph));
            if (request == null) return RoadEditCommit.Reject("road.add", "bad-request", "missing payload", actualRevision);
            bool remove = string.Equals(request.mode, "delete", StringComparison.OrdinalIgnoreCase);
            string kind = remove ? "road.delete" : "road.add";
            if (!RevisionOk(request.expectedRevision, actualRevision, out var reject, kind)) return reject;
            var preview = Preview(graph, request, surfaces, parkingLots);
            if (!preview.Valid) return RoadEditCommit.Reject(kind, preview.Code, preview.Code, actualRevision);
            var previous = new List<StationRoadRecord>(graph.Authored);
            var next = new List<StationRoadRecord>(graph.Authored);
            StationRoadRecord record;
            string sourceId;
            if (remove) {
                if (!string.IsNullOrEmpty(request.fixtureKey)) {
                    var source = ResolveSourceRoad(graph, request.pickedId);
                    if (source == null) return RoadEditCommit.Reject(kind, "no-road-to-remove", "no road here", actualRevision);
                    int fixtureSourceIndex = next.FindIndex(m => m.Id == source.Id);
                    if (fixtureSourceIndex < 0) return RoadEditCommit.Reject(kind, "no-source-road", source.Id, actualRevision);
                    var updated = next[fixtureSourceIndex].Clone();
                    var set = new SortedSet<string>(StringComparer.Ordinal);
                    if (updated.RemovedFixtures != null) {
                        for (int i = 0; i < updated.RemovedFixtures.Length; i++) set.Add(updated.RemovedFixtures[i]);
                    }
                    if (!set.Add(request.fixtureKey)) {
                        return RoadEditCommit.Reject(kind, "nothing-to-do", "fixture already removed", actualRevision);
                    }
                    updated.RemovedFixtures = new string[set.Count];
                    set.CopyTo(updated.RemovedFixtures);
                    next[fixtureSourceIndex] = updated;
                    record = updated;
                    sourceId = updated.Id;
                    kind = "road.delete-fixture";
                    return new RoadEditCommit {
                        Accepted = true, Kind = kind, Record = record, SourceId = sourceId,
                        Previous = previous, Next = next, Preview = preview, Revision = actualRevision,
                    };
                }
                var segment = StationRoadDocument.SegmentAt(graph,
                    new RoadPosition(request.from[0], request.from[1]), request.z, request.pickedId);
                if (segment == null) return RoadEditCommit.Reject(kind, "no-road-to-remove", "no road here", actualRevision);
                record = segment.Road;
                sourceId = segment.SourceId;
                int sourceIndex = next.FindIndex(m => m.Id == segment.SourceId);
                if (sourceIndex < 0) return RoadEditCommit.Reject(kind, "no-source-road", segment.SourceId, actualRevision);
                var siblings = new List<StationRoadRecord>();
                foreach (var candidate in graph.Segments) {
                    if (candidate.Road.Id == segment.Road.Id) continue;
                    if (candidate.SourceId == segment.SourceId || candidate.Road.Id == segment.SourceId)
                        siblings.Add(candidate.Road);
                }
                next.RemoveAt(sourceIndex);
                // Materialize the surviving arms of a split stroke only; a whole
                // authored record is deleted as the single document fact it is.
                if (siblings.Count > 0) next.InsertRange(sourceIndex, siblings);
            } else {
                record = preview.Candidate.Clone();
                record.Id = StationRoadDocument.NextId(stationModuleCount, allModuleIds ?? ModuleIds(graph), "road");
                sourceId = record.Id;
                next.Add(record);
            }
            return new RoadEditCommit {
                Accepted = true, Kind = kind, Record = record, SourceId = sourceId,
                Previous = previous, Next = next, Preview = preview, Revision = actualRevision,
            };
        }

        /// <summary>Undo: restore the authored snapshot captured before the last commit.</summary>
        public static RoadEditCommit Undo(IReadOnlyList<StationRoadRecord> snapshot, int expectedRevision,
            int actualRevision) {
            string kind = "road.undo";
            if (!RevisionOk(expectedRevision, actualRevision, out var reject, kind)) return reject;
            var previous = new List<StationRoadRecord>(snapshot ?? Array.Empty<StationRoadRecord>());
            return new RoadEditCommit {
                Accepted = true, Kind = kind, Previous = previous, Next = new List<StationRoadRecord>(previous),
                Revision = actualRevision,
            };
        }

        static StationRoadRecord ResolveSourceRoad(RoadGraph graph, string roadId) {
            if (graph == null || string.IsNullOrEmpty(roadId)) return null;
            for (int i = 0; i < graph.Authored.Count; i++) {
                if (string.Equals(graph.Authored[i].Id, roadId, StringComparison.Ordinal)) return graph.Authored[i];
            }
            var seg = graph.Segment(roadId);
            if (seg == null) return null;
            for (int i = 0; i < graph.Authored.Count; i++) {
                if (string.Equals(graph.Authored[i].Id, seg.SourceId, StringComparison.Ordinal)) return graph.Authored[i];
            }
            return null;
        }

        static IEnumerable<string> ModuleIds(RoadGraph graph) {
            foreach (var module in graph.Authored) yield return module.Id;
        }

        /// <summary>Ack payload attached to the router's commit response.</summary>
        public static Dictionary<string, object> AckPayload(RoadEditCommit commit) {
            var payload = new Dictionary<string, object>(StringComparer.Ordinal) {
                ["kind"] = commit.Kind,
                ["accepted"] = commit.Accepted,
                ["code"] = commit.Code,
                ["revision"] = commit.Revision,
            };
            if (commit.Record != null) payload["record"] = string.IsNullOrEmpty(commit.SourceId) ? commit.Record.Id : commit.SourceId;
            if (commit.Preview != null) {
                payload["valid"] = commit.Preview.Valid;
                payload["previewCode"] = commit.Preview.Code;
                if (commit.Preview.Candidate != null) payload["candidate"] = commit.Preview.Candidate.Id;
            }
            var ids = new List<string>();
            foreach (var module in commit.Next) ids.Add(module.Id);
            payload["moduleIds"] = ids.ToArray();
            return payload;
        }

        /// <summary>
        /// Number of cells a preview spans (source <c>roadLayout(road).width*length</c>),
        /// exposed so the UI can show the same measure hint.
        /// </summary>
        public static double CellCount(StationRoadRecord road) {
            var layout = StationRoadLayout.Layout(road);
            return layout.Width * layout.Length;
        }

        public static string Describe(StationRoadRecord road) {
            if (road == null) return "";
            var layout = StationRoadLayout.Layout(road);
            return string.Format(CultureInfo.InvariantCulture, "{0}×{1} {2} lane{3}",
                layout.Width, layout.Length, layout.Lanes, layout.Lanes == 1 ? "" : "s");
        }
    }
}
