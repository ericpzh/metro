using System;
using System.Collections.Generic;

namespace Metro.Sim {
    /// <summary>S-curve turnout diversion from a platform/running rail onto a neighbouring line.</summary>
    public readonly struct TrackDiversion : IEquatable<TrackDiversion> {
        public readonly bool HasValue;
        /// <summary>Which end of the track the switch originates from: <c>1</c> or <c>-1</c>.</summary>
        public readonly int End;
        /// <summary>Lateral shift in metres across the local +Y axis.</summary>
        public readonly double Across;
        /// <summary>Straight lead distance beyond the platform end before the S-curve starts.</summary>
        public readonly double Lead;
        public readonly bool HasLead;
        /// <summary>Whether the scissors/crossover switch is thrown to the diverging route.</summary>
        public readonly bool Crossed;

        public TrackDiversion(int end, double across, double lead = 0, bool hasLead = false, bool crossed = false) {
            HasValue = end == 1 || end == -1;
            End = end >= 0 ? 1 : -1;
            Across = across;
            Lead = hasLead ? lead : 0;
            HasLead = hasLead;
            Crossed = crossed;
        }

        public TrackDiversion WithCrossed(bool crossed) =>
            HasValue ? new TrackDiversion(End, Across, Lead, HasLead, crossed) : default;

        public bool Equals(TrackDiversion other) =>
            HasValue == other.HasValue && End == other.End &&
            Math.Abs(Across - other.Across) < 1e-9 &&
            HasLead == other.HasLead && Math.Abs(Lead - other.Lead) < 1e-9 &&
            Crossed == other.Crossed;

        public override bool Equals(object obj) => obj is TrackDiversion other && Equals(other);

        public override int GetHashCode() {
            if (!HasValue) return 0;
            unchecked {
                int h = End;
                h = (h * 397) ^ Across.GetHashCode();
                h = (h * 397) ^ (HasLead ? Lead.GetHashCode() : 0);
                h = (h * 397) ^ (Crossed ? 1 : 0);
                return h;
            }
        }

        public static bool operator ==(TrackDiversion left, TrackDiversion right) => left.Equals(right);
        public static bool operator !=(TrackDiversion left, TrackDiversion right) => !left.Equals(right);
    }

    /// <summary>2D plan point in document XY metres.</summary>
    public readonly struct PlanPoint : IEquatable<PlanPoint> {
        public readonly double X;
        public readonly double Y;
        public PlanPoint(double x, double y) { X = x; Y = y; }
        public bool Equals(PlanPoint other) => X == other.X && Y == other.Y;
        public override bool Equals(object obj) => obj is PlanPoint other && Equals(other);
        public override int GetHashCode() => unchecked((X.GetHashCode() * 397) ^ Y.GetHashCode());
        public static bool operator ==(PlanPoint a, PlanPoint b) => a.Equals(b);
        public static bool operator !=(PlanPoint a, PlanPoint b) => !a.Equals(b);
        public override string ToString() => "(" + X + ", " + Y + ")";
    }

    /// <summary>Integer grid tile address `(x, y, z)`.</summary>
    public readonly struct AxisGridTile : IEquatable<AxisGridTile> {
        public readonly int X;
        public readonly int Y;
        public readonly int Z;
        public AxisGridTile(int x, int y, int z) { X = x; Y = y; Z = z; }
        public bool Equals(AxisGridTile other) => X == other.X && Y == other.Y && Z == other.Z;
        public override bool Equals(object obj) => obj is AxisGridTile other && Equals(other);
        public override int GetHashCode() => unchecked(((X * 397) ^ Y) * 397 ^ Z);
        public static bool operator ==(AxisGridTile a, AxisGridTile b) => a.Equals(b);
        public static bool operator !=(AxisGridTile a, AxisGridTile b) => !a.Equals(b);
        public override string ToString() => X + "," + Y + "," + Z;
    }

    /// <summary>
    /// Exact C# port of <c>game/src/sim/blockAxis.ts</c> and angled rail math from
    /// <c>game/src/sim/track.ts</c>: corner-pivoted `(0, 0)` grid rotation, 3-shear reversible
    /// integer lattice addressing, oriented module anchors, and angled/diverted track geometry.
    /// </summary>
    public static class StationBlockAxis {
        public const double DegToRad = Math.PI / 180.0;
        public const double RadToDeg = 180.0 / Math.PI;

