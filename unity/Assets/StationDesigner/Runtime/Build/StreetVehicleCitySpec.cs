using System;
using System.Collections.Generic;

namespace Metro.Build {
    /// <summary>Official Chinese GA 36-2018 vehicle license plate visual &amp; serial category.</summary>
    public enum LicensePlateStyle {
        None = 0,
        /// <summary>Small BEV (480x140mm): white-to-emerald gradient, black 8-char starting with D.</summary>
        EvSmall = 1,
        /// <summary>Small PHEV (480x140mm): white-to-emerald gradient, black 8-char starting with F.</summary>
        PhevSmall = 2,
        /// <summary>Small ICE/Gas (440x140mm): royal blue background, white 7-char text.</summary>
        GasSmall = 3,
        /// <summary>Large EV commercial (480x140mm): yellow left + emerald green right, black 8-char ending with D.</summary>
        EvLarge = 4,
        /// <summary>Large ICE/Diesel commercial (440x140mm): golden yellow background, black 7-char text.</summary>
        GasLarge = 5,
    }

    public readonly struct CityPlateRule {
        public readonly string City;
        public readonly string Province;
        public readonly string[] RegularLetters;
        public readonly string[] TaxiLetters;
        public readonly string[] BusLetters;

        public CityPlateRule(string city, string province, string[] regularLetters, string[] taxiLetters, string[] busLetters) {
            City = city;
            Province = province;
            RegularLetters = regularLetters;
            TaxiLetters = taxiLetters;
            BusLetters = busLetters;
        }
    }

    public readonly struct LicensePlateSpec {
        public readonly LicensePlateStyle Style;
        public readonly string City;
        public readonly string Province;
        public readonly string CityLetter;
        public readonly string Code;

        public LicensePlateSpec(LicensePlateStyle style, string city, string province, string cityLetter, string code) {
            Style = style;
            City = city;
            Province = province;
            CityLetter = cityLetter;
            Code = code;
        }

        public bool IsValid => Style != LicensePlateStyle.None && !string.IsNullOrEmpty(Province) && !string.IsNullOrEmpty(Code);
        public string FullText => IsValid ? Province + CityLetter + "·" + Code : "";
    }

    public readonly struct BusLiveryPalette {
        public readonly string Paint;
        public readonly string Pale;
        public readonly string Accent;
        public readonly string Contrast;

        public BusLiveryPalette(string paint, string pale, string accent = "", string contrast = "") {
            Paint = paint ?? "";
            Pale = pale ?? "";
            Accent = accent ?? "";
            Contrast = contrast ?? "";
        }

        public string ColorForSlot(string slot) {
            return slot switch {
                "paint" => Paint,
                "pale" => Pale,
                "accent" => Accent,
                "contrast" => Contrast,
                _ => "",
            };
        }
    }

    /// <summary>
    /// Authoritative 12-city Chinese GA 36-2018 license plate rules and researched transit bus
    /// livery palettes, mirroring <c>game/src/sim/parkedVehicles.ts</c>.
    /// Pure C# (no UnityEngine dependency) so it stays in <c>Metro.Build</c> and EditMode-testable.
    /// </summary>
    public static class StreetVehicleCitySpec {
        /// <summary>Official GA 36-2018 serial letters (excludes I and O).</summary>
        public const string SerialLetters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        public const string SerialDigits = "0123456789";

        /// <summary>All 11 unique Chinese province characters across the 12 supported cities.</summary>
        public const string ProvinceGlyphs = "粤沪京川渝鄂苏津浙陕豫";

        public static readonly string[] AllCities = {
            "guangzhou", "shenzhen", "shanghai", "beijing",
            "chengdu", "chongqing", "wuhan", "nanjing",
            "tianjin", "hangzhou", "xian", "zhengzhou",
        };

