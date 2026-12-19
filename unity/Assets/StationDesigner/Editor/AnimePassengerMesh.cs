using System;
using System.Collections.Generic;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // The design space is in millimetres, with +Z facing the viewer. Every surface
    // shares one indexed skin. Secondary UV identifies the shading treatment.
    internal sealed class AnimePassengerMesh {
        // Unity may evaluate just the strongest one or two influences in
        // Play Mode. Pack in descending order, including fully bent hems.
        internal static BoneWeight[] OrderedWeights(List<BoneWeight> source) {
            var result=source.ToArray();
            Span<(float weight,int bone)> slots=stackalloc (float,int)[4];
            for(int i=0;i<result.Length;i++) {
                var w=result[i];
                slots[0]=(w.weight0,w.boneIndex0);
                slots[1]=(w.weight1,w.boneIndex1);
                slots[2]=(w.weight2,w.boneIndex2);
                slots[3]=(w.weight3,w.boneIndex3);
                for(int k=1;k<4;k++)
                    for(int j=k;j>0 && slots[j].weight>slots[j-1].weight;j--)
                        (slots[j-1],slots[j])=(slots[j],slots[j-1]);
                result[i]=new BoneWeight {
                    weight0=slots[0].weight,boneIndex0=slots[0].bone,
                    weight1=slots[1].weight,boneIndex1=slots[1].bone,
                    weight2=slots[2].weight,boneIndex2=slots[2].bone,
                    weight3=slots[3].weight,boneIndex3=slots[3].bone
                };
            }
            return result;
        }
        readonly List<Vector3> points = new();
        readonly List<Color32> colors = new();
        readonly List<Vector2> style = new();
        readonly List<int> triangles = new();
        readonly List<BoneWeight> weights = new();
        readonly Dictionary<string, int> indices = new();
        readonly List<Transform> bones = new();
        readonly Transform root;
        readonly bool girl, man, boy, senior;
        readonly float build, headSize, scale;
        readonly int skin, hair, top, trim, pants;
        const int Ink = 0x261e30, Milk = 0xfff9ea, Gold = 0xfad696;
        const int Cloth = 0, Skin = 1, Hair = 2, Paint = 3;
        static Vector3 P(float x,float y,float z) => new(x,y,z);
        static Color RGB(int c) => new Color32((byte)(c>>16),(byte)(c>>8),(byte)c,255);
        static readonly int[] Sides = {-1,1};
        Func<Vector3,BoneWeight> bind;
        bool onHead, onArm;
        public float StatureScale => scale;

        public AnimePassengerMesh(Transform root, int id) {
            this.root = root;
            girl = id == 0;
            man = id == 1;
            boy = id == 2;
            senior = id == 3;
            scale = new[]{.98f,1.077f,.774f,.917f}[id];
            build = new[]{.819f,1.044f,.94f,1.026f}[id];
            headSize = new[]{.936f,.886f,1.16f,.95f}[id];
            skin = new[]{0xffe8e3,0xfcd4bf,0xffdeca,0xf5cdb7}[id];
            hair = 0x1c1c24;
            top = new[]{0x75bfb8,0x405475,0xfabd53,0x458e8e}[id];
            trim = new[]{0x303049,0x252840,0x2b4c65,0x254361}[id];
            pants = new[]{0x37334f,0x253044,0x295378,0x353347}[id];
        }

        Vector3 Size(Vector3 p) {
            if (onHead) p = P(0,1420,0) + (p-P(0,1420,0))*headSize;
            else {
                p.x*=build;
                if(girl) {
                    // Match the standing turnaround using the same landmark
                    // map for both bind joints and cloth. Keep the soles fixed.
                    float y=p.y;
                    if(onArm) {
                        p.y+=116-50*InverseLerp(767,1030,y)-55*InverseLerp(1030,1350,y);
                        p.z*=.88f;
                    } else {
                        p.y+=60*InverseLerp(80,483,y)+36*InverseLerp(483,1000,y)
                             -84*InverseLerp(1000,1350,y)-12*InverseLerp(1350,1420,y);
                        p.z*=.90f;
                        // The skirt flares below a fitted waist.
                        p.x*=1+.091f*InverseLerp(1000,705,y)*InverseLerp(530,640,y);
                    }
                }
            }
            return p * (.001f*scale);
        }

        void Joint(string name, string parent, Vector3 p) {
            var joint = new GameObject(name).transform;
            joint.SetParent(parent == null ? root : bones[indices[parent]],false);
            joint.position = root.TransformPoint(Size(p));
            indices.Add(name,bones.Count);
            bones.Add(joint);
        }

        BoneWeight Blend(string a, string b, float w) {
            w = Clamp01(w);
            return new BoneWeight {boneIndex0=indices[a],weight0=1-w,boneIndex1=indices[b],weight1=w};
        }

        void Attach(string joint) {
            var weight = Blend(joint,joint,0);
            bind = _ => weight;
        }

        void Grid(int columns,int rows,Func<float,float,Vector3> surface,int color,
                  int type=Cloth,bool closed=true,Func<float,float,Color> tint=null,bool reverse=false) {
            if (color==skin) type=Skin;
            int start=points.Count, stride=closed?columns:columns+1;
            for (int j=0;j<=rows;j++) {
                for (int i=0;i<stride;i++) {
                    float u=(float)i/columns, v=(float)j/rows;
                    Vector3 p=surface(u,v);
                    points.Add(Size(p));
                    weights.Add(bind(p));
                    colors.Add(tint?.Invoke(u,v) ?? RGB(color));
                    style.Add(new Vector2(type,p.y*.001f));
                    if (j==0 || i==columns) continue;
                    int a=start+(j-1)*stride+i,b=start+(j-1)*stride+(i+1)%stride;
                    if (reverse) (a,b)=(b,a);
                    triangles.Add(a); triangles.Add(b); triangles.Add(a+stride);
                    triangles.Add(a+stride); triangles.Add(b); triangles.Add(b+stride);
                }
            }
        }

        // Rings run from hem to collar. Offset each section independently to
        // shape bent sleeves, overlapping seams, heels and toe boxes.
        readonly struct Ring {
            public readonly float y,w,d,x,z;
            public Ring(float y,float w,float d,float x=0,float z=0) {
                this.y=y; this.w=w; this.d=d; this.x=x; this.z=z;
            }
            public Vector3 At(float a) => P(x+w*Sin(a),y,z+d*Cos(a));
        }

        void Loft(int color,params Ring[] rings) {
            // Hermite interpolation with level ends at hems and cuffs.
            int steps=rings.Length>3?4:1;
            Grid(40,(rings.Length-1)*steps,(u,v)=>{
                float h=v*(rings.Length-1);
                int i=Min(FloorToInt(h),rings.Length-2);
                Vector3 At(int n)=>rings[Clamp(n,0,rings.Length-1)].At(2*PI*u);
                Vector3 a=At(i),b=At(i+1);
                if(steps==1 || Abs(b.y-a.y)<8) return Vector3.Lerp(a,b,h-i);
                var t=Curve(a,a+(b-At(i-1))/6,b-(At(i+2)-a)/6,b,h-i);
                t.y=Lerp(a.y,b.y,h-i);
                return t;
            },color);
        }
        void Oval(Vector3 center,Vector3 extent,int color,int type=Cloth) {
            Grid(20,12,(u,v)=>{
                float a=2*PI*u,b=PI*(v-.5f);
                return center+Vector3.Scale(extent,P(Sin(a)*Cos(b),Sin(b),Cos(a)*Cos(b)));
            },color,type);
        }
        static Vector3 Curve(Vector3 a,Vector3 b,Vector3 c,Vector3 d,float t) {
            float f=1-t;
            return f*f*f*a+3*f*f*t*b+3*t*t*f*c+t*t*t*d;
        }

        // Sweep an elliptical cross section along a curved centre line.
        void Stroke(int color,Func<float,Vector3> path,Func<float,float> width,float depth,
                    Vector3 outward,int type=Cloth,int steps=12) {
            Grid(type==Hair?12:8,steps,(u,v)=>{
                Vector3 tangent=(path(Min(1,v+.001f))-path(Max(0,v-.001f))).normalized;
                Vector3 across=Vector3.Cross(tangent,outward).normalized;
                Vector3 normal=Vector3.Cross(across,tangent);
                return path(v)+width(v)*(Sin(2*PI*u)*across+depth*Cos(2*PI*u)*normal);
            },color,type);
        }

        void Line(Vector3 a,Vector3 b,float radius,int color) {
            var axis=Abs((a-b).normalized.z)>.95f ? Vector3.up : Vector3.forward;
            Stroke(color,t=>Vector3.Lerp(a,b,t),_=>radius,1,axis,Cloth,2);
        }

        public void Build(SkinnedMeshRenderer renderer, Mesh mesh) {
            Joint("Hips",null,P(0,915,0));
            Joint("Chest","Hips",P(0,1090,0));
            Joint("Head","Chest",P(0,1390,0));
            onHead=true;
            Joint("Fringe","Head",P(0,1600,65));
            if(girl) {
                Joint("Lengths","Head",P(0,1505,-81));
                Joint("Ends","Lengths",P(0,1320,-163));
                onHead=false;
                Joint("Ribbon","Chest",P(0,1335,94));
                onHead=true;
                Joint("Streamers","Head",P(-105,1553,70));
                onHead=false;
                Joint("SkirtFront","Hips",P(0,902,0));
                Joint("SkirtBack","Hips",P(0,902,0));
            }
            onHead=false;
            foreach(int s in Sides) {
                string side=s<0?"Left":"Right";
                Joint(side+"Thigh","Hips",P(s*84,902,0));
                Joint(side+"Leg",side+"Thigh",P(s*84,483,0));
                Joint(side+"Foot",side+"Leg",P(s*84,80,0));
                Leg(s,side);
                onArm=true;
                Joint(side+"Arm","Chest",P(s*(girl?153:174),1320,0));
                Joint(side+"Forearm",side+"Arm",P(s*201,1030,-21));
                Joint(side+"Wrist",side+"Forearm",P(s*218,767,24));
                if(girl) {
                    Joint(side+"Fingers",side+"Wrist",P(s*218,699,35));
                    Joint(side+"Tips",side+"Fingers",P(s*214,665,35));
                }
                Sleeve(s,side);
                onArm=false;
            }
            Jacket();
            onHead=true;
            Attach("Head");
            BlankHead();
            Hairstyle();
            mesh.indexFormat=UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(points);
            mesh.SetColors(colors);
            mesh.SetUVs(1,style);
            mesh.SetTriangles(triangles,0);
            mesh.boneWeights=OrderedWeights(weights);
            mesh.bindposes=bones.ConvertAll(t=>t.worldToLocalMatrix*root.localToWorldMatrix).ToArray();
            mesh.RecalculateNormals();
            renderer.sharedMesh=mesh;
            renderer.bones=bones.ToArray();
            renderer.rootBone=bones[0];
            renderer.enabled=false;
        }

        void BlankHead() {
            // A continuous blank silhouette from chin to crown.
            Loft(skin,new(1410,1,1,0,67),new(1417,24,27,0,57),new(1436,54,63,0,31),
                 new(1469,84,91,0,12),new(1501,98,105,0,2),new(1548,106,111,0,-2),
                 new(1592,103,106,0,-3),new(1646,77,73),new(1673,15,18),new(1676,0,0));
            foreach(int s in Sides) {
                Oval(P(s*99,1498,-1),P(13,24,12),skin);
                if(girl||senior) {
                    Line(P(s*104,1482,11),P(s*104,1457,11),1.3f,Gold);
                    Oval(P(s*104,1455,11),P(4,7,4),Gold);
                }
            }
        }

        // Layer tapered brush shapes with off-centre ink strokes. The broad
        // highlights follow the painted lock rather than the scene lighting.
        void Lock(Vector3 a,Vector3 b,Vector3 c,Vector3 d,float width,Vector3 normal,
                  float value=1,float depth=.45f,bool glint=true) {
            Vector3 Path(float t)=>Curve(a,b,c,d,t);
            Vector3 Point(float u,float t) {
                var tan=(Path(t+.001f)-Path(t-.001f)).normalized;
                var across=Vector3.Cross(tan,normal).normalized;
                var outwards=Vector3.Cross(across,tan);
                float w=width*Pow(1-t,.69f)*(.53f+1.32f*Sin(PI*t));
                return Path(t)+w*(across*Sin(2*PI*u)+outwards*depth*Cos(2*PI*u));
            }
            Color light=RGB(0x646477);
            Grid(24,36,Point,hair,Hair,true,(u,t)=>{
                float k=Sin(2*PI*u),y=Point(u,t).y;
                float shine=y-1604+8*k+3*Sin(7*k);
                float glimmer=glint?Exp(-shine*shine/43)*(.37f+.20f*Cos(k*9)):0;
                float side=.9f+.1f*Cos(2*PI*u)+.08f*k;
                return Color.Lerp(RGB(hair)*value*side,light,glimmer+.11f*Sin(PI*t)+.08f*t);
            });
            if(width>24) {
                Stroke(0x201c33,t=>Point(.147f-.06f*Sin(t*PI),.14f+.84f*t),
                       t=>.74f*Sin(PI*t),1,normal,Paint,28);
            }
        }

        void Hairstyle() {
            Oval(P(0,1583,-17),P(117,112,126),hair,Hair);
            Oval(P(0,1534,-52),P(111,108,89),hair,Hair);
            if(girl) {
                // Two bending zones below the nape. The fine flyaways and
                // broad underpainting share the same roots.
                bind=p=>p.y>1395 ? Blend("Head","Lengths",InverseLerp(1530,1395,p.y))
                                   : Blend("Lengths","Ends",InverseLerp(1395,1164,p.y));
                Lock(P(0,1640,-53),P(-15,1553,-151),P(7,1247,-190),P(-60,1133,-200),
                    91,Vector3.back,.82f,.26f,false);
                for(int i=-3;i<=3;i++) {
                    float x=i*32;
                    float end=1090+Abs(i)*35+35*Sin(3.6f*i);
                    Lock(P(x*.54f,1677,-41),P(x*1.32f+7,1543,-205+6*i*i),
                         P(x*1.08f-62,1236,-273+7*i*i),P(x*1.40f+43*Sin(i),end,-204+13*i),
                         42-Abs(i)*3,P(.22f*i,0,-1),1.04f+.15f*Sin(i),.49f);
                }
                // Narrow overlay locks carry the painted crown into the lengths.
                for(int i=-2;i<=2;i++) {
                    float x=36*i;
                    Lock(P(x*.42f,1670,-56),P(x*1.7f+24,1576,-247+13*i*i),
                         P(x*1.3f-38,1312,-206+9*i*i),P(x-11,1206+17*i,-251),
                         24,Vector3.back,1.15f,.28f);
                }
                foreach(int s in Sides) {
                    var side=Vector3.right*s;
                    Lock(P(s*79,1617,-31),P(s*159,1480,-52),P(s*77,1341,-175),
                         P(s*167-18,1216,-147),36,side,1.18f);
                    Lock(P(s*92,1581,-22),P(s*138,1482,-53),P(s*108,1232,-248),
                         P(s*196-25,1256,-179),12,side,1.12f);
                }
            }
            Attach("Head");
            for(int i=0;i<16;i++) {
                float a=1.12f+i*(2*PI-2.24f)/15;
                var n=P(Sin(a),0,Cos(a));
                float end=girl?1378:senior?1440:1456;
                Lock(P(0,1681,-8)+n*35,P(0,1639,-6)+n*152,P(0,1495,-11)+n*126,
                     P(0,end+27*Sin(4*i),girl?-127:-29)+n*(girl?98:94),
                     39,n,1+.12f*Cos(4*i));
            }
            bind=p=>Blend("Head","Fringe",InverseLerp(1600,1440,p.y));
            if(girl) {
                // Long side-swept fringe, parted above the left temple.
                var front=Vector3.forward;
                Lock(P(-44,1674,24),P(22,1692,92),P(41,1555,139),P(138,1562,50),37,front,1.12f);
                Lock(P(-40,1671,32),P(4,1666,117),P(42,1552,138),P(126,1551,48),30,front,1.15f);
                Lock(P(-43,1662,54),P(-5,1611,148),P(31,1550,117),P(73,1531,101),25,front,1.02f);
                Lock(P(-47,1664,23),P(-102,1659,89),P(-78,1547,95),P(-133,1537,29),42,front,1.15f);
                Lock(P(-45,1668,57),P(-88,1609,131),P(-56,1586,103),P(-110,1544,77),26,front,1.2f);
                Lock(P(66,1610,76),P(111,1536,91),P(51,1452,104),P(104,1402,98),22,front,1.09f);
                Lock(P(-82,1598,71),P(-109,1531,72),P(-52,1464,100),P(-97,1429,123),23,front,1.03f);
                Lock(P(-88,1579,65),P(-115,1533,71),P(-78,1423,90),P(-112,1400,68),8,front,1.22f);
                Lock(P(-38,1666,50),P(-53,1593,131),P(-31,1572,129),P(-61,1548,113),9,front,1.35f);
                Attach("Head");
                Blossom(P(-102,1566,86),1.06f);
                bind=p=>Blend("Head","Streamers",InverseLerp(1564,1445,p.y));
                for(int k=0;k<2;k++) {
                    Grid(8,28,(u,t)=>{
                        var p=Curve(P(-105,1562,77),P(-148,1492,65),P(-92-25*k,1440,-91),
                                    P(-168-8*k,1342+44*k,-109-36*k),t);
                        return p+P(3*Sin(PI*u),(u-.5f)*22*t,(u-.5f)*16);
                    },top,Cloth,false,(u,t)=>Color.Lerp(RGB(0x3e737d),RGB(0xa8e5d4),Sin(PI*u)));
                }
                Attach("Head");
                for(int i=0;i<3;i++) {
                    var p=P(-108-7*i,1542-11*i,71-i*4);
                    Oval(p,Vector3.one*3.6f,Gold);
                }
            } else {
                float part=senior?28:man?-52:-22;
                for(int i=-4;i<=4;i++) {
                    float x=i*22,y=(senior?1606:man?1554:1551)+17*Sin(4*i+1)-i*4;
                    if(Abs(i)==4) y=senior?1553:1480;
                    float z=117-x*x*.0042f;
                    Lock(P(part,1683,29),P(x*.63f,1680,135),P(x*1.3f+14,1583,z+14),
                         P(x-16*Sin(i+1),y,z),26+7*Cos(i),Vector3.forward,1+.13f*Cos(3*i));
                }
                if(man) {
                    Lock(P(-60,1648,58),P(-95,1598,124),P(-31,1562,118),P(-62,1519,107),
                         19,Vector3.forward,1.18f);
                    Lock(P(-61,1666,33),P(-24,1723,18),P(55,1706,41),P(71,1684,90),
                         14,Vector3.forward,1.17f);
                }
            }
            Attach("Head");
            if(senior) {
                Oval(P(0,1603,-151),P(78,78,64),hair,Hair);
                Line(P(-94,1620,-142),P(109,1580,-154),4,Gold);
                Oval(P(109,1580,-154),Vector3.one*11,top);
            }
            if(boy) {
                Oval(P(0,1622,-8),P(146,103,163),trim);
                Oval(P(0,1617,103),P(134,13,107),top);
                Oval(P(0,1658,144),P(23,22,9),Milk);
                Line(P(-12,1658,154),P(12,1658,154),4,trim);
            }
        }

        void Blossom(Vector3 center,float size) {
            for(int i=0;i<5;i++) {
                float a=2*PI*i/5;
                var petal=center+P(Cos(a),Sin(a),-.19f*Cos(a))*size*13;
                Oval(petal,Vector3.one*size*9,0xffebe3);
            }
            Oval(center+Vector3.forward*6,Vector3.one*size*8,Gold);
        }

        void Leg(int s,string side) {
            float x=s*84;
            bind=p=>Blend(side+"Leg",side+"Thigh",InverseLerp(423,543,p.y));
            if(girl) {
                Loft(skin,new(90,29,34,x),new(201,30,36,x,-4),new(272,38,48,x,-5),
                     new(355,48,55,x,-6),new(417,45,47,x,1),new(465,40,44,x,5),
                     new(493,42,47,x,5),new(524,44,49,x,1),new(661,57,66,x),
                     new(768,66,77,x),new(838,56,60,x));
                Boot(s,side,x);
                return;
            }
            if(boy) {
                Loft(skin,new(209,32,39,x),new(275,33,42,x),
                     new(315,49,60,x,-8),new(380,52,61,x,-6),new(453,46,51,x,3),
                     new(490,48,53,x,4),new(571,54,67,x),new(601,61,73,x),new(650,64,79,x));
            }
            {
                float baseY=boy?580:114;
                float width=boy?83:senior?80:62;
                Loft(pants,new(baseY,0,0,x),new(baseY,width, width*1.21f,x),new(baseY+35,width+2,width*1.2f,x),
                     new(baseY+80,width-4,width*1.23f,x,-4),new(boy?740:445,width-5,82,x),
                     new(boy?775:505,width,84,x,5),new(820,80,98,x),new(900,76,90,x),new(938,60,69,x));
                Loft(boy?trim:0x424760,new(baseY-1,width+1,width*1.21f+1,x),new(baseY+23,width+3,width*1.21f+2,x));
            }
            if(boy) {
                Loft(Milk,new(68,36,43,x),new(240,47,54,x,-7),new(305,53,64,x,-8),new(305,0,0,x,-8));
                Loft(trim,new(257,51,60,x,-8),new(278,53,63,x,-8));
            }
            Attach(side+"Foot");
            int upper=senior?Ink:Milk;
            Loft(senior?Ink:trim,new(0,0,0,x,45),new(0,47,112,x,45),new(13,54,123,x,45),new(32,55,122,x,45));
            Loft(upper,new(31,55,122,x,45),new(51,56,118,x,44),new(65,51,105,x,35),
                 new(85,46,79,x,11),new(128,43,57,x,-4),new(128,0,0,x,-4));
            if(!senior) {
                for(int i=0;i<3;i++) Line(P(x-26,86+i*10,89-i*14),P(x+26,86+i*10,89-i*14),4,trim);
                Line(P(x+s*52,55,44),P(x+s*47,77,-10),9,top);
            }
        }

        void Boot(int s,string side,float x) {
            bind=p=>Blend(side+"Foot",side+"Leg",InverseLerp(86,151,p.y));
            Loft(0x292439,new(0,0,0,x,45),new(1,42,106,x,45),new(9,51,118,x,44),
                 new(24,53,120,x,44),new(30,51,118,x,42));
            Loft(0x413b51,new(24,51,118,x,42),new(47,52,117,x,41),new(63,50,101,x,28),
                 new(87,46,74,x,11),new(129,42,53,x),new(162,45,53,x),
                 new(205,48,59,x),new(207,0,0,x));
            Loft(0x302c44,new(171,47,57,x),new(201,51,62,x),new(223,52,62,x),new(224,32,38,x));
            Loft(0x74637b,new(208,52,64,x),new(212,52,64,x));
            Oval(P(x+s*40,191,38),P(8,8,6),Gold);
            for(int i=0;i<5;i++) {
                float h=79+i*17,z=57+44*Exp(-i*.93f);
                foreach(int k in Sides) {
                    Oval(P(x+k*18,h,z-6),Vector3.one*4,0xc2a489);
                    Stroke(0x211d33,t=>P(x+k*18*(1-2*t),h+t*12,z-5+6*Sin(t*PI)-t*(z-53)*.58f),
                        _=>2.4f,1,Vector3.forward);
                }
            }
        }

        void Sleeve(int s,string side) {
            if(girl) {
                bind=p=>Blend(side+"Forearm",side+"Arm",InverseLerp(975,1082,p.y));
                Loft(skin,new(745,15,20,s*218,28),new(777,20,23,s*218,24),
                    new(899,29,34,s*212,4),new(978,34,36,s*204,-14),new(1030,31,34,s*201,-21),
                    new(1120,36,41,s*184,-15),new(1240,41,44,s*166,-4));
                Attach(side+"Arm");
                // Gather the voile into a cuff, then flare the sleeve edge.
                Grid(96,32,(u,v)=>{
                    float a=u*PI*2;
                    float r=Pow(Max(0,Sin(PI*v)),.62f)*(1.18f-.39f*v);
                    float gather=1+.062f*Cos(a*9+v*3)+.026f*Sin(a*14);
                    float w=(36*(1-v)+38*r)*gather;
                    return P(s*(191-56*v)+w*Sin(a),1157+199*v+5*Cos(5*a)*r,
                             w*1.11f*Cos(a)-10+10*v);
                },Milk,Cloth,true,(u,v)=>Color.Lerp(RGB(0xc3c1d3),RGB(0xfffaf1),
                    .37f+.56f*v+.18f*Sin(18*PI*u+v*3)));
                Grid(112,12,(u,v)=>{
                    float a=2*PI*u,w=45+(1-v)*(13+6*Sin(11*a));
                    return P(s*(197-8*v)+w*Sin(a),1088+64*v+5*Cos(11*a)*(1-v),w*Cos(a)-13);
                },Milk,Cloth,true,(u,v)=>Color.Lerp(RGB(0xb5b1c7),RGB(Milk),.5f+.32f*Sin(22*PI*u)-.18f*v));
                Loft(0x4e918f,new(1137,49,53,s*191,-13),new(1168,54,55,s*188,-12));
                Loft(Gold,new(1143,51,54,s*191,-13),new(1147,51,54,s*191,-13));
                Blossom(P(s*227,1150,26),.59f);
            } else {
                JacketSleeve(s,side);
            }
            bind=p=>Blend(side+"Wrist",side+"Forearm",InverseLerp(746,791,p.y));
            float x=s*218;
            Loft(skin,new(685,10,27,x,36),new(707,14,33,x,34),new(744,16,26,x,27),new(770,18,22,x,24),new(792,16,19,x,21));
            Attach(side+"Wrist");
            for(int i=0;i<4;i++) {
                float z=60-i*16,length=65-6*Abs(i-1)-i*i;
                if(girl) bind=p=>p.y>686
                    ? Blend(side+"Wrist",side+"Fingers",InverseLerp(705,686,p.y))
                    : Blend(side+"Fingers",side+"Tips",InverseLerp(685,654,p.y));
                Vector3 Path(float t)=>P(x-s*(15+i*3)*t*t,703-(length+7)*t,z+(1.5f-i)*t*6);
                Stroke(skin,Path,t=>8.4f-2.5f*t*t,1,Vector3.forward);
                Oval(Path(1),Vector3.one*6,skin);
            }
            Attach(side+"Wrist");
            Stroke(skin,t=>P(x-s*16*t,741-51*t,48+24*t),t=>11-4*t,1,Vector3.forward);
            Oval(P(x-s*16,690,72),Vector3.one*7,skin);
        }

        void JacketSleeve(int s,string side) {
            int jacket=boy?0xffc644:top;
            float x=s*218;
            bind=p=>Blend(side+"Forearm",side+"Arm",InverseLerp(968,1092,p.y));
            Loft(jacket,new(807,39,42,x,19),new(825,53,56,x,16),new(887,61,67,x,3),
                 new(990,55,64,s*204,-16),new(1011,60,67,s*202,-17),new(1035,54,60,s*201,-19),
                 new(1078,61,70,s*198,-18),new(1230,65,76,s*186,-6),new(1305,65,74,s*171),
                 new(1340,53,59,s*164),new(1360,26,29,s*154),new(1364,0,0,s*148));
            Loft(trim,new(768,40,45,x,24),new(822,45,48,x,18));
            Loft(girl?Milk:boy?top:Gold,new(784,43,48,x,22),new(792,44,48,x,21));
            if(boy) Loft(trim,new(1184,69,79,s*190,-9),new(1206,69,79,s*188,-8));
        }

        void SilkDress() {
            Attach("Hips");
            Loft(0x3a334d,new(819,139,78),new(899,148,91),new(981,123,87));
            bind=p=>{
                float fall=SmoothStep(0,1,InverseLerp(990,765,p.y));
                float front=SmoothStep(0,1,InverseLerp(-146,146,p.z));
                return new BoneWeight {
                    boneIndex0=indices["Hips"],weight0=1-fall,
                    boneIndex1=indices["SkirtFront"],weight1=fall*front,
                    boneIndex2=indices["SkirtBack"],weight2=fall*(1-front)
                };
            };
            // Six petal-shaped panels, with an independently scalloped lining.
            Vector3 Panel(float u,float v,float offset=0) {
                float a=2*PI*u;
                float bell=Pow(1-v,.76f);
                float wave=Cos(6*a);
                float fold=(5*wave+3*Cos(12*a)+4*Sin(9*a))*(1-v);
                float hem=650-13*wave+9*Sin(3*a)+7*Cos(a);
                return P((118+128*bell+fold+offset)*Sin(a),Lerp(hem,1034,v),
                         (85+97*bell+fold+offset)*Cos(a));
            }
            Grid(192,12,(u,v)=>{
                float a=u*PI*2;
                var p=Panel(u,v*.32f,-15+(1-v)*8*Cos(a*24));
                p.y-=(1-v)*(30+9*Sin(24*a));
                return p;
            },Milk,Cloth,true,(u,v)=>Color.Lerp(RGB(0xa99fb7),RGB(0xfffaf4),.47f+.31f*Cos(48*PI*u)-v*.34f));
            Grid(192,34,(u,v)=>Panel(u,v),top,Cloth,true,(u,v)=>{
                float a=u*2*PI;
                float fold=Cos(6*a);
                var c=Color.Lerp(RGB(0x3c778c),RGB(0x9ed6be),Pow(v,.72f));
                c*=.98f+.062f*fold+.036f*Sin(9*a);
                return Color.Lerp(c,RGB(0x355672),.34f*Pow((1-fold)*.5f,6));
            });
            void Border(float start,float width,int color) {
                Grid(192,2,(u,v)=>Panel(u,start+width*v,2.4f),color);
            }
            Border(.008f,.021f,0x34516a);
            Border(.078f,.046f,0x284d66);
            Border(.143f,.009f,Gold);
            for(int k=0;k<12;k++) {
                float center=k/12f;
                // Gold leaf embroidery is drawn on the same curved panels as
                // the hem, with exactly the same deformation at every stitch.
                foreach(int sign in Sides) {
                    Grid(1,10,(u,v)=>Panel(center+sign*(.013f*v+.003f*(u-.5f)*Sin(PI*v)),
                        .185f+.031f*v+.024f*(u-.5f)*Sin(PI*v),3),Gold,Paint,false);
                }
                Grid(1,8,(u,v)=>Panel(center+.004f*(u-.5f)*Sin(PI*v),.19f+.06f*v,3),Milk,Paint,false);
            }
            for(int i=0;i<6;i++) {
                float u=(i+.5f)/6f;
                Stroke(0x406b79,t=>Panel(u,.15f+t*.81f,2),t=>1.15f-.53f*t,1,Vector3.forward,Paint,24);
                var p=Panel(u,.2f,5);
                Oval(p,P(3,5,3),Gold);
            }
            bind=p=>Blend("Hips","Chest",InverseLerp(1000,1180,p.y));
            Loft(trim,new(994,125,93),new(1027,126,92),new(1093,112,85),
                 new(1163,124,98,0,6),new(1222,149,116,0,16),new(1263,156,108,0,12),
                 new(1308,157,86,0,6),new(1341,146,72),new(1367,69,55),new(1374,0,0));
            Loft(0x27233b,new(1024,129,96),new(1071,120,95));
            Loft(0x736075,new(1042,128,97),new(1058,125,97));
            foreach(int h in new[]{1025,1071}) {
                float w=h==1025?130:121;
                Loft(Gold,new(h,w,97),new(h+3,w,97));
            }
            foreach(int s in Sides) {
                for(int i=0;i<3;i++)
                    Oval(P(s*(54+5*i),1094+33*i,81+9*i),Vector3.one*5,Gold);

            }
            Oval(P(0,1050,101),P(20,18,5),Gold);
            Oval(P(0,1050,107),P(14,13,6),0x389b98);
            Attach("Chest");
            Loft(skin,new(1307,58,50),new(1390,39,40),new(1458,44,47));
            Loft(Milk,new(1350,78,67),new(1388,59,57),new(1396,44,49));
            Loft(0x426d7a,new(1372,70,66),new(1380,68,64));
            Vector3 Bib(float u,float v) {
                float x=2*u-1;
                float y=Lerp(1177+19*x*x,1367,v);
                float z=140-69*Pow(Abs(v-.27f)/.73f,1.7f);
                return P(x*Lerp(55,83,v),y,z-14*x*x+2*Sin(PI*u*16));
            }
            Grid(80,28,Bib,Milk,Cloth,false,(u,v)=>Color.Lerp(RGB(0xb4b4cd),RGB(Milk),
                .76f+.22f*Sin(16*PI*u)-.28f*v));
            for(int i=0;i<3;i++) Oval(Bib(.5f,.16f+.19f*i)+Vector3.forward*2,Vector3.one*5,Gold);
            foreach(int s in Sides) {
                float edge=s>0?1:0;
                Stroke(0x27243c,t=>Bib(edge,t),_=>9,1,Vector3.forward,steps:24);
                Stroke(Gold,t=>Bib(edge,t)+Vector3.forward*10,_=>1.35f,1,Vector3.forward,steps:24);
                bind=p=>Blend("Chest","Ribbon",InverseLerp(1332,1242,p.y));
                Grid(10,24,(u,v)=>{
                    float w=(u-.5f)*(23+v*14);
                    return P(s*(8+w+39*v),1336-95*v+v*8*Sin(u*PI),107+39*v+5*Sin(PI*u));
                },0x52938e,Cloth,false,(u,v)=>Color.Lerp(RGB(0x477782),RGB(0x93d5bc),Sin(PI*u)));
                Attach("Chest");
                Grid(24,24,(u,v)=>{
                    float a=u*PI*2,w=Sin(PI*v);
                    return P(s*(7+64*v),1330+12*v+(8+25*v)*Sin(a)*Pow(Max(0,w),.25f),
                             113-12*v+16*w*Cos(a));
                },top,Cloth,true,(u,v)=>Color.Lerp(RGB(0x38717c),RGB(0xa3decd),.22f+.47f*v+.2f*Sin(PI*4*u)));
            }
            Oval(P(0,1335,128),P(15,17,10),Gold);
            Oval(P(0,1335,137),P(10,13,6),0x318883);
        }

        void Jacket() {
            if(girl) {
                SilkDress();
                return;
            }
            Attach("Hips");
            Loft(pants,new(865,85,60),new(907,145,97),new(1000,133,94));
            bind=p=>Blend("Hips","Chest",InverseLerp(967,1180,p.y));
            float hem=senior?876:933;
            Loft(top,new(hem,166,119),new(hem,172,125),new(hem+52,173,125),new(hem+90,179,127),
                 new(1120,157,112),new(1220,171,124,0,7),new(1280,185,115,0,4),new(1326,192,98),
                 new(1352,165,89),new(1376,78,67),new(1378,0,0));
            Loft(trim,new(hem-5,169,126),new(hem-5,180,132),new(hem+44,181,133));
            Loft(Gold,new(hem+16,188,142),new(hem+22,189,143));
            foreach(int s in Sides) {
                Line(P(91*s,hem+72,118),P(s*153,hem+142,69),7,trim);
            }
            Attach("Chest");
            Loft(skin,new(1320,68,62),new(1390,42,44),new(1460,48,50));
            if(boy||man) {
                Oval(P(0,1320,-96),P(169,76,95),trim);
                Loft(man?0xdad9d0:trim,new(1320,115,104),new(1382,111,104,0,-8),new(1393,62,66));
            }
            if(!senior) {
                float bottom=man?947:1180;
                // Carry the inset back through the coat at both lapels, including
                // the top edge visible from above on the station camera.
                bind=p=>Blend("Hips","Chest",InverseLerp(967,1180,p.y));
                Vector3 Inset(float u,float v) {
                    float x=(2*u-1)*Lerp(man?72:5,84,v);
                    float y=Lerp(bottom,1368,v);
                    float z=Lerp(138,127,InverseLerp(1010,1120,y))
                            +12*InverseLerp(1120,1220,y)-45*Pow(InverseLerp(1220,1368,y),2);
                    return P(x,y,z-x*x*.002f);
                }
                Grid(16,24,Inset,boy?trim:Milk,Cloth,false);
                Grid(16,1,(u,v)=>Inset(u,1)-Vector3.forward*(v*66),boy?trim:Milk,Cloth,false);
                Grid(16,1,(u,v)=>Inset(u,0)-Vector3.forward*(v*42),trim,Cloth,false,reverse:true);
                foreach(int s in Sides) {
                    float edge=s<0?0:1;
                    Grid(1,24,(u,v)=>Inset(edge,v)-Vector3.forward*(u*50),trim,Cloth,false,reverse:s<0);
                    Stroke(trim,t=>Inset(edge,t)+Vector3.forward*2,_=>10,.68f,Vector3.forward,steps:24);
                    if(boy||man) {
                        Line(P(s*49,1352,112),P(s*41,1210,148),4,man?trim:Milk);
                        Oval(P(s*41,1209,148),P(5,11,5),man?Gold:Milk);
                    }
                }
                Attach("Chest");
                if(man) {
                    Stroke(0x398a98,t=>P(123-247*t,1352-311*t,86+62*Sin(t*PI)+24*t),_=>18,.26f,Vector3.forward);
                    Stroke(0x256576,t=>P(123-286*t,1352-311*t,-83-42*Sin(t*PI)+23*t*t),_=>18,.26f,Vector3.forward);
                    Stroke(0x256576,t=>P(-163-17*Sin(PI*t),1041,-60+159*t),_=>18,.26f,Vector3.left);
                    Stroke(0x398a98,t=>P(123,1352+19*Sin(PI*t),86-170*t),_=>18,.26f,Vector3.up);
                    Oval(P(123,1352,86),P(18,14,8),0x398a98);
                    Loft(trim,new(925,1,1,-121,126),new(938,73,45,-121,126),new(965,89,51,-121,126),
                         new(1076,87,55,-121,126),new(1104,66,39,-121,126),new(1110,1,1,-121,126));
                    Stroke(Gold,t=>P(-193+147*t,1052,161+25*Sin(t*PI)),_=>3,1,Vector3.forward);
                    Line(P(-147,1052,186),P(-147,1022,186),5,Gold);
                    for(int i=0;i<3;i++) Line(P(-108+i*10,973,182),P(-101+i*10,988,182),2,Milk);
                }
            } else {
                Loft(trim,new(1362,84,80),new(1403,66,67));
                Stroke(trim,t=>Curve(P(0,1397,69),P(0,1250,160),P(119,1322,105),P(148,1193,68),t),
                       _=>5,1,Vector3.forward);
                // Embroidered plum sprig.
                Stroke(0xf5d699,t=>P(-123+74*t,1118+81*t,82+43*t),_=>2,1,Vector3.forward);
                for(int i=0;i<3;i++) {
                    var center=P(-107+30*i,1148+23*i,90+18*i);
                    for(int k=0;k<5;k++)
                        Oval(center+P(9*Cos(1.257f*k),9*Sin(1.257f*k),0),P(6,6,4),Milk);
                    Oval(center+Vector3.forward*4,Vector3.one*4,Gold);
                }
                for(int i=0;i<3;i++) {
                    float y=1340-i*60,x=i*52,z=i==0?112:i==1?122:110;
                    Line(P(x-21,y,z),P(x+21,y,z),3,Gold);
                    Oval(P(x,y,z),Vector3.one*7,Gold);
                }
            }
            if(boy) {
                Oval(P(0,1130,-178),P(163,198,101),trim);
                Oval(P(0,1085,-256),P(127,104,57),0x4485a1);
                Stroke(top,t=>P(-103+206*t,1110,-294-20*Sin(PI*t)),_=>5,1,Vector3.forward);
                Oval(P(0,1198,-275),P(28,28,5),Milk);
                Line(P(-17,1198,-281),P(17,1198,-281),5,trim);
                foreach(int s in Sides) {
                    Stroke(trim,t=>Curve(P(s*135,1145,-174),P(s*154,1548,-13),
                           P(s*94,1367,186),P(s*157,1049,81),t),_=>19,.55f,Vector3.right*s);
                }
            }
        }
    }
}
