using Metro.Build;
using Metro.View;
using UnityEngine;
using static UnityEngine.Mathf;

namespace Metro.App.Views {
    // Cached once per rig. Solve in unscaled rig space, including the offset from
    // the wrist to the posed finger pad. Scaling the body must not move the key.
    internal sealed class AnimeContactRig {
        readonly Transform root, hips;
        readonly Transform[] b;
        readonly Hand left, right;
        readonly float ankle, hipHeight;
        readonly Vector3 satchelRestLocal;
        public float StrideScale { get; }

        public AnimeContactRig(Transform root, Transform[] bones) {
            this.root = root;
            b = bones;
            hips = b[0];
            hipHeight = hips.localPosition.y;
            ankle = Local(b[7]).y;
            satchelRestLocal = b.Length > 19 && b[19] != null ? b[19].localPosition : Vector3.zero;
            StrideScale = hipHeight * 699f / (412f * 1.70f);
            left = new Hand(this, -1, 11, AnimePeopleCatalogue.ClipBoneCount);
            right = new Hand(this, 1, 15, AnimePeopleCatalogue.ClipBoneCount + 14);
        }

        Vector3 Local(Transform t) => root.InverseTransformPoint(t.position);

        void Solve(Transform a, Transform mid, Transform end, Vector3 target, Vector3 pole, float weight) {
            Vector3 delta = target - Local(a);
            float u = mid.localPosition.magnitude, v = end.localPosition.magnitude;
            float d = Clamp(delta.magnitude, Abs(u - v) + .001f, u + v - .001f);
            var axis = delta.normalized;
            float along = (u * u - v * v + d * d) / (2 * d);
            var bend = Vector3.ProjectOnPlane(pole, axis).normalized;
            var elbow = axis * along + bend * Sqrt(Max(0, u * u - along * along));
            var rotation = root.rotation;
            a.rotation = Quaternion.Slerp(a.rotation, rotation * Quaternion.FromToRotation(mid.localPosition, elbow), weight);
            mid.rotation = Quaternion.Slerp(mid.rotation, rotation * Quaternion.FromToRotation(end.localPosition, axis * d - elbow), weight);
        }

        // One reusable wrist attachment per passenger. Share the two rounded
        // meshes and their palette across the crowd.
        static Mesh cardMesh, phoneMesh;
        static Material paymentMaterial;
        MeshFilter payment;
        public Renderer PaymentRenderer { get; private set; }

        static Mesh PaymentMesh(bool phone) {
            var mesh = new Mesh { name = phone ? "Phone" : "Transit card", hideFlags = HideFlags.HideAndDontSave };
            var vertices = new System.Collections.Generic.List<Vector3>();
            var uv = new System.Collections.Generic.List<Vector2>();
            var indices = new System.Collections.Generic.List<int>();
            void Plate(float w, float h, float length, float z, float y, float radius, int color) {
                int start = vertices.Count;
                for (int i = 0; i < 20; i++) {
                    float a = (i / 5 + i % 5 * .25f) * PI * .5f;
                    float x = (i / 5 is 0 or 3 ? 1 : -1) * (w * .5f - radius) + radius * Cos(a);
                    float depth = (i < 10 ? 1 : -1) * (length * .5f - radius) + radius * Sin(a);
                    for (int j = 0; j < 2; j++) {
                        vertices.Add(new Vector3(x, y + (j - .5f) * h, z + depth));
                        uv.Add(new Vector2((color + .5f) / 4, .5f));
                    }
                    int k = start + 2 * i, n = start + 2 * ((i + 1) % 20);
                    indices.AddRange(new[] { k,k+1,n, n,k+1,n+1 });
                    if (i > 0 && i < 19) indices.AddRange(new[] { start,k,n, start+1,n+1,k+1 });
                }
            }
            if (phone) {
                Plate(.073f,.010f,.147f,0,0,.009f,0);
                Plate(.064f,.001f,.137f,0,-.005f,.006f,3);
                Plate(.032f,.003f,.021f,.053f,.006f,.006f,1);
                Plate(.014f,.002f,.014f,.053f,.008f,.007f,0);
            } else {
                Plate(.054f,.002f,.086f,0,0,.004f,2);
                Plate(.053f,.0024f,.009f,.028f,0,.001f,3);
            }
            mesh.SetVertices(vertices);
            mesh.SetUVs(0, uv);
            mesh.SetTriangles(indices, 0);
            mesh.RecalculateNormals();
            return mesh;
        }

