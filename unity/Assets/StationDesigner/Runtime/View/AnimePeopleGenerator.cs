using System;
using System.Collections.Generic;
using Metro.Build;
using UnityEngine;

namespace Metro.View {
    /// <summary>Top-level category for the universal anime people generator.</summary>
    public enum AnimePersonType {
        Passenger = 0,
        Staff = 1,
    }

    /// <summary>
    /// Base body archetype for anime people. Enum values match
    /// <c>TurnaroundPassenger.Body</c> (Woman=0, Man=1, Boy=2, Girl=3).
    /// </summary>
    public enum AnimePersonBody {
        Woman = 0,
        Man = 1,
        Boy = 2,
        Girl = 3,
    }

    /// <summary>
    /// Hair colour pool: default black plus six realistic dyed commuter tones
    /// sampled uniformly for the rare adult dyed-hair exception (5% adult female,
    /// 1% adult male; 0% children; 0% staff).
    /// </summary>
    public enum AnimeHairColor {
        Black = 0,
        Chestnut = 1,
        AshBrown = 2,
        HoneyBlonde = 3,
        Auburn = 4,
        Burgundy = 5,
        SilverAsh = 6,
    }

    /// <summary>Whether a passenger outfit comes from the Daywear wardrobe or Streetwear 01–10.</summary>
    public enum AnimeOutfitKind {
        Daywear = 0,
        Streetwear = 1,
    }

    /// <summary>
    /// Streetwear look indices matching <c>TurnaroundPassenger.Look</c> values 1–10.
    /// </summary>
    public enum AnimeStreetwearLook {
        None = 0,
        Trench = 1,
        Suit = 2,
        Field = 3,
        Cardigan = 4,
        Denim = 5,
        Vest = 6,
        Rain = 7,
        Breton = 8,
        Hoodie = 9,
        Bomber = 10,
    }

    /// <summary>Metadata for one passenger outfit design in the combined anime wardrobe.</summary>
    public sealed class AnimeOutfitDef {
        public readonly string Id;
        public readonly string Label;
        public readonly AnimeOutfitKind Kind;
        /// <summary>Index into the 25-entry Daywear table when <see cref="Kind"/> is Daywear; otherwise -1.</summary>
        public readonly int DaywearIndex;
        /// <summary>Streetwear look when <see cref="Kind"/> is Streetwear; otherwise <see cref="AnimeStreetwearLook.None"/>.</summary>
        public readonly AnimeStreetwearLook StreetwearLook;
        /// <summary>True when a modular Daywear bag is paired with this outfit; Streetwear carries built-in accessories.</summary>
        public readonly bool SupportsBags;
        /// <summary>Default Daywear bag tint colour (RGB hex) for modular bag rendering.</summary>
        public readonly int BagColorHex;
        /// <summary>True when this outfit includes headwear that compresses hair around the crown.</summary>
        public readonly bool HasHat;
        /// <summary>True when this outfit has a skirt or long coat hem.</summary>
        public readonly bool Flared;
        public readonly bool EligibleWoman;
        public readonly bool EligibleMan;
        public readonly bool EligibleBoy;
        public readonly bool EligibleGirl;

        public AnimeOutfitDef(
            string id,
            string label,
            AnimeOutfitKind kind,
            int daywearIndex,
            AnimeStreetwearLook streetwearLook,
            bool supportsBags,
            int bagColorHex,
            bool hasHat,
            bool flared,
            bool woman,
            bool man,
            bool boy,
            bool girl) {
            Id = id;
            Label = label;
            Kind = kind;
            DaywearIndex = daywearIndex;
            StreetwearLook = streetwearLook;
            SupportsBags = supportsBags;
            BagColorHex = bagColorHex;
            HasHat = hasHat;
            Flared = flared;
            EligibleWoman = woman;
            EligibleMan = man;
            EligibleBoy = boy;
            EligibleGirl = girl;
        }

        public bool IsEligibleFor(AnimePersonBody body) => body switch {
            AnimePersonBody.Woman => EligibleWoman,
            AnimePersonBody.Man => EligibleMan,
            AnimePersonBody.Boy => EligibleBoy,
            AnimePersonBody.Girl => EligibleGirl,
            _ => false,
        };
    }

    /// <summary>Three-stop cel-shaded sRGB colour ramp for one dyed anime hair shade.</summary>
    public readonly struct AnimeHairSwatch {
        public readonly AnimeHairColor Color;
        public readonly string Key;
        public readonly string Label;
        public readonly Color Shadow;
        public readonly Color Mid;
        public readonly Color Highlight;

        public AnimeHairSwatch(AnimeHairColor color, string key, string label, int shadowHex, int midHex, int highlightHex) {
            Color = color;
            Key = key;
            Label = label;
            Shadow = HexToSrgb(shadowHex);
            Mid = HexToSrgb(midHex);
            Highlight = HexToSrgb(highlightHex);
        }

        static Color HexToSrgb(int rgb) => new Color(
            ((rgb >> 16) & 0xFF) / 255f,
            ((rgb >> 8) & 0xFF) / 255f,
            (rgb & 0xFF) / 255f,
            1f);
    }

