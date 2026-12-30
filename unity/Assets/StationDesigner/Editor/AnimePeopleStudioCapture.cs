using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using Metro.App;
using Metro.App.Views;
using Metro.Build;
using Metro.Persistence;
using Metro.View;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Unity.Collections;
using Unity.Pipeline.Commands;
using UnityEditor;
using UnityEngine;
using UnityEngine.Experimental.Rendering;
using UnityEngine.Rendering;
using Debug = UnityEngine.Debug;
using Object = UnityEngine.Object;

namespace Metro.Editor {
    /// <summary>
    /// High-resolution, deterministic Unity URP studio renderer for the anime people preview website
    /// (<c>model/anime-people.html</c>) and batch CLI (<c>npm run capture:anime-unity</c>).
    ///
    /// Supports ALL human models (all 4 passenger bodies, 35 outfits, 10 hairstyles + hat compression,
    /// 7 hair colors, 11 bags; all 2 staff bodies x 12 cities x 7 roles) and ALL 36 animations
    /// (46 baked clips + Stairs Up/Down IK + Escalator Up/Down rail IK + Gate/Vending/TVM/Lift contact IK
    /// + all 14 <see cref="StationStaffWorkPoser"/> occupations + live keyboard finger typing + seated skirt drape).
    ///
    /// Renders up to 4096x4096 PNG stills and 2160x2160 / 3840x2160 visually lossless H.264 MP4 animations
    /// (up to 8x MSAA) via <see cref="AsyncGPUReadback"/> piped directly into <c>ffmpeg</c> stdin,
    /// with per-frame <see cref="SkinnedMeshRenderer"/> matrix refresh so EditMode captures never freeze limbs.
    /// </summary>
    public static class AnimePeopleStudioCapture {
        public const int MaxStillEdge = 4096;
        public const int MaxVideoWidth = 3840;
        public const int MaxVideoHeight = 2160;
        public const int DefaultSize = 2160;
        public const int DefaultFps = 30;
        public const int DefaultCrf = 14;
        const float DefaultFov = 32f;
        const float StairRun = 3.5f;
        const float StairRise = 2.5f;
        const float StairDuration = 5.2f;

        static readonly (string Id, string Label, float AzimuthDeg)[] TurnaroundAngles = {
            ("front", "Front (0°)", 0f),
            ("three-quarter", "3/4 View (37°)", 37f),
            ("side", "Side (90°)", 90f),
            ("back", "Back (180°)", 180f),
        };

        // Cached reflection handles for internal Metro.App.Views.AnimeContactRig / AnimeContact.
        sealed class ContactReflection {
            public readonly Type RigType;
            public readonly Type ContactType;
            public readonly Type KindType;
            public readonly MethodInfo ApplyMethod;
            public readonly MethodInfo StaffMethod;
            public readonly MethodInfo ApplySeatedBagMethod;
            public readonly MethodInfo ApplyWashPoseMethod;
            public readonly PropertyInfo StrideScaleProp;
            public readonly FieldInfo ModeField;
            public readonly FieldInfo TargetField;
            public readonly FieldInfo DirectionField;
            public readonly FieldInfo AmountField;
            public readonly FieldInfo SideField;
            public readonly FieldInfo RunField;
            public readonly FieldInfo RiseField;
            public readonly FieldInfo AlongField;
            public readonly FieldInfo StartYField;
            public readonly bool Ready;

            public ContactReflection() {
                var appAsm = typeof(PassengerCrowdView).Assembly;
                RigType = appAsm.GetType("Metro.App.Views.AnimeContactRig");
                ContactType = appAsm.GetType("Metro.App.Views.AnimeContact");
                KindType = ContactType?.GetNestedType("Kind", BindingFlags.Public | BindingFlags.NonPublic);
                ApplyMethod = RigType?.GetMethod("Apply", BindingFlags.Public | BindingFlags.Instance);
                StaffMethod = RigType?.GetMethod("Staff", BindingFlags.Public | BindingFlags.Instance);
                ApplySeatedBagMethod = RigType?.GetMethod("ApplySeatedBag", BindingFlags.Public | BindingFlags.Instance);
                ApplyWashPoseMethod = RigType?.GetMethod("ApplyWashPose", BindingFlags.Public | BindingFlags.Instance);
                StrideScaleProp = RigType?.GetProperty("StrideScale", BindingFlags.Public | BindingFlags.Instance);
                ModeField = ContactType?.GetField("Mode");
                TargetField = ContactType?.GetField("Target");
                DirectionField = ContactType?.GetField("Direction");
                AmountField = ContactType?.GetField("Amount");
                SideField = ContactType?.GetField("Side");
                RunField = ContactType?.GetField("Run");
                RiseField = ContactType?.GetField("Rise");
                AlongField = ContactType?.GetField("Along");
                StartYField = ContactType?.GetField("StartY");
                Ready = RigType != null && ContactType != null && KindType != null && ApplyMethod != null;
            }

            public object CreateRig(Transform root, Transform[] bones) =>
                Ready ? Activator.CreateInstance(RigType, root, bones) : null;

            public float GetStrideScale(object rig) =>
                rig != null && StrideScaleProp != null ? (float)StrideScaleProp.GetValue(rig) : 1f;

            public object CreateContact(
                string kindName = "None",
                Vector3 target = default,
                Vector3 direction = default,
                float amount = 0f,
                float side = 0f,
                float run = 0f,
                float rise = 0f,
                float along = 0f,
                float startY = 0f) {
                if (!Ready) return null;
                object c = Activator.CreateInstance(ContactType);
                ModeField?.SetValue(c, Enum.Parse(KindType, kindName));
                TargetField?.SetValue(c, target);
                DirectionField?.SetValue(c, direction);
                AmountField?.SetValue(c, amount);
                SideField?.SetValue(c, side);
                RunField?.SetValue(c, run);
                RiseField?.SetValue(c, rise);
                AlongField?.SetValue(c, along);
                StartYField?.SetValue(c, startY);
                return c;
            }

            public void Apply(object rig, object contact, bool neutral, string bag) {
                if (rig != null && contact != null && ApplyMethod != null) {
                    ApplyMethod.Invoke(rig, new[] { contact, (object)neutral, bag });
                }
            }

            public void Staff(object rig, StaffTask task, float seconds, bool walking) {
                if (rig != null && StaffMethod != null) {
                    StaffMethod.Invoke(rig, new object[] { task, seconds, walking });
                }
            }

            public void ApplySeatedBag(object rig, string bag, string clipName) {
                if (rig != null && ApplySeatedBagMethod != null) {
                    ApplySeatedBagMethod.Invoke(rig, new object[] { bag, clipName });
                }
            }

            public void ApplyWashPose(object rig, string bag, string clipName) {
                if (rig != null && ApplyWashPoseMethod != null) {
                    ApplyWashPoseMethod.Invoke(rig, new object[] { bag, clipName });
                }
            }
        }

        static ContactReflection cachedContactRefl;
        static ContactReflection ContactRefl => cachedContactRefl ??= new ContactReflection();

        /// <summary>Live Editor Pipeline CLI: <c>metro capture_anime_studio --request &lt;jsonPath&gt;</c>.</summary>
        [CliGroupCommand("metro",
            "Render high-resolution Unity URP still(s) or MP4 animation for any anime human model and action.",
            Effect = CommandEffect.Destructive, Tags = new[] { "assets", "capture" })]
        internal static ExitCode CaptureAnimeStudio(
            CommandContext cmd,
            [CliArg("request", "Path to JSON capture request (single job or { jobs: [...] }).")] string requestPath = null) {
            try {
                if (string.IsNullOrWhiteSpace(requestPath)) {
                    cmd.Log.Error("Missing required --request <jsonPath> argument.");
                    return ExitCode.Failed;
                }
                var result = ExecuteRequestFile(requestPath);
                cmd.Result.Write(result);
                return ExitCode.Success;
            } catch (Exception error) {
                cmd.Log.Error("AnimePeopleStudioCapture failed: " + error);
                return ExitCode.Failed;
            }
        }

        /// <summary>Batchmode entry point: reads request JSON path from <c>METRO_ANIME_CAPTURE_REQUEST</c>.</summary>
        public static void CaptureFromFileBatch() {
            string requestPath = Environment.GetEnvironmentVariable("METRO_ANIME_CAPTURE_REQUEST");
            if (string.IsNullOrWhiteSpace(requestPath)) {
                throw new InvalidOperationException("METRO_ANIME_CAPTURE_REQUEST environment variable is not set.");
            }
            var result = ExecuteRequestFile(requestPath);
            string resultPath = Environment.GetEnvironmentVariable("METRO_ANIME_CAPTURE_RESULT");
            if (!string.IsNullOrWhiteSpace(resultPath)) {
                string dir = Path.GetDirectoryName(resultPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(resultPath, result.ToString(Formatting.Indented));
            }
            Debug.Log("ANIME_STUDIO_CAPTURE_OK " + result.ToString(Formatting.None));
        }

        public static JObject ExecuteRequestFile(string requestPath) {
            string full = Path.GetFullPath(requestPath);
            if (!File.Exists(full)) {
                throw new FileNotFoundException("Capture request JSON not found: " + full);
            }
            var root = JObject.Parse(File.ReadAllText(full));
            return ExecuteRequest(root);
        }

        sealed class RenderSurfacePool : IDisposable {
            public RenderTexture MsaaRt { get; private set; }
            public RenderTexture ResolveRt { get; private set; }
            public byte[] Readback { get; private set; }
            public int Width { get; private set; }
            public int Height { get; private set; }
            public int Msaa { get; private set; }

            public void Ensure(int width, int height, int msaa) {
                if (MsaaRt != null && ResolveRt != null && Width == width && Height == height && Msaa == msaa) {
                    return;
                }
                Dispose();
                Width = width;
                Height = height;
                Msaa = msaa;
                MsaaRt = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32) {
                    antiAliasing = msaa,
                };
                MsaaRt.Create();
                ResolveRt = new RenderTexture(width, height, 0, RenderTextureFormat.ARGB32);
                ResolveRt.Create();
                Readback = new byte[width * height * 4];
            }

            public void Dispose() {
                if (ResolveRt != null) { ResolveRt.Release(); Object.DestroyImmediate(ResolveRt); ResolveRt = null; }
                if (MsaaRt != null) { MsaaRt.Release(); Object.DestroyImmediate(MsaaRt); MsaaRt = null; }
                Readback = null;
                Width = Height = Msaa = 0;
            }
        }

