using System;
using System.Collections.Generic;
using Metro.App.Views;
using Metro.Build;
using Metro.Sim;
using Metro.View;
using UnityEngine;

namespace Metro.App {
    /// <summary>
    /// Native Z-up document-space architectural acoustics, exact rolling-stock emitter geometry,
    /// and speed-safe station event tracking for Unity audio (1:1 port of Web
    /// <c>game/src/render/audioScene.ts</c>, <c>trainAudioPoints.ts</c>, and
    /// <c>TrainSystem.ts</c> / <c>CrowdSystem.ts</c> audio triggers).
    /// </summary>
    public static class StationAudioAcoustics {
        /// <summary>Crossing &gt;= 0.5 m of solid concrete (half-wall or 1 m slab) blocks sound completely.</summary>
        public const float ConcreteBlockMetres = 0.5f;
        const float ConcreteBlockEps = ConcreteBlockMetres - 0.02f;
        /// <summary>Horizontal radius around an open stair/escalator landing where lower/upper floor sound may softly diffract.</summary>
        public const float StairPortalRadiusMetres = 5.0f;
        const float StairPortalGain = 0.65f;
        const double DoorCloseSlamLeadSeconds = 0.60;

        public readonly struct DistanceProfile {
            public readonly float Reference;
            public readonly float Radius;
            public DistanceProfile(float reference, float radius) {
                Reference = reference;
                Radius = radius;
            }
        }

        public readonly struct AudioEmitter {
            public readonly Vector3 Position;
            public readonly float Level;
            public AudioEmitter(Vector3 position, float level = 1f) {
                Position = position;
                Level = level;
            }
        }

        public readonly struct CombinedMix {
            public readonly float Gain;
            public readonly float Pan;
            public readonly Vector3 Nearest;
            public readonly bool HasNearest;
            public readonly int AudibleCount;

            public CombinedMix(float gain, float pan, Vector3 nearest, bool hasNearest, int audibleCount) {
                Gain = gain;
                Pan = pan;
                Nearest = nearest;
                HasNearest = hasNearest;
                AudibleCount = audibleCount;
            }
        }

        public readonly struct AudioPortal {
            public readonly Vector3 A;
            public readonly Vector3 B;
            public readonly float ShaftLen;

            public AudioPortal(Vector3 a, Vector3 b) {
                A = a;
                B = b;
                ShaftLen = Vector3.Distance(a, b);
            }
        }

        public static readonly DistanceProfile WalkCrowd = new DistanceProfile(8f, 45f);
        public static readonly DistanceProfile WalkTrain = new DistanceProfile(9f, 65f);
        public static readonly DistanceProfile WalkTraffic = new DistanceProfile(12f, 75f);
        public static readonly DistanceProfile WalkTurnstile = new DistanceProfile(3.5f, 22f);
        public static readonly DistanceProfile WalkSwingDoorOpen = new DistanceProfile(3.5f, 22f);
        public static readonly DistanceProfile WalkSwingDoorClose = new DistanceProfile(4.5f, 28f);
        public static readonly DistanceProfile WalkDoor = new DistanceProfile(6f, 36f);
        public static readonly DistanceProfile WalkBroadcast = new DistanceProfile(10f, 55f);

        public static readonly DistanceProfile EditorCrowd = new DistanceProfile(16f, 120f);
        public static readonly DistanceProfile EditorTrain = new DistanceProfile(24f, 180f);
        public static readonly DistanceProfile EditorTraffic = new DistanceProfile(28f, 220f);
        public static readonly DistanceProfile EditorTurnstile = new DistanceProfile(8f, 48f);
        public static readonly DistanceProfile EditorSwingDoorOpen = new DistanceProfile(8f, 52f);
        public static readonly DistanceProfile EditorSwingDoorClose = new DistanceProfile(10f, 64f);
        public static readonly DistanceProfile EditorDoor = new DistanceProfile(14f, 90f);
        public static readonly DistanceProfile EditorBroadcast = new DistanceProfile(20f, 130f);

        public static DistanceProfile AmbientProfile(string kind, bool walkMode) {
            if (walkMode) {
                switch (kind) {
                    case "crowd": return WalkCrowd;
                    case "traffic": return WalkTraffic;
                    default: return WalkTrain;
                }
            }
            switch (kind) {
                case "crowd": return EditorCrowd;
                case "traffic": return EditorTraffic;
                default: return EditorTrain;
            }
        }

        public static DistanceProfile EventProfile(string kind, bool walkMode) {
            if (walkMode) {
                switch (kind) {
                    case "turnstile": return WalkTurnstile;
                    case "swing-door-open": return WalkSwingDoorOpen;
                    case "swing-door-close": return WalkSwingDoorClose;
                    case "broadcast": return WalkBroadcast;
                    default: return WalkDoor;
                }
            }
            switch (kind) {
                case "turnstile": return EditorTurnstile;
                case "swing-door-open": return EditorSwingDoorOpen;
                case "swing-door-close": return EditorSwingDoorClose;
                case "broadcast": return EditorBroadcast;
                default: return EditorDoor;
            }
        }