    /// <summary>
    /// Realistic dyed commuter hair palette and exact shader/CPU hair recolouring helpers.
    /// Keeps the authored black atlas as the canonical base while recolouring hair pixels
    /// (identified by half alpha in the atlas) cleanly into any dyed shade without hairline glow.
    /// </summary>
    public static class AnimeHairPalette {
        public static readonly int RareHairProp = Shader.PropertyToID("_RareHair");
        public static readonly int HairShadowProp = Shader.PropertyToID("_HairShadow");
        public static readonly int HairMidProp = Shader.PropertyToID("_HairMid");
        public static readonly int HairHighlightProp = Shader.PropertyToID("_HairHighlight");

        /// <summary>Ordered non-black hair colours sampled uniformly for dyed adults.</summary>
        public static readonly AnimeHairColor[] DyedColors = {
            AnimeHairColor.Chestnut,
            AnimeHairColor.AshBrown,
            AnimeHairColor.HoneyBlonde,
            AnimeHairColor.Auburn,
            AnimeHairColor.Burgundy,
            AnimeHairColor.SilverAsh,
        };

        /// <summary>All hair swatches indexed by <c>(int)AnimeHairColor</c>.</summary>
        public static readonly AnimeHairSwatch[] Swatches = {
            new AnimeHairSwatch(AnimeHairColor.Black,       "black",        "Black",        0x0F1016, 0x222634, 0x454D66),
            new AnimeHairSwatch(AnimeHairColor.Chestnut,    "chestnut",     "Chestnut",     0x361D14, 0x6E3F29, 0xAD7352),
            new AnimeHairSwatch(AnimeHairColor.AshBrown,    "ash-brown",    "Ash brown",    0x3B312B, 0x756254, 0xB5A08E),
            new AnimeHairSwatch(AnimeHairColor.HoneyBlonde, "honey-blonde", "Honey blonde", 0x69461E, 0xBA8A42, 0xF2D78C),
            new AnimeHairSwatch(AnimeHairColor.Auburn,      "auburn",       "Auburn",       0x451C15, 0x8F3D28, 0xD47A53),
            new AnimeHairSwatch(AnimeHairColor.Burgundy,    "burgundy",     "Burgundy",     0x331420, 0x69273D, 0xA85470),
            new AnimeHairSwatch(AnimeHairColor.SilverAsh,   "silver-ash",   "Silver ash",   0x585E6E, 0x9BA3B4, 0xE0E6F2),
        };

        public static AnimeHairSwatch Get(AnimeHairColor color) {
            int i = (int)color;
            return (uint)i < (uint)Swatches.Length ? Swatches[i] : Swatches[0];
        }

        public static bool IsDyed(AnimeHairColor color) => color != AnimeHairColor.Black;

        /// <summary>
        /// Bind hair-dye shader properties on a <see cref="MaterialPropertyBlock"/>.
        /// Both the head scalp (in the body atlas) and the hair strands use the same half-alpha
        /// hair mask, so applying this block to both renderers dyes scalp and strands identically.
        /// </summary>
        public static void ApplyToPropertyBlock(MaterialPropertyBlock block, AnimeHairColor color) {
            if (block == null) return;
            if (color == AnimeHairColor.Black) {
                block.SetFloat(RareHairProp, 0f);
                return;
            }
            var swatch = Get(color);
            block.SetFloat(RareHairProp, 1f);
            block.SetColor(HairShadowProp, swatch.Shadow);
            block.SetColor(HairMidProp, swatch.Mid);
            block.SetColor(HairHighlightProp, swatch.Highlight);
        }

        /// <summary>
        /// Exact CPU mirror of the shader's hairline-safe hair recolouring formula.
        /// Accepts an sRGB atlas pixel whose alpha encodes the hair mask (<c>0.5</c> = full hair,
        /// <c>1.0</c> = skin/cloth, intermediate values = hairline transition on the scalp).
        /// </summary>
        public static Color RecolorPixel(Color pigmentSrgb, AnimeHairColor color) {
            if (color == AnimeHairColor.Black) return pigmentSrgb;
            float hairMask = Mathf.Clamp01(2f * (1f - pigmentSrgb.a));
            if (hairMask <= 1e-4f) return pigmentSrgb;
            var swatch = Get(color);

            // Pure hair pixels encode cel steps in c.r ∈ [0.044, 0.155] and the crown gloss halo
            // in c.r ∈ [0.165, 0.281]. Partially blended hairline pixels on the scalp mix skin RGB
            // into pigment.rgb, so gate tonal extraction to pure hair and fall back to scalp tone
            // (baseTone=0.18, gloss=0) along the hairline transition to prevent a bright fringe.
            float pureHair = SmoothStep01(0.85f, 0.98f, hairMask);
            float rawBase = Mathf.Clamp01((pigmentSrgb.r - 0.044f) / 0.111f);
            float baseTone = Mathf.Lerp(0.18f, rawBase, pureHair);
            float glossBand = Mathf.Clamp01((pigmentSrgb.r - 0.165f) / 0.110f) * pureHair;

            Color dyed = Color.Lerp(swatch.Shadow, swatch.Mid, baseTone);
            dyed = Color.Lerp(dyed, swatch.Highlight, glossBand);

            // Exact premultiplied replacement at the hairline:
            // pigment = hairMask * inkScalp + (1 - hairMask) * skin
            // result  = pigment + hairMask * (dyed - inkScalp) = hairMask * dyed + (1 - hairMask) * skin.
            Color inkScalp = new Color(0.064f, 0.068f, 0.102f, 1f);
            Color blended = new Color(
                Mathf.Clamp01(pigmentSrgb.r + hairMask * (dyed.r - inkScalp.r)),
                Mathf.Clamp01(pigmentSrgb.g + hairMask * (dyed.g - inkScalp.g)),
                Mathf.Clamp01(pigmentSrgb.b + hairMask * (dyed.b - inkScalp.b)),
                pigmentSrgb.a);
            return Color.Lerp(blended, new Color(dyed.r, dyed.g, dyed.b, pigmentSrgb.a), pureHair);
        }