        public static JObject ExecuteRequest(JObject root) {
            var sw = Stopwatch.StartNew();
            var catalogue = AssetDatabase.LoadAssetAtPath<AnimePeopleCatalogue>(AnimePeopleCatalogue.AssetPath);
            if (catalogue == null) {
                throw new InvalidOperationException("Missing AnimePeopleCatalogue at " + AnimePeopleCatalogue.AssetPath);
            }
            var shader = Shader.Find(AnimePeopleCatalogue.ShaderName);
            if (shader == null) {
                throw new InvalidOperationException("Missing shader " + AnimePeopleCatalogue.ShaderName);
            }

            using var surfaces = new RenderSurfacePool();

            if (root["jobs"] is JArray jobsArr) {
                var results = new JArray();
                string batchProgressPath = (string)root["progressPath"];
                for (int i = 0; i < jobsArr.Count; i++) {
                    var job = (JObject)jobsArr[i];
                    WriteProgress(batchProgressPath, i, jobsArr.Count, "batch", $"Job {i + 1}/{jobsArr.Count}: {(string)job["action"]}");
                    var res = ExecuteSingleJob(job, catalogue, shader, surfaces);
                    WriteJobSidecarMeta(job, res);
                    results.Add(res);
                    GL.Flush();
                    string jMode = ((string)job["mode"] ?? "").ToLowerInvariant();
                    if (jMode == "orbit360" || (i + 1) % 12 == 0) {
                        Resources.UnloadUnusedAssets();
                        GC.Collect();
                    }
                }
                WriteProgress(batchProgressPath, jobsArr.Count, jobsArr.Count, "done", "Complete");
                sw.Stop();
                return new JObject {
                    ["status"] = "passed",
                    ["count"] = results.Count,
                    ["elapsedMs"] = sw.ElapsedMilliseconds,
                    ["results"] = results,
                };
            }

            var single = ExecuteSingleJob(root, catalogue, shader, surfaces);
            sw.Stop();
            single["elapsedMs"] = sw.ElapsedMilliseconds;
            WriteJobSidecarMeta(root, single);
            return single;
        }

        static void WriteJobSidecarMeta(JObject job, JObject res) {
            string metaPath = (string)job["metaPath"];
            if (string.IsNullOrWhiteSpace(metaPath) || !(job["metaBase"] is JObject baseObj)) return;
            try {
                var merged = (JObject)baseObj.DeepClone();
                merged["capturedAt"] = DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture);
                if (res["width"] != null) merged["width"] = res["width"];
                if (res["height"] != null) merged["height"] = res["height"];
                if (res["msaa"] != null) merged["msaa"] = res["msaa"];
                if (res["fps"] != null) merged["fps"] = res["fps"];
                if (res["frames"] != null) merged["frames"] = res["frames"];
                if (res["duration"] != null) merged["duration"] = res["duration"];
                if (res["loop"] != null) merged["loop"] = res["loop"];
                if (res["bytes"] != null) merged["bytes"] = res["bytes"];
                if (res["elapsedMs"] != null) merged["elapsedMs"] = res["elapsedMs"];
                if (res["angles"] is JArray resAngles && merged["angles"] is JArray baseAngles) {
                    for (int i = 0; i < Math.Min(resAngles.Count, baseAngles.Count); i++) {
                        if (resAngles[i]?["bytes"] != null && baseAngles[i] is JObject bo) {
                            bo["bytes"] = resAngles[i]["bytes"];
                        }
                    }
                }
                string tmp = metaPath + ".tmp";
                File.WriteAllText(tmp, merged.ToString(Formatting.Indented));
                if (File.Exists(metaPath)) File.Delete(metaPath);
                File.Move(tmp, metaPath);
            } catch {
                // Best-effort incremental cache indexing.
            }
        }

