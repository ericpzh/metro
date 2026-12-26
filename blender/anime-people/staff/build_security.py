"""Dedicated Blender 5.3 Phase 2 Authoring Script: Security (`security`) Staff Uniforms.

Builds all 12 cities x 2 adult bodies (`woman`, `man`) = 24 Security variants under:
  `blender/anime-people/staff/security/<city>-security-{woman,man}.blend`
  `blender/anime-people/staff/security/<city>-security-{woman,man}_atlas.png` (2048x2048 sRGB)

Security Catalogue Coverage (exact match to `StationStaffUniforms.cs` & `PassengerUniforms.cs`):
  - Shirt + rolled short sleeves (5): guangzhou (Peaked), shenzhen (Cap, Armband),
    wuhan (Cap, Armband), nanjing (None, StripedTie), hangzhou (Peaked)
  - Vest + rolled short sleeves (2): beijing (Cap), chengdu (Cap)
  - Blazer + long sleeves (4): shanghai (Peaked), chongqing (Peaked, Armband),
    xian (Peaked), zhengzhou (Peaked, Armband, Lanyard)
  - HighVisibility + rolled short sleeves (1): tianjin (Peaked, Reflective + Harness)

Role-Authentic Security Craftsmanship (obeying all 8 Phase 2 Acceptance Criteria):
  1. Seamless unbroken `BaseSkin` rolled-sleeve arms from `staff_common.py` (tucked +2.6 cm
     inside rolled cuffs continuously to fingertips — zero elbow bridge tube, zero skin seam).
  2. Smooth analytical 48-seg closed beveled `DutyBelt` + crisp 3D `DutyBuckle` (`SUBZONE_BUCKLE`)
     + Left-hip transit `Radio_L` (`SUBZONE_BELT_RADIO`) with `RadioKnob` & `RadioAntenna` +
     Right-hip stitched leather `BeltPouch_R` (`SUBZONE_BELT_POUCH`) from `staff_common.py`
     (zero belt-piercing torso vertices and zero waist sawtooth on all 4 cuts).
  3. Spacious 40-seg `Peaked` / `Cap` hats + crisp 3D `HatEmblem` (`SUBZONE_HAT_EMBLEM`) from
     `staff_common.py` preserving forehead bangs across all hairstyles.
  4. Symmetrical understated Security sleeve shield patches (`SleeveBadge_L` + `SleeveBadge_R`),
     Left-only dual-stripe `Armband` on shenzhen/chongqing/wuhan/zhengzhou, and Shirt-cut
     `ChestBadge` seated cleanly above the left breast pocket (zero pocket-flap overlap).
  5. Crisp 2048x2048 soft-cloth cel+weave atlas tailoring using ONLY canonical imported
     `staff_common` UV zones (zero hardcoded zone collisions):
     - Sharp vertical trouser side trim stripe bordered with tailored ink seams (`ZONE_PELVIS` +
       `ZONE_BOTTOM` exact 1:1 alignment across hip-to-leg weld).
     - Military-style pointed twin chest pockets + silver snaps on Shirt cut; tactical vest
       front closure, welt pockets, inner shirt placket + buttons inside V-opening on Vest &
       HighVisibility; tightened white dress-shirt V framed cleanly inside 3D notched lapels
       on Blazer cut; crisp rolled cuff turnback aligned to arc-length portrait `ZONE_SLEEVE`.
     - Understated heraldic silver-rimmed shield crest, woven 2-bar rank epaulettes, tactical
       belt keepers, radio grille, and zero loud commercial logos.

Run all 24 variants headlessly in Blender 5.3:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --factory-startup --python blender/anime-people/staff/build_security.py
Optional subset:
  ... -- --cities guangzhou,beijing,shanghai,tianjin --bodies woman,man
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    blend_rgb,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    SUBZONE_ARMBAND,
    SUBZONE_BADGE_SHIELD,
    SUBZONE_BELT_POUCH,
    SUBZONE_BELT_RADIO,
    SUBZONE_BELT_STRAP,
    SUBZONE_BUCKLE,
    SUBZONE_EPAULETTE,
    SUBZONE_HAT_EMBLEM,
    ZONE_BOTTOM,
    ZONE_HAT_CROWN,
    ZONE_PELVIS,
    ZONE_SLEEVE,
    ZONE_TORSO,
    bone_pos,
    build_loft_mesh,
    build_staff_uniform,
    build_tube_along_spine,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _sd_segment(px: np.ndarray, py: np.ndarray, ax: float, ay: float, bx: float, by: float) -> np.ndarray:
    pax = px - ax
    pay = py - ay
    bax = bx - ax
    bay = by - ay
    denom = max(1e-8, bax * bax + bay * bay)
    h = np.clip((pax * bax + pay * bay) / denom, 0.0, 1.0)
    dx = pax - bax * h
    dy = pay - bay * h
    return np.sqrt(dx * dx + dy * dy)


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float) -> np.ndarray:
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    return out + np.minimum(np.maximum(dx, dy), 0.0)


# -----------------------------------------------------------------------------
# Security Role-Specific 2048x2048 Atlas Hook (Zero Hardcoded UV Zones!)
# -----------------------------------------------------------------------------

def security_atlas_hook(
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Enhance 2048x2048 atlas with crisp, understated Metro Security uniform tailoring."""
    j_pal = pal["jacket"]
    tr_pal = pal["trousers"]
    hw_pal = pal["hardware"]
    sh_pal = pal["shirt"]
    bl_pal = pal["blouse"]

    # 1. Crisp 3D Brushed-Silver Rectangular Security Belt Buckle (SUBZONE_BUCKLE)
    sub, u, v = zone_slice(SUBZONE_BUCKLE)
    sub[..., :3] = hw_pal["mid"]
    sub[..., 3] = 1.0
    d_outer = _sd_box(u, v, 0.50, 0.50, 0.44, 0.40)
    d_inner = _sd_box(u, v, 0.50, 0.50, 0.27, 0.22)
    blend_rgb(sub, (1.0 - smoothstep(0.0, 0.16, np.abs(u - 0.36))) * 0.50, hw_pal["lit"])
    blend_rgb(sub, 1.0 - smoothstep(-0.02, 0.02, d_inner), (0.18, 0.20, 0.26))
    d_pin = _sd_box(u, v, 0.50, 0.50, 0.27, 0.045)
    blend_rgb(sub, 1.0 - smoothstep(-0.01, 0.015, d_pin), hw_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(d_outer))) * 0.85, hw_pal["ink"])

    # 2. Enhance Security Torso Tailoring by Cut (Shirt / Vest / HighVisibility / Blazer)
    sub, u, v = zone_slice(ZONE_TORSO)
    du_f = np.abs(u - 0.50)

    if spec.cut == "Shirt":
        # Crisp pointed military-style security pocket flaps + silver snap studs + back yoke
        for sgn in (-1.0, 1.0):
            pcx = 0.50 + sgn * 0.112
            pcy = 0.625
            d_fl_l = _sd_segment(u, v, pcx - 0.046, pcy + 0.028, pcx, pcy + 0.008)
            d_fl_r = _sd_segment(u, v, pcx + 0.046, pcy + 0.028, pcx, pcy + 0.008)
            flap_m = 1.0 - smoothstep(0.0022, 0.0052, np.minimum(d_fl_l, d_fl_r))
            blend_rgb(sub, flap_m * 0.85, j_pal["ink"])
            d_snap = np.sqrt(((u - pcx) / 0.0068) ** 2 + ((v - (pcy + 0.017)) / 0.0078) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, d_snap)) * 0.85, j_pal["ink"])
            blend_rgb(sub, 1.0 - smoothstep(0.45, 0.78, d_snap), hw_pal["lit"])
        # Crisp silver center placket buttons aligned 1:1 over staff_common button coordinates
        for vb in (0.28, 0.42, 0.56, 0.70, 0.84):
            db = np.sqrt(((u - 0.50) / 0.0076) ** 2 + ((v - vb) / 0.0086) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.82, 1.12, db)) * 0.92, j_pal["ink"])
            blend_rgb(sub, 1.0 - smoothstep(0.48, 0.80, db), hw_pal["lit"])
        # Tailored back shoulder yoke seam
        back_m = smoothstep(0.28, 0.24, np.minimum(u, 1.0 - u))
        yoke_b = (1.0 - smoothstep(0.0025, 0.006, np.abs(v - 0.77))) * back_m
        blend_rgb(sub, yoke_b * 0.62, j_pal["ink"])

    elif spec.is_vest:
        # Tactical Security Vest (beijing, chengdu) & HighVisibility Vest (tianjin):
        v_open_bot = 0.44
        v_slope = 0.31
        open_hw = np.maximum(0.0, (v - v_open_bot) * v_slope)
        in_v = (du_f < (open_hw - 0.005)) & (v > (v_open_bot + 0.01))
        plk_edge = (1.0 - smoothstep(0.0020, 0.0050, np.abs(du_f - 0.012))) * in_v.astype(np.float32)
        blend_rgb(sub, plk_edge * 0.65, bl_pal["ink"])
        for vb in (0.54, 0.68, 0.82):
            db = np.sqrt(((u - 0.50) / 0.0062) ** 2 + ((v - vb) / 0.0072) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.50, 0.85, db)) * in_v.astype(np.float32), hw_pal["lit"])

        # Front center tactical vest zipper below V-apex
        below_v = 1.0 - smoothstep(v_open_bot - 0.008, v_open_bot + 0.008, v)
        zip_m = (1.0 - smoothstep(0.0055, 0.0095, du_f)) * below_v
        blend_rgb(sub, zip_m * 0.85, j_pal["ink"])
        zip_t = (1.0 - smoothstep(0.0020, 0.0038, du_f)) * below_v * (0.55 + 0.45 * np.sin(v * 230.0))
        blend_rgb(sub, zip_t * 0.60, hw_pal["mid"])

        if spec.cut == "Vest":
            for sgn in (-1.0, 1.0):
                d_vp = _sd_box(u, v, 0.50 + sgn * 0.125, 0.25, 0.052, 0.058)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_vp)) * 0.22, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(d_vp))) * 0.82, j_pal["ink"])
                d_vlip = _sd_segment(u, v, 0.50 + sgn * 0.125 - 0.050, 0.285, 0.50 + sgn * 0.125 + 0.050, 0.285)
                blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, d_vlip)) * 0.80, pal["trim"]["mid"])
            v_pipe = (1.0 - smoothstep(0.0035, 0.0075, np.abs(du_f - (open_hw + 0.006)))) * smoothstep(v_open_bot, v_open_bot + 0.02, v)
            blend_rgb(sub, v_pipe * 0.72, pal["trim"]["mid"])
            hem_pipe = 1.0 - smoothstep(0.014, 0.021, v)
            blend_rgb(sub, hem_pipe * 0.68, pal["trim"]["shd"])
            ah_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
            ah_bind = (1.0 - smoothstep(0.052, 0.068, ah_dist)) * smoothstep(0.60, 0.66, v) * (1.0 - smoothstep(0.92, 0.96, v))
            blend_rgb(sub, ah_bind * 0.45, j_pal["ink"])
        else:
            # HighVisibility (tianjin): bold dark-navy contrast border framing the dual silver reflective bands
            for vr in (0.18, 0.34):
                outer_dk = 1.0 - smoothstep(0.040, 0.048, np.abs(v - vr))
                inner_slv = 1.0 - smoothstep(0.019, 0.025, np.abs(v - vr))
                blend_rgb(sub, outer_dk * 0.88, sh_pal["shd"])
                blend_rgb(sub, inner_slv, pal["silver"]["lit"])

    elif spec.is_blazer:
        # Security Blazer (shanghai, chongqing, xian, zhengzhou):
        # Tighten painted white blouse V-opening to sit strictly INSIDE 3D notched BlazerLapels
        v_open_bot = 0.46
        old_hw = np.maximum(0.0, (v - v_open_bot) * 0.31)
        tight_hw = np.maximum(0.0, (v - v_open_bot) * 0.185)
        excess_white = (du_f >= tight_hw) & (du_f <= old_hw + 0.016) & (v > v_open_bot - 0.015)
        chest_hi_bl = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, du_f))
        blend_rgb(sub, excess_white.astype(np.float32), j_pal["mid"])
        blend_rgb(sub, excess_white.astype(np.float32) * chest_hi_bl * 0.55, j_pal["lit"])
        v_edge_tight = (1.0 - smoothstep(0.0025, 0.0065, np.abs(du_f - tight_hw))) * smoothstep(v_open_bot - 0.01, v_open_bot + 0.02, v)
        blend_rgb(sub, v_edge_tight * 0.85, j_pal["ink"])

        in_v = (du_f < (tight_hw - 0.005)) & (v > (v_open_bot + 0.01))
        plk = (1.0 - smoothstep(0.0020, 0.0048, np.abs(du_f - 0.011))) * in_v.astype(np.float32)
        blend_rgb(sub, plk * 0.55, bl_pal["ink"])
        for vb in (0.58, 0.72, 0.84):
            db = np.sqrt(((u - 0.50) / 0.0058) ** 2 + ((v - vb) / 0.0068) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.55, 0.90, db)) * in_v.astype(np.float32) * 0.75, hw_pal["shd"])
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * 0.132, 0.62),
                (0.50 + sgn * 0.118, 0.40),
                (0.50 + sgn * 0.128, 0.16),
                width=0.0024, ink_rgb=j_pal["ink"], ink_strength=0.58,
            )

    # 3. Crisp bordered Security vertical trouser side trim stripe (1:1 Pelvis -> Bottoms weld!)
    SEC_STRIPE_HW = 0.036
    for zone_t, centers in ((ZONE_PELVIS, (0.25, 0.75)), (ZONE_BOTTOM, (0.50,))):
        sub, u, v = zone_slice(zone_t)
        for uc in centers:
            du_s = np.abs(u - uc)
            st_fill = 1.0 - smoothstep(SEC_STRIPE_HW - 0.003, SEC_STRIPE_HW + 0.003, du_s)
            st_edge = 1.0 - smoothstep(0.0022, 0.0055, np.abs(du_s - (SEC_STRIPE_HW + 0.003)))
            blend_rgb(sub, st_fill, pal["trim"]["mid"])
            blend_rgb(sub, st_fill * 0.25 * (1.0 - smoothstep(0.0, 0.018, du_s)), pal["trim"]["lit"])
            blend_rgb(sub, st_edge * 0.85, tr_pal["ink"])
        if zone_t == ZONE_PELVIS:
            paint_seam_line(sub, u, v, (0.388, 0.88), (0.372, 0.62), (0.360, 0.34),
                            width=0.0028, ink_rgb=tr_pal["ink"], ink_strength=0.70)
            paint_seam_line(sub, u, v, (0.612, 0.88), (0.628, 0.62), (0.640, 0.34),
                            width=0.0028, ink_rgb=tr_pal["ink"], ink_strength=0.70)

    # 4. Crisp Rolled Cuff Turnback Styling aligned 1:1 to portrait ZONE_SLEEVE cuff seam (v=0.14)
    if spec.has_rolled_sleeves:
        sub, u, v = zone_slice(ZONE_SLEEVE)
        sl_pal = pal["sleeve"]
        cuff_v = 0.140
        in_cuff = 1.0 - smoothstep(cuff_v - 0.004, cuff_v + 0.004, v)
        cuff_bar = (1.0 - smoothstep(0.014, 0.020, np.abs(v - 0.105))) * in_cuff
        blend_rgb(sub, cuff_bar * 0.70, pal["accent"]["mid"] if spec.cut == "Shirt" else pal["trim"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - cuff_v))) * 0.88, sl_pal["ink"])

    # 5. Crisp Heraldic Security Shield Crest Badge (Chest + Twin Sleeve Badges & 3D HatEmblem)
    for z_crest in (SUBZONE_BADGE_SHIELD, SUBZONE_HAT_EMBLEM):
        sub, u, v = zone_slice(z_crest)
        sub[..., :3] = (0.11, 0.14, 0.22)
        sub[..., 3] = 1.0
        rim_s = np.maximum(
            1.0 - smoothstep(0.075, 0.115, np.minimum(u, 1.0 - u)),
            1.0 - smoothstep(0.075, 0.115, np.minimum(v, 1.0 - v)),
        )
        blend_rgb(sub, rim_s, hw_pal["lit"])
        d_diam = np.abs(u - 0.50) * 1.15 + np.abs(v - 0.54) * 1.15
        blend_rgb(sub, 1.0 - smoothstep(0.18, 0.23, d_diam), hw_pal["lit"])
        blend_rgb(sub, 1.0 - smoothstep(0.08, 0.12, d_diam), pal["accent"]["mid"])
        d_chev = np.minimum(
            _sd_segment(u, v, 0.24, 0.34, 0.50, 0.22),
            _sd_segment(u, v, 0.76, 0.34, 0.50, 0.22),
        )
        blend_rgb(sub, 1.0 - smoothstep(0.025, 0.042, d_chev), hw_pal["lit"])

    # 6. Refined Security Epaulette Rank Tabs (2 crisp silver rank bars + collar button)
    ep_pal = pal["trousers"] if spec.is_blazer else pal["accent"]
    sub, u, v = zone_slice(SUBZONE_EPAULETTE)
    sub[..., :3] = ep_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.12, np.minimum(v, 1.0 - v))) * 0.65, ep_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.09, np.minimum(u, 1.0 - u))) * 0.55, ep_pal["ink"])
    for ru in (0.66, 0.80):
        rb = 1.0 - smoothstep(0.022, 0.032, np.abs(u - ru))
        blend_rgb(sub, rb, hw_pal["lit"])
    d_eb = np.sqrt(((u - 0.18) / 0.048) ** 2 + ((v - 0.50) / 0.17) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.80, 1.12, d_eb), hw_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.55, 0.85, d_eb), hw_pal["lit"])

    # 7. Refined Security Armband (crisp dual horizontal trim stripes, zero text)
    if spec.has_mark("Armband"):
        sub, u, v = zone_slice(SUBZONE_ARMBAND)
        ab_pal = pal["accent"]
        sub[..., :3] = ab_pal["mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.30, ab_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.12, np.minimum(v, 1.0 - v))) * 0.72, ab_pal["ink"])
        for sv in (0.28, 0.72):
            blend_rgb(sub, (1.0 - smoothstep(0.045, 0.075, np.abs(v - sv))) * 0.85, pal["trim"]["lit"])

    # 8. Detailed Leather Duty Belt with Keepers, Radio Faceplate, and Stitched Duty Pouch
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    lt_pal = pal["leather"]
    sub[..., :3] = lt_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.13, np.minimum(v, 1.0 - v))) * 0.75, lt_pal["ink"])
    for sv in (0.18, 0.82):
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - sv))) * 0.35, lt_pal["lit"])
    for ku in (0.20, 0.38, 0.62, 0.80):
        km = 1.0 - smoothstep(0.014, 0.020, np.abs(u - ku))
        blend_rgb(sub, km * 0.75, lt_pal["shd"])
        ke = 1.0 - smoothstep(0.003, 0.007, np.abs(np.abs(u - ku) - 0.017))
        blend_rgb(sub, ke * 0.85, lt_pal["ink"])
        ks = np.sqrt(((u - ku) / 0.009) ** 2 + ((v - 0.50) / 0.14) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.65, 1.05, ks), hw_pal["mid"])

    sub, u, v = zone_slice(SUBZONE_BELT_RADIO)
    sub[..., :3] = (0.14, 0.15, 0.19)
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.55, (0.08, 0.09, 0.12))
    d_bez = _sd_box(u, v, 0.50, 0.64, 0.34, 0.24)
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(d_bez))) * 0.75, (0.30, 0.34, 0.42))
    for sv in (0.48, 0.56, 0.64, 0.72, 0.80):
        dg = _sd_segment(u, v, 0.24, sv, 0.76, sv)
        blend_rgb(sub, 1.0 - smoothstep(0.014, 0.026, dg), (0.42, 0.46, 0.54))
    d_led = np.sqrt(((u - 0.26) / 0.055) ** 2 + ((v - 0.89) / 0.045) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, d_led), (0.88, 0.34, 0.28))
    d_ptt = _sd_box(u, v, 0.50, 0.24, 0.22, 0.09)
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.015, d_ptt)) * 0.70, (0.24, 0.27, 0.33))

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    sub[..., :3] = lt_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.54, 0.92, v) * 0.38, lt_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.45, lt_pal["shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, np.abs(v - 0.54))) * 0.88, lt_pal["ink"])
    d_sn = np.sqrt(((u - 0.50) / 0.072) ** 2 + ((v - 0.65) / 0.072) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, d_sn), lt_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.50, 0.82, d_sn), hw_pal["lit"])

    # 9. Crisp Peaked Cap twin side metallic cord buttons
    if spec.hat == "Peaked":
        sub, u, v = zone_slice(ZONE_HAT_CROWN)
        out_m = 1.0 - smoothstep(0.825, 0.840, v)
        for bu in (0.24, 0.76):
            d_cb = np.sqrt(((u - bu) / 0.016) ** 2 + ((v - 0.10) / 0.022) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.75, 1.10, d_cb)) * out_m, hw_pal["lit"])


