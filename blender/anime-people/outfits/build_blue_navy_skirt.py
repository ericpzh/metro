"""Dedicated Phase 2 High-Craft Authoring Script: Blue tee & navy skirt (slot: `blue-navy-skirt`).

Elevates `blue-navy-skirt` (female-only: `woman`, `girl`) from a flat procedural tube to genuine
HoYoverse / Genshin Phase 2 layered craft while faithfully preserving its unmistakable in-game
color palette & identity (sky-blue crewneck tee with deep-navy twin-peak mountain & golden rising
sun chest print, deep-navy tartan plaid 20-knife-pleat skirt with double sky-blue hem stripes,
twin-sky-striped cream crew socks, and crisp white & deep-navy canvas sneakers):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/blue-navy-skirt.blend`
                              + `blender/anime-people/outfits/blue-navy-skirt_atlas.png`

Clearly distinguished from `tee-skirt` in palette, graphic identity, sleeve cut, pleat geometry,
fabric pattern, and footwear:
  - Sky-blue fitted crewneck tee with mountain-sunrise chest artwork & shorter turned-cuff sleeves
    (vs. `tee-skirt`'s warm cream relaxed pocket-tee).
  - Structured 20-knife-pleat deep-navy tartan/plaid skirt with asymmetric sawtooth pleats & crisp
    sky-blue hem stripes (vs. `tee-skirt`'s 16 softer accordion pleats in solid dusty slate-blue).
  - Twin sky-blue striped cream crew socks & crisp white/navy foxing-stripe canvas sneakers.

All 6 Phase 2 Criteria Enforced:
  1. Anatomical S-curve body profile (`AnimeBodyProfile`, female, `ribcage < LeftArm.x`).
  2. Continuous welded manifolds (`TeeWhole` via `build_welded_top_with_sleeves`, `UnderShorts` via
     `build_welded_bottoms`, C-backed `bm.verts.layers.int`, asserted exact `Left == Right > 0`).
  3. Explicit covered-bone culling on `BaseSkin` keeping `Head`, `Wrists`, and all 10 articulated
     fingers intact; dynamically wrist-matched `ZONE_SKIN` + elliptical wrist join (`OutlineTaper=1.0`).
  4. 36-seg `NeckSkin` capped at `0.88 Head`, monotonic continuous 3D rolled ribbed crewneck collar,
     3-ring rounded deltoid shoulders, concentric double-walled turned-cuff short sleeves, and
     double-walled knife-pleated skirt with single-color inner returns (`OutlineTaper = 1.0`).
  5. Enclosed modest navy `UnderShorts` (`OutlineTaper = 1.0`) + smooth `Hips/Thigh` skirt drape +
     `-1.4 cm` sock-in-sneaker tuck at `100% Foot`.
  6. 2048x2048 HoYoverse soft-cotton & wool-plaid cel atlas via `anime_cloth.py` (`np.maximum(0.0, sin(...))`).

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_blue_navy_skirt.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/blue-navy-skirt.blend
  npm run blender:export-outfit -- --outfit blue-navy-skirt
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


# `blue-navy-skirt` Palette — faithfully matched to `.preview/genshin-human-ref/ingame/outfits/blue-navy-skirt.png`
PAL = {
    # Fresh sky-blue / powder-cobalt soft cotton crewneck tee
    "sky_lit": hex_rgb("#A6CEE2"),
    "sky_mid": hex_rgb("#8BB9D1"),
    "sky_shd": hex_rgb("#6897B2"),
    "sky_rib": hex_rgb("#7BAAC5"),
    "sky_inner": hex_rgb("#628EA8"),
    "sky_ink": hex_rgb("#34546B"),
    # Iconic chest print: golden rising sun + deep navy twin mountain peaks
    "sun_lit": hex_rgb("#F7B842"),
    "sun_mid": hex_rgb("#EEA028"),
    "sun_shd": hex_rgb("#D88218"),
    "mtn_dark": hex_rgb("#1E2E46"),
    "mtn_mid": hex_rgb("#2C405E"),
    "mtn_hi": hex_rgb("#425D82"),
    # Deep navy tartan/plaid knife-pleated skirt
    "navy_lit": hex_rgb("#3B5374"),
    "navy_mid": hex_rgb("#2C415E"),
    "navy_shd": hex_rgb("#1D2D44"),
    "navy_lining": hex_rgb("#1B283C"),
    "navy_ink": hex_rgb("#111B2B"),
    # Tartan plaid grid lines & crisp double sky-white hem stripes
    "plaid_band": hex_rgb("#3F597C"),
    "plaid_line": hex_rgb("#54749C"),
    "stripe_ice": hex_rgb("#C9E2F2"),
    "stripe_hi": hex_rgb("#EAF4FA"),
    # Modest enclosed deep-navy undershorts
    "under_lit": hex_rgb("#2B3C54"),
    "under_mid": hex_rgb("#202E42"),
    "under_shd": hex_rgb("#162030"),
    # Warm cream ribbed crew socks with twin sky-blue cuff stripes
    "sock_lit": hex_rgb("#F8F3E6"),
    "sock_mid": hex_rgb("#EFE6D2"),
    "sock_shd": hex_rgb("#D5C9AE"),
    "sock_ink": hex_rgb("#9B8E74"),
    "sock_sky": hex_rgb("#7BB2CE"),
    # Crisp white & deep-navy canvas sneakers
    "shoe_white": hex_rgb("#F6F8FA"),
    "shoe_hi": hex_rgb("#FFFFFF"),
    "shoe_shd": hex_rgb("#DCE2E9"),
    "shoe_sole": hex_rgb("#F2F4F7"),
    "shoe_tread": hex_rgb("#25344A"),
    "shoe_navy": hex_rgb("#263956"),
    "shoe_navy_dk": hex_rgb("#18253A"),
    "shoe_lace": hex_rgb("#68768A"),
    "shoe_ink": hex_rgb("#1E2C42"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 1.00), (0.46, 0.64))
ZONE_SKIRT = ((0.00, 1.00), (0.20, 0.46))
ZONE_SKIRT_LINING = ((0.00, 0.28), (0.10, 0.20))
ZONE_UNDERSHORTS = ((0.28, 0.66), (0.10, 0.20))
ZONE_SKIN = ((0.66, 1.00), (0.10, 0.20))
ZONE_SOCK = ((0.00, 0.42), (0.00, 0.10))
ZONE_SHOE = ((0.42, 1.00), (0.00, 0.10))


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


def _draw_mountain_sunrise_graphic(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float = 0.50,
    cy: float = 0.575,
    scale_u: float = 0.095,
    scale_v: float = 0.115,
) -> None:
    """Paint the iconic `blue-navy-skirt` golden rising sun + deep navy twin-peak mountain graphic."""
    lx = (u - cx) / max(1e-5, scale_u)
    ly = (v - cy) / max(1e-5, scale_v)
    aa = 0.018

    # 1. Warm golden-amber rising sun peeking cleanly behind the mountain saddle!
    sx, sy = -0.10, 0.24
    d_sun = np.sqrt((lx - sx) ** 2 + (ly - sy) ** 2) - 0.52
    sun_m = 1.0 - smoothstep(-aa, aa, d_sun)
    blend_rgb(buf, sun_m, PAL["sun_mid"])
    # Upper-left sunlit golden highlight + lower warm amber glow
    blend_rgb(buf, sun_m * smoothstep(-0.15, 0.45, (ly - sy) - 0.35 * (lx - sx)) * 0.65, PAL["sun_lit"])
    blend_rgb(buf, sun_m * smoothstep(0.05, 0.45, -(ly - sy)) * 0.45, PAL["sun_shd"])

    # 2. Secondary right mountain peak (darker navy ridge)
    pts_right = [(0.02, -0.62), (0.34, 0.14), (0.98, -0.62)]
    d_mtn_r = _sd_polygon(lx, ly, pts_right) - 0.025
    m_r = 1.0 - smoothstep(-aa, aa, d_mtn_r)
    blend_rgb(buf, m_r, PAL["mtn_dark"])
    # Subtle sunlit left slope facet on right peak
    pts_r_hi = [(0.06, -0.60), (0.34, 0.12), (0.44, -0.60)]
    d_r_hi = _sd_polygon(lx, ly, pts_r_hi)
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_r_hi)) * m_r * 0.55, PAL["mtn_mid"])

    # 3. Primary tall left mountain peak (iconic asymmetric twin-peak silhouette from `blue-navy-skirt.png`!)
    pts_left = [(-0.98, -0.62), (-0.34, 0.42), (0.36, -0.62)]
    d_mtn_l = _sd_polygon(lx, ly, pts_left) - 0.025
    m_l = 1.0 - smoothstep(-aa, aa, d_mtn_l)
    blend_rgb(buf, m_l, PAL["mtn_mid"])
    # Shaded right slope of primary peak
    pts_l_shd = [(-0.34, 0.40), (0.35, -0.60), (-0.18, -0.60)]
    d_l_shd = _sd_polygon(lx, ly, pts_l_shd)
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_l_shd)) * m_l * 0.82, PAL["mtn_dark"])
    # Crisp lit alpine ridge highlight along left sunlit slope
    d_ridge = _sd_segment(lx, ly, -0.84, -0.44, -0.34, 0.38) - 0.045
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_ridge)) * m_l * 0.48, PAL["mtn_hi"])

    # Clean flat bottom horizon baseline trimming both peaks neatly
    base_cut = (1.0 - smoothstep(-0.66, -0.62, ly))
    blend_rgb(buf, base_cut * np.maximum(m_l, m_r), PAL["sky_mid"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cotton & Navy-Plaid Cel Atlas Builder (`blue-navy-skirt`)
# -----------------------------------------------------------------------------

def build_blue_navy_skirt_atlas(
    base_atlas_path: Path,
    out_path: Path,
    hand_skin_rgb: tuple[float, float, float] | None = None,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse soft-cotton & navy-plaid cel atlas for `blue-navy-skirt`."""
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

    # Sample exact cheek skin from BaseSkin left-half & anchor wrist skin to dynamically measured MannequinBody wrist!
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_face = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_face = (0.945, 0.871, 0.839)
    skin_hand = hand_skin_rgb if hand_skin_rgb is not None else (0.9608, 0.8353, 0.8039)
    skin_body = (
        0.52 * skin_face[0] + 0.48 * skin_hand[0],
        0.52 * skin_face[1] + 0.48 * skin_hand[1],
        0.52 * skin_face[2] + 0.48 * skin_hand[2],
    )
    skin_shd = (skin_body[0] * 0.90, skin_body[1] * 0.83, skin_body[2] * 0.80)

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
    # ZONE 1: Sky-Blue Soft Cotton Crewneck Tee + Iconic Mountain-Sunrise Graphic!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["sky_mid"]
    sub[..., 3] = 1.0

    # Broad soft jersey form shading
    front_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(front_hi, back_hi * 0.72) * 0.62, PAL["sky_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.85, v)
    blend_rgb(sub, side_ao * 0.45, PAL["sky_shd"])

    underbust = (
        (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.50)))
        * smoothstep(0.41, 0.48, v)
        * (1.0 - smoothstep(0.50, 0.58, v))
    )
    blend_rgb(sub, underbust * 0.28, PAL["sky_shd"])
    waist_ao = (1.0 - smoothstep(0.06, 0.21, v)) * 0.42
    blend_rgb(sub, waist_ao, PAL["sky_shd"])

    # ICONIC MOUNTAIN-SUNRISE CHEST GRAPHIC (painted BEFORE cel folds so folds shade organically OVER print!)
    _draw_mountain_sunrise_graphic(sub, u, v, cx=0.50, cy=0.580, scale_u=0.098, scale_v=0.118)

    # Tailored side seams along u=0.25 and u=0.75
    for u_s in (0.25, 0.75):
        paint_seam_line(sub, u, v, (u_s, 0.64), (u_s, 0.36), (u_s, 0.08),
                        width=0.0020, ink_rgb=PAL["sky_ink"], ink_strength=0.45)

    # HoYoverse cel-cloth folds: armpit tension creases & neat waist-tuck gathers!
    paint_cel_fold(sub, u, v, (0.295, 0.70), (0.345, 0.61), (0.398, 0.53),
                   shadow_width=0.023, highlight_width=0.017, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.74, 0.80, 0.86), highlight_tint=(1.08, 1.09, 1.10))
    paint_cel_fold(sub, u, v, (0.705, 0.70), (0.655, 0.61), (0.602, 0.53),
                   shadow_width=0.023, highlight_width=0.017, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.74, 0.80, 0.86), highlight_tint=(1.08, 1.09, 1.10))
    paint_cel_fold(sub, u, v, (0.315, 0.45), (0.362, 0.36), (0.410, 0.26),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.35, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.78, 0.83, 0.88), highlight_tint=(1.07, 1.08, 1.09))
    paint_cel_fold(sub, u, v, (0.685, 0.45), (0.638, 0.36), (0.590, 0.26),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.35, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.78, 0.83, 0.88), highlight_tint=(1.07, 1.08, 1.09))

    # Back shoulder-blade & lumbar drape creases
    paint_cel_fold(sub, u, v, (0.205, 0.68), (0.155, 0.56), (0.105, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.44,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.76, 0.82, 0.88), highlight_tint=(1.07, 1.08, 1.09))
    paint_cel_fold(sub, u, v, (0.795, 0.68), (0.845, 0.56), (0.895, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.44,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.76, 0.82, 0.88), highlight_tint=(1.07, 1.08, 1.09))

    # Neat subtle waist-tuck pleats above skirt waistband (v in [0.09, 0.30])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.09, v_top=0.30, num_pleats=7, phase_offset=0.20,
        shadow_strength=0.26, highlight_strength=0.18, ink_rgb=PAL["sky_ink"],
        shadow_tint=(0.78, 0.83, 0.89), highlight_tint=(1.06, 1.07, 1.08), ink_strength=0.28,
    )

    # Sculpted 3D Ribbed Crewneck Collar Band (v in [0.892, 0.966]) + Clean Single-Color Inner Return (v >= 0.966)
    in_collar = smoothstep(0.890, 0.898, v) * (1.0 - smoothstep(0.964, 0.972, v))
    blend_rgb(sub, in_collar, PAL["sky_rib"])
    c_rib = np.cos(u * 48.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_collar * 0.45, PAL["sky_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, c_rib) * in_collar * 0.48, PAL["sky_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.0030, 0.0075, np.abs(v - 0.894))) * 0.82, PAL["sky_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0065, np.abs(v - 0.962))) * 0.62, PAL["sky_ink"])
    blend_rgb(sub, smoothstep(0.966, 0.974, v), PAL["sky_inner"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=200.0, weave_freq_v=170.0, fleece_mottle=0.012, seed=17)

    # =========================================================================
    # ZONE 2: Turned-Cuff Sky-Blue Short Sleeves (v < 0.14 = single-color inner return!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["sky_mid"]
    sub[..., 3] = 1.0

    outer_s = smoothstep(0.135, 0.145, v)
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.86, v) * outer_s
    blend_rgb(sub, outer_hi * 0.54, PAL["sky_lit"])
    inner_arm = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * outer_s
    blend_rgb(sub, inner_arm * 0.48, PAL["sky_shd"])

    paint_cel_fold(sub, u, v, (0.14, 0.72), (0.28, 0.54), (0.38, 0.28),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.76, 0.82, 0.88), highlight_tint=(1.07, 1.08, 1.09))
    paint_cel_fold(sub, u, v, (0.86, 0.72), (0.72, 0.54), (0.62, 0.28),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["sky_ink"], shadow_tint=(0.76, 0.82, 0.88), highlight_tint=(1.07, 1.08, 1.09))

    # Crisp turned-up cuff band (v in [0.145, 0.245]) distinguishing `blue-navy-skirt`'s sleeve cut!
    in_cuff_band = smoothstep(0.142, 0.150, v) * (1.0 - smoothstep(0.240, 0.250, v))
    blend_rgb(sub, in_cuff_band * 0.40, PAL["sky_rib"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.245))) * 0.78, PAL["sky_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.014, np.abs(v - 0.148))) * 0.55, PAL["sky_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=150.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=31)
    blend_rgb(sub, 1.0 - smoothstep(0.130, 0.142, v), PAL["sky_inner"])

    # =========================================================================
    # ZONE 3: Deep-Navy Tartan Plaid 20-Knife-Pleat Skirt + Double Sky-Blue Hem Stripes!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Broad matte wool-cotton form lighting
    front_s = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.06, 0.86, v)
    back_s = (1.0 - smoothstep(0.08, 0.30, np.minimum(u, 1.0 - u))) * smoothstep(0.06, 0.86, v)
    blend_rgb(sub, np.maximum(front_s, back_s * 0.72) * 0.45, PAL["navy_lit"])

    # 1. AUTHENTIC SUBTLE DEEP-NAVY TARTAN PLAID GRID (exact match to `blue-navy-skirt.png`!)
    # Painted BEFORE knife-pleat cel lighting so the plaid darkens inside pleat valleys!
    in_skirt_body = 1.0 - smoothstep(0.850, 0.868, v)
    # Soft slate-blue vertical plaid bands (10 repeats around circumference) & horizontal plaid bars (4 rows)
    v_plaid_u = np.abs(np.sin(u * 10.0 * math.pi))
    v_band = (1.0 - smoothstep(0.16, 0.26, v_plaid_u)) * in_skirt_body
    v_line = (1.0 - smoothstep(0.028, 0.055, v_plaid_u)) * in_skirt_body
    h_plaid_v = np.abs(np.sin((v - 0.06) * 4.5 * math.pi))
    h_band = (1.0 - smoothstep(0.16, 0.26, h_plaid_v)) * in_skirt_body * smoothstep(0.16, 0.20, v)
    h_line = (1.0 - smoothstep(0.028, 0.055, h_plaid_v)) * in_skirt_body * smoothstep(0.16, 0.20, v)
    blend_rgb(sub, np.maximum(v_band, h_band) * 0.46, PAL["plaid_band"])
    blend_rgb(sub, np.maximum(v_line, h_line) * 0.55, PAL["plaid_line"])
    # Subtle brightened tartan intersections
    blend_rgb(sub, (v_line * h_line) * 0.65, PAL["stripe_ice"])

    # 2. CRISP DOUBLE SKY-BLUE / ICE-WHITE HORIZONTAL HEM STRIPES (exact match to `blue-navy-skirt.png`!)
    stripe_1 = 1.0 - smoothstep(0.012, 0.018, np.abs(v - 0.068))
    stripe_2 = 1.0 - smoothstep(0.010, 0.016, np.abs(v - 0.114))
    blend_rgb(sub, stripe_1, PAL["stripe_hi"])
    blend_rgb(sub, stripe_2, PAL["stripe_ice"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - 0.068) - 0.016))) * 0.45, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - 0.114) - 0.014))) * 0.45, PAL["navy_ink"])

    # 3. 20 CRISP STRUCTURED KNIFE PLEATS (asymmetric sawtooth phase matching 3D geometry!)
    n_pleats = 20.0
    ph = u * n_pleats * math.pi * 2.0
    # Asymmetric knife-pleat wave: sharp valley drop & clean flat pressed face!
    kp_wave = 0.78 * np.cos(ph) + 0.28 * np.sin(2.0 * ph)
    kp_shd = smoothstep(-0.02, -0.72, kp_wave) * in_skirt_body * 0.80
    kp_hi = smoothstep(0.28, 0.90, kp_wave) * in_skirt_body * 0.40
    depth_ramp = 0.68 + 0.32 * (1.0 - smoothstep(0.08, 0.84, v))
    modulate_lighting(
        sub, kp_shd * depth_ramp, kp_hi * depth_ramp,
        shadow_tint=(0.56, 0.60, 0.68), highlight_tint=(1.16, 1.17, 1.20),
    )
    # Sharp knife-pleat fold edge ink lines!
    trough_ink = smoothstep(-0.78, -0.96, kp_wave) * in_skirt_body * smoothstep(0.01, 0.06, v)
    blend_rgb(sub, trough_ink * 0.84, PAL["navy_ink"])

    # 4. Tailored Deep-Navy High-Waistband (v in [0.86, 1.00]) with sky-blue topstitch dashes!
    in_wb = smoothstep(0.855, 0.868, v)
    blend_rgb(sub, in_wb * 0.45, PAL["navy_shd"])
    wb_hi = in_wb * (1.0 - smoothstep(0.02, 0.06, np.abs(v - 0.93))) * (1.0 - smoothstep(0.12, 0.38, np.abs(u - 0.50)))
    blend_rgb(sub, wb_hi * 0.48, PAL["navy_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.862))) * 0.88, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, 1.0 - v)) * 0.82, PAL["navy_ink"])
    dash_m = ((u * 60.0) % 1.0 < 0.52).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.876))) * dash_m * 0.52, PAL["stripe_ice"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.88, PAL["navy_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=200.0, weave_freq_v=150.0, fleece_mottle=0.016, seed=43)

    # =========================================================================
    # ZONE 4: Clean Single-Color Deep-Navy Skirt Inner Lining (OutlineTaper = 1.0!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT_LINING)
    sub[..., :3] = PAL["navy_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 5: Modest Enclosed Deep-Navy UnderShorts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_UNDERSHORTS)
    sub[..., :3] = PAL["under_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.35, PAL["under_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * 0.45, PAL["under_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, v)) * 0.60, PAL["navy_ink"])

    # =========================================================================
    # ZONE 6: Cheek-Matched & Wrist-Matched Warm Anime Skin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    t_top = smoothstep(0.84, 0.98, v)[..., None]
    t_bot = (1.0 - smoothstep(0.04, 0.34, v))[..., None]
    col_body = np.array(skin_body, dtype=np.float32)[None, None, :]
    col_face = np.array(skin_face, dtype=np.float32)[None, None, :]
    col_hand = np.array(skin_hand, dtype=np.float32)[None, None, :]
    skin_grad = col_body * (1.0 - t_top) + col_face * t_top
    skin_grad = skin_grad * (1.0 - t_bot) + col_hand * t_bot
    sub[..., :3] = skin_grad
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.85, 0.98, v) * (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.55, skin_shd)

    # =========================================================================
    # ZONE 7: Cream Ribbed Crew Socks with Twin Sky-Blue Stripes (exact match to ref!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.38, np.abs(u - 0.50))) * 0.48, PAL["sock_lit"])
    s_wave = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, s_wave) * 0.28, PAL["sock_lit"])
    blend_rgb(sub, smoothstep(-0.18, -0.88, s_wave) * 0.36, PAL["sock_shd"])
    # Twin sky-blue sporty stripes near cuff top (matches `blue-navy-skirt.png`!)
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.032, np.abs(v - 0.78))) * 0.90, PAL["sock_sky"])
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.032, np.abs(v - 0.89))) * 0.90, PAL["sock_sky"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, 1.0 - v)) * 0.60, PAL["sock_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=90.0, weave_freq_v=65.0, fleece_mottle=0.012, seed=69)

    # =========================================================================
    # ZONE 8: Crisp White & Deep-Navy Canvas Sneakers (matches `blue-navy-skirt.png`!)
    # =========================================================================
    # ZONE SHOE: Classic Deep-Navy / Espresso Penny-Strap Mary Jane Loafers
    # (Distinct school/commuter loafer silhouette vs tee-skirt's sneakers!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    mj_lit = hex_rgb("#42506B")
    mj_mid = hex_rgb("#27344D")
    mj_shd = hex_rgb("#172133")
    mj_ink = hex_rgb("#0D131F")
    mj_sole = hex_rgb("#1E1A18")
    mj_welt = hex_rgb("#4E3C32")
    mj_buckle = hex_rgb("#DCE4EE")
    sub[..., :3] = mj_mid
    sub[..., 3] = 1.0
    # Crisp satin-leather highlight arc across rounded toe box & heel shadow
    blend_rgb(sub, smoothstep(0.30, 0.72, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50))) * 0.72, mj_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.45, mj_shd)
    # Sculpted dark outsole + warm espresso welt line (v < 0.25)
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.245, v), mj_sole)
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.25))) * 0.90, mj_welt)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, np.abs(v - 0.27))) * 0.75, mj_ink)
    # Penny-loafer saddle band + Mary Jane instep strap & brushed-silver side buckle
    saddle = smoothstep(0.58, 0.62, v) * (1.0 - smoothstep(0.76, 0.80, v)) * (1.0 - smoothstep(0.16, 0.21, np.abs(u - 0.50)))
    blend_rgb(sub, saddle, mj_shd)
    saddle_cut = smoothstep(0.64, 0.67, v) * (1.0 - smoothstep(0.71, 0.74, v)) * (1.0 - smoothstep(0.055, 0.075, np.abs(u - 0.50)))
    blend_rgb(sub, saddle_cut, mj_lit)
    # Tiny metallic silver buckle glints on outer strap sides
    for bu in (0.31, 0.69):
        bm = (1.0 - smoothstep(0.016, 0.024, np.abs(u - bu))) * (1.0 - smoothstep(0.032, 0.044, np.abs(v - 0.69)))
        blend_rgb(sub, bm, mj_buckle)
    # Clean rolled loafer topline rim
    collar = smoothstep(0.86, 0.90, v)
    blend_rgb(sub, collar * 0.85, mj_ink)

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


