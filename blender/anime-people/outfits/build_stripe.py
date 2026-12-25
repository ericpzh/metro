r"""Dedicated Phase 2 High-Craft Authoring Script: Striped Explorer (slot: `stripe`).

Unisex 4-body explorer streetwear outfit (`woman`, `man`, `boy`, `girl`):
  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/stripe.blend` + `stripe_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/stripe-man.blend` + `stripe-man_atlas.png`
(No headwear, no baked backpack or backpack straps.)

Preserves the unmistakable color palette & explorer identity of `stripe`:
  - Forest-olive zip explorer jacket with bold goldenrod + cream horizontal chest stripe,
    twin goldenrod upper-sleeve stripes, deep expedition-navy center zip placket & slanted
    lower hand-pocket welts, closed double-walled stand collar with goldenrod upper trim &
    single-color warm cream interior (`OutlineTaper=1.0`), 3D surface-snapped twin chest
    utility pockets & metallic zipper pull, compact white inner crewneck tee, and ribbed
    olive hem & wrist cuffs.
  - Warm ivory/cream explorer bottoms:
      * Female (`woman`/`girl`): tailored cuffed utility explorer shorts + anatomical S-curve
        bare legs + cream ribbed crew socks with forest-olive & goldenrod twin top stripes.
      * Male (`man`/`boy`): full-length relaxed utility explorer trousers with 3D surface-snapped
        outer-thigh utility flap pockets, subtle cream side-seam piping, knee drape folds, and
        tapered ankles tucked cleanly inside the shoes.
  - Rugged off-white/stone commuter sneakers/boots with forest-olive heel counter & side trim,
    goldenrod accent tab, horizontal charcoal-grey laces, and dark lugged rubber outsole.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_stripe.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/stripe.blend
  npm run blender:inspect -- blender/anime-people/outfits/stripe-man.blend
  npm run blender:export-outfit -- --outfit stripe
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


PAL = {
    # Signature forest-olive explorer jacket
    "jkt_lit": hex_rgb("#5A6C44"),
    "jkt_mid": hex_rgb("#455634"),
    "jkt_shd": hex_rgb("#2E3B23"),
    "jkt_rib": hex_rgb("#37462A"),
    "jkt_ink": hex_rgb("#1C2416"),
    # Iconic goldenrod yellow + crisp cream explorer stripes & navy zip trim
    "gold_lit": hex_rgb("#F0BE46"),
    "gold_mid": hex_rgb("#E2AB32"),
    "gold_shd": hex_rgb("#B5841F"),
    "stripe_cream": hex_rgb("#F7F3E9"),
    "navy_mid": hex_rgb("#263750"),
    "navy_hi": hex_rgb("#3F5779"),
    "navy_ink": hex_rgb("#162030"),
    "collar_in": hex_rgb("#EAE4D6"),
    "inner_tee": hex_rgb("#F7F5EF"),
    "metal_brass": hex_rgb("#B7944C"),
    "metal_shd": hex_rgb("#7A612E"),
    # Warm ivory / cream utility explorer shorts & trousers
    "pant_lit": hex_rgb("#F6F0E0"),
    "pant_mid": hex_rgb("#EAE0CA"),
    "pant_shd": hex_rgb("#C8BBA0"),
    "pant_cuff": hex_rgb("#DED3BB"),
    "pant_ink": hex_rgb("#685D4A"),
    "pant_stitch_hi": hex_rgb("#FBF8F0"),
    # Explorer crew socks (female variant)
    "sock_cream": hex_rgb("#F5F2EA"),
    "sock_shd": hex_rgb("#D8D1C2"),
    # Rugged off-white/stone commuter sneakers/boots
    "shoe_sole": hex_rgb("#F4F0E7"),
    "shoe_tread": hex_rgb("#36383B"),
    "shoe_upper": hex_rgb("#EFEBE2"),
    "shoe_panel": hex_rgb("#DDD6C8"),
    "shoe_olive": hex_rgb("#455634"),
    "shoe_gold": hex_rgb("#E2AB32"),
    "shoe_lace": hex_rgb("#676A6E"),
    "shoe_collar": hex_rgb("#364429"),
    "shoe_ink": hex_rgb("#2E312B"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_CHEST_PKT = ((0.00, 0.34), (0.54, 0.64))
ZONE_COLLAR = ((0.34, 0.56), (0.54, 0.64))
ZONE_ZIP_PULL = ((0.56, 0.72), (0.54, 0.64))
ZONE_INNER_TEE = ((0.72, 0.83), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.83, 0.92), (0.54, 0.64))
ZONE_THIGH_PKT = ((0.92, 1.00), (0.54, 0.64))
ZONE_SLEEVE = ((0.00, 1.00), (0.34, 0.54))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.08, 0.25))
ZONE_THIGH_FLAP = ((0.00, 0.22), (0.00, 0.08))
ZONE_SOCK = ((0.22, 0.46), (0.00, 0.08))
ZONE_SHOE = ((0.46, 1.00), (0.00, 0.08))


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


def _sd_polygon(px: np.ndarray, py: np.ndarray, pts: list[tuple[float, float]]) -> np.ndarray:
    n = len(pts)
    d2 = np.full_like(px, 1e9, dtype=np.float32)
    inside = np.zeros(px.shape, dtype=bool)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        ex, ey = x1 - x0, y1 - y0
        wx, wy = px - x0, py - y0
        denom = max(1e-8, ex * ex + ey * ey)
        t = np.clip((wx * ex + wy * ey) / denom, 0.0, 1.0)
        bx = wx - ex * t
        by = wy - ey * t
        d2 = np.minimum(d2, bx * bx + by * by)
        cond = ((y0 <= py) & (py < y1)) | ((y1 <= py) & (py < y0))
        cross_x = x0 + (py - y0) * ex / (ey if abs(ey) > 1e-8 else 1e-8)
        inside ^= cond & (px < cross_x)
    d = np.sqrt(d2)
    return np.where(inside, -d, d)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_stripe_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse soft-cloth cel atlas for `stripe` (woman & man)."""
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

    shd_tint_jkt = (0.68, 0.70, 0.66)
    hi_tint_jkt = (1.13, 1.13, 1.10)
    shd_tint_pant = (0.80, 0.78, 0.73)
    hi_tint_pant = (1.07, 1.07, 1.05)

    # =========================================================================
    # ZONE A: Forest-Olive Explorer Zip Jacket Torso
    # Bold gold + cream horizontal chest stripe, navy center zip placket & slanted lower zip welts!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft matte-canvas form lighting
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.35, 0.85, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.74) * 0.58, PAL["jkt_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.13, 0.24, v)
    blend_rgb(sub, side_ao * 0.55, PAL["jkt_shd"])

    # 2. SIGNATURE HORIZONTAL EXPLORER CHEST STRIPE (Gold upper band + crisp Cream lower band!)
    # Wraps continuously around front & back upper chest (v in [0.60, 0.71]) BEFORE cel fold modulation!
    gold_band = smoothstep(0.642, 0.648, v) * (1.0 - smoothstep(0.704, 0.710, v))
    cream_band = smoothstep(0.606, 0.612, v) * (1.0 - smoothstep(0.642, 0.648, v))
    blend_rgb(sub, gold_band, PAL["gold_mid"])
    blend_rgb(sub, gold_band * chest_sheen * 0.45, PAL["gold_lit"])
    blend_rgb(sub, gold_band * side_ao * 0.52, PAL["gold_shd"])
    blend_rgb(sub, cream_band, PAL["stripe_cream"])
    blend_rgb(sub, cream_band * side_ao * 0.38, PAL["pant_shd"])
    # Crisp stitched edges framing the chest stripe
    for v_st in (0.608, 0.645, 0.707):
        blend_rgb(sub, (1.0 - smoothstep(0.0022, 0.0052, np.abs(v - v_st))) * 0.72, PAL["jkt_ink"])

    # Back upper yoke tailored seam across shoulder blades
    back_mask = 1.0 - smoothstep(0.18, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, np.abs(v - 0.77))) * back_mask * 0.55, PAL["jkt_ink"])

    # 3. Soft contact AO behind twin 3D chest pockets (below the cream chest stripe: v in [0.40, 0.56])
    for pcx in (0.422, 0.578):
        d_pao = _sd_polygon(u, v, [
            (pcx - 0.044, 0.405), (pcx + 0.044, 0.405),
            (pcx + 0.044, 0.555), (pcx - 0.044, 0.555),
        ])
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.016, d_pao)) * 0.28, PAL["jkt_shd"])

    # 4. Slanted Deep-Navy Lower Hand-Pocket Zip Welts (signature detail from `stripe.png`!)
    for (ax, ay, bx, by) in [
        (0.365, 0.220, 0.432, 0.365),
        (0.635, 0.220, 0.568, 0.365),
    ]:
        d_pw = _sd_segment(u, v, ax, ay, bx, by)
        blend_rgb(sub, 1.0 - smoothstep(0.009, 0.014, d_pw), PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.0022, 0.0045, d_pw)) * 0.75, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.017, np.abs(d_pw - 0.012))) * 0.45, PAL["jkt_ink"])

    # 5. Deep Expedition-Navy Center Front Zip Placket (u = 0.50, full height!)
    du_zip = np.abs(u - 0.50)
    placket = 1.0 - smoothstep(0.015, 0.020, du_zip)
    blend_rgb(sub, placket, PAL["navy_mid"])
    # Center zipper teeth track + crisp stitched placket borders
    zip_teeth = (1.0 - smoothstep(0.0025, 0.0055, du_zip)) * (0.55 + 0.45 * np.cos(v * 95.0 * math.pi * 2.0))
    blend_rgb(sub, zip_teeth * 0.72, PAL["navy_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0045, np.abs(du_zip - 0.017))) * 0.85, PAL["navy_ink"])

    # Raglan shoulder stitch seams
    for ax, ay, bx, by in [
        (0.425, 0.96, 0.282, 0.64),
        (0.575, 0.96, 0.718, 0.64),
        (0.075, 0.96, 0.218, 0.64),
        (0.925, 0.96, 0.782, 0.64),
    ]:
        paint_seam_line(
            sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.014), (bx, by),
            width=0.0028, ink_rgb=PAL["jkt_ink"], ink_strength=0.72,
        )

    # 6. HoYoverse Soft-Cloth Jacket Folds (applied OVER stripes so stripes shade naturally!)
    paint_cel_fold(
        sub, u, v, (0.285, 0.66), (0.335, 0.59), (0.392, 0.51),
        shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.60,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.715, 0.66), (0.665, 0.59), (0.608, 0.51),
        shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
        shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.60,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.298, 0.50), (0.336, 0.42), (0.376, 0.34),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.702, 0.50), (0.664, 0.42), (0.624, 0.34),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
        shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    # Back jacket drape folds
    paint_cel_fold(
        sub, u, v, (0.215, 0.65), (0.165, 0.55), (0.110, 0.43),
        shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
        shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.52,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.785, 0.65), (0.835, 0.55), (0.890, 0.43),
        shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
        shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.52,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )

    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.143, v_top=0.31, num_pleats=10, phase_offset=0.4,
        shadow_strength=0.42, highlight_strength=0.28, ink_rgb=PAL["jkt_ink"],
        shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt, ink_strength=0.46,
    )

    # 7. Ribbed Olive Waistband Hem (v in [0.00, 0.143]) with continuous center navy zip placket
    rib_zone = 1.0 - smoothstep(0.140, 0.146, v)
    rib_no_zip = rib_zone * (1.0 - placket)
    blend_rgb(sub, rib_no_zip, PAL["jkt_rib"])
    rib_wave = np.cos(u * 28.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, rib_wave) * rib_no_zip * 0.28, PAL["jkt_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, rib_wave) * rib_no_zip * 0.45, PAL["jkt_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, rib_wave) * rib_no_zip * 0.65, PAL["jkt_ink"])
    blend_rgb(sub, smoothstep(0.10, 0.142, v) * rib_no_zip * 0.42, PAL["jkt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.143))) * (1.0 - placket) * 0.88, PAL["jkt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.88, PAL["jkt_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=185.0, weave_freq_v=150.0, fleece_mottle=0.014, seed=19)

    # =========================================================================
    # ZONE B: 3D Surface-Snapped Twin Chest Utility Flap Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CHEST_PKT)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.15, 0.42, np.abs(u - 0.50))) * smoothstep(0.20, 0.80, v) * 0.46, PAL["jkt_lit"])
    side_w = 1.0 - smoothstep(0.06, 0.14, np.minimum(u, 1.0 - u))
    bot_w = 1.0 - smoothstep(0.05, 0.14, v)
    blend_rgb(sub, np.maximum(side_w, bot_w) * 0.62, PAL["jkt_shd"])
    # Upper overhanging pocket flap visual seam + subtle shadow right under flap (v = 0.64)
    in_flap = smoothstep(0.63, 0.66, v)
    blend_rgb(sub, in_flap * 0.30, PAL["jkt_lit"])
    under_flap = smoothstep(0.48, 0.63, v) * (1.0 - in_flap)
    blend_rgb(sub, under_flap * 0.58, PAL["jkt_shd"])
    d_fl = _sd_segment(u, v, 0.14, 0.64, 0.86, 0.64)
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, d_fl)) * 0.82, PAL["jkt_ink"])
    # Subtle brass snap button centered on chest pocket flap
    d_sn = np.sqrt(((u - 0.50) / 0.065) ** 2 + ((v - 0.74) / 0.085) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, d_sn), PAL["metal_brass"])
    # Clean inner topstitching border on flat face
    d_bdr = np.minimum(np.minimum(np.abs(u - 0.18), np.abs(u - 0.82)), np.abs(v - 0.16))
    in_face = smoothstep(0.14, 0.19, u) * smoothstep(0.14, 0.19, 1.0 - u) * smoothstep(0.12, 0.17, v) * (1.0 - smoothstep(0.84, 0.90, v))
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, d_bdr)) * in_face * 0.55, PAL["jkt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=60.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=27)

    # =========================================================================
    # ZONE C: Closed Double-Walled Explorer Stand Collar
    # Outer wall (v=[0..0.84]): forest-olive base + iconic goldenrod upper collar band!
    # Inner wall (v=[0.86..1.00]): clean single-color warm cream lining (OutlineTaper=1.0!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.845, 0.862, v)
    # Iconic goldenrod yellow explorer stand collar accent on upper outer collar (v in [0.42, 0.85])!
    gold_col = smoothstep(0.40, 0.44, v) * in_outer_col
    blend_rgb(sub, gold_col, PAL["gold_mid"])
    blend_rgb(sub, gold_col * smoothstep(0.55, 0.82, v) * 0.42, PAL["gold_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.38, v)) * in_outer_col * 0.55, PAL["jkt_shd"])
    # Crisp stitched seam between olive base & goldenrod band + vertical knit rib texture on collar
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.025, np.abs(v - 0.42))) * 0.78, PAL["jkt_ink"])
    c_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.35, -0.92, c_rib) * gold_col * 0.24, PAL["gold_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=65.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=33)
    # Single-color warm cream collar interior (v >= 0.86) — zero stripes, zero Z-fighting!
    in_inner_col = smoothstep(0.850, 0.868, v)
    blend_rgb(sub, in_inner_col, PAL["collar_in"])

    # Metallic Brass Zipper Pull Tab
    sub, u, v = zone_slice(ZONE_ZIP_PULL)
    sub[..., :3] = PAL["metal_brass"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.minimum(u, 1.0 - u))) * 0.55, PAL["metal_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.18, v)) * 0.45, PAL["metal_shd"])

    # Solid warm-white compact InnerTee
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["inner_tee"]
    sub[..., 3] = 1.0

    # Bare Anime Neck & Leg Skin (matched directly to mannequin cheek median!)
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    skin_chin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.70, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.68, skin_chin_shd)

    # 3D Utility Thigh Pocket Body (warm ivory/cream for male explorer trousers)
    sub, u, v = zone_slice(ZONE_THIGH_PKT)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.14, 0.38, np.abs(u - 0.50))) * smoothstep(0.18, 0.78, v) * 0.48, PAL["pant_lit"])
    sw_p = 1.0 - smoothstep(0.08, 0.16, np.minimum(u, 1.0 - u))
    bw_p = 1.0 - smoothstep(0.06, 0.15, v)
    blend_rgb(sub, np.maximum(sw_p, bw_p) * 0.60, PAL["pant_shd"])
    blend_rgb(sub, smoothstep(0.64, 0.86, v) * 0.55, PAL["pant_shd"])
    d_pl = _sd_segment(u, v, 0.50, 0.16, 0.50, 0.78)
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.025, d_pl)) * 0.45, PAL["pant_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=45.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=41)

    # =========================================================================
    # ZONE D: Forest-Olive Explorer Sleeves + Twin Goldenrod Upper-Arm Stripes + Ribbed Cuffs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.82, v)
    blend_rgb(sub, outer_hi * 0.52, PAL["jkt_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.56, PAL["jkt_shd"])

    # SIGNATURE TWIN GOLDENROD UPPER-ARM EXPLORER STRIPES (thick band + thin companion band below!)
    band_hi = smoothstep(0.655, 0.663, v) * (1.0 - smoothstep(0.718, 0.726, v))
    band_lo = smoothstep(0.602, 0.610, v) * (1.0 - smoothstep(0.630, 0.638, v))
    gold_slv = np.maximum(band_hi, band_lo)
    blend_rgb(sub, gold_slv, PAL["gold_mid"])
    blend_rgb(sub, gold_slv * outer_hi * 0.45, PAL["gold_lit"])
    blend_rgb(sub, gold_slv * inner_arm * 0.52, PAL["gold_shd"])
    for vs in (0.606, 0.634, 0.659, 0.722):
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0058, np.abs(v - vs))) * 0.68, PAL["jkt_ink"])

    # Soft cloth elbow folds + forearm drape + wrist gather pleats (shaded OVER the gold stripes!)
    paint_cel_fold(
        sub, u, v, (0.08, 0.59), (0.20, 0.56), (0.34, 0.51),
        shadow_width=0.035, highlight_width=0.024, ink_width=0.0032,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.60,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.92, 0.59), (0.80, 0.56), (0.66, 0.51),
        shadow_width=0.035, highlight_width=0.024, ink_width=0.0032,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.60,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.20, 0.42), (0.32, 0.34), (0.44, 0.25),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.52,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_cel_fold(
        sub, u, v, (0.80, 0.42), (0.68, 0.34), (0.56, 0.25),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.52,
        ink_rgb=PAL["jkt_ink"], shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt,
    )
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.160, v_top=0.34, num_pleats=8, phase_offset=0.35,
        shadow_strength=0.48, highlight_strength=0.32, ink_rgb=PAL["jkt_ink"],
        shadow_tint=shd_tint_jkt, highlight_tint=hi_tint_jkt, ink_strength=0.48,
    )

    # Ribbed Olive Wrist Cuffs (v in [0.00, 0.160]) with subtle gold cuff-edge piping!
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)
    blend_rgb(sub, in_cuff, PAL["jkt_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.28, PAL["jkt_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.46, PAL["jkt_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, c_wave) * in_cuff * 0.68, PAL["jkt_ink"])
    # Subtle goldenrod explorer tip stripe right near the cuff top seam
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.015, np.abs(v - 0.132))) * in_cuff * 0.90, PAL["gold_mid"])
    blend_rgb(sub, smoothstep(0.11, 0.160, v) * in_cuff * 0.35, PAL["jkt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160))) * 0.88, PAL["jkt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.88, PAL["jkt_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.012, seed=49)

    # =========================================================================
    # ZONE E1: Warm Ivory / Cream Utility Explorer Pelvis / Hip / Slanted Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.56, PAL["pant_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["pant_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.34, PAL["pant_shd"])

    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.14),
                    width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.68)
    paint_cel_fold(
        sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
        shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.46,
        ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
    )
    paint_cel_fold(
        sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
        shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.46,
        ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
    )
    # Slanted explorer hip pockets
    paint_seam_line(sub, u, v, (0.390, 0.88), (0.372, 0.62), (0.360, 0.34),
                    width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.62)
    paint_seam_line(sub, u, v, (0.610, 0.88), (0.628, 0.62), (0.640, 0.34),
                    width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.62)
    # Continuous outer hip seam piping (1:1 aligned with u=0.50 outer leg seam!)
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, du_h)) * 0.60, PAL["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(du_h - 0.009))) * 0.58, PAL["pant_stitch_hi"])
    # Back seat seam + under-seat drape creases + subtle welt back-pocket hints
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.62)
    for bp_a, bp_b in ((0.06, 0.17), (0.83, 0.94)):
        d_bp = _sd_segment(u, v, bp_a, 0.60, bp_b, 0.60)
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, d_bp)) * 0.52, PAL["pant_ink"])
    paint_cel_fold(
        sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.52,
        ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
    )
    paint_cel_fold(
        sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0024,
        shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.52,
        ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=170.0, weave_freq_v=85.0, fleece_mottle=0.014, seed=59)

    # =========================================================================
    # ZONE E2: Warm Ivory Utility Explorer Shorts (Woman) vs. Explorer Trousers (Man)
    # u=0.50 = OUTER LATERAL LEG; u=0.75 = FRONT; u=0.25 = BACK; u=0/1 = INNER LEG
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.52, PAL["pant_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.36), PAL["pant_lit"])

    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.minimum(u, 1.0 - u))) * 0.60, PAL["pant_ink"])
    du_side = np.abs(u - 0.50)

    if not is_male:
        # FEMALE TAILORED CUFFED EXPLORER SHORTS
        in_body = smoothstep(0.11, 0.13, v)
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, du_side)) * in_body * 0.62, PAL["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(du_side - 0.009))) * in_body * 0.58, PAL["pant_stitch_hi"])
        # Subtle olive explorer utility tab near outer hem!
        tab_m = (1.0 - smoothstep(0.032, 0.040, du_side)) * smoothstep(0.12, 0.14, v) * (1.0 - smoothstep(0.24, 0.26, v))
        blend_rgb(sub, tab_m, PAL["jkt_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(du_side - 0.036))) * smoothstep(0.12, 0.14, v) * (1.0 - smoothstep(0.24, 0.26, v)) * 0.70, PAL["jkt_ink"])
        # Soft tailored shorts drape folds
        paint_cel_fold(
            sub, u, v, (0.86, 0.84), (0.79, 0.52), (0.74, 0.18),
            shadow_width=0.040, highlight_width=0.030, ink_width=0.0022,
            shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.24, ink_strength=0.30,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.70, 0.78), (0.67, 0.46), (0.64, 0.15),
            shadow_width=0.032, highlight_width=0.024, ink_width=0.0020,
            shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.20, ink_strength=0.26,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.16, 0.80), (0.23, 0.50), (0.28, 0.18),
            shadow_width=0.038, highlight_width=0.028, ink_width=0.0022,
            shadow_side=-1.0, shadow_strength=0.32, highlight_strength=0.22, ink_strength=0.28,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        # Clean turned-up tailored shorts cuff hem (v in [0.00, 0.12])
        cuff_m = 1.0 - smoothstep(0.115, 0.125, v)
        blend_rgb(sub, cuff_m, PAL["pant_cuff"])
        blend_rgb(sub, smoothstep(0.08, 0.12, v) * cuff_m * 0.35, PAL["pant_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.120))) * 0.78, PAL["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, v)) * 0.82, PAL["pant_ink"])
    else:
        # MALE FULL-LENGTH WARM CREAM EXPLORER UTILITY TROUSERS (faithful to `stripe.png`!)
        in_leg_body = smoothstep(0.055, 0.065, v)
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, du_side)) * in_leg_body * 0.62, PAL["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(du_side - 0.009))) * in_leg_body * 0.58, PAL["pant_stitch_hi"])

        # Contact AO behind 3D outer-thigh utility pocket (v in [0.58, 0.78], u near 0.50)
        d_tp_ao = _sd_polygon(u, v, [(0.40, 0.57), (0.60, 0.57), (0.60, 0.79), (0.40, 0.79)])
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.022, d_tp_ao)) * 0.36, PAL["pant_shd"])

        # Natural soft explorer trouser folds (upper thigh, gentle knee, back knee, soft hem break)
        paint_cel_fold(
            sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
            shadow_width=0.036, highlight_width=0.028, ink_width=0.0024,
            shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.42,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.90, 0.525), (0.80, 0.502), (0.68, 0.482),
            shadow_width=0.030, highlight_width=0.022, ink_width=0.0020,
            shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.26, ink_strength=0.38,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.84, 0.448), (0.76, 0.462), (0.68, 0.472),
            shadow_width=0.024, highlight_width=0.018, ink_width=0.0016,
            shadow_side=1.0, shadow_strength=0.28, highlight_strength=0.20, ink_strength=0.30,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.43, 0.50),
            shadow_width=0.038, highlight_width=0.026, ink_width=0.0024,
            shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.44,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        # Soft trouser break creases above the sneaker collar
        paint_cel_fold(
            sub, u, v, (0.10, 0.19), (0.50, 0.16), (0.90, 0.20),
            shadow_width=0.038, highlight_width=0.030, ink_width=0.0024,
            shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.30, ink_strength=0.46,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        paint_cel_fold(
            sub, u, v, (0.16, 0.11), (0.54, 0.095), (0.92, 0.12),
            shadow_width=0.034, highlight_width=0.026, ink_width=0.0022,
            shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.48,
            ink_rgb=PAL["pant_ink"], shadow_tint=shd_tint_pant, highlight_tint=hi_tint_pant,
        )
        # Tailored double-stitched straight trouser cuff hem (v in [0.00, 0.060])
        hem_m = 1.0 - smoothstep(0.056, 0.062, v)
        blend_rgb(sub, hem_m, PAL["pant_cuff"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.060))) * 0.78, PAL["pant_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=160.0, weave_freq_v=185.0, fleece_mottle=0.014, seed=63)

    # =========================================================================
    # ZONE F: Thigh Pocket Flap (Man), Explorer Crew Socks (Woman), Rugged Commuter Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_THIGH_FLAP)
    sub[..., :3] = PAL["pant_lit"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.65, v)) * 0.36, PAL["pant_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.15, v)) * 0.65, PAL["pant_shd"])
    d_fb = _sd_segment(u, v, 0.12, 0.18, 0.88, 0.18)
    blend_rgb(sub, (1.0 - smoothstep(0.016, 0.032, d_fb)) * 0.70, PAL["pant_ink"])
    d_sn2 = np.sqrt(((u - 0.50) / 0.070) ** 2 + ((v - 0.38) / 0.120) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, d_sn2), PAL["metal_brass"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=50.0, weave_freq_v=35.0, fleece_mottle=0.010, seed=71)

    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_cream"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.28, PAL["sock_shd"])
    # Forest-olive + goldenrod explorer twin stripes near crew sock cuff!
    blend_rgb(sub, 1.0 - smoothstep(0.026, 0.042, np.abs(v - 0.74)), PAL["jkt_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.036, np.abs(v - 0.85)), PAL["gold_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.030, 1.0 - v)) * 0.55, PAL["jkt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=77)

    # Rugged Walnut-Olive Outdoor Trail Ankle Boots (chunky charcoal lug sole + walnut nubuck + padded olive collar + gold laces!)
    sub, u, v = zone_slice(ZONE_SHOE)
    boot_lit = hex_rgb("#9B7250")
    boot_mid = hex_rgb("#7C5639")
    boot_shd = hex_rgb("#583B26")
    boot_ink = hex_rgb("#2E1E13")
    boot_lug = hex_rgb("#26292B")
    boot_midsole = hex_rgb("#59544C")
    boot_bumper = hex_rgb("#353937")
    sub[..., :3] = boot_mid
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.62, v) * 0.55, boot_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.24, np.minimum(u, 1.0 - u))) * 0.45, boot_shd)
    # Chunky outdoor lug outsole + stone-charcoal midsole (v < 0.24)
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.24, v), boot_midsole)
    blend_rgb(sub, 1.0 - smoothstep(0.10, 0.125, v), boot_lug)
    lug_teeth = (1.0 - smoothstep(0.09, 0.11, v)) * (0.5 + 0.5 * np.cos(u * 26.0 * math.pi * 2.0))
    blend_rgb(sub, lug_teeth * 0.50, hex_rgb("#16181A"))
    blend_rgb(sub, (1.0 - smoothstep(0.009, 0.020, np.abs(v - 0.235))) * 0.85, boot_ink)
    # Reinforced rubber toe bumper & forest-olive heel stabilizer
    mudguard = (1.0 - smoothstep(0.19, 0.23, np.abs(u - 0.50))) * smoothstep(0.23, 0.25, v) * (1.0 - smoothstep(0.41, 0.45, v))
    heel_pan = (1.0 - smoothstep(0.13, 0.17, np.minimum(u, 1.0 - u))) * smoothstep(0.23, 0.26, v) * (1.0 - smoothstep(0.66, 0.70, v))
    blend_rgb(sub, mudguard, boot_bumper)
    blend_rgb(sub, heel_pan, PAL["jkt_shd"])
    # Gusseted boot tongue + brass speed-hook lacing + goldenrod explorer cord laces!
    tongue = (1.0 - smoothstep(0.095, 0.118, np.abs(u - 0.50))) * smoothstep(0.44, 0.48, v)
    blend_rgb(sub, tongue, boot_shd)
    for lv in (0.50, 0.58, 0.66, 0.74, 0.82):
        dl = _sd_segment(u, v, 0.41, lv, 0.59, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.021, dl)) * tongue, PAL["gold_mid"])
        for eu in (0.39, 0.61):
            em = (1.0 - smoothstep(0.010, 0.017, np.abs(u - eu))) * (1.0 - smoothstep(0.015, 0.024, np.abs(v - lv)))
            blend_rgb(sub, em, PAL["gold_lit"])
    # Padded forest-olive ankle collar cuff at top of trail boot (v > 0.83)
    collar = smoothstep(0.83, 0.86, v) * (1.0 - tongue * 0.75)
    blend_rgb(sub, collar, PAL["jkt_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.84))) * (1.0 - tongue * 0.75) * 0.80, boot_ink)
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=80.0, weave_freq_v=36.0, fleece_mottle=0.012, seed=79)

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
        u_steps = nu if closed_u else (nu - 1)
        for iu in range(u_steps):
            niu = (iu + 1) % nu
            u0 = iu / float(u_steps)
            u1 = (iu + 1) / float(u_steps)
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u0, v1, zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.02, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.98, zone)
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