        /// <summary>Cached 1 m voxel concrete occluder and open stair/escalator diffraction portals for one station document revision.</summary>
        public sealed class Occluder {
            readonly StationIndex index;
            readonly HashSet<StationCellKey> trackSolid;
            readonly AudioPortal[] portals;
            public int SliceTopZ = int.MaxValue;

            public Occluder(StationIndex index, int storeyHeight) {
                this.index = index;
                int sh = Math.Max(3, storeyHeight > 0 ? storeyHeight : 5);
                trackSolid = new HashSet<StationCellKey>();
                var trackAir = new HashSet<StationCellKey>();
                var portalList = new List<AudioPortal>();

                if (index != null) {
                    var tracks = index.ModulesOfType("track");
                    for (int i = 0; i < tracks.Count; i++) {
                        var m = tracks[i];
                        var cells = StationFootprints.TrackCells(m);
                        for (int c = 0; c < cells.Length; c++) {
                            var pt = cells[c];
                            int px = (int)Math.Round(pt.X);
                            int py = (int)Math.Round(pt.Y);
                            int pz = (int)Math.Round(pt.Z);
                            trackSolid.Add(new StationCellKey(px, py, pz));
                            for (int dz = 1; dz < sh; dz++) {
                                trackAir.Add(new StationCellKey(px, py, pz + dz));
                            }
                        }
                    }

                    for (int i = 0; i < tracks.Count; i++) {
                        var m = tracks[i];
                        if (!m.Config.Bool("tunnel") || m.Diversion.HasValue) continue;
                        int d = Math.Max(1, m.Depth);
                        double trRot = m.EffectiveRotation;
                        for (int u = 0; u < m.Width; u++) {
                            for (int side = 0; side < 2; side++) {
                                int j = side == 0 ? -1 : d;
                                StationBlockAxis.RailPoint(m.X, m.Y, trRot, m.RailOffsetX, m.RailOffsetY, u, j, out double rwx, out double rwy);
                                int wx = (int)Math.Floor(rwx + 0.5);
                                int wy = (int)Math.Floor(rwy + 0.5);
                                for (int dz = 0; dz < sh; dz++) {
                                    var key = new StationCellKey(wx, wy, m.Z + dz);
                                    if (!trackAir.Contains(key)) trackSolid.Add(key);
                                }
                            }
                            int roofZ = m.Z + sh;
                            if (roofZ <= 0) {
                                for (int j = 0; j < d; j++) {
                                    StationBlockAxis.RailPoint(m.X, m.Y, trRot, m.RailOffsetX, m.RailOffsetY, u, j, out double rwx, out double rwy);
                                    var key = new StationCellKey((int)Math.Floor(rwx + 0.5), (int)Math.Floor(rwy + 0.5), roofZ);
                                    if (!trackAir.Contains(key)) trackSolid.Add(key);
                                }
                            }
                        }
                    }

                    AddPortals(index.ModulesOfType("stair"), isStair: true, portalList);
                    AddPortals(index.ModulesOfType("escalator"), isStair: false, portalList);
                }

                portals = portalList.ToArray();
            }

            static void AddPortals(IReadOnlyList<StationModuleRecord> modules, bool isStair, List<AudioPortal> dest) {
                for (int i = 0; i < modules.Count; i++) {
                    var m = modules[i];
                    if (isStair && m.Config.Bool("block")) continue;
                    StationPoint p0;
                    StationPoint p1;
                    if (isStair) {
                        var flights = StationRampRules.FlightsOf(m);
                        if (flights != null && flights.Count > 0) {
                            p0 = flights[0].From;
                            p1 = flights[flights.Count - 1].To;
                        } else if (m.From.HasValue && m.To.HasValue) {
                            p0 = m.From.Value;
                            p1 = m.To.Value;
                        } else continue;
                    } else {
                        if (!m.From.HasValue || !m.To.HasValue) continue;
                        p0 = m.From.Value;
                        p1 = m.To.Value;
                    }
                    if (Math.Abs(p1.Z - p0.Z) < 2) continue;
                    var high = p1.Z > p0.Z ? p1 : p0;
                    var low = p1.Z > p0.Z ? p0 : p1;
                    dest.Add(new AudioPortal(
                        new Vector3((float)high.X + 0.5f, (float)high.Y + 0.5f, (float)high.Z + 2.0f),
                        new Vector3((float)low.X + 0.5f, (float)low.Y + 0.5f, (float)low.Z + 2.0f)));
                }
            }

            public AudioPortal[] Portals => portals;

            public float ConcreteScaleAt(int x, int y, int z) {
                if (index == null) return 0f;
                var key = new StationCellKey(x, y, z);
                float authored = -1f;
                if (index.TryGetCell(key, out var cell)) {
                    authored = CellConcreteScale(cell);
                    if (authored >= 1f) return authored;
                }
                if (trackSolid.Contains(key)) return 1f;
                if (authored >= 0f) return authored;
                if (z == 0 && !StationFootprints.IsGroundHole(index, x, y)) return 1f;
                return 0f;
            }

