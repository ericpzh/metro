using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // A skinned reconstruction from the three local review stills. Author
    // cross sections in front-view pixel coordinates. Depth is in the same
    // units, with +Z toward the viewer. The atlas is built once in bind space.
    internal sealed partial class TurnaroundPassenger {
        public const string Folder="../.preview/unity/anime-passengers/source/";
        public const float Pixel=.00236f;
        public static bool Available => File.Exists(Folder+"front.png") &&
            File.Exists(Folder+"back.png") && File.Exists(Folder+"side.png");
        public const float Scale=Pixel*699/1.70f;
        int Size=4096;
        float atlasScale=1f,meshScale=1f;
        int atlasPad=5,headNx=112,headNy=96,lastGridCols,lastGridRows;
        bool skipHairStrands,forceHatCompress,standaloneHairRamp,neutralBagColors;
        int ScaledTex(int px)=>atlasScale>=.999f?px:Max(4,RoundToInt(px*atlasScale));
        int ScaledSub(int n,int min=4)=>meshScale>=.999f?n:Max(min,RoundToInt(n*meshScale));
        internal void ConfigureRuntime(int atlasSize,float texScale,float subdivScale,int pad=2,
            bool omitHair=false,bool compressHair=false,bool fullRampUv=false,bool neutralBags=false) {
            Size=atlasSize;
            atlasScale=texScale;
            meshScale=subdivScale;
            atlasPad=pad;
            skipHairStrands=omitHair;
            forceHatCompress=compressHair;
            standaloneHairRamp=fullRampUv;
            neutralBagColors=neutralBags;
            paint=null;
            skyline=new int[Size];
        }
        public const int Panels=12;
        public const int Locks=7;
        public enum Top { Waistcoat, Pullover, Base }
        public enum Bottom { Jade, Trousers, Base }
        // Each part owns a range of triangles on one bind mesh. Swapping a
        // garment changes the visible index buffer, never the joint hierarchy.
        enum Part { Body, Torso, Shorts, Legs, Waistcoat, Pullover, Jade, Trousers }
        readonly Dictionary<Part,List<int>> layers=new();
        Part part;
        List<int> indices => layers[part];
        Mesh body;
        Vector3[] neutral;
        readonly List<int> visible=new();
        readonly List<Vector3> points=new();
        readonly List<Vector2> uv=new();
        readonly List<BoneWeight> weights=new();
        readonly Dictionary<string,int> joints=new();
        readonly List<Transform> bones=new();
        readonly Transform root;
        readonly Texture2D front,back,side;
        Color32[] paint;
        int[] skyline=new int[4096];
        Func<Vector3,BoneWeight> bind;
        static Vector3 World(Vector3 p)=>new Vector3(157-p.x,747-p.y,p.z)*Pixel;
        static Color RGB(int c)=>new Color32((byte)(c>>16),(byte)(c>>8),(byte)c,255);

        public TurnaroundPassenger(Transform root,Func<Texture2D,Texture2D> own) {
            this.root=root;
            foreach(Part piece in Enum.GetValues(typeof(Part))) layers.Add(piece,new List<int>());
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
            t.position=root.TransformPoint(ShapePoint(new Vector3(x,y,z)));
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

        // Sample palette anchors without projecting the source into the UVs.
        static Color Sample(Texture2D image,float x,float y,int fallback) {
            Color c=image.GetPixelBilinear(x/image.width,1-y/image.height);
            bool sky=c.b>c.r+.328f && c.g>c.r+.21f;
            return sky?RGB(fallback):c;
        }

        void Patch(int width,int height,int nx,int ny,Func<float,float,Vector3> surface,
                   Func<Vector3,float,float,Color> pigment) {
            PatchRaw(width,height,ScaledSub(nx,Min(nx,2)),ScaledSub(ny,Min(ny,2)),surface,pigment);
        }

        void PatchRaw(int width,int height,int nx,int ny,Func<float,float,Vector3> surface,
                      Func<Vector3,float,float,Color> pigment) {
            var origin=PaintPatch(width,height,(u,v)=>pigment(surface(u,v),u,v));
            SurfaceGrid(origin,width,height,nx,ny,surface);
        }

        Vector2Int PaintPatch(int width,int height,Func<float,float,Color> pigment) {
            if(replayOrigins!=null) return replayOrigins[replayCursor++];
            paint??=new Color32[Size*Size];
            if(skyline==null || skyline.Length!=Size) skyline=new int[Size];
            width=ScaledTex(width);
            height=ScaledTex(height);
            int pad=atlasPad;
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
            void PaintRow(int j) {
                float v=Clamp01((j+.5f)/height);
                for(int i=-pad;i<width+pad;i++) {
                    float u=Clamp01((i+.5f)/width);
                    paint[(y+j)*Size+x+i]=pigment(u,v);
                }
            }
            // Catalogue pigments are procedural. Each row writes disjoint
            // pixels. Keep the fitted study's Texture2D reads on Unity's thread.
            if(outfit!=null && width*height>=100000)
                System.Threading.Tasks.Parallel.For(-pad,height+pad,PaintRow);
            else for(int j=-pad;j<height+pad;j++) PaintRow(j);
            var origin=new Vector2Int(x,y);
            recordedOrigins?.Add(origin);
            return origin;
        }

        void SurfaceGrid(Vector2Int origin,int width,int height,int nx,int ny,Func<float,float,Vector3> surface,
                         Func<int,int,bool> cut=null) {
            int sw=ScaledTex(width),sh=ScaledTex(height);
            lastGridCols=nx;
            lastGridRows=ny;
            int x=origin.x,y=origin.y;
            for(int j=0;j<=ny;j++) {
                float v=(float)j/ny;
                for(int i=0;i<=nx;i++) {
                    float u=(float)i/nx;
                    Vector3 p=surface(u,v);
                    int last=points.Count;
                    points.Add(ShapePoint(p));
                    weights.Add(bind(p));
                    uv.Add(new Vector2((x+sw*u)/Size,(y+sh*v)/Size));
                    if(i==0||j==0||cut!=null && cut(i-1,j-1)) continue;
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

        void Wrap(int width,int height,Func<Vector3,float,float,Color> pigment,params Section[] rings) =>
            Loft(width,height,false,pigment,rings);

        // Pixel sampling reuses a section along each scanline. Workers must
        // never share the current row, even on adjacent strips of one sleeve.
        [ThreadStatic] static (Section[] rings,float y,Vector4 shape) lastSection;
        Func<float,float,Vector3> SectionSurface(bool head,params Section[] rings) {
            Vector3 Surface(float u,float v) {
                float y=Lerp(rings[0].y,rings[^1].y,v);
                if(lastSection.rings!=rings || lastSection.y!=y)
                    lastSection=(rings,y,Interpolate(y));
                var row=lastSection.shape;
                float a=2*PI*u;
                if(head) a-=.75f*Sin(a); // concentrate vertices along the bridge
                float x=row.x+row.y*Sin(a),z=row.w+row.z*Cos(a);
                // The cheeks and chin are sections of one rounded volume.
                // Move the centre forward as the jaw narrows under the face.
                if(head && y>=112) {
                    float t=InverseLerp(112,164,y),q=t*t;
                    float radius=Sqrt(1-q);
                    float cheek=47.5f*radius*(1-(child?.055f:.14f)*q);
                    x=157+cheek*Sin(a);
                    z=29*q+49*radius*(1-.33f*q)*Cos(a);
                }
                if(head && z>32 && y>102 && y<157) {
                    // Rounded bridge, a small projecting tip and a soft plane
                    // beneath it. Continuous with the cheek, with no decals.
                    float dx=x-157;
                    float ridge=SmoothStep(0,1,InverseLerp(107,134,y))*SmoothStep(0,1,InverseLerp(141,134,y));
                    float tip=Exp(-Pow((y-133.5f)/(y<133.5f?5.2f:3.1f),2));
                    z+=2.1f*ridge*Exp(-dx*dx/43)+2.7f*tip*Exp(-dx*dx/18);
                    z+=.92f*Exp(-Pow((y-141)/9,2)-dx*dx/190);
                }
                return new Vector3(x,y,z);
            }
            Vector4 Interpolate(float y) {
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
                return q;
            }
            return Surface;
        }

        void Loft(int width,int height,bool head,Func<Vector3,float,float,Color> pigment,params Section[] rings) {
            var surface=SectionSurface(head,rings);
            if(head) {
                headStart=points.Count;
                headNx=ScaledSub(112,24);
                headNy=ScaledSub(96,20);
                PatchRaw(width,height,headNx,headNy,surface,(p,u,v)=>pigment(p,u-.75f*Sin(2*PI*u)/(2*PI),v));
            } else {
                bool knee=rings[0].y<490 && rings[^1].y>550;
                int nx=ScaledSub(Clamp(width/8,16,96),6);
                int ny=ScaledSub(Max(knee?88:10,rings.Length*4),meshScale<.999f?Max(3,(rings.Length+1)/2):Max(6,rings.Length));
                PatchRaw(width,height,nx,ny,surface,pigment);
            }
        }

        int headStart;
        public Texture2D Build(SkinnedMeshRenderer renderer,Mesh mesh) {
            Joint("Hips",null,157,335);
            Joint("Chest","Hips",157,278);
            region=Region.Head;
            Joint("Head","Chest",157,166);
            Joint("Fringe","Head",157,89,29);
            Joint("Lengths","Head",157,122,-29);
            Joint("Ends","Lengths",157,177,-53);
            region=Region.Body;
            Joint("Ribbon","Chest",157,186,42);
            for(int i=0;i<Panels;i++) {
                float a=2*PI*i/Panels;
                Joint("Pleat"+i,"Hips",159+48*Sin(a),316,41*Cos(a));
                Joint("Hem"+i,"Pleat"+i,159+80*Sin(a),386,65*Cos(a));
            }
            region=Region.Head;
            for(int i=0;i<Locks;i++) {
                float x=157+(i-3)*16;
                Joint("Lock"+i,"Lengths",x,143,-49);
                Joint("Tip"+i,"Lock"+i,x,189,-61);
            }
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                region=Region.Body;
                Joint(key+"Thigh","Hips",157+s*27,338);
                float knee=baseModel?157+s*39:s>0?210:121;
                Joint(key+"Leg",key+"Thigh",knee,522);
                Joint(key+"Kneecap",key+"Leg",knee,522);
                Joint(key+"UpperFold",key+"Thigh",knee,522);
                Joint(key+"LowerFold",key+"Leg",knee,522);
                Joint(key+"Lap",key+"Thigh",157+s*27,338);
                Joint(key+"Foot",key+"Leg",baseModel?157+s*49:s>0?227:115,(baseModel?747:s>0?752:741)-.08f*Scale/Pixel);
                region=Region.Arm;
                Joint(key+"Arm","Chest",157+s*47,195);
                Joint(key+"Forearm",key+"Arm",157+s*82,296,-3);
                Joint(key+"Wrist",key+"Forearm",s>0?270:36,365,8);
                HandJoints(s,key);
            }
            region=Region.Body;
            if(!baseModel) BaseBody();
            else if(look==Look.Fitting) TrainingLayer();
            else Streetwear();
            part=Part.Body;
            region=Region.Head;
            Hair();
            region=Region.Body;
            if(!baseModel) {
                part=Part.Waistcoat;
                Bodice();
                part=Part.Pullover;
                Pullover();
                part=Part.Jade;
                Skirt();
                part=Part.Trousers;
                Trousers();
            }
            var tex=new Texture2D(Size,Size,TextureFormat.RGBA32,true,true) {
                name="Tailoring and turnaround",mipMapBias=-.52f,anisoLevel=12,filterMode=FilterMode.Trilinear
            };
            tex.SetPixels32(paint);
            tex.Apply();
            paint=null;
            body=mesh;
            neutral=bones.ConvertAll(t=>t.localPosition).ToArray();
            mesh.indexFormat=UnityEngine.Rendering.IndexFormat.UInt32;
            PublishMesh(mesh);
            renderer.sharedMesh=mesh;
            renderer.bones=bones.ToArray();
            renderer.rootBone=bones[0];
            renderer.enabled=false;
            renderer.quality=SkinQuality.Bone4;
            return tex;
        }

        void PublishMesh(Mesh mesh) {
            mesh.SetVertices(points);
            mesh.SetUVs(0,uv);
            var style=new Vector2[points.Count];
            foreach(var row in strandSeams)
                for(int i=row.a;i<=row.b;i++) style[i].y=row.taper;
            mesh.SetUVs(1,style);
            mesh.boneWeights=AnimePassengerMesh.OrderedWeights(weights);
            Fit(baseModel?Top.Base:Top.Waistcoat,baseModel?Bottom.Base:Bottom.Jade,1);
        }

        // Apply the same shape map to body landmarks, seams and attachments.
        // The head and hands retain their proportions as the torso broadens.
        public void Fit(Top top,Bottom bottom,float build) {
            build=Clamp(build,.88f,1.22f);
            Vector3 Shape(Vector3 p) {
                float amount=(build-1)*SmoothStep(0,1,InverseLerp(1.39f,1.29f,p.y));
                p.x+=amount*Clamp(p.x,-.20f,.20f);
                p.z*=1+.55f*amount;
                return p;
            }
            var matrices=new Matrix4x4[bones.Count];
            Vector3[] origins=new Vector3[bones.Count];
            for(int i=0;i<bones.Count;i++) {
                var parent=bones[i].parent;
                origins[i]=neutral[i]+(parent==root?Vector3.zero:origins[joints[parent.name]]);
                bones[i].localRotation=Quaternion.identity;
                bones[i].position=root.TransformPoint(Shape(origins[i]));
                matrices[i]=bones[i].worldToLocalMatrix*root.localToWorldMatrix;
            }
            body.bindposes=matrices;
            body.SetVertices(points.ConvertAll(Shape));
            visible.Clear();
            void Show(Part piece) => visible.AddRange(layers[piece]);
            Show(Part.Body);
            Show(top switch { Top.Waistcoat=>Part.Waistcoat, Top.Pullover=>Part.Pullover, _=>Part.Torso });
            if(bottom==Bottom.Trousers) Show(Part.Trousers);
            else {
                Show(Part.Legs);
                Show(Part.Shorts);
                if(bottom==Bottom.Jade) Show(Part.Jade);
            }
            body.SetTriangles(visible,0);
            body.RecalculateNormals();
            // The atlas wraps at the centre of the face. Match the normals
            // at both copies of the same vertex across the UV seam.
            var normals=body.normals;
            if(headStart>=0 && headStart+(headNx+1)*headNy+headNx<normals.Length) {
                for(int j=0;j<=headNy;j++) {
                    int start=headStart+(headNx+1)*j;
                    normals[start]=normals[start+headNx]=(normals[start]+normals[start+headNx]).normalized;
                }
            }
            foreach(var (a,b,_) in strandSeams)
                normals[a]=normals[b]=(normals[a]+normals[b]).normalized;
            foreach(var (a,b,c) in sleeveSeams) {
                var normal=normals[a]+normals[b];
                if(c>=0) normal+=normals[c];
                normals[a]=normals[b]=normal.normalized;
                if(c>=0) normals[c]=normals[a];
            }
            body.normals=normals;
        }

        void Head() {
            Attach("Head");
            Loft(2144,736,true,(p,u,v)=>{
                float x=p.x-157,y=p.y;
                float edge=Abs(x);
                float line=(profile==Body.Girl || profile==Body.Boy?80:85)+.015f*Pow(Max(0,edge-9),2)+1.8f*Sin(.16f*x);
                float temple=Lerp(23,-12,SmoothStep(0,1,InverseLerp(97,143,y)))+1.55f*Sin(.25f*y);
                float mask=SmoothStep(0,1,InverseLerp(temple-1,temple+2,p.z))*
                    SmoothStep(0,1,InverseLerp(line-.4f,line+.4f,y));
                var skin=Color.Lerp(RGB(0xefe0dc),RGB(0xdfbfb5),.39f*SmoothStep(0,1,InverseLerp(15,29,edge)));
                float under=Exp(-Pow((y-137)/2.5f,2)-x*x/26);
                skin=Color.Lerp(skin,RGB(0xc88e80),.23f*under+.48f*Exp(-Abs(y-line)*.35f));
                if(mask>=1) return skin;
                var hair=InkHair(y,.18f);
                return Color.Lerp(hair,skin,mask);
            },new(51,156,157,.5f),new(53,141,172,15),new(57,132,182,26),
              new(67,120,193,38),new(79,113,199,46),new(97,109,204,50),
              new(112,109.5f,204.5f,49),new(164,157,157,0,29));

        }

        void BaseBody() {
            part=Part.Body;
            Attach("Chest");
            Wrap(192,96,(p,u,v)=>Color.Lerp(RGB(0xd59c94),RGB(0xf3d7cb),v),
                new(141,139,175,17),new(165,144,170,16),new(177,141,173,18),new(186,133,181,23));
            part=Part.Torso;
            Waist();
            Wrap(640,320,(p,u,v)=>Knit(u,v,0x384059,0x575f7c),
                 new(170,141,173,17),new(180,125,189,26),new(191,106,208,32),
                 new(210,114,200,39,4),new(228,115,199,41,7),new(248,123,191,32,4),
                 new(277,124,190,29),new(304,118,196,33),new(321,112,202,36));
            part=Part.Shorts;
            Attach("Hips");
            Wrap(512,164,(p,u,v)=>Knit(u,v,0x26263d,0x45475f),
                 new(288,121,193,32),new(306,115,199,36),new(338,105,209,40),
                 new(356,107,207,36),new(369,116,198,29),new(378,151,163,6));
            foreach(int s in new[]{-1,1}) {
                string key=s==1?"Left":"Right";
                part=Part.Body;
                Arm(s,key);
                Legs(s,key);
            }
        }

        void Waist() => bind=p=>Blend("Chest","Hips",InverseLerp(247,301,p.y));

        static Color Skin(Vector3 p,float u,float v) {
            float light=.55f+.37f*Cos(2*PI*u-.34f)+.08f*Sin(4*PI*u);
            var skin=Color.Lerp(RGB(0xdea9a5),RGB(0xffe7df),light);
            return Color.Lerp(skin,RGB(0xe4aaa0),.26f*Exp(-Pow((p.y-521)/14,2)));
        }

        // Preserve the round front with a half-angle joint. Gather the
        // inside of the bend into the crease, fading into the rigid shafts.
        BoneWeight Knee(string key,Vector3 p) {
            float t=p.y-522;
            float inside=SmoothStep(0,1,InverseLerp(4,-16,p.z));
            float shaft=SmoothStep(0,1,Abs(t)/35);
            float fold=inside*Clamp01(1-Abs(t)/59);
            float cap=(1-inside)*(1-shaft);
            float lower=SmoothStep(0,1,InverseLerp(-9,9,t));
            return new BoneWeight {
                boneIndex0=joints[key+(t<0?"Thigh":"Leg")], weight0=Max(0,1-cap-fold),
                boneIndex1=joints[key+"Kneecap"], weight1=cap,
                boneIndex2=joints[key+"UpperFold"], weight2=fold*(1-lower),
                boneIndex3=joints[key+"LowerFold"], weight3=fold*lower
            };
        }

        BoneWeight Lap(string key,Vector3 p) {
            float w=SmoothStep(0,1,InverseLerp(8,29,p.z))*SmoothStep(0,1,InverseLerp(370,414,p.y));
            return Blend(key+"Thigh",key+"Lap",w);
        }

        void Legs(int s,string key) {
            float x=s>0?227:115;
            float sole=s>0?752:741;
            float hip=157+27*s;
            part=Part.Shorts;
            bind=p=>Blend("Hips",key+"Thigh",InverseLerp(326,362,p.y));
            Wrap(248,162,(p,u,v)=>Knit(u,v,0x29283d,0x48475e),
                 new(322,hip-19,hip+19,24),new(350,hip-26,hip+26,29),
                 new(385,hip-27+5*s,hip+27+5*s,28),new(402,hip-26+6*s,hip+26+6*s,26));
            part=Part.Legs;
            bind=p=>Knee(key,p);
            if(s>0)
                Wrap(252,574,Skin,new(350,163,205,22),new(397,167,213,23),new(438,172,220,25),
                     new(467,179,227,24),new(505,185,228,22,2),new(530,190,230,21,3),
                     new(561,198,238,22),new(583,202,241,21,-2),new(635,214,239,14),new(664,217,237,12));
            else
                Wrap(252,574,Skin,new(350,109,151,22),new(397,102,148,23),new(438,99,145,24),
                     new(467,99,144,23),new(503,101,142,21,2),new(526,101,140,20,3),
                     new(552,97,135,22),new(576,97,135,21,-2),new(620,102,129,15),new(652,104,126,12));
            part=Part.Body;
            bind=p=>Blend(key+"Leg",key+"Foot",InverseLerp(sole-73,sole-43,p.y));
            float h=sole-100;
            Wrap(600,416,Boot,new(h-3,x-8,x+8,11),new(h,x-16,x+16,17),
              new(h+7,x-17,x+17,18),new(h+25,x-16,x+16,17),new(h+29,x-17,x+17,18),
              new(h+33,x-15,x+15,15),new(h+45,x-14,x+14,16),new(h+60,x-15,x+15,21,4),
              new(h+72,x-17,x+17,33,15),new(h+83,x-19,x+19,41,22),
              new(h+92,x-19,x+19,42,22),new(h+96,x-18,x+18,41,22),
              new(h+99,x-17,x+17,38,22),new(sole,x,x,0,22));
        }

        // Palm coordinates in the same bind space as the forearm. Use
        // the same arch and knuckle offsets for skinning and joint pivots.
        public static readonly string[] Digits={"Index","Middle","Ring","Little"};
        static readonly float[] FingerLengths={29.5f,32,29.8f,23.5f};
        static float Across(int j)=>(j-1.5f)*6.12f;
        static float Knuckle(int j)=>32-.025f*Across(j)*Across(j)-.45f*j;
        static Vector3 Hand(int s,float along,float across,float depth) {
            float wide=.68f*across+.733f*depth;
            return new Vector3((s>0?270:36)+s*(.48f*along+.877f*wide),365+.877f*along-.48f*wide,
                               8-.733f*across+.68f*depth);
        }

        void HandJoints(int s,string key) {
            void Pivot(string name,string parent,Vector3 p) => Joint(key+name,key+parent,p.x,p.y,p.z);
            Pivot("Thumb","Wrist",Hand(s,11,-8,-2));
            Pivot("ThumbEnd","Thumb",Hand(s,25,-14,-4));
            for(int j=0;j<Digits.Length;j++) {
                var digit=Digits[j];
                float x=Across(j),y=Knuckle(j),d=-.014f*x*x,length=FingerLengths[j];
                Pivot(digit,"Wrist",Hand(s,y,x,d));
                Pivot(digit+"Mid",digit,Hand(s,y+.46f*length,x,d));
                Pivot(digit+"End",digit+"Mid",Hand(s,y+.76f*length,x,d));
            }
        }

        void Arm(int s,string key) {
            float wrist=s>0?270:36;
            Section Pair(float y,float a,float b,float depth,float z=0) =>
                s>0 ? new Section(y,a,b,depth,z) : new Section(y,314-b,314-a,depth,z);
            bind=p=>p.y<342 ? Blend(key+"Arm",key+"Forearm",InverseLerp(275,314,p.y))
                            : Blend(key+"Forearm",key+"Wrist",
                                SmoothStep(0,1,InverseLerp(-15,11,.48f*s*(p.x-wrist)+.877f*(p.y-365))));
            part=Part.Torso;
            if(!baseModel)
                Wrap(212,186,Skin,Pair(186,198,205,6),Pair(197,188,218,16),Pair(217,194,225,16),
                    Pair(242,203,232,15),Pair(253,208,235,14));
            part=Part.Body;
            // The palm and roots share a wash across the knuckle line.
            Color HandSkin(Vector3 p,float u,float v) {
                float along=.48f*s*(p.x-wrist)+.877f*(p.y-365);
                if(gloved && along>-29) return Glove(along,u);
                float edge=InverseLerp(15,2,Abs(along-32));
                return Color.Lerp(Skin(p,u,v),RGB(0xf8dcd4),edge*.86f);
            }
            // Transport the cross section from elbow to knuckles. Joining
            // both on one grid removes the overlapping seam at the wrist.
            PatchRaw(244,422,ScaledSub(32,10),ScaledSub(66,25),(u,v)=>{
                float angle=2*PI*u;
                float y=Lerp(251,395.70f,v);
                float t=InverseLerp(251,365,y);
                float x=Lerp(s>0?220.5f:93.5f,wrist,t)-s*5*Sin(PI*t);
                float r=13+.7f*Sin(PI*t)-5.9f*SmoothStep(0,1,InverseLerp(294,364,y));
                float z=-3*Sin(t*PI)+8*SmoothStep(0,1,InverseLerp(294,361,y));
                var arm=new Vector3(x+r*Sin(angle),y,z+r*.96f*Cos(angle));
                float a=s*angle-.823f;
                float palm=InverseLerp(365,395.70f,y);
                float w=7.55f+5.2f*SmoothStep(0,1,InverseLerp(0,.72f,palm))-2.4f*SmoothStep(0,1,InverseLerp(.85f,1,palm));
                float width=w*Sin(a);
                var hand=Hand(s,(y-365)/.877f-.025f*width*width*palm,width,
                    (6.8f-2.55f*palm)*Cos(a)-.014f*width*width*palm);
                return Vector3.Lerp(arm,hand,SmoothStep(0,1,InverseLerp(340,365,y)));
            },HandSkin);
            bind=p=>{
                float along=.48f*s*(p.x-wrist)+.877f*(p.y-365);
                return along<19 ? Blend(key+"Wrist",key+"Thumb",InverseLerp(8,16,along))
                                : Blend(key+"Thumb",key+"ThumbEnd",InverseLerp(22,28,along));
            };
            PatchRaw(84,104,ScaledSub(16,7),ScaledSub(20,9),(u,v)=>{
                float a=s*2*PI*u-.823f,r=(4.7f-2.3f*v)*Sqrt(Clamp01((1-v)*9))*SmoothStep(0,1,v*5);
                return Hand(s,6+32*v,-4-10.2f*Sin(v*1.8f)+r*Sin(a),-1-5*v+r*Cos(a));
            },HandSkin);
            for(int j=0;j<Digits.Length;j++) {
                float x=Across(j),start=Knuckle(j),length=FingerLengths[j];
                string baseJoint=key+Digits[j],middle=baseJoint+"Mid",end=baseJoint+"End";
                bind=p=>{
                    float along=.48f*s*(p.x-wrist)+.877f*(p.y-365)-start;
                    float t=along/length;
                    if(t<.26f) return Blend(key+"Wrist",baseJoint,InverseLerp(-3,4,along));
                    if(t<.62f) return Blend(baseJoint,middle,InverseLerp(.34f,.58f,t));
                    return Blend(middle,end,InverseLerp(.65f,.87f,t));
                };
                PatchRaw(80,106,ScaledSub(16,7),ScaledSub(24,11),(u,v)=>{
                    float a=s*2*PI*u-.823f;
                    float r=(3.4f-.92f*v-.17f*Max(0,j-1))*Sqrt(Clamp01(1-Pow(v,24)));
                    float y=start-5+(length+5)*v;
                    return Hand(s,y,x*(1-.024f*v)+r*Sin(a),-.014f*x*x+.98f*r*Cos(a));
                },HandSkin);
            }
        }
    }
}
