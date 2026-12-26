"""Dedicated Phase 2 High-Craft Authoring Script: Scary Cat (slot: `olive-charcoal`, v1).

Faithfully translates BOTH Scary Cat reference targets (Manekina & Manekin) into Blender 5.3
+ crisp 2048x2048 HoYoverse-style soft-cloth cel atlases using `anime_body.py`, `anime_cloth.py`,
and `anime_garment_mesh.py`:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/olive-charcoal.blend`
                               + `blender/anime-people/outfits/olive-charcoal_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/olive-charcoal-man.blend`
                               + `blender/anime-people/outfits/olive-charcoal-man_atlas.png`

Key Visual & Structural Features (obeying all 6 Phase 2 Acceptance Criteria):
  1. Anatomical S-Curve (`AnimeBodyProfile`) with ribcage strictly narrower than `LeftArm.x`
     for clean arm-torso separation during Idle & Medium walk.
  2. Continuous welded manifold `TeeWhole` (`build_welded_top_with_sleeves`, 24-vert armholes
     welded 1-to-1 to concentric 24-seg short sleeves with 3-ring rounded anime deltoid domes)
     and welded bifurcated `BottomsWhole` (`build_welded_bottoms`, exact 1:1 `du_pelvis == du_leg`
     with asserted `Left == Right > 0` limb symmetry).
  3. Authentic Scary Cat layered streetwear silhouette:
     - Relaxed matte charcoal-black heavy-jersey graphic street tee with crisp off-white
       Cat-Skull & Crossed-Fishbone chest print + purple woven streetwear hem label.
     - Layered pale mint-sage inner tee peeking at the rolled crewneck collar, short sleeve
       cuffs, and lower hem (with thin lilac-lavender accent peek strip).
     - Female: angled side-knotted tee hem with surface-snapped 3D knot & draped fabric ties,
       dark leather choker + golden cat-head pendant, sculpted 3D pleated slate-teal A-line
       mini-skirt with scalloped dark hem trim (over welded modesty undershorts), sleek bare
       legs, striped street crew socks, and chunky dark streetwear sneakers.
     - Male: relaxed drop-hem graphic tee, surface-snapped pale-silver cord necklace + tapered
       street dog-tag pendant, relaxed tapered slate-teal street trousers with seamless charcoal
       & pale-mint outer side stripes + pooled ankle cuffs, surface-snapped matte-charcoal waist
       cords, and chunky streetwear sneakers.
  4. Zero headwear/ears (hairstyles remain 100% modular). 36-seg `NeckSkin` capped at `0.88 Head`,
     rolled crewneck collars turning 90 deg inward, sleek concentric `BareArm` joining hands
     cleanly at wrists, and tactile cotton-jersey weave + HoYoverse cel folds.

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_olive_charcoal.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/olive-charcoal.blend
  npm run blender:inspect -- blender/anime-people/outfits/olive-charcoal-man.blend
  npm run blender:export-outfit -- --outfit olive-charcoal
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


PAL = {
    # Matte heavy-jersey charcoal-black tee (lifted charcoal, never flat dead plastic black!)
    "tee_lit": hex_rgb("#393845"),
    "tee_mid": hex_rgb("#26252F"),
    "tee_shd": hex_rgb("#181720"),
    "tee_ink": hex_rgb("#0D0C12"),
    "tee_int": hex_rgb("#1D1C25"),
    # Layered pale mint-sage inner tee (collar, sleeve cuff peek, lower hem peek)
    "mint_lit": hex_rgb("#D0E4DF"),
    "mint_mid": hex_rgb("#B6CFCA"),
    "mint_shd": hex_rgb("#8AA6A1"),
    "mint_ink": hex_rgb("#49605C"),
    # Signature lilac-lavender hem trim & woven streetwear patch
    "lilac_lit": hex_rgb("#B7A5DF"),
    "lilac_mid": hex_rgb("#8D78C4"),
    "lilac_shd": hex_rgb("#645198"),
    "lilac_ink": hex_rgb("#281F42"),
    # Crisp off-white Cat-Skull & Crossed-Fishbone chest print
    "gfx_white": hex_rgb("#E8EAEF"),
    "gfx_shd": hex_rgb("#C4C8D2"),
    "gfx_ink": hex_rgb("#121118"),
    # Female dark leather choker + golden cat-head pendant
    "choker_dark": hex_rgb("#2B2228"),
    "choker_lit": hex_rgb("#483A43"),
    "gold_lit": hex_rgb("#F6DF9F"),
    "gold_mid": hex_rgb("#E0BA68"),
    "gold_shd": hex_rgb("#A67D35"),
    "gold_ink": hex_rgb("#463010"),
    # Male pale-silver cord necklace + street dog-tag pendant
    "silver_lit": hex_rgb("#F4F6FB"),
    "silver_mid": hex_rgb("#D5DAE6"),
    "silver_shd": hex_rgb("#9AA3B8"),
    "silver_ink": hex_rgb("#353B4B"),
    # Slate-teal pleated skirt (Female) & relaxed tapered street trousers (Male)
    "bot_lit": hex_rgb("#4E6F84"),
    "bot_mid": hex_rgb("#375266"),
    "bot_shd": hex_rgb("#243948"),
    "bot_ink": hex_rgb("#15222D"),
    "bot_trim": hex_rgb("#1A2936"),
    "bot_under": hex_rgb("#222833"),
    "stripe_dark": hex_rgb("#1A222E"),
    # Waist cords & side-knot ties
    "cord_dark": hex_rgb("#292832"),
    "cord_lit": hex_rgb("#403E4E"),
    "cord_ink": hex_rgb("#111017"),
    # Crew socks & chunky streetwear sneakers
    "sock_white": hex_rgb("#F2F4F8"),
    "sock_shd": hex_rgb("#CFD6E1"),
    "shoe_sole": hex_rgb("#F1F3F7"),
    "shoe_tread": hex_rgb("#1C1D25"),
    "shoe_upper": hex_rgb("#2A2B35"),
    "shoe_slate": hex_rgb("#3B5569"),
    "shoe_mint": hex_rgb("#B4CECA"),
    "shoe_lilac": hex_rgb("#8E7AC6"),
}

# Right-half UV layout (u_local in [0, 1] maps to atlas u in [0.5, 1.0]; v_bl in [0, 1])
ZONE_TORSO = ((0.00, 1.00), (0.62, 1.00))
ZONE_SLEEVE = ((0.00, 0.58), (0.44, 0.62))
ZONE_INNER_MINT = ((0.58, 0.79), (0.44, 0.62))
ZONE_SKIN_NECK = ((0.79, 1.00), (0.44, 0.53))
ZONE_SKIN_ARM = ((0.79, 1.00), (0.53, 0.62))
ZONE_PELVIS = ((0.00, 1.00), (0.33, 0.44))
ZONE_BOTTOM = ((0.00, 1.00), (0.12, 0.33))
ZONE_TRIM_TIE = ((0.00, 0.10), (0.00, 0.12))
ZONE_TRIM_NECK = ((0.10, 0.20), (0.00, 0.12))
ZONE_TRIM_PEND = ((0.20, 0.28), (0.00, 0.12))
ZONE_SOCK = ((0.28, 0.50), (0.00, 0.12))
ZONE_SHOE = ((0.50, 1.00), (0.00, 0.12))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF Graphic Primitives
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


def _sd_ellipse(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    nx = (px - cx) / max(1e-6, rx)
    ny = (py - cy) / max(1e-6, ry)
    r = np.sqrt(nx * nx + ny * ny)
    return (r - 1.0) * min(rx, ry)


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


def _smin(a: np.ndarray, b: np.ndarray, k: float = 0.06) -> np.ndarray:
    h = np.clip(0.5 + 0.5 * (b - a) / max(1e-6, k), 0.0, 1.0)
    return b * (1.0 - h) + a * h - k * h * (1.0 - h)


def _draw_scary_cat_graphic(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
) -> None:
    """Render the iconic Scary Cat wide round cat-skull + bold crossed-fishbone chest graphic!"""
    lx = (u_grid - cx) / scale_u
    ly = (v_grid - cy) / scale_v

    # 1. Stylized Round Cute-Spooky Cat Skull (ly in [-0.22, +0.86])
    # Rounded dome + plump cat cheeks with a clear curved U-dip between two distinct cat ears!
    d_head = _sd_ellipse(lx, ly, 0.0, 0.16, 0.68, 0.37)
    d_chk_l = _sd_ellipse(lx, ly, -0.42, 0.04, 0.32, 0.24)
    d_chk_r = _sd_ellipse(lx, ly, 0.42, 0.04, 0.32, 0.24)
    d_jaw_l = _sd_ellipse(lx, ly, -0.28, -0.11, 0.15, 0.14)
    d_jaw_r = _sd_ellipse(lx, ly, 0.28, -0.11, 0.15, 0.14)
    d_face = _smin(d_head, np.minimum(d_chk_l, d_chk_r), k=0.08)
    d_face = _smin(d_face, np.minimum(d_jaw_l, d_jaw_r), k=0.06)

    # Distinct pointed-rounded triangular cat ears leaving a clear curved crown dip at lx=0!
    d_ear_l = _sd_polygon(lx, ly, [(-0.64, 0.20), (-0.50, 0.82), (-0.15, 0.44)]) - 0.055
    d_ear_r = _sd_polygon(lx, ly, [(0.64, 0.20), (0.50, 0.82), (0.15, 0.44)]) - 0.055
    d_skull = _smin(d_face, np.minimum(d_ear_l, d_ear_r), k=0.045)

    # Subtle gentle dip right between the ears so top crown reads as a cute rounded cat dome!
    d_crown_dip = _sd_ellipse(lx, ly, 0.0, 0.68, 0.19, 0.09)
    d_skull = np.maximum(d_skull, -d_crown_dip)

    # Crisp arched center snout/jaw notch flanked by two cute rounded cheek-fang lobes
    d_notch = _sd_ellipse(lx, ly, 0.0, -0.24, 0.24, 0.17)
    d_skull = np.maximum(d_skull, -d_notch)

    # Cute rounded cat-like triangular eye sockets (3-vertex rounded triangles matching refs!)
    d_eye_l = _sd_polygon(lx, ly, [(-0.46, 0.06), (-0.33, 0.29), (-0.15, 0.10)]) - 0.048
    d_eye_r = _sd_polygon(lx, ly, [(0.46, 0.06), (0.33, 0.29), (0.15, 0.10)]) - 0.048
    d_eyes = np.minimum(d_eye_l, d_eye_r)

    # Crisp inner ear fold crease arcs
    d_ear_line_l = _sd_segment(lx, ly, -0.60, 0.34, -0.32, 0.62) - 0.015
    d_ear_line_r = _sd_segment(lx, ly, 0.60, 0.34, 0.32, 0.62) - 0.015
    d_ear_lines = np.minimum(d_ear_line_l, d_ear_line_r)

    # 2. Bold Crossed Fishbones (+20% larger & punchier matching both refs!)
    d_sp1 = _sd_segment(lx, ly, -0.60, -0.42, 0.40, -0.84) - 0.058
    d_sp2 = _sd_segment(lx, ly, 0.60, -0.42, -0.40, -0.84) - 0.058

    # Bold rounded triangular fish-head arrow tips at upper-left & upper-right ends
    d_fh_l = _sd_polygon(lx, ly, [(-0.82, -0.38), (-0.46, -0.28), (-0.56, -0.56)]) - 0.042
    d_fh_r = _sd_polygon(lx, ly, [(0.82, -0.38), (0.46, -0.28), (0.56, -0.56)]) - 0.042

    # Crisp forked fish-tail chevrons at bottom-right & bottom-left ends
    d_ft_r = np.minimum(
        _sd_segment(lx, ly, 0.38, -0.82, 0.59, -0.77) - 0.048,
        _sd_segment(lx, ly, 0.38, -0.82, 0.40, -0.98) - 0.048,
    )
    d_ft_l = np.minimum(
        _sd_segment(lx, ly, -0.38, -0.82, -0.59, -0.77) - 0.048,
        _sd_segment(lx, ly, -0.38, -0.82, -0.40, -0.98) - 0.048,
    )

    # Crisp perpendicular fishbone rib ticks along each crossed spine
    d_ribs = np.full_like(lx, 1e6, dtype=np.float32)
    for sx in (-1.0, 1.0):
        for t_r in (0.30, 0.68):
            ax_r = sx * (-0.60 + t_r * 1.00)
            ay_r = -0.42 - t_r * 0.42
            px_n, py_n = 0.39, sx * 0.92
            d_t = _sd_segment(lx, ly, ax_r - px_n * 0.115, ay_r - py_n * 0.115,
                              ax_r + px_n * 0.115, ay_r + py_n * 0.115) - 0.032
            d_ribs = np.minimum(d_ribs, d_t)

    d_bones = np.minimum(
        np.minimum(d_sp1, d_sp2),
        np.minimum(np.minimum(d_fh_l, d_fh_r), np.minimum(np.minimum(d_ft_l, d_ft_r), d_ribs)),
    )

    d_all = np.minimum(d_skull, d_bones)

    aa = 0.014
    # Crisp dark ink halo around graphic so it reads razor-sharp against lit matte charcoal
    blend_rgb(buf, 1.0 - smoothstep(0.036 - aa, 0.036 + aa, d_all), PAL["gfx_ink"])
    # Main crisp off-white screenprint fill
    fill_mask = 1.0 - smoothstep(-aa, aa, d_all)
    blend_rgb(buf, fill_mask, PAL["gfx_white"])
    # Subtle soft print shading along lower cheek/jaw edge of skull
    shd_band = fill_mask * (1.0 - smoothstep(-0.22, 0.08, ly)) * 0.32
    blend_rgb(buf, shd_band, PAL["gfx_shd"])
    # Punch crisp dark eye sockets + inner ear fold lines
    eye_mask = 1.0 - smoothstep(-aa, aa, d_eyes)
    ear_line_mask = (1.0 - smoothstep(-aa, aa, d_ear_lines)) * fill_mask
    blend_rgb(buf, np.maximum(eye_mask, ear_line_mask * 0.85), PAL["gfx_ink"])


def _draw_woven_purple_patch(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    hw: float,
    hh: float,
) -> None:
    """Render the signature purple rectangular streetwear woven label sewn near the front hem!"""
    dx = np.abs(u_grid - cx) - hw
    dy = np.abs(v_grid - cy) - hh
    d_box = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2) + np.minimum(np.maximum(dx, dy), 0.0)
    aa = 0.0022
    # Crisp dark stitched border
    blend_rgb(buf, 1.0 - smoothstep(0.0035 - aa, 0.0035 + aa, d_box), PAL["lilac_ink"])
    in_p = 1.0 - smoothstep(-aa, aa, d_box)
    blend_rgb(buf, in_p, PAL["lilac_mid"])
    # Subtle top bevel highlight + bottom shadow inside woven label
    blend_rgb(buf, in_p * smoothstep(cy, cy + hh, v_grid) * 0.40, PAL["lilac_lit"])
    blend_rgb(buf, in_p * smoothstep(cy, cy - hh, v_grid) * 0.35, PAL["lilac_shd"])
    # Crisp miniature off-white streetwear typography bar + cat-ear icon inside label!
    d_txt1 = _sd_segment(u_grid, v_grid, cx - hw * 0.62, cy + hh * 0.08, cx - hw * 0.20, cy + hh * 0.08) - hh * 0.24
    d_txt2 = _sd_segment(u_grid, v_grid, cx - hw * 0.05, cy - hh * 0.05, cx + hw * 0.62, cy - hh * 0.05) - hh * 0.20
    d_bar = _sd_segment(u_grid, v_grid, cx - hw * 0.58, cy - hh * 0.35, cx + hw * 0.58, cy - hh * 0.35) - hh * 0.10
    d_logo = np.minimum(np.minimum(d_txt1, d_txt2), d_bar)
    blend_rgb(buf, (1.0 - smoothstep(-0.0012, 0.0012, d_logo)) * in_p, PAL["gfx_white"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_olive_charcoal_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Scary Cat soft-cloth cel atlas."""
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
    # ZONE A: Black Graphic Street Tee Torso (heavy cotton jersey + Scary Cat motif + folds)
    # u=0.50 front center, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft matte-jersey form shading (lifted upper-chest/shoulder sheen + side depth)
    chest_sheen = smoothstep(0.28, 0.90, v) * (1.0 - smoothstep(0.12, 0.36, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.08, 0.30, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.72) * 0.58, PAL["tee_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.22, v)
    blend_rgb(sub, side_ao * 0.62, PAL["tee_shd"])

    # Soft ribbed neckline collar band along top of black tee (v in [0.925, 1.00])
    neck_rib = smoothstep(0.922, 0.935, v)
    blend_rgb(sub, neck_rib * 0.45, PAL["tee_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.928))) * 0.88, PAL["tee_ink"])
    # Subtle drop-shoulder tailored stitch seams
    for ax, ay, bx, by in [
        (0.41, 0.96, 0.275, 0.70),
        (0.59, 0.96, 0.725, 0.70),
        (0.09, 0.96, 0.225, 0.70),
        (0.91, 0.96, 0.775, 0.70),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.010), (bx, by),
                        width=0.0028, ink_rgb=PAL["tee_ink"], ink_strength=0.78)

    # Tonal five-sided patch pocket with a turned lip and a small woven tab.
    x = np.abs(u - 0.592)
    bottom = 0.49 + 0.70 * x
    panel = (1 - smoothstep(0.054, 0.057, x)) * smoothstep(bottom, bottom + 0.005, v)
    panel *= 1 - smoothstep(0.691, 0.696, v)
    blend_rgb(sub, panel * 0.70, PAL["tee_lit"])
    seam = np.minimum(0.054 - x, np.minimum(v - bottom, 0.691 - v))
    blend_rgb(sub, panel * (1 - smoothstep(0.002, 0.006, seam)), PAL["tee_ink"])
    blend_rgb(sub, panel * (1 - smoothstep(0.001, 0.004, np.abs(v - 0.664))), PAL["tee_shd"])
    tab = (1 - smoothstep(0.009, 0.011, np.abs(u - 0.626))) * (1 - smoothstep(0.011, 0.014, np.abs(v - 0.678)))
    blend_rgb(sub, tab, PAL["mint_shd"])

    # 4. AUTHENTIC HOYOVERSE HEAVY-JERSEY COTTON FOLDS (painted OVER graphic via luminance modulation!)
    # Diagonal armpit-to-chest tension folds
    paint_cel_fold(sub, u, v, (0.285, 0.68), (0.335, 0.60), (0.390, 0.50),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.55, highlight_strength=0.38, ink_strength=0.72,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.715, 0.68), (0.665, 0.60), (0.610, 0.50),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.55, highlight_strength=0.38, ink_strength=0.72,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.300, 0.48), (0.340, 0.37), (0.385, 0.25),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.20, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.700, 0.48), (0.660, 0.37), (0.615, 0.25),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.20, 1.20, 1.24))

    if not is_male:
        # Female: radiating tension pleats pulling across lower front/side toward the LEFT-HIP KNOT (u ~ 0.74, v ~ 0.14)!
        paint_cel_fold(sub, u, v, (0.74, 0.16), (0.62, 0.15), (0.48, 0.17),
                       shadow_width=0.028, highlight_width=0.020, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.62, highlight_strength=0.42, ink_strength=0.78,
                       ink_rgb=PAL["tee_ink"], shadow_tint=(0.60, 0.60, 0.68), highlight_tint=(1.26, 1.26, 1.30))
        paint_cel_fold(sub, u, v, (0.73, 0.22), (0.61, 0.24), (0.50, 0.28),
                       shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.66,
                       ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
        paint_cel_fold(sub, u, v, (0.76, 0.16), (0.85, 0.18), (0.94, 0.22),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0026,
                       shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.36, ink_strength=0.70,
                       ink_rgb=PAL["tee_ink"], shadow_tint=(0.62, 0.62, 0.68), highlight_tint=(1.24, 1.24, 1.28))
    else:
        # Male: relaxed boxy street-tee diagonal lower hem drape folds (matching Manekin ref!)
        paint_cel_fold(sub, u, v, (0.33, 0.24), (0.44, 0.18), (0.56, 0.14),
                       shadow_width=0.026, highlight_width=0.018, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.36, ink_strength=0.68,
                       ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
        paint_cel_fold(sub, u, v, (0.68, 0.30), (0.62, 0.21), (0.55, 0.13),
                       shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.62,
                       ink_rgb=PAL["tee_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.20, 1.20, 1.24))

    # Back shoulder-blade & lower-back drape creases
    paint_cel_fold(sub, u, v, (0.21, 0.66), (0.15, 0.54), (0.09, 0.38),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0025,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.79, 0.66), (0.85, 0.54), (0.91, 0.38),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0025,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.34, ink_strength=0.68,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.045, v_top=0.22, num_pleats=7, phase_offset=0.6,
        shadow_strength=0.34, highlight_strength=0.26, ink_rgb=PAL["tee_ink"],
        shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.18, 1.18, 1.22), ink_strength=0.40,
    )

    # Crisp double-needle bottom tee hem stitch (v in [0.00, 0.055])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(v - 0.052))) * 0.72, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.90, PAL["tee_ink"])

    # Soft heavy-jersey cotton weave grain (zero plastic gloss!)
    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=190.0, weave_freq_v=150.0, fleece_mottle=0.018, seed=19)

    # =========================================================================
    # ZONE B: Short Sleeves — Black Jersey (v=[0.22..1.00]) + Layered Pale Mint Cuff Peek (v=[0.00..0.22])!
    # u=0.50 = OUTER LATERAL ARM; v=0.00 = bottom inner mint cuff -> v=1.00 = shoulder armhole
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0

    # Broad matte cotton highlight along outer upper sleeve + inner armpit shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.24, 0.88, v)
    blend_rgb(sub, outer_hi * 0.58, PAL["tee_lit"])
    inner_arm = 1.0 - smoothstep(0.06, 0.26, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.62, PAL["tee_shd"])

    # Soft short-sleeve drape folds
    paint_cel_fold(sub, u, v, (0.14, 0.74), (0.28, 0.56), (0.42, 0.36),
                   shadow_width=0.042, highlight_width=0.030, ink_width=0.0042,
                   shadow_side=-1.0, shadow_strength=0.55, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))
    paint_cel_fold(sub, u, v, (0.86, 0.74), (0.72, 0.56), (0.58, 0.36),
                   shadow_width=0.042, highlight_width=0.030, ink_width=0.0042,
                   shadow_side=1.0, shadow_strength=0.55, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.22, 1.22, 1.26))

    # Twin-needle stitch line on black outer sleeve hem right above the mint inner cuff!
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.285))) * 0.68, PAL["tee_ink"])

    # Layered Pale Mint-Sage Inner Short-Sleeve Cuff Peek (v in [0.00, 0.225])!
    in_mint_cuff = 1.0 - smoothstep(0.220, 0.232, v)
    blend_rgb(sub, in_mint_cuff, PAL["mint_mid"])
    blend_rgb(sub, in_mint_cuff * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.45, PAL["mint_lit"])
    blend_rgb(sub, in_mint_cuff * inner_arm * 0.52, PAL["mint_shd"])
    # Contact overhang shadow cast by the black outer sleeve onto the top of the mint inner cuff!
    cuff_ao = smoothstep(0.155, 0.225, v) * in_mint_cuff
    blend_rgb(sub, cuff_ao * 0.62, PAL["mint_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.013, np.abs(v - 0.226)), PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, v)) * 0.85, PAL["mint_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=120.0, weave_freq_v=90.0, fleece_mottle=0.015, seed=37)

    # =========================================================================
    # ZONE C: Layered Inner Pale Mint-Sage Collar & Hem Peek (with thin lilac upper hem strip!)
    # v in [0.55..1.00]: Clean single-color pale mint-sage ribbed crewneck collar
    # v in [0.00..0.55]: Layered lower hem (lilac-lavender top band v=[0.36..0.52] + mint lower hem v=[0.00..0.36])
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_MINT)
    sub[..., :3] = PAL["mint_mid"]
    sub[..., 3] = 1.0
    # Upper collar sub-zone (v >= 0.54): clean single-color soft pale mint-sage jersey (zero zigzag!)
    in_col = smoothstep(0.54, 0.56, v)
    blend_rgb(sub, in_col, PAL["mint_lit"])
    # Subtle soft shading ONLY on outer lower collar edge; interior return stays clean single-color!
    blend_rgb(sub, smoothstep(0.56, 0.64, v) * (1.0 - smoothstep(0.68, 0.78, v)) * 0.32, PAL["mint_shd"])

    # Lower undershirt hem sub-zone (v < 0.54): lilac accent band + pale mint hem!
    in_hem = 1.0 - in_col
    in_lilac = smoothstep(0.355, 0.370, v) * (1.0 - smoothstep(0.520, 0.540, v))
    blend_rgb(sub, in_lilac, PAL["lilac_mid"])
    blend_rgb(sub, in_lilac * (1.0 - smoothstep(0.10, 0.38, np.abs(u - 0.50))) * 0.38, PAL["lilac_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.362))) * in_hem * 0.82, PAL["lilac_ink"])
    # Contact cast shadow on mint lower hem right under black tee / lilac strip
    blend_rgb(sub, smoothstep(0.28, 0.362, v) * (1.0 - smoothstep(0.362, 0.372, v)) * 0.48, PAL["mint_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, v)) * 0.82, PAL["mint_ink"])
    # Gentle soft hem pleats on lower mint hem
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.01, v_top=0.34, num_pleats=8, phase_offset=0.2,
        shadow_strength=0.28, highlight_strength=0.22, ink_rgb=PAL["mint_ink"],
        shadow_tint=(0.82, 0.84, 0.86), highlight_tint=(1.08, 1.08, 1.10), ink_strength=0.30,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=41)

    # =========================================================================
    # ZONE D: Warm Anime Skin Swatches (Neck/Legs + BareArm blending seamlessly to BaseSkin Hand!)
    # =========================================================================
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.945, 0.871, 0.839)
    skin_chin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)
    # Sample actual BaseSkin hand/wrist pixels from base mannequin atlas (u in [0.008, 0.052], v in [0.092, 0.132])
    # so BareArm transitions seamlessly into BaseSkin hands in front, side, AND back views!
    wrist_patch = src_arr[int(0.092 * sh):int(0.132 * sh), int(0.008 * sw):int(0.052 * sw), :]
    valid_wr = (wrist_patch[..., 3] > 0.95) & (wrist_patch[..., 0] > 0.72) & (wrist_patch[..., 1] > 0.62)
    if np.any(valid_wr):
        w_med = np.median(wrist_patch[valid_wr, :3], axis=0)
        skin_wrist = (float(w_med[0]), float(w_med[1]), float(w_med[2]))
    else:
        skin_wrist = (0.945, 0.805, 0.780)
    skin_wrist_back = (skin_wrist[0] * 0.975, skin_wrist[1] * 0.945, skin_wrist[2] * 0.945)

    sub, u, v = zone_slice(ZONE_SKIN_NECK)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.68, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_chin_shd)

    sub, u, v = zone_slice(ZONE_SKIN_ARM)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Smoothly blend bottom 35% (wrist end v->0) to exact sampled BaseSkin hand/wrist RGB!
    t_wr_col = 1.0 - smoothstep(0.00, 0.36, v)
    blend_rgb(sub, t_wr_col, skin_wrist)
    # Subtle matching back-of-wrist tint (u near 0.25/0.75 rear side) for seamless back.png transition
    back_wr = (1.0 - smoothstep(0.00, 0.22, v)) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.25)))
    blend_rgb(sub, back_wr * 0.55, skin_wrist_back)
    slv_ao = smoothstep(0.78, 0.98, v) * 0.42
    blend_rgb(sub, slv_ao, skin_chin_shd)

    # =========================================================================
    # ZONE E1: Pelvis / Upper Hip Zone
    # Female: dark slate-charcoal modesty undershorts; Male: slate-teal trousers upper hip + side stripe!
    # =========================================================================
    STRIPE_DARK_HW = 0.092
    STRIPE_MINT_HW = 0.036

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["bot_under"]
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, np.abs(u - 0.50))) * 0.30, PAL["bot_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=140.0, weave_freq_v=70.0, fleece_mottle=0.012, seed=51)
    else:
        sub[..., :3] = PAL["bot_mid"]
        hip_hi = (
            (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
            + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
        )
        blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, PAL["bot_lit"])
        back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
        blend_rgb(sub, back_hi * 0.30, PAL["bot_lit"])
        crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
        blend_rgb(sub, crotch_ao * 0.42, PAL["bot_shd"])

        # Front fly seam + crotch Y-tension folds + slanted pockets
        paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.12),
                        width=0.0032, ink_rgb=PAL["bot_ink"], ink_strength=0.78)
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.36, ink_strength=0.56,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.64, 0.66, 0.72), highlight_tint=(1.18, 1.20, 1.22))
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                       shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.36, ink_strength=0.56,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.64, 0.66, 0.72), highlight_tint=(1.18, 1.20, 1.22))
        paint_seam_line(sub, u, v, (0.395, 0.88), (0.380, 0.62), (0.370, 0.34),
                        width=0.0032, ink_rgb=PAL["bot_ink"], ink_strength=0.72)
        paint_seam_line(sub, u, v, (0.605, 0.88), (0.620, 0.62), (0.630, 0.34),
                        width=0.0032, ink_rgb=PAL["bot_ink"], ink_strength=0.72)

        # Continuous outer-hip dark-navy + pale-mint-sage side stripe (matches Manekin ref 1:1!)
        for u_hip in (0.25, 0.75):
            du_h = np.abs(u - u_hip)
            dark_h = 1.0 - smoothstep(STRIPE_DARK_HW, STRIPE_DARK_HW + 0.008, du_h)
            mint_h = 1.0 - smoothstep(STRIPE_MINT_HW, STRIPE_MINT_HW + 0.008, du_h)
            blend_rgb(sub, dark_h, PAL["stripe_dark"])
            blend_rgb(sub, mint_h, PAL["mint_mid"])
        # Back seat seam & soft curved creases
        paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                        width=0.0032, ink_rgb=PAL["bot_ink"], ink_strength=0.72)
        paint_cel_fold(sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.62, highlight_strength=0.36, ink_strength=0.68,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.62, 0.64, 0.70), highlight_tint=(1.18, 1.20, 1.22))
        paint_cel_fold(sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                       shadow_side=1.0, shadow_strength=0.62, highlight_strength=0.36, ink_strength=0.68,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.62, 0.64, 0.70), highlight_tint=(1.18, 1.20, 1.22))
        apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=160.0, weave_freq_v=75.0, fleece_mottle=0.018, seed=55)

    # =========================================================================
    # ZONE E2: Lower Bottoms — Pleated Slate-Teal Mini-Skirt (Female) vs.
    #          Relaxed Tapered Slate-Teal Street Trousers w/ Charcoal+Mint Stripe (Male)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["bot_mid"]
    sub[..., 3] = 1.0

    if not is_male:
        # FEMALE: Iconic Slate-Teal Pleated Street Mini-Skirt (matching Scary Cat Manekina!)
        # 14 crisp accordion knife-pleats around u in [0, 1] matching 3D geometry pleat peaks/valleys!
        n_pleats = 14.0
        phase = (u * n_pleats) % 1.0
        # Knife-pleat cel shading: crisp lit outer face -> soft mid -> deep shadow valley -> razor ink fold!
        lit_face = smoothstep(0.08, 0.32, phase) * (1.0 - smoothstep(0.55, 0.80, phase))
        shd_valley = 1.0 - smoothstep(0.04, 0.22, np.minimum(phase, 1.0 - phase))
        ink_crease = 1.0 - smoothstep(0.00, 0.055, np.minimum(phase, 1.0 - phase))
        blend_rgb(sub, lit_face * 0.58 * smoothstep(0.05, 0.75, v), PAL["bot_lit"])
        blend_rgb(sub, shd_valley * 0.72, PAL["bot_shd"])
        blend_rgb(sub, ink_crease * 0.86, PAL["bot_ink"])

        # Top waistband overhang shadow cast by the layered mint undershirt hem
        blend_rgb(sub, smoothstep(0.76, 0.98, v) * 0.50, PAL["bot_shd"])

        # Iconic Scary Cat WAVY SCALLOPED DARK TRIM BAND near skirt bottom hem (v in [0.05, 0.19])!
        wave_v = 0.115 + 0.026 * np.sin(u * n_pleats * math.pi * 2.0 + math.pi * 0.5)
        d_wave = np.abs(v - wave_v)
        blend_rgb(sub, 1.0 - smoothstep(0.018, 0.028, d_wave), PAL["bot_trim"])
        # Subtle second thin dark stitch line right at bottom hem edge
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, v)) * 0.90, PAL["bot_ink"])

        # Soft diagonal cel drape creases across front & back skirt panels
        paint_cel_fold(sub, u, v, (0.34, 0.78), (0.38, 0.48), (0.41, 0.18),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.42,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.14, 1.16, 1.18))
        paint_cel_fold(sub, u, v, (0.66, 0.78), (0.62, 0.48), (0.59, 0.18),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.42,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.14, 1.16, 1.18))
        apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=180.0, weave_freq_v=140.0, fleece_mottle=0.016, seed=63)
    else:
        # MALE: Relaxed Tapered Slate-Teal Street Trousers (matching Scary Cat Manekin!)
        inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
        blend_rgb(sub, inner_leg * 0.62, PAL["bot_shd"])

        front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
        back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
        blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34), PAL["bot_lit"])

        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["bot_ink"])

        # Exact 1:1 matching outer side stripe (charcoal-navy border + pale mint-sage center strip!)
        in_leg_body = smoothstep(0.068, 0.078, v)
        du_side = np.abs(u - 0.50)
        dark_band = (1.0 - smoothstep(STRIPE_DARK_HW, STRIPE_DARK_HW + 0.008, du_side)) * in_leg_body
        mint_stripe = (1.0 - smoothstep(STRIPE_MINT_HW, STRIPE_MINT_HW + 0.008, du_side)) * in_leg_body
        blend_rgb(sub, dark_band, PAL["stripe_dark"])
        blend_rgb(sub, mint_stripe, PAL["mint_mid"])

        # Subtle cargo/street knee seam stitch + soft HoYoverse trouser folds OVER the stripes!
        paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                       shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.52,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.68, 0.70, 0.76), highlight_tint=(1.16, 1.18, 1.20))
        paint_cel_fold(sub, u, v, (0.93, 0.53), (0.80, 0.50), (0.66, 0.47),
                       shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.68, 0.70, 0.76), highlight_tint=(1.16, 1.18, 1.20))
        paint_cel_fold(sub, u, v, (0.88, 0.44), (0.77, 0.46), (0.67, 0.48),
                       shadow_width=0.026, highlight_width=0.020, ink_width=0.0022,
                       shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.26, ink_strength=0.40,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.14, 1.15, 1.18))
        paint_cel_fold(sub, u, v, (0.07, 0.51), (0.24, 0.48), (0.43, 0.50),
                       shadow_width=0.040, highlight_width=0.028, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.66, 0.68, 0.74), highlight_tint=(1.16, 1.18, 1.20))
        # Lower-shin street drape folds pooling softly over the ankle cuff
        paint_cel_fold(sub, u, v, (0.08, 0.24), (0.48, 0.21), (0.92, 0.25),
                       shadow_width=0.042, highlight_width=0.034, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.36, ink_strength=0.54,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.70, 0.72, 0.78), highlight_tint=(1.16, 1.18, 1.20))
        paint_cel_fold(sub, u, v, (0.14, 0.15), (0.56, 0.13), (0.94, 0.16),
                       shadow_width=0.038, highlight_width=0.032, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.58,
                       ink_rgb=PAL["bot_ink"], shadow_tint=(0.68, 0.70, 0.76), highlight_tint=(1.15, 1.17, 1.20))
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.074, v_top=0.22, num_pleats=8, phase_offset=0.25,
            shadow_strength=0.42, highlight_strength=0.30, ink_rgb=PAL["bot_ink"],
            shadow_tint=(0.70, 0.72, 0.78), highlight_tint=(1.14, 1.16, 1.18), ink_strength=0.46,
        )
        # Sleek dark ribbed ankle cuff (v in [0.00, 0.074])
        ank_cuff = 1.0 - smoothstep(0.070, 0.078, v)
        blend_rgb(sub, ank_cuff, PAL["bot_shd"])
        ak_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.10, 0.85, ak_wave) * ank_cuff * 0.42, PAL["bot_mid"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, ak_wave) * ank_cuff * 0.68, PAL["bot_ink"])
        blend_rgb(sub, smoothstep(0.045, 0.074, v) * ank_cuff * 0.62, PAL["bot_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.074))) * 0.90, PAL["bot_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.025, weave_freq_u=150.0, weave_freq_v=180.0, fleece_mottle=0.020, seed=67)

    # =========================================================================
    # ZONE F: 3D Trims (Side Knot / Waist Cords, Choker / Necklace, Pendant), Crew Socks & Chunky Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TRIM_TIE)
    sub[..., :3] = PAL["cord_dark"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.38, np.abs(u - 0.50))) * 0.48, PAL["cord_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.minimum(u, 1.0 - u))) * 0.70, PAL["cord_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=45.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=71)

    sub, u, v = zone_slice(ZONE_TRIM_NECK)
    sub[..., 3] = 1.0
    if not is_male:
        # Dark leather choker with subtle top/bottom edge highlight + center gold clasp dot
        sub[..., :3] = PAL["choker_dark"]
        blend_rgb(sub, smoothstep(0.35, 0.75, v) * 0.48, PAL["choker_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, np.minimum(v, 1.0 - v))) * 0.75, PAL["tee_ink"])
    else:
        # Pale-silver streetwear necklace cord
        sub[..., :3] = PAL["silver_mid"]
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.55, PAL["silver_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.12, np.minimum(u, 1.0 - u))) * 0.65, PAL["silver_ink"])

    sub, u, v = zone_slice(ZONE_TRIM_PEND)
    sub[..., 3] = 1.0
    if not is_male:
        # Golden cat-head pendant (bright metallic anime cel sheen!)
        sub[..., :3] = PAL["gold_mid"]
        blend_rgb(sub, smoothstep(0.35, 0.90, v) * (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.44))) * 0.72, PAL["gold_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.32, v)) * 0.58, PAL["gold_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.08, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.78, PAL["gold_ink"])
    else:
        # Crisp silver-white street dog-tag pendant
        sub[..., :3] = PAL["silver_lit"]
        blend_rgb(sub, (1.0 - smoothstep(0.12, 0.44, v)) * 0.38, PAL["silver_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.09, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.78, PAL["silver_ink"])

    # Crew Socks (Off-white ribbed knit + charcoal, pale-mint-sage & thin lilac street bands!)
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.26, PAL["sock_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.038, np.abs(v - 0.85)), PAL["tee_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.038, np.abs(v - 0.75)), PAL["mint_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.015, 0.026, np.abs(v - 0.67)), PAL["lilac_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.55, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=79)

    # Chunky Streetwear Sneakers (Dark Charcoal + Slate-Teal + Mint-Sage + Lilac Accent + Chunky White Midsole)
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_upper"]
    sub[..., 3] = 1.0
    # Chunky off-white streetwear midsole + dark rubber tread
    blend_rgb(sub, 1.0 - smoothstep(0.32, 0.34, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.085, 0.102, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.33)), PAL["tee_ink"])
    # Sculpted chunky midsole bumper groove + lilac midsole tab pop!
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.21))) * 0.32, PAL["tee_ink"])
    lilac_pod = (1.0 - smoothstep(0.06, 0.08, np.abs(u - 0.24))) * smoothstep(0.15, 0.18, v) * (1.0 - smoothstep(0.26, 0.29, v))
    lilac_pod2 = (1.0 - smoothstep(0.06, 0.08, np.abs(u - 0.76))) * smoothstep(0.15, 0.18, v) * (1.0 - smoothstep(0.26, 0.29, v))
    blend_rgb(sub, np.maximum(lilac_pod, lilac_pod2), PAL["shoe_lilac"])

    # Layered slate-teal toe mudguard & heel counter + crisp pale-mint-sage side swoop
    mudguard = (1.0 - smoothstep(0.20, 0.24, np.abs(u - 0.50))) * smoothstep(0.33, 0.35, v) * (1.0 - smoothstep(0.56, 0.60, v))
    heel_pan = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.33, 0.35, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, np.maximum(mudguard, heel_pan), PAL["shoe_slate"])
    swoop = (
        smoothstep(0.40, 0.44, v) * (1.0 - smoothstep(0.54, 0.58, v))
        * smoothstep(0.18, 0.22, np.abs(u - 0.50)) * (1.0 - smoothstep(0.39, 0.43, np.abs(u - 0.50)))
    )
    blend_rgb(sub, swoop, PAL["shoe_mint"])
    # Crisp white tongue + charcoal laces + pale mint-sage padded collar lip
    tongue = (1.0 - smoothstep(0.10, 0.12, np.abs(u - 0.50))) * smoothstep(0.56, 0.60, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.64, 0.72, 0.80):
        dl = _sd_segment(u, v, 0.41, lv, 0.59, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["tee_ink"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_mint"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.85))) * (1.0 - tongue) * 0.85, PAL["tee_ink"])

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
# Clean 3D Geometry & Exact Anatomical Weighting Helpers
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
    taper_val: float = 0.20,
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


def build_extruded_pendant(
    name: str,
    outline_2d: list[tuple[float, float]],
    center: Vector,
    normal: Vector,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp 3D beveled solid pendant from a 2D (x, z) silhouette."""
    nrm = normal.normalized()
    up_ref = Vector((0.0, 0.0, 1.0))
    right_ax = up_ref.cross(nrm)
    if right_ax.length_squared < 1e-8:
        right_ax = Vector((1.0, 0.0, 0.0))
    else:
        right_ax.normalize()
    up_ax = nrm.cross(right_ax).normalized()
    if up_ax.z < 0.0:
        up_ax = -up_ax
        right_ax = -right_ax

    xs = [p[0] for p in outline_2d]
    zs = [p[1] for p in outline_2d]
    min_x, max_x = min(xs), max(xs)
    min_z, max_z = min(zs), max(zs)
    span_x = max(1e-6, max_x - min_x)
    span_z = max(1e-6, max_z - min_z)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    n = len(outline_2d)
    front_v = []
    back_v = []
    for x2, z2 in outline_2d:
        base_p = center + right_ax * x2 + up_ax * z2
        front_v.append(bm.verts.new(base_p + nrm * (0.5 * thickness)))
        back_v.append(bm.verts.new(base_p - nrm * (0.5 * thickness)))

    c_front = bm.verts.new(center + nrm * (0.62 * thickness))
    c_back = bm.verts.new(center - nrm * (0.52 * thickness))

    def pt_uv(x2: float, z2: float) -> tuple[float, float]:
        return zone_uv((x2 - min_x) / span_x, (z2 - min_z) / span_z, zone)

    uv_mid = zone_uv(0.5, 0.5, zone)
    for i in range(n):
        ni = (i + 1) % n
        # Front cap triangle
        f1 = bm.faces.new((front_v[i], front_v[ni], c_front))
        uvs1 = (pt_uv(*outline_2d[i]), pt_uv(*outline_2d[ni]), uv_mid)
        for lp, uv in zip(f1.loops, uvs1):
            lp[uv_layer].uv = uv
            lp[taper_layer].uv = (1.0, 1.0 - taper_val)
        # Back cap triangle
        f2 = bm.faces.new((back_v[ni], back_v[i], c_back))
        uvs2 = (pt_uv(*outline_2d[ni]), pt_uv(*outline_2d[i]), uv_mid)
        for lp, uv in zip(f2.loops, uvs2):
            lp[uv_layer].uv = uv
            lp[taper_layer].uv = (1.0, 1.0 - taper_val)
        # Rim quad
        f3 = bm.faces.new((back_v[i], back_v[ni], front_v[ni], front_v[i]))
        for lp in f3.loops:
            lp[uv_layer].uv = zone_uv(0.5, 0.15, zone)
            lp[taper_layer].uv = (1.0, 1.0 - taper_val)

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
# Main Garment Assembly for Scary Cat (`olive-charcoal` Female & Male)
# -----------------------------------------------------------------------------

def build_olive_charcoal_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "olive-charcoal"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_olive_charcoal_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "olive-charcoal"),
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

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so boy/girl refits (which delete only Head > 0.92 inside u<=0.50)
        # NEVER chop off NeckSkin!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep Head + Hands/Wrists; cull Chest/Hips/Arms/Legs/Feet)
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
            # Keep only ~0.8 cm distal wrist stub overlapping seamlessly into BareArm!
            if c.z > p_wr_l.z + 0.008 * s:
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin + Rolled Pale-Mint Inner Collar
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.014 if not is_male else 0.008)
    z_hem = hips_z - (0.050 if not is_male else 0.072) * s
    z_neck_rim = neck_z + 0.004 * s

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

    def torso_tee_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.28) -> tuple[float, float, float]:
        """Draped relaxed streetwear tee bounds keeping ribcage strictly inside LeftArm.x!"""
        ease_x = (0.008 if not is_male else 0.009) * s + extra_pad
        ease_f = (0.010 if not is_male else 0.012) * s + extra_pad
        ease_b = (0.011 if not is_male else 0.013) * s + extra_pad
        yf, yb, rx = body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)
        # Strictly guarantee ribcage/waist rx stays inside LeftArm.x so dropped arms never clip!
        if z < sh_z - 0.030 * s:
            max_rib_rx = abs(p_sh_l.x) - (0.004 if not is_male else 0.006) * s
            if z > hips_z + 0.025 * s:
                rx = min(rx, max_rib_rx)
        return (yf, yb, rx)

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.068 * s, -0.064 * s, 0.062 * s, 0.00),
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
        f"{out_stem}_NeckSkin", nk_rings, ZONE_SKIN_NECK, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Layer 2: Sleek Flat Layered Pale Mint-Sage Rolled Crewneck Collar (`InnerCollar`, 48 segs)
    # Stands +3.5 mm outside NeckSkin then turns 90 deg inward into NeckSkin (zero zigzag, clean
    # single-color mint interior, slim smooth flat rib nested cleanly inside TeeWhole's neckline!).
    z_col_top = neck_z + (0.004 if not is_male else 0.008) * s
    z_col_bot = sh_z - 0.030 * s
    n_col_u = 48
    # (v_uv_in_mint_zone, z, rx_cap, yf_cap, yb_cap, rim_mode)
    col_specs = [
        (0.56, z_col_bot,             0.056 * s, 0.072 * s, 0.048 * s, 0),  # strictly inside TeeWhole!
        (0.66, sh_z - 0.008 * s,      0.060 * s, 0.076 * s, 0.048 * s, 0),  # smooth chest backing under black scoop
        (0.76, neck_z - 0.016 * s,    nk_r * 1.44, nk_r * 1.46, nk_r * 1.18, 1),  # sleek mint collar base inside black scoop
        (0.86, z_col_top - 0.006 * s, nk_r * 1.24, nk_r * 1.24, nk_r * 1.14, 1),  # slim outer mint rib (zero side nubs!)
        (0.92, z_col_top - 0.002 * s, nk_r * 1.18, nk_r * 1.18, nk_r * 1.10, 1),  # upper outer roll
        (0.96, z_col_top,             nk_r * 1.13, nk_r * 1.11, nk_r * 1.05, 2),  # top crest (+3.5 mm outside NeckSkin)
        (1.00, z_col_top - 0.005 * s, nk_r * 0.88, nk_r * 0.86, nk_r * 0.84, 3),  # clean 90-deg inward return into NeckSkin
    ]
    col_rings = []
    col_vs = []
    for v_uv, z_c, rx_cap, yf_cap, yb_cap, rmode in col_specs:
        ring_c = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            if rmode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z_c, ease_x=-0.004 * s, ease_front=0.002 * s, ease_back=-0.004 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Gentle anime scoop at front collarbone so pale-mint band frames the neck cleanly!
            scoop_amt = (0.022 if not is_male else 0.017) * s
            scoop = scoop_amt * (max(0.0, cf) ** 1.45) * _sstep(0.56, 0.88, v_uv)
            ring_c.append(Vector((x_p, y_p, z_c - scoop)))
        col_rings.append(ring_c)
        col_vs.append(v_uv)

    inner_col_obj = build_loft_mesh(
        f"{out_stem}_InnerCollar", col_rings, ZONE_INNER_MINT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=0.35, v_coords=col_vs,
    )
    # Suppress inverted-hull outlines on the inner 90-deg return ring so neck collar interior is razor clean!
    uv0_ic = inner_col_obj.data.uv_layers.get("UVMap")
    uv1_ic = inner_col_obj.data.uv_layers.get("OutlineTaper")
    if uv0_ic is not None and uv1_ic is not None:
        v_z0, v_z1 = ZONE_INNER_MINT[1]
        v_ic_cut = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.955)
        for poly in inner_col_obj.data.polygons:
            if max(uv0_ic.data[li].uv.y for li in poly.loop_indices) >= v_ic_cut:
                for li in poly.loop_indices:
                    uv1_ic.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED GRAPHIC STREET TEE + SHORT SLEEVES MANIFOLD (`TeeWhole`)
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.012 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    n_u = 48
    # Rings 10..14 (4 vertical steps) x 8 cols -> 2*(4+8) = 24-vert armhole matching 24-seg short sleeve!
    # Natural downward anime trapezius slope from collar (neck_z) down to armhole top (iv=14, sh_z+0.011*s)
    # so shoulders curve gracefully with ZERO boxy 90-degree coat-hanger shelf!
    v_levels = [
        (0.000, z_hem + 0.005 * s,     -0.002 * s, 0.0, 0.0, 0.26),  # 0 tucked bottom return lip
        (0.012, z_hem,                  0.011 * s, 0.6, 0.5, 0.30),  # 1 relaxed bottom street hem
        (0.065, z_hem + 0.025 * s,      0.011 * s, 0.6, 0.5, 0.30),  # 2
        (0.145, z_hem + 0.060 * s,      0.009 * s, 0.5, 0.5, 0.29),  # 3
        (0.240, z_hem + 0.100 * s,      0.007 * s, 0.4, 0.4, 0.28),  # 4
        (0.340, z_hem + 0.142 * s,      0.005 * s, 0.3, 0.4, 0.26),  # 5 lumbar waist S-curve
        (0.440, z_hem + 0.186 * s,      0.004 * s, 0.2, 0.3, 0.24),  # 6
        (0.540, z_hem + 0.230 * s,      0.003 * s, 0.1, 0.2, 0.22),  # 7 mid-chest (graphic center)
        (0.600, sh_z - 0.114 * s,       0.002 * s, 0.0, 0.15, 0.18), # 8
        (0.640, sh_z - 0.094 * s,       0.002 * s, 0.0, 0.10, 0.15), # 9
        (0.680, sh_z - 0.074 * s,       0.001 * s, 0.0, 0.06, 0.12), # 10 <- armhole bottom (armpit!)
        (0.755, sh_z - 0.044 * s,       0.001 * s, 0.0, 0.0, 0.08),  # 11
        (0.830, sh_z - 0.018 * s,       0.000 * s, 0.0, 0.0, 0.05),  # 12
        (0.895, sh_z + 0.001 * s,      -0.001 * s, 0.0, 0.0, 0.02),  # 13
        (0.945, sh_z + 0.015 * s,      -0.002 * s, 0.0, 0.0, 0.00),  # 14 <- armhole top (sloping down toward deltoid!)
        (0.980, neck_z - 0.003 * s,    -0.001 * s, 0.0, 0.0, 0.00),  # 15 sleek black crewneck collar rim nested around mint rib
        (1.000, neck_z - 0.008 * s,    -0.004 * s, 0.0, 0.0, 0.00),  # 16 clean 90-deg inward collar return onto InnerCollar
    ]

    torso_rings = []
    torso_vs = []
    for iv_idx, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_tee_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        # Keep relaxed lower tee hem cleanly outside the hip/skirt waistband (+15 mm female, +10 mm male)
        if v_uv <= 0.30:
            hem_w = 1.0 - _sstep(0.05, 0.30, v_uv)
            hem_clear = (0.016 if not is_male else 0.011) * s
            rx = max(rx, x_outer_top_leg + hem_clear * hem_w)
            if not is_male:
                yf = min(yf, body.torso_bounds(z_ring)[0] - (0.022 * s) * hem_w)
                yb = max(yb, body.torso_bounds(z_ring)[1] + (0.026 * s) * hem_w)
            else:
                yb = max(yb, body.torso_bounds(z_ring)[1] + (0.023 * s) * hem_w)
        # Sleek open black tee neckline nested smoothly around the pale-mint InnerCollar rib!
        if iv_idx == 15:
            rx = nk_r * (1.56 if not is_male else 1.58)
            yf = -nk_r * (1.60 if not is_male else 1.62)
            yb = nk_r * (1.38 if not is_male else 1.38)
        elif iv_idx == 16:
            rx = nk_r * (1.28 if not is_male else 1.30)
            yf = -nk_r * (1.30 if not is_male else 1.32)
            yb = nk_r * (1.16 if not is_male else 1.16)

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            sf = math.sin(az)
            w_mod = (
                0.0032 * s * wave_amt * (0.65 * math.cos(6.0 * az + 0.5) + 0.35 * math.sin(9.0 * az))
                + 0.0022 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(sf) ** 0.7)
            )
            if iv_idx in (15, 16):
                w_mod = 0.0
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            # Gentle monotonic trapezius slope from collar (sh_z+0.022) -> armhole top (sh_z+0.011)
            # with ZERO dip below the outer deltoid dome!
            if iv_idx in (12, 13, 14):
                t_sh_slope = (iv_idx - 11) / 3.0
                z_cur -= (0.005 if not is_male else 0.006) * s * (abs(sf) ** 1.35) * t_sh_slope
            # Smoothly scoop front black neckline across upper chest rings (v_uv > 0.76 -> 1.00)
            if v_uv > 0.76:
                t_neck = _sstep(0.76, 0.980, v_uv)
                scoop_blk = (0.038 if not is_male else 0.032) * s
                z_cur -= scoop_blk * (max(0.0, cf) ** 1.65) * t_neck
                z_cur -= 0.006 * s * (max(0.0, -cf) ** 1.6) * t_neck
            elif v_uv < 0.28:
                # Signature Scary Cat angled hem!
                t_hem = 1.0 - _sstep(0.01, 0.28, v_uv)
                if not is_male:
                    knot_pull = _sstep(-0.2, 0.95, sf)
                    z_cur += 0.036 * s * knot_pull * t_hem
                    z_cur += 0.0035 * s * math.sin(5.0 * az + 0.4) * t_hem
                else:
                    z_cur += 0.014 * s * (-sf) * t_hem
                    z_cur -= max(0.0, -cf) * 0.006 * s * t_hem
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric short sleeves with layered pale-mint inner cuff peek + 3-ring deltoid dome!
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

        k_m = 1.06 if is_male else 1.00
        # Concentric relaxed short street-tee sleeve with natural sloping 3-ring rounded anime deltoid dome:
        #   idx 0..3: pale-mint inner short-sleeve cuff peeking ~1.8 cm below black outer cuff (v_uv 0.00..0.22)
        #   idx 4..8: relaxed drop-shoulder black short sleeve (v_uv 0.23..0.72)
        #   idx 9..11: 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from collar (zero 90-deg shelf!)
        slv_profile = [
            # Inner mint cuff inward return toward bare arm (zero hollow gap when viewed from below!)
            (p_sh.lerp(p_el, 0.775), 0.034 * s * k_m, 0.000, 0.0, 0.0, None),
            # Pale mint inner cuff bottom rim
            (p_sh.lerp(p_el, 0.785), 0.047 * s * k_m, 0.040, 0.2, 0.1, None),
            # Pale mint inner cuff mid
            (p_sh.lerp(p_el, 0.735), 0.048 * s * k_m, 0.135, 0.2, 0.1, None),
            # Step-in right under black outer sleeve hem
            (p_sh.lerp(p_el, 0.695), 0.047 * s * k_m, 0.218, 0.0, 0.0, None),
            # Crisp 3D step-out to relaxed black outer short-sleeve hem (+5 mm proud over mint cuff!)
            (p_sh.lerp(p_el, 0.690), 0.0525 * s * k_m, 0.235, 0.4, 0.3, None),
            (p_sh.lerp(p_el, 0.625), 0.0515 * s * k_m, 0.340, 0.45, 0.3, None),
            (p_sh.lerp(p_el, 0.545), 0.0495 * s * k_m, 0.470, 0.35, 0.25, None),
            (p_sh.lerp(p_el, 0.460), 0.0475 * s * k_m, 0.600, 0.20, 0.18, None),
            (p_sh.lerp(p_el, 0.375), 0.0460 * s * k_m, 0.720, 0.10, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from sloping trapezius
            # (zero saddle dip between neck and deltoid, zero boxy 90-degree corner!)
            (p_sh.lerp(p_el, 0.300), 0.0445 * s * k_m, 0.815, 0.0, 0.0, Vector((-sgn * 0.34, 0.0, 0.940)).normalized()),
            (p_sh + Vector((sgn * 0.005 * s, -0.002 * s, -0.046 * s)), 0.0440 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.60, 0.0, 0.800)).normalized()),
            (p_sh + Vector((-sgn * 0.014 * s, -0.003 * s, -0.036 * s)), 0.0445 * s * k_m, 0.948, 0.0, 0.0, Vector((-sgn * 0.84, 0.0, 0.543)).normalized()),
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
            # Subtle inner-biceps ease (~15%) so dropped arms stay cleanly clear of ribcage!
            inner_ease = _sstep(0.18, 0.42, v_uv) * (1.0 - _sstep(0.76, 0.88, v_uv))
            # Sleek anatomical deltoid depth (0.96 -> 1.04, zero front/back puff in side.png!)
            deltoid_fwd_scale = 0.96 + 0.08 * _sstep(0.80, 0.95, v_uv)
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0018 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * deltoid_fwd_scale))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.235, depth=0.0036 * s, short=True
        )

    def w_tee_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, df, lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        tf = (co - pel).dot(df) / lf
        if tu < 0.36:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.36, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.36, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        if tf < -0.18:
            return {f"{side_name}Arm": 1.0}
        t_el = _sstep(-0.18, 0.18, tf)
        return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}

    tee_obj = build_welded_top_with_sleeves(
        f"{out_stem}_TeeWhole",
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
        weight_fn=w_tee_whole,
        taper_val=0.0,
    )
    # Disable inverted-hull outlines on tucked collar return ring (v_uv >= 0.985) & inner sleeve cuff return!
    uv0_tw = tee_obj.data.uv_layers.get("UVMap")
    uv1_tw = tee_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.980)
        (su0, su1), (sv0, sv1) = ZONE_SLEEVE
        u_s_max = 0.5 + 0.5 * su1
        v_slv_ret = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.032)
        for poly in tee_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if max(vs_p) >= v_top_cut:
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)
            elif max(us_p) <= u_s_max + 1e-4 and min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= v_slv_ret:
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. Sleek Concentric Anatomical Bare Arms (`BareArm_Left`, `BareArm_Right`)
    #    Seamless transition from inside short sleeve -> elbow -> forearm -> BaseSkin Hand!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        psh, pel, pwr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if psh.x >= 0.0 else -1.0
        # Measured exact mannequin wrist radii: woman 0.0170 m, man 0.0204 m (0.0187 * s)
        r_arm_scale = 1.15 if is_male else 1.00
        arm_profile = [
            # Tucked cleanly inside BaseSkin wrist stub (exact radius match!)
            (pel.lerp(pwr, 1.015), 0.0168 * s * r_arm_scale, 0.00),
            (pel.lerp(pwr, 0.960), 0.0172 * s * r_arm_scale, 0.04),
            (pel.lerp(pwr, 0.820), 0.0195 * s * r_arm_scale, 0.14),
            (pel.lerp(pwr, 0.600), 0.0226 * s * r_arm_scale, 0.28),
            (pel.lerp(pwr, 0.340), 0.0246 * s * r_arm_scale, 0.44),
            (pel.lerp(pwr, 0.120), 0.0252 * s * r_arm_scale, 0.56),
            (pel,                  0.0256 * s * r_arm_scale, 0.62),
            (psh.lerp(pel, 0.850), 0.0272 * s * r_arm_scale, 0.72),
            (psh.lerp(pel, 0.680), 0.0298 * s * r_arm_scale, 0.84),
            (psh.lerp(pel, 0.480), 0.0322 * s * r_arm_scale, 0.94),
            (psh.lerp(pel, 0.340), 0.0325 * s * r_arm_scale, 1.00),  # tucked well inside short sleeve!
        ]
        n_au = 20
        pts_a = [x[0] for x in arm_profile]
        a_rings = []
        a_vs = []
        for i, (pt, rad, v_uv) in enumerate(arm_profile):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.15)).normalized()
            out_ax = (out_pref - tang * out_pref.dot(tang)).normalized()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            ring = []
            for iu in range(n_au):
                ang = -math.pi + (2.0 * math.pi * iu) / float(n_au)
                ring.append(pt + out_ax * (math.cos(ang) * rad) + fwd_ax * (math.sin(ang) * rad * 0.96))
            a_rings.append(ring)
            a_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, psh_=psh, pel_=pel, du_=du, lu_=lu, df_=df, lf_=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel_).dot(df_) / lf_
                if tf < -0.16:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.16:
                    t_el = _sstep(-0.16, 0.16, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.84:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.84, 1.00, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", a_rings, ZONE_SKIN_ARM, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0, v_coords=a_vs,
        )

    # -------------------------------------------------------------------------
    # 5. Layered Undershirt Lower Hem Peek (`InnerHem`: Lilac Accent Strip + Pale Mint Hem!)
    #    Strictly inside TeeWhole above z_hem, strictly outside BottomsWhole/PleatedSkirt below z_hem!
    # -------------------------------------------------------------------------
    z_ih_bot = z_hem - (0.025 if not is_male else 0.032) * s
    z_ih_top = z_hem + 0.038 * s
    ih_levels = [
        (0.00, z_ih_bot + 0.003 * s,  0.001 * s),
        (0.04, z_ih_bot,              0.006 * s),
        (0.22, z_ih_bot + 0.016 * s,  0.005 * s),
        (0.36, z_hem - 0.004 * s,     0.003 * s),  # transition into lilac accent strip
        (0.46, z_hem + 0.010 * s,    -0.002 * s),  # tucked strictly inside TeeWhole!
        (0.53, z_ih_top,             -0.006 * s),  # well inside TeeWhole (zero poke-through!)
    ]
    ih_rings = []
    ih_vs = []
    for v_uv, z_ih, pad in ih_levels:
        yf, yb, rx = torso_tee_bounds(z_ih, extra_pad=pad, waist_fill=0.25)
        t_low = 1.0 - _sstep(0.34, 0.52, v_uv)
        if not is_male:
            # Cleanly outside PleatedSkirt upper waist (+18 mm front / +20 mm back) while staying inside TeeWhole (+22/+26)!
            rx = max(rx, x_outer_top_leg + 0.010 * s * t_low)
            yf = min(yf, body.torso_bounds(z_ih)[0] - (0.017 * s) * t_low)
            yb = max(yb, body.torso_bounds(z_ih)[1] + (0.020 * s) * t_low)
        else:
            # Cleanly outside BottomsWhole pelvis (+18 mm back) while staying inside TeeWhole (+23 mm back)!
            rx = max(rx, x_outer_top_leg + 0.006 * s * t_low)
            yb = max(yb, body.torso_bounds(z_ih)[1] + (0.018 * s) * t_low)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            sf = math.sin(az)
            w_ih = 0.0014 * s * math.cos(7.0 * az + 0.3) * t_low
            x_p, y_p = body.eval_torso_xy(az, yf - w_ih, yb + w_ih, rx + w_ih)
            z_cur = z_ih
            if not is_male:
                z_cur += 0.011 * s * _sstep(-0.1, 0.95, sf) * t_low
            else:
                z_cur += 0.005 * s * (-sf) * t_low
            ring.append(Vector((x_p, y_p, z_cur)))
        ih_rings.append(ring)
        ih_vs.append(v_uv)

    build_loft_mesh(
        f"{out_stem}_InnerHem", ih_rings, ZONE_INNER_MINT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=0.10, v_coords=ih_vs,
    )

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (`BottomsWhole`)
    #    Male: Relaxed tapered slate-teal street trousers w/ charcoal+mint outer stripe
    #    Female: Dark slate-charcoal modesty undershorts + 3D Sculpted Pleated Slate-Teal Mini-Skirt!
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.026 * s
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
            ease_x=(0.006 if not is_male else 0.011) * s - top_tuck,
            ease_front=(0.004 if not is_male else 0.006) * s - top_tuck,
            ease_back=(0.008 if not is_male else 0.014) * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth) if is_male else min(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0012 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18) if is_male else 0.0
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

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
            # 1. Sleek anatomical S-curve bare legs (Woman / Girl)
            bare_zs = [
                p_ft.z + 0.05 * s,
                p_ft.z + 0.13 * s,
                p_ft.z + 0.21 * s,
                p_ft.z + 0.30 * s,
                p_kn.z - 0.05 * s,
                p_kn.z,
                p_kn.z + 0.06 * s,
                p_th.lerp(p_kn, 0.70).z,
                p_th.lerp(p_kn, 0.52).z,
                p_th.lerp(p_kn, 0.36).z,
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
                f"{out_stem}_BareLeg_{side}", bare_rings, ((0.79, 1.00), (0.44, 0.49)), outfit_col, mat,
                bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 2. Welded dark modesty undershorts (`BottomsWhole` tucked snugly under PleatedSkirt!)
            p_under_hem = p_th.lerp(p_kn, 0.44)
            under_levels = [
                (p_under_hem.z,        0.003 * s, 0.002 * s, 0.003 * s, 0.00),
                (z_crotch - 0.072 * s, 0.003 * s, 0.002 * s, 0.003 * s, 0.35),
                (z_crotch - 0.048 * s, 0.003 * s, 0.002 * s, 0.004 * s, 0.62),
                (z_crotch - 0.024 * s, 0.003 * s, 0.002 * s, 0.004 * s, 0.84),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24
            for z_l, ex, ef, eb, v_uv in under_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = [
                    Vector((
                        bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / n_lu) * rx_d,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / n_lu) * ry_h,
                        z_l,
                    ))
                    for iu in range(n_lu)
                ]
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # MALE: Relaxed Tapered Slate-Teal Street Trousers (trim front ease + relaxed rear slack + pooled shin!)
            jog_levels = [
                (p_ft.z - 0.014 * s,      0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.008 * s,      0.011 * s, 0.010 * s, 0.010 * s, 0.012, 0.0, 0.0),
                (p_ft.z + 0.028 * s,      0.015 * s, 0.014 * s, 0.014 * s, 0.032, 0.0, 0.0),
                (p_ft.z + 0.064 * s,      0.016 * s, 0.015 * s, 0.015 * s, 0.072, 0.0, 0.0),
                (p_ft.z + 0.082 * s,      0.030 * s, 0.022 * s, 0.030 * s, 0.095, 0.85, 0.75),
                (p_ft.z + 0.120 * s,      0.039 * s, 0.026 * s, 0.038 * s, 0.145, 0.95, 0.90),
                (p_ft.z + 0.168 * s,      0.029 * s, 0.018 * s, 0.030 * s, 0.198, 0.65, 0.55),
                (p_ft.z + 0.218 * s,      0.028 * s, 0.016 * s, 0.030 * s, 0.258, 0.70, 0.45),
                (p_kn.lerp(p_ft, 0.42).z, 0.022 * s, 0.011 * s, 0.024 * s, 0.345, 0.40, 0.20),
                (p_kn.z - 0.032 * s,      0.020 * s, 0.010 * s, 0.022 * s, 0.435, 0.45, 0.25),
                (p_kn.z + 0.004 * s,      0.022 * s, 0.010 * s, 0.024 * s, 0.485, 0.48, 0.20),
                (p_kn.z + 0.046 * s,      0.018 * s, 0.009 * s, 0.022 * s, 0.540, 0.35, 0.10),
                (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.007 * s, 0.020 * s, 0.660, 0.22, 0.00),
                (p_th.lerp(p_kn, 0.36).z, 0.011 * s, 0.006 * s, 0.017 * s, 0.800, 0.14, 0.00),
                (z_crotch - 0.056 * s,    0.010 * s, 0.0055 * s, 0.015 * s, 0.885, 0.06, 0.00),
                (z_crotch - 0.036 * s,    0.010 * s, 0.0052 * s, 0.014 * s, 0.930, 0.03, 0.00),
                (z_crotch - 0.018 * s,    0.010 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.00),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24
            for z_l, ex, ef, eb, v_uv, d_wave, z_wave in jog_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0036 * s * d_wave * (
                        0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.5 if sgn > 0 else -0.5))
                        + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                    )
                    dz = 0.0038 * s * z_wave * math.sin(4.0 * a + 0.6)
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
            if abs(co.x) < 0.004 * s:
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
        leg_zone=ZONE_PELVIS if not is_male else ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.25 if not is_male else 0.0,
    )

    # Female 3D Sculpted Pleated Slate-Teal A-Line Street Mini-Skirt (matching Scary Cat Manekina!)
    skirt_obj: bpy.types.Object | None = None
    if not is_male:
        z_sk_top = z_hem + 0.006 * s
        z_sk_hem = p_th_l.lerp(p_kn_l, 0.56).z
        n_sk_u = 56  # 14 crisp accordion knife-pleats x 4 verts/pleat!
        n_pleats = 14
        # (v_uv, z_ring, flare_x, flare_f, flare_b, pleat_amp)
        # Upper waist rings (v_uv >= 0.78) tuck strictly inside InnerHem so ZERO pleats poke through mint hem!
        sk_levels = [
            (0.000, z_sk_hem + 0.005 * s, 0.062 * s, 0.048 * s, 0.060 * s, 0.006 * s),
            (0.018, z_sk_hem,             0.076 * s, 0.064 * s, 0.076 * s, 0.0095 * s),
            (0.140, z_sk_hem + (z_sk_top - z_sk_hem) * 0.14, 0.068 * s, 0.058 * s, 0.068 * s, 0.0085 * s),
            (0.300, z_sk_hem + (z_sk_top - z_sk_hem) * 0.30, 0.060 * s, 0.052 * s, 0.058 * s, 0.0072 * s),
            (0.480, z_sk_hem + (z_sk_top - z_sk_hem) * 0.48, 0.050 * s, 0.048 * s, 0.046 * s, 0.0052 * s),
            (0.680, z_sk_hem + (z_sk_top - z_sk_hem) * 0.68, 0.035 * s, 0.036 * s, 0.032 * s, 0.0028 * s),
            (0.840, z_ih_bot + 0.002 * s,                    0.010 * s, 0.010 * s, 0.010 * s, 0.0010 * s),
            (1.000, z_sk_top,                                0.004 * s, 0.005 * s, 0.006 * s, 0.0005 * s),
        ]
        sk_rings = []
        sk_vs = []
        for v_uv, z_s, fx, ff, fb, p_amp in sk_levels:
            yf, yb, rx = body.torso_draped(z_s, ease_x=fx, ease_front=ff, ease_back=fb, waist_fill=0.04)
            if v_uv < 0.78:
                rx = max(rx, x_outer_top_leg + fx * 0.78)
            ring = []
            for iu in range(n_sk_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_sk_u)
                u01 = iu / float(n_sk_u)
                p_wave = -math.cos(u01 * n_pleats * math.pi * 2.0)
                r_p = p_amp * p_wave
                x_p, y_p = body.eval_torso_xy(az, yf - r_p, yb + r_p, rx + r_p)
                dz_p = 0.003 * s * p_wave * (1.0 - v_uv)
                ring.append(Vector((x_p, y_p, z_s + dz_p)))
            sk_rings.append(ring)
            sk_vs.append(v_uv)

        def w_pleated_skirt(co: Vector) -> dict[str, float]:
            return skirt_contact_weights(
                co, hips_z=hips_z, z_hem=z_sk_hem, s=s,
                chest_z=None, z_waist_anchor=hips_z + 0.010 * s, max_drop=0.96,
                fb_half_span=0.045, ramp_len=0.14,
            )

        skirt_obj = build_loft_mesh(
            f"{out_stem}_PleatedSkirt", sk_rings, ZONE_BOTTOM, outfit_col, mat,
            bone_names, w_pleated_skirt, closed_u=True, taper_val=0.0, v_coords=sk_vs,
        )
        # Disable outline on tucked inner skirt hem return (v_uv < 0.015)
        uv0_sk = skirt_obj.data.uv_layers.get("UVMap")
        uv1_sk = skirt_obj.data.uv_layers.get("OutlineTaper")
        if uv0_sk is not None and uv1_sk is not None:
            v_b0, v_b1 = ZONE_BOTTOM[1]
            v_sk_cut = v_b0 + (v_b1 - v_b0) * (0.008 + 0.984 * 0.015)
            for poly in skirt_obj.data.polygons:
                if max(uv0_sk.data[li].uv.y for li in poly.loop_indices) <= v_sk_cut:
                    for li in poly.loop_indices:
                        uv1_sk.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 7. Surface-Snapped 3D Trims & Neck Accessories (`closest_point_on_mesh` + `DATA_TRANSFER`)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_pts_to_mesh(target_obj: bpy.types.Object, pts: list[Vector], offset: float, fallback_nrm: Vector) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_nrm
                if n_out.dot(fallback_nrm) < -0.2:
                    n_out = fallback_nrm
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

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

    if not is_male:
        # (a) Female Dark Leather Choker + Golden Cat-Head Pendant (strictly neck/collarbone!)
        z_chk = neck_z + 0.024 * s
        chk_r = nk_r * 1.08
        chk_rings = []
        for iv_c, dz_c, r_mul in ((0, -0.0075 * s, 1.02), (1, 0.0, 1.05), (2, 0.0075 * s, 1.02)):
            chk_rings.append([
                Vector((
                    math.sin(-math.pi + 2.0 * math.pi * iu / 32.0) * chk_r * r_mul,
                    -math.cos(-math.pi + 2.0 * math.pi * iu / 32.0) * chk_r * 0.96 * r_mul,
                    z_chk + dz_c,
                ))
                for iu in range(32)
            ])
        build_loft_mesh(
            f"{out_stem}_Choker", chk_rings, ZONE_TRIM_NECK, outfit_col, mat,
            bone_names, w_neck, closed_u=True, taper_val=0.25,
        )
        # Golden cat-head pendant resting cleanly IN FRONT of the exposed collarbone right above the mint collar!
        cat_outline = [
            (-0.015 * s, -0.010 * s),
            (0.000 * s,  -0.013 * s),
            (0.015 * s,  -0.010 * s),
            (0.018 * s,   0.003 * s),
            (0.014 * s,   0.018 * s),  # right cat ear
            (0.005 * s,   0.010 * s),
            (-0.005 * s,  0.010 * s),
            (-0.014 * s,  0.018 * s),  # left cat ear
            (-0.018 * s,  0.003 * s),
        ]
        # Small gold ring bead linking choker to cat pendant
        build_tube_along_spine(
            f"{out_stem}_ChokerBead",
            [
                Vector((0.0, -chk_r * 1.05, z_chk - 0.001 * s)),
                Vector((0.0, -chk_r * 1.24, z_chk - 0.008 * s)),
                Vector((0.0, -chk_r * 1.32, z_chk - 0.016 * s)),
            ],
            [0.0036 * s, 0.0046 * s, 0.0034 * s],
            ZONE_TRIM_PEND, outfit_col, mat, bone_names, w_neck, nu=8, taper_val=0.25,
        )
        build_extruded_pendant(
            f"{out_stem}_CatPendant",
            outline_2d=cat_outline,
            center=Vector((0.0, -chk_r * 1.48, z_chk - 0.025 * s)),
            normal=Vector((0.0, -0.94, 0.34)).normalized(),
            thickness=0.0065 * s,
            zone=ZONE_TRIM_PEND,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_neck,
            taper_val=0.20,
        )

        # (b) Female Flush Front-Left Gathered `SideKnot` + Two Draped Ribbon Tails over Front-Left Skirt!
        # Positioned forward-left (az ~ 65-75 deg) flush into gathered tee hem, with two tapered flat ribbons
        # draped cleanly forward/downward over the front-left skirt pleats (matching Scary Cat Manekina)!
        z_knot = z_hem + 0.034 * s
        yf_k, yb_k, rx_k = torso_tee_bounds(z_knot, extra_pad=0.011 * s, waist_fill=0.30)
        rx_k = max(rx_k, x_outer_top_leg + 0.016 * s)
        knot_seed = []
        for az_deg, dz_k in ((56.0, -0.004 * s), (65.0, 0.002 * s), (74.0, 0.004 * s), (82.0, -0.002 * s)):
            az_r = math.radians(az_deg)
            xk, yk = body.eval_torso_xy(az_r, yf_k - 0.004 * s, yb_k, rx_k + 0.004 * s)
            knot_seed.append(Vector((xk, yk, z_knot + dz_k)))
        knot_snapped = snap_pts_to_mesh(tee_obj, knot_seed, offset=0.0026 * s, fallback_nrm=Vector((0.88, -0.47, 0.0)).normalized())
        o_knot = build_tube_along_spine(
            f"{out_stem}_SideKnot", knot_snapped,
            [0.0065 * s, 0.0105 * s, 0.0110 * s, 0.0070 * s],
            ZONE_TRIM_TIE, outfit_col, mat, bone_names, w_hips_only, nu=10, flatten_y=0.52, taper_val=0.12,
        )
        transfer_weights_from(tee_obj, o_knot)

        snap_target_ties = skirt_obj if skirt_obj is not None else bottoms_obj
        knot_center = knot_snapped[1].lerp(knot_snapped[2], 0.5)
        for tag, az_start, az_end, length_z in (("Front", 64.0, 56.0, 0.140 * s), ("Back", 74.0, 82.0, 0.122 * s)):
            tie_raw = []
            n_ts = 9
            for k in range(n_ts):
                t = k / float(n_ts - 1)
                z_t = knot_center.z - length_z * t
                az_t = math.radians(az_start + (az_end - az_start) * (t ** 0.9))
                yf_t, yb_t, rx_t = body.torso_draped(z_t, ease_x=0.045 * s, ease_front=0.030 * s, ease_back=0.040 * s, waist_fill=0.05)
                rx_t = max(rx_t, x_outer_top_leg + 0.045 * s)
                xt, yt = body.eval_torso_xy(az_t, yf_t, yb_t, rx_t)
                pt_t = knot_center.lerp(Vector((xt, yt, z_t)), min(1.0, t * 1.15)) if k == 0 else Vector((xt, yt, z_t))
                pt_t.z = z_t
                tie_raw.append(pt_t)
            tie_snapped = []
            for k_i, pt_r in enumerate(tie_raw):
                if k_i == 0:
                    tie_snapped.append(knot_center + Vector((0.001 * s, -0.002 * s, -0.002 * s)))
                    continue
                src_t = tee_obj if k_i == 1 else snap_target_ties
                fb_n = Vector((math.sin(math.radians(az_start)), -math.cos(math.radians(az_start)), 0.0)).normalized()
                ok_s, loc_s, nrm_s, _fi = src_t.closest_point_on_mesh(pt_r)
                if ok_s:
                    n_out = nrm_s.normalized() if nrm_s.length_squared > 1e-8 else fb_n
                    if n_out.dot(fb_n) < 0.0:
                        n_out = fb_n
                    tie_snapped.append(loc_s + n_out * (0.0038 * s))
                else:
                    tie_snapped.append(pt_r)
            tie_rads = [0.0070 * s, 0.0095 * s, 0.0110 * s, 0.0115 * s, 0.0112 * s, 0.0102 * s, 0.0086 * s, 0.0062 * s, 0.0032 * s]
            o_tie = build_tube_along_spine(
                f"{out_stem}_SideTie_{tag}", tie_snapped, tie_rads,
                ZONE_TRIM_TIE, outfit_col, mat, bone_names, w_hips_only, nu=10, flatten_y=0.35, taper_val=0.12,
            )
            transfer_weights_from(snap_target_ties, o_tie)
    else:
        # (a) Male Flush Pale-Silver Cord Necklace + Tapered Street Dog-Tag Pendant!
        # 21 dense stations snapped tightly (+0.0018*s) onto the outer TeeWhole/InnerCollar surface
        # so there is ZERO floating daylight air gap behind the cord in side.png or three-quarter.png!
        z_pend_top = sh_z - 0.036 * s
        cord_snapped = []
        n_nc = 21
        for k in range(n_nc):
            t = (k / float(n_nc - 1)) * 2.0 - 1.0  # -1 (right collar) -> 0 (front apex) -> +1 (left collar)
            az_nc = t * math.radians(38.0)
            z_nc = z_pend_top + (neck_z - 0.012 * s - z_pend_top) * (abs(t) ** 1.35)
            yf_n, yb_n, rx_n = torso_tee_bounds(z_nc, extra_pad=0.002 * s, waist_fill=0.06)
            rx_use = min(rx_n, nk_r * 1.46)
            x_nc, y_nc = body.eval_torso_xy(az_nc, yf_n - 0.002 * s, yb_n, rx_use)
            raw_pt = Vector((x_nc, y_nc - 0.008 * s, z_nc))
            # Query BOTH TeeWhole and InnerCollar and pick the true outermost surface hit (most forward -Y)!
            best_loc = None
            best_nrm = Vector((0.0, -1.0, 0.12)).normalized()
            for cand_obj in (tee_obj, inner_col_obj):
                ok_c, loc_c, nrm_c, _fi = cand_obj.closest_point_on_mesh(raw_pt)
                if ok_c and loc_c.y < 0.0:
                    if best_loc is None or loc_c.y < best_loc.y:
                        best_loc = loc_c
                        best_nrm = nrm_c.normalized() if (nrm_c.length_squared > 1e-8 and nrm_c.y < 0.05) else Vector((0.0, -1.0, 0.12)).normalized()
            if best_loc is not None:
                cord_snapped.append(best_loc + best_nrm * (0.0018 * s))
            else:
                cord_snapped.append(raw_pt)
        # 1-pass gentle smoothing followed by strict final re-snap to guarantee <= 2 mm flush contact!
        smoothed_cord = [cord_snapped[0]]
        for k in range(1, n_nc - 1):
            smoothed_cord.append(0.25 * cord_snapped[k - 1] + 0.50 * cord_snapped[k] + 0.25 * cord_snapped[k + 1])
        smoothed_cord.append(cord_snapped[-1])
        final_cord = []
        for pt_s in smoothed_cord:
            best_loc = None
            best_nrm = Vector((0.0, -1.0, 0.12)).normalized()
            for cand_obj in (tee_obj, inner_col_obj):
                ok_c, loc_c, nrm_c, _fi = cand_obj.closest_point_on_mesh(pt_s)
                if ok_c and loc_c.y < 0.0:
                    if best_loc is None or loc_c.y < best_loc.y:
                        best_loc = loc_c
                        best_nrm = nrm_c.normalized() if (nrm_c.length_squared > 1e-8 and nrm_c.y < 0.05) else Vector((0.0, -1.0, 0.12)).normalized()
            final_cord.append((best_loc + best_nrm * (0.0018 * s)) if best_loc is not None else pt_s)
        o_ncord = build_tube_along_spine(
            f"{out_stem}_NeckCord", final_cord, [0.0036 * s] * len(final_cord),
            ZONE_TRIM_NECK, outfit_col, mat, bone_names, w_chest_only, nu=8, flatten_y=0.68, taper_val=0.22,
        )
        transfer_weights_from(tee_obj, o_ncord)

        # Tapered trapezoidal metallic street dog-tag pendant perched FLUSH on chest!
        apex_pt = final_cord[n_nc // 2]
        tag_outline = [
            (-0.016 * s, -0.025 * s),
            (0.016 * s,  -0.025 * s),
            (0.010 * s,   0.017 * s),
            (-0.010 * s,  0.017 * s),
        ]
        ok_t, loc_t, nrm_t, _fi = tee_obj.closest_point_on_mesh(apex_pt + Vector((0.0, -0.006 * s, -0.016 * s)))
        tag_nrm = nrm_t.normalized() if (ok_t and nrm_t.length_squared > 1e-8 and nrm_t.y < 0.0) else Vector((0.0, -0.96, 0.25)).normalized()
        tag_center = (loc_t + tag_nrm * (0.0038 * s)) if ok_t else (apex_pt + Vector((0.0, -0.003 * s, -0.016 * s)))
        o_tag = build_extruded_pendant(
            f"{out_stem}_DogTagPendant",
            outline_2d=tag_outline,
            center=tag_center,
            normal=tag_nrm,
            thickness=0.0045 * s,
            zone=ZONE_TRIM_PEND,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_chest_only,
            taper_val=0.18,
        )
        transfer_weights_from(tee_obj, o_tag)

        # (b) Male Surface-Snapped Matte-Charcoal Street Waist Drawstring Cords on BottomsWhole!
        z_waist_tie = z_ih_bot + 0.004 * s
        yf_w, _, _ = body.torso_draped(z_waist_tie, ease_x=0.009 * s, ease_front=0.006 * s, ease_back=0.012 * s, waist_fill=0.04)
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            wcord_raw = [
                Vector((sgn * 0.016 * s, yf_w - 0.005 * s, z_waist_tie + 0.008 * s)),
                Vector((sgn * 0.017 * s, yf_w - 0.005 * s, z_waist_tie - 0.010 * s)),
                Vector((sgn * 0.019 * s, yf_w - 0.005 * s, z_waist_tie - 0.028 * s)),
                Vector((sgn * 0.021 * s, yf_w - 0.005 * s, z_waist_tie - 0.044 * s)),
            ]
            wcord_snapped = snap_pts_to_mesh(bottoms_obj, wcord_raw, offset=0.0028 * s, fallback_nrm=Vector((0.0, -1.0, 0.0)))
            o_wc = build_tube_along_spine(
                f"{out_stem}_WaistCord_{tag}", wcord_snapped,
                [0.0056 * s, 0.0064 * s, 0.0065 * s, 0.0050 * s],
                ZONE_TRIM_TIE, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.45, taper_val=0.25,
            )
            transfer_weights_from(bottoms_obj, o_wc)

    # -------------------------------------------------------------------------
    # 8. Crew Socks (Female) & Sculpted Chunky Streetwear Sneakers (Both Sexes)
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
                z_s = (p_ft.z - 0.014 * s) + (0.200 * s) * f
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

        # Chunky Streetwear Sneakers (slightly bolder platform sole & sculpted tongue)
        k_sh = 1.07 if is_male else 1.02
        shoe_levels = [
            (0.000 * s, 0.045 * s * k_sh, 0.136 * s * k_sh, 0.049 * s * k_sh, 0.00),
            (0.012 * s, 0.057 * s * k_sh, 0.156 * s * k_sh, 0.058 * s * k_sh, 0.12),
            (0.032 * s, 0.059 * s * k_sh, 0.160 * s * k_sh, 0.060 * s * k_sh, 0.32),
            (0.048 * s, 0.055 * s * k_sh, 0.142 * s * k_sh, 0.056 * s * k_sh, 0.48),
            (0.066 * s, 0.050 * s * k_sh, 0.108 * s * k_sh, 0.053 * s * k_sh, 0.68),
            (0.084 * s, 0.047 * s * k_sh, 0.074 * s * k_sh, 0.050 * s * k_sh, 0.86),
            (0.097 * s, 0.043 * s * k_sh, 0.056 * s * k_sh, 0.045 * s * k_sh, 1.00),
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
                if v_uv < 0.34 and cf > 0.65:
                    z_cur += 0.007 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.013 * s * ((cf - 0.50) / 0.50)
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
    # 9. Mandatory Exact Limb Bone-Weight Symmetry & Sanity Audit
    # -------------------------------------------------------------------------
    sym_counts: dict[str, int] = {}
    for pair_base in ("Arm", "Forearm", "Wrist", "Thigh", "Leg", "Foot"):
        for prefix in ("Left", "Right"):
            bn = f"{prefix}{pair_base}"
            cnt = 0
            for obj in outfit_col.objects:
                if obj.type != "MESH" or obj.name.endswith("_BaseSkin") or "SideKnot" in obj.name or "SideTie" in obj.name:
                    continue
                vg = obj.vertex_groups.get(bn)
                if vg is None:
                    continue
                vgi = vg.index
                for v in obj.data.vertices:
                    for g in v.groups:
                        if g.group == vgi and g.weight > 0.05:
                            cnt += 1
                            break
            sym_counts[bn] = cnt
        lc, rc = sym_counts[f"Left{pair_base}"], sym_counts[f"Right{pair_base}"]
        if lc == 0 or lc != rc:
            raise RuntimeError(f"{out_stem}: bone-weight asymmetry for {pair_base}: Left={lc}, Right={rc}")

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
        "limbSymmetry": sym_counts,
    }


def main() -> None:
    results = [
        build_olive_charcoal_body("woman", "olive-charcoal"),
        build_olive_charcoal_body("man", "olive-charcoal-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "olive-charcoal", "built": results}))


if __name__ == "__main__":
    main()
