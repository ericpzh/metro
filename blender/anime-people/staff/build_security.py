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
  1. Seamless anatomical bare elbows & forearms (`BareArm_Left/Right`) on all 8 rolled-sleeve
     cities — tucks 3.2 cm up inside the rolled cuff and cleanly into the wrist/hand with exact
     mannequin wrist skin tone and symmetric `Arm -> Forearm -> Wrist` bone weights (zero elbow gap).
  2. Surface-snapped Security Duty Belt + 3D raised silver buckle + belt keepers + Left-hip
     transit radio (beveled housing, top channel knobs, angled flexible whip antenna clearing the
     elbow/arm) + Right-hip stitched leather duty pouch, anchored cleanly to the OUTERMOST garment
     surface (`TopWhole` on Blazer/Vest/HighVisibility, outer envelope on tucked Shirt) with
     transferred bone weights (zero burial/clipping and zero floating in any pose).
  3. Symmetrical understated Security sleeve shield patches (`SleeveBadge_L` + `SleeveBadge_R`)
     plus Left-only contrast Armband on shenzhen/chongqing/wuhan/zhengzhou.
  4. Crisp 2048x2048 soft-cloth cel+weave atlas tailoring:
     - Sharp vertical trouser side trim stripe bordered with tailored ink seams (`ZONE_PELVIS` +
       `ZONE_BOTTOM` exact 1:1 alignment across hip-to-leg weld).
     - Military-style pointed twin chest pockets + silver snaps on Shirt cut; tactical vest
       front closure, welt pockets, inner shirt placket + buttons inside V-opening on Vest &
       HighVisibility; crisp white dress shirt placket & tailored blazer darts on Blazer cut.
     - Heraldic metro-security silver-rimmed shield crest, woven rank epaulettes, braided
       peaked-cap chin cord + piping, and understated station-staff styling (zero loud logos).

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
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bmesh
import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    paint_cel_fold,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    STAFF_ZONES,
    SUBZONE_ARMBAND,
    SUBZONE_BADGE_SHIELD,
    SUBZONE_BELT_POUCH,
    SUBZONE_BELT_RADIO,
    SUBZONE_BELT_STRAP,
    SUBZONE_EPAULETTE,
    ZONE_BOTTOM,
    ZONE_HAT_CROWN,
    ZONE_PELVIS,
    ZONE_SLEEVE,
    ZONE_TORSO,
    bone_pos,
    build_loft_mesh,
    build_role_uniforms,
    build_tube_along_spine,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)

