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
        public float StrideScale { get; }

        public AnimeContactRig(Transform root, Transform[] bones) {
            this.root = root;
            b = bones;
            hips = b[0];
            hipHeight = hips.localPosition.y;
            ankle = Local(b[7]).y;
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
            readonly Vector3 axis, tip;
            readonly Quaternion frame;
            readonly Transform[] b;
            bool relaxed;

            public Hand(AnimeContactRig rig, int side, int armIndex, int first) {
                this.rig = rig;
                this.side = side;
                start = first;
                b = rig.b;
                arm = b[armIndex]; fore = b[armIndex + 1]; wrist = b[armIndex + 2]; carry = b[armIndex + 3];
                var across = (b[start + 11].localPosition - b[start + 2].localPosition).normalized;
                axis = side * across;
                var along = b[start + 3].localPosition.normalized;
                frame = Quaternion.Inverse(Quaternion.LookRotation(along, across));
                tip = b[start + 4].localPosition * (.24f / .30f);
            }

            Quaternion Orient(Vector3 forward, Vector3 across) => Quaternion.LookRotation(forward, across) * frame;

            void Flex(int i, float degrees) => b[start + i].localRotation = Quaternion.AngleAxis(degrees, axis);

            public void Relax(bool swing, bool grip = false) {
                if (grip) {
                    // Hook the fingertips back under the handle, with a tighter little finger.
                    Flex(0, 30); Flex(1, 36);
                    for (int j = 0; j < 4; j++) {
                        int i = 2 + 3 * j;
                        Flex(i, 65 + 3 * j); Flex(i + 1, 83 + j); Flex(i + 2, 47 + 2 * j);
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
                Flex(0, 14 + 9 * amount);
                Flex(1, 10 + 12 * amount);
                for (int j = 0; j < 4; j++) {
                    int i = 2 + 3 * j;
                    // Offset keys and hands so only a single digit is on the downstroke.
                    float phase = Repeat(time * 1.28f + side * .137f - j * .25f, 1);
                    float tap = Pow(Max(0, Cos(phase * 2 * PI)), 10);
                    float curl = type ? 17 + 9 * tap : press ? j == 0 ? 0 : 42 + 3 * j : rail ? 13 : 5;
                    Flex(i, Lerp(5 + 2 * j, curl, amount));
                    Flex(i + 1, Lerp(13 + 4 * j, type ? 31 - 5 * tap : curl * 1.38f, amount));
                    Flex(i + 2, Lerp(5 + 2 * j, type ? 16 : curl * .64f, amount));
                }
                var across = Vector3.Cross(Vector3.up, direction) * side;
                var rotation = Orient(direction, across);
                Vector3 pad = rotation * Pad(0);
                if (type) {
                    float lowest = pad.y;
                    for (int j = 1; j < 4; j++) lowest = Min(lowest, (rotation * Pad(j)).y);
                    pad = new Vector3(0, lowest - .005f, pad.z);
                } else if (rail) {
                    // Rest the palm on top, with fingers trailing along the belt.
                    pad = direction * .067f + Vector3.Cross(direction, across.normalized * side) * -.018f;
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
                // Keep the elbow inside the glass, including the narrow single lane.
                var pole = rail ? new Vector3(-side * 1.7f, -1, -.45f) : new Vector3(side * .31f, -1, -.55f);
                var keep = carry.rotation;
                rig.Solve(arm, fore, wrist, goal, pole, amount);
                wrist.rotation = Quaternion.Slerp(wrist.rotation, rig.root.rotation * rotation, amount);
                carry.rotation = keep;
            }
        }

        public void Staff(StaffTask task, float seconds, bool walking) {
            left.Relax(walking); right.Relax(walking);
            if (walking || task != StaffTask.Office && task != StaffTask.ScreeningDesk) return;
            // DeskModel's office chair and keyboard are both rotated 180 degrees.
            // Use the key tops relative to the same seat used by StationStaffPlanner.
            bool office = task == StaffTask.Office;
            var centre = office ? new Vector3(.07f, .790f, .243f) : new Vector3(-.02f, .810f, .247f);
            float t = Repeat(seconds, 8);
            float typing = SmoothStep(0, 1, InverseLerp(.15f, .7f, t)) * SmoothStep(0, 1, InverseLerp(7.9f, 7.25f, t));
            for (int s = -1; s <= 1; s += 2) {
                var key = centre + new Vector3(.068f * s + .011f * Sin(6 * t + s), .004f * (1 + Cos(t * 15 + s)), .014f * Sin(t * 5 + s));
                var target = RigSpace(key);
                (s < 0 ? left : right).Reach(target, new Vector3(-s * .14f, -.07f, 1).normalized, typing, AnimeContact.Kind.None, t);
            }
        }

        Vector3 RigSpace(Vector3 metres) => root.InverseTransformVector(root.rotation * metres);

        public void Apply(in AnimeContact contact, bool neutral, string bag = null) {
            if (payment && (contact.Amount <= 0 || contact.Mode is not (AnimeContact.Kind.Reader or AnimeContact.Kind.Phone)))
                payment.gameObject.SetActive(false);
            left.Relax(neutral, bag is "handbag-left" or "purse-left");
            right.Relax(neutral, bag is "handbag-right" or "purse-right");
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

        void Stairs(AnimeContact c) {
            int steps = Max(2, RoundToInt(Abs(c.Rise) / (1f / 6f)));
            float pitch = c.Run / steps, rise = c.Rise / steps;
            float u = c.Along / pitch;
            float weight = SmoothStep(0, 1, InverseLerp(-.38f, -.10f, Min(c.Along, c.Run - c.Along)));
            // A tread i spans [i, i+1]. Ascending, its top is (i+1)*rise.
            // Alternate planted feet and move the swing foot only after clearing the nosing.
            Vector3 Goal(int foot) {
                float phase = Repeat(u - foot, 2);
                float index = Floor((u - foot) / 2) * 2 + foot;
                float swing = Clamp01(phase - 1);
                float advance = SmoothStep(0, 1, InverseLerp(.14f, .86f, swing));
                float before = Clamp(index + (rise > 0 ? 1 : 0), 0, steps);
                float after = Clamp(index + 2 + (rise > 0 ? 1 : 0), 0, steps);
                float up = rise > 0 ? SmoothStep(0, 1, InverseLerp(0, .29f, swing))
                    : SmoothStep(0, 1, InverseLerp(.71f, 1, swing));
                float y = c.StartY + Lerp(before, after, up) * rise + .052f * Sin(PI * swing);
                // Put the shoe against the uphill edge. On short treads the
                // opposite end may overhang the lower tread, never the riser.
                float scale = root.localScale.z * StrideScale;
                float inset = rise > 0 ? Min(pitch * .5f - .058f * scale, pitch - .025f - .225f * scale)
                    : Max(pitch * .5f - .058f * scale, .025f + .108f * scale);
                float z = (index + 2 * advance - u) * pitch + inset;
                return RigSpace(new Vector3((foot == 0 ? -1 : 1) * .079f * StrideScale, y - root.position.y + .006f, z))
                    + Vector3.up * ankle;
            }
            Vector3 l = Goal(0), r = Goal(1);
            var pelvis = hips.localPosition;
            pelvis.y = hipHeight - .028f * StrideScale;
            hips.localPosition = Vector3.Lerp(hips.localPosition, pelvis, weight);
            for (int i = 0; i < 2; i++) {
                int h = 5 + i * 3;
                var delta = Local(b[h]) - (i == 0 ? l : r);
                float length = b[h + 1].localPosition.magnitude + b[h + 2].localPosition.magnitude - .003f;
                float drop = delta.y - Sqrt(Max(0, length * length - delta.x * delta.x - delta.z * delta.z));
                hips.localPosition -= Vector3.up * (weight * Max(0, drop));
            }
            for (int i = 0; i < 2; i++) {
                int h = 5 + i * 3;
                Solve(b[h], b[h + 1], b[h + 2], i == 0 ? l : r, Vector3.forward, weight);
                b[h + 2].rotation = Quaternion.Slerp(b[h + 2].rotation, root.rotation, weight);
            }
        }
    }
}
