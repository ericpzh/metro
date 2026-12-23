using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using UnityEngine;

/// <summary>
/// Proof for the Unity-authored elevator: its furnishings (granite floor, stickers, hall
/// station, hoistway machinery) for both finishes, and the secondary animation (the
/// counterweight, ropes, sheave, arrows and floor displays) driven from the car's height.
/// </summary>
public class LiftDetailTests {
    const string ZooPath = "Assets/StationDesigner/Zoo/ZooSave.json";

    static readonly List<GameObject> Parents = new List<GameObject>();
    static readonly List<VerticalModuleView> Built = new List<VerticalModuleView>();

    [TearDown]
    public void TearDown() {
        for (int i = 0; i < Built.Count; i++) Built[i]?.Dispose();
        Built.Clear();
        for (int i = 0; i < Parents.Count; i++) if (Parents[i]) UnityEngine.Object.DestroyImmediate(Parents[i]);
        Parents.Clear();
    }

    static JObject Zoo() => JObject.Parse(File.ReadAllText(ZooPath));

    static JObject Module(JObject save, string id) =>
        save["static"]["modules"].Children<JObject>().First(module => (string)module["id"] == id);

    static Func<int, int, int, bool> SolidOf(JObject save) {
        var solids = new HashSet<string>(StringComparer.Ordinal);
        foreach (var cell in save["static"]["cells"].Children<JObject>())
            if ((string)cell["fill"] == "solid") solids.Add((int)cell["x"] + "," + (int)cell["y"] + "," + (int)cell["z"]);
        return (x, y, z) => solids.Contains(x + "," + y + "," + z);
    }

    static VerticalModuleView BuildLift(string style) {
        var save = Zoo();
        var module = (JObject)Module(save, "lift-15").DeepClone();
        ((JObject)module["cfg"])["style"] = style;
        module["id"] = "lift-" + style;
        var parent = new GameObject("lift detail test");
        Parents.Add(parent);
        var request = VerticalModuleRequest.FromFacts(ModuleFactsReader.Read(module), null, "lift", SolidOf(save));
        Assert.IsTrue(VerticalModuleViews.TryBuild(request, parent.transform, out var view), "lift builds: " + style);
        Built.Add(view);
        return view;
    }

    static List<Transform> All(VerticalModuleView view) => view.Root.GetComponentsInChildren<Transform>(true).ToList();

    static List<Transform> Named(VerticalModuleView view, string name) => All(view).Where(t => t.name == name).ToList();

    [Test]
    public void FloorNamesCountUpFromGradeAndDownFromB1() {
        CollectionAssert.AreEqual(new[] { "1", "2", "3" }, LiftArt.FloorLabels(new[] { 0, 5, 10 }));
        CollectionAssert.AreEqual(new[] { "B2", "B1" }, LiftArt.FloorLabels(new[] { -20, -15 }));
        CollectionAssert.AreEqual(new[] { "B2", "B1", "1", "2" }, LiftArt.FloorLabels(new[] { -10, -5, 0, 5 }));
    }

