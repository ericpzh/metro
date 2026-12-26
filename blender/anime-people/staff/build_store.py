"""Dedicated Phase 2 Store Clerk (`store`) Staff Uniform Builder (12 cities x 2 adult bodies = 24 variants).

Owns all 24 Store Clerk variants:
  blender/anime-people/staff/store/<city>-store-{woman,man}.blend
  blender/anime-people/staff/store/<city>-store-{woman,man}_atlas.png (2048x2048 sRGB)

Store Clerk craftsmanship & Phase 2 acceptance criteria:
  - Cuts: `Apron` (9 cities) & `StripedApron` (beijing, nanjing, hangzhou) over rolled-sleeve
    uniform shirts and tailored trousers.
  - Marks/Extras: `ChestStripe` (guangzhou — cleanly visible above apron bib), `CollarAndCuffs`
    (shanghai), `Badge` (shenzhen, chengdu, chongqing, wuhan, tianjin, xian, zhengzhou — pinned
    cleanly proud on the front apron bib).
  - Hats: `None` (7 cities), `Visor` (shenzhen, tianjin), `Cap` (wuhan, nanjing, hangzhou).
  - Criterion 5 (Apron skirt contact physics): `ApronSkirt` is anchored seamlessly under the
    waistband at `hips_z` and flares smoothly via a superelliptical front curtain over the
    trousers with generous front/lateral thigh clearance, weighted strictly via
    `skirt_contact_weights(z_waist_anchor=hips_z, max_drop=0.95, fb_half_span=0.045, ramp_len=0.12)`
    so `Walk`/`WalkFast` drapes naturally with ZERO premature kickout and ZERO thigh poke-through.
  - Criterion 6 (Understated everyday commuter/staff styling): clean tailored canvas/pinstripe
    apron construction with trim border, topstitching, subtle rivets, and utility pocket —
    zero loud commercial logos or embroidered mascots.
  - Criterion 7 (`2048x2048` crisp aspect-matched UV zones): dedicated wide canvas zones for
    `ApronSkirt` (369x410 px), `ApronBib` (225x573 px), `ApronPocket` (225x164 px),
    `ApronWaistBand` (246x164 px), `ApronStrap` (246x164 px), and single-color `ApronSkirtInner`.

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/staff/build_store.py
Optional filter args (after `--`):
  --cities guangzhou,shenzhen,beijing,wuhan --bodies woman,man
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

from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    paint_cel_fold,
    paint_seam_line,
    smoothstep,
)
from anime_garment_mesh import skirt_contact_weights
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    STAFF_ZONES,
    SUBZONE_BADGE_BAR,
    build_loft_mesh,
    build_role_uniforms,
    build_tube_along_spine,
    bone_pos,
    measure_torso_cross_section_at_z,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)

# -----------------------------------------------------------------------------
# Store-Specific Aspect-Matched Right-Half UV Zones (100% disjoint from
# ZONE_BOTTOM, ZONE_SHOE, ZONE_BELT, ZONE_SLEEVE, ZONE_HAT_* in staff_common!)
# Uses STAFF_ZONES["APRON_SKIRT"], STAFF_ZONES["APRON_BIB"], unused
# ZONE_NECKWEAR+ZONE_LANYARD (u in [0.78, 1.00], v in [0.64, 1.00]), and
# unused ZONE_INNER_SHIRT (u in [0.90, 1.00], v in [0.10, 0.20]).
# -----------------------------------------------------------------------------
ZONE_STORE_SKIRT = STAFF_ZONES["APRON_SKIRT"]         # ((0.72, 1.00), (0.36, 0.64)) = 287 x 573 px
ZONE_STORE_BIB = STAFF_ZONES["APRON_BIB"]             # ((0.72, 1.00), (0.20, 0.36)) = 287 x 328 px
ZONE_STORE_POCKET = ((0.78, 1.00), (0.82, 1.00))      # 225 x 369 px (front divided utility pocket)
ZONE_STORE_WAISTBAND = ((0.78, 1.00), (0.72, 0.82))   # 225 x 205 px (waist tie band + back bow)
ZONE_STORE_STRAP = ((0.78, 1.00), (0.64, 0.72))       # 225 x 164 px (continuous X-back shoulder straps)
ZONE_STORE_INNER = STAFF_ZONES["INNER_SHIRT"]         # ((0.90, 1.00), (0.10, 0.20)) = 102 x 205 px


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float) -> np.ndarray:
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    return out + np.minimum(np.maximum(dx, dy), 0.0)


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


# -----------------------------------------------------------------------------
# Store Clerk 2048x2048 Atlas Hook
# -----------------------------------------------------------------------------

def store_atlas_hook(
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Paint crisp Store Clerk details: rolled accent cuffs, upper ChestStripe, razor-sharp
    aspect-matched canvas/pinstripe apron zones, clean waist band/straps, and single-color interior."""
    ap_pal = pal["accent"]
    tr_pal = pal["trim"]
    j_pal = pal["jacket"]
    sl_pal = pal["sleeve"]
    is_striped = spec.cut == "StripedApron"

    # 1. Refine ZONE_TORSO for Store Clerk shirts:
    #    - Clean crisp button-down upper placket visible above the bib
    #    - For Guangzhou (`ChestStripe`), repaint the upper shirt cleanly so the crimson
    #      ChestStripe sits at v=0.77 (right above the apron bib across front & back!)
    sub, u, v = zone_slice(STAFF_ZONES["TORSO"])
    if spec.has_mark("ChestStripe"):
        # Cleanly restore shirt base over the lower v=0.68 stripe painted by staff_common
        low_band = 1.0 - smoothstep(0.032, 0.044, np.abs(v - 0.68))
        chest_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
        back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
        side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        side_ao = (1.0 - smoothstep(0.014, 0.10, side_dist)) * smoothstep(0.10, 0.24, v)
        blend_rgb(sub, low_band, j_pal["mid"])
        blend_rgb(sub, low_band * np.maximum(chest_hi, back_hi * 0.72) * 0.55, j_pal["lit"])
        blend_rgb(sub, low_band * side_ao * 0.52, j_pal["shd"])

        # Paint crisp high ChestStripe at v=0.78 (clearly visible above apron bib on front & back!)
        cs_v = 0.785
        cs_band = 1.0 - smoothstep(0.022, 0.028, np.abs(v - cs_v))
        blend_rgb(sub, cs_band, tr_pal["mid"])
        blend_rgb(sub, cs_band * np.maximum(chest_hi, back_hi * 0.72) * 0.35, tr_pal["lit"])
        cs_edge = 1.0 - smoothstep(0.0025, 0.0055, np.abs(np.abs(v - cs_v) - 0.025))
        blend_rgb(sub, cs_edge * 0.72, j_pal["ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=190.0, weave_freq_v=160.0, fleece_mottle=0.006, seed=101)

    # Subtle shirt front placket & top two buttons visible right above the apron bib (v in [0.72, 0.96])
    du_f = np.abs(u - 0.50)
    upper_plack = smoothstep(0.70, 0.74, v) * (1.0 - smoothstep(0.95, 0.98, v))
    plack_edge = (1.0 - smoothstep(0.0025, 0.0055, np.abs(du_f - 0.013))) * upper_plack
    blend_rgb(sub, plack_edge * 0.62, j_pal["ink"])
    for vb in (0.79, 0.88):
        db = np.sqrt(((u - 0.50) / 0.0065) ** 2 + ((v - vb) / 0.0075) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.82, 1.12, db)) * 0.80, j_pal["ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.45, 0.75, db)) * 0.88, pal["white"]["lit"])

    # 2. Refine portrait ZONE_SLEEVE (369 x 901 px, arc-length-linear V with cuff seam at v=0.140)
    #    Paint accent contrast turn-up rolled cuff matching PassengerUniforms.cs!
    sub, u, v = zone_slice(STAFF_ZONES["SLEEVE"])
    cuff_v = 0.140
    in_cuff = 1.0 - smoothstep(cuff_v - 0.004, cuff_v + 0.004, v)
    blend_rgb(sub, in_cuff, ap_pal["mid"])
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * in_cuff
    inner_ao = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * in_cuff
    blend_rgb(sub, outer_hi * 0.42, ap_pal["lit"])
    blend_rgb(sub, inner_ao * 0.48, ap_pal["shd"])
    # Subtle contrast trim stitch along rolled cuff fold
    fold_line = 1.0 - smoothstep(0.003, 0.007, np.abs(v - cuff_v))
    blend_rgb(sub, fold_line * 0.85, ap_pal["ink"])
    if spec.has_mark("CollarAndCuffs"):
        trim_pip = (1.0 - smoothstep(0.006, 0.011, np.abs(v - (cuff_v - 0.018)))) * in_cuff
        blend_rgb(sub, trim_pip, tr_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, v)) * 0.85, ap_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=95.0, weave_freq_v=230.0, fleece_mottle=0.008, seed=103)

    # 3. ZONE_STORE_SKIRT (287 x 573 px inside ZONE_APRON_SKIRT — razor-sharp apron skirt!)
    sub, u, v = zone_slice(ZONE_STORE_SKIRT)
    sub[..., :3] = ap_pal["mid"]
    sub[..., 3] = 1.0
    # Soft matte canvas form highlight down center-front & subtle wrap shading on flanks
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.46, np.abs(u - 0.50))) * 0.40, ap_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.18, np.minimum(u, 1.0 - u))) * 0.42, ap_pal["shd"])
    # Subtle cast shadow just under waistband (v > 0.90)
    blend_rgb(sub, smoothstep(0.88, 0.99, v) * 0.36, ap_pal["shd"])

    if is_striped:
        # 11 razor-sharp vertical pinstripes across 287 px (~26 px repeat, ~5 px crisp stripe!)
        n_stripes = 11.0
        phase = ((u - 0.50) * n_stripes + 0.50) % 1.0
        ps_m = 1.0 - smoothstep(0.085, 0.125, np.abs(phase - 0.50))
        blend_rgb(sub, ps_m, tr_pal["lit"])
        # Fine dark pin-edge flanking each stripe for ultra-crisp anime readability
        ps_edge = 1.0 - smoothstep(0.018, 0.040, np.abs(np.abs(phase - 0.50) - 0.115))
        blend_rgb(sub, ps_edge * 0.32, ap_pal["ink"])

    # Tailored contrast trim hem border along bottom & outer sides (understated cafe/store finish)
    bot_border = 1.0 - smoothstep(0.036, 0.046, v)
    side_border = 1.0 - smoothstep(0.024, 0.033, np.minimum(u, 1.0 - u))
    border = np.maximum(bot_border, side_border)
    blend_rgb(sub, border, tr_pal["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.041))) * 0.80, ap_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(np.minimum(u, 1.0 - u) - 0.029))) * 0.78, ap_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.85, ap_pal["ink"])

    # Soft contact AO shadow behind the 3D raised front utility pocket (u in [0.27, 0.73], v in [0.42, 0.78])
    d_pao = _sd_box(u, v, 0.50, 0.60, 0.235, 0.185)
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.024, d_pao)) * 0.42, ap_pal["shd"])

    # Natural vertical canvas drape folds (applied OVER stripes via luminance modulation!)
    paint_cel_fold(sub, u, v, (0.21, 0.90), (0.18, 0.50), (0.16, 0.08),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0034,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.44,
                   ink_rgb=ap_pal["ink"])
    paint_cel_fold(sub, u, v, (0.79, 0.90), (0.82, 0.50), (0.84, 0.08),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0034,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.44,
                   ink_rgb=ap_pal["ink"])
    paint_cel_fold(sub, u, v, (0.37, 0.40), (0.35, 0.24), (0.34, 0.07),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=ap_pal["ink"])
    paint_cel_fold(sub, u, v, (0.63, 0.40), (0.65, 0.24), (0.66, 0.07),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=ap_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=115.0, weave_freq_v=185.0, fleece_mottle=0.014, seed=107)

    # 4. ZONE_STORE_BIB (287 x 328 px inside ZONE_APRON_BIB — clean understated chest bib!)
    sub, u, v = zone_slice(ZONE_STORE_BIB)
    sub[..., :3] = ap_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.44, np.abs(u - 0.50))) * smoothstep(0.15, 0.85, v) * 0.42, ap_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.42, ap_pal["shd"])

    if is_striped:
        # 7 crisp vertical pinstripes matched to the physical spacing of ApronSkirt!
        n_bib_stripes = 7.0
        phase = ((u - 0.50) * n_bib_stripes + 0.50) % 1.0
        ps_m = 1.0 - smoothstep(0.085, 0.125, np.abs(phase - 0.50))
        blend_rgb(sub, ps_m, tr_pal["lit"])
        ps_edge = 1.0 - smoothstep(0.018, 0.040, np.abs(np.abs(phase - 0.50) - 0.115))
        blend_rgb(sub, ps_edge * 0.32, ap_pal["ink"])

    # Clean tailored top contrast trim hem + side topstitching + subtle brass strap rivets
    top_trim = 1.0 - smoothstep(0.048, 0.058, 1.0 - v)
    blend_rgb(sub, top_trim, tr_pal["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.946))) * 0.82, ap_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, 1.0 - v)) * 0.85, ap_pal["ink"])
    # Subtle side edge seams
    paint_seam_line(sub, u, v, (0.045, 0.04), (0.045, 0.50), (0.045, 0.93),
                    width=0.0045, ink_rgb=ap_pal["ink"], ink_strength=0.65, stitch_dash_count=18)
    paint_seam_line(sub, u, v, (0.955, 0.04), (0.955, 0.50), (0.955, 0.93),
                    width=0.0045, ink_rgb=ap_pal["ink"], ink_strength=0.65, stitch_dash_count=18)
    # Subtle brass strap rivets at upper corners (round aspect for 287x328 zone)
    for gx in (0.14, 0.86):
        dg = np.sqrt(((u - gx) / 0.028) ** 2 + ((v - 0.90) / 0.024) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, dg), ap_pal["ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.55, 0.82, dg), pal["hardware"]["lit"])
    # Soft chest contour cel folds
    paint_cel_fold(sub, u, v, (0.16, 0.24), (0.28, 0.36), (0.40, 0.44),
                   shadow_width=0.050, highlight_width=0.034, ink_width=0.0042,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
                   ink_rgb=ap_pal["ink"])
    paint_cel_fold(sub, u, v, (0.84, 0.24), (0.72, 0.36), (0.60, 0.44),
                   shadow_width=0.050, highlight_width=0.034, ink_width=0.0042,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
                   ink_rgb=ap_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=115.0, weave_freq_v=125.0, fleece_mottle=0.014, seed=109)

    # 5. ZONE_STORE_POCKET (225 x 369 px — 3D sculpted double-compartment utility pocket!)
    sub, u, v = zone_slice(ZONE_STORE_POCKET)
    sub[..., :3] = ap_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.44, np.abs(u - 0.50))) * smoothstep(0.20, 0.85, v) * 0.44, ap_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, v)) * 0.45, ap_pal["shd"])

    if is_striped:
        # 5 crisp vertical pinstripes matching ApronSkirt's physical stripe spacing across pocket width!
        n_pk_stripes = 5.0
        phase = ((u - 0.50) * n_pk_stripes + 0.50) % 1.0
        ps_m = 1.0 - smoothstep(0.085, 0.125, np.abs(phase - 0.50))
        blend_rgb(sub, ps_m, tr_pal["lit"])
        ps_edge = 1.0 - smoothstep(0.018, 0.040, np.abs(np.abs(phase - 0.50) - 0.115))
        blend_rgb(sub, ps_edge * 0.30, ap_pal["ink"])

    # Contrast trim top welt along upper pocket mouth (v in [0.82, 0.96])
    welt = smoothstep(0.81, 0.84, v) * (1.0 - smoothstep(0.95, 0.98, v))
    blend_rgb(sub, welt, tr_pal["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.82))) * 0.85, ap_pal["ink"])
    # Dark pocket opening shadow tucked at very top rim (v > 0.96)
    blend_rgb(sub, smoothstep(0.95, 0.99, v) * 0.88, ap_pal["ink"])
    # Center pen/notepad divider stitch + side/bottom perimeter topstitching
    paint_seam_line(sub, u, v, (0.50, 0.05), (0.50, 0.44), (0.50, 0.82),
                    width=0.008, ink_rgb=ap_pal["ink"], ink_strength=0.82, stitch_dash_count=10)
    # Subtle pen-slot second stitch on right compartment (u = 0.78)
    paint_seam_line(sub, u, v, (0.78, 0.08), (0.78, 0.44), (0.78, 0.82),
                    width=0.006, ink_rgb=ap_pal["ink"], ink_strength=0.65, stitch_dash_count=10)
    # Crisp bottom & side ink border
    p_edge = np.maximum(
        1.0 - smoothstep(0.015, 0.032, v),
        1.0 - smoothstep(0.012, 0.028, np.minimum(u, 1.0 - u)),
    )
    blend_rgb(sub, p_edge * 0.85, ap_pal["ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=90.0, weave_freq_v=145.0, fleece_mottle=0.012, seed=113)

    # 6. ZONE_STORE_WAISTBAND (225 x 205 px — clean solid canvas waist tie band + rear bow)
    sub, u, v = zone_slice(ZONE_STORE_WAISTBAND)
    sub[..., :3] = ap_pal["shd"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.44, np.abs(v - 0.50))) * 0.65, ap_pal["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.30, np.abs(v - 0.58))) * 0.28, ap_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.minimum(v, 1.0 - v))) * 0.82, ap_pal["ink"])
    for sv in (0.18, 0.82):
        st_m = (1.0 - smoothstep(0.012, 0.024, np.abs(v - sv))) * (0.45 + 0.55 * (((u * 36.0) % 1.0) < 0.60))
        blend_rgb(sub, st_m * 0.55, tr_pal["lit"] if is_striped else ap_pal["lit"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=100.0, weave_freq_v=75.0, fleece_mottle=0.012, seed=127)

    # 7. ZONE_STORE_STRAP (225 x 164 px — tailored heavy cotton-twill apron shoulder straps)
    sub, u, v = zone_slice(ZONE_STORE_STRAP)
    sub[..., :3] = ap_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.50))) * 0.38, ap_pal["lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.minimum(u, 1.0 - u))) * 0.65, ap_pal["ink"])
    for su in (0.16, 0.84):
        s_pip = 1.0 - smoothstep(0.018, 0.034, np.abs(u - su))
        blend_rgb(sub, s_pip * 0.58, tr_pal["mid"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=65.0, weave_freq_v=90.0, fleece_mottle=0.010, seed=131)

    # 8. ZONE_STORE_INNER (102 x 205 px inside ZONE_INNER_SHIRT — clean single-color shaded interior)
    sub, u, v = zone_slice(ZONE_STORE_INNER)
    sub[..., :3] = ap_pal["shd"]
    sub[..., 3] = 1.0

    # 9. Refine Visor brim accent piping (STAFF_ZONES["HAT_BRIM"] outer face is v < 0.78)
    if spec.hat == "Visor":
        sub, u, v = zone_slice(STAFF_ZONES["HAT_BRIM"])
        out_b = 1.0 - smoothstep(0.78, 0.80, v)
        rim_pip = (1.0 - smoothstep(0.018, 0.032, np.abs(v - 0.72))) * out_b
        blend_rgb(sub, rim_pip * 0.82, tr_pal["lit"])


# -----------------------------------------------------------------------------
# Store Clerk 3D Mesh Hook (Seamless Apron + Contact-Physics Skirt + Back Tie +
# Raised Pocket + Bib-Pinned Badge)
# -----------------------------------------------------------------------------

def _snap_to_outermost(
    objs: list[bpy.types.Object],
    pts: list[Vector],
    offset: float,
    prefer_front: bool = False,
) -> list[Vector]:
    """Snap each point onto whichever mesh in `objs` is outermost radially from Z-axis."""
    snapped: list[Vector] = []
    for p in pts:
        best_pt = p
        best_r2 = -1.0
        for obj in objs:
            ok, loc, nrm, _fidx = obj.closest_point_on_mesh(p)
            if not ok:
                continue
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
            if prefer_front and n_out.y > 0.2:
                n_out = Vector((n_out.x, -abs(n_out.y), n_out.z)).normalized()
            cand = loc + n_out * offset
            r2 = cand.x * cand.x + cand.y * cand.y
            if r2 > best_r2:
                best_r2 = r2
                best_pt = cand
        snapped.append(best_pt)
    return snapped


def _remove_obj_if_exists(outfit_col: bpy.types.Collection, name: str) -> None:
    obj = bpy.data.objects.get(name)
    if obj is None:
        return
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    mesh_data = obj.data if obj.type == "MESH" else None
    bpy.data.objects.remove(obj, do_unlink=True)
    if mesh_data is not None and mesh_data.users == 0:
        bpy.data.meshes.remove(mesh_data)


def store_mesh_hook(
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
    """Replace generic apron/badge with high-craft Store Clerk Apron + seamless waist join +
    complete over-shoulder X-back straps + contact-physics ApronSkirt + 3D utility pocket + bib badge."""
    # Remove default staff_common apron pieces & chest badge (we rebuild them with exact Store layering)
    for suffix in (
        "_ApronStrap_L",
        "_ApronStrap_R",
        "_ApronBib",
        "_ApronWaistBand",
        "_ApronSkirt",
        "_ApronSkirtInner",
        "_ChestBadge",
    ):
        _remove_obj_if_exists(outfit_col, f"{stem}{suffix}")

    bpy.context.view_layer.update()

    s = body.s
    hips_z = body.hips_z
    chest_z = body.chest_z
    sh_z = body.sh_z
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")

    def w_hips(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    def w_chest(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. ApronBib (Layer 2/3 over Shirt): starts inside WaistBand (hips_z) up to
    #    z_bib_top = sh_z - 0.082 * s (cleanly below collar & Guangzhou ChestStripe!)
    # -------------------------------------------------------------------------
    z_bib_bot = hips_z - 0.002 * s
    z_bib_top = sh_z - 0.082 * s
    bib_rings: list[list[Vector]] = []
    bib_vs: list[float] = []
    n_bv = 9
    n_bu = 16
    for iv in range(n_bv):
        t = iv / float(n_bv - 1)
        z_p = z_bib_bot + (z_bib_top - z_bib_bot) * t
        # Classic trapezoidal shop bib tapering cleanly from waist width (~±46 deg) up to upper chest (~±30 deg)
        az_half = math.radians(46.0 - 16.0 * (t ** 0.85))
        yf, yb, rx = body.torso_draped(z_p, ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.009 * s, waist_fill=0.06)
        raw = []
        for iu in range(n_bu):
            fu = iu / float(n_bu - 1)
            az = -az_half + 2.0 * az_half * fu
            x_p, y_p = body.eval_torso_xy(az, yf - 0.003 * s, yb, rx + 0.003 * s)
            raw.append(Vector((x_p, y_p, z_p)))
        snapped = snap_points_to_mesh(top_obj, raw, offset=0.0052 * s, prefer_front=True)
        bib_rings.append(snapped)
        bib_vs.append(t)

    bib_obj = build_loft_mesh(
        f"{stem}_ApronBib", bib_rings, ZONE_STORE_BIB, outfit_col, mat,
        bone_names, w_chest, closed_u=False, taper_val=0.08, v_coords=bib_vs,
    )
    transfer_weights_from_mesh(bib_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 2. Continuous C1-Smooth Over-Shoulder X-Back Apron Straps
    #    Single smooth polyline through 7 anatomical stations (bib corner ->
    #    upper chest -> front shoulder -> trapezius crest -> upper back ->
    #    center back X-crossing -> opposite rear waistband), with ribbon width
    #    computed from smooth tangent x outward normal so there is ZERO jump,
    #    ZERO twist, and ZERO upper-back poke-through notch!
    # -------------------------------------------------------------------------
    def _catmull_vec(pts: list[Vector], u_glob: float) -> Vector:
        m = len(pts) - 1
        u_c = _clamp01(u_glob) * m
        i = min(m - 1, int(u_c))
        t = u_c - i
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[min(m, i + 1)]
        p3 = pts[min(m, i + 2)]
        t2 = t * t
        t3 = t2 * t
        return 0.5 * (
            (2.0 * p1)
            + (-p0 + p2) * t
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
            + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        )

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        x_sh = (0.062 if not is_male else 0.072) * s
        x_bk_lo = (0.050 if not is_male else 0.060) * s
        yf_u, yb_u, rx_u = body.torso_draped(sh_z - 0.036 * s, ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.010 * s, waist_fill=0.06)
        _, yb_mid, _ = body.torso_draped(0.52 * (sh_z + hips_z), ease_x=0.008 * s, ease_front=0.010 * s, ease_back=0.010 * s, waist_fill=0.06)
        _, yb_lo, _ = body.torso_draped(hips_z + 0.006 * s, ease_x=0.010 * s, ease_front=0.010 * s, ease_back=0.012 * s, waist_fill=0.05)

        # Anchor directly to upper bib rivet corner (iu=13 for +X Left, iu=2 for -X Right)
        bib_corner = bib_rings[-1][13 if sgn > 0 else 2].copy()
        az_u_f = math.asin(_clamp01(x_sh / max(0.06, rx_u))) * sgn
        xu_f, yu_f = body.eval_torso_xy(az_u_f, yf_u, yb_u, rx_u)
        az_u_b = sgn * math.pi - az_u_f
        xu_b, yu_b = body.eval_torso_xy(az_u_b, yf_u, yb_u, rx_u)

        ctrl_pts = [
            Vector((bib_corner.x, bib_corner.y, z_bib_top - 0.005 * s)),       # 0: bib corner
            Vector((xu_f, yu_f - 0.006 * s, sh_z - 0.034 * s)),                 # 1: upper front chest
            Vector((sgn * x_sh, -0.044 * s, sh_z + 0.024 * s)),                 # 2: front collarbone
            Vector((sgn * x_sh,  0.006 * s, sh_z + 0.042 * s)),                 # 3: trapezius shoulder crest
            Vector((xu_b, yu_b + 0.010 * s, sh_z - 0.014 * s)),                 # 4: upper shoulder blade
            Vector((sgn * 0.004 * s, yb_mid + 0.010 * s, 0.54 * sh_z + 0.46 * hips_z)),  # 5: center back X-cross
            Vector((-sgn * x_bk_lo, yb_lo + 0.012 * s, hips_z + 0.012 * s)),    # 6: opposite rear waistband
        ]

        n_sv = 25
        strap_hw = (0.0112 if not is_male else 0.0128) * s
        center_pts = [_catmull_vec(ctrl_pts, iv / float(n_sv - 1)) for iv in range(n_sv)]
        strap_rings: list[list[Vector]] = []
        strap_vs: list[float] = []

        for iv in range(n_sv):
            t = iv / float(n_sv - 1)
            pt = center_pts[iv]
            tang = center_pts[min(n_sv - 1, iv + 1)] - center_pts[max(0, iv - 1)]
            if tang.length_squared < 1e-10:
                tang = Vector((0.0, 0.0, 1.0))
            else:
                tang.normalize()

            # Smooth outward normal direction: front (-Y) -> shoulder crest (+Z) -> back (+Y)
            w_top = math.exp(-((t - 0.46) / 0.14) ** 2)
            w_back = _sstep(0.36, 0.56, t)
            n_horiz = Vector((pt.x * 0.45, -1.0 * (1.0 - w_back) + 1.0 * w_back, 0.0))
            if n_horiz.length_squared < 1e-8:
                n_horiz = Vector((0.0, 1.0 if w_back > 0.5 else -1.0, 0.0))
            n_horiz.normalize()
            n_pref = (n_horiz * (1.0 - 0.78 * w_top) + Vector((0.0, 0.0, 0.95)) * w_top).normalized()

            # Ribbon width vector strictly orthogonal to tangent and outward normal
            binorm = tang.cross(n_pref)
            if binorm.length_squared < 1e-8:
                binorm = Vector((1.0, 0.0, 0.0))
            else:
                binorm.normalize()
            # Re-orthogonalize outward normal cleanly
            n_out_pref = binorm.cross(tang).normalized()
            if n_out_pref.dot(n_pref) < 0.0:
                n_out_pref = -n_out_pref
                binorm = -binorm

            # Generous clearance on upper shoulder/back + extra 2.4 mm bump for Left strap at center X-cross
            cross_bump = 0.0024 * s * math.exp(-((t - 0.80) / 0.10) ** 2) if sgn > 0 else 0.0
            off_cur = (0.0052 + 0.0018 * w_top + 0.0010 * w_back) * s + cross_bump

            ring_pts = []
            for iu in range(4):
                fu = iu / 3.0
                off_u = (fu - 0.5) * 2.0 * strap_hw
                probe = pt + binorm * off_u + n_out_pref * (0.004 * s)
                ok, loc, f_nrm, _fi = top_obj.closest_point_on_mesh(probe)
                if ok:
                    n_use = f_nrm.normalized() if f_nrm.length_squared > 1e-8 else n_out_pref
                    # Never let an armhole/crease face normal push the strap inward into the shirt!
                    if n_use.dot(n_out_pref) < 0.35:
                        n_use = n_out_pref
                    else:
                        n_use = (n_use * 0.55 + n_out_pref * 0.45).normalized()
                    ring_pts.append(loc + n_use * off_cur)
                else:
                    ring_pts.append(pt + binorm * off_u + n_out_pref * off_cur)
            strap_rings.append(ring_pts)
            strap_vs.append(t)

        st_obj = build_loft_mesh(
            f"{stem}_ApronStrap_{tag}", strap_rings, ZONE_STORE_STRAP, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=strap_vs,
        )
        transfer_weights_from_mesh(st_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 3. Smooth 48-seg Analytical Wrap-Around Apron Waist Tie Band + Rear Bow
    #    Uses `measure_torso_cross_section_at_z(bottoms_obj, z_w)` per ring +
    #    slim +3.0 mm offset so ApronWaistBand tapers seamlessly along the new
    #    continuous hourglass & lumbar S-curve with ZERO side/back shelf and
    #    ZERO white shirt sliver peeking under the rear bow!
    # -------------------------------------------------------------------------
    wb_rings: list[list[Vector]] = []
    wb_vs = [0.00, 0.14, 0.50, 0.86, 1.00]
    wb_specs = [
        (hips_z - 0.011 * s, -0.0025 * s),  # bottom inner beveled return
        (hips_z - 0.012 * s,  0.0030 * s),  # bottom outer edge (hugs upper hip)
        (hips_z + 0.006 * s,  0.0034 * s),  # mid waist tie band
        (hips_z + 0.024 * s,  0.0030 * s),  # top outer edge (+2 mm above z_waist_top, slim hourglass!)
        (hips_z + 0.022 * s, -0.0025 * s),  # top inner beveled return (OutlineTaper=1.0)
    ]
    n_wu = 48
    for z_w, pad in wb_specs:
        yf_loc, yb_loc, rx_loc = measure_torso_cross_section_at_z(bottoms_obj, z_w, exclude_arm_verts=False)
        wb_rings.append([
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / float(n_wu), yf_loc - pad, yb_loc + pad, rx_loc + pad), z_w))
            for iu in range(n_wu)
        ])

    wb_obj = build_loft_mesh(
        f"{stem}_ApronWaistBand", wb_rings, ZONE_STORE_WAISTBAND, outfit_col, mat,
        bone_names, w_hips, closed_u=True, taper_val=0.08, v_coords=wb_vs,
        inner_v_taper_cut=0.90,
    )

    # Subtle tailored rear apron waist tie knot + two short tied ribbon tails flush on back center!
    back_anchor = wb_rings[2][0].copy()  # iu=0 is exact back center (az=-pi) at mid-waistband!
    knot_spine = [
        back_anchor + Vector((-0.009 * s, 0.0035 * s, 0.001 * s)),
        back_anchor + Vector((0.000,      0.0065 * s, 0.001 * s)),
        back_anchor + Vector((0.009 * s,  0.0035 * s, 0.001 * s)),
    ]
    build_tube_along_spine(
        f"{stem}_ApronTieKnot", knot_spine, [0.0065 * s, 0.0090 * s, 0.0065 * s],
        ZONE_STORE_WAISTBAND, outfit_col, mat, bone_names, w_hips, nu=8, flatten_y=0.55, taper_val=0.16,
    )
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        loop_spine = [
            back_anchor + Vector((0.0,             0.0045 * s, 0.002 * s)),
            back_anchor + Vector((sgn * 0.020 * s, 0.0065 * s, 0.009 * s)),
            back_anchor + Vector((sgn * 0.032 * s, 0.0055 * s, 0.000)),
            back_anchor + Vector((sgn * 0.022 * s, 0.0050 * s, -0.008 * s)),
            back_anchor + Vector((0.0,             0.0040 * s, -0.002 * s)),
        ]
        build_tube_along_spine(
            f"{stem}_ApronTieLoop_{tag}", loop_spine,
            [0.0046 * s, 0.0064 * s, 0.0068 * s, 0.0058 * s, 0.0046 * s],
            ZONE_STORE_WAISTBAND, outfit_col, mat, bone_names, w_hips, nu=8, flatten_y=0.38, taper_val=0.18,
        )
        tail_raw = [
            back_anchor + Vector((sgn * 0.006 * s, 0.0055 * s, -0.004 * s)),
            back_anchor + Vector((sgn * 0.012 * s, 0.0065 * s, -0.034 * s)),
            back_anchor + Vector((sgn * 0.018 * s, 0.0070 * s, -0.068 * s)),
            back_anchor + Vector((sgn * 0.024 * s, 0.0065 * s, -0.098 * s)),
        ]
        tail_snapped = snap_points_to_mesh(bottoms_obj, tail_raw, offset=0.0048 * s, default_normal=Vector((0.0, 1.0, 0.0)))
        tail_obj = build_tube_along_spine(
            f"{stem}_ApronTieTail_{tag}", tail_snapped,
            [0.0058 * s, 0.0070 * s, 0.0074 * s, 0.0052 * s],
            ZONE_STORE_WAISTBAND, outfit_col, mat, bone_names, w_hips, nu=8, flatten_y=0.34, taper_val=0.18,
        )
        _ = tail_obj

    # -------------------------------------------------------------------------
    # 4. Lower Front Apron Skirt Panel — Contact-Physics Driven (CRITERION 5!)
    #    - Top edge (`z_apron_top = hips_z`) sits seamlessly tucked right under
    #      `ApronWaistBand` (ZERO gap!).
    #    - Glides smoothly out into a broad superelliptical front canvas curtain
    #      (`y = yf_env * (cos(az) ** 0.78)`) clearing BOTH trouser quads by
    #      +16..24 mm across the entire thigh corridor (`|x| in [0.062*s, 0.125*s]`).
    #    - Weighted strictly via `skirt_contact_weights(z_waist_anchor=hips_z)`
    #      so runtime unilateral contact physics moves `SkirtFront` ONLY when the
    #      advancing trouser leg contacts the curtain (ZERO premature kickout &
    #      ZERO trouser poke-through during Walk / WalkFast!).
    # -------------------------------------------------------------------------
    z_apron_hem = p_th_l.lerp(p_kn_l, 0.66).z
    z_apron_top = hips_z + 0.002 * s
    apron_levels = 13
    n_au = 26
    az_span = math.radians(76.0)

    def w_apron_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co,
            hips_z=hips_z,
            z_hem=z_apron_hem,
            s=s,
            z_waist_anchor=hips_z,
            max_drop=0.95,
            fb_half_span=0.045,
            ramp_len=0.12,
        )

    # Measure exact front & lateral bounds of ApronWaistBand at z = hips_z for seamless top join
    wb_mid_ring = wb_rings[2]
    wb_rx_ref = max(abs(p.x) for p in wb_mid_ring)
    wb_yf_ref = min(p.y for p in wb_mid_ring)

    skirt_outer_rings: list[list[Vector]] = []
    skirt_vs: list[float] = []
    for iv in range(apron_levels):
        t = iv / float(apron_levels - 1)  # 0 at hem -> 1 at waist
        z_cur = z_apron_hem + (z_apron_top - z_apron_hem) * t
        drop_f = 1.0 - t

        # Smooth flare ramp: tucked cleanly at waistband (t=1.0), reaching full thigh clearance smoothly
        flare_env = _sstep(0.0, 0.28, drop_f)

        yf_t, _, rx_t = body.torso_draped(
            max(z_cur, body.z_pelv_bot),
            ease_x=0.010 * s, ease_front=0.010 * s, ease_back=0.010 * s, waist_fill=0.04,
        )
        bc_x = abs(p_kn_l.lerp(p_th_l, _clamp01((z_cur - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))).x)
        yf_l, _, rx_l = body.leg_bounds(z_cur)

        # Target trouser clearance envelope down the thighs (generous +16..24 mm front & lateral ease!)
        rx_thigh_clear = max(rx_t, bc_x + rx_l + 0.012 * s) + (0.014 + 0.016 * drop_f) * s
        yf_thigh_clear = min(yf_t, yf_l - 0.010 * s) - (0.016 + 0.016 * drop_f) * s

        # Seamless blend from waistband inner edge (at t=1.0) into full thigh-clearing curtain!
        rx_env = (wb_rx_ref - 0.002 * s) * (1.0 - flare_env) + rx_thigh_clear * flare_env
        yf_env = (wb_yf_ref + 0.002 * s) * (1.0 - flare_env) + yf_thigh_clear * flare_env

        ring = []
        for iu in range(n_au):
            fu = iu / float(n_au - 1)
            az = -az_span + 2.0 * az_span * fu
            ca = max(0.0, math.cos(az))
            sa = math.sin(az)
            # Superellipse front flattening (`ca ** 0.78`) keeps front apron curtain broad & proud
            # directly in front of BOTH Left and Right quads (`|x| ~ 0.085..0.105 * s`)!
            front_curve = ca ** (1.0 - 0.22 * flare_env)
            # Gentle organic canvas hem drape undulation
            wave = 0.0018 * s * (drop_f ** 1.2) * math.cos(5.0 * az)
            x_p = sa * (rx_env + wave)
            y_p = front_curve * (yf_env - wave)
            # Slight graceful apron hem curve (very subtly lifted at outer side corners)
            z_hem_curve = 0.005 * s * (1.0 - ca) * (1.0 - _sstep(0.0, 0.35, t))
            ring.append(Vector((x_p, y_p, z_cur + z_hem_curve)))
        skirt_outer_rings.append(ring)
        skirt_vs.append(t)

    skirt_obj = build_loft_mesh(
        f"{stem}_ApronSkirt", skirt_outer_rings, ZONE_STORE_SKIRT, outfit_col, mat,
        bone_names, w_apron_skirt, closed_u=False, taper_val=0.0, v_coords=skirt_vs,
    )

    # Clean single-color inner apron backing (OutlineTaper = 1.0, offset 2.6 mm behind outer cloth)
    skirt_inner_rings = [
        [Vector((p.x * 0.986, p.y + 0.0026 * s, p.z)) for p in reversed(ring)]
        for ring in skirt_outer_rings
    ]
    build_loft_mesh(
        f"{stem}_ApronSkirtInner", skirt_inner_rings, ZONE_STORE_INNER, outfit_col, mat,
        bone_names, w_apron_skirt, closed_u=False, taper_val=1.0, v_coords=skirt_vs,
    )

    bpy.context.view_layer.update()

    # -------------------------------------------------------------------------
    # 5. 3D Sculpted Divided Front Utility Pocket (snapped proud onto ApronSkirt
    #    and weight-transferred from ApronSkirt so it rides 100% locked under
    #    SkirtFront contact physics during Walk/WalkFast!)
    # -------------------------------------------------------------------------
    z_pk_bot = z_apron_hem + (z_apron_top - z_apron_hem) * 0.42
    z_pk_top = z_apron_hem + (z_apron_top - z_apron_hem) * 0.78
    pk_rings: list[list[Vector]] = []
    pk_vs: list[float] = []
    pk_v_specs = [
        (0.00, 0.0008 * s),
        (0.10, 0.0044 * s),
        (0.50, 0.0050 * s),
        (0.90, 0.0044 * s),
        (1.00, 0.0036 * s),
    ]
    az_pk_half = math.radians(33.0)
    for v_uv, proud in pk_v_specs:
        z_p = z_pk_bot + (z_pk_top - z_pk_bot) * v_uv
        # Interpolate matching skirt row radius for clean ray/closest-point seed
        raw = []
        for iu in range(14):
            fu = iu / 13.0
            az = -az_pk_half + 2.0 * az_pk_half * fu
            edge_t = _sstep(0.0, 0.10, fu) * _sstep(0.0, 0.10, 1.0 - fu)
            p_cur = 0.0010 * s + proud * edge_t
            seed = Vector((math.sin(az) * 0.14 * s, -math.cos(az) * 0.16 * s, z_p))
            ok, loc, nrm, _fi = skirt_obj.closest_point_on_mesh(seed)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > 0.0:
                    n_out = -n_out
                raw.append(loc + n_out * p_cur)
            else:
                raw.append(seed)
        pk_rings.append(raw)
        pk_vs.append(v_uv)

    pk_obj = build_loft_mesh(
        f"{stem}_ApronPocket", pk_rings, ZONE_STORE_POCKET, outfit_col, mat,
        bone_names, w_apron_skirt, closed_u=False, taper_val=0.20, v_coords=pk_vs,
    )
    transfer_weights_from_mesh(pk_obj, skirt_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. Understated Store Staff Nameplate Badge pinned cleanly ONTO ApronBib!
    #    (For the 7 cities with Extra == Badge: shenzhen, chengdu, chongqing,
    #    wuhan, tianjin, xian, zhengzhou — NEVER buried behind the bib!)
    # -------------------------------------------------------------------------
    if spec.has_insignia:
        z_mid = z_bib_top - 0.036 * s
        x_c = (0.036 if not is_male else 0.042) * s
        bw = 0.030 * s
        bh = 0.013 * s
        b_rings: list[list[Vector]] = []
        b_vs: list[float] = []
        for iv in range(4):
            fv = iv / 3.0
            z_p = z_mid - bh * 0.5 + bh * fv
            raw = []
            for iu in range(4):
                fu = iu / 3.0
                xp = x_c + (fu - 0.5) * bw
                seed = Vector((xp, -0.15 * s, z_p))
                ok, loc, nrm, _fi = bib_obj.closest_point_on_mesh(seed)
                if ok:
                    n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                    if n_out.y > 0.0:
                        n_out = -n_out
                    raw.append(loc + n_out * (0.0036 * s))
                else:
                    raw.append(seed)
            b_rings.append(raw)
            b_vs.append(fv)

        badge = build_loft_mesh(
            f"{stem}_ChestBadge", b_rings, SUBZONE_BADGE_BAR, outfit_col, mat,
            bone_names, w_chest, closed_u=False, taper_val=0.22, v_coords=b_vs,
        )
        transfer_weights_from_mesh(badge, bib_obj, bone_names)


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Build Blender 5.3 Store Clerk staff uniforms.")
    parser.add_argument("--cities", default="", help="Comma-separated city subset (default: all 12)")
    parser.add_argument("--bodies", default="woman,man", help="Comma-separated adult bodies (default: woman,man)")
    parser.add_argument("--no-audit", action="store_true", help="Skip built-in audit_staff_blend")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] or list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] or list(ADULT_BODIES)
    results = build_role_uniforms(
        "store",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=store_atlas_hook,
        custom_mesh_hook=store_mesh_hook,
        run_audit=not args.no_audit,
    )
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "role": "store", "count": len(results), "built": results}))


if __name__ == "__main__":
    main()
