using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using NUnit.Framework;
using UnityEngine;
using Object = UnityEngine.Object;

namespace Metro.Tests {
    public sealed class AnimePeopleGeneratorTests {
        const int PassengerSamples = 50000;
        const int StaffSamples = 20000;

        [Test]
        public void PassengerBodyDistributionMatches40_40_10_10() {
            var counts = new int[4];
            for (int id = 1; id <= PassengerSamples; id++) {
                var spec = AnimePeopleGenerator.GeneratePassenger(id);
                var viaReq = AnimePeopleGenerator.Generate(AnimePersonRequest.Passenger(id));
                Assert.AreEqual(spec.RecipeKey, viaReq.RecipeKey);
                Assert.AreEqual(AnimePersonType.Passenger, spec.Type);
                Assert.AreEqual(PassengerAppearance.IsChild(id), spec.IsChild,
                    $"IsChild parity mismatch for simId={id}");
                counts[(int)spec.Body]++;
            }

            double woman = (double)counts[(int)AnimePersonBody.Woman] / PassengerSamples;
            double man = (double)counts[(int)AnimePersonBody.Man] / PassengerSamples;
            double boy = (double)counts[(int)AnimePersonBody.Boy] / PassengerSamples;
            double girl = (double)counts[(int)AnimePersonBody.Girl] / PassengerSamples;

            Assert.That(man, Is.InRange(0.390, 0.410), $"Man share {man:P2} expected ~40%");
            Assert.That(woman, Is.InRange(0.390, 0.410), $"Woman share {woman:P2} expected ~40%");
            Assert.That(boy, Is.InRange(0.092, 0.108), $"Boy share {boy:P2} expected ~10%");
            Assert.That(girl, Is.InRange(0.092, 0.108), $"Girl share {girl:P2} expected ~10%");
        }

        [Test]
        public void PassengerHairstyleAndOutfitAreUniformAndIndependent() {
            for (int bi = 0; bi < 4; bi++) {
                var body = (AnimePersonBody)bi;
                var eligible = AnimeOutfitCatalog.EligibleFor(body);
                int outfitCount = eligible.Length;
                int hairCount = AnimeHairCatalog.CutsPerSex;
                var hairHist = new int[hairCount];
                var outfitHist = new int[outfitCount];
                var bagHist = new int[AnimeOutfitCatalog.Bags.Length];
                var joint = new int[hairCount, outfitCount];
                var outfitIndexById = new Dictionary<string, int>(StringComparer.Ordinal);
                for (int i = 0; i < outfitCount; i++) outfitIndexById[eligible[i].Id] = i;
                var bagIndexById = new Dictionary<string, int>(StringComparer.Ordinal);
                for (int i = 0; i < AnimeOutfitCatalog.Bags.Length; i++) bagIndexById[AnimeOutfitCatalog.Bags[i]] = i;

                int total = 0;
                int daywearTotal = 0;
                for (int id = 1; id <= PassengerSamples; id++) {
                    var spec = AnimePeopleGenerator.GeneratePassenger(id);
                    if (spec.Body != body) continue;
                    total++;
                    Assert.That(spec.HairCut, Is.InRange(0, hairCount - 1));
                    Assert.IsTrue(outfitIndexById.TryGetValue(spec.Outfit.Id, out int oi),
                        $"Ineligible outfit {spec.Outfit.Id} for {body}");
                    hairHist[spec.HairCut]++;
                    outfitHist[oi]++;
                    joint[spec.HairCut, oi]++;
                    if (spec.Outfit.SupportsBags) {
                        daywearTotal++;
                        Assert.IsTrue(bagIndexById.TryGetValue(spec.BagId, out int bagIdx),
                            $"Unknown bag {spec.BagId}");
                        bagHist[bagIdx]++;
                    } else {
                        Assert.AreEqual("none", spec.BagId);
                    }
                }

                // Hair uniform across 10 cuts
                double expectedHair = (double)total / hairCount;
                for (int h = 0; h < hairCount; h++) {
                    Assert.That(hairHist[h], Is.InRange(expectedHair * 0.85, expectedHair * 1.15),
                        $"{body} hair cut {h} count {hairHist[h]} vs expected {expectedHair:F1}");
                }

                // Outfit uniform across all eligible designs (equal weight per design)
                double expectedOutfit = (double)total / outfitCount;
                for (int o = 0; o < outfitCount; o++) {
                    Assert.That(outfitHist[o], Is.InRange(expectedOutfit * 0.78, expectedOutfit * 1.22),
                        $"{body} outfit {eligible[o].Id} count {outfitHist[o]} vs expected {expectedOutfit:F1}");
                }

                // Daywear bags uniform across 11 options
                double expectedBag = (double)daywearTotal / AnimeOutfitCatalog.Bags.Length;
                for (int b = 0; b < bagHist.Length; b++) {
                    Assert.That(bagHist[b], Is.InRange(expectedBag * 0.78, expectedBag * 1.22),
                        $"{body} bag {AnimeOutfitCatalog.Bags[b]} count {bagHist[b]} vs expected {expectedBag:F1}");
                }

                // Independence check (Pearson chi-square on hair × outfit contingency table)
                if (body == AnimePersonBody.Woman || body == AnimePersonBody.Man) {
                    double chiSq = 0;
                    for (int h = 0; h < hairCount; h++) {
                        for (int o = 0; o < outfitCount; o++) {
                            double expected = (double)hairHist[h] * outfitHist[o] / total;
                            double diff = joint[h, o] - expected;
                            chiSq += (diff * diff) / expected;
                        }
                    }
                    int df = (hairCount - 1) * (outfitCount - 1);
                    double reducedChiSq = chiSq / df;
                    Assert.That(reducedChiSq, Is.InRange(0.65, 1.35),
                        $"{body} hair/outfit independence chiSq/df={reducedChiSq:F3} (chiSq={chiSq:F1}, df={df})");
                }
            }
        }