        void ShowPayment(Transform wrist, Quaternion basis, Vector3 centre, bool phone) {
            if (!paymentMaterial) {
                var palette = new Texture2D(4, 1, TextureFormat.RGBA32, false) {
                    filterMode = FilterMode.Point, hideFlags = HideFlags.HideAndDontSave
                };
                palette.SetPixels32(new Color32[] { new(33,41,58,255), new(98,120,149,255),
                    new(19,162,177,255), new(239,250,248,255) });
                palette.Apply(false, true);
                paymentMaterial = new Material(Shader.Find(AnimePeopleCatalogue.ShaderName)) { hideFlags = HideFlags.HideAndDontSave };
                paymentMaterial.SetTexture("_Atlas", palette);
                paymentMaterial.SetFloat("_OutlineWidth", .0004f);
            }
            if (!payment) {
                var go = new GameObject("Payment") { layer = wrist.gameObject.layer };
                payment = go.AddComponent<MeshFilter>();
                PaymentRenderer = go.AddComponent<MeshRenderer>();
                PaymentRenderer.sharedMaterial = paymentMaterial;
            }
            if (phone && !phoneMesh) phoneMesh = PaymentMesh(true);
            if (!phone && !cardMesh) cardMesh = PaymentMesh(false);
            payment.sharedMesh = phone ? phoneMesh : cardMesh;
            if (payment.transform.parent != wrist) payment.transform.SetParent(wrist, false);
            payment.transform.SetLocalPositionAndRotation(centre, basis);
            payment.gameObject.SetActive(true);
        }

        sealed class Hand {
            readonly AnimeContactRig rig;
            readonly int start, side;
            readonly Transform arm, fore, wrist, carry;
            readonly Vector3 axis, palmIn, tip, carryRest;
            readonly Quaternion frame;
            readonly Transform[] b;
            bool relaxed;

            public Hand(AnimeContactRig rig, int side, int armIndex, int first) {
                this.rig = rig;
                this.side = side;
                start = first;
                b = rig.b;
                arm = b[armIndex]; fore = b[armIndex + 1]; wrist = b[armIndex + 2]; carry = b[armIndex + 3];
                carryRest = carry.localPosition;
                var across = (b[start + 11].localPosition - b[start + 2].localPosition).normalized;
                axis = side * across;
                var along = b[start + 3].localPosition.normalized;
                palmIn = Vector3.Cross(axis, along).normalized;
                frame = Quaternion.Inverse(Quaternion.LookRotation(along, across));
                tip = b[start + 4].localPosition * (.24f / .30f);
            }

            Quaternion Orient(Vector3 forward, Vector3 across) => Quaternion.LookRotation(forward, across) * frame;

            void Flex(int i, float degrees) => b[start + i].localRotation = Quaternion.AngleAxis(degrees, axis);

            public void Relax(bool swing, bool grip = false) {
                carry.localPosition = carryRest;
                if (grip) {
                    // Oppose the thumb cleanly across the handle onto the curled index finger,
                    // and wrap the four fingers smoothly around the handle without crushing knuckles.
                    b[start].localRotation = Quaternion.AngleAxis(-side * 14f, palmIn) * Quaternion.AngleAxis(8f, axis);
                    b[start + 1].localRotation = Quaternion.AngleAxis(-side * 22f, palmIn) * Quaternion.AngleAxis(6f, axis);
                    for (int j = 0; j < 4; j++) {
                        int i = 2 + 3 * j;
                        Flex(i, 50 + 3 * j); Flex(i + 1, 74 + 2 * j); Flex(i + 2, 42 + 2 * j);
                    }
                    relaxed = false;
                } else if (!relaxed) {
                    Flex(0, 11); Flex(1, 8);
                    for (int j = 0; j < 4; j++) {
                        int i = 2 + 3 * j;
                        Flex(i, 5 + 2 * j); Flex(i + 1, 13 + 4 * j); Flex(i + 2, 5 + 2 * j);
                    }
                    relaxed = true;
                }
                if (!swing) return;
                var direction = Vector3.Lerp((rig.Local(wrist) - rig.Local(fore)).normalized, Vector3.down, .22f);
                var keep = carry.rotation;
                wrist.rotation = rig.root.rotation * Orient(direction, new Vector3(side * .4f, 0, -1));
                carry.rotation = keep;
            }

            public void RestOutsideSideBag(bool isShoulder, float scale, float hipY) {
                // Keep the bag-side arm calmly outside crossbody/shoulder bags with minimal sway,
                // resting the forearm and relaxed hand lightly against the outer face of the bag.
                var sh = rig.Local(arm);
                var curWrist = rig.Local(wrist);
                float baseX = Abs(sh.x);
                float outX = baseX + (isShoulder ? 0.088f : 0.076f) * scale;
                float bagZ = (isShoulder ? -0.044f : -0.068f) * scale;
                float calmZ = Lerp(bagZ, curWrist.z, 0.22f);
                float targetY = hipY - (isShoulder ? 0.145f : 0.135f) * scale;
                var target = new Vector3(side * outX, targetY, calmZ);
                var pole = new Vector3(side * 0.45f, -0.82f, -0.38f);
                var keepCarry = carry.rotation;
                rig.Solve(arm, fore, wrist, target, pole, 1f);
                var dir = Vector3.Lerp((rig.Local(wrist) - rig.Local(fore)).normalized, Vector3.down, 0.35f).normalized;
                wrist.rotation = rig.root.rotation * Orient(dir, new Vector3(side * 0.28f, 0f, -1f));
                carry.rotation = keepCarry;
            }

