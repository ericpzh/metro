using System;
using System.Collections.Generic;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        readonly Dictionary<int,int[]> armholes=new();
        readonly List<(int a,int b,int c)> sleeveSeams=new();
        int shirtStride;

        // Cut both armscyes in the outer garment. Keep the grid stride below
        // the chest intact for the coat and raincoat's cloth binding.
        void ShirtPanel(int width,int height,int nx,int ny,Func<float,float,Vector3> surface,
                        Func<Vector3,float,float,Color> pigment) {
            nx=meshScale>=.999f?nx:Max(48,ScaledSub(nx,48));
            ny=meshScale>=.999f?ny:Max(20,ScaledSub(ny,20));
            int start=points.Count;
            shirtStride=nx+1;
            float top=surface(0,0).y,end=surface(0,1).y;
            int Row(float y)=>Clamp(RoundToInt(ny*InverseLerp(top,end,y)),1,ny);
            int first=Row(182),half=Max(2,RoundToInt((Row(227)-first)*.5f));
            int mid=first+half;
            // Open coats have a gap at centre front. Locate the actual
            // side of each pattern instead of assuming a quarter turn.
            int right=0;
            for(int i=1;i<nx;i++)
                if(surface((float)i/nx,(float)mid/ny).x<surface((float)right/nx,(float)mid/ny).x) right=i;
            int left=nx-right;
            int span=Max(3,RoundToInt(nx*.12f));
            bool Cut(int i,int j)=>j>=first && j<mid+half &&
                (i>=right-span && i<right+span || i>=left-span && i<left+span);
            var origin=PaintPatch(width,height,(u,v)=>pigment(surface(u,v),u,v));
            SurfaceGrid(origin,width,height,nx,ny,surface,Cut);
            int sw=ScaledTex(width),sh=ScaledTex(height);
            foreach(int s in new[]{-1,1}) {
                int center=s>0?left:right;
                int x=center-s*span,y=mid,k=0;
                var rim=armholes[s]=new int[4*(span+half)];
                void Edge(int count,int dx,int dy) {
                    for(int i=0;i<count;i++,x+=dx,y+=dy) rim[k++]=start+y*(nx+1)+x;
                }
                // Start at the front of the arm and follow the UV winding.
                Edge(half,0,-s);
                Edge(2*span,s,0);
                Edge(2*half,0,s);
                Edge(2*span,-s,0);
                Edge(half,0,-s);

                // Round the four grid corners in pattern space. Carry the UVs
                // along so printed stripes still run horizontally.
                int padH=Min(6,Min(center-span,nx-(center+span)));
                int maxRow=Min(ny,Row(275));
                for(int j=1;j<=maxRow;j++) for(int i=-span-padH;i<=span+padH;i++) {
                    float a=i/(float)span,b=(j-mid)/(float)half,d=Max(Abs(a),Abs(b));
                    if(d<1) continue;
                    float scale=Lerp(1,d/Sqrt(a*a+b*b),SmoothStep(1,0,InverseLerp(1,1.52f,d)));
                    float u=(center+i*scale)/nx,v=(mid+(j-mid)*scale)/ny;
                    int n=start+j*shirtStride+center+i;
                    Vector3 sample=surface(u,v),p=ShapePoint(sample);
                    // Take in the side seam under the arm.
                    float tuck=SmoothStep(0,1,InverseLerp(202,226,sample.y))*SmoothStep(0,1,InverseLerp(273,226,sample.y));
                    float ease=SmoothStep(1,0,InverseLerp(.27f,1.17f,Abs(a*scale)));
                    p.x=Lerp(p.x,-s*(man?50:child?30:37)*Pixel,tuck*ease);
                    points[n]=p;
                    uv[n]=new Vector2(origin.x+sw*u,origin.y+sh*v)/Size;
                }
            }
        }

        // A continuous cap from the shoulder slope down to the biceps.
        // Position and skinning match at both copies of every UV split.
        void SetInSleeve(int s,string key,int width,int height,Func<Vector3,float,float,Color> pigment,
                         params Section[] rings) {
            var rim=armholes[s];
            int nx=rim.Length,stride=nx+1,start=points.Count;
            int cap=meshScale>=.999f?16:Max(8,ScaledSub(16,8));
            int rows=cap+ScaledSub(Max(10,rings.Length*4),6);
            float join=rings[0].y,end=rings[^1].y;
            var lower=SectionSurface(false,rings);
            var origin=PaintPatch(width,height,(u,v)=>{
                float y=Lerp(178,end,v);
                var point=lower(u,InverseLerp(join,end,y));
                point.y=y;
                return pigment(point,u,v);
            });
            int sw=ScaledTex(width),sh=ScaledTex(height);
            for(int j=0;j<=rows;j++) {
                float t=Clamp01((float)j/cap),v=InverseLerp(cap,rows,j);
                for(int i=0;i<=nx;i++) {
                    float u=(float)i/nx;
                    int edge=rim[i%nx],n=points.Count;
                    float turn=i==nx?0:u;
                    var sample=lower(turn,v);
                    Vector3 p=ShapePoint(sample);
                    BoneWeight w=bind(sample);
                    if(j<cap) {
                        Vector3 a=points[edge];
                        float outside=s*Sin(2*PI*turn);
                        float crown=Max(0,outside),inside=Max(0,-outside);
                        float drop=a.y-p.y;
                        float reach=Max(.57f*s*(a.x-p.x),11*Pixel*(1-inside));
                        var b=a+new Vector3(-s*reach,-drop*(.13f-.15f*inside),(p.z-a.z)*.16f);
                        var c=p+new Vector3(s*.32f,1,0)*drop*(.32f+.29f*crown);
                        float q=1-t;
                        p=q*q*q*a+3*q*q*t*b+3*q*t*t*c+t*t*t*p;
                        w=j==0?weights[edge]:Blend("Chest",key+"Arm",SmoothStep(0,1,t*(1.12f-.1f*inside)));
                        if(j==0 && i<nx) sleeveSeams.Add((edge,n,i==0?n+nx:-1));
                    }
                    float y=j<cap?195+(shoulderHeight-p.y)/(Pixel*(child?.79f:man?1.11f:1)):sample.y;
                    points.Add(p);
                    weights.Add(w);
                    uv.Add(new Vector2(origin.x+sw*u,origin.y+sh*InverseLerp(178,end,y))/Size);
                    if(i==nx && j>0) sleeveSeams.Add((n-nx,n,-1));
                    if(i==0 || j==0) continue;
                    indices.Add(n-stride-1); indices.Add(n-stride); indices.Add(n);
                    indices.Add(n-stride-1); indices.Add(n); indices.Add(n-1);
                }
            }
            SmoothArmhole(start,rim);
            if(onDuty && epaulettes) ShoulderBoard(s,start,stride,rim);
        }

        // Fair the transition between the two grids. At the seam, take the
        // fourth neighbour from the shirt, one step outside the cut.
        void SmoothArmhole(int start,int[] rim) {
            int count=rim.Length,stride=count+1;
            const int rows=6;
            var next=new Vector3[rows*stride];
            for(int pass=0;pass<10;pass++) {
                for(int j=0;j<rows;j++) for(int i=0;i<count;i++) {
                    int prev=(i+count-1)%count,after=(i+1)%count;
                    int row=start+j*stride,n=row+i,above=n-stride;
                    if(j==0) {
                        int tangent=rim[after]-rim[prev];
                        int dy=RoundToInt(tangent/(float)shirtStride);
                        int dx=tangent-dy*shirtStride;
                        above=rim[i]+Clamp(dy,-1,1)-Clamp(dx,-1,1)*shirtStride;
                    }
                    var mean=(points[row+prev]+points[row+after]+points[above]+points[n+stride])*.25f;
                    next[n-start]=Vector3.Lerp(points[n],mean,.65f*(1-j/(float)rows));
                }
                for(int j=0;j<rows;j++) {
                    int row=start+j*stride;
                    for(int i=0;i<count;i++) points[row+i]=next[j*stride+i];
                    points[row+count]=points[row];
                }
            }
            for(int i=0;i<count;i++) points[rim[i]]=points[start+i];
        }
    }
}
