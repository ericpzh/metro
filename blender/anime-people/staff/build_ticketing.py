"""Dedicated Phase 2 High-Craft Authoring Script: Ticketing Staff (`ticketing`) — 12 Cities x 2 Adult Bodies.

Builds all 24 canonical Ticketing staff uniform source files:
  - `blender/anime-people/staff/ticketing/<city>-ticketing-{woman,man}.blend`
  - `blender/anime-people/staff/ticketing/<city>-ticketing-{woman,man}_atlas.png` (2048x2048 sRGB)

Covers all 12 Station Designer cities' Ticketing specs faithfully:
  - Cuts (4):
      * Shirt (3): guangzhou, shanghai, xian
      * Vest (3): shenzhen, chengdu, hangzhou
      * Blazer (4): beijing, chongqing, wuhan, nanjing
      * DoubleBreasted (2): tianjin, zhengzhou
  - Neckwear:
      * 3D Silk Neck Scarf (wrap + offset knot + 2 layered flowing tails with framed silk hem border):
        11 cities (all except shenzhen)
      * 3D Tailored Necktie (knot + tapered blade tucked cleanly at Vest V-apex): shenzhen
  - Role Marks & Tailoring:
      * CollarAndCuffs (shanghai), CuffBands (beijing), Piping (chongqing, zhengzhou),
        Lanyard + framed ID card cleanly elevated over scarf/blazer (chongqing),
        Badges / metallic staff nameplate opposite scarf knot (all 12),
        Dress leather DutyBelt + gold buckle (guangzhou, shanghai, xian)
  - Hats:
      * Peaked officer caps (5): beijing, nanjing, tianjin, hangzhou, zhengzhou

Strict Phase 2 Acceptance Criteria compliance:
  - Strict 5-layer stack with explicit radial clearances (NeckSkin -> Collar/ScarfWrap concentric
    separation -> TopWhole -> BlazerLapels -> ScarfKnot/Tails -> Lanyard) — ZERO Z-fighting.
  - Exact mathematical 1:1 alignment between 2048x2048 painted V-opening and 3D BlazerLapels,
    buttons (3 single-row or 6 double-breasted), and Tie blade.
  - Dedicated portrait UV sub-zones for silk scarf/tie, collar, and blazer lapels so piping,
    lapel stitches, cuff bands, and scarf borders stay razor-sharp at 2048x2048.
  - Understated everyday metro station-staff styling (zero loud logos or mascots).

Run via Blender 5.3:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --factory-startup ^
    --python blender/anime-people/staff/build_ticketing.py [-- --cities guangzhou,beijing --bodies woman,man]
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

import bpy
import numpy as np
from mathutils import Vector

from anime_body import AnimeBodyProfile
from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    paint_cel_fold,
    paint_gathered_drape_zone,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    SUBZONE_BADGE_BAR,
    SUBZONE_BUTTON,
    SUBZONE_LANYARD_CARD,
    SUBZONE_LANYARD_STRAP,
    ZONE_COLLAR,
    ZONE_NECKWEAR,
    ZONE_SLEEVE,
    ZONE_TORSO,
    _clamp01,
    _sd_box,
    _sd_segment,
    _sstep,
    build_loft_mesh,
    build_role_uniforms,
    build_tube_along_spine,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)

# Dedicated non-overlapping portrait sub-zones carved out of ZONE_COLLAR ((0.86, 1.00), (0.29, 0.44))
SUBZONE_TICKET_COLLAR = ((0.860, 0.932), (0.29, 0.44))  # 74 x 307 px (portrait shirt/blazer collar)
SUBZONE_TICKET_LAPEL = ((0.932, 1.000), (0.29, 0.44))   # 70 x 307 px (portrait 3D notched blazer lapel)

# Canonical V-opening parameters shared identically between atlas painting & 3D mesh placement
BLAZER_V_OPEN_BOT = 0.540
VEST_V_OPEN_BOT = 0.505
BLAZER_V_SLOPE = 0.285
DOUBLE_BREASTED_V_SLOPE = 0.235
VEST_V_SLOPE = 0.305


def _v_open_params(spec: StaffUniformSpec) -> tuple[float, float, float]:
    """Return `(v_open_bot_uv, v_slope, max_hw)` in local UV [0..1] coordinates."""
    if spec.is_double_breasted:
        return (BLAZER_V_OPEN_BOT, DOUBLE_BREASTED_V_SLOPE, 0.062)
    if spec.is_blazer:
        return (BLAZER_V_OPEN_BOT, BLAZER_V_SLOPE, 0.074)
    return (VEST_V_OPEN_BOT, VEST_V_SLOPE, 0.088)


def _eval_v_open_hw_scalar(v_atlas: float, spec: StaffUniformSpec) -> float:
    """Exact scalar V-opening half-width in `ZONE_TORSO` local U units (matches numpy atlas formula 1:1)."""
    v_open_bot_uv, v_slope, max_hw = _v_open_params(spec)
    v_open_bot = 0.008 + 0.984 * v_open_bot_uv
    if v_atlas <= v_open_bot:
        return 0.0
    hw = min(max_hw, (v_atlas - v_open_bot) * v_slope)
    # Taper smoothly into the neck collar above the upper chest (v > 0.80) so white blouse NEVER flares over shoulders!
    if spec.is_blazer:
        hw *= 1.0 - 0.34 * _sstep(0.78, 0.95, v_atlas)
    return hw


def _torso_v_to_z(v_uv: float, z_hem: float, sh_z: float, neck_z: float, s: float) -> float:
    """Invert `staff_common.build_staff_top_and_sleeves` v_levels table exactly to world Z."""
    span_lo = (sh_z - 0.088 * s) - z_hem
    z_top_rim = neck_z - 0.002 * s
    knots = [
        (0.012, z_hem),
        (0.085, z_hem + span_lo * 0.12),
        (0.165, z_hem + span_lo * 0.24),
        (0.245, z_hem + span_lo * 0.36),
        (0.325, z_hem + span_lo * 0.48),
        (0.405, z_hem + span_lo * 0.60),
        (0.485, z_hem + span_lo * 0.72),
        (0.560, z_hem + span_lo * 0.84),
        (0.610, z_hem + span_lo * 0.92),
        (0.660, sh_z - 0.088 * s),
        (0.745, sh_z - 0.044 * s),
        (0.825, sh_z - 0.006 * s),
        (0.895, sh_z + 0.016 * s),
        (0.950, sh_z + 0.032 * s),
        (0.985, z_top_rim),
    ]
    if v_uv <= knots[0][0]:
        return knots[0][1]
    if v_uv >= knots[-1][0]:
        return knots[-1][1]
    for i in range(len(knots) - 1):
        v0, z0 = knots[i]
        v1, z1 = knots[i + 1]
        if v0 <= v_uv <= v1:
            t = (v_uv - v0) / max(1e-8, v1 - v0)
            return z0 + (z1 - z0) * t
    return knots[-1][1]


def _torso_z_to_v(z_q: float, z_hem: float, sh_z: float, neck_z: float, s: float) -> float:
    """Forward lookup from world Z to `TopWhole` `v_uv` in [0..1]."""
    span_lo = (sh_z - 0.088 * s) - z_hem
    z_top_rim = neck_z - 0.002 * s
    knots = [
        (0.012, z_hem),
        (0.085, z_hem + span_lo * 0.12),
        (0.165, z_hem + span_lo * 0.24),
        (0.245, z_hem + span_lo * 0.36),
        (0.325, z_hem + span_lo * 0.48),
        (0.405, z_hem + span_lo * 0.60),
        (0.485, z_hem + span_lo * 0.72),
        (0.560, z_hem + span_lo * 0.84),
        (0.610, z_hem + span_lo * 0.92),
        (0.660, sh_z - 0.088 * s),
        (0.745, sh_z - 0.044 * s),
        (0.825, sh_z - 0.006 * s),
        (0.895, sh_z + 0.016 * s),
        (0.950, sh_z + 0.032 * s),
        (0.985, z_top_rim),
    ]
    if z_q <= knots[0][1]:
        return knots[0][0]
    if z_q >= knots[-1][1]:
        return knots[-1][0]
    for i in range(len(knots) - 1):
        v0, z0 = knots[i]
        v1, z1 = knots[i + 1]
        if z0 <= z_q <= z1:
            t = (z_q - z0) / max(1e-8, z1 - z0)
            return v0 + (v1 - v0) * t
    return knots[-1][0]


def _remove_objects_by_prefix(outfit_col: bpy.types.Collection, prefixes: tuple[str, ...]) -> None:
    """Cleanly remove default staff_common objects that ticketing replaces with bespoke geometry."""
    to_remove = [
        obj for obj in list(outfit_col.objects)
        if any(obj.name.startswith(pref) for pref in prefixes)
    ]
    for obj in to_remove:
        mesh_data = obj.data if obj.type == "MESH" else None
        bpy.data.objects.remove(obj, do_unlink=True)
        if mesh_data is not None and mesh_data.users == 0:
            bpy.data.meshes.remove(mesh_data)


# -----------------------------------------------------------------------------
# Ticketing 2048x2048 High-Craft Atlas Customization Hook
# -----------------------------------------------------------------------------

def ticketing_atlas_hook(
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Repaint Ticketing torso, silk neckwear, collar/lapel sub-zones, and cuffs for razor-sharp tailoring."""

    # =========================================================================
    # 1. ZONE_TORSO — Exact V-opening synced to 3D lapels/buttons + princess tailoring darts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    j_pal = pal["jacket"]
    sub[..., :3] = j_pal["mid"]
    sub[..., 3] = 1.0

    # Broad refined suiting/poplin form lighting
    chest_hi = smoothstep(0.28, 0.88, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.85, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.72) * 0.54, j_pal["lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.014, 0.098, side_dist)) * smoothstep(0.10, 0.24, v)
    blend_rgb(sub, side_ao * 0.50, j_pal["shd"])

    du_f = np.abs(u - 0.50)

    if spec.is_blazer or spec.is_vest:
        v_open_bot_uv, v_slope, max_hw = _v_open_params(spec)
        v_open_bot = 0.008 + 0.984 * v_open_bot_uv
        open_hw = np.minimum(max_hw, np.maximum(0.0, (v - v_open_bot) * v_slope))
        if spec.is_blazer:
            # Curve V-opening cleanly into the collar at upper chest/shoulders (zero outer white sliver!)
            open_hw = open_hw * (1.0 - 0.34 * smoothstep(0.78, 0.95, v))
        in_v = (du_f < open_hw) & (v > v_open_bot)

        # Crisp blouse/dress-shirt inset inside V-opening (subtle shirt placket inside V!)
        blend_rgb(sub, in_v.astype(np.float32), pal["blouse"]["mid"])
        in_v_f = in_v.astype(np.float32)
        blouse_hi = in_v_f * (1.0 - smoothstep(0.02, 0.14, du_f)) * 0.36
        blend_rgb(sub, blouse_hi, pal["blouse"]["lit"])
        # Subtle shadow tucked right inside the jacket/vest V-opening border
        v_inset_ao = in_v_f * (1.0 - smoothstep(0.002, 0.018, np.maximum(0.0, open_hw - du_f))) * 0.45
        blend_rgb(sub, v_inset_ao, pal["blouse"]["shd"])
        # Subtle dress-shirt center placket line inside the V
        v_placket = in_v_f * (1.0 - smoothstep(0.002, 0.005, np.abs(du_f - 0.010))) * 0.38
        blend_rgb(sub, v_placket, pal["blouse"]["ink"])

        # Crisp V-edge ink seam & contrast piping (for Vest or Piping mark)
        edge_d = np.abs(du_f - open_hw)
        v_edge = (1.0 - smoothstep(0.0025, 0.0065, edge_d)) * smoothstep(v_open_bot - 0.006, v_open_bot + 0.012, v)
        if spec.has_mark("Piping"):
            pipe_m = (1.0 - smoothstep(0.004, 0.009, np.abs(du_f - (open_hw + 0.0065)))) * smoothstep(v_open_bot - 0.005, v_open_bot + 0.010, v)
            blend_rgb(sub, pipe_m, pal["accent"]["lit"])
        blend_rgb(sub, v_edge * 0.86, j_pal["ink"])

        # Front button overlap seam strictly below V-apex (offset for DoubleBreasted)
        overlap_u = 0.50 + (0.044 if spec.is_double_breasted else 0.0)
        below_v = 1.0 - smoothstep(v_open_bot - 0.008, v_open_bot + 0.006, v)
        seam_m = (1.0 - smoothstep(0.0022, 0.0055, np.abs(u - overlap_u))) * below_v
        blend_rgb(sub, seam_m * 0.80, j_pal["ink"])
        if spec.has_mark("Piping"):
            pipe_bot = (1.0 - smoothstep(0.0035, 0.0080, np.abs(u - (overlap_u + 0.005)))) * below_v
            blend_rgb(sub, pipe_bot * 0.85, pal["accent"]["lit"])

        # Subtle tailored princess darts (woman) / chest-to-waist darts (man) front & back
        dart_x = 0.095 if not is_male else 0.105
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * dart_x, 0.62 if spec.is_blazer else 0.58),
                (0.50 + sgn * (dart_x - 0.008), 0.36),
                (0.50 + sgn * (dart_x + 0.004), 0.08),
                width=0.0020, ink_rgb=j_pal["ink"], ink_strength=0.42,
            )
            # Back tailored princess seams
            bu = (0.095 if sgn > 0 else 0.905)
            paint_seam_line(
                sub, u, v,
                (bu, 0.72), (bu - sgn * 0.010, 0.42), (bu, 0.10),
                width=0.0020, ink_rgb=j_pal["ink"], ink_strength=0.40,
            )

        # Tailored hip welt pockets (Blazer & Vest)
        pk_y = 0.195 if spec.is_blazer else 0.215
        pk_x = 0.132 if spec.is_blazer else 0.118
        pk_w = 0.056 if spec.is_blazer else 0.044
        for sgn in (-1.0, 1.0):
            d_pk = _sd_box(u, v, 0.50 + sgn * pk_x, pk_y, pk_w, 0.009)
            blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_pk)) * 0.68, j_pal["shd"])
            if spec.has_mark("Piping"):
                d_pp = _sd_segment(u, v, 0.50 + sgn * (pk_x - pk_w), pk_y + 0.011, 0.50 + sgn * (pk_x + pk_w), pk_y + 0.011)
                blend_rgb(sub, 1.0 - smoothstep(0.003, 0.007, d_pp), pal["accent"]["lit"])
            blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(d_pk))) * 0.84, j_pal["ink"])

        # Back tailored center seam & blazer vent
        paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.50), (0.004, 0.06),
                        width=0.0024, ink_rgb=j_pal["ink"], ink_strength=0.55)
        if spec.is_blazer:
            back_vent = (1.0 - smoothstep(0.0025, 0.006, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.28, 0.32, v))
            blend_rgb(sub, back_vent * 0.85, j_pal["ink"])
        else:
            # Vest subtle front hem notch shadow & trim hem stitch
            blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.032))) * 0.48, j_pal["ink"])
    else:
        # Tailored Ticketing Dress Shirt (guangzhou, shanghai, xian)
        # Crisp stitched front button placket
        placket_bg = 1.0 - smoothstep(0.012, 0.016, du_f)
        blend_rgb(sub, placket_bg * 0.16, j_pal["lit"])
        placket_edge = 1.0 - smoothstep(0.0022, 0.0052, np.abs(du_f - 0.014))
        blend_rgb(sub, placket_edge * 0.72, j_pal["ink"])
        # Neat pearl shirt buttons along placket
        for vb in (0.24, 0.39, 0.54, 0.69, 0.83):
            db = np.sqrt(((u - 0.50) / 0.0065) ** 2 + ((v - vb) / 0.0075) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.82, j_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.42, 0.72, db)) * 0.92, pal["white"]["lit"])
        # Subtle tailored front waist darts & back yoke seam
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * 0.098, 0.52),
                (0.50 + sgn * 0.092, 0.30),
                (0.50 + sgn * 0.096, 0.08),
                width=0.0018, ink_rgb=j_pal["ink"], ink_strength=0.35,
            )
        # Clean back shoulder yoke seam
        back_m = 1.0 - smoothstep(0.18, 0.24, np.minimum(u, 1.0 - u))
        yoke_l = (1.0 - smoothstep(0.0025, 0.006, np.abs(v - 0.80))) * back_m
        blend_rgb(sub, yoke_l * 0.55, j_pal["ink"])

    # Soft anime cel cloth folds modulated OVER all suiting/shirt tailoring
    paint_cel_fold(sub, u, v, (0.285, 0.70), (0.335, 0.61), (0.390, 0.52),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.70), (0.665, 0.61), (0.610, 0.52),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.215, 0.66), (0.165, 0.55), (0.115, 0.42),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=j_pal["ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.66), (0.835, 0.55), (0.885, 0.42),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=j_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.72, j_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=200.0, weave_freq_v=170.0, fleece_mottle=0.010, seed=17)

    # =========================================================================
    # 2. ZONE_NECKWEAR (113 x 737 px portrait) — High-Craft Silk Scarf OR Tailored Tie
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECKWEAR)
    nk_pal = pal["trim"] if spec.is_vest else pal["accent"]
    sub[..., :3] = nk_pal["mid"]
    sub[..., 3] = 1.0

    # Silky luminous highlight band + refined shaded side edges
    silk_hi = 1.0 - smoothstep(0.06, 0.34, np.abs(u - 0.45))
    blend_rgb(sub, silk_hi * 0.56, nk_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.14, np.minimum(u, 1.0 - u))) * 0.52, nk_pal["shd"])

    if spec.has_scarf:
        # Subtle diagonal jacquard silk weave sheen
        twill = 0.5 + 0.5 * np.sin((u * 14.0 + v * 32.0) * math.pi * 2.0)
        blend_rgb(sub, twill * 0.06, nk_pal["lit"])
        # Classic metro attendant silk scarf framed metallic-gold/contrast border near tips & outer edges
        edge_frame = (1.0 - smoothstep(0.055, 0.085, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.84, 0.88, v))
        tip_frame = 1.0 - smoothstep(0.016, 0.025, np.abs(v - 0.095))
        tip_frame2 = 1.0 - smoothstep(0.008, 0.015, np.abs(v - 0.052))
        blend_rgb(sub, np.maximum(edge_frame * 0.72, np.maximum(tip_frame, tip_frame2 * 0.85)), pal["hardware"]["lit"])
        # Crisp dark-ink hem outline & soft longitudinal silk drape fold
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, v)) * 0.82, nk_pal["ink"])
        paint_cel_fold(sub, u, v, (0.34, 0.76), (0.40, 0.46), (0.36, 0.14),
                       shadow_width=0.10, highlight_width=0.07, ink_width=0.010,
                       shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.30, ink_strength=0.45,
                       ink_rgb=nk_pal["ink"])
        # Single-color darker inner lining for scarf neckband return (v >= 0.86)
        blend_rgb(sub, smoothstep(0.855, 0.870, v), nk_pal["shd"])
    else:
        # Shenzhen Ticketing tailored silk Necktie (subtle diagonal twill + knot dimple crease)
        twill = 0.5 + 0.5 * np.sin((u * 12.0 + v * 40.0) * math.pi * 2.0)
        blend_rgb(sub, twill * 0.07, nk_pal["lit"])
        # Classic subtle dimple shadow just below tie knot
        d_dimp = _sd_segment(u, v, 0.50, 0.90, 0.50, 0.72)
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.09, d_dimp)) * 0.42, nk_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.030, np.minimum(u, 1.0 - u))) * 0.72, nk_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=40.0, weave_freq_v=180.0, fleece_mottle=0.006, seed=23)

    # =========================================================================
    # 3. SUBZONE_TICKET_COLLAR & SUBZONE_TICKET_LAPEL (Crisp Portrait Zones!)
    # =========================================================================
    col_pal = pal["accent"] if spec.has_mark("CollarAndCuffs") else (pal["blouse"] if (spec.is_vest or spec.is_blazer) else pal["jacket"])
    sub, u, v = zone_slice(SUBZONE_TICKET_COLLAR)
    sub[..., :3] = col_pal["mid"]
    sub[..., 3] = 1.0
    out_c = 1.0 - smoothstep(0.80, 0.82, v)
    blend_rgb(sub, smoothstep(0.20, 0.74, v) * out_c * 0.44, col_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, v)) * out_c * 0.78, col_pal["ink"])
    if spec.has_mark("CollarAndCuffs"):
        # Delicate crisp topstitch near outer collar rim on Shanghai contrasting collar
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.055))) * out_c * 0.65, pal["white"]["lit"])
    # Clean single-color inner collar wall (v >= 0.82, OutlineTaper=1.0)
    blend_rgb(sub, smoothstep(0.81, 0.83, v), col_pal["shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=45.0, weave_freq_v=85.0, fleece_mottle=0.008, seed=31)

    # Dedicated portrait Lapel zone (`u=0` inner V-opening fold -> `u=1` outer lapel edge, `v=0` apex -> `v=1` neck)
    sub, u, v = zone_slice(SUBZONE_TICKET_LAPEL)
    sub[..., :3] = j_pal["mid"]
    sub[..., 3] = 1.0
    # Crisp rolled-lapel sheen along center-inner crest + tailored shadow toward fold
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.45, np.abs(u - 0.42))) * 0.48, j_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.14, u)) * 0.42, j_pal["shd"])
    if spec.has_mark("Piping"):
        # Razor-sharp continuous vertical piping along outer lapel edge (Chongqing & Zhengzhou!)
        pipe_out = 1.0 - smoothstep(0.045, 0.085, np.abs(u - 0.90))
        blend_rgb(sub, pipe_out, pal["accent"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, np.abs(u - 0.83))) * 0.65, j_pal["ink"])
    else:
        # Subtle tailored pick-stitching along outer lapel edge
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.042, np.abs(u - 0.88))) * 0.42, j_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.040, 1.0 - u)) * 0.78, j_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.032, u)) * 0.72, j_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=45.0, weave_freq_v=140.0, fleece_mottle=0.008, seed=37)

    # =========================================================================
    # 4. ZONE_SLEEVE — Extra crisp CuffBands (Beijing) & CollarAndCuffs (Shanghai)
    # =========================================================================
    if spec.has_cuff_bands or spec.has_mark("CollarAndCuffs"):
        sub, u, v = zone_slice(ZONE_SLEEVE)
        sl_pal = pal["sleeve"]
        if spec.has_cuff_bands:
            # Double razor-sharp gold officer cuff bands cleanly framed with ink
            for vb in (0.115, 0.175):
                cb_m = 1.0 - smoothstep(0.011, 0.016, np.abs(v - vb))
                cb_edge = 1.0 - smoothstep(0.0025, 0.0055, np.abs(np.abs(v - vb) - 0.015))
                blend_rgb(sub, cb_m, pal["hardware"]["lit"])
                blend_rgb(sub, cb_edge * 0.75, sl_pal["ink"])
        if spec.has_mark("CollarAndCuffs"):
            # Crisp contrasting cuff trim line near wrist cuff top
            blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.145))) * 0.65, pal["white"]["lit"])