        [Test]
        public void PassengerDyedHairRatesMatch5PctFemale1PctMale0PctChild() {
            var bodyTotals = new int[4];
            var dyedTotals = new int[4];
            var colorHist = new int[AnimeHairPalette.DyedColors.Length];

            for (int id = 1; id <= PassengerSamples; id++) {
                var spec = AnimePeopleGenerator.GeneratePassenger(id);
                int bi = (int)spec.Body;
                bodyTotals[bi]++;
                if (spec.IsDyedHair) {
                    dyedTotals[bi]++;
                    Assert.AreNotEqual(AnimeHairColor.Black, spec.HairColor);
                    int ci = Array.IndexOf(AnimeHairPalette.DyedColors, spec.HairColor);
                    Assert.GreaterOrEqual(ci, 0, "Unexpected dyed hair color: " + spec.HairColor);
                    colorHist[ci]++;
                } else {
                    Assert.AreEqual(AnimeHairColor.Black, spec.HairColor);
                }
            }

            double womanRate = (double)dyedTotals[(int)AnimePersonBody.Woman] / bodyTotals[(int)AnimePersonBody.Woman];
            double manRate = (double)dyedTotals[(int)AnimePersonBody.Man] / bodyTotals[(int)AnimePersonBody.Man];

            Assert.That(womanRate, Is.InRange(0.044, 0.056), $"Woman dyed hair rate {womanRate:P2} expected ~5%");
            Assert.That(manRate, Is.InRange(0.0075, 0.0125), $"Man dyed hair rate {manRate:P2} expected ~1%");
            Assert.AreEqual(0, dyedTotals[(int)AnimePersonBody.Boy], "Boys must have 0% dyed hair");
            Assert.AreEqual(0, dyedTotals[(int)AnimePersonBody.Girl], "Girls must have 0% dyed hair");

            int totalDyed = colorHist.Sum();
            double expectedColor = (double)totalDyed / colorHist.Length;
            for (int i = 0; i < colorHist.Length; i++) {
                Assert.That(colorHist[i], Is.InRange(expectedColor * 0.78, expectedColor * 1.22),
                    $"Dyed shade {AnimeHairPalette.DyedColors[i]} count {colorHist[i]} vs expected {expectedColor:F1}");
            }

            // Exact threshold checks via GeneratePassengerFromRolls (Man: [0,0.4), Woman: [0.4,0.8), Boy: [0.8,0.9), Girl: [0.9,1.0))
            Assert.IsTrue(AnimePeopleGenerator.GeneratePassengerFromRolls(1, 0.6f, 0.0f, 0.0f, 0.0f, 0.0499f, 0.5f).IsDyedHair);
            Assert.IsFalse(AnimePeopleGenerator.GeneratePassengerFromRolls(1, 0.6f, 0.0f, 0.0f, 0.0f, 0.0501f, 0.5f).IsDyedHair);
            Assert.IsTrue(AnimePeopleGenerator.GeneratePassengerFromRolls(2, 0.2f, 0.0f, 0.0f, 0.0f, 0.0099f, 0.5f).IsDyedHair);
            Assert.IsFalse(AnimePeopleGenerator.GeneratePassengerFromRolls(2, 0.2f, 0.0f, 0.0f, 0.0f, 0.0101f, 0.5f).IsDyedHair);
            Assert.IsFalse(AnimePeopleGenerator.GeneratePassengerFromRolls(3, 0.85f, 0.0f, 0.0f, 0.0f, 0.0f, 0.5f).IsDyedHair);
            Assert.IsFalse(AnimePeopleGenerator.GeneratePassengerFromRolls(4, 0.95f, 0.0f, 0.0f, 0.0f, 0.0f, 0.5f).IsDyedHair);
        }

        [Test]
        public void StaffDistributionMatches60_40AllBlackHairAndCityOccupationUniforms() {
            var roles = (StaffRole[])Enum.GetValues(typeof(StaffRole));
            var cities = StationCityStyles.CityIds;
            int manCount = 0, womanCount = 0;
            var maleCutCounts = new int[AnimeHairCatalog.CutsPerSex];
            var femaleCutCounts = new int[AnimeHairCatalog.CutsPerSex];

            for (int i = 0; i < StaffSamples; i++) {
                string city = cities[i % cities.Length];
                var role = roles[(i / cities.Length) % roles.Length];
                int seed = i + 1;
                var spec = AnimePeopleGenerator.GenerateStaff(city, role, seed);
                var viaReq = AnimePeopleGenerator.Generate(AnimePersonRequest.Staff(city, role, seed));
                Assert.AreEqual(spec.RecipeKey, viaReq.RecipeKey);
                Assert.AreEqual(AnimePersonType.Staff, spec.Type);
                Assert.IsFalse(spec.IsChild);
                Assert.AreEqual(AnimeHairColor.Black, spec.HairColor, "All staff must have black hair");
                Assert.IsFalse(spec.IsDyedHair);
                Assert.AreEqual(city, spec.City);
                Assert.AreEqual(role, spec.Role);

                var expectedUniform = StationStaffUniforms.For(city, role);
                Assert.AreEqual(expectedUniform.Cut, spec.Uniform.Cut);
                Assert.AreEqual(expectedUniform.Hat, spec.Uniform.Hat);
                Assert.AreEqual(expectedUniform.Shirt, spec.Uniform.Shirt);
                Assert.AreEqual(expectedUniform.Trousers, spec.Uniform.Trousers);

                var safeCuts = AnimeHairCatalog.EligibleStaffCuts(spec.Body, role, spec.Uniform);
                Assert.Contains(spec.HairCut, safeCuts, $"Unsafe staff haircut {spec.HairCut} for {spec.Body}/{role}");

                if (spec.Body == AnimePersonBody.Man) {
                    manCount++;
                    maleCutCounts[spec.HairCut]++;
                } else if (spec.Body == AnimePersonBody.Woman) {
                    womanCount++;
                    femaleCutCounts[spec.HairCut]++;
                } else {
                    Assert.Fail("Staff must never generate a child body: " + spec.Body);
                }
            }

            double manShare = (double)manCount / StaffSamples;
            double womanShare = (double)womanCount / StaffSamples;
            Assert.That(manShare, Is.InRange(0.588, 0.612), $"Staff Man share {manShare:P2} expected ~60%");
            Assert.That(womanShare, Is.InRange(0.388, 0.412), $"Staff Woman share {womanShare:P2} expected ~40%");
            Assert.Greater(maleCutCounts.Count(c => c > 0), 5, "Male staff should span multiple haircuts");
            Assert.Greater(femaleCutCounts.Count(c => c > 0), 5, "Female staff should span multiple haircuts");
        }

