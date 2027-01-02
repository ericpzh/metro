using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Metro.Sim;

namespace Metro.Build {
    // Plan 11, packet E - the surface model's shared rules and the paint edits.
    //
    // This file is the engine-free half of packet E (Metro.Build has no UnityEngine
    // reference):
    //
    //   * `StationFace` / `StationCellShape` / `StationCellRules` - the one port of
    //     `sim/types.ts`'s shape helpers (`wallCutMask`, `shapeOf`, `cutRectangles`,
    //     `wallShapeBounds`, `cutInnerFaces`, `triangleSlopeFace`,
    //     `halfWallInnerFace`) and of `sim/contactFinishes.ts`'s `contactFaceCovered`.
    //     E1's mesher and E3's brush both read these, so a face the mesher draws and
    //     a face the brush offers cannot disagree.
    //   * `StationFinishIds` - the custom-tint finish id (`wall.enamel#ff4242`) rules
    //     from `sim/finishes.ts` (`customFinishId`, `finishBaseId`, `finishTint`).
    //   * `StationPaintSnapshot` - the committed station as the brush reads it, built
    //     from packet A's `StationDocument`/`StationIndex` records (one set of record
    //     types for the whole loader) plus the module-derived street holes.
    //   * `StationFinishEdits` - the port of `build/model/Paint.ts`: `facePresent`,
    //     `paintFace`/`paintFaces`, `eraseFace`/`eraseFaces`, `fillSurface`, plus the
    //     drag rectangle from `app/tools/geometry/faces.ts` (`planeCells`,
    //     `faceTargets`, `dominantFace`) and the tool's press/release rules from
    //     `app/tools/PaintTool.ts`.
    //
    // The edit is returned as data (`StationPaintResult.Writes`), never applied here:
    // C# owns the committed revision (plan 11 contract), so the host validates
    // `ExpectedRevision` against its own revision, applies the writes to its document
    // and increments revision itself. `ToJson` emits the `face.paint` payload shape
    // published in the handoff.

    /// <summary>One of a cell's six faces, in the source's own names (`sim/types.ts`).</summary>
    public enum StationFace { Top = 0, Bottom = 1, N = 2, E = 3, S = 4, W = 5 }

    /// <summary>The four compass sides a half wall, thin corner or wedge hugs (`WallSide`).</summary>
    public enum StationWallSide { N = 0, E = 1, S = 2, W = 3 }

    /// <summary>Which half of the cell a  wedge is (`TriangleKind`).</summary>
    public enum StationTriangleKind { Upper = 0, Lower = 1, Plan = 2 }

    /// <summary>
    /// The shape a solid cell draws, normalized exactly as `shapeFromCutMask` /
    /// `shapeOf` do: a whole block (Full), a  panel, a  quarter, the
    /// compound `Cuts` arrangement, or a  wedge.
    /// </summary>
    public enum StationShapeKind { Full = 0, Half = 1, Corner = 2, Cuts = 3, Triangle = 4, CenterHalf = 5, CenterCorner = 6 }

    public static class StationFaces {
        public static readonly StationFace[] All = {
            StationFace.Top, StationFace.Bottom, StationFace.N, StationFace.E, StationFace.S, StationFace.W,
        };

        public static string Name(StationFace face) => face switch {
            StationFace.Top => "top",
            StationFace.Bottom => "bottom",
            StationFace.N => "n",
            StationFace.E => "e",
            StationFace.S => "s",
            StationFace.W => "w",
            _ => throw new ArgumentOutOfRangeException(nameof(face)),
        };

        public static bool TryParse(string name, out StationFace face) {
            switch (name) {
                case "top": face = StationFace.Top; return true;
                case "bottom": face = StationFace.Bottom; return true;
                case "n": face = StationFace.N; return true;
                case "e": face = StationFace.E; return true;
                case "s": face = StationFace.S; return true;
                case "w": face = StationFace.W; return true;
                default: face = StationFace.Top; return false;
            }
        }

        /// <summary>The neighbour step a face looks out on (`FACE_STEP`).</summary>
        public static void Step(StationFace face, out int dx, out int dy, out int dz) {
            switch (face) {
                case StationFace.Top: dx = 0; dy = 0; dz = 1; return;
                case StationFace.Bottom: dx = 0; dy = 0; dz = -1; return;
                case StationFace.N: dx = 0; dy = 1; dz = 0; return;
                case StationFace.S: dx = 0; dy = -1; dz = 0; return;
                case StationFace.E: dx = 1; dy = 0; dz = 0; return;
                default: dx = -1; dy = 0; dz = 0; return;
            }
        }

        /// <summary>The two in-plane axes of a face, as the four steps a flood walks (`FACE_PLANE`).</summary>
        public static void Plane(StationFace face, out int ax, out int ay, out int az, out int bx, out int by, out int bz) {
            switch (face) {
                case StationFace.Top:
                case StationFace.Bottom: ax = 1; ay = 0; az = 0; bx = 0; by = 1; bz = 0; return;
                case StationFace.E:
                case StationFace.W: ax = 0; ay = 1; az = 0; bx = 0; by = 0; bz = 1; return;
                default: ax = 1; ay = 0; az = 0; bx = 0; by = 0; bz = 1; return;
            }
        }

        /// <summary>
        /// The face a picked normal belongs to: the axis it most points along, ties
        /// going vertical then across (`render/pickCell.ts` `faceAxis`).
        /// </summary>
        public static StationFace OfNormal(float nx, float ny, float nz) {
            var ax = Math.Abs(nx);
            var ay = Math.Abs(ny);
            var az = Math.Abs(nz);
            if (az >= ax && az >= ay) return nz >= 0 ? StationFace.Top : StationFace.Bottom;
            if (ax >= ay) return nx >= 0 ? StationFace.E : StationFace.W;
            return ny >= 0 ? StationFace.N : StationFace.S;
        }

        public static StationWallSide SideOf(float nx, float ny) {
            if (Math.Abs(nx) >= Math.Abs(ny)) return nx >= 0 ? StationWallSide.E : StationWallSide.W;
            return ny >= 0 ? StationWallSide.N : StationWallSide.S;
        }

        public static StationWallSide Side(StationFace face) => face switch {
            StationFace.N => StationWallSide.N,
            StationFace.E => StationWallSide.E,
            StationFace.S => StationWallSide.S,
            StationFace.W => StationWallSide.W,
            _ => throw new ArgumentOutOfRangeException(nameof(face), "A horizontal face has no compass side"),
        };

        public static StationFace FaceOfSide(StationWallSide side) => side switch {
            StationWallSide.N => StationFace.N,
            StationWallSide.E => StationFace.E,
            StationWallSide.S => StationFace.S,
            _ => StationFace.W,
        };

        /// <summary>The side a clockwise quarter turn steps to (source `SIDE_CW`).</summary>
        public static StationWallSide Clockwise(StationWallSide side) => side switch {
            StationWallSide.N => StationWallSide.E,
            StationWallSide.E => StationWallSide.S,
            StationWallSide.S => StationWallSide.W,
            _ => StationWallSide.N,
        };
    }

    /// <summary>
    /// A cell's drawn shape. `Full` is the whole 1 m block  the source represents it
    /// as `null`, and every rule below treats `Full` exactly as that `null`.
    /// </summary>
    public readonly struct StationCellShape : IEquatable<StationCellShape> {
        public readonly StationShapeKind Kind;
        public readonly StationWallSide Side;
        public readonly int Mask;
        public readonly StationTriangleKind Triangle;

        StationCellShape(StationShapeKind kind, StationWallSide side, int mask, StationTriangleKind triangle) {
            Kind = kind; Side = side; Mask = mask; Triangle = triangle;
        }

        public static readonly StationCellShape Full = new StationCellShape(StationShapeKind.Full, StationWallSide.S, 0, StationTriangleKind.Upper);
        public static StationCellShape Half(StationWallSide side) => new StationCellShape(StationShapeKind.Half, side, 0, StationTriangleKind.Upper);
        public static StationCellShape Corner(StationWallSide side) => new StationCellShape(StationShapeKind.Corner, side, 0, StationTriangleKind.Upper);
        public static StationCellShape CenterHalf(bool yAxis) => new StationCellShape(StationShapeKind.CenterHalf, yAxis ? StationWallSide.E : StationWallSide.N, 0, StationTriangleKind.Upper);
        public static StationCellShape CenterCorner() => new StationCellShape(StationShapeKind.CenterCorner, StationWallSide.N, 0, StationTriangleKind.Upper);
        public static StationCellShape Cuts(int mask) => new StationCellShape(StationShapeKind.Cuts, StationWallSide.N, mask, StationTriangleKind.Upper);
        public static StationCellShape Wedge(StationTriangleKind triangle, StationWallSide side) => new StationCellShape(StationShapeKind.Triangle, side, 0, triangle);

        public bool IsFull => Kind == StationShapeKind.Full;
        public bool IsHalfWall => Kind == StationShapeKind.Half;
        public bool IsCenterHalfY => Kind == StationShapeKind.CenterHalf && (Side == StationWallSide.E || Side == StationWallSide.W);
        public bool IsTriangle => Kind == StationShapeKind.Triangle;

        public bool Equals(StationCellShape other) =>
            Kind == other.Kind && Side == other.Side && Mask == other.Mask && Triangle == other.Triangle;
        public override bool Equals(object obj) => obj is StationCellShape other && Equals(other);
        public override int GetHashCode() => ((int)Kind * 397) ^ ((int)Side * 31) ^ (Mask * 7) ^ (int)Triangle;
        public override string ToString() => Kind switch {
            StationShapeKind.Full => "full",
            StationShapeKind.Half => "half-wall:" + StationFaces.Name(StationFaces.FaceOfSide(Side)),
            StationShapeKind.Corner => "half-corner:" + StationFaces.Name(StationFaces.FaceOfSide(Side)),
            StationShapeKind.CenterHalf => IsCenterHalfY ? "half-wall:cy" : "half-wall:cx",
            StationShapeKind.CenterCorner => "half-corner:c",
            StationShapeKind.Cuts => "cuts:" + Mask.ToString(CultureInfo.InvariantCulture),
            _ => "tri-" + (Triangle == StationTriangleKind.Plan ? "plan" : Triangle == StationTriangleKind.Upper ? "upper" : "lower") + ":" + StationFaces.Name(StationFaces.FaceOfSide(Side)),
        };
    }

    /// <summary>A rectangle in a cell's own 1 m plan (`CutRect`).</summary>
    public readonly struct StationCutRect {
        public readonly double X0, X1, Y0, Y1;
        public StationCutRect(double x0, double x1, double y0, double y1) { X0 = x0; X1 = x1; Y0 = y0; Y1 = y1; }
    }

    /// <summary>A point in a cell's own 1 m frame (`Point` in the source).</summary>
    public readonly struct StationCellPoint {
        public readonly double X, Y, Z;
        public StationCellPoint(double x, double y, double z) { X = x; Y = y; Z = z; }
    }

    /// <summary>Pure-data projection of one ramp underside patch (<c>RampSurfacePatch</c>)
    /// used to check whether a solid neighbour's slope cut exposes a vertical wall face.</summary>
    public readonly struct StationSlopePatch {
        public readonly char Axis;
        public readonly double Lo, Hi;
        public readonly bool HasBase;
        public readonly double Base;
        public readonly double X0, X1, Y0, Y1;

        public StationSlopePatch(char axis, double lo, double hi, bool hasBase, double baseZ,
            double x0, double x1, double y0, double y1) {
            Axis = axis; Lo = lo; Hi = hi; HasBase = hasBase; Base = baseZ;
            X0 = x0; X1 = x1; Y0 = y0; Y1 = y1;
        }
    }

    /// <summary>
    /// The one port of `sim/types.ts`'s shape helpers plus
    /// `sim/contactFinishes.ts`'s geometry. Every consumer of a cell shape  the
    /// mesher, the paint brush, the contact-finish cleanup  goes through here.
    /// </summary>
    public static class StationCellRules {
        /// <summary>Optional resolver registered by <c>Metro.View</c>/<c>Metro.App</c> so
        /// <c>Metro.Persistence</c> can keep slope-exposed wall finishes during local edits
        /// without adding a persistence-to-view assembly reference.</summary>
        public static Func<IReadOnlyList<StationModuleRecord>, Dictionary<StationCellKey, StationSlopePatch[]>> SlopePatchesResolver;
        /// <summary>Optional resolver registered by <c>Metro.View</c>/<c>Metro.App</c> so
        /// <c>StationGroundFaces</c> can match <c>rampOpeningsInWindow</c> at <c>z = 0</c>
        /// without adding a build-to-view assembly reference.</summary>
        public static Func<IReadOnlyList<StationModuleRecord>, int, HashSet<StationCellKey>> RampOpeningsAtLevelResolver;
        // The four quarters, clockwise from the north-west: NW (n), NE (e), SE (s), SW (w).
        public static int CornerMask(StationWallSide side) => side switch {
            StationWallSide.N => 0b0001,
            StationWallSide.E => 0b0010,
            StationWallSide.S => 0b0100,
            _ => 0b1000,
        };

        public static int HalfMask(StationWallSide side) => side switch {
            StationWallSide.N => 0b0011,
            StationWallSide.E => 0b0110,
            StationWallSide.S => 0b1100,
            _ => 0b1001,
        };

        static int SidesIndex(string side) => side switch { "n" => 0, "e" => 1, "s" => 2, "w" => 3, _ => -1 };
        static StationWallSide SideAt(int index) => (StationWallSide)index;

        /// <summary>The mask a cell's cut tags fill (`wallCutMask`); 0 for no cut tags.</summary>
        public static int WallCutMask(IEnumerable<string> tags) {
            if (tags == null) return 0;
            var mask = 0;
            foreach (var tag in tags) {
                if (tag == null) continue;
                var at = tag.IndexOf(':');
                if (at < 0) continue;
                var family = tag.Substring(0, at);
                var index = SidesIndex(tag.Substring(at + 1));
                if (index < 0) continue;
                if (family == "half-wall") mask |= HalfMask(SideAt(index));
                else if (family == "half-corner") mask |= CornerMask(SideAt(index));
            }
            return mask;
        }

        /// <summary>`triangleOf`: the  a cell's tags name, or Full.</summary>
        public static StationCellShape TriangleOf(IEnumerable<string> tags) {
            if (tags == null) return StationCellShape.Full;
            foreach (var tag in tags) {
                if (tag == null) continue;
                var at = tag.IndexOf(':');
                if (at < 0) continue;
                var family = tag.Substring(0, at);
                if (family != "tri-upper" && family != "tri-lower" && family != "tri-plan") continue;
                var index = SidesIndex(tag.Substring(at + 1));
                if (index < 0) continue;
                return StationCellShape.Wedge(family == "tri-plan" ? StationTriangleKind.Plan : family == "tri-upper" ? StationTriangleKind.Upper : StationTriangleKind.Lower, SideAt(index));
            }
            return StationCellShape.Full;
        }

        /// <summary>`shapeFromCutMask`: normalize a quarter mask to its simplest piece.</summary>
        public static StationCellShape ShapeFromCutMask(int mask) {
            if (mask == 0 || mask == 0b1111) return StationCellShape.Full;
            if (mask == HalfMask(StationWallSide.N)) return StationCellShape.Half(StationWallSide.N);
            if (mask == HalfMask(StationWallSide.E)) return StationCellShape.Half(StationWallSide.E);
            if (mask == HalfMask(StationWallSide.S)) return StationCellShape.Half(StationWallSide.S);
            if (mask == HalfMask(StationWallSide.W)) return StationCellShape.Half(StationWallSide.W);
            if ((mask & (mask - 1)) == 0) {
                if (mask == CornerMask(StationWallSide.N)) return StationCellShape.Corner(StationWallSide.N);
                if (mask == CornerMask(StationWallSide.E)) return StationCellShape.Corner(StationWallSide.E);
                if (mask == CornerMask(StationWallSide.S)) return StationCellShape.Corner(StationWallSide.S);
                return StationCellShape.Corner(StationWallSide.W);
            }
            return StationCellShape.Cuts(mask);
        }

        /// <summary>`centerWallOf`: centered thin wall (`half-wall:cx`/`cy`) or centered corner (`half-corner:c`), or Full.</summary>
        public static StationCellShape CenterWallOf(IEnumerable<string> tags) {
            if (tags == null) return StationCellShape.Full;
            foreach (var tag in tags) {
                if (tag == "half-wall:cx") return StationCellShape.CenterHalf(false);
                if (tag == "half-wall:cy") return StationCellShape.CenterHalf(true);
                if (tag == "half-corner:c") return StationCellShape.CenterCorner();
            }
            return StationCellShape.Full;
        }

        /// <summary>`shapeOf`: the cut shape of a block, Full when it fills its cell.</summary>
        public static StationCellShape ShapeOf(IEnumerable<string> tags) {
            var mask = WallCutMask(tags);
            if (mask != 0) return ShapeFromCutMask(mask);
            var center = CenterWallOf(tags);
            if (!center.IsFull) return center;
            return TriangleOf(tags);
        }

        /// <summary>A mask as whole quarter rows, north then south (`cutRectangles`).</summary>
        public static List<StationCutRect> CutRectangles(int mask) {
            var result = new List<StationCutRect>(2);
            var north = mask & HalfMask(StationWallSide.N);
            if (north != 0) {
                var x0 = (north & CornerMask(StationWallSide.N)) != 0 ? 0d : 0.5d;
                var x1 = (north & CornerMask(StationWallSide.E)) != 0 ? 1d : 0.5d;
                result.Add(new StationCutRect(x0, x1, 0.5, 1));
            }
            var south = mask & HalfMask(StationWallSide.S);
            if (south != 0) {
                var x0 = (south & CornerMask(StationWallSide.W)) != 0 ? 0d : 0.5d;
                var x1 = (south & CornerMask(StationWallSide.S)) != 0 ? 1d : 0.5d;
                result.Add(new StationCutRect(x0, x1, 0, 0.5));
            }
            return result;
        }

        /// <summary>The horizontal bounds a cut piece keeps (`wallShapeBounds`); full cell for Full.</summary>
        public static StationCutRect Bounds(StationCellShape shape) {
            if (shape.IsFull) return new StationCutRect(0, 1, 0, 1);
            if (shape.Kind == StationShapeKind.CenterHalf) {
                return shape.IsCenterHalfY
                    ? new StationCutRect(0.25, 0.75, 0, 1)
                    : new StationCutRect(0, 1, 0.25, 0.75);
            }
            if (shape.Kind == StationShapeKind.CenterCorner) {
                return new StationCutRect(0.25, 0.75, 0.25, 0.75);
            }
            if (shape.Kind == StationShapeKind.Half) {
                return new StationCutRect(
                    shape.Side == StationWallSide.E ? 0.5 : 0,
                    shape.Side == StationWallSide.W ? 0.5 : 1,
                    shape.Side == StationWallSide.N ? 0.5 : 0,
                    shape.Side == StationWallSide.S ? 0.5 : 1);
            }
            if (shape.Kind == StationShapeKind.Corner) {
                var east = shape.Side == StationWallSide.E || shape.Side == StationWallSide.S;
                var north = shape.Side == StationWallSide.N || shape.Side == StationWallSide.E;
                return new StationCutRect(east ? 0.5 : 0, east ? 1 : 0.5, north ? 0.5 : 0, north ? 1 : 0.5);
            }
            if (shape.Kind == StationShapeKind.Triangle) return new StationCutRect(0, 1, 0, 1);
            var rects = CutRectangles(shape.Mask);
            var x0 = double.MaxValue; var x1 = double.MinValue; var y0 = double.MaxValue; var y1 = double.MinValue;
            foreach (var rect in rects) {
                x0 = Math.Min(x0, rect.X0); x1 = Math.Max(x1, rect.X1);
                y0 = Math.Min(y0, rect.Y0); y1 = Math.Max(y1, rect.Y1);
            }
            return new StationCutRect(x0, x1, y0, y1);
        }