def build_tube_along_spine(
    name: str,
    spine: list[Vector],
    rads: list[float],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    nu: int = 8,
    flatten_y: float = 1.0,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    rings = []
    n = len(spine)
    for i, (pt, rad) in enumerate(zip(spine, rads)):
        tang = (spine[min(n - 1, i + 1)] - spine[max(0, i - 1)])
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        ref = Vector((0.0, 1.0, 0.0))
        if abs(tang.dot(ref)) > 0.92:
            ref = Vector((1.0, 0.0, 0.0))
        u_ax = tang.cross(ref).normalized()
        v_ax = u_ax.cross(tang).normalized()
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / nu
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def transfer_weights_from_surface(
    obj: bpy.types.Object,
    source_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = source_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def build_surface_snapped_chest_pocket(
    name: str,
    target_obj: bpy.types.Object,
    sgn: float,
    x_inner: float,
    x_outer: float,
    z_bot: float,
    z_top: float,
    proud_dist: float,
    embed_dist: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    taper_val: float = 0.28,
) -> bpy.types.Object:
    """Build a crisp 3D surface-snapped utility chest pocket on the front of JacketWhole."""
    u_prof = [0.00, 0.10, 0.22, 0.36, 0.50, 0.64, 0.78, 0.90, 1.00]
    u_elev = [0.00, 0.76, 0.98, 1.00, 1.00, 1.00, 0.98, 0.76, 0.00]
    v_prof = [0.00, 0.10, 0.22, 0.42, 0.60, 0.70, 0.82, 0.92, 1.00]
    # Slightly prouder over the top flap section (v >= 0.65)
    v_elev = [0.00, 0.78, 0.95, 0.95, 0.92, 1.08, 1.08, 0.80, 0.00]

    rings: list[list[Vector]] = []
    for iv, fv in enumerate(v_prof):
        z_cur = z_bot + (z_top - z_bot) * fv
        ev = v_elev[iv]
        ring: list[Vector] = []
        for iu, fu in enumerate(u_prof):
            x_cur = sgn * (x_inner + (x_outer - x_inner) * fu)
            probe = Vector((x_cur, -0.26, z_cur))
            ok, loc, nrm, _ = target_obj.closest_point_on_mesh(probe)
            if ok:
                out_n = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if out_n.y > 0.0:
                    out_n = Vector((0.0, -1.0, 0.0))
                elev = u_elev[iu] * ev
                offset = -embed_dist + (proud_dist + embed_dist) * elev
                ring.append(loc + out_n * offset)
            else:
                ring.append(Vector((x_cur, -0.11 - proud_dist * u_elev[iu] * ev, z_cur)))
        rings.append(ring)

    if sgn < 0.0:
        rings = [list(reversed(r)) for r in rings]

    obj = build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names,
        weight_fn=lambda _co: {"Chest": 1.0},
        closed_u=False, taper_val=taper_val, v_coords=v_prof,
    )
    transfer_weights_from_surface(obj, target_obj, bone_names)
    return obj


def build_surface_snapped_thigh_box(
    name: str,
    target_obj: bpy.types.Object,
    leg_center_fn,
    sgn: float,
    z_bot: float,
    z_top: float,
    ang_half_deg: float,
    proud_dist: float,
    embed_dist: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    taper_val: float = 0.22,
) -> bpy.types.Object:
    """Build a crisp 3D surface-snapped utility thigh pocket or flap on BottomsWhole."""
    u_prof = [0.00, 0.09, 0.18, 0.30, 0.42, 0.50, 0.58, 0.70, 0.82, 0.91, 1.00]
    u_elev = [0.00, 0.74, 0.96, 1.00, 0.94, 0.90, 0.94, 1.00, 0.96, 0.74, 0.00]
    v_prof = [0.00, 0.09, 0.20, 0.40, 0.60, 0.78, 0.91, 1.00]
    v_elev = [0.00, 0.78, 0.98, 1.00, 1.00, 0.96, 0.76, 0.00]

    ang_half = math.radians(ang_half_deg)
    rings: list[list[Vector]] = []
    for iv, fv in enumerate(v_prof):
        z_cur = z_bot + (z_top - z_bot) * fv
        bc = leg_center_fn(z_cur)
        ev = v_elev[iv]
        ring: list[Vector] = []
        for iu, fu in enumerate(u_prof):
            ang = -ang_half + 2.0 * ang_half * fu
            probe_dir = Vector((sgn * math.cos(ang), -math.sin(ang), 0.0)).normalized()
            probe = Vector((bc.x, bc.y, z_cur)) + probe_dir * 0.18
            ok, loc, nrm, _ = target_obj.closest_point_on_mesh(probe)
            if ok:
                out_n = nrm.normalized() if nrm.length_squared > 1e-8 else probe_dir
                if out_n.dot(probe_dir) < 0.0:
                    out_n = probe_dir
                dir_n = (out_n * 0.75 + probe_dir * 0.25).normalized()
                elev = u_elev[iu] * ev
                offset = -embed_dist + (proud_dist + embed_dist) * elev
                ring.append(loc + dir_n * offset)
            else:
                ring.append(Vector((bc.x, bc.y, z_cur)) + probe_dir * (0.08 + proud_dist * u_elev[iu] * ev))
        rings.append(ring)

    if sgn < 0.0:
        rings = [list(reversed(r)) for r in rings]

    obj = build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names,
        weight_fn=lambda _co: {"Hips": 1.0},
        closed_u=False, taper_val=taper_val, v_coords=v_prof,
    )
    transfer_weights_from_surface(obj, target_obj, bone_names)
    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for `stripe` (Female & Male Companion Blends)