    [Test]
    public void LiftAtlasLoadsBakedHighResolutionChineseSignageAndRoundButtons() {
        var atlas = LiftArt.Atlas();
        Assert.IsNotNull(atlas, "lift atlas texture loads from Resources/LiftArt/lift-atlas");
        Assert.AreEqual(2048, atlas.width, "baked lift atlas is 2048 px wide");
        Assert.AreEqual(2048, atlas.height, "baked lift atlas is 2048 px tall");
        var plate = LiftArt.Plate("1");
        var button = LiftArt.Button("1");
        Assert.AreNotEqual(plate.Y, button.Y, "round floor buttons use dedicated cells separate from square header plates");
        Assert.GreaterOrEqual(button.Y, 768, "round button row lives in the lower atlas band");

        // Cabin hand-pinch stickers and interior/exterior push buttons emit 24-segment circular discs.
        var view = BuildLift("glass");
        var cabinSticker = Named(view, "lift-door-leaf-sticker")
            .FirstOrDefault(t => t.parent && t.parent.parent && t.parent.parent.name.StartsWith("cabin-door", StringComparison.Ordinal));
        Assert.IsNotNull(cabinSticker, "cabin door wears a round hand-pinch sticker");
        var stickerMesh = cabinSticker.GetComponent<MeshFilter>().sharedMesh;
        Assert.AreEqual(24 * 3, stickerMesh.triangles.Length, "cabin door sticker is a 24-segment circular disc");

        var cabinDecals = view.Root.GetComponentsInChildren<MeshFilter>(true).FirstOrDefault(f => f.name == "cabin-decals");
        Assert.IsNotNull(cabinDecals, "cabin emits decal geometry for plates and round buttons");
        // Main COP (capacity + inspection = 4 tris) + >= 7 round buttons (floor keys + open + close + bell + accessible keys) * 24 tris.
        Assert.GreaterOrEqual(cabinDecals.sharedMesh.triangles.Length / 3, 24 * 7,
            "cabin operating panels emit 24-segment circular discs for every push button");
    }

    [Test]
    public void TheCarFloorIsAGraniteTextureAndNoStickerCarriesTheRemovedSign() {
        foreach (var style in new[] { "glass", "steel" }) {
            var view = BuildLift(style);
            var floor = view.Root.GetComponentsInChildren<MeshRenderer>(true).FirstOrDefault(r => r.name == "cabin-floor");
            Assert.IsNotNull(floor, style + ": the car has its own floor mesh");
            var texture = floor.sharedMaterial.GetTexture("_BaseMap") as Texture2D;
            Assert.IsNotNull(texture, style + ": the floor is textured");
            Assert.AreEqual(512, texture.width, style + ": a fine 512 px granite print");
            Assert.IsFalse(All(view).Any(t => t.name.IndexOf("sign", StringComparison.OrdinalIgnoreCase) >= 0 && t.name != "lift-door-leaf-sticker"),
                style + ": there is no overhead sign object");
        }
    }

    [Test]
    public void BothFinishesCarryTheSharedHoistwayKitStickersAndHallStation() {
        foreach (var style in new[] { "glass", "steel" }) {
            var view = BuildLift(style);
            Assert.AreEqual(1, Named(view, "lift-counterweight").Count, style + ": counterweight");
            Assert.AreEqual(1, Named(view, "lift-sheave").Count, style + ": traction sheave");
            Assert.AreEqual(4, Named(view, "lift-rope").Count, style + ": two car and two counterweight ropes");
            Assert.Greater(Named(view, "lift-display").Count, 2, style + ": hall and car position indicators");
            Assert.Greater(Named(view, "lift-arrow").Count, 4, style + ": travel arrows");
            Assert.Greater(Named(view, "lift-door-leaf-sticker").Count, 8, style + ": every door leaf wears its warning sticker");
            Assert.IsTrue(view.Root.GetComponentsInChildren<MeshRenderer>(true).Any(r => r.name == "shaft-decals"), style + ": side-wall stickers");
        }
        // Glazed leaves carry a stainless frame; a steel landing leaf is a solid brushed panel.
        Assert.Greater(Named(BuildLift("glass"), "lift-door-leaf-frame").Count, 0, "glass leaves are framed");
        var steel = BuildLift("steel");
        Assert.AreEqual(0, Named(steel, "lift-door-leaf-frame").Count, "solid steel leaves need no glazing frame");
    }

