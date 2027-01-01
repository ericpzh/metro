using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;
using UnityEngine.Rendering;

namespace Metro.App {
    /// <summary>
    /// Upgrades dead matte-painted pilot bulbs and signal lenses on promoted equipment prefabs
    /// into crisp self-illuminated materials without mutating source prefab assets or adding
    /// cloudy halos. Works identically for GPU-instanced batches and individual prefab instances.
    /// </summary>
    public static class StationBulbMaterials {
        const string SectionUnlitShaderName = "Metro/Station Section Unlit";
        const string SectionUnlitResource = "StationSectionUnlit";
        static readonly int BaseColorId = Shader.PropertyToID("_BaseColor");
        static readonly int BaseMapId = Shader.PropertyToID("_BaseMap");
        static readonly int MetallicId = Shader.PropertyToID("_Metallic");
        static readonly int SmoothnessId = Shader.PropertyToID("_Smoothness");
        static readonly int VertexColorWeightId = Shader.PropertyToID("_VertexColorWeight");
        static readonly int ShowcaseLightId = Shader.PropertyToID("_ShowcaseLight");
        static readonly int FixtureReflectionId = Shader.PropertyToID("_FixtureReflection");
        static readonly int SurfaceId = Shader.PropertyToID("_Surface");
        static readonly int SrcBlendId = Shader.PropertyToID("_SrcBlend");
        static readonly int DstBlendId = Shader.PropertyToID("_DstBlend");
        static readonly int ZWriteId = Shader.PropertyToID("_ZWrite");
        static readonly int CullId = Shader.PropertyToID("_Cull");

        static Material pilotGreen;
        static Material pilotAmber;
        static Material pilotRed;
        static Material signalRed;
        static Material signalGreen;
        static Material tunnelLamp;
        static Material vendingCaseLight;
        static Material retailColdLight;
        static Material retailWarmLight;
        static Material clockDialFace;
        static Material vendingBacklight;
        static Material vendingShowcaseGlass;
        static readonly Dictionary<Material, Material> vendingStockCache = new Dictionary<Material, Material>();
        static readonly Dictionary<Material, Material> poweredColdStockCache = new Dictionary<Material, Material>();
        static readonly Dictionary<Material, Material> poweredWarmStockCache = new Dictionary<Material, Material>();
        static readonly Dictionary<Material, Material> litDecalCache = new Dictionary<Material, Material>();

        static Shader FindBulbShader() =>
            Resources.Load<Shader>(SectionUnlitResource)
            ?? Shader.Find(SectionUnlitShaderName)
            ?? Shader.Find("Universal Render Pipeline/Unlit")
            ?? Shader.Find("Unlit/Color");

