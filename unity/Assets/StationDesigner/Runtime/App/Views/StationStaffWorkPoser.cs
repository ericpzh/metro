using System;
using Metro.Build;
using UnityEngine;

namespace Metro.App.Views {
    /// <summary>
    /// Cached bone references on one instantiated staff rig so procedural
    /// work poses (<see cref="StationStaffWorkPoser"/>) apply without per-frame hierarchy walks.
    /// </summary>
    public sealed class StaffRigBones {
        public Transform RigRoot;
        public Transform Chest;
        public Transform Head;
        public Transform RightArm;
        public Transform RightForearm;
        public Transform RightWrist;
        public Transform LeftArm;
        public Transform LeftForearm;
        public Transform LeftWrist;

        // Bind-space local wrist offsets in Forearm local frame (from imported-base.js, X-mirrored for Unity).
        public static readonly Vector3 RightWristLocal = new Vector3(0.2540256f, -0.2879472f, 0f);
        public static readonly Vector3 LeftWristLocal = new Vector3(-0.2539292f, -0.2880326f, 0f);
        public const float ArmLength = 0.7749667f;

        public Vector3 WristLocalOffset(int side) {
            var wrist = side < 0 ? RightWrist : LeftWrist;
            if (wrist != null) return wrist.localPosition;
            return side < 0 ? RightWristLocal : LeftWristLocal;
        }

        public float EffectiveArmLength(int side) {
            var fore = side < 0 ? RightForearm : LeftForearm;
            var wrist = side < 0 ? RightWrist : LeftWrist;
            if (fore != null && wrist != null) {
                float len = fore.localPosition.magnitude + wrist.localPosition.magnitude;
                if (len > 0.1f) return len;
            }
            return ArmLength;
        }

        public static StaffRigBones Bind(Transform rigRoot) {
            var bones = new StaffRigBones { RigRoot = rigRoot };
            if (rigRoot == null) return bones;
            foreach (var t in rigRoot.GetComponentsInChildren<Transform>(true)) {
                switch (t.name) {
                    case "Chest": bones.Chest = t; break;
                    case "Head": bones.Head = t; break;
                    case "RightArm": bones.RightArm = t; break;
                    case "RightForearm": bones.RightForearm = t; break;
                    case "RightWrist": bones.RightWrist = t; break;
                    case "LeftArm": bones.LeftArm = t; break;
                    case "LeftForearm": bones.LeftForearm = t; break;
                    case "LeftWrist": bones.LeftWrist = t; break;
                }
            }
            return bones;
        }
    }

    /// <summary>
    /// Port of <c>model/src/animation/staff-work.js</c> + <c>solveLimb</c>
    /// (<c>model/src/animation/interactions.js</c>): poses the staff rig for
    /// all 14 staff occupations on top of the <c>Sit</c> / <c>Wait</c>
    /// base clips, with zero additional animation-atlas assets.
    /// </summary>
    public static class StationStaffWorkPoser {
        public const float SeatedBaseTime = 5.0f;

        static float Smooth(float a, float b, float t) {
            float v = Mathf.Clamp01((t - a) / (b - a));
            return v * v * (3f - 2f * v);
        }

        static float Gesture(float time, float start, float end) =>
            Smooth(start, start + 0.45f, time) * (1f - Smooth(end - 0.45f, end, time));

        static float Taps(float time, float start, float beats, float interval) {
            float beat = (time - start) / interval;
            if (beat <= 0f || beat >= beats) return 0f;
            float s = Mathf.Sin(Mathf.PI * (beat - Mathf.Floor(beat)));
            return s * s;
        }

        /// <summary>
        /// Deterministic hash matching <c>game/src/sim/rng.ts:hashString</c> (FNV-1a 32-bit)
        /// for clip phase offsets and patrol stagger.
        /// </summary>
        public static uint HashString(string text) {
            uint h = 2166136261u;
            if (text != null) {
                for (int i = 0; i < text.Length; i++) {
                    h ^= text[i];
                    h *= 16777619u;
                }
            }
            return h;
        }