        /// <summary>Whether a convex piece contains a point in its own unit cell (`contains`).</summary>
        public static bool Contains(StationCellShape shape, StationCellPoint point) {
            if (shape.IsFull) return true;
            if (shape.Kind == StationShapeKind.Triangle) {
                var height = shape.Side == StationWallSide.N ? point.Y
                    : shape.Side == StationWallSide.S ? 1 - point.Y
                    : shape.Side == StationWallSide.E ? point.X
                    : 1 - point.X;
                if (shape.Triangle == StationTriangleKind.Plan) {
                    var (cx, cy) = PlanTriangleCorner(shape.Side);
                    return Math.Abs(point.X - cx) + Math.Abs(point.Y - cy) <= 1;
                }
                return shape.Triangle == StationTriangleKind.Upper ? point.Z <= height : point.Z >= 1 - height;
            }
            if (shape.Kind == StationShapeKind.Cuts) {
                const double eps = 1e-9;
                if (point.Z < -eps || point.Z > 1 + eps || point.X < -eps || point.X > 1 + eps || point.Y < -eps || point.Y > 1 + eps) return false;
                var quarter = point.Y >= 0.5
                    ? (point.X >= 0.5 ? CornerMask(StationWallSide.E) : CornerMask(StationWallSide.N))
                    : (point.X >= 0.5 ? CornerMask(StationWallSide.S) : CornerMask(StationWallSide.W));
                return (shape.Mask & quarter) != 0;
            }
            var bounds = Bounds(shape);
            return point.X >= bounds.X0 && point.X <= bounds.X1 && point.Y >= bounds.Y0 && point.Y <= bounds.Y1;
        }

        /// <summary>The directions a cut mask looks into its own empty quarter (`cutInnerFaces`).</summary>
        public static List<StationFace> CutInnerFaces(int mask) {
            var result = new List<StationFace>(2);
            int n = CornerMask(StationWallSide.N), e = CornerMask(StationWallSide.E);
            int s = CornerMask(StationWallSide.S), w = CornerMask(StationWallSide.W);
            if (((mask & n) != 0 && (mask & e) == 0) || ((mask & w) != 0 && (mask & s) == 0)) result.Add(StationFace.E);
            if (((mask & e) != 0 && (mask & n) == 0) || ((mask & s) != 0 && (mask & w) == 0)) result.Add(StationFace.W);
            if (((mask & w) != 0 && (mask & n) == 0) || ((mask & s) != 0 && (mask & e) == 0)) result.Add(StationFace.N);
            if (((mask & n) != 0 && (mask & w) == 0) || ((mask & e) != 0 && (mask & s) == 0)) result.Add(StationFace.S);
            return result;
        }

        public static (int X, int Y) PlanTriangleCorner(StationWallSide side) =>
            (side == StationWallSide.E || side == StationWallSide.S ? 1 : 0,
             side == StationWallSide.N || side == StationWallSide.E ? 1 : 0);

        /// <summary>The finish slot for the wedge's diagonal face.</summary>
        public static StationFace TriangleSlopeFace(StationTriangleKind kind, StationWallSide side) => kind switch {
            StationTriangleKind.Upper => StationFace.Top,
            StationTriangleKind.Lower => StationFace.Bottom,
            _ => PlanTriangleCorner(side).X == 1 ? StationFace.W : StationFace.E,
        };

        /// <summary>The face a 's panel turns into its own clear half (`halfWallInnerFace`).</summary>
        public static StationWallSide HalfWallInnerFace(StationWallSide side) => side switch {
            StationWallSide.N => StationWallSide.S,
            StationWallSide.S => StationWallSide.N,
            StationWallSide.E => StationWallSide.W,
            _ => StationWallSide.E,
        };

        /// <summary>How far `face` is inset inside its own cell (`0`, `0.25`, or `0.5`).</summary>
        public static double InnerFaceInset(StationCellShape shape, StationFace face) {
            if (shape.IsFull || face == StationFace.Top || face == StationFace.Bottom) return 0d;
            if (shape.Kind == StationShapeKind.CenterHalf) {
                return (shape.IsCenterHalfY ? (face == StationFace.E || face == StationFace.W) : (face == StationFace.N || face == StationFace.S)) ? 0.25 : 0d;
            }
            if (shape.Kind == StationShapeKind.CenterCorner) return 0.25;
            if (shape.Kind == StationShapeKind.Corner) {
                var eastWest = shape.Side == StationWallSide.N || shape.Side == StationWallSide.W ? StationFace.E : StationFace.W;
                var northSouth = shape.Side == StationWallSide.N || shape.Side == StationWallSide.E ? StationFace.S : StationFace.N;
                return (face == eastWest || face == northSouth) ? 0.5 : 0d;
            }
            if (shape.Kind == StationShapeKind.Cuts) return CutInnerFaces(shape.Mask).Contains(face) ? 0.5 : 0d;
            if (shape.IsHalfWall && HalfWallInnerFace(shape.Side) == StationFaces.Side(face)) return 0.5;
            return 0d;
        }

        /// <summary>Whether a tag list makes the cell a wall for every wall rule (`isWallBlock`).</summary>
        public static bool IsWallBlock(IEnumerable<string> tags) {
            if (tags == null) return false;
            foreach (var tag in tags) {
                if (tag == null) continue;
                if (tag == "wall" || tag == "auto-wall" || tag.StartsWith("tunnel-shell:", StringComparison.Ordinal)) return true;
                if (tag.StartsWith("half-wall:", StringComparison.Ordinal) ||
                    tag.StartsWith("tri-upper:", StringComparison.Ordinal) ||
                    tag.StartsWith("tri-lower:", StringComparison.Ordinal) ||
                    tag.StartsWith("tri-plan:", StringComparison.Ordinal)) return true;
            }
            return false;
        }

        static void PushPoints(List<StationCellPoint> points, double x0, double x1, double y0, double y1, double z0, double z1) {
            foreach (var x in new[] { x0, x1 })
                foreach (var y in new[] { y0, y1 })
                    foreach (var z in new[] { z0, z1 })
                        points.Add(new StationCellPoint(x, y, z));
        }

        /// <summary>
        /// The vertices of a piece's actual face on the cell boundary; empty when the
        /// shape's own face is inset or is a wedge's always-drawn slope (`boundaryFace`).
        /// </summary>
        public static List<StationCellPoint> BoundaryFace(StationCellShape shape, StationFace face) {
            var points = new List<StationCellPoint>(8);
            if (shape.IsTriangle && TriangleSlopeFace(shape.Triangle, shape.Side) == face) return points;
            if (shape.Kind == StationShapeKind.Cuts) {
                foreach (var rect in CutRectangles(shape.Mask)) {
                    if (face == StationFace.Top || face == StationFace.Bottom) {
                        var z = face == StationFace.Top ? 1d : 0d;
                        PushPoints(points, rect.X0, rect.X1, rect.Y0, rect.Y1, z, z);
                    } else if (face == StationFace.N && rect.Y1 == 1) PushPoints(points, rect.X0, rect.X1, 1, 1, 0, 1);
                    else if (face == StationFace.S && rect.Y0 == 0) PushPoints(points, rect.X0, rect.X1, 0, 0, 0, 1);
                    else if (face == StationFace.E && rect.X1 == 1) PushPoints(points, 1, 1, rect.Y0, rect.Y1, 0, 1);
                    else if (face == StationFace.W && rect.X0 == 0) PushPoints(points, 0, 0, rect.Y0, rect.Y1, 0, 1);
                }
                return points;
            }
            var bounds = Bounds(shape);
            if ((face == StationFace.E && bounds.X1 < 1) || (face == StationFace.W && bounds.X0 > 0) ||
                (face == StationFace.N && bounds.Y1 < 1) || (face == StationFace.S && bounds.Y0 > 0)) return points;
            var xs = face == StationFace.E ? new[] { 1d } : face == StationFace.W ? new[] { 0d } : new[] { bounds.X0, bounds.X1 };
            var ys = face == StationFace.N ? new[] { 1d } : face == StationFace.S ? new[] { 0d } : new[] { bounds.Y0, bounds.Y1 };
            var zs = face == StationFace.Top ? new[] { 1d } : face == StationFace.Bottom ? new[] { 0d } : new[] { 0d, 1d };
            foreach (var x in xs)
                foreach (var y in ys)
                    foreach (var z in zs) {
                        var point = new StationCellPoint(x, y, z);
                        if (Contains(shape, point)) points.Add(point);
                    }
            // A wedge's zero-area edge is not a paintable face.
            if (points.Count < 3) points.Clear();
            return points;
        }

        /// <summary>
        /// Whether a ramp underside cut lowers any part of the shared vertical boundary
        /// edge below full cell height (<c>&lt; 1 - 1e-8</c>), exposing the adjacent wall
        /// face on the <paramref name="face"/> side of the neighbouring cell.
        /// </summary>
        public static bool SlopePatchesExposeFace(
            IReadOnlyList<StationSlopePatch> patches,
            StationFace face,
            double span0 = 0,
            double span1 = 1) {
            if (patches == null || patches.Count == 0 || span1 <= span0 + 1e-9) return false;
            if (face == StationFace.Top || face == StationFace.Bottom) return false;
            const double eps = 1e-8;
            bool alongX = face == StationFace.N || face == StationFace.S;
            for (int i = 0; i < patches.Count; i++) {
                var p = patches[i];
                double loT, hiT, fixedX = 0, fixedY = 0;
                if (face == StationFace.N) {
                    if (p.Y0 > eps || p.Y1 < -eps) continue;
                    fixedY = 0;
                    loT = Math.Max(span0, p.X0);
                    hiT = Math.Min(span1, p.X1);
                } else if (face == StationFace.S) {
                    if (p.Y1 < 1 - eps || p.Y0 > 1 + eps) continue;
                    fixedY = 1;
                    loT = Math.Max(span0, p.X0);
                    hiT = Math.Min(span1, p.X1);
                } else if (face == StationFace.E) {
                    if (p.X0 > eps || p.X1 < -eps) continue;
                    fixedX = 0;
                    loT = Math.Max(span0, p.Y0);
                    hiT = Math.Min(span1, p.Y1);
                } else {
                    if (p.X1 < 1 - eps || p.X0 > 1 + eps) continue;
                    fixedX = 1;
                    loT = Math.Max(span0, p.Y0);
                    hiT = Math.Min(span1, p.Y1);
                }
                if (hiT <= loT + 1e-9) continue;
                var h0 = p.Lo + (p.Hi - p.Lo) * (p.Axis == 'x' ? (alongX ? loT : fixedX) : (alongX ? fixedY : loT));
                var h1 = p.Lo + (p.Hi - p.Lo) * (p.Axis == 'x' ? (alongX ? hiT : fixedX) : (alongX ? fixedY : hiT));
                var minH = Math.Min(h0, h1);
                if (p.HasBase) minH = Math.Max(p.Base, minH);
                if (minH < 1 - eps) return true;
            }
            return false;
        }

        /// <summary>
        /// Whether a slope-cut neighbour lowers the shared vertical boundary edge of
        /// <paramref name="shape"/> below full height (<c>&lt; 1 - 1e-8</c>).
        /// </summary>
        public static bool SlopeCutExposesBoundary(
            StationCellShape shape,
            StationFace face,
            IReadOnlyList<StationSlopePatch> neighbourPatches) {
            if (face == StationFace.Top || face == StationFace.Bottom || neighbourPatches == null || neighbourPatches.Count == 0)
                return false;
            if (shape.IsFull) return SlopePatchesExposeFace(neighbourPatches, face, 0, 1);
            var points = BoundaryFace(shape, face);
            if (points.Count == 0) return false;
            bool alongX = face == StationFace.N || face == StationFace.S;
            double minT = double.MaxValue, maxT = double.MinValue;
            for (int i = 0; i < points.Count; i++) {
                var t = alongX ? points[i].X : points[i].Y;
                if (t < minT) minT = t;
                if (t > maxT) maxT = t;
            }
            return SlopePatchesExposeFace(neighbourPatches, face, minT, maxT);
        }

        /// <summary>
        /// Whether the neighbour fully covers the boundary face (`contactFaceCovered`).
        /// A compound cut may paint an inner half-cell face in the same slot as its
        /// boundary face, and that surface is never covered, so the slot survives.
        /// </summary>
        public static bool ContactFaceCovered(StationCellShape shape, StationCellShape neighbour, StationFace face) =>
            ContactFaceCovered(shape, neighbour, face, null);

        public static bool ContactFaceCovered(StationCellShape shape, StationCellShape neighbour, StationFace face,
            IReadOnlyList<StationSlopePatch> neighbourSlopePatches) {
            if (shape.Kind == StationShapeKind.Cuts && CutInnerFaces(shape.Mask).Contains(face)) return false;
            if (neighbourSlopePatches != null && SlopeCutExposesBoundary(shape, face, neighbourSlopePatches)) return false;
            StationFaces.Step(face, out var dx, out var dy, out var dz);
            var points = BoundaryFace(shape, face);
            if (points.Count == 0) return false;
            foreach (var point in points) {
                if (!Contains(neighbour, new StationCellPoint(point.X - dx, point.Y - dy, point.Z - dz))) return false;
            }
            return true;
        }
    }

    /// <summary>
    /// Custom-tint finish ids: `wall.enamel#ff4242` (`sim/finishes.ts`). The base id
    /// decides family, speed and look; the suffix only supplies the colour, so the
    /// per-face finish stays a plain string and the save needs no migration.
    /// </summary>
    public static class StationFinishIds {
        public const string DefaultMaterial = "floor.concrete";
        public const char TintSeparator = '#';

        public static string BaseId(string id) {
            if (string.IsNullOrEmpty(id)) return id;
            var at = id.IndexOf(TintSeparator);
            return at < 0 ? id : id.Substring(0, at);
        }

        /// <summary>The colour packed into a finish id, or -1 for a stock finish.</summary>
        public static int Tint(string id) {
            if (string.IsNullOrEmpty(id)) return -1;
            var at = id.IndexOf(TintSeparator);
            if (at < 0) return -1;
            var hex = id.Substring(at + 1);
            if (hex.Length == 0 || hex.Length > 8) return -1;
            if (!int.TryParse(hex, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var value)) return -1;
            return value & 0xFFFFFF;
        }

        public static bool IsCustom(string id) => Tint(id) >= 0;

        /// <summary>`customFinishId`: the base id wearing a colour, lowercase six hex digits.</summary>
        public static string Custom(string baseId, int rgb) =>
            BaseId(baseId) + TintSeparator + (rgb & 0xFFFFFF).ToString("x6", CultureInfo.InvariantCulture);

        public static string Hex(int rgb) => (rgb & 0xFFFFFF).ToString("x6", CultureInfo.InvariantCulture);

        public static bool TryParseHex(string hex, out int rgb) {
            rgb = 0;
            if (string.IsNullOrEmpty(hex)) return false;
            var text = hex[0] == TintSeparator ? hex.Substring(1) : hex;
            return int.TryParse(text, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out rgb) && (rgb & ~0xFFFFFF) == 0;
        }
    }

    /// <summary>One painted material on one cell. `Finish == null` erases the override.</summary>
    public readonly struct StationFaceWrite {
        public readonly int X, Y, Z;
        public readonly StationFace Face;
        public readonly string Finish;
        /// <summary>No explicit document record existed; the host must create the cell.</summary>
        public readonly bool Materialise;
        /// <summary>Zone the materialised record carries (`outside` for a painted street underside).</summary>
        public readonly string Zone;
        /// <summary>Tags the materialised record carries (`painted-ground`).</summary>
        public readonly string[] Tags;

        public StationFaceWrite(int x, int y, int z, StationFace face, string finish, bool materialise = false, string zone = null, string[] tags = null) {
            X = x; Y = y; Z = z; Face = face; Finish = finish; Materialise = materialise; Zone = zone; Tags = tags ?? Array.Empty<string>();
        }

        public StationCellKey Cell => new StationCellKey(X, Y, Z);
        public bool IsErase => Finish == null;
    }

    /// <summary>
    /// The committed station as the brush reads it, projected from packet A's
    /// <see cref="StationDocument"/> (one record type for the whole loader). Build it
    /// with <see cref="FromDocument"/> or <see cref="FromIndex"/>; the host supplies
    /// the module-derived street holes (ramp corridors, exit floors, bored tracks)
    /// because those are derived from the module list, not from the cell records.
    /// </summary>
    public sealed class StationPaintSnapshot {
        /// <summary>The street storey: the one plane the document stores inverted.</summary>
        public const int GroundZ = 0;

        public List<StationCellRecord> Cells = new List<StationCellRecord>();
        /// <summary>Explicit `fill != solid` records: a dug hole is not a surface.</summary>
        public HashSet<StationCellKey> Voids = new HashSet<StationCellKey>();
        /// <summary>Module-derived street holes (a ramp corridor, an exit floor, a bored track).</summary>
        public HashSet<StationCellKey> GroundHoles = new HashSet<StationCellKey>();
        /// <summary>Whether absent coordinates at <see cref="GroundLevel"/> are solid street.</summary>
        public bool VirtualGround = true;
        public int GroundLevel = GroundZ;
        public int LevelBase;
        public int StoreyHeight = 5;
        public IReadOnlyList<StationFloorDef> Floors;
        /// <summary>The committed document revision the snapshot was built at, or -1.</summary>
        public int Revision = -1;

        readonly Dictionary<StationCellKey, StationCellRecord> byKey = new Dictionary<StationCellKey, StationCellRecord>();
        readonly Dictionary<StationCellKey, int> slotByKey = new Dictionary<StationCellKey, int>();
        readonly Dictionary<StationCellKey, StationCellShape> shapes = new Dictionary<StationCellKey, StationCellShape>();
        readonly HashSet<StationCellKey> suspendedCeilings = new HashSet<StationCellKey>();
        StationPlanIndex planIndex;
        bool planIndexBuilt;
        Dictionary<StationCellKey, StationSlopePatch[]> slopePatches;
        HashSet<StationCellKey> stairCutCells;
        Dictionary<StationCellKey, int> partitions;
        /// <summary>Derived oriented <c>top</c> and <c>bottom</c> tilings on the native 0° <c>z = 0</c> ground plane.</summary>
        public StationGroundFaceField GroundFaceField;
        /// <summary>Authored finish overrides for derived oriented <c>z = 0</c> ground-face tiles.</summary>
        public readonly Dictionary<StationGroundFaceKey, string> GroundFaceFinishes = new Dictionary<StationGroundFaceKey, string>();
        internal IEnumerable<StationCellKey> SuspendedCeilingKeys => suspendedCeilings;
        public bool IsSuspendedCeiling(StationCellKey key) => suspendedCeilings.Contains(key);
        public StationPlanIndex PlanIndex {
            get {
                if (!planIndexBuilt) {
                    planIndexBuilt = true;
                    planIndex = StationPlanIndex.Build(Cells);
                }
                return planIndex;
            }
        }
        internal int PartitionFlagsAt(StationCellKey key) =>
            partitions != null && partitions.TryGetValue(key, out var flags) ? flags : 0;
        internal bool HasPartitions => partitions != null && partitions.Count > 0;

        internal void RebuildPartitions(IReadOnlyList<StationModuleRecord> modules) {
            partitions = StationFinishEdits.BuildPartitionMap(modules);
        }

        /// <summary>Attach derived ramp underside slope patches (from <c>StationRampOpenings</c>)
        /// so <see cref="StationFinishEdits"/> exposes vertical wall faces beside stairs and escalators.</summary>
        public StationPaintSnapshot SetSlopePatches(Dictionary<StationCellKey, StationSlopePatch[]> patches) {
            slopePatches = patches != null && patches.Count > 0 ? patches : null;
            return this;
        }

        /// <summary>Attach stair-owned slope-cut cells (<c>cut.NoFill</c>) so horizontal floor
        /// floods never paint the sloped ground belonging to a staircase.</summary>
        public StationPaintSnapshot SetStairCutCells(HashSet<StationCellKey> cells) {
            stairCutCells = cells != null && cells.Count > 0 ? cells : null;
            return this;
        }

        public bool IsStairCutCell(StationCellKey key) => stairCutCells != null && stairCutCells.Contains(key);

        public StationSlopePatch[] SlopePatchesAt(StationCellKey key) =>
            slopePatches != null && slopePatches.TryGetValue(key, out var patches) ? patches : null;

