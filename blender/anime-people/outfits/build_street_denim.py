"""Dedicated Phase 2 High-Craft Authoring Script: Denim & Hood (slot: `street-denim`).

Elevates Station Designer's `street-denim` layered streetwear look to HoYoverse Phase 2 quality
with crisp 2048x2048 cel-fold + diagonal denim-twill & soft cotton-fleece atlases (unisex 4 bodies:
`woman`, `girl`, `man`, `boy`; NO headwear, NO baked crossbody bag/strap):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-denim.blend` + `street-denim_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/street-denim-man.blend` + `street-denim-man_atlas.png`

Garment Architecture (all 6 Phase 2 criteria):
  1. Open medium-wash indigo denim trucker jacket (`JacketWhole`, welded via `build_welded_top_with_sleeves`,
     24-vert armholes + concentric 24-seg sleeves + 3-ring rounded anime deltoid dome + forearm-anchored
     snug denim cuffs with `2.8 cm` forearm skin tucked inside) with rolled open-front placket thickness
     lips, single-color double-walled denim interior (`JacketInner`, `OutlineTaper=1.0`), folded denim
     collar tucked cleanly beneath the resting hood, and surface-locked 3D trucker chest flap pockets
     with golden-ochre topstitching & antique-brass buttons.
  2. Layered warm oatmeal/light-grey hooded fleece sweatshirt:
       - Compact `InnerHoodie` front shell strictly inset >=12 mm inside the denim jacket along sides
         and back (`0` side/back poke-through) while filling the open front window naturally with soft
         fleece drape folds and a neat ribbed hem.
       - ONE continuous closed double-walled resting hood (`HoodOuter`) draped OVER the denim collar
         and upper shoulders with >=14 mm wall thickness, clean single-color inner hood wall
         (`OutlineTaper=1.0`), broad flat-bottomed upper-back plateau, and surface-snapped cream hood
         drawstrings with warm brass aglet tips (`HoodCord_L/R`).
  3. Continuous 36-seg anatomical `NeckSkin` capped at `0.88 Head` extending deep into the jaw +
     `BaseSkin` with explicit covered-bone culling preserving `Head` and all 10 articulated fingers.
  4. Welded continuous dark charcoal-navy relaxed straight casual trousers (`BottomsWhole`,
     `build_welded_bottoms`, `n_pw=24, K=11`, trim front thigh ease, dense `~1.8 cm` upper-hip rings,
     C1-continuous `Hips->Thigh` blend, `-1.4 cm` ankle tuck at `100% Foot` inside sneaker collar).
  5. Crisp off-white/cream low-top street sneakers (`Shoe_Left/Right`) with dark charcoal-navy side
     chevron accent stripe, grey vamp laces, sculpted midsole, and dark outsole tread.

Run via:
  blender --background --factory-startup --python blender/anime-people/outfits/build_street_denim.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 8 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-denim.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-denim-man.blend
  npm run blender:export-outfit -- --outfit street-denim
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


# Reference-matched `street-denim` color palette (medium-wash indigo denim + warm light-grey fleece
# hoodie + dark charcoal-navy relaxed trousers + cream sneakers with dark charcoal accent stripe)
PAL = {
    # Medium-wash indigo denim trucker jacket
    "denim_hi":     hex_rgb("#80A3C7"),
    "denim_lit":    hex_rgb("#6F92B8"),
    "denim_mid":    hex_rgb("#587BA2"),
    "denim_shd":    hex_rgb("#3E5B7D"),
    "denim_deep":   hex_rgb("#2C425E"),
    "denim_in":     hex_rgb("#425D7D"),
    "denim_ink":    hex_rgb("#1E2C40"),
    "stitch_gold":  hex_rgb("#CCA262"),
    "stitch_shd":   hex_rgb("#9A7640"),
    "brass_hi":     hex_rgb("#EDD08C"),
    "brass_mid":    hex_rgb("#C9A156"),
    "brass_ink":    hex_rgb("#58401B"),
    # Warm light-grey / heather oatmeal inner hooded sweatshirt
    "fleece_lit":   hex_rgb("#E8E5DF"),
    "fleece_mid":   hex_rgb("#D5D1C9"),
    "fleece_shd":   hex_rgb("#B1ACA3"),
    "fleece_rib":   hex_rgb("#C8C4BC"),
    "fleece_ink":   hex_rgb("#5D5851"),
    "hood_lining":  hex_rgb("#C1BCB4"),
    "cord_cream":   hex_rgb("#F1EEE6"),
    "cord_shd":     hex_rgb("#CBC6BC"),
    "cord_ink":     hex_rgb("#686259"),
    # Dark charcoal-navy relaxed straight trousers
    "pant_hi":      hex_rgb("#454A5D"),
    "pant_mid":     hex_rgb("#2F3342"),
    "pant_shd":     hex_rgb("#1F222D"),
    "pant_ink":     hex_rgb("#12141B"),
    "pant_stitch":  hex_rgb("#4E5469"),
    # Crisp cream/off-white low-top sneakers with dark charcoal accent & grey laces
    "shoe_hi":      hex_rgb("#F6F5F0"),
    "shoe_mid":     hex_rgb("#EAE7DF"),
    "shoe_shd":     hex_rgb("#C8C3B8"),
    "shoe_sole":    hex_rgb("#F3F2EC"),
    "shoe_tread":   hex_rgb("#262A36"),
    "shoe_accent":  hex_rgb("#232834"),
    "shoe_lace":    hex_rgb("#7C8190"),
    "shoe_ink":     hex_rgb("#353945"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_JACKET     = ((0.00, 1.00), (0.67, 1.00))
ZONE_SLEEVE     = ((0.00, 1.00), (0.49, 0.67))
ZONE_HOOD_OUT   = ((0.00, 0.34), (0.38, 0.49))
ZONE_INNER_HOOD = ((0.34, 0.66), (0.38, 0.49))
ZONE_POCKET     = ((0.66, 0.84), (0.38, 0.49))
ZONE_COLLAR     = ((0.84, 1.00), (0.435, 0.49))
ZONE_JACKET_IN  = ((0.84, 0.91), (0.38, 0.435))
ZONE_NECK_SKIN  = ((0.91, 0.955), (0.38, 0.435))
ZONE_HOOD_CORD  = ((0.955, 1.00), (0.38, 0.435))
ZONE_PELVIS     = ((0.00, 1.00), (0.27, 0.38))
ZONE_BOTTOM     = ((0.00, 1.00), (0.09, 0.27))
ZONE_SHOE       = ((0.00, 1.00), (0.00, 0.09))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Denim Twill Helpers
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


def _apply_denim_twill_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.026,
    freq_u: float = 195.0,
    freq_v: float = 175.0,
    wash_mottle: float = 0.022,
    seed: int = 19,
) -> None:
    """Apply authentic diagonal 3x1 denim twill + soft stonewashed indigo slub grain (100% NaN-safe)."""
    p2 = math.pi * 2.0
    # Crisp 45-deg diagonal denim twill wales (clamped via np.maximum(0.0, sin(...)) before fractional power!)
    diag_raw = np.sin((u * freq_u + v * freq_v) * p2)
    twill_ridge = np.maximum(0.0, diag_raw) ** 1.35 - 0.35
    # Subtle warp vertical denim slub streaks
    slub = 0.55 * np.sin((u * freq_u * 0.42 + seed) * p2) * np.cos((v * 18.0 + seed * 0.5) * p2)
    # Soft stonewash clouding
    wash = (
        0.52 * np.sin(u * 11.0 * p2 + seed) * np.cos(v * 9.0 * p2 + seed * 0.7)
        + 0.30 * np.sin((u * 23.0 - v * 19.0) * p2 + seed * 1.4)
        + 0.18 * np.cos((u * 37.0 + v * 31.0) * p2 + seed * 2.3)
    )
    delta = (twill_ridge * strength + slub * (strength * 0.45) + wash * wash_mottle)[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


def _paint_brass_button(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    ru: float,
    rv: float,
) -> None:
    """Paint a crisp cel-shaded antique-brass denim shank button with inner rim ring."""
    dx = (u - cx) / max(1e-5, ru)
    dy = (v - cy) / max(1e-5, rv)
    r = np.sqrt(dx * dx + dy * dy)
    blend_rgb(buf, 1.0 - smoothstep(0.95, 1.28, r), PAL["brass_ink"])
    blend_rgb(buf, 1.0 - smoothstep(0.78, 0.96, r), PAL["brass_mid"])
    # Upper-left specular highlight arc on brass dome
    hi = (1.0 - smoothstep(0.25, 0.78, np.sqrt((dx + 0.22) ** 2 + (dy - 0.24) ** 2))) * (1.0 - smoothstep(0.75, 0.90, r))
    blend_rgb(buf, hi * 0.85, PAL["brass_hi"])
    # Fine center stamp ring
    ring = 1.0 - smoothstep(0.08, 0.18, np.abs(r - 0.48))
    blend_rgb(buf, ring * 0.45, PAL["brass_ink"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Denim & Fleece Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_denim_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 street-denim cel + denim twill + soft fleece atlas."""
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

    # Pre-fill right half with neutral denim midtone so zone edges never bleed white
    canvas[:, half:, :3] = PAL["denim_mid"]
    canvas[:, half:, 3] = 1.0

    # =========================================================================
    # ZONE A: Open Medium-Wash Denim Trucker Jacket Torso
    # u=0.50 center front gap (u in [0.458..0.542] deleted);
    # u in [0.396..0.438] Right placket; u in [0.562..0.604] Left placket;
    # u=0.25 Right side, u=0.75 Left side, u=0/1 Back center!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_JACKET)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft stonewashed denim form shading (lifted upper chest/yoke & back center wash + side depth)
    front_wash = smoothstep(0.28, 0.88, v) * (
        (1.0 - smoothstep(0.05, 0.16, np.abs(u - 0.36)))
        + (1.0 - smoothstep(0.05, 0.16, np.abs(u - 0.64)))
    )
    back_wash = smoothstep(0.26, 0.86, v) * (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.clip(front_wash, 0.0, 1.0) * 0.52, PAL["denim_lit"])
    blend_rgb(sub, back_wash * 0.45, PAL["denim_lit"])

    # Underarm & side seam shadow depth
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.095, side_dist)) * smoothstep(0.11, 0.24, v)
    blend_rgb(sub, side_ao * 0.52, PAL["denim_shd"])

    # Soft cast shadow beneath the resting hood across upper back yoke
    back_u = np.minimum(u, 1.0 - u)
    hood_cast = (1.0 - smoothstep(0.10, 0.20, back_u)) * smoothstep(0.64, 0.84, v)
    blend_rgb(sub, hood_cast * 0.58, PAL["denim_shd"])

    # 2. Classic Trucker Jacket Tailored Panel Seams + Contrast Caramel Topstitching!
    # Upper chest yoke horizontal seam (Right & Left front) + upper back yoke seam
    paint_seam_line(sub, u, v, (0.26, 0.78), (0.35, 0.775), (0.438, 0.78),
                    width=0.0026, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.562, 0.78), (0.65, 0.775), (0.74, 0.78),
                    width=0.0026, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.26, 0.770), (0.35, 0.765), (0.435, 0.770),
                    width=0.0022, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=22)
    paint_seam_line(sub, u, v, (0.565, 0.770), (0.65, 0.765), (0.74, 0.770),
                    width=0.0022, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=22)

    # Back horizontal yoke seam (u near 0..0.24 and 0.76..1.0)
    paint_seam_line(sub, u, v, (0.00, 0.77), (0.11, 0.765), (0.22, 0.77),
                    width=0.0028, ink_rgb=PAL["denim_ink"], ink_strength=0.75)
    paint_seam_line(sub, u, v, (0.78, 0.77), (0.89, 0.765), (1.00, 0.77),
                    width=0.0028, ink_rgb=PAL["denim_ink"], ink_strength=0.75)
    paint_seam_line(sub, u, v, (0.00, 0.760), (0.11, 0.755), (0.22, 0.760),
                    width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.68, stitch_dash_count=24)
    paint_seam_line(sub, u, v, (0.78, 0.760), (0.89, 0.755), (1.00, 0.760),
                    width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.68, stitch_dash_count=24)

    # Iconic Trucker Vertical V-Tapering Princess Panel Seams (front + back!)
    for x_top, x_bot in (
        (0.388, 0.398), (0.330, 0.352),  # Right front V-panel seams
        (0.612, 0.602), (0.670, 0.648),  # Left front V-panel seams
        (0.088, 0.072), (0.912, 0.928),  # Back twin trucker vertical panel seams!
    ):
        paint_seam_line(sub, u, v, (x_top, 0.77), (0.5 * (x_top + x_bot), 0.44), (x_bot, 0.115),
                        width=0.0026, ink_rgb=PAL["denim_ink"], ink_strength=0.76)
        dx_st = 0.0045 if x_top < 0.5 else -0.0045
        paint_seam_line(sub, u, v, (x_top + dx_st, 0.77), (0.5 * (x_top + x_bot) + dx_st, 0.44), (x_bot + dx_st, 0.115),
                        width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.70, stitch_dash_count=34)

    # Subtle lower handwarmer welt slash pockets tucked along the lower front diagonal seams
    paint_seam_line(sub, u, v, (0.312, 0.34), (0.326, 0.25), (0.340, 0.16),
                    width=0.0038, ink_rgb=PAL["denim_ink"], ink_strength=0.82)
    paint_seam_line(sub, u, v, (0.688, 0.34), (0.674, 0.25), (0.660, 0.16),
                    width=0.0038, ink_rgb=PAL["denim_ink"], ink_strength=0.82)

    # 3. Front Button Plackets (Right placket u in [0.402..0.440], Left placket u in [0.560..0.598])
    in_r_plack = smoothstep(0.400, 0.405, u) * (1.0 - smoothstep(0.438, 0.444, u)) * smoothstep(0.11, 0.125, v)
    in_l_plack = smoothstep(0.556, 0.562, u) * (1.0 - smoothstep(0.595, 0.600, u)) * smoothstep(0.11, 0.125, v)
    blend_rgb(sub, np.maximum(in_r_plack, in_l_plack) * 0.25, PAL["denim_lit"])
    # Placket inner-lip darkness (u in [0.438..0.460] and [0.540..0.562])
    in_lip = (
        (smoothstep(0.437, 0.442, u) * (1.0 - smoothstep(0.456, 0.462, u)))
        + (smoothstep(0.538, 0.544, u) * (1.0 - smoothstep(0.558, 0.563, u)))
    )
    blend_rgb(sub, np.clip(in_lip, 0.0, 1.0) * 0.85, PAL["denim_deep"])

    # Placket seam borders + caramel topstitching
    for px_edge in (0.403, 0.438, 0.562, 0.597):
        paint_seam_line(sub, u, v, (px_edge, 0.94), (px_edge, 0.52), (px_edge, 0.115),
                        width=0.0024, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    for px_st in (0.408, 0.433, 0.567, 0.592):
        paint_seam_line(sub, u, v, (px_st, 0.93), (px_st, 0.52), (px_st, 0.12),
                        width=0.0018, ink_rgb=PAL["stitch_gold"], ink_strength=0.68, stitch_dash_count=40)

    # Antique-brass shank buttons along Left placket & horizontal stitched buttonholes + buttons along Right!
    for bv in (0.18, 0.35, 0.52, 0.69, 0.84):
        _paint_brass_button(sub, u, v, 0.580, bv, ru=0.0095, rv=0.017)
        # Matching buttonhole bar-tack on opposite placket + small decorative rivet/button look matching ref
        _paint_brass_button(sub, u, v, 0.420, bv, ru=0.0085, rv=0.015)

    # Soft shadow behind 3D chest flap pockets (u ~ 0.345..0.400 and 0.600..0.655, v ~ 0.55..0.75)
    for u0_p, u1_p in ((0.335, 0.400), (0.600, 0.665)):
        d_pao = _sd_polygon(u, v, [(u0_p, 0.54), (u1_p, 0.54), (u1_p, 0.74), (u0_p, 0.74)])
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.018, d_pao)) * 0.40, PAL["denim_shd"])

    # 4. Crisp HoYoverse Denim Cel Folds (armpit tension folds + waist/back structured denim creases!)
    paint_cel_fold(sub, u, v, (0.285, 0.64), (0.328, 0.56), (0.376, 0.48),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.66,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.64), (0.672, 0.56), (0.624, 0.48),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.66,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.295, 0.44), (0.336, 0.35), (0.382, 0.25),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.705, 0.44), (0.664, 0.35), (0.618, 0.25),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"])
    # Back shoulder-blade & lower-back structured denim folds
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.160, 0.53), (0.095, 0.40),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.840, 0.53), (0.905, 0.40),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.04, 0.24), (0.12, 0.20), (0.21, 0.25),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.96, 0.24), (0.88, 0.20), (0.79, 0.25),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"])

    # 5. Structured Denim Waistband Hem (v in [0.00, 0.115]) with double caramel topstitching + waist tabs!
    in_wb = 1.0 - smoothstep(0.112, 0.118, v)
    blend_rgb(sub, in_wb * 0.35, PAL["denim_shd"])
    blend_rgb(sub, smoothstep(0.05, 0.10, v) * in_wb * 0.28, PAL["denim_lit"])
    blend_rgb(sub, 1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.115)), PAL["denim_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["denim_ink"])
    # Caramel waistband topstitching lines
    paint_seam_line(sub, u, v, (0.00, 0.102), (0.50, 0.102), (1.00, 0.102),
                    width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=72)
    paint_seam_line(sub, u, v, (0.00, 0.024), (0.50, 0.024), (1.00, 0.024),
                    width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=72)
    # Front hem brass buttons + back side adjuster tab buttons!
    _paint_brass_button(sub, u, v, 0.580, 0.064, ru=0.0090, rv=0.016)
    _paint_brass_button(sub, u, v, 0.420, 0.064, ru=0.0085, rv=0.015)
    _paint_brass_button(sub, u, v, 0.165, 0.064, ru=0.0085, rv=0.016)
    _paint_brass_button(sub, u, v, 0.835, 0.064, ru=0.0085, rv=0.016)

    _apply_denim_twill_weave(sub, u, v, strength=0.017, freq_u=132.0, freq_v=120.0, wash_mottle=0.018, seed=13)

    # =========================================================================
    # ZONE B: Denim Jacket Sleeves (Diagonal Twill + Elbow Whiskers + Structured Denim Cuff!)
    # u=0.50 OUTER LATERAL ARM; v=0.00 wrist cuff -> v=1.00 shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0

    # Broad outer-arm stonewash highlight + inner underarm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.82, v)
    blend_rgb(sub, outer_hi * 0.50, PAL["denim_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.55, PAL["denim_shd"])

    # Tailored outer-rear denim sleeve seam + caramel topstitching (u ~ 0.34)
    paint_seam_line(sub, u, v, (0.34, 0.96), (0.34, 0.56), (0.34, 0.145),
                    width=0.0030, ink_rgb=PAL["denim_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.352, 0.96), (0.352, 0.56), (0.352, 0.145),
                    width=0.0022, ink_rgb=PAL["stitch_gold"], ink_strength=0.68, stitch_dash_count=32)

    # Crisp anime elbow compression V-creases + lower forearm denim drape folds!
    paint_cel_fold(sub, u, v, (0.08, 0.60), (0.21, 0.56), (0.35, 0.51),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0034,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.92, 0.60), (0.79, 0.56), (0.65, 0.51),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0034,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.18, 0.42), (0.32, 0.34), (0.45, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.82, 0.42), (0.68, 0.34), (0.55, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=PAL["denim_ink"])

    # Soft gathered denim pleats right above the snug wrist cuff (v in [0.145, 0.32])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.145, v_top=0.32, num_pleats=7, phase_offset=0.30,
        shadow_strength=0.50, highlight_strength=0.32, ink_rgb=PAL["denim_ink"],
        shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.12, 1.12, 1.14), ink_strength=0.54,
    )

    # Snug Denim Wrist Cuff (v in [0.00, 0.145]) with subtle cuff-pleat/rib texture, caramel topstitch & brass button!
    in_cuff = 1.0 - smoothstep(0.142, 0.148, v)
    blend_rgb(sub, in_cuff * 0.40, PAL["denim_shd"])
    c_wave = np.cos(u * 14.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.88, c_wave) * in_cuff * 0.24, PAL["denim_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.88, c_wave) * in_cuff * 0.36, PAL["denim_deep"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.145)), PAL["denim_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, v), PAL["denim_ink"])
    paint_seam_line(sub, u, v, (0.00, 0.125), (0.50, 0.125), (1.00, 0.125),
                    width=0.0026, ink_rgb=PAL["stitch_gold"], ink_strength=0.70, stitch_dash_count=46)
    _paint_brass_button(sub, u, v, 0.38, 0.072, ru=0.016, rv=0.028)

    _apply_denim_twill_weave(sub, u, v, strength=0.017, freq_u=115.0, freq_v=96.0, wash_mottle=0.016, seed=29)

    # =========================================================================
    # ZONE C1: Double-Walled Resting Fleece Hood (Outer v=[0..0.86] + Clean Single-Color Inner v=[0.88..1.00])
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HOOD_OUT)
    sub[..., :3] = PAL["fleece_mid"]
    sub[..., 3] = 1.0
    in_outer_h = 1.0 - smoothstep(0.865, 0.880, v)
    blend_rgb(sub, smoothstep(0.42, 0.84, v) * in_outer_h * 0.65, PAL["fleece_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.34, v)) * in_outer_h * 0.68, PAL["fleece_shd"])
    # Plush folded hood drape creases strictly on the outer wall
    paint_cel_fold(sub, u, v, (0.05, 0.32), (0.36, 0.24), (0.72, 0.34),
                   shadow_width=0.08, highlight_width=0.06, ink_width=0.009,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.38, ink_strength=0.65,
                   ink_rgb=PAL["fleece_ink"], shadow_tint=(0.76, 0.75, 0.78), highlight_tint=(1.09, 1.09, 1.10))
    paint_cel_fold(sub, u, v, (0.26, 0.60), (0.56, 0.52), (0.94, 0.62),
                   shadow_width=0.07, highlight_width=0.05, ink_width=0.008,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.60,
                   ink_rgb=PAL["fleece_ink"], shadow_tint=(0.78, 0.77, 0.80), highlight_tint=(1.08, 1.08, 1.09))
    # Subtle outer hood rim seam stitch
    paint_seam_line(sub, u, v, (0.02, 0.80), (0.50, 0.80), (0.98, 0.80),
                    width=0.006, ink_rgb=PAL["fleece_ink"], ink_strength=0.52)
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=64.0, weave_freq_v=52.0, fleece_mottle=0.016, seed=37)
    # Inner hood wall (v >= 0.88): clean uniform single-color soft heather lining!
    blend_rgb(sub, smoothstep(0.870, 0.885, v), PAL["hood_lining"])

    # =========================================================================
    # ZONE C2: Inner Warm Light-Grey Hooded Sweatshirt Front (Soft Matte Cotton-Fleece!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_HOOD)
    sub[..., :3] = PAL["fleece_mid"]
    sub[..., 3] = 1.0
    # Broad front chest fleece highlight + subtle side shadow under open denim plackets
    c_hi = smoothstep(0.28, 0.85, v) * (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50)))
    blend_rgb(sub, c_hi * 0.62, PAL["fleece_lit"])
    plack_shd = smoothstep(0.08, 0.22, np.abs(u - 0.50))
    blend_rgb(sub, plack_shd * 0.52, PAL["fleece_shd"])
    # Subtle cast shadow beneath front hood throat
    throat_shd = smoothstep(0.76, 0.94, v) * (1.0 - smoothstep(0.08, 0.24, np.abs(u - 0.50)))
    blend_rgb(sub, throat_shd * 0.48, PAL["fleece_shd"])

    # Soft natural diagonal fleece folds visible through the open denim front window!
    paint_cel_fold(sub, u, v, (0.37, 0.68), (0.45, 0.61), (0.56, 0.55),
                   shadow_width=0.042, highlight_width=0.032, ink_width=0.0045,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["fleece_ink"], shadow_tint=(0.80, 0.79, 0.81), highlight_tint=(1.07, 1.07, 1.08))
    paint_cel_fold(sub, u, v, (0.63, 0.46), (0.53, 0.40), (0.41, 0.34),
                   shadow_width=0.040, highlight_width=0.030, ink_width=0.0042,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["fleece_ink"], shadow_tint=(0.80, 0.79, 0.81), highlight_tint=(1.07, 1.07, 1.08))
    # Subtle lower kangaroo-pocket edge hint + ribbed hoodie bottom hem (v in [0.00..0.12])
    in_h_rib = 1.0 - smoothstep(0.115, 0.125, v)
    blend_rgb(sub, in_h_rib, PAL["fleece_rib"])
    hr_w = np.cos(u * 30.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.88, hr_w) * in_h_rib * 0.42, PAL["fleece_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.120))) * 0.65, PAL["fleece_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=90.0, weave_freq_v=75.0, fleece_mottle=0.015, seed=43)

    # =========================================================================
    # ZONE C3: 3D Sculpted Trucker Chest Flap Pockets (Pointed Flap + Caramel Stitch + Brass Button!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.45, PAL["denim_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.30, v)) * 0.48, PAL["denim_shd"])

    # Pointed trucker flap (v in [0.56..0.98], apex dipping down to v=0.48 at u=0.50!)
    d_flap = _sd_polygon(u, v, [(0.08, 0.96), (0.92, 0.96), (0.92, 0.64), (0.50, 0.48), (0.08, 0.64)])
    # Cast shadow right below pointed flap!
    d_fshd = _sd_polygon(u, v, [(0.10, 0.63), (0.50, 0.46), (0.90, 0.63), (0.90, 0.56), (0.50, 0.39), (0.10, 0.56)])
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.04, d_fshd)) * 0.65, PAL["denim_deep"])
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.02, d_flap)) * 0.42, PAL["denim_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(d_flap))) * 0.85, PAL["denim_ink"])
    # Caramel topstitching around flap and pocket perimeter
    d_flap_st = _sd_polygon(u, v, [(0.13, 0.92), (0.87, 0.92), (0.87, 0.66), (0.50, 0.53), (0.13, 0.66)])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(d_flap_st))) * 0.78, PAL["stitch_gold"])
    d_pk_border = _sd_polygon(u, v, [(0.10, 0.10), (0.90, 0.10), (0.90, 0.94), (0.10, 0.94)])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(d_pk_border))) * 0.72, PAL["denim_ink"])
    # Centered antique-brass chest pocket button on flap apex!
    _paint_brass_button(sub, u, v, 0.50, 0.62, ru=0.095, rv=0.082)
    _apply_denim_twill_weave(sub, u, v, strength=0.022, freq_u=55.0, freq_v=50.0, wash_mottle=0.015, seed=51)

    # =========================================================================
    # ZONE C4: Denim Collar, Clean Single-Color Denim Interior, Neck Skin, Hood Drawstring
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0
    in_col_out = 1.0 - smoothstep(0.76, 0.80, v)
    blend_rgb(sub, smoothstep(0.25, 0.74, v) * in_col_out * 0.45, PAL["denim_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, v)) * in_col_out * 0.75, PAL["denim_ink"])
    paint_seam_line(sub, u, v, (0.02, 0.16), (0.50, 0.16), (0.98, 0.16),
                    width=0.014, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=26)
    _apply_denim_twill_weave(sub, u, v, strength=0.018, freq_u=48.0, freq_v=36.0, wash_mottle=0.012, seed=57)
    blend_rgb(sub, smoothstep(0.78, 0.82, v), PAL["denim_in"])

    sub, u, v = zone_slice(ZONE_JACKET_IN)
    sub[..., :3] = PAL["denim_in"]
    sub[..., 3] = 1.0

    # Bare Anime Neck Skin matched cleanly to template cheek median RGB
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

    # Cream Fleece Hood Drawstring with warm antique-brass aglet tips at v < 0.16!
    sub, u, v = zone_slice(ZONE_HOOD_CORD)
    sub[..., :3] = PAL["cord_cream"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u))) * 0.45, PAL["cord_shd"])
    in_aglet = 1.0 - smoothstep(0.14, 0.17, v)
    blend_rgb(sub, in_aglet, PAL["brass_mid"])
    blend_rgb(sub, in_aglet * (1.0 - smoothstep(0.12, 0.35, np.abs(u - 0.50))) * 0.55, PAL["brass_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.030, np.abs(v - 0.16))) * 0.80, PAL["brass_ink"])

    # =========================================================================
    # ZONE D1: Dark Charcoal-Navy Casual Trouser Pelvis (u=0.50 FRONT, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    # Broad lifted slate-charcoal trouser sheen matching legs seamlessly
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["pant_hi"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.32, PAL["pant_hi"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["pant_shd"])

    # Tailored waistband seam + front fly J-stitch + crotch Y-tension folds + slanted hip pockets!
    paint_seam_line(sub, u, v, (0.00, 0.86), (0.50, 0.86), (1.00, 0.86),
                    width=0.0032, ink_rgb=PAL["pant_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.50, 0.86), (0.50, 0.50), (0.50, 0.14),
                    width=0.0030, ink_rgb=PAL["pant_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.514, 0.85), (0.514, 0.54), (0.502, 0.36),
                    width=0.0022, ink_rgb=PAL["pant_stitch"], ink_strength=0.65, stitch_dash_count=16)

    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.66, 0.67, 0.74), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.66, 0.67, 0.74), highlight_tint=(1.18, 1.18, 1.22))
    # Slanted trouser front hip pockets & outer side seams (u=0.25 & u=0.75 matching leg outer seam!)
    paint_seam_line(sub, u, v, (0.378, 0.84), (0.358, 0.62), (0.340, 0.38),
                    width=0.0032, ink_rgb=PAL["pant_ink"], ink_strength=0.74)
    paint_seam_line(sub, u, v, (0.622, 0.84), (0.642, 0.62), (0.660, 0.38),
                    width=0.0032, ink_rgb=PAL["pant_ink"], ink_strength=0.74)
    for u_hip in (0.25, 0.75):
        paint_seam_line(sub, u, v, (u_hip, 0.94), (u_hip, 0.50), (u_hip, 0.02),
                        width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.70)
    # Back center seam, welt pockets & under-seat drape creases
    paint_seam_line(sub, u, v, (0.005, 0.90), (0.005, 0.50), (0.005, 0.08),
                    width=0.0032, ink_rgb=PAL["pant_ink"], ink_strength=0.74)
    for b_p0, b_p1 in (((0.06, 0.64), (0.16, 0.64)), ((0.84, 0.64), (0.94, 0.64))):
        paint_seam_line(sub, u, v, b_p0, (0.5 * (b_p0[0] + b_p1[0]), 0.635), b_p1,
                        width=0.0035, ink_rgb=PAL["pant_ink"], ink_strength=0.78)
    paint_cel_fold(sub, u, v, (0.02, 0.24), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.62, highlight_strength=0.38, ink_strength=0.70,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.62, 0.63, 0.70), highlight_tint=(1.20, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.98, 0.24), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.62, highlight_strength=0.38, ink_strength=0.70,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.62, 0.63, 0.70), highlight_tint=(1.20, 1.20, 1.24))
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=165.0, weave_freq_v=85.0, fleece_mottle=0.018, seed=63)

    # =========================================================================
    # ZONE D2: Dark Charcoal-Navy Relaxed Straight Casual Trouser Legs
    # u=0.50 OUTER LATERAL SEAM, u=0.75 FRONT LEG, u=0.25 BACK LEG, u=0/1 INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["pant_mid"]
    sub[..., 3] = 1.0

    # Inner leg AO + soft rounded front/back tubular trouser sheen
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["pant_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.36), PAL["pant_hi"])

    # Clean outer lateral seam (u=0.50) & inner tailored inseam (u=0/1)
    paint_seam_line(sub, u, v, (0.50, 0.98), (0.50, 0.50), (0.50, 0.04),
                    width=0.0028, ink_rgb=PAL["pant_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.510, 0.98), (0.510, 0.50), (0.510, 0.04),
                    width=0.0018, ink_rgb=PAL["pant_stitch"], ink_strength=0.45, stitch_dash_count=56)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["pant_ink"])

    # Soft HoYoverse relaxed straight-trouser cel folds (upper thigh + knee + gentle lower-shin break!)
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                   shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.36, ink_strength=0.52,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.18, 1.18, 1.22))
    # Front knee soft crease
    paint_cel_fold(sub, u, v, (0.92, 0.53), (0.80, 0.50), (0.66, 0.47),
                   shadow_width=0.034, highlight_width=0.028, ink_width=0.0025,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.16, 1.16, 1.20))
    paint_cel_fold(sub, u, v, (0.88, 0.44), (0.77, 0.46), (0.67, 0.48),
                   shadow_width=0.026, highlight_width=0.020, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.26, ink_strength=0.40,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.14, 1.14, 1.18))
    # Back-of-knee soft compression creases
    paint_cel_fold(sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.43, 0.50),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.68, 0.68, 0.75), highlight_tint=(1.16, 1.16, 1.20))
    # Subtle relaxed straight-trouser hem break just above sneaker!
    paint_cel_fold(sub, u, v, (0.12, 0.18), (0.50, 0.15), (0.90, 0.19),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["pant_ink"], shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.16, 1.16, 1.20))
    # Crisp stitched trouser bottom hem band (v in [0.00..0.06])
    blend_rgb(sub, (1.0 - smoothstep(0.038, 0.052, v)) * 0.45, PAL["pant_shd"])
    paint_seam_line(sub, u, v, (0.00, 0.056), (0.50, 0.056), (1.00, 0.056),
                    width=0.0026, ink_rgb=PAL["pant_stitch"], ink_strength=0.55, stitch_dash_count=48)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.85, PAL["pant_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=155.0, weave_freq_v=185.0, fleece_mottle=0.020, seed=71)

    # =========================================================================
    # ZONE E: Crisp Cream / Off-White Casual Streetwear Sneakers (Reference-Matched!)
    # Off-white upper + bright cream rubber midsole + dark charcoal-navy side accent stripe + grey laces!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0

    # Soft upper sheen + heel shadow
    blend_rgb(sub, smoothstep(0.32, 0.78, v) * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.50, PAL["shoe_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.40, PAL["shoe_shd"])

    # Clean rubber midsole (v in [0.09..0.30]) & dark charcoal outsole tread (v < 0.09)
    blend_rgb(sub, 1.0 - smoothstep(0.285, 0.305, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.092, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.295)), PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.18))) * 0.25, PAL["shoe_ink"])

    # Signature dark charcoal-navy angled side stripe/swoosh on BOTH sides (matching street-denim.png!)
    in_upper = smoothstep(0.305, 0.325, v) * (1.0 - smoothstep(0.82, 0.86, v))
    d_str_r = _sd_segment(u, v, 0.16, 0.42, 0.36, 0.56) - 0.034
    d_str_l = _sd_segment(u, v, 0.84, 0.42, 0.64, 0.56) - 0.034
    side_accent = (1.0 - smoothstep(-0.008, 0.010, np.minimum(d_str_r, d_str_l))) * in_upper
    blend_rgb(sub, side_accent, PAL["shoe_accent"])

    # Subtle toe-cap panel stitch + padded heel tab
    toe_panel = (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * smoothstep(0.30, 0.33, v) * (1.0 - smoothstep(0.50, 0.54, v))
    blend_rgb(sub, toe_panel * 0.30, PAL["shoe_hi"])
    heel_tab = (1.0 - smoothstep(0.08, 0.12, np.minimum(u, 1.0 - u))) * smoothstep(0.68, 0.72, v) * (1.0 - smoothstep(0.88, 0.92, v))
    blend_rgb(sub, heel_tab, PAL["shoe_accent"])

    # Tongue & crisp horizontal slate-grey laces across the vamp (matching street-denim.png!)
    tongue = (1.0 - smoothstep(0.105, 0.125, np.abs(u - 0.50))) * smoothstep(0.52, 0.56, v)
    blend_rgb(sub, tongue, PAL["shoe_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(np.abs(u - 0.50) - 0.115))) * smoothstep(0.52, 0.56, v) * 0.65, PAL["shoe_ink"])
    for lv in (0.58, 0.65, 0.72, 0.79, 0.86):
        dl = _sd_segment(u, v, 0.405, lv, 0.595, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.025, dl)) * tongue, PAL["shoe_lace"])
    # Padded sneaker collar rim
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_shd"])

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
# Clean 3D Geometry + Anatomical Bone Weighting Helpers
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
    flip_normals: bool = False,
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
    if flip_normals:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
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
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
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
            a = 2.0 * math.pi * iu / float(nu)
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    # Map v=1.0 at top (hood throat) -> v=0.0 at bottom (brass aglet tip!)
    v_coords = [1.0 - (i / float(max(1, n - 1))) for i in range(n)]
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, v_coords=v_coords, cap_bottom=True, cap_top=True,
    )