            public void PlaceSeatedHandheldBag(bool isPurse, float scale, float benchTopY, float seatBlend, bool isToilet = false) {
                // Place handheld handbag/purse cleanly beside the outer thigh/skirt resting ON TOP OF
                // the seat surface via relaxed-elbow 2-bone arm IK while keeping the curled grip locked.
                float bagBodyH = (isPurse ? 0.145f : 0.195f) * scale;
                float handleRise = (isPurse ? 0.055f : 0.072f) * scale;
                float outX = (isPurse ? 0.215f : 0.232f) * scale;
                float targetY = benchTopY + 0.004f + bagBodyH + handleRise;
                float targetZ = (isToilet ? -0.115f : 0.055f) * scale;
                var target = new Vector3(side * outX, targetY, targetZ);
                var pole = new Vector3(side * 0.22f, -0.78f, -0.58f);
                rig.Solve(arm, fore, wrist, target, pole, seatBlend);
                var wristGoal = rig.root.rotation * Orient(Vector3.down, new Vector3(side * 0.16f, 0f, -1f));
                wrist.rotation = Quaternion.Slerp(wrist.rotation, wristGoal, seatBlend);
                var carryGoal = rig.root.rotation * Quaternion.Euler(0f, 0f, -side * 8f * seatBlend);
                carry.rotation = Quaternion.Slerp(carry.rotation, carryGoal, seatBlend);
            }

            public void WashCup() {
                // Gently cupped open fingers for washing under the faucet (never a closed bag-handle fist).
                b[start].localRotation = Quaternion.AngleAxis(-side * 10f, palmIn) * Quaternion.AngleAxis(12f, axis);
                b[start + 1].localRotation = Quaternion.AngleAxis(-side * 12f, palmIn) * Quaternion.AngleAxis(10f, axis);
                for (int j = 0; j < 4; j++) {
                    int i = 2 + 3 * j;
                    Flex(i, 16f + 2f * j);
                    Flex(i + 1, 26f + 3f * j);
                    Flex(i + 2, 14f + 2f * j);
                }
                relaxed = false;
            }

            public void PlaceWashHandheldBag(bool isPurse, float deckTopY) {
                // Transport the handheld handbag/purse upright onto the flat black-marble vanity wing beside the basin.
                float drop = carryRest.magnitude * (isPurse ? 2.376f : 3.184f);
                var ls = rig.root.localScale;
                float sx = Max(0.2f, Abs(ls.x));
                float sy = Max(0.2f, Abs(ls.y));
                float sz = Max(0.2f, Abs(ls.z));
                var localPos = new Vector3((side * 0.385f) / sx, (deckTopY + 0.001f) / sy + drop, 0.43f / sz);
                carry.rotation = rig.root.rotation * Quaternion.Euler(0f, -side * 8f, 0f);
                carry.position = rig.root.TransformPoint(localPos);
            }

            Vector3 Pad(int digit) {
                int end = start + 4 + digit * 3;
                return wrist.InverseTransformPoint(b[end].TransformPoint(digit == 0 ? tip : b[end].localPosition * .8f));
            }

