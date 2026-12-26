"""Dedicated Phase 2 High-Craft Authoring Script: Evening Seabreeze (slot: `trail`, v3 Soft-Cloth).

Translates BOTH reference targets faithfully into Blender 5.3 + crisp 2048x2048 HoYoverse-style
soft-cloth cel atlases (using `tools/blender-anime/py/anime_cloth.py` + full-body cloth fold
grammar studied from `Evening Seabreeze`, `Winter's Warmth`, `Cheerful Playmate`, `Resolute Spirit`,
`White Flash`, and `Sonic Ruins`):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/trail.blend` + `trail_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/trail-man.blend` + `trail-man_atlas.png`

Soft-Cloth & Sculptural Upgrade (v3):
  1. Tactile matte cotton-fleece micro-weave & heather grain across all fabrics (zero plastic flatness).
  2. Crisp HoYoverse Bezier cel folds (sharp cel shadow wedges + razor-tapered ink creases + lifted
     cloth highlight crests) across:
       - Hoodie armpit-to-chest diagonal tension folds & blouson waist gathering pleats
       - Puffy sleeve elbow compression V-folds & radiating wrist-gather overhang folds
       - Dedicated hip/pelvis UV zone with crotch Y-folds, fly/gather creases & slanted hip pockets
       - Male track joggers: relaxed tapered baggy silhouette with REAL 3D sculpted fabric pooling
         over a distinct cinched ribbed ankle cuff, asymmetric knee V-folds, and ankle stack creases
       - Female athletic shorts: gently undulating soft jersey hem, waist gather pleats & thigh drape
  3. All cloth fold shadows & highlights are multiplied OVER stripes, chevrons & graphics so patterns
     bend and shade organically with the soft cloth!

Run via:
  npm run blender:exec -- --script blender/anime-people/outfits/build_evening_seabreeze.py
Then export all 4 bodies (woman, girl, man, boy) + renders:
  npm run blender:export-outfit -- --outfit trail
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
from anime_garment_mesh import sculpt_sleeve_folds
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
    "hoodie_lit": hex_rgb("#697796"),
    "hoodie_mid": hex_rgb("#5A6784"),
    "hoodie_shd": hex_rgb("#404B66"),
    "hoodie_rib": hex_rgb("#515E7B"),
    "hoodie_ink": hex_rgb("#24293B"),
    "hood_dark": hex_rgb("#2C2D3A"),
    "hood_lit": hex_rgb("#3E4052"),
    "hood_shd": hex_rgb("#1C1D27"),
    "hood_lining": hex_rgb("#DDE2EB"),
    "hood_lining_shd": hex_rgb("#B6BFCE"),
    "inner_tee": hex_rgb("#F0F2F7"),
    "inner_tee_rib": hex_rgb("#CDD4E0"),
    "drawstring": hex_rgb("#282A36"),
    "drawstring_hi": hex_rgb("#414559"),
    "sleeve_ice": hex_rgb("#C6CCD9"),
    "sleeve_ice_hi": hex_rgb("#D6DCE7"),
    "sleeve_ice_shd": hex_rgb("#9FA9BD"),
    "sleeve_patch": hex_rgb("#EDF0F5"),
    "sleeve_blue_top": hex_rgb("#7DBAEB"),
    "sleeve_blue_bot": hex_rgb("#5A9FDB"),
    "sleeve_blue_ink": hex_rgb("#395E86"),
    "cuff_mid": hex_rgb("#B7BFD2"),
    "cuff_shd": hex_rgb("#939DB5"),
    "fish_blue": hex_rgb("#4CA2F2"),
    "fish_blue_dark": hex_rgb("#2E76BF"),
    "fish_white": hex_rgb("#F5F8FC"),
    # Rich lifted matte-charcoal fleece tones (never dead flat plastic black!)
    "bottom_hi": hex_rgb("#494853"),
    "bottom_mid": hex_rgb("#33323B"),
    "bottom_shd": hex_rgb("#201F27"),
    "bottom_ink": hex_rgb("#131218"),
    "bottom_jet": hex_rgb("#18171E"),
    "bottom_white": hex_rgb("#EDEFF4"),
    "bottom_silver": hex_rgb("#B9BEC9"),
    "bow_white": hex_rgb("#E3E6EE"),
    "bow_shd": hex_rgb("#B4BAC8"),
    "bow_ink": hex_rgb("#474C5A"),
    "sock_white": hex_rgb("#F2F4F8"),
    "sock_shd": hex_rgb("#D2D9E4"),
    "shoe_sole": hex_rgb("#F1F3F7"),
    "shoe_tread": hex_rgb("#262934"),
    "shoe_navy": hex_rgb("#3E4B64"),
    "shoe_ice": hex_rgb("#C6CDD9"),
    "shoe_sky": hex_rgb("#68ADE8"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives striped sleeves (430x983 px) & joggers (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_WAIST_CORD = ((0.00, 0.10), (0.00, 0.16))
ZONE_SOCK = ((0.10, 0.22), (0.00, 0.16))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.16))
ZONE_POCKET = ((0.42, 0.58), (0.54, 0.64))
ZONE_HOOD_OUT = ((0.58, 0.72), (0.54, 0.64))
ZONE_HOOD_IN = ((0.72, 0.81), (0.54, 0.64))
ZONE_INNER_TEE = ((0.81, 0.88), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.88, 0.94), (0.54, 0.64))
ZONE_HOOD_CORD = ((0.94, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.41))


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


def _draw_fishbone_logo(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    flip_x: bool,
) -> None:
    """Render the iconic Evening Seabreeze aquarium white+sky-blue fishbone chest logo."""
    lx = (u_grid - cx) / scale_u
    ly = (v_grid - cy) / scale_v
    if flip_x:
        lx = -lx

    tilt = math.radians(7.0)
    ct, st = math.cos(tilt), math.sin(tilt)
    rx = lx * ct + ly * st
    ry = -lx * st + ly * ct

    d_head = _sd_polygon(rx, ry, [(-0.88, -0.04), (-0.34, 0.34), (-0.28, -0.34)]) - 0.085
    d_rib1 = np.minimum(
        _sd_segment(rx, ry, -0.10, 0.02, 0.10, 0.25) - 0.068,
        _sd_segment(rx, ry, -0.10, 0.02, 0.14, -0.22) - 0.068,
    )
    d_rib2 = np.minimum(
        _sd_segment(rx, ry, 0.26, 0.03, 0.44, 0.23) - 0.064,
        _sd_segment(rx, ry, 0.26, 0.03, 0.48, -0.18) - 0.064,
    )
    d_tail = _sd_polygon(rx, ry, [(0.60, 0.03), (0.86, 0.21), (0.88, -0.15)]) - 0.055
    d_all = np.minimum(np.minimum(d_head, d_rib1), np.minimum(d_rib2, d_tail))

    aa = 0.016
    blend_rgb(buf, (1.0 - smoothstep(0.095 - aa, 0.095 + aa, d_all)) * 0.55, PAL["fish_blue_dark"])
    blend_rgb(buf, 1.0 - smoothstep(0.080 - aa, 0.080 + aa, d_all), PAL["fish_blue"])
    blend_rgb(buf, 1.0 - smoothstep(-0.004 - aa, -0.004 + aa, d_all), PAL["fish_white"])

    ex, ey = -0.54, -0.02
    d_eye = np.minimum(
        _sd_segment(rx, ry, ex - 0.11, ey - 0.10, ex + 0.11, ey + 0.10) - 0.036,
        _sd_segment(rx, ry, ex - 0.11, ey + 0.10, ex + 0.11, ey - 0.10) - 0.036,
    )
    blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_eye), PAL["fish_blue"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_evening_seabreeze_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Evening Seabreeze soft-cloth cel atlas."""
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

    # =========================================================================
    # ZONE A: Hoodie Torso (soft fleece weave + armpit diagonal folds + blouson gather + logo)
    # u=0.50 front center, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft matte-fleece form shading (upper chest/shoulder warm lift + side/underarm depth)
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.35, 0.85, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.75) * 0.60, PAL["hoodie_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.13, 0.24, v)
    blend_rgb(sub, side_ao * 0.55, PAL["hoodie_shd"])

    # Soft contact AO shadow behind kangaroo pocket & beneath back folded hood
    d_pao = _sd_polygon(u, v, [(0.380, 0.145), (0.620, 0.145), (0.580, 0.440), (0.420, 0.440)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.028, d_pao)) * 0.48, PAL["hoodie_shd"])
    back_u = np.minimum(u, 1.0 - u)
    hood_back_ao = (1.0 - smoothstep(0.11, 0.20, back_u)) * smoothstep(0.62, 0.78, v)
    blend_rgb(sub, hood_back_ao * 0.62, PAL["hoodie_shd"])

    # Soft front hood-collar cast shadow right below the front V-collar
    d_vshd = _sd_polygon(u, v, [(0.42, 0.90), (0.58, 0.90), (0.50, 0.73)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.032, d_vshd)) * 0.42, PAL["hoodie_shd"])

    # 2. Raglan diagonal stitch seams (softly beveled stitched seams!)
    for ax, ay, bx, by in [
        (0.425, 0.96, 0.282, 0.64),
        (0.575, 0.96, 0.718, 0.64),
        (0.075, 0.96, 0.218, 0.64),
        (0.925, 0.96, 0.782, 0.64),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.015), (bx, by),
                        width=0.0032, ink_rgb=PAL["hoodie_ink"], ink_strength=0.80)

    # 3. Fishbone chest logo redacted to clean base slate-blue hoodie fleece!

    # 4. AUTHENTIC HOYOVERSE HOODIE CLOTH FOLDS (armpit diagonal tension folds + blouson waist gather!)
    # Front left & right curved armpit-to-chest diagonal tension folds (like Evening Seabreeze & Resolute Spirit!)
    paint_cel_fold(sub, u, v, (0.285, 0.66), (0.335, 0.59), (0.395, 0.51),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.35, ink_strength=0.72,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.295, 0.54), (0.335, 0.46), (0.382, 0.37),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.62,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.66), (0.665, 0.59), (0.605, 0.51),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.35, ink_strength=0.72,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.705, 0.54), (0.665, 0.46), (0.618, 0.37),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.62,
                   ink_rgb=PAL["hoodie_ink"])

    # Back shoulder-blade / waist soft drape folds (so Back view reads like soft fleece too!)
    paint_cel_fold(sub, u, v, (0.215, 0.65), (0.165, 0.55), (0.110, 0.43),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0025,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.65,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.65), (0.835, 0.55), (0.890, 0.43),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0025,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.65,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.04, 0.24), (0.12, 0.21), (0.22, 0.26),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.96, 0.24), (0.88, 0.21), (0.78, 0.26),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["hoodie_ink"])

    # Gathered blouson drape creases puffing gently above the ribbed waistband (v in [0.145, 0.34])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.143, v_top=0.33, num_pleats=10, phase_offset=0.4,
        shadow_strength=0.46, highlight_strength=0.32, ink_rgb=PAL["hoodie_ink"],
        shadow_tint=(0.66, 0.67, 0.75), highlight_tint=(1.13, 1.13, 1.16), ink_strength=0.52,
    )

    # 5. Soft Knit Ribbed Waistband Hem (v in [0.00, 0.143]) — soft rounded knit ridges!
    rib_zone = 1.0 - smoothstep(0.140, 0.146, v)
    blend_rgb(sub, rib_zone, PAL["hoodie_rib"])
    rib_wave = np.cos(u * 26.0 * math.pi * 2.0)
    rib_hi = smoothstep(0.10, 0.85, rib_wave) * rib_zone
    rib_sh = smoothstep(-0.10, -0.80, rib_wave) * rib_zone
    rib_ink = smoothstep(-0.84, -0.98, rib_wave) * rib_zone
    blend_rgb(sub, rib_hi * 0.30, PAL["hoodie_lit"])
    blend_rgb(sub, rib_sh * 0.45, PAL["hoodie_shd"])
    blend_rgb(sub, rib_ink * 0.72, PAL["hoodie_ink"])
    # Subtle vertical shading on waistband (darker right under blouson overhang!)
    blend_rgb(sub, smoothstep(0.10, 0.142, v) * rib_zone * 0.42, PAL["hoodie_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.143)), PAL["hoodie_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["hoodie_ink"])

    # Soft brushed cotton-fleece micro-weave across entire hoodie torso!
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=180.0, weave_freq_v=140.0, fleece_mottle=0.015, seed=11)

    # =========================================================================
    # ZONE B: 3D Raised Kangaroo Pocket with Soft Cloth Volume + Bold Dashed Topstitching
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0
    # Soft rounded pillowy highlight at pocket center + lower gathering fold shadow
    p_hi = (1.0 - smoothstep(0.12, 0.44, np.abs(u - 0.50))) * smoothstep(0.22, 0.82, v)
    blend_rgb(sub, p_hi * 0.52, PAL["hoodie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.28, v)) * 0.55, PAL["hoodie_shd"])

    # Subtle fabric drape creases near pocket lower corners
    paint_cel_fold(sub, u, v, (0.20, 0.18), (0.34, 0.24), (0.46, 0.20),
                   shadow_width=0.055, highlight_width=0.040, ink_width=0.007,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["hoodie_ink"])
    paint_cel_fold(sub, u, v, (0.80, 0.18), (0.66, 0.24), (0.54, 0.20),
                   shadow_width=0.055, highlight_width=0.040, ink_width=0.007,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["hoodie_ink"])

    # Deep tucked dark hand-entry openings along left & right return flanks
    flank = (1.0 - smoothstep(0.06, 0.125, np.minimum(u, 1.0 - u))) * smoothstep(0.12, 0.22, v)
    blend_rgb(sub, flank * 0.88, PAL["hoodie_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.015, 0.032, v), PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, 1.0 - v)) * 0.58, PAL["hoodie_shd"])

    # Bold dark dashed topstitching (`- - - - -`) across top & down both slanted pocket openings!
    for i in range(5):
        da = 0.175 + i * 0.135
        db = da + 0.082
        dd = _sd_segment(u, v, da, 0.865, db, 0.865)
        blend_rgb(sub, 1.0 - smoothstep(0.016, 0.028, dd), PAL["hoodie_ink"])
    for side_u in (0.145, 0.855):
        for j in range(5):
            va = 0.14 + j * 0.155
            vb = va + 0.095
            dd = _sd_segment(u, v, side_u, va, side_u, vb)
            blend_rgb(sub, 1.0 - smoothstep(0.014, 0.025, dd), PAL["hoodie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=65.0, weave_freq_v=55.0, fleece_mottle=0.014, seed=23)

    # =========================================================================
    # ZONE C: Hood Exterior (v=[0..0.88]) + ONE Solid Single-Color Inner Hood Wall (v=[0.88..1.00])
    # on the same closed double-walled mesh (ZERO floating lining, ZERO Z-fighting zebra stripes!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HOOD_OUT)
    sub[..., :3] = PAL["hood_dark"]
    sub[..., 3] = 1.0
    in_outer_hood = 1.0 - smoothstep(0.865, 0.880, v)
    blend_rgb(sub, smoothstep(0.45, 0.85, v) * in_outer_hood * 0.62, PAL["hood_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.35, v)) * in_outer_hood * 0.72, PAL["hood_shd"])
    # Plush folded hood drape creases strictly on the outer wall
    paint_cel_fold(sub, u, v, (0.06, 0.34), (0.35, 0.26), (0.68, 0.34),
                   shadow_width=0.08, highlight_width=0.06, ink_width=0.010,
                   shadow_side=-1.0, shadow_strength=0.65, highlight_strength=0.45, ink_strength=0.75,
                   ink_rgb=PAL["hood_shd"], shadow_tint=(0.58, 0.58, 0.66), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.28, 0.62), (0.55, 0.54), (0.94, 0.62),
                   shadow_width=0.07, highlight_width=0.05, ink_width=0.009,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.40, ink_strength=0.70,
                   ink_rgb=PAL["hood_shd"], shadow_tint=(0.60, 0.60, 0.68), highlight_tint=(1.20, 1.20, 1.24))
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=60.0, weave_freq_v=50.0, fleece_mottle=0.014, seed=31)
    # Inner hood wall (v >= 0.88): clean uniform single-color soft cool-grey lining!
    in_inner_hood = smoothstep(0.870, 0.885, v)
    blend_rgb(sub, in_inner_hood, PAL["hood_lining"])

    sub, u, v = zone_slice(ZONE_HOOD_IN)
    sub[..., :3] = PAL["hood_lining"]
    sub[..., 3] = 1.0

    sub, u, v = zone_slice(ZONE_INNER_TEE)
    # Entire inner t-shirt is a clean, solid single-color crisp white jersey (ZERO grey stripes!)
    sub[..., :3] = PAL["inner_tee"]
    sub[..., 3] = 1.0

    # Bare Anime Neck & Clavicle Skin (median bright alpha=1.0 cheek sample!)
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

    sub, u, v = zone_slice(ZONE_HOOD_CORD)
    sub[..., :3] = PAL["drawstring"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.35, np.abs(u - 0.50))) * 0.45, PAL["drawstring_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.15, v)) * 0.65, PAL["hood_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.14))) * 0.70, PAL["hood_lining"])

    # =========================================================================
    # ZONE D: Puffy Blouson Raglan Sleeves + Soft Elbow/Gather Folds + Ribbed Cuffs
    # u=0.50 = OUTER LATERAL ARM; v=0.00 = wrist cuff -> v=1.00 = shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["sleeve_ice"]
    sub[..., 3] = 1.0

    # Broad matte fleece sheen along upper outer/front sleeve + soft inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.78, v)
    blend_rgb(sub, outer_hi * 0.48, PAL["sleeve_ice_hi"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.58, PAL["sleeve_ice_shd"])

    # Outer lateral sky-blue stripe (v in [0.16, 0.85])
    in_sleeve_body = smoothstep(0.155, 0.165, v) * (1.0 - smoothstep(0.842, 0.855, v))
    du_outer = np.abs(u - 0.50)
    blue_stripe = (1.0 - smoothstep(0.128, 0.136, du_outer)) * in_sleeve_body
    t_blue = np.clip((v - 0.16) / 0.69, 0.0, 1.0)[..., None]
    blue_grad = (
        np.array(PAL["sleeve_blue_bot"], dtype=np.float32) * (1.0 - t_blue)
        + np.array(PAL["sleeve_blue_top"], dtype=np.float32) * t_blue
    )
    m_bs = blue_stripe[..., None]
    sub[..., :3] = sub[..., :3] * (1.0 - m_bs) + blue_grad * m_bs
    stripe_edge = (1.0 - smoothstep(0.0025, 0.006, np.abs(du_outer - 0.132))) * in_sleeve_body
    blend_rgb(sub, stripe_edge * 0.82, PAL["sleeve_blue_ink"])

    # White trim bars + 2-prong marine fin graphic near lower forearm
    for side_sgn in (-1.0, 1.0):
        u_bar = 0.50 + side_sgn * 0.118
        d_bar = _sd_segment(u, v, u_bar, 0.162, u_bar, 0.842)
        blend_rgb(sub, (1.0 - smoothstep(0.009, 0.014, d_bar)) * in_sleeve_body, PAL["sleeve_patch"])
        for v_base in (0.235, 0.320):
            d_fin = _sd_segment(u, v, u_bar, v_base, u_bar + side_sgn * 0.075, v_base + 0.068)
            blend_rgb(sub, (1.0 - smoothstep(0.013, 0.019, d_fin)) * in_sleeve_body, PAL["sleeve_patch"])

    # Upper shoulder raglan off-white cap patch (v in [0.85, 1.00])
    in_cap = smoothstep(0.842, 0.855, v)
    blend_rgb(sub, in_cap, PAL["hoodie_mid"])
    d_patch = _sd_polygon(u, v, [(0.32, 0.845), (0.68, 0.845), (0.60, 0.965), (0.50, 0.992), (0.40, 0.965)]) - 0.015
    patch_fill = (1.0 - smoothstep(-0.004, 0.005, d_patch)) * in_cap
    patch_ink = (1.0 - smoothstep(0.002, 0.009, np.abs(d_patch))) * in_cap
    blend_rgb(sub, patch_fill, PAL["sleeve_patch"])
    blend_rgb(sub, patch_ink * 0.85, PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.848))) * 0.88, PAL["hoodie_ink"])
    if is_male:
        d_dot = np.sqrt(((u - 0.50) / 0.017) ** 2 + ((v - 0.892) / 0.019) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, d_dot)) * patch_fill, PAL["hoodie_ink"])

    # SOFT SLEEVE CLOTH FOLDS (applied OVER BOTH ice-grey cloth AND sky-blue stripe/fin graphic!)
    # 1. Curved elbow compression V-creases (front/inner elbow around u ~ 0.15..0.38 & 0.62..0.85, v ~ 0.50..0.64)
    paint_cel_fold(sub, u, v, (0.08, 0.59), (0.20, 0.56), (0.34, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0035,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["hoodie_ink"], shadow_tint=(0.72, 0.74, 0.82), highlight_tint=(1.10, 1.10, 1.12))
    paint_cel_fold(sub, u, v, (0.92, 0.59), (0.80, 0.56), (0.66, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0035,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["hoodie_ink"], shadow_tint=(0.72, 0.74, 0.82), highlight_tint=(1.10, 1.10, 1.12))
    # 2. Mid-forearm diagonal blouson drape folds curving gently down toward the puffed cuff!
    paint_cel_fold(sub, u, v, (0.20, 0.42), (0.32, 0.34), (0.44, 0.25),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.58,
                   ink_rgb=PAL["hoodie_ink"], shadow_tint=(0.74, 0.76, 0.84), highlight_tint=(1.09, 1.09, 1.11))
    paint_cel_fold(sub, u, v, (0.80, 0.42), (0.68, 0.34), (0.56, 0.25),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.58,
                   ink_rgb=PAL["hoodie_ink"], shadow_tint=(0.74, 0.76, 0.84), highlight_tint=(1.09, 1.09, 1.11))
    # 3. Rich radiating bunched-cloth gathering folds right above the ribbed wrist cuff (v in [0.16, 0.34])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.160, v_top=0.35, num_pleats=8, phase_offset=0.35,
        shadow_strength=0.55, highlight_strength=0.36, ink_rgb=PAL["hoodie_ink"],
        shadow_tint=(0.70, 0.73, 0.82), highlight_tint=(1.10, 1.10, 1.12), ink_strength=0.55,
    )

    # Soft Knit Ribbed Wrist Cuffs (v in [0.00, 0.160])
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)
    blend_rgb(sub, in_cuff, PAL["cuff_mid"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.35, PAL["sleeve_ice_hi"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.48, PAL["cuff_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.72, PAL["hoodie_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.160, v) * in_cuff * 0.42, PAL["cuff_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160)), PAL["hoodie_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, v), PAL["hoodie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=47)

    # =========================================================================
    # ZONE E1: Dedicated Hip / Pelvis / Crotch Fabric Zone (u=0.50 FRONT CENTER, u=0/1 BACK)
    # Eliminates stiff flat pelvis block — adds crotch Y-tension folds, fly seam & hip pockets!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["bottom_mid"]
    sub[..., 3] = 1.0

    # Broad soft matte-cotton highlight across upper hips/front thighs (100% seamless with ZONE_BOTTOM!)
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.56, PAL["bottom_hi"])
    # Back hip subtle lift matching back leg sheen
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.32, PAL["bottom_hi"])
    # Center crotch shadow pocket at bottom front/back center
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.38, PAL["bottom_shd"])

    # Front center fly seam + iconic Evening Seabreeze / Winter's Warmth crotch Y-tension folds!
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.14),
                    width=0.0032, ink_rgb=PAL["bottom_ink"], ink_strength=0.78)
    # Left & right curved diagonal Y-tension creases sweeping out from crotch into hips (soft & natural!)
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.40, ink_strength=0.58,
                   ink_rgb=PAL["bottom_ink"], shadow_tint=(0.64, 0.64, 0.72), highlight_tint=(1.20, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.40, ink_strength=0.58,
                   ink_rgb=PAL["bottom_ink"], shadow_tint=(0.64, 0.64, 0.72), highlight_tint=(1.20, 1.20, 1.24))
    # Subtle gathered elastic-waist vertical pleats radiating down from waistband!
    for pu, sgn in ((0.45, -1.0), (0.55, 1.0), (0.39, -1.0), (0.61, 1.0)):
        paint_cel_fold(sub, u, v, (pu, 0.92), (pu + sgn * 0.012, 0.68), (pu + sgn * 0.022, 0.45),
                       shadow_width=0.018, highlight_width=0.015, ink_width=0.0020,
                       shadow_side=sgn, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.42,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.18))
    # Slanted side hip pocket openings (cleanly in front of the outer side stripe!)
    paint_seam_line(sub, u, v, (0.390, 0.88), (0.375, 0.62), (0.365, 0.34),
                    width=0.0032, ink_rgb=PAL["bottom_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.610, 0.88), (0.625, 0.62), (0.635, 0.34),
                    width=0.0032, ink_rgb=PAL["bottom_ink"], ink_strength=0.72)
    # Continuous outer-hip side stripes matching leg outer trim 1:1 (exact same du half-widths as ZONE_BOTTOM!
    # Because n_pw=24 (M=12) welds 1-to-1 to 24-vert legs (K=11), Δu_pelvis == Δu_leg == 1/24 exactly!)
    STRIPE_JET_HW = 0.098 if is_male else 0.118
    STRIPE_WHT_HW = 0.054 if is_male else 0.048
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        jet_h = 1.0 - smoothstep(STRIPE_JET_HW, STRIPE_JET_HW + 0.008, du_h)
        wht_h = 1.0 - smoothstep(STRIPE_WHT_HW, STRIPE_WHT_HW + 0.008, du_h)
        blend_rgb(sub, jet_h, PAL["bottom_jet"])
        blend_rgb(sub, wht_h, PAL["bottom_white"])
    # Back seat center seam + soft curved under-seat drape creases (u near 0.0 / 1.0)
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0032, ink_rgb=PAL["bottom_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.68, highlight_strength=0.40, ink_strength=0.75,
                   ink_rgb=PAL["bottom_ink"], shadow_tint=(0.60, 0.60, 0.68), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.68, highlight_strength=0.40, ink_strength=0.75,
                   ink_rgb=PAL["bottom_ink"], shadow_tint=(0.60, 0.60, 0.68), highlight_tint=(1.22, 1.22, 1.26))

    apply_soft_fabric_weave(sub, u, v, strength=0.026, weave_freq_u=160.0, weave_freq_v=75.0, fleece_mottle=0.022, seed=53)

    # =========================================================================
    # ZONE E2: Legs — Soft Draped Athletic Shorts (Woman) vs. Soft Baggy Track Joggers (Man!)
    # u=0.50 = EXACT OUTER LATERAL LEG; u=0.25 = FRONT/BACK; u=0.75 = BACK/FRONT; u=0/1 = INNER LEG
    # (Remember: on Left leg a=+pi/2 -> -Y FRONT -> u=0.75; on Right leg a=+pi/2 -> -Y FRONT -> u=0.75!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["bottom_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft matte-cloth form lighting (lifted matte-cotton sheen down front & back thighs,
    #    deep rich charcoal AO along inner thigh inseam!)
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.65, PAL["bottom_shd"])

    # Soft rounded front/back thigh highlight column (gives real tubular cloth volume instead of flat matte!)
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.62, back_sheen * 0.36), PAL["bottom_hi"])

    # Inner leg tailored inseam stitch line (u near 0.0 / 1.0)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["bottom_ink"])

    # 2. Paint graphic side trim FIRST so all soft cloth folds shade organically OVER the stripes/chevrons!
    # Uses EXACT same STRIPE_JET_HW / STRIPE_WHT_HW as ZONE_PELVIS for a 100% laser-straight transition!
    du_side = np.abs(u - 0.50)
    if not is_male:
        # MANEKINA SHORTS: bold jet-black outer side panel + crisp white & silver angular chevrons!
        jet_band = 1.0 - smoothstep(STRIPE_JET_HW, STRIPE_JET_HW + 0.008, du_side)
        blend_rgb(sub, jet_band, PAL["bottom_jet"])
        spine_w = (1.0 - smoothstep(STRIPE_WHT_HW, STRIPE_WHT_HW + 0.008, du_side)) * smoothstep(0.42, 0.46, v)
        blend_rgb(sub, spine_w, PAL["bottom_white"])
        for v_apex, col in ((0.46, PAL["bottom_white"]), (0.31, PAL["bottom_silver"]), (0.16, PAL["bottom_white"])):
            d_ch = np.minimum(
                _sd_segment(u, v, 0.50, v_apex, 0.392, v_apex - 0.130),
                _sd_segment(u, v, 0.50, v_apex, 0.608, v_apex - 0.130),
            )
            blend_rgb(sub, (1.0 - smoothstep(0.022, 0.030, d_ch)) * jet_band, col)

        # 3. SOFT DRAPED SHORTS FOLDS (delicate jersey pleats matching Evening Seabreeze Manekina!)
        paint_cel_fold(sub, u, v, (0.86, 0.84), (0.79, 0.52), (0.74, 0.14),
                       shadow_width=0.048, highlight_width=0.036, ink_width=0.0034,
                       shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.38, ink_strength=0.52,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.65, 0.65, 0.72), highlight_tint=(1.18, 1.18, 1.22))
        paint_cel_fold(sub, u, v, (0.70, 0.78), (0.67, 0.46), (0.64, 0.10),
                       shadow_width=0.036, highlight_width=0.028, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.32, ink_strength=0.45,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.68, 0.68, 0.75), highlight_tint=(1.16, 1.16, 1.20))
        paint_cel_fold(sub, u, v, (0.96, 0.76), (0.84, 0.62), (0.72, 0.48),
                       shadow_width=0.042, highlight_width=0.030, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.56,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.64, 0.64, 0.72), highlight_tint=(1.18, 1.18, 1.22))
        paint_cel_fold(sub, u, v, (0.16, 0.80), (0.23, 0.50), (0.28, 0.14),
                       shadow_width=0.045, highlight_width=0.032, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.66, 0.66, 0.73), highlight_tint=(1.16, 1.16, 1.20))

        # Crisp double-needle bottom shorts hem stitch + soft hem shadow edge
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, v)) * 0.85, PAL["bottom_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.058))) * (1.0 - jet_band) * 0.62, PAL["bottom_ink"])
    else:
        # MANEKIN BAGGY TRACK JOGGERS (Winter's Warmth + Cheerful Playmate + Sonic Ruins soft-cloth grammar!)
        in_leg_body = smoothstep(0.072, 0.082, v)
        jet_band = (1.0 - smoothstep(STRIPE_JET_HW, STRIPE_JET_HW + 0.008, du_side)) * in_leg_body
        white_stripe = (1.0 - smoothstep(STRIPE_WHT_HW, STRIPE_WHT_HW + 0.008, du_side)) * in_leg_body
        blend_rgb(sub, jet_band, PAL["bottom_jet"])
        blend_rgb(sub, white_stripe, PAL["bottom_white"])

        # 3. AUTHENTIC HOYOVERSE SOFT-CLOTH JOGGER FOLDS (soft, natural, asymmetric — never harsh origami!)
        # (a) Upper thigh soft diagonal drape folds descending from crotch/inner thigh!
        paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                       shadow_width=0.042, highlight_width=0.034, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.38, ink_strength=0.54,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.66, 0.66, 0.74), highlight_tint=(1.18, 1.18, 1.22))
        paint_cel_fold(sub, u, v, (0.94, 0.77), (0.84, 0.72), (0.74, 0.67),
                       shadow_width=0.034, highlight_width=0.026, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.30, ink_strength=0.44,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.15, 1.15, 1.19))

        # (b) Soft natural knee drape creases (subtle curved cotton folds, never stiff sharp triangles!)
        paint_cel_fold(sub, u, v, (0.93, 0.53), (0.80, 0.50), (0.66, 0.47),
                       shadow_width=0.036, highlight_width=0.030, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.36, ink_strength=0.50,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.68, 0.68, 0.75), highlight_tint=(1.18, 1.18, 1.22))
        paint_cel_fold(sub, u, v, (0.88, 0.44), (0.77, 0.46), (0.67, 0.48),
                       shadow_width=0.028, highlight_width=0.022, ink_width=0.0022,
                       shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.42,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.14, 1.14, 1.18))
        # Back-of-knee soft compression folds
        paint_cel_fold(sub, u, v, (0.07, 0.51), (0.24, 0.48), (0.43, 0.50),
                       shadow_width=0.042, highlight_width=0.030, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.54,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.66, 0.66, 0.74), highlight_tint=(1.16, 1.16, 1.20))
        paint_cel_fold(sub, u, v, (0.11, 0.44), (0.27, 0.46), (0.42, 0.44),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.46,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.18))

        # (c) Lower-shin baggy drape folds pooling softly over the cinched ribbed ankle cuff!
        # Gentle luminance modulation keeps the white side stripe crisp & bright while softly folded!
        paint_cel_fold(sub, u, v, (0.08, 0.25), (0.48, 0.22), (0.92, 0.26),
                       shadow_width=0.044, highlight_width=0.036, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.38, ink_strength=0.56,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.18, 1.18, 1.22))
        paint_cel_fold(sub, u, v, (0.14, 0.16), (0.56, 0.14), (0.94, 0.17),
                       shadow_width=0.040, highlight_width=0.034, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.38, ink_strength=0.60,
                       ink_rgb=PAL["bottom_ink"], shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.16, 1.16, 1.20))

        # Radiating bunched cloth gathering folds right above the ribbed ankle cuff (v in [0.078, 0.23])!
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.078, v_top=0.23, num_pleats=8, phase_offset=0.25,
            shadow_strength=0.45, highlight_strength=0.32, ink_rgb=PAL["bottom_ink"],
            shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.15, 1.15, 1.19), ink_strength=0.48,
        )

        # (d) Distinct Soft Knit Ribbed Jogger Ankle Cuff (v in [0.00, 0.078])!
        ank_cuff = 1.0 - smoothstep(0.075, 0.081, v)
        blend_rgb(sub, ank_cuff, PAL["bottom_shd"])
        ak_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.10, 0.85, ak_wave) * ank_cuff * 0.45, PAL["bottom_mid"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, ak_wave) * ank_cuff * 0.72, PAL["bottom_ink"])
        # Deep overhang shadow right under the pooled jogger cloth at top of cuff!
        blend_rgb(sub, smoothstep(0.048, 0.078, v) * ank_cuff * 0.65, PAL["bottom_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.078))) * 0.92, PAL["bottom_ink"])

    # Soft brushed cotton-fleece micro-weave & heather grain across legs!
    apply_soft_fabric_weave(sub, u, v, strength=0.028, weave_freq_u=150.0, weave_freq_v=180.0, fleece_mottle=0.024, seed=61)

    # =========================================================================
    # ZONE F: Waist Drawstring/Bow, Crew Socks, Multi-Tone Streetwear Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_WAIST_CORD)
    sub[..., :3] = PAL["bow_white"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.18, np.minimum(u, 1.0 - u))) * 0.60, PAL["bow_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.minimum(u, 1.0 - u))) * 0.70, PAL["bow_ink"])

    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.28, PAL["sock_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.025, 0.040, np.abs(v - 0.76)), PAL["hoodie_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.036, np.abs(v - 0.86)), PAL["sleeve_blue_top"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.55, PAL["hoodie_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=71)

    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_ice"]
    sub[..., 3] = 1.0
    blend_rgb(sub, 1.0 - smoothstep(0.29, 0.31, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.092, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.30)), PAL["hoodie_ink"])
    # Subtle sculpted midsole tread groove
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.18))) * 0.28, PAL["hoodie_ink"])
    mudguard = (1.0 - smoothstep(0.20, 0.24, np.abs(u - 0.50))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.56, 0.60, v))
    heel_pan = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, np.maximum(mudguard, heel_pan), PAL["shoe_navy"])
    swoop = smoothstep(0.36, 0.40, v) * (1.0 - smoothstep(0.52, 0.56, v)) * smoothstep(0.18, 0.22, np.abs(u - 0.50)) * (1.0 - smoothstep(0.38, 0.42, np.abs(u - 0.50)))
    blend_rgb(sub, swoop, PAL["shoe_sky"])
    tongue = (1.0 - smoothstep(0.10, 0.12, np.abs(u - 0.50))) * smoothstep(0.56, 0.60, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.64, 0.72, 0.80):
        dl = _sd_segment(u, v, 0.41, lv, 0.59, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["hoodie_ink"])
    collar = smoothstep(0.83, 0.87, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["hood_dark"])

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
    nu: int = 10,
    flatten_y: float = 1.0,
    taper_val: float = 0.15,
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


