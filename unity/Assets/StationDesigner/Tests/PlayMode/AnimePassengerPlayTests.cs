#if UNITY_EDITOR
using System.Collections;
using System.Linq;
using Metro.App.Views;
using Metro.Sim;
using Metro.View;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;
using UnityEngine.TestTools;

public sealed class AnimePassengerPlayTests {
    [UnityTest]
    public IEnumerator BaseModelsFollowStationActivities() {
        var catalogue=AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath);
        if(!catalogue) Assert.Ignore("Internal passenger catalogue required.");
        var type=TypeCache.GetTypesDerivedFrom<EditorWindow>().First(t=>t.FullName=="Metro.Editor.AnimePassengerStudy");
        var study=ScriptableObject.CreateInstance(type);
        var root=new GameObject("Base passenger study");
        try {
            type.GetMethod("UseBases").Invoke(study,new object[]{true});
            Assert.IsTrue((bool)type.GetMethod("Setup").Invoke(study,null));
            var camera=new GameObject("Base review camera").AddComponent<Camera>();
            camera.transform.SetParent(root.transform,false);
            camera.transform.position=new Vector3(0,1,-5);
            camera.enabled=false;
            var view=PassengerCrowdView.Build(root.transform,catalogue);
            view.FrustumCameraOverride=camera;
            double time=0;
            foreach(var (name,child,sex) in new[]{("Jun",false,"male"),("Haru",true,"male"),
                                                ("Yui",true,"female"),("Lin",false,"female")}) {
                int id=Enumerable.Range(1,2000).First(n=>{
                    var look=PassengerAppearance.Look(catalogue,n);
                    return look.IsChild==child && look.Entry.sex==sex;
                });
                type.GetMethod("BindStation").Invoke(study,new object[]{view,id});
                var frame=new StationPassengerFrame {SimId=id,Visible=true,Heading=1.57,WalkWeight=1};
                foreach(var action in new[]{StationPassengerActivity.Walk,StationPassengerActivity.Card,
                        StationPassengerActivity.EscalatorLeft,StationPassengerActivity.Sit}) {
                    frame.Activity=action;
                    frame.ActivitySeconds=action==StationPassengerActivity.Card?.28:5;
                    frame.RideSeconds=12;
                    frame.RideProgress=.5;
                    frame.WalkDistance+=.18;
                    view.Render(new[]{SessionPassengerFeed.Map(frame)},time+=.5);
                    Assert.IsTrue(view.TryGetActor(id,out var actor));
                    var renderer=actor.Root.GetComponentsInChildren<MeshRenderer>()
                        .Single(r=>r.name.EndsWith(" · local study"));
                    StringAssert.StartsWith(name,renderer.name);
                    Assert.IsTrue(actor.Skin.forceRenderingOff);
                    Assert.AreEqual(actor.ClipName,type.GetProperty("LiveClip").GetValue(study));
                    var mesh=renderer.GetComponent<MeshFilter>().sharedMesh;
                    Assert.That(mesh.bounds.size.y,Is.InRange(.75f,2.1f),name+" pose "+action);
                    Assert.That(renderer.bounds.size.y,Is.InRange(.70f,2.2f),name+" culling "+action);
                    if(action==StationPassengerActivity.Walk) {
                        type.GetMethod("UsePassengerOutfit").Invoke(study,null);
                        int index=child?(sex=="male"?2:3):(sex=="male"?1:0);
                        Assert.AreEqual(actor.Look.Recipe,type.GetMethod("CurrentRecipe").Invoke(study,new object[]{index}));
                    }
                    yield return null;
                }
                type.GetMethod("BindStation").Invoke(study,new object[]{null,-1});
                view.TryGetActor(id,out var last);
                Assert.IsFalse(last.Skin.forceRenderingOff);
            }
        } finally {
            Object.DestroyImmediate(study);
            Object.DestroyImmediate(root);
        }
    }

    [UnityTest]
    public IEnumerator LocalStudyFollowsPresentedPassengerAndReleasesSkin() {
        var catalogue=AssetDatabase.LoadAssetAtPath<PassengerCatalogue>(PassengerCatalogue.AssetPath);
        if(!catalogue) Assert.Ignore("Internal passenger catalogue required.");
        var type=TypeCache.GetTypesDerivedFrom<EditorWindow>().First(t=>t.FullName=="Metro.Editor.AnimePassengerStudy");
        var study=ScriptableObject.CreateInstance(type);
        var root=new GameObject("Passenger study");
        try {
            if(!(bool)type.GetMethod("Setup").Invoke(study,null) || !(Texture2D)type.GetProperty("Atlas").GetValue(study))
                Assert.Ignore("Fitted passenger required.");
            var camera=new GameObject("Passenger review camera").AddComponent<Camera>();
            camera.transform.SetParent(root.transform,false);
            camera.transform.position=new Vector3(0,1,-5);
            camera.enabled=false;
            var view=PassengerCrowdView.Build(root.transform,catalogue);
            view.FrustumCameraOverride=camera;
            int id=Enumerable.Range(1,100).First(i=>!PassengerAppearance.Look(catalogue,i).IsChild);
            type.GetMethod("BindStation").Invoke(study,new object[]{view,id});
            var frame=new StationPassengerFrame {SimId=id,Visible=true,Heading=1.57,WalkWeight=1};
            double time=0;
            foreach(var action in new[]{StationPassengerActivity.Walk,StationPassengerActivity.Card,
                    StationPassengerActivity.EscalatorLeft,StationPassengerActivity.Sit,StationPassengerActivity.Walk}) {
                frame.Activity=action;
                frame.ActivitySeconds=action==StationPassengerActivity.Card?.28:5;
                frame.RideSeconds=12;
                frame.RideProgress=.5;
                frame.WalkDistance+=.18;
                frame.X+=.12;
                view.Render(new[]{SessionPassengerFeed.Map(frame)},time+=.3);
                Assert.IsTrue(view.TryGetActor(id,out var actor));
                Assert.IsTrue(actor.Skin.forceRenderingOff);
                var display=actor.Root.transform.Find("Lin · local study");
                Assert.IsNotNull(display);
                var mesh=display.GetComponent<MeshFilter>().sharedMesh;
                Assert.That(mesh.bounds.size.y,Is.InRange(1.1f,1.8f));
                Assert.AreEqual(actor.ClipName,type.GetProperty("LiveClip").GetValue(study));
                Assert.Less((display.position-actor.Position).sqrMagnitude,.00001f);
                yield return null;
            }
            Object.DestroyImmediate(study);
            view.TryGetActor(id,out var last);
            Assert.IsFalse(last.Skin.forceRenderingOff);
            Assert.IsNull(last.Root.transform.Find("Lin · local study"));
        } finally {
            if(study) Object.DestroyImmediate(study);
            Object.DestroyImmediate(root);
        }
    }
}
#endif
