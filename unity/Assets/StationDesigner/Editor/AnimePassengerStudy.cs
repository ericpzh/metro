using System;
using System.Collections.Generic;
using System.Linq;
using Metro.View;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy : EditorWindow {
        static readonly string[] WardrobeViews={"Lineup","Lin · wardrobe","Jun · commuter","Haru · child","Mei · senior"};
        static readonly string[] BaseViews={"Base lineup","Lin · woman","Jun · man","Haru · boy","Yui · girl"};
        [SerializeField] bool bases;
        [SerializeField] int[] looks=new int[4];
        [SerializeField] int[] cuts={0,0,1,1};
        readonly TurnaroundPassenger[] designs=new TurnaroundPassenger[4];

        public string[] HairOptions(int i)=>TurnaroundPassenger.Cuts((TurnaroundPassenger.Body)i);

        public void SetHair(int i,int style) {
            if(!bases || staff || style<0 || style>=HairOptions(i).Length) throw new ArgumentOutOfRangeException();
            if(cuts[i]==style) return;
            if(actors!=null) {
                ReleasePassenger();
                designs[i].ChangeHair(style);
                actors[i].Rebind(designs[i].Flared);
            }
            cuts[i]=style;
        }

        static readonly string[] Looks={"Fitting outfit","01  Trench & jeans","02  Business suit","03  Field parka",
            "04  Cardigan & pleats","05  Denim & hood","06  Puffer vest","07  Raincoat & wellies",
            "08  Breton stripes","09  Hoodie & cargos","10  Quilted bomber"};

        public void SetLook(int index,int number) {
            if(!bases || staff || number<0 || number>=Looks.Length) throw new ArgumentOutOfRangeException();
            if(looks[index]==number) return;
            looks[index]=number;
            RebuildSkin(index);
        }

        void RebuildSkin(int index) {
            if(actors==null) return;
            // Replace just this skin. Keep the camera, selected action and phase.
            ReleasePassenger();
            var previous=actors[index];
            var skin=previous.skin;
            previous.Root.SetPositionAndRotation(Vector3.zero,Quaternion.identity);
            DestroyImmediate(skin.rootBone.gameObject);
            skin.sharedMesh.Clear();
            owned.Remove(atlases[index]);
            DestroyImmediate(atlases[index]);
            var design=BaseDesign(previous.Root,index);
            atlases[index]=Own(design.Build(skin,skin.sharedMesh));
            foreach(var mat in previous.Root.Find("Cel shading").GetComponent<MeshRenderer>().sharedMaterials)
                mat.SetTexture("_Atlas",atlases[index]);
            clips.clips[Array.IndexOf(clips.clipNames,"Walk")].SampleAnimation(source.gameObject,0);
            var actor=new Actor(skin,previous.posed,design.GaitScale,true,true,design.Outfit);
            actor.Rebind(design.Flared);
            actor.MeasureRestArms(driver);
            actors[index]=actor;
        }

        TurnaroundPassenger BaseDesign(Transform root,int i) =>
            designs[i]=staff ? StaffDesign(root) : new(root,(TurnaroundPassenger.Body)i,(TurnaroundPassenger.Look)looks[i],cuts[i]);
        string[] Views=>bases?BaseViews:WardrobeViews;
        readonly Texture2D[] atlases=new Texture2D[4];
        public Texture2D BaseAtlas(int index)=>atlases[index];
        static readonly string[] Sides={"Left","Right"};
        readonly List<Object> owned=new();
        PreviewRenderUtility preview;
        PassengerClipSet clips;
        Animation source;
        Dictionary<string,Transform> driver;
        Actor[] actors;
        int clip,view;
        float phase,yaw=14;
        bool playing=true,portrait,bindView;
        public bool HandDetail {get;set;}
        public Texture2D Atlas {get;private set;}
        double last;
        TurnaroundPassenger wardrobe;
        TurnaroundPassenger.Top top;
        TurnaroundPassenger.Bottom bottom;
        float build=1;

        public void Dress(int shirt,int lower,float width) {
            if(wardrobe==null) throw new InvalidOperationException("The fitted turnaround is required.");
            top=(TurnaroundPassenger.Top)shirt;
            bottom=(TurnaroundPassenger.Bottom)lower;
            build=Clamp(width,.88f,1.22f);
            wardrobe.Fit(top,bottom,build);
            actors[0].Rebind(bottom==TurnaroundPassenger.Bottom.Jade);
        }

        [MenuItem("Metro/Passengers/Anime passenger study")]
        static void Open() => GetWindow<AnimePassengerStudy>("Anime passengers").UseBases(false);

        [MenuItem("Metro/Passengers/Anime base models")]
        static void OpenBases() => GetWindow<AnimePassengerStudy>("Anime passengers").UseBases(true);

        public void UseBases(bool enabled) {
            if(bases==enabled && !staff) return;
            staff=false;
            OnDisable();
            bases=enabled;
            bindView=false;
            portrait=HandDetail=StationProps=false;
            playing=true;
            phase=yaw=0;
            Repaint();
        }

        T Own<T>(T item) where T:Object {
            item.hideFlags=HideFlags.HideAndDontSave;
            owned.Add(item);
            return item;
        }

        void OnDisable() {
            BindStation(null,-1);
            preview?.Cleanup();
            preview=null;
            foreach(var o in owned) DestroyImmediate(o);
            owned.Clear();
            actors=null;
            fixtures.Clear();
            wings.Clear();
            wardrobe=null;
            Atlas=null;
            Array.Clear(designs,0,designs.Length);
            Array.Clear(atlases,0,atlases.Length);
            last=0;
        }

        public bool Setup() {
            if(preview!=null) return true;
            var catalogue=AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath);
            if(!catalogue || catalogue.entries.Length==0) return false;
            clips=catalogue.clipSet;
            clip=Array.IndexOf(clips.clipNames,bases?"Walk":"Idle");
            view=bases && !staff?0:1;
            preview=new PreviewRenderUtility();
            preview.camera.clearFlags=CameraClearFlags.SolidColor;
            preview.camera.backgroundColor=new Color(.86f,.9f,.935f);
            preview.camera.orthographic=true;
            preview.camera.nearClipPlane=.1f;
            preview.camera.farClipPlane=20;
            var rig=preview.InstantiatePrefabInScene(catalogue.entries[0].prefab);
            foreach(var r in rig.GetComponentsInChildren<Renderer>()) r.enabled=false;
            source=rig.GetComponentInChildren<Animation>();
            source.enabled=false;
            driver=source.GetComponentsInChildren<Transform>().Where(t=>clips.bones.Contains(t.name)).ToDictionary(t=>t.name);
            clips.clips[clip].SampleAnimation(source.gameObject,0);
            var shader=Shader.Find("Hidden/Metro/AnimePassenger");
            var color=Own(new Material(shader));
            var ink=Own(new Material(shader));
            ink.SetFloat("_Outline",1);
            ink.SetInt("_Cull",1);
            var shadow=Own(new Material(shader));
            shadow.SetFloat("_Outline",2);
            shadow.renderQueue=3000;
            var wash=Own(new Material(shader));
            wash.SetFloat("_Outline",3);
            wash.renderQueue=1000;
            var backdrop=GameObject.CreatePrimitive(PrimitiveType.Quad);
            preview.AddSingleGO(backdrop);
            backdrop.transform.localScale=Vector3.one*5;
            backdrop.GetComponent<Renderer>().sharedMaterial=wash;
            actors=new Actor[staff?1:4];
            for(int i=0;i<actors.Length;i++) {
                var root=new GameObject(staff?"Station staff":Views[i+1]);
                preview.AddSingleGO(root);
                var skin=root.AddComponent<SkinnedMeshRenderer>();
                var mesh=Own(new Mesh { name=root.name });
                float stature;
                var materials=new[]{color,ink};
                bool flared=false;
                bool fitted=bases || i==0 && TurnaroundPassenger.Available;
                if(fitted) {
                    var design=bases?BaseDesign(root.transform,i):
                        new TurnaroundPassenger(root.transform,tex=>Own(tex));
                    atlases[i]=Own(design.Build(skin,mesh));
                    flared=design.Flared;
                    stature=bases?design.GaitScale:TurnaroundPassenger.Scale;
                    if(!bases) {
                        wardrobe=design;
                        Atlas=atlases[i];
                        bindView=true;
                        yaw=0;
                    }
                    materials=new[]{Own(new Material(color)),Own(new Material(ink))};
                    foreach(var mat in materials) {
                        mat.SetTexture("_Atlas",atlases[i]);
                        mat.SetFloat("_Painted",1);
                    }
                } else {
                    var design=new AnimePassengerMesh(root.transform,i);
                    design.Build(skin,mesh);
                    stature=design.StatureScale;
                }
                var display=new GameObject("Cel shading");
                display.transform.SetParent(root.transform,false);
                var posed=Own(new Mesh { indexFormat=mesh.indexFormat });
                display.AddComponent<MeshFilter>().sharedMesh=posed;
                display.AddComponent<MeshRenderer>().sharedMaterials=materials;
                var ground=GameObject.CreatePrimitive(PrimitiveType.Quad);
                preview.AddSingleGO(ground);
                ground.transform.SetParent(root.transform,false);
                ground.transform.localRotation=Quaternion.Euler(90,0,0);
                ground.transform.localScale=new Vector3(1.2f,1.48f,1);
                ground.GetComponent<Renderer>().sharedMaterial=shadow;
                actors[i]=new Actor(skin,posed,stature,fitted,bases,bases?designs[i].Outfit:default);
                if(bases && flared) actors[i].Rebind(true);
                if(fitted) actors[i].MeasureRestArms(driver);
            }
            if(wardrobe!=null && (top!=0 || bottom!=0 || build!=1))
                Dress((int)top,(int)bottom,build);
            if(bases) clip=Array.IndexOf(clips.clipNames,"Walk");
            return true;
        }

        sealed partial class Actor {
            public readonly SkinnedMeshRenderer skin;
            public readonly Mesh posed;
            readonly Dictionary<string,Transform> joints;
            readonly Vector3 hips;
            public readonly float scale;
            readonly bool fitted;
            readonly bool baseModel;
            readonly Transform[] rig;
            readonly Vector3[] rest;
            public Transform Root => skin.transform;
            public Transform Joint(string name) => joints[name];
            readonly Drape drape;
            public Actor(SkinnedMeshRenderer skin,Mesh posed,float statureScale,bool fitted,bool baseModel,
                         TurnaroundPassenger.Look look) {
                this.skin=skin;
                this.fitted=fitted;
                this.baseModel=baseModel;
                wearingSkirt=!baseModel;
                rig=skin.bones;
                rest=rig.Select(b=>b.localPosition).ToArray();
                this.posed=posed;
                joints=skin.bones.ToDictionary(t=>t.name);
                hips=Joint("Hips").localPosition;
                scale=statureScale;
                if(joints.ContainsKey("Cloth1_0")) drape=new Drape(this,look);
                if(fitted) MeasureSoles();
            }

            public void Rebind(bool skirt) {
                wearingSkirt=skirt;
                MeasureSoles();
                for(int i=0;i<rig.Length;i++) rest[i]=rig[i].localPosition;
                cycles.Clear();
            }

            void Reset() {
                for(int j=0;j<rig.Length;j++) {
                    rig[j].localPosition=rest[j];
                    rig[j].localRotation=Quaternion.identity;
                }
            }

            public void Reference() {
                Reset();
                skin.BakeMesh(posed);
            }

            public void Sample(Dictionary<string,Transform> driver,string name,float cycle,float stride,bool bake,
                               float travelPhase=-1,Vector3 displayScale=default,int profile=1) {
                Root.SetPositionAndRotation(Vector3.zero,Quaternion.identity);
                Reset();
                var pelvis=Joint("Hips");
                pelvis.localPosition=hips;
                if(fitted) {
                    // Remove the projected height difference between the boots
                    // before solving contact on a level station floor.
                    if(!baseModel) {
                        Joint("LeftFoot").localPosition+=Vector3.up*(5*TurnaroundPassenger.Pixel);
                        Joint("RightFoot").localPosition-=Vector3.up*(6*TurnaroundPassenger.Pixel);
                    }
                    if(stride==0 && name!="Idle") {
                        Activity(driver,name,cycle,travelPhase,displayScale==default?Vector3.one:displayScale,profile);
                        if(bake) skin.BakeMesh(posed);
                        return;
                    }
                }
                bool walking=stride>0;
                if(!walking)
                    foreach(var pair in joints)
                        if(driver.TryGetValue(pair.Key,out var bone)) pair.Value.localRotation=bone.localRotation;
                float t=cycle*2*PI;
                if(walking) {
                    Walk(cycle,stride*scale);
                } else {
                    pelvis.localPosition+=Vector3.right*(driver["Hips"].localPosition.x*scale);
                    if(name=="Idle") {
                        // The source idle is a single held pose.
                        Joint("Chest").localRotation*=Quaternion.Euler(.85f*Sin(t),0,0);
                        Joint("Head").localRotation*=Quaternion.Euler(-.65f*Sin(t),1.6f*Sin(t),0);
                    }
                }
                bool seated=name.StartsWith("Sit",StringComparison.Ordinal)||name.StartsWith("Toilet",StringComparison.Ordinal);
                for(int i=0;i<2 && !walking;i++) {
                    string side=Sides[i];
                    float s=i*2-1;
                    var arm=Joint(side+"Arm");
                    var fore=Joint(side+"Forearm");
                    // The catalogue binds its arms in an A pose. Transfer
                    // segment directions, removing twist around the long axis.
                    Vector3 upper=arm.localRotation*new Vector3(s*.261f,-.282f,.076f);
                    Vector3 lower=arm.localRotation*fore.localRotation*new Vector3(s*.69f,-.72f,0);
                    arm.localRotation=Quaternion.FromToRotation(fore.localPosition,upper);
                    fore.localRotation=Quaternion.FromToRotation(Joint(side+"Wrist").localPosition,
                        Quaternion.Inverse(arm.localRotation)*lower);
                    Joint(side+"Foot").rotation=Quaternion.identity;
                }
                if(name=="Idle") {
                    // Hold a staggered stance. The free knee softens as the
                    // pelvis drifts towards the supporting leg.
                    float weight=Sin(t-.4f);
                    pelvis.localPosition+=new Vector3(.036f+.013f*weight,-.018f-.005f*Cos(t),.013f)*scale;
                    pelvis.localRotation=Quaternion.Euler(0,-7+3*weight,3.6f+weight);
                    for(int i=0;i<2;i++) {
                        float s=i*2-1;
                        PlaceFoot(i,new Vector3(s*(i==0?.110f:.077f),baseModel?ankleHeight[i]/scale:.08f,-.076f*s)*scale,
                                  Quaternion.Euler(0,s*11,0));
                    }
                }
                else if(!walking) {
                    float floor=Min(Joint("LeftFoot").position.y,Joint("RightFoot").position.y);
                    pelvis.position+=Vector3.up*(.08f*scale-floor);
                    if(seated) {
                        float sit=Clamp01(Abs(Joint("LeftThigh").forward.y));
                        var p=pelvis.position;
                        p.y=Lerp(p.y,(.111f*scale+Joint("LeftFoot").localPosition.magnitude),sit);
                        pelvis.position=p;
                    }
                }
                if(seated) {
                    float sit=Clamp01(Abs(Joint("LeftThigh").forward.y));
                    for(int i=0;i<2;i++) {
                        var arm=Joint(Sides[i]+"Arm");
                        var fore=Joint(Sides[i]+"Forearm");
                        arm.localRotation=Quaternion.Slerp(arm.localRotation,Quaternion.Euler(-9,0,0),sit);
                        fore.localRotation=Quaternion.Slerp(fore.localRotation,Quaternion.Euler(-71,0,0),sit);
                    }
                }
                if(joints.ContainsKey("SkirtFront")) {
                    float Heading(string side) {
                        var thigh=Joint(side+"Thigh");
                        var axis=pelvis.InverseTransformDirection(thigh.up);
                        return Atan2(axis.z,axis.y)*Rad2Deg;
                    }
                    float left=Heading("Left"),right=Heading("Right");
                    Joint("SkirtFront").localRotation=Quaternion.Euler(Min(left,right),0,0);
                    Joint("SkirtBack").localRotation=Quaternion.Euler(Max(left,right),0,0);
                }
                FollowThrough(name,cycle,walking);
                if(fitted) {
                    if(walking) DrapeWalk(displayScale==default?name:"Live"+name,cycle,stride*scale);
                    else DrapePose(t);
                    RelaxHands(name,t,walking);
                    if(wearingSkirt && (walking || name=="Idle")) ClearSkirt();
                }
                // PreviewRenderUtility can render multiple poses per editor frame.
                if(bake) skin.BakeMesh(posed);
            }

            // Sample secondary motion analytically so scrubbing, capture and
            // playback agree, including the join between successive strides.
            void FollowThrough(string name,float cycle,bool walking) {
                float t=cycle*2*PI*(walking||name=="Idle"?1:3);
                bool dress=joints.ContainsKey("Ribbon");
                if(name=="Idle") {
                    float shift=Sin(t-.4f);
                    Joint("Chest").localRotation*=Quaternion.Euler(1.8f+1.4f*Cos(t),10+5*shift,-6-2*shift);
                    Joint("Head").localRotation*=Quaternion.Euler(5*Cos(t-.4f),-12*shift,4*Sin(t-.6f));
                    for(int i=0;i<2;i++) {
                        string side=Sides[i];
                        float s=2*i-1;
                        float lift=dress ? 5+3*Sin(t+.4f*s) : 4+2*Sin(t);
                        if(fitted) lift-=9;
                        Joint(side+"Arm").localRotation=Quaternion.Euler(8+6*shift*s,0,lift*s);
                        Joint(side+"Forearm").localRotation=Quaternion.Euler(-18-7*shift*s,0,(dress?8:-2)*s);
                        Joint(side+"Wrist").localRotation=Quaternion.Euler(-9,0,s*(dress?13+6*Cos(t):1));
                    }
                    if(dress) {
                        float raise=SmoothStep(0,1,.5f+.5f*Sin(t-.08f));
                        var upper=Joint("LeftArm");
                        var lower=Joint("LeftForearm");
                        var wrist=Joint("LeftWrist");
                        upper.localRotation=Quaternion.Slerp(upper.localRotation,Quaternion.Euler(-8,0,fitted?-7:-16),raise);
                        lower.localRotation=Quaternion.Slerp(lower.localRotation,Quaternion.Euler(-121,2,-12),raise);
                        wrist.localRotation=Quaternion.Slerp(wrist.localRotation,Quaternion.Euler(-21,-28,9),raise);
                    }
                }
                float wave=Sin(t-.81f),bob=Sin(t*2-.66f);
                Joint("Fringe").localRotation=Quaternion.Euler(2*bob,0,3*wave);
                if(!dress) return;
                Joint("Ribbon").localRotation=Quaternion.Euler(-2+4*bob,0,7*wave);
                if(fitted) return;
                for(int i=0;i<2;i++) {
                    float k=i==0&&name=="Idle"?SmoothStep(0,1,.5f+.5f*Sin(t-.08f)):0;
                    float curl=12+43*k+3*wave;
                    Joint(Sides[i]+"Fingers").localRotation=Quaternion.Euler(0,0,(1-2*i)*curl);
                    Joint(Sides[i]+"Tips").localRotation=Quaternion.Euler(0,0,(1-2*i)*curl*.68f);
                }
                Joint("Streamers").localRotation=Quaternion.Euler(7*Sin(2*t-1.1f),4*wave,-10+10*wave);
                Joint("Lengths").localRotation=Quaternion.Euler(1+(walking?3:2)*bob,-3*wave,10*wave+4);
                Joint("Ends").localRotation=Quaternion.Euler(5*Sin(2*t-1.4f),0,13*Sin(t-1.45f));
                foreach(string panel in new[]{"SkirtFront","SkirtBack"}) {
                    var joint=Joint(panel);
                    float flutter=walking ? 2.5f : 1.4f;
                    joint.localRotation*=Quaternion.Euler(flutter*bob,2*wave,flutter*wave);
                }
            }

            void PlaceFoot(int i,Vector3 target,Quaternion roll) {
                string side=Sides[i];
                var hip=Joint(side+"Thigh");
                var knee=Joint(side+"Leg");
                var foot=Joint(side+"Foot");
                Vector3 delta=target-hip.position;
                float a=knee.localPosition.magnitude,b=foot.localPosition.magnitude;
                float along=(a*a-b*b+delta.sqrMagnitude)/(2*delta.magnitude);
                Vector3 pole=Vector3.ProjectOnPlane(Vector3.forward,delta).normalized;
                Vector3 bend=delta.normalized*along+pole*Sqrt(Max(0,a*a-along*along));
                hip.rotation=Quaternion.FromToRotation(knee.localPosition,bend);
                knee.rotation=Quaternion.FromToRotation(foot.localPosition,target-knee.position);
                foot.rotation=roll;
                if(!fitted) return;
                var cap=Joint(side+"Kneecap");
                cap.rotation=Quaternion.Slerp(hip.rotation,knee.rotation,.5f);
                float halfAngle=Quaternion.Angle(hip.rotation,knee.rotation)*Deg2Rad*.5f;
                float gather=.046f*Clamp(scale,.77f,1.12f)*Min(1.35f,Tan(halfAngle));
                Joint(side+"UpperFold").position=knee.position+hip.up*gather;
                Joint(side+"LowerFold").position=knee.position-knee.up*gather;
            }
        }

        public float StatureScale(int index) => actors[index].scale;
        public string[] ClipNames => clips.clipNames;
        public SkinnedMeshRenderer Skin(int index) => actors[index].skin;
        public float Duration(string name) => name=="Idle"?4:clips.clips[Array.IndexOf(clips.clipNames,name)].length;
        public Transform Bone(int index,string name) => actors[index].Joint(name);
        public void Pose(string name,float time,int selection=0,float angle=0,bool bake=true) {
            int index=Array.IndexOf(clips.clipNames,name);
            var motion=clips.clips[index];
            bool solo=selection>0 && (bases || selection==1 && wardrobe!=null);
            motion.SampleAnimation(source.gameObject,(solo?SourcePhase(name,time):time)*motion.length);
            float stride=0;
            string profile=name switch { "WalkSlow"=>"slow","Walk"=>"medium","WalkFast"=>"fast",_=>null };
            foreach(var walk in clips.walkProfiles)
                if(walk.name==profile) stride=(float)walk.stride;
            for(int i=0;i<actors.Length;i++) {
                var actor=actors[i];
                bool active=selection==0||selection==i+1;
                actor.Root.gameObject.SetActive(active);
                if(!active) continue;
                float travel=solo && (name.StartsWith("Card") || name.StartsWith("QR"))
                    ? Repeat(time*2/1.12f,1) : -1;
                actor.Sample(driver,name,time,stride,bake,travel);
                actor.Root.SetPositionAndRotation(Vector3.right*(selection==0?(1.5f-i)*.85f:0),
                                                  Quaternion.Euler(0,angle,0));
            }
        }

        void Draw(Rect rect) {
            foreach(var item in fixtures.Values) item.SetActive(false);
            if(bindView && view==1 && Atlas) {
                for(int i=0;i<actors.Length;i++) actors[i].Root.gameObject.SetActive(i==0);
                actors[0].Root.SetPositionAndRotation(Vector3.zero,Quaternion.Euler(0,yaw,0));
                actors[0].Reference();
                var cam=preview.camera;
                cam.orthographicSize=Max(388.5f,164*rect.height/rect.width)*TurnaroundPassenger.Pixel;
                cam.transform.SetPositionAndRotation(new Vector3(-7*TurnaroundPassenger.Pixel,
                    358.5f*TurnaroundPassenger.Pixel,5),Quaternion.Euler(0,180,0));
                preview.Render(true);
                return;
            }
            Pose(clips.clipNames[clip],phase,view,yaw);
            if(view>0 && (bases || view==1 && wardrobe!=null) && StationProps) ShowFixture(clips.clipNames[clip],phase);
            var camera=preview.camera;
            if(HandDetail && view==1 && wardrobe!=null) {
                var hand=actors[0].Joint(yaw>=0?"LeftWrist":"RightWrist");
                actors[0].Root.GetComponentInChildren<MeshRenderer>(true).localBounds=actors[0].posed.bounds;
                camera.orthographicSize=Max(.205f,.157f*rect.height/rect.width);
                camera.transform.SetPositionAndRotation(hand.position+Vector3.forward*5-Vector3.up*.018f,
                    Quaternion.Euler(0,180,0));
                preview.Render(true);
                return;
            }
            bool close=portrait&&view!=0;
            if(close) {
                var actor=actors[view-1];
                actor.Root.GetComponentInChildren<MeshRenderer>(true).localBounds=actor.posed.bounds;
            }
            float height=view==0 ? 1.84f : actors[view-1].skin.sharedMesh.bounds.max.y;
            float y=close?actors[view-1].Joint("Head").position.y+.058f:height*.50f;
            float radius=view==0 ? 1.86f : close ? .23f : .6f;
            camera.orthographicSize=Max(close ? .30f : height*.561f,radius*rect.height/rect.width);
            var rotation=Quaternion.Euler(close?0:StationProps && view>0?17:3.4f,180,0);
            camera.transform.SetPositionAndRotation(Vector3.up*y-rotation*Vector3.forward*5,rotation);
            preview.Render(true);
        }

        public Texture2D Capture(string name,float time,float angle,int selection,bool close,int width,int height) {
            bindView=name=="Reference";
            clip=bindView?0:Array.IndexOf(clips.clipNames,name);
            phase=time; yaw=angle; view=selection; portrait=close;
            // Supersample small stills so subpixel ink strokes stay continuous.
            int scale=height<=850 || selection==1 && height<=1680 ? 2 : 1;
            var rect=new Rect(0,0,width*scale,height*scale);
            preview.BeginStaticPreview(rect);
            Draw(rect);
            var rendered=preview.EndStaticPreview();
            if(scale==1) return rendered;
            try {
                var pixels=rendered.GetPixels32();
                var small=new Color32[width*height];
                for(int y=0;y<height;y++) for(int x=0;x<width;x++) {
                    int i=2*x+4*y*width;
                    int j=i+2*width;
                    small[y*width+x]=((Color)pixels[i]+pixels[i+1]+pixels[j]+pixels[j+1])*.25f;
                }
                var result=new Texture2D(width,height,TextureFormat.RGB24,false);
                result.SetPixels32(small);
                result.Apply();
                return result;
            } finally { DestroyImmediate(rendered); }
        }

        void Update() {
            double now=EditorApplication.timeSinceStartup;
            UpdateStation(now);
            if(playing&&!(bindView&&view==1)&&preview!=null&&last>0) {
                string name=clips.clipNames[clip];
                bool tap=view>0 && (bases || view==1 && wardrobe!=null) && (name.StartsWith("Card") || name.StartsWith("QR"));
                phase=Repeat(phase+(float)(now-last)/(tap?2:Duration(name)),1);
                Repaint();
            }
            last=now;
        }
        void OnGUI() {
            if(!Setup()) {
                EditorGUILayout.HelpBox("Build the local passenger catalogue to preview its animations.",MessageType.Info);
                return;
            }
            using(new EditorGUILayout.HorizontalScope()) {
                if(staff) GUILayout.Label(StaffName,GUILayout.MinWidth(130));
                else view=EditorGUILayout.Popup(view,Views);
                if(view==1 && Atlas) bindView=GUILayout.Toggle(bindView,"Reference","Button",GUILayout.Width(85));
                using(new EditorGUI.DisabledScope(view==0 || (bindView&&view==1)))
                    portrait=GUILayout.Toggle(portrait,"Portrait","Button",GUILayout.Width(75));
                int next=EditorGUILayout.Popup(clip,clips.clipNames);
                if(next!=clip) { clip=next; bindView=false; phase=0; }
                if(view==1 && bindView) {
                    if(GUILayout.Button("Play",GUILayout.Width(60))) { bindView=false; playing=true; }
                } else playing=GUILayout.Toggle(playing,"Play","Button",GUILayout.Width(60));
            }
            if(staff) DrawStaffControls();
            else if(bases) {
                using(new EditorGUILayout.HorizontalScope()) {
                    for(int i=0;i<4;i++) {
                        if(view!=0 && view!=i+1) continue;
                        using(new EditorGUILayout.VerticalScope()) {
                            SetLook(i,EditorGUILayout.Popup(looks[i],Looks));
                            SetHair(i,EditorGUILayout.Popup(cuts[i],HairOptions(i)));
                        }
                    }
                }
            }
            if(!staff && (bases || view==1 && wardrobe!=null)) DrawStationControls();
            if(view==1 && wardrobe!=null) {
                using(new EditorGUILayout.HorizontalScope()) {
                    using(new EditorGUI.DisabledScope(bindView))
                        HandDetail=GUILayout.Toggle(HandDetail,"Hand","Button",GUILayout.Width(52));
                    var shirt=(TurnaroundPassenger.Top)EditorGUILayout.EnumPopup(top);
                    var lower=(TurnaroundPassenger.Bottom)EditorGUILayout.EnumPopup(bottom);
                    GUILayout.Label("Build",GUILayout.Width(34));
                    float width=EditorGUILayout.Slider(build,.88f,1.22f);
                    if(shirt!=top || lower!=bottom || width!=build) Dress((int)shirt,(int)lower,width);
                }
            }
            phase=EditorGUILayout.Slider("Cycle",phase,0,1);
            yaw=EditorGUILayout.Slider("Turn",yaw,-180,180);
            var rect=GUILayoutUtility.GetRect(1,1,GUILayout.ExpandHeight(true),GUILayout.ExpandWidth(true));
            if(Event.current.type!=EventType.Repaint || rect.width<2 || rect.height<2) return;
            preview.BeginPreview(rect,GUIStyle.none);
            Draw(rect);
            preview.EndAndDrawPreview(rect);
        }
    }
}
