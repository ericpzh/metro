"""Dedicated Phase 2 High-Craft Authoring Script: Blouse & Midi Skirt (slot: `blouse-skirt`).

Upgrades `blouse-skirt` to HoYoverse Phase 2 quality while faithfully preserving its
unmistakable in-game color palette and silhouette:
  - Soft sage-mint button-up long-sleeve blouse with softly gathered blouson sleeves,
    tailored ivory/cream wrist cuffs, sculpted 3D double-walled ivory Peter Pan collar,
    raised ivory front button placket with pintucks, and 5 sculpted 3D pearl-gold buttons.
  - High-waisted dusty-mauve/plum flowing pleated midi skirt with signature twin ivory
    horizontal hem stripes, sculpted 3D soft vertical pleats, clean single-color inner
    lining (`OutlineTaper = 1.0`), and smooth multi-joint walking drape.
  - Enclosed modest welded bifurcated under-shorts (`build_welded_bottoms`, `OutlineTaper = 1.0`).
  - Anatomical S-curve bare lower calves/insteps tucked cleanly (`-1.4 cm` ankle tuck) into
    sculpted vintage ivory/cream Mary Janes with 3D instep straps and tiny brass buckles.
  - Female-only (2 bodies: `woman`, `girl` -> `blouse-skirt.blend`, `blouse-skirt_atlas.png`).
  - NO baked bag on torso, NO headwear.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_blouse_skirt.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/blouse-skirt.blend
  npm run blender:export-outfit -- --outfit blouse-skirt
"""

from __future__ import annotations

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

from anime_body import AnimeBodyProfile
from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    modulate_lighting,
    paint_cel_fold,
    paint_gathered_drape_zone,
    paint_seam_line,
    smoothstep,
)
from anime_garment_mesh import (
    build_welded_bottoms,
    build_welded_top_with_sleeves,
    skirt_contact_weights,
)
from common import (
    MODEL_PUBLIC_ROOT,
    OUTFIT_SRC_DIR,
    TEMPLATES_DIR,
    create_anime_material,
    ensure_collection,
    import_anpm_as_mesh_object,
    load_game_manifest,
)


def hex_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


