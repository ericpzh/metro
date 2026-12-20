using System;
using Metro.Build;
using Metro.View;
using UnityEditor;
using UnityEngine;

namespace Metro.Editor {
    /// <summary>
    /// Interactive Editor studio (<c>Metro → Passengers → Anime people generator</c>) for
    /// inspecting the universal <see cref="AnimePeopleGenerator"/> across Passengers (40/40/10/10
    /// body mix, independent outfit &amp; hair, 5% Woman / 1% Man dyed hair palette) and Staff
    /// (60/40 Man/Woman, 100% black hair, city style × occupation).
    /// </summary>
    public sealed class AnimePeopleGeneratorWindow : EditorWindow {
        [SerializeField] AnimePersonType personType = AnimePersonType.Passenger;
        [SerializeField] int seed = 1;
        [SerializeField] int cityIndex;
        [SerializeField] StaffRole staffRole = StaffRole.Security;
        [SerializeField] bool overrideHairColor;
        [SerializeField] AnimeHairColor manualHairColor = AnimeHairColor.Chestnut;
        [SerializeField] float yaw = 18f;
        [SerializeField] bool portrait;

        PreviewRenderUtility preview;
        GameObject actorRoot;
        Mesh posedMesh;
        Material bodyMat, outlineMat, shadowMat, backdropMat;
        Texture2D atlas;
        AnimePersonSpec currentSpec;
        bool hasBuilt;

        static readonly string[] Cities = StationCityStyles.CityIds;

        [MenuItem("Metro/Passengers/Anime people generator")]
        static void Open() {
            var win = GetWindow<AnimePeopleGeneratorWindow>("Anime people generator");
            win.minSize = new Vector2(420, 540);
            win.Repaint();
        }

        void OnDisable() {
            DisposePreview();
        }

        void DisposePreview() {
            if (preview != null) {
                preview.Cleanup();
                preview = null;
            }
            if (posedMesh) DestroyImmediate(posedMesh);
            if (bodyMat) DestroyImmediate(bodyMat);
            if (outlineMat) DestroyImmediate(outlineMat);
            if (shadowMat) DestroyImmediate(shadowMat);
            if (backdropMat) DestroyImmediate(backdropMat);
            if (atlas) DestroyImmediate(atlas);
            posedMesh = null;
            bodyMat = outlineMat = shadowMat = backdropMat = null;
            atlas = null;
            actorRoot = null;
            hasBuilt = false;
        }

        AnimePersonSpec ResolveSpec() => personType == AnimePersonType.Staff
            ? AnimePeopleGenerator.GenerateStaff(Cities[Mathf.Clamp(cityIndex, 0, Cities.Length - 1)], staffRole, seed)
            : AnimePeopleGenerator.GeneratePassenger(seed);

        AnimeHairColor EffectiveHairColor(in AnimePersonSpec spec) =>
            spec.IsPassenger && overrideHairColor ? manualHairColor : spec.HairColor;

        void EnsurePreview(in AnimePersonSpec spec) {
            if (hasBuilt && preview != null && currentSpec.RecipeKey == spec.RecipeKey) {
                ApplyHairColor(EffectiveHairColor(spec));
                return;
            }
            DisposePreview();
            currentSpec = spec;
            preview = new PreviewRenderUtility();
            preview.camera.clearFlags = CameraClearFlags.SolidColor;
            preview.camera.backgroundColor = new Color(.86f, .90f, .935f);
            preview.camera.orthographic = true;
            preview.camera.nearClipPlane = .1f;
            preview.camera.farClipPlane = 20f;

            var shader = Shader.Find("Hidden/Metro/AnimePassenger");
            bodyMat = new Material(shader) { hideFlags = HideFlags.HideAndDontSave };
            outlineMat = new Material(shader) { hideFlags = HideFlags.HideAndDontSave };
            outlineMat.SetFloat("_Outline", 1f);
            outlineMat.SetInt("_Cull", 1);
            shadowMat = new Material(shader) { hideFlags = HideFlags.HideAndDontSave, renderQueue = 3000 };
            shadowMat.SetFloat("_Outline", 2f);
            backdropMat = new Material(shader) { hideFlags = HideFlags.HideAndDontSave, renderQueue = 1000 };
            backdropMat.SetFloat("_Outline", 3f);

            var backdrop = GameObject.CreatePrimitive(PrimitiveType.Quad);
            preview.AddSingleGO(backdrop);
            backdrop.transform.localScale = Vector3.one * 5f;
            backdrop.GetComponent<Renderer>().sharedMaterial = backdropMat;

            actorRoot = new GameObject("GeneratedPerson");
            preview.AddSingleGO(actorRoot);
            var skin = actorRoot.AddComponent<SkinnedMeshRenderer>();
            posedMesh = new Mesh { name = spec.RecipeKey, hideFlags = HideFlags.HideAndDontSave };
            var design = TurnaroundPassenger.CreateForStudy(actorRoot.transform, in spec);
            atlas = design.Build(skin, posedMesh);
            atlas.hideFlags = HideFlags.HideAndDontSave;
            foreach (var mat in new[] { bodyMat, outlineMat }) {
                mat.SetTexture("_Atlas", atlas);
                mat.SetFloat("_Painted", 1f);
            }

            var display = new GameObject("Display");
            display.transform.SetParent(actorRoot.transform, false);
            display.AddComponent<MeshFilter>().sharedMesh = posedMesh;
            display.AddComponent<MeshRenderer>().sharedMaterials = new[] { bodyMat, outlineMat };

            var ground = GameObject.CreatePrimitive(PrimitiveType.Quad);
            preview.AddSingleGO(ground);
            ground.transform.SetParent(actorRoot.transform, false);
            ground.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            ground.transform.localScale = new Vector3(1.2f, 1.48f, 1f);
            ground.GetComponent<Renderer>().sharedMaterial = shadowMat;

            ApplyHairColor(EffectiveHairColor(spec));
            hasBuilt = true;
        }