# -----------------------------------------------------------------------------
# Security Role-Specific 3D Geometry Hook
# -----------------------------------------------------------------------------

def _remove_outfit_objects(outfit_col: bpy.types.Collection, suffixes: tuple[str, ...]) -> None:
    to_remove = [
        o for o in list(outfit_col.objects)
        if any(o.name.endswith(sfx) for sfx in suffixes)
    ]
    for o in to_remove:
        mesh_data = o.data if o.type == "MESH" else None
        outfit_col.objects.unlink(o)
        bpy.data.objects.remove(o, do_unlink=True)
        if mesh_data is not None and mesh_data.users == 0:
            bpy.data.meshes.remove(mesh_data)


def _add_radio_top_knob(
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
    s: float,
) -> None:
    """Seat a crisp 3D channel-selector knob directly on top of staff_common's Radio_L mesh."""
    radio_obj = next((o for o in outfit_col.objects if o.name.endswith("_Radio_L")), None)
    if radio_obj is None or not radio_obj.data.vertices:
        return
    xs = [v.co.x for v in radio_obj.data.vertices]
    ys = [v.co.y for v in radio_obj.data.vertices]
    zs = [v.co.z for v in radio_obj.data.vertices]
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    top_z = max(zs)
    # Offset slightly toward front-inner corner away from whip antenna
    knob_base = Vector((cx - 0.005 * s, cy - 0.004 * s, top_z - 0.001 * s))
    build_tube_along_spine(
        f"{stem}_RadioKnob",
        [knob_base, knob_base + Vector((0.0, 0.0, 0.011 * s))],
        [0.0048 * s, 0.0040 * s],
        SUBZONE_BELT_RADIO, outfit_col, mat, bone_names,
        lambda _co: {"Hips": 1.0}, nu=8, taper_val=0.25,
    )