        static JObject ExecuteSingleJob(JObject req, AnimePeopleCatalogue catalogue, Shader shader, RenderSurfacePool surfaces) {
            var sw = Stopwatch.StartNew();
            string mode = ((string)req["mode"] ?? "still").Trim().ToLowerInvariant();
            string outputPath = Path.GetFullPath((string)req["outputPath"] ?? throw new InvalidOperationException("Missing outputPath"));
            string progressPath = (string)req["progressPath"];
            string bgHex = (string)req["backgroundHex"] ?? "#cadbd8";

            bool isVideoMode = mode == "video" || mode == "orbit360";
            int width = Mathf.Clamp((int?)req["width"] ?? DefaultSize, 256, isVideoMode ? MaxVideoWidth : MaxStillEdge);
            int height = Mathf.Clamp((int?)req["height"] ?? DefaultSize, 256, isVideoMode ? MaxVideoHeight : MaxStillEdge);
            // H.264 yuv420p requires even dimensions.
            if (isVideoMode) {
                width = (width / 2) * 2;
                height = (height / 2) * 2;
            }
            int requestedMsaa = (int?)req["msaa"] ?? 8;
            int msaa = ResolveSupportedMsaa(width, height, requestedMsaa);
            int fps = Mathf.Clamp((int?)req["fps"] ?? DefaultFps, 12, 60);
            int crf = Mathf.Clamp((int?)req["crf"] ?? DefaultCrf, 10, 28);

            var specObj = req["spec"] as JObject ?? throw new InvalidOperationException("Missing spec object");
            string actionId = (string)req["action"] ?? "Walk";
            string handSuffix = (string)req["handSuffix"] ?? "";
            bool showEquipment = (bool?)req["showEquipment"] ?? true;
            float sampleTime = (float?)req["sampleTime"] ?? 0f;
            float? requestedDuration = req["duration"] != null && req["duration"].Type != JTokenType.Null
                ? (float)req["duration"]
                : (float?)null;
            var camObj = req["camera"] as JObject;

            var spec = ParseSpec(specObj);
            if (!catalogue.TryGetBody(spec.Body, out var bodyRig)) {
                throw new InvalidOperationException("Missing body rig for " + spec.Body);
            }

            ResolveCharacterAssets(catalogue, spec, out var bodyMesh, out var bodyAtlas, out var hairMesh, out var bagMesh, out string bagColorHex);

            var stage = new GameObject("AnimeStudioCaptureStage") { hideFlags = HideFlags.HideAndDontSave };
            var camGo = new GameObject("AnimeStudioCaptureCamera") { hideFlags = HideFlags.HideAndDontSave };
            var keyLightGo = new GameObject("AnimeStudioCaptureKeyLight") { hideFlags = HideFlags.HideAndDontSave };
            var fillLightGo = new GameObject("AnimeStudioCaptureFillLight") { hideFlags = HideFlags.HideAndDontSave };
            var createdMats = new List<Material>();
            var createdObjects = new List<Object>();

            try {
                // Ensure clean daylight studio shader globals (no night tint, no section cutaway).
                Shader.SetGlobalFloat("_StationOutdoorNight", 0f);
                Shader.SetGlobalFloat("_StationNightFactor", 0f);
                Shader.SetGlobalVector("_SectionPlane", Vector4.zero);
                Shader.SetGlobalFloat("_SectionClip", 0f);
                Shader.SetGlobalVector("_StationSunDirection", new Vector4(0.45f, 0.72f, 0.53f, 0f));
                Shader.SetGlobalColor("_StationSunColor", new Color(1.0f, 0.98f, 0.94f, 1f));
                Shader.SetGlobalColor("_StationAmbientColor", new Color(0.80f, 0.84f, 0.86f, 1f));

                // Build studio floor plane matching #cadbd8 backdrop so contact shadows & props sit cleanly.
                var floorGo = GameObject.CreatePrimitive(PrimitiveType.Plane);
                floorGo.name = "StudioFloor";
                floorGo.hideFlags = HideFlags.HideAndDontSave;
                floorGo.transform.SetParent(stage.transform, false);
                floorGo.transform.localScale = new Vector3(12f, 1f, 12f);
                floorGo.transform.localPosition = new Vector3(0f, -0.004f, 0f);
                var floorCol = floorGo.GetComponent<Collider>();
                if (floorCol != null) Object.DestroyImmediate(floorCol);
                ColorUtility.TryParseHtmlString(bgHex, out var bgColor);
                var floorShader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Standard");
                if (floorShader != null) {
                    var floorMat = new Material(floorShader);
                    if (floorMat.HasProperty("_BaseColor")) floorMat.SetColor("_BaseColor", bgColor);
                    if (floorMat.HasProperty("_Color")) floorMat.SetColor("_Color", bgColor);
                    createdMats.Add(floorMat);
                    floorGo.GetComponent<Renderer>().sharedMaterial = floorMat;
                }

                // Instantiate character rig + 50-bone map.
                var rigGo = Object.Instantiate(bodyRig.rigPrefab, stage.transform);
                rigGo.name = "CapturedRig";
                rigGo.hideFlags = HideFlags.HideAndDontSave;
                rigGo.transform.localPosition = Vector3.zero;
                rigGo.transform.localRotation = Quaternion.identity;
                rigGo.transform.localScale = Vector3.one;

                var byName = new Dictionary<string, Transform>(StringComparer.Ordinal);
                foreach (var t in rigGo.GetComponentsInChildren<Transform>(true)) byName[t.name] = t;
                var bones = new Transform[bodyRig.boneNames.Length];
                var bindPositions = new Vector3[bones.Length];
                for (int i = 0; i < bones.Length; i++) {
                    bones[i] = byName[bodyRig.boneNames[i]];
                    bindPositions[i] = bones[i].localPosition;
                }

                var skins = new List<SkinnedMeshRenderer>(3);
                SkinnedMeshRenderer bodySkin = null;

                Material MakePartMat(Texture2D atlas) {
                    var m = new Material(shader);
                    m.SetTexture("_Atlas", atlas);
                    m.SetColor("_BaseColor", Color.white);
                    m.SetColor("_TintColor", Color.white);
                    m.SetFloat("_Tone", 1f);
                    createdMats.Add(m);
                    return m;
                }

                void AttachPart(string name, Mesh mesh, Texture2D atlas, bool applyDye, Color? tint = null) {
                    if (mesh == null || atlas == null) return;
                    var go = new GameObject(name) { hideFlags = HideFlags.HideAndDontSave };
                    go.transform.SetParent(rigGo.transform, false);
                    var smr = go.AddComponent<SkinnedMeshRenderer>();
                    if (name == "Body") bodySkin = smr;
                    smr.sharedMesh = mesh;
                    smr.bones = bones;
                    smr.rootBone = bones[0];
                    smr.updateWhenOffscreen = true;
                    smr.forceMatrixRecalculationPerRender = true;
                    smr.sharedMaterial = MakePartMat(atlas);
                    var mpb = new MaterialPropertyBlock();
                    if (applyDye) AnimeHairPalette.ApplyToPropertyBlock(mpb, spec.HairColor);
                    if (tint.HasValue) mpb.SetColor("_TintColor", tint.Value);
                    smr.SetPropertyBlock(mpb);
                    skins.Add(smr);
                }

                var hiResBodyAtlas = LoadFullResolutionLinearAtlas(bodyAtlas, createdObjects);
                catalogue.TryGetHairAtlas(spec.Body, spec.CutIndex, out var hairAtlasTex);
                var hiResHairAtlas = LoadFullResolutionLinearAtlas(hairAtlasTex ?? catalogue.hairRamp, createdObjects);
                var hiResBagAtlas = bagMesh != null ? LoadFullResolutionLinearAtlas(catalogue.bagAtlas, createdObjects) : null;

                AttachPart("Body", bodyMesh, hiResBodyAtlas, applyDye: true);
                AttachPart("Hair", hairMesh, hiResHairAtlas ?? catalogue.hairRamp, applyDye: true);
                if (bagMesh != null && hiResBagAtlas != null && ColorUtility.TryParseHtmlString(bagColorHex, out var bagCol)) {
                    AttachPart("Bag", bagMesh, hiResBagAtlas, applyDye: false, tint: bagCol);
                }

                var contactRig = ContactRefl.CreateRig(rigGo.transform, bones);
                var staffBones = StaffRigBones.Bind(rigGo.transform);

                // Spawn optional studio equipment prop for this action.
                var propHost = new GameObject("StudioEquipment") { hideFlags = HideFlags.HideAndDontSave };
                propHost.transform.SetParent(stage.transform, false);
                var equipState = showEquipment
                    ? SpawnActionEquipment(actionId, propHost.transform, createdMats)
                    : default;

                // Studio lights matching AnimePeopleCompareSnapshots + gentle fill for props.
                var keyLight = keyLightGo.AddComponent<Light>();
                keyLight.type = LightType.Directional;
                keyLight.intensity = 1.05f;
                keyLight.color = new Color(1.0f, 0.98f, 0.94f);
                keyLightGo.transform.rotation = Quaternion.LookRotation(new Vector3(-0.45f, -0.72f, -0.53f).normalized, Vector3.up);

                var fillLight = fillLightGo.AddComponent<Light>();
                fillLight.type = LightType.Directional;
                fillLight.intensity = 0.25f;
                fillLight.color = new Color(0.92f, 0.96f, 1.0f);
                fillLightGo.transform.rotation = Quaternion.LookRotation(new Vector3(0.55f, -0.40f, 0.65f).normalized, Vector3.up);

                // Reuse pooled RenderTextures across the entire batch (prevents D3D12 resource-barrier churn).
                surfaces.Ensure(width, height, msaa);
                var msaaRt = surfaces.MsaaRt;
                var resolveRt = surfaces.ResolveRt;
                var readback = surfaces.Readback;

                var cam = camGo.AddComponent<Camera>();
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = bgColor;
                cam.fieldOfView = (float?)camObj?["fov"] ?? DefaultFov;
                cam.nearClipPlane = 0.05f;
                cam.farClipPlane = 80f;
                cam.aspect = (float)width / height;
                cam.targetTexture = msaaRt;
                cam.allowMSAA = msaa > 1;
                cam.allowHDR = false;

                float duration = requestedDuration ?? ResolveActionDuration(actionId, bodyRig, handSuffix);

                void RenderReadback(bool validateFrame) {
                    RefreshSkinnedMeshes(skins);
                    cam.Render();
                    Graphics.Blit(msaaRt, resolveRt);
                    var gpuReq = AsyncGPUReadback.Request(resolveRt, 0, TextureFormat.RGBA32);
                    gpuReq.WaitForCompletion();
                    if (gpuReq.hasError) {
                        throw new InvalidOperationException("AsyncGPUReadback failed during studio capture.");
                    }
                    NativeArray<byte> data = gpuReq.GetData<byte>();
                    data.CopyTo(readback);
                    if (validateFrame) {
                        ValidateCapturedPixels(readback, width, height, bgColor, actionId);
                    }
                }

                if (mode == "still") {
                    WriteProgress(progressPath, 0, 1, "rendering", $"Rendering {width}x{height} ({msaa}x MSAA) still...");
                    PoseActionAtTime(
                        actionId, handSuffix, sampleTime, duration, showEquipment,
                        bodyRig, rigGo, bones, bindPositions, bodySkin, spec,
                        contactRig, staffBones, equipState);
                    ApplyCamera(cam, camObj, bodyRig.baseHeightMetres, rigGo.transform.position, overrideAzimuthDeg: null);
                    RenderReadback(validateFrame: true);
                    WritePngAtomic(outputPath, readback, width, height);
                    WriteProgress(progressPath, 1, 1, "done", "Still captured");
                    sw.Stop();
                    return new JObject {
                        ["status"] = "passed",
                        ["mode"] = "still",
                        ["outputPath"] = outputPath,
                        ["width"] = width,
                        ["height"] = height,
                        ["msaa"] = msaa,
                        ["action"] = actionId,
                        ["sampleTime"] = sampleTime,
                        ["duration"] = duration,
                        ["bytes"] = new FileInfo(outputPath).Length,
                        ["elapsedMs"] = sw.ElapsedMilliseconds,
                    };
                }

                if (mode == "turnaround" || mode == "orbit360-still") {
                    Directory.CreateDirectory(outputPath);
                    var anglesList = ParseAngles(req["angles"] as JArray, defaultOrbitCount: mode == "orbit360-still" ? 12 : 4);
                    var filesJson = new JArray();
                    PoseActionAtTime(
                        actionId, handSuffix, sampleTime, duration, showEquipment,
                        bodyRig, rigGo, bones, bindPositions, bodySkin, spec,
                        contactRig, staffBones, equipState);
                    long totalBytes = 0;
                    for (int ai = 0; ai < anglesList.Count; ai++) {
                        var ang = anglesList[ai];
                        WriteProgress(progressPath, ai, anglesList.Count, "rendering", $"Rendering {ang.Label} ({width}x{height})...");
                        ApplyCamera(cam, camObj, bodyRig.baseHeightMetres, rigGo.transform.position, overrideAzimuthDeg: ang.AzimuthDeg);
                        RenderReadback(validateFrame: ai == 0);
                        string pngFile = Path.Combine(outputPath, $"{ang.Id}.png");
                        WritePngAtomic(pngFile, readback, width, height);
                        long sz = new FileInfo(pngFile).Length;
                        totalBytes += sz;
                        filesJson.Add(new JObject {
                            ["id"] = ang.Id,
                            ["label"] = ang.Label,
                            ["azimuthDeg"] = ang.AzimuthDeg,
                            ["path"] = pngFile,
                            ["bytes"] = sz,
                        });
                    }
                    WriteProgress(progressPath, anglesList.Count, anglesList.Count, "done", "360° still orbit captured");
                    sw.Stop();
                    return new JObject {
                        ["status"] = "passed",
                        ["mode"] = mode,
                        ["outputPath"] = outputPath,
                        ["width"] = width,
                        ["height"] = height,
                        ["msaa"] = msaa,
                        ["action"] = actionId,
                        ["sampleTime"] = sampleTime,
                        ["duration"] = duration,
                        ["bytes"] = totalBytes,
                        ["angles"] = filesJson,
                        ["elapsedMs"] = sw.ElapsedMilliseconds,
                    };
                }

                if (mode == "video" || mode == "orbit360") {
                    bool isLoop = IsLoopAction(actionId, bodyRig, handSuffix);
                    int totalFrames = Mathf.Max(2, Mathf.RoundToInt(duration * fps));
                    // Cap single video length safely so runaway parameters can't hang the editor.
                    totalFrames = Mathf.Min(totalFrames, 720);

                    long CaptureOneMp4(string mp4Path, float? overrideAzimuthDeg, int progressOffset, int progressTotal, string angleTag) {
                        string outDir = Path.GetDirectoryName(mp4Path);
                        if (!string.IsNullOrEmpty(outDir)) Directory.CreateDirectory(outDir);
                        string tmpMp4 = mp4Path + ".tmp.mp4";
                        if (File.Exists(tmpMp4)) File.Delete(tmpMp4);

                        string ffArgs =
                            $"-hide_banner -loglevel error -y -f rawvideo -pix_fmt rgba -s {width}x{height} -r {fps} -i pipe:0 " +
                            $"-vf vflip -an -c:v libx264 -preset fast -crf {crf} -threads 4 -x264-params rc-lookahead=20 -pix_fmt yuv420p " +
                            $"-color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart \"{tmpMp4}\"";

                        for (int attempt = 0; attempt < 2; attempt++) {
                            if (File.Exists(tmpMp4)) File.Delete(tmpMp4);
                            var ffStderr = new StringBuilder();
                            var psi = new ProcessStartInfo {
                                FileName = ResolveFfmpegPath(),
                                Arguments = ffArgs,
                                UseShellExecute = false,
                                RedirectStandardInput = true,
                                RedirectStandardError = true,
                                RedirectStandardOutput = false,
                                CreateNoWindow = true,
                            };

                            try {
                                using (var proc = Process.Start(psi)) {
                                    if (proc == null) throw new InvalidOperationException("Failed to start ffmpeg process.");
                                    proc.ErrorDataReceived += (_, e) => { if (!string.IsNullOrEmpty(e.Data)) ffStderr.AppendLine(e.Data); };
                                    proc.BeginErrorReadLine();

                                    try {
                                        var stdin = proc.StandardInput.BaseStream;
                                        const int pipeChunk = 65536;
                                        for (int f = 0; f < totalFrames; f++) {
                                            float t = isLoop
                                                ? (duration * f / totalFrames)
                                                : (totalFrames > 1 ? duration * f / (totalFrames - 1) : 0f);
                                            PoseActionAtTime(
                                                actionId, handSuffix, t, duration, showEquipment,
                                                bodyRig, rigGo, bones, bindPositions, bodySkin, spec,
                                                contactRig, staffBones, equipState);
                                            ApplyCamera(cam, camObj, bodyRig.baseHeightMetres, rigGo.transform.position, overrideAzimuthDeg: overrideAzimuthDeg);
                                            RenderReadback(validateFrame: progressOffset == 0 && (f == 0 || f == totalFrames / 2));
                                            for (int off = 0; off < readback.Length; off += pipeChunk) {
                                                int len = Math.Min(pipeChunk, readback.Length - off);
                                                stdin.Write(readback, off, len);
                                            }

                                            if (f % 6 == 0 || f == totalFrames - 1) {
                                                string prefix = string.IsNullOrEmpty(angleTag) ? "" : $"{angleTag} · ";
                                                WriteProgress(progressPath, progressOffset + f + 1, progressTotal, "rendering",
                                                    $"{prefix}Frame {f + 1}/{totalFrames} · {width}x{height} @ {fps}fps");
                                            }
                                        }
                                        stdin.Flush();
                                        stdin.Close();
                                    } catch (Exception writeEx) {
                                        try { proc.WaitForExit(3000); } catch { }
                                        try { if (!proc.HasExited) proc.Kill(); } catch { }
                                        throw new IOException($"ffmpeg pipe write failed ({writeEx.Message}): {ffStderr}", writeEx);
                                    }

                                    if (!proc.WaitForExit(180000)) {
                                        try { proc.Kill(); } catch { }
                                        throw new TimeoutException("ffmpeg encoding timed out after 180s.");
                                    }
                                    if (proc.ExitCode != 0) {
                                        throw new InvalidOperationException($"ffmpeg exited with code {proc.ExitCode}: {ffStderr}");
                                    }
                                }
                                break;
                            } catch (IOException) when (attempt == 0) {
                                UnityEngine.Debug.LogWarning($"[AnimePeopleStudioCapture] Retrying ffmpeg encode for {Path.GetFileName(mp4Path)}: {ffStderr}");
                                GC.Collect();
                            }
                        }

                        if (!File.Exists(tmpMp4) || new FileInfo(tmpMp4).Length < 512) {
                            throw new InvalidOperationException("ffmpeg produced an empty MP4: " + tmpMp4);
                        }
                        if (File.Exists(mp4Path)) File.Delete(mp4Path);
                        File.Move(tmpMp4, mp4Path);
                        return new FileInfo(mp4Path).Length;
                    }

                    if (mode == "video") {
                        WriteProgress(progressPath, 0, totalFrames, "rendering", $"Starting {width}x{height} @ {fps}fps ({msaa}x MSAA)...");
                        long bytes = CaptureOneMp4(outputPath, null, 0, totalFrames, "");
                        WriteProgress(progressPath, totalFrames, totalFrames, "done", "Animation captured");
                        sw.Stop();
                        return new JObject {
                            ["status"] = "passed",
                            ["mode"] = "video",
                            ["outputPath"] = outputPath,
                            ["width"] = width,
                            ["height"] = height,
                            ["msaa"] = msaa,
                            ["fps"] = fps,
                            ["crf"] = crf,
                            ["frames"] = totalFrames,
                            ["duration"] = duration,
                            ["loop"] = isLoop,
                            ["action"] = actionId,
                            ["bytes"] = bytes,
                            ["elapsedMs"] = sw.ElapsedMilliseconds,
                        };
                    }

                    // mode == "orbit360": render synchronized MP4s across all angles around 360°
                    Directory.CreateDirectory(outputPath);
                    var orbitAngles = ParseAngles(req["angles"] as JArray, defaultOrbitCount: 8);
                    int grandTotal = orbitAngles.Count * totalFrames;
                    var anglesJson = new JArray();
                    long sumBytes = 0;
                    for (int ai = 0; ai < orbitAngles.Count; ai++) {
                        var ang = orbitAngles[ai];
                        string mp4File = Path.Combine(outputPath, $"{ang.Id}.mp4");
                        long sz = CaptureOneMp4(mp4File, ang.AzimuthDeg, ai * totalFrames, grandTotal, $"Angle {ai + 1}/{orbitAngles.Count} ({ang.AzimuthDeg:0}°)");
                        sumBytes += sz;
                        anglesJson.Add(new JObject {
                            ["id"] = ang.Id,
                            ["label"] = ang.Label,
                            ["azimuthDeg"] = ang.AzimuthDeg,
                            ["path"] = mp4File,
                            ["bytes"] = sz,
                        });
                    }
                    WriteProgress(progressPath, grandTotal, grandTotal, "done", "360° orbit animation captured");
                    sw.Stop();
                    return new JObject {
                        ["status"] = "passed",
                        ["mode"] = "orbit360",
                        ["outputPath"] = outputPath,
                        ["width"] = width,
                        ["height"] = height,
                        ["msaa"] = msaa,
                        ["fps"] = fps,
                        ["crf"] = crf,
                        ["frames"] = totalFrames,
                        ["duration"] = duration,
                        ["loop"] = isLoop,
                        ["action"] = actionId,
                        ["bytes"] = sumBytes,
                        ["angles"] = anglesJson,
                        ["elapsedMs"] = sw.ElapsedMilliseconds,
                    };
                }

                throw new InvalidOperationException("Unsupported capture mode: " + mode);
            } finally {
                var camComp = camGo.GetComponent<Camera>();
                if (camComp != null) camComp.targetTexture = null;
                foreach (var m in createdMats) if (m != null) Object.DestroyImmediate(m);
                foreach (var o in createdObjects) if (o != null) Object.DestroyImmediate(o);
                Object.DestroyImmediate(fillLightGo);
                Object.DestroyImmediate(keyLightGo);
                Object.DestroyImmediate(camGo);
                Object.DestroyImmediate(stage);
            }
        }