        /// <summary>Matches JavaScript <c>Math.round(v)</c> (half toward +∞).</summary>
        public static double JsRound(double v) => Math.Floor(v + 0.5);

        /// <summary>Matches JavaScript <c>Math.sign(v) * Math.round(Math.abs(v))</c> (symmetric away-from-zero).</summary>
        public static int ShearRound(double v) {
            if (v == 0.0) return 0;
            return v > 0.0 ? (int)Math.Floor(v + 0.5) : -(int)Math.Floor(-v + 0.5);
        }

        public static bool IsInteger(double value) =>
            !double.IsNaN(value) && !double.IsInfinity(value) && Math.Abs(value - Math.Round(value)) < 1e-12;

        /// <summary>Normalize an arbitrary degree angle into `[0, 89]`.</summary>
        public static int AxisDegrees(double angle) {
            if (double.IsNaN(angle) || double.IsInfinity(angle)) return 0;
            int r = (int)JsRound(angle);
            return ((r % 90) + 90) % 90;
        }

        /// <summary>Normalize a heading into `[0, 359]`.</summary>
        public static int HeadingDegrees(double angle) {
            if (double.IsNaN(angle) || double.IsInfinity(angle)) return 0;
            int r = (int)JsRound(angle);
            return ((r % 360) + 360) % 360;
        }

        /// <summary>Effective module rotation in quarter-turns, combining `rot` and fine `axis` degrees.</summary>
        public static double ModuleRot(double rot, int axis) => rot + axis / 90.0;

        /// <summary>Effective module yaw in radians (CCW around +Z in document axes).</summary>
        public static double ModuleYaw(double rot, int axis) => ModuleRot(rot, axis) * (Math.PI * 0.5);

        /// <summary>Fine orientation angle in degrees `[0, 89]` from either `axis` or fractional `rot`.</summary>
        public static int ModuleAxisDegrees(double rot, int axis) {
            if (axis != 0) return AxisDegrees(axis);
            if (IsInteger(rot)) return 0;
            return AxisDegrees(rot * 90.0);
        }

        /// <summary>Normalize an integer quarter-turn into `0..3`.</summary>
        public static int NormRot(int rot) => ((rot % 4) + 4) % 4;

        /// <summary>Normalize a fractional quarter-turn into `[0, 4)`.</summary>
        public static double NormRot(double rot) => ((rot % 4.0) + 4.0) % 4.0;

        /// <summary>
        /// Rotate local `(i, j)` counter-clockwise by `rot` quarter-turns (supports both integer
        /// quarter-turns and arbitrary fractional rotations).
        /// </summary>
        public static void RotateLocal(double rot, double i, double j, out double rx, out double ry) {
            if (rot != 0.0 && !IsInteger(rot)) {
                double angle = rot * (Math.PI * 0.5);
                double c = Math.Cos(angle), s = Math.Sin(angle);
                rx = i * c - j * s;
                ry = i * s + j * c;
                return;
            }
            switch (NormRot((int)Math.Round(rot))) {
                case 1: rx = -j; ry = i; break;
                case 2: rx = -i; ry = -j; break;
                case 3: rx = j; ry = -i; break;
                default: rx = i; ry = j; break;
            }
        }

        public static void TrackFacing(double rot, out double fx, out double fy) => RotateLocal(rot, 1, 0, out fx, out fy);
        public static void TrackSide(double rot, out double sx, out double sy) => RotateLocal(rot, 0, 1, out sx, out sy);

        /// <summary>Rotate tile edges around the `(0, 0)` grid vertex.</summary>
        public static PlanPoint GridPoint(double u, double v, double c, double s) =>
            new PlanPoint(u * c - v * s, u * s + v * c);

