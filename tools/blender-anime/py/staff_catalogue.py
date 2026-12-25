"""Canonical 12-city x 7-role Station Designer staff uniform catalogue for Blender 5.3.

Exact Python port of `unity/Assets/StationDesigner/Runtime/View/StationStaffUniforms.cs`
(and role-derivation rules from `unity/Assets/StationDesigner/Editor/PassengerUniforms.cs`),
paired with canonical staging/source path helpers for the Blender 5.3 staff pipeline.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from common import BLENDER_PROJECT_ROOT

STAFF_SRC_DIR = BLENDER_PROJECT_ROOT / "staff"

CITIES: tuple[str, ...] = (
    "guangzhou",
    "shenzhen",
    "shanghai",
    "beijing",
    "chengdu",
    "chongqing",
    "wuhan",
    "nanjing",
    "tianjin",
    "hangzhou",
    "xian",
    "zhengzhou",
)

ROLES: tuple[str, ...] = (
    "security",
    "ticketing",
    "driver",
    "store",
    "office",
    "mechanic",
    "cleaner",
)

ADULT_BODIES: tuple[str, ...] = ("woman", "man")

CITY_LABELS: dict[str, str] = {
    "guangzhou": "Guangzhou / 广州",
    "shenzhen": "Shenzhen / 深圳",
    "shanghai": "Shanghai / 上海",
    "beijing": "Beijing / 北京",
    "chengdu": "Chengdu / 成都",
    "chongqing": "Chongqing / 重庆",
    "wuhan": "Wuhan / 武汉",
    "nanjing": "Nanjing / 南京",
    "tianjin": "Tianjin / 天津",
    "hangzhou": "Hangzhou / 杭州",
    "xian": "Xi'an / 西安",
    "zhengzhou": "Zhengzhou / 郑州",
}

ROLE_LABELS: dict[str, str] = {
    "security": "Security / 安检员",
    "ticketing": "Ticketing / 票务员",
    "driver": "Train driver / 列车司机",
    "store": "Store clerk / 店员",
    "office": "Office staff / 办公人员",
    "mechanic": "Mechanic / 维修工",
    "cleaner": "Cleaner / 保洁员",
}

STAFF_CUTS: tuple[str, ...] = (
    "Shirt",
    "Vest",
    "Blazer",
    "DoubleBreasted",
    "Apron",
    "StripedApron",
    "HighVisibility",
    "TwoTone",
)

STAFF_MARKS: tuple[str, ...] = (
    "None",
    "Tie",
    "Scarf",
    "Epaulettes",
    "Badge",
    "Armband",
    "CuffBands",
    "Harness",
    "Reflective",
    "CollarAndCuffs",
    "ChestStripe",
    "Piping",
    "Lanyard",
    "Gloves",
    "StripedTie",
    "SleeveBadge",
)

STAFF_HATS: tuple[str, ...] = (
    "None",
    "Peaked",
    "Cap",
    "HardHat",
    "Visor",
)

LEATHER_HEX = 0x242637
SILVER_HEX = 0xDCE8EA
BLOUSE_WHITE_HEX = 0xF3F5FC


def int_to_rgb(rgb: int) -> tuple[float, float, float]:
    """Convert 24-bit 0xRRGGBB integer to sRGB float tuple in [0, 1]."""
    return (
        ((rgb >> 16) & 0xFF) / 255.0,
        ((rgb >> 8) & 0xFF) / 255.0,
        (rgb & 0xFF) / 255.0,
    )


def int_to_hex(rgb: int) -> str:
    """Convert 24-bit 0xRRGGBB integer to '#rrggbb'."""
    return f"#{rgb & 0xFFFFFF:06x}"


@dataclass(frozen=True)
class StaffUniformSpec:
    city: str
    role: str
    shirt: int
    trousers: int
    accent: int
    trim: int
    cut: str = "Shirt"
    mark: str = "None"
    extra: str = "None"
    hat: str = "None"
    hat_color: int = 0x2D2C2B

    @property
    def staff_id(self) -> str:
        return f"{self.city}-{self.role}"

    @property
    def has_hat(self) -> bool:
        return self.hat != "None"

    def has_mark(self, mark_name: str) -> bool:
        return self.mark == mark_name or self.extra == mark_name

    # Exact role/cut derivations matching unity/Assets/StationDesigner/Editor/PassengerUniforms.cs
    @property
    def is_double_breasted(self) -> bool:
        return self.cut == "DoubleBreasted"

    @property
    def is_blazer(self) -> bool:
        return self.cut in ("Blazer", "DoubleBreasted")

    @property
    def is_vest(self) -> bool:
        return self.cut in ("Vest", "HighVisibility")

    @property
    def is_apron(self) -> bool:
        return self.cut in ("Apron", "StripedApron")

    @property
    def is_trades(self) -> bool:
        return self.role in ("mechanic", "cleaner")

    @property
    def is_utility(self) -> bool:
        return self.role in ("mechanic", "cleaner", "security")

    @property
    def is_gloved(self) -> bool:
        return self.has_mark("Gloves") or self.role == "cleaner"

    @property
    def has_epaulettes(self) -> bool:
        return self.has_mark("Epaulettes") or self.role in ("security", "driver")

    @property
    def has_rolled_sleeves(self) -> bool:
        return self.is_apron or self.role == "cleaner" or (self.role == "security" and not self.is_blazer)

    @property
    def has_duty_belt(self) -> bool:
        return self.is_utility or (not self.is_blazer and not self.is_vest and not self.is_apron)

    @property
    def has_scarf(self) -> bool:
        return self.has_mark("Scarf") or (self.role == "ticketing" and not self.has_mark("Tie"))

    @property
    def has_tie(self) -> bool:
        if self.has_scarf:
            return False
        return (
            self.has_mark("Tie")
            or self.has_mark("StripedTie")
            or (self.role == "driver" and not self.has_mark("Harness"))
        )

    @property
    def has_lanyard(self) -> bool:
        return self.has_mark("Lanyard") or self.role == "office"

    @property
    def has_insignia(self) -> bool:
        return self.role in ("security", "ticketing", "driver") or self.has_mark("Badge")

    @property
    def has_harness(self) -> bool:
        return self.has_mark("Harness") or self.cut == "HighVisibility"

    @property
    def has_reflective(self) -> bool:
        return self.has_mark("Reflective") or self.role == "mechanic"

    @property
    def has_cuff_bands(self) -> bool:
        return self.has_mark("CuffBands") or self.role == "driver"

    @property
    def has_sleeve_badge(self) -> bool:
        return self.has_mark("SleeveBadge") or self.role == "security"

    @property
    def has_buttons(self) -> bool:
        return self.is_blazer or (self.is_vest and not self.is_utility)

    @property
    def jacket_hex(self) -> int:
        return self.accent if self.is_vest else self.shirt

    @property
    def sleeve_hex(self) -> int:
        return self.shirt if self.is_vest else self.jacket_hex

    @property
    def blouse_hex(self) -> int:
        return BLOUSE_WHITE_HEX if self.is_blazer else self.shirt

    @property
    def facing_hex(self) -> int:
        return self.trim if self.is_vest else self.accent

    @property
    def hardware_hex(self) -> int:
        return 0xCBD9E6 if self.role == "security" else 0xEABF73

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.staff_id,
            "city": self.city,
            "role": self.role,
            "shirt": int_to_hex(self.shirt),
            "trousers": int_to_hex(self.trousers),
            "accent": int_to_hex(self.accent),
            "trim": int_to_hex(self.trim),
            "cut": self.cut,
            "mark": self.mark,
            "extra": self.extra,
            "hat": self.hat,
            "hasHat": self.has_hat,
            "hatColor": int_to_hex(self.hat_color),
        }


def _spec(
    city: str,
    role: str,
    shirt: int,
    trousers: int,
    accent: int,
    trim: int | None = None,
    cut: str = "Shirt",
    mark: str = "None",
    extra: str = "None",
    hat: str = "None",
    hat_color: int = 0x2D2C2B,
) -> StaffUniformSpec:
    assert cut in STAFF_CUTS, f"Unknown cut: {cut}"
    assert mark in STAFF_MARKS, f"Unknown mark: {mark}"
    assert extra in STAFF_MARKS, f"Unknown extra: {extra}"
    assert hat in STAFF_HATS, f"Unknown hat: {hat}"
    return StaffUniformSpec(
        city=city,
        role=role,
        shirt=shirt,
        trousers=trousers,
        accent=accent,
        trim=accent if trim is None else trim,
        cut=cut,
        mark=mark,
        extra=extra,
        hat=hat,
        hat_color=hat_color,
    )


def _build_table() -> dict[str, dict[str, StaffUniformSpec]]:
    raw: dict[str, list[tuple[Any, ...]]] = {
        "guangzhou": [
            ("security",  0xD5E1EB, 0x242E40, 0x233447, None,     "Shirt",          "Epaulettes",     "Badge",          "Peaked",  0x263145),
            ("ticketing", 0xE6C78D, 0x29344A, 0xA7263A, None,     "Shirt",          "Scarf",          "None",           "None",    0x2D2C2B),
            ("driver",    0xCBB590, 0x222D45, 0x242634, None,     "Shirt",          "Tie",            "Epaulettes",     "Peaked",  0x25324A),
            ("store",     0xE1E8DF, 0x2C3440, 0x28644B, 0xC63D37, "Apron",          "None",           "ChestStripe",    "None",    0x2D2C2B),
            ("office",    0xD7BF9D, 0x30374D, 0x9C2937, None,     "Shirt",          "Tie",            "SleeveBadge",    "Peaked",  0x242E43),
            ("mechanic",  0x4B4840, 0x343945, 0xD9AD47, None,     "Shirt",          "Badge",          "None",           "HardHat", 0xFFC530),
            ("cleaner",   0x657584, 0x555D69, 0xEC904E, None,     "Shirt",          "Harness",        "None",           "None",    0x2D2C2B),
        ],
        "shenzhen": [
            ("security",  0x202D49, 0x202638, 0x3C9B60, 0xD0D8E4, "Shirt",          "Armband",        "Badge",          "Cap",     0x1E2A43),
            ("ticketing", 0xBBD6EC, 0x233650, 0x3267A4, 0x2D4265, "Vest",           "None",           "Tie",            "None",    0x2D2C2B),
            ("driver",    0x98C2E6, 0x293D59, 0x294873, None,     "Shirt",          "Tie",            "Epaulettes",     "Peaked",  0x243956),
            ("store",     0xEA592C, 0x323333, 0x473E39, 0xF1E4B1, "Apron",          "None",           "Badge",          "Visor",   0x353335),
            ("office",    0xF1F4FA, 0x293952, 0x263E64, 0x5281AC, "Vest",           "None",           "Tie",            "None",    0x2D2C2B),
            ("mechanic",  0x243E43, 0x26383D, 0x559B77, None,     "Shirt",          "CollarAndCuffs", "None",           "Cap",     0x253741),
            ("cleaner",   0x2197B1, 0x293C51, 0x326C82, None,     "Shirt",          "CollarAndCuffs", "None",           "Visor",   0xB92E42),
        ],
        "shanghai": [
            ("security",  0x232F45, 0x222B3D, 0x7C8A9F, 0xD0D7DE, "Blazer",         "None",           "Badge",          "Peaked",  0x202A3E),
            ("ticketing", 0xE9B6BC, 0x3C404D, 0xAA596C, 0x713649, "Shirt",          "CollarAndCuffs", "Scarf",          "None",    0x2D2C2B),
            ("driver",    0x762E43, 0x31273A, 0xC9D1BA, 0xF0E5A3, "Shirt",          "Harness",        "Reflective",     "None",    0x2D2C2B),
            ("store",     0x489ABC, 0x29394C, 0x283F4B, 0x68C885, "Apron",          "None",           "CollarAndCuffs", "None",    0x2D2C2B),
            ("office",    0xF0EFEB, 0x363B50, 0x384A6A, 0x9C4050, "Shirt",          "Epaulettes",     "Badge",          "None",    0x2D2C2B),
            ("mechanic",  0x527CA4, 0x47688A, 0xB1C5D0, 0x39668F, "Shirt",          "Reflective",     "Piping",         "HardHat", 0xF1CA4F),
            ("cleaner",   0x2458AD, 0x284887, 0x9DAFE0, 0x2C363F, "Shirt",          "Badge",          "ChestStripe",    "None",    0x2D2C2B),
        ],
        "beijing": [
            ("security",  0x242A36, 0x232935, 0x4C586B, 0xC6CBD1, "Vest",           "None",           "Badge",          "Cap",     0x232A37),
            ("ticketing", 0x303D70, 0x212E55, 0xBF9D59, 0x26325D, "Blazer",         "CuffBands",      "Badge",          "Peaked",  0x29375C),
            ("driver",    0x202E55, 0x1C2749, 0xC9A25E, 0x324469, "DoubleBreasted", "Epaulettes",     "None",           "Peaked",  0x1D2A4B),
            ("store",     0xE0EBF8, 0x29394C, 0x253757, 0x4390BB, "StripedApron",   "None",           "None",           "None",    0x2D2C2B),
            ("office",    0xE6ECF6, 0x293451, 0x303C61, 0xC7A873, "Vest",           "None",           "Badge",          "None",    0x2D2C2B),
            ("mechanic",  0x233251, 0x22304D, 0xCA3A44, 0x42617C, "Shirt",          "Harness",        "Piping",         "Cap",     0x263853),
            ("cleaner",   0x354157, 0x263648, 0xD4AD4A, 0xE5C565, "TwoTone",        "None",           "Reflective",     "None",    0x2D2C2B),
        ],
        "chengdu": [
            ("security",  0xE6E9E9, 0x272B36, 0x262E38, 0x28446C, "Vest",           "None",           "Badge",          "Cap",     0x252D39),
            ("ticketing", 0xF0F2F0, 0x283A58, 0x2553A2, 0x577DA9, "Vest",           "None",           "Scarf",          "None",    0x2D2C2B),
            ("driver",    0xE5EFF3, 0x2B3651, 0x252E44, 0x344E80, "Shirt",          "Tie",            "Epaulettes",     "Peaked",  0x293654),
            ("store",     0xBD252E, 0x2E2933, 0xE6343C, 0xF6E4D8, "Apron",          "None",           "Badge",          "None",    0x2D2C2B),
            ("office",    0xF1F1EA, 0x263448, 0x334D70, None,     "Shirt",          "Badge",          "None",           "None",    0x2D2C2B),
            ("mechanic",  0x2D50AB, 0x285197, 0xCDD9D4, 0x4566A9, "Shirt",          "Reflective",     "Piping",         "HardHat", 0x1663BD),
            ("cleaner",   0x228ABA, 0x2976A3, 0xD74A4A, 0xC23247, "Shirt",          "CollarAndCuffs", "Armband",        "None",    0x2D2C2B),
        ],
        "chongqing": [
            ("security",  0x262E3A, 0x222833, 0xCF343C, 0x506077, "Blazer",         "Armband",        "None",           "Peaked",  0x222A36),
            ("ticketing", 0x2B344E, 0x272E42, 0xB73843, 0x9C3546, "Blazer",         "Lanyard",        "Piping",         "None",    0x2D2C2B),
            ("driver",    0xF0EFED, 0x2C3C4B, 0x27574F, 0xAB8F51, "Shirt",          "Epaulettes",     "Badge",          "None",    0x2D2C2B),
            ("store",     0x383738, 0x303338, 0x2B4D82, 0x89B2C9, "Apron",          "None",           "Badge",          "None",    0x2D2C2B),
            ("office",    0xF0F4F3, 0x2A3641, 0x335F50, 0x687B80, "Shirt",          "Epaulettes",     "Badge",          "None",    0x2D2C2B),
            ("mechanic",  0x4B8190, 0x375962, 0xD6DFDE, 0xBED8CE, "Shirt",          "Piping",         "Badge",          "HardHat", 0x2979B8),
            ("cleaner",   0x414842, 0x383E42, 0x8D9988, 0x697468, "TwoTone",        "None",           "CuffBands",      "None",    0x2D2C2B),
        ],
        "wuhan": [
            ("security",  0x222424, 0x232A2D, 0xCF3546, 0xC2BCA9, "Shirt",          "Armband",        "Badge",          "Cap",     0x242728),
            ("ticketing", 0x176DB8, 0x1C5E9D, 0xE7C459, 0x4278A1, "Blazer",         "Scarf",          "None",           "None",    0x2D2C2B),
            ("driver",    0x6E2946, 0x3C283B, 0xD5AB76, 0x903758, "DoubleBreasted", "Tie",            "None",           "Peaked",  0x502B46),
            ("store",     0x575054, 0x292A31, 0x2C2B33, 0xDE7058, "Apron",          "None",           "Badge",          "Cap",     0x2A2B31),
            ("office",    0x226FBB, 0x235892, 0xBBD7E8, 0xDDB84C, "Blazer",         "Tie",            "Badge",          "None",    0x2D2C2B),
            ("mechanic",  0x245B88, 0x263D59, 0xEA792E, 0xF3CF7B, "Shirt",          "Harness",        "Reflective",     "HardHat", 0xF0EEE4),
            ("cleaner",   0x91B6D9, 0x354962, 0x597B9F, None,     "Shirt",          "CollarAndCuffs", "None",           "None",    0x2D2C2B),
        ],
        "nanjing": [
            ("security",  0xF0F2ED, 0x27334D, 0x2E4E7B, 0x8FAED0, "Shirt",          "StripedTie",     "Epaulettes",     "None",    0x2D2C2B),
            ("ticketing", 0x263452, 0x242D45, 0xC34557, 0x66789A, "Blazer",         "Scarf",          "None",           "Peaked",  0x2A3856),
            ("driver",    0xEAEFF6, 0x2E3B53, 0x3C5275, 0x8293A6, "Shirt",          "Epaulettes",     "Piping",         "None",    0x2D2C2B),
            ("store",     0xE3EFFB, 0x314357, 0x264363, 0x4A97C4, "StripedApron",   "None",           "None",           "Cap",     0x263D55),
            ("office",    0xF5F1EB, 0x283753, 0x3C4D6D, 0xAE467B, "Shirt",          "Epaulettes",     "Badge",          "None",    0x2D2C2B),
            ("mechanic",  0x2454A1, 0x214A8A, 0x647A9A, None,     "Shirt",          "Piping",         "None",           "HardHat", 0xEED262),
            ("cleaner",   0xC6C4B4, 0x5B605B, 0x929288, None,     "Shirt",          "CollarAndCuffs", "None",           "Cap",     0xC5C4B6),
        ],
        "tianjin": [
            ("security",  0x273449, 0x25303E, 0xBFD94C, 0xEAFDAD, "HighVisibility", "Reflective",     "None",           "Peaked",  0x253249),
            ("ticketing", 0x25395F, 0x233351, 0xC3A064, 0x425C86, "DoubleBreasted", "Scarf",          "None",           "Peaked",  0x253656),
            ("driver",    0xA9C9DF, 0x293E58, 0x3D587E, 0xB38F53, "Shirt",          "Epaulettes",     "Armband",        "None",    0x2D2C2B),
            ("store",     0xC73432, 0x2E2930, 0x313039, 0xF2E7CA, "Apron",          "None",           "Badge",          "Visor",   0xC32D35),
            ("office",    0x2870A1, 0x263B57, 0xC2A267, 0x528FB7, "Blazer",         "Scarf",          "None",           "None",    0x2D2C2B),
            ("mechanic",  0x40588C, 0x2D4474, 0x9AABC0, 0x596D9D, "TwoTone",        "None",           "Piping",         "Cap",     0x283A69),
            ("cleaner",   0x3163AA, 0x2B477C, 0xE77F44, None,     "Shirt",          "Armband",        "CuffBands",      "None",    0x2D2C2B),
        ],
        "hangzhou": [
            ("security",  0x222B31, 0x222A32, 0x68727A, 0xCDD3C9, "Shirt",          "Epaulettes",     "Badge",          "Peaked",  0x20292F),
            ("ticketing", 0xEBF0F2, 0x254780, 0x29599B, 0xD4555A, "Vest",           "None",           "Scarf",          "Peaked",  0x294D83),
            ("driver",    0x257784, 0x2B5E71, 0xCA4544, 0xD1BB8A, "DoubleBreasted", "Tie",            "None",           "Peaked",  0x2D7180),
            ("store",     0xE0EAFB, 0x263249, 0x223251, 0x367EA8, "StripedApron",   "None",           "None",           "Cap",     0x263554),
            ("office",    0x305C92, 0x283D61, 0xAC4657, 0x5C82AE, "Blazer",         "Tie",            "None",           "None",    0x2D2C2B),
            ("mechanic",  0xD63F2D, 0xC23B29, 0xE8DBB3, 0x912E23, "Shirt",          "Reflective",     "Piping",         "Cap",     0xCB3E2F),
            ("cleaner",   0x263952, 0x27394E, 0xD4DD4B, 0xF3F1C0, "HighVisibility", "Reflective",     "None",           "None",    0x2D2C2B),
        ],
        "xian": [
            ("security",  0x1A8EB2, 0x2A475D, 0x204C70, 0xD3DCE2, "Blazer",         "None",           "Badge",          "Peaked",  0x223650),
            ("ticketing", 0xF0C6D2, 0x31374B, 0x695778, 0x974B7D, "Shirt",          "Scarf",          "Badge",          "None",    0x2D2C2B),
            ("driver",    0x263250, 0x25324B, 0xC0A074, 0x536383, "DoubleBreasted", "StripedTie",     "None",           "Peaked",  0x212E4A),
            ("store",     0xF2E3AF, 0x33404D, 0x4B807C, 0xDEB358, "Apron",          "None",           "Badge",          "None",    0x2D2C2B),
            ("office",    0xA0BED8, 0x394B66, 0x647E9A, None,     "Shirt",          "CollarAndCuffs", "None",           "None",    0x2D2C2B),
            ("mechanic",  0x243F9C, 0x263D87, 0x7295D1, 0x182E64, "Shirt",          "Badge",          "Piping",         "Cap",     0x223E94),
            ("cleaner",   0x27856D, 0x277761, 0x4FAB8F, 0x21705F, "Shirt",          "CollarAndCuffs", "Badge",          "None",    0x2D2C2B),
        ],
        "zhengzhou": [
            ("security",  0x232831, 0x272D38, 0x9C413F, 0x7E9BBE, "Blazer",         "Armband",        "Lanyard",        "Peaked",  0x232938),
            ("ticketing", 0x263859, 0x243450, 0x73B4DD, 0xC5A86D, "DoubleBreasted", "Piping",         "Scarf",          "Peaked",  0x283C63),
            ("driver",    0xE2EDF2, 0x293A5D, 0x326BA7, 0xE1B65E, "Shirt",          "Epaulettes",     "StripedTie",     "None",    0x2D2C2B),
            ("store",     0xD3403D, 0x35364A, 0x395F9B, 0xEDE4DE, "Apron",          "None",           "Badge",          "None",    0x2D2C2B),
            ("office",    0x273852, 0x21324B, 0x74B5E1, 0xD9BA70, "Blazer",         "Epaulettes",     "CuffBands",      "None",    0x2D2C2B),
            ("mechanic",  0x526B90, 0x3E526D, 0xE77542, 0xC0CAD1, "Shirt",          "Harness",        "Reflective",     "Cap",     0x2B3D5E),
            ("cleaner",   0x919D9F, 0x677980, 0xC63D43, 0x657A87, "Shirt",          "Gloves",         "CollarAndCuffs", "None",    0x2D2C2B),
        ],
    }

    table: dict[str, dict[str, StaffUniformSpec]] = {}
    for city in CITIES:
        rows = raw[city]
        table[city] = {}
        for row in rows:
            role, shirt, trousers, accent, trim, cut, mark, extra, hat, hat_color = row
            table[city][role] = _spec(
                city, role, shirt, trousers, accent, trim, cut, mark, extra, hat, hat_color
            )
    return table


STAFF_TABLE: dict[str, dict[str, StaffUniformSpec]] = _build_table()


def get_staff_spec(city: str, role: str) -> StaffUniformSpec:
    c = city.strip().lower()
    r = role.strip().lower()
    if c not in STAFF_TABLE:
        raise ValueError(f"Unknown staff city '{city}'. Valid: {', '.join(CITIES)}")
    if r not in STAFF_TABLE[c]:
        raise ValueError(f"Unknown staff role '{role}'. Valid: {', '.join(ROLES)}")
    return STAFF_TABLE[c][r]


def iter_role_specs(role: str) -> list[StaffUniformSpec]:
    r = role.strip().lower()
    if r not in ROLES:
        raise ValueError(f"Unknown staff role '{role}'. Valid: {', '.join(ROLES)}")
    return [STAFF_TABLE[c][r] for c in CITIES]


def iter_all_specs() -> list[StaffUniformSpec]:
    out: list[StaffUniformSpec] = []
    for c in CITIES:
        for r in ROLES:
            out.append(STAFF_TABLE[c][r])
    return out


def staff_role_dir(role: str) -> Path:
    r = role.strip().lower()
    if r not in ROLES:
        raise ValueError(f"Unknown staff role '{role}'")
    return STAFF_SRC_DIR / r


def staff_blend_path(city: str, role: str, body: str) -> Path:
    if body not in ADULT_BODIES:
        raise ValueError(f"Staff body must be in {ADULT_BODIES}, got '{body}'")
    return staff_role_dir(role) / f"{city.lower()}-{role.lower()}-{body}.blend"


def staff_atlas_path(city: str, role: str, body: str) -> Path:
    if body not in ADULT_BODIES:
        raise ValueError(f"Staff body must be in {ADULT_BODIES}, got '{body}'")
    return staff_role_dir(role) / f"{city.lower()}-{role.lower()}-{body}_atlas.png"
