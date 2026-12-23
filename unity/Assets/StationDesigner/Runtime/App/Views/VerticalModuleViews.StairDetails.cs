using Metro.Build;
using Metro.View;
using UnityEngine;

namespace Metro.App.Views {
    public static partial class VerticalModuleViews {
        static void AddStairFlightDetails(BuildContext context, VerticalModuleView view, Transform frame,
            StairFlightSpec spec, int liftSign, bool hasBakedFinish = false) {
            float inner = (float)StationRunGeometry.StairTreadTrim(spec.Run);
            float run = spec.Run - 2f * inner;
            if (run < .2f || spec.Rise < 1e-3f) return;

            float half = spec.TreadWidth * .5f;
            if (liftSign != 0 && !(liftSign > 0 ? spec.OpenLeft : spec.OpenRight))
                AddFoldedStairLift(context, view, frame, new Vector3(inner - .4f, liftSign * (half - .045f), 0f), liftSign);
            if (hasBakedFinish) return;

            float yLo = spec.JoinRight ? -.5f : -half;
            float yHi = spec.JoinLeft ? .5f : half;
            float center = (yLo + yHi) * .5f;
            float going = run / spec.Steps;
            float stepRise = spec.Rise / spec.Steps;
            var grout = new PartMesh(Vector3.zero);
            var grooves = new PartMesh(Vector3.zero);
            var stickers = new PartMesh(Vector3.zero);
            var edgeStrips = new PartMesh(Vector3.zero);
            const float tile = .58f;
            for (int i = 0; i < spec.Steps; i++) {
                float x = inner + i * going;
                float z = (i + 1) * stepRise;
                float front = x - .026f;
                float tread = z + .001f;
                float start = center - Mathf.Ceil((center - yLo) / tile) * tile + (i % 2) * tile * .5f;
                for (float y = start; y < yHi - .045f; y += tile) {
                    if (y <= yLo + .045f) continue;
                    TreadQuad(grout, x, y - .003f, x + going, y + .003f, tread);
                    grout.QuadDoc(new Vector3(front, y + .003f, z - stepRise), new Vector3(front, y - .003f, z - stepRise),
                        new Vector3(front, y - .003f, z), new Vector3(front, y + .003f, z), Vector3.left);
                }
                for (int j = 0; j < 2; j++) {
                    float a = x + going * (.15f + .08f * j);
                    TreadQuad(grooves, a, yLo + .018f, a + .004f, yHi - .018f, tread + .001f);
                }
                if (i % 5 == 1) {
                    float h = Mathf.Min(.08f, stepRise * .52f);
                    float b = z - (stepRise + h) * .5f;
                    float p = front - .001f;
                    var peak = new Vector3(p, center, b + h);
                    var notch = new Vector3(p, center, b + h * .48f);
                    stickers.QuadDoc(peak, new Vector3(p, center + .057f, b + h * .55f),
                        new Vector3(p, center + .057f, b), notch, Vector3.left);
                    stickers.QuadDoc(new Vector3(p, center - .057f, b + h * .55f), peak, notch,
                        new Vector3(p, center - .057f, b), Vector3.left);
                }
                if (i == 0 || i == spec.Steps - 1)
                    TreadQuad(edgeStrips, x + .006f, yLo, x + .021f, yHi, tread);
            }
            if (grout.VertexCount > 0) view.Meshes.Add(grout.Build(frame, context.Material(PaletteDark), "stair-tile-joints"));
            view.Meshes.Add(grooves.Build(frame, context.Material(PaletteDark), "stair-anti-slip-grooves"));
            view.Meshes.Add(stickers.Build(frame, context.Material(PaletteGreen), "stair-chevron-stickers"));
            view.Meshes.Add(edgeStrips.Build(frame, context.Material(PaletteSteel), "stair-landing-edge-strips"));

        }

        static void TreadQuad(PartMesh mesh, float x0, float y0, float x1, float y1, float z) =>
            mesh.QuadDoc(new Vector3(x0, y0, z), new Vector3(x1, y0, z),
                new Vector3(x1, y1, z), new Vector3(x0, y1, z), Vector3.forward);

