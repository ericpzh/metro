using System.Linq;
using Metro.App;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using NUnit.Framework;
using UnityEditor;
using UnityEngine;

public class StationTreeVariantTests {
    const string CataloguePath = "Assets/StationDesigner/Generated/RuntimeCatalogue.asset";

    static readonly (string PaletteId, string Variant, string PrefabName, float Height)[] Variants = {
        ("tree", "", "Tree.prefab", 4.5f),
        ("tree-ash-tall", "ash-tall", "TreeAshTall.prefab", 6.0f),
        ("tree-oak", "oak", "TreeOak.prefab", 5.2f),
        ("tree-camphor", "camphor", "TreeCamphor.prefab", 4.2f),
        ("tree-aspen", "aspen", "TreeAspen.prefab", 5.4f),
        ("tree-pine", "pine", "TreePine.prefab", 5.5f),
        ("tree-blossom", "blossom", "TreeBlossom.prefab", 4.3f),
        ("tree-maple", "maple", "TreeMaple.prefab", 4.8f),
        ("tree-bush", "bush", "TreeBush.prefab", 1.8f),
    };

    [Test]
    public void AllNineTreeVariantsResolveWithEmbeddedLeafTexturesAndExactPaletteRoundTrip() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(CataloguePath);
        Assert.IsNotNull(catalogue, "Missing RuntimeCatalogue.asset");
        var root = new GameObject("tree-variant-test");
        try {
            foreach (var item in Variants) {
                Assert.IsTrue(StationModuleFamilies.TryParse(item.PaletteId, "", 1, out var parsed), item.PaletteId);
                Assert.AreEqual("tree", parsed.Type, item.PaletteId);
                Assert.AreEqual(item.Variant, parsed.Variant, item.PaletteId);

                var draft = new StationEditDraft { Id = "m-" + item.PaletteId, Type = "tree" };
                if (item.Variant.Length > 0) draft.Set("variant", item.Variant);
                var record = StationModulePlacement.ToRecord(draft);
                Assert.AreEqual(item.PaletteId, StationModulePick.PaletteIdFor(record), "pick round-trip for " + item.PaletteId);
                Assert.IsTrue(StationFootprints.TryClearance(record, out var envelope, out _), item.PaletteId);
                Assert.AreEqual(item.Height, envelope.Z1 - envelope.Z0, 0.01, "envelope height for " + item.PaletteId);

                var visual = ModuleViews.Resolve(record.Facts, new[] { record.Facts }, catalogue);
                Assert.IsTrue(visual.HasModel, item.PaletteId);
                Assert.AreEqual(item.PaletteId, visual.Key, item.PaletteId);
                Assert.IsTrue(catalogue.TryGet(visual.Key, out var entry) && entry.prefab != null, item.PaletteId);

                var holder = new GameObject("holder-" + item.PaletteId).transform;
                holder.SetParent(root.transform, false);
                var req = new OutdoorModuleRequest {
                    ModuleId = record.Id,
                    Type = "tree",
                    ViewKey = visual.Key,
                    Variant = item.Variant,
                    Prefab = entry.prefab,
                    Catalogue = catalogue,
                    Placement = OutdoorPlacement.ParentPlaced,
                };
                Assert.IsTrue(OutdoorModuleViews.TryBuild(req, holder, out var view), item.PaletteId + ": " + view.Diagnostic);
                Assert.IsEmpty(view.Diagnostic, item.PaletteId);
                StringAssert.EndsWith(item.PrefabName, view.PrefabPath, item.PaletteId);
                Assert.AreEqual(2, view.Renderers.Length, item.PaletteId + " should have trunk + crown renderers");
                Assert.AreEqual(item.Height, view.Bounds.size.y, 0.05f, item.PaletteId + " rendered height");

                var materials = view.Renderers.SelectMany(r => r.sharedMaterials).Where(m => m != null).Distinct().ToArray();
                var textures = materials
                    .SelectMany(m => m.GetTexturePropertyNames().Select(m.GetTexture))
                    .Where(t => t != null).Distinct().ToArray();
                Assert.AreEqual(1, textures.Length, item.PaletteId + " must embed its alpha-cutout leaf texture");
            }
        } finally {
            Object.DestroyImmediate(root);
        }
    }

    [Test]
    public void GhostingAlphaCutoutTreeFoliageScalesAlphaCutoffWithGhostOpacity() {
        var catalogue = AssetDatabase.LoadAssetAtPath<RuntimeCatalogue>(CataloguePath);
        Assert.IsNotNull(catalogue);
        Assert.IsTrue(catalogue.TryGet("tree", out var entry) && entry.prefab != null);
        var foliage = entry.prefab.GetComponentsInChildren<MeshRenderer>(true)
            .SelectMany(r => r.sharedMaterials)
            .FirstOrDefault(m => m != null && m.name.StartsWith("treeLeaves"));
        Assert.IsNotNull(foliage, "Tree.prefab missing treeLeaves material");
        Assert.IsTrue(foliage.IsKeywordEnabled("_ALPHATEST_ON"), "treeLeaves must keep alpha cutout");
        Assert.IsTrue(foliage.HasProperty("alphaCutoff"), "glTF treeLeaves must expose alphaCutoff");
        float baseCutoff = foliage.GetFloat("alphaCutoff");

        using var palette = new StationVisibilityPalette();
        var ghost = palette.Ghost(foliage);
        Assert.IsTrue(ghost.IsKeywordEnabled("_ALPHATEST_ON"), "ghosted foliage must retain alpha cutout");
        Assert.AreEqual(baseCutoff * StationVisibilityPalette.GhostOpacity, ghost.GetFloat("alphaCutoff"), 0.005f,
            "ghosted foliage must scale alphaCutoff by ghost opacity so leaves are not clipped away");
    }
}