            public void Reach(Vector3 target, Vector3 direction, float amount, AnimeContact.Kind kind, float time = 0) {
                if (amount <= 0) return;
                bool type = kind == AnimeContact.Kind.None;
                bool rail = kind == AnimeContact.Kind.Rail;
                bool press = kind == AnimeContact.Kind.Button;
                relaxed = false;
                if (rail) {
                    // Light natural grip cupping the rounded 102 mm rubber belt.
                    Flex(0, Lerp(11, 20, amount));
                    Flex(1, Lerp(8, 22, amount));
                    for (int j = 0; j < 4; j++) {
                        int i = 2 + 3 * j;
                        float c = 11f + 1.8f * j;
                        Flex(i, Lerp(5 + 2 * j, c, amount));
                        Flex(i + 1, Lerp(13 + 4 * j, c * 1.50f, amount));
                        Flex(i + 2, Lerp(5 + 2 * j, c * .85f, amount));
                    }
                    var sh = rig.Local(arm);
                    float armLen = fore.localPosition.magnitude + wrist.localPosition.magnitude;
                    float handScale = b[start + 2].localPosition.magnitude / .074f;
                    bool child = armLen < .42f;
                    var railDir = direction.normalized;
                    var railNorm = Vector3.ProjectOnPlane(Vector3.up, railDir);
                    railNorm = railNorm.sqrMagnitude > 1e-6f ? railNorm.normalized : Vector3.up;

                    // Slide from shoulder Z forward along the handrail line to a relaxed natural reach.
                    float tToSh = Abs(railDir.z) > .1f ? (sh.z - target.z) / railDir.z : 0f;
                    var p0 = target + railDir * tToSh - Vector3.right * (side * .008f);
                    float upFrac = InverseLerp(-.5f, .5f, railDir.y);
                    float targetReach = Lerp(child ? .96f : .94f, .82f, upFrac) * armLen;
                    var wOff = p0 - sh - Vector3.right * (side * .020f * handScale) + railNorm * (.018f * handScale);
                    float bCoef = 2f * Vector3.Dot(wOff, railDir);
                    float cCoef = wOff.sqrMagnitude - targetReach * targetReach;
                    float disc = bCoef * bCoef - 4f * cCoef;
                    float s = disc >= 0f ? (-bCoef + Sqrt(disc)) * .5f : -bCoef * .5f;
                    s = Clamp(s, Lerp(.14f, child ? -.04f : .14f, upFrac), Lerp(.40f, .37f, upFrac));
                    float palmAlong = .050f * handScale;
                    var palmTarget = p0 + railDir * (s + palmAlong * .75f);

                    // Angle the hand naturally across the top of the belt (wider on descent, straighter uphill).
                    var approach = Vector3.ProjectOnPlane(palmTarget - sh, railNorm);
                    approach = approach.sqrMagnitude > 1e-6f ? approach.normalized : railDir;
                    float outComp = Clamp(approach.x * side, Lerp(.28f, .16f, upFrac), Lerp(.46f, .34f, upFrac));
                    float fwdComp = Sqrt(Max(.01f, 1f - outComp * outComp));
                    var handFwd = Vector3.ProjectOnPlane(railDir * fwdComp + Vector3.right * (side * outComp), railNorm).normalized;
                    var palmUp = (railNorm + Vector3.right * (side * .08f)).normalized;
                    var handAcross = Vector3.Cross(palmUp, handFwd).normalized * side;
                    var railRot = Orient(handFwd, handAcross);

                    // Seat the palm directly atop the belt crown so curved fingertips cup the outer shoulder.
                    var railPad = handFwd * palmAlong - railNorm * (.018f * handScale);
                    var railGoal = palmTarget - railPad;

                    // Keep the elbow naturally down-and-back between shoulder and rail on descent, clear of glass uphill,
                    // lifting slightly on short children so the forearm flows cleanly into descending handrails.
                    float above = Clamp01((railGoal.y - sh.y + .04f) / .12f);
                    float downBias = InverseLerp(.05f, -.25f, railDir.y);
                    float poleX = (Lerp(-.20f, -.78f, upFrac) - .25f * above * downBias) * side;
                    float poleY = Lerp(child ? -.35f : -.75f, -1.00f, upFrac);
                    float poleZ = Lerp(-1.00f, -.50f, upFrac);
                    var railPole = new Vector3(poleX, poleY, poleZ);
                    var keepRailCarry = carry.rotation;
                    rig.Solve(arm, fore, wrist, railGoal, railPole, amount);
                    wrist.rotation = Quaternion.Slerp(wrist.rotation, rig.root.rotation * railRot, amount);
                    carry.rotation = keepRailCarry;
                    return;
                }
                Flex(0, Lerp(11, 23, amount));
                Flex(1, Lerp(8, 22, amount));
                for (int j = 0; j < 4; j++) {
                    int i = 2 + 3 * j;
                    // Offset keys and hands so only a single digit is on the downstroke.
                    float phase = Repeat(time * 1.28f + side * .137f - j * .25f, 1);
                    float tap = Pow(Max(0, Cos(phase * 2 * PI)), 10);
                    float curl = type ? 17 + 9 * tap : press ? j == 0 ? 0 : 42 + 3 * j : 5;
                    Flex(i, Lerp(5 + 2 * j, curl, amount));
                    Flex(i + 1, Lerp(13 + 4 * j, type ? 31 - 5 * tap : curl * 1.38f, amount));
                    Flex(i + 2, Lerp(5 + 2 * j, type ? 16 : curl * .64f, amount));
                }
                var pole = new Vector3(side * .31f, -1, -.55f);
                if (press) {
                    float tuck = 4 * amount * (1 - amount);
                    target -= (direction * .17f + Vector3.up * .16f) * tuck;
                    var delta = target - rig.Local(arm);
                    float upper = fore.localPosition.magnitude, lower = wrist.localPosition.magnitude + Pad(0).magnitude;
                    float d = Clamp(delta.magnitude, Abs(upper - lower) + .001f, upper + lower - .001f);
                    float along = (upper * upper - lower * lower + d * d) / (2 * d);
                    var axis = delta.normalized;
                    var bend = Vector3.ProjectOnPlane(pole, axis).normalized;
                    var finger = axis * (d - along) - bend * Sqrt(Max(0, upper * upper - along * along));
                    direction = Vector3.Lerp(direction, finger.normalized, .7f).normalized;
                }
                var across = Vector3.Cross(Vector3.up, direction) * side;
                var rotation = Orient(direction, across);
                Vector3 pad = rotation * Pad(0);
                if (type) {
                    float lowest = pad.y;
                    for (int j = 1; j < 4; j++) lowest = Min(lowest, (rotation * Pad(j)).y);
                    pad = new Vector3(0, lowest - .005f, pad.z);
                }
                if (kind is AnimeContact.Kind.Reader or AnimeContact.Kind.Phone) {
                    bool phone = kind == AnimeContact.Kind.Phone;
                    var basis = Quaternion.Inverse(Orient(Vector3.forward, Vector3.right * side));
                    // Thumb opposes the supporting fingers. Fold the free digits under the palm.
                    Flex(0, 23); Flex(1, 12);
                    b[start + 1].localRotation = Quaternion.AngleAxis(side * 43, basis * Vector3.up) * b[start + 1].localRotation;
                    for (int j = 0; j < 4; j++) {
                        int i = 2 + 3 * j;
                        bool support = j < (phone ? 3 : 2);
                        Flex(i, support ? 5 : 50);
                        Flex(i + 1, support ? 5 : 72);
                        Flex(i + 2, support ? 1 : 32);
                    }
                    float scale = b[start + 3].localPosition.magnitude / .032f;
                    var anchor = basis * new Vector3(-side * (phone ? .012f : .021f) * scale, -.014f * scale, .065f * scale);
                    var centre = anchor + basis * new Vector3(0, phone ? -.005f : -.001f, phone ? .0735f : .043f);
                    rig.ShowPayment(wrist, basis, centre, phone);
                    // The screen is on local -Y. Rotate within the reader plane
                    // to follow the arm, never tilt the prop to extend the reach.
                    var along = Vector3.ProjectOnPlane(target - rig.Local(arm), direction);
                    rotation = Quaternion.LookRotation(along, direction) * Quaternion.Inverse(basis);
                    pad = rotation * (centre + basis * Vector3.forward * (phone ? .058f : .021f));
                }
                var goal = target - pad;
                var keep = carry.rotation;
                if (press) {
                    var upper = arm.localRotation;
                    var lower = fore.localRotation;
                    rig.Solve(arm, fore, wrist, goal, pole, 1);
                    arm.localRotation = Quaternion.Slerp(upper, arm.localRotation, amount * (.05f + .95f * amount));
                    fore.localRotation = Quaternion.Slerp(lower, fore.localRotation, amount * (1.4f - .4f * amount));
                } else rig.Solve(arm, fore, wrist, goal, pole, amount);
                wrist.rotation = Quaternion.Slerp(wrist.rotation, rig.root.rotation * rotation, amount);
                carry.rotation = keep;
                if (kind is AnimeContact.Kind.Reader or AnimeContact.Kind.Phone) {
                    // Keep the handle on the forearm and the bag clear of the reader.
                    var hook = Vector3.Lerp(fore.position, wrist.position, .30f) + Vector3.up * .024f;
                    carry.position = Vector3.Lerp(carry.position, hook, amount);
                }
            }
        }

