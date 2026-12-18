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
        type=AppDomain.CurrentDomain.GetAssemblies().Select(a=>a.GetType("Metro.Editor.AnimePassengerStudy")).First(t=>t!=null);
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

    // Optional local interchange for tools/unity-assets/export-anime-study.mjs.
    // Bind transforms come from the mesh, independent of the current preview pose.
    void RecordSkins() {
        var skins=Enumerable.Range(0,4).Select(i=>(SkinnedMeshRenderer)Invoke("Skin",i)).ToArray();
        var skeletons=skins.Select(s=>s.bones).ToArray();
        var feet=skeletons.Select(bones=>new[]{bones.First(b=>b.name=="LeftFoot"),bones.First(b=>b.name=="RightFoot")}).ToArray();
        using var file=new BinaryWriter(File.Create(Folder+"/study.bin"));
        void Point(Vector3 p) { file.Write(-p.x); file.Write(p.y); file.Write(p.z); }
        file.Write(2); // Binary layout version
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
                file.Write(w.boneIndex0); file.Write(w.boneIndex1); file.Write(w.boneIndex2);
                file.Write(w.weight0); file.Write(w.weight1); file.Write(w.weight2);
            }
            var indices=mesh.triangles;
            file.Write(indices.Length);
            for(int j=0;j<indices.Length;j+=3) {
                file.Write(indices[j]); file.Write(indices[j+2]); file.Write(indices[j+1]);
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