        // ------------------------------------------------------------------ Character parsing & asset lookup

        sealed class ParsedSpec {
            public AnimePersonType Type;
            public AnimePersonBody Body;
            public int CutIndex;
            public AnimeHairColor HairColor;
            public bool HatCompressed;
            public string OutfitId;
            public string BagId;
            public string BagColorHex;
            public string City;
            public StaffRole Role;
            public int Seed;
        }

        static ParsedSpec ParseSpec(JObject o) {
            string typeStr = ((string)o["type"] ?? "passenger").ToLowerInvariant();
            var type = typeStr == "staff" ? AnimePersonType.Staff : AnimePersonType.Passenger;
            var body = ParseBody((string)o["body"]);
            int cutIndex = Mathf.Clamp((int?)o["cutIndex"] ?? 0, 0, AnimeHairCatalog.CutsPerSex - 1);
            var hairColor = ParseHairColor((string)o["hairColor"]);
            string city = (string)o["city"] ?? "guangzhou";
            var role = ParseStaffRole((string)o["role"]);
            string outfitId = (string)o["outfitId"] ?? "cream-navy";
            string bagId = (string)o["bagId"] ?? "none";
            string bagColorHex = (string)o["bagColorHex"] ?? "#ffffff";
            bool hatCompressed = (bool?)o["hatCompressed"] ?? false;
            int seed = (int?)o["seed"] ?? 101;
            return new ParsedSpec {
                Type = type,
                Body = body,
                CutIndex = cutIndex,
                HairColor = type == AnimePersonType.Staff ? AnimeHairColor.Black : hairColor,
                HatCompressed = hatCompressed,
                OutfitId = outfitId,
                BagId = type == AnimePersonType.Staff ? "none" : bagId,
                BagColorHex = bagColorHex,
                City = city,
                Role = role,
                Seed = seed,
            };
        }

        static AnimePersonBody ParseBody(string key) => (key ?? "woman").ToLowerInvariant() switch {
            "man" => AnimePersonBody.Man,
            "boy" => AnimePersonBody.Boy,
            "girl" => AnimePersonBody.Girl,
            _ => AnimePersonBody.Woman,
        };

        static AnimeHairColor ParseHairColor(string key) {
            if (string.IsNullOrWhiteSpace(key)) return AnimeHairColor.Black;
            foreach (var s in AnimeHairPalette.Swatches) {
                if (string.Equals(s.Key, key, StringComparison.OrdinalIgnoreCase)) return s.Color;
            }
            return AnimeHairColor.Black;
        }

