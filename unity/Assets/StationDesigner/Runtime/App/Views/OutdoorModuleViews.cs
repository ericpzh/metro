using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>How the host placed the module's parent transform before calling the builder.</summary>
    public enum OutdoorPlacement {
        /// <summary>The parent already carries the module's world position and saved quarter turn.</summary>
        ParentPlaced = 0,
        /// <summary>The parent carries the world position only; the builder applies the saved quarter turn.</summary>
        PositionOnly = 1,
    }

    /// <summary>Which saved fact chose the panel's plan axis.</summary>
    public enum OutdoorYawSource {
        /// <summary>The saved `rot` quarter turn (an isolated panel, a tree, or a junction axis choice).</summary>
        SavedRotation = 0,
        /// <summary>The connected fence neighbours, exactly as `sim/fences.ts` `fenceArms` reads them.</summary>
        ArmAxis = 1,
    }

    /// <summary>
    /// The same-level sides of a fence cell that hold something a panel may meet
    /// (`FenceNeighbours` in `game/src/sim/fences.ts`). Set <see cref="Known"/> only
    /// when the host has an authoritative connection index; otherwise the builder
    /// falls back to the saved quarter turn and reports it as a diagnostic.
    /// </summary>
    public struct OutdoorNeighbours {
        public bool Known;
        public bool East, West, North, South;
        /// <summary>
        /// Extra arm reach past ±0.5 m to seal against an inset neighbour (gate machine cabinet or
        /// doorless gate interior barrier). Zero for fence-to-fence and for escalator, walkway, and
        /// stair landings (which provide an integral steel receiver pillar flush at the cell boundary).
        /// </summary>
        public float SealEast, SealWest, SealNorth, SealSouth;
        /// <summary>
        /// True when that side abuts an escalator, walkway, or stair landing's integral steel pillar
        /// at ±0.5 m, so the fence's glass and clamps bolt flush to the cell edge.
        /// </summary>
        public bool PillarEast, PillarWest, PillarNorth, PillarSouth;
        public StationFenceConnections.RailSides StairRails;
        /// <summary>
        /// True when a ground sound barrier (`sound-barrier`, `sound-barrier-half`, `bridge-railing`)
        /// has an open local `-x` (start) or `+x` (end) edge requiring a vertical capping beam.
        /// </summary>
        public bool CapStart, CapEnd;
        /// <summary>Cross-angle half-span links to adjacent fences or gate machine faces on a different axis.</summary>
        public StationAngledFenceLink[] ExtraLinks;

        public int SameAxisDegree => (East ? 1 : 0) + (West ? 1 : 0) + (North ? 1 : 0) + (South ? 1 : 0);
        public int ExtraLinkCount => ExtraLinks != null ? ExtraLinks.Length : 0;
        public int Degree => SameAxisDegree + ExtraLinkCount;
        public bool HasExtraLinks => ExtraLinkCount > 0;
        public bool HasSeal => SealEast > 1e-4f || SealWest > 1e-4f || SealNorth > 1e-4f || SealSouth > 1e-4f;
        public bool HasPillar => PillarEast || PillarWest || PillarNorth || PillarSouth;
        public bool HasBarrierCaps => CapStart || CapEnd;
    }

    /// <summary>
    /// One saved outdoor module as the host hands it to the builder. Plain data: no
    /// document type is referenced and no coordinate is converted here. The host
    /// resolves the key through `ModuleViews.Resolve` / `RuntimeCatalogue`, places
    /// the parent transform with the shared conversion, and passes the resolved
    /// prefab; the builder validates the pair before instantiating.
    /// </summary>
    public struct OutdoorModuleRequest {
        public string ModuleId;
        public string Type;
        /// <summary>The key `ModuleViews.Resolve` returned for this record.</summary>
        public string ViewKey;
        /// <summary>`cfg.variant`, or the empty string when the record stores none.</summary>
        public string Variant;
        /// <summary>`cfg.mount`, when the record stores one.</summary>
        public string Mount;
        /// <summary>Raw `cfg` JSON, kept for provenance only; the builder never re-parses it.</summary>
        public string ConfigJson;
        /// <summary>Raw saved dimensions JSON, kept for provenance only.</summary>
        public string DimensionsJson;
        public int X, Y, Z;
        /// <summary>Saved counter-clockwise quarter turns (document convention).</summary>
        public int Rotation;
        /// <summary>Optional fine build orientation angle in degrees `[0, 89]`.</summary>
        public int Axis;
        public int Width, Depth;
        /// <summary>The catalogue entry's prefab, resolved by the host.</summary>
        public GameObject Prefab;
        /// <summary>The catalogue, so the builder can resolve a missing prefab and validate the key.</summary>
        public RuntimeCatalogue Catalogue;
        public OutdoorPlacement Placement;
        public OutdoorNeighbours Neighbours;
    }

    /// <summary>
    /// What the builder did for one module: the instance, the renderers, the stable
    /// module ID and the diagnostics a report or a verifier reads. A failed build
    /// always leaves <see cref="Instance"/> null and a non-empty
    /// <see cref="Diagnostic"/>; it never creates stand-in geometry.
    /// </summary>
    public sealed class OutdoorModuleView {
        public string ModuleId = "";
        public string Type = "";
        public string ViewKey = "";
        public string Variant = "";
        public string PrefabPath = "";
        /// <summary>Empty on a clean build; a stable `code:detail` list of caveats otherwise.</summary>
        public string Diagnostic = "";
        public GameObject Instance;
        public Renderer[] Renderers = Array.Empty<Renderer>();
        public int TriangleCount;
        public Bounds Bounds;
        /// <summary>False for both families: the source has no fence or tree motion channel.</summary>
        public bool Animated;
        public OutdoorYawSource YawSource;
        /// <summary>The absolute plan yaw chosen for the prefab, in Unity degrees.</summary>
        public float Yaw;
        /// <summary>
        /// True when the one-metre prefab panel covers exactly the span
        /// `sim/fences.ts` derives for the cell. False for a junction whose two arms
        /// cannot be represented by the single promoted panel.
        /// </summary>
        public bool PanelExtentMatchesSource;
        /// <summary>Connected sides read from <see cref="OutdoorModuleRequest.Neighbours"/>, or -1 when unknown.</summary>
        public int NeighbourDegree = -1;
        /// <summary>
        /// How many computed arms a junction was composed from (`fence-arms-composed:<n>`), or 0
        /// when the promoted panel was drawn instead. RCA 15 §4.
        /// </summary>
        public int ComposedArms;

        public bool Built => Instance != null;
    }

    /// <summary>The four arms a fence cell draws, in cell-centre metres (`sim/fences.ts`).</summary>
    public struct OutdoorFenceArms {
        public float X0, X1, Y0, Y1;
        public bool CapEast, CapWest, CapNorth, CapSouth;
        public float PostEast, PostWest, PostNorth, PostSouth;

        public float XSpan => X1 - X0;
        public float YSpan => Y1 - Y0;
        public bool RunsAlongX => XSpan > 1e-6f;
        public bool RunsAlongY => YSpan > 1e-6f;
    }

    /// <summary>
    /// Runtime views for the two outdoor families, Zoo's 86 trees and 213 fences
    /// (`game/src/render/models/pieces/TreeModel.ts`, `FenceModel.ts`,
    /// `BlueSteelFence.ts`, `NoiseBarrierModel.ts`).
    ///
    /// Both families are instantiated from the promoted prefab the runtime
    /// catalogue carries for the resolved key: `tree`, `fence` (glass),
    /// `fence-iron`, `fence-steel-blue`, `fence-gate`, `noise-barrier`,
    /// `noise-barrier-half`, `noise-barrier-railing`. Trees have one promoted
    /// species (the street ash, full detail) because the source selects only a
    /// renderer LOD, which the export dropped; a saved tree config never chooses
    /// another species and is reported if it names one. Fences choose their
    /// prefab from `cfg.variant` exactly as `FenceModel.build` and
    /// `createModule` do.
    ///
    /// **No batching.** Every module keeps its own prefab instance, keyed by its
    /// stable module ID through the caller's view map, so picking, replace/remove
    /// and per-module visibility stay exact. The families are 299 Zoo views; a
    /// batch would have to re-create transforms, material slots and bounds and
    /// would lose the module→instance mapping the host uses. Neither family has a
    /// moving part (`unity/plan/motion-inventory.md` names no fence or tree
    /// channel): a fence gate is a fixed one-metre panel with hinge barrels and no
    /// scene system drives it, so nothing here may be folded into a moving batch.
    /// B3 owns the opening leaves that do move (fare gates, PSD, doors).
    ///
    /// **Fence composition.** The promoted fence prefab is the isolated one-metre
    /// panel that `sim/fences.ts` builds with no neighbours; it caps both ends and
    /// carries its own centre post. A run, an end and a junction are runtime
    /// composition in the source, and a single merged prefab cannot drop a cap or
    /// add a second arm. The builder therefore orients the panel from the
    /// neighbour-derived arm axis (not blindly from `rot`, which the source ignores
    /// for connected cells) and reports a junction whose two arms are missing. The
    /// measured gap over Zoo is in `unity/plan/11-evidence/B1.md`; closing it needs
    /// a re-export that names the cap posts/arms or an arm-composed builder.
    ///
    /// The builder never converts a document point: the host supplies the parent,
    /// already placed with `ModulePlacement`/`StationCoordinates`.
    /// </summary>
    public static class OutdoorModuleViews {
        public const string TreeKey = "tree";
        public const string GlassFenceKey = "fence";

        /// <summary>
        /// False: the source animates neither a tree nor a fence. A fence gate
        /// (`cfg.variant == "gate"`) is drawn closed by `FenceModel.build` and no
        /// scene system touches it (the moving station leaves are the fare gate,
        /// the platform screen, the swing door and the cubicle in
        /// `motion-inventory.md` §2–§4, which B3 owns). If the source ever gains a
        /// fence-gate leaf channel, add a per-module `SetOpen(float)` state keyed by
        /// module ID here — never a global boolean — and have B3 publish it.
        /// </summary>
        public const bool SourceHasMotion = false;

        /// <summary>The built-in meshes `GameObject.CreatePrimitive` hands out; a placeholder tells them apart.</summary>
        static readonly HashSet<string> BuiltinMeshes = new HashSet<string>(StringComparer.Ordinal) {
            "Cube", "Sphere", "Capsule", "Cylinder", "Quad", "Plane",
        };

        /// <summary>True for the saved types this builder owns; the host dispatches these before any batched path.</summary>
        public static bool Owns(string type) =>
            string.Equals(type, "tree", StringComparison.Ordinal) || string.Equals(type, "fence", StringComparison.Ordinal);

        /// <summary>
        /// The catalogue key the saved variant selects, from
        /// `game/src/sim/types.ts` `fence.cfg.variant` and
        /// `game/src/build/model/Equipment.ts`. Returns null for a non-outdoor type.
        /// The palette aliases `ModuleViews` writes (`noise-barrier*`) are accepted
        /// so a host that forwards a palette id does not report a false mismatch.
        /// </summary>
        public static bool IsKnownTreeVariant(string variant) {
            switch (variant ?? "") {
                case "":
                case "ash":
                case "ash-tall":
                case "oak":
                case "camphor":
                case "aspen":
                case "pine":
                case "blossom":
                case "maple":
                case "bush":
                    return true;
                default:
                    return false;
            }
        }

        public static string ExpectedKey(string type, string variant) {
            if (string.Equals(type, TreeKey, StringComparison.Ordinal)) {
                var v = variant ?? "";
                if (v.Length == 0 || v == "ash" || !IsKnownTreeVariant(v)) return TreeKey;
                return "tree-" + v;
            }
            if (!string.Equals(type, "fence", StringComparison.Ordinal)) return null;
            switch (variant ?? "") {
                case "gate": return "fence-gate";
                case "iron": return "fence-iron";
                case "road-hoop":
                case "street-picket": return "fence-" + variant;
                case "steel-blue": return "fence-steel-blue";
                case "bridge-railing": return "noise-barrier-railing";
                case "sound-barrier": return "noise-barrier";
                case "sound-barrier-half": return "noise-barrier-half";
                case "noise-barrier": return "noise-barrier";
                case "noise-barrier-half": return "noise-barrier-half";
                case "noise-barrier-railing": return "noise-barrier-railing";
                // `glass` and every unknown value draw the glass panel in FenceModel.
                default: return GlassFenceKey;
            }
        }

        /// <summary>
        /// A port of `fenceArms` (`game/src/sim/fences.ts:140`): a lone panel caps
        /// both ends of its `rot` axis, a run end caps the far edge, and a junction
        /// only draws toward its neighbours.
        /// </summary>
        public static OutdoorFenceArms FenceArms(int rotation, OutdoorNeighbours neighbours) {
            bool rotEven = NormTurn(rotation) % 2 == 0;
            int sameAxisDegree = neighbours.SameAxisDegree;
            int extraDegree = neighbours.ExtraLinkCount;
            int degree = sameAxisDegree + extraDegree;
            bool capEast = false, capWest = false, capNorth = false, capSouth = false;
            if (degree == 0) {
                if (rotEven) capEast = capWest = true;
                else capNorth = capSouth = true;
            } else if (sameAxisDegree == 1 && extraDegree == 0) {
                if (neighbours.East) capWest = true;
                else if (neighbours.West) capEast = true;
                else if (neighbours.North) capSouth = true;
                else if (neighbours.South) capNorth = true;
            } else if (sameAxisDegree == 0 && extraDegree == 1) {
                float a = neighbours.ExtraLinks[0].AngleRad;
                if (rotEven) {
                    if (Mathf.Cos(a) >= 0f) capWest = true;
                    else capEast = true;
                } else {
                    if (Mathf.Sin(a) >= 0f) capSouth = true;
                    else capNorth = true;
                }
            }
            // Match the web landing join: leave 5 mm past the 70 mm balustrade face.
            const float railReach = .5f - .07f - .005f;
            const float railPost = railReach - .055f;
            var rails = neighbours.StairRails;
            bool east = (rails & StationFenceConnections.RailSides.East) != 0;
            bool west = (rails & StationFenceConnections.RailSides.West) != 0;
            bool north = (rails & StationFenceConnections.RailSides.North) != 0;
            bool south = (rails & StationFenceConnections.RailSides.South) != 0;
            return new OutdoorFenceArms {
                X0 = neighbours.West || capWest ? (west ? -railReach : -.5f) : 0f,
                X1 = neighbours.East || capEast ? (east ? railReach : .5f) : 0f,
                Y0 = neighbours.South || capSouth ? (south ? -railReach : -.5f) : 0f,
                Y1 = neighbours.North || capNorth ? (north ? railReach : .5f) : 0f,
                CapEast = capEast, CapWest = capWest, CapNorth = capNorth, CapSouth = capSouth,
                PostEast = east ? railPost : .46f, PostWest = west ? -railPost : -.46f,
                PostNorth = north ? railPost : .46f, PostSouth = south ? -railPost : -.46f,
            };
        }

        /// <summary>
        /// Connectivity for a fence cell from the document's own modules: the four `connects`
        /// questions `FenceModel.build` asks, answered by the document-level
        /// <see cref="StationFenceConnections"/> port of `fenceConnectionIndex`
        /// (`game/src/sim/fences.ts`, RCA 15 §4).
        ///
        /// The index covers **fences**, a rail **landing** (a stair's full-width band, an
        /// escalator's or walkway's own landings) and a fare **gate's machine face**
        /// (`gateSolidFaces`), which is the face a run butts into; the lane side stays a doorway
        /// the run ends at. The index is cached per module list, so calling this per fence costs
        /// four lookups rather than a station scan.
        /// </summary>
        public static OutdoorNeighbours Neighbours(ModuleFacts module, IReadOnlyList<ModuleFacts> station) =>
            Neighbours(module, station == null ? StationFenceConnections.Empty : StationFenceConnections.For(station));

        /// <summary>True for the noise-barrier variants, which keep their saved orientation and prefab.</summary>
        public static bool IsNoiseBarrier(string variant, string viewKey = null) {
            switch (variant ?? "") {
                case "bridge-railing":
                case "sound-barrier":
                case "sound-barrier-half":
                case "noise-barrier":
                case "noise-barrier-half":
                case "noise-barrier-railing":
                    return true;
            }
            return !string.IsNullOrEmpty(viewKey) && viewKey.StartsWith("noise-barrier", StringComparison.Ordinal);
        }

        /// <summary>The same question against an index the caller already built once for the document.</summary>
        public static OutdoorNeighbours Neighbours(ModuleFacts module, StationFenceConnections index) {
            var neighbours = new OutdoorNeighbours { Known = false };
            if (module == null || index == null) return neighbours;
            neighbours.Known = true;
            if (!string.Equals(module.Type, "fence", StringComparison.Ordinal)) return neighbours;
            if (IsNoiseBarrier(module.Config.Text("variant"))) {
                index.NoiseBarrierCaps(module, out neighbours.CapStart, out neighbours.CapEnd);
                return neighbours;
            }
            index.Sides(module, out neighbours.East, out neighbours.West, out neighbours.North, out neighbours.South);
            index.SealExtensions(module, out neighbours.SealEast, out neighbours.SealWest, out neighbours.SealNorth, out neighbours.SealSouth);
            index.PillarSides(module, out neighbours.PillarEast, out neighbours.PillarWest, out neighbours.PillarNorth, out neighbours.PillarSouth);
            neighbours.StairRails = index.StairRailsAt(module.X, module.Y, module.Z);
            neighbours.ExtraLinks = index.CrossAngleLinks(module, module.Id);
            return neighbours;
        }

        /// <summary>
        /// Resolve the exact world-space pose of a straight prefab outdoor module (isolated fence
        /// panel, noise barrier, or tree) without instantiating its prefab. Returns false for
        /// connected fences that compose continuous/sealed arms so the caller uses <see cref="TryBuild"/>.
        /// </summary>
        public static bool TryResolveStaticPose(
            ModuleFacts module,
            RuntimeCatalogue.Entry entry,
            OutdoorNeighbours neighbours,
            out Vector3 worldPos,
            out Quaternion worldRot,
            out Vector3 worldScale,
            float lift = 0f) {
            worldPos = default;
            worldRot = Quaternion.identity;
            worldScale = Vector3.one;
            if (module == null || entry == null || entry.prefab == null || !Owns(module.Type)) return false;
            if (entry.kind != "prefab" && entry.kind != "live") return false;
            var req = new OutdoorModuleRequest {
                ModuleId = module.Id,
                Type = module.Type,
                ViewKey = entry.key ?? "",
                Variant = module.Config.Text("variant"),
                Rotation = module.Rotation,
                Axis = module.Axis,
                Neighbours = neighbours,
            };
            float yaw = SelectedYaw(req, out _, out _, out bool composeArms, out _);
            if (composeArms) return false;
            if (IsNoiseBarrier(req.Variant, req.ViewKey) && req.Neighbours.Known && req.Neighbours.HasBarrierCaps) return false;
            worldPos = ModulePlacement.Position(module, entry);
            worldPos.y += lift;
            var holderRot = ModulePlacement.Rotation(module);
            var offset = Quaternion.Euler(0f, Mathf.DeltaAngle(ModulePlacement.Yaw(module.Rotation), yaw), 0f);
            worldRot = holderRot * entry.prefab.transform.localRotation * offset;
            worldScale = entry.prefab.transform.localScale;
            return true;
        }

        /// <summary>Build one module; returns the report with <see cref="OutdoorModuleView.Instance"/> null on failure.</summary>
        public static bool TryBuild(OutdoorModuleRequest request, Transform parent, out OutdoorModuleView view) =>
            TryBuild(request, parent, null, out view);

        /// <summary>
        /// Build every tree and fence record of a station under `parent`, in document
        /// order, and report the outcome per module. This is the whole-family entry a
        /// host renderer needs: it resolves through `ModuleViews.Resolve`, places the
        /// per-module pivot with the shared conversion, instantiates the prefab and
        /// hands back the built view (for the host's module-ID/pick registration) or
        /// the failure diagnostic. Nothing is drawn for a failure. Returns the number
        /// of instances built. The caller owns `parent`; failed holders are destroyed.
        /// </summary>
        public static int BuildAll(IReadOnlyList<ModuleFacts> station, RuntimeCatalogue catalogue, Transform parent,
            Action<ModuleFacts, OutdoorModuleView> built, Action<ModuleFacts, string> unresolved = null) {
            if (station == null || parent == null) return 0;
            // RCA 15 §4: one connection index for the whole document, built once here and shared
            // by every fence in the pass (it answers fences, gate machine faces and rail landings).
            var connections = StationFenceConnections.For(station);
            var surfaceLift = StationOutdoorSurfaceLift.ForFacts(station);
            int count = 0;
            for (int i = 0; i < station.Count; i++) {
                var module = station[i];
                if (module == null || !Owns(module.Type)) continue;
                if (catalogue == null) {
                    unresolved?.Invoke(module, "unresolved:no-prefab:" + module.Type);
                    continue;
                }
                var visual = ModuleViews.Resolve(module, station, catalogue);
                if (!visual.HasModel) {
                    unresolved?.Invoke(module, "unresolved:" + (visual.Detail.Length > 0 ? visual.Detail : "no-view"));
                    continue;
                }
                if (!catalogue.TryGet(visual.Key, out var entry) || entry.prefab == null) {
                    unresolved?.Invoke(module, "unresolved:no-prefab:" + visual.Key);
                    continue;
                }
                var holder = new GameObject(string.IsNullOrEmpty(module.Id) ? "outdoor pivot" : module.Id + " pivot").transform;
                holder.SetParent(parent, false);
                var pos = ModulePlacement.Position(module, entry);
                pos.y += surfaceLift.LiftOf(module);
                holder.SetPositionAndRotation(pos, ModulePlacement.Rotation(module));
                var request = new OutdoorModuleRequest {
                    ModuleId = module.Id,
                    Type = module.Type,
                    ViewKey = visual.Key,
                    Variant = module.Config.Text("variant"),
                    Mount = module.Config.Text("mount"),
                    ConfigJson = "",
                    DimensionsJson = module.Width + "x" + module.Depth,
                    X = module.X, Y = module.Y, Z = module.Z,
                    Rotation = module.Rotation,
                    Axis = module.Axis,
                    Width = module.Width, Depth = module.Depth,
                    Prefab = entry.prefab,
                    Catalogue = catalogue,
                    Placement = OutdoorPlacement.ParentPlaced,
                    Neighbours = Neighbours(module, connections),
                };
                if (!TryBuild(request, holder, null, out var view)) {
                    unresolved?.Invoke(module, view.Diagnostic);
                    Discard(holder.gameObject);
                    continue;
                }
                count++;
                built?.Invoke(module, view);
            }
            return count;
        }

        /// <summary>
        /// Instantiate the resolved prefab under `parent`. Returns true only when a
        /// model instance exists; a false return creates nothing and names the
        /// reason in <see cref="OutdoorModuleView.Diagnostic"/>, so the caller can
        /// publish an explicit unresolved diagnostic instead of drawing a box.
        /// </summary>
        public static bool TryBuild(OutdoorModuleRequest request, Transform parent, List<Renderer> outRenderers,
            out OutdoorModuleView view) {
            view = new OutdoorModuleView {
                ModuleId = request.ModuleId ?? "",
                Type = request.Type ?? "",
                ViewKey = request.ViewKey ?? "",
                Variant = request.Variant ?? "",
            };
            if (parent == null) return Fail(view, "no-parent");
            if (!Owns(request.Type)) return Fail(view, "unsupported-type:" + (request.Type ?? ""));
            if (string.IsNullOrEmpty(request.ViewKey)) return Fail(view, "no-key");

            RuntimeCatalogue.Entry entry = null;
            bool hasEntry = request.Catalogue != null && request.Catalogue.TryGet(request.ViewKey, out entry);
            if (hasEntry) {
                view.PrefabPath = entry.prefabPath ?? "";
                if (entry.kind != "prefab" && entry.kind != "live")
                    return Fail(view, "not-a-prefab-key:" + request.ViewKey + ":" + (entry.kind ?? ""));
            }
            var prefab = request.Prefab;
            if (prefab == null) {
                if (!hasEntry || entry.prefab == null) return Fail(view, "no-prefab:" + request.ViewKey);
                prefab = entry.prefab;
            } else if (hasEntry && entry.prefab != null && entry.prefab != prefab) {
                // A valid key must use the catalogue's prefab; anything else would be a
                // silent variant substitution (the failure the negative test pins).
                return Fail(view, "prefab-key-mismatch:" + request.ViewKey);
            }

            var caveats = new List<string>();
            var expected = ExpectedKey(request.Type, request.Variant);
            if (!string.IsNullOrEmpty(expected) && expected != request.ViewKey) {
                caveats.Add("variant-key-mismatch:" + DescribeVariant(request.Variant) + "->" + expected + "!=" + request.ViewKey);
            }
            if (string.Equals(request.Type, TreeKey, StringComparison.Ordinal) &&
                !string.IsNullOrEmpty(request.Variant) &&
                !IsKnownTreeVariant(request.Variant)) {
                caveats.Add("tree-variant-ignored:" + request.Variant + " (unknown species; falling back to street ash)");
            }
            var mount = request.Mount ?? "";
            if (mount.Length > 0 && !string.Equals(mount, "floor", StringComparison.Ordinal)) {
                caveats.Add("mount-not-applied:" + mount);
            }
            int width = Math.Max(1, request.Width), depth = Math.Max(1, request.Depth);
            if (width != 1 || depth != 1) caveats.Add("dimensions-not-scaled:" + width + "x" + depth);

            float yaw = SelectedYaw(request, out var yawSource, out bool panelExtent, out bool composeArms, out var armCaveat);
            if (!string.IsNullOrEmpty(armCaveat)) caveats.Add(armCaveat);

            Quaternion offset;
            if (request.Placement == OutdoorPlacement.ParentPlaced) {
                // The parent already carries the saved quarter turn (and optional fine axis);
                // only the delta the neighbour rule adds is applied here.
                offset = Quaternion.Euler(0f, Mathf.DeltaAngle(ModulePlacement.Yaw(request.Rotation), yaw), 0f);
            } else {
                offset = Quaternion.Euler(0f, yaw - request.Axis, 0f);
            }

            var instance = UnityEngine.Object.Instantiate(prefab, parent, false);
            instance.name = string.IsNullOrEmpty(request.ModuleId) ? prefab.name : request.ModuleId;
            var transform = instance.transform;
            // Preserve any authored root pose and add the module transform the builder owns.
            var authored = transform.localRotation;
            transform.localPosition = Vector3.zero;
            transform.localRotation = authored * offset;

            var renderers = instance.GetComponentsInChildren<Renderer>(true);
            var filters = instance.GetComponentsInChildren<MeshFilter>(true);
            bool anyMesh = false, onlyPrimitives = filters.Length > 0;
            foreach (var filter in filters) {
                var mesh = filter.sharedMesh;
                if (!mesh) continue;
                anyMesh = true;
                if (!BuiltinMeshes.Contains(mesh.name)) onlyPrimitives = false;
            }
            if (!anyMesh || renderers.Length == 0 || onlyPrimitives) {
                Discard(instance);
                return Fail(view, onlyPrimitives ? "primitive-placeholder:" + request.ViewKey : "prefab-has-no-meshes:" + request.ViewKey);
            }

            // Compose connected fences (1-axis runs/ends AND 2-axis L/T/+ junctions) directly from
            // `FenceArms` + neighbor seal extensions so connected ends drop duplicate end posts and
            // seal flush into adjacent escalators, walkways, stairs, and fare gates.
            if (composeArms) {
                if (TryComposeFenceArms(request, instance, out var composed, out var composedRenderers, out var count, out var failure)) {
                    Discard(instance);
                    instance = composed;
                    transform = instance.transform;
                    transform.localPosition = Vector3.zero;
                    // Composed arms are authored in the tile's axis-aligned cell frame (x = axis-east, z = axis-north),
                    // so cancel only the saved quarter turn on the holder while preserving any fine axis rotation.
                    transform.localRotation = request.Placement == OutdoorPlacement.ParentPlaced
                        ? Quaternion.Euler(0f, -ModulePlacement.Yaw(request.Rotation), 0f)
                        : Quaternion.Euler(0f, -request.Axis, 0f);
                    renderers = composedRenderers;
                    view.ComposedArms = count;
                    panelExtent = true;
                    caveats.Add("fence-arms-composed:" + count + "arms");
                } else {
                    caveats.Add(failure);
                }
            } else if (IsNoiseBarrier(request.Variant, request.ViewKey) && request.Neighbours.Known && request.Neighbours.HasBarrierCaps) {
                if (TryComposeNoiseBarrier(request, instance, out var composed, out var composedRenderers, out var failure)) {
                    Discard(instance);
                    instance = composed;
                    transform = instance.transform;
                    transform.localPosition = Vector3.zero;
                    // Composed noise barriers are authored in the barrier's own local (along, up, across)
                    // frame, matching the holder's saved rotation.
                    transform.localRotation = request.Placement == OutdoorPlacement.ParentPlaced
                        ? Quaternion.identity
                        : Quaternion.Euler(0f, yaw - request.Axis, 0f);
                    renderers = composedRenderers;
                    panelExtent = true;
                } else {
                    caveats.Add(failure);
                }
            }

            StationCommonMaterials.UpgradePrefabHierarchy(instance, prefab.name);

            int triangles = 0;
            foreach (var filter in instance.GetComponentsInChildren<MeshFilter>(true)) {
                var mesh = filter.sharedMesh;
                if (!mesh) continue;
                triangles += MeshTriangles(mesh);
            }

            view.Instance = instance;
            view.Renderers = renderers;
            view.TriangleCount = triangles;
            view.Bounds = WorldBounds(renderers, transform.position);
            view.Animated = false;
            view.Yaw = yaw;
            view.YawSource = yawSource;
            view.PanelExtentMatchesSource = panelExtent;
            view.NeighbourDegree = string.Equals(request.Type, "fence", StringComparison.Ordinal) && request.Neighbours.Known
                ? request.Neighbours.Degree : -1;
            view.Diagnostic = caveats.Count == 0 ? "" : string.Join("; ", caveats);
            if (outRenderers != null) {
                foreach (var renderer in renderers) outRenderers.Add(renderer);
            }
            return true;
        }

        static bool Fail(OutdoorModuleView view, string reason) {
            view.Diagnostic = "unresolved:" + reason;
            return false;
        }

        /// <summary>
        /// Compose the arms `FenceArms` computes for any connected fence (straight run, run end,
        /// or L/T/+ junction) across `glass`, `iron`, `gate`, and `steel-blue`, extending any arm
        /// that meets an inset balustrade/rail/barrier so the joint is physically sealed.
        /// </summary>
        static bool TryComposeFenceArms(OutdoorModuleRequest request, GameObject panel, out GameObject composed,
            out Renderer[] renderers, out int armCount, out string failure) {
            composed = null;
            renderers = null;
            armCount = 0;
            failure = "";
            var variant = string.IsNullOrEmpty(request.Variant) ? "glass" : request.Variant;
            if (variant != "glass" && variant != "iron" && variant != "gate" && variant != "steel-blue" && !IsRoadsideFence(variant)) {
                failure = "fence-arms-uncomposed:variant:" + variant;
                return false;
            }
            if (!OpeningModuleViews.MeshBoundsIn(panel.transform, panel.transform, out var bounds)) {
                failure = "fence-arms-unmeasured:no-bounds";
                return false;
            }
            var size = bounds.size;
            float expectedHeight = variant == "steel-blue" ? 2f : 1f;
            float maxThickness = variant == "iron" ? 0.45f : 0.3f;
            if (Mathf.Abs(size.x - 1f) > .08f || Mathf.Abs(size.y - expectedHeight) > .15f || size.z > maxThickness) {
                failure = "fence-arms-unmeasured:" + Size(size.x) + "x" + Size(size.y) + "x" + Size(size.z);
                return false;
            }
            Material steel = null, glass = null, darkSteel = null, blueSteel = null;
            if (variant == "glass" || variant == "gate") {
                if (!TryExtractFenceMaterials(panel, out steel, out glass)) {
                    failure = "fence-arms-unmaterialised:" + (steel == null ? "steel" : "") + (glass == null ? (steel == null ? "+glass" : "glass") : "");
                    return false;
                }
                if (variant == "gate") {
                    darkSteel = ExtractNamedMaterial(panel, "darkSteel") ?? steel;
                }
            } else if (variant == "iron") {
                steel = ExtractNamedMaterial(panel, "steel") ?? FirstMaterial(panel);
                if (steel == null) { failure = "fence-arms-unmaterialised:steel"; return false; }
            } else if (variant == "steel-blue") {
                blueSteel = FirstMaterial(panel);
                if (blueSteel == null) { failure = "fence-arms-unmaterialised:steel-blue"; return false; }
            } else if (IsRoadsideFence(variant)) {
                steel = ExtractNamedMaterial(panel, variant == "road-hoop" ? "roadHoopSteel" : "streetPicketSteel");
                darkSteel = variant == "road-hoop" ? ExtractNamedMaterial(panel, "roadHoopFoot") : steel;
                if (steel == null || darkSteel == null) { failure = "fence-arms-unmaterialised:" + variant; return false; }
            }

            var root = BuildComposedFenceObject(
                string.IsNullOrEmpty(request.ModuleId) ? "fence arms" : request.ModuleId,
                variant, request.Rotation, request.Neighbours, panel.transform.parent,
                steel, glass, darkSteel, blueSteel, out armCount);
            if (root == null) {
                failure = "fence-arms-empty";
                return false;
            }
            composed = root;
            renderers = root.GetComponentsInChildren<Renderer>(true);
            return true;
        }

        /// <summary>
        /// Build a composed fence mesh tree for a live placement or drag preview using one shared
        /// ghost material (no prefab instantiation required when previewing).
        /// </summary>
        public static bool TryBuildFencePreview(string moduleId, string variant, int rotation,
            OutdoorNeighbours neighbours, Transform parent, Material ghostMaterial, out GameObject root) {
            root = null;
            if (parent == null || ghostMaterial == null) return false;
            var normalized = string.IsNullOrEmpty(variant) ? "glass" : variant;
            if (normalized != "glass" && normalized != "iron" && normalized != "gate" && normalized != "steel-blue" && !IsRoadsideFence(normalized)) {
                return false;
            }
            root = BuildComposedFenceObject(
                string.IsNullOrEmpty(moduleId) ? "ghost fence" : moduleId,
                normalized, rotation, neighbours, parent,
                ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, out _);
            return root != null;
        }

        /// <summary>
        /// Build a composed ground sound barrier / bridge railing with vertical end-cap beams for a
        /// live placement or drag preview using one shared ghost material.
        /// </summary>
        public static bool TryBuildNoiseBarrierPreview(string moduleId, string variant, OutdoorNeighbours neighbours,
            Transform parent, Material ghostMaterial, out GameObject root) {
            root = null;
            if (parent == null || ghostMaterial == null || !IsNoiseBarrier(variant)) return false;
            root = BuildComposedNoiseBarrierObject(
                string.IsNullOrEmpty(moduleId) ? "ghost barrier" : moduleId,
                variant, neighbours.CapStart, neighbours.CapEnd, parent,
                ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial);
            return root != null;
        }

        static bool TryComposeNoiseBarrier(OutdoorModuleRequest request, GameObject panel, out GameObject composed,
            out Renderer[] renderers, out string failure) {
            composed = null;
            renderers = null;
            failure = "";
            var variant = string.IsNullOrEmpty(request.Variant) ? request.ViewKey : request.Variant;
            if (!IsNoiseBarrier(variant, request.ViewKey)) {
                failure = "barrier-caps-uncomposed:variant:" + variant;
                return false;
            }
            var steel = ExtractNamedMaterial(panel, "steel") ?? FirstMaterial(panel);
            if (steel == null) {
                failure = "barrier-caps-unmaterialised:steel";
                return false;
            }
            var darkSteel = ExtractNamedMaterial(panel, "darkSteel") ?? steel;
            var black = ExtractNamedMaterial(panel, "black") ?? darkSteel;
            var white = ExtractNamedMaterial(panel, "white") ?? steel;
            var glass = ExtractNamedMaterial(panel, "glass");

            var root = BuildComposedNoiseBarrierObject(
                string.IsNullOrEmpty(request.ModuleId) ? "noise barrier" : request.ModuleId,
                variant, request.Neighbours.CapStart, request.Neighbours.CapEnd, panel.transform.parent,
                steel, darkSteel, black, white, glass);
            if (root == null) {
                failure = "barrier-caps-empty";
                return false;
            }
            composed = root;
            renderers = root.GetComponentsInChildren<Renderer>(true);
            return true;
        }

        static GameObject BuildComposedNoiseBarrierObject(string name, string variant, bool capStart, bool capEnd,
            Transform parent, Material steel, Material darkSteel, Material black, Material white, Material glass) {
            var root = new GameObject(name);
            root.transform.SetParent(parent, false);

            var steelVerts = new List<Vector3>(); var steelTris = new List<int>();
            var darkVerts = new List<Vector3>(); var darkTris = new List<int>();
            var blackVerts = new List<Vector3>(); var blackTris = new List<int>();
            var whiteVerts = new List<Vector3>(); var whiteTris = new List<int>();
            var glassVerts = new List<Vector3>(); var glassTris = new List<int>();

            void AddBox(List<Vector3> verts, List<int> tris, float along, float across, float up, float w, float d, float h) {
                if (w <= 1e-6f || d <= 1e-6f || h <= 1e-6f) return;
                BoxFaces.AppendAxisAligned(verts, tris, new Vector3(along, up, across), new Vector3(w, h, d));
            }

            bool isRailing = string.Equals(variant, "bridge-railing", StringComparison.Ordinal) ||
                             string.Equals(variant, "noise-barrier-railing", StringComparison.Ordinal);
            const float minX = -0.5f;
            const float maxX = 0.5f;

            if (isRailing) {
                const float postHalf = 0.04f;
                float railLo = capStart ? minX + postHalf * 2f : minX;
                float railHi = capEnd ? maxX - postHalf * 2f : maxX;
                float railW = railHi - railLo;
                float railCX = (railLo + railHi) * 0.5f;

                AddBox(steelVerts, steelTris, 0f, 0f, 1.25f, 1f, 0.08f, 0.08f);
                for (int side = -1; side <= 1; side += 2) {
                    AddBox(darkVerts, darkTris, 0f, side * 0.044f, 1.281f, 1f, 0.008f, 0.018f);
                    AddBox(blackVerts, blackTris, 0f, side * 0.0415f, 1.25f, 1f, 0.003f, 0.009f);
                }
                if (railW > 0.01f) {
                    AddBox(blackVerts, blackTris, railCX, 0f, 1.208f, railW, 0.062f, 0.004f);
                    AddBox(steelVerts, steelTris, railCX, 0f, 0.92f, railW, 0.044f, 0.044f);
                    AddBox(darkVerts, darkTris, railCX, 0f, 0.64f, railW, 0.040f, 0.036f);
                }
                for (float bx = -0.375f; bx < maxX; bx += 0.25f) {
                    if (bx - 0.016f < railLo - 1e-6f || bx + 0.016f > railHi + 1e-6f) continue;
                    AddBox(darkVerts, darkTris, bx, 0f, 0.934f, 0.022f, 0.022f, 0.552f);
                    AddBox(darkVerts, darkTris, bx, 0f, 0.92f, 0.032f, 0.052f, 0.022f);
                }

                void AddRailingPost(float x, int capDir) {
                    bool cap = capDir != 0;
                    float inset = cap ? 0.004f : 0f;
                    float postW = 0.08f - inset;
                    float postX = x - capDir * (inset * 0.5f);
                    AddBox(steelVerts, steelTris, postX, 0f, cap ? 0.88f : 0.9f, postW, 0.08f, cap ? 0.66f : 0.7f);
                    float bp0 = Mathf.Max(minX, x - 0.086f);
                    float bp1 = Mathf.Min(maxX, x + 0.086f);
                    AddBox(darkVerts, darkTris, (bp0 + bp1) * 0.5f, 0f, 0.560f, bp1 - bp0, 0.132f, 0.020f);
                    float col0 = Mathf.Max(minX, x - 0.052f);
                    float col1 = Mathf.Min(maxX, x + 0.052f);
                    AddBox(darkVerts, darkTris, (col0 + col1) * 0.5f, 0f, 0.590f, col1 - col0, 0.104f, 0.040f);
                    float blk0 = Mathf.Max(minX, x - 0.047f);
                    float blk1 = Mathf.Min(maxX, x + 0.047f);
                    AddBox(blackVerts, blackTris, (blk0 + blk1) * 0.5f, 0f, 0.613f, blk1 - blk0, 0.094f, 0.006f);
                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                        float bx = x + sxi * 0.064f;
                        if (bx < bp0 + 0.010f || bx > bp1 - 0.010f) continue;
                        for (int syi = -1; syi <= 1; syi += 2) {
                            AppendTube(steelVerts, steelTris,
                                new Vector3(bx, 0.570f, syi * 0.046f),
                                new Vector3(bx, 0.585f, syi * 0.046f), 0.007f, 6);
                        }
                    }
                    float cl0 = Mathf.Max(minX, x - 0.049f);
                    float cl1 = Mathf.Min(maxX, x + 0.049f);
                    float clW = cl1 - cl0;
                    float clCX = (cl0 + cl1) * 0.5f;
                    AddBox(darkVerts, darkTris, clCX, 0f, 0.92f, clW, 0.096f, 0.064f);
                    AddBox(darkVerts, darkTris, clCX, 0f, 0.64f, clW, 0.096f, 0.052f);
                    float sad0 = Mathf.Max(minX, x - 0.074f);
                    float sad1 = Mathf.Min(maxX, x + 0.074f);
                    AddBox(darkVerts, darkTris, (sad0 + sad1) * 0.5f, 0f, 1.198f, sad1 - sad0, 0.096f, 0.024f);
                }

                AddRailingPost(0f, 0);
                if (capStart) AddRailingPost(minX + postHalf, -1);
                if (capEnd) AddRailingPost(maxX - postHalf, 1);
            } else {
                const float baseZ = 0.5f;
                bool half = string.Equals(variant, "sound-barrier-half", StringComparison.Ordinal) ||
                            string.Equals(variant, "noise-barrier-half", StringComparison.Ordinal);
                float topZ = half ? 2.0f : 3.5f;
                float height = topZ - baseZ;
                float middle = baseZ + height * 2f / 3f;
                const float halfPost = 0.06f;
                const float railHeight = 0.08f;
                const float glazing = 0.003f;

                var cuts = new List<Vector2>(3);
                void AddBarrierPost(float x) {
                    cuts.Add(new Vector2(x - halfPost, x + halfPost));
                    AddBox(steelVerts, steelTris, x, 0f, baseZ + height * 0.5f, halfPost * 2f, halfPost * 2f, height);

                    float baseX0 = Mathf.Max(minX, x - 0.110f);
                    float baseX1 = Mathf.Min(maxX, x + 0.110f);
                    float baseW = baseX1 - baseX0;
                    float baseCX = (baseX0 + baseX1) * 0.5f;
                    for (int side = -1; side <= 1; side += 2) {
                        AddBox(darkVerts, darkTris, baseCX, side * 0.060f, baseZ + 0.012f, baseW, 0.026f, 0.024f);
                        for (int gxi = -1; gxi <= 1; gxi += 2) {
                            float gx = x + gxi * 0.048f;
                            if (gx - 0.007f >= minX && gx + 0.007f <= maxX)
                                AddBox(darkVerts, darkTris, gx, side * 0.066f, baseZ + 0.072f, 0.014f, 0.014f, 0.096f);
                        }
                        for (int bxi = -1; bxi <= 1; bxi += 2) {
                            float bx = x + bxi * 0.086f;
                            if (bx >= baseX0 + 0.012f && bx <= baseX1 - 0.012f)
                                AppendTube(steelVerts, steelTris,
                                    new Vector3(bx, baseZ + 0.024f, side * 0.060f),
                                    new Vector3(bx, baseZ + 0.040f, side * 0.060f), 0.0085f, 6);
                        }
                    }

                    float webZ0 = baseZ + 0.125f;
                    float webZ1 = topZ - 0.024f;
                    if (webZ1 > webZ0 + 0.10f) {
                        float webMid = (webZ0 + webZ1) * 0.5f;
                        float webH = webZ1 - webZ0;
                        float cleatX0 = Mathf.Max(minX, x - 0.062f);
                        float cleatX1 = Mathf.Min(maxX, x + 0.062f);
                        float cleatW = cleatX1 - cleatX0;
                        float cleatCX = (cleatX0 + cleatX1) * 0.5f;
                        for (int side = -1; side <= 1; side += 2) {
                            AddBox(blackVerts, blackTris, x, side * (halfPost + 0.0020f), webMid, 0.072f, 0.0040f, webH);
                            for (int fxi = -1; fxi <= 1; fxi += 2)
                                AddBox(darkVerts, darkTris, x + fxi * 0.048f, side * (halfPost + 0.0038f), webMid, 0.024f, 0.0076f, webH);
                            AddBox(darkVerts, darkTris, cleatCX, side * (halfPost + 0.005f), middle, cleatW, 0.010f, railHeight);
                            AddBox(darkVerts, darkTris, cleatCX, side * (halfPost + 0.005f), topZ - railHeight * 0.5f, cleatW, 0.010f, railHeight);
                        }
                    }

                    float colX0 = Mathf.Max(minX, x - halfPost - 0.010f);
                    float colX1 = Mathf.Min(maxX, x + halfPost + 0.010f);
                    float blkX0 = Mathf.Max(minX, x - halfPost - 0.006f);
                    float blkX1 = Mathf.Min(maxX, x + halfPost + 0.006f);
                    for (int side = -1; side <= 1; side += 2) {
                        AddBox(darkVerts, darkTris, (colX0 + colX1) * 0.5f, side * (halfPost + 0.005f), topZ - 0.010f, colX1 - colX0, 0.010f, 0.020f);
                        if (side < 0 ? x - halfPost - 0.010f >= minX - 1e-6f : x + halfPost + 0.010f <= maxX + 1e-6f)
                            AddBox(darkVerts, darkTris, x + side * (halfPost + 0.005f), 0f, topZ - 0.010f, 0.010f, halfPost * 2f, 0.020f);
                        AddBox(blackVerts, blackTris, (blkX0 + blkX1) * 0.5f, side * (halfPost + 0.003f), topZ - 0.023f, blkX1 - blkX0, 0.006f, 0.006f);
                        if (side < 0 ? x - halfPost - 0.006f >= minX - 1e-6f : x + halfPost + 0.006f <= maxX + 1e-6f)
                            AddBox(blackVerts, blackTris, x + side * (halfPost + 0.003f), 0f, topZ - 0.023f, 0.006f, halfPost * 2f, 0.006f);
                    }
                }

                AddBarrierPost(0f);
                if (capStart) AddBarrierPost(minX + halfPost);
                if (capEnd) AddBarrierPost(maxX - halfPost);

                cuts.Sort((a, b) => a.x.CompareTo(b.x));
                void AddBay(float lo, float hi) {
                    if (hi <= lo + 1e-6f) return;
                    float x = (lo + hi) * 0.5f;
                    float w = hi - lo;
                    float lowerTop = middle - railHeight * 0.5f;
                    float lowerH = lowerTop - baseZ;
                    float glassBottom = middle + railHeight * 0.5f + glazing;
                    float glassTop = topZ - railHeight - glazing;
                    float glassH = glassTop - glassBottom;
                    AddBox(whiteVerts, whiteTris, x, 0f, (baseZ + lowerTop) * 0.5f, w, 0.08f, lowerH);
                    if (w > glazing * 2f && glass != null)
                        AddBox(glassVerts, glassTris, x, 0f, (glassBottom + glassTop) * 0.5f, w - glazing * 2f, 0.08f, glassH);
                    AddBox(steelVerts, steelTris, x, 0f, middle, w, halfPost * 2f, railHeight);
                    AddBox(steelVerts, steelTris, x, 0f, topZ - railHeight * 0.5f, w, halfPost * 2f, railHeight);

                    bool touchesPostStart = lo > minX + 1e-4f;
                    bool touchesPostEnd = hi < maxX - 1e-4f;
                    if (w > 0.04f) {
                        for (int side = -1; side <= 1; side += 2) {
                            AddBox(darkVerts, darkTris, x, side * 0.043f, baseZ + 0.020f, w, 0.006f, 0.040f);
                            AddBox(blackVerts, blackTris, x, side * 0.042f, baseZ + 0.042f, w, 0.004f, 0.006f);
                        }
                        int cassettes = Mathf.Max(2, Mathf.RoundToInt(lowerH / 0.48f));
                        float pitch = lowerH / cassettes;
                        for (int ci = 1; ci < cassettes; ci++) {
                            float gz = baseZ + ci * pitch;
                            for (int side = -1; side <= 1; side += 2) {
                                AddBox(blackVerts, blackTris, x, side * 0.0415f, gz, w, 0.003f, 0.012f);
                                AddBox(darkVerts, darkTris, x, side * 0.0424f, gz + 0.011f, w, 0.0048f, 0.008f);
                            }
                        }
                        if (w > 0.14f) {
                            if (touchesPostStart) AddBox(blackVerts, blackTris, lo + 0.007f, 0f, (baseZ + lowerTop) * 0.5f, 0.014f, 0.088f, lowerH);
                            if (touchesPostEnd) AddBox(blackVerts, blackTris, hi - 0.007f, 0f, (baseZ + lowerTop) * 0.5f, 0.014f, 0.088f, lowerH);
                        }
                    }
                    if (w > 0.06f && glassH > 0.08f) {
                        const float gasketH = 0.018f;
                        AddBox(blackVerts, blackTris, x, 0f, middle + railHeight * 0.5f + gasketH * 0.5f, w, 0.094f, gasketH);
                        AddBox(blackVerts, blackTris, x, 0f, topZ - railHeight - gasketH * 0.5f, w, 0.094f, gasketH);
                        if (w > 0.14f) {
                            if (touchesPostStart) AddBox(blackVerts, blackTris, lo + 0.007f, 0f, (glassBottom + glassTop) * 0.5f, 0.014f, 0.092f, glassH);
                            if (touchesPostEnd) AddBox(blackVerts, blackTris, hi - 0.007f, 0f, (glassBottom + glassTop) * 0.5f, 0.014f, 0.092f, glassH);
                        }
                        for (int side = -1; side <= 1; side += 2) {
                            AddBox(darkVerts, darkTris, x, side * 0.052f, middle + railHeight * 0.5f + 0.016f, 0.056f, 0.010f, 0.036f);
                            AddBox(darkVerts, darkTris, x, side * 0.052f, topZ - railHeight - 0.016f, 0.056f, 0.010f, 0.036f);
                        }
                    }
                    if (w > 0.04f) {
                        float topRailMidZ = topZ - railHeight * 0.5f;
                        for (int side = -1; side <= 1; side += 2) {
                            AddBox(darkVerts, darkTris, x, side * (halfPost + 0.004f), topZ - 0.008f, w, 0.008f, 0.016f);
                            AddBox(blackVerts, blackTris, x, side * (halfPost + 0.0015f), middle, w, 0.003f, 0.010f);
                            AddBox(blackVerts, blackTris, x, side * (halfPost + 0.0015f), topRailMidZ, w, 0.003f, 0.010f);
                        }
                        if (w > 0.16f) {
                            if (touchesPostStart) {
                                for (int side = -1; side <= 1; side += 2) {
                                    AddBox(darkVerts, darkTris, lo + 0.024f, side * (halfPost + 0.004f), middle, 0.036f, 0.008f, railHeight - 0.010f);
                                    AddBox(darkVerts, darkTris, lo + 0.024f, side * (halfPost + 0.004f), topRailMidZ, 0.036f, 0.008f, railHeight - 0.010f);
                                }
                            }
                            if (touchesPostEnd) {
                                for (int side = -1; side <= 1; side += 2) {
                                    AddBox(darkVerts, darkTris, hi - 0.024f, side * (halfPost + 0.004f), middle, 0.036f, 0.008f, railHeight - 0.010f);
                                    AddBox(darkVerts, darkTris, hi - 0.024f, side * (halfPost + 0.004f), topRailMidZ, 0.036f, 0.008f, railHeight - 0.010f);
                                }
                            }
                        }
                    }
                }

                float start = minX;
                for (int i = 0; i < cuts.Count; i++) {
                    var cut = cuts[i];
                    if (cut.y <= start || cut.x >= maxX) continue;
                    AddBay(start, Mathf.Min(maxX, cut.x));
                    start = Mathf.Min(maxX, Mathf.Max(start, cut.y));
                }
                AddBay(start, maxX);
            }

            AddPart(root.transform, "barrier steel", steelVerts, steelTris, steel);
            if (darkVerts.Count > 0) AddPart(root.transform, "barrier darkSteel", darkVerts, darkTris, darkSteel ?? steel);
            if (blackVerts.Count > 0) AddPart(root.transform, "barrier black", blackVerts, blackTris, black ?? darkSteel ?? steel);
            if (whiteVerts.Count > 0) AddPart(root.transform, "barrier lower-panel", whiteVerts, whiteTris, white ?? steel);
            if (glassVerts.Count > 0 && glass != null) AddPart(root.transform, "barrier glass", glassVerts, glassTris, glass);
            return root;
        }

        static void RotateVerticesAroundY(List<Vector3> verts, int startIndex, float angleRad) {
            if (verts == null || startIndex >= verts.Count) return;
            float c = Mathf.Cos(angleRad), s = Mathf.Sin(angleRad);
            for (int i = startIndex; i < verts.Count; i++) {
                var v = verts[i];
                verts[i] = new Vector3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
            }
        }

        static GameObject BuildComposedFenceObject(string name, string variant, int rotation,
            OutdoorNeighbours neighbours, Transform parent,
            Material steel, Material glass, Material darkSteel, Material blueSteel, out int armCount) {
            armCount = 0;
            var arms = FenceArms(rotation, neighbours);
            var extraLinks = neighbours.ExtraLinks;
            float sealW = neighbours.West && arms.X0 == -.5f ? neighbours.SealWest : 0f;
            float sealE = neighbours.East && arms.X1 == .5f ? neighbours.SealEast : 0f;
            float sealS = neighbours.South && arms.Y0 == -.5f ? neighbours.SealSouth : 0f;
            float sealN = neighbours.North && arms.Y1 == .5f ? neighbours.SealNorth : 0f;
            float x0 = arms.X0 - sealW;
            float x1 = arms.X1 + sealE;
            float y0 = arms.Y0 - sealS;
            float y1 = arms.Y1 + sealN;

            var root = new GameObject(name);
            root.transform.SetParent(parent, false);

            if (IsRoadsideFence(variant)) {
                armCount = BuildRoadsideFence(root.transform, variant == "road-hoop", arms,
                    x0, x1, y0, y1, steel, darkSteel, extraLinks);
                return root;
            }

            if (variant == "steel-blue") {
                var verts = new List<Vector3>();
                var tris = new List<int>();
                if (arms.RunsAlongX) { AppendBlueSteelRail(verts, tris, x0, x1, false); armCount++; }
                if (arms.RunsAlongY) { AppendBlueSteelRail(verts, tris, y0, y1, true); armCount++; }
                if (extraLinks != null) {
                    for (int i = 0; i < extraLinks.Length; i++) {
                        var link = extraLinks[i];
                        if (link.Reach <= 1e-4f) continue;
                        int start = verts.Count;
                        AppendBlueSteelRail(verts, tris, 0f, link.Reach, false);
                        RotateVerticesAroundY(verts, start, link.AngleRad);
                        armCount++;
                    }
                }
                AppendBlueSteelPost(verts, tris, 0f, 0f);
                if (arms.CapEast) AppendBlueSteelPost(verts, tris, arms.PostEast, 0f);
                if (arms.CapWest) AppendBlueSteelPost(verts, tris, arms.PostWest, 0f);
                if (arms.CapNorth) AppendBlueSteelPost(verts, tris, 0f, arms.PostNorth);
                if (arms.CapSouth) AppendBlueSteelPost(verts, tris, 0f, arms.PostSouth);
                AddPart(root.transform, "fence arms steel-blue", verts, tris, blueSteel);
                return root;
            }

            var steelVertices = new List<Vector3>();
            var steelTriangles = new List<int>();
            var glassVertices = new List<Vector3>();
            var glassTriangles = new List<int>();
            var darkVertices = new List<Vector3>();
            var darkTriangles = new List<int>();

            if (variant == "iron") {
                bool onlyY = !arms.RunsAlongX && arms.RunsAlongY;
                if (arms.RunsAlongX) { AppendIronRail(steelVertices, steelTriangles, x0, x1, false); armCount++; }
                if (arms.RunsAlongY) { AppendIronRail(steelVertices, steelTriangles, y0, y1, true); armCount++; }
                if (extraLinks != null) {
                    for (int i = 0; i < extraLinks.Length; i++) {
                        var link = extraLinks[i];
                        if (link.Reach <= 1e-4f) continue;
                        int start = steelVertices.Count;
                        AppendIronRail(steelVertices, steelTriangles, 0f, link.Reach, false);
                        RotateVerticesAroundY(steelVertices, start, link.AngleRad);
                        armCount++;
                    }
                }
                AppendIronPost(steelVertices, steelTriangles, 0f, 0f, onlyY);
                if (arms.CapEast) AppendIronPost(steelVertices, steelTriangles, arms.PostEast, 0f, false);
                if (arms.CapWest) AppendIronPost(steelVertices, steelTriangles, arms.PostWest, 0f, false);
                if (arms.CapNorth) AppendIronPost(steelVertices, steelTriangles, 0f, arms.PostNorth, true);
                if (arms.CapSouth) AppendIronPost(steelVertices, steelTriangles, 0f, arms.PostSouth, true);
                AddPart(root.transform, "fence arms iron", steelVertices, steelTriangles, steel);
                return root;
            }

            bool isGate = variant == "gate";
            bool flushW = neighbours.West && neighbours.PillarWest && arms.X0 == -.5f;
            bool flushE = neighbours.East && neighbours.PillarEast && arms.X1 == .5f;
            bool flushS = neighbours.South && neighbours.PillarSouth && arms.Y0 == -.5f;
            bool flushN = neighbours.North && neighbours.PillarNorth && arms.Y1 == .5f;
            if (arms.RunsAlongX) {
                if (isGate) AppendGateRail(steelVertices, steelTriangles, glassVertices, glassTriangles, darkVertices, darkTriangles, x0, x1, false, sealW > 1e-4f, sealE > 1e-4f, flushW, flushE);
                else AppendFenceRail(steelVertices, steelTriangles, glassVertices, glassTriangles, x0, x1, false, sealW > 1e-4f, sealE > 1e-4f, flushW, flushE);
                armCount++;
            }
            if (arms.RunsAlongY) {
                if (isGate) AppendGateRail(steelVertices, steelTriangles, glassVertices, glassTriangles, darkVertices, darkTriangles, y0, y1, true, sealS > 1e-4f, sealN > 1e-4f, flushS, flushN);
                else AppendFenceRail(steelVertices, steelTriangles, glassVertices, glassTriangles, y0, y1, true, sealS > 1e-4f, sealN > 1e-4f, flushS, flushN);
                armCount++;
            }
            if (extraLinks != null) {
                for (int i = 0; i < extraLinks.Length; i++) {
                    var link = extraLinks[i];
                    if (link.Reach <= 1e-4f) continue;
                    int svStart = steelVertices.Count, gvStart = glassVertices.Count, dvStart = darkVertices.Count;
                    if (isGate) AppendGateRail(steelVertices, steelTriangles, glassVertices, glassTriangles, darkVertices, darkTriangles, 0f, link.Reach, false, false, true, false, false);
                    else AppendFenceRail(steelVertices, steelTriangles, glassVertices, glassTriangles, 0f, link.Reach, false, false, true, false, false);
                    RotateVerticesAroundY(steelVertices, svStart, link.AngleRad);
                    RotateVerticesAroundY(glassVertices, gvStart, link.AngleRad);
                    RotateVerticesAroundY(darkVertices, dvStart, link.AngleRad);
                    armCount++;
                }
            }
            if (!isGate || (extraLinks != null && extraLinks.Length > 0)) AppendFencePost(steelVertices, steelTriangles, 0f, 0f);
            if (arms.CapEast || (isGate && arms.X1 > 0f)) AppendFencePost(steelVertices, steelTriangles, arms.PostEast, 0f);
            if (arms.CapWest || (isGate && arms.X0 < 0f)) AppendFencePost(steelVertices, steelTriangles, arms.PostWest, 0f);
            if (arms.CapNorth || (isGate && arms.Y1 > 0f)) AppendFencePost(steelVertices, steelTriangles, 0f, arms.PostNorth);
            if (arms.CapSouth || (isGate && arms.Y0 < 0f)) AppendFencePost(steelVertices, steelTriangles, 0f, arms.PostSouth);

            AddPart(root.transform, "fence arms steel", steelVertices, steelTriangles, steel);
            AddPart(root.transform, "fence arms glass", glassVertices, glassTriangles, glass);
            if (darkVertices.Count > 0) AddPart(root.transform, "fence arms latch", darkVertices, darkTriangles, darkSteel ?? steel);
            return root;
        }

        static Material ExtractNamedMaterial(GameObject prefab, string targetName) {
            if (!prefab) return null;
            foreach (var renderer in prefab.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var material in renderer.sharedMaterials) {
                    if (!material) continue;
                    if (string.Equals(MaterialBaseName(material.name), targetName, StringComparison.OrdinalIgnoreCase))
                        return material;
                }
            }
            return null;
        }

        static Material FirstMaterial(GameObject prefab) {
            if (!prefab) return null;
            foreach (var renderer in prefab.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var material in renderer.sharedMaterials) {
                    if (material != null) return material;
                }
            }
            return null;
        }

        /// <summary>Strip Unity's ` (Instance)` / importer suffix from a material name.</summary>
        public static string MaterialBaseName(string name) {
            if (string.IsNullOrEmpty(name)) return "";
            int suffix = name.IndexOf(" (", StringComparison.Ordinal);
            return (suffix > 0 ? name.Substring(0, suffix) : name).Trim();
        }

        /// <summary>
        /// Extract the exact `steel` and `glass` materials from `Fence.prefab` (never matching
        /// `darkSteel`, `tintedGlass`, or `trainGlass` via substring).
        /// </summary>
        public static bool TryExtractFenceMaterials(GameObject prefab, out Material steel, out Material glass) {
            steel = null;
            glass = null;
            if (!prefab) return false;
            foreach (var renderer in prefab.GetComponentsInChildren<MeshRenderer>(true)) {
                foreach (var material in renderer.sharedMaterials) {
                    if (!material) continue;
                    var baseName = MaterialBaseName(material.name);
                    if (steel == null && string.Equals(baseName, "steel", StringComparison.OrdinalIgnoreCase)) steel = material;
                    else if (glass == null && string.Equals(baseName, "glass", StringComparison.OrdinalIgnoreCase)) glass = material;
                }
            }
            return steel != null && glass != null;
        }

        /// <summary>
        /// One arm of `drawFence`: the steel top rail at 0.97 m, the glass panel between 0.11 and
        /// 0.89 m, and the paired clamps at each end (`PieceBuilder.drawFence`, glass variant).
        /// Shared with the doorless gate's lane panel (18 §5), which draws the same arm from the
        /// machine's jamb to the cell edge.
        /// </summary>
        public static void AppendFenceRail(List<Vector3> steelVertices, List<int> steelTriangles,
            List<Vector3> glassVertices, List<int> glassTriangles, float a, float b, bool alongY,
            bool sealLo = false, bool sealHi = false, bool flushLo = false, bool flushHi = false) {
            float lo = Mathf.Min(a, b), hi = Mathf.Max(a, b);
            float length = hi - lo;
            if (length <= 1e-6f) return;
            AppendTube(steelVertices, steelTriangles,
                alongY ? new Vector3(0f, .97f, lo) : new Vector3(lo, .97f, 0f),
                alongY ? new Vector3(0f, .97f, hi) : new Vector3(hi, .97f, 0f), .029f);
            float glassLo = (sealLo || flushLo) ? lo : lo + .006f;
            float glassHi = (sealHi || flushHi) ? hi : hi - .006f;
            float glassLength = Mathf.Max(.01f, glassHi - glassLo);
            float glassMid = (glassLo + glassHi) * .5f;
            BoxFaces.AppendAxisAligned(glassVertices, glassTriangles,
                alongY ? new Vector3(0f, .5f, glassMid) : new Vector3(glassMid, .5f, 0f),
                alongY ? new Vector3(.012f, .78f, glassLength) : new Vector3(glassLength, .78f, .012f));
            float clampLo = flushLo ? lo + .0275f : (sealLo ? Mathf.Max(lo, -.5f) + .045f : lo + .045f);
            float clampHi = flushHi ? hi - .0275f : (sealHi ? Mathf.Min(hi, .5f) - .045f : hi - .045f);
            for (int end = 0; end < 2; end++) {
                float at = end == 0 ? clampLo : clampHi;
                for (int step = 0; step < 2; step++) {
                    float z = step == 0 ? .18f : .78f;
                    BoxFaces.AppendAxisAligned(steelVertices, steelTriangles,
                        alongY ? new Vector3(0f, z, at) : new Vector3(at, z, 0f),
                        alongY ? new Vector3(.044f, .032f, .055f) : new Vector3(.055f, .032f, .044f));
                }
            }
        }

        static void AppendGateRail(List<Vector3> steelVertices, List<int> steelTriangles,
            List<Vector3> glassVertices, List<int> glassTriangles,
            List<Vector3> darkVertices, List<int> darkTriangles,
            float a, float b, bool alongY, bool sealLo, bool sealHi, bool flushLo = false, bool flushHi = false) {
            float lo = Mathf.Min(a, b), hi = Mathf.Max(a, b);
            float length = hi - lo;
            if (length <= 1e-6f) return;
            AppendTube(steelVertices, steelTriangles,
                alongY ? new Vector3(0f, .97f, lo) : new Vector3(lo, .97f, 0f),
                alongY ? new Vector3(0f, .97f, hi) : new Vector3(hi, .97f, 0f), .029f);
            float glassLo = (sealLo || flushLo) ? lo : lo + .006f;
            float glassHi = (sealHi || flushHi) ? hi : hi - .006f;
            float glassLength = Mathf.Max(.01f, glassHi - glassLo);
            float glassMid = (glassLo + glassHi) * .5f;
            BoxFaces.AppendAxisAligned(glassVertices, glassTriangles,
                alongY ? new Vector3(0f, .545f, glassMid) : new Vector3(glassMid, .545f, 0f),
                alongY ? new Vector3(.012f, .69f, glassLength) : new Vector3(glassLength, .69f, .012f));
            float clampLo = flushLo ? lo + .0275f : (sealLo ? Mathf.Max(lo, -.5f) + .045f : lo + .045f);
            float clampHi = flushHi ? hi - .0275f : (sealHi ? Mathf.Min(hi, .5f) - .045f : hi - .045f);
            for (int end = 0; end < 2; end++) {
                float at = end == 0 ? clampLo : clampHi;
                for (int step = 0; step < 2; step++) {
                    float z = step == 0 ? .27f : .78f;
                    BoxFaces.AppendAxisAligned(steelVertices, steelTriangles,
                        alongY ? new Vector3(0f, z, at) : new Vector3(at, z, 0f),
                        alongY ? new Vector3(.044f, .032f, .055f) : new Vector3(.055f, .032f, .044f));
                }
            }
            AppendTube(steelVertices, steelTriangles,
                alongY ? new Vector3(0f, .2f, lo + .04f) : new Vector3(lo + .04f, .2f, 0f),
                alongY ? new Vector3(0f, .2f, hi - .04f) : new Vector3(hi - .04f, .2f, 0f), .018f);
            foreach (float hz in new[] { .3f, .77f }) {
                AppendTube(steelVertices, steelTriangles,
                    alongY ? new Vector3(0f, hz - .045f, clampLo) : new Vector3(clampLo, hz - .045f, 0f),
                    alongY ? new Vector3(0f, hz + .045f, clampLo) : new Vector3(clampLo, hz + .045f, 0f), .038f);
            }
            float latchAt = clampHi - .045f;
            BoxFaces.AppendAxisAligned(darkVertices, darkTriangles,
                alongY ? new Vector3(0f, .76f, latchAt) : new Vector3(latchAt, .76f, 0f),
                alongY ? new Vector3(.065f, .035f, .1f) : new Vector3(.1f, .035f, .065f));
        }

        static void AppendIronRail(List<Vector3> vertices, List<int> triangles, float a, float b, bool alongY) {
            float lo = Mathf.Min(a, b), hi = Mathf.Max(a, b);
            float length = hi - lo;
            if (length <= 1e-6f) return;
            AppendTube(vertices, triangles,
                alongY ? new Vector3(0f, .97f, lo) : new Vector3(lo, .97f, 0f),
                alongY ? new Vector3(0f, .97f, hi) : new Vector3(hi, .97f, 0f), .029f);
            AppendTube(vertices, triangles,
                alongY ? new Vector3(0f, .13f, lo) : new Vector3(lo, .13f, 0f),
                alongY ? new Vector3(0f, .13f, hi) : new Vector3(hi, .13f, 0f), .019f);
            int count = Mathf.Max(1, Mathf.RoundToInt(length / .125f));
            for (int i = 0; i < count; i++) {
                float s = lo + (i + .5f) * length / count;
                AppendTube(vertices, triangles,
                    alongY ? new Vector3(0f, .13f, s) : new Vector3(s, .13f, 0f),
                    alongY ? new Vector3(0f, .945f, s) : new Vector3(s, .945f, 0f), .012f);
            }
        }

        static void AppendIronPost(List<Vector3> vertices, List<int> triangles, float x, float y, bool alongY) {
            AppendTube(vertices, triangles, new Vector3(x, .035f, y), new Vector3(x, .97f, y), .024f);
            AppendTube(vertices, triangles,
                new Vector3(x - (alongY ? .18f : 0f), .035f, y - (alongY ? 0f : .18f)),
                new Vector3(x + (alongY ? .18f : 0f), .035f, y + (alongY ? 0f : .18f)), .022f);
        }

        static bool IsRoadsideFence(string variant) => variant == "road-hoop" || variant == "street-picket";

        // Matches RoadsideFence.ts. Seals extend only the horizontal rails.
        static int BuildRoadsideFence(Transform parent, bool hoop, OutdoorFenceArms arms,
            float x0, float x1, float y0, float y1, Material steel, Material foot,
            StationAngledFenceLink[] extraLinks = null) {
            var vertices = new List<Vector3>();
            var triangles = new List<int>();
            var feet = new List<Vector3>();
            var footTriangles = new List<int>();

            void Rail(float lo, float hi, float start, float end, bool north) {
                Vector3 At(float s, float h) => north ? new Vector3(0f, h, s) : new Vector3(s, h, 0f);
                void Box(float s, float h, float width, float height, float depth) =>
                    BoxFaces.AppendAxisAligned(vertices, triangles, At(s, h),
                        north ? new Vector3(depth, height, width) : new Vector3(width, height, depth));
                foreach (float height in hoop ? new[] { .13f, .57f } : new[] { .13f, .71f, .9f })
                    Box((lo + hi) / 2, height, hi - lo, height == .57f ? .022f : .042f, .041f);
                Pickets(start, 0f);
                Pickets(0f, end);

                void Pickets(float a, float b) {
                    float left = a + .055f, span = b - .055f - left;
                    if (span <= 0f) return;
                    int count = Mathf.Max(1, Mathf.FloorToInt(span / (hoop ? .13f : .085f) + .5f));
                    for (int i = 0; i < count; i++) {
                        float center = left + (i + .5f) * span / count;
                        if (!hoop) {
                            Box(center, .42f, .024f, .58f, .027f);
                            continue;
                        }
                        float radius = Mathf.Min(.048f, span / count * .36f);
                        var previous = At(center + radius, .88f);
                        AppendTube(vertices, triangles, At(center + radius, .13f), previous, .009f);
                        for (int step = 1; step <= 8; step++) {
                            float angle = step * Mathf.PI / 8f;
                            var next = At(center + radius * Mathf.Cos(angle), .88f + radius * Mathf.Sin(angle));
                            AppendTube(vertices, triangles, previous, next, .009f);
                            previous = next;
                        }
                        AppendTube(vertices, triangles, previous, At(center - radius, .13f), .009f);
                    }
                }
            }

            void Post(float x, float z) {
                float height = hoop ? .96f : .94f;
                BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, height / 2, z), new Vector3(.072f, height, .072f));
                BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, height, z), new Vector3(.084f, .018f, .084f));
                BoxFaces.AppendAxisAligned(hoop ? feet : vertices, hoop ? footTriangles : triangles,
                    new Vector3(x, .018f, z), hoop ? new Vector3(.15f, .036f, .19f) : new Vector3(.095f, .036f, .095f));
                if (!hoop) AppendFenceFinial(vertices, triangles, new Vector3(x, .967f, z));
            }

            int count = 0;
            if (arms.RunsAlongX) { Rail(x0, x1, arms.X0, arms.X1, false); count++; }
            if (arms.RunsAlongY) { Rail(y0, y1, arms.Y0, arms.Y1, true); count++; }
            if (extraLinks != null) {
                for (int i = 0; i < extraLinks.Length; i++) {
                    var link = extraLinks[i];
                    if (link.Reach <= 1e-4f) continue;
                    int start = vertices.Count;
                    Rail(0f, link.Reach, 0f, link.Reach, false);
                    RotateVerticesAroundY(vertices, start, link.AngleRad);
                    count++;
                }
            }
            Post(0f, 0f);
            float CapAt(float position, float reach, float footRadius) =>
                hoop && reach < .5f ? Mathf.Min(position, reach - footRadius) : position;
            if (arms.CapEast) Post(CapAt(arms.PostEast, arms.X1, .075f), 0f);
            if (arms.CapWest) Post(-CapAt(-arms.PostWest, -arms.X0, .075f), 0f);
            if (arms.CapNorth) Post(0f, CapAt(arms.PostNorth, arms.Y1, .095f));
            if (arms.CapSouth) Post(0f, -CapAt(-arms.PostSouth, -arms.Y0, .095f));
            AddPart(parent, "roadside fence steel", vertices, triangles, steel);
            AddPart(parent, "roadside fence feet", feet, footTriangles, foot);
            return count;
        }

        static void AppendFenceFinial(List<Vector3> vertices, List<int> triangles, Vector3 center) {
            int sides = ModelDetailTiers.Select(20, 10, 6);
            int bands = ModelDetailTiers.Select(12, 6, 4);
            int start = vertices.Count;
            for (int band = 0; band <= bands; band++) {
                float polar = band * Mathf.PI / bands;
                for (int side = 0; side < sides; side++) {
                    float angle = side * 2f * Mathf.PI / sides;
                    vertices.Add(center + .033f * new Vector3(
                        Mathf.Sin(polar) * Mathf.Cos(angle), Mathf.Cos(polar), Mathf.Sin(polar) * Mathf.Sin(angle)));
                    if (band == bands) continue;
                    int next = start + band * sides + (side + 1) % sides;
                    int current = start + band * sides + side;
                    if (band > 0) { triangles.Add(current); triangles.Add(next); triangles.Add(current + sides); }
                    if (band < bands - 1) { triangles.Add(next); triangles.Add(next + sides); triangles.Add(current + sides); }
                }
            }
        }

        static void AppendBlueSteelRail(List<Vector3> vertices, List<int> triangles, float a, float b, bool alongY) {
            float lo = Mathf.Min(a, b), hi = Mathf.Max(a, b);
            float length = hi - lo;
            if (length <= 1e-6f) return;
            foreach (float z in new[] { .06f, .72f, 1.975f }) {
                AppendTube(vertices, triangles,
                    alongY ? new Vector3(0f, z, lo) : new Vector3(lo, z, 0f),
                    alongY ? new Vector3(0f, z, hi) : new Vector3(hi, z, 0f), .025f);
            }
            float mid = (lo + hi) * .5f;
            BoxFaces.AppendAxisAligned(vertices, triangles,
                alongY ? new Vector3(0f, .39f, mid) : new Vector3(mid, .39f, 0f),
                alongY ? new Vector3(.018f, .6f, length) : new Vector3(length, .6f, .018f));
            const float bottom = .75f, top = 1.95f;
            for (int slopeSign = -1; slopeSign <= 1; slopeSign += 2) {
                float slope = slopeSign;
                for (float intercept = bottom - hi - 2f; intercept <= top + hi + 2f; intercept += .14f) {
                    float segLo = Mathf.Max(lo + .006f, slope > 0f ? bottom - intercept : intercept - top);
                    float segHi = Mathf.Min(hi - .006f, slope > 0f ? top - intercept : intercept - bottom);
                    if (segHi - segLo < .001f) continue;
                    float yLo = slope * segLo + intercept;
                    float yHi = slope * segHi + intercept;
                    AppendTube(vertices, triangles,
                        alongY ? new Vector3(0f, yLo, segLo) : new Vector3(segLo, yLo, 0f),
                        alongY ? new Vector3(0f, yHi, segHi) : new Vector3(segHi, yHi, 0f), .004f, 6);
                }
            }
        }

        static void AppendBlueSteelPost(List<Vector3> vertices, List<int> triangles, float x, float y) {
            BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, 1f, y), new Vector3(.045f, 2f, .045f));
            BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, .015f, y), new Vector3(.08f, .03f, .08f));
        }

        /// <summary>One post of `fencePost`: the floor shoe, the upright tube and its two clamps.</summary>
        public static void AppendFencePost(List<Vector3> vertices, List<int> triangles, float x, float y) {
            BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, .018f, y), new Vector3(.11f, .036f, .11f));
            AppendTube(vertices, triangles, new Vector3(x, .035f, y), new Vector3(x, .97f, y), .026f);
            for (int step = 0; step < 2; step++) {
                float z = step == 0 ? .23f : .78f;
                BoxFaces.AppendAxisAligned(vertices, triangles, new Vector3(x, z, y), new Vector3(.075f, .035f, .055f));
            }
        }

        /// <summary>
        /// A capped tube between two points — `fenceTube`'s 12-sided cylinder.
        /// Side wall and end caps use separate ring vertices (like Three.js `CylinderGeometry`) so
        /// `RecalculateNormals` keeps pure smooth radial normals on the barrel instead of bending
        /// them 45° into the flat end caps.
        /// </summary>
        static void AppendTube(List<Vector3> vertices, List<int> triangles, Vector3 a, Vector3 b, float radius, int segments = 20) {
            segments = Mathf.Max(4, ModelDetailTiers.Select(segments, Mathf.Max(6, segments / 2), Mathf.Max(4, segments / 4)));
            var axis = b - a;
            if (axis.sqrMagnitude < 1e-12f) return;
            var direction = axis.normalized;
            var up = Mathf.Abs(Vector3.Dot(direction, Vector3.up)) > .99f ? Vector3.forward : Vector3.up;
            var right = Vector3.Cross(up, direction).normalized;
            var forward = Vector3.Cross(direction, right).normalized;
            int start = vertices.Count;
            for (int ring = 0; ring < 2; ring++) {
                var centre = ring == 0 ? a : b;
                for (int i = 0; i < segments; i++) {
                    float angle = Mathf.PI * 2f * i / segments;
                    vertices.Add(centre + right * (Mathf.Cos(angle) * radius) + forward * (Mathf.Sin(angle) * radius));
                }
            }
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                int a0 = start + i, a1 = start + next;
                int b0 = start + segments + i, b1 = start + segments + next;
                triangles.Add(a0); triangles.Add(a1); triangles.Add(b0);
                triangles.Add(a1); triangles.Add(b1); triangles.Add(b0);
            }
            int capRingA = vertices.Count;
            for (int i = 0; i < segments; i++) vertices.Add(vertices[start + i]);
            int capRingB = vertices.Count;
            for (int i = 0; i < segments; i++) vertices.Add(vertices[start + segments + i]);
            int caps = vertices.Count;
            vertices.Add(a);
            vertices.Add(b);
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                triangles.Add(caps); triangles.Add(capRingA + next); triangles.Add(capRingA + i);
                triangles.Add(caps + 1); triangles.Add(capRingB + i); triangles.Add(capRingB + next);
            }
        }

        public static void AddPart(Transform parent, string name, List<Vector3> vertices, List<int> triangles,
            Material material, OpeningPalette palette = null) {
            if (vertices.Count == 0 || triangles.Count == 0 || material == null) return;
            var mesh = new Mesh { name = name };
            mesh.SetVertices(vertices);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateNormals();
            var normals = mesh.normals;
            var uvs = new Vector2[vertices.Count];
            for (int i = 0; i < vertices.Count; i++) {
                var p = vertices[i];
                var n = i < normals.Length ? normals[i] : Vector3.up;
                float ax = Mathf.Abs(n.x), ay = Mathf.Abs(n.y), az = Mathf.Abs(n.z);
                if (ay >= ax && ay >= az) uvs[i] = new Vector2(p.x, p.z);
                else if (az >= ax) uvs[i] = new Vector2(p.x, p.y);
                else uvs[i] = new Vector2(p.z, p.y);
            }
            mesh.SetUVs(0, uvs);
            mesh.RecalculateBounds();
            if (palette != null) palette.Own(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.AddComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
        }

        static string Size(float value) => value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);

        static string DescribeVariant(string variant) => string.IsNullOrEmpty(variant) ? "(none)" : variant;

        /// <summary>
        /// The panel yaw. A tree keeps the saved turn (`placeLocal` turns the tree
        /// group). A fence uses the arm axis the source bakes into its geometry:
        /// `FenceModel.build` never rotates its group, so a connected cell's axis is
        /// its neighbour set, and a saved `rot` that disagrees must not win. A
        /// junction (two axes) keeps the saved turn's axis because one promoted
        /// panel cannot cover both arms.
        /// </summary>
        static float SelectedYaw(OutdoorModuleRequest request, out OutdoorYawSource source, out bool panelExtent,
            out bool composeArms, out string caveat) {
            caveat = "";
            panelExtent = true;
            composeArms = false;
            source = OutdoorYawSource.SavedRotation;
            float saved = ModulePlacement.Yaw(request.Rotation);
            if (!string.Equals(request.Type, "fence", StringComparison.Ordinal)) return saved;
            if (IsNoiseBarrier(request.Variant, request.ViewKey)) return saved;
            if (!request.Neighbours.Known) {
                caveat = "neighbours-unknown:saved-turn";
                panelExtent = false;
                return saved;
            }
            var arms = FenceArms(request.Rotation, request.Neighbours);
            bool x = arms.RunsAlongX, y = arms.RunsAlongY;
            bool hasExtra = request.Neighbours.HasExtraLinks;
            if (!x && !y && !hasExtra) {
                panelExtent = false;
                return saved;
            }
            if (request.Neighbours.Degree == 0) {
                composeArms = arms.XSpan < 1f && arms.YSpan < 1f;
                return saved;
            }
            // Every connected fence (1-axis straight runs / run ends, 2-axis L/T/+ junctions,
            // and cross-angle seam joints) composes its computed arms directly in the cell frame.
            composeArms = true;
            if ((x && y) || hasExtra) {
                panelExtent = false;
                return 0f;
            }
            source = OutdoorYawSource.ArmAxis;
            return x ? 0f : -90f;
        }

        static int MeshTriangles(Mesh mesh) {
            long count = 0;
            for (int i = 0; i < mesh.subMeshCount; i++) {
                uint indices = mesh.GetIndexCount(i);
                count += indices > 0 ? indices / 3 : 0;
            }
            if (count == 0 && mesh.vertexCount > 0) count = mesh.vertexCount / 3;
            return (int)Math.Min(count, int.MaxValue);
        }

        static Bounds WorldBounds(Renderer[] renderers, Vector3 fallback) {
            var bounds = new Bounds(fallback, Vector3.zero);
            bool first = true;
            foreach (var renderer in renderers) {
                if (!renderer || !renderer.enabled) continue;
                if (first) { bounds = renderer.bounds; first = false; }
                else bounds.Encapsulate(renderer.bounds);
            }
            return bounds;
        }

        static void Discard(GameObject instance) {
            if (!instance) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(instance);
            else UnityEngine.Object.DestroyImmediate(instance);
        }

        static int NormTurn(int turn) => ((turn % 4) + 4) % 4;
    }
}
