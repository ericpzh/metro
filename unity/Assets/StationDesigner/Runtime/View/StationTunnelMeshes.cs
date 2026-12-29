using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>Open circular tunnel liner and the fixtures also sold as individual decor.</summary>
    public sealed class StationTunnelMeshes {
        public const string CasingPart = "tunnel-casing";
        public const string CasingTopPart = "tunnel-casing-top";
        public readonly RailMeshBin Casing = new RailMeshBin();
        public readonly RailMeshBin CasingTop = new RailMeshBin();
        public readonly RailMeshBin Concrete = new RailMeshBin();
        public readonly RailMeshBin ConcreteTop = new RailMeshBin();
        public readonly RailMeshBin Walkway = new RailMeshBin();
        public readonly RailMeshBin Steel = new RailMeshBin();
        public readonly RailMeshBin Dark = new RailMeshBin();
        public readonly RailMeshBin Copper = new RailMeshBin();
        public readonly RailMeshBin Lamp = new RailMeshBin();
        public readonly RailMeshBin Warning = new RailMeshBin();
        public readonly RailMeshBin TopSteel = new RailMeshBin();
        public readonly RailMeshBin TopDark = new RailMeshBin();
        public readonly RailMeshBin TopCopper = new RailMeshBin();
        public readonly RailMeshBin TopLamp = new RailMeshBin();
        public readonly RailMeshBin TopWarning = new RailMeshBin();
        public readonly List<Color> LiningColours = new List<Color>();
        public readonly List<Color> LiningColoursTop = new List<Color>();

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

        void AddFixture(string variant, Vector3 origin, Vector3 forward, Vector3 up, float length, bool top = false) {
            RailMeshBin Target(RailMeshBin bin) => !top ? bin :
                ReferenceEquals(bin, Steel) ? TopSteel :
                ReferenceEquals(bin, Dark) ? TopDark :
                ReferenceEquals(bin, Copper) ? TopCopper :
                ReferenceEquals(bin, Lamp) ? TopLamp :
                ReferenceEquals(bin, Warning) ? TopWarning : bin;
            Vector3 P(float x, float y, float z) => origin + Vector3.right * x + forward * y + up * z;
            void Box(RailMeshBin bin, float x, float y, float z, float w, float d, float h, int lastTier = 2) =>
                Target(bin).OrientedBox(P(x, y, z), Vector3.right * w, up * h, forward * d, lastTier);
            void Pipe(RailMeshBin bin, float x0, float x1, float y, float z, float r, int segs = 16, int lastTier = 2) =>
                Target(bin).Tube(P(x0, y, z), P(x1, y, z), r, segs, lastTier);
            void CylY(RailMeshBin bin, float x, float y0, float y1, float z, float r, int segs = 8, int lastTier = 0) =>
                Target(bin).Tube(P(x, y0, z), P(x, y1, z), r, segs, lastTier);
            void CylZ(RailMeshBin bin, float x, float y, float z0, float z1, float r, int segs = 8, int lastTier = 0) =>
                Target(bin).Tube(P(x, y, z0), P(x, y, z1), r, segs, lastTier);
            switch (variant) {
                case "wall-light":
                    // Mounting channel + stamped wall ears + 4 corner hex anchor bolts
                    Box(Dark, 0, .013f, 0, .79f, .026f, .166f);
                    foreach (float sx in new[] { -1f, 1f }) {
                        Box(Dark, sx * .392f, .007f, 0, .046f, .014f, .180f);
                        foreach (float sz in new[] { -.064f, .064f }) {
                            CylY(Steel, sx * .395f, .014f, .018f, sz, .011f, 6, 0);
                            CylY(Steel, sx * .395f, .018f, .026f, sz, .007f, 6, 0);
                        }
                    }
                    // Cast-aluminium ribbed body + upper/lower gasket flanges
                    Box(Steel, 0, .052f, 0, .76f, .054f, .138f);
                    foreach (float sz in new[] { -.070f, .070f }) Box(Dark, 0, .068f, sz, .74f, .034f, .012f);
                    // Rounded cylindrical polycarbonate diffuser lens (y = 0.080..0.128)
                    Pipe(Lamp, -.336f, .336f, .080f, 0, .048f, 16);
                    // Waterproof end caps + 4 stainless hex screws
                    foreach (float sx in new[] { -1f, 1f }) {
                        Box(Dark, sx * .364f, .092f, 0, .056f, .068f, .150f);
                        foreach (float sz in new[] { -.052f, .052f }) {
                            CylY(Steel, sx * .364f, .125f, .130f, sz, .006f, 6, 0);
                        }
                    }
                    // Stainless diffuser retention toggle clips along top & bottom rails
                    foreach (float x in new[] { -.24f, -.08f, .08f, .24f }) {
                        foreach (float sz in new[] { -1f, 1f }) {
                            Box(Steel, x, .098f, sz * .066f, .020f, .036f, .014f, 0);
                            Box(Dark, x, .116f, sz * .058f, .014f, .010f, .018f, 0);
                        }
                    }
                    // Right-side PG cable gland + locknut + flexible cable stub; left-side blind plug
                    Pipe(Steel, .392f, .401f, .052f, 0, .014f, 6, 0);
                    Pipe(Dark, .401f, .412f, .052f, 0, .010f, 10, 0);
                    Pipe(Dark, .412f, .415f, .052f, 0, .007f, 8, 0);
                    Pipe(Dark, -.404f, -.392f, .052f, 0, .011f, 8, 0);
                    break;
                case "cable-rack": {
                    var cableZs = new[] { -.115f, -.039f, .039f, .115f };
                    foreach (float z in cableZs)
                        Pipe(z == -.039f ? Copper : Dark, -length / 2, length / 2, .096f, z, .026f, 16);
                    foreach (float x in new[] { -.36f, .36f }) {
                        float bx = x * length;
                        Box(Steel, bx, .007f, 0, .072f, .014f, .320f);
                        Box(Steel, bx, .038f, 0, .048f, .056f, .292f);
                        Box(Dark, bx, .128f, 0, .030f, .016f, .300f);
                        foreach (float sz in new[] { -.142f, .142f }) {
                            CylY(Dark, bx, .014f, .018f, sz, .011f, 6, 0);
                            CylY(Dark, bx, .018f, .026f, sz, .007f, 6, 0);
                        }
                        foreach (float z in cableZs) {
                            Box(Steel, bx, .082f, z - .030f, .040f, .078f, .012f, 0);
                            Pipe(Dark, bx - .013f, bx + .013f, .096f, z, .029f, 12, 0);
                            CylY(Steel, bx, .134f, .140f, z, .0055f, 6, 0);
                        }
                        Box(Copper, bx, .024f, -.154f, .022f, .020f, .010f, 0);
                    }
                    break;
                }
                case "floor-conduit": {
                    Pipe(Dark, -length / 2, length / 2, -.065f, .074f, .055f, 18);
                    Pipe(Steel, -length / 2, length / 2, .067f, .052f, .034f, 16);
                    int saddles = Mathf.Max(2, Mathf.CeilToInt(length / 2));
                    for (int i = 0; i < saddles; i++) {
                        float sx = ((i + .5f) / saddles - .5f) * length;
                        Box(Steel, sx, 0, .008f, .080f, .268f, .016f);
                        Box(Dark, sx, -.065f, .022f, .062f, .096f, .018f);
                        Box(Steel, sx, .067f, .020f, .056f, .064f, .014f);
                        foreach (float sy in new[] { -.120f, .012f, .120f }) {
                            CylZ(Dark, sx, sy, .016f, .020f, .011f, 6, 0);
                            CylZ(Dark, sx, sy, .020f, .028f, .007f, 6, 0);
                        }
                        Pipe(Steel, sx - .013f, sx + .013f, -.065f, .074f, .060f, 16, 0);
                        Pipe(Dark, sx - .011f, sx + .011f, .067f, .052f, .039f, 14, 0);
                        foreach (float sy in new[] { -.124f, -.004f }) {
                            Box(Steel, sx, sy, .048f, .024f, .016f, .014f, 0);
                            CylZ(Dark, sx, sy, .055f, .063f, .0055f, 6, 0);
                        }
                        foreach (float sy in new[] { .028f, .106f }) {
                            Box(Steel, sx, sy, .036f, .020f, .014f, .012f, 0);
                            CylZ(Steel, sx, sy, .042f, .049f, .005f, 6, 0);
                        }
                    }
                    float ux = length / 2 - .14f;
                    Pipe(Steel, ux - .024f, ux + .024f, -.065f, .074f, .062f, 16, 0);
                    foreach (float dx in new[] { -.020f, .020f }) Pipe(Dark, ux + dx - .005f, ux + dx + .005f, -.065f, .074f, .066f, 8, 0);
                    Pipe(Dark, ux - .020f, ux + .020f, .067f, .052f, .040f, 14, 0);
                    foreach (float dx in new[] { -.016f, .016f }) Pipe(Steel, ux + dx - .004f, ux + dx + .004f, .067f, .052f, .044f, 8, 0);
                    break;
                }
                default: {
                    const float cz = .024f;
                    foreach (float sx in new[] { -1f, 1f }) {
                        foreach (float sz in new[] { -1f, 1f }) {
                            Box(Dark, sx * .176f, .008f, cz + sz * .210f, .056f, .016f, .044f);
                            CylY(Steel, sx * .182f, .016f, .020f, cz + sz * .212f, .010f, 6, 0);
                            CylY(Steel, sx * .182f, .020f, .028f, cz + sz * .212f, .0065f, 6, 0);
                        }
                    }
                    Box(Dark, 0, .058f, cz, .396f, .112f, .456f);
                    Box(Dark, 0, .118f, cz, .384f, .012f, .444f);
                    Box(Steel, 0, .135f, cz, .372f, .026f, .432f);
                    foreach (float sz in new[] { -.204f, .204f }) Box(Steel, 0, .150f, cz + sz, .370f, .008f, .022f, 0);
                    foreach (float sx in new[] { -.174f, .174f }) Box(Steel, sx, .150f, cz, .022f, .008f, .388f, 0);
                    foreach (float sx in new[] { -.172f, .172f }) {
                        foreach (float sz in new[] { -.202f, .202f }) {
                            CylY(Dark, sx, .153f, .158f, cz + sz, .006f, 6, 0);
                        }
                    }
                    foreach (float sz in new[] { -.135f, .135f }) {
                        CylZ(Steel, -.196f, .122f, cz + sz - .024f, cz + sz + .024f, .010f, 10, 0);
                        Box(Dark, -.186f, .122f, cz + sz, .018f, .022f, .040f, 0);
                    }
                    foreach (float sz in new[] { -.130f, .130f }) {
                        CylY(Dark, .148f, .148f, .157f, cz + sz, .012f, 10, 0);
                        Box(Steel, .148f, .158f, cz + sz, .016f, .003f, .004f, 0);
                    }
                    Box(Dark, .148f, .153f, cz, .028f, .010f, .092f);
                    Box(Dark, .148f, .158f, cz, .014f, .006f, .064f, 0);
                    Box(Dark, -.066f, .150f, cz + .088f, .102f, .004f, .090f, 0);
                    Box(Warning, -.066f, .153f, cz + .088f, .092f, .004f, .080f);
                    Box(Dark, -.066f, .151f, cz - .092f, .112f, .004f, .038f, 0);
                    foreach (float rx in new[] { -.112f, -.020f }) CylY(Steel, rx, .153f, .156f, cz - .092f, .0035f, 6, 0);
                    foreach (float sz in new[] { -.024f, 0f, .024f }) Box(Dark, .199f, .060f, cz + sz, .006f, .064f, .010f, 0);
                    foreach (float gx in new[] { -.095f, 0f, .095f }) {
                        CylZ(Steel, gx, .062f, -.218f, -.204f, .018f, 6, 0);
                        CylZ(Dark, gx, .062f, -.240f, -.218f, .013f, 10, 0);
                        CylZ(Dark, gx, .062f, -.260f, -.240f, .009f, 10, 0);
                    }
                    Pipe(Copper, .198f, .205f, .058f, cz - .175f, .009f, 8, 0);
                    break;
                }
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
            void Quad(RailMeshBin bin, List<Color> colours, Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal, Color ca, Color cb, Color cc, Color cd) {
                bin.TexturedQuad(a, b, c, d, normal, Vector2.zero, Vector2.right, Vector2.one, Vector2.up);
                colours.Add(ca); colours.Add(cb); colours.Add(cc); colours.Add(cd);
            }
            void Flat(RailMeshBin bin, Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 normal) {
                Vector2 UV(Vector3 p) => new Vector2(normal.x != 0 ? p.z : p.x, normal.y != 0 ? p.z : p.y);
                bin.TexturedQuad(a, b, c, d, normal, UV(a), UV(b), UV(c), UV(d));
            }

            var corners = new[] { Mathf.Atan2(top, right), Mathf.PI - Mathf.Atan2(top, left),
                Mathf.PI + Mathf.Atan2(bottom, left), 2 * Mathf.PI - Mathf.Atan2(bottom, right) };
            var angles = new List<float>(corners);
            for (int i = 0; i < Sectors; i++) angles.Add(i * Step);
            angles.Sort();
            for (int i = 0; i < angles.Count; i++) {
                float a = angles[i], b = i + 1 < angles.Count ? angles[i + 1] : 2 * Mathf.PI;
                if (b - a < 1e-6f) continue;
                var casingBin = (a + b) * 0.5f < Mathf.PI ? parts.CasingTop : parts.Casing;
                Flat(casingBin, Outer(start, a), Outer(start, b), Rim(start + .012f, b), Rim(start + .012f, a), Vector3.left);
                Flat(casingBin, Outer(end, a), Outer(end, b), Rim(end - .012f, b), Rim(end - .012f, a), Vector3.right);
            }
            // Split the outer casing at z = Centre (angles 0 and π) so 隐藏天花板 / 隐藏屋顶 hide the top half.
            Flat(parts.CasingTop, Outer(start, corners[0]), Outer(end, corners[0]), Outer(end, corners[1]), Outer(start, corners[1]), Vector3.up);
            Flat(parts.CasingTop, Outer(start, corners[1]), Outer(end, corners[1]), Outer(end, Mathf.PI), Outer(start, Mathf.PI), Vector3.back);
            Flat(parts.CasingTop, Outer(start, 0), Outer(end, 0), Outer(end, corners[0]), Outer(start, corners[0]), Vector3.forward);
            Flat(parts.Casing, Outer(start, Mathf.PI), Outer(end, Mathf.PI), Outer(end, corners[2]), Outer(start, corners[2]), Vector3.back);
            Flat(parts.Casing, Outer(start, corners[2]), Outer(end, corners[2]), Outer(end, corners[3]), Outer(start, corners[3]), Vector3.down);
            Flat(parts.Casing, Outer(start, corners[3]), Outer(end, corners[3]), Outer(end, 0), Outer(start, 0), Vector3.forward);

            int ringCount = Mathf.CeilToInt(width / 1.25f);
            const int halfSectors = Sectors / 2;
            for (int ring = 0; ring < ringCount; ring++) {
                float lo = start + ring * width / ringCount, hi = start + (ring + 1) * width / ringCount;
                float middleStart = lo + (ring == 0 ? 0 : .014f), middleEnd = hi - (ring == ringCount - 1 ? 0 : .014f);
                int stagger = ring % 2 == 0 ? 0 : 4;
                for (int i = 0; i < Sectors; i++) {
                    bool isTop = i < halfSectors;
                    var liningBin = isTop ? parts.ConcreteTop : parts.Concrete;
                    var liningColours = isTop ? parts.LiningColoursTop : parts.LiningColours;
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
                        Quad(liningBin, liningColours, Polar(x0, a, r0), Polar(x1, a, r1), Polar(x1, b, r1), Polar(x0, b, r0), normal,
                            Shade(x0, a, basis), Shade(x1, a, basis), Shade(x1, b, basis), Shade(x0, b, basis));
                    if (ring > 0) Strip(lo, middleStart, r + .021f, r, seam);
                    Strip(middleStart, middleEnd, r, r, concrete);
                    if (ring < ringCount - 1) Strip(middleEnd, hi, r, r + .021f, seam);
                    if ((i - stagger) % 8 == 0) {
                        Quad(liningBin, liningColours, Polar(middleStart, a, r - .005f), Polar(middleEnd, a, r - .005f),
                            Polar(middleEnd, a + .008f, r - .005f), Polar(middleStart, a + .008f, r - .005f), normal,
                            seam, seam, seam, seam);
                        float socket = (lo + hi) / 2;
                        float socketRadius = r - .009f;
                        Quad(liningBin, liningColours, Polar(socket - .035f, a + .040f, socketRadius), Polar(socket + .035f, a + .040f, socketRadius),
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
            void Mount(string variant, float x, float angle, float length = 1, bool isTop = false) => parts.AddFixture(variant,
                Polar(x, angle, r - .022f), V(0, -Mathf.Cos(angle), -Mathf.Sin(angle)),
                V(0, Mathf.Sin(angle), -Mathf.Cos(angle)), length, isTop);
            int racks = Mathf.CeilToInt(width / 2);
            float rackLength = width / racks;
            // Mount angle aligns the bore cable rack centre to local z = 1.50 m (the 2nd concrete block course).
            const float rackAngle = .108f;
            for (int i = 0; i < racks; i++) {
                float x = start + (i + .5f) * rackLength;
                if (rightBore >= r) Mount("cable-rack", x, -rackAngle, rackLength);
                if (leftBore >= r) Mount("cable-rack", x, Mathf.PI + rackAngle, rackLength);
            }
            foreach (var (origin, inward, up) in LiningLampMounts(width, depth, casing)) {
                parts.AddFixture("wall-light", origin, inward, up, 1, top: true);
                float x = origin.x;
                if (x + .8f < end && rightBore >= r) Mount("junction-box", x + .55f, .37f, isTop: true);
            }
            parts.AddFixture("floor-conduit", V(cx, cy + (rightBore < r ? -1.78f : 1.78f), .27f), Vector3.forward, Vector3.up, width);
            return parts;
        }
    }
}