        /// <summary>Index the cells by key. Call after the fields are set.</summary>
        public StationPaintSnapshot Index() {
            byKey.Clear();
            slotByKey.Clear();
            shapes.Clear();
            suspendedCeilings.Clear();
            planIndex = null;
            planIndexBuilt = false;
            for (int i = 0; i < Cells.Count; i++) {
                var cell = Cells[i];
                var key = cell.Key;
                byKey[key] = cell;
                slotByKey[key] = i;
                shapes[key] = StationCellRules.ShapeOf(cell.Tags);
                if (!cell.IsSolid) Voids.Add(key);
                else if (cell.HasTag("suspended-ceiling")) suspendedCeilings.Add(key);
            }
            return this;
        }

        public StationPaintSnapshot Add(StationCellRecord cell) {
            planIndex = null;
            planIndexBuilt = false;
            var key = cell.Key;
            if (slotByKey.TryGetValue(key, out int existingSlot)) {
                Cells[existingSlot] = cell;
            } else {
                slotByKey[key] = Cells.Count;
                Cells.Add(cell);
            }
            byKey[key] = cell;
            shapes[key] = StationCellRules.ShapeOf(cell.Tags);
            if (!cell.IsSolid) {
                Voids.Add(key);
                suspendedCeilings.Remove(key);
            } else {
                Voids.Remove(key);
                if (cell.HasTag("suspended-ceiling")) suspendedCeilings.Add(key);
                else suspendedCeilings.Remove(key);
            }
            return this;
        }

        void RemoveRecord(StationCellKey key) {
            planIndex = null;
            planIndexBuilt = false;
            if (slotByKey.TryGetValue(key, out int slot)) {
                int last = Cells.Count - 1;
                if (slot != last) {
                    var tail = Cells[last];
                    Cells[slot] = tail;
                    slotByKey[tail.Key] = slot;
                }
                Cells.RemoveAt(last);
                slotByKey.Remove(key);
            }
            byKey.Remove(key);
            shapes.Remove(key);
            Voids.Remove(key);
            suspendedCeilings.Remove(key);
        }

        /// <summary>Advance this paint snapshot across a committed local delta in O(|delta|).</summary>
        public void ApplyLocalDelta(StationDocument nextDoc, StationIndexDelta delta,
            HashSet<StationCellKey> nextGroundHoles, bool hasGroundWindow, int gx0, int gx1, int gy0, int gy1, int revision = -1,
            StationIndex nextIndex = null) {
            if (nextDoc != null) {
                LevelBase = nextDoc.LevelBase;
                StoreyHeight = nextDoc.StoreyHeight;
                Floors = nextDoc.Floors;
                RebuildPartitions(nextDoc.Modules);
            }
            Revision = revision;
            if (delta != null) {
                for (int i = 0; i < delta.RemovedCells.Count; i++) RemoveRecord(delta.RemovedCells[i]);
                for (int i = 0; i < delta.ChangedCells.Count; i++) Add(delta.ChangedCells[i]);
                for (int i = 0; i < delta.RemovedGroundFaces.Count; i++) GroundFaceFinishes.Remove(delta.RemovedGroundFaces[i]);
                for (int i = 0; i < delta.ChangedGroundFaces.Count; i++) {
                    var rec = delta.ChangedGroundFaces[i];
                    if (rec.Key.IsValid && !string.IsNullOrEmpty(rec.Finish)) GroundFaceFinishes[rec.Key] = rec.Finish;
                }
            } else if (nextDoc != null) {
                SyncGroundFaceFinishes(nextDoc.GroundFaces);
            }
            if (VirtualGround) {
                if (nextIndex != null) GroundFaceField = nextIndex.GroundFaceField;
                else if (nextDoc != null) GroundFaceField = new StationIndex(nextDoc).GroundFaceField;
            } else {
                GroundFaceField = null;
            }
            if (nextGroundHoles != null) {
                GroundHoles.Clear();
                foreach (var hole in nextGroundHoles) GroundHoles.Add(hole);
            }
            HasGroundWindow = hasGroundWindow;
            GroundX0 = gx0;
            GroundX1 = gx1;
            GroundY0 = gy0;
            GroundY1 = gy1;
        }

        /// <summary>Test/host convenience: one cell from raw fields (tags + face finishes).</summary>
        public StationPaintSnapshot Add(int x, int y, int z, bool solid, string[] tags = null,
            IReadOnlyDictionary<string, string> finish = null, string zone = null) {
            return Add(new StationCellRecord(x, y, z, "full", solid ? "solid" : "void", zone, tags, finish, null, null));
        }

        void SyncGroundFaceFinishes(IReadOnlyList<StationGroundFaceRecord> records) {
            GroundFaceFinishes.Clear();
            if (records == null) return;
            for (int i = 0; i < records.Count; i++) {
                var rec = records[i];
                if (rec.Key.IsValid && !string.IsNullOrEmpty(rec.Finish)) GroundFaceFinishes[rec.Key] = rec.Finish;
            }
        }

        /// <summary>Project a read-only document into the brush's view of it.</summary>
        public static StationPaintSnapshot FromDocument(StationDocument document, IEnumerable<StationCellKey> groundHoles = null, int revision = -1, int groundMargin = 16) {
            if (document == null) throw new ArgumentNullException(nameof(document));
            var snapshot = new StationPaintSnapshot {
                LevelBase = document.LevelBase,
                StoreyHeight = document.StoreyHeight,
                Floors = document.Floors,
                Revision = revision,
            };
            snapshot.Cells.AddRange(document.Cells);
            if (groundHoles != null) foreach (var hole in groundHoles) snapshot.GroundHoles.Add(hole);
            snapshot.Index();
            snapshot.RebuildPartitions(document.Modules);
            snapshot.SyncGroundFaceFinishes(document.GroundFaces);
            if (snapshot.VirtualGround) {
                var idx = new StationIndex(document);
                idx.GetPaddedGroundWindow(groundMargin, out int gx0, out int gy0, out int gx1, out int gy1);
                snapshot.HasGroundWindow = true;
                snapshot.GroundX0 = gx0;
                snapshot.GroundX1 = gx1;
                snapshot.GroundY0 = gy0;
                snapshot.GroundY1 = gy1;
                snapshot.GroundFaceField = idx.GroundFaceField;
            } else {
                snapshot.HasGroundWindow = false;
            }
            return snapshot;
        }

        /// <summary>Project an index into the brush's view of it (same cells, O(1) ground window).</summary>
        public static StationPaintSnapshot FromIndex(StationIndex index, IEnumerable<StationCellKey> groundHoles = null, int revision = -1, int groundMargin = 16) {
            if (index == null) throw new ArgumentNullException(nameof(index));
            var document = index.Document;
            var snapshot = new StationPaintSnapshot {
                LevelBase = document.LevelBase,
                StoreyHeight = document.StoreyHeight,
                Floors = document.Floors,
                Revision = revision,
            };
            snapshot.Cells.AddRange(document.Cells);
            if (groundHoles != null) foreach (var hole in groundHoles) snapshot.GroundHoles.Add(hole);
            snapshot.Index();
            snapshot.RebuildPartitions(document.Modules);
            snapshot.SyncGroundFaceFinishes(document.GroundFaces);
            if (snapshot.VirtualGround) {
                index.GetPaddedGroundWindow(groundMargin, out int gx0, out int gy0, out int gx1, out int gy1);
                snapshot.HasGroundWindow = true;
                snapshot.GroundX0 = gx0;
                snapshot.GroundX1 = gx1;
                snapshot.GroundY0 = gy0;
                snapshot.GroundY1 = gy1;
                snapshot.GroundFaceField = index.GroundFaceField;
            } else {
                snapshot.HasGroundWindow = false;
            }
            return snapshot;
        }

        public StationCellRecord Find(StationCellKey key) => byKey.TryGetValue(key, out var cell) ? cell : null;

        public StationCellRecord Find(int x, int y, int z) => Find(new StationCellKey(x, y, z));

        /// <summary>An explicit solid record at the coordinate.</summary>
        public bool HasExplicitSolid(StationCellKey key) => byKey.TryGetValue(key, out var cell) && cell.IsSolid;

        /// <summary>
        /// The plan window the generated street materialises (`withGround`'s
        /// content + `GROUND_MARGIN`). Point queries (`solidAt`) treat the whole
        /// `GroundLevel` plane as street; the **surface** the brush and the mesher draw
        /// is only this window, exactly as the source's effective cell list is.
        /// </summary>
        public bool HasGroundWindow;
        public int GroundX0, GroundX1, GroundY0, GroundY1;

        /// <summary>Materialise the street window around the station's own content.</summary>
        public StationPaintSnapshot BuildGroundWindow(int margin) {
            if (!VirtualGround) { HasGroundWindow = false; return this; }
            var minX = int.MaxValue; var maxX = int.MinValue; var minY = int.MaxValue; var maxY = int.MinValue;
            var pMinX = int.MaxValue; var pMaxX = int.MinValue; var pMinY = int.MaxValue; var pMaxY = int.MinValue;
            foreach (var cell in Cells) {
                if (cell.Z == GroundLevel && cell.IsSolid && cell.HasTag("painted-ground")) {
                    if (cell.X < pMinX) pMinX = cell.X; if (cell.X > pMaxX) pMaxX = cell.X;
                    if (cell.Y < pMinY) pMinY = cell.Y; if (cell.Y > pMaxY) pMaxY = cell.Y;
                } else {
                    if (cell.X < minX) minX = cell.X; if (cell.X > maxX) maxX = cell.X;
                    if (cell.Y < minY) minY = cell.Y; if (cell.Y > maxY) maxY = cell.Y;
                }
            }
            foreach (var key in Voids) {
                if (key.X < minX) minX = key.X; if (key.X > maxX) maxX = key.X;
                if (key.Y < minY) minY = key.Y; if (key.Y > maxY) maxY = key.Y;
            }
            if (minX == int.MaxValue) { minX = maxX = 0; minY = maxY = 0; }
            GroundX0 = minX - margin; GroundX1 = maxX + margin;
            GroundY0 = minY - margin; GroundY1 = maxY + margin;
            if (pMinX != int.MaxValue) {
                if (pMinX < GroundX0) GroundX0 = pMinX;
                if (pMaxX > GroundX1) GroundX1 = pMaxX;
                if (pMinY < GroundY0) GroundY0 = pMinY;
                if (pMaxY > GroundY1) GroundY1 = pMaxY;
            }
            HasGroundWindow = true;
            return this;
        }

        /// <summary>A generated street cell: no explicit record, above a hole-free plane.</summary>
        public bool IsVirtualGround(StationCellKey key) =>
            VirtualGround && key.Z == GroundLevel && !byKey.ContainsKey(key) && !Voids.Contains(key) && !GroundHoles.Contains(key);

        /// <summary>Whether the generated street actually draws a surface at this cell.</summary>
        public bool IsGroundSurface(StationCellKey key) =>
            IsVirtualGround(key) && (!HasGroundWindow ||
                (key.X >= GroundX0 && key.X <= GroundX1 && key.Y >= GroundY0 && key.Y <= GroundY1));

        /// <summary>`solidAt`: an explicit solid, or the virtual street.</summary>
        public bool SolidAt(StationCellKey key) => HasExplicitSolid(key) || IsVirtualGround(key);

        /// <summary>`occupied`: the virtual street still occludes a face (`index.ground`).</summary>
        public bool OccupiedAt(StationCellKey key) => SolidAt(key);

        /// <summary>The shape of the cell at a key; Full for the street and for plain blocks.</summary>
        public StationCellShape ShapeAt(StationCellKey key) => shapes.TryGetValue(key, out var shape) ? shape : StationCellShape.Full;

        /// <summary>The finish a face currently wears, including the family default.</summary>
        public string FinishOf(StationCellKey key, StationFace face) {
            var cell = Find(key);
            if (cell != null) {
                var name = StationFaces.Name(face);
                if (cell.Finish.TryGetValue(name, out var value) && !string.IsNullOrEmpty(value)) return value;
            }
            return StationFinishIds.DefaultMaterial;
        }

        /// <summary>The finish a derived oriented <c>z = 0</c> ground-face tile currently wears (including legacy 0° inheritance).</summary>
        public string GroundFaceFinishOf(StationGroundFaceKey key) {
            if (!key.IsValid) return StationGroundFaces.DefaultFinishFor(key.Face);
            if (GroundFaceFinishes.TryGetValue(key, out var explicitFin) && !string.IsNullOrEmpty(explicitFin)) {
                return explicitFin;
            }
            var layer = GroundFaceField?.LayerFor(key.Face);
            if (layer != null && layer.ByKey.TryGetValue(key, out var tile)) {
                var legacyCell = Find((int)Math.Floor(tile.Cx), (int)Math.Floor(tile.Cy), GroundLevel);
                if (legacyCell != null && legacyCell.IsSolid &&
                    legacyCell.Finish.TryGetValue(key.Face, out var legacyFin) && !string.IsNullOrEmpty(legacyFin)) {
                    return legacyFin;
                }
            }
            return StationGroundFaces.DefaultFinishFor(key.Face);
        }

        /// <summary>Whether a coordinate counts as the generated street for painting.</summary>
        public bool IsGround(StationCellKey key) => IsVirtualGround(key);
    }

    /// <summary>One `(cell, face)` surface target (used by `整块` multi-face volume paint).</summary>
    public readonly struct StationFaceTarget : IEquatable<StationFaceTarget> {
        public readonly StationCellKey Cell;
        public readonly StationFace Face;
        public StationFaceTarget(StationCellKey cell, StationFace face) { Cell = cell; Face = face; }
        public bool Equals(StationFaceTarget other) => Cell.Equals(other.Cell) && Face == other.Face;
        public override bool Equals(object obj) => obj is StationFaceTarget other && Equals(other);
        public override int GetHashCode() => (Cell.GetHashCode() * 397) ^ (int)Face;
        public override string ToString() => Cell + "/" + StationFaces.Name(Face);
    }

    /// <summary>How the brush was invoked (`PaintTool`'s left/right button + mode).</summary>
    public enum StationPaintMode { Single = 0, Surface = 1, Erase = 2, Volume = 3 }

    /// <summary>
    /// One resolved brush action. The caller resolves the pointer **once** into
    /// <see cref="X"/>/<see cref="Y"/>/<see cref="Z"/> + <see cref="Face"/> (from the
    /// mesh pick record) and reuses the same values for hover and commit, so the
    /// preview quad and the painted face are the same surface.
    /// </summary>
    public sealed class StationPaintRequest {
        public int X, Y, Z;
        public StationFace Face;
        public string Finish = StationFinishIds.DefaultMaterial;
        public StationPaintMode Mode = StationPaintMode.Single;
        /// <summary>A drag on the anchor's plane reached this cell (`planeCells`).</summary>
        public bool HasDrag;
        public int ToX, ToY, ToZ;
        /// <summary>True when the target is a derived oriented <c>z = 0</c> ground-face tile.</summary>
        public bool HasGroundFace;
        public StationGroundFaceKey GroundFaceKey;
        /// <summary>World XY endpoint for an oriented ground-face drag rectangle.</summary>
        public bool HasDragWorld;
        public double DragWorldX, DragWorldY;
        /// <summary>The host's committed revision; -1 skips the check.</summary>
        public int ExpectedRevision = -1;
    }

    public readonly struct StationPaintPick {
        public readonly int X, Y, Z;
        public readonly StationFace Face;
        public readonly string Finish;
        public StationPaintPick(int x, int y, int z, StationFace face, string finish) {
            X = x; Y = y; Z = z; Face = face; Finish = finish;
        }
        public StationCellKey Cell => new StationCellKey(X, Y, Z);
        public override string ToString() => X + "," + Y + "," + Z + "/" + StationFaces.Name(Face) + ":" + Finish;
    }

    /// <summary>The edit a brush action asks the host to commit.</summary>
    public sealed class StationPaintResult {
        public bool Accepted;
        /// <summary>`ok`, `revision-mismatch`, `face-not-present`, `no-change`.</summary>
        public string Code = "ok";
        public StationPaintPick Hit;
        public List<StationCellKey> Region = new List<StationCellKey>();
        public List<StationGroundFaceKey> GroundFaceRegion = new List<StationGroundFaceKey>();
        public List<StationFaceWrite> Writes = new List<StationFaceWrite>();
        public List<StationGroundFaceWrite> GroundFaceWrites = new List<StationGroundFaceWrite>();
        public string Finish;
        public StationPaintMode Mode;
        public int ExpectedRevision = -1;
        public string Message;

        public static StationPaintResult Reject(string code, string message = null) =>
            new StationPaintResult { Accepted = false, Code = code, Message = message };

        /// <summary>The command payload the host routes (shape published in the handoff).</summary>
        public string ToJson() => "{\"type\":\"face.paint\",\"payload\":" + ToPayloadJson() + "}";

        /// <summary>The `face.paint` payload alone, for a router that supplies its own envelope.</summary>
        public string ToPayloadJson() {
            var text = new StringBuilder(160 + Writes.Count * 80);
            text.Append('{');
            text.Append("\"revision\":").Append(ExpectedRevision.ToString(CultureInfo.InvariantCulture));
            text.Append(",\"mode\":\"").Append(Mode == StationPaintMode.Volume ? "volume" : Mode == StationPaintMode.Surface ? "surface" : Mode == StationPaintMode.Erase ? "erase" : "single").Append('"');
            text.Append(",\"accepted\":").Append(Accepted ? "true" : "false");
            text.Append(",\"code\":\"").Append(Code).Append('"');
            if (Hit.Finish != null || Accepted) {
                text.Append(",\"hit\":{\"cell\":[").Append(Hit.X).Append(',').Append(Hit.Y).Append(',').Append(Hit.Z).Append(']');
                text.Append(",\"face\":\"").Append(StationFaces.Name(Hit.Face)).Append('"');
                text.Append(",\"finish\":").Append(JsonString(Hit.Finish)).Append('}');
            }
            text.Append(",\"finish\":").Append(JsonString(Finish));
            text.Append(",\"writes\":[");
            for (var i = 0; i < Writes.Count; i++) {
                if (i > 0) text.Append(',');
                var write = Writes[i];
                text.Append("{\"cell\":[").Append(write.X).Append(',').Append(write.Y).Append(',').Append(write.Z).Append(']');
                text.Append(",\"face\":\"").Append(StationFaces.Name(write.Face)).Append('"');
                text.Append(",\"finish\":").Append(JsonString(write.Finish));
                if (write.Materialise) {
                    text.Append(",\"materialise\":{\"fill\":\"solid\"");
                    if (!string.IsNullOrEmpty(write.Zone)) text.Append(",\"zone\":\"").Append(write.Zone).Append('"');
                    if (write.Tags.Length > 0) {
                        text.Append(",\"tags\":[");
                        for (var t = 0; t < write.Tags.Length; t++) {
                            if (t > 0) text.Append(',');
                            text.Append(JsonString(write.Tags[t]));
                        }
                        text.Append(']');
                    }
                    text.Append('}');
                }
                text.Append('}');
            }
            text.Append(']');
            if (GroundFaceWrites.Count > 0) {
                text.Append(",\"groundFaceWrites\":[");
                for (var i = 0; i < GroundFaceWrites.Count; i++) {
                    if (i > 0) text.Append(',');
                    var gw = GroundFaceWrites[i];
                    text.Append("{\"face\":").Append(JsonString(gw.Key.Face));
                    text.Append(",\"axis\":").Append(gw.Key.Axis.ToString(CultureInfo.InvariantCulture));
                    text.Append(",\"x\":").Append(gw.Key.X.ToString(CultureInfo.InvariantCulture));
                    text.Append(",\"y\":").Append(gw.Key.Y.ToString(CultureInfo.InvariantCulture));
                    text.Append(",\"finish\":").Append(JsonString(gw.IsErase ? null : gw.Finish));
                    text.Append('}');
                }
                text.Append(']');
            }
            text.Append('}');
            return text.ToString();
        }