        static StaffRole ParseStaffRole(string key) {
            if (string.IsNullOrWhiteSpace(key)) return StaffRole.Security;
            foreach (StaffRole r in Enum.GetValues(typeof(StaffRole))) {
                if (string.Equals(StaffRoleNames.Key(r), key, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(r.ToString(), key, StringComparison.OrdinalIgnoreCase)) {
                    return r;
                }
            }
            return StaffRole.Security;
        }

        static void ResolveCharacterAssets(
            AnimePeopleCatalogue catalogue,
            ParsedSpec spec,
            out Mesh bodyMesh,
            out Texture2D bodyAtlas,
            out Mesh hairMesh,
            out Mesh bagMesh,
            out string bagColorHex) {
            bool hatCompressed = spec.HatCompressed;
            bagColorHex = spec.BagColorHex;
            bagMesh = null;

            if (spec.Type == AnimePersonType.Staff) {
                var body = spec.Body == AnimePersonBody.Man ? AnimePersonBody.Man : AnimePersonBody.Woman;
                var pack = Resources.Load<AnimeStaffCityPack>(AnimePeopleCatalogue.StaffPackResourcePrefix + spec.City);
                if (pack == null || !pack.TryGet(body, spec.Role, out var staffAsset)) {
                    throw new InvalidOperationException($"Missing staff asset {spec.City}/{spec.Role}/{body}");
                }
                bodyMesh = staffAsset.mesh;
                bodyAtlas = staffAsset.atlas;
                var uSpec = StationStaffUniforms.For(spec.City, spec.Role);
                hatCompressed = uSpec.Hat != StaffUniformHat.None;
            } else {
                if (!catalogue.TryGetOutfit(spec.Body, spec.OutfitId, out var outfitAsset) ||
                    !AnimeOutfitCatalog.TryGet(spec.OutfitId, out var outfitDef)) {
                    var eligible = AnimeOutfitCatalog.EligibleFor(spec.Body);
                    outfitDef = eligible[0];
                    catalogue.TryGetOutfit(spec.Body, outfitDef.Id, out outfitAsset);
                }
                bodyMesh = outfitAsset.mesh;
                bodyAtlas = outfitAsset.atlas;
                hatCompressed = outfitDef.HasHat;
                bagColorHex = $"#{outfitDef.BagColorHex:x6}";
                if (outfitDef.SupportsBags && !string.IsNullOrEmpty(spec.BagId) && spec.BagId != "none") {
                    catalogue.TryGetBag(spec.Body, spec.BagId, out bagMesh);
                }
            }

            if (!catalogue.TryGetHair(spec.Body, spec.CutIndex, hatCompressed, out hairMesh)) {
                catalogue.TryGetHair(spec.Body, spec.CutIndex, false, out hairMesh);
            }
        }

        // ------------------------------------------------------------------ Action duration, equipment & per-frame posing

        static bool TryParseStaffTask(string actionId, out StaffTask task) {
            task = StaffTask.None;
            switch (actionId) {
                case "OfficeTyping":
                case "StaffOffice": task = StaffTask.Office; return true;
                case "StaffScreeningDesk": task = StaffTask.ScreeningDesk; return true;
                case "StaffScanner": task = StaffTask.Scanner; return true;
                case "StaffDetector": task = StaffTask.Detector; return true;
                case "StaffTicketBooth": task = StaffTask.TicketBooth; return true;
                case "StaffHelpDesk": task = StaffTask.HelpDesk; return true;
                case "StaffDriver": task = StaffTask.Driver; return true;
                case "StaffExpressDriver": task = StaffTask.ExpressDriver; return true;
                case "StaffCheckout": task = StaffTask.Checkout; return true;
                case "StaffCounter": task = StaffTask.Counter; return true;
                case "StaffCabinet": task = StaffTask.Cabinet; return true;
                case "StaffInspection": task = StaffTask.Inspection; return true;
                case "StaffBin": task = StaffTask.Bin; return true;
                case "StaffDoor": task = StaffTask.Door; return true;
                default: return false;
            }
        }

        static string ResolveClipName(string actionId, string handSuffix, bool showEquipment, AnimeBodyRigAsset bodyRig) {
            if (TryParseStaffTask(actionId, out var task)) {
                return StaffRoleNames.IsSeatedClip(task) ? "Sit" : "Wait";
            }
            if (actionId == "StairsUp" || actionId == "StairsDown") return "Walk";
            string baseId = actionId switch {
                "EscalatorDown" => "Escalator",
                "EscalatorDownLeft" => "EscalatorLeft",
                _ => actionId,
            };
            if (baseId == "Idle" || baseId == "WalkSlow" || baseId == "Walk" || baseId == "WalkFast") {
                return baseId;
            }
            string effHand = handSuffix ?? "";
            if (string.IsNullOrEmpty(effHand) && showEquipment) {
                if (baseId == "Vending" || baseId == "Ticket" || baseId == "QR" || baseId == "Card") effHand = "_Right";
                else if (baseId == "Lift") effHand = "_Left";
            }
            string candidate = baseId + effHand;
            if (bodyRig.Clip(candidate) != null) return candidate;
            if (bodyRig.Clip(baseId) != null) return baseId;
            return "Walk";
        }

        static float ResolveActionDuration(string actionId, AnimeBodyRigAsset bodyRig, string handSuffix) {
            if (TryParseStaffTask(actionId, out var task)) return (float)StaffRoleNames.ClipDuration(task);
            if (actionId == "StairsUp" || actionId == "StairsDown") return StairDuration;
            string clipName = ResolveClipName(actionId, handSuffix, false, bodyRig);
            var clip = bodyRig.Clip(clipName);
            return clip != null ? Mathf.Max(0.2f, clip.length) : 4.0f;
        }

        static bool IsLoopAction(string actionId, AnimeBodyRigAsset bodyRig, string handSuffix) {
            if (TryParseStaffTask(actionId, out var task)) {
                return task != StaffTask.Bin && task != StaffTask.Door;
            }
            if (actionId == "StairsUp" || actionId == "StairsDown") return false;
            string clipName = ResolveClipName(actionId, handSuffix, false, bodyRig);
            var clip = bodyRig.Clip(clipName);
            return clip != null && clip.wrapMode == WrapMode.Loop;
        }

        struct EquipmentState {
            public ModuleMotion GateMotion;
            public Transform DoorPivot;
            public Quaternion DoorRestRot;
            public Vector3 VendingKeyOrigin;
            public bool HasVendingKey;
        }

        static GameObject LoadHighPrefab(string name, Transform parent, Vector3 pos, float yawDeg) {
            var prefab = Resources.Load<GameObject>("ModelTiers/Ultra/" + name)
                ?? Resources.Load<GameObject>("ModelTiers/High/" + name);
            if (prefab == null) return null;
            var go = Object.Instantiate(prefab, parent);
            go.name = "Prop_" + name;
            go.hideFlags = HideFlags.HideAndDontSave;
            go.transform.localPosition = pos;
            go.transform.localRotation = Quaternion.Euler(0f, yawDeg, 0f);
            return go;
        }

        static EquipmentState SpawnActionEquipment(string actionId, Transform parent, List<Material> createdMats) {
            var state = new EquipmentState();
            switch (actionId) {
                case "StairsUp":
                case "StairsDown":
                    BuildStudioStairs(parent, createdMats);
                    break;
                case "Escalator":
                case "EscalatorLeft":
                case "EscalatorDown":
                case "EscalatorDownLeft":
                    BuildStudioEscalator(parent, createdMats);
                    break;
                case "Sit":
                    LoadHighPrefab("BenchSteel1", parent, new Vector3(0f, 0f, -0.13f), 0f);
                    break;
                case "Toilet": {
                    var cub = LoadHighPrefab("CubicleToilet", parent, new Vector3(0f, 0f, -0.26f), 180f);
                    if (cub == null) LoadHighPrefab("Cubicle", parent, new Vector3(0f, 0f, -0.26f), 180f);
                    break;
                }
                case "Shop":
                    LoadHighPrefab("ShelfWhiteTall", parent, new Vector3(0f, 0f, 0.85f), 180f);
                    break;
                case "Ticket":
                    LoadHighPrefab("Tvm", parent, new Vector3(0f, 0f, 0.85f), 180f);
                    break;
                case "Vending": {
                    var vend = LoadHighPrefab("Vending", parent, new Vector3(0f, 0f, 0.85f), 180f);
                    if (vend != null) {
                        state.HasVendingKey = true;
                        state.VendingKeyOrigin = new Vector3(0.2655f, 1.047f, 0.48f);
                    }
                    break;
                }
                case "QR":
                case "Card": {
                    var gateGo = LoadHighPrefab("Gate", parent, new Vector3(-0.01f, 0f, 0.85f), 180f);
                    if (gateGo != null) {
                        var leaves = gateGo.GetComponentsInChildren<Transform>(true)
                            .Where(x => x.name == "left-leaf" || x.name == "right-leaf")
                            .OrderBy(x => x.localPosition.x)
                            .ToArray();
                        if (leaves.Length >= 2) {
                            var gm = gateGo.AddComponent<ModuleMotion>();
                            gm.leaves = leaves;
                            gm.leavesClosed = leaves.Select(x => x.localPosition).ToArray();
                            gm.leafWidth = gm.leavesClosed[1].x - gm.leavesClosed[0].x;
                            gm.leafSigns = new[] { 1f, -1f };
                            gm.leafEdges = new[] { gm.leavesClosed[0].x - gm.leafWidth * 0.5f, gm.leavesClosed[1].x + gm.leafWidth * 0.5f };
                            state.GateMotion = gm;
                        }
                    }
                    break;
                }
                case "Wash":
                    LoadHighPrefab("Sink", parent, new Vector3(0f, 0f, 0.43f), 180f);
                    break;
                case "Door":
                case "StaffDoor": {
                    var doorGo = LoadHighPrefab("DoorWood1", parent, new Vector3(0f, 0f, 0.85f), 180f);
                    if (doorGo != null) {
                        var pivot = doorGo.GetComponentsInChildren<Transform>(true)
                            .FirstOrDefault(t => t.name.IndexOf("leaf", StringComparison.OrdinalIgnoreCase) >= 0);
                        if (pivot != null) {
                            state.DoorPivot = pivot;
                            state.DoorRestRot = pivot.localRotation;
                        }
                    }
                    break;
                }
                case "Queue":
                    LoadHighPrefab("PlatformEdge", parent, new Vector3(0f, 0f, 1.40f), 180f);
                    break;
                case "Lift": {
                    var panel = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    panel.hideFlags = HideFlags.HideAndDontSave;
                    panel.transform.SetParent(parent, false);
                    panel.transform.localScale = new Vector3(0.16f, 0.42f, 0.035f);
                    panel.transform.localPosition = new Vector3(-0.42f, 1.12f, 0.59f);
                    var col = panel.GetComponent<Collider>();
                    if (col != null) Object.DestroyImmediate(col);
                    break;
                }
                case "OfficeTyping":
                case "StaffOffice":
                    LoadHighPrefab("Desk", parent, new Vector3(0f, 0f, 0.10f), 0f);
                    break;
                case "StaffScreeningDesk":
                    LoadHighPrefab("DeskScreening", parent, new Vector3(0f, 0f, 0.10f), 0f);
                    break;
                case "StaffScanner":
                    LoadHighPrefab("XrayScanner", parent, new Vector3(0f, 0f, 0.75f), 0f);
                    break;
                case "StaffDetector":
                    LoadHighPrefab("MetalDetector", parent, new Vector3(0f, 0f, 0.75f), 0f);
                    break;
                case "StaffTicketBooth":
                case "StaffHelpDesk": {
                    bool info = actionId == "StaffHelpDesk";
                    const int w = 4, h = 3;
                    const float depth = 0.55f;
                    var desks = StationBoothLayout.Workstations(info, w, h);
                    float deskX = desks.Count > 0 ? desks[0].X : 0f;
                    var boothFacts = ModuleFactsReader.Read(new JObject {
                        ["id"] = info ? "studio-help-desk" : "studio-ticket-booth",
                        ["type"] = "booth",
                        ["x"] = 0, ["y"] = 0, ["z"] = -1, ["w"] = w, ["h"] = h, ["rot"] = 0,
                        ["cfg"] = new JObject { ["kind"] = info ? "info" : "ticket", ["front"] = 2 },
                    });
                    var litShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Unlit/Color");
                    var fallbackMats = new StationMaterials(litShader);
                    for (int i = 0; i < StationMaterials.Colours.Length; i++) {
                        if (fallbackMats[i] != null) createdMats.Add(fallbackMats[i]);
                    }
                    var catalogue = AssetDatabase.LoadAssetAtPath<Metro.View.RuntimeCatalogue>("Assets/StationDesigner/Generated/RuntimeCatalogue.asset");
                    var palette = BoothModuleViews.BoothPalette.FromCatalogue(catalogue, litShader, fallbackMats, createdMats);
                    if (BoothModuleViews.TryBuild(boothFacts, parent, palette, out var boothView, out _)) {
                        boothView.hideFlags = HideFlags.HideAndDontSave;
                        boothView.transform.localPosition = new Vector3(deskX, 0f, -h * 0.5f + depth + 0.43f);
                        boothView.transform.localRotation = Quaternion.identity;
                    } else {
                        LoadHighPrefab("TicketBooth", parent, new Vector3(deskX, 0f, -h * 0.5f + depth + 0.43f), 180f);
                    }
                    LoadHighPrefab("BenchOffice1", parent, new Vector3(0f, 0f, -0.17f), 0f);
                    break;
                }
                case "StaffCheckout":
                    LoadHighPrefab("Checkout", parent, new Vector3(0f, 0f, 0.68f), 0f);
                    break;
                case "StaffCounter":
                    LoadHighPrefab("ShopCounter", parent, new Vector3(0f, 0f, 0.68f), 0f);
                    break;
                case "StaffCabinet":
                case "StaffInspection":
                    LoadHighPrefab("ElectricalCabinet", parent, new Vector3(0f, 0f, 0.72f), 0f);
                    break;
                case "StaffBin":
                    LoadHighPrefab("Bin", parent, new Vector3(0f, 0f, 0.62f), 0f);
                    break;
            }
            return state;
        }

        static void BuildStudioStairs(Transform parent, List<Material> createdMats) {
            var lit = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Material MakeCol(Color c) {
                var m = new Material(lit);
                if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
                if (m.HasProperty("_Color")) m.SetColor("_Color", c);
                if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 0.2f);
                createdMats.Add(m);
                return m;
            }
            var stepMat = MakeCol(new Color(0.71f, 0.73f, 0.72f));
            var noseMat = MakeCol(new Color(0.85f, 0.70f, 0.30f));
            var railMat = MakeCol(new Color(0.38f, 0.41f, 0.44f));

            void Box(Vector3 pos, Vector3 scale, Material mat, float rotX = 0f) {
                var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                go.hideFlags = HideFlags.HideAndDontSave;
                go.transform.SetParent(parent, false);
                go.transform.localPosition = pos;
                go.transform.localScale = scale;
                if (Mathf.Abs(rotX) > 1e-3f) go.transform.localRotation = Quaternion.Euler(rotX, 0f, 0f);
                var col = go.GetComponent<Collider>();
                if (col != null) Object.DestroyImmediate(col);
                go.GetComponent<Renderer>().sharedMaterial = mat;
            }

            int steps = 15;
            float pitch = StairRun / steps;
            float stepH = StairRise / steps;
            float w = 1.4f;
            for (int i = 0; i < steps; i++) {
                float z0 = -StairRun * 0.5f + i * pitch;
                float h = (i + 1) * stepH;
                Box(new Vector3(0f, h - stepH * 0.5f, z0 + pitch * 0.5f), new Vector3(w, stepH, pitch + 0.005f), stepMat);
                Box(new Vector3(0f, h + 0.004f, z0 + 0.015f), new Vector3(w + 0.002f, 0.012f, 0.03f), noseMat);
            }
            Box(new Vector3(0f, -0.04f, -StairRun * 0.5f - 0.4f), new Vector3(w, 0.08f, 0.8f), stepMat);
            Box(new Vector3(0f, StairRise - 0.04f, StairRun * 0.5f + 0.45f), new Vector3(w, 0.08f, 0.9f), stepMat);
            float slopeLen = Mathf.Sqrt(StairRun * StairRun + StairRise * StairRise);
            float slopeDeg = -Mathf.Atan2(StairRise, StairRun) * Mathf.Rad2Deg;
            foreach (float sx in new[] { -w * 0.5f - 0.03f, w * 0.5f + 0.03f }) {
                Box(new Vector3(sx, StairRise * 0.5f + 0.92f, 0f), new Vector3(0.04f, 0.04f, slopeLen), railMat, slopeDeg);
                foreach (float f in new[] { 0f, 0.5f, 1f }) {
                    Box(new Vector3(sx, f * StairRise + 0.46f, -StairRun * 0.5f + f * StairRun), new Vector3(0.035f, 0.92f, 0.035f), railMat);
                }
            }
        }

