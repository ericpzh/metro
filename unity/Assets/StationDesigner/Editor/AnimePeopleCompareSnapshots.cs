using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using Metro.Build;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using Debug = UnityEngine.Debug;
using Object = UnityEngine.Object;

namespace Metro.Editor {
    /// <summary>
    /// Renders static multi-angle Unity URP snapshots (Front, 3/4, Side, Back) of canonical
    /// anime passengers and staff into <c>model/public/anime-people/compare/</c> along with a
    /// camera/pose manifest so the Web lab's side-by-side comparison page (<c>/anime-compare</c>)
    /// can render the exact same pose and camera angles live in Three.js for visual parity checks.
    /// </summary>
    public static class AnimePeopleCompareSnapshots {
        const int ImageSize = 1024;
        const float VerticalFov = 32f;

        static string DefaultOutputRoot =>
            Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "model", "public", "anime-people", "compare"));

        readonly struct CompareAngle {
            public readonly string Id;
            public readonly string Label;
            public readonly float AzimuthDeg;
            public CompareAngle(string id, string label, float azimuthDeg) {
                Id = id;
                Label = label;
                AzimuthDeg = azimuthDeg;
            }
        }

        static readonly CompareAngle[] Angles = {
            new CompareAngle("front", "Front / 正面 (0°)", 0f),
            new CompareAngle("three-quarter", "¾ View / 四分之三 (37°)", 37f),
            new CompareAngle("side", "Side / 侧面 (90°)", 90f),
            new CompareAngle("back", "Back / 背面 (180°)", 180f),
        };

        sealed class CompareSubject {
            public string Id;
            public string Title;
            public string Notes;
            public AnimePersonType Type;
            public AnimePersonBody Body;
            public string OutfitId;
            public string BagId;
            public int CutIndex;
            public AnimeHairColor HairColor;
            public string City;
            public StaffRole Role;
            public string ClipName;
            public float SampleTime;
        }

        static readonly CompareSubject[] Subjects = {
            new CompareSubject {
                Id = "woman-commuter-walk",
                Title = "Passenger · Lin (Cream shirt + Handbag · Walk)",
                Notes = "Adult female Daywear shirt with integrated fold shading, left handbag, black F08 hair, handle grip + walk stride",
                Type = AnimePersonType.Passenger,
                Body = AnimePersonBody.Woman,
                OutfitId = "cream-navy",
                BagId = "handbag-left",
                CutIndex = 7,
                HairColor = AnimeHairColor.Black,
                ClipName = "Walk",
                SampleTime = 0.28f,
            },
            new CompareSubject {
                Id = "woman-dyed-trench",
                Title = "Passenger · Lin (Honey Blonde · Streetwear Trench · Idle)",
                Notes = "Hairline-safe dyed hair shader (Honey blonde), flared trench coat, idle stance",
                Type = AnimePersonType.Passenger,
                Body = AnimePersonBody.Woman,
                OutfitId = "street-trench",
                BagId = "none",
                CutIndex = 2,
                HairColor = AnimeHairColor.HoneyBlonde,
                ClipName = "Idle",
                SampleTime = 0.0f,
            },
            new CompareSubject {
                Id = "man-commuter-daypack",
                Title = "Passenger · Jun (Commuter Jacket + Daypack · Walk)",
                Notes = "Adult male body proportions, backpack straps, M02 black hair, mid-walk stride",
                Type = AnimePersonType.Passenger,
                Body = AnimePersonBody.Man,
                OutfitId = "commuter",
                BagId = "daypack",
                CutIndex = 1,
                HairColor = AnimeHairColor.Black,
                ClipName = "Walk",
                SampleTime = 0.56f,
            },
            new CompareSubject {
                Id = "girl-skirt-sit",
                Title = "Passenger · Yui (Child · Blouse & Skirt · Sit)",
                Notes = "Child body proportions (1.25 m), flared skirt, purse-left, F05 twin ribbons, seated pose",
                Type = AnimePersonType.Passenger,
                Body = AnimePersonBody.Girl,
                OutfitId = "blouse-skirt",
                BagId = "purse-left",
                CutIndex = 4,
                HairColor = AnimeHairColor.Black,
                ClipName = "Sit",
                SampleTime = 4.0f,
            },
            new CompareSubject {
                Id = "staff-guangzhou-security",
                Title = "Staff · Lin (Guangzhou Security · Walk)",
                Notes = "Peaked cap + hat-compressed F07 black hair, uniform insignia, duty belt & radio",
                Type = AnimePersonType.Staff,
                Body = AnimePersonBody.Woman,
                CutIndex = 6,
                HairColor = AnimeHairColor.Black,
                City = "guangzhou",
                Role = StaffRole.Security,
                ClipName = "Walk",
                SampleTime = 0.28f,
            },
            new CompareSubject {
                Id = "staff-guangzhou-store",
                Title = "Staff · Lin (Guangzhou Store Clerk · Idle)",
                Notes = "Continuous shirt neckline, green apron + straps, seamless face lighting, F07 black hair",
                Type = AnimePersonType.Staff,
                Body = AnimePersonBody.Woman,
                CutIndex = 6,
                HairColor = AnimeHairColor.Black,
                City = "guangzhou",
                Role = StaffRole.Store,
                ClipName = "Idle",
                SampleTime = 0.0f,
            },
        };

        [MenuItem("Metro/Passengers/Export Unity vs Web Compare Snapshots")]
        public static void ExportMenu() => ExportAll(DefaultOutputRoot);

        /// <summary>Batchmode entry point: <c>-executeMethod Metro.Editor.AnimePeopleCompareSnapshots.ExportBatch</c>.</summary>
        public static void ExportBatch() => ExportAll(DefaultOutputRoot);

        /// <summary>CLI: <c>metro export_anime_compare_snapshots</c>.</summary>
        [CliGroupCommand("metro",
            "Render multi-angle Unity URP comparison snapshots into model/public/anime-people/compare/.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets" })]
        internal static ExitCode ExportAnimeCompareSnapshots(CommandContext cmd) {
            try {
                var result = ExportAll(DefaultOutputRoot);
                cmd.Result.Write(result);
                return ExitCode.Success;
            } catch (Exception error) {
                cmd.Log.Error("Failed to export anime compare snapshots: " + error);
                return ExitCode.Failed;
            }
        }

        public static JObject ExportAll(string outputRoot) {
            var sw = Stopwatch.StartNew();
            var catalogue = AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
            if (catalogue == null) {
                throw new InvalidOperationException("Missing AnimePeopleCatalogue at " + AnimePeopleCatalogue.AssetPath);
            }
            var shader = Shader.Find(AnimePeopleCatalogue.ShaderName);
            if (shader == null) {
                throw new InvalidOperationException("Missing shader " + AnimePeopleCatalogue.ShaderName);
            }

            Directory.CreateDirectory(outputRoot);

            // Resolve internal AnimeContactRig via reflection so Unity snapshots match live relaxed finger poses.
            var appAsm = typeof(Metro.App.Views.PassengerCrowdView).Assembly;
            var contactRigType = appAsm.GetType("Metro.App.Views.AnimeContactRig");
            var contactStructType = appAsm.GetType("Metro.App.Views.AnimeContact");
            var applyMethod = contactRigType?.GetMethod("Apply", BindingFlags.Public | BindingFlags.Instance);

            var subjectsJson = new JArray();
            int imageCount = 0;

            foreach (var subj in Subjects) {
                if (!catalogue.TryGetBody(subj.Body, out var bodyRig)) {
                    throw new InvalidOperationException("Missing body rig for " + subj.Body);
                }
                float height = bodyRig.baseHeightMetres;
                float targetY = height * 0.54f;
                float radius = height * 2.15f;
                float camOffsetY = height * 0.14f;

                string subjDir = Path.Combine(outputRoot, subj.Id);
                Directory.CreateDirectory(subjDir);

                bool hatCompressed = false;
                string bagColorHex = "#ffffff";
                Mesh bodyMesh;
                Texture2D bodyAtlas;

                if (subj.Type == AnimePersonType.Staff) {
                    var pack = Resources.Load<AnimeStaffCityPack>(AnimePeopleCatalogue.StaffPackResourcePrefix + subj.City);
                    if (pack == null || !pack.TryGet(subj.Body, subj.Role, out var staffAsset)) {
                        throw new InvalidOperationException($"Missing staff asset {subj.City}/{subj.Role}/{subj.Body}");
                    }
                    bodyMesh = staffAsset.mesh;
                    bodyAtlas = staffAsset.atlas;
                    var uSpec = StationStaffUniforms.For(subj.City, subj.Role);
                    hatCompressed = uSpec.Hat != StaffUniformHat.None;
                } else {
                    if (!catalogue.TryGetOutfit(subj.Body, subj.OutfitId, out var outfitAsset) ||
                        !AnimeOutfitCatalog.TryGet(subj.OutfitId, out var outfitDef)) {
                        throw new InvalidOperationException($"Missing outfit {subj.Body}/{subj.OutfitId}");
                    }
                    bodyMesh = outfitAsset.mesh;
                    bodyAtlas = outfitAsset.atlas;
                    hatCompressed = outfitDef.HasHat;
                    bagColorHex = $"#{outfitDef.BagColorHex:x6}";
                }

                catalogue.TryGetHair(subj.Body, subj.CutIndex, hatCompressed, out var hairMesh);
                catalogue.TryGetHairAtlas(subj.Body, subj.CutIndex, out var hairAtlas);
                Mesh bagMesh = null;
                if (subj.Type == AnimePersonType.Passenger && !string.IsNullOrEmpty(subj.BagId) && subj.BagId != "none") {
                    catalogue.TryGetBag(subj.Body, subj.BagId, out bagMesh);
                }

                var anglesJson = new JArray();
                RenderSubjectAngles(
                    subj, bodyRig, shader, bodyMesh, bodyAtlas, hairMesh, hairAtlas ?? catalogue.hairRamp,
                    bagMesh, catalogue.bagAtlas, bagColorHex,
                    targetY, radius, camOffsetY,
                    contactRigType, contactStructType, applyMethod,
                    subjDir, anglesJson);
                imageCount += Angles.Length;

                var specObj = new JObject {
                    ["type"] = subj.Type == AnimePersonType.Staff ? "staff" : "passenger",
                    ["body"] = AnimeHairCatalog.BodyKey(subj.Body),
                    ["cutIndex"] = subj.CutIndex,
                    ["hairColor"] = AnimeHairPalette.Get(subj.HairColor).Key,
                    ["hatCompressed"] = hatCompressed,
                    ["outfitId"] = subj.Type == AnimePersonType.Staff ? null : subj.OutfitId,
                    ["bagId"] = subj.Type == AnimePersonType.Staff ? "none" : (subj.BagId ?? "none"),
                    ["bagColorHex"] = bagColorHex,
                    ["city"] = subj.Type == AnimePersonType.Staff ? subj.City : null,
                    ["role"] = subj.Type == AnimePersonType.Staff ? StaffRoleNames.Key(subj.Role) : null,
                };

                subjectsJson.Add(new JObject {
                    ["id"] = subj.Id,
                    ["title"] = subj.Title,
                    ["notes"] = subj.Notes,
                    ["spec"] = specObj,
                    ["clipName"] = subj.ClipName,
                    ["sampleTime"] = subj.SampleTime,
                    ["camera"] = new JObject {
                        ["fov"] = VerticalFov,
                        ["targetY"] = Math.Round(targetY, 4),
                        ["radius"] = Math.Round(radius, 4),
                        ["camOffsetY"] = Math.Round(camOffsetY, 4),
                    },
                    ["angles"] = anglesJson,
                });
            }

            var manifest = new JObject {
                ["schemaVersion"] = 1,
                ["imageSize"] = ImageSize,
                ["backgroundHex"] = "#cadbd8",
                ["subjects"] = subjectsJson,
            };
            File.WriteAllText(Path.Combine(outputRoot, "manifest.json"), manifest.ToString(Formatting.Indented));

            sw.Stop();
            var summary = new JObject {
                ["status"] = "passed",
                ["outputRoot"] = outputRoot,
                ["subjects"] = Subjects.Length,
                ["images"] = imageCount,
                ["elapsedMs"] = sw.ElapsedMilliseconds,
            };
            Debug.Log($"ANIME_COMPARE_SNAPSHOTS_OK subjects={Subjects.Length} images={imageCount} elapsedMs={sw.ElapsedMilliseconds}");
            return summary;
        }

        static void RenderSubjectAngles(
            CompareSubject subj,
            AnimeBodyRigAsset bodyRig,
            Shader shader,
            Mesh bodyMesh,
            Texture2D bodyAtlas,
            Mesh hairMesh,
            Texture2D hairRamp,
            Mesh bagMesh,
            Texture2D bagAtlas,
            string bagColorHex,
            float targetY,
            float radius,
            float camOffsetY,
            Type contactRigType,
            Type contactStructType,
            MethodInfo applyMethod,
            string subjDir,
            JArray anglesJson) {
            var stage = new GameObject("CompareStage_" + subj.Id);
            var camGo = new GameObject("CompareCamera");
            var lightGo = new GameObject("CompareLight");
            var rt = new RenderTexture(ImageSize, ImageSize, 24, RenderTextureFormat.ARGB32) {
                antiAliasing = 4,
            };
            rt.Create();
            var resolveRt = new RenderTexture(ImageSize, ImageSize, 0, RenderTextureFormat.ARGB32);
            resolveRt.Create();
            var tex = new Texture2D(ImageSize, ImageSize, TextureFormat.RGBA32, false);
            var prevActive = RenderTexture.active;
            var createdMats = new List<Material>();
            var createdTextures = new List<Object>();
            try {
                Shader.SetGlobalFloat("_StationOutdoorNight", 0f);
                Shader.SetGlobalFloat("_StationNightFactor", 0f);
                Shader.SetGlobalVector("_SectionPlane", Vector4.zero);
                Shader.SetGlobalFloat("_SectionClip", 0f);

                // Instantiate rig and map 50 runtime bones in exact RuntimeBoneNames order.
                var rigGo = Object.Instantiate(bodyRig.rigPrefab, stage.transform);
                rigGo.transform.localPosition = Vector3.zero;
                rigGo.transform.localRotation = Quaternion.identity;
                rigGo.transform.localScale = Vector3.one;

                var byName = new Dictionary<string, Transform>(StringComparer.Ordinal);
                foreach (var t in rigGo.GetComponentsInChildren<Transform>(true)) byName[t.name] = t;
                var bones = new Transform[bodyRig.boneNames.Length];
                for (int i = 0; i < bones.Length; i++) bones[i] = byName[bodyRig.boneNames[i]];

                // Helper to attach one modular SkinnedMeshRenderer
                Material MakeMat(Texture2D atlas) {
                    var m = new Material(shader);
                    m.SetTexture("_Atlas", atlas);
                    m.SetColor("_BaseColor", Color.white);
                    m.SetColor("_TintColor", Color.white);
                    m.SetFloat("_Tone", 1f);
                    createdMats.Add(m);
                    return m;
                }

                SkinnedMeshRenderer bodySkin = null;
                void AddPart(string name, Mesh mesh, Texture2D atlas, bool applyDye, Color? tint = null) {
                    if (mesh == null || atlas == null) return;
                    var go = new GameObject(name);
                    go.transform.SetParent(rigGo.transform, false);
                    var smr = go.AddComponent<SkinnedMeshRenderer>();
                    if (name == "Body") bodySkin = smr;
                    smr.sharedMesh = mesh;
                    smr.bones = bones;
                    smr.rootBone = bones[0];
                    smr.updateWhenOffscreen = true;
                    smr.sharedMaterial = MakeMat(atlas);
                    var mpb = new MaterialPropertyBlock();
                    if (applyDye) AnimeHairPalette.ApplyToPropertyBlock(mpb, subj.HairColor);
                    if (tint.HasValue) mpb.SetColor("_TintColor", tint.Value);
                    smr.SetPropertyBlock(mpb);
                }

                var hiResBodyAtlas = AnimePeopleStudioCapture.LoadFullResolutionLinearAtlas(bodyAtlas, createdTextures);
                var hiResBagAtlas = bagMesh != null
                    ? AnimePeopleStudioCapture.LoadFullResolutionLinearAtlas(bagAtlas, createdTextures)
                    : null;

                var hiResHairAtlas = hairRamp != null
                    ? AnimePeopleStudioCapture.LoadFullResolutionLinearAtlas(hairRamp, createdTextures)
                    : null;

                AddPart("Body", bodyMesh, hiResBodyAtlas, applyDye: true);
                AddPart("Hair", hairMesh, hiResHairAtlas ?? hairRamp, applyDye: true);
                if (bagMesh != null && hiResBagAtlas != null && ColorUtility.TryParseHtmlString(bagColorHex, out var bagCol)) {
                    AddPart("Bag", bagMesh, hiResBagAtlas, applyDye: false, tint: bagCol);
                }

                // Sample the exact clip at SampleTime
                var clip = bodyRig.Clip(subj.ClipName);
                if (clip == null) throw new InvalidOperationException($"Missing clip {subj.ClipName} on {subj.Body}");
                clip.SampleAnimation(rigGo, Mathf.Clamp(subj.SampleTime, 0f, Mathf.Max(0f, clip.length - 0.0001f)));

                // Apply Unity's live AnimeContactRig relaxed finger curl & wrist orient
                if (contactRigType != null && contactStructType != null && applyMethod != null) {
                    var contactRig = Activator.CreateInstance(contactRigType, rigGo.transform, bones);
                    var emptyContact = Activator.CreateInstance(contactStructType);
                    bool neutral = subj.ClipName == "Idle" || subj.ClipName.StartsWith("Walk", StringComparison.Ordinal);
                    applyMethod.Invoke(contactRig, new[] { emptyContact, (object)neutral, subj.BagId });
                }

                AnimeSkirtDrape.Apply(bodySkin, bones, subj.ClipName, subj.BagId);

                // Studio directional light matching Three.js uLightDir = (-0.45, 0.72, 0.53) mirrored to Unity LH (+0.45, 0.72, 0.53)
                var light = lightGo.AddComponent<Light>();
                light.type = LightType.Directional;
                light.intensity = 1.0f;
                light.color = new Color(1.0f, 0.98f, 0.94f);
                lightGo.transform.rotation = Quaternion.LookRotation(new Vector3(-0.45f, -0.72f, -0.53f).normalized, Vector3.up);

                // Background color #cadbd8 (exact match with model/src/anime-people/main.js)
                ColorUtility.TryParseHtmlString("#cadbd8", out var bgColor);
                var cam = camGo.AddComponent<Camera>();
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = bgColor;
                cam.fieldOfView = VerticalFov;
                cam.nearClipPlane = 0.05f;
                cam.farClipPlane = 50f;
                cam.targetTexture = rt;
                cam.allowMSAA = true;

                var lookAt = new Vector3(0f, targetY, 0f);
                foreach (var ang in Angles) {
                    float rad = ang.AzimuthDeg * Mathf.Deg2Rad;
                    // Mirror X vs Three.js RH so Unity LH views the exact same physical side of the character.
                    cam.transform.position = new Vector3(-Mathf.Sin(rad) * radius, targetY + camOffsetY, Mathf.Cos(rad) * radius);
                    cam.transform.LookAt(lookAt, Vector3.up);
                    cam.Render();

                    // Resolve MSAA render target before ReadPixels
                    Graphics.Blit(rt, resolveRt);
                    RenderTexture.active = resolveRt;
                    tex.ReadPixels(new Rect(0, 0, ImageSize, ImageSize), 0, 0);
                    tex.Apply(false, false);

                    string fileName = $"{ang.Id}.png";
                    string fullPath = Path.Combine(subjDir, fileName);
                    File.WriteAllBytes(fullPath, tex.EncodeToPNG());

                    anglesJson.Add(new JObject {
                        ["id"] = ang.Id,
                        ["label"] = ang.Label,
                        ["azimuthDeg"] = ang.AzimuthDeg,
                        ["unityImage"] = $"{subj.Id}/{fileName}",
                    });
                }
            } finally {
                RenderTexture.active = prevActive;
                var camComp = camGo.GetComponent<Camera>();
                if (camComp != null) camComp.targetTexture = null;
                foreach (var m in createdMats) Object.DestroyImmediate(m);
                foreach (var t in createdTextures) Object.DestroyImmediate(t);
                Object.DestroyImmediate(tex);
                Object.DestroyImmediate(resolveRt);
                Object.DestroyImmediate(rt);
                Object.DestroyImmediate(lightGo);
                Object.DestroyImmediate(camGo);
                Object.DestroyImmediate(stage);
            }
        }
    }
}