        static readonly Dictionary<string, CityPlateRule> PlateRules = new Dictionary<string, CityPlateRule>(StringComparer.Ordinal) {
            ["guangzhou"] = new CityPlateRule("guangzhou", "粤",
                new[] { "A" }, new[] { "A" }, new[] { "A" }),
            ["shenzhen"] = new CityPlateRule("shenzhen", "粤",
                new[] { "B" }, new[] { "B" }, new[] { "B" }),
            ["shanghai"] = new CityPlateRule("shanghai", "沪",
                new[] { "A", "B", "D", "E", "F", "G", "H", "J", "K", "L", "M", "N" },
                new[] { "A", "B", "D", "E", "F", "G", "M", "N" },
                new[] { "A", "B", "D", "E" }),
            ["beijing"] = new CityPlateRule("beijing", "京",
                new[] { "A", "C", "E", "F", "H", "J", "K", "L", "M", "N", "P", "Q" },
                new[] { "B" },
                new[] { "A" }),
            ["chengdu"] = new CityPlateRule("chengdu", "川",
                new[] { "A", "A", "A", "G" },
                new[] { "A", "A", "G" },
                new[] { "A" }),
            ["chongqing"] = new CityPlateRule("chongqing", "渝",
                new[] { "A", "B", "D" },
                new[] { "A", "B" },
                new[] { "A", "B", "D" }),
            ["wuhan"] = new CityPlateRule("wuhan", "鄂",
                new[] { "A", "A", "A", "W" },
                new[] { "A" },
                new[] { "A" }),
            ["nanjing"] = new CityPlateRule("nanjing", "苏",
                new[] { "A" }, new[] { "A" }, new[] { "A" }),
            ["tianjin"] = new CityPlateRule("tianjin", "津",
                new[] { "A", "B", "C", "D", "F", "G", "H", "J", "K", "L", "M", "N", "Q", "R" },
                new[] { "E" },
                new[] { "A", "B", "C" }),
            ["hangzhou"] = new CityPlateRule("hangzhou", "浙",
                new[] { "A" }, new[] { "A" }, new[] { "A" }),
            ["xian"] = new CityPlateRule("xian", "陕",
                new[] { "A", "A", "A", "U" },
                new[] { "A" },
                new[] { "A" }),
            ["zhengzhou"] = new CityPlateRule("zhengzhou", "豫",
                new[] { "A", "A", "A", "V" },
                new[] { "A" },
                new[] { "A" }),
        };