        public void Staff(StaffTask task, float seconds, bool walking) {
            left.Relax(walking); right.Relax(walking);
            if (walking || task != StaffTask.Office && task != StaffTask.ScreeningDesk &&
                task != StaffTask.TicketBooth && task != StaffTask.HelpDesk) return;
            // DeskModel's office chair and keyboard are both rotated 180 degrees;
            // booth workstations seat the staff at (desk.X, depth + 0.43) facing the
            // booth keyboard at (desk.X - 0.04, depth + 0.185, key tops 0.7885 m).
            var centre = task == StaffTask.Office ? new Vector3(.07f, .790f, .243f)
                : task == StaffTask.ScreeningDesk ? new Vector3(-.02f, .810f, .247f)
                : new Vector3(.04f, .789f, .245f);
            float duration = task == StaffTask.HelpDesk ? 9f : 8f;
            float t = Repeat(seconds, duration);
            float typing = SmoothStep(0, 1, InverseLerp(.15f, .7f, t)) * SmoothStep(0, 1, InverseLerp(duration - .1f, duration - .75f, t));
            for (int s = -1; s <= 1; s += 2) {
                var key = centre + new Vector3(.068f * s + .011f * Sin(6 * t + s), .004f * (1 + Cos(t * 15 + s)), .014f * Sin(t * 5 + s));
                var target = RigSpace(key);
                (s < 0 ? left : right).Reach(target, new Vector3(-s * .14f, -.07f, 1).normalized, typing, AnimeContact.Kind.None, t);
            }
        }

        Vector3 RigSpace(Vector3 metres) => root.InverseTransformVector(root.rotation * metres);

        public void LookAround(bool queue, float seconds) {
            float t = Repeat(seconds, 12);
            float Glance(float at, float start, float end) =>
                SmoothStep(0, 1, InverseLerp(start, start + .55f, at)) * SmoothStep(0, 1, InverseLerp(end, end - .7f, at));
            float Scan(float at) => queue
                ? -.23f * Glance(at, 1.4f, 3.7f) + .14f * Glance(at, 6.1f, 8.7f)
                : .36f * Glance(at, 1.1f, 3.9f) - .28f * Glance(at, 6.3f, 9.8f);
            float turn = Scan(t - .16f) * .22f;
            float lean = .012f * Sin(t * PI / 2);
            float pitch = queue ? -.11f * Glance(t, 1.25f, 3.8f) : .13f * Glance(t, 4.3f, 6.1f);
            Look(turn, lean, Scan(t) - turn, pitch);
        }