            static float CellConcreteScale(StationCellRecord cell) {
                if (!string.Equals(cell.Fill, "solid", StringComparison.Ordinal)) return 0f;
                var tags = cell.Tags;
                if (tags != null) {
                    for (int i = 0; i < tags.Count; i++) {
                        string tag = tags[i];
                        if (string.Equals(tag, "suspended-ceiling", StringComparison.Ordinal)) return 0f;
                        if (tag.StartsWith("half-wall:", StringComparison.Ordinal) ||
                            tag.StartsWith("half-corner:", StringComparison.Ordinal) ||
                            tag.StartsWith("tri-", StringComparison.Ordinal)) {
                            return 0.5f;
                        }
                    }
                }
                return 1f;
            }
        }

        public static float ConcreteThicknessBetween(Vector3 from, Vector3 to, Occluder occluder, float maxThickness = ConcreteBlockEps) {
            if (occluder == null) return 0f;
            float dx = to.x - from.x;
            float dy = to.y - from.y;
            float dz = to.z - from.z;
            float dist = Mathf.Sqrt(dx * dx + dy * dy + dz * dz);
            if (!(dist > 0.1f)) return 0f;

            float invD = 1f / dist;
            float dirX = dx * invD;
            float dirY = dy * invD;
            float dirZ = dz * invD;

            float tStart = Mathf.Min(0.05f, dist * 0.1f);
            float tEnd = Mathf.Max(tStart, dist - Mathf.Min(0.05f, dist * 0.1f));
            if (tEnd <= tStart) return 0f;

            float sx = from.x + dirX * tStart;
            float sy = from.y + dirY * tStart;
            float sz = from.z + dirZ * tStart;

            int ix = Mathf.FloorToInt(sx);
            int iy = Mathf.FloorToInt(sy);
            int iz = Mathf.FloorToInt(sz);

            int stepX = dirX > 0f ? 1 : dirX < 0f ? -1 : 0;
            int stepY = dirY > 0f ? 1 : dirY < 0f ? -1 : 0;
            int stepZ = dirZ > 0f ? 1 : dirZ < 0f ? -1 : 0;

            float tDeltaX = stepX != 0 ? Mathf.Abs(1f / dirX) : float.PositiveInfinity;
            float tDeltaY = stepY != 0 ? Mathf.Abs(1f / dirY) : float.PositiveInfinity;
            float tDeltaZ = stepZ != 0 ? Mathf.Abs(1f / dirZ) : float.PositiveInfinity;

            float tMaxX = stepX > 0 ? tStart + (ix + 1 - sx) * tDeltaX : stepX < 0 ? tStart + (sx - ix) * tDeltaX : float.PositiveInfinity;
            float tMaxY = stepY > 0 ? tStart + (iy + 1 - sy) * tDeltaY : stepY < 0 ? tStart + (sy - iy) * tDeltaY : float.PositiveInfinity;
            float tMaxZ = stepZ > 0 ? tStart + (iz + 1 - sz) * tDeltaZ : stepZ < 0 ? tStart + (sz - iz) * tDeltaZ : float.PositiveInfinity;

            int sliceTop = occluder.SliceTopZ;
            float t = tStart;
            float concrete = 0f;
            int maxSteps = Mathf.CeilToInt(dist * 3f) + 6;

            for (int i = 0; i < maxSteps && t < tEnd; i++) {
                float tNext = Mathf.Min(tEnd, Mathf.Min(tMaxX, Mathf.Min(tMaxY, tMaxZ)));
                float seg = tNext - t;
                if (seg > 1e-6f && iz <= sliceTop) {
                    float scale = occluder.ConcreteScaleAt(ix, iy, iz);
                    if (scale > 0f) {
                        concrete += seg * scale;
                        if (concrete >= maxThickness) return concrete;
                    }
                }
                t = tNext;
                if (t >= tEnd) break;
                if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
                    ix += stepX;
                    tMaxX += tDeltaX;
                } else if (tMaxY <= tMaxZ) {
                    iy += stepY;
                    tMaxY += tDeltaY;
                } else {
                    iz += stepZ;
                    tMaxZ += tDeltaZ;
                }
            }
            return concrete;
        }

        public static bool IsOccludedByConcrete(Vector3 from, Vector3 to, Occluder occluder) =>
            ConcreteThicknessBetween(from, to, occluder, ConcreteBlockEps) >= ConcreteBlockEps;

        static float PointAttenuation(float distance, float reference, float radius) {
            if (!(distance < radius)) return 0f;
            float fade = Mathf.Clamp01((radius - distance) / (radius * 0.2f));
            return (reference / Mathf.Max(reference, distance)) * fade;
        }