        static void AddLandingTileJoints(PartMesh mesh, float x0, float y0, float x1, float y1, float top) {
            for (float x = x0 + .58f; x < x1 - .12f; x += .58f)
                TreadQuad(mesh, x, y0, x + .006f, y1, top + .001f);
            for (float y = y0 + .58f; y < y1 - .12f; y += .58f)
                TreadQuad(mesh, x0, y, x1, y + .006f, top + .001f);
        }

        static void AddStairWallRail(BuildContext context, VerticalModuleView view, Transform parent, Vector3 origin,
            float yaw, float run, float rise, float wallY, float sign) {
            var rail = new PartMesh(Vector3.zero);
            var brackets = new PartMesh(Vector3.zero);
            float gripY = wallY - sign * .135f;
            int divisions = Mathf.Max(1, Mathf.CeilToInt(run / 1.55f));
            for (int row = 0; row < 2; row++) {
                float h = StairRailHeight - row * .27f;
                StairTube(rail, new Vector3(0f, gripY, h), new Vector3(run, gripY, h + rise), .026f);
                for (int i = 0; i <= divisions; i++) {
                    float u = .06f + (run - .12f) * i / divisions;
                    float z = h + rise * u / run - .065f;
                    StairTube(brackets, new Vector3(u, wallY - sign * .011f, z), new Vector3(u, wallY - sign * .004f, z), .043f);
                    StairTube(brackets, new Vector3(u, wallY, z), new Vector3(u, gripY, z), .014f);
                    StairTube(brackets, new Vector3(u, gripY, z), new Vector3(u, gripY, z + .065f), .014f);
                }
            }
            var mount = new GameObject("stair-wall-rail").transform;
            mount.SetParent(parent, false);
            mount.localPosition = StationCoordinates.Point(origin);
            mount.localRotation = Quaternion.Euler(0f, -yaw, 0f);
            var steel = context.Material(PaletteSteel);
            view.Meshes.Add(rail.Build(mount, steel, "wall-handrails"));
            view.Meshes.Add(brackets.Build(mount, steel, "wall-brackets"));
        }

        static void StairTube(PartMesh mesh, Vector3 from, Vector3 to, float radius, int sides = 20) {
            sides = Mathf.Max(4, ModelDetailTiers.Select(sides, Mathf.Max(6, sides / 2), Mathf.Max(4, sides / 4)));
            var axis = (to - from).normalized;
            var u = Vector3.Cross(axis, Mathf.Abs(axis.z) > .9f ? Vector3.right : Vector3.forward).normalized;
            var v = Vector3.Cross(axis, u);
            var prev = u * radius;
            for (int i = 1; i <= sides; i++) {
                float angle = i * 2f * Mathf.PI / sides;
                var next = radius * (Mathf.Cos(angle) * u + Mathf.Sin(angle) * v);
                mesh.SmoothQuadDoc(from + prev, from + next, to + next, to + prev, prev.normalized, next.normalized);
                mesh.TriDoc(from, from + prev, from + next, -axis);
                mesh.TriDoc(to, to + prev, to + next, axis);
                prev = next;
            }
        }