def _reposition_shirt_chest_badge(
    top_obj: bpy.types.Object,
    body,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    stem: str,
) -> None:
    """Seat Security shield badge cleanly ABOVE the left chest pocket on Shirt cut (zero pocket overlap!)."""
    _remove_outfit_objects(outfit_col, ("_ChestBadge",))
    s = body.s
    z_mid = body.sh_z - 0.058 * s
    bw = 0.022 * s
    bh = 0.025 * s
    x_c = 0.068 * s
    yf, yb, rx = body.torso_draped(z_mid, ease_x=0.009 * s, ease_front=0.012 * s, ease_back=0.009 * s, waist_fill=0.08)
    rings = []
    vs = []
    for iv in range(4):
        fv = iv / 3.0
        z_p = z_mid - bh * 0.5 + bh * fv
        w_scale = (0.55 + 0.45 * math.sin(fv * math.pi * 0.7 + 0.3)) if fv < 0.45 else 1.0
        raw = []
        for iu in range(4):
            fu = iu / 3.0
            xp = x_c + (fu - 0.5) * bw * w_scale
            az = math.asin(_clamp01(abs(xp) / max(0.05, rx))) * (1.0 if xp >= 0 else -1.0)
            _, y_s = body.eval_torso_xy(az, yf, yb, rx)
            raw.append(Vector((xp, y_s - 0.005 * s, z_p)))
        rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0040 * s, prefer_front=True))
        vs.append(fv)
    badge = build_loft_mesh(
        f"{stem}_ChestBadge", rings, SUBZONE_BADGE_SHIELD,
        outfit_col, mat, bone_names, lambda _co: {"Chest": 1.0},
        closed_u=False, taper_val=0.22, v_coords=vs,
    )
    transfer_weights_from_mesh(badge, top_obj, bone_names)