        static bool TryDiffractedPortalMix(
            Vector3 listener,
            Vector3 right,
            Vector3 emitter,
            float level,
            DistanceProfile profile,
            Occluder occluder,
            out float gain,
            out float pan) {
            gain = 0f;
            pan = 0f;
            var portals = occluder?.Portals;
            if (portals == null || portals.Length == 0) return false;

            float bestGain = 0f;
            float bestPan = 0f;
            for (int i = 0; i < portals.Length; i++) {
                var portal = portals[i];
                for (int dir = 0; dir < 2; dir++) {
                    var near = dir == 0 ? portal.A : portal.B;
                    var far = dir == 0 ? portal.B : portal.A;
                    if (Mathf.Abs(near.z - listener.z) > 2.6f) continue;
                    float dxNear = near.x - listener.x;
                    float dyNear = near.y - listener.y;
                    float horizNear = Mathf.Sqrt(dxNear * dxNear + dyNear * dyNear);
                    if (horizNear >= StairPortalRadiusMetres) continue;

                    float dzNear = near.z - listener.z;
                    float dNear = Mathf.Sqrt(dxNear * dxNear + dyNear * dyNear + dzNear * dzNear);
                    float dFar = Vector3.Distance(emitter, far);
                    float totalDist = dNear + portal.ShaftLen + dFar;
                    if (totalDist >= profile.Radius) continue;

                    if (IsOccludedByConcrete(listener, near, occluder)) continue;
                    if (IsOccludedByConcrete(far, emitter, occluder)) continue;

                    float openingFade = 1f - horizNear / StairPortalRadiusMetres;
                    float g = level * PointAttenuation(totalDist, profile.Reference, profile.Radius) * openingFade * StairPortalGain;
                    if (g > bestGain) {
                        bestGain = g;
                        bestPan = dNear > 1e-4f
                            ? Mathf.Clamp((dxNear * right.x + dyNear * right.y + dzNear * right.z) / dNear, -1f, 1f)
                            : 0f;
                    }
                }
            }
            if (bestGain > 1e-5f) {
                gain = bestGain;
                pan = bestPan;
                return true;
            }
            return false;
        }

        public static CombinedMix CombineEmitters(
            Vector3 listener,
            Vector3 right,
            IReadOnlyList<AudioEmitter> emitters,
            DistanceProfile profile,
            Occluder occluder,
            float maxGain = 1f) {
            float energy = 0f;
            float panWeighted = 0f;
            Vector3 nearest = default;
            bool hasNearest = false;
            float bestGain = 0f;
            int audibleCount = 0;

            for (int i = 0; i < emitters.Count; i++) {
                var e = emitters[i];
                var p = e.Position;
                float dx = p.x - listener.x;
                float dy = p.y - listener.y;
                float dz = p.z - listener.z;
                float distance = Mathf.Sqrt(dx * dx + dy * dy + dz * dz);
                if (distance >= profile.Radius) continue;

                float g;
                float pan;
                if (occluder != null && IsOccludedByConcrete(listener, p, occluder)) {
                    if (!TryDiffractedPortalMix(listener, right, p, e.Level, profile, occluder, out g, out pan)) continue;
                } else {
                    g = e.Level * PointAttenuation(distance, profile.Reference, profile.Radius);
                    pan = distance > 1e-6f ? Mathf.Clamp((dx * right.x + dy * right.y + dz * right.z) / distance, -1f, 1f) : 0f;
                }
                if (g <= 1e-5f) continue;
                float g2 = g * g;
                energy += g2;
                panWeighted += g2 * pan;
                audibleCount++;
                if (g > bestGain) {
                    bestGain = g;
                    nearest = p;
                    hasNearest = true;
                }
            }

            if (energy <= 0f || !hasNearest) return default;
            return new CombinedMix(
                Mathf.Min(maxGain, Mathf.Sqrt(energy)),
                Mathf.Clamp(panWeighted / energy, -1f, 1f),
                nearest,
                true,
                audibleCount);
        }

        /* ---------------------------------------- Crowd clustering */

        struct CrowdBucket {
            public float X;
            public float Y;
            public float Z;
            public int Count;
        }

        public static CombinedMix CombineCrowd(
            IReadOnlyList<PassengerPose> trayPassengers,
            StationPassengerFrame[] passengers,
            int stride,
            Vector3 listener,
            Vector3 right,
            Occluder occluder,
            bool walkMode,
            List<AudioEmitter> scratch) {
            scratch.Clear();
            var buckets = new Dictionary<long, CrowdBucket>(32);
            if (trayPassengers != null) {
                for (int i = 0; i < trayPassengers.Count; i += stride) {
                    var p = trayPassengers[i];
                    AddCrowdSample(buckets, (float)p.X, (float)p.Y, (float)p.Z);
                }
            } else if (passengers != null) {
                for (int i = 0; i < passengers.Length; i += stride) {
                    var p = passengers[i];
                    if (!p.Visible) continue;
                    AddCrowdSample(buckets, (float)p.X, (float)p.Y, (float)p.Z);
                }
            }
            if (buckets.Count == 0) return default;

            foreach (var b in buckets.Values) {
                float level = Mathf.Min(0.65f, 0.12f + Mathf.Log(1f + b.Count * stride, 2f) * 0.09f);
                scratch.Add(new AudioEmitter(new Vector3(b.X / b.Count, b.Y / b.Count, b.Z / b.Count + 1.2f), level));
            }
            return CombineEmitters(listener, right, scratch, AmbientProfile("crowd", walkMode), occluder, 0.72f);
        }