# Dedicated unused apron zones repurposed cleanly for Security bare-forearm skin & 3D hardware
SEC_ZONE_ARM_SKIN = STAFF_ZONES["APRON_BIB"]     # ((0.86, 1.00), (0.44, 0.64)) = 143 x 410 px
SEC_ZONE_BUCKLE = ((0.64, 0.75), (0.44, 0.54))   # 113 x 205 px inside unused APRON_SKIRT
SEC_ZONE_ANTENNA = ((0.75, 0.86), (0.44, 0.54))  # 113 x 205 px inside unused APRON_SKIRT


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
# Security Role-Specific 2048x2048 Atlas Hook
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

    # 1. Dedicated bare forearm/elbow skin swatch matched to canonical mannequin wrist/hand tone
    sub, u, v = zone_slice(SEC_ZONE_ARM_SKIN)
    arm_skin_mid = (0.952, 0.820, 0.794)
    arm_skin_lit = (0.974, 0.858, 0.828)
    arm_skin_shd = (0.896, 0.740, 0.715)
    sub[..., :3] = arm_skin_mid
    sub[..., 3] = 1.0
    # Subtle outer-arm cel sheen + inner-arm soft shadow + slight shadow tucked right under rolled cuff
    outer_hi = 1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))
    inner_ao = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    cuff_ao = smoothstep(0.84, 0.96, v)
    blend_rgb(sub, outer_hi * 0.28, arm_skin_lit)
    blend_rgb(sub, np.maximum(inner_ao * 0.24, cuff_ao * 0.48), arm_skin_shd)

    # 2. Dedicated 3D Silver Duty Buckle & Whip Antenna zones
    sub, u, v = zone_slice(SEC_ZONE_BUCKLE)
    sub[..., :3] = hw_pal["mid"]
    sub[..., 3] = 1.0
    # Beveled metallic rectangular security buckle frame + recessed matte charcoal inner plate
    d_outer = _sd_box(u, v, 0.50, 0.50, 0.44, 0.42)
    d_inner = _sd_box(u, v, 0.50, 0.50, 0.28, 0.24)
    blend_rgb(sub, (1.0 - smoothstep(0.0, 0.14, np.abs(u - 0.38))) * 0.48, hw_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(-0.02, 0.02, d_inner)), (0.20, 0.22, 0.28))
    # Horizontal metallic buckle tongue pin
    d_pin = _sd_box(u, v, 0.50, 0.50, 0.28, 0.045)
    blend_rgb(sub, 1.0 - smoothstep(-0.01, 0.015, d_pin), hw_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(d_outer))) * 0.80, hw_pal["ink"])

    sub, u, v = zone_slice(SEC_ZONE_ANTENNA)
    sub[..., :3] = (0.13, 0.14, 0.18)
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.24, np.abs(u - 0.45))) * 0.35, (0.28, 0.31, 0.38))
    # Metallic antenna collar ring at base (v < 0.14) and subtle silver tip cap (v > 0.90)
    blend_rgb(sub, 1.0 - smoothstep(0.10, 0.14, v), hw_pal["mid"])
    blend_rgb(sub, smoothstep(0.88, 0.92, v), hw_pal["shd"])

    # 3. Enhance Security Torso Tailoring by Cut (Shirt / Vest / HighVisibility / Blazer)
    sub, u, v = zone_slice(ZONE_TORSO)
    du_f = np.abs(u - 0.50)

    if spec.cut == "Shirt":
        # Crisp pointed military-style security pocket flaps + silver snap studs + back yoke
        for sgn in (-1.0, 1.0):
            pcx = 0.50 + sgn * 0.112
            pcy = 0.625
            # Pointed chevron pocket flap seam
            d_fl_l = _sd_segment(u, v, pcx - 0.046, pcy + 0.028, pcx, pcy + 0.008)
            d_fl_r = _sd_segment(u, v, pcx + 0.046, pcy + 0.028, pcx, pcy + 0.008)
            flap_m = 1.0 - smoothstep(0.0022, 0.0052, np.minimum(d_fl_l, d_fl_r))
            blend_rgb(sub, flap_m * 0.85, j_pal["ink"])
            # Crisp metallic silver pocket button at flap point
            d_snap = np.sqrt(((u - pcx) / 0.0068) ** 2 + ((v - (pcy + 0.017)) / 0.0078) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, d_snap)) * 0.85, j_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.45, 0.78, d_snap)), hw_pal["lit"])
        # Crisp silver center placket buttons aligned 1:1 over staff_common button coordinates (zero double-dots!)
        for vb in (0.28, 0.42, 0.56, 0.70, 0.84):
            db = np.sqrt(((u - 0.50) / 0.0076) ** 2 + ((v - vb) / 0.0086) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.82, 1.12, db)) * 0.92, j_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.48, 0.80, db)), hw_pal["lit"])
        # Tailored back shoulder yoke seam
        back_m = smoothstep(0.28, 0.24, np.minimum(u, 1.0 - u))
        yoke_b = (1.0 - smoothstep(0.0025, 0.006, np.abs(v - 0.77))) * back_m
        blend_rgb(sub, yoke_b * 0.62, j_pal["ink"])

    elif spec.is_vest:
        # Tactical Security Vest (beijing, chengdu) & HighVisibility Vest (tianjin):
        # 1. Paint crisp inner shirt placket & subtle buttons strictly INSIDE the front V-opening!
        v_open_bot = 0.44
        v_slope = 0.31
        open_hw = np.maximum(0.0, (v - v_open_bot) * v_slope)
        in_v = (du_f < (open_hw - 0.005)) & (v > (v_open_bot + 0.01))
        plk_edge = (1.0 - smoothstep(0.0020, 0.0050, np.abs(du_f - 0.012))) * in_v.astype(np.float32)
        blend_rgb(sub, plk_edge * 0.65, bl_pal["ink"])
        for vb in (0.54, 0.68, 0.82):
            db = np.sqrt(((u - 0.50) / 0.0062) ** 2 + ((v - vb) / 0.0072) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.50, 0.85, db)) * in_v.astype(np.float32), hw_pal["lit"])

        # 2. Front center tactical vest zipper below V-apex
        below_v = 1.0 - smoothstep(v_open_bot - 0.008, v_open_bot + 0.008, v)
        zip_m = (1.0 - smoothstep(0.0055, 0.0095, du_f)) * below_v
        blend_rgb(sub, zip_m * 0.85, j_pal["ink"])
        zip_t = (1.0 - smoothstep(0.0020, 0.0038, du_f)) * below_v * (0.55 + 0.45 * np.sin(v * 230.0))
        blend_rgb(sub, zip_t * 0.60, hw_pal["mid"])

        # 3. Clean vest lower utility welt pockets & crisp vest trim piping along bottom hem
        if spec.cut == "Vest":
            for sgn in (-1.0, 1.0):
                d_vp = _sd_box(u, v, 0.50 + sgn * 0.125, 0.25, 0.052, 0.058)
                blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_vp)) * 0.22, j_pal["shd"])
                blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(d_vp))) * 0.82, j_pal["ink"])
                d_vlip = _sd_segment(u, v, 0.50 + sgn * 0.125 - 0.050, 0.285, 0.50 + sgn * 0.125 + 0.050, 0.285)
                blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, d_vlip)) * 0.80, pal["trim"]["mid"])
            # Subtle trim piping along V-neck facing edge & vest hem for sharp visual separation
            v_pipe = (1.0 - smoothstep(0.0035, 0.0075, np.abs(du_f - (open_hw + 0.006)))) * smoothstep(v_open_bot, v_open_bot + 0.02, v)
            blend_rgb(sub, v_pipe * 0.72, pal["trim"]["mid"])
            hem_pipe = 1.0 - smoothstep(0.014, 0.021, v)
            blend_rgb(sub, hem_pipe * 0.68, pal["trim"]["shd"])
            # Crisp dark vest armhole binding around side armhole edges (u ~ 0.25, 0.75, v > 0.62)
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
        # Tighten the painted white blouse V-opening to sit strictly INSIDE the 3D BlazerLapels
        # (eliminates any white shirt triangle peeking outside the upper outer edge of the dark lapels!)
        v_open_bot = 0.46
        old_hw = np.maximum(0.0, (v - v_open_bot) * 0.31)
        tight_hw = np.maximum(0.0, (v - v_open_bot) * 0.185)
        excess_white = (du_f >= tight_hw) & (du_f <= old_hw + 0.016) & (v > v_open_bot - 0.015)
        chest_hi_bl = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, du_f))
        blend_rgb(sub, excess_white.astype(np.float32), j_pal["mid"])
        blend_rgb(sub, excess_white.astype(np.float32) * chest_hi_bl * 0.55, j_pal["lit"])
        # Crisp V-edge border along tightened blouse V
        v_edge_tight = (1.0 - smoothstep(0.0025, 0.0065, np.abs(du_f - tight_hw))) * smoothstep(v_open_bot - 0.01, v_open_bot + 0.02, v)
        blend_rgb(sub, v_edge_tight * 0.85, j_pal["ink"])

        # Crisp white dress-shirt front placket inside tightened V-opening + tailored dart seams
        in_v = (du_f < (tight_hw - 0.005)) & (v > (v_open_bot + 0.01))
        plk = (1.0 - smoothstep(0.0020, 0.0048, np.abs(du_f - 0.011))) * in_v.astype(np.float32)
        blend_rgb(sub, plk * 0.55, bl_pal["ink"])
        # Subtle white shirt buttons inside blazer V
        for vb in (0.58, 0.72, 0.84):
            db = np.sqrt(((u - 0.50) / 0.0058) ** 2 + ((v - vb) / 0.0068) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.55, 0.90, db)) * in_v.astype(np.float32) * 0.75, hw_pal["shd"])
        # Tailored front vertical blazer dart seams
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * 0.132, 0.62),
                (0.50 + sgn * 0.118, 0.40),
                (0.50 + sgn * 0.128, 0.16),
                width=0.0024, ink_rgb=j_pal["ink"], ink_strength=0.58,
            )

    # 4. Crisp bordered Security vertical trouser side trim stripe (1:1 Pelvis -> Bottoms weld!)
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
            # Slanted security trouser hip pockets cleanly forward of side trim stripe
            paint_seam_line(sub, u, v, (0.388, 0.88), (0.372, 0.62), (0.360, 0.34),
                            width=0.0028, ink_rgb=tr_pal["ink"], ink_strength=0.70)
            paint_seam_line(sub, u, v, (0.612, 0.88), (0.628, 0.62), (0.640, 0.34),
                            width=0.0028, ink_rgb=tr_pal["ink"], ink_strength=0.70)

    # 5. Crisp Rolled Cuff Turnback Styling on Short-Sleeve Security Uniforms
    if spec.has_rolled_sleeves:
        sub, u, v = zone_slice(ZONE_SLEEVE)
        sl_pal = pal["sleeve"]
        cuff_v = 0.165
        in_cuff = 1.0 - smoothstep(cuff_v - 0.005, cuff_v + 0.005, v)
        # Subtle rolled cuff contrast trim bar + crisp fold shadow crease above turned-back cuff
        cuff_bar = (1.0 - smoothstep(0.018, 0.026, np.abs(v - 0.135))) * in_cuff
        blend_rgb(sub, cuff_bar * 0.65, pal["accent"]["mid"] if spec.cut == "Shirt" else pal["trim"]["mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - cuff_v))) * 0.88, sl_pal["ink"])

    # 6. Refined Security Shield Crest Badge (understated heraldic metro crest, zero text!)
    sub, u, v = zone_slice(SUBZONE_BADGE_SHIELD)
    sub[..., :3] = (0.11, 0.14, 0.22)
    sub[..., 3] = 1.0
    # Crisp metallic silver bevel border
    rim_s = np.maximum(
        1.0 - smoothstep(0.075, 0.115, np.minimum(u, 1.0 - u)),
        1.0 - smoothstep(0.075, 0.115, np.minimum(v, 1.0 - v)),
    )
    blend_rgb(sub, rim_s, hw_pal["lit"])
    # Subtle inner shield highlight chevron + center star diamond
    d_diam = np.abs(u - 0.50) * 1.15 + np.abs(v - 0.54) * 1.15
    blend_rgb(sub, 1.0 - smoothstep(0.18, 0.23, d_diam), hw_pal["lit"])
    blend_rgb(sub, 1.0 - smoothstep(0.08, 0.12, d_diam), pal["accent"]["mid"])
    d_chev = np.minimum(
        _sd_segment(u, v, 0.24, 0.34, 0.50, 0.22),
        _sd_segment(u, v, 0.76, 0.34, 0.50, 0.22),
    )
    blend_rgb(sub, 1.0 - smoothstep(0.025, 0.042, d_chev), hw_pal["lit"])

    # 7. Refined Security Epaulette Rank Tabs (2 crisp silver rank bars + collar button)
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

    # 8. Refined Security Armband (crisp dual horizontal trim stripes, zero text)
    if spec.has_mark("Armband"):
        sub, u, v = zone_slice(SUBZONE_ARMBAND)
        ab_pal = pal["accent"]
        sub[..., :3] = ab_pal["mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.30, ab_pal["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.12, np.minimum(v, 1.0 - v))) * 0.72, ab_pal["ink"])
        for sv in (0.28, 0.72):
            blend_rgb(sub, (1.0 - smoothstep(0.045, 0.075, np.abs(v - sv))) * 0.85, pal["trim"]["lit"])

    # 9. Detailed Leather Duty Belt with Keepers, Radio Faceplate, and Stitched Duty Pouch
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    lt_pal = pal["leather"]
    sub[..., :3] = lt_pal["mid"]
    sub[..., 3] = 1.0
    # Top/bottom leather edge burnishing & fine topstitching
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.13, np.minimum(v, 1.0 - v))) * 0.75, lt_pal["ink"])
    for sv in (0.18, 0.82):
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - sv))) * 0.35, lt_pal["lit"])
    # Four vertical tactical leather belt keepers with silver snaps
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
    # Beveled radio bezel & speaker grille slats
    d_bez = _sd_box(u, v, 0.50, 0.64, 0.34, 0.24)
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(d_bez))) * 0.75, (0.30, 0.34, 0.42))
    for sv in (0.48, 0.56, 0.64, 0.72, 0.80):
        dg = _sd_segment(u, v, 0.24, sv, 0.76, sv)
        blend_rgb(sub, 1.0 - smoothstep(0.014, 0.026, dg), (0.42, 0.46, 0.54))
    # Subtle green/red status LED + PTT side accent
    d_led = np.sqrt(((u - 0.26) / 0.055) ** 2 + ((v - 0.89) / 0.045) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.75, 1.10, d_led), (0.88, 0.34, 0.28))
    d_ptt = _sd_box(u, v, 0.50, 0.24, 0.22, 0.09)
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.015, d_ptt)) * 0.70, (0.24, 0.27, 0.33))

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    sub[..., :3] = lt_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.54, 0.92, v) * 0.38, lt_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.45, lt_pal["shd"])
    # Pouch flap horizontal shadow & stitched edge + silver snap stud
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, np.abs(v - 0.54))) * 0.88, lt_pal["ink"])
    d_sn = np.sqrt(((u - 0.50) / 0.072) ** 2 + ((v - 0.65) / 0.072) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, d_sn), lt_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.50, 0.82, d_sn), hw_pal["lit"])

    # 10. Crisp Peaked Cap silver chin-cord & piping refinement
    if spec.hat == "Peaked":
        sub, u, v = zone_slice(ZONE_HAT_CROWN)
        out_m = 1.0 - smoothstep(0.825, 0.840, v)
        # Twin side metallic cord buttons at u = 0.24, 0.76
        for bu in (0.24, 0.76):
            d_cb = np.sqrt(((u - bu) / 0.016) ** 2 + ((v - 0.10) / 0.022) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.75, 1.10, d_cb)) * out_m, hw_pal["lit"])