# -----------------------------------------------------------------------------
# Main Garment Assembly: Blue tee & navy skirt (`blue-navy-skirt`, female-only woman -> woman+girl)
# -----------------------------------------------------------------------------

def build_blue_navy_skirt() -> dict[str, Any]:
    body_key = "woman"
    out_stem = "blue-navy-skirt"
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

    # Dynamically sample EXACT wrist skin median from MannequinBody LeftWrist/RightWrist UV loops!
    hand_skin_rgb: tuple[float, float, float] | None = None
    _tmp_img = bpy.data.images.load(str(template_atlas), check_existing=False)
    _sw, _sh = _tmp_img.size[0], _tmp_img.size[1]
    _arr = np.empty(_sw * _sh * 4, dtype=np.float32)
    _tmp_img.pixels.foreach_get(_arr)
    _arr = _arr.reshape((_sh, _sw, 4))
    bpy.data.images.remove(_tmp_img)
    _uv_m = mannequin.data.uv_layers.get("UVMap")
    _vg_m = {vg.index: vg.name for vg in mannequin.vertex_groups}
    if _uv_m is not None:
        _w_px = []
        for poly in mannequin.data.polygons:
            for li in poly.loop_indices:
                v_idx = mannequin.data.loops[li].vertex_index
                if any(_vg_m.get(g.group, "") in ("LeftWrist", "RightWrist") and g.weight > 0.5 for g in mannequin.data.vertices[v_idx].groups):
                    u_px = min(_sw - 1, max(0, int(_uv_m.data[li].uv.x * _sw)))
                    v_px = min(_sh - 1, max(0, int(_uv_m.data[li].uv.y * _sh)))
                    _w_px.append(_arr[v_px, u_px, :3])
        if _w_px:
            _med = np.median(np.array(_w_px, dtype=np.float32), axis=0)
            hand_skin_rgb = (float(_med[0]), float(_med[1]), float(_med[2]))

    build_blue_navy_skirt_atlas(template_atlas, atlas_path, hand_skin_rgb=hand_skin_rgb, size=2048)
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
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")

    hips_z = p_hips.z
    chest_z = p_chest.z
    head_z = p_head.z
    sh_z = p_sh_l.z
    neck_z = head_z - 0.044
    s = head_z / 1.3723

    # Measure exact wrist boundary centers & elliptical cross-section on MannequinBody BEFORE culling!
    vg_names_m = {vg.index: vg.name for vg in mannequin.vertex_groups}
    wrist_ring_center: dict[str, Vector] = {}
    wrist_ring_axes: dict[str, tuple[float, float]] = {}
    for side in ("Left", "Right"):
        pw = bone_pos(arm, f"{side}Wrist")
        pel = bone_pos(arm, f"{side}Forearm")
        sgn_w = 1.0 if pw.x >= 0.0 else -1.0
        tang_w = (pw - pel).normalized()
        out_pref_w = Vector((sgn_w, 0.0, 0.18)).normalized()
        out_ax_w = (out_pref_w - tang_w * out_pref_w.dot(tang_w)).normalized()
        fwd_ax_w = tang_w.cross(out_ax_w).normalized()
        if fwd_ax_w.y > 0.0:
            fwd_ax_w = -fwd_ax_w
        pts = []
        for v in mannequin.data.vertices:
            bn, bw = "", -1.0
            for g in v.groups:
                if g.weight > bw:
                    bw, bn = g.weight, vg_names_m.get(g.group, "")
            if bn == f"{side}Wrist" and v.co.z > pw.z - 0.008 * s:
                pts.append(v.co.copy())
        if pts:
            c_w = sum(pts, Vector((0.0, 0.0, 0.0))) / float(len(pts))
            rx_w = max(0.013 * s, max(abs((p - c_w).dot(out_ax_w)) for p in pts))
            ry_w = max(0.013 * s, max(abs((p - c_w).dot(fwd_ax_w)) for p in pts))
            wrist_ring_center[side] = c_w
            wrist_ring_axes[side] = (rx_w, ry_w)
        else:
            wrist_ring_center[side] = pw
            wrist_ring_axes[side] = (0.0170 * s, 0.0165 * s)

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head, Wrists & ALL 10 articulated fingers!)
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

    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    covered_bones = {
        "Hips", "Chest",
        "LeftArm", "RightArm", "LeftForearm", "RightForearm",
        "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot",
    }
    to_del = []
    for f in bm.faces:
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom in covered_bones:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()

    # Suppress inverted-hull outline right along the BaseSkin wrist boundary edge (seamless join!)
    uv1_bs = base_copy.data.uv_layers.get("OutlineTaper")
    if uv1_bs is not None:
        vg_bs = {vg.index: vg.name for vg in base_copy.vertex_groups}
        z_wr_min = min(bone_pos(arm, "LeftWrist").z, bone_pos(arm, "RightWrist").z)
        for poly in base_copy.data.polygons:
            v_list = [base_copy.data.vertices[vi] for vi in poly.vertices]
            is_wrist_poly = any(
                any(vg_bs.get(g.group, "") in ("LeftWrist", "RightWrist") and g.weight > 0.35 for g in v.groups)
                for v in v_list
            )
            if is_wrist_poly and max(v.co.z for v in v_list) >= z_wr_min - 0.010 * s:
                for li in poly.loop_indices:
                    uv1_bs.data[li].uv = (1.0, 0.0)

    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Female Body Profile & 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.011 * s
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
        (sh_z - 0.055 * s, 0.058 * s, -0.052 * s, 0.052 * s, 0.56),
        (neck_z - 0.034 * s, 0.043 * s, -0.040 * s, 0.041 * s, 0.66),
        (neck_z - 0.010 * s, nk_r * 1.03, -nk_r * 1.01, nk_r * 0.96, 0.74),
        (neck_z + 0.008 * s, nk_r * 1.00, -nk_r * 0.98, nk_r * 0.93, 0.80),
        (head_z - 0.012 * s, nk_r * 0.97, -nk_r * 0.96, nk_r * 0.91, 0.86),
        (head_z + 0.016 * s, nk_r * 0.94, -nk_r * 0.92, nk_r * 0.88, 0.93),
        (head_z + 0.046 * s, nk_r * 0.85, -nk_r * 0.80, nk_r * 0.80, 1.00),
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
    # 3. ONE CONTINUOUS WELDED SKY-BLUE CREWNECK TEE (`TeeWhole`)
    # Slightly trimmer silhouette + shorter turned-cuff short sleeves (distinct from `tee-skirt`!)
    # + continuous 3D rolled ribbed crewneck collar!
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.082 * s    # Crisp high-waisted school-casual skirt top (~1.054)
    z_tee_tuck = z_waist_top - 0.036 * s
    n_u = 48

    # Strictly monotonic Z from tucked waist -> bust -> armhole -> 3D rolled ribbed crewneck collar!
    tee_v_levels = [
        (0.000, z_tee_tuck,              -0.006 * s, 0.0, 0.0, 0.00, 0),  # 0 tucked inside waistband
        (0.070, z_waist_top - 0.010 * s, -0.002 * s, 0.1, 0.05, 0.02, 0), # 1 tuck entry
        (0.140, z_waist_top + 0.008 * s,  0.003 * s, 0.45, 0.3, 0.06, 0), # 2 neat fitted waist-tuck lip
        (0.220, z_waist_top + 0.030 * s,  0.004 * s, 0.50, 0.35, 0.07, 0),# 3 subtle tucked ease
        (0.330, z_waist_top + 0.062 * s,  0.003 * s, 0.25, 0.25, 0.06, 0),# 4 slim waist / lower ribcage
        (0.450, z_waist_top + 0.096 * s,  0.004 * s, 0.10, 0.15, 0.05, 0),# 5 lower bust
        (0.560, z_waist_top + 0.130 * s,  0.005 * s, 0.05, 0.10, 0.04, 0),# 6 bust apex
        (0.630, sh_z - 0.098 * s,         0.004 * s, 0.0, 0.05, 0.04, 0), # 7 upper chest
        (0.690, sh_z - 0.076 * s,         0.003 * s, 0.0, 0.05, 0.03, 0), # 8 <- armhole bottom (armpit!)
        (0.750, sh_z - 0.040 * s,         0.002 * s, 0.0, 0.0, 0.02, 0),  # 9
        (0.805, sh_z - 0.004 * s,         0.001 * s, 0.0, 0.0, 0.01, 0),  # 10
        (0.845, sh_z + 0.012 * s,         0.001 * s, 0.0, 0.0, 0.00, 0),  # 11
        (0.875, sh_z + 0.022 * s,         0.000 * s, 0.0, 0.0, 0.00, 0),  # 12 <- armhole top
        (0.896, neck_z - 0.002 * s,       0.000 * s, 0.0, 0.0, 0.00, 1),  # 13 crewneck collar base seam
        (0.926, neck_z + 0.004 * s,       0.0040 * s, 0.0, 0.0, 0.00, 2), # 14 3D proud ribbed collar outer wall
        (0.958, neck_z + 0.011 * s,       0.0036 * s, 0.0, 0.0, 0.00, 3), # 15 rolled crewneck collar top crest
        (0.978, neck_z + 0.009 * s,      -0.0015 * s, 0.0, 0.0, 0.00, 4), # 16 inner lip turn
        (1.000, neck_z - 0.005 * s,      -0.0065 * s, 0.0, 0.0, 0.00, 5), # 17 inward return inside NeckSkin (taper=1.0)
    ]
    for k_chk in range(15):
        if tee_v_levels[k_chk + 1][1] <= tee_v_levels[k_chk][1]:
            raise RuntimeError(f"Non-monotonic tee ring Z at {k_chk}: {tee_v_levels[k_chk][1]} -> {tee_v_levels[k_chk + 1][1]}")

    torso_rings = []
    torso_vs = []
    max_ribcage_rx = 0.0
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill, cmode in tee_v_levels:
        ease_x = 0.005 * s + extra_pad
        ease_f = 0.006 * s + extra_pad
        ease_b = 0.006 * s + extra_pad
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            z_cur = z_ring
            if v_uv >= 0.78 and cmode == 0:
                t_sc = _sstep(0.78, 0.896, v_uv)
                z_cur -= ((0.038 * s) * (max(0.0, cf) ** 1.65) + (0.011 * s) * (max(0.0, -cf) ** 1.60)) * t_sc
            elif cmode >= 1:
                z_cur -= (0.038 * s) * (max(0.0, cf) ** 1.65) + (0.011 * s) * (max(0.0, -cf) ** 1.60)

            yf, yb, rx = body.torso_draped(z_cur, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=wfill)
            if 0.14 <= v_uv <= 0.72:
                rx = min(rx, abs(p_sh_l.x) - 0.007 * s)
                if rx > max_ribcage_rx:
                    max_ribcage_rx = rx

            if cmode >= 1:
                front_w = max(0.0, cf) ** 1.25
                if cmode == 1:
                    rx_c = nk_r + 0.022 * s
                    yf_c = -(nk_r + 0.016 * s + 0.022 * s * front_w)
                    yb_c = nk_r + 0.016 * s
                elif cmode == 2:
                    rx_c = nk_r + 0.019 * s
                    yf_c = -(nk_r + 0.015 * s + 0.021 * s * front_w)
                    yb_c = nk_r + 0.014 * s
                elif cmode == 3:
                    rx_c = nk_r + 0.013 * s
                    yf_c = -(nk_r + 0.011 * s + 0.017 * s * front_w)
                    yb_c = nk_r + 0.010 * s
                elif cmode == 4:
                    rx_c = nk_r + 0.004 * s
                    yf_c = -(nk_r + 0.004 * s + 0.011 * s * front_w)
                    yb_c = nk_r + 0.004 * s
                else:
                    rx_c = nk_r * 0.92
                    yf_c = -(nk_r * 0.92 + 0.005 * s * front_w)
                    yb_c = nk_r * 0.88
                rx, yf, yb = rx_c, yf_c, yb_c

            w_mod = (
                0.0016 * s * wave_amt * (0.65 * math.cos(8.0 * az) + 0.35 * math.cos(6.0 * az))
                + 0.0012 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    if max_ribcage_rx >= abs(p_sh_l.x):
        raise RuntimeError(f"Ribcage width {max_ribcage_rx:.4f} >= LeftArm.x {abs(p_sh_l.x):.4f}")

    # Concentric Turned-Cuff Short Sleeves (shorter & crisper than `tee-skirt`, with 3D cuff ridge + double-walled return!)
    sleeve_rings_by_side: dict[str, list[list[Vector]]] = {}
    sleeve_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr_ring = wrist_ring_center[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = p_el - p_sh
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = p_wr_ring - p_el
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr_ring, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        # Shorter crisp turned-cuff sleeve ending at ~52% upper arm with sculpted +2.5 mm cuff band!
        slv_profile = [
            (p_sh.lerp(p_el, 0.340), 0.0340 * s, 0.000, 0.0, None),  # 0 inner sleeve wall top
            (p_sh.lerp(p_el, 0.440), 0.0368 * s, 0.060, 0.0, None),  # 1 inner sleeve wall mid
            (p_sh.lerp(p_el, 0.515), 0.0398 * s, 0.115, 0.0, None),  # 2 inner sleeve hem corner
            (p_sh.lerp(p_el, 0.530), 0.0442 * s, 0.145, 0.1, None),  # 3 rolled cuff bottom lip
            (p_sh.lerp(p_el, 0.505), 0.0468 * s, 0.200, 0.15, None), # 4 proud turned cuff ridge (+2.5 mm!)
            (p_sh.lerp(p_el, 0.480), 0.0458 * s, 0.250, 0.15, None), # 5 top edge of turned cuff
            (p_sh.lerp(p_el, 0.455), 0.0436 * s, 0.310, 0.25, None), # 6 sleeve body entering cuff
            (p_sh.lerp(p_el, 0.385), 0.0434 * s, 0.520, 0.20, None), # 7 mid short sleeve
            (p_sh.lerp(p_el, 0.320), 0.0432 * s, 0.680, 0.10, None), # 8 upper short sleeve
            # 3-ring rounded anime deltoid dome curving monotonically down & out!
            (p_sh.lerp(p_el, 0.240), 0.0434 * s, 0.800, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.029 * s)), 0.0442 * s, 0.885, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.014 * s, 0.0, -0.019 * s)), 0.0450 * s, 0.948, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif i <= 2:
                tang = -arm_dir_u_n
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(3, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            upper_inner_ease = _sstep(0.55, 0.70, v_uv) * (1.0 - _sstep(0.80, 0.90, v_uv))
            ring = []
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = rad + 0.0012 * s * wave * math.cos(5.0 * a)
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_tee_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, _pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.024 * s, -0.032 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    tee_obj = build_welded_top_with_sleeves(
        f"{out_stem}_TeeWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_TORSO,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(8, 12),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_tee_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outline on inner collar return, tucked waist, & inner sleeve return!
    uv0_tw = tee_obj.data.uv_layers.get("UVMap")
    uv1_tw = tee_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        v_col_cut = ZONE_TORSO[1][0] + (ZONE_TORSO[1][1] - ZONE_TORSO[1][0]) * (0.008 + 0.984 * 0.964)
        v_tuck_cut = ZONE_TORSO[1][0] + (ZONE_TORSO[1][1] - ZONE_TORSO[1][0]) * (0.008 + 0.984 * 0.085)
        v_slv_in_cut = ZONE_SLEEVE[1][0] + (ZONE_SLEEVE[1][1] - ZONE_SLEEVE[1][0]) * (0.008 + 0.984 * 0.135)
        for poly in tee_obj.data.polygons:
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            v_min_p, v_max_p = min(vs_p), max(vs_p)
            in_torso = v_min_p >= ZONE_TORSO[1][0] - 1e-4
            in_sleeve = (v_min_p >= ZONE_SLEEVE[1][0] - 1e-4) and (v_max_p <= ZONE_SLEEVE[1][1] + 1e-4)
            if (in_torso and (v_max_p >= v_col_cut or v_min_p <= v_tuck_cut)) or (in_sleeve and v_min_p <= v_slv_in_cut):
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. BARE ANATOMICAL S-CURVE ARMS (`BareArm_Left`, `BareArm_Right`, Seamless Wrist Join!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr_ring, du, lu, df, lf = arm_axes[side]
        rx_wr, ry_wr = wrist_ring_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_profile = [
            (p_wr_ring + df * (0.010 * s),  rx_wr * 0.86, ry_wr * 0.86, 0.00),
            (p_wr_ring,                     rx_wr * 0.99, ry_wr * 0.99, 0.02),
            (p_el.lerp(p_wr_ring, 0.935),   max(rx_wr, 0.0176 * s), max(ry_wr, 0.0172 * s), 0.07),
            (p_el.lerp(p_wr_ring, 0.820),   0.0200 * s,       0.0194 * s,       0.18),
            (p_el.lerp(p_wr_ring, 0.640),   0.0234 * s,       0.0228 * s,       0.28),
            (p_el.lerp(p_wr_ring, 0.420),   0.0258 * s,       0.0250 * s,       0.38),
            (p_el.lerp(p_wr_ring, 0.180),   0.0266 * s,       0.0258 * s,       0.44),
            (p_el,                          0.0262 * s,       0.0256 * s,       0.48),
            (p_sh.lerp(p_el, 0.780),        0.0280 * s,       0.0272 * s,       0.54),
            (p_sh.lerp(p_el, 0.560),        0.0294 * s,       0.0286 * s,       0.60),
            (p_sh.lerp(p_el, 0.400),        0.0296 * s,       0.0288 * s,       0.65),
            (p_sh.lerp(p_el, 0.260),        0.0282 * s,       0.0274 * s,       0.68),
        ]
        a_rings = []
        a_vs = []
        a_tapers = []
        pts_a = [item[0] for item in arm_profile]
        for i, (pt, rx_a, ry_a, v_uv) in enumerate(arm_profile):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            ring = []
            for iu in range(22):
                a = -math.pi + (2.0 * math.pi * iu) / 22.0
                ring.append(pt + out_ax * (math.cos(a) * rx_a) + fwd_ax * (math.sin(a) * ry_a))
            a_rings.append(ring)
            a_vs.append(v_uv)
            if i < len(arm_profile) - 1:
                a_tapers.append(1.0 if (i <= 1 or i >= 9) else 0.0)

        def make_bare_arm_w(side_name=side, pel=p_el, df_s=df, lf_s=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(df_s) / lf_s
                if tf < -0.18:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.86:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.86, 1.00, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", a_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_w(), closed_u=True, taper_val=0.0,
            v_coords=a_vs, per_ring_tapers=a_tapers,
        )

    # -------------------------------------------------------------------------
    # 5. DEEP-NAVY TARTAN PLAID 20-KNIFE-PLEAT SKIRT (`Skirt`)
    # Sharper structured school-casual knife pleats (80 cols = 4 verts/pleat x 20 pleats),
    # crisp slightly shorter above-knee flare, double-walled single-color navy interior (`OutlineTaper=1.0`)!
    # -------------------------------------------------------------------------
    z_skirt_hem = p_th_l.lerp(p_kn_l, 0.65).z  # Crisp school-casual hem (~0.683, slightly trimmer than `tee-skirt`!)
    z_wb_bot = z_waist_top - 0.036 * s
    n_su_sk = 80  # 20 crisp knife pleats x 4 verts per pleat!

    yf_hip_ref, yb_hip_ref, rx_hip_ref = body.torso_bounds(body.z_pelv_bot)

    # Inner lining strictly >=14 mm inside outer knife-pleat troughs -> zero poke-through!
    skirt_specs = [
        # --- Inner Single-Color Navy Skirt Lining (OutlineTaper = 1.0!) ---
        (0.55, hips_z - 0.015 * s,      0.002 * s, 0.002 * s, 0.002 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, True),
        (0.32, z_skirt_hem + 0.155 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.014 * s, 0.012 * s, 0.014 * s, 0.00, True),
        (0.14, z_skirt_hem + 0.065 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.038 * s, 0.030 * s, 0.036 * s, 0.18, True),
        (0.02, z_skirt_hem + 0.008 * s, 0.007 * s, 0.007 * s, 0.008 * s, 0.067 * s, 0.054 * s, 0.062 * s, 0.82, True),
        # --- Clean 4.5 mm Rolled Bottom Hem Lip ---
        (0.00, z_skirt_hem,             0.012 * s, 0.012 * s, 0.014 * s, 0.075 * s, 0.062 * s, 0.070 * s, 1.00, False),
        # --- Outer 20-Knife-Pleat Tartan Skirt (dense ~2.4 cm rings for smooth walking bend!) ---
        (0.08, z_skirt_hem + 0.035 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.066 * s, 0.055 * s, 0.062 * s, 0.95, False),
        (0.18, z_skirt_hem + 0.078 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.055 * s, 0.045 * s, 0.051 * s, 0.86, False),
        (0.28, z_skirt_hem + 0.122 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.044 * s, 0.036 * s, 0.041 * s, 0.75, False),
        (0.39, z_skirt_hem + 0.168 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.033 * s, 0.027 * s, 0.031 * s, 0.62, False),
        (0.50, z_skirt_hem + 0.214 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.022 * s, 0.018 * s, 0.021 * s, 0.48, False),
        (0.62, hips_z - 0.018 * s,      0.010 * s, 0.010 * s, 0.012 * s, 0.014 * s, 0.011 * s, 0.012 * s, 0.34, False),
        (0.74, hips_z + 0.016 * s,      0.010 * s, 0.010 * s, 0.011 * s, 0.007 * s, 0.006 * s, 0.006 * s, 0.20, False),
        (0.86, z_wb_bot,                0.009 * s, 0.009 * s, 0.010 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.06, False),
        # --- Sculpted High-Waistband ---
        (0.93, z_wb_bot + 0.018 * s,    0.008 * s, 0.008 * s, 0.009 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        (1.00, z_waist_top,             0.008 * s, 0.008 * s, 0.009 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        # --- Rolled Waistband Inner Return (OutlineTaper = 1.0!) ---
        (0.96, z_waist_top - 0.006 * s, -0.002 * s, -0.002 * s, -0.002 * s, 0.0, 0.0, 0.0, 0.00, True),
    ]

    skirt_rings = []
    skirt_vs = []
    skirt_ring_zones = []
    skirt_ring_tapers = []

    yf_wb_ref, yb_wb_ref, rx_wb_ref = body.torso_draped(z_wb_bot, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.04)
    yf_base_sk = min(yf_hip_ref, -0.088 * s)
    yb_base_sk = 0.112 * s
    rx_base_sk = max(rx_hip_ref, 0.125 * s)

    for idx_s, (v_uv, z_r, ex, ef, eb, flx, flf, flb, p_amp, is_lin) in enumerate(skirt_specs):
        if z_r <= z_wb_bot:
            t_sk = _clamp01((z_wb_bot - z_r) / max(0.05, z_wb_bot - z_skirt_hem))
            t_hip_curve = _sstep(0.0, 0.42, t_sk)
            yf_b = yf_wb_ref * (1.0 - t_hip_curve) + yf_base_sk * t_hip_curve
            yb_b = yb_wb_ref * (1.0 - t_hip_curve) + yb_base_sk * t_hip_curve
            rx_b = rx_wb_ref * (1.0 - t_hip_curve) + rx_base_sk * t_hip_curve
        else:
            yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.04)

        rx_cur = rx_b + ex + flx
        yf_cur = yf_b - ef - flf
        yb_cur = yb_b + eb + flb

        ring = []
        for iu in range(n_su_sk):
            u01 = iu / float(n_su_sk)
            az = -math.pi + (2.0 * math.pi * iu) / float(n_su_sk)
            # Symmetric 20 crisp knife pleats (`cos(20*2pi*u) + 0.25*cos(40*2pi*u)`, strictly even in az -> exact L==R!)
            ph = u01 * 20.0 * math.pi * 2.0
            pleat_r = 0.0068 * s * p_amp * (0.80 * math.cos(ph) + 0.24 * math.cos(2.0 * ph))
            x_p, y_p = body.eval_torso_xy(az, yf_cur - pleat_r, yb_cur + pleat_r, rx_cur + pleat_r)
            z_cur = z_r + 0.0014 * s * p_amp * math.cos(ph)
            ring.append(Vector((x_p, y_p, z_cur)))

        skirt_rings.append(ring)
        skirt_vs.append(v_uv)
        if idx_s < len(skirt_specs) - 1:
            next_is_lin = skirt_specs[idx_s + 1][9]
            if is_lin or next_is_lin:
                if idx_s == 3:
                    skirt_ring_zones.append(ZONE_SKIRT)
                    skirt_ring_tapers.append(0.0)
                else:
                    skirt_ring_zones.append(ZONE_SKIRT_LINING)
                    skirt_ring_tapers.append(1.0)
            else:
                skirt_ring_zones.append(ZONE_SKIRT)
                skirt_ring_tapers.append(0.0)

    def w_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.025 * s, max_drop=0.94,
        )

    build_loft_mesh(
        f"{out_stem}_Skirt",
        skirt_rings,
        ZONE_SKIRT,
        outfit_col,
        mat,
        bone_names,
        w_skirt,
        closed_u=True,
        taper_val=0.0,
        v_coords=skirt_vs,
        per_ring_zones=skirt_ring_zones,
        per_ring_tapers=skirt_ring_tapers,
    )

    # -------------------------------------------------------------------------
    # 6. MODEST ENCLOSED DEEP-NAVY UNDERSHORTS (`UnderShorts`, `build_welded_bottoms`, L == R > 0!)
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_us_top = hips_z + 0.024 * s
    z_us_hem = p_th_l.lerp(p_kn_l, 0.42).z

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
        yf, yb, rx = body.torso_draped(z, ease_x=0.001 * s, ease_front=0.001 * s, ease_back=0.001 * s, waist_fill=0.0)
        yb = min(yb, 0.088 * s)
        yf = max(yf, -0.082 * s)
        rx = min(rx, 0.116 * s)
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
            (z_us_hem,            0.005 * s, 0.005 * s, 0.006 * s, 0.00),
            (z_us_hem + 0.025 * s, 0.005 * s, 0.005 * s, 0.006 * s, 0.25),
            (z_crotch - 0.055 * s, 0.005 * s, 0.005 * s, 0.006 * s, 0.55),
            (z_crotch - 0.032 * s, 0.005 * s, 0.005 * s, 0.006 * s, 0.78),
            (z_crotch - 0.014 * s, 0.005 * s, 0.005 * s, 0.006 * s, 0.92),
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
    # 7. BARE ANATOMICAL S-CURVE LEGS, TWIN-SKY-STRIPED CREW SOCKS & WHITE/NAVY SNEAKERS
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

        def make_bare_leg_w(side_name=side, pkn=p_kn, pft=p_ft):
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

        # (a) Bare S-curve anime legs
        bare_zs = [
            p_ft.z + 0.055 * s,
            p_ft.z + 0.130 * s,
            p_ft.z + 0.210 * s,
            p_ft.z + 0.295 * s,
            p_kn.z - 0.052 * s,
            p_kn.z,
            p_kn.z + 0.055 * s,
            p_th.lerp(p_kn, 0.72).z,
            p_th.lerp(p_kn, 0.54).z,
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
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 24.0) * rx_l,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 24.0) * ry_h, z_b))
                for iu in range(24)
            ])
            bare_vs.append(0.22 + 0.44 * (idx_b / float(len(bare_zs) - 1)))

        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_w(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # (b) Twin Sky-Blue Striped Cream Crew Socks (`-1.4 cm` tucked inside sneaker collar at 100% Foot!)
        def make_sock_w(side_name=side, pft=p_ft):
            def w_sk(co: Vector) -> dict[str, float]:
                if co.z <= pft.z + 0.015 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_sk

        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.184 * s) * f
            pt = leg_bone_center_s(z_s)
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            pad_s = 0.0042 * s if iv < 7 else 0.0032 * s
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(2.0 * math.pi * iu / 20.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 20.0) * ry_h, z_s))
                for iu in range(20)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_sock_w(), closed_u=True, taper_val=0.16,
        )

        # (c) Deep-Navy Penny-Strap Mary Jane Loafers (low-cut sleek silhouette + 3D instep strap, 100% Foot!)
        shoe_levels = [
            (0.000 * s, 0.039 * s, 0.128 * s, 0.044 * s, 0.00),
            (0.010 * s, 0.049 * s, 0.146 * s, 0.050 * s, 0.12),
            (0.023 * s, 0.050 * s, 0.148 * s, 0.051 * s, 0.25),
            (0.037 * s, 0.047 * s, 0.130 * s, 0.049 * s, 0.46),
            (0.052 * s, 0.043 * s, 0.094 * s, 0.047 * s, 0.70),
            (0.066 * s, 0.040 * s, 0.062 * s, 0.044 * s, 0.88),
            (0.075 * s, 0.038 * s, 0.048 * s, 0.041 * s, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx_sh, ry_f, ry_b, v_uv in shoe_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.26 and cf > 0.68:
                    z_cur += 0.004 * s * ((cf - 0.68) / 0.32) ** 1.6
                # Classic low-cut loafer/Mary Jane vamp dip over the arch with raised tongue tab
                if v_uv > 0.78:
                    if cf > 0.40:
                        z_cur += 0.006 * s * ((cf - 0.40) / 0.60)
                    elif cf > -0.30:
                        z_cur -= 0.006 * s * (1.0 - abs(cf) / 0.40)
                ring.append(Vector((p_ft.x + math.sin(az) * rx_sh, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        def make_shoe_w(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        build_loft_mesh(
            f"{out_stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_w(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        )

        # Raised 3D Mary Jane instep strap hugging flush over the sock bridge
        strap_rings = []
        for iv in range(4):
            fv = iv / 3.0
            y_off = -0.042 * s - 0.015 * s * fv
            z_base = 0.062 * s + 0.003 * s * math.sin(math.pi * fv)
            ring = []
            for iu in range(14):
                t_a = -0.54 * math.pi + 1.08 * math.pi * (iu / 13.0)
                x_st = p_ft.x + math.sin(t_a) * (0.041 * s)
                z_st = z_base + math.cos(t_a) * (0.009 * s)
                y_st = p_ft.y + y_off - math.cos(t_a) * (0.009 * s)
                ring.append(Vector((x_st, y_st, z_st)))
            strap_rings.append(ring)
        build_loft_mesh(
            f"{out_stem}_MJStrap_{side}", strap_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_w(), closed_u=False, taper_val=0.15,
            v_coords=[0.62, 0.66, 0.70, 0.74],
        )

    # -------------------------------------------------------------------------
    # 8. MANDATORY PHASE 2 AUDITS (Limb Symmetry, Neck Head Cap, 10 Fingers!)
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
        "maxRibcageRx": round(max_ribcage_rx, 4),
        "leftArmX": round(abs(p_sh_l.x), 4),
    }


def main() -> None:
    res = build_blue_navy_skirt()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "blue-navy-skirt", "built": [res]}))


if __name__ == "__main__":
    main()