        static Material EnsureBulb(ref Material slot, string name, Color color) {
            if (slot != null) return slot;
            var shader = FindBulbShader();
            if (shader == null) return null;
            slot = new Material(shader) {
                name = name,
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            slot.SetColor(BaseColorId, color);
            return slot;
        }

        public static Material PilotGreen => EnsureBulb(ref pilotGreen, "bulb-pilot-green", new Color(0.24f, 1.0f, 0.50f, 1f));
        public static Material PilotAmber => EnsureBulb(ref pilotAmber, "bulb-pilot-amber", new Color(1.0f, 0.78f, 0.16f, 1f));
        public static Material PilotRed => EnsureBulb(ref pilotRed, "bulb-pilot-red", new Color(1.0f, 0.24f, 0.16f, 1f));
        public static Material SignalRed => EnsureBulb(ref signalRed, "bulb-signal-red", new Color(1.0f, 0.15f, 0.08f, 1f));
        public static Material SignalGreen => EnsureBulb(ref signalGreen, "bulb-signal-green", new Color(0.18f, 0.98f, 0.50f, 1f));
        public static Material TunnelLamp => EnsureBulb(ref tunnelLamp, "tunnel light", new Color(1f, .96f, .86f));
        public static Material VendingCaseLight => EnsureBulb(ref vendingCaseLight, "vending-case-light", new Color(0.94f, 0.98f, 1.0f, 1f));
        public static Material RetailColdLight => EnsureBulb(ref retailColdLight, "retail-cold-light", new Color(0.92f, 0.97f, 1.0f, 1f));
        public static Material RetailWarmLight => EnsureBulb(ref retailWarmLight, "retail-warm-light", new Color(1.0f, 0.90f, 0.72f, 1f));

        public static Material ClockDialFace {
            get {
                if (clockDialFace != null) return clockDialFace;
                var shader = StationFinishLibrary.FindShader();
                if (shader == null) return null;
                clockDialFace = new Material(shader) {
                    name = "clock-dial-face",
                    hideFlags = HideFlags.HideAndDontSave,
                    enableInstancing = true,
                };
                clockDialFace.SetColor(BaseColorId, new Color(0.96f, 0.96f, 0.94f, 1f));
                if (clockDialFace.HasProperty(MetallicId)) clockDialFace.SetFloat(MetallicId, 0f);
                if (clockDialFace.HasProperty(SmoothnessId)) clockDialFace.SetFloat(SmoothnessId, 0.25f);
                if (clockDialFace.HasProperty(VertexColorWeightId)) clockDialFace.SetFloat(VertexColorWeightId, 0f);
                if (clockDialFace.HasProperty(FixtureReflectionId)) clockDialFace.SetVector(FixtureReflectionId, Vector4.zero);
                if (clockDialFace.HasProperty(ShowcaseLightId))
                    clockDialFace.SetVector(ShowcaseLightId, new Vector4(0.72f, 0.72f, 0.68f, 1.0f));
                clockDialFace.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
                return clockDialFace;
            }
        }

        public static Material VendingBacklight {
            get {
                if (vendingBacklight != null) return vendingBacklight;
                var shader = StationFinishLibrary.FindShader();
                if (shader == null) return null;
                vendingBacklight = new Material(shader) {
                    name = "vending-showcase-backlight",
                    hideFlags = HideFlags.HideAndDontSave,
                    enableInstancing = true,
                };
                vendingBacklight.SetColor(BaseColorId, new Color(0.76f, 0.83f, 0.88f, 1f));
                if (vendingBacklight.HasProperty(MetallicId)) vendingBacklight.SetFloat(MetallicId, 0.04f);
                if (vendingBacklight.HasProperty(SmoothnessId)) vendingBacklight.SetFloat(SmoothnessId, 0.28f);
                if (vendingBacklight.HasProperty(VertexColorWeightId)) vendingBacklight.SetFloat(VertexColorWeightId, 0f);
                if (vendingBacklight.HasProperty(FixtureReflectionId)) vendingBacklight.SetVector(FixtureReflectionId, Vector4.zero);
                if (vendingBacklight.HasProperty(ShowcaseLightId))
                    vendingBacklight.SetVector(ShowcaseLightId, new Vector4(0.36f, 0.42f, 0.47f, 0.25f));
                vendingBacklight.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
                return vendingBacklight;
            }
        }

        public static Material VendingShowcaseGlass {
            get {
                if (vendingShowcaseGlass != null) return vendingShowcaseGlass;
                var fallback = Shader.Find("Universal Render Pipeline/Lit");
                var glass = StationGlazing.ShowcasePane(fallback, "vending-showcase-glass");
                if (glass != null) {
                    glass.hideFlags = HideFlags.HideAndDontSave;
                    vendingShowcaseGlass = glass;
                }
                return vendingShowcaseGlass;
            }
        }

        static Material ResolveShowcaseMaterial(
            Material source,
            Dictionary<Material, Material> cache,
            string suffix,
            Vector4 showcaseLight) {
            if (source == null) return null;
            if (cache.TryGetValue(source, out var cached) && cached != null) return cached;
            var shader = StationFinishLibrary.FindShader();
            if (shader == null) return source;

            var mat = new Material(shader) {
                name = CleanName(source) + suffix,
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
            };
            if (source.HasProperty("baseColorFactor")) mat.SetColor(BaseColorId, source.GetColor("baseColorFactor"));
            else if (source.HasProperty(BaseColorId)) mat.SetColor(BaseColorId, source.GetColor(BaseColorId));
            else mat.SetColor(BaseColorId, Color.white);

            if (source.HasProperty("baseColorTexture")) {
                var tex = source.GetTexture("baseColorTexture");
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            } else if (source.HasProperty(BaseMapId)) {
                var tex = source.GetTexture(BaseMapId);
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            }

            if (mat.HasProperty(MetallicId))
                mat.SetFloat(MetallicId, source.HasProperty("metallicFactor") ? source.GetFloat("metallicFactor") : 0.05f);
            if (mat.HasProperty(SmoothnessId)) {
                float rough = source.HasProperty("roughnessFactor") ? source.GetFloat("roughnessFactor") : 0.65f;
                mat.SetFloat(SmoothnessId, Mathf.Clamp01(1f - rough));
            }
            if (mat.HasProperty(VertexColorWeightId)) mat.SetFloat(VertexColorWeightId, 0f);
            if (mat.HasProperty(FixtureReflectionId)) mat.SetVector(FixtureReflectionId, Vector4.zero);
            if (mat.HasProperty(ShowcaseLightId)) mat.SetVector(ShowcaseLightId, showcaseLight);
            if (StationCommonMaterials.IsDoubleSidedSource(source)) {
                if (mat.HasProperty(CullId)) mat.SetFloat(CullId, 0f);
                mat.doubleSidedGI = true;
            }
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            cache[source] = mat;
            return mat;
        }

        static Material ResolveVendingStockMaterial(Material source) =>
            ResolveShowcaseMaterial(source, vendingStockCache, " (vending-lit)", new Vector4(0.36f, 0.40f, 0.44f, 1.0f));

        static Material ResolvePoweredColdStockMaterial(Material source) =>
            ResolveShowcaseMaterial(source, poweredColdStockCache, " (cooler-lit)", new Vector4(0.46f, 0.54f, 0.60f, 1.0f));

        static Material ResolvePoweredWarmStockMaterial(Material source) =>
            ResolveShowcaseMaterial(source, poweredWarmStockCache, " (warm-shelf-lit)", new Vector4(0.46f, 0.39f, 0.28f, 1.0f));

        /// <summary>
        /// Convert non-illuminated printed vinyl/stencil decals (trash-bin sorting stickers,
        /// fire-extinguisher cabinet lettering) exported as glTF unlit into lit transparent
        /// <c>Metro/Station Finish</c> materials so they never emit light in the dark.
        /// </summary>
        static Material ResolveLitDecalMaterial(Material source) {
            if (source == null) return null;
            if (litDecalCache.TryGetValue(source, out var cached) && cached != null) return cached;
            var shader = StationFinishLibrary.FindShader();
            if (shader == null) return source;

            var mat = new Material(shader) {
                name = CleanName(source) + " (lit-decal)",
                hideFlags = HideFlags.HideAndDontSave,
                enableInstancing = true,
                renderQueue = (int)RenderQueue.Transparent,
            };
            if (source.HasProperty("baseColorFactor")) mat.SetColor(BaseColorId, source.GetColor("baseColorFactor"));
            else if (source.HasProperty(BaseColorId)) mat.SetColor(BaseColorId, source.GetColor(BaseColorId));
            else mat.SetColor(BaseColorId, Color.white);

            if (source.HasProperty("baseColorTexture")) {
                var tex = source.GetTexture("baseColorTexture");
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            } else if (source.HasProperty(BaseMapId)) {
                var tex = source.GetTexture(BaseMapId);
                if (tex != null) mat.SetTexture(BaseMapId, tex);
            }

            if (mat.HasProperty(MetallicId)) mat.SetFloat(MetallicId, 0f);
            if (mat.HasProperty(SmoothnessId)) mat.SetFloat(SmoothnessId, 0.25f);
            if (mat.HasProperty(VertexColorWeightId)) mat.SetFloat(VertexColorWeightId, 0f);
            if (mat.HasProperty(FixtureReflectionId)) mat.SetVector(FixtureReflectionId, Vector4.zero);
            if (mat.HasProperty(ShowcaseLightId)) mat.SetVector(ShowcaseLightId, Vector4.zero);
            if (mat.HasProperty(SurfaceId)) mat.SetFloat(SurfaceId, 1f);
            if (mat.HasProperty(SrcBlendId)) mat.SetFloat(SrcBlendId, (float)BlendMode.SrcAlpha);
            if (mat.HasProperty(DstBlendId)) mat.SetFloat(DstBlendId, (float)BlendMode.OneMinusSrcAlpha);
            if (mat.HasProperty(ZWriteId)) mat.SetFloat(ZWriteId, 0f);
            if (mat.HasProperty(CullId)) mat.SetFloat(CullId, (float)CullMode.Off);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            litDecalCache[source] = mat;
            return mat;
        }

        static bool IsVendingShowcasePrefab(string prefabName) =>
            IsPrefab(prefabName, "Vending") || IsPrefab(prefabName, "VendingWide");

        static bool IsColdPoweredShelfPrefab(string prefabName) =>
            IsPrefab(prefabName, "ShelfCooler") ||
            IsPrefab(prefabName, "ShelfCoolerDark") ||
            IsPrefab(prefabName, "ShelfCoolerOpen") ||
            IsPrefab(prefabName, "ShelfIceCream");

        static bool IsWarmPoweredShelfPrefab(string prefabName) =>
            IsPrefab(prefabName, "ShelfOvenCounter") ||
            IsPrefab(prefabName, "ShelfOdenCounter") ||
            IsPrefab(prefabName, "ShelfCafeBackbar") ||
            IsPrefab(prefabName, "ShelfCafeBackbar2") ||
            IsPrefab(prefabName, "ShelfCafeBackbar4") ||
            IsPrefab(prefabName, "ShelfBooks") ||
            IsPrefab(prefabName, "ShelfBags") ||
            IsPrefab(prefabName, "ShelfClothingWall") ||
            IsPrefab(prefabName, "ShelfClothingShoes") ||
            IsPrefab(prefabName, "ShelfFruitTiered");

        static bool IsExtinguisherPrefab(string prefabName) =>
            IsPrefab(prefabName, "Extinguisher") ||
            IsPrefab(prefabName, "ExtinguisherCompact") ||
            IsPrefab(prefabName, "ExtinguisherGlass");

        static bool IsColdShelfInteriorNode(string nodeName) {
            if (string.IsNullOrEmpty(nodeName)) return false;
            return string.Equals(nodeName, "shelf-back", StringComparison.OrdinalIgnoreCase) ||
                nodeName.StartsWith("shelf-deck-", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "freezer-well", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "freezer-wall", StringComparison.OrdinalIgnoreCase);
        }

        static bool IsWarmShelfInteriorNode(string nodeName) {
            if (string.IsNullOrEmpty(nodeName)) return false;
            return string.Equals(nodeName, "display-back", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "display-deck", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "display-divider", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "backbar-back", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "backbar-worktop", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "backbar-stock-deck", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "hot-counter-worktop", StringComparison.OrdinalIgnoreCase) ||
                nodeName.StartsWith("oven-", StringComparison.OrdinalIgnoreCase);
        }

        static bool IsPoweredShelfGlassNode(string nodeName) {
            if (string.IsNullOrEmpty(nodeName)) return false;
            return string.Equals(nodeName, "cooler-door-glass", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "cooler-end-glass", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "freezer-sliding-glass", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "oven-front-glass", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "oven-side-glass", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(nodeName, "oven-service-door", StringComparison.OrdinalIgnoreCase);
        }

        static string CleanName(Material mat) {
            if (mat == null || string.IsNullOrEmpty(mat.name)) return "";
            string n = mat.name;
            const string inst = " (Instance)";
            if (n.EndsWith(inst, StringComparison.Ordinal)) n = n.Substring(0, n.Length - inst.Length);
            return n.Trim();
        }

        static bool IsPrefab(string prefabName, string expected) =>
            !string.IsNullOrEmpty(prefabName) &&
            (string.Equals(prefabName, expected, StringComparison.OrdinalIgnoreCase) ||
             prefabName.StartsWith(expected + "(", StringComparison.OrdinalIgnoreCase));

        /// <summary>
        /// Return an emissive bulb replacement material for a prefab sub-mesh part, or the
        /// original <paramref name="source"/> material unchanged when it is not an indicator bulb.
        /// </summary>
        public static Material ResolvePartMaterial(string prefabName, string nodeName, Vector3 localBoundsSize, Material source) {
            if (source == null || string.IsNullOrEmpty(prefabName)) return source;
            string matName = CleanName(source);
            float maxAxis = Mathf.Max(localBoundsSize.x, Mathf.Max(localBoundsSize.y, localBoundsSize.z));

            if (IsPrefab(prefabName, "ElectricalCabinet")) {
                if (nodeName != null && nodeName.StartsWith("pilot-lamp", StringComparison.Ordinal)) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                    if (string.Equals(matName, "cabinet-control-red", StringComparison.OrdinalIgnoreCase)) return PilotRed ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "XrayScanner")) {
                bool named = !string.IsNullOrEmpty(nodeName) &&
                    (nodeName.IndexOf("ready-light", StringComparison.OrdinalIgnoreCase) >= 0 ||
                     nodeName.IndexOf("warning-light", StringComparison.OrdinalIgnoreCase) >= 0);
                if (named || maxAxis <= 0.09f) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "MetalDetector")) {
                if (maxAxis <= 0.08f) {
                    if (string.Equals(matName, "green", StringComparison.OrdinalIgnoreCase)) return PilotGreen ?? source;
                    if (string.Equals(matName, "orange", StringComparison.OrdinalIgnoreCase)) return PilotAmber ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "RailSignal") || prefabName.StartsWith("TrafficLight", StringComparison.OrdinalIgnoreCase)) {
                if (string.Equals(matName, "ledRed", StringComparison.OrdinalIgnoreCase)) return SignalRed ?? source;
                if (string.Equals(matName, "ledGreen", StringComparison.OrdinalIgnoreCase)) return SignalGreen ?? source;
                return source;
            }

            if (IsPrefab(prefabName, "Clock")) {
                if (string.Equals(matName, "white", StringComparison.OrdinalIgnoreCase)) {
                    return ClockDialFace ?? source;
                }
                return source;
            }

            if (IsPrefab(prefabName, "Bin")) {
                if (string.Equals(matName, "binLabels", StringComparison.OrdinalIgnoreCase)) {
                    return ResolveLitDecalMaterial(source);
                }
                return source;
            }

            if (IsExtinguisherPrefab(prefabName)) {
                if (string.Equals(matName, "fireLabels", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "fireCompactLabels", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "fireStationLabels", StringComparison.OrdinalIgnoreCase)) {
                    return ResolveLitDecalMaterial(source);
                }
                return source;
            }

            if (IsColdPoweredShelfPrefab(prefabName)) {
                if (string.Equals(matName, "retailColdLight", StringComparison.OrdinalIgnoreCase)) {
                    return RetailColdLight ?? source;
                }
                if (IsPoweredShelfGlassNode(nodeName) && string.Equals(matName, "glass", StringComparison.OrdinalIgnoreCase)) {
                    return VendingShowcaseGlass ?? source;
                }
                if (matName.StartsWith("shelfGoods_", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "retailPrint", StringComparison.OrdinalIgnoreCase) ||
                    (IsColdShelfInteriorNode(nodeName) && string.Equals(matName, "white", StringComparison.OrdinalIgnoreCase))) {
                    return ResolvePoweredColdStockMaterial(source);
                }
                return source;
            }

            if (IsWarmPoweredShelfPrefab(prefabName)) {
                if (string.Equals(matName, "retailWarmLight", StringComparison.OrdinalIgnoreCase)) {
                    return RetailWarmLight ?? source;
                }
                if (string.Equals(matName, "retailColdLight", StringComparison.OrdinalIgnoreCase)) {
                    return RetailColdLight ?? source;
                }
                if (IsPoweredShelfGlassNode(nodeName) && string.Equals(matName, "glass", StringComparison.OrdinalIgnoreCase)) {
                    return VendingShowcaseGlass ?? source;
                }
                if (matName.StartsWith("shelfGoods_", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "retailPrint", StringComparison.OrdinalIgnoreCase) ||
                    IsWarmShelfInteriorNode(nodeName)) {
                    return ResolvePoweredWarmStockMaterial(source);
                }
                return source;
            }

            if (IsVendingShowcasePrefab(prefabName)) {
                if (string.Equals(nodeName, "showcase-glass", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(matName, "glass", StringComparison.OrdinalIgnoreCase)) {
                    return VendingShowcaseGlass ?? source;
                }
                if (string.Equals(nodeName, "stock-bay-back", StringComparison.OrdinalIgnoreCase)) {
                    return VendingBacklight ?? source;
                }
                if ((nodeName != null && nodeName.StartsWith("case-light", StringComparison.OrdinalIgnoreCase)) ||
                    string.Equals(matName, "cabinetLight", StringComparison.OrdinalIgnoreCase)) {
                    return VendingCaseLight ?? source;
                }
                if (matName.StartsWith("shelfGoods_", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(matName, "retailPrint", StringComparison.OrdinalIgnoreCase)) {
                    return ResolveVendingStockMaterial(source);
                }
                return source;
            }

            return source;
        }

        /// <summary>Upgrade indicator bulbs in an instantiated prefab hierarchy without mutating shared prefab assets.</summary>
        public static void UpgradeHierarchy(string prefabName, GameObject instance) {
            if (instance == null || string.IsNullOrEmpty(prefabName)) return;
            if (!IsPrefab(prefabName, "ElectricalCabinet") &&
                !IsPrefab(prefabName, "XrayScanner") &&
                !IsPrefab(prefabName, "MetalDetector") &&
                !IsPrefab(prefabName, "RailSignal") &&
                !IsPrefab(prefabName, "Clock") &&
                !IsPrefab(prefabName, "Bin") &&
                !IsExtinguisherPrefab(prefabName) &&
                !IsColdPoweredShelfPrefab(prefabName) &&
                !IsWarmPoweredShelfPrefab(prefabName) &&
                !IsVendingShowcasePrefab(prefabName) &&
                !prefabName.StartsWith("TrafficLight", StringComparison.OrdinalIgnoreCase)) {
                return;
            }

            var rootInv = instance.transform.worldToLocalMatrix;
            var filters = instance.GetComponentsInChildren<MeshFilter>(includeInactive: true);
            for (int i = 0; i < filters.Length; i++) {
                var mf = filters[i];
                if (mf == null || mf.sharedMesh == null) continue;
                var mr = mf.GetComponent<MeshRenderer>();
                if (mr == null) continue;
                var mats = mr.sharedMaterials;
                if (mats == null || mats.Length == 0) continue;

                var localBounds = StationPrefabMeshTemplate.TransformBounds(mf.sharedMesh.bounds, rootInv * mf.transform.localToWorldMatrix);
                bool changed = false;
                for (int s = 0; s < mats.Length; s++) {
                    var replaced = ResolvePartMaterial(prefabName, mf.gameObject.name, localBounds.size, mats[s]);
                    if (!ReferenceEquals(replaced, mats[s])) {
                        mats[s] = replaced;
                        changed = true;
                    }
                }
                if (changed) mr.sharedMaterials = mats;
            }
        }
    }

    /// <summary>
    /// Camera-prioritized pool of real URP local <see cref="LightType.Point"/> and
    /// <see cref="LightType.Spot"/> sources driven by active-storey station equipment bearing
    /// light bulbs, signal lenses, or pilot LEDs (rail signals, electrical cabinets, traffic
    /// lights, security scanners, escalator/lift/gate indicators, ticket booths, tunnel wall
    /// lights). Screen-based and backlit showcase equipment (vending/ATM, TVM/recharge, wall &amp;
    /// ceiling monitors, hanging PIDS TVs, digital/countdown clocks) uses analytical flat-plane
    /// rectangular lights in <see cref="StationSurfaceLights"/> instead.
    /// </summary>
    public sealed class StationBulbLights : IDisposable {
        const float RailSignalScale = 1f / 2.59f;
        const float FadeStartDistance = 50f;
        const float FadeEndDistance = 85f;

        internal readonly struct Emitter {
            public readonly string ModuleId;
            public readonly Vector3 Position;
            public readonly Vector3 AltPosition;
            public readonly Color Color;
            public readonly Color AltColor;
            public readonly float Range;
            public readonly float Intensity;
            public readonly float PriorityBias;
            public readonly bool DaylightScaled;
            public readonly bool IsRailSignal;
            public readonly Vector3 Forward;
            public readonly float SpotAngle;
            public readonly bool StreetLamp;
            public readonly bool TrafficLight;
            public readonly bool RoomLight;
            public readonly bool WallLight;
            public readonly bool AtGrade;
            public readonly float WorldZ;
            public readonly StationTrafficLightArtwork.SignalBinding TrafficBinding;

            public Emitter(Vector3 position, Color color, float range, float intensity,
                float priorityBias = 1f, bool daylightScaled = false,
                string moduleId = null, bool isRailSignal = false,
                Vector3 altPosition = default, Color altColor = default,
                Vector3 forward = default, float spotAngle = 0f, bool streetLamp = false,
                bool atGrade = false, bool trafficLight = false,
                StationTrafficLightArtwork.SignalBinding trafficBinding = null,
                float worldZ = 0f, bool roomLight = false, bool wallLight = false) {
                ModuleId = moduleId;
                Position = position;
                AltPosition = altPosition;
                Color = color;
                AltColor = altColor;
                Range = range;
                Intensity = intensity;
                PriorityBias = priorityBias;
                DaylightScaled = daylightScaled;
                IsRailSignal = isRailSignal;
                Forward = forward;
                SpotAngle = spotAngle;
                StreetLamp = streetLamp;
                TrafficLight = trafficLight;
                RoomLight = roomLight;
                WallLight = wallLight;
                AtGrade = atGrade;
                WorldZ = worldZ;
                TrafficBinding = trafficBinding;
            }
        }

        struct RankedEmitter {
            public int Index;
            public float Score;
            public float Distance;
        }

        static readonly int OutdoorLightFieldId = Shader.PropertyToID("_StationOutdoorLightField");
        static readonly int OutdoorLightAreaId = Shader.PropertyToID("_StationOutdoorLightArea");
        static readonly int OutdoorLightParamsId = Shader.PropertyToID("_StationOutdoorLightParams");

        static int PoolCapacity => 128;
        const float StreetLampRealFadeStart = 36f;
        const float StreetLampRealFadeEnd = 64f;
        const int OutdoorFieldMaxEdge = 512;
        const float OutdoorFieldMaxIrradiance = 1.0f;

        readonly List<Emitter> emitters = new List<Emitter>(256);
        readonly List<RankedEmitter> ranked = new List<RankedEmitter>(256);
        readonly List<Light> pool = new List<Light>(128);
        readonly Dictionary<string, bool> signalGreenLookup = new Dictionary<string, bool>(8, StringComparer.Ordinal);
        Texture2D outdoorLightField;
        Vector4 outdoorLightArea;
        float outdoorElevBaseY = 9f;
        bool hasOutdoorGradeLamps;
        bool hasOutdoorElevLamps;
        readonly Dictionary<string, StationTrafficLightArtwork.SignalBinding> trafficBindingLookup =
            new Dictionary<string, StationTrafficLightArtwork.SignalBinding>(16, StringComparer.Ordinal);

        GameObject poolRoot;
        StationIndex source;
        object sourceCells;
        IReadOnlyList<StationModuleRecord> sourceStreetLamps;
        IReadOnlyList<StationModuleRecord> sourceRoadModules;
        IReadOnlyList<StationModuleRecord> sourceTracks;
        IReadOnlyList<StationModuleRecord> sourceTunnelFixtures;
        IReadOnlyList<StationModuleRecord> sourceRailSignals;
        IReadOnlyList<StationModuleRecord> sourceCabinets;
        IReadOnlyList<StationModuleRecord> sourceTrafficLights;
        IReadOnlyList<StationModuleRecord> sourceScanners;
        IReadOnlyList<StationModuleRecord> sourceDetectors;
        IReadOnlyList<StationModuleRecord> sourceEscalators;
        IReadOnlyList<StationModuleRecord> sourceLifts;
        IReadOnlyList<StationModuleRecord> sourceGates;
        IReadOnlyList<StationModuleRecord> sourceBooths;
        IReadOnlyList<StationModuleRecord> sourceLights;
        StationRoadRenderer sourceRoads;
        int sourceRoadEpoch;
        int sourceTrafficBindVersion = -1;
        int sourceBand;
        int sourceUpper;
        bool sourceAllStoreys;
        bool visible;
        bool dirtyPool = true;
        Vector3 lastCamPos = new Vector3(float.PositiveInfinity, float.PositiveInfinity, float.PositiveInfinity);
        Vector3 lastCamFwd = Vector3.forward;
        float lastNightFactor = -1f;
        int lastSignalHash;
        int lastTrafficHash;
        bool lastHideGround;
        bool lastShowGradeStreetLamps;
        bool lastShowElevatedOutdoor;
        StationSectionPlane? lastSection;
        int activeCount;

        public int EmitterCount => emitters.Count;
        public int ActiveLightCount => activeCount;

        internal static Vector3 WallHeadPosition(bool spot) => new Vector3(0, .5f, spot ? -.23f : -.4325f);
        internal static Quaternion WallHeadRotation(bool spot) =>
            Quaternion.Euler((spot ? .88f : .42f) * Mathf.Rad2Deg, 0, 0);

        public void Sync(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts,
            bool isVisible, Camera overrideCamera = null, StationVisibilityRegistry overrideVisibility = null,
            bool allStoreys = false) {
            if (!isVisible || index?.Document == null) {
                Hide();
                return;
            }

            var roads = StationRoadRenderer.Current;
            int roadEpoch = roads != null ? roads.FullBuilds * 100003 + roads.LocalDeltaCommits : 0;
            var streetTrafficScope = StationStreetModuleRenderer.Active?.Current?.TrafficLights;
            int trafficBindVersion = streetTrafficScope != null ? streetTrafficScope.BindVersion : -1;
            var docCells = index.Document.Cells;
            var streetLamps = index.ModulesOfType("street-lamp");
            var roadModules = index.ModulesOfType("road");
            var tracks = index.ModulesOfType("track");
            var tunnelFixtures = index.ModulesOfType("tunnel-fixture");
            var railSignals = index.ModulesOfType("rail-signal");
            var cabinets = index.ModulesOfType("electrical-cabinet");
            var trafficLights = index.ModulesOfType("traffic-light");
            var scanners = index.ModulesOfType("xray-scanner");
            var detectors = index.ModulesOfType("metal-detector");
            var escalators = index.ModulesOfType("escalator");
            var lifts = index.ModulesOfType("lift");
            var gates = index.ModulesOfType("gate");
            var booths = index.ModulesOfType("booth");
            var lights = index.ModulesOfType("light");
            bool outdoorChanged = source == null ||
                !ReferenceEquals(sourceStreetLamps, streetLamps) ||
                !ReferenceEquals(sourceRoadModules, roadModules) ||
                !ReferenceEquals(sourceRoads, roads) ||
                sourceRoadEpoch != roadEpoch;
            bool bandChanged = allStoreys ? !sourceAllStoreys : (sourceAllStoreys || sourceBand != level || sourceUpper != upper);
            bool rebuilt = outdoorChanged || bandChanged ||
                sourceTrafficBindVersion != trafficBindVersion ||
                !ReferenceEquals(sourceCells, docCells) ||
                !ReferenceEquals(sourceTracks, tracks) ||
                !ReferenceEquals(sourceTunnelFixtures, tunnelFixtures) ||
                !ReferenceEquals(sourceRailSignals, railSignals) ||
                !ReferenceEquals(sourceCabinets, cabinets) ||
                !ReferenceEquals(sourceTrafficLights, trafficLights) ||
                !ReferenceEquals(sourceScanners, scanners) ||
                !ReferenceEquals(sourceDetectors, detectors) ||
                !ReferenceEquals(sourceEscalators, escalators) ||
                !ReferenceEquals(sourceLifts, lifts) ||
                !ReferenceEquals(sourceGates, gates) ||
                !ReferenceEquals(sourceBooths, booths) ||
                !ReferenceEquals(sourceLights, lights);
            if (rebuilt) {
                source = index;
                sourceCells = docCells;
                sourceStreetLamps = streetLamps;
                sourceRoadModules = roadModules;
                sourceTracks = tracks;
                sourceTunnelFixtures = tunnelFixtures;
                sourceRailSignals = railSignals;
                sourceCabinets = cabinets;
                sourceTrafficLights = trafficLights;
                sourceScanners = scanners;
                sourceDetectors = detectors;
                sourceEscalators = escalators;
                sourceLifts = lifts;
                sourceGates = gates;
                sourceBooths = booths;
                sourceLights = lights;
                sourceRoads = roads;
                sourceRoadEpoch = roadEpoch;
                sourceTrafficBindVersion = trafficBindVersion;
                sourceBand = level;
                sourceUpper = upper;
                sourceAllStoreys = allStoreys;
                RebuildEmitters(index, level, upper, storeyHeight, mounts, allStoreys);
                if (outdoorChanged) RebuildOutdoorLightField();
                dirtyPool = true;
            } else if (!ReferenceEquals(source, index)) {
                source = index;
            }

            if (!visible) {
                visible = true;
                dirtyPool = true;
            }

            if (emitters.Count == 0) {
                DisablePoolLights();
                return;
            }

            var cam = overrideCamera != null
                ? overrideCamera
                : (StationViewFeature.Active != null && StationViewFeature.Active.viewCamera != null
                    ? StationViewFeature.Active.viewCamera
                    : Camera.main);
            if (cam == null) {
                DisablePoolLights();
                return;
            }

            float sunIntensity = RenderSettings.sun != null ? RenderSettings.sun.intensity : StationRenderRig.KeyIntensity;
            float nightFactor = Mathf.Clamp01(1f - sunIntensity / StationRenderRig.KeyIntensity);
            var visibility = overrideVisibility ?? StationViewFeature.Active?.Visibility;
            bool hideGround = visibility?.State.HideGround == true;
            bool hideAbove = visibility != null && !visibility.State.HideUi && !visibility.State.Cutaway &&
                visibility.State.ShowLevels && level < 0;
            bool showGradeStreetLamps = !hideGround && (level >= 0 || (visibility != null && !hideAbove));
            bool showElevatedOutdoor = visibility != null && (visibility.State.HideUi || visibility.State.Cutaway || !visibility.State.ShowLevels);
            StationSectionPlane? section = visibility?.SectionClipping == true ? visibility.Section : null;
            var camPos = cam.transform.position;
            var camFwd = cam.transform.forward;
            int sigHash = RefreshRailSignalAspects();
            int trafficHash = ComputeTrafficSignalHash();

            if (!dirtyPool &&
                sigHash == lastSignalHash &&
                trafficHash == lastTrafficHash &&
                hideGround == lastHideGround &&
                showGradeStreetLamps == lastShowGradeStreetLamps &&
                showElevatedOutdoor == lastShowElevatedOutdoor &&
                Nullable.Equals(section, lastSection) &&
                (camPos - lastCamPos).sqrMagnitude < 0.0225f &&
                Vector3.Dot(camFwd, lastCamFwd) > 0.996f &&
                Mathf.Abs(nightFactor - lastNightFactor) < 0.02f) {
                return;
            }

            lastCamPos = camPos;
            lastCamFwd = camFwd;
            lastNightFactor = nightFactor;
            lastSignalHash = sigHash;
            lastTrafficHash = trafficHash;
            lastHideGround = hideGround;
            lastShowGradeStreetLamps = showGradeStreetLamps;
            lastShowElevatedOutdoor = showElevatedOutdoor;
            lastSection = section;
            dirtyPool = false;

            UpdatePool(cam, camPos, camFwd, nightFactor, showGradeStreetLamps, showElevatedOutdoor, section);
        }

        int RefreshRailSignalAspects() {
            signalGreenLookup.Clear();
            var scope = StationStreetModuleRenderer.Active?.Current?.RailSignals;
            if (scope == null || scope.Entries == null || scope.Entries.Count == 0) return 0;
            int hash = 17;
            var entries = scope.Entries;
            for (int i = 0; i < entries.Count; i++) {
                var e = entries[i];
                if (e == null || string.IsNullOrEmpty(e.ModuleId)) continue;
                signalGreenLookup[e.ModuleId] = e.IsGreen;
                unchecked { hash = hash * 31 + (e.IsGreen ? 2 : 1); }
            }
            return hash;
        }

        int ComputeTrafficSignalHash() {
            int hash = 23;
            for (int i = 0; i < emitters.Count; i++) {
                var b = emitters[i].TrafficBinding;
                if (b == null) continue;
                unchecked {
                    hash = hash * 31 + ((int)b.AppliedPhase * 2 + (b.AppliedLit ? 1 : 0));
                }
            }
            return hash;
        }

        static Color TrafficPhaseColor(StationTrafficLightArtwork.SignalBinding binding, Color fallback, out float litScale) {
            litScale = 1f;
            if (binding == null || binding.AppliedStateKey == int.MinValue) return fallback;
            if (!binding.AppliedLit) litScale = 0.12f;
            switch (binding.AppliedPhase) {
                case RoadTrafficSignalPhase.Red: return new Color(1.0f, 0.16f, 0.12f);
                case RoadTrafficSignalPhase.Amber: return new Color(1.0f, 0.72f, 0.14f);
                default: return new Color(0.18f, 0.98f, 0.50f);
            }
        }

        public void Hide() {
            visible = false;
            DisablePoolLights();
            Shader.SetGlobalVector(OutdoorLightParamsId, Vector4.zero);
        }

        void DisablePoolLights() {
            activeCount = 0;
            for (int i = 0; i < pool.Count; i++) {
                var light = pool[i];
                if (light != null && light.enabled) light.enabled = false;
            }
        }

        void EnsurePool(int count) {
            if (poolRoot == null) {
                poolRoot = new GameObject("StationBulbLightPool") {
                    hideFlags = HideFlags.HideAndDontSave,
                };
            }
            while (pool.Count < count) {
                var go = new GameObject("BulbLight " + pool.Count) {
                    hideFlags = HideFlags.HideAndDontSave,
                };
                go.transform.SetParent(poolRoot.transform, false);
                var light = go.AddComponent<Light>();
                light.type = LightType.Point;
                light.shadows = LightShadows.None;
                light.renderMode = LightRenderMode.ForcePixel;
                light.enabled = false;
                pool.Add(light);
            }
        }

        void UpdatePool(Camera cam, Vector3 camPos, Vector3 camFwd, float nightFactor, bool showGradeStreetLamps,
            bool showElevatedOutdoor, StationSectionPlane? section) {
            float lampDayScale = nightFactor > 0.35f
                ? Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.35f, 0.80f, nightFactor))
                : 0f;
            float roomLightDayScale = nightFactor > 0.15f
                ? Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.15f, 0.75f, nightFactor))
                : 0f;
            if (outdoorLightField != null && lampDayScale > 0.001f) {
                float gradeScale = hasOutdoorGradeLamps && showGradeStreetLamps ? lampDayScale : 0f;
                float elevScale = hasOutdoorElevLamps && (showElevatedOutdoor || sourceBand > 0) ? lampDayScale : 0f;
                Shader.SetGlobalTexture(OutdoorLightFieldId, outdoorLightField);
                Shader.SetGlobalVector(OutdoorLightAreaId, outdoorLightArea);
                Shader.SetGlobalVector(OutdoorLightParamsId, new Vector4(gradeScale, elevScale, outdoorElevBaseY, 1f));
            } else {
                Shader.SetGlobalVector(OutdoorLightParamsId, Vector4.zero);
            }