        static void BuildStudioEscalator(Transform parent, List<Material> createdMats) {
            var lit = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Material MakeCol(Color c, float smooth = 0.25f) {
                var m = new Material(lit);
                if (m.HasProperty("_BaseColor")) m.SetColor("_BaseColor", c);
                if (m.HasProperty("_Color")) m.SetColor("_Color", c);
                if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", smooth);
                createdMats.Add(m);
                return m;
            }
            var stepMat = MakeCol(new Color(0.55f, 0.58f, 0.60f), 0.35f);
            var sideMat = MakeCol(new Color(0.75f, 0.80f, 0.83f), 0.45f);
            var beltMat = MakeCol(new Color(0.14f, 0.15f, 0.17f), 0.2f);
            var yellowMat = MakeCol(new Color(0.88f, 0.72f, 0.22f), 0.2f);

            void Box(Vector3 pos, Vector3 scale, Material mat, float rotX = 0f) {
                var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                go.hideFlags = HideFlags.HideAndDontSave;
                go.transform.SetParent(parent, false);
                go.transform.localPosition = pos;
                go.transform.localScale = scale;
                if (Mathf.Abs(rotX) > 1e-3f) go.transform.localRotation = Quaternion.Euler(rotX, 0f, 0f);
                var col = go.GetComponent<Collider>();
                if (col != null) Object.DestroyImmediate(col);
                go.GetComponent<Renderer>().sharedMaterial = mat;
            }

            const float run = 4.2f;
            const float rise = 2.42f;
            const int steps = 14;
            float pitch = run / steps;
            float stepH = rise / steps;
            float w = 1.0f;
            for (int i = 0; i < steps; i++) {
                float z0 = -run * 0.5f + i * pitch;
                float h = (i + 1) * stepH;
                Box(new Vector3(0f, h - stepH * 0.5f, z0 + pitch * 0.5f), new Vector3(w, stepH, pitch + 0.01f), stepMat);
                Box(new Vector3(0f, h + 0.004f, z0 + 0.02f), new Vector3(w * 0.96f, 0.01f, 0.025f), yellowMat);
            }
            float slopeLen = Mathf.Sqrt(run * run + rise * rise);
            float slopeDeg = -Mathf.Atan2(rise, run) * Mathf.Rad2Deg;
            foreach (float sx in new[] { -0.54f, 0.54f }) {
                Box(new Vector3(sx, rise * 0.5f + 0.52f, 0f), new Vector3(0.05f, 0.98f, slopeLen), sideMat, slopeDeg);
                Box(new Vector3(sx, rise * 0.5f + 1.04f, 0f), new Vector3(0.08f, 0.06f, slopeLen + 0.4f), beltMat, slopeDeg);
            }
        }