        static float SmoothStep01(float edge0, float edge1, float x) {
            float t = Mathf.Clamp01((x - edge0) / (edge1 - edge0));
            return t * t * (3f - 2f * t);
        }
    }

    /// <summary>Canonical hairstyle labels and staff safety/headwear eligibility.</summary>
    public static class AnimeHairCatalog {
        public const int CutsPerSex = 10;

        public static readonly string[] FeminineLabels = {
            "F01  Silk curtains", "F02  Tulip bob", "F03  High cascade", "F04  Flipped layers",
            "F05  Twin ribbons", "F06  Side pixie", "F07  Low chignon", "F08  Princess fringe",
            "F09  Double buns", "F10  Side braid",
        };

        public static readonly string[] MasculineLabels = {
            "M01  Side part", "M02  Tousled crop", "M03  Centre wings", "M04  Long sweep",
            "M05  Brush up", "M06  Wolf cut", "M07  Topknot", "M08  Round crop",
            "M09  Windswept", "M10  Tied layers",
        };

        /// <summary>All 10 cut indices for unrestricted roles and passengers.</summary>
        public static readonly int[] AllCuts = { 0, 1, 2, 3, 4, 5, 6, 7, 8, 9 };

        /// <summary>
        /// Staff female tucked/secured cuts clear of caps, hard hats, machinery and food counters
        /// (matches <c>AnimePassengerStaff.Tucked</c>).
        /// </summary>
        public static readonly int[] StaffFemaleTucked = { 1, 5, 6, 9 };

        /// <summary>
        /// Staff male short cuts clear of caps and hard hats (excludes M07 topknot and M10 tied layers;
        /// matches <c>AnimePassengerStaff.Short</c>).
        /// </summary>
        public static readonly int[] StaffMaleShort = { 0, 1, 2, 3, 4, 5, 7, 8 };

        public static string[] LabelsFor(AnimePersonBody body) =>
            IsMale(body) ? MasculineLabels : FeminineLabels;

        public static string Code(AnimePersonBody body, int cutIndex) {
            int clamped = Mathf.Clamp(cutIndex, 0, CutsPerSex - 1);
            return (IsMale(body) ? "M" : "F") + (clamped + 1).ToString("D2");
        }

        public static string Label(AnimePersonBody body, int cutIndex) {
            var labels = LabelsFor(body);
            return labels[Mathf.Clamp(cutIndex, 0, labels.Length - 1)];
        }

        public static bool IsMale(AnimePersonBody body) =>
            body == AnimePersonBody.Man || body == AnimePersonBody.Boy;

        public static bool IsChild(AnimePersonBody body) =>
            body == AnimePersonBody.Boy || body == AnimePersonBody.Girl;

        public static string BodyName(AnimePersonBody body) => body switch {
            AnimePersonBody.Woman => "Lin",
            AnimePersonBody.Man => "Jun",
            AnimePersonBody.Boy => "Haru",
            AnimePersonBody.Girl => "Yui",
            _ => "Lin",
        };

        public static string BodyKey(AnimePersonBody body) => body switch {
            AnimePersonBody.Woman => "woman",
            AnimePersonBody.Man => "man",
            AnimePersonBody.Boy => "boy",
            AnimePersonBody.Girl => "girl",
            _ => "woman",
        };

        /// <summary>Authored standing crown height in metres from <c>PassengerBases.cs</c>.</summary>
        public static float BaseHeightMetres(AnimePersonBody body) => body switch {
            AnimePersonBody.Man => 1.776f,
            AnimePersonBody.Boy => 1.294f,
            AnimePersonBody.Girl => 1.246f,
            _ => 1.644f,
        };

        /// <summary>Authored eye height in metres for passenger-eye follow camera placement.</summary>
        public static float EyeHeightMetres(AnimePersonBody body) => body switch {
            AnimePersonBody.Man => 1.64f,
            AnimePersonBody.Boy => 1.16f,
            AnimePersonBody.Girl => 1.12f,
            _ => 1.51f,
        };

        /// <summary>Eligible hairstyle indices for a staff member's body, occupation and headwear.</summary>
        public static int[] EligibleStaffCuts(AnimePersonBody adult, StaffRole role, StaffUniformSpec uniform) {
            if (uniform.Hat == StaffUniformHat.None &&
                role != StaffRole.Mechanic &&
                role != StaffRole.Store) {
                return AllCuts;
            }
            return adult == AnimePersonBody.Woman ? StaffFemaleTucked : StaffMaleShort;
        }
    }