            ranked.Clear();
            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                if (e.StreetLamp || e.TrafficLight) {
                    if (e.AtGrade) {
                        if (!showGradeStreetLamps) continue;
                    } else if (!showElevatedOutdoor && (e.WorldZ < sourceBand || e.WorldZ >= sourceUpper)) {
                        continue;
                    }
                    if (section.HasValue && !section.Value.Keeps(new Vector3(e.Position.x, e.Position.z, e.Position.y))) continue;
                }
                if (e.StreetLamp && nightFactor <= 0.35f) continue;
                if (e.RoomLight && roomLightDayScale <= 0.001f) continue;
                var delta = e.Position - camPos;
                float distSq = delta.sqrMagnitude;
                float fadeEnd = e.StreetLamp ? StreetLampRealFadeEnd
                    : e.TrafficLight ? 160f
                    : e.WallLight ? 180f
                    : e.RoomLight ? 110f
                    : FadeEndDistance;
                if (distSq >= fadeEnd * fadeEnd) continue;
                float dist = Mathf.Sqrt(distSq);
                // Rank strictly by distance * priority (no frustum cliff) so rotating the camera
                // in place never swaps or pops lights. All distant street-lamp ground lighting is
                // handled camera-independently by `_StationOutdoorLightField`.
                ranked.Add(new RankedEmitter {
                    Index = i,
                    Score = distSq * e.PriorityBias,
                    Distance = dist,
                });
            }

            if (ranked.Count == 0) {
                DisablePoolLights();
                return;
            }

            int cap = PoolCapacity;
            if (ranked.Count > cap) {
                ranked.Sort((a, b) => a.Score.CompareTo(b.Score));
            }

            int count = Mathf.Min(cap, ranked.Count);
            EnsurePool(count);

            int used = 0;
            for (int i = 0; i < count; i++) {
                var entry = ranked[i];
                var e = emitters[entry.Index];
                float fadeStart = e.StreetLamp ? StreetLampRealFadeStart
                    : e.TrafficLight ? 100f
                    : e.WallLight ? 100f
                    : e.RoomLight ? 65f
                    : FadeStartDistance;
                float fadeEnd = e.StreetLamp ? StreetLampRealFadeEnd
                    : e.TrafficLight ? 160f
                    : e.WallLight ? 180f
                    : e.RoomLight ? 110f
                    : FadeEndDistance;
                float distFade = 1f - Mathf.InverseLerp(fadeStart, fadeEnd, entry.Distance);
                distFade *= distFade;
                float dayScale = e.StreetLamp
                    ? lampDayScale
                    : e.RoomLight
                        ? roomLightDayScale
                        : e.TrafficLight
                            ? Mathf.Lerp(0.12f, 1f, nightFactor)
                            : e.DaylightScaled ? Mathf.Lerp(0.32f, 1f, nightFactor) : 1f;
                float litScale = 1f;
                var lightColor = e.TrafficLight
                    ? TrafficPhaseColor(e.TrafficBinding, e.Color, out litScale)
                    : e.Color;
                float intensity = e.Intensity * distFade * dayScale * litScale;
                if (intensity <= 0.01f) continue;

                var light = pool[used++];
                bool useAlt = e.IsRailSignal && !string.IsNullOrEmpty(e.ModuleId) &&
                    signalGreenLookup.TryGetValue(e.ModuleId, out bool isGreen) && isGreen;
                light.transform.position = useAlt ? e.AltPosition : e.Position;
                if (e.SpotAngle > 0f && e.Forward.sqrMagnitude > 0.001f) {
                    light.type = LightType.Spot;
                    var up = Mathf.Abs(Vector3.Dot(e.Forward.normalized, Vector3.up)) > 0.99f ? Vector3.forward : Vector3.up;
                    light.transform.rotation = Quaternion.LookRotation(e.Forward, up);
                    light.spotAngle = e.SpotAngle;
                    light.innerSpotAngle = e.SpotAngle * (e.RoomLight ? 0.68f : e.StreetLamp || e.TrafficLight ? 0.52f : 0.35f);
                } else {
                    light.type = LightType.Point;
                }
                light.color = useAlt ? e.AltColor : lightColor;
                light.range = e.Range;
                light.intensity = intensity;
                if (!light.enabled) light.enabled = true;
            }

            activeCount = used;
            for (int i = used; i < pool.Count; i++) {
                var light = pool[i];
                if (light != null && light.enabled) light.enabled = false;
            }
        }

        void ReleaseOutdoorLightField() {
            if (outdoorLightField != null) {
                OpeningModuleViews.SafeDestroy(outdoorLightField);
                outdoorLightField = null;
            }
            hasOutdoorGradeLamps = false;
            hasOutdoorElevLamps = false;
            Shader.SetGlobalVector(OutdoorLightParamsId, Vector4.zero);
        }

        /// <summary>
        /// Bake a camera-independent 2D world-space irradiance field covering every outdoor
        /// street lamp in the station (standalone and road-generated) so roads, sidewalks,
        /// lawns, grass, and piers illuminate uniformly to the fog horizon with zero rotation popping.
        /// </summary>
        void RebuildOutdoorLightField() {
            ReleaseOutdoorLightField();

            float minX = float.PositiveInfinity, minZ = float.PositiveInfinity;
            float maxX = float.NegativeInfinity, maxZ = float.NegativeInfinity;
            float elevMinY = float.PositiveInfinity;
            int lampCount = 0;
            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                if (!e.StreetLamp) continue;
                lampCount++;
                if (e.AtGrade) hasOutdoorGradeLamps = true;
                else {
                    hasOutdoorElevLamps = true;
                    float deckY = e.WorldZ + 1f;
                    if (deckY < elevMinY) elevMinY = deckY;
                }
                if (e.Position.x < minX) minX = e.Position.x;
                if (e.Position.x > maxX) maxX = e.Position.x;
                if (e.Position.z < minZ) minZ = e.Position.z;
                if (e.Position.z > maxZ) maxZ = e.Position.z;
            }
            if (lampCount == 0) return;
            outdoorElevBaseY = float.IsFinite(elevMinY) ? elevMinY : 9f;

            const float pad = 22f;
            minX -= pad; minZ -= pad;
            maxX += pad; maxZ += pad;
            float spanX = Mathf.Max(1f, maxX - minX);
            float spanZ = Mathf.Max(1f, maxZ - minZ);
            int maxEdge = Mathf.Max(16, Mathf.Min(OutdoorFieldMaxEdge, SystemInfo.maxTextureSize / 2));
            float density = Mathf.Min(1f, maxEdge / Mathf.Max(spanX, spanZ));
            int width = Mathf.Clamp(Mathf.CeilToInt(spanX * density), 16, maxEdge);
            int height = Mathf.Clamp(Mathf.CeilToInt(spanZ * density), 16, maxEdge);

            var gradeAccum = new float[width * height];
            var elevAccum = hasOutdoorElevLamps ? new float[width * height] : null;
            float cellW = spanX / width;
            float cellH = spanZ / height;
            const float lampHeight = 6.9f;
            const float stampRadius = 18.5f;
            const float invRange4 = 1f / (22f * 22f * 22f * 22f);
            float cosOuter = Mathf.Cos(59f * Mathf.Deg2Rad);
            float cosInner = Mathf.Cos(30f * Mathf.Deg2Rad);
            float invCosSpan = 1f / Mathf.Max(1e-4f, cosInner - cosOuter);

            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                if (!e.StreetLamp) continue;
                var target = e.AtGrade ? gradeAccum : elevAccum;
                if (target == null) continue;

                var fwd = e.Forward.sqrMagnitude > 1e-4f ? e.Forward.normalized : Vector3.down;
                float lx = e.Position.x;
                float lz = e.Position.z;
                int x0 = Mathf.Clamp(Mathf.FloorToInt((lx - stampRadius - minX) / cellW), 0, width - 1);
                int x1 = Mathf.Clamp(Mathf.CeilToInt((lx + stampRadius - minX) / cellW), 0, width - 1);
                int z0 = Mathf.Clamp(Mathf.FloorToInt((lz - stampRadius - minZ) / cellH), 0, height - 1);
                int z1 = Mathf.Clamp(Mathf.CeilToInt((lz + stampRadius - minZ) / cellH), 0, height - 1);

                for (int iz = z0; iz <= z1; iz++) {
                    float wz = minZ + (iz + 0.5f) * cellH;
                    float dz = wz - lz;
                    int row = iz * width;
                    for (int ix = x0; ix <= x1; ix++) {
                        float wx = minX + (ix + 0.5f) * cellW;
                        float dx = wx - lx;
                        float dSq = dx * dx + lampHeight * lampHeight + dz * dz;
                        if (dSq >= 22f * 22f) continue;
                        float d = Mathf.Sqrt(dSq);
                        float cosA = (dx * fwd.x - lampHeight * fwd.y + dz * fwd.z) / d;
                        if (cosA <= cosOuter) continue;
                        float t = Mathf.Clamp01((cosA - cosOuter) * invCosSpan);
                        float angleAtten = t * t * (3f - 2f * t);
                        float smooth = 1f - dSq * dSq * invRange4;
                        float distAtten = (smooth * smooth) / dSq;
                        float ndl = lampHeight / d;
                        float irr = 28f * distAtten * angleAtten * ndl;
                        target[row + ix] += irr;
                    }
                }
            }

            var pixels = new Color32[width * height];
            for (int p = 0; p < pixels.Length; p++) {
                float gradeSoft = gradeAccum[p] / (1f + gradeAccum[p] * 0.55f);
                byte r = (byte)Mathf.Clamp(Mathf.RoundToInt(Mathf.Clamp01(gradeSoft / OutdoorFieldMaxIrradiance) * 255f), 0, 255);
                float elevRaw = elevAccum != null ? elevAccum[p] : 0f;
                float elevSoft = elevRaw / (1f + elevRaw * 0.55f);
                byte g = elevAccum != null
                    ? (byte)Mathf.Clamp(Mathf.RoundToInt(Mathf.Clamp01(elevSoft / OutdoorFieldMaxIrradiance) * 255f), 0, 255)
                    : (byte)0;
                pixels[p] = new Color32(r, g, 0, 255);
            }

            outdoorLightField = new Texture2D(width, height, TextureFormat.RGBA32, mipChain: false, linear: true) {
                name = "StationOutdoorLightField",
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave,
            };
            outdoorLightField.SetPixels32(pixels);
            outdoorLightField.Apply(updateMipmaps: false, makeNoLongerReadable: true);
            outdoorLightArea = new Vector4(minX, minZ, 1f / spanX, 1f / spanZ);
        }

        void RebuildEmitters(StationIndex index, int level, int upper, int storeyHeight, StationCeilingMounts mounts, bool allStoreys) {
            emitters.Clear();
            var doc = index.Document;
            var surfaceLift = StationOutdoorSurfaceLift.ForIndex(index);

            bool InBand(double exactZ) => allStoreys || (exactZ >= level && exactZ < upper);

            Vector3 FloorPivot(StationModuleRecord mod) =>
                new Vector3(mod.X + 0.5f, (float)mod.ExactZ + 1f + surfaceLift.LiftOf(mod), mod.Y + 0.5f) +
                ModulePlacement.AnchorOffset(mod.Facts);

            void AddStreetLamp(Vector3 pivot, Quaternion rotation, bool atGrade, float worldZ) {
                // Optical window on the underside of the single-arm lamp, pitched toward the road.
                // Primary road/sidewalk/lawn illumination comes from the camera-independent
                // `_StationOutdoorLightField`; the local URP spotlight adds subtle 3D fill on
                // nearby glTF trees, poles, and passengers without double-lighting or popping.
                var position = pivot + rotation * new Vector3(0f, 6.90f, -2.10f);
                var forward = rotation * new Vector3(0f, -0.97f, -0.24f);
                emitters.Add(new Emitter(position, new Color(1f, 0.91f, 0.77f),
                    range: 14f, intensity: 8f, priorityBias: 0.45f, forward: forward,
                    spotAngle: 112f, streetLamp: true, atGrade: atGrade, worldZ: worldZ));
            }

            // Collect grade (z == 0) outdoor lamps/signals regardless of active band (covers stations
            // where 1F != 0 such as Tanwei's 1F = 1 m, elevated storeys, and underground HideUi views),
            // plus elevated outdoor lamps/signals; UpdatePool gates visibility against HideGround/HideUi.
            bool IncludeOutdoor(double exactZ, int z) => InBand(exactZ) || z == 0 || z > 0;

            foreach (var lamp in index.ModulesOfType("street-lamp")) {
                if (IncludeOutdoor(lamp.ExactZ, lamp.Z))
                    AddStreetLamp(FloorPivot(lamp), ModulePlacement.Rotation(lamp.Facts), lamp.Z == 0, (float)lamp.ExactZ);
            }

            var roads = StationRoadRenderer.Current;
            if (roads != null) {
                foreach (var road in index.ModulesOfType("road")) {
                    if (!IncludeOutdoor(road.ExactZ, road.Z) || !roads.TryGetRoadView(road.Id, out var root)) continue;
                    foreach (Transform child in root.transform) {
                        if (child.TryGetComponent<RoadPiece>(out var piece) && piece.role == "street-lamp")
                            AddStreetLamp(child.position, child.rotation, road.Z == 0, (float)road.ExactZ);
                    }
                }
            }

            void AddTunnelLamp(Vector3 position) => emitters.Add(new Emitter(position,
                new Color(1f, .91f, .76f), range: 3.8f, intensity: 3.2f, priorityBias: .60f));

            // Use each tunnel view's anchor band and local fixture mounts for the light pool.
            var tracks = index.ModulesOfType("track");
            var roundTracks = new List<ModuleFacts>();
            foreach (var track in tracks) {
                if (InBand(track.Z) && StationTunnelRules.IsRound(track.Config)) roundTracks.Add(track.Facts);
            }
            if (roundTracks.Count > 0) {
                var neighbors = new List<ModuleFacts>(tracks.Count);
                foreach (var track in tracks) neighbors.Add(track.Facts);
                foreach (var track in roundTracks) {
                    var casing = StationTunnelRules.Casing(track, neighbors);
                    var pivot = new Vector3(track.X + .5f, track.Z, track.Y + .5f) + ModulePlacement.AnchorOffset(track);
                    var rot = ModulePlacement.Rotation(track);
                    foreach (var (origin, inward, _) in StationTunnelMeshes.LiningLampMounts(Math.Max(1, track.Width), Math.Max(1, track.Depth), casing))
                        AddTunnelLamp(pivot + rot * (origin + inward * StationTunnelMeshes.LampSpillOffset));
                }
            }
            foreach (var fixture in index.ModulesOfType("tunnel-fixture")) {
                if (!InBand(fixture.Z) || fixture.Config.Text("variant") != "wall-light") continue;
                bool hasTfWf = ModulePlacement.TryWallFacePose(fixture.Facts, out var tfPos, out var tfRot);
                var pivot = hasTfWf ? tfPos : StationCoordinates.FloorTop(fixture.X, fixture.Y, fixture.ExactZ) + ModulePlacement.AnchorOffset(fixture.Facts);
                var fixtureRot = hasTfWf ? tfRot : ModulePlacement.Rotation(fixture.Facts);
                AddTunnelLamp(pivot + fixtureRot * StationTunnelMeshes.WallLampSpill);
            }

            // 1. Trackside rail signals (live red/green aspect lamp right in front of the hood).
            var railSignals = index.ModulesOfType("rail-signal");
            for (int i = 0; i < railSignals.Count; i++) {
                var mod = railSignals[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Facts);
                var pivot = FloorPivot(mod);
                var redPos = pivot + rot * new Vector3(0f, 1.20f * RailSignalScale, -0.22f);
                var greenPos = pivot + rot * new Vector3(0f, 1.75f * RailSignalScale, -0.22f);
                emitters.Add(new Emitter(redPos, new Color(1.0f, 0.16f, 0.10f), range: 3.6f, intensity: 1.55f,
                    priorityBias: 0.20f, moduleId: mod.Id, isRailSignal: true,
                    altPosition: greenPos, altColor: new Color(0.22f, 0.98f, 0.50f)));
            }

            // 2. Switchgear pilot lamps. Other cabinet styles have passive controls.
            var cabinets = index.ModulesOfType("electrical-cabinet");
            for (int i = 0; i < cabinets.Count; i++) {
                var mod = cabinets[i];
                if (mod == null || !InBand(mod.ExactZ) ||
                    StationFootprints.ElectricalCabinetPaletteId(mod.Config.Text("variant")) != "electrical-cabinet") continue;
                var rot = ModulePlacement.Rotation(mod.Facts);
                var pivot = FloorPivot(mod);
                for (int bay = 0; bay < 3; bay++) {
                    float x = bay == 0 ? .334f : bay == 1 ? 1f : 2.286f;
                    var pos = pivot + rot * new Vector3(x, 1.915f, -0.60f);
                    emitters.Add(new Emitter(pos, new Color(1.0f, 0.78f, 0.45f), range: 1.25f, intensity: 0.042f, priorityBias: 0.36f));
                }
            }

            // 3. Street traffic lights — both manually placed `traffic-light` modules and
            //    auto-generated intersection vehicle & pedestrian signals from `StationRoadView`.
            void AddTrafficLight(Vector3 pivot, Quaternion rotation, string variant, bool atGrade,
                float worldZ, StationTrafficLightArtwork.SignalBinding binding) {
                var normVariant = StationFootprints.TrafficLightVariant(variant);
                bool pedestrian = normVariant == "pedestrian";
                float arm = (float)StationFootprints.TrafficLightArmLength(normVariant);
                float yOffset = pedestrian ? 2.35f : arm > 0f ? (float)StationFootprints.TrafficLightHeight(normVariant) - 0.55f : 2.65f;
                float xOffset = arm > 0f ? -arm * 0.5f : 0f;
                var pos = pivot + rotation * new Vector3(xOffset, yOffset, -0.35f);
                var forward = rotation * (arm > 0f ? new Vector3(0f, -0.78f, -0.62f) : new Vector3(0f, -0.76f, -0.65f));
                emitters.Add(new Emitter(pos, new Color(0.18f, 0.98f, 0.50f),
                    range: arm > 0f ? 16f : 10f,
                    intensity: arm > 0f ? 22f : 6.5f,
                    priorityBias: 0.32f,
                    daylightScaled: true,
                    forward: forward,
                    spotAngle: arm > 0f ? 115f : 112f,
                    atGrade: atGrade,
                    trafficLight: true,
                    trafficBinding: binding,
                    worldZ: worldZ));
            }

            trafficBindingLookup.Clear();
            var trafficScope = StationStreetModuleRenderer.Active?.Current?.TrafficLights;
            if (trafficScope != null && trafficScope.Entries != null) {
                for (int i = 0; i < trafficScope.Entries.Count; i++) {
                    var entry = trafficScope.Entries[i];
                    if (entry != null && !string.IsNullOrEmpty(entry.ModuleId))
                        trafficBindingLookup[entry.ModuleId] = entry;
                }
            }

            var trafficLights = index.ModulesOfType("traffic-light");
            for (int i = 0; i < trafficLights.Count; i++) {
                var mod = trafficLights[i];
                if (mod == null || !IncludeOutdoor(mod.ExactZ, mod.Z)) continue;
                StationTrafficLightArtwork.SignalBinding binding = null;
                if (!string.IsNullOrEmpty(mod.Id)) trafficBindingLookup.TryGetValue(mod.Id, out binding);
                AddTrafficLight(FloorPivot(mod), ModulePlacement.Rotation(mod.Facts),
                    mod.Config.Text("variant"), mod.Z == 0, (float)mod.ExactZ, binding);
            }

            var roadView = roads?.ActiveView;
            if (roadView != null) {
                void CollectRoadSignals(IReadOnlyList<StationRoadView.SignalHead> heads) {
                    if (heads == null) return;
                    for (int i = 0; i < heads.Count; i++) {
                        var head = heads[i];
                        var binding = head?.Binding;
                        if (binding == null || !binding.Root) continue;
                        int z = (int)Math.Round(binding.WorldZ);
                        if (!IncludeOutdoor(binding.WorldZ, z)) continue;
                        var t = binding.Root.transform;
                        AddTrafficLight(t.position, t.rotation, head.Variant, z == 0, (float)binding.WorldZ, binding);
                    }
                }
                CollectRoadSignals(roadView.Signals);
                CollectRoadSignals(roadView.PedestrianSignals);
            }

            // 4. X-ray baggage scanners (ready green & warning amber portal indicators).
            var scanners = index.ModulesOfType("xray-scanner");
            for (int i = 0; i < scanners.Count; i++) {
                var mod = scanners[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Facts);
                var pivot = FloorPivot(mod);
                for (int side = -1; side <= 1; side += 2) {
                    var pos = pivot + rot * new Vector3(1f + side * 0.74f, 1.48f, -0.28f);
                    emitters.Add(new Emitter(pos, new Color(0.55f, 0.96f, 0.55f), range: 1.35f, intensity: 0.14f, priorityBias: 0.68f));
                }
            }

            // 9. Security walk-through metal detectors (header ready/warning LEDs).
            var detectors = index.ModulesOfType("metal-detector");
            for (int i = 0; i < detectors.Count; i++) {
                var mod = detectors[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                var rot = ModulePlacement.Rotation(mod.Facts);
                var pos = FloorPivot(mod) + rot * new Vector3(0f, 2.24f, -0.36f);
                emitters.Add(new Emitter(pos, new Color(0.52f, 0.95f, 0.62f), range: 1.40f, intensity: 0.14f, priorityBias: 0.75f));
            }

            // 10. Escalator newel entry (green) and exit (red) indicator lamps.
            var escalators = index.ModulesOfType("escalator");
            for (int i = 0; i < escalators.Count; i++) {
                var mod = escalators[i];
                if (mod == null || !mod.HasFrom || !mod.HasTo) continue;
                var from = mod.From.Value;
                var to = mod.To.Value;
                bool down = string.Equals(mod.Config.Text("dir"), "down", StringComparison.Ordinal);
                var entryPt = down ? to : from;
                var exitPt = down ? from : to;
                if (InBand(entryPt.Z)) {
                    var pos = new Vector3((float)entryPt.X + 0.5f, (float)entryPt.Z + 1.55f, (float)entryPt.Y + 0.5f);
                    emitters.Add(new Emitter(pos, new Color(0.26f, 0.96f, 0.54f), range: 1.45f, intensity: 0.18f, priorityBias: 0.80f));
                }
                if (InBand(exitPt.Z)) {
                    var pos = new Vector3((float)exitPt.X + 0.5f, (float)exitPt.Z + 1.55f, (float)exitPt.Y + 0.5f);
                    emitters.Add(new Emitter(pos, new Color(1.0f, 0.24f, 0.16f), range: 1.45f, intensity: 0.16f, priorityBias: 0.80f));
                }
            }

            // 11. Elevator cabins (warm overhead light).
            var lifts = index.ModulesOfType("lift");
            for (int i = 0; i < lifts.Count; i++) {
                var mod = lifts[i];
                if (mod == null || !mod.HasFrom || !mod.HasTo) continue;
                double loZ = Math.Min(mod.From.Value.Z, mod.To.Value.Z);
                double hiZ = Math.Max(mod.From.Value.Z, mod.To.Value.Z);
                float size = string.Equals(mod.Config.Text("size"), "large", StringComparison.Ordinal) ? 3f : 2f;
                float k = size * 0.5f;
                if (allStoreys) {
                    int step = Math.Max(1, storeyHeight);
                    int loBand = StationFloors.Band((int)Math.Round(loZ), doc.Floors, doc.LevelBase, step);
                    int hiBand = StationFloors.Band((int)Math.Round(hiZ), doc.Floors, doc.LevelBase, step);
                    for (int z = loBand; z <= hiBand; z += step) {
                        var centre = new Vector3(mod.X + k, z + 1f, mod.Y + k);
                        emitters.Add(new Emitter(centre + new Vector3(0f, 2.15f, 0f), new Color(1.0f, 0.95f, 0.84f),
                            range: 2.5f, intensity: 0.42f, priorityBias: 0.75f));
                    }
                } else {
                    if (hiZ < level || loZ >= upper) continue;
                    var centre = new Vector3(mod.X + k, level + 1f, mod.Y + k);
                    emitters.Add(new Emitter(centre + new Vector3(0f, 2.15f, 0f), new Color(1.0f, 0.95f, 0.84f),
                        range: 2.5f, intensity: 0.42f, priorityBias: 0.75f));
                }
            }

            // 12. Fare gate lane indicator LEDs (recessed forward-facing LED matrix: gentle directional spot
            //     pointing strictly outward so it never blasts a hotspot onto the cabinet face or surrounding floor).
            var gates = index.ModulesOfType("gate");
            for (int i = 0; i < gates.Count; i++) {
                var mod = gates[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                if (!OpeningModuleViews.GateHasLane(mod.Config.Text("door"))) continue;
                var rot = ModulePlacement.Rotation(mod.Facts);
                string dir = mod.Config.Text("dir");
                bool entryAllowed = string.IsNullOrEmpty(dir) ||
                    string.Equals(dir, "both", StringComparison.Ordinal) ||
                    string.Equals(dir, "in", StringComparison.Ordinal);
                var color = entryAllowed ? new Color(0.28f, 0.96f, 0.56f) : new Color(1.0f, 0.28f, 0.24f);
                var pos = FloorPivot(mod) + rot * new Vector3(-0.35f, 0.34f, -0.76f);
                var forward = rot * Vector3.back;
                emitters.Add(new Emitter(pos, color, range: 0.65f, intensity: 0.024f, priorityBias: 0.95f,
                    forward: forward, spotAngle: 64f));
            }

            // 13. Ticket & customer service booths (under-header fluorescent light strips).
            var booths = index.ModulesOfType("booth");
            for (int i = 0; i < booths.Count; i++) {
                var mod = booths[i];
                if (mod == null || !InBand(mod.ExactZ)) continue;
                float w = Mathf.Max(1, mod.Width);
                float h = Mathf.Max(1, mod.Depth);
                double ox = (w - 1f) * 0.5, oy = (h - 1f) * 0.5;
                if (mod.Axis != 0) StationBlockAxis.RotateLocal(mod.Axis / 90.0, ox, oy, out ox, out oy);
                var pos = new Vector3(mod.X + 0.5f + (float)ox, (float)mod.ExactZ + 3.18f, mod.Y + 0.5f + (float)oy) +
                    ModulePlacement.AnchorOffset(mod.Facts);
                emitters.Add(new Emitter(pos, new Color(1.0f, 0.95f, 0.84f), range: 3.2f, intensity: 0.48f, priorityBias: 0.60f));
            }

            // 14. Floor-agnostic ceiling room lights clustered on a 6 m grid per physical ceiling
            //     height (active only at dusk/night in Hide UI mode). Uses wide 162 deg downward
            //     spotlights so light shines down from each fixture's physical height without
            //     bleeding upward through floor slabs or depending on ActiveLevel.
            var ceilingLights = index.ModulesOfType("light");
            if (ceilingLights.Count > 0) {
                var resolvedMounts = mounts ?? StationCeilingMounts.ForIndex(index);
                var clusters = new Dictionary<(int, int, int), (Vector3 sum, int count)>();
                const float clusterCell = 6f;
                for (int i = 0; i < ceilingLights.Count; i++) {
                    var facts = ceilingLights[i]?.Facts;
                    if (facts != null && StationFootprints.IsWallLight(facts.Type, facts.Config)) {
                        bool spot = facts.Config.Text("variant") == "spot";
                        var hasWf = ModulePlacement.TryWallFacePose(facts, out var wfPivot, out var wfYaw);
                        var yaw = hasWf ? wfYaw : ModulePlacement.Rotation(facts);
                        var dir = yaw * WallHeadRotation(spot) * Vector3.forward;
                        var pivot = hasWf ? wfPivot : StationCoordinates.FloorTop(facts.X, facts.Y, facts.ExactZ) + ModulePlacement.AnchorOffset(facts);
                        var origin = pivot + yaw * WallHeadPosition(spot);
                        emitters.Add(new Emitter(origin + dir * (spot ? .17f : .0525f),
                            new Color(1f, .97f, .92f), range: 10f, intensity: spot ? 5.5f : 3.5f,
                            priorityBias: .04f, forward: dir, spotAngle: spot ? 42f : 114f,
                            roomLight: true, wallLight: true));
                        continue;
                    }
                    if (facts == null) continue;
                    float y = (float)resolvedMounts.Resolve(facts, StationCeilingMounts.FallbackFor(facts, storeyHeight)).Underside - 0.08f;
                    var plan = StationFootprints.LightPlan(facts.Rotation, facts.Config);
                    double pox = plan.OffsetX, poy = plan.OffsetY;
                    if (facts.Axis != 0 && (pox != 0d || poy != 0d)) {
                        StationBlockAxis.RotateLocal(facts.Axis / 90.0, pox, poy, out pox, out poy);
                    }
                    float cx = facts.X + 0.5f + (facts.HasRailOffset ? (float)facts.RailOffsetX : 0f) + (float)pox;
                    float cz = facts.Y + 0.5f + (facts.HasRailOffset ? (float)facts.RailOffsetY : 0f) + (float)poy;
                    var key = (Mathf.RoundToInt(y), Mathf.FloorToInt(cx / clusterCell), Mathf.FloorToInt(cz / clusterCell));
                    var pos = new Vector3(cx, y, cz);
                    if (clusters.TryGetValue(key, out var acc)) {
                        clusters[key] = (acc.sum + pos, acc.count + 1);
                    } else {
                        clusters[key] = (pos, 1);
                    }
                }
                var roomColor = new Color(1.0f, 0.97f, 0.92f);
                foreach (var pair in clusters) {
                    var avg = pair.Value.sum / pair.Value.count;
                    float dropY = avg.y - 0.18f;
                    float intensity = Mathf.Lerp(1.6f, 2.5f, Mathf.Clamp01((pair.Value.count - 1) / 3f));
                    emitters.Add(new Emitter(
                        new Vector3(avg.x, dropY, avg.z),
                        roomColor,
                        range: 14f,
                        intensity: intensity,
                        priorityBias: 0.85f,
                        forward: Vector3.down,
                        spotAngle: 162f,
                        roomLight: true));
                }
            }
            // 15. Compact glowing emergency exit direction lights (疏散指示灯):
            //     always-on dim emerald-green light spilling softly off wall signs
            //     and upward from flush floor directional discs.
            var exitLights = index.ModulesOfType("exit-light");
            if (exitLights.Count > 0) {
                var exitGreen = new Color(0.22f, 0.96f, 0.46f);
                for (int i = 0; i < exitLights.Count; i++) {
                    var facts = exitLights[i]?.Facts;
                    if (facts == null) continue;
                    if (StationFootprints.IsWallExitLight(facts.Type, facts.Config)) {
                        var hasWf = ModulePlacement.TryWallFacePose(facts, out var wfPivot, out var wfYaw);
                        var yaw = hasWf ? wfYaw : ModulePlacement.Rotation(facts);
                        var pivot = hasWf ? wfPivot : StationCoordinates.FloorTop(facts.X, facts.Y, facts.ExactZ) + ModulePlacement.AnchorOffset(facts);
                        var dir = yaw * Vector3.forward;
                        var localOrigin = new Vector3(0f, (float)StationFootprints.ExitLightWallCenterZ,
                            -0.5f + (float)StationFootprints.ExitLightWallDepth + 0.04f);
                        emitters.Add(new Emitter(pivot + yaw * localOrigin,
                            exitGreen, range: 2.2f, intensity: 0.45f,
                            priorityBias: 0.02f, forward: dir, spotAngle: 130f,
                            roomLight: false));
                    } else {
                        var origin = StationCoordinates.FloorTop(facts.X, facts.Y, facts.ExactZ) +
                            ModulePlacement.AnchorOffset(facts)
                            + new Vector3(0f, (float)StationFootprints.ExitLightFloorHeight + 0.03f, 0f);
                        emitters.Add(new Emitter(origin,
                            exitGreen, range: 1.6f, intensity: 0.35f,
                            priorityBias: 0.02f, forward: Vector3.up, spotAngle: 135f,
                            roomLight: false));
                    }
                }
            }
            // Screen-based & backlit showcase equipment (vending/ATM, TVM/recharge, wall & ceiling
            // monitors, hanging PIDS TVs, digital/countdown clocks, powered retail shelves) uses
            // analytical flat-plane rectangular surface lights (`StationSurfaceLights`) rather than
            // close-range point lights.
        }

        public void Dispose() {
            Hide();
            ReleaseOutdoorLightField();
            emitters.Clear();
            ranked.Clear();
            signalGreenLookup.Clear();
            trafficBindingLookup.Clear();
            pool.Clear();
            source = null;
            sourceRoads = null;
            sourceRoadEpoch = 0;
            sourceTrafficBindVersion = -1;
            if (poolRoot != null) {
                OpeningModuleViews.SafeDestroy(poolRoot);
                poolRoot = null;
            }
        }
    }
}
