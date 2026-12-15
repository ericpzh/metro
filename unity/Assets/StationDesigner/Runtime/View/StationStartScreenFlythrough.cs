using System;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Smooth closed-loop Catmull-Rom cinematic camera flythrough for the Unity start screen.
    /// Evaluates document-space `(position, target, fov)` poses tailored to each shipped demo
    /// station (<c>tanwei</c>, <c>zoo</c>, <c>tianhe</c>) with a generic bounds-orbit fallback,
    /// running natively at Unity's render frame rate without per-frame bridge traffic.
    /// </summary>
    public sealed class StationStartScreenFlythrough {
        public readonly struct Waypoint {
            public readonly Vector3 Position;
            public readonly Vector3 Target;
            public readonly float Fov;

            public Waypoint(Vector3 position, Vector3 target, float fov = 44f) {
                Position = position;
                Target = target;
                Fov = fov;
            }
        }

        public readonly struct ViewRecommendation {
            public readonly int ActiveLevel;
            public readonly bool HideGround;
            public readonly bool ShowLevels;

            public ViewRecommendation(int activeLevel, bool hideGround, bool showLevels = true) {
                ActiveLevel = activeLevel;
                HideGround = hideGround;
                ShowLevels = showLevels;
            }
        }

        public const float DefaultLoopDurationSeconds = 36f;

        public const string ShotTanweiDay = "tanwei-day";
        public const string ShotTanweiNight = "tanwei-night";
        public const string ShotTianhePlatform = "tianhe-platform";
        public const string ShotTianheConcourse = "tianhe-concourse";

        const float TanweiSideSweepSeconds = 20f;
        const float TianhePlatformForwardSeconds = 16f;
        const float TianheConcourseForwardSeconds = 16f;

        static readonly Waypoint[] TanweiWaypoints = {
            new Waypoint(new Vector3(58f, -42f, 34f), new Vector3(10f, 4f, 8f), 44f),
            new Waypoint(new Vector3(36f, -54f, 22f), new Vector3(12f, 2f, 5f), 44f),
            new Waypoint(new Vector3(-38f, -24f, 26f), new Vector3(10f, 8f, 9f), 44f),
            new Waypoint(new Vector3(-42f, 62f, 38f), new Vector3(10f, 14f, 6f), 44f),
            new Waypoint(new Vector3(54f, 58f, 32f), new Vector3(12f, 8f, 8f), 44f),
        };

        // Tanwei day showcase focuses on the south (-Y) side of the station.
        static readonly Waypoint[] TanweiSouthWaypoints = {
            new Waypoint(new Vector3(58f, -44f, 32f), new Vector3(12f, 0f, 8f), 44f),
            new Waypoint(new Vector3(24f, -56f, 22f), new Vector3(10f, 0f, 6f), 44f),
            new Waypoint(new Vector3(-16f, -52f, 24f), new Vector3(6f, 2f, 7f), 44f),
            new Waypoint(new Vector3(-44f, -30f, 28f), new Vector3(8f, 4f, 8f), 44f),
        };

        // Tanwei night showcase focuses on the north (+Y) side of the station.
        static readonly Waypoint[] TanweiNorthWaypoints = {
            new Waypoint(new Vector3(56f, 54f, 30f), new Vector3(12f, 10f, 8f), 44f),
            new Waypoint(new Vector3(18f, 66f, 24f), new Vector3(10f, 12f, 7f), 44f),
            new Waypoint(new Vector3(-18f, 64f, 26f), new Vector3(8f, 12f, 7f), 44f),
            new Waypoint(new Vector3(-46f, 52f, 34f), new Vector3(10f, 12f, 6f), 44f),
        };

        static readonly Waypoint[] ZooWaypoints = {
            new Waypoint(new Vector3(118f, -48f, 36f), new Vector3(66f, 15f, -12f), 44f),
            new Waypoint(new Vector3(64f, -56f, 22f), new Vector3(68f, 12f, -13f), 44f),
            new Waypoint(new Vector3(14f, -40f, 28f), new Vector3(62f, 16f, -11f), 44f),
            new Waypoint(new Vector3(18f, 66f, 38f), new Vector3(68f, 14f, -12f), 44f),
            new Waypoint(new Vector3(122f, 56f, 34f), new Vector3(68f, 15f, -12f), 44f),
        };

        static readonly Waypoint[] TianheWaypoints = {
            new Waypoint(new Vector3(-68f, -155f, 48f), new Vector3(34f, -58f, -10f), 45f),
            new Waypoint(new Vector3(58f, -196f, 44f), new Vector3(48f, -74f, -10f), 45f),
            new Waypoint(new Vector3(168f, -158f, 52f), new Vector3(68f, -72f, -11f), 45f),
            new Waypoint(new Vector3(148f, 36f, 56f), new Vector3(36f, -54f, -9f), 45f),
            new Waypoint(new Vector3(-74f, 24f, 42f), new Vector3(14f, -46f, -9f), 45f),
        };

        public bool Active { get; private set; }
        public string DemoId { get; private set; } = "";
        public string ShotId { get; private set; } = "";
        public float ElapsedSeconds { get; private set; }
        public float LoopDurationSeconds { get; set; } = DefaultLoopDurationSeconds;

        public void Start(string demoId, bool resetElapsed = true, string shotId = "") {
            string normalizedDemo = NormalizeDemoId(demoId);
            string normalizedShot = NormalizeShotId(shotId);
            bool changed = !string.Equals(DemoId, normalizedDemo, StringComparison.Ordinal)
                || !string.Equals(ShotId, normalizedShot, StringComparison.Ordinal);
            DemoId = normalizedDemo;
            ShotId = normalizedShot;
            Active = true;
            if (resetElapsed || changed) ElapsedSeconds = 0f;
        }

        public void Stop() {
            Active = false;
            ShotId = "";
            ElapsedSeconds = 0f;
        }

        public static string NormalizeDemoId(string demoId) {
            if (string.IsNullOrWhiteSpace(demoId)) return "";
            string clean = demoId.Trim().ToLowerInvariant();
            if (clean.StartsWith("demo:", StringComparison.Ordinal)) clean = clean.Substring(5);
            return clean;
        }

        public static string NormalizeShotId(string shotId) {
            if (string.IsNullOrWhiteSpace(shotId)) return "";
            return shotId.Trim().ToLowerInvariant();
        }

        public static ViewRecommendation RecommendedViewForDemo(string demoId) =>
            RecommendedViewForShot(demoId, "");

        public static ViewRecommendation RecommendedViewForShot(string demoId, string shotId) {
            switch (NormalizeShotId(shotId)) {
                case ShotTanweiDay:
                case ShotTanweiNight:
                    return new ViewRecommendation(activeLevel: 10, hideGround: false);
                case ShotTianhePlatform:
                    return new ViewRecommendation(activeLevel: -10, hideGround: true, showLevels: false);
                case ShotTianheConcourse:
                    return new ViewRecommendation(activeLevel: -5, hideGround: false, showLevels: false);
            }
            switch (NormalizeDemoId(demoId)) {
                case "tanwei":
                    return new ViewRecommendation(activeLevel: 10, hideGround: false);
                case "zoo":
                    return new ViewRecommendation(activeLevel: -15, hideGround: true);
                case "tianhe":
                    return new ViewRecommendation(activeLevel: -5, hideGround: true);
                default:
                    return new ViewRecommendation(activeLevel: 0, hideGround: false);
            }
        }

        public static Waypoint[] WaypointsForDemo(string demoId) {
            switch (NormalizeDemoId(demoId)) {
                case "tanwei": return TanweiWaypoints;
                case "zoo": return ZooWaypoints;
                case "tianhe": return TianheWaypoints;
                default: return null;
            }
        }

        public void Tick(float deltaSeconds, StationCameraController camera, Bounds stationBounds) {
            if (!Active || camera == null) return;
            if (deltaSeconds > 0f && !float.IsNaN(deltaSeconds) && !float.IsInfinity(deltaSeconds)) {
                ElapsedSeconds += deltaSeconds;
            }
            var pose = EvaluateShot(DemoId, ShotId, ElapsedSeconds, stationBounds, LoopDurationSeconds);
            camera.SetPose(pose.Position, pose.Target, pose.Fov, StationProjection.Perspective);
        }

        public static Waypoint EvaluateShot(
            string demoId,
            string shotId,
            float elapsedSeconds,
            Bounds stationBounds,
            float loopDurationSeconds = DefaultLoopDurationSeconds) {
            float safeElapsed = (!float.IsNaN(elapsedSeconds) && !float.IsInfinity(elapsedSeconds))
                ? Mathf.Max(0f, elapsedSeconds)
                : 0f;
            switch (NormalizeShotId(shotId)) {
                case ShotTanweiDay:
                    return EvaluateOpenCatmullRom(TanweiSouthWaypoints, SmoothPingPong(safeElapsed, TanweiSideSweepSeconds));
                case ShotTanweiNight:
                    return EvaluateOpenCatmullRom(TanweiNorthWaypoints, SmoothPingPong(safeElapsed, TanweiSideSweepSeconds));
                case ShotTianhePlatform: {
                    float t = SmoothPingPong(safeElapsed, TianhePlatformForwardSeconds);
                    float y = Mathf.Lerp(-54f, 12f, t);
                    var pos = new Vector3(-13.55f, y, -6.8f);
                    var target = new Vector3(-17.8f, y + 18f, -7.3f);
                    return new Waypoint(pos, target, 58f);
                }
                case ShotTianheConcourse: {
                    float t = SmoothPingPong(safeElapsed, TianheConcourseForwardSeconds);
                    float y = Mathf.Lerp(-92f, -39f, t);
                    var pos = new Vector3(11.7f, y, -1.8f);
                    var target = new Vector3(11.7f, y + 18f, -2.3f);
                    return new Waypoint(pos, target, 72f);
                }
                default:
                    return Evaluate(demoId, safeElapsed, stationBounds, loopDurationSeconds);
            }
        }

        static Waypoint EvaluateOpenCatmullRom(Waypoint[] points, float u) {
            int segs = points.Length - 1;
            float clamped = Mathf.Clamp01(u) * segs;
            int i1 = Mathf.Min(Mathf.FloorToInt(clamped), segs - 1);
            float t = clamped - i1;
            int i0 = Mathf.Max(0, i1 - 1);
            int i2 = Mathf.Min(segs, i1 + 1);
            int i3 = Mathf.Min(segs, i1 + 2);

            var pos = CatmullRom(points[i0].Position, points[i1].Position, points[i2].Position, points[i3].Position, t);
            var target = CatmullRom(points[i0].Target, points[i1].Target, points[i2].Target, points[i3].Target, t);
            float fov = CatmullRom(points[i0].Fov, points[i1].Fov, points[i2].Fov, points[i3].Fov, t);
            return new Waypoint(pos, target, Mathf.Clamp(fov, StationCameraMath.MinFov, StationCameraMath.MaxFov));
        }

        /// <summary>
        /// Smooth 0 → 1 forward sweep over <paramref name="forwardSeconds"/> followed by a seamless
        /// 1 → 0 return if the shot stays active longer than one pass (e.g. while browsing Settings).
        /// </summary>
        static float SmoothPingPong(float elapsedSeconds, float forwardSeconds) {
            float half = forwardSeconds > 1f ? forwardSeconds : 16f;
            float phase = Mathf.Repeat(Mathf.Max(0f, elapsedSeconds), half * 2f);
            float u = phase <= half ? (phase / half) : (1f - (phase - half) / half);
            return u * u * (3f - 2f * u);
        }

        public static Waypoint Evaluate(
            string demoId,
            float elapsedSeconds,
            Bounds stationBounds,
            float loopDurationSeconds = DefaultLoopDurationSeconds) {
            float period = loopDurationSeconds > 1f && !float.IsNaN(loopDurationSeconds) && !float.IsInfinity(loopDurationSeconds)
                ? loopDurationSeconds
                : DefaultLoopDurationSeconds;
            float safeTime = (!float.IsNaN(elapsedSeconds) && !float.IsInfinity(elapsedSeconds))
                ? Mathf.Repeat(Mathf.Max(0f, elapsedSeconds), period)
                : 0f;
            float u = safeTime / period;

            var waypoints = WaypointsForDemo(demoId);
            if (waypoints != null && waypoints.Length >= 3) {
                return EvaluateClosedCatmullRom(waypoints, u);
            }
            return EvaluateBoundsOrbit(stationBounds, u);
        }

        static Waypoint EvaluateClosedCatmullRom(Waypoint[] points, float u) {
            int n = points.Length;
            float scaled = Mathf.Repeat(u, 1f) * n;
            int i1 = Mathf.FloorToInt(scaled) % n;
            float t = scaled - Mathf.Floor(scaled);
            int i0 = (i1 - 1 + n) % n;
            int i2 = (i1 + 1) % n;
            int i3 = (i1 + 2) % n;

            var pos = CatmullRom(points[i0].Position, points[i1].Position, points[i2].Position, points[i3].Position, t);
            var target = CatmullRom(points[i0].Target, points[i1].Target, points[i2].Target, points[i3].Target, t);
            float fov = CatmullRom(points[i0].Fov, points[i1].Fov, points[i2].Fov, points[i3].Fov, t);
            return new Waypoint(pos, target, Mathf.Clamp(fov, StationCameraMath.MinFov, StationCameraMath.MaxFov));
        }

        static Waypoint EvaluateBoundsOrbit(Bounds stationBounds, float u) {
            var center = stationBounds.size.sqrMagnitude > 1e-4f ? stationBounds.center : Vector3.zero;
            float radius = Mathf.Clamp(
                stationBounds.size.sqrMagnitude > 1e-4f
                    ? StationCameraMath.FramingDistance(stationBounds) * 0.72f
                    : 52f,
                28f,
                160f);
            float angle = u * Mathf.PI * 2f - Mathf.PI * 0.25f;
            float pitch = (28f + 7f * Mathf.Sin(u * Mathf.PI * 4f)) * Mathf.Deg2Rad;
            float horiz = radius * Mathf.Cos(pitch);
            var pos = new Vector3(
                center.x + horiz * Mathf.Cos(angle),
                center.y + horiz * Mathf.Sin(angle),
                center.z + radius * Mathf.Sin(pitch));
            return new Waypoint(pos, center, 44f);
        }

        static Vector3 CatmullRom(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, float t) {
            float t2 = t * t;
            float t3 = t2 * t;
            return 0.5f * (
                (2f * p1) +
                (-p0 + p2) * t +
                (2f * p0 - 5f * p1 + 4f * p2 - p3) * t2 +
                (-p0 + 3f * p1 - 3f * p2 + p3) * t3);
        }

        static float CatmullRom(float p0, float p1, float p2, float p3, float t) {
            float t2 = t * t;
            float t3 = t2 * t;
            return 0.5f * (
                (2f * p1) +
                (-p0 + p2) * t +
                (2f * p0 - 5f * p1 + 4f * p2 - p3) * t2 +
                (-p0 + 3f * p1 - 3f * p2 + p3) * t3);
        }
    }
}
