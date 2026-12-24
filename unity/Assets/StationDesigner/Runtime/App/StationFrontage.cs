using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    // Same half-open surface envelopes and centimetre mesh parts as StationFrontage.ts.
    // This plan is discarded after building the presentation mesh.
    internal sealed class StationFrontage {
        const int Margin = 14;
        readonly Dictionary<int,(int lo,int hi)> rows = new(), cols = new();
        readonly List<StationModuleRecord> roads = new();
        readonly List<int> parts = new();
        internal readonly struct Prop {
            public readonly string Name;
            public readonly Vector3 Point;
            public readonly float Angle, Scale, Depth;
            public readonly int Start, End;
            public Prop(string name,Vector3 point,float angle,float scale,int start,int end,float depth=0) {
                Name=name; Point=point; Angle=angle; Scale=scale; Start=start; End=end; Depth=depth;
            }
        }
        public readonly List<Prop> Props = new();
        static readonly string[] Trees = {"Tree","TreeOak","TreeCamphor"};
        static readonly double[] Heights = {4.5,5.2,4.2};
        int left = int.MaxValue, right = int.MinValue, bottom = int.MaxValue, top = int.MinValue;

        static void Span(Dictionary<int,(int lo,int hi)> map, int key, int lo, int hi) {
            if (map.TryGetValue(key,out var old)) map[key] = (Math.Min(old.lo,lo),Math.Max(old.hi,hi));
            else map[key] = (lo,hi);
        }
        void Reserve(double x, double y, double w=1, double d=1) {
            int a=(int)Math.Floor(x), b=(int)Math.Ceiling(x+w), c=(int)Math.Floor(y), e=(int)Math.Ceiling(y+d);
            left=Math.Min(left,a); right=Math.Max(right,b);
            bottom=Math.Min(bottom,c); top=Math.Max(top,e);
            for (int j=c;j<e;j++) Span(rows,j,a,b);
            for (int i=a;i<b;i++) Span(cols,i,c,e);
        }

        public int[] Build(StationDocument document, ref Vector4 bounds) {
            foreach (var cell in document.Cells) if (cell.Z>=0) Reserve(cell.X,cell.Y);
            foreach (var m in document.Modules) {
                if (Math.Max(m.ExactZ,Math.Max(m.From?.Z ?? m.ExactZ,m.To?.Z ?? m.ExactZ))<0) continue;
                if (m.Type=="road") {
                    Reserve(m.X,m.Y,m.Width,m.Depth);
                    if (m.ExactZ==0) roads.Add(m);
                } else if (m.From is StationPoint a && m.To is StationPoint b) {
                    Reserve(Math.Min(a.X,b.X)-1,Math.Min(a.Y,b.Y)-1,Math.Abs(b.X-a.X)+3,Math.Abs(b.Y-a.Y)+3);
                } else if (m.Type=="exit") {
                    foreach (var p in StationFootprints.ExitFootprint(m)) Reserve(p.X,p.Y);
                } else if (StationFootprints.TryFootprint(m,out var points,out _) && points.Length>0) {
                    foreach (var p in points) Reserve(p.X,p.Y);
                } else Reserve(m.X,m.Y,m.Width,m.Depth);
            }
            if (left==int.MaxValue) return null;
            bounds = new Vector4(left-Margin,bottom-Margin,right+Margin,top+Margin);
            Side(true,false,bottom-Margin,left-Margin,right+Margin);
            Side(true,true,top+Margin,left-Margin,right+Margin);
            Side(false,false,left-Margin,bottom,top);
            Side(false,true,right+Margin,bottom,top);
            return parts.ToArray();
        }

        static int Cm(double value) => (int)Math.Floor(value*100+.5);
        void Part(double x,double y,int z,int width,int depth,int height,int rgb,int paint=0) {
            parts.Add(Cm(x)); parts.Add(Cm(y)); parts.Add(z); parts.Add(width);
            parts.Add(depth); parts.Add(height); parts.Add(rgb); parts.Add(paint);
        }
        void Side(bool vertical, bool high, int edge, int start, int end) {
            int sign=high ? -1 : 1;
            var spans=vertical ? cols : rows;
            void Rect(double u,double v,double w,double d,int z,int h,int color,int paint=0) {
                double center=edge+sign*(v+d/2);
                double x=vertical ? u+w/2 : center, y=vertical ? center : u+w/2;
                double width=vertical ? w : d, depth=vertical ? d : w;
                Part(x,y-depth/2,z,Cm(width),Cm(depth),h,color,paint);
            }
            var open=new List<(int lo,int hi,int length,int lanes)>();
            foreach (var r in roads) {
                var layout=StationRoadLayout.Layout(new StationRoadRecord {
                    Rotation=r.Rotation,W=r.Width,D=r.Depth,Direction=r.Config.Text("direction")
                });
                if (layout.AcrossX!=vertical) continue;
                int lo=vertical ? r.X : r.Y, hi=lo+(int)layout.Width;
                int cap=(vertical ? r.Y : r.X)+(high ? (int)layout.Length : 0);
                bool clear=true;
                for (int i=lo;i<hi;i++) {
                    if (!spans.TryGetValue(i,out var occupied) || (high ? occupied.hi : occupied.lo)!=cap) {
                        clear=false;
                        break;
                    }
                }
                if (clear) open.Add((lo,hi,Math.Abs(edge-cap),layout.Lanes));
            }
            void Garden(int a,int b) {
                if (b<=a) return;
                Rect(a,0,b-a,Margin,2,0,0x92938c,10);
                Rect(a,0,b-a,.36,3,9,0xc4c4b9);
                int count=Math.Max(1,(int)Math.Floor((b-a)/19.0+.5));
                double pitch=(b-a)/(double)count;
                for (int i=0;i<count;i++) {
                    double u=a+i*pitch+1.65, w=pitch-3.3;
                    if (w<4) continue;
                    int variant=(int)Math.Abs(Math.Floor(u*13+edge*17))%3;
                    double depth=variant==0 ? 4.5 : 7;
                    Rect(u,3,w,depth,3,16,0xb5b6aa);
                    Rect(u+.2,3.2,w-.4,depth-.4,19,5,0x65804b,8);
                    if (!ModelDetailTiers.IsLow()) {
                        double x=u+w/2, y=edge+sign*(3+depth/2);
                        Props.Add(new Prop("Grass",new Vector3((float)(vertical ? x : y),.24f,(float)(vertical ? y : x)),
                            vertical ? 0 : Mathf.PI/2,(float)(w-.4),0,0,(float)(depth-.4)));
                    }
                    int shrubs=Math.Max(1,(int)Math.Floor((w-.8)/1.35+.5));
                    double spacing=(w-.8)/shrubs;
                    Rect(u+.4,3.51,w-.8,.58,24,37,0x3d602b,9);
                    for (int j=0;j<shrubs;j++) {
                        double x=u+.4+(j+.5)*spacing, y=edge+sign*(3.8+.07*Math.Sin(x));
                        Props.Add(new Prop("TreeBush",new Vector3((float)(vertical ? x : y),.24f,(float)(vertical ? y : x)),
                            (float)(x*2.4),(float)(.77+.08*Math.Sin(x*5)),0,0));
                    }
                    for (int j=0;j<Math.Floor(w/5);j++) {
                        double x=u+2.6+j*5, y=5.3+(variant==0 ? 0 : (i+j)%2*2);
                        double h=4.1+((i*3+j+variant)%5)*.54;
                        int species=(i+j+variant)%3, startPart=parts.Count/8;
                        Rect(x-.12,y-.12,.24,.24,24,Cm(h*.65),0x514638);
                        if (ModelDetailTiers.Active == ModelDetailTier.Low) {
                            Part(vertical ? x : edge+sign*y,vertical ? edge+sign*y : x,Cm(h*.79),204,197,-202,0x54753e,4);
                        } else for (int k=0;k<5;k+=ModelDetailTiers.Active==ModelDetailTier.Balanced ? 2 : 1) {
                            double cx=x+Math.Sin(k*2.4)*.88, cy=y+Math.Cos(k*2.4)*.84;
                            Part(vertical ? cx : edge+sign*cy,vertical ? edge+sign*cy : cx,Cm(h*(.63+.08*k)),
                                136,131,-145,k%2==1 ? 0x456932 : 0x54753e,4);
                        }
                        Props.Add(new Prop(Trees[species],new Vector3((float)(vertical ? x : edge+sign*y),.24f,
                            (float)(vertical ? edge+sign*y : x)),(float)((x+y)*2.4),(float)((h+.55)/Heights[species]),
                            startPart,parts.Count/8));
                    }
                    if (w>8) {
                        double x=u+2.5, y=edge+sign*(depth+3.6);
                        Props.Add(new Prop("BenchWood2",new Vector3((float)(vertical ? x : y),.03f,(float)(vertical ? y : x)),
                            vertical ? 0 : Mathf.PI/2,1,parts.Count/8,parts.Count/8+2));
                        Rect(u+1.6,depth+3.4,1.8,.4,3,38,0x43474a);
                        Rect(u+1.55,depth+3.35,1.9,.5,41,9,0x9e7650);
                    }
                }
            }
            int cursor=start;
            open.Sort((a,b)=>a.lo.CompareTo(b.lo));
            foreach (var (lo,hi,length,lanes) in open) {
                if (lo<cursor) continue;
                Garden(cursor,lo);
                cursor=hi;
                for (int j=0;j<8;j++) Rect(lo,j*length/8.0,hi-lo,length/8.0,3,0,0x464c54-j*0x030304,6);
                Rect(lo,-1,hi-lo,1.04,8,0,0x464c54);
                for (int j=1;j<lanes;j++) for (int v=5;v<length;v+=6)
                    Rect(lo+(hi-lo)*j/(double)lanes-.07,v,.14,Math.Min(3,length-v),5,0,0xe8e6d9);
                for (double u=lo+.32;u<hi-.3;u+=.58) Rect(u,1,.29,2.3,5,0,0xeceadf);
                Rect(lo,4,hi-lo,.2,5,0,0xeceadf);
            }
            Garden(cursor,end);
        }
    }
}