        static void AddCrowdSample(Dictionary<long, CrowdBucket> buckets, float x, float y, float z) {
            if (!float.IsFinite(x) || !float.IsFinite(y) || !float.IsFinite(z)) return;
            long bx = Mathf.FloorToInt(x / 16f);
            long by = Mathf.FloorToInt(y / 16f);
            long bz = Mathf.FloorToInt(z / 5f);
            long key = ((bx + 0x10000L) << 36) | ((by + 0x10000L) << 16) | (bz + 0x8000L);
            buckets.TryGetValue(key, out var b);
            b.X += x;
            b.Y += y;
            b.Z += z;
            b.Count++;
            buckets[key] = b;
        }

        /* ---------------------------------------- Rolling-stock emitter geometry */

        static bool IsMotorCar(string stock, int cars, int car) {
            if (cars <= 0) return true;
            if (cars == 2) return true;
            if (cars == 3) return car == 0 || car == 2;
            string cls = string.IsNullOrEmpty(stock) ? "B" : stock.ToUpperInvariant();
            string layout = null;
            if (cars == 4) {
                layout = (cls == "C" || cls == "D") ? ".><." : ".<>.";
            } else if (cars == 6) {
                layout = cls == "L" ? ">.>..<" : ".>..<.";
            } else if (cars == 8) {
                switch (cls) {
                    case "A": layout = ".<.<..>."; break;
                    case "B": layout = ".>.<..>."; break;
                    case "C": layout = "..>..<.."; break;
                    case "D": layout = ".>....<."; break;
                    case "L": layout = ">.>...<."; break;
                }
            }
            if (layout != null && car >= 0 && car < layout.Length) return layout[car] != '.';
            return car == 0 || car == cars - 1;
        }

        static float StockWidth(string stock) {
            switch ((stock ?? "B").ToUpperInvariant()) {
                case "A": return 3.0f;
                case "L": return 2.8f;
                case "D": return 3.3f;
                case "C": return 2.6f;
                default: return 2.8f;
            }
        }

        static void ResolveTrainBasis(TrainConsistView train, out Vector3 origin, out float fx, out float fy, out float scale, out string stock, out int cars) {
            origin = train.Root != null
                ? StationCoordinates.WorldToDocument(train.Root.transform.position)
                : train.DocumentPosition;
            scale = train.Scale > 0f ? train.Scale : 1f;
            stock = !string.IsNullOrEmpty(train.Stock) ? train.Stock : (train.Berth?.Stock ?? "B");
            cars = train.Cars > 0 ? train.Cars : (train.Berth != null && train.Berth.Cars > 0 ? train.Berth.Cars : 6);
            if (train.Berth != null) {
                int dir = train.Berth.DirectionSign >= 0 ? 1 : -1;
                fx = train.Berth.Facing.x * dir;
                fy = train.Berth.Facing.y * dir;
            } else {
                fx = 1f;
                fy = 0f;
            }
            float len = Mathf.Sqrt(fx * fx + fy * fy);
            if (len > 1e-5f) { fx /= len; fy /= len; } else { fx = 1f; fy = 0f; }
        }

        public static void CollectTrainTractionEmitters(TrainConsistView train, List<AudioEmitter> dest) {
            dest.Clear();
            ResolveTrainBasis(train, out var origin, out float fx, out float fy, out float scale, out string stock, out int cars);
            float carLen = (float)StationServiceCadence.CarLength(stock);
            float total = carLen * cars;
            float wz = origin.z + 1.15f * scale;
            for (int c = 0; c < cars; c++) {
                float carCentre = c * carLen + carLen * 0.5f - total * 0.5f;
                float level = IsMotorCar(stock, cars, c) ? 0.40f : 0.34f;
                for (int s = -1; s <= 1; s += 2) {
                    float along = (carCentre + s * carLen * 0.25f) * scale;
                    dest.Add(new AudioEmitter(new Vector3(origin.x + fx * along, origin.y + fy * along, wz), level));
                }
            }
            if (dest.Count == 0) dest.Add(new AudioEmitter(new Vector3(origin.x, origin.y, wz), 0.40f));
        }

        public static void CollectTrainDoorEmitters(TrainConsistView train, List<AudioEmitter> dest) {
            dest.Clear();
            int sides = train.DoorBankMask;
            if (sides == 0) return;
            ResolveTrainBasis(train, out var origin, out float fx, out float fy, out float scale, out string stock, out int cars);
            float halfW = StockWidth(stock) * 0.5f * scale;
            float nx = -fy;
            float ny = fx;
            float wz = origin.z + 1.15f * scale;
            var offsets = StationServiceCadence.DoorCentres(stock, cars, scale, passengerOnly: true);
            for (int i = 0; i < offsets.Length; i++) {
                float along = (float)offsets[i];
                float cx = origin.x + fx * along;
                float cy = origin.y + fy * along;
                if ((sides & 1) != 0) dest.Add(new AudioEmitter(new Vector3(cx + nx * halfW, cy + ny * halfW, wz), 1f));
                if ((sides & 2) != 0) dest.Add(new AudioEmitter(new Vector3(cx - nx * halfW, cy - ny * halfW, wz), 1f));
            }
            if (dest.Count == 0) dest.Add(new AudioEmitter(new Vector3(origin.x, origin.y, wz), 1f));
        }

