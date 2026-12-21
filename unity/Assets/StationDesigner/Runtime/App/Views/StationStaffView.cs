using System;
using System.Collections.Generic;
using Metro.App;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App.Views {
    /// <summary>Result of picking a rendered station staff member or live train driver.</summary>
    public struct StaffPickHit {
        public string Id;
        public StaffRole Role;
        public bool Moving;
        public float Distance;
    }

    /// <summary>
    /// Renders automatic station staff (security, ticketing/help desk, store, office,
    /// restricted-zone mechanic, cleaner) and live train cab drivers in Unity 6 URP,
    /// mirroring <c>game/src/render/stationStaffView.ts</c> + <c>TrainSystem.staffLeadingCab</c>.
    ///
    /// Uses the local <see cref="PassengerCatalogue"/> (<c>soft-male-commuter-none</c>) through
    /// <see cref="PassengerCatalogueAnchor.Resolve"/> so public packs stay free of internal
    /// review-only character assets while Editor Play Mode, local WebGL, and portable Windows
    /// builds render full uniformed animated staff.
    /// </summary>
    public sealed class StationStaffView : MonoBehaviour {
        static readonly List<StationStaffView> ActiveViewList = new List<StationStaffView>(2);
        public static IReadOnlyList<StationStaffView> ActiveViews => ActiveViewList;

        void OnEnable() {
            if (!ActiveViewList.Contains(this)) ActiveViewList.Add(this);
        }

        void OnDisable() {
            ActiveViewList.Remove(this);
        }

        const double BinApproachSeconds = 0.85;
        const double StaffSpeed = 1.05;
        const double WalkCycleSeconds = 1.12;
        const double WalkStride = 1.15 * 1.12;
        const float FrustumBoundsCenterY = 0.85f;
        const float FrustumBoundsExtentXZ = 0.45f;
        const float FrustumBoundsExtentY = 0.95f;
        const float ContactShadowBaseHalfWidth = 0.28f;
        const float ContactShadowBaseHalfDepth = 0.22f;
        const float ContactShadowYOffset = 0.015f;

        internal struct PatrolLeg {
            public StaffPoint From;
            public StaffPoint To;
            public double Starts;
            public double Leaves;
            public double Walks;
            public double Ends;
            public double Distance;
        }

        public sealed class StaffActor {
            public StaffPost Post;
            internal PatrolLeg[] Legs;
            public double Duration;
            public double Stagger;
            public StaffTask BaseAction;
            public double BasePhase;
            public bool Moving;

            public GameObject Root;
            public Transform RootTransform;
            public GameObject Rig;
            public SkinnedMeshRenderer Skin;
            public SkinnedMeshRenderer HairSkin;
            public bool IsAnime;
            public AnimePersonSpec AnimeSpec;
            public AnimationClip IdleClip;
            public AnimationClip WaitClip;
            public AnimationClip SitClip;
            public AnimationClip WalkClip;
            public StaffRigBones Bones;
            internal AnimeContactRig ContactRig;
            public StationVisibilityTarget Target;
            public readonly int[] BandSlot = new int[1];
            public bool TargetBound;
            public bool RootActive;
            public bool Visible;
            public bool FrustumCulled;
            public bool ForceRenderingOff;
            public bool Sampled;
            public int LastBand = int.MinValue;
            public bool LastGradeOwned;
            public Vector3 LastPosition = new Vector3(float.NaN, float.NaN, float.NaN);
            public double LastHeading = double.NaN;
            public StaffPoint CurrentPoint;
            public float Height = 1.72f;
            public double LastAnimTime = double.NaN;
            public StaffTask LastAnimTask = StaffTask.None;
            public bool LastAnimWalking;
        }

        sealed class TrainDriverActor {
            public string TrainId;
            public TrainConsistView Consist;
            public GameObject Root;
            public GameObject Rig;
            public SkinnedMeshRenderer Skin;
            public SkinnedMeshRenderer HairSkin;
            public bool IsAnime;
            public AnimePersonSpec AnimeSpec;
            public AnimationClip IdleClip;
            public AnimationClip WaitClip;
            public AnimationClip SitClip;
            public AnimationClip WalkClip;
            public StaffRigBones Bones;
            internal AnimeContactRig ContactRig;
            public StationVisibilityTarget Target;
            public bool Express;
            public double Phase;
            public bool Sampled;
            public double LastAnimTime = double.NaN;
            public bool Active;
        }

        PassengerCatalogue catalogue;
        PassengerCatalogueEntry baseEntry;
        AnimePeopleCatalogue animeCatalogue;
        AnimeBodyRigAsset animeManRig;
        AnimeBodyRigAsset animeWomanRig;
        Shader animeShader;
        Material animeHairMaterial;
        readonly Dictionary<Texture2D, Material> animeStaffMaterials = new Dictionary<Texture2D, Material>();
        static readonly int AtlasProp = Shader.PropertyToID("_Atlas");
        static readonly int BaseColorProp = Shader.PropertyToID("_BaseColor");
        static readonly int TintColorProp = Shader.PropertyToID("_TintColor");
        static readonly int ToneProp = Shader.PropertyToID("_Tone");
        StationWorldView world;
        PassengerSupportResolver supportResolver;

        Mesh staffMesh;
        AnimationClip idleClip;
        AnimationClip waitClip;
        AnimationClip sitClip;
        AnimationClip walkClip;

        readonly Material[] roleMaterials = new Material[7];
        readonly Material[][] roleMaterialArrays = new Material[7][];
        string currentCity = "";

        readonly List<StaffActor> workers = new List<StaffActor>();
        readonly Dictionary<string, StaffActor> workersById = new Dictionary<string, StaffActor>(StringComparer.Ordinal);
        readonly List<StaffActor> doorPatrols = new List<StaffActor>();
        readonly Dictionary<string, TrainDriverActor> driversByTrainId = new Dictionary<string, TrainDriverActor>(StringComparer.Ordinal);
        readonly HashSet<string> openDoors = new HashSet<string>(StringComparer.Ordinal);
        readonly HashSet<string> liveTrainScratch = new HashSet<string>(StringComparer.Ordinal);
        readonly List<string> staleTrainScratch = new List<string>();
        readonly Plane[] frustumPlanes = new Plane[6];
        readonly Plane[] captureFrustumPlanes = new Plane[6];
        readonly List<Matrix4x4> contactShadowMatrices = new List<Matrix4x4>(64);
        Material contactShadowMaterial;
        double lastSimTime;

        public IReadOnlyCollection<string> OpenDoors => openDoors;
        public int StaffCount => workers.Count;
        public int ActiveDriverCount {
            get {
                int count = 0;
                foreach (var d in driversByTrainId.Values) if (d.Active) count++;
                return count;
            }
        }
        public int VisibleStaffCount { get; private set; }
        public bool IsAnimeMode => animeCatalogue != null;
        public bool HasBaseEntry => animeCatalogue != null
            ? (animeManRig != null && animeWomanRig != null)
            : (baseEntry != null && staffMesh != null);
        public IReadOnlyList<StaffActor> Workers => workers;

        public static StationStaffView Build(Transform parent, PassengerCatalogue catalogue, string city) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            if (catalogue == null) throw new ArgumentNullException(nameof(catalogue));
            var view = parent.gameObject.AddComponent<StationStaffView>();
            view.Initialize(catalogue, city);
            return view;
        }

        public static StationStaffView Build(Transform parent, AnimePeopleCatalogue animeCatalogue, string city) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            if (animeCatalogue == null) throw new ArgumentNullException(nameof(animeCatalogue));
            var view = parent.gameObject.AddComponent<StationStaffView>();
            view.InitializeAnime(animeCatalogue, city);
            return view;
        }

        void InitializeAnime(AnimePeopleCatalogue cat, string city) {
            animeCatalogue = cat;
            currentCity = StationStaffUniforms.NormalizeCity(city);
            cat.TryGetBody(AnimePersonBody.Man, out animeManRig);
            cat.TryGetBody(AnimePersonBody.Woman, out animeWomanRig);
            cat.LoadStaffCityPack(currentCity);
        }

        Shader ResolveAnimeShader() {
            if (animeShader == null) {
                animeShader = Shader.Find(AnimePeopleCatalogue.ShaderName)
                    ?? Shader.Find("Universal Render Pipeline/Lit")
                    ?? Shader.Find("Unlit/Texture");
            }
            return animeShader;
        }

        Material GetAnimeHairMaterial() {
            if (animeHairMaterial != null) return animeHairMaterial;
            animeHairMaterial = new Material(ResolveAnimeShader()) {
                name = "anime-staff-hair-black",
                enableInstancing = false,
            };
            if (animeCatalogue?.hairRamp != null && animeHairMaterial.HasProperty(AtlasProp)) {
                animeHairMaterial.SetTexture(AtlasProp, animeCatalogue.hairRamp);
            }
            if (animeHairMaterial.HasProperty(BaseColorProp)) animeHairMaterial.SetColor(BaseColorProp, Color.white);
            if (animeHairMaterial.HasProperty(TintColorProp)) animeHairMaterial.SetColor(TintColorProp, Color.white);
            if (animeHairMaterial.HasProperty(ToneProp)) animeHairMaterial.SetFloat(ToneProp, 1f);
            return animeHairMaterial;
        }

        Material GetAnimeStaffMaterial(Texture2D atlas) {
            if (atlas != null && animeStaffMaterials.TryGetValue(atlas, out var cached) && cached != null) return cached;
            var mat = new Material(ResolveAnimeShader()) {
                name = "anime-staff-" + (atlas != null ? atlas.name : "blank"),
                enableInstancing = false,
            };
            if (atlas != null && mat.HasProperty(AtlasProp)) mat.SetTexture(AtlasProp, atlas);
            if (mat.HasProperty(BaseColorProp)) mat.SetColor(BaseColorProp, Color.white);
            if (mat.HasProperty(TintColorProp)) mat.SetColor(TintColorProp, Color.white);
            if (mat.HasProperty(ToneProp)) mat.SetFloat(ToneProp, 1f);
            if (atlas != null) animeStaffMaterials[atlas] = mat;
            return mat;
        }

        void DisposeAnimeMaterials() {
            if (animeHairMaterial != null) { DestroyNow(animeHairMaterial); animeHairMaterial = null; }
            foreach (var mat in animeStaffMaterials.Values) {
                if (mat != null) DestroyNow(mat);
            }
            animeStaffMaterials.Clear();
        }

        static Transform[] ResolveRuntimeBones(Transform rigRoot, string[] boneNames) {
            var map = new Dictionary<string, Transform>(boneNames.Length, StringComparer.Ordinal);
            foreach (var t in rigRoot.GetComponentsInChildren<Transform>(true)) {
                if (!map.ContainsKey(t.name)) map[t.name] = t;
            }
            var bones = new Transform[boneNames.Length];
            for (int i = 0; i < boneNames.Length; i++) map.TryGetValue(boneNames[i], out bones[i]);
            return bones;
        }

        static SkinnedMeshRenderer CreateAnimeSubRenderer(GameObject parent, string name, Transform[] bones, Bounds localBounds) {
            var child = new GameObject(name);
            child.transform.SetParent(parent.transform, false);
            var smr = child.AddComponent<SkinnedMeshRenderer>();
            smr.bones = bones;
            smr.rootBone = bones != null && bones.Length > 0 ? bones[0] : parent.transform;
            smr.quality = ModelDetailTiers.IsHigh() ? SkinQuality.Bone4 : SkinQuality.Bone2;
            smr.updateWhenOffscreen = false;
            smr.skinnedMotionVectors = false;
            smr.shadowCastingMode = ShadowCastingMode.Off;
            smr.localBounds = localBounds;
            return smr;
        }

        static void SetStaffForceRenderingOff(StaffActor actor, bool off) {
            if (actor == null) return;
            actor.ForceRenderingOff = off;
            if (actor.Skin != null) actor.Skin.forceRenderingOff = off;
            if (actor.HairSkin != null) actor.HairSkin.forceRenderingOff = off;
        }

        static void SetDriverForceRenderingOff(TrainDriverActor driver, bool off) {
            if (driver == null) return;
            if (driver.Skin != null) driver.Skin.forceRenderingOff = off;
            if (driver.HairSkin != null) driver.HairSkin.forceRenderingOff = off;
        }

        void Initialize(PassengerCatalogue cat, string city) {
            catalogue = cat;
            currentCity = StationStaffUniforms.NormalizeCity(city);

            if (!cat.TryGet(StationStaffUniforms.BaseRecipeId, out baseEntry)) {
                var adults = cat.Pool(false);
                if (adults != null && adults.Length > 0) cat.TryGetAt(adults[0], out baseEntry);
            }
            if (baseEntry == null || baseEntry.prefab == null) return;

            var srcSkin = baseEntry.prefab.GetComponentInChildren<SkinnedMeshRenderer>(true);
            Mesh sourceMesh = srcSkin != null ? srcSkin.sharedMesh : null;
            Material[] sourceMaterials = srcSkin != null ? srcSkin.sharedMaterials : null;
            var activeTier = ModelDetailTiers.Active;
            if (activeTier == ModelDetailTier.Low && baseEntry.simplifiedMesh != null && baseEntry.simplifiedMesh.mesh != null) {
                sourceMesh = baseEntry.simplifiedMesh.mesh;
                sourceMaterials = baseEntry.simplifiedMesh.materials;
            } else if (activeTier == ModelDetailTier.Balanced && baseEntry.reducedMesh != null && baseEntry.reducedMesh.mesh != null) {
                sourceMesh = baseEntry.reducedMesh.mesh;
                sourceMaterials = baseEntry.reducedMesh.materials;
            }
            if (sourceMesh != null) {
                staffMesh = StationStaffUniforms.BuildUniformMesh(sourceMesh, sourceMaterials, "staff-" + ModelDetailTiers.ProfileName(activeTier));
            }

            idleClip = cat.Clip("Idle");
            waitClip = cat.Clip("Wait") ?? idleClip;
            sitClip = cat.Clip("Sit") ?? waitClip;
            walkClip = cat.Clip("Walk") ?? cat.Clip("WalkSlow") ?? idleClip;

            for (int r = 0; r < roleMaterials.Length; r++) {
                var mat = StationStaffUniforms.CreateRoleMaterial(currentCity, (StaffRole)r);
                roleMaterials[r] = mat;
                roleMaterialArrays[r] = new[] { mat };
            }
        }

        public void BindWorld(StationWorldView stationWorld, PassengerSupportResolver resolver = null) {
            if (!ReferenceEquals(world, stationWorld)) {
                if (world != null) world.VisibilityApplied -= RefreshContactShadows;
                world = stationWorld;
                if (world != null) world.VisibilityApplied += RefreshContactShadows;
            }
            supportResolver = resolver ?? (stationWorld != null && stationWorld.Document != null
                ? new PassengerSupportResolver(stationWorld.Document, stationWorld.Index)
                : null);
        }

        public void SetSupportResolver(PassengerSupportResolver resolver) {
            supportResolver = resolver;
        }

        public void SetCity(string city) {
            string normalized = StationStaffUniforms.NormalizeCity(city);
            if (string.Equals(currentCity, normalized, StringComparison.Ordinal)) return;
            currentCity = normalized;
            if (animeCatalogue != null) {
                animeCatalogue.LoadStaffCityPack(currentCity);
                for (int i = 0; i < workers.Count; i++) {
                    RefreshAnimeStaffAppearance(workers[i], workers[i].Post.Role, workers[i].Post.Id);
                }
                foreach (var d in driversByTrainId.Values) {
                    RefreshAnimeDriverAppearance(d);
                }
                return;
            }
            for (int r = 0; r < roleMaterials.Length; r++) {
                var mat = roleMaterials[r];
                if (mat == null) continue;
                StationStaffUniforms.ApplyToMaterial(mat, currentCity, (StaffRole)r);
            }
            if (world != null) {
                for (int i = 0; i < workers.Count; i++) {
                    if (workers[i].Skin != null) world.RecaptureArtwork(workers[i].Skin);
                }
                foreach (var d in driversByTrainId.Values) {
                    if (d.Skin != null) world.RecaptureArtwork(d.Skin);
                }
            }
        }

        void RefreshAnimeStaffAppearance(StaffActor actor, StaffRole role, string staffId) {
            if (actor == null || !actor.IsAnime || animeCatalogue == null) return;
            var spec = AnimePeopleGenerator.GenerateStaff(currentCity, role, staffId);
            actor.AnimeSpec = spec;
            if (animeCatalogue.TryGetStaffUniform(currentCity, spec.Body, role, out var uniformAsset)) {
                actor.Skin.sharedMesh = uniformAsset.mesh;
                var bodyMats = new[] { GetAnimeStaffMaterial(uniformAsset.atlas) };
                if (actor.Target != null) actor.Target.SetBaseMaterials(actor.Skin, bodyMats, applyToRenderer: true);
                if (world == null || actor.Target == null) actor.Skin.sharedMaterials = bodyMats;
                if (world != null) world.RecaptureArtwork(actor.Skin);
            }
            if (actor.HairSkin != null) {
                bool hasHair = animeCatalogue.TryGetHair(spec.Body, spec.HairCut, spec.WearsHat, out var hairMesh);
                actor.HairSkin.sharedMesh = hasHair ? hairMesh : null;
                actor.HairSkin.gameObject.SetActive(hasHair);
            }
        }

        void RefreshAnimeDriverAppearance(TrainDriverActor driver) {
            if (driver == null || !driver.IsAnime || animeCatalogue == null) return;
            var spec = AnimePeopleGenerator.GenerateStaff(currentCity, StaffRole.Driver, "driver:" + driver.TrainId);
            driver.AnimeSpec = spec;
            if (animeCatalogue.TryGetStaffUniform(currentCity, spec.Body, StaffRole.Driver, out var uniformAsset)) {
                driver.Skin.sharedMesh = uniformAsset.mesh;
                var bodyMats = new[] { GetAnimeStaffMaterial(uniformAsset.atlas) };
                if (driver.Target != null) driver.Target.SetBaseMaterials(driver.Skin, bodyMats, applyToRenderer: true);
                if (world == null || driver.Target == null) driver.Skin.sharedMaterials = bodyMats;
                if (world != null) world.RecaptureArtwork(driver.Skin);
            }
            if (driver.HairSkin != null) {
                bool hasHair = animeCatalogue.TryGetHair(spec.Body, spec.HairCut, spec.WearsHat, out var hairMesh);
                driver.HairSkin.sharedMesh = hasHair ? hairMesh : null;
                driver.HairSkin.gameObject.SetActive(hasHair);
            }
        }

        public void SetRoster(IReadOnlyList<StaffPost> roster) {
            if (roster == null || roster.Count == 0 || !HasBaseEntry) {
                ClearWorkers();
                return;
            }
            if (workers.Count == 0) {
                for (int i = 0; i < roster.Count; i++) {
                    var post = roster[i];
                    if (post == null) continue;
                    var actor = SpawnWorker(post);
                    if (actor == null) continue;
                    workers.Add(actor);
                    if (!string.IsNullOrEmpty(post.Id)) workersById[post.Id] = actor;
                    for (int l = 0; l < actor.Legs.Length; l++) {
                        if (!string.IsNullOrEmpty(actor.Legs[l].From.DoorKey)) {
                            doorPatrols.Add(actor);
                            break;
                        }
                    }
                }
                return;
            }

            var nextWorkers = new List<StaffActor>(roster.Count);
            var reused = new HashSet<StaffActor>();
            for (int i = 0; i < roster.Count; i++) {
                var post = roster[i];
                if (post == null) continue;
                StaffActor actor = null;
                if (!string.IsNullOrEmpty(post.Id) &&
                    workersById.TryGetValue(post.Id, out var existing) &&
                    existing != null && existing.Root != null &&
                    !reused.Contains(existing) &&
                    PostsEquivalent(existing.Post, post)) {
                    actor = existing;
                    reused.Add(existing);
                } else {
                    actor = SpawnWorker(post);
                }
                if (actor != null) nextWorkers.Add(actor);
            }

            for (int i = 0; i < workers.Count; i++) {
                var old = workers[i];
                if (reused.Contains(old)) continue;
                if (old.TargetBound) {
                    old.TargetBound = false;
                    world?.UnbindRuntimeTarget(old.Target);
                }
                if (old.Root != null) DestroyNow(old.Root);
            }

            workers.Clear();
            workersById.Clear();
            doorPatrols.Clear();
            openDoors.Clear();
            for (int i = 0; i < nextWorkers.Count; i++) {
                var actor = nextWorkers[i];
                workers.Add(actor);
                if (!string.IsNullOrEmpty(actor.Post?.Id)) workersById[actor.Post.Id] = actor;
                for (int l = 0; l < actor.Legs.Length; l++) {
                    if (!string.IsNullOrEmpty(actor.Legs[l].From.DoorKey)) {
                        doorPatrols.Add(actor);
                        break;
                    }
                }
            }
        }

        static bool PostsEquivalent(StaffPost a, StaffPost b) {
            if (ReferenceEquals(a, b)) return true;
            if (a == null || b == null) return false;
            if (a.Role != b.Role || a.Task != b.Task || a.Seated != b.Seated || a.StaggerPatrol != b.StaggerPatrol) return false;
            if (!NearlyEqual(a.X, b.X) || !NearlyEqual(a.Y, b.Y) || !NearlyEqual(a.Z, b.Z) || !NearlyEqual(a.Yaw, b.Yaw)) return false;
            int lenA = a.Patrol?.Length ?? 0;
            int lenB = b.Patrol?.Length ?? 0;
            if (lenA != lenB) return false;
            for (int i = 0; i < lenA; i++) {
                var pa = a.Patrol[i];
                var pb = b.Patrol[i];
                if (!NearlyEqual(pa.X, pb.X) || !NearlyEqual(pa.Y, pb.Y) || !NearlyEqual(pa.Z, pb.Z) ||
                    !NearlyEqual(pa.Yaw, pb.Yaw) || pa.HasServiceWalk != pb.HasServiceWalk ||
                    (pa.HasServiceWalk && !NearlyEqual(pa.ServiceWalk, pb.ServiceWalk)) ||
                    pa.Task != pb.Task || !string.Equals(pa.DoorKey, pb.DoorKey, StringComparison.Ordinal)) {
                    return false;
                }
            }
            return true;
        }

        static bool NearlyEqual(double a, double b) =>
            (double.IsNaN(a) && double.IsNaN(b)) || Math.Abs(a - b) <= 1e-4;

        StaffActor SpawnAnimeWorker(StaffPost post, PatrolLeg[] legs, double duration, StaffTask baseClip, double stagger) {
            var spec = AnimePeopleGenerator.GenerateStaff(currentCity, post.Role, post.Id);
            var bodyRig = spec.Body == AnimePersonBody.Man ? animeManRig : animeWomanRig;
            if (bodyRig == null || bodyRig.rigPrefab == null) return null;
            if (!animeCatalogue.TryGetStaffUniform(currentCity, spec.Body, post.Role, out var uniformAsset)) return null;

            var root = new GameObject("staff:" + StaffRoleNames.Key(post.Role) + ":" + post.Id);
            root.transform.SetParent(transform, false);
            var rig = Instantiate(bodyRig.rigPrefab, root.transform, false);
            rig.name = spec.RecipeKey;
            var anim = rig.GetComponentInChildren<Animation>(true);
            if (anim != null) anim.enabled = false;

            var bones = ResolveRuntimeBones(rig.transform, bodyRig.boneNames);
            var localBounds = new Bounds(new Vector3(0f, 0.9f, 0f), new Vector3(1.4f, 2.2f, 1.4f));
            var bodySkin = CreateAnimeSubRenderer(rig, "Body", bones, localBounds);
            var hairSkin = CreateAnimeSubRenderer(rig, "Hair", bones, localBounds);

            bodySkin.sharedMesh = uniformAsset.mesh;
            bodySkin.sharedMaterials = new[] { GetAnimeStaffMaterial(uniformAsset.atlas) };
            bodySkin.forceRenderingOff = true;

            bool hasHair = animeCatalogue.TryGetHair(spec.Body, spec.HairCut, spec.WearsHat, out var hairMesh);
            hairSkin.sharedMesh = hasHair ? hairMesh : null;
            hairSkin.sharedMaterials = new[] { GetAnimeHairMaterial() };
            hairSkin.gameObject.SetActive(hasHair);
            hairSkin.forceRenderingOff = true;

            var target = root.AddComponent<StationVisibilityTarget>();
            target.Configure(StationPartRole.Actor, Array.Empty<int>(), isParked: true);
            target.Refresh();
            target.Apply(StationDrawMode.Hidden, null);

            var aIdle = bodyRig.Clip("Idle");
            var aWait = bodyRig.Clip("Wait") ?? aIdle;
            var aSit = bodyRig.Clip("Sit") ?? aWait;
            var aWalk = bodyRig.Clip("Walk") ?? bodyRig.Clip("WalkSlow") ?? aIdle;

            var actor = new StaffActor {
                Post = post,
                Legs = legs,
                Duration = duration,
                Stagger = stagger,
                BaseAction = baseClip,
                BasePhase = StationStaffWorkPoser.WorkPhase(post.Id, baseClip),
                Moving = legs.Length > 1,
                Root = root,
                RootTransform = root.transform,
                Rig = rig,
                Skin = bodySkin,
                HairSkin = hairSkin,
                IsAnime = true,
                AnimeSpec = spec,
                IdleClip = aIdle,
                WaitClip = aWait,
                SitClip = aSit,
                WalkClip = aWalk,
                ContactRig = new AnimeContactRig(rig.transform, bones),
                Bones = StaffRigBones.Bind(rig.transform),
                Target = target,
                RootActive = true,
                ForceRenderingOff = true,
                CurrentPoint = post.BasePoint,
                Height = post.Seated ? (spec.Body == AnimePersonBody.Man ? 1.42f : 1.32f) : AnimeHairCatalog.BaseHeightMetres(spec.Body),
            };
            target.ModeApplied += mode => {
                actor.Visible = mode != StationDrawMode.Hidden;
            };
            return actor;
        }

        StaffActor SpawnWorker(StaffPost post) {
            var legs = BuildLegs(post, out double duration);
            var baseClip = post.Task != StaffTask.None ? post.Task : StaffRoleNames.DefaultClip(post.Role, post.Seated);
            double dwell = post.Role == StaffRole.Office ? StationStaffPlanner.OfficeShiftSeconds
                : post.Role == StaffRole.Mechanic ? StationStaffPlanner.MechanicInspectionSeconds
                : StaffRoleNames.ClipDuration(StaffTask.Bin);
            double stagger = post.StaggerPatrol
                ? StationStaffWorkPoser.HashString((post.Id ?? "") + ":shift") / 4294967296.0 *
                  (post.Role == StaffRole.Office ? 60.0 : dwell * 0.75)
                : 0.0;
            if (animeCatalogue != null) {
                return SpawnAnimeWorker(post, legs, duration, baseClip, stagger);
            }

            var root = new GameObject("staff:" + StaffRoleNames.Key(post.Role) + ":" + post.Id);
            root.transform.SetParent(transform, false);
            var rig = Instantiate(baseEntry.prefab, root.transform, false);
            rig.name = baseEntry.recipe;
            var skin = rig.GetComponentInChildren<SkinnedMeshRenderer>(true);
            if (skin == null) {
                DestroyNow(root);
                return null;
            }
            skin.sharedMesh = staffMesh;
            skin.quality = ModelDetailTiers.IsHigh() ? SkinQuality.Auto : SkinQuality.Bone2;
            skin.sharedMaterials = roleMaterialArrays[(int)post.Role];
            skin.updateWhenOffscreen = false;
            skin.localBounds = new Bounds(new Vector3(0f, 0.9f, 0f), new Vector3(1.4f, 2.2f, 1.4f));
            skin.forceRenderingOff = true;

            var target = root.AddComponent<StationVisibilityTarget>();
            target.Configure(StationPartRole.Actor, Array.Empty<int>(), isParked: true);
            target.Refresh();
            target.Apply(StationDrawMode.Hidden, null);

            var actor = new StaffActor {
                Post = post,
                Legs = legs,
                Duration = duration,
                Stagger = stagger,
                BaseAction = baseClip,
                BasePhase = StationStaffWorkPoser.WorkPhase(post.Id, baseClip),
                Moving = legs.Length > 1,
                Root = root,
                RootTransform = root.transform,
                Rig = rig,
                Skin = skin,
                Bones = StaffRigBones.Bind(rig.transform),
                Target = target,
                RootActive = true,
                ForceRenderingOff = true,
                CurrentPoint = post.BasePoint,
                Height = post.Seated ? 1.38f : 1.72f,
            };
            target.ModeApplied += mode => {
                actor.Visible = mode != StationDrawMode.Hidden;
            };
            return actor;
        }

        static PatrolLeg[] BuildLegs(StaffPost post, out double duration) {
            duration = 0.0;
            var route = post.Patrol;
            if (route == null || route.Length == 0) return Array.Empty<PatrolLeg>();
            double dwell = post.Role == StaffRole.Office ? StationStaffPlanner.OfficeShiftSeconds
                : post.Role == StaffRole.Mechanic ? StationStaffPlanner.MechanicInspectionSeconds
                : StaffRoleNames.ClipDuration(StaffTask.Bin);
            double doorSeconds = StaffRoleNames.ClipDuration(StaffTask.Door);
            var legs = new PatrolLeg[route.Length];
            double distance = 0.0;
            for (int i = 0; i < route.Length; i++) {
                var from = route[i];
                var to = route[(i + 1) % route.Length];
                double starts = duration;
                double leaves = starts + (!double.IsNaN(from.Yaw) && !double.IsInfinity(from.Yaw) ? dwell : 0.0);
                double walks = leaves + (!string.IsNullOrEmpty(from.DoorKey) ? doorSeconds : 0.0);
                double metres = Math.Sqrt((to.X - from.X) * (to.X - from.X) + (to.Y - from.Y) * (to.Y - from.Y));
                duration = walks + metres / StaffSpeed;
                legs[i] = new PatrolLeg {
                    From = from,
                    To = to,
                    Starts = starts,
                    Leaves = leaves,
                    Walks = walks,
                    Ends = duration,
                    Distance = distance,
                };
                distance += metres;
            }
            return legs;
        }

        static int PatrolLegAt(PatrolLeg[] legs, double phase) {
            int low = 0, high = legs.Length - 1;
            while (low < high) {
                int mid = (low + high) >> 1;
                if (phase < legs[mid].Ends) high = mid;
                else low = mid + 1;
            }
            return low;
        }

        static float SmoothStep(float edge0, float edge1, float x) {
            if (Mathf.Approximately(edge1, edge0)) return x >= edge1 ? 1f : 0f;
            float t = Mathf.Clamp01((x - edge0) / (edge1 - edge0));
            return t * t * (3f - 2f * t);
        }

        public void Render(double simTimeSeconds, bool playing, string city, IReadOnlyList<TrainConsistView> consists) {
            if (!string.IsNullOrEmpty(city)) SetCity(city);
            lastSimTime = simTimeSeconds;

            openDoors.Clear();
            for (int i = 0; i < doorPatrols.Count; i++) {
                var worker = doorPatrols[i];
                if (worker.Duration <= 0.0 || worker.Legs.Length == 0) continue;
                double phase = ModPositive(simTimeSeconds + worker.Stagger, worker.Duration);
                var leg = worker.Legs[PatrolLegAt(worker.Legs, phase)];
                if (phase >= leg.Leaves && !string.IsNullOrEmpty(leg.From.DoorKey)) {
                    openDoors.Add(leg.From.DoorKey);
                }
            }

            if (!HasBaseEntry) return;

            var rig = StationViewFeature.Active;
            var cam = rig != null && rig.viewCamera != null ? rig.viewCamera : Camera.main;
            var lodCam = StationExplodedView.IsStandaloneActive
                ? StationViewFeature.ActiveExploded?.ViewerCamera
                : cam;
            bool hasCam = Application.isPlaying && lodCam != null;
            Vector3 camPos = hasCam ? lodCam.transform.position : Vector3.zero;
            if (hasCam) GeometryUtility.CalculateFrustumPlanes(lodCam, frustumPlanes);

            var vis = world != null ? world.Visibility : null;
            bool everyStorey = vis == null || vis.State.HideUi || vis.State.Cutaway;
            int activeLevel = vis != null ? vis.State.ActiveLevel : 0;
            bool hideGround = vis != null && vis.State.HideGround;
            bool sectionClip = vis != null && vis.SectionClipping;
            var grid = vis != null ? vis.State.Grid : (world != null
                ? StationLevelGrid.FromDocument(world.Document)
                : default);
            float scale = (float)PassengerAppearance.VisualScale;
            double binServiceSeconds = StaffRoleNames.ClipDuration(StaffTask.Bin);

            contactShadowMatrices.Clear();
            int visibleCount = 0;

            for (int i = 0; i < workers.Count; i++) {
                var actor = workers[i];
                var post = actor.Post;

                StaffPoint point = post.BasePoint;
                StaffTask task = actor.BaseAction;
                double clipTime = actor.BasePhase;
                bool localTime = false;
                bool walking = false;
                double walkDistance = 0.0;
                float gait = 0f;
                bool seated = post.Seated;

                if (actor.Duration > 0.0 && actor.Legs.Length > 0) {
                    double phase = ModPositive(simTimeSeconds + actor.Stagger, actor.Duration);
                    var leg = actor.Legs[PatrolLegAt(actor.Legs, phase)];
                    seated = post.Role == StaffRole.Office && phase < leg.Leaves;
                    if (phase < leg.Leaves) {
                        point = leg.From;
                        if (post.Role == StaffRole.Cleaner) {
                            double service = phase - leg.Starts;
                            double walk = leg.From.HasServiceWalk ? leg.From.ServiceWalk : 0.48;
                            double reach = walk * Math.Min(1.0, Math.Min(service / BinApproachSeconds, (binServiceSeconds - service) / BinApproachSeconds));
                            point.X = leg.From.X + Math.Cos(leg.From.Yaw) * reach;
                            point.Y = leg.From.Y + Math.Sin(leg.From.Yaw) * reach;
                            point.Z = leg.From.Z;
                            point.Yaw = leg.From.Yaw;
                            gait = SmoothStep(0f, 0.1f, (float)reach) * SmoothStep(0f, 0.1f, (float)(walk - reach));
                            walkDistance = reach;
                            if (reach < walk - 1e-4) {
                                walking = true;
                            } else {
                                task = StaffTask.Bin;
                                clipTime = service;
                                localTime = true;
                            }
                        } else if (leg.From.Task != StaffTask.None) {
                            task = leg.From.Task;
                            clipTime = StationStaffWorkPoser.WorkPhase(post.Id, task);
                        }
                    } else if (phase < leg.Walks) {
                        point.X = leg.From.X;
                        point.Y = leg.From.Y;
                        point.Z = leg.From.Z;
                        point.Yaw = Math.Atan2(leg.To.Y - leg.From.Y, leg.To.X - leg.From.X);
                        task = StaffTask.Door;
                        clipTime = phase - leg.Leaves;
                        localTime = true;
                    } else {
                        double span = Math.Max(1e-6, leg.Ends - leg.Walks);
                        double t = (phase - leg.Walks) / span;
                        point.X = leg.From.X + (leg.To.X - leg.From.X) * t;
                        point.Y = leg.From.Y + (leg.To.Y - leg.From.Y) * t;
                        point.Z = leg.From.Z;
                        point.Yaw = Math.Atan2(leg.To.Y - leg.From.Y, leg.To.X - leg.From.X);
                        walkDistance = leg.Distance + (phase - leg.Walks) * StaffSpeed + actor.Stagger;
                        float depart = leg.Walks > leg.Starts ? SmoothStep(0f, 0.16f, (float)(phase - leg.Walks)) : 1f;
                        float arrive = !double.IsNaN(leg.To.Yaw) ? SmoothStep(0f, 0.16f, (float)(leg.Ends - phase)) : 1f;
                        gait = depart * arrive;
                        walking = true;
                    }
                }

                actor.CurrentPoint = point;
                float standingHeight = actor.IsAnime ? AnimeHairCatalog.BaseHeightMetres(actor.AnimeSpec.Body) : 1.72f;
                float seatedHeight = actor.IsAnime ? (actor.AnimeSpec.Body == AnimePersonBody.Man ? 1.42f : 1.32f) : 1.38f;
                actor.Height = (seated ? seatedHeight : standingHeight) * scale;

                int band = 0;
                bool gradeOwned = false;
                int fx = (int)Math.Floor(point.X);
                int fy = (int)Math.Floor(point.Y);
                int supportZ = (int)Math.Floor(point.Z - 1.0 + 1e-3);
                int rawCellZ = (int)Math.Floor(point.Z + 1e-3);
                if (supportResolver != null) {
                    supportResolver.ResolveStatic(fx, fy, supportZ, rawCellZ, in grid, out band, out gradeOwned);
                } else {
                    band = StationModuleLevels.Band(grid, supportZ);
                    gradeOwned = supportZ == StationViewFeature.GroundZ;
                }

                var worldPos = StationCoordinates.Point(new Vector3((float)point.X, (float)point.Y, (float)point.Z));
                bool posDirty = float.IsNaN(actor.LastPosition.x) || (worldPos - actor.LastPosition).sqrMagnitude > 1e-8f;
                bool rotDirty = double.IsNaN(actor.LastHeading) || Math.Abs(point.Yaw - actor.LastHeading) > 1e-5;
                if (posDirty || rotDirty) {
                    actor.RootTransform.SetPositionAndRotation(worldPos, PassengerAppearance.Rotation(point.Yaw));
                    actor.LastPosition = worldPos;
                    actor.LastHeading = point.Yaw;
                }
                if (actor.RootTransform.localScale.x != scale) {
                    actor.RootTransform.localScale = new Vector3(scale, scale, scale);
                }

                if (world != null && actor.Target != null) {
                    bool dirty = !actor.TargetBound || actor.Target.Parked ||
                        actor.LastBand != band || actor.LastGradeOwned != gradeOwned || sectionClip;
                    actor.BandSlot[0] = band;
                    actor.Target.levels = actor.BandSlot;
                    actor.Target.gradeOwned = gradeOwned;
                    actor.Target.parked = false;
                    actor.LastBand = band;
                    actor.LastGradeOwned = gradeOwned;
                    if (!actor.TargetBound) {
                        actor.TargetBound = true;
                        world.BindRuntimeTarget(actor.Target);
                    } else if (dirty) {
                        world.ApplyRuntimeTarget(actor.Target);
                    }
                    actor.Visible = actor.Target.LastMode != StationDrawMode.Hidden;
                } else {
                    if (actor.Target != null && (actor.Target.Parked || actor.Target.LastMode != StationDrawMode.Base)) {
                        actor.Target.parked = false;
                        actor.Target.Apply(StationDrawMode.Base, null);
                    }
                    actor.Visible = true;
                }

                if (!actor.Visible) {
                    if (!actor.ForceRenderingOff && actor.Skin != null) {
                        SetStaffForceRenderingOff(actor, true);
                    }
                    continue;
                }

                if (hasCam) {
                    var bounds = new Bounds(
                        worldPos + new Vector3(0f, FrustumBoundsCenterY, 0f),
                        new Vector3(FrustumBoundsExtentXZ * 2f, FrustumBoundsExtentY * 2f, FrustumBoundsExtentXZ * 2f));
                    bool inFrustum = StationInstancedSurfaceDrawer.IntersectsFrustum(frustumPlanes, in bounds, 0.5f);
                    if (!inFrustum) {
                        actor.FrustumCulled = true;
                        if (!actor.ForceRenderingOff && actor.Skin != null) {
                            SetStaffForceRenderingOff(actor, true);
                        }
                        visibleCount++;
                        continue;
                    }
                }
                actor.FrustumCulled = false;

                double animTime = localTime ? clipTime : simTimeSeconds + clipTime;
                double minDelta = hasCam && (worldPos - camPos).sqrMagnitude > 1600f ? 0.1 : 0.033;
                bool needsSample = !actor.Sampled || actor.LastAnimWalking != walking ||
                    (!walking && actor.LastAnimTask != task) ||
                    double.IsNaN(actor.LastAnimTime) ||
                    Math.Abs((walking ? walkDistance : animTime) - actor.LastAnimTime) >= minDelta;

                if (needsSample) {
                    if (actor.IsAnime) {
                        SampleStaffRigClips(actor.Rig, actor.Bones, actor.IdleClip, actor.WaitClip, actor.SitClip, actor.WalkClip,
                            walking, walkDistance / (actor.ContactRig.StrideScale * scale), gait, task, (float)animTime);
                        actor.ContactRig.Staff(task, (float)animTime, walking);
                    } else {
                        SampleStaffRig(actor.Rig, actor.Bones, walking, walkDistance, gait, task, (float)animTime);
                    }
                    actor.Sampled = true;
                    actor.LastAnimWalking = walking;
                    actor.LastAnimTask = task;
                    actor.LastAnimTime = walking ? walkDistance : animTime;
                }

                if (actor.ForceRenderingOff && actor.Skin != null) {
                    SetStaffForceRenderingOff(actor, false);
                }

                visibleCount++;
                if (!(hideGround && gradeOwned) &&
                    (vis == null || StationVisibilityRules.ContactShadowVisible(band, activeLevel, everyStorey, grid)) &&
                    (!sectionClip || vis.IsPointKept(new Vector3((float)point.X, (float)point.Y, (float)point.Z)))) {
                    contactShadowMatrices.Add(ContactShadowMatrix(worldPos, scale));
                }
            }

            VisibleStaffCount = visibleCount;
            SyncTrainDrivers(consists, simTimeSeconds, hasCam, camPos, activeLevel, everyStorey);
        }

        void SampleStaffRig(GameObject rig, StaffRigBones bones, bool walking, double walkDistance, float gait, StaffTask task, float animTime) =>
            SampleStaffRigClips(rig, bones, idleClip, waitClip, sitClip, walkClip, walking, walkDistance, gait, task, animTime);

        static void SampleStaffRigClips(
            GameObject rig,
            StaffRigBones bones,
            AnimationClip idle,
            AnimationClip wait,
            AnimationClip sit,
            AnimationClip walk,
            bool walking,
            double walkDistance,
            float gait,
            StaffTask task,
            float animTime) {
            if (rig == null) return;
            if (walking) {
                if (gait <= 0.05f && idle != null) {
                    idle.SampleAnimation(rig, 0f);
                } else if (walk != null) {
                    double frac = ModPositive(walkDistance / WalkStride, 1.0);
                    float sampleT = (float)(frac * Math.Min(WalkCycleSeconds, walk.length));
                    walk.SampleAnimation(rig, Mathf.Min(sampleT, Mathf.Max(0f, walk.length - 0.0001f)));
                }
                return;
            }
            bool seated = StaffRoleNames.IsSeatedClip(task);
            var baseClip = seated ? sit : wait;
            if (baseClip != null) {
                float baseT = seated ? Mathf.Min(StationStaffWorkPoser.SeatedBaseTime, Mathf.Max(0f, baseClip.length - 0.0001f)) : 0f;
                baseClip.SampleAnimation(rig, baseT);
            }
            StationStaffWorkPoser.ApplyOverlay(bones, task, animTime);
        }

        void SyncTrainDrivers(
            IReadOnlyList<TrainConsistView> consists,
            double simTimeSeconds,
            bool hasCam,
            Vector3 camPos,
            int activeLevel,
            bool everyStorey) {
            liveTrainScratch.Clear();
            if (consists != null) {
                for (int i = 0; i < consists.Count; i++) {
                    var consist = consists[i];
                    if (consist == null || consist.Root == null || !consist.HasDriverSeat) continue;
                    string id = consist.TrainId ?? "";
                    if (string.IsNullOrEmpty(id)) continue;
                    liveTrainScratch.Add(id);

                    bool active = consist.Visible && consist.Phase != TrainPhase.None;
                    if (!driversByTrainId.TryGetValue(id, out var driver)) {
                        if (!active) continue;
                        driver = SpawnDriver(consist);
                        if (driver == null) continue;
                        driversByTrainId[id] = driver;
                    }
                    driver.Consist = consist;
                    driver.Active = active;
                    if (driver.Root == null) continue;
                    if (driver.Root.activeSelf != active) driver.Root.SetActive(active);
                    if (!active) continue;

                    driver.Root.transform.localPosition = consist.DriverSeatLocalPos;
                    driver.Root.transform.localRotation = Quaternion.Euler(0f, 90f, 0f);
                    driver.Root.transform.localScale = Vector3.one;

                    if (driver.Target != null && world != null) {
                        driver.Target.parked = false;
                        if (consist.LevelBands != null && consist.LevelBands.Length > 0) {
                            driver.Target.levels = consist.LevelBands;
                        }
                        world.ApplyRuntimeTarget(driver.Target);
                        if (driver.Target.LastMode == StationDrawMode.Hidden) {
                            SetDriverForceRenderingOff(driver, true);
                            continue;
                        }
                    }

                    double t = simTimeSeconds + driver.Phase;
                    if (!driver.Sampled || double.IsNaN(driver.LastAnimTime) || Math.Abs(t - driver.LastAnimTime) >= 0.05) {
                        var task = driver.Express ? StaffTask.ExpressDriver : StaffTask.Driver;
                        if (driver.IsAnime) {
                            SampleStaffRigClips(driver.Rig, driver.Bones, driver.IdleClip, driver.WaitClip, driver.SitClip, driver.WalkClip,
                                walking: false, 0.0, 0f, task, (float)t);
                            driver.ContactRig.Staff(task, (float)t, false);
                        } else {
                            SampleStaffRig(driver.Rig, driver.Bones, walking: false, 0.0, 0f, task, (float)t);
                        }
                        driver.Sampled = true;
                        driver.LastAnimTime = t;
                    }
                    if (driver.Skin != null && driver.Skin.forceRenderingOff) {
                        SetDriverForceRenderingOff(driver, false);
                    }
                }
            }

            staleTrainScratch.Clear();
            foreach (var kv in driversByTrainId) {
                if (!liveTrainScratch.Contains(kv.Key)) staleTrainScratch.Add(kv.Key);
            }
            for (int i = 0; i < staleTrainScratch.Count; i++) {
                string staleId = staleTrainScratch[i];
                if (driversByTrainId.TryGetValue(staleId, out var d)) {
                    if (d.Target != null) world?.UnbindRuntimeTarget(d.Target);
                    if (d.Root != null) DestroyNow(d.Root);
                    driversByTrainId.Remove(staleId);
                }
            }
        }

        TrainDriverActor SpawnAnimeDriver(TrainConsistView consist) {
            var spec = AnimePeopleGenerator.GenerateStaff(currentCity, StaffRole.Driver, "driver:" + consist.TrainId);
            var bodyRig = spec.Body == AnimePersonBody.Man ? animeManRig : animeWomanRig;
            if (bodyRig == null || bodyRig.rigPrefab == null) return null;
            if (!animeCatalogue.TryGetStaffUniform(currentCity, spec.Body, StaffRole.Driver, out var uniformAsset)) return null;

            var root = new GameObject("staff:driver:" + consist.TrainId);
            root.transform.SetParent(consist.Root.transform, false);
            root.transform.localPosition = consist.DriverSeatLocalPos;
            root.transform.localRotation = Quaternion.Euler(0f, 90f, 0f);
            root.transform.localScale = Vector3.one;

            var rig = Instantiate(bodyRig.rigPrefab, root.transform, false);
            rig.name = spec.RecipeKey;
            var anim = rig.GetComponentInChildren<Animation>(true);
            if (anim != null) anim.enabled = false;

            var bones = ResolveRuntimeBones(rig.transform, bodyRig.boneNames);
            var localBounds = new Bounds(new Vector3(0f, 0.9f, 0f), new Vector3(1.4f, 2.2f, 1.4f));
            var bodySkin = CreateAnimeSubRenderer(rig, "Body", bones, localBounds);
            var hairSkin = CreateAnimeSubRenderer(rig, "Hair", bones, localBounds);

            bodySkin.sharedMesh = uniformAsset.mesh;
            bodySkin.sharedMaterials = new[] { GetAnimeStaffMaterial(uniformAsset.atlas) };

            bool hasHair = animeCatalogue.TryGetHair(spec.Body, spec.HairCut, spec.WearsHat, out var hairMesh);
            hairSkin.sharedMesh = hasHair ? hairMesh : null;
            hairSkin.sharedMaterials = new[] { GetAnimeHairMaterial() };
            hairSkin.gameObject.SetActive(hasHair);

            var target = root.AddComponent<StationVisibilityTarget>();
            target.Configure(
                StationPartRole.Train,
                consist.LevelBands != null && consist.LevelBands.Length > 0 ? consist.LevelBands : new[] { consist.LevelMin },
                isParked: false);
            target.Refresh();
            world?.BindRuntimeTarget(target);

            var aIdle = bodyRig.Clip("Idle");
            var aWait = bodyRig.Clip("Wait") ?? aIdle;
            var aSit = bodyRig.Clip("Sit") ?? aWait;
            var aWalk = bodyRig.Clip("Walk") ?? bodyRig.Clip("WalkSlow") ?? aIdle;
            var task = consist.DriverExpress ? StaffTask.ExpressDriver : StaffTask.Driver;

            return new TrainDriverActor {
                TrainId = consist.TrainId,
                Consist = consist,
                Root = root,
                Rig = rig,
                Skin = bodySkin,
                HairSkin = hairSkin,
                IsAnime = true,
                AnimeSpec = spec,
                IdleClip = aIdle,
                WaitClip = aWait,
                SitClip = aSit,
                WalkClip = aWalk,
                ContactRig = new AnimeContactRig(rig.transform, bones),
                Bones = StaffRigBones.Bind(rig.transform),
                Target = target,
                Express = consist.DriverExpress,
                Phase = StationStaffWorkPoser.WorkPhase(consist.TrainId, task),
                Active = true,
            };
        }

        TrainDriverActor SpawnDriver(TrainConsistView consist) {
            if (!HasBaseEntry || consist?.Root == null) return null;
            if (animeCatalogue != null) return SpawnAnimeDriver(consist);
            var root = new GameObject("staff:driver:" + consist.TrainId);
            root.transform.SetParent(consist.Root.transform, false);
            root.transform.localPosition = consist.DriverSeatLocalPos;
            root.transform.localRotation = Quaternion.Euler(0f, 90f, 0f);
            root.transform.localScale = Vector3.one;

            var rig = Instantiate(baseEntry.prefab, root.transform, false);
            rig.name = baseEntry.recipe;
            var skin = rig.GetComponentInChildren<SkinnedMeshRenderer>(true);
            if (skin == null) {
                DestroyNow(root);
                return null;
            }
            skin.sharedMesh = staffMesh;
            skin.quality = ModelDetailTiers.IsHigh() ? SkinQuality.Auto : SkinQuality.Bone2;
            skin.sharedMaterials = roleMaterialArrays[(int)StaffRole.Driver];
            skin.updateWhenOffscreen = false;
            skin.localBounds = new Bounds(new Vector3(0f, 0.9f, 0f), new Vector3(1.4f, 2.2f, 1.4f));

            var target = root.AddComponent<StationVisibilityTarget>();
            target.Configure(
                StationPartRole.Train,
                consist.LevelBands != null && consist.LevelBands.Length > 0 ? consist.LevelBands : new[] { consist.LevelMin },
                isParked: false);
            target.Refresh();
            world?.BindRuntimeTarget(target);

            var task = consist.DriverExpress ? StaffTask.ExpressDriver : StaffTask.Driver;
            return new TrainDriverActor {
                TrainId = consist.TrainId,
                Consist = consist,
                Root = root,
                Rig = rig,
                Skin = skin,
                Bones = StaffRigBones.Bind(rig.transform),
                Target = target,
                Express = consist.DriverExpress,
                Phase = StationStaffWorkPoser.WorkPhase(consist.TrainId, task),
                Active = true,
            };
        }

        public bool TryPick(Ray ray, float blocker, StationPickContext context, out StaffPickHit hit) {
            hit = default;
            float best = Mathf.Min(blocker, context.MaxDistance);
            bool found = false;

            for (int i = 0; i < workers.Count; i++) {
                var actor = workers[i];
                if (!actor.Visible || actor.FrustumCulled || actor.Skin == null || !actor.Skin.enabled) continue;
                if ((context.CullingMask & (1 << actor.Skin.gameObject.layer)) == 0) continue;
                if (!actor.Skin.bounds.IntersectRay(ray, out float distance) ||
                    distance < context.MinDistance || distance >= best) continue;
                var docPt = StationCoordinates.WorldToDocument(ray.GetPoint(distance));
                if (world?.Visibility != null && !world.Visibility.IsPointKept(docPt)) continue;
                best = distance;
                hit = new StaffPickHit {
                    Id = actor.Post.Id,
                    Role = actor.Post.Role,
                    Moving = actor.Moving,
                    Distance = distance,
                };
                found = true;
            }

            foreach (var d in driversByTrainId.Values) {
                if (!d.Active || d.Skin == null || !d.Skin.enabled || d.Skin.forceRenderingOff) continue;
                if (d.Target != null && d.Target.LastMode == StationDrawMode.Hidden) continue;
                if ((context.CullingMask & (1 << d.Skin.gameObject.layer)) == 0) continue;
                if (!d.Skin.bounds.IntersectRay(ray, out float distance) ||
                    distance < context.MinDistance || distance >= best) continue;
                var docPt = StationCoordinates.WorldToDocument(ray.GetPoint(distance));
                if (world?.Visibility != null && !world.Visibility.IsPointKept(docPt)) continue;
                best = distance;
                hit = new StaffPickHit {
                    Id = "driver:" + d.TrainId,
                    Role = StaffRole.Driver,
                    Moving = true,
                    Distance = distance,
                };
                found = true;
            }

            return found;
        }

        public bool TryInspectRoute(string id, List<(double X, double Y, double Z)> points, out StaffRole role, out bool moving) {
            points.Clear();
            role = StaffRole.Security;
            moving = false;
            if (string.IsNullOrEmpty(id)) return false;

            if (id.StartsWith("driver:", StringComparison.Ordinal)) {
                string trainId = id.Substring("driver:".Length);
                if (!driversByTrainId.TryGetValue(trainId, out var driver) || !driver.Active || driver.Consist?.Berth == null) {
                    return false;
                }
                role = StaffRole.Driver;
                moving = true;
                var berth = driver.Consist.Berth;
                var pos = driver.Consist.DocumentPosition;
                double z = berth.PlatformTopZ;
                points.Add((pos.x, pos.y, z));
                if (driver.Consist.Phase == TrainPhase.Approach) {
                    points.Add((berth.DocumentPosition.x, berth.DocumentPosition.y, z));
                }
                float endOffset = berth.DepartRun + berth.HalfLength;
                points.Add((
                    berth.DocumentPosition.x + berth.Facing.x * endOffset,
                    berth.DocumentPosition.y + berth.Facing.y * endOffset,
                    z));
                return true;
            }

            if (!workersById.TryGetValue(id, out var worker) || !worker.Visible) return false;
            role = worker.Post.Role;
            moving = worker.Moving;
            if (worker.Legs.Length > 1 && worker.Duration > 0.0) {
                points.Add((worker.CurrentPoint.X, worker.CurrentPoint.Y, worker.CurrentPoint.Z));
                double phase = ModPositive(lastSimTime + worker.Stagger, worker.Duration);
                int index = PatrolLegAt(worker.Legs, phase);
                var leg = worker.Legs[index];
                if (worker.Post.Role == StaffRole.Cleaner && !double.IsNaN(leg.From.Yaw) && phase < leg.Leaves) {
                    points.Add((leg.From.X, leg.From.Y, leg.From.Z));
                }
                for (int i = 0; i < worker.Legs.Length && points.Count < 128; i++) {
                    var next = worker.Legs[(index + i) % worker.Legs.Length].To;
                    points.Add((next.X, next.Y, next.Z));
                    if (!double.IsNaN(next.Yaw)) break;
                }
            }
            return true;
        }

        public void PrepareForCaptureCamera(Camera camera, float maxDistance, List<SkinnedMeshRenderer> unhidden) {
            if (camera == null || unhidden == null || workers.Count == 0) return;
            GeometryUtility.CalculateFrustumPlanes(camera, captureFrustumPlanes);
            var eye = camera.transform.position;
            float maxDistSq = maxDistance * maxDistance;

            for (int i = 0; i < workers.Count; i++) {
                var actor = workers[i];
                if (actor == null || !actor.ForceRenderingOff || !actor.Sampled || actor.Skin == null) continue;
                if (actor.Target != null && actor.Target.LastMode == StationDrawMode.Hidden) continue;
                var pos = actor.LastPosition;
                if (float.IsNaN(pos.x) || (pos - eye).sqrMagnitude > maxDistSq) continue;
                var bounds = new Bounds(
                    pos + new Vector3(0f, FrustumBoundsCenterY, 0f),
                    new Vector3(FrustumBoundsExtentXZ * 2f, FrustumBoundsExtentY * 2f, FrustumBoundsExtentXZ * 2f));
                if (!StationInstancedSurfaceDrawer.IntersectsFrustum(captureFrustumPlanes, in bounds, 0.5f)) continue;
                actor.Skin.forceRenderingOff = false;
                unhidden.Add(actor.Skin);
                if (actor.HairSkin != null) {
                    actor.HairSkin.forceRenderingOff = false;
                    unhidden.Add(actor.HairSkin);
                }
            }
        }

        public static void RestoreAfterCapture(List<SkinnedMeshRenderer> unhidden) {
            if (unhidden == null) return;
            for (int i = 0; i < unhidden.Count; i++) {
                if (unhidden[i] != null) unhidden[i].forceRenderingOff = true;
            }
        }

        void LateUpdate() {
            DrawContactShadowsNow();
        }

        readonly Matrix4x4[] contactShadowBatch = new Matrix4x4[1023];

        public void DrawContactShadowsNow() {
            if (contactShadowMatrices.Count == 0) return;
            if (contactShadowMaterial == null) {
                contactShadowMaterial = StationContactShadowAssets.CreateMaterial(
                    StationContactShadowAssets.PassengerTexture(), "staff contact shadows");
            }
            var mesh = StationContactShadowAssets.QuadMesh();
            if (contactShadowMaterial == null || mesh == null) return;
            var vis = world != null ? world.Visibility : null;
            if (vis != null && contactShadowMaterial.HasProperty("_SectionPlane")) {
                var normal = StationCoordinates.Direction(vis.Section.Normal);
                var point = StationCoordinates.Point(vis.Section.Point);
                contactShadowMaterial.SetVector("_SectionPlane",
                    new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point)));
                contactShadowMaterial.SetFloat("_SectionClip", vis.SectionClipping ? 1f : 0f);
            }
            int total = contactShadowMatrices.Count;
            for (int start = 0; start < total; start += 1023) {
                int count = Math.Min(1023, total - start);
                contactShadowMatrices.CopyTo(start, contactShadowBatch, 0, count);
                Graphics.DrawMeshInstanced(mesh, 0, contactShadowMaterial, contactShadowBatch, count,
                    null, ShadowCastingMode.Off, false, gameObject.layer);
            }
        }

        void RefreshContactShadows() {
            contactShadowMatrices.Clear();
            var vis = world != null ? world.Visibility : null;
            bool everyStorey = vis == null || vis.State.HideUi || vis.State.Cutaway;
            int activeLevel = vis != null ? vis.State.ActiveLevel : 0;
            bool hideGround = vis != null && vis.State.HideGround;
            bool sectionClip = vis != null && vis.SectionClipping;
            var grid = vis != null ? vis.State.Grid : default;
            float scale = (float)PassengerAppearance.VisualScale;

            for (int i = 0; i < workers.Count; i++) {
                var actor = workers[i];
                if (actor == null || !actor.Visible || actor.FrustumCulled || actor.ForceRenderingOff) continue;
                if (hideGround && actor.LastGradeOwned) continue;
                if (vis != null && !StationVisibilityRules.ContactShadowVisible(actor.LastBand, activeLevel, everyStorey, grid)) continue;
                var pos = actor.LastPosition;
                if (float.IsNaN(pos.x)) continue;
                if (sectionClip && !vis.IsPointKept(StationCoordinates.WorldToDocument(pos))) continue;
                contactShadowMatrices.Add(ContactShadowMatrix(pos, scale));
            }
        }

        static Matrix4x4 ContactShadowMatrix(in Vector3 worldPos, float scale) =>
            Matrix4x4.TRS(
                new Vector3(worldPos.x, worldPos.y + ContactShadowYOffset, worldPos.z),
                Quaternion.identity,
                new Vector3(ContactShadowBaseHalfWidth * 2f * scale, 1f, ContactShadowBaseHalfDepth * 2f * scale));

        static double ModPositive(double value, double modulus) {
            if (modulus <= 0.0) return 0.0;
            double r = value % modulus;
            return r < 0.0 ? r + modulus : r;
        }

        void ClearWorkers() {
            for (int i = 0; i < workers.Count; i++) {
                var actor = workers[i];
                if (actor.TargetBound) {
                    actor.TargetBound = false;
                    world?.UnbindRuntimeTarget(actor.Target);
                }
                if (actor.Root != null) DestroyNow(actor.Root);
            }
            workers.Clear();
            workersById.Clear();
            doorPatrols.Clear();
            openDoors.Clear();
            contactShadowMatrices.Clear();
            VisibleStaffCount = 0;
        }

        public void Release() {
            ClearWorkers();
            foreach (var d in driversByTrainId.Values) {
                if (d.Target != null) world?.UnbindRuntimeTarget(d.Target);
                if (d.Root != null) DestroyNow(d.Root);
            }
            driversByTrainId.Clear();
            if (world != null) {
                world.VisibilityApplied -= RefreshContactShadows;
                world = null;
            }
            if (staffMesh != null) { DestroyNow(staffMesh); staffMesh = null; }
            for (int i = 0; i < roleMaterials.Length; i++) {
                if (roleMaterials[i] != null) { DestroyNow(roleMaterials[i]); roleMaterials[i] = null; }
                roleMaterialArrays[i] = null;
            }
            DisposeAnimeMaterials();
            if (contactShadowMaterial != null) { DestroyNow(contactShadowMaterial); contactShadowMaterial = null; }
            supportResolver = null;
        }

        void OnDestroy() {
            Release();
        }

        static void DestroyNow(UnityEngine.Object obj) {
            if (!obj) return;
            if (Application.isPlaying) Destroy(obj);
            else DestroyImmediate(obj);
        }
    }

    /// <summary>
    /// Station-world renderer for automatic station staff and train cab drivers.
    /// Registered alongside <see cref="PassengerCrowdRenderer"/> under role <c>staff</c>.
    /// </summary>
    public sealed class StationStaffRenderer : IStationViewRenderer, IStationLocalViewRenderer {
        sealed class State {
            public StationWorldView World;
            public StationStaffView View;
            public StationViewBuildContext Context;
            public StationDocument CachedDocument;
            public StationDocument SkipGraphMismatchForDocument;
            public StationWalkGraph CachedGraph;
            public List<StaffPost> CachedPosts;
            public PassengerSupportResolver Support;
            public int Serial;
            public LineRenderer RouteLine;
            public Material RouteMaterial;
            public readonly List<(double X, double Y, double Z)> RoutePoints = new List<(double, double, double)>();
        }

        readonly Dictionary<StationWorldView, State> states = new Dictionary<StationWorldView, State>();
        State newest;
        int serial;

        State ActiveState() {
            foreach (var pair in states) {
                if (pair.Key != null && !pair.Key.IsDisposed && pair.Key.IsActivated) return pair.Value;
            }
            return newest;
        }

        public string Role => "staff";
        public StationStaffView View => ActiveState()?.View;
        public static StationStaffRenderer Current { get; private set; }
        public IReadOnlyCollection<string> OpenDoors { get { var s = ActiveState(); return s?.View != null ? s.View.OpenDoors : Array.Empty<string>(); } }

        sealed class StagedStaffSkip : IStationLocalRendererStage {
            readonly State state;
            readonly StationDocument nextDocument;
            readonly StationIndex nextIndex;

            public StagedStaffSkip(State state, StationDocument nextDocument, StationIndex nextIndex) {
                this.state = state;
                this.nextDocument = nextDocument;
                this.nextIndex = nextIndex;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                if (state == null || nextDocument == null) return;
                state.CachedDocument = nextDocument;
                state.SkipGraphMismatchForDocument = nextDocument;
                if (state.Support != null) {
                    state.Support = state.Support.WithDocument(nextDocument, nextIndex);
                    state.View?.SetSupportResolver(state.Support);
                }
            }

            public void Dispose() { }
        }

        static bool IsStaffDirectlyRelevantType(string type) {
            switch (type) {
                case "desk":
                case "booth":
                case "checkout":
                case "bin":
                case "xray-scanner":
                case "metal-detector":
                case "electrical-cabinet":
                case "ac-unit":
                case "shop":
                case "door":
                case "glass":
                case "track":
                case "platform-edge":
                case "stair":
                case "escalator":
                case "walkway":
                case "lift":
                case "exit":
                case "gate":
                case "psd-end":
                    return true;
                default:
                    return false;
            }
        }

        static bool ModuleTouchesAnyStaffPost(StationModuleRecord m, List<StaffPost> posts) {
            if (m == null || posts == null || posts.Count == 0) return false;
            string type = m.Type;
            if (type == "shop" || type == "retail" || type == "sidewalk" || type == "lawn" ||
                type == "tactile" || type == "floor-mark" || StationFootprints.IsCeilingHung(m)) {
                return false;
            }
            if (!StationFootprints.TryClearance(m, out var env, out _) || env.IsEmpty) return false;
            const double Margin = 2.0;
            double x0 = env.X0 - Margin, x1 = env.X1 + Margin;
            double y0 = env.Y0 - Margin, y1 = env.Y1 + Margin;
            double z0 = env.Z0 - Margin, z1 = env.Z1 + Margin;
            for (int i = 0; i < posts.Count; i++) {
                var p = posts[i];
                if (p == null) continue;
                if (p.X >= x0 && p.X <= x1 && p.Y >= y0 && p.Y <= y1 && p.Z >= z0 && p.Z <= z1) return true;
                var route = p.Patrol;
                if (route != null) {
                    for (int r = 0; r < route.Length; r++) {
                        var wp = route[r];
                        if (wp.X >= x0 && wp.X <= x1 && wp.Y >= y0 && wp.Y <= y1 && wp.Z >= z0 && wp.Z <= z1) return true;
                    }
                }
            }
            return false;
        }

        static bool CanSkipStaffRebuild(StationLocalDeltaContext context, List<StaffPost> posts) {
            if (context?.Delta == null || context.CellsChanged) return false;
            var delta = context.Delta;
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                if (!context.PrevIndex.TryGetModule(delta.RemovedModules[i], out var oldMod) || oldMod == null) return false;
                if (IsStaffDirectlyRelevantType(oldMod.Type) || ModuleTouchesAnyStaffPost(oldMod, posts)) return false;
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) return false;
                if (IsStaffDirectlyRelevantType(mod.Type) || ModuleTouchesAnyStaffPost(mod, posts)) return false;
                if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod != null &&
                    (IsStaffDirectlyRelevantType(prevMod.Type) || ModuleTouchesAnyStaffPost(prevMod, posts))) {
                    return false;
                }
            }
            return true;
        }

        public bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            if (context?.World != null && states.TryGetValue(context.World, out var state) &&
                state.CachedDocument != null && state.View != null &&
                CanSkipStaffRebuild(context, state.CachedPosts)) {
                stage = new StagedStaffSkip(state, context.NextDocument, context.NextIndex);
            }
            return true;
        }

        public bool TryPick(StationWorldView world, Ray ray, float blocker, in StationPickContext context, out StaffPickHit hit) {
            hit = default;
            return world != null && states.TryGetValue(world, out var state) &&
                state.View != null && state.View.TryPick(ray, blocker, context, out hit);
        }

        public void Build(StationViewBuildContext context) {
            if (StationEditSession.SelectionKind == "staff") {
                StationEditSession.ClearSelection();
            }
            var state = new State {
                World = context.World,
                Context = context,
                CachedDocument = null,
                CachedGraph = null,
                Support = context.Document != null ? new PassengerSupportResolver(context.Document, context.Index) : null,
                Serial = ++serial,
            };
            states[context.World] = state;
            newest = state;
            Current = this;

            var animeCatalogue = PassengerCatalogueAnchor.HasExplicitInjection ? null : AnimePeopleCatalogueAnchor.Resolve();
            if (animeCatalogue != null) {
                state.View = StationStaffView.Build(context.RoleRoot(Role), animeCatalogue, context.Document?.City);
                state.View.BindWorld(context.World, state.Support);
                return;
            }
            var catalogue = PassengerCatalogueAnchor.Resolve();
            if (catalogue == null) return;
            state.View = StationStaffView.Build(context.RoleRoot(Role), catalogue, context.Document?.City);
            state.View.BindWorld(context.World, state.Support);
        }

        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) {
            var state = ActiveState();
            if (state == null || (state.World != null && state.World.IsDisposed)) return;

            var view = state.View;
            if (view == null && state.Context != null) {
                var animeCatalogue = PassengerCatalogueAnchor.HasExplicitInjection ? null : AnimePeopleCatalogueAnchor.Resolve();
                if (animeCatalogue != null) {
                    var doc = document ?? state.Context.Document;
                    state.Support = doc != null ? new PassengerSupportResolver(doc, index ?? state.Context.Index) : null;
                    view = state.View = StationStaffView.Build(state.Context.RoleRoot(Role), animeCatalogue, doc?.City);
                    view.BindWorld(state.World, state.Support);
                } else {
                    var catalogue = PassengerCatalogueAnchor.Resolve();
                    if (catalogue != null) {
                        var doc = document ?? state.Context.Document;
                        state.Support = doc != null ? new PassengerSupportResolver(doc, index ?? state.Context.Index) : null;
                        view = state.View = StationStaffView.Build(state.Context.RoleRoot(Role), catalogue, doc?.City);
                        view.BindWorld(state.World, state.Support);
                    }
                }
            }
            if (view == null) return;

            var sessionFeed = PassengerPoseFeeds.Source as SessionPassengerFeed;
            var walkGraph = sessionFeed?.Session?.WalkGraph;

            if (document != null && walkGraph != null &&
                (!ReferenceEquals(state.CachedDocument, document) || !ReferenceEquals(state.CachedGraph, walkGraph))) {
                if (ReferenceEquals(state.CachedDocument, document) &&
                    ReferenceEquals(state.SkipGraphMismatchForDocument, document)) {
                    state.CachedGraph = walkGraph;
                    state.SkipGraphMismatchForDocument = null;
                } else {
                    state.CachedDocument = document;
                    state.CachedGraph = walkGraph;
                    state.SkipGraphMismatchForDocument = null;
                    state.Support = state.Support != null
                        ? state.Support.WithDocument(document, index)
                        : new PassengerSupportResolver(document, index);
                    view.SetSupportResolver(state.Support);
                    var posts = StationStaffPlanner.Build(document, index, walkGraph);
                    state.CachedPosts = posts;
                    view.SetRoster(posts);
                }
            }

            var consists = TrainConsistRenderer.Current?.Consists;
            view.Render(clock.PresentationSeconds, clock.Playing, document?.City, consists);
            UpdateSelectedRoute(state);
        }

        static void UpdateSelectedRoute(State state) {
            if (state.RouteLine != null) state.RouteLine.enabled = false;
            if (StationViewFeature.Active?.Commands?.FollowPassenger == true ||
                StationEditSession.SelectionKind != "staff" ||
                string.IsNullOrEmpty(StationEditSession.SelectionKey) ||
                state.View == null) {
                return;
            }
            if (!state.View.TryInspectRoute(StationEditSession.SelectionKey, state.RoutePoints, out var role, out bool moving)) {
                StationEditSession.ClearSelection();
                return;
            }
            StationEditSession.UpdateStaffSelectionMetadata(StaffRoleNames.Key(role), moving);
            if (state.RoutePoints.Count < 2) return;

            if (!state.RouteLine) {
                var shader = Shader.Find("Metro/Station Highlight") ?? Shader.Find("Universal Render Pipeline/Unlit");
                if (!shader) return;
                var go = new GameObject("Selected staff route");
                go.transform.SetParent(state.World.Root, false);
                state.RouteLine = go.AddComponent<LineRenderer>();
                state.RouteMaterial = new Material(shader) { color = new Color32(44, 206, 255, 255) };
                state.RouteLine.sharedMaterial = state.RouteMaterial;
                state.RouteLine.widthMultiplier = 0.09f;
                state.RouteLine.numCornerVertices = 3;
                state.RouteLine.shadowCastingMode = ShadowCastingMode.Off;
                state.RouteLine.receiveShadows = false;
            }
            var route = state.RouteLine;
            route.positionCount = state.RoutePoints.Count;
            var visibility = state.World?.Visibility;
            if (visibility != null && state.RouteMaterial.HasProperty("_SectionPlane")) {
                var normal = StationCoordinates.Direction(visibility.Section.Normal);
                var point = StationCoordinates.Point(visibility.Section.Point);
                state.RouteMaterial.SetVector("_SectionPlane",
                    new Vector4(normal.x, normal.y, normal.z, -Vector3.Dot(normal, point)));
                state.RouteMaterial.SetFloat("_SectionClip", visibility.SectionClipping ? 1f : 0f);
            }
            for (int i = 0; i < state.RoutePoints.Count; i++) {
                var (x, y, z) = state.RoutePoints[i];
                route.SetPosition(i, StationCoordinates.Point(new Vector3((float)x, (float)y, (float)z + 0.05f)));
            }
            route.enabled = true;
        }

        public void Release() {
            var dead = new List<StationWorldView>();
            foreach (var pair in states) {
                if (pair.Key == null || pair.Key.IsDisposed) {
                    pair.Value?.View?.Release();
                    if (pair.Value.RouteMaterial) {
                        if (Application.isPlaying) UnityEngine.Object.Destroy(pair.Value.RouteMaterial);
                        else UnityEngine.Object.DestroyImmediate(pair.Value.RouteMaterial);
                    }
                    dead.Add(pair.Key);
                }
            }
            for (int i = 0; i < dead.Count; i++) states.Remove(dead[i]);
            State next = null;
            foreach (var s in states.Values) if (next == null || s.Serial > next.Serial) next = s;
            newest = next;
            if (newest == null) Current = null;
        }
    }

    sealed class StationStaffFrameSink : IStationFrameSink {
        public void Tick(StationDocument document, StationIndex index, StationFrameClock clock) =>
            StationStaffRenderer.Current?.Tick(document, index, clock);
    }

    public static class StationStaffFeature {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() {
            StationRenderers.Add(new StationStaffRenderer());
            StationFrameSinks.Add(new StationStaffFrameSink());
        }
    }
}