        void Look(float turn, float lean, float yaw, float pitch) {
            b[1].localRotation *= Quaternion.Euler(lean * Rad2Deg, -turn * Rad2Deg, 0);
            b[2].localRotation *= Quaternion.Euler((pitch - .6f * lean) * Rad2Deg, -yaw * Rad2Deg, 0);
        }

        /// <summary>
        /// Procedural turning motion: head and upper torso anticipate the turn direction
        /// ahead of the hips while the torso banks gently into curved walking paths.
        /// Positive <paramref name="turnLeadRad"/> / <paramref name="yawRateRadPerSec"/>
        /// correspond to a left (counter-clockwise in document XY) turn.
        /// </summary>
        public void ApplyTurn(float turnLeadRad, float yawRateRadPerSec, float moveSpeed) {
            if (b.Length < 3 || b[1] == null || b[2] == null) return;
            float clampedLead = Clamp(turnLeadRad, -0.70f, 0.70f);
            float clampedRate = Clamp(yawRateRadPerSec, -5.0f, 5.0f);
            if (Abs(clampedLead) < 1e-3f && Abs(clampedRate) < 1e-2f) return;
            float chestYawDeg = Clamp((clampedLead * 0.42f + clampedRate * 0.045f) * Rad2Deg, -16f, 16f);
            float headYawDeg = Clamp((clampedLead * 0.68f + clampedRate * 0.06f) * Rad2Deg, -24f, 24f) - chestYawDeg;
            float speedGain = SmoothStep(0.15f, 1.15f, moveSpeed);
            float bankDeg = Clamp(clampedRate * speedGain * 2.1f, -6.5f, 6.5f);
            b[1].localRotation *= Quaternion.Euler(0f, -chestYawDeg, bankDeg);
            b[2].localRotation *= Quaternion.Euler(0f, -headYawDeg, -bankDeg * 0.65f);
        }

        public void Apply(in AnimeContact contact, bool neutral, string bag = null) {
            if (payment && (contact.Amount <= 0 || contact.Mode is not (AnimeContact.Kind.Reader or AnimeContact.Kind.Phone)))
                payment.gameObject.SetActive(false);
            if (b.Length > 19 && b[19] != null) b[19].localPosition = satchelRestLocal;
            if (contact.Mode == AnimeContact.Kind.Button) {
                var point = Quaternion.Inverse(root.rotation) * (contact.Target - root.position);
                float gaze = Atan2(hipHeight * root.localScale.y * 1.54f - point.y, new Vector2(point.x, point.z).magnitude);
                float turn = -Atan2(point.x, point.z) * .26f;
                Look(turn * contact.Amount, .045f * contact.Amount, turn * contact.Amount, (.42f * gaze - .065f) * contact.Amount);
            }
            left.Relax(neutral, bag is "handbag-left" or "purse-left");
            right.Relax(neutral, bag is "handbag-right" or "purse-right");

            // Walking / Idle outside-of-bag carry for crossbody & shoulder bags (yields to live IK on that arm).
            if (neutral && !string.IsNullOrEmpty(bag)) {
                bool isLeftSide = bag is "crossbody-left" or "shoulder-left";
                bool isRightSide = bag is "crossbody-right" or "shoulder-right";
                if (isLeftSide || isRightSide) {
                    int bagSide = isLeftSide ? -1 : 1;
                    bool busy = contact.Amount > 1e-4f && contact.Mode != AnimeContact.Kind.Stairs && contact.Side == bagSide;
                    if (!busy) {
                        bool isShoulder = bag.StartsWith("shoulder-", System.StringComparison.Ordinal);
                        (isLeftSide ? left : right).RestOutsideSideBag(isShoulder, hipHeight / 0.972f, hipHeight);
                    }
                }
            }

            if (contact.Mode == AnimeContact.Kind.Stairs) {
                Stairs(contact);
                return;
            }
            if (contact.Amount <= 0) return;
            var hand = contact.Side < 0 ? left : right;
            // World plane covectors transform by M^T, even on non-uniform body scales.
            var axis = contact.Mode is AnimeContact.Kind.Reader or AnimeContact.Kind.Phone
                ? root.localToWorldMatrix.transpose.MultiplyVector(contact.Direction)
                : root.InverseTransformVector(contact.Direction);
            hand.Reach(root.InverseTransformPoint(contact.Target), axis.normalized, contact.Amount, contact.Mode);
        }