        public static void CollectTrainBroadcastEmitters(TrainConsistView train, List<AudioEmitter> dest) {
            dest.Clear();
            int sides = train.DoorBankMask;
            ResolveTrainBasis(train, out var origin, out float fx, out float fy, out float scale, out string stock, out int cars);
            float totalLen = (float)StationServiceCadence.CarLength(stock) * cars * scale;
            int count = Mathf.Max(1, Mathf.RoundToInt(totalLen / 12f));
            float halfW = (StockWidth(stock) * 0.5f + 1.2f) * scale;
            float nx = -fy;
            float ny = fx;
            float wz = origin.z + 2.8f * scale;
            for (int i = 0; i < count; i++) {
                float frac = count == 1 ? 0f : (i / (float)(count - 1)) - 0.5f;
                float along = frac * Mathf.Max(0f, totalLen - 6f);
                float cx = origin.x + fx * along;
                float cy = origin.y + fy * along;
                if (sides == 0) {
                    dest.Add(new AudioEmitter(new Vector3(cx, cy, wz), 1f));
                } else {
                    if ((sides & 1) != 0) dest.Add(new AudioEmitter(new Vector3(cx + nx * halfW, cy + ny * halfW, wz), 1f));
                    if ((sides & 2) != 0) dest.Add(new AudioEmitter(new Vector3(cx - nx * halfW, cy - ny * halfW, wz), 1f));
                }
            }
        }

        /* ---------------------------------------- Per-frame speed-safe event tracker */

        public readonly struct AudioEventRecord {
            public readonly string Kind;
            public readonly Vector3 Position;
            public readonly float Gain;
            public readonly float Pan;
            public readonly string TrainId;

            public AudioEventRecord(string kind, Vector3 position, float gain, float pan, string trainId) {
                Kind = kind;
                Position = position;
                Gain = gain;
                Pan = pan;
                TrainId = trainId;
            }
        }

        sealed class TrainEventState {
            public int ServiceSequence = -1;
            public TrainPhase LastPhase = TrainPhase.None;
            public bool OpenWarningEmitted;
            public bool OpenedEmitted;
            public bool BroadcastEmitted;
            public bool WarningEmitted;
            public bool CloseEmitted;
            public bool CrewOpenEmitted;
            public bool CrewCloseEmitted;
        }

        struct SwingDoorAudioState {
            public float LastFraction;
            public bool ClosePending;
        }

        /// <summary>Tracks per-consist door/PA transitions, crew doors, regular swing doors, and per-gate crossings without dropping cues at 4×/16×/64×.</summary>
        public sealed class EventTracker {
            readonly Dictionary<string, TrainEventState> trains = new Dictionary<string, TrainEventState>(StringComparer.Ordinal);
            readonly Dictionary<string, int> gateServed = new Dictionary<string, int>(StringComparer.Ordinal);
            readonly Dictionary<string, SwingDoorAudioState> swingDoors = new Dictionary<string, SwingDoorAudioState>(StringComparer.Ordinal);
            readonly List<AudioEmitter> scratchEmitters = new List<AudioEmitter>(64);
            readonly List<AudioEmitter> scratchCloseEmitters = new List<AudioEmitter>(16);
            bool gatesSeeded;
            bool swingDoorsSeeded;

            public void Reset() {
                trains.Clear();
                gateServed.Clear();
                swingDoors.Clear();
                gatesSeeded = false;
                swingDoorsSeeded = false;
            }