        public static double WorkPhase(string id, StaffTask clip) {
            double duration = StaffRoleNames.ClipDuration(clip);
            return HashString((id ?? "") + ":" + StaffRoleNames.ClipName(clip)) / 4294967296.0 * duration;
        }

        /// <summary>
        /// Apply one staff-work occupation pose onto a rig whose base clip (<c>Sit</c> at 5 s
        /// for seated tasks, <c>Wait</c> at 0 s for standing tasks) has just been sampled.
        /// </summary>
        public static void ApplyOverlay(StaffRigBones bones, StaffTask task, float timeSeconds) {
            if (bones == null || bones.RigRoot == null || task == StaffTask.None) return;

            float duration = (float)StaffRoleNames.ClipDuration(task);
            float t = duration > 0f ? Mathf.Repeat(timeSeconds, duration) : 0f;
            if (task == StaffTask.Bin || task == StaffTask.Door) {
                t = Mathf.Clamp(timeSeconds, 0f, duration);
            }
            bool seated = StaffRoleNames.IsSeatedClip(task);

            // Reset head & chest relative to the sampled base clip, matching staff-work.js.
            if (bones.Chest != null) bones.Chest.localRotation = Quaternion.identity;
            if (bones.Head != null) bones.Head.localRotation = Quaternion.identity;

            // Capture rest wrist target & elbow bend pole in rig-local space before rotating torso.
            CaptureRest(bones, side: -1, seated, out var rightRestWrist, out var rightRestBend);
            CaptureRest(bones, side: 1, seated, out var leftRestWrist, out var leftRestBend);

            float chestRx = 0f, chestRy = 0f;
            float headRx = 0f, headRy = 0f;
            bool hasRight = false, hasLeft = false;
            Vector3 rightTargetThree = Vector3.zero, leftTargetThree = Vector3.zero;
            float rightAmount = 0f, leftAmount = 0f;

            void Aim(int side, float x, float y, float z, float amount) {
                if (side < 0) {
                    hasRight = true;
                    rightTargetThree = new Vector3(x, y, z);
                    rightAmount = amount;
                } else {
                    hasLeft = true;
                    leftTargetThree = new Vector3(x, y, z);
                    leftAmount = amount;
                }
            }

            switch (task) {
                case StaffTask.ScreeningDesk: {
                    float check = Gesture(t, 0.5f, 4.3f);
                    headRx = 0.20f * check;
                    headRy = 0.36f * Gesture(t, 4.6f, 7.2f);
                    Aim(-1, -0.09f, 0.87f - 0.033f * Taps(t, 1.2f, 5f, 0.34f), 0.22f, check);
                    Aim(1, 0.23f, 0.87f - 0.03f * Taps(t, 2.2f, 2f, 0.5f), 0.23f, check);
                    break;
                }
                case StaffTask.Scanner: {
                    float guide = Gesture(t, 1f, 4.9f);
                    chestRx = 0.22f * guide;
                    headRx = 0.26f * guide;
                    headRy = -0.33f * guide;
                    Aim(1, 0.27f + 0.25f * Smooth(2f, 4f, t), 0.91f, 0.38f, guide);
                    Aim(-1, -0.18f, 1.08f, 0.26f, guide * 0.8f);
                    break;
                }
                case StaffTask.Detector: {
                    float wave = Gesture(t, 1.4f, 4.7f);
                    headRy = -0.40f * Gesture(t, 0.4f, 2f) + 0.42f * Gesture(t, 4.5f, 6.5f);
                    Aim(1, 0.35f - 0.20f * Smooth(2f, 3.9f, t), 1.24f, 0.34f + 0.12f * Smooth(2f, 3.9f, t), wave);
                    break;
                }
                case StaffTask.TicketBooth: {
                    float typing = Gesture(t, 0.4f, 7.3f), glance = Gesture(t, 4.1f, 6.2f);
                    headRx = 0.18f * typing - 0.16f * glance;
                    headRy = 0.12f * glance - 0.08f * Gesture(t, 0.8f, 3.6f);
                    Aim(-1, -0.10f, 0.86f - 0.032f * Taps(t, 0.9f, 10f, 0.46f), 0.24f, typing);
                    Aim(1, 0.04f, 0.86f - 0.030f * Taps(t, 1.08f, 10f, 0.46f), 0.24f, typing);
                    break;
                }
                case StaffTask.HelpDesk: {
                    float typing = Gesture(t, 0.4f, 8.2f), greet = Gesture(t, 4.4f, 7.1f);
                    headRx = 0.17f * typing - 0.18f * greet;
                    headRy = 0.22f * greet - 0.10f * Gesture(t, 0.9f, 3.8f);
                    Aim(-1, -0.10f, 0.86f - 0.032f * Taps(t, 0.9f, 11f, 0.48f), 0.24f, typing);
                    Aim(1, 0.04f, 0.86f - 0.030f * Taps(t, 1.1f, 11f, 0.48f), 0.24f, typing);
                    break;
                }
                case StaffTask.Driver: {
                    float panel = Gesture(t, 1f, 5.4f), check = Gesture(t, 5.4f, 8.4f);
                    chestRx = 0.17f * panel;
                    headRx = 0.29f * panel;
                    headRy = 0.38f * check;
                    Aim(-1, -0.17f, 0.95f, 0.44f, 0.8f + 0.2f * panel);
                    Aim(1, 0.10f, 0.92f - 0.047f * Taps(t, 2.1f, 2f, 0.65f), 0.48f, panel);
                    break;
                }
                case StaffTask.ExpressDriver: {
                    float panel = Gesture(t, 1f, 5.4f), check = Gesture(t, 5.4f, 8.4f);
                    chestRx = 0.31f * panel;
                    headRx = 0.31f * panel;
                    headRy = 0.40f * check;
                    Aim(-1, -0.18f, 0.93f, 0.27f, 0.85f);
                    Aim(1, 0.09f, 0.95f - 0.04f * Taps(t, 2.1f, 2f, 0.65f), 0.65f, panel);
                    break;
                }
                case StaffTask.Checkout: {
                    float scan = Gesture(t, 0.7f, 3.7f), reg = Gesture(t, 3.6f, 6.8f);
                    headRx = 0.29f * (scan + reg);
                    chestRx = 0.11f * scan;
                    Aim(1, 0.37f - 0.22f * Smooth(1.6f, 2.8f, t), 1.14f, 0.54f, scan);
                    Aim(-1, 0.01f, 1.16f - 0.038f * Taps(t, 4.2f, 4f, 0.38f), 0.45f, reg);
                    break;
                }
                case StaffTask.Counter: {
                    float serve = Gesture(t, 0.6f, 4.2f), check = Gesture(t, 4.4f, 7f);
                    chestRx = 0.17f * serve;
                    headRx = 0.19f * serve + 0.27f * check;
                    Aim(1, 0.17f, 1.14f, 0.35f + 0.19f * Smooth(1.7f, 3.3f, t), serve);
                    Aim(-1, -0.13f, 1.13f - 0.036f * Taps(t, 5f, 3f, 0.41f), 0.36f, check);
                    break;
                }
                case StaffTask.Office: {
                    float typing = Gesture(t, 0.5f, 6.9f), mouse = Gesture(t, 3.8f, 6.5f);
                    headRx = 0.20f * typing;
                    headRy = 0.22f * mouse - 0.16f * Gesture(t, 0.5f, 3.6f);
                    Aim(-1, -0.08f, 0.87f - 0.035f * Taps(t, 1f, 9f, 0.49f), 0.23f, typing);
                    Aim(1, 0.13f + 0.09f * mouse, 0.87f - 0.032f * Taps(t, 1.16f, 9f, 0.49f), 0.23f + 0.026f * mouse, typing);
                    break;
                }
                case StaffTask.Cabinet: {
                    float inspect = Gesture(t, 0.6f, 2.6f), adjust = Gesture(t, 2.6f, 7.7f);
                    headRx = -0.29f * inspect + 0.09f * adjust;
                    chestRx = 0.11f * adjust;
                    Aim(1, 0.18f + 0.04f * Taps(t, 3.6f, 4f, 0.66f), 1.27f + 0.04f * Taps(t, 3.4f, 4f, 0.66f), 0.37f, adjust);
                    Aim(-1, -0.17f, 1.41f, 0.35f, adjust);
                    break;
                }
                case StaffTask.Inspection: {
                    float inspect = Gesture(t, 0.7f, 4.1f), check = Gesture(t, 4.4f, 7.8f);
                    headRx = 0.33f * inspect - 0.22f * check;
                    headRy = 0.50f * check;
                    Aim(-1, -0.16f, 0.99f, 0.34f, inspect);
                    Aim(1, -0.02f, 1.02f + 0.045f * Taps(t, 1.7f, 3f, 0.50f), 0.34f, inspect);
                    break;
                }
                case StaffTask.Bin: {
                    float wipe = Gesture(t, 1f, 4f);
                    chestRx = 0.45f * wipe;
                    headRx = 0.25f * wipe;
                    Aim(1, 0.15f + 0.15f * Mathf.Sin((t - 1f) * Mathf.PI * 2f / 1.3f), 0.94f, 0.49f, wipe);
                    Aim(-1, -0.21f, 1.0f, 0.38f, wipe);
                    break;
                }
                case StaffTask.Door: {
                    float push = Smooth(0f, 0.38f, t) * (1f - Smooth(0.62f, 0.9f, t));
                    chestRx = 0.16f * push;
                    headRx = 0.13f * push;
                    Aim(1, 0.16f, 1.14f, 0.46f, push);
                    break;
                }
            }

            if (bones.Chest != null) {
                bones.Chest.localRotation = ThreeEulerXYToUnity(chestRx, chestRy);
            }
            if (bones.Head != null) {
                bones.Head.localRotation = ThreeEulerXYToUnity(headRx, headRy);
            }

            if (hasRight && rightAmount > 1e-4f && bones.RightArm != null && bones.RightForearm != null) {
                var targetRig = Vector3.Lerp(rightRestWrist, ThreePointToUnityRig(rightTargetThree), rightAmount);
                var goalBend = ThreeDirToUnityRig(new Vector3(-0.28f, -1f, -0.22f).normalized);
                var bend = Vector3.Lerp(rightRestBend, goalBend, rightAmount);
                if (bend.sqrMagnitude > 1e-8f) bend.Normalize();
                SolveLimbInRigSpace(bones.RigRoot, bones.RightArm, bones.RightForearm, bones.WristLocalOffset(-1), targetRig, bend);
            }

            if (hasLeft && leftAmount > 1e-4f && bones.LeftArm != null && bones.LeftForearm != null) {
                var targetRig = Vector3.Lerp(leftRestWrist, ThreePointToUnityRig(leftTargetThree), leftAmount);
                var goalBend = ThreeDirToUnityRig(new Vector3(0.28f, -1f, -0.22f).normalized);
                var bend = Vector3.Lerp(leftRestBend, goalBend, leftAmount);
                if (bend.sqrMagnitude > 1e-8f) bend.Normalize();
                SolveLimbInRigSpace(bones.RigRoot, bones.LeftArm, bones.LeftForearm, bones.WristLocalOffset(1), targetRig, bend);
            }
        }