        /// <summary>
        /// Three reversible integer shears giving a bijective integer address for every rotated tile.
        /// Exact port of <c>axisAddress</c>.
        /// </summary>
        public static AxisGridTile AxisAddress(int axis, int x, int y, int z, bool inverse = false) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) return new AxisGridTile(x, y, z);
            double a = normAxis * DegToRad * (inverse ? -1.0 : 1.0);
            double t = Math.Tan(a * 0.5);
            double sinA = Math.Sin(a);
            x -= ShearRound(t * y);
            y += ShearRound(sinA * x);
            x -= ShearRound(t * y);
            return new AxisGridTile(x, y, z);
        }

        /// <summary>Step an integer local `(dx, dy)` offset from `(x, y, z)` in `axis` grid addressing.</summary>
        public static void AxisStep(int x, int y, int z, int axis, int dx, int dy, out int nx, out int ny) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                nx = x + dx;
                ny = y + dy;
                return;
            }
            var uv = AxisAddress(normAxis, x, y, z, inverse: true);
            var next = AxisAddress(normAxis, uv.X + dx, uv.Y + dy, z, inverse: false);
            nx = next.X;
            ny = next.Y;
        }

        /// <summary>Map a module-local integer cell `(lx, ly, lz)` onto its oriented grid address.</summary>
        public static void OrientedModuleCell(int anchorX, int anchorY, int axis, int lx, int ly, int lz, out int nx, out int ny) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                nx = lx;
                ny = ly;
                return;
            }
            AxisStep(anchorX, anchorY, lz, normAxis, lx - anchorX, ly - anchorY, out nx, out ny);
        }

        /// <summary>Rotate a 2D vector CCW by `axis` degrees.</summary>
        public static void RotateAxisVector(int axis, double dx, double dy, out double rx, out double ry) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                rx = dx;
                ry = dy;
                return;
            }
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            rx = dx * c - dy * s;
            ry = dx * s + dy * c;
        }

        /// <summary>Map a module-local XY point (where cell `(lx, ly)` centre is `(lx + 0.5, ly + 0.5)`) into world XY.</summary>
        public static void OrientedModulePoint(
            int anchorX, int anchorY, int axis, double offsetX, double offsetY,
            double px, double py, out double wx, out double wy) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                wx = px + offsetX;
                wy = py + offsetY;
                return;
            }
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            double dx = px - (anchorX + 0.5);
            double dy = py - (anchorY + 0.5);
            wx = anchorX + 0.5 + offsetX + dx * c - dy * s;
            wy = anchorY + 0.5 + offsetY + dx * s + dy * c;
        }

        /// <summary>Inverse of <see cref="OrientedModulePoint"/>: map world XY back into module-local XY.</summary>
        public static void InverseOrientedModulePoint(
            int anchorX, int anchorY, int axis, double offsetX, double offsetY,
            double wx, double wy, out double lx, out double ly) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                lx = wx - offsetX;
                ly = wy - offsetY;
                return;
            }
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            double dx = wx - (anchorX + 0.5 + offsetX);
            double dy = wy - (anchorY + 0.5 + offsetY);
            lx = anchorX + 0.5 + dx * c + dy * s;
            ly = anchorY + 0.5 - dx * s + dy * c;
        }

        /// <summary>Exact world XY centre of a 1 m cell at `(x, y)` in `axis` orientation.</summary>
        public static void OrientedCellCenter(int x, int y, int axis, out double cx, out double cy) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                cx = x + 0.5;
                cy = y + 0.5;
                return;
            }
            var uv = AxisAddress(normAxis, x, y, 0, inverse: true);
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            var p = GridPoint(uv.X + 0.5, uv.Y + 0.5, c, s);
            cx = p.X;
            cy = p.Y;
        }

        /// <summary>Compute the module anchor `(x, y, railOffset, axis)` centring a module on oriented cell `(x, y)`.</summary>
        public static void OrientedModuleAnchor(
            int x, int y, int axis,
            out bool hasRailOffset, out double offX, out double offY, out int outAxis) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                hasRailOffset = false;
                offX = 0;
                offY = 0;
                outAxis = 0;
                return;
            }
            OrientedCellCenter(x, y, normAxis, out double cx, out double cy);
            double dx = cx - (x + 0.5);
            double dy = cy - (y + 0.5);
            outAxis = normAxis;
            if (Math.Abs(dx) > 1e-7 || Math.Abs(dy) > 1e-7) {
                hasRailOffset = true;
                offX = dx;
                offY = dy;
            } else {
                hasRailOffset = false;
                offX = 0;
                offY = 0;
            }
        }

        /// <summary>Cell-relative 8-element CCW plan quad `[x0,y0, x1,y1, x2,y2, x3,y3]` for `(x, y, z)` in `axis`.</summary>
        public static double[] OrientedCellPlan(int x, int y, int z, int axis) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) return null;
            var uv = AxisAddress(normAxis, x, y, z, inverse: true);
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            var p0 = GridPoint(uv.X, uv.Y, c, s);
            var p1 = GridPoint(uv.X + 1, uv.Y, c, s);
            var p2 = GridPoint(uv.X + 1, uv.Y + 1, c, s);
            var p3 = GridPoint(uv.X, uv.Y + 1, c, s);
            return new[] {
                p0.X - x, p0.Y - y,
                p1.X - x, p1.Y - y,
                p2.X - x, p2.Y - y,
                p3.X - x, p3.Y - y,
            };
        }

        /// <summary>Inverse world point `(x, y, z)` → tile address in `axis` grid.</summary>
        public static AxisGridTile AxisTile(int axis, double x, double y, int z) {
            int normAxis = AxisDegrees(axis);
            if (normAxis == 0) {
                return new AxisGridTile((int)Math.Floor(x + 1e-9), (int)Math.Floor(y + 1e-9), z);
            }
            double a = normAxis * DegToRad;
            double c = Math.Cos(a), s = Math.Sin(a);
            var uv = GridPoint(x, y, c, -s);
            return AxisAddress(normAxis, (int)Math.Floor(uv.X + 1e-9), (int)Math.Floor(uv.Y + 1e-9), z, inverse: false);
        }

        /// <summary>Map local `[0, 1]²` coordinates `(u, v)` into a cell-relative plan quad `[p0..p3]`.</summary>
        public static void MapPlanPoint(double[] plan, double u, double v, out double px, out double py) {
            double w00 = (1.0 - u) * (1.0 - v);
            double w10 = u * (1.0 - v);
            double w11 = u * v;
            double w01 = (1.0 - u) * v;
            px = w00 * plan[0] + w10 * plan[2] + w11 * plan[4] + w01 * plan[6];
            py = w00 * plan[1] + w10 * plan[3] + w11 * plan[5] + w01 * plan[7];
        }

        // ------------------------------------------------------------- rail / turnout math

        /// <summary>Split a real-valued anchor `(x, y)` into whole-cell `(ix, iy)` + sub-cell `railOffset`.</summary>
        public static void RailAnchor(double x, double y, out int ix, out int iy, out bool hasOffset, out double ox, out double oy) {
            ix = (int)JsRound(x);
            iy = (int)JsRound(y);
            ox = x - ix;
            oy = y - iy;
            hasOffset = Math.Abs(ox) > 1e-12 || Math.Abs(oy) > 1e-12;
            if (!hasOffset) { ox = 0; oy = 0; }
        }

        /// <summary>Transform track-local `(i, j)` into document-space anchor coordinates (without `+0.5`).</summary>
        public static void RailPoint(double mx, double my, double rot, double offX, double offY, double i, double j, out double wx, out double wy) {
            RotateLocal(rot, i, j, out double dx, out double dy);
            wx = mx + offX + dx;
            wy = my + offY + dy;
        }

        /// <summary>Inverse transform document-space anchor coordinates `(wx, wy)` into track-local `(li, lj)`.</summary>
        public static void RailLocal(double mx, double my, double rot, double offX, double offY, double wx, double wy, out double li, out double lj) {
            RotateLocal(-rot, wx - mx - offX, wy - my - offY, out li, out lj);
        }

        /// <summary>Rasterize a rotated rectangle by cell centres (half-open edges keep adjoining beds disjoint).</summary>
        public static void AngledCells(double mx, double my, double rot, double offX, double offY, int w, int d, Action<int, int> visit) {
            RailPoint(mx, my, rot, offX, offY, (w - 1) * 0.5, (d - 1) * 0.5, out double cx, out double cy);
            TrackFacing(rot, out double c, out double s);
            double rx = (Math.Abs(c) * w + Math.Abs(s) * d) * 0.5;
            double ry = (Math.Abs(s) * w + Math.Abs(c) * d) * 0.5;
            int x0 = (int)Math.Floor(cx - rx), x1 = (int)Math.Ceiling(cx + rx);
            int y0 = (int)Math.Floor(cy - ry), y1 = (int)Math.Ceiling(cy + ry);
            for (int x = x0; x <= x1; x++) {
                for (int y = y0; y <= y1; y++) {
                    double i = (x - cx) * c + (y - cy) * s + w * 0.5 + 1e-8;
                    double j = (y - cy) * c - (x - cx) * s + d * 0.5 + 1e-8;
                    if (i >= 0 && i < w && j >= 0 && j < d) visit(x, y);
                }
            }
        }

        /// <summary>Cubic S-curve in bed coordinates; zero derivative at both ends.</summary>
        public static void TurnoutAt(int w, TrackDiversion diversion, double x, out double shift, out double slope) {
            if (!diversion.HasValue) {
                shift = 0;
                slope = 0;
                return;
            }
            double lead = diversion.HasLead ? diversion.Lead : 0;
            double run = Math.Max(1.0, w - lead);
            double distance = diversion.End == 1 ? x + 0.5 : w - 0.5 - x;
            double u = Math.Max(0.0, Math.Min(1.0, (distance - lead) / run));
            shift = diversion.Across * u * u * (3.0 - 2.0 * u);
            slope = diversion.End * diversion.Across * 6.0 * u * (1.0 - u) / run;
        }

        /// <summary>True when world `(x, y, z)` lies inside a track's bed (straight, angled, or diverted).</summary>
        public static bool TrackCellAt(
            int mx, int my, int mz, int w, int d, double rot, double offX, double offY,
            TrackDiversion diversion, double x, double y, int z) {
            if (z != mz) return false;
            int depth = d < 1 ? 1 : d;
            RailLocal(mx, my, rot, offX, offY, x, y, out double i, out double j);
            if (diversion.HasValue) {
                TurnoutAt(w, diversion, i, out double shift, out double slope);
                double side = (j - shift - (depth - 1) * 0.5) / Math.Sqrt(1.0 + slope * slope);
                return i >= -0.50000001 && i < w - 0.50000001 &&
                       side >= -depth * 0.5 - 1e-8 && side < depth * 0.5 - 1e-8;
            }
            if (!IsInteger(rot)) {
                return i >= -0.50000001 && i < w - 0.50000001 &&
                       j >= -0.50000001 && j < depth - 0.50000001;
            }
            return i >= -1e-9 && i < w - 1e-9 && j >= -1e-9 && j < depth - 1e-9;
        }

        /// <summary>Enumerate every world cell covered by a track bed (straight, angled, or diverted).</summary>
        public static void TrackCells(
            int mx, int my, int mz, int w, int d, double rot, double offX, double offY,
            TrackDiversion diversion, List<AxisGridTile> outCells) {
            if (outCells == null) return;
            int depth = d < 1 ? 1 : d;
            if (diversion.HasValue) {
                double across = diversion.Across;
                RailPoint(mx, my, rot, offX, offY, 0, Math.Min(0.0, across) - depth, out double bx, out double by);
                int spanD = 3 * depth + (int)Math.Ceiling(Math.Abs(across));
                AngledCells(bx, by, rot, 0, 0, w, spanD, (u, v) => {
                    if (TrackCellAt(mx, my, mz, w, depth, rot, offX, offY, diversion, u, v, mz)) {
                        outCells.Add(new AxisGridTile(u, v, mz));
                    }
                });
                return;
            }
            if (!IsInteger(rot)) {
                AngledCells(mx, my, rot, offX, offY, w, depth, (x, y) => outCells.Add(new AxisGridTile(x, y, mz)));
                return;
            }
            for (int i = 0; i < w; i++) {
                for (int j = 0; j < depth; j++) {
                    RotateLocal(rot, i, j, out double dx, out double dy);
                    outCells.Add(new AxisGridTile(mx + (int)Math.Round(dx), my + (int)Math.Round(dy), mz));
                }
            }
        }

        /// <summary>Enumerate every world cell covered by a platform-edge screen (straight or angled).</summary>
        public static void EdgeCells(
            int mx, int my, int mz, int w, double rot, double offX, double offY,
            bool sideLeft, List<AxisGridTile> outCells) {
            if (outCells == null) return;
            double j = sideLeft ? 0.23 : -0.23;
            for (int i = 0; i < w; i++) {
                RailPoint(mx, my, rot, offX, offY, i, j, out double wx, out double wy);
                outCells.Add(new AxisGridTile((int)JsRound(wx), (int)JsRound(wy), mz));
            }
        }
    }
}