        // Researched 12-city transit bus livery palettes for bus-orange, bus-red, and bus-mosaic.
        // Keys are "<city>|<variant>".
        static readonly Dictionary<string, BusLiveryPalette> BusLiveries = new Dictionary<string, BusLiveryPalette>(StringComparer.Ordinal) {
            // Guangzhou: First Bus 25 Orange · Bus 721 Seven-Color · BRT B1 Teal/Crimson
            ["guangzhou|bus-orange"] = new BusLiveryPalette(paint: "#fe6419", pale: "#ebe8db"),
            ["guangzhou|bus-red"]    = new BusLiveryPalette(paint: "#df3444", pale: "#ebe8db", accent: "#21489e", contrast: "#f6be28"),
            ["guangzhou|bus-mosaic"] = new BusLiveryPalette(paint: "#bc1328", pale: "#ebe8db", accent: "#087777"),

            // Shenzhen: Bus Group Blue/White · Eastern Yellow · Western Eco Green
            ["shenzhen|bus-orange"] = new BusLiveryPalette(paint: "#0077d4", pale: "#f0f3f6"),
            ["shenzhen|bus-red"]    = new BusLiveryPalette(paint: "#f0b216", pale: "#f2f4f6", accent: "#0077d4", contrast: "#1ca358"),
            ["shenzhen|bus-mosaic"] = new BusLiveryPalette(paint: "#0077d4", pale: "#f0f4f6", accent: "#1b9e56"),

            // Shanghai: Jiushi Classic Green/White · Red-White-Blue · Pudong Haibao Blue
            ["shanghai|bus-orange"] = new BusLiveryPalette(paint: "#189e68", pale: "#f0f3f1"),
            ["shanghai|bus-red"]    = new BusLiveryPalette(paint: "#d42632", pale: "#f2f3f2", accent: "#1478c8", contrast: "#dfe4e8"),
            ["shanghai|bus-mosaic"] = new BusLiveryPalette(paint: "#2b3442", pale: "#eef3f7", accent: "#1278c6"),

            // Beijing: Sky Blue · Palace Red + Gold · Pastoral Green + Glazed Yellow
            ["beijing|bus-orange"] = new BusLiveryPalette(paint: "#1d7ed4", pale: "#f3f2ee"),
            ["beijing|bus-red"]    = new BusLiveryPalette(paint: "#b82028", pale: "#f4f1ea", accent: "#b82028", contrast: "#e2b034"),
            ["beijing|bus-mosaic"] = new BusLiveryPalette(paint: "#e2a824", pale: "#f3f1ea", accent: "#2b8a4e"),

            // Chengdu: Blue Vajra · Rapid Red Dolphin · Community Blue-Green
            ["chengdu|bus-orange"] = new BusLiveryPalette(paint: "#1a76cf", pale: "#f1f4f6"),
            ["chengdu|bus-red"]    = new BusLiveryPalette(paint: "#d82a38", pale: "#f2f3f5", accent: "#1a76cf", contrast: "#f0b624"),
            ["chengdu|bus-mosaic"] = new BusLiveryPalette(paint: "#1a6ec4", pale: "#f0f4f6", accent: "#1b9b6a"),

            // Chongqing: Mountain-City Sky Blue · Yellow/Blue · Yuyue Blue-Grey
            ["chongqing|bus-orange"] = new BusLiveryPalette(paint: "#1c7ac0", pale: "#f2f3ef"),
            ["chongqing|bus-red"]    = new BusLiveryPalette(paint: "#eeb216", pale: "#f3f2ed", accent: "#1666b4", contrast: "#eeb216"),
            ["chongqing|bus-mosaic"] = new BusLiveryPalette(paint: "#1d466e", pale: "#eef2f6", accent: "#3d6d96"),

            // Wuhan: New-Energy Green · Phoenix Yellow + Chu Red · Optics Valley Blue
            ["wuhan|bus-orange"] = new BusLiveryPalette(paint: "#159c56", pale: "#eff3ef"),
            ["wuhan|bus-red"]    = new BusLiveryPalette(paint: "#f0a818", pale: "#f4f2ec", accent: "#c82e2a", contrast: "#f0a818"),
            ["wuhan|bus-mosaic"] = new BusLiveryPalette(paint: "#159c56", pale: "#f0f4f7", accent: "#1b6eb8"),

            // Nanjing: Jiangnan Sky Blue · Yangzi Deep Red · Dongshan Green
            ["nanjing|bus-orange"] = new BusLiveryPalette(paint: "#2196d8", pale: "#eff4f7"),
            ["nanjing|bus-red"]    = new BusLiveryPalette(paint: "#b82230", pale: "#f2f2f0", accent: "#2196d8", contrast: "#b82230"),
            ["nanjing|bus-mosaic"] = new BusLiveryPalette(paint: "#1b78c4", pale: "#f0f4f2", accent: "#1c9452"),

            // Tianjin: Jujube Maroon · Crimson/Gold Trunk · Coastal Sky Blue + Jujube
            ["tianjin|bus-orange"] = new BusLiveryPalette(paint: "#8f2438", pale: "#f1eee9"),
            ["tianjin|bus-red"]    = new BusLiveryPalette(paint: "#c82432", pale: "#f2efe9", accent: "#1c6eb8", contrast: "#d4a64a"),
            ["tianjin|bus-mosaic"] = new BusLiveryPalette(paint: "#8f2438", pale: "#eef2f5", accent: "#1b7bc4"),

            // Hangzhou: Xizi Green · West Lake 1314 Red/White/Green · Deep Lake Teal
            ["hangzhou|bus-orange"] = new BusLiveryPalette(paint: "#1c9c78", pale: "#eef4f2"),
            ["hangzhou|bus-red"]    = new BusLiveryPalette(paint: "#d42b38", pale: "#f3f4f2", accent: "#1c9c78", contrast: "#d42b38"),
            ["hangzhou|bus-mosaic"] = new BusLiveryPalette(paint: "#1d74b8", pale: "#eef4f3", accent: "#137c6d"),

            // Xi'an: Skywell Blue · Tang Imperial Crimson & Gold · Eco Green/Blue
            ["xian|bus-orange"] = new BusLiveryPalette(paint: "#2da0db", pale: "#eef4f7"),
            ["xian|bus-red"]    = new BusLiveryPalette(paint: "#b5242c", pale: "#f3efe6", accent: "#c8942e", contrast: "#b5242c"),
            ["xian|bus-mosaic"] = new BusLiveryPalette(paint: "#2a8cc8", pale: "#eef3f2", accent: "#1d8f5a"),

            // Zhengzhou: Eco Green · BRT B1 Crimson & Coffee · Coffee-Brown + Black Diamond
            ["zhengzhou|bus-orange"] = new BusLiveryPalette(paint: "#1a9a54", pale: "#eff3ef"),
            ["zhengzhou|bus-red"]    = new BusLiveryPalette(paint: "#a8202c", pale: "#f1efea", accent: "#6e4a35", contrast: "#a8202c"),
            ["zhengzhou|bus-mosaic"] = new BusLiveryPalette(paint: "#2c323d", pale: "#f0eee8", accent: "#6e4a35"),
        };

        public static string NormalizeCity(string city) {
            if (string.IsNullOrWhiteSpace(city)) return "guangzhou";
            var norm = city.Trim().ToLowerInvariant();
            return PlateRules.ContainsKey(norm) ? norm : "guangzhou";
        }

        public static bool IsBusVariant(string variant) =>
            string.Equals(variant, "bus-orange", StringComparison.Ordinal) ||
            string.Equals(variant, "bus-red", StringComparison.Ordinal) ||
            string.Equals(variant, "bus-mosaic", StringComparison.Ordinal);

        public static bool IsTaxiVariant(string variant) =>
            string.Equals(variant, "taxi", StringComparison.Ordinal) ||
            string.Equals(variant, "taxi-yellow", StringComparison.Ordinal);