        public void ApplySeatedBag(string bag, string clipName) {
            if (string.IsNullOrEmpty(clipName) || string.IsNullOrEmpty(bag) || bag == "none") return;
            bool isSit = clipName.StartsWith("Sit", System.StringComparison.Ordinal);
            bool isToilet = clipName.StartsWith("Toilet", System.StringComparison.Ordinal);
            if (!isSit && !isToilet) return;
            var axis = b[5].localRotation * b[6].localPosition + b[8].localRotation * b[9].localPosition;
            float thighPitch = Clamp01(Atan2(axis.z, -axis.y) * (2f / PI));
            float seatBlend = SmoothStep(0f, 1f, InverseLerp(0.28f, 0.92f, thighPitch));
            if (seatBlend <= 1e-4f) return;

            float scale = hipHeight / 0.972f;
            float benchTopY = isToilet ? 0.412f : 0.492f;
            if (bag is "crossbody-left" or "crossbody-right" or "shoulder-left" or "shoulder-right") {
                if (b.Length > 19 && b[19] != null) {
                    int side = bag.EndsWith("-left", System.StringComparison.Ordinal) ? -1 : 1;
                    bool isShoulder = bag.StartsWith("shoulder-", System.StringComparison.Ordinal);
                    float leanDeg = (isShoulder ? 41f : 32f) * seatBlend;
                    // Pivot Satchel so the top leans inward toward the torso while the bottom rests flush on the bench slats.
                    b[19].localRotation = Quaternion.Slerp(b[19].localRotation, Quaternion.Euler(0f, 0f, side * leanDeg), seatBlend);
                    float liftY = (isShoulder ? 0.088f : 0.068f) * scale * seatBlend;
                    float outX = side * (isShoulder ? 0.048f : 0.036f) * scale * seatBlend;
                    float fwdZ = 0.025f * scale * seatBlend;
                    b[19].localPosition = satchelRestLocal + new Vector3(outX, liftY, fwdZ);
                }
                return;
            }
            if (bag is "handbag-left" or "handbag-right" or "purse-left" or "purse-right") {
                bool isLeft = bag.EndsWith("-left", System.StringComparison.Ordinal);
                bool isPurse = bag.StartsWith("purse-", System.StringComparison.Ordinal);
                (isLeft ? left : right).PlaceSeatedHandheldBag(isPurse, scale, benchTopY, seatBlend, isToilet);
            }
        }

        public void ApplyWashPose(string bag, string clipName) {
            if (string.IsNullOrEmpty(clipName) || !clipName.StartsWith("Wash", System.StringComparison.Ordinal)) return;
            bool leftOnly = clipName.EndsWith("_Left", System.StringComparison.Ordinal);
            bool rightOnly = clipName.EndsWith("_Right", System.StringComparison.Ordinal);
            if (!rightOnly) left.WashCup();
            if (!leftOnly) right.WashCup();
            if (bag is "handbag-left" or "handbag-right" or "purse-left" or "purse-right") {
                bool isLeft = bag.EndsWith("-left", System.StringComparison.Ordinal);
                bool isPurse = bag.StartsWith("purse-", System.StringComparison.Ordinal);
                (isLeft ? left : right).PlaceWashHandheldBag(isPurse, 0.820f);
            }
        }

        public static float StairWalkTime(in AnimeContact c, float clipLength) {
            if (clipLength <= 0f || c.Run <= 1e-4f) return 0f;
            int steps = Max(2, RoundToInt(Abs(c.Rise) / (1f / 6f)));
            float pitch = c.Run / steps;
            float uEff = c.Along / pitch + (c.Rise > 0f ? .30f : 0f);
            return Repeat(uEff * .5f, 1f) * clipLength;
        }

