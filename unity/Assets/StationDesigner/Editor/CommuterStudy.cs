using System;
using System.Collections.Generic;
using System.Linq;
using Metro.View;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Editor {
    // Review only. Sample the local catalogue, keeping its original mesh invisible.
    public sealed class CommuterStudy : EditorWindow {
        PreviewRenderUtility preview;
        PassengerClipSet clips;
        readonly List<Object> owned = new();
        readonly List<Action> pose = new();
        int clip = 2;
        float phase, yaw = 4;
        bool playing = true;
        double last;
        [MenuItem("Metro/Passengers/Commuter study")]
        static void Open() => GetWindow<CommuterStudy>("Commuter study");

        void OnDisable() {
            preview?.Cleanup();
            preview = null;
            foreach (var item in owned) DestroyImmediate(item);
            owned.Clear();
            pose.Clear();
        }

        T Own<T>(T item) where T : Object {
            item.hideFlags = HideFlags.HideAndDontSave;
            owned.Add(item);
            return item;
        }

        Material Fabric(string hex) {
            var mat = Own(new Material(Shader.Find("Hidden/Metro/TrenchStudy")));
            ColorUtility.TryParseHtmlString("#" + hex, out Color color);
            mat.color = color;
            if (hex is "c4b09c" or "556d87" or "faf9f3" or "cfbba8" or "ede0c6")
                mat.SetFloat("_Fabric",1);

            return mat;
        }

        const string Folder = "../.preview/people/makehuman/";
        void Build(PassengerCatalogue catalogue) {
            var source = preview.InstantiatePrefabInScene(catalogue.entries[0].prefab);
            foreach (var r in source.GetComponentsInChildren<Renderer>()) r.enabled = false;
            var rig = source.GetComponentInChildren<Animation>();
            rig.enabled=false;
            var driver = rig.GetComponentsInChildren<Transform>().Where(t=>clips.bones.Contains(t.name)).ToDictionary(t=>t.name);
            var root = new GameObject("Passenger").transform;
            root.SetParent(source.transform,false);
            using var reader = new System.IO.BinaryReader(System.IO.File.OpenRead(Folder+"trench.bin"));
            Vector3 Point() => new Vector3(-reader.ReadSingle(),reader.ReadSingle(),reader.ReadSingle());
            var bones = new Transform[reader.ReadInt32()];
            var parents = new int[bones.Length];
            for(int i=0;i<bones.Length;i++) {
                bones[i]=new GameObject(reader.ReadString()).transform;
                parents[i]=reader.ReadInt32();
                bones[i].position=Point();
            }
            for(int i=0;i<bones.Length;i++) bones[i].SetParent(parents[i]<0?root:bones[parents[i]],true);
            var joints=bones.ToDictionary(t=>t.name);
            var vertices=new Vector3[reader.ReadInt32()];
            var colors=new Color[vertices.Length];
            var weights=new BoneWeight[vertices.Length];
            for(int i=0;i<vertices.Length;i++) {
                vertices[i]=Point();
                colors[i]=Color.white*reader.ReadSingle();
                weights[i]=new BoneWeight {
                    boneIndex0=reader.ReadInt32(),weight0=reader.ReadSingle(),
                    boneIndex1=reader.ReadInt32(),weight1=reader.ReadSingle(),
                    boneIndex2=reader.ReadInt32(),weight2=reader.ReadSingle(),
                    boneIndex3=reader.ReadInt32(),weight3=reader.ReadSingle()
                };
            }
            var mesh=Own(new Mesh());
            mesh.indexFormat=UnityEngine.Rendering.IndexFormat.UInt32;
            mesh.vertices=vertices;
            mesh.SetUVs(0,vertices);
            mesh.colors=colors;
            mesh.boneWeights=weights;
            mesh.bindposes=bones.Select(t=>t.worldToLocalMatrix*root.localToWorldMatrix).ToArray();
            mesh.subMeshCount=11;
            var tris=Enumerable.Range(0,11).Select(_=>new List<int>()).ToArray();
            for(int n=reader.ReadInt32();n>0;n--) {
                var list=tris[reader.ReadInt32()];
                int a=reader.ReadInt32(),b=reader.ReadInt32(),c=reader.ReadInt32(),d=reader.ReadInt32();
                list.AddRange(new[]{a,c,b,a,d,c});
            }
            for(int i=0;i<11;i++) mesh.SetTriangles(tris[i],i);
            mesh.RecalculateNormals();
            var skin=root.gameObject.AddComponent<SkinnedMeshRenderer>();
            skin.sharedMesh=mesh;
            skin.bones=bones;
            skin.updateWhenOffscreen=true;
            skin.sharedMaterials=new[]{"e7b798","c4b09c","556d87","49362c","faf9f3","272329","cfbba8","ede0c6","ffffff","907963","c39563"}.Select(Fabric).ToArray();
            // Static preview renders can share an editor frame. Explicitly skin each sample.
            skin.enabled=false;
            var posed=Own(new Mesh { indexFormat=mesh.indexFormat });
            var display=new GameObject("Trench 01");
            display.transform.SetParent(root,false);
            display.AddComponent<MeshFilter>().sharedMesh=posed;
            display.AddComponent<MeshRenderer>().sharedMaterials=skin.sharedMaterials;
            var pelvis=joints["root"];
            var bindPelvis=pelvis.localPosition;
            pose.Add(()=>{
                root.localPosition=Vector3.zero;
                root.localRotation=Quaternion.Euler(0,yaw,0);
                var motion=clips.clips[clip];
                motion.SampleAnimation(rig.gameObject,Mathf.Repeat(phase,1)*motion.length);
                pelvis.localPosition=bindPelvis;
                joints["tote"].localRotation=Quaternion.identity;
                joints["root"].localRotation=driver["Hips"].localRotation;
                joints["spine02"].localRotation=driver["Chest"].localRotation;
                joints["head"].localRotation=driver["Head"].localRotation;
                foreach(int s in new[]{-1,1}) {
                    string side=s<0?"Left":"Right", suffix=s<0?".L":".R";
                    joints["upperleg01"+suffix].localRotation=driver[side+"Thigh"].localRotation;
                    joints["lowerleg01"+suffix].localRotation=driver[side+"Leg"].localRotation;
                    joints["foot"+suffix].rotation=root.rotation;
                    joints["upperarm01"+suffix].localRotation=Quaternion.Slerp(Quaternion.identity,driver[side+"Arm"].localRotation,s>0?.12f:.24f);
                }
                if (clip==2) {
                    // Centre the body over the supporting leg. Pelvis and shoulders
                    // rotate in opposition, with the bag trailing the carrying hand.
                    float t=phase*2*Mathf.PI;
                    float sway=Mathf.Sin(t-.18f);
                    float twist=Mathf.Cos(t);
                    pelvis.localPosition+=new Vector3(-.026f*sway,-.047f-.019f*Mathf.Cos(2*t-.5f),0);
                    pelvis.localRotation=Quaternion.Euler(1,5*twist,2.6f*sway);
                    joints["spine02"].localRotation=Quaternion.Euler(2,-10*twist,-4*sway);
                    joints["head"].localRotation=Quaternion.Euler(-5+1.1f*Mathf.Sin(2*t),4*twist,1.2f*sway);
                    // Keep the bag hanging in world up, with a small lag behind the shoulder.
                    joints["tote"].rotation=root.rotation*Quaternion.Euler(3.4f*Mathf.Sin(t-.72f),-3*twist,-1.5f*Mathf.Cos(2*t-.4f));
                    WalkLeg(root,joints,".L",-1,phase);
                    WalkLeg(root,joints,".R",1,Mathf.Repeat(phase+.5f,1));
                }
                float floor=Mathf.Min(joints["foot.L"].position.y,joints["foot.R"].position.y);
                if(clip!=2) root.position+=Vector3.up*(.079f-floor);
                skin.BakeMesh(posed);
                LeftAnkle=root.InverseTransformPoint(joints["foot.L"].position);
            });
        }
        static void WalkLeg(Transform root,Dictionary<string,Transform> joints,string suffix,int side,float cycle) {
            // In-place walk. The ground travels back at constant speed for 60%
            // of the cycle. Roll the shoe around its heel and then its toe.
            var thigh=joints["upperleg01"+suffix];
            var knee=joints["lowerleg01"+suffix];
            var ankle=joints["foot"+suffix];
            float swing=Mathf.Clamp01((cycle-.6f)/.4f);
            float pitch=-10*Mathf.SmoothStep(1,0,cycle/.13f)
                +31*Mathf.SmoothStep(0,1,(cycle-.4f)/.24f)
                -41*Mathf.SmoothStep(0,1,(cycle-.65f)/.29f);
            var roll=Quaternion.Euler(pitch,0,0);
            var pivot=new Vector3(0,-.076f,pitch>0?.18f:-.078f);
            var shift=pivot-roll*pivot;
            float stride=.29f-.967f*cycle+.967f*Mathf.SmoothStep(0,1,swing);
            var goal=root.TransformPoint(new Vector3(side*(.057f+.014f*Mathf.Sin(swing*Mathf.PI)),
                .079f+.054f*Mathf.Sin(swing*Mathf.PI),stride+.028f)+shift);
            // Two-link IK using the actual bone lengths and a forward knee pole.
            Vector3 delta=goal-thigh.position;
            float a=Vector3.Distance(thigh.position,knee.position);
            float b=Vector3.Distance(knee.position,ankle.position);
            float distance=Mathf.Min(delta.magnitude,a+b-.0001f);
            float along=(a*a-b*b+distance*distance)/(2*distance);
            var pole=Vector3.ProjectOnPlane(root.forward,delta).normalized;
            var bend=delta.normalized*along+pole*Mathf.Sqrt(Mathf.Max(0,a*a-along*along));
            thigh.rotation=Quaternion.FromToRotation(knee.position-thigh.position,bend)*thigh.rotation;
            knee.rotation=Quaternion.FromToRotation(ankle.position-knee.position,goal-knee.position)*knee.rotation;
            ankle.rotation=root.rotation*roll;
        }

        public Vector3 LeftAnkle {get; private set;}
        public bool Setup() {
            if (preview != null) return true;
            var catalogue = AssetDatabase.LoadAssetAtPath<PassengerCatalogue>("Assets/StationDesigner/Generated/Passengers/passenger-catalogue.asset");
            if (!catalogue || !System.IO.File.Exists(Folder+"trench.bin")) return false;
            clips = catalogue.clipSet;
            preview = new PreviewRenderUtility();
            preview.camera.clearFlags = CameraClearFlags.SolidColor;
            preview.camera.backgroundColor = new Color(.83f,.82f,.80f);
            preview.camera.orthographic = true;
            preview.camera.nearClipPlane = .1f;
            preview.camera.farClipPlane = 20;
            Build(catalogue);
            var contact=GameObject.CreatePrimitive(PrimitiveType.Quad);
            preview.AddSingleGO(contact);
            contact.transform.SetPositionAndRotation(new Vector3(0,.004f,0),Quaternion.Euler(90,0,0));
            contact.transform.localScale=new Vector3(1.65f,1.6f,1);
            contact.GetComponent<Renderer>().sharedMaterial=Own(new Material(Shader.Find("Hidden/Metro/ContactStudy")));
            return true;
        }

        void Draw(Rect rect) {
            foreach(var update in pose) update();
            preview.camera.orthographicSize = Mathf.Max(.92f,.52f*rect.height/rect.width);
            preview.camera.transform.SetPositionAndRotation(new Vector3(0,1.27f,5),Quaternion.Euler(5,180,0));
            preview.Render(true);
        }

        public Texture2D Capture(int index,float time,float angle) {
            yaw=angle;
            clip=index;
            phase=time;
            var rect = new Rect(0,0,640,1000);
            preview.BeginStaticPreview(rect);
            Draw(rect);
            return preview.EndStaticPreview();
        }

        void Update() {
            double now = EditorApplication.timeSinceStartup;
            if (playing && preview!=null && last>0) {
                phase = Mathf.Repeat(phase+(float)(now-last)/clips.clips[clip].length,1);
                Repaint();
            }
            last=now;
        }

        void OnGUI() {
            if (!Setup()) {
                EditorGUILayout.HelpBox("Run python tools/commuter-study/bake.py and build the local passenger catalogue.",MessageType.Info);
                return;
            }
            using(new EditorGUILayout.HorizontalScope()) {
                playing = GUILayout.Toggle(playing,"Play", "Button",GUILayout.Width(55));
                clip = EditorGUILayout.Popup(clip,clips.clipNames);

            }
            phase = EditorGUILayout.Slider("Cycle",phase,0,1);
            yaw = EditorGUILayout.Slider("Turn",yaw,-180,180);
            var rect = GUILayoutUtility.GetRect(1,1,GUILayout.ExpandHeight(true),GUILayout.ExpandWidth(true));
            if(Event.current.type!=EventType.Repaint) return;
            preview.BeginPreview(rect,GUIStyle.none);
            Draw(rect);
            preview.EndAndDrawPreview(rect);
        }
    }
}
