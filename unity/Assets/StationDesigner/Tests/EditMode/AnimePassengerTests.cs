using System;
using System.IO;
using System.Linq;
using Metro.App.Views;
using Metro.Build;
using Metro.View;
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
        if(TestContext.CurrentContext.Test.MethodName==nameof(PassengerClothingActions)) Invoke("ClothingLineup");
        if(TestContext.CurrentContext.Test.MethodName is nameof(BaseModels) or nameof(HairReview) or nameof(HairStyles) or nameof(Streetwear) or nameof(PassengerClothing)) Invoke("UseBases",true);
        if(TestContext.CurrentContext.Test.MethodName is nameof(StaffUniforms) or nameof(StaffShoulders))
            Invoke("SetStaff",0,StaffRole.Security,0);
        if(TestContext.CurrentContext.Test.MethodName==nameof(Streetwear))
            for(int i=0;i<4;i++) Invoke("SetLook",i,new[]{1,2,8,7}[i]);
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
            Assert.IsTrue(mesh.boneWeights.All(w=>w.weight0>=w.weight1 && w.weight1>=w.weight2 && w.weight2>=w.weight3),"skin weight order");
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
            weights[i].boneIndex0==foot && weights[i].weight0>.999f).ToArray();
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
    void RecordSkins(bool bases=false,int[] looks=null) {
        var skins=Enumerable.Range(0,looks?.Length??4).Select(i=>(SkinnedMeshRenderer)Invoke("Skin",i)).ToArray();
        var skeletons=skins.Select(s=>s.bones).ToArray();
        // Include cloth and knee translations as well as rotations.
        var moving=skeletons.Select(bones=>bones.Where(b=>b.name=="Hips" || b.name.EndsWith("Foot")
            || b.name.EndsWith("Fold") || b.name.EndsWith("Lap")
            || b.name=="Satchel" || b.name.StartsWith("Cloth") || b.name.StartsWith("Pleat") || b.name.StartsWith("Hem")).ToArray()).ToArray();
        using var file=new BinaryWriter(File.Create(Folder+(looks!=null?$"/outfits{looks[0]}.bin":bases?"/bases.bin":"/study.bin")));
        void Point(Vector3 p) { file.Write(-p.x); file.Write(p.y); file.Write(p.z); }
        file.Write(4); // Named translation channels, including seated cloth.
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
            var atlas=bases?(Texture2D)Invoke("BaseAtlas",i):i==0?(Texture2D)type.GetProperty("Atlas").GetValue(window):null;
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
            file.Write(atlas && !bases?3:1);
            Outfit(looks==null?"":$"-{looks[i]:D2}");
            if(atlas && !bases) {
                Invoke("Dress",1,1,1f);
                Outfit("Pullover");
                Invoke("Dress",2,2,1f);
                Outfit("Base");
                Invoke("Dress",0,0,1f);
            }
        }
        foreach(var group in moving) {
            file.Write(group.Length);
            foreach(var joint in group) file.Write(joint.name);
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
                    foreach(var joint in moving[i]) Point(joint.localPosition);
                    foreach(var bone in bones) {
                        var q=bone.localRotation;
                        file.Write(q.x); file.Write(-q.y); file.Write(-q.z); file.Write(q.w);
                    }
                }
            }
        }
    }

    static void CheckShoulders(SkinnedMeshRenderer skin) {
        var mesh=skin.sharedMesh;
        var points=mesh.vertices;
        var normals=mesh.normals;
        var weights=mesh.boneWeights;
        int Bone(string name)=>Array.FindIndex(skin.bones,b=>b.name==name);
        int chest=Bone("Chest");
        var triangles=mesh.triangles;
        var shirt=new System.Collections.Generic.HashSet<(Vector3,Vector3)>();
        bool OnChest(int n)=>weights[n].boneIndex0==chest && weights[n].weight0==1;
        for(int i=0;i<triangles.Length;i+=3) {
            if(!OnChest(triangles[i]) || !OnChest(triangles[i+1]) || !OnChest(triangles[i+2])) continue;
            for(int j=0;j<3;j++) {
                int n=triangles[i+j];
                shirt.Add((points[n],normals[n]));
            }
        }
        foreach(string side in new[]{"Left","Right"}) {
            int arm=Bone(side+"Arm");
            var rim=new System.Collections.Generic.HashSet<int>();
            for(int i=0;i<triangles.Length;i+=3) {
                for(int j=0;j<3;j++) {
                    var w=weights[triangles[i+j]];
                    if(w.boneIndex0!=chest || w.boneIndex1!=arm || w.weight1<=0) continue;
                    for(int k=0;k<3;k++) {
                        int n=triangles[i+k];
                        if(OnChest(n)) rim.Add(n);
                    }
                }
            }
            Assert.Greater(rim.Count,40,side+" sleeve must blend onto the chest");
            Assert.IsTrue(rim.All(n=>shirt.Contains((points[n],normals[n]))),side+" armhole must match across UVs");
        }
    }

    [Test]
    public void StaffShoulders() {
        string folder=Folder+"/shoulders";
        Directory.CreateDirectory(folder);
        foreach(var role in new[]{StaffRole.Ticketing,StaffRole.Store,StaffRole.Driver}) {
            Invoke("SetStaff",0,role,0);
            var skin=(SkinnedMeshRenderer)Invoke("Skin",0);
            CheckShoulders(skin);
            foreach(var (tag,clip,phase,angle) in new[]{("front","Walk",.065f,-16f),("rear","Wait",.24f,153f),
                ("swing","Walk",.55f,32f),("reach","Card_Right",.52f,-48f)}) {
                var image=(Texture2D)Invoke("Capture",clip,phase,angle,1,true,900,768);
                try {
                    Assert.Greater(Mathf.Abs(image.GetPixel(450,180).r-image.GetPixel(0,180).r),.05f,"Shoulder portrait is empty");
                    File.WriteAllBytes($"{folder}/{role}-{tag}.png",image.EncodeToPNG());
                }
                finally { Object.DestroyImmediate(image); }
            }
        }
    }

    [Test,Timeout(300000)]
    public void PassengerClothingActions() {
        var clips=(string[])type.GetProperty("ClipNames").GetValue(window);
        Assert.AreEqual(49,clips.Distinct().Count());
        var bag=Joint(1,"LeftCarry");
        var hem=Joint(0,"Cloth7_0");
        Invoke("Pose","Walk",.31f,0,0f,true);
        var initial=(hem.position,bag.position,bag.rotation);
        foreach(string clip in clips) {
            Invoke("Pose",clip,.46f,0,0f,true);
            Assert.Greater(Vector3.Dot(bag.up,Vector3.up),.98f,clip);
            for(int i=0;i<4;i++) {
                var skin=(SkinnedMeshRenderer)Invoke("Skin",i);
                Assert.IsTrue(skin.bones.All(b=>float.IsFinite(b.position.sqrMagnitude)),clip);
            }
        }
        Invoke("Pose","Walk",.31f,0,0f,true);
        Assert.That(Vector3.Distance(initial.Item1,hem.position),Is.LessThan(.0001f));
        Assert.That(Vector3.Distance(initial.Item2,bag.position),Is.LessThan(.0001f));
        Assert.That(Quaternion.Angle(initial.Item3,bag.rotation),Is.LessThan(.1f));
        if(File.Exists(Folder+"/ClothingMotion")) {
            Directory.CreateDirectory(Folder+"/clothing");
            for(int f=0;f<112;f++) {
                var image=(Texture2D)Invoke("Capture","Walk",f%28/28f,360f*f/112-13,0,false,1920,1060);
                try { File.WriteAllBytes($"{Folder}/clothing/turn{f:D3}.png",image.EncodeToPNG()); }
                finally { Object.DestroyImmediate(image); }
            }
        }
    }

    [Test,Timeout(1800000)]
    public void PassengerClothing() {
        const string folder=Folder+"/clothing";
        Directory.CreateDirectory(folder);
        bool full=File.Exists(Folder+"/ClothingCatalogue");
        var entries=UnityEditor.AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath).entries;
        Assert.AreEqual(440,entries.Length);
        var lines=new System.Collections.Generic.List<string>();
        var names=new[]{"Lin","Jun","Haru","Yui"};
        for(int i=0;i<4;i++) {
            var recipes=(string[])Invoke("PassengerRecipes",i);
            var eligible=entries.Where(e=>e.sex==(i is 1 or 2?"male":"female") &&
                (i<2?e.adultEligible:e.childEligible)).ToArray();
            CollectionAssert.AreEquivalent(eligible.Select(e=>e.recipe),recipes);
            Assert.AreEqual(220,recipes.Distinct().Count());
            var groups=eligible.GroupBy(e=>e.outfit).ToArray();
            Assert.AreEqual(20,groups.Length);
            for(int j=0;j<groups.Length;j++) {
                var group=groups[j].ToArray();
                Assert.AreEqual(11,group.Length);
                if(!full && j%4!=i) continue;
                var row=group[(3*j+5*i)%11];
                int cut=(7*j+i*3)%10;
                Invoke("SetRecipe",i,row.recipe);
                Invoke("SetHair",i,cut);
                Assert.AreEqual(row.recipe,Invoke("CurrentRecipe",i));
                var skin=(SkinnedMeshRenderer)Invoke("Skin",i);
                CheckShoulders(skin);
                var mesh=skin.sharedMesh;
                Assert.That(mesh.bounds.min.y,Is.EqualTo(0).Within(.003f));
                Assert.IsTrue(mesh.vertices.All(p=>float.IsFinite(p.sqrMagnitude)));
                Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f));
                Assert.IsTrue(mesh.uv.All(p=>p.x>0 && p.y>0 && p.x<1 && p.y<1));
                string id=names[i]+"-"+row.outfit;
                void Frame(string tag,string clip,float time,float angle) {
                    var image=(Texture2D)Invoke("Capture",clip,time,angle,i+1,false,624,1016);
                    try { File.WriteAllBytes($"{folder}/{id}-{tag}.png",image.EncodeToPNG()); }
                    finally { Object.DestroyImmediate(image); }
                }
                Frame("front","Walk",.065f,-13);
                Frame("rear","Wait",.24f,156);
                Frame("sit","Sit",.5f,69);
                if(row.accessoryType is "handbag" or "purse") {
                    var carry=Joint(i,row.accessorySide=="left"?"LeftCarry":"RightCarry");
                    Assert.Greater(Vector3.Dot(carry.up,Vector3.up),.99f);
                }
                if(row.garmentShape=="skirt") {
                    bool midi=row.outfit is "blouse-skirt" or "rose-slate-skirt";
                    float hem=Joint(i,midi?"Cloth7_0":"Cloth3_0").position.y;
                    float knee=Joint(i,"LeftLeg").position.y;
                    Assert.IsTrue(midi?hem<knee-.09f:hem>knee,row.recipe);
                }
                lines.Add($"{names[i]}\t{row.recipe}\t{cut+1:D2}");
            }
        }
        if(full) File.WriteAllLines(folder+"/clothing.tsv",lines);
    }

    [Test,Timeout(1800000)]
    public void StaffUniforms() {
        const string folder=Folder+"/staff";
        Directory.CreateDirectory(folder);
        bool full=File.Exists(Folder+"/StaffCatalogue");
        bool motion=File.Exists(Folder+"/StaffMotion");
        // A representative crew exercises seven distinct city palettes,
        // including a double-breasted coat, striped apron and hard hat.
        string[] crew={"guangzhou","shanghai","beijing","nanjing","chongqing","chengdu","xian"};
        string Name()=>(string)type.GetProperty("StaffName").GetValue(window);
        var ids=new System.Collections.Generic.List<string>();
        for(int city=0;city<StationCityStyles.CityIds.Length;city++) {
            string key=StationCityStyles.CityIds[city];
            Assert.AreEqual(key,StationStaffUniforms.NormalizeCity(key));
            foreach(StaffRole role in Enum.GetValues(typeof(StaffRole))) {
                bool featured=key==crew[(int)role];
                if(!full && !featured) continue;
                Invoke("SetStaff",city,role,0);
                string label=Name();
                Assert.That(label,Does.Match(@"^(Lin · F|Jun · M)(0[1-9]|10) "));
                var skin=(SkinnedMeshRenderer)Invoke("Skin",0);
                CheckShoulders(skin);
                var mesh=skin.sharedMesh;
                Assert.That(mesh.bounds.max.y,Is.InRange(1.61f,1.94f));
                Assert.That(mesh.bounds.min.y,Is.EqualTo(0).Within(.003f));
                Assert.IsTrue(mesh.vertices.All(p=>float.IsFinite(p.sqrMagnitude)));
                Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f));
                Assert.IsTrue(mesh.uv.All(p=>p.x>0 && p.y>0 && p.x<1 && p.y<1));
                string id=key+"-"+role;
                void Frame(string tag,string clip,float time,float angle,bool small=false) {
                    var image=(Texture2D)Invoke("Capture",clip,time,angle,1,false,small?384:672,small?628:1096);
                    try { File.WriteAllBytes($"{folder}/{id}-{tag}.png",image.EncodeToPNG()); }
                    finally { Object.DestroyImmediate(image); }
                }
                Frame("front","Walk",.065f,-16);
                Frame("rear","Wait",.24f,153);
                Frame("sit","Sit",.5f,63);
                if(featured && motion)
                    for(int f=0;f<112;f++) Frame($"turn{f:D3}","Walk",(f%28)/28f,360f*f/112-16,true);
                Assert.AreEqual(label,Name());
                ids.Add($"{key}\t{role}\t{label}");
            }
        }
        Assert.That(ids.Count,Is.EqualTo(full?crew.Length*StationCityStyles.CityIds.Length:crew.Length));
        Assert.IsTrue(ids.Any(id=>id.Contains("Jun · M")) && ids.Any(id=>id.Contains("Lin · F")));
        if(full) File.WriteAllLines(folder+"/staff.tsv",ids);
        File.WriteAllLines(folder+"/crew.txt",crew);
        Invoke("SetStaff",0,StaffRole.Security,0);
        Assert.AreEqual(ids[0].Split('\t')[2],Name());
        var initial=Name();
        for(int seed=1;seed<=8 && Name()==initial;seed++) Invoke("SetStaff",0,StaffRole.Security,seed);
        Assert.AreNotEqual(initial,Name());
    }

    [Test,Timeout(1200000)]
    public void Streetwear() {
        Directory.CreateDirectory(Folder);
        var seen=new System.Collections.Generic.HashSet<int>();
        foreach(var looks in new[]{new[]{1,2,8,7},new[]{4,3,10,9},new[]{6,5}}) {
            for(int i=0;i<looks.Length;i++) {
                int id=looks[i];
                if(!seen.Add(id)) continue;
                Invoke("SetLook",i,id);
                var skin=(SkinnedMeshRenderer)Invoke("Skin",i);
                CheckShoulders(skin);
                var mesh=skin.sharedMesh;
                Assert.That(mesh.bounds.min.y,Is.EqualTo(0).Within(.003f));
                Assert.IsTrue(mesh.vertices.All(p=>float.IsFinite(p.sqrMagnitude)));
                Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f));
                Assert.IsTrue(mesh.uv.All(p=>p.x>0 && p.y>0 && p.x<1 && p.y<1));
                void Frame(string tag,string clip,float phase,float angle,bool small=false) {
                    var image=(Texture2D)Invoke("Capture",clip,phase,angle,i+1,false,small?384:735,small?628:1200);
                    try { File.WriteAllBytes($"{Folder}/look-{id:D2}-{tag}.png",image.EncodeToPNG()); }
                    finally { Object.DestroyImmediate(image); }
                }
                Frame("walk","Walk",.065f,12);
                Frame("back","Wait",.24f,157);
                Frame("sit","Sit",.5f,68);
                Frame("side","Walk",.52f,90);
                if(File.Exists(Folder+"/LookMotion"))
                    for(int j=0;j<56;j++) Frame($"cycle{j:D2}","Walk",j/28f,12+50*Mathf.Pow(Mathf.Sin(Mathf.PI*j/56f),2),true);
                if((id is 1 or 3 or 4 or 7) && File.Exists(Folder+"/SeatMotion")) {
                    for(int j=0;j<144;j++) {
                        float time=j/24f;
                        Frame($"seat{j:D3}","Sit",(time<3?time:time+4)/10,68,true);
                    }
                }
                if(id is 1 or 4 or 7) {
                    // Scrubbing from another action must yield an identical
                    // cloth pose, including at the loop seam.
                    int last=id==7?3:7;
                    Vector3 Edge(float t) {
                        Invoke("Pose","Walk",t,i+1,0f,false);
                        return Joint(i,$"Cloth{last}_0").position;
                    }
                    var start=Edge(0);
                    var stride=Edge(.28f);
                    Assert.Greater((stride-start).magnitude,.01f);
                    Assert.Less((Edge(1)-start).magnitude,.002f);
                    Invoke("Pose","Sit",.5f,i+1,0f,true);
                    var knee=Joint(i,"LeftLeg").position;
                    if(id==7) {
                        Assert.Less(Joint(i,"Cloth3_0").position.z,knee.z,"Raincoat ends on lap");
                    } else {
                        var edge=Joint(i,"Cloth7_0").position;
                        var bend=Joint(i,"Cloth6_0").position;
                        Assert.Less(edge.y,knee.y-.13f,"Hem falls below the knee");
                        Assert.Less(Mathf.Abs(edge.z-bend.z),.035f,"Free edge hangs downward");
                    }
                    Assert.Less((Edge(.28f)-stride).magnitude,.0001f);
                }
            }
            if(File.Exists(Folder+"/ExportLooks")) RecordSkins(true,looks);
        }
        CollectionAssert.AreEquivalent(Enumerable.Range(1,10),seen);
    }

    [Test,Timeout(900000)]
    public void HairStyles() {
        string folder=Folder+"/cuts";
        Directory.CreateDirectory(folder);
        bool motion=File.Exists(Folder+"/CutMotion");
        var skins=Enumerable.Range(0,4).Select(i=>(SkinnedMeshRenderer)Invoke("Skin",i)).ToArray();
        var atlases=Enumerable.Range(0,4).Select(i=>Invoke("BaseAtlas",i)).ToArray();
        var names=Enumerable.Range(0,4).Select(i=>(string[])Invoke("HairOptions",i)).ToArray();
        CollectionAssert.AreEqual(names[0],names[3]);
        CollectionAssert.AreEqual(names[1],names[2]);
        Assert.AreEqual(20,names[0].Concat(names[1]).Distinct().Count());
        File.WriteAllLines(folder+"/names.txt",names[0].Concat(names[1]));
        var variants=skins.Select(_=>new System.Collections.Generic.HashSet<int>()).ToArray();
        for(int k=0;k<10;k++) {
            for(int i=0;i<4;i++) {
                Invoke("SetHair",i,k);
                Assert.AreSame(atlases[i],Invoke("BaseAtlas",i));
                var mesh=skins[i].sharedMesh;
                Assert.IsTrue(mesh.vertices.All(v=>float.IsFinite(v.sqrMagnitude)),names[i][k]);
                var signature=new HashCode();
                foreach(var v in mesh.vertices) signature.Add(v);
                Assert.IsTrue(variants[i].Add(signature.ToHashCode()),"Repeated geometry "+names[i][k]);
                Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f));
            }
            void Render(string id,float yaw,float cycle=0,bool walking=false) {
                var image=(Texture2D)Invoke("CutFrame",yaw,cycle,walking);
                try { File.WriteAllBytes($"{folder}/{k}-{id}.png",image.EncodeToPNG()); }
                finally { Object.DestroyImmediate(image); }
            }
            Render("front",0);
            Render("angle",38);
            Render("back",168);
            Render("side",90);
            if(motion)
                for(int j=0;j<112;j++) Render($"{j:D3}",j*360f/112,j%28/28f,true);
        }
    }

    [Test,Timeout(420000)]
    public void HairReview() {
        Directory.CreateDirectory(Folder);
        void Render(string path,float angle,float cycle=0,bool walking=false) {
            var image=(Texture2D)Invoke("HairFrame",angle,cycle,walking);
            try {
                Assert.AreEqual(3*image.height,image.width);
                File.WriteAllBytes($"{Folder}/hair-{path}.png",image.EncodeToPNG());
            } finally { Object.DestroyImmediate(image); }
        }
        Render("front",0);
        Render("angle",36);
        Render("side",90);
        Render("back",175);
        if(File.Exists(Folder+"/HairMotion"))
            for(int i=0;i<168;i++) Render($"{i:D3}",i*360f/168,i%28/28f,true);
    }

    [Test,Timeout(2280000)] // Optional full catalogue capture renders 10,185 frames.
    public void BaseModels() {
        Directory.CreateDirectory(Folder);
        void Frame(string path,string clip,float phase,float angle,int who=0) {
            var frame=(Texture2D)Invoke("Capture",clip,phase,angle,who,false,who==0?1944:568,1080);
            try { File.WriteAllBytes($"{Folder}/bases-{path}.png",frame.EncodeToPNG()); }
            finally { Object.DestroyImmediate(frame); }
        }
        var expected=new[]{1.644f,1.776f,1.294f,1.246f};
        for(int i=0;i<4;i++) {
            CheckShoulders((SkinnedMeshRenderer)Invoke("Skin",i));
            var mesh=((SkinnedMeshRenderer)Invoke("Skin",i)).sharedMesh;
            Assert.That(mesh.bounds.max.y,Is.EqualTo(expected[i]).Within(.007f));
            Assert.That(mesh.bounds.min.y,Is.EqualTo(0).Within(.003f));
            Assert.IsTrue(mesh.vertices.All(p=>float.IsFinite(p.sqrMagnitude)));
            Assert.IsTrue(mesh.boneWeights.All(w=>Mathf.Abs(w.weight0+w.weight1+w.weight2+w.weight3-1)<.0001f));
            var atlas=(Texture2D)Invoke("BaseAtlas",i);
            Assert.AreEqual(4096,atlas.width);
            int count=0;
            float light=0;
            for(int y=0;y<atlas.height;y+=16)
                for(int x=0;x<atlas.width;x+=16) {
                    Color c=atlas.GetPixel(x,y);
                    if(Mathf.Abs(c.a-.5f)>.01f) continue;
                    count++;
                    light+=c.grayscale;
                }
            Assert.Greater(count,500);
            Assert.Less(light/count,.19f,"default hair must be black");
        }
        Frame("idle","Idle",.38f,18);
        Frame("front","Wait",0,0);
        Frame("back","Wait",0,180);
        Frame("side","Walk",.05f,90);
        Frame("walk","Walk",.07f,27);
        for(int i=0;i<4;i++) Frame("person"+i,"Wait",.32f,15,i+1);
        type.GetProperty("StationProps").SetValue(window,true);
        for(int i=0;i<4;i++) {
            Frame("seat"+i,"Sit",.5f,55,i+1);
            foreach(string side in new[]{"Left","Right"}) {
                Assert.Greater(Joint(i,side+"Leg").position.y,.52f,"knee clears bench");
                if(i>=2) Assert.Greater(Joint(i,side+"Foot").position.y,.15f,"child feet hang above floor");
            }
        }
        type.GetProperty("StationProps").SetValue(window,false);
        CheckContacts(4);
        VerifyBaseCrowd();
        if(File.Exists(Folder+"/RecordCatalogue") || File.Exists(Folder+"/RecordPilot"))
            Invoke("RecordCatalogue",Folder,!File.Exists(Folder+"/RecordCatalogue"));
        if(File.Exists(Folder+"/ExportBases")) {
            RecordSkins(true);
            for(int j=0;j<56;j++) Frame($"cycle{j:D2}","Walk",j/56f,22);
        }
    }

    // Measure the rendered surfaces at the heel and centre of each palm.
    // The solver's target alone cannot detect a wardrobe gap or penetration.
    void CheckContacts(int count) {
        var names=(string[])type.GetProperty("ClipNames").GetValue(window);
        foreach(var name in names.Where(n=>n.StartsWith("Escalator"))) {
            string side=name.EndsWith("_Left") || name=="EscalatorLeft"?"Left":"Right";
            for(int frame=0;frame<=92;frame++) {
                Invoke("Pose",name,frame/92f,0,0f,false);
                for(int i=0;i<count;i++) {
                    var wrist=Joint(i,side+"Wrist");
                    var forearm=wrist.position-Joint(i,side+"Forearm").position;
                    var hand=(Joint(i,side+"Index").position+Joint(i,side+"Little").position)*.5f-wrist.position;
                    float bend=Vector3.Angle(forearm,hand);
                    Assert.Less(bend,30,$"{name} body {i} frame {frame} wrist");
                }
            }
        }
        Invoke("Pose","Sit",.5f,0,0f,false);
        var mesh=new Mesh {indexFormat=UnityEngine.Rendering.IndexFormat.UInt32};
        try {
            for(int i=0;i<count;i++) {
                var skin=(SkinnedMeshRenderer)Invoke("Skin",i);
                skin.BakeMesh(mesh);
                var vertices=mesh.vertices;
                var triangles=skin.sharedMesh.triangles;
                var weights=skin.sharedMesh.boneWeights;
                var bones=skin.bones.Select(b=>b.name).ToArray();
                foreach(string side in new[]{"Left","Right"}) {
                    var cap=Joint(i,side+"Kneecap");
                    var thigh=Joint(i,side+"Thigh");
                    var shin=Joint(i,side+"Leg");
                    Assert.Less(Quaternion.Angle(cap.rotation,Quaternion.Slerp(thigh.rotation,shin.rotation,.5f)),.1f);
                    var wrist=Joint(i,side+"Wrist");
                    var centre=Vector3.Lerp(wrist.position,Joint(i,side+"Middle").position,.62f);
                    var ray=skin.transform.InverseTransformPoint(centre);
                    float palm=float.PositiveInfinity,cloth=float.NegativeInfinity;
                    for(int j=0;j<triangles.Length;j+=3) {
                        int v=triangles[j];
                        Vector3 a=vertices[v],b=vertices[triangles[j+1]],c=vertices[triangles[j+2]];
                        if(ray.x<Mathf.Min(a.x,Mathf.Min(b.x,c.x)) || ray.x>Mathf.Max(a.x,Mathf.Max(b.x,c.x))) continue;
                        Vector3 d=ray-a;
                        b-=a;c-=a;
                        float det=b.x*c.z-b.z*c.x;
                        if(Mathf.Abs(det)<1e-10f) continue;
                        float u=(d.x*c.z-d.z*c.x)/det,w=(d.z*b.x-d.x*b.z)/det;
                        if(u<0 || w<0 || u+w>1) continue;
                        float y=a.y+b.y*u+c.y*w;
                        string joint=bones[weights[v].boneIndex0];
                        if(joint==side+"Wrist") palm=Mathf.Min(y,palm);
                        if(joint==side+"Thigh" || joint==side+"Lap" || joint.StartsWith("Pleat") || joint.StartsWith("Hem"))
                            cloth=Mathf.Max(y,cloth);
                    }
                    float gap=(palm-cloth)*1000;
                    TestContext.WriteLine($"Body {i} {side} palm to fabric {gap:F2} mm");
                    Assert.That(gap,Is.InRange(-12f,12f),$"Body {i} {side} palm gap in mm");
                }
            }
        } finally { Object.DestroyImmediate(mesh); }
    }

    void VerifyBaseCrowd() {
        bool Rare(int id)=>(bool)Invoke("RareHair",id);
        for(int group=0;group<100;group++)
            Assert.AreEqual(1,Enumerable.Range(group*20,20).Count(Rare));
        var catalogue=UnityEditor.AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath);
        var go=new GameObject("Base presentation test");
        try {
            var view=PassengerCrowdView.Build(go.transform,catalogue);
            for(int i=0;i<4;i++) {
                int id=Enumerable.Range(1,5000).First(n=>{
                    var look=PassengerAppearance.Look(catalogue,n);
                    return look.IsChild==(i>=2) && (look.Entry.sex=="male")==(i==1 || i==2) && Rare(n)==(i==1);
                });
                Invoke("BindStation",view,id);
                var pose=new PassengerPose {SimId=id,Visible=true,HasWalkWeight=true,WalkWeight=1,X=3,Y=4,Z=1};
                view.Render(new[]{pose},i+.5);
                Assert.IsTrue(view.TryGetActor(id,out var actor));
                Assert.AreEqual(id,type.GetProperty("LiveId").GetValue(window));
                var display=actor.Root.GetComponentsInChildren<MeshRenderer>()
                    .Single(r=>r.name.EndsWith(" · local study"));
                Assert.AreSame(Invoke("BaseAtlas",i),display.sharedMaterial.GetTexture("_Atlas"));
                var props=new MaterialPropertyBlock();
                display.GetPropertyBlock(props);
                Assert.AreEqual(Rare(id)?1:0,props.GetFloat("_RareHair"));
                Assert.That(display.transform.lossyScale.y,Is.InRange(.8f,1.2f));
            }
        } finally {
            Invoke("BindStation",null,-1);
            Object.DestroyImmediate(go);
        }
    }

    [Test]
    public void PresentedCrowdDrivesLin() {
        if(!(Texture2D)type.GetProperty("Atlas").GetValue(window)) Assert.Ignore("Private turnaround required.");
        var catalogue=UnityEditor.AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath);
        var go=new GameObject("Lin presentation test");
        try {
            var view=PassengerCrowdView.Build(go.transform,catalogue);
            int id=Enumerable.Range(1,500).First(n=>{
                var look=PassengerAppearance.Look(catalogue,n);
                return !look.IsChild && look.Entry.accessoryType!="purse" && look.Entry.accessoryType!="handbag"
                    && Math.Abs(look.Height-1)<.04 && Math.Abs(look.Width-1)<.06;
            });
            Invoke("BindStation",view,id);
            var pose=new PassengerPose {SimId=id,Visible=true,HasWalkWeight=true,WalkWeight=1,Heading=.4,X=3,Y=4,Z=1};
            double seconds=0;
            void Present(double advance=.5) {
                seconds+=advance;
                view.Render(new[]{pose},seconds);
                Assert.IsTrue(view.TryGetActor(id,out var actor));
                Assert.AreEqual(actor.ClipName,type.GetProperty("LiveClip").GetValue(window));
                Assert.IsTrue(actor.Skin.forceRenderingOff);
                Assert.AreEqual(id,type.GetProperty("LiveId").GetValue(window));
            }
            Present();
            view.TryGetActor(id,out var passenger);
            var display=passenger.Root.transform.Find("Lin · local study");
            Assert.IsNotNull(display);
            Assert.That(display.GetComponent<MeshFilter>().sharedMesh.vertexCount,Is.GreaterThan(10000));
            Assert.IsNotNull(display.GetComponent<MeshRenderer>().sharedMaterial.GetTexture("_Atlas"));
            var right=Joint(0,"RightWrist");
            var left=Joint(0,"LeftWrist");
            var hips=Joint(0,"Hips");
            pose.WalkWeight=0;
            Present();
            Assert.AreEqual("Idle",passenger.ClipName);
            foreach(PassengerActivity action in Enum.GetValues(typeof(PassengerActivity))) {
                pose.Activity=action;
                pose.WalkWeight=1;
                pose.ActivitySeconds=4.5;
                pose.PreferredHand=0;
                pose.RideSeconds=0;
                Present();
                Assert.AreEqual(PassengerAppearance.ClipName(action,passenger.Look.WalkProfile,
                    PassengerAppearance.ActionMode(id,passenger.Entry,action)),passenger.ClipName);
            }
            pose.Activity=PassengerActivity.Sit;
            pose.WalkWeight=0;
            float standing=hips.position.y;
            pose.ActivitySeconds=0;
            Present(.04);
            Assert.That(hips.position.y,Is.EqualTo(standing).Within(.0001),"Blend starts at previous pose");
            foreach(double elapsed in new[]{2.5,6,10,20,32,42.99,43.01,45}) {
                pose.ActivitySeconds=Metro.Sim.StationPassengerWalking.DwellTimeline(elapsed,45,Metro.Sim.StationPassengerActivity.Sit);
                Present(.25);
                if(elapsed<43.1) Assert.Less(hips.position.y,.65,"Dwell hold");
                else Assert.Greater(hips.position.y,.91,"Stand up");
            }
            foreach(var action in new[]{PassengerActivity.Card,PassengerActivity.Qr}) {
                pose.Activity=action;
                pose.WalkWeight=1;
                foreach(int hand in new[]{1,2}) {
                    pose.PreferredHand=hand;
                    pose.ActivitySeconds=.28;
                    pose.WalkDistance=1;
                    Present();
                    var wrist=hand==1?right:left;
                    Assert.Greater(wrist.position.y,.995f,passenger.ClipName);
                    Assert.Greater(Mathf.Abs(wrist.position.x),.27f,passenger.ClipName);
                    Vector3 ankle=Joint(0,"LeftFoot").position;
                    pose.WalkDistance+=.22;
                    Present(.18);
                    Assert.Greater(Vector3.Distance(ankle,Joint(0,"LeftFoot").position),.06f,"Gate gait");
                    pose.ActivitySeconds=1.92;
                    Present();
                    Assert.Less(wrist.position.z,.19f,"Tap released");
                }
            }
            pose.PreferredHand=0;
            pose.RideSeconds=12;
            pose.WalkWeight=0;
            foreach(var action in new[]{PassengerActivity.Escalator,PassengerActivity.EscalatorLeft}) {
                pose.Activity=action;
                for(int band=0;band<4;band++) {
                    var wrist=action==PassengerActivity.Escalator?right:left;
                    pose.RailVariant=band;
                    pose.RideProgress=0;
                    Present();
                    float start=wrist.position.y;
                    pose.RideProgress=.5;
                    Present();
                    Assert.Greater(wrist.position.y,start+.16f,passenger.ClipName);
                    Assert.That(Mathf.Abs(wrist.position.x*passenger.Scale.x),Is.EqualTo(band%2==0?.334f:.467f).Within(.02f));
                    Vector3 held=wrist.position;
                    Present(0);
                    Assert.Less((wrist.position-held).magnitude,.00001f,"Paused");
                    pose.RideProgress=1;
                    Present();
                    Assert.Less(wrist.position.y,start+.05f,"Rail released");
                }
            }
            view.Render(Array.Empty<PassengerPose>(),seconds);
            Assert.IsFalse(passenger.Skin.forceRenderingOff);
            Assert.IsTrue(display==null);
            Present();
            Invoke("BindStation",null,-1);
            Assert.IsFalse(passenger.Skin.forceRenderingOff);
        } finally {
            Invoke("BindStation",null,-1);
            Object.DestroyImmediate(go);
        }
    }

    [Test]
    public void StationActions() {
        if(!(Texture2D)type.GetProperty("Atlas").GetValue(window)) Assert.Ignore("Private turnaround required.");
        Directory.CreateDirectory(Folder);
        var names=(string[])type.GetProperty("ClipNames").GetValue(window);
        var skin=(SkinnedMeshRenderer)Invoke("Skin",0);
        var bones=skin.bones;
        var soles=new[]{Joint(0,"LeftFoot"),Joint(0,"RightFoot")};
        var hand=Joint(0,"RightWrist");
        var hips=Joint(0,"Hips");
        void Frame(string name,float time,int yaw,int set=0) {
            var frame=(Texture2D)Invoke("Capture",name,time,(float)yaw,1,false,416,656);
            try { File.WriteAllBytes($"{Folder}/action-{set}-{name}-{yaw}.png",frame.EncodeToPNG()); }
            finally { Object.DestroyImmediate(frame); }
        }
        type.GetProperty("HandDetail").SetValue(window,true);
        Frame("EscalatorLeft_Left",20.5f/23,40,10);
        Frame("Escalator_Right",2.5f/23,-75,10);
        Frame("Sit",.5f,75,10);
        type.GetProperty("HandDetail").SetValue(window,false);
        CheckContacts(1);
        Frame("Sit",.5f,90);
        Frame("Sit",.5f,28);
        Frame("Sit",.18f,64);
        Frame("Sit",.5f,145);
        Frame("Ticket_Left",.46f,35);
        Frame("Escalator_Right",2.5f/23,-48);
        Frame("EscalatorLeft_Left",20.5f/23,55);
        Frame("Wash",.44f,58);
        Frame("Card_Right",.136f,-35);
        Frame("Wait",.55f,15);
        type.GetProperty("StationProps").SetValue(window,true);
        Frame("Sit",.5f,68,9);
        Frame("Sit",.5f,-45,9);
        Frame("Escalator_Right",2.5f/23,153,9);
        Frame("EscalatorLeft_Left",14.5f/23,-26,9);
        Frame("Card_Right",.135f,32,9);
        if(File.Exists(Folder+"/StationMotion")) {
            // A compact contact reel. Shorten only the seated hold and
            // keep the handrail timeline inside one six-frame band.
            void Take(int index,string name,float phase,float yaw) {
                var shot=(Texture2D)Invoke("Capture",name,phase,yaw,1,false,576,832);
                try { File.WriteAllBytes($"{Folder}/station{index:D3}.png",shot.EncodeToPNG()); }
                finally { Object.DestroyImmediate(shot); }
            }
            for(int f=0;f<144;f++) {
                float t=f/24f;
                Take(f,"Sit",t<3?t/10:(t+4)/10,64);
                Take(144+f,"EscalatorLeft_Left",(float)PassengerAppearance.RailTimeline(t,6,2)/10,-20);
                if(f<48) Take(288+f,"Card_Right",t/2,30);
            }
        }
        type.GetProperty("StationProps").SetValue(window,false);
        for(int outfit=0;outfit<9;outfit++) {
            Invoke("Dress",outfit/3,outfit%3,1f);
            if(outfit!=0) Frame("Sit",.5f,65,outfit);
            foreach(string name in names) {
                for(int i=0;i<=23;i++) {
                    Invoke("Pose",name,i/23f,1,0f,false);
                    foreach(var b in bones)
                        if(!float.IsFinite(b.position.sqrMagnitude)) Assert.Fail($"{name} {i} {b.name}");
                    if(name=="Sit" || name=="Toilet") {
                        if(i>=6 && i<=18) {
                            Assert.That(hips.position.y,Is.EqualTo(name=="Sit"?.599f:.539f).Within(.002f));
                            Assert.Greater(hand.position.z-hips.position.z,.18f);
                            foreach(var foot in soles) Assert.That(foot.position.y,Is.InRange(.07f,.09f));
                        }
                        if(i==0||i==23) Assert.Greater(hips.position.y,.91f,"Returned to standing");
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
