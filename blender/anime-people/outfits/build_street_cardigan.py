"""Dedicated Phase 2 High-Craft Authoring Script: Cardigan & Pleats (slot: `street-cardigan`).

Upgrades `street-cardigan` to HoYoverse Phase 2 quality while faithfully preserving its
unmistakable in-game color palette and silhouette:
  - Chunky cozy warm-charcoal/espresso heather cropped knit cardigan (`CardiganWhole`) with
    vertical cable/rib knit texture, softly puffed concentric bishop sleeves, snug ribbed
    cuffs & hem, 3D raised ribbed V-neck placket (`CardiganPlacket`), and 3 sculpted 3D
    amber-tortoiseshell horn buttons (`CardiganButton_1..3`).
  - Compact crisp warm-ivory collared inner shirt (`InnerShirt` strictly inside the V-opening
    footprint — 0 intrusion / 0 back poke) topped with a sculpted 3D double-walled pointed
    shirt collar (`ShirtCollar`, single-color underside `OutlineTaper = 1.0`).
  - Crisp 20-pleat warm-oatmeal/khaki knife-pleated commuter skirt (`PleatedSkirt`) with
    strictly-inset single-color inner lining (`OutlineTaper = 1.0`), smooth `Hips -> Thigh -> Leg`
    walking drape, and enclosed modest welded `UnderShorts` (`OutlineTaper = 1.0`).
  - Sleek anatomical S-curve bare shins, warm-ivory ribbed collegiate crew socks (`-1.4 cm`
    ankle tuck at 100% Foot), and classic espresso-brown leather penny loafers with sculpted
    3D saddle keeper straps.
  - Female-only (2 bodies: `woman`, `girl` -> `street-cardigan.blend`, `street-cardigan_atlas.png`).
  - NO baked bag on torso, NO headwear.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_street_cardigan.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/street-cardigan.blend
  npm run blender:export-outfit -- --outfit street-cardigan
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


# Faithful `street-cardigan` palette elevated with rich HoYoverse knit & cel contrast
PAL = {
    # Cozy chunky warm charcoal-espresso heather knit cardigan (lifted matte, never dead black!)
    "card_lit": hex_rgb("#625C62"),
    "card_mid": hex_rgb("#4B464C"),
    "card_shd": hex_rgb("#332F35"),
    "card_rib": hex_rgb("#3E393F"),
    "card_lining": hex_rgb("#3B363C"),
    "card_ink": hex_rgb("#1E1B20"),
    # Crisp warm ivory/cream collared inner shirt
    "shirt_lit": hex_rgb("#FAF8F2"),
    "shirt_mid": hex_rgb("#EFECE3"),
    "shirt_shd": hex_rgb("#D2CFC4"),
    "shirt_lining": hex_rgb("#DFDCD1"),
    "shirt_ink": hex_rgb("#6F6D64"),
    # Warm amber-tortoiseshell horn cardigan buttons
    "btn_rim": hex_rgb("#5A3A22"),
    "btn_face": hex_rgb("#A67444"),
    "btn_hi": hex_rgb("#DFB784"),
    "btn_ink": hex_rgb("#362012"),
    # Crisp warm oatmeal / soft khaki-beige knife-pleated skirt (matching street-cardigan.png!)
    "skirt_lit": hex_rgb("#D2CBB3"),
    "skirt_mid": hex_rgb("#BAB195"),
    "skirt_shd": hex_rgb("#938B70"),
    "skirt_deep": hex_rgb("#736B53"),
    "skirt_lining": hex_rgb("#9E967B"),
    "skirt_ink": hex_rgb("#4C4635"),
    # Modest enclosed safety under-shorts
    "shorts_lit": hex_rgb("#F4F2EB"),
    "shorts_mid": hex_rgb("#E8E4D9"),
    "shorts_shd": hex_rgb("#CFC9BA"),
    # Crisp ivory ribbed crew socks with subtle charcoal & oatmeal collegiate stripes
    "sock_lit": hex_rgb("#F9F7F1"),
    "sock_mid": hex_rgb("#EEEBE2"),
    "sock_shd": hex_rgb("#CFCBC0"),
    "sock_ink": hex_rgb("#78746A"),
    # Classic rich espresso-chestnut leather penny loafers
    "loafer_lit": hex_rgb("#684839"),
    "loafer_mid": hex_rgb("#4D3327"),
    "loafer_shd": hex_rgb("#321F17"),
    "loafer_ink": hex_rgb("#1B100C"),
    "loafer_sole": hex_rgb("#261A15"),
    "loafer_welt": hex_rgb("#78563E"),
    "loafer_inside": hex_rgb("#3C271E"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Full-width skirt zone (1024x901 px = 51 px/pleat) matches upper cardigan texel sharpness 1:1!
ZONE_CARDIGAN = ((0.00, 1.00), (0.74, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.44, 0.74))
ZONE_PLACKET = ((0.42, 0.56), (0.62, 0.74))
ZONE_SHIRT = ((0.56, 0.68), (0.62, 0.74))
ZONE_COLLAR = ((0.68, 0.80), (0.62, 0.74))
ZONE_COLLAR_IN = ((0.80, 0.86), (0.62, 0.74))
ZONE_BUTTONS = ((0.86, 0.93), (0.62, 0.74))
ZONE_SKIN = ((0.93, 1.00), (0.62, 0.74))
ZONE_SKIRT_LINING = ((0.42, 0.54), (0.53, 0.62))
ZONE_UNDERSHORTS = ((0.54, 0.74), (0.53, 0.62))
ZONE_SOCK = ((0.74, 1.00), (0.53, 0.62))
ZONE_LOAFER = ((0.42, 0.80), (0.44, 0.53))
ZONE_LOAFER_STRAP = ((0.80, 1.00), (0.44, 0.53))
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
# 2048x2048 High-Craft Cozy Knit & Pleated Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_cardigan_atlas(
    base_atlas_path: Path,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse cozy knit + crisp pleated skirt cel atlas."""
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
    # ZONE 1: Chunky Cozy Warm-Charcoal Knit Cardigan Torso
    # u=0.50 FRONT CENTER, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CARDIGAN)
    sub[..., :3] = PAL["card_mid"]
    sub[..., 3] = 1.0

    # 1. Broad cozy matte-knit form lighting (lifted upper chest/back + rich side depth)
    chest_hi = smoothstep(0.24, 0.88, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.06, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.65, PAL["card_lit"])
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.14, 0.86, v)
    blend_rgb(sub, side_ao * 0.58, PAL["card_shd"])

    # 2. Chunky Vertical Fisherman-Rib & Subtle Cable-Twist Knit Pattern!
    in_knit_body = smoothstep(0.148, 0.158, v)
    knit_col = np.cos(u * 38.0 * math.pi * 2.0)
    # Subtle soft horizontal knit stitch courses (`sin` clamped via np.maximum(0.0, ...)!)
    stitch_course = np.maximum(0.0, np.sin((v * 82.0 + 0.25 * np.sin(u * 38.0 * math.pi * 2.0)) * math.pi * 2.0))
    blend_rgb(sub, smoothstep(0.15, 0.88, knit_col) * in_knit_body * 0.26, PAL["card_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, knit_col) * in_knit_body * 0.36, PAL["card_shd"])
    blend_rgb(sub, stitch_course * in_knit_body * 0.08, PAL["card_lit"])

    # Cozy braided cable-knit accent columns flanking the front placket & center back!
    for u_cab in (0.395, 0.605, 0.085, 0.915):
        du_c = np.abs(u - u_cab)
        in_cab = (1.0 - smoothstep(0.016, 0.024, du_c)) * in_knit_body * (1.0 - smoothstep(0.86, 0.94, v))
        twist_a = np.cos((v * 14.0 + (u - u_cab) * 28.0) * math.pi * 2.0)
        twist_b = np.cos((v * 14.0 - (u - u_cab) * 28.0) * math.pi * 2.0)
        cab_hi = np.maximum(smoothstep(0.25, 0.88, twist_a), smoothstep(0.25, 0.88, twist_b)) * in_cab
        cab_sh = (1.0 - smoothstep(-0.30, 0.20, np.maximum(twist_a, twist_b))) * in_cab
        blend_rgb(sub, cab_hi * 0.32, PAL["card_lit"])
        blend_rgb(sub, cab_sh * 0.45, PAL["card_shd"])

    # Tailored subtle front-hip knit welt pockets (cozy detail without any bag!)
    for u_pk_a, u_pk_b in ((0.335, 0.435), (0.565, 0.665)):
        d_pw = _sd_segment(u, v, u_pk_a, 0.285, u_pk_b, 0.285)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.014, d_pw)) * 0.72, PAL["card_rib"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(d_pw - 0.011))) * 0.78, PAL["card_ink"])

    # 3. HoYoverse Soft Knit Cel Folds (armpit diagonal tension + relaxed blouson drape above rib hem!)
    paint_cel_fold(sub, u, v, (0.285, 0.68), (0.340, 0.58), (0.405, 0.47),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.38, ink_strength=0.68,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.64, 0.62, 0.68), highlight_tint=(1.18, 1.17, 1.18))
    paint_cel_fold(sub, u, v, (0.715, 0.68), (0.660, 0.58), (0.595, 0.47),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.38, ink_strength=0.68,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.64, 0.62, 0.68), highlight_tint=(1.18, 1.17, 1.18))
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.160, 0.52), (0.100, 0.38),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.60,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.66, 0.64, 0.70), highlight_tint=(1.15, 1.14, 1.15))
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.840, 0.52), (0.900, 0.38),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.60,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.66, 0.64, 0.70), highlight_tint=(1.15, 1.14, 1.15))

    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.152, v_top=0.34, num_pleats=9, phase_offset=0.35,
        shadow_strength=0.45, highlight_strength=0.32, ink_rgb=PAL["card_ink"],
        shadow_tint=(0.65, 0.63, 0.69), highlight_tint=(1.16, 1.15, 1.16), ink_strength=0.52,
    )

    # 4. Chunky Knit Ribbed Cropped Bottom Hem Band (v in [0.00, 0.152])!
    in_rib = 1.0 - smoothstep(0.148, 0.156, v)
    blend_rgb(sub, in_rib, PAL["card_rib"])
    rib_w = np.cos(u * 30.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.12, 0.85, rib_w) * in_rib * 0.36, PAL["card_lit"])
    blend_rgb(sub, smoothstep(-0.12, -0.82, rib_w) * in_rib * 0.52, PAL["card_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, rib_w) * in_rib * 0.72, PAL["card_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.152, v) * in_rib * 0.45, PAL["card_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.152))) * 0.85, PAL["card_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.85, PAL["card_ink"])

    # Soft brushed wool-knit heather micro-weave!
    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=165.0, weave_freq_v=145.0, fleece_mottle=0.022, seed=17)

    # =========================================================================
    # ZONE 2: Chunky Cozy Puffed Knit Cardigan Sleeves + Snug Ribbed Cuffs
    # u=0.50 OUTER ARM; v=0.00 cuff -> v=1.00 shoulder
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["card_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.84, v)
    blend_rgb(sub, outer_hi * 0.62, PAL["card_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.56, PAL["card_shd"])

    # Matching chunky vertical knit ribbing on sleeves!
    in_slv_body = smoothstep(0.156, 0.166, v)
    s_knit = np.cos(u * 22.0 * math.pi * 2.0)
    s_course = np.maximum(0.0, np.sin((v * 70.0 + 0.25 * np.sin(u * 22.0 * math.pi * 2.0)) * math.pi * 2.0))
    blend_rgb(sub, smoothstep(0.15, 0.88, s_knit) * in_slv_body * 0.25, PAL["card_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, s_knit) * in_slv_body * 0.36, PAL["card_shd"])
    blend_rgb(sub, s_course * in_slv_body * 0.08, PAL["card_lit"])

    # Cozy elbow compression folds + puffy bishop-knit gather above ribbed wrist cuff!
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.54), (0.34, 0.49),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.38, ink_strength=0.66,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.66, 0.64, 0.70), highlight_tint=(1.16, 1.15, 1.16))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.54), (0.66, 0.49),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.38, ink_strength=0.66,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.66, 0.64, 0.70), highlight_tint=(1.16, 1.15, 1.16))
    paint_cel_fold(sub, u, v, (0.18, 0.40), (0.31, 0.33), (0.43, 0.25),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.58,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.68, 0.66, 0.72), highlight_tint=(1.14, 1.13, 1.14))
    paint_cel_fold(sub, u, v, (0.82, 0.40), (0.69, 0.33), (0.57, 0.25),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.58,
                   ink_rgb=PAL["card_ink"], shadow_tint=(0.68, 0.66, 0.72), highlight_tint=(1.14, 1.13, 1.14))

    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.160, v_top=0.36, num_pleats=8, phase_offset=0.25,
        shadow_strength=0.55, highlight_strength=0.38, ink_rgb=PAL["card_ink"],
        shadow_tint=(0.64, 0.62, 0.68), highlight_tint=(1.16, 1.15, 1.16), ink_strength=0.56,
    )

    # Snug Ribbed Charcoal Knit Wrist Cuffs (v in [0.00, 0.160])
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)
    blend_rgb(sub, in_cuff, PAL["card_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.12, 0.85, c_wave) * in_cuff * 0.36, PAL["card_lit"])
    blend_rgb(sub, smoothstep(-0.12, -0.82, c_wave) * in_cuff * 0.52, PAL["card_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, c_wave) * in_cuff * 0.72, PAL["card_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.160, v) * in_cuff * 0.45, PAL["card_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.160))) * 0.88, PAL["card_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.88, PAL["card_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=135.0, weave_freq_v=115.0, fleece_mottle=0.018, seed=29)

    # =========================================================================
    # ZONE 3: Chunky Ribbed V-Neck & Button Placket Trim Band (`CardiganPlacket`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PLACKET)
    sub[..., :3] = PAL["card_rib"]
    sub[..., 3] = 1.0
    # Cross-ribbed knit ridges along the V-placket band!
    pr_wave = np.cos(v * 34.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, pr_wave) * 0.34, PAL["card_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, pr_wave) * 0.42, PAL["card_shd"])
    edge_d = np.minimum(u, 1.0 - u)
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.14, edge_d)) * 0.78, PAL["card_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=45.0, weave_freq_v=125.0, fleece_mottle=0.014, seed=31)

    # =========================================================================
    # ZONE 4: Compact Crisp Ivory Inner Shirt (Pure clean warm-ivory poplin!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT)
    sub[..., :3] = PAL["shirt_lit"]
    sub[..., 3] = 1.0
    # Very subtle center-front shirt button-placket hint inside V-window
    d_sp = np.abs(u - 0.50)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(d_sp - 0.032))) * 0.35, PAL["shirt_shd"])
    # Subtle soft collar cast shadow at top of inner shirt
    blend_rgb(sub, smoothstep(0.76, 0.96, v) * 0.25, PAL["shirt_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.009, weave_freq_u=90.0, weave_freq_v=90.0, fleece_mottle=0.006, seed=37)

    # =========================================================================
    # ZONE 5: Crisp 3D Folded Pointed Ivory Shirt Collar (+ Single-Color Underside!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.25, 0.82, v) * 0.72, PAL["shirt_lit"])
    blend_rgb(sub, smoothstep(0.84, 0.99, v) * 0.40, PAL["shirt_shd"])
    # Crisp tailored edge topstitching & outer rim ink
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, np.abs(v - 0.10))) * 0.38, PAL["shirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.026, v)) * 0.72, PAL["shirt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=110.0, weave_freq_v=65.0, fleece_mottle=0.006, seed=41)

    sub, u, v = zone_slice(ZONE_COLLAR_IN)
    sub[..., :3] = PAL["shirt_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 6: Warm Tortoiseshell / Horn Cardigan Buttons (radial disc UV)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTONS)
    sub[..., :3] = PAL["btn_rim"]
    sub[..., 3] = 1.0
    r_b = np.sqrt(((u - 0.50) / 0.44) ** 2 + ((v - 0.50) / 0.44) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.68, 0.75, r_b), PAL["btn_face"])
    r_hi = np.sqrt(((u - 0.41) / 0.19) ** 2 + ((v - 0.59) / 0.19) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.32, 1.00, r_hi)) * 0.78, PAL["btn_hi"])
    for hx, hy in ((0.44, 0.46), (0.56, 0.46), (0.44, 0.56), (0.56, 0.56)):
        dh = np.sqrt((u - hx) ** 2 + (v - hy) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.020, 0.036, dh), PAL["btn_ink"])
    blend_rgb(sub, smoothstep(0.84, 0.98, r_b) * 0.75, PAL["btn_ink"])

    # =========================================================================
    # ZONE 7: Matching Warm Anime Skin (NeckSkin + BareLegs)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.76, 0.97, v) * (1.0 - smoothstep(0.09, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_chin_shd)

    # =========================================================================
    # ZONE 8: Crisp 20-Pleat Warm-Oatmeal / Khaki Knife-Pleated Skirt!
    # u=0.50 FRONT CENTER, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    sub[..., :3] = PAL["skirt_mid"]
    sub[..., 3] = 1.0

    # Broad warm wool-gabardine form lighting across front & back
    sk_front_hi = (1.0 - smoothstep(0.06, 0.34, np.abs(u - 0.50))) * smoothstep(0.12, 0.88, v)
    sk_back_hi = (1.0 - smoothstep(0.06, 0.30, np.minimum(u, 1.0 - u))) * smoothstep(0.12, 0.86, v)
    blend_rgb(sub, np.maximum(sk_front_hi, sk_back_hi * 0.78) * 0.62, PAL["skirt_lit"])
    sk_side_ao = 1.0 - smoothstep(0.015, 0.10, np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)))
    blend_rgb(sub, sk_side_ao * 0.32, PAL["skirt_shd"])

    # 20 Crisp Knife-Pleats matching 3D Skirt `cos(20.0 * az)` geometry 1-to-1!
    # Asymmetric knife-pleat cel lighting: sharp crisp shadow facet + bright crisp outer fold edge!
    in_pleats = 1.0 - smoothstep(0.895, 0.925, v)
    pleat_phase = (u * 20.0) % 1.0
    pleat_cos = np.cos(u * 20.0 * math.pi * 2.0)
    # Knife-pleat asymmetric step: ridge near phase 0.0..0.38, shadowed under-fold 0.45..0.88
    p_hi = smoothstep(0.10, 0.85, pleat_cos) * in_pleats * 0.20
    p_shd = smoothstep(-0.04, -0.72, pleat_cos) * in_pleats * 0.34
    modulate_lighting(
        sub, p_shd, p_hi,
        shadow_tint=(0.74, 0.72, 0.66),
        highlight_tint=(1.11, 1.11, 1.09),
    )
    # Carry the cardigan's fine vertical knit across the softer pleats.
    rib = np.cos(u * 38.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.88, rib) * in_pleats * 0.13, PAL["skirt_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, rib) * in_pleats * 0.14, PAL["skirt_shd"])
    p_ink = smoothstep(-0.88, -0.988, pleat_cos) * in_pleats * smoothstep(0.915, 0.78, v) * 0.20
    blend_rgb(sub, p_ink, PAL["skirt_ink"])
    # Subtle fine knife-edge highlight along each outer pleat crest!
    p_crest = smoothstep(0.88, 0.985, pleat_cos) * in_pleats * 0.08
    blend_rgb(sub, p_crest, PAL["skirt_lit"])

    # Soft cast shadow from the overlapping cropped cardigan hem at the top of the skirt (v in [0.80, 1.00])!
    card_cast_ao = smoothstep(0.76, 0.94, v) * 0.45
    blend_rgb(sub, card_cast_ao, PAL["skirt_shd"])

    # Subtle diagonal cel drape folds sweeping gently over the knife pleats
    for p0, p1, p2, s_side in [
        ((0.46, 0.76), (0.44, 0.46), (0.42, 0.10), -1.0),
        ((0.54, 0.76), (0.56, 0.46), (0.58, 0.10),  1.0),
        ((0.34, 0.72), (0.31, 0.42), (0.29, 0.10), -1.0),
        ((0.66, 0.72), (0.69, 0.42), (0.71, 0.10),  1.0),
    ]:
        paint_cel_fold(
            sub, u, v, p0, p1, p2,
            shadow_width=0.020, highlight_width=0.015, ink_width=0.0016,
            shadow_side=s_side, shadow_strength=0.28, highlight_strength=0.18, ink_strength=0.24,
            ink_rgb=PAL["skirt_ink"], shadow_tint=(0.80, 0.78, 0.72), highlight_tint=(1.08, 1.08, 1.06),
        )

    # Crisp blind-stitched bottom hem & top waistband seam
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, v)) * 0.78, PAL["skirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.028))) * 0.32, PAL["skirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.910))) * 0.65, PAL["skirt_ink"])

    # Soft wool-twill micro-weave across entire pleated skirt!
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=195.0, weave_freq_v=160.0, fleece_mottle=0.014, seed=53)

    # =========================================================================
    # ZONE 9: Single-Color Skirt Inner Lining (zero Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT_LINING)
    sub[..., :3] = PAL["skirt_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 10: Modest Enclosed Safety Under-Shorts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_UNDERSHORTS)
    sub[..., :3] = PAL["shorts_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.42, PAL["shorts_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * 0.42, PAL["shorts_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=61)

    # =========================================================================
    # ZONE 11: Warm-Ivory Ribbed Collegiate Crew Socks (with charcoal & oatmeal stripes!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_rib = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, s_rib) * 0.35, PAL["sock_lit"])
    blend_rgb(sub, smoothstep(-0.18, -0.88, s_rib) * 0.38, PAL["sock_shd"])
    # Twin chic collegiate cuff stripes tying cardigan & skirt palette together!
    blend_rgb(sub, (1.0 - smoothstep(0.022, 0.036, np.abs(v - 0.83))) * 0.90, PAL["card_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.030, np.abs(v - 0.74))) * 0.88, PAL["skirt_shd"])
    # Crisp top ribbed sock edge
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, 1.0 - v)) * 0.62, PAL["sock_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=85.0, weave_freq_v=65.0, fleece_mottle=0.009, seed=67)

    # =========================================================================
    # ZONE 12: Classic Rich Espresso-Brown Leather Penny Loafers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LOAFER)
    sub[..., :3] = PAL["loafer_mid"]
    sub[..., 3] = 1.0
    # Dark stacked outsole & low heel (v < 0.25) + subtle warm-tan stitched welt line at v=0.25
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.25, v), PAL["loafer_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.245))) * 0.85, PAL["loafer_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.225))) * 0.80, PAL["loafer_ink"])
    # Soft satin leather highlight along almond toe & side quarters (v in [0.26, 0.82])
    in_up = smoothstep(0.25, 0.28, v) * (1.0 - smoothstep(0.83, 0.87, v))
    toe_hi = (1.0 - smoothstep(0.06, 0.28, np.abs(u - 0.50))) * smoothstep(0.35, 0.72, v) * in_up
    blend_rgb(sub, toe_hi * 0.72, PAL["loafer_lit"])
    # Classic moccasin U-apron topstitch curve around the forefoot!
    moc_v = 0.54 + 0.14 * np.clip(1.0 - (np.abs(u - 0.50) / 0.26) ** 2, 0.0, 1.0)
    moc_m = (1.0 - smoothstep(0.008, 0.018, np.abs(v - moc_v))) * (1.0 - smoothstep(0.22, 0.28, np.abs(u - 0.50))) * in_up
    blend_rgb(sub, moc_m * 0.65, PAL["loafer_ink"])
    # Crisp collar trim & dark interior lining (v >= 0.85)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.85))) * 0.82, PAL["loafer_ink"])
    blend_rgb(sub, smoothstep(0.855, 0.885, v), PAL["loafer_inside"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=73)

    # =========================================================================
    # ZONE 13: Sculpted Penny Loafer Saddle Keeper Strap (with classic diamond cutout!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LOAFER_STRAP)
    sub[..., :3] = PAL["loafer_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(v - 0.50))) * 0.55, PAL["loafer_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(v, 1.0 - v))) * 0.82, PAL["loafer_ink"])
    # Classic center diamond penny-slot cutout!
    d_dia = np.abs(u - 0.50) / 0.10 + np.abs(v - 0.50) / 0.26 - 1.0
    blend_rgb(sub, (1.0 - smoothstep(-0.08, 0.08, d_dia)) * 0.90, PAL["loafer_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.0, 0.14, np.abs(d_dia))) * 0.85, PAL["loafer_ink"])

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
    """Build a crisp closed flat cloth/knit band along a snapped 3D spine."""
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
    """Build a crisp beveled 3D round tortoiseshell horn cardigan button."""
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
                loop[taper_layer].uv = (1.0, 0.60)

    vc_front = bm.verts.new(center + n_ax * (0.86 * thickness))
    for iu in range(nu):
        niu = (iu + 1) % nu
        v0, u0, w0 = rings[-1][iu]
        v1, u1, w1 = rings[-1][niu]
        f = bm.faces.new((v0, v1, vc_front))
        for loop, (uu, vv) in zip(f.loops, ((u0, w0), (u1, w1), (0.50, 0.50))):
            loop[uv_layer].uv = zone_uv(uu, vv, zone)
            loop[taper_layer].uv = (1.0, 0.60)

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
# Main Garment Assembly: Cardigan & Pleats (`street-cardigan`, woman -> woman+girl)
# -----------------------------------------------------------------------------

def build_street_cardigan() -> dict[str, Any]:
    body_key = "woman"
    out_stem = "street-cardigan"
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
    build_street_cardigan_atlas(template_atlas, atlas_path, size=2048)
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
            # Keep 2.8 cm of BaseSkin forearm tucked cleanly inside the knit cardigan cuff!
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
    sh_half_x = abs(p_sh_l.x) + 0.015 * s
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
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.0355 * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.062 * s, -0.058 * s, 0.056 * s, 0.00),
        (neck_z - 0.020 * s, 0.048 * s, -0.044 * s, 0.044 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.02, -nk_r * 0.98, nk_r * 0.94, 0.44),
        (head_z - 0.012 * s, nk_r * 0.97, -nk_r * 0.97, nk_r * 0.91, 0.66),
        (head_z + 0.016 * s, nk_r * 0.94, -nk_r * 0.93, nk_r * 0.89, 0.84),
        (head_z + 0.046 * s, nk_r * 0.85, -nk_r * 0.81, nk_r * 0.81, 1.00),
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
    # 3. COMPACT CRISP IVORY INNER SHIRT BIB (0 Intrusion / 0 Back Poke!)
    # Strictly inside the cardigan V-opening footprint (`rx <= 0.068*s`, `yb <= 0.058*s`,
    # 5+ cm clear of armholes & shoulder blades!) with a crisp 3D folded pointed shirt collar!
    # -------------------------------------------------------------------------
    z_card_hem = hips_z + 0.072 * s      # ~1.044 (cropped waist cardigan resting right over pleated skirt pleats!)
    z_v_apex = sh_z - 0.132 * s          # ~1.171 (deep flattering V-neck apex showing crisp collared shirt!)
    z_shirt_top = neck_z + 0.014 * s     # ~1.342 (crisp stand shirt collar peeking cleanly above cardigan neckline!)

    n_sh_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    # (v_uv, z, rx_cap, yf_cap, yb_cap, rim_mode)
    shirt_specs = [
        (0.00, z_v_apex - 0.026 * s, 0.032 * s, y_chest_v - 0.006 * s, 0.044 * s, 0),  # tucked cleanly behind V-apex!
        (0.22, z_v_apex - 0.006 * s, 0.042 * s, y_chest_v + 0.002 * s, 0.050 * s, 0),  # proud inside V-bottom
        (0.45, z_v_apex + 0.032 * s, 0.050 * s, y_chest_v + 0.003 * s, 0.054 * s, 0),  # mid V-opening
        (0.66, sh_z - 0.052 * s,     0.058 * s, abs(body.torso_bounds(sh_z - 0.052 * s)[0]) + 0.004 * s, 0.056 * s, 0),
        (0.82, sh_z - 0.006 * s,     0.062 * s, abs(body.torso_bounds(sh_z - 0.006 * s)[0]) + 0.003 * s, 0.054 * s, 0),
        (0.91, neck_z - 0.004 * s,   nk_r * 1.22, nk_r * 1.18,         nk_r * 1.12, 1),  # crisp stand collar base
        (0.97, z_shirt_top,          nk_r * 1.14, nk_r * 1.10,         nk_r * 1.06, 2),  # crisp stand collar top rim
        (1.00, z_shirt_top - 0.006 * s, nk_r * 0.90, nk_r * 0.88,      nk_r * 0.84, 3),  # clean 90-deg inward return
    ]
    shirt_rings = []
    shirt_vs = []
    shirt_tapers = []
    for idx_i, (v_uv, z_i, rx_cap, yf_cap, yb_cap, rim_mode) in enumerate(shirt_specs):
        ring_s = []
        for iu in range(n_sh_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_sh_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z_i, ease_x=0.004 * s, ease_front=0.008 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.058 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            z_cur = z_i - 0.008 * s * (max(0.0, cf) ** 1.8) * (1.0 if rim_mode in (1, 2, 3) else 0.0)
            ring_s.append(Vector((x_p, y_p, z_cur)))
        shirt_rings.append(ring_s)
        shirt_vs.append(v_uv)
        if idx_i < len(shirt_specs) - 1:
            shirt_tapers.append(1.0)

    inner_shirt_obj = build_loft_mesh(
        f"{out_stem}_InnerShirt",
        shirt_rings,
        ZONE_SHIRT,
        outfit_col,
        mat,
        bone_names,
        w_torso,
        closed_u=True,
        taper_val=1.0,
        v_coords=shirt_vs,
        per_ring_tapers=shirt_tapers,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED CHUNKY KNIT CARDIGAN + PUFFED BISHOP SLEEVES!
    # Built via `build_welded_top_with_sleeves` -> C-backed `bm.verts.layers.int`,
    # exact `Left == Right > 0` symmetry, 3-ring rounded anime deltoid shoulders,
    # ribcage rx strictly narrower than LeftArm.x, open V-neckline strictly outside
    # InnerShirt (0 intrusion!), and clean rolled hem hovering +6 mm over the pleated skirt!
    # -------------------------------------------------------------------------
    def cardigan_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.24) -> tuple[float, float, float]:
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.011 * s + extra_pad,
            ease_front=0.014 * s + extra_pad,
            ease_back=0.013 * s + extra_pad,
            waist_fill=waist_fill,
        )
        # Keep ribcage & waist lateral half-width strictly narrower than LeftArm.x!
        if z < sh_z - 0.045 * s:
            rx = min(rx, abs(p_sh_l.x) - 0.003 * s)
        return (yf, yb, rx)

    z_arm_bot = sh_z - 0.082 * s
    z_rib_top = z_card_hem + 0.036 * s

    def _lerp_c(t: float) -> float:
        return z_rib_top + (z_arm_bot - z_rib_top) * t

    n_u = 48
    # Vertical rings 10..14 (4 steps) x 8 cols -> 2*(4+8) = 24-vert armhole welded 1-to-1 to sleeves!
    # Strictly monotonic z from ring 1 through ring 15!
    # Spec: (v_uv, z_ring, extra_pad, wave_amt, drape_amt, waist_fill)
    v_levels = [
        (0.000, z_card_hem + 0.004 * s,  -0.004 * s, 0.0, 0.0, 0.16),  # 0 clean rolled inner hem return (over skirt!)
        (0.008, z_card_hem,               0.004 * s, 0.0, 0.0, 0.16),  # 1 ribbed bottom lip
        (0.075, z_card_hem + 0.018 * s,   0.004 * s, 0.0, 0.0, 0.16),  # 2 ribbed mid
        (0.148, z_rib_top - 0.002 * s,    0.005 * s, 0.0, 0.0, 0.18),  # 3 ribbed top seam
        (0.165, z_rib_top + 0.004 * s,    0.009 * s, 0.6, 0.35, 0.24), # 4 cozy knit blouson overhang!
        (0.240, _lerp_c(0.16),            0.012 * s, 0.9, 0.55, 0.26), # 5 cozy blouson swell
        (0.340, _lerp_c(0.35),            0.007 * s, 0.5, 0.40, 0.24), # 6 lower ribcage
        (0.450, _lerp_c(0.54),            0.005 * s, 0.25, 0.30, 0.22),# 7 mid ribcage
        (0.550, _lerp_c(0.72),            0.004 * s, 0.1, 0.20, 0.18), # 8 bust apex
        (0.610, _lerp_c(0.88),            0.003 * s, 0.0, 0.10, 0.14), # 9 upper chest
        (0.655, z_arm_bot,                0.002 * s, 0.0, 0.10, 0.12), # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,         0.002 * s, 0.0, 0.0, 0.10),  # 11
        (0.815, sh_z - 0.004 * s,         0.001 * s, 0.0, 0.0, 0.08),  # 12
        (0.880, sh_z + 0.011 * s,         0.000 * s, 0.0, 0.0, 0.05),  # 13
        (0.935, sh_z + 0.022 * s,        -0.001 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (shoulder slope)
        (0.975, neck_z + 0.004 * s,       0.000 * s, 0.0, 0.0, 0.00),  # 15 open V-neckline outer rim (strictly outside InnerShirt!)
        (1.000, neck_z - 0.004 * s,       0.000 * s, 0.0, 0.0, 0.00),  # 16 hidden inner return tucked cleanly inside neckline
    ]
    for idx_z in range(1, 15):
        if v_levels[idx_z + 1][1] <= v_levels[idx_z][1]:
            raise RuntimeError(
                f"Non-monotonic cardigan ring z between {idx_z} ({v_levels[idx_z][1]:.4f}) and {idx_z+1} ({v_levels[idx_z+1][1]:.4f})"
            )

    torso_rings = []
    torso_vs = []
    for iv_idx, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = cardigan_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if iv_idx >= 15:
            # Keep open cardigan neckline outside InnerShirt collar (`nk_r * 1.48`) across sides/back!
            rx = max(rx, nk_r * 1.56)
            yb = max(yb, nk_r * 1.42)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.015 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            w_mod = (
                0.0026 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0016 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.56:
                # Deep crisp V-neckline cutout on front (`cos(az) ** 1.95`) dropping straight to `z_v_apex`!
                # Zero charcoal cardigan cloth intrudes inside the crisp ivory collared shirt V-window!
                front_v = max(0.0, cf) ** 1.95
                t_top = _sstep(0.56, 0.975, v_uv)
                drop_f = max(0.0, z_ring - (z_v_apex - 0.002 * s))
                z_cur -= drop_f * front_v * t_top
            if iv_idx == 16:
                # Pull hidden neckline return slightly inward (-4 mm) while staying outside InnerShirt!
                x_p *= 0.96
                y_p *= 0.96
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric cozy chunky knit bishop sleeves + snug ribbed cuffs!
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

        # Cozy chunky knit blouson sleeves matching `street-cardigan.png`'s iconic soft silhouette:
        # snug ribbed cuff (~0.027-0.031 m) -> generous cozy bishop puff (~0.055 m) ->
        # relaxed knit upper arm -> 3-ring rounded anime deltoid dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.029 * s, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.031 * s, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.780), 0.045 * s, 0.190, 0.5, 0.3, None),
            (p_el.lerp(p_wr, 0.710), 0.054 * s, 0.250, 0.85, 0.55, None),
            (p_el.lerp(p_wr, 0.615), 0.055 * s, 0.320, 0.70, 0.50, None),
            (p_el.lerp(p_wr, 0.480), 0.052 * s, 0.395, 0.45, 0.35, None),
            (p_el.lerp(p_wr, 0.300), 0.048 * s, 0.480, 0.25, 0.25, None),
            (p_el,                   0.046 * s, 0.575, 0.15, 0.20, None),
            (p_sh.lerp(p_el, 0.720), 0.046 * s, 0.670, 0.10, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.047 * s, 0.750, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.280), 0.048 * s, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.049 * s, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.023 * s)), 0.050 * s, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0020 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0014 * s * ripple * math.cos(3.0 * a + v_uv * 11.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_cardigan_whole(co: Vector, region: str) -> dict[str, float]:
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
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    cardigan_obj = build_welded_top_with_sleeves(
        f"{out_stem}_CardiganWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_CARDIGAN,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_cardigan_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outlines on hidden neckline return (`v_uv >= 0.978`) & rolled inner hem (`v_uv <= 0.007`)
    uv0_cw = cardigan_obj.data.uv_layers.get("UVMap")
    uv1_cw = cardigan_obj.data.uv_layers.get("OutlineTaper")
    if uv0_cw is not None and uv1_cw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_CARDIGAN
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.977)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.0075)
        for poly in cardigan_obj.data.polygons:
            us_p = [uv0_cw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_cw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4:
                if max(vs_p) >= v_top_cut or max(vs_p) <= v_bot_cut:
                    for li in poly.loop_indices:
                        uv1_cw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 5. 3D CHUNKY RIBBED V-PLACKET TRIM & 3 SCULPTED HORN BUTTONS!
    # Built BEFORE ShirtCollar so ShirtCollar snaps cleanly OVER both cardigan & V-placket
    # with ZERO interpenetration or stray white collar tips poking through the cardigan!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    placket_objs: dict[str, bpy.types.Object] = {}
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        raw_vp = []
        n_v_upper = 9
        for k in range(n_v_upper):
            t = k / float(n_v_upper - 1)
            x_v = sgn * (0.056 * s * ((1.0 - t) ** 1.08) + 0.004 * s * t)
            z_v = (neck_z - 0.008 * s) * (1.0 - t) + z_v_apex * t
            raw_vp.append(Vector((x_v, -0.165 * s, z_v)))
        n_v_lower = 7
        for k in range(1, n_v_lower):
            t = k / float(n_v_lower - 1)
            z_v = z_v_apex * (1.0 - t) + (z_card_hem + 0.003 * s) * t
            raw_vp.append(Vector((sgn * 0.004 * s, -0.165 * s, z_v)))

        pts_vp, nrms_vp = snap_pts_to_mesh(cardigan_obj, raw_vp, offset=0.0018 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
        o_vp = build_ribbon_along_surface(
            f"{out_stem}_VPlacket_{tag}",
            pts_vp,
            nrms_vp,
            half_widths=[0.0115 * s] * len(pts_vp),
            thickness=0.0032 * s,
            zone=ZONE_PLACKET,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_torso,
            taper_val=0.35,
        )
        placket_objs[tag] = o_vp

    bpy.context.view_layer.update()
    # 3 Sculpted 3D Tortoiseshell Horn Buttons evenly spaced below the V-apex down to the ribbed hem!
    # Probe right in front of the actual placket at each z_b (`y_probe = yf - 0.015*s`) so closest_point
    # hits the exact surface at height z_b with ZERO vertical drift and ZERO floating!
    z_b1 = z_v_apex - 0.016 * s
    z_b3 = z_card_hem + 0.022 * s
    btn_zs = [z_b1, 0.5 * (z_b1 + z_b3), z_b3]
    for idx_b, z_b in enumerate(btn_zs, start=1):
        yf_b, _, _ = cardigan_bounds(z_b, extra_pad=0.004 * s, waist_fill=0.20)
        probe = Vector((0.0, yf_b - 0.012 * s, z_b))
        pts_b, nrms_b = snap_pts_to_mesh(placket_objs["L"], [probe], offset=0.0008 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
        c_btn = Vector((0.0, pts_b[0].y, pts_b[0].z))
        o_btn = build_button_disc(
            f"{out_stem}_Button_{idx_b}",
            center=c_btn,
            normal=nrms_b[0],
            radius=0.0094 * s,
            thickness=0.0042 * s,
            zone=ZONE_BUTTONS,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_torso,
            nu=14,
        )
        transfer_weights_from_obj(o_btn, cardigan_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. CRISP 3D ANALYTIC SYMMETRIC POINTED IVORY SHIRT COLLAR (Double-Walled!)
    # Purely analytic, 100% left-right symmetric classic preppy pointed shirt collar draping
    # smoothly OVER the upper cardigan neckline & V-placket with guaranteed radial clearance,
    # crisp twin pointed front tips, and a single-color underside (`OutlineTaper = 1.0`)!
    # -------------------------------------------------------------------------
    n_scu = 60
    # Radial stations: 0 = stand-collar top fold, 1..3 = smooth draped pointed collar lapel
    collar_t_st = [0.00, 0.30, 0.65, 1.00]
    sc_pts: list[list[Vector]] = []
    sc_nrms: list[list[Vector]] = []

    for st_i, rt in enumerate(collar_t_st):
        s_pts = []
        s_nrms = []
        for iu in range(n_scu):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_scu)
            abs_az = abs(az)
            cf = math.cos(az)

            # Classic preppy pointed collared shirt silhouette:
            # - Crisp open front throat V-notch at az = 0 (`flap_reach ~ 0.14`)
            # - Two crisp pointed shirt collar tips peaking sharply at |az| = 0.44 rad (~25 deg)
            # - Clean slim folded collar band sweeping neatly over shoulders & nape (`~0.38`)
            throat_v = 1.0 - 0.86 * math.exp(-((abs_az / 0.16) ** 2.2))
            front_point = 0.38 + 0.72 * math.exp(-((abs_az - 0.44) / 0.22) ** 2)
            flap_reach = throat_v * front_point

            r_eff = rt * flap_reach
            z_cur = (z_shirt_top - 0.002 * s) - (0.052 * s) * (r_eff ** 1.05)
            z_cur -= 0.007 * s * (max(0.0, cf) ** 1.7) * (1.0 - 0.35 * rt)

            # Analytic smooth radial envelope guaranteed strictly OUTSIDE both CardiganWhole & VPlacket!
            yf_c, yb_c, rx_c = cardigan_bounds(z_cur, extra_pad=0.004 * s, waist_fill=0.06)
            # Root sits snugly at the shirt stand collar crest; outward lapel clears cardigan + V-placket cleanly!
            rx_root, yf_root, yb_root = nk_r * 1.16, -nk_r * 1.13, nk_r * 1.08
            # Extra +5 mm front clearance over the 3D ribbed V-placket band!
            v_plack_bump = 0.0055 * s * max(0.0, cf) * _sstep(0.15, 0.60, rt)
            rx_outer = max(rx_root + 0.050 * s, min(rx_c + 0.007 * s, 0.106 * s))
            yf_outer = min(yf_root - 0.056 * s, yf_c - 0.007 * s - v_plack_bump)
            yb_outer = max(yb_root + 0.042 * s, yb_c + 0.006 * s)

            t_r = _clamp01(r_eff)
            # Smooth convex arch as collar turns out over neck-to-shoulder slope
            arch = 0.0042 * s * math.sin(t_r * math.pi)
            rx_p = rx_root * (1.0 - t_r) + rx_outer * t_r + arch * 0.5
            yf_p = yf_root * (1.0 - t_r) + yf_outer * t_r - arch
            yb_p = yb_root * (1.0 - t_r) + yb_outer * t_r + arch

            x_p, y_p = body.eval_torso_xy(az, yf_p, yb_p, rx_p)
            out_dir = Vector((math.sin(az) * 0.72, -math.cos(az) * 0.72, 0.66)).normalized()
            s_pts.append(Vector((x_p, y_p, z_cur)))
            s_nrms.append(out_dir)

        sc_pts.append(s_pts)
        sc_nrms.append(s_nrms)

    # Double-walled pointed shirt collar (single-color underside OutlineTaper = 1.0!)
    sc_layers = [
        (0.75, 1, 0.0000 * s, True),
        (0.35, 2, 0.0000 * s, True),
        (0.06, 3, 0.0002 * s, True),
        (0.00, 3, 0.0026 * s, False),  # crisp 2.8 mm folded collar edge
        (0.32, 2, 0.0048 * s, False),
        (0.68, 1, 0.0046 * s, False),
        (1.00, 0, 0.0018 * s, False),
    ]
    sc_rings = []
    sc_vs = []
    sc_zones = []
    sc_tapers = []
    for idx_c, (v_uv, st_i, n_off, is_in) in enumerate(sc_layers):
        sc_rings.append([sc_pts[st_i][iu] + sc_nrms[st_i][iu] * n_off for iu in range(n_scu)])
        sc_vs.append(v_uv)
        if idx_c < len(sc_layers) - 1:
            next_in = sc_layers[idx_c + 1][3]
            if (is_in or next_in) and idx_c != 2:
                sc_zones.append(ZONE_COLLAR_IN)
                sc_tapers.append(1.0)
            else:
                sc_zones.append(ZONE_COLLAR)
                sc_tapers.append(0.18)

    build_loft_mesh(
        f"{out_stem}_ShirtCollar",
        sc_rings,
        ZONE_COLLAR,
        outfit_col,
        mat,
        bone_names,
        w_chest_only,
        closed_u=True,
        taper_val=0.18,
        v_coords=sc_vs,
        per_ring_zones=sc_zones,
        per_ring_tapers=sc_tapers,
    )

    # -------------------------------------------------------------------------
    # 7. CRISP 20-PLEAT WARM-OATMEAL KNIFE-PLEATED SKIRT (Double-Walled, Zero Poke!)
    # Starts tucked cleanly inside the cropped cardigan hem (`z_skirt_top = z_card_hem + 0.024*s`),
    # flares gracefully into 20 crisp sculpted knife-pleats down to upper-mid-calf (`~0.305 m`),
    # leaving a clean sleek bare-shin peek above the ribbed ivory crew socks!
    # -------------------------------------------------------------------------
    z_skirt_top = z_card_hem + 0.024 * s
    z_skirt_hem = p_kn_l.lerp(p_ft_l, 0.44).z  # ~0.305 m (stylish below-knee / upper-midi pleated silhouette!)

    n_su = 80  # 80 radial segments = 4 vertices per knife pleat (20 razor-crisp knife pleats!)
    yf_hip_ref, yb_hip_ref, rx_hip_ref = body.torso_bounds(body.z_pelv_bot)

    # Spec: (v_uv, z, ex, ef, eb, flx, flf, flb, pleat_amp, is_lining)
    # Generous hip/upper-thigh clearance + strictly-inset inner lining (>= 13 mm) so neither
    # swinging thighs/undershorts NOR inner lining ever poke through during Medium walk!
    skirt_specs = [
        # --- Clean Single-Color Inner Skirt Lining (OutlineTaper = 1.0, strictly inside outer wall!) ---
        (0.75, hips_z - 0.040 * s,          -0.002 * s, -0.002 * s, -0.001 * s, 0.028 * s, 0.026 * s, 0.020 * s, 0.00, True),
        (0.54, p_th_l.lerp(p_kn_l, 0.56).z, -0.004 * s, -0.004 * s, -0.003 * s, 0.080 * s, 0.074 * s, 0.058 * s, 0.00, True),
        (0.34, p_kn_l.z + 0.020 * s,        -0.005 * s, -0.005 * s, -0.004 * s, 0.114 * s, 0.106 * s, 0.088 * s, 0.00, True),
        (0.16, p_kn_l.lerp(p_ft_l, 0.22).z, -0.005 * s, -0.005 * s, -0.004 * s, 0.134 * s, 0.122 * s, 0.112 * s, 0.00, True),
        (0.06, z_skirt_hem + 0.042 * s,     -0.005 * s, -0.005 * s, -0.004 * s, 0.150 * s, 0.136 * s, 0.128 * s, 0.12, True),
        (0.02, z_skirt_hem + 0.008 * s,      0.002 * s,  0.002 * s,  0.003 * s, 0.162 * s, 0.148 * s, 0.140 * s, 0.68, True),
        # --- Crisp 4.5 mm Rolled Hem Bottom Lip ---
        (0.00, z_skirt_hem,                 0.011 * s, 0.011 * s, 0.012 * s, 0.172 * s, 0.158 * s, 0.150 * s, 1.00, False),
        # --- Dense Flowing 20-Pleat Outer Skirt (extra hip/upper-thigh/knee ease for clean walking drape!) ---
        (0.06, z_skirt_hem + 0.042 * s,     0.011 * s, 0.011 * s, 0.012 * s, 0.162 * s, 0.154 * s, 0.140 * s, 0.96, False),
        (0.15, p_kn_l.lerp(p_ft_l, 0.22).z, 0.011 * s, 0.011 * s, 0.012 * s, 0.148 * s, 0.144 * s, 0.126 * s, 0.90, False),
        (0.24, p_kn_l.z - 0.024 * s,        0.011 * s, 0.011 * s, 0.012 * s, 0.134 * s, 0.132 * s, 0.112 * s, 0.84, False),
        (0.34, p_kn_l.z + 0.020 * s,        0.011 * s, 0.011 * s, 0.012 * s, 0.128 * s, 0.128 * s, 0.102 * s, 0.76, False),
        (0.44, p_kn_l.z + 0.080 * s,        0.012 * s, 0.012 * s, 0.012 * s, 0.116 * s, 0.118 * s, 0.088 * s, 0.66, False),
        (0.54, p_th_l.lerp(p_kn_l, 0.56).z, 0.012 * s, 0.012 * s, 0.012 * s, 0.102 * s, 0.104 * s, 0.074 * s, 0.54, False),
        (0.64, p_th_l.lerp(p_kn_l, 0.34).z, 0.012 * s, 0.012 * s, 0.012 * s, 0.084 * s, 0.084 * s, 0.060 * s, 0.40, False),
        (0.74, p_th_l.z - 0.065 * s,        0.012 * s, 0.012 * s, 0.012 * s, 0.056 * s, 0.052 * s, 0.042 * s, 0.26, False),
        (0.83, hips_z - 0.020 * s,          0.012 * s, 0.012 * s, 0.012 * s, 0.022 * s, 0.018 * s, 0.018 * s, 0.15, False),
        (0.90, hips_z + 0.030 * s,          0.010 * s, 0.009 * s, 0.010 * s, 0.007 * s, 0.005 * s, 0.006 * s, 0.07, False),
        # --- Tucked Waistband Top (cleanly inside the overlapping cropped cardigan hem!) ---
        (0.96, z_card_hem - 0.004 * s,      0.006 * s, 0.006 * s, 0.007 * s, 0.001 * s, 0.001 * s, 0.001 * s, 0.02, False),
        (1.00, z_skirt_top,                 0.002 * s, 0.002 * s, 0.003 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
    ]

    skirt_rings = []
    skirt_vs = []
    skirt_zones = []
    skirt_tapers = []

    for idx_s, (v_uv, z_r, ex, ef, eb, flx, flf, flb, p_amp, is_lin) in enumerate(skirt_specs):
        if z_r < body.z_pelv_bot:
            yf_b, yb_b, rx_b = yf_hip_ref, min(yb_hip_ref, 0.106 * s), rx_hip_ref
        else:
            yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.12)
            if z_r < hips_z + 0.05 * s:
                yb_b = min(yb_b, 0.108 * s)

        rx_cur = rx_b + ex + flx
        yf_cur = yf_b - ef - flf
        yb_cur = yb_b + eb + flb

        ring = []
        for iu in range(n_su):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_su)
            # Crisp 20-pleat knife-pleat accordion ripple + gentle macro drape wave!
            pleat = (
                0.0021 * s * p_amp * math.cos(20.0 * az)
                + 0.0010 * s * p_amp * math.cos(6.0 * az)
            )
            x_p, y_p = body.eval_torso_xy(az, yf_cur - pleat, yb_cur + pleat, rx_cur + pleat)
            dz = 0.0015 * s * p_amp * math.cos(20.0 * az) if (v_uv < 0.14 and not is_lin) else 0.0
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
                # Suppress outline on the top tucked band inside cardigan (`v_uv >= 0.96`)
                skirt_zones.append(ZONE_SKIRT)
                skirt_tapers.append(1.0 if idx_s >= 17 else 0.0)

    def w_pleated_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.025 * s, max_drop=0.96,
            fb_half_span=0.045, ramp_len=0.12,
        )

    skirt_obj = build_loft_mesh(
        f"{out_stem}_PleatedSkirt",
        skirt_rings,
        ZONE_SKIRT,
        outfit_col,
        mat,
        bone_names,
        w_pleated_skirt,
        closed_u=True,
        taper_val=0.0,
        v_coords=skirt_vs,
        per_ring_zones=skirt_zones,
        per_ring_tapers=skirt_tapers,
    )

    # -------------------------------------------------------------------------
    # 8. ENCLOSED MODEST SAFETY UNDER-SHORTS (Welded Bifurcated, Left == Right > 0!)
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
        # Tuck concealed UnderShorts snug to the body profile (zero excess hip/seat bulk inside PleatedSkirt!)
        yf, yb, rx = body.torso_draped(z, ease_x=-0.004 * s, ease_front=-0.003 * s, ease_back=-0.003 * s, waist_fill=0.0)
        yb = min(yb, 0.094 * s)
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
            (z_us_hem,            -0.008 * s, -0.008 * s, -0.004 * s, 0.00),
            (z_us_hem + 0.025 * s, -0.007 * s, -0.007 * s, -0.003 * s, 0.25),
            (z_crotch - 0.055 * s, -0.006 * s, -0.006 * s, -0.003 * s, 0.55),
            (z_crotch - 0.032 * s, -0.005 * s, -0.005 * s, -0.002 * s, 0.78),
            (z_crotch - 0.014 * s, -0.004 * s, -0.004 * s, -0.002 * s, 0.92),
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

    undershorts_obj = build_welded_bottoms(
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
    # 9. SLEEK BARE LEGS, WARM-IVORY RIBBED CREW SOCKS (-1.4 cm ANKLE TUCK!),
    #    & CLASSIC ESPRESSO LEATHER PENNY LOAFERS WITH 3D SADDLE STRAPS!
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
                    return {f"{side_name}Foot": 1.0}
                t_ft = _sstep(pft.z + 0.042 * s, pft.z + 0.002 * s, co.z)
                return {f"{side_name}Leg": 1.0 - t_ft, f"{side_name}Foot": t_ft}
            return w_bl

        # (a) Sleek Anatomical S-Curve Bare Shins/Thighs (rising cleanly from inside crew socks into UnderShorts!)
        # Taper covered upper-thigh rings gently inward inside PleatedSkirt & UnderShorts so swinging
        # thighs NEVER poke through the upper hip/thigh pleats during Medium walk on woman OR girl!
        bare_specs = [
            (p_ft.z + 0.090 * s,           1.00),  # tucked cleanly inside CrewSock!
            (p_ft.z + 0.145 * s,           1.00),
            (p_ft.z + 0.205 * s,           1.00),
            (p_ft.z + 0.275 * s,           1.00),
            (p_kn.z - 0.055 * s,           0.98),
            (p_kn.z,                       0.96),
            (p_kn.z + 0.055 * s,           0.92),  # covered inside skirt
            (p_th.lerp(p_kn, 0.72).z,      0.88),  # covered inside skirt
            (p_th.lerp(p_kn, 0.56).z,      0.84),  # covered inside skirt
            (p_th.lerp(p_kn, 0.42).z,      0.80),  # tucked cleanly inside UnderShorts!
        ]
        bare_rings = []
        bare_vs = []
        for idx_b, (z_b, rad_scale) in enumerate(bare_specs):
            bc = leg_bone_center_s(z_b)
            yf_l, yb_l, rx_l = body.leg_bounds(z_b)
            yc = 0.5 * (yf_l + yb_l)
            ry_h = 0.5 * (yb_l - yf_l) * rad_scale
            rx_s = rx_l * rad_scale
            bare_rings.append([
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_s,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h, z_b))
                for iu in range(22)
            ])
            bare_vs.append(0.10 + 0.45 * (idx_b / float(len(bare_specs) - 1)))

        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # (b) Warm-Ivory Ribbed Collegiate Crew Socks (-1.4 cm ankle tuck at 100% Foot inside loafer!)
        def make_sock_weight_fn(side_name=side, pft=p_ft):
            def w_sk(co: Vector) -> dict[str, float]:
                if co.z <= pft.z + 0.008 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.008 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_sk

        z_sock_bot = p_ft.z - 0.014 * s  # -1.4 cm ankle tuck inside penny loafer collar!
        z_sock_top = p_ft.z + 0.145 * s  # neat mid-lower-shin crew sock leaving ~8 cm bare shin below skirt!
        sock_rings = []
        sock_vs = []
        for iv in range(10):
            f = iv / 9.0
            z_s = z_sock_bot + (z_sock_top - z_sock_bot) * f
            bc = leg_bone_center_s(z_s)
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            # Slight clean inward tuck at very top rim (`iv == 9`) so sock hugs bare shin neatly
            pad = 0.0020 * s if iv == 9 else 0.0042 * s
            yf_s, yb_s, rx_s = yf_l - pad, yb_l + pad, rx_l + pad
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((bc.x + math.sin(2.0 * math.pi * iu / 20.0) * rx_s,
                        bc.y + yc - math.cos(2.0 * math.pi * iu / 20.0) * ry_h, z_s))
                for iu in range(20)
            ])
            sock_vs.append(f)

        build_loft_mesh(
            f"{out_stem}_CrewSock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_sock_weight_fn(), closed_u=True, taper_val=0.14, v_coords=sock_vs,
        )

        # (c) Classic Espresso-Brown Leather Penny Loafers (sculpted almond moc-toe, stacked low heel,
        #     high loafer tongue over crew-socked instep, & clean inward collar!)
        def make_foot_only_w(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        loafer_levels = [
            (0.000 * s, 0.041 * s, 0.132 * s, 0.043 * s, 0.02, False),
            (0.009 * s, 0.049 * s, 0.147 * s, 0.049 * s, 0.14, False),
            (0.019 * s, 0.050 * s, 0.149 * s, 0.050 * s, 0.25, False),  # stitched leather welt
            (0.036 * s, 0.048 * s, 0.141 * s, 0.049 * s, 0.48, False),  # sculpted almond moc-toe vamp
            (0.054 * s, 0.044 * s, 0.106 * s, 0.047 * s, 0.70, False),  # high apron upper
            (0.070 * s, 0.040 * s, 0.070 * s, 0.044 * s, 0.85, False),  # loafer collar & front tongue!
            (0.064 * s, 0.034 * s, 0.056 * s, 0.037 * s, 0.94, True),   # inward return hugging crew sock!
        ]
        loafer_rings = []
        loafer_vs = []
        loafer_tapers = []
        for idx_lf, (z_l, rx, ry_f, ry_b, v_uv, is_in) in enumerate(loafer_levels):
            ring = []
            for iu in range(22):
                az = -math.pi + (2.0 * math.pi * iu) / 22.0
                cf = math.cos(az)
                sa = abs(math.sin(az))
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.26 and cf > 0.65:
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.4
                # Classic penny loafer high front tongue (`cf > 0.35`) + scooped ankle sides (`sa`) + snug heel!
                if idx_lf >= 4:
                    t_r = 1.0 if idx_lf >= 5 else 0.45
                    tongue_lift = 0.015 * s * (max(0.0, cf) ** 2.2) * t_r
                    side_dip = 0.009 * s * (sa ** 2.0) * t_r
                    heel_lift = 0.005 * s * (max(0.0, -cf) ** 1.6) * t_r
                    z_cur = z_cur + tongue_lift - side_dip + heel_lift
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            loafer_rings.append(ring)
            loafer_vs.append(v_uv)
            if idx_lf < len(loafer_levels) - 1:
                loafer_tapers.append(1.0 if (is_in or loafer_levels[idx_lf + 1][5]) else 0.0)

        loafer_obj = build_loft_mesh(
            f"{out_stem}_PennyLoafer_{side}", loafer_rings, ZONE_LOAFER, outfit_col, mat,
            bone_names, make_foot_only_w(), closed_u=True, taper_val=0.0,
            v_coords=loafer_vs, cap_bottom=True, per_ring_tapers=loafer_tapers,
        )

        # (d) Sculpted 3D Penny-Keeper Saddle Strap arching snugly across the loafer vamp!
        bpy.context.view_layer.update()
        raw_sad = []
        n_sad = 11
        for k in range(n_sad):
            t = k / float(n_sad - 1)
            ang = -math.pi * 0.50 + math.pi * t
            xs_p = p_ft.x + math.sin(ang) * (0.047 * s)
            ys_p = p_ft.y - (0.072 * s + 0.008 * s * math.cos(ang))
            zs_p = 0.026 * s + (0.040 * s) * (math.cos(ang) ** 0.72)
            raw_sad.append(Vector((xs_p, ys_p, zs_p)))
        pts_sd, nrms_sd = snap_pts_to_mesh(loafer_obj, raw_sad, offset=0.0018 * s, fallback_dir=Vector((0.0, -0.3, 1.0)))
        build_ribbon_along_surface(
            f"{out_stem}_LoaferSaddle_{side}",
            pts_sd,
            nrms_sd,
            half_widths=[0.0115 * s] * n_sad,
            thickness=0.0022 * s,
            zone=ZONE_LOAFER_STRAP,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=make_foot_only_w(),
            taper_val=0.22,
        )

    # -------------------------------------------------------------------------
    # 10. MANDATORY PHASE 2 AUDITS (Symmetry, Neck Cap, Fingers, 0 Back Poke, 0 Intrusion!)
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

    # Compact InnerShirt back-poke audit: verify every back InnerShirt vertex (y > 0, z < neck_z - 0.01*s)
    # stays strictly inside CardiganWhole's back wall (`yb <= 0.062*s`, well clear of cardigan back!)
    back_poke_count = 0
    for v in inner_shirt_obj.data.vertices:
        if v.co.y > 0.062 * s and v.co.z < neck_z - 0.012 * s:
            back_poke_count += 1
    if back_poke_count > 0:
        raise RuntimeError(f"InnerShirt back-poke audit failed: {back_poke_count} vertices exceed 0.062*s back limit!")

    # Kinematic Medium-Walk Peak-Stride Audit (RightThigh +28 deg forward, LeftThigh -22 deg backward!):
    # Verifies via exact LBS skinning that ZERO UnderShorts or covered BareLeg vertices poke outside
    # PleatedSkirt's outer shell during peak walk stride!
    from mathutils import Matrix

    p_rth = bone_pos(arm, "RightThigh")
    p_lth = bone_pos(arm, "LeftThigh")
    p_rkn = bone_pos(arm, "RightLeg")
    p_lkn = bone_pos(arm, "LeftLeg")

    def _rot_about(pivot: Vector, angle_rad: float) -> Matrix:
        return Matrix.Translation(pivot) @ Matrix.Rotation(angle_rad, 4, "X") @ Matrix.Translation(-pivot)

    # In Blender (+X left, -Y forward, +Z up), rotating -angle around +X swings -Z toward -Y (forward)!
    p_sf = bone_pos(arm, "SkirtFront")
    p_sb = bone_pos(arm, "SkirtBack")
    m_rth = _rot_about(p_rth, math.radians(-28.0))  # swings lower leg (-Z) toward -Y (forward)!
    m_lth = _rot_about(p_lth, math.radians(22.0))   # swings lower leg (-Z) toward +Y (backward)!
    m_rkn = m_rth @ _rot_about(p_rkn, math.radians(16.0))
    m_lkn = m_lth @ _rot_about(p_lkn, math.radians(28.0))
    m_sf = _rot_about(p_sf, math.radians(-20.0))    # contact-driven SkirtFront push on advancing right thigh/knee!
    m_sb = _rot_about(p_sb, math.radians(15.0))     # contact-driven SkirtBack push on trailing left calf!
    bone_mats = {
        "RightThigh": m_rth,
        "LeftThigh": m_lth,
        "RightLeg": m_rkn,
        "LeftLeg": m_lkn,
        "SkirtFront": m_sf,
        "SkirtBack": m_sb,
    }
    ident = Matrix.Identity(4)

    def _lbs_deform(obj: bpy.types.Object) -> list[Vector]:
        vmap = {vg.index: vg.name for vg in obj.vertex_groups}
        out = []
        for v in obj.data.vertices:
            acc = Vector((0.0, 0.0, 0.0))
            wt = 0.0
            for g in v.groups:
                if g.weight > 1e-5:
                    m = bone_mats.get(vmap[g.group], ident)
                    acc += (m @ v.co) * g.weight
                    wt += g.weight
            out.append(acc / wt if wt > 1e-5 else v.co.copy())
        return out

    # Build posed radial envelope of PleatedSkirt outer wall (rings 6..18 -> verts >= 6*n_su)
    posed_skirt = _lbs_deform(skirt_obj)
    n_outer_start = 6 * n_su
    walk_poke_verts = 0
    poke_samples = []
    outer_pts = posed_skirt[n_outer_start:]
    for check_obj in (undershorts_obj, bpy.data.objects[f"{out_stem}_BareLeg_Left"], bpy.data.objects[f"{out_stem}_BareLeg_Right"]):
        posed_inner = _lbs_deform(check_obj)
        for v_rest, p_in in zip(check_obj.data.vertices, posed_inner):
            # Only check vertices that are covered inside the skirt (rest z above skirt hem + 3 cm)
            if v_rest.co.z < z_skirt_hem + 0.03 * s or v_rest.co.z > hips_z + 0.015 * s:
                continue
            az_in = math.atan2(p_in.x, -p_in.y)
            r_in = math.hypot(p_in.x, p_in.y)
            local_rs = [
                math.hypot(ps.x, ps.y)
                for ps in outer_pts
                if abs(ps.z - p_in.z) < 0.050 * s and abs(math.atan2(math.sin(math.atan2(ps.x, -ps.y) - az_in), math.cos(math.atan2(ps.x, -ps.y) - az_in))) < 0.16
            ]
            if local_rs and r_in > min(local_rs) - 0.001 * s:
                walk_poke_verts += 1
                poke_samples.append((round(r_in - min(local_rs), 4), check_obj.name, round(v_rest.co.z, 3), round(p_in.x, 4), round(p_in.y, 4), round(p_in.z, 4), round(math.degrees(az_in), 1)))
    if walk_poke_verts > 0:
        poke_samples.sort(reverse=True)
        raise RuntimeError(f"Medium-walk peak-stride audit failed: {walk_poke_verts} verts! Top 8: {poke_samples[:8]}")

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
        "innerShirtBackPoke": back_poke_count,
        "mediumWalkPokeVerts": walk_poke_verts,
    }


def main() -> None:
    res = build_street_cardigan()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-cardigan", "built": [res]}))


if __name__ == "__main__":
    main()