        [Test]
        public void HairRecolorShaderAndPalettePreserveCleanHairlines() {
            var shader = Shader.Find("Metro/Station Anime Person");
            Assert.IsNotNull(shader, "Resources/StationAnimePerson.shader must load as 'Metro/Station Anime Person'");
            Assert.IsTrue(shader.isSupported, "Metro/Station Anime Person shader must be supported on current graphics device");
            var mat = new Material(shader);
            try {
                Assert.IsTrue(mat.HasProperty("_Atlas"));
                Assert.IsTrue(mat.HasProperty("_RareHair"));
                Assert.IsTrue(mat.HasProperty("_HairShadow"));
                Assert.IsTrue(mat.HasProperty("_HairMid"));
                Assert.IsTrue(mat.HasProperty("_HairHighlight"));
                Assert.IsTrue(mat.HasProperty("_TintColor"));
                Assert.IsTrue(mat.HasProperty("_Tone"));
                Assert.IsTrue(mat.HasProperty("_SectionPlane"));
                Assert.IsTrue(mat.HasProperty("_Surface"));
            } finally {
                Object.DestroyImmediate(mat);
            }

            // Pure black hair sample pixel (alpha = 128 marks hair)
            var pureHair = new Color32(42, 46, 62, 128);
            var nonHair = new Color32(238, 206, 186, 255);
            // Forehead hairline transition pixel: 50% skin + 50% black hair -> alpha = 192
            var hairline = new Color32(138, 124, 122, 192);

            Assert.AreEqual(pureHair, (Color32)AnimeHairPalette.RecolorPixel(pureHair, AnimeHairColor.Black));
            var recolored = new List<Color32>();
            foreach (var shade in AnimeHairPalette.DyedColors) {
                Assert.AreEqual(nonHair, (Color32)AnimeHairPalette.RecolorPixel(nonHair, shade),
                    "Non-hair pixel must remain untouched");
                Color32 dyed = AnimeHairPalette.RecolorPixel(pureHair, shade);
                Assert.AreNotEqual(pureHair, dyed, $"Dyed shade {shade} must alter hair pixel");
                recolored.Add(dyed);

                Color32 edge = AnimeHairPalette.RecolorPixel(hairline, shade);
                // Hairline must stay strictly darker than bare forehead skin (no bright fringe spike).
                float skinLum = 0.299f * nonHair.r + 0.587f * nonHair.g + 0.114f * nonHair.b;
                float edgeLum = 0.299f * edge.r + 0.587f * edge.g + 0.114f * edge.b;
                Assert.Less(edgeLum, skinLum * 0.96f,
                    $"Hairline pixel for {shade} spiked too bright ({edgeLum:F1} vs skin {skinLum:F1})");
            }
            for (int i = 0; i < recolored.Count; i++) {
                for (int j = i + 1; j < recolored.Count; j++) {
                    Assert.AreNotEqual(recolored[i], recolored[j],
                        $"Shades {AnimeHairPalette.DyedColors[i]} and {AnimeHairPalette.DyedColors[j]} collapsed to same RGB");
                }
            }
        }

        [Test]
        public void BakedAnimePeopleCatalogueVerifiesAndLoadsAllCityStaffPacks() {
            AnimePeopleCatalogueAnchor.ReleaseLoaded();
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            Assert.IsNotNull(cat, "Baked AnimePeopleCatalogue.asset missing from Resources/AnimePeople/");
            var report = cat.Verify();
            Assert.IsTrue(report.Ok, "Catalogue verify failed: " + string.Join("; ", report.Problems));
            Assert.AreEqual(4, report.Bodies);
            Assert.AreEqual(112, report.Outfits);
            Assert.AreEqual(80, report.Hairs);
            Assert.AreEqual(40, report.Bags);
            Assert.GreaterOrEqual(report.ClipsPerBody, 46);
            Assert.AreEqual("ORIGINAL_PROCEDURAL", cat.rights);
            Assert.IsFalse(cat.hairRamp.isDataSRGB, "HairRamp must be linear (sRGB=false) to preserve alpha=0.5 mask");
            Assert.IsFalse(cat.bagAtlas.isDataSRGB, "BagAtlas must be linear (sRGB=false)");

            foreach (var outfit in cat.outfits) {
                AssertValidMesh(outfit.mesh, outfit.outfitId);
                Assert.IsFalse(outfit.atlas.isDataSRGB, $"Outfit atlas {outfit.outfitId} must be linear");
            }
            foreach (var hair in cat.hairs) {
                AssertValidMesh(hair.mesh, $"{hair.body}-cut{hair.cutIndex}");
                if (hair.atlas != null) {
                    Assert.IsFalse(hair.atlas.isDataSRGB, $"Hair atlas {hair.body}-cut{hair.cutIndex} must be linear");
                }
            }
            foreach (var bag in cat.bags) AssertValidMesh(bag.mesh, $"{bag.body}-{bag.bagId}");

            var roles = (StaffRole[])Enum.GetValues(typeof(StaffRole));
            foreach (var city in StationCityStyles.CityIds) {
                var pack = cat.LoadStaffCityPack(city);
                Assert.IsNotNull(pack, "Missing staff pack for city " + city);
                foreach (var body in new[] { AnimePersonBody.Woman, AnimePersonBody.Man }) {
                    foreach (var role in roles) {
                        Assert.IsTrue(pack.TryGet(body, role, out var entry),
                            $"Missing staff uniform {city}/{body}/{role}");
                        AssertValidMesh(entry.mesh, $"{city}/{body}/{role}");
                        Assert.IsNotNull(entry.atlas);
                        Assert.IsFalse(entry.atlas.isDataSRGB, $"Staff atlas {city}/{body}/{role} must be linear");
                    }
                }
            }
        }

        [Test]
        public void LivePassengerCrowdViewSpawnsAnimatesPoolsAndPreservesCutawayDye() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            Assert.IsNotNull(cat, "Baked AnimePeopleCatalogue required");

