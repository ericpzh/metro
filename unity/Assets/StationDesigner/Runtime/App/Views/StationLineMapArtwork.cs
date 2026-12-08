using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Build;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// 20 §3 — a 线网图 prints the **city's supplied map**, not the export's placeholder.
    ///
    /// The promoted `linemap-wall.glb` and `linemap-stand.glb` expose `lineMapPlaceholder` as
    /// their printed material, minted by the palette as a drawn "no lines yet" board. The display
    /// renderer instantiated the prefab with no artwork binding at all, so a Zoo wall printed the
    /// placeholder even though the save has a line — and the runtime's real answer in Three comes
    /// separately, from `render/lineMapArt.ts` pairing `render/lineMapCity.ts`'s slug with the
    /// supplied poster under `game/src/assets/linemaps/`.
    ///
    /// This is that binding. `cityLineMapSlug` names the poster for the committed city
    /// (`network-map` for Guangzhou, `<city>-map` otherwise), the exported table under
    /// `Resources/LineMaps` supplies the pixels and their provenance, and each printed face is
    /// resolved through the shared upright-UV helper so a turned wall board and both faces of the
    /// concourse totem read the right way up. A **city** map never derives its network from the
    /// player's line list — that is the placeholder's job, and the placeholder is what the real
    /// art replaces.
    ///
    /// The fit follows the source: city posters fill their board whole (`contain`, the quad shrunk
    /// to the poster's own aspect), the network and Shenzhen posters are cropped to the panel
    /// window (`panelUvWindow`). A city with no exported poster keeps the placeholder and is
    /// reported by exact city and slug.
    /// </summary>
    public static class StationLineMapArtwork {
        public const string ResourceRoot = "LineMaps/";
        /// <summary>The promoted print plane's material name, on both mounts.</summary>
        public const string PlaceholderTag = "lineMapPlaceholder";
        public const string LedgerPrefix = "linemap:";
        public const string GuangzhouSlug = "network-map";
        /// <summary>Canonical square panel span (`sim/linemaps.ts: LINE_MAP_PANEL_W/H`).</summary>
        public const float CanonicalPanelSize = 1.8f;
        const float StandDefaultCenterY = 1.35f;
        const float StandPlinthHalfHeight = 0.035f;
        const float WallBorderW = 0.06f;
        const float WallGasketW = 0.011f;
        const float StandBorderW = 0.05f;
        const float StandGasketW = 0.010f;
        const string EdgeTopName = "linemap-edge-top";
        const string EdgeBottomName = "linemap-edge-bottom";
        const string EdgeLeftName = "linemap-edge-left";
        const string EdgeRightName = "linemap-edge-right";
        const string PlinthHardwareName = "linemap-plinth-hw";

        /// <summary>
        /// The displayed map panel dimensions in metres for a texture under <paramref name="fit"/>,
        /// matching `render/lineMapArt.ts:face` and `StationDisplayArtwork.PlateMesh`.
        /// </summary>
        public static Vector2 FittedPanelSize(Vector2 panel, Texture2D texture, StationDisplayArtwork.PlateFit fit) {
            float panelW = Mathf.Max(1e-4f, panel.x);
            float panelH = Mathf.Max(1e-4f, panel.y);
            if (fit != StationDisplayArtwork.PlateFit.Contain || texture == null || texture.width <= 0 || texture.height <= 0) {
                return new Vector2(panelW, panelH);
            }
            float imageAspect = Mathf.Max(1e-4f, texture.width) / Mathf.Max(1e-4f, texture.height);
            float panelAspect = panelW / panelH;
            float scaleX = 1f, scaleY = 1f;
            if (imageAspect > panelAspect) scaleY = panelAspect / imageAspect;
            else if (imageAspect < panelAspect) scaleX = imageAspect / panelAspect;
            return new Vector2(panelW * scaleX, panelH * scaleY);
        }

        /// <summary>
        /// `render/lineMapArt.ts:face` — the city maps are fitted whole rather than
        /// cropped, because their posters print the tunnels and the legend to the edge.
        /// </summary>
        static readonly string[] ContainSlugs = {
            "shanghai-map", "beijing-map", "chengdu-map", "chongqing-map", "wuhan-map", "nanjing-map",
            "tianjin-map", "hangzhou-map", "xian-map", "zhengzhou-map",
        };

        /// <summary>One printed face of a bound board, for the binding report and the tests.</summary>
        public sealed class Face {
            public string ModuleId = "";
            /// <summary>0 = the wall board or the totem's front, 1 = the totem's back.</summary>
            public int Slot;
            public string City = "", Slug = "";
            public StationDisplayArtwork.UprightSurface Surface;
            public StationDisplayArtwork.PlateFit Fit;
            public string Basis = "";
            public override string ToString() =>
                ModuleId + " face" + Slot + " " + Slug + " " + Fit + " " + Basis;
        }

        static readonly Dictionary<string, Texture2D> loaded = new Dictionary<string, Texture2D>(StringComparer.Ordinal);
        static readonly HashSet<string> absent = new HashSet<string>(StringComparer.Ordinal);
        static readonly Dictionary<StationDisplayArtwork.Scope, List<Face>> byScope =
            new Dictionary<StationDisplayArtwork.Scope, List<Face>>();

        /// <summary>The faces one world bound (`null`/empty before a build).</summary>
        public static IReadOnlyList<Face> FacesFor(StationDisplayArtwork.Scope scope) =>
            scope != null && byScope.TryGetValue(scope, out var list) ? (IReadOnlyList<Face>)list : Array.Empty<Face>();

        /// <summary>`normalizeCityStyle`: Guangzhou by default.</summary>
        public static string Normalise(string city) {
            var value = string.IsNullOrEmpty(city) ? "guangzhou" : city.Trim().ToLowerInvariant();
            return value.Length == 0 ? "guangzhou" : value;
        }

        /// <summary>`cityLineMapSlug`: the network map for Guangzhou, the city's own poster otherwise.</summary>
        public static string SlugOf(string city) {
            var normalised = Normalise(city);
            return normalised == "guangzhou" ? GuangzhouSlug : normalised + "-map";
        }

        /// <summary>True for a poster that is fitted whole rather than cropped to its panel.</summary>
        public static bool Contain(string slug) {
            for (int i = 0; i < ContainSlugs.Length; i++) {
                if (string.Equals(ContainSlugs[i], slug, StringComparison.Ordinal)) return true;
            }
            return false;
        }

        /// <summary>The supplied poster, loaded once from the exported table (`Resources/LineMaps`).</summary>
        public static Texture2D Artwork(string slug) {
            if (string.IsNullOrEmpty(slug)) return null;
            if (loaded.TryGetValue(slug, out var texture) && texture) return texture;
            if (absent.Contains(slug)) return null;
            texture = Resources.Load<Texture2D>(ResourceRoot + slug);
            if (texture == null) {
                absent.Add(slug);
                return null;
            }
            loaded[slug] = texture;
            return texture;
        }

        /// <summary>
        /// Bind every printed face of one placed 线网图 to the committed city's poster. False with
        /// a ledger reason when the prefab carries no print plane or the city's poster is missing
        /// (in which case the placeholder stays, exactly as the source falls back to its drawn
        /// board).
        /// </summary>
        public static bool Bind(StationDisplayArtwork.Scope scope, StationDocument document, GameObject root,
            ModuleFacts module, StationWorldView world) {
            if (scope == null || root == null || module == null) return false;
            var plates = PrintSurfaces(root, scope);
            if (plates.Count == 0) {
                scope.Notes.Add("linemap-unresolved:" + module.Id + ":no-print-surface");
                return false;
            }
            UnbindKeepingPlates(scope, module.Id, plates);
            var city = Normalise(document != null ? document.City : "");
            var slug = SlugOf(city);
            var texture = Artwork(slug);
            var fit = Contain(slug) ? StationDisplayArtwork.PlateFit.Contain : StationDisplayArtwork.PlateFit.Crop;
            if (!byScope.TryGetValue(scope, out var list)) byScope[scope] = list = new List<Face>();
            var canonicalPanel = new Vector2(CanonicalPanelSize, CanonicalPanelSize);
            bool hasCanonicalPanel = false;
            int bound = 0;
            for (int i = 0; i < plates.Count; i++) {
                var renderer = plates[i];
                var surface = StationDisplayArtwork.BindUprightArtwork(scope, renderer);
                if (surface == null) {
                    scope.Notes.Add("linemap-unresolved:" + module.Id + ":face" + i + ":no-plate-mesh");
                    continue;
                }
                if (!hasCanonicalPanel && surface.Panel.x > 1e-4f && surface.Panel.y > 1e-4f) {
                    canonicalPanel = surface.Panel;
                    hasCanonicalPanel = true;
                }
                if (texture == null) {
                    if (surface.Canonical != null && surface.Filter != null && surface.Filter.sharedMesh != surface.Canonical) {
                        surface.Filter.sharedMesh = surface.Canonical;
                    }
                    if (surface.Template != null && surface.Renderer.sharedMaterial != surface.Template) {
                        surface.Renderer.sharedMaterial = surface.Template;
                        world?.RecaptureArtwork(renderer);
                    }
                    // The placeholder stays: a board printing the drawn empty network is the
                    // source's own fallback until the artwork is packaged (20 §3).
                    scope.Notes.Add("linemap-art-missing:" + module.Id + ":face" + i + ":city=" + city +
                        ":slug=" + slug + ":placeholder-kept");
                    continue;
                }
                if (!StationDisplayArtwork.Paint(scope, surface, texture, fit)) {
                    scope.Notes.Add("linemap-unresolved:" + module.Id + ":face" + i + ":no-material");
                    continue;
                }
                world?.RecaptureArtwork(renderer);
                list.Add(new Face {
                    ModuleId = module.Id ?? "", Slot = i, City = city, Slug = slug, Surface = surface, Fit = fit,
                    Basis = surface.Basis,
                });
                scope.Notes.Add(LedgerPrefix + module.Id + ":face" + i + ":city=" + city + ":slug=" + slug +
                    ":fit=" + (fit == StationDisplayArtwork.PlateFit.Contain ? "contain" : "crop") +
                    ":panel=" + surface.Panel.x.ToString("0.##", CultureInfo.InvariantCulture) + "x" +
                    surface.Panel.y.ToString("0.##", CultureInfo.InvariantCulture));
                bound++;
            }
            var fittedPanel = FittedPanelSize(canonicalPanel, texture, fit);
            bool isStand = string.Equals(module.Config.Text("mount"), "stand", StringComparison.Ordinal) || plates.Count >= 2;
            AdaptGeometry(root, plates, scalePrintPlates: false, canonicalPanel, fittedPanel, isStand);
            if (bound > 0) scope.Bound++;
            return bound > 0;
        }

        /// <summary>
        /// Adapt an instantiated `LinemapWall` or `LinemapStand` preview ghost to the active city's
        /// map aspect ratio without allocating meshes, scaling the print face(s), housing/bezel/body,
        /// and stand post to match the committed model.
        /// </summary>
        public static void FitPreview(GameObject root, string city, ModuleFacts module) {
            if (root == null) return;
            var plates = PrintSurfaces(root, null);
            var slug = SlugOf(city);
            var texture = Artwork(slug);
            var fit = Contain(slug) ? StationDisplayArtwork.PlateFit.Contain : StationDisplayArtwork.PlateFit.Crop;
            var canonicalPanel = MeasureCanonicalPanel(root, plates);
            var fittedPanel = FittedPanelSize(canonicalPanel, texture, fit);
            bool isStand = (module != null && string.Equals(module.Config.Text("mount"), "stand", StringComparison.Ordinal)) ||
                plates.Count >= 2;
            AdaptGeometry(root, plates, scalePrintPlates: true, canonicalPanel, fittedPanel, isStand);
        }

        static Vector2 MeasureCanonicalPanel(GameObject root, List<MeshRenderer> plates) {
            if (root != null && plates != null) {
                for (int i = 0; i < plates.Count; i++) {
                    var renderer = plates[i];
                    var filter = renderer ? renderer.GetComponent<MeshFilter>() : null;
                    if (filter == null || filter.sharedMesh == null) continue;
                    if (TryResolveRootAxes(root.transform, renderer.transform, filter.sharedMesh,
                            out _, out _, out _, out var origSize) &&
                        origSize.x > 0.5f && origSize.y > 0.5f) {
                        return new Vector2(origSize.x, origSize.y);
                    }
                }
            }
            return new Vector2(CanonicalPanelSize, CanonicalPanelSize);
        }

        /// <summary>
        /// Resize the housing/bezel/board body (preserving exact `LineMapModel.ts` border pads),
        /// slide and 1-axis-scale the four edge-anchored framing hardware groups (`linemap-edge-*`)
        /// to match the adapted aperture with zero gasket gap, and extend the stand post to meet the
        /// adapted board bottom so non-square city maps leave no gap. Computed strictly from
        /// immutable mesh bounds and root axes, so repeated city switches stay exact and drift-free.
        /// </summary>
        static void AdaptGeometry(GameObject root, List<MeshRenderer> plates, bool scalePrintPlates,
            Vector2 canonicalPanel, Vector2 fittedPanel, bool isStand) {
            if (root == null) return;
            var plateSet = new HashSet<MeshRenderer>();
            if (plates != null) {
                for (int i = 0; i < plates.Count; i++) {
                    if (plates[i] != null) plateSet.Add(plates[i]);
                }
            }

            float boardCenterY = StandDefaultCenterY;
            bool hasBoardCenterY = false;
            Transform postNode = null;
            Vector3 postMeshCenter = Vector3.zero;
            float postOrigHeight = 0f;
            int postWAxis = 0, postHAxis = 1, postDAxis = 2;
            Transform edgeTop = null, edgeBottom = null, edgeLeft = null, edgeRight = null;

            foreach (var child in root.GetComponentsInChildren<Transform>(true)) {
                if (!child) continue;
                switch (child.name) {
                    case EdgeTopName: edgeTop = child; break;
                    case EdgeBottomName: edgeBottom = child; break;
                    case EdgeLeftName: edgeLeft = child; break;
                    case EdgeRightName: edgeRight = child; break;
                }
            }

            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer) continue;
                if (IsInsideHardwareGroup(renderer.transform, root.transform)) continue;
                var filter = renderer.GetComponent<MeshFilter>();
                var mesh = filter != null ? filter.sharedMesh : null;
                if (mesh == null) continue;
                if (!TryResolveRootAxes(root.transform, renderer.transform, mesh,
                        out int wAxis, out int hAxis, out int dAxis, out var origSize)) {
                    continue;
                }

                if (plateSet.Contains(renderer)) {
                    if (scalePrintPlates) {
                        float sx = origSize.x > 1e-4f ? fittedPanel.x / origSize.x : 1f;
                        float sy = origSize.y > 1e-4f ? fittedPanel.y / origSize.y : 1f;
                        SetAxisScale(renderer.transform, wAxis, hAxis, dAxis, sx, sy, 1f);
                    }
                    if (!hasBoardCenterY) {
                        boardCenterY = root.transform.InverseTransformPoint(
                            renderer.transform.TransformPoint(mesh.bounds.center)).y;
                        hasBoardCenterY = true;
                    }
                    continue;
                }

                // Wall housing (`1.88 x 1.90`), wall bezel (`1.92 x 1.94`), stand chassis (`1.86 x 1.86`),
                // or stand front/back steel bezels (`1.90 x 1.90`).
                if (origSize.x >= 1.5f && origSize.y >= 1.5f) {
                    float padW = Mathf.Max(0f, origSize.x - canonicalPanel.x);
                    float padH = Mathf.Max(0f, origSize.y - canonicalPanel.y);
                    float targetW = fittedPanel.x + padW;
                    float targetH = fittedPanel.y + padH;
                    float sx = origSize.x > 1e-4f ? targetW / origSize.x : 1f;
                    float sy = origSize.y > 1e-4f ? targetH / origSize.y : 1f;
                    SetAxisScale(renderer.transform, wAxis, hAxis, dAxis, sx, sy, 1f);
                    boardCenterY = root.transform.InverseTransformPoint(
                        renderer.transform.TransformPoint(mesh.bounds.center)).y;
                    hasBoardCenterY = true;
                    continue;
                }

                // Stand post (`0.12 x 0.415 x 0.12`): extends from the plinth into the adapted board bottom.
                if (isStand && origSize.x < 0.3f && origSize.z < 0.3f && origSize.y > 0.2f && origSize.y < 1.0f) {
                    postNode = renderer.transform;
                    postMeshCenter = mesh.bounds.center;
                    postOrigHeight = origSize.y;
                    postWAxis = wAxis;
                    postHAxis = hAxis;
                    postDAxis = dAxis;
                }
            }

            float zc = hasBoardCenterY ? boardCenterY : StandDefaultCenterY;
            float borderW = isStand ? StandBorderW : WallBorderW;
            float gasketW = isStand ? StandGasketW : WallGasketW;
            float topBotScaleX = (canonicalPanel.x + 2f * borderW) > 1e-4f
                ? (fittedPanel.x + 2f * borderW) / (canonicalPanel.x + 2f * borderW)
                : 1f;
            float sideScaleY = (canonicalPanel.y + 2f * gasketW) > 1e-4f
                ? (fittedPanel.y + 2f * gasketW) / (canonicalPanel.y + 2f * gasketW)
                : 1f;

            AdaptHardwareEdge(root.transform, edgeTop, new Vector3(0f, zc + fittedPanel.y * 0.5f, 0f), topBotScaleX, 1f);
            AdaptHardwareEdge(root.transform, edgeBottom, new Vector3(0f, zc - fittedPanel.y * 0.5f, 0f), topBotScaleX, 1f);
            AdaptHardwareEdge(root.transform, edgeLeft, new Vector3(-fittedPanel.x * 0.5f, zc, 0f), 1f, sideScaleY);
            AdaptHardwareEdge(root.transform, edgeRight, new Vector3(fittedPanel.x * 0.5f, zc, 0f), 1f, sideScaleY);

            if (isStand && postNode != null) {
                float baseY = zc - fittedPanel.y * 0.5f;
                float targetPostH = Mathf.Max(0.1f, baseY - StandPlinthHalfHeight);
                float targetPostCenterY = baseY * 0.5f + StandPlinthHalfHeight;
                float scalePostH = postOrigHeight > 1e-4f ? targetPostH / postOrigHeight : 1f;
                SetAxisScale(postNode, postWAxis, postHAxis, postDAxis, 1f, scalePostH, 1f);
                var currentCenterInRoot = root.transform.InverseTransformPoint(postNode.TransformPoint(postMeshCenter));
                float deltaY = targetPostCenterY - currentCenterInRoot.y;
                if (Mathf.Abs(deltaY) > 1e-5f) {
                    postNode.position += root.transform.TransformVector(new Vector3(0f, deltaY, 0f));
                }
            }
        }

        static bool IsInsideHardwareGroup(Transform node, Transform root) {
            for (var cursor = node; cursor != null && cursor != root; cursor = cursor.parent) {
                var name = cursor.name;
                if (name == EdgeTopName || name == EdgeBottomName || name == EdgeLeftName ||
                    name == EdgeRightName || name == PlinthHardwareName) {
                    return true;
                }
            }
            return false;
        }

        static void AdaptHardwareEdge(Transform root, Transform edge, Vector3 targetRootLocalPos,
            float scaleW, float scaleH) {
            if (root == null || edge == null) return;
            if (!TryResolveNodeRootAxes(root, edge, out int wAxis, out int hAxis, out int dAxis, out _)) return;
            edge.position = root.TransformPoint(targetRootLocalPos);
            SetAxisScale(edge, wAxis, hAxis, dAxis, scaleW, scaleH, 1f);
        }

        static bool TryResolveNodeRootAxes(Transform root, Transform node,
            out int widthAxis, out int heightAxis, out int depthAxis, out Vector3 axisLengths) {
            widthAxis = heightAxis = depthAxis = -1;
            axisLengths = Vector3.zero;
            if (root == null || node == null) return false;
            var pToRoot = node.parent != null
                ? root.worldToLocalMatrix * node.parent.localToWorldMatrix
                : root.worldToLocalMatrix;
            var rot = node.localRotation;
            var u0 = pToRoot.MultiplyVector(rot * Vector3.right);
            var u1 = pToRoot.MultiplyVector(rot * Vector3.up);
            var u2 = pToRoot.MultiplyVector(rot * Vector3.forward);
            var axes = new[] { u0, u1, u2 };
            var lengths = new[] { u0.magnitude, u1.magnitude, u2.magnitude };
            for (int i = 0; i < 3; i++) {
                if (lengths[i] < 1e-5f) return false;
                var dir = axes[i] / lengths[i];
                float ax = Mathf.Abs(dir.x), ay = Mathf.Abs(dir.y), az = Mathf.Abs(dir.z);
                if (ax >= ay && ax >= az) {
                    if (ax < 0.9f || widthAxis >= 0) return false;
                    widthAxis = i;
                } else if (ay >= ax && ay >= az) {
                    if (ay < 0.9f || heightAxis >= 0) return false;
                    heightAxis = i;
                } else {
                    if (az < 0.9f || depthAxis >= 0) return false;
                    depthAxis = i;
                }
            }
            axisLengths = new Vector3(lengths[widthAxis], lengths[heightAxis], lengths[depthAxis]);
            return true;
        }

        static bool TryResolveRootAxes(Transform root, Transform node, Mesh mesh,
            out int widthAxis, out int heightAxis, out int depthAxis, out Vector3 origRootSize) {
            origRootSize = Vector3.zero;
            if (mesh == null || !TryResolveNodeRootAxes(root, node, out widthAxis, out heightAxis, out depthAxis, out var lengths)) {
                widthAxis = heightAxis = depthAxis = -1;
                return false;
            }
            var meshSize = mesh.bounds.size;
            origRootSize = new Vector3(
                meshSize[widthAxis] * lengths.x,
                meshSize[heightAxis] * lengths.y,
                meshSize[depthAxis] * lengths.z);
            return true;
        }

        static void SetAxisScale(Transform node, int widthAxis, int heightAxis, int depthAxis,
            float scaleW, float scaleH, float scaleD) {
            var current = node.localScale;
            var next = current;
            next[widthAxis] = (current[widthAxis] < 0f ? -1f : 1f) * scaleW;
            next[heightAxis] = (current[heightAxis] < 0f ? -1f : 1f) * scaleH;
            next[depthAxis] = (current[depthAxis] < 0f ? -1f : 1f) * scaleD;
            node.localScale = next;
        }

        /// <summary>
        /// The prefab's printed planes in **stable face slots**: the base mount's own slot first,
        /// the totem's far side second. The export does not name the two boards, so the slot is
        /// derived from each plane's outward normal (its averaged mesh normal in world space),
        /// compared on the station's axes — never from child order, which a re-promotion may
        /// change.
        /// </summary>
        static List<MeshRenderer> PrintSurfaces(GameObject root, StationDisplayArtwork.Scope scope = null) {
            var plates = new List<MeshRenderer>();
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true)) {
                if (!renderer) continue;
                bool matched = false;
                foreach (var material in renderer.sharedMaterials) {
                    if (!material || material.name == null) continue;
                    if (material.name.IndexOf(PlaceholderTag, StringComparison.OrdinalIgnoreCase) < 0) continue;
                    plates.Add(renderer);
                    matched = true;
                    break;
                }
                if (!matched && scope != null) {
                    var template = StationDisplayArtwork.TemplateForRenderer(scope, renderer);
                    if (template != null && template.name != null &&
                        template.name.IndexOf(PlaceholderTag, StringComparison.OrdinalIgnoreCase) >= 0) {
                        plates.Add(renderer);
                    }
                }
            }
            if (plates.Count <= 1) return plates;
            var normals = new Dictionary<MeshRenderer, Vector3>();
            for (int i = 0; i < plates.Count; i++) normals[plates[i]] = OutwardNormal(plates[i]);
            plates.Sort((a, b) => {
                var left = normals[a];
                var right = normals[b];
                int order = Math.Round(right.z, 3).CompareTo(Math.Round(left.z, 3));
                if (order != 0) return order;
                order = Math.Round(right.x, 3).CompareTo(Math.Round(left.x, 3));
                if (order != 0) return order;
                return Math.Round(right.y, 3).CompareTo(Math.Round(left.y, 3));
            });
            return plates;
        }

        static Vector3 OutwardNormal(MeshRenderer renderer) {
            var filter = renderer.GetComponent<MeshFilter>();
            if (filter == null || filter.sharedMesh == null) return Vector3.zero;
            var normals = filter.sharedMesh.normals;
            if (normals == null || normals.Length == 0) return Vector3.zero;
            var sum = Vector3.zero;
            for (int i = 0; i < normals.Length; i++) sum += normals[i];
            return sum.sqrMagnitude < 1e-10f ? Vector3.zero : renderer.transform.TransformDirection(sum.normalized);
        }

        /// <summary>Remove bound line-map faces and surfaces for retired or rebound modules.</summary>
        public static void Unbind(StationDisplayArtwork.Scope scope, HashSet<string> moduleIds) {
            if (scope == null || moduleIds == null || moduleIds.Count == 0) return;
            if (!byScope.TryGetValue(scope, out var list)) return;
            for (int i = list.Count - 1; i >= 0; i--) {
                var face = list[i];
                if (face == null || (!string.IsNullOrEmpty(face.ModuleId) && moduleIds.Contains(face.ModuleId))) {
                    if (face?.Surface != null) scope.Surfaces.Remove(face.Surface);
                    list.RemoveAt(i);
                }
            }
        }

        static void UnbindKeepingPlates(StationDisplayArtwork.Scope scope, string moduleId, List<MeshRenderer> keepPlates) {
            if (scope == null || string.IsNullOrEmpty(moduleId)) return;
            if (!byScope.TryGetValue(scope, out var list)) return;
            for (int i = list.Count - 1; i >= 0; i--) {
                var face = list[i];
                if (face == null || !string.Equals(face.ModuleId, moduleId, StringComparison.Ordinal)) continue;
                if (face.Surface != null && (keepPlates == null || !keepPlates.Contains(face.Surface.Renderer))) {
                    scope.Surfaces.Remove(face.Surface);
                }
                list.RemoveAt(i);
            }
        }

        internal static void ReleaseScope(StationDisplayArtwork.Scope scope) {
            if (scope != null) byScope.Remove(scope);
        }

        /// <summary>
        /// A locale switch does not change a supplied city poster — the map is the network's own
        /// artwork, not a printed caption — so this only drops the memoised lookups so a later
        /// build (or a station switch) re-resolves from the committed city.
        /// </summary>
        public static void ResetLocale() {
            loaded.Clear();
            absent.Clear();
        }

        /// <summary>Drop the loaded-poster cache (a test, or a station switch).</summary>
        public static void Reset() {
            loaded.Clear();
            absent.Clear();
            byScope.Clear();
        }
    }
}
