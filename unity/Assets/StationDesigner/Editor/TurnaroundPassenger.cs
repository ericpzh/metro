using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // A skinned reconstruction from the three local review stills. Author
    // cross sections in front-view pixel coordinates. Depth is in the same
    // units, with +Z toward the viewer. The atlas is built once in bind space.
    internal sealed class TurnaroundPassenger {
        public const string Folder="../.preview/unity/anime-passengers/source/";
        public const float Pixel=.00236f;
        public static bool Available => File.Exists(Folder+"front.png") &&
            File.Exists(Folder+"back.png") && File.Exists(Folder+"side.png");
        public const float Scale=Pixel*699/1.70f;
        const int Size=2048;
        readonly List<Vector3> points=new();
        readonly List<Vector2> uv=new();
        readonly List<int> indices=new();
        readonly List<BoneWeight> weights=new();
        readonly Dictionary<string,int> joints=new();
        readonly List<Transform> bones=new();
        readonly Transform root;
        readonly Texture2D front,back,side;
        readonly Color32[] paint=new Color32[Size*Size];
        readonly int[] skyline=new int[Size];
        Func<Vector3,BoneWeight> bind;
        static Vector3 World(Vector3 p)=>new Vector3(157-p.x,747-p.y,p.z)*Pixel;
        static Color RGB(int c)=>new Color32((byte)(c>>16),(byte)(c>>8),(byte)c,255);

        public TurnaroundPassenger(Transform root,Func<Texture2D,Texture2D> own) {
            this.root=root;
            Texture2D Read(string file,int width,int height) {
                var tex=own(new Texture2D(2,2,TextureFormat.RGBA32,false,true));
                if(!tex.LoadImage(File.ReadAllBytes(Folder+file)) || tex.width!=width || tex.height!=height)
                    throw new InvalidDataException($"Expected {width}x{height} for {file}");
                return tex;
            }
            front=Read("front.png",328,777);
            back=Read("back.png",455,803);
            side=Read("side.png",307,828);
        }

        void Joint(string name,string parent,float x,float y,float z=0) {
            var t=new GameObject(name).transform;
            t.SetParent(parent==null?root:bones[joints[parent]],false);
            t.position=root.TransformPoint(World(new Vector3(x,y,z)));
            joints.Add(name,bones.Count);
            bones.Add(t);
        }

        BoneWeight Blend(string a,string b,float w) {
            w=Clamp01(w);
            return new BoneWeight {boneIndex0=joints[a],boneIndex1=joints[b],weight0=1-w,weight1=w};
        }
        void Attach(string name) {
            var weight=Blend(name,name,0);
            bind=_=>weight;
        }

        // Round trips to the source projections happen only during atlas
        // generation. Occluded parts use the adjoining material's base tone.
        static Color Sample(Texture2D image,float x,float y,int fallback) {
            Color c=image.GetPixelBilinear(x/image.width,1-y/image.height);
            bool sky=c.b>c.r+.328f && c.g>c.r+.21f;
            return sky?RGB(fallback):c;
        }
        Color Front(Vector3 p,int fallback)=>Sample(front,p.x,p.y,fallback);
        static float Rear(float u)=>SmoothStep(0,1,InverseLerp(.12f,-.25f,Cos(2*PI*u)));

        void Patch(int width,int height,int nx,int ny,Func<float,float,Vector3> surface,
                   Func<Vector3,float,float,Color> pigment) {
            const int pad=2;
            int span=width+2*pad,top=Size,left=0;
            for(int start=0;start+span<=Size;start++) {
                int h=0;
                for(int k=start;k<start+span && h<top;k++) h=Max(h,skyline[k]);
                if(h<top) { left=start; top=h; }
                if(top==0) break;
            }
            if(top+height+2*pad>Size) throw new InvalidOperationException("Passenger atlas overflow");
            int x=left+pad,y=top+pad;
            for(int k=left;k<left+span;k++) skyline[k]=top+height+2*pad;
            for(int j=-pad;j<height+pad;j++) {
                float v=Clamp01((j+.5f)/height);
                for(int i=-pad;i<width+pad;i++) {
                    float u=Clamp01((i+.5f)/width);
                    paint[(y+j)*Size+x+i]=pigment(surface(u,v),u,v);
                }
            }
            for(int j=0;j<=ny;j++) {
                float v=(float)j/ny;
                for(int i=0;i<=nx;i++) {
                    float u=(float)i/nx;
                    Vector3 p=surface(u,v);
                    int last=points.Count;
                    points.Add(World(p));
                    weights.Add(bind(p));
                    uv.Add(new Vector2((x+width*u)/Size,(y+height*v)/Size));
                    if(i==0||j==0) continue;
                    int a=last-nx-2;
                    indices.Add(a); indices.Add(a+1); indices.Add(last);
                    indices.Add(a); indices.Add(last); indices.Add(last-1);
                }
            }
        }

        readonly struct Section {
            public readonly float y;
            public readonly Vector4 shape;
            public Section(float y,float left,float right,float depth,float z=0) {
                this.y=y;
                shape=new Vector4((left+right)*.5f,(right-left)*.5f,depth,z);
            }
        }

        void Wrap(int width,int height,Func<Vector3,float,float,Color> pigment,params Section[] rings) {
            Vector3 Surface(float u,float v) {
                float y=Lerp(rings[0].y,rings[^1].y,v);
                int i=0;
                while(i<rings.Length-2 && y>rings[i+1].y) i++;
                float t=InverseLerp(rings[i].y,rings[i+1].y,y);
                Vector4 a=rings[i].shape,b=rings[i+1].shape;
                Vector4 q=Vector4.Lerp(a,b,t);
                float k=t*(1-t);
                for(int j=0;j<4;j++) {
                    float d=b[j]-a[j];
                    float da=a[j]-rings[Max(0,i-1)].shape[j];
                    float db=rings[Min(rings.Length-1,i+2)].shape[j]-b[j];
                    float m=da*d<=0?0:Sign(d)*Min(Abs(da),Abs(d));
                    float n=db*d<=0?0:Sign(d)*Min(Abs(db),Abs(d));
                    q[j]+=k*((1-t)*(m-d)-t*(n-d));
                }
                return new Vector3(q.x+q.y*Sin(2*PI*u),y,q.w+q.z*Cos(2*PI*u));
            }
            Patch(width,height,Clamp(width/8,16,96),Max(10,rings.Length*4),Surface,pigment);
        }

        public Texture2D Build(SkinnedMeshRenderer renderer,Mesh mesh) {
            Joint("Hips",null,157,335);
            Joint("Chest","Hips",157,278);
            Joint("Head","Chest",157,166);
            Joint("Fringe","Head",157,89,29);
            Joint("Lengths","Head",157,122,-29);
            Joint("Ends","Lengths",157,177,-53);
            Joint("Ribbon","Chest",157,186,42);
            Joint("SkirtFront","Hips",157,338);
            Joint("SkirtBack","Hips",157,338);
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                Joint(key+"Thigh","Hips",157+s*27,338);
                Joint(key+"Leg",key+"Thigh",157+s*36,522);
                Joint(key+"Foot",key+"Leg",s>0?227:115,(s>0?752:741)-.08f*Scale/Pixel);
                Joint(key+"Arm","Chest",157+s*47,195);
                Joint(key+"Forearm",key+"Arm",157+s*82,296,-3);
                Joint(key+"Wrist",key+"Forearm",s>0?270:36,365,8);
                Joint(key+"Fingers",key+"Wrist",s>0?284:20,386,9);
                Joint(key+"Tips",key+"Fingers",s>0?291:14,398,9);
            }
            Bodice();
            Skirt();
            Hair();
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                Legs(s,key);
                Sleeves(s,key);
            }
            var tex=new Texture2D(Size,Size,TextureFormat.RGBA32,true,true) {name="Turnaround colour",mipMapBias=-.85f,anisoLevel=4};
            tex.SetPixels32(paint);
            tex.Apply();
            mesh.indexFormat=UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.SetVertices(points);
            mesh.SetUVs(0,uv);
            mesh.SetTriangles(indices,0);
            mesh.boneWeights=weights.ToArray();
            mesh.bindposes=bones.ConvertAll(t=>t.worldToLocalMatrix*root.localToWorldMatrix).ToArray();
            mesh.RecalculateNormals();
            renderer.sharedMesh=mesh;
            renderer.bones=bones.ToArray();
            renderer.rootBone=bones[0];
            renderer.enabled=false;
            return tex;
        }

        void Hair() {
            const int gold=0xe3c576;
            // Back fall. The top of the rear photo continues onto the crown.
            bind=p=>p.y<164?Blend("Head","Lengths",InverseLerp(119,164,p.y))
                            :Blend("Lengths","Ends",InverseLerp(164,223,p.y));
            Wrap(568,284,(p,u,v)=>{
                float x=258-(p.x-157)*.93f;
                var rear=Sample(back,x,Min(215,p.y-8),gold);
                if(rear.b>rear.r*.81f || rear.r<.49f) rear=RGB(0xcda85c);
                if(p.x>123 && p.x<190 && p.y<=183) {
                    float shade=.5f+.42f*Sin(p.x*.24f+p.y*.061f);
                    var hidden=Color.Lerp(RGB(0xaf813a),RGB(0xdabe6b),shade);
                    return Color.Lerp(hidden,rear,Max(Rear(u),SmoothStep(0,1,InverseLerp(166,184,p.y))));
                }
                var c=Front(p,gold);
                float fade=SmoothStep(0,1,InverseLerp(163,195,p.y));
                if(c.b>c.r*.83f||c.r<.47f) c=RGB(0xbd974e);
                return Color.Lerp(c,rear,Max(Rear(u),fade));
            },new(83,135,180,8,-22),new(103,109,203,22,-27),
              new(131,106,207,24,-31),new(150,101,212,25,-36),
              new(179,91,224,24,-43),new(200,94,222,22,-48),
              new(220,112,202,15,-51),new(232,146,172,6,-52),new(233,159,159,0,-53));

            // Individually curved tips sit behind the shoulders.
            for(int i=-3;i<=3;i++) {
                float x=157+i*16,h=241-Abs(i)*6+9*Sin(4*i);
                Wrap(116,202,(p,u,v)=>{
                    var c=Sample(back,258-(p.x-157)*.94f,p.y-8,gold);
                    return c.r<.47f||c.b>c.r*.81f?RGB(0xd8b564):c;
                },new(127,x,x,.1f,-46),new(157,x-11,x+11,10,-54),
                  new(189,x-13,x+11,13,-64),new(h-19,x-12,x+6,8,-66),
                  new(h,x+2,x+2,0,-56));
            }

            Attach("Head");
            Wrap(572,263,(p,u,v)=>{
                float dx=p.x-157;
                var c=Front(p,gold);
                if(p.y>93 && p.y<157 && Abs(dx)<29.3f) {
                    // Preserve the marginal hair shadow. The open face has no
                    // eyes, nose, mouth, decals or feature geometry.
                    float edge=SmoothStep(0,1,InverseLerp(22,29,Abs(dx)));
                    float face=SmoothStep(0,1,InverseLerp(94,104,p.y))*SmoothStep(0,1,InverseLerp(156,143,p.y));
                    c=Color.Lerp(c,Color.Lerp(RGB(0xeaddda),RGB(0xe4d4ce),edge),face);
                }
                var r=Sample(back,258-dx,p.y-9,gold);
                if(p.y<91 && (c.b>c.r*.85f || c.r<.49f)) c=RGB(0xe4cc80);
                if(r.b>r.r*.81f || r.r<.49f) r=RGB(gold);
                float w=SmoothStep(0,1,InverseLerp(.77f,.22f,Abs(Cos(2*PI*u))));
                var profile=Sample(side,139+p.z,p.y-9,gold);
                if(profile.r<.53f||profile.b>profile.r*.78f) profile=RGB(0xe5d086);
                if(p.y>140 && p.z>19 && Abs(dx)<36) {
                    w*=SmoothStep(0,1,InverseLerp(18,34,Abs(dx)));
                    r=RGB(0xecdcd8);
                }
                return Color.Lerp(Color.Lerp(c,r,Rear(u)),profile,w);
            },new(51,156,157,.5f),new(53,141,172,15),new(57,132,182,26),
              new(67,120,193,38),new(79,113,199,46),new(97,109,204,50),
              new(112,109,204,49),new(132,113,200,45,1),new(144,122,192,39,5),
              new(155,138,176,23,20),new(163,151,163,7,33),new(164,157,157,.1f,36));
            // Swept side locks. Keep the roots fixed at the crown.
            bind=p=>Blend("Head","Fringe",InverseLerp(96,145,p.y));
            foreach(int s in new[]{-1,1}) {
                float x=157+39*s;
                Wrap(116,166,(p,u,v)=>{
                    var c=Front(p,gold);
                    float shade=.5f+.36f*Cos(PI*4*u+.35f);
                    var goldPaint=Color.Lerp(RGB(0xb68a41),RGB(0xf0db91),shade);
                    float amount=SmoothStep(0,1,InverseLerp(.14f,.75f,Cos(PI*2*u)));
                    return Color.Lerp(goldPaint,c, c.r<.45f||c.b>c.r*.82f?0:amount);
                },new(79,x,x,0,20),new(103,x-9,x+9,10,28),
                  new(116,x-8,x+9,10,27),new(139,x-7-3*s,x+7-3*s,8,29),
                  new(151,x-7-5*s,x+5-5*s,6,31),new(161,x-4*s,x-4*s,.1f,34));
                float tip=157+s*57;
                Wrap(60,62,(p,u,v)=>Color.Lerp(RGB(0xd0ab56),Front(p,gold),.55f),new(100,x,x,0,13),
                     new(113,x-8,x+9,6,18),new(116,Min(x,tip),Max(x,tip),3,17),
                     new(121,x+6*s,x+6*s,.1f,17));
            }
        }

        void Bodice() {
            Attach("Chest");
            Wrap(176,84,(p,u,v)=>p.y<164?RGB(0xe9c8bf):Front(p,0xf0e7df),
                 new(141,139,175,17),new(165,144,170,17),new(172,139,176,21),
                 new(182,133,181,25));
            bind=p=>Blend("Chest","Hips",InverseLerp(247,301,p.y));
            Wrap(573,285,(p,u,v)=>{
                var r=Sample(back,267-(p.x-157),p.y-6,0x353244);
                if(r.r>.55f&&r.b<.7f*r.r) r=RGB(0x393648);
                if(p.y<180) r=RGB(0xe6e3e2);
                var f=Front(p,0x373447);
                if(p.y>216 && f.r>.56f && Abs(p.x-157)>32) f=RGB(0x353241);
                float q=SmoothStep(0,1,InverseLerp(.56f,.16f,Abs(Cos(2*PI*u))));
                return Color.Lerp(Color.Lerp(f,r,Rear(u)),RGB(p.y<209?0xe0dfdd:0x3c3946),q);
            },new(174,142,173,22),new(178,131,184,27),new(184,115,199,33),
              new(194,108,206,37),new(212,113,203,43,5),new(228,113,201,46,8),
              new(243,119,197,39,5),new(264,122,196,33,3),new(283,120,198,33,2),
              new(297,117,201,35,1),new(299,118,200,35,1),new(301,139,176,20,0));
            bind=p=>Blend("Chest","Ribbon",InverseLerp(177,205,p.y));
            Wrap(258,107,(p,u,v)=>Front(p,0x7ab4b1),
                 new(176,135,178,2,31),new(181,131,181,7,34),
                 new(194,134,179,9,40),new(201,138,175,6,43));
            foreach(int s in new[]{-1,1}) {
                float x=157+12*s;
                Wrap(67,67,(p,u,v)=>Front(p,0x7ab4b1),new(192,x-4,x+4,4,44),
                     new(207,x-5,x+6,3,50),new(219,x-6+s*3,x+6+s*3,2,55));
            }
        }

        void Skirt() {
            bind=p=>{
                float k=SmoothStep(0,1,InverseLerp(300,413,p.y));
                float f=SmoothStep(0,1,InverseLerp(-60,60,p.z));
                return new BoneWeight {
                    boneIndex0=joints["Hips"],weight0=1-k,
                    boneIndex1=joints["SkirtFront"],weight1=k*f,
                    boneIndex2=joints["SkirtBack"],weight2=k*(1-f)
                };
            };
            // The side photograph sets the depth of the flare. Rounded
            // side seams keep the dark border continuous around the dress.
            Vector3 Drape(float u,float v,bool lining) {
                float a=u*PI*2,x=Sin(a),z=Cos(a);
                float r=1-Pow(1-v,1.29f);
                float hem=454-15*SmoothStep(0,1,Abs(x)*1.56f)+2*x;
                float fold=lining ? 2.5f*Cos(22*a)-3 : 0;
                float y=Lerp(lining?404:290,lining?hem+16+4*Cos(10*a):hem,v);
                float flare=lining?Lerp(.756f,1.014f,v):r;
                float width=39+62*flare+fold;
                float depth=33+50*flare+fold;
                return new Vector3(159+x*width,y,depth*z);
            }
            foreach(bool liner in new[]{false,true}) {
                Patch(1056,liner?132:333,112,liner?14:36,(u,v)=>Drape(u,v,liner),(p,u,v)=>{
                    int fill=liner?0xd2cbd3:0x719e9e;
                    float dx=p.x-158;
                    var f=Front(p,fill);
                    if(!liner && p.y>392 && f.g>f.r+.26f && f.b>f.r+.30f) f=RGB(0x346880);
                    var b=Sample(back,263-dx*.92f,p.y-3,fill);
                    if(!liner && Abs(dx)>42 && p.y<390) {
                        float fade=SmoothStep(0,1,InverseLerp(42,52,Abs(dx)));
                        float t=InverseLerp(310,390,p.y);
                        var cloth=Color.Lerp(RGB(0x86bab5),RGB(0x64a0a8),t);
                        if(f.r<.28f) f=Color.Lerp(f,cloth,fade);
                        if(b.r<.28f) b=Color.Lerp(b,cloth,fade);
                    }
                    if(liner) {
                        if(f.r>f.b+.058f || f.r<.49f) f=RGB(fill);
                        if(b.r>b.b+.058f || b.r<.49f) b=RGB(fill);
                    }
                    float edge=SmoothStep(0,1,InverseLerp(.36f,.055f,Abs(Cos(u*PI*2))));
                    float r=InverseLerp(295,439,p.y);
                    var other=Color.Lerp(RGB(0x749da0),RGB(0x47829a),r);
                    if(liner) other=RGB(0xc4c2cb);
                    else if(p.y>418 && p.y<429) other=RGB(0x2f6075);
                    if(!liner && p.y>407 && Abs(dx)>59) {
                        float band=422+6*InverseLerp(61,97,Abs(dx));
                        other=Color.Lerp(RGB(0x5c96a1),RGB(0x305f76),SmoothStep(0,1,InverseLerp(5,3,Abs(p.y-band))));
                        edge=Max(edge,SmoothStep(0,1,InverseLerp(60,78,Abs(dx))));
                    }
                    return Color.Lerp(Color.Lerp(f,b,Rear(u)),other,edge);
                });
            }
            // Folded side tabs continue beyond the skirt silhouette.
            foreach(int sign in new[]{-1,1}) {
                for(int k=0;k<2;k++) {
                    float x=159+sign*(53+24*k),y=321+46*k;
                    Wrap(94,55,(p,u,v)=>{
                        var c=Sample(side,141+Sin(PI*2*u)*16,312+53*k+20*v,0x294d63);
                        return c.r>.31f?RGB(0x29465b):c;
                    },new(y-10,x-4-3*sign,x+4-3*sign,10,13),new(y-5,x-6-2*sign,x+6-2*sign,16,13),
                      new(y,x-7,x+7,15,13),new(y+9,x-6+sign*3,x+6+sign*3,15,13),
                      new(y+11,x+sign*3,x+sign*3,.1f,13));
                }
            }
        }

        void Legs(int s,string key) {
            bool right=s>0;
            float x=right?227:115;
            float sole=right?752:741;
            bind=p=>Blend(key+"Thigh",key+"Leg",InverseLerp(494,548,p.y));
            Color Skin(Vector3 p,float u,float v) {
                float sy=Max(472,p.y);
                var c=Sample(front,p.x,sy,0xeadedb);
                if(sy<480 && p.x>136 && p.x<148) c=RGB(0xdbc1bc);
                float w=SmoothStep(0,1,InverseLerp(.63f,.31f,Abs(Cos(2*PI*u))));
                var edge=Color.Lerp(RGB(0xdabcb7),RGB(0xe6d7d2),.51f+.46f*Sin(2*PI*u));
                if(c.r<.77f || c.g>c.r+.05f) c=edge;
                return Color.Lerp(RGB(0xd9b5af),Color.Lerp(c,edge,w),SmoothStep(0,1,InverseLerp(439,475,p.y)));
            }
            if(right) {
                Wrap(227,470,Skin,new(346,165,206,20),new(436,175,223,26),
                     new(467,179,227,24),new(505,185,228,22,2),new(530,190,230,21,3),
                     new(561,198,238,22,0),new(583,202,241,21,-2),
                     new(635,214,239,14),new(664,217,237,12));
            } else {
                Wrap(227,470,Skin,new(346,109,150,20),new(436,99,143,25),
                     new(468,99,144,23),new(503,101,142,21,2),new(526,101,140,20,3),
                     new(552,97,135,22),new(576,97,135,21,-2),
                     new(620,102,129,15),new(652,104,126,12));
            }
            bind=p=>Blend(key+"Leg",key+"Foot",InverseLerp(sole-73,sole-43,p.y));
            float h=sole-100;
            Wrap(341,206,(p,u,v)=>{
                var c=Front(p,0x373341);
                if(c.r>.49f || c.b>c.r+.15f) c=RGB(0x393644);
                var r=Sample(back,(right?297:184)+(x-p.x)*.95f,p.y-(right?3:10),0x373545);
                float z=p.z;
                var soleColor=Sample(side,113+z,p.y+757-sole,0x373241);
                float edge=SmoothStep(0,1,InverseLerp(.62f,.08f,Abs(Cos(2*PI*u))));
                return Color.Lerp(Color.Lerp(c,r.r>.52f?RGB(0x393744):r,Rear(u)),
                                  soleColor.r>.55f||soleColor.b>soleColor.r+.15f?RGB(0x383441):soleColor,edge);
            },new(h-3,x-8,x+8,11),new(h,x-16,x+16,17),
              new(h+7,x-17,x+16,18),new(h+28,x-16,x+15,17),
              new(h+45,x-14,x+14,16),new(h+60,x-15,x+15,21,4),
              new(h+72,x-16,x+(right?19:16),33,15),new(h+83,x-18,x+(right?23:16),41,22),
              new(h+94,x-18,x+(right?24:16),42,22),new(h+99,x-13,x+(right?17:12),36,22),
              new(sole,x,x,0,22));
        }

        void Sleeves(int s,string key) {
            bool right=s>0;
            // The two elbows in the front reference sit at different heights.
            Section Pair(float y,float a,float b,float depth,float z=0) {
                return right ? new Section(y,a,b,depth,z) :
                    new Section(y,313-b,313-a,depth,z);
            }
            Attach(key+"Arm");
            Wrap(265,174,(p,u,v)=>{
                var c=Front(p,0xd5d2d8);
                if(c.r<.40f && p.y<227 || c.g>c.r+.12f) c=RGB(0xc5c3ca);
                float edge=SmoothStep(0,1,InverseLerp(.7f,.18f,Abs(Cos(2*PI*u))));
                var other=Sample(side,122+p.z,p.y-7,0xd3d0d4);
                if(other.r<.47f||other.r>other.g+.066f) other=RGB(0xcccbd0);
                return Color.Lerp(c,other,edge);
            },Pair(184,189,196,9),Pair(191,186,208,21),Pair(207,188,220,27),
              Pair(229,196,232,27),Pair(235,196,234,25),Pair(245,198,231,18),
              Pair(251,198,231,18),Pair(259,198,235,20),Pair(265,199,236,19),Pair(266,202,219,14));
            bind=p=>Blend(key+"Arm",key+"Forearm",InverseLerp(275,314,p.y));
            Color Skin(Vector3 p,float u,float v) {
                var c=Front(p,0xefd6d0);
                float w=SmoothStep(0,1,InverseLerp(.78f,.40f,Abs(Cos(2*PI*u))));
                if(c.r<.73f || c.g>c.r+.04f) c=RGB(0xe9d7d2);
                return Color.Lerp(c,RGB(0xe5cfca),w);
            }
            if(right)
                Wrap(160,222,Skin,new(251,207,227,12),new(265,209,235,13),new(291,219,247,12,-3),
                    new(305,225,254,13,-2),new(330,241,263,11,3),new(359,258,275,8,8),new(365,260,280,7,8));
            else
                Wrap(160,222,Skin,new(251,84,107,12),new(265,77,105,13),new(291,65,94,13,-3),
                    new(305,58,85,13,-2),new(330,46,69,11,3),new(359,31,48,8,8),new(365,27,47,7,8));
            bind=p=>Blend(key+"Forearm",key+"Wrist",InverseLerp(353,370,p.y));
            Section Hand(float y,float a,float b,float d,float z=9)=>right ?
                new Section(y,a,b,d,z) : new Section(y,308-b,308-a,d,z);
            Wrap(126,84,Skin,Hand(358,259,274,7,8),Hand(365,260,281,8,8),
                 Hand(380,266,295,7),Hand(386,272,298,6));
            bind=p=>p.y<393?Blend(key+"Wrist",key+"Fingers",InverseLerp(379,391,p.y))
                             :Blend(key+"Fingers",key+"Tips",InverseLerp(394,404,p.y));
            Wrap(42,50,Skin,Hand(374,264,273,4,10),Hand(390,273,281,3,11),Hand(400,279,282,1,12));
            for(int j=0;j<4;j++) {
                float x=281+j*4.6f;
                float tip=290+3.6f*j;
                // Stagger the fingertips in depth as the palm rolls inward.
                float z=12-2.3f*j;
                float end=412-Abs(j-1)*3;
                Wrap(40,58,Skin,Hand(381,x-3,x+3,3,Lerp(9,z,.58f)),
                     Hand(394,tip-3,tip+1,2.4f,z),Hand(end-3,tip-2,tip+1,1.9f,z+2),
                     Hand(end,tip-1,tip-1,0,z+3));
            }
        }
    }
}