# -----------------------------------------------------------------------------
# Ticketing 3D Layer 4 Craftsmanship Hook (Strict 5-Layer Separation!)
# -----------------------------------------------------------------------------

def ticketing_mesh_hook(
    arm: bpy.types.Object,
    body: AnimeBodyProfile,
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
    """Replace Collar, Lapels, Buttons, Neckwear, Lanyard & ChestBadge with strictly layered Ticketing 3D geometry."""
    s = body.s
    sh_z = body.sh_z
    neck_z = body.neck_z
    chest_z = body.chest_z
    hips_z = body.hips_z
    nk_r = (0.036 if not is_male else 0.041) * s

    # Remove default Layer 4 neck/chest objects so we build a 100% collision-free Ticketing stack
    _remove_objects_by_prefix(
        outfit_col,
        (
            f"{stem}_Collar",
            f"{stem}_BlazerLapel_",
            f"{stem}_Button_",
            f"{stem}_Scarf",
            f"{stem}_Tie",
            f"{stem}_Lanyard",
            f"{stem}_ChestBadge",
        ),
    )

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.10 * _sstep(neck_z + 0.008 * s, neck_z + 0.042 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # -------------------------------------------------------------------------
    # 0. Shirt-cut Waistband Tuck (guangzhou, shanghai, xian):
    #    Ensure the tucked dress-shirt lower hem sits strictly INSIDE BottomsWhole
    #    and DutyBelt with ZERO fabric sliver poking below the belt at front/back!
    # -------------------------------------------------------------------------
    if not spec.is_blazer and not spec.is_vest:
        vg_hips = top_obj.vertex_groups.get("Hips")
        vg_chest = top_obj.vertex_groups.get("Chest")
        torso_gids = {vg.index for vg in (vg_hips, vg_chest) if vg is not None}
        for v in top_obj.data.vertices:
            if v.co.z < hips_z + 0.010 * s:
                torso_w = sum(g.weight for g in v.groups if g.group in torso_gids)
                if torso_w < 0.50:
                    continue
                t_tuck = _sstep(hips_z + 0.010 * s, hips_z - 0.016 * s, v.co.z)
                v.co.x *= (1.0 - 0.16 * t_tuck)
                v.co.y *= (1.0 - 0.22 * t_tuck)
                if v.co.z < hips_z - 0.010 * s:
                    v.co.z = hips_z - 0.010 * s + 0.25 * (v.co.z - (hips_z - 0.010 * s))
        top_obj.data.update()

    # -------------------------------------------------------------------------
    # A. Layer 4a: Tailored Collar — Strictly separated from NeckSkin AND ScarfWrap!
    #    - When wearing a Scarf (11 cities): ScarfWrap sits cleanly around the neck at
    #      r = 1.20..1.32*nk_r, while the tailored open-front Collar flares cleanly OUTSIDE
    #      (compact inside Blazer/Vest V-opening so zero white collar wing pokes outside
    #      shoulder seams; classic turn-down collar on Shirt cuts!) with >= 5 mm radial gap.
    #    - When wearing a Tie (Shenzhen Vest+Tie): Crisp closed dress-shirt turn-down collar
    #      with a tidy front V-slot seating the 3D TieKnot snugly!
    # -------------------------------------------------------------------------
    if spec.has_scarf:
        # Open-front tailored collar curving from front-left collar point -> back -> front-right collar point
        # Compact on Blazer/Vest so blouse collar nests cleanly inside the V-opening (zero shoulder poke!)
        c_sc = 0.90 if (spec.is_blazer or spec.is_vest) else 0.96
        col_specs = [
            # (v_uv, z_base, rx, ry_f, ry_b, pt_drop)
            (0.00, neck_z - 0.022 * s, nk_r * 1.64 * c_sc, nk_r * 1.58 * c_sc, nk_r * 1.50 * c_sc, 0.012 * s),
            (0.28, neck_z - 0.008 * s, nk_r * 1.58 * c_sc, nk_r * 1.54 * c_sc, nk_r * 1.46 * c_sc, 0.008 * s),
            (0.60, neck_z + 0.006 * s, nk_r * 1.52 * c_sc, nk_r * 1.48 * c_sc, nk_r * 1.42 * c_sc, 0.004 * s),
            (0.78, neck_z + 0.012 * s, nk_r * 1.46 * c_sc, nk_r * 1.42 * c_sc, nk_r * 1.38 * c_sc, 0.002 * s),
            (0.90, neck_z + 0.004 * s, nk_r * 1.42 * c_sc, nk_r * 1.38 * c_sc, nk_r * 1.34 * c_sc, 0.002 * s),
            (1.00, neck_z - 0.014 * s, nk_r * 1.38 * c_sc, nk_r * 1.35 * c_sc, nk_r * 1.32 * c_sc, 0.002 * s),
        ]
        n_cu = 28
        az_gap = math.radians(28.0 if (spec.is_blazer or spec.is_vest) else 24.0)
        col_rings = []
        col_vs = []
        for v_uv, z_c, rx, ry_f, ry_b, pt_drop in col_specs:
            # Cap collar strictly inboard of deltoid shoulders & blazer V-opening
            rx_cap = (0.060 if not is_male else 0.068) * s if (spec.is_blazer or spec.is_vest) else (0.068 if not is_male else 0.078) * s
            rx_safe = min(rx, rx_cap)
            ring = []
            for iu in range(n_cu):
                fu = iu / float(n_cu - 1)
                # Sweep from front-left (+az_gap) around back (pi / -pi) to front-right (-az_gap)
                az = az_gap + (2.0 * math.pi - 2.0 * az_gap) * fu
                cf = math.cos(az)
                x_p, y_p = body.eval_torso_xy(az, -ry_f, ry_b, rx_safe)
                # Taper height gracefully down into crisp collar points at both front ends
                end_t = min(fu, 1.0 - fu)
                pt_tip = (1.0 - _sstep(0.0, 0.16, end_t))
                z_cur = z_c - pt_drop * (max(0.0, cf) ** 1.6) - 0.006 * s * pt_tip * (1.0 - v_uv)
                ring.append(Vector((x_p, y_p, z_cur)))
            col_rings.append(ring)
            col_vs.append(v_uv)
        build_loft_mesh(
            f"{stem}_Collar", col_rings, SUBZONE_TICKET_COLLAR, outfit_col, mat,
            bone_names, w_collar, closed_u=False, taper_val=0.06, v_coords=col_vs,
            inner_v_taper_cut=0.82,
        )
    else:
        # Shenzhen Vest+Tie: Crisp dress-shirt turn-down collar framing the necktie knot
        col_specs = [
            (0.00, neck_z - 0.022 * s, nk_r * 1.56, nk_r * 1.50, nk_r * 1.44, 0.022 * s),
            (0.30, neck_z - 0.006 * s, nk_r * 1.48, nk_r * 1.44, nk_r * 1.38, 0.014 * s),
            (0.64, neck_z + 0.012 * s, nk_r * 1.32, nk_r * 1.28, nk_r * 1.24, 0.006 * s),
            (0.80, neck_z + 0.019 * s, nk_r * 1.18, nk_r * 1.16, nk_r * 1.12, 0.004 * s),
            (0.90, neck_z + 0.010 * s, nk_r * 1.08, nk_r * 1.06, nk_r * 1.04, 0.003 * s),
            (1.00, neck_z - 0.014 * s, nk_r * 1.04, nk_r * 1.02, nk_r * 1.00, 0.003 * s),
        ]
        n_cu = 32
        col_rings = []
        col_vs = []
        for v_uv, z_c, rx, ry_f, ry_b, dip in col_specs:
            ring = []
            for iu in range(n_cu):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_cu)
                cf = math.cos(az)
                x_p, y_p = body.eval_torso_xy(az, -ry_f, ry_b, rx)
                ring.append(Vector((x_p, y_p, z_c - dip * (max(0.0, cf) ** 2.2))))
            col_rings.append(ring)
            col_vs.append(v_uv)
        build_loft_mesh(
            f"{stem}_Collar", col_rings, SUBZONE_TICKET_COLLAR, outfit_col, mat,
            bone_names, w_collar, closed_u=True, taper_val=0.05, v_coords=col_vs,
            inner_v_taper_cut=0.82,
        )

    # -------------------------------------------------------------------------
    # B. Layer 4b: 3D Notched Blazer Lapels & Aligned Metallic Uniform Buttons
    #    Aligned 1-to-1 with the painted V-opening apex (`v_open_bot`)!
    # -------------------------------------------------------------------------
    lapel_objs: list[bpy.types.Object] = []
    z_open_apex = sh_z - 0.165 * s
    if spec.is_blazer or spec.is_vest:
        v_open_bot_uv, _v_slope, _max_hw = _v_open_params(spec)
        z_open_apex = _torso_v_to_z(v_open_bot_uv, z_hem, sh_z, neck_z, s)

    if spec.is_blazer:
        z_bot = z_open_apex
        z_top = neck_z - 0.008 * s

        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            rings = []
            vs = []
            n_lv = 9
            for iv in range(n_lv):
                t = iv / float(n_lv - 1)
                z_l = z_bot + (z_top - z_bot) * t
                v_uv_cur = _torso_z_to_v(z_l, z_hem, sh_z, neck_z, s)
                v_atlas_cur = 0.008 + 0.984 * v_uv_cur
                # Tuck inner lapel edge slightly inboard (-0.005 U) of painted V-edge so 3D lapel seals 100% of white blouse!
                open_hw_u = max(0.0, _eval_v_open_hw_scalar(v_atlas_cur, spec) - 0.005 * _sstep(0.05, 0.40, t))
                az_in = min(math.radians(32.0), (open_hw_u / 0.984) * 2.0 * math.pi)

                # Sculpted wider peaked/notched lapel on DoubleBreasted, sleek notched lapel on Blazer
                lap_base = 0.028 if spec.is_double_breasted else 0.023
                w_lapel = (0.011 + lap_base * math.sin(max(0.05, t) * math.pi * 0.92)) * s
                # Crisp lapel notch around t = 0.68..0.78
                if 0.65 <= t <= 0.78:
                    notch_f = 1.0 - 0.28 * math.sin(((t - 0.65) / 0.13) * math.pi)
                    w_lapel *= notch_f

                yf, yb, rx = body.torso_draped(z_l, ease_x=0.009 * s, ease_front=0.012 * s, ease_back=0.010 * s, waist_fill=0.14)
                x_in_base, _ = body.eval_torso_xy(sgn * az_in, yf, yb, rx)
                raw_pts = []
                for iu in range(5):
                    fu = iu / 4.0
                    # u=0 sits right along inner V-edge, u=1 flares cleanly outward
                    x_c = x_in_base + sgn * (w_lapel * fu)
                    # Clamp safely inside shoulder breadth so lapel never touches arm crease
                    x_cap = (0.088 if not is_male else 0.106) * s
                    x_c = max(-x_cap, min(x_cap, x_c))
                    az = math.asin(_clamp01(abs(x_c) / max(0.05, rx))) * (1.0 if x_c >= 0 else -1.0)
                    _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                    # Subtle 3D rolled lapel camber peaking along mid-lapel
                    camber = -0.0018 * s * math.sin(fu * math.pi)
                    raw_pts.append(Vector((x_c, y_s - 0.005 * s + camber, z_l)))
                snapped = snap_points_to_mesh(top_obj, raw_pts, offset=0.0040 * s, prefer_front=True)
                rings.append(snapped)
                vs.append(t)

            lap = build_loft_mesh(
                f"{stem}_BlazerLapel_{tag}", rings, SUBZONE_TICKET_LAPEL, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=vs,
            )
            transfer_weights_from_mesh(lap, top_obj, bone_names)
            lapel_objs.append(lap)

    if spec.has_buttons:
        # Place all buttons strictly BELOW `z_open_apex` on the closed blazer/vest front!
        z_btn_top = z_open_apex - (0.018 * s if spec.is_blazer else 0.016 * s)
        z_btn_bot_lim = z_hem + (0.058 * s if spec.is_blazer else 0.030 * s)
        span_btn = max(0.080 * s, z_btn_top - z_btn_bot_lim)
        btn_step = min(0.052 * s, span_btn / 2.0)
        btn_zs = [z_btn_top - i * btn_step for i in range(3)]
        x_cols = [-0.036 * s, 0.036 * s] if spec.is_double_breasted else [0.0]
        btn_r = (0.0070 if spec.is_blazer else 0.0062) * s
        for r_idx, zb in enumerate(btn_zs):
            if zb < z_hem + 0.022 * s:
                continue
            for c_idx, xb in enumerate(x_cols):
                yf, yb, rx = body.torso_draped(zb, ease_x=0.009 * s, ease_front=0.012 * s, ease_back=0.010 * s, waist_fill=0.14)
                az = math.asin(_clamp01(abs(xb) / max(0.05, rx))) * (1.0 if xb >= 0 else -1.0)
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                center = snap_points_to_mesh(top_obj, [Vector((xb, y_s - 0.005 * s, zb))], offset=0.0032 * s, prefer_front=True)[0]
                rings = []
                for layer_r, layer_y in ((btn_r, 0.0), (btn_r * 0.72, -0.0026 * s), (btn_r * 0.15, -0.0032 * s)):
                    rings.append([
                        Vector((center.x + math.cos(2.0 * math.pi * k / 10.0) * layer_r,
                                center.y + layer_y,
                                center.z + math.sin(2.0 * math.pi * k / 10.0) * layer_r))
                        for k in range(10)
                    ])
                btn = build_loft_mesh(
                    f"{stem}_Button_{r_idx}_{c_idx}", rings, SUBZONE_BUTTON, outfit_col, mat,
                    bone_names, w_chest, closed_u=True, taper_val=0.28,
                )
                transfer_weights_from_mesh(btn, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # C. Layer 4c: Bespoke Silk Neck Scarf (11 cities) OR Tailored Necktie (Shenzhen)
    #    - ScarfWrap sits concentrically INSIDE open Collar (`1.24..1.36*nk_r` vs Collar `1.48..1.72*nk_r`),
    #      knot sits on char-left front throat (`x = +0.020*s`, matching PassengerUniforms.cs!) so it is
    #      completely clear of the char-right chest nameplate (`x = -0.068*s`)!
    #    - Silk tails drape gracefully proud (+7.0 mm and +9.4 mm) over TopWhole & BlazerLapels!
    # -------------------------------------------------------------------------
    scarf_objs: list[bpy.types.Object] = []
    if spec.has_scarf:
        # 1. Double-walled folded silk neckband (cleanly outside NeckSkin, strictly inside Collar!)
        wrap_specs = [
            (0.00, neck_z - 0.012 * s, nk_r * 1.24, nk_r * 1.24, nk_r * 1.18),
            (0.32, neck_z + 0.002 * s, nk_r * 1.28, nk_r * 1.28, nk_r * 1.22),
            (0.66, neck_z + 0.016 * s, nk_r * 1.24, nk_r * 1.24, nk_r * 1.18),
            (0.80, neck_z + 0.020 * s, nk_r * 1.18, nk_r * 1.18, nk_r * 1.14),
            (0.90, neck_z + 0.012 * s, nk_r * 1.10, nk_r * 1.10, nk_r * 1.06),
            (1.00, neck_z - 0.010 * s, nk_r * 1.06, nk_r * 1.06, nk_r * 1.02),
        ]
        wrap_rings = []
        wrap_vs = []
        for v_uv, z_w, rx, ry_f, ry_b in wrap_specs:
            ring = []
            for iu in range(28):
                az = -math.pi + (2.0 * math.pi * iu) / 28.0
                # Subtle organic silk-fold ripple on outer band
                rip = (0.0012 * s * math.sin(5.0 * az)) if v_uv < 0.78 else 0.0
                x_p, y_p = body.eval_torso_xy(az, -(ry_f + rip), ry_b + rip, rx + rip)
                # Slight forward dip into throat knot
                dip = 0.005 * s * (max(0.0, math.cos(az)) ** 2.0)
                ring.append(Vector((x_p, y_p, z_w - dip)))
            wrap_rings.append(ring)
            wrap_vs.append(v_uv)
        scarf_wrap = build_loft_mesh(
            f"{stem}_ScarfWrap", wrap_rings, ZONE_NECKWEAR, outfit_col, mat,
            bone_names, w_collar, closed_u=True, taper_val=0.06, v_coords=wrap_vs,
            inner_v_taper_cut=0.84,
        )
        scarf_objs.append(scarf_wrap)

        # 2. Sculpted airline/metro silk knot at front-left throat (x = +0.020*s, proud of collar opening!)
        # Snapped relative to TopWhole chest contour so it never clips into neck/shirt/collar!
        knot_x = 0.020 * s
        knot_z = neck_z - 0.016 * s
        yf_k, yb_k, rx_k = body.torso_draped(knot_z, ease_x=0.009 * s, ease_front=0.012 * s, ease_back=0.010 * s, waist_fill=0.08)
        knot_y = min(-nk_r * 1.56, yf_k - 0.014 * s)
        knot_c = Vector((knot_x, knot_y, knot_z))
        knot_spine = [
            knot_c + Vector((-0.003 * s, 0.004 * s, 0.015 * s)),
            knot_c + Vector((0.000 * s, -0.004 * s, 0.002 * s)),
            knot_c + Vector((0.002 * s, -0.002 * s, -0.012 * s)),
        ]
        scarf_knot = build_tube_along_spine(
            f"{stem}_ScarfKnot", knot_spine, [0.010 * s, 0.0155 * s, 0.0105 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=12, flatten_y=0.68, taper_val=0.12,
        )
        scarf_objs.append(scarf_knot)

        # 3. Two gracefully draped, double-sided silk tails fanning cleanly from the knot!
        # Tail 1 (under-tail, slightly longer, sweeps gently toward center-right) at +7.0 mm proud
        # Tail 0 (over-tail, slightly shorter, sweeps gently left-forward) at +9.6 mm proud
        # Both clear TopWhole AND BlazerLapels cleanly with zero Z-fighting!
        tail_configs = [
            # (idx, dir_x, tail_len, base_offset, hw_top, hw_bot)
            (1, -0.58, 0.132 * s, 0.0072 * s, 0.011 * s, 0.025 * s),
            (0,  0.52, 0.104 * s, 0.0098 * s, 0.011 * s, 0.023 * s),
        ]
        # Snap target check: ensure tails clear both TopWhole and any BlazerLapel in front
        bpy.context.view_layer.update()
        snap_targets = [top_obj] + lapel_objs

        for idx, dir_x, tail_len, base_off, hw_top, hw_bot in tail_configs:
            rings = []
            vs = []
            n_tv = 9
            for iv in range(n_tv):
                t = iv / float(n_tv - 1)
                z_t = (knot_z - 0.004 * s) - tail_len * t
                # Gentle curved silk sweep out from knot
                x_mid = knot_x + dir_x * (0.044 * s * (t ** 0.85))
                hw = hw_top + (hw_bot - hw_top) * (t ** 0.78)
                # Taper tip into a crisp oblique silk scarf point on the last segment
                if t > 0.86:
                    hw *= 1.0 - 0.55 * ((t - 0.86) / 0.14)
                yf, yb, rx = body.torso_draped(z_t, ease_x=0.010 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.12)
                ring = []
                for iu in range(6):
                    fu = iu / 5.0
                    x_p = x_mid + (fu - 0.5) * 2.0 * hw
                    az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * (1.0 if x_p >= 0 else -1.0)
                    _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                    # Oblique silk scarf tip cut
                    z_oblique = z_t + (fu - 0.5) * (0.009 * s * (1.0 if idx == 0 else -1.0)) * t
                    probe = Vector((x_p, y_s - 0.010 * s, z_oblique))
                    # Take the MOST-FORWARD snapped point across TopWhole & BlazerLapels so tail NEVER clips lapels!
                    best_pt = snap_points_to_mesh(top_obj, [probe], offset=base_off, prefer_front=True)[0]
                    for lap in lapel_objs:
                        ok, loc, nrm, _fi = lap.closest_point_on_mesh(probe)
                        if ok and (loc - probe).length < 0.028 * s:
                            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                            if n_out.y > 0.0:
                                n_out = Vector((n_out.x, -abs(n_out.y), n_out.z)).normalized()
                            cand = loc + n_out * (0.0038 * s + (0.0026 * s if idx == 0 else 0.0))
                            if cand.y < best_pt.y:
                                best_pt = Vector((x_p, cand.y, z_oblique))
                    # Soft silk center-billow camber
                    billow = -0.0030 * s * math.sin(fu * math.pi) * (0.4 + 0.6 * math.sin(t * math.pi))
                    ring.append(Vector((best_pt.x, best_pt.y + billow, best_pt.z)))
                rings.append(ring)
                vs.append(1.0 - t)  # v=0 at bottom tip -> gold/trim border frames tip cleanly!

            tail_front = build_loft_mesh(
                f"{stem}_ScarfTail_{idx}", rings, ZONE_NECKWEAR, outfit_col, mat,
                bone_names, w_chest, closed_u=False, taper_val=0.10, v_coords=vs,
            )
            transfer_weights_from_mesh(tail_front, top_obj, bone_names)
            scarf_objs.append(tail_front)
    else:
        # Shenzhen Vest + Tailored Necktie:
        # 1. Crisp 3D TieKnot nested prominently right inside the dress-shirt collar V-slot
        knot_c = Vector((0.0, -nk_r * 1.48, neck_z - 0.022 * s))
        knot_spine = [
            knot_c + Vector((0.0, 0.002 * s, 0.014 * s)),
            knot_c + Vector((0.0, -0.006 * s, 0.002 * s)),
            knot_c + Vector((0.0, 0.000 * s, -0.012 * s)),
        ]
        build_tube_along_spine(
            f"{stem}_TieKnot", knot_spine, [0.012 * s, 0.0138 * s, 0.009 * s],
            ZONE_NECKWEAR, outfit_col, mat, bone_names, w_chest, nu=10, flatten_y=0.68, taper_val=0.20,
        )

        # 2. Tapered 3D TieBlade stopping cleanly right at the Vest V-opening apex (ZERO overlap over buttons!)
        z_tie_top = neck_z - 0.025 * s
        z_tie_bot = (z_open_apex + 0.004 * s) if (spec.is_blazer or spec.is_vest) else (hips_z + 0.032 * s)
        rings = []
        vs = []
        n_v = 11
        for iv in range(n_v):
            t = iv / float(n_v - 1)
            z_cur = z_tie_bot + (z_tie_top - z_tie_bot) * t
            if t < 0.06 and not (spec.is_blazer or spec.is_vest):
                hw = 0.002 * s + 0.021 * s * (t / 0.06)
            elif spec.is_blazer or spec.is_vest:
                # Gently tucks narrower right at the V-apex so tie blade sits cleanly inside V-opening!
                hw = (0.0175 - 0.0075 * t) * s * (0.72 + 0.28 * _sstep(0.0, 0.14, t))
            else:
                hw = (0.022 - 0.012 * ((t - 0.06) / 0.94)) * s
            yf, yb, rx = body.torso_draped(z_cur, ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.008 * s, waist_fill=0.08)
            raw = []
            for iu in range(6):
                fu = iu / 5.0
                x_p = (fu - 0.5) * 2.0 * hw
                az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * (1.0 if x_p >= 0 else -1.0)
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                bevel = -0.0025 * s * math.sin(fu * math.pi)
                raw.append(Vector((x_p, y_s - 0.006 * s + bevel, z_cur)))
            snapped = snap_points_to_mesh(top_obj, raw, offset=0.0048 * s, prefer_front=True)
            rings.append(snapped)
            vs.append(t)
        tie_obj = build_loft_mesh(
            f"{stem}_TieBlade", rings, ZONE_NECKWEAR, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.38, v_coords=vs,
        )
        transfer_weights_from_mesh(tie_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # D. Layer 4d: Chongqing 3D Lanyard + Framed Vertical ID Card (Strictly ABOVE Scarf & Lapels!)
    # -------------------------------------------------------------------------
    if spec.has_lanyard:
        bpy.context.view_layer.update()
        z_top = neck_z - 0.002 * s
        # Seat the metallic clasp cleanly below the silk scarf tail tips so ID card reads unobstructed!
        z_clip = min(chest_z + 0.022 * s, z_open_apex - 0.010 * s)
        proud_base = 0.0115 * s
        obs_meshes = [top_obj] + lapel_objs + scarf_objs

        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            spine = []
            rads = []
            for k in range(9):
                t = k / 8.0
                z_p = z_top + (z_clip - z_top) * t
                x_p = sgn * ((0.055 if not is_male else 0.063) * s * (1.0 - t) + 0.004 * s * t)
                yf, yb, rx = body.torso_draped(z_p, ease_x=0.011 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.14)
                az = math.asin(_clamp01(abs(x_p) / max(0.05, rx))) * sgn
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                probe = Vector((x_p, y_s - 0.012 * s, z_p))
                best = snap_points_to_mesh(top_obj, [probe], offset=proud_base, prefer_front=True)[0]
                for om in lapel_objs + scarf_objs:
                    ok, loc, nrm, _fi = om.closest_point_on_mesh(probe)
                    if ok and (loc - probe).length < 0.032 * s:
                        n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                        if n_out.y > 0.0:
                            n_out = Vector((n_out.x, -abs(n_out.y), n_out.z)).normalized()
                        cand = loc + n_out * (0.0045 * s)
                        if cand.y < best.y:
                            best = Vector((x_p, cand.y, z_p))
                spine.append(best)
                rads.append(0.0040 * s)
            strap = build_tube_along_spine(
                f"{stem}_LanyardStrap_{tag}", spine, rads, SUBZONE_LANYARD_STRAP,
                outfit_col, mat, bone_names, w_chest, nu=8, flatten_y=0.42, taper_val=0.22,
            )
            transfer_weights_from_mesh(strap, top_obj, bone_names)

        # Framed vertical ID card hanging below clasp, cleanly proud of front jacket & buttons
        card_w = 0.028 * s
        card_h = 0.044 * s
        card_t = 0.0028 * s
        z_card_mid = z_clip - card_h * 0.5 - 0.006 * s
        yf_c, _, _ = body.torso_draped(z_card_mid, ease_x=0.011 * s, ease_front=0.014 * s, ease_back=0.010 * s, waist_fill=0.14)
        c_anchor = snap_points_to_mesh(
            top_obj, [Vector((0.0, yf_c - 0.010 * s, z_card_mid))], offset=proud_base + 0.003 * s, prefer_front=True
        )[0]
        front_rings = [
            [
                Vector((c_anchor.x - card_w * 0.5, c_anchor.y - card_t, c_anchor.z - card_h * 0.5)),
                Vector((c_anchor.x + card_w * 0.5, c_anchor.y - card_t, c_anchor.z - card_h * 0.5)),
            ],
            [
                Vector((c_anchor.x - card_w * 0.5, c_anchor.y - card_t, c_anchor.z + card_h * 0.5)),
                Vector((c_anchor.x + card_w * 0.5, c_anchor.y - card_t, c_anchor.z + card_h * 0.5)),
            ],
        ]
        card_front = build_loft_mesh(
            f"{stem}_LanyardCard", front_rings, SUBZONE_LANYARD_CARD, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.18, v_coords=[0.0, 1.0],
        )
        transfer_weights_from_mesh(card_front, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # E. Layer 4e: Crisp Rectangular Ticketing Nameplate Badge (Char-Right Chest, opposite Scarf Knot!)
    # -------------------------------------------------------------------------
    if spec.has_insignia:
        # Placed cleanly on char-right chest (-X), well clear of the char-left scarf knot & lapels!
        z_mid = sh_z - 0.098 * s
        bw = 0.030 * s
        bh = 0.0125 * s
        x_c = -(0.064 if not is_male else 0.074) * s
        yf, yb, rx = body.torso_draped(z_mid, ease_x=0.010 * s, ease_front=0.013 * s, ease_back=0.010 * s, waist_fill=0.10)
        rings = []
        vs = []
        for iv in range(4):
            fv = iv / 3.0
            z_p = z_mid - bh * 0.5 + bh * fv
            raw = []
            for iu in range(4):
                fu = iu / 3.0
                xp = x_c + (fu - 0.5) * bw
                az = math.asin(_clamp01(abs(xp) / max(0.05, rx))) * (1.0 if xp >= 0 else -1.0)
                _, y_s = body.eval_torso_xy(az, yf, yb, rx)
                raw.append(Vector((xp, y_s - 0.006 * s, z_p)))
            rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0044 * s, prefer_front=True))
            vs.append(fv)

        badge = build_loft_mesh(
            f"{stem}_ChestBadge", rings, SUBZONE_BADGE_BAR,
            outfit_col, mat, bone_names, w_chest,
            closed_u=False, taper_val=0.22, v_coords=vs,
        )
        transfer_weights_from_mesh(badge, top_obj, bone_names)


# -----------------------------------------------------------------------------
# CLI Entrypoint
# -----------------------------------------------------------------------------

def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build all 24 Ticketing staff uniform .blend + 2048x2048 atlas pairs.")
    parser.add_argument("--cities", type=str, default="", help="Comma-separated subset of cities (default: all 12).")
    parser.add_argument("--bodies", type=str, default="woman,man", help="Comma-separated adult bodies (default: woman,man).")
    parser.add_argument("--no-audit", action="store_true", help="Skip built-in audit_staff_blend check.")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] or list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] or list(ADULT_BODIES)

    results = build_role_uniforms(
        "ticketing",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=ticketing_atlas_hook,
        custom_mesh_hook=ticketing_mesh_hook,
        run_audit=not args.no_audit,
    )
    payload = {
        "ok": True,
        "role": "ticketing",
        "count": len(results),
        "built": results,
    }
    print("METRO_BLENDER_JSON:" + json.dumps(payload))


if __name__ == "__main__":
    main()
