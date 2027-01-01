using System;
using System.Collections.Generic;
using Metro.Build;
using Metro.Sim;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Metro.Persistence {
    /// <summary>How an edit verb changes one module in the committed v1 envelope.</summary>
    public enum StationModuleEditMode { Add, Replace, Remove }

    /// <summary>
    /// The document half of the canvas editor (plan 16 §1.5). The resolver in
    /// <see cref="Metro.Build.StationModulePlacement"/> names the candidate; this file
    /// writes exactly that candidate into the committed save and hands the complete
    /// envelope back to <c>StationGameHost.ApplyDocumentEdit</c>, which owns the one
    /// atomic revision bump. Nothing here touches the scene or the revision.
    ///
    /// A move patches the **original** record's identity fields, so unknown authored
    /// fields (a sign's boards, a poster, an exit's name) travel untouched.
    /// </summary>
    public static class StationModuleEdits {
        /// <summary>One candidate as a saved v1 module record.</summary>
        public static JObject ToSaveRecord(StationEditDraft draft) {
            if (draft == null) throw new ArgumentNullException(nameof(draft));
            JToken rotToken = draft.ExactRotation.HasValue && !StationBlockAxis.IsInteger(draft.ExactRotation.Value)
                ? (JToken)new JValue(draft.ExactRotation.Value)
                : new JValue(RotationOf(draft));
            var record = new JObject {
                ["id"] = draft.Id,
                ["type"] = draft.Type,
                ["x"] = draft.X,
                ["y"] = draft.Y,
                ["z"] = draft.ExactZ.HasValue && draft.ExactZ.Value != draft.Z ? new JValue(draft.ExactZ.Value) : new JValue(draft.Z),
                ["rot"] = rotToken,
            };
            if (draft.Axis != 0) record["axis"] = StationBlockAxis.AxisDegrees(draft.Axis);
            if (draft.HasRailOffset && (Math.Abs(draft.RailOffsetX) > 1e-12 || Math.Abs(draft.RailOffsetY) > 1e-12)) {
                record["railOffset"] = new JArray(draft.RailOffsetX, draft.RailOffsetY);
            }
            if (draft.Diversion.HasValue) {
                var divObj = new JObject {
                    ["end"] = draft.Diversion.End,
                    ["across"] = draft.Diversion.Across,
                };
                if (draft.Diversion.HasLead) divObj["lead"] = draft.Diversion.Lead;
                if (draft.Diversion.Crossed) divObj["crossed"] = true;
                record["diversion"] = divObj;
            }
            if (draft.JunctionSide == 1 || draft.JunctionSide == -1) {
                record["junctionSide"] = draft.JunctionSide;
            }
            if (draft.Width > 1) record["w"] = draft.Width;
            bool facility = string.Equals(draft.Type, "shop", StringComparison.Ordinal) ||
                            string.Equals(draft.Type, "booth", StringComparison.Ordinal) ||
                            string.Equals(draft.Type, "retail", StringComparison.Ordinal);
            if (facility) {
                int fh = Math.Max(draft.Height, draft.Depth);
                if (fh > 1) record["h"] = fh;
            } else {
                if (draft.Depth > 1) record["d"] = draft.Depth;
                if (draft.Height > 1) record["h"] = draft.Height;
            }
            if (draft.CeilingAnchored) record["ceilingAnchored"] = true;
            if (draft.PanelHeight > 0) record["panelH"] = draft.PanelHeight;
            if (draft.From.HasValue) record["from"] = Point(draft.From.Value);
            if (draft.To.HasValue) record["to"] = Point(draft.To.Value);
            var cfg = new JObject();
            foreach (var key in draft.Config.Keys) {
                var text = draft.Config[key];
                if (draft.JsonKeys.Contains(key)) {
                    try { cfg[key] = JToken.Parse(text); } catch (JsonException) { cfg[key] = text; }
                } else {
                    cfg[key] = Scalar(key, text);
                }
            }
            // A floor mark's sub-cell aim is authored as `cfg.offset`, never as a
            // fractional anchor (the record itself stays on a whole cell).
            if (Math.Abs(draft.OffsetX) > 1e-9 || Math.Abs(draft.OffsetY) > 1e-9) {
                cfg["offset"] = draft.Type == "psd-end" ? (JToken)new JArray(draft.OffsetX, draft.OffsetY) :
                    new JObject { ["x"] = draft.OffsetX, ["y"] = draft.OffsetY };
            }
            record["cfg"] = cfg;
            return record;
        }

        static JObject Point(StationPoint point) => new JObject {
            ["x"] = point.X, ["y"] = point.Y, ["z"] = point.Z,
        };

        /// <summary>
        /// The saved turn. Every piece is a quarter turn **except** a 细柱: a slim pillar's `rot`
        /// is its in-cell spot among the reference's nine positions (`IN_CELL_POSITIONS`), which
        /// `StationFootprints.PillarOffset` reads back, so normalizing it to four would move a
        /// post the player had stepped around its cell (plan 28 §3).
        /// </summary>
        static int RotationOf(StationEditDraft draft) {
            if (string.Equals(draft.Type, "pillar", StringComparison.Ordinal) &&
                !string.Equals(draft.Text("size"), "thick", StringComparison.Ordinal)) {
                return ((draft.Rotation % 9) + 9) % 9;
            }
            return StationFootprints.NormRot(draft.Rotation);
        }

        /// <summary>
        /// Config keys whose v1 save schema is always a JSON string (ids, names, enum tokens).
        /// Without this guard, numeric line ids such as <c>"1"</c> would serialize as JSON numbers
        /// and fail strict string matching in the TypeScript simulation (<c>m.cfg.line === lineId</c>).
        /// </summary>
        static readonly HashSet<string> StringConfigKeys = new HashSet<string>(StringComparer.Ordinal) {
            "line", "name", "from", "exitId", "edgeId", "bridgeId", "boothId", "pillarId",
            "support", "corner", "flight", "poster", "finish", "bridgeFinish", "tunnelFinish",
            "style", "variant", "colour", "dir", "direction", "power", "psd", "side", "mount",
            "axis", "kind", "door", "align", "spanAlign", "plateSnap", "trackBed", "tunnelLining", "catenaryStyle", "bridgeRailing", "bridgeStopper", "alightSide", "boardSide",
        };

        /// <summary>Config keys whose v1 save schema is a JSON boolean.</summary>
        static readonly HashSet<string> BoolConfigKeys = new HashSet<string>(StringComparer.Ordinal) {
            "open", "headHouse", "covered", "block", "auto", "showEnglish", "bare", "stocked", "tunnel", "bridge", "flat",
        };

        static JToken Scalar(string key, string text) {
            if (StringConfigKeys.Contains(key)) return new JValue(text ?? "");
            if (BoolConfigKeys.Contains(key)) {
                if (string.Equals(text, "true", StringComparison.OrdinalIgnoreCase) || string.Equals(text, "1", StringComparison.Ordinal)) return true;
                if (string.Equals(text, "false", StringComparison.OrdinalIgnoreCase) || string.Equals(text, "0", StringComparison.Ordinal)) return false;
            }
            if (string.Equals(text, "true", StringComparison.OrdinalIgnoreCase)) return true;
            if (string.Equals(text, "false", StringComparison.OrdinalIgnoreCase)) return false;
            if (long.TryParse(text, System.Globalization.NumberStyles.Integer,
                System.Globalization.CultureInfo.InvariantCulture, out var integer)) return integer;
            if (double.TryParse(text, System.Globalization.NumberStyles.Float,
                System.Globalization.CultureInfo.InvariantCulture, out var number)) return number;
            return text;
        }

        /// <summary>
        /// Strip a legacy decimal-zero suffix from a stringified float id (e.g. <c>"1.0"</c> → <c>"1"</c>)
        /// created when an older normalizer stringified JSON floats via <c>JToken.ToString(Formatting.None)</c>.
        /// </summary>
        internal static string NormalizeLegacyFloatId(string text) {
            if (string.IsNullOrEmpty(text)) return text;
            int dot = text.IndexOf('.');
            if (dot <= 0 || dot == text.Length - 1) return text;
            for (int i = 0; i < dot; i++) if (text[i] < '0' || text[i] > '9') return text;
            for (int i = dot + 1; i < text.Length; i++) if (text[i] != '0') return text;
            return text.Substring(0, dot);
        }

        /// <summary>
        /// Repair legacy saves written with numeric string-typed cfg fields (such as <c>"line": 1</c>
        /// or <c>"line": 1.0</c>), stringified float line ids (<c>"line": "1.0"</c>), or numeric track
        /// boolean flags (<c>"bridge": 1</c> / <c>"tunnel": 1</c>) in place.
        /// </summary>
        internal static void NormalizeModuleConfigInPlace(JObject module) {
            if (module == null || !(module["cfg"] is JObject cfg)) return;
            foreach (var prop in cfg.Properties()) {
                var value = prop.Value;
                if (value == null) continue;
                if (StringConfigKeys.Contains(prop.Name)) {
                    if (value.Type == JTokenType.Integer || value.Type == JTokenType.Float || value.Type == JTokenType.Boolean) {
                        prop.Value = new JValue(StationDocumentReader.Str(value));
                    } else if (string.Equals(prop.Name, "line", StringComparison.Ordinal) && value.Type == JTokenType.String) {
                        var raw = (string)value ?? "";
                        var repaired = NormalizeLegacyFloatId(raw);
                        if (!string.Equals(repaired, raw, StringComparison.Ordinal)) {
                            prop.Value = new JValue(repaired);
                        }
                    }
                }
            }
            if (string.Equals(StationDocumentReader.Str(module["type"]), "track", StringComparison.Ordinal)) {
                NormalizeTrackFlag(cfg, "bridge");
                NormalizeTrackFlag(cfg, "tunnel");
            }
        }

        static void NormalizeTrackFlag(JObject cfg, string key) {
            var token = cfg[key];
            if (token == null) return;
            if (token.Type == JTokenType.Integer || token.Type == JTokenType.Float) {
                cfg[key] = Math.Abs(StationDocumentReader.Num(token)) > 1e-9;
            } else if (token.Type == JTokenType.String) {
                var text = ((string)token ?? "").Trim();
                if (string.Equals(text, "true", StringComparison.OrdinalIgnoreCase) || string.Equals(text, "1", StringComparison.Ordinal)) {
                    cfg[key] = true;
                } else if (string.Equals(text, "false", StringComparison.OrdinalIgnoreCase) || string.Equals(text, "0", StringComparison.Ordinal)) {
                    cfg[key] = false;
                }
            }
        }

        /// <summary>
        /// Apply one edit to the committed v1 envelope text. Returns the complete new
        /// envelope; a missing target or an unreadable save returns null with a stable
        /// code, leaving the caller's document untouched.
        /// </summary>
        public static string Apply(string savedJson, StationModuleEditMode mode, StationEditDraft draft, string removeId,
            out string code) {
            code = null;
            if (string.IsNullOrEmpty(savedJson)) { code = "no-document"; return null; }
            JObject envelope;
            try { envelope = JObject.Parse(savedJson); } catch (JsonException) { code = "parse-failed"; return null; }
            if (!ApplyToEnvelope(envelope, mode, draft, removeId, out code)) return null;
            return envelope.ToString(Formatting.None);
        }

        /// <summary>
        /// The surgical half: patch one module in a parsed v1 envelope **in place** (plan 30 §2).
        /// The caller owns the tree, so a committed document's envelope is cloned before it is
        /// handed here.
        /// </summary>
        public static bool ApplyToEnvelope(JObject envelope, StationModuleEditMode mode, StationEditDraft draft,
            string removeId, out string code) {
            code = null;
            if (envelope == null) { code = "no-document"; return false; }
            if (!(envelope["static"] is JObject state) || !(state["modules"] is JArray modules)) {
                code = "parse-failed";
                return false;
            }
            switch (mode) {
                case StationModuleEditMode.Remove: {
                    var existing = Find(modules, removeId);
                    if (existing == null) { code = "not-found"; return false; }
                    if (string.Equals((string)existing["type"], "platform-edge", StringComparison.Ordinal)) {
                        var cfg = existing["cfg"] as JObject;
                        if (string.Equals((string)cfg?["psd"], "none", StringComparison.Ordinal)) {
                            code = "no-change";
                            return false;
                        }
                        if (cfg == null) { cfg = new JObject(); existing["cfg"] = cfg; }
                        cfg["psd"] = "none";
                        string fromId = (string)cfg["from"] ?? "";
                        string side = (string)cfg["side"] ?? "";
                        if (fromId.Length > 0 && (side == "left" || side == "right")) {
                            var track = Find(modules, fromId);
                            if (track != null && string.Equals((string)track["type"], "track", StringComparison.Ordinal)) {
                                var trackCfg = track["cfg"] as JObject;
                                if (trackCfg == null) { trackCfg = new JObject(); track["cfg"] = trackCfg; }
                                var sides = trackCfg["removedPsdSides"] as JArray ?? new JArray();
                                bool exists = false;
                                for (int i = 0; i < sides.Count; i++) {
                                    if (string.Equals((string)sides[i], side, StringComparison.Ordinal)) { exists = true; break; }
                                }
                                if (!exists) sides.Add(side);
                                trackCfg["removedPsdSides"] = sides;
                            }
                        }
                        break;
                    }
                    existing.Remove();
                    break;
                }
                case StationModuleEditMode.Add: {
                    if (draft == null) { code = "bad-payload"; return false; }
                    if (Find(modules, draft.Id) != null) { code = "duplicate-id"; return false; }
                    modules.Add(ToSaveRecord(draft));
                    break;
                }
                default: {
                    if (draft == null) { code = "bad-payload"; return false; }
                    var existing = Find(modules, draft.SourceId.Length > 0 ? draft.SourceId : draft.Id);
                    if (existing == null) { code = "not-found"; return false; }
                    ApplyMove(existing, draft);
                    break;
                }
            }
            return true;
        }

        static JObject Find(JArray modules, string id) {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var token in modules) {
                if (token is JObject module && string.Equals((string)module["id"], id, StringComparison.Ordinal)) return module;
            }
            return null;
        }

        /// <summary>
        /// Patch the fields a move changes, including a doorway's mounting course
        /// and a rectangular light's chosen in-cell position.
        /// </summary>
        internal static void ApplyMove(JObject record, StationEditDraft draft) {
            record["x"] = draft.X;
            record["y"] = draft.Y;
            record["z"] = draft.ExactZ.HasValue && draft.ExactZ.Value != draft.Z ? new JValue(draft.ExactZ.Value) : new JValue(draft.Z);
            if (draft.ExactRotation.HasValue && !StationBlockAxis.IsInteger(draft.ExactRotation.Value)) {
                record["rot"] = draft.ExactRotation.Value;
            } else {
                record["rot"] = RotationOf(draft);
            }
            if (draft.Axis != 0) record["axis"] = StationBlockAxis.AxisDegrees(draft.Axis);
            else record.Remove("axis");
            if (draft.HasRailOffset && (Math.Abs(draft.RailOffsetX) > 1e-12 || Math.Abs(draft.RailOffsetY) > 1e-12)) {
                record["railOffset"] = new JArray(draft.RailOffsetX, draft.RailOffsetY);
            } else {
                record.Remove("railOffset");
            }
            if (draft.From.HasValue) record["from"] = Point(draft.From.Value);
            if (draft.To.HasValue) record["to"] = Point(draft.To.Value);
            var cfg = record["cfg"] as JObject;
            if (draft.Type == "sign" || draft.Type == "calligraphy") {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                foreach (var key in draft.Type == "sign" ? new[] { "boothId", "boothOffset", "pillarId", "bracketOffset", "bracketFace" } : new[] { "pillarId" }) {
                    if (!draft.Config.TryGetValue(key, out var value)) cfg.Remove(key);
                    else cfg[key] = draft.JsonKeys.Contains(key) ? JToken.Parse(value) : new JValue(value);
                }
            }
            if (draft.Config.TryGetValue("wallFace", out var wallFaceJson)) {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                cfg["wallFace"] = JToken.Parse(wallFaceJson);
            } else {
                cfg?.Remove("wallFace");
            }
            if (draft.Type != "sign" && draft.Type != "calligraphy") {
                if (draft.Config.TryGetValue("pillarId", out var wallPillarId)) {
                    if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                    cfg["pillarId"] = wallPillarId;
                } else {
                    cfg?.Remove("pillarId");
                }
            }
            if (draft.Type == "psd-end") {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                foreach (var key in new[] { "psd", "support", "corner", "side", "width", "depth" }) {
                    if (draft.Config.TryGetValue(key, out var value)) cfg[key] = Scalar(key, value);
                    else cfg.Remove(key);
                }
                if (Math.Abs(draft.OffsetX) > 1e-9 || Math.Abs(draft.OffsetY) > 1e-9)
                    cfg["offset"] = new JArray(draft.OffsetX, draft.OffsetY);
                else cfg.Remove("offset");
            }
            if (draft.Type == "floor-mark") {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                if (draft.Config.TryGetValue("edgeId", out var edgeId)) cfg["edgeId"] = edgeId;
                else cfg.Remove("edgeId");
                if (Math.Abs(draft.OffsetX) > 1e-9 || Math.Abs(draft.OffsetY) > 1e-9)
                    cfg["offset"] = new JObject { ["x"] = draft.OffsetX, ["y"] = draft.OffsetY };
                else cfg.Remove("offset");
            }
            if (draft.Config.TryGetValue("flights", out var flightsText) && !string.IsNullOrEmpty(flightsText)) {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                try { cfg["flights"] = JToken.Parse(flightsText); } catch (JsonException) { }
            }
            if (draft.Config.ContainsKey("mountZ")) {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                cfg["mountZ"] = Scalar("mountZ", draft.Config["mountZ"]);
            }
            if (draft.Type == "light" && draft.Config.TryGetValue("position", out var position)) {
                if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
                cfg["position"] = Scalar("position", position);
            }
        }

        /// <summary>Patch an exit module's demand/open/name settings in place.</summary>
        internal static void ApplyExitSettings(JObject record, bool hasName, string name,
            bool hasInRate, double inRate, bool hasOpen, bool open) {
            var cfg = record["cfg"] as JObject;
            if (cfg == null) { cfg = new JObject(); record["cfg"] = cfg; }
            if (hasName) cfg["name"] = name ?? "";
            if (hasInRate && !double.IsNaN(inRate) && !double.IsInfinity(inRate)) {
                double clamped = Math.Max(0, Math.Round(inRate));
                cfg["inRate"] = clamped;
            }
            if (hasOpen) cfg["open"] = open;
        }

        /// <summary>Patch one exit module's settings inside a complete v1 save envelope.</summary>
        public static string ApplyExit(string savedJson, string moduleId, bool hasName, string name,
            bool hasInRate, double inRate, bool hasOpen, bool open, out string code) {
            code = null;
            if (string.IsNullOrEmpty(savedJson)) { code = "no-document"; return null; }
            if (string.IsNullOrEmpty(moduleId)) { code = "bad-payload"; return null; }
            JObject envelope;
            try { envelope = JObject.Parse(savedJson); } catch (JsonException) { code = "parse-failed"; return null; }
            if (!(envelope["static"] is JObject stat) || !(stat["modules"] is JArray modules)) {
                code = "bad-document";
                return null;
            }
            var existing = Find(modules, moduleId);
            if (existing == null || !string.Equals((string)existing["type"], "exit", StringComparison.Ordinal)) {
                code = "not-found";
                return null;
            }
            ApplyExitSettings(existing, hasName, name, hasInRate, inRate, hasOpen, open);
            return envelope.ToString(Formatting.None);
        }
    }
}
