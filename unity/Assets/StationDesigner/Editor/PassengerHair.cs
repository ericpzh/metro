using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    internal sealed partial class TurnaroundPassenger {
        // Values are authored in atlas colour space. Half alpha identifies the
        // hair dye region in the station shader. Both materials are opaque.
        static Color Fibre(float path,float value,float distance,float sheen) {
            float a=path+.135f*Sin(path*.73f+distance*.036f)+.09f*Sin(1.61f*path);
            float locks=.52f*Cos(.61f*a)+.28f*Sin(1.44f*a)+.2f*Cos(2.02f*a);
            float grain=.6f*Sin(4.36f*a)+.4f*Sin(6.02f*a+.3f*locks);
            float line=Pow(.5f+.5f*Cos(2.94f*a+.85f*Sin(.82f*a)),6);
            float d=distance+3.8f*locks+1.15f*grain;
            float glint=Exp(-d*d*.0039f)*.54f+Exp(-d*d*.025f)*.46f;
            float thread=(.52f+.25f*locks+.22f*grain+.19f*line);
            float shade=.045f+.138f*value+.032f*locks+.017f*grain-.029f*line
                +sheen*(.28f*glint*thread+.047f*Max(0,grain)*(.55f+.45f*Sin(a*.41f+.064f*d)));
            shade=Clamp(shade,.033f,.47f);
            return new Color(shade*.993f,shade*.987f,shade*1.035f+.006f,.5f);
        }

        // Reuse strand swatches without projecting the same highlight across
        // the head. Each lock carries its own root-to-tip UVs and taper.
        const int SwatchWidth=352,SwatchHeight=640;
        readonly Vector2Int[] swatches=new Vector2Int[8];
        void Hair() {
            Head();
            for(int k=0;k<swatches.Length;k++) {
                float seed=k*2.39996f;
                swatches[k]=PaintPatch(SwatchWidth,SwatchHeight,(u,v)=>{
                    float a=u*2*PI;
                    float facing=.5f+.5f*Cos(a);
                    float path=66*u+seed*4+.88f*Sin(5*v+seed)+.41f*Sin(2*a+seed+7*v);
                    float offset=v-.34f-.064f*Sin(seed)-.062f*Sin(a+seed)-.03f*Cos(a*3+1);
                    float light=.17f+.49f*facing+.135f*Cos(a*3+seed+v*2)+.06f*Sin(seed*2+v*4);
                    float ends=SmoothStep(0,1,v*6)*(1-.64f*Pow(v,3));
                    return Fibre(path,light*ends,offset*105,ends*(.34f+.76f*facing));
                });
            }
            if(!baseModel || profile==Body.Woman) Layers(false);
            else if(profile==Body.Girl) Layers(true);
            else ShortHair(profile==Body.Boy);
        }

        // Control points are relative to the centreline, in the same units
        // as the head loft. Parallel cross sections follow the strand tangent.
        readonly struct Guide {
            public readonly Vector3 p;
            public readonly float width;
            public Guide(float x,float y,float z,float radius=0) {
                p=new Vector3(x+157,y,z);
                width=radius;
            }
        }
        int lockIndex;
        void Sweep(Vector3 across,float round,params Guide[] path) {
            int index=lockIndex++;
            int segments=(path.Length-1)*5;
            int around=round>.68f?8:16;
            int start=points.Count;
            float last=-1,w=0;
            Vector3 centre=default,right=default,outward=default;
            Vector3 Surface(float u,float v) {
                if(v!=last) {
                    last=v;
                    float row=v*(path.Length-1);
                    int j=Min(path.Length-2,FloorToInt(row));
                    float t=row-j;
                    var a=path[Max(0,j-1)]; var b=path[j];
                    var c=path[j+1]; var d=path[Min(path.Length-1,j+2)];
                    Vector3 velocity=(c.p-a.p)*.5f;
                    Vector3 q=(a.p-2.5f*b.p+2*c.p-.5f*d.p);
                    Vector3 r=(d.p-a.p)*.5f+1.5f*(b.p-c.p);
                    centre=b.p+t*(velocity+t*(q+t*r));
                    Vector3 tangent=(velocity+t*(2*q+3*t*r)).normalized;
                    outward=Vector3.Cross(across,tangent).normalized;
                    right=Vector3.Cross(tangent,outward);
                    w=Max(.025f,b.width+.5f*t*(c.width-a.width+t*(2*a.width-5*b.width+4*c.width-d.width+
                        t*(d.width-a.width+3*(b.width-c.width)))));
                }
                float angle=u*2*PI;
                float ridge=1+.046f*Sin(4*angle+3*v+index)+.028f*Cos(7*angle-4*v);
                return centre+w*(right*Sin(angle)+outward*(round*Cos(angle)*ridge));
            }
            SurfaceGrid(swatches[(index*5)%swatches.Length],SwatchWidth,SwatchHeight,around,segments,Surface);
            // Match the normals at the duplicated UV seam of the swept tube.
            for(int row=0;row<=segments;row++) {
                int j=start+row*(around+1);
                float diameter=Vector3.Distance(points[j+around/4],points[j+3*around/4]);
                // The body ink would be wider than the end of a fine strand.
                float line=SmoothStep(0,1,InverseLerp(.0002f,.024f,diameter));
                strandSeams.Add((j,j+around,1-.62f*line));
            }
        }
        readonly System.Collections.Generic.List<(int a,int b,float taper)> strandSeams=new();

        void Fringe()=>bind=p=>Blend("Head","Fringe",SmoothStep(0,1,InverseLerp(78,137,p.y)));
        void Back(int k,float start,float end,float weight) {
            string root="Lock"+k,tip="Tip"+k;
            bind=p=>{
                float u=InverseLerp(start,end,p.y);
                if(weight<1) return Blend("Head",root,weight*SmoothStep(0,1,u));
                return u<.55f?Blend("Head",root,SmoothStep(0,1,u/.55f)):
                    Blend(root,tip,SmoothStep(0,1,(u-.55f)/.45f));
            };
        }

        void ShortHair(bool boy) {
            // Shorter nape, overlapping crown and swept temple layers.
            for(int i=-4;i<=4;i++) {
                float t=i/4f,x=(boy?44:42)*t;
                float z=(boy?-48:-46)+25*t*t,h=(boy?145:142)-10*Abs(t)+3*Sin(4*i);
                Back(Clamp(3+i,0,6),96,h,.18f);
                Sweep(Vector3.left,.51f,new(-6+x*.21f,54,-8),new(x*.66f,66,z*.76f,10),
                    new(x-4,87,z,12),new(x,109,z-1,11),new(x+3,129-9*t*t,z+6,8),
                    new(x+1,h,z+14));
                Sweep(Vector3.left,.48f,new(5,55,-11),new(x*.61f,64,z*.69f,6),
                    new(x+5,84,z-4,8),new(x+7,99,z-5,7),new(x+5,115,z-2,5),new(x-2,h-8,z+5));
                if(boy) Sweep(Vector3.left,.52f,new(x*.42f,59,-17),new(x*.87f,76,z*.96f,5),
                    new(x-5,92,z-6,6),new(x-7,112,z-5,5),new(x-2,h-13,z+2,3),new(x+4,h,z+10));
            }
            foreach(int s in new[]{-1,1}) {
                Attach("Head");
                var axis=Vector3.back*s;
                for(int i=0;i<4;i++) {
                    float z=24-i*14;
                    float edge=(boy?48:46)-z*z*.008f;
                    float tip=boy?124+6*Sin(i*5):119+4*i;
                    Sweep(axis,.54f,new(s*10,55,4),new(s*33,65,z*.66f,10),
                        new(s*edge,87,z,13),new((edge+1)*s,103,z-6,10),
                        new((edge-2)*s,tip-7,z-14,6),new((edge-8)*s,tip,z-19));
                    Sweep(axis,.53f,new(s*24,60,7),new(s*42,73,z+3,6),
                        new(s*(edge+3),92,z-3,6),new(s*(edge+2),105,z-12,4),
                        new(s*(edge+(boy?6:-7)),108+5*i,z-21));
                    Sweep(axis,.42f,new(s*39,78,z),new(s*edge,97,z-5,7),
                        new(s*(edge-1),114,z-16,8),new(s*(edge-7),128,z-18,5),
                        new(s*(edge-16),138-i*2,z-16));
                }
                Fringe();
                Sweep(axis,.46f,new(24*s,64,22),new(42*s,82,27,8),
                    new(45*s,99,23,8),new(42*s,113,24,5),new(38*s,124,22));
            }
            Fringe();
            if(boy) {
                // Vary the fringe length, lean and spacing across the brow.
                for(int i=-5;i<=5;i++) {
                    float t=i/5f,x=38*t;
                    float z=51-17*t*t,sign=i%2==0?1:-1;
                    float h=101+5*Sin(1.76f*i+.46f)+9*t*t;
                    float dx=4*Sin(2.8f*i)+3*sign;
                    Sweep(Vector3.right,.58f,new(-5+x*.37f,54,5),
                        new(x*.66f+dx,62+4*t*t,30-6*t*t,7),new(x+dx,80,z,8),
                        new(x,91,z+1+sign,5),new(x-dx*.9f-4,h,z-1));
                    Sweep(Vector3.right,.49f,new(x*.4f,56,13),new(x*.83f-3,68,z*.82f,4),
                        new(x-4,82,z+5,4),new(x+1,94,z+4,2),new(x+4+dx*.6f,h+5*sign,z+1));
                    Sweep(Vector3.right,.74f,new(x-7,69,z*.75f),new(x-7,83,z+6,1.2f),
                        new(x-3,94,z+5,1.12f),new(x+dx-5,h+3,z+2));
                }
                for(int s=-1;s<=1;s+=2) {
                    Sweep(Vector3.back*s,.41f,new(23*s,60,15),new(40*s,73,28,6),
                        new(48*s,85,22,6),new(57*s,91,14,3),new(60*s,89,10));
                }
            } else {
                // An offset part, lifted at the root and swept back at the temples.
                foreach(int s in new[]{-1,1}) {
                    var axis=new Vector3(.78f,-s*.58f,-.16f);
                    for(int i=0;i<5;i++) {
                        float u=i/4f;
                        float part=-14+u*8;
                        float x=s>0?8:-30;
                        Sweep(axis,.53f,new(part,62,29-25*u),
                            new(part+s*7,58+8*(1-u),40-22*u,7),
                            new(x+6*u*s,68+9*(1-u),s>0?48-14*u:39-13*u,10),
                            new(s*(29+13*u),87-10*u,44-19*u,9),
                            new(s*(39+11*u),92-6*u,32-27*u,7),
                            new(s*(44+3*u),95+4*u,25-35*u,4),new(s*(42-3*u),99+5*u,11-38*u));
                        if(i%2==0) Sweep(axis,.7f,new(part,65,28-u*9),
                            new(x-2*s,67+12*(1-u),s>0?53-15*u:43-14*u,1.8f),
                            new(s*(28+13*u),88-11*u,49-19*u,1.5f),
                            new(s*(41+8*u),94-6*u,33-28*u,1),new(s*43,98,18-35*u));
                    }
                    Sweep(axis,.44f,new(-13,67,35),new(-13+s*4,76,46,3),
                        new(s>0?1:-26,87,50-(s<0?6:0),4),new(s>0?13:-33,94,48-(s<0?8:0),2),
                        new(s>0?16:-36,101,s>0?48:35));
                }
            }
        }

        void Layers(bool bob) {
            float nape=bob?178:231;
            bind=p=>p.y<163?Blend("Head","Lengths",InverseLerp(113,163,p.y))
                :Blend("Lengths","Ends",InverseLerp(163,225,p.y));
            Wrap(1000,716,(p,u,v)=>Fibre(202*u+2*Sin(5*v+9*u),.46f-.27f*v,p.y-102,.56f),
                new(65,139,175,16,-10),new(89,115,199,25,-22),
                new(117,109,205,28,-23),new(145,105,209,23,-25),
                new(nape-16,108,206,20,bob?-23:-39),new(nape-6,121,193,12,bob?-22:-40),
                new(nape,157,157,1,bob?-23:-41));
            for(int i=-5;i<=5;i++) {
                float t=i/5f,x=t*45;
                float z=-49+25*t*t;
                int k=Clamp(i+3,0,6);
                float h=nape+(bob?4:8)+Sin(4.7f*i+1)*(bob?3:6)-(bob?0:15*Abs(t));
                Back(k,115,h,bob?.65f:1);
                float end=z-(bob?0:14);
                float wave=(bob?1:6)*Sin(i*1.4f+1);
                Sweep(Vector3.left,.54f,new(x*.15f,53,-9),new(x*.66f,66,z*.76f,9),
                    new(x-2,92,z,12),new(x,123,z-3,12),
                    new(x*1.17f+wave,h-29,end-6,12),new(x*1.17f+wave,h-12,end+1,8),
                    new(x*1.11f+wave,h,end+7));
                Sweep(Vector3.left,.44f,new(x*.21f,54,-12),new(x*.69f+3,70,z*.82f,5),
                    new(x+4,96,z-5,7),new(x+7,132,z-7,7),
                    new(x*1.18f+wave+3,h-25,end-10,7),new(x*1.16f+wave+5,h-6,end-5,4),
                    new(x*1.11f+8+wave,h+5,end+3));
                if(!bob) Sweep(Vector3.left,.65f,new(x,101,z-6),new(x+5,143,z-12,2),
                    new(x+wave+8,182,end-10,2.4f),new(x*1.27f+wave,h-16,end-13,2),
                    new(x*1.16f+wave-3,h+5,end+1));
            }
            foreach(int s in new[]{-1,1}) {
                Vector3 axis=Vector3.back*s;
                for(int i=0;i<5;i++) {
                    float z=25-i*11;
                    float edge=48-.009f*z*z;
                    float h=bob?173+4*Sin(i*4):206+5*i+6*s;
                    Back(s<0?0:6,110,h,bob?.64f:.86f);
                    Sweep(axis,.54f,new(s*9,54,4),new(33*s,67,z*.82f,9),
                        new(s*edge,93,z,12),new(s*(edge+1),124,z-4,11),
                        new(52*s,h-26,z-(bob?7:26),11),
                        new(51*s,h-8,z-(bob?11:43),8),new(43*s,h,z-(bob?14:48)));
                    Sweep(axis,.45f,new(s*18,57,11),new(s*40,73,z+2,6),
                        new(s*(edge+4),96,z,7),new(s*(edge+6),131,z-6,6),
                        new((bob?58:61)*s,h-22,z-(bob?8:32),5),
                        new(54*s,h-3,z-(bob?11:50),3),new(s*46,h+5,z-(bob?14:54)));
                    if(i%2==0) Sweep(axis,.77f,new(42*s,78,z),new(53*s,106,z-4,1.4f),
                        new((bob?56:53)*s,135,z-(bob?6:10),1.5f),
                        new((bob?62:65)*s,h-26,z-(bob?5:29),1.25f),
                        new(s*56,h-5,z-(bob?4:41),.85f),new(s*51,h+2,z-(bob?8:42)));
                }
                Fringe();
                float length=bob?169:157+6*s;
                Sweep(new Vector3(.63f,0,-s*.78f),.51f,new(6*s,56,14),
                    new(28*s,71,34,9),new(40*s,93,32,10),new(41*s,117,27,8),
                    new(40*s,length-16,31,5),new(35*s,length,33));
                Sweep(new Vector3(.64f,0,-s*.76f),.48f,new(22*s,68,28),
                    new(36*s,86,39,3),new(36*s,111,34,3),new(34*s,131,37,1.6f),
                    new(30*s,140,40));
            }
            Fringe();
            if(!bob) {
                // Split the long cut into loose curtains. Keep the cheek
                // pieces independent of the heavier layers behind the neck.
                foreach(int s in new[]{-1,1}) {
                    var axis=new Vector3(.88f,-.38f*s,0);
                    for(int i=0;i<4;i++) {
                        float u=i/3f;
                        Sweep(axis,.54f,new(-7,53,5),new(-6+s*(12+12*u),62,32-9*u,8),
                            new(s*(19+18*u),76,45-9*u,10),
                            new(s*(31+11*u),93,40-13*u,8),
                            new(s*(38+8*u),112,32-15*u,5),
                            new(s*(34+9*u),138+14*u,34-18*u));
                    }
                    Sweep(axis,.61f,new(-6,59,18),new(s*11-4,73,44,3),
                        new(s*23,91,47,3),new(s*30,110,40,1.6f),new(s*27,129,44));
                    Sweep(axis,.73f,new(-5,67,31),new(s*11-4,80,50,1.1f),
                        new(s*21,100,49,1.1f),new(s*25,117,46));
                }
                return;
            }
            for(int i=-5;i<=5;i++) {
                float t=i/5f,x=35*t,z=50-14*t*t;
                float dx=3*Sin(3*i+.6f),u=Abs(t);
                float h=99+2.4f*Sin(i*4.5f)+12*u*u;
                float w=4.8f;
                Sweep(Vector3.right,.52f,new(x*.28f-3,54,5),new(x*.7f-1,65,32-7*u,6),
                    new(x+dx*.4f,81,z+1,w+1),new(x+dx,h-5,z+2,w*.63f),
                    new(x+4*t+dx,h,z+1));
                if(i%3!=0) Sweep(Vector3.right,.72f,new(x*.74f,66,28-6*u),
                    new(x-3,80,z+4,1.6f),new(x-4,91,z+4,1.1f),new(x+2*t-2,h+4,z+3));
            }
        }
    }
}