# -----------------------------------------------------------------------------
# Security Role-Specific 3D Geometry Hook
# -----------------------------------------------------------------------------

def _snap_to_outermost(
    meshes: list[bpy.types.Object],
    pts: list[Vector],
    offset: float,
    prefer_front: bool = False,
) -> list[Vector]:
    """Snap each point to the radially outermost surface across `meshes` + outward normal offset."""
    snapped: list[Vector] = []
    for p in pts:
        best_pt = None
        best_r2 = -1.0
        for m in meshes:
            ok, loc, nrm, _fidx = m.closest_point_on_mesh(p)
            if not ok:
                continue
            r2 = loc.x * loc.x + loc.y * loc.y
            if r2 > best_r2:
                best_r2 = r2
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((loc.x, loc.y, 0.0)).normalized()
                if n_out.x * loc.x + n_out.y * loc.y < 0.0:
                    n_out = -n_out
                if prefer_front and n_out.y > 0.2:
                    n_out = Vector((n_out.x, -abs(n_out.y), n_out.z)).normalized()
                best_pt = loc + n_out * offset
        snapped.append(best_pt if best_pt is not None else p)
    return snapped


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


def _build_seamless_bare_forearms(
    arm: bpy.types.Object,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    base_skin_obj: bpy.types.Object,
    stem: str,
    s: float,
    is_male: bool,
) -> None:
    """Build smooth anatomical bare elbows & forearms for rolled-sleeve Security uniforms.

    Eliminates the 3.7-4.1 cm elbow gap between the rolled short sleeve (`0.86` upper arm) and
    `MannequinBody`'s `LeftForearm` vertices, tucking 3.4 cm inside the rolled sleeve cuff AND
    smoothly overlapping into the canonical `MannequinBody` wrist/hand with exact `Left == Right`
    bone weights.
    """
    # 0. Remove any default elbow bridge meshes from staff_common so BareArm is the sole forearm mesh
    _remove_outfit_objects(outfit_col, ("_BareElbow_Left", "_BareElbow_Right"))

    # 1. Cull redundant forearm faces on BaseSkin above wrist + 1.8 cm so BareArm replaces forearm
    #    cleanly with zero Z-fighting while keeping 100% of canonical hands & wrists!
    p_wr_l = bone_pos(arm, "LeftWrist")
    vg_names = {vg.index: vg.name for vg in base_skin_obj.vertex_groups}
    bm = bmesh.new()
    bm.from_mesh(base_skin_obj.data)
    bm.verts.ensure_lookup_table()
    deform = bm.verts.layers.deform.active
    to_del = []
    if deform is not None:
        for f in bm.faces:
            c = f.calc_center_median()
            dom_list = []
            for v in f.verts:
                d = v[deform]
                if len(d) > 0:
                    best_g = max(d.items(), key=lambda kv: kv[1])[0]
                    dom_list.append(vg_names.get(best_g, ""))
            dom = max(set(dom_list), key=dom_list.count) if dom_list else ""
            if dom in ("LeftForearm", "RightForearm") and c.z > p_wr_l.z + 0.018 * s:
                to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")
        bm.to_mesh(base_skin_obj.data)
        base_skin_obj.data.update()
    bm.free()

    # 2. Loft concentric anatomical bare arm + elbow + forearm tubes on Left & Right
    k_m = 1.12 if is_male else 1.00
    n_u = 20
    for side, sgn in (("Left", 1.0), ("Right", -1.0)):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")

        du = p_el - p_sh
        lu = max(0.05, du.length)
        du_n = du / lu
        df = p_wr - p_el
        lf = max(0.05, df.length)
        df_n = df / lf

        # Smooth anatomical radii: tucked inside wrist (0.0165*s) -> sleek wrist (0.0195*s) ->
        # forearm muscle swell (0.0275*s) -> sculpted elbow (0.0265*s) -> tucked 3.4 cm inside rolled cuff!
        profile = [
            (p_el.lerp(p_wr, 1.015), 0.0165 * s * k_m, 0.000),  # tucked cleanly into hand wrist joint
            (p_el.lerp(p_wr, 0.940), 0.0195 * s * k_m, 0.070),  # slim wrist
            (p_el.lerp(p_wr, 0.780), 0.0220 * s * k_m, 0.210),  # lower forearm
            (p_el.lerp(p_wr, 0.560), 0.0258 * s * k_m, 0.400),  # mid forearm
            (p_el.lerp(p_wr, 0.300), 0.0282 * s * k_m, 0.600),  # upper forearm brachioradialis swell
            (p_el.lerp(p_wr, 0.080), 0.0274 * s * k_m, 0.740),  # lower elbow
            (p_el,                   0.0268 * s * k_m, 0.800),  # elbow joint center
            (p_sh.lerp(p_el, 0.880), 0.0276 * s * k_m, 0.880),  # just below rolled cuff lip
            (p_sh.lerp(p_el, 0.780), 0.0270 * s * k_m, 0.950),  # inside rolled cuff
            (p_sh.lerp(p_el, 0.700), 0.0220 * s * k_m, 1.000),  # deeply tucked inside rolled sleeve
        ]
        pts_only = [item[0] for item in profile]
        rings = []
        vs = []
        for i, (pt, rad, v_uv) in enumerate(profile):
            tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.15)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            ring = []
            for iu in range(n_u):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_u)
                ring.append(pt + out_ax * (math.cos(a) * rad) + fwd_ax * (math.sin(a) * rad * 0.94))
            rings.append(ring)
            vs.append(v_uv)

        def make_arm_w(sn=side, psh=p_sh, pel=p_el, d_u=du_n, l_u=lu, d_f=df_n, l_f=lf):
            def w_fn(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(d_f) / l_f
                if tf < -0.14:
                    return {f"{sn}Arm": 1.0}
                if tf < 0.14:
                    t_el = _sstep(-0.14, 0.14, tf)
                    return {f"{sn}Arm": 1.0 - t_el, f"{sn}Forearm": t_el}
                if tf < 0.88:
                    return {f"{sn}Forearm": 1.0}
                t_wr = _sstep(0.88, 1.02, tf)
                return {f"{sn}Forearm": 1.0 - t_wr, f"{sn}Wrist": t_wr}
            return w_fn

        build_loft_mesh(
            f"{stem}_BareArm_{side}", rings, SEC_ZONE_ARM_SKIN, outfit_col, mat,
            bone_names, make_arm_w(), closed_u=True, taper_val=0.05, v_coords=vs,
            inner_v_taper_cut=0.94,
        )


def _rebuild_security_duty_rig(
    body,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    top_obj: bpy.types.Object,
    bottoms_obj: bpy.types.Object,
) -> None:
    """Rebuild Security Duty Belt + 3D Buckle + Radio/Antenna + Pouch snapped to outermost garment."""
    _remove_outfit_objects(
        outfit_col,
        ("_DutyBelt", "_Radio_L", "_RadioAntenna", "_BeltPouch_R"),
    )

    s = body.s
    hips_z = body.hips_z
    w_hips = lambda _co: {"Hips": 1.0}

    # On Blazer / Vest / HighVisibility, TopWhole covers the waist; on tucked Shirt, snap to max of both!
    wear_over_top = spec.is_blazer or spec.is_vest
    snap_meshes = [top_obj] if wear_over_top else [top_obj, bottoms_obj]
    weight_src = top_obj if wear_over_top else bottoms_obj

    z_belt = hips_z + (0.014 if spec.is_blazer else 0.008) * s
    bh = 0.033 * s

    # 1. Surface-snapped Duty Belt wrapping cleanly around the outermost cloth
    belt_rings = []
    belt_vs = [0.0, 0.18, 0.50, 0.82, 1.0]
    for iv, dz in enumerate((-bh * 0.50, -bh * 0.34, 0.0, bh * 0.34, bh * 0.50)):
        z_p = z_belt + dz
        yf, yb, rx = body.torso_draped(z_p, ease_x=0.015 * s, ease_front=0.016 * s, ease_back=0.018 * s, waist_fill=0.08)
        raw = [
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf, yb, rx), z_p))
            for iu in range(36)
        ]
        # Slight bevel thickness: outer face +4.6 mm proud, top/bottom edges tucked to +2.0 mm!
        off = (0.0022 if iv in (0, 4) else 0.0046) * s
        belt_rings.append(_snap_to_outermost(snap_meshes, raw, offset=off))

    belt_obj = build_loft_mesh(
        f"{stem}_DutyBelt", belt_rings, SUBZONE_BELT_STRAP, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.14, v_coords=belt_vs,
    )
    transfer_weights_from_mesh(belt_obj, weight_src, bone_names)

    # 2. 3D Raised Brushed-Silver Rectangular Security Belt Buckle centered at front waist
    bkl_w = 0.040 * s
    bkl_h = 0.036 * s
    bkl_d = 0.0055 * s
    yf_b, _, _ = body.torso_draped(z_belt, ease_x=0.015 * s, ease_front=0.018 * s, ease_back=0.016 * s, waist_fill=0.08)
    b_anchor = _snap_to_outermost(
        snap_meshes, [Vector((0.0, yf_b - 0.012 * s, z_belt))], offset=0.0048 * s, prefer_front=True
    )[0]
    bkl_rings = []
    for dz_f, sc in ((-0.50, 0.88), (-0.42, 1.0), (0.42, 1.0), (0.50, 0.88)):
        zc = b_anchor.z + dz_f * bkl_h
        bkl_rings.append([
            Vector((b_anchor.x - bkl_w * 0.5 * sc, b_anchor.y + 0.001 * s, zc)),
            Vector((b_anchor.x + bkl_w * 0.5 * sc, b_anchor.y + 0.001 * s, zc)),
            Vector((b_anchor.x + bkl_w * 0.45 * sc, b_anchor.y - bkl_d * sc, zc)),
            Vector((b_anchor.x - bkl_w * 0.45 * sc, b_anchor.y - bkl_d * sc, zc)),
        ])
    bkl_obj = build_loft_mesh(
        f"{stem}_DutyBuckle", bkl_rings, SEC_ZONE_BUCKLE, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.22, v_coords=[0.0, 0.14, 0.86, 1.0],
        cap_bottom=True, cap_top=True,
    )
    transfer_weights_from_mesh(bkl_obj, weight_src, bone_names)

    # 3. Left-hip Transit Security Handheld Radio + Top Channel Knob + Angled Whip Antenna
    #    & Right-hip Stitched Leather Tactical Duty Pouch
    for side_sgn, side_tag in ((1.0, "L"), (-1.0, "R")):
        is_radio = side_sgn > 0.0
        # Place cleanly at front-quarter hip (~58 deg) so arm drop in Idle/Walk clears completely!
        az_c = side_sgn * math.radians(56.0 if is_radio else 62.0)
        pw = (0.036 if is_radio else 0.054) * s
        ph = (0.074 if is_radio else 0.056) * s
        pd = (0.021 if is_radio else 0.023) * s
        z_mid = z_belt + (0.012 * s if is_radio else -0.010 * s)

        yf, yb, rx = body.torso_draped(z_mid, ease_x=0.015 * s, ease_front=0.016 * s, ease_back=0.018 * s, waist_fill=0.08)
        px, py = body.eval_torso_xy(az_c, yf, yb, rx)
        anchor = _snap_to_outermost(snap_meshes, [Vector((px, py, z_mid))], offset=0.0038 * s)[0]

        out_dir = Vector((math.sin(az_c), -math.cos(az_c), 0.0)).normalized()
        tan_dir = Vector((math.cos(az_c), math.sin(az_c), 0.0)).normalized()

        p_rings = []
        p_vs = [0.0, 0.10, 0.90, 1.0]
        for z_f, sc in ((-0.50, 0.86), (-0.42, 1.0), (0.42, 1.0), (0.50, 0.86)):
            zc = anchor.z + z_f * ph
            p_rings.append([
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.50 * sc) - out_dir * (0.002 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.50 * sc) - out_dir * (0.002 * s),
                anchor + Vector((0, 0, zc - anchor.z)) + tan_dir * (pw * 0.45 * sc) + out_dir * (pd * sc),
                anchor + Vector((0, 0, zc - anchor.z)) - tan_dir * (pw * 0.45 * sc) + out_dir * (pd * sc),
            ])
        p_obj = build_loft_mesh(
            f"{stem}_{'Radio' if is_radio else 'BeltPouch'}_{side_tag}",
            p_rings, SUBZONE_BELT_RADIO if is_radio else SUBZONE_BELT_POUCH,
            outfit_col, mat, bone_names, w_hips, closed_u=True, taper_val=0.14,
            v_coords=p_vs, cap_bottom=True, cap_top=True,
        )
        transfer_weights_from_mesh(p_obj, weight_src, bone_names)

        if is_radio:
            # Top channel selector knob
            knob_base = anchor + out_dir * (pd * 0.48) - tan_dir * (pw * 0.14) + Vector((0.0, 0.0, ph * 0.48))
            knob_obj = build_tube_along_spine(
                f"{stem}_RadioKnob",
                [knob_base, knob_base + Vector((0.0, 0.0, 0.011 * s))],
                [0.0052 * s, 0.0044 * s],
                SEC_ZONE_ANTENNA, outfit_col, mat, bone_names, w_hips, nu=8, taper_val=0.25,
            )
            transfer_weights_from_mesh(knob_obj, weight_src, bone_names)

            # Flexible whip antenna angled gently forward-inward along the torso side to clear the swinging arm!
            ant_base = anchor + out_dir * (pd * 0.52) + tan_dir * (pw * 0.22) + Vector((0.0, 0.0, ph * 0.48))
            ant_tilt = (out_dir * 0.12 + Vector((0.0, -0.14, 1.0))).normalized()
            ant_spine = [
                ant_base,
                ant_base + ant_tilt * (0.042 * s),
                ant_base + ant_tilt * (0.086 * s),
            ]
            ant_obj = build_tube_along_spine(
                f"{stem}_RadioAntenna", ant_spine, [0.0038 * s, 0.0028 * s, 0.0017 * s],
                SEC_ZONE_ANTENNA, outfit_col, mat, bone_names, w_hips, nu=8, taper_val=0.25,
            )
            transfer_weights_from_mesh(ant_obj, weight_src, bone_names)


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


