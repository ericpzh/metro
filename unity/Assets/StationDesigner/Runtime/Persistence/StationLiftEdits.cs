using System;
using System.Globalization;
using Metro.Build;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Metro.Persistence {
    /// <summary>
    /// The elevator's own record patch (plan 27 §5). A shaft's growth is not a move: the record
    /// keeps its id and column and only `from`/`to` and the stacked `cfg.rises` change, so this
    /// patches those fields **in place** and leaves every other authored field — the door map,
    /// the size, anything this port has not met — exactly as it was. A generic module replace
    /// would drop the unknown fields, which is why the lift has its own writer.
    /// </summary>
    public static class StationLiftEdits {
        /// <summary>
        /// Patch one lift's reach and rises through the bounded retained local edit path
        /// (<see cref="StationLocalEdit.TryApplyModuleInPlace"/>), optionally carving any solid
        /// blocks displaced by the grown shaft in the same atomic commit and/or pruning the
        /// trimmed landing's door override, while preserving every other authored field
        /// (`doors`, `style`, `size`, etc.).
        /// </summary>
        public static StationReadResult TryApplyLocal(StationReadResult committed, StationEditDraft draft,
            string sourceId, out string code, StationCellPatch cellPatch = null, int? removeDoorLevel = null) {
            code = null;
            if (draft == null || string.IsNullOrEmpty(draft.Id)) { code = "bad-payload"; return null; }
            if (committed?.Document == null || committed.Index == null) { code = "no-document"; return null; }
            var rises = draft.Text("rises");
            JToken risesToken = null;
            if (rises.Length > 0) {
                try { risesToken = JToken.Parse(rises); }
                catch (JsonException) { code = "bad-payload"; return null; }
            }
            return StationLocalEdit.TryApplyModuleInPlace(committed, draft.Id, record => {
                if (draft.From.HasValue) record["from"] = Point(draft.From.Value);
                if (draft.To.HasValue) record["to"] = Point(draft.To.Value);
                if (risesToken != null) {
                    if (!(record["cfg"] is JObject cfg)) {
                        cfg = new JObject();
                        record["cfg"] = cfg;
                    }
                    cfg["rises"] = risesToken.DeepClone();
                }
                if (removeDoorLevel.HasValue && record["cfg"] is JObject doorCfg) {
                    RemoveDoorOverride(doorCfg, removeDoorLevel.Value);
                }
                return null;
            }, sourceId, out code, cellPatch);
        }

        /// <summary>Rewrite one lift's reach and rises (and optional displaced cell writes); returns the new envelope or null with a code.</summary>
        public static string Apply(string savedJson, StationEditDraft draft, out string code,
            StationCellPatch cellPatch = null, int? removeDoorLevel = null) {
            code = null;
            if (draft == null || string.IsNullOrEmpty(draft.Id)) { code = "bad-payload"; return null; }
            if (string.IsNullOrEmpty(savedJson)) { code = "no-document"; return null; }
            JObject envelope;
            try { envelope = JObject.Parse(savedJson); } catch (JsonException) { code = "parse-failed"; return null; }
            if (!(envelope["static"] is JObject state) || !(state["modules"] is JArray modules)) {
                code = "parse-failed";
                return null;
            }
            JObject record = null;
            foreach (var token in modules) {
                if (!(token is JObject module)) continue;
                if (!string.Equals((string)module["id"], draft.Id, StringComparison.Ordinal)) continue;
                record = module;
                break;
            }
            if (record == null) { code = "not-found"; return null; }
            if (draft.From.HasValue) record["from"] = Point(draft.From.Value);
            if (draft.To.HasValue) record["to"] = Point(draft.To.Value);
            if (!(record["cfg"] is JObject cfg)) {
                cfg = new JObject();
                record["cfg"] = cfg;
            }
            var rises = draft.Text("rises");
            if (rises.Length > 0) {
                try { cfg["rises"] = JToken.Parse(rises); } catch (JsonException) { code = "bad-payload"; return null; }
            }
            if (removeDoorLevel.HasValue) RemoveDoorOverride(cfg, removeDoorLevel.Value);
            var nextJson = envelope.ToString(Formatting.None);
            if (cellPatch != null && cellPatch.Writes.Count > 0) {
                return StationCellEdits.Apply(nextJson, cellPatch, out code);
            }
            return nextJson;
        }

        static void RemoveDoorOverride(JObject cfg, int level) {
            if (cfg == null || !(cfg["doors"] is JObject doors)) return;
            doors.Remove(level.ToString(CultureInfo.InvariantCulture));
            if (doors.Count == 0) cfg.Remove("doors");
        }

        static JObject Point(StationPoint point) => new JObject {
            ["x"] = point.X, ["y"] = point.Y, ["z"] = point.Z,
        };
    }
}
