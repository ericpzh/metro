"""Dedicated Phase 2 High-Craft Authoring Script: Resolute Spirit (slot: `blue-cream`, swap-03).

Translates ALL three Resolute Spirit reference targets faithfully into Blender 5.3 + crisp
2048x2048 HoYoverse-style soft-cloth cel atlases:
  - `.preview/genshin-human-ref/cosmetic-sets/manekina/Resolute Spirit (Manekina).png`
  - `.preview/genshin-human-ref/cosmetic-sets/manekin/Resolute Spirit (Manekin).png`
  - `.preview/genshin-human-ref/previews/Resolute Spirit Cosmetics Preview.png`

Outputs:
  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/blue-cream.blend` + `blue-cream_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/blue-cream-man.blend` + `blue-cream-man_atlas.png`

Phase 2 Acceptance Criteria Baked-In:
  1. `AnimeBodyProfile` S-curve with ribcage narrower than `LeftArm.x` (zero arm-torso clipping).
  2. Continuous welded manifold `TracksuitWhole` (torso + sleeves) and `BottomsWhole` (pelvis +
     crotch saddle + full-length track pants) via `anime_garment_mesh.py` (`n_pw=24, M=12, K=11`,
     pinned `u=0.50`, C-backed `bm.verts.layers.int`, asserted `Left == Right > 0` symmetry,
     razor-straight double white side stripes across pelvis-to-leg weld).
  3. Concentric bone-wrapped sleeves + 3-ring rounded anime deltoid dome + forearm-anchored ribbed
     cuffs (`65% Forearm / 35% Wrist`) + white inner shirt cuff peek + 2.8 cm forearm tuck & 1.4 cm
     ankle tuck inside white athletic sneakers.
  4. 36-seg `NeckSkin` capped at `0.88 Head` (4-body safe), compact 48-seg `InnerShirt` collar bib
     (collared white school shirt + sage-grey double-diamond tie strictly inside collar footprint),
     and closed double-walled open `TrackCollar` (white-piped folded sport lapels + single-color
     pine-green interior with `OutlineTaper=1.0`, verified 0 outer-shell vertices inside opening).
  5. Trim front ease + relaxed rear slack on full-length track pants with dense ~1.8 cm upper-hip
     rings and smooth C1 `Hips -> Thigh` blend; surface-locked 3D metallic zipper pull & slanted
     welt pocket bars via `closest_point_on_mesh` + `DATA_TRANSFER`.
  6. HoYoverse cel-fold + soft track-jersey weave via `anime_cloth.py`.

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_blue_cream.py
Then export all 4 bodies (woman, girl, man, boy) + 4-angle Eevee renders:
  npm run blender:export-outfit -- --outfit blue-cream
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
    # Retro East Asian school tracksuit pine-emerald green (Resolute Spirit signature)
    "track_lit": hex_rgb("#2E7E6C"),
    "track_mid": hex_rgb("#206959"),
    "track_shd": hex_rgb("#144B3F"),
    "track_deep": hex_rgb("#0F3B31"),
    "track_rib": hex_rgb("#1A594B"),
    "track_inner": hex_rgb("#185346"),
    "track_ink": hex_rgb("#0A251F"),
    # Crisp off-white athletic stripes, collar piping, chest lettering, zipper tape, inner shirt
    "cream_hi": hex_rgb("#F6F8F6"),
    "cream_mid": hex_rgb("#EEF2EF"),
    "cream_shd": hex_rgb("#C9D4CE"),
    "cream_ink": hex_rgb("#174238"),
    # Collared inner shirt grey collar & geometric double-diamond tie
    "tie_lit": hex_rgb("#93A4A1"),
    "tie_mid": hex_rgb("#7C8E8B"),
    "tie_shd": hex_rgb("#5A6A68"),
    "tie_ink": hex_rgb("#2B3837"),
    # Chunky metallic retro silver zipper pull
    "zip_lit": hex_rgb("#DFE6E5"),
    "zip_mid": hex_rgb("#B6C3C1"),
    "zip_shd": hex_rgb("#7B8A88"),
    "zip_ink": hex_rgb("#283635"),
    # Crisp retro white & cool-grey school gym sneakers
    "shoe_white": hex_rgb("#F3F5F5"),
    "shoe_sole": hex_rgb("#F7F9F9"),
    "shoe_grey": hex_rgb("#D5DDDF"),
    "shoe_mid": hex_rgb("#A9B5B8"),
    "shoe_tread": hex_rgb("#485557"),
    "shoe_ink": hex_rgb("#243132"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives striped sleeves (430x983 px) & bottoms (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_SHOE = ((0.00, 0.42), (0.00, 0.16))
ZONE_COLLAR = ((0.42, 0.62), (0.54, 0.64))
ZONE_INNER_SHIRT = ((0.62, 0.76), (0.54, 0.64))
ZONE_ZIP_PULL = ((0.76, 0.84), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.84, 0.92), (0.54, 0.64))
ZONE_WELT_POCKET = ((0.92, 1.00), (0.54, 0.64))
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


def _sd_strokes(px: np.ndarray, py: np.ndarray, segs: list[tuple[float, float, float, float, float]]) -> np.ndarray:
    d = np.full_like(px, 1e9, dtype=np.float32)
    for ax, ay, bx, by, r in segs:
        d = np.minimum(d, _sd_segment(px, py, ax, ay, bx, by) - r)
    return d


def _draw_liyue_chest_characters(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    is_male: bool,
) -> None:
    """Paint the iconic bold white retro school lettering `璃` (viewer-L) & `月` (viewer-R) on chest."""
    cy = 0.608 if not is_male else 0.602
    su = 0.041 if not is_male else 0.044
    sv = 0.072 if not is_male else 0.075
    aa = 0.022

    # --- Character 1: `璃` (viewer-left, u ~ 0.427) ---
    lx = (u_grid - 0.427) / su
    ly = (v_grid - cy) / sv
    r_li = 0.074
    segs_li = [
        # Left radical 王
        (-0.86,  0.72, -0.30,  0.72, r_li),
        (-0.82,  0.12, -0.34,  0.12, r_li),
        (-0.88, -0.58, -0.28, -0.40, r_li),
        (-0.58,  0.72, -0.58, -0.49, r_li),
        # Right 离 top lid
        ( 0.36,  0.90,  0.36,  0.74, r_li * 1.05),
        (-0.14,  0.68,  0.88,  0.68, r_li),
        # Upper open box + inner X
        ( 0.00,  0.54,  0.00,  0.10, r_li),
        ( 0.72,  0.54,  0.72,  0.10, r_li),
        ( 0.00,  0.10,  0.72,  0.10, r_li),
        ( 0.20,  0.52,  0.54,  0.22, r_li * 0.85),
        ( 0.54,  0.52,  0.20,  0.22, r_li * 0.85),
        # Lower enclosure 禸
        (-0.08, -0.14,  0.84, -0.14, r_li),
        (-0.08, -0.14, -0.08, -0.84, r_li),
        ( 0.84, -0.14,  0.84, -0.84, r_li),
        ( 0.84, -0.84,  0.60, -0.78, r_li * 0.92),
        # Center descending stroke & inner tick
        ( 0.36,  0.06,  0.22, -0.56, r_li * 0.90),
        ( 0.22, -0.56,  0.56, -0.44, r_li * 0.88),
        ( 0.50, -0.32,  0.62, -0.60, r_li * 0.85),
    ]
    d_li = _sd_strokes(lx, ly, segs_li)
    blend_rgb(buf, (1.0 - smoothstep(0.055 - aa, 0.055 + aa, d_li)) * 0.62, PAL["track_ink"])
    blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_li), PAL["cream_hi"])

    # --- Character 2: `月` (viewer-right, u ~ 0.573) ---
    mx = (u_grid - 0.573) / su
    my = (v_grid - cy) / sv
    r_yue = 0.104
    segs_yue = [
        (-0.46,  0.80, -0.46, -0.20, r_yue),
        (-0.46, -0.20, -0.64, -0.82, r_yue),
        (-0.46,  0.80,  0.50,  0.80, r_yue),
        ( 0.50,  0.80,  0.50, -0.82, r_yue),
        ( 0.50, -0.82,  0.24, -0.74, r_yue * 0.92),
        (-0.44,  0.28,  0.48,  0.28, r_yue * 0.92),
        (-0.44, -0.20,  0.48, -0.20, r_yue * 0.92),
    ]
    d_yue = _sd_strokes(mx, my, segs_yue)
    blend_rgb(buf, (1.0 - smoothstep(0.065 - aa, 0.065 + aa, d_yue)) * 0.60, PAL["track_ink"])
    blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_yue), PAL["cream_hi"])


def _draw_hollow_diamond(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    thick: float,
    fill_rgb: tuple[float, float, float],
    ink_rgb: tuple[float, float, float],
) -> None:
    """Paint a crisp anti-aliased hollow Liyue geometric diamond (`◇`)."""
    d_outer = (np.abs(u - cx) / max(1e-5, rx) + np.abs(v - cy) / max(1e-5, ry)) - 1.0
    d_inner = (np.abs(u - cx) / max(1e-5, rx * (1.0 - thick)) + np.abs(v - cy) / max(1e-5, ry * (1.0 - thick))) - 1.0
    d_ring = np.maximum(d_outer, -d_inner)
    aa = 0.045
    blend_rgb(buf, (1.0 - smoothstep(0.08 - aa, 0.08 + aa, d_ring)) * 0.62, ink_rgb)
    blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_ring), fill_rgb)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_resolute_spirit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Resolute Spirit soft-cloth cel atlas."""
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
    # ZONE A: Pine-Green Zip Track Jacket Torso
    # u=0.50 front center, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0

    # 1. Soft track-jersey broad form lighting (upper chest/back sheen + side underarm AO)
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.08, 0.32, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.34, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.78) * 0.58, PAL["track_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.13, 0.24, v)
    blend_rgb(sub, side_ao * 0.58, PAL["track_shd"])

    # Soft cast shadow below the folded open track collar across upper shoulders & back nape
    back_u = np.minimum(u, 1.0 - u)
    collar_back_ao = (1.0 - smoothstep(0.10, 0.20, back_u)) * smoothstep(0.76, 0.90, v)
    blend_rgb(sub, collar_back_ao * 0.55, PAL["track_shd"])
    d_vshd = _sd_polygon(u, v, [(0.40, 0.92), (0.60, 0.92), (0.50, 0.71)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.028, d_vshd)) * 0.45, PAL["track_shd"])

    # Clean tailored shoulder/armscye stitch seams
    for ax, ay, bx, by in [
        (0.420, 0.96, 0.285, 0.66),
        (0.580, 0.96, 0.715, 0.66),
        (0.080, 0.96, 0.215, 0.66),
        (0.920, 0.96, 0.785, 0.66),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.012), (bx, by),
                        width=0.0028, ink_rgb=PAL["track_ink"], ink_strength=0.72)

    # 2. Full-length center front off-white zipper tape + fine teeth + bottom white shirt peek!
    zip_v_top = 0.735
    in_zip_h = smoothstep(0.042, 0.052, v) * (1.0 - smoothstep(zip_v_top - 0.01, zip_v_top + 0.01, v))
    du_z = np.abs(u - 0.50)
    zip_tape = (1.0 - smoothstep(0.0085, 0.0115, du_z)) * in_zip_h
    zip_border = (1.0 - smoothstep(0.0018, 0.0042, np.abs(du_z - 0.0102))) * in_zip_h
    blend_rgb(sub, zip_tape, PAL["cream_mid"])
    blend_rgb(sub, zip_border * 0.88, PAL["track_ink"])
    # Center zipper teeth seam line
    teeth_wave = 0.5 + 0.5 * np.sin(v * 140.0 * math.pi * 2.0)
    teeth_line = (1.0 - smoothstep(0.0012, 0.0028, du_z)) * in_zip_h
    blend_rgb(sub, teeth_line * (0.25 + 0.35 * teeth_wave), PAL["tie_shd"])

    # Slanted welt pocket base shadow & clean border on lower front left & right
    for sgn in (-1.0, 1.0):
        u_top = 0.50 + sgn * 0.106
        u_bot = 0.50 + sgn * 0.124
        d_welt = _sd_polygon(u, v, [
            (u_top - sgn * 0.010, 0.375),
            (u_top + sgn * 0.010, 0.375),
            (u_bot + sgn * 0.010, 0.185),
            (u_bot - sgn * 0.010, 0.185),
        ])
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.012, d_welt)) * 0.42, PAL["track_shd"])
        blend_rgb(sub, (1.0 - smoothstep(-0.001, 0.003, np.abs(d_welt))) * 0.85, PAL["track_ink"])

    # 3. Chest lettering (`璃` & `月`) redacted to clean base pine-green tracksuit fabric!

    # 4. HoYoverse Track-Jacket Cel Cloth Folds (modulated AFTER graphics so folds drape organically!)
    # Front armpit-to-chest diagonal tension folds
    paint_cel_fold(sub, u, v, (0.285, 0.66), (0.335, 0.58), (0.390, 0.49),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.70,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.64, 0.68, 0.67), highlight_tint=(1.15, 1.18, 1.16))
    paint_cel_fold(sub, u, v, (0.295, 0.52), (0.338, 0.44), (0.382, 0.35),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.14, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.715, 0.66), (0.665, 0.58), (0.610, 0.49),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.70,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.64, 0.68, 0.67), highlight_tint=(1.15, 1.18, 1.16))
    paint_cel_fold(sub, u, v, (0.705, 0.52), (0.662, 0.44), (0.618, 0.35),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.14, 1.16, 1.14))

    # Back shoulder-blade & gentle lower-back jacket drape folds (clean, no pocket-like bar!)
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.160, 0.54), (0.105, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.13, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.840, 0.54), (0.895, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.13, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.05, 0.19), (0.14, 0.25), (0.23, 0.34),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.40,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.12, 1.15, 1.13))
    paint_cel_fold(sub, u, v, (0.95, 0.19), (0.86, 0.25), (0.77, 0.34),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.40,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.12, 1.15, 1.13))

    # Gathered blouson drape pleats right above the ribbed elastic jacket waistband
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.140, v_top=0.31, num_pleats=9, phase_offset=0.3,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=PAL["track_ink"],
        shadow_tint=(0.64, 0.68, 0.67), highlight_tint=(1.14, 1.17, 1.15), ink_strength=0.48,
    )

    # 5. Knit Ribbed Track Jacket Waistband (v in [0.00, 0.140]) + crisp bottom white shirt hem peek!
    rib_zone = 1.0 - smoothstep(0.137, 0.143, v)
    blend_rgb(sub, rib_zone, PAL["track_rib"])
    rib_wave = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, rib_wave) * rib_zone * 0.28, PAL["track_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, rib_wave) * rib_zone * 0.45, PAL["track_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, rib_wave) * rib_zone * 0.72, PAL["track_ink"])
    blend_rgb(sub, smoothstep(0.10, 0.140, v) * rib_zone * 0.42, PAL["track_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.140)), PAL["track_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["track_ink"])

    # Re-stamp zipper tape cleanly across upper ribbed waistband down to small open hem split
    zip_rib = (1.0 - smoothstep(0.0085, 0.0115, du_z)) * smoothstep(0.048, 0.056, v) * rib_zone
    blend_rgb(sub, zip_rib, PAL["cream_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, np.abs(du_z - 0.0102))) * smoothstep(0.048, 0.056, v) * rib_zone * 0.85, PAL["track_ink"])
    # Small neat inverted-V white inner shirt hem peeking at bottom center of split waistband!
    d_hem_peek = _sd_polygon(u, v, [(0.482, 0.000), (0.518, 0.000), (0.500, 0.054)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.002, d_hem_peek), PAL["cream_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.001, 0.004, np.abs(d_hem_peek))) * 0.85, PAL["track_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=190.0, weave_freq_v=150.0, fleece_mottle=0.013, seed=13)

    # =========================================================================
    # ZONE B: Double-Walled Folded-Open Retro Sport Track Collar
    # v=[0.00..0.76] outer folded pine collar with crisp white trim ONLY along the front V-lapel
    # outer edge (u in [0.22..0.78], v in [0.06..0.24] along the folded lapel lip + front V rim),
    # v=[0.79..1.00] clean single-color pine-green inner wall (ZERO Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0
    in_outer = 1.0 - smoothstep(0.765, 0.785, v)
    blend_rgb(sub, smoothstep(0.32, 0.72, v) * in_outer * 0.44, PAL["track_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.24, v)) * in_outer * 0.52, PAL["track_shd"])
    # Crisp white piping trim along the front-facing folded lapel rim (u in [0.24, 0.76])!
    # Stays sleek & pine-green at the back of the neck (matching Resolute Spirit closeups!)
    front_lapel_u = smoothstep(0.20, 0.26, u) * (1.0 - smoothstep(0.74, 0.80, u))
    white_edge = smoothstep(0.635, 0.658, v) * (1.0 - smoothstep(0.745, 0.765, v)) * front_lapel_u
    blend_rgb(sub, white_edge, PAL["cream_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.645))) * front_lapel_u * 0.88, PAL["track_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.758))) * front_lapel_u * 0.78, PAL["track_ink"])
    # Subtle folded collar crease & base seam stitch
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.026, v)) * 0.72, PAL["track_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=80.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=29)
    # Clean uniform single-color interior wall (v >= 0.78)
    in_inner = smoothstep(0.775, 0.795, v)
    blend_rgb(sub, in_inner, PAL["track_inner"])

    # =========================================================================
    # ZONE C: Compact Inner School Shirt Bib + Sage-Grey Pointed Collar + Double-Diamond Tie!
    # u=0.50 = FRONT CENTER; v=0.00 bottom of V-bib -> v=1.00 top of shirt collar around neck!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_SHIRT)
    sub[..., :3] = PAL["cream_hi"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.08, 0.28, np.abs(u - 0.50)) * 0.30, PAL["cream_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(u - 0.50))) * 0.25, PAL["tie_shd"])

    # Slim sage-grey necktie hanging cleanly down front center (u ~ 0.50, v in [0.00, 0.78])
    tie_hw = 0.042 + 0.016 * (1.0 - smoothstep(0.08, 0.74, v))
    d_tie = np.abs(u - 0.50) - tie_hw
    in_tie = (1.0 - smoothstep(-0.005, 0.006, d_tie)) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, in_tie, PAL["tie_mid"])
    blend_rgb(sub, in_tie * (1.0 - smoothstep(0.00, 0.024, np.abs(u - 0.50))) * 0.45, PAL["tie_lit"])
    tie_edge = (1.0 - smoothstep(0.003, 0.009, np.abs(d_tie))) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, tie_edge * 0.85, PAL["tie_ink"])

    # Double hollow diamond tie motif redacted to clean solid sage-grey necktie!

    # Tie knot right at collar center (u=0.50, v~0.79)
    d_knot = _sd_polygon(u, v, [(0.460, 0.84), (0.540, 0.84), (0.526, 0.73), (0.474, 0.73)])
    blend_rgb(sub, 1.0 - smoothstep(-0.004, 0.005, d_knot), PAL["tie_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.008, np.abs(d_knot))) * 0.82, PAL["tie_ink"])

    # Crisp sage-grey pointed school shirt collar wrapping cleanly around the neck (v in [0.78, 1.00])
    collar_band = smoothstep(0.78, 0.81, v)
    d_flap_l = _sd_polygon(u, v, [(0.34, 0.85), (0.495, 0.85), (0.432, 0.65), (0.352, 0.72)])
    d_flap_r = _sd_polygon(u, v, [(0.66, 0.85), (0.505, 0.85), (0.568, 0.65), (0.648, 0.72)])
    collar_mask = np.maximum(collar_band, np.maximum(1.0 - smoothstep(-0.004, 0.005, d_flap_l),
                                                     1.0 - smoothstep(-0.004, 0.005, d_flap_r)))
    blend_rgb(sub, collar_mask * (1.0 - (1.0 - smoothstep(-0.004, 0.005, d_knot))), PAL["tie_mid"])
    blend_rgb(sub, collar_mask * smoothstep(0.86, 0.97, v) * 0.35, PAL["tie_lit"])
    flap_ink = np.maximum(1.0 - smoothstep(0.002, 0.008, np.abs(d_flap_l)),
                          1.0 - smoothstep(0.002, 0.008, np.abs(d_flap_r)))
    blend_rgb(sub, flap_ink * 0.88, PAL["tie_ink"])

    # =========================================================================
    # ZONE D1: Chunky Metallic Silver Zipper Pull Tab
    # =========================================================================
    sub, u, v = zone_slice(ZONE_ZIP_PULL)
    sub[..., :3] = PAL["zip_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.88, v) * 0.55, PAL["zip_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.30, v)) * 0.50, PAL["zip_shd"])
    # Clean metallic border + rectangular bottom pull hole + horizontal grip ridges
    border = 1.0 - smoothstep(0.05, 0.11, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))
    blend_rgb(sub, border * 0.82, PAL["zip_ink"])
    d_hole = _sd_polygon(u, v, [(0.34, 0.16), (0.66, 0.16), (0.66, 0.34), (0.34, 0.34)])
    blend_rgb(sub, 1.0 - smoothstep(-0.015, 0.015, d_hole), PAL["track_deep"])
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(d_hole))) * 0.85, PAL["zip_ink"])
    for gv in (0.48, 0.60, 0.72):
        dg = _sd_segment(u, v, 0.26, gv, 0.74, gv)
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.035, dg)) * 0.72, PAL["zip_ink"])

    # =========================================================================
    # ZONE D2: Bare Anime Neck Skin (median bright alpha=1.0 cheek sample!)
    # =========================================================================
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

    # =========================================================================
    # ZONE D3: 3D Slanted Welt Pocket Bars
    # =========================================================================
    sub, u, v = zone_slice(ZONE_WELT_POCKET)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.15, 0.45, np.abs(u - 0.50))) * 0.45, PAL["track_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(u, 1.0 - u))) * 0.88, PAL["track_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, np.minimum(v, 1.0 - v))) * 0.85, PAL["track_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=40.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=37)

    # =========================================================================
    # ZONE E: Relaxed Tracksuit Sleeves + Double Off-White Track Stripes + Ribbed Cuff + White Shirt Cuff Peek
    # u=0.50 = EXACT OUTER LATERAL ARM; v=0.00 = white inner shirt cuff -> v=1.00 = shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0

    # Broad track-jersey form sheen + soft inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.82, v)
    blend_rgb(sub, outer_hi * 0.48, PAL["track_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.56, PAL["track_shd"])

    # Signature DOUBLE off-white athletic stripes running continuously from ribbed cuff up to shoulder!
    in_sleeve_body = smoothstep(0.184, 0.194, v)
    du_outer = np.abs(u - 0.50)
    # Two parallel crisp white stripes at du in [0.024, 0.072] separated by pine-green center gap
    d_dbl_stripe = np.abs(du_outer - 0.048)
    white_stripes = (1.0 - smoothstep(0.022, 0.026, d_dbl_stripe)) * in_sleeve_body
    stripe_inks = (1.0 - smoothstep(0.0020, 0.0050, np.abs(d_dbl_stripe - 0.024))) * in_sleeve_body
    blend_rgb(sub, white_stripes, PAL["cream_hi"])
    blend_rgb(sub, stripe_inks * 0.82, PAL["track_ink"])

    # HoYoverse Sleeve Cel Folds (applied OVER both green cloth & double white stripes!)
    paint_cel_fold(sub, u, v, (0.08, 0.60), (0.20, 0.56), (0.34, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.13, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.92, 0.60), (0.80, 0.56), (0.66, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.13, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.18, 0.43), (0.31, 0.36), (0.43, 0.28),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.12, 1.14, 1.13))
    paint_cel_fold(sub, u, v, (0.82, 0.43), (0.69, 0.36), (0.57, 0.28),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.12, 1.14, 1.13))
    # Gathered puff pleats directly above the ribbed green wrist cuff (v in [0.190, 0.37])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.190, v_top=0.37, num_pleats=8, phase_offset=0.3,
        shadow_strength=0.50, highlight_strength=0.34, ink_rgb=PAL["track_ink"],
        shadow_tint=(0.65, 0.69, 0.68), highlight_tint=(1.13, 1.16, 1.14), ink_strength=0.52,
    )

    # Soft Knit Ribbed Pine-Green Wrist Cuff (v in [0.068, 0.190])
    in_cuff = smoothstep(0.065, 0.072, v) * (1.0 - smoothstep(0.186, 0.194, v))
    blend_rgb(sub, in_cuff, PAL["track_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.32, PAL["track_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.48, PAL["track_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.75, PAL["track_ink"])
    blend_rgb(sub, smoothstep(0.145, 0.190, v) * in_cuff * 0.44, PAL["track_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.190)), PAL["track_ink"])

    # Crisp Off-White Inner Shirt Cuff Peeking Below the Green Ribbed Cuff (v in [0.00, 0.068])!
    in_shirt_cuff = 1.0 - smoothstep(0.065, 0.072, v)
    blend_rgb(sub, in_shirt_cuff, PAL["cream_hi"])
    blend_rgb(sub, smoothstep(0.045, 0.068, v) * in_shirt_cuff * 0.45, PAL["cream_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))) * in_shirt_cuff * 0.42, PAL["cream_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.068)), PAL["track_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["tie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.011, seed=47)

    # =========================================================================
    # ZONE F1: Track Pants Pelvis / Hips (u=0.50 FRONT CENTER, u=0.25 & 0.75 EXACT OUTER HIPS)
    # Exact identical double-stripe constants across ZONE_PELVIS and ZONE_BOTTOM so
    # `n_pw=24, M=12, K=11` produces 100% razor-straight continuous outer-leg stripes!
    # =========================================================================
    STRIPE_CENTER_OFF = 0.044  # center offset of each of the 2 white stripes from u_hip / u=0.50
    STRIPE_HALF_W = 0.019      # each white stripe width = 0.038, green gap between them = 0.050

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0

    # Broad form sheen matching ZONE_BOTTOM seamlessly
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.50, PAL["track_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["track_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.44, PAL["track_shd"])

    # Front fly seam + soft crotch Y-tension folds + back seat seam & drape folds
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.14),
                    width=0.0030, ink_rgb=PAL["track_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.64, 0.68, 0.67), highlight_tint=(1.16, 1.19, 1.17))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.56,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.64, 0.68, 0.67), highlight_tint=(1.16, 1.19, 1.17))
    for pu, sgn in ((0.45, -1.0), (0.55, 1.0), (0.39, -1.0), (0.61, 1.0)):
        paint_cel_fold(sub, u, v, (pu, 0.92), (pu + sgn * 0.012, 0.68), (pu + sgn * 0.022, 0.45),
                       shadow_width=0.018, highlight_width=0.014, ink_width=0.0020,
                       shadow_side=sgn, shadow_strength=0.34, highlight_strength=0.24, ink_strength=0.40,
                       ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.13, 1.16, 1.14))
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["track_ink"], ink_strength=0.70)
    paint_cel_fold(sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.60, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.62, 0.66, 0.65), highlight_tint=(1.16, 1.19, 1.17))
    paint_cel_fold(sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.60, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.62, 0.66, 0.65), highlight_tint=(1.16, 1.19, 1.17))

    # Exact continuous outer-hip double white stripes matching ZONE_BOTTOM 1:1!
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        d_st = np.abs(du_h - STRIPE_CENTER_OFF)
        wht_h = 1.0 - smoothstep(STRIPE_HALF_W - 0.003, STRIPE_HALF_W + 0.004, d_st)
        ink_h = 1.0 - smoothstep(0.002, 0.006, np.abs(d_st - STRIPE_HALF_W))
        blend_rgb(sub, wht_h, PAL["cream_hi"])
        blend_rgb(sub, ink_h * 0.80, PAL["track_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=165.0, weave_freq_v=80.0, fleece_mottle=0.016, seed=53)

    # =========================================================================
    # ZONE F2: Full-Length Retro School Track Pants (BOTH Female & Male per Reference!)
    # u=0.50 = EXACT OUTER LATERAL LEG; u=0.75 = FRONT; u=0.25 = BACK; u=0/1 = INNER LEG
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["track_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft matte-jersey tubular leg shading
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.99, v))
    blend_rgb(sub, inner_leg * 0.56, PAL["track_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.54, back_sheen * 0.34), PAL["track_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.68, PAL["track_ink"])

    # 2. Razor-Straight Continuous Double Off-White Outer Side Stripes (diamond zigzag & shin diamond redacted!)
    du_side = np.abs(u - 0.50)
    in_leg_body = smoothstep(0.022, 0.030, v)
    d_st_leg = np.abs(du_side - STRIPE_CENTER_OFF)
    straight_wht = (1.0 - smoothstep(STRIPE_HALF_W - 0.003, STRIPE_HALF_W + 0.004, d_st_leg)) * in_leg_body
    straight_ink = (1.0 - smoothstep(0.002, 0.006, np.abs(d_st_leg - STRIPE_HALF_W))) * in_leg_body
    blend_rgb(sub, straight_wht, PAL["cream_hi"])
    blend_rgb(sub, straight_ink * 0.82, PAL["track_ink"])

    # 3. Authentic HoYoverse Soft Track-Pant Folds (modulated OVER stripes & diamond motifs!)
    # Upper-thigh soft diagonal drape folds descending from inner thigh/crotch
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                   shadow_width=0.038, highlight_width=0.030, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.32, ink_strength=0.46,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.14, 1.17, 1.15))
    paint_cel_fold(sub, u, v, (0.94, 0.76), (0.84, 0.71), (0.74, 0.66),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.26, ink_strength=0.38,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.70, 0.74, 0.73), highlight_tint=(1.13, 1.15, 1.13))

    # Subtle natural knee drape folds (soft curved jersey — never harsh chevron darts!)
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.80, 0.49), (0.66, 0.47),
                   shadow_width=0.032, highlight_width=0.026, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.28, ink_strength=0.34,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.70, 0.74, 0.73), highlight_tint=(1.13, 1.16, 1.14))
    paint_cel_fold(sub, u, v, (0.86, 0.43), (0.76, 0.45), (0.67, 0.46),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.28, highlight_strength=0.22, ink_strength=0.28,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.72, 0.76, 0.75), highlight_tint=(1.12, 1.14, 1.12))
    paint_cel_fold(sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.42, 0.50),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.14, 1.17, 1.15))
    paint_cel_fold(sub, u, v, (0.12, 0.43), (0.27, 0.45), (0.41, 0.43),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.44,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.68, 0.72, 0.71), highlight_tint=(1.13, 1.15, 1.14))

    # Gentle lower-shin / ankle break drape folds resting cleanly over the white gym sneakers!
    paint_cel_fold(sub, u, v, (0.10, 0.16), (0.50, 0.13), (0.90, 0.17),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.15, 1.18, 1.16))
    paint_cel_fold(sub, u, v, (0.18, 0.09), (0.56, 0.07), (0.92, 0.10),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.54,
                   ink_rgb=PAL["track_ink"], shadow_tint=(0.66, 0.70, 0.69), highlight_tint=(1.14, 1.16, 1.15))

    # Tailored straight-tapered track-pant bottom hem seam + dark tucked under-hem shadow
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.030, v)) * 0.72, PAL["track_deep"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.048))) * 0.65, PAL["track_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=155.0, weave_freq_v=185.0, fleece_mottle=0.018, seed=61)

    # =========================================================================
    # ZONE G: Crisp Retro White & Cool-Grey School Athletic Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_white"]
    sub[..., 3] = 1.0
    # Clean white rubber midsole + thin dark-slate tread bottom
    blend_rgb(sub, 1.0 - smoothstep(0.29, 0.31, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.092, v), PAL["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.30))) * 0.72, PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.18))) * 0.32, PAL["shoe_mid"])

    # Light cool-grey toe mudguard + heel counter + sleek athletic side overlay (matches preview!)
    mudguard = (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.54, 0.58, v))
    heel_pan = (1.0 - smoothstep(0.13, 0.17, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.76, 0.80, v))
    side_ovl = (
        smoothstep(0.36, 0.40, v) * (1.0 - smoothstep(0.58, 0.62, v))
        * smoothstep(0.18, 0.21, np.abs(u - 0.50)) * (1.0 - smoothstep(0.37, 0.40, np.abs(u - 0.50)))
    )
    blend_rgb(sub, np.maximum(np.maximum(mudguard, heel_pan), side_ovl), PAL["shoe_grey"])
    # Subtle crisp panel seam ticks
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, np.abs(v - 0.56))) * (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * 0.55, PAL["shoe_ink"])

    # Clean padded white tongue + crisp grey lace bars + soft grey sneaker collar lining
    tongue = (1.0 - smoothstep(0.095, 0.115, np.abs(u - 0.50))) * smoothstep(0.55, 0.59, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.63, 0.71, 0.79):
        dl = _sd_segment(u, v, 0.42, lv, 0.58, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, dl)) * tongue * 0.75, PAL["shoe_ink"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_mid"])

    # Save 2048x2048 sRGB PNG cleanly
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


def build_box_panel(
    name: str,
    corners_front: tuple[Vector, Vector, Vector, Vector],
    corners_back: tuple[Vector, Vector, Vector, Vector],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp closed beveled-prism 3D accessory (zipper pull tab / welt bar)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    vf = [bm.verts.new(p) for p in corners_front]  # BL, BR, TR, TL
    vb = [bm.verts.new(p) for p in corners_back]   # BL, BR, TR, TL

    faces_spec = [
        ((vf[0], vf[1], vf[2], vf[3]), ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))),
        ((vb[1], vb[0], vb[3], vb[2]), ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))),
        ((vb[0], vf[0], vf[3], vb[3]), ((0.02, 0.0), (0.08, 0.0), (0.08, 1.0), (0.02, 1.0))),
        ((vf[1], vb[1], vb[2], vf[2]), ((0.92, 0.0), (0.98, 0.0), (0.98, 1.0), (0.92, 1.0))),
        ((vf[3], vf[2], vb[2], vb[3]), ((0.0, 0.92), (1.0, 0.92), (1.0, 0.98), (0.0, 0.98))),
        ((vb[0], vb[1], vf[1], vf[0]), ((0.0, 0.02), (1.0, 0.02), (1.0, 0.08), (0.0, 0.08))),
    ]
    for verts_q, uvs_q in faces_spec:
        f = bm.faces.new(verts_q)
        for loop, (u01, v01) in zip(f.loops, uvs_q):
            loop[uv_layer].uv = zone_uv(u01, v01, zone)
            loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    assign_weights(obj, bone_names, weight_fn)
    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for Resolute Spirit (`blue-cream` Female & Male)