# Faithful `blouse-skirt` palette elevated with crisp HoYoverse cel contrast
PAL = {
    # Soft sage-mint cotton/chiffon blouse
    "blouse_lit": hex_rgb("#D2E6DA"),
    "blouse_mid": hex_rgb("#B7D3C3"),
    "blouse_shd": hex_rgb("#89AB99"),
    "blouse_deep": hex_rgb("#6D8F7D"),
    "blouse_ink": hex_rgb("#435E50"),
    "blouse_pintuck": hex_rgb("#9EC0AE"),
    # Crisp ivory-cream Peter Pan collar, front placket & wrist cuffs
    "ivory_lit": hex_rgb("#FAF9F4"),
    "ivory_mid": hex_rgb("#EFECE4"),
    "ivory_shd": hex_rgb("#CFD2C9"),
    "ivory_lining": hex_rgb("#DDE0D8"),
    "ivory_ink": hex_rgb("#647069"),
    "collar_piping": hex_rgb("#8EB09D"),
    # Sculpted antique-gold / pearl buttons (crisp contrast against ivory placket!)
    "btn_rim": hex_rgb("#947036"),
    "btn_face": hex_rgb("#E8CE8E"),
    "btn_hi": hex_rgb("#FDF8E8"),
    "btn_ink": hex_rgb("#543D1B"),
    # Dusty mauve-plum flowing pleated midi skirt with twin ivory hem stripes
    "skirt_lit": hex_rgb("#B493AF"),
    "skirt_mid": hex_rgb("#94738F"),
    "skirt_shd": hex_rgb("#6E516B"),
    "skirt_deep": hex_rgb("#543B52"),
    "skirt_lining": hex_rgb("#795C76"),
    "skirt_ink": hex_rgb("#3B273A"),
    "stripe_ivory": hex_rgb("#F4F2EC"),
    "stripe_shd": hex_rgb("#D5CED5"),
    # Modest enclosed safety under-shorts
    "shorts_lit": hex_rgb("#F4F0F3"),
    "shorts_mid": hex_rgb("#E7DFE6"),
    "shorts_shd": hex_rgb("#CBBECA"),
    # Vintage ivory/cream Mary Janes with warm taupe outsole & brass buckle
    "shoe_lit": hex_rgb("#F7F4ED"),
    "shoe_mid": hex_rgb("#EAE4D8"),
    "shoe_shd": hex_rgb("#C9C0B2"),
    "shoe_ink": hex_rgb("#655B50"),
    "shoe_sole": hex_rgb("#7D6B5B"),
    "shoe_tread": hex_rgb("#463B32"),
    "shoe_inside": hex_rgb("#D3C5B6"),
    "brass": hex_rgb("#DEC074"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Full-width skirt zone (1024x901 px = 64 px/pleat) matches upper blouse texel sharpness 1:1!
ZONE_BLOUSE = ((0.00, 1.00), (0.74, 1.00))
ZONE_SLEEVE = ((0.00, 0.44), (0.44, 0.74))
ZONE_COLLAR = ((0.44, 0.64), (0.62, 0.74))
ZONE_COLLAR_IN = ((0.64, 0.72), (0.62, 0.74))
ZONE_PLACKET = ((0.72, 0.84), (0.62, 0.74))
ZONE_BUTTONS = ((0.84, 0.92), (0.62, 0.74))
ZONE_SKIN = ((0.92, 1.00), (0.62, 0.74))
ZONE_UNDERSHORTS = ((0.44, 0.64), (0.53, 0.62))
ZONE_SKIRT_LINING = ((0.64, 0.74), (0.53, 0.62))
ZONE_SHOE = ((0.44, 0.80), (0.44, 0.53))
ZONE_SHOE_STRAP = ((0.80, 1.00), (0.44, 0.53))
ZONE_SKIRT = ((0.00, 1.00), (0.00, 0.44))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF Graphic Helpers
# -----------------------------------------------------------------------------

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
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_blouse_skirt_atlas(
    base_atlas_path: Path,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse soft-cloth cel atlas for `blouse-skirt`."""
    half = size // 2

    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = src_img.size[0], src_img.size[1]
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    canvas = np.ones((size, size, 4), dtype=np.float32)
    ys = (np.arange(size) * sh // size)
    xs = (np.arange(half) * sw // half)
    canvas[:, :half, :] = src_arr[np.ix_(ys, xs)]

    # Sample exact cheek skin from BaseSkin left-half for seamless Neck & BareLeg matching!
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.955, 0.870, 0.835)
    skin_chin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)

    def zone_slice(zone: tuple[tuple[float, float], tuple[float, float]]):
        (u0, u1), (v0, v1) = zone
        x0, x1 = half + int(round(u0 * half)), half + int(round(u1 * half))
        y0, y1 = int(round(v0 * size)), int(round(v1 * size))
        sub = canvas[y0:y1, x0:x1]
        h_s, w_s = sub.shape[0], sub.shape[1]
        vv, uu = np.mgrid[0:h_s, 0:w_s]
        u_l = (uu + 0.5) / float(max(1, w_s))
        v_l = (vv + 0.5) / float(max(1, h_s))
        return sub, u_l.astype(np.float32), v_l.astype(np.float32)

    # =========================================================================
    # ZONE 1: Sage-Mint Blouse Torso (u=0.50 FRONT, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BLOUSE)
    sub[..., :3] = PAL["blouse_mid"]
    sub[..., 3] = 1.0

    # Broad airy cotton-voile form shading (sunlit bust/shoulder lift + soft side-seam depth)
    chest_hi = smoothstep(0.30, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.06, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.72) * 0.68, PAL["blouse_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.10, 0.86, v)
    blend_rgb(sub, side_ao * 0.45, PAL["blouse_shd"])

    # Delicate fine vertical tailored weave pinstripes (gives crisp blouse texture without noise!)
    stripe_w = np.cos(u * 68.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.55, 0.95, stripe_w) * 0.12, PAL["blouse_lit"])
    blend_rgb(sub, smoothstep(-0.55, -0.95, stripe_w) * 0.10, PAL["blouse_shd"])

    # Soft cast shadow directly beneath the 3D Peter Pan collar flaps (upper chest & upper back)
    front_col_ao = (1.0 - smoothstep(0.04, 0.20, np.abs(u - 0.50))) * smoothstep(0.74, 0.92, v)
    back_col_ao = (1.0 - smoothstep(0.04, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.76, 0.92, v)
    blend_rgb(sub, np.maximum(front_col_ao, back_col_ao) * 0.48, PAL["blouse_shd"])

    # Delicate vertical front pintuck pleats flanking the raised ivory placket
    for u_pt in (0.432, 0.454, 0.546, 0.568):
        paint_seam_line(sub, u, v, (u_pt, 0.86), (u_pt, 0.52), (u_pt, 0.14),
                        width=0.0022, ink_rgb=PAL["blouse_ink"], ink_strength=0.45)

    # Back yoke seam + subtle center-back box pleat seam (makes Back turnaround look tailored!)
    paint_seam_line(sub, u, v, (0.00, 0.77), (0.10, 0.76), (0.21, 0.78),
                    width=0.0024, ink_rgb=PAL["blouse_ink"], ink_strength=0.58)
    paint_seam_line(sub, u, v, (1.00, 0.77), (0.90, 0.76), (0.79, 0.78),
                    width=0.0024, ink_rgb=PAL["blouse_ink"], ink_strength=0.58)
    paint_seam_line(sub, u, v, (0.015, 0.76), (0.018, 0.48), (0.022, 0.14),
                    width=0.0022, ink_rgb=PAL["blouse_ink"], ink_strength=0.42)
    paint_seam_line(sub, u, v, (0.985, 0.76), (0.982, 0.48), (0.978, 0.14),
                    width=0.0022, ink_rgb=PAL["blouse_ink"], ink_strength=0.42)

    # Soft center-front cream placket shadow bed directly behind the 3D placket strip
    d_pl_bed = np.abs(u - 0.50)
    blend_rgb(sub, (1.0 - smoothstep(0.024, 0.040, d_pl_bed)) * smoothstep(0.12, 0.88, v) * 0.35, PAL["blouse_shd"])

    # HoYoverse cel cloth folds: curved bust/armpit tension folds + soft tucked-waist gathering!
    paint_cel_fold(sub, u, v, (0.285, 0.68), (0.340, 0.58), (0.405, 0.47),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.58,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.74, 0.80, 0.78), highlight_tint=(1.10, 1.11, 1.10))
    paint_cel_fold(sub, u, v, (0.715, 0.68), (0.660, 0.58), (0.595, 0.47),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.58,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.74, 0.80, 0.78), highlight_tint=(1.10, 1.11, 1.10))
    # Subtle under-bust & back-waist drape creases
    paint_cel_fold(sub, u, v, (0.310, 0.44), (0.365, 0.38), (0.430, 0.34),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.46,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))
    paint_cel_fold(sub, u, v, (0.690, 0.44), (0.635, 0.38), (0.570, 0.34),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.46,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))
    paint_cel_fold(sub, u, v, (0.210, 0.62), (0.155, 0.50), (0.095, 0.36),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.50,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))
    paint_cel_fold(sub, u, v, (0.790, 0.62), (0.845, 0.50), (0.905, 0.36),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.50,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))

    # Soft gathered blouson tuck creases right above the high-waisted skirt rim (v in [0.18, 0.38])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.18, v_top=0.38, num_pleats=12, phase_offset=0.25,
        shadow_strength=0.40, highlight_strength=0.28, ink_rgb=PAL["blouse_ink"],
        shadow_tint=(0.75, 0.81, 0.79), highlight_tint=(1.09, 1.10, 1.09), ink_strength=0.44,
    )

    # Stand collar rim at very top (v in [0.93, 1.00]) in crisp ivory matching the Peter Pan collar!
    in_stand = smoothstep(0.925, 0.940, v)
    blend_rgb(sub, in_stand, PAL["ivory_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.932))) * 0.65, PAL["ivory_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=195.0, weave_freq_v=165.0, fleece_mottle=0.010, seed=13)

    # =========================================================================
    # ZONE 2: Softly Gathered Sage-Mint Sleeves + Crisp Ivory Ribbed/Buttoned Cuffs
    # u=0.50 OUTER ARM; v=0.00 wrist cuff -> v=1.00 shoulder seam
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["blouse_mid"]
    sub[..., 3] = 1.0

    # Broad soft cotton sleeve shading
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.84, v)
    blend_rgb(sub, outer_hi * 0.62, PAL["blouse_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.50, PAL["blouse_shd"])

    # Matching fine vertical sleeve pinstripes
    s_stripe = np.cos(u * 40.0 * math.pi * 2.0)
    in_slv_body = smoothstep(0.162, 0.172, v)
    blend_rgb(sub, smoothstep(0.55, 0.95, s_stripe) * in_slv_body * 0.11, PAL["blouse_lit"])
    blend_rgb(sub, smoothstep(-0.55, -0.95, s_stripe) * in_slv_body * 0.09, PAL["blouse_shd"])

    # Soft elbow compression V-creases & bishop-sleeve gathering folds above the ivory cuff!
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.54), (0.34, 0.49),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.54,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.54), (0.66, 0.49),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.54,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.76, 0.82, 0.80), highlight_tint=(1.09, 1.10, 1.09))
    paint_cel_fold(sub, u, v, (0.18, 0.40), (0.31, 0.33), (0.43, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.77, 0.83, 0.81), highlight_tint=(1.08, 1.09, 1.08))
    paint_cel_fold(sub, u, v, (0.82, 0.40), (0.69, 0.33), (0.57, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["blouse_ink"], shadow_tint=(0.77, 0.83, 0.81), highlight_tint=(1.08, 1.09, 1.08))

    # Rich soft gathering pleats radiating above the crisp ivory wrist cuff (v in [0.165, 0.36])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.165, v_top=0.36, num_pleats=9, phase_offset=0.3,
        shadow_strength=0.48, highlight_strength=0.32, ink_rgb=PAL["blouse_ink"],
        shadow_tint=(0.74, 0.80, 0.78), highlight_tint=(1.10, 1.11, 1.10), ink_strength=0.50,
    )

    # Crisp Ivory/Cream Tailored Ribbed Wrist Cuff (v in [0.00, 0.165]) matching `blouse-skirt.png`!
    in_cuff = 1.0 - smoothstep(0.161, 0.169, v)
    blend_rgb(sub, in_cuff, PAL["ivory_mid"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_wave) * in_cuff * 0.45, PAL["ivory_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.82, c_wave) * in_cuff * 0.42, PAL["ivory_shd"])
    blend_rgb(sub, smoothstep(-0.86, -0.98, c_wave) * in_cuff * 0.55, PAL["ivory_ink"])
    # Subtle sage-mint cuff piping & overhang shadow at cuff top seam
    blend_rgb(sub, smoothstep(0.12, 0.164, v) * in_cuff * 0.45, PAL["ivory_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.165))) * 0.85, PAL["blouse_ink"])
    # Tiny antique-gold cuff button dot on outer wrist (u ~ 0.50, v ~ 0.085)
    d_cbtn = np.sqrt(((u - 0.50) / 0.022) ** 2 + ((v - 0.085) / 0.026) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.85, 1.10, d_cbtn)) * in_cuff, PAL["btn_rim"])
    blend_rgb(sub, (1.0 - smoothstep(0.55, 0.78, d_cbtn)) * in_cuff, PAL["btn_face"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.78, PAL["ivory_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.009, seed=29)

    # =========================================================================
    # ZONE 3: Sculpted Ivory Peter Pan Collar (Outer + Clean Single-Color Underside)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["ivory_mid"]
    sub[..., 3] = 1.0
    # Luminous top highlight across collar crest + gentle shadow near neck root
    blend_rgb(sub, smoothstep(0.28, 0.82, v) * 0.65, PAL["ivory_lit"])
    blend_rgb(sub, smoothstep(0.82, 0.99, v) * 0.45, PAL["ivory_shd"])
    # Delicate sage-mint topstitch & subtle scalloped piping right along outer collar rim (v near 0.04..0.14)
    sc_wave = 0.012 * np.abs(np.sin(u * 22.0 * math.pi))
    d_pipe = np.abs(v - (0.095 + sc_wave))
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, d_pipe)) * 0.78, PAL["collar_piping"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.028, v)) * 0.75, PAL["ivory_ink"])
    # Subtle fold shadow flanking center-front collar split (u near 0.50)
    front_split_ao = (1.0 - smoothstep(0.015, 0.065, np.abs(u - 0.50))) * (1.0 - smoothstep(0.15, 0.65, v))
    blend_rgb(sub, front_split_ao * 0.35, PAL["ivory_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.011, weave_freq_u=110.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=37)

    # Single-color collar underside (zero Z-fighting!)
    sub, u, v = zone_slice(ZONE_COLLAR_IN)
    sub[..., :3] = PAL["ivory_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 4: Raised Ivory Front Button Placket with Delicate Lace-Ruffle Piping
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PLACKET)
    sub[..., :3] = PAL["ivory_mid"]
    sub[..., 3] = 1.0
    # Luminous center bar + delicate sage-mint edge piping & stitched borders
    blend_rgb(sub, (1.0 - smoothstep(0.15, 0.36, np.abs(u - 0.50))) * 0.65, PAL["ivory_lit"])
    edge_d = np.minimum(u, 1.0 - u)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.14, edge_d)) * 0.75, PAL["collar_piping"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, edge_d)) * 0.75, PAL["ivory_ink"])
    # Fine vertical topstitching lines inside placket edges
    for u_st in (0.18, 0.82):
        d_st = np.abs(u - u_st)
        dash = ((v * 26.0) % 1.0 < 0.55).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, d_st)) * dash * 0.45, PAL["ivory_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.011, weave_freq_u=45.0, weave_freq_v=120.0, fleece_mottle=0.008, seed=41)

    # =========================================================================
    # ZONE 5: Sculpted 3D Pearl-Gold Blouse Buttons (radial disc UV)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTONS)
    sub[..., :3] = PAL["btn_rim"]
    sub[..., 3] = 1.0
    r_b = np.sqrt(((u - 0.50) / 0.44) ** 2 + ((v - 0.50) / 0.44) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.68, 0.74, r_b), PAL["btn_face"])
    # Pearlescent off-center highlight glint
    r_hi = np.sqrt(((u - 0.42) / 0.18) ** 2 + ((v - 0.58) / 0.18) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.35, 1.00, r_hi)) * 0.78, PAL["btn_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.11, np.abs(r_b - 0.73))) * 0.78, PAL["btn_ink"])
    blend_rgb(sub, smoothstep(0.86, 0.98, r_b) * 0.72, PAL["btn_ink"])

    # =========================================================================
    # ZONE 6: Matching Warm Anime Skin (NeckSkin + BareLegs + BareInstep)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Soft warm chin shadow only at the very top of NeckSkin (v >= 0.76, u near 0.50)
    chin_shd = smoothstep(0.76, 0.97, v) * (1.0 - smoothstep(0.09, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_chin_shd)

    # =========================================================================
    # ZONE 7: Flowing Dusty-Mauve Pleated Midi Skirt + Twin Ivory Hem Stripes!
    # u=0.50 FRONT CENTER, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK CENTER
    # v=0.00 bottom hem -> v=0.88 waistband bottom -> v=1.00 high waistband top
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    sub[..., :3] = PAL["skirt_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft woolen/crepe-drape form lighting across front & back skirt planes
    sk_front_hi = (1.0 - smoothstep(0.06, 0.34, np.abs(u - 0.50))) * smoothstep(0.14, 0.88, v)
    sk_back_hi = (1.0 - smoothstep(0.06, 0.30, np.minimum(u, 1.0 - u))) * smoothstep(0.14, 0.86, v)
    blend_rgb(sub, np.maximum(sk_front_hi, sk_back_hi * 0.75) * 0.55, PAL["skirt_lit"])
    sk_side_ao = 1.0 - smoothstep(0.015, 0.10, np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)))
    blend_rgb(sub, sk_side_ao * 0.35, PAL["skirt_shd"])

    # 2. SIGNATURE TWIN IVORY/CREAM HORIZONTAL HEM STRIPES (painted BEFORE pleat shading
    #    so cel pleats & fold shadows curve organically OVER the ivory stripes!)
    # Main crisp ivory hem band (v in [0.042, 0.072]) + delicate companion pinstripe above (v in [0.090, 0.101])
    stripe_main = smoothstep(0.040, 0.045, v) * (1.0 - smoothstep(0.070, 0.075, v))
    stripe_thin = smoothstep(0.088, 0.092, v) * (1.0 - smoothstep(0.100, 0.104, v))
    blend_rgb(sub, stripe_main, PAL["stripe_ivory"])
    blend_rgb(sub, stripe_thin * 0.92, PAL["stripe_ivory"])
    # Subtle crisp border edges framing the main ivory stripe
    s_edge = np.maximum(
        1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.042)),
        1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.072)),
    )
    blend_rgb(sub, s_edge * 0.52, PAL["skirt_ink"])

    # 3. 16 Graceful Continuous Soft Vertical Knife/Box Pleat Flutes matching 3D Skirt Geometry!
    # Wave is in phase with 3D `cos(16.0 * az)` ripples (`az = -pi + 2*pi*u`, so `cos(16*az) = cos(32*pi*u)`!)
    in_pleat_body = 1.0 - smoothstep(0.865, 0.895, v)
    pleat_fade = smoothstep(0.885, 0.52, v) * 0.55 + 0.45  # crisper at hem, softer entering waistband!
    pleat_wave = np.cos(u * 16.0 * math.pi * 2.0)
    # Asymmetric soft knife-pleat cel lighting: sharp crisp shadow trough, smooth sunlit ridge!
    p_shd = smoothstep(-0.08, -0.78, pleat_wave) * in_pleat_body * pleat_fade * 0.30
    p_hi = smoothstep(0.18, 0.90, pleat_wave) * in_pleat_body * pleat_fade * 0.18
    modulate_lighting(
        sub, p_shd, p_hi,
        shadow_tint=(0.66, 0.62, 0.72),
        highlight_tint=(1.14, 1.13, 1.16),
    )
    # Echo the blouse pinstripes between softly shaded folds.
    stripe_w = np.cos(u * 68.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.55, 0.95, stripe_w) * in_pleat_body * 0.12, PAL["skirt_lit"])
    blend_rgb(sub, smoothstep(-0.55, -0.95, stripe_w) * in_pleat_body * 0.10, PAL["skirt_shd"])
    p_ink = smoothstep(-0.88, -0.988, pleat_wave) * in_pleat_body * smoothstep(0.875, 0.72, v) * 0.20
    blend_rgb(sub, p_ink, PAL["skirt_ink"])

    # 4. Organic Diagonal HoYoverse Drape Creases sweeping gently down the flowing midi skirt
    #    (breaks up uniform pleat repetition so fabric reads like soft draping wool-crepe!)
    for p0, p1, p2, s_side in [
        ((0.46, 0.80), (0.44, 0.50), (0.42, 0.14), -1.0),
        ((0.54, 0.80), (0.56, 0.50), (0.58, 0.14),  1.0),
        ((0.35, 0.76), (0.32, 0.46), (0.30, 0.14), -1.0),
        ((0.65, 0.76), (0.68, 0.46), (0.70, 0.14),  1.0),
        ((0.15, 0.76), (0.14, 0.46), (0.13, 0.14),  1.0),
        ((0.85, 0.76), (0.86, 0.46), (0.87, 0.14), -1.0),
    ]:
        paint_cel_fold(
            sub, u, v, p0, p1, p2,
            shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
            shadow_side=s_side, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.32,
            ink_rgb=PAL["skirt_ink"], shadow_tint=(0.74, 0.70, 0.80), highlight_tint=(1.10, 1.09, 1.11),
        )

    # 5. Structured High Waistband (v in [0.88, 1.00]) with clean stitched seam & subtle shadow beneath!
    in_wb = smoothstep(0.876, 0.886, v)
    blend_rgb(sub, in_wb, PAL["skirt_mid"])
    wb_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * in_wb * 0.42
    blend_rgb(sub, wb_hi, PAL["skirt_lit"])
    # Soft pleat-head tuck shadow right below waistband seam (v in [0.82, 0.88])
    under_wb = smoothstep(0.81, 0.878, v) * (1.0 - in_wb) * 0.52
    blend_rgb(sub, under_wb, PAL["skirt_shd"])
    # Crisp stitched waistband bottom & top seam lines
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.882))) * 0.82, PAL["skirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, 1.0 - v)) * 0.72, PAL["skirt_ink"])
    # Crisp bottom hem finish line
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, v)) * 0.82, PAL["skirt_ink"])

    # Soft brushed crepe-twill fabric micro-weave across entire midi skirt!
    apply_soft_fabric_weave(sub, u, v, strength=0.017, weave_freq_u=185.0, weave_freq_v=150.0, fleece_mottle=0.014, seed=53)

    # =========================================================================
    # ZONE 8: Single-Color Skirt Inner Lining (zero Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT_LINING)
    sub[..., :3] = PAL["skirt_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 9: Modest Enclosed Safety Under-Shorts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_UNDERSHORTS)
    sub[..., :3] = PAL["shorts_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.42, PAL["shorts_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * 0.42, PAL["shorts_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, v)) * 0.50, PAL["skirt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=61)

    # =========================================================================
    # ZONE 10: Vintage Ivory/Cream Mary Janes (Sole + Vamp + Toe Cap + Inside Footbed)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0
    # Warm taupe thin outsole & low heel (v < 0.24) + dark tread bottom (v < 0.08)
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.25, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.07, 0.09, v), PAL["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.235))) * 0.80, PAL["shoe_ink"])
    # Soft matte leather highlight over rounded toe & upper sides (v in [0.25, 0.82])
    in_upper = smoothstep(0.24, 0.27, v) * (1.0 - smoothstep(0.83, 0.87, v))
    toe_hi = (1.0 - smoothstep(0.08, 0.30, np.abs(u - 0.50))) * smoothstep(0.34, 0.72, v) * in_upper
    blend_rgb(sub, toe_hi * 0.65, PAL["shoe_lit"])
    # Subtle stitched rounded toe-cap & heel counter seam lines
    toe_seam = (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.56))) * (1.0 - smoothstep(0.16, 0.24, np.abs(u - 0.50))) * in_upper
    blend_rgb(sub, toe_seam * 0.38, PAL["shoe_ink"])
    # Top collar piping & soft interior lining (v >= 0.85)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.85))) * 0.78, PAL["shoe_ink"])
    blend_rgb(sub, smoothstep(0.855, 0.885, v), PAL["shoe_inside"])
    apply_soft_fabric_weave(sub, u, v, strength=0.011, weave_freq_u=95.0, weave_freq_v=65.0, fleece_mottle=0.009, seed=71)

    # =========================================================================
    # ZONE 11: Mary Jane Cream Leather Instep Strap + Tiny Warm Brass Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE_STRAP)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.36, np.abs(v - 0.50))) * 0.55, PAL["shoe_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.14, np.minimum(v, 1.0 - v))) * 0.75, PAL["shoe_ink"])
    # Crisp tiny warm-brass buckle accent near outer strap side (u in [0.76, 0.88])
    d_buck = np.maximum(np.abs(u - 0.82) - 0.055, np.abs(v - 0.50) - 0.34)
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.01, d_buck)) * 0.95, PAL["brass"])
    d_b_in = np.maximum(np.abs(u - 0.82) - 0.024, np.abs(v - 0.50) - 0.16)
    blend_rgb(sub, (1.0 - smoothstep(-0.008, 0.008, d_b_in)) * 0.88, PAL["shoe_mid"])

    # Save PNG cleanly
    old = bpy.data.images.get(out_path.stem)
    if old:
        bpy.data.images.remove(old)
    img = bpy.data.images.new(out_path.stem, width=size, height=size, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(canvas.ravel())
    img.filepath_raw = str(out_path)
    img.file_format = "PNG"
    img.save()
    return out_path


# -----------------------------------------------------------------------------
# Clean 3D Geometry + Exact Anatomical Bone Weighting Helpers
# -----------------------------------------------------------------------------

def bone_pos(arm: bpy.types.Object, name: str) -> Vector:
    b = arm.data.bones.get(name)
    return (arm.matrix_world @ b.head_local) if b is not None else Vector((0.0, 0.0, 1.0))


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def zone_uv(u01: float, v01: float, zone: tuple[tuple[float, float], tuple[float, float]]) -> tuple[float, float]:
    (u_min, u_max), (v_min, v_max) = zone
    u_local = u_min + (u_max - u_min) * (0.008 + 0.984 * _clamp01(u01))
    v_local = v_min + (v_max - v_min) * (0.008 + 0.984 * _clamp01(v01))
    return (0.5 + 0.5 * u_local, v_local)


def assign_weights(obj: bpy.types.Object, bone_names: list[str], weight_fn) -> None:
    vgs: dict[str, bpy.types.VertexGroup] = {}
    for bn in bone_names:
        vgs[bn] = obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)
    for v in obj.data.vertices:
        wdict: dict[str, float] = weight_fn(v.co)
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Hips"].add([v.index], 1.0, "REPLACE")
            continue
        for bn, w in wdict.items():
            if w > 1e-5 and bn in vgs:
                vgs[bn].add([v.index], w / total, "REPLACE")


def build_loft_mesh(
    name: str,
    rings_pts: list[list[Vector]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    closed_u: bool = True,
    taper_val: float = 0.0,
    v_coords: list[float] | None = None,
    cap_bottom: bool = False,
    cap_top: bool = False,
    per_ring_zones: list[tuple[tuple[float, float], tuple[float, float]]] | None = None,
    per_ring_tapers: list[float] | None = None,
) -> bpy.types.Object:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(rings_pts)
    nu = len(rings_pts[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings_pts]

    if v_coords is None:
        v_coords = [iv / float(max(1, nv - 1)) for iv in range(nv)]

    for iv in range(nv - 1):
        v0 = v_coords[iv]
        v1 = v_coords[iv + 1]
        cur_zone = per_ring_zones[iv] if per_ring_zones is not None else zone
        cur_taper = per_ring_tapers[iv] if per_ring_tapers is not None else taper_val
        u_steps = nu if closed_u else (nu - 1)
        for iu in range(u_steps):
            niu = (iu + 1) % nu
            u0 = iu / float(u_steps)
            u1 = (iu + 1) / float(u_steps)
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, cur_zone),
                zone_uv(u1, v0, cur_zone),
                zone_uv(u1, v1, cur_zone),
                zone_uv(u0, v1, cur_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - cur_taper)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.04, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.96, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    assign_weights(obj, bone_names, weight_fn)
    return obj


def build_ribbon_along_surface(
    name: str,
    spine: list[Vector],
    normals: list[Vector],
    half_widths: list[float],
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp closed flat cloth ribbon/placket/strap along a snapped 3D spine."""
    rings = []
    n = len(spine)
    profile = [
        (-1.00, -0.35),
        (-0.82,  0.65),
        (-0.35,  1.00),
        ( 0.35,  1.00),
        ( 0.82,  0.65),
        ( 1.00, -0.35),
        ( 0.60, -0.70),
        (-0.60, -0.70),
    ]
    for i, (pt, nrm, hw) in enumerate(zip(spine, normals, half_widths)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        n_ax = nrm - tang * nrm.dot(tang)
        if n_ax.length_squared < 1e-8:
            n_ax = Vector((0.0, -1.0, 0.0))
        n_ax.normalize()
        w_ax = tang.cross(n_ax).normalized()
        ring = [pt + w_ax * (wu * hw) + n_ax * (nv_p * thickness) for wu, nv_p in profile]
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def build_button_disc(
    name: str,
    center: Vector,
    normal: Vector,
    radius: float,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    nu: int = 14,
) -> bpy.types.Object:
    """Build a crisp beveled 3D round blouse button mapped radially to ZONE_BUTTONS."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(n_ax).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    ring_specs = [
        (0.95 * radius, -0.15 * thickness, 0.44),
        (1.00 * radius,  0.45 * thickness, 0.44),
        (0.84 * radius,  1.00 * thickness, 0.37),
        (0.55 * radius,  0.90 * thickness, 0.24),
    ]
    rings = []
    for r_k, h_k, uv_r in ring_specs:
        r_verts = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            p = center + u_ax * (math.cos(a) * r_k) + v_ax * (math.sin(a) * r_k) + n_ax * h_k
            r_verts.append((bm.verts.new(p), 0.50 + math.cos(a) * uv_r, 0.50 + math.sin(a) * uv_r))
        rings.append(r_verts)

    for ir in range(len(rings) - 1):
        for iu in range(nu):
            niu = (iu + 1) % nu
            v0, u0, w0 = rings[ir][iu]
            v1, u1, w1 = rings[ir][niu]
            v2, u2, w2 = rings[ir + 1][niu]
            v3, u3, w3 = rings[ir + 1][iu]
            f = bm.faces.new((v0, v1, v2, v3))
            for loop, (uu, vv) in zip(f.loops, ((u0, w0), (u1, w1), (u2, w2), (u3, w3))):
                loop[uv_layer].uv = zone_uv(uu, vv, zone)
                loop[taper_layer].uv = (1.0, 0.65)

    vc_front = bm.verts.new(center + n_ax * (0.86 * thickness))
    for iu in range(nu):
        niu = (iu + 1) % nu
        v0, u0, w0 = rings[-1][iu]
        v1, u1, w1 = rings[-1][niu]
        f = bm.faces.new((v0, v1, vc_front))
        for loop, (uu, vv) in zip(f.loops, ((u0, w0), (u1, w1), (0.50, 0.50))):
            loop[uv_layer].uv = zone_uv(uu, vv, zone)
            loop[taper_layer].uv = (1.0, 0.65)

    vc_back = bm.verts.new(center - n_ax * (0.15 * thickness))
    for iu in range(nu):
        niu = (iu + 1) % nu
        v0, _, _ = rings[0][niu]
        v1, _, _ = rings[0][iu]
        f = bm.faces.new((v0, v1, vc_back))
        for loop in f.loops:
            loop[uv_layer].uv = zone_uv(0.50, 0.50, zone)
            loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    assign_weights(obj, bone_names, weight_fn)
    return obj


def snap_pts_to_mesh(
    target_obj: bpy.types.Object,
    pts: list[Vector],
    offset: float,
    fallback_dir: Vector = Vector((0.0, -1.0, 0.0)),
) -> tuple[list[Vector], list[Vector]]:
    snapped: list[Vector] = []
    normals: list[Vector] = []
    for p in pts:
        ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_dir.normalized()
            if n_out.dot(fallback_dir) < -0.35:
                n_out = -n_out
            snapped.append(loc + n_out * offset)
            normals.append(n_out)
        else:
            n_out = fallback_dir.normalized()
            snapped.append(p)
            normals.append(n_out)
    return snapped, normals


def transfer_weights_from_obj(
    obj: bpy.types.Object,
    src_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = src_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# -----------------------------------------------------------------------------
# Main Garment Assembly: Blouse & Midi Skirt (`blouse-skirt`, woman -> woman+girl)
# -----------------------------------------------------------------------------

def build_blouse_skirt() -> dict[str, Any]:
    body_key = "woman"
    out_stem = "blouse-skirt"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = out_stem
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_blouse_skirt_atlas(template_atlas, atlas_path, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == out_stem), None)
    if cur_entry is not None:
        cur_col = ensure_collection("CurrentReference")
        cur_mat = create_anime_material(f"CurMat_{out_stem}", MODEL_PUBLIC_ROOT / cur_entry["atlas"], cel_shaded=True)
        cur_obj = import_anpm_as_mesh_object(
            MODEL_PUBLIC_ROOT / cur_entry["mesh"],
            name=f"Current_{out_stem}",
            bone_names=bone_names,
            armature_obj=arm,
            material=cur_mat,
            collection=cur_col,
        )
        cur_obj.hide_render = True
        cur_obj.hide_viewport = True

    outfit_col = ensure_collection("Outfit")

    p_hips = bone_pos(arm, "Hips")
    p_chest = bone_pos(arm, "Chest")
    p_head = bone_pos(arm, "Head")
    p_sh_l = bone_pos(arm, "LeftArm")
    p_el_l = bone_pos(arm, "LeftForearm")
    p_wr_l = bone_pos(arm, "LeftWrist")
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")

    hips_z = p_hips.z
    chest_z = p_chest.z
    head_z = p_head.z
    sh_z = p_sh_l.z
    neck_z = head_z - 0.044
    s = head_z / 1.3723

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head, Wrists, 2.8 cm
    #    tucked forearms, AND all 10 articulated fingers intact!)
    # -------------------------------------------------------------------------
    base_copy = mannequin.copy()
    base_copy.data = mannequin.data.copy()
    base_copy.name = f"{out_stem}_BaseSkin"
    uv0 = base_copy.data.uv_layers.get("UVMap")
    if uv0 is not None:
        for item in uv0.data:
            item.uv.x = item.uv.x * 0.5
    base_copy.data.materials.clear()
    base_copy.data.materials.append(mat)

    vg_names = {vg.index: vg.name for vg in base_copy.vertex_groups}
    vert_dom = []
    for v in base_copy.data.vertices:
        bn, bw = "", -1.0
        for g in v.groups:
            if g.weight > bw:
                bw, bn = g.weight, vg_names.get(g.group, "")
        vert_dom.append(bn)

    covered_bones = {
        "Hips", "Chest",
        "LeftArm", "RightArm",
        "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot",
    }
    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom in covered_bones:
            to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            # Keep 2.8 cm of BaseSkin forearm tucked cleanly inside the ivory wrist cuff!
            if c.z > p_wr_l.z + 0.028 * s:
                to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Female Body Profile & 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.014 * s
    body = AnimeBodyProfile(
        is_male=False,
        hips_z=hips_z,
        chest_z=chest_z,
        sh_z=sh_z,
        neck_z=neck_z,
        head_z=head_z,
        sh_half_x=sh_half_x,
        th_z=p_th_l.z,
        kn_z=p_kn_l.z,
        ft_z=p_ft_l.z,
    )

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so anime_face.py (which replaces Head > 0.92 inside u <= 0.50)
        # NEVER chops off the neck during woman -> girl refit!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.0355 * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.064 * s, -0.060 * s, 0.058 * s, 0.00),
        (neck_z - 0.020 * s, 0.048 * s, -0.044 * s, 0.044 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.02, -nk_r * 0.98, nk_r * 0.94, 0.44),
        (head_z - 0.012 * s, nk_r * 0.97, -nk_r * 0.97, nk_r * 0.91, 0.66),
        (head_z + 0.016 * s, nk_r * 0.94, -nk_r * 0.93, nk_r * 0.89, 0.84),
        (head_z + 0.046 * s, nk_r * 0.85, -nk_r * 0.81, nk_r * 0.81, 1.00),  # deep inside jaw/cranium!
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED SAGE-MINT BLOUSE + CONCENTRIC BLOUSON SLEEVES!
    # Built via `build_welded_top_with_sleeves` -> C-backed `bm.verts.layers.int`,
    # exact `Left == Right > 0` symmetry, 3-ring rounded anime deltoid shoulder dome,
    # ribcage rx strictly narrower than LeftArm.x (zero sleeve-torso clipping!),
    # and clean tucked waist entering the high-waisted mauve midi skirt!
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.098 * s     # ~1.070 (high-waisted midi skirt top edge)
    z_blouse_bot = hips_z + 0.032 * s    # tucked cleanly 6.6 cm inside the high skirt waistband!
    z_collar_top = neck_z + 0.012 * s    # crisp ivory stand-collar rim hugging NeckSkin

    def blouse_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.14) -> tuple[float, float, float]:
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.006 * s + extra_pad,
            ease_front=0.009 * s + extra_pad,
            ease_back=0.009 * s + extra_pad,
            waist_fill=waist_fill,
        )
        # Keep ribcage & waist lateral half-width strictly narrower than LeftArm.x!
        if z < sh_z - 0.045 * s:
            rx = min(rx, abs(p_sh_l.x) - 0.004 * s)
        return (yf, yb, rx)

    n_u = 48
    # Vertical rings 10..14 (4 steps) x 8 cols -> 2*(4+8) = 24-vert armhole welded 1-to-1 to sleeves!
    # Strictly monotonic z spacing interpolated cleanly between z_waist_top and sh_z - 0.078*s!
    z_arm_bot = sh_z - 0.078 * s
    def _lerp_z(t: float) -> float:
        return z_waist_top + (z_arm_bot - z_waist_top) * t

    # Spec: (v_uv, z_ring, extra_pad, wave_amt, drape_amt, waist_fill)
    v_levels = [
        (0.000, z_blouse_bot,             -0.008 * s, 0.0, 0.0, 0.04),  # 0 deeply tucked inside skirt
        (0.080, z_blouse_bot + 0.032 * s, -0.005 * s, 0.0, 0.0, 0.06),  # 1 inside skirt waistband
        (0.165, z_waist_top - 0.006 * s,  -0.002 * s, 0.1, 0.1, 0.08),  # 2 right inside skirt top rim
        (0.215, _lerp_z(0.06),             0.005 * s, 0.6, 0.35, 0.16), # 3 soft tucked blouson puff!
        (0.275, _lerp_z(0.18),             0.007 * s, 0.8, 0.50, 0.18), # 4 blouson gather peak
        (0.345, _lerp_z(0.32),             0.004 * s, 0.45, 0.35, 0.16),# 5 lower ribcage
        (0.420, _lerp_z(0.47),             0.003 * s, 0.20, 0.25, 0.14),# 6 mid ribcage
        (0.495, _lerp_z(0.62),             0.003 * s, 0.10, 0.20, 0.12),# 7 lower bust
        (0.565, _lerp_z(0.76),             0.003 * s, 0.0, 0.15, 0.10), # 8 bust apex
        (0.615, _lerp_z(0.88),             0.002 * s, 0.0, 0.10, 0.08), # 9 upper chest below armhole
        (0.655, z_arm_bot,                 0.002 * s, 0.0, 0.10, 0.08), # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.040 * s,          0.001 * s, 0.0, 0.0, 0.06),  # 11
        (0.815, sh_z - 0.004 * s,          0.001 * s, 0.0, 0.0, 0.04),  # 12
        (0.880, sh_z + 0.012 * s,          0.000 * s, 0.0, 0.0, 0.02),  # 13
        (0.925, sh_z + 0.024 * s,          0.000 * s, 0.0, 0.0, 0.00),  # 14 <- armhole top (shoulder slope)
        (0.955, neck_z + 0.003 * s,        0.000 * s, 0.0, 0.0, 0.00),  # 15 collar root
        (0.985, z_collar_top,              0.000 * s, 0.0, 0.0, 0.00),  # 16 ivory stand collar rim (+4 mm over NeckSkin)
        (1.000, z_collar_top - 0.006 * s,  0.000 * s, 0.0, 0.0, 0.00),  # 17 clean 90-deg inward return (tucked into NeckSkin)
    ]
    # Assert strictly monotonic z from ring 0 through ring 16 (prevents accidental 3D fold-over creases!)
    for idx_z in range(16):
        if v_levels[idx_z + 1][1] <= v_levels[idx_z][1]:
            raise RuntimeError(
                f"Non-monotonic blouse ring z between {idx_z} ({v_levels[idx_z][1]:.4f}) and {idx_z+1} ({v_levels[idx_z+1][1]:.4f})"
            )

    torso_rings = []
    torso_vs = []
    for iv_idx, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        if iv_idx == 15:
            # Smooth clavicle-to-neck transition right under the Peter Pan collar root
            rx, yf, yb = nk_r * 1.48, -nk_r * 1.42, nk_r * 1.32
        elif iv_idx == 16:
            # Crisp stand-collar outer crest (+4 mm clear of NeckSkin!)
            rx, yf, yb = nk_r * 1.15, -nk_r * 1.12, nk_r * 1.07
        elif iv_idx == 17:
            # Inward return tucked inside NeckSkin (OutlineTaper = 1.0!)
            rx, yf, yb = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
        else:
            yf, yb, rx = blouse_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
            # Keep bottom tucked rings cleanly inside the skirt waistband!
            if iv_idx <= 1:
                yf_w, yb_w, rx_w = body.torso_bounds(z_ring)
                rx = min(rx, rx_w - 0.002 * s)
                yf = max(yf, yf_w + 0.002 * s)
                yb = min(yb, yb_w - 0.002 * s)

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0024 * s * wave_amt * (0.65 * math.cos(8.0 * az + 0.3) + 0.35 * math.sin(12.0 * az))
                + 0.0016 * s * drape_amt * math.sin(6.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if iv_idx in (16, 17):
                # Subtle gentle front neck dip matching anatomical clavicle hollow
                z_cur -= 0.006 * s * (max(0.0, math.cos(az)) ** 1.6)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric softly gathered bishop/blouson blouse sleeves + snug ivory cuffs!
    sleeve_rings_by_side: dict[str, list[list[Vector]]] = {}
    sleeve_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = p_el - p_sh
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = p_wr - p_el
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        # Concentric soft feminine blouse sleeves:
        # snug ivory ribbed cuff (~0.025-0.029 m) -> softly puffed bishop gather above cuff (~0.047 m)
        # -> sleek airy mid-sleeve (~0.041 m) -> 3-ring rounded anime deltoid shoulder dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.020 * s, 0.000, 0.0, 0.0, None),  # tucked inner lip
            (p_el.lerp(p_wr, 0.985), 0.026 * s, 0.012, 0.0, 0.0, None),  # ivory cuff bottom rim
            (p_el.lerp(p_wr, 0.895), 0.028 * s, 0.088, 0.0, 0.0, None),  # ivory cuff mid
            (p_el.lerp(p_wr, 0.810), 0.030 * s, 0.162, 0.0, 0.0, None),  # ivory cuff top seam
            (p_el.lerp(p_wr, 0.775), 0.040 * s, 0.195, 0.5, 0.3, None),  # soft gather overhang
            (p_el.lerp(p_wr, 0.710), 0.046 * s, 0.255, 0.85, 0.5, None), # peak bishop puff!
            (p_el.lerp(p_wr, 0.610), 0.046 * s, 0.330, 0.65, 0.4, None),
            (p_el.lerp(p_wr, 0.470), 0.043 * s, 0.410, 0.35, 0.3, None),
            (p_el.lerp(p_wr, 0.280), 0.041 * s, 0.495, 0.2, 0.2, None),
            (p_el,                   0.040 * s, 0.580, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.041 * s, 0.670, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.042 * s, 0.750, 0.0, 0.1, None),
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.280), 0.044 * s, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.032 * s)), 0.045 * s, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.014 * s, 0.0, -0.022 * s)), 0.046 * s, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            upper_inner_ease = _sstep(0.55, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0018 * s * wave * (0.65 * math.cos(8.0 * a + 0.3) + 0.35 * math.sin(6.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 11.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_blouse_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, df, lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        tf = (co - pel).dot(df) / lf
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        if tf < -0.18:
            return {f"{side_name}Arm": 1.0}
        if tf < 0.18:
            t_el = _sstep(-0.18, 0.18, tf)
            return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
        if tf < 0.86:
            return {f"{side_name}Forearm": 1.0}
        # Cuff weighted 65% Forearm / 35% Wrist at the bottom rim for snug flexion!
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    blouse_obj = build_welded_top_with_sleeves(
        f"{out_stem}_BlouseWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_BLOUSE,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_blouse_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outline strictly on the hidden collar inward return (`v_uv >= 0.985`)
    # and deeply tucked bottom blouse hem (`v_uv <= 0.12`) so zero dark line pokes out!
    uv0_bl = blouse_obj.data.uv_layers.get("UVMap")
    uv1_bl = blouse_obj.data.uv_layers.get("OutlineTaper")
    if uv0_bl is not None and uv1_bl is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_BLOUSE
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.984)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.120)
        for poly in blouse_obj.data.polygons:
            us_p = [uv0_bl.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_bl.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4:
                if max(vs_p) >= v_top_cut or max(vs_p) <= v_bot_cut:
                    for li in poly.loop_indices:
                        uv1_bl.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. REFINED 3D DOUBLE-WALLED IVORY PETER PAN COLLAR (Surface-Snapped Above Blouse!)
    # Snaps EVERY ring cleanly onto `BlouseWhole`'s upper shoulder/clavicle surface and lifts
    # outward along surface normal (`+1.8 mm` underside, `+5.8..+7.5 mm` crisp domed upper wall)
    # so the entire twin-flap rounded Peter Pan collar rests 100% cleanly ON TOP of the blouse
    # across Front, 3/4, Side, AND Back views with ZERO green poke-through!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    n_cu = 56
    # First compute 5 smooth radial drape stations (t_r in [0.0 -> 1.0]) snapped directly to BlouseWhole!
    # Station 0 = collar root at neck base; Station 4 = outer rounded Peter Pan edge!
    collar_t_stations = [0.00, 0.25, 0.52, 0.78, 1.00]
    base_surf_pts: list[list[Vector]] = []
    base_surf_nrms: list[list[Vector]] = []

    for st_i, rt in enumerate(collar_t_stations):
        s_pts: list[Vector] = []
        s_nrms: list[Vector] = []
        for iu in range(n_cu):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_cu)
            abs_az = abs(az)
            # Classic charming twin-flap Peter Pan silhouette:
            # crisp V-notch at center front (az=0), broad rounded front petals (|az|~42 deg),
            # graceful sweep over shoulders (|az|~90 deg) and rounded back cape (|az|~180 deg)!
            notch_v = 1.0 - 0.80 * math.exp(-((abs_az / 0.22) ** 2.2))
            front_lobe = 1.0 + 0.30 * math.exp(-((abs_az - 0.65) / 0.44) ** 2)
            back_cape = 0.88 + 0.10 * math.exp(-(((math.pi - abs_az) / 0.65) ** 2))
            side_trim = 1.0 - 0.12 * math.exp(-((abs_az - 1.57) / 0.42) ** 2)
            flap_reach = notch_v * (front_lobe if abs_az < 1.57 else back_cape) * side_trim

            # Target radial distance & height over the clavicle/upper chest/back
            r_reach = rt * flap_reach
            # Neck root starts around r=0.044*s; outer petal reaches ~0.104*s over collarbone/upper chest!
            rad_x = nk_r * 1.18 + (0.064 * s) * r_reach
            rad_yf = nk_r * 1.16 + (0.068 * s) * r_reach
            rad_yb = nk_r * 1.10 + (0.064 * s) * r_reach
            z_probe = (z_collar_top - 0.003 * s) - (0.066 * s) * (r_reach ** 1.12)
            z_probe -= 0.006 * s * (max(0.0, math.cos(az)) ** 1.6) * (1.0 - 0.4 * rt)

            x_pr, y_pr = body.eval_torso_xy(az, -rad_yf, rad_yb, rad_x)
            # Push probe slightly outward/upward so closest_point_on_mesh hits the TOP surface of BlouseWhole!
            out_dir = Vector((math.sin(az) * 0.72, -math.cos(az) * 0.72, 0.70)).normalized()
            probe = Vector((x_pr, y_pr, z_probe)) + out_dir * (0.018 * s)
            ok, loc, nrm, _fi = blouse_obj.closest_point_on_mesh(probe)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else out_dir
                if n_out.dot(out_dir) < 0.0:
                    n_out = -n_out
                # Blend normal gently with smooth analytical outward-upward vector so collar flows silky smooth
                n_smooth = (n_out * 0.65 + out_dir * 0.35).normalized()
                s_pts.append(loc)
                s_nrms.append(n_smooth)
            else:
                s_pts.append(Vector((x_pr, y_pr, z_probe)))
                s_nrms.append(out_dir)

        # Gentle 2-pass circumferential smoothing + re-snap to BlouseWhole so Peter Pan silhouette is razor-smooth!
        for _ in range(2):
            sm_pts = []
            for iu in range(n_cu):
                p_prev = s_pts[(iu - 1) % n_cu]
                p_curr = s_pts[iu]
                p_next = s_pts[(iu + 1) % n_cu]
                avg = 0.25 * p_prev + 0.50 * p_curr + 0.25 * p_next
                cand = p_curr.lerp(avg, 0.42)
                ok, loc, _nrm, _fi = blouse_obj.closest_point_on_mesh(cand + s_nrms[iu] * (0.010 * s))
                sm_pts.append(loc if ok else cand)
            s_pts = sm_pts

        base_surf_pts.append(s_pts)
        base_surf_nrms.append(s_nrms)

    # Assemble closed double-walled Peter Pan collar from the 5 snapped surface stations:
    # Underside stations (1, 2, 3, 4 at +1.8 mm) -> Rolled Outer Lip (4 at +4.2 mm) ->
    # Luminous Upper Surface (4, 3, 2, 1, 0 at +5.8..+7.6 mm tapering neatly to +3.0 mm at collar root!)
    collar_layer_specs = [
        # (v_uv, station_idx, normal_offset, is_inner)
        (0.80, 1, 0.0018 * s, True),
        (0.48, 2, 0.0018 * s, True),
        (0.20, 3, 0.0018 * s, True),
        (0.05, 4, 0.0022 * s, True),
        (0.00, 4, 0.0044 * s, False),  # crisp 3.6 mm rolled edge lip
        (0.16, 3, 0.0068 * s, False),
        (0.45, 2, 0.0074 * s, False),
        (0.75, 1, 0.0066 * s, False),
        (1.00, 0, 0.0032 * s, False),  # tucks cleanly into neck stand collar!
    ]

    collar_rings = []
    collar_vs = []
    collar_zones = []
    collar_tapers = []
    for idx_c, (v_uv, st_i, n_off, is_in) in enumerate(collar_layer_specs):
        ring = [
            base_surf_pts[st_i][iu] + base_surf_nrms[st_i][iu] * n_off
            for iu in range(n_cu)
        ]
        collar_rings.append(ring)
        collar_vs.append(v_uv)
        if idx_c < len(collar_layer_specs) - 1:
            next_in = collar_layer_specs[idx_c + 1][3]
            if (is_in or next_in) and idx_c != 3:
                collar_zones.append(ZONE_COLLAR_IN)
                collar_tapers.append(1.0)
            else:
                collar_zones.append(ZONE_COLLAR)
                collar_tapers.append(0.18)

    build_loft_mesh(
        f"{out_stem}_PeterPanCollar",
        collar_rings,
        ZONE_COLLAR,
        outfit_col,
        mat,
        bone_names,
        w_chest_only,
        closed_u=True,
        taper_val=0.18,
        v_coords=collar_vs,
        per_ring_zones=collar_zones,
        per_ring_tapers=collar_tapers,
    )

    # -------------------------------------------------------------------------
    # 5. SURFACE-LOCKED IVORY FRONT PLACKET & 5 SCULPTED 3D PEARL-GOLD BUTTONS!
    # Snapped directly onto `BlouseWhole` via `closest_point_on_mesh` and weighted via `DATA_TRANSFER`!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    z_pl_top = z_collar_top - 0.022 * s
    z_pl_bot = z_waist_top - 0.004 * s
    n_pl = 14
    raw_pl = [Vector((0.0, -0.155 * s, z_pl_top + (z_pl_bot - z_pl_top) * (k / float(n_pl - 1)))) for k in range(n_pl)]
    pts_pl, nrms_pl = snap_pts_to_mesh(blouse_obj, raw_pl, offset=0.0014 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
    placket_obj = build_ribbon_along_surface(
        f"{out_stem}_FrontPlacket",
        pts_pl,
        nrms_pl,
        half_widths=[0.0145 * s] * n_pl,
        thickness=0.0022 * s,
        zone=ZONE_PLACKET,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_torso,
        taper_val=0.45,
    )
    transfer_weights_from_obj(placket_obj, blouse_obj, bone_names)

    bpy.context.view_layer.update()
    # 5 crisp 3D pearl-gold buttons evenly spaced down the ivory placket (matching blouse-skirt.png!)
    btn_fracs = (0.11, 0.30, 0.49, 0.68, 0.87)
    for idx_b, bf in enumerate(btn_fracs, start=1):
        z_b = z_pl_top + (z_pl_bot - z_pl_top) * bf
        probe = Vector((0.0, -0.165 * s, z_b))
        pts_b, nrms_b = snap_pts_to_mesh(placket_obj, [probe], offset=0.0008 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
        o_btn = build_button_disc(
            f"{out_stem}_Button_{idx_b}",
            center=pts_b[0],
            normal=nrms_b[0],
            radius=0.0088 * s,
            thickness=0.0040 * s,
            zone=ZONE_BUTTONS,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_torso,
            nu=14,
        )
        transfer_weights_from_obj(o_btn, blouse_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. DOUBLE-WALLED FLOWING PLEATED HIGH-WAISTED MIDI SKIRT!
    # High structured waistband -> flowing A-line mid-calf silhouette with 16 sculpted vertical
    # soft pleats + signature twin ivory hem stripes + single-color inner lining (`OutlineTaper = 1.0`)!
    # -------------------------------------------------------------------------
    z_wb_bot = z_waist_top - 0.038 * s
    z_skirt_hem = p_kn_l.lerp(p_ft_l, 0.54).z  # ~0.29 m (faithful mid-calf midi proportion!)

    n_su = 96  # 6 segments per pleat for silky rounded 16-pleat midi skirt curves!
    yf_hip_ref, yb_hip_ref, rx_hip_ref = body.torso_bounds(body.z_pelv_bot)

    # Spec: (v_uv, z, ex, ef, eb, flx, flf, flb, pleat_amp, is_lining)
    # Inner lining mirrors outer heights cleanly with >= 14 mm radial inset so it NEVER pokes through
    # even the deepest concave pleat troughs (`-0.0058*s - 0.0036*s`) at ANY height!
    skirt_specs = [
        # --- Clean Single-Color Inner Skirt Lining (OutlineTaper = 1.0, strictly inside outer wall!) ---
        (0.75, hips_z - 0.040 * s,         -0.002 * s, -0.002 * s, -0.001 * s, 0.032 * s, 0.030 * s, 0.020 * s, 0.00, True),
        (0.56, p_th_l.lerp(p_kn_l, 0.56).z, -0.004 * s, -0.004 * s, -0.003 * s, 0.082 * s, 0.078 * s, 0.058 * s, 0.00, True),
        (0.39, p_kn_l.z + 0.025 * s,       -0.005 * s, -0.005 * s, -0.004 * s, 0.112 * s, 0.104 * s, 0.084 * s, 0.00, True),
        (0.22, p_kn_l.lerp(p_ft_l, 0.22).z, -0.005 * s, -0.005 * s, -0.004 * s, 0.132 * s, 0.122 * s, 0.106 * s, 0.00, True),
        (0.06, z_skirt_hem + 0.044 * s,    -0.005 * s, -0.005 * s, -0.004 * s, 0.152 * s, 0.140 * s, 0.128 * s, 0.15, True),
        (0.02, z_skirt_hem + 0.008 * s,     0.002 * s,  0.002 * s,  0.004 * s, 0.164 * s, 0.152 * s, 0.140 * s, 0.72, True),
        # --- Crisp 4.5 mm Rolled Hem Bottom Lip ---
        (0.00, z_skirt_hem,                0.011 * s, 0.011 * s, 0.013 * s, 0.174 * s, 0.162 * s, 0.150 * s, 1.00, False),
        # --- Dense Flowing Pleated Outer Midi Skirt (smooth bending across hip, thigh & knee!) ---
        (0.06, z_skirt_hem + 0.044 * s,    0.011 * s, 0.011 * s, 0.013 * s, 0.164 * s, 0.153 * s, 0.140 * s, 0.96, False),
        (0.14, z_skirt_hem + 0.100 * s,    0.011 * s, 0.011 * s, 0.013 * s, 0.152 * s, 0.142 * s, 0.128 * s, 0.90, False),
        (0.22, p_kn_l.lerp(p_ft_l, 0.22).z, 0.011 * s, 0.011 * s, 0.013 * s, 0.142 * s, 0.134 * s, 0.118 * s, 0.84, False),
        (0.31, p_kn_l.z - 0.028 * s,       0.011 * s, 0.011 * s, 0.013 * s, 0.132 * s, 0.124 * s, 0.106 * s, 0.76, False),
        (0.39, p_kn_l.z + 0.025 * s,       0.011 * s, 0.011 * s, 0.013 * s, 0.122 * s, 0.116 * s, 0.096 * s, 0.68, False),
        (0.47, p_kn_l.z + 0.085 * s,       0.011 * s, 0.011 * s, 0.013 * s, 0.112 * s, 0.108 * s, 0.084 * s, 0.60, False),
        (0.56, p_th_l.lerp(p_kn_l, 0.56).z, 0.010 * s, 0.010 * s, 0.012 * s, 0.098 * s, 0.096 * s, 0.070 * s, 0.50, False),
        (0.65, p_th_l.lerp(p_kn_l, 0.34).z, 0.010 * s, 0.010 * s, 0.012 * s, 0.078 * s, 0.076 * s, 0.056 * s, 0.40, False),
        (0.73, p_th_l.z - 0.068 * s,       0.010 * s, 0.010 * s, 0.012 * s, 0.056 * s, 0.054 * s, 0.040 * s, 0.30, False),
        (0.80, hips_z - 0.024 * s,         0.010 * s, 0.009 * s, 0.011 * s, 0.024 * s, 0.022 * s, 0.018 * s, 0.18, False),
        (0.86, hips_z + 0.025 * s,         0.010 * s, 0.009 * s, 0.010 * s, 0.006 * s, 0.005 * s, 0.006 * s, 0.08, False),
        # --- Structured High Waistband (hugs neatly over tucked blouse with crisp waist cinch!) ---
        (0.885, z_wb_bot,                  0.010 * s, 0.010 * s, 0.011 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.02, False),
        (0.945, z_wb_bot + 0.019 * s,      0.010 * s, 0.011 * s, 0.011 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        (1.000, z_waist_top,               0.010 * s, 0.011 * s, 0.011 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        # --- Clean Inward Top Waistband Return (hugs BlouseWhole tucked waist, OutlineTaper = 1.0!) ---
        (0.990, z_waist_top - 0.004 * s,  -0.002 * s, -0.002 * s, -0.002 * s, 0.0, 0.0, 0.0, 0.00, True),
    ]

    skirt_rings = []
    skirt_vs = []
    skirt_zones = []
    skirt_tapers = []

    for idx_s, (v_uv, z_r, ex, ef, eb, flx, flf, flb, p_amp, is_lin) in enumerate(skirt_specs):
        if z_r < body.z_pelv_bot:
            yf_b, yb_b, rx_b = yf_hip_ref, min(yb_hip_ref, 0.100 * s), rx_hip_ref
        else:
            yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.14)
            if z_r < hips_z + 0.05 * s:
                yb_b = min(yb_b, 0.102 * s)

        rx_cur = rx_b + ex + flx
        yf_cur = yf_b - ef - flf
        yb_cur = yb_b + eb + flb

        ring = []
        for iu in range(n_su):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_su)
            # 16 crisp sculpted vertical midi pleats + subtle broad fluid drape wave!
            pleat = (
                0.0025 * s * p_amp * math.cos(16.0 * az)
                + 0.0014 * s * p_amp * math.cos(6.0 * az + 0.35)
            )
            x_p, y_p = body.eval_torso_xy(az, yf_cur - pleat, yb_cur + pleat, rx_cur + pleat)
            # Gentle graceful hemline wave matching pleats
            dz = 0.0016 * s * p_amp * math.cos(16.0 * az) if (v_uv < 0.15 and not is_lin) else 0.0
            ring.append(Vector((x_p, y_p, z_r + dz)))

        skirt_rings.append(ring)
        skirt_vs.append(v_uv)
        if idx_s < len(skirt_specs) - 1:
            next_is_lin = skirt_specs[idx_s + 1][9]
            if is_lin or next_is_lin:
                if idx_s == 5:
                    skirt_zones.append(ZONE_SKIRT)
                    skirt_tapers.append(0.0)
                else:
                    skirt_zones.append(ZONE_SKIRT_LINING)
                    skirt_tapers.append(1.0)
            else:
                skirt_zones.append(ZONE_SKIRT)
                skirt_tapers.append(0.0)

    def w_midi_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.025 * s, max_drop=0.96,
            fb_half_span=0.045, ramp_len=0.12,
        )

    build_loft_mesh(
        f"{out_stem}_MidiSkirt",
        skirt_rings,
        ZONE_SKIRT,
        outfit_col,
        mat,
        bone_names,
        w_midi_skirt,
        closed_u=True,
        taper_val=0.0,
        v_coords=skirt_vs,
        per_ring_zones=skirt_zones,
        per_ring_tapers=skirt_tapers,
    )

    # -------------------------------------------------------------------------
    # 7. ENCLOSED MODEST SAFETY UNDER-SHORTS (Welded Bifurcated, Left == Right > 0!)
    # Concealed cleanly high inside the midi skirt (`OutlineTaper = 1.0`).
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_us_top = hips_z + 0.028 * s
    z_us_hem = p_th_l.lerp(p_kn_l, 0.44).z

    n_pw = 24
    pelv_zs = [
        z_crotch,
        z_crotch + (z_us_top - z_crotch) * 0.35,
        z_crotch + (z_us_top - z_crotch) * 0.70,
        z_us_top,
    ]
    pelv_vs = [0.00, 0.35, 0.70, 1.00]
    pelv_rings = []
    for z in pelv_zs:
        yf, yb, rx = body.torso_draped(z, ease_x=0.004 * s, ease_front=0.004 * s, ease_back=0.006 * s, waist_fill=0.0)
        pelv_rings.append([
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / float(n_pw), yf, yb, rx), z))
            for iu in range(n_pw)
        ])

    p_cf = pelv_rings[0][n_pw // 2]
    p_cb = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_cf.lerp(p_cb, t_c)
        pt_c.z -= 0.012 * s * math.sin(t_c * math.pi)
        crotch_bridge_pts.append(pt_c)

    us_leg_rings_by_side: dict[str, list[list[Vector]]] = {}
    us_leg_vs_by_side: dict[str, list[float]] = {}
    leg_bones_by_side: dict[str, tuple[Vector, Vector, Vector]] = {}

    for side in ("Left", "Right"):
        p_th = bone_pos(arm, f"{side}Thigh")
        p_kn = bone_pos(arm, f"{side}Leg")
        p_ft = bone_pos(arm, f"{side}Foot")
        sgn = 1.0 if p_th.x >= 0.0 else -1.0
        leg_bones_by_side[side] = (p_th, p_kn, p_ft)

        def leg_bone_center(z_q: float, pth=p_th, pkn=p_kn, pft=p_ft) -> Vector:
            if z_q >= pkn.z:
                t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
                return pkn.lerp(pth, t)
            t = _clamp01((z_q - pft.z) / max(0.05, pkn.z - pft.z))
            return pft.lerp(pkn, t)

        us_levels = [
            (z_us_hem,            -0.002 * s, -0.002 * s, 0.001 * s, 0.00),
            (z_us_hem + 0.025 * s, -0.002 * s, -0.002 * s, 0.001 * s, 0.25),
            (z_crotch - 0.055 * s, -0.001 * s, -0.001 * s, 0.001 * s, 0.55),
            (z_crotch - 0.032 * s, 0.000 * s, 0.000 * s, 0.002 * s, 0.78),
            (z_crotch - 0.014 * s, 0.000 * s, 0.000 * s, 0.002 * s, 0.92),
        ]
        l_rings = []
        l_vs = []
        for z_l, ex, ef, eb, v_uv in us_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            l_rings.append([
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 24.0) * rx_d,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 24.0) * ry_h, z_l))
                for iu in range(24)
            ])
            l_vs.append(v_uv)

        us_leg_rings_by_side[side] = l_rings
        us_leg_vs_by_side[side] = l_vs

    def w_undershorts(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = hips_z - 0.005 * s
        z_hip_lo = z_crotch - 0.115 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.004 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        side_n = region
        if co.z > z_hip_lo:
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        return {f"{side_n}Thigh": 1.0}

    build_welded_bottoms(
        f"{out_stem}_UnderShorts",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=us_leg_rings_by_side,
        leg_vs_by_side=us_leg_vs_by_side,
        pelvis_zone=ZONE_UNDERSHORTS,
        leg_zone=ZONE_UNDERSHORTS,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_undershorts,
        taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 8. ANATOMICAL S-CURVE BARE LEGS (-1.4 cm ANKLE TUCK!), BARE INSTEP &
    #    VINTAGE IVORY/CREAM MARY JANES WITH 3D INSTEP STRAP & BRASS BUCKLE!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_th, p_kn, p_ft = leg_bones_by_side[side]
        sgn = 1.0 if p_th.x >= 0.0 else -1.0

        def leg_bone_center_s(z_q: float, pth=p_th, pkn=p_kn, pft=p_ft) -> Vector:
            if z_q >= pkn.z:
                t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
                return pkn.lerp(pth, t)
            t = _clamp01((z_q - pft.z) / max(0.05, pkn.z - pft.z))
            return pft.lerp(pkn, t)

        def make_bare_leg_weight_fn(side_name=side, pkn=p_kn, pft=p_ft):
            def w_bl(co: Vector) -> dict[str, float]:
                if co.z > pkn.z + 0.055 * s:
                    return {f"{side_name}Thigh": 1.0}
                if co.z > pkn.z - 0.055 * s:
                    t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
                    return {f"{side_name}Thigh": 1.0 - t_kn, f"{side_name}Leg": t_kn}
                if co.z > pft.z + 0.042 * s:
                    return {f"{side_name}Leg": 1.0}
                if co.z <= pft.z + 0.002 * s:
                    # -1.4 cm ankle tuck stays 100% Foot inside the Mary Jane collar!
                    return {f"{side_name}Foot": 1.0}
                t_ft = _sstep(pft.z + 0.042 * s, pft.z + 0.002 * s, co.z)
                return {f"{side_name}Leg": 1.0 - t_ft, f"{side_name}Foot": t_ft}
            return w_bl

        # (a) Sleek Anatomical S-Curve Bare Anime Legs with -1.4 cm ankle tuck into shoe!
        bare_zs = [
            p_ft.z - 0.014 * s,  # -1.4 cm ankle tuck inside Mary Jane collar at 100% Foot!
            p_ft.z + 0.008 * s,
            p_ft.z + 0.055 * s,
            p_ft.z + 0.125 * s,
            p_ft.z + 0.205 * s,
            p_ft.z + 0.285 * s,
            p_kn.z - 0.055 * s,
            p_kn.z,
            p_kn.z + 0.055 * s,
            p_th.lerp(p_kn, 0.72).z,
            p_th.lerp(p_kn, 0.56).z,
            p_th.lerp(p_kn, 0.36).z,
        ]
        bare_rings = []
        bare_vs = []
        for idx_b, z_b in enumerate(bare_zs):
            bc = leg_bone_center_s(z_b)
            yf_l, yb_l, rx_l = body.leg_bounds(z_b)
            yc = 0.5 * (yf_l + yb_l)
            ry_h = 0.5 * (yb_l - yf_l)
            bare_rings.append([
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_l,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h, z_b))
                for iu in range(22)
            ])
            bare_vs.append(0.10 + 0.45 * (idx_b / float(len(bare_zs) - 1)))

        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # (b) Compact Bare Instep Foot Core (fills the open Mary Jane top cutout cleanly, 100% Foot!)
        def make_foot_only_w(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        instep_levels = [
            (0.016 * s, 0.032 * s, 0.092 * s, 0.032 * s, 0.20),
            (0.030 * s, 0.033 * s, 0.088 * s, 0.033 * s, 0.30),
            (0.044 * s, 0.031 * s, 0.068 * s, 0.032 * s, 0.40),
            (0.058 * s, 0.029 * s, 0.044 * s, 0.031 * s, 0.48),
            (p_ft.z + 0.008 * s, 0.028 * s, 0.029 * s, 0.030 * s, 0.54),
        ]
        instep_rings = []
        instep_vs = []
        for z_f, rx_f, ry_ff, ry_fb, v_uv in instep_levels:
            ring = []
            for iu in range(18):
                az = -math.pi + (2.0 * math.pi * iu) / 18.0
                cf = math.cos(az)
                ry = ry_ff if cf >= 0.0 else ry_fb
                ring.append(Vector((p_ft.x + math.sin(az) * rx_f, p_ft.y - cf * ry, z_f)))
            instep_rings.append(ring)
            instep_vs.append(v_uv)

        instep_obj = build_loft_mesh(
            f"{out_stem}_BareInstep_{side}", instep_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_foot_only_w(), closed_u=True, taper_val=0.35, v_coords=instep_vs,
            cap_bottom=True,
        )

        # (c) Vintage Ivory/Cream Mary Jane Shoe Shell (sculpted almond toe, scooped instep opening,
        #     warm taupe outsole & subtle low heel, clean inward rim!)
        shoe_levels = [
            (0.000 * s, 0.039 * s, 0.130 * s, 0.042 * s, 0.02, False),
            (0.008 * s, 0.047 * s, 0.144 * s, 0.048 * s, 0.12, False),
            (0.017 * s, 0.048 * s, 0.146 * s, 0.049 * s, 0.24, False),  # top of taupe sole welt
            (0.032 * s, 0.047 * s, 0.140 * s, 0.048 * s, 0.48, False),  # rounded almond toe vamp
            (0.047 * s, 0.043 * s, 0.118 * s, 0.046 * s, 0.72, False),  # upper shoe wall
            (0.062 * s, 0.039 * s, 0.088 * s, 0.043 * s, 0.85, False),  # scooped Mary Jane rim!
            (0.056 * s, 0.034 * s, 0.078 * s, 0.037 * s, 0.94, True),   # clean inward rim return (tucked into instep)
        ]
        shoe_rings = []
        shoe_vs = []
        shoe_tapers = []
        for idx_sh, (z_l, rx, ry_f, ry_b, v_uv, is_in) in enumerate(shoe_levels):
            ring = []
            for iu in range(22):
                az = -math.pi + (2.0 * math.pi * iu) / 22.0
                cf = math.cos(az)
                sa = abs(math.sin(az))
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                # Slight graceful toe-spring along bottom outsole
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.4
                # Scooped Mary Jane vamp cutout on top rim (dips cleanly over front/sides, higher at heel!)
                if idx_sh >= 4:
                    t_rim = 1.0 if idx_sh >= 5 else 0.45
                    scoop_f = (0.015 * s * max(0.0, cf) ** 1.3 + 0.010 * s * (sa ** 1.8)) * t_rim
                    heel_lift = 0.008 * s * (max(0.0, -cf) ** 1.4) * t_rim
                    z_cur = z_cur - scoop_f + heel_lift
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)
            if idx_sh < len(shoe_levels) - 1:
                shoe_tapers.append(1.0 if (is_in or shoe_levels[idx_sh + 1][5]) else 0.0)

        build_loft_mesh(
            f"{out_stem}_MaryJane_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_foot_only_w(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True, per_ring_tapers=shoe_tapers,
        )

        # (d) Crisp 3D Mary Jane Instep Strap arching cleanly over BareInstep (tucked into shoe walls!)
        bpy.context.view_layer.update()
        raw_mj = []
        n_mj = 11
        for k in range(n_mj):
            t = k / float(n_mj - 1)
            # Run from inner side -> outer side so buckle UV (u ~ 0.82) sits on OUTER side of BOTH feet!
            ang = -math.pi * 0.50 + math.pi * t
            xs_p = p_ft.x + sgn * math.sin(ang) * (0.042 * s)
            ys_p = p_ft.y - (0.056 * s + 0.006 * s * math.cos(ang))
            zs_p = 0.036 * s + (0.028 * s) * (math.cos(ang) ** 0.72)
            raw_mj.append(Vector((xs_p, ys_p, zs_p)))
        pts_mj, nrms_mj = snap_pts_to_mesh(instep_obj, raw_mj, offset=0.0020 * s, fallback_dir=Vector((0.0, -0.3, 1.0)))
        # Anchor ends neatly inside left/right walls of the Mary Jane upper
        pts_mj[0] = Vector((p_ft.x - sgn * 0.040 * s, p_ft.y - 0.054 * s, 0.034 * s))
        pts_mj[-1] = Vector((p_ft.x + sgn * 0.040 * s, p_ft.y - 0.054 * s, 0.034 * s))
        build_ribbon_along_surface(
            f"{out_stem}_MaryJaneStrap_{side}",
            pts_mj,
            nrms_mj,
            half_widths=[0.0080 * s] * n_mj,
            thickness=0.0024 * s,
            zone=ZONE_SHOE_STRAP,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=make_foot_only_w(),
            taper_val=0.18,
        )

    # -------------------------------------------------------------------------
    # 9. MANDATORY PHASE 2 AUDITS (Limb Symmetry, Neck Cap, 10 Fingers Intact!)
    # -------------------------------------------------------------------------
    bone_counts: dict[str, int] = {}
    per_obj_counts: dict[str, dict[str, int]] = {}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vmap = {vg.index: vg.name for vg in obj.vertex_groups}
        oc: dict[str, int] = {}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 0.01:
                    bn = vmap[g.group]
                    bone_counts[bn] = bone_counts.get(bn, 0) + 1
                    oc[bn] = oc.get(bn, 0) + 1
        per_obj_counts[obj.name] = oc

    symmetry_report: dict[str, dict[str, Any]] = {}
    for base in ("Arm", "Forearm", "Wrist", "Thigh", "Leg", "Foot"):
        lc = bone_counts.get(f"Left{base}", 0)
        rc = bone_counts.get(f"Right{base}", 0)
        symmetry_report[base] = {"Left": lc, "Right": rc, "exact": (lc > 0 and lc == rc)}
        if lc == 0 or lc != rc:
            details = {k: (v.get(f"Left{base}", 0), v.get(f"Right{base}", 0)) for k, v in per_obj_counts.items() if v.get(f"Left{base}", 0) or v.get(f"Right{base}", 0)}
            raise RuntimeError(f"Limb symmetry audit failed on {base}: Left={lc}, Right={rc} per_obj={details}")

    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    vg_head = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = 0.0
    if vg_head is not None:
        for v in neck_obj.data.vertices:
            for g in v.groups:
                if g.group == vg_head.index and g.weight > max_neck_head_w:
                    max_neck_head_w = g.weight
    if max_neck_head_w > 0.89:
        raise RuntimeError(f"NeckSkin Head weight cap violated: max={max_neck_head_w:.3f} > 0.88")

    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    preserved_finger_bones = sum(1 for bn in finger_bones if bone_counts.get(bn, 0) > 0)
    if preserved_finger_bones < 10:
        raise RuntimeError(f"Finger bones missing in BaseSkin! Found only {preserved_finger_bones}/{len(finger_bones)}")

    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "symmetry": symmetry_report,
        "maxNeckHeadWeight": round(max_neck_head_w, 4),
        "preservedFingerBones": preserved_finger_bones,
    }


def main() -> None:
    res = build_blouse_skirt()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "blouse-skirt", "built": [res]}))


if __name__ == "__main__":
    main()
