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

            public ViewRecommendation(int activeLevel, bool hideGround) {
                ActiveLevel = activeLevel;
                HideGround = hideGround;
            }
        }

        public const float DefaultLoopDurationSeconds = 36f;

        static readonly Waypoint[] TanweiWaypoints = {
            new Waypoint(new Vector3(58f, -42f, 34f), new Vector3(10f, 4f, 8f), 44f),
            new Waypoint(new Vector3(36f, -54f, 22f), new Vector3(12f, 2f, 5f), 44f),
            new Waypoint(new Vector3(-38f, -24f, 26f), new Vector3(10f, 8f, 9f), 44f),
            new Waypoint(new Vector3(-42f, 62f, 38f), new Vector3(10f, 14f, 6f), 44f),
            new Waypoint(new Vector3(54f, 58f, 32f), new Vector3(12f, 8f, 8f), 44f),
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
        public float ElapsedSeconds { get; private set; }
        public float LoopDurationSeconds { get; set; } = DefaultLoopDurationSeconds;

        public void Start(string demoId, bool resetElapsed = true) {
            string normalized = NormalizeDemoId(demoId);
            bool changed = !string.Equals(DemoId, normalized, StringComparison.Ordinal);
            DemoId = normalized;
            Active = true;
            if (resetElapsed || changed) ElapsedSeconds = 0f;
        }

        public void Stop() {
            Active = false;
            ElapsedSeconds = 0f;
        }

        public static string NormalizeDemoId(string demoId) {
            if (string.IsNullOrWhiteSpace(demoId)) return "";
            string clean = demoId.Trim().ToLowerInvariant();
            if (clean.StartsWith("demo:", StringComparison.Ordinal)) clean = clean.Substring(5);
            return clean;
        }

        public static ViewRecommendation RecommendedViewForDemo(string demoId) {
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
            var pose = Evaluate(DemoId, ElapsedSeconds, stationBounds, LoopDurationSeconds);
            camera.SetPose(pose.Position, pose.Target, pose.Fov, StationProjection.Perspective);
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
