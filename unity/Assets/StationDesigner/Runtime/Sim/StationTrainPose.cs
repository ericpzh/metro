using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>One stock class's running dimensions (`sim/stock.ts`).</summary>
    public struct StationStockFacts {
        public string Cls;
        public double Width, Length, Height;
    }

    /// <summary>
    /// One consist's berth and pose frame in document axes: the origin the cars hang from,
    /// the unit facing along the run, the service's direction sign and the connected rail
    /// each way. This is the frame `World.trainAt` answers in and the frame a cabin slot is
    /// placed in, so the consist view and the passenger runtime share one datum (18 §8.2).
    /// </summary>
    public sealed class StationTrainBerth {
        public string LineId = "", TrackId = "", Stock = "";
        public int Cars;
        public double Scale = StationTrainPose.DefaultScale;
        /// <summary>The consist origin in document plan metres, at the rail-surface elevation.</summary>
        public double X, Y, Z;
        /// <summary>The unit run direction (`trainAt`'s `fx`/`fy`).</summary>
        public double Fx, Fy;
        /// <summary>Base yaw `atan2(Fy, Fx)` in radians.</summary>
        public double Yaw;
        /// <summary>Curved crossover/turnout path when this berth routes through a diverging switch.</summary>
        public RailPath Path;
        /// <summary>The consist's orientation as it approaches and berths.</summary>
        public int DirectionSign;
        public bool Terminal;
        public double HalfLength, ApproachRun, DepartRun;
        public bool HasPlatform;
        /// <summary>Track-local platform sides owned by this berth: bit 0 = left (+y), bit 1 = right (−y).</summary>
        public int TrackDoorSides;
        /// <summary>Bitmask of active consist door banks: bit 0 = local +1 bank, bit 1 = local -1 bank (0..3).</summary>
        public int DoorBankMask;
        public double PlatformX, PlatformY, PlatformZ;
        /// <summary>The car floor in document elevation (`at.z + CABIN_FLOOR_Z · scale`).</summary>
        public double CabinFloorZ;
        /// <summary>The berth's position for one phase, the way `trainAt` samples it.</summary>
        public void Pose(TrainPhase phase, double phaseSeconds, out double x, out double y, out double z) {
            Pose(phase, phaseSeconds, out x, out y, out z, out _, out _, out _);
        }

        /// <summary>Full berth pose including heading `(fx, fy)` and signed track `distance` along curved paths.</summary>
        public void Pose(TrainPhase phase, double phaseSeconds, out double x, out double y, out double z,
            out double fx, out double fy, out double distance) {
            distance = StationTrainPose.OffsetMetres(phase, phaseSeconds, this);
            z = Z;
            if (Path != null) {
                var pos = StationRailSwitch.EvalRailPose(Path, distance);
                x = X + pos.X * Fx - pos.Y * Fy;
                y = Y + pos.X * Fy + pos.Y * Fx;
                double heading = Yaw + pos.Yaw;
                fx = Math.Cos(heading);
                fy = Math.Sin(heading);
                return;
            }
            x = X + Fx * distance;
            y = Y + Fy * distance;
            fx = Fx;
            fy = Fy;
        }
    }

    /// <summary>
    /// The pure train-pose maths the service layer needs (`sim/world/World.ts:trainAt`,
    /// `sim/stock.ts:cabinSlot`, `World.cabinWorldPos`, `World.stepOut`).
    ///
    /// It lived only in the Unity view (`TrainConsistGeometry`), so the passenger runtime had
    /// no train to stand in: `SeatAlighter` fell back to the source's **no-consist** branch
    /// for every wave, packing all rows against one platform node at platform height, and
    /// `StepOut` displaced the pair along document X instead of along the train. That is why
    /// a logically alighting passenger never visibly walked out of a car (18 §8.2).
    ///
    /// `TrainConsistViewTests` pins this against `TrainConsistGeometry.TryBerth` on the real
    /// Zoo tracks, so the two owners cannot drift apart.
    /// </summary>
    public static class StationTrainPose {
        public const string TerminalDirection = "terminal";

        /// <summary>Normalize per-platform boarding/alighting side setting (<c>both</c> default).</summary>
        public static string NormalizePlatformDoorSide(string value) {
            if (string.Equals(value, "left", StringComparison.Ordinal)) return "left";
            if (string.Equals(value, "right", StringComparison.Ordinal)) return "right";
            return "both";
        }

        /// <summary>
        /// Map a track-local platform edge side (<c>left</c> = local +y, <c>right</c> = local -y)
        /// to the train's own left/right side given its travel heading (<paramref name="dirSign"/>).
        /// </summary>
        public static string TrainEdgeSide(string edgeSide, int dirSign = 1) {
            if (dirSign >= 0) return edgeSide;
            if (string.Equals(edgeSide, "left", StringComparison.Ordinal)) return "right";
            if (string.Equals(edgeSide, "right", StringComparison.Ordinal)) return "left";
            return edgeSide;
        }

        /// <summary>
        /// Whether an active platform edge on <paramref name="edgeSide"/> is allowed under
        /// <paramref name="setting"/> (expressed in the train's own left/right frame).
        /// Only narrows traffic when both platform sides have open doors.
        /// </summary>
        public static bool PlatformSideAllowed(string setting, string edgeSide, bool bothSidesOpen, int dirSign = 1) {
            if (!bothSidesOpen) return true;
            string norm = NormalizePlatformDoorSide(setting);
            return norm == "both" || string.Equals(norm, TrainEdgeSide(edgeSide, dirSign), StringComparison.Ordinal);
        }

        /// <summary>Whether train doors and PSDs on <paramref name="edgeSide"/> should open for boarding or alighting.</summary>
        public static bool PlatformDoorSideOpen(string alightSide, string boardSide, string edgeSide, bool bothSidesOpen, int dirSign = 1) {
            return PlatformSideAllowed(alightSide, edgeSide, bothSidesOpen, dirSign)
                || PlatformSideAllowed(boardSide, edgeSide, bothSidesOpen, dirSign);
        }

        /// <summary>Filter a dual-sided track door mask by per-platform boarding/alighting side settings.</summary>
        public static int FilterPlatformDoorSidesMask(int trackDoorSides, string alightSide, string boardSide, bool tunnel, bool bridge, int dirSign = 1) {
            if (tunnel || bridge || (trackDoorSides & 3) != 3) return trackDoorSides;
            int active = 0;
            if (PlatformDoorSideOpen(alightSide, boardSide, "left", true, dirSign)) active |= 1;
            if (PlatformDoorSideOpen(alightSide, boardSide, "right", true, dirSign)) active |= 2;
            return active;
        }

        /// <summary>Resolve a platform track's travel heading sign (+1 along local +x, -1 along local -x).</summary>
        public static int PlatformDirSign(StationSessionDocument document, StationModuleFact track, StationLineFact line, bool haveLine) {
            if (track.Dir == TerminalDirection) {
                ConnectedRun(document, track, out double back, out double forward, out bool backStopped, out bool forwardStopped);
                return TerminalApproachSign(track.Width, back, forward, backStopped, forwardStopped);
            }
            return DirectionSign(track, line, haveLine);
        }

        /// <summary>
        /// A terminal platform uses the line's configured direction for destination signage,
        /// flipping to the opposite outbound direction when that direction terminates at this station.
        /// </summary>
        public static string DestinationDirection(string direction, string fallback = "up",
            string upTerminus = null, string downTerminus = null, string stationName = null) {
            if (direction == "up" || direction == "down") return direction;
            string resolved = fallback == "down" ? "down" : "up";
            if (direction == TerminalDirection && !string.IsNullOrWhiteSpace(stationName)) {
                string station = stationName.Trim();
                string primaryDest = ((resolved == "down" ? downTerminus : upTerminus) ?? "").Trim();
                if (primaryDest.Length > 0 && string.Equals(primaryDest, station, StringComparison.Ordinal)) {
                    return resolved == "down" ? "up" : "down";
                }
            }
            return resolved;
        }

        /// <summary>Use the sole connected end. The local negative end wins when both or neither connect.</summary>
        public static int TerminalApproachSign(double width, double back, double forward) =>
            TerminalApproachSign(width, back, forward, false, false);

        /// <summary>Use the open end when one end carries a buffer stop; otherwise use the sole connected end.</summary>
        public static int TerminalApproachSign(double width, double back, double forward, bool backStopped, bool forwardStopped) {
            if (backStopped && !forwardStopped) return -1;
            if (forwardStopped && !backStopped) return 1;
            return back == width * .5 && forward > width * .5 ? -1 : 1;
        }

        /// <summary>`trainScaleForStorey`: the promoted car scale (`stock.ts`).</summary>
        public const double DefaultScale = .98;
        /// <summary>`CABIN_FLOOR_Z`: the car floor above the consist origin, metres.</summary>
        public const double CabinFloorHeight = .62;
        /// <summary>`track_trainCentreV`'s platform clearance, metres.</summary>
        public const double PlatformGap = .1;

        /// <summary>`trainOriginForScale`: the consist origin above the track record's floor.</summary>
        public static double TrainOrigin(double scale) => 1.0 - CabinFloorHeight * ScaleOf(scale);

        static double ScaleOf(double scale) => scale > 0 ? scale : DefaultScale;

        /// <summary>`STOCK[stock]`'s running width and length.</summary>
        public static StationStockFacts StockFacts(string stock) {
            switch ((stock ?? "").ToUpperInvariant()) {
                case "A": return new StationStockFacts { Cls = "A", Width = 3.0, Length = 22.0, Height = 3.8 };
                case "B": return new StationStockFacts { Cls = "B", Width = 2.8, Length = 19.5, Height = 3.8 };
                case "C": return new StationStockFacts { Cls = "C", Width = 2.6, Length = 19.0, Height = 3.6 };
                case "L": return new StationStockFacts { Cls = "L", Width = 2.8, Length = 16.8, Height = 3.6 };
                case "D": return new StationStockFacts { Cls = "D", Width = 3.3, Length = 20.1, Height = 3.8 };
                default: return new StationStockFacts { Cls = "A", Width = 3.0, Length = 22.0, Height = 3.8 };
            }
        }

        public static int NormTurn(int rotation) => ((rotation % 4) + 4) % 4;

        /// <summary>`rotateLocal`: a track-local offset (along, across) → plan offset.</summary>
        public static void RotateLocal(int rotation, double along, double across, out double x, out double y) {
            switch (NormTurn(rotation)) {
                case 1: x = -across; y = along; break;
                case 2: x = -along; y = -across; break;
                case 3: x = across; y = -along; break;
                default: x = along; y = across; break;
            }
        }

        public static void RotateLocal(double rotation, double along, double across, out double x, out double y) =>
            StationBlockAxis.RotateLocal(rotation, along, across, out x, out y);

        static int Depth(StationModuleFact track) => Math.Max(1, track.Depth);
        static bool IsTunnelOrBridge(StationModuleFact track) => track.Tunnel || track.Bridge;

        /// <summary>
        /// Shared berth platform-edge selection rule (mirrors <c>World.computeLineAnchors</c>):
        /// explicit <c>platform-edge</c> runs bound via <c>cfg.from == track.Id</c> take strict
        /// precedence whenever any exist for this berth; only when none exist are unbound legacy
        /// edges (<c>cfg.from</c> empty and <c>cfg.dir == direction</c>) selected.
        /// </summary>
        public static void SelectBerthPlatformEdges(StationSessionDocument document, StationModuleFact track,
            string lineId, string direction, List<StationModuleFact> output) {
            if (output == null) return;
            output.Clear();
            if (document == null || track.Tunnel || track.Bridge) return;
            var edges = document.ModulesOfType("platform-edge");
            List<StationModuleFact> legacy = null;
            for (int i = 0; i < edges.Count; i++) {
                var edge = edges[i];
                if (!string.Equals(edge.LineId, lineId, StringComparison.Ordinal)) continue;
                var from = edge.RailId ?? "";
                if (from.Length > 0) {
                    if (string.Equals(from, track.Id, StringComparison.Ordinal)) output.Add(edge);
                    continue;
                }
                if (output.Count == 0 && string.Equals(edge.Dir, direction, StringComparison.Ordinal)) {
                    if (legacy == null) legacy = new List<StationModuleFact>(2);
                    legacy.Add(edge);
                }
            }
            if (output.Count == 0 && legacy != null) {
                for (int i = 0; i < legacy.Count; i++) output.Add(legacy[i]);
            }
        }

        /// <summary>
        /// True when a line runs platform screen doors (any value other than <c>"none"</c>;
        /// empty/unset defaults to <c>"full"</c>, matching <c>derivePlatformEdges</c>).
        /// </summary>
        public static bool LineHasPsd(string linePsd) =>
            !string.Equals(linePsd, "none", StringComparison.Ordinal);

        /// <summary>
        /// True when <paramref name="edgePsd"/> is <c>"none"</c> on a line that runs PSDs,
        /// meaning the screen was deleted on that side and train doors must stay shut there.
        /// </summary>
        public static bool IsDeletedPsdEdge(string linePsd, string edgePsd) =>
            LineHasPsd(linePsd) && string.Equals(edgePsd, "none", StringComparison.Ordinal);

        /// <summary>
        /// Track-local platform side bitmask from a selected berth edge list:
        /// bit 0 = track +y (<c>left</c>), bit 1 = track -y (<c>right</c>).
        /// </summary>
        public static int DoorSidesMask(IReadOnlyList<StationModuleFact> edges) =>
            DoorSidesMask(edges, null);

        /// <summary>
        /// Track-local platform side bitmask from a selected berth edge list, skipping edges
        /// whose PSD was deleted on a PSD-equipped line (<see cref="IsDeletedPsdEdge"/>).
        /// </summary>
        public static int DoorSidesMask(IReadOnlyList<StationModuleFact> edges, string linePsd) {
            int mask = 0;
            if (edges == null) return 0;
            for (int i = 0; i < edges.Count; i++) {
                if (IsDeletedPsdEdge(linePsd, edges[i].Psd)) continue;
                if (string.Equals(edges[i].Side, "left", StringComparison.Ordinal)) mask |= 1;
                else mask |= 2;
                if (mask == 3) break;
            }
            return mask;
        }

        /// <summary>`platformEdgeFor`: the first edge selected for this berth (explicit `cfg.from`, else legacy `dir`).</summary>
        public static int PlatformEdgeFor(StationSessionDocument document, StationModuleFact track, string lineId,
            string direction) {
            if (document == null || track.Tunnel || track.Bridge) return -1;
            int byDirection = -1;
            for (int i = 0; i < document.Modules.Count; i++) {
                var module = document.Modules[i];
                if (module.Type != "platform-edge") continue;
                if (!string.Equals(module.LineId, lineId, StringComparison.Ordinal)) continue;
                var from = module.RailId ?? "";
                if (from.Length > 0) {
                    if (string.Equals(from, track.Id, StringComparison.Ordinal)) return i;
                    continue;
                }
                if (byDirection >= 0) continue;
                if (string.Equals(module.Dir, direction, StringComparison.Ordinal)) byDirection = i;
            }
            return byDirection;
        }

        /// <summary>
        /// Bitmask of track-local sides owned by this berth: bit 0 = track +y (<c>left</c>),
        /// bit 1 = track -y (<c>right</c>). Explicit <c>cfg.from</c> edges win over unbound legacy edges.
        /// </summary>
        public static int TrackDoorSides(StationSessionDocument document, StationModuleFact track, string lineId, string direction) {
            if (document == null || track.Tunnel || track.Bridge) return 0;
            var selected = new List<StationModuleFact>(2);
            SelectBerthPlatformEdges(document, track, lineId, direction, selected);
            string linePsd = null;
            StationLineFact lineFact = default;
            bool haveLine = false;
            for (int i = 0; i < document.Lines.Count; i++) {
                if (string.Equals(document.Lines[i].Id, lineId, StringComparison.Ordinal)) {
                    lineFact = document.Lines[i];
                    haveLine = true;
                    linePsd = lineFact.Psd;
                    break;
                }
            }
            int dirSign = PlatformDirSign(document, track, lineFact, haveLine);
            return FilterPlatformDoorSidesMask(
                DoorSidesMask(selected, linePsd),
                track.AlightSide,
                track.BoardSide,
                track.Tunnel,
                track.Bridge,
                dirSign);
        }

        /// <summary>Maps track-local <see cref="TrackDoorSides"/> into consist-local door bank bits using travel heading.</summary>
        public static int ConsistDoorBankMask(int trackDoorSides, int directionSign) {
            int m = trackDoorSides & 3;
            if (directionSign < 0) return ((m & 1) << 1) | ((m & 2) >> 1);
            return m;
        }

        static bool TryPlatformEdgeFact(StationSessionDocument document, StationModuleFact track, string lineId,
            string direction, out StationModuleFact foundEdge) {
            foundEdge = default;
            if (document == null || track.Tunnel || track.Bridge) return false;
            var selected = new List<StationModuleFact>(2);
            SelectBerthPlatformEdges(document, track, lineId, direction, selected);
            if (selected.Count == 0) return false;
            foundEdge = selected[0];
            return true;
        }

        /// <summary>`trackTrainCentreV`: the vehicle centre across the bed, from its local −y edge.</summary>
        public static double TrainCentreV(StationSessionDocument document, StationModuleFact track, double vehicleWidth,
            string lineId, string lineDirection) {
            double depth = Depth(track);
            if (IsTunnelOrBridge(track)) return depth * .5;
            var direction = track.Dir ?? "";
            if (direction.Length == 0) direction = string.IsNullOrEmpty(lineDirection) ? "up" : lineDirection;
            var selected = new List<StationModuleFact>(2);
            SelectBerthPlatformEdges(document, track, lineId, direction, selected);
            if (selected.Count == 0) return depth * .5;
            bool hasLeft = false, hasRight = false;
            for (int i = 0; i < selected.Count; i++) {
                if (string.Equals(selected[i].Side, "left", StringComparison.Ordinal)) hasLeft = true;
                else hasRight = true;
            }
            if (hasLeft && hasRight) return depth * .5;
            if (hasLeft) {
                double low = vehicleWidth * .5, high = depth - PlatformGap - vehicleWidth * .5;
                return low <= high ? Math.Min(high, Math.Max(low, depth * .5)) : low;
            }
            double rightLow = PlatformGap + vehicleWidth * .5, rightHigh = depth - vehicleWidth * .5;
            return rightLow <= rightHigh ? Math.Min(rightHigh, Math.Max(rightLow, depth * .5)) : rightHigh;
        }

        /// <summary>`World.connectedRun`: how far the consist can run past its berth before the
        /// collinear rails of the same line and storey end, in metres.</summary>
        public static void ConnectedRun(StationSessionDocument document, StationModuleFact track,
            out double back, out double forward) =>
            ConnectedRun(document, track, out back, out forward, out _, out _);

        public static void ConnectedRun(StationSessionDocument document, StationModuleFact track,
            out double back, out double forward, out bool backStopped, out bool forwardStopped) {
            double centre = track.Width * .5;
            back = centre;
            forward = track.Width - centre;
            backStopped = track.StopperEnd < 0;
            forwardStopped = track.StopperEnd > 0;
            if (document == null) return;
            double rotation = StationBlockAxis.NormRot(track.EffectiveRotation);
            StationBlockAxis.TrackFacing(rotation, out double fx, out double fy);
            StationBlockAxis.TrackSide(rotation, out double sx, out double sy);
            double depth = Depth(track);
            var spans = new List<(double lo, double hi, bool startStopped, bool endStopped)>();
            var tracks = document.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (!string.Equals(module.LineId, track.LineId, StringComparison.Ordinal)) continue;
                if (module.Z != track.Z) continue;
                if (Math.Abs(StationBlockAxis.NormRot(module.EffectiveRotation) - rotation) > 1e-4) continue;
                double dx = (module.X + module.RailOffsetX) - (track.X + track.RailOffsetX);
                double dy = (module.Y + module.RailOffsetY) - (track.Y + track.RailOffsetY);
                double across = dx * sx + dy * sy;
                if (across >= depth - 1e-4 || across + Depth(module) <= 1e-4) continue;
                double along = dx * fx + dy * fy;
                spans.Add((along, along + module.Width, module.StopperEnd < 0, module.StopperEnd > 0));
            }
            spans.Sort((a, b) => a.lo.CompareTo(b.lo));
            double low = 0, high = track.Width;
            for (int i = 0; i < spans.Count; i++) {
                if (spans[i].lo > high + 1e-4 || spans[i].hi < -1e-4) continue;
                if (spans[i].hi > high) {
                    high = spans[i].hi;
                    forwardStopped = spans[i].endStopped;
                } else if (Math.Abs(spans[i].hi - high) <= 1e-4 && spans[i].endStopped) {
                    forwardStopped = true;
                }
            }
            for (int i = spans.Count - 1; i >= 0; i--) {
                if (spans[i].hi < low - 1e-4 || spans[i].lo > track.Width + 1e-4) continue;
                if (spans[i].lo < low) {
                    low = spans[i].lo;
                    backStopped = spans[i].startStopped;
                } else if (Math.Abs(spans[i].lo - low) <= 1e-4 && spans[i].startStopped) {
                    backStopped = true;
                }
            }
            back = centre - low;
            forward = high - centre;
        }

        static RailTrackSpec ToRailSpec(StationModuleFact m) => new RailTrackSpec(
            m.Id ?? "",
            m.LineId ?? "",
            m.X,
            m.Y,
            m.Z,
            Math.Max(1, m.Width),
            Math.Max(1, m.Depth),
            m.EffectiveRotation,
            m.RailOffsetX,
            m.RailOffsetY,
            m.Diversion,
            m.JunctionSide);

        /// <summary>The source's `dirSign`: the track's own direction, else the line's.</summary>
        public static int DirectionSign(StationModuleFact track, StationLineFact line, bool haveLine) {
            var direction = track.Dir ?? "";
            if (string.Equals(direction, "down", StringComparison.OrdinalIgnoreCase)) return -1;
            if (string.Equals(direction, "up", StringComparison.OrdinalIgnoreCase)) return 1;
            return haveLine && string.Equals(line.Direction, "down", StringComparison.OrdinalIgnoreCase) ? -1 : 1;
        }

        /// <summary>
        /// Derive one track's berth. Fails with a stable reason when the track cannot carry a
        /// consist (no line, no width), exactly like `World.computeLineAnchors`.
        /// </summary>
        public static bool TryBerth(StationSessionDocument document, StationLineFact line, bool haveLine,
            string trackId, double scale, out StationTrainBerth berth, out string failure) {
            berth = null;
            failure = "";
            if (document == null) { failure = "no-document"; return false; }
            StationModuleFact track = default;
            bool found = false;
            var tracks = document.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var module = tracks[i];
                if (!string.Equals(module.Id, trackId, StringComparison.Ordinal)) continue;
                track = module;
                found = true;
                break;
            }
            if (!found) { failure = "no-track"; return false; }
            if (track.Width < 1) { failure = "track-width"; return false; }
            double modelScale = scale > 0 ? scale : DefaultScale;
            double rotation = StationBlockAxis.NormRot(track.EffectiveRotation);
            StationBlockAxis.RotateLocal(rotation, 1, 0, out double fx, out double fy);
            var stock = StockFacts(line.Stock);
            double width = stock.Width * modelScale;
            double across = TrainCentreV(document, track, width, line.Id ?? "", line.Direction ?? "");
            StationBlockAxis.RotateLocal(rotation, (track.Width - 1) * .5, across - .5, out double ox, out double oy);
            ConnectedRun(document, track, out double back, out double forward, out bool backStopped, out bool forwardStopped);
            var direction = track.Dir ?? "";
            if (direction.Length == 0) direction = haveLine ? line.Direction : "up";
            var selectedEdges = new List<StationModuleFact>(2);
            SelectBerthPlatformEdges(document, track, line.Id ?? "", direction, selectedEdges);
            string linePsd = haveLine ? line.Psd : null;
            bool hasEdge = false;
            StationModuleFact edge = default;
            for (int i = 0; i < selectedEdges.Count; i++) {
                if (IsDeletedPsdEdge(linePsd, selectedEdges[i].Psd)) continue;
                edge = selectedEdges[i];
                hasEdge = true;
                break;
            }
            bool terminal = track.Dir == TerminalDirection;
            int dirSign = terminal ? TerminalApproachSign(track.Width, back, forward, backStopped, forwardStopped) : DirectionSign(track, line, haveLine);
            RailPath railPath = null;
            bool anyDiversion = false;
            for (int i = 0; i < tracks.Count; i++) {
                if (tracks[i].Z == track.Z && tracks[i].Diversion.HasValue &&
                    string.Equals(tracks[i].LineId, track.LineId, StringComparison.Ordinal)) {
                    anyDiversion = true;
                    break;
                }
            }
            if (anyDiversion) {
                var specs = new RailTrackSpec[tracks.Count];
                for (int i = 0; i < tracks.Count; i++) specs[i] = ToRailSpec(tracks[i]);
                railPath = StationRailSwitch.BuildRailPath(ToRailSpec(track), specs);
            }
            double distBack = railPath != null ? railPath.Back : back;
            double distFwd = railPath != null ? railPath.Fwd : forward;
            double approachRun = dirSign >= 0 ? distBack : distFwd;
            double departRun = terminal ? approachRun : (dirSign >= 0 ? distFwd : distBack);
            int trackSides = FilterPlatformDoorSidesMask(
                DoorSidesMask(selectedEdges, linePsd),
                track.AlightSide,
                track.BoardSide,
                track.Tunnel,
                track.Bridge,
                dirSign);
            int bankMask = ConsistDoorBankMask(trackSides, dirSign);
            var entry = new StationTrainBerth {
                LineId = line.Id ?? track.LineId ?? "",
                TrackId = track.Id ?? "",
                Stock = line.Stock ?? "",
                Cars = line.Cars,
                Scale = modelScale,
                X = track.X + track.RailOffsetX + .5 + ox,
                Y = track.Y + track.RailOffsetY + .5 + oy,
                Z = track.Z + TrainOrigin(modelScale),
                Fx = fx, Fy = fy,
                Yaw = Math.Atan2(fy, fx),
                Path = railPath,
                DirectionSign = dirSign,
                Terminal = terminal,
                HalfLength = StationServiceCadence.TrainLength(stock.Cls, Math.Max(0, line.Cars), modelScale) * .5,
                ApproachRun = approachRun,
                DepartRun = departRun,
                HasPlatform = hasEdge,
                TrackDoorSides = trackSides,
                DoorBankMask = bankMask,
            };
            if (hasEdge) {
                entry.PlatformX = edge.X + edge.RailOffsetX + .5;
                entry.PlatformY = edge.Y + edge.RailOffsetY + .5;
                entry.PlatformZ = edge.Z + .5;
            } else {
                entry.PlatformX = entry.X;
                entry.PlatformY = entry.Y - 1.5;
                entry.PlatformZ = entry.Z;
            }
            entry.CabinFloorZ = entry.Z + CabinFloorHeight * modelScale;
            berth = entry;
            return true;
        }

        /// <summary>`approachProgress(t)`: ease-out that reaches 1 on the phase's last drawn frame.</summary>
        public static double ApproachProgress(double phaseSeconds) {
            double steps = StationSimConstants.TrainApproachSeconds / StationSimConstants.SimSecondsPerTick;
            if (steps <= 2) return Clamp01(phaseSeconds / StationSimConstants.TrainApproachSeconds);
            double p = Math.Min(1, phaseSeconds / StationSimConstants.TrainApproachSeconds);
            return Clamp01((p * steps - 1) / (steps - 2));
        }

        /// <summary>`drawnRunScale`: the depart phase's last drawn frame is `((S−1)/S)²`.</summary>
        public static double DrawnRunScale(double phaseSeconds) {
            double steps = phaseSeconds / StationSimConstants.SimSecondsPerTick;
            return steps > 1 ? Math.Pow(steps / (steps - 1), 2) : 1.0;
        }

        /// <summary>`TRAIN_APPROACH_CLAMP_Q`: fraction of braking spent in constant service deceleration before holding brake clamps.</summary>
        public const double ApproachClampQ = 0.94;
        /// <summary>`TRAIN_APPROACH_CREEP_RATIO`: ratio of pre-stop creep (~5 km/h) to entry speed (~35 km/h).</summary>
        public const double ApproachCreepRatio = 5.0 / 35.0;
        const double ApproachTotalArea = (ApproachClampQ + ApproachCreepRatio) * 0.5;

        /// <summary>`trainApproachRemaining(q)`: constant service deceleration to creep, then firm holding brake to 0.</summary>
        public static double ApproachRemaining(double q) {
            double u = Clamp01(q);
            double s;
            if (u <= ApproachClampQ) {
                s = u - ((1.0 - ApproachCreepRatio) / (2.0 * ApproachClampQ)) * u * u;
            } else {
                double sClamp = ((1.0 + ApproachCreepRatio) * 0.5) * ApproachClampQ;
                double tail = 1.0 - ApproachClampQ;
                double rem = 1.0 - u;
                s = sClamp + (ApproachCreepRatio / (2.0 * tail)) * (tail * tail - rem * rem);
            }
            return Clamp01(1.0 - s / ApproachTotalArea);
        }

        /// <summary>The signed metres from the berth along the track facing (`World.trainAt`).</summary>
        public static double OffsetMetres(TrainPhase phase, double phaseSeconds, StationTrainBerth berth) {
            if (berth == null) return 0;
            switch (phase) {
                case TrainPhase.Approach: {
                    double q = ApproachProgress(phaseSeconds);
                    return -ApproachRemaining(q) * (berth.HalfLength + berth.ApproachRun) * berth.DirectionSign;
                }
                case TrainPhase.Depart: {
                    double p = Math.Min(1, phaseSeconds / StationSimConstants.TrainDepartSeconds);
                    return p * p * (berth.HalfLength + berth.DepartRun) *
                        DrawnRunScale(StationSimConstants.TrainDepartSeconds) * (berth.Terminal ? -berth.DirectionSign : berth.DirectionSign);
                }
                default:
                    return 0;
            }
        }

        static double Clamp01(double value) => value < 0 ? 0 : value > 1 ? 1 : value;

        /// <summary>
        /// `stock.ts:cabinSlot`: one passenger's place in the car, in **scaled car units**
        /// along (+ toward the leading cab, measured from the doorway) and across (± from the
        /// car's centre line). The rows snake wall to wall and drift toward the cab, so a
        /// full cabin's aisle is the source's own.
        /// </summary>
        public static void CabinSlot(double doorX, int side, int file, int row, out double x, out double y) {
            double half = StationServiceCadence.CabinHalfWidth - StationServiceCadence.CabinDoorInset;
            double span = half * 2;
            double depth = row * StationServiceCadence.CabinRowPitch;
            double turn = Math.Floor(depth / span);
            double within = depth - turn * span;
            bool outbound = ((long)turn & 1) == 0;
            y = side * (outbound ? half - within : -half + within);
            x = doorX + file * StationServiceCadence.CabinPairHalf +
                Math.Min(turn, StationServiceCadence.CabinMaxTurns) * StationServiceCadence.CabinTurnStep;
        }

        /// <summary>
        /// `World.cabinWorldPos`: the world plan position of a cabin slot at berth.
        /// </summary>
        public static bool CabinWorldPos(StationTrainBerth berth, double nodeX, double nodeY, int file, int row,
            out double x, out double y, out double z) =>
            CabinWorldPos(berth, TrainPhase.Berth, 0, nodeX, nodeY, file, row, out x, out y, out z);

        /// <summary>
        /// `World.cabinWorldPos`: the world plan position of a cabin slot in the consist's live
        /// moving frame (`phase`, `phaseSeconds`). The doorway's consist-local offset is measured
        /// against the fixed berth anchor and then transformed by the consist's current pose so
        /// riders move rigidly with approaching and departing trains.
        /// </summary>
        public static bool CabinWorldPos(StationTrainBerth berth, TrainPhase phase, double phaseSeconds,
            double nodeX, double nodeY, int file, int row, out double x, out double y, out double z) {
            x = y = z = 0;
            if (berth == null) return false;
            double dx = nodeX - berth.X, dy = nodeY - berth.Y;
            double doorX = dx * berth.Fx + dy * berth.Fy;
            double across = -dx * berth.Fy + dy * berth.Fx;
            int side = across >= 0 ? 1 : -1;
            CabinSlot(doorX / berth.Scale, side, file, row, out double sx, out double sy);
            double lx = sx * berth.Scale, ly = sy * berth.Scale;
            berth.Pose(phase, phaseSeconds, out double atX, out double atY, out double atZ, out _, out _, out double dist);
            if (berth.Path != null && berth.Cars > 0) {
                double span = StockFacts(berth.Stock).Length * berth.Scale;
                int index = Math.Min(berth.Cars - 1, Math.Max(0, (int)Math.Floor(lx / span + berth.Cars * 0.5)));
                double centre = (index + 0.5 - berth.Cars * 0.5) * span;
                var car = StationRailSwitch.EvalCarPose(berth.Path, dist + centre, span);
                double c = Math.Cos(car.Yaw), s = Math.Sin(car.Yaw);
                double u = car.X + (lx - centre) * c - ly * s;
                double v = car.Y + (lx - centre) * s + ly * c;
                x = berth.X + u * berth.Fx - v * berth.Fy;
                y = berth.Y + u * berth.Fy + v * berth.Fx;
                z = atZ + CabinFloorHeight * berth.Scale;
                return true;
            }
            x = atX + lx * berth.Fx - ly * berth.Fy;
            y = atY + lx * berth.Fy + ly * berth.Fx;
            z = atZ + CabinFloorHeight * berth.Scale;
            return true;
        }

        /// <summary>Heading in document axes facing the doorway side (`towardDoor = true`) or inboard (`false`).</summary>
        public static double CabinDoorHeading(StationTrainBerth berth, double nodeX, double nodeY, bool towardDoor) {
            if (berth == null) return 0;
            double dx = nodeX - berth.X, dy = nodeY - berth.Y;
            double across = -dx * berth.Fy + dy * berth.Fx;
            int side = across >= 0 ? 1 : -1;
            int face = towardDoor ? side : -side;
            return Math.Atan2(face * berth.Fx, -face * berth.Fy);
        }

        /// <summary>`World.stepOut`: the pair steps either side of the doorway's centre, along
        /// the train facing, and lands on the platform at the doorway's own elevation.</summary>
        public static void StepOutTarget(StationTrainBerth berth, double nodeX, double nodeY, double nodeZ, int file,
            out double x, out double y, out double z) {
            double along = file * StationServiceCadence.CabinPairHalf;
            x = berth != null ? nodeX + along * berth.Fx : nodeX;
            y = berth != null ? nodeY + along * berth.Fy : nodeY;
            z = nodeZ;
        }
    }
}