    /// <summary>
    /// Combined passenger outfit catalog: the 25 Daywear designs (20 male-eligible,
    /// 20 female-eligible; paired independently with 11 bags) plus the 10 Streetwear looks
    /// (with body/sex eligibility). Every eligible design has equal weight in its body pool.
    /// </summary>
    public static class AnimeOutfitCatalog {
        public static readonly string[] Bags = {
            "none", "daypack", "hiking",
            "shoulder-left", "shoulder-right",
            "crossbody-left", "crossbody-right",
            "handbag-left", "handbag-right",
            "purse-left", "purse-right",
        };

        public static readonly AnimeOutfitDef[] All = BuildAll();
        static readonly AnimeOutfitDef[][] ByBody = BuildByBody();
        static readonly Dictionary<string, AnimeOutfitDef> ById = BuildById();

        static AnimeOutfitDef[] BuildAll() {
            var list = new List<AnimeOutfitDef>(35);
            void Day(int idx, string id, string label, string sex, int bagHex, bool flared = false, bool adultOnly = false) {
                bool w = sex == null || sex == "female";
                bool m = sex == null || sex == "male";
                list.Add(new AnimeOutfitDef(
                    id, label, AnimeOutfitKind.Daywear, idx, AnimeStreetwearLook.None,
                    supportsBags: true, bagColorHex: bagHex, hasHat: false, flared: flared,
                    woman: w, man: m, boy: !adultOnly && m, girl: !adultOnly && w));
            }
            void Street(AnimeStreetwearLook look, string id, string label, int bagHex, bool hasHat, bool flared,
                        bool w, bool m, bool b, bool g) {
                list.Add(new AnimeOutfitDef(
                    id, label, AnimeOutfitKind.Streetwear, -1, look,
                    supportsBags: true, bagColorHex: bagHex, hasHat: hasHat, flared: flared,
                    woman: w, man: m, boy: b, girl: g));
            }

            // 25 Daywear designs in exact PassengerOutfits.cs order (indices 0..24),
            // updated for Blender Phase 2 unisex swaps and Phase 3 adult-only formal suits.
            Day(0,  "commuter",        "Commuter jacket",          null,     0xc29b54);
            Day(1,  "stripe",          "Striped explorer",         null,     0xd5ad55);
            Day(2,  "trail",           "Pink trail jacket",        null,     0x24b9aa);
            Day(3,  "beach",           "Summer stripes",           null,     0xedd18a);
            Day(4,  "navy-suit",       "Navy suit",                null,     0x614b3d, adultOnly: true);
            Day(5,  "charcoal-suit",   "Charcoal suit",            null,     0x423c37, adultOnly: true);
            Day(6,  "beige-blazer",    "Beige blazer",             null,     0x78573e, adultOnly: true);
            Day(7,  "tee-shorts",      "Cotton T-shirt & shorts",  null,     0xa27c49);
            Day(8,  "polo-shorts",     "Polo & chino shorts",      null,     0x65533f);
            Day(9,  "sport-shorts",    "Sport T-shirt & shorts",   "male",   0x778c8b);
            Day(10, "casual-shirt",    "Casual shirt & trousers",  "male",   0x685c4d);
            Day(11, "tee-skirt",       "T-shirt & skirt",          "female", 0xa27c49, flared: true);
            Day(12, "blouse-skirt",    "Blouse & midi skirt",      "female", 0x65533f, flared: true);
            Day(13, "white-denim",     "White tee & denim shorts", null,     0x8e6949);
            Day(14, "navy-sand",       "Navy tee & sand shorts",   null,     0xa98559, flared: true);
            Day(15, "sage-stone",      "Sage tee & stone shorts",  null,     0x755f49, flared: true);
            Day(16, "coral-navy",      "Coral tee & navy shorts",  null,     0xaa8b60);
            Day(17, "blue-cream",      "Blue polo & cream shorts", null,     0x7b6148);
            Day(18, "burgundy-sand",   "Burgundy polo & sand shorts", null,  0x655044, flared: true);
            Day(19, "cream-navy",      "Cream shirt & navy trousers", null,  0x99744e);
            Day(20, "olive-charcoal",  "Olive shirt & charcoal trousers", null, 0x776049, flared: true);
            Day(21, "black-khaki",     "Black tee & khaki shorts", "male",   0x8e7855);
            Day(22, "slate-suit",      "Slate suit & blue tie",    null,     0x645345);
            Day(23, "blue-navy-skirt", "Blue tee & navy skirt",    "female", 0xa58257, flared: true);
            Day(24, "rose-slate-skirt","Rose blouse & slate skirt","female", 0x70564b, flared: true);

            // 10 Streetwear designs (01..10) with Phase 2/3 body eligibility & decoupled modular bag tints.
            // Woman: 10, Man: 8, Girl: 8 (excludes adult trench & business suit), Boy: 6.
            Street(AnimeStreetwearLook.Trench,   "street-trench",   "Trench & jeans",     0x5c4334, hasHat: false, flared: true,  w: true,  m: true,  b: false, g: false);
            Street(AnimeStreetwearLook.Suit,     "street-suit",     "Business suit",      0x3b3c42, hasHat: false, flared: false, w: true,  m: true,  b: false, g: false);
            Street(AnimeStreetwearLook.Field,    "street-field",    "Field parka",        0x6b5842, hasHat: false, flared: false, w: true,  m: true,  b: true,  g: true);
            Street(AnimeStreetwearLook.Cardigan, "street-cardigan", "Cardigan & pleats",  0x7a5540, hasHat: false, flared: true,  w: true,  m: false, b: false, g: true);
            Street(AnimeStreetwearLook.Denim,    "street-denim",    "Denim & hood",       0x3d4a5e, hasHat: false, flared: false, w: true,  m: true,  b: true,  g: true);
            Street(AnimeStreetwearLook.Vest,     "street-vest",     "Puffer vest",        0x4c4743, hasHat: false, flared: false, w: true,  m: true,  b: true,  g: true);
            Street(AnimeStreetwearLook.Rain,     "street-rain",     "Raincoat & wellies", 0x7c4f38, hasHat: false, flared: true,  w: true,  m: true,  b: true,  g: true);
            Street(AnimeStreetwearLook.Breton,   "street-breton",   "Breton stripes",     0x354861, hasHat: false, flared: false, w: true,  m: true,  b: true,  g: true);
            Street(AnimeStreetwearLook.Hoodie,   "street-hoodie",   "Hoodie & cargos",    0x5a4d54, hasHat: false, flared: false, w: true,  m: false, b: false, g: true);
            Street(AnimeStreetwearLook.Bomber,   "street-bomber",   "Quilted bomber",     0x3c4452, hasHat: true,  flared: false, w: true,  m: true,  b: true,  g: true);

            return list.ToArray();
        }