            int dyedWomanId = FindPassengerId(s => s.Body == AnimePersonBody.Woman && s.IsDyedHair);
            int dyedManId = FindPassengerId(s => s.Body == AnimePersonBody.Man && s.IsDyedHair);
            int baggedId = FindPassengerId(s => s.HasModularBag && !s.IsDyedHair);
            int streetId = FindPassengerId(s => !s.HasModularBag && s.Outfit.Kind == AnimeOutfitKind.Streetwear);
            int boyId = FindPassengerId(s => s.Body == AnimePersonBody.Boy);
            int girlId = FindPassengerId(s => s.Body == AnimePersonBody.Girl);

            var ids = new List<int>();
            void AddUnique(int id) { if (!ids.Contains(id)) ids.Add(id); }
            AddUnique(dyedWomanId); AddUnique(dyedManId); AddUnique(baggedId);
            AddUnique(streetId); AddUnique(boyId); AddUnique(girlId);
            for (int id = 1; ids.Count < 48; id++) AddUnique(id);

            var activities = new[] {
                PassengerActivity.Walk, PassengerActivity.Wait, PassengerActivity.Sit,
                PassengerActivity.Ticket, PassengerActivity.Card, PassengerActivity.Escalator,
            };
            var poses = new List<PassengerPose>(ids.Count);
            for (int i = 0; i < ids.Count; i++) {
                poses.Add(new PassengerPose {
                    SimId = ids[i],
                    X = (i % 8) * 1.4,
                    Y = (i / 8) * 1.4,
                    Z = -5,
                    Heading = (i * 0.5) % (Math.PI * 2),
                    Activity = activities[i % activities.Length],
                    ActivitySeconds = 2.1,
                    WalkDistance = i * 0.35,
                    WalkPhase = (i * 0.17) % 1.0,
                    WalkWeight = i % activities.Length == 0 ? 1.0 : 0.0,
                    HasWalkWeight = true,
                    Visible = true,
                });
            }

            var host = new GameObject("AnimeCrowdViewTest");
            try {
                var view = PassengerCrowdView.Build(host.transform, cat);
                Assert.IsTrue(view.IsAnimeMode);
                view.Render(poses, 1.5);
                Assert.IsEmpty(view.Diagnostics, "Expected zero diagnostics rendering anime crowd");
                Assert.AreEqual(poses.Count, view.Spawned);
                Assert.AreEqual(poses.Count, view.VisibleActors);

                var mpb = new MaterialPropertyBlock();
                foreach (var actor in view.Actors) {
                    Assert.IsTrue(actor.IsAnime);
                    Assert.IsTrue(actor.Sampled, "Actor must sample a real animation clip");
                    Assert.IsNotNull(actor.Skin.sharedMesh);
                    Assert.IsNotNull(actor.HairSkin);
                    Assert.IsTrue(actor.HairSkin.gameObject.activeSelf);
                    Assert.IsNotNull(actor.HairSkin.sharedMesh);

                    // Verify no double child scaling: child mesh already has child proportions (~1.25-1.29m).
                    float meshHeight = actor.Skin.sharedMesh.bounds.size.y * actor.Root.transform.localScale.y;
                    if (actor.AnimeSpec.IsChild) {
                        Assert.That(meshHeight, Is.InRange(1.05f, 1.48f),
                            $"Child {actor.AnimeSpec.Body} height {meshHeight:F2}m out of range");
                    } else {
                        Assert.That(meshHeight, Is.InRange(1.48f, 1.98f),
                            $"Adult {actor.AnimeSpec.Body} height {meshHeight:F2}m out of range");
                    }

                    if (actor.AnimeSpec.IsDyedHair) {
                        actor.HairSkin.GetPropertyBlock(mpb);
                        Assert.AreEqual(1f, mpb.GetFloat(AnimeHairPalette.RareHairProp), 0.01f,
                            "Dyed actor hair must have _RareHair = 1");
                        actor.Skin.GetPropertyBlock(mpb);
                        Assert.AreEqual(1f, mpb.GetFloat(AnimeHairPalette.RareHairProp), 0.01f,
                            "Dyed actor scalp/brows must have _RareHair = 1");
                    }
                    Assert.AreEqual(actor.AnimeSpec.HasModularBag, actor.BagSkin.gameObject.activeSelf);

                    // Cutaway Ghost -> Base round-trip must preserve hair dye & bag tint.
                    actor.Target.Apply(StationDrawMode.Ghost, null);
                    actor.Target.Apply(StationDrawMode.Base, null);
                    if (actor.AnimeSpec.IsDyedHair) {
                        actor.HairSkin.GetPropertyBlock(mpb);
                        Assert.AreEqual(1f, mpb.GetFloat(AnimeHairPalette.RareHairProp), 0.01f,
                            "Cutaway round-trip must preserve hair dye");
                    }
                    if (actor.AnimeSpec.HasModularBag) {
                        actor.BagSkin.GetPropertyBlock(mpb);
                        Assert.Greater(mpb.GetColor("_TintColor").a, 0.5f,
                            "Cutaway round-trip must preserve bag tint");
                    }
                }

                // Pool reuse: despawn all (VisibleActors drops to 0, rigs remain pooled), then spawn 48 disjoint passengers.
                view.Render(Array.Empty<PassengerPose>(), 2.0);
                Assert.AreEqual(0, view.VisibleActors);
                var secondBatch = new List<PassengerPose>(poses.Count);
                for (int i = 0; i < poses.Count; i++) {
                    var p = poses[i];
                    p.SimId = 10000 + i;
                    secondBatch.Add(p);
                }
                view.Render(secondBatch, 2.5);
                Assert.AreEqual(secondBatch.Count, view.VisibleActors);
                // Only extra rigs for per-body count variance between the two random batches should be instantiated (56 vs 96).
                Assert.Less(view.Spawned, poses.Count + secondBatch.Count - 20,
                    "Expected 4-body pool reuse across different outfits/hair/bags rather than unbounded rig instantiation");
                foreach (var actor in view.Actors) {
                    Assert.AreEqual(actor.AnimeSpec.HasModularBag, actor.BagSkin.gameObject.activeSelf,
                        "Pooled actor leaked bag active state");
                    if (!actor.AnimeSpec.IsDyedHair) {
                        actor.HairSkin.GetPropertyBlock(mpb);
                        Assert.AreEqual(0f, mpb.GetFloat(AnimeHairPalette.RareHairProp), 0.01f,
                            "Pooled undyed actor leaked previous _RareHair");
                    }
                }
            } finally {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void LiveStationStaffViewSpawnsPosesAndSwapsCitiesCleanly() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            Assert.IsNotNull(cat, "Baked AnimePeopleCatalogue required");

            var roles = (StaffRole[])Enum.GetValues(typeof(StaffRole));
            var roster = new List<StaffPost>();
            for (int i = 0; i < 14; i++) {
                var role = roles[i % roles.Length];
                roster.Add(new StaffPost {
                    Id = $"staff-{i}",
                    Role = role,
                    Task = StaffRoleNames.DefaultClip(role, seated: role == StaffRole.Office || role == StaffRole.Driver),
                    X = i * 1.5,
                    Y = 0,
                    Z = -5,
                    Yaw = 0,
                    Seated = role == StaffRole.Office || role == StaffRole.Driver,
                });
            }

            var host = new GameObject("AnimeStaffViewTest");
            try {
                var view = StationStaffView.Build(host.transform, cat, "guangzhou");
                Assert.IsTrue(view.IsAnimeMode);
                Assert.IsTrue(view.HasBaseEntry);
                view.SetRoster(roster);
                view.Render(0.5, true, "guangzhou", null);
                Assert.AreEqual(roster.Count, view.StaffCount);

                int men = 0, women = 0;
                foreach (var actor in view.Workers) {
                    Assert.IsTrue(actor.IsAnime);
                    Assert.AreEqual(AnimeHairColor.Black, actor.AnimeSpec.HairColor, "Staff must have black hair");
                    Assert.IsNotNull(actor.Skin.sharedMesh);
                    Assert.IsNotNull(actor.HairSkin.sharedMesh);
                    if (actor.AnimeSpec.Body == AnimePersonBody.Man) men++;
                    else if (actor.AnimeSpec.Body == AnimePersonBody.Woman) women++;
                    else Assert.Fail("Staff spawned non-adult body");
                }
                Assert.Greater(men, 0, "Expected at least one male staff member");
                Assert.Greater(women, 0, "Expected at least one female staff member");

                // Exercise every StaffTask on both anime Man and Woman staff rigs via StationStaffWorkPoser.
                foreach (StaffTask task in Enum.GetValues(typeof(StaffTask))) {
                    if (task == StaffTask.None) continue;
                    foreach (var actor in view.Workers) {
                        StationStaffWorkPoser.ApplyOverlay(actor.Bones, task, 1.25f);
                        if (actor.Skin != null && actor.Skin.bones != null) {
                            foreach (var b in actor.Skin.bones) {
                                if (b == null) continue;
                                var q = b.localRotation;
                                Assert.IsTrue(float.IsFinite(q.x + q.y + q.z + q.w),
                                    $"Non-finite bone {b.name} on task {task}");
                            }
                        }
                    }
                }

                // Live city swap updates uniform atlases cleanly.
                var beforeTex = view.Workers[0].Skin.sharedMaterial.GetTexture("_Atlas");
                view.SetCity("beijing");
                view.Render(1.5, true, "beijing", null);
                var beijingTex = view.Workers[0].Skin.sharedMaterial.GetTexture("_Atlas");
                view.SetCity("shanghai");
                view.Render(2.5, true, "shanghai", null);
                var shanghaiTex = view.Workers[0].Skin.sharedMaterial.GetTexture("_Atlas");
                Assert.IsNotNull(beforeTex);
                Assert.IsNotNull(beijingTex);
                Assert.IsNotNull(shanghaiTex);
                Assert.AreNotEqual(beforeTex, beijingTex, "City swap guangzhou -> beijing must swap uniform atlas");
                Assert.AreNotEqual(beijingTex, shanghaiTex, "City swap beijing -> shanghai must swap uniform atlas");
            } finally {
                Object.DestroyImmediate(host);
            }
        }