        static void AddFoldedStairLift(BuildContext context, VerticalModuleView view, Transform parent, Vector3 origin, int side) {
            var lift = new GameObject("stair-folded-lift").transform;
            lift.SetParent(parent, false);
            lift.localPosition = StationCoordinates.Point(origin);
            var steel = new PartMesh(Vector3.zero);
            var dark = new PartMesh(Vector3.zero);
            var warning = new PartMesh(Vector3.zero);
            var lamp = new PartMesh(Vector3.zero);
            var badge = new PartMesh(Vector3.zero);
            var symbol = new PartMesh(Vector3.zero);
            var upright = new PartMesh(Vector3.zero);
            var flat = Quaternion.identity;
            steel.ExtrudePolygonDoc(new[] {
                new Vector2(-.35f, .2f), new Vector2(-.27f, .1f), new Vector2(.28f, .1f), new Vector2(.35f, .19f),
                new Vector2(.35f, 1.12f), new Vector2(.27f, 1.19f), new Vector2(-.27f, 1.19f), new Vector2(-.35f, 1.11f)
            }, new Vector3(0f, -.08f, 0f), Vector3.right, Vector3.forward, Vector3.up, .16f);
            upright.Box(new Vector3(0f, -side * .098f, .57f), new Vector3(.60f, .038f, .79f), flat);
            dark.Box(new Vector3(0f, side * .075f, .09f), new Vector3(.79f, .078f, .082f), flat);
            dark.Box(new Vector3(0f, -side * .089f, .16f), new Vector3(.53f, .065f, .045f), flat);
            dark.Box(new Vector3(.22f, -side * .055f, 1.185f), new Vector3(.16f, .085f, .09f), flat);
            warning.Box(new Vector3(0f, -side * .119f, .956f), new Vector3(.54f, .008f, .026f), flat);
            lamp.Box(new Vector3(.23f, -side * .055f, 1.244f), new Vector3(.033f, .033f, .026f), flat);
            for (int i = 0; i < 4; i++)
                steel.Box(new Vector3(0f, -side * .121f, .31f + .08f * i), new Vector3(.55f, .012f, .026f), flat);
            badge.Box(new Vector3(0f, -side * .123f, .77f), new Vector3(.18f, .015f, .18f), flat);

            Vector3 Ink(float x, float z) => new Vector3(side * x, -side * .134f, z);
            StairTube(symbol, Ink(0f, .827f), new Vector3(0f, -side * .135f, .827f), .012f);
            StairTube(symbol, Ink(0f, .808f), Ink(.006f, .761f), .007f);
            StairTube(symbol, Ink(.006f, .761f), Ink(.042f, .761f), .007f);
            StairTube(symbol, Ink(.042f, .761f), Ink(.06f, .727f), .007f);
            var previous = Ink(-.039f, .772f);
            for (int i = 1; i <= 20; i++) {
                float a = (2.3f + 4.35f * i / 20f);
                var next = Ink(-.015f + .036f * Mathf.Cos(a), .745f + .036f * Mathf.Sin(a));
                StairTube(symbol, previous, next, .006f, 12);
                previous = next;
            }
            view.Meshes.Add(steel.Build(lift, context.Material(PaletteSteel), "lift-housing"));
            view.Meshes.Add(upright.Build(lift, context.Material(PaletteSteel), "stair-lift-upright-platform"));
            view.Meshes.Add(dark.Build(lift, context.Material(PaletteDark), "lift-guide-and-control"));
            view.Meshes.Add(warning.Build(lift, context.Material(PaletteWarm), "lift-edge-strip"));
            view.Meshes.Add(lamp.Build(lift, context.Material(PaletteRed), "lift-stop-button"));
            view.Meshes.Add(badge.Build(lift, context.Material(PaletteLine), "lift-accessibility-badge"));
            view.Meshes.Add(symbol.Build(lift, context.Material(PaletteLight), "lift-accessibility-symbol"));
        }

        /// <summary>
        /// Subtle recessed cladding panel seams and edge shadow-gap reveals on a stair
        /// flight's underside soffit (port of `stairFlightUndersideDetails` in `StairDetails.ts`).
        /// </summary>
        static void AddStairFlightUndersideDetails(BuildContext context, VerticalModuleView view, Transform frame,
            StairFlightSpec spec, float stairRun, float midX, float sLo, float sHi,
            float underside, float theta) {
            float sWide = sHi - sLo;
            float sMid = (sLo + sHi) * .5f;
            float cosT = Mathf.Cos(theta);
            float tanT = Mathf.Tan(theta);
            float slopeLen = Mathf.Sqrt(stairRun * stairRun + spec.Rise * spec.Rise);
            float soffitLen = slopeLen - StairSoffitThickness * tanT;
            float usableLen = Mathf.Max(.2f, soffitLen - .14f);
            float zFace = -StairSoffitThickness * .5f;

            var slopeRot = Quaternion.AngleAxis(-theta * Mathf.Rad2Deg, Vector3.up);
            var soffitOrigin = new Vector3(midX, sMid, underside + StairSoffitThickness / (2f * cosT));

            var seams = new PartMesh(Vector3.zero);
            void SeamBox(float dx, float dy, float dz, float x, float y, float z) =>
                seams.Box(soffitOrigin + slopeRot * new Vector3(x, y, z), new Vector3(dx, dy, dz), slopeRot);

            for (int side = -1; side <= 1; side += 2) {
                SeamBox(usableLen, .012f, .004f, 0f, side * (sWide * .5f - .014f), zFace - .002f);
            }
            if (sWide >= 1.25f) {
                SeamBox(usableLen, .010f, .004f, 0f, 0f, zFace - .002f);
            }

            int bays = Mathf.Max(2, Mathf.RoundToInt(usableLen / 1.6f));
            for (int i = 1; i < bays; i++) {
                float x = -usableLen * .5f + (usableLen * i) / bays;
                SeamBox(.010f, Mathf.Max(.04f, sWide - .03f), .004f, x, 0f, zFace - .002f);
            }

            if (seams.VertexCount > 0) view.Meshes.Add(seams.Build(frame, context.Material(PaletteDark), "stair-soffit-seams"));
        }