            public void CollectTrainEvents(
                IEnumerable<TrainConsistView> consists,
                Vector3 listener,
                Vector3 right,
                Occluder occluder,
                bool walkMode,
                List<AudioEventRecord> dest) {
                if (consists == null) return;

                foreach (var train in consists) {
                    if (train == null || train.Root == null || !train.Root.activeInHierarchy) continue;
                    string id = train.TrainId ?? "";
                    if (id.Length == 0) continue;

                    if (!trains.TryGetValue(id, out var st)) {
                        st = new TrainEventState();
                        trains[id] = st;
                    }

                    bool resetSeq = train.Phase == TrainPhase.None ||
                        (train.ServiceSequence != 0 && st.ServiceSequence != train.ServiceSequence) ||
                        (train.Phase == TrainPhase.Approach && st.LastPhase != TrainPhase.Approach);
                    if (resetSeq) {
                        st.ServiceSequence = train.ServiceSequence;
                        st.OpenWarningEmitted = false;
                        st.OpenedEmitted = false;
                        st.BroadcastEmitted = false;
                        st.WarningEmitted = false;
                        st.CloseEmitted = false;
                        st.CrewOpenEmitted = false;
                        st.CrewCloseEmitted = false;
                    }
                    st.LastPhase = train.Phase;

                    if (train.DoorBankMask == 0 || train.Phase == TrainPhase.None || train.Phase == TrainPhase.Approach) {
                        continue;
                    }

                    double phaseSeconds = train.LivePhaseSeconds;
                    if (train.Phase == TrainPhase.Berth) {
                        if (!st.CrewOpenEmitted &&
                            phaseSeconds >= StationSimConstants.TrainBerthHold * TrainConsistView.CrewDoorPullStart) {
                            st.CrewOpenEmitted = true;
                            EmitCrewDoorEvent("swing-door-open", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.OpenWarningEmitted &&
                            phaseSeconds >= StationSimConstants.TrainBerthHold * TrainConsistView.CrewOpenWarnProgress) {
                            st.OpenWarningEmitted = true;
                            EmitTrainEvent("door-open-warning", train, listener, right, occluder, walkMode, dest);
                        }
                        continue;
                    }

                    // Order guarantees swing-door-open -> door-open-warning -> door-open -> broadcast -> door-warning -> door-close -> swing-door-close
                    // even when 16× / 64× jumps past intermediate phases between audio ticks.
                    if (train.Phase == TrainPhase.Opening) {
                        if (!st.CrewOpenEmitted) {
                            st.CrewOpenEmitted = true;
                            EmitCrewDoorEvent("swing-door-open", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.OpenWarningEmitted) {
                            st.OpenWarningEmitted = true;
                            EmitTrainEvent("door-open-warning", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.OpenedEmitted) {
                            st.OpenedEmitted = true;
                            EmitTrainEvent("door-open", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.BroadcastEmitted && phaseSeconds >= 2.2) {
                            st.BroadcastEmitted = true;
                            EmitTrainEvent("broadcast", train, listener, right, occluder, walkMode, dest);
                        }
                    } else if (train.Phase == TrainPhase.Dwell) {
                        if (!st.CrewOpenEmitted) {
                            st.CrewOpenEmitted = true;
                            EmitCrewDoorEvent("swing-door-open", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.OpenWarningEmitted) {
                            st.OpenWarningEmitted = true;
                            EmitTrainEvent("door-open-warning", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.OpenedEmitted) {
                            st.OpenedEmitted = true;
                            EmitTrainEvent("door-open", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.BroadcastEmitted) {
                            st.BroadcastEmitted = true;
                            EmitTrainEvent("broadcast", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.WarningEmitted && phaseSeconds >= StationSimConstants.TrainDwell - DoorWarningLights.PreCloseWarningSeconds) {
                            st.WarningEmitted = true;
                            EmitTrainEvent("door-warning", train, listener, right, occluder, walkMode, dest);
                        }
                    } else if (train.Phase == TrainPhase.Closing) {
                        if (!st.WarningEmitted) {
                            st.WarningEmitted = true;
                            EmitTrainEvent("door-warning", train, listener, right, occluder, walkMode, dest);
                        }
                        if (!st.CloseEmitted &&
                            (phaseSeconds >= StationSimConstants.TrainDoorTravel - DoorCloseSlamLeadSeconds ||
                             train.DoorFraction <= 0.20f)) {
                            st.CloseEmitted = true;
                            EmitTrainEvent("door-close", train, listener, right, occluder, walkMode, dest);
                        }
                    } else if (train.Phase == TrainPhase.Hold || train.Phase == TrainPhase.Depart) {
                        if (st.OpenedEmitted && !st.WarningEmitted) {
                            st.WarningEmitted = true;
                            EmitTrainEvent("door-warning", train, listener, right, occluder, walkMode, dest);
                        }
                        if (st.OpenedEmitted && !st.CloseEmitted) {
                            st.CloseEmitted = true;
                            EmitTrainEvent("door-close", train, listener, right, occluder, walkMode, dest);
                        }
                        if (st.CrewOpenEmitted && !st.CrewCloseEmitted &&
                            (train.Phase == TrainPhase.Depart ||
                             phaseSeconds >= StationSimConstants.TrainDepartHold * TrainConsistView.CrewReturnShare * (1f - TrainConsistView.CrewDoorCloseCueProgress))) {
                            st.CrewCloseEmitted = true;
                            EmitCrewDoorEvent("swing-door-close", train, listener, right, occluder, walkMode, dest);
                        }
                    }
                }
            }

            void EmitCrewDoorEvent(
                string kind,
                TrainConsistView train,
                Vector3 listener,
                Vector3 right,
                Occluder occluder,
                bool walkMode,
                List<AudioEventRecord> dest) {
                scratchEmitters.Clear();
                scratchEmitters.Add(new AudioEmitter(train.CrewDoorDocumentPosition(), 1f));
                var mix = CombineEmitters(listener, right, scratchEmitters, EventProfile(kind, walkMode), occluder, 1f);
                if (mix.HasNearest && mix.Gain > 0.015f) {
                    dest.Add(new AudioEventRecord(kind, mix.Nearest, mix.Gain, mix.Pan, train.TrainId));
                }
            }

            public void CollectSwingDoorEvents(
                OpeningModuleSet openings,
                Vector3 listener,
                Vector3 right,
                Occluder occluder,
                bool walkMode,
                List<AudioEventRecord> dest) {
                if (openings == null || openings.Views == null) return;

                if (!swingDoorsSeeded) {
                    foreach (var view in openings.Views) {
                        if (view == null || string.IsNullOrEmpty(view.ModuleId) ||
                            (view.Kind != OpeningKind.SwingDoor && view.Kind != OpeningKind.Cubicle)) continue;
                        float frac = view.Leaves != null && view.Leaves.Count > 0 ? view.Leaves[0].Fraction : 0f;
                        swingDoors[view.ModuleId] = new SwingDoorAudioState { LastFraction = frac, ClosePending = frac > 0.02f };
                    }
                    swingDoorsSeeded = true;
                    return;
                }

                scratchEmitters.Clear();
                scratchCloseEmitters.Clear();
                foreach (var view in openings.Views) {
                    if (view == null || string.IsNullOrEmpty(view.ModuleId) || view.Holder == null ||
                        (view.Kind != OpeningKind.SwingDoor && view.Kind != OpeningKind.Cubicle)) continue;
                    if (view.Leaves == null || view.Leaves.Count == 0) continue;
                    float cur = view.Leaves[0].Fraction;
                    if (!swingDoors.TryGetValue(view.ModuleId, out var state)) {
                        swingDoors[view.ModuleId] = new SwingDoorAudioState { LastFraction = cur, ClosePending = cur > 0.02f };
                        continue;
                    }
                    float prev = state.LastFraction;
                    if (prev <= 0.02f && cur > 0.02f) {
                        state.ClosePending = true;
                        var doc = StationCoordinates.WorldToDocument(view.Holder.position);
                        scratchEmitters.Add(new AudioEmitter(new Vector3(doc.x, doc.y, doc.z + 1.1f), 1f));
                    } else if (state.ClosePending && cur < prev && ((prev > 0.25f && cur <= 0.25f) || (prev > 0.02f && cur <= 0.02f))) {
                        state.ClosePending = false;
                        var doc = StationCoordinates.WorldToDocument(view.Holder.position);
                        scratchCloseEmitters.Add(new AudioEmitter(new Vector3(doc.x, doc.y, doc.z + 1.1f), 1f));
                    }
                    state.LastFraction = cur;
                    swingDoors[view.ModuleId] = state;
                }

                if (scratchEmitters.Count > 0) {
                    var openMix = CombineEmitters(listener, right, scratchEmitters, EventProfile("swing-door-open", walkMode), occluder, 1f);
                    if (openMix.HasNearest && openMix.Gain > 0.015f) {
                        dest.Add(new AudioEventRecord("swing-door-open", openMix.Nearest, openMix.Gain, openMix.Pan, null));
                    }
                }
                if (scratchCloseEmitters.Count > 0) {
                    var closeMix = CombineEmitters(listener, right, scratchCloseEmitters, EventProfile("swing-door-close", walkMode), occluder, 1f);
                    if (closeMix.HasNearest && closeMix.Gain > 0.015f) {
                        dest.Add(new AudioEventRecord("swing-door-close", closeMix.Nearest, closeMix.Gain, closeMix.Pan, null));
                    }
                }
            }

            void EmitTrainEvent(
                string kind,
                TrainConsistView train,
                Vector3 listener,
                Vector3 right,
                Occluder occluder,
                bool walkMode,
                List<AudioEventRecord> dest) {
                if (string.Equals(kind, "broadcast", StringComparison.Ordinal)) {
                    CollectTrainBroadcastEmitters(train, scratchEmitters);
                } else {
                    CollectTrainDoorEmitters(train, scratchEmitters);
                }
                var mix = CombineEmitters(listener, right, scratchEmitters, EventProfile(kind, walkMode), occluder, 1f);
                if (mix.HasNearest && mix.Gain > 0.015f) {
                    dest.Add(new AudioEventRecord(kind, mix.Nearest, mix.Gain, mix.Pan, train.TrainId));
                }
            }

            public void CollectGateEvents(
                StationGateFrame[] gates,
                StationIndex index,
                Vector3 listener,
                Vector3 right,
                Occluder occluder,
                bool walkMode,
                List<AudioEventRecord> dest) {
                if (gates == null || gates.Length == 0 || index == null) return;
                if (!gatesSeeded) {
                    for (int i = 0; i < gates.Length; i++) {
                        if (!string.IsNullOrEmpty(gates[i].Id)) gateServed[gates[i].Id] = gates[i].Served;
                    }
                    gatesSeeded = true;
                    return;
                }

                scratchEmitters.Clear();
                for (int i = 0; i < gates.Length; i++) {
                    var g = gates[i];
                    if (string.IsNullOrEmpty(g.Id)) continue;
                    bool hadPrev = gateServed.TryGetValue(g.Id, out int prev);
                    gateServed[g.Id] = g.Served;
                    if (!hadPrev || g.Served <= prev) continue;
                    if (index.TryGetModule(g.Id, out var mod)) {
                        scratchEmitters.Add(new AudioEmitter(new Vector3(mod.X + 0.5f, mod.Y + 0.5f, mod.Z + 0.9f), 1f));
                    }
                }
                if (scratchEmitters.Count == 0) return;

                var mix = CombineEmitters(listener, right, scratchEmitters, EventProfile("turnstile", walkMode), occluder, 1f);
                if (mix.HasNearest && mix.Gain > 0.015f) {
                    dest.Add(new AudioEventRecord("turnstile", mix.Nearest, mix.Gain, mix.Pan, null));
                }
            }
        }
    }
}