        void ApplyHairColor(AnimeHairColor hairColor) {
            if (!actorRoot) return;
            var mr = actorRoot.transform.Find("Display")?.GetComponent<MeshRenderer>();
            if (!mr) return;
            var block = new MaterialPropertyBlock();
            AnimeHairPalette.ApplyToPropertyBlock(block, hairColor);
            mr.SetPropertyBlock(block);
        }

        /// <summary>Capture a clean portrait or full-body PNG of any generated <see cref="AnimePersonSpec"/>.</summary>
        public Texture2D CapturePerson(in AnimePersonSpec spec, AnimeHairColor? hairOverride, float angle, bool close, int width, int height) {
            personType = spec.Type;
            seed = spec.Seed;
            if (spec.IsStaff) {
                cityIndex = Math.Max(0, Array.IndexOf(Cities, spec.City));
                staffRole = spec.Role;
            }
            overrideHairColor = hairOverride.HasValue;
            if (hairOverride.HasValue) manualHairColor = hairOverride.Value;
            yaw = angle;
            portrait = close;
            EnsurePreview(in spec);
            var rect = new Rect(0, 0, width, height);
            preview.BeginStaticPreview(rect);
            RenderPreview(rect);
            return preview.EndStaticPreview();
        }

        void RenderPreview(Rect rect) {
            if (preview == null || !actorRoot) return;
            actorRoot.transform.SetPositionAndRotation(Vector3.zero, Quaternion.Euler(0f, yaw, 0f));
            var cam = preview.camera;
            float height = posedMesh ? posedMesh.bounds.max.y : 1.7f;
            float y = portrait ? height - 0.16f : height * 0.50f;
            float radius = portrait ? 0.24f : 0.60f;
            cam.orthographicSize = Mathf.Max(portrait ? 0.30f : height * 0.561f, radius * rect.height / Mathf.Max(1f, rect.width));
            var rot = Quaternion.Euler(portrait ? 0f : 3.4f, 180f, 0f);
            cam.transform.SetPositionAndRotation(Vector3.up * y - rot * Vector3.forward * 5f, rot);
            preview.Render(true);
        }

        void OnGUI() {
            using (new EditorGUILayout.HorizontalScope()) {
                personType = (AnimePersonType)EditorGUILayout.EnumPopup(personType, GUILayout.Width(100));
                GUILayout.Label("Seed", GUILayout.Width(36));
                seed = EditorGUILayout.DelayedIntField(seed, GUILayout.Width(68));
                if (GUILayout.Button("Next", GUILayout.Width(52))) seed++;
                if (GUILayout.Button("Random", GUILayout.Width(64))) seed = UnityEngine.Random.Range(1, 100000);
                portrait = GUILayout.Toggle(portrait, "Portrait", "Button", GUILayout.Width(68));
            }
            if (personType == AnimePersonType.Staff) {
                using (new EditorGUILayout.HorizontalScope()) {
                    cityIndex = EditorGUILayout.Popup("City", cityIndex, Cities);
                    staffRole = (StaffRole)EditorGUILayout.EnumPopup(staffRole, GUILayout.Width(110));
                }
            } else {
                using (new EditorGUILayout.HorizontalScope()) {
                    overrideHairColor = GUILayout.Toggle(overrideHairColor, "Preview Hair Dye", "Button", GUILayout.Width(124));
                    using (new EditorGUI.DisabledScope(!overrideHairColor)) {
                        manualHairColor = (AnimeHairColor)EditorGUILayout.EnumPopup(manualHairColor);
                    }
                    if (GUILayout.Button("Find Dyed", GUILayout.Width(76))) {
                        for (int k = 1; k <= 5000; k++) {
                            var cand = AnimePeopleGenerator.GeneratePassenger(seed + k);
                            if (cand.IsDyedHair) { seed += k; overrideHairColor = false; break; }
                        }
                    }
                }
            }

            var spec = ResolveSpec();
            EnsurePreview(in spec);
            var shownHair = EffectiveHairColor(spec);
            string summary = spec.IsStaff
                ? $"{spec.BodyName} ({spec.Body}) · {spec.City} {spec.Role} · {spec.HairLabel} · Black"
                : $"{spec.BodyName} ({spec.Body}) · {spec.Outfit?.Label} ({spec.BagId}) · {spec.HairLabel} · {AnimeHairPalette.Get(shownHair).Label}";
            EditorGUILayout.HelpBox(summary + "\n" + spec.RecipeKey, MessageType.None);
            yaw = EditorGUILayout.Slider("Turn", yaw, -180f, 180f);

            var rect = GUILayoutUtility.GetRect(1, 1, GUILayout.ExpandHeight(true), GUILayout.ExpandWidth(true));
            if (Event.current.type != EventType.Repaint || rect.width < 2 || rect.height < 2) return;
            preview.BeginPreview(rect, GUIStyle.none);
            RenderPreview(rect);
            preview.EndAndDrawPreview(rect);
        }
    }
}