        static string JsonString(string value) {
            if (value == null) return "null";
            var text = new StringBuilder(value.Length + 2);
            text.Append('"');
            foreach (var c in value) {
                switch (c) {
                    case '"': text.Append("\\\""); break;
                    case '\\': text.Append("\\\\"); break;
                    case '\n': text.Append("\\n"); break;
                    case '\r': text.Append("\\r"); break;
                    case '\t': text.Append("\\t"); break;
                    default:
                        if (c < 0x20) text.Append("\\u").Append(((int)c).ToString("x4", CultureInfo.InvariantCulture));
                        else text.Append(c);
                        break;
                }
            }
            text.Append('"');
            return text.ToString();
        }
    }

    public static class StationFinishEdits {
        /// <summary>Maximum cells one paint gesture (drag, 整面 flood, or 整块 volume) may affect.</summary>
        public const int MaxPaintCells = 30000;
        /// <summary>Default safety cap for surface floods (matches <see cref="MaxPaintCells"/>).</summary>
        public const int DefaultMaxRegionCells = MaxPaintCells;
        /// <summary>Caps on rectangular volume detection (`整块`).</summary>
        public const int MaxVolumeFootprint = 256;
        public const int MaxVolumeHeight = 64;
        /// <summary>Progressive batch sizes emitted by background preview searches.</summary>
        public static readonly int[] ProgressiveBatchSizes = { 10, 50, 100, 200, 500, 1000 };

        public static int ProgressiveBatchSize(int batchIndex) {
            if (batchIndex < 0) return ProgressiveBatchSizes[0];
            return batchIndex < ProgressiveBatchSizes.Length
                ? ProgressiveBatchSizes[batchIndex]
                : ProgressiveBatchSizes[ProgressiveBatchSizes.Length - 1];
        }

        /// <summary>Fast O(1) check for whether a cell can anchor a `整块` volume search.</summary>
        public static bool IsVolumeCandidateCell(StationPaintSnapshot snapshot, StationCellKey key) =>
            snapshot != null && snapshot.HasExplicitSolid(key) && !snapshot.IsSuspendedCeiling(key) && snapshot.ShapeAt(key).IsFull;

        /// <summary>
        /// Whether a solid cell presents `face` to the brush (`facePresent`): the face
        /// is on the piece's surface with nothing standing across it. A 's inner
        /// face, a compound cut's inner half-cell face and a 's slope are surfaces
        /// **inside** their own cell, so a solid neighbour never covers them.
        /// </summary>
        public static bool FacePresent(StationPaintSnapshot snapshot, StationCellKey key, StationFace face) =>
            FacePresentCore(snapshot, key, face, groundIsSurface: true,
                occupied: candidate => snapshot.HasExplicitSolid(candidate) || snapshot.IsGroundSurface(candidate));

        /// <summary>
        /// The exposure rule with the source's two ground behaviours kept apart: the
        /// tool gate reads **effective** solids (generated street included), while
        /// `fillSurface`'s walk reads the document's own cells - except a bottom-face
        /// flood at the street storey, which materialises the pavement first. A ground
        /// cell still occludes a neighbour (`occupied`) even where it is not a surface.
        /// </summary>
        static readonly double[] UnitPlanQuad = { 0, 0, 1, 0, 1, 1, 0, 1 };

        static StationFace LocalPlanSide(double[] plan, double nx, double ny) {
            double rawUx = plan[2] - plan[0], rawUy = plan[3] - plan[1];
            double uLen = Math.Sqrt(rawUx * rawUx + rawUy * rawUy);
            if (uLen <= 1e-12) uLen = 1.0;
            double ux = rawUx / uLen, uy = rawUy / uLen;
            double lnx = nx * ux + ny * uy;
            double lny = -nx * uy + ny * ux;
            if (Math.Abs(lnx) >= Math.Abs(lny)) return lnx >= 0 ? StationFace.E : StationFace.W;
            return lny >= 0 ? StationFace.N : StationFace.S;
        }

        static (double[] Plan, List<PlanPoint[]> Polys, StationCellRecord Cell) CellPolysForPaint(
            StationPaintSnapshot snapshot, StationPlanIndex planIdx, StationCellKey key) {
            var cell = planIdx != null && planIdx.TryGetPlanCell(key, out var pc) ? pc : null;
            var basePlan = cell != null && cell.HasPlan ? cell.Plan : UnitPlanQuad;
            if (cell != null && cell.HasPatches) {
                var list = new List<PlanPoint[]>(cell.Patches.Length);
                for (int i = 0; i < cell.Patches.Length; i++) {
                    var p = cell.Patches[i];
                    if (p != null && p.Length >= 6) list.Add(StationBlockPlans.AbsolutePolygon(cell.X, cell.Y, p));
                }
                return (basePlan, list, cell);
            }
            var shape = snapshot.ShapeAt(key);
            if (!shape.IsFull && !(shape.IsTriangle && shape.Triangle != StationTriangleKind.Plan)) {
                var fps = StationCellPlans.ShapeFootprints(basePlan, shape);
                var list = new List<PlanPoint[]>(fps.Length);
                for (int i = 0; i < fps.Length; i++) list.Add(StationBlockPlans.AbsolutePolygon(key.X, key.Y, fps[i]));
                return (basePlan, list, cell);
            }
            return (basePlan, new List<PlanPoint[]>(1) { StationBlockPlans.AbsolutePolygon(key.X, key.Y, basePlan) }, cell);
        }