# -----------------------------------------------------------------------------
# Main Garment Assembly for `street-denim` (Female & Male)
# -----------------------------------------------------------------------------

def build_street_denim_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-denim"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_denim_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-denim"),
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

    # Classic slightly cropped trucker jacket hem sitting neatly at upper hip (matching street-denim.png!)
    z_hem = hips_z - (0.032 if not is_male else 0.044) * s
    z_wb_top = z_hem + 0.042 * s
    z_neck_rim = neck_z + 0.006 * s
    z_v_apex = z_neck_rim - 0.068 * s
    z_crotch = p_th_l.z - 0.088 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_hood(co: Vector) -> dict[str, float]:
        t_hd = 0.14 * _sstep(neck_z + 0.01 * s, neck_z + 0.065 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head & all 10 articulated fingers intact!)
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
            # Keep 2.8 cm of distal forearm tucked cleanly inside the denim jacket wrist cuff!
            if c.z > p_wr_l.z + 0.028 * s:
                to_del.append(f)
        elif c.z < 0.088 * s:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + Smooth 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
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
    # Audit Criterion 1: ribcage strictly narrower than LeftArm.x!
    rib_rx = body.torso_bounds(chest_z)[2]
    assert rib_rx < abs(p_sh_l.x), f"Ribcage rx ({rib_rx:.4f}) must be < LeftArm.x ({abs(p_sh_l.x):.4f})"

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
    neck_obj = build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Top-thigh outer X reference so pelvis & jacket waistband align tangentially
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.014 if not is_male else 0.011) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    def jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        # Keeps ribcage strictly narrower than LeftArm.x while giving authentic structured denim volume!
        ease_x = (0.010 if not is_male else 0.011) * s + extra_pad
        ease_f = (0.015 if not is_male else 0.016) * s + extra_pad
        ease_b = (0.014 if not is_male else 0.015) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    # -------------------------------------------------------------------------
    # 3. Compact Inner Light-Grey Fleece Hooded Sweatshirt (`InnerHoodie`, 0 back/side poke!)
    #    Fills the open front jacket window cleanly from waistband up into the resting hood throat,
    #    while staying strictly >=13 mm inside the denim jacket along sides, armholes, and back!
    # -------------------------------------------------------------------------
    z_in_bot = z_hem - 0.002 * s
    z_in_top = neck_z + 0.004 * s
    in_v_specs = [
        (0.00, z_in_bot + 0.003 * s, 0),  # bottom tucked lip
        (0.06, z_in_bot,             0),  # neat ribbed inner hoodie hem flush with denim jacket hem!
        (0.16, z_wb_top,             0),
        (0.32, hips_z + 0.065 * s,   0),
        (0.50, chest_z - 0.010 * s,  0),
        (0.68, chest_z + 0.065 * s,  0),
        (0.82, sh_z - 0.012 * s,     0),
        (0.91, neck_z - 0.018 * s,   0),
        (0.95, z_in_top - 0.004 * s, 1),  # outer rolled fleece throat rim (+4 mm outside NeckSkin)
        (0.98, z_in_top,             2),  # top crest
        (1.00, z_in_top - 0.005 * s, 3),  # clean 90-deg inward return into NeckSkin
    ]
    n_iu_in = 48
    in_rings = []
    in_vs = []
    for v_uv, z_i, rim_mode in in_v_specs:
        # Use conservative minimum waist_fill=0.14 so InnerHoodie is guaranteed >=14 mm strictly
        # inside JacketWhole along sides, armholes, waist, and back at EVERY height!
        yf_j, yb_j, rx_j = jacket_bounds(z_i, extra_pad=0.0, waist_fill=0.14)
        yf_j_f, _, _ = jacket_bounds(z_i, extra_pad=0.0, waist_fill=0.20)
        # Compact side & back caps guaranteed >=16 mm strictly inside JacketWhole and 5+ cm clear of armholes!
        rx_cap = min(rx_j - 0.018 * s, (0.076 if not is_male else 0.092) * s if v_uv > 0.45 else (rx_j - 0.018 * s))
        yb_cap = min(yb_j - 0.018 * s, (0.064 if not is_male else 0.074) * s if v_uv > 0.55 else (yb_j - 0.018 * s))
        # Front stays neatly proud inside the open denim window (~7.5 mm behind outer denim placket!)
        yf_front = yf_j_f + (0.0075 * s)
        ring = []
        for iu in range(n_iu_in):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_iu_in)
            cf = math.cos(az)
            if rim_mode == 1:
                rx_c, yf_c, yb_c = nk_r * 1.15, -nk_r * 1.12, nk_r * 1.06
            elif rim_mode == 2:
                rx_c, yf_c, yb_c = nk_r * 1.13, -nk_r * 1.10, nk_r * 1.04
            elif rim_mode == 3:
                rx_c, yf_c, yb_c = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
            else:
                rx_c = max(nk_r * 1.15, rx_cap)
                yb_c = max(nk_r * 1.08, yb_cap)
                yf_c = min(-nk_r * 1.12, yf_front)
                # Gently recess flanks right outside the front opening (`|az| > 26 deg`) so edges tuck
                # cleanly behind the denim jacket inward placket lip with ZERO edge poke!
                if cf > 0.0 and abs(az) > math.radians(22.0):
                    t_recess = _sstep(math.radians(22.0), math.radians(52.0), abs(az))
                    yf_c += 0.006 * s * t_recess
            x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
            z_cur = z_i
            if rim_mode in (1, 2, 3):
                z_cur -= 0.010 * s * (max(0.0, cf) ** 1.5)
            ring.append(Vector((x_p, y_p, z_cur)))
        in_rings.append(ring)
        in_vs.append(v_uv)

    inner_hoodie_obj = build_loft_mesh(
        f"{out_stem}_InnerHoodie", in_rings, ZONE_INNER_HOOD, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=0.45, v_coords=in_vs,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED OPEN DENIM TRUCKER JACKET + CONCENTRIC SLEEVES
    #    (`build_welded_top_with_sleeves`, 24-vert quad armholes, 3-ring rounded deltoid dome,
    #     C-backed `bm.verts.layers.int` & asserted `Left == Right > 0` symmetry!)
    # -------------------------------------------------------------------------
    n_u = 48
    rx_sh_top = max(0.102 * s if not is_male else 0.112 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    def z_lerp_jkt(f: float) -> float:
        return z_wb_top + (sh_z - 0.088 * s - z_wb_top) * f

    v_levels = [
        (0.000, z_hem + 0.004 * s,     -0.006 * s, 0.0, 0.0, 0.14),  # 0 inward-turned bottom hem lip
        (0.008, z_hem,                 0.004 * s,  0.0, 0.0, 0.15),  # 1 waistband bottom edge
        (0.060, z_hem + 0.021 * s,     0.004 * s,  0.0, 0.0, 0.16),  # 2 waistband mid
        (0.115, z_wb_top,              0.005 * s,  0.15, 0.1, 0.18), # 3 top of waistband seam
        (0.185, z_lerp_jkt(0.14),      0.006 * s,  0.35, 0.3, 0.22), # 4 lower torso
        (0.275, z_lerp_jkt(0.32),      0.005 * s,  0.30, 0.3, 0.22), # 5 mid waist S-curve
        (0.365, z_lerp_jkt(0.50),      0.004 * s,  0.20, 0.2, 0.20), # 6 upper waist
        (0.455, z_lerp_jkt(0.68),      0.003 * s,  0.10, 0.15, 0.18),# 7 lower chest
        (0.545, z_lerp_jkt(0.84),      0.003 * s,  0.0, 0.1, 0.16),  # 8 chest
        (0.600, z_lerp_jkt(0.94),      0.002 * s,  0.0, 0.1, 0.16),  # 9 below armpit
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.1, 0.15),  # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.12),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.08),  # 12
        (0.895, sh_z + 0.010 * s,      -0.001 * s, 0.0, 0.0, 0.04),  # 13
        (0.955, sh_z + 0.022 * s,      -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (strictly below Layer 4 HoodOuter!)
        (0.985, sh_z + 0.002 * s,      -0.002 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly tucked beneath HoodOuter!
        (1.000, sh_z - 0.010 * s,      -0.004 * s, 0.0, 0.0, 0.00),  # 16 hidden return tucked inside outer hood wall
    ]

    # Map column index `iu` -> (az, inward_lip_offset_m):
    # iu=21 (Right front placket edge), iu=22 (Right inward lip), iu=26 (Left inward lip), iu=27 (Left front edge)
    # Columns 22..26 are deleted cleanly after welding -> crisp open denim jacket showing inner grey hoodie!
    def eval_jacket_col_az(iu: int, v_uv: float) -> tuple[float, float]:
        # Straight open trucker front (~24 deg wide at hem -> 21 deg at upper chest, matching street-denim.png!)
        az_open = math.radians((25.0 if not is_male else 23.0) - 3.0 * _sstep(0.15, 0.90, v_uv))
        az_ref = -math.pi + (2.0 * math.pi * iu) / float(n_u)
        if iu <= 16 or iu >= 32:
            return az_ref, 0.0
        if 17 <= iu <= 21:
            az_16 = -math.pi + (2.0 * math.pi * 16) / float(n_u)
            t = (iu - 16) / 5.0
            return az_16 + (-az_open - az_16) * t, 0.0
        if 27 <= iu <= 31:
            az_32 = -math.pi + (2.0 * math.pi * 32) / float(n_u)
            t = (32 - iu) / 5.0
            return az_32 + (az_open - az_32) * t, 0.0
        if iu == 22:
            return -az_open + math.radians(1.0), 0.0075 * s
        if iu == 26:
            return az_open - math.radians(1.0), 0.0075 * s
        t_mid = (iu - 22) / 4.0
        return -az_open + (2.0 * az_open) * t_mid, 0.0075 * s

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.12, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.004 * s) * hem_w)
        if v_uv >= 0.94:
            # Keep open jacket neckline strictly OUTSIDE HoodOuter's inner wall at EVERY azimuth!
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.008 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az, lip_in = eval_jacket_col_az(iu, v_uv)
            w_mod = (
                0.0024 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod + lip_in, yb + w_mod, rx + w_mod - lip_in * 0.40)
            z_cur = z_ring
            if v_uv > 0.72:
                # Dip both front collar & back neckline cleanly beneath Layer 4 HoodOuter so blue denim
                # NEVER cuts across the white fleece hood rim!
                front_v = max(0.0, math.cos(az)) ** 1.55
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.048 * s, (z_ring - (z_v_apex - 0.014 * s)))
                drop_b = max(0.036 * s, (z_ring - (sh_z - 0.014 * s)))
                t_top = _sstep(0.72, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.14:
                z_cur -= max(0.0, -math.cos(az)) * 0.005 * s * (1.0 - v_uv / 0.14)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # 24-segment concentric denim jacket sleeves with 3-ring rounded anime deltoid dome & snug cuffs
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

        k_m = 1.05 if is_male else 1.00
        # Structured relaxed denim trucker sleeve: snug wrist cuff (0.029-0.033 m) -> gently tapered
        # structured denim forearm -> relaxed upper arm -> 3-ring rounded deltoid dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.029 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.905), 0.031 * s * k_m, 0.082, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.825), 0.033 * s * k_m, 0.145, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.041 * s * k_m, 0.180, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.700), 0.047 * s * k_m, 0.255, 0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.580), 0.049 * s * k_m, 0.340, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.440), 0.048 * s * k_m, 0.425, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.280), 0.046 * s * k_m, 0.500, 0.2, 0.2, None),
            (p_el.lerp(p_wr, 0.120), 0.045 * s * k_m, 0.560, 0.15, 0.2, None),
            (p_el,                   0.045 * s * k_m, 0.605, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.045 * s * k_m, 0.680, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.046 * s * k_m, 0.755, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from collar to arm
            (p_sh.lerp(p_el, 0.280), 0.047 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.048 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.049 * s * k_m, 0.946, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
        # Cuff weighted 65% Forearm / 35% Wrist at bottom rim
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    jacket_obj = build_welded_top_with_sleeves(
        f"{out_stem}_JacketWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_JACKET,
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

    # Open the center-front denim trucker gap symmetrically (`iu in [22, 26)`) while keeping BOTH
    # inward-turned placket thickness lips (`iu=21->22` & `iu=26->27`) and suppressing outline on
    # the hidden top neckline return (`v_uv >= 0.955`) tucked under the resting hood!
    bm_j = bmesh.new()
    bm_j.from_mesh(jacket_obj.data)
    uv_j_l = bm_j.loops.layers.uv.get("UVMap")
    tp_j_l = bm_j.loops.layers.uv.get("OutlineTaper")
    (ju0, ju1), (jv0, jv1) = ZONE_JACKET
    u_open_lo = 0.5 + 0.5 * (ju0 + (ju1 - ju0) * (0.008 + 0.984 * (22.05 / float(n_u))))
    u_open_hi = 0.5 + 0.5 * (ju0 + (ju1 - ju0) * (0.008 + 0.984 * (25.95 / float(n_u))))
    v_top_taper = jv0 + (jv1 - jv0) * (0.008 + 0.984 * 0.952)
    del_front_faces = []
    for f in bm_j.faces:
        us_f = [loop[uv_j_l].uv.x for loop in f.loops]
        vs_f = [loop[uv_j_l].uv.y for loop in f.loops]
        if min(vs_f) >= jv0 - 1e-4:
            u_mid = sum(us_f) / float(len(us_f))
            if u_open_lo <= u_mid <= u_open_hi:
                del_front_faces.append(f)
            elif max(vs_f) >= v_top_taper and tp_j_l is not None:
                for loop in f.loops:
                    loop[tp_j_l].uv = (1.0, 0.0)
    bmesh.ops.delete(bm_j, geom=del_front_faces, context="FACES")
    bm_j.to_mesh(jacket_obj.data)
    bm_j.free()
    jacket_obj.data.update()

    # Clean single-color double-walled denim jacket interior (`JacketInner`, `OutlineTaper=1.0`,
    # inset 10 mm inside `torso_rings` while snapping seamlessly to placket lips `iu in (22, 26)`!)
    inner_cols = list(range(26, n_u)) + list(range(0, 23))
    in_jkt_rings = []
    for iv in range(1, 10):
        ring = []
        for iu in inner_cols:
            p_out = torso_rings[iv][iu]
            if iu in (22, 26):
                ring.append(p_out + Vector((0.0, 0.0, 0.004 * s if iv == 1 else 0.0)))
            else:
                rad_xy = Vector((p_out.x, p_out.y, 0.0))
                in_dir = rad_xy.normalized() if rad_xy.length > 1e-4 else Vector((0.0, 1.0, 0.0))
                z_lift = 0.007 * s if iv == 1 else (0.003 * s if iv == 2 else 0.0)
                ring.append(p_out - in_dir * (0.010 * s) + Vector((0.0, 0.0, z_lift)))
        in_jkt_rings.append(ring)
    build_loft_mesh(
        f"{out_stem}_JacketInner", in_jkt_rings, ZONE_JACKET_IN, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=1.0, flip_normals=True,
    )

    bpy.context.view_layer.update()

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

    def snap_pts_to_mesh(target_obj: bpy.types.Object, pts: list[Vector], offset: float, fallback_nrm: Vector) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_nrm.normalized()
                if n_out.dot(fallback_nrm) < -0.15:
                    n_out = -n_out
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

    # -------------------------------------------------------------------------
    # 5. Sculpted 3D Denim Trucker Chest Flap Pockets (surface-locked to JacketWhole!)
    #    & Subtle Folded Denim Jacket Collar Tucked Cleanly Under Resting Hood!
    # -------------------------------------------------------------------------
    z_pk_bot = chest_z + (0.008 if not is_male else 0.010) * s
    z_pk_top = z_pk_bot + (0.092 if not is_male else 0.100) * s
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        pk_rings = []
        pk_vs = []
        az_c = sgn * math.radians(44.0 if not is_male else 42.0)
        az_hw = math.radians(14.5 if not is_male else 14.0)
        pk_v_specs = [
            (0.00, z_pk_bot, 0.0010 * s),
            (0.12, z_pk_bot + 0.008 * s, 0.0068 * s),
            (0.48, z_pk_bot + (z_pk_top - z_pk_bot) * 0.48, 0.0082 * s),
            (0.62, z_pk_bot + (z_pk_top - z_pk_bot) * 0.62, 0.0094 * s),  # crisp raised trucker flap lip!
            (0.88, z_pk_top - 0.005 * s, 0.0076 * s),
            (1.00, z_pk_top, 0.0010 * s),
        ]
        for v_uv, z_p, proud in pk_v_specs:
            yf, yb, rx = jacket_bounds(z_p, extra_pad=0.003 * s, waist_fill=0.16)
            ring = []
            for iu in range(12):
                fu = iu / 11.0
                az = az_c - az_hw + 2.0 * az_hw * fu
                edge_t = _sstep(0.0, 0.14, fu) * _sstep(0.0, 0.14, 1.0 - fu)
                p_cur = proud * edge_t + 0.0012 * s
                x_p, y_p = body.eval_torso_xy(az, yf - p_cur, yb, rx + p_cur)
                ring.append(Vector((x_p, y_p, z_p)))
            pk_rings.append(ring)
            pk_vs.append(v_uv)
        o_pk = build_loft_mesh(
            f"{out_stem}_ChestPocket_{tag}", pk_rings, ZONE_POCKET, outfit_col, mat,
            bone_names, w_torso, closed_u=False, taper_val=0.28, v_coords=pk_vs,
        )
        transfer_weights_from(jacket_obj, o_pk)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS CLOSED DOUBLE-WALLED RESTING HOOD (`HoodOuter`, Heather-Grey Fleece!)
    #    Rests cleanly OVER the denim jacket collar & shoulders at sides/back (`>= +6 mm` clear of
    #    JacketWhole -> ZERO collar clipping!), while tapering smoothly inward at the open center-front
    #    throat (`cf > 0.72`) so it hugs InnerHoodie flush with zero floating U-rim!
    # -------------------------------------------------------------------------
    yf_v_jkt, _, _ = jacket_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.14)
    y_v_apex = abs(yf_v_jkt)
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_hood_base = 0.098 * s if not is_male else 0.110 * s
    hood_specs = [
        # Outer bottom contact lip resting cleanly ABOVE dropped denim jacket shoulders & collar (Layer 4 > Layer 3!)
        (0.00, z_v_apex - 0.002 * s, sh_z + (0.044 if not is_male else 0.050) * s, sh_z - 0.036 * s, rx_hood_base + (0.006 if not is_male else 0.004) * s, y_v_apex + 0.012 * s, y_b_sh + 0.022 * s, 0.005 * s),
        # Broad resting hood lower hem resting cleanly across upper back & shoulders
        (0.08, z_v_apex - 0.002 * s, sh_z + (0.050 if not is_male else 0.056) * s, sh_z - 0.040 * s, rx_hood_base + (0.014 if not is_male else 0.012) * s, y_v_apex + 0.016 * s, y_b_sh + 0.038 * s, 0.007 * s),
        # Plush folded hood volume carried higher across upper back & nape
        (0.24, z_v_apex + 0.006 * s, sh_z + (0.056 if not is_male else 0.062) * s, sh_z - 0.022 * s, rx_hood_base + 0.018 * s, y_v_apex + 0.018 * s, y_b_sh + 0.052 * s, 0.010 * s),
        (0.44, z_v_apex + 0.014 * s, neck_z + 0.014 * s, sh_z + 0.008 * s, rx_hood_base + 0.018 * s, y_v_apex + 0.016 * s, y_b_sh + 0.056 * s, 0.011 * s),
        (0.64, z_v_apex + 0.016 * s, neck_z + 0.034 * s, sh_z + 0.038 * s, rx_hood_base + 0.012 * s, y_v_apex + 0.012 * s, y_b_sh + 0.044 * s, 0.008 * s),
        (0.78, z_v_apex + 0.018 * s, neck_z + 0.048 * s, neck_z + 0.046 * s, rx_hood_base + 0.002 * s, y_v_apex + 0.006 * s, y_b_sh + 0.030 * s, 0.005 * s),
        # Top rolled rim turning cleanly inward with >=14 mm wall thickness!
        (0.86, z_v_apex + 0.012 * s, neck_z + 0.050 * s, neck_z + 0.048 * s, rx_hood_base - 0.010 * s, y_v_apex - 0.002 * s, y_b_sh + 0.016 * s, 0.002 * s),
        (0.90, z_v_apex + 0.004 * s, neck_z + 0.040 * s, neck_z + 0.038 * s, rx_hood_base - 0.024 * s, y_v_apex - 0.010 * s, 0.078 * s,          0.000 * s),
        # Clean continuous single-color inner hood wall descending straight onto InnerHoodie collar!
        (0.95, z_v_apex - 0.008 * s, sh_z + 0.028 * s, sh_z + 0.014 * s, 0.067 * s,                  y_v_apex - 0.014 * s, 0.066 * s,          0.000 * s),
        (1.00, z_v_apex - 0.018 * s, sh_z + 0.006 * s, sh_z - 0.008 * s, 0.059 * s,                  y_v_apex - 0.018 * s, 0.058 * s,          0.000 * s),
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
                # Center-front throat recess: stays outside jacket collar at |az| >= 32 deg,
                # hugs InnerHoodie cleanly inside the open jacket front gap (|az| < 26 deg)!
                throat_tuck = 0.0 if is_inner else (0.011 * s * _sstep(0.76, 0.98, cf))
                ry_cur = ry_f - throat_tuck
                rx_cur = rx_h
            else:
                cb = -cf
                if is_inner:
                    w_b = cb ** 1.1
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    rx_cur = rx_h
                    ry_cur = ry_b
                else:
                    # Broad flat-bottomed higher-mass back plateau matching Phase 2 Criterion 4
                    w_b = _sstep(0.06, 0.56, cb)
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    corner_full = math.sin(min(1.0, cb * 1.45) * math.pi) * (1.0 - _sstep(0.70, 0.86, v_uv))
                    rx_cur = rx_h + 0.014 * s * corner_full
                    ry_cur = ry_b * (0.86 + 0.14 * w_b)
            fold = 0.0 if is_inner else (0.0036 * s * math.cos(6.0 * az) * max(0.0, -cf) * math.sin(min(1.0, v_uv / 0.86) * math.pi))
            ring.append(Vector((math.sin(az) * (rx_cur + fold), -math.cos(az) * (ry_cur + fold) + y_sh, z_cur)))
        hood_rings.append(ring)
        hood_vs.append(v_uv)

    hood_obj = build_loft_mesh(
        f"{out_stem}_HoodOuter", hood_rings, ZONE_HOOD_OUT, outfit_col, mat,
        bone_names, w_hood, closed_u=True, taper_val=0.0, v_coords=hood_vs,
    )
    # Disable inverted-hull outline strictly on inner hood wall (`v_uv >= 0.88`) so ZERO zebra striping!
    uv0_h = hood_obj.data.uv_layers.get("UVMap")
    uv1_h = hood_obj.data.uv_layers.get("OutlineTaper")
    if uv0_h is not None and uv1_h is not None:
        v_zone_min, v_zone_max = ZONE_HOOD_OUT[1]
        v_cut = v_zone_min + (v_zone_max - v_zone_min) * (0.008 + 0.984 * 0.875)
        for poly in hood_obj.data.polygons:
            if max(uv0_h.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_h.data[li].uv = (1.0, 0.0)

    # Surface-snapped cream hood drawstrings with antique-brass aglet tips hanging down InnerHoodie!
    bpy.context.view_layer.update()
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        cord_len = (0.095 if not is_male else 0.108) * s
        cord_r = (0.0044 if not is_male else 0.0050) * s
        z_start = z_v_apex + 0.016 * s
        raw_pts = []
        rads = []
        for k in range(8):
            t = k / 7.0
            z_c = z_start - cord_len * t
            # Gently curve slightly inward/natural vertical hang cleanly inside the open denim placket gap!
            x_c = sgn * ((0.024 if not is_male else 0.027) * s + (0.006 if not is_male else 0.008) * s * t)
            yf_c, _, _ = jacket_bounds(z_c, extra_pad=0.0, waist_fill=0.22)
            raw_pts.append(Vector((x_c, yf_c + 0.005 * s, z_c)))
            rads.append(cord_r * (1.18 if k == 6 else (0.78 if k == 7 else 1.0)))
        snapped_cord = snap_pts_to_mesh(inner_hoodie_obj, raw_pts, offset=0.0042 * s, fallback_nrm=Vector((0.0, -1.0, 0.0)))
        o_cord = build_tube_along_spine(
            f"{out_stem}_HoodCord_{tag}", snapped_cord, rads, ZONE_HOOD_CORD, outfit_col, mat,
            bone_names, w_chest_only, nu=8, flatten_y=0.72, taper_val=0.30,
        )
        transfer_weights_from(inner_hoodie_obj, o_cord)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED RELAXED STRAIGHT TROUSERS (`BottomsWhole`, `build_welded_bottoms`)
    #    `n_pw=24, K=11` -> 24-vert leg loops, trim front thigh ease, dense ~1.8 cm upper-hip rings,
    #    C1-continuous `Hips->Thigh` blend, `-1.4 cm` ankle tuck at `100% Foot` inside sneaker collar!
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
        top_tuck = 0.010 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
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
            w_p = 0.0012 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Crotch saddle bridge (K=11 interior points splitting 24-vert pelvis into two exact 24-vert leg loops!)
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

        # Relaxed straight casual dark-charcoal trousers (matching street-denim.png!):
        # - Trim front thigh ease (`ef = 0.0055..0.0095*s`) so advancing stride has zero air tent!
        # - Dense `~1.8 cm` upper-hip rings (`z_crotch - 0.018`, `-0.036`, `-0.056`) for buttery hip bend!
        # - Clean straight trouser leg from knee down to gentle break over the sneaker collar,
        #   tucking cleanly to `p_ft.z - 0.014*s` at `100% Foot` inside the sneaker collar (zero ankle gap!).
        ex_hem = (0.025 if not is_male else 0.027) * s
        ef_hem = (0.021 if not is_male else 0.023) * s
        eb_hem = (0.024 if not is_male else 0.026) * s
        trouser_levels = [
            # Hidden inner ankle tuck inside sneaker collar at 100% Foot (`-1.4 cm` tuck!)
            (p_ft.z - 0.014 * s,     0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.00, 0.00),
            (p_ft.z + 0.006 * s,     0.010 * s, 0.009 * s, 0.010 * s, 0.010, 0.00, 0.00),
            # Crisp straight trouser hem resting right over sneaker top collar!
            (p_ft.z + 0.018 * s,     ex_hem,    ef_hem,    eb_hem,    0.035, 0.25, 0.15),
            (p_ft.z + 0.058 * s,     ex_hem + 0.003 * s, ef_hem + 0.002 * s, eb_hem + 0.004 * s, 0.080, 0.55, 0.35),
            (p_ft.z + 0.115 * s,     ex_hem + 0.004 * s, ef_hem * 0.90, eb_hem + 0.005 * s, 0.150, 0.65, 0.40),
            (p_ft.z + 0.185 * s,     0.024 * s, 0.015 * s, 0.025 * s, 0.235, 0.45, 0.25),
            (p_kn.lerp(p_ft, 0.42).z, 0.022 * s, 0.012 * s, 0.023 * s, 0.335, 0.35, 0.15),
            (p_kn.z - 0.032 * s,     0.020 * s, 0.010 * s, 0.022 * s, 0.435, 0.35, 0.15),
            (p_kn.z + 0.004 * s,     0.021 * s, 0.010 * s, 0.023 * s, 0.485, 0.40, 0.15),
            (p_kn.z + 0.046 * s,     0.018 * s, 0.009 * s, 0.021 * s, 0.545, 0.30, 0.08),
            (p_th.lerp(p_kn, 0.58).z, 0.015 * s, 0.0075 * s, 0.019 * s, 0.665, 0.20, 0.00),
            (p_th.lerp(p_kn, 0.36).z, 0.013 * s, 0.0062 * s, 0.017 * s, 0.800, 0.12, 0.00),
            (z_crotch - 0.056 * s,   top_leg_ease_x, 0.0058 * s, 0.016 * s, 0.885, 0.05, 0.00),
            (z_crotch - 0.036 * s,   top_leg_ease_x, 0.0055 * s, 0.015 * s, 0.930, 0.02, 0.00),
            (z_crotch - 0.018 * s,   top_leg_ease_x, 0.0052 * s, 0.014 * s, 0.968, 0.00, 0.00),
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
                    0.62 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.38 * math.sin(8.0 * a - v_uv * 5.0)
                )
                dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.5)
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
    # 8. Sculpted Cream Streetwear Low-Top Sneakers (100% Foot!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.10),
            (0.028 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.28),
            (0.044 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.062 * s, 0.049 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.68),
            (0.082 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.86),
            (0.094 * s, 0.042 * s * k_sh, 0.054 * s * k_sh, 0.044 * s * k_sh, 1.00),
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
    # 9. Built-In Phase 2 Geometric & Weight Safety Audits!
    # -------------------------------------------------------------------------
    # Audit A: NeckSkin max Head weight <= 0.88
    head_vg_idx = neck_obj.vertex_groups["Head"].index
    max_neck_head_w = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if g.group == head_vg_idx),
        default=0.0,
    )
    assert max_neck_head_w <= 0.885, f"NeckSkin Head weight {max_neck_head_w:.3f} > 0.88"

    # Audit B: Zero JacketWhole vertices intruding inside the resting hood inner cavity!
    hood_intrusion = 0
    for v in jacket_obj.data.vertices:
        if v.co.z > sh_z + 0.018 * s:
            r_xy = math.hypot(v.co.x, v.co.y)
            if r_xy < 0.056 * s:
                hood_intrusion += 1
    assert hood_intrusion == 0, f"JacketWhole has {hood_intrusion} vertices inside hood inner cavity!"

    # Audit C: Zero InnerHoodie vertices poking behind/beside JacketWhole!
    back_side_poke = 0
    for v in inner_hoodie_obj.data.vertices:
        if z_hem + 0.015 * s <= v.co.z <= sh_z - 0.015 * s and v.co.y > -0.02 * s:
            yf_j, yb_j, rx_j = jacket_bounds(v.co.z, extra_pad=0.0, waist_fill=0.22)
            if abs(v.co.x) > rx_j - 0.005 * s or v.co.y > yb_j - 0.005 * s:
                back_side_poke += 1
    assert back_side_poke == 0, f"InnerHoodie has {back_side_poke} vertices poking outside JacketWhole!"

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
            "ribcage_lt_arm_x": f"{rib_rx:.4f} < {abs(p_sh_l.x):.4f}",
            "neck_max_head_w": round(max_neck_head_w, 4),
            "hood_intrusion_verts": hood_intrusion,
            "inner_back_side_poke_verts": back_side_poke,
        },
    }


def main() -> None:
    results = [
        build_street_denim_body("woman", "street-denim"),
        build_street_denim_body("man", "street-denim-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-denim", "built": results}))


if __name__ == "__main__":
    main()