def _add_right_sleeve_badge(
    arm: bpy.types.Object,
    top_obj: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    is_male: bool,
) -> None:
    """Add symmetrical Right-sleeve Security shield patch matching `SleeveBadge_L`."""
    s = bone_pos(arm, "Head").z / 1.3723
    p_sh = bone_pos(arm, "RightArm")
    p_el = bone_pos(arm, "RightForearm")
    tang = (p_el - p_sh).normalized()
    out_ax = (Vector((-1.0, 0.0, 0.0)) - tang * (-tang.x)).normalized()
    fwd_ax = tang.cross(out_ax).normalized()
    if fwd_ax.y > 0.0:
        fwd_ax = -fwd_ax

    k_m = (1.06 if is_male else 1.00) * (1.04 if spec.is_blazer else 0.98)
    rad = 0.046 * s * k_m
    sb_rings = []
    for frac in (0.24, 0.30, 0.36):
        pt = p_sh.lerp(p_el, frac)
        raw = []
        for iu in range(6):
            a = math.radians(-28.0 + 56.0 * (iu / 5.0))
            raw.append(pt + out_ax * (math.cos(a) * rad) + fwd_ax * (math.sin(a) * rad))
        sb_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0030 * s))
    sb_r = build_loft_mesh(
        f"{stem}_SleeveBadge_R", sb_rings, SUBZONE_BADGE_SHIELD, outfit_col, mat,
        bone_names, lambda _co: {"RightArm": 1.0}, closed_u=False, taper_val=0.22,
    )
    transfer_weights_from_mesh(sb_r, top_obj, bone_names)


