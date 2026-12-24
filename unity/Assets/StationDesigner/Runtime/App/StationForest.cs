using System;
using System.Collections.Generic;
using Metro.View;
using UnityEngine;
using static System.Math;

namespace Metro.App {
    // Mirrors ForestTile.ts. Document XY is Unity XZ, so reverse triangle winding.
    internal static class StationForest {
        static readonly int[] Palette = {0x2e553a,0x406539,0x335b33,0x557537,0x476941,0x68843f,0x315d47,0x597239};

        public static Mesh Tile(double cx, double cy, double scale, int side, int layer,
            int col, int columns, double x0, double y0, Vector4 bounds, ModelDetailTier quality,
            List<StationFrontage.Prop> verge, List<(double lo, double hi)> corridors = null) {
            uint seed = (uint)(3217+side*77+layer*151+col*419);
            double Rand() => (seed=unchecked(seed*1664525u+1013904223u))/4294967296.0;
            var positions = new List<Vector3>();
            var colors = new List<Color>();
            var indices = new List<int>();
            double cos=Cos(side*PI/2), sin=Sin(side*PI/2);
            bool hasCorridors = corridors != null && corridors.Count > 0;
            double Smooth(double value, double a, double b) {
                double t=Min(1,Max(0,(value-a)/(b-a)));
                return t*t*(3-2*t);
            }
            double CorridorDist(double x) {
                if (!hasCorridors) return double.PositiveInfinity;
                double sideX = cx + x * scale;
                double best = double.PositiveInfinity;
                for (int i = 0; i < corridors.Count; i++) {
                    double d = Max(0, Max(corridors[i].lo - sideX, sideX - corridors[i].hi));
                    if (d < best) best = d;
                }
                return best;
            }
            double Elevation(double x,double y) {
                double u=x0+cos*(cx+x*scale)-sin*(cy+y);
                double v=y0+sin*(cx+x*scale)+cos*(cy+y);
                double dx=Max(0,Max(bounds.x-u,u-bounds.z));
                double dy=Max(0,Max(bounds.y-v,v-bounds.w));
                double distance=Sqrt(dx*dx+dy*dy);
                double wave=Sin(u*.023+Cos(v*.021))*10+Cos(v*.035+u*.012)*6+Sin(u*.056-v*.017)*4;
                double h = Smooth(distance,26,285)*(32+wave)+Smooth(distance,15,80)*(3+Sin(u*.091)*Cos(v*.11)*2);
                return hasCorridors ? h * Smooth(CorridorDist(x), 3, 20) : h;
            }
            int Vertex(double x,double y,double z,int rgb,int paint=4,double light=1) {
                positions.Add(new Vector3((float)x,(float)z,(float)y));
                var color=new Color((rgb>>16)/255f,((rgb>>8)&255)/255f,(rgb&255)/255f).linear*(float)light;
                color.a=paint;
                colors.Add(color);
                return positions.Count-1;
            }
            void Tri(int a,int b,int c) {
                indices.Add(a); indices.Add(c); indices.Add(b);
            }
            void Plane(double x,double y,double w,double d,double z,int rgb) {
                int a=Vertex(x,y,z,rgb,6);
                Vertex(x+w,y,z,rgb,6); Vertex(x+w,y+d,z,rgb,6); Vertex(x,y+d,z,rgb,6);
                Tri(a,a+1,a+2); Tri(a,a+2,a+3);
            }
            bool low=quality==ModelDetailTier.Low, balanced=quality==ModelDetailTier.Balanced;
            bool far=layer>=2, first=layer==0, corner=first && col==columns;
            int n=far ? (low ? 5 : balanced ? 9 : 14) : 10;
            for (int j=0;j<=n;j++) for (int i=0;i<=n;i++) {
                double x=i*72.0/n-36, y=j*72.0/n;
                bool edge=i==0 || j==0 || i==n || j==n;
                double canopyCut = hasCorridors ? Smooth(CorridorDist(x), 2.5, 10) : 1.0;
                double z=Elevation(x,y)+(far ? (edge ? 10 : 8.2+Rand()*3.6)*canopyCut : .04);
                int a=Vertex(x,y,z,far ? 0x3c6135 : 0x486333,far ? 7 : 6,.63+Rand()*.44);
                if (i>0 && j>0) { Tri(a-n-2,a-n-1,a); Tri(a-n-2,a,a-1); }
            }
            // Close exposed edges between canopy tiles and individual trees.
            if (far) for (int s=0;s<4;s++) {
                int start=s==0 ? 0 : s==1 ? n : s==2 ? (n+1)*(n+1)-1 : n*(n+1);
                int step=s==0 ? 1 : s==1 ? n+1 : s==2 ? -1 : -n-1;
                for (int i=0;i<n;i++) {
                    int a=start+i*step, b=a+step;
                    int c=Vertex(positions[a].x,positions[a].z,0,0x25462d,7);
                    Vertex(positions[b].x,positions[b].z,0,0x25462d,7);
                    Tri(c,c+1,b); Tri(c,b,a);
                }
            }
            void Crown(double x,double y,double z,double w,double h,int rgb,bool thin=false,bool omit=false) {
                int original=thin ? 5 : 7;
                int count=low ? 5 : balanced ? Min(6,original) : original;
                double offset=Rand()*6;
                bool simple=low || thin;
                // Skip omitted draws to keep placements identical across detail tiers.
                int draws=original*(thin ? 3 : 5);
                bool skip=thin && (low || (balanced && omit));
                for (int k=skip ? 0 : count*(simple ? 3 : 5);k<draws;k++) Rand();
                if (skip) return;
                if (low) { w*=1.19; h*=1.19; }
                int root=Vertex(x,y,z-h,rgb,4,.3);
                for (int i=0;i<count;i++) {
                    double angle=offset+i*PI*2/count, r=w*(.77+Rand()*.45);
                    double nx=Cos(angle)*r, ny=Sin(angle)*r;
                    Vertex(x+nx,y+ny,z+(Rand()-.58)*h*.6,rgb,4,.66+Rand()*.24);
                    if (!simple) Vertex(x+nx*.66,y+ny*.66,z+h*(.5+Rand()*.34),rgb,4,.84+Rand()*.2);
                }
                int apex=Vertex(x+.12*w,y-.18*w,z+h*(simple ? .73 : .92),rgb,4,1.14);
                for (int i=0;i<count;i++) {
                    int a=root+1+i*(simple ? 1 : 2), b=root+1+((i+1)%count)*(simple ? 1 : 2);
                    Tri(root,b,a);
                    if (simple) Tri(a,b,apex);
                    else { Tri(a,b,a+1); Tri(b,b+1,a+1); Tri(a+1,b+1,apex); }
                }
            }
            void Trunk(double x,double y,double z,double h) {
                int a=positions.Count;
                for (int i=0;i<4;i++) {
                    double dx=Cos(i*1.571)*.2, dy=Sin(i*1.571)*.2;
                    Vertex(x+dx,y+dy,z-.35,0x443d32,0);
                    Vertex(x+dx*.58,y+dy*.58,z+h*.73,0x655342,0);
                    int b=a+i*2, c=a+(i+1)%4*2;
                    Tri(b,c,b+1); Tri(c,c+1,b+1);
                }
            }
            if (first) {
                Plane(-36,0,corner ? 5 : 72,5,.08,0x464c54);
                Plane(-36,5,corner ? 7.2 : 72,2.2,.12,0xa29c89);
                Plane(-36,4.64,corner ? 5 : 72,.12,.105,0xdedbc9);
                if (!corner) for (int i=0;i<9;i++) Plane(-32+i*8,.01,3,.14,.1,0xdad4ac);
                else { Plane(-36,0,5,5,.13,0x464c54); Plane(-31,0,2.2,7.2,.15,0xa29c89); }
            }
            int density=far ? 0 : layer==1 ? 12 : 14;
            for (int j=0;j<density;j++) for (int i=0;i<density;i++) {
                double x=(i+.12+Rand()*.76)*72/density-36, y=(j+.12+Rand()*.76)*72/density;
                if (first && (!corner || x< -26) && y<10) continue;
                if (hasCorridors && CorridorDist(x) < 6.5) continue;
                double h=Elevation(x,y);
                double height=5.7+Rand()*5.6+Cos(.14*x+.21*y)*1.6;
                double w=2.4+Rand()*1.9;
                int rgb=Palette[(int)(Rand()*Palette.Length)];
                int startIndex=indices.Count;
                Trunk(x,y,h,height);
                Crown(x,y,h+height*.7,w,height*.32,rgb);
                if (!first) continue;
                for (int q=0;q<4;q++) {
                    double r=q*1.57+Rand()*.4;
                    Crown(x+Cos(r)*w*.64,y+Sin(r)*w*.64,h+height*(.52+Rand()*.37),w*.58,w*(.45+Rand()*.27),rgb,true,q%2==1);
                }
                double bx=x+Rand()*3-1.5, by=y+Rand()*3-1.5;
                int split=indices.Count;
                Crown(bx,by,h+.6,1.3+Rand(),1+Rand(),0x4b6b32,true);
                if (corner ? x< -19 && y<17 : y<17) {
                    int species=(i+j+side)%3;
                    verge.Add(new StationFrontage.Prop(species==0 ? "Tree" : species==1 ? "TreeOak" : "TreeCamphor",
                        new Vector3((float)x,(float)h,(float)y),(float)(x+y),(float)(height/(species==0 ? 4.5 : species==1 ? 5.2 : 4.2)),startIndex,split));
                    verge.Add(new StationFrontage.Prop("TreeBush",new Vector3((float)bx,(float)h,(float)by),
                        (float)(x-y),.9f,split,indices.Count));
                }
            }
            var mesh=new Mesh { name="Forest tile", hideFlags=HideFlags.HideAndDontSave };
            mesh.SetVertices(positions);
            mesh.SetColors(colors);
            mesh.SetTriangles(indices,0);
            mesh.RecalculateNormals();
            if (verge.Count==0) mesh.UploadMeshData(true);
            return mesh;
        }
    }
}