        /// <summary>Clone a promoted prefab mesh and project planar metric UVs from local vertices/normals.</summary>
        static Mesh CloneMeshWithMetricPlanarUVs(Mesh source) {
            var mesh = UnityEngine.Object.Instantiate(source);
            mesh.name = source.name + "-cladding-uv";
            var verts = mesh.vertices;
            var norms = mesh.normals;
            if (norms == null || norms.Length != verts.Length) {
                mesh.RecalculateNormals();
                norms = mesh.normals;
            }
            var uvs = new Vector2[verts.Length];
            for (int i = 0; i < verts.Length; i++) {
                var p = verts[i];
                var n = norms[i];
                float ax = Mathf.Abs(n.x), ay = Mathf.Abs(n.y), az = Mathf.Abs(n.z);
                if (ax >= ay && ax >= az) uvs[i] = new Vector2(p.z, p.y);
                else if (ay >= ax && ay >= az) uvs[i] = new Vector2(p.x, p.z);
                else uvs[i] = new Vector2(p.x, p.y);
            }
            mesh.uv = uvs;
            return mesh;
        }

        /// <summary>Subtle recessed soffit cladding panel seams under a stair turn landing.</summary>
        static void AddLandingUndersideDetails(PartMesh seams,
            float ax0, float ay0, float ax1, float ay1, float bottomZ) {
            float w = ax1 - ax0, d = ay1 - ay0;
            if (w < .25f || d < .25f) return;
            float mx = (ax0 + ax1) * .5f, my = (ay0 + ay1) * .5f;
            const float inset = .025f;
            var flat = Quaternion.identity;

            seams.Box(new Vector3(mx, ay0 + inset, bottomZ - .002f), new Vector3(w - inset * 2f, .010f, .004f), flat);
            seams.Box(new Vector3(mx, ay1 - inset, bottomZ - .002f), new Vector3(w - inset * 2f, .010f, .004f), flat);
            float innerD = Mathf.Max(.02f, d - inset * 2f);
            seams.Box(new Vector3(ax0 + inset, my, bottomZ - .002f), new Vector3(.010f, innerD, .004f), flat);
            seams.Box(new Vector3(ax1 - inset, my, bottomZ - .002f), new Vector3(.010f, innerD, .004f), flat);

            if (w >= d) {
                int bays = Mathf.Max(2, Mathf.RoundToInt(w / 1.15f));
                for (int i = 1; i < bays; i++) {
                    float x = ax0 + (w * i) / bays;
                    seams.Box(new Vector3(x, my, bottomZ - .002f), new Vector3(.010f, innerD, .004f), flat);
                }
            } else {
                int bays = Mathf.Max(2, Mathf.RoundToInt(d / 1.15f));
                for (int i = 1; i < bays; i++) {
                    float y = ay0 + (d * i) / bays;
                    seams.Box(new Vector3(mx, y, bottomZ - .002f), new Vector3(w - inset * 2f, .010f, .004f), flat);
                }
            }
        }
    }
}
