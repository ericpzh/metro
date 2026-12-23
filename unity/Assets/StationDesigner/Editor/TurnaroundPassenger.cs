using System;
using System.Collections.Generic;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    // Procedural anime passenger & staff geometry and atlas builder.
    // Author cross sections in canonical pixel coordinates with +Z forward.
    internal sealed partial class TurnaroundPassenger {
        public const float Pixel=.00236f;
        public const float Scale=Pixel*699/1.70f;
        int Size=4096;
        float atlasScale=1f,meshScale=1f;
        int atlasPad=5,atlasResMult=1,headNx=112,headNy=96,lastGridCols,lastGridRows;
        bool skipHairStrands,forceHatCompress,standaloneHairRamp,neutralBagColors;
        int ScaledTex(int px)=>(atlasScale>=.999f?px:Max(4,RoundToInt(px*atlasScale)))*atlasResMult;
        int ScaledSub(int n,int min=4)=>meshScale>=.999f?n:Max(min,RoundToInt(n*meshScale));
        internal void ConfigureRuntime(int atlasSize,float texScale,float subdivScale,int pad=2,
            bool omitHair=false,bool compressHair=false,bool fullRampUv=false,bool neutralBags=false,
            int resMult=1) {
            atlasResMult=Max(1,resMult);
            Size=atlasSize*atlasResMult;
            atlasScale=texScale;
            meshScale=subdivScale;
            atlasPad=pad*atlasResMult;
            skipHairStrands=omitHair;
            forceHatCompress=compressHair;
            standaloneHairRamp=fullRampUv;
            neutralBagColors=neutralBags;
            paint=null;
            skyline=new int[Size];
        }
        public const int Panels=12;
        public const int Locks=7;
        enum Part { Body, Torso, Shorts, Legs }
        readonly Dictionary<Part,List<int>> layers=new();
        Part part;
        List<int> indices => layers[part];
        Mesh body;
        Vector3[] neutral;
        readonly List<int> visible=new();
        readonly List<Vector3> points=new();
        readonly List<Vector2> uv=new();
        readonly List<BoneWeight> weights=new();
        readonly List<(int a,int b,int c)> garmentSeams=new();
        readonly Dictionary<string,int> joints=new();
        readonly List<Transform> bones=new();
        readonly Transform root;
        Color32[] paint;
        int[] skyline=new int[4096];
        Func<Vector3,BoneWeight> bind;
        static Color RGB(int c)=>new Color32((byte)(c>>16),(byte)(c>>8),(byte)c,255);
        static float Line(float d,float radius,float edge=.24f) =>
            SmoothStep(0,1,InverseLerp(radius+edge,radius-edge,Abs(d)));
        static Color Tone(Color c,float light) => new(c.r*light,c.g*light,c.b*light,1);
        static Color Knit(float u,float v,int dark,int light) {
            float a=u*2*PI;
            return Color.Lerp(RGB(dark),RGB(light),.43f+.33f*Cos(a-.4f)+.07f*Cos(a*6+3*v)+.035f*Sin(88*a));
        }

        // Pack four bone influences in descending weight order for Unity skinning.
        static BoneWeight[] OrderedWeights(List<BoneWeight> source) {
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
            if(look!=Look.Fitting && width*height>=65536)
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
                float knee=157+s*39;
                Joint(key+"Leg",key+"Thigh",knee,522);
                Joint(key+"Kneecap",key+"Leg",knee,522);
                Joint(key+"UpperFold",key+"Thigh",knee,522);
                Joint(key+"LowerFold",key+"Leg",knee,522);
                Joint(key+"Lap",key+"Thigh",157+s*27,338);
                Joint(key+"Foot",key+"Leg",157+s*49,747-.08f*Scale/Pixel);
                region=Region.Arm;
                Joint(key+"Arm","Chest",157+s*47,195);
                Joint(key+"Forearm",key+"Arm",157+s*82,296,-3);
                Joint(key+"Wrist",key+"Forearm",s>0?270:36,365,8);
                HandJoints(s,key);
            }
            region=Region.Body;
            if(look==Look.Fitting) TrainingLayer();
            else Streetwear();
            part=Part.Body;
            region=Region.Head;
            Hair();
            region=Region.Body;
            var tex=new Texture2D(Size,Size,TextureFormat.RGBA32,true,true) {
                name="Anime person atlas",mipMapBias=-.52f,anisoLevel=12,filterMode=FilterMode.Trilinear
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
            mesh.boneWeights=OrderedWeights(weights);
            var matrices=new Matrix4x4[bones.Count];
            Vector3[] origins=new Vector3[bones.Count];
            for(int i=0;i<bones.Count;i++) {
                var parent=bones[i].parent;
                origins[i]=neutral[i]+(parent==root?Vector3.zero:origins[joints[parent.name]]);
                bones[i].localRotation=Quaternion.identity;
                bones[i].position=root.TransformPoint(origins[i]);
                matrices[i]=bones[i].worldToLocalMatrix*root.localToWorldMatrix;
            }
            body.bindposes=matrices;
            visible.Clear();
            void Show(Part piece) => visible.AddRange(layers[piece]);
            Show(Part.Body);
            Show(Part.Torso);
            Show(Part.Legs);
            Show(Part.Shorts);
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
            foreach(var (a,b,c) in garmentSeams) {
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
            bind=p=>p.y<342 ? Blend(key+"Arm",key+"Forearm",InverseLerp(275,314,p.y))
                            : Blend(key+"Forearm",key+"Wrist",
                                SmoothStep(0,1,InverseLerp(-15,11,.48f*s*(p.x-wrist)+.877f*(p.y-365))));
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
