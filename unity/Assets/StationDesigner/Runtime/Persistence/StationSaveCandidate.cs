using System;
using System.Collections.Generic;
using Metro.Build;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Metro.Persistence {
    /// <summary>Non-committable R2 inspection result while module/geometry repair is unported.</summary>
    public sealed class StationSaveCandidate {
        readonly JObject normalized;
        public int DroppedCells { get; }
        public int DroppedModules { get; }
        // A candidate is intentionally not a station document; no save writer is exposed.
        StationSaveCandidate(JObject document, int cells, int modules) { normalized=document; DroppedCells=cells; DroppedModules=modules; }

        /// <summary>
        /// The normalized candidate object. It is the repaired state a reader projects, kept
        /// as the parsed tree so a load does not serialize and re-parse the whole station a
        /// second time (plan 29 §3: a local edit must not pay for whole-document work twice).
        /// </summary>
        internal JObject Normalized => normalized;

        public static StationSaveCandidate InspectV1(string json) {
            JObject source;
            try { source=JObject.Parse(json); } catch (JsonException e) { throw new FormatException("Corrupt save",e); }
            return InspectV1Core(source, consumeInput: true);
        }

        /// <summary>Inspect an already-parsed envelope; the text overload is this plus one parse.</summary>
        public static StationSaveCandidate InspectV1(JObject source) => InspectV1Core(source, consumeInput: false);

        /// <summary>Inspect an envelope owned exclusively by the caller, detaching large arrays in place.</summary>
        internal static StationSaveCandidate InspectOwnedV1(JObject ownedSource) => InspectV1Core(ownedSource, consumeInput: true);

        static StationSaveCandidate InspectV1Core(JObject source, bool consumeInput) {
            if (source == null) throw new FormatException("Corrupt save");
            if ((string)source["format"] != "metro-save") throw new FormatException("Not a metro save");
            var version=source["formatVersion"];
            if (version != null && (version.Type==JTokenType.Integer || version.Type==JTokenType.Float) && (double)version>1) throw new FormatException("Save version is too new");
            var data=source["static"] as JObject;
            if (!(data?["cells"] is JArray rawCells)) throw new FormatException("Missing station cells");
            var modules=data["modules"]?.Type == JTokenType.Null ? null : data["modules"];
            var lines=data["lines"]?.Type == JTokenType.Null ? null : data["lines"];
            var rawGroundFaces = data["groundFaces"] as JArray;
            if (modules != null && !(modules is JArray) || lines != null && !(lines is JArray)) throw new FormatException("Invalid station arrays");
            var linesJson = (lines ?? new JArray()).ToString(Formatting.None);
            var normalizedGroundFaces = NormalizeGroundFacesJson(rawGroundFaces);
            StationGridRepair.RepairArrays(rawCells, (modules as JArray) ?? new JArray(), consumeInput,
                out var keptCells, out var keptModules, out int droppedCells, out int droppedModules);
            if (consumeInput) source.Remove("static");
            foreach (var item in keptModules) {
                if (!(item is JObject mod)) continue;
                if (mod.Property("storeyHeight") != null) mod["storeyHeight"]=5;
                StationModuleEdits.NormalizeModuleConfigInPlace(mod);
            }
            var baseValue=source["levelBase"];
            double level=baseValue != null && (baseValue.Type == JTokenType.Integer || baseValue.Type == JTokenType.Float) ? (double)baseValue : 0;
            if (double.IsNaN(level) || double.IsInfinity(level)) level=0;
            int levelBase=(int)Math.Max(0,Math.Min(4,Math.Floor(level+.5)));
            var customFloors = TryReadFloors(source["floors"]);
            StationCellNormalization.StripTrackBedCellsInPlace(keptCells, keptModules);
            Dictionary<StationCellKey, StationSlopePatch[]> slopePatches = null;
            if (StationCellRules.SlopePatchesResolver != null && keptModules.Count > 0) {
                List<StationModuleRecord> rampModules = null;
                for (int i = 0; i < keptModules.Count; i++) {
                    if (!(keptModules[i] is JObject mod)) continue;
                    string type = (string)mod["type"];
                    if (type != "stair" && type != "escalator" && type != "exit") continue;
                    rampModules ??= new List<StationModuleRecord>();
                    try { rampModules.Add(StationDocumentReader.BuildModule(mod, "")); } catch { }
                }
                if (rampModules != null && rampModules.Count > 0) {
                    slopePatches = StationCellRules.SlopePatchesResolver(rampModules);
                }
            }
            StationCellNormalization.NormalizeArrayInPlace(keptCells, levelBase, customFloors, slopePatches);
            // The day repair reads four authored keys only: repair a small object instead of
            // serializing and re-parsing the whole station for it (plan 29 §3).
            var dayInput=new JObject {
                ["service"]=source["service"]?.DeepClone() ?? JValue.CreateNull(),
                ["peaks"]=source["peaks"]?.DeepClone() ?? JValue.CreateNull(),
                ["demand"]=source["demand"]?.DeepClone() ?? JValue.CreateNull(),
                ["calendar"]=source["calendar"]?.DeepClone() ?? JValue.CreateNull(),
            };
            var day=JObject.Parse(StationDayRepair.RepairJson(dayInput.ToString(Formatting.None)));
            var city=source["city"]?.Type == JTokenType.Null ? source["cityStyle"] : source["city"] ?? source["cityStyle"];
            string cityName=city?.Type == JTokenType.String ? (string)city : "";
            cityName = StationCityStyles.Normalize(cityName);
            int? savedLevel = TryReadSavedLevel(source["activeLevel"]);
            int? savedBuildAxis = TryReadBuildAxis(source["buildAxis"]);
            var candidate=new JObject {
                ["name"]=source["name"]?.Type == JTokenType.String ? source["name"].DeepClone() : "未命名车站",
                ["nameEn"]=source["nameEn"]?.Type == JTokenType.String ? ((string)source["nameEn"]).Trim() : "",
                ["seed"]=source["seed"]?.Type == JTokenType.Integer || source["seed"]?.Type == JTokenType.Float ? source["seed"].DeepClone() : new JValue(1234567),
                ["cityStyle"]=cityName, ["levelBase"]=levelBase,
                ["storeyHeight"]=5,
                ["cells"]=keptCells, ["modules"]=keptModules,
                ["lines"]=JArray.Parse(StationLineRepair.RepairJson(linesJson)),
                ["service"]=day["service"].DeepClone(),["peaks"]=day["peaks"].DeepClone(),["demand"]=day["demand"].DeepClone(),["calendar"]=day["calendar"].DeepClone()
            };
            if (source.Property("skyStyle") != null)
                candidate["skyStyle"] = StationSkyStyles.Normalize(source["skyStyle"].Type == JTokenType.String ? (string)source["skyStyle"] : null);
            if (savedLevel.HasValue) candidate["activeLevel"] = savedLevel.Value;
            if (savedBuildAxis.HasValue) candidate["buildAxis"] = savedBuildAxis.Value;
            if (customFloors != null) candidate["floors"] = FloorsToJson(customFloors);
            if (normalizedGroundFaces != null && normalizedGroundFaces.Count > 0) candidate["groundFaces"] = normalizedGroundFaces;
            return new StationSaveCandidate(candidate,droppedCells,droppedModules);
        }

        internal static JArray NormalizeGroundFacesJson(JArray raw) {
            if (raw == null || raw.Count == 0) return null;
            var byKey = new Dictionary<StationGroundFaceKey, StationGroundFaceRecord>(raw.Count);
            var order = new List<StationGroundFaceKey>(raw.Count);
            for (int i = 0; i < raw.Count; i++) {
                if (!(raw[i] is JObject obj)) continue;
                string face = obj["face"]?.Type == JTokenType.String ? (string)obj["face"] : "";
                if (!TryReadExactInt(obj["axis"], out int axis)) continue;
                if (!TryReadExactInt(obj["x"], out int x)) continue;
                if (!TryReadExactInt(obj["y"], out int y)) continue;
                string finish = obj["finish"]?.Type == JTokenType.String ? (string)obj["finish"] : "";
                var rec = new StationGroundFaceRecord(face, axis, x, y, finish);
                if (!rec.IsValid) continue;
                if (!byKey.ContainsKey(rec.Key)) order.Add(rec.Key);
                byKey[rec.Key] = rec;
            }
            if (byKey.Count == 0) return null;
            var outArr = new JArray();
            for (int i = 0; i < order.Count; i++) {
                var rec = byKey[order[i]];
                outArr.Add(new JObject {
                    ["face"] = rec.Face,
                    ["axis"] = rec.Axis,
                    ["x"] = rec.X,
                    ["y"] = rec.Y,
                    ["finish"] = rec.Finish,
                });
            }
            return outArr;
        }

        static bool TryReadExactInt(JToken tok, out int value) {
            value = 0;
            if (tok == null) return false;
            if (tok.Type == JTokenType.Integer) {
                long lv = (long)tok;
                if (lv < int.MinValue || lv > int.MaxValue) return false;
                value = (int)lv;
                return true;
            }
            if (tok.Type == JTokenType.Float) {
                double dv = (double)tok;
                if (double.IsNaN(dv) || double.IsInfinity(dv) || Math.Truncate(dv) != dv || dv < int.MinValue || dv > int.MaxValue) return false;
                value = (int)dv;
                return true;
            }
            return false;
        }

        internal static IReadOnlyList<StationFloorDef> TryReadFloors(JToken token) {
            if (!(token is JArray array) || array.Count == 0) return null;
            var list = new List<StationFloorDef>(array.Count);
            for (int i = 0; i < array.Count; i++) {
                if (!(array[i] is JObject obj)) continue;
                var zTok = obj["z"];
                if (zTok == null || (zTok.Type != JTokenType.Integer && zTok.Type != JTokenType.Float)) continue;
                double zv = (double)zTok;
                if (double.IsNaN(zv) || double.IsInfinity(zv)) continue;
                int z = StationFloors.ClampZ((int)Math.Floor(zv + 0.5));
                string label = obj["label"]?.Type == JTokenType.String ? (string)obj["label"] : "";
                list.Add(new StationFloorDef(label, z));
            }
            if (list.Count == 0) return null;
            return StationFloors.Normalize(list);
        }

        public static JArray FloorsToJson(IReadOnlyList<StationFloorDef> floors) {
            var arr = new JArray();
            if (floors == null) return arr;
            for (int i = 0; i < floors.Count; i++) {
                arr.Add(new JObject {
                    ["label"] = floors[i].Label,
                    ["z"] = floors[i].Z,
                });
            }
            return arr;
        }

        internal static int? TryReadSavedLevel(JToken token) {
            if (token == null || (token.Type != JTokenType.Integer && token.Type != JTokenType.Float)) return null;
            double value = (double)token;
            if (double.IsNaN(value) || double.IsInfinity(value)) return null;
            int rounded = (int)Math.Floor(value + 0.5);
            return StationDocument.ClampLevel(rounded);
        }

        internal static int? TryReadBuildAxis(JToken token) {
            if (token == null || (token.Type != JTokenType.Integer && token.Type != JTokenType.Float)) return null;
            double value = (double)token;
            if (double.IsNaN(value) || double.IsInfinity(value) || Math.Truncate(value) != value) return null;
            int axis = (int)value;
            return axis >= 0 && axis < 90 ? axis : (int?)null;
        }
        public string InspectJson() => normalized.ToString(Formatting.None);
    }
}



