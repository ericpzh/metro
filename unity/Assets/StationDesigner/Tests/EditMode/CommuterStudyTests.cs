using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;

public class CommuterStudyTests {
    [Test]
    public void WalkChangesPose() {
        var type = System.AppDomain.CurrentDomain.GetAssemblies().Select(a=>a.GetType("Metro.Editor.CommuterStudy")).First(t=>t!=null);
        var window = ScriptableObject.CreateInstance(type);
        try {
            if (!(bool)type.GetMethod("Setup").Invoke(window,null)) Assert.Ignore("Local catalogue required");
            byte[] Frame(float time,float angle=15) {
                var texture = (Texture2D)type.GetMethod("Capture").Invoke(window,new object[]{2,time,angle});
                try {
                    var bytes = texture.EncodeToPNG();
                    File.WriteAllBytes("Library/Commuters"+Mathf.RoundToInt(time*100)+".png",bytes);
                    return bytes;
                } finally { Object.DestroyImmediate(texture); }
            }
            if (File.Exists("Library/RecordTrench")) {
                Directory.CreateDirectory("Library/TrenchWalk");
                for(int view=0;view<2;view++)
                for(int i=0;i<28;i++) {
                    var frame=(Texture2D)type.GetMethod("Capture").Invoke(window,new object[]{2,i/28f,view==0?4f:-74f});
                    try { File.WriteAllBytes($"Library/TrenchWalk/{view}-{i:D2}.png",frame.EncodeToPNG()); }
                    finally { Object.DestroyImmediate(frame); }
                }
            }
            Frame(.25f,155);
            Frame(0,4);
            Frame(.15f,90);
            var planted=Ankle();
            Frame(.35f,90);
            Assert.That(Ankle().z-planted.z,Is.EqualTo(-.1934f).Within(.008f));
            Assert.That(Ankle().y,Is.EqualTo(.079f).Within(.006f));
            Frame(.65f,-55);
            Vector3 Ankle() => (Vector3)type.GetProperty("LeftAnkle").GetValue(window);
            var first=Frame(.45f);
            var ankle=Ankle();
            Assert.IsFalse(first.SequenceEqual(Frame(.95f)));
            Assert.Greater(Vector3.Distance(ankle,Ankle()),.1f);
        } finally { Object.DestroyImmediate(window); }
    }
}
