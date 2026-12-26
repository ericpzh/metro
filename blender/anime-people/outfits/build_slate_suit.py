"""Dedicated Phase 2 High-Craft Authoring Script: Verdant Chase (slot: `slate-suit`, swap-12).

Translates BOTH reference targets faithfully into Blender 5.3 + crisp 2048x2048 HoYoverse-style
cel-fold & breathable athletic mesh-jersey atlases:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/slate-suit.blend` + `slate-suit_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/slate-suit-man.blend` + `slate-suit-man_atlas.png`

Design Fidelity (Verdant Chase — Athletic Sport Jersey & Shorts):
  1. Color-blocked teal/emerald-mint -> crisp diagonal white/peach lightning chevrons -> vibrant
     tangerine-orange lower hem athletic jersey with matte charcoal side panels & white contour
     piping, iconic dark stencil `#10` chest number, sculpted left-chest shield crest emblem,
     right-chest mark (man), and woven hem jock-tag.
  2. Sex-matched sculpted collars with single-color dark interiors (`OutlineTaper = 1.0`, zero zigzag):
     - Woman (Manekina): ribbed dark charcoal sport crewneck with front V-slit orange accent insert.
     - Man (Manekin): folded dark charcoal athletic polo collar with orange V-placket trim & white tab.
  3. Continuous welded manifold jersey + color-blocked raglan short sleeves (white outer racing
     stripe + dark armband badge + teal body + charcoal underarm gusset + pale mint cuff hem),
     3-ring rounded anime deltoid shoulders, concentric bare S-curve arms, and reference-matched
     3D terrycloth wristband (teal/white on woman's LEFT wrist; orange/charcoal on man's RIGHT wrist).
  4. Continuous welded bifurcated athletic shorts (`n_pw=24, M=12, K=11`, pinned `u=0.50`) with
     razor-straight pelvis-to-leg vibrant orange/white side piping, split-hem chevron notch, and
     non-mirrored subtle stencil `#10` on the right front thigh (trim sporty shorts for woman,
     relaxed above-knee soccer shorts for man).
  5. Sleek anatomical S-curve bare legs, knee-high athletic soccer socks (teal/white for woman,
     dark charcoal/white/teal for man), and sculpted sporty athletic sneakers (amber-gold & white
     for woman; cyan-teal, charcoal & orange-swoosh for man).

Run via:
  & "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_slate_suit.py
Then export all 4 bodies (woman, girl, man, boy) + renders:
  npm run blender:export-outfit -- --outfit slate-suit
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
    # Vibrant Verdant Chase athletic teal / seafoam-emerald jersey
    "teal_hi": hex_rgb("#7CCAC7"),
    "teal_lit": hex_rgb("#66BCB9"),
    "teal_mid": hex_rgb("#4FA9A7"),
    "teal_shd": hex_rgb("#378284"),
    "teal_deep": hex_rgb("#24595D"),
    "teal_ink": hex_rgb("#1D2E33"),
    # Crisp white / pale mint / peach / tangerine-orange athletic color-blocking
    "white_pure": hex_rgb("#F4F7F7"),
    "white_soft": hex_rgb("#E5ECEC"),
    "white_shd": hex_rgb("#C3D2D2"),
    "mint_cuff": hex_rgb("#CBE5E3"),
    "peach_soft": hex_rgb("#F7D8B4"),
    "orange_hi": hex_rgb("#FFA94D"),
    "orange_mid": hex_rgb("#F29233"),
    "orange_shd": hex_rgb("#D6731E"),
    "orange_ink": hex_rgb("#7A3E12"),
    # Rich lifted matte charcoal-espresso athletic jersey panels & shorts (never flat dead black!)
    "char_hi": hex_rgb("#48454D"),
    "char_mid": hex_rgb("#333037"),
    "char_shd": hex_rgb("#221F26"),
    "char_ink": hex_rgb("#141217"),
    "char_jet": hex_rgb("#1C1A20"),
    # Subtle charcoal-grey print for shorts #10
    "shorts_num": hex_rgb("#5A5761"),
    "shorts_num_edge": hex_rgb("#28252D"),
    # Gold shield emblem accents
    "gold_hi": hex_rgb("#F9C65B"),
    "gold_mid": hex_rgb("#E59A34"),
    # Sneakers: Woman (amber-gold & white) vs Man (cyan-teal, dark charcoal & orange swoosh)
    "shoe_w_upper": hex_rgb("#E8A245"),
    "shoe_w_lit": hex_rgb("#F5BE68"),
    "shoe_w_shd": hex_rgb("#C47B26"),
    "shoe_w_sole": hex_rgb("#F2F3F0"),
    "shoe_w_tread": hex_rgb("#B57428"),
    "shoe_m_upper": hex_rgb("#52B4C8"),
    "shoe_m_lit": hex_rgb("#74CCE0"),
    "shoe_m_shd": hex_rgb("#2E859A"),
    "shoe_m_dark": hex_rgb("#252D3B"),
    "shoe_m_sole": hex_rgb("#D99B3E"),
    "shoe_m_tread": hex_rgb("#8C5E1F"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives racing-stripe sleeves (430x901 px) & shorts (594x389 px each) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.62, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.18, 0.62))
ZONE_SOCK = ((0.00, 0.18), (0.00, 0.18))
ZONE_SHOE = ((0.18, 0.42), (0.00, 0.18))
ZONE_COLLAR = ((0.42, 0.66), (0.52, 0.62))
ZONE_WRISTBAND = ((0.66, 0.84), (0.52, 0.62))
ZONE_SKIN = ((0.84, 1.00), (0.52, 0.62))
ZONE_SKIN_NECK = ((0.84, 1.00), (0.575, 0.62))
ZONE_SKIN_LIMB = ((0.84, 1.00), (0.52, 0.57))
ZONE_PELVIS = ((0.42, 1.00), (0.39, 0.52))
ZONE_BOTTOM_R = ((0.42, 1.00), (0.20, 0.386))  # Right leg (with subtle stencil 10 on front thigh)
ZONE_BOTTOM_L = ((0.42, 1.00), (0.00, 0.192))  # Left leg (clean charcoal + matching orange/white stripe)


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF Graphic Helpers & Breathable Athletic Mesh Weave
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


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float, r: float = 0.0) -> np.ndarray:
    qx = np.abs(px - cx) - (hx - r)
    qy = np.abs(py - cy) - (hy - r)
    out = np.sqrt(np.maximum(qx, 0.0) ** 2 + np.maximum(qy, 0.0) ** 2)
    inn = np.minimum(np.maximum(qx, qy), 0.0)
    return out + inn - r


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


def apply_athletic_mesh_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.020,
    freq_u: float = 210.0,
    freq_v: float = 175.0,
    seed: int = 19,
) -> None:
    """Paint breathable honeycomb/pinhole sport-jersey micro-weave (using np.maximum(0.0, sin) for zero NaNs!)."""
    # Staggered breathable jersey eyelet grid + fine interlock knit ribs
    s_u1 = np.maximum(0.0, np.sin(u * freq_u * math.pi * 2.0))
    s_v1 = np.maximum(0.0, np.sin(v * freq_v * math.pi * 2.0))
    s_u2 = np.maximum(0.0, np.sin((u * freq_u + 0.5) * math.pi * 2.0))
    s_v2 = np.maximum(0.0, np.sin((v * freq_v + 0.5) * math.pi * 2.0))
    pores = (s_u1 ** 2.0) * (s_v1 ** 2.0) + (s_u2 ** 2.0) * (s_v2 ** 2.0)
    knit_rib = np.maximum(0.0, np.sin(u * (freq_u * 0.5) * math.pi * 2.0)) - 0.32
    mottle = (
        0.55 * np.sin(u * 17.0 * math.pi * 2.0 + seed) * np.cos(v * 15.0 * math.pi * 2.0 + seed * 0.6)
        + 0.45 * np.sin((u * 31.0 - v * 27.0) * math.pi * 2.0 + seed * 1.4)
    )
    delta = ((-pores * 0.65 + knit_rib * 0.28) * strength + mottle * (strength * 0.45))[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


def _draw_stencil_10(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    rgb: tuple[float, float, float],
    outline_rgb: tuple[float, float, float] | None = None,
    alpha_scale: float = 1.0,
) -> None:
    """Render the iconic Verdant Chase stencil athletic `10` (angled serif `1` + split-top/bottom `0`)."""
    lx = (u - cx) / scale_u
    ly = (v - cy) / scale_v

    # Digit `1`: vertical bar + top-left angled athletic serif (lx around -0.58)
    d1_stem = _sd_box(lx, ly, -0.52, -0.02, 0.145, 0.88, r=0.02)
    d1_serif = _sd_polygon(lx, ly, [
        (-0.88, 0.46), (-0.52, 0.86), (-0.38, 0.86), (-0.38, 0.58), (-0.74, 0.30)
    ])
    d1 = np.minimum(d1_stem, d1_serif)

    # Digit `0`: tall chamfered athletic oval/rect split into crisp left & right stencil halves (gap at top & bottom!)
    d0_outer = _sd_box(lx, ly, 0.34, 0.0, 0.46, 0.88, r=0.14)
    d0_inner = _sd_box(lx, ly, 0.34, 0.0, 0.19, 0.56, r=0.06)
    d0_ring = np.maximum(d0_outer, -d0_inner)
    # Stencil center vertical split gap at top and bottom of `0`
    d0_gap = _sd_box(lx, ly, 0.34, 0.0, 0.065, 1.05, r=0.0)
    d0 = np.maximum(d0_ring, -d0_gap)

    d_all = np.minimum(d1, d0)
    aa = 0.028
    if outline_rgb is not None:
        blend_rgb(buf, (1.0 - smoothstep(0.055 - aa, 0.055 + aa, d_all)) * alpha_scale * 0.72, outline_rgb)
    blend_rgb(buf, (1.0 - smoothstep(0.0 - aa, 0.0 + aa, d_all)) * alpha_scale, rgb)


def _draw_chest_shield(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
) -> None:
    """Render the crisp Verdant Chase left-chest crest shield (dark outline, white border, gold-orange wing)."""
    lx = (u - cx) / scale_u
    ly = (v - cy) / scale_v
    pts = [
        (0.00, 0.96),
        (0.84, 0.74),
        (0.76, -0.14),
        (0.42, -0.68),
        (0.00, -0.96),
        (-0.42, -0.68),
        (-0.76, -0.14),
        (-0.84, 0.74),
    ]
    d_sh = _sd_polygon(lx, ly, pts)
    aa = 0.055
    blend_rgb(buf, 1.0 - smoothstep(0.08 - aa, 0.08 + aa, d_sh), PAL["char_ink"])
    blend_rgb(buf, 1.0 - smoothstep(-0.04 - aa, -0.04 + aa, d_sh), PAL["white_pure"])
    blend_rgb(buf, 1.0 - smoothstep(-0.22 - aa, -0.22 + aa, d_sh), PAL["orange_mid"])
    # Inner golden highlight + dark athletic wing chevron inside crest
    hi_in = (1.0 - smoothstep(-0.24 - aa, -0.24 + aa, d_sh)) * smoothstep(-0.2, 0.7, ly)
    blend_rgb(buf, hi_in * 0.55, PAL["gold_hi"])
    d_wing = np.minimum(
        _sd_segment(lx, ly, -0.35, 0.28, 0.35, 0.34) - 0.09,
        np.minimum(
            _sd_segment(lx, ly, -0.26, -0.02, 0.30, 0.08) - 0.08,
            _sd_segment(lx, ly, -0.14, -0.32, 0.22, -0.20) - 0.07,
        ),
    )
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_wing)) * (1.0 - smoothstep(-0.20, -0.15, d_sh)), PAL["char_ink"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Verdant Chase Cel-Fold & Mesh-Jersey Atlas Builder
# -----------------------------------------------------------------------------

def build_slate_suit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Verdant Chase athletic jersey & shorts cel atlas."""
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
    # ZONE A: Athletic Soccer Jersey Torso (Teal -> Diagonal White/Peach Lightning -> Orange Hem)
    # u=0.50 FRONT CENTER, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["teal_mid"]
    sub[..., 3] = 1.0

    # 1. Base teal athletic jersey form gradient (brighter fresh seafoam-teal across upper chest & back)
    chest_hi = smoothstep(0.42, 0.90, v) * (1.0 - smoothstep(0.08, 0.24, np.abs(u - 0.50)))
    back_hi = smoothstep(0.45, 0.90, v) * (1.0 - smoothstep(0.08, 0.24, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.62, PAL["teal_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.42, 0.68, v)) * 0.28, PAL["teal_shd"])

    # 2. ICONIC DIAGONAL WHITE -> PEACH -> VIBRANT ORANGE LIGHTNING GRAPHIC (Front + matching Back wrap!)
    # Front panel (u in [0.27, 0.73]): slashes climb from viewer-left lower hem toward viewer-right chest!
    u_f = u - 0.50  # -0.25..+0.25 across front
    in_front = 1.0 - smoothstep(0.20, 0.245, np.abs(u_f))
    # Subtle soft white-mint upper transition glow behind lightning streaks (STRICTLY masked to front!)
    diag_y = v - (0.36 + 0.92 * u_f)
    soft_white_grad = (1.0 - smoothstep(-0.08, 0.16, diag_y)) * smoothstep(0.05, 0.35, v) * in_front
    blend_rgb(sub, soft_white_grad * 0.72, PAL["white_soft"])

    # Crisp diagonal white lightning slash polygons shooting up-right across mid-torso (matching ref!)
    slash_1 = _sd_polygon(u, v, [
        (0.28, 0.22), (0.64, 0.69), (0.56, 0.55), (0.67, 0.60),
        (0.55, 0.44), (0.71, 0.48), (0.72, 0.22), (0.28, 0.08),
    ])
    blend_rgb(sub, 1.0 - smoothstep(-0.004, 0.004, slash_1), PAL["white_pure"])

    # Secondary crisp teal lightning wedge cutting back into white mid-zone for razor athletic motion
    teal_cut_1 = _sd_polygon(u, v, [
        (0.36, 0.40), (0.54, 0.57), (0.47, 0.46), (0.58, 0.52), (0.43, 0.38),
    ])
    blend_rgb(sub, (1.0 - smoothstep(-0.003, 0.003, teal_cut_1)) * 0.85, PAL["teal_lit"])

    # Warm pale-peach / apricot mid-band below white slash (distinctly visible in both references!)
    peach_poly = _sd_polygon(u, v, [
        (0.27, 0.00), (0.27, 0.21), (0.47, 0.39), (0.44, 0.32),
        (0.60, 0.46), (0.56, 0.36), (0.73, 0.42), (0.73, 0.00),
    ])
    blend_rgb(sub, 1.0 - smoothstep(-0.005, 0.005, peach_poly), PAL["peach_soft"])

    # Vibrant tangerine-orange lower jersey block with iconic upward jagged lightning-bolt peaks!
    orange_poly = _sd_polygon(u, v, [
        (0.27, 0.00), (0.27, 0.16), (0.46, 0.33), (0.43, 0.25),
        (0.58, 0.37), (0.55, 0.28), (0.73, 0.33), (0.73, 0.00),
    ])
    in_org = 1.0 - smoothstep(-0.004, 0.004, orange_poly)
    blend_rgb(sub, in_org, PAL["orange_mid"])
    # Subtle warm amber highlight along top edge of orange + deeper rich shadow toward hem
    org_hi = in_org * smoothstep(0.14, 0.32, v) * (1.0 - smoothstep(0.06, 0.20, np.abs(u - 0.50)))
    blend_rgb(sub, org_hi * 0.48, PAL["orange_hi"])
    blend_rgb(sub, in_org * (1.0 - smoothstep(0.02, 0.14, v)) * 0.45, PAL["orange_shd"])

    # Crisp white geometric lightning accent triangles tucked inside the lower-right orange block!
    tri_w1 = _sd_polygon(u, v, [(0.545, 0.155), (0.635, 0.245), (0.615, 0.165)])
    tri_w2 = _sd_polygon(u, v, [(0.455, 0.215), (0.515, 0.265), (0.500, 0.215)])
    blend_rgb(sub, 1.0 - smoothstep(-0.003, 0.003, np.minimum(tri_w1, tri_w2)), PAL["white_pure"])

    # Matching cohesive athletic back-panel graphic (u near 0.0 / 1.0 -> lower orange + white diagonal band!)
    u_bk = np.where(u < 0.5, u, u - 1.0)  # [-0.25, +0.25] centered at back center 0.0
    in_back = 1.0 - smoothstep(0.20, 0.24, np.abs(u_bk))
    bk_white = (1.0 - smoothstep(-0.006, 0.006, v - (0.31 - 0.52 * u_bk))) * in_back
    bk_peach = (1.0 - smoothstep(-0.006, 0.006, v - (0.24 - 0.44 * u_bk))) * in_back
    bk_org = (1.0 - smoothstep(-0.006, 0.006, v - (0.19 - 0.36 * u_bk))) * in_back
    blend_rgb(sub, bk_white, PAL["white_pure"])
    blend_rgb(sub, bk_peach, PAL["peach_soft"])
    blend_rgb(sub, bk_org, PAL["orange_mid"])
    blend_rgb(sub, bk_org * (1.0 - smoothstep(0.02, 0.12, v)) * 0.42, PAL["orange_shd"])

    # 3. DARK CHARCOAL ATHLETIC SIDE PANELS (underarm to hem) + CRISP WHITE CONTOUR PIPING!
    # Curving slightly inward near waist on woman, clean athletic taper on man.
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    panel_w = (0.072 + 0.028 * smoothstep(0.30, 0.78, v) - (0.014 if not is_male else 0.005) * np.sin(np.clip(v, 0.0, 1.0) * math.pi))
    in_side_panel = 1.0 - smoothstep(panel_w - 0.004, panel_w + 0.004, side_dist)
    blend_rgb(sub, in_side_panel, PAL["char_mid"])
    # Subtle form shading inside dark side panel
    blend_rgb(sub, in_side_panel * (1.0 - smoothstep(0.01, 0.045, side_dist)) * 0.55, PAL["char_shd"])
    blend_rgb(sub, in_side_panel * smoothstep(0.04, 0.07, side_dist) * 0.35, PAL["char_hi"])
    # Crisp white athletic border stripe edging the dark side panel (especially prominent along front edge!)
    pipe_w = 0.012 if is_male else 0.0085
    d_pipe = np.abs(side_dist - (panel_w + pipe_w * 0.5))
    pipe_mask = (1.0 - smoothstep(pipe_w * 0.42, pipe_w * 0.68, d_pipe)) * (1.0 - smoothstep(0.76, 0.84, v))
    blend_rgb(sub, pipe_mask, PAL["white_pure"])
    # Crisp dark tailored seam line hugging the piping
    blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, np.abs(side_dist - panel_w))) * 0.85, PAL["char_ink"])

    # 4. RAGLAN SHOULDER DIAGONAL WHITE PIPING & SEAMS (collar -> armpit!)
    for ax, ay, bx, by in [
        (0.415, 0.96, 0.315, 0.66),
        (0.585, 0.96, 0.685, 0.66),
        (0.085, 0.96, 0.185, 0.66),
        (0.915, 0.96, 0.815, 0.66),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.012), (bx, by),
                        width=0.0030, ink_rgb=PAL["teal_ink"], ink_strength=0.78)

    # White shoulder-top yoke stripe connecting collar cleanly to white raglan sleeve stripe!
    for u_sh_s in (0.25, 0.75):
        du_sh = np.abs(u - u_sh_s)
        sh_yoke = (1.0 - smoothstep(0.042, 0.048, du_sh)) * smoothstep(0.84, 0.87, v)
        blend_rgb(sub, sh_yoke, PAL["white_pure"])
        sh_yoke_edge = (1.0 - smoothstep(0.002, 0.005, np.abs(du_sh - 0.045))) * smoothstep(0.85, 0.88, v)
        blend_rgb(sub, sh_yoke_edge * 0.78, PAL["teal_ink"])

    # 5. Jersey numbers (#10 front & back), chest shield crest, right-chest mark & woven jock-tag redacted!
    if is_male:
        # Clean white vertical placket tab right below V-collar apex
        d_tab = _sd_box(u, v, 0.500, 0.752, 0.011, 0.046, r=0.002)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.002, d_tab), PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.001, 0.004, np.abs(d_tab))) * 0.50, PAL["teal_ink"])

    # Soft collar cast shadow right below neckline
    d_nshd = _sd_polygon(u, v, [(0.42, 0.95), (0.58, 0.95), (0.50, 0.80)])
    blend_rgb(sub, (1.0 - smoothstep(-0.006, 0.026, d_nshd)) * 0.28, PAL["teal_shd"])

    # 6. HOYOVERSE ATHLETIC JERSEY CEL FOLDS (applied OVER graphics so #10 & lightning shade organically!)
    # Soft curved armpit-to-chest athletic drape folds (cleanly inside front teal panel)
    paint_cel_fold(sub, u, v, (0.335, 0.64), (0.372, 0.57), (0.418, 0.50),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.09, 1.09, 1.11))
    paint_cel_fold(sub, u, v, (0.665, 0.64), (0.628, 0.57), (0.582, 0.50),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.09, 1.09, 1.11))
    # Subtle waist/hem athletic drape tension folds
    paint_cel_fold(sub, u, v, (0.355, 0.32), (0.400, 0.24), (0.442, 0.14),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["orange_ink"], shadow_tint=(0.77, 0.76, 0.80), highlight_tint=(1.09, 1.09, 1.10))
    paint_cel_fold(sub, u, v, (0.645, 0.32), (0.600, 0.24), (0.558, 0.14),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["orange_ink"], shadow_tint=(0.77, 0.76, 0.80), highlight_tint=(1.09, 1.09, 1.10))
    # Gentle back shoulder-blade drape folds (strictly inside back teal panel!)
    paint_cel_fold(sub, u, v, (0.165, 0.65), (0.132, 0.56), (0.095, 0.45),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.76, 0.77, 0.82), highlight_tint=(1.08, 1.08, 1.10))
    paint_cel_fold(sub, u, v, (0.835, 0.65), (0.868, 0.56), (0.905, 0.45),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.76, 0.77, 0.82), highlight_tint=(1.08, 1.08, 1.10))

    # Crisp double-needle bottom jersey hem stitch + dark bottom edge
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.88, PAL["char_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.036))) * 0.48, PAL["orange_ink"])

    # Breathable athletic mesh-jersey micro-weave!
    apply_athletic_mesh_weave(sub, u, v, strength=0.019, freq_u=220.0, freq_v=180.0, seed=11)

    # =========================================================================
    # ZONE B1: Jersey Collar (Outer Dark Rib/Polo Collar v=[0..0.76] + Clean Single-Color
    # Inner Collar Wall v=[0.80..1.00] with ZERO zebra stripes!)
    # u=0.50 FRONT CENTER, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["char_mid"]
    sub[..., 3] = 1.0
    in_outer = 1.0 - smoothstep(0.76, 0.79, v)

    # Subtle rib/knit shading on outer dark collar
    c_rib = np.cos(u * 48.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_outer * 0.25, PAL["char_hi"])
    blend_rgb(sub, smoothstep(-0.20, -0.88, c_rib) * in_outer * 0.35, PAL["char_shd"])
    blend_rgb(sub, smoothstep(0.45, 0.75, v) * in_outer * 0.30, PAL["char_hi"])

    # Vibrant orange front V-notch / V-placket accent at u = 0.50 on outer collar!
    du_c = np.abs(u - 0.50)
    if not is_male:
        # Manekina: crisp vertical orange accent slit notch at front center + thin white collar base edge
        notch_org = (1.0 - smoothstep(0.014, 0.022, du_c)) * smoothstep(0.06, 0.12, v) * (1.0 - smoothstep(0.62, 0.68, v)) * in_outer
        notch_blk = (1.0 - smoothstep(0.032, 0.040, du_c)) * smoothstep(0.02, 0.08, v) * (1.0 - smoothstep(0.70, 0.76, v)) * in_outer
        blend_rgb(sub, notch_blk, PAL["char_ink"])
        blend_rgb(sub, notch_org, PAL["orange_mid"])
        # Subtle pale-white sport piping right along bottom collar seam
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, v)) * in_outer * 0.75, PAL["white_soft"])
    else:
        # Manekin: folded dark charcoal polo collar with sharp crisp orange V-chevron placket border!
        d_vl = _sd_segment(u, v, 0.500, 0.06, 0.442, 0.72) - 0.014
        d_vr = _sd_segment(u, v, 0.500, 0.06, 0.558, 0.72) - 0.014
        d_v_org = np.minimum(d_vl, d_vr)
        d_v_blk = d_v_org - 0.010
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.004, d_v_blk)) * in_outer, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.004, d_v_org)) * in_outer, PAL["orange_mid"])
        # Clean crisp polo collar bottom hem edge & fold highlight
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, v)) * in_outer * 0.85, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.040, np.abs(v - 0.54))) * (smoothstep(0.04, 0.08, du_c)) * in_outer * 0.42, PAL["char_hi"])

    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=90.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=29)
    # Clean uniform single-color interior wall (v >= 0.79): zero patterns, zero stripes!
    blend_rgb(sub, smoothstep(0.78, 0.81, v), PAL["char_shd"])

    # =========================================================================
    # ZONE B2: 3D Athletic Terrycloth Wristband (Woman: Teal+White; Man: Orange+Charcoal)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_WRISTBAND)
    sub[..., 3] = 1.0
    if not is_male:
        # Manekina: Vibrant teal terrycloth wristband with crisp double white stripes!
        sub[..., :3] = PAL["teal_mid"]
        blend_rgb(sub, smoothstep(0.25, 0.75, v) * 0.40, PAL["teal_lit"])
        w_s1 = 1.0 - smoothstep(0.045, 0.065, np.abs(v - 0.30))
        w_s2 = 1.0 - smoothstep(0.045, 0.065, np.abs(v - 0.70))
        blend_rgb(sub, np.maximum(w_s1, w_s2), PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.minimum(v, 1.0 - v))) * 0.75, PAL["teal_ink"])
    else:
        # Manekin: Dark charcoal top/bottom trim + vibrant orange center band + crisp white graphic!
        sub[..., :3] = PAL["orange_mid"]
        blend_rgb(sub, (1.0 - smoothstep(0.24, 0.27, np.minimum(v, 1.0 - v))), PAL["char_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.045, np.abs(v - 0.26))) * 0.85, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.045, np.abs(v - 0.74))) * 0.85, PAL["char_ink"])
        # Crisp white athletic chevron accent on outer wrist (u ~ 0.50)
        d_wb = np.minimum(
            _sd_segment(u, v, 0.40, 0.42, 0.50, 0.58) - 0.028,
            _sd_segment(u, v, 0.50, 0.58, 0.60, 0.42) - 0.028,
        )
        blend_rgb(sub, 1.0 - smoothstep(-0.01, 0.01, d_wb), PAL["white_pure"])
    # Terrycloth ribbed micro-texture
    t_rib = np.cos(u * 34.0 * math.pi * 2.0)
    modulate_lighting(sub, smoothstep(-0.2, -0.9, t_rib) * 0.22, smoothstep(0.2, 0.9, t_rib) * 0.14)

    # =========================================================================
    # ZONE B3: Warm Anime Skin Swatch (Median bright alpha=1.0 cheek + BaseSkin wrist hand match!)
    # =========================================================================
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    # Sample BaseSkin wrist/hand tone directly from mannequin atlas lower-left arm/hand swatch so
    # BareArm transitions invisibly into BaseSkin wrists/hands with ZERO color step!
    wrist_patch = src_arr[int(0.105 * sh):int(0.135 * sh), int(0.025 * sw):int(0.060 * sw), :]
    valid_wr = (wrist_patch[..., 3] > 0.95) & (wrist_patch[..., 0] > 0.75) & (wrist_patch[..., 1] > 0.65)
    if np.any(valid_wr):
        med_wr = np.median(wrist_patch[valid_wr, :3], axis=0)
        skin_wrist = (float(med_wr[0]), float(med_wr[1]), float(med_wr[2]))
    else:
        skin_wrist = (0.957, 0.827, 0.800)
    skin_shd = (skin_base[0] * 0.91, skin_base[1] * 0.84, skin_base[2] * 0.81)

    sub, u, v = zone_slice(ZONE_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Upper sub-zone (ZONE_SKIN_NECK: local v in [0.55..1.0]): subtle soft chin shadow at top front
    neck_chin = smoothstep(0.76, 0.98, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, neck_chin * 0.65, skin_shd)
    # Lower sub-zone (ZONE_SKIN_LIMB: local v in [0.0..0.50]): smoothly blend bottom wrist end (v -> 0)
    # into exact BaseSkin wrist/hand RGB so BareArm -> BaseSkin hand join is 100% seamless!
    wrist_blend = (1.0 - smoothstep(0.02, 0.24, v)) * (1.0 - smoothstep(0.48, 0.54, v))
    blend_rgb(sub, wrist_blend, skin_wrist)
    limb_in = (1.0 - smoothstep(0.48, 0.54, v)) * (1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, limb_in * 0.14, skin_shd)

    # =========================================================================
    # ZONE C: Color-Blocked Raglan Short Sleeves
    # u=0.50 OUTER LATERAL ARM (white shoulder racing stripe + dark armband badge!)
    # u=0/1 INNER UNDERARM (dark charcoal gusset matching torso side panel!)
    # v=0.00 SHORT SLEEVE HEM -> v=1.00 SHOULDER WELD
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["teal_mid"]
    sub[..., 3] = 1.0

    # Broad athletic jersey sheen on teal upper/front sleeve
    slv_hi = smoothstep(0.18, 0.85, v) * (1.0 - smoothstep(0.12, 0.38, np.abs(u - 0.50)))
    blend_rgb(sub, slv_hi * 0.55, PAL["teal_lit"])

    # Dark charcoal underarm gusset panel (u near 0.0 / 1.0) flowing cleanly into torso dark side panel!
    du_in = np.minimum(u, 1.0 - u)
    in_gusset = (1.0 - smoothstep(0.175, 0.188, du_in)) * (1.0 - smoothstep(0.72, 0.82, v))
    blend_rgb(sub, in_gusset, PAL["char_mid"])
    blend_rgb(sub, in_gusset * (1.0 - smoothstep(0.02, 0.12, du_in)) * 0.52, PAL["char_shd"])
    gusset_edge = (1.0 - smoothstep(0.003, 0.007, np.abs(du_in - 0.182))) * (1.0 - smoothstep(0.72, 0.80, v))
    blend_rgb(sub, gusset_edge * 0.85, PAL["char_ink"])

    # Crisp WHITE shoulder-to-cuff outer racing stripe centered at u = 0.50!
    du_out = np.abs(u - 0.50)
    w_stripe_hw = 0.105 if is_male else 0.095
    in_w_stripe = (1.0 - smoothstep(w_stripe_hw, w_stripe_hw + 0.008, du_out)) * smoothstep(0.06, 0.09, v)
    blend_rgb(sub, in_w_stripe, PAL["white_pure"])
    # Subtle soft highlight & crisp dark ink border edging the white shoulder stripe
    w_edge = (1.0 - smoothstep(0.003, 0.007, np.abs(du_out - (w_stripe_hw + 0.004)))) * smoothstep(0.08, 0.12, v)
    blend_rgb(sub, w_edge * 0.82, PAL["teal_ink"])

    # Dark charcoal armband badge markings redacted to clean continuous white shoulder racing stripe!

    # Pale mint-white sport cuff trim stripe at the short-sleeve hem (v in [0.06..0.16])
    in_cuff_band = smoothstep(0.055, 0.070, v) * (1.0 - smoothstep(0.148, 0.162, v)) * (1.0 - in_gusset)
    blend_rgb(sub, in_cuff_band, PAL["mint_cuff"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.155))) * (1.0 - in_gusset) * 0.85, PAL["teal_ink"])
    # Inner hem lip (v < 0.055, rolled inside short sleeve): clean dark-teal/charcoal interior!
    blend_rgb(sub, 1.0 - smoothstep(0.048, 0.062, v), PAL["teal_deep"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.060))) * 0.88, PAL["char_ink"])

    # Soft HoYoverse short-sleeve athletic drape creases (shaded OVER white stripe & teal!)
    paint_cel_fold(sub, u, v, (0.20, 0.58), (0.31, 0.48), (0.42, 0.36),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.55,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.09, 1.09, 1.11))
    paint_cel_fold(sub, u, v, (0.80, 0.58), (0.69, 0.48), (0.58, 0.36),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.55,
                   ink_rgb=PAL["teal_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.09, 1.09, 1.11))

    apply_athletic_mesh_weave(sub, u, v, strength=0.018, freq_u=150.0, freq_v=110.0, seed=41)

    # Pre-fill entire shorts/pelvis band (v in [0.078, 0.342]) with solid matte charcoal so the
    # 16-px buffer gutters between ZONE_PELVIS, ZONE_BOTTOM_R, and ZONE_BOTTOM_L have ZERO orange bleed!
    y_sh_lo = int(round(0.078 * size))
    y_sh_hi = int(round(0.342 * size))
    canvas[y_sh_lo:y_sh_hi, half:, :3] = PAL["char_mid"]
    canvas[y_sh_lo:y_sh_hi, half:, 3] = 1.0

    # =========================================================================
    # ZONE D1: Shorts Pelvis/Hip Zone (Continuous Orange/White Side Piping 1:1 with Legs!)
    # =========================================================================
    # EXACT shared side-stripe half-widths across ZONE_PELVIS, ZONE_BOTTOM_L, and ZONE_BOTTOM_R!
    # Because n_pw=24 (M=12) welds 1-to-1 to 24-vert legs (K=11), Δu_pelvis == Δu_leg == 1/24 exactly!
    STRIPE_ORG_HW = 0.068 if not is_male else 0.056
    STRIPE_EDGE_HW = STRIPE_ORG_HW + 0.012

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["char_mid"]
    sub[..., 3] = 1.0

    # Broad lifted matte-charcoal athletic sheen matching legs seamlessly
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["char_hi"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["char_hi"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.40, PAL["char_shd"])

    # Front center fly seam + natural athletic shorts crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.12),
                    width=0.0032, ink_rgb=PAL["char_ink"], ink_strength=0.78)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.35, 0.52),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=PAL["char_ink"], shadow_tint=(0.66, 0.65, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.65, 0.52),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=PAL["char_ink"], shadow_tint=(0.66, 0.65, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    # Back center seam + under-seat subtle athletic drape creases
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0032, ink_rgb=PAL["char_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.02, 0.24), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.60, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["char_ink"], shadow_tint=(0.62, 0.62, 0.68), highlight_tint=(1.20, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.98, 0.24), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.60, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["char_ink"], shadow_tint=(0.62, 0.62, 0.68), highlight_tint=(1.20, 1.20, 1.24))

    # Razor-straight continuous outer-hip vibrant orange side stripes at u = 0.25 & u = 0.75!
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        edge_h = 1.0 - smoothstep(STRIPE_EDGE_HW, STRIPE_EDGE_HW + 0.007, du_h)
        org_h = 1.0 - smoothstep(STRIPE_ORG_HW, STRIPE_ORG_HW + 0.007, du_h)
        blend_rgb(sub, edge_h, PAL["char_jet"])
        blend_rgb(sub, org_h, PAL["orange_mid"])
        blend_rgb(sub, org_h * (1.0 - smoothstep(0.015, STRIPE_ORG_HW, du_h)) * 0.35, PAL["orange_hi"])

    apply_athletic_mesh_weave(sub, u, v, strength=0.020, freq_u=180.0, freq_v=85.0, seed=53)

    # =========================================================================
    # ZONE D2: Shorts Legs — BOTH Right (`ZONE_BOTTOM_R` with stencil #10) & Left (`ZONE_BOTTOM_L`)
    # u=0.50 = EXACT OUTER LATERAL LEG (razor-straight continuation of pelvis orange stripe!)
    # u=0.75 = FRONT THIGH; u=0.25 = BACK THIGH; u=0/1 = INNER INSEAM
    # =========================================================================
    def paint_shorts_leg_zone(zone, draw_number_10: bool) -> None:
        sub_l, ul, vl = zone_slice(zone)
        sub_l[..., :3] = PAL["char_mid"]
        sub_l[..., 3] = 1.0

        # Inner thigh AO & soft front/back tubular cloth volume sheen
        inner_l = (1.0 - smoothstep(0.04, 0.24, np.minimum(ul, 1.0 - ul))) * (1.0 - smoothstep(0.76, 0.98, vl))
        blend_rgb(sub_l, inner_l * 0.62, PAL["char_shd"])
        f_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(ul - 0.74))) * smoothstep(0.10, 0.90, vl)
        b_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(ul - 0.26))) * smoothstep(0.14, 0.88, vl)
        blend_rgb(sub_l, np.maximum(f_sheen * 0.56, b_sheen * 0.34), PAL["char_hi"])
        blend_rgb(sub_l, (1.0 - smoothstep(0.004, 0.011, np.minimum(ul, 1.0 - ul))) * 0.72, PAL["char_ink"])

        # Subtle charcoal-grey stencil `10` printed on Right front thigh (u ~ 0.72) ONLY!
        if draw_number_10:
            _draw_stencil_10(
                sub_l, ul, vl,
                cx=0.725, cy=0.40 if not is_male else 0.34,
                scale_u=0.068, scale_v=0.21 if not is_male else 0.17,
                rgb=PAL["shorts_num"],
                outline_rgb=PAL["shorts_num_edge"],
                alpha_scale=0.82,
            )

        # Razor-straight continuous outer lateral orange side stripe + iconic split-hem chevron notch!
        du_s = np.abs(ul - 0.50)
        in_hem_body = smoothstep(0.045, 0.065, vl)
        if not is_male:
            # Manekina: bold vibrant orange side stripe flaring gently at hem into inverted white/orange chevron!
            flare = smoothstep(0.42, 0.08, vl) * 0.058
            org_w = STRIPE_ORG_HW + flare
            edge_w = STRIPE_EDGE_HW + flare
            edge_m = (1.0 - smoothstep(edge_w, edge_w + 0.007, du_s)) * in_hem_body
            org_m = (1.0 - smoothstep(org_w, org_w + 0.007, du_s)) * in_hem_body
            blend_rgb(sub_l, edge_m, PAL["char_jet"])
            blend_rgb(sub_l, org_m, PAL["orange_mid"])
            blend_rgb(sub_l, org_m * (1.0 - smoothstep(0.015, STRIPE_ORG_HW, du_s)) * 0.35, PAL["orange_hi"])
            # Crisp white V-chevron notch tucked inside the flared orange hem!
            d_notch_w = _sd_polygon(ul, vl, [(0.425, 0.05), (0.500, 0.36), (0.575, 0.05)])
            d_notch_in = _sd_polygon(ul, vl, [(0.458, 0.05), (0.500, 0.22), (0.542, 0.05)])
            blend_rgb(sub_l, (1.0 - smoothstep(-0.004, 0.004, d_notch_w)) * in_hem_body, PAL["white_pure"])
            blend_rgb(sub_l, (1.0 - smoothstep(-0.004, 0.004, d_notch_in)) * in_hem_body, PAL["char_jet"])
        else:
            # Manekin: crisp straight vibrant orange side stripe + subtle white trim & bottom corner notch!
            flare = smoothstep(0.24, 0.06, vl) * 0.032
            org_w = STRIPE_ORG_HW + flare
            edge_w = STRIPE_EDGE_HW + flare
            edge_m = (1.0 - smoothstep(edge_w, edge_w + 0.007, du_s)) * in_hem_body
            org_m = (1.0 - smoothstep(org_w, org_w + 0.007, du_s)) * in_hem_body
            blend_rgb(sub_l, edge_m, PAL["char_jet"])
            blend_rgb(sub_l, org_m, PAL["orange_mid"])
            blend_rgb(sub_l, org_m * (1.0 - smoothstep(0.012, STRIPE_ORG_HW, du_s)) * 0.32, PAL["orange_hi"])
            # Small crisp white athletic vent notch at bottom outer hem
            d_notch_w = _sd_polygon(ul, vl, [(0.455, 0.05), (0.500, 0.20), (0.545, 0.05)])
            d_notch_in = _sd_polygon(ul, vl, [(0.474, 0.05), (0.500, 0.13), (0.526, 0.05)])
            blend_rgb(sub_l, (1.0 - smoothstep(-0.004, 0.004, d_notch_w)) * in_hem_body, PAL["white_pure"])
            blend_rgb(sub_l, (1.0 - smoothstep(-0.004, 0.004, d_notch_in)) * in_hem_body, PAL["char_jet"])

        # HoYoverse athletic shorts drape creases (shaded OVER stripes & #10!)
        paint_cel_fold(sub_l, ul, vl, (0.88, 0.86), (0.80, 0.52), (0.75, 0.14),
                       shadow_width=0.044, highlight_width=0.032, ink_width=0.0030,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=PAL["char_ink"], shadow_tint=(0.66, 0.65, 0.72), highlight_tint=(1.16, 1.16, 1.20))
        paint_cel_fold(sub_l, ul, vl, (0.96, 0.76), (0.84, 0.60), (0.72, 0.44),
                       shadow_width=0.038, highlight_width=0.028, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=PAL["char_ink"], shadow_tint=(0.66, 0.65, 0.72), highlight_tint=(1.16, 1.16, 1.20))
        paint_cel_fold(sub_l, ul, vl, (0.14, 0.82), (0.22, 0.50), (0.28, 0.14),
                       shadow_width=0.042, highlight_width=0.030, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                       ink_rgb=PAL["char_ink"], shadow_tint=(0.66, 0.65, 0.72), highlight_tint=(1.15, 1.15, 1.19))

        # Crisp hem stitch & turned-under dark interior lip (v < 0.055)
        blend_rgb(sub_l, (1.0 - smoothstep(0.045, 0.062, vl)), PAL["char_shd"])
        blend_rgb(sub_l, (1.0 - smoothstep(0.005, 0.013, np.abs(vl - 0.062))) * 0.88, PAL["char_ink"])
        blend_rgb(sub_l, (1.0 - smoothstep(0.005, 0.012, np.abs(vl - 0.105))) * (1.0 - edge_m) * 0.55, PAL["char_ink"])

        apply_athletic_mesh_weave(sub_l, ul, vl, strength=0.022, freq_u=165.0, freq_v=110.0, seed=61 if draw_number_10 else 67)

    paint_shorts_leg_zone(ZONE_BOTTOM_R, draw_number_10=False)
    paint_shorts_leg_zone(ZONE_BOTTOM_L, draw_number_10=False)

    # =========================================================================
    # ZONE E1: Knee-High Athletic Soccer Socks (Woman: Teal+White; Man: Charcoal+White+Teal)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., 3] = 1.0
    if not is_male:
        # Manekina: Vibrant teal knee-high soccer socks with crisp double white top bands + white calf chevron!
        sub[..., :3] = PAL["teal_mid"]
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * 0.45, PAL["teal_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))) * 0.45, PAL["teal_shd"])
        # Double crisp white athletic top cuff stripes
        b1 = 1.0 - smoothstep(0.032, 0.046, np.abs(v - 0.90))
        b2 = 1.0 - smoothstep(0.022, 0.034, np.abs(v - 0.81))
        blend_rgb(sub, np.maximum(b1, b2), PAL["white_pure"])
        # Sleek white athletic calf chevron graphic along OUTER sides of calf (u=0.25 & u=0.75, clean front shin!)
        d_sc1 = _sd_polygon(u, v, [(0.22, 0.44), (0.26, 0.68), (0.30, 0.64), (0.26, 0.44)])
        d_sc2 = _sd_polygon(u, v, [(0.70, 0.64), (0.74, 0.68), (0.78, 0.44), (0.74, 0.44)])
        blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.005, np.minimum(d_sc1, d_sc2))) * 0.88, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.72, PAL["teal_ink"])
    else:
        # Manekin: Rich dark charcoal knee-high soccer socks with crisp white + teal top cuff stripes!
        sub[..., :3] = PAL["char_mid"]
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * 0.42, PAL["char_hi"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))) * 0.50, PAL["char_shd"])
        # Bold crisp white top band + vibrant teal accent band just above it (exact Manekin poster match!)
        b_teal = 1.0 - smoothstep(0.026, 0.038, np.abs(v - 0.91))
        b_wht = 1.0 - smoothstep(0.042, 0.054, np.abs(v - 0.81))
        blend_rgb(sub, b_teal, PAL["teal_lit"])
        blend_rgb(sub, b_wht, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.86))) * 0.80, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.82, PAL["char_ink"])
    # Fine knit vertical athletic sock ribbing
    s_rib = np.cos(u * 26.0 * math.pi * 2.0)
    modulate_lighting(sub, smoothstep(-0.15, -0.88, s_rib) * 0.24, smoothstep(0.15, 0.88, s_rib) * 0.14)
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=71)

    # =========================================================================
    # ZONE E2: Sporty Athletic Soccer Trainers / Running Sneakers
    # u=0.50 TOE/TONGUE FRONT, u=0.25/0.75 SIDES, u=0/1 HEEL, v=0 SOLE -> v=1 COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., 3] = 1.0
    if not is_male:
        # Manekina: Warm golden-amber & crisp white athletic sneakers with dark laces & teal collar detail!
        sub[..., :3] = PAL["shoe_w_upper"]
        blend_rgb(sub, smoothstep(0.32, 0.72, v) * (1.0 - smoothstep(0.12, 0.36, np.abs(u - 0.50))) * 0.45, PAL["shoe_w_lit"])
        # Crisp white midsole + amber-brown sporty cleat/grip outsole
        blend_rgb(sub, 1.0 - smoothstep(0.28, 0.31, v), PAL["shoe_w_sole"])
        blend_rgb(sub, 1.0 - smoothstep(0.10, 0.13, v), PAL["shoe_w_tread"])
        blend_rgb(sub, 1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.30)), PAL["char_ink"])
        # White side quarter & sporty swoop accents
        swoop_w = (
            smoothstep(0.36, 0.42, v) * (1.0 - smoothstep(0.58, 0.64, v))
            * smoothstep(0.16, 0.20, np.abs(u - 0.50)) * (1.0 - smoothstep(0.38, 0.42, np.abs(u - 0.50)))
        )
        blend_rgb(sub, swoop_w, PAL["white_pure"])
        # White toe-box trim & crisp tongue with dark criss-cross laces
        tongue = (1.0 - smoothstep(0.11, 0.13, np.abs(u - 0.50))) * smoothstep(0.48, 0.52, v)
        blend_rgb(sub, tongue, PAL["white_pure"])
        for lv in (0.58, 0.68, 0.78):
            dl1 = _sd_segment(u, v, 0.40, lv - 0.03, 0.60, lv + 0.03)
            dl2 = _sd_segment(u, v, 0.40, lv + 0.03, 0.60, lv - 0.03)
            blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.minimum(dl1, dl2))) * tongue, PAL["shoe_w_tread"])
        # Subtle teal-white padded ankle collar rim
        collar = smoothstep(0.82, 0.86, v) * (1.0 - tongue)
        blend_rgb(sub, collar, PAL["white_pure"])
        blend_rgb(sub, smoothstep(0.90, 0.94, v) * (1.0 - tongue), PAL["teal_mid"])
    else:
        # Manekin: Vibrant cyan-teal & dark charcoal athletic sneakers with golden-orange racing swoosh!
        sub[..., :3] = PAL["shoe_m_upper"]
        blend_rgb(sub, smoothstep(0.34, 0.76, v) * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.48, PAL["shoe_m_lit"])
        # Sporty golden-amber athletic sole + dark grippy tread
        blend_rgb(sub, 1.0 - smoothstep(0.27, 0.30, v), PAL["shoe_m_sole"])
        blend_rgb(sub, 1.0 - smoothstep(0.09, 0.12, v), PAL["shoe_m_tread"])
        blend_rgb(sub, 1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.29)), PAL["char_ink"])
        # Dark charcoal heel counter & side stabilizer panel
        heel_p = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.29, 0.32, v) * (1.0 - smoothstep(0.76, 0.80, v))
        side_dark = (
            smoothstep(0.31, 0.34, v) * (1.0 - smoothstep(0.56, 0.60, v))
            * smoothstep(0.15, 0.19, np.abs(u - 0.50)) * (1.0 - smoothstep(0.41, 0.45, np.abs(u - 0.50)))
        )
        blend_rgb(sub, np.maximum(heel_p, side_dark), PAL["shoe_m_dark"])
        # Iconic vibrant golden-orange diagonal side racing swoosh stripe!
        for sgn_sw in (-1.0, 1.0):
            u_a = 0.50 + sgn_sw * 0.17
            u_b = 0.50 + sgn_sw * 0.41
            d_sw = _sd_segment(u, v, u_a, 0.38, u_b, 0.56)
            blend_rgb(sub, (1.0 - smoothstep(0.022, 0.034, d_sw)) * smoothstep(0.30, 0.33, v), PAL["orange_mid"])
        # Cyan-lit tongue with crisp white athletic laces
        tongue = (1.0 - smoothstep(0.11, 0.13, np.abs(u - 0.50))) * smoothstep(0.48, 0.52, v)
        blend_rgb(sub, tongue, PAL["shoe_m_lit"])
        for lv in (0.58, 0.68, 0.78):
            dl1 = _sd_segment(u, v, 0.40, lv - 0.03, 0.60, lv + 0.03)
            dl2 = _sd_segment(u, v, 0.40, lv + 0.03, 0.60, lv - 0.03)
            blend_rgb(sub, (1.0 - smoothstep(0.011, 0.021, np.minimum(dl1, dl2))) * tongue, PAL["white_pure"])
        # Dark charcoal collar with crisp cyan rim
        collar = smoothstep(0.82, 0.86, v) * (1.0 - tongue)
        blend_rgb(sub, collar, PAL["shoe_m_dark"])
        blend_rgb(sub, smoothstep(0.91, 0.95, v) * (1.0 - tongue), PAL["shoe_m_lit"])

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