        static AnimeOutfitDef[][] BuildByBody() {
            var tables = new AnimeOutfitDef[4][];
            for (int b = 0; b < 4; b++) {
                var body = (AnimePersonBody)b;
                var list = new List<AnimeOutfitDef>();
                for (int i = 0; i < All.Length; i++) {
                    if (All[i].IsEligibleFor(body)) list.Add(All[i]);
                }
                tables[b] = list.ToArray();
            }
            return tables;
        }

        static Dictionary<string, AnimeOutfitDef> BuildById() {
            var map = new Dictionary<string, AnimeOutfitDef>(All.Length, StringComparer.Ordinal);
            for (int i = 0; i < All.Length; i++) map[All[i].Id] = All[i];
            return map;
        }

        public static AnimeOutfitDef[] EligibleFor(AnimePersonBody body) => ByBody[(int)body];

        public static bool TryGet(string outfitId, out AnimeOutfitDef outfit) {
            outfit = null;
            return !string.IsNullOrEmpty(outfitId) && ById.TryGetValue(outfitId, out outfit);
        }

        public static bool IsHandHeldBag(string bagId) =>
            !string.IsNullOrEmpty(bagId) &&
            (bagId.StartsWith("handbag-", StringComparison.Ordinal) ||
             bagId.StartsWith("purse-", StringComparison.Ordinal));

        public static string BagType(string bagId) {
            if (string.IsNullOrEmpty(bagId) || bagId == "none") return "none";
            int dash = bagId.IndexOf('-');
            return dash < 0 ? bagId : bagId.Substring(0, dash);
        }

        public static string BagSide(string bagId) {
            if (string.IsNullOrEmpty(bagId)) return "";
            if (bagId.EndsWith("-left", StringComparison.Ordinal)) return "left";
            if (bagId.EndsWith("-right", StringComparison.Ordinal)) return "right";
            return "";
        }
    }

    /// <summary>Input specification for <see cref="AnimePeopleGenerator.Generate"/>.</summary>
    public readonly struct AnimePersonRequest {
        public readonly AnimePersonType Type;
        public readonly int Seed;
        public readonly string City;
        public readonly StaffRole Role;

        public AnimePersonRequest(AnimePersonType type, int seed, string city = null, StaffRole role = StaffRole.Security) {
            Type = type;
            Seed = seed;
            City = city;
            Role = role;
        }

        public static AnimePersonRequest Passenger(int simId) =>
            new AnimePersonRequest(AnimePersonType.Passenger, simId);

        public static AnimePersonRequest Staff(string city, StaffRole role, int seed) =>
            new AnimePersonRequest(AnimePersonType.Staff, seed, city, role);

        public static AnimePersonRequest Staff(string city, StaffRole role, string staffId) =>
            new AnimePersonRequest(AnimePersonType.Staff, AnimePeopleGenerator.HashStaffId(staffId), city, role);
    }