def _tuck_rolled_cuff_arm_skin(
    arm: bpy.types.Object,
    base_skin_obj: bpy.types.Object,
    s: float,
    is_male: bool,
) -> None:
    """Smoothly tuck unbroken BaseSkin upper-arm verts strictly inside rolled sleeve cuffs (zero cuff poke!)."""
    vg_names = {vg.index: vg.name for vg in base_skin_obj.vertex_groups}
    max_r = (0.031 if is_male else 0.027) * s
    mesh = base_skin_obj.data

    arm_data: dict[str, tuple[Vector, Vector, float]] = {}
    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        z_cuff = p_sh.lerp(p_el, 0.86).z
        arm_data[side] = (p_sh, (p_el - p_sh).normalized(), z_cuff)

    changed = False
    for v in mesh.vertices:
        if not v.groups:
            continue
        dom = vg_names.get(max(v.groups, key=lambda g: g.weight).group, "")
        if dom in ("LeftArm", "LeftForearm"):
            side = "Left"
        elif dom in ("RightArm", "RightForearm"):
            side = "Right"
        else:
            continue
        p_sh, d_arm, z_cuff = arm_data[side]
        if v.co.z <= z_cuff - 0.018 * s:
            continue
        t_in = _sstep(z_cuff - 0.018 * s, z_cuff + 0.006 * s, v.co.z)
        proj = p_sh + d_arm * (v.co - p_sh).dot(d_arm)
        rad_vec = v.co - proj
        r = rad_vec.length
        if r > max_r:
            target_r = r * (1.0 - t_in) + max_r * t_in
            v.co = proj + rad_vec * (target_r / r)
            changed = True
    if changed:
        mesh.update()


