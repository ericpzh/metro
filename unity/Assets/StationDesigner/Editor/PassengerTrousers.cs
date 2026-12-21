using System;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        // Unroll a leg at its inseam. Above the fork the middle 3/4 of the
        // pattern wraps half the waist. The remaining two strips meet under
        // the seat. Mirror the pattern, sharing the actual centre vertices.
        void TrouserPanels(int width,int height,Func<float,float,float,Color> pigment,params Section[] leg) {
            const float waist=298, fork=362;
            float join=leg[0].y,end=leg[^1].y;
            int nx=8*ScaledSub(11,2),edge=nx/8;
            int rise=ScaledSub(16,6),turn=ScaledSub(10,4);
            int rows=rise+turn+ScaledSub(end>550?68:18,end>550?12:4);
            var lower=SectionSurface(false,leg);
            // One uninterrupted grain and side stripe from belt to hem.
            var origin=PaintPatch(width,height,(u,v)=>pigment(Lerp(waist,end,v),u-.25f,v));
            int sw=ScaledTex(width),sh=ScaledTex(height);
            var panel=new int[rows+1,nx+1];
            int hips=joints["Hips"],left=joints["LeftThigh"],right=joints["RightThigh"];

            Vector3 Pattern(int i,int j) {
                float u=(float)i/nx;
                float a=PI*InverseLerp(edge,nx-edge,i);
                float inside=Clamp01(1-Min(i,nx-i)/(float)edge);
                float y=Lerp(waist,fork,(float)j/rise);
                // Round the side from waistband to the fullest part of the thigh.
                float flare=1-Pow(1-InverseLerp(waist,join,y),2);
                float radius=Lerp(46,leg[0].shape.x-157+leg[0].shape.y,flare);
                float depth=37+4*Sin(PI*InverseLerp(waist,fork,y));
                float x=radius*Sin(a),z=depth*Cos(a);
                float roll=SmoothStep(0,1,InverseLerp(331,fork,y));
                z=Lerp(z,23*Cos(a)*(1-inside)+15*Sin(2*a),roll);
                y+=18*inside*(2-inside);
                if(i<=edge || i>=nx-edge) x=0;
                var p=new Vector3(157+x,y,z);
                if(j<=rise) return p;
                float t=Clamp01((j-rise)/(float)turn);
                float v=InverseLerp(rise+turn,rows,j);
                var q=lower(u-.25f,v);
                // Taper the inner edge of loose cuts before the legs separate.
                float ease=Max(0,157.6f-lower(-.25f,v).x);
                q.x+=ease*Pow(Max(0,Cos(2*PI*u)),4);
                p.x=Lerp(p.x,q.x,t);
                p.z=Lerp(p.z,q.z,SmoothStep(0,1,t));
                p.y=Lerp(y,q.y,t);
                return p;
            }

            BoneWeight Bind(int side,string key,Vector3 p) {
                if(p.y>=join) return end<550 || p.y<460?Lap(key,p):Knee(key,p);
                // Both thighs contribute at the centre seam. Keep the back
                // attached to the pelvis a little longer as the wearer sits.
                float w=SmoothStep(0,1,InverseLerp(314-.26f*p.z,join,p.y));
                float share=.5f*SmoothStep(1,0,Abs(p.x-157)/19)*SmoothStep(1,0,InverseLerp(380,join,p.y));
                return new BoneWeight {
                    boneIndex0=hips,weight0=1-w,
                    boneIndex1=side>0?left:right,weight1=w*(1-share),
                    boneIndex2=side>0?right:left,weight2=w*share
                };
            }

            foreach(int side in new[]{1,-1}) {
                string key=side>0?"Left":"Right";
                for(int j=0;j<=rows;j++) {
                    int first=j<rise?edge:0;
                    for(int i=first;i<=nx-first;i++) {
                        bool centre=j<=rise && (i<=edge || i>=nx-edge);
                        if(side>0 || !centre) {
                            var p=Pattern(i==nx?0:i,j);
                            p.x=157+side*(p.x-157);
                            panel[j,i]=points.Count;
                            points.Add(ShapePoint(p));
                            weights.Add(Bind(side,key,p));
                            uv.Add(new Vector2(origin.x+sw*((float)i/nx),origin.y+sh*InverseLerp(waist,end,p.y))/Size);
                            if(i==nx) garmentSeams.Add((panel[j,0],panel[j,nx],-1));
                        }
                        if(j==0 || i==first || j==rise && (i<=edge || i>nx-edge)) continue;
                        int a=panel[j-1,i-1],b=panel[j-1,i],c=panel[j,i],d=panel[j,i-1];
                        if(side<0) (b,d)=(d,b);
                        indices.Add(a); indices.Add(b); indices.Add(c);
                        indices.Add(a); indices.Add(c); indices.Add(d);
                    }
                }
            }
        }
    }
}