    [Test]
    public void TheCounterweightRopesAndIndicatorsFollowTheCar() {
        var view = BuildLift("glass");
        var counterweight = Named(view, "lift-counterweight")[0];
        var ropes = Named(view, "lift-rope");
        var cabinDisplay = Named(view, "lift-display").Select(t => t.GetComponent<MeshFilter>().sharedMesh).ToList();
        view.Apply(ModuleMotionState.Lift(view.ModuleId, 0f, 0f));
        float lowCounterweight = counterweight.localPosition.y;
        var lowScales = ropes.Select(r => r.localScale.y).ToArray();
        var lowUv = cabinDisplay.Select(m => m.uv[0]).ToArray();

        // Travel up to the second level over a few snapshots: the counterweight comes down by
        // exactly the distance the car rises (1:1 roping), the car ropes shorten and the
        // counterweight ropes lengthen.
        view.Apply(ModuleMotionState.Lift(view.ModuleId, 1f / 9f, 0f));
        view.Apply(ModuleMotionState.Lift(view.ModuleId, 3f / 9f, 0f));
        view.Apply(ModuleMotionState.Lift(view.ModuleId, 5f / 9f, 0f));
        Assert.AreEqual(lowCounterweight - 5f, counterweight.localPosition.y, 1e-3f, "the counterweight runs opposite the car");
        var highScales = ropes.Select(r => r.localScale.y).ToArray();
        bool carRopesShorter = false, counterweightRopesLonger = false;
        for (int i = 0; i < ropes.Count; i++) {
            if (highScales[i] < lowScales[i] - 1f) carRopesShorter = true;
            if (highScales[i] > lowScales[i] + 1f) counterweightRopesLonger = true;
        }
        Assert.IsTrue(carRopesShorter && counterweightRopesLonger, "the ropes pay out over the sheave");
        Assert.IsTrue(Named(view, "lift-arrow").Any(t => t.gameObject.activeSelf), "an arrow lights while the car travels");
        CollectionAssert.AreNotEqual(lowUv, cabinDisplay.Select(m => m.uv[0]).ToArray(), "the displays show the new floor");
    }

    [Test]
    public void TheSheaveTurnsWithTheCar() {
        var view = BuildLift("steel");
        var sheave = Named(view, "lift-sheave")[0];
        view.Apply(ModuleMotionState.Lift(view.ModuleId, 0f, 0f));
        var before = sheave.localRotation;
        view.Apply(ModuleMotionState.Lift(view.ModuleId, .5f, 0f));
        Assert.Greater(Quaternion.Angle(before, sheave.localRotation), 1f, "the sheave rotates as the car rises");
    }

