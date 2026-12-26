using System;
using System.Collections.Generic;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.Editor {
    /// <summary>
    /// Pure procedural legacy <see cref="AnimationClip"/> baker for the 22 core bones of the runtime anime
    /// skeleton (<see cref="AnimePeopleCatalogue.RuntimeBoneNames"/>). Generates all 49 clips
    /// matching <see cref="PassengerAppearance.ClipName"/> with zero dependency on any external
    /// FBX or review-only asset.
    /// </summary>
    internal static class AnimePeopleClipBaker {
        // TurnaroundPassenger.World negates X (157 - p.x), so Left is at -X (s=-1, i=0) and Right is at +X (s=+1, i=1).
        static readonly string[] Sides = { "Left", "Right" };

        /// <summary>Canonical 49 clip names in <c>PassengerAppearance</c> order.</summary>
        public static readonly string[] AllClipNames = BuildClipNameTable();

        static string[] BuildClipNameTable() {
            var list = new List<string>(49) { "Idle", "WalkSlow", "Walk", "WalkFast" };
            for (int a = 1; a < PassengerAppearance.ActivityNames.Length; a++) {
                var act = (PassengerActivity)a;
                list.Add(PassengerAppearance.ClipName(act, 1, 0));
                list.Add(PassengerAppearance.ClipName(act, 1, 1));
                list.Add(PassengerAppearance.ClipName(act, 1, 2));
            }
            return list.ToArray();
        }

        public static float ClipDuration(string clipName) {
            switch (clipName) {
                case "Idle": return 4.0f;
                case "WalkSlow":
                case "Walk":
                case "WalkFast": return 1.12f;
                default: {
                    int split = clipName.IndexOf('_');
                    string baseName = split < 0 ? clipName : clipName.Substring(0, split);
                    switch (baseName) {
                        case "Sit": return 10f;
                        case "Shop": return 9f;
                        case "Ticket": return 10f;
                        case "Vending": return 10f;
                        case "QR": return 8f;
                        case "Card": return 8f;
                        case "Escalator": return 10f;
                        case "EscalatorLeft": return 10f;
                        case "Lift": return 9f;
                        case "Toilet": return 10f;
                        case "Wash": return 10f;
                        case "Door": return 10f;
                        case "Wait": return 12f;
                        case "Queue": return 12f;
                        default: return 10f;
                    }
                }
            }
        }

        public static AnimationClip[] BakeBodyClips(AnimePersonBody body) {
            var root = new GameObject("ClipBake_" + body);
            try {
                var (bones, _) = TurnaroundPassenger.BuildRuntimeRigHierarchy(body, root.transform);
                var rig = new RuntimeRig(root.transform, bones, body);
                var clips = new AnimationClip[AllClipNames.Length];
                for (int i = 0; i < AllClipNames.Length; i++) {
                    clips[i] = BakeOneClip(rig, body, AllClipNames[i]);
                }
                return clips;
            } finally {
                UnityEngine.Object.DestroyImmediate(root);
            }
        }

        static AnimationClip BakeOneClip(RuntimeRig rig, AnimePersonBody body, string clipName) {
            float duration = ClipDuration(clipName);
            bool loop = clipName == "Idle" || clipName == "WalkSlow" || clipName == "Walk" ||
                        clipName == "WalkFast" || clipName == "Wait" || clipName == "Queue";
            int steps = clipName.StartsWith("Walk", StringComparison.Ordinal) ? 24
                : clipName == "Idle" ? 24
                : clipName.StartsWith("Escalator", StringComparison.Ordinal) ? 24
                : clipName.StartsWith("Wash", StringComparison.Ordinal) ? 48
                : clipName.StartsWith("Card", StringComparison.Ordinal) || clipName.StartsWith("QR", StringComparison.Ordinal) ? 32
                : 24;

            var clip = new AnimationClip {
                name = clipName,
                legacy = true,
                wrapMode = loop ? WrapMode.Loop : WrapMode.ClampForever,
            };

            // Finger poses depend on the live interaction and are applied after sampling.
            int boneCount = AnimePeopleCatalogue.ClipBoneCount;
            var paths = rig.Paths;
            var posX = new Keyframe[steps + 1];
            var posY = new Keyframe[steps + 1];
            var posZ = new Keyframe[steps + 1];
            var rotX = new Keyframe[boneCount][];
            var rotY = new Keyframe[boneCount][];
            var rotZ = new Keyframe[boneCount][];
            var rotW = new Keyframe[boneCount][];
            for (int b = 0; b < boneCount; b++) {
                rotX[b] = new Keyframe[steps + 1];
                rotY[b] = new Keyframe[steps + 1];
                rotZ[b] = new Keyframe[steps + 1];
                rotW[b] = new Keyframe[steps + 1];
            }

            for (int f = 0; f <= steps; f++) {
                float cycle = (float)f / steps;
                float time = cycle * duration;
                rig.Sample(clipName, cycle, duration);

                var hipPos = rig.Bones[0].localPosition;
                posX[f] = new Keyframe(time, hipPos.x);
                posY[f] = new Keyframe(time, hipPos.y);
                posZ[f] = new Keyframe(time, hipPos.z);

                for (int b = 0; b < boneCount; b++) {
                    var q = rig.Bones[b].localRotation;
                    if (f > 0) {
                        // Enforce continuous quaternion hemisphere so keyframe reduction never flips signs.
                        float dot = q.x * rotX[b][f - 1].value + q.y * rotY[b][f - 1].value +
                                    q.z * rotZ[b][f - 1].value + q.w * rotW[b][f - 1].value;
                        if (dot < 0f) q = new Quaternion(-q.x, -q.y, -q.z, -q.w);
                    }
                    rotX[b][f] = new Keyframe(time, q.x);
                    rotY[b][f] = new Keyframe(time, q.y);
                    rotZ[b][f] = new Keyframe(time, q.z);
                    rotW[b][f] = new Keyframe(time, q.w);
                }
            }

            clip.SetCurve(paths[0], typeof(Transform), "m_LocalPosition.x", ReduceCurve(posX, 5e-4f));
            clip.SetCurve(paths[0], typeof(Transform), "m_LocalPosition.y", ReduceCurve(posY, 5e-4f));
            clip.SetCurve(paths[0], typeof(Transform), "m_LocalPosition.z", ReduceCurve(posZ, 5e-4f));

            // Always bind every bone on every clip (2 keyframes if static) so switching between
            // any two clips (e.g. Sit -> Idle or Walk -> Wait) resets every joint cleanly.
            for (int b = 0; b < boneCount; b++) {
                clip.SetCurve(paths[b], typeof(Transform), "m_LocalRotation.x", ReduceCurve(rotX[b], 1.2e-3f));
                clip.SetCurve(paths[b], typeof(Transform), "m_LocalRotation.y", ReduceCurve(rotY[b], 1.2e-3f));
                clip.SetCurve(paths[b], typeof(Transform), "m_LocalRotation.z", ReduceCurve(rotZ[b], 1.2e-3f));
                clip.SetCurve(paths[b], typeof(Transform), "m_LocalRotation.w", ReduceCurve(rotW[b], 1.2e-3f));
            }
            clip.EnsureQuaternionContinuity();
            return clip;
        }

        static AnimationCurve ReduceCurve(Keyframe[] keys, float eps) {
            int n = keys.Length;
            if (n <= 2) return new AnimationCurve(keys);
            float v0 = keys[0].value;
            bool constant = true;
            for (int i = 1; i < n; i++) {
                if (Abs(keys[i].value - v0) > eps * 0.25f) { constant = false; break; }
            }
            if (constant) {
                var a = new Keyframe(keys[0].time, v0, 0f, 0f);
                var b = new Keyframe(keys[n - 1].time, v0, 0f, 0f);
                return new AnimationCurve(a, b);
            }
            // Douglas-Peucker pruning keeps peaks and smooth transitions while dropping redundant collinear keys.
            var keep = new bool[n];
            keep[0] = true;
            keep[n - 1] = true;
            MarkEssential(keys, 0, n - 1, eps, keep);
            int count = 0;
            for (int i = 0; i < n; i++) if (keep[i]) count++;
            var reduced = new Keyframe[count];
            int idx = 0;
            for (int i = 0; i < n; i++) if (keep[i]) reduced[idx++] = keys[i];
            var curve = new AnimationCurve(reduced);
            for (int i = 0; i < curve.length; i++) curve.SmoothTangents(i, 0f);
            return curve;
        }

        static void MarkEssential(Keyframe[] keys, int start, int end, float eps, bool[] keep) {
            if (end <= start + 1) return;
            float t0 = keys[start].time, v0 = keys[start].value;
            float dt = keys[end].time - t0;
            float dv = keys[end].value - v0;
            float maxErr = 0f;
            int split = -1;
            for (int i = start + 1; i < end; i++) {
                float u = dt > 1e-6f ? (keys[i].time - t0) / dt : 0f;
                float err = Abs(keys[i].value - (v0 + dv * u));
                if (err > maxErr) { maxErr = err; split = i; }
            }
            if (split >= 0 && maxErr > eps) {
                keep[split] = true;
                MarkEssential(keys, start, split, eps, keep);
                MarkEssential(keys, split, end, eps, keep);
            }
        }

        sealed class RuntimeRig {
            public readonly Transform Root;
            public readonly Transform[] Bones;
            public readonly string[] Paths;
            readonly Dictionary<string, Transform> map = new(StringComparer.Ordinal);
            readonly Vector3[] restPos;
            readonly Vector3 hipsRest;
            readonly float hipHeight, scale, ratio, ankleY, handScale;
            readonly bool isChild;
            readonly Quaternion[] handFrame = new Quaternion[2];

            public RuntimeRig(Transform root, Transform[] bones, AnimePersonBody body) {
                Root = root;
                Bones = bones;
                Paths = new string[bones.Length];
                restPos = new Vector3[bones.Length];
                for (int i = 0; i < bones.Length; i++) {
                    map[bones[i].name] = bones[i];
                    restPos[i] = bones[i].localPosition;
                    Paths[i] = RelativePath(root, bones[i]);
                }
                hipsRest = map["Hips"].localPosition;
                hipHeight = hipsRest.y;
                scale = hipHeight / (412f * TurnaroundPassenger.Pixel) * TurnaroundPassenger.Scale;
                ratio = scale / TurnaroundPassenger.Scale;
                ankleY = map["LeftFoot"].position.y;
                handScale = map["LeftCarry"].localPosition.magnitude / 0.07914f;
                isChild = AnimeHairCatalog.IsChild(body);
                for (int i = 0; i < 2; i++) {
                    int start = i == 0 ? 22 : 36;
                    var across = (bones[start + 11].localPosition - bones[start + 2].localPosition).normalized;
                    var along = bones[start + 3].localPosition.normalized;
                    handFrame[i] = Quaternion.Inverse(Quaternion.LookRotation(along, across));
                }
            }

            Transform J(string name) => map[name];

            static string RelativePath(Transform root, Transform node) {
                var stack = new Stack<string>();
                for (var cur = node; cur != null && cur != root; cur = cur.parent) stack.Push(cur.name);
                return string.Join("/", stack);
            }

            void Reset() {
                for (int i = 0; i < Bones.Length; i++) {
                    Bones[i].localPosition = restPos[i];
                    Bones[i].localRotation = Quaternion.identity;
                }
            }

            public void Sample(string clipName, float cycle, float duration) {
                Reset();
                float t = cycle * 2f * PI;
                if (clipName == "WalkSlow" || clipName == "Walk" || clipName == "WalkFast") {
                    float stride = clipName == "WalkSlow" ? 1.008f : clipName == "WalkFast" ? 1.568f : 1.288f;
                    Walk(cycle, stride * scale);
                    FollowThrough(cycle, walking: true, sit: 0f);
                    KeepCarryUpright(cycle, walking: true);
                    return;
                }
                if (clipName == "Idle") {
                    IdlePose(t);
                    FollowThrough(cycle, walking: false, sit: 0f);
                    KeepCarryUpright(cycle, walking: false);
                    return;
                }
                ActivityPose(clipName, cycle, duration);
                KeepCarryUpright(cycle, walking: clipName.StartsWith("Card", StringComparison.Ordinal) || clipName.StartsWith("QR", StringComparison.Ordinal));
            }

            void Walk(float cycle, float stride) {
                float t = cycle * 2f * PI;
                float energy = stride / (1.288f * scale);
                var pelvis = J("Hips");
                float transfer = Sin(t - .18f);
                pelvis.localPosition = hipsRest + scale * new Vector3(-.026f * transfer, -.029f - .025f * Cos(2f * t - .57f), 0f);
                pelvis.localRotation = Quaternion.Euler(0f, 6.3f * energy * Cos(t - .08f), -2.3f * transfer);
                J("Chest").rotation = Quaternion.Euler(3f + .65f * Sin(2f * t - .28f), -5.7f * energy * Cos(t - .23f), 1.75f * transfer);
                J("Head").rotation = Quaternion.Euler(1.25f + .9f * Sin(2f * t - .7f), -1.6f * Cos(t - .39f), .75f * transfer);

                Vector3 FootGoal(int i, out Quaternion roll) {
                    float phase = Repeat(cycle + i * .5f, 1f);
                    float swing = Clamp01((phase - .58f) / .42f);
                    float pitch = energy * (-12f + 12f * SmoothStep(0f, 1f, phase / .115f)
                        + 34f * SmoothStep(0f, 1f, (phase - .405f) / .245f)
                        - 46f * SmoothStep(0f, 1f, (phase - .65f) / .305f));
                    float s = 2f * i - 1f;
                    var toeOut = Quaternion.Euler(0f, s * 4f, 0f);
                    roll = toeOut * Quaternion.Euler(pitch, 0f, 0f);
                    float contact = pitch > 0f ? .1416f : -.0389f;
                    var pivot = new Vector3(0f, -ankleY, contact * scale);
                    float lift = .055f * energy * Pow(Sin(PI * swing), 2f) * (1.42f - .97f * swing);
                    float step = SmoothStep(0f, 1f, swing);
                    return new Vector3(
                        s * (.058f + .014f * Sin(PI * swing)) * scale,
                        ankleY + lift * scale,
                        stride * (.279f - phase + step)) + toeOut * pivot - roll * pivot;
                }

                for (int i = 0; i < 2; i++) {
                    string side = Sides[i];
                    var d = J(side + "Thigh").position - FootGoal(i, out _);
                    float reach = J(side + "Leg").localPosition.magnitude + J(side + "Foot").localPosition.magnitude - .003f * scale;
                    float excess = d.y - Sqrt(Max(0f, reach * reach - d.x * d.x - d.z * d.z));
                    pelvis.position -= Vector3.up * (.5f * (excess + Sqrt(excess * excess + .000094f * scale * scale)));
                }

                for (int i = 0; i < 2; i++) {
                    var goal = FootGoal(i, out var roll);
                    PlaceFoot(i, goal, roll);
                    float s = 2f * i - 1f;
                    string side = Sides[i];
                    var arm = J(side + "Arm");
                    var fore = J(side + "Forearm");
                    var wrist = J(side + "Wrist");
                    float swing = s * energy * Cos(t - .25f);
                    float spread = .17f;
                    arm.rotation = Quaternion.FromToRotation(fore.localPosition, new Vector3(s * spread, -1f, .32f * swing - .13f));
                    fore.rotation = Quaternion.FromToRotation(wrist.localPosition, new Vector3(s * (spread - .09f), -1f, .165f + .36f * s * energy * Cos(t - .51f)));
                }
            }

            void IdlePose(float t) {
                var pelvis = J("Hips");
                float weight = Sin(t - .4f);
                pelvis.localPosition = hipsRest + new Vector3(.032f + .012f * weight, -.016f - .004f * Cos(t), .010f) * scale;
                pelvis.localRotation = Quaternion.Euler(0f, -5f + 2.5f * weight, 2.8f + weight);
                J("Chest").localRotation = Quaternion.Euler(1.4f + 1.1f * Cos(t), 6f + 3.5f * weight, -3.8f - 1.5f * weight);
                J("Head").localRotation = Quaternion.Euler(2.5f * Cos(t - .4f), -7f * weight, 2.5f * Sin(t - .6f));
                for (int i = 0; i < 2; i++) {
                    float s = 2f * i - 1f;
                    PlaceFoot(i, new Vector3(s * (i == 0 ? .102f : .074f) * scale, ankleY, -.058f * s * scale),
                        Quaternion.Euler(0f, s * 9f, 0f));
                    string side = Sides[i];
                    var arm = J(side + "Arm");
                    var fore = J(side + "Forearm");
                    var wrist = J(side + "Wrist");
                    arm.rotation = Quaternion.FromToRotation(fore.localPosition, new Vector3(s * .15f, -1f, -.07f + .03f * weight * s));
                    fore.rotation = Quaternion.FromToRotation(wrist.localPosition, new Vector3(s * .06f, -1f, .16f + .03f * Cos(t)));
                }
            }

            void ActivityPose(string clipName, float cycle, float duration) {
                int split = clipName.IndexOf('_');
                string action = split < 0 ? clipName : clipName.Substring(0, split);
                bool gate = action == "QR" || action == "Card";
                bool rail = action == "Escalator" || action == "EscalatorLeft";
                bool seat = action == "Sit" || action == "Toilet";
                bool wash = action == "Wash";
                bool waiting = action == "Wait" || action == "Queue";
                bool left = split < 0
                    ? action == "EscalatorLeft" || (!rail && !gate)
                    : clipName.EndsWith("_Left", StringComparison.Ordinal);
                float t = cycle * 2f * PI;

                // Pure analytical envelopes matching station activity timings (no external FBX clip needed).
                float sit = seat
                    ? SmoothStep(0f, 1f, InverseLerp(.04f, .22f, cycle)) * (1f - SmoothStep(0f, 1f, InverseLerp(.78f, .96f, cycle)))
                    : 0f;
                float reach;
                if (seat || waiting) {
                    reach = 0f;
                } else if (rail) {
                    // 4 consecutive 6-frame bands matching PassengerAppearance.RailTimeline (grip 0..2, hold 2..3, release 3..5).
                    float sample = cycle * (PassengerAppearance.ActivitySamples - 1);
                    float localFrame = Repeat(sample, 6f);
                    reach = SmoothStep(0f, 1f, localFrame / 2f) * (1f - SmoothStep(0f, 1f, (localFrame - 3f) / 2f));
                } else if (gate) {
                    reach = SmoothStep(0f, 1f, InverseLerp(.03f, .18f, cycle)) * (1f - SmoothStep(0f, 1f, InverseLerp(.36f, .58f, cycle)));
                } else {
                    reach = SmoothStep(0f, 1f, InverseLerp(.08f, .24f, cycle)) * (1f - SmoothStep(0f, 1f, InverseLerp(.74f, .92f, cycle)));
                }

                var pelvis = J("Hips");
                if (gate) {
                    float walkCycle = Repeat(cycle * (duration / 1.12f), 1f);
                    float stride = (isChild ? (float)PassengerAppearance.ChildHorizontalScale : 1f) * 1.288f * scale;
                    Walk(walkCycle, stride);
                } else {
                    bool toilet = action == "Toilet";
                    float weight = Sin(t * 2f - .5f) * (waiting ? .020f : .006f) * (1f - sit);
                    float bench = toilet ? .411f : .49f;
                    float targetHipY = Min(hipsRest.y - .032f, bench + .109f * ratio);
                    float back = (toilet ? -.335f : -.205f) * ratio;
                    float front = toilet ? .050f * ratio : seat ? .11f * ratio : 0f;
                    float washDrop = wash ? (isChild ? .008f : hipHeight > 1.0f ? .068f : .048f) * reach : 0f;
                    float washFwd = wash ? (isChild ? .055f : .042f) * reach : 0f;
                    float washHipPitch = wash ? (isChild ? 5f : hipHeight > 1.0f ? 12f : 10f) * reach : 0f;
                    pelvis.localPosition = new Vector3(
                        weight,
                        Lerp(hipsRest.y - .007f - washDrop + .003f * Cos(2f * t), targetHipY, sit),
                        Lerp(front + washFwd, back, sit));
                    pelvis.localRotation = Quaternion.Euler(washHipPitch, weight * 120f, -weight * 70f);
                    float lean = seat ? 12f * Sin(PI * sit) + 3f * sit
                        : wash ? (isChild ? 13f : hipHeight > 1.0f ? 17f : 15f) * reach
                        : rail ? 0f : 4f * reach;
                    J("Chest").localRotation = Quaternion.Euler(lean, 0f, weight * 85f);
                    J("Head").localRotation = Quaternion.Euler(
                        wash ? (isChild ? 14f : 18f) * reach : -lean * .43f + 4f * reach, 0f, 0f);

                    for (int i = 0; i < 2; i++) {
                        float s = 2f * i - 1f;
                        float step = seat ? SmoothStep(0f, 1f, InverseLerp(.02f, .15f, Min(cycle, 1f - cycle) - i * .038f)) : 0f;
                        float lift = .032f * Sin(PI * step);
                        float standStagger = toilet ? .015f : rail ? .012f : .030f;
                        float z = Lerp(front + s * standStagger, (toilet ? .09f : .21f) * ratio + s * .020f, step);
                        float sole = ankleY + lift;
                        if (seat) {
                            float thigh = J(Sides[i] + "Leg").localPosition.magnitude;
                            float shin = J(Sides[i] + "Foot").localPosition.magnitude;
                            z = Lerp(z, back + thigh + (toilet ? -.020f * ratio : .020f) + s * .016f, sit);
                            sole = Lerp(sole, Max(ankleY, targetHipY - .012f * ratio - shin), sit);
                        }
                        PlaceFoot(i, new Vector3(s * .078f * ratio, sole, z), Quaternion.Euler(0f, s * 6f, 0f));
                        var arm = J(Sides[i] + "Arm");
                        var fore = J(Sides[i] + "Forearm");
                        var wrist = J(Sides[i] + "Wrist");
                        arm.rotation = Quaternion.FromToRotation(fore.localPosition, new Vector3(s * .155f, -1f, -.10f));
                        fore.rotation = Quaternion.FromToRotation(wrist.localPosition, new Vector3(s * .06f, -1f, .22f + .04f * Sin(t + s)));
                    }
                }

                // Seated hands on lap or active reach target.
                for (int i = 0; i < 2; i++) {
                    float s = 2f * i - 1f;
                    if (seat) {
                        float bend = Sin(sit * PI);
                        var thigh = J(Sides[i] + "Thigh");
                        var knee = J(Sides[i] + "Leg");
                        var along = (knee.position - thigh.position).normalized;
                        var up = Vector3.ProjectOnPlane(Vector3.up, along).normalized;
                        float depth = .076f * Clamp(ratio, .82f, 1.08f) + .008f;
                        var target = Vector3.Lerp(thigh.position, knee.position, .48f) + up * depth +
                                     new Vector3(s * (.010f + .11f * bend) * ratio, .075f * bend, 0f);
                        ReachArm(i, target, sit, rail: false);
                    } else if (reach > 0.001f && (wash && split < 0 || (i == 0) == left)) {
                        float beat = Sin(6f * t + s);
                        float rub = Sin(4f * t);
                        float rubCos = Cos(4f * t);
                        float palmLen = 0.088f * handScale;
                        Vector3 goal = action switch {
                            "Ticket" => new Vector3(s * .14f, 1.24f + .023f * beat, .42f),
                            "Vending" => new Vector3(s * .15f, 1.11f + .034f * beat, .39f),
                            "Shop" => new Vector3(s * .18f, 1.18f + .039f * beat, .40f),
                            "Lift" => new Vector3(s * .25f, 1.22f, .36f),
                            "Door" => new Vector3(s * .22f, 1.06f, .34f),
                            "Wash" => new Vector3(
                                s * (0.044f * handScale) + 0.008f * rub,
                                0.848f + 0.45f * palmLen + s * 0.011f * rub,
                                0.515f - 0.893f * palmLen + s * 0.014f * rubCos),
                            "QR" or "Card" => new Vector3(s * .31f, action == "QR" ? 1.11f : 1.086f, .17f - .40f * Min(.35f, cycle)),
                            _ => RailTarget(s, cycle),
                        };
                        if (isChild && !rail && !wash) {
                            goal.y = Lerp(goal.y, J(Sides[i] + "Arm").position.y + .08f, .45f);
                        }
                        ReachArm(i, goal, reach, rail: rail);
                        if (wash) {
                            // Angle palms inward and gently down into the basin water stream with alternating rub roll.
                            var wrist = J(Sides[i] + "Wrist");
                            var handFwd = new Vector3(-s * 0.44f, -0.42f, 0.79f).normalized;
                            var handAcross = new Vector3(s * (0.12f + 0.32f * s * rub), -0.92f, 0f).normalized;
                            var washRot = Quaternion.LookRotation(handFwd, handAcross) * handFrame[i];
                            wrist.rotation = Quaternion.Slerp(wrist.rotation, washRot, reach);
                        }
                    }
                }

                FollowThrough(cycle, walking: gate, sit: sit);
            }

            Vector3 RailTarget(float side, float cycle) {
                int band = Clamp(FloorToInt((cycle * (PassengerAppearance.ActivitySamples - 1) + .01f) / 6f), 0, 3);
                bool down = band >= 2;
                // Thickened 2 m / 3 m shells keep all escalator handrails 0.35-0.37 m from the rider centreline.
                float railX = (band & 1) == 0 ? .360f : .365f;
                float slope = down ? -Tan(PI / 6f) : Tan(PI / 6f);
                float shY = J("RightArm").position.y;
                float armLen = J("RightForearm").localPosition.magnitude + J("RightWrist").localPosition.magnitude;
                float y0 = 1.03f / Cos(PI / 6f);
                float dx = (railX - .030f) - Abs(J("RightArm").position.x);
                float dy0 = y0 + .022f - shY;
                float targetReach = (down ? (isChild ? .96f : .91f) : .79f) * armLen;
                float aCoef = 1f + slope * slope;
                float bCoef = 2f * slope * dy0;
                float cCoef = dx * dx + dy0 * dy0 - targetReach * targetReach;
                float disc = bCoef * bCoef - 4f * aCoef * cCoef;
                float lead = disc >= 0f ? (-bCoef + Sqrt(disc)) / (2f * aCoef) : -bCoef / (2f * aCoef);
                lead = Clamp(lead, down ? .14f : (isChild ? -.04f : .14f), down ? .38f : .36f);
                float y = y0 + lead * slope + .020f;
                return new Vector3(side * (railX - .026f), y, lead);
            }

            void ReachArm(int i, Vector3 target, float amount, bool rail) {
                string side = Sides[i];
                float s = 2f * i - 1f;
                var arm = J(side + "Arm");
                var fore = J(side + "Forearm");
                var wrist = J(side + "Wrist");
                Quaternion upperRest = arm.rotation, lowerRest = fore.rotation;
                Vector3 d = Vector3.Lerp(wrist.position, target, amount) - arm.position;
                float a = fore.localPosition.magnitude, b = wrist.localPosition.magnitude;
                float len = Clamp(d.magnitude, Abs(a - b) + .002f, a + b - .002f);
                Vector3 axis = d.normalized;
                float along = (a * a - b * b + len * len) / (2f * len);
                var restPole = new Vector3(s * .52f, -1f, -.58f);
                var guide = rail ? new Vector3(-.78f * s, -.85f, -1.0f) : restPole;
                Vector3 pole = Vector3.ProjectOnPlane(Vector3.Lerp(restPole, guide, amount), axis).normalized;
                Vector3 upper = axis * along + pole * Sqrt(Max(0f, a * a - along * along));
                float solve = SmoothStep(0f, 1f, amount * 3f);
                arm.rotation = Quaternion.Slerp(upperRest, Quaternion.FromToRotation(fore.localPosition, upper), solve);
                fore.rotation = Quaternion.Slerp(lowerRest, Quaternion.FromToRotation(wrist.localPosition, axis * len - upper), solve);
            }

            void PlaceFoot(int i, Vector3 target, Quaternion roll) {
                string side = Sides[i];
                var hip = J(side + "Thigh");
                var knee = J(side + "Leg");
                var foot = J(side + "Foot");
                Vector3 delta = target - hip.position;
                float a = knee.localPosition.magnitude, b = foot.localPosition.magnitude;
                float dist = Clamp(delta.magnitude, Abs(a - b) + .001f, a + b - .001f);
                Vector3 dir = delta.normalized;
                float along = (a * a - b * b + dist * dist) / (2f * dist);
                Vector3 pole = Vector3.ProjectOnPlane(Vector3.forward, dir).normalized;
                Vector3 bend = dir * along + pole * Sqrt(Max(0f, a * a - along * along));
                hip.rotation = Quaternion.FromToRotation(knee.localPosition, bend);
                knee.rotation = Quaternion.FromToRotation(foot.localPosition, target - knee.position);
                foot.rotation = roll;
            }

            void FollowThrough(float cycle, bool walking, float sit) {
                float t = cycle * 2f * PI * (walking ? 1f : 2f);
                float wave = Sin(t - .75f), bob = Sin(2f * t - .60f);
                J("Fringe").localRotation = Quaternion.Euler(2.2f * bob, 0f, 3.0f * wave);
                J("HairBack").localRotation = Quaternion.Euler(
                    (walking ? 4.5f : 1.8f) + (walking ? 3.5f : 1.5f) * bob,
                    -2.5f * wave,
                    (walking ? 6.5f : 3.2f) * wave);

                var pelvis = J("Hips");
                float Pitch(string side) {
                    var v = pelvis.InverseTransformDirection(J(side + "Thigh").up);
                    return Atan2(v.z, v.y) * Rad2Deg;
                }
                float leftPitch = Pitch("Left"), rightPitch = Pitch("Right");
                // Contact-driven skirt motion: wait until advancing thigh clears rest curtain (~7 deg)
                // before riding forward so skirts never kick out prematurely ahead of the leg.
                float walkFront = Min(0f, Min(leftPitch, rightPitch) + 7f) * .72f;
                float walkBack = Max(0f, Max(leftPitch, rightPitch) - 6f) * .65f;
                float frontAngle = Lerp(walkFront, -68f, sit);
                float backAngle = Lerp(walkBack, 12f, sit);
                J("SkirtFront").localRotation = Quaternion.Euler(frontAngle + (walking ? 1.4f * bob : 0f), 0f, walking ? 1.2f * wave : 0f);
                J("SkirtBack").localRotation = Quaternion.Euler(backAngle + (walking ? 1.2f * bob : 0f), 0f, walking ? -1.2f * wave : 0f);
                J("Satchel").localRotation = Quaternion.Euler(walking ? 3.5f * Sin(t - .5f) : 0f, 0f, walking ? 2.0f * wave : 0f);
            }

            void KeepCarryUpright(float cycle, bool walking) {
                float t = cycle * 2f * PI;
                for (int i = 0; i < 2; i++) {
                    float s = 2f * i - 1f;
                    var handle = J(Sides[i] + "Carry");
                    handle.rotation = Quaternion.Euler(walking ? 8f * s * Cos(t - 1.15f) : 0f, 4f * s, 2f * s);
                }
            }
        }
    }
}