        void Stairs(AnimeContact c) {
            int steps = Max(2, RoundToInt(Abs(c.Rise) / (1f / 6f)));
            float pitch = c.Run / steps, rise = c.Rise / steps, stepH = Abs(rise);
            float u = c.Along / pitch;
            float weight = SmoothStep(0, 1, InverseLerp(-.38f, -.10f, Min(c.Along, c.Run - c.Along)));
            if (weight <= 1e-4f) return;

            float scale = root.localScale.z * StrideScale;
            float ankleWorld = ankle * root.localScale.y;
            float uShift = rise > 0 ? .30f : 0f;
            // Conservative shoe toe/heel extents across adults and children.
            float toeLen = .056f + .128f * scale;
            float heelLen = .022f + .036f * scale;
            float toeClear = toeLen + .028f;
            float heelClear = heelLen + .028f;
            // Place the shoe cleanly on each tread (against the uphill edge ascending,
            // forward toward the nosing descending) without colliding with risers.
            float inset = rise > 0
                ? Min(pitch * .5f - .055f * scale, pitch - toeClear)
                : Max(pitch * .5f + .035f * scale, heelClear + .088f);

            // Swing each foot in one continuous diagonal arc straight from X-1 to X+1
            // (clamped to the landing at flight ends) with no intermediate stop on step X.
            (Vector3 pos, float pitchRad) Goal(int foot) {
                float uEff = u + uShift;
                float phase = Repeat(uEff - foot, 2);
                float index = Floor((uEff - foot) / 2) * 2 + foot;
                float swing = Clamp01(phase - 1);
                float advance = rise > 0
                    ? SmoothStep(0, 1, InverseLerp(.14f, .94f, swing))
                    : SmoothStep(0, 1, InverseLerp(0f, .92f, swing));
                float before = Clamp(index + (rise > 0 ? 1 : 0), 0, steps);
                float after = Clamp(index + 2 + (rise > 0 ? 1 : 0), 0, steps);
                float alongFoot = (index + 2 * advance) * pitch + inset;
                float z = alongFoot - c.Along;

                float vert, footPitch, arc;
                float slopeWeight = Clamp01(Abs(after - before) * .5f);
                if (rise > 0) {
                    float lift = swing + .045f * Pow(Max(0, 1 - Abs(phase - 1) / .18f), 2);
                    vert = 1f - Pow(1f - lift, 2.2f);
                    float pushOff = SmoothStep(0, 1, InverseLerp(.45f, .95f, phase))
                        * (1f - SmoothStep(0, 1, InverseLerp(1.02f, 1.45f, phase)));
                    footPitch = pushOff * .36f * slopeWeight;
                    arc = .045f * Sin(PI * lift);
                } else {
                    vert = SmoothStep(0, 1, Pow(swing, 1.45f));
                    float prior = (before - Clamp(index - 2, 0, steps)) * .5f;
                    footPitch = .32f * (SmoothStep(0, 1, InverseLerp(1.48f, 1.90f, phase)) * slopeWeight
                        + (1 - SmoothStep(0, 1, InverseLerp(0, .45f, phase))) * prior);
                    arc = .034f * Sin(PI * SmoothStep(0, 1, swing));
                }

                float stepVal = Lerp(before, after, vert);
                float ankleLift = Max(0f, toeLen * Sin(footPitch) - ankleWorld * (1f - Cos(footPitch)));
                float y = c.StartY + stepVal * rise + arc + ankleLift;
                var target = RigSpace(new Vector3((foot == 0 ? -1 : 1) * .079f * StrideScale, y - root.position.y + .006f, z))
                    + Vector3.up * ankle;
                return (target, footPitch);
            }
            var l = Goal(0);
            var r = Goal(1);
            // Keep the pelvis upright above the tread plane with a subtle stride-synced
            // walking bob and soft knee clearance so the stance leg never locks stiff.
            float bobPhase = Repeat(u + uShift, 1f);
            float treadBias = (rise > 0 ? .5f + uShift + .12f : .52f) * stepH / Max(.001f, root.localScale.y);
            var pelvis = hips.localPosition;
            pelvis.y = hipHeight + treadBias - (.022f - .012f * Pow(Sin(PI * bobPhase), 2)) * StrideScale;
            hips.localPosition = Vector3.Lerp(hips.localPosition, pelvis, weight);
            for (int i = 0; i < 2; i++) {
                int h = 5 + i * 3;
                var delta = Local(b[h]) - (i == 0 ? l.pos : r.pos);
                float length = (b[h + 1].localPosition.magnitude + b[h + 2].localPosition.magnitude) * .988f;
                float drop = delta.y - Sqrt(Max(0, length * length - delta.x * delta.x - delta.z * delta.z));
                float band = .045f * StrideScale;
                float softDrop = Max(0, drop) + Pow(Max(0, band - Abs(drop)), 2) / (4 * band);
                hips.localPosition -= Vector3.up * (weight * softDrop);
            }
            for (int i = 0; i < 2; i++) {
                int h = 5 + i * 3;
                var g = i == 0 ? l : r;
                Solve(b[h], b[h + 1], b[h + 2], g.pos, Vector3.forward, weight);
                var footGoal = root.rotation * Quaternion.AngleAxis(g.pitchRad * Rad2Deg, Vector3.right);
                b[h + 2].rotation = Quaternion.Slerp(b[h + 2].rotation, footGoal, weight);
            }

            // Layer subtle upper-body stair weight transfer (chest lean, midstance sway, twist)
            // with counter-stabilized head gaze and shoulder-hung arms (Unity LH port of contact-rig.js).
            float transferPhase = PI * (u + uShift);
            float load = Sin(transferPhase - 0.18f);
            float turn = Cos(transferPhase - 0.24f);
            float drive = Cos(2f * transferPhase - (rise > 0f ? 0.55f : 1.65f));
            float gain = weight * SmoothStep(0f, 1f, InverseLerp(-0.15f, pitch, Min(c.Along, c.Run - c.Along)));
            float leanDeg = gain * (rise > 0f ? 4.6f + 1.05f * drive : 1.1f + 0.65f * drive);
            float swayDeg = gain * (rise > 0f ? 1.45f : 1.15f) * load;
            float twistDeg = -gain * 1.35f * turn;
            b[1].localRotation *= Quaternion.Euler(leanDeg, 0f, 0f) * Quaternion.Euler(0f, twistDeg, 0f) * Quaternion.Euler(0f, 0f, swayDeg);
            b[2].localRotation *= Quaternion.Euler(0f, 0f, -0.8f * swayDeg) * Quaternion.Euler(0f, -0.75f * twistDeg, 0f)
                * Quaternion.Euler(gain * (rise > 0f ? 1.5f : 5.0f) - 0.85f * leanDeg, 0f, 0f);
            b[11].localRotation *= Quaternion.Euler(0f, 0f, -0.65f * swayDeg) * Quaternion.Euler(-0.8f * leanDeg, 0f, 0f);
            b[15].localRotation *= Quaternion.Euler(0f, 0f, -0.65f * swayDeg) * Quaternion.Euler(-0.8f * leanDeg, 0f, 0f);
        }
    }
}
