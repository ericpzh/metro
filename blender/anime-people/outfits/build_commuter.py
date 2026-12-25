"""Dedicated Phase 2 High-Craft Authoring Script: Commuter Jacket (slot: `commuter`).

Elevates Station Designer's iconic forest-green & mustard-zip commuter jacket + tailored
slate-navy commuter trousers + cream/navy sneakers to HoYoverse Phase 2 soft-cloth cel quality
(NO headwear, NO baked backpack straps — modular bags attach dynamically in-game):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/commuter.blend` + `commuter_atlas.png`
      * Tailored forest-green zip commuter jacket with welded concentric sleeves, 3-ring rounded
        deltoid shoulders, forearm-anchored ribbed cuffs, ribbed waistband, crisp double-walled
        stand collar (single-color slate-forest interior, OutlineTaper=1.0), compact solid-white
        crewneck inner tee, surface-snapped 3D golden-mustard center zip placket & pull tab,
        left-chest zip welt pocket, and slanted dark-slate lower welt pockets.
      * Continuous welded tailored slate-navy ankle-tapered commuter trousers (`build_welded_bottoms`)
        with subtle rolled cuff over crisp white ribbed crew socks + cream & navy commuter sneakers.

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/commuter-man.blend` + `commuter-man_atlas.png`
      * Athletic tailored forest-green zip commuter jacket with matching stand collar, golden-mustard
        zip placket & pull, chest zip welt, slanted lower welt pockets, and snug ribbed cuffs/hem.
      * Continuous welded tailored straight-tapered slate-navy commuter trousers breaking cleanly
        into sculpted cream & navy commuter sneakers (-1.4 cm ankle tuck at 100% Foot).

Run via:
  blender --background --factory-startup --python blender/anime-people/outfits/build_commuter.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/commuter.blend
  npm run blender:inspect -- blender/anime-people/outfits/commuter-man.blend
  npm run blender:export-outfit -- --outfit commuter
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


# Preserves commuter.png's unmistakable forest-green / mustard-gold / slate-navy / cream-sneaker identity
PAL = {
    # Forest-pine commuter jacket technical twill
    "jkt_lit":      hex_rgb("#417459"),
    "jkt_mid":      hex_rgb("#305A45"),
    "jkt_shd":      hex_rgb("#203E30"),
    "jkt_rib":      hex_rgb("#264A39"),
    "jkt_in":       hex_rgb("#1D362A"),
    "jkt_ink":      hex_rgb("#12231B"),
    "yoke_lit":     hex_rgb("#39684F"),
    # Dark slate-teal welt pocket trim
    "welt_mid":     hex_rgb("#21383A"),
    "welt_lit":     hex_rgb("#2E4D4F"),
    "welt_shd":     hex_rgb("#162729"),
    # Signature golden-mustard zipper placket & chest zip highlight
    "zip_lit":      hex_rgb("#F7DC6F"),
    "zip_mid":      hex_rgb("#E5BE3D"),
    "zip_shd":      hex_rgb("#B58E22"),
    "zip_ink":      hex_rgb("#4E3C0E"),
    "pull_metal":   hex_rgb("#F3D25B"),
    "pull_shd":     hex_rgb("#A6811C"),
    # Crisp clean white commuter inner tee
    "inner_tee":    hex_rgb("#F2F4F8"),
    # Tailored slate-navy commuter trousers
    "pant_lit":     hex_rgb("#4E6B88"),
    "pant_mid":     hex_rgb("#38516B"),
    "pant_shd":     hex_rgb("#25384D"),
    "pant_ink":     hex_rgb("#162332"),
    "pant_cuff":    hex_rgb("#2D4359"),
    # White ribbed crew socks (female cropped commuter ankle)
    "sock_white":   hex_rgb("#F3F4F7"),
    "sock_shd":     hex_rgb("#D4DAE3"),
    "sock_stripe":  hex_rgb("#38516B"),
    # Cream & slate-navy commuter sneakers (matching commuter.png!)
    "shoe_upper":   hex_rgb("#ECE8DC"),
    "shoe_lit":     hex_rgb("#F7F4EC"),
    "shoe_shd":     hex_rgb("#CFC9BA"),
    "shoe_sole":    hex_rgb("#F5F3EC"),
    "shoe_tread":   hex_rgb("#262D38"),
    "shoe_navy":    hex_rgb("#2C435B"),
    "shoe_lace":    hex_rgb("#6F7E90"),
    "shoe_ink":     hex_rgb("#1E2835"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Place ZONE_SLEEVE directly below ZONE_TORSO (v=0.44..0.64) so the shoulder weld (v_sleeve=1.0 -> v=0.64)
# borders 100% forest-green fabric on BOTH sides — mathematically eliminating mipmap bleed from white/skin!
ZONE_TORSO     = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE    = ((0.00, 1.00), (0.44, 0.64))
ZONE_COLLAR    = ((0.00, 0.36), (0.34, 0.44))
ZONE_ZIP       = ((0.36, 0.52), (0.34, 0.44))
ZONE_WELT      = ((0.52, 0.68), (0.34, 0.44))
ZONE_INNER_TEE = ((0.68, 0.80), (0.34, 0.44))
ZONE_NECK_SKIN = ((0.80, 0.90), (0.34, 0.44))
ZONE_ZIP_PULL  = ((0.90, 1.00), (0.34, 0.44))
ZONE_PELVIS    = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM    = ((0.00, 1.00), (0.08, 0.25))
ZONE_SOCK      = ((0.00, 0.30), (0.00, 0.08))
ZONE_SHOE      = ((0.30, 1.00), (0.00, 0.08))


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

def build_commuter_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Commuter Jacket soft-cloth cel atlas."""
    half = size // 2

    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = src_img.size[0], src_img.size[1]
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    canvas = np.ones((size, size, 4), dtype=np.float32)
    # Fill right-half background with mid jacket green so bilinear/mipmap edges NEVER bleed pure white!
    canvas[:, half:, :3] = PAL["jkt_mid"]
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

    # =========================================================================
    # ZONE 1: Forest-Green Commuter Zip Jacket Torso
    # u=0/1 back center, u=0.25 char-R (-X), u=0.50 front center, u=0.75 char-L (+X)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0

    # Broad technical-twill form lighting (upper chest/back sheen + side-body depth)
    chest_sheen = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.32, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.78) * 0.56, PAL["jkt_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.110, side_dist)) * smoothstep(0.13, 0.26, v)
    blend_rgb(sub, side_ao * 0.52, PAL["jkt_shd"])

    # Structured commuter shoulder yoke panel (subtle tone lift + crisp double topstitch seam!)
    yoke_v = 0.755
    in_yoke = smoothstep(yoke_v - 0.004, yoke_v + 0.004, v)
    blend_rgb(sub, in_yoke * 0.30, PAL["yoke_lit"])
    paint_seam_line(sub, u, v, (0.00, yoke_v), (0.25, yoke_v - 0.015), (0.485, yoke_v + 0.005),
                    width=0.0026, ink_rgb=PAL["jkt_ink"], ink_strength=0.72, stitch_dash_count=32)
    paint_seam_line(sub, u, v, (0.515, yoke_v + 0.005), (0.75, yoke_v - 0.015), (1.00, yoke_v),
                    width=0.0026, ink_rgb=PAL["jkt_ink"], ink_strength=0.72, stitch_dash_count=32)

    # Tailored vertical princess/panel seams down front & back flanks (clean urban jacket tailoring!)
    for su in (0.14, 0.35, 0.65, 0.86):
        paint_seam_line(sub, u, v, (su, 0.148), (su + (0.008 if su < 0.5 else -0.008), 0.45), (su, 0.745),
                        width=0.0022, ink_rgb=PAL["jkt_ink"], ink_strength=0.52)

    # Back center tailored seam (u near 0 / 1)
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.minimum(u, 1.0 - u))) * smoothstep(0.145, 0.17, v) * 0.60, PAL["jkt_ink"])

    # Contact AO behind the 3D center zip placket (u ~ 0.50) and 3D welt pockets
    zip_ao = (1.0 - smoothstep(0.012, 0.032, np.abs(u - 0.50))) * smoothstep(0.00, 0.88, v)
    blend_rgb(sub, zip_ao * 0.48, PAL["jkt_shd"])

    # Painted backup/underlay of the golden zipper center line (flush behind the 3D zip placket so
    # there's zero seam gap even at grazing angles!)
    zip_under = (1.0 - smoothstep(0.006, 0.010, np.abs(u - 0.50))) * (1.0 - smoothstep(0.84, 0.88, v))
    blend_rgb(sub, zip_under, PAL["zip_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0045, np.abs(np.abs(u - 0.50) - 0.011))) * (1.0 - smoothstep(0.84, 0.88, v)) * 0.75, PAL["jkt_ink"])

    # Contact AO behind slanted lower hand welt pockets & left-chest zip pocket (aligned exactly with 3D ribbons!)
    d_w_r = _sd_segment(u, v, 0.402, 0.20, 0.365, 0.39)
    d_w_l = _sd_segment(u, v, 0.598, 0.20, 0.635, 0.39)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.minimum(d_w_r, d_w_l))) * 0.42, PAL["jkt_shd"])
    d_ch_pk = _sd_segment(u, v, 0.548, 0.575, 0.628, 0.575)
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.020, d_ch_pk)) * 0.38, PAL["jkt_shd"])

    # Collar base cast shadow along upper neck/shoulders
    collar_ao = smoothstep(0.86, 0.96, v) * 0.52
    blend_rgb(sub, collar_ao, PAL["jkt_shd"])

    # HoYoverse cel-fold cloth tension creases (armpit diagonals, torso movement, back blade drape)
    paint_cel_fold(sub, u, v, (0.285, 0.67), (0.335, 0.59), (0.395, 0.50),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0025,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.67), (0.665, 0.59), (0.605, 0.50),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0025,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.295, 0.48), (0.345, 0.40), (0.410, 0.33),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0021,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.55,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.705, 0.48), (0.655, 0.40), (0.590, 0.33),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0021,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.55,
                   ink_rgb=PAL["jkt_ink"])
    # Back shoulder-blade & lower waist folds
    paint_cel_fold(sub, u, v, (0.210, 0.66), (0.155, 0.55), (0.105, 0.42),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.790, 0.66), (0.845, 0.55), (0.895, 0.42),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.04, 0.25), (0.13, 0.22), (0.22, 0.27),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=PAL["jkt_ink"])
    paint_cel_fold(sub, u, v, (0.96, 0.25), (0.87, 0.22), (0.78, 0.27),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=PAL["jkt_ink"])

    # Gentle gathered hem creases above ribbed waistband (v in [0.145, 0.30])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.143, v_top=0.30, num_pleats=9, phase_offset=0.3,
        shadow_strength=0.34, highlight_strength=0.26, ink_rgb=PAL["jkt_ink"],
        shadow_tint=(0.70, 0.74, 0.72), highlight_tint=(1.12, 1.14, 1.12), ink_strength=0.34,
    )

    # Knit Ribbed Waistband Hem (v in [0.00, 0.143])
    rib_zone = 1.0 - smoothstep(0.140, 0.146, v)
    blend_rgb(sub, rib_zone, PAL["jkt_rib"])
    rib_wave = np.cos(u * 30.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.12, 0.85, rib_wave) * rib_zone * 0.30, PAL["jkt_lit"])
    blend_rgb(sub, smoothstep(-0.12, -0.80, rib_wave) * rib_zone * 0.45, PAL["jkt_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, rib_wave) * rib_zone * 0.70, PAL["jkt_ink"])
    blend_rgb(sub, smoothstep(0.10, 0.142, v) * rib_zone * 0.45, PAL["jkt_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.143)), PAL["jkt_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["jkt_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=190.0, weave_freq_v=150.0, fleece_mottle=0.014, seed=19)

    # =========================================================================
    # ZONE 2: Double-Walled Stand Collar (v=[0..0.84] crisp forest outer wall ->
    #         v=[0.86..1.00] CLEAN SINGLE-COLOR dark forest interior wall!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.845, 0.865, v)
    blend_rgb(sub, smoothstep(0.42, 0.82, v) * in_outer_col * 0.48, PAL["jkt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.30, v)) * in_outer_col * 0.55, PAL["jkt_shd"])
    # Subtle fine ribbed stand-collar vertical texture & crisp horizontal topstitch line near collar lip
    col_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.88, col_rib) * in_outer_col * 0.22, PAL["jkt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.026, np.abs(v - 0.74))) * in_outer_col * 0.65, PAL["jkt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, v)) * in_outer_col * 0.78, PAL["jkt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=29)
    # Clean uniform single-color inner collar wall (ZERO zebra striping / Z-fighting!)
    in_inner_col = smoothstep(0.855, 0.875, v)
    blend_rgb(sub, in_inner_col, PAL["jkt_in"])

    # =========================================================================
    # ZONE 3: Signature Golden-Mustard Zipper Placket (3D center strip + chest zip bar)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_ZIP)
    sub[..., :3] = PAL["jkt_shd"]
    sub[..., 3] = 1.0
    # Crisp dark placket flanks framing the glowing golden-mustard zipper track!
    in_zip_band = 1.0 - smoothstep(0.24, 0.30, np.abs(u - 0.50))
    blend_rgb(sub, in_zip_band, PAL["zip_mid"])
    # Bright vertical highlight down center of zipper teeth + subtle rhythmic tooth ticks
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.abs(u - 0.50))) * 0.62, PAL["zip_lit"])
    teeth = np.cos(v * 48.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.25, -0.92, teeth) * in_zip_band * 0.38, PAL["zip_shd"])
    # Sharp ink borders along placket edges
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.abs(np.abs(u - 0.50) - 0.28))) * 0.85, PAL["zip_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.09, np.minimum(u, 1.0 - u))) * 0.85, PAL["jkt_ink"])

    # =========================================================================
    # ZONE 4: Dark Slate-Teal Slanted Welt Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_WELT)
    sub[..., :3] = PAL["welt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.40, 0.85, u) * 0.45, PAL["welt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, u)) * 0.55, PAL["welt_shd"])
    edge_w = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, edge_w)) * 0.85, PAL["jkt_ink"])

    # =========================================================================
    # ZONE 5 & 6: Clean Single-Color White Inner Tee + Matched Anime Neck Skin + Gold Zip Pull
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["inner_tee"]
    sub[..., 3] = 1.0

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

    sub, u, v = zone_slice(ZONE_ZIP_PULL)
    sub[..., :3] = PAL["pull_metal"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.55, 0.90, v) * 0.55, PAL["zip_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.36, v)) * 0.58, PAL["pull_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.14, np.minimum(u, 1.0 - u))) * 0.80, PAL["zip_ink"])

    # =========================================================================
    # ZONE 7: Commuter Jacket Sleeves (Forest-Green Twill + Elbow Folds + Ribbed Cuffs)
    # u=0.50 = OUTER LATERAL ARM; v=0.00 = wrist cuff -> v=1.00 = shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["jkt_mid"]
    sub[..., 3] = 1.0

    # Broad outer-sleeve sheen + soft inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.84, v)
    blend_rgb(sub, outer_hi * 0.52, PAL["jkt_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.26, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.58, PAL["jkt_shd"])

    # Tailored commuter underarm seam + subtle articulated elbow dart seam
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.68, PAL["jkt_ink"])
    # Subtle tonal sleeve-cap topstitch near shoulder join (v ~ 0.87)
    paint_seam_line(sub, u, v, (0.04, 0.87), (0.50, 0.855), (0.96, 0.87),
                    width=0.0024, ink_rgb=PAL["jkt_ink"], ink_strength=0.58, stitch_dash_count=24)

    # Crisp HoYoverse sleeve elbow compression V-creases & forearm drape folds
    paint_cel_fold(sub, u, v, (0.08, 0.59), (0.20, 0.56), (0.34, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["jkt_ink"], shadow_tint=(0.66, 0.70, 0.68), highlight_tint=(1.14, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.92, 0.59), (0.80, 0.56), (0.66, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["jkt_ink"], shadow_tint=(0.66, 0.70, 0.68), highlight_tint=(1.14, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.18, 0.42), (0.32, 0.34), (0.45, 0.25),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=PAL["jkt_ink"], shadow_tint=(0.68, 0.72, 0.70), highlight_tint=(1.12, 1.14, 1.12))
    paint_cel_fold(sub, u, v, (0.82, 0.42), (0.68, 0.34), (0.55, 0.25),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=PAL["jkt_ink"], shadow_tint=(0.68, 0.72, 0.70), highlight_tint=(1.12, 1.14, 1.12))

    # Gathered pleats above ribbed wrist cuffs (v in [0.16, 0.33])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.160, v_top=0.33, num_pleats=7, phase_offset=0.3,
        shadow_strength=0.50, highlight_strength=0.32, ink_rgb=PAL["jkt_ink"],
        shadow_tint=(0.66, 0.70, 0.68), highlight_tint=(1.13, 1.15, 1.13), ink_strength=0.52,
    )

    # Snug Forest-Green Ribbed Knit Wrist Cuffs (v in [0.00, 0.160])
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)
    blend_rgb(sub, in_cuff, PAL["jkt_rib"])
    c_wave = np.cos(u * 20.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.12, 0.85, c_wave) * in_cuff * 0.32, PAL["jkt_lit"])
    blend_rgb(sub, smoothstep(-0.12, -0.80, c_wave) * in_cuff * 0.46, PAL["jkt_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.72, PAL["jkt_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.160, v) * in_cuff * 0.44, PAL["jkt_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160)), PAL["jkt_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, v), PAL["jkt_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.017, weave_freq_u=145.0, weave_freq_v=120.0, fleece_mottle=0.012, seed=43)

    # =========================================================================
    # ZONE 8: Tailored Slate-Navy Commuter Trousers — Pelvis / Hip Zone
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["pant_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["pant_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["pant_shd"])

    # Tailored front fly stitch + crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.94), (0.50, 0.52), (0.50, 0.12),
                    width=0.0032, ink_rgb=PAL["pant_ink"], ink_strength=0.80)
    # J-stitch fly curve
    paint_seam_line(sub, u, v, (0.522, 0.92), (0.522, 0.54), (0.50, 0.38),
                    width=0.0022, ink_rgb=PAL["pant_ink"], ink_strength=0.62)
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.56,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.64, 0.67, 0.74), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.56,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.64, 0.67, 0.74), highlight_tint=(1.18, 1.20, 1.24))

    # Slanted tailored chino side pockets & outer trouser side seams (u=0.25, 0.75)
    paint_seam_line(sub, u, v, (0.385, 0.90), (0.370, 0.64), (0.358, 0.36),
                    width=0.0030, ink_rgb=PAL["pant_ink"], ink_strength=0.74)
    paint_seam_line(sub, u, v, (0.615, 0.90), (0.630, 0.64), (0.642, 0.36),
                    width=0.0030, ink_rgb=PAL["pant_ink"], ink_strength=0.74)
    for u_hip in (0.25, 0.75):
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - u_hip))) * 0.64, PAL["pant_ink"])
    # Back center seam + clean welt seat pockets & subtle seat drape
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["pant_ink"], ink_strength=0.72)
    for u_bp in (0.11, 0.89):
        d_bp = _sd_segment(u, v, u_bp - 0.045, 0.62, u_bp + 0.045, 0.62)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, d_bp)) * 0.68, PAL["pant_ink"])
    paint_cel_fold(sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.64, 0.67, 0.74), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.64, 0.67, 0.74), highlight_tint=(1.18, 1.20, 1.24))

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=165.0, weave_freq_v=80.0, fleece_mottle=0.016, seed=57)

    # =========================================================================
    # ZONE 9: Tailored Slate-Navy Commuter Trousers — Legs
    # u=0.50 = OUTER LEG; u=0.75 = FRONT; u=0.25 = BACK; u=0/1 = INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    # Broad tailored chino form lighting + inner-thigh shadow + subtle pressed front crease sheen
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["pant_shd"])
    front_sheen = (1.0 - smoothstep(0.03, 0.21, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.12, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.60, back_sheen * 0.34), PAL["pant_lit"])

    # Clean outer & inner trouser seams (matches ZONE_PELVIS outer hip seam 1:1!)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.50))) * 0.64, PAL["pant_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.70, PAL["pant_ink"])

    # Natural tailored trouser cel folds (upper thigh, front/back knee, lower ankle break)
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                   shadow_width=0.038, highlight_width=0.030, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.66, 0.69, 0.76), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.93, 0.53), (0.80, 0.50), (0.66, 0.47),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.68, 0.71, 0.77), highlight_tint=(1.16, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.07, 0.51), (0.24, 0.48), (0.43, 0.50),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.54,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.66, 0.69, 0.76), highlight_tint=(1.16, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.12, 0.44), (0.28, 0.46), (0.42, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.42,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.70, 0.73, 0.79), highlight_tint=(1.14, 1.16, 1.20))

    if not is_male:
        # Female: chic subtle tailored turn-up ankle cuff band (v in [0.00, 0.085])!
        in_tcuff = 1.0 - smoothstep(0.082, 0.088, v)
        blend_rgb(sub, in_tcuff, PAL["pant_cuff"])
        blend_rgb(sub, smoothstep(0.040, 0.080, v) * in_tcuff * 0.40, PAL["pant_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.038, v)) * in_tcuff * 0.45, PAL["pant_shd"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.085)), PAL["pant_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["pant_ink"])
    else:
        # Male: subtle tailored ankle break drape creases + crisp double-stitched trouser hem
        paint_cel_fold(sub, u, v, (0.12, 0.18), (0.50, 0.15), (0.88, 0.19),
                       shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.50,
                       ink_rgb=PAL["pant_ink"], shadow_tint=(0.68, 0.71, 0.78), highlight_tint=(1.15, 1.17, 1.20))
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, np.abs(v - 0.055))) * 0.60, PAL["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.85, PAL["pant_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.023, weave_freq_u=155.0, weave_freq_v=185.0, fleece_mottle=0.018, seed=67)

    # =========================================================================
    # ZONE 10 & 11: Crisp White Commuter Socks & Cream/Navy Sneakers (matching commuter.png!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.28, PAL["sock_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.038, np.abs(v - 0.72)), PAL["sock_stripe"])
    blend_rgb(sub, 1.0 - smoothstep(0.018, 0.032, np.abs(v - 0.84)), PAL["jkt_mid"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=73)

    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_upper"]
    sub[..., 3] = 1.0
    # Warm off-white leather sheen + soft heel shadow
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50))) * smoothstep(0.32, 0.72, v) * 0.55, PAL["shoe_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.20, np.minimum(u, 1.0 - u))) * 0.45, PAL["shoe_shd"])
    # Crisp cream rubber midsole + dark slate tread outsole
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.095, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.29)), PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.17))) * 0.26, PAL["shoe_ink"])
    # Signature commuter.png dark slate-navy diagonal side accents on BOTH flanks + navy heel tab!
    for side_sgn in (-1.0, 1.0):
        u_a = 0.50 + side_sgn * 0.22
        u_b = 0.50 + side_sgn * 0.36
        d_s1 = _sd_segment(u, v, u_a, 0.42, u_b, 0.54)
        d_s2 = _sd_segment(u, v, u_a + side_sgn * 0.02, 0.34, u_b + side_sgn * 0.02, 0.45)
        blend_rgb(sub, 1.0 - smoothstep(0.020, 0.032, d_s1), PAL["shoe_navy"])
        blend_rgb(sub, 1.0 - smoothstep(0.013, 0.022, d_s2), PAL["jkt_mid"])
    heel_tab = (1.0 - smoothstep(0.10, 0.14, np.minimum(u, 1.0 - u))) * smoothstep(0.56, 0.60, v)
    blend_rgb(sub, heel_tab, PAL["shoe_navy"])
    # Vamp tongue + crisp grey-navy commuter sneaker laces (exact match to commuter.png!)
    tongue = (1.0 - smoothstep(0.10, 0.125, np.abs(u - 0.50))) * smoothstep(0.46, 0.50, v)
    blend_rgb(sub, tongue, PAL["shoe_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(np.abs(u - 0.50) - 0.11))) * smoothstep(0.46, 0.52, v) * 0.65, PAL["shoe_ink"])
    for lv in (0.54, 0.62, 0.70, 0.78, 0.86):
        dl = _sd_segment(u, v, 0.405, lv, 0.595, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.025, dl)) * tongue, PAL["shoe_lace"])
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.012, np.abs(dl - 0.022))) * tongue * 0.45, PAL["shoe_ink"])
    # Padded inner collar rim
    collar = smoothstep(0.87, 0.91, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_navy"])

    # Paint a 16px forest-green bleed gutter along the top of the mid-row (v=0.44) so
    # ZONE_SLEEVE wrist cuff bottom (v=0.44) never mipmap-bleeds white/skin!
    y_mid_top = int(round(0.44 * size))
    canvas[y_mid_top - 16:y_mid_top, half:, :3] = PAL["jkt_rib"]

    if not np.all(np.isfinite(canvas)):
        raise RuntimeError(f"Non-finite pixel detected in {out_path.name}")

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


def build_surface_ribbon(
    name: str,
    target_obj: bpy.types.Object,
    center_pts: list[Vector],
    half_width: float,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp 3D beveled strip snapped cleanly onto `target_obj` and copy exact surface weights."""
    n = len(center_pts)
    snapped_c: list[Vector] = []
    snapped_n: list[Vector] = []
    for p in center_pts:
        ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
        if ok:
            nn = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if nn.y > 0.25:
                nn = Vector((0.0, -1.0, 0.0))
            snapped_c.append(loc)
            snapped_n.append(nn)
        else:
            snapped_c.append(p)
            snapped_n.append(Vector((0.0, -1.0, 0.0)))

    # 8-vertex closed beveled cross-section per spine station (hugs surface at base, raised crisp top!)
    rings: list[list[Vector]] = []
    for i in range(n):
        c = snapped_c[i]
        nn = snapped_n[i]
        tang = snapped_c[min(n - 1, i + 1)] - snapped_c[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, 1.0))
        else:
            tang.normalize()
        lat = tang.cross(nn)
        if lat.length_squared < 1e-10:
            lat = Vector((1.0, 0.0, 0.0))
        else:
            lat.normalize()
        # Ensure consistent lateral direction so U goes left -> right
        if lat.x < 0.0 and abs(tang.z) > 0.4:
            lat = -lat
        # Cross-section profile (u: 0..1 across front face, wrapping cleanly underneath!)
        w0 = half_width
        w1 = half_width * 0.82
        t_base = 0.0005
        t_top = thickness
        profile = [
            (-w0, t_base),
            (-w1, t_top),
            (0.0, t_top * 1.12),
            (w1,  t_top),
            (w0,  t_base),
            (w1 * 0.5, -0.0006),
            (-w1 * 0.5, -0.0006),
        ]
        rings.append([c + lat * dx + nn * dn for (dx, dn) in profile])

    obj = build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names,
        lambda _co: {"Chest": 1.0}, closed_u=True, taper_val=taper_val,
        cap_bottom=True, cap_top=True,
    )
    # Copy exact interpolated vertex weights from target_obj so trims NEVER float or clip!
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = target_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for Commuter Jacket (Female & Male)
# -----------------------------------------------------------------------------

def build_commuter_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "commuter"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_commuter_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "commuter"), None)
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
    neck_z = head_z - (0.044 if not is_male else 0.048)
    s = head_z / 1.3723

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.16 * _sstep(neck_z + 0.008 * s, neck_z + 0.060 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head & ALL 10 articulated fingers!)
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
        "LeftThigh", "RightThigh",
        "LeftLeg", "RightLeg",
        "LeftFoot", "RightFoot",
    }

    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        # Keep Head and ALL wrist/hand/finger bones completely intact!
        if dom == "Head":
            continue
        if dom in covered_bones:
            to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            # Keep 2.8 cm of forearm cleanly tucked inside the ribbed wrist cuff!
            if c.z > p_wr_l.z + 0.028 * s:
                to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # Audit: verify articulated fingers survived intact on BaseSkin!
    finger_bones_present = set()
    for v in base_copy.data.vertices:
        for g in v.groups:
            if g.weight > 0.25:
                bn = vg_names.get(g.group, "")
                if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky", "Hand", "Wrist")):
                    finger_bones_present.add(bn)
    if not finger_bones_present:
        raise RuntimeError(f"{out_stem}: BaseSkin lost wrist/finger vertices!")

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Profile + 36-seg NeckSkin (capped 0.88 Head) + Compact InnerTee
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    z_hem = hips_z - (0.044 if not is_male else 0.054) * s
    z_rib_top = z_hem + 0.048 * s
    z_neck_rim = neck_z + 0.006 * s
    z_v_apex = z_neck_rim - 0.046 * s  # Crisp slightly-unzipped stand-collar throat notch!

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
        """Tailored commuter jacket drape preserving ~80% of the human S-curve & strict arm separation!"""
        ease_x = (0.0085 if not is_male else 0.0095) * s + extra_pad
        ease_f = (0.0100 if not is_male else 0.0110) * s + extra_pad
        ease_b = (0.0105 if not is_male else 0.0115) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # Stand collar outer & inner radii (defined upfront so InnerTee stays strictly inside!)
    col_rx_base = (0.064 if not is_male else 0.072) * s
    col_ry_f_base = (0.068 if not is_male else 0.074) * s
    col_ry_b_base = (0.064 if not is_male else 0.070) * s

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, nk_r * 1.16, -nk_r * 1.10, nk_r * 1.06, 0.00),
        (neck_z - 0.020 * s, nk_r * 1.08, -nk_r * 1.04, nk_r * 1.00, 0.22),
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

    # Compact Solid-White Crewneck InnerTee strictly inside the stand-collar footprint!
    # 0 intrusion, 0 back poke (rx <= 0.056*s, yb <= 0.054*s, tucked cleanly behind collar front lip!)
    tee_rings = []
    z_tee_top = neck_z + 0.002 * s
    n_tee_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    tee_v_specs = [
        (0.00, z_v_apex - 0.016 * s, 0.028 * s, min(y_chest_v - 0.012 * s, col_ry_f_base - 0.015 * s), 0.038 * s, 0),
        (0.25, z_v_apex - 0.002 * s, 0.036 * s, min(y_chest_v - 0.006 * s, col_ry_f_base - 0.012 * s), 0.042 * s, 0),
        (0.50, z_v_apex + 0.012 * s, 0.042 * s, min(y_chest_v - 0.008 * s, col_ry_f_base - 0.013 * s), 0.044 * s, 0),
        (0.72, neck_z - 0.016 * s,   0.046 * s, nk_r * 1.24,                                           0.046 * s, 0),
        (0.88, z_tee_top - 0.004 * s, nk_r * 1.14, nk_r * 1.11,                                        nk_r * 1.05, 1),
        (0.95, z_tee_top,            nk_r * 1.12, nk_r * 1.09,                                         nk_r * 1.03, 2),
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,                                        nk_r * 0.84, 3),
    ]
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.003 * s, ease_front=0.006 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.056 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.010 * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    inner_tee_obj = build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED COMMUTER JACKET + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    # Rings 10..14 (4 steps) x 8 cols -> exact 24-vert armhole loop welded 1-to-1 to 24-seg sleeves!
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.12),  # 0 inner hem return
        (0.008, z_hem,                 0.004 * s,  0.0, 0.0, 0.12),  # 1 ribbed waistband
        (0.072, z_hem + 0.024 * s,     0.004 * s,  0.0, 0.0, 0.12),  # 2
        (0.136, z_rib_top - 0.003 * s, 0.004 * s,  0.0, 0.0, 0.14),  # 3
        (0.146, z_rib_top + 0.002 * s, 0.007 * s,  0.35, 0.25, 0.20),# 4 slight tailored blouson lip
        (0.180, z_rib_top + 0.018 * s, 0.009 * s,  0.65, 0.50, 0.22),# 5
        (0.235, z_rib_top + 0.048 * s, 0.007 * s,  0.50, 0.45, 0.20),# 6
        (0.310, z_rib_top + 0.088 * s, 0.004 * s,  0.25, 0.35, 0.18),# 7 waist S-curve
        (0.410, z_rib_top + 0.138 * s, 0.002 * s,  0.10, 0.20, 0.16),# 8
        (0.525, z_rib_top + 0.194 * s, 0.002 * s,  0.0, 0.15, 0.15), # 9
        (0.640, sh_z - 0.086 * s,      0.002 * s,  0.0, 0.08, 0.14), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.12),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.08),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.05),  # 13
        (0.955, sh_z + 0.022 * s,      -0.001 * s, 0.0, 0.0, 0.04),  # 14 <- armhole top (wide smooth shoulder!)
        (0.980, sh_z + 0.032 * s,      -0.002 * s, 0.0, 0.0, 0.00),  # 15 smooth trapezius slope into StandCollar base!
        (1.000, sh_z + 0.040 * s,      -0.004 * s, 0.0, 0.0, 0.00),  # 16 tucked cleanly INSIDE StandCollar double wall!
    ]

    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.007 if not is_male else 0.008) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # (col_rx_base / col_ry_f_base / col_ry_b_base defined above before InnerTee)

    torso_rings = []
    torso_vs = []
    prev_yf: float | None = None
    prev_yb: float | None = None
    prev_rx: float | None = None
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.146, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.003 * s if v_uv < 0.14 else 0.006 * s) * hem_w)
        if iv == 14:
            # Armhole top sits smoothly on the upper shoulder taper (NEVER stepping back outward vs iv=13!)
            rx = max(rx, col_rx_base + 0.010 * s)
            yf = min(yf, -(col_ry_f_base + 0.008 * s))
            yb = max(yb, col_ry_b_base + 0.008 * s)
        elif iv == 15:
            # Smooth trapezius slope into StandCollar outer base
            rx = col_rx_base + 0.006 * s
            yf = -(col_ry_f_base + 0.005 * s)
            yb = col_ry_b_base + 0.005 * s
        elif iv == 16:
            # Top neckline return tucked strictly INSIDE StandCollar's double wall!
            rx = col_rx_base + 0.001 * s
            yf = -(col_ry_f_base + 0.001 * s)
            yb = col_ry_b_base + 0.001 * s
        # Enforce strictly monotonic non-increasing radial envelope across upper shoulder (iv=12..16)
        # so NO upper-shoulder ring can ever step outward and fold downward!
        if iv >= 13 and prev_rx is not None and prev_yf is not None and prev_yb is not None:
            rx = min(rx, prev_rx - 0.0015 * s)
            yf = max(yf, prev_yf + 0.0015 * s)
            yb = min(yb, prev_yb - 0.0015 * s)
        prev_yf, prev_yb, prev_rx = yf, yb, rx
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0026 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.3) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.50:
                # Spread front V-throat drop smoothly across iv=9..14 (20 cm span) so dz > 0 strictly
                # on EVERY ring & EVERY azimuth (0 inverted/backface-culled collarbone quads!)
                front_v = max(0.0, math.cos(az)) ** 2.4
                drop_f = max(0.024 * s, (sh_z + 0.022 * s) - (z_v_apex - 0.008 * s))
                t_top = _sstep(0.50, 0.955, v_uv)
                z_cur -= drop_f * front_v * t_top
            if iv >= 1:
                z_cur = max(z_cur, torso_rings[iv - 1][iu].z + (0.004 * s if iv >= 14 else 0.001 * s))
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.005 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric commuter jacket sleeves with 3-ring rounded deltoid shoulders!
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

        k_m = 1.05 if is_male else 1.00
        # Tailored commuter jacket sleeves: snug ribbed cuff -> clean gently bloused lower forearm ->
        # structured smooth upper arm -> 3-ring rounded anime deltoid dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.029 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.031 * s * k_m, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.039 * s * k_m, 0.185, 0.35, 0.25, None),
            (p_el.lerp(p_wr, 0.720), 0.044 * s * k_m, 0.245, 0.65, 0.45, None),
            (p_el.lerp(p_wr, 0.620), 0.045 * s * k_m, 0.320, 0.55, 0.40, None),
            (p_el.lerp(p_wr, 0.490), 0.044 * s * k_m, 0.395, 0.40, 0.30, None),
            (p_el.lerp(p_wr, 0.330), 0.043 * s * k_m, 0.470, 0.25, 0.20, None),
            (p_el.lerp(p_wr, 0.150), 0.042 * s * k_m, 0.540, 0.15, 0.15, None),
            (p_el,                   0.042 * s * k_m, 0.595, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.720), 0.043 * s * k_m, 0.680, 0.10, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.045 * s * k_m, 0.755, 0.0, 0.08, None),
            # 3-ring rounded anime deltoid dome curving smoothly down & out from collar to arm
            (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, -0.002 * s, -0.036 * s)), 0.048 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.012 * s, -0.003 * s, -0.024 * s)), 0.050 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0016 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 11.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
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
        # Forearm-anchored cuffs (65% Forearm / 35% Wrist at bottom rim!)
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
    # Fair the welded torso-to-sleeve shoulder seam (3 gentle Laplacian passes) so the dihedral
    # angle across the UV seam is buttery smooth (< 15 deg -> zero SOLIDIFY split-seam gap!).
    bm_fair = bmesh.new()
    bm_fair.from_mesh(jacket_obj.data)
    seam_verts = [
        v for v in bm_fair.verts
        if v.co.z > sh_z - 0.075 * s and v.co.z < sh_z + 0.025 * s and abs(v.co.x) > col_rx_base + 0.004 * s and abs(v.co.x) < abs(p_sh_l.x) + 0.020 * s
    ]
    for _ in range(3):
        bmesh.ops.smooth_vert(bm_fair, verts=seam_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm_fair, faces=bm_fair.faces)
    bm_fair.to_mesh(jacket_obj.data)
    bm_fair.free()
    jacket_obj.data.update()
    # Suppress outlines on the hidden top neckline return faces tucked inside StandCollar!
    uv0_jw = jacket_obj.data.uv_layers.get("UVMap")
    uv1_jw = jacket_obj.data.uv_layers.get("OutlineTaper")
    if uv0_jw is not None and uv1_jw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.955)
        for poly in jacket_obj.data.polygons:
            us_p = [uv0_jw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_jw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. Real 3D Double-Walled Stand Collar (Crisp Funnel Collar, Single-Color Interior, OutlineTaper=1.0)
    # -------------------------------------------------------------------------
    z_col_bot_s = sh_z + 0.022 * s
    z_col_bot_b = sh_z + 0.024 * s
    z_col_top_s = neck_z + 0.030 * s
    z_col_top_b = neck_z + 0.036 * s
    # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back)
    collar_specs = [
        (0.00, z_v_apex - 0.010 * s, z_col_bot_s - 0.004 * s, z_col_bot_b - 0.004 * s, col_rx_base + 0.011 * s, col_ry_f_base + 0.011 * s, col_ry_b_base + 0.010 * s),
        (0.18, z_v_apex - 0.004 * s, z_col_bot_s + 0.006 * s, z_col_bot_b + 0.008 * s, col_rx_base + 0.007 * s, col_ry_f_base + 0.008 * s, col_ry_b_base + 0.008 * s),
        (0.48, z_v_apex + 0.004 * s, neck_z + 0.010 * s,      neck_z + 0.015 * s,      col_rx_base + 0.001 * s, col_ry_f_base + 0.002 * s, col_ry_b_base + 0.002 * s),
        (0.76, z_v_apex + 0.010 * s, z_col_top_s,             z_col_top_b,             col_rx_base - 0.004 * s, col_ry_f_base - 0.002 * s, col_ry_b_base - 0.003 * s),
        # Rolled upper collar lip (>= 11 mm wall thickness -> zero Z-fighting!)
        (0.84, z_v_apex + 0.010 * s, z_col_top_s + 0.002 * s, z_col_top_b + 0.002 * s, col_rx_base - 0.009 * s, col_ry_f_base - 0.007 * s, col_ry_b_base - 0.008 * s),
        # Clean single-color inner stand-collar wall descending cleanly onto InnerTee!
        (0.89, z_v_apex + 0.004 * s, z_col_top_s - 0.005 * s, z_col_top_b - 0.005 * s, col_rx_base - 0.015 * s, col_ry_f_base - 0.013 * s, col_ry_b_base - 0.014 * s),
        (0.95, z_v_apex - 0.004 * s, neck_z - 0.002 * s,      neck_z + 0.002 * s,      col_rx_base - 0.016 * s, col_ry_f_base - 0.014 * s, col_ry_b_base - 0.015 * s),
        (1.00, z_v_apex - 0.012 * s, z_col_bot_s - 0.006 * s, z_col_bot_b - 0.006 * s, col_rx_base - 0.015 * s, col_ry_f_base - 0.013 * s, col_ry_b_base - 0.014 * s),
    ]
    collar_rings = []
    collar_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in collar_specs:
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                w_v = cf ** 2.1  # Crisp slightly-unzipped front commuter V-notch
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
            else:
                cb = -cf
                w_b = cb ** 1.3
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                ry_cur = ry_b
            ring.append(Vector((math.sin(az) * rx_c, -math.cos(az) * ry_cur, z_cur)))
        collar_rings.append(ring)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_StandCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    # Disable inverted-hull outlines strictly on the inner stand-collar wall (v >= 0.86)!
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_zmin, v_zmax = ZONE_COLLAR[1]
        v_cut = v_zmin + (v_zmax - v_zmin) * (0.008 + 0.984 * 0.855)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # Audit: assert 0 downward-pointing upper-shoulder faces (z > sh_z, normal.z < -0.25)
    # AND 0 backward-folded front-collarbone quads on JacketWhole!
    bad_sh_faces = [
        p.index for p in jacket_obj.data.polygons
        if p.center.z > sh_z and p.normal.z < -0.25
    ]
    if bad_sh_faces:
        raise RuntimeError(f"{out_stem}: {len(bad_sh_faces)} downward-pointing upper-shoulder faces on JacketWhole!")
    bad_collar_fold = [
        p.index for p in jacket_obj.data.polygons
        if p.center.z > sh_z - 0.03 * s and abs(p.center.x) < 0.08 * s and p.center.y < -0.03 * s and p.normal.y > 0.15
    ]
    if bad_collar_fold:
        raise RuntimeError(f"{out_stem}: {len(bad_collar_fold)} backward-folded collarbone faces on JacketWhole!")

    # Audit: verify 0 JacketWhole vertices intrude inside StandCollar's inner throat opening
    # and 0 InnerTee vertices poke out the back of JacketWhole!
    inner_rx_lim = col_rx_base - 0.015 * s
    inner_ry_f_lim = col_ry_f_base - 0.013 * s
    intruding_jkt = 0
    for v in jacket_obj.data.vertices:
        if v.co.z > z_v_apex + 0.004 * s and v.co.y < 0.0:
            norm_r = (v.co.x / max(1e-5, inner_rx_lim)) ** 2 + (v.co.y / max(1e-5, inner_ry_f_lim)) ** 2
            if norm_r < 0.98:
                intruding_jkt += 1
    if intruding_jkt > 0:
        raise RuntimeError(f"{out_stem}: {intruding_jkt} JacketWhole vertices intrude inside StandCollar opening!")

    tee_back_poke = 0
    for v in inner_tee_obj.data.vertices:
        if v.co.y > 0.0:
            _, yb_j, _ = torso_jacket_bounds(v.co.z, extra_pad=-0.002 * s, waist_fill=0.14)
            if v.co.z < sh_z + 0.020 * s and v.co.y > yb_j - 0.004 * s:
                tee_back_poke += 1
    if tee_back_poke > 0:
        raise RuntimeError(f"{out_stem}: {tee_back_poke} InnerTee vertices risk back poke!")

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped 3D Commuter Hardware (Golden Zip Placket, Pull Tab, Chest Zip & Welt Pockets)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    # (a) Center-front full-length golden-mustard zipper placket (z_hem -> z_v_apex + 4mm)
    zip_pts = []
    for k in range(15):
        t = k / 14.0
        z_q = (z_hem + 0.004 * s) + ((z_v_apex + 0.004 * s) - (z_hem + 0.004 * s)) * t
        yf_q, _, _ = torso_jacket_bounds(z_q, extra_pad=0.006 * s, waist_fill=0.20)
        zip_pts.append(Vector((0.0, yf_q - 0.012 * s, z_q)))
    build_surface_ribbon(
        f"{out_stem}_ZipPlacket", jacket_obj, zip_pts,
        half_width=0.0082 * s, thickness=0.0036 * s,
        zone=ZONE_ZIP, outfit_col=outfit_col, mat=mat, bone_names=bone_names, taper_val=0.30,
    )

    # (b) Sculpted metallic-gold zipper slider & pull tab right at the V-throat apex!
    pull_pts = [
        Vector((0.0, torso_jacket_bounds(z_v_apex + 0.002 * s, 0.006 * s)[0] - 0.016 * s, z_v_apex + 0.002 * s)),
        Vector((0.0, torso_jacket_bounds(z_v_apex - 0.010 * s, 0.006 * s)[0] - 0.018 * s, z_v_apex - 0.010 * s)),
        Vector((0.0, torso_jacket_bounds(z_v_apex - 0.022 * s, 0.006 * s)[0] - 0.016 * s, z_v_apex - 0.022 * s)),
    ]
    build_surface_ribbon(
        f"{out_stem}_ZipPull", jacket_obj, pull_pts,
        half_width=0.0058 * s, thickness=0.0062 * s,
        zone=ZONE_ZIP_PULL, outfit_col=outfit_col, mat=mat, bone_names=bone_names, taper_val=0.20,
    )

    # (c) Signature left-chest horizontal golden-mustard zip welt pocket (+X = viewer's right, exact v=0.575!)
    z_v525 = z_rib_top + 0.194 * s
    z_v640 = sh_z - 0.086 * s
    z_cp = z_v525 + ((0.575 - 0.525) / (0.640 - 0.525)) * (z_v640 - z_v525)
    yf_cp, yb_cp, rx_cp = torso_jacket_bounds(z_cp, extra_pad=0.004 * s, waist_fill=0.18)
    chest_pk_pts = []
    for k in range(7):
        t = k / 6.0
        az_q = math.radians(17.0 + 27.0 * t)  # char-left chest (+X)
        x_q, y_q = body.eval_torso_xy(az_q, yf_cp - 0.012 * s, yb_cp, rx_cp + 0.012 * s)
        chest_pk_pts.append(Vector((x_q, y_q, z_cp)))
    build_surface_ribbon(
        f"{out_stem}_ChestZipPocket", jacket_obj, chest_pk_pts,
        half_width=0.0056 * s, thickness=0.0036 * s,
        zone=ZONE_ZIP, outfit_col=outfit_col, mat=mat, bone_names=bone_names, taper_val=0.30,
    )

    # (d) Slanted lower-front dark slate-teal hand welt pockets (Left & Right symmetric!)
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        welt_pts = []
        z_w0 = z_rib_top + 0.014 * s
        z_w1 = z_rib_top + 0.112 * s
        for k in range(7):
            t = k / 6.0
            z_q = z_w0 + (z_w1 - z_w0) * t
            az_q = sgn * math.radians(31.0 + 16.0 * t)
            yf_q, yb_q, rx_q = torso_jacket_bounds(z_q, extra_pad=0.006 * s, waist_fill=0.22)
            x_q, y_q = body.eval_torso_xy(az_q, yf_q - 0.012 * s, yb_q, rx_q + 0.012 * s)
            welt_pts.append(Vector((x_q, y_q, z_q)))
        build_surface_ribbon(
            f"{out_stem}_WeltPocket_{tag}", jacket_obj, welt_pts,
            half_width=0.0072 * s, thickness=0.0042 * s,
            zone=ZONE_WELT, outfit_col=outfit_col, mat=mat, bone_names=bone_names, taper_val=0.28,
        )

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED TAILORED COMMUTER TROUSERS MANIFOLD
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
            ease_x=0.009 * s - top_tuck,
            ease_front=0.005 * s - top_tuck,
            ease_back=0.013 * s - top_tuck,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.0045 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0011 * s * math.cos(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # K = 11 interior crotch saddle points -> two exact 24-vert leg loops!
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.z -= 0.015 * s * math.sin(t_c * math.pi)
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

        if not is_male:
            # Woman/Girl: sleek tailored ankle-cropped commuter trousers with crisp rolled turn-up cuff
            # at `p_ft.z + 0.070 * s` (leaving ~3.2 cm of crisp ribbed white commuter sock visible above sneaker!)
            # Trim front thigh ease (ef ~ 5..8 mm), dense ~1.8 cm upper-hip rings!
            trouser_levels = [
                (p_ft.z + 0.072 * s,      0.005 * s, 0.004 * s, 0.005 * s, 0.000, 0.0, 0.0),   # inward hem tuck
                (p_ft.z + 0.070 * s,      0.013 * s, 0.011 * s, 0.013 * s, 0.010, 0.0, 0.0),   # rolled cuff bottom
                (p_ft.z + 0.098 * s,      0.014 * s, 0.012 * s, 0.015 * s, 0.082, 0.0, 0.0),   # rolled cuff top
                (p_ft.z + 0.114 * s,      0.011 * s, 0.009 * s, 0.013 * s, 0.105, 0.25, 0.15), # sleek ankle taper
                (p_ft.z + 0.175 * s,      0.012 * s, 0.009 * s, 0.014 * s, 0.185, 0.30, 0.15),
                (p_kn.lerp(p_ft, 0.44).z, 0.012 * s, 0.008 * s, 0.014 * s, 0.310, 0.25, 0.10),
                (p_kn.z - 0.032 * s,      0.012 * s, 0.008 * s, 0.015 * s, 0.430, 0.35, 0.15),
                (p_kn.z + 0.004 * s,      0.013 * s, 0.008 * s, 0.016 * s, 0.485, 0.35, 0.10),
                (p_kn.z + 0.046 * s,      0.011 * s, 0.007 * s, 0.015 * s, 0.545, 0.25, 0.05),
                (p_th.lerp(p_kn, 0.58).z, 0.009 * s, 0.006 * s, 0.015 * s, 0.665, 0.18, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.008 * s, 0.0055 * s, 0.014 * s, 0.800, 0.10, 0.0),
                (z_crotch - 0.056 * s,    0.007 * s, 0.0052 * s, 0.014 * s, 0.885, 0.04, 0.0),
                (z_crotch - 0.036 * s,    0.007 * s, 0.0050 * s, 0.013 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.007 * s, 0.0050 * s, 0.013 * s, 0.968, 0.00, 0.0),
            ]
        else:
            # Man/Boy: tailored straight-tapered commuter trousers breaking cleanly over sneaker collar
            # and tucking `-1.4 cm` inside the shoe (`100% Foot`)!
            trouser_levels = [
                (p_ft.z - 0.014 * s,      0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),   # -1.4 cm ankle tuck!
                (p_ft.z + 0.014 * s,      0.016 * s, 0.014 * s, 0.016 * s, 0.028, 0.0, 0.0),
                (p_ft.z + 0.052 * s,      0.019 * s, 0.016 * s, 0.020 * s, 0.068, 0.35, 0.25),
                (p_ft.z + 0.100 * s,      0.020 * s, 0.015 * s, 0.021 * s, 0.130, 0.45, 0.30),
                (p_ft.z + 0.165 * s,      0.018 * s, 0.012 * s, 0.020 * s, 0.210, 0.35, 0.20),
                (p_kn.lerp(p_ft, 0.44).z, 0.016 * s, 0.010 * s, 0.019 * s, 0.330, 0.28, 0.15),
                (p_kn.z - 0.032 * s,      0.015 * s, 0.009 * s, 0.019 * s, 0.435, 0.35, 0.18),
                (p_kn.z + 0.004 * s,      0.016 * s, 0.009 * s, 0.020 * s, 0.485, 0.38, 0.15),
                (p_kn.z + 0.046 * s,      0.014 * s, 0.008 * s, 0.019 * s, 0.545, 0.25, 0.08),
                (p_th.lerp(p_kn, 0.58).z, 0.011 * s, 0.0065 * s, 0.017 * s, 0.665, 0.18, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.009 * s, 0.0055 * s, 0.015 * s, 0.800, 0.10, 0.0),
                (z_crotch - 0.056 * s,    0.008 * s, 0.0052 * s, 0.014 * s, 0.885, 0.04, 0.0),
                (z_crotch - 0.036 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.0),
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
                w_r = 0.0024 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                )
                dz = 0.0024 * s * z_wave * math.sin(4.0 * a + 0.6)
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
            if co.z >= z_hip_hi or abs(co.x) < 0.004 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_core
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
    # 7. Crisp White Ribbed Crew Socks (Woman cropped ankle) & Cream/Navy Commuter Sneakers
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
            # Extends from -1.4 cm inside sneaker collar UP to 5 cm inside trouser cuff (zero ankle gap!)
            sock_rings = []
            for iv in range(8):
                f = iv / 7.0
                z_s = (p_ft.z - 0.014 * s) + (0.145 * s) * f
                pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                yf_s, yb_s, rx_s = yf_l - 0.0035 * s, yb_l + 0.0035 * s, rx_l + 0.0035 * s
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                            pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                    for iu in range(18)
                ])
            build_loft_mesh(
                f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
            )

        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.130 * s * k_sh, 0.045 * s * k_sh, 0.00),
            (0.010 * s, 0.052 * s * k_sh, 0.150 * s * k_sh, 0.053 * s * k_sh, 0.10),
            (0.026 * s, 0.054 * s * k_sh, 0.154 * s * k_sh, 0.055 * s * k_sh, 0.28),
            (0.042 * s, 0.051 * s * k_sh, 0.138 * s * k_sh, 0.053 * s * k_sh, 0.46),
            (0.060 * s, 0.047 * s * k_sh, 0.104 * s * k_sh, 0.050 * s * k_sh, 0.68),
            (0.078 * s, 0.044 * s * k_sh, 0.070 * s * k_sh, 0.047 * s * k_sh, 0.86),
            (0.090 * s, 0.040 * s * k_sh, 0.052 * s * k_sh, 0.043 * s * k_sh, 1.00),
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
                if v_uv < 0.30 and cf > 0.65:
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.011 * s * ((cf - 0.50) / 0.50)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        def make_shoe_weight_fn(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        build_loft_mesh(
            f"{out_stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        )

    # -------------------------------------------------------------------------
    # 8. Deterministic Bone-Weight Symmetry Audit (assert Left == Right > 0!)
    # -------------------------------------------------------------------------
    def _count_bone_verts(obj: bpy.types.Object, bname: str) -> int:
        vg = obj.vertex_groups.get(bname)
        if vg is None:
            return 0
        idx = vg.index
        cnt = 0
        for v in obj.data.vertices:
            for g in v.groups:
                if g.group == idx and g.weight > 0.05:
                    cnt += 1
                    break
        return cnt

    sym_audit: dict[str, list[int]] = {}
    for pair_obj, bones_pair in (
        (jacket_obj, ("Arm", "Forearm", "Wrist")),
        (bottoms_obj, ("Thigh", "Leg")),
    ):
        for suffix in bones_pair:
            lc = _count_bone_verts(pair_obj, f"Left{suffix}")
            rc = _count_bone_verts(pair_obj, f"Right{suffix}")
            sym_audit[suffix] = [lc, rc]
            if lc == 0 or lc != rc:
                raise RuntimeError(f"{out_stem}: asymmetric {suffix} weights Left={lc} vs Right={rc}")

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
        "symmetryAudit": sym_audit,
        "intrudingJacketVerts": intruding_jkt,
        "downwardShoulderFaces": len(bad_sh_faces),
        "innerTeeBackPoke": tee_back_poke,
        "fingerBonesPreserved": len(finger_bones_present),
    }


def main() -> None:
    results = [
        build_commuter_body("woman", "commuter"),
        build_commuter_body("man", "commuter-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "commuter", "built": results}))


if __name__ == "__main__":
    main()