    /// <summary>
    /// Complete, deterministic appearance recipe produced by <see cref="AnimePeopleGenerator"/>
    /// for either a Passenger or a Staff member.
    /// </summary>
    public readonly struct AnimePersonSpec {
        public readonly AnimePersonType Type;
        public readonly int Seed;
        public readonly AnimePersonBody Body;
        public readonly int HairCut;
        public readonly AnimeHairColor HairColor;
        public readonly AnimeOutfitDef Outfit;
        public readonly int BagIndex;
        public readonly string BagId;
        public readonly string City;
        public readonly StaffRole Role;
        public readonly StaffUniformSpec Uniform;

        public AnimePersonSpec(
            AnimePersonType type,
            int seed,
            AnimePersonBody body,
            int hairCut,
            AnimeHairColor hairColor,
            AnimeOutfitDef outfit,
            int bagIndex,
            string bagId,
            string city,
            StaffRole role,
            StaffUniformSpec uniform) {
            Type = type;
            Seed = seed;
            Body = body;
            HairCut = hairCut;
            HairColor = hairColor;
            Outfit = outfit;
            BagIndex = bagIndex;
            BagId = bagId ?? "none";
            City = city ?? "";
            Role = role;
            Uniform = uniform;
        }

        public bool IsPassenger => Type == AnimePersonType.Passenger;
        public bool IsStaff => Type == AnimePersonType.Staff;
        public bool IsChild => AnimeHairCatalog.IsChild(Body);
        public bool IsMale => AnimeHairCatalog.IsMale(Body);
        public bool IsDyedHair => HairColor != AnimeHairColor.Black;
        public bool WearsHat => IsStaff ? Uniform.Hat != StaffUniformHat.None : (Outfit != null && Outfit.HasHat);
        public bool HasModularBag => IsPassenger && Outfit != null && Outfit.SupportsBags && BagIndex > 0;
        public bool HasHandHeldBag => HasModularBag && AnimeOutfitCatalog.IsHandHeldBag(BagId);
        public string HairCode => AnimeHairCatalog.Code(Body, HairCut);
        public string HairLabel => AnimeHairCatalog.Label(Body, HairCut);
        public string BodyName => AnimeHairCatalog.BodyName(Body);

        /// <summary>Canonical human-readable recipe key for diagnostics, UI and tests.</summary>
        public string RecipeKey {
            get {
                string bodyKey = AnimeHairCatalog.BodyKey(Body);
                string hair = HairCode;
                if (IsStaff) {
                    return $"anime-staff-{bodyKey}-{City}-{StaffRoleNames.Key(Role)}-{hair}";
                }
                string outfitId = Outfit != null ? Outfit.Id : "unknown";
                string bagPart = HasModularBag ? "-" + BagId : "";
                string colorPart = IsDyedHair ? "-" + AnimeHairPalette.Get(HairColor).Key : "";
                return $"anime-pax-{bodyKey}-{outfitId}{bagPart}-{hair}{colorPart}";
            }
        }

        public override string ToString() => RecipeKey;
    }

    /// <summary>
    /// Universal deterministic generator for the Unity <c>anime-passengers</c> character series.
    ///
    /// Rules:
    /// <list type="bullet">
    /// <item>Separated at entry by <see cref="AnimePersonType"/>: <c>Passenger</c> or <c>Staff</c>.</item>
    /// <item><b>Passenger</b>: body type is 40% adult male (<see cref="AnimePersonBody.Man"/>),
    /// 40% adult female (<see cref="AnimePersonBody.Woman"/>), 10% boy (<see cref="AnimePersonBody.Boy"/>),
    /// 10% girl (<see cref="AnimePersonBody.Girl"/>). Hairstyle and outfit are chosen independently
    /// via two uniform distributions (combined eligible Daywear + Streetwear pool with equal weight per
    /// outfit design; Daywear pairs an independent uniform bag). 5% of adult females and 1% of adult males
    /// receive a uniformly chosen non-black dyed hair colour from <see cref="AnimeHairPalette.DyedColors"/>;
    /// children always keep black hair.</item>
    /// <item><b>Staff</b>: body type is 60% adult male (<see cref="AnimePersonBody.Man"/>) and
    /// 40% adult female (<see cref="AnimePersonBody.Woman"/>). Hair is always 100% black, sampled
    /// uniformly from occupation/headwear-compatible cuts. Clothing is determined by city style and
    /// occupation via <see cref="StationStaffUniforms.For"/>.</item>
    /// </list>
    /// </summary>
    public static class AnimePeopleGenerator {
        public const double PassengerChildChance = PassengerAppearance.ChildChance; // 0.20 (10% boy + 10% girl)
        public const double PassengerMaleChance = 0.50;                           // 40% man / 40% woman; 10% boy / 10% girl
        public const double AdultFemaleDyedHairChance = 0.05;
        public const double AdultMaleDyedHairChance = 0.01;
        public const double StaffMaleChance = 0.60;

        // Distinct golden-ratio / ASCII-tagged avalanche salts so consecutive IDs (0, 1, 2, ...)
        // produce statistically independent uniform rolls across every attribute.
        const uint PassengerSexSalt = 0x41505358u;       // "APSX"
        const uint PassengerHairCutSalt = 0x41504843u;   // "APHC"
        const uint PassengerOutfitSalt = 0x41504F46u;    // "APOF"
        const uint PassengerBagSalt = 0x41504247u;       // "APBG"
        const uint PassengerDyeRollSalt = 0x41504452u;   // "APDR"
        const uint PassengerDyeColorSalt = 0x41504443u;  // "APDC"

        const uint StaffSexSalt = 0x41535358u;           // "ASSX"
        const uint StaffHairCutSalt = 0x41534843u;       // "ASHC"

        /// <summary>Universal entry point dispatching on <see cref="AnimePersonRequest.Type"/>.</summary>
        public static AnimePersonSpec Generate(in AnimePersonRequest request) =>
            request.Type == AnimePersonType.Staff
                ? GenerateStaff(request.City, request.Role, request.Seed)
                : GeneratePassenger(request.Seed);

