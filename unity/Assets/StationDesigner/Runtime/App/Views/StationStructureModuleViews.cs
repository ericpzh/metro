using System;
using System.Collections.Generic;
using System.Globalization;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// The two above-ground **structures** the authored station carries — 屋顶 (`roof`) and
    /// 柱 (`pillar`) — generated from the saved record instead of instanced from one promoted
    /// reference piece (plan 22 §1).
    ///
    /// Both families need the saved dimensions, which no single prefab can stand in for:
    ///
    /// * The promoted tapered truss is a 4 × 4 m bay, while Tanwei's `roof-124` is
    ///   4 × 12 m — its sheet pitch, purlin spacing and web ribs all follow the saved
    ///   `w`/`d`. A 1 × 1 m flat plate at `plateSnap: lower` (`ceil.steel`) is likewise
    ///   a different piece from the promoted default-height tile.
    /// * A 柱 rises the saved `cfg.height`, and a **bridge pillar** stops at the deck
    ///   underside (`track.z − BRIDGE_DECK_DEPTH`), not at its own nominal height; its
    ///   round shaft and steel collars are the source's `PillarModel` assembly, not the
    ///   legacy square pillar of the Zoo renderer.
    ///
    /// Everything is built in the module's own local frame (`x` along the run, `z` up,
    /// `y` across) under a root placed at the source's `placeLocal` origin, so the
    /// saved quarter turn is applied exactly once.
    /// </summary>
    public static class StationStructureGeometry {
        /* ------------------------------------------------------- roof constants */

        /// <summary>`ROOF_THICKNESS`.</summary>
        public const float RoofThickness = .25f;
        /// <summary>`TRUSS_ROOF_BASE` — the roof's own origin above its supporting storey.</summary>
        public const float TrussRoofBase = 5f;
        /// <summary>`TRUSS_ROOF_HEIGHT`.</summary>
        public const float TrussRoofHeight = 5f;
        /// <summary>`TRUSS_ROOF_EAVE`.</summary>
        public const float TrussRoofEave = 9f;
        /// <summary>`TRUSS_ROOF_SKIN` — the finished sheet's thickness.</summary>
        public const float TrussRoofSkin = .12f;
        /// <summary>`TRUSS_ROOF_CHORD`.</summary>
        public const float TrussRoofChord = .4f;
        /// <summary>`CANOPY_ROOF_DROP` — a canopy shares the truss shell one storey lower.</summary>
        public const float CanopyRoofDrop = 5f;
        /// <summary>`CANOPY_POST_RADIUS`.</summary>
        public const float CanopyPostRadius = .09f;
        /// <summary>`DEFAULT_ROOF_FINISH` (the source's `DEFAULT_MATERIAL`).</summary>
        public const string DefaultRoofFinish = StationFinishIds.DefaultMaterial;

        /// <summary>`trussRoofRidge`.</summary>
        public static float TrussRoofRidge(float width) => TrussRoofBase + TrussRoofHeight - TrussRoofSkin;

        /// <summary>`trussRoofTop`.</summary>
        public static float TrussRoofTop(float width) => TrussRoofRidge(width) + TrussRoofSkin;

        /// <summary>`canopyPostRows(width)`.</summary>
        public static float[] CanopyPostRows(float width) {
            float inset = width / 4f - 1f;
            return new[] { inset, width - 1f - inset };
        }

        /// <summary>
        /// The flat plate's local elevation for a saved `cfg.plateSnap`
        /// (`lower` hangs one metre below the module origin, `upper` a quarter above it,
        /// and the default sits on the five-metre ceiling).
        /// </summary>
        public static float FlatRoofZ(string plateSnap) {
            if (string.Equals(plateSnap, "lower", StringComparison.Ordinal)) return -.875f;
            if (string.Equals(plateSnap, "upper", StringComparison.Ordinal)) return -.125f;
            return TrussRoofBase + RoofThickness * .5f;
        }

        /* ----------------------------------------------------- pillar constants */

        /// <summary>`BRIDGE_DECK_DEPTH`.</summary>
        public const float BridgeDeckDepth = 1f;
        /// <summary>`pillarWidth`: a 粗柱 is one metre across, a 细柱 0.3 m.</summary>
        public static float PillarWidth(ModuleFacts module) => module.Config.Text("size") == "thick" ? 1f : .3f;

        /// <summary>`pillarOffset`: a 细柱's `rot` selects one of the nine in-cell spots.</summary>
        public static Vector2 PillarOffset(ModuleFacts module) {
            if (module.Config.Text("size") == "thick") return Vector2.zero;
            float width = PillarWidth(module);
            var spots = new[] {
                new Vector2(0f, 0f), new Vector2(-1f, 1f), new Vector2(0f, 1f), new Vector2(1f, 1f),
                new Vector2(-1f, 0f), new Vector2(1f, 0f), new Vector2(-1f, -1f), new Vector2(0f, -1f), new Vector2(1f, -1f),
            };
            var spot = spots[((module.Rotation % 9) + 9) % 9];
            return new Vector2(spot.x * (1f - width) * .5f, spot.y * (1f - width) * .5f);
        }

        /// <summary>
        /// `PillarModel.build`'s `h` for a pillar with **no** bridge run over it: the saved
        /// `cfg.height`, less `BRIDGE_DECK_DEPTH + 1` when a `cfg.bridgeId` remains, because a
        /// pier authored for a deck that is no longer there still stops where the deck was.
        /// </summary>
        public static float PillarHeight(ModuleFacts module) {
            float height = (float)module.Config.Number("height", 5);
            if (height <= 0f) height = 5f;
            if (module.Config.Has("bridgeId")) height -= BridgeDeckDepth + 1f;
            return Math.Max(.1f, height);
        }

        /// <summary>
        /// `pillarSupportsBridge`: a saved track at this pillar's cell whose elevation is the
        /// pillar's own top, and which is a bridge.
        /// </summary>
        public static ModuleFacts BridgeFor(ModuleFacts pillar, IReadOnlyList<ModuleFacts> station) {
            if (pillar == null || station == null) return null;
            float top = pillar.Z + (float)pillar.Config.Number("height", 0);
            for (int i = 0; i < station.Count; i++) {
                var track = station[i];
                if (track == null || !string.Equals(track.Type, "track", StringComparison.Ordinal)) continue;
                if (!track.Config.Bool("bridge")) continue;
                if (Math.Abs(track.Z - top) > 1e-3) continue;
                if (!ContainsCell(track, pillar.X, pillar.Y)) continue;
                return track;
            }
            return null;
        }

        /// <summary>Indexed overload of <see cref="BridgeFor(ModuleFacts, IReadOnlyList{ModuleFacts})"/> scanning only track modules.</summary>
        public static ModuleFacts BridgeFor(ModuleFacts pillar, StationIndex index) {
            if (pillar == null || index == null) return null;
            float top = pillar.Z + (float)pillar.Config.Number("height", 0);
            var tracks = index.ModulesOfType("track");
            for (int i = 0; i < tracks.Count; i++) {
                var track = tracks[i]?.Facts;
                if (track == null || !track.Config.Bool("bridge")) continue;
                if (Math.Abs(track.Z - top) > 1e-3) continue;
                if (!ContainsCell(track, pillar.X, pillar.Y)) continue;
                return track;
            }
            return null;
        }

        static bool ContainsCell(ModuleFacts run, int x, int y) {
            if (run == null) return false;
            int width = Math.Max(1, run.Width), depth = Math.Max(1, run.Depth);
            if (run.Type == "track") {
                return StationBlockAxis.TrackCellAt(run.X, run.Y, run.Z, width, depth, run.EffectiveRotation,
                    run.RailOffsetX, run.RailOffsetY, run.Diversion, x, y, run.Z);
            }
            if (run.Axis != 0) {
                for (int i = 0; i < width; i++) {
                    for (int j = 0; j < depth; j++) {
                        StationFootprints.RotateLocal(run.Rotation, i, j, out double dx, out double dy);
                        StationBlockAxis.AxisStep(run.X, run.Y, run.Z, run.Axis, (int)Math.Round(dx), (int)Math.Round(dy), out int nx, out int ny);
                        if (nx == x && ny == y) return true;
                    }
                }
                return false;
            }
            int rotation = ((run.Rotation % 4) + 4) % 4;
            for (int i = 0; i < width; i++) {
                for (int j = 0; j < depth; j++) {
                    int dx, dy;
                    switch (rotation) {
                        case 1: dx = -j; dy = i; break;
                        case 2: dx = -i; dy = -j; break;
                        case 3: dx = j; dy = -i; break;
                        default: dx = i; dy = j; break;
                    }
                    if (run.X + dx == x && run.Y + dy == y) return true;
                }
            }
            return false;
        }

        /* ----------------------------------------------------- hanger constants */

        /// <summary>`HANGER_BAR_TOP` in `sim/hangers.ts`.</summary>
        public const float HangerBarTop = 4f;
        /// <summary>`HANGER_POST_BAR_TOP` in `sim/hangers.ts`.</summary>
        public const float HangerPostBarTop = 3f;
        /// <summary>`HANGER_BAR_DEPTH` in `sim/hangers.ts`.</summary>
        public const float HangerBarDepth = .2f;
        /// <summary>`HANGER_POST_WIDTH` in `sim/hangers.ts`.</summary>
        public const float HangerPostWidth = .18f;
        /// <summary>`HANGER_POST_OFFSET` in `sim/hangers.ts`.</summary>
        public const float HangerPostOffset = .17f;

        /// <summary>Port of <c>hangers.ts:hangerCells</c>: rotated plan cells along the crossbar.</summary>
        public static (int X, int Y)[] HangerCells(ModuleFacts module) => StationCeilingMounts.HangerCells(module);

        /// <summary>
        /// Port of <c>hangers.ts:hangerRoofZ</c>: nearest eligible solid cell or roof backing at or
        /// above the hanger crossbar, evaluated independently at a suspension endpoint <c>(x, y)</c>.
        /// </summary>
        public static double? HangerRoofZ(IReadOnlyList<StationCellRecord> cells, IReadOnlyList<ModuleFacts> station,
            ModuleFacts hanger, int x, int y) {
            if (hanger == null) return null;
            double barTop = hanger.Z + 1d + HangerBarTop;
            double? backing = null;
            if (cells != null) {
                for (int i = 0; i < cells.Count; i++) {
                    var cell = cells[i];
                    if (cell == null || !cell.IsSolid || cell.X != x || cell.Y != y) continue;
                    if (cell.Z >= barTop && (!backing.HasValue || cell.Z < backing.Value)) {
                        backing = cell.Z;
                    }
                }
            }
            if (station != null) {
                for (int i = 0; i < station.Count; i++) {
                    var roof = station[i];
                    if (!TryRoofBackingAt(roof, x, y, out double z)) continue;
                    if (z >= barTop && (!backing.HasValue || z < backing.Value)) {
                        backing = z;
                    }
                }
            }
            return backing;
        }

        internal static bool TryRoofBackingAt(ModuleFacts roof, int x, int y, out double z) {
            z = 0;
            if (roof == null || !string.Equals(roof.Type, "roof", StringComparison.Ordinal)) return false;
            if (!ContainsCell(roof, x, y)) return false;
            double localY;
            if (roof.Axis != 0) {
                StationBlockAxis.OrientedCellCenter(x, y, roof.Axis, out double wx, out double wy);
                double ox = roof.X + 0.5 + (roof.HasRailOffset ? roof.RailOffsetX : 0d);
                double oy = roof.Y + 0.5 + (roof.HasRailOffset ? roof.RailOffsetY : 0d);
                StationBlockAxis.RotateLocal(-roof.EffectiveRotation, wx - ox, wy - oy, out _, out localY);
            } else {
                StationCeilingMounts.RotateLocal(-roof.Rotation, x - roof.X, y - roof.Y, out _, out localY);
            }
            double depth = Math.Max(1, roof.Depth);
            string variant = roof.Config.Text("variant");
            string snap = roof.Config.Text("plateSnap");
            z = variant.Length == 0
                ? (string.Equals(snap, "lower", StringComparison.Ordinal) ? roof.Z
                    : string.Equals(snap, "upper", StringComparison.Ordinal) ? roof.Z + 0.75d
                    : roof.Z + 1d + StationRoofRules.Base)
                : roof.Z + 1d + StationRoofRules.BayUnderside(variant, depth, localY);
            return true;
        }
    }

    /// <summary>
    /// Accumulates one generated assembly as boxes, beams and cylinders, collected per
    /// material so each becomes a single mesh. Every primitive carries **metre UVs**, so a
    /// finish material tiles at its authored scale instead of stretching one texel across a
    /// face — the roof and pillar families both wear real station finishes.
    /// </summary>
    public sealed class StructureParts {
        sealed class Bin {
            public Material Material;
            public readonly List<Vector3> Vertices = new List<Vector3>();
            public readonly List<int> Triangles = new List<int>();
            public readonly List<Vector2> Uvs = new List<Vector2>();
        }

        readonly List<Bin> bins = new List<Bin>();

        public int Triangles {
            get {
                int total = 0;
                for (int i = 0; i < bins.Count; i++) total += bins[i].Triangles.Count / 3;
                return total;
            }
        }

        Bin For(Material material) {
            for (int i = 0; i < bins.Count; i++) if (ReferenceEquals(bins[i].Material, material)) return bins[i];
            var bin = new Bin { Material = material };
            bins.Add(bin);
            return bin;
        }

        /// <summary>One axis-aligned box: centre and **source-axis** size (along, across, up).</summary>
        public void Box(Material material, Vector3 centre, Vector3 size) {
            var bin = For(material);
            // Source (along, across, up) → Unity local (along, up, across).
            BoxFaces.AppendUv(bin.Vertices, bin.Triangles, bin.Uvs,
                new Vector3(centre.x, centre.z, centre.y),
                new Vector3(size.x, 0f, 0f), new Vector3(0f, size.z, 0f), new Vector3(0f, 0f, size.y));
        }

        /// <summary>
        /// One axis-aligned box whose underside (<c>-z</c> in source space, <c>-y</c> in Unity)
        /// wears <paramref name="bottomMaterial"/> while the top and four sides wear <paramref name="material"/>.
        /// </summary>
        public void BoxWithBottom(Material material, Material bottomMaterial, Vector3 centre, Vector3 size) {
            if (!bottomMaterial || ReferenceEquals(material, bottomMaterial)) {
                Box(material, centre, size);
                return;
            }
            var topBin = For(material);
            var bottomBin = For(bottomMaterial);
            BoxFaces.AppendUvSplitBottom(
                topBin.Vertices, topBin.Triangles, topBin.Uvs,
                bottomBin.Vertices, bottomBin.Triangles, bottomBin.Uvs,
                new Vector3(centre.x, centre.z, centre.y),
                new Vector3(size.x, 0f, 0f), new Vector3(0f, size.z, 0f), new Vector3(0f, 0f, size.y));
        }

        /// <summary>A box built from three explicit local edge vectors (a tilted sheet, a rib).</summary>
        public void Edged(Material material, Vector3 centre, Vector3 edgeX, Vector3 edgeY, Vector3 edgeZ) {
            var bin = For(material);
            BoxFaces.AppendUv(bin.Vertices, bin.Triangles, bin.Uvs, centre, edgeX, edgeY, edgeZ);
        }

        /// <summary>A box rotated by <paramref name="rotX"/> radians about source X, given in source (x, y, z).</summary>
        public void RotatedXBox(Material material, float x, float y, float z, float sx, float sy, float sz, float rotX) {
            if (sx <= 1e-4f || sy <= 1e-4f || sz <= 1e-4f) return;
            float cos = Mathf.Cos(rotX), sin = Mathf.Sin(rotX);
            Edged(material,
                new Vector3(x, z, y),
                new Vector3(sx, 0f, 0f),
                new Vector3(0f, sz * cos, -sz * sin),
                new Vector3(0f, sy * sin, sy * cos));
        }

        /// <summary>
        /// A cylinder centred at source <c>(x, y, z)</c> aligned along source axis
        /// (<c>0 = X</c>, <c>1 = Y</c>, <c>2 = Z</c>).
        /// </summary>
        public void CylinderAxis(Material material, float x, float y, float z, float radius, float height, int axis, int segments = 8) {
            if (radius <= 1e-4f || height <= 1e-4f) return;
            if (axis == 2) {
                Cylinder(material, new Vector3(x, z - height * .5f, y), radius, height, segments);
                return;
            }
            segments = Mathf.Max(3, ModelDetailTiers.Select(segments, Mathf.Max(6, segments / 2), Mathf.Max(4, segments / 4)));
            var bin = For(material);
            Vector3 centre = new Vector3(x, z, y);
            Vector3 dir = axis == 0 ? Vector3.right : Vector3.forward;
            Vector3 uAxis = axis == 0 ? Vector3.up : Vector3.right;
            Vector3 vAxis = Vector3.Cross(dir, uAxis);
            Vector3 p0 = centre - dir * (height * .5f);
            Vector3 p1 = centre + dir * (height * .5f);
            int start = bin.Vertices.Count;
            float circumference = 2f * Mathf.PI * radius;
            for (int ring = 0; ring < 2; ring++) {
                Vector3 origin = ring == 0 ? p0 : p1;
                float v = ring == 0 ? 0f : height;
                for (int i = 0; i < segments; i++) {
                    float a = i * Mathf.PI * 2f / segments;
                    bin.Vertices.Add(origin + (uAxis * Mathf.Cos(a) + vAxis * Mathf.Sin(a)) * radius);
                    bin.Uvs.Add(new Vector2(i / (float)segments * circumference, v));
                }
            }
            int endCentre = bin.Vertices.Count;
            bin.Vertices.Add(p1);
            bin.Uvs.Add(new Vector2(0f, height));
            int startCentre = bin.Vertices.Count;
            bin.Vertices.Add(p0);
            bin.Uvs.Add(Vector2.zero);
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                int lo = start + i, loNext = start + next;
                int hi = start + segments + i, hiNext = start + segments + next;
                Vector3 radial = (bin.Vertices[lo] - p0);
                Quad(bin, lo, loNext, hiNext, hi, radial);
                Triangle(bin, endCentre, hi, hiNext, dir);
                Triangle(bin, startCentre, loNext, lo, -dir);
            }
        }

        public const int FaceNegY = 0, FacePosY = 1, FaceNegX = 2, FacePosX = 3, FaceNegZ = 4, FacePosZ = 5;

        static Vector3 FacePoint(int face, float ox, float oy, float oz, float a, float b, float n) {
            switch (face) {
                case FaceNegY: return new Vector3(ox + a, oy - n, oz + b);
                case FacePosY: return new Vector3(ox + a, oy + n, oz + b);
                case FaceNegX: return new Vector3(ox - n, oy + a, oz + b);
                case FacePosX: return new Vector3(ox + n, oy + a, oz + b);
                case FaceNegZ: return new Vector3(ox + a, oy + b, oz - n);
                default:       return new Vector3(ox + a, oy + b, oz + n);
            }
        }

        static Vector3 FaceSizes(int face, float sa, float sb, float sn) {
            switch (face) {
                case FaceNegY:
                case FacePosY: return new Vector3(sa, sn, sb);
                case FaceNegX:
                case FacePosX: return new Vector3(sn, sa, sb);
                default:       return new Vector3(sa, sb, sn);
            }
        }

        static int FaceAxis(int face) => (face == FaceNegX || face == FacePosX) ? 0 : (face == FaceNegY || face == FacePosY) ? 1 : 2;

        public void FaceBox(Material material, int face, float ox, float oy, float oz, float a, float b, float nCenter, float sa, float sb, float sn) {
            if (sa <= 1e-4f || sb <= 1e-4f || sn <= 1e-4f) return;
            Box(material, FacePoint(face, ox, oy, oz, a, b, nCenter), FaceSizes(face, sa, sb, sn));
        }

        public void Seam(Material black, int face, float x, float y, float z, float spanA, float spanB, float depth = .0026f) {
            FaceBox(black, face, x, y, z, 0f, 0f, depth * .5f, spanA, spanB, depth);
        }

        public void Screw(Material steel, Material black, int face, float x, float y, float z, float radius = .0055f, float proud = .0036f) {
            float ringH = Mathf.Min(.0020f, proud * .52f);
            int axis = FaceAxis(face);
            Vector3 pRing = FacePoint(face, x, y, z, 0f, 0f, ringH * .5f);
            CylinderAxis(black, pRing.x, pRing.y, pRing.z, radius * 1.42f, ringH, axis, 8);
            Vector3 pHead = FacePoint(face, x, y, z, 0f, 0f, proud * .5f);
            CylinderAxis(steel, pHead.x, pHead.y, pHead.z, radius, proud, axis, 6);
            const float socketH = .0012f;
            Vector3 pSock = FacePoint(face, x, y, z, 0f, 0f, proud + socketH * .35f);
            CylinderAxis(black, pSock.x, pSock.y, pSock.z, radius * .44f, socketH, axis, 6);
        }

        public void CamLock(Material steel, Material black, int face, float x, float y, float z, float radius = .008f, float proud = .0032f) {
            if (ModelDetailTiers.IsLow()) return;
            int axis = FaceAxis(face);
            Vector3 pFlange = FacePoint(face, x, y, z, 0f, 0f, proud * .35f);
            CylinderAxis(black, pFlange.x, pFlange.y, pFlange.z, radius * 1.24f, proud * .7f, axis, 8);
            Vector3 pCore = FacePoint(face, x, y, z, 0f, 0f, proud * .55f);
            CylinderAxis(steel, pCore.x, pCore.y, pCore.z, radius, proud * 1.1f, axis, 10);
            FaceBox(black, face, x, y, z, 0f, 0f, proud + .0005f, radius * 1.05f, Mathf.Max(.0018f, radius * .26f), .0012f);
        }

        public void AccessHatch(Material darkSteel, Material steel, Material black, int face, float x, float y, float z,
            float widthA, float heightB, float proud = .0045f) {
            if (widthA <= .03f || heightB <= .03f) return;
            float gap = Mathf.Min(.0045f, Mathf.Min(widthA, heightB) * .045f);
            float gapD = proud * .48f;
            FaceBox(black, face, x, y, z, 0f, 0f, gapD * .5f, widthA + gap * 2f, heightB + gap * 2f, gapD);
            FaceBox(darkSteel, face, x, y, z, 0f, 0f, proud * .5f, widthA, heightB, proud);
            if (ModelDetailTiers.IsLow()) return;
            int axisB = (face == FaceNegZ || face == FacePosZ) ? 1 : 2;
            float hingeLen = Mathf.Min(.036f, heightB * .22f);
            float hingeR = Mathf.Min(.0045f, proud * .95f);
            float hingeN = proud + hingeR * .45f;
            for (int i = 0; i < 2; i++) {
                float frac = (i - .5f) * .62f;
                Vector3 hp = FacePoint(face, x, y, z, -widthA * .5f - gap * .35f, frac * heightB, hingeN);
                CylinderAxis(darkSteel, hp.x, hp.y, hp.z, hingeR * 1.15f, hingeLen * .62f, axisB, 8);
                CylinderAxis(steel, hp.x, hp.y, hp.z, hingeR * .72f, hingeLen, axisB, 8);
            }
            float lockR = Mathf.Min(.0085f, Mathf.Min(widthA, heightB) * .09f);
            float lockInset = Mathf.Min(.028f, Mathf.Min(widthA, heightB) * .22f);
            Vector3 lp = FacePoint(face, x, y, z, widthA * .5f - lockInset, 0f, proud);
            CamLock(steel, black, face, lp.x, lp.y, lp.z, lockR, Mathf.Min(.0028f, proud * 1.15f));
        }

        public void Nameplate(Material darkSteel, Material steel, Material black, int face, float x, float y, float z,
            float widthA, float heightB, float proud = .0026f) {
            if (ModelDetailTiers.IsLow()) return;
            FaceBox(black, face, x, y, z, 0f, 0f, proud * .35f, widthA + .004f, heightB + .004f, proud * .7f);
            FaceBox(steel, face, x, y, z, 0f, 0f, proud * .55f, widthA, heightB, proud * 1.1f);
            FaceBox(darkSteel, face, x, y, z, 0f, heightB * .24f, proud + .0005f, widthA * .74f, heightB * .14f, .0008f);
            FaceBox(black, face, x, y, z, -widthA * .10f, -heightB * .08f, proud + .0005f, widthA * .54f, heightB * .08f, .0008f);
            FaceBox(black, face, x, y, z, -widthA * .16f, -heightB * .26f, proud + .0005f, widthA * .42f, heightB * .08f, .0008f);
        }

        /// <summary>
        /// One structural member between two **source-axis** points, `width` metres square
        /// (`RoofModel.ts:member`): its long axis follows the member, so a diagonal rib is a
        /// real diagonal beam rather than an axis-aligned box.
        /// </summary>
        public void Member(Material material, Vector3 from, Vector3 to, float width) {
            var a = new Vector3(from.x, from.z, from.y);
            var b = new Vector3(to.x, to.z, to.y);
            var delta = b - a;
            if (delta.sqrMagnitude < 1e-8f) return;
            var up = delta;
            var reference = Mathf.Abs(Vector3.Dot(up.normalized, Vector3.right)) > .9f ? Vector3.up : Vector3.right;
            var side = Vector3.Cross(up, reference).normalized * width;
            var other = Vector3.Cross(up, side).normalized * width;
            Edged(material, (a + b) * .5f, side, up, other);
        }

        /// <summary>
        /// A round column standing on <paramref name="bottom"/> along local up
        /// (`CANOPY_POST_RADIUS` posts and the 粗柱's shaft). Sides and both caps are wound
        /// outward from the ring, so the shaft shades as a cylinder rather than a prism.
        /// </summary>
        public void Cylinder(Material material, Vector3 bottom, float radius, float height, int segments) {
            if (radius <= 0f || height <= 0f) return;
            segments = Mathf.Max(3, ModelDetailTiers.Select(segments, Mathf.Max(6, segments / 2), Mathf.Max(4, segments / 4)));
            var bin = For(material);
            int start = bin.Vertices.Count;
            float circumference = 2f * Mathf.PI * radius;
            for (int ring = 0; ring < 2; ring++) {
                float y = ring == 0 ? 0f : height;
                for (int i = 0; i < segments; i++) {
                    float a = i * Mathf.PI * 2f / segments;
                    bin.Vertices.Add(bottom + new Vector3(Mathf.Cos(a) * radius, y, Mathf.Sin(a) * radius));
                    bin.Uvs.Add(new Vector2(i / (float)segments * circumference, y));
                }
            }
            int topCentre = bin.Vertices.Count;
            bin.Vertices.Add(bottom + new Vector3(0f, height, 0f));
            bin.Uvs.Add(new Vector2(0f, height));
            int bottomCentre = bin.Vertices.Count;
            bin.Vertices.Add(bottom);
            bin.Uvs.Add(Vector2.zero);
            for (int i = 0; i < segments; i++) {
                int next = (i + 1) % segments;
                int lo = start + i, loNext = start + next;
                int hi = start + segments + i, hiNext = start + segments + next;
                var radial = new Vector3(bin.Vertices[lo].x - bottom.x, 0f, bin.Vertices[lo].z - bottom.z);
                Quad(bin, lo, loNext, hiNext, hi, radial);
                Triangle(bin, topCentre, hi, hiNext, Vector3.up);
                Triangle(bin, bottomCentre, loNext, lo, Vector3.down);
            }
        }

        void Quad(Bin bin, int a, int b, int c, int d, Vector3 outward) {
            var p0 = bin.Vertices[a];
            var p1 = bin.Vertices[b];
            var p2 = bin.Vertices[c];
            var p3 = bin.Vertices[d];
            if (Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), outward) < 0f) {
                bin.Triangles.Add(a); bin.Triangles.Add(c); bin.Triangles.Add(b);
                bin.Triangles.Add(a); bin.Triangles.Add(d); bin.Triangles.Add(c);
            } else {
                bin.Triangles.Add(a); bin.Triangles.Add(b); bin.Triangles.Add(c);
                bin.Triangles.Add(a); bin.Triangles.Add(c); bin.Triangles.Add(d);
            }
        }

        void Triangle(Bin bin, int a, int b, int c, Vector3 outward) {
            var p0 = bin.Vertices[a];
            var p1 = bin.Vertices[b];
            var p2 = bin.Vertices[c];
            if (Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), outward) < 0f) {
                bin.Triangles.Add(a); bin.Triangles.Add(c); bin.Triangles.Add(b);
            } else {
                bin.Triangles.Add(a); bin.Triangles.Add(b); bin.Triangles.Add(c);
            }
        }

        /// <summary>Emit one mesh per material under <paramref name="parent"/>.</summary>
        public void Emit(Transform parent, List<Mesh> owned, string name) {
            for (int b = 0; b < bins.Count; b++) {
                var bin = bins[b];
                if (bin.Triangles.Count == 0 || bin.Material == null) continue;
                var mesh = new Mesh { name = name + " " + b, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                mesh.SetVertices(bin.Vertices);
                mesh.SetTriangles(bin.Triangles, 0);
                mesh.SetUVs(0, bin.Uvs);
                mesh.RecalculateNormals();
                mesh.RecalculateBounds();
                var part = new GameObject(name + " " + b, typeof(MeshFilter), typeof(MeshRenderer));
                part.transform.SetParent(parent, false);
                part.GetComponent<MeshFilter>().sharedMesh = mesh;
                var renderer = part.GetComponent<MeshRenderer>();
                renderer.sharedMaterial = bin.Material;
                owned?.Add(mesh);
            }
        }
    }

    /// <summary>
    /// The station-world renderer for the two structure families. It owns `roof` and
    /// `pillar`, builds each from the committed document's saved dimensions, finish and
    /// turn, and registers one record per module by stable id — so the roof's parts land
    /// on the `Roof` visibility role (Hide Roof and the section plane reach them) and a
    /// pillar's parts carry its storey bands.
    /// </summary>
    public sealed class StationStructureModuleRenderer : StationModuleGroupRenderer, IStationLocalViewRenderer {
        protected override string Group => StationModuleClaims.Structure;
        public override string Role => StationModuleClaims.Structure;

        /// <summary>One line per built roof: the variant, its bay size and the parts drawn.</summary>
        public List<string> RoofNotes { get; } = new List<string>();
        /// <summary>One line per built pillar: its size, height, datum and the parts drawn.</summary>
        public List<string> PillarNotes { get; } = new List<string>();
        /// <summary>One line per built hanger: its mount, span, bar top and endpoint backing.</summary>
        public List<string> HangerNotes { get; } = new List<string>();

        sealed class StructureWorldCache {
            public StationWorldView World;
            public readonly Dictionary<long, HashSet<string>> RoofHangersByColumn = new Dictionary<long, HashSet<string>>();
            public readonly Dictionary<long, HashSet<string>> PillarsByColumn = new Dictionary<long, HashSet<string>>();
            public readonly Dictionary<string, List<Mesh>> MeshesByModuleId = new Dictionary<string, List<Mesh>>(StringComparer.Ordinal);
        }

        sealed class StagedStructureDelta : IStationLocalRendererStage {
            readonly WorldState state;
            readonly StructureWorldCache cache;
            readonly HashSet<string> retiredIds;
            readonly List<(ModuleFacts Module, string Kind, GameObject Root, List<Mesh> Meshes, StationViewRecord Record, long[] EndpointColumns, long? PillarColumn)> staged;
            bool committed;

            public StagedStructureDelta(
                WorldState state,
                StructureWorldCache cache,
                HashSet<string> retiredIds,
                List<(ModuleFacts Module, string Kind, GameObject Root, List<Mesh> Meshes, StationViewRecord Record, long[] EndpointColumns, long? PillarColumn)> staged) {
                this.state = state;
                this.cache = cache;
                this.retiredIds = retiredIds;
                this.staged = staged;
            }

            public void Commit(StationWorldView world, StationLocalViewCommit commit) {
                committed = true;
                if (retiredIds.Count > 0) {
                    world.RetireRecordsWhere(rec => rec.Role == StationModuleClaims.Structure && retiredIds.Contains(rec.ModuleId),
                        commit, retireViewObjects: true);
                    state.Modules.RemoveAll(m => retiredIds.Contains(m.ModuleId));
                    foreach (var id in retiredIds) {
                        state.ById.Remove(id);
                        if (cache.MeshesByModuleId.TryGetValue(id, out var oldMeshes)) {
                            cache.MeshesByModuleId.Remove(id);
                            for (int i = 0; i < oldMeshes.Count; i++) {
                                var m = oldMeshes[i];
                                if (m == null) continue;
                                state.Meshes.Remove(m);
                                commit.RetiredMeshes.Add(m);
                            }
                        }
                    }
                    foreach (var pair in cache.RoofHangersByColumn) {
                        pair.Value.RemoveWhere(id => retiredIds.Contains(id));
                    }
                    foreach (var pair in cache.PillarsByColumn) {
                        pair.Value.RemoveWhere(id => retiredIds.Contains(id));
                    }
                }

                var roleRoot = world.RoleRoot(StationModuleClaims.Structure);
                for (int i = 0; i < staged.Count; i++) {
                    var item = staged[i];
                    item.Root.transform.SetParent(roleRoot, false);
                    var built = new BuiltModule {
                        ModuleId = item.Module.Id,
                        Type = item.Module.Type,
                        View = item.Root,
                        Key = "generated:" + item.Kind,
                    };
                    state.Modules.Add(built);
                    if (!string.IsNullOrEmpty(item.Module.Id)) {
                        state.ById[item.Module.Id] = built;
                        cache.MeshesByModuleId[item.Module.Id] = item.Meshes;
                    }
                    state.Meshes.AddRange(item.Meshes);
                    if (item.EndpointColumns != null && !string.IsNullOrEmpty(item.Module.Id)) {
                        for (int c = 0; c < item.EndpointColumns.Length; c++) {
                            long col = item.EndpointColumns[c];
                            if (!cache.RoofHangersByColumn.TryGetValue(col, out var set)) {
                                cache.RoofHangersByColumn[col] = set = new HashSet<string>(StringComparer.Ordinal);
                            }
                            set.Add(item.Module.Id);
                        }
                    }
                    if (item.PillarColumn.HasValue && !string.IsNullOrEmpty(item.Module.Id)) {
                        long col = item.PillarColumn.Value;
                        if (!cache.PillarsByColumn.TryGetValue(col, out var set)) {
                            cache.PillarsByColumn[col] = set = new HashSet<string>(StringComparer.Ordinal);
                        }
                        set.Add(item.Module.Id);
                    }
                    world.AddLocalRecord(item.Record, commit);
                }
                state.Count = state.Modules.Count;
            }

            public void Dispose() {
                if (committed) return;
                for (int i = 0; i < staged.Count; i++) {
                    var item = staged[i];
                    for (int m = 0; m < item.Meshes.Count; m++) {
                        if (item.Meshes[m] != null) Destroy(item.Meshes[m]);
                    }
                    if (item.Root != null) Destroy(item.Root);
                }
                staged.Clear();
            }
        }

        readonly List<StructureWorldCache> worldCaches = new List<StructureWorldCache>();

        StructureWorldCache WorldCacheOf(StationWorldView world) {
            for (int i = worldCaches.Count - 1; i >= 0; i--) {
                if (worldCaches[i].World == world) return worldCaches[i];
            }
            return null;
        }

        void PurgeWorldCaches() {
            for (int i = worldCaches.Count - 1; i >= 0; i--) {
                if (worldCaches[i].World == null || worldCaches[i].World.IsDisposed) worldCaches.RemoveAt(i);
            }
        }

        public override void Release() {
            base.Release();
            PurgeWorldCaches();
        }

        sealed class HangerBackingIndex {
            readonly StationIndex index;
            readonly Dictionary<long, List<int>> solidColumns;
            readonly List<ModuleFacts> roofs = new List<ModuleFacts>();

            public HangerBackingIndex(StationIndex stationIndex, IReadOnlyList<StationCellRecord> cells, ModuleFacts[] station) {
                index = stationIndex;
                if (index != null) {
                    var roofMods = index.ModulesOfType("roof");
                    for (int i = 0; i < roofMods.Count; i++) {
                        if (roofMods[i]?.Facts != null) roofs.Add(roofMods[i].Facts);
                    }
                    return;
                }
                solidColumns = new Dictionary<long, List<int>>();
                if (cells != null) {
                    for (int i = 0; i < cells.Count; i++) {
                        var cell = cells[i];
                        if (cell == null || !cell.IsSolid) continue;
                        long key = ColumnKey(cell.X, cell.Y);
                        if (!solidColumns.TryGetValue(key, out var zs)) {
                            zs = new List<int>();
                            solidColumns[key] = zs;
                        }
                        zs.Add(cell.Z);
                    }
                }
                if (station != null) {
                    for (int i = 0; i < station.Length; i++) {
                        var module = station[i];
                        if (module != null && string.Equals(module.Type, "roof", StringComparison.Ordinal)) {
                            roofs.Add(module);
                        }
                    }
                }
            }

            public double? RoofZ(ModuleFacts hanger, int x, int y) {
                double barTop = hanger.Z + 1d + StationStructureGeometry.HangerBarTop;
                double? backing = null;
                if (index != null) {
                    var b = index.Bounds;
                    if (!b.IsEmpty && x >= b.MinX && x <= b.MaxX && y >= b.MinY && y <= b.MaxY) {
                        int minZ = Math.Max(b.MinZ, (int)Math.Ceiling(barTop - 1e-9));
                        for (int z = minZ; z <= b.MaxZ; z++) {
                            var cell = index.GetCell(x, y, z);
                            if (cell != null && cell.IsSolid) {
                                backing = z;
                                break;
                            }
                        }
                    }
                } else if (solidColumns != null && solidColumns.TryGetValue(ColumnKey(x, y), out var zs)) {
                    for (int i = 0; i < zs.Count; i++) {
                        int z = zs[i];
                        if (z >= barTop && (!backing.HasValue || z < backing.Value)) backing = z;
                    }
                }
                for (int i = 0; i < roofs.Count; i++) {
                    if (!StationStructureGeometry.TryRoofBackingAt(roofs[i], x, y, out double z)) continue;
                    if (z >= barTop && (!backing.HasValue || z < backing.Value)) backing = z;
                }
                return backing;
            }

            static long ColumnKey(int x, int y) => ((long)(x + 32768) << 20) | (long)(y + 32768);
        }

        protected override void BuildGroup(StationViewBuildContext context, ModuleFacts[] station, WorldState state) {
            PurgeWorldCaches();
            var worldCache = new StructureWorldCache { World = context.World };
            worldCaches.Add(worldCache);
            RoofNotes.Clear();
            PillarNotes.Clear();
            HangerNotes.Clear();
            StationMaterials palette = null;
            HangerBackingIndex hangerBacking = null;
            var grid = StationLevelGrid.FromDocument(context.Document);
            for (int i = 0; i < station.Length; i++) {
                var module = station[i];
                if (module == null || !Owns(module.Type)) continue;
                // The shared palette is minted for the first structure module only: a station with
                // neither a roof, pillar nor hanger pays nothing for this renderer.
                if (palette == null && context.Shader != null) {
                    palette = state.Palette ?? new StationMaterials(context.Shader);
                    if (state.Palette == null) {
                        state.Palette = palette;
                        for (int slot = 0; slot < StationMaterials.Colours.Length; slot++) state.Materials.Add(palette[slot]);
                    }
                }
                int meshesBefore = state.Meshes.Count;
                if (string.Equals(module.Type, "roof", StringComparison.Ordinal)) {
                    BuildRoof(context, module, state, palette, grid);
                } else if (string.Equals(module.Type, "hanger", StringComparison.Ordinal)) {
                    if (hangerBacking == null) hangerBacking = new HangerBackingIndex(context.Index, context.Document?.Cells, station);
                    BuildHanger(context, module, hangerBacking, state, palette, grid);
                } else {
                    BuildPillar(context, module, station, state, palette, grid);
                }
                RecordModuleCache(worldCache, module, state, meshesBefore);
            }
        }

        static void RecordModuleCache(StructureWorldCache cache, ModuleFacts module, WorldState state, int meshesBefore) {
            if (cache == null || string.IsNullOrEmpty(module?.Id)) return;
            var meshes = new List<Mesh>(Math.Max(0, state.Meshes.Count - meshesBefore));
            for (int m = meshesBefore; m < state.Meshes.Count; m++) meshes.Add(state.Meshes[m]);
            cache.MeshesByModuleId[module.Id] = meshes;
            if (string.Equals(module.Type, "hanger", StringComparison.Ordinal)) {
                if (!string.Equals(module.Config.Text("mount"), "post", StringComparison.Ordinal)) {
                    var run = StationStructureGeometry.HangerCells(module);
                    int width = Math.Max(1, module.Width);
                    int[] endpoints = { 0, width - 1 };
                    for (int e = 0; e < endpoints.Length; e++) {
                        var cell = run[endpoints[e]];
                        long col = StationLocalDeltaContext.PackColumn(cell.X, cell.Y);
                        if (!cache.RoofHangersByColumn.TryGetValue(col, out var set)) {
                            cache.RoofHangersByColumn[col] = set = new HashSet<string>(StringComparer.Ordinal);
                        }
                        set.Add(module.Id);
                    }
                }
            } else if (string.Equals(module.Type, "pillar", StringComparison.Ordinal)) {
                long col = StationLocalDeltaContext.PackColumn(module.X, module.Y);
                if (!cache.PillarsByColumn.TryGetValue(col, out var set)) {
                    cache.PillarsByColumn[col] = set = new HashSet<string>(StringComparer.Ordinal);
                }
                set.Add(module.Id);
            }
        }

        static void AddRoofFootprintColumns(StationModuleRecord roof, HashSet<long> columns) {
            if (roof == null || columns == null) return;
            int width = Math.Max(1, roof.Width), depth = Math.Max(1, roof.Depth);
            int rotation = ((roof.Rotation % 4) + 4) % 4;
            for (int i = 0; i < width; i++) {
                for (int j = 0; j < depth; j++) {
                    int dx, dy;
                    switch (rotation) {
                        case 1: dx = -j; dy = i; break;
                        case 2: dx = -i; dy = -j; break;
                        case 3: dx = j; dy = -i; break;
                        default: dx = i; dy = j; break;
                    }
                    columns.Add(StationLocalDeltaContext.PackColumn(roof.X + dx, roof.Y + dy));
                }
            }
        }

        static void AddBridgeTrackColumns(StationModuleRecord track, HashSet<long> columns) {
            if (track == null || columns == null) return;
            var cells = StationFootprints.TrackCells(track);
            for (int i = 0; i < cells.Length; i++) {
                columns.Add(StationLocalDeltaContext.PackColumn((int)Math.Round(cells[i].X), (int)Math.Round(cells[i].Y)));
            }
        }

        public override bool TryStageLocalDelta(
            StationLocalDeltaContext context,
            out IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            var state = StateOf(context.World);
            if (state == null) {
                fallbackReason = "no-structure-state";
                return false;
            }
            var cache = WorldCacheOf(context.World);
            if (cache == null) {
                if (state.Modules.Count > 0) {
                    fallbackReason = "no-structure-world-cache";
                    return false;
                }
                cache = new StructureWorldCache { World = context.World };
                worldCaches.Add(cache);
            }

            var removedIds = new HashSet<string>(StringComparer.Ordinal);
            var dirtyIds = new HashSet<string>(StringComparer.Ordinal);
            HashSet<long> dirtyRoofColumns = null;
            HashSet<long> dirtyBridgeColumns = null;
            HashSet<(int X, int Y, int Z)> touchedSurfaceCells = null;
            var delta = context.Delta;

            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (!context.PrevIndex.TryGetModule(id, out var oldMod) || oldMod == null) continue;
                if (StationSurfaceRules.IsSurface(oldMod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((oldMod.X, oldMod.Y, oldMod.Z));
                    continue;
                }
                if (string.Equals(oldMod.Type, "track", StringComparison.Ordinal) && oldMod.Config.Bool("bridge")) {
                    AddBridgeTrackColumns(oldMod, dirtyBridgeColumns ??= new HashSet<long>());
                    continue;
                }
                if (!Owns(oldMod.Type)) continue;
                removedIds.Add(id);
                if (string.Equals(oldMod.Type, "roof", StringComparison.Ordinal)) {
                    AddRoofFootprintColumns(oldMod, dirtyRoofColumns ??= new HashSet<long>());
                }
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                if (StationSurfaceRules.IsSurface(mod.Type)) {
                    (touchedSurfaceCells ??= new HashSet<(int, int, int)>()).Add((mod.X, mod.Y, mod.Z));
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevSurf) && prevSurf != null) {
                        touchedSurfaceCells.Add((prevSurf.X, prevSurf.Y, prevSurf.Z));
                    }
                    continue;
                }
                if (string.Equals(mod.Type, "track", StringComparison.Ordinal)) {
                    if (mod.Config.Bool("bridge")) {
                        AddBridgeTrackColumns(mod, dirtyBridgeColumns ??= new HashSet<long>());
                    }
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevTrack) && prevTrack != null &&
                        string.Equals(prevTrack.Type, "track", StringComparison.Ordinal) && prevTrack.Config.Bool("bridge")) {
                        AddBridgeTrackColumns(prevTrack, dirtyBridgeColumns ??= new HashSet<long>());
                    }
                    continue;
                }
                if (!Owns(mod.Type)) continue;
                dirtyIds.Add(mod.Id);
                if (string.Equals(mod.Type, "roof", StringComparison.Ordinal)) {
                    AddRoofFootprintColumns(mod, dirtyRoofColumns ??= new HashSet<long>());
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevRoof) && prevRoof != null &&
                        string.Equals(prevRoof.Type, "roof", StringComparison.Ordinal)) {
                        AddRoofFootprintColumns(prevRoof, dirtyRoofColumns);
                    }
                }
            }

            if (context.CellsChanged && cache.RoofHangersByColumn.Count > 0) {
                foreach (long col in context.TouchedColumns) {
                    if (!cache.RoofHangersByColumn.TryGetValue(col, out var ids)) continue;
                    foreach (var id in ids) {
                        if (!removedIds.Contains(id) && context.NextIndex.TryGetModule(id, out _)) {
                            dirtyIds.Add(id);
                        }
                    }
                }
            }

            if (dirtyRoofColumns != null && cache.RoofHangersByColumn.Count > 0) {
                foreach (long col in dirtyRoofColumns) {
                    if (!cache.RoofHangersByColumn.TryGetValue(col, out var ids)) continue;
                    foreach (var id in ids) {
                        if (!removedIds.Contains(id) && context.NextIndex.TryGetModule(id, out _)) {
                            dirtyIds.Add(id);
                        }
                    }
                }
            }

            if (dirtyBridgeColumns != null && cache.PillarsByColumn.Count > 0) {
                foreach (long col in dirtyBridgeColumns) {
                    if (!cache.PillarsByColumn.TryGetValue(col, out var ids)) continue;
                    foreach (var id in ids) {
                        if (!removedIds.Contains(id) && context.NextIndex.TryGetModule(id, out _)) {
                            dirtyIds.Add(id);
                        }
                    }
                }
            }

            if (touchedSurfaceCells != null && touchedSurfaceCells.Count > 0) {
                foreach (var structType in new[] { "pillar", "hanger" }) {
                    var list = context.NextIndex.ModulesOfType(structType);
                    for (int i = 0; i < list.Count; i++) {
                        var m = list[i];
                        if (m == null || removedIds.Contains(m.Id) || dirtyIds.Contains(m.Id)) continue;
                        if (StationOutdoorSurfaceLift.OverlapsAnyCell(m.Facts, m, touchedSurfaceCells)) {
                            dirtyIds.Add(m.Id);
                        }
                    }
                }
            }

            if (removedIds.Count == 0 && dirtyIds.Count == 0) return true;

            if (dirtyIds.Count > 0 && state.Palette == null && context.World.Shader != null) {
                state.Palette = new StationMaterials(context.World.Shader);
                for (int slot = 0; slot < StationMaterials.Colours.Length; slot++) state.Materials.Add(state.Palette[slot]);
            }

            HangerBackingIndex backing = null;
            var grid = StationLevelGrid.FromDocument(context.NextDocument);
            var retiredIds = new HashSet<string>(removedIds, StringComparer.Ordinal);
            var staged = new List<(ModuleFacts Module, string Kind, GameObject Root, List<Mesh> Meshes, StationViewRecord Record, long[] EndpointColumns, long? PillarColumn)>(dirtyIds.Count);

            try {
                foreach (var id in dirtyIds) {
                    retiredIds.Add(id);
                    if (!context.NextIndex.TryGetModule(id, out var record) || record == null || !Owns(record.Type)) continue;
                    var module = record.Facts;
                    StructureParts parts;
                    string kind;
                    bool turn = true;
                    long[] endpointCols = null;
                    long? pillarCol = null;

                    if (string.Equals(module.Type, "roof", StringComparison.Ordinal)) {
                        kind = "roof";
                        parts = BuildRoofParts(module, context.World.Shader, state, state.Palette,
                            context.ReportUnresolved, out _, out _, out _, out _);
                    } else if (string.Equals(module.Type, "pillar", StringComparison.Ordinal)) {
                        kind = "pillar";
                        parts = BuildPillarParts(module, context.NextIndex, null, context.World.Shader, state, state.Palette,
                            context.ReportUnresolved, out bool thick, out _, out _, out _);
                        turn = thick;
                        pillarCol = StationLocalDeltaContext.PackColumn(module.X, module.Y);
                    } else {
                        kind = "hanger";
                        backing ??= new HangerBackingIndex(context.NextIndex, null, null);
                        parts = BuildHangerParts(module, backing, context.World.Shader, state, state.Palette,
                            context.ReportUnresolved, out _);
                        if (!string.Equals(module.Config.Text("mount"), "post", StringComparison.Ordinal)) {
                            var run = StationStructureGeometry.HangerCells(module);
                            int width = Math.Max(1, module.Width);
                            endpointCols = new[] {
                                StationLocalDeltaContext.PackColumn(run[0].X, run[0].Y),
                                StationLocalDeltaContext.PackColumn(run[width - 1].X, run[width - 1].Y),
                            };
                        }
                    }

                    var root = new GameObject((string.IsNullOrEmpty(module.Id) ? kind : module.Id) + " " + kind);
                    root.transform.SetParent(context.StagingRoot, false);
                    float lift = StationOutdoorSurfaceLift.ForIndex(context.NextIndex).LiftOf(module, record);
                    root.transform.SetPositionAndRotation(
                        StationCoordinates.Point(new Vector3(module.X + .5f, module.Y + .5f, (float)module.ExactZ + 1f + lift)) + ModulePlacement.AnchorOffset(module) + ModulePlacement.AlignWorldOffset(module),
                        turn ? ModulePlacement.Rotation(module) : (module.Axis != 0 ? ModulePlacement.Rotation(module.Axis / 90.0) : Quaternion.identity));
                    var meshes = new List<Mesh>(4);
                    parts.Emit(root.transform, meshes, kind);
                    AttachHangerPostShadowFoot(root, module);
                    var bands = StationModuleLevels.Of(module, grid);
                    int levelMin = bands.Length > 0 ? bands[0] : module.Z;
                    int levelMax = bands.Length > 0 ? bands[bands.Length - 1] : levelMin;
                    bool hasBounds = TryDocumentBounds(root.transform, context.World.Root, out var bounds);
                    var viewRecord = new StationViewRecord {
                        Role = Role,
                        ModuleId = module.Id,
                        Part = kind,
                        View = root,
                        Bounds = hasBounds ? bounds : BoxOf(module),
                        HasBounds = true,
                        LevelMin = levelMin,
                        LevelMax = levelMax,
                        LevelBands = bands,
                    };
                    StationEditTrace.AddInstantiatedPrefab();
                    staged.Add((module, kind, root, meshes, viewRecord, endpointCols, pillarCol));
                }
                stage = new StagedStructureDelta(state, cache, retiredIds, staged);
                return true;
            } catch {
                for (int i = 0; i < staged.Count; i++) {
                    for (int m = 0; m < staged[i].Meshes.Count; m++) {
                        if (staged[i].Meshes[m] != null) Destroy(staged[i].Meshes[m]);
                    }
                    if (staged[i].Root != null) Destroy(staged[i].Root);
                }
                throw;
            }
        }

        /* ------------------------------------------------------------- preview */

        /// <summary>
        /// Build a placement/move/extension ghost for `pillar`, `roof`, or `hanger` through the
        /// exact same geometry builders the live station renderer uses — so a thick pillar is a
        /// round cylinder with collars, a slim pillar sits at its 9-spot offset, a roof bay keeps
        /// its authored width/depth/truss/canopy/plateSnap shape, and a hanger stretches its rods
        /// to the ceiling backing above.
        /// </summary>
        public static bool TryBuildPreview(ModuleFacts module, StationIndex index, Transform parent,
            Material ghostMaterial, out GameObject root, out List<Mesh> meshes) {
            root = null;
            meshes = null;
            if (module == null || parent == null || ghostMaterial == null) return false;
            StructureParts parts;
            string kind;
            bool turn = true;
            if (string.Equals(module.Type, "pillar", StringComparison.Ordinal)) {
                kind = "pillar";
                parts = BuildPillarPartsCore(module, index, null, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, false, out bool thick, out _, out _);
                turn = thick;
            } else if (string.Equals(module.Type, "roof", StringComparison.Ordinal)) {
                kind = "roof";
                parts = BuildRoofPartsCore(module, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, ghostMaterial, false, out _, out _, out _);
            } else if (string.Equals(module.Type, "hanger", StringComparison.Ordinal)) {
                kind = "hanger";
                var backing = new HangerBackingIndex(index, index?.Document?.Cells, null);
                parts = BuildHangerPartsCore(module, backing, ghostMaterial, ghostMaterial, ghostMaterial, false, out _);
            } else {
                return false;
            }
            if (parts.Triangles == 0) return false;
            root = new GameObject("ghost " + (string.IsNullOrEmpty(module.Id) ? kind : module.Id) + " " + kind);
            root.transform.SetParent(parent, false);
            float lift = StationOutdoorSurfaceLift.ForIndex(index).LiftOf(module);
            root.transform.SetPositionAndRotation(
                StationCoordinates.Point(new Vector3(module.X + .5f, module.Y + .5f, (float)module.ExactZ + 1f + lift)) + ModulePlacement.AnchorOffset(module) + ModulePlacement.AlignWorldOffset(module),
                turn ? ModulePlacement.Rotation(module) : (module.Axis != 0 ? ModulePlacement.Rotation(module.Axis / 90.0) : Quaternion.identity));
            meshes = new List<Mesh>(4);
            parts.Emit(root.transform, meshes, kind);
            foreach (var r in root.GetComponentsInChildren<Renderer>(true)) {
                if (r == null) continue;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                r.receiveShadows = false;
            }
            return meshes.Count > 0;
        }

        static Material HardwareBlackMaterial(Shader shader, WorldState state, Material fallback) {
            if (state != null) {
                for (int i = 0; i < state.Materials.Count; i++) {
                    var existing = state.Materials[i];
                    if (existing != null && string.Equals(existing.name, "structure-hardware-black", StringComparison.Ordinal))
                        return existing;
                }
            }
            if (shader == null) return fallback;
            var mat = new Material(shader) {
                name = "structure-hardware-black",
                color = new Color32(0x1b, 0x1e, 0x24, 255),
            };
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", .25f);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", .08f);
            state?.Materials.Add(mat);
            return mat;
        }

        StructureParts BuildHangerParts(ModuleFacts module, HangerBackingIndex backing, Shader shader, WorldState state,
            StationMaterials palette, Action<string, string, string, string> reportUnresolved, out string endpointSummary) {
            var steel = palette != null ? palette[StationMaterials.Steel] : null;
            if (!steel) steel = FinishMaterial(shader, state, StationStructureGeometry.DefaultRoofFinish, reportUnresolved);
            var darkSteel = palette != null ? palette[StationMaterials.Dark] : steel;
            if (!darkSteel) darkSteel = steel;
            var black = HardwareBlackMaterial(shader, state, darkSteel);
            return BuildHangerPartsCore(module, backing, steel, darkSteel, black, true, out endpointSummary);
        }

        static StructureParts BuildHangerPartsCore(ModuleFacts module, HangerBackingIndex backing,
            Material steel, Material darkSteel, Material black, bool detailed, out string endpointSummary) {
            var parts = new StructureParts();
            int width = Math.Max(1, module.Width);
            string mount = module.Config.Text("mount");
            bool isRoof = string.Equals(mount, "roof", StringComparison.Ordinal);
            bool isPost = string.Equals(mount, "post", StringComparison.Ordinal);
            float barTop = isRoof ? StationStructureGeometry.HangerBarTop : StationStructureGeometry.HangerPostBarTop;
            float barDepth = StationStructureGeometry.HangerBarDepth;
            float barBottom = barTop - barDepth;
            float barMidZ = barTop - barDepth * .5f;
            float centre = (width - 1) * .5f;
            if (!darkSteel) darkSteel = steel;
            if (!black) black = darkSteel;

            parts.Box(steel,
                new Vector3(centre, 0f, barMidZ),
                new Vector3(width, barDepth, barDepth));

            if (detailed) {
                float flangeLen = width;
                for (int s = -1; s <= 1; s += 2) {
                    float sy = s * (barDepth * .5f + .005f);
                    parts.Box(steel, new Vector3(centre, sy, barTop - .007f), new Vector3(flangeLen, .010f, .014f));
                    parts.Box(steel, new Vector3(centre, sy, barBottom + .007f), new Vector3(flangeLen, .010f, .014f));
                    int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                    float fy = s * (barDepth * .5f);
                    parts.Seam(black, face, centre, fy, barMidZ, width - .02f, .024f, .0030f);
                    parts.FaceBox(darkSteel, face, centre, fy, barTop - .022f, 0f, 0f, .0025f, width - .01f, .010f, .005f);
                    parts.FaceBox(darkSteel, face, centre, fy, barBottom + .022f, 0f, 0f, .0025f, width - .01f, .010f, .005f);
                }
                // Heavy bolted end-cap closure plates extending ±0.036 m so end-cell TVs seat cleanly underneath.
                for (int endIdx = 0; endIdx < 2; endIdx++) {
                    float endX = endIdx == 0 ? -.5f : width - .5f;
                    int sign = endIdx == 0 ? -1 : 1;
                    int face = endIdx == 0 ? StructureParts.FaceNegX : StructureParts.FacePosX;
                    parts.Box(darkSteel, new Vector3(endX + sign * .014f, 0f, barMidZ), new Vector3(.028f, barDepth + .020f, barDepth));
                    parts.FaceBox(black, face, endX + sign * .028f, 0f, barMidZ, 0f, 0f, .0015f, barDepth + .004f, barDepth - .014f, .003f);
                    parts.Box(steel, new Vector3(endX + sign * .032f, 0f, barMidZ), new Vector3(.008f, barDepth - .004f, barDepth - .020f));
                    for (int syi = -1; syi <= 1; syi += 2) {
                        for (int szi = -1; szi <= 1; szi += 2) {
                            parts.Screw(steel, black, face, endX + sign * .036f, syi * .072f, barMidZ + szi * .062f, .0055f, .0032f);
                        }
                    }
                }
                // Structural bolted splice flanges every 2 m along the crossbar span.
                for (float sx = 1.5f; sx < width - 1f; sx += 2f) {
                    parts.Box(black, new Vector3(sx, 0f, barMidZ), new Vector3(.004f, barDepth + .022f, barDepth - .002f));
                    for (int dxi = -1; dxi <= 1; dxi += 2) {
                        parts.Box(darkSteel, new Vector3(sx + dxi * .011f, 0f, barMidZ), new Vector3(.018f, barDepth + .024f, barDepth - .002f));
                    }
                    for (int s = -1; s <= 1; s += 2) {
                        int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                        float fy = s * (barDepth * .5f + .012f);
                        for (int dxi = -1; dxi <= 1; dxi += 2) {
                            for (int szi = -1; szi <= 1; szi += 2) {
                                parts.Screw(steel, black, face, sx + dxi * .011f, fy, barMidZ + szi * .056f, .0048f, .0024f);
                            }
                        }
                    }
                }
                // Top wiring inspection covers seated cleanly on the beam top.
                int coverCount = isPost ? 2 : Math.Max(0, width - 2);
                for (int ci = 0; ci < coverCount; ci++) {
                    float cx = isPost ? (ci == 0 ? .5f : width - 1.5f) : (ci + 1f);
                    parts.FaceBox(black, StructureParts.FacePosZ, cx, 0f, barTop, 0f, 0f, .0012f, .34f, .128f, .0024f);
                    parts.FaceBox(darkSteel, StructureParts.FacePosZ, cx, 0f, barTop, 0f, 0f, .0024f, .328f, .116f, .0028f);
                    for (int dxi = -1; dxi <= 1; dxi += 2) {
                        for (int dyi = -1; dyi <= 1; dyi += 2) {
                            parts.Screw(steel, black, StructureParts.FacePosZ, cx + dxi * .140f, dyi * .040f, barTop + .0038f, .0040f, .0018f);
                        }
                    }
                }
            }

            if (isPost) {
                float postX = (width - 1) / 2;
                float postW = StationStructureGeometry.HangerPostWidth;
                float py = StationStructureGeometry.HangerPostOffset;
                parts.Box(steel,
                    new Vector3(postX, py, StationStructureGeometry.HangerPostBarTop * .5f),
                    new Vector3(postW, postW, StationStructureGeometry.HangerPostBarTop));
                parts.Box(steel,
                    new Vector3(postX, py, .025f),
                    new Vector3(.36f, .36f, .05f));
                if (detailed) {
                    parts.Box(darkSteel, new Vector3(postX, py, .055f), new Vector3(.28f, .28f, .012f));
                    parts.Box(darkSteel, new Vector3(postX, py, .088f), new Vector3(postW + .036f, postW + .036f, .054f));
                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                        for (int syi = -1; syi <= 1; syi += 2) {
                            parts.CylinderAxis(steel, postX + sxi * .138f, py + syi * .138f, .053f, .014f, .006f, 2, 8);
                            parts.CylinderAxis(steel, postX + sxi * .138f, py + syi * .138f, .062f, .0095f, .012f, 2, 6);
                        }
                    }
                    for (int s = -1; s <= 1; s += 2) {
                        parts.Box(darkSteel, new Vector3(postX + s * .125f, py, .11f), new Vector3(.07f, .018f, .12f));
                        parts.Box(darkSteel, new Vector3(postX, py + s * .125f, .11f), new Vector3(.018f, .07f, .12f));
                    }
                    float postHalf = postW * .5f;
                    parts.Seam(black, StructureParts.FaceNegX, postX - postHalf, py, 1.50f, .016f, StationStructureGeometry.HangerPostBarTop - .34f, .0028f);
                    parts.Seam(black, StructureParts.FacePosX, postX + postHalf, py, 1.50f, .016f, StationStructureGeometry.HangerPostBarTop - .34f, .0028f);
                    parts.AccessHatch(darkSteel, steel, black, StructureParts.FacePosY, postX, py + postHalf, .72f, .11f, .26f, .0045f);
                    parts.Nameplate(darkSteel, steel, black, StructureParts.FacePosY, postX, py + postHalf, 1.02f, .072f, .044f, .0026f);
                    for (int s = -1; s <= 1; s += 2) {
                        float sx = s * .102f;
                        int face = s < 0 ? StructureParts.FaceNegX : StructureParts.FacePosX;
                        parts.Box(darkSteel, new Vector3(postX + sx, .085f, barMidZ - .055f), new Vector3(.016f, .19f, .14f));
                        parts.Screw(steel, black, face, postX + sx + s * .008f, .14f, barMidZ - .06f, .0052f, .0030f);
                        parts.Screw(steel, black, face, postX + sx + s * .008f, .02f, barMidZ - .02f, .0052f, .0030f);
                    }
                    parts.Box(darkSteel, new Vector3(postX, py, barBottom - .085f), new Vector3(postW + .032f, postW + .032f, .036f));
                    parts.Box(darkSteel, new Vector3(postX, py, barTop - .003f), new Vector3(postW + .040f, postW + .040f, .014f));
                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                        for (int syi = -1; syi <= 1; syi += 2) {
                            parts.Screw(steel, black, StructureParts.FacePosZ, postX + sxi * .072f, py + syi * .072f, barTop + .004f, .0045f, .0020f);
                        }
                    }
                }
                endpointSummary = "post";
            } else {
                var run = StationStructureGeometry.HangerCells(module);
                int[] endpoints = { 0, width - 1 };
                double end0 = 0, end1 = 0;
                for (int e = 0; e < endpoints.Length; e++) {
                    int index = endpoints[e];
                    var cell = run[index];
                    double roofZ = backing.RoofZ(module, cell.X, cell.Y) ?? (module.Z + 5d);
                    if (e == 0) end0 = roofZ; else end1 = roofZ;
                    float height = Mathf.Max(0f, (float)(roofZ - (module.Z + 1d + barTop)));
                    float rodHeight = Mathf.Max(0f, height - StationCeilingMounts.CeilingMountClearance - .001f);
                    if (rodHeight > 0f) {
                        parts.Box(steel, new Vector3(index, 0f, barTop + rodHeight * .5f), new Vector3(.08f, .08f, rodHeight));
                    }
                    if (!detailed) {
                        parts.Box(steel, new Vector3(index, 0f, barTop), new Vector3(.3f, .3f, .04f));
                    } else {
                        // Bolted top saddle + side cheek plates + clevis ears + cross-bolt + locknut.
                        parts.Box(darkSteel, new Vector3(index, 0f, barTop + .009f), new Vector3(.24f, .24f, .018f));
                        for (int sxi = -1; sxi <= 1; sxi += 2) {
                            for (int syi = -1; syi <= 1; syi += 2) {
                                parts.CylinderAxis(steel, index + sxi * .086f, syi * .086f, barTop + .020f, .010f, .004f, 2, 8);
                                parts.CylinderAxis(steel, index + sxi * .086f, syi * .086f, barTop + .025f, .0068f, .008f, 2, 6);
                            }
                        }
                        for (int s = -1; s <= 1; s += 2) {
                            float sy = s * (barDepth * .5f + .012f);
                            int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                            parts.Box(darkSteel, new Vector3(index, sy, barTop - .028f), new Vector3(.18f, .010f, .072f));
                            for (int sxi = -1; sxi <= 1; sxi += 2) {
                                parts.Screw(steel, black, face, index + sxi * .056f, sy + s * .005f, barTop - .036f, .0052f, .0028f);
                            }
                        }
                        if (height > .06f) {
                            for (int s = -1; s <= 1; s += 2) {
                                parts.Box(darkSteel, new Vector3(index, s * .048f, barTop + .044f), new Vector3(.104f, .014f, .052f));
                            }
                            parts.CylinderAxis(steel, index, 0f, barTop + .045f, .009f, .128f, 1, 6);
                            parts.CylinderAxis(steel, index, 0f, barTop + .080f, .062f, .016f, 2, 6);
                        }
                        if (height > .14f) {
                            float topZ = barTop + height;
                            float plateH = .033f - StationCeilingMounts.CeilingMountClearance;
                            parts.Box(darkSteel, new Vector3(index, 0f, topZ - StationCeilingMounts.CeilingMountClearance - plateH * .5f), new Vector3(.26f, .26f, plateH));
                            for (int sxi = -1; sxi <= 1; sxi += 2) {
                                for (int syi = -1; syi <= 1; syi += 2) {
                                    parts.CylinderAxis(steel, index + sxi * .092f, syi * .092f, topZ - .035f, .011f, .005f, 2, 8);
                                    parts.CylinderAxis(steel, index + sxi * .092f, syi * .092f, topZ - .041f, .0075f, .010f, 2, 6);
                                }
                            }
                            parts.CylinderAxis(darkSteel, index, 0f, topZ - .044f, .072f, .022f, 2, 8);
                            parts.CylinderAxis(steel, index, 0f, topZ - .060f, .062f, .014f, 2, 6);
                        }
                        if (height >= .85f) {
                            float midRodZ = barTop + height * .5f;
                            parts.CylinderAxis(darkSteel, index, 0f, midRodZ, .060f, .090f, 2, 6);
                            for (int s = -1; s <= 1; s += 2) {
                                parts.CylinderAxis(steel, index, 0f, midRodZ + s * .054f, .056f, .014f, 2, 6);
                            }
                        }
                    }
                }
                endpointSummary = "roofZ=" + end0.ToString("0.###", CultureInfo.InvariantCulture) + "," +
                    end1.ToString("0.###", CultureInfo.InvariantCulture);
            }
            return parts;
        }

        /// <summary>The world's finish library, acquired on first need like the cell mesher's.</summary>
        Material FinishMaterial(Shader shader, WorldState state, string id, Action<string, string, string, string> reportUnresolved) {
            if (state.Finishes == null && shader != null) {
                state.Finishes = StationCellRenderer.AcquireLibrary(shader);
            }
            var material = state.Finishes != null ? state.Finishes.For(id) : null;
            if (material) return material;
            if (!finishMissingReported) {
                finishMissingReported = true;
                reportUnresolved?.Invoke("finish-library-missing", "structure", id,
                    "the station finish library is not staged, so '" + id +
                    "' resolves to the palette; run `node tools/unity-assets/export-station-finishes.mjs --stage unity/Assets/Resources/StationFinishes`.");
            }
            return null;
        }

        bool finishMissingReported;

        /* ------------------------------------------------------------------ roof */

        StructureParts BuildRoofParts(ModuleFacts module, Shader shader, WorldState state, StationMaterials palette,
            Action<string, string, string, string> reportUnresolved,
            out string variant, out string finishId, out float length, out float width) {
            finishId = module.Config.Text("finish");
            if (finishId.Length == 0) finishId = StationStructureGeometry.DefaultRoofFinish;
            var sheet = FinishMaterial(shader, state, finishId, reportUnresolved);
            if (!sheet && palette != null) sheet = palette[StationMaterials.Platform];
            var bottomFinishId = module.Config.Text("bottomFinish");
            var bottomSheet = bottomFinishId.Length > 0 && !string.Equals(bottomFinishId, finishId, StringComparison.Ordinal)
                ? FinishMaterial(shader, state, bottomFinishId, reportUnresolved) ?? sheet
                : sheet;
            var steel = palette != null ? palette[StationMaterials.Steel] : null;
            if (!steel) steel = sheet;
            var darkSteel = palette != null ? palette[StationMaterials.Dark] : steel;
            if (!darkSteel) darkSteel = steel;
            var black = module.Config.Text("variant") == "solar"
                ? SolarCellMaterial(shader, state, darkSteel) : HardwareBlackMaterial(shader, state, darkSteel);
            return BuildRoofPartsCore(module, sheet, bottomSheet, steel, darkSteel, black, palette?[StationMaterials.Glass], true, out variant, out length, out width);
        }

        static StructureParts BuildRoofPartsCore(ModuleFacts module, Material sheet, Material bottomSheet, Material steel,
            Material darkSteel, Material black, Material glass, bool detailed,
            out string variant, out float length, out float width) {
            bool isRoofTiles = string.Equals(StationFinishIds.BaseId(module.Config.Text("finish")), "roof.tile", StringComparison.Ordinal);
            var parts = new StructureParts();
            length = Math.Max(1, module.Width);
            width = Math.Max(1, module.Depth);
            variant = module.Config.Text("variant");
            if (!bottomSheet) bottomSheet = sheet;
            if (!steel) steel = sheet;
            if (!darkSteel) darkSteel = steel;
            if (!black) black = darkSteel;

            var section = StationRoofRules.Section(variant);
            if (section != null) {
                BuildStationRoof(parts, section, variant, length, width, sheet, steel, darkSteel,
                    glass ? glass : darkSteel, black, detailed);
                return parts;
            }

            // The source's local frame: `x` along the run, `y` across, `z` up. `centreX` and
            // `crestY` are the run's centre line; the eave is just inside the footprint.
            float centreX = (length - 1f) * .5f;
            float crestY = (width - 1f) * .5f;
            float eaveY = width - .5f;
            if (variant.Length == 0) {
                float plateZ = StationStructureGeometry.FlatRoofZ(module.Config.Text("plateSnap"));
                parts.BoxWithBottom(sheet, bottomSheet, new Vector3(centreX, crestY, plateZ),
                    new Vector3(length, width, StationStructureGeometry.RoofThickness));
                if (detailed) {
                    float zTop = plateZ + StationStructureGeometry.RoofThickness * .5f;
                    float zBot = plateZ - StationStructureGeometry.RoofThickness * .5f;
                    for (int ix = 0; ix < (int)length; ix++) {
                        for (int iy = 0; iy < (int)width; iy++) {
                            parts.FaceBox(black, StructureParts.FaceNegZ, ix, iy, zBot, 0f, .482f, .0010f, .964f, .012f, .0020f);
                            parts.FaceBox(black, StructureParts.FaceNegZ, ix, iy, zBot, 0f, -.482f, .0010f, .964f, .012f, .0020f);
                            parts.FaceBox(black, StructureParts.FaceNegZ, ix, iy, zBot, -.482f, 0f, .0010f, .012f, .952f, .0020f);
                            parts.FaceBox(black, StructureParts.FaceNegZ, ix, iy, zBot, .482f, 0f, .0010f, .012f, .952f, .0020f);
                            parts.FaceBox(darkSteel, StructureParts.FaceNegZ, ix, iy, zBot, 0f, .456f, .0014f, .924f, .016f, .0028f);
                            parts.FaceBox(darkSteel, StructureParts.FaceNegZ, ix, iy, zBot, 0f, -.456f, .0014f, .924f, .016f, .0028f);
                            parts.FaceBox(darkSteel, StructureParts.FaceNegZ, ix, iy, zBot, -.456f, 0f, .0014f, .016f, .896f, .0028f);
                            parts.FaceBox(darkSteel, StructureParts.FaceNegZ, ix, iy, zBot, .456f, 0f, .0014f, .016f, .896f, .0028f);
                            for (int sxi = -1; sxi <= 1; sxi += 2) {
                                for (int syi = -1; syi <= 1; syi += 2) {
                                    parts.Screw(steel, black, StructureParts.FaceNegZ, ix + sxi * .425f, iy + syi * .425f, zBot, .0055f, .0016f);
                                }
                            }
                            parts.FaceBox(black, StructureParts.FacePosZ, ix, iy, zTop, 0f, .484f, .0008f, .968f, .010f, .0016f);
                            parts.FaceBox(black, StructureParts.FacePosZ, ix, iy, zTop, 0f, -.484f, .0008f, .968f, .010f, .0016f);
                            parts.FaceBox(black, StructureParts.FacePosZ, ix, iy, zTop, -.484f, 0f, .0008f, .010f, .958f, .0016f);
                            parts.FaceBox(black, StructureParts.FacePosZ, ix, iy, zTop, .484f, 0f, .0008f, .010f, .958f, .0016f);
                        }
                    }
                }
            } else {
                bool canopy = string.Equals(variant, "canopy", StringComparison.Ordinal);
                float drop = canopy ? StationStructureGeometry.CanopyRoofDrop : 0f;
                float ridgeZ = StationStructureGeometry.TrussRoofRidge(width) - drop;
                float eaveZ = StationStructureGeometry.TrussRoofEave - drop;
                float localWidth = width;
                float upper(float y) => ridgeZ - (ridgeZ - eaveZ) * Mathf.Abs(y - crestY) / (localWidth * .5f);
                float lowerZ = StationStructureGeometry.TrussRoofBase + StationStructureGeometry.TrussRoofChord * .5f;
                float skin = StationStructureGeometry.TrussRoofSkin;
                // Two continuous sheet runs with the crest along the run's own axis. Each sheet
                // is tilted about that axis, so its eave and crest land on `upper()` exactly.
                for (int side = -1; side <= 1; side += 2) {
                    float y0 = side < 0 ? -.48f : crestY;
                    float y1 = side < 0 ? crestY : eaveY - .02f;
                    float z0 = upper(y0), z1 = upper(y1);
                    float angle = Mathf.Atan2(z1 - z0, y1 - y0);
                    float run = Mathf.Sqrt((y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0));
                    float cos = Mathf.Cos(angle), sin = Mathf.Sin(angle);
                    float sheetMidY = (y0 + y1) * .5f;
                    float sheetMidZ = (z0 + z1) * .5f + skin - skin * cos * .5f;
                    // Source (along, across, up) → Unity local: the across axis gains the
                    // slope and the thickness axis tips with it.
                    var centre = new Vector3(centreX, sheetMidZ, sheetMidY);
                    parts.Edged(sheet, centre,
                        new Vector3(length, 0f, 0f),
                        new Vector3(0f, skin * cos, -skin * sin),
                        new Vector3(0f, run * sin, run * cos));

                    if (detailed) {
                        // Standing-seam metal roof ribs every 0.5 m + underside ceiling liner seams.
                        float ny = -sin, nz = cos;
                        float ribLen = Mathf.Max(.2f, run - .14f);
                        float eaveShift = side < 0 ? -.04f : .04f;
                        float ribY = sheetMidY + eaveShift * cos + ny * (skin * .5f + .011f);
                        float ribZ = sheetMidZ + eaveShift * sin + nz * (skin * .5f + .011f);
                        float botSeamY = sheetMidY - ny * (skin * .5f + .002f);
                        float botSeamZ = sheetMidZ - nz * (skin * .5f + .002f);
                        for (float rx = -.25f; rx < length - .5f; rx += .5f) {
                            if (!isRoofTiles) {
                                parts.RotatedXBox(darkSteel, rx, ribY, ribZ, .024f, ribLen, .024f, angle);
                                parts.RotatedXBox(steel, rx, ribY + ny * .013f, ribZ + nz * .013f, .030f, ribLen, .006f, angle);
                            }
                            if (Mathf.Abs(Mathf.Repeat(rx + .25f, 1f)) < .01f) {
                                parts.RotatedXBox(black, rx, botSeamY, botSeamZ, .012f, run - .08f, .005f, angle);
                            }
                        }
                        // Stepped eave fascia & integrated box-gutter trim + 1 m splice clips.
                        float eaveEdgeY = side < 0 ? -.476f : eaveY - .024f;
                        float eaveEdgeZ = upper(eaveEdgeY) + skin * .58f;
                        parts.Box(darkSteel, new Vector3(centreX, eaveEdgeY, eaveEdgeZ), new Vector3(length, .034f, .112f));
                        parts.Box(steel, new Vector3(centreX, eaveEdgeY + side * .018f, eaveEdgeZ + .044f), new Vector3(length, .010f, .024f));
                        parts.Box(black, new Vector3(centreX, eaveEdgeY - side * .018f, eaveEdgeZ - .042f), new Vector3(length, .012f, .014f));
                        for (float fx = 0f; fx < length; fx += 1f) {
                            parts.Box(steel, new Vector3(fx, eaveEdgeY + side * .020f, eaveEdgeZ), new Vector3(.042f, .008f, .102f));
                        }
                    }
                }
                if (detailed) {
                    // Continuous bolted ridge cap flashing crowning the crest seam (strictly <= ridgeZ + skin).
                    float capZ = ridgeZ + skin - .016f;
                    parts.Box(darkSteel, new Vector3(centreX, crestY, capZ), new Vector3(length, .22f, .018f));
                    parts.Box(steel, new Vector3(centreX, crestY, capZ + .010f), new Vector3(length, .14f, .006f));
                    for (int s = -1; s <= 1; s += 2) {
                        parts.Box(black, new Vector3(centreX, crestY + s * .114f, capZ - .004f), new Vector3(length, .010f, .014f));
                    }
                    for (float rx = 0f; rx < length; rx += 1f) {
                        for (int s = -1; s <= 1; s += 2) {
                            parts.CylinderAxis(steel, rx, crestY + s * .075f, capZ + .013f, .007f, .005f, 2, 6);
                        }
                    }
                }
                if (!string.Equals(variant, "shell", StringComparison.Ordinal)) {
                    // Purlins follow the crest immediately below the shared skin.
                    for (float y = 0f; y < width; y += 1f) {
                        float pz = upper(y) - .1f;
                        parts.Box(steel, new Vector3(centreX, y, pz), new Vector3(length, .11f, .11f));
                        if (detailed) {
                            for (float x = 0f; x < length; x += 1f) {
                                parts.Box(darkSteel, new Vector3(x, y, pz), new Vector3(.046f, .132f, .128f));
                                for (int s = -1; s <= 1; s += 2) {
                                    parts.CylinderAxis(steel, x, y + s * .068f, pz, .007f, .008f, 1, 6);
                                }
                            }
                        }
                    }
                    if (canopy) {
                        foreach (var row in StationStructureGeometry.CanopyPostRows(width)) {
                            for (float x = 0f; x < length; x += 1f) {
                                float ridge = StationStructureGeometry.TrussRoofRidge(width);
                                float height = ridge - (ridge - StationStructureGeometry.TrussRoofEave) *
                                    Mathf.Abs(row - crestY) / (width * .5f) - StationStructureGeometry.CanopyRoofDrop - .1f;
                                float rPost = StationStructureGeometry.CanopyPostRadius;
                                parts.Cylinder(steel, new Vector3(x, 0f, row), rPost, Mathf.Max(0f, height), 24);
                                if (detailed && height > .35f) {
                                    parts.Box(darkSteel, new Vector3(x, row, .016f), new Vector3(.30f, .30f, .032f));
                                    parts.CylinderAxis(darkSteel, x, row, .056f, rPost + .026f, .052f, 2, 24);
                                    parts.CylinderAxis(black, x, row, .086f, rPost + .012f, .010f, 2, 24);
                                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                                        for (int syi = -1; syi <= 1; syi += 2) {
                                            parts.CylinderAxis(steel, x + sxi * .114f, row + syi * .114f, .035f, .013f, .006f, 2, 8);
                                            parts.CylinderAxis(steel, x + sxi * .114f, row + syi * .114f, .044f, .009f, .012f, 2, 6);
                                        }
                                    }
                                    for (int s = -1; s <= 1; s += 2) {
                                        parts.Box(darkSteel, new Vector3(x + s * .114f, row, .092f), new Vector3(.056f, .016f, .12f));
                                        parts.Box(darkSteel, new Vector3(x, row + s * .114f, .092f), new Vector3(.016f, .056f, .12f));
                                    }
                                    if (height > 1.8f) {
                                        parts.CylinderAxis(darkSteel, x, row, height * .55f, rPost + .012f, .028f, 2, 24);
                                        parts.CylinderAxis(black, x, row, height * .55f, rPost + .014f, .006f, 2, 24);
                                        parts.Box(black, new Vector3(x, row - rPost + .006f, .65f), new Vector3(.086f, .018f, .186f));
                                        parts.Box(darkSteel, new Vector3(x, row - rPost - .004f, .65f), new Vector3(.076f, .004f, .176f));
                                        for (int s = -1; s <= 1; s += 2) {
                                            parts.Screw(steel, black, StructureParts.FaceNegY, x, row - rPost - .006f, .65f + s * .072f, .0038f, .0020f);
                                        }
                                    }
                                    parts.Box(darkSteel, new Vector3(x, row, height - .014f), new Vector3(.24f, .24f, .024f));
                                    parts.CylinderAxis(darkSteel, x, row, height - .044f, rPost + .022f, .040f, 2, 24);
                                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                                        for (int syi = -1; syi <= 1; syi += 2) {
                                            parts.CylinderAxis(steel, x + sxi * .086f, row + syi * .086f, height - .032f, .009f, .012f, 2, 6);
                                        }
                                    }
                                    for (int s = -1; s <= 1; s += 2) {
                                        parts.Box(darkSteel, new Vector3(x + s * .100f, row, height - .076f), new Vector3(.048f, .016f, .10f));
                                    }
                                }
                            }
                        }
                    } else {
                        float chord = StationStructureGeometry.TrussRoofChord;
                        float localLength = length;
                        void ChordNode(float x, float y) {
                            if (!detailed) return;
                            parts.Box(darkSteel, new Vector3(x, y, lowerZ + .010f), new Vector3(.28f, chord + .036f, chord + .016f));
                            for (int s = -1; s <= 1; s += 2) {
                                int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                                float fy = y + s * (chord * .5f + .018f);
                                for (int dxi = -1; dxi <= 1; dxi += 2) {
                                    parts.Screw(steel, black, face, x + dxi * .095f, fy, lowerZ - .140f, .008f, .0045f);
                                    parts.Screw(steel, black, face, x + dxi * .095f, fy, lowerZ + .145f, .008f, .0045f);
                                }
                            }
                        }
                        void ChordDetailing(float y) {
                            if (!detailed) return;
                            for (float sx = 1.5f; sx < localLength - .8f; sx += 2f) {
                                parts.Box(black, new Vector3(sx, y, lowerZ + .012f), new Vector3(.008f, chord + .042f, chord + .020f));
                                for (int dxi = -1; dxi <= 1; dxi += 2) {
                                    parts.Box(darkSteel, new Vector3(sx + dxi * .016f, y, lowerZ + .012f), new Vector3(.024f, chord + .050f, chord + .022f));
                                }
                                for (int s = -1; s <= 1; s += 2) {
                                    int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                                    float fy = y + s * (chord * .5f + .025f);
                                    for (int dxi = -1; dxi <= 1; dxi += 2) {
                                        parts.Screw(steel, black, face, sx + dxi * .016f, fy, lowerZ - .135f, .007f, .0040f);
                                        parts.Screw(steel, black, face, sx + dxi * .016f, fy, lowerZ, .007f, .0040f);
                                        parts.Screw(steel, black, face, sx + dxi * .016f, fy, lowerZ + .140f, .007f, .0040f);
                                    }
                                }
                            }
                            for (int s = -1; s <= 1; s += 2) {
                                int face = s < 0 ? StructureParts.FaceNegY : StructureParts.FacePosY;
                                parts.Seam(black, face, centreX, y + s * chord * .5f, lowerZ, localLength - .04f, .026f, .004f);
                            }
                        }

                        if (string.Equals(variant, "tapered-truss", StringComparison.Ordinal)) {
                            // A closed triangular web: a heavy central chord, one upright per bay on
                            // the crest, mirrored ribs and end ties carrying the shell into it.
                            parts.Box(steel, new Vector3(centreX, crestY, lowerZ), new Vector3(length, chord, chord));
                            ChordDetailing(crestY);
                            var ribs = new List<float>();
                            for (float y = 0f; y < width * .5f; y += 2f) ribs.Add(y);
                            for (int r = 0; r < ribs.Count; r++) {
                                float y = ribs[r];
                                if (!ribs.Contains(width - 1f - y)) ribs.Add(width - 1f - y);
                            }
                            float crown = ridgeZ - .12f;
                            for (float x = 0f; x < length; x += 1f) {
                                ChordNode(x, crestY);
                                parts.Member(steel, new Vector3(x, crestY, lowerZ), new Vector3(x, crestY, crown), .14f);
                                if (detailed) parts.Box(darkSteel, new Vector3(x, crestY, ridgeZ - .16f), new Vector3(.20f, .22f, .14f));
                                foreach (var y in ribs) {
                                    parts.Member(steel, new Vector3(x, crestY, lowerZ), new Vector3(x, y, upper(y) - .12f), .12f);
                                    if (x < length - 1f)
                                        parts.Member(steel, new Vector3(x, crestY, lowerZ), new Vector3(x + 1f, y, upper(y) - .12f), .1f);
                                    if (detailed) parts.Box(darkSteel, new Vector3(x, y, upper(y) - .15f), new Vector3(.18f, .16f, .12f));
                                }
                                foreach (var y in new[] { 0f, width - 1f }) {
                                    parts.Member(steel, new Vector3(x, y, upper(y) - .12f), new Vector3(x, crestY, crown), .14f);
                                }
                            }
                        } else {
                            // The open web: longitudinal chords on the two edges and one run roughly
                            // every four metres, each carrying a triangular web.
                            var trussYs = new List<float> { 0f, width - 1f };
                            for (float y = 4f; y < width - 1f; y += 4f) trussYs.Add(y);
                            foreach (var y in trussYs) {
                                parts.Box(steel, new Vector3(centreX, y, lowerZ), new Vector3(length, chord, chord));
                                ChordDetailing(y);
                                for (float x = 0f; x < length; x += 1f) {
                                    ChordNode(x, y);
                                    parts.Member(steel, new Vector3(x, y, lowerZ), new Vector3(x, y, upper(y) - .12f), .1f);
                                    if (x < length - 1f)
                                        parts.Member(steel, new Vector3(x, y, lowerZ), new Vector3(x + 1f, y, upper(y) - .12f), .09f);
                                    if (detailed) {
                                        parts.Box(darkSteel, new Vector3(x, y, upper(y) - .15f), new Vector3(.20f, .14f, .12f));
                                        for (int s = -1; s <= 1; s += 2) {
                                            parts.CylinderAxis(steel, x, y + s * .074f, upper(y) - .15f, .008f, .010f, 1, 6);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            return parts;
        }

        static Material SolarCellMaterial(Shader shader, WorldState state, Material fallback) {
            if (!shader) return fallback;
            foreach (var existing in state.Materials)
                if (existing && existing.name == "structure-solar-cells") return existing;
            var cells = new Material(shader) { name = "structure-solar-cells", color = new Color32(40, 53, 106, 255) };
            if (cells.HasProperty("_Smoothness")) cells.SetFloat("_Smoothness", .58f);
            if (cells.HasProperty("_Metallic")) cells.SetFloat("_Metallic", .3f);
            state.Materials.Add(cells);
            return cells;
        }

        // Source axes are along, across, up. Shearing a panel by its rise joins
        // adjacent edges exactly, even on the near-vertical shoulders of a vault.
        static void BuildStationRoof(StructureParts parts, IReadOnlyList<(double T, double Z, bool Glass)> section,
            string variant, float length, float width, Material sheet, Material steel, Material dark,
            Material glass, Material cells, bool detailed) {
            float cx = (length - 1f) / 2f;
            bool low = ModelDetailTiers.IsLow();
            bool high = detailed && ModelDetailTiers.IsHigh();
            void Panel(Material mat, float x, float y, float z, float dx, float dy, float dz, float rise = 0f) {
                parts.Edged(mat, new Vector3(x, z, y), new Vector3(dx, 0, 0),
                    new Vector3(0, dz, 0), new Vector3(0, rise, dy));
            }

            for (int i = 1; i < section.Count; i++) {
                var a = section[i - 1];
                var b = section[i];
                float y = (float)(a.T + b.T) * width / 2 - .5f;
                float z = (float)(a.Z + b.Z) / 2;
                float dy = (float)(b.T - a.T) * width;
                float rise = (float)(b.Z - a.Z);
                Panel(a.Glass ? glass : sheet, cx, y, z + .06f, length, dy, StationStructureGeometry.TrussRoofSkin, rise);
                if (low) continue;
                for (int end = 0; end < 2; end++) {
                    float x = end == 0 ? -.425f : length - .575f;
                    Panel(steel, x, y, z - .105f, .15f, dy, .21f, rise);
                    Panel(dark, x, y, z + .14f, .065f, dy, .04f, rise);
                }
                if (a.Glass || (i >= 2 && section[i - 2].Glass))
                    Panel(dark, cx, (float)a.T * width - .5f, (float)a.Z + .06f, length - .08f, .055f, .18f);
                if (a.Glass) {
                    for (float x = .5f; x < length - .5f; x++) Panel(steel, x, y, z + .135f, .055f, dy, .03f, rise);
                } else if (high) {
                    for (float x = -.25f; x < length - .5f; x += .5f) Panel(steel, x, y, z + .134f, .026f, dy, .028f, rise);
                }
            }

            for (int side = -1; side <= 1; side += 2) {
                float edge = side < 0 ? -.5f : width - .5f;
                float eave = (float)section[side < 0 ? 0 : section.Count - 1].Z;
                if (!low) {
                    Panel(dark, cx, edge - side * .095f, eave - .16f, length - .04f, .12f, .18f);
                    Panel(steel, cx, edge - side * .025f, eave - .035f, length - .30f, .05f, .07f);
                    Panel(steel, cx, edge - side * .055f, eave - .28f, length - .04f, .11f, .06f);
                }
                float seat = edge - side * .5f;
                Panel(dark, cx, seat, 5.15f, length, .36f, .3f);
                if (low) {
                    float height = (float)StationRoofRules.BayUnderside(variant, width, seat) - 5.3f;
                    Panel(steel, cx, seat, 5.3f + height / 2, .2f, .2f, height);
                } else if (variant != "vault") {
                    foreach (float inset in new[] { .14f, width * .31f }) {
                        float end = edge - side * inset;
                        float top = (float)StationRoofRules.BayUnderside(variant, width, end) - .07f;
                        float dy = end - seat, dz = top - 5.21f;
                        parts.RotatedXBox(steel, cx, (seat + end) / 2, 5.21f + dz / 2,
                            inset == .14f ? .22f : .18f, Mathf.Sqrt(dy * dy + dz * dz), .18f, Mathf.Atan2(dz, dy));
                        Panel(steel, cx, end, top - .055f, length - .3f, .16f, .20f);
                    }
                    Panel(steel, cx, seat, 5.26f, .38f, .42f, .14f);
                }
                if (variant == "vault") {
                    int count = low ? 3 : high ? 11 : 6;
                    for (int j = 0; j < count; j++)
                        Panel(steel, cx, edge - side * .12f, 5.21f + j * 1.69f / (count - 1), length, .22f, .052f, -.09f * side);
                    if (!low) {
                        foreach (float x in new[] { -.425f, length - .575f })
                            Panel(dark, x, edge - side * .18f, 6.17f, .13f, .12f, 2.14f);
                        Panel(steel, cx, edge - side * .205f, 5.075f, length - .08f, .39f, .09f);
                    }
                } else if (variant == "solar") {
                    float depth = width * .25f;
                    float y = edge - side * width * .175f;
                    Panel(cells, cx, y, 8.76f, length - .18f, depth, .08f);
                    if (low) continue;
                    for (int s = -1; s <= 1; s += 2) {
                        Panel(steel, cx, y + s * depth / 2, 8.73f, length - .14f, .036f, .20f);
                        Panel(dark, cx, y + s * width * .14f, 8.28f, length - .36f, .13f, .5f);
                    }
                    for (int j = 0; j <= length; j++)
                        Panel(steel, -.4f + j * (length - .2f) / length, y, 8.809f, .024f, depth - .04f, .018f);
                    for (int j = 1; j < depth * 2; j++)
                        Panel(steel, cx, y - depth / 2 + j * .5f, 8.803f, length - .20f, .012f, .010f);
                }
            }
        }

        void BuildRoof(StationViewBuildContext context, ModuleFacts module, WorldState state,
            StationMaterials palette, StationLevelGrid grid) {
            var parts = BuildRoofParts(module, context.Shader, state, palette, context.ReportUnresolved,
                out var variant, out var finishId, out float length, out float width);
            Emit(context, state, module, grid, parts, "roof");
            RoofNotes.Add(module.Id + " variant=" + (variant.Length == 0 ? "flat" : variant) +
                " bay=" + length.ToString("0.##", CultureInfo.InvariantCulture) + "x" +
                width.ToString("0.##", CultureInfo.InvariantCulture) +
                " finish=" + finishId + " triangles=" + parts.Triangles);
        }

        /* ---------------------------------------------------------------- pillar */

        StructureParts BuildPillarParts(ModuleFacts module, StationIndex index, IReadOnlyList<ModuleFacts> station,
            Shader shader, WorldState state, StationMaterials palette,
            Action<string, string, string, string> reportUnresolved,
            out bool thick, out float h, out ModuleFacts bridge, out string finishId) {
            bool isThick = module.Config.Text("size") == "thick";
            string rawFinish = module.Config.Text("finish");
            finishId = rawFinish.Length > 0
                ? rawFinish
                : isThick ? StationStructureGeometry.DefaultRoofFinish : "darkSteel";
            var shaftMaterial = rawFinish.Length > 0 || isThick
                ? FinishMaterial(shader, state, rawFinish.Length > 0 ? rawFinish : StationStructureGeometry.DefaultRoofFinish, reportUnresolved) ?? (palette != null ? palette[StationMaterials.Platform] : null)
                : palette != null ? palette[StationMaterials.Dark] : null;
            var collarMaterial = palette != null ? palette[StationMaterials.Steel] : shaftMaterial;
            if (!shaftMaterial) shaftMaterial = collarMaterial;
            if (!collarMaterial) collarMaterial = shaftMaterial;
            var darkSteel = palette != null ? palette[StationMaterials.Dark] : collarMaterial;
            if (!darkSteel) darkSteel = collarMaterial;
            var black = HardwareBlackMaterial(shader, state, darkSteel);
            return BuildPillarPartsCore(module, index, station, shaftMaterial, collarMaterial, darkSteel, black, true, out thick, out h, out bridge);
        }

        static StructureParts BuildPillarPartsCore(ModuleFacts module, StationIndex index, IReadOnlyList<ModuleFacts> station,
            Material shaftMaterial, Material collarMaterial, Material darkSteel, Material black, bool detailed,
            out bool thick, out float h, out ModuleFacts bridge) {
            var parts = new StructureParts();
            thick = module.Config.Text("size") == "thick";
            float w = StationStructureGeometry.PillarWidth(module);
            var offset = StationStructureGeometry.PillarOffset(module);
            bridge = index != null
                ? StationStructureGeometry.BridgeFor(module, index)
                : StationStructureGeometry.BridgeFor(module, station);
            h = bridge != null
                // `bridge.z − BRIDGE_DECK_DEPTH − mod.z − 1`: the shaft meets the deck's underside.
                ? bridge.Z - StationStructureGeometry.BridgeDeckDepth - module.Z - 1f
                : StationStructureGeometry.PillarHeight(module);
            if (h < .1f) h = .1f;
            if (!shaftMaterial) shaftMaterial = collarMaterial;
            if (!collarMaterial) collarMaterial = shaftMaterial;
            if (!darkSteel) darkSteel = collarMaterial;
            if (!black) black = darkSteel;
            // The group's own origin is the cell centre at the pillar's floor top; a 细柱's
            // saved `rot` selects its in-cell spot, so it is applied once, here.
            var origin = new Vector3(offset.x, 0f, offset.y);
            if (thick) {
                // A round shaft recessed beneath its collars, so no face is coincident.
                if (h > .2f)
                    parts.Cylinder(shaftMaterial, origin + new Vector3(0f, .1f, 0f), w * .5f - .01f, h - .2f, 32);
                parts.Cylinder(collarMaterial, origin + new Vector3(0f, Mathf.Max(.05f, Mathf.Min(h - .05f, 0f)) - .05f, 0f), w * .5f, .1f, 32);
                if (h > .1f)
                    parts.Cylinder(collarMaterial, origin + new Vector3(0f, Mathf.Max(.05f, Mathf.Min(h - .05f, h)) - .05f, 0f), w * .5f, .1f, 32);
                if (detailed && h > .35f) {
                    float rShaft = w * .5f - .01f;
                    parts.CylinderAxis(black, offset.x, offset.y, .109f, rShaft + .005f, .018f, 2, 32);
                    parts.CylinderAxis(darkSteel, offset.x, offset.y, .126f, rShaft + .008f, .016f, 2, 32);
                    parts.CylinderAxis(black, offset.x, offset.y, h - .109f, rShaft + .005f, .018f, 2, 32);
                    parts.CylinderAxis(darkSteel, offset.x, offset.y, h - .126f, rShaft + .008f, .016f, 2, 32);
                    for (int endIdx = 0; endIdx < 2; endIdx++) {
                        float bz = endIdx == 0 ? .134f : h - .134f;
                        float dir = endIdx == 0 ? 1f : -1f;
                        for (int i = 0; i < 12; i++) {
                            float a = i * Mathf.PI * 2f / 12f;
                            parts.CylinderAxis(collarMaterial, offset.x + Mathf.Cos(a) * (rShaft + .004f),
                                offset.y + Mathf.Sin(a) * (rShaft + .004f), bz + dir * .004f, .0055f, .008f, 2, 6);
                        }
                    }
                    for (float rz = 2f; rz < h - .6f; rz += 2f) {
                        parts.CylinderAxis(black, offset.x, offset.y, rz, rShaft + .005f, .012f, 2, 32);
                        parts.CylinderAxis(collarMaterial, offset.x, offset.y, rz + .010f, rShaft + .007f, .008f, 2, 32);
                    }
                    if (h >= 1.5f) {
                        float hatchY = offset.y - rShaft;
                        parts.Box(black, new Vector3(offset.x, hatchY + .004f, .72f), new Vector3(.168f, .014f, .258f));
                        parts.Box(darkSteel, new Vector3(offset.x, hatchY - .0035f, .72f), new Vector3(.156f, .005f, .246f));
                        for (int sxi = -1; sxi <= 1; sxi += 2) {
                            for (int szi = -1; szi <= 1; szi += 2) {
                                parts.Screw(collarMaterial, black, StructureParts.FaceNegY, offset.x + sxi * .062f, hatchY - .006f, .72f + szi * .104f, .0042f, .0020f);
                            }
                        }
                        parts.CamLock(collarMaterial, black, StructureParts.FaceNegY, offset.x + .052f, hatchY - .006f, .72f, .0075f, .0022f);
                    }
                }
            } else {
                // A slim shaft stays inside its steel collars; `rot` already placed it.
                float shaftStart = .1f;
                float shaftEnd = Mathf.Max(shaftStart, h - .1f);
                float shaftH = shaftEnd - shaftStart;
                float shaftWidth = w - .08f;
                if (shaftH > 0f) {
                    float mid = (shaftStart + shaftEnd) * .5f;
                    parts.Box(shaftMaterial, new Vector3(offset.x, offset.y, mid),
                        new Vector3(shaftWidth, shaftWidth, shaftH));
                }
                foreach (var z in new[] { 0f, h }) {
                    parts.Box(collarMaterial, new Vector3(offset.x, offset.y, Mathf.Max(.05f, Mathf.Min(h - .05f, z))),
                        new Vector3(w, w, .1f));
                }
                if (detailed && h > .30f) {
                    float cx = offset.x, cy = offset.y;
                    float halfShaft = shaftWidth * .5f;
                    parts.Box(black, new Vector3(cx, cy, .107f), new Vector3(shaftWidth + .016f, shaftWidth + .016f, .014f));
                    parts.Box(darkSteel, new Vector3(cx, cy, .122f), new Vector3(shaftWidth + .028f, shaftWidth + .028f, .016f));
                    parts.Box(black, new Vector3(cx, cy, h - .107f), new Vector3(shaftWidth + .016f, shaftWidth + .016f, .014f));
                    parts.Box(darkSteel, new Vector3(cx, cy, h - .122f), new Vector3(shaftWidth + .028f, shaftWidth + .028f, .016f));
                    for (int sxi = -1; sxi <= 1; sxi += 2) {
                        for (int syi = -1; syi <= 1; syi += 2) {
                            parts.CylinderAxis(collarMaterial, cx + sxi * .124f, cy + syi * .124f, .103f, .012f, .006f, 2, 8);
                            parts.CylinderAxis(collarMaterial, cx + sxi * .124f, cy + syi * .124f, .111f, .0085f, .010f, 2, 6);
                            parts.CylinderAxis(collarMaterial, cx + sxi * .124f, cy + syi * .124f, h - .103f, .012f, .006f, 2, 8);
                            parts.CylinderAxis(collarMaterial, cx + sxi * .124f, cy + syi * .124f, h - .111f, .0085f, .010f, 2, 6);
                        }
                    }
                    if (h > .55f) {
                        for (int s = -1; s <= 1; s += 2) {
                            parts.Box(darkSteel, new Vector3(cx + s * .126f, cy, .155f), new Vector3(.036f, .016f, .11f));
                            parts.Box(darkSteel, new Vector3(cx, cy + s * .126f, .155f), new Vector3(.016f, .036f, .11f));
                            parts.Box(darkSteel, new Vector3(cx + s * .126f, cy, h - .155f), new Vector3(.036f, .016f, .11f));
                            parts.Box(darkSteel, new Vector3(cx, cy + s * .126f, h - .155f), new Vector3(.016f, .036f, .11f));
                        }
                    }
                    if (shaftH > .30f) {
                        float midZ = (shaftStart + shaftEnd) * .5f;
                        float stripH = shaftH - .08f;
                        int[] faces = { StructureParts.FaceNegY, StructureParts.FacePosY, StructureParts.FaceNegX, StructureParts.FacePosX };
                        for (int fi = 0; fi < faces.Length; fi++) {
                            int face = faces[fi];
                            bool isY = face == StructureParts.FaceNegY || face == StructureParts.FacePosY;
                            int sign = (face == StructureParts.FaceNegY || face == StructureParts.FaceNegX) ? -1 : 1;
                            float ox = isY ? cx : cx + sign * halfShaft;
                            float oy = isY ? cy + sign * halfShaft : cy;
                            for (int s = -1; s <= 1; s += 2) {
                                parts.FaceBox(black, face, ox, oy, midZ, s * (halfShaft - .018f), 0f, .0014f, .007f, stripH, .0028f);
                            }
                            if (face == StructureParts.FaceNegY && h >= 1.5f) {
                                float lowerBot = shaftStart + .04f;
                                if (.50f > lowerBot + .06f)
                                    parts.FaceBox(collarMaterial, face, ox, oy, (lowerBot + .50f) * .5f, 0f, 0f, .0018f, .012f, .50f - lowerBot, .0036f);
                                float upperTop = shaftEnd - .04f;
                                if (upperTop > 1.04f + .06f)
                                    parts.FaceBox(collarMaterial, face, ox, oy, (1.04f + upperTop) * .5f, 0f, 0f, .0018f, .012f, upperTop - 1.04f, .0036f);
                            } else {
                                parts.FaceBox(collarMaterial, face, ox, oy, midZ, 0f, 0f, .0018f, .012f, stripH, .0036f);
                            }
                        }
                        for (float sz = 1.5f; sz < h - .5f; sz += 1.5f) {
                            parts.Box(black, new Vector3(cx, cy, sz), new Vector3(shaftWidth + .010f, shaftWidth + .010f, .008f));
                            parts.Box(collarMaterial, new Vector3(cx, cy, sz + .008f), new Vector3(shaftWidth + .014f, shaftWidth + .014f, .006f));
                        }
                    }
                    if (h >= 2.8f) {
                        float spZ = h * .5f;
                        parts.Box(black, new Vector3(cx, cy, spZ), new Vector3(shaftWidth + .026f, shaftWidth + .026f, .005f));
                        for (int s = -1; s <= 1; s += 2) {
                            parts.Box(collarMaterial, new Vector3(cx, cy, spZ + s * .024f), new Vector3(shaftWidth + .032f, shaftWidth + .032f, .038f));
                        }
                        float boltOff = halfShaft + .016f;
                        int[] faces = { StructureParts.FaceNegY, StructureParts.FacePosY, StructureParts.FaceNegX, StructureParts.FacePosX };
                        for (int fi = 0; fi < faces.Length; fi++) {
                            int face = faces[fi];
                            bool isY = face == StructureParts.FaceNegY || face == StructureParts.FacePosY;
                            int sign = (face == StructureParts.FaceNegY || face == StructureParts.FaceNegX) ? -1 : 1;
                            float bx = isY ? cx : cx + sign * boltOff;
                            float by = isY ? cy + sign * boltOff : cy;
                            for (int ai = -1; ai <= 1; ai += 2) {
                                for (int dzi = -1; dzi <= 1; dzi += 2) {
                                    parts.Screw(collarMaterial, black, face, isY ? bx + ai * .062f : bx, isY ? by : by + ai * .062f, spZ + dzi * .024f, .0046f, .0026f);
                                }
                            }
                        }
                    }
                    if (h >= 1.5f) {
                        parts.AccessHatch(darkSteel, collarMaterial, black, StructureParts.FaceNegY, cx, cy - halfShaft, .68f, .132f, .25f, .0045f);
                        parts.Nameplate(darkSteel, collarMaterial, black, StructureParts.FaceNegY, cx, cy - halfShaft, .96f, .076f, .044f, .0024f);
                    }
                }
            }
            return parts;
        }

        void BuildPillar(StationViewBuildContext context, ModuleFacts module, ModuleFacts[] station, WorldState state,
            StationMaterials palette, StationLevelGrid grid) {
            var parts = BuildPillarParts(module, context.Index, station, context.Shader, state, palette,
                context.ReportUnresolved, out bool thick, out float h, out var bridge, out var finishId);
            // `placeLocal(mod.cfg.size === 'slim' ? { ...mod, rot: 0 } : mod)`: a slim pillar's
            // in-cell spot is its turn, so the model must not turn about the origin as well.
            bool turn = thick;
            Emit(context, state, module, grid, parts, "pillar", turn);
            PillarNotes.Add(module.Id + " size=" + (thick ? "thick" : "slim") +
                " height=" + h.ToString("0.###", CultureInfo.InvariantCulture) +
                " bridge=" + (bridge != null ? bridge.Id : "none") +
                " finish=" + finishId + " triangles=" + parts.Triangles);
        }

        /* ---------------------------------------------------------------- hanger */

        void BuildHanger(StationViewBuildContext context, ModuleFacts module, HangerBackingIndex backing,
            WorldState state, StationMaterials palette, StationLevelGrid grid) {
            int width = Math.Max(1, module.Width);
            string mount = module.Config.Text("mount");
            bool isRoof = string.Equals(mount, "roof", StringComparison.Ordinal);
            float barTop = isRoof ? StationStructureGeometry.HangerBarTop : StationStructureGeometry.HangerPostBarTop;
            var parts = BuildHangerParts(module, backing, context.Shader, state, palette, context.ReportUnresolved, out var endpointSummary);

            Emit(context, state, module, grid, parts, "hanger");
            HangerNotes.Add(module.Id + " mount=" + (mount.Length == 0 ? "post" : mount) +
                " width=" + width +
                " barTop=" + (module.Z + 1d + barTop).ToString("0.###", CultureInfo.InvariantCulture) +
                " " + endpointSummary +
                " triangles=" + parts.Triangles);
        }

        /* ----------------------------------------------------------------- emit */

        void Emit(StationViewBuildContext context, WorldState state, ModuleFacts module, StationLevelGrid grid,
            StructureParts parts, string kind, bool turn = true) {
            var parent = context.RoleRoot(Role);
            var root = new GameObject((string.IsNullOrEmpty(module.Id) ? kind : module.Id) + " " + kind);
            root.transform.SetParent(parent, false);
            float lift = StationOutdoorSurfaceLift.ForIndex(context.Index).LiftOf(module);
            root.transform.SetPositionAndRotation(
                StationCoordinates.Point(new Vector3(module.X + .5f, module.Y + .5f, (float)module.ExactZ + 1f + lift)) + ModulePlacement.AnchorOffset(module) + ModulePlacement.AlignWorldOffset(module),
                turn ? ModulePlacement.Rotation(module) : (module.Axis != 0 ? ModulePlacement.Rotation(module.Axis / 90.0) : Quaternion.identity));
            parts.Emit(root.transform, state.Meshes, kind);
            AttachHangerPostShadowFoot(root, module);
            state.Count++;
            var built = new BuiltModule { ModuleId = module.Id, Type = module.Type, View = root, Key = "generated:" + kind };
            state.Modules.Add(built);
            if (!string.IsNullOrEmpty(module.Id)) state.ById[module.Id] = built;
            var bands = StationModuleLevels.Of(module, grid);
            int levelMin = bands.Length > 0 ? bands[0] : module.Z;
            int levelMax = bands.Length > 0 ? bands[bands.Length - 1] : levelMin;
            if (TryDocumentBounds(root.transform, context.Root, out var bounds)) {
                context.World.RegisterModule(Role, module.Id, root, kind, bounds, levelMin, levelMax, bands);
            } else {
                context.World.RegisterModule(Role, module.Id, root, kind, BoxOf(module), levelMin, levelMax, bands);
            }
        }

        static void AttachHangerPostShadowFoot(GameObject root, ModuleFacts module) {
            if (root == null || module == null || !string.Equals(module.Type, "hanger", StringComparison.Ordinal)) return;
            if (!string.Equals(module.Config.Text("mount"), "post", StringComparison.Ordinal)) return;
            float postX = (Math.Max(1, module.Width) - 1) / 2;
            var baseBounds = new Bounds(
                new Vector3(postX, .025f, StationStructureGeometry.HangerPostOffset),
                new Vector3(.36f, .05f, .36f));
            StationContactShadowManager.AttachLocalFootprint(root, baseBounds, fromFoot: true);
        }
    }
}