    [Test]
    public void SteelShaftWallsStopBelowRoofCapWithoutTopZFighting() {
        var view = BuildLift("steel");
        var filters = view.Root.GetComponentsInChildren<MeshFilter>(true).ToList();
        var darkShell = filters.First(f => f.name == "guides").sharedMesh;
        var panel2x1 = filters.FirstOrDefault(f => f.name == "shaft-panels-2x1");
        var panel1x1 = filters.FirstOrDefault(f => f.name == "shaft-panels-1x1");
        Assert.IsNotNull(panel2x1, "steel lift emits modular 1x2 brushed cladding panels");
        Assert.IsNotNull(panel1x1, "steel lift emits modular 1x1 brushed cladding panels");
        var tex2x1 = panel2x1.GetComponent<MeshRenderer>().sharedMaterial.GetTexture("_BaseMap") as Texture2D;
        var tex1x1 = panel1x1.GetComponent<MeshRenderer>().sharedMaterial.GetTexture("_BaseMap") as Texture2D;
        Assert.IsNotNull(tex2x1);
        Assert.IsNotNull(tex1x1);
        Assert.AreEqual(512, tex2x1.width, "1x2 panel texture is 512x256");
        Assert.AreEqual(256, tex2x1.height, "1x2 panel texture is 512x256");
        Assert.AreEqual(256, tex1x1.width, "1x1 panel texture is 256x256");
        Assert.AreEqual(256, tex1x1.height, "1x1 panel texture is 256x256");

        float topY = darkShell.bounds.max.y;
        Assert.AreEqual(9f, topY, 1e-3f, "roof cap still lands on the authored shaft height");
        var steelPortal = filters.First(f => f.name == "shaft").sharedMesh;
        Assert.LessOrEqual(steelPortal.bounds.max.y, topY - .13f,
            "portal and corner trim never reach the roof cap plane");

        // On z = height, only the 4 non-overlapping dark coping bars (16 upward verts) lie on the rim
        // and the roof 1x2 + 1x1 panels sit strictly inside the [-0.87, +0.87] coping opening.
        var dVerts = darkShell.vertices;
        var dNorms = darkShell.normals;
        int rimTopVerts = 0;
        for (int i = 0; i < dVerts.Length; i++) {
            if (Mathf.Abs(dVerts[i].y - topY) < 1e-4f && dNorms[i].y > .5f) {
                rimTopVerts++;
                Assert.IsTrue(Mathf.Abs(dVerts[i].x) >= .869f || Mathf.Abs(dVerts[i].z) >= .869f,
                    "dark top-cap coping rim stays outside the inner roof panel bay");
            }
        }
        Assert.AreEqual(16, rimTopVerts, "four non-overlapping coping rim bars form the outer roof border");

        int roofPanelTopVerts = 0;
        foreach (var mf in new[] { panel2x1, panel1x1 }) {
            var mesh = mf.sharedMesh;
            var verts = mesh.vertices;
            var norms = mesh.normals;
            var uvs = mesh.uv;
            for (int i = 0; i < verts.Length; i++) {
                Assert.GreaterOrEqual(uvs[i].x, -1e-5f);
                Assert.LessOrEqual(uvs[i].x, 1f + 1e-5f);
                Assert.GreaterOrEqual(uvs[i].y, -1e-5f);
                Assert.LessOrEqual(uvs[i].y, 1f + 1e-5f);
                if (Mathf.Abs(verts[i].y - topY) < 1e-4f && norms[i].y > .5f) {
                    roofPanelTopVerts++;
                    Assert.Less(Mathf.Abs(verts[i].x), .87f, "roof panel clears coping rim in x");
                    Assert.Less(Mathf.Abs(verts[i].z), .87f, "roof panel clears coping rim in y");
                }
            }
        }
        Assert.AreEqual(18, roofPanelTopVerts, "2x2 steel roof is pieced out into 1x2 + two 1x1 panels (3 quads = 6 tris = 18 top verts)");
    }

    [Test]
    public void ElevatorBulbLightsDoNotCastAGreenLightOntoTheDoor() {
        var save = Zoo();
        var lift = (JObject)Module(save, "lift-15").DeepClone();
        ((JObject)lift["cfg"])["style"] = "steel";
        var station = (JObject)save["static"];
        station["cells"] = new JArray();
        station["roads"] = new JArray();
        station["lines"] = new JArray();
        station["modules"] = new JArray { lift };
        var read = StationDocumentReader.Read(save.ToString(Formatting.None), StationSource.None);
        var camGo = new GameObject("lift bulb test cam", typeof(Camera));
        try {
            var cam = camGo.GetComponent<Camera>();
            cam.transform.position = new Vector3((int)lift["x"] + 1f, -18f, (int)lift["y"] - 3f);
            cam.transform.LookAt(new Vector3((int)lift["x"] + 1f, -18f, (int)lift["y"] + 1f));
            using var reflections = new StationFixtureReflections();
            reflections.Sync(read.Index, -20, visible: true, overrideCamera: cam);
            Assert.AreEqual(1, reflections.LastBulbEmitterCount, "only the warm overhead cabin light should be emitted");
            var lights = Resources.FindObjectsOfTypeAll<Light>()
                .Where(l => l.enabled && l.type == LightType.Point && l.transform.parent?.name == "StationBulbLightPool")
                .ToList();
            Assert.AreEqual(1, lights.Count);
            Assert.Greater(lights[0].color.r, lights[0].color.g, "the cabin light is warm white, not green");
        } finally {
            UnityEngine.Object.DestroyImmediate(camGo);
        }
    }
}
