using System;
using System.Collections.Generic;
using System.Linq;
using Metro.Build;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Metro.Persistence {
    // Port of clearCeilingZoneLabels and clearContactFinishes. It operates on a
    // cloned candidate array and never mutates the caller's source JSON.
    public static class StationCellNormalization {
        internal sealed class Shape { public string kind, side, triangle; public int mask; }
        readonly struct Point { public readonly double x,y,z; public Point(double x,double y,double z){this.x=x;this.y=y;this.z=z;} }
        readonly struct Rect { public readonly double x0,x1,y0,y1; public Rect(double x0,double x1,double y0,double y1){this.x0=x0;this.x1=x1;this.y0=y0;this.y1=y1;} }
        internal static readonly (string face,int x,int y,int z)[] Directions = { ("e",1,0,0),("w",-1,0,0),("n",0,1,0),("s",0,-1,0),("top",0,0,1),("bottom",0,0,-1) };
        static readonly string[] Sides = { "n", "e", "s", "w" };
        static readonly int[] CornerMasks = { 1,2,4,8 }, HalfMasks = { 3,6,12,9 };
        static bool Tagged(JObject cell,string tag) => cell["tags"] is JArray tags && tags.Any(t => t.Type==JTokenType.String && (string)t==tag);
        static IEnumerable<string> Tags(JObject cell) {
            if (cell["tags"] == null || cell["tags"].Type == JTokenType.Null) yield break;
            if (!(cell["tags"] is JArray tags)) throw new FormatException("Invalid cell tags");
            foreach(var tag in tags) { if(tag.Type!=JTokenType.String)throw new FormatException("Invalid cell tag"); yield return (string)tag; }
        }
        static Shape ShapeOf(JObject cell) => ShapeOfTags(Tags(cell).ToArray());
        internal static Shape ShapeOfTags(IReadOnlyList<string> tags) {
            int mask=0;
            foreach(var tag in tags) {
                var split=tag.Split(':'); if(split.Length!=2) continue;
                int i=Array.IndexOf(Sides,split[1]); if(i<0)continue;
                if(split[0]=="half-wall")mask |= HalfMasks[i];
                else if(split[0]=="half-corner")mask |= CornerMasks[i];
            }
            if(mask!=0) {
                if(mask==15)return null;
                int h=Array.IndexOf(HalfMasks,mask); if(h>=0)return new Shape{kind="half",side=Sides[h],mask=mask};
                int c=Array.IndexOf(CornerMasks,mask); if(c>=0)return new Shape{kind="corner",side=Sides[c],mask=mask};
                return new Shape{kind="cuts",mask=mask};
            }
            foreach(var tag in tags) {
                if (tag == "half-wall:cx") return new Shape{kind="center-half",side="x"};
                if (tag == "half-wall:cy") return new Shape{kind="center-half",side="y"};
                if (tag == "half-corner:c") return new Shape{kind="center-corner"};
            }
            foreach(var tag in tags) {
                var split=tag.Split(':'); if(split.Length!=2 || Array.IndexOf(Sides,split[1])<0)continue;
                if(split[0]=="tri-upper" || split[0]=="tri-lower" || split[0]=="tri-plan")return new Shape{kind="triangle",side=split[1],triangle=split[0].Substring(4)};
            }
            return null;
        }
        static List<Rect> Rectangles(int mask) {
            var result=new List<Rect>(); int north=mask&3,south=mask&12;
            if(north!=0) result.Add(new Rect((north&1)!=0?0:.5,(north&2)!=0?1:.5,.5,1));
            if(south!=0) result.Add(new Rect((south&8)!=0?0:.5,(south&4)!=0?1:.5,0,.5));
            return result;
        }
        static Rect Bounds(Shape s) {
            if(s==null || s.kind=="triangle")return new Rect(0,1,0,1);
            if(s.kind=="center-half")return s.side=="y"?new Rect(.25,.75,0,1):new Rect(0,1,.25,.75);
            if(s.kind=="center-corner")return new Rect(.25,.75,.25,.75);
            var rects=Rectangles(s.mask);
            return new Rect(rects.Min(r=>r.x0),rects.Max(r=>r.x1),rects.Min(r=>r.y0),rects.Max(r=>r.y1));
        }
        static (int X, int Y) PlanCorner(Shape s) =>
            StationCellRules.PlanTriangleCorner((StationWallSide)Array.IndexOf(Sides, s.side));

        static bool Contains(Shape s,Point p) {
            if(s==null)return true;
            if(s.kind=="triangle") {
                if (s.triangle == "plan") {
                    var (cx, cy) = PlanCorner(s);
                    return Math.Abs(p.x - cx) + Math.Abs(p.y - cy) <= 1;
                }
                double h=s.side=="n"?p.y:s.side=="s"?1-p.y:s.side=="e"?p.x:1-p.x;
                return s.triangle=="upper"?p.z<=h:p.z>=1-h;
            }
            if(s.kind=="cuts") {
                if(p.z < -1e-9 || p.z > 1+1e-9 || p.x < -1e-9 || p.x > 1+1e-9 || p.y < -1e-9 || p.y > 1+1e-9)return false;
                int corner=p.y>=.5?(p.x>=.5?2:1):(p.x>=.5?4:8);
                return (s.mask&corner)!=0;
            }
            var b=Bounds(s);return p.x>=b.x0&&p.x<=b.x1&&p.y>=b.y0&&p.y<=b.y1;
        }
        static bool InnerFace(int m,string f) {
            bool n=(m&1)!=0,e=(m&2)!=0,s=(m&4)!=0,w=(m&8)!=0;
            return f=="e"?(n&&!e)||(w&&!s):f=="w"?(e&&!n)||(s&&!w):f=="n"?(w&&!n)||(s&&!e):f=="s"?(n&&!w)||(e&&!s):false;
        }
        static void Push(List<Point> points,double x0,double x1,double y0,double y1,double z0,double z1) {
            foreach(double x in new[]{x0,x1})foreach(double y in new[]{y0,y1})foreach(double z in new[]{z0,z1})points.Add(new Point(x,y,z));
        }
        static List<Point> Boundary(Shape s,string face) {
            var points=new List<Point>();
            if (s?.kind == "triangle") {
                var diagonal = s.triangle == "plan" ? (PlanCorner(s).X == 1 ? "w" : "e")
                    : s.triangle == "upper" ? "top" : "bottom";
                if (face == diagonal) return points;
            }
            if(s?.kind=="cuts") {
                foreach(var r in Rectangles(s.mask)) {
                    if(face=="top"||face=="bottom") { double z=face=="top"?1:0;Push(points,r.x0,r.x1,r.y0,r.y1,z,z); }
                    else if(face=="n"&&r.y1==1)Push(points,r.x0,r.x1,1,1,0,1);
                    else if(face=="s"&&r.y0==0)Push(points,r.x0,r.x1,0,0,0,1);
                    else if(face=="e"&&r.x1==1)Push(points,1,1,r.y0,r.y1,0,1);
                    else if(face=="w"&&r.x0==0)Push(points,0,0,r.y0,r.y1,0,1);
                }
                return points;
            }
            var b=Bounds(s);
            if((face=="e"&&b.x1<1)||(face=="w"&&b.x0>0)||(face=="n"&&b.y1<1)||(face=="s"&&b.y0>0))return points;
            double[] xs=face=="e"?new[]{1d}:face=="w"?new[]{0d}:new[]{b.x0,b.x1};
            double[] ys=face=="n"?new[]{1d}:face=="s"?new[]{0d}:new[]{b.y0,b.y1};
            double[] zs=face=="top"?new[]{1d}:face=="bottom"?new[]{0d}:new[]{0d,1d};
            foreach(var x in xs)foreach(var y in ys)foreach(var z in zs) {var p=new Point(x,y,z);if(Contains(s,p))points.Add(p);}
            if(points.Count<3)points.Clear();return points;
        }
        static StationCellShape ToCellShape(Shape shape) {
            if (shape == null) return StationCellShape.Full;
            if (shape.kind == "center-half") return StationCellShape.CenterHalf(shape.side == "y");
            if (shape.kind == "center-corner") return StationCellShape.CenterCorner();
            var side = string.IsNullOrEmpty(shape.side) ? StationWallSide.N : (StationWallSide)Array.IndexOf(Sides, shape.side);
            if (shape.kind == "half") return StationCellShape.Half(side);
            if (shape.kind == "corner") return StationCellShape.Corner(side);
            if (shape.kind == "cuts") return StationCellShape.Cuts(shape.mask);
            var tri = shape.triangle == "plan" ? StationTriangleKind.Plan
                : shape.triangle == "lower" ? StationTriangleKind.Lower
                : StationTriangleKind.Upper;
            return StationCellShape.Wedge(tri, side);
        }

        internal static bool SlopeExposes(
            Shape shape,
            (string face, int x, int y, int z) d,
            IReadOnlyDictionary<StationCellKey, StationSlopePatch[]> slopePatches,
            int x, int y, int z) {
            if (slopePatches == null || d.z != 0) return false;
            if (!slopePatches.TryGetValue(new StationCellKey(x + d.x, y + d.y, z + d.z), out var patches) || patches == null)
                return false;
            if (!StationFaces.TryParse(d.face, out var face)) return false;
            return StationCellRules.SlopeCutExposesBoundary(ToCellShape(shape), face, patches);
        }

        internal static bool Covered(Shape shape,Shape neighbour,(string face,int x,int y,int z) d) {
            if(shape?.kind=="cuts"&&InnerFace(shape.mask,d.face))return false;
            var points=Boundary(shape,d.face);return points.Count>0&&points.All(p=>Contains(neighbour,new Point(p.x-d.x,p.y-d.y,p.z-d.z)));
        }
        static (double,double,double) Coordinates(JObject c) => ((double)c["x"],(double)c["y"],(double)c["z"]);
        public static string NormalizeJson(string json) {
            var cells=JArray.Parse(json);
            NormalizeArrayInPlace(cells);
            return cells.ToString(Formatting.None);
        }

        /// <summary>
        /// Strip solid blocks buried inside any placed track's dug trench (`z` and `z - 1`).
        /// Mirrors `clearTrackBedCells` in `game/src/build/model/State.ts` and runs before
        /// contact-finish clearing so exposed trench walls retain their finishes.
        /// </summary>
        struct TrackBedSpec {
            public int X, Y, Z, W, D;
            public double Rot, OffX, OffY;
            public TrackDiversion Div;
        }

        internal static void StripTrackBedCellsInPlace(JArray cells, JArray modules) {
            if (cells == null || cells.Count == 0 || modules == null || modules.Count == 0) return;
            HashSet<StationCellKey> dug = null;
            Dictionary<int, List<TrackBedSpec>> tracksByZ = null;
            foreach (var item in modules) {
                if (!(item is JObject mod) || !string.Equals((string)mod["type"], "track", StringComparison.Ordinal)) continue;
                int x = (int)Math.Round((double)(mod["x"] ?? 0));
                int y = (int)Math.Round((double)(mod["y"] ?? 0));
                int z = (int)Math.Round((double)(mod["z"] ?? 0));
                int w = Math.Max(1, (int)Math.Round((double)(mod["w"] ?? 1)));
                int d = Math.Max(1, (int)Math.Round((double)(mod["d"] ?? 1)));
                double rot = mod["rot"] != null && (mod["rot"].Type == JTokenType.Integer || mod["rot"].Type == JTokenType.Float)
                    ? (double)mod["rot"] : 0;
                double offX = 0, offY = 0;
                if (mod["railOffset"] is JArray ro && ro.Count >= 2) {
                    offX = (double)ro[0];
                    offY = (double)ro[1];
                }
                TrackDiversion div = default;
                if (mod["diversion"] is JObject divObj) {
                    int end = (int)Math.Round((double)(divObj["end"] ?? 0));
                    if (end == 1 || end == -1) {
                        double across = (double)(divObj["across"] ?? 0);
                        bool hasLead = divObj["lead"] != null && divObj["lead"].Type != JTokenType.Null;
                        double lead = hasLead ? (double)divObj["lead"] : 0;
                        bool crossed = divObj["crossed"]?.Type == JTokenType.Boolean && (bool)divObj["crossed"];
                        div = new TrackDiversion(end, across, lead, hasLead, crossed);
                    }
                }
                if (dug == null) dug = new HashSet<StationCellKey>();
                if (tracksByZ == null) tracksByZ = new Dictionary<int, List<TrackBedSpec>>();
                var spec = new TrackBedSpec { X = x, Y = y, Z = z, W = w, D = d, Rot = rot, OffX = offX, OffY = offY, Div = div };
                for (int tz = z - 1; tz <= z; tz++) {
                    if (!tracksByZ.TryGetValue(tz, out var list)) {
                        list = new List<TrackBedSpec>();
                        tracksByZ[tz] = list;
                    }
                    list.Add(spec);
                }
                var trackTiles = new List<AxisGridTile>();
                StationBlockAxis.TrackCells(x, y, z, w, d, rot, offX, offY, div, trackTiles);
                for (int k = 0; k < trackTiles.Count; k++) {
                    var tc = trackTiles[k];
                    dug.Add(new StationCellKey(tc.X, tc.Y, tc.Z));
                    dug.Add(new StationCellKey(tc.X, tc.Y, tc.Z - 1));
                }
            }
            if (dug == null || dug.Count == 0) return;
            for (int i = cells.Count - 1; i >= 0; i--) {
                if (!(cells[i] is JObject c) || !string.Equals((string)c["fill"], "solid", StringComparison.Ordinal)) continue;
                var (cx, cy, cz) = Coordinates(c);
                int ix = (int)Math.Round(cx), iy = (int)Math.Round(cy), iz = (int)Math.Round(cz);
                int axis = c["axis"] != null && (c["axis"].Type == JTokenType.Integer || c["axis"].Type == JTokenType.Float)
                    ? StationBlockAxis.AxisDegrees((double)c["axis"]) : 0;
                if (axis != 0) {
                    if (tracksByZ.TryGetValue(iz, out var list)) {
                        StationBlockAxis.OrientedCellCenter(ix, iy, axis, out double wcx, out double wcy);
                        for (int t = 0; t < list.Count; t++) {
                            var s = list[t];
                            if (StationBlockAxis.TrackCellAt(s.X, s.Y, s.Z, s.W, s.D, s.Rot, s.OffX, s.OffY, s.Div, wcx - 0.5, wcy - 0.5, s.Z)) {
                                cells.RemoveAt(i);
                                break;
                            }
                        }
                    }
                    continue;
                }
                if (dug.Contains(new StationCellKey(ix, iy, iz))) {
                    cells.RemoveAt(i);
                }
            }
        }

        static bool HasPlan(JObject c) => c["plan"] is JArray arr && arr.Count >= 8;

        internal static void NormalizeArrayInPlace(JArray cells, int levelBase = 0, IReadOnlyList<Metro.Build.StationFloorDef> floors = null,
            IReadOnlyDictionary<StationCellKey, StationSlopePatch[]> slopePatches = null) {
            var solids=new Dictionary<(double,double,double),Shape>(cells.Count);
            foreach(var value in cells) {
                if(!(value is JObject c))throw new FormatException("Invalid cell");
                if(!HasPlan(c) && (string)c["fill"]=="solid"&&!Tagged(c,"suspended-ceiling"))solids[Coordinates(c)]=ShapeOf(c);
            }
            foreach(JObject c in cells) {
                var (x,y,z)=Coordinates(c);
                if(Tagged(c,"suspended-ceiling")||(Tagged(c,"opening-ceiling")&&Metro.Build.StationZoneLimits.IsOpeningCeilingPlate((int)z,levelBase,5,floors))){c.Remove("zone");c.Remove("room");}
                if(HasPlan(c) || (string)c["fill"]!="solid" || c["finish"]==null || c["finish"].Type==JTokenType.Null || Tagged(c,"suspended-ceiling"))continue;
                if(!(c["finish"] is JObject finish))throw new FormatException("Invalid cell finish");
                var shape=ShapeOf(c);bool changed=false;
                foreach(var d in Directions) {
                    if(finish.Property(d.face)==null||!solids.TryGetValue((x+d.x,y+d.y,z+d.z),out var neighbour)||!Covered(shape,neighbour,d))continue;
                    if(SlopeExposes(shape,d,slopePatches,(int)Math.Round(x),(int)Math.Round(y),(int)Math.Round(z)))continue;
                    finish.Remove(d.face);changed=true;
                }
                if(changed&&!finish.HasValues)c.Remove("finish");
            }
        }

        /// <summary>
        /// The **per-cell** rule <see cref="NormalizeJson"/> applies: strip the faces a solid
        /// neighbour fully covers and clear a suspended ceiling's zone/room labels.
        /// <paramref name="neighbourAt"/> answers the cell record at one coordinate (null when the
        /// coordinate is absent or not solid), so a local edit can normalise exactly the records
        /// it touched — the written cells and their six neighbours — without re-walking the
        /// station (plan 30 §3). The rule is the same one the open path runs; the two are pinned
        /// against each other by <c>StationLocalEditTests</c>.
        /// </summary>
        internal static void NormalizeCellRecord(JObject cell, Func<int,int,int,Metro.Build.StationCellRecord> neighbourAt, int levelBase = 0, IReadOnlyList<Metro.Build.StationFloorDef> floors = null,
            IReadOnlyDictionary<StationCellKey, StationSlopePatch[]> slopePatches = null) {
            if (cell == null) return;
            var (x,y,z)=Coordinates(cell);
            if (Tagged(cell,"suspended-ceiling")||(Tagged(cell,"opening-ceiling")&&Metro.Build.StationZoneLimits.IsOpeningCeilingPlate((int)z,levelBase,5,floors))) { cell.Remove("zone"); cell.Remove("room"); }
            if (HasPlan(cell) || (string)cell["fill"]!="solid" || cell["finish"]==null || cell["finish"].Type==JTokenType.Null ||
                Tagged(cell,"suspended-ceiling")) return;
            if (!(cell["finish"] is JObject finish)) throw new FormatException("Invalid cell finish");
            var shape=ShapeOf(cell); bool changed=false;
            foreach (var d in Directions) {
                if (finish.Property(d.face)==null) continue;
                var neighbour = neighbourAt((int)x+d.x,(int)y+d.y,(int)z+d.z);
                if (neighbour == null || neighbour.HasPlan || !neighbour.IsSolid || neighbour.HasTag("suspended-ceiling")) continue;
                if (!Covered(shape, ShapeOfTags(neighbour.Tags), d)) continue;
                if (SlopeExposes(shape, d, slopePatches, (int)x, (int)y, (int)z)) continue;
                finish.Remove(d.face); changed=true;
            }
            if (changed && !finish.HasValues) cell.Remove("finish");
        }
    }
}