# -----------------------------------------------------------------------------

def build_stripe_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "stripe"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_stripe_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "stripe"),
        None,
    )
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
    p_wr_l = bone_pos(arm, "LeftWrist")
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")

    hips_z = p_hips.z
    chest_z = p_chest.z
    head_z = p_head.z
    sh_z = p_sh_l.z
    neck_z = head_z - (0.044 if not is_male else 0.048)
    s = head_z / 1.3723

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.14 * _sstep(neck_z + 0.01 * s, neck_z + 0.065 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit Covered-Bone Culling keeping Head + all 10 fingers + 2.8 cm forearm tuck)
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

    z_shoe_cut = 0.088 * s
    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom == "Head":
            continue
        if dom in (
            "Hips", "Chest",
            "LeftArm", "RightArm",
            "LeftThigh", "RightThigh",
            "LeftLeg", "RightLeg",
            "LeftFoot", "RightFoot",
        ):
            to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            if c.z > p_wr_l.z + 0.028 * s:
                to_del.append(f)
        elif c.z < z_shoe_cut:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin + Compact Solid-White InnerTee
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.016 if not is_male else 0.010)
    z_hem = hips_z - (0.044 if not is_male else 0.052) * s
    z_rib_top = z_hem + 0.050 * s
    z_neck_rim = neck_z + 0.006 * s

    body = AnimeBodyProfile(
        is_male=is_male,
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

    def torso_jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.20) -> tuple[float, float, float]:
        ease_x = (0.009 if not is_male else 0.010) * s + extra_pad
        ease_f = (0.010 if not is_male else 0.011) * s + extra_pad
        ease_b = (0.011 if not is_male else 0.012) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.046 * s, 0.046 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
        (head_z - 0.012 * s, nk_r * 0.98, -nk_r * 1.00, nk_r * 0.92, 0.66),
        (head_z + 0.016 * s, nk_r * 0.95, -nk_r * 0.94, nk_r * 0.90, 0.84),
        (head_z + 0.046 * s, nk_r * 0.86, -nk_r * 0.82, nk_r * 0.82, 1.00),
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Compact Solid-White Inner Crewneck Collar Bib strictly INSIDE stand collar inner wall
    # (rx <= nk_r * 1.15, yb <= nk_r * 1.08 -> 100% enclosed behind/beside CollarOuter, zero back/shoulder poke!)
    z_v_apex = z_neck_rim - 0.044 * s
    z_tee_top = neck_z + 0.002 * s
    n_tee_u = 48
    tee_v_specs = [
        (0.00, z_v_apex - 0.020 * s, nk_r * 0.96, nk_r * 1.04, nk_r * 0.94, 0),
        (0.24, z_v_apex - 0.004 * s, nk_r * 1.06, nk_r * 1.16, nk_r * 1.00, 0),
        (0.50, z_v_apex + 0.012 * s, nk_r * 1.12, nk_r * 1.18, nk_r * 1.04, 0),
        (0.76, neck_z - 0.012 * s,   nk_r * 1.14, nk_r * 1.15, nk_r * 1.05, 0),
        (0.91, z_tee_top - 0.004 * s, nk_r * 1.13, nk_r * 1.11, nk_r * 1.04, 1),
        (0.96, z_tee_top,            nk_r * 1.11, nk_r * 1.09, nk_r * 1.02, 2),
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88, nk_r * 0.84, 3),
    ]
    tee_rings = []
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            rx, yf, yb = rx_cap, -yf_cap, yb_cap
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.010 * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    inner_tee_obj = build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED EXPLORER ZIP JACKET + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.12),
        (0.008, z_hem,                 0.005 * s,  0.0, 0.0, 0.12),
        (0.072, z_hem + 0.025 * s,     0.005 * s,  0.0, 0.0, 0.12),
        (0.136, z_rib_top - 0.003 * s, 0.005 * s,  0.0, 0.0, 0.14),
        (0.145, z_rib_top + 0.002 * s, 0.008 * s,  0.4, 0.25, 0.20),
        (0.175, z_rib_top + 0.018 * s, 0.012 * s,  0.8, 0.65, 0.22),
        (0.225, z_rib_top + 0.048 * s, 0.009 * s,  0.6, 0.55, 0.20),
        (0.300, z_rib_top + 0.088 * s, 0.004 * s,  0.3, 0.4, 0.18),
        (0.400, z_rib_top + 0.138 * s, 0.002 * s,  0.12, 0.25, 0.16),
        (0.520, z_rib_top + 0.195 * s, 0.002 * s,  0.0, 0.18, 0.16),
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.10, 0.14),  # 10 armhole bottom
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.12),   # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.09),   # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.05),   # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.02),   # 14 armhole top
        (0.985, sh_z + 0.036 * s,      -0.001 * s, 0.0, 0.0, 0.00),   # 15 open neckline tucked seamlessly inside outer collar base
        (1.000, sh_z + 0.026 * s,      -0.003 * s, 0.0, 0.0, 0.00),   # 16 hidden return tucked inside outer collar wall
    ]

    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.014 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)
    # Stand collar inner radius is <= 0.058*s (woman) / 0.064*s (man); keep JacketWhole neckline strictly outside!
    rx_col_base = 0.068 * s if not is_male else 0.075 * s
    rx_sh_top = max(rx_col_base + 0.008 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.145, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.002 * s if v_uv < 0.14 else 0.006 * s) * hem_w)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.006 * s)
            # Slope smoothly into the nape inside CollarOuter's outer wall (nk_r*1.66)
            # while staying strictly outside CollarOuter's inner wall (nk_r*1.18)
            yb = min(yb, nk_r * 1.60) if v_uv >= 0.96 else min(yb, abs(body.torso_bounds(sh_z + 0.02 * s)[1]) + 0.006 * s)
            yb = max(yb, nk_r * 1.38)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0032 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.72:
                # Subtle crisp stand-collar front zip drop + high flush back neckline inside CollarOuter
                front_v = max(0.0, math.cos(az)) ** 2.2
                back_v = max(0.0, -math.cos(az)) ** 1.6
                drop_f = max(0.044 * s, (z_ring - (z_v_apex - 0.016 * s)))
                drop_b = 0.006 * s
                t_top = _sstep(0.72, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-segment tailored explorer jacket sleeves + 3-ring rounded anime deltoid dome
    sleeve_rings_by_side: dict[str, list[list[Vector]]] = {}
    sleeve_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = (p_el - p_sh)
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = (p_wr - p_el)
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        k_m = 1.04 if is_male else 1.00
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.041 * s * k_m, 0.185, 0.35, 0.25, None),
            (p_el.lerp(p_wr, 0.725), 0.049 * s * k_m, 0.240, 0.70, 0.50, None),
            (p_el.lerp(p_wr, 0.635), 0.051 * s * k_m, 0.310, 0.60, 0.45, None),
            (p_el.lerp(p_wr, 0.510), 0.049 * s * k_m, 0.385, 0.45, 0.35, None),
            (p_el.lerp(p_wr, 0.350), 0.047 * s * k_m, 0.460, 0.25, 0.25, None),
            (p_el.lerp(p_wr, 0.160), 0.045 * s * k_m, 0.535, 0.15, 0.18, None),
            (p_el,                   0.044 * s * k_m, 0.590, 0.15, 0.18, None),
            (p_sh.lerp(p_el, 0.720), 0.045 * s * k_m, 0.675, 0.10, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.046 * s * k_m, 0.750, 0.0, 0.08, None),
            # 3-ring rounded anime deltoid dome
            (p_sh.lerp(p_el, 0.280), 0.047 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.048 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.049 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
            out_ax = (out_pref - tang * out_pref.dot(tang))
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
                    + 0.0018 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_jacket_whole(co: Vector, region: str) -> dict[str, float]:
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

    jacket_obj = build_welded_top_with_sleeves(
        f"{out_stem}_JacketWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_TORSO,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_jacket_whole,
        taper_val=0.0,
    )
    # Suppress inverted-hull outlines on hidden top neckline return faces of JacketWhole
    uv0_jw = jacket_obj.data.uv_layers.get("UVMap")
    uv1_jw = jacket_obj.data.uv_layers.get("OutlineTaper")
    if uv0_jw is not None and uv1_jw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        for poly in jacket_obj.data.polygons:
            us_p = [uv0_jw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_jw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS CLOSED DOUBLE-WALLED STAND-UP EXPLORER COLLAR
    #    Outer wall (v=[0..0.84], olive base + goldenrod upper trim) rolling cleanly over rim
    #    (>= 12 mm wall thickness) into single-color warm cream inner wall (v=[0.86..1.00],
    #    OutlineTaper=1.0 -> ZERO Z-fighting & ZERO inner striping!)
    # -------------------------------------------------------------------------
    yf_col, yb_col, _ = torso_jacket_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.12)
    y_col_f = abs(yf_col)
    y_col_b = abs(body.torso_bounds(sh_z + 0.01 * s)[1])
    # (v_uv, z_front, z_side, z_back, rx, ry_f, ry_b)
    collar_specs = [
        # Outer collar base tucked cleanly into jacket shoulder/back slope (zero back shelf or gap!)
        (0.00, z_v_apex - 0.014 * s, sh_z + 0.018 * s, sh_z + 0.014 * s, rx_col_base + 0.004 * s, y_col_f + 0.002 * s, y_col_b - 0.002 * s),
        (0.18, z_v_apex - 0.006 * s, sh_z + 0.032 * s, sh_z + 0.030 * s, rx_col_base + 0.006 * s, y_col_f + 0.005 * s, nk_r * 1.66),
        # Lower olive stand wall rising smoothly into goldenrod upper collar band
        (0.42, z_v_apex + 0.008 * s, neck_z + 0.004 * s, neck_z + 0.004 * s, nk_r * 1.60,         nk_r * 1.56,       nk_r * 1.52),
        (0.66, z_v_apex + 0.022 * s, neck_z + 0.026 * s, neck_z + 0.025 * s, nk_r * 1.54,         nk_r * 1.48,       nk_r * 1.44),
        (0.80, z_v_apex + 0.028 * s, neck_z + 0.038 * s, neck_z + 0.036 * s, nk_r * 1.50,         nk_r * 1.44,       nk_r * 1.40),
        # Rolled top collar crest turning smoothly inward (>= 12 mm wall thickness!)
        (0.85, z_v_apex + 0.026 * s, neck_z + 0.040 * s, neck_z + 0.038 * s, nk_r * 1.38,         nk_r * 1.34,       nk_r * 1.30),
        # Clean single-color warm-cream inner collar wall descending cleanly onto white InnerTee
        (0.90, z_v_apex + 0.018 * s, neck_z + 0.030 * s, neck_z + 0.028 * s, nk_r * 1.24,         nk_r * 1.22,       nk_r * 1.18),
        (0.95, z_v_apex + 0.002 * s, neck_z + 0.004 * s, neck_z + 0.002 * s, nk_r * 1.20,         nk_r * 1.18,       nk_r * 1.14),
        (1.00, z_v_apex - 0.014 * s, sh_z + 0.010 * s, sh_z + 0.004 * s,     nk_r * 1.16,         nk_r * 1.14,       nk_r * 1.10),
    ]
    collar_rings = []
    collar_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in collar_specs:
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                # Crisp explorer V-zip notch right at front center
                w_v = cf ** 1.75
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
            else:
                cb = -cf
                w_b = cb ** 1.1
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                ry_cur = ry_b
            ring.append(Vector((math.sin(az) * rx_c, -math.cos(az) * ry_cur, z_cur)))
        collar_rings.append(ring)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_CollarOuter", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    # Disable inverted-hull extrusion strictly on inner collar lining faces (`v_uv >= 0.855`)
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_zone_min, v_zone_max = ZONE_COLLAR[1]
        v_cut = v_zone_min + (v_zone_max - v_zone_min) * (0.008 + 0.984 * 0.855)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped 3D Twin Chest Utility Pockets & Metallic Zipper Pull
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    z_cp_bot = z_rib_top + (0.118 if not is_male else 0.128) * s
    z_cp_top = z_rib_top + (0.184 if not is_male else 0.198) * s
    x_cp_in = (0.030 if not is_male else 0.036) * s
    x_cp_out = (0.076 if not is_male else 0.092) * s

    for sgn, side in ((1.0, "Left"), (-1.0, "Right")):
        build_surface_snapped_chest_pocket(
            f"{out_stem}_ChestPocket_{side}",
            jacket_obj,
            sgn=sgn,
            x_inner=x_cp_in,
            x_outer=x_cp_out,
            z_bot=z_cp_bot,
            z_top=z_cp_top,
            proud_dist=0.0072 * s,
            embed_dist=0.0018 * s,
            zone=ZONE_CHEST_PKT,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            taper_val=0.32,
        )

    # Small sculpted 3D brass zipper pull tab at front zip top
    zp_top_z = z_v_apex - 0.002 * s
    zp_spine = []
    for k in range(5):
        tz = k / 4.0
        z_q = zp_top_z - (0.022 * s) * tz
        ok, loc, nrm, _ = jacket_obj.closest_point_on_mesh(Vector((0.0, -0.24, z_q)))
        if ok:
            out_n = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if out_n.y > 0.0:
                out_n = Vector((0.0, -1.0, 0.0))
            zp_spine.append(loc + out_n * (0.0042 * s))
        else:
            zp_spine.append(Vector((0.0, -0.115 * s, z_q)))
    o_zip = build_tube_along_spine(
        f"{out_stem}_ZipPull", zp_spine,
        [0.0038 * s, 0.0042 * s, 0.0048 * s, 0.0045 * s, 0.0032 * s],
        ZONE_ZIP_PULL, outfit_col, mat, bone_names, w_chest_only, nu=8, flatten_y=0.45, taper_val=0.35,
    )
    transfer_weights_from_surface(o_zip, jacket_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED EXPLORER BOTTOMS MANIFOLD
    #    - Woman/Girl: Tailored warm-cream cuffed explorer shorts + S-curve bare legs
    #    - Man/Boy:    Full-length warm-cream utility explorer trousers (tucked -1.4 cm in shoes)
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.032 * s
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.72, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_hem - z_crotch) * 0.34,
        z_crotch + (z_hem - z_crotch) * 0.68,
        z_hem - 0.004 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.009 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.011 * s - top_tuck,
            ease_front=(0.006 if not is_male else 0.005) * s - top_tuck,
            ease_back=(0.014 if not is_male else 0.014) * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0014 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.x = 0.0
        pt_c.z -= 0.016 * s * math.sin(t_c * math.pi)
        crotch_bridge_pts.append(pt_c)

    leg_rings_by_side: dict[str, list[list[Vector]]] = {}
    leg_vs_by_side: dict[str, list[float]] = {}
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

        def make_bare_leg_weight_fn(side_name=side, pth=p_th, pkn=p_kn, pft=p_ft):
            def w_bl(co: Vector) -> dict[str, float]:
                if co.z > pkn.z + 0.055 * s:
                    return {f"{side_name}Thigh": 1.0}
                if co.z > pkn.z - 0.055 * s:
                    t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
                    return {f"{side_name}Thigh": 1.0 - t_kn, f"{side_name}Leg": t_kn}
                if co.z > pft.z + 0.045 * s:
                    return {f"{side_name}Leg": 1.0}
                t_ft = _sstep(pft.z + 0.045 * s, pft.z + 0.002 * s, co.z)
                return {f"{side_name}Leg": 1.0 - t_ft, f"{side_name}Foot": t_ft}
            return w_bl

        if not is_male:
            # 1. SLEEK ANATOMICAL S-CURVE BARE ANIME LEGS (Woman/Girl)
            bare_zs = [
                p_ft.z + 0.05 * s,
                p_ft.z + 0.13 * s,
                p_ft.z + 0.21 * s,
                p_ft.z + 0.30 * s,
                p_kn.z - 0.05 * s,
                p_kn.z,
                p_kn.z + 0.06 * s,
                p_th.lerp(p_kn, 0.72).z,
                p_th.lerp(p_kn, 0.56).z,
            ]
            bare_rings = []
            for z_b in bare_zs:
                bc = leg_bone_center(z_b)
                yf_l, yb_l, rx_l = body.leg_bounds(z_b)
                yc = 0.5 * (yf_l + yb_l)
                ry_h = 0.5 * (yb_l - yf_l)
                bare_rings.append([
                    Vector((
                        bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_l,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h,
                        z_b,
                    ))
                    for iu in range(22)
                ])
            build_loft_mesh(
                f"{out_stem}_BareLeg_{side}", bare_rings, ((0.83, 0.92), (0.54, 0.59)), outfit_col, mat,
                bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 2. TAILORED EXPLORER CUFFED SHORTS (Woman/Girl)
            p_hem = p_th.lerp(p_kn, 0.66)
            short_levels = [
                (p_hem.z,                    0.009 * s, 0.022 * s, 0.0080 * s, 0.028 * s, 0.000, 0.60, 0.45),
                (p_hem.z + 0.022 * s,        0.009 * s, 0.021 * s, 0.0075 * s, 0.027 * s, 0.115, 0.55, 0.30),
                (p_th.lerp(p_kn, 0.54).z,    0.007 * s, 0.018 * s, 0.0068 * s, 0.024 * s, 0.285, 0.45, 0.15),
                (p_th.lerp(p_kn, 0.44).z,    0.005 * s, 0.016 * s, 0.0064 * s, 0.021 * s, 0.485, 0.30, 0.08),
                (z_crotch - 0.056 * s,       0.004 * s, 0.014 * s, 0.0060 * s, 0.019 * s, 0.680, 0.16, 0.0),
                (z_crotch - 0.036 * s,       0.003 * s, 0.013 * s, 0.0058 * s, 0.017 * s, 0.800, 0.08, 0.0),
                (z_crotch - 0.018 * s,       0.002 * s, 0.012 * s, 0.0056 * s, 0.015 * s, 0.910, 0.04, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24
            for z_l, x_sh, ex, ef, eb, v_uv, d_wave, z_wave in short_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0024 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 9.0) + 0.38 * math.sin(8.0 * a))
                    dz = 0.0026 * s * z_wave * math.sin(4.0 * a + 0.6)
                    dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # MALE FULL-LENGTH WARM CREAM EXPLORER UTILITY TROUSERS (straight-tapered, tucked -1.4 cm!)
            trouser_levels = [
                (p_ft.z - 0.014 * s,      0.005 * s, 0.005 * s, 0.005 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.012 * s,      0.016 * s, 0.014 * s, 0.016 * s, 0.025, 0.25, 0.15),
                (p_ft.z + 0.036 * s,      0.024 * s, 0.018 * s, 0.025 * s, 0.058, 0.55, 0.40),
                (p_ft.z + 0.072 * s,      0.027 * s, 0.019 * s, 0.028 * s, 0.105, 0.65, 0.50),
                (p_ft.z + 0.125 * s,      0.026 * s, 0.017 * s, 0.028 * s, 0.165, 0.55, 0.35),
                (p_ft.z + 0.185 * s,      0.023 * s, 0.014 * s, 0.025 * s, 0.235, 0.45, 0.25),
                (p_kn.lerp(p_ft, 0.42).z, 0.020 * s, 0.011 * s, 0.022 * s, 0.340, 0.32, 0.15),
                (p_kn.z - 0.032 * s,      0.019 * s, 0.010 * s, 0.021 * s, 0.435, 0.35, 0.18),
                (p_kn.z + 0.004 * s,      0.020 * s, 0.010 * s, 0.022 * s, 0.485, 0.38, 0.15),
                (p_kn.z + 0.046 * s,      0.017 * s, 0.009 * s, 0.020 * s, 0.540, 0.28, 0.10),
                (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.007 * s, 0.019 * s, 0.660, 0.20, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.011 * s, 0.0058 * s, 0.017 * s, 0.800, 0.12, 0.0),
                (z_crotch - 0.056 * s,    0.009 * s, 0.0054 * s, 0.015 * s, 0.885, 0.05, 0.0),
                (z_crotch - 0.036 * s,    0.009 * s, 0.0052 * s, 0.014 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.009 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24
            for z_l, ex, ef, eb, v_uv, d_wave, z_wave in trouser_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0028 * s * d_wave * (
                        0.62 * math.cos(5.0 * a + v_uv * 9.0)
                        + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                    )
                    dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.6)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = z_hem + 0.014 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi:
                return {"Hips": 1.0}
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 1e-4:
                return {"Hips": 1.0 - t_th, "LeftThigh": 0.5 * t_th, "RightThigh": 0.5 * t_th}
            side_n = "Left" if co.x > 0.0 else "Right"
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        side_n = region
        pth, pkn, pft = leg_bones_by_side[side_n]
        if co.z > z_hip_lo:
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        if co.z > pkn.z + 0.055 * s:
            return {f"{side_n}Thigh": 1.0}
        if co.z > pkn.z - 0.055 * s:
            t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
            return {f"{side_n}Thigh": 1.0 - t_kn, f"{side_n}Leg": t_kn}
        if co.z > pft.z + 0.045 * s:
            return {f"{side_n}Leg": 1.0}
        t_ft = _sstep(pft.z + 0.045 * s, pft.z + 0.002 * s, co.z)
        return {f"{side_n}Leg": 1.0 - t_ft, f"{side_n}Foot": t_ft}

    bottoms_obj = build_welded_bottoms(
        f"{out_stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    # -------------------------------------------------------------------------
    # 7. Male Explorer Trousers: 3D Surface-Snapped Utility Thigh Pocket Flaps
    # -------------------------------------------------------------------------
    if is_male:
        bpy.context.view_layer.update()
        for side in ("Left", "Right"):
            p_th, p_kn, _p_ft = leg_bones_by_side[side]
            sgn = 1.0 if p_th.x >= 0.0 else -1.0

            def leg_c_fn(z_q: float, pth=p_th, pkn=p_kn) -> Vector:
                t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
                return pkn.lerp(pth, t)

            z_tp_bot = p_kn.lerp(p_th, 0.30).z
            z_tp_top = p_kn.lerp(p_th, 0.64).z
            z_fl_bot = z_tp_bot + (z_tp_top - z_tp_bot) * 0.66
            z_fl_top = z_tp_top + 0.009 * s

            build_surface_snapped_thigh_box(
                f"{out_stem}_ThighPocket_{side}",
                bottoms_obj,
                leg_c_fn,
                sgn=sgn,
                z_bot=z_tp_bot,
                z_top=z_tp_top,
                ang_half_deg=30.0,
                proud_dist=0.0082 * s,
                embed_dist=0.0018 * s,
                zone=ZONE_THIGH_PKT,
                outfit_col=outfit_col,
                mat=mat,
                bone_names=bone_names,
                taper_val=0.25,
            )
            build_surface_snapped_thigh_box(
                f"{out_stem}_ThighFlap_{side}",
                bottoms_obj,
                leg_c_fn,
                sgn=sgn,
                z_bot=z_fl_bot,
                z_top=z_fl_top,
                ang_half_deg=32.0,
                proud_dist=0.0108 * s,
                embed_dist=0.0014 * s,
                zone=ZONE_THIGH_FLAP,
                outfit_col=outfit_col,
                mat=mat,
                bone_names=bone_names,
                taper_val=0.20,
            )

    # -------------------------------------------------------------------------
    # 8. Explorer Crew Socks (Woman) & Rugged Commuter Sneakers/Boots (Both)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        p_kn = bone_pos(arm, f"{side}Leg")

        def make_foot_weight_fn(side_name=side, pft=p_ft):
            def w_foot(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.015 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_foot

        if not is_male:
            sock_rings = []
            for iv in range(8):
                f = iv / 7.0
                z_s = (p_ft.z - 0.014 * s) + (0.194 * s) * f
                pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                yf_s, yb_s, rx_s = yf_l - 0.004 * s, yb_l + 0.004 * s, rx_l + 0.004 * s
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((
                        pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h,
                        z_s,
                    ))
                    for iu in range(18)
                ])
            build_loft_mesh(
                f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
            )

        # Rugged Walnut-Olive Outdoor Trail Ankle Boots (distinct tall ankle boot silhouette!)
        k_sh = 1.07 if is_male else 1.01
        shoe_levels = [
            (0.000 * s, 0.044 * s * k_sh, 0.136 * s * k_sh, 0.048 * s * k_sh, 0.00),
            (0.014 * s, 0.058 * s * k_sh, 0.158 * s * k_sh, 0.056 * s * k_sh, 0.12),
            (0.032 * s, 0.059 * s * k_sh, 0.160 * s * k_sh, 0.057 * s * k_sh, 0.24),
            (0.050 * s, 0.054 * s * k_sh, 0.138 * s * k_sh, 0.055 * s * k_sh, 0.42),
            (0.074 * s, 0.049 * s * k_sh, 0.098 * s * k_sh, 0.052 * s * k_sh, 0.60),
            (0.104 * s, 0.046 * s * k_sh, 0.064 * s * k_sh, 0.049 * s * k_sh, 0.78),
            (0.132 * s, 0.047 * s * k_sh, 0.056 * s * k_sh, 0.049 * s * k_sh, 0.92),
            (0.144 * s, 0.044 * s * k_sh, 0.050 * s * k_sh, 0.046 * s * k_sh, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in shoe_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.007 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.85 and cf > 0.55:
                    z_cur += 0.008 * s * ((cf - 0.55) / 0.45)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        def make_shoe_weight_fn(side_name=side, pft=p_ft):
            def w_boot(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.015 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_boot

        build_loft_mesh(
            f"{out_stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        )

    # -------------------------------------------------------------------------
    # 9. Automated Phase 2 Geometry & Symmetry Audits
    # -------------------------------------------------------------------------
    bone_counts: dict[str, int] = {bn: 0 for bn in bone_names}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 1e-4:
                    bname = vg_map.get(g.group)
                    if bname in bone_counts:
                        bone_counts[bname] += 1

    paired_checks = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    sym_report = {}
    for lb, rb in paired_checks:
        lc, rc = bone_counts[lb], bone_counts[rb]
        sym_report[lb.replace("Left", "")] = {"L": lc, "R": rc}
        if lc == 0 or lc != rc:
            raise RuntimeError(f"Asymmetric bone weights on {out_stem}: {lb}={lc}, {rb}={rc}")

    finger_bones = [bn for bn in bone_names if ("Thumb" in bn or "Index" in bn or "Middle" in bn or "Ring" in bn or "Pinky" in bn)]
    missing_fingers = [bn for bn in finger_bones if bone_counts.get(bn, 0) == 0]
    if missing_fingers:
        raise RuntimeError(f"Missing finger weights on BaseSkin ({out_stem}): {missing_fingers}")

    # Verify 0 JacketWhole vertices intrude inside the CollarOuter inner wall opening
    collar_intrusion = 0
    for v in jacket_obj.data.vertices:
        co = v.co
        if co.z > sh_z + 0.020 * s and abs(co.x) < nk_r * 1.18 and (-co.y) < nk_r * 1.16 and co.y < nk_r * 1.12:
            collar_intrusion += 1
    if collar_intrusion > 0:
        raise RuntimeError(f"{out_stem}: {collar_intrusion} JacketWhole vertices intrude inside CollarOuter opening!")

    # Verify 0 InnerTee vertices exceed compact collar bib envelope
    back_poke = 0
    for v in inner_tee_obj.data.vertices:
        co = v.co
        if co.y > 0.064 * s or abs(co.x) > 0.068 * s:
            back_poke += 1
    if back_poke > 0:
        raise RuntimeError(f"{out_stem}: {back_poke} InnerTee vertices exceed compact collar bib envelope!")

    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    total_tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "triangles": total_tris,
        "symmetry": sym_report,
        "fingerBonesIntact": len(finger_bones),
        "collarIntrusion": collar_intrusion,
        "innerTeeBackPoke": back_poke,
    }


def main() -> None:
    results = [
        build_stripe_body("woman", "stripe"),
        build_stripe_body("man", "stripe-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "stripe", "built": results}))


if __name__ == "__main__":
    main()
