using System;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Document axes → Unity world placement for one saved module. This file now
    /// delegates the coordinate contract itself to <see cref="StationCoordinates"/>
    /// (packet A, plan 11); it keeps the view-side conveniences built on top of it:
    /// the catalogue pivot offset, the storey floor plane and the cutaway rule.
    ///
    /// A saved module's <c>(x, y, z)</c> is plan position followed by elevation; the
    /// Unity world is <c>(x, elevation, y)</c>. Prefab pivots are the source
    /// builder's group origin: the promoted wrapper keeps it, and the catalogue
    /// records that origin's offset from the cell corner
    /// (<see cref="RuntimeCatalogue.Entry.offset"/>). Rotation is applied about that
    /// pivot, exactly as <c>placeLocal</c> rotates about the group origin.
    /// </summary>
    public static class ModulePlacement {
        /// <summary>Degrees of Unity yaw per saved counter-clockwise quarter turn.</summary>
        public const float YawPerTurn = StationCoordinates.YawPerTurn;

        public static Quaternion Rotation(int rotation) => StationCoordinates.ModuleRotation(rotation);

        public static Quaternion Rotation(double rotation) => Quaternion.Euler(0f, -90f * (float)rotation, 0f);

        public static Quaternion Rotation(ModuleFacts module) {
            if (module == null) return Quaternion.identity;
            if (StationBracketFaces.TryWallFace(module.Config, out var face))
                return Quaternion.Euler(0f, -90f * (float)face.Turn, 0f);
            if (module.Type == "light" && !StationFootprints.IsWallLight(module.Type, module.Config)) {
                double baseRot = module.Config.Text("variant") == "rectangular" ? StationFootprints.NormRot(module.Rotation) % 2 : 0;
                return Rotation(baseRot + module.Axis / 90.0);
            }
            return Rotation(module.EffectiveRotation);
        }

        public static Vector3 AnchorOffset(ModuleFacts module) =>
            module != null && module.HasRailOffset
                ? new Vector3((float)module.RailOffsetX, 0f, (float)module.RailOffsetY)
                : Vector3.zero;

        public static bool TryWallFacePose(ModuleFacts module, out Vector3 position, out Quaternion rotation, float localCenterX = 0f) {
            position = Vector3.zero;
            rotation = Quaternion.identity;
            if (module == null || !StationBracketFaces.TryWallFace(module.Config, out var face)) return false;
            double angle = face.Turn * Math.PI / 2;
            rotation = Quaternion.Euler(0f, -90f * (float)face.Turn, 0f);
            position = new Vector3(
                (float)(module.X + face.X - Math.Cos(angle) * localCenterX - Math.Sin(angle) * 0.5),
                (float)(module.ExactZ + 1 + face.Lift),
                (float)(module.Y + face.Y - Math.Sin(angle) * localCenterX + Math.Cos(angle) * 0.5));
            return true;
        }

        public static float Yaw(int rotation) => StationCoordinates.Yaw(rotation);

        /// <summary>
        /// World pivot from a rotation-zero source offset. Rotate the local displacement
        /// around the canonical cell centre, then convert document axes exactly once.
        /// </summary>
        public static Vector3 Position(ModuleFacts module, Vector3 offset) {
            if (module != null && StationBracketFaces.TryWallFace(module.Config, out var face)) {
                double angle = face.Turn * Math.PI / 2;
                int bays = module.Type == "exit" && module.Config.Text("style") == "doorway"
                    ? Math.Clamp((int)Math.Round(module.Config.Number("bays", 2)), 1, 4) : 1;
                float localCenterX = module.Type == "exit" && module.Config.Text("style") == "doorway" && bays % 2 == 0 ? 0.5f : 0f;
                var rot = Quaternion.Euler(0f, -90f * (float)face.Turn, 0f);
                var faceLocal = rot * new Vector3(offset.x - .5f, 0, offset.y - .5f);
                return new Vector3(
                    (float)(module.X + face.X - Math.Cos(angle) * localCenterX - Math.Sin(angle) * 0.5) + faceLocal.x,
                    (float)module.ExactZ + offset.z + (float)face.Lift,
                    (float)(module.Y + face.Y - Math.Sin(angle) * localCenterX + Math.Cos(angle) * 0.5) + faceLocal.z);
            }
            var local = Rotation(module) * new Vector3(offset.x - .5f + (float)AlignDeltaX(module), 0, offset.y - .5f + (float)AlignDeltaY(module));
            if (module.Type == "bench" && module.Config.TryNumbers("seatOffset", out var seat) && seat.Length == 2) {
                var seatVec = new Vector3((float)seat[0], 0f, (float)seat[1]);
                local = module.Axis != 0 ? Rotation(module.Axis / 90.0) * seatVec : seatVec;
            }
            if (module.Type == "light") {
                var light = StationFootprints.LightPlan(module.Rotation, module.Config);
                var lightVec = new Vector3((float)light.OffsetX, 0, (float)light.OffsetY);
                local += module.Axis != 0 ? Rotation(module.Axis / 90.0) * lightVec : lightVec;
            }
            float ox = module.HasRailOffset ? (float)module.RailOffsetX : 0f;
            float oy = module.HasRailOffset ? (float)module.RailOffsetY : 0f;
            float surfaceTie = module.Axis != 0 && StationSurfaceRules.IsSurface(module.Type) && !module.Config.Has("patches")
                ? module.Axis * 0.000015f
                : 0f;
            return new Vector3(module.X + .5f + ox + local.x, (float)module.ExactZ + offset.z + surfaceTie, module.Y + .5f + oy + local.z);
        }

        /// <summary>Canonical pivot plus rotated run, outdoor surface lift, and document-dependent curtain clearance.</summary>
        public static Vector3 Resolve(StationModuleRecord module, RuntimeCatalogue.Entry entry, StationIndex index) {
            return ResolveOffset(module, entry?.offset ?? new Vector3(.5f, .5f, 1), index);
        }

        public static Vector3 ResolveOffset(StationModuleRecord module, Vector3 offset, StationIndex index) {
            if (module == null) return Vector3.zero;
            var position = Position(module.Facts, offset) + StationCoordinates.Point(RunCentre(module.Facts));
            if (index == null) return position;
            position.y += StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module);
            if (!StationModulePlacement.IsEdgeDecor(module.Type) || StationFootprints.IsWallMounted(module)) return position;
            if (!string.Equals(EffectiveAlign(module.Facts), StationModuleAlign.Edge, StringComparison.Ordinal)) return position;
            if (module.Type == "shelf" && StationActivityStops.IsHotFoodCounter(module.Config.Text("variant"))) return position;
            var glass = index.ModulesOfType("glass");
            for (int i = 0; i < glass.Count; i++) {
                var other = glass[i];
                if (other == null || other.Id == module.Id || !StationModulePlacement.EdgeDecorGlassShare(module, other)) continue;
                StationModulePlacement.EdgeDecorClearanceDir(module.Type, module.Rotation, out var x, out var y);
                if (module.Axis != 0) {
                    StationBlockAxis.RotateLocal(module.Axis / 90.0, x, y, out double rx, out double ry);
                    return position + new Vector3((float)(rx * .15), 0f, (float)(ry * .15));
                }
                return position + new Vector3(x * .15f, 0, y * .15f);
            }
            return position;
        }

        public static Vector3 Position(ModuleFacts module, RuntimeCatalogue.Entry entry) =>
            Position(module, entry?.offset ?? new Vector3(.5f, .5f, 1));

        /// <summary>
        /// The in-cell shift that puts a run's **centre** on its anchor cell. The source
        /// pivots a run at <c>mod.x + .5 + rotateLocal(rot, (w-1)/2, 0)</c>, so a two-cell
        /// bench or billboard must not be dropped half a cell to one side. Document axes,
        /// like every offset here; callers add it before the one world conversion.
        /// </summary>
        public static Vector3 RunCentre(ModuleFacts module) {
            // These models already place their geometry relative to the first cell.
            if (module == null || StationBracketFaces.TryWallFace(module.Config, out _) ||
                module.Type == "court" || module.Type == "building" || module.Type == "shelf" || module.Type == "extinguisher" ||
                module.Type == "checkout" || module.Type == "busstop") return Vector3.zero;
            float halfWidth = Mathf.Max(0, module.Width - 1) * 0.5f;
            float halfDepth = Mathf.Max(0, module.Depth - 1) * 0.5f;
            if (halfWidth <= 0f && halfDepth <= 0f) return Vector3.zero;
            StationBlockAxis.RotateLocal(module.EffectiveRotation, halfWidth, halfDepth, out double rx, out double ry);
            return new Vector3((float)rx, (float)ry, 0f);
        }

        /// <summary>Floor surface plane of a storey, in Unity metres.</summary>
        public static float Floor(int elevation) => StationCoordinates.Floor(elevation);

        /// <summary>The cutaway rule shared with the existing authored geometry: a storey shows two levels above.</summary>
        public static bool VisibleAt(ModuleFacts module, int level) => module.Z <= level + 2;

        public static double AlignDeltaX(ModuleFacts module) {
            if (module == null) return 0.0;
            return StationModuleAlign.DeltaX(
                module.Type,
                module.Config.Text("mount"),
                !string.IsNullOrEmpty(module.Config.Text("boothId")),
                StationBracketFaces.TryWallFace(module.Config, out _),
                module.Config.Text("spanAlign"));
        }

        public static double AlignDeltaY(ModuleFacts module) {
            if (module == null) return 0.0;
            return StationModuleAlign.DeltaY(
                module.Type,
                module.Config.Text("variant"),
                module.Config.Text("mount"),
                module.Config.Text("style"),
                module.Config.Has("curtainHeight"),
                module.Config.Text("align"));
        }

        public static string EffectiveAlign(ModuleFacts module) {
            if (module == null) return StationModuleAlign.Center;
            return StationModuleAlign.EffectiveAlign(
                module.Type,
                module.Config.Text("variant"),
                module.Config.Text("mount"),
                module.Config.Text("style"),
                module.Config.Has("curtainHeight"),
                module.Config.Text("align"));
        }

        /// <summary>Unity world-space (x, 0, z) offset for a module's centre/edge and lateral span alignment.</summary>
        public static Vector3 AlignWorldOffset(ModuleFacts module) {
            if (module == null) return Vector3.zero;
            double deltaX = AlignDeltaX(module);
            double deltaY = AlignDeltaY(module);
            if (deltaX == 0.0 && deltaY == 0.0) return Vector3.zero;
            StationModuleAlign.WorldOffset(module.EffectiveRotation, deltaX, deltaY, out var dx, out var dy);
            return new Vector3((float)dx, 0f, (float)dy);
        }

        public static Vector3Int Cell(ModuleFacts module) => new Vector3Int(module.X, module.Y, module.Z);
    }
}