        public static LicensePlateStyle PlateStyleForVariant(string variant) {
            if (string.IsNullOrEmpty(variant)) return LicensePlateStyle.None;
            return variant switch {
                "sedan" or "taxi" or "taxi-yellow" or "mpv" or "mpv-black" or "box-truck" => LicensePlateStyle.EvSmall,
                "suv" or "offroad" => LicensePlateStyle.PhevSmall,
                "sedan-red" or "suv-blue" or "offroad-green" or "minivan" or "minivan-blue" => LicensePlateStyle.GasSmall,
                "bus-red" or "bus-orange" or "bus-mosaic" or "mixer" => LicensePlateStyle.EvLarge,
                "flatbed" or "flatbed-blue" or "box-truck-orange" => LicensePlateStyle.GasLarge,
                _ => LicensePlateStyle.None,
            };
        }

        public static bool TryGetCityPlateRule(string city, out CityPlateRule rule) =>
            PlateRules.TryGetValue(NormalizeCity(city), out rule);

        public static bool TryGetBusLivery(string city, string variant, out BusLiveryPalette palette) {
            if (string.IsNullOrEmpty(variant)) {
                palette = default;
                return false;
            }
            return BusLiveries.TryGetValue(NormalizeCity(city) + "|" + variant, out palette);
        }

        /// <summary>
        /// Deterministically generate a valid GA 36-2018 license plate for the selected city,
        /// vehicle variant, and instance seed (e.g. module id or traffic slot).
        /// Uses the exact same FNV-1a + Mulberry32 seed scheme as <c>game/src/sim/parkedVehicles.ts</c>
        /// so Web and Unity emit identical license plate numbers for the same seed.
        /// </summary>
        public static LicensePlateSpec GeneratePlate(string city, string variant, string seed) {
            var style = PlateStyleForVariant(variant);
            if (style == LicensePlateStyle.None) return default;
            var normCity = NormalizeCity(city);
            var rule = PlateRules[normCity];
            var seedKey = seed ?? "0";

            uint letterState = HashFnv1a(normCity + ":" + (variant ?? "") + ":" + seedKey);
            double NextLetterDouble() => StepMulberry32(ref letterState);

            var letterPool = IsTaxiVariant(variant)
                ? rule.TaxiLetters
                : IsBusVariant(variant) ? rule.BusLetters : rule.RegularLetters;
            string cityLetter = letterPool[(int)(NextLetterDouble() * letterPool.Length)];

            uint codeState = HashFnv1a(normCity + ":" + (variant ?? "") + ":" + seedKey + ":code");
            double NextDouble() => StepMulberry32(ref codeState);
            char Digit() => SerialDigits[(int)(NextDouble() * SerialDigits.Length)];
            char Letter() => SerialLetters[(int)(NextDouble() * SerialLetters.Length)];

            string code;
            switch (style) {
                case LicensePlateStyle.EvSmall:
                    code = NextDouble() < 0.65
                        ? new string(new[] { 'D', Letter(), Digit(), Digit(), Digit(), Digit() })
                        : new string(new[] { 'D', Digit(), Digit(), Digit(), Digit(), Digit() });
                    break;
                case LicensePlateStyle.PhevSmall:
                    code = NextDouble() < 0.55
                        ? new string(new[] { 'F', Letter(), Digit(), Digit(), Digit(), Digit() })
                        : new string(new[] { 'F', Digit(), Digit(), Digit(), Digit(), Digit() });
                    break;
                case LicensePlateStyle.EvLarge:
                    code = new string(new[] { Digit(), Digit(), Digit(), Digit(), Digit(), 'D' });
                    break;
                default: {
                    int pat = (int)(NextDouble() * 5.0);
                    code = pat switch {
                        0 => new string(new[] { Letter(), Digit(), Digit(), Digit(), Letter() }),
                        1 => new string(new[] { Digit(), Letter(), Digit(), Digit(), Digit() }),
                        2 => new string(new[] { Letter(), Letter(), Digit(), Digit(), Digit() }),
                        3 => new string(new[] { Digit(), Digit(), Letter(), Digit(), Digit() }),
                        _ => new string(new[] { Digit(), Digit(), Digit(), Letter(), Letter() }),
                    };
                    break;
                }
            }

            return new LicensePlateSpec(style, normCity, rule.Province, cityLetter, code);
        }

        static double StepMulberry32(ref uint state) {
            state = unchecked(state + 0x6d2b79f5u);
            uint t = state ^ (state >> 15);
            t = unchecked(t * (1u | state));
            t ^= unchecked(t + (t ^ (t >> 7)) * (61u | t));
            return ((t ^ (t >> 14)) & 0xffffffffu) / 4294967296.0;
        }

        static uint HashFnv1a(string text) {
            uint h = 2166136261u;
            if (text != null) {
                for (int i = 0; i < text.Length; i++) {
                    h ^= text[i];
                    h = unchecked(h * 16777619u);
                }
            }
            return h;
        }
    }
}