        static List<PlanPoint[]> GatherPlanOccluders(
            StationPaintSnapshot snapshot, StationPlanIndex planIdx, Func<StationCellKey, bool> occupied,
            double x0, double y0, double x1, double y1, int nz, StationFace modeFace,
            bool hasExclude0 = false, StationCellKey exclude0 = default) {
            var outList = new List<PlanPoint[]>();
            bool isSide = modeFace != StationFace.Top && modeFace != StationFace.Bottom;
            foreach (var e in planIdx.EntriesInBox(x0, y0, x1, y1, nz)) {
                if (!occupied(e.Key)) continue;
                var s = snapshot.ShapeAt(e.Key);
                if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) {
                    if (isSide) continue;
                    if (modeFace == StationFace.Top && s.Triangle != StationTriangleKind.Upper) continue;
                    if (modeFace == StationFace.Bottom && s.Triangle != StationTriangleKind.Lower) continue;
                }
                var polys = !s.IsFull ? CellPolysForPaint(snapshot, planIdx, e.Key).Polys : new List<PlanPoint[]>(e.Polys);
                for (int i = 0; i < polys.Count; i++) outList.Add(polys[i]);
            }
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, nz);
                    if (isSide && hasExclude0 && bk.Equals(exclude0)) continue;
                    if (planIdx.HasPlanAt(bk)) continue;
                    if (!occupied(bk)) continue;
                    var s = snapshot.ShapeAt(bk);
                    if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) {
                        if (isSide) continue;
                        if (modeFace == StationFace.Top && s.Triangle != StationTriangleKind.Upper) continue;
                        if (modeFace == StationFace.Bottom && s.Triangle != StationTriangleKind.Lower) continue;
                    }
                    var polys = CellPolysForPaint(snapshot, null, bk).Polys;
                    for (int i = 0; i < polys.Count; i++) outList.Add(polys[i]);
                }
            }
            return outList;
        }

        static List<PlanPoint[]> GatherPlainOccluders(
            StationPaintSnapshot snapshot, Func<StationCellKey, bool> occupied,
            double x0, double y0, double x1, double y1, int nz, StationFace modeFace) {
            var outList = new List<PlanPoint[]>();
            int bx0 = (int)Math.Floor(x0 - 0.05), bx1 = (int)Math.Floor(x1 + 0.05);
            int by0 = (int)Math.Floor(y0 - 0.05), by1 = (int)Math.Floor(y1 + 0.05);
            for (int bx = bx0; bx <= bx1; bx++) {
                for (int by = by0; by <= by1; by++) {
                    var bk = new StationCellKey(bx, by, nz);
                    if (!occupied(bk)) continue;
                    var s = snapshot.ShapeAt(bk);
                    if (s.IsTriangle && s.Triangle != StationTriangleKind.Plan) {
                        if (modeFace == StationFace.Top && s.Triangle != StationTriangleKind.Upper) continue;
                        if (modeFace == StationFace.Bottom && s.Triangle != StationTriangleKind.Lower) continue;
                    }
                    var polys = CellPolysForPaint(snapshot, null, bk).Polys;
                    for (int i = 0; i < polys.Count; i++) outList.Add(polys[i]);
                }
            }
            return outList;
        }

        static List<PlanPoint[]> ExposedGroundFacePolysCore(
            StationPaintSnapshot snapshot, StationPlanIndex planIdx, Func<StationCellKey, bool> occupied,
            StationGroundFaceTile tile) {
            if (tile == null || tile.Polys == null || tile.Polys.Length == 0) return new List<PlanPoint[]>(0);
            var modeFace = tile.IsTop ? StationFace.Top : StationFace.Bottom;
            int nz = snapshot.GroundLevel + (tile.IsTop ? 1 : -1);
            var occ = planIdx != null && planIdx.HasPlans
                ? GatherPlanOccluders(snapshot, planIdx, occupied, tile.X0, tile.Y0, tile.X1, tile.Y1, nz, modeFace)
                : GatherPlainOccluders(snapshot, occupied, tile.X0, tile.Y0, tile.X1, tile.Y1, nz, modeFace);
            if (occ.Count == 0) return new List<PlanPoint[]>(tile.Polys);
            return StationBlockPlans.SubtractPolygons(tile.Polys, occ);
        }

        /// <summary>Exposed polygons of a derived oriented <c>z = 0</c> ground-face tile (for paint & previews).</summary>
        public static List<PlanPoint[]> ExposedGroundFacePolys(StationPaintSnapshot snapshot, StationGroundFaceTile tile) {
            if (snapshot == null || tile == null) return new List<PlanPoint[]>(0);
            return ExposedGroundFacePolysCore(snapshot, snapshot.PlanIndex,
                candidate => snapshot.HasExplicitSolid(candidate) || snapshot.IsGroundSurface(candidate), tile);
        }

        /// <summary>Exposed polygons of a plain 0° <c>z = 0</c> ground cell face after subtracting derived tiles and occluders.</summary>
        public static List<PlanPoint[]> ExposedZeroGroundPolys(StationPaintSnapshot snapshot, StationCellKey key, StationFace face) {
            if (snapshot == null || (face != StationFace.Top && face != StationFace.Bottom)) return new List<PlanPoint[]>(0);
            var planIdx = snapshot.PlanIndex;
            Func<StationCellKey, bool> occupied = candidate => snapshot.HasExplicitSolid(candidate) || snapshot.IsGroundSurface(candidate);
            var info = CellPolysForPaint(snapshot, planIdx, key);
            if (info.Polys.Count == 0) return new List<PlanPoint[]>(0);
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int i = 0; i < info.Polys.Count; i++) {
                StationBlockPlans.PolygonBounds(info.Polys[i], out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
                if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
            }
            int nz = key.Z + (face == StationFace.Top ? 1 : -1);
            var occ = planIdx != null && planIdx.HasPlans
                ? GatherPlanOccluders(snapshot, planIdx, occupied, x0, y0, x1, y1, nz, face)
                : GatherPlainOccluders(snapshot, occupied, x0, y0, x1, y1, nz, face);
            var gfLayer = key.Z == snapshot.GroundLevel ? snapshot.GroundFaceField?.LayerFor(StationFaces.Name(face)) : null;
            if (gfLayer != null && info.Cell == null) {
                var tiles = gfLayer.TilesInBox(x0, y0, x1, y1);
                for (int ti = 0; ti < tiles.Count; ti++) {
                    var tp = tiles[ti].Polys;
                    for (int pi = 0; pi < tp.Length; pi++) occ.Add(tp[pi]);
                }
            }
            return occ.Count > 0 ? StationBlockPlans.SubtractPolygons(info.Polys, occ) : info.Polys;
        }

        /// <summary>True when a derived oriented <c>z = 0</c> ground-face tile exists and has exposed area.</summary>
        public static bool GroundFacePresent(StationPaintSnapshot snapshot, StationGroundFaceKey key) {
            if (snapshot == null || !key.IsValid) return false;
            var layer = snapshot.GroundFaceField?.LayerFor(key.Face);
            if (layer == null || !layer.ByKey.TryGetValue(key, out var tile)) return false;
            return ExposedGroundFacePolys(snapshot, tile).Count > 0;
        }

        /// <summary>Enumerate exposed derived <c>z = 0</c> ground-face tiles in the <paramref name="anchor"/> axis drag rectangle.</summary>
        public static List<StationGroundFaceKey> GroundFaceRectTargets(
            StationPaintSnapshot snapshot,
            StationGroundFaceKey anchor,
            double endWorldX,
            double endWorldY,
            out int length,
            out int width,
            out bool overLimit,
            int maxCells = 0) {
            overLimit = false;
            int axis = StationBlockAxis.AxisDegrees(anchor.Axis);
            var aUv = StationBlockAxis.AxisAddress(axis, anchor.X, anchor.Y, StationPaintSnapshot.GroundZ, inverse: true);
            var endTile = StationBlockAxis.AxisTile(axis, endWorldX, endWorldY, StationPaintSnapshot.GroundZ);
            var bUv = StationBlockAxis.AxisAddress(axis, endTile.X, endTile.Y, StationPaintSnapshot.GroundZ, inverse: true);
            int u0 = Math.Min(aUv.X, bUv.X), u1 = Math.Max(aUv.X, bUv.X);
            int v0 = Math.Min(aUv.Y, bUv.Y), v1 = Math.Max(aUv.Y, bUv.Y);
            length = u1 - u0 + 1;
            width = v1 - v0 + 1;
            int limit = maxCells > 0 ? maxCells : MaxPaintCells;
            var outList = new List<StationGroundFaceKey>();
            if ((long)length * width > limit) {
                overLimit = true;
                return outList;
            }
            var gfLayer = snapshot?.GroundFaceField?.LayerFor(anchor.Face);
            if (gfLayer == null) return outList;
            var planIdx = snapshot.PlanIndex;
            Func<StationCellKey, bool> occupied = candidate => snapshot.HasExplicitSolid(candidate) || snapshot.IsGroundSurface(candidate);
            for (int u = u0; u <= u1; u++) {
                for (int v = v0; v <= v1; v++) {
                    var addr = StationBlockAxis.AxisAddress(axis, u, v, StationPaintSnapshot.GroundZ, inverse: false);
                    var key = new StationGroundFaceKey(anchor.Face, axis, addr.X, addr.Y);
                    if (!gfLayer.ByKey.TryGetValue(key, out var tile)) continue;
                    if (ExposedGroundFacePolysCore(snapshot, planIdx, occupied, tile).Count > 0) {
                        outList.Add(key);
                    }
                }
            }
            return outList;
        }

        static bool PlanFaceExposed(StationPaintSnapshot snapshot, StationPlanIndex planIdx,
            Func<StationCellKey, bool> occupied, StationCellKey key, StationFace face,
            StationGroundFaceLayer gfLayer = null) {
            var info = CellPolysForPaint(snapshot, planIdx, key);
            if (info.Polys.Count == 0) return false;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int i = 0; i < info.Polys.Count; i++) {
                StationBlockPlans.PolygonBounds(info.Polys[i], out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
                if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
            }
            if (face == StationFace.Top || face == StationFace.Bottom) {
                int nz = key.Z + (face == StationFace.Top ? 1 : -1);
                var occ = planIdx != null && planIdx.HasPlans
                    ? GatherPlanOccluders(snapshot, planIdx, occupied, x0, y0, x1, y1, nz, face)
                    : GatherPlainOccluders(snapshot, occupied, x0, y0, x1, y1, nz, face);
                if (gfLayer != null && key.Z == snapshot.GroundLevel && info.Cell == null) {
                    var tiles = gfLayer.TilesInBox(x0, y0, x1, y1);
                    for (int ti = 0; ti < tiles.Count; ti++) {
                        var tp = tiles[ti].Polys;
                        for (int pi = 0; pi < tp.Length; pi++) occ.Add(tp[pi]);
                    }
                }
                return occ.Count > 0 ? StationBlockPlans.SubtractPolygons(info.Polys, occ).Count > 0 : true;
            }
            if (planIdx == null || !planIdx.HasPlans) return false;
            var sideOcc = GatherPlanOccluders(snapshot, planIdx, occupied, x0, y0, x1, y1, key.Z, face,
                info.Cell == null, key);
            for (int pi = 0; pi < info.Polys.Count; pi++) {
                var poly = info.Polys[pi];
                for (int i = 0; i < poly.Length; i++) {
                    var a = poly[i];
                    var b = poly[(i + 1) % poly.Length];
                    double dx = b.X - a.X, dy = b.Y - a.Y;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-6) continue;
                    if (LocalPlanSide(info.Plan, dy / len, -dx / len) != face) continue;
                    if (StationBlockPlans.UncoveredEdgeIntervals(a.X, a.Y, b.X, b.Y, sideOcc).Count > 0) return true;
                }
            }
            return false;
        }

        static List<(double Lo, double Hi)> CoveredIntervals(List<(double T0, double T1)> uncovered) {
            var outList = new List<(double, double)>();
            double cur = 0.0;
            for (int i = 0; i < uncovered.Count; i++) {
                double lo = uncovered[i].T0, hi = uncovered[i].T1;
                if (lo > cur + 1e-4) outList.Add((cur, lo));
                if (hi > cur) cur = hi;
            }
            if (1.0 > cur + 1e-4) outList.Add((cur, 1.0));
            return outList;
        }

        static List<StationCellKey> PlanSurfaceNeighbors(
            StationPaintSnapshot snapshot, StationPlanIndex planIdx, bool groundIsSurface,
            Func<StationCellKey, bool> occupied, StationFace face, StationCellKey cellKey) {
            bool IsSurface(StationCellKey k) => snapshot.HasExplicitSolid(k) || (groundIsSurface && snapshot.IsGroundSurface(k));
            var info = CellPolysForPaint(snapshot, planIdx, cellKey);
            var outList = new List<StationCellKey>();
            if (info.Polys.Count == 0) return outList;
            double x0 = double.PositiveInfinity, y0 = double.PositiveInfinity;
            double x1 = double.NegativeInfinity, y1 = double.NegativeInfinity;
            for (int i = 0; i < info.Polys.Count; i++) {
                StationBlockPlans.PolygonBounds(info.Polys[i], out double px0, out double py0, out double px1, out double py1);
                if (px0 < x0) x0 = px0; if (px1 > x1) x1 = px1;
                if (py0 < y0) y0 = py0; if (py1 > y1) y1 = py1;
            }
            var added = new HashSet<StationCellKey> { cellKey };
            void Push(StationCellKey nk) { if (added.Add(nk)) outList.Add(nk); }

            if (face == StationFace.Top || face == StationFace.Bottom) {
                int capZ = cellKey.Z + (face == StationFace.Top ? 1 : -1);
                var capOcc = GatherPlanOccluders(snapshot, planIdx, occupied, x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, capZ, face);
                bool OccludedAt(double wx, double wy) {
                    for (int i = 0; i < capOcc.Count; i++)
                        if (StationBlockPlans.PointInPolygon(wx, wy, capOcc[i], 1e-4)) return true;
                    return false;
                }
                var candidates = new List<(StationCellKey Key, List<PlanPoint[]> Polys)>();
                var seenCand = new HashSet<StationCellKey> { cellKey };
                foreach (var e in planIdx.EntriesInBox(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, cellKey.Z)) {
                    if (!seenCand.Add(e.Key) || !IsSurface(e.Key)) continue;
                    candidates.Add((e.Key, new List<PlanPoint[]>(e.Polys)));
                }
                for (int bx = (int)Math.Floor(x0 - 0.1); bx <= (int)Math.Floor(x1 + 0.1); bx++) {
                    for (int by = (int)Math.Floor(y0 - 0.1); by <= (int)Math.Floor(y1 + 0.1); by++) {
                        var bk = new StationCellKey(bx, by, cellKey.Z);
                        if (!seenCand.Add(bk) || planIdx.HasPlanAt(bk) || !IsSurface(bk)) continue;
                        candidates.Add((bk, CellPolysForPaint(snapshot, null, bk).Polys));
                    }
                }
                double[] fracs = { 0.25, 0.5, 0.75 };
                for (int ci = 0; ci < candidates.Count; ci++) {
                    var cand = candidates[ci];
                    bool connected = false;
                    for (int pi = 0; pi < info.Polys.Count && !connected; pi++) {
                        var poly = info.Polys[pi];
                        for (int i = 0; i < poly.Length && !connected; i++) {
                            var a = poly[i];
                            var b = poly[(i + 1) % poly.Length];
                            double dx = b.X - a.X, dy = b.Y - a.Y;
                            double len = Math.Sqrt(dx * dx + dy * dy);
                            if (len < 1e-4) continue;
                            double nx = dy / len, ny = -dx / len;
                            var shared = CoveredIntervals(StationBlockPlans.UncoveredEdgeIntervals(a.X, a.Y, b.X, b.Y, cand.Polys));
                            for (int si = 0; si < shared.Count && !connected; si++) {
                                double t0 = shared[si].Lo, t1 = shared[si].Hi;
                                if ((t1 - t0) * len < 0.02) continue;
                                for (int fi = 0; fi < 3; fi++) {
                                    double t = t0 + (t1 - t0) * fracs[fi];
                                    double mx = a.X + dx * t, my = a.Y + dy * t;
                                    if (!OccludedAt(mx - nx * 0.06, my - ny * 0.06) && !OccludedAt(mx + nx * 0.06, my + ny * 0.06)) {
                                        connected = true;
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    if (connected) Push(cand.Key);
                }
                return outList;
            }

            int axis = info.Cell?.Axis ?? 0;
            StationFaces.Plane(face, out int ax, out int ay, out int az, out int bxP, out int byP, out int bzP);
            var planeSteps = new[] { (ax, ay, az), (bxP, byP, bzP), (-ax, -ay, -az), (-bxP, -byP, -bzP) };
            if (axis != 0) {
                var uv = StationBlockAxis.AxisAddress(axis, cellKey.X, cellKey.Y, cellKey.Z, inverse: true);
                for (int i = 0; i < planeSteps.Length; i++) {
                    var (du, dv, dz) = planeSteps[i];
                    if (dz != 0) Push(new StationCellKey(cellKey.X, cellKey.Y, cellKey.Z + dz));
                    else {
                        var w = StationBlockAxis.AxisAddress(axis, uv.X + du, uv.Y + dv, cellKey.Z, inverse: false);
                        Push(new StationCellKey(w.X, w.Y, cellKey.Z));
                    }
                }
            } else {
                for (int i = 0; i < planeSteps.Length; i++)
                    Push(new StationCellKey(cellKey.X + planeSteps[i].Item1, cellKey.Y + planeSteps[i].Item2, cellKey.Z + planeSteps[i].Item3));
            }

            var selfEdges = new List<(double Ax, double Ay, double Bx, double By, double Nx, double Ny, double D)>();
            for (int pi = 0; pi < info.Polys.Count; pi++) {
                var poly = info.Polys[pi];
                for (int i = 0; i < poly.Length; i++) {
                    var a = poly[i];
                    var b = poly[(i + 1) % poly.Length];
                    double dx = b.X - a.X, dy = b.Y - a.Y;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-4) continue;
                    double nx = dy / len, ny = -dx / len;
                    if (LocalPlanSide(info.Plan, nx, ny) != face) continue;
                    selfEdges.Add((a.X, a.Y, b.X, b.Y, nx, ny, nx * a.X + ny * a.Y));
                }
            }
            if (selfEdges.Count > 0) {
                for (int dz = -1; dz <= 1; dz++) {
                    int nz = cellKey.Z + dz;
                    foreach (var e in planIdx.EntriesInBox(x0 - 0.15, y0 - 0.15, x1 + 0.15, y1 + 0.15, nz)) {
                        if (e.Key.Equals(cellKey) || !IsSurface(e.Key)) continue;
                        var ePlan = e.Cell.HasPlan ? e.Cell.Plan : UnitPlanQuad;
                        bool coplanar = false;
                        for (int pi = 0; pi < e.Polys.Length && !coplanar; pi++) {
                            var poly = e.Polys[pi];
                            for (int i = 0; i < poly.Length && !coplanar; i++) {
                                var ea = poly[i];
                                var eb = poly[(i + 1) % poly.Length];
                                double edx = eb.X - ea.X, edy = eb.Y - ea.Y;
                                double elen = Math.Sqrt(edx * edx + edy * edy);
                                if (elen < 1e-4) continue;
                                double enx = edy / elen, eny = -edx / elen;
                                if (LocalPlanSide(ePlan, enx, eny) != face) continue;
                                for (int si = 0; si < selfEdges.Count; si++) {
                                    var se = selfEdges[si];
                                    if (se.Nx * enx + se.Ny * eny < 0.99) continue;
                                    if (Math.Abs((enx * ea.X + eny * ea.Y) - se.D) > 0.05) continue;
                                    double tx = -se.Ny, ty = se.Nx;
                                    double sa0 = se.Ax * tx + se.Ay * ty, sa1 = se.Bx * tx + se.By * ty;
                                    double ea0 = ea.X * tx + ea.Y * ty, ea1 = eb.X * tx + eb.Y * ty;
                                    double lo = Math.Max(Math.Min(sa0, sa1), Math.Min(ea0, ea1));
                                    double hi = Math.Min(Math.Max(sa0, sa1), Math.Max(ea0, ea1));
                                    if (dz == 0 ? hi >= lo - 0.05 : hi > lo + 0.02) { coplanar = true; break; }
                                }
                            }
                        }
                        if (coplanar) Push(e.Key);
                    }
                }
            }
            return outList;
        }

        static bool FacePresentCore(StationPaintSnapshot snapshot, StationCellKey key, StationFace face,
            bool groundIsSurface, Func<StationCellKey, bool> occupied) {
            var isSurface = snapshot.HasExplicitSolid(key) || (groundIsSurface && snapshot.IsGroundSurface(key));
            if (!isSurface) return false;
            var shape = snapshot.ShapeAt(key);
            var vertical = face != StationFace.Top && face != StationFace.Bottom;
            if (StationCellRules.InnerFaceInset(shape, face) > 0d) return true;
            if (shape.IsTriangle && StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side) == face) return true;
            if (shape.IsTriangle && shape.Triangle == StationTriangleKind.Plan && StationCellRules.BoundaryFace(shape, face).Count == 0) return false;
            var planIdx = snapshot.PlanIndex;
            var gfLayer = key.Z == snapshot.GroundLevel && !vertical
                ? snapshot.GroundFaceField?.LayerFor(StationFaces.Name(face))
                : null;
            bool nearGf = gfLayer != null && !(planIdx != null && planIdx.HasPlanAt(key)) && gfLayer.HasTileNear(key.X, key.Y);
            if (nearGf || (planIdx != null && planIdx.HasPlans &&
                (planIdx.HasPlanAt(key) || planIdx.HasPlanNear(key.X, key.Y, key.Z) ||
                 planIdx.HasPlanNear(key.X, key.Y, key.Z + 1) || planIdx.HasPlanNear(key.X, key.Y, key.Z - 1)))) {
                return PlanFaceExposed(snapshot, planIdx, occupied, key, face, nearGf ? gfLayer : null);
            }
            StationFaces.Step(face, out var dx, out var dy, out var dz);
            var neighbour = new StationCellKey(key.X + dx, key.Y + dy, key.Z + dz);
            if (!occupied(neighbour)) return true;
            var neighbourShape = snapshot.ShapeAt(neighbour);
            var neighbourPatches = vertical ? snapshot.SlopePatchesAt(neighbour) : null;
            if (neighbourShape.IsFull && neighbourPatches == null) return false;
            return !StationCellRules.ContactFaceCovered(shape, neighbourShape, face, neighbourPatches);
        }

        /// <summary>Number of cells <see cref="PlaneCells"/> would enumerate, computed in O(1).</summary>
        public static long PlaneCellCount(StationCellKey anchor, StationCellKey end, StationFace face) {
            if (face == StationFace.Top || face == StationFace.Bottom) {
                return (Math.Abs((long)anchor.X - end.X) + 1) * (Math.Abs((long)anchor.Y - end.Y) + 1);
            }
            if (face == StationFace.E || face == StationFace.W) {
                return (Math.Abs((long)anchor.Y - end.Y) + 1) * (Math.Abs((long)anchor.Z - end.Z) + 1);
            }
            return (Math.Abs((long)anchor.X - end.X) + 1) * (Math.Abs((long)anchor.Z - end.Z) + 1);
        }

        /// <summary>The cells a paint drag covers on the pressed face's plane (`planeCells`).</summary>
        public static List<StationCellKey> PlaneCells(StationCellKey anchor, StationCellKey end, StationFace face) {
            var result = new List<StationCellKey>();
            if (face == StationFace.Top || face == StationFace.Bottom) {
                for (var x = Math.Min(anchor.X, end.X); x <= Math.Max(anchor.X, end.X); x++)
                    for (var y = Math.Min(anchor.Y, end.Y); y <= Math.Max(anchor.Y, end.Y); y++)
                        result.Add(new StationCellKey(x, y, anchor.Z));
            } else if (face == StationFace.E || face == StationFace.W) {
                for (var y = Math.Min(anchor.Y, end.Y); y <= Math.Max(anchor.Y, end.Y); y++)
                    for (var z = Math.Min(anchor.Z, end.Z); z <= Math.Max(anchor.Z, end.Z); z++)
                        result.Add(new StationCellKey(anchor.X, y, z));
            } else {
                for (var x = Math.Min(anchor.X, end.X); x <= Math.Max(anchor.X, end.X); x++)
                    for (var z = Math.Min(anchor.Z, end.Z); z <= Math.Max(anchor.Z, end.Z); z++)
                        result.Add(new StationCellKey(x, anchor.Y, z));
            }
            return result;
        }

        /// <summary>`faceTargets`: keep only the cells of a rectangle that present the face.</summary>
        public static List<StationCellKey> FaceTargets(StationPaintSnapshot snapshot, IEnumerable<StationCellKey> cells, StationFace face) {
            var result = new List<StationCellKey>();
            foreach (var cell in cells) if (FacePresent(snapshot, cell, face)) result.Add(cell);
            return result;
        }

        /// <summary>
        /// The connected exposed region of a face's plane (`fillSurface`). The region
        /// stops at unexposed faces and at the plane's edge  not at a change of
        /// finish, because you are painting a surface. `maxCells` only guards a
        /// runaway payload; 0 means the source's unbounded walk.
        /// </summary>
        public static List<StationCellKey> FloodRegion(StationPaintSnapshot snapshot, StationCellKey anchor, StationFace face, int maxCells = 0) {
            var region = FloodRegion(snapshot, anchor, face, out var overLimit, maxCells);
            return overLimit ? new List<StationCellKey>() : region;
        }

        readonly struct HorizontalFragment {
            public readonly PlanPoint[] Poly;
            public readonly double X0, Y0, X1, Y1;

            public HorizontalFragment(PlanPoint[] poly) {
                Poly = poly;
                StationBlockPlans.PolygonBounds(poly, out X0, out Y0, out X1, out Y1);
            }
        }

        static bool HorizontalFragmentsShareEdge(in HorizontalFragment a, in HorizontalFragment b) {
            if (a.X1 < b.X0 - 1e-3 || b.X1 < a.X0 - 1e-3 || a.Y1 < b.Y0 - 1e-3 || b.Y1 < a.Y0 - 1e-3) return false;
            var pA = a.Poly;
            var singleB = new PlanPoint[][] { b.Poly };
            for (int i = 0; i < pA.Length; i++) {
                var pa = pA[i];
                var pb = pA[(i + 1) % pA.Length];
                double dx = pb.X - pa.X, dy = pb.Y - pa.Y;
                double len = Math.Sqrt(dx * dx + dy * dy);
                if (len < 1e-4) continue;
                var shared = CoveredIntervals(StationBlockPlans.UncoveredEdgeIntervals(pa.X, pa.Y, pb.X, pb.Y, singleB));
                for (int s = 0; s < shared.Count; s++) {
                    if ((shared[s].Hi - shared[s].Lo) * len >= 0.02) return true;
                }
            }
            return false;
        }

        public static List<StationCellKey> FloodRegion(
            StationPaintSnapshot snapshot,
            StationCellKey anchor,
            StationFace face,
            out bool overLimit,
            int maxCells = 0,
            double? hitWorldX = null,
            double? hitWorldY = null) =>
            FloodRegion(snapshot, anchor, face, out overLimit, out _, maxCells, hitWorldX, hitWorldY, null);

        public static List<StationCellKey> FloodRegion(
            StationPaintSnapshot snapshot,
            StationCellKey anchor,
            StationFace face,
            out bool overLimit,
            out List<StationGroundFaceKey> groundFaces,
            int maxCells = 0,
            double? hitWorldX = null,
            double? hitWorldY = null,
            StationGroundFaceKey? anchorGroundFace = null) {
            StationGroundFaceKey? resolvedGf = anchorGroundFace;
            if (!resolvedGf.HasValue && snapshot != null && anchor.Z == snapshot.GroundLevel &&
                (face == StationFace.Top || face == StationFace.Bottom)) {
                var gfLayer = snapshot.GroundFaceField?.LayerFor(StationFaces.Name(face));
                if (gfLayer != null) {
                    double wx = hitWorldX ?? (anchor.X + 0.5);
                    double wy = hitWorldY ?? (anchor.Y + 0.5);
                    var tile = gfLayer.TileAtWorld(wx, wy);
                    if (tile != null) resolvedGf = tile.Key;
                }
            }
            var result = resolvedGf.HasValue ? new List<StationCellKey>() : new List<StationCellKey> { anchor };
            var gfOut = resolvedGf.HasValue ? new List<StationGroundFaceKey> { resolvedGf.Value } : new List<StationGroundFaceKey>();
            FloodRegionProgressive(
                snapshot,
                anchor,
                face,
                batch => {
                    if (batch != null && batch.Count > 0) result.AddRange(batch);
                },
                gfBatch => {
                    if (gfBatch != null && gfBatch.Count > 0) gfOut.AddRange(gfBatch);
                },
                null,
                out overLimit,
                out var anchorExposed,
                maxCells,
                hitWorldX,
                hitWorldY,
                resolvedGf);
            if (!anchorExposed) {
                result.Clear();
                gfOut.Clear();
            }
            groundFaces = gfOut;
            return result;
        }

        /// <summary>
        /// Progressive BFS variant of <see cref="FloodRegion"/> for non-blocking background
        /// hover previews. The caller displays <paramref name="anchor"/> immediately, and this
        /// search emits newly discovered cells radiating outward in batches of
        /// <see cref="ProgressiveBatchSizes"/> (10, 50, 100, 200, 500, 1000, ...).
        /// </summary>
        public static void FloodRegionProgressive(
            StationPaintSnapshot snapshot,
            StationCellKey anchor,
            StationFace face,
            Action<List<StationCellKey>> onBatch,
            Func<bool> isCancelled,
            out bool overLimit,
            out bool anchorExposed,
            int maxCells = 0,
            double? hitWorldX = null,
            double? hitWorldY = null) =>
            FloodRegionProgressive(snapshot, anchor, face, onBatch, null, isCancelled, out overLimit, out anchorExposed,
                maxCells, hitWorldX, hitWorldY, null);

        readonly struct FloodQueueItem {
            public readonly bool IsGf;
            public readonly StationCellKey Cell;
            public readonly int Tag;
            public readonly StationGroundFaceTile Tile;
            public readonly int Fi;

            public FloodQueueItem(StationCellKey cell, int tag) {
                IsGf = false; Cell = cell; Tag = tag; Tile = null; Fi = 0;
            }
            public FloodQueueItem(StationGroundFaceTile tile, int fi) {
                IsGf = true; Cell = default; Tag = 0; Tile = tile; Fi = fi;
            }
        }

        public static void FloodRegionProgressive(
            StationPaintSnapshot snapshot,
            StationCellKey anchor,
            StationFace face,
            Action<List<StationCellKey>> onBatch,
            Action<List<StationGroundFaceKey>> onGroundFaceBatch,
            Func<bool> isCancelled,
            out bool overLimit,
            out bool anchorExposed,
            int maxCells = 0,
            double? hitWorldX = null,
            double? hitWorldY = null,
            StationGroundFaceKey? anchorGroundFace = null) {
            overLimit = false;
            anchorExposed = false;
            if (snapshot == null) return;
            var vertical = face != StationFace.Top && face != StationFace.Bottom;
            var gfLayer = !vertical && anchor.Z == snapshot.GroundLevel
                ? snapshot.GroundFaceField?.LayerFor(StationFaces.Name(face))
                : null;
            if (!anchorGroundFace.HasValue && !FacePresent(snapshot, anchor, face)) return;
            var limit = maxCells > 0 ? maxCells : DefaultMaxRegionCells;
            var anchorPlanSide = StationWallSide.N;
            var anchorIsPlan = vertical && IsPlanSlope(snapshot.ShapeAt(anchor), face, out anchorPlanSide);
            var ceilings = new HashSet<StationCellKey>();
            var ceilingLevels = new Dictionary<StationCellKey, List<int>>();
            var anchorZ = anchor.Z;
            var anchorBand = vertical ? StationFloors.Band(anchorZ, snapshot.Floors, snapshot.LevelBase, snapshot.StoreyHeight) : 0;
            StationFaces.Step(face, out var stepX, out var stepY, out var stepZ);
            if (vertical) {
                foreach (var key in snapshot.SuspendedCeilingKeys) {
                    ceilings.Add(key);
                    var column = new StationCellKey(key.X - stepX, key.Y - stepY, 0);
                    if (!ceilingLevels.TryGetValue(column, out var levels)) ceilingLevels[column] = levels = new List<int>();
                    levels.Add(key.Z);
                }
            }
            var groundIsSurface = face == StationFace.Bottom && anchor.Z == snapshot.GroundLevel;
            bool IsSurface(StationCellKey key) => snapshot.HasExplicitSolid(key) || (groundIsSurface && snapshot.IsGroundSurface(key));
            bool Occupied(StationCellKey key) =>
                (!ceilings.Contains(key) && snapshot.HasExplicitSolid(key)) || snapshot.IsVirtualGround(key);
            bool Exposed(StationCellKey key) {
                if (vertical && StationFloors.Band(key.Z, snapshot.Floors, snapshot.LevelBase, snapshot.StoreyHeight) != anchorBand) return false;
                if (vertical) {
                    var keyIsPlan = IsPlanSlope(snapshot.ShapeAt(key), face, out var keyPlanSide);
                    if (keyIsPlan != anchorIsPlan || (anchorIsPlan && keyPlanSide != anchorPlanSide)) return false;
                }
                if (face == StationFace.Top && snapshot.IsStairCutCell(key)) return false;
                if (ceilingLevels.TryGetValue(new StationCellKey(key.X, key.Y, 0), out var levels)) {
                    foreach (var level in levels) {
                        if (anchorZ <= level ? key.Z > level : key.Z <= level) return false;
                    }
                }
                return FacePresentCore(snapshot, key, face, groundIsSurface, Occupied);
            }

            var planIdx = snapshot.PlanIndex;
            var simpleGfCache = gfLayer != null ? new Dictionary<StationGroundFaceKey, bool>() : null;
            bool IsSimpleUnoccludedGfTile(StationGroundFaceTile tile) {
                if (simpleGfCache.TryGetValue(tile.Key, out var cached)) return cached;
                if (tile.Patches != null) {
                    simpleGfCache[tile.Key] = false;
                    return false;
                }
                int nz = snapshot.GroundLevel + stepZ;
                if (planIdx != null && planIdx.HasPlans) {
                    foreach (var e in planIdx.EntriesInBox(tile.X0, tile.Y0, tile.X1, tile.Y1, nz)) {
                        if (Occupied(e.Key)) {
                            simpleGfCache[tile.Key] = false;
                            return false;
                        }
                    }
                }
                int bx0 = (int)Math.Floor(tile.X0 - 0.05), bx1 = (int)Math.Floor(tile.X1 + 0.05);
                int by0 = (int)Math.Floor(tile.Y0 - 0.05), by1 = (int)Math.Floor(tile.Y1 + 0.05);
                for (int bxx = bx0; bxx <= bx1; bxx++) {
                    for (int byy = by0; byy <= by1; byy++) {
                        var bk = new StationCellKey(bxx, byy, nz);
                        if (Occupied(bk) || (snapshot.HasPartitions && snapshot.PartitionFlagsAt(bk) != 0)) {
                            simpleGfCache[tile.Key] = false;
                            return false;
                        }
                    }
                }
                simpleGfCache[tile.Key] = true;
                return true;
            }
            var gfFragCache = gfLayer != null ? new Dictionary<StationGroundFaceKey, List<HorizontalFragment>>() : null;
            List<HorizontalFragment> ExposedGfFrags(StationGroundFaceTile tile) {
                if (gfFragCache.TryGetValue(tile.Key, out var cached)) return cached;
                if (IsSimpleUnoccludedGfTile(tile)) {
                    var simple = new List<HorizontalFragment>(1) { new HorizontalFragment(tile.Polys[0]) };
                    gfFragCache[tile.Key] = simple;
                    return simple;
                }
                var rem = ExposedGroundFacePolysCore(snapshot, planIdx, Occupied, tile);
                var frags = new List<HorizontalFragment>(rem.Count);
                for (int i = 0; i < rem.Count; i++) frags.Add(new HorizontalFragment(rem[i]));
                gfFragCache[tile.Key] = frags;
                return frags;
            }

            var seen = new HashSet<StationCellKey>();
            var seenGf = new HashSet<StationGroundFaceKey>();
            var seenMask = new Dictionary<StationCellKey, int>();
            var seenFragMask = new Dictionary<StationCellKey, int>();
            HashSet<(StationCellKey, int)> seenFragOverflow = null;
            var seenGfFragMask = gfLayer != null ? new Dictionary<StationGroundFaceKey, int>() : null;
            HashSet<(StationGroundFaceKey, int)> seenGfFragOverflow = null;

            bool SeenFragHas(StationCellKey key, int fi) =>
                fi < 30
                    ? (seenFragMask.TryGetValue(key, out var m) && (m & (1 << fi)) != 0)
                    : (seenFragOverflow != null && seenFragOverflow.Contains((key, fi)));
            bool MarkFrag(StationCellKey key, int fi) {
                if (fi < 30) {
                    int bit = 1 << fi;
                    seenFragMask.TryGetValue(key, out var prev);
                    if ((prev & bit) == bit) return false;
                    seenFragMask[key] = prev | bit;
                    return true;
                }
                seenFragOverflow ??= new HashSet<(StationCellKey, int)>();
                return seenFragOverflow.Add((key, fi));
            }
            bool SeenGfFragHas(StationGroundFaceKey key, int fi) =>
                fi < 30
                    ? (seenGfFragMask.TryGetValue(key, out var m) && (m & (1 << fi)) != 0)
                    : (seenGfFragOverflow != null && seenGfFragOverflow.Contains((key, fi)));
            bool MarkGfFrag(StationGroundFaceKey key, int fi) {
                if (fi < 30) {
                    int bit = 1 << fi;
                    seenGfFragMask.TryGetValue(key, out var prev);
                    if ((prev & bit) == bit) return false;
                    seenGfFragMask[key] = prev | bit;
                    return true;
                }
                seenGfFragOverflow ??= new HashSet<(StationGroundFaceKey, int)>();
                return seenGfFragOverflow.Add((key, fi));
            }

            bool NearHorizontalPlan(StationCellKey key) =>
                !vertical && (
                    (key.Z == snapshot.GroundLevel && gfLayer != null && !(planIdx != null && planIdx.HasPlanAt(key)) && gfLayer.HasTileNear(key.X, key.Y)) ||
                    (planIdx != null && planIdx.HasPlans && (
                        planIdx.HasPlanAt(key) ||
                        planIdx.HasPlanNear(key.X, key.Y, key.Z) ||
                        planIdx.HasPlanNear(key.X, key.Y, key.Z + stepZ))));
            var fragCache = new Dictionary<StationCellKey, List<HorizontalFragment>>();
            List<HorizontalFragment> ExposedHorizontalFrags(StationCellKey key) {
                if (fragCache.TryGetValue(key, out var cached)) return cached;
                if (!NearHorizontalPlan(key)) {
                    var polys = CellPolysForPaint(snapshot, null, key).Polys;
                    var list = new List<HorizontalFragment>(polys.Count);
                    for (int i = 0; i < polys.Count; i++) list.Add(new HorizontalFragment(polys[i]));
                    fragCache[key] = list;
                    return list;
                }
                var info = CellPolysForPaint(snapshot, planIdx, key);
                var basePolys = info.Polys;
                if (basePolys.Count == 0) {
                    var empty = new List<HorizontalFragment>(0);
                    fragCache[key] = empty;
                    return empty;
                }
                double bx0 = double.PositiveInfinity, by0 = double.PositiveInfinity;
                double bx1 = double.NegativeInfinity, by1 = double.NegativeInfinity;
                for (int i = 0; i < basePolys.Count; i++) {
                    StationBlockPlans.PolygonBounds(basePolys[i], out double px0, out double py0, out double px1, out double py1);
                    if (px0 < bx0) bx0 = px0; if (px1 > bx1) bx1 = px1;
                    if (py0 < by0) by0 = py0; if (py1 > by1) by1 = py1;
                }
                var occ = planIdx != null && planIdx.HasPlans
                    ? GatherPlanOccluders(snapshot, planIdx, Occupied, bx0, by0, bx1, by1, key.Z + stepZ, face)
                    : GatherPlainOccluders(snapshot, Occupied, bx0, by0, bx1, by1, key.Z + stepZ, face);
                if (key.Z == snapshot.GroundLevel && gfLayer != null && info.Cell == null) {
                    var tiles = gfLayer.TilesInBox(bx0, by0, bx1, by1);
                    for (int ti = 0; ti < tiles.Count; ti++) {
                        var tp = tiles[ti].Polys;
                        for (int pi = 0; pi < tp.Length; pi++) occ.Add(tp[pi]);
                    }
                }
                var rem = occ.Count > 0 ? StationBlockPlans.SubtractPolygons(basePolys, occ) : basePolys;
                var frags = new List<HorizontalFragment>(rem.Count);
                for (int i = 0; i < rem.Count; i++) frags.Add(new HorizontalFragment(rem[i]));
                fragCache[key] = frags;
                return frags;
            }

            int PickFragForHit(List<HorizontalFragment> frags) {
                double hx = hitWorldX.Value, hy = hitWorldY.Value;
                int picked = -1;
                for (int fi = 0; fi < frags.Count; fi++) {
                    if (StationBlockPlans.PointInPolygon(hx, hy, frags[fi].Poly, 1e-3)) return fi;
                }
                double bestDist = double.PositiveInfinity;
                for (int fi = 0; fi < frags.Count; fi++) {
                    var poly = frags[fi].Poly;
                    double sx = 0, sy = 0;
                    for (int pi = 0; pi < poly.Length; pi++) { sx += poly[pi].X; sy += poly[pi].Y; }
                    double dist = Math.Sqrt((hx - sx / poly.Length) * (hx - sx / poly.Length) + (hy - sy / poly.Length) * (hy - sy / poly.Length));
                    if (dist < bestDist) { bestDist = dist; picked = fi; }
                }
                return picked;
            }

            var queue = new Queue<FloodQueueItem>();
            if (anchorGroundFace.HasValue) {
                var startKey = anchorGroundFace.Value;
                if (gfLayer == null || !string.Equals(startKey.Face, StationFaces.Name(face), StringComparison.Ordinal) ||
                    !gfLayer.ByKey.TryGetValue(startKey, out var startTile)) {
                    return;
                }
                var startFrags = ExposedGfFrags(startTile);
                if (startFrags.Count == 0) return;
                anchorExposed = true;
                seenGf.Add(startTile.Key);
                if (hitWorldX.HasValue && hitWorldY.HasValue && startFrags.Count > 1) {
                    int picked = PickFragForHit(startFrags);
                    if (picked >= 0) {
                        MarkGfFrag(startTile.Key, picked);
                        queue.Enqueue(new FloodQueueItem(startTile, picked));
                    }
                } else {
                    for (int fi = 0; fi < startFrags.Count; fi++) {
                        MarkGfFrag(startTile.Key, fi);
                        queue.Enqueue(new FloodQueueItem(startTile, fi));
                    }
                }
            } else {
                if (!Exposed(anchor)) return;
                anchorExposed = true;
                seen.Add(anchor);
                seenMask[anchor] = 3;
                if (NearHorizontalPlan(anchor)) {
                    var startFrags = ExposedHorizontalFrags(anchor);
                    if (hitWorldX.HasValue && hitWorldY.HasValue && startFrags.Count > 1) {
                        int picked = PickFragForHit(startFrags);
                        if (picked >= 0) {
                            MarkFrag(anchor, picked);
                            queue.Enqueue(new FloodQueueItem(anchor, picked));
                        }
                    } else {
                        for (int fi = 0; fi < startFrags.Count; fi++) {
                            MarkFrag(anchor, fi);
                            queue.Enqueue(new FloodQueueItem(anchor, fi));
                        }
                    }
                } else {
                    queue.Enqueue(new FloodQueueItem(anchor, 0));
                }
            }

            StationFaces.Plane(face, out var ax, out var ay, out var az, out var bx, out var by, out var bz);
            var steps = anchorIsPlan
                ? (anchorPlanSide == StationWallSide.N || anchorPlanSide == StationWallSide.S
                    ? new[] { (1, 1, 0), (-1, -1, 0), (0, 0, 1), (0, 0, -1) }
                    : new[] { (1, -1, 0), (-1, 1, 0), (0, 0, 1), (0, 0, -1) })
                : new[] { (ax, ay, az), (bx, by, bz), (-ax, -ay, -az), (-bx, -by, -bz) };
            int CellSplit(StationCellKey cell, double curInset) {
                if (curInset > 0d || anchorIsPlan) return 0;
                var occKey = new StationCellKey(cell.X + stepX, cell.Y + stepY, cell.Z + stepZ);
                var occSolid = Occupied(occKey);
                var shapeOcc = occSolid ? snapshot.ShapeAt(occKey) : StationCellShape.Full;
                var patchesOcc = vertical && occSolid ? snapshot.SlopePatchesAt(occKey) : null;
                var partFlags = snapshot.PartitionFlagsAt(occKey);
                return CellFaceSplit(snapshot.ShapeAt(cell), shapeOcc, occSolid, patchesOcc, partFlags, face);
            }
            int batchIndex = 0;
            int targetBatchSize = ProgressiveBatchSize(batchIndex);
            var batch = new List<StationCellKey>(targetBatchSize);
            var gfBatch = onGroundFaceBatch != null ? new List<StationGroundFaceKey>(targetBatchSize) : null;
            int FlushIfNeeded(bool forceLimit) {
                if (forceLimit) {
                    if (isCancelled == null || !isCancelled()) {
                        if (batch.Count > 0) onBatch?.Invoke(batch);
                        if (gfBatch != null && gfBatch.Count > 0) onGroundFaceBatch?.Invoke(gfBatch);
                    }
                    return 1;
                }
                int count = batch.Count + (gfBatch?.Count ?? 0);
                if (count >= targetBatchSize) {
                    if (isCancelled != null && isCancelled()) return 2;
                    if (batch.Count > 0) {
                        onBatch?.Invoke(batch);
                        batch = new List<StationCellKey>(ProgressiveBatchSize(batchIndex + 1));
                    }
                    if (gfBatch != null && gfBatch.Count > 0) {
                        onGroundFaceBatch?.Invoke(gfBatch);
                        gfBatch = new List<StationGroundFaceKey>(ProgressiveBatchSize(batchIndex + 1));
                    }
                    batchIndex++;
                    targetBatchSize = ProgressiveBatchSize(batchIndex);
                }
                return 0;
            }
            int RecordCell(StationCellKey next) {
                if (!seen.Add(next)) return 0;
                batch.Add(next);
                return FlushIfNeeded(seen.Count + seenGf.Count > limit);
            }
            int RecordGf(StationGroundFaceTile tile) {
                if (!seenGf.Add(tile.Key)) return 0;
                gfBatch?.Add(tile.Key);
                return FlushIfNeeded(seen.Count + seenGf.Count > limit);
            }
            int[] gfDu = { 1, -1, 0, 0 };
            int[] gfDv = { 0, 0, 1, -1 };
            int pops = 0;
            while (queue.Count > 0) {
                if ((++pops & 63) == 0 && isCancelled != null && isCancelled()) return;
                var item = queue.Dequeue();
                if (item.IsGf) {
                    var tile = item.Tile;
                    if (IsSimpleUnoccludedGfTile(tile)) {
                        bool needFullScan = false;
                        for (int d = 0; d < 4; d++) {
                            StationGroundFaces.NeighborCoord(tile.Axis, tile.X, tile.Y, gfDu[d], gfDv[d], out int nx, out int ny);
                            var nKey = new StationGroundFaceKey(tile.Face, tile.Axis, nx, ny);
                            if (!gfLayer.ByKey.TryGetValue(nKey, out var nb) || !IsSimpleUnoccludedGfTile(nb)) {
                                needFullScan = true;
                                continue;
                            }
                            if (SeenGfFragHas(nb.Key, 0)) continue;
                            MarkGfFrag(nb.Key, 0);
                            queue.Enqueue(new FloodQueueItem(nb, 0));
                            int gfStatus = RecordGf(nb);
                            if (gfStatus == 1) { overLimit = true; return; }
                            if (gfStatus == 2) return;
                        }
                        if (!needFullScan) continue;
                    }
                    var cFragsGf = ExposedGfFrags(tile);
                    if (item.Fi < 0 || item.Fi >= cFragsGf.Count) continue;
                    var cFragGf = cFragsGf[item.Fi];
                    var gfNeighbors = gfLayer.TilesInBox(cFragGf.X0 - 0.1, cFragGf.Y0 - 0.1, cFragGf.X1 + 0.1, cFragGf.Y1 + 0.1);
                    for (int ni = 0; ni < gfNeighbors.Count; ni++) {
                        var nb = gfNeighbors[ni];
                        if (ReferenceEquals(nb, tile)) continue;
                        var nFrags = ExposedGfFrags(nb);
                        for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                            if (SeenGfFragHas(nb.Key, nfi) || !HorizontalFragmentsShareEdge(cFragGf, nFrags[nfi])) continue;
                            MarkGfFrag(nb.Key, nfi);
                            queue.Enqueue(new FloodQueueItem(nb, nfi));
                            int gfStatus = RecordGf(nb);
                            if (gfStatus == 1) { overLimit = true; return; }
                            if (gfStatus == 2) return;
                        }
                    }
                    var seenCandGf = new HashSet<StationCellKey>();
                    var candGf = new List<StationCellKey>();
                    if (planIdx != null && planIdx.HasPlans) {
                        foreach (var e in planIdx.EntriesInBox(cFragGf.X0 - 0.1, cFragGf.Y0 - 0.1, cFragGf.X1 + 0.1, cFragGf.Y1 + 0.1, snapshot.GroundLevel)) {
                            if (!seenCandGf.Add(e.Key) || !IsSurface(e.Key)) continue;
                            candGf.Add(e.Key);
                        }
                    }
                    int cx0Gf = (int)Math.Floor(cFragGf.X0 - 0.1), cx1Gf = (int)Math.Floor(cFragGf.X1 + 0.1);
                    int cy0Gf = (int)Math.Floor(cFragGf.Y0 - 0.1), cy1Gf = (int)Math.Floor(cFragGf.Y1 + 0.1);
                    for (int gx = cx0Gf; gx <= cx1Gf; gx++) {
                        for (int gy = cy0Gf; gy <= cy1Gf; gy++) {
                            var gk = new StationCellKey(gx, gy, snapshot.GroundLevel);
                            if ((planIdx != null && planIdx.HasPlanAt(gk)) || !seenCandGf.Add(gk) || !IsSurface(gk)) continue;
                            candGf.Add(gk);
                        }
                    }
                    for (int ci = 0; ci < candGf.Count; ci++) {
                        var next = candGf[ci];
                        if (!Exposed(next) || InsetSurface(snapshot.ShapeAt(next), face) != 0d) continue;
                        if (NearHorizontalPlan(next)) {
                            var nFrags = ExposedHorizontalFrags(next);
                            for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                                if (SeenFragHas(next, nfi) || !HorizontalFragmentsShareEdge(cFragGf, nFrags[nfi])) continue;
                                MarkFrag(next, nfi);
                                queue.Enqueue(new FloodQueueItem(next, nfi));
                                int status = RecordCell(next);
                                if (status == 1) { overLimit = true; return; }
                                if (status == 2) return;
                            }
                        } else {
                            var nFrags = ExposedHorizontalFrags(next);
                            bool touches = false;
                            for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                                if (HorizontalFragmentsShareEdge(cFragGf, nFrags[nfi])) { touches = true; break; }
                            }
                            if (!touches) continue;
                            seenMask.TryGetValue(next, out var prevMask);
                            if ((prevMask & 3) == 3) continue;
                            seenMask[next] = prevMask | 3;
                            queue.Enqueue(new FloodQueueItem(next, 0));
                            int status = RecordCell(next);
                            if (status == 1) { overLimit = true; return; }
                            if (status == 2) return;
                        }
                    }
                    continue;
                }

                var current = item.Cell;
                int curTag = item.Tag;
                var inset = InsetSurface(snapshot.ShapeAt(current), face);
                if (NearHorizontalPlan(current)) {
                    var cFrags = ExposedHorizontalFrags(current);
                    if (curTag < 0 || curTag >= cFrags.Count) continue;
                    var cFrag = cFrags[curTag];
                    if (current.Z == snapshot.GroundLevel && gfLayer != null && inset == 0d) {
                        var gfNeighbors = gfLayer.TilesInBox(cFrag.X0 - 0.1, cFrag.Y0 - 0.1, cFrag.X1 + 0.1, cFrag.Y1 + 0.1);
                        for (int ni = 0; ni < gfNeighbors.Count; ni++) {
                            var nb = gfNeighbors[ni];
                            var nFrags = ExposedGfFrags(nb);
                            for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                                if (SeenGfFragHas(nb.Key, nfi) || !HorizontalFragmentsShareEdge(cFrag, nFrags[nfi])) continue;
                                MarkGfFrag(nb.Key, nfi);
                                queue.Enqueue(new FloodQueueItem(nb, nfi));
                                int gfStatus = RecordGf(nb);
                                if (gfStatus == 1) { overLimit = true; return; }
                                if (gfStatus == 2) return;
                            }
                        }
                    }
                    var seenCand = new HashSet<StationCellKey> { current };
                    var candidates = new List<StationCellKey>();
                    if (planIdx != null && planIdx.HasPlans) {
                        foreach (var e in planIdx.EntriesInBox(cFrag.X0 - 0.1, cFrag.Y0 - 0.1, cFrag.X1 + 0.1, cFrag.Y1 + 0.1, current.Z)) {
                            if (!seenCand.Add(e.Key) || !IsSurface(e.Key)) continue;
                            candidates.Add(e.Key);
                        }
                    }
                    int cx0 = (int)Math.Floor(cFrag.X0 - 0.1), cx1 = (int)Math.Floor(cFrag.X1 + 0.1);
                    int cy0 = (int)Math.Floor(cFrag.Y0 - 0.1), cy1 = (int)Math.Floor(cFrag.Y1 + 0.1);
                    for (int gx = cx0; gx <= cx1; gx++) {
                        for (int gy = cy0; gy <= cy1; gy++) {
                            var gk = new StationCellKey(gx, gy, current.Z);
                            if ((planIdx != null && planIdx.HasPlanAt(gk)) || !seenCand.Add(gk) || !IsSurface(gk)) continue;
                            candidates.Add(gk);
                        }
                    }
                    bool curIsPlan = planIdx != null && planIdx.HasPlanAt(current);
                    for (int ci = 0; ci < candidates.Count; ci++) {
                        var next = candidates[ci];
                        if (!Exposed(next) || InsetSurface(snapshot.ShapeAt(next), face) != inset) continue;
                        if (inset == 0d && !curIsPlan && !(planIdx != null && planIdx.HasPlanAt(next)) &&
                            Math.Abs(next.X - current.X) + Math.Abs(next.Y - current.Y) == 1 &&
                            PartitionBlocksEdge(snapshot, stepX, stepY, stepZ, current, next.X - current.X, next.Y - current.Y, 0)) continue;
                        if (NearHorizontalPlan(next)) {
                            var nFrags = ExposedHorizontalFrags(next);
                            for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                                if (SeenFragHas(next, nfi) || !HorizontalFragmentsShareEdge(cFrag, nFrags[nfi])) continue;
                                MarkFrag(next, nfi);
                                queue.Enqueue(new FloodQueueItem(next, nfi));
                                int fragStatus = RecordCell(next);
                                if (fragStatus == 1) { overLimit = true; return; }
                                if (fragStatus == 2) return;
                            }
                        } else {
                            var nFrags = ExposedHorizontalFrags(next);
                            bool touches = false;
                            for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                                if (HorizontalFragmentsShareEdge(cFrag, nFrags[nfi])) { touches = true; break; }
                            }
                            if (!touches) continue;
                            var splitB = CellSplit(next, inset);
                            int nextSide = 0;
                            if (splitB != 0) {
                                int move = splitB == 1 ? next.X - current.X : next.Y - current.Y;
                                if (move > 0) nextSide = -1;
                                else if (move < 0) nextSide = 1;
                            }
                            int bit = nextSide < 0 ? 1 : nextSide > 0 ? 2 : 3;
                            seenMask.TryGetValue(next, out var prevMask);
                            if ((prevMask & bit) == bit) continue;
                            seenMask[next] = prevMask | bit;
                            queue.Enqueue(new FloodQueueItem(next, nextSide));
                            int flatStatus = RecordCell(next);
                            if (flatStatus == 1) { overLimit = true; return; }
                            if (flatStatus == 2) return;
                        }
                    }
                    continue;
                }
                if (vertical && planIdx != null && planIdx.HasPlans &&
                    (planIdx.HasPlanAt(current) || planIdx.HasPlanNear(current.X, current.Y, current.Z))) {
                    var planNbs = PlanSurfaceNeighbors(snapshot, planIdx, groundIsSurface, Occupied, face, current);
                    for (int ni = 0; ni < planNbs.Count; ni++) {
                        var next = planNbs[ni];
                        if (seen.Contains(next) || !Exposed(next) || InsetSurface(snapshot.ShapeAt(next), face) != inset) continue;
                        seenMask[next] = 3;
                        queue.Enqueue(new FloodQueueItem(next, 0));
                        int vertStatus = RecordCell(next);
                        if (vertStatus == 1) { overLimit = true; return; }
                        if (vertStatus == 2) return;
                    }
                    continue;
                }
                int curSide = curTag;
                var splitA = CellSplit(current, inset);
                foreach (var (dx, dy, dz) in steps) {
                    if (splitA != 0 && curSide != 0) {
                        var move = splitA == 1 ? dx : dy;
                        if (move != 0 && move != curSide) continue;
                    }
                    var next = new StationCellKey(current.X + dx, current.Y + dy, current.Z + dz);
                    if (!Exposed(next)) continue;
                    if (InsetSurface(snapshot.ShapeAt(next), face) != inset) continue;
                    if (inset == 0d && PartitionBlocksEdge(snapshot, stepX, stepY, stepZ, current, dx, dy, dz)) continue;
                    if (NearHorizontalPlan(next)) {
                        var cFrags = ExposedHorizontalFrags(current);
                        var nFrags = ExposedHorizontalFrags(next);
                        for (int nfi = 0; nfi < nFrags.Count; nfi++) {
                            if (SeenFragHas(next, nfi)) continue;
                            bool touches = false;
                            for (int cfi = 0; cfi < cFrags.Count; cfi++) {
                                if (HorizontalFragmentsShareEdge(cFrags[cfi], nFrags[nfi])) { touches = true; break; }
                            }
                            if (!touches) continue;
                            MarkFrag(next, nfi);
                            queue.Enqueue(new FloodQueueItem(next, nfi));
                            int enterStatus = RecordCell(next);
                            if (enterStatus == 1) { overLimit = true; return; }
                            if (enterStatus == 2) return;
                        }
                        continue;
                    }
                    if (!SharedFaceEdgeOpen(snapshot, Occupied, face, stepX, stepY, stepZ, vertical, anchorIsPlan, inset, current, next, dx, dy, dz)) continue;
                    var splitB = CellSplit(next, inset);
                    int nextSide = 0;
                    if (splitB != 0) {
                        var move = splitB == 1 ? dx : dy;
                        if (move > 0) nextSide = -1;
                        else if (move < 0) nextSide = 1;
                        else if (splitA == splitB) nextSide = curSide;
                    }
                    int bit = nextSide < 0 ? 1 : nextSide > 0 ? 2 : 3;
                    seenMask.TryGetValue(next, out var prevMask);
                    if ((prevMask & bit) == bit) continue;
                    seenMask[next] = prevMask | bit;
                    queue.Enqueue(new FloodQueueItem(next, nextSide));
                    int stepStatus = RecordCell(next);
                    if (stepStatus == 1) { overLimit = true; return; }
                    if (stepStatus == 2) return;
                }
            }
            if (isCancelled == null || !isCancelled()) {
                if (batch.Count > 0) onBatch?.Invoke(batch);
                if (gfBatch != null && gfBatch.Count > 0) onGroundFaceBatch?.Invoke(gfBatch);
            }
        }

        static bool OccluderContains(StationCellShape shape, StationSlopePatch[] patches, double px, double py, double pz) {
            if (!StationCellRules.Contains(shape, new StationCellPoint(px, py, pz))) return false;
            if (patches != null) {
                const double eps = 1e-8;
                for (var i = 0; i < patches.Length; i++) {
                    var p = patches[i];
                    if (px < p.X0 - eps || px > p.X1 + eps || py < p.Y0 - eps || py > p.Y1 + eps) continue;
                    var h = p.Lo + (p.Hi - p.Lo) * (p.Axis == 'x' ? px : py);
                    if (p.HasBase) h = Math.Max(p.Base, h);
                    if (pz > h + eps || (pz == 0d && h <= eps)) return false;
                }
            }
            return true;
        }

        static bool SharedFaceEdgeOpen(
            StationPaintSnapshot snapshot,
            Func<StationCellKey, bool> occupied,
            StationFace face,
            int stepX,
            int stepY,
            int stepZ,
            bool vertical,
            bool anchorIsPlan,
            double faceInset,
            StationCellKey current,
            StationCellKey next,
            int dx,
            int dy,
            int dz) {
            if (anchorIsPlan) return true;
            var shapeA = snapshot.ShapeAt(current);
            var shapeB = snapshot.ShapeAt(next);
            if (faceInset > 0d) {
                var planeX = stepX > 0 ? 1d - faceInset : faceInset;
                var planeY = stepY > 0 ? 1d - faceInset : faceInset;
                for (int s = 0; s < 4; s++) {
                    var t = 0.125 + s * 0.25;
                    var solidX = stepX != 0 ? planeX - 0.125 * stepX : dx != 0 ? (dx > 0 ? 1d : 0d) : t;
                    var solidY = stepY != 0 ? planeY - 0.125 * stepY : dy != 0 ? (dy > 0 ? 1d : 0d) : t;
                    var solidZ = dz != 0 ? (dz > 0 ? 1d : 0d) : t;
                    var openX = stepX != 0 ? planeX + 0.125 * stepX : solidX;
                    var openY = stepY != 0 ? planeY + 0.125 * stepY : solidY;
                    var openA = StationCellRules.Contains(shapeA, new StationCellPoint(solidX, solidY, solidZ))
                        && !StationCellRules.Contains(shapeA, new StationCellPoint(openX, openY, solidZ));
                    if (!openA) continue;
                    var openB = StationCellRules.Contains(shapeB, new StationCellPoint(solidX - dx, solidY - dy, solidZ - dz))
                        && !StationCellRules.Contains(shapeB, new StationCellPoint(openX - dx, openY - dy, solidZ - dz));
                    if (openB) return true;
                }
                return false;
            }
            var slopeA = shapeA.IsTriangle && StationCellRules.TriangleSlopeFace(shapeA.Triangle, shapeA.Side) == face;
            var slopeB = shapeB.IsTriangle && StationCellRules.TriangleSlopeFace(shapeB.Triangle, shapeB.Side) == face;
            var occKeyA = new StationCellKey(current.X + stepX, current.Y + stepY, current.Z + stepZ);
            var occKeyB = new StationCellKey(next.X + stepX, next.Y + stepY, next.Z + stepZ);
            var occA = !slopeA && occupied(occKeyA);
            var occB = !slopeB && occupied(occKeyB);
            if (shapeA.IsFull && shapeB.IsFull && !occA && !occB) return true;
            var shapeOccA = occA ? snapshot.ShapeAt(occKeyA) : StationCellShape.Full;
            var shapeOccB = occB ? snapshot.ShapeAt(occKeyB) : StationCellShape.Full;
            var patchesOccA = vertical && occA ? snapshot.SlopePatchesAt(occKeyA) : null;
            var patchesOccB = vertical && occB ? snapshot.SlopePatchesAt(occKeyB) : null;
            var sampleCount = vertical && dz == 0 && (patchesOccA != null || patchesOccB != null) ? 5 : 4;
            for (int s = 0; s < sampleCount; s++) {
                var t = s < 4 ? (0.125 + s * 0.25) : 0.999;
                var ax = stepX != 0 ? (stepX > 0 ? 1d : 0d) : dx != 0 ? (dx > 0 ? 1d : 0d) : t;
                var ay = stepY != 0 ? (stepY > 0 ? 1d : 0d) : dy != 0 ? (dy > 0 ? 1d : 0d) : t;
                var az = stepZ != 0 ? (stepZ > 0 ? 1d : 0d) : dz != 0 ? (dz > 0 ? 1d : 0d) : t;
                var openA = (slopeA || StationCellRules.Contains(shapeA, new StationCellPoint(ax, ay, az)))
                    && !(occA && OccluderContains(shapeOccA, patchesOccA, ax - stepX, ay - stepY, az - stepZ));
                if (!openA) continue;
                var bx = ax - dx;
                var by = ay - dy;
                var bz = az - dz;
                var openB = (slopeB || StationCellRules.Contains(shapeB, new StationCellPoint(bx, by, bz)))
                    && !(occB && OccluderContains(shapeOccB, patchesOccB, bx - stepX, by - stepY, bz - stepZ));
                if (openB) return true;
            }
            return false;
        }

        static bool IsPlanSlope(StationCellShape shape, StationFace face, out StationWallSide side) {
            if (shape.IsTriangle && shape.Triangle == StationTriangleKind.Plan &&
                StationCellRules.TriangleSlopeFace(shape.Triangle, shape.Side) == face) {
                side = shape.Side;
                return true;
            }
            side = StationWallSide.N;
            return false;
        }

        /// <summary>
        /// Detect whether <paramref name="anchor"/> belongs to an unambiguous rectangular
        /// full-block cuboid volume (`整块`) and return all of its exposed exterior faces.
        /// Returns an empty list (refusal) whenever the cell cannot be unambiguously assigned
        /// to a rectangular cuboid (L/T/U walls, hollow perimeters, doorway/stepped walls,
        /// floors with structures on them, cut shapes, suspended ceilings, or virtual ground).
        /// </summary>
        public static List<StationFaceTarget> VolumeFaces(StationPaintSnapshot snapshot, StationCellKey anchor, int maxCells = 0) =>
            VolumeFaces(snapshot, anchor, out _, maxCells);

        public static List<StationFaceTarget> VolumeFaces(StationPaintSnapshot snapshot, StationCellKey anchor, out bool overLimit, int maxCells = 0) {
            overLimit = false;
            var result = new List<StationFaceTarget>();
            if (snapshot == null) return result;
            var limit = maxCells > 0 ? maxCells : MaxPaintCells;
            var planIdx = snapshot.PlanIndex;
            var anchorRec = planIdx != null && planIdx.TryGetPlanCell(anchor, out var pc0) ? pc0 : null;
            int anchorAxis = anchorRec?.Axis ?? 0;
            if (anchorRec != null && anchorRec.HasPatches) return result;

            StationCellKey ToWorld(int u, int v, int pz) {
                if (anchorAxis == 0) return new StationCellKey(u, v, pz);
                var w = StationBlockAxis.AxisAddress(anchorAxis, u, v, pz, inverse: false);
                return new StationCellKey(w.X, w.Y, pz);
            }
            bool IsVolumeCell(int u, int v, int pz) {
                var key = ToWorld(u, v, pz);
                if (!snapshot.HasExplicitSolid(key) || snapshot.IsSuspendedCeiling(key) || !snapshot.ShapeAt(key).IsFull) return false;
                if (planIdx != null && planIdx.TryGetPlanCell(key, out var pc)) {
                    return anchorAxis != 0 && pc.Axis == anchorAxis && !pc.HasPatches;
                }
                return anchorAxis == 0;
            }
            bool IsAnySolidKey(StationCellKey key) =>
                (!snapshot.IsSuspendedCeiling(key) && snapshot.HasExplicitSolid(key)) || snapshot.IsVirtualGround(key);
            bool IsAnySolid(int u, int v, int pz) => IsAnySolidKey(ToWorld(u, v, pz));

            var localAnchor = anchorAxis != 0
                ? StationBlockAxis.AxisAddress(anchorAxis, anchor.X, anchor.Y, anchor.Z, inverse: true)
                : new AxisGridTile(anchor.X, anchor.Y, anchor.Z);
            if (!IsVolumeCell(localAnchor.X, localAnchor.Y, anchor.Z)) return result;

            var seen = new HashSet<(int U, int V)> { (localAnchor.X, localAnchor.Y) };
            var queue = new Stack<(int U, int V)>();
            queue.Push((localAnchor.X, localAnchor.Y));
            int x0 = localAnchor.X, x1 = localAnchor.X, y0 = localAnchor.Y, y1 = localAnchor.Y, z = anchor.Z;
            while (queue.Count > 0) {
                var cur = queue.Pop();
                if (cur.U < x0) x0 = cur.U;
                if (cur.U > x1) x1 = cur.U;
                if (cur.V < y0) y0 = cur.V;
                if (cur.V > y1) y1 = cur.V;
                for (int d = 0; d < 4; d++) {
                    int nu = cur.U + (d == 0 ? 1 : d == 1 ? -1 : 0);
                    int nv = cur.V + (d == 2 ? 1 : d == 3 ? -1 : 0);
                    if (seen.Contains((nu, nv)) || !IsAnySolid(nu, nv, z)) continue;
                    if (!IsVolumeCell(nu, nv, z)) return result;
                    seen.Add((nu, nv));
                    if (seen.Count > MaxVolumeFootprint) return result;
                    queue.Push((nu, nv));
                }
            }
            int area = (x1 - x0 + 1) * (y1 - y0 + 1);
            if (seen.Count != area) return result;

            bool LayerMatches(int pz) {
                for (int px = x0; px <= x1; px++)
                    for (int py = y0; py <= y1; py++)
                        if (!IsVolumeCell(px, py, pz)) return false;
                for (int px = x0; px <= x1; px++)
                    if (IsAnySolid(px, y0 - 1, pz) || IsAnySolid(px, y1 + 1, pz))
                        return false;
                for (int py = y0; py <= y1; py++)
                    if (IsAnySolid(x0 - 1, py, pz) || IsAnySolid(x1 + 1, py, pz))
                        return false;
                return true;
            }

            int z0 = z;
            while (LayerMatches(z0 - 1)) {
                z0--;
                if (z - z0 + 1 > MaxVolumeHeight) return result;
            }

            int z1 = z;
            while (LayerMatches(z1 + 1)) {
                z1++;
                if (z1 - z0 + 1 > MaxVolumeHeight) { overLimit = true; return result; }
            }
            if ((long)area * (z1 - z0 + 1) > limit) { overLimit = true; return result; }

            for (int pz = z0; pz <= z1; pz++) {
                for (int py = y0; py <= y1; py++) {
                    result.Add(new StationFaceTarget(ToWorld(x0, py, pz), StationFace.W));
                    result.Add(new StationFaceTarget(ToWorld(x1, py, pz), StationFace.E));
                }
                for (int px = x0; px <= x1; px++) {
                    result.Add(new StationFaceTarget(ToWorld(px, y0, pz), StationFace.S));
                    result.Add(new StationFaceTarget(ToWorld(px, y1, pz), StationFace.N));
                }
            }
            bool hasPlans = planIdx != null && planIdx.HasPlans;
            for (int px = x0; px <= x1; px++) {
                for (int py = y0; py <= y1; py++) {
                    var botCell = ToWorld(px, py, z0);
                    var topCell = ToWorld(px, py, z1);
                    if (hasPlans
                        ? FacePresentCore(snapshot, botCell, StationFace.Bottom, groundIsSurface: false, IsAnySolidKey)
                        : !IsAnySolid(px, py, z0 - 1))
                        result.Add(new StationFaceTarget(botCell, StationFace.Bottom));
                    if (hasPlans
                        ? FacePresentCore(snapshot, topCell, StationFace.Top, groundIsSurface: false, IsAnySolidKey)
                        : !IsAnySolid(px, py, z1 + 1))
                        result.Add(new StationFaceTarget(topCell, StationFace.Top));
                }
            }
            return result;
        }

        public static void VolumeFacesProgressive(
            StationPaintSnapshot snapshot,
            StationCellKey anchor,
            StationFace anchorFace,
            Action<List<StationFaceTarget>> onBatch,
            Func<bool> isCancelled,
            out bool overLimit,
            out bool validVolume,
            int maxCells = 0) {
            overLimit = false;
            validVolume = false;
            if (!IsVolumeCandidateCell(snapshot, anchor)) return;
            var limit = maxCells > 0 ? maxCells : MaxPaintCells;
            var planIdx = snapshot.PlanIndex;
            var anchorRec = planIdx != null && planIdx.TryGetPlanCell(anchor, out var pc0) ? pc0 : null;
            int anchorAxis = anchorRec?.Axis ?? 0;
            if (anchorRec != null && anchorRec.HasPatches) return;

            StationCellKey ToWorld(int u, int v, int pz) {
                if (anchorAxis == 0) return new StationCellKey(u, v, pz);
                var w = StationBlockAxis.AxisAddress(anchorAxis, u, v, pz, inverse: false);
                return new StationCellKey(w.X, w.Y, pz);
            }
            bool IsVolumeCell(int u, int v, int pz) {
                var key = ToWorld(u, v, pz);
                if (!snapshot.HasExplicitSolid(key) || snapshot.IsSuspendedCeiling(key) || !snapshot.ShapeAt(key).IsFull) return false;
                if (planIdx != null && planIdx.TryGetPlanCell(key, out var pc)) {
                    return anchorAxis != 0 && pc.Axis == anchorAxis && !pc.HasPatches;
                }
                return anchorAxis == 0;
            }
            bool IsAnySolidKey(StationCellKey key) =>
                (!snapshot.IsSuspendedCeiling(key) && snapshot.HasExplicitSolid(key)) || snapshot.IsVirtualGround(key);
            bool IsAnySolid(int u, int v, int pz) => IsAnySolidKey(ToWorld(u, v, pz));

            var localAnchor = anchorAxis != 0
                ? StationBlockAxis.AxisAddress(anchorAxis, anchor.X, anchor.Y, anchor.Z, inverse: true)
                : new AxisGridTile(anchor.X, anchor.Y, anchor.Z);
            if (!IsVolumeCell(localAnchor.X, localAnchor.Y, anchor.Z)) return;

            var seen = new HashSet<(int U, int V)> { (localAnchor.X, localAnchor.Y) };
            var queue = new Queue<(int U, int V)>();
            queue.Enqueue((localAnchor.X, localAnchor.Y));
            int x0 = localAnchor.X, x1 = localAnchor.X, y0 = localAnchor.Y, y1 = localAnchor.Y, z = anchor.Z;
            int pops = 0;
            while (queue.Count > 0) {
                if ((++pops & 63) == 0 && isCancelled != null && isCancelled()) return;
                var cur = queue.Dequeue();
                if (cur.U < x0) x0 = cur.U;
                if (cur.U > x1) x1 = cur.U;
                if (cur.V < y0) y0 = cur.V;
                if (cur.V > y1) y1 = cur.V;
                for (int d = 0; d < 4; d++) {
                    int nu = cur.U + (d == 0 ? 1 : d == 1 ? -1 : 0);
                    int nv = cur.V + (d == 2 ? 1 : d == 3 ? -1 : 0);
                    if (seen.Contains((nu, nv)) || !IsAnySolid(nu, nv, z)) continue;
                    if (!IsVolumeCell(nu, nv, z)) return;
                    seen.Add((nu, nv));
                    if (seen.Count > MaxVolumeFootprint) return;
                    queue.Enqueue((nu, nv));
                }
            }
            int area = (x1 - x0 + 1) * (y1 - y0 + 1);
            if (seen.Count != area) return;

            bool LayerMatches(int pz) {
                for (int px = x0; px <= x1; px++)
                    for (int py = y0; py <= y1; py++)
                        if (!IsVolumeCell(px, py, pz)) return false;
                for (int px = x0; px <= x1; px++)
                    if (IsAnySolid(px, y0 - 1, pz) || IsAnySolid(px, y1 + 1, pz))
                        return false;
                for (int py = y0; py <= y1; py++)
                    if (IsAnySolid(x0 - 1, py, pz) || IsAnySolid(x1 + 1, py, pz))
                        return false;
                return true;
            }

            int z0 = z;
            while (LayerMatches(z0 - 1)) {
                if (isCancelled != null && isCancelled()) return;
                z0--;
                if (z - z0 + 1 > MaxVolumeHeight) return;
            }

            int z1 = z;
            while (LayerMatches(z1 + 1)) {
                if (isCancelled != null && isCancelled()) return;
                z1++;
                if (z1 - z0 + 1 > MaxVolumeHeight) { overLimit = true; return; }
            }
            if ((long)area * (z1 - z0 + 1) > limit) { overLimit = true; return; }

            validVolume = true;
            int batchIndex = 0;
            int targetBatchSize = ProgressiveBatchSize(batchIndex);
            var batch = new List<StationFaceTarget>(targetBatchSize);
            bool aborted = false;

            void Emit(int u, int v, int pz, StationFace face) {
                if (aborted) return;
                var cell = ToWorld(u, v, pz);
                if (cell.Equals(anchor) && face == anchorFace) return;
                batch.Add(new StationFaceTarget(cell, face));
                if (batch.Count >= targetBatchSize) {
                    if (isCancelled != null && isCancelled()) { aborted = true; return; }
                    onBatch?.Invoke(batch);
                    batchIndex++;
                    targetBatchSize = ProgressiveBatchSize(batchIndex);
                    batch = new List<StationFaceTarget>(targetBatchSize);
                }
            }

            bool hasPlans = planIdx != null && planIdx.HasPlans;
            void EmitLayer(int pz) {
                for (int py = y0; py <= y1 && !aborted; py++) {
                    Emit(x0, py, pz, StationFace.W);
                    Emit(x1, py, pz, StationFace.E);
                }
                for (int px = x0; px <= x1 && !aborted; px++) {
                    Emit(px, y0, pz, StationFace.S);
                    Emit(px, y1, pz, StationFace.N);
                }
                if (pz == z0 && !aborted) {
                    for (int px = x0; px <= x1 && !aborted; px++)
                        for (int py = y0; py <= y1 && !aborted; py++) {
                            var botCell = ToWorld(px, py, z0);
                            if (hasPlans
                                ? FacePresentCore(snapshot, botCell, StationFace.Bottom, groundIsSurface: false, IsAnySolidKey)
                                : !IsAnySolid(px, py, z0 - 1))
                                Emit(px, py, z0, StationFace.Bottom);
                        }
                }
                if (pz == z1 && !aborted) {
                    for (int px = x0; px <= x1 && !aborted; px++)
                        for (int py = y0; py <= y1 && !aborted; py++) {
                            var topCell = ToWorld(px, py, z1);
                            if (hasPlans
                                ? FacePresentCore(snapshot, topCell, StationFace.Top, groundIsSurface: false, IsAnySolidKey)
                                : !IsAnySolid(px, py, z1 + 1))
                                Emit(px, py, z1, StationFace.Top);
                        }
                }
            }

            // Radiate layer-by-layer outward from the hovered anchor's Z level.
            EmitLayer(z);
            for (int offset = 1; !aborted; offset++) {
                bool any = false;
                if (z + offset <= z1) { any = true; EmitLayer(z + offset); }
                if (z - offset >= z0) { any = true; EmitLayer(z - offset); }
                if (!any) break;
            }
            if (!aborted && batch.Count > 0 && (isCancelled == null || !isCancelled())) {
                onBatch?.Invoke(batch);
            }
        }

        const int PartSplitX = 1;
        const int PartSplitY = 2;
        const int PartEdgeW = 4;
        const int PartEdgeE = 8;
        const int PartEdgeS = 16;
        const int PartEdgeN = 32;

        static void RotateLocalInt(int dx, int dy, int rot, out int rx, out int ry) {
            switch (((rot % 4) + 4) % 4) {
                case 1: rx = -dy; ry = dx; return;
                case 2: rx = -dx; ry = -dy; return;
                case 3: rx = dy; ry = -dx; return;
                default: rx = dx; ry = dy; return;
            }
        }

        internal static Dictionary<StationCellKey, int> BuildPartitionMap(IReadOnlyList<StationModuleRecord> modules) {
            if (modules == null || modules.Count == 0) return null;
            Dictionary<StationCellKey, int> map = null;
            void Add(int x, int y, int z, int flag) {
                if (map == null) map = new Dictionary<StationCellKey, int>();
                var k = new StationCellKey(x, y, z);
                map.TryGetValue(k, out var cur);
                map[k] = cur | flag;
            }
            for (int mi = 0; mi < modules.Count; mi++) {
                var m = modules[mi];
                if (m == null) continue;
                if (m.Type == "pillar" && m.Config.Text("size") == "thick") {
                    int h = Math.Max(1, (int)Math.Round(m.Config.Number("height", 4)));
                    for (int dz = 1; dz <= h; dz++) Add(m.X, m.Y, m.Z + dz, PartSplitX | PartSplitY);
                    continue;
                }
                bool isDoor = m.Type == "door";
                bool isCurtain = false;
                int height = 2;
                if (isDoor) {
                    height = Math.Max(2, (int)Math.Round(m.Config.Number("height", 2)));
                } else if (m.Type == "glass") {
                    var variant = m.Config.Text("variant");
                    bool hasCurtainH = m.Config.Has("curtainHeight");
                    int ch = hasCurtainH ? (int)Math.Round(m.Config.Number("curtainHeight", 4)) : 4;
                    isCurtain = hasCurtainH || variant == "1x4" || variant == "2x4" || variant == "3x4" || variant == "4x4";
                    height = hasCurtainH ? Math.Max(2, ch) : 4;
                }
                if (!isDoor && !isCurtain) continue;
                int w = Math.Max(1, (int)Math.Round((double)m.Width));
                int rot = ((m.Rotation % 4) + 4) % 4;
                var align = m.Config.Text("align");
                if (string.IsNullOrEmpty(align)) align = "edge";
                int flag;
                if (align == "center") {
                    flag = (rot == 1 || rot == 3) ? PartSplitX : PartSplitY;
                } else {
                    RotateLocalInt(0, align == "front" ? 1 : -1, rot, out var ex, out var ey);
                    flag = ex < 0 ? PartEdgeW : ex > 0 ? PartEdgeE : ey < 0 ? PartEdgeS : PartEdgeN;
                }
                for (int i = 0; i < w; i++) {
                    RotateLocalInt(i, 0, rot, out var rx, out var ry);
                    for (int dz = 1; dz <= height; dz++) Add(m.X + rx, m.Y + ry, m.Z + dz, flag);
                }
            }
            return map;
        }

        static bool PartitionBlocksEdge(StationPaintSnapshot snapshot, int stepX, int stepY, int stepZ,
            StationCellKey current, int dx, int dy, int dz) {
            if (!snapshot.HasPartitions || dz != 0) return false;
            var flagsA = snapshot.PartitionFlagsAt(new StationCellKey(current.X + stepX, current.Y + stepY, current.Z + stepZ));
            var flagsB = snapshot.PartitionFlagsAt(new StationCellKey(current.X + dx + stepX, current.Y + dy + stepY, current.Z + dz + stepZ));
            if (dx > 0) return (flagsA & PartEdgeE) != 0 || (flagsB & PartEdgeW) != 0;
            if (dx < 0) return (flagsA & PartEdgeW) != 0 || (flagsB & PartEdgeE) != 0;
            if (dy > 0) return (flagsA & PartEdgeN) != 0 || (flagsB & PartEdgeS) != 0;
            if (dy < 0) return (flagsA & PartEdgeS) != 0 || (flagsB & PartEdgeN) != 0;
            return false;
        }

        /// <summary>Returns 1 if an occluder or partition module splits the face along X, 2 along Y, or 0 otherwise.</summary>
        static int CellFaceSplit(StationCellShape shapeA, StationCellShape shapeOcc, bool occSolid,
            StationSlopePatch[] patchesOcc, int partFlags, StationFace face) {
            if (partFlags != 0) {
                if ((face == StationFace.N || face == StationFace.S) && (partFlags & PartSplitX) != 0) return 1;
                if ((face == StationFace.E || face == StationFace.W) && (partFlags & PartSplitY) != 0) return 2;
                if (face == StationFace.Top || face == StationFace.Bottom) {
                    if ((partFlags & PartSplitX) != 0 && (partFlags & PartSplitY) == 0) return 1;
                    if ((partFlags & PartSplitY) != 0 && (partFlags & PartSplitX) == 0) return 2;
                }
            }
            if (!occSolid || shapeOcc.IsFull) return 0;
            if (patchesOcc != null && patchesOcc.Length > 0) return 0;
            if (shapeOcc.IsTriangle || shapeOcc.Kind == StationShapeKind.Cuts) return 0;
            var ob = StationCellRules.Bounds(shapeOcc);
            var fb = StationCellRules.Bounds(shapeA);
            const double eps = 1e-6;
            if (face == StationFace.N || face == StationFace.S) {
                bool touches = face == StationFace.N ? ob.Y0 <= eps : ob.Y1 >= 1d - eps;
                return touches && ob.X0 > fb.X0 + eps && ob.X1 < fb.X1 - eps ? 1 : 0;
            }
            if (face == StationFace.E || face == StationFace.W) {
                bool touches = face == StationFace.E ? ob.X0 <= eps : ob.X1 >= 1d - eps;
                return touches && ob.Y0 > fb.Y0 + eps && ob.Y1 < fb.Y1 - eps ? 2 : 0;
            }
            if (ob.Y0 <= fb.Y0 + eps && ob.Y1 >= fb.Y1 - eps && ob.X0 > fb.X0 + eps && ob.X1 < fb.X1 - eps) return 1;
            if (ob.X0 <= fb.X0 + eps && ob.X1 >= fb.X1 - eps && ob.Y0 > fb.Y0 + eps && ob.Y1 < fb.Y1 - eps) return 2;
            return 0;
        }

        /// <summary>Inset distance of a cell's presented face inside its own cell (`0`, `0.25`, or `0.5`).</summary>
        static double InsetSurface(StationCellShape shape, StationFace face) =>
            StationCellRules.InnerFaceInset(shape, face);

        /// <summary>
        /// Resolve and validate one brush action. The returned writes are the edit the
        /// host commits; this never mutates the snapshot. Validation order matches the
        /// host's: revision first, then the resolved surface, then the region.
        /// </summary>
        public static StationPaintResult Paint(StationPaintSnapshot snapshot, StationPaintRequest request) {
            if (snapshot == null) throw new ArgumentNullException(nameof(snapshot));
            if (request == null) throw new ArgumentNullException(nameof(request));
            var result = new StationPaintResult {
                Mode = request.Mode,
                Finish = request.Mode == StationPaintMode.Erase ? null : request.Finish,
                ExpectedRevision = request.ExpectedRevision,
            };
            var anchor = new StationCellKey(request.X, request.Y, request.Z);
            result.Hit = new StationPaintPick(request.X, request.Y, request.Z, request.Face,
                request.HasGroundFace
                    ? snapshot.GroundFaceFinishOf(request.GroundFaceKey)
                    : snapshot.FinishOf(anchor, request.Face));
            if (request.ExpectedRevision >= 0 && snapshot.Revision >= 0 && request.ExpectedRevision != snapshot.Revision) {
                result.Code = "revision-mismatch";
                result.Message = "expected revision " + request.ExpectedRevision + ", committed " + snapshot.Revision;
                return result;
            }
            if (request.HasGroundFace) {
                if (!GroundFacePresent(snapshot, request.GroundFaceKey)) {
                    result.Code = "face-not-present";
                    result.Message = "no exposed ground face at " + request.GroundFaceKey;
                    return result;
                }
                if (request.Mode == StationPaintMode.Volume) {
                    result.Code = "not-a-block";
                    result.Message = "ground face is not part of a rectangular block volume";
                    return result;
                }
            } else if (!FacePresent(snapshot, anchor, request.Face)) {
                result.Code = "face-not-present";
                result.Message = "no exposed " + StationFaces.Name(request.Face) + " face at " + anchor;
                return result;
            }
            if (!request.HasGroundFace && request.Mode == StationPaintMode.Volume) {
                var volume = VolumeFaces(snapshot, anchor, out var volOverLimit);
                if (volOverLimit) {
                    result.Code = "over-limit";
                    result.Message = "volume exceeds maximum of " + MaxPaintCells + " cells";
                    return result;
                }
                if (volume.Count == 0) {
                    result.Code = "not-a-block";
                    result.Message = "cell at " + anchor + " is not part of a rectangular block volume";
                    return result;
                }
                var seenRegion = new HashSet<StationCellKey>();
                foreach (var target in volume) {
                    if (seenRegion.Add(target.Cell)) result.Region.Add(target.Cell);
                    if (snapshot.Find(target.Cell) != null && snapshot.FinishOf(target.Cell, target.Face) == request.Finish) continue;
                    result.Writes.Add(new StationFaceWrite(target.Cell.X, target.Cell.Y, target.Cell.Z, target.Face, request.Finish));
                }
                result.Accepted = true;
                result.Code = result.Writes.Count == 0 ? "no-change" : "ok";
                return result;
            }
            List<StationCellKey> region;
            List<StationGroundFaceKey> gfRegion = null;
            if (request.Mode == StationPaintMode.Surface) {
                region = FloodRegion(snapshot, anchor, request.Face, out var surfaceOverLimit, out gfRegion,
                    anchorGroundFace: request.HasGroundFace ? request.GroundFaceKey : (StationGroundFaceKey?)null);
                if (surfaceOverLimit) {
                    result.Code = "over-limit";
                    result.Message = "surface exceeds maximum of " + MaxPaintCells + " cells";
                    return result;
                }
                if (region.Count == 0 && (gfRegion == null || gfRegion.Count == 0)) {
                    // The source's `fillSurface` returns the same station, so the brush
                    // paints nothing: a visible surface the walk cannot start on (the
                    // street's top under a whole-surface brush) is a no-op, not a refusal.
                    result.Accepted = true;
                    result.Code = "no-change";
                    return result;
                }
            } else if (request.HasGroundFace) {
                region = new List<StationCellKey>(0);
                if (request.HasDragWorld) {
                    gfRegion = GroundFaceRectTargets(snapshot, request.GroundFaceKey,
                        request.DragWorldX, request.DragWorldY, out _, out _, out var rectOverLimit);
                    if (rectOverLimit) {
                        result.Code = "over-limit";
                        result.Message = "drag rectangle exceeds maximum of " + MaxPaintCells + " cells";
                        return result;
                    }
                } else {
                    gfRegion = new List<StationGroundFaceKey> { request.GroundFaceKey };
                }
            } else if (request.HasDrag) {
                var end = new StationCellKey(request.ToX, request.ToY, request.ToZ);
                var frame = StationEditFrame.Create(snapshot.PlanIndex, snapshot.Cells, anchor, end);
                if (PlaneCellCount(frame.A, frame.B, request.Face) > MaxPaintCells) {
                    result.Code = "over-limit";
                    result.Message = "drag rectangle exceeds maximum of " + MaxPaintCells + " cells";
                    return result;
                }
                region = FaceTargets(snapshot, frame.World(PlaneCells(frame.A, frame.B, request.Face)), request.Face);
            } else {
                region = new List<StationCellKey> { anchor };
            }
            result.Region = region;
            if (gfRegion != null && gfRegion.Count > 0) result.GroundFaceRegion = gfRegion;
            foreach (var cell in region) {
                if (request.Mode == StationPaintMode.Erase) {
                    // A hole is not a surface and a face with no override already wears
                    // the family default, so erasing it is not an undo step.
                    var record = snapshot.Find(cell);
                    if (record != null && record.Finish.TryGetValue(StationFaces.Name(request.Face), out var existing) && !string.IsNullOrEmpty(existing))
                        result.Writes.Add(new StationFaceWrite(cell.X, cell.Y, cell.Z, request.Face, null));
                    continue;
                }
                if (snapshot.Find(cell) != null && snapshot.FinishOf(cell, request.Face) == request.Finish) continue;
                var ground = snapshot.IsGround(cell);
                var paintGround = ground && request.Face == StationFace.Bottom;
                result.Writes.Add(new StationFaceWrite(cell.X, cell.Y, cell.Z, request.Face, request.Finish,
                    ground,
                    ground ? (request.Face == StationFace.Bottom ? "outside" : null) : null,
                    paintGround ? new[] { "painted-ground" } : null));
            }
            if (gfRegion != null) {
                for (int gi = 0; gi < gfRegion.Count; gi++) {
                    var gk = gfRegion[gi];
                    if (request.Mode == StationPaintMode.Erase) {
                        string defFin = StationGroundFaces.DefaultFinishFor(gk.Face);
                        var gfLayer = snapshot.GroundFaceField?.LayerFor(gk.Face);
                        string legacyFin = null;
                        if (gfLayer != null && gfLayer.ByKey.TryGetValue(gk, out var tile)) {
                            var legacyCell = snapshot.Find((int)Math.Floor(tile.Cx), (int)Math.Floor(tile.Cy), snapshot.GroundLevel);
                            if (legacyCell != null && legacyCell.IsSolid &&
                                legacyCell.Finish.TryGetValue(gk.Face, out var lf) && !string.IsNullOrEmpty(lf)) {
                                legacyFin = lf;
                            }
                        }
                        if (legacyFin != null && !string.Equals(legacyFin, defFin, StringComparison.Ordinal)) {
                            if (!string.Equals(snapshot.GroundFaceFinishOf(gk), defFin, StringComparison.Ordinal)) {
                                result.GroundFaceWrites.Add(StationGroundFaceWrite.Set(gk, defFin));
                            }
                        } else if (snapshot.GroundFaceFinishes.ContainsKey(gk)) {
                            result.GroundFaceWrites.Add(StationGroundFaceWrite.Erase(gk));
                        }
                        continue;
                    }
                    if (snapshot.GroundFaceFinishes.TryGetValue(gk, out var curExplicit)) {
                        if (string.Equals(curExplicit, request.Finish, StringComparison.Ordinal)) continue;
                    } else if (string.Equals(snapshot.GroundFaceFinishOf(gk), request.Finish, StringComparison.Ordinal)) {
                        continue;
                    }
                    result.GroundFaceWrites.Add(StationGroundFaceWrite.Set(gk, request.Finish));
                }
            }
            result.Accepted = true;
            result.Code = (result.Writes.Count == 0 && result.GroundFaceWrites.Count == 0) ? "no-change" : "ok";
            return result;
        }

        /// <summary>Hover: the paint target a mesh pick resolves to, without committing.</summary>
        public static StationPaintPick ResolveHover(StationPaintSnapshot snapshot, int x, int y, int z, StationFace face) {
            var key = new StationCellKey(x, y, z);
            return new StationPaintPick(x, y, z, face, snapshot.FinishOf(key, face));
        }
    }
}