        static float Ease(float a, float b, float x) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(a, b, x));

        static void PoseActionAtTime(
            string actionId,
            string handSuffix,
            float time,
            float duration,
            bool showEquipment,
            AnimeBodyRigAsset bodyRig,
            GameObject rigGo,
            Transform[] bones,
            Vector3[] bindPositions,
            SkinnedMeshRenderer bodySkin,
            ParsedSpec spec,
            object contactRig,
            StaffRigBones staffBones,
            EquipmentState equipState) {
            // Reset root and all 50 bones cleanly to bind pose.
            rigGo.transform.localPosition = Vector3.zero;
            rigGo.transform.localRotation = Quaternion.identity;
            for (int i = 0; i < bones.Length; i++) {
                bones[i].localPosition = bindPositions[i];
                bones[i].localRotation = Quaternion.identity;
            }

            bool isChild = AnimeHairCatalog.IsChild(spec.Body);

            // 1. Staff Work Occupations (14 tasks)
            if (TryParseStaffTask(actionId, out var staffTask)) {
                bool seated = StaffRoleNames.IsSeatedClip(staffTask);
                string baseName = seated ? "Sit" : "Wait";
                var baseClip = bodyRig.Clip(baseName) ?? bodyRig.Clip("Idle");
                if (baseClip != null) {
                    float baseT = seated ? Mathf.Min(StationStaffWorkPoser.SeatedBaseTime, Mathf.Max(0f, baseClip.length - 0.0001f)) : 0f;
                    baseClip.SampleAnimation(rigGo, baseT);
                }
                StationStaffWorkPoser.ApplyOverlay(staffBones, staffTask, time);
                ContactRefl.Staff(contactRig, staffTask, time, walking: false);
                AnimeSkirtDrape.Apply(bodySkin, bones, baseName, "none");
                return;
            }

            // 2. Stairs Up / Stairs Down (AnimeContactRig.Stairs IK)
            if (actionId == "StairsUp" || actionId == "StairsDown") {
                bool ascending = actionId == "StairsUp";
                float rise = ascending ? StairRise : -StairRise;
                float startY = ascending ? 0f : StairRise;
                float clampedT = Mathf.Clamp(time, 0f, StairDuration);
                float along = Mathf.Lerp(-0.15f, StairRun + 0.15f, clampedT / StairDuration);
                float frac = Mathf.Clamp01(along / StairRun);
                float y = startY + frac * rise;
                float z = ascending ? (along - StairRun * 0.5f) : (StairRun * 0.5f - along);
                rigGo.transform.localPosition = new Vector3(0f, y, z);
                rigGo.transform.localRotation = Quaternion.Euler(0f, ascending ? 0f : 180f, 0f);

                var walkClip = bodyRig.Clip("Walk");
                int stairSteps = Mathf.Max(2, Mathf.RoundToInt(Mathf.Abs(rise) / (1f / 6f)));
                float stairPitch = StairRun / stairSteps;
                float uEff = along / stairPitch + (ascending ? 0.30f : 0f);
                float walkT = Mathf.Repeat(uEff * 0.5f, 1f) * walkClip.length;
                walkClip.SampleAnimation(rigGo, Mathf.Clamp(walkT, 0f, Mathf.Max(0f, walkClip.length - 0.0001f)));

                var stairsContact = ContactRefl.CreateContact(
                    kindName: "Stairs",
                    run: StairRun,
                    rise: rise,
                    along: along,
                    startY: startY);
                ContactRefl.Apply(contactRig, stairsContact, true, spec.BagId);
                AnimeSkirtDrape.Apply(bodySkin, bones, "Walk", spec.BagId);
                return;
            }

            // 3. Escalator Up / Down (Right / Left handrail IK)
            if (actionId == "Escalator" || actionId == "EscalatorLeft" ||
                actionId == "EscalatorDown" || actionId == "EscalatorDownLeft") {
                bool descending = actionId == "EscalatorDown" || actionId == "EscalatorDownLeft";
                bool isLeft = actionId == "EscalatorLeft" || actionId == "EscalatorDownLeft";
                string clipName = ResolveClipName(actionId, handSuffix, showEquipment, bodyRig);
                var clip = bodyRig.Clip(clipName);
                float ct = Mathf.Clamp(time, 0f, Mathf.Max(0f, clip.length - 0.0001f));
                clip.SampleAnimation(rigGo, ct);

                const float run = 4.2f;
                const float rise = 2.42f;
                float prog = Ease(0.5f, 9.5f, time);
                if (descending) prog = 1f - prog;
                float z = Mathf.Lerp(-run * 0.42f, run * 0.42f, prog);
                float y = prog * rise;
                // Unity LH: side < 0 is Left (-X), side > 0 is Right (+X).
                float side = handSuffix == "_Left" ? -1f : handSuffix == "_Right" ? 1f : (isLeft ? -1f : 1f);
                float laneWorldX = (descending ? -side : side) * (0.54f - (isChild ? 0.275f : 0.355f));
                rigGo.transform.localPosition = new Vector3(laneWorldX, y, z);
                rigGo.transform.localRotation = Quaternion.Euler(0f, descending ? 180f : 0f, 0f);

                float worldRailX = (descending ? -side : side) * 0.54f;
                float slope = (descending ? -rise : rise) / run;
                float railY = y + 1.03f * Mathf.Sqrt(1f + slope * slope);
                var target = new Vector3(worldRailX, railY, z);
                var dir = new Vector3(0f, slope, descending ? -1f : 1f).normalized;
                float amount = showEquipment ? Ease(0.2f, 1.0f, time) * Ease(9.8f, 8.8f, time) : 0f;

                var railContact = ContactRefl.CreateContact(
                    kindName: amount > 1e-4f ? "Rail" : "None",
                    target: target,
                    direction: dir,
                    amount: amount,
                    side: side);
                ContactRefl.Apply(contactRig, railContact, false, spec.BagId);
                AnimeSkirtDrape.Apply(bodySkin, bones, clipName, spec.BagId);
                return;
            }

            // 4. All standard locomotion & passenger activity clips (+ live contact IK for Gate / Vending / TVM / Lift)
            string resolvedClip = ResolveClipName(actionId, handSuffix, showEquipment, bodyRig);
            var activeClip = bodyRig.Clip(resolvedClip) ?? bodyRig.Clip("Walk");
            float sampleT = activeClip.wrapMode == WrapMode.Loop
                ? Mathf.Repeat(time, activeClip.length)
                : Mathf.Clamp(time, 0f, Mathf.Max(0f, activeClip.length - 0.0001f));

            object contact = ContactRefl.CreateContact();
            bool neutral = resolvedClip == "Idle" || resolvedClip.StartsWith("Walk", StringComparison.Ordinal);

            if (actionId == "QR" || actionId == "Card") {
                bool isQr = actionId == "QR";
                float progress = Ease(3.8f, 7.2f, time);
                float travel = Mathf.Lerp(-0.15f, 1.55f, progress);
                rigGo.transform.localPosition = new Vector3(0.04f, 0f, travel);
                if (showEquipment && equipState.GateMotion != null) {
                    equipState.GateMotion.ApplyGate(Ease(3.5f, 4.5f, time) * (1f - Ease(7.0f, 7.8f, time)));
                }
                // Keep legs still while standing to scan, and drive walking legs strictly from body travel.
                float walkWeight = Ease(3.8f, 4.15f, time) * Ease(7.2f, 6.85f, time);
                var idleClip = bodyRig.Clip("Idle") ?? activeClip;
                var walkClip = bodyRig.Clip("Walk") ?? activeClip;
                if (walkWeight <= 1e-4f) {
                    idleClip.SampleAnimation(rigGo, 0f);
                } else {
                    float strideScale = Mathf.Max(0.4f, ContactRefl.GetStrideScale(contactRig));
                    float walkT = Mathf.Repeat((1.70f * progress / (strideScale * 1.288f)) * 1.12f, walkClip.length);
                    float clampedWalkT = Mathf.Clamp(walkT, 0f, Mathf.Max(0f, walkClip.length - 0.0001f));
                    if (walkWeight >= 1f - 1e-4f) {
                        walkClip.SampleAnimation(rigGo, clampedWalkT);
                    } else {
                        idleClip.SampleAnimation(rigGo, 0f);
                        var idleHip = bones[0].localPosition;
                        int clipBones = AnimePeopleCatalogue.ClipBoneCount;
                        var idleRots = new Quaternion[clipBones];
                        for (int bi = 0; bi < clipBones; bi++) idleRots[bi] = bones[bi].localRotation;
                        walkClip.SampleAnimation(rigGo, clampedWalkT);
                        bones[0].localPosition = Vector3.Lerp(idleHip, bones[0].localPosition, walkWeight);
                        for (int bi = 0; bi < clipBones; bi++)
                            bones[bi].localRotation = Quaternion.Slerp(idleRots[bi], bones[bi].localRotation, walkWeight);
                    }
                }
                neutral = true;
                resolvedClip = walkWeight > 1e-4f ? "Walk" : "Idle";
                float amount = Ease(0.4f, 1.4f, time) * Ease(4.2f, 3.3f, time);
                // Unity LH: Right hand = +1 (+X), Left hand = -1 (-X).
                float side = handSuffix == "_Left" ? -1f : 1f;
                // Old gate centred at z=.85. Match AnimeContact's card pad and QR clearance.
                var dir = isQr ? Vector3.back : new Vector3(0, .5910622f, -.806626f);
                var target = new Vector3(side * .34f, isQr ? .688f : .845f, .85f - (isQr ? .7495f : .68224f))
                    + dir * (isQr ? .08f : .016f);
                contact = ContactRefl.CreateContact(isQr ? "Phone" : "Reader", target, dir, amount, side);
            } else if (showEquipment && (actionId == "Vending" || actionId == "Ticket")) {
                activeClip.SampleAnimation(rigGo, sampleT);
                float amount = Ease(0.25f, 1.25f, time) * Ease(9.5f, 8.1f, time);
                float beat = Mathf.Repeat(Mathf.Max(0f, time - 1.1f), 1.55f);
                int keyIdx = Mathf.Clamp(Mathf.FloorToInt((time - 1.1f) / 1.55f), 0, 4);
                int prevIdx = Mathf.Max(0, keyIdx - 1);
                float slide = time >= 8.85f ? 1f : Ease(0f, 0.22f, beat);
                float press = Ease(0.2f, 0.48f, beat) * Ease(0.94f, 0.64f, beat);
                float side = handSuffix == "_Left" ? -1f : 1f;
                Vector3 tip;
                Vector3 dir;
                if (actionId == "Vending") {
                    float col = Mathf.Lerp((prevIdx + 1) % 3, keyIdx == 4 ? 3 : (keyIdx + 1) % 3, slide);
                    float row = Mathf.Lerp(prevIdx % 3, keyIdx == 4 ? 2 : keyIdx % 3, slide);
                    tip = new Vector3(0.2655f + (col - 1.5f) * 0.036f, 1.047f - row * 0.032f, 0.48f);
                    dir = Vector3.forward;
                    float desiredGap = isChild ? 0.34f : 0.41f;
                    rigGo.transform.localPosition = new Vector3(
                        Mathf.Lerp(0f, tip.x + (side < 0 ? 0.10f : -0.12f), amount),
                        0f,
                        Mathf.Lerp(0f, tip.z - desiredGap, amount));
                } else {
                    float ox = Mathf.Sin(Mathf.Floor(time / 1.55f) * 2.1f) * 0.05f;
                    float oy = Mathf.Cos(Mathf.Floor(time / 1.55f) * 1.7f) * 0.04f;
                    tip = new Vector3(-0.08f + ox, 1.12f + oy, 0.56f);
                    dir = new Vector3(0f, -0.15f, 1f).normalized;
                    float desiredGap = isChild ? 0.34f : 0.42f;
                    rigGo.transform.localPosition = new Vector3(0f, 0f, Mathf.Lerp(0f, tip.z - desiredGap, amount));
                }
                var target = tip - dir * (0.043f * (1f - press));
                contact = ContactRefl.CreateContact("Button", target, dir, amount, side);
            } else if (showEquipment && actionId == "Lift") {
                activeClip.SampleAnimation(rigGo, sampleT);
                float amount = Ease(0.15f, 0.9f, time) * Ease(7.8f, 6.8f, time);
                float press = Ease(1.1f, 1.45f, time) * Ease(2.3f, 1.9f, time);
                float side = handSuffix == "_Right" ? 1f : -1f; // Left hand (-1 in LH) reaches -X panel
                var tip = new Vector3(-0.42f, isChild ? 1.04f : 1.12f, 0.555f);
                var dir = new Vector3(-0.25f, 0f, 1f).normalized;
                rigGo.transform.localPosition = new Vector3(Mathf.Lerp(0f, -0.14f, amount), 0f, Mathf.Lerp(0f, 0.16f, amount));
                var target = tip - dir * (0.035f * (1f - press));
                contact = ContactRefl.CreateContact("Button", target, dir, amount, side);
            } else {
                activeClip.SampleAnimation(rigGo, sampleT);
                if (showEquipment && actionId == "Door" && equipState.DoorPivot != null) {
                    float open = Ease(2f, 4f, time) * (1f - Ease(7.5f, 9f, time));
                    equipState.DoorPivot.localRotation = equipState.DoorRestRot * Quaternion.Euler(0f, -80f * open, 0f);
                }
            }

            ContactRefl.Apply(contactRig, contact, neutral, spec.BagId);
            AnimeSkirtDrape.Apply(bodySkin, bones, resolvedClip, spec.BagId);
            ContactRefl.ApplySeatedBag(contactRig, spec.BagId, resolvedClip);
            ContactRefl.ApplyWashPose(contactRig, spec.BagId, resolvedClip);
        }

        // ------------------------------------------------------------------ Camera, skin refresh & I/O helpers

        static void ApplyCamera(Camera cam, JObject camObj, float bodyHeight, Vector3 rigRootPos, float? overrideAzimuthDeg) {
            string camMode = ((string)camObj?["mode"] ?? "angle").ToLowerInvariant();
            if (!overrideAzimuthDeg.HasValue && camMode == "exact" &&
                camObj?["threePosition"] is JArray posArr && posArr.Count == 3 &&
                camObj?["threeTarget"] is JArray tgtArr && tgtArr.Count == 3) {
                // Mirror X from Three.js RH (+X = Left) to Unity LH (-X = Left), offsetting by current rigRootPos.
                var threePos = new Vector3((float)posArr[0], (float)posArr[1], (float)posArr[2]);
                var threeTgt = new Vector3((float)tgtArr[0], (float)tgtArr[1], (float)tgtArr[2]);
                var offset = new Vector3(-threePos.x, threePos.y, threePos.z);
                var target = new Vector3(-threeTgt.x, threeTgt.y, threeTgt.z);
                cam.transform.position = rigRootPos + offset;
                cam.transform.LookAt(rigRootPos + target, Vector3.up);
                return;
            }

            float azimuthDeg = overrideAzimuthDeg ?? (float?)camObj?["azimuthDeg"] ?? 37f;
            float targetY = (float?)camObj?["targetY"] ?? (bodyHeight * 0.54f);
            float radius = (float?)camObj?["radius"] ?? (bodyHeight * 2.15f);
            float camOffsetY = (float?)camObj?["camOffsetY"] ?? (bodyHeight * 0.14f);
            float rad = azimuthDeg * Mathf.Deg2Rad;
            var lookAt = rigRootPos + new Vector3(0f, targetY, 0f);
            cam.transform.position = rigRootPos + new Vector3(-Mathf.Sin(rad) * radius, targetY + camOffsetY, Mathf.Cos(rad) * radius);
            cam.transform.LookAt(lookAt, Vector3.up);
        }

        static List<(string Id, string Label, float AzimuthDeg)> ParseAngles(JArray arr, int defaultOrbitCount = 4) {
            if (arr == null || arr.Count == 0) {
                if (defaultOrbitCount == 4) return TurnaroundAngles.ToList();
                var ring = new List<(string, string, float)>(defaultOrbitCount);
                for (int i = 0; i < defaultOrbitCount; i++) {
                    float deg = (360f * i) / defaultOrbitCount;
                    int rounded = Mathf.RoundToInt(deg);
                    ring.Add(($"deg-{rounded:D3}", $"{rounded}°", deg));
                }
                return ring;
            }
            var list = new List<(string, string, float)>(arr.Count);
            foreach (var tok in arr) {
                if (tok is JObject o) {
                    string id = (string)o["id"] ?? $"angle-{list.Count}";
                    string label = (string)o["label"] ?? id;
                    float deg = (float?)o["azimuthDeg"] ?? 0f;
                    list.Add((id, label, deg));
                }
            }
            return list.Count > 0 ? list : TurnaroundAngles.ToList();
        }

        internal static Texture2D LoadFullResolutionLinearAtlas(Texture2D importedAtlas, List<Object> ownedObjects) {
            if (importedAtlas == null) return null;
            string assetPath = AssetDatabase.GetAssetPath(importedAtlas);
            if (string.IsNullOrEmpty(assetPath)) return importedAtlas;
            string fullPath = Path.GetFullPath(assetPath);
            if (!File.Exists(fullPath)) return importedAtlas;
            try {
                byte[] png = File.ReadAllBytes(fullPath);
                var tex = new Texture2D(2, 2, TextureFormat.RGBA32, mipChain: true, linear: true) {
                    name = importedAtlas.name + "_StudioFullRes",
                };
                if (!ImageConversion.LoadImage(tex, png, markNonReadable: false)) {
                    Object.DestroyImmediate(tex);
                    return importedAtlas;
                }
                tex.wrapMode = TextureWrapMode.Clamp;
                tex.filterMode = FilterMode.Trilinear;
                tex.anisoLevel = 8;
                tex.mipMapBias = -0.35f;
                tex.Apply(updateMipmaps: true, makeNoLongerReadable: true);
                ownedObjects?.Add(tex);
                return tex;
            } catch {
                return importedAtlas;
            }
        }

        static void RefreshSkinnedMeshes(List<SkinnedMeshRenderer> skins) {
            // Critical in Unity EditMode: manual Camera.Render() does not automatically rerun the Player's
            // skinning matrix upload pass between consecutive SampleAnimation() calls.
            for (int i = 0; i < skins.Count; i++) {
                var smr = skins[i];
                if (smr == null) continue;
                smr.forceMatrixRecalculationPerRender = true;
                smr.updateWhenOffscreen = true;
                var m = smr.sharedMesh;
                smr.sharedMesh = null;
                smr.sharedMesh = m;
            }
        }

        static int ResolveSupportedMsaa(int width, int height, int requested) {
            // URP supports up to 4x MSAA on offscreen color RenderTextures.
            int clamped = requested >= 4 ? 4 : requested >= 2 ? 2 : 1;
            var desc = new RenderTextureDescriptor(width, height, RenderTextureFormat.ARGB32, 24) {
                msaaSamples = clamped,
            };
            int supported = SystemInfo.GetRenderTextureSupportedMSAASampleCount(desc);
            if (supported <= 0) return 1;
            return Math.Min(clamped, supported);
        }

        static void ValidateCapturedPixels(byte[] rgba, int width, int height, Color bgColor, string label) {
            int bgR = Mathf.RoundToInt(bgColor.r * 255f);
            int bgG = Mathf.RoundToInt(bgColor.g * 255f);
            int bgB = Mathf.RoundToInt(bgColor.b * 255f);
            int magenta = 0;
            int nonBg = 0;
            const int grid = 64;
            int sampled = grid * grid;
            for (int gy = 0; gy < grid; gy++) {
                int y = (int)((gy + 0.5f) * height / grid);
                int row = y * width;
                for (int gx = 0; gx < grid; gx++) {
                    int x = (int)((gx + 0.5f) * width / grid);
                    int o = (row + x) * 4;
                    byte r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
                    if (r > 220 && g < 30 && b > 220) magenta++;
                    if (Math.Abs(r - bgR) > 12 || Math.Abs(g - bgG) > 12 || Math.Abs(b - bgB) > 12) nonBg++;
                }
            }
            if (magenta > 0) {
                throw new InvalidOperationException($"Shader error magenta pixels ({magenta}) detected in {label}");
            }
            if (nonBg < Math.Max(8, sampled / 200)) {
                throw new InvalidOperationException($"Captured frame for {label} appears empty (nonBg={nonBg}/{sampled})");
            }
        }

        static void WritePngAtomic(string path, byte[] rgba, int width, int height) {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            byte[] png = ImageConversion.EncodeArrayToPNG(rgba, GraphicsFormat.R8G8B8A8_SRGB, (uint)width, (uint)height);
            string tmp = path + ".tmp.png";
            File.WriteAllBytes(tmp, png);
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
        }

        static void WriteProgress(string progressPath, int current, int total, string stage, string message) {
            if (string.IsNullOrWhiteSpace(progressPath)) return;
            try {
                string dir = Path.GetDirectoryName(progressPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var payload = new JObject {
                    ["current"] = current,
                    ["total"] = total,
                    ["stage"] = stage,
                    ["message"] = message,
                    ["updatedAt"] = DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture),
                };
                string tmp = progressPath + ".tmp";
                File.WriteAllText(tmp, payload.ToString(Formatting.None));
                if (File.Exists(progressPath)) File.Delete(progressPath);
                File.Move(tmp, progressPath);
            } catch {
                // Progress reporting is best-effort and must never fail a capture.
            }
        }

        static string ResolveFfmpegPath() {
            string env = Environment.GetEnvironmentVariable("FFMPEG_PATH");
            if (!string.IsNullOrWhiteSpace(env) && File.Exists(env)) return env;
            return "ffmpeg";
        }
    }
}