# -----------------------------------------------------------------------------
# Main Garment Assembly for Verdant Chase (Female & Male)
# -----------------------------------------------------------------------------

def build_slate_suit_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "slate-suit"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_slate_suit_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "slate-suit"), None)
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
        t_hd = 0.16 * _sstep(neck_z + 0.008 * s, neck_z + 0.052 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep Head/Ears + Hands/Wrists ONLY; cull 100% of Chest, Hips, Arms, Legs, Feet)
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
            # Keep only ~1.4 cm of wrist transition stub so sculpted BareArm tucks seamlessly into the hand!
            if c.z > p_wr_l.z + 0.014 * s:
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
    # 2. Anatomical S-Curve Body Profile + Single 36-Seg Smooth Anime Neck (Capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.012 if not is_male else 0.008)
    z_hem = hips_z - (0.044 if not is_male else 0.064) * s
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

    def torso_jersey_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.12) -> tuple[float, float, float]:
        """Return sleek athletic soccer-jersey `(y_front, y_back, rx)` strictly narrower than LeftArm.x!"""
        ease_x = (0.0055 if not is_male else 0.0075) * s + extra_pad
        ease_f = (0.0070 if not is_male else 0.0085) * s + extra_pad
        ease_b = (0.0075 if not is_male else 0.0090) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped strictly at 0.88 Head so boy/girl anime_face refit NEVER deletes NeckSkin!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.070 * s, 0.070 * s, -0.068 * s, 0.064 * s, 0.00),
        (neck_z - 0.024 * s, 0.052 * s, -0.048 * s, 0.046 * s, 0.22),
        (neck_z + 0.004 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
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

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED ATHLETIC JERSEY + RAGLAN SHORT SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.012 if not is_male else 0.014) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Collar scoop depth (Manekina: neat crew-V split; Manekin: sporty polo V-neck!)
    z_v_apex = z_neck_rim - (0.048 if not is_male else 0.072) * s
    wf_base = 0.22 if not is_male else 0.54
    n_u = 48
    # Vertical rings 10..14 (4 vertical steps) x 8 circumferential cols -> 24-vert armhole loop!
    v_levels = [
        (0.000, z_hem + 0.004 * s,     -0.004 * s, 0.0, 0.0, wf_base),        # 0 hidden inner hem return
        (0.012, z_hem,                 0.004 * s,  0.4, 0.2, wf_base),        # 1 crisp athletic bottom hem
        (0.065, z_hem + 0.022 * s,     0.003 * s,  0.3, 0.2, wf_base),        # 2
        (0.140, z_hem + 0.054 * s,     0.002 * s,  0.2, 0.2, wf_base),        # 3 lower hip drape
        (0.220, z_hem + 0.088 * s,     0.001 * s,  0.15, 0.2, wf_base),       # 4
        (0.300, z_hem + 0.122 * s,     0.000 * s,  0.1, 0.15, wf_base),       # 5 slim waist S-curve
        (0.385, z_hem + 0.158 * s,     0.000 * s,  0.1, 0.15, wf_base),       # 6
        (0.475, z_hem + 0.195 * s,     0.001 * s,  0.0, 0.10, wf_base),       # 7 mid ribcage
        (0.555, z_hem + 0.230 * s,     0.001 * s,  0.0, 0.10, wf_base),       # 8
        (0.610, sh_z - 0.108 * s,      0.001 * s,  0.0, 0.05, wf_base * 0.8), # 9
        (0.655, sh_z - 0.080 * s,      0.001 * s,  0.0, 0.05, wf_base * 0.7), # 10 <- armhole bottom (armpit!)
        (0.740, sh_z - 0.038 * s,      0.001 * s,  0.0, 0.0,  wf_base * 0.5), # 11
        (0.825, sh_z - 0.004 * s,      0.000 * s,  0.0, 0.0,  wf_base * 0.3), # 12
        (0.900, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0,  0.02),          # 13
        (0.960, sh_z + 0.032 * s,      -0.002 * s, 0.0, 0.0,  0.00),          # 14 <- armhole top
        (0.988, neck_z - 0.012 * s,    -0.001 * s, 0.0, 0.0,  0.00),          # 15 collar base seam (strictly outside collar inner wall!)
        (1.000, neck_z - 0.020 * s,    -0.003 * s, 0.0, 0.0,  0.00),          # 16 hidden return tucked inside collar wall
    ]

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_jersey_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.44:
            # Smooth organic athletic jersey drape from waist down over hips (ZERO angular step shelf!)
            # Woman flows in a gentle A-line curve; Man falls in a relaxed straight athletic silhouette!
            hem_w = 1.0 - _sstep(0.02, 0.44, v_uv)
            target_rx = x_outer_top_leg + 0.005 * s
            rx = rx * (1.0 - hem_w) + max(rx, target_rx) * hem_w
        if v_uv >= 0.96:
            # Keep jersey top collar seam cleanly outside NeckSkin + inside outer collar shell
            rx = max(rx, nk_r * 1.48)
            yf = min(yf, -(nk_r * 1.38))
            yb = max(yb, nk_r * 1.32)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0024 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0016 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.78:
                # Smooth front V/crew scoop matching the sculpted collar cleanly (zero jersey peeking inside!)
                front_v = max(0.0, math.cos(az)) ** (1.75 if not is_male else 2.20)
                back_v = max(0.0, -math.cos(az)) ** 1.40
                drop_f = max(0.038 * s, (z_ring - (z_v_apex - 0.006 * s)))
                drop_b = max(0.012 * s, (z_ring - (neck_z - 0.016 * s)))
                t_top = _sstep(0.78, 0.985, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.16:
                # Subtle athletic jersey curved drop-tail hem in back
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.16)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric RAGLAN SHORT SLEEVES (rolled hem -> mid-biceps -> 3-ring rounded deltoid dome!)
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

        # Short sleeve length: mid-lower upper arm (just above elbow, matching both Verdant Chase refs!)
        f_hem = 0.68 if not is_male else 0.76
        r_slv = (0.041 if not is_male else 0.047) * s
        # (pt, rad, v_uv, wave, ripple, custom_tang_or_None)
        slv_profile = [
            # Rolled inward hem lip (v < 0.055, tucked cleanly inside short sleeve for real cloth thickness!)
            (p_sh.lerp(p_el, f_hem - 0.045), r_slv * 0.84, 0.000, 0.0, 0.0, None),
            (p_sh.lerp(p_el, f_hem),         r_slv * 0.96, 0.045, 0.0, 0.0, None),
            (p_sh.lerp(p_el, f_hem),         r_slv * 1.03, 0.080, 0.25, 0.15, None),
            (p_sh.lerp(p_el, f_hem * 0.84),  r_slv * 1.04, 0.220, 0.30, 0.20, None),
            (p_sh.lerp(p_el, f_hem * 0.68),  r_slv * 1.04, 0.380, 0.20, 0.15, None),
            (p_sh.lerp(p_el, f_hem * 0.52),  r_slv * 1.05, 0.540, 0.10, 0.10, None),
            (p_sh.lerp(p_el, f_hem * 0.38),  r_slv * 1.06, 0.680, 0.0,  0.05, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from collar to arm!
            (p_sh.lerp(p_el, 0.240),         r_slv * 1.08, 0.790, 0.0,  0.0,  Vector((-sgn * 0.38, 0.0, 0.925)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.032 * s)), r_slv * 1.10, 0.875, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.014 * s, 0.0, -0.022 * s)), r_slv * 1.12, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24  # Exact 1-to-1 match with 24-vert armhole perimeter!
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            else:
                # Keep tangent pointing up along arm axis even on rolled lip
                tang = -arm_dir_u_n
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = (out_pref - tang * out_pref.dot(tang))
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            # 100% concentric around bone axis (`out_shift = 0`), with subtle inner-armpit ease only
            upper_inner_ease = _sstep(0.45, 0.65, v_uv) * (1.0 - _sstep(0.78, 0.90, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0016 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(4.0 * a))
                    + 0.0010 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.14 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.95))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.080, depth=0.0026 * s, short=True
        )

    def w_jersey_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    jersey_obj = build_welded_top_with_sleeves(
        f"{out_stem}_JerseyWhole",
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
        weight_fn=w_jersey_whole,
        taper_val=0.0,
    )
    # Disable inverted-hull outlines on hidden top neckline return (`v >= 0.965`) and hidden inner
    # short-sleeve hem lip (`v <= 0.048` in ZONE_SLEEVE) so zero dark outline artifacts ever poke through!
    uv0_jw = jersey_obj.data.uv_layers.get("UVMap")
    uv1_jw = jersey_obj.data.uv_layers.get("OutlineTaper")
    if uv0_jw is not None and uv1_jw is not None:
        (_, _), (tv0, tv1) = ZONE_TORSO
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.962)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.010)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_slv_in_cut = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.044)
        for poly in jersey_obj.data.polygons:
            vs_p = [uv0_jw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= tv0 - 1e-4 and (max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut):
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_slv_in_cut:
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. CLEAN ROLLED DOUBLE-WALLED JERSEY COLLAR (48 segs, Single-Color Interior, OutlineTaper=1.0!)
    # -------------------------------------------------------------------------
    # Outer wall (v in [0..0.76]) -> smooth thick rounded rim -> clean single-color inner wall
    # (v in [0.80..1.00], OutlineTaper = 1.0) turning 90 deg cleanly into NeckSkin (zero zigzag!).
    yf_col_f = abs(body.torso_bounds(z_v_apex)[0]) + (0.008 if not is_male else 0.010) * s
    yb_col_b = abs(body.torso_bounds(neck_z - 0.014 * s)[1]) + (0.010 if not is_male else 0.012) * s
    rx_col_base = nk_r * (1.58 if not is_male else 1.72)

    if not is_male:
        # Manekina: Crisp ribbed dark charcoal crew-V sport collar with orange front slit notch!
        col_specs = [
            # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back)
            (0.00, z_v_apex - 0.008 * s, neck_z - 0.016 * s, neck_z - 0.014 * s, rx_col_base + 0.001 * s, yf_col_f + 0.004 * s, yb_col_b + 0.003 * s),
            (0.18, z_v_apex - 0.002 * s, neck_z - 0.008 * s, neck_z - 0.006 * s, rx_col_base + 0.002 * s, yf_col_f + 0.005 * s, yb_col_b + 0.004 * s),
            (0.45, z_v_apex + 0.008 * s, neck_z + 0.001 * s, neck_z + 0.003 * s, nk_r * 1.32,           yf_col_f - 0.004 * s, nk_r * 1.20),
            (0.68, z_v_apex + 0.015 * s, neck_z + 0.008 * s, neck_z + 0.010 * s, nk_r * 1.22,           nk_r * 1.26,          nk_r * 1.14),
            # Smooth rolled top rim (>= 6 mm wall thickness)
            (0.76, z_v_apex + 0.016 * s, neck_z + 0.010 * s, neck_z + 0.012 * s, nk_r * 1.15,           nk_r * 1.18,          nk_r * 1.08),
            # Clean single-color inner wall descending into NeckSkin (OutlineTaper = 1.0!)
            (0.84, z_v_apex + 0.011 * s, neck_z + 0.005 * s, neck_z + 0.006 * s, nk_r * 1.05,           nk_r * 1.06,          nk_r * 0.99),
            (1.00, z_v_apex - 0.008 * s, neck_z - 0.014 * s, neck_z - 0.014 * s, nk_r * 0.90,           nk_r * 0.90,          nk_r * 0.86),
        ]
    else:
        # Manekin: Sleek folded dark charcoal athletic polo collar + sharp V-neck orange placket!
        col_specs = [
            (0.00, z_v_apex - 0.006 * s, neck_z - 0.022 * s, neck_z - 0.018 * s, rx_col_base + 0.006 * s, yf_col_f + 0.006 * s, yb_col_b + 0.008 * s),
            (0.22, z_v_apex + 0.002 * s, neck_z - 0.012 * s, neck_z - 0.008 * s, rx_col_base + 0.014 * s, yf_col_f + 0.008 * s, yb_col_b + 0.014 * s),
            (0.48, z_v_apex + 0.012 * s, neck_z + 0.004 * s, neck_z + 0.008 * s, rx_col_base + 0.005 * s, yf_col_f + 0.001 * s, nk_r * 1.42),
            (0.68, z_v_apex + 0.018 * s, neck_z + 0.016 * s, neck_z + 0.018 * s, nk_r * 1.30,           nk_r * 1.32,          nk_r * 1.24),
            # Smooth rolled polo collar top fold (>= 7 mm wall thickness!)
            (0.76, z_v_apex + 0.019 * s, neck_z + 0.018 * s, neck_z + 0.020 * s, nk_r * 1.20,           nk_r * 1.22,          nk_r * 1.15),
            # Clean single-color inner wall descending smoothly into NeckSkin (OutlineTaper = 1.0!)
            (0.84, z_v_apex + 0.012 * s, neck_z + 0.010 * s, neck_z + 0.012 * s, nk_r * 1.06,           nk_r * 1.08,          nk_r * 1.00),
            (1.00, z_v_apex - 0.008 * s, neck_z - 0.016 * s, neck_z - 0.016 * s, nk_r * 0.90,           nk_r * 0.90,          nk_r * 0.86),
        ]

    n_col_u = n_u
    col_rings = []
    col_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in col_specs:
        is_inner = v_uv >= 0.79
        ring = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            if cf >= 0.0:
                w_v = cf ** (1.75 if not is_male else 2.05)
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
            else:
                w_b = (-cf) ** 1.30
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                ry_cur = ry_b
            # Subtle polo collar lapel wing flare on outer mid-wall for Manekin
            wing = 0.0
            if is_male and not is_inner and 0.15 <= v_uv <= 0.55 and cf > 0.15:
                wing = 0.0065 * s * math.sin(min(1.0, (abs(math.sin(az)) * 1.8)) * math.pi) * math.sin((v_uv - 0.15) / 0.40 * math.pi)
            ring.append(Vector((math.sin(az) * (rx_c + wing), -math.cos(az) * (ry_cur + wing), z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)

    # Turn the lower collar edge back into the jersey neckline. Both
    # loops have the same azimuth samples, including the back of the neck.
    col_rings.insert(0, [p.lerp(q, 0.12) for p, q in zip(torso_rings[-2], torso_rings[-1], strict=True)])
    col_vs.insert(0, 0.0)
    col_vs[1] = 0.045
    collar_obj = build_loft_mesh(
        f"{out_stem}_JerseyCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=col_vs,
    )
    # Set OutlineTaper = 1.0 (uv1.y = 0.0) on ALL inner collar wall faces (v >= 0.76) -> zero inner zigzag!
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        vc0, vc1 = ZONE_COLLAR[1]
        v_cut_c = vc0 + (vc1 - vc0) * (0.008 + 0.984 * 0.755)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut_c:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 5. BARE ANATOMICAL S-CURVE ARMS + REFERENCE-MATCHED 3D ATHLETIC WRISTBAND!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        # Measured canonical MannequinBody wrist radii: woman ~0.0170, man ~0.0198
        k_arm = 1.00 if not is_male else 1.15
        # (pt, r_lat, r_fwd, v_uv) from tucked deep inside short sleeve -> elbow -> sleek wrist inside BaseSkin!
        arm_prof = [
            (p_sh.lerp(p_el, 0.36), 0.0315 * k_arm, 0.0305 * k_arm, 0.98),
            (p_sh.lerp(p_el, 0.56), 0.0305 * k_arm, 0.0295 * k_arm, 0.88),
            (p_sh.lerp(p_el, 0.76), 0.0285 * k_arm, 0.0275 * k_arm, 0.74),
            (p_sh.lerp(p_el, 0.92), 0.0265 * k_arm, 0.0252 * k_arm, 0.62),
            (p_el,                  0.0258 * k_arm, 0.0245 * k_arm, 0.54),  # sleek elbow
            (p_el.lerp(p_wr, 0.16), 0.0268 * k_arm, 0.0254 * k_arm, 0.45),  # gentle anatomical upper-forearm swell
            (p_el.lerp(p_wr, 0.36), 0.0250 * k_arm, 0.0235 * k_arm, 0.35),
            (p_el.lerp(p_wr, 0.58), 0.0218 * k_arm, 0.0204 * k_arm, 0.24),
            (p_el.lerp(p_wr, 0.78), 0.0190 * k_arm, 0.0176 * k_arm, 0.14),
            (p_el.lerp(p_wr, 0.92), 0.0176 * k_arm, 0.0162 * k_arm, 0.06),  # exact match to BaseSkin wrist stub!
            (p_el.lerp(p_wr, 0.98), 0.0168 * k_arm, 0.0155 * k_arm, 0.02),
            (p_el.lerp(p_wr, 1.02), 0.0150 * k_arm, 0.0140 * k_arm, 0.00),  # tucked cleanly inside hand/wrist!
        ]

        arm_rings = []
        arm_vs = []
        n_au = 20
        pts_a = [item[0] for item in arm_prof]
        for i, (pt, r_lat, r_fwd, v_uv) in enumerate(arm_prof):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = (out_pref - tang * out_pref.dot(tang))
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            ring = []
            for iu in range(n_au):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_au)
                ring.append(pt + out_ax * (math.cos(a) * r_lat) + fwd_ax * (math.sin(a) * r_fwd))
            arm_rings.append(ring)
            arm_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, psh=p_sh, pel=p_el, du_n=du, lu_v=lu, df_n=df, lf_v=lf):
            def w_arm(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(df_n) / lf_v
                if tf < -0.18:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.86:
                    return {f"{side_name}Forearm": 1.0}
                # Smooth Forearm -> Wrist blend matching BaseSkin wrist handoff (zero wrist gap!)
                t_wr = 0.72 * _sstep(0.86, 1.02, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_arm

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", arm_rings, ZONE_SKIN_LIMB, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0, v_coords=arm_vs,
        )

        # Reference-matched 3D Terrycloth Wristband: Woman -> LEFT wrist; Man -> RIGHT wrist!
        if (not is_male and side == "Left") or (is_male and side == "Right"):
            wb_prof = [
                (p_el.lerp(p_wr, 0.945), 0.0172 * k_arm, 0.0160 * k_arm, 0.00),  # tucked into skin bottom
                (p_el.lerp(p_wr, 0.935), 0.0218 * k_arm, 0.0205 * k_arm, 0.10),
                (p_el.lerp(p_wr, 0.870), 0.0230 * k_arm, 0.0216 * k_arm, 0.35),
                (p_el.lerp(p_wr, 0.790), 0.0242 * k_arm, 0.0228 * k_arm, 0.65),
                (p_el.lerp(p_wr, 0.725), 0.0244 * k_arm, 0.0230 * k_arm, 0.90),
                (p_el.lerp(p_wr, 0.715), 0.0196 * k_arm, 0.0182 * k_arm, 1.00),  # tucked into skin top
            ]
            wb_rings = []
            wb_vs = []
            tang_f = df
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = (out_pref - tang_f * out_pref.dot(tang_f)).normalized()
            fwd_ax = tang_f.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            for pt, r_lat, r_fwd, v_uv in wb_prof:
                wb_rings.append([
                    pt + out_ax * (math.cos(-math.pi + 2.0 * math.pi * iu / 20.0) * r_lat)
                    + fwd_ax * (math.sin(-math.pi + 2.0 * math.pi * iu / 20.0) * r_fwd)
                    for iu in range(20)
                ])
                wb_vs.append(v_uv)
            build_loft_mesh(
                f"{out_stem}_Wristband_{side}", wb_rings, ZONE_WRISTBAND, outfit_col, mat,
                bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.12, v_coords=wb_vs,
            )

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED ATHLETIC SHORTS MANIFOLD (`n_pw=24, M=12, K=11`, pinned `u=0.50`!)
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.036 * s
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
        top_tuck = 0.008 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
            ease_front=(0.0055 if not is_male else 0.0060) * s - top_tuck,
            ease_back=(0.013 if not is_male else 0.015) * s - top_tuck,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0012 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            if abs(x_p) < 1e-6:
                x_p = 0.0
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Central curved crotch-saddle bridge (`K = 11` interior points -> exact 24-vert leg loops!)
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.x = 0.0
        pt_c.z -= 0.015 * s * math.sin(t_c * math.pi)
        crotch_bridge_pts.append(pt_c)

    leg_rings_by_side: dict[str, list[list[Vector]]] = {}
    leg_vs_by_side: dict[str, list[float]] = {}
    leg_bones_by_side: dict[str, tuple[Vector, Vector, Vector]] = {}

    # Knee-high soccer sock top Z (just below knee, matching Verdant Chase full-body poster!)
    z_sock_top_l = p_kn_l.z - 0.036 * s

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
            z_hip_hi_l = z_hem + 0.014 * s
            z_hip_lo_l = z_crotch - 0.125 * s
            def w_bl(co: Vector) -> dict[str, float]:
                # Match BottomsWhole Hips -> Thigh ramp in the upper overlap zone so Layer 0 bare skin
                # NEVER shears forward through Layer 1 athletic shorts during peak walk strides!
                if co.z > z_hip_lo_l:
                    crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
                    lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
                    lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
                    t_th = _sstep(z_hip_hi_l, z_hip_lo_l, co.z) * lat_eff
                    return {"Hips": 1.0 - t_th, f"{side_name}Thigh": t_th}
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

        # 1. SLEEK ANATOMICAL S-CURVE BARE ANIME LEGS (BOTH Woman & Man wear athletic shorts!)
        z_bare_bot = p_kn.z - 0.085 * s  # tucks 4.9 cm deep inside knee-high soccer sock!
        z_bare_top = p_th.lerp(p_kn, 0.44 if not is_male else 0.56).z  # tucks cleanly inside shorts!
        bare_zs = [
            z_bare_bot,
            p_kn.z - 0.042 * s,
            p_kn.z,
            p_kn.z + 0.050 * s,
            p_kn.z + 0.115 * s,
            p_th.lerp(p_kn, 0.56).z,
            z_bare_top,
        ]
        bare_zs = sorted(set(z for z in bare_zs if z_bare_bot - 1e-4 <= z <= z_bare_top + 1e-4))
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
        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN_LIMB, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
        )

        # 2. ATHLETIC SHORTS LEGS (welded 1-to-1 to 24-vert crotch loop, trim front ease + relaxed rear slack!)
        if not is_male:
            # Manekina: Sporty mid-upper-thigh athletic running/soccer shorts (matches reference!)
            p_hem = p_th.lerp(p_kn, 0.50)
            short_levels = [
                # (z, x_sh, ex, ef, eb, v_uv, d_wave, z_wave)
                (p_hem.z + 0.012 * s,        0.004 * s, 0.009 * s, 0.0055 * s, 0.013 * s, 0.000, 0.0,  0.0),  # tucked inner hem lip
                (p_hem.z,                    0.009 * s, 0.019 * s, 0.0105 * s, 0.025 * s, 0.060, 0.70, 0.5),  # crisp hem
                (p_hem.z + 0.020 * s,        0.008 * s, 0.018 * s, 0.0100 * s, 0.023 * s, 0.180, 0.55, 0.3),
                (p_th.lerp(p_kn, 0.42).z,    0.006 * s, 0.016 * s, 0.0092 * s, 0.021 * s, 0.360, 0.38, 0.15),
                (z_crotch - 0.056 * s,       0.004 * s, 0.014 * s, 0.0085 * s, 0.018 * s, 0.620, 0.16, 0.0),
                (z_crotch - 0.036 * s,       0.003 * s, 0.012 * s, 0.0078 * s, 0.016 * s, 0.780, 0.08, 0.0),
                (z_crotch - 0.018 * s,       0.002 * s, 0.011 * s, 0.0072 * s, 0.014 * s, 0.900, 0.03, 0.0),
            ]
        else:
            # Manekin: Classic knee-grazing athletic soccer shorts (matches Manekin poster!)
            p_hem = p_th.lerp(p_kn, 0.76)
            short_levels = [
                (p_hem.z + 0.014 * s,        0.004 * s, 0.010 * s, 0.0035 * s, 0.014 * s, 0.000, 0.0,  0.0),  # tucked inner hem lip
                (p_hem.z,                    0.008 * s, 0.024 * s, 0.0085 * s, 0.026 * s, 0.060, 0.65, 0.4),  # crisp athletic hem
                (p_hem.z + 0.026 * s,        0.007 * s, 0.022 * s, 0.0080 * s, 0.024 * s, 0.160, 0.55, 0.25),
                (p_th.lerp(p_kn, 0.64).z,    0.006 * s, 0.020 * s, 0.0075 * s, 0.023 * s, 0.310, 0.42, 0.15),
                (p_th.lerp(p_kn, 0.50).z,    0.005 * s, 0.018 * s, 0.0070 * s, 0.021 * s, 0.490, 0.28, 0.08),
                (p_th.lerp(p_kn, 0.36).z,    0.004 * s, 0.016 * s, 0.0065 * s, 0.019 * s, 0.660, 0.16, 0.0),
                (z_crotch - 0.056 * s,       0.003 * s, 0.015 * s, 0.0062 * s, 0.018 * s, 0.770, 0.08, 0.0),
                (z_crotch - 0.036 * s,       0.002 * s, 0.014 * s, 0.0060 * s, 0.016 * s, 0.860, 0.04, 0.0),
                (z_crotch - 0.018 * s,       0.001 * s, 0.014 * s, 0.0058 * s, 0.015 * s, 0.935, 0.01, 0.0),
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
                w_r = 0.0026 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 8.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0030 * s * z_wave * math.sin(4.0 * a + 0.5)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Smooth C1-continuous Hips -> Thigh ramp with shared lat_eff across z_crotch!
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
        return {f"{side_n}Leg": 1.0}

    bottoms_obj = build_welded_bottoms(
        f"{out_stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_BOTTOM_L,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )
    # Remap the full normalized leg interval. A translation alone overshoots
    # the shorter right panel into the white gutter at the pelvis seam.
    uv0_bw = bottoms_obj.data.uv_layers.get("UVMap")
    uv1_bw = bottoms_obj.data.uv_layers.get("OutlineTaper")
    if uv0_bw is not None and uv1_bw is not None:
        bl_v0, bl_v1 = ZONE_BOTTOM_L[1]
        v_hem_in_cut = bl_v0 + (bl_v1 - bl_v0) * (0.008 + 0.984 * 0.055)
        for poly in bottoms_obj.data.polygons:
            vs_p = [uv0_bw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= bl_v0 - 1e-4 and max(vs_p) <= bl_v1 + 1e-4:
                if min(vs_p) <= v_hem_in_cut:
                    for li in poly.loop_indices:
                        uv1_bw.data[li].uv = (1.0, 0.0)
                if poly.center.x < -1e-4:
                    for li in poly.loop_indices:
                        br_v0, br_v1 = ZONE_BOTTOM_R[1]
                        t = (uv0_bw.data[li].uv.y - bl_v0) / (bl_v1 - bl_v0)
                        uv0_bw.data[li].uv.y = br_v0 + t * (br_v1 - br_v0)

    # -------------------------------------------------------------------------
    # 7. KNEE-HIGH ATHLETIC SOCCER SOCKS + SCULPTED SPORTY RUNNING SNEAKERS (BOTH Woman & Man!)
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

        # Knee-high athletic soccer socks tucked -1.4 cm inside sneaker collar up to just below knee!
        z_sk_bot = p_ft.z - 0.014 * s
        z_sk_top = p_kn.z - 0.036 * s
        sock_rings = []
        sock_vs = []
        n_sk = 12
        for iv in range(n_sk):
            f = iv / float(n_sk - 1)
            if iv == n_sk - 1:
                # Neat tucked top cuff rim hugging calf skin cleanly
                z_s = z_sk_top - 0.002 * s
                pad_s = 0.0005 * s
            else:
                z_s = z_sk_bot + (z_sk_top - z_sk_bot) * (iv / float(n_sk - 2))
                pad_s = 0.0038 * s + (0.0012 * s if iv == n_sk - 2 else 0.0)
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(-math.pi + 2.0 * math.pi * iu / 20.0) * rx_s,
                        pt.y + yc - math.cos(-math.pi + 2.0 * math.pi * iu / 20.0) * ry_h, z_s))
                for iu in range(20)
            ])
            sock_vs.append(1.0 if iv == n_sk - 1 else (iv / float(n_sk - 2)))
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.14, v_coords=sock_vs,
        )

        # Sculpted sporty low-top athletic trainers / soccer sneakers (100% Foot!)
        k_sh = 1.07 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.130 * s * k_sh, 0.045 * s * k_sh, 0.00),
            (0.010 * s, 0.052 * s * k_sh, 0.150 * s * k_sh, 0.053 * s * k_sh, 0.10),
            (0.026 * s, 0.054 * s * k_sh, 0.154 * s * k_sh, 0.055 * s * k_sh, 0.28),
            (0.042 * s, 0.051 * s * k_sh, 0.138 * s * k_sh, 0.053 * s * k_sh, 0.46),
            (0.060 * s, 0.047 * s * k_sh, 0.104 * s * k_sh, 0.050 * s * k_sh, 0.68),
            (0.078 * s, 0.044 * s * k_sh, 0.070 * s * k_sh, 0.047 * s * k_sh, 0.86),
            (0.091 * s, 0.040 * s * k_sh, 0.052 * s * k_sh, 0.042 * s * k_sh, 1.00),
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
    # 8. Built-in Acceptance Audits (Bone Symmetry, Neck Head-Cap, Ribcage Clearance)
    # -------------------------------------------------------------------------
    def count_group_verts(obj: bpy.types.Object, gname: str) -> int:
        vg = obj.vertex_groups.get(gname)
        if vg is None:
            return 0
        gi = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == gi and g.weight > 1e-4 for g in v.groups))

    # Assert exact Left == Right limb symmetry on BOTH welded manifolds!
    l_arm_cnt = count_group_verts(jersey_obj, "LeftArm")
    r_arm_cnt = count_group_verts(jersey_obj, "RightArm")
    if l_arm_cnt == 0 or l_arm_cnt != r_arm_cnt:
        raise RuntimeError(f"{out_stem}: asymmetric jersey sleeve weights LeftArm={l_arm_cnt}, RightArm={r_arm_cnt}")
    l_th_cnt = count_group_verts(bottoms_obj, "LeftThigh")
    r_th_cnt = count_group_verts(bottoms_obj, "RightThigh")
    if l_th_cnt == 0 or l_th_cnt != r_th_cnt:
        raise RuntimeError(f"{out_stem}: asymmetric shorts thigh weights LeftThigh={l_th_cnt}, RightThigh={r_th_cnt}")

    # Assert NeckSkin Head weight <= 0.8801 (safe from boy/girl face swap)
    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    vg_hd = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if vg_hd and g.group == vg_hd.index),
        default=0.0,
    )
    if max_neck_head_w > 0.885:
        raise RuntimeError(f"{out_stem}: NeckSkin Head weight {max_neck_head_w:.3f} exceeds 0.88 cap!")

    # Assert ribcage lateral half-width strictly narrower than LeftArm.x
    _, _, rx_rib = torso_jersey_bounds(chest_z + 0.04 * s, waist_fill=wf_base)
    if rx_rib >= abs(p_sh_l.x):
        raise RuntimeError(f"{out_stem}: ribcage rx={rx_rib:.4f} >= LeftArm.x={abs(p_sh_l.x):.4f}!")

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
        "audits": {
            "sleeveSymmetry": f"LeftArm={l_arm_cnt}, RightArm={r_arm_cnt}",
            "shortsSymmetry": f"LeftThigh={l_th_cnt}, RightThigh={r_th_cnt}",
            "maxNeckHeadWeight": round(max_neck_head_w, 4),
            "ribcageVsLeftArmX": f"{rx_rib:.4f} < {abs(p_sh_l.x):.4f}",
        },
    }


def main() -> None:
    results = [
        build_slate_suit_body("woman", "slate-suit"),
        build_slate_suit_body("man", "slate-suit-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "slate-suit", "built": results}))


if __name__ == "__main__":
    main()