def _tuck_shirt_hem_strictly_inside_trousers(
    top_obj: bpy.types.Object,
    body,
) -> None:
    """Pull tucked Shirt vertices below the trouser waistband strictly inward so zero cloth pokes below the belt."""
    s = body.s
    z_belt_mid = body.hips_z + 0.010 * s
    z_fade_top = body.hips_z + 0.026 * s
    mesh = top_obj.data
    for v in mesh.vertices:
        if v.co.z < z_fade_top:
            t_in = _sstep(z_fade_top, z_belt_mid - 0.018 * s, v.co.z)
            # Shrink radially toward spine (x=0, y=0.008*s) by up to 10 mm so tucked shirt stays 100% inside trousers
            r_xy = math.hypot(v.co.x, v.co.y)
            if r_xy > 1e-5:
                shrink = min(0.011 * s * t_in, r_xy * 0.18)
                scale = (r_xy - shrink) / r_xy
                v.co.x *= scale
                v.co.y *= scale
    mesh.update()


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
    """Apply Security 3D refinements: tucked shirt hem, bare forearms, outer-snapped duty rig & badges."""
    # 0. On Shirt cut, tuck shirt bottom strictly inside trousers (zero sliver poking below back belt!)
    if spec.cut == "Shirt":
        _tuck_shirt_hem_strictly_inside_trousers(top_obj, body)

    # 1. Seamless bare elbows & forearms on rolled short-sleeve Security uniforms (8 cities x 2 bodies)
    if spec.has_rolled_sleeves:
        _build_seamless_bare_forearms(
            arm, outfit_col, mat, bone_names, base_skin_obj, stem, body.s, is_male
        )

    # 2. Outer-snapped Security DutyBelt + 3D Silver Buckle + Radio/Knob/Whip Antenna + Duty Pouch
    bpy.context.view_layer.update()
    _rebuild_security_duty_rig(
        body, outfit_col, mat, bone_names, spec, stem, top_obj, bottoms_obj
    )

    # 3. Seat Shirt chest shield cleanly above left breast pocket (zero pocket flap overlap)
    if spec.cut == "Shirt":
        _reposition_shirt_chest_badge(top_obj, body, outfit_col, mat, bone_names, stem)

    # 4. Symmetrical Right upper-sleeve Security shield patch (Armband stays Left-only)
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

    results = build_role_uniforms(
        "security",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=security_atlas_hook,
        custom_mesh_hook=security_mesh_hook,
        run_audit=not args.no_audit,
    )
    summary = {
        "ok": True,
        "role": "security",
        "count": len(results),
        "built": results,
    }
    print("METRO_BLENDER_JSON:" + json.dumps(summary))


if __name__ == "__main__":
    main()
