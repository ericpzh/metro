using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// The bridge options of one saved track run (`TrackModel.ts`'s `mod.cfg.bridge*`
    /// fields). A bridge run keeps the running gear on the ordinary rail datum but
    /// replaces the dug trench with a raised deck, edge shoulders and a barrier or
    /// railing along each edge; the deck's shoulders step back around any catenary
    /// gantry post, including one a neighbouring run owns across the module seam.
    /// </summary>
    public sealed class RailBridgeOptions {
        /// <summary>`cfg.bridgeRailing`: railing, either sound barrier, or none.</summary>
        public string Railing = "railing";
        public bool GroundTrack;
        /// <summary>End carrying a buffer stop (`cfg.bridgeStopper`): +1 local +x (`end`), −1 local −x (`start`), 0 none.</summary>
        public int StopperEnd;
        public bool HasRailing => !string.Equals(Railing, "none", StringComparison.Ordinal);
        /// <summary>`STOCK[line.stock].width`, for the screen-door centre-line offset.</summary>
        public float VehicleWidth;
        /// <summary>
        /// Upright positions a **neighbouring** run owns, in this run's local frame
        /// (`neighboringGantryPosts`): the deck's shoulder and the barrier stop at their faces.
        /// </summary>
        public IReadOnlyList<Vector2> NeighborPosts = Array.Empty<Vector2>();
        /// <summary>
        /// Which open ends of the negative (`-y`) and positive (`+y`) bridge railings/sound barriers
        /// need vertical end-cap beams (`TrackGantry.ts:bridgeBarrierCaps`). Defaults to true on all
        /// four ends so standalone bridge runs always cap their open ends.
        /// </summary>
        public bool CapNegStart = true;
        public bool CapNegEnd = true;
        public bool CapPosStart = true;
        public bool CapPosEnd = true;
        /// <summary>Per-cell `i` flag: negative (`-y`) deck overhang wing stays open (no adjacent solid block at `z - 1`). Null = all open.</summary>
        public bool[] NegDeckOpen;
        /// <summary>Per-cell `i` flag: positive (`+y`) deck overhang wing stays open (no adjacent solid block at `z - 1`). Null = all open.</summary>
        public bool[] PosDeckOpen;
        /// <summary>Per-cell `i` flag: negative (`-y`) adjacent cell at `z - 1` is solid, so raise the railing shoulder bottom to `z = 0`.</summary>
        public bool[] NegShoulderSolidBelow;
        /// <summary>Per-cell `i` flag: positive (`+y`) adjacent cell at `z - 1` is solid, so raise the railing shoulder bottom to `z = 0`.</summary>
        public bool[] PosShoulderSolidBelow;

        public bool SoundBarrier => string.Equals(Railing, "sound-barrier", StringComparison.Ordinal) ||
                                    string.Equals(Railing, "sound-barrier-half", StringComparison.Ordinal);

        /// <summary>`bridgeBarrierTop`: 2 m half-height, 3.5 m full, 1.29 m railing.</summary>
        public float BarrierTop => (float)StationFootprints.BridgeBarrierTop(Railing);

        /// <summary>`BRIDGE_BARRIER_TOP`.</summary>
        public const float BridgeBarrierTop = 3.5f;
        /// <summary>`bridgeBarrierTop`'s railing case.</summary>
        public const float BridgeRailingTop = 1.29f;
        /// <summary>`BRIDGE_DECK_DEPTH`: one metre of structure below the rail bed.</summary>
        public const float DeckDepth = 1f;
    }

    /// <summary>
    /// Overhead catenary configuration for one saved track run (`CatenaryModel.ts` / `TrackGantry.ts`).
    /// Under a slab or inside a tunnel a rigid aluminium conductor rail hangs in the shallow 5 m
    /// ceiling recess; on a bridge or open gantry run, cantilever masts carry a sagging parabolic
    /// messenger wire, droppers, ribbed insulators, and a return conductor.
    /// </summary>
    public sealed class RailCatenaryOptions {
        public bool Tunnel;
        public string TunnelLining;
        public float TunnelCasingBottom = StationTunnelRules.Bottom;
        /// <summary>`cfg.catenaryStyle`: `"gantry"` selects open cantilever masts outside bridges.</summary>
        public string Style = "";
        /// <summary>`STOCK[line.stock].width`, for the side mast offset (`trackSideFixtureOffset`).</summary>
        public float VehicleWidth;
        /// <summary>Track-local ceiling underside (`trackCeilingUnderside - mod.z`); 0 uses headroom + 1.</summary>
        public float CeilingZ;
        /// <summary>When true, emit only above-floor catenary hardware (gantry masts start at z + 1) for surface platform previews.</summary>
        public bool AboveFloorOnly;
    }

    /// <summary>One material bin of generated track geometry: vertices, optional UVs, and triangles.</summary>
    public sealed class RailMeshBin {
        public readonly List<Vector3> Vertices = new List<Vector3>();
        public readonly List<Vector2> UVs = new List<Vector2>();
        public readonly List<int> Triangles = new List<int>();
        public int VertexCount => Vertices.Count;
        public int TriangleCount => Triangles.Count / 3;

        /// <summary>Flat-shaded outward-wound untextured quad (matches Box/Extrude bins without UVs).</summary>
        public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 outwardHint, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            int start = Vertices.Count;
            Vertices.Add(a); Vertices.Add(b); Vertices.Add(c); Vertices.Add(d);
            bool flipped = Vector3.Dot(Vector3.Cross(b - a, c - a), outwardHint) < 0f;
            if (flipped) {
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 1);
                Triangles.Add(start); Triangles.Add(start + 3); Triangles.Add(start + 2);
            } else {
                Triangles.Add(start); Triangles.Add(start + 1); Triangles.Add(start + 2);
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 3);
            }
        }

        /// <summary>Flat-shaded outward-wound textured quad.</summary>
        public void TexturedQuad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 outwardHint,
            Vector2 uva, Vector2 uvb, Vector2 uvc, Vector2 uvd, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            int start = Vertices.Count;
            Vertices.Add(a); Vertices.Add(b); Vertices.Add(c); Vertices.Add(d);
            UVs.Add(uva); UVs.Add(uvb); UVs.Add(uvc); UVs.Add(uvd);
            bool flipped = Vector3.Dot(Vector3.Cross(b - a, c - a), outwardHint) < 0f;
            if (flipped) {
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 1);
                Triangles.Add(start); Triangles.Add(start + 3); Triangles.Add(start + 2);
            } else {
                Triangles.Add(start); Triangles.Add(start + 1); Triangles.Add(start + 2);
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 3);
            }
        }

        /// <summary>Flat-shaded outward-wound textured triangle.</summary>
        public void TexturedTriangle(Vector3 a, Vector3 b, Vector3 c, Vector3 outwardHint,
            Vector2 uva, Vector2 uvb, Vector2 uvc, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            int start = Vertices.Count;
            Vertices.Add(a); Vertices.Add(b); Vertices.Add(c);
            UVs.Add(uva); UVs.Add(uvb); UVs.Add(uvc);
            bool flipped = Vector3.Dot(Vector3.Cross(b - a, c - a), outwardHint) < 0f;
            if (flipped) {
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 1);
            } else {
                Triangles.Add(start); Triangles.Add(start + 1); Triangles.Add(start + 2);
            }
        }

        /// <summary>Low-poly 8-face angular crushed stone rock (flat shaded, High detail).</summary>
        public void Octahedron(Vector3 centre, Quaternion rot, Vector3 scale, float uvSeed, int lastTier = 0) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            Vector3 P(float x, float y, float z) => centre + rot * new Vector3(x * scale.x, y * scale.y, z * scale.z);
            Vector3 px = P(1f, 0f, 0f), nx = P(-1f, 0f, 0f);
            Vector3 py = P(0f, 1f, 0f), ny = P(0f, -1f, 0f);
            Vector3 pz = P(0f, 0f, 1f), nz = P(0f, 0f, -1f);
            Vector2 u0 = new Vector2(uvSeed, uvSeed * .73f);
            Vector2 u1 = u0 + new Vector2(.12f, .02f);
            Vector2 u2 = u0 + new Vector2(.05f, .12f);
            void Face(Vector3 a, Vector3 b, Vector3 c) {
                Vector3 hint = ((a + b + c) / 3f) - centre;
                TexturedTriangle(a, b, c, hint, u0, u1, u2, lastTier);
            }
            Face(py, pz, px); Face(py, px, nz); Face(py, nz, nx); Face(py, nx, pz);
            Face(ny, px, pz); Face(ny, nz, px); Face(ny, nx, nz); Face(ny, pz, nx);
        }

        /// <summary>
        /// Flat-shaded, outward-wound axis-aligned box in Unity local axes. Emits 4 vertices per
        /// face (24 total) with clockwise outward winding so `Cull Back` shows exterior faces and
        /// perpendicular faces keep crisp flat normals instead of diagonal corner-averaged normals.
        /// </summary>
        public void Box(Vector3 centre, Vector3 size, int lastTier = 2) {
            OrientedBox(
                centre,
                new Vector3(Mathf.Abs(size.x), 0f, 0f),
                new Vector3(0f, Mathf.Abs(size.y), 0f),
                new Vector3(0f, 0f, Mathf.Abs(size.z)),
                lastTier);
        }

        /// <summary>A cylinder between two arbitrary Unity-local points.</summary>
        public void Tube(Vector3 a, Vector3 b, float radius, int radialSegments = 8, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            Vector3 axis = b - a;
            float length = axis.magnitude;
            if (length < 1e-5f || radius <= 0f) return;
            int segs = Mathf.Max(3, ModelDetailTiers.Select(radialSegments, Mathf.Max(4, radialSegments / 2), Mathf.Max(3, radialSegments / 3)));
            Vector3 dir = axis / length;
            Vector3 tangent = Vector3.Cross(dir, Mathf.Abs(dir.y) < .9f ? Vector3.up : Vector3.right).normalized;
            Vector3 bitangent = Vector3.Cross(dir, tangent);
            int start = Vertices.Count;
            for (int ring = 0; ring < 2; ring++) {
                Vector3 origin = ring == 0 ? a : b;
                for (int i = 0; i < segs; i++) {
                    float angle = (i / (float)segs) * Mathf.PI * 2f;
                    Vector3 offset = (tangent * Mathf.Cos(angle) + bitangent * Mathf.Sin(angle)) * radius;
                    Vertices.Add(origin + offset);
                }
            }
            for (int i = 0; i < segs; i++) {
                int next = (i + 1) % segs;
                int v0 = start + i;
                int v1 = start + next;
                int v2 = start + segs + next;
                int v3 = start + segs + i;
                Triangles.Add(v0); Triangles.Add(v1); Triangles.Add(v2);
                Triangles.Add(v0); Triangles.Add(v2); Triangles.Add(v3);
            }
            // End caps (start faces -dir, end faces +dir).
            for (int i = 1; i + 1 < segs; i++) {
                Triangles.Add(start); Triangles.Add(start + i + 1); Triangles.Add(start + i);
                Triangles.Add(start + segs); Triangles.Add(start + segs + i); Triangles.Add(start + segs + i + 1);
            }
        }

        /// <summary>A five-rib porcelain/composite insulator along <paramref name="a"/> → <paramref name="b"/>.</summary>
        public void RibbedInsulator(Vector3 a, Vector3 b, float radius, int radialSegments = 8, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            Vector3 axis = b - a;
            float length = axis.magnitude;
            if (length < 1e-5f || radius <= 0f) return;
            if (ModelDetailTiers.IsLow()) {
                Tube(a, b, radius * .72f, 4, lastTier);
                return;
            }
            int segs = Mathf.Max(4, ModelDetailTiers.Select(radialSegments, Mathf.Max(5, radialSegments / 2), 4));
            Vector3 dir = axis / length;
            Vector3 tangent = Vector3.Cross(dir, Mathf.Abs(dir.y) < .9f ? Vector3.up : Vector3.right).normalized;
            Vector3 bitangent = Vector3.Cross(dir, tangent);
            var rings = new List<Vector2>(22) { new Vector2(radius * .42f, 0f) };
            for (int i = 0; i < 5; i++) {
                float z = length * (i + .1f) / 5f;
                rings.Add(new Vector2(radius * .42f, z));
                rings.Add(new Vector2(radius, z + length * .045f));
                rings.Add(new Vector2(radius * .88f, z + length * .09f));
                rings.Add(new Vector2(radius * .42f, z + length * .15f));
            }
            rings.Add(new Vector2(radius * .42f, length));
            int start = Vertices.Count;
            for (int r = 0; r < rings.Count; r++) {
                Vector3 centre = a + dir * rings[r].y;
                float rad = rings[r].x;
                for (int i = 0; i < segs; i++) {
                    float angle = (i / (float)segs) * Mathf.PI * 2f;
                    Vertices.Add(centre + (tangent * Mathf.Cos(angle) + bitangent * Mathf.Sin(angle)) * rad);
                }
            }
            for (int r = 0; r + 1 < rings.Count; r++) {
                int r0 = start + r * segs;
                int r1 = start + (r + 1) * segs;
                for (int i = 0; i < segs; i++) {
                    int next = (i + 1) % segs;
                    Triangles.Add(r0 + i); Triangles.Add(r0 + next); Triangles.Add(r1 + next);
                    Triangles.Add(r0 + i); Triangles.Add(r1 + next); Triangles.Add(r1 + i);
                }
            }
            int lastRing = start + (rings.Count - 1) * segs;
            for (int i = 1; i + 1 < segs; i++) {
                Triangles.Add(start); Triangles.Add(start + i + 1); Triangles.Add(start + i);
                Triangles.Add(lastRing); Triangles.Add(lastRing + i); Triangles.Add(lastRing + i + 1);
            }
        }

        /// <summary>Continuous segmented tube along a polyline (for the sagging parabolic messenger wire).</summary>
        public void PolylineTube(IReadOnlyList<Vector3> points, float radius, int radialSegments = 6, int lastTier = 2) {
            if (points == null || points.Count < 2 || radius <= 0f) return;
            for (int i = 0; i + 1 < points.Count; i++) {
                Tube(points[i], points[i + 1], radius, radialSegments, lastTier);
            }
        }

        /// <summary>
        /// Flat-shaded, outward-wound oriented box from centre and three full edge vectors
        /// (mirroring `BoxFaces.Append`), so angled I-beams and struts render with crisp faces
        /// regardless of basis handedness or track end sign.
        /// </summary>
        public void OrientedBox(Vector3 centre, Vector3 edgeX, Vector3 edgeY, Vector3 edgeZ, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            AppendFace(centre, edgeX, edgeY, edgeZ);
            AppendFace(centre, -edgeX, edgeY, edgeZ);
            AppendFace(centre, edgeY, edgeZ, edgeX);
            AppendFace(centre, -edgeY, edgeZ, edgeX);
            AppendFace(centre, edgeZ, edgeX, edgeY);
            AppendFace(centre, -edgeZ, edgeX, edgeY);
        }

        void AppendFace(Vector3 centre, Vector3 outwardEdge, Vector3 a, Vector3 b) {
            Vector3 faceCentre = centre + outwardEdge * .5f;
            Vector3 p0 = faceCentre - a * .5f - b * .5f;
            Vector3 p1 = faceCentre + a * .5f - b * .5f;
            Vector3 p2 = faceCentre + a * .5f + b * .5f;
            Vector3 p3 = faceCentre - a * .5f + b * .5f;
            int start = Vertices.Count;
            Vertices.Add(p0);
            Vertices.Add(p1);
            Vertices.Add(p2);
            Vertices.Add(p3);
            bool flipped = Vector3.Dot(Vector3.Cross(p1 - p0, p2 - p0), outwardEdge) < 0f;
            if (flipped) {
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 1);
                Triangles.Add(start); Triangles.Add(start + 3); Triangles.Add(start + 2);
            } else {
                Triangles.Add(start); Triangles.Add(start + 1); Triangles.Add(start + 2);
                Triangles.Add(start); Triangles.Add(start + 2); Triangles.Add(start + 3);
            }
        }

        /// <summary>
        /// Continuous parallel-transported tube along a 3D curve (used for the buffer stop's
        /// helical coil springs) with outward winding and capped ends.
        /// </summary>
        public void SweepTube(IReadOnlyList<Vector3> points, float radius, int radialSegments = 6, int lastTier = 2) {
            if (ModelDetailTiers.Rank() > lastTier) return;
            if (points == null || points.Count < 2 || radius <= 0f) return;
            int segs = Mathf.Max(3, ModelDetailTiers.Select(radialSegments, Mathf.Max(4, radialSegments / 2), 3));
            int start = Vertices.Count;
            Vector3 prevDir = (points[1] - points[0]).normalized;
            if (prevDir.sqrMagnitude < 1e-8f) return;
            Vector3 normal = Vector3.Cross(prevDir, Mathf.Abs(prevDir.y) < .9f ? Vector3.up : Vector3.right).normalized;
            for (int r = 0; r < points.Count; r++) {
                Vector3 dir = r == 0
                    ? (points[1] - points[0]).normalized
                    : r == points.Count - 1
                        ? (points[r] - points[r - 1]).normalized
                        : (points[r + 1] - points[r - 1]).normalized;
                if (dir.sqrMagnitude < 1e-8f) dir = prevDir;
                if (r > 0) {
                    Quaternion step = Quaternion.FromToRotation(prevDir, dir);
                    normal = (step * normal);
                    normal = (normal - dir * Vector3.Dot(normal, dir)).normalized;
                }
                Vector3 binormal = Vector3.Cross(dir, normal).normalized;
                for (int i = 0; i < segs; i++) {
                    float angle = (i / (float)segs) * Mathf.PI * 2f;
                    Vertices.Add(points[r] + (normal * Mathf.Cos(angle) + binormal * Mathf.Sin(angle)) * radius);
                }
                prevDir = dir;
            }
            for (int r = 0; r + 1 < points.Count; r++) {
                int r0 = start + r * segs;
                int r1 = start + (r + 1) * segs;
                for (int i = 0; i < segs; i++) {
                    int next = (i + 1) % segs;
                    int v0 = r0 + i, v1 = r0 + next, v2 = r1 + next, v3 = r1 + i;
                    Triangles.Add(v0); Triangles.Add(v1); Triangles.Add(v2);
                    Triangles.Add(v0); Triangles.Add(v2); Triangles.Add(v3);
                }
            }
            int lastRing = start + (points.Count - 1) * segs;
            for (int i = 1; i + 1 < segs; i++) {
                Triangles.Add(start); Triangles.Add(start + i + 1); Triangles.Add(start + i);
                Triangles.Add(lastRing); Triangles.Add(lastRing + i); Triangles.Add(lastRing + i + 1);
            }
        }

        /// <summary>A box placed in the source's YZ cross-section and extruded along local x.</summary>
        public void Extrude(IReadOnlyList<Vector2> profile, float x0, float x1) {
            if (profile == null || profile.Count < 3) return;
            int start = Vertices.Count;
            int count = profile.Count;
            // Profile points are (across, up); Unity local axes are (along, up, across).
            for (int side = 0; side < 2; side++) {
                float x = side == 0 ? x0 : x1;
                for (int i = 0; i < count; i++)
                    Vertices.Add(new Vector3(x, profile[i].y, profile[i].x));
            }
            // Caps: the x0 fan faces −x, the x1 fan faces +x.
            for (int i = 1; i + 1 < count; i++) {
                Triangles.Add(start);
                Triangles.Add(start + i);
                Triangles.Add(start + i + 1);
                Triangles.Add(start + count);
                Triangles.Add(start + count + i + 1);
                Triangles.Add(start + count + i);
            }
            // Sides, wound outward in Unity's clockwise-front convention.
            for (int i = 0; i < count; i++) {
                int next = (i + 1) % count;
                int a = start + i, b = start + next, c = start + count + next, d = start + count + i;
                Triangles.Add(a); Triangles.Add(d); Triangles.Add(c);
                Triangles.Add(a); Triangles.Add(c); Triangles.Add(b);
            }
        }

        public Mesh ToMesh(string name) {
            var mesh = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(Vertices);
            if (UVs.Count == Vertices.Count && UVs.Count > 0) mesh.SetUVs(0, UVs);
            mesh.SetTriangles(Triangles, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            return mesh;
        }

        /// <summary>
        /// Normal block underside AO in `StationCellMesher` (`0.6f`). Concrete track beds
        /// and bridge decks share this underside shading and document-metre UV projection
        /// so their `floor.concrete` faces match adjacent blocks without a tonal or texture seam.
        /// </summary>
        public const float ConcreteBottomAo = 0.6f;

        /// <summary>
        /// Project continuous document-space metre UVs (`StationCellMesher.ProjectFinishUvs`)
        /// and `0.6f` bottom-face AO onto a generated concrete track mesh (`track-bed` / `track-deck`).
        /// </summary>
        public static void ApplyConcreteFinishAttributes(Mesh mesh, Matrix4x4 trackToDocWorld,
            float bottomAo = ConcreteBottomAo, bool angledLocalUv = false) {
            if (mesh == null) return;
            var vertices = mesh.vertices;
            if (vertices == null || vertices.Length == 0) return;
            var normals = mesh.normals;
            if (normals == null || normals.Length != vertices.Length) {
                mesh.RecalculateNormals();
                normals = mesh.normals;
            }
            var uvs = new Vector2[vertices.Length];
            var colors = new Color[vertices.Length];
            for (int i = 0; i < vertices.Length; i++) {
                Vector3 docPos;
                Vector3 docN;
                if (angledLocalUv) {
                    var v = vertices[i];
                    var n = normals[i];
                    docPos = new Vector3(v.x + 0.5f, v.z + 0.5f, v.y);
                    docN = new Vector3(n.x, n.z, n.y);
                } else {
                    var worldPos = trackToDocWorld.MultiplyPoint3x4(vertices[i]);
                    docPos = StationCoordinates.WorldToDocument(worldPos);
                    var worldN = trackToDocWorld.MultiplyVector(normals[i]);
                    docN = new Vector3(worldN.x, worldN.z, worldN.y);
                }
                float nx = Mathf.Abs(docN.x);
                float ny = Mathf.Abs(docN.y);
                float nz = Mathf.Abs(docN.z);
                bool horizontal = nz >= Mathf.Max(nx, ny);
                uvs[i] = new Vector2(
                    horizontal || ny > nx ? docPos.x : docPos.y,
                    horizontal ? docPos.y : docPos.z);
                float ao = docN.z < -0.5f ? bottomAo : 1f;
                colors[i] = new Color(ao, ao, ao, 1f);
            }
            mesh.SetUVs(0, uvs);
            mesh.SetColors(colors);
        }
    }

    /// <summary>
    /// One generated track run, ported from `TrackModel.ts:buildTrack` and
    /// `TrackDetails.ts:buildTrackDetails`. It is built in the track record's own local
    /// frame (run along +x, across +y, up +z) and translated by
    /// <see cref="StationStreetModuleRenderer"/> exactly once at the view boundary.
    ///
    /// The parts are separate bins because the source has separate materials: concrete
    /// finishes for the bed and sleepers, plain steel for the rail heads, dark steel for
    /// the seats/clips/bolts and the third rail, the amber PSU cover, and white
    /// insulators. The old view drew a single dark cube for all of it.
    /// </summary>
    public sealed class RailRunGeometry {
        public float Width;
        public float Depth;
        public float Scale = StationRailGeometry.DefaultScale;
        public float BedTop;
        public float RailTopAboveModule;
        public float Gauge = StationRailGeometry.RailCentreOffset;
        public int SleeperCount;
        public float SleeperSpacing;
        /// <summary>Local +1 / −1 edge the conductor rail sits on (0 for overhead).</summary>
        public int ThirdRailSide;
        public float ThirdRailLocalY;
        public bool Catenary;
        /// <summary>Contact wire centre height above the track datum (`TrainContactWireZ`).</summary>
        public float ContactWireZ;
        /// <summary>True when catenary built the rigid overhead conductor (under cover/tunnel), false for open gantry.</summary>
        public bool RigidCatenary;
        /// <summary>True when a catenary track suppressed its overhead wire via `catenaryStyle = "none"`.</summary>
        public bool CatenarySuppressed;
        /// <summary>True when the track uses crushed-stone gravel ballast (有砟道床) instead of a concrete slab.</summary>
        public bool Ballasted;
        /// <summary>End carrying a buffer stop (+1 local +x, −1 local −x, 0 none).</summary>
        public int StopperEnd;
        /// <summary>Open gantry cantilever mast count (0 for rigid or third rail).</summary>
        public int GantryMastCount;
        /// <summary>Sagging messenger span count between anchors (0 for rigid or third rail).</summary>
        public int MessengerSpanCount;
        /// <summary>Vertical dropper count on open gantry spans.</summary>
        public int DropperCount;
        /// <summary>Non-null for a `cfg.bridge` run: the deck, shoulders and barriers it draws.</summary>
        public RailBridgeOptions Bridge;
        /// <summary>Optional overhead catenary configuration (`CatenaryModel.ts`).</summary>
        public RailCatenaryOptions CatenaryOptions;
        /// <summary>Open turnout junction side (+1 left, -1 right, 0 none): suppresses trench wall and flips third rail.</summary>
        public int JunctionSide;
        /// <summary>Curved crossover/turnout S-curve diversion when this run is a switch branch.</summary>
        public TrackDiversion Diversion;
        /// <summary>Lateral toe offsets (`0` and/or `Diversion.Across`) matched from adjoining straight stock rails.</summary>
        public float[] TurnoutToes;
        /// <summary>The deck's barrier line offset across the bed (`bridgeSupportOffset`).</summary>
        public float BridgeSupportOffset;
        /// <summary>The deck's full across extent (`bridgeSpan`), never narrower than the bed.</summary>
        public float BridgeSpan;
        /// <summary>One line per part the port emits, for diagnostics and tests.</summary>
        public readonly List<string> Notes = new List<string>();

        public readonly RailMeshBin Bed = new RailMeshBin();
        /// <summary>The raised deck and its edge shoulders; the source's `bridgeFinish` surface.</summary>
        public readonly RailMeshBin Deck = new RailMeshBin();
        /// <summary>Trapezoidal crushed-stone gravel ballast bed and LOD0 3D stones (`BallastTrackModel.ts`).</summary>
        public readonly RailMeshBin Ballast = new RailMeshBin();
        /// <summary>Shaped prestressed concrete sleepers embedded in the gravel ballast (`BallastTrackModel.ts`).</summary>
        public readonly RailMeshBin BallastSleeper = new RailMeshBin();
        /// <summary>Weathered oxide Vignoles rail foot and web (`mats.trackRailWeb`).</summary>
        public readonly RailMeshBin RailWeb = new RailMeshBin();
        public readonly RailMeshBin Steel = new RailMeshBin();
        public readonly RailMeshBin Dark = new RailMeshBin();
        public readonly RailMeshBin Power = new RailMeshBin();
        public readonly RailMeshBin Insulator = new RailMeshBin();
        /// <summary>The sound barrier's opaque lower panels (`mats.white` in the source).</summary>
        public readonly RailMeshBin Panel = new RailMeshBin();
        /// <summary>The copper overhead contact wire (`mats.wood` in `CatenaryModel.ts`).</summary>
        public readonly RailMeshBin Copper = new RailMeshBin();
        /// <summary>The painted red steel rail buffer stop (`TrackStopper.ts`).</summary>
        public readonly RailMeshBin Stopper = new RailMeshBin();

        float cx;   // local x of the run centre
        float cy;   // local y of the bed centre

        bool IsBridge => Bridge != null;
        string EffectiveCatenaryStyle => StationRailGeometry.EffectiveCatenaryStyle(
            CatenaryOptions != null && CatenaryOptions.Tunnel,
            IsBridge,
            CatenaryOptions != null ? CatenaryOptions.Style : "");
        bool HasGantry => Catenary && string.Equals(EffectiveCatenaryStyle, "gantry", StringComparison.Ordinal);

        /// <summary>
        /// Build one run. <paramref name="width"/>/<paramref name="depth"/> are the saved
        /// module extents in cells; <paramref name="thirdRailSide"/> is the local +1/−1
        /// edge the conductor rail takes (ignored for an overhead run).
        /// </summary>
        public static RailRunGeometry Build(float width, float depth, float scale, int thirdRailSide, bool catenary) =>
            Build(width, depth, scale, thirdRailSide, catenary, null, null);

        /// <summary>Build one run, optionally as a bridge (see <see cref="RailBridgeOptions"/>).</summary>
        public static RailRunGeometry Build(float width, float depth, float scale, int thirdRailSide, bool catenary,
            RailBridgeOptions bridge) =>
            Build(width, depth, scale, thirdRailSide, catenary, bridge, null);

        /// <summary>Build one run with explicit bridge and catenary options.</summary>
        public static RailRunGeometry Build(float width, float depth, float scale, int thirdRailSide, bool catenary,
            RailBridgeOptions bridge, RailCatenaryOptions catenaryOptions) =>
            Build(width, depth, scale, thirdRailSide, catenary, bridge, catenaryOptions, ballasted: false);

        /// <summary>Build one run with explicit bridge, catenary, ballast, junction side, and turnout options.</summary>
        public static RailRunGeometry Build(float width, float depth, float scale, int thirdRailSide, bool catenary,
            RailBridgeOptions bridge, RailCatenaryOptions catenaryOptions, bool ballasted,
            int junctionSide = 0, TrackDiversion diversion = default, float[] turnoutToes = null) {
            var run = new RailRunGeometry {
                Width = Math.Max(1f, width),
                Depth = Math.Max(1f, depth),
                Scale = scale > 0f ? scale : StationRailGeometry.DefaultScale,
                ThirdRailSide = thirdRailSide,
                Catenary = catenary,
                Bridge = bridge,
                CatenaryOptions = catenaryOptions,
                Ballasted = ballasted,
                JunctionSide = junctionSide,
                Diversion = diversion,
                TurnoutToes = turnoutToes,
            };
            run.BuildParts();
            return run;
        }

        void BuildParts() {
            float w = Width, d = Depth, s = Scale;
            cx = (w - 1f) * .5f;
            cy = (d - 1f) * .5f;
            BedTop = StationRailGeometry.BedTop(s);
            RailTopAboveModule = StationRailGeometry.RailTopAboveModule(s);
            float hardwareLift = StationRailGeometry.HardwareLift(s);

            if (Diversion.HasValue) {
                BuildTurnoutParts(w, d, s, hardwareLift);
                return;
            }

            if (!IsBridge && CatenaryOptions != null && CatenaryOptions.AboveFloorOnly) {
                if (Catenary) BuildCatenary();
                return;
            }

            // The trench: a full dug course with its top at bedTop, the raised centre slab,
            // and the two trench walls that close the exposed block sides. Unity local axes
            // are (along, up, across), so a source (x, across, up) becomes (x, up, across).
            //
            // A **bridge** has no trench: the same raising is a deck that hangs a metre below
            // the rail bed and carries a shoulder and a barrier/railing along each edge
            // (`TrackModel.ts:buildTrack`'s `cfg.bridge` branch). Without it the rails were
            // drawn in a dug bed while the web drew the raised bridge deck the screenshots
            // show, and the whole deck and both barriers were missing (plan 22 §1).
            if (!IsBridge) {
                // Keep the slab inside the casing, including where its floor meets a lower bore.
                float bedBottom = CatenaryOptions?.TunnelLining == "round" ? CatenaryOptions.TunnelCasingBottom + .02f : -1f;
                Box(Bed, V(cx, cy, (BedTop + bedBottom) * .5f), S(w, d, BedTop - bedBottom));
            }
            if (!Ballasted) {
                Box(Bed, V(cx, cy, BedTop + .02f), S(w, Mathf.Max(.8f, d - .52f), .04f));
            }
            if (IsBridge) {
                BuildBridgeDeck(w, d);
            } else {
                for (int side = -1; side <= 1; side += 2) {
                    if (JunctionSide == side) continue;
                    Box(Bed, V(cx, cy + side * (d * .5f - .025f), BedTop * .5f), S(w, .05f, -BedTop));
                }
            }
            Notes.Add((Ballasted ? "track-bed:ballast top=" : "track-bed top=") +
                BedTop.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));

            // Hardware is scaled and lifted as one group (the source's `hardware` node), so a
            // promoted stock scale only changes the running gear, never the saved trench.
            // `buildTrackDetails` ends by shifting every part down by `TRACK_BED_DROP`: the
            // sleeper bearing surface, web and fastenings are all authored above the bed
            // datum and must land in the trench with it.
            float gauge = StationRailGeometry.RailCentreOffset;
            Gauge = gauge;
            int sleepers = Mathf.Max(2, Mathf.RoundToInt(w / .6f));
            SleeperCount = sleepers;
            SleeperSpacing = w / sleepers;
            const float sleeperTopZ = .518f;
            const float railBaseZ = .528f;
            const float railHeadBotZ = .614f;
            const float railTopZ = .65f;
            if (Ballasted) {
                BuildBallastBedAndSleepers(w, d, sleepers, sleeperTopZ);
            } else {
                float sleeperY = Mathf.Min(2.42f, Mathf.Max(1.9f, d - .3f));
                if (ModelDetailTiers.IsLow()) {
                    for (int i = 0; i < sleepers; i++) {
                        float x = ((i + .5f) / sleepers) * w - .5f;
                        Detail(Bed, V(x, cy, (.450f + sleeperTopZ) * .5f), S(.23f, sleeperY, sleeperTopZ - .450f));
                    }
                } else {
                    BuildTaperedSleepers(Bed, w, sleeperY, sleepers, .450f, sleeperTopZ, textured: false);
                }
            }

            float baseY = cy * (1f - s);
            void ExtrudeSection(RailMeshBin bin, float railY, Vector2[] pts) {
                var placed = new List<Vector2>(pts.Length);
                for (int p = 0; p < pts.Length; p++) {
                    placed.Add(new Vector2(baseY + (railY + pts[p].x) * s,
                        hardwareLift + (pts[p].y - StationRailGeometry.BedDrop) * s));
                }
                bin.Extrude(placed, -.5f, w - .5f);
            }

            var footProfile = new[] {
                new Vector2(-.075f, railBaseZ), new Vector2(.075f, railBaseZ),
                new Vector2(.075f, railBaseZ + .012f), new Vector2(.012f, railBaseZ + .026f),
                new Vector2(-.012f, railBaseZ + .026f), new Vector2(-.075f, railBaseZ + .012f),
            };
            var webProfile = new[] {
                new Vector2(-.009f, railBaseZ + .026f), new Vector2(.009f, railBaseZ + .026f),
                new Vector2(.009f, railHeadBotZ - .008f), new Vector2(-.009f, railHeadBotZ - .008f),
            };
            var fishingProfile = new[] {
                new Vector2(-.009f, railHeadBotZ - .008f), new Vector2(.009f, railHeadBotZ - .008f),
                new Vector2(.030f, railHeadBotZ), new Vector2(-.030f, railHeadBotZ),
            };
            var headProfile = new[] {
                new Vector2(-.030f, railHeadBotZ), new Vector2(.030f, railHeadBotZ),
                new Vector2(.036f, railHeadBotZ + .006f), new Vector2(.036f, railTopZ - .008f),
                new Vector2(.030f, railTopZ - .002f), new Vector2(.016f, railTopZ),
                new Vector2(-.016f, railTopZ), new Vector2(-.030f, railTopZ - .002f),
                new Vector2(-.036f, railTopZ - .008f), new Vector2(-.036f, railHeadBotZ + .006f),
            };

            for (int sign = -1; sign <= 1; sign += 2) {
                float y = cy + sign * gauge;
                if (ModelDetailTiers.IsLow()) {
                    Detail(RailWeb, V(cx, y, railBaseZ + .007f), S(w, .15f, .014f));
                    float webH = railHeadBotZ - (railBaseZ + .014f);
                    Detail(RailWeb, V(cx, y, railBaseZ + .014f + webH * .5f), S(w, .02f, webH));
                    float headH = railTopZ - railHeadBotZ;
                    Detail(Steel, V(cx, y, railHeadBotZ + headH * .5f), S(w, .072f, headH));
                } else {
                    ExtrudeSection(RailWeb, y, footProfile);
                    ExtrudeSection(RailWeb, y, webProfile);
                    ExtrudeSection(RailWeb, y, fishingProfile);
                    ExtrudeSection(Steel, y, headProfile);
                }

                float seatZ = sleeperTopZ + .006f;
                float seatW = Ballasted ? .21f : .19f;
                float seatD = Ballasted ? .36f : .34f;
                float seatH = Ballasted ? .014f : .012f;
                for (int i = 0; i < sleepers; i++) {
                    float x = ((i + .5f) / sleepers) * w - .5f;
                    Detail(Dark, V(x, y, seatZ), S(seatW, seatD, seatH), lastTier: 1);
                    for (int clip = -1; clip <= 1; clip += 2) {
                        // Cast-iron shoulder gauge block beside rail foot (High + Balanced).
                        Detail(Dark, V(x, y + clip * .098f, sleeperTopZ + .013f), S(.145f, .048f, .024f), lastTier: 1);
                        if (ModelDetailTiers.IsHigh()) {
                            // Curved Pandrol / WJ-8 elastic spring clip clamping the rail foot flange.
                            float cyOff = y + clip * .064f;
                            var clipPts = new[] {
                                HardwarePoint(x - .045f, cyOff + clip * .002f, railBaseZ + .014f),
                                HardwarePoint(x - .055f, cyOff + clip * .022f, railBaseZ + .034f),
                                HardwarePoint(x,         cyOff + clip * .042f, railBaseZ + .040f),
                                HardwarePoint(x + .055f, cyOff + clip * .022f, railBaseZ + .034f),
                                HardwarePoint(x + .045f, cyOff + clip * .002f, railBaseZ + .014f),
                            };
                            Dark.SweepTube(clipPts, .0075f * s, 5, lastTier: 0);
                            // Hexagonal anchor bolt securing the shoulder plate.
                            Vector3 boltBot = HardwarePoint(x, y + clip * .104f, sleeperTopZ + .010f);
                            Vector3 boltTop = HardwarePoint(x, y + clip * .104f, sleeperTopZ + .042f);
                            Steel.Tube(boltBot, boltTop, .014f * s, 6, lastTier: 0);
                        }
                    }
                }
            }
            if (!Ballasted && d >= 3f) {
                for (int sign = -1; sign <= 1; sign += 2) {
                    float y = cy + sign * (d * .5f - .15f);
                    Detail(Dark, V(cx, y, .466f), S(w, .16f, .025f));
                    for (int side = -1; side <= 1; side += 2)
                        Detail(Bed, V(cx, y + side * .095f, .48f), S(w, .025f, .035f));
                }
            }

            if (Bridge != null && Bridge.StopperEnd != 0) {
                BuildStopper(Bridge.StopperEnd > 0 ? 1 : -1);
            }

            if (Catenary) {
                BuildCatenary();
            } else {
                if (JunctionSide != 0) ThirdRailSide = JunctionSide == 1 ? -1 : 1;
                BuildThirdRail();
            }
        }

        /* ---------------------------------------------------------- turnout S-curve */

        /// <summary>
        /// Exact port of <c>game/src/render/models/pieces/TurnoutModel.ts:buildTurnout</c>:
        /// sweeps the concrete bed slabs, segmented UIC60 running rails with closed/open tapered
        /// switch blades, rigid rotated sleepers and rail fastenings, and per-toe point machine,
        /// lid, switch indicator, stretcher bars, frog plate, check rails with flares, and wing rails.
        /// </summary>
        void BuildTurnoutParts(float w, float d, float s, float hardwareLift) {
            var branch = Diversion;
            int wInt = Mathf.Max(1, Mathf.RoundToInt(w));
            int sign = Math.Sign(branch.Across);
            if (sign == 0) sign = 1;
            float span = (float)Math.Abs(branch.Across);
            var toes = TurnoutToes != null && TurnoutToes.Length > 0
                ? TurnoutToes
                : new[] { 0f };
            float gauge = StationRailGeometry.RailCentreOffset;
            Gauge = gauge;
            const float sleeperTopZ = .518f;
            const float railBaseZ = .528f;
            const float railHeadBotZ = .614f;
            const float railTopZ = .65f;

            float GapAt(float shift) {
                float best = float.PositiveInfinity;
                for (int i = 0; i < toes.Length; i++) {
                    float dist = Mathf.Abs(toes[i] - shift);
                    if (dist < best) best = dist;
                }
                return best;
            }

            Vector3 WarpBedPoint(float x, float acrossRel, float up) {
                StationBlockAxis.TurnoutAt(wInt, branch, x, out double shD, out double slD);
                float shift = (float)shD, slope = (float)slD;
                float off = acrossRel / Mathf.Sqrt(1f + slope * slope);
                return V(x - off * slope, cy + shift + off, up);
            }

            void SweptBedSlab(float widthAcross, float loZ, float hiZ) {
                int steps = Mathf.Max(2, Mathf.CeilToInt(w * 2f));
                float halfW = widthAcross * .5f;
                for (int i = 0; i < steps; i++) {
                    float x0 = -.5f + w * i / steps;
                    float x1 = -.5f + w * (i + 1) / steps;
                    Vector3 b00 = WarpBedPoint(x0, -halfW, loZ);
                    Vector3 b10 = WarpBedPoint(x1, -halfW, loZ);
                    Vector3 b11 = WarpBedPoint(x1, halfW, loZ);
                    Vector3 b01 = WarpBedPoint(x0, halfW, loZ);
                    Vector3 t00 = WarpBedPoint(x0, -halfW, hiZ);
                    Vector3 t10 = WarpBedPoint(x1, -halfW, hiZ);
                    Vector3 t11 = WarpBedPoint(x1, halfW, hiZ);
                    Vector3 t01 = WarpBedPoint(x0, halfW, hiZ);
                    Bed.Quad(t00, t10, t11, t01, Vector3.up);
                    Bed.Quad(b00, b01, b11, b10, Vector3.down);
                    Bed.Quad(b00, b10, t10, t00, Vector3.back);
                    Bed.Quad(b01, t01, t11, b11, Vector3.forward);
                    if (i == 0) Bed.Quad(b00, t00, t01, b01, Vector3.left);
                    if (i == steps - 1) Bed.Quad(b10, b11, t11, t10, Vector3.right);
                }
            }

            // Slight relief keeps the two concrete surfaces stable at a shared throat.
            SweptBedSlab(d, -.998f, BedTop - .002f);
            SweptBedSlab(Mathf.Max(.8f, d - .52f), BedTop - .002f, BedTop + .038f);

            // Warped UIC60 running rails extruded along the turnout curve in w*4 segments.
            Vector3 WarpRailPoint(float x, float acrossRel, float upDetail) {
                StationBlockAxis.TurnoutAt(wInt, branch, x, out double shD, out double slD);
                float shift = (float)shD, slope = (float)slD;
                float gap = GapAt(shift);
                float taper = Mathf.Min(1f, gap / .24f);
                float rail = (acrossRel >= 0f ? 1f : -1f) * gauge;
                float off = (rail + (acrossRel - rail) * taper) / Mathf.Sqrt(1f + slope * slope);
                float v = shift + off * s;
                float zDet = upDetail;
                if (gap < .24f) {
                    int hand = Mathf.Abs(shift) < span * .5f ? sign : -sign;
                    if ((acrossRel >= 0f ? 1 : -1) == -hand) {
                        float open = branch.Crossed || toes.Length == 1 ? .033f : .12f;
                        v += hand * open * (1f - taper);
                    }
                    zDet -= .004f * (1f - taper);
                }
                return V(x - off * slope * s, cy + v, hardwareLift + (zDet - StationRailGeometry.BedDrop) * s);
            }

            void SweepRailProfile(RailMeshBin bin, float railOffset, Vector2[] prof, int segs) {
                int n = prof.Length;
                int start = bin.Vertices.Count;
                for (int k = 0; k <= segs; k++) {
                    float x = -.5f + w * k / segs;
                    for (int p = 0; p < n; p++) {
                        bin.Vertices.Add(WarpRailPoint(x, railOffset + prof[p].x, prof[p].y));
                    }
                }
                for (int k = 0; k < segs; k++) {
                    int r0 = start + k * n;
                    int r1 = start + (k + 1) * n;
                    for (int p = 0; p < n; p++) {
                        int next = (p + 1) % n;
                        int a = r0 + p, b = r0 + next, c = r1 + next, dd = r1 + p;
                        bin.Triangles.Add(a); bin.Triangles.Add(dd); bin.Triangles.Add(c);
                        bin.Triangles.Add(a); bin.Triangles.Add(c); bin.Triangles.Add(b);
                    }
                }
                int lastRing = start + segs * n;
                for (int p = 1; p + 1 < n; p++) {
                    bin.Triangles.Add(start); bin.Triangles.Add(start + p); bin.Triangles.Add(start + p + 1);
                    bin.Triangles.Add(lastRing); bin.Triangles.Add(lastRing + p + 1); bin.Triangles.Add(lastRing + p);
                }
            }

            var footProfile = new[] {
                new Vector2(-.075f, railBaseZ), new Vector2(.075f, railBaseZ),
                new Vector2(.075f, railBaseZ + .012f), new Vector2(.012f, railBaseZ + .026f),
                new Vector2(-.012f, railBaseZ + .026f), new Vector2(-.075f, railBaseZ + .012f),
            };
            var webProfile = new[] {
                new Vector2(-.009f, railBaseZ + .026f), new Vector2(.009f, railBaseZ + .026f),
                new Vector2(.009f, railHeadBotZ - .008f), new Vector2(-.009f, railHeadBotZ - .008f),
            };
            var fishingProfile = new[] {
                new Vector2(-.009f, railHeadBotZ - .008f), new Vector2(.009f, railHeadBotZ - .008f),
                new Vector2(.030f, railHeadBotZ), new Vector2(-.030f, railHeadBotZ),
            };
            var headProfile = new[] {
                new Vector2(-.030f, railHeadBotZ), new Vector2(.030f, railHeadBotZ),
                new Vector2(.036f, railHeadBotZ + .006f), new Vector2(.036f, railTopZ - .008f),
                new Vector2(.030f, railTopZ - .002f), new Vector2(.016f, railTopZ),
                new Vector2(-.016f, railTopZ), new Vector2(-.030f, railTopZ - .002f),
                new Vector2(-.036f, railTopZ - .008f), new Vector2(-.036f, railHeadBotZ + .006f),
            };
            int railSegs = Mathf.Max(4, Mathf.RoundToInt(w * 4f));
            for (int rSign = -1; rSign <= 1; rSign += 2) {
                float railOff = rSign * gauge;
                SweepRailProfile(RailWeb, railOff, footProfile, railSegs);
                SweepRailProfile(RailWeb, railOff, webProfile, railSegs);
                SweepRailProfile(RailWeb, railOff, fishingProfile, railSegs);
                SweepRailProfile(Steel, railOff, headProfile, railSegs);
            }

            // Rigid sleepers & fastenings rotated tangent to the turnout curve.
            int sleepers = Mathf.Max(2, Mathf.RoundToInt(w / .6f));
            SleeperCount = sleepers;
            SleeperSpacing = w / sleepers;
            float sleeperY = Mathf.Min(2.42f, Mathf.Max(1.9f, d - .3f));
            for (int i = 0; i < sleepers; i++) {
                float x = ((i + .5f) / sleepers) * w - .5f;
                StationBlockAxis.TurnoutAt(wInt, branch, x, out double shD, out double slD);
                float shift = (float)shD, slope = (float)slD;
                float gap = GapAt(shift);
                float angle = Mathf.Atan(slope);
                float ca = Mathf.Cos(angle), sa = Mathf.Sin(angle);
                Vector3 ex = new Vector3(ca, 0f, sa);
                Vector3 ey = Vector3.up;
                Vector3 ez = new Vector3(-sa, 0f, ca);

                void RotDetailBox(RailMeshBin bin, float localY, float zDet, float sx, float syAcross, float szH, int lastTier = 2) {
                    float ly = localY * s;
                    Vector3 center = new Vector3(
                        x - ly * sa,
                        hardwareLift + (zDet - StationRailGeometry.BedDrop) * s,
                        cy + shift + ly * ca);
                    bin.OrientedBox(center, ex * sx, ey * (szH * s), ez * (syAcross * s), lastTier);
                }

                if (gap >= 1.8f) {
                    RotDetailBox(Bed, 0f, (.450f + sleeperTopZ) * .5f, .23f, sleeperY, sleeperTopZ - .450f);
                }
                if (gap >= .32f) {
                    for (int rSign = -1; rSign <= 1; rSign += 2) {
                        float ry = rSign * gauge;
                        RotDetailBox(Dark, ry, sleeperTopZ + .006f, .19f, .34f, .012f, lastTier: 1);
                        for (int clip = -1; clip <= 1; clip += 2) {
                            RotDetailBox(Dark, ry + clip * .098f, sleeperTopZ + .013f, .145f, .048f, .024f, lastTier: 1);
                        }
                    }
                }
            }

            // Per-toe switch motor, stretcher bars, frog plate, check rails + flares, and wing rails.
            for (int tIdx = 0; tIdx < toes.Length; tIdx++) {
                float toe = toes[tIdx];
                bool near = Mathf.Abs(toe) < 1e-4f;
                int hand = near ? sign : -sign;
                int dir = near ? branch.End : -branch.End;
                float row = cy + toe;

                float XAt(float targetGap) {
                    float lo = 0f, hi = w;
                    for (int iter = 0; iter < 22; iter++) {
                        float mid = (lo + hi) * .5f;
                        float qx = dir > 0 ? mid - .5f : w - .5f - mid;
                        StationBlockAxis.TurnoutAt(wInt, branch, qx, out double shD, out _);
                        if (Mathf.Abs((float)shD - toe) < targetGap) lo = mid;
                        else hi = mid;
                    }
                    return dir > 0 ? hi - .5f : w - .5f - hi;
                }

                void HardwareBox(RailMeshBin bin, float bx, float by, float bz, float bw, float bd, float bh, float yawRad = 0f) {
                    Vector3 center = HardwarePoint(bx, by, bz);
                    if (Mathf.Abs(yawRad) < 1e-5f) {
                        bin.Box(center, new Vector3(bw, bh * s, bd * s));
                    } else {
                        float ca = Mathf.Cos(yawRad), sa = Mathf.Sin(yawRad);
                        bin.OrientedBox(center,
                            new Vector3(ca, 0f, sa) * bw,
                            Vector3.up * (bh * s),
                            new Vector3(-sa, 0f, ca) * (bd * s));
                    }
                }

                float machine = XAt(.11f);
                float frog = XAt(gauge * 2f * s);
                float sideY = row + hand * 1.27f;
                HardwareBox(Dark, machine, sideY, .574f, .82f, .32f, .15f);
                HardwareBox(Steel, machine, sideY, .66f, .74f, .29f, .03f);
                HardwareBox(Power, machine + (branch.Crossed ? .18f : -.18f), sideY, .684f, .2f, .27f, .02f);
                HardwareBox(Dark, machine - .22f, row + hand * .28f, .536f, .07f, 2.04f, .055f);
                HardwareBox(Dark, machine + .22f, row + hand * .28f, .536f, .07f, 2.04f, .055f);

                float topZ = StationRailGeometry.RailHeadDetailZ;
                HardwareBox(RailWeb, frog, row + hand * gauge, .535f, 1.64f, .48f, .04f);
                float checkY = row - hand * (gauge - .13f);
                HardwareBox(RailWeb, frog, checkY, topZ - .057f, 1.9f, .056f, .094f);
                for (int end = -1; end <= 1; end += 2) {
                    HardwareBox(RailWeb, frog + end * 1.13f, checkY + hand * .044f, topZ - .057f, .38f, .055f, .094f, end * hand * .24f);
                    HardwareBox(Steel, frog + end * .55f, row + hand * (gauge - .13f), topZ - .055f, .76f, .05f, .08f);
                }
            }
            Notes.Add("track-turnout across=" + branch.Across.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
                " crossed=" + (branch.Crossed ? "1" : "0"));
        }

        /* ------------------------------------------------------- ballasted bed */

        /// <summary>
        /// Port of `BallastTrackModel.ts`: trapezoidal crushed-stone gravel ballast prism
        /// with world-metric UVs, shaped prestressed concrete sleepers with waist taper and
        /// chamfered ends, and deterministic LOD0 3D angular gravel stones along the shoulders
        /// and sleeper cribs.
        /// </summary>
        void BuildTaperedSleepers(RailMeshBin bin, float w, float sleeperSpan, int sleepers, float baseZ, float topZ, bool textured) {
            float half = sleeperSpan * .5f;
            float endInset = Mathf.Min(.11f, half * .14f);
            float seatInner = Mathf.Min(.48f, half * .45f);
            float waist = Mathf.Min(.33f, seatInner - .08f);
            float endTop = topZ - .016f;
            float waistTop = topZ - .010f;
            var stations = new (float y, float xb, float xt, float zb, float zt)[] {
                (-half, .112f, .074f, baseZ + .004f, endTop),
                (-(half - endInset), .125f, .090f, baseZ, topZ),
                (-seatInner, .125f, .090f, baseZ, topZ),
                (-waist, .104f, .074f, baseZ + .006f, waistTop),
                (waist, .104f, .074f, baseZ + .006f, waistTop),
                (seatInner, .125f, .090f, baseZ, topZ),
                (half - endInset, .125f, .090f, baseZ, topZ),
                (half, .112f, .074f, baseZ + .004f, endTop),
            };
            var uv00 = new Vector2(0f, 0f);
            var uv10 = new Vector2(1f, 0f);
            var uv11 = new Vector2(1f, 1f);
            var uv01 = new Vector2(0f, 1f);
            void EmitQuad(Vector3 q0, Vector3 q1, Vector3 q2, Vector3 q3, Vector3 hint) {
                if (textured) bin.TexturedQuad(q0, q1, q2, q3, hint, uv00, uv10, uv11, uv01);
                else bin.Quad(q0, q1, q2, q3, hint);
            }
            for (int si = 0; si < sleepers; si++) {
                float sx = ((si + .5f) / sleepers) * w - .5f;
                for (int st = 0; st + 1 < stations.Length; st++) {
                    var a = stations[st];
                    var b = stations[st + 1];
                    Vector3 a0 = HardwarePoint(sx - a.xb, cy + a.y, a.zb);
                    Vector3 a1 = HardwarePoint(sx + a.xb, cy + a.y, a.zb);
                    Vector3 a2 = HardwarePoint(sx + a.xt, cy + a.y, a.zt);
                    Vector3 a3 = HardwarePoint(sx - a.xt, cy + a.y, a.zt);
                    Vector3 b0 = HardwarePoint(sx - b.xb, cy + b.y, b.zb);
                    Vector3 b1 = HardwarePoint(sx + b.xb, cy + b.y, b.zb);
                    Vector3 b2 = HardwarePoint(sx + b.xt, cy + b.y, b.zt);
                    Vector3 b3 = HardwarePoint(sx - b.xt, cy + b.y, b.zt);
                    EmitQuad(a0, a1, b1, b0, Vector3.down);
                    EmitQuad(a1, a2, b2, b1, new Vector3(1f, .4f, 0f));
                    EmitQuad(a2, a3, b3, b2, Vector3.up);
                    EmitQuad(a3, a0, b0, b3, new Vector3(-1f, .4f, 0f));
                }
                var first = stations[0];
                EmitQuad(
                    HardwarePoint(sx - first.xb, cy + first.y, first.zb),
                    HardwarePoint(sx - first.xt, cy + first.y, first.zt),
                    HardwarePoint(sx + first.xt, cy + first.y, first.zt),
                    HardwarePoint(sx + first.xb, cy + first.y, first.zb),
                    Vector3.back);
                var last = stations[stations.Length - 1];
                EmitQuad(
                    HardwarePoint(sx - last.xb, cy + last.y, last.zb),
                    HardwarePoint(sx + last.xb, cy + last.y, last.zb),
                    HardwarePoint(sx + last.xt, cy + last.y, last.zt),
                    HardwarePoint(sx - last.xt, cy + last.y, last.zt),
                    Vector3.forward);
            }
        }

        void BuildBallastBedAndSleepers(float w, float d, int sleepers, float sleeperTopZ) {
            float s = Scale;
            float gauge = StationRailGeometry.RailCentreOffset;
            float baseHalf = Mathf.Max(1.08f, d * .5f - .05f);
            float sleeperSpan = Mathf.Min(2.38f, Mathf.Max(1.86f, d - .34f));
            float shoulderOuterHalf = Mathf.Min(baseHalf - .19f, sleeperSpan * .5f + .08f);
            float shoulderInnerHalf = Mathf.Min(shoulderOuterHalf - .07f, sleeperSpan * .5f - .03f);
            float profileGauge = Mathf.Min(gauge, shoulderInnerHalf - .08f);
            var profile = new[] {
                new Vector2(-baseHalf, .448f),
                new Vector2(-baseHalf + .025f, .464f),
                new Vector2(-shoulderOuterHalf, .532f),
                new Vector2(-shoulderInnerHalf, .512f),
                new Vector2(-profileGauge, .504f),
                new Vector2(0f, .510f),
                new Vector2(profileGauge, .504f),
                new Vector2(shoulderInnerHalf, .512f),
                new Vector2(shoulderOuterHalf, .532f),
                new Vector2(baseHalf - .025f, .464f),
                new Vector2(baseHalf, .448f),
            };
            float x0 = -.5f;
            float x1 = w - .5f;
            float arc = 0f;
            for (int i = 0; i + 1 < profile.Length; i++) {
                float y0Off = profile[i].x, z0 = profile[i].y;
                float y1Off = profile[i + 1].x, z1 = profile[i + 1].y;
                float dy = y1Off - y0Off;
                float dz = z1 - z0;
                float len = Mathf.Sqrt(dy * dy + dz * dz);
                if (len < 1e-6f) continue;
                Vector3 hint = new Vector3(0f, dy / len, -dz / len);
                Vector3 a = HardwarePoint(x0, cy + y0Off, z0);
                Vector3 b = HardwarePoint(x1, cy + y0Off, z0);
                Vector3 c = HardwarePoint(x1, cy + y1Off, z1);
                Vector3 dd = HardwarePoint(x0, cy + y1Off, z1);
                Ballast.TexturedQuad(a, b, c, dd, hint,
                    new Vector2(0f, arc), new Vector2(w, arc),
                    new Vector2(w, arc + len), new Vector2(0f, arc + len));
                arc += len;
            }
            // Underside closing quad.
            var leftPt = profile[0];
            var rightPt = profile[profile.Length - 1];
            Ballast.TexturedQuad(
                HardwarePoint(x0, cy + rightPt.x, rightPt.y),
                HardwarePoint(x1, cy + rightPt.x, rightPt.y),
                HardwarePoint(x1, cy + leftPt.x, leftPt.y),
                HardwarePoint(x0, cy + leftPt.x, leftPt.y),
                Vector3.down,
                new Vector2(0f, 0f), new Vector2(w, 0f),
                new Vector2(w, rightPt.x - leftPt.x), new Vector2(0f, rightPt.x - leftPt.x));
            // End caps at x0 (-x) and x1 (+x).
            for (int endIdx = 0; endIdx < 2; endIdx++) {
                float capX = endIdx == 0 ? x0 : x1;
                Vector3 capHint = endIdx == 0 ? Vector3.left : Vector3.right;
                Vector3 centre = HardwarePoint(capX, cy, leftPt.y);
                Vector2 uvMid = new Vector2(-leftPt.x, 0f);
                for (int i = 0; i + 1 < profile.Length; i++) {
                    Vector3 p0 = HardwarePoint(capX, cy + profile[i].x, profile[i].y);
                    Vector3 p1 = HardwarePoint(capX, cy + profile[i + 1].x, profile[i + 1].y);
                    Ballast.TexturedTriangle(centre, p0, p1, capHint,
                        uvMid,
                        new Vector2(profile[i].x - leftPt.x, profile[i].y - leftPt.y),
                        new Vector2(profile[i + 1].x - leftPt.x, profile[i + 1].y - leftPt.y));
                }
            }

            // Shaped prestressed concrete sleepers (III型混凝土轨枕) embedded in the ballast.
            BuildTaperedSleepers(BallastSleeper, w, sleeperSpan, sleepers, .460f, sleeperTopZ, textured: true);

            // Deterministic LOD0 3D angular crushed gravel stones along shoulders and sleeper cribs.
            int stoneCount = Mathf.Min(1200, Mathf.Max(24, Mathf.RoundToInt(w * 10f)));
            uint seed = (uint)((Mathf.RoundToInt(w) * 73856093) ^ (Mathf.RoundToInt(d * 10f) * 19349663) ^ 0x31a9c5);
            float NextRand() {
                seed += 0x6d2b79f5u;
                uint t = seed;
                t = (t ^ (t >> 15)) * (t | 1u);
                t ^= t + (t ^ (t >> 7)) * (t | 61u);
                return ((t ^ (t >> 14)) & 0xffffffffu) / 4294967296f;
            }
            float SampleZ(float yOff) {
                if (yOff <= profile[0].x) return profile[0].y;
                for (int k = 0; k + 1 < profile.Length; k++) {
                    if (yOff <= profile[k + 1].x) {
                        float span = profile[k + 1].x - profile[k].x;
                        float t = span > 1e-6f ? (yOff - profile[k].x) / span : 0f;
                        return profile[k].y + (profile[k + 1].y - profile[k].y) * t;
                    }
                }
                return profile[profile.Length - 1].y;
            }
            float pitch = w / sleepers;
            for (int i = 0; i < stoneCount; i++) {
                float band = (i + NextRand()) / stoneCount;
                float sx = -.45f + band * Mathf.Max(.1f, w - .1f);
                float x = sx;
                float yOff;
                if (i % 5 < 3) {
                    float side = (i & 1) == 0 ? 1f : -1f;
                    float alongSlope = NextRand();
                    float minY = shoulderOuterHalf - .06f;
                    float maxY = baseHalf - .04f;
                    yOff = side * (minY + alongSlope * (maxY - minY));
                } else {
                    int cribIdx = Mathf.Clamp(Mathf.FloorToInt((sx + .5f) / pitch), 0, sleepers - 1);
                    float cribCentre = cribIdx * pitch - .5f;
                    x = Mathf.Clamp(cribCentre + (NextRand() - .5f) * Mathf.Min(.24f, pitch * .45f), -.46f, w - .54f);
                    yOff = (NextRand() * 2f - 1f) * (shoulderOuterHalf - .12f);
                    if (Mathf.Abs(Mathf.Abs(yOff) - gauge) < .18f) {
                        yOff = (NextRand() * 2f - 1f) * Mathf.Max(.2f, gauge - .22f);
                    }
                }
                float sz = SampleZ(yOff) + .004f + NextRand() * .008f;
                Vector3 centre = HardwarePoint(x, cy + yOff, sz);
                Quaternion rot = Quaternion.Euler(NextRand() * 180f, NextRand() * 180f, NextRand() * 180f);
                Vector3 sc = new Vector3(
                    .028f + NextRand() * .028f,
                    (.014f + NextRand() * .015f) * s,
                    (.024f + NextRand() * .024f) * s);
                Ballast.Octahedron(centre, rot, sc, NextRand(), lastTier: 0);
            }
        }

        /* --------------------------------------------------------- bridge deck */

        /// <summary>
        /// The raised deck, its two shoulders and the barrier/railing along each edge — the
        /// port of `TrackModel.ts`'s `cfg.bridge` branch (`buildBridgeEdgeConcrete`,
        /// `buildBridgeNoiseBarrier`, `buildBridgeRailing`).
        ///
        /// The deck hangs `BRIDGE_DECK_DEPTH` (1 m) below the rail bed and spans the screen-door
        /// centre lines (`bridgeSpan`); each shoulder is the concrete step between the bed edge
        /// and the barrier line, raised to the barrier's footing. Both stop at any catenary
        /// gantry upright, including one a neighbouring run owns across the module seam.
        /// </summary>
        void BuildBridgeDeck(float w, float d) {
            var options = Bridge;
            float support = StationRailGeometry.TrackSideFixtureOffset(d, options.VehicleWidth);
            BridgeSupportOffset = support;
            float span = options.HasRailing || HasGantry || !options.GroundTrack ? Mathf.Max(d, support * 2f + .12f) : d;
            BridgeSpan = span;
            float shoulderDepth = (span - d) * .5f;
            bool sound = options.SoundBarrier;
            // The deck slab first: trim any side overhang that would sit inside an adjacent
            // solid block at `z - 1` so both stay at their exact saved coordinates without
            // bottom or end-face Z-fighting.
            float deckCenterZ = (BedTop - RailBridgeOptions.DeckDepth) * .5f;
            float deckHeight = RailBridgeOptions.DeckDepth + BedTop;
            if (shoulderDepth <= 1e-6f || (options.NegDeckOpen == null && options.PosDeckOpen == null)) {
                Box(Deck, V(cx, cy, deckCenterZ), S(w, span, deckHeight));
            } else {
                int cellCount = Mathf.Max(1, Mathf.RoundToInt(w));
                int runStart = 0;
                while (runStart < cellCount) {
                    bool keepNeg = options.NegDeckOpen == null || runStart >= options.NegDeckOpen.Length || options.NegDeckOpen[runStart];
                    bool keepPos = options.PosDeckOpen == null || runStart >= options.PosDeckOpen.Length || options.PosDeckOpen[runStart];
                    int runEnd = runStart + 1;
                    while (runEnd < cellCount) {
                        bool nextNeg = options.NegDeckOpen == null || runEnd >= options.NegDeckOpen.Length || options.NegDeckOpen[runEnd];
                        bool nextPos = options.PosDeckOpen == null || runEnd >= options.PosDeckOpen.Length || options.PosDeckOpen[runEnd];
                        if (nextNeg != keepNeg || nextPos != keepPos) break;
                        runEnd++;
                    }
                    float x0 = runStart - .5f;
                    float x1 = runEnd == cellCount ? w - .5f : runEnd - .5f;
                    float y0 = -.5f - (keepNeg ? shoulderDepth : 0f);
                    float y1 = (d - .5f) + (keepPos ? shoulderDepth : 0f);
                    Box(Deck, V((x0 + x1) * .5f, (y0 + y1) * .5f, deckCenterZ), S(x1 - x0, y1 - y0, deckHeight));
                    runStart = runEnd;
                }
            }
            // The shoulder rises to the barrier's own footing: 0.5 m under a noise barrier,
            // 0.55 m under a railing (`buildTrack`).
            float shoulderTop = sound ? .5f : .55f;
            for (int side = -1; options.HasRailing && side <= 1; side += 2) {
                float y = cy + side * support;
                float shoulderY = cy + side * (d * .5f + shoulderDepth * .5f);
                var ownPostXs = OwnGantryPostXs(y, support);
                var postXs = new List<float>(ownPostXs);
                AppendNeighborPostXs(postXs, y);
                postXs.Sort();
                var solidBelow = side < 0 ? options.NegShoulderSolidBelow : options.PosShoulderSolidBelow;
                AppendBridgeShoulder(w, shoulderY, shoulderDepth, shoulderTop, postXs, solidBelow);
                bool capStart = side < 0 ? options.CapNegStart : options.CapPosStart;
                bool capEnd = side < 0 ? options.CapNegEnd : options.CapPosEnd;
                if (sound) BuildBridgeNoiseBarrier(w, y, options.BarrierTop, ownPostXs.Count > 0, capStart, capEnd);
                else BuildBridgeRailing(w, y, ownPostXs.Count > 0, capStart, capEnd);
            }
            Notes.Add("track-bridge span=" + span.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
                " support=" + support.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
                " railing=" + options.Railing +
                " neighborPosts=" + options.NeighborPosts.Count);
        }

        /// <summary>`buildBridgeEdgeConcrete`: the shoulder step, split around every upright.</summary>
        void AppendBridgeShoulder(float w, float y, float depth, float top, List<float> postXs, bool[] solidBelow = null) {
            const float halfPost = .06f;
            float end = w - .5f;
            float start = -.5f;
            foreach (var x in postXs) {
                if (x + halfPost <= start || x - halfPost >= end) continue;
                Section(start, Math.Min(end, x - halfPost));
                start = Math.Min(end, Math.Max(start, x + halfPost));
            }
            Section(start, end);
            void Emit(float lo, float hi, float loZ) {
                if (hi <= lo || top <= loZ) return;
                Box(Deck, V((lo + hi) * .5f, y, (top + loZ) * .5f), S(hi - lo, depth, top - loZ));
            }
            void Section(float lo, float hi) {
                if (hi <= lo) return;
                if (solidBelow == null || solidBelow.Length == 0) {
                    Emit(lo, hi, BedTop);
                    return;
                }
                int cellCount = Mathf.Max(1, Mathf.RoundToInt(w));
                int firstCell = Mathf.Max(0, Mathf.FloorToInt(lo + .5f));
                int lastCell = Mathf.Min(cellCount - 1, Mathf.CeilToInt(hi + .5f) - 1);
                float segStart = lo;
                float segLoZ = float.NaN;
                for (int i = firstCell; i <= lastCell; i++) {
                    float cStart = Mathf.Max(lo, i - .5f);
                    float cEnd = Mathf.Min(hi, i == cellCount - 1 ? end : i + .5f);
                    if (cEnd <= cStart + 1e-6f) continue;
                    float cellLoZ = i < solidBelow.Length && solidBelow[i] ? Mathf.Max(BedTop, 0f) : BedTop;
                    if (!float.IsNaN(segLoZ) && Mathf.Abs(cellLoZ - segLoZ) > 1e-6f) {
                        Emit(segStart, cStart, segLoZ);
                        segStart = cStart;
                    } else if (float.IsNaN(segLoZ)) {
                        segStart = cStart;
                    }
                    segLoZ = cellLoZ;
                }
                if (!float.IsNaN(segLoZ)) Emit(segStart, hi, segLoZ);
            }
        }

        /// <summary>
        /// `buildBridgeNoiseBarrier`: a glazed barrier on opaque lower panels between steel
        /// posts every two metres — a half-height one tops out at 2 m and the full one at 3.5 m.
        /// Panels and rails stop at every post, and never share a face with it.
        /// </summary>
        void BuildBridgeNoiseBarrier(float w, float y, float top, bool gantryOwnsUprights, bool capStart, bool capEnd) {
            const float baseZ = .5f;
            const float halfPost = .06f;
            const float railHeight = .08f;
            const float glazing = .003f;
            float height = top - baseZ;
            float middle = baseZ + height * 2f / 3f;
            float minX = -.5f;
            float maxX = w - .5f;

            void AddPost(float x) {
                Box(Steel, V(x, y, baseZ + height * .5f), S(halfPost * 2f, halfPost * 2f, height));
                // Structural H-beam post hardware (bolted twin anchor shoes, gussets, web flanges,
                // transom cleats, and 4-sided top weather collar strictly inside [baseZ, top]).
                float baseX0 = Mathf.Max(minX, x - .110f);
                float baseX1 = Mathf.Min(maxX, x + .110f);
                float baseW = baseX1 - baseX0;
                float baseCX = (baseX0 + baseX1) * .5f;
                float colX0 = Mathf.Max(minX, x - halfPost - .010f);
                float colX1 = Mathf.Min(maxX, x + halfPost + .010f);
                for (int side = -1; side <= 1; side += 2) {
                    Dark.Box(V(baseCX, y + side * .060f, baseZ + .012f), S(baseW, .026f, .024f), lastTier: 1);
                    for (int gxi = -1; gxi <= 1; gxi += 2) {
                        float gx = x + gxi * .048f;
                        if (gx - .007f >= minX && gx + .007f <= maxX)
                            Dark.Box(V(gx, y + side * .066f, baseZ + .072f), S(.014f, .014f, .096f), lastTier: 1);
                    }
                    for (int bxi = -1; bxi <= 1; bxi += 2) {
                        float bx = x + bxi * .086f;
                        if (bx >= baseX0 + .012f && bx <= baseX1 - .012f)
                            Steel.Tube(V(bx, y + side * .060f, baseZ + .024f), V(bx, y + side * .060f, baseZ + .040f), .0085f, 6, lastTier: 0);
                    }
                    // Top 4-sided weather collar (flush at top, clamped strictly inside [minX, maxX]).
                    Dark.Box(V((colX0 + colX1) * .5f, y + side * (halfPost + .005f), top - .010f), S(colX1 - colX0, .010f, .020f), lastTier: 1);
                    if (side < 0 ? x - halfPost - .010f >= minX - 1e-6f : x + halfPost + .010f <= maxX + 1e-6f)
                        Dark.Box(V(x + side * (halfPost + .005f), y, top - .010f), S(.010f, halfPost * 2f, .020f), lastTier: 1);
                }
                float webZ0 = baseZ + .125f;
                float webZ1 = top - .024f;
                if (webZ1 > webZ0 + .10f) {
                    float webMid = (webZ0 + webZ1) * .5f;
                    float webH = webZ1 - webZ0;
                    float cleatX0 = Mathf.Max(minX, x - .062f);
                    float cleatX1 = Mathf.Min(maxX, x + .062f);
                    float cleatW = cleatX1 - cleatX0;
                    float cleatCX = (cleatX0 + cleatX1) * .5f;
                    for (int side = -1; side <= 1; side += 2) {
                        float fy = y + side * (halfPost + .0038f);
                        for (int fxi = -1; fxi <= 1; fxi += 2)
                            Dark.Box(V(x + fxi * .048f, fy, webMid), S(.024f, .0076f, webH), lastTier: 1);
                        Dark.Box(V(cleatCX, y + side * (halfPost + .005f), middle), S(cleatW, .010f, railHeight), lastTier: 1);
                        Dark.Box(V(cleatCX, y + side * (halfPost + .005f), top - railHeight * .5f), S(cleatW, .010f, railHeight), lastTier: 1);
                    }
                }
            }

            var externalCuts = new List<Vector2>();
            foreach (var post in Bridge.NeighborPosts)
                if (Mathf.Abs(post.y - y) < halfPost * 2f - 1e-6f)
                    externalCuts.Add(new Vector2(post.x - halfPost, post.x + halfPost));
            var cuts = new List<Vector2>(externalCuts);
            for (float x = 0f; x < w; x += 2f) {
                bool gantry = gantryOwnsUprights && Mathf.Approximately(Mathf.Repeat(x, 8f), 0f);
                bool inside = false;
                for (int i = 0; i < externalCuts.Count; i++) {
                    var cut = externalCuts[i];
                    if (cut.x < x + halfPost && cut.y > x - halfPost) { inside = true; break; }
                }
                if (!gantry && inside) continue;
                cuts.Add(new Vector2(x - halfPost, x + halfPost));
                // The gantry supplies the upright at this position; every surrounding frame and
                // panel stops at its faces rather than passing through it.
                if (!gantry) AddPost(x);
            }
            void AddEndCap(float x) {
                for (int i = 0; i < cuts.Count; i++) {
                    var cut = cuts[i];
                    if (cut.x < x + halfPost - 1e-6f && cut.y > x - halfPost + 1e-6f) return;
                }
                cuts.Add(new Vector2(x - halfPost, x + halfPost));
                AddPost(x);
            }
            if (capStart) AddEndCap(minX + halfPost);
            if (capEnd) AddEndCap(maxX - halfPost);
            cuts.Sort((a, b) => a.x.CompareTo(b.x));
            float start = minX;
            float end = maxX;
            for (int i = 0; i < cuts.Count; i++) {
                var cut = cuts[i];
                if (cut.y <= start || cut.x >= end) continue;
                Bay(start, Math.Min(end, cut.x));
                start = Math.Min(end, Math.Max(start, cut.y));
            }
            Bay(start, end);
            void Bay(float lo, float hi) {
                if (hi <= lo) return;
                float x = (lo + hi) * .5f;
                float width = hi - lo;
                float lowerTop = middle - railHeight * .5f;
                float lowerH = lowerTop - baseZ;
                float glassBottom = middle + railHeight * .5f + glazing;
                float glassTop = top - railHeight - glazing;
                float glassH = glassTop - glassBottom;
                Box(Panel, V(x, y, (baseZ + lowerTop) * .5f), S(width, .08f, lowerH));
                if (width > glazing * 2f)
                    Box(Steel, V(x, y, (glassBottom + glassTop) * .5f), S(width - glazing * 2f, .08f, glassH));
                Box(Steel, V(x, y, middle), S(width, halfPost * 2f, railHeight));
                Box(Steel, V(x, y, top - railHeight * .5f), S(width, halfPost * 2f, railHeight));

                bool touchesPostStart = lo > minX + 1e-4f;
                bool touchesPostEnd = hi < maxX - 1e-4f;
                if (width > .04f) {
                    // Bottom kick-trim & acoustic cassette horizontal shadow grooves.
                    for (int side = -1; side <= 1; side += 2) {
                        Dark.Box(V(x, y + side * .043f, baseZ + .020f), S(width, .006f, .040f), lastTier: 1);
                    }
                    int cassettes = Mathf.Max(2, Mathf.RoundToInt(lowerH / .48f));
                    float pitch = lowerH / cassettes;
                    for (int ci = 1; ci < cassettes; ci++) {
                        float gz = baseZ + ci * pitch;
                        for (int side = -1; side <= 1; side += 2) {
                            Dark.Box(V(x, y + side * .0425f, gz), S(width, .005f, .016f), lastTier: 1);
                        }
                    }
                    if (width > 1.2f) {
                        for (int side = -1; side <= 1; side += 2)
                            Dark.Box(V(x, y + side * .0415f, (baseZ + lowerTop) * .5f), S(.010f, .003f, lowerH - .045f), lastTier: 0);
                    }
                    // Glazing perimeter EPDM channels & stainless retention clamp clips.
                    if (width > .06f && glassH > .08f) {
                        const float gasketH = .018f;
                        Dark.Box(V(x, y, middle + railHeight * .5f + gasketH * .5f), S(width, .094f, gasketH), lastTier: 1);
                        Dark.Box(V(x, y, top - railHeight - gasketH * .5f), S(width, .094f, gasketH), lastTier: 1);
                        int clips = width < .7f ? 1 : Mathf.Max(2, Mathf.RoundToInt(width / .72f));
                        for (int ci = 0; ci < clips; ci++) {
                            float cxClip = width < .7f ? x : lo + ((ci + .5f) / clips) * width;
                            for (int side = -1; side <= 1; side += 2) {
                                Dark.Box(V(cxClip, y + side * .052f, middle + railHeight * .5f + .016f), S(.056f, .010f, .036f), lastTier: 0);
                                Dark.Box(V(cxClip, y + side * .052f, top - railHeight - .016f), S(.056f, .010f, .036f), lastTier: 0);
                            }
                        }
                    }
                    // Top rail side crown trim + middle/top rail reveal grooves & post splice cleats.
                    float topRailMidZ = top - railHeight * .5f;
                    for (int side = -1; side <= 1; side += 2) {
                        Dark.Box(V(x, y + side * (halfPost + .004f), top - .008f), S(width, .008f, .016f), lastTier: 1);
                        Dark.Box(V(x, y + side * (halfPost + .0016f), middle), S(width, .0032f, .010f), lastTier: 1);
                        Dark.Box(V(x, y + side * (halfPost + .0016f), topRailMidZ), S(width, .0032f, .010f), lastTier: 1);
                    }
                    if (width > .16f) {
                        if (touchesPostStart) {
                            for (int side = -1; side <= 1; side += 2) {
                                Dark.Box(V(lo + .024f, y + side * (halfPost + .004f), middle), S(.036f, .008f, railHeight - .010f), lastTier: 0);
                                Dark.Box(V(lo + .024f, y + side * (halfPost + .004f), topRailMidZ), S(.036f, .008f, railHeight - .010f), lastTier: 0);
                            }
                        }
                        if (touchesPostEnd) {
                            for (int side = -1; side <= 1; side += 2) {
                                Dark.Box(V(hi - .024f, y + side * (halfPost + .004f), middle), S(.036f, .008f, railHeight - .010f), lastTier: 0);
                                Dark.Box(V(hi - .024f, y + side * (halfPost + .004f), topRailMidZ), S(.036f, .008f, railHeight - .010f), lastTier: 0);
                            }
                        }
                    }
                }
            }
        }

        /// <summary>`buildBridgeRailing`: a top rail at 1.25 m on posts every two metres with knee rail, balusters, and bolted post shoes.</summary>
        void BuildBridgeRailing(float w, float y, bool gantryOwnsUprights, bool capStart, bool capEnd) {
            float railCx = (w - 1f) * .5f;
            float minX = -.5f;
            float maxX = w - .5f;
            const float postHalf = .04f;

            bool BlockedByNeighbor(float px) {
                if (Bridge.NeighborPosts == null) return false;
                for (int i = 0; i < Bridge.NeighborPosts.Count; i++) {
                    var post = Bridge.NeighborPosts[i];
                    if (Mathf.Abs(post.y - y) >= .12f - 1e-6f) continue;
                    if (post.x - .06f < px + postHalf - 1e-6f && post.x + .06f > px - postHalf + 1e-6f) return true;
                }
                return false;
            }

            bool effCapStart = capStart && !BlockedByNeighbor(minX + postHalf);
            bool effCapEnd = capEnd && !BlockedByNeighbor(maxX - postHalf);
            float railLo = effCapStart ? minX + postHalf * 2f : minX;
            float railHi = effCapEnd ? maxX - postHalf * 2f : maxX;
            float railW = railHi - railLo;
            float railMid = (railLo + railHi) * .5f;

            Box(Steel, V(railCx, y, 1.25f), S(w, .08f, .08f));
            for (int side = -1; side <= 1; side += 2) {
                Dark.Box(V(railCx, y + side * .044f, 1.281f), S(w, .008f, .018f), lastTier: 1);
                Dark.Box(V(railCx, y + side * .0415f, 1.25f), S(w, .003f, .009f), lastTier: 1);
            }
            if (railW > .01f) {
                Steel.Box(V(railMid, y, .92f), S(railW, .044f, .044f), lastTier: 1);
                Dark.Box(V(railMid, y, .64f), S(railW, .040f, .036f), lastTier: 1);
            }
            for (float bx = -.375f; bx < maxX; bx += .25f) {
                if (bx - .016f < railLo - 1e-6f || bx + .016f > railHi + 1e-6f) continue;
                Dark.Box(V(bx, y, .934f), S(.022f, .022f, .552f), lastTier: 1);
                Dark.Box(V(bx, y, .92f), S(.032f, .052f, .022f), lastTier: 0);
            }

            void AddPost(float x, int capDir) {
                bool cap = capDir != 0;
                float inset = cap ? .004f : 0f;
                float postW = .08f - inset;
                float postX = x - capDir * (inset * .5f);
                Box(Steel, V(postX, y, cap ? .88f : .9f), S(postW, .08f, cap ? .66f : .7f));
                float bp0 = Mathf.Max(minX, x - .086f);
                float bp1 = Mathf.Min(maxX, x + .086f);
                Dark.Box(V((bp0 + bp1) * .5f, y, .560f), S(bp1 - bp0, .132f, .020f), lastTier: 1);
                float col0 = Mathf.Max(minX, x - .052f);
                float col1 = Mathf.Min(maxX, x + .052f);
                Dark.Box(V((col0 + col1) * .5f, y, .590f), S(col1 - col0, .104f, .040f), lastTier: 1);
                for (int sxi = -1; sxi <= 1; sxi += 2) {
                    float bx = x + sxi * .064f;
                    if (bx < bp0 + .010f || bx > bp1 - .010f) continue;
                    for (int syi = -1; syi <= 1; syi += 2) {
                        Steel.Tube(V(bx, y + syi * .046f, .570f), V(bx, y + syi * .046f, .585f), .007f, 6, lastTier: 0);
                    }
                }
                float cl0 = Mathf.Max(minX, x - .049f);
                float cl1 = Mathf.Min(maxX, x + .049f);
                Dark.Box(V((cl0 + cl1) * .5f, y, .92f), S(cl1 - cl0, .096f, .064f), lastTier: 1);
                Dark.Box(V((cl0 + cl1) * .5f, y, .64f), S(cl1 - cl0, .096f, .052f), lastTier: 1);
                float sad0 = Mathf.Max(minX, x - .074f);
                float sad1 = Mathf.Min(maxX, x + .074f);
                Dark.Box(V((sad0 + sad1) * .5f, y, 1.198f), S(sad1 - sad0, .096f, .024f), lastTier: 1);
            }

            for (float x = 0f; x < w; x += 2f) {
                if (gantryOwnsUprights && Mathf.Approximately(Mathf.Repeat(x, 8f), 0f)) continue;
                AddPost(x, 0);
            }
            if (effCapStart) AddPost(minX + postHalf, -1);
            if (effCapEnd) AddPost(maxX - postHalf, 1);
        }

        /// <summary>
        /// The gantry uprights this run owns on one barrier line (`trackGantryLayout`): a bridge
        /// catenary run stands one every eight metres, on the conductor-rail side only.
        /// </summary>
        List<float> OwnGantryPostXs(float y, float support) {
            var xs = new List<float>();
            if (!HasGantry) return xs;
            int side = ThirdRailSide == 0 ? -1 : ThirdRailSide;
            float gantryY = cy + side * support;
            if (Mathf.Abs(gantryY - y) > .12f) return xs;
            for (float x = 0f; x < Width; x += 8f) xs.Add(x);
            return xs;
        }

        /// <summary>`neighboringGantryPosts`' x list for one barrier line.</summary>
        void AppendNeighborPostXs(List<float> xs, float y) {
            if (Bridge.NeighborPosts == null || Bridge.NeighborPosts.Count == 0) return;
            for (int i = 0; i < Bridge.NeighborPosts.Count; i++) {
                var post = Bridge.NeighborPosts[i];
                if (Mathf.Abs(post.y - y) >= .12f - 1e-6f) continue;
                xs.Add(post.x);
            }
        }

        /* ------------------------------------------------------ local-axis helpers */

        /// <summary>Source-frame point (along, across, up) → Unity local (along, up, across).</summary>
        internal static Vector3 V(float along, float across, float up) => new Vector3(along, up, across);

        /// <summary>Source-frame size (along, across, up) → Unity local (along, up, across).</summary>
        internal static Vector3 S(float along, float across, float up) => new Vector3(along, up, across);

        static void Box(RailMeshBin bin, Vector3 centre, Vector3 size) => bin.Box(centre, size);

        Vector3 HardwarePoint(float along, float across, float upDetail) {
            float s = Scale;
            float hardwareLift = StationRailGeometry.HardwareLift(s);
            return new Vector3(
                along,
                hardwareLift + (upDetail - StationRailGeometry.BedDrop) * s,
                cy * (1f - s) + across * s);
        }

        /// <summary>
        /// One running-gear box: apply the source's hardware group — across correction
        /// <c>cy·(1−scale)</c>, up scale, the lift and the final `TRACK_BED_DROP` shift.
        /// </summary>
        void Detail(RailMeshBin bin, Vector3 centre, Vector3 size, int lastTier = 2) {
            float s = Scale;
            float hardwareLift = StationRailGeometry.HardwareLift(s);
            // `centre` is already in Unity local axes: y is up, z is across.
            bin.Box(
                new Vector3(centre.x,
                    hardwareLift + (centre.y - StationRailGeometry.BedDrop) * s,
                    cy * (1f - s) + centre.z * s),
                new Vector3(size.x, size.y * s, size.z * s), lastTier);
        }

        /// <summary>
        /// Port of `TrackStopper.ts:buildTrackStopper`: heavy spring rail buffer stop clamped onto
        /// both running rails at the track's far end (`end = +1` local +x, `end = −1` local −x).
        /// </summary>
        void BuildStopper(int end) {
            StopperEnd = end;
            float w = Width;
            float s = Scale;
            float gauge = StationRailGeometry.RailCentreOffset;
            float railHeadDetailZ = StationRailGeometry.RailHeadDetailZ;
            const float headCentreH = .94f;
            const float rearFootU = 2.2f;
            const float tailClearance = .35f;
            float uScale = w >= 3f ? 1f : Mathf.Max(.35f, (w - .4f) / (rearFootU + tailClearance));
            float tail = w >= 3f ? tailClearance : .2f;
            float seam = end > 0 ? w - .5f : -.5f;
            float xFront = seam - end * (tail + rearFootU * uScale);
            float XOf(float u) => xFront + end * u * uScale;
            float ZOf(float h) => railHeadDetailZ + h;

            void StopperBox(RailMeshBin bin, float u0, float u1, float yOff, float h0, float h1, float widthY, int lastTier = 2) {
                float xa = XOf(u0);
                float xb = XOf(u1);
                Vector3 centre = HardwarePoint((xa + xb) * .5f, cy + yOff, ZOf((h0 + h1) * .5f));
                bin.OrientedBox(
                    centre,
                    new Vector3(Mathf.Max(.005f, Mathf.Abs(xb - xa)), 0f, 0f),
                    new Vector3(0f, Mathf.Max(.005f, Mathf.Abs(h1 - h0)) * s, 0f),
                    new Vector3(0f, 0f, widthY * s),
                    lastTier);
            }

            void StrutFrame(Vector3 from, Vector3 to, out Vector3 mid, out Vector3 delta, out Vector3 sideAxis, out Vector3 upAxis) {
                delta = to - from;
                mid = (from + to) * .5f;
                Vector3 dir = delta.normalized;
                sideAxis = Vector3.Cross(Vector3.up, dir).normalized;
                upAxis = Vector3.Cross(dir, sideAxis).normalized;
                if (upAxis.y < 0f) upAxis = -upAxis;
            }

            // 1. Vertical bumper strike plate facing the approaching train (-end) + return flanges.
            StopperBox(Stopper, 0f, .05f, 0f, .68f, 1.20f, .56f);
            for (int side = -1; side <= 1; side += 2) {
                StopperBox(Stopper, .05f, .11f, side * .26f, .68f, 1.20f, .04f);
            }
            StopperBox(Stopper, .05f, .11f, 0f, 1.165f, 1.20f, .56f);
            StopperBox(Stopper, .05f, .11f, 0f, .68f, .715f, .56f);
            StopperBox(Dark, -.004f, .004f, 0f, .72f, .90f, .026f, lastTier: 0);
            StopperBox(Insulator, .052f, .106f, -.18f, 1.201f, 1.207f, .11f, lastTier: 0);

            // 2. Central spring-bay guide core + 2×2 heavy helical coil springs.
            StopperBox(Stopper, .08f, .36f, 0f, .83f, 1.05f, .16f);
            const int steps = 28;
            const float turns = 3.5f;
            const float coilR = .068f;
            const float wireR = .021f;
            var coilPoints = new Vector3[steps + 1];
            for (int sy = -1; sy <= 1; sy += 2) {
                for (int sz = -1; sz <= 1; sz += 2) {
                    float springY = cy + sy * .135f;
                    float springZ = ZOf(headCentreH + sz * .125f);
                    for (int k = 0; k <= steps; k++) {
                        float t = k / (float)steps;
                        float angle = t * turns * Mathf.PI * 2f;
                        coilPoints[k] = HardwarePoint(
                            XOf(.062f + t * (.348f - .062f)),
                            springY + Mathf.Cos(angle) * coilR,
                            springZ + Mathf.Sin(angle) * coilR);
                    }
                    Stopper.SweepTube(coilPoints, wireR * s, 6, lastTier: 1);
                }
            }

            // 3. Bolted spring housing + clamping plates + shoulder yokes + top studs.
            StopperBox(Stopper, .36f, .72f, 0f, .70f, 1.18f, .52f);
            StopperBox(Stopper, .34f, .74f, 0f, 1.17f, 1.22f, .58f);
            StopperBox(Stopper, .34f, .74f, 0f, .66f, .71f, .58f);
            for (int side = -1; side <= 1; side += 2) {
                StopperBox(Stopper, .38f, .66f, side * .285f, .74f, 1.14f, .06f);
                StopperBox(Stopper, .60f, .80f, side * .27f, .72f, 1.16f, .075f);
                StopperBox(Dark, .49f, .55f, side * .325f, .91f, .97f, .04f, lastTier: 0);
                StopperBox(Dark, .41f, .45f, side * .20f, 1.22f, 1.28f, .04f, lastTier: 0);
                StopperBox(Dark, .61f, .65f, side * .20f, 1.22f, 1.28f, .04f, lastTier: 0);
            }
            StopperBox(Stopper, .70f, .86f, 0f, .76f, 1.06f, .46f);

            // 4. Two front tension legs + rail clamp fishplates + transverse under-rail cross-tie.
            StopperBox(Stopper, .14f, .30f, 0f, -.115f, -.055f, gauge * 2f + .22f);
            for (int side = -1; side <= 1; side += 2) {
                Vector3 fFrom = HardwarePoint(XOf(.64f), cy + side * .29f, ZOf(1.04f));
                Vector3 fTo = HardwarePoint(XOf(.22f), cy + side * gauge, ZOf(-.04f));
                StrutFrame(fFrom, fTo, out var fMid, out var fDelta, out var fSide, out var fUp);
                Stopper.OrientedBox(fMid, fDelta, fSide * (.068f * s), fUp * (.125f * s));
                StopperBox(Stopper, 0f, .44f, side * (gauge + .065f), -.065f, .025f, .045f);
                StopperBox(Stopper, .10f, .34f, side * (gauge - .055f), -.065f, .01f, .036f);
                StopperBox(Dark, .062f, .098f, side * (gauge + .095f), -.035f, 0f, .025f, lastTier: 0);
                StopperBox(Dark, .342f, .378f, side * (gauge + .095f), -.035f, 0f, .025f, lastTier: 0);
            }

            // 5. Two rear compression I-beams (web + top/bottom flanges) + rear rail clamp shoes.
            for (int side = -1; side <= 1; side += 2) {
                Vector3 rFrom = HardwarePoint(XOf(.74f), cy + side * .24f, ZOf(.94f));
                Vector3 rTo = HardwarePoint(XOf(rearFootU), cy + side * gauge, ZOf(.03f));
                StrutFrame(rFrom, rTo, out var rMid, out var rDelta, out var rSide, out var rUp);
                float flangeOff = .077f * s;
                Stopper.OrientedBox(rMid, rDelta, rSide * (.026f * s), rUp * (.132f * s));
                Stopper.OrientedBox(rMid + rUp * flangeOff, rDelta, rSide * (.115f * s), rUp * (.022f * s));
                Stopper.OrientedBox(rMid - rUp * flangeOff, rDelta, rSide * (.115f * s), rUp * (.022f * s));
                float outwardSign = rSide.z * side >= 0f ? 1f : -1f;
                Vector3 tagCentre = Vector3.Lerp(rFrom, rTo, .28f) + rSide * (outwardSign * .016f * s);
                Insulator.OrientedBox(tagCentre, rDelta.normalized * .15f, rSide * (.004f * s), rUp * (.075f * s), lastTier: 0);

                StopperBox(Stopper, rearFootU - .16f, rearFootU + .18f, side * gauge, -.06f, .04f, .18f);
                StopperBox(Stopper, rearFootU - .18f, rearFootU + .18f, side * (gauge + .075f), -.065f, .02f, .04f);
                StopperBox(Dark, rearFootU - .128f, rearFootU - .092f, side * (gauge + .102f), -.035f, 0f, .025f, lastTier: 0);
                StopperBox(Dark, rearFootU + .092f, rearFootU + .128f, side * (gauge + .102f), -.035f, 0f, .025f, lastTier: 0);
            }

            Notes.Add("track-stopper end=" + (end > 0 ? "end" : "start") +
                " front=" + xFront.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
        }

        /// <summary>`TrackDetails.ts:buildThirdRail`: guarded conductor rail, cover and insulators.</summary>
        void BuildThirdRail() {
            float w = Width, d = Depth;
            int side = ThirdRailSide == 0 ? -1 : ThirdRailSide;
            float ty = cy + side * 1.05f;
            ThirdRailSide = side;
            ThirdRailLocalY = ty;
            Detail(Dark, V(cx, ty, .62f), S(w, .09f, .09f));
            Detail(Power, V(cx, ty + side * .12f, .8f), S(w, .34f, .05f));
            Detail(Power, V(cx, ty + side * .28f, .8f), S(w, .05f, .22f));
            int n = Mathf.Max(2, Mathf.RoundToInt(w / 4f));
            for (int i = 0; i < n; i++) {
                float x = ((i + .5f) / n) * w - .5f;
                Detail(Dark, V(x, ty, .5f), S(.24f, .28f, .025f));
                Detail(Insulator, V(x, ty, .54f), S(.13f, .13f, .08f));
                Detail(Dark, V(x, ty, .59f), S(.2f, .17f, .025f));
            }
            Notes.Add("track-third-rail side=" + side + " localY=" + ty.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
        }

        /// <summary>
        /// Port of `CatenaryModel.ts:buildTrackCatenary` for the 5 m storey profile:
        /// rigid aluminium overhead conductor rail under slabs and inside tunnels, and
        /// single-sided cantilever gantries with a sagging parabolic messenger wire,
        /// droppers, ribbed insulators, cleats, and return conductor on open runs/bridges.
        /// Contact wire sits level at `TrainContactWireZ(Scale)` (`3.903 m` at `0.98`)
        /// reaching both module seams (`-0.5 .. w - 0.5`).
        /// </summary>
        void BuildCatenary() {
            string effective = EffectiveCatenaryStyle;
            if (string.Equals(effective, "none", StringComparison.Ordinal)) {
                RigidCatenary = false;
                CatenarySuppressed = true;
                Notes.Add("track-catenary:none");
                return;
            }
            float w = Width, d = Depth;
            // `CatenaryModel.ts`: `trainContactWireZ(trainScaleForStorey(mod.storeyHeight))`
            // derives wire elevation from the 5 m storey profile (`0.98` -> `3.903 m`), never
            // the promoted consist's `bakedScale` (which would push rigid clamps 4.6 cm above
            // the 4.0 m ceiling slab).
            float contact = StationRailGeometry.TrainContactWireZ(StationRailGeometry.DefaultScale);
            ContactWireZ = contact;
            int mastSide = ThirdRailSide == 0 ? -1 : ThirdRailSide;
            bool tunnel = CatenaryOptions != null && CatenaryOptions.Tunnel;
            string style = CatenaryOptions != null ? CatenaryOptions.Style ?? "" : "";
            float vehicleWidth = CatenaryOptions != null && CatenaryOptions.VehicleWidth > 0f
                ? CatenaryOptions.VehicleWidth
                : Bridge != null ? Bridge.VehicleWidth : 0f;
            bool isGantry = string.Equals(effective, "gantry", StringComparison.Ordinal);
            RigidCatenary = !isGantry;

            // Round copper contact wire reaching both module seams; underside touches pantograph carbon.
            Copper.Tube(V(-.5f, cy, contact), V(w - .5f, cy, contact), StationRailGeometry.ContactWireRadius, 14);

            if (!isGantry) {
                float ceiling = CatenaryOptions != null && CatenaryOptions.CeilingZ > 0f
                    ? CatenaryOptions.CeilingZ
                    : StationRailGeometry.TrackHeadroom(true, tunnel, false, style) + 1f;
                // Flanged aluminium conductor rail; copper sits proud beneath it.
                Box(Steel, V(cx, cy, contact + .062f), S(w, .095f, .016f));
                Box(Steel, V(cx, cy, contact + .036f), S(w, .022f, .036f));
                int count = Mathf.Max(2, Mathf.RoundToInt(w / 4f));
                for (int i = 0; i < count; i++) {
                    float x = (i + .5f) * w / count - .5f;
                    if (tunnel && CatenaryOptions.TunnelLining == "none") {
                        float mastY = cy + mastSide * d / 2;
                        Box(Dark, V(x, mastY, (contact + .27f) / 2), S(.12f, .12f, contact + .57f));
                        Steel.Tube(V(x, mastY, contact + .23f), V(x, cy, contact + .077f), .025f, 16);
                        Dark.RibbedInsulator(V(x, cy + mastSide * .37f, contact + .11f), V(x, cy + mastSide * .17f, contact + .09f), .04f, 20);
                    } else if (tunnel && CatenaryOptions.TunnelLining != "round") {
                        Box(Dark, V(x, -.46f, ceiling - .045f), S(.19f, .06f, .08f));
                        Steel.Tube(V(x, -.43f, ceiling - .025f), V(x, cy - .32f, ceiling - .03f), .012f, 14);
                        Dark.Tube(V(x, -.43f, ceiling - .075f), V(x, cy - .32f, ceiling - .03f), .009f, 14);
                        Dark.RibbedInsulator(V(x, cy - .32f, ceiling - .03f), V(x, cy, ceiling - .03f), .023f, 16);
                        Steel.Tube(V(x, cy, ceiling - .03f), V(x, cy, contact + .077f), .012f, 14);
                    } else {
                        Box(Dark, V(x, cy - .48f, ceiling - .012f), S(.22f, .25f, .024f));
                        Dark.RibbedInsulator(V(x, cy - .45f, ceiling - .03f), V(x, cy - .1f, ceiling - .03f), .023f, 16);
                        Steel.Tube(V(x, cy - .1f, ceiling - .03f), V(x, cy, contact + .075f), .012f, 14);
                    }
                    Dark.Box(V(x, cy, contact + .075f), S(.14f, .14f, .018f), lastTier: 0);
                }
                Notes.Add("track-catenary:rigid" + (tunnel ? "-tunnel" : "-ceiling") +
                    " contact=" + contact.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
                    " ceiling=" + ceiling.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
                return;
            }

            // Open gantry layout (`TrackGantry.ts:trackGantryLayout`).
            var mastXs = new List<float>();
            if (IsBridge) {
                for (float x = 0f; x < w; x += 8f) mastXs.Add(x);
            } else {
                int count = Mathf.Max(1, Mathf.CeilToInt(w / 8f));
                for (int i = 0; i < count; i++) {
                    mastXs.Add(count == 1 ? (w - 1f) * .5f : (i / (float)(count - 1)) * (w - 1f) - .5f);
                }
            }
            GantryMastCount = mastXs.Count;
            float offset = StationRailGeometry.TrackSideFixtureOffset(d, vehicleWidth);
            float postY = cy + mastSide * offset;
            float top = contact + .72f;
            float messengerZ = contact + .38f;
            float bottom = IsBridge
                ? -StationRailGeometry.UnderfloorDrop
                : (CatenaryOptions != null && CatenaryOptions.AboveFloorOnly ? 1f : 0f);
            float postTop = top + .1f;
            float inward = Mathf.Sign(cy - postY);
            if (inward == 0f) inward = -mastSide;
            float armEnd = cy + inward * .35f;
            float side = postY + inward * .08f;

            void InsulatedArm(Vector3 from, Vector3 to) {
                Vector3 c = Vector3.Lerp(from, to, .12f);
                Vector3 dd = Vector3.Lerp(from, to, .38f);
                Steel.Tube(from, c, .023f, 16);
                Dark.RibbedInsulator(c, dd, .065f, 20);
                Steel.Tube(dd, to, .023f, 16);
            }

            for (int i = 0; i < mastXs.Count; i++) {
                float x = mastXs[i];
                Box(Dark, V(x, postY, (bottom + postTop) * .5f), S(.12f, .12f, postTop - bottom));
                Dark.Tube(V(x, postY, top), V(x, armEnd, top), .045f, 20);
                Dark.Tube(V(x, postY, top - .66f), V(x, armEnd - inward * .20f, top), .032f, 20);
                Box(Dark, V(x, postY + inward * .06f, top - .36f), S(.12f, .08f, .10f));
                Box(Dark, V(x, postY + inward * .06f, contact + .21f), S(.12f, .08f, .10f));
                InsulatedArm(V(x, side, top - .36f), V(x, cy, messengerZ));
                InsulatedArm(V(x, side, contact + .21f), V(x, cy - mastSide * .18f, contact + .10f));
                Dark.Tube(
                    V(x, Mathf.Lerp(side, cy, .48f), Mathf.Lerp(top - .36f, messengerZ, .48f)),
                    V(x, cy - mastSide * .18f, contact + .10f), .012f, 14);
                Dark.Tube(V(x, cy - mastSide * .18f, contact + .10f), V(x, cy, contact + .035f), .015f, 14);
                Steel.Tube(V(x, cy, messengerZ), V(x, cy, contact + .012f), .006f, 12);
                Dark.RibbedInsulator(V(x, postY, top - .02f), V(x, postY - mastSide * .18f, top - .02f), .035f, 18);
            }
            Dark.Tube(V(-.5f, postY - mastSide * .18f, top - .02f), V(w - .5f, postY - mastSide * .18f, top - .02f), .009f, 14);

            // Unique sorted anchors from -0.5 to w - 0.5: every module ends at messengerZ so
            // abutting runs join seamlessly without steps, while each span sags parabolically.
            var anchors = new List<float>(mastXs.Count + 2) { -.5f, w - .5f };
            for (int i = 0; i < mastXs.Count; i++) anchors.Add(mastXs[i]);
            anchors.Sort();
            var uniqueAnchors = new List<float>(anchors.Count);
            for (int i = 0; i < anchors.Count; i++) {
                if (uniqueAnchors.Count == 0 || Mathf.Abs(anchors[i] - uniqueAnchors[uniqueAnchors.Count - 1]) > 1e-4f)
                    uniqueAnchors.Add(anchors[i]);
            }
            var curvePoints = new Vector3[9];
            for (int bay = 1; bay < uniqueAnchors.Count; bay++) {
                float start = uniqueAnchors[bay - 1];
                float end = uniqueAnchors[bay];
                float length = end - start;
                if (length < .01f) continue;
                MessengerSpanCount++;
                float sag = Mathf.Min(.14f, length * .025f);
                for (int p = 0; p < 9; p++) {
                    float t = p / 8f;
                    float z = messengerZ - sag * 4f * t * (1f - t);
                    curvePoints[p] = V(Mathf.Lerp(start, end, t), cy, z);
                }
                Steel.PolylineTube(curvePoints, .009f, 14);
                int droppers = Mathf.Max(1, Mathf.CeilToInt(length / 2f));
                for (int i = 0; i < droppers; i++) {
                    float t = (i + .5f) / droppers;
                    float x = Mathf.Lerp(start, end, t);
                    float z = messengerZ - sag * 4f * t * (1f - t);
                    Steel.Tube(V(x, cy, contact + .012f), V(x, cy, z), .006f, 12, lastTier: i % 2 == 0 ? 2 : 0);
                    Dark.Box(V(x, cy, contact + .026f), S(.055f, .055f, .025f), lastTier: 0);
                    DropperCount++;
                }
            }
            Notes.Add("track-catenary:gantry masts=" + GantryMastCount + " spans=" + MessengerSpanCount +
                " contact=" + contact.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture));
        }
    }
}