# -----------------------------------------------------------------------------

def build_resolute_spirit_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "blue-cream"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_resolute_spirit_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "blue-cream"), None)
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
        t_hd = 0.12 * _sstep(neck_z + 0.012 * s, neck_z + 0.058 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep ONLY Head + Hands + 2.8 cm tucked distal forearm; cull 100% of Chest/Limbs!)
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
    # 2. Anatomical S-Curve Profile + 36-seg NeckSkin (capped 0.88 Head) + 48-seg Collared InnerShirt Bib
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    z_hem = hips_z - (0.044 if not is_male else 0.052) * s
    z_rib_top = z_hem + 0.052 * s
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

    def torso_jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        """Draped sport track jacket bounds preserving ~78% of the anatomical S-curve with zero arm clip."""
        ease_x = (0.009 if not is_male else 0.010) * s + extra_pad
        ease_f = (0.010 if not is_male else 0.011) * s + extra_pad
        ease_b = (0.011 if not is_male else 0.012) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so boy/girl refits (which delete Head > 0.92) never chop off NeckSkin!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.068 * s, -0.064 * s, 0.062 * s, 0.00),
        (neck_z - 0.020 * s, 0.051 * s, -0.046 * s, 0.046 * s, 0.22),
        (neck_z + 0.006 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
        (head_z - 0.012 * s, nk_r * 0.98, -nk_r * 1.00, nk_r * 0.92, 0.66),
        (head_z + 0.016 * s, nk_r * 0.95, -nk_r * 0.94, nk_r * 0.90, 0.84),
        (head_z + 0.046 * s, nk_r * 0.86, -nk_r * 0.82, nk_r * 0.82, 1.00),  # deep inside jaw/cranium
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Compact 48-seg Collared Inner School Shirt & Tie Bib strictly INSIDE the track collar footprint!
    # (`rx <= 0.068*s`, `yb <= 0.064*s`, 5+ cm clear of armholes/shoulder blades -> zero walk poke-through!)
    z_v_apex = z_neck_rim - (0.095 if not is_male else 0.102) * s
    z_shirt_top = neck_z + 0.012 * s
    n_shirt_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    shirt_v_specs = [
        (0.00, z_v_apex - 0.022 * s, 0.036 * s, y_chest_v - 0.007 * s, 0.046 * s, 0),
        (0.20, z_v_apex - 0.004 * s, 0.048 * s, y_chest_v + 0.004 * s, 0.054 * s, 0),
        (0.42, z_v_apex + 0.020 * s, 0.058 * s, y_chest_v + 0.002 * s, 0.060 * s, 0),
        (0.64, z_v_apex + 0.048 * s, 0.066 * s, y_chest_v - 0.006 * s, 0.062 * s, 0),
        (0.80, neck_z - 0.012 * s,   0.066 * s, nk_r * 1.38,           0.060 * s, 0),
        (0.91, z_shirt_top - 0.005 * s, nk_r * 1.18, nk_r * 1.15,      nk_r * 1.10, 1),  # crisp school shirt collar rim
        (0.96, z_shirt_top,            nk_r * 1.16, nk_r * 1.13,       nk_r * 1.08, 2),  # collar crest
        (1.00, z_shirt_top - 0.005 * s, nk_r * 0.90, nk_r * 0.88,      nk_r * 0.84, 3),  # clean 90-deg inward return
    ]
    shirt_rings = []
    shirt_vs = []
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in shirt_v_specs:
        ring_t = []
        for iu in range(n_shirt_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_shirt_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.004 * s, ease_front=0.007 * s, ease_back=0.003 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.060 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Subtle front notch at the top of the collared shirt where the tie knot sits
            scoop = 0.010 * s * (max(0.0, cf) ** 2.0) * (f ** 1.4)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        shirt_rings.append(ring_t)
        shirt_vs.append(f)
    build_loft_mesh(
        f"{out_stem}_InnerShirt", shirt_rings, ZONE_INNER_SHIRT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=shirt_vs,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED TRACK JACKET + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.14),  # 0
        (0.008, z_hem,                 0.005 * s,  0.0, 0.0, 0.14),  # 1 ribbed hem
        (0.070, z_hem + 0.026 * s,     0.005 * s,  0.0, 0.0, 0.14),  # 2
        (0.132, z_rib_top - 0.003 * s, 0.005 * s,  0.0, 0.0, 0.16),  # 3
        (0.142, z_rib_top + 0.002 * s, 0.009 * s,  0.4, 0.25, 0.22), # 4 gentle blouson lip
        (0.175, z_rib_top + 0.018 * s, 0.013 * s,  0.8, 0.65, 0.24), # 5 blouson fullness
        (0.225, z_rib_top + 0.048 * s, 0.009 * s,  0.6, 0.55, 0.22), # 6
        (0.300, z_rib_top + 0.088 * s, 0.005 * s,  0.3, 0.40, 0.20), # 7 waist S-curve
        (0.400, z_rib_top + 0.138 * s, 0.003 * s,  0.12, 0.25, 0.18),# 8
        (0.520, z_rib_top + 0.195 * s, 0.003 * s,  0.0, 0.18, 0.18), # 9
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.10, 0.16), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.03),  # 14 <- armhole top
        (0.985, sh_z + 0.014 * s,      -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly OUTSIDE collar inner wall!
        (1.000, sh_z + 0.000 * s,      -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return tucked inside outer collar wall
    ]

    # Pre-compute top-thigh outer X so pelvis hip & jacket waistband flow smoothly without a hip notch!
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.008 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Measure shoulder collar width at ACTUAL shoulder height (sh_z + 0.016*s), NEVER at t=1.0 neck base!
    rx_sh_top = max(0.100 * s if not is_male else 0.112 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.142, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.003 * s if v_uv < 0.14 else 0.006 * s) * hem_w)
        if v_uv >= 0.94:
            # Keep open neckline strictly OUTSIDE TrackCollar's inner wall at EVERY azimuth!
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.008 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.012 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0030 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.68:
                # Crisp deep front V-opening framed by TrackCollar, exposing the collared shirt + tie cleanly!
                # Keep back neckline slightly higher (`sh_z + 0.008*s`) so TrackCollar overlaps it cleanly with ZERO gap!
                front_v = max(0.0, 1.0 - abs(math.sin(az))) ** 1.35 if math.cos(az) > 0 else 0.0
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.095 * s, (z_ring - (z_v_apex - 0.022 * s)))
                drop_b = max(0.016 * s, (z_ring - (sh_z + 0.008 * s)))
                t_top = _sstep(0.68, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric tracksuit sleeves + 3-ring rounded anime deltoid dome + white inner cuff peek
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
        # Concentric around bone centerline (`out_shift = 0`):
        #   v=0.000..0.068: crisp snug white inner shirt cuff peeking at wrist
        #   v=0.072..0.190: snug ribbed pine-green wrist cuff (~0.029-0.032 m)
        #   v=0.215..0.580: sporty relaxed blouson forearm (~0.049-0.052 m)
        #   v=0.820..0.945: 3-ring rounded anime deltoid dome curving smoothly down & out from collar
        slv_profile = [
            (p_el.lerp(p_wr, 1.005), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),  # tucked inner shirt cuff lip
            (p_el.lerp(p_wr, 0.995), 0.026 * s * k_m, 0.012, 0.0, 0.0, None),  # white shirt cuff rim
            (p_el.lerp(p_wr, 0.940), 0.027 * s * k_m, 0.065, 0.0, 0.0, None),  # top of white shirt cuff
            (p_el.lerp(p_wr, 0.925), 0.030 * s * k_m, 0.078, 0.0, 0.0, None),  # bottom of green ribbed cuff
            (p_el.lerp(p_wr, 0.855), 0.031 * s * k_m, 0.134, 0.0, 0.0, None),  # mid green ribbed cuff
            (p_el.lerp(p_wr, 0.785), 0.032 * s * k_m, 0.188, 0.0, 0.0, None),  # top of green ribbed cuff
            (p_el.lerp(p_wr, 0.755), 0.043 * s * k_m, 0.215, 0.4, 0.3, None),  # gather lip
            (p_el.lerp(p_wr, 0.695), 0.050 * s * k_m, 0.268, 0.7, 0.5, None),  # relaxed forearm blouson
            (p_el.lerp(p_wr, 0.590), 0.052 * s * k_m, 0.335, 0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.460), 0.049 * s * k_m, 0.405, 0.4, 0.35, None),
            (p_el.lerp(p_wr, 0.280), 0.046 * s * k_m, 0.485, 0.2, 0.25, None),
            (p_el,                   0.044 * s * k_m, 0.575, 0.15, 0.20, None),
            (p_sh.lerp(p_el, 0.720), 0.045 * s * k_m, 0.665, 0.10, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.046 * s * k_m, 0.745, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically down & out from v_levels[14]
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

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.188, depth=0.0055 * s
        )

    def w_tracksuit_whole(co: Vector, region: str) -> dict[str, float]:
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
        # Forearm-anchored wrist cuff: max 35% Wrist at bottom rim (65% Forearm / 35% Wrist)
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    jacket_obj = build_welded_top_with_sleeves(
        f"{out_stem}_TracksuitWhole",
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
        weight_fn=w_tracksuit_whole,
        taper_val=0.0,
    )
    # Suppress inverted-hull outlines on hidden top neckline return faces (v_uv >= 0.96)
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
    # 4. ONE CONTINUOUS CLOSED DOUBLE-WALLED TAILORED FOLDED-OPEN SPORT TRACK COLLAR
    # Snug retro athletic stand/folded polo-track collar hugging the neck cleanly (NOT a hood!):
    # outer pine shell folds neatly out onto clavicles with crisp white-trimmed front V-lapels
    # -> rolls over top rim with >= 10 mm wall thickness -> clean single-color pine-green inner wall!
    # -------------------------------------------------------------------------
    yf_v, _, _ = torso_jacket_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.16)
    y_v_apex = abs(yf_v)
    y_b_sh = abs(body.torso_bounds(sh_z + 0.01 * s)[1])
    rx_col_base = 0.084 * s if not is_male else 0.094 * s

    # (v_uv, z_front, z_side_lapel, z_back, rx, ry_f, ry_b, y_shift)
    collar_specs = [
        # Base contact ring hugging jacket shoulders & overlapping back neckline cleanly (ZERO white sliver!)
        (0.00, z_v_apex - 0.008 * s, sh_z + 0.014 * s, sh_z - 0.010 * s, rx_col_base + 0.005 * s, y_v_apex + 0.005 * s, y_b_sh + 0.012 * s, 0.000 * s),
        # Crisp folded outer collar resting neatly on the upper trapezius / clavicles (zero hood bulge!)
        (0.26, z_v_apex - 0.002 * s, sh_z + 0.024 * s, sh_z + 0.012 * s, rx_col_base + 0.014 * s, y_v_apex + 0.008 * s, y_b_sh + 0.011 * s, 0.000 * s),
        (0.52, z_v_apex + 0.004 * s, sh_z + 0.036 * s, sh_z + 0.030 * s, rx_col_base + 0.010 * s, y_v_apex + 0.009 * s, y_b_sh + 0.007 * s, 0.000 * s),
        # Crisp white-piped front V-lapel & neat snug stand-up back collar rim
        (0.68, z_v_apex + 0.010 * s, neck_z + 0.004 * s, neck_z + 0.018 * s, rx_col_base - 0.006 * s, y_v_apex + 0.007 * s, y_b_sh + 0.001 * s, 0.000 * s),
        (0.76, z_v_apex + 0.011 * s, neck_z + 0.012 * s, neck_z + 0.024 * s, 0.074 * s if not is_male else 0.082 * s, y_v_apex + 0.004 * s, 0.068 * s if not is_male else 0.074 * s, 0.000 * s),
        # Top rolled crest turning cleanly inward (>= 10 mm wall thickness -> zero Z-fighting!)
        (0.83, z_v_apex + 0.005 * s, neck_z + 0.006 * s, neck_z + 0.018 * s, 0.064 * s if not is_male else 0.072 * s, y_v_apex - 0.005 * s, 0.058 * s if not is_male else 0.064 * s, 0.000 * s),
        # Clean single-color pine-green inner wall descending neatly onto the collared inner shirt!
        (0.92, z_v_apex - 0.006 * s, sh_z + 0.020 * s, sh_z + 0.014 * s, 0.058 * s if not is_male else 0.064 * s, y_v_apex - 0.010 * s, 0.054 * s if not is_male else 0.060 * s, 0.000 * s),
        (1.00, z_v_apex - 0.018 * s, sh_z + 0.006 * s, sh_z + 0.002 * s, 0.052 * s if not is_male else 0.058 * s, y_v_apex - 0.014 * s, 0.050 * s if not is_male else 0.056 * s, 0.000 * s),
    ]
    collar_rings = []
    collar_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b, y_sh in collar_specs:
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                # Sharp athletic V-dip at front center (`az=0`) flaring up neatly to the folded shoulder lapels!
                # A linear rise at the zipper makes a V. Pull the outer
                # lip forward over each clavicle to form two folded points.
                across = abs(math.sin(az))
                w_v = (1.0 - across) ** 1.15
                point = max(0.0, 1.0 - abs(across - 0.766) / 0.30)
                fold = point * (1.0 - _sstep(0.26, 0.76, v_uv))
                z_cur = z_f * w_v + z_s * (1.0 - w_v) - 0.029 * s * fold
                rx_cur = rx_c + 0.019 * s * fold
                ry_cur = ry_f + s * (0.022 * fold + 0.013 * math.sin(2 * abs(az)))
            else:
                cb = -cf
                w_b = _sstep(0.05, 0.60, cb)
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                rx_cur = rx_c
                ry_cur = ry_b
            ring.append(Vector((math.sin(az) * rx_cur, -math.cos(az) * ry_cur + y_sh, z_cur)))
        collar_rings.append(ring)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_TrackCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    # Disable inverted-hull outlines on inner collar wall (v_uv >= 0.78) for clean single-color interior!
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_zone_min, v_zone_max = ZONE_COLLAR[1]
        v_cut = v_zone_min + (v_zone_max - v_zone_min) * (0.008 + 0.984 * 0.78)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # Audit: Verify ZERO TracksuitWhole vertices intrude strictly inside the TrackCollar inner opening!
    inner_r_check = 0.052 * s
    intruding = 0
    for v in jacket_obj.data.vertices:
        if v.co.z > z_v_apex + 0.008 * s:
            r_xy = math.hypot(v.co.x, v.co.y)
            if r_xy < inner_r_check:
                intruding += 1
    if intruding > 0:
        raise RuntimeError(f"{out_stem}: {intruding} TracksuitWhole vertices intruded inside TrackCollar opening!")

    # -------------------------------------------------------------------------
    # 5. Surface-Locked 3D Retro Silver Zipper Pull & Slanted Welt Pocket Bars
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_jacket(pt: Vector, offset: float) -> Vector:
        ok, loc, nrm, _fidx = jacket_obj.closest_point_on_mesh(pt)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if n_out.y > 0.0:
                n_out = Vector((0.0, -1.0, 0.0))
            return loc + n_out * offset
        return pt

    def transfer_weights_from(src_obj: bpy.types.Object, dst_obj: bpy.types.Object) -> None:
        dst_obj.vertex_groups.clear()
        for bn in bone_names:
            dst_obj.vertex_groups.new(name=bn)
        mod = dst_obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
        mod.object = src_obj
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        bpy.context.view_layer.objects.active = dst_obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Chunky retro metallic silver trapezoidal zipper pull right at the front V-apex!
    z_zp_top = z_v_apex + 0.005 * s
    z_zp_bot = z_v_apex - 0.042 * s
    yf_zp, _, _ = torso_jacket_bounds(0.5 * (z_zp_top + z_zp_bot), extra_pad=0.002 * s, waist_fill=0.18)
    w_top = (0.0110 if not is_male else 0.0125) * s
    w_bot = (0.0165 if not is_male else 0.0185) * s
    zp_back = (
        snap_to_jacket(Vector((-w_bot, yf_zp - 0.01 * s, z_zp_bot)), 0.0012 * s),
        snap_to_jacket(Vector(( w_bot, yf_zp - 0.01 * s, z_zp_bot)), 0.0012 * s),
        snap_to_jacket(Vector(( w_top, yf_zp - 0.01 * s, z_zp_top)), 0.0012 * s),
        snap_to_jacket(Vector((-w_top, yf_zp - 0.01 * s, z_zp_top)), 0.0012 * s),
    )
    zp_front = (
        snap_to_jacket(Vector((-w_bot, yf_zp - 0.01 * s, z_zp_bot)), 0.0058 * s),
        snap_to_jacket(Vector(( w_bot, yf_zp - 0.01 * s, z_zp_bot)), 0.0058 * s),
        snap_to_jacket(Vector(( w_top, yf_zp - 0.01 * s, z_zp_top)), 0.0058 * s),
        snap_to_jacket(Vector((-w_top, yf_zp - 0.01 * s, z_zp_top)), 0.0058 * s),
    )
    o_zip = build_box_panel(
        f"{out_stem}_ZipPull", zp_front, zp_back, ZONE_ZIP_PULL, outfit_col, mat,
        bone_names, w_chest_only, taper_val=0.20,
    )
    transfer_weights_from(jacket_obj, o_zip)

    # Subtle 3D slanted welt pocket bars on lower front left & right of track jacket
    z_wp_bot = z_rib_top + 0.022 * s
    z_wp_top = z_rib_top + (0.105 if not is_male else 0.114) * s
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        az_top = sgn * math.radians(36.0)
        az_bot = sgn * math.radians(42.0)
        az_w = math.radians(3.4)
        yf_t, yb_t, rx_t = torso_jacket_bounds(z_wp_top, extra_pad=0.005 * s, waist_fill=0.22)
        yf_b, yb_b, rx_b = torso_jacket_bounds(z_wp_bot, extra_pad=0.009 * s, waist_fill=0.22)
        p_bl = Vector((*body.eval_torso_xy(az_bot - az_w, yf_b - 0.01 * s, yb_b, rx_b + 0.01 * s), z_wp_bot))
        p_br = Vector((*body.eval_torso_xy(az_bot + az_w, yf_b - 0.01 * s, yb_b, rx_b + 0.01 * s), z_wp_bot))
        p_tr = Vector((*body.eval_torso_xy(az_top + az_w, yf_t - 0.01 * s, yb_t, rx_t + 0.01 * s), z_wp_top))
        p_tl = Vector((*body.eval_torso_xy(az_top - az_w, yf_t - 0.01 * s, yb_t, rx_t + 0.01 * s), z_wp_top))
        wp_back = tuple(snap_to_jacket(p, 0.0005 * s) for p in (p_bl, p_br, p_tr, p_tl))
        wp_front = tuple(snap_to_jacket(p, 0.0040 * s) for p in (p_bl, p_br, p_tr, p_tl))
        o_wp = build_box_panel(
            f"{out_stem}_WeltPocket_{tag}", wp_front, wp_back, ZONE_WELT_POCKET, outfit_col, mat,
            bone_names, w_torso, taper_val=0.35,
        )
        transfer_weights_from(jacket_obj, o_wp)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED FULL-LENGTH TRACK PANTS MANIFOLD (`n_pw=24, M=12, K=11`, pinned `u=0.50`)
    # Full-length retro school track pants for BOTH Female & Male per Resolute Spirit reference!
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
            ease_x=0.010 * s - top_tuck,
            ease_front=0.005 * s - top_tuck,
            ease_back=0.014 * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0012 * s * math.cos(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # K = 11 crotch saddle bridge -> two exact 24-vert leg loops (`12 + 11 + 1 = 24`)
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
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

        # Straight-tapered retro school track pants (sleeker on female, slightly roomier on male):
        # - Bottom hem tucked -1.4 cm cleanly inside sneaker collar (`p_ft.z - 0.014*s`) at 100% Foot
        # - Trim front ease (`ef = 0.005..0.010*s`) + relaxed rear slack (`eb = 0.014..0.030*s`)
        # - Gentle soft ankle break over sneaker collar (`p_ft.z + 0.045..0.115*s`)
        # - Dense ~1.8 cm upper-hip rings (`z_crotch - 0.018`, `-0.036`, `-0.056`) for smooth walk arcs!
        ex_m = 1.00 if not is_male else 1.18
        eb_m = 1.00 if not is_male else 1.16
        z_leg_min = p_ft.z - 0.014 * s
        z_leg_span = max(0.10, z_crotch - z_leg_min)
        # Compute v_uv strictly proportional to physical height `(z_l - z_leg_min) / z_leg_span`
        # so upper-thigh geometric double diamonds have ZERO vertical squash or distortion!
        track_levels_raw = [
            (p_ft.z - 0.014 * s,        0.005 * s,          0.005 * s,          0.005 * s,          0.00, 0.00),
            (p_ft.z + 0.010 * s,        0.013 * s * ex_m,   0.011 * s,          0.012 * s * eb_m,   0.00, 0.00),
            (p_ft.z + 0.034 * s,        0.019 * s * ex_m,   0.014 * s,          0.020 * s * eb_m,   0.35, 0.25),
            (p_ft.z + 0.068 * s,        0.024 * s * ex_m,   0.016 * s,          0.026 * s * eb_m,   0.65, 0.50),
            (p_ft.z + 0.112 * s,        0.025 * s * ex_m,   0.015 * s,          0.028 * s * eb_m,   0.60, 0.45),
            (p_ft.z + 0.172 * s,        0.021 * s * ex_m,   0.012 * s,          0.024 * s * eb_m,   0.40, 0.25),
            (p_kn.lerp(p_ft, 0.42).z,   0.017 * s * ex_m,   0.010 * s,          0.021 * s * eb_m,   0.30, 0.15),
            (p_kn.z - 0.032 * s,        0.015 * s * ex_m,   0.009 * s,          0.019 * s * eb_m,   0.35, 0.18),
            (p_kn.z + 0.004 * s,        0.016 * s * ex_m,   0.0095 * s,         0.020 * s * eb_m,   0.40, 0.15),
            (p_kn.z + 0.048 * s,        0.014 * s * ex_m,   0.0085 * s,         0.019 * s * eb_m,   0.25, 0.08),
            (p_th.lerp(p_kn, 0.58).z,   0.011 * s * ex_m,   0.0070 * s,         0.018 * s * eb_m,   0.18, 0.00),
            (p_th.lerp(p_kn, 0.42).z,   0.009 * s * ex_m,   0.0058 * s,         0.016 * s * eb_m,   0.10, 0.00),
            (z_crotch - 0.056 * s,      0.008 * s * ex_m,   0.0052 * s,         0.015 * s,          0.05, 0.00),
            (z_crotch - 0.036 * s,      0.008 * s * ex_m,   0.0050 * s,         0.014 * s,          0.02, 0.00),
            (z_crotch - 0.018 * s,      0.008 * s * ex_m,   0.0050 * s,         0.014 * s,          0.00, 0.00),
        ]
        track_levels = [
            (z_l, ex, ef, eb, _clamp01((z_l - z_leg_min) / z_leg_span), d_w, z_w)
            for (z_l, ex, ef, eb, d_w, z_w) in track_levels_raw
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave, z_wave in track_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                w_r = 0.0030 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.5 if sgn > 0 else -0.5))
                    + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                )
                dz = 0.0032 * s * z_wave * math.sin(4.0 * a + 0.6)
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Single C1-continuous Hips -> Thigh ramp (`z_hem + 0.014*s -> z_crotch - 0.125*s`)
        # with shared `lat_eff` across `z_crotch`!
        z_hip_hi = z_hem + 0.014 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.005 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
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

    build_welded_bottoms(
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
    # 7. Crisp Retro White & Cool-Grey Athletic School Sneakers (`100% Foot`)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.130 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.052 * s * k_sh, 0.150 * s * k_sh, 0.053 * s * k_sh, 0.10),
            (0.028 * s, 0.054 * s * k_sh, 0.154 * s * k_sh, 0.055 * s * k_sh, 0.28),
            (0.044 * s, 0.051 * s * k_sh, 0.138 * s * k_sh, 0.053 * s * k_sh, 0.46),
            (0.062 * s, 0.048 * s * k_sh, 0.105 * s * k_sh, 0.051 * s * k_sh, 0.68),
            (0.082 * s, 0.045 * s * k_sh, 0.072 * s * k_sh, 0.048 * s * k_sh, 0.86),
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

    # -------------------------------------------------------------------------
    # 8. Post-Build Limb Bone-Weight Symmetry Audit (assert Left == Right > 0!)
    # -------------------------------------------------------------------------
    limb_pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    sym_audit: dict[str, dict[str, int]] = {}
    for lb, rb in limb_pairs:
        l_cnt = 0
        r_cnt = 0
        for obj in outfit_col.objects:
            if obj.type != "MESH" or obj.name.endswith("_BaseSkin"):
                continue
            lg = obj.vertex_groups.get(lb)
            rg = obj.vertex_groups.get(rb)
            for v in obj.data.vertices:
                for g in v.groups:
                    if lg and g.group == lg.index and g.weight > 1e-4:
                        l_cnt += 1
                    elif rg and g.group == rg.index and g.weight > 1e-4:
                        r_cnt += 1
        sym_audit[lb.replace("Left", "")] = {"Left": l_cnt, "Right": r_cnt}
        if l_cnt == 0 or l_cnt != r_cnt:
            raise RuntimeError(f"{out_stem}: bone-weight symmetry failed for {lb}/{rb}: Left={l_cnt}, Right={r_cnt}")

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
        "collarIntrusion": intruding,
        "limbSymmetry": sym_audit,
    }


def main() -> None:
    results = [
        build_resolute_spirit_body("woman", "blue-cream"),
        build_resolute_spirit_body("man", "blue-cream-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "blue-cream", "built": results}))


if __name__ == "__main__":
    main()