        /// <summary>Deterministic 32-bit FNV-1a hash for string staff IDs (e.g. post IDs and train IDs).</summary>
        public static int HashStaffId(string staffId) {
            uint h = 2166136261u;
            if (!string.IsNullOrEmpty(staffId)) {
                for (int i = 0; i < staffId.Length; i++) {
                    h ^= staffId[i];
                    h *= 16777619u;
                }
            }
            return unchecked((int)h);
        }

        /// <summary>Generate a deterministic Passenger specification from a simulation ID or seed.</summary>
        public static AnimePersonSpec GeneratePassenger(int simId) {
            // Reuse PassengerAppearance.IsChild(simId) (20%) crossed with an independent 50/50 sex roll
            // so Passenger body proportions are 40% Man, 40% Woman, 10% Boy, 10% Girl AND match the
            // simulation's child identity flag 1:1.
            bool isChild = PassengerAppearance.IsChild(simId);
            double sexRoll = UnitRoll(simId, PassengerSexSalt);
            double bodyRoll = isChild
                ? (sexRoll < PassengerMaleChance ? 0.85 : 0.95)
                : (sexRoll < PassengerMaleChance ? 0.20 : 0.60);

            double hairRoll = UnitRoll(simId, PassengerHairCutSalt);
            double outfitRoll = UnitRoll(simId, PassengerOutfitSalt);
            double bagRoll = UnitRoll(simId, PassengerBagSalt);
            double dyeChanceRoll = UnitRoll(simId, PassengerDyeRollSalt);
            double dyeColorRoll = UnitRoll(simId, PassengerDyeColorSalt);

            return GeneratePassengerFromRolls(
                simId, bodyRoll, hairRoll, outfitRoll, bagRoll, dyeChanceRoll, dyeColorRoll);
        }

        /// <summary>
        /// Generate a Passenger specification directly from explicit uniform <c>[0, 1)</c> rolls.
        /// Body thresholds: <c>[0, 0.40)</c> Man, <c>[0.40, 0.80)</c> Woman,
        /// <c>[0.80, 0.90)</c> Boy, <c>[0.90, 1.00)</c> Girl.
        /// </summary>
        public static AnimePersonSpec GeneratePassengerFromRolls(
            int seed,
            double bodyRoll,
            double hairRoll,
            double outfitRoll,
            double bagRoll,
            double dyeChanceRoll,
            double dyeColorRoll) {
            var body = PickPassengerBody(bodyRoll);
            int hairCut = UniformIndex(hairRoll, AnimeHairCatalog.CutsPerSex);
            var outfits = AnimeOutfitCatalog.EligibleFor(body);
            var outfit = outfits[UniformIndex(outfitRoll, outfits.Length)];
            int bagIndex = outfit.SupportsBags ? UniformIndex(bagRoll, AnimeOutfitCatalog.Bags.Length) : 0;
            string bagId = AnimeOutfitCatalog.Bags[bagIndex];
            var hairColor = PickPassengerHairColor(body, dyeChanceRoll, dyeColorRoll);

            return new AnimePersonSpec(
                AnimePersonType.Passenger,
                seed,
                body,
                hairCut,
                hairColor,
                outfit,
                bagIndex,
                bagId,
                city: "",
                role: default,
                uniform: default);
        }

        /// <summary>Generate a deterministic Staff specification from city style, occupation and integer seed.</summary>
        public static AnimePersonSpec GenerateStaff(string city, StaffRole role, int seed) {
            string normalizedCity = StationStaffUniforms.NormalizeCity(city);
            int contextHash = MixStaffContext(normalizedCity, role, seed);
            double sexRoll = UnitRoll(contextHash, StaffSexSalt);
            double hairRoll = UnitRoll(contextHash, StaffHairCutSalt);
            return GenerateStaffFromRolls(normalizedCity, role, seed, sexRoll, hairRoll);
        }

        /// <summary>Generate a deterministic Staff specification from city style, occupation and string ID.</summary>
        public static AnimePersonSpec GenerateStaff(string city, StaffRole role, string staffId) =>
            GenerateStaff(city, role, HashStaffId(staffId));

        /// <summary>
        /// Generate a Staff specification directly from explicit uniform <c>[0, 1)</c> rolls.
        /// Body thresholds: <c>[0, 0.60)</c> Man, <c>[0.60, 1.00)</c> Woman. Hair is always Black.
        /// </summary>
        public static AnimePersonSpec GenerateStaffFromRolls(
            string city,
            StaffRole role,
            int seed,
            double sexRoll,
            double hairRoll) {
            string normalizedCity = StationStaffUniforms.NormalizeCity(city);
            var uniform = StationStaffUniforms.For(normalizedCity, role);
            var body = PickStaffBody(sexRoll);
            var cuts = AnimeHairCatalog.EligibleStaffCuts(body, role, uniform);
            int hairCut = cuts[UniformIndex(hairRoll, cuts.Length)];

            return new AnimePersonSpec(
                AnimePersonType.Staff,
                seed,
                body,
                hairCut,
                AnimeHairColor.Black,
                outfit: null,
                bagIndex: 0,
                bagId: "none",
                city: normalizedCity,
                role: role,
                uniform: uniform);
        }