def security_mesh_hook(
    arm: bpy.types.Object,
    body,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    body_key: str,
    is_male: bool,
    top_obj: bpy.types.Object,
    bottoms_obj: bpy.types.Object,
    base_skin_obj: bpy.types.Object,
    z_hem: float,
) -> None:
    """Apply Security 3D refinements while preserving staff_common's BaseSkin, DutyBelt/Buckle & Hats."""
    # 0. On rolled short sleeves, keep unbroken BaseSkin upper-arm verts strictly inside cuff lip
    if spec.has_rolled_sleeves:
        _tuck_rolled_cuff_arm_skin(arm, base_skin_obj, body.s, is_male)

    # 1. Add crisp top channel knob to staff_common's analytical Left-hip Radio_L
    _add_radio_top_knob(outfit_col, mat, bone_names, stem, body.s)

    # 2. Seat Shirt chest shield cleanly above left breast pocket (zero pocket flap overlap)
    if spec.cut == "Shirt":
        _reposition_shirt_chest_badge(top_obj, body, outfit_col, mat, bone_names, stem)

    # 3. Symmetrical Right upper-sleeve Security shield patch (Armband stays Left-only)
    _add_right_sleeve_badge(
        arm, top_obj, outfit_col, mat, bone_names, spec, stem, is_male
    )


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Build Blender 5.3 Security staff uniforms (12 cities x 2 bodies).")
    p.add_argument("--cities", default=None, help="Comma-separated city subset (default: all 12 cities).")
    p.add_argument("--bodies", default="woman,man", help="Comma-separated adult bodies (default: woman,man).")
    p.add_argument("--no-audit", action="store_true", help="Skip audit_staff_blend (not recommended).")
    return p.parse_args(argv)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parse_args(argv)
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] if args.cities else list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] if args.bodies else list(ADULT_BODIES)

    results: list[dict[str, Any]] = []
    for city in cities:
        for body_key in bodies:
            last_err: Exception | None = None
            for attempt in range(4):
                try:
                    results.append(
                        build_staff_uniform(
                            city=city,
                            role="security",
                            body_key=body_key,
                            custom_atlas_hook=security_atlas_hook,
                            custom_mesh_hook=security_mesh_hook,
                            run_audit=not args.no_audit,
                        )
                    )
                    last_err = None
                    break
                except RuntimeError as exc:
                    last_err = exc
                    if "Could not write image" not in str(exc) or attempt == 3:
                        raise
                    time.sleep(0.6 * (attempt + 1))
            if last_err is not None:
                raise last_err
    summary = {
        "ok": True,
        "role": "security",
        "count": len(results),
        "built": results,
    }
    print("METRO_BLENDER_JSON:" + json.dumps(summary))


if __name__ == "__main__":
    main()
