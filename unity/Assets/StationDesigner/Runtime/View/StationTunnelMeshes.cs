using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>Open circular tunnel liner and the fixtures also sold as individual decor.</summary>
    public sealed class StationTunnelMeshes {
        public const string CasingPart = "tunnel-casing";
        public readonly RailMeshBin Casing = new RailMeshBin();
        public readonly RailMeshBin Concrete = new RailMeshBin();
        public readonly RailMeshBin Walkway = new RailMeshBin();
        public readonly RailMeshBin Steel = new RailMeshBin();
        public readonly RailMeshBin Dark = new RailMeshBin();
        public readonly RailMeshBin Copper = new RailMeshBin();
        public readonly RailMeshBin Lamp = new RailMeshBin();
        public readonly RailMeshBin Warning = new RailMeshBin();
        public readonly List<Color> LiningColours = new List<Color>();

        const int Sectors = 48;
        const float Step = 2 * Mathf.PI / Sectors;
        const float LampDepth = .112f;
        // Keep the point source in the bore and soften the hotspot on the lining behind it.
        public const float LampSpillOffset = LampDepth + .36f;
        static Vector3 V(float x, float y, float z) => new Vector3(x, z, y);

        static Vector3 FixtureOrigin(string variant) => variant == "floor-conduit" ? Vector3.zero :
            V(0, -.5f, (float)StationTunnelRules.FixtureSize(variant).H / 2);

        public static Vector3 WallLampSpill => FixtureOrigin("wall-light") + Vector3.forward * LampSpillOffset;

        static float LiningLampAngle(float leftBore) => leftBore < StationTunnelRules.Radius ? 2.24f : Mathf.PI * .80f;
        static float LiningLampSpacing(float width) => Mathf.Min(5, width);
        static int LiningLampCount(float width, float spacing) => width > 0 ? Mathf.CeilToInt(width / spacing - .5f) : 0;

        public static IEnumerable<(Vector3 Origin, Vector3 Inward, Vector3 Up)> LiningLampMounts(
            float width, int depth, StationTunnelCasing? casing) {
            float leftBore = (casing?.Negative ?? (depth / 2f + StationTunnelRules.Shoulder(depth))) - .075f;
            float angle = LiningLampAngle(leftBore), sin = Mathf.Sin(angle), cos = Mathf.Cos(angle);
            float radius = StationTunnelRules.Radius - .022f;
            float spacing = LiningLampSpacing(width);
            int count = LiningLampCount(width, spacing);
            for (int i = 0; i < count; i++) {
                yield return (V(-.5f + (i + .5f) * spacing, (depth - 1) / 2f + radius * cos,
                    StationTunnelRules.Centre + radius * sin), V(0, -cos, -sin), V(0, sin, -cos));
            }
        }

        public static StationTunnelMeshes Fixture(string variant) {
            var parts = new StationTunnelMeshes();
            parts.AddFixture(variant, FixtureOrigin(variant), Vector3.forward, Vector3.up, 1);
            return parts;
        }

        void AddFixture(string variant, Vector3 origin, Vector3 forward, Vector3 up, float length) {
            Vector3 P(float x, float y, float z) => origin + Vector3.right * x + forward * y + up * z;
            void Box(RailMeshBin bin, float x, float y, float z, float w, float d, float h) =>
                bin.OrientedBox(P(x, y, z), Vector3.right * w, up * h, forward * d);
            void Pipe(RailMeshBin bin, float y, float z, float r) =>
                bin.Tube(P(-length / 2, y, z), P(length / 2, y, z), r, 8);
            switch (variant) {
                case "wall-light":
                    Box(Dark, 0, .025f, 0, .83f, .05f, .18f);
                    Box(Steel, 0, .071f, 0, .79f, .056f, .14f);
                    Box(Lamp, 0, LampDepth, 0, .68f, .033f, .10f);
                    foreach (float x in new[] { -.365f, .365f }) Box(Dark, x, .105f, 0, .054f, .046f, .15f);
                    break;
                case "cable-rack":
                    foreach (float z in new[] { -.115f, -.039f, .039f, .115f })
                        Pipe(z == -.039f ? Copper : Dark, .096f, z, .026f);
                    foreach (float x in new[] { -.36f, .36f }) {
                        Box(Steel, x * length, .044f, 0, .055f, .088f, .32f);
                        Box(Dark, x * length, .12f, 0, .035f, .033f, .30f);
                    }
                    break;
                case "floor-conduit":
                    Pipe(Dark, -.065f, .074f, .055f);
                    Pipe(Steel, .067f, .052f, .034f);
                    int saddles = Mathf.Max(2, Mathf.CeilToInt(length / 2));
                    for (int i = 0; i < saddles; i++) Box(Steel, ((i + .5f) / saddles - .5f) * length, 0, .015f, .075f, .27f, .03f);
                    break;
                default:
                    Box(Dark, 0, .065f, 0, .41f, .13f, .52f);
                    Box(Steel, 0, .129f, .012f, .365f, .055f, .46f);
                    Box(Warning, -.071f, .158f, .092f, .09f, .004f, .08f);
                    Box(Dark, .132f, .158f, -.015f, .04f, .004f, .08f);
                    break;
            }
        }

        public static StationTunnelMeshes Lining(float width, int depth, StationTunnelCasing? casing = null) {
            var parts = new StationTunnelMeshes();
            float cy = (depth - 1) / 2f, cx = (width - 1) / 2;
            float halfWidth = depth / 2f + StationTunnelRules.Shoulder(depth);
            float left = casing?.Negative ?? halfWidth, right = casing?.Positive ?? halfWidth;
            float leftBore = left - .075f, rightBore = right - .075f;
            float top = (casing?.Top ?? StationTunnelRules.Top) - StationTunnelRules.Centre;
            float bottom = StationTunnelRules.Centre - (casing?.Bottom ?? StationTunnelRules.Bottom);
            float start = -.5f, end = width - .5f;
            const float r = StationTunnelRules.Radius;
            float lampSpacing = LiningLampSpacing(width), lampAngle = LiningLampAngle(leftBore);
            int lampCount = LiningLampCount(width, lampSpacing);
            Vector3 Polar(float x, float a, float radius) =>
                V(x, cy + Mathf.Clamp(radius * Mathf.Cos(a), -leftBore, rightBore), StationTunnelRules.Centre + radius * Mathf.Sin(a));
            Vector3 Outer(float x, float a) {
                float y = Mathf.Cos(a), z = Mathf.Sin(a);
                float radius = Mathf.Min((y >= 0 ? right : left) / Mathf.Abs(y), (z >= 0 ? top : bottom) / Mathf.Abs(z));
                return V(x, cy + radius * y, StationTunnelRules.Centre + radius * z);
            }
            Vector3 Rim(float x, float a) {
                float sector = Mathf.Floor(a / Step) * Step;
                float offset = Mathf.Sin(a - sector);
                float t = offset / (offset + Mathf.Sin(sector + Step - a));
                return Vector3.Lerp(Polar(x, sector, r), Polar(x, sector + Step, r), t);
            }

            var concrete = new Color32(168, 164, 154, 255);
            var seam = new Color32(105, 103, 95, 255);
            void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal, Color ca, Color cb, Color cc, Color cd) {
                parts.Concrete.TexturedQuad(a, b, c, d, normal, Vector2.zero, Vector2.right, Vector2.one, Vector2.up);
                parts.LiningColours.Add(ca); parts.LiningColours.Add(cb); parts.LiningColours.Add(cc); parts.LiningColours.Add(cd);
            }
            void Flat(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal) {
                Vector2 UV(Vector3 p) => new Vector2(normal.x != 0 ? p.z : p.x, normal.y != 0 ? p.z : p.y);
                parts.Casing.TexturedQuad(a, b, c, d, normal, UV(a), UV(b), UV(c), UV(d));
            }

            var corners = new[] { Mathf.Atan2(top, right), Mathf.PI - Mathf.Atan2(top, left),
                Mathf.PI + Mathf.Atan2(bottom, left), 2 * Mathf.PI - Mathf.Atan2(bottom, right) };
            var angles = new List<float>(corners);
            for (int i = 0; i < Sectors; i++) angles.Add(i * Step);
            angles.Sort();
            for (int i = 0; i < angles.Count; i++) {
                float a = angles[i], b = i + 1 < angles.Count ? angles[i + 1] : 2 * Mathf.PI;
                if (b - a < 1e-6f) continue;
                Flat(Outer(start, a), Outer(start, b), Rim(start + .012f, b), Rim(start + .012f, a), Vector3.left);
                Flat(Outer(end, a), Outer(end, b), Rim(end - .012f, b), Rim(end - .012f, a), Vector3.right);
            }
            var sides = new[] { Vector3.up, Vector3.back, Vector3.down, Vector3.forward };
            for (int i = 0; i < corners.Length; i++) {
                float a = corners[i], b = corners[(i + 1) % corners.Length];
                Flat(Outer(start, a), Outer(end, a), Outer(end, b), Outer(start, b), sides[i]);
            }

            int ringCount = Mathf.CeilToInt(width / 1.25f);
            for (int ring = 0; ring < ringCount; ring++) {
                float lo = start + ring * width / ringCount, hi = start + (ring + 1) * width / ringCount;
                float middleStart = lo + (ring == 0 ? 0 : .014f), middleEnd = hi - (ring == ringCount - 1 ? 0 : .014f);
                int stagger = ring % 2 == 0 ? 0 : 4;
                for (int i = 0; i < Sectors; i++) {
                    float a = i * Step, b = (i + 1) * Step, between = (a + b) / 2;
                    float ay = Polar(0, a, r).z, by = Polar(0, b, r).z;
                    var normal = ay == by ? V(0, ay > cy ? -1 : 1, 0) : V(0, -Mathf.Cos(between), -Mathf.Sin(between));
                    int panel = ((i - stagger + Sectors) % Sectors) / 8;
                    Color Shade(float x, float angle, Color basis) {
                        int lamp = Mathf.Clamp(Mathf.RoundToInt((x - start) / lampSpacing - .5f), 0, lampCount - 1);
                        float distance = x - (start + (lamp + .5f) * lampSpacing);
                        float glow = Mathf.Exp(-distance * distance * .8f + (Mathf.Cos(angle - lampAngle) - 1) * 5);
                        float variation = .88f + .06f * Mathf.Sin(ring * 8.31f + panel * 2.91f) + .04f * Mathf.Cos(3 * angle + ring);
                        var shade = basis * (variation + glow * .46f);
                        shade.a = 1;
                        return shade;
                    }
                    void Strip(float x0, float x1, float r0, float r1, Color basis) =>
                        Quad(Polar(x0, a, r0), Polar(x1, a, r1), Polar(x1, b, r1), Polar(x0, b, r0), normal,
                            Shade(x0, a, basis), Shade(x1, a, basis), Shade(x1, b, basis), Shade(x0, b, basis));
                    if (ring > 0) Strip(lo, middleStart, r + .021f, r, seam);
                    Strip(middleStart, middleEnd, r, r, concrete);
                    if (ring < ringCount - 1) Strip(middleEnd, hi, r, r + .021f, seam);
                    if ((i - stagger) % 8 == 0) {
                        Quad(Polar(middleStart, a, r - .005f), Polar(middleEnd, a, r - .005f),
                            Polar(middleEnd, a + .008f, r - .005f), Polar(middleStart, a + .008f, r - .005f), normal,
                            seam, seam, seam, seam);
                        float socket = (lo + hi) / 2;
                        float socketRadius = r - .009f;
                        Quad(Polar(socket - .035f, a + .040f, socketRadius), Polar(socket + .035f, a + .040f, socketRadius),
                            Polar(socket + .035f, a + .069f, socketRadius), Polar(socket - .035f, a + .069f, socketRadius), normal,
                            seam, seam, seam, seam);
                    }
                }
            }

            foreach (int side in new[] { -1, 1 }) {
                float walkwayWidth = Mathf.Min(.62f, (side < 0 ? left : right) - 1.62f);
                parts.Walkway.Box(V(cx, cy + side * (1.62f + walkwayWidth / 2), .075f), V(width - .032f, walkwayWidth, .39f));
                parts.Dark.Box(V(cx, cy + side * 1.64f, .277f), V(width - .032f, .043f, .015f));
            }
            void Mount(string variant, float x, float angle, float length = 1) => parts.AddFixture(variant,
                Polar(x, angle, r - .022f), V(0, -Mathf.Cos(angle), -Mathf.Sin(angle)),
                V(0, Mathf.Sin(angle), -Mathf.Cos(angle)), length);
            int racks = Mathf.CeilToInt(width / 2);
            float rackLength = width / racks;
            for (int i = 0; i < racks; i++) {
                float x = start + (i + .5f) * rackLength;
                if (rightBore >= r) Mount("cable-rack", x, .11f, rackLength);
                if (leftBore >= r) Mount("cable-rack", x, Mathf.PI + .13f, rackLength);
            }
            foreach (var (origin, inward, up) in LiningLampMounts(width, depth, casing)) {
                parts.AddFixture("wall-light", origin, inward, up, 1);
                float x = origin.x;
                if (x + .8f < end && rightBore >= r) Mount("junction-box", x + .55f, .37f);
            }
            parts.AddFixture("floor-conduit", V(cx, cy + (rightBore < r ? -1.78f : 1.78f), .27f), Vector3.forward, Vector3.up, width);
            return parts;
        }
    }
}