        [Test]
        public void VisualReviewCapturesProduceCleanNonMagentaFrames() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            Assert.IsNotNull(cat, "Baked AnimePeopleCatalogue required");

            string outDir = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".preview", "unity", "anime-people-review"));
            Directory.CreateDirectory(outDir);

            // 1. Hair colors contact lineup (Black + 6 dyed shades on Woman in runtime StationAnimePerson shader)
            CaptureLineup(Path.Combine(outDir, "hair-colors.png"), 1600, 560, new Vector3(0f, 1.32f, 3.65f), new Vector3(0f, 1.24f, 0f), 26f, root => {
                var allShades = new[] {
                    AnimeHairColor.Black, AnimeHairColor.Chestnut, AnimeHairColor.AshBrown,
                    AnimeHairColor.HoneyBlonde, AnimeHairColor.Auburn, AnimeHairColor.Burgundy,
                    AnimeHairColor.SilverAsh,
                };
                var view = PassengerCrowdView.Build(root.transform, cat);
                var poses = new List<PassengerPose>(allShades.Length);
                var usedIds = new HashSet<int>();
                for (int i = 0; i < allShades.Length; i++) {
                    var targetShade = allShades[i];
                    int simId = FindPassengerId(s =>
                        s.Body == AnimePersonBody.Woman &&
                        s.HairColor == targetShade &&
                        !s.WearsHat &&
                        !usedIds.Contains(s.Seed));
                    usedIds.Add(simId);
                    poses.Add(new PassengerPose {
                        SimId = simId,
                        X = (i - 3) * 0.56,
                        Y = 0,
                        Z = 0,
                        Heading = 0,
                        Activity = PassengerActivity.Wait,
                        ActivitySeconds = 1.0,
                        Visible = true,
                    });
                }
                view.Render(poses, 1.0);
                foreach (var a in view.Actors) a.Root.transform.rotation = Quaternion.identity;
            });

            // 2. Mixed generated passengers (Man, Woman, Boy, Girl — Daywear+bags, Streetwear, dyed hair)
            CaptureLineup(Path.Combine(outDir, "passengers-lineup.png"), 1760, 620, new Vector3(0f, 1.00f, 5.15f), new Vector3(0f, 0.88f, 0f), 26f, root => {
                var view = PassengerCrowdView.Build(root.transform, cat);
                var usedPax = new HashSet<int>();
                int PickUnique(Func<AnimePersonSpec, bool> pred) {
                    int id = FindPassengerId(s => pred(s) && !usedPax.Contains(s.Seed));
                    usedPax.Add(id);
                    return id;
                }
                var simIds = new[] {
                    PickUnique(s => s.Body == AnimePersonBody.Man && s.HasModularBag),
                    PickUnique(s => s.Body == AnimePersonBody.Woman && s.IsDyedHair && s.HasModularBag),
                    PickUnique(s => s.Body == AnimePersonBody.Boy && s.HasModularBag),
                    PickUnique(s => s.Body == AnimePersonBody.Girl && s.Outfit.Kind == AnimeOutfitKind.Daywear && !s.HasModularBag),
                    PickUnique(s => s.Body == AnimePersonBody.Man && s.Outfit.Kind == AnimeOutfitKind.Streetwear),
                    PickUnique(s => s.Body == AnimePersonBody.Woman && s.Outfit.Kind == AnimeOutfitKind.Streetwear),
                    PickUnique(s => s.Body == AnimePersonBody.Boy && s.Outfit.Kind == AnimeOutfitKind.Streetwear),
                    PickUnique(s => s.Body == AnimePersonBody.Girl && s.HasModularBag),
                };
                var poses = new List<PassengerPose>(simIds.Length);
                for (int i = 0; i < simIds.Length; i++) {
                    poses.Add(new PassengerPose {
                        SimId = simIds[i],
                        X = (i - 3.5) * 0.68,
                        Y = 0,
                        Z = 0,
                        Heading = 0,
                        Activity = i % 2 == 0 ? PassengerActivity.Walk : PassengerActivity.Wait,
                        WalkDistance = 0.25,
                        WalkPhase = 0.12,
                        WalkWeight = i % 2 == 0 ? 1.0 : 0.0,
                        HasWalkWeight = true,
                        Visible = true,
                    });
                }
                view.Render(poses, 1.0);
                foreach (var a in view.Actors) a.Root.transform.rotation = Quaternion.Euler(0f, -14f, 0f);
            });

            // 3. Staff crew in Guangzhou covering all 7 occupations
            CaptureLineup(Path.Combine(outDir, "staff-lineup.png"), 1680, 620, new Vector3(0f, 1.05f, 4.75f), new Vector3(0f, 0.92f, 0f), 26f, root => {
                var view = StationStaffView.Build(root.transform, cat, "guangzhou");
                var roles = (StaffRole[])Enum.GetValues(typeof(StaffRole));
                var staff = new List<StaffPost>(roles.Length);
                for (int i = 0; i < roles.Length; i++) {
                    staff.Add(new StaffPost {
                        Id = $"review-{i}",
                        Role = roles[i],
                        Task = StaffRoleNames.DefaultClip(roles[i], seated: false),
                        X = (i - 3) * 0.72,
                        Y = 0,
                        Z = 0,
                        Yaw = 0,
                    });
                }
                view.SetRoster(staff);
                view.Render(1.0, true, "guangzhou", null);
                foreach (var a in view.Workers) a.Root.transform.rotation = Quaternion.Euler(0f, -14f, 0f);
            });
        }

        [Test]
        public void TrouserRiseIsContinuousAcrossBothThighs() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            int hips = Array.IndexOf(AnimePeopleCatalogue.RuntimeBoneNames, "Hips");
            int left = Array.IndexOf(AnimePeopleCatalogue.RuntimeBoneNames, "LeftThigh");
            int right = Array.IndexOf(AnimePeopleCatalogue.RuntimeBoneNames, "RightThigh");
            var meshes = cat.outfits.Where(o => !o.outfitId.EndsWith("-skirt") && o.outfitId != "street-cardigan")
                .Select(o => o.mesh).Concat(StationCityStyles.CityIds.SelectMany(city =>
                    cat.LoadStaffCityPack(city).uniforms.Select(u => u.mesh))).Distinct();
            foreach (var mesh in meshes) {
                var p = mesh.vertices;
                var weights = mesh.boneWeights;
                int hipsCount = 0, leftRise = 0, rightRise = 0, centreBand = 0;
                for (int i = 0; i < p.Length; i++) {
                    var w = weights[i];
                    bool Uses(int b) => (w.boneIndex0 == b && w.weight0 > 0) ||
                        (w.boneIndex1 == b && w.weight1 > 0) ||
                        (w.boneIndex2 == b && w.weight2 > 0) ||
                        (w.boneIndex3 == b && w.weight3 > 0);
                    bool hasHips = Uses(hips);
                    bool hasL = Uses(left);
                    bool hasR = Uses(right);
                    if (hasHips) hipsCount++;
                    if (hasHips && hasL) leftRise++;
                    if (hasHips && hasR) rightRise++;
                    if ((hasHips || hasL || hasR) && Mathf.Abs(p[i].x) < 0.015f) centreBand++;
                }
                Assert.Greater(hipsCount, 20, mesh.name + " missing Hips-weighted pelvis vertices");
                Assert.Greater(leftRise, 8, mesh.name + " missing Hips-to-LeftThigh rise blend");
                Assert.Greater(rightRise, 8, mesh.name + " missing Hips-to-RightThigh rise blend");
                Assert.Greater(centreBand, 8, mesh.name + " missing centre seam coverage across rise");
            }
        }

        [Test]
        public void LongSkirtsDrapePastTheKneeAndReleaseOnWalk() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            foreach (var body in new[] { AnimePersonBody.Girl, AnimePersonBody.Woman }) {
                Assert.True(cat.TryGetBody(body, out var rig));
                var model = Object.Instantiate(rig.rigPrefab);
                var baked = new Mesh();
                try {
                    var skin = model.AddComponent<SkinnedMeshRenderer>();
                    var byName = model.GetComponentsInChildren<Transform>().ToDictionary(t => t.name);
                    var bones = rig.boneNames.Select(n => byName[n]).ToArray();
                    skin.bones = bones;
                    skin.rootBone = bones[0];
                    float hipHeight = bones[0].localPosition.y;
                    foreach (string id in new[] { "blouse-skirt", "rose-slate-skirt", "street-cardigan" }) {
                        Assert.True(cat.TryGetOutfit(body, id, out var asset));
                        var mesh = skin.sharedMesh = asset.mesh;
                        Assert.AreEqual(3, mesh.GetBlendShapeFrameCount(0), mesh.name);
                        var delta = new Vector3[mesh.vertexCount];
                        mesh.GetBlendShapeFrameVertices(0, 2, delta, null, null);
                        rig.Clip("Sit").SampleAnimation(model, 4f);
                        AnimeSkirtDrape.Apply(skin, bones, "Sit", "purse-left");
                        skin.BakeMesh(baked);
                        var knee = model.transform.InverseTransformPoint(bones[6].position);
                        var rest = mesh.vertices;
                        var posed = baked.vertices;
                        int count = 0, movingCount = 0;
                        float maxZ = float.NegativeInfinity;
                        for (int i = 0; i < rest.Length; i++) {
                            if (delta[i].y == 0) continue;
                            movingCount++;
                            if (posed[i].z > maxZ) maxZ = posed[i].z;
                            if (rest[i].z < .08f || Mathf.Abs(rest[i].x) > .04f ||
                                rest[i].y > .355f * hipHeight) continue;
                            Assert.That(posed[i].z - knee.z, Is.InRange(.035f, .115f), mesh.name);
                            Assert.Less(posed[i].y, knee.y - .06f, mesh.name);
                            count++;
                        }
                        if (id == "rose-slate-skirt") {
                            Assert.Greater(movingCount, 100, mesh.name);
                            Assert.Less(maxZ, knee.z, mesh.name);
                        } else {
                            Assert.GreaterOrEqual(count, 3, mesh.name);
                        }
                        rig.Clip("Walk").SampleAnimation(model, .1f);
                        AnimeSkirtDrape.Apply(skin, bones, "Walk", "purse-left");
                        Assert.Zero(skin.GetBlendShapeWeight(0));
                    }
                } finally {
                    Object.DestroyImmediate(baked);
                    Object.DestroyImmediate(model);
                }
            }
        }

        [Test]
        public void TrouserFitReview() {
            var cat = AnimePeopleCatalogueAnchor.Resolve();
            var folder = Directory.CreateDirectory("../.preview/unity/anime-people-review/hips");
            var material = new Material(Shader.Find(AnimePeopleCatalogue.ShaderName));
            try {
                foreach (var (body, outfit, clip, phase, angle) in new[] {
                    (AnimePersonBody.Woman, "security", "Idle", .1f, 0f),
                    (AnimePersonBody.Woman, "security", "Walk", .05f, -32f),
                    (AnimePersonBody.Man, "security", "Walk", .52f, 165f),
                    (AnimePersonBody.Man, "security", "Sit", .5f, 67f),
                    (AnimePersonBody.Boy, "street-field", "Walk", .55f, -15f),
                    (AnimePersonBody.Girl, "white-denim", "Idle", .1f, 15f),
                }) {
                    Assert.True(cat.TryGetBody(body, out var rig));
                    Mesh mesh;
                    if (outfit == "security") {
                        Assert.True(cat.TryGetStaffUniform("guangzhou", body, StaffRole.Security, out var uniform));
                        mesh = uniform.mesh;
                        material.SetTexture("_Atlas", uniform.atlas);
                    } else {
                        Assert.True(cat.TryGetOutfit(body, outfit, out var asset));
                        mesh = asset.mesh;
                        material.SetTexture("_Atlas", asset.atlas);
                    }
                    var path = Path.Combine(folder.FullName, $"{body}-{outfit}-{clip}.png");
                    CaptureLineup(path, 512, 512, new Vector3(0, .05f, 1.2f), Vector3.zero, 26f, root => {
                        var model = Object.Instantiate(rig.rigPrefab, root.transform);
                        var skin = model.AddComponent<SkinnedMeshRenderer>();
                        var bones = model.GetComponentsInChildren<Transform>().ToDictionary(t => t.name);
                        skin.bones = rig.boneNames.Select(n => bones[n]).ToArray();
                        skin.rootBone = bones["Hips"];
                        skin.sharedMesh = mesh;
                        skin.sharedMaterial = material;
                        skin.updateWhenOffscreen = true;
                        var motion = rig.Clip(clip);
                        motion.SampleAnimation(model, motion.length * phase);
                        root.transform.rotation = Quaternion.Euler(0, angle, 0);
                        root.transform.position = Vector3.up * .05f - skin.rootBone.position;
                    });
                }
            } finally { Object.DestroyImmediate(material); }
        }

        internal static void CaptureLineup(string pngPath, int width, int height, Vector3 camPos, Vector3 lookAt, float fov, Action<GameObject> populate) {
            var stage = new GameObject("AnimeReviewStage");
            var camGo = new GameObject("AnimeReviewCamera");
            var lightGo = new GameObject("AnimeReviewLight");
            var rt = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32);
            var tex = new Texture2D(width, height, TextureFormat.RGBA32, false);
            var prevActive = RenderTexture.active;
            try {
                Shader.SetGlobalVector("_StationSunDirection", new Vector4(0.35f, 0.78f, 0.52f, 0f));
                Shader.SetGlobalColor("_StationSunColor", new Color(1.0f, 0.97f, 0.92f, 1f));
                Shader.SetGlobalColor("_StationAmbientColor", new Color(0.76f, 0.78f, 0.84f, 1f));
                Shader.SetGlobalFloat("_StationNightFactor", 0f);

                populate(stage);

                var light = lightGo.AddComponent<Light>();
                light.type = LightType.Directional;
                light.intensity = 1.15f;
                light.color = new Color(1f, 0.98f, 0.95f);
                lightGo.transform.rotation = Quaternion.Euler(36f, -24f, 0f);

                var cam = camGo.AddComponent<Camera>();
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = new Color(0.86f, 0.89f, 0.93f, 1f);
                cam.fieldOfView = fov;
                cam.nearClipPlane = 0.05f;
                cam.farClipPlane = 50f;
                cam.targetTexture = rt;
                cam.transform.position = camPos;
                cam.transform.LookAt(lookAt, Vector3.up);
                cam.Render();

                RenderTexture.active = rt;
                tex.ReadPixels(new Rect(0, 0, width, height), 0, 0);
                tex.Apply(false, false);

                var pixels = tex.GetPixels32();
                int magenta = 0, nonBg = 0;
                for (int i = 0; i < pixels.Length; i++) {
                    var p = pixels[i];
                    if (p.r > 220 && p.g < 30 && p.b > 220) magenta++;
                    if (Math.Abs(p.r - 219) > 12 || Math.Abs(p.g - 227) > 12 || Math.Abs(p.b - 237) > 12) nonBg++;
                }
                Assert.AreEqual(0, magenta, $"Shader error magenta pixels detected in {Path.GetFileName(pngPath)}");
                Assert.Greater(nonBg, pixels.Length / 12, $"Rendered frame {Path.GetFileName(pngPath)} appears mostly empty");
                File.WriteAllBytes(pngPath, tex.EncodeToPNG());
            } finally {
                RenderTexture.active = prevActive;
                var camComp = camGo.GetComponent<Camera>();
                if (camComp != null) camComp.targetTexture = null;
                Object.DestroyImmediate(tex);
                Object.DestroyImmediate(rt);
                Object.DestroyImmediate(lightGo);
                Object.DestroyImmediate(camGo);
                Object.DestroyImmediate(stage);
            }
        }

        [Test]
        public void HumanLodPolicyAndLazyLodPacksEnforceDistanceHysteresisAndTriangleBudgets() {
            float fovScale = 2f * Mathf.Tan(45f * Mathf.Deg2Rad * 0.5f);
            var camPos = new Vector3(0f, 6f, -15f);

            // Perspective: 35 m stays near, 75 m drops to far, ~51 m sits in hysteresis band.
            Assert.IsFalse(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 20f), false, false));
            Assert.IsTrue(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 60f), false, false));
            Assert.IsFalse(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 36f), false, false));
            Assert.IsTrue(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 36f), false, true));
            Assert.IsTrue(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 0f), otherLevel: true, wasFar: false));
            Assert.IsFalse(HumanLodPolicy.UseFarLod(ModelDetailTier.High, true, in camPos, false, fovScale, new Vector3(0f, 0f, 120f), otherLevel: false, wasFar: true, isFollowed: true));
            Assert.IsTrue(HumanLodPolicy.UseFarLod(ModelDetailTier.Low, true, in camPos, false, fovScale, new Vector3(0f, 0f, 0f), false, false));
            Assert.AreEqual(SkinQuality.Bone4, HumanLodPolicy.SkinQualityFor(ModelDetailTier.High));
            Assert.AreEqual(SkinQuality.Bone2, HumanLodPolicy.SkinQualityFor(ModelDetailTier.Balanced));
            Assert.AreEqual(SkinQuality.Bone1, HumanLodPolicy.SkinQualityFor(ModelDetailTier.Low));

            // Verify lazy binary LOD pack loading against the baked AnimePeopleCatalogue.
            var cat = Resources.Load<AnimePeopleCatalogue>(AnimePeopleCatalogue.ResourcePath);
            Assert.IsNotNull(cat, "AnimePeopleCatalogue should be baked in Resources");
            try {
                Assert.IsTrue(cat.TryGetOutfit(AnimePersonBody.Woman, "commuter", out var highOutfit));
                Assert.IsTrue(cat.TryGetOutfitMesh(AnimePersonBody.Woman, "commuter", ModelDetailTier.Balanced, out var balOutfit));
                Assert.IsTrue(cat.TryGetOutfitMesh(AnimePersonBody.Woman, "commuter", ModelDetailTier.Low, out var lowOutfit));
                int hTris = highOutfit.mesh.triangles.Length / 3;
                int bTris = balOutfit.triangles.Length / 3;
                int lTris = lowOutfit.triangles.Length / 3;
                Assert.Less(lTris, bTris, "Low outfit tris should be < Balanced");
                Assert.Less(bTris, hTris, "Balanced outfit tris should be < High");
                Assert.LessOrEqual(lTris, Mathf.FloorToInt(hTris * 0.10f), $"Low outfit {lTris} > 10% of High {hTris}");

                Assert.IsTrue(cat.TryGetHair(AnimePersonBody.Woman, 0, false, out var highHair));
                Assert.IsTrue(cat.TryGetHairMesh(AnimePersonBody.Woman, 0, false, ModelDetailTier.Low, out var lowHair));
                Assert.LessOrEqual(lowHair.triangles.Length / 3, Mathf.FloorToInt((highHair.triangles.Length / 3) * 0.10f));

                Assert.IsTrue(cat.TryGetStaffUniform("guangzhou", AnimePersonBody.Woman, StaffRole.Security, out var highStaff));
                Assert.IsTrue(cat.TryGetStaffMesh("guangzhou", AnimePersonBody.Woman, StaffRole.Security, ModelDetailTier.Low, out var lowStaff));
                Assert.LessOrEqual(lowStaff.triangles.Length / 3, Mathf.FloorToInt((highStaff.mesh.triangles.Length / 3) * 0.10f));
            } finally {
                cat.ReleaseAllLodTiers();
            }
        }

        static int FindPassengerId(Func<AnimePersonSpec, bool> predicate) {
            for (int id = 1; id < 200000; id++) {
                var spec = AnimePeopleGenerator.GeneratePassenger(id);
                if (predicate(spec)) return id;
            }
            throw new InvalidOperationException("Could not find matching passenger simId");
        }

        static void AssertValidMesh(Mesh mesh, string label) {
            Assert.IsNotNull(mesh, "Null mesh: " + label);
            Assert.Greater(mesh.vertexCount, 20, "Degenerate mesh: " + label);
            Assert.Less(mesh.vertexCount, 65000, "Oversized mesh: " + label);
            var verts = mesh.vertices;
            for (int i = 0; i < verts.Length; i++) {
                Assert.IsTrue(float.IsFinite(verts[i].sqrMagnitude), "Non-finite vertex in " + label);
            }
            var weights = mesh.boneWeights;
            Assert.AreEqual(verts.Length, weights.Length, "BoneWeights length mismatch in " + label);
            for (int i = 0; i < weights.Length; i++) {
                float sum = weights[i].weight0 + weights[i].weight1 + weights[i].weight2 + weights[i].weight3;
                Assert.That(sum, Is.EqualTo(1f).Within(0.001f), "Unnormalized bone weight in " + label);
            }
        }
    }
}
