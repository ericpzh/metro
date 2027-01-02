using System;
using System.Collections.Generic;
using System.Linq;
using Metro.Build;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>Stable pick record for a rendered road piece (authored module ID, not a split ID).</summary>
    public sealed class RoadPiece : MonoBehaviour {
        public string moduleId = "";
        public string sourceId = "";
        public string role = "";
        /// <summary>Stable key of an auto-generated road fixture (street lamp, vehicle signal, or pedestrian signal).</summary>
        public string fixtureKey = "";
    }

    /// <summary>
    /// Runtime renderer for authored road records. Ports
    /// <c>game/src/render/models/pieces/RoadModel.ts</c> and
    /// <c>RoadArrowMarking.ts</c> onto generated meshes: asphalt deck, side curbs,
    /// edge/lane/double-yellow paint, dashed lane divisions, junction gaps, zebra
    /// crossings, stop lines, turn arrows and roadside signal heads.
    ///
    /// The builder works in the caller-placed parent's local space
    /// (<c>local = (documentX, documentElevation, documentY)</c>) and never writes
    /// derived geometry back to the document. A road the layout cannot resolve
    /// produces an explicit <see cref="Diagnostic"/> with its module ID and no
    /// stand-in box.
    /// </summary>
    public sealed class StationRoadView : MonoBehaviour {
        public sealed class Diagnostic {
            public string ModuleId = "";
            public string Code = "";
            public string Detail = "";
            public override string ToString() => $"{Code} {ModuleId}: {Detail}";
        }

        enum Paint {
            Deck, BikeLane, WheelWear, WheelWearCore, BrakeWear, AsphaltPatch, ConcretePatch, TarCrack,
            Curb, CurbYellow, CurbBlack, White, Yellow, ManholeRound, ManholeRect, DrainGrate,
            Steel, Dark, Black, SignalRed, SignalAmber, SignalGreen, Unlit
        }

        public IReadOnlyList<StationModuleRecord> AllContextModules { get; set; }

        /// <summary>One controlled approach's vehicle cantilever or pedestrian crossing signal.</summary>
        public sealed class SignalHead {
            public RoadJunction Junction;
            public bool Axis;
            public bool Pedestrian;
            public string Variant = "pole";
            public Renderer[] Lenses;
            public StationTrafficLightArtwork.SignalBinding Binding;
            public RoadSignalPhase Phase = (RoadSignalPhase)(-1);
        }

        sealed class MeshData {
            public readonly List<Vector3> Vertices = new List<Vector3>(64);
            public readonly List<Vector3> Normals = new List<Vector3>(64);
            public readonly List<Vector2> Uvs = new List<Vector2>(64);
            public readonly List<int> Triangles = new List<int>(128);

            /// <summary>Outward-wound quad (Unity left-handed: Cross(b-a, c-a) aligns with normal).</summary>
            public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal,
                Vector2 ua, Vector2 ub, Vector2 uc, Vector2 ud) {
                int i = Vertices.Count;
                Vertices.Add(a); Vertices.Add(b); Vertices.Add(c); Vertices.Add(d);
                Normals.Add(normal); Normals.Add(normal); Normals.Add(normal); Normals.Add(normal);
                Uvs.Add(ua); Uvs.Add(ub); Uvs.Add(uc); Uvs.Add(ud);
                Triangles.Add(i); Triangles.Add(i + 1); Triangles.Add(i + 2);
                Triangles.Add(i); Triangles.Add(i + 2); Triangles.Add(i + 3);
            }

            public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d) {
                var n = Vector3.Cross(b - a, c - a);
                if (n.sqrMagnitude < 1e-12f) n = Vector3.up;
                else n.Normalize();
                Quad(a, b, c, d, n, Vector2.zero, Vector2.right, Vector2.one, Vector2.up);
            }

            /// <summary>Upward-facing (+Y) quad centred at (cx, y, cz) with explicit UVs.</summary>
            public void TopQuad(float cx, float y, float cz, float sx, float sz,
                float u0, float v0, float u1, float v1, bool rotatedUv = false) {
                float hx = sx * 0.5f, hz = sz * 0.5f;
                // Left-handed +Y winding: (x0,z0) -> (x0,z1) -> (x1,z1) -> (x1,z0).
                var p00 = new Vector3(cx - hx, y, cz - hz);
                var p01 = new Vector3(cx - hx, y, cz + hz);
                var p11 = new Vector3(cx + hx, y, cz + hz);
                var p10 = new Vector3(cx + hx, y, cz - hz);
                if (!rotatedUv) {
                    Quad(p00, p01, p11, p10, Vector3.up,
                        new Vector2(u0, v0), new Vector2(u0, v1), new Vector2(u1, v1), new Vector2(u1, v0));
                } else {
                    Quad(p00, p01, p11, p10, Vector3.up,
                        new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(1f, 1f), new Vector2(0f, 1f));
                }
            }

            /// <summary>Upward-facing (+Y) quad with continuous world-metre tiling UVs.</summary>
            public void WorldTopQuad(float cx, float y, float cz, float sx, float sz, float tileMetres) {
                float hx = sx * 0.5f, hz = sz * 0.5f;
                TopQuad(cx, y, cz, sx, sz,
                    (cx - hx) / tileMetres, (cz - hz) / tileMetres,
                    (cx + hx) / tileMetres, (cz + hz) / tileMetres);
            }

            /// <summary>Upward-facing (+Y) oriented ribbon from (x0, z0) to (x1, z1) of width w.</summary>
            public void Ribbon(float x0, float z0, float x1, float z1, float y, float w, float tileMetres) {
                float dx = x1 - x0, dz = z1 - z0;
                float len = Mathf.Sqrt(dx * dx + dz * dz);
                if (len < 1e-4f) return;
                float nx = (-dz / len) * (w * 0.5f);
                float nz = (dx / len) * (w * 0.5f);
                var a = new Vector3(x0 - nx, y, z0 - nz);
                var b = new Vector3(x0 + nx, y, z0 + nz);
                var c = new Vector3(x1 + nx, y, z1 + nz);
                var d = new Vector3(x1 - nx, y, z1 - nz);
                // Check left-handed upward winding: Cross(b-a, c-a).y > 0.
                var cross = Vector3.Cross(b - a, c - a);
                if (cross.y >= 0f) {
                    Quad(a, b, c, d, Vector3.up,
                        new Vector2(0f, 0f), new Vector2(0f, w / tileMetres),
                        new Vector2(len / tileMetres, w / tileMetres), new Vector2(len / tileMetres, 0f));
                } else {
                    Quad(a, d, c, b, Vector3.up,
                        new Vector2(0f, 0f), new Vector2(len / tileMetres, 0f),
                        new Vector2(len / tileMetres, w / tileMetres), new Vector2(0f, w / tileMetres));
                }
            }

            /// <summary>Outward-wound 24-vertex box with metric UVs on top and four sides.</summary>
            public void CurbBox(float cx, float y0, float y1, float cz, float sx, float sz,
                bool alongX, float tileAlong, float tileAcross) {
                float x0 = cx - sx * 0.5f, x1 = cx + sx * 0.5f;
                float z0 = cz - sz * 0.5f, z1 = cz + sz * 0.5f;
                float uA0 = (alongX ? x0 : z0) / tileAlong, uA1 = (alongX ? x1 : z1) / tileAlong;
                float vC0 = (alongX ? z0 : x0) / tileAcross, vC1 = (alongX ? z1 : x1) / tileAcross;
                // Top (+Y)
                Quad(new Vector3(x0, y1, z0), new Vector3(x0, y1, z1), new Vector3(x1, y1, z1), new Vector3(x1, y1, z0), Vector3.up,
                    alongX ? new Vector2(uA0, vC0) : new Vector2(vC0, uA0),
                    alongX ? new Vector2(uA0, vC1) : new Vector2(vC0, uA1),
                    alongX ? new Vector2(uA1, vC1) : new Vector2(vC1, uA1),
                    alongX ? new Vector2(uA1, vC0) : new Vector2(vC1, uA0));
                // -Z side
                Quad(new Vector3(x0, y0, z0), new Vector3(x0, y1, z0), new Vector3(x1, y1, z0), new Vector3(x1, y0, z0), Vector3.back,
                    new Vector2(x0 / tileAlong, 0f), new Vector2(x0 / tileAlong, 1f), new Vector2(x1 / tileAlong, 1f), new Vector2(x1 / tileAlong, 0f));
                // +Z side
                Quad(new Vector3(x1, y0, z1), new Vector3(x1, y1, z1), new Vector3(x0, y1, z1), new Vector3(x0, y0, z1), Vector3.forward,
                    new Vector2(x1 / tileAlong, 0f), new Vector2(x1 / tileAlong, 1f), new Vector2(x0 / tileAlong, 1f), new Vector2(x0 / tileAlong, 0f));
                // -X side
                Quad(new Vector3(x0, y0, z1), new Vector3(x0, y1, z1), new Vector3(x0, y1, z0), new Vector3(x0, y0, z0), Vector3.left,
                    new Vector2(z1 / tileAlong, 0f), new Vector2(z1 / tileAlong, 1f), new Vector2(z0 / tileAlong, 1f), new Vector2(z0 / tileAlong, 0f));
                // +X side
                Quad(new Vector3(x1, y0, z0), new Vector3(x1, y1, z0), new Vector3(x1, y1, z1), new Vector3(x1, y0, z1), Vector3.right,
                    new Vector2(z0 / tileAlong, 0f), new Vector2(z0 / tileAlong, 1f), new Vector2(z1 / tileAlong, 1f), new Vector2(z1 / tileAlong, 0f));
            }

            /// <summary>Oriented upward-facing (+Y) quad in a road's local (across, along) basis.</summary>
            public void OrientedTopQuad(float cx, float y, float cz, float acrossSize, float alongSize,
                RoadFrame frame, float tileMetres, bool localUv = false) {
                float ha = acrossSize * 0.5f, hl = alongSize * 0.5f;
                float ax = (float)frame.AcrossVecX * ha, az = (float)frame.AcrossVecY * ha;
                float lx = (float)frame.AlongX * hl, lz = (float)frame.AlongY * hl;
                var p0 = new Vector3(cx - ax - lx, y, cz - az - lz);
                var p1 = new Vector3(cx + ax - lx, y, cz + az - lz);
                var p2 = new Vector3(cx + ax + lx, y, cz + az + lz);
                var p3 = new Vector3(cx - ax + lx, y, cz - az + lz);
                Vector2 Uv(Vector3 p, float lu, float lv) =>
                    localUv ? new Vector2(lu, lv) : new Vector2(p.x / tileMetres, p.z / tileMetres);
                if (Vector3.Cross(p1 - p0, p2 - p0).y >= 0f) {
                    Quad(p0, p1, p2, p3, Vector3.up, Uv(p0, 0f, 0f), Uv(p1, 1f, 0f), Uv(p2, 1f, 1f), Uv(p3, 0f, 1f));
                } else {
                    Quad(p0, p3, p2, p1, Vector3.up, Uv(p0, 0f, 0f), Uv(p3, 0f, 1f), Uv(p2, 1f, 1f), Uv(p1, 1f, 0f));
                }
            }

            /// <summary>Oriented closed 3D curb slab with outward normals and metric UVs.</summary>
            public void OrientedCurbBox(float cx, float y0, float y1, float cz, float acrossSize, float alongSize,
                RoadFrame frame, float tileAlong, float tileAcross) {
                float ha = acrossSize * 0.5f, hl = alongSize * 0.5f;
                float ax = (float)frame.AcrossVecX * ha, az = (float)frame.AcrossVecY * ha;
                float lx = (float)frame.AlongX * hl, lz = (float)frame.AlongY * hl;
                var c0 = new Vector3(cx - ax - lx, y1, cz - az - lz);
                var c1 = new Vector3(cx + ax - lx, y1, cz + az - lz);
                var c2 = new Vector3(cx + ax + lx, y1, cz + az + lz);
                var c3 = new Vector3(cx - ax + lx, y1, cz - az + lz);
                if (Vector3.Cross(c1 - c0, c2 - c0).y < 0f) { var tmp = c1; c1 = c3; c3 = tmp; }
                Quad(c0, c1, c2, c3, Vector3.up,
                    new Vector2(0f, 0f), new Vector2(acrossSize / tileAcross, 0f),
                    new Vector2(acrossSize / tileAcross, alongSize / tileAlong), new Vector2(0f, alongSize / tileAlong));
                var ring = new[] { c0, c1, c2, c3 };
                for (int e = 0; e < 4; e++) {
                    var a = ring[e];
                    var b = ring[(e + 1) & 3];
                    float dx = b.x - a.x, dz = b.z - a.z;
                    float segLen = Mathf.Sqrt(dx * dx + dz * dz);
                    if (segLen < 1e-5f) continue;
                    var n = new Vector3(-dz / segLen, 0f, dx / segLen);
                    var aBot = new Vector3(a.x, y0, a.z);
                    var bBot = new Vector3(b.x, y0, b.z);
                    var aTop = new Vector3(a.x, y1, a.z);
                    var bTop = new Vector3(b.x, y1, b.z);
                    if (Vector3.Dot(Vector3.Cross(bBot - aBot, bTop - aBot), n) >= 0f) {
                        Quad(aBot, bBot, bTop, aTop, n,
                            new Vector2(0f, 0f), new Vector2(segLen / tileAlong, 0f),
                            new Vector2(segLen / tileAlong, 1f), new Vector2(0f, 1f));
                    } else {
                        Quad(aBot, aTop, bTop, bBot, n,
                            new Vector2(0f, 0f), new Vector2(0f, 1f),
                            new Vector2(segLen / tileAlong, 1f), new Vector2(segLen / tileAlong, 0f));
                    }
                }
            }

            /// <summary>Upward-facing (+Y) wedge fan around (cx, cz) for watertight outer corner fills (C1 smoothstep radius).</summary>
            public void ArcFan(float cx, float cz, float y, double startAngle, double sweepAngle,
                double radiusA, double radiusB, float tileMetres, int segments = 12) {
                if (Math.Abs(sweepAngle) < 1e-4) return;
                int steps = Math.Max(3, Math.Min(24, Math.Max(segments, (int)Math.Ceiling(Math.Abs(sweepAngle) / 0.14))));
                var center = new Vector3(cx, y, cz);
                var uvC = new Vector2(cx / tileMetres, cz / tileMetres);
                for (int i = 0; i < steps; i++) {
                    double t0 = (double)i / steps, t1 = (double)(i + 1) / steps;
                    double s0m = t0 * t0 * (3.0 - 2.0 * t0), s1m = t1 * t1 * (3.0 - 2.0 * t1);
                    double a0 = startAngle + sweepAngle * t0, a1 = startAngle + sweepAngle * t1;
                    double r0 = radiusA + (radiusB - radiusA) * s0m, r1 = radiusA + (radiusB - radiusA) * s1m;
                    var p0 = new Vector3((float)(cx + Math.Cos(a0) * r0), y, (float)(cz + Math.Sin(a0) * r0));
                    var p1 = new Vector3((float)(cx + Math.Cos(a1) * r1), y, (float)(cz + Math.Sin(a1) * r1));
                    int idx = Vertices.Count;
                    Vertices.Add(center); Vertices.Add(p0); Vertices.Add(p1);
                    Normals.Add(Vector3.up); Normals.Add(Vector3.up); Normals.Add(Vector3.up);
                    Uvs.Add(uvC);
                    Uvs.Add(new Vector2(p0.x / tileMetres, p0.z / tileMetres));
                    Uvs.Add(new Vector2(p1.x / tileMetres, p1.z / tileMetres));
                    if (Vector3.Cross(p0 - center, p1 - center).y >= 0f) {
                        Triangles.Add(idx); Triangles.Add(idx + 1); Triangles.Add(idx + 2);
                    } else {
                        Triangles.Add(idx); Triangles.Add(idx + 2); Triangles.Add(idx + 1);
                    }
                }
            }

            /// <summary>Upward-facing (+Y) curved annular ribbon around (cx, cz) (C1 smoothstep radius).</summary>
            public void ArcRibbon(float cx, float cz, float y, double startAngle, double sweepAngle,
                double rInA, double rInB, double rOutA, double rOutB, float tileMetres, int segments = 12) {
                if (Math.Abs(sweepAngle) < 1e-4) return;
                int steps = Math.Max(3, Math.Min(24, Math.Max(segments, (int)Math.Ceiling(Math.Abs(sweepAngle) / 0.14))));
                for (int i = 0; i < steps; i++) {
                    double t0 = (double)i / steps, t1 = (double)(i + 1) / steps;
                    double s0m = t0 * t0 * (3.0 - 2.0 * t0), s1m = t1 * t1 * (3.0 - 2.0 * t1);
                    double a0 = startAngle + sweepAngle * t0, a1 = startAngle + sweepAngle * t1;
                    double c0 = Math.Cos(a0), s0 = Math.Sin(a0), c1 = Math.Cos(a1), s1 = Math.Sin(a1);
                    double ri0 = rInA + (rInB - rInA) * s0m, ri1 = rInA + (rInB - rInA) * s1m;
                    double ro0 = rOutA + (rOutB - rOutA) * s0m, ro1 = rOutA + (rOutB - rOutA) * s1m;
                    var i0 = new Vector3((float)(cx + c0 * ri0), y, (float)(cz + s0 * ri0));
                    var o0 = new Vector3((float)(cx + c0 * ro0), y, (float)(cz + s0 * ro0));
                    var o1 = new Vector3((float)(cx + c1 * ro1), y, (float)(cz + s1 * ro1));
                    var i1 = new Vector3((float)(cx + c1 * ri1), y, (float)(cz + s1 * ri1));
                    var ui0 = new Vector2(i0.x / tileMetres, i0.z / tileMetres);
                    var uo0 = new Vector2(o0.x / tileMetres, o0.z / tileMetres);
                    var uo1 = new Vector2(o1.x / tileMetres, o1.z / tileMetres);
                    var ui1 = new Vector2(i1.x / tileMetres, i1.z / tileMetres);
                    if (Vector3.Cross(o0 - i0, o1 - i0).y >= 0f) {
                        Quad(i0, o0, o1, i1, Vector3.up, ui0, uo0, uo1, ui1);
                    } else {
                        Quad(i0, i1, o1, o0, Vector3.up, ui0, ui1, uo1, uo0);
                    }
                }
            }

            /// <summary>Curved 3D granite curb band around a bend outer arc (C1 smoothstep radius).</summary>
            public void ArcCurb(float cx, float cz, float y0, float y1, double startAngle, double sweepAngle,
                double rOutA, double rOutB, double curbWidth, float tileAlong, int segments = 12) {
                if (Math.Abs(sweepAngle) < 1e-4) return;
                double rInA = Math.Max(0.05, rOutA - curbWidth), rInB = Math.Max(0.05, rOutB - curbWidth);
                ArcRibbon(cx, cz, y1, startAngle, sweepAngle, rInA, rInB, rOutA, rOutB, tileAlong, segments);
                int steps = Math.Max(3, Math.Min(24, Math.Max(segments, (int)Math.Ceiling(Math.Abs(sweepAngle) / 0.14))));
                double arcLen = Math.Abs(sweepAngle) * (rOutA + rOutB) * 0.5;
                for (int i = 0; i < steps; i++) {
                    double t0 = (double)i / steps, t1 = (double)(i + 1) / steps;
                    double s0m = t0 * t0 * (3.0 - 2.0 * t0), s1m = t1 * t1 * (3.0 - 2.0 * t1);
                    double a0 = startAngle + sweepAngle * t0, a1 = startAngle + sweepAngle * t1;
                    double c0 = Math.Cos(a0), s0 = Math.Sin(a0), c1 = Math.Cos(a1), s1 = Math.Sin(a1);
                    double ro0 = rOutA + (rOutB - rOutA) * s0m, ro1 = rOutA + (rOutB - rOutA) * s1m;
                    double ri0 = rInA + (rInB - rInA) * s0m, ri1 = rInA + (rInB - rInA) * s1m;
                    float u0 = (float)(arcLen * t0 / tileAlong), u1 = (float)(arcLen * t1 / tileAlong);
                    var nOut = new Vector3((float)(c0 + c1), 0f, (float)(s0 + s1)).normalized;
                    void AddSide(Vector3 aBot, Vector3 bBot, Vector3 aTop, Vector3 bTop, Vector3 n, float ua, float ub) {
                        if (Vector3.Dot(Vector3.Cross(bBot - aBot, bTop - aBot), n) >= 0f) {
                            Quad(aBot, bBot, bTop, aTop, n, new Vector2(ua, 0f), new Vector2(ub, 0f), new Vector2(ub, 1f), new Vector2(ua, 1f));
                        } else {
                            Quad(aBot, aTop, bTop, bBot, n, new Vector2(ua, 0f), new Vector2(ua, 1f), new Vector2(ub, 1f), new Vector2(ub, 0f));
                        }
                    }
                    AddSide(
                        new Vector3((float)(cx + c0 * ro0), y0, (float)(cz + s0 * ro0)),
                        new Vector3((float)(cx + c1 * ro1), y0, (float)(cz + s1 * ro1)),
                        new Vector3((float)(cx + c0 * ro0), y1, (float)(cz + s0 * ro0)),
                        new Vector3((float)(cx + c1 * ro1), y1, (float)(cz + s1 * ro1)),
                        nOut, u0, u1);
                    AddSide(
                        new Vector3((float)(cx + c0 * ri0), y0, (float)(cz + s0 * ri0)),
                        new Vector3((float)(cx + c1 * ri1), y0, (float)(cz + s1 * ri1)),
                        new Vector3((float)(cx + c0 * ri0), y1, (float)(cz + s0 * ri0)),
                        new Vector3((float)(cx + c1 * ri1), y1, (float)(cz + s1 * ri1)),
                        -nOut, u0, u1);
                }
            }

            /// <summary>Watertight upward-facing (+Y) triangle fan from (anchorX, anchorZ) across a 2D polyline.</summary>
            public void PolyFan(float anchorX, float anchorZ, float y, RoadPosition[] points, float tileMetres,
                bool hasBaseTri = false, RoadPosition baseA = default, RoadPosition baseB = default, RoadPosition baseC = default) {
                void AddTri(Vector3 a, Vector3 b, Vector3 c) {
                    var cr = Vector3.Cross(b - a, c - a);
                    if (Mathf.Abs(cr.y) < 1e-7f) return;
                    int idx = Vertices.Count;
                    Vertices.Add(a); Vertices.Add(b); Vertices.Add(c);
                    Normals.Add(Vector3.up); Normals.Add(Vector3.up); Normals.Add(Vector3.up);
                    Uvs.Add(new Vector2(a.x / tileMetres, a.z / tileMetres));
                    Uvs.Add(new Vector2(b.x / tileMetres, b.z / tileMetres));
                    Uvs.Add(new Vector2(c.x / tileMetres, c.z / tileMetres));
                    if (cr.y >= 0f) {
                        Triangles.Add(idx); Triangles.Add(idx + 1); Triangles.Add(idx + 2);
                    } else {
                        Triangles.Add(idx); Triangles.Add(idx + 2); Triangles.Add(idx + 1);
                    }
                }
                if (hasBaseTri) {
                    AddTri(
                        new Vector3((float)baseA.X, y, (float)baseA.Y),
                        new Vector3((float)baseB.X, y, (float)baseB.Y),
                        new Vector3((float)baseC.X, y, (float)baseC.Y));
                }
                if (points == null || points.Length < 2) return;
                var anchor = new Vector3(anchorX, y, anchorZ);
                for (int i = 0; i + 1 < points.Length; i++) {
                    AddTri(
                        anchor,
                        new Vector3((float)points[i].X, y, (float)points[i].Y),
                        new Vector3((float)points[i + 1].X, y, (float)points[i + 1].Y));
                }
            }

            /// <summary>Continuous mitered flat upward (+Y) ribbon along a 2D polyline.</summary>
            public void PolyRibbon(RoadPosition[] points, float y, float width, float tileMetres) {
                if (points == null || points.Length < 2) return;
                double half = width * 0.5;
                var leftPts = new Vector3[points.Length];
                var rightPts = new Vector3[points.Length];
                for (int i = 0; i < points.Length; i++) {
                    var p = points[i];
                    var prev = points[Math.Max(0, i - 1)];
                    var next = points[Math.Min(points.Length - 1, i + 1)];
                    double dx = next.X - prev.X, dy = next.Y - prev.Y;
                    double len = Math.Sqrt(dx * dx + dy * dy);
                    if (len < 1e-6) len = 1.0;
                    double nx = (-dy / len) * half, ny = (dx / len) * half;
                    leftPts[i] = new Vector3((float)(p.X + nx), y, (float)(p.Y + ny));
                    rightPts[i] = new Vector3((float)(p.X - nx), y, (float)(p.Y - ny));
                }
                for (int i = 0; i + 1 < points.Length; i++) {
                    var r0 = rightPts[i]; var l0 = leftPts[i];
                    var l1 = leftPts[i + 1]; var r1 = rightPts[i + 1];
                    var ur0 = new Vector2(r0.x / tileMetres, r0.z / tileMetres);
                    var ul0 = new Vector2(l0.x / tileMetres, l0.z / tileMetres);
                    var ul1 = new Vector2(l1.x / tileMetres, l1.z / tileMetres);
                    var ur1 = new Vector2(r1.x / tileMetres, r1.z / tileMetres);
                    if (Vector3.Cross(l0 - r0, l1 - r0).y >= 0f) {
                        Quad(r0, l0, l1, r1, Vector3.up, ur0, ul0, ul1, ur1);
                    } else {
                        Quad(r0, r1, l1, l0, Vector3.up, ur0, ur1, ul1, ul0);
                    }
                }
            }

            /// <summary>Watertight 3D granite curb swept between paired outer/inner polylines.</summary>
            public void PolyCurb(RoadPosition[] outerPoints, RoadPosition[] innerPoints, float y0, float y1, float tileAlong) {
                if (outerPoints == null || innerPoints == null) return;
                int n = Math.Min(outerPoints.Length, innerPoints.Length);
                if (n < 2) return;
                double acc = 0;
                void AddSide(Vector3 aBot, Vector3 bBot, Vector3 aTop, Vector3 bTop, Vector3 norm, float ua, float ub) {
                    if (Vector3.Dot(Vector3.Cross(bBot - aBot, bTop - aBot), norm) >= 0f) {
                        Quad(aBot, bBot, bTop, aTop, norm, new Vector2(ua, 0f), new Vector2(ub, 0f), new Vector2(ub, 1f), new Vector2(ua, 1f));
                    } else {
                        Quad(aBot, aTop, bTop, bBot, norm, new Vector2(ua, 0f), new Vector2(ua, 1f), new Vector2(ub, 1f), new Vector2(ub, 0f));
                    }
                }
                for (int i = 0; i + 1 < n; i++) {
                    var o0 = outerPoints[i]; var o1 = outerPoints[i + 1];
                    var i0 = innerPoints[i]; var i1 = innerPoints[i + 1];
                    var vi0 = new Vector3((float)i0.X, y1, (float)i0.Y);
                    var vo0 = new Vector3((float)o0.X, y1, (float)o0.Y);
                    var vo1 = new Vector3((float)o1.X, y1, (float)o1.Y);
                    var vi1 = new Vector3((float)i1.X, y1, (float)i1.Y);
                    var ui0 = new Vector2(vi0.x / tileAlong, vi0.z / tileAlong);
                    var uo0 = new Vector2(vo0.x / tileAlong, vo0.z / tileAlong);
                    var uo1 = new Vector2(vo1.x / tileAlong, vo1.z / tileAlong);
                    var ui1 = new Vector2(vi1.x / tileAlong, vi1.z / tileAlong);
                    if (Vector3.Cross(vo0 - vi0, vo1 - vi0).y >= 0f) {
                        Quad(vi0, vo0, vo1, vi1, Vector3.up, ui0, uo0, uo1, ui1);
                    } else {
                        Quad(vi0, vi1, vo1, vo0, Vector3.up, ui0, ui1, uo1, uo0);
                    }
                    double ex = o1.X - o0.X, ey = o1.Y - o0.Y;
                    double segLen = Math.Sqrt(ex * ex + ey * ey);
                    float u0 = (float)(acc / tileAlong);
                    acc += segLen;
                    float u1 = (float)(acc / tileAlong);
                    double el = segLen > 1e-6 ? segLen : 1.0;
                    double nx = ey / el, ny = -ex / el;
                    if ((o0.X - i0.X) * nx + (o0.Y - i0.Y) * ny < 0) { nx = -nx; ny = -ny; }
                    var nOut = new Vector3((float)nx, 0f, (float)ny);
                    AddSide(
                        new Vector3((float)o0.X, y0, (float)o0.Y),
                        new Vector3((float)o1.X, y0, (float)o1.Y),
                        vo0, vo1, nOut, u0, u1);
                    AddSide(
                        new Vector3((float)i0.X, y0, (float)i0.Y),
                        new Vector3((float)i1.X, y0, (float)i1.Y),
                        vi0, vi1, -nOut, u0, u1);
                }
            }

            /// <summary>Circular upward-facing (+Y) disc with UV-mapped [0..1] face and thin side rim.</summary>
            public void Disc(float cx, float cz, float yTop, float yBase, float radius, float rot, int segments = 18) {
                float cosR = Mathf.Cos(rot), sinR = Mathf.Sin(rot);
                int center = Vertices.Count;
                Vertices.Add(new Vector3(cx, yTop, cz));
                Normals.Add(Vector3.up);
                Uvs.Add(new Vector2(0.5f, 0.5f));
                for (int i = 0; i <= segments; i++) {
                    float a = (i / (float)segments) * Mathf.PI * 2f;
                    float ca = Mathf.Cos(a), sa = Mathf.Sin(a);
                    Vertices.Add(new Vector3(cx + ca * radius, yTop, cz + sa * radius));
                    Normals.Add(Vector3.up);
                    float ux = ca * cosR - sa * sinR;
                    float uy = ca * sinR + sa * cosR;
                    Uvs.Add(new Vector2(0.5f + ux * 0.5f, 0.5f + uy * 0.5f));
                }
                // Left-handed +Y winding reverses standard CCW angular order.
                for (int i = 0; i < segments; i++) {
                    Triangles.Add(center);
                    Triangles.Add(center + 2 + i);
                    Triangles.Add(center + 1 + i);
                }
                if (yTop > yBase + 1e-4f) {
                    for (int i = 0; i < segments; i++) {
                        float a0 = (i / (float)segments) * Mathf.PI * 2f;
                        float a1 = ((i + 1) / (float)segments) * Mathf.PI * 2f;
                        float c0 = Mathf.Cos(a0), s0 = Mathf.Sin(a0);
                        float c1 = Mathf.Cos(a1), s1 = Mathf.Sin(a1);
                        var n = new Vector3((c0 + c1) * 0.5f, 0f, (s0 + s1) * 0.5f).normalized;
                        var p00 = new Vector3(cx + c0 * radius, yBase, cz + s0 * radius);
                        var p01 = new Vector3(cx + c0 * radius, yTop, cz + s0 * radius);
                        var p11 = new Vector3(cx + c1 * radius, yTop, cz + s1 * radius);
                        var p10 = new Vector3(cx + c1 * radius, yBase, cz + s1 * radius);
                        var uvCorner = new Vector2(0.02f, 0.02f);
                        Quad(p00, p10, p11, p01, n, uvCorner, uvCorner, uvCorner, uvCorner);
                    }
                }
            }

            public void Box(Vector3 centre, Vector3 size) {
                float hx = size.x / 2, hy = size.y / 2, hz = size.z / 2;
                var p000 = centre + new Vector3(-hx, -hy, -hz);
                var p100 = centre + new Vector3(hx, -hy, -hz);
                var p010 = centre + new Vector3(-hx, hy, -hz);
                var p110 = centre + new Vector3(hx, hy, -hz);
                var p001 = centre + new Vector3(-hx, -hy, hz);
                var p101 = centre + new Vector3(hx, -hy, hz);
                var p011 = centre + new Vector3(-hx, hy, hz);
                var p111 = centre + new Vector3(hx, hy, hz);
                Quad(p000, p010, p110, p100, Vector3.back, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                Quad(p101, p111, p011, p001, Vector3.forward, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                Quad(p001, p011, p010, p000, Vector3.left, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                Quad(p100, p110, p111, p101, Vector3.right, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
                Quad(p000, p100, p101, p001, Vector3.down, Vector2.zero, Vector2.right, Vector2.one, Vector2.up);
                Quad(p010, p011, p111, p110, Vector3.up, Vector2.zero, Vector2.up, Vector2.one, Vector2.right);
            }

            public void Polygon(IReadOnlyList<Vector2> polygon, Func<Vector2, Vector3> map, float uvTile = StationRoadTextures.PaintTileMetres) {
                var points = new List<Vector2>(polygon);
                if (points.Count < 3) return;
                if (points[points.Count - 1] == points[0]) points.RemoveAt(points.Count - 1);
                double area = 0;
                for (int i = 0; i < points.Count; i++) {
                    var a = points[i];
                    var b = points[(i + 1) % points.Count];
                    area += a.x * b.y - b.x * a.y;
                }
                if (area < 0) points.Reverse();
                int guard = 0;
                while (points.Count > 3 && guard++ < 128) {
                    bool clipped = false;
                    for (int i = 0; i < points.Count; i++) {
                        var a = points[(i + points.Count - 1) % points.Count];
                        var b = points[i];
                        var c = points[(i + 1) % points.Count];
                        double cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
                        if (cross <= 1e-9) continue;
                        bool contains = false;
                        foreach (var p in points) {
                            if (p == a || p == b || p == c) continue;
                            if (Inside(a, b, c, p)) { contains = true; break; }
                        }
                        if (contains) continue;
                        TriangleUp(a, b, c, map, uvTile);
                        points.RemoveAt(i);
                        clipped = true;
                        break;
                    }
                    if (!clipped) break;
                }
                if (points.Count == 3) TriangleUp(points[0], points[1], points[2], map, uvTile);
            }

            void TriangleUp(Vector2 a, Vector2 b, Vector2 c, Func<Vector2, Vector3> map, float uvTile) {
                var va = map(a);
                var vb = map(b);
                var vc = map(c);
                int i = Vertices.Count;
                Vertices.Add(va); Vertices.Add(vb); Vertices.Add(vc);
                Normals.Add(Vector3.up); Normals.Add(Vector3.up); Normals.Add(Vector3.up);
                Uvs.Add(new Vector2(va.x / uvTile, va.z / uvTile));
                Uvs.Add(new Vector2(vb.x / uvTile, vb.z / uvTile));
                Uvs.Add(new Vector2(vc.x / uvTile, vc.z / uvTile));
                // Ensure upward (+Y) left-handed winding.
                if (Vector3.Cross(vb - va, vc - va).y >= 0f) {
                    Triangles.Add(i); Triangles.Add(i + 1); Triangles.Add(i + 2);
                } else {
                    Triangles.Add(i); Triangles.Add(i + 2); Triangles.Add(i + 1);
                }
            }

            static bool Inside(Vector2 a, Vector2 b, Vector2 c, Vector2 p) {
                double d1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
                double d2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);
                double d3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);
                bool hasNegative = d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9;
                bool hasPositive = d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9;
                return !(hasNegative && hasPositive);
            }

            /// <summary>Upward-facing (+Y) flat circular ring (annulus) centred at (cx, y, cz).</summary>
            public void Ring(float cx, float y, float cz, float innerR, float outerR, int segments = 16) {
                if (outerR <= innerR + 1e-4f || segments < 3) return;
                int baseIndex = Vertices.Count;
                for (int i = 0; i <= segments; i++) {
                    float a = (i / (float)segments) * Mathf.PI * 2f;
                    float ca = Mathf.Cos(a), sa = Mathf.Sin(a);
                    Vertices.Add(new Vector3(cx + ca * innerR, y, cz + sa * innerR));
                    Vertices.Add(new Vector3(cx + ca * outerR, y, cz + sa * outerR));
                    Normals.Add(Vector3.up);
                    Normals.Add(Vector3.up);
                    Uvs.Add(new Vector2(i / (float)segments, 0f));
                    Uvs.Add(new Vector2(i / (float)segments, 1f));
                }
                for (int i = 0; i < segments; i++) {
                    int k = baseIndex + i * 2;
                    // Left-handed +Y winding.
                    Triangles.Add(k); Triangles.Add(k + 2); Triangles.Add(k + 3);
                    Triangles.Add(k); Triangles.Add(k + 3); Triangles.Add(k + 1);
                }
            }

            public Mesh Build(string name) {
                if (Vertices.Count == 0) return null;
                var mesh = new Mesh { name = name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
                mesh.SetVertices(Vertices);
                mesh.SetNormals(Normals);
                mesh.SetUVs(0, Uvs);
                mesh.SetTriangles(Triangles, 0);
                mesh.RecalculateBounds();
                return mesh;
            }
        }

        /// <summary>
        /// Owned view objects, meshes, signals, diagnostics and counters for one connected road
        /// component (plan 39 §9). Retained components keep these objects alive across edits to
        /// disconnected networks; replaced components hand only their own GameObjects and Meshes
        /// to <see cref="StationLocalViewCommit"/> on commit.
        /// </summary>
        public sealed class ComponentViewData {
            public int Serial;
            public RoadGraph SubGraph;
            public RoadNetwork SubNetwork;
            public readonly Dictionary<string, GameObject> RoadRoots = new Dictionary<string, GameObject>(StringComparer.Ordinal);
            public readonly List<Mesh> OwnedMeshes = new List<Mesh>();
            public readonly List<SignalHead> Signals = new List<SignalHead>();
            public readonly List<SignalHead> PedestrianSignals = new List<SignalHead>();
            public readonly List<Diagnostic> Diagnostics = new List<Diagnostic>();
            public int Roads;
            public int Segments;
            public int Arrows;
            public int Crosswalks;
            public int StopLines;
            public int MarkingSpans;
            public int StreetLamps;
        }

        readonly List<Material> ownedMaterials = new List<Material>();
        readonly List<Mesh> ownedMeshes = new List<Mesh>();
        readonly List<Mesh> previewMeshes = new List<Mesh>();
        readonly Dictionary<(Paint, bool), Material> previewPaintCache = new Dictionary<(Paint, bool), Material>();
        Shader previewLitShader;
        Shader previewUnlitShader;
        Material previewNodeCyan;
        Material previewNodeGold;
        readonly List<SignalHead> signals = new List<SignalHead>();
        readonly List<SignalHead> pedestrianSignals = new List<SignalHead>();
        readonly List<Diagnostic> diagnostics = new List<Diagnostic>();
        readonly Dictionary<string, GameObject> roots = new Dictionary<string, GameObject>(StringComparer.Ordinal);
        readonly List<ComponentViewData> activeComponents = new List<ComponentViewData>();
        readonly List<StationRoadRecord> allAuthored = new List<StationRoadRecord>();
        bool componentMode;
        bool aggregatesDirty;
        RoadGraph cachedGraph;
        RoadNetwork cachedNetwork;
        Material[] paints;
        Metro.View.RuntimeCatalogue catalogue;
        StationTrafficLightArtwork.Scope signalArtwork = new StationTrafficLightArtwork.Scope();
        Transform previewRoot;
        Material previewAdd, previewDelete;

        public RoadGraph Graph {
            get {
                EnsureAggregates();
                return cachedGraph;
            }
        }
        public RoadNetwork Network {
            get {
                EnsureAggregates();
                return cachedNetwork;
            }
        }
        public IReadOnlyList<Diagnostic> Diagnostics => diagnostics;
        public IReadOnlyList<SignalHead> Signals => signals;
        public IReadOnlyList<SignalHead> PedestrianSignals => pedestrianSignals;
        public int Roads { get; private set; }
        public int Segments { get; private set; }
        public int Arrows { get; private set; }
        public int SignalsBuilt => signals.Count;
        public int PedestrianSignalsBuilt => pedestrianSignals.Count;
        public int StreetLampsBuilt { get; private set; }
        public int Crosswalks { get; private set; }
        public int StopLines { get; private set; }
        public int MarkingSpans { get; private set; }

        void EnsureAggregates() {
            if (!componentMode || !aggregatesDirty) return;
            var subGraphs = new List<RoadGraph>(activeComponents.Count);
            var subNetworks = new List<RoadNetwork>(activeComponents.Count);
            for (int i = 0; i < activeComponents.Count; i++) {
                if (activeComponents[i].SubGraph != null) subGraphs.Add(activeComponents[i].SubGraph);
                if (activeComponents[i].SubNetwork != null) subNetworks.Add(activeComponents[i].SubNetwork);
            }
            cachedGraph = StationRoadComponents.ComposeGraph(allAuthored, subGraphs);
            cachedNetwork = StationRoadComponents.ComposeNetwork(subNetworks);
            aggregatesDirty = false;
        }

        /// <summary>Create an empty persistent road view ready for component-scoped staging/swaps.</summary>
        public static StationRoadView CreateEmpty(Transform parent, Shader shader, Shader unlitShader = null,
            Metro.View.RuntimeCatalogue catalogue = null) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var view = parent.gameObject.AddComponent<StationRoadView>();
            view.componentMode = true;
            view.aggregatesDirty = true;
            view.catalogue = catalogue;
            view.paints = view.CreatePaints(shader, unlitShader);
            return view;
        }

        /// <summary>Build from the current save projection's module facts.</summary>
        public static StationRoadView Build(Transform parent, IReadOnlyList<ModuleFacts> modules, Shader shader,
            Shader unlitShader = null, Metro.View.RuntimeCatalogue catalogue = null) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var records = StationRoadRecord.FromFacts(modules);
            return BuildRecords(parent, records, shader, unlitShader, catalogue);
        }

        /// <summary>Build from explicit authored road records (editor adapter, tests, previews).</summary>
        public static StationRoadView BuildRecords(Transform parent, IEnumerable<StationRoadRecord> records,
            Shader shader, Shader unlitShader = null, Metro.View.RuntimeCatalogue catalogue = null) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            var graph = StationRoadDocument.Read(records);
            return BuildGraph(parent, graph, shader, unlitShader, catalogue);
        }

        public static StationRoadView BuildGraph(Transform parent, RoadGraph graph, Shader shader,
            Shader unlitShader = null, Metro.View.RuntimeCatalogue catalogue = null) {
            if (parent == null) throw new ArgumentNullException(nameof(parent));
            if (graph == null) throw new ArgumentNullException(nameof(graph));
            var view = parent.gameObject.AddComponent<StationRoadView>();
            view.cachedGraph = graph;
            view.cachedNetwork = StationRoadLayout.Network(graph);
            view.catalogue = catalogue;
            view.paints = view.CreatePaints(shader, unlitShader);
            view.BuildAll(parent);
            return view;
        }

        Material[] CreatePaints(Shader shader, Shader unlitShader) {
            Shader lit = shader != null ? shader : Shader.Find("Universal Render Pipeline/Lit");
            if (!lit) lit = Shader.Find("Universal Render Pipeline/Unlit");
            if (!lit) lit = Shader.Find("Unlit/Color");
            if (!lit) lit = Shader.Find("Sprites/Default");
            if (!lit) throw new InvalidOperationException("StationRoadView needs a shader");
            Shader unlit = unlitShader != null ? unlitShader : Shader.Find("Universal Render Pipeline/Unlit");
            if (!unlit) unlit = lit;
            var result = new Material[Enum.GetValues(typeof(Paint)).Length];
            var asphalt = StationRoadTextures.Asphalt;
            var paintGrain = StationRoadTextures.PaintGrain;
            result[(int)Paint.Deck] = Owned(lit, Color.white, .06f, 0f, asphalt);
            result[(int)Paint.BikeLane] = Owned(lit, new Color(0x7a / 255f, 0xa6 / 255f, 0x8b / 255f), .10f, 0f, asphalt);
            result[(int)Paint.WheelWear] = Owned(lit, new Color(0xe3 / 255f, 0xe6 / 255f, 0xea / 255f), .13f, 0f, asphalt);
            result[(int)Paint.WheelWearCore] = Owned(lit, new Color(0xd1 / 255f, 0xd5 / 255f, 0xdc / 255f), .20f, 0f, asphalt);
            result[(int)Paint.BrakeWear] = Owned(lit, new Color(0xc2 / 255f, 0xc7 / 255f, 0xce / 255f), .26f, 0f, asphalt);
            result[(int)Paint.AsphaltPatch] = Owned(lit, new Color(0xad / 255f, 0xb2 / 255f, 0xb9 / 255f), .12f, 0f, asphalt);
            result[(int)Paint.ConcretePatch] = Owned(lit, Color.white, .08f, 0f, StationRoadTextures.ConcretePatch);
            result[(int)Paint.TarCrack] = Owned(lit, new Color(0x16 / 255f, 0x19 / 255f, 0x1e / 255f), .38f);
            result[(int)Paint.Curb] = Owned(lit, Color.white, .14f, 0f, StationRoadTextures.CurbGranite);
            result[(int)Paint.CurbYellow] = Owned(lit, new Color(0xe6 / 255f, 0xb4 / 255f, 0x29 / 255f), .18f);
            result[(int)Paint.CurbBlack] = Owned(lit, new Color(0x26 / 255f, 0x2a / 255f, 0x30 / 255f), .15f);
            result[(int)Paint.White] = Owned(lit, new Color(0xee / 255f, 0xf1 / 255f, 0xf4 / 255f), .22f, 0f, paintGrain);
            result[(int)Paint.Yellow] = Owned(lit, new Color(0xf7 / 255f, 0xc8 / 255f, 0x3c / 255f), .22f, 0f, paintGrain);
            result[(int)Paint.ManholeRound] = Owned(lit, Color.white, .32f, .18f, StationRoadTextures.ManholeRound);
            result[(int)Paint.ManholeRect] = Owned(lit, Color.white, .30f, .16f, StationRoadTextures.HandholeRect);
            result[(int)Paint.DrainGrate] = Owned(lit, Color.white, .34f, .22f, StationRoadTextures.DrainGrate);
            var roadSteel = StationCommonMaterials.CreateStainless(lit, "road-steel",
                StationStainlessPreset.Brushed304, doubleSided: true);
            if (roadSteel != null) {
                ownedMaterials.Add(roadSteel);
                result[(int)Paint.Steel] = roadSteel;
            } else {
                result[(int)Paint.Steel] = Owned(lit, new Color(.718f, .741f, .769f), .45f);
            }
            result[(int)Paint.Dark] = Owned(lit, new Color(.235f, .263f, .298f), .45f);
            result[(int)Paint.Black] = Owned(lit, new Color(.106f, .118f, .141f), .50f);
            result[(int)Paint.SignalRed] = Owned(unlit, new Color(1f, .207f, .207f), 1f);
            result[(int)Paint.SignalAmber] = Owned(unlit, new Color(1f, .741f, .207f), 1f);
            result[(int)Paint.SignalGreen] = Owned(unlit, new Color(.251f, .898f, .541f), 1f);
            result[(int)Paint.Unlit] = Owned(unlit, new Color(.125f, .145f, .133f), 1f);
            previewLitShader = lit;
            previewUnlitShader = unlit;
            previewAdd = Owned(unlit, new Color(0x16 / 255f, 0x8c / 255f, 1f, 0.62f), 1f);
            previewDelete = Owned(unlit, new Color(1f, 0x30 / 255f, 0x30 / 255f, 0.62f), 1f);
            return result;
        }

        Material Owned(Shader shader, Color color, float smoothness, float metallic = 0f, Texture2D map = null) {
            var material = new Material(shader) { color = color };
            material.SetInt("_Cull", 0);
            if (material.HasProperty("_BaseColor")) material.SetColor("_BaseColor", color);
            if (material.HasProperty("_Smoothness")) material.SetFloat("_Smoothness", smoothness);
            if (material.HasProperty("_Metallic")) material.SetFloat("_Metallic", metallic);
            if (material.HasProperty("_VertexColorWeight")) material.SetFloat("_VertexColorWeight", 0f);
            if (map != null) {
                if (material.HasProperty("_BaseMap")) material.SetTexture("_BaseMap", map);
                if (material.HasProperty("_MainTex")) material.SetTexture("_MainTex", map);
            }
            material.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            ownedMaterials.Add(material);
            return material;
        }

        void BuildAll(Transform parent) {
            var comp = StageComponent(parent, 0, cachedGraph, cachedNetwork);
            for (int i = 0; i < comp.Diagnostics.Count; i++) diagnostics.Add(comp.Diagnostics[i]);
            foreach (var pair in comp.RoadRoots) roots[pair.Key] = pair.Value;
            for (int i = 0; i < comp.OwnedMeshes.Count; i++) ownedMeshes.Add(comp.OwnedMeshes[i]);
            for (int i = 0; i < comp.Signals.Count; i++) signals.Add(comp.Signals[i]);
            for (int i = 0; i < comp.PedestrianSignals.Count; i++) pedestrianSignals.Add(comp.PedestrianSignals[i]);
            Roads = comp.Roads;
            Segments = comp.Segments;
            Arrows = comp.Arrows;
            Crosswalks = comp.Crosswalks;
            StopLines = comp.StopLines;
            MarkingSpans = comp.MarkingSpans;
            StreetLampsBuilt = comp.StreetLamps;
        }

        /// <summary>
        /// Stage one connected road component under <paramref name="stagingParent"/> without
        /// mutating any live state on this <see cref="StationRoadView"/>. Reads only shared
        /// materials (<c>paints</c>) and returns an isolated <see cref="ComponentViewData"/>.
        /// </summary>
        public ComponentViewData StageComponent(Transform stagingParent, int componentSerial,
            RoadGraph subGraph, RoadNetwork subNetwork) {
            var comp = new ComponentViewData {
                Serial = componentSerial,
                SubGraph = subGraph,
                SubNetwork = subNetwork,
            };
            if (subGraph == null || subNetwork == null) return comp;
            foreach (var diagnostic in subGraph.Diagnostics) {
                comp.Diagnostics.Add(new Diagnostic { ModuleId = diagnostic.ModuleId, Code = diagnostic.Code, Detail = diagnostic.Detail });
                Debug.LogWarning($"Road {diagnostic.ModuleId} unresolved: {diagnostic.Code} ({diagnostic.Detail})");
            }
            var junctionSides = StationRoadLayout.JunctionSides(subNetwork);
            foreach (var record in subGraph.Authored) {
                if (!record.IsWellFormed(out var code, out var detail)) {
                    comp.Diagnostics.Add(new Diagnostic { ModuleId = record.Id, Code = code, Detail = detail });
                    Debug.LogWarning($"Road {record.Id} unresolved: {code} ({detail})");
                    continue;
                }
                BuildRoadInto(stagingParent, record, subGraph.Authored, subNetwork, junctionSides, comp);
                comp.Roads++;
            }
            comp.Segments = subGraph.Segments.Count;
            return comp;
        }

        /// <summary>
        /// Atomically swap retired road components for newly staged ones on this persistent view.
        /// Retired road GameObjects and Meshes are detached (owned by caller's commit retirement);
        /// newly staged road GameObjects are reparented directly under this view's transform.
        /// </summary>
        public void CommitComponentSwap(IReadOnlyList<ComponentViewData> retired,
            IReadOnlyList<ComponentViewData> added, IReadOnlyList<StationRoadRecord> nextAllAuthored) {
            if (retired != null && retired.Count > 0) {
                var retiredSet = new HashSet<ComponentViewData>(retired);
                for (int i = activeComponents.Count - 1; i >= 0; i--) {
                    if (retiredSet.Contains(activeComponents[i])) activeComponents.RemoveAt(i);
                }
                for (int r = 0; r < retired.Count; r++) {
                    foreach (var roadId in retired[r].RoadRoots.Keys) roots.Remove(roadId);
                }
            }
            if (added != null) {
                for (int a = 0; a < added.Count; a++) {
                    var comp = added[a];
                    foreach (var pair in comp.RoadRoots) {
                        if (pair.Value != null) pair.Value.transform.SetParent(transform, false);
                        roots[pair.Key] = pair.Value;
                    }
                    activeComponents.Add(comp);
                }
            }

            allAuthored.Clear();
            if (nextAllAuthored != null) {
                for (int i = 0; i < nextAllAuthored.Count; i++) allAuthored.Add(nextAllAuthored[i]);
            }

            signals.Clear();
            pedestrianSignals.Clear();
            diagnostics.Clear();
            int roads = 0, segments = 0, arrows = 0, crosswalks = 0, stopLines = 0, markingSpans = 0, streetLamps = 0;
            for (int i = 0; i < activeComponents.Count; i++) {
                var comp = activeComponents[i];
                roads += comp.Roads;
                segments += comp.Segments;
                arrows += comp.Arrows;
                crosswalks += comp.Crosswalks;
                stopLines += comp.StopLines;
                markingSpans += comp.MarkingSpans;
                streetLamps += comp.StreetLamps;
                for (int s = 0; s < comp.Signals.Count; s++) signals.Add(comp.Signals[s]);
                for (int p = 0; p < comp.PedestrianSignals.Count; p++) pedestrianSignals.Add(comp.PedestrianSignals[p]);
                for (int d = 0; d < comp.Diagnostics.Count; d++) diagnostics.Add(comp.Diagnostics[d]);
            }
            Roads = roads;
            Segments = segments;
            Arrows = arrows;
            Crosswalks = crosswalks;
            StopLines = stopLines;
            MarkingSpans = markingSpans;
            StreetLampsBuilt = streetLamps;
            aggregatesDirty = true;
        }

        public bool TryGetRoadRoot(string moduleId, out GameObject root) {
            if (moduleId != null && roots.TryGetValue(moduleId, out root) && root != null) return true;
            root = null;
            return false;
        }

        void BuildRoadInto(Transform parent, StationRoadRecord record, IReadOnlyList<StationRoadRecord> componentAuthored,
            RoadNetwork componentNetwork, IReadOnlyList<RoadJunctionSide> junctionSides, ComponentViewData comp) {
            var frame = StationRoadLayout.Frame(record);
            var layout = StationRoadLayout.Layout(record);
            bool aligned = layout.Aligned;
            bool acrossX = layout.AcrossX;
            var plan = StationRoadDetails.Plan(record, componentAuthored, componentNetwork, junctionSides, preview: false, allModules: AllContextModules);

            // The source draws a full authored rectangle per record; split segments are
            // graph facts for editing/traffic, not extra saved geometry.
            var root = new GameObject("road " + record.Id).transform;
            root.SetParent(parent, false);
            comp.RoadRoots[record.Id] = root.gameObject;
            var piece = root.gameObject.AddComponent<RoadPiece>();
            piece.moduleId = record.Id;
            piece.sourceId = record.Id;
            piece.role = "road";

            // Tie-break deck height cleanly by orientation + index so crossings never Z-fight.
            float angleTie = aligned
                ? (acrossX ? 0f : 0.0005f)
                : (0.0002f + (float)((((frame.Angle * 180.0 / Math.PI) % 90.0 + 90.0) % 90.0) * 0.00001));
            float surface = (float)record.Z + 1.025f + angleTie + comp.Roads * .00002f;

            void EmitTopQuad(MeshData md, double across, double along, double acrossSize, double alongSize,
                float y, float tileMetres, bool localUv = false) {
                var p = StationRoadLayout.Point(record, across, along);
                if (aligned) {
                    float sx = (float)(acrossX ? acrossSize : alongSize);
                    float sz = (float)(acrossX ? alongSize : acrossSize);
                    if (localUv) md.TopQuad((float)p.X, y, (float)p.Y, sx, sz, 0f, 0f, 1f, 1f, rotatedUv: !acrossX);
                    else md.WorldTopQuad((float)p.X, y, (float)p.Y, sx, sz, tileMetres);
                } else {
                    md.OrientedTopQuad((float)p.X, y, (float)p.Y, (float)acrossSize, (float)alongSize, frame, tileMetres, localUv);
                }
            }

            var deck = new MeshData();
            double deckLen = Math.Max(0.05, plan.DeckHi - plan.DeckLo);
            EmitTopQuad(deck, frame.Width * 0.5, (plan.DeckLo + plan.DeckHi) * 0.5, frame.Width, deckLen, surface, StationRoadTextures.AsphaltTileMetres);
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.HasCurve && bend.OuterPoints != null) {
                    deck.PolyFan((float)bend.AnchorX, (float)bend.AnchorY, surface - 0.00015f, bend.OuterPoints,
                        StationRoadTextures.AsphaltTileMetres, bend.HasBaseTri, bend.BaseA, bend.BaseB, bend.BaseC);
                } else {
                    deck.ArcFan((float)bend.Cx, (float)bend.Cy, surface - 0.00015f, bend.StartAngle, bend.SweepAngle,
                        bend.RadiusA, bend.RadiusB, StationRoadTextures.AsphaltTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                deck.PolyFan((float)taper.AnchorX, (float)taper.AnchorY, surface - 0.00015f, taper.OuterPoints,
                    StationRoadTextures.AsphaltTileMetres);
            }
            AddMesh(root, deck, Paint.Deck, record.Id, "deck", comp.OwnedMeshes);

            // 1. Segmented granite curbstones, barrier-free crosswalk ramps & yellow-black no-parking approach curbs.
            var curbsGranite = new MeshData();
            var curbsYellow = new MeshData();
            var curbsBlack = new MeshData();
            for (int i = 0; i < plan.Curbs.Count; i++) {
                var c = plan.Curbs[i];
                double len = c.Hi - c.Lo;
                if (len < 0.02) continue;
                var p = StationRoadLayout.Point(record, c.Across, (c.Lo + c.Hi) * 0.5);
                float y0 = (float)record.Z + 1.0f;
                float y1 = c.Kind == RoadCurbKind.Ramp ? surface + 0.007f : (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight);
                var target = c.Kind == RoadCurbKind.NoParkingYellow ? curbsYellow
                    : c.Kind == RoadCurbKind.NoParkingBlack ? curbsBlack
                    : curbsGranite;
                if (aligned) {
                    target.CurbBox((float)p.X, y0, y1, (float)p.Y,
                        (float)(acrossX ? c.Width : len), (float)(acrossX ? len : c.Width),
                        !acrossX, StationRoadTextures.CurbTileMetres, 0.25f);
                } else {
                    target.OrientedCurbBox((float)p.X, y0, y1, (float)p.Y,
                        (float)c.Width, (float)len, frame, StationRoadTextures.CurbTileMetres, 0.25f);
                }
            }
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.CurbSegments != null) {
                    for (int ci = 0; ci < bend.CurbSegments.Length; ci++) {
                        curbsGranite.PolyCurb(bend.CurbSegments[ci].Outer, bend.CurbSegments[ci].Inner,
                            (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                            StationRoadTextures.CurbTileMetres);
                    }
                } else if (bend.HasCurve && bend.OuterPoints != null && bend.InnerPoints != null) {
                    curbsGranite.PolyCurb(bend.OuterPoints, bend.InnerPoints,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        StationRoadTextures.CurbTileMetres);
                } else {
                    curbsGranite.ArcCurb((float)bend.Cx, (float)bend.Cy,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        bend.StartAngle, bend.SweepAngle, bend.RadiusA, bend.RadiusB,
                        StationRoadDetails.CurbWidth, StationRoadTextures.CurbTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                if (taper.CurbSegments != null) {
                    for (int ci = 0; ci < taper.CurbSegments.Length; ci++) {
                        curbsGranite.PolyCurb(taper.CurbSegments[ci].Outer, taper.CurbSegments[ci].Inner,
                            (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                            StationRoadTextures.CurbTileMetres);
                    }
                } else {
                    curbsGranite.PolyCurb(taper.OuterPoints, taper.InnerPoints,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        StationRoadTextures.CurbTileMetres);
                }
            }
            AddMesh(root, curbsGranite, Paint.Curb, record.Id, "curb", comp.OwnedMeshes);
            AddMesh(root, curbsYellow, Paint.CurbYellow, record.Id, "curb-yellow", comp.OwnedMeshes);
            AddMesh(root, curbsBlack, Paint.CurbBlack, record.Id, "curb-black", comp.OwnedMeshes);

            // 2. Surface wear (dual wheel-track bands & stop-line braking pads).
            var wearOuter = new MeshData();
            var wearCore = new MeshData();
            for (int i = 0; i < plan.WheelTracks.Count; i++) {
                var w = plan.WheelTracks[i];
                double len = w.Hi - w.Lo;
                EmitTopQuad(wearOuter, w.Across, (w.Lo + w.Hi) * 0.5, w.Width, len, surface + 0.0014f, StationRoadTextures.AsphaltTileMetres);
                EmitTopQuad(wearCore, w.Across, (w.Lo + w.Hi) * 0.5, w.Width * 0.54, len, surface + 0.0020f, StationRoadTextures.AsphaltTileMetres);
            }
            AddMesh(root, wearOuter, Paint.WheelWear, record.Id, "road-wheel-wear", comp.OwnedMeshes);
            AddMesh(root, wearCore, Paint.WheelWearCore, record.Id, "road-wheel-wear-core", comp.OwnedMeshes);

            var brakeWear = new MeshData();
            for (int i = 0; i < plan.BrakingPads.Count; i++) {
                var b = plan.BrakingPads[i];
                EmitTopQuad(brakeWear, b.Across, (b.Lo + b.Hi) * 0.5, b.Width, b.Hi - b.Lo, surface + 0.0024f, StationRoadTextures.AsphaltTileMetres);
            }
            AddMesh(root, brakeWear, Paint.BrakeWear, record.Id, "road-brake-wear", comp.OwnedMeshes);

            // 3. Concrete utility patches, fresh asphalt mill-and-fill patches, tar cracks, utility covers & storm drains.
            var concretePatches = new MeshData();
            var asphaltPatches = new MeshData();
            var tarSeams = new MeshData();
            for (int i = 0; i < plan.Patches.Count; i++) {
                var p = plan.Patches[i];
                float border = p.Kind == RoadPatchKind.Concrete ? 0.036f : 0.045f;
                EmitTopQuad(tarSeams, p.Across, p.Along, p.AcrossSize + border * 2f, p.AlongSize + border * 2f, surface + 0.0028f, 1f);
                if (p.Kind == RoadPatchKind.Concrete) {
                    EmitTopQuad(concretePatches, p.Across, p.Along, p.AcrossSize, p.AlongSize, surface + 0.0035f, StationRoadTextures.ConcreteTileMetres);
                    if (p.AcrossSize >= 2.2) {
                        var j0 = StationRoadLayout.Point(record, p.Across, p.Along - p.AlongSize * 0.5);
                        var j1 = StationRoadLayout.Point(record, p.Across, p.Along + p.AlongSize * 0.5);
                        tarSeams.Ribbon((float)j0.X, (float)j0.Y, (float)j1.X, (float)j1.Y, surface + 0.0041f, 0.024f, 1f);
                    }
                } else {
                    EmitTopQuad(asphaltPatches, p.Across, p.Along, p.AcrossSize, p.AlongSize, surface + 0.0034f, StationRoadTextures.AsphaltTileMetres);
                }
            }
            for (int i = 0; i < plan.Cracks.Count; i++) {
                var cr = plan.Cracks[i];
                tarSeams.Ribbon((float)cr.X0, (float)cr.Y0, (float)cr.X1, (float)cr.Y1, surface + 0.0040f, (float)cr.Width, 1f);
            }

            var manholeRound = new MeshData();
            var manholeRect = new MeshData();
            for (int i = 0; i < plan.Manholes.Count; i++) {
                var mh = plan.Manholes[i];
                if (mh.HasConcreteCollar) {
                    EmitTopQuad(tarSeams, mh.Across, mh.Along, mh.CollarAcross + 0.055, mh.CollarAlong + 0.055, surface + 0.0030f, 1f);
                    EmitTopQuad(concretePatches, mh.Across, mh.Along, mh.CollarAcross, mh.CollarAlong, surface + 0.0044f, StationRoadTextures.ConcreteTileMetres);
                } else {
                    tarSeams.Disc((float)mh.X, (float)mh.Y, surface + 0.0042f, surface + 0.0042f, (float)(mh.CoverAcross * 0.5 + 0.065), 0f, 18);
                }
                if (mh.Kind == RoadManholeKind.Round) {
                    manholeRound.Disc((float)mh.X, (float)mh.Y, surface + 0.0085f, surface + 0.0042f, (float)(mh.CoverAcross * 0.5), (float)mh.Rot, 18);
                } else {
                    EmitTopQuad(manholeRect, mh.Across, mh.Along, mh.CoverAcross, mh.CoverAlong, surface + 0.0080f, 1f, localUv: true);
                }
            }

            var drainGrates = new MeshData();
            for (int i = 0; i < plan.DrainGrates.Count; i++) {
                var gr = plan.DrainGrates[i];
                EmitTopQuad(tarSeams, gr.Across, gr.Along, gr.AcrossSize + 0.05, gr.AlongSize + 0.05, surface + 0.0029f, 1f);
                EmitTopQuad(drainGrates, gr.Across, gr.Along, gr.AcrossSize, gr.AlongSize, surface + 0.0062f, 1f, localUv: true);
            }

            AddMesh(root, tarSeams, Paint.TarCrack, record.Id, "road-tar-seams", comp.OwnedMeshes);
            AddMesh(root, asphaltPatches, Paint.AsphaltPatch, record.Id, "road-asphalt-patches", comp.OwnedMeshes);
            AddMesh(root, concretePatches, Paint.ConcretePatch, record.Id, "road-concrete-patches", comp.OwnedMeshes);
            AddMesh(root, manholeRound, Paint.ManholeRound, record.Id, "road-manholes", comp.OwnedMeshes);
            AddMesh(root, manholeRect, Paint.ManholeRect, record.Id, "road-handholes", comp.OwnedMeshes);
            AddMesh(root, drainGrates, Paint.DrainGrate, record.Id, "road-drain-grates", comp.OwnedMeshes);

            // 4. GB 5768.3 thermoplastic paint markings (white + yellow), crosswalks, stop lines, arrows & diamonds.
            var white = new MeshData();
            var yellow = new MeshData();
            float whiteY = surface + 0.0105f;
            float yellowY = surface + 0.0110f;

            if (plan.BikeLanes.Count > 0) {
                var bike = new MeshData();
                float bikeY = surface + 0.0028f;
                for (int i = 0; i < plan.BikeLanes.Count; i++) {
                    var s = plan.BikeLanes[i];
                    double len = s.Hi - s.Lo;
                    if (len < 0.1) continue;
                    EmitTopQuad(bike, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, bikeY, StationRoadTextures.AsphaltTileMetres);
                }
                AddMesh(root, bike, Paint.BikeLane, record.Id, "bike-lane", comp.OwnedMeshes);
            }

            for (int i = 0; i < plan.WhiteStrips.Count; i++) {
                var s = plan.WhiteStrips[i];
                double len = s.Hi - s.Lo;
                if (len < 0.04) continue;
                EmitTopQuad(white, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, whiteY, StationRoadTextures.PaintTileMetres);
                comp.MarkingSpans++;
            }
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.EdgeSegments != null) {
                    for (int ei = 0; ei < bend.EdgeSegments.Length; ei++) {
                        white.PolyRibbon(bend.EdgeSegments[ei], whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                    }
                } else if (bend.HasCurve && bend.EdgePoints != null) {
                    white.PolyRibbon(bend.EdgePoints, whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                } else {
                    double rOuterA = Math.Max(0.2, bend.RadiusA - bend.EdgeInsetA + StationRoadDetails.LineWidth * 0.5);
                    double rInnerA = Math.Max(0.05, rOuterA - StationRoadDetails.LineWidth);
                    double rOuterB = Math.Max(0.2, bend.RadiusB - bend.EdgeInsetB + StationRoadDetails.LineWidth * 0.5);
                    double rInnerB = Math.Max(0.05, rOuterB - StationRoadDetails.LineWidth);
                    white.ArcRibbon((float)bend.Cx, (float)bend.Cy, whiteY, bend.StartAngle, bend.SweepAngle,
                        rInnerA, rInnerB, rOuterA, rOuterB, StationRoadTextures.PaintTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                if (taper.EdgeSegments != null) {
                    for (int ei = 0; ei < taper.EdgeSegments.Length; ei++) {
                        white.PolyRibbon(taper.EdgeSegments[ei], whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                    }
                } else {
                    white.PolyRibbon(taper.EdgePoints, whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                }
            }
            for (int i = 0; i < plan.GuideArcs.Count; i++) {
                var arc = plan.GuideArcs[i];
                white.Ribbon((float)arc.X0, (float)arc.Y0, (float)arc.X1, (float)arc.Y1, whiteY + 0.001f, (float)arc.Width, StationRoadTextures.PaintTileMetres);
            }
            for (int i = 0; i < plan.YellowStrips.Count; i++) {
                var s = plan.YellowStrips[i];
                double len = s.Hi - s.Lo;
                if (len < 0.04) continue;
                EmitTopQuad(yellow, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, yellowY, StationRoadTextures.PaintTileMetres);
                comp.MarkingSpans++;
            }
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (!bend.DoubleYellow) continue;
                double dyOut = StationRoadDetails.DoubleYellowOffset + StationRoadDetails.DoubleYellowWidth * 0.5;
                double dyIn = Math.Max(0.02, StationRoadDetails.DoubleYellowOffset - StationRoadDetails.DoubleYellowWidth * 0.5);
                yellow.ArcRibbon((float)bend.Cx, (float)bend.Cy, yellowY, bend.StartAngle, bend.SweepAngle,
                    dyIn, dyIn, dyOut, dyOut, StationRoadTextures.PaintTileMetres, 8);
            }

            float crossingY = surface + 0.014f;
            for (int i = 0; i < plan.CrosswalkStripes.Count; i++) {
                var st = plan.CrosswalkStripes[i];
                EmitTopQuad(white, st.Across, st.AlongLocal, st.Width, st.Depth, crossingY, StationRoadTextures.PaintTileMetres);
                comp.Crosswalks++;
            }
            for (int i = 0; i < plan.StopLines.Count; i++) {
                var st = plan.StopLines[i];
                EmitTopQuad(white, st.DrawAcrossLocal, st.DrawAlongLocal, st.DrawWidth, st.DrawDepth, crossingY + 0.0005f, StationRoadTextures.PaintTileMetres);
                comp.StopLines++;
            }
            for (int i = 0; i < plan.Arrows.Count; i++) {
                var a = plan.Arrows[i];
                AddArrow(white, record, a.Turns, a.X, a.Y, surface + 0.017f, a.Axis, a.Sign, a.Scale, a.AngleRad);
                if (a.Primary) comp.Arrows++;
            }
            for (int i = 0; i < plan.Diamonds.Count; i++) {
                var d = plan.Diamonds[i];
                AddWarningDiamond(white, d.X, d.Y, surface + 0.017f, d.Axis, d.Sign, d.Scale, d.AngleRad);
            }
            for (int i = 0; i < plan.Signals.Count; i++) {
                var sig = plan.Signals[i];
                var junction = componentNetwork.Junctions[sig.JunctionIndex];
                BuildSignal(root, record.Id, sig.FixtureKey, junction, sig.Axis, sig.Variant, sig.X, sig.Y, record.Z, sig.Rot, comp.OwnedMeshes, comp.Signals);
            }
            for (int i = 0; i < plan.PedestrianSignals.Count; i++) {
                var ped = plan.PedestrianSignals[i];
                var junction = componentNetwork.Junctions[ped.JunctionIndex];
                BuildPedestrianSignal(root, record.Id, ped.FixtureKey, junction, ped.Axis, ped.Key, ped.X, ped.Y, record.Z, ped.Rot, comp.OwnedMeshes, comp.PedestrianSignals);
            }
            for (int i = 0; i < plan.StreetLamps.Count; i++) {
                var lp = plan.StreetLamps[i];
                BuildStreetLamp(root, record.Id, lp.Key, lp.X, lp.Y, record.Z, lp.Rot, comp.OwnedMeshes);
                comp.StreetLamps++;
            }

            AddMesh(root, white, Paint.White, record.Id, "markings", comp.OwnedMeshes);
            AddMesh(root, yellow, Paint.Yellow, record.Id, "markings-yellow", comp.OwnedMeshes);

            if (aligned) {
                var collider = root.gameObject.AddComponent<BoxCollider>();
                collider.center = new Vector3((float)(record.X + record.W / 2.0), surface - .01f, (float)(record.Y + record.D / 2.0));
                collider.size = new Vector3(record.W, .08f, record.D);
            } else {
                var colGo = new GameObject("road-collider");
                colGo.transform.SetParent(root, false);
                var midPt = StationRoadLayout.Point(record, frame.Width * 0.5, (plan.DeckLo + plan.DeckHi) * 0.5);
                colGo.transform.localPosition = new Vector3((float)midPt.X, surface - 0.01f, (float)midPt.Y);
                colGo.transform.localRotation = Quaternion.Euler(0f, -(float)(frame.Angle * 180.0 / Math.PI), 0f);
                var colPiece = colGo.AddComponent<RoadPiece>();
                colPiece.moduleId = record.Id;
                colPiece.sourceId = record.Id;
                colPiece.role = "road";
                var collider = colGo.AddComponent<BoxCollider>();
                collider.center = Vector3.zero;
                collider.size = new Vector3((float)deckLen, 0.08f, (float)frame.Width);
            }
        }

        static Vector2[] MirrorPolygon(Vector2[] pts) {
            var mirrored = new Vector2[pts.Length];
            for (int i = 0; i < pts.Length; i++) {
                var p = pts[pts.Length - 1 - i];
                mirrored[i] = new Vector2(-p.x, p.y);
            }
            return mirrored;
        }

        static readonly Vector2[] ArrowStraightFull = {
            new Vector2(-.12f, -1.45f), new Vector2(.12f, -1.45f), new Vector2(.12f, .48f),
            new Vector2(.46f, .48f), new Vector2(0f, 1.55f), new Vector2(-.46f, .48f), new Vector2(-.12f, .48f),
        };
        static readonly Vector2[] ArrowPureLeft = {
            new Vector2(.10f, -1.45f), new Vector2(.36f, -1.45f), new Vector2(.36f, .12f), new Vector2(.33f, .42f),
            new Vector2(.22f, .68f), new Vector2(.02f, .86f), new Vector2(-.24f, .94f), new Vector2(-.44f, .94f),
            new Vector2(-.44f, 1.24f), new Vector2(-1.14f, .78f), new Vector2(-.44f, .32f), new Vector2(-.44f, .62f),
            new Vector2(-.22f, .62f), new Vector2(-.04f, .54f), new Vector2(.06f, .38f), new Vector2(.10f, .14f),
        };
        static readonly Vector2[] ArrowPureRight = MirrorPolygon(ArrowPureLeft);
        static readonly Vector2[] ArrowSplitStem = {
            new Vector2(-.13f, -1.45f), new Vector2(.13f, -1.45f), new Vector2(.13f, -.05f), new Vector2(-.13f, -.05f),
        };
        static readonly Vector2[] ArrowSplitLeftArm = {
            new Vector2(-.13f, -.05f), new Vector2(0f, -.05f), new Vector2(0f, .74f), new Vector2(-.12f, .84f),
            new Vector2(-.28f, .90f), new Vector2(-.48f, .92f), new Vector2(-.48f, 1.20f), new Vector2(-1.14f, .76f),
            new Vector2(-.48f, .32f), new Vector2(-.48f, .60f), new Vector2(-.28f, .58f), new Vector2(-.17f, .46f),
            new Vector2(-.13f, .26f),
        };
        static readonly Vector2[] ArrowSplitRightArm = MirrorPolygon(ArrowSplitLeftArm);
        static readonly Vector2[] ArrowComboLeftArm = {
            new Vector2(-.12f, -.58f), new Vector2(-.12f, -.06f), new Vector2(-.21f, .16f), new Vector2(-.36f, .28f),
            new Vector2(-.54f, .32f), new Vector2(-.54f, .56f), new Vector2(-1.14f, .16f), new Vector2(-.54f, -.24f),
            new Vector2(-.54f, 0f), new Vector2(-.36f, -.02f), new Vector2(-.22f, -.18f),
        };
        static readonly Vector2[] ArrowComboRightArm = MirrorPolygon(ArrowComboLeftArm);

        void AddArrow(MeshData mesh, StationRoadRecord record, IReadOnlyList<RoadTurn> turns, double x, double y,
            float elevation, bool axis, int sign, double scale, double? angleRad = null) {
            double theta = angleRad ?? (axis ? (sign > 0 ? 0 : Math.PI) : (sign > 0 ? -Math.PI / 2 : Math.PI / 2));
            double cos = Math.Cos(theta), sin = Math.Sin(theta);
            Vector3 Map(Vector2 p) {
                double u = p.x * scale, v = p.y * scale;
                return new Vector3((float)(x + u * cos - v * sin), elevation, (float)(y + u * sin + v * cos));
            }
            bool hasS = Contains(turns, RoadTurn.Straight);
            bool hasL = Contains(turns, RoadTurn.Left);
            bool hasR = Contains(turns, RoadTurn.Right);
            if (hasS) {
                mesh.Polygon(ArrowStraightFull, Map);
                if (hasL) mesh.Polygon(ArrowComboLeftArm, Map);
                if (hasR) mesh.Polygon(ArrowComboRightArm, Map);
            } else if (hasL && hasR) {
                mesh.Polygon(ArrowSplitStem, Map);
                mesh.Polygon(ArrowSplitLeftArm, Map);
                mesh.Polygon(ArrowSplitRightArm, Map);
            } else if (hasL) {
                mesh.Polygon(ArrowPureLeft, Map);
            } else if (hasR) {
                mesh.Polygon(ArrowPureRight, Map);
            } else {
                mesh.Polygon(ArrowStraightFull, Map);
            }
        }

        static readonly Vector2[] DiamondOuter = {
            new Vector2(0f, 1.40f), new Vector2(.58f, 0f), new Vector2(0f, -1.40f), new Vector2(-.58f, 0f),
        };
        static readonly Vector2[] DiamondInner = {
            new Vector2(0f, .96f), new Vector2(.39f, 0f), new Vector2(0f, -.96f), new Vector2(-.39f, 0f),
        };

        void AddWarningDiamond(MeshData mesh, double x, double y, float elevation, bool axis, int sign, double scale, double? angleRad = null) {
            double theta = angleRad ?? (axis ? (sign > 0 ? 0 : Math.PI) : (sign > 0 ? -Math.PI / 2 : Math.PI / 2));
            double cos = Math.Cos(theta), sin = Math.Sin(theta);
            Vector3 Map(Vector2 p) {
                double u = p.x * scale, v = p.y * scale;
                return new Vector3((float)(x + u * cos - v * sin), elevation, (float)(y + u * sin + v * cos));
            }
            float tile = StationRoadTextures.PaintTileMetres;
            for (int i = 0; i < 4; i++) {
                int n = (i + 1) % 4;
                var o0 = Map(DiamondOuter[i]);
                var o1 = Map(DiamondOuter[n]);
                var i0 = Map(DiamondInner[i]);
                var i1 = Map(DiamondInner[n]);
                var uo0 = new Vector2(o0.x / tile, o0.z / tile);
                var uo1 = new Vector2(o1.x / tile, o1.z / tile);
                var ui0 = new Vector2(i0.x / tile, i0.z / tile);
                var ui1 = new Vector2(i1.x / tile, i1.z / tile);
                if (Vector3.Cross(o1 - o0, i1 - o0).y >= 0f) {
                    mesh.Quad(o0, o1, i1, i0, Vector3.up, uo0, uo1, ui1, ui0);
                } else {
                    mesh.Quad(o0, i0, i1, o1, Vector3.up, uo0, ui0, ui1, uo1);
                }
            }
        }

        static bool Contains(IReadOnlyList<RoadTurn> turns, RoadTurn turn) {
            for (int i = 0; i < turns.Count; i++) if (turns[i] == turn) return true;
            return false;
        }

        static Quaternion FixtureRotation(double rot) => Quaternion.Euler(0f, -(float)(rot * 90.0), 0f);

        void BuildSignal(Transform parent, string roadId, string fixtureKey, RoadJunction junction, bool axis, string variant, double x, double y, double z, double rot,
            List<Mesh> meshSink, List<SignalHead> signalSink) {
            string normVariant = StationFootprints.TrafficLightVariant(variant);
            var root = new GameObject("road-signal " + junction.Id).transform;
            root.SetParent(parent, false);
            root.localPosition = new Vector3((float)x, (float)z + 1f, (float)y);
            root.localRotation = FixtureRotation(rot);
            var piece = root.gameObject.AddComponent<RoadPiece>();
            piece.moduleId = "signal:" + junction.Id;
            piece.sourceId = roadId;
            piece.role = "signal";
            piece.fixtureKey = fixtureKey ?? "";

            string paletteKey = StationFootprints.TrafficLightPaletteId(normVariant);
            var prefab = catalogue != null ? catalogue.Prefab(paletteKey) : null;
            if (prefab != null) {
                var instance = Instantiate(prefab, root, false);
                instance.name = paletteKey;
                instance.transform.localPosition = Vector3.zero;
                instance.transform.localRotation = Quaternion.identity;
                StationCommonMaterials.UpgradePrefabHierarchy(instance, prefab.name);
                var binding = StationTrafficLightArtwork.CreateBinding(
                    signalArtwork, root.gameObject, piece.moduleId, pedestrian: false, axis, x, y, z, bindUprightFaces: true);
                signalSink.Add(new SignalHead {
                    Junction = junction,
                    Axis = axis,
                    Pedestrian = false,
                    Variant = normVariant,
                    Lenses = OrderedLenses(binding),
                    Binding = binding,
                });
                return;
            }

            // Procedural Chinese signal fallback when built without a RuntimeCatalogue (e.g. unit tests).
            float arm = (float)StationFootprints.TrafficLightArmLength(normVariant);
            var pole = new MeshData();
            var housing = new MeshData();
            var lenses = new Renderer[3];
            if (arm > 0f) {
                float poleH = (float)StationFootprints.TrafficLightHeight(normVariant) - 0.1f;
                float armY = poleH - 0.45f;
                float headX = -arm * 0.55f;
                pole.Box(new Vector3(0, .06f, 0), new Vector3(.42f, .12f, .42f));
                pole.Box(new Vector3(0, poleH * 0.5f, 0), new Vector3(.18f, poleH, .18f));
                pole.Box(new Vector3(-arm * 0.5f, armY, 0), new Vector3(arm, .14f, .14f));
                housing.Box(new Vector3(headX, armY - .12f, -.16f), new Vector3(1.12f, .40f, .24f));
                housing.Box(new Vector3(headX + .82f, armY - .12f, -.16f), new Vector3(.40f, .40f, .24f));
                for (int i = 0; i < 3; i++) {
                    lenses[i] = AddSignalFace(root, "traffic-lens-" + i,
                        new Vector3(headX + (i - 1) * .34f, armY - .12f, -.29f), .24f, .24f, meshSink);
                }
                AddSignalFace(root, "traffic-countdown",
                    new Vector3(headX + .82f, armY - .12f, -.29f), .32f, .32f, meshSink);
            } else {
                pole.Box(new Vector3(0, .06f, 0), new Vector3(.36f, .12f, .36f));
                pole.Box(new Vector3(0, 1.45f, 0), new Vector3(.11f, 2.90f, .11f));
                housing.Box(new Vector3(0, 2.66f, -.10f), new Vector3(.40f, 1.66f, .24f));
                for (int i = 0; i < 3; i++) {
                    lenses[i] = AddSignalFace(root, "traffic-lens-" + i,
                        new Vector3(0, 2.86f - i * .34f, -.23f), .24f, .24f, meshSink);
                }
                AddSignalFace(root, "traffic-countdown",
                    new Vector3(0, 3.24f, -.23f), .30f, .30f, meshSink);
            }
            AddMesh(root, pole, Paint.Steel, piece.moduleId, "signal-pole", meshSink);
            AddMesh(root, housing, Paint.Black, piece.moduleId, "signal-housing", meshSink);
            var fallbackBinding = StationTrafficLightArtwork.CreateBinding(
                signalArtwork, root.gameObject, piece.moduleId, pedestrian: false, axis, x, y, z, bindUprightFaces: false);
            signalSink.Add(new SignalHead {
                Junction = junction,
                Axis = axis,
                Pedestrian = false,
                Variant = normVariant,
                Lenses = lenses,
                Binding = fallbackBinding,
            });
        }

        void BuildPedestrianSignal(Transform parent, string roadId, string fixtureKey, RoadJunction junction, bool axis, string key, double x, double y, double z, double rot,
            List<Mesh> meshSink, List<SignalHead> signalSink) {
            var root = new GameObject("road-pedestrian-signal " + key).transform;
            root.SetParent(parent, false);
            root.localPosition = new Vector3((float)x, (float)z + 1f, (float)y);
            root.localRotation = FixtureRotation(rot);
            var piece = root.gameObject.AddComponent<RoadPiece>();
            piece.moduleId = "ped-signal:" + junction.Id;
            piece.sourceId = roadId;
            piece.role = "pedestrian-signal";
            piece.fixtureKey = fixtureKey ?? "";

            var prefab = catalogue != null ? catalogue.Prefab("traffic-light-pedestrian") : null;
            if (prefab != null) {
                var instance = Instantiate(prefab, root, false);
                instance.name = "traffic-light-pedestrian";
                instance.transform.localPosition = Vector3.zero;
                instance.transform.localRotation = Quaternion.identity;
                StationCommonMaterials.UpgradePrefabHierarchy(instance, prefab.name);
                var binding = StationTrafficLightArtwork.CreateBinding(
                    signalArtwork, root.gameObject, piece.moduleId, pedestrian: true, axis, x, y, z, bindUprightFaces: true);
                signalSink.Add(new SignalHead {
                    Junction = junction,
                    Axis = axis,
                    Pedestrian = true,
                    Variant = "pedestrian",
                    Lenses = Array.Empty<Renderer>(),
                    Binding = binding,
                });
                return;
            }

            // Procedural Chinese pedestrian crossing signal (人行横道灯) fallback.
            var pole = new MeshData();
            var housing = new MeshData();
            pole.Box(new Vector3(0, .06f, 0), new Vector3(.32f, .12f, .32f));
            pole.Box(new Vector3(0, 1.50f, 0), new Vector3(.10f, 3.00f, .10f));
            housing.Box(new Vector3(0, 2.52f, -.12f), new Vector3(.36f, 1.10f, .22f));
            AddMesh(root, pole, Paint.Steel, piece.moduleId, "ped-pole", meshSink);
            AddMesh(root, housing, Paint.Black, piece.moduleId, "ped-housing", meshSink);
            AddSignalFace(root, "traffic-countdown", new Vector3(0, 2.86f, -.24f), .28f, .28f, meshSink);
            AddSignalFace(root, "traffic-ped-red", new Vector3(0, 2.52f, -.24f), .24f, .24f, meshSink);
            AddSignalFace(root, "traffic-ped-green", new Vector3(0, 2.18f, -.24f), .24f, .24f, meshSink);
            var fallbackBinding = StationTrafficLightArtwork.CreateBinding(
                signalArtwork, root.gameObject, piece.moduleId, pedestrian: true, axis, x, y, z, bindUprightFaces: false);
            signalSink.Add(new SignalHead {
                Junction = junction,
                Axis = axis,
                Pedestrian = true,
                Variant = "pedestrian",
                Lenses = Array.Empty<Renderer>(),
                Binding = fallbackBinding,
            });
        }

        void BuildStreetLamp(Transform parent, string roadId, string key, double x, double y, double z, double rot, List<Mesh> meshSink) {
            var root = new GameObject("road-street-lamp " + key).transform;
            root.SetParent(parent, false);
            root.localPosition = new Vector3((float)x, (float)z + 1f, (float)y);
            root.localRotation = FixtureRotation(rot);
            var piece = root.gameObject.AddComponent<RoadPiece>();
            piece.moduleId = roadId;
            piece.sourceId = roadId;
            piece.role = "street-lamp";
            piece.fixtureKey = key ?? "";

            var prefab = catalogue != null ? catalogue.Prefab("street-lamp") : null;
            if (prefab != null) {
                var instance = Instantiate(prefab, root, false);
                instance.name = "street-lamp";
                instance.transform.localPosition = Vector3.zero;
                instance.transform.localRotation = Quaternion.identity;
                StationCommonMaterials.UpgradePrefabHierarchy(instance, prefab.name);
                return;
            }

            // Procedural fallback when built without a RuntimeCatalogue (e.g. headless unit tests).
            var pole = new MeshData();
            var housing = new MeshData();
            pole.Box(new Vector3(0, 0.02f, -0.30f), new Vector3(0.36f, 0.04f, 0.36f));
            pole.Box(new Vector3(0, 3.38f, -0.30f), new Vector3(0.14f, 6.72f, 0.14f));
            pole.Box(new Vector3(0, 6.68f, -1.12f), new Vector3(0.06f, 0.06f, 1.62f));
            housing.Box(new Vector3(0, 6.96f, -2.24f), new Vector3(0.26f, 0.07f, 0.68f));
            AddMesh(root, pole, Paint.White, roadId, "street-lamp-pole", meshSink);
            AddMesh(root, housing, Paint.Black, roadId, "street-lamp-head", meshSink);
        }

        Renderer AddSignalFace(Transform parent, string name, Vector3 localPos, float width, float height, List<Mesh> meshSink) {
            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            var mesh = new MeshData();
            float hx = width * 0.5f, hy = height * 0.5f;
            // Upright quad facing -Z (toward approaching vehicles/pedestrians), with (0,0) bottom-left and (1,1) top-right.
            mesh.Quad(
                new Vector3(-hx, -hy, 0f),
                new Vector3(-hx, hy, 0f),
                new Vector3(hx, hy, 0f),
                new Vector3(hx, -hy, 0f),
                Vector3.back,
                new Vector2(0f, 0f),
                new Vector2(0f, 1f),
                new Vector2(1f, 1f),
                new Vector2(1f, 0f));
            var built = mesh.Build(name);
            meshSink.Add(built);
            go.GetComponent<MeshFilter>().sharedMesh = built;
            var renderer = go.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = paints[(int)Paint.Unlit];
            return renderer;
        }

        static Renderer[] OrderedLenses(StationTrafficLightArtwork.SignalBinding binding) {
            if (binding == null || binding.Lenses == null || binding.Lenses.Length == 0) {
                return Array.Empty<Renderer>();
            }
            var result = new List<Renderer>(binding.Lenses.Length);
            var primary = new Renderer[3];
            var extras = new List<Renderer>();
            for (int i = 0; i < binding.Lenses.Length; i++) {
                var slot = binding.Lenses[i];
                if (slot.Renderer == null) continue;
                if (slot.Slot >= 0 && slot.Slot < 3 && primary[slot.Slot] == null) primary[slot.Slot] = slot.Renderer;
                else extras.Add(slot.Renderer);
            }
            for (int s = 0; s < 3; s++) if (primary[s] != null) result.Add(primary[s]);
            for (int i = 0; i < extras.Count; i++) result.Add(extras[i]);
            return result.ToArray();
        }

        void AddMesh(Transform parent, MeshData data, Paint paint, string moduleId, string role, List<Mesh> meshSink) {
            var mesh = data.Build(role);
            if (mesh == null) return;
            meshSink.Add(mesh);
            var go = new GameObject(role, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.GetComponent<MeshFilter>().sharedMesh = mesh;
            go.GetComponent<MeshRenderer>().sharedMaterial = paints[(int)paint];
            var piece = go.AddComponent<RoadPiece>();
            piece.moduleId = moduleId;
            piece.sourceId = moduleId;
            piece.role = role;
        }

        /// <summary>Updates vehicle &amp; pedestrian signal aspects and countdowns from the station clock; not a document edit.</summary>
        public void SetSimTime(double simTimeSeconds) {
            ApplySignalTime(signals, simTimeSeconds);
            ApplySignalTime(pedestrianSignals, simTimeSeconds);
        }

        /// <summary>Updates signal aspects and countdowns for one newly installed road component only.</summary>
        public void SetComponentSimTime(ComponentViewData comp, double simTimeSeconds) {
            if (comp == null) return;
            ApplySignalTime(comp.Signals, simTimeSeconds);
            ApplySignalTime(comp.PedestrianSignals, simTimeSeconds);
        }

        void ApplySignalTime(List<SignalHead> targetSignals, double simTimeSeconds) {
            for (int i = 0; i < targetSignals.Count; i++) {
                var head = targetSignals[i];
                var display = StationRoadLayout.SignalDisplay(
                    head.Junction, head.Axis, simTimeSeconds, head.Pedestrian, useHashOffset: true);
                head.Phase = (RoadSignalPhase)(int)display.Phase;
                if (head.Binding != null) {
                    StationTrafficLightArtwork.ApplyBinding(signalArtwork, null, head.Binding, display);
                }
            }
        }

        /// <summary>Show/hide every piece that belongs to an authored module ID.</summary>
        public void SetModuleVisible(string moduleId, bool visible) {
            if (moduleId != null && roots.TryGetValue(moduleId, out var root)) root.SetActive(visible);
        }

        public bool TryModuleId(Collider collider, out string moduleId) {
            moduleId = "";
            if (!collider) return false;
            var piece = collider.GetComponentInParent<RoadPiece>();
            if (!piece) return false;
            moduleId = piece.moduleId;
            return !string.IsNullOrEmpty(moduleId);
        }

        static readonly Color PreviewTintOk = new Color(0x16 / 255f, 0x8c / 255f, 1f, 1f);
        static readonly Color PreviewTintBad = new Color(1f, 0x30 / 255f, 0x30 / 255f, 1f);
        static readonly Color PreviewNodeCyanColor = new Color(0x42 / 255f, 0xca / 255f, 1f, 0.95f);
        static readonly Color PreviewNodeGoldColor = new Color(1f, 0xdf / 255f, 0x70 / 255f, 0.95f);

        Material PreviewMaterialFor(Paint paint, bool ok, int queueOffset) {
            var key = (paint, ok);
            if (previewPaintCache.TryGetValue(key, out var cached) && cached != null) return cached;
            var source = paints != null && (int)paint < paints.Length ? paints[(int)paint] : null;
            var baseColor = source != null ? source.color : Color.white;
            var tint = ok ? PreviewTintOk : PreviewTintBad;
            var washed = Color.Lerp(baseColor, tint, 0.72f);
            var shader = previewLitShader != null ? previewLitShader : Shader.Find("Universal Render Pipeline/Lit");
            var mat = StationGlass.Create(shader, "road preview " + paint + (ok ? " ok" : " bad"),
                washed, 0.62f, 0.15f, 0f, doubleSided: true);
            if (source != null) {
                Texture tex = null;
                if (source.HasProperty("_BaseMap")) tex = source.GetTexture("_BaseMap");
                if (tex == null && source.HasProperty("_MainTex")) tex = source.GetTexture("_MainTex");
                if (tex != null) {
                    if (mat.HasProperty("_BaseMap")) mat.SetTexture("_BaseMap", tex);
                    if (mat.HasProperty("_MainTex")) mat.SetTexture("_MainTex", tex);
                }
            }
            if (mat.HasProperty("_VertexColorWeight")) mat.SetFloat("_VertexColorWeight", 0f);
            mat.EnableKeyword("_ENVIRONMENTREFLECTIONS_OFF");
            mat.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + queueOffset;
            ownedMaterials.Add(mat);
            previewPaintCache[key] = mat;
            return mat;
        }

        Material PreviewNodeMaterial(bool selected) {
            if (selected && previewNodeGold != null) return previewNodeGold;
            if (!selected && previewNodeCyan != null) return previewNodeCyan;
            var shader = Shader.Find("Metro/Station Highlight")
                ?? previewUnlitShader
                ?? Shader.Find("Universal Render Pipeline/Unlit")
                ?? Shader.Find("Unlit/Color")
                ?? previewLitShader;
            var color = selected ? PreviewNodeGoldColor : PreviewNodeCyanColor;
            var mat = new Material(shader) { name = selected ? "road preview node active" : "road preview node" };
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Color")) mat.SetColor("_Color", color);
            if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
            if (mat.HasProperty("_Blend")) mat.SetFloat("_Blend", 0f);
            if (mat.HasProperty("_SrcBlend")) mat.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
            if (mat.HasProperty("_DstBlend")) mat.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
            if (mat.HasProperty("_ZWrite")) mat.SetFloat("_ZWrite", 0f);
            if (mat.HasProperty("_ZTest")) mat.SetFloat("_ZTest", (float)UnityEngine.Rendering.CompareFunction.Always);
            if (mat.HasProperty("_Cull")) mat.SetFloat("_Cull", 0f);
            mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
            mat.SetOverrideTag("RenderType", "Transparent");
            mat.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent + (selected ? 11 : 10);
            ownedMaterials.Add(mat);
            if (selected) previewNodeGold = mat; else previewNodeCyan = mat;
            return mat;
        }

        static readonly RoadTurn[] PreviewArrowTurns = { RoadTurn.Straight };

        void AddPreviewMesh(Transform parent, MeshData data, Material material, string name) {
            var mesh = data.Build(name);
            if (mesh == null) return;
            previewMeshes.Add(mesh);
            var go = new GameObject(name, typeof(MeshFilter), typeof(MeshRenderer));
            go.transform.SetParent(parent, false);
            go.GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = go.GetComponent<MeshRenderer>();
            renderer.sharedMaterial = material;
            renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            renderer.receiveShadows = false;
        }

        /// <summary>Ghost of the pending road-edit transaction (never a document write).</summary>
        public void ShowPreview(RoadEditPreview preview, IReadOnlyList<StationParkingLot.ParkingRoadNode> parkingNodes = null) {
            ClearPreview();
            if (preview == null || preview.Candidate == null) return;
            var root = new GameObject("road-edit-preview").transform;
            root.SetParent(transform, false);
            previewRoot = root;
            bool isDelete = preview.IsDelete || !string.IsNullOrEmpty(preview.SourceId);
            bool ok = !isDelete && (preview.Valid ||
                (string.Equals(preview.Code, "road-nodes-distinct", StringComparison.Ordinal) && preview.SurfaceValid));
            var record = preview.Candidate;
            var frame = StationRoadLayout.Frame(record);
            var layout = StationRoadLayout.Layout(record);
            bool aligned = layout.Aligned;
            bool acrossX = layout.AcrossX;
            var graph = Graph;
            var plan = StationRoadDetails.Plan(record, graph != null ? graph.Authored : null, null, null, preview: true);
            float surface = (float)record.Z + 1.025f + (acrossX ? 0f : 0.0005f);

            void EmitTopQuad(MeshData md, double across, double along, double acrossSize, double alongSize,
                float y, float tileMetres) {
                var p = StationRoadLayout.Point(record, across, along);
                if (aligned) {
                    md.WorldTopQuad((float)p.X, y, (float)p.Y,
                        (float)(acrossX ? acrossSize : alongSize), (float)(acrossX ? alongSize : acrossSize), tileMetres);
                } else {
                    md.OrientedTopQuad((float)p.X, y, (float)p.Y, (float)acrossSize, (float)alongSize, frame, tileMetres);
                }
            }

            // 1. Translucent tinted asphalt deck (trimmed cleanly + bend wedges, matches Web RoadModel + GhostSystem).
            var deck = new MeshData();
            double deckLen = Math.Max(0.05, plan.DeckHi - plan.DeckLo);
            EmitTopQuad(deck, frame.Width * 0.5, (plan.DeckLo + plan.DeckHi) * 0.5, frame.Width, deckLen, surface, StationRoadTextures.AsphaltTileMetres);
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.HasCurve && bend.OuterPoints != null) {
                    deck.PolyFan((float)bend.AnchorX, (float)bend.AnchorY, surface - 0.00015f, bend.OuterPoints,
                        StationRoadTextures.AsphaltTileMetres, bend.HasBaseTri, bend.BaseA, bend.BaseB, bend.BaseC);
                } else {
                    deck.ArcFan((float)bend.Cx, (float)bend.Cy, surface - 0.00015f, bend.StartAngle, bend.SweepAngle,
                        bend.RadiusA, bend.RadiusB, StationRoadTextures.AsphaltTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                deck.PolyFan((float)taper.AnchorX, (float)taper.AnchorY, surface - 0.00015f, taper.OuterPoints,
                    StationRoadTextures.AsphaltTileMetres);
            }
            AddPreviewMesh(root, deck, PreviewMaterialFor(Paint.Deck, ok, 0), "preview deck");

            // 2. Side curbstones.
            var curbsGranite = new MeshData();
            var curbsYellow = new MeshData();
            var curbsBlack = new MeshData();
            for (int i = 0; i < plan.Curbs.Count; i++) {
                var c = plan.Curbs[i];
                double len = c.Hi - c.Lo;
                if (len < 0.02) continue;
                var p = StationRoadLayout.Point(record, c.Across, (c.Lo + c.Hi) * 0.5);
                float y0 = (float)record.Z + 1.0f;
                float y1 = c.Kind == RoadCurbKind.Ramp ? surface + 0.007f : (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight);
                var target = c.Kind == RoadCurbKind.NoParkingYellow ? curbsYellow
                    : c.Kind == RoadCurbKind.NoParkingBlack ? curbsBlack
                    : curbsGranite;
                if (aligned) {
                    target.CurbBox((float)p.X, y0, y1, (float)p.Y,
                        (float)(acrossX ? c.Width : len), (float)(acrossX ? len : c.Width),
                        !acrossX, StationRoadTextures.CurbTileMetres, 0.25f);
                } else {
                    target.OrientedCurbBox((float)p.X, y0, y1, (float)p.Y,
                        (float)c.Width, (float)len, frame, StationRoadTextures.CurbTileMetres, 0.25f);
                }
            }
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.CurbSegments != null) {
                    for (int ci = 0; ci < bend.CurbSegments.Length; ci++) {
                        curbsGranite.PolyCurb(bend.CurbSegments[ci].Outer, bend.CurbSegments[ci].Inner,
                            (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                            StationRoadTextures.CurbTileMetres);
                    }
                } else if (bend.HasCurve && bend.OuterPoints != null && bend.InnerPoints != null) {
                    curbsGranite.PolyCurb(bend.OuterPoints, bend.InnerPoints,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        StationRoadTextures.CurbTileMetres);
                } else {
                    curbsGranite.ArcCurb((float)bend.Cx, (float)bend.Cy,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        bend.StartAngle, bend.SweepAngle, bend.RadiusA, bend.RadiusB,
                        StationRoadDetails.CurbWidth, StationRoadTextures.CurbTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                if (taper.CurbSegments != null) {
                    for (int ci = 0; ci < taper.CurbSegments.Length; ci++) {
                        curbsGranite.PolyCurb(taper.CurbSegments[ci].Outer, taper.CurbSegments[ci].Inner,
                            (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                            StationRoadTextures.CurbTileMetres);
                    }
                } else {
                    curbsGranite.PolyCurb(taper.OuterPoints, taper.InnerPoints,
                        (float)record.Z + 1.0f, (float)(record.Z + 1.0 + StationRoadDetails.CurbHeight),
                        StationRoadTextures.CurbTileMetres);
                }
            }
            AddPreviewMesh(root, curbsGranite, PreviewMaterialFor(Paint.Curb, ok, 1), "preview curb");
            AddPreviewMesh(root, curbsYellow, PreviewMaterialFor(Paint.CurbYellow, ok, 1), "preview curb-yellow");
            AddPreviewMesh(root, curbsBlack, PreviewMaterialFor(Paint.CurbBlack, ok, 1), "preview curb-black");

            // 3. White edge/lane dashes, straight lane-direction arrows, and yellow centerlines.
            var white = new MeshData();
            var yellow = new MeshData();
            float whiteY = surface + 0.0105f;
            float yellowY = surface + 0.0110f;
            if (plan.BikeLanes.Count > 0) {
                var bike = new MeshData();
                float bikeY = surface + 0.0028f;
                for (int i = 0; i < plan.BikeLanes.Count; i++) {
                    var s = plan.BikeLanes[i];
                    double len = s.Hi - s.Lo;
                    if (len < 0.1) continue;
                    EmitTopQuad(bike, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, bikeY, StationRoadTextures.AsphaltTileMetres);
                }
                AddPreviewMesh(root, bike, PreviewMaterialFor(Paint.BikeLane, ok, 1), "preview bike-lane");
            }
            for (int i = 0; i < plan.WhiteStrips.Count; i++) {
                var s = plan.WhiteStrips[i];
                double len = s.Hi - s.Lo;
                if (len < 0.04) continue;
                EmitTopQuad(white, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, whiteY, StationRoadTextures.PaintTileMetres);
            }
            for (int bi = 0; bi < plan.BendJoints.Count; bi++) {
                var bend = plan.BendJoints[bi];
                if (bend.EdgeSegments != null) {
                    for (int ei = 0; ei < bend.EdgeSegments.Length; ei++) {
                        white.PolyRibbon(bend.EdgeSegments[ei], whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                    }
                } else if (bend.HasCurve && bend.EdgePoints != null) {
                    white.PolyRibbon(bend.EdgePoints, whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                } else {
                    double rOuterA = Math.Max(0.2, bend.RadiusA - bend.EdgeInsetA + StationRoadDetails.LineWidth * 0.5);
                    double rInnerA = Math.Max(0.05, rOuterA - StationRoadDetails.LineWidth);
                    double rOuterB = Math.Max(0.2, bend.RadiusB - bend.EdgeInsetB + StationRoadDetails.LineWidth * 0.5);
                    double rInnerB = Math.Max(0.05, rOuterB - StationRoadDetails.LineWidth);
                    white.ArcRibbon((float)bend.Cx, (float)bend.Cy, whiteY, bend.StartAngle, bend.SweepAngle,
                        rInnerA, rInnerB, rOuterA, rOuterB, StationRoadTextures.PaintTileMetres, 12);
                }
            }
            for (int ti = 0; ti < plan.TaperJoints.Count; ti++) {
                var taper = plan.TaperJoints[ti];
                if (taper.EdgeSegments != null) {
                    for (int ei = 0; ei < taper.EdgeSegments.Length; ei++) {
                        white.PolyRibbon(taper.EdgeSegments[ei], whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                    }
                } else {
                    white.PolyRibbon(taper.EdgePoints, whiteY, (float)StationRoadDetails.LineWidth, StationRoadTextures.PaintTileMetres);
                }
            }
            for (int i = 0; i < plan.YellowStrips.Count; i++) {
                var s = plan.YellowStrips[i];
                double len = s.Hi - s.Lo;
                if (len < 0.04) continue;
                EmitTopQuad(yellow, s.Across, (s.Lo + s.Hi) * 0.5, s.Width, len, yellowY, StationRoadTextures.PaintTileMetres);
            }
            AddPreviewMesh(root, white, PreviewMaterialFor(Paint.White, ok, 2), "preview markings");
            AddPreviewMesh(root, yellow, PreviewMaterialFor(Paint.Yellow, ok, 2), "preview markings-yellow");

            // Straight per-lane flow arrows (matches Web RoadModel preview: one per lane at trimmed road midpoint).
            var arrows = new MeshData();
            if (layout.Lanes > 0 && deckLen > 0.1) {
                double arrowScale = Math.Min(1.0, Math.Min(layout.LaneWidth / 3.0, deckLen / 3.2));
                if (arrowScale > 0.05) {
                    float arrowY = surface + 0.022f;
                    double midAlong = (plan.DeckLo + plan.DeckHi) * 0.5;
                    for (int lane = 0; lane < layout.Lanes; lane++) {
                        int sign = StationRoadLayout.LaneSign(record, lane);
                        var pos = StationRoadLayout.Point(record, layout.CarriageStart + (lane + 0.5) * layout.LaneWidth, midAlong);
                        double? angleRad = aligned ? (double?)null : Math.Atan2(-(frame.AlongX * sign), frame.AlongY * sign);
                        AddArrow(arrows, record, PreviewArrowTurns, pos.X, pos.Y, arrowY, acrossX, sign, arrowScale, angleRad);
                    }
                }
            }
            AddPreviewMesh(root, arrows, PreviewMaterialFor(Paint.White, ok, 2), "preview direction arrows");

            // 4. Node handle rings (matches Web GhostSystem.setRoadNodePreview: cyan existing nodes, gold active endpoints).
            var activeEndpoints = new List<RoadPosition>(2);
            if (record.HasFrom) activeEndpoints.Add(record.From);
            if (record.HasTo && (!record.HasFrom || !record.To.Equals(record.From))) activeEndpoints.Add(record.To);
            float nodeY = (float)record.Z + 1.10f;
            var existingNodes = new MeshData();
            if (graph != null) {
                for (int i = 0; i < graph.Nodes.Count; i++) {
                    var node = graph.Nodes[i];
                    if (Math.Abs(node.Z - record.Z) > 1e-4) continue;
                    bool isEndpoint = false;
                    for (int e = 0; e < activeEndpoints.Count; e++) {
                        if (Math.Abs(activeEndpoints[e].X - node.X) < 1e-4 &&
                            Math.Abs(activeEndpoints[e].Y - node.Y) < 1e-4) {
                            isEndpoint = true;
                            break;
                        }
                    }
                    if (!isEndpoint) existingNodes.Ring((float)node.X, nodeY, (float)node.Y, 0.24f, 0.40f, 16);
                }
            }
            if (parkingNodes != null) {
                for (int i = 0; i < parkingNodes.Count; i++) {
                    var pNode = parkingNodes[i];
                    if (Math.Abs(pNode.Z - record.Z) > 1e-4) continue;
                    bool isEndpoint = false;
                    for (int e = 0; e < activeEndpoints.Count; e++) {
                        if (Math.Abs(activeEndpoints[e].X - pNode.X) < 1e-4 &&
                            Math.Abs(activeEndpoints[e].Y - pNode.Y) < 1e-4) {
                            isEndpoint = true;
                            break;
                        }
                    }
                    if (!isEndpoint) existingNodes.Ring((float)pNode.X, nodeY, (float)pNode.Y, 0.24f, 0.40f, 16);
                }
            }
            AddPreviewMesh(root, existingNodes, PreviewNodeMaterial(selected: false), "preview nodes");

            var endpointNodes = new MeshData();
            for (int e = 0; e < activeEndpoints.Count; e++) {
                endpointNodes.Ring((float)activeEndpoints[e].X, nodeY, (float)activeEndpoints[e].Y,
                    0.24f * 1.6f, 0.40f * 1.6f, 16);
            }
            AddPreviewMesh(root, endpointNodes, PreviewNodeMaterial(selected: true), "preview active nodes");
        }

        public void ClearPreview() {
            if (previewRoot) {
                if (Application.isPlaying) Destroy(previewRoot.gameObject);
                else DestroyImmediate(previewRoot.gameObject);
            }
            previewRoot = null;
            Kill(previewMeshes);
            previewMeshes.Clear();
        }

        void OnDestroy() {
            ClearPreview();
            signalArtwork?.Dispose();
            signalArtwork = null;
            for (int i = 0; i < activeComponents.Count; i++) {
                Kill(activeComponents[i].OwnedMeshes);
                activeComponents[i].OwnedMeshes.Clear();
            }
            activeComponents.Clear();
            Kill(ownedMeshes);
            Kill(ownedMaterials);
            ownedMeshes.Clear();
            ownedMaterials.Clear();
        }

        static void Kill<T>(List<T> owned) where T : UnityEngine.Object {
            foreach (var value in owned) {
                if (!value) continue;
                if (Application.isPlaying) Destroy(value); else DestroyImmediate(value);
            }
        }
    }

    /// <summary>Deterministic work-count record for the latest road build or local delta (plan 39 §9).</summary>
    public struct StationRoadDeltaMetrics {
        public bool UsedIncremental;
        public int RebuiltComponents;
        public int RetainedComponents;
        public int RetiredComponents;
        public int RebuiltRoads;
        public int RetainedRoads;
        public int RetiredRoads;
        public int RebuiltJunctions;
        public int RetainedJunctions;
        public int RebuiltTrafficNetworks;
        public int RetainedTrafficNetworks;
        public int RebuiltVehiclePools;
        public int RetainedVehiclePools;
    }

    /// <summary>
    /// Packet G's station-world renderer. It registers under role <c>"roads"</c>,
    /// partitions authored roads into independent connected components, builds each
    /// component's geometry and ambient traffic separately, and bounds local deltas
    /// (add, erase, direction reversal, join, split, undo, redo) to affected components
    /// while retaining disconnected views, vehicles and traffic clocks (plan 39 §9).
    /// </summary>
    public sealed class StationRoadRenderer : Metro.App.IStationViewRenderer, Metro.App.IStationLocalViewRenderer {
        sealed class RoadComponentState {
            public int Serial;
            public int VehicleIdOffset;
            public StationRoadRecord[] Records = System.Array.Empty<StationRoadRecord>();
            public StationRoadComponents.Bounds2D Bounds;
            public RoadGraph SubGraph;
            public RoadNetwork SubNetwork;
            public StationRoadView.ComponentViewData ViewData;
            public StationRoadTraffic Traffic;
        }

        public StationRoadDeltaMetrics LastDelta { get; private set; }
        public int LocalDeltaCommits { get; private set; }
        public int FullBuilds { get; private set; }
        public int TotalRebuiltComponents { get; private set; }
        public int TotalRetainedComponents { get; private set; }
        public int TotalRebuiltRoads { get; private set; }
        public int TotalRetainedRoads { get; private set; }
        public int TotalRebuiltTrafficNetworks { get; private set; }
        public int TotalRetainedTrafficNetworks { get; private set; }

        public int ComponentCount => newest != null ? newest.Components.Count : 0;
        public StationRoadView ActiveView => newest?.View;

        public bool TryGetRoadView(string roadId, out GameObject roadObject) {
            roadObject = null;
            var view = newest?.View;
            return view != null && view.TryGetRoadRoot(roadId, out roadObject);
        }

        public bool TryGetComponentTraffic(string roadId, out StationRoadTraffic traffic) {
            traffic = null;
            var state = newest;
            if (state == null || string.IsNullOrEmpty(roadId)) return false;
            if (state.RoadIdToComponent.TryGetValue(roadId, out var comp) && comp.Traffic != null) {
                traffic = comp.Traffic;
                return true;
            }
            return false;
        }

        public bool TryGetComponentVehiclePoolRoot(string roadId, out Transform poolRoot) {
            poolRoot = null;
            var state = newest;
            if (state == null || state.Vehicles == null || string.IsNullOrEmpty(roadId)) return false;
            if (state.RoadIdToComponent.TryGetValue(roadId, out var comp)) {
                return state.Vehicles.TryGetComponentPoolRoot(comp.Serial, out poolRoot);
            }
            return false;
        }

        public IReadOnlyList<string> GetComponentRoadIds(string roadId) {
            var state = newest;
            if (state == null || string.IsNullOrEmpty(roadId) ||
                !state.RoadIdToComponent.TryGetValue(roadId, out var comp)) {
                return System.Array.Empty<string>();
            }
            var ids = new string[comp.Records.Length];
            for (int i = 0; i < comp.Records.Length; i++) ids[i] = comp.Records[i].Id;
            return ids;
        }

        static HashSet<string> CollectAllModuleIds(StationDocument document) {
            var ids = new HashSet<string>(StringComparer.Ordinal);
            if (document == null) return ids;
            for (int i = 0; i < document.Modules.Count; i++) {
                var m = document.Modules[i];
                if (m != null && !string.IsNullOrEmpty(m.Id)) ids.Add(m.Id);
            }
            return ids;
        }

        static bool RecordInteractsWithComponent(StationRoadRecord candidate, RoadComponentState comp) {
            if (candidate == null || comp == null || comp.Records.Length == 0) return false;
            var candBounds = StationRoadComponents.Bounds2D.Of(candidate);
            if (!candBounds.OverlapsPadded(comp.Bounds, StationRoadComponents.InkMargin)) return false;
            for (int i = 0; i < comp.Records.Length; i++) {
                if (StationRoadComponents.RoadsDirectlyInteract(candidate, comp.Records[i])) return true;
            }
            return false;
        }

        public static bool ForceFallbackOnce { get; set; }

        public bool TryStageLocalDelta(
            Metro.App.StationLocalDeltaContext context,
            out Metro.App.IStationLocalRendererStage stage,
            out string fallbackReason) {
            stage = null;
            fallbackReason = null;
            if (ForceFallbackOnce) {
                ForceFallbackOnce = false;
                fallbackReason = "road-forced-fallback";
                return false;
            }
            var delta = context.Delta;
            var changedRoadIds = new HashSet<string>(StringComparer.Ordinal);
            bool parkingChanged = false;
            for (int i = 0; i < delta.RemovedModules.Count; i++) {
                var id = delta.RemovedModules[i];
                if (context.PrevIndex.TryGetModule(id, out var oldMod) && oldMod != null) {
                    if (string.Equals(oldMod.Type, "road", StringComparison.Ordinal)) changedRoadIds.Add(id);
                    else if (oldMod.Type == "parking-lot" || oldMod.Type == "parking-gate") parkingChanged = true;
                }
            }
            for (int i = 0; i < delta.ChangedModules.Count; i++) {
                var mod = delta.ChangedModules[i];
                if (mod == null) continue;
                if (string.Equals(mod.Type, "road", StringComparison.Ordinal)) {
                    changedRoadIds.Add(mod.Id);
                } else {
                    if (mod.Type == "parking-lot" || mod.Type == "parking-gate") parkingChanged = true;
                    if (context.PrevIndex.TryGetModule(mod.Id, out var prevMod) && prevMod != null) {
                        if (string.Equals(prevMod.Type, "road", StringComparison.Ordinal)) changedRoadIds.Add(mod.Id);
                        else if (prevMod.Type == "parking-lot" || prevMod.Type == "parking-gate") parkingChanged = true;
                    }
                }
            }
            if (parkingChanged) {
                var allRoads = context.NextIndex.ModulesOfType("road");
                for (int i = 0; i < allRoads.Count; i++) {
                    if (allRoads[i] != null && !string.IsNullOrEmpty(allRoads[i].Id)) changedRoadIds.Add(allRoads[i].Id);
                }
            }
            if (changedRoadIds.Count == 0) {
                if (context.CityChanged && states.TryGetValue(context.World, out var cityState) && cityState?.Vehicles != null) {
                    stage = new RoadCityStyleStage(cityState, context.NextDocument?.City);
                }
                return true;
            }

            if (!states.TryGetValue(context.World, out var state) || state == null ||
                state.RoleRoot == null || state.ContentRoot == null || state.View == null) {
                fallbackReason = "no-road-state";
                return false;
            }

            var nextRoadModules = context.NextIndex.ModulesOfType("road");
            var nextRecords = new List<StationRoadRecord>(nextRoadModules.Count);
            var nextById = new Dictionary<string, StationRoadRecord>(nextRoadModules.Count, StringComparer.Ordinal);
            for (int i = 0; i < nextRoadModules.Count; i++) {
                var module = nextRoadModules[i];
                if (module == null || !string.Equals(module.Type, "road", StringComparison.Ordinal)) continue;
                var rec = StationRoadRecord.FromFacts(module.Facts);
                if (nextById.ContainsKey(rec.Id)) {
                    fallbackReason = "road-duplicate-ids";
                    return false;
                }
                nextRecords.Add(rec);
                nextById.Add(rec.Id, rec);
            }

            // Step 2: Seed affected previous components & road IDs from the PREVIOUS graph.
            var affectedPrev = new HashSet<RoadComponentState>();
            var affectedRoadIds = new HashSet<string>(changedRoadIds, StringComparer.Ordinal);
            var bfsQueue = new Queue<StationRoadRecord>();
            var enqueued = new HashSet<string>(StringComparer.Ordinal);

            void AbsorbComponent(RoadComponentState comp) {
                if (comp == null || !affectedPrev.Add(comp)) return;
                for (int r = 0; r < comp.Records.Length; r++) {
                    var rid = comp.Records[r].Id;
                    affectedRoadIds.Add(rid);
                    if (nextById.TryGetValue(rid, out var nextRec) && enqueued.Add(rid)) {
                        bfsQueue.Enqueue(nextRec);
                    }
                }
            }

            foreach (var id in changedRoadIds) {
                if (state.RoadIdToComponent.TryGetValue(id, out var prevComp)) {
                    AbsorbComponent(prevComp);
                }
                if (nextById.TryGetValue(id, out var nextRec) && enqueued.Add(id)) {
                    bfsQueue.Enqueue(nextRec);
                }
            }

            // Step 3: Expand through the NEXT graph into any untouched components that now interact
            // with an affected road (joins, chained bridges, ink-margin overlaps).
            void ExpandNextGraph() {
                while (bfsQueue.Count > 0) {
                    var current = bfsQueue.Dequeue();
                    for (int c = 0; c < state.Components.Count; c++) {
                        var comp = state.Components[c];
                        if (affectedPrev.Contains(comp)) continue;
                        if (RecordInteractsWithComponent(current, comp)) {
                            AbsorbComponent(comp);
                        }
                    }
                }
            }

            // Step 4: Partition ONLY affected next records and verify junction-box closure
            // against every retained component (fixed point).
            var allModuleIds = CollectAllModuleIds(context.NextDocument);
            List<List<StationRoadRecord>> replacementGroups;
            List<RoadGraph> subGraphs;
            List<RoadNetwork> subNetworks;

            while (true) {
                ExpandNextGraph();
                var affectedNextRecords = new List<StationRoadRecord>();
                for (int i = 0; i < nextRecords.Count; i++) {
                    if (affectedRoadIds.Contains(nextRecords[i].Id)) affectedNextRecords.Add(nextRecords[i]);
                }
                replacementGroups = StationRoadComponents.Partition(affectedNextRecords);
                subGraphs = new List<RoadGraph>(replacementGroups.Count);
                subNetworks = new List<RoadNetwork>(replacementGroups.Count);
                bool absorbedExtra = false;
                for (int g = 0; g < replacementGroups.Count; g++) {
                    var subGraph = StationRoadDocument.Read(replacementGroups[g], allModuleIds);
                    var subNet = StationRoadLayout.Network(subGraph);
                    subGraphs.Add(subGraph);
                    subNetworks.Add(subNet);
                    for (int j = 0; j < subNet.Junctions.Count; j++) {
                        var junction = subNet.Junctions[j];
                        for (int c = 0; c < state.Components.Count; c++) {
                            var retained = state.Components[c];
                            if (affectedPrev.Contains(retained)) continue;
                            if (StationRoadComponents.JunctionTouchesComponent(junction,
                                    retained.Records, retained.SubNetwork?.Junctions)) {
                                AbsorbComponent(retained);
                                absorbedExtra = true;
                            }
                        }
                    }
                }
                if (!absorbedExtra) break;
            }

            // Verify retained components still hold valid live view objects before staging.
            int retainedComponents = 0;
            int retainedRoads = 0;
            int retainedJunctions = 0;
            for (int c = 0; c < state.Components.Count; c++) {
                var comp = state.Components[c];
                if (affectedPrev.Contains(comp)) continue;
                retainedComponents++;
                retainedRoads += comp.Records.Length;
                if (comp.SubNetwork != null) retainedJunctions += comp.SubNetwork.Junctions.Count;
                for (int r = 0; r < comp.Records.Length; r++) {
                    var rid = comp.Records[r].Id;
                    if (!state.View.TryGetRoadRoot(rid, out _)) {
                        fallbackReason = "road-state-inconsistent";
                        return false;
                    }
                }
            }

            var stagedContainer = new GameObject("roads-stage");
            stagedContainer.transform.SetParent(context.StagingRoot, false);
            stagedContainer.SetActive(false);

            int seed = unchecked((int)(context.NextDocument != null ? context.NextDocument.Seed : 0));
            int nextSerialCursor = state.NextComponentSerial;
            var stagedComponents = new List<RoadComponentState>(replacementGroups.Count);
            int rebuiltRoads = 0;
            int rebuiltJunctions = 0;
            for (int g = 0; g < replacementGroups.Count; g++) {
                int compSerial = ++nextSerialCursor;
                var subGraph = subGraphs[g];
                var subNet = subNetworks[g];
                var viewData = state.View.StageComponent(stagedContainer.transform, compSerial, subGraph, subNet);
                for (int d = 0; d < viewData.Diagnostics.Count; d++) {
                    var diag = viewData.Diagnostics[d];
                    context.Diagnostics.Add(new StationDiagnostic(diag.Code ?? "road",
                        StationDiagnosticSeverity.Warning, "road", diag.ModuleId ?? "", diag.Detail ?? ""));
                }
                var recordsArr = replacementGroups[g].ToArray();
                var compTraffic = new StationRoadTraffic(StationRoadLayout.TrafficNetwork(subNet), seed);
                stagedComponents.Add(new RoadComponentState {
                    Serial = compSerial,
                    VehicleIdOffset = compSerial * 100000,
                    Records = recordsArr,
                    Bounds = StationRoadComponents.Bounds2D.OfRecords(recordsArr),
                    SubGraph = subGraph,
                    SubNetwork = subNet,
                    ViewData = viewData,
                    Traffic = compTraffic,
                });
                rebuiltRoads += recordsArr.Length;
                rebuiltJunctions += subNet.Junctions.Count;
            }

            RoadVehicleViews newlyStagedVehicles = null;
            if (state.Vehicles == null && nextRecords.Count > 0) {
                Shader shader = StationFinishLibrary.FindShader() ?? state.Shader ?? Shader.Find("Universal Render Pipeline/Lit");
                var vehiclesGo = new GameObject("roads-vehicles");
                vehiclesGo.transform.SetParent(stagedContainer.transform, false);
                newlyStagedVehicles = RoadVehicleViews.BuildMultiComponent(vehiclesGo.transform, shader, false,
                    state.Catalogue,
                    (code, detail) => context.Diagnostics.Add(new StationDiagnostic(code ?? "unresolved",
                        StationDiagnosticSeverity.Warning, "renderer", Role, detail ?? "")));
            }

            var retiredList = new List<RoadComponentState>(affectedPrev.Count);
            int retiredRoads = 0;
            foreach (var comp in affectedPrev) {
                retiredList.Add(comp);
                retiredRoads += comp.Records.Length;
            }

            var metrics = new StationRoadDeltaMetrics {
                UsedIncremental = true,
                RebuiltComponents = stagedComponents.Count,
                RetainedComponents = retainedComponents,
                RetiredComponents = retiredList.Count,
                RebuiltRoads = rebuiltRoads,
                RetainedRoads = retainedRoads,
                RetiredRoads = retiredRoads,
                RebuiltJunctions = rebuiltJunctions,
                RetainedJunctions = retainedJunctions,
                RebuiltTrafficNetworks = stagedComponents.Count,
                RetainedTrafficNetworks = retainedComponents,
                RebuiltVehiclePools = stagedComponents.Count,
                RetainedVehiclePools = retainedComponents,
            };

            stage = new RoadLocalStage(this, state, stagedContainer, retiredList, stagedComponents,
                newlyStagedVehicles, nextRecords.ToArray(), nextSerialCursor,
                context.NextDocument != null ? context.NextDocument.LevelBase : state.LevelBase,
                context.NextDocument?.City, metrics);
            return true;
        }

        sealed class RoadCityStyleStage : Metro.App.IStationLocalRendererStage {
            readonly State state;
            readonly string nextCity;

            public RoadCityStyleStage(State state, string nextCity) {
                this.state = state;
                this.nextCity = nextCity;
            }

            public void Commit(Metro.App.StationWorldView world, Metro.App.StationLocalViewCommit commit) {
                state?.Vehicles?.SetCityStyle(nextCity);
            }

            public void Dispose() { }
        }

        sealed class RoadLocalStage : Metro.App.IStationLocalRendererStage {
            readonly StationRoadRenderer renderer;
            readonly State state;
            readonly GameObject stagedContainer;
            readonly List<RoadComponentState> retiredComponents;
            readonly List<RoadComponentState> stagedComponents;
            readonly RoadVehicleViews newlyStagedVehicles;
            readonly StationRoadRecord[] nextRecords;
            readonly int nextSerialCursor;
            readonly int levelBase;
            readonly string nextCity;
            readonly StationRoadDeltaMetrics metrics;
            bool committed;

            public RoadLocalStage(StationRoadRenderer renderer, State state, GameObject stagedContainer,
                List<RoadComponentState> retiredComponents, List<RoadComponentState> stagedComponents,
                RoadVehicleViews newlyStagedVehicles, StationRoadRecord[] nextRecords, int nextSerialCursor,
                int levelBase, string nextCity, StationRoadDeltaMetrics metrics) {
                this.renderer = renderer;
                this.state = state;
                this.stagedContainer = stagedContainer;
                this.retiredComponents = retiredComponents;
                this.stagedComponents = stagedComponents;
                this.newlyStagedVehicles = newlyStagedVehicles;
                this.nextRecords = nextRecords;
                this.nextSerialCursor = nextSerialCursor;
                this.levelBase = levelBase;
                this.nextCity = nextCity;
                this.metrics = metrics;
            }

            public void Commit(Metro.App.StationWorldView world, Metro.App.StationLocalViewCommit commit) {
                committed = true;

                // 1. Retire ONLY affected road records from StationWorldView (picker + visibility).
                var retiredRoadIds = new HashSet<string>(StringComparer.Ordinal);
                var retiredViewDatas = new List<StationRoadView.ComponentViewData>(retiredComponents.Count);
                for (int i = 0; i < retiredComponents.Count; i++) {
                    var oldComp = retiredComponents[i];
                    if (oldComp.ViewData != null) retiredViewDatas.Add(oldComp.ViewData);
                    for (int r = 0; r < oldComp.Records.Length; r++) {
                        retiredRoadIds.Add(oldComp.Records[r].Id);
                        state.RoadIdToComponent.Remove(oldComp.Records[r].Id);
                    }
                    state.Components.Remove(oldComp);
                }
                if (retiredRoadIds.Count > 0) {
                    world.RetireRecordsWhere(
                        r => string.Equals(r.Role, renderer.Role, StringComparison.Ordinal) &&
                             retiredRoadIds.Contains(r.ModuleId),
                        commit,
                        retireViewObjects: false);
                }

                // 2. Retire ONLY affected road GameObjects, Meshes, and Vehicle pools.
                for (int i = 0; i < retiredComponents.Count; i++) {
                    var oldComp = retiredComponents[i];
                    if (oldComp.ViewData != null) {
                        foreach (var go in oldComp.ViewData.RoadRoots.Values) {
                            if (go != null) commit.RetiredViews.Add(go);
                        }
                        for (int m = 0; m < oldComp.ViewData.OwnedMeshes.Count; m++) {
                            if (oldComp.ViewData.OwnedMeshes[m] != null) {
                                commit.RetiredMeshes.Add(oldComp.ViewData.OwnedMeshes[m]);
                            }
                        }
                        oldComp.ViewData.OwnedMeshes.Clear();
                    }
                    state.Vehicles?.RemoveComponentPool(oldComp.Serial, world, commit);
                }

                // 3. Install newly staged Vehicle host if transitioning 0 -> N roads.
                if (newlyStagedVehicles != null && state.Vehicles == null) {
                    newlyStagedVehicles.transform.SetParent(state.ContentRoot.transform, false);
                    newlyStagedVehicles.gameObject.SetActive(true);
                    newlyStagedVehicles.BindWorld(world);
                    state.Vehicles = newlyStagedVehicles;
                }

                // 4. Atomically swap affected components into persistent StationRoadView.
                var addedViewDatas = new List<StationRoadView.ComponentViewData>(stagedComponents.Count);
                for (int i = 0; i < stagedComponents.Count; i++) {
                    var newComp = stagedComponents[i];
                    addedViewDatas.Add(newComp.ViewData);
                    state.Components.Add(newComp);
                    for (int r = 0; r < newComp.Records.Length; r++) {
                        state.RoadIdToComponent[newComp.Records[r].Id] = newComp;
                    }
                }
                state.View.CommitComponentSwap(retiredViewDatas, addedViewDatas, nextRecords);

                // 5. Register ONLY newly built/replaced road GameObjects in StationWorldView.
                for (int i = 0; i < stagedComponents.Count; i++) {
                    var newComp = stagedComponents[i];
                    for (int r = 0; r < newComp.Records.Length; r++) {
                        var record = newComp.Records[r];
                        if (!newComp.ViewData.RoadRoots.TryGetValue(record.Id, out var go) || go == null) continue;
                        go.SetActive(true);
                        var box = StationFootprints.RoadClearance(record, 0.0, 1.07);
                        int level = (int)Math.Round(record.Z);
                        world.AddLocalRecord(new Metro.App.StationViewRecord {
                            Role = renderer.Role,
                            ModuleId = record.Id,
                            Part = "",
                            View = go,
                            Bounds = box,
                            HasBounds = true,
                            LevelMin = level,
                            LevelMax = level,
                        }, commit);
                    }
                }

                if (stagedContainer != null) {
                    if (Application.isPlaying) UnityEngine.Object.Destroy(stagedContainer);
                    else UnityEngine.Object.DestroyImmediate(stagedContainer);
                }

                state.NextComponentSerial = Math.Max(state.NextComponentSerial, nextSerialCursor);
                state.Records = nextRecords;
                state.LevelBase = levelBase;
                state.Traffic = state.Components.Count > 0 ? state.Components[0].Traffic : null;
                state.Vehicles?.SetPrimaryTraffic(state.Traffic);
                state.Vehicles?.SetCityStyle(nextCity);

                // 6. Sync signals and traffic ONLY for newly installed components at the current clock;
                //    untouched components retain their live views, vehicles and traffic clocks verbatim.
                if (!double.IsNaN(state.SampledTime)) {
                    for (int i = 0; i < stagedComponents.Count; i++) {
                        var newComp = stagedComponents[i];
                        state.View.SetComponentSimTime(newComp.ViewData, state.SampledTime);
                        if (newComp.Traffic != null) {
                            newComp.Traffic.Advance(state.SampledTime);
                            state.Vehicles?.RenderComponentForWorld(newComp.Serial, newComp.Traffic,
                                newComp.VehicleIdOffset, state.SampledTime, world);
                        }
                    }
                    state.Vehicles?.RefreshWorldCounts();
                }

                renderer.RecordDeltaMetrics(metrics);
            }

            public void Dispose() {
                if (committed) return;
                for (int i = 0; i < stagedComponents.Count; i++) {
                    var vd = stagedComponents[i].ViewData;
                    if (vd == null) continue;
                    for (int m = 0; m < vd.OwnedMeshes.Count; m++) {
                        var mesh = vd.OwnedMeshes[m];
                        if (!mesh) continue;
                        if (Application.isPlaying) UnityEngine.Object.Destroy(mesh);
                        else UnityEngine.Object.DestroyImmediate(mesh);
                    }
                    vd.OwnedMeshes.Clear();
                }
                if (stagedContainer != null) {
                    if (Application.isPlaying) UnityEngine.Object.Destroy(stagedContainer);
                    else UnityEngine.Object.DestroyImmediate(stagedContainer);
                }
            }
        }

        void RecordDeltaMetrics(StationRoadDeltaMetrics metrics) {
            LastDelta = metrics;
            if (metrics.UsedIncremental) LocalDeltaCommits++;
            else FullBuilds++;
            TotalRebuiltComponents += metrics.RebuiltComponents;
            TotalRetainedComponents += metrics.RetainedComponents;
            TotalRebuiltRoads += metrics.RebuiltRoads;
            TotalRetainedRoads += metrics.RetainedRoads;
            TotalRebuiltTrafficNetworks += metrics.RebuiltTrafficNetworks;
            TotalRetainedTrafficNetworks += metrics.RetainedTrafficNetworks;
            StationEditTrace.AddRoadDelta(metrics.RebuiltComponents, metrics.RetainedComponents,
                metrics.RebuiltRoads, metrics.RetainedRoads);
        }

        /// <summary>
        /// Per-world render state. The host snapshots one renderer instance into
        /// every staged world, so state must belong to the world: a previous
        /// world's Release must not clear the candidate the host is about to commit.
        /// </summary>
        sealed class State {
            public Metro.App.StationWorldView World;
            public Transform RoleRoot;
            public GameObject ContentRoot;
            public Shader Shader;
            public Metro.View.RuntimeCatalogue Catalogue;
            public StationRoadView View;
            public RoadVehicleViews Vehicles;
            public StationRoadTraffic Traffic;
            public readonly List<RoadComponentState> Components = new List<RoadComponentState>();
            public readonly Dictionary<string, RoadComponentState> RoadIdToComponent =
                new Dictionary<string, RoadComponentState>(StringComparer.Ordinal);
            public int NextComponentSerial;
            public StationRoadRecord[] Records = System.Array.Empty<StationRoadRecord>();
            public int Serial;
            /// <summary>The committed document the storey bands are measured against.</summary>
            public int LevelBase;
            /// <summary>The last station-clock sample the traffic poses were rendered at.</summary>
            public double SampledTime = double.NaN;
        }

        readonly Dictionary<Metro.App.StationWorldView, State> states =
            new Dictionary<Metro.App.StationWorldView, State>();
        State newest;
        int serial;

        State ActiveState() {
            foreach (var pair in states) {
                if (pair.Key != null && !pair.Key.IsDisposed && pair.Key.IsActivated) return pair.Value;
            }
            return newest;
        }

        public string Role => "roads";
        public StationRoadView View => ActiveState()?.View;
        public RoadVehicleViews Vehicles => ActiveState()?.Vehicles;
        public StationRoadTraffic Traffic => ActiveState()?.Traffic;
        public StationRoadRecord[] Records => ActiveState()?.Records ?? System.Array.Empty<StationRoadRecord>();

        /// <summary>The renderer of the active built world; feature handlers use it for ghosts.</summary>
        public static StationRoadRenderer Current { get; private set; }

        public void Build(Metro.App.StationViewBuildContext context) {
            var records = new List<StationRoadRecord>();
            foreach (var module in context.Document.Modules) {
                if (module == null || module.Type != "road") continue;
                records.Add(StationRoadRecord.FromFacts(module.Facts));
            }
            var root = context.RoleRoot(Role);
            Shader shader = StationFinishLibrary.FindShader() ?? context.Shader ?? Shader.Find("Universal Render Pipeline/Lit");
            var contentGo = new GameObject("roads-content");
            contentGo.transform.SetParent(root, false);

            var state = new State {
                World = context.World,
                RoleRoot = root,
                ContentRoot = contentGo,
                Shader = shader,
                Catalogue = context.Catalogue,
                Records = records.ToArray(),
                Serial = ++serial,
                LevelBase = context.Document != null ? context.Document.LevelBase : 0,
            };

            state.View = StationRoadView.CreateEmpty(contentGo.transform, shader, null, context.Catalogue);
            state.View.AllContextModules = context.Document?.Modules;
            var groups = StationRoadComponents.Partition(records);
            var allModuleIds = CollectAllModuleIds(context.Document);
            int seed = unchecked((int)(context.Document != null ? context.Document.Seed : 0));
            var builtViewDatas = new List<StationRoadView.ComponentViewData>(groups.Count);
            int totalJunctions = 0;

            for (int g = 0; g < groups.Count; g++) {
                int compSerial = ++state.NextComponentSerial;
                var subGraph = StationRoadDocument.Read(groups[g], allModuleIds);
                var subNet = StationRoadLayout.Network(subGraph);
                var viewData = state.View.StageComponent(contentGo.transform, compSerial, subGraph, subNet);
                for (int d = 0; d < viewData.Diagnostics.Count; d++) {
                    var diag = viewData.Diagnostics[d];
                    context.ReportUnresolved(diag.Code, "road", diag.ModuleId, diag.Detail);
                }
                var compRecords = groups[g].ToArray();
                var compTraffic = new StationRoadTraffic(StationRoadLayout.TrafficNetwork(subNet), seed);
                var compState = new RoadComponentState {
                    Serial = compSerial,
                    VehicleIdOffset = compSerial * 100000,
                    Records = compRecords,
                    Bounds = StationRoadComponents.Bounds2D.OfRecords(compRecords),
                    SubGraph = subGraph,
                    SubNetwork = subNet,
                    ViewData = viewData,
                    Traffic = compTraffic,
                };
                state.Components.Add(compState);
                builtViewDatas.Add(viewData);
                totalJunctions += subNet.Junctions.Count;
                for (int r = 0; r < compRecords.Length; r++) {
                    state.RoadIdToComponent[compRecords[r].Id] = compState;
                }
            }
            state.View.CommitComponentSwap(null, builtViewDatas, records);

            for (int i = 0; i < state.Records.Length; i++) {
                var record = state.Records[i];
                if (!state.View.TryGetRoadRoot(record.Id, out var viewGo) || viewGo == null) continue;
                var box = StationFootprints.RoadClearance(record, 0.0, 1.07);
                int level = (int)Math.Round(record.Z);
                context.World.RegisterModule(Role, record.Id, viewGo, "", box, level, level);
            }

            if (records.Count > 0) {
                var vehiclesGo = new GameObject("roads-vehicles");
                vehiclesGo.transform.SetParent(contentGo.transform, false);
                state.Vehicles = RoadVehicleViews.BuildMultiComponent(vehiclesGo.transform, shader, false, context.Catalogue,
                    (code, detail) => context.ReportUnresolved(code, "renderer", Role, detail));
                state.Traffic = state.Components.Count > 0 ? state.Components[0].Traffic : null;
                state.Vehicles.SetPrimaryTraffic(state.Traffic);
                state.Vehicles.SetCityStyle(context.Document?.City);
                state.Vehicles.BindWorld(context.World);
            }

            RecordDeltaMetrics(new StationRoadDeltaMetrics {
                UsedIncremental = false,
                RebuiltComponents = state.Components.Count,
                RetainedComponents = 0,
                RetiredComponents = 0,
                RebuiltRoads = records.Count,
                RetainedRoads = 0,
                RetiredRoads = 0,
                RebuiltJunctions = totalJunctions,
                RetainedJunctions = 0,
                RebuiltTrafficNetworks = state.Components.Count,
                RetainedTrafficNetworks = 0,
                RebuiltVehiclePools = state.Components.Count,
                RetainedVehiclePools = 0,
            });

            states[context.World] = state;
            newest = state;
            Current = this;
        }

        /// <summary>
        /// Host hook: one station-clock sample. Signal lenses and ambient vehicle
        /// poses follow the same authoritative time across every active road component;
        /// the caller owns the clock.
        /// </summary>
        public void Update(double simTimeSeconds) {
            var state = ActiveState();
            if (state == null) return;
            if (state.View != null) state.View.SetSimTime(simTimeSeconds);
            if (state.Components.Count == 0) return;
            if (!double.IsNaN(state.SampledTime) && Math.Abs(simTimeSeconds - state.SampledTime) <= 1e-9) return;
            for (int i = 0; i < state.Components.Count; i++) {
                var comp = state.Components[i];
                if (comp.Traffic == null) continue;
                comp.Traffic.Advance(simTimeSeconds);
                if (state.Vehicles != null) {
                    state.Vehicles.RenderComponentForWorld(comp.Serial, comp.Traffic, comp.VehicleIdOffset,
                        simTimeSeconds, state.World);
                }
            }
            state.Vehicles?.RefreshWorldCounts();
            state.SampledTime = simTimeSeconds;
        }

        /// <summary>Cheap change fingerprint for raw-JSON state caching on StationGameHost.</summary>
        internal (object stateRef, object recordsRef, double sampledTime, int visible, int sampled, int drawn, int segments, int simCars) StateFingerprint() {
            var state = ActiveState();
            if (state == null) return (null, null, double.NaN, 0, 0, 0, 0, 0);
            int totalSimCars = 0;
            for (int i = 0; i < state.Components.Count; i++) {
                if (state.Components[i].Traffic != null) totalSimCars += state.Components[i].Traffic.Cars.Count;
            }
            return (
                state,
                state.Records,
                state.SampledTime,
                state.Vehicles != null ? state.Vehicles.VisibleVehicles : 0,
                state.Vehicles != null ? state.Vehicles.SampledVehicles : 0,
                state.View != null ? state.View.Roads : 0,
                state.View != null ? state.View.Segments : 0,
                totalSimCars);
        }

        /// <summary>
        /// The cheap `payload.roads` summary: committed road records with their saved
        /// endpoints, drawn geometry counts, ambient vehicle counts by kind and the
        /// exact station-clock sample the poses were rendered at. All numbers come
        /// from the built world; nothing is recomputed or invented here.
        /// </summary>
        public JObject SnapshotState() {
            var state = ActiveState();
            if (state == null) return null;
            var view = state.View;
            var vehicles = state.Vehicles;
            var endpoints = new JArray();
            foreach (var record in state.Records) {
                if (!record.HasFrom && !record.HasTo) continue;
                var row = new JObject { ["id"] = record.Id };
                if (record.HasFrom) row["from"] = new JArray(record.From.X, record.From.Y);
                if (record.HasTo) row["to"] = new JArray(record.To.X, record.To.Y);
                endpoints.Add(row);
            }
            int totalSimCars = 0;
            for (int i = 0; i < state.Components.Count; i++) {
                if (state.Components[i].Traffic != null) totalSimCars += state.Components[i].Traffic.Cars.Count;
            }
            return new JObject {
                ["records"] = state.Records.Length,
                ["segments"] = view != null ? view.Segments : 0,
                ["drawn"] = view != null ? view.Roads : 0,
                ["signals"] = view != null ? view.SignalsBuilt : 0,
                ["endpoints"] = endpoints,
                ["simTime"] = double.IsNaN(state.SampledTime) ? JValue.CreateNull() : new JValue(state.SampledTime),
                ["simCars"] = totalSimCars,
                ["vehicles"] = new JObject {
                    ["visible"] = vehicles != null ? vehicles.VisibleVehicles : 0,
                    ["sampled"] = vehicles != null ? vehicles.SampledVehicles : 0,
                    ["filtered"] = vehicles != null ? vehicles.FilteredVehicles : 0,
                    ["cars"] = vehicles != null ? vehicles.Cars : 0,
                    ["buses"] = vehicles != null ? vehicles.Buses : 0,
                    ["scooters"] = vehicles != null ? vehicles.Scooters : 0,
                    ["bikes"] = vehicles != null ? vehicles.Bicycles : 0,
                    ["mopeds"] = vehicles != null ? vehicles.Mopeds : 0,
                    // Riders are ambient road traffic; station crowd actors are counted
                    // by `payload.crowd` and never included here.
                    ["riders"] = vehicles != null ? vehicles.Riders : 0,
                    ["prefab"] = vehicles != null ? vehicles.PrefabVehicleViews : 0,
                    ["fallback"] = vehicles != null ? vehicles.FallbackVehicleViews : 0,
                },
            };
        }

        public void ShowPreview(RoadEditPreview preview, IReadOnlyList<StationParkingLot.ParkingRoadNode> parkingNodes = null) {
            var view = ActiveState()?.View;
            if (view != null) view.ShowPreview(preview, parkingNodes);
        }
        public void ClearPreview() {
            var view = ActiveState()?.View;
            if (view != null) view.ClearPreview();
        }

        public void Release() {
            // The host calls Release on the world being replaced after the candidate
            // has already built. Drop only disposed worlds and keep the live state.
            var dead = new List<Metro.App.StationWorldView>();
            foreach (var pair in states) if (pair.Key == null || pair.Key.IsDisposed) dead.Add(pair.Key);
            foreach (var world in dead) states.Remove(world);
            State next = null;
            foreach (var state in states.Values) if (next == null || state.Serial > next.Serial) next = state;
            newest = next;
            if (newest == null) Current = null;
        }
    }

    /// <summary>Process-wide registration of packet G's renderer and command handler.</summary>
    public static class StationRoadFeature {
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Register() {
            Metro.App.StationRenderers.Add(new StationRoadRenderer());
            Metro.App.StationCommandHandlers.Add(new StationRoadCommandHandler());
        }

        /// <summary>
        /// Register `payload.roads` with the scene host after it exists. This is the
        /// same self-service shape packet D uses for `camera`/`view`
        /// (<c>host.RegisterStateContributor</c>); the host merges every contributor
        /// into each `state`/commit reply, so the browser verifier can report road
        /// geometry and traffic separately from road editing.
        /// </summary>
        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void InstallState() => AttachState(UnityEngine.Object.FindAnyObjectByType<Metro.App.StationGameHost>());

        /// <summary>Test/entry point: bind the roads payload to one host.</summary>
        public static StationRoadStateContributor AttachState(Metro.App.StationGameHost host) {
            if (!host) return null;
            var contributor = new StationRoadStateContributor();
            host.RegisterStateContributor(contributor);
            return contributor;
        }
    }

    /// <summary>
    /// `payload.roads` for every `state` and commit reply: authored road records and
    /// their saved endpoints, drawn segment/rectangle counts, vehicle counts by kind
    /// and the station-clock time the poses were sampled at. Reading
    /// <see cref="StationRoadRenderer.Current"/> keeps the payload tied to the world
    /// the host committed rather than to a stale staged build.
    /// </summary>
    public sealed class StationRoadStateContributor : Metro.App.IStationStateContributor {
        readonly StationRoadRenderer renderer;

        public StationRoadStateContributor(StationRoadRenderer renderer = null) {
            this.renderer = renderer;
        }

        public string Key => "roads";

        public JObject BuildPayload(StationDocument document, StationIndex index) {
            var target = renderer != null ? renderer : StationRoadRenderer.Current;
            return target != null ? target.SnapshotState() : null;
        }
    }

    /// <summary>
    /// The <c>road.*</c> command handler. It is the transport adapter over
    /// <see cref="StationRoadEdits"/>: the pure layer computes previews and
    /// revision-checked transactions, this handler owns the bridge payloads and
    /// commits a road transaction by re-entering the host's normal load transaction
    /// with the edited save text (the only public document-replacement path today).
    ///
    /// Payload shapes are documented on <see cref="RoadEditRequest"/>. Responses:
    /// <code>
    /// road.preview ack: { valid, code, candidate:{id,x,y,z,w,d,rot,cfg}, length, lanes, laneWidth }
    /// road.commit  ack: { kind, record, moduleIds:[...] }   (host revision increments once)
    /// road.undo    ack: { kind:"road.undo", moduleIds:[...] }
    /// road.cancel  ack: {}
    /// </code>
    /// A commit is rejected with <c>revision-mismatch</c>, <c>road-ground</c>,
    /// <c>road-width</c>, <c>road-nodes-distinct</c>, <c>track</c>,
    /// <c>occupied</c>, <c>nothing-to-undo</c> or <c>no-session</c>.
    /// </summary>
    public sealed class StationRoadCommandHandler : Metro.App.IStationCommandHandler {
        readonly Func<StationDocument> documentProvider;
        readonly Func<int> revisionProvider;
        readonly List<(string Station, List<StationRoadRecord> Roads)> undo =
            new List<(string, List<StationRoadRecord>)>();

        public StationRoadCommandHandler() { }

        /// <summary>Test seam: supply the document/revision without a scene host.</summary>
        public StationRoadCommandHandler(Func<StationDocument> document, Func<int> revision = null) {
            documentProvider = document;
            revisionProvider = revision;
        }

        public string Capability => "road";

        public bool Handles(string type) =>
            type == "road.preview" || type == "road.commit" || type == "road.undo" || type == "road.cancel";

        public bool TryHandle(Metro.App.StationCommand command, JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            var host = documentProvider == null ? UnityEngine.Object.FindAnyObjectByType<StationGameHost>() : null;
            var document = documentProvider != null ? documentProvider() : host?.Document;
            if (document == null) {
                rejectCode = "no-session";
                rejectReason = "No committed station document.";
                return false;
            }
            int revision = revisionProvider != null ? revisionProvider() : host != null ? host.CurrentRevision : 0;
            payload ??= new JObject();
            switch (command.Type) {
                case "road.cancel":
                    StationRoadRenderer.Current?.ClearPreview();
                    return true;
                case "road.preview":
                    return Preview(command, document, payload, out rejectCode, out rejectReason);
                case "road.commit":
                    return Commit(command, document, revision, host, payload, out rejectCode, out rejectReason);
                case "road.undo":
                    return Undo(command, document, revision, host, payload, out rejectCode, out rejectReason);
                default:
                    return false;
            }
        }

        bool Preview(Metro.App.StationCommand command, StationDocument document, JObject payload,
            out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            var request = ReadRequest(command);
            if (request == null) { rejectCode = "parse-failed"; rejectReason = "road.preview needs a JSON payload."; return false; }
            request.expectedRevision = -1;
            var graph = Graph(document);
            var preview = StationRoadEdits.Preview(graph, request, new DocumentSurfaceContext(document));
            StationRoadRenderer.Current?.ShowPreview(preview);
            payload["valid"] = preview.Valid;
            payload["code"] = preview.Code;
            payload["length"] = preview.Length;
            payload["lanes"] = preview.Lanes;
            payload["laneWidth"] = preview.LaneWidth;
            payload["fromNode"] = preview.FromNode?.Id ?? "";
            payload["toNode"] = preview.ToNode?.Id ?? "";
            payload["candidate"] = preview.Candidate != null ? RoadJson(preview.Candidate) : JValue.CreateNull();
            return true;
        }

        bool Commit(Metro.App.StationCommand command, StationDocument document, int revision, StationGameHost host,
            JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            if (!command.ExpectedRevision.HasValue) {
                rejectCode = "revision-required";
                rejectReason = "road.commit needs the envelope expectedRevision.";
                return false;
            }
            var request = ReadRequest(command);
            if (request == null) { rejectCode = "parse-failed"; rejectReason = "road.commit needs a JSON payload."; return false; }
            request.expectedRevision = command.ExpectedRevision.Value;
            var graph = Graph(document);
            var commit = StationRoadEdits.Commit(graph, request, revision, document.Modules.Count,
                document.Modules.Select(module => module.Id), new DocumentSurfaceContext(document));
            if (!commit.Accepted) {
                rejectCode = string.IsNullOrEmpty(commit.Code) ? "road-refused" : commit.Code;
                rejectReason = string.IsNullOrEmpty(commit.Message) ? rejectCode : commit.Message;
                return false;
            }
            if (!Apply(host, commit, out var reason)) {
                rejectCode = "road-commit-failed";
                rejectReason = reason;
                return false;
            }
            undo.Add((StationKey(document), commit.Previous));
            StationRoadRenderer.Current?.ClearPreview();
            payload["kind"] = commit.Kind;
            payload["record"] = string.IsNullOrEmpty(commit.SourceId) ? commit.Record?.Id ?? "" : commit.SourceId;
            var ids = new JArray();
            foreach (var module in commit.Next) ids.Add(module.Id);
            payload["moduleIds"] = ids;
            return true;
        }

        bool Undo(Metro.App.StationCommand command, StationDocument document, int revision, StationGameHost host,
            JObject payload, out string rejectCode, out string rejectReason) {
            rejectCode = "";
            rejectReason = "";
            if (!command.ExpectedRevision.HasValue) {
                rejectCode = "revision-required";
                rejectReason = "road.undo needs the envelope expectedRevision.";
                return false;
            }
            if (undo.Count == 0) { rejectCode = "nothing-to-undo"; rejectReason = "No road edit to undo."; return false; }
            var entry = undo[undo.Count - 1];
            if (!string.Equals(entry.Station, StationKey(document), StringComparison.Ordinal)) {
                undo.Clear();
                rejectCode = "stale-undo";
                rejectReason = "The road edit belongs to a different station document.";
                return false;
            }
            var snapshot = entry.Roads;
            var commit = StationRoadEdits.Undo(snapshot, command.ExpectedRevision ?? -1, revision);
            if (!commit.Accepted) {
                rejectCode = commit.Code;
                rejectReason = commit.Message;
                return false;
            }
            if (!Apply(host, commit, out var reason)) {
                rejectCode = "road-undo-failed";
                rejectReason = reason;
                return false;
            }
            undo.RemoveAt(undo.Count - 1);
            payload["kind"] = commit.Kind;
            var ids = new JArray();
            foreach (var module in commit.Next) ids.Add(module.Id);
            payload["moduleIds"] = ids;
            return true;
        }

        static RoadEditRequest ReadRequest(Metro.App.StationCommand command) {
            if (command.Payload == null) return null;
            try { return command.Payload.ToObject<RoadEditRequest>(); } catch (JsonException) { return null; }
        }

        static string StationKey(StationDocument document) =>
            document.Source.Hash + "|" +
            document.Seed.ToString(System.Globalization.CultureInfo.InvariantCulture) + "|" + document.Name;

        static RoadGraph Graph(StationDocument document) {
            var records = new List<StationRoadRecord>();
            foreach (var module in document.Modules)
                if (module != null && module.Type == "road") records.Add(StationRoadRecord.FromFacts(module.Facts));
            return StationRoadDocument.Read(records, document.Modules.Select(module => module.Id));
        }

        /// <summary>
        /// Replace the road records in the host's own save text and re-enter the
        /// ordinary install transaction. Non-road modules, order and every raw field
        /// stay untouched; a rejection leaves the previous world and revision in place.
        /// </summary>
        static bool Apply(StationGameHost host, RoadEditCommit commit, out string reason) {
            reason = "";
            if (host == null || host.Coordinator == null) { reason = "No station host is loaded."; return false; }
            var local = host.TryApplyLocalRoads(commit.Next, host.CurrentSourceId, out _);
            if (local != null) {
                if (local.Accepted) return true;
                reason = local.Rejection != null
                    ? local.Rejection.Code + ": " + local.Rejection.Reason
                    : "The station rejected the road edit.";
                return false;
            }
            JObject root;
            try { root = JObject.Parse(host.Coordinator.Save(DateTimeOffset.UtcNow)); }
            catch (Exception error) { reason = "Could not read the committed save: " + error.Message; return false; }
            if (!(root["static"] is JObject station) || !(station["modules"] is JArray modules)) {
                reason = "Committed save has no static.modules array.";
                return false;
            }
            var next = new Queue<StationRoadRecord>(commit.Next);
            var rebuilt = new JArray();
            foreach (var token in modules) {
                if ((string)token["type"] != "road") { rebuilt.Add(token.DeepClone()); continue; }
                if (next.Count == 0) continue;
                rebuilt.Add(RoadJson(next.Dequeue()));
            }
            while (next.Count > 0) rebuilt.Add(RoadJson(next.Dequeue()));
            station["modules"] = rebuilt;
            var result = host.ApplyDocumentEdit(root.ToString(Formatting.None), host.CurrentSourceId);
            if (result.Accepted) return true;
            reason = result.Rejection != null
                ? result.Rejection.Code + ": " + result.Rejection.Reason
                : "The station rejected the road edit.";
            return false;
        }

        static JObject RoadJson(StationRoadRecord record) => Metro.Persistence.StationRoadWrites.ToSaveRecord(record);

        /// <summary>Placement facts from A's committed document/index (derived, read-only).</summary>
        sealed class DocumentSurfaceContext : IRoadSurfaceContext {
            readonly StationDocument document;
            public DocumentSurfaceContext(StationDocument document) { this.document = document; }

            public bool IsSolid(int x, int y, double z) => Cell(x, y, z, out var solid, out _) && solid;

            public bool IsExitFloor(int x, int y, double z) => false; // exit head-house floors are A's footprint facts

            public bool IsGroundHole(int x, int y, double z) => z == 0 && Cell(x, y, z, out var solid, out _) && !solid;

            public bool IsTrack(int x, int y, double z) => Cell(x, y, z, out _, out var finish) &&
                string.Equals(finish, "floor.track", StringComparison.Ordinal);

            public bool OverlapsModuleEnvelope(StationRoadRecord candidate) => false; // module envelopes are A's footprints

            bool Cell(int x, int y, double z, out bool solid, out string finish) {
                solid = false;
                finish = "";
                if (z != Math.Floor(z)) return false;
                foreach (var cell in document.Cells) {
                    if (cell.X != x || cell.Y != y || cell.Z != (int)z) continue;
                    solid = cell.IsSolid;
                    cell.Finish.TryGetValue("top", out finish);
                    return true;
                }
                return false;
            }
        }
    }
}

