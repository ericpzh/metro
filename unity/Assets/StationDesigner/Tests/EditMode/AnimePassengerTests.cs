using System;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using Object=UnityEngine.Object;

public sealed class AnimePassengerTests {
    const string Folder="Library/AnimePassengers";
    ScriptableObject window;
    Type type;

    object Invoke(string method,params object[] args) => type.GetMethod(method).Invoke(window,args);
    Transform Joint(int index,string name) => (Transform)Invoke("Bone",index,name);

    [SetUp]
    public void Open() {
        type=UnityEditor.TypeCache.GetTypesDerivedFrom<UnityEditor.EditorWindow>().First(t=>t.FullName=="Metro.Editor.AnimePassengerStudy");
        window=ScriptableObject.CreateInstance(type);
        if(!(bool)Invoke("Setup")) Assert.Ignore("Internal review catalogue required.");
    }

    [TearDown]
    public void Close() => Object.DestroyImmediate(window);

    [Test]
    public void CatalogueAndSkin() {
        var names=(string[])type.GetProperty("ClipNames").GetValue(window);
        Assert.AreEqual(49,names.Distinct().Count());
        for(int i=0;i<4;i++) {
            var mesh=((SkinnedMeshRenderer)Invoke("Skin",i)).sharedMesh;
            Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f),"skin weights");
            Assert.AreEqual(mesh.vertexCount,mesh.boneWeights.Length);
            Assert.IsTrue(mesh.vertices.All(p=>float.IsFinite(p.sqrMagnitude)),"mesh vertices");
        }
        // Check normalized landmarks in bind space, independent of the clip.
        var lin=(SkinnedMeshRenderer)Invoke("Skin",0);
        var restMesh=lin.sharedMesh;
        float Down(string name) {
            int i=Array.IndexOf(lin.bones,Joint(0,name));
            float y=restMesh.bindposes[i].inverse.MultiplyPoint3x4(Vector3.zero).y;
            return 1-y/restMesh.bounds.max.y;
        }
        Assert.That(Down("LeftArm"),Is.InRange(.19f,.22f));
        Assert.That(Down("LeftForearm"),Is.InRange(.33f,.365f));
        Assert.That(Down("LeftWrist"),Is.InRange(.45f,.49f));
        Assert.That(Down("LeftLeg"),Is.InRange(.66f,.69f));
        foreach(string name in names) {
            Invoke("Pose",name,.46f,0,0f,false);
            for(int i=0;i<4;i++)
                foreach(var joint in Joint(i,"Hips").GetComponentsInChildren<Transform>())
                    Assert.IsTrue(float.IsFinite(joint.position.sqrMagnitude),name);
        }
        Invoke("Pose","Idle",.25f,1,0f,false);
        var lengths=Joint(0,"Lengths").localRotation;
        var wrist=Joint(0,"LeftWrist").localRotation;
        Invoke("Pose","Idle",.75f,1,0f,false);
        Assert.Greater(Quaternion.Angle(lengths,Joint(0,"Lengths").localRotation),8,"Hair sway");
        Assert.Greater(Quaternion.Angle(wrist,Joint(0,"LeftWrist").localRotation),10,"Wrist gesture");
        Invoke("Pose","Ticket",0f,0,0f,false);
        var rest=Enumerable.Range(0,4).Select(i=>Joint(i,"LeftArm").localRotation).ToArray();
        Invoke("Pose","Ticket",.45f,0,0f,false);
        for(int i=0;i<4;i++)
            Assert.Greater(Quaternion.Angle(rest[i],Joint(i,"LeftArm").localRotation),30,"Ticket reach");
        foreach(var (walk,speed) in new[]{("WalkSlow",.9f),("Walk",1.15f),("WalkFast",1.4f)}) {
            Invoke("Pose",walk,0f,0,0f,false);
            var start=Enumerable.Range(0,4).Select(i=>Joint(i,"LeftFoot").position).ToArray();
            Invoke("Pose",walk,1f,0,0f,false);
            for(int i=0;i<4;i++)
                Assert.Less(Vector3.Distance(start[i],Joint(i,"LeftFoot").position),.001f,"Loop closure");
            Invoke("Pose",walk,.15f,0,0f,false);
            var feet=Enumerable.Range(0,4).Select(i=>Joint(i,"LeftFoot").position).ToArray();
            Invoke("Pose",walk,.35f,0,0f,false);
            for(int i=0;i<4;i++) {
                float scale=(float)Invoke("StatureScale",i);
                var foot=Joint(i,"LeftFoot").position;
                Assert.That(foot.y,Is.EqualTo(.08f*scale).Within(.001f));
                Assert.That(feet[i].z-foot.z,Is.EqualTo(speed*scale*1.12f*.2f).Within(.001f));
            }
        }
    }

    [Test]
    public void FittedWardrobeAndGait() {
        var atlas=(Texture2D)type.GetProperty("Atlas").GetValue(window);
        if(!atlas) Assert.Ignore("The three private turnaround images are required.");
        Assert.AreEqual(4096,atlas.width);
        var skin=(SkinnedMeshRenderer)Invoke("Skin",0);
        var mesh=skin.sharedMesh;
        var bind=mesh.bindposes;
        var original=mesh.triangles;
        var bones=skin.bones;
        var layouts=new System.Collections.Generic.HashSet<string>();
        for(int shirt=0;shirt<3;shirt++)
            for(int lower=0;lower<3;lower++) {
                Invoke("Dress",shirt,lower,1f);
                CollectionAssert.AreEqual(bones,skin.bones);
                var indices=mesh.triangles;
                Assert.IsTrue(indices.All(i=>i>=0 && i<mesh.vertexCount));
                var current=mesh.bindposes;
                for(int i=0;i<bind.Length;i++)
                    Assert.Less(Vector3.Distance(bind[i].inverse.MultiplyPoint3x4(Vector3.zero),
                        current[i].inverse.MultiplyPoint3x4(Vector3.zero)),.00001f);
                layouts.Add($"{indices.Length}/{indices[^1]}/{indices.Max()}");
                Invoke("Pose","Walk",.44f,1,0f,false);
            }
        Assert.AreEqual(9,layouts.Count);
        Invoke("Dress",1,0,1.18f);
        float broad=Joint(0,"LeftArm").localPosition.x;
        Invoke("Dress",0,0,1f);
        Assert.Greater(Mathf.Abs(broad),Mathf.Abs(Joint(0,"LeftArm").localPosition.x));
        CollectionAssert.AreEqual(original,mesh.triangles);
        var vertices=mesh.vertices;
        // The profile must project forward on the centreline and taper
        // smoothly into the cheek at the same height.
        var nose=vertices.Where(p=>Mathf.Abs(p.y-(747-133.5f)*.00236f)<.0024f).ToArray();
        float projection=nose.Where(p=>Mathf.Abs(p.x)<.002f).Max(p=>p.z)
            -nose.Where(p=>Mathf.Abs(Mathf.Abs(p.x)-.019f)<.003f).Max(p=>p.z);
        Assert.That(projection,Is.InRange(.007f,.019f),"Nose relief");
        var weights=mesh.boneWeights;
        var foot=Array.IndexOf(bones,Joint(0,"LeftFoot"));
        var sole=Enumerable.Range(0,vertices.Length).Where(i=>vertices[i].y<.006f &&
            weights[i].boneIndex1==foot && weights[i].weight1>.999f).ToArray();
        Assert.Greater(sole.Length,20);
        foreach(var (walk,speed) in new[]{("WalkSlow",.9f),("Walk",1.15f),("WalkFast",1.4f)}) {
            float travel=(float)Invoke("Duration",walk)*speed*(float)Invoke("StatureScale",0);
            float hemBend=0,fan=0,skid=0,clearance=0;
            Vector3 anchor=default;
            Invoke("Pose",walk,0f,1,0f,false);
            var begin=bones.Select(b=>b.localRotation).ToArray();
            for(int f=0;f<=64;f++) {
                float phase=f/64f;
                Invoke("Pose",walk,phase,1,0f,false);
                foreach(string side in new[]{"Left","Right"}) {
                    Vector3 wrist=Joint(0,side+"Wrist").position;
                    Vector3 forearm=wrist-Joint(0,side+"Forearm").position;
                    Vector3 palm=.5f*(Joint(0,side+"Middle").position+Joint(0,side+"Ring").position)-wrist;
                    Assert.Less(Vector3.Angle(palm,forearm),13f,walk+" wrist bend "+side);
                    var index=Joint(0,side+"IndexMid").localRotation;
                    var little=Joint(0,side+"LittleMid").localRotation;
                    Assert.Greater(Quaternion.Angle(index,little),7f,walk+" independent finger curl");
                }
                hemBend=Mathf.Max(hemBend,Quaternion.Angle(Joint(0,"Hem1").localRotation,Joint(0,"Hem7").localRotation));
                fan=Mathf.Max(fan,Quaternion.Angle(Joint(0,"Tip0").localRotation,Joint(0,"Tip6").localRotation));
                Matrix4x4 shoe=bones[foot].localToWorldMatrix*bind[foot];
                float floor=sole.Min(i=>shoe.MultiplyPoint3x4(vertices[i]).y);
                if(phase<=.58f) clearance=Mathf.Max(clearance,Mathf.Abs(floor));
                Assert.Greater(floor,-.003f,walk+" floor penetration at "+f);
                if(f<8 || f>25) continue;
                Vector3 point=shoe.MultiplyPoint3x4(vertices[sole[0]])+Vector3.forward*(phase*travel);
                if(f==8) anchor=point;
                skid=Mathf.Max(skid,Vector3.Distance(point,anchor));
            }
            Assert.Less(skid,.001f,walk+" stance slide");
            Assert.Less(clearance,.004f,walk+" sole clearance");
            Assert.Greater(hemBend,2f,walk+" independent hem panels");
            Assert.Greater(fan,1f,walk+" independent hair tips");
            for(int i=0;i<bones.Length;i++)
                Assert.Less(Quaternion.Angle(begin[i],bones[i].localRotation),.1f,walk+" loop "+bones[i].name);
            TestContext.WriteLine($"{walk} max slide {skid*1000:F3} mm, contact error {clearance*1000:F2} mm, hem {hemBend:F1}°, hair {fan:F1}°");
        }
    }

    // Optional local interchange for tools/unity-assets/export-anime-study.mjs.
    // Bind transforms come from the mesh, independent of the current preview pose.
    void RecordSkins() {
        var skins=Enumerable.Range(0,4).Select(i=>(SkinnedMeshRenderer)Invoke("Skin",i)).ToArray();
        var skeletons=skins.Select(s=>s.bones).ToArray();
        var feet=skeletons.Select(bones=>new[]{bones.First(b=>b.name=="LeftFoot"),bones.First(b=>b.name=="RightFoot")}).ToArray();
        using var file=new BinaryWriter(File.Create(Folder+"/study.bin"));
        void Point(Vector3 p) { file.Write(-p.x); file.Write(p.y); file.Write(p.z); }
        file.Write(3); // Four skin influences and named wardrobe index buffers.
        file.Write(skins.Length);
        for(int i=0;i<skins.Length;i++) {
            var bones=skeletons[i];
            var mesh=skins[i].sharedMesh;
            file.Write(bones.Length);
            var bind=mesh.bindposes;
            for(int j=0;j<bones.Length;j++) {
                file.Write(bones[j].name);
                int parent=Array.IndexOf(bones,bones[j].parent);
                file.Write(parent);
                Vector3 p=bind[j].inverse.MultiplyPoint3x4(Vector3.zero);
                Point(parent<0?p:bind[parent].MultiplyPoint3x4(p));
            }
            file.Write(mesh.vertexCount);
            foreach(var p in mesh.vertices) Point(p);
            var atlas=i==0?(Texture2D)type.GetProperty("Atlas").GetValue(window):null;
            file.Write(atlas!=null);
            if(atlas) {
                var bytes=atlas.EncodeToPNG();
                file.Write(bytes.Length);
                file.Write(bytes);
                foreach(var tex in mesh.uv) {
                    file.Write(tex.x); file.Write(1-tex.y);
                }
            } else {
                foreach(var c in mesh.colors32) {
                    Color linear=((Color)c).linear;
                    file.Write(linear.r); file.Write(linear.g); file.Write(linear.b);
                }
            }
            foreach(var w in mesh.boneWeights) {
                file.Write(w.boneIndex0); file.Write(w.boneIndex1); file.Write(w.boneIndex2); file.Write(w.boneIndex3);
                file.Write(w.weight0); file.Write(w.weight1); file.Write(w.weight2); file.Write(w.weight3);
            }
            void Outfit(string id) {
                file.Write(id);
                var indices=mesh.triangles;
                file.Write(indices.Length);
                for(int j=0;j<indices.Length;j+=3) {
                    file.Write(indices[j]); file.Write(indices[j+2]); file.Write(indices[j+1]);
                }
            }
            file.Write(atlas?3:1);
            Outfit("");
            if(atlas) {
                Invoke("Dress",1,1,1f);
                Outfit("Pullover");
                Invoke("Dress",2,2,1f);
                Outfit("Base");
                Invoke("Dress",0,0,1f);
            }
        }
        var names=(string[])type.GetProperty("ClipNames").GetValue(window);
        file.Write(names.Length);
        foreach(string name in names) {
            float duration=(float)Invoke("Duration",name);
            int steps=Mathf.CeilToInt(duration*24);
            file.Write(name);
            file.Write(duration);
            file.Write(steps);
            for(int j=0;j<=steps;j++) {
                Invoke("Pose",name,(float)j/steps,0,0f,false);
                for(int i=0;i<skeletons.Length;i++) {
                    var bones=skeletons[i];
                    Point(bones[0].localPosition);
                    foreach(var foot in feet[i]) Point(foot.localPosition);
                    foreach(var bone in bones) {
                        var q=bone.localRotation;
                        file.Write(q.x); file.Write(-q.y); file.Write(-q.z); file.Write(q.w);
                    }
                }
            }
        }
    }

    [Test]
    public void Review() {
        Directory.CreateDirectory(Folder);
        void Frame(string path,string clip,float phase,float yaw,int view=0,bool portrait=false,int w=1600,int h=1000) {
            var frame=(Texture2D)Invoke("Capture",clip,phase,yaw,view,portrait,w,h);
            try {
                File.WriteAllBytes($"{Folder}/{path}.png",frame.EncodeToPNG());
            } finally { Object.DestroyImmediate(frame); }
        }
        if((Texture2D)type.GetProperty("Atlas").GetValue(window)) {
            Frame("fitted","Reference",0,0,1,false,328,777);
            Frame("fittedLarge","Reference",0,0,1,false,656,1554);
            Frame("fittedBack","Reference",0,180,1,false,450,850);
            Frame("fittedSide","Reference",0,90,1,false,450,850);
            for(int j=0;j<8;j++)
                Frame("step"+j,"Walk",j/8f,90,1,false,640,1280);
            Frame("detail","Walk",.23f,21,1,false,1536,3072);
            Frame("nose","Walk",.1f,90,1,true,800,800);
            Frame("frontFace","Walk",.1f,0,1,true,800,800);
            var detail=type.GetProperty("HandDetail");
            detail.SetValue(window,true);
            Frame("handPassing","Walk",.27f,90,1,false,560,704);
            Frame("handForward","Walk",.52f,65,1,false,560,704);
            Frame("handBack","Walk",0,90,1,false,560,704);
            Frame("handFront","Walk",.07f,4,1,false,560,704);
            detail.SetValue(window,false);
            Frame("walkRear","Walk",.31f,147,1,false,728,1280);
            Invoke("Dress",2,2,1f);
            Frame("base","Reference",0,0,1,false,656,1554);
            Invoke("Dress",1,1,1f);
            Frame("pullover","Walk",.14f,25,1,false,728,1280);
            Invoke("Dress",1,0,1.19f);
            Frame("mix","Walk",.14f,-32,1,false,728,1280);
            Invoke("Dress",0,0,1f);
        }
        Frame("lin","Idle",.21f,12,1,false,1008,1680);
        Frame("profile","Idle",.38f,86,1,false,800,1280);
        Frame("rear","Idle",.82f,175,1,false,800,1280);
        Frame("linStride","Walk",.02f,42,1,false,800,1280);
        Frame("walk","Walk",.05f,8);
        Frame("idle","Idle",0,0);
        Frame("side","Walk",.22f,85);
        Frame("back","Walk",.67f,160);
        Frame("ticket","Ticket",.4f,50);
        Frame("seat","Sit",.5f,70);
        for(int i=1;i<=4;i++) Frame("face"+i,"Idle",0,15,i,true,600,600);
        if(File.Exists(Folder+"/Wardrobe")) {
            RecordSkins();
            var detail=type.GetProperty("HandDetail");
            detail.SetValue(window,true);
            for(int j=0;j<56;j++) {
                Frame($"handWalk{j:D2}","Walk",j/56f,90,1,false,480,640);
                Frame($"handAngle{j:D2}","Walk",j/56f,32,1,false,480,640);
            }
            detail.SetValue(window,false);
            foreach(var (sequence,shirt,lower,angle) in new[]{
                ("profileWalk",0,0,90),("obliqueWalk",0,0,25),("rearWalk",0,0,155),
                ("knitWalk",1,1,25),("baseWalk",2,2,25),("mixWalk",1,0,25)
            }) {
                Invoke("Dress",shirt,lower,1f);
                for(int j=0;j<56;j++)
                    Frame($"{sequence}{j:D2}","Walk",j/56f,angle,1,false,640,1280);
            }
            Invoke("Dress",0,0,1f);
        }
        if(File.Exists(Folder+"/Record")) {
            RecordSkins();
            for(int i=0;i<50;i++) Frame($"linMotion{i:D3}","Reference",0,0,1,false,656,1554);
            for(int i=0;i<100;i++) Frame($"linMotion{i+50:D3}","Idle",i/100f,14,1,false,656,1554);
            for(int i=0;i<168;i++) {
                float turn=Mathf.SmoothStep(0,360,(i-15)/138f);
                Frame($"linMotion{i+150:D3}","Walk",(i%28)/28f,14+turn,1,false,656,1554);
            }
            for(int i=0;i<168;i++) {
                float turn=Mathf.SmoothStep(0,360,(i-24)/120f);
                Frame($"motion{i:D3}","Walk",(i%28)/28f,12+turn,0,false,1600,1000);
            }
            for(int i=0;i<100;i++) {
                float reach=(i<50?25+i:139+i)/250f;
                Frame($"motion{i+168:D3}","Ticket",reach,47,0,false,1600,1000);
            }
            for(int i=0;i<75;i++)
                Frame($"motion{i+268:D3}","Sit",i/250f,55,0,false,1600,1000);
        }
    }
}