        static Quaternion ThreeEulerXYToUnity(float rxRad, float ryRad) {
            // Three.js default XYZ Euler -> X-mirrored Unity left-handed rotation:
            // Rx(+rx) stays +rx about Unity +X; Ry(+ry) mirrors to -ry about Unity +Y.
            return Quaternion.AngleAxis(rxRad * Mathf.Rad2Deg, Vector3.right) *
                   Quaternion.AngleAxis(-ryRad * Mathf.Rad2Deg, Vector3.up);
        }

        static Vector3 ThreePointToUnityRig(Vector3 p) => new Vector3(-p.x, p.y, p.z);
        static Vector3 ThreeDirToUnityRig(Vector3 d) => new Vector3(-d.x, d.y, d.z);

        static void CaptureRest(StaffRigBones bones, int side, bool seated, out Vector3 restWristRig, out Vector3 restBendRig) {
            var arm = side < 0 ? bones.RightArm : bones.LeftArm;
            var fore = side < 0 ? bones.RightForearm : bones.LeftForearm;
            var wristLocal = bones.WristLocalOffset(side);
            if (arm == null || fore == null || bones.RigRoot == null) {
                restWristRig = Vector3.zero;
                restBendRig = Vector3.down;
                return;
            }
            var inv = bones.RigRoot.worldToLocalMatrix;
            Vector3 shoulder = inv.MultiplyPoint3x4(arm.position);
            Vector3 elbow = inv.MultiplyPoint3x4(fore.position);
            if (seated) {
                restWristRig = inv.MultiplyPoint3x4(fore.TransformPoint(wristLocal));
            } else {
                // relaxedArmTarget in Three.js: (s * 0.26, -0.90, 0.06) * armLength -> Unity X-mirrored: (-s * 0.26, -0.90, 0.06) * armLength
                restWristRig = shoulder + new Vector3(-side * 0.26f, -0.90f, 0.06f) * bones.EffectiveArmLength(side);
            }
            Vector3 axis = restWristRig - shoulder;
            if (axis.sqrMagnitude > 1e-8f) axis.Normalize();
            Vector3 toElbow = elbow - shoulder;
            Vector3 perp = toElbow - axis * Vector3.Dot(toElbow, axis);
            restBendRig = perp.sqrMagnitude > 1e-8f ? perp.normalized : Vector3.down;
        }

