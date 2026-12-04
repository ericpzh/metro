using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>
    /// Pure CCTV optical pose and deterministic monitor-to-CCTV mapping (parity mirror of
    /// <c>game/src/sim/monitors.ts</c>). Resolves exact camera eye/forward poses for all four
    /// CCTV variants (<c>bullet</c>, <c>ptz</c>, <c>dome</c>, <c>post</c>), scores forward
    /// sightlines, interleaves cameras across storeys for 12-pane <c>monitor-wall</c> banks,
    /// and pairs <c>monitor-ceiling</c> driver monitors with the nearest clear same-storey CCTV.
    /// </summary>
    public static class StationCctvCatalog {
        public const int WallCols = 3;
        public const int WallRows = 4;
        public const int WallPanes = WallCols * WallRows;

        public sealed class CameraPose {
            public string ModuleId = "";
            public string Variant = "bullet";
            /// <summary>Document-space eye position (clear of housing/dome).</summary>
            public Vector3 DocumentEye;
            /// <summary>Document-space unit forward vector.</summary>
            public Vector3 DocumentForward;
            /// <summary>Unity world-space eye position (<see cref="StationCoordinates.Point"/>).</summary>
            public Vector3 WorldEye;
            /// <summary>Unity world-space unit forward vector.</summary>
            public Vector3 WorldForward;
            /// <summary>Horizontal yaw angle in radians (<c>atan2(fy, fx)</c>, matching <c>ApplyPassengerEye</c>).</summary>
            public float Yaw;
            /// <summary>Negative downward pitch angle in radians.</summary>
            public float Pitch;
            /// <summary>Storey band of the room viewed by this camera.</summary>
            public int StoreyBandZ;
            /// <summary>Short floor badge (e.g. <c>B2</c>, <c>G</c>, <c>F2</c>).</summary>
            public string FloorCode = "G";
            /// <summary>Deterministic camera label (e.g. <c>CAM-01</c>).</summary>
            public string Label = "CAM-01";
            /// <summary>Consecutive clear air cells directly ahead (0..3).</summary>
            public int ClearCells;
        }

        public sealed class MonitorAssignment {
            public string MonitorId = "";
            public bool IsWall;
            public int Cols;
            public int Rows;
            public CameraPose[] Slots = Array.Empty<CameraPose>();
            public int Page;
            public int PageCount = 1;
        }

        public sealed class CatalogResult {
            public readonly List<CameraPose> Catalog = new List<CameraPose>();
            public readonly Dictionary<string, CameraPose> ByCameraId =
                new Dictionary<string, CameraPose>(StringComparer.Ordinal);
            public readonly Dictionary<string, MonitorAssignment> ByMonitorId =
                new Dictionary<string, MonitorAssignment>(StringComparer.Ordinal);
        }

        public static string FloorCode(int bandZ, int levelBase, int storeyHeight) {
            int step = storeyHeight > 0 ? storeyHeight : StationLevelGrid.LadderStep;
            int offset = StationLevelGrid.NormalizeBase(levelBase);
            int rel = bandZ - offset;
            if (rel < 0) return "B" + Math.Max(1, (int)Math.Round(-rel / (double)step));
            if (rel == 0) return "G";
            return "F" + ((int)Math.Round(rel / (double)step) + 1);
        }

        public static void RotateLocal(int rotation, float i, float j, out float x, out float y) {
            int r = ((rotation % 4) + 4) % 4;
            switch (r) {
                case 1: x = -j; y = i; break;
                case 2: x = -i; y = -j; break;
                case 3: x = j; y = -i; break;
                default: x = i; y = j; break;
            }
        }

        public static CameraPose ComputePose(ModuleFacts mod, StationIndex index, StationCeilingMounts mounts,
            StationLevelGrid grid, string label = "CAM-01") {
            string rawVariant = mod.Config.Text("variant");
            string variant = rawVariant == "post" || rawVariant == "ptz" || rawVariant == "dome"
                ? rawVariant
                : "bullet";
            int storeyHeight = grid.StoreyHeight > 0 ? grid.StoreyHeight : StationLevelGrid.LadderStep;
            double ceiling;
            if (variant == "post") {
                ceiling = 4.0;
            } else if (mounts != null) {
                ceiling = mounts.Resolve(mod, StationCeilingMounts.FallbackFor(mod, storeyHeight)).Local;
            } else {
                ceiling = mod.CeilingAnchored ? 0.0 : storeyHeight - 1;
            }
            double underside = mod.ExactZ + 1.0 + ceiling;

            float localX = 0f;
            float localY = 0f;
            double baseZ = underside;
            float downPitch = 0.21f;
            float advance = 0.26f;

            if (variant == "bullet") {
                downPitch = 0.21f;
                localX = -0.05f;
                localY = -0.02f - 0.17f * Mathf.Cos(downPitch);
                baseZ = underside - 0.37 - 0.17 * Mathf.Sin(downPitch);
                advance = 0.26f;
            } else if (variant == "dome") {
                downPitch = 0.28f;
                localX = 0f;
                localY = 0f;
                baseZ = underside - 0.173;
                advance = 0.24f;
            } else {
                downPitch = 0.28f;
                localX = -0.04f;
                localY = 0f;
                baseZ = underside - 0.49;
                advance = 0.26f;
            }

            float cosP = Mathf.Cos(downPitch);
            float sinP = Mathf.Sin(downPitch);
            float eyeLocalX = localX;
            float eyeLocalY = localY - advance * cosP;
            float eyeZ = (float)(baseZ - advance * sinP);
            RotateLocal(mod.Rotation, eyeLocalX, eyeLocalY, out float rx, out float ry);
            RotateLocal(mod.Rotation, 0f, -1f, out float rawFx, out float rawFy);
            // Normalize IEEE-754 negative zero so rot=3 matches Mathf.Atan2(0f, -1f) == +PI.
            float fx = rawFx == 0f ? 0f : rawFx;
            float fy = rawFy == 0f ? 0f : rawFy;

            float eyeX = mod.X + 0.5f + rx;
            float eyeY = mod.Y + 0.5f + ry;
            var docEye = new Vector3(eyeX, eyeY, eyeZ);
            var docFwd = new Vector3(fx * cosP, fy * cosP, -sinP).normalized;
            var worldEye = StationCoordinates.Point(docEye);
            var worldFwd = new Vector3(docFwd.x, docFwd.z, docFwd.y).normalized;

            int clearCells = 3;
            if (index != null) {
                int checkZ = Mathf.FloorToInt(eyeZ);
                int dfx = Mathf.RoundToInt(fx);
                int dfy = Mathf.RoundToInt(fy);
                clearCells = 0;
                for (int step = 1; step <= 3; step++) {
                    var cell = index.GetCell(mod.X + dfx * step, mod.Y + dfy * step, checkZ);
                    if (cell != null && cell.IsSolid) break;
                    clearCells = step;
                }
            }

            int bandZ = grid.Band(Mathf.FloorToInt(eyeZ));
            return new CameraPose {
                ModuleId = mod.Id ?? "",
                Variant = variant,
                DocumentEye = docEye,
                DocumentForward = docFwd,
                WorldEye = worldEye,
                WorldForward = worldFwd,
                Yaw = Mathf.Atan2(fy, fx),
                Pitch = -downPitch,
                StoreyBandZ = bandZ,
                FloorCode = FloorCode(bandZ, grid.LevelBase, storeyHeight),
                Label = label ?? "CAM-01",
                ClearCells = clearCells,
            };
        }

        public static CatalogResult Build(StationDocument document, StationIndex index,
            IReadOnlyDictionary<string, int> pageOffsets = null, StationCeilingMounts mounts = null) {
            var result = new CatalogResult();
            if (document == null) return result;
            var grid = StationLevelGrid.FromDocument(document.LevelBase, document.StoreyHeight);
            mounts ??= index != null ? StationCeilingMounts.ForIndex(index) : StationCeilingMounts.For(document);

            var cctvRecords = index != null ? index.ModulesOfType("cctv") : null;
            var raw = new List<(ModuleFacts mod, CameraPose pose)>();
            if (cctvRecords != null) {
                for (int i = 0; i < cctvRecords.Count; i++) {
                    var rec = cctvRecords[i];
                    if (rec?.Facts == null) continue;
                    raw.Add((rec.Facts, ComputePose(rec.Facts, index, mounts, grid)));
                }
            } else {
                var modules = document.Modules;
                for (int i = 0; i < modules.Count; i++) {
                    var rec = modules[i];
                    if (rec?.Facts == null || !string.Equals(rec.Type, "cctv", StringComparison.Ordinal)) continue;
                    raw.Add((rec.Facts, ComputePose(rec.Facts, index, mounts, grid)));
                }
            }

            raw.Sort((a, b) => {
                int c = b.pose.StoreyBandZ.CompareTo(a.pose.StoreyBandZ);
                if (c != 0) return c;
                c = a.mod.X.CompareTo(b.mod.X);
                if (c != 0) return c;
                c = a.mod.Y.CompareTo(b.mod.Y);
                if (c != 0) return c;
                c = a.mod.Z.CompareTo(b.mod.Z);
                if (c != 0) return c;
                return string.CompareOrdinal(a.mod.Id, b.mod.Id);
            });

            var byBand = new Dictionary<int, List<CameraPose>>();
            for (int i = 0; i < raw.Count; i++) {
                var pose = raw[i].pose;
                pose.Label = "CAM-" + (i + 1).ToString("D2", System.Globalization.CultureInfo.InvariantCulture);
                result.ByCameraId[pose.ModuleId] = pose;
                if (!byBand.TryGetValue(pose.StoreyBandZ, out var list)) {
                    list = new List<CameraPose>();
                    byBand[pose.StoreyBandZ] = list;
                }
                list.Add(pose);
            }

            var orderedBands = new List<int>(byBand.Keys);
            orderedBands.Sort((a, b) => b.CompareTo(a));
            var queues = new List<List<CameraPose>>(orderedBands.Count);
            for (int b = 0; b < orderedBands.Count; b++) {
                var list = byBand[orderedBands[b]];
                var clear = new List<CameraPose>();
                var partial = new List<CameraPose>();
                var blocked = new List<CameraPose>();
                for (int i = 0; i < list.Count; i++) {
                    var cam = list[i];
                    if (cam.ClearCells >= 2) clear.Add(cam);
                    else if (cam.ClearCells == 1) partial.Add(cam);
                    else blocked.Add(cam);
                }
                var q = new List<CameraPose>(list.Count);
                AddSpreadOrder(clear, q);
                AddSpreadOrder(partial, q);
                q.AddRange(blocked);
                queues.Add(q);
            }

            bool added = true;
            int cursor = 0;
            while (added) {
                added = false;
                for (int b = 0; b < queues.Count; b++) {
                    if (cursor < queues[b].Count) {
                        result.Catalog.Add(queues[b][cursor]);
                        added = true;
                    }
                }
                cursor++;
            }

            // Collect and assign monitors.
            var walls = new List<ModuleFacts>();
            var ceilings = new List<ModuleFacts>();
            var monitorRecords = index != null ? index.ModulesOfType("monitor") : null;
            if (monitorRecords != null) {
                for (int i = 0; i < monitorRecords.Count; i++) {
                    var rec = monitorRecords[i];
                    if (rec?.Facts == null) continue;
                    if (string.Equals(rec.Facts.Config.Text("mount"), "wall", StringComparison.Ordinal)) walls.Add(rec.Facts);
                    else ceilings.Add(rec.Facts);
                }
            } else {
                var modules = document.Modules;
                for (int i = 0; i < modules.Count; i++) {
                    var rec = modules[i];
                    if (rec?.Facts == null || !string.Equals(rec.Type, "monitor", StringComparison.Ordinal)) continue;
                    if (string.Equals(rec.Facts.Config.Text("mount"), "wall", StringComparison.Ordinal)) walls.Add(rec.Facts);
                    else ceilings.Add(rec.Facts);
                }
            }

            walls.Sort((a, b) => {
                int c = a.Z.CompareTo(b.Z);
                if (c != 0) return c;
                c = a.X.CompareTo(b.X);
                if (c != 0) return c;
                c = a.Y.CompareTo(b.Y);
                if (c != 0) return c;
                return string.CompareOrdinal(a.Id, b.Id);
            });

            int totalCams = result.Catalog.Count;
            int wallPageCount = totalCams > 0 ? Math.Max(1, (totalCams + WallPanes - 1) / WallPanes) : 1;

            for (int wallIndex = 0; wallIndex < walls.Count; wallIndex++) {
                var mon = walls[wallIndex];
                int rawPage = 0;
                if (pageOffsets != null && !string.IsNullOrEmpty(mon.Id)) pageOffsets.TryGetValue(mon.Id, out rawPage);
                int page = ((rawPage % wallPageCount) + wallPageCount) % wallPageCount;
                var slots = new CameraPose[WallPanes];
                if (totalCams > 0) {
                    int start = (wallIndex * WallPanes + page * WallPanes) % totalCams;
                    int count = (totalCams >= (wallIndex + 1) * WallPanes || page > 0)
                        ? Math.Min(WallPanes, totalCams)
                        : Math.Max(0, totalCams - wallIndex * WallPanes);
                    var used = new HashSet<string>(StringComparer.Ordinal);
                    for (int i = 0; i < count; i++) {
                        var cam = result.Catalog[(start + i) % totalCams];
                        if (!used.Add(cam.ModuleId)) continue;
                        slots[i] = cam;
                    }
                }
                result.ByMonitorId[mon.Id] = new MonitorAssignment {
                    MonitorId = mon.Id,
                    IsWall = true,
                    Cols = WallCols,
                    Rows = WallRows,
                    Slots = slots,
                    Page = page,
                    PageCount = wallPageCount,
                };
            }

            var ranked = new List<CameraPose>(result.Catalog.Count);
            for (int i = 0; i < ceilings.Count; i++) {
                var mon = ceilings[i];
                int monBand = grid.Band(mon.Z);
                float mx = mon.X + 0.5f;
                float my = mon.Y + 0.5f;
                ranked.Clear();
                ranked.AddRange(result.Catalog);
                ranked.Sort((a, b) => {
                    int aSame = a.StoreyBandZ == monBand ? 0 : 1;
                    int bSame = b.StoreyBandZ == monBand ? 0 : 1;
                    if (aSame != bSame) return aSame.CompareTo(bSame);
                    int aClear = a.ClearCells >= 2 ? 0 : (a.ClearCells == 1 ? 1 : 2);
                    int bClear = b.ClearCells >= 2 ? 0 : (b.ClearCells == 1 ? 1 : 2);
                    if (aClear != bClear) return aClear.CompareTo(bClear);
                    float da = (a.DocumentEye.x - mx) * (a.DocumentEye.x - mx) + (a.DocumentEye.y - my) * (a.DocumentEye.y - my);
                    float db = (b.DocumentEye.x - mx) * (b.DocumentEye.x - mx) + (b.DocumentEye.y - my) * (b.DocumentEye.y - my);
                    int c = da.CompareTo(db);
                    return c != 0 ? c : string.CompareOrdinal(a.ModuleId, b.ModuleId);
                });
                int pageCount = Math.Max(1, ranked.Count);
                int rawPage = 0;
                if (pageOffsets != null && !string.IsNullOrEmpty(mon.Id)) pageOffsets.TryGetValue(mon.Id, out rawPage);
                int page = ((rawPage % pageCount) + pageCount) % pageCount;
                result.ByMonitorId[mon.Id] = new MonitorAssignment {
                    MonitorId = mon.Id,
                    IsWall = false,
                    Cols = 1,
                    Rows = 1,
                    Slots = new[] { ranked.Count > 0 ? ranked[page] : null },
                    Page = page,
                    PageCount = pageCount,
                };
            }

            return result;
        }

        static void AddSpreadOrder(List<CameraPose> items, List<CameraPose> output) {
            int n = items.Count;
            if (n <= 2) {
                output.AddRange(items);
                return;
            }
            var used = new bool[n];
            int added = 0;
            int step = Math.Max(1, n / 2);
            while (added < n) {
                for (int i = 0; i < n; i += step) {
                    if (!used[i]) {
                        used[i] = true;
                        output.Add(items[i]);
                        added++;
                    }
                }
                if (step == 1) break;
                step = Math.Max(1, step / 2);
            }
        }
    }
}