# -----------------------------------------------------------------------------
# Main Garment Assembly for Evening Seabreeze (Female & Male, v3 Soft-Cloth)
# -----------------------------------------------------------------------------

def build_evening_seabreeze_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "trail"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_evening_seabreeze_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "trail"), None)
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

    def w_hood(co: Vector) -> dict[str, float]:
        t_hd = 0.14 * _sstep(neck_z + 0.01 * s, neck_z + 0.065 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody with covered garments culled, UVs u *= 0.5)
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

    z_short_hem = p_th_l.lerp(p_kn_l, 0.64).z
    z_sock_top = p_ft_l.z + 0.175 * s
    z_shoe_cut = 0.088 * s
    neck_keep_z = head_z - 0.004 * s

    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        # Keep ONLY Head (head + ears) and Hands/Wrists from MannequinBody!
        # Cull 100% of Chest (eliminates old inner pink neck tube completely!), Hips, Arms, Legs, Feet!
        if dom == "Head":
            continue
        if dom in ("Hips", "Chest", "LeftArm", "RightArm", "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"):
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
    # 2. Anatomical S-Curve Body Profile + Smooth Anime Neck & Inner Crewneck Tee
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.016 if not is_male else 0.010)
    z_hem = hips_z - (0.048 if not is_male else 0.056) * s
    z_rib_top = z_hem + 0.054 * s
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

    def torso_hoodie_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.24) -> tuple[float, float, float]:
        """Return draped hoodie `(y_front, y_back, rx)` preserving ~76% of the human S-curve!"""
        ease_x = (0.010 if not is_male else 0.011) * s + extra_pad
        ease_f = (0.011 if not is_male else 0.012) * s + extra_pad
        ease_b = (0.012 if not is_male else 0.013) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped at 0.88 Head so neck nods naturally with the head
        # AND is guaranteed never to be mistaken for replaceable Head-only faces during boy/girl refit!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    # Single continuous smooth anatomical neck (36 segs) rising well inside the head/jaw!
    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.046 * s, 0.046 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
        (head_z - 0.012 * s, nk_r * 0.98, -nk_r * 1.00, nk_r * 0.92, 0.66),
        (head_z + 0.016 * s, nk_r * 0.95, -nk_r * 0.94, nk_r * 0.90, 0.84),
        (head_z + 0.046 * s, nk_r * 0.86, -nk_r * 0.82, nk_r * 0.82, 1.00),  # deep inside jaw/cranium!
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Layer 2: Compact Solid-White Crewneck Collar Bib strictly INSIDE the dark hood footprint!
    # - 48-seg rolled crewneck collar stands cleanly +4 mm outside NeckSkin then turns inward at 90 deg
    #   into the neck -> razor-smooth continuous curve with ZERO tangential zigzag!
    # - Stays strictly inside the V-collar footprint (`rx <= 0.072*s`, `yb <= 0.064*s`, bottom stops at
    #   `z_v_apex - 0.020*s` narrowed to `0.044*s` right between the drawstrings) so it is 5+ cm clear
    #   of the armpits & shoulder blades and NEVER pokes through the hoodie front or back during walks!
    z_v_apex = z_neck_rim - 0.072 * s
    tee_rings = []
    z_tee_top = neck_z + 0.002 * s
    n_tee_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    # (f, z, max_rx, max_yf, max_yb, rim_mode)
    tee_v_specs = [
        (0.00, z_v_apex - 0.020 * s, 0.036 * s, y_chest_v - 0.008 * s, 0.048 * s, 0),  # tucked strictly inside V-apex
        (0.22, z_v_apex - 0.006 * s, 0.046 * s, y_chest_v + 0.004 * s, 0.056 * s, 0),  # proud right inside V-bottom
        (0.44, z_v_apex + 0.010 * s, 0.056 * s, y_chest_v + 0.003 * s, 0.062 * s, 0),  # mid V-window (inside drawstrings!)
        (0.64, z_v_apex + 0.028 * s, 0.066 * s, y_chest_v - 0.004 * s, 0.064 * s, 0),  # upper chest inside hood wall
        (0.80, neck_z - 0.016 * s,   0.068 * s, nk_r * 1.38,           0.062 * s, 0),  # collarbone floor inside hood
        (0.92, z_tee_top - 0.004 * s, nk_r * 1.15, nk_r * 1.12,        nk_r * 1.06, 1), # outer rolled crewneck rim
        (0.97, z_tee_top,            nk_r * 1.13, nk_r * 1.10,         nk_r * 1.04, 2), # top crest of crewneck collar
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,        nk_r * 0.84, 3), # clean 90-deg inward return
    ]
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.004 * s, ease_front=0.008 * s, ease_back=0.003 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                # Keep front center proud inside the V-opening while sloping back smoothly at the back
                if cf < 0.0:
                    yb = min(yb, 0.062 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.013 * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED RAGLAN HOODIE + SLEEVES MANIFOLD (Zero Intersecting Shoulder Tubes!)
    # -------------------------------------------------------------------------
    n_u = 48
    # Vertical rings 10..14 (4 vertical steps) x 8 circumferential cols -> 2*(4+8) = 24-vert armhole loop!
    # Matches each 24-segment sleeve ring 1-to-1 for a seamless continuous welded fabric surface!
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.14),  # 0
        (0.008, z_hem,                 0.005 * s,  0.0, 0.0, 0.14),  # 1 ribbed hem
        (0.072, z_hem + 0.027 * s,     0.005 * s,  0.0, 0.0, 0.14),  # 2
        (0.136, z_rib_top - 0.003 * s, 0.005 * s,  0.0, 0.0, 0.16),  # 3
        (0.145, z_rib_top + 0.002 * s, 0.009 * s,  0.5, 0.3, 0.24),  # 4 blouson lip
        (0.175, z_rib_top + 0.018 * s, 0.014 * s,  1.0, 0.8, 0.26),  # 5 peak blouson
        (0.225, z_rib_top + 0.048 * s, 0.010 * s,  0.8, 0.7, 0.24),  # 6
        (0.300, z_rib_top + 0.088 * s, 0.005 * s,  0.4, 0.5, 0.20),  # 7 waist S-curve
        (0.400, z_rib_top + 0.138 * s, 0.003 * s,  0.15, 0.3, 0.18), # 8
        (0.520, z_rib_top + 0.195 * s, 0.003 * s,  0.0, 0.2, 0.18),  # 9
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.1, 0.16),  # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.03),  # 14 <- armhole top (high side of smooth shoulder slope, strictly OUTSIDE hood!)
        (0.985, sh_z + 0.014 * s,      -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly BELOW & OUTSIDE inner hood wall!
        (1.000, sh_z + 0.000 * s,      -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return tucked inside outer hood wall
    ]

    # Compute exact top-thigh outer X upfront so BOTH the pelvis hip contour AND the hoodie ribbed
    # waistband align smoothly over the hip with zero sharp angle and zero waistband poke-through!
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.014 if not is_male else 0.008) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)
    # Measure shoulder collar width at the ACTUAL shoulder level (sh_z + 0.016*s), NEVER at t=1.0 neck base!
    rx_sh_top = max(0.102 * s if not is_male else 0.112 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_hoodie_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            # Keep ribbed waistband & blouson hem cleanly +4 mm outside the smooth hip line
            hem_w = 1.0 - _sstep(0.145, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.002 * s if v_uv < 0.14 else 0.006 * s) * hem_w)
        if v_uv >= 0.94:
            # Keep the hoodie's open neckline STRICTLY OUTSIDE HoodOuter's inner wall (`rx >= 0.098*s`
            # woman / `0.112*s` man vs inner hood `0.060..0.076*s`) at EVERY azimuth!
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.008 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0038 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0024 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.70:
                # Hoodie open neckline cutout matched tightly to HoodOuter's front V-collar between
                # the drawstrings (`cos(az) ** 1.90`), staying cleanly high under the dark collar
                # outside the drawstrings (zero white gap beside drawstrings!) while dropping below
                # the front V-apex inside the opening (zero blue inside the V-opening!).
                front_v = max(0.0, math.cos(az)) ** 1.90
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.082 * s, (z_ring - (z_v_apex - 0.032 * s)))
                drop_b = max(0.036 * s, (z_ring - (sh_z - 0.012 * s)))
                t_top = _sstep(0.70, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.007 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment puffy blouson sleeve rings (cuff=0 -> deltoid shoulder ring just outside armhole)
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
        # Concentric blouson sleeve wrapped cleanly around the anatomical arm & wrist bones:
        # snug ribbed cuff (~0.028-0.032 m) -> smooth rounded blouson gather (~0.055-0.062 m) ->
        # relaxed upper arm -> progressively tilted convex deltoid dome welded into torso armhole!
        # (pt, rad, v_uv, wave, ripple, custom_tang_or_None)
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.043 * s * k_m, 0.185, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.725), 0.052 * s * k_m, 0.240, 0.8, 0.6, None),
            (p_el.lerp(p_wr, 0.635), 0.055 * s * k_m, 0.310, 0.7, 0.6, None),
            (p_el.lerp(p_wr, 0.510), 0.053 * s * k_m, 0.385, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.350), 0.050 * s * k_m, 0.460, 0.3, 0.3, None),
            (p_el.lerp(p_wr, 0.160), 0.047 * s * k_m, 0.535, 0.15, 0.2, None),
            (p_el,                   0.046 * s * k_m, 0.590, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.046 * s * k_m, 0.675, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.047 * s * k_m, 0.750, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from collar to arm
            # (eliminates sharp 90-degree boxy shoulder corner in both A-pose and dropped Idle/Walk!)
            (p_sh.lerp(p_el, 0.280), 0.048 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.049 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.050 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24  # Exact 1-to-1 match with 24-vert armhole perimeter!
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            # Ensure out_ax points smoothly upward-outward around the deltoid turn!
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = (out_pref - tang * out_pref.dot(tang))
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            # Keep the sleeve 100% CONCENTRIC around the arm & wrist bone centerline (`pt`)!
            # Only apply a tiny subtle inner ease (~16%) high on the inner upper biceps (`v in [0.58, 0.84]`)
            # where the sleeve meets the ribcage — zero sideways shift and zero lopsided wing!
            upper_inner_ease = _sstep(0.55, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0020 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0014 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.158, depth=0.0065 * s
        )

    def w_hoodie_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            # Welded raglan armhole seam anchors mostly to Chest so dropping arms keeps a smooth shoulder arc!
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, df, lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        tf = (co - pel).dot(df) / lf
        if tu < 0.34:
            # Progressive smooth Chest -> Arm transition across the 3 rounded deltoid rings so
            # dropping arms from A-pose to Idle/Walk preserves a graceful sloping shoulder curve!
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
        # Cuff sits on the distal forearm just above the wrist: blend gently up to 35% Wrist so it
        # follows wrist flexion cleanly without twisting/flaring sideways when carrying a handbag!
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    hoodie_obj = build_welded_top_with_sleeves(
        f"{out_stem}_HoodieWhole",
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
        weight_fn=w_hoodie_whole,
        taper_val=0.0,
    )
    # Suppress inverted-hull outlines on the hidden top neckline return faces of HoodieWhole
    # (`v_uv >= 0.96`, tucked inside the dark hood cavity) so NO stray dark outline can ever
    # poke through the pale-grey inner hood wall!
    uv0_hw = hoodie_obj.data.uv_layers.get("UVMap")
    uv1_hw = hoodie_obj.data.uv_layers.get("OutlineTaper")
    if uv0_hw is not None and uv1_hw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        for poly in hoodie_obj.data.polygons:
            us_p = [uv0_hw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_hw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_hw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D Sculpted Raised Kangaroo Pocket (follows curved front chest-to-waist contour!)
    # -------------------------------------------------------------------------
    z_pk_bot = z_rib_top + 0.008 * s
    z_pk_top = z_rib_top + (0.125 if not is_male else 0.138) * s
    pk_v_specs = [
        (0.00, z_pk_bot, 0.001 * s),
        (0.08, z_pk_bot + 0.008 * s, 0.0072 * s),
        (0.28, z_pk_bot + (z_pk_top - z_pk_bot) * 0.28, 0.0092 * s),
        (0.55, z_pk_bot + (z_pk_top - z_pk_bot) * 0.55, 0.0086 * s),
        (0.80, z_pk_bot + (z_pk_top - z_pk_bot) * 0.80, 0.0074 * s),
        (0.94, z_pk_top - 0.004 * s, 0.0058 * s),
        (1.00, z_pk_top, 0.0005 * s),
    ]
    pk_rings = []
    pk_vs = []
    for v_uv, z_p, proud in pk_v_specs:
        az_max = math.radians(36.0 - 14.0 * (v_uv ** 1.15))
        t_bl = _sstep(z_rib_top, z_rib_top + 0.018 * s, z_p) * (1.0 - _sstep(z_rib_top + 0.05 * s, z_rib_top + 0.14 * s, z_p))
        yf, yb, rx = torso_hoodie_bounds(z_p, extra_pad=0.004 * s + 0.009 * s * t_bl, waist_fill=0.24)
        ring = []
        for iu in range(16):
            fu = iu / 15.0
            az = -az_max + 2.0 * az_max * fu
            edge_t = _sstep(0.0, 0.12, fu) * _sstep(0.0, 0.12, 1.0 - fu)
            p_cur = proud * edge_t + 0.001 * s
            x_p, y_p = body.eval_torso_xy(az, yf - p_cur, yb, rx + p_cur)
            ring.append(Vector((x_p, y_p, z_p)))
        pk_rings.append(ring)
        pk_vs.append(v_uv)

    build_loft_mesh(
        f"{out_stem}_KangarooPocket", pk_rings, ZONE_POCKET, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=0.30, v_coords=pk_vs,
    )

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS CLOSED DOUBLE-WALLED DARK HOOD (Outer dark shell v=[0..0.86] ->
    #    clean single-color inner wall v=[0.88..1.00] with >=14 mm wall thickness & inner
    #    OutlineTaper=1.0 so outer/inner inverted hulls NEVER Z-fight on the pale inner wall!)
    # -------------------------------------------------------------------------
    yf_v, yb_v, _ = torso_hoodie_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.16)
    y_v_apex = abs(yf_v)
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_hood_base = 0.098 * s if not is_male else 0.110 * s
    hood_specs = [
        # Outer wall bottom contact lip (sits cleanly ABOVE dropped deltoid shoulders!)
        (0.00, z_v_apex - 0.014 * s, sh_z + (0.038 if not is_male else 0.052) * s, sh_z - 0.036 * s, rx_hood_base + (0.004 if not is_male else -0.006) * s, y_v_apex + 0.006 * s, y_b_sh + 0.016 * s, 0.004 * s),
        # Crisp flat bottom hem resting higher across upper back & shoulders!
        (0.08, z_v_apex - 0.016 * s, sh_z + (0.044 if not is_male else 0.056) * s, sh_z - 0.040 * s, rx_hood_base + (0.015 if not is_male else 0.008) * s, y_v_apex + 0.014 * s, y_b_sh + 0.034 * s, 0.006 * s),
        # Plush gathered hood volume carried HIGHER across the upper shoulders & nape!
        (0.24, z_v_apex - 0.007 * s, sh_z + (0.052 if not is_male else 0.060) * s, sh_z - 0.022 * s, rx_hood_base + 0.018 * s, y_v_apex + 0.018 * s, y_b_sh + 0.050 * s, 0.009 * s),
        (0.44, z_v_apex + 0.005 * s, neck_z + 0.014 * s, sh_z + 0.008 * s, rx_hood_base + 0.016 * s, y_v_apex + 0.018 * s, y_b_sh + 0.054 * s, 0.010 * s),
        (0.64, z_v_apex + 0.016 * s, neck_z + 0.038 * s, sh_z + 0.038 * s, rx_hood_base + 0.008 * s, y_v_apex + 0.014 * s, y_b_sh + 0.040 * s, 0.008 * s),
        (0.78, z_v_apex + 0.020 * s, neck_z + 0.054 * s, neck_z + 0.046 * s, 0.098 * s,              y_v_apex + 0.010 * s, y_b_sh + 0.024 * s, 0.005 * s),
        # Top rolled rim turning cleanly inward with generous >=14 mm wall thickness!
        (0.86, z_v_apex + 0.015 * s, neck_z + 0.056 * s, neck_z + 0.048 * s, 0.088 * s,              y_v_apex + 0.002 * s, y_b_sh + 0.012 * s, 0.002 * s),
        (0.90, z_v_apex + 0.006 * s, neck_z + 0.044 * s, neck_z + 0.038 * s, 0.076 * s,              y_v_apex - 0.006 * s, 0.076 * s,          0.000 * s),
        # Clean continuous single-color inner wall descending straight down onto the solid white shirt!
        (0.95, z_v_apex - 0.005 * s, sh_z + 0.030 * s, sh_z + 0.014 * s, 0.068 * s,                  y_v_apex - 0.010 * s, 0.066 * s,          0.000 * s),
        (1.00, z_v_apex - 0.016 * s, sh_z + 0.006 * s, sh_z - 0.008 * s, 0.060 * s,                  y_v_apex - 0.014 * s, 0.058 * s,          0.000 * s),
    ]
    hood_rings = []
    hood_vs = []
    for v_uv, z_f, z_s, z_b, rx_h, ry_f, ry_b, y_sh in hood_specs:
        is_inner = v_uv >= 0.89
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                w_v = cf ** 1.05
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
                rx_cur = rx_h
            else:
                cb = -cf
                if is_inner:
                    w_b = cb ** 1.1
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    rx_cur = rx_h
                    ry_cur = ry_b
                else:
                    w_b = _sstep(0.06, 0.56, cb)
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    corner_full = math.sin(min(1.0, cb * 1.45) * math.pi) * (1.0 - _sstep(0.70, 0.86, v_uv))
                    rx_cur = rx_h + 0.014 * s * corner_full
                    ry_cur = ry_b * (0.86 + 0.14 * w_b)
            fold = 0.0 if is_inner else (0.0038 * s * math.cos(6.0 * az) * max(0.0, -cf) * math.sin(min(1.0, v_uv / 0.86) * math.pi))
            ring.append(Vector((math.sin(az) * (rx_cur + fold), -math.cos(az) * (ry_cur + fold) + y_sh, z_cur)))
        hood_rings.append(ring)
        hood_vs.append(v_uv)

    hood_obj = build_loft_mesh(
        f"{out_stem}_HoodOuter", hood_rings, ZONE_HOOD_OUT, outfit_col, mat,
        bone_names, w_hood, closed_u=True, taper_val=0.0, v_coords=hood_vs,
    )
    # Disable inverted-hull extrusion strictly on the inner hood lining faces (`v_uv >= 0.88`)
    # so the dark outer-hull extrusion never pokes speckles onto the clean single-color inner wall!
    uv0_h = hood_obj.data.uv_layers.get("UVMap")
    uv1_h = hood_obj.data.uv_layers.get("OutlineTaper")
    if uv0_h is not None and uv1_h is not None:
        v_zone_min, v_zone_max = ZONE_HOOD_OUT[1]
        v_cut = v_zone_min + (v_zone_max - v_zone_min) * (0.008 + 0.984 * 0.875)
        for poly in hood_obj.data.polygons:
            if max(uv0_h.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_h.data[li].uv = (1.0, 0.0)  # taper=1.0 -> zero inner-wall outline extrusion!

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        cord_len = (0.068 if not is_male else 0.088) * s
        cord_r = (0.0052 if not is_male else 0.0072) * s
        z_start = z_v_apex + 0.022 * s
        spine = []
        rads = []
        for k in range(7):
            t = k / 6.0
            z_c = z_start - cord_len * t
            yf, yb, rx_s = torso_hoodie_bounds(z_c, extra_pad=0.002 * s, waist_fill=0.18)
            x_c = sgn * ((0.036 if not is_male else 0.040) * s + (0.030 if not is_male else 0.034) * s * t)
            az_c = math.asin(_clamp01(abs(x_c) / max(0.05, rx_s))) * sgn
            _, y_surf = body.eval_torso_xy(az_c, yf, yb, rx_s)
            y_c = y_surf - (0.0038 + 0.0020 * math.sin(t * math.pi)) * s
            spine.append(Vector((x_c, y_c, z_c)))
            rads.append(cord_r * (1.42 if (k == 5 and is_male) else (0.70 if k == 6 else 1.0)))
        build_tube_along_spine(
            f"{out_stem}_HoodCord_{tag}", spine, rads, ZONE_HOOD_CORD, outfit_col, mat,
            bone_names, w_chest_only, nu=10, flatten_y=0.68, taper_val=0.25,
        )

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (Waist -> Pelvis -> Crotch Saddle -> Both Legs!)
    # Eliminates separate intersecting leg/pelvis tubes & thigh-through-waistband stabbing!
    # -------------------------------------------------------------------------
    # Waist/Pelvis rings (`n_pw = 24`, M = 12/side) from crotch level UP to tucked waistband top!
    # Combined with K = 11 crotch-saddle interior points, each leg loop has 12 + 11 + 1 = 24 verts
    # matching the 24-vert leg rings 1-to-1 with EXACT `Δu_pelvis == Δu_leg == 1/24` across the outer hip!
    z_crotch = p_th_l.z - 0.088 * s
    z_waist_top = z_hem + 0.032 * s
    # Compute the exact outer-X of the top thigh ring just below `z_crotch` so the hip-to-thigh
    # outer silhouette forms ONE smooth continuous curve with ZERO sharp inward corner!
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.014 if not is_male else 0.008) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)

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
        # Smoothly blend pelvis outer `rx` to meet `x_outer_top_leg` tangentially at `z_crotch`,
        # curving gently inward by only ~5-7 mm up to `z_hem` (eliminating the sharp hip angle!).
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

    # Central curved crotch-saddle bridge (`K = 11` interior points connecting Front `iu=12` -> Back `iu=0`)
    # Splits 24-vert pelvis bottom ring into TWO exact 24-vert leg loops (`12 + 11 + 1 = 24`)!
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        # Gentle soft anatomical crotch saddle dip (~1.6 cm underneath center)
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
                    Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_l,
                            bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h, z_b))
                    for iu in range(22)
                ])
            _ns_u0, _ns_u1 = ZONE_NECK_SKIN[0]
            _ns_v0, _ns_v1 = ZONE_NECK_SKIN[1]
            _bare_leg_zone = (
                (_ns_u0 + 0.25 * (_ns_u1 - _ns_u0), _ns_u1 - 0.25 * (_ns_u1 - _ns_u0)),
                (_ns_v0 + 0.10 * (_ns_v1 - _ns_v0), _ns_v0 + 0.50 * (_ns_v1 - _ns_v0)),
            )
            build_loft_mesh(
                f"{out_stem}_BareLeg_{side}", bare_rings, _bare_leg_zone, outfit_col, mat,
                bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 2. MANEKINA SOFT-DRAPED SHORTS LEGS (welded seamlessly to crotch loop at v=1.0!)
            # Physically realistic drape: front cloth hugs close to the front thigh skin (ef ~ 5-8 mm,
            # zero stiff air tent in front!) while relaxed athletic slack drapes behind & outward,
            # with dense ~1.6 cm rings across the upper-front hip bend for a buttery smooth walk arc!
            p_hem = p_th.lerp(p_kn, 0.64)
            short_levels = [
                (p_hem.z,                    0.011 * s, 0.022 * s, 0.0075 * s, 0.030 * s, 0.000, 0.85, 0.7),
                (p_hem.z + 0.020 * s,        0.010 * s, 0.020 * s, 0.0070 * s, 0.028 * s, 0.095, 0.70, 0.4),
                (p_th.lerp(p_kn, 0.54).z,    0.008 * s, 0.018 * s, 0.0068 * s, 0.025 * s, 0.280, 0.52, 0.2),
                (p_th.lerp(p_kn, 0.44).z,    0.006 * s, 0.016 * s, 0.0064 * s, 0.022 * s, 0.480, 0.35, 0.1),
                (z_crotch - 0.056 * s,       0.004 * s, 0.014 * s, 0.0060 * s, 0.019 * s, 0.680, 0.18, 0.0),
                (z_crotch - 0.036 * s,       0.003 * s, 0.013 * s, 0.0058 * s, 0.017 * s, 0.800, 0.10, 0.0),
                (z_crotch - 0.018 * s,       0.002 * s, 0.012 * s, 0.0056 * s, 0.015 * s, 0.910, 0.04, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24  # Exact 1-to-1 match with 24-vert welded crotch loop!
            for z_l, x_sh, ex, ef, eb, v_uv, d_wave, z_wave in short_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0030 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 9.0) + 0.38 * math.sin(8.0 * a))
                    dz = 0.0038 * s * z_wave * math.sin(4.0 * a + 0.6)
                    dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # MANEKIN BAGGY POOLED JOGGER LEGS (welded seamlessly to crotch loop at v=1.0!)
            # Trim front thigh & knee ease (ef ~ 5-10 mm) so advancing legs stay sleek in front
            # with zero protruding front shelf, while keeping lush baggy slack on the back & pooled lower shin!
            jog_levels = [
                (p_ft.z - 0.014 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.008 * s, 0.011 * s, 0.010 * s, 0.010 * s, 0.012, 0.0, 0.0),
                (p_ft.z + 0.028 * s, 0.015 * s, 0.014 * s, 0.014 * s, 0.032, 0.0, 0.0),
                (p_ft.z + 0.068 * s, 0.016 * s, 0.015 * s, 0.015 * s, 0.075, 0.0, 0.0),
                (p_ft.z + 0.084 * s, 0.032 * s, 0.024 * s, 0.032 * s, 0.095, 0.9, 0.8),
                (p_ft.z + 0.122 * s, 0.042 * s, 0.030 * s, 0.042 * s, 0.145, 1.0, 1.0),
                (p_ft.z + 0.168 * s, 0.030 * s, 0.020 * s, 0.032 * s, 0.195, 0.7, 0.6),
                (p_ft.z + 0.218 * s, 0.030 * s, 0.018 * s, 0.032 * s, 0.255, 0.8, 0.5),
                (p_kn.lerp(p_ft, 0.42).z, 0.022 * s, 0.012 * s, 0.024 * s, 0.340, 0.4, 0.2),
                (p_kn.z - 0.032 * s, 0.020 * s, 0.010 * s, 0.022 * s, 0.435, 0.45, 0.25),
                (p_kn.z + 0.004 * s, 0.022 * s, 0.011 * s, 0.024 * s, 0.485, 0.50, 0.2),
                (p_kn.z + 0.046 * s, 0.018 * s, 0.009 * s, 0.022 * s, 0.540, 0.35, 0.1),
                (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.007 * s, 0.020 * s, 0.660, 0.25, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.010 * s, 0.0055 * s, 0.017 * s, 0.800, 0.15, 0.0),
                (z_crotch - 0.056 * s,    0.008 * s, 0.0052 * s, 0.015 * s, 0.885, 0.06, 0.0),
                (z_crotch - 0.036 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.930, 0.03, 0.0),
                (z_crotch - 0.018 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24  # Exact 1-to-1 match with 24-vert welded crotch loop!
            for z_l, ex, ef, eb, v_uv, d_wave, z_wave in jog_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0038 * s * d_wave * (
                        0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.5 if sgn > 0 else -0.5))
                        + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                    )
                    dz = 0.0040 * s * z_wave * math.sin(4.0 * a + 0.6)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Smooth C1-continuous Hips -> Thigh transition starting gently just inside the hoodie hem
        # (`z_hem + 0.014*s`, where pelvis tucks inward) down into the mid-thigh (`z_crotch - 0.125*s`)
        # across dense ~1.8 cm rings so the front thigh emerges along ONE smooth curve with zero notch!
        z_hip_hi = z_hem + 0.014 * s
        z_hip_lo = z_crotch - 0.125 * s
        # Apply the SAME smooth lateral factor near the crotch center on BOTH Pelvis and upper Leg
        # rings so there is zero bone-weight discontinuity right across the z_crotch weld ring!
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi:
                return {"Hips": 1.0}
            side_n = "Left" if co.x >= 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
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

    # 3D Sculpted Waist Drawstring Details:
    # Snap EVERY spine point directly onto the outer cloth surface of `bottoms_obj` (+2.2 mm normal
    # offset) and copy the EXACT interpolated bone weights from `bottoms_obj` (`DATA_TRANSFER`
    # `POLYINTERP_NEAREST`). Under LBS this guarantees mathematically that the knot, bow, and
    # hanging cords ALWAYS hug and touch the outer pants/shorts surface across ALL 36 animations —
    # NEVER floating off into thin air and NEVER piercing through the leg!
    z_waist_tie = z_hem - 0.009 * s
    yf_w, _, _ = body.torso_draped(z_waist_tie, ease_x=0.008 * s, ease_front=0.008 * s, ease_back=0.010 * s, waist_fill=0.04)
    y_waist_front = yf_w

    bpy.context.view_layer.update()

    def snap_pts_to_bottoms(pts: list[Vector], offset: float) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = bottoms_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > 0.0:
                    n_out = Vector((0.0, -1.0, 0.0))
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

    def transfer_weights_from_bottoms(obj: bpy.types.Object) -> None:
        obj.vertex_groups.clear()
        for bn in bone_names:
            obj.vertex_groups.new(name=bn)
        mod = obj.modifiers.new(name="CopyBottomsWeights", type="DATA_TRANSFER")
        mod.object = bottoms_obj
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    if not is_male:
        knot_spine = snap_pts_to_bottoms([
            Vector((-0.008 * s, y_waist_front - 0.005 * s, z_waist_tie)),
            Vector((0.000,      y_waist_front - 0.008 * s, z_waist_tie)),
            Vector((0.008 * s,  y_waist_front - 0.005 * s, z_waist_tie)),
        ], offset=0.0032 * s)
        o_knot = build_tube_along_spine(
            f"{out_stem}_BowKnot", knot_spine, [0.0055 * s, 0.0072 * s, 0.0055 * s],
            ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.65, taper_val=0.25,
        )
        transfer_weights_from_bottoms(o_knot)
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            loop_pts = snap_pts_to_bottoms([
                Vector((0.0,             y_waist_front - 0.005 * s, z_waist_tie + 0.002 * s)),
                Vector((sgn * 0.020 * s, y_waist_front - 0.005 * s, z_waist_tie + 0.012 * s)),
                Vector((sgn * 0.034 * s, y_waist_front - 0.005 * s, z_waist_tie + 0.001 * s)),
                Vector((sgn * 0.022 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.009 * s)),
                Vector((0.0,             y_waist_front - 0.005 * s, z_waist_tie - 0.002 * s)),
            ], offset=0.0028 * s)
            o_loop = build_tube_along_spine(
                f"{out_stem}_BowLoop_{tag}", loop_pts, [0.0042 * s, 0.0055 * s, 0.0058 * s, 0.0052 * s, 0.0042 * s],
                ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.48, taper_val=0.25,
            )
            transfer_weights_from_bottoms(o_loop)
            tail_pts = snap_pts_to_bottoms([
                Vector((sgn * 0.004 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.001 * s)),
                Vector((sgn * 0.008 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.012 * s)),
                Vector((sgn * 0.012 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.024 * s)),
                Vector((sgn * 0.015 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.036 * s)),
            ], offset=0.0024 * s)
            o_tail = build_tube_along_spine(
                f"{out_stem}_BowTail_{tag}", tail_pts, [0.0045 * s, 0.0050 * s, 0.0050 * s, 0.0038 * s],
                ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.45, taper_val=0.25,
            )
            transfer_weights_from_bottoms(o_tail)
    else:
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            # Trim to crisp upper half (matching reference Manekin short drawstring tabs) so cords
            # stay cleanly on the upper pelvis above the crotch bend with zero zigzag distortion!
            cord_pts = snap_pts_to_bottoms([
                Vector((sgn * 0.014 * s, y_waist_front - 0.005 * s, z_waist_tie + 0.014 * s)),
                Vector((sgn * 0.015 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.004 * s)),
                Vector((sgn * 0.017 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.024 * s)),
                Vector((sgn * 0.019 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.044 * s)),
            ], offset=0.0026 * s)
            o_cord = build_tube_along_spine(
                f"{out_stem}_WaistCord_{tag}", cord_pts, [0.0060 * s, 0.0068 * s, 0.0070 * s, 0.0056 * s],
                ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.40, taper_val=0.25,
            )
            transfer_weights_from_bottoms(o_cord)

    # -------------------------------------------------------------------------
    # 8. Crew Socks (following anatomical calf curve!) & Sculpted Streetwear Sneakers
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
                    Vector((pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s, pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                    for iu in range(18)
                ])
            build_loft_mesh(
                f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
            )

        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.10),
            (0.028 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.28),
            (0.044 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.062 * s, 0.049 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.68),
            (0.082 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.86),
            (0.095 * s, 0.042 * s * k_sh, 0.054 * s * k_sh, 0.044 * s * k_sh, 1.00),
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
                    z_cur += 0.006 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.012 * s * ((cf - 0.50) / 0.50)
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
    }


def main() -> None:
    results = [
        build_evening_seabreeze_body("woman", "trail"),
        build_evening_seabreeze_body("man", "trail-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "trail", "built": results}))


if __name__ == "__main__":
    main()