        static void SolveLimbInRigSpace(
            Transform rigRoot,
            Transform root,
            Transform mid,
            Vector3 endLocalOnMid,
            Vector3 targetRig,
            Vector3 bendRig) {
            var inv = rigRoot.worldToLocalMatrix;
            Vector3 PointRig(Transform t) => inv.MultiplyPoint3x4(t.position);
            Vector3 EndRig() => inv.MultiplyPoint3x4(mid.TransformPoint(endLocalOnMid));
            Quaternion RotRig(Transform t) => Quaternion.Inverse(rigRoot.rotation) * t.rotation;

            Vector3 a = PointRig(root);
            Vector3 b = PointRig(mid);
            Vector3 c = EndRig();
            float l1 = Vector3.Distance(a, b);
            float l2 = Vector3.Distance(b, c);
            if (l1 < 1e-4f || l2 < 1e-4f) return;

            Vector3 delta = targetRig - a;
            float rawLen = delta.magnitude;
            if (rawLen < 1e-5f) return;
            float d = Mathf.Clamp(rawLen, Mathf.Abs(l1 - l2) + 0.0001f, l1 + l2 - 0.0001f);
            Vector3 axis = delta / rawLen;
            float along = (l1 * l1 - l2 * l2 + d * d) / (2f * d);
            Vector3 normal = bendRig - axis * Vector3.Dot(bendRig, axis);
            if (normal.sqrMagnitude < 1e-8f) return;
            normal.Normalize();
            float h = Mathf.Sqrt(Mathf.Max(0f, l1 * l1 - along * along));
            Vector3 elbow = a + axis * along + normal * h;

            void AimBone(Transform bone, Vector3 childPosRig, Vector3 goalPosRig) {
                Vector3 from = PointRig(bone);
                Vector3 oldDir = childPosRig - from;
                Vector3 newDir = goalPosRig - from;
                if (oldDir.sqrMagnitude < 1e-8f || newDir.sqrMagnitude < 1e-8f) return;
                oldDir.Normalize();
                newDir.Normalize();
                Quaternion deltaQ = Quaternion.FromToRotation(oldDir, newDir);
                Quaternion desiredRig = deltaQ * RotRig(bone);
                Quaternion parentRig = bone.parent != null ? RotRig(bone.parent) : Quaternion.identity;
                bone.localRotation = Quaternion.Inverse(parentRig) * desiredRig;
            }

            AimBone(root, PointRig(mid), elbow);
            AimBone(mid, EndRig(), a + axis * d);
        }
    }
}
