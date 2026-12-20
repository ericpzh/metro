using System.Collections.Generic;
using Metro.App;
using Metro.App.Views;
using Metro.View;
using UnityEditor;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    public sealed partial class AnimePassengerStudy {
        PassengerCrowdView crowd;
        PassengerCrowdActor passenger;
        Mesh liveMesh;
        GameObject replacement;
        MeshRenderer liveRenderer;
        bool live;
        int requested=-1,boundId;
        double nextSearch;
        public string LiveClip {get;private set;}
        public int LiveId => passenger?.SimId??-1;
        public bool StationProps {get;set;}
        readonly Dictionary<string,GameObject> fixtures=new();
        readonly List<(Transform leaf,float edge,float sign,float width)> wings=new();

        // Fixture alignment uses the steel bench stop, classic gate lane and
        // canonical single-width escalator. These are preview objects only.
        void ShowFixture(string name,float phase) {
            string key;
            Vector3 origin;
            float turn=0;
            if(name.StartsWith("Sit")) {
                key="BenchSteel1";
                origin=Vector3.back*.205f;
            } else if(name.StartsWith("Card") || name.StartsWith("QR")) {
                key="Gate";
                turn=name.EndsWith("_Left")?0:180;
                origin=Vector3.forward*(.65f-phase*1.15f*2);
            } else if(name.StartsWith("Escalator")) {
                key="Escalator";
                turn=phase<.5f?-90:90;
                // The reference tread spans 3.982–4.334 m. Place the ankle
                // behind its centre so the toe clears the next riser.
                origin=new Vector3(0,-2.415f,phase<.5f?-4.108f:4.208f);
            } else return;
            if(!fixtures.TryGetValue(key,out var prop)) {
                var model=AssetDatabase.LoadAssetAtPath<GameObject>(
                    $"Assets/StationDesigner/Resources/ModelTiers/High/{key}.prefab");
                if(!model) throw new System.InvalidOperationException("Missing local fixture "+key);
                prop=fixtures[key]=preview.InstantiatePrefabInScene(model);
                if(key=="Gate" && OpeningModuleViews.TryMeasureGateLane(prop.transform,out var a,out var b,out var width)) {
                    wings.Clear();
                    foreach(var leaf in prop.GetComponentsInChildren<Transform>(true))
                        if((leaf.name=="left-leaf" || leaf.name=="right-leaf") &&
                           OpeningModuleViews.TryMeasureGateWing(leaf.parent,leaf,a,b,out var edge,out var sign))
                            wings.Add((leaf,edge,sign,width));
                }
            }
            if(key=="Gate") {
                float seconds=phase*2;
                float open=Clamp01(Min(seconds/.25f,(1.05f-seconds)/.35f));
                foreach(var (leaf,edge,sign,width) in wings) {
                    float opening=OpeningModuleViews.GateLeafWidth(width,open);
                    var p=leaf.localPosition;
                    p.x=OpeningModuleViews.GateLeafCentre(edge,sign,opening);
                    leaf.localPosition=p;
                    leaf.localScale=new Vector3(opening/width,1,1);
                }
            }
            prop.SetActive(true);
            var facing=actors[view-1].Root.rotation;
            prop.transform.SetPositionAndRotation(facing*origin,facing*Quaternion.Euler(0,turn,0));
        }

        void DrawStationControls() {
            using(new EditorGUILayout.HorizontalScope()) {
                StationProps=GUILayout.Toggle(StationProps,"Fixtures","Button",GUILayout.Width(68));
                using(new EditorGUI.DisabledScope(!EditorApplication.isPlaying)) {
                    live=GUILayout.Toggle(live,"In station","Button",GUILayout.Width(83));
                    GUILayout.Label("Sim ID (−1 auto)",GUILayout.Width(102));
                    requested=EditorGUILayout.IntField(requested,GUILayout.Width(54));
                if(bases && passenger!=null && GUILayout.Button("Use passenger outfit")) UsePassengerOutfit();
                }
                GUILayout.Label(!EditorApplication.isPlaying?"Available in Play Mode":
                    passenger!=null?$"#{LiveId}   {LiveClip}":live?"Waiting for passenger":"");
            }
        }

        public void UsePassengerOutfit() {
            if(bases && !staff && passenger!=null) SetRecipe(ModelIndex(passenger),passenger.Look.Recipe);
        }

        void UpdateStation(double now) {
            if(!live || !EditorApplication.isPlaying || (!bases && (view!=1 || wardrobe==null))) {
                if(!EditorApplication.isPlaying) live=false;
                if(crowd || replacement) BindStation(null,-1);
                return;
            }
            if(crowd==null && now>=nextSearch) {
                nextSearch=now+1;
                var active=Object.FindFirstObjectByType<PassengerCrowdView>();
                if(active) BindStation(active,requested);
            }
        }

        // One opt-in local preview. Leave the original rig, LOD meshes,
        // visibility target and picking bounds under PassengerCrowdView.
        public void BindStation(PassengerCrowdView view,int id) {
            if(crowd) crowd.Presented-=Present;
            ReleasePassenger();
            crowd=view;
            live=view!=null;
            requested=id;
            if(crowd) crowd.Presented+=Present;
        }

        void ReleasePassenger() {
            if(passenger!=null && passenger.Skin) passenger.Skin.forceRenderingOff=passenger.SuppressedByView;
            if(replacement) DestroyImmediate(replacement);
            passenger=null;
            LiveClip=null;
        }

        // One stable exception in each complete block of twenty passenger IDs.
        // Pick a different slot per block to avoid a periodic crowd pattern.
        public static bool RareHair(int id) => id>=0 &&
            id%20==PassengerAppearance.IdentityHash(id/20,0x48414952u)%20u;

        int ModelIndex(PassengerCrowdActor actor) {
            if(!bases) return 0;
            bool male=actor.Entry.sex=="male";
            return actor.Look.IsChild ? (male?2:3) : (male?1:0);
        }

        void Present(PassengerCrowdView view,IReadOnlyList<PassengerPose> poses) {
            int pick=-1;
            PassengerCrowdActor selected=null;
            for(int i=0;poses!=null && i<poses.Count;i++) {
                var p=poses[i];
                if(!p.Visible || requested>=0 && requested!=p.SimId ||
                   !view.TryGetActor(p.SimId,out var a) || !a.Sampled || !a.Visible ||
                   a.FrustumCulled || a.SuppressedByView || !a.Skin || !a.Skin.enabled ||
                   !a.Root.activeInHierarchy || requested<0 && !bases && a.Look.IsChild) continue;
                if(selected==null || a==passenger) {
                    selected=a;
                    pick=i;
                    if(a==passenger || requested>=0) break;
                }
            }
            if(selected!=passenger || selected!=null && (!replacement || boundId!=selected.SimId)) {
                ReleasePassenger();
                if(selected==null) return;
                passenger=selected;
                boundId=selected.SimId;
                int index=ModelIndex(selected);
                if(!liveMesh) liveMesh=Own(new Mesh { indexFormat=actors[index].posed.indexFormat });
                replacement=new GameObject((bases?BaseViews[index+1]:"Lin")+" · local study") {
                    hideFlags=HideFlags.HideAndDontSave,layer=selected.Skin.gameObject.layer
                };
                replacement.transform.SetParent(selected.Root.transform,false);
                // The child mesh already has shorter limbs. Retain the individual
                // proportions applied to the parent without scaling by age twice.
                if(bases && selected.Look.IsChild) {
                    float xz=1/(float)PassengerAppearance.ChildHorizontalScale;
                    replacement.transform.localScale=new Vector3(xz,1/(float)PassengerAppearance.ChildHeightScale,xz);
                }
                replacement.AddComponent<MeshFilter>().sharedMesh=liveMesh;
                var display=liveRenderer=replacement.AddComponent<MeshRenderer>();
                display.sharedMaterials=actors[index].Root.GetComponentInChildren<MeshRenderer>(true).sharedMaterials;
                var colors=new MaterialPropertyBlock();
                if(RareHair(boundId)) {
                    var spec=AnimePeopleGenerator.GeneratePassenger(boundId);
                    var color=spec.IsDyedHair
                        ? spec.HairColor
                        : AnimeHairPalette.DyedColors[PassengerAppearance.IdentityHash(boundId,0x48434F4Cu)%(uint)AnimeHairPalette.DyedColors.Length];
                    AnimeHairPalette.ApplyToPropertyBlock(colors,color);
                } else {
                    colors.SetFloat("_RareHair",0);
                }
                display.SetPropertyBlock(colors);
                display.shadowCastingMode=UnityEngine.Rendering.ShadowCastingMode.Off;
            }
            if(selected==null) return;

            var pose=poses[pick];
            string name=selected.ClipName;
            float phase=selected.ClipTime/Duration(name);
            float travel=-1;
            if(name=="Idle") phase=Repeat((float)(view.LastSimTime%4)/4,1);
            if(pose.Activity==PassengerActivity.Card || pose.Activity==PassengerActivity.Qr) {
                // Gate admission leaves the actor walking for two seconds.
                // The tap occupies the first half of an eight-second take.
                phase=Clamp01((float)pose.ActivitySeconds/2);
                var gait=PassengerAppearance.Gait(selected.Look,pose.WalkDistance,pose.WalkPhase,pose.WalkWeight);
                travel=(float)(gait.SampleTime/selected.Look.WalkCycleSeconds);
            }
            var model=actors[ModelIndex(selected)];
            model.Root.gameObject.SetActive(true);
            var motion=clips.clips[System.Array.IndexOf(clips.clipNames,name)];
            motion.SampleAnimation(source.gameObject,SourcePhase(name,phase)*motion.length);

            var adjustment=replacement.transform.localScale;
            float stride=name==PassengerAppearance.WalkClipName(selected.Look.WalkProfile)
                ?(float)selected.Look.WalkStride/(model.scale*adjustment.z):0;
            var size=Vector3.Scale(selected.Root.transform.localScale,adjustment);
            model.Sample(driver,name,phase,stride,false,travel,size,selected.Look.WalkProfile);
            model.BlendTransition(name,LiveClip,view.LastSimTime);
            model.skin.BakeMesh(liveMesh);
            // The filter is assigned before its first bake. Publish the
            // current pose bounds immediately for frustum and shadow culling.
            liveRenderer.localBounds=liveMesh.bounds;
            LiveClip=name;
            selected.Skin.forceRenderingOff=true;
        }

        sealed partial class Actor {
            struct LocalPose {
                public Vector3 position;
                public Quaternion rotation;
                public LocalPose(Transform joint) {
                    position=joint.localPosition;
                    rotation=joint.localRotation;
                }
            }
            LocalPose[] previous,fadeFrom;
            double transitionStart,lastSample;

            // The study camera can scrub other clips between presentation
            // ticks. Retain only the live passenger's last output for blending.
            public void BlendTransition(string name,string prior,double seconds) {
                previous??=new LocalPose[rig.Length];
                fadeFrom??=new LocalPose[rig.Length];
                if(prior==null || seconds<lastSample || seconds-lastSample>.4)
                    transitionStart=double.NegativeInfinity;
                else if(prior!=name) {
                    System.Array.Copy(previous,fadeFrom,rig.Length);
                    transitionStart=seconds;
                }
                float mix=SmoothStep(0,1,(float)(seconds-transitionStart)/.18f);
                for(int i=0;i<rig.Length;i++) {
                    var bone=rig[i];
                    if(mix<1) {
                        bone.localPosition=Vector3.Lerp(fadeFrom[i].position,bone.localPosition,mix);
                        bone.localRotation=Quaternion.Slerp(fadeFrom[i].rotation,bone.localRotation,mix);
                    }
                    previous[i]=new LocalPose(bone);
                }
                lastSample=seconds;
            }
        }
    }
}