        public static AnimePersonBody PickPassengerBody(double bodyRoll) {
            double u = ClampUnit(bodyRoll);
            if (u < 0.40) return AnimePersonBody.Man;
            if (u < 0.80) return AnimePersonBody.Woman;
            if (u < 0.90) return AnimePersonBody.Boy;
            return AnimePersonBody.Girl;
        }

        public static AnimePersonBody PickStaffBody(double sexRoll) =>
            ClampUnit(sexRoll) < StaffMaleChance ? AnimePersonBody.Man : AnimePersonBody.Woman;

        public static AnimeHairColor PickPassengerHairColor(
            AnimePersonBody body,
            double dyeChanceRoll,
            double dyeColorRoll) {
            double chance = body == AnimePersonBody.Woman ? AdultFemaleDyedHairChance
                : body == AnimePersonBody.Man ? AdultMaleDyedHairChance
                : 0.0;
            if (chance <= 0.0 || ClampUnit(dyeChanceRoll) >= chance) {
                return AnimeHairColor.Black;
            }
            var dyed = AnimeHairPalette.DyedColors;
            return dyed[UniformIndex(dyeColorRoll, dyed.Length)];
        }

        /// <summary>
        /// Compute subtle individual stature variation around each anime body's authored real-world
        /// height (1.644 m woman, 1.776 m man, 1.294 m boy, 1.246 m girl) without double-scaling
        /// children. Includes <see cref="PassengerAppearance.VisualScale"/> (0.98).
        /// </summary>
        public static Vector3 LocalScaleForPassenger(int simId) {
            double h = 0.94 + PassengerAppearance.IdentityUnit(simId, PassengerAppearance.HeightSalt) * 0.12;
            double d = 0.95 + PassengerAppearance.IdentityUnit(simId, PassengerAppearance.DepthSalt) * 0.10;
            double w = 0.95 + PassengerAppearance.IdentityUnit(simId, PassengerAppearance.WidthSalt) * 0.10;
            float vs = (float)PassengerAppearance.VisualScale;
            return new Vector3((float)w * vs, (float)h * vs, (float)d * vs);
        }

        /// <summary>Hand-action mode for an anime passenger, reserving any hand-held purse/handbag arm.</summary>
        public static int ActionMode(in AnimePersonSpec spec, PassengerActivity activity, int preferred = 0) {
            int kind = (int)activity;
            if (kind == 0 || kind == 1 || kind == 9 || kind == 12 || kind == 13) return 0;
            if (spec.HasHandHeldBag) {
                return string.Equals(AnimeOutfitCatalog.BagSide(spec.BagId), "right", StringComparison.Ordinal) ? 2 : 1;
            }
            if (preferred == 1 || preferred == 2) return preferred;
            if (kind == 7) return 1;
            if (kind == 14) return 2;
            if (kind == 10) return 0;
            int salt = unchecked(0x6a09e667 ^ (kind * 0x45d9f3b));
            return PassengerAppearance.IdentityUnit(spec.Seed, unchecked((uint)salt)) < 0.5 ? 1 : 2;
        }

        /// <summary>Escalator hand switching for an anime passenger carrying a hand-held purse/handbag.</summary>
        public static PassengerActivity DisplayedActivity(PassengerActivity activity, in AnimePersonSpec spec, double time) {
            if (!spec.HasHandHeldBag) return activity;
            bool right = string.Equals(AnimeOutfitCatalog.BagSide(spec.BagId), "right", StringComparison.Ordinal);
            int band = (int)Math.Floor((time / 10.0 * (PassengerAppearance.ActivitySamples - 1) + 0.01) / 6.0);
            bool wide = band % 2 == 1;
            if (((int)activity == 7 && right) || ((int)activity == 14 && !right)) {
                return wide ? PassengerActivity.Walk : (activity == PassengerActivity.Escalator ? PassengerActivity.EscalatorLeft : PassengerActivity.Escalator);
            }
            return activity;
        }

        static int MixStaffContext(string city, StaffRole role, int seed) {
            // Note: body gender stays stable across city switches for the same staff post/ID + role,
            // while still decorrelating across roles and IDs! Wait: mixing role + seed keeps a worker's
            // identity consistent if the player switches city style live (their uniform changes, not their sex!).
            uint h = PassengerAppearance.IdentityHash(seed, unchecked((uint)((int)role * 0x9E3779B9u + 0x517CC1B7u)));
            return unchecked((int)h);
        }

        static double UnitRoll(int id, uint salt) {
            // Two-round splitmix/murmur avalanche with pre-mix so distinct salts on consecutive IDs
            // have zero linear correlation.
            uint x = unchecked((uint)id);
            x = unchecked((x + salt) * 0x9E3779B9u);
            x ^= x >> 16;
            x = unchecked(x * 0x85EBCA6Bu);
            x ^= x >> 13;
            x = unchecked(x * 0xC2B2AE35u);
            x ^= x >> 16;
            return x / 4294967296.0;
        }

        static double ClampUnit(double u) {
            if (double.IsNaN(u) || u <= 0.0) return 0.0;
            if (u >= 1.0) return 0.999999999999;
            return u;
        }

        static int UniformIndex(double u, int count) {
            if (count <= 1) return 0;
            int idx = (int)Math.Floor(ClampUnit(u) * count);
            if (idx < 0) return 0;
            if (idx >= count) return count - 1;
            return idx;
        }
    }
}
