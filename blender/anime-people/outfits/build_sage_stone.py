r"""Dedicated Phase 2 High-Craft Authoring Script: Sleek Sprint (slot: `sage-stone`, unisex 4 bodies).

Translates BOTH reference targets faithfully into Blender 5.3 + crisp 2048x2048 HoYoverse-style
matte techwear nylon & cel-fold atlases (using `tools/blender-anime/py/{anime_body,anime_cloth,
anime_garment_mesh}.py`):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/sage-stone.blend` + `sage-stone_atlas.png`
      * Cropped crisp off-white color-block windbreaker (open front over dark navy geometric crop-top
        with gold/white diamond chest emblem, high dark-navy choker collar with magenta front strap +
        gold chevron clasp, slim bare midriff, wide flared sky-blue-lined wing collar with gold tips,
        puffy blouson sleeves with sleeve utility pockets, magenta loop tabs & dark navy ribbed cuffs).
      * High-waisted dark-navy asymmetric tech wrap skirt with sky-blue front slit trim, gold diamond
        belt buckle, hanging right-hip gold strap, dark-navy athletic under-shorts with gold trim,
        cool-grey thigh-high tech socks with dark+gold buckled garter straps, and chunky white/navy/gold
        high-top tech sneakers.
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/sage-stone-man.blend` + `sage-stone-man_atlas.png`
      * Asymmetric color-block commuter tech windbreaker (crisp off-white right half with twin buckle-tab
        fasteners, slanted zip pocket & hanging amber-gold waist strap; deep tech-navy left half with
        sky-blue lapel trim, white chevron arm graphic & magenta strap tab; open front revealing dark
        graphic tee with bold white+gold geometric diamond chest emblem; tall structured white/sky-blue
        stand wing collar with black triangle & gold shoulder badge; split asymmetric mid-thigh coat-tails).
      * Sleek charcoal-slate tech cargo joggers with dark ankle gaiter cuffs + matching chunky high-top
        white/navy/gold tech sneakers.

Run via:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_sage_stone.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/sage-stone.blend
  npm run blender:inspect -- blender/anime-people/outfits/sage-stone-man.blend
  npm run blender:export-outfit -- --outfit sage-stone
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
    # Crisp matte techwear off-white nylon shell
    "shell_lit": hex_rgb("#F1F3F6"),
    "shell_mid": hex_rgb("#DFE2E7"),
    "shell_shd": hex_rgb("#B9BFC9"),
    "shell_seam": hex_rgb("#7A8291"),
    "shell_ink": hex_rgb("#242836"),
    # Deep tech navy-obsidian panels & inner crop/tee
    "navy_lit": hex_rgb("#363E54"),
    "navy_mid": hex_rgb("#23293A"),
    "navy_shd": hex_rgb("#161A26"),
    "navy_ink": hex_rgb("#0D0F18"),
    "tee_lit": hex_rgb("#2F3340"),
    "tee_mid": hex_rgb("#1F222C"),
    "tee_shd": hex_rgb("#14161D"),
    # Electric sky-blue collar lining & slit/panel piping
    "sky_lit": hex_rgb("#76BDF7"),
    "sky_mid": hex_rgb("#4895E6"),
    "sky_shd": hex_rgb("#2A68B8"),
    "sky_ink": hex_rgb("#1B4178"),
    # Warm tech amber-gold hardware, trims & emblems
    "gold_lit": hex_rgb("#F7C85B"),
    "gold_mid": hex_rgb("#E3A232"),
    "gold_shd": hex_rgb("#A66D17"),
    "gold_ink": hex_rgb("#4E3209"),
    # Vibrant magenta/rose tech straps & choker accent
    "pink_lit": hex_rgb("#F579B4"),
    "pink_mid": hex_rgb("#DF4C93"),
    "pink_shd": hex_rgb("#9E2963"),
    "pink_ink": hex_rgb("#4E1331"),
    # Cool charcoal-slate tech cargo joggers & thigh-high socks
    "slate_lit": hex_rgb("#797F8C"),
    "slate_mid": hex_rgb("#5D6370"),
    "slate_shd": hex_rgb("#424753"),
    "slate_ink": hex_rgb("#1C1F28"),
    "sock_lit": hex_rgb("#888E9B"),
    "sock_mid": hex_rgb("#6F7582"),
    "sock_shd": hex_rgb("#525763"),
    # Footwear white/navy/gold high-top tech sneakers
    "shoe_white": hex_rgb("#EFF1F5"),
    "shoe_grey": hex_rgb("#C9CED8"),
    "shoe_sole": hex_rgb("#222633"),
    "shoe_orange": hex_rgb("#E88635"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives asymmetric L/R sleeves (594x1065 px -> 297x1065 per sleeve!) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.68, 1.00))
ZONE_SLEEVE = ((0.00, 0.58), (0.16, 0.68))  # Right sleeve [0.00, 0.50], Left sleeve [0.50, 1.00]
ZONE_SOCK = ((0.00, 0.22), (0.00, 0.16))
ZONE_SHOE = ((0.22, 0.58), (0.00, 0.16))
ZONE_TRIM_FRONT = ((0.58, 0.70), (0.58, 0.68))
ZONE_COLLAR = ((0.70, 0.82), (0.58, 0.68))
ZONE_INNER_BIB = ((0.82, 0.90), (0.58, 0.68))
ZONE_NECK_SKIN = ((0.90, 0.95), (0.58, 0.68))
ZONE_ACCENT = ((0.95, 1.00), (0.58, 0.68))
ZONE_SKIRT = ((0.58, 1.00), (0.34, 0.58))   # Woman wrap skirt / Man split tech coat-tails
ZONE_PELVIS = ((0.58, 1.00), (0.22, 0.34))
ZONE_BOTTOM = ((0.58, 1.00), (0.00, 0.22))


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


def _sd_diamond(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    return np.abs((px - cx) / max(1e-6, rx)) + np.abs((py - cy) / max(1e-6, ry)) - 1.0


def _draw_sleek_chest_emblem(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    sx: float,
    sy: float,
    is_male: bool,
) -> None:
    """Paint the Sleek Sprint interlocking white + amber-gold geometric diamond/X chest emblem."""
    lx = (u - cx) / sx
    ly = (v - cy) / sy
    aa = 0.035

    if not is_male:
        # Manekina: crisp white diamond shield with bold amber-gold winged chevron X above it!
        d_outer = np.abs(lx) + np.abs(ly + 0.16) - 0.62
        d_inner = np.abs(lx) + np.abs(ly + 0.16) - 0.34
        ring_m = (1.0 - smoothstep(-aa, aa, d_outer)) * smoothstep(-aa, aa, d_inner)
        blend_rgb(buf, ring_m, PAL["shell_lit"])

        # Center gold dot/diamond
        d_core = np.abs(lx) + np.abs(ly + 0.16) - 0.18
        blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_core), PAL["gold_lit"])

        # Upper gold winged chevron / X bars
        d_bar1 = _sd_segment(lx, ly, -0.78, 0.34, 0.00, 0.10) - 0.11
        d_bar2 = _sd_segment(lx, ly, 0.78, 0.34, 0.00, 0.10) - 0.11
        d_bar3 = _sd_segment(lx, ly, -0.58, 0.02, 0.00, 0.36) - 0.09
        d_bar4 = _sd_segment(lx, ly, 0.58, 0.02, 0.00, 0.36) - 0.09
        d_x = np.minimum(np.minimum(d_bar1, d_bar2), np.minimum(d_bar3, d_bar4))
        blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_x), PAL["gold_lit"])
    else:
        # Manekin: bold interlocking white & amber-gold geometric stacked diamonds!
        # Lower white hollow diamond
        d_w1 = np.abs(lx) + np.abs(ly + 0.24) - 0.76
        d_w2 = np.abs(lx) + np.abs(ly + 0.24) - 0.46
        w_ring = (1.0 - smoothstep(-aa, aa, d_w1)) * smoothstep(-aa, aa, d_w2)
        blend_rgb(buf, w_ring, PAL["shell_lit"])

        # Upper amber-gold hollow diamond interlocked above
        d_g1 = np.abs(lx) + np.abs(ly - 0.26) - 0.72
        d_g2 = np.abs(lx) + np.abs(ly - 0.26) - 0.42
        g_ring = (1.0 - smoothstep(-aa, aa, d_g1)) * smoothstep(-aa, aa, d_g2)
        blend_rgb(buf, g_ring, PAL["gold_lit"])

        # Center interlocking diagonal white slash & gold core
        d_slash = _sd_segment(lx, ly, -0.42, -0.22, 0.42, 0.22) - 0.12
        blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_slash), PAL["shell_lit"])
        d_dot = np.abs(lx) + np.abs(ly) - 0.16
        blend_rgb(buf, 1.0 - smoothstep(-aa, aa, d_dot), PAL["gold_mid"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Matte Techwear Nylon & Cel-Fold Atlas Builder
# -----------------------------------------------------------------------------

def build_sleek_sprint_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Sleek Sprint techwear windbreaker cel atlas."""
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

    # Sample exact median cheek skin tone from MannequinBody left-half atlas!
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    skin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)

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
    # ZONE 1: Torso — Color-Block Windbreaker Shell + Recessed Open-Front Inner Layer
    # u=0.50 FRONT CENTER, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["shell_mid"]
    sub[..., 3] = 1.0

    if not is_male:
        # ---- WOMAN: Cropped off-white windbreaker open over dark navy geometric crop-top + bare midriff ----
        # Broad crisp matte-nylon form shading
        upper_sheen = smoothstep(0.30, 0.90, v)
        blend_rgb(sub, upper_sheen * 0.62, PAL["shell_lit"])
        side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.14, 0.28, v) * 0.45, PAL["shell_shd"])

        # Back subtle dark-navy tech yoke & vertical panel seam (gives crisp color-block interest from Back!)
        back_u = np.minimum(u, 1.0 - u)
        back_yoke = (1.0 - smoothstep(0.14, 0.155, back_u)) * smoothstep(0.70, 0.72, v)
        blend_rgb(sub, back_yoke, PAL["navy_mid"])
        back_stripe = (1.0 - smoothstep(0.014, 0.019, back_u)) * smoothstep(0.15, 0.72, v)
        blend_rgb(sub, back_stripe * 0.85, PAL["sky_mid"])
        # Back horizontal tech seam & subtle gold rear tab
        paint_seam_line(sub, u, v, (0.00, 0.71), (0.14, 0.69), (0.25, 0.73),
                        width=0.0030, ink_rgb=PAL["shell_ink"], ink_strength=0.78)
        paint_seam_line(sub, u, v, (1.00, 0.71), (0.86, 0.69), (0.75, 0.73),
                        width=0.0030, ink_rgb=PAL["shell_ink"], ink_strength=0.78)
        d_btab = _sd_polygon(u, v, [(0.00, 0.17), (0.045, 0.17), (0.045, 0.23), (0.00, 0.23)])
        blend_rgb(sub, 1.0 - smoothstep(-0.003, 0.004, d_btab), PAL["gold_mid"])
        d_btab2 = _sd_polygon(u, v, [(0.955, 0.17), (1.00, 0.17), (1.00, 0.23), (0.955, 0.23)])
        blend_rgb(sub, 1.0 - smoothstep(-0.003, 0.004, d_btab2), PAL["gold_mid"])

        # Front cropped windbreaker welt pockets & crisp panel seams (outside front opening)
        for sgn in (-1.0, 1.0):
            u_pk_in = 0.50 + sgn * 0.115
            u_pk_out = 0.50 + sgn * 0.185
            # Chest flap seam
            paint_seam_line(sub, u, v, (u_pk_in, 0.55), (0.5 * (u_pk_in + u_pk_out), 0.56), (u_pk_out, 0.53),
                            width=0.0028, ink_rgb=PAL["shell_ink"], ink_strength=0.72)
            # Slanted lower welt pocket
            paint_seam_line(sub, u, v, (u_pk_in + sgn * 0.010, 0.42), (u_pk_in + sgn * 0.028, 0.31), (u_pk_in + sgn * 0.044, 0.21),
                            width=0.0036, ink_rgb=PAL["shell_ink"], ink_strength=0.82)
            # Subtle sky-blue lining corner peeking at the bottom inside corner of the open cropped hem!
            d_lpeek = _sd_polygon(
                u, v,
                [
                    (0.50 + sgn * 0.088, 0.02),
                    (0.50 + sgn * 0.145, 0.02),
                    (0.50 + sgn * 0.115, 0.12),
                ],
            )
            blend_rgb(sub, 1.0 - smoothstep(-0.003, 0.005, d_lpeek), PAL["sky_mid"])

        # Front opening recess (`|u - 0.50| < 0.088`): dark navy crop-top + bare midriff + keyhole!
        du_f = np.abs(u - 0.50)
        open_w = 0.084 + 0.012 * smoothstep(0.18, 0.72, v)
        in_open = 1.0 - smoothstep(open_w - 0.005, open_w + 0.004, du_f)

        # Bare midriff skin at bottom of front opening (`v < 0.255`)
        in_midriff = in_open * (1.0 - smoothstep(0.245, 0.262, v))
        blend_rgb(sub, in_midriff, skin_base)
        # Subtle under-crop-top cast shadow on upper midriff skin
        mid_shd = in_midriff * smoothstep(0.19, 0.255, v)
        blend_rgb(sub, mid_shd * 0.55, skin_shd)

        # Dark navy crop-top (`v >= 0.255`) inside open jacket
        in_croptop = in_open * smoothstep(0.245, 0.262, v)
        blend_rgb(sub, in_croptop, PAL["navy_mid"])
        # Bust soft cel form lift on dark navy crop-top
        bust_hi = in_croptop * smoothstep(0.42, 0.66, v) * (1.0 - smoothstep(0.015, 0.075, du_f))
        blend_rgb(sub, bust_hi * 0.58, PAL["navy_lit"])
        # Crop-top bottom hem trim & subtle arch notch at center front
        crop_hem = in_open * (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.255)))
        blend_rgb(sub, crop_hem, PAL["navy_ink"])
        # Upper collarbone/keyhole skin peek right below the choker (`v in [0.76, 0.90]`)
        d_key = _sd_diamond(u, v, 0.50, 0.815, 0.042, 0.058)
        blend_rgb(sub, (1.0 - smoothstep(-0.04, 0.04, d_key)) * in_croptop, skin_base)
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.09, np.abs(d_key))) * in_croptop * 0.85, PAL["navy_ink"])
        # White + amber-gold geometric chest emblem redacted to clean base dark-navy crop-top!

        # Crisp sky-blue + silver-grey inner zipper tape along both edges of the front jacket opening!
        zip_edge = 1.0 - smoothstep(0.004, 0.010, np.abs(du_f - open_w))
        blend_rgb(sub, zip_edge * smoothstep(0.14, 0.20, v), PAL["sky_mid"])
        zip_ink = 1.0 - smoothstep(0.002, 0.006, np.abs(du_f - (open_w + 0.009)))
        blend_rgb(sub, zip_ink * smoothstep(0.14, 0.20, v), PAL["shell_ink"])

        # Crisp cropped windbreaker hem band (`v in [0.00, 0.145]` OUTSIDE front opening!)
        in_hem = (1.0 - smoothstep(0.140, 0.148, v)) * (1.0 - in_open)
        blend_rgb(sub, in_hem * 0.50, PAL["shell_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.144))) * (1.0 - in_open), PAL["shell_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * (1.0 - in_open), PAL["shell_ink"])
        # Subtle clean anime navel shadow tick on bare midriff
        d_navel = np.sqrt(((u - 0.50) / 0.006) ** 2 + ((v - 0.105) / 0.014) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.5, 1.1, d_navel)) * in_midriff * 0.48, skin_shd)
    else:
        # ---- MAN: Asymmetric Color-Block Tech Windbreaker (White Right / Dark-Navy Left / Black Graphic Tee) ----
        # Right half (u in [0.00..0.50], char-R): crisp off-white tech nylon!
        # Left half  (u in [0.50..1.00], char-L): deep tech navy-slate!
        is_left_shell = smoothstep(0.498, 0.502, u) * (1.0 - smoothstep(0.996, 0.999, u))
        # Keep back center crisp color-blocked split (white right back / dark navy left back!)
        blend_rgb(sub, is_left_shell, PAL["navy_mid"])

        # Broad crisp tech-nylon form shading on BOTH white & navy halves
        upper_sheen = smoothstep(0.32, 0.90, v)
        blend_rgb(sub, upper_sheen * (1.0 - is_left_shell) * 0.65, PAL["shell_lit"])
        blend_rgb(sub, upper_sheen * is_left_shell * 0.55, PAL["navy_lit"])
        side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.11, side_dist)) * (1.0 - is_left_shell) * 0.45, PAL["shell_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.11, side_dist)) * is_left_shell * 0.50, PAL["navy_shd"])

        # Back center color-block seam + vibrant sky-blue vertical spine accent + subtle gold tech badge!
        back_u = np.minimum(u, 1.0 - u)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.018, back_u)) * smoothstep(0.14, 0.86, v), PAL["sky_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(back_u - 0.018))) * smoothstep(0.14, 0.86, v), PAL["shell_ink"])
        # Back horizontal tech yoke seam
        paint_seam_line(sub, u, v, (0.00, 0.68), (0.14, 0.66), (0.26, 0.70),
                        width=0.0032, ink_rgb=PAL["shell_ink"], ink_strength=0.80)
        paint_seam_line(sub, u, v, (1.00, 0.68), (0.86, 0.66), (0.74, 0.70),
                        width=0.0032, ink_rgb=PAL["navy_ink"], ink_strength=0.85)

        # Right side (white half) signature slanted zip pocket + lower diamond quilt panel!
        paint_seam_line(sub, u, v, (0.375, 0.44), (0.352, 0.30), (0.332, 0.16),
                        width=0.0038, ink_rgb=PAL["shell_ink"], ink_strength=0.85)
        paint_seam_line(sub, u, v, (0.415, 0.86), (0.395, 0.56), (0.388, 0.12),
                        width=0.0028, ink_rgb=PAL["shell_seam"], ink_strength=0.72)
        # Subtle diamond quilting on lower right flank (`u in [0.28, 0.36], v in [0.10, 0.38]`)
        in_r_quilt = smoothstep(0.27, 0.285, u) * (1.0 - smoothstep(0.355, 0.370, u)) * smoothstep(0.08, 0.10, v) * (1.0 - smoothstep(0.36, 0.39, v))
        q_grid = np.minimum(
            np.abs(((u * 28.0 + v * 18.0) % 1.0) - 0.5),
            np.abs(((u * 28.0 - v * 18.0) % 1.0) - 0.5),
        )
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, q_grid)) * in_r_quilt * 0.45, PAL["shell_seam"])

        # Left side (dark navy half) signature diagonal sky-blue inner lapel + diamond grid + white tech stripe!
        d_lapel = _sd_polygon(u, v, [(0.562, 0.95), (0.618, 0.95), (0.585, 0.52), (0.558, 0.52)])
        blend_rgb(sub, 1.0 - smoothstep(-0.004, 0.005, d_lapel), PAL["sky_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.007, np.abs(d_lapel))) * 0.85, PAL["navy_ink"])
        # Left flank dark diamond grid + crisp tech seam
        in_l_quilt = smoothstep(0.62, 0.635, u) * (1.0 - smoothstep(0.71, 0.725, u)) * smoothstep(0.18, 0.20, v) * (1.0 - smoothstep(0.60, 0.63, v))
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, q_grid)) * in_l_quilt * 0.55, PAL["navy_ink"])
        paint_seam_line(sub, u, v, (0.615, 0.86), (0.635, 0.52), (0.655, 0.14),
                        width=0.0032, ink_rgb=PAL["navy_ink"], ink_strength=0.85)

        # Center open front (`|u - 0.50| < 0.072`): matte dark charcoal graphic inner tee + white/gold diamond emblem!
        du_f = np.abs(u - 0.50)
        open_w = 0.070 + 0.006 * smoothstep(0.25, 0.75, v)
        in_open = 1.0 - smoothstep(open_w - 0.005, open_w + 0.004, du_f)
        blend_rgb(sub, in_open, PAL["tee_mid"])
        tee_hi = in_open * smoothstep(0.30, 0.78, v) * (1.0 - smoothstep(0.012, 0.065, du_f))
        blend_rgb(sub, tee_hi * 0.50, PAL["tee_lit"])
        # White/gold diamond chest emblem redacted to clean base charcoal inner tee!
        # Subtle tee hem shadow at bottom of front opening
        blend_rgb(sub, in_open * (1.0 - smoothstep(0.06, 0.15, v)) * 0.55, PAL["tee_shd"])

        # Crisp front placket ink borders flanking open tee
        placket_ink = 1.0 - smoothstep(0.003, 0.007, np.abs(du_f - open_w))
        blend_rgb(sub, placket_ink, PAL["navy_ink"])

        # Lower jacket hem edge outside front opening
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * (1.0 - in_open), PAL["navy_ink"])

    # AUTHENTIC HOYOVERSE CEL FOLDS ON WINDBREAKER TORSO (matte crisp tech nylon tension creases!)
    paint_cel_fold(sub, u, v, (0.285, 0.68), (0.335, 0.60), (0.388, 0.51),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.62,
                   ink_rgb=PAL["shell_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10))
    paint_cel_fold(sub, u, v, (0.715, 0.68), (0.665, 0.60), (0.612, 0.51),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.62,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.10, 1.10, 1.13))
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.165, 0.52), (0.110, 0.39),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.58,
                   ink_rgb=PAL["shell_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10))
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.835, 0.52), (0.890, 0.39),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.58,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.10, 1.10, 1.13))
    if not is_male:
        # Apply waist-hem gathering pleats ONLY to the outer white jacket (never across bare midriff!)
        sub_copy = sub.copy()
        paint_gathered_drape_zone(
            sub_copy, u, v, v_cuff=0.145, v_top=0.30, num_pleats=8, phase_offset=0.3,
            shadow_strength=0.32, highlight_strength=0.22, ink_rgb=PAL["shell_ink"],
            shadow_tint=(0.78, 0.80, 0.86), highlight_tint=(1.07, 1.07, 1.09), ink_strength=0.36,
        )
        m_shell_only = (1.0 - in_open)[..., None]
        sub[..., :3] = sub[..., :3] * (1.0 - m_shell_only) + sub_copy[..., :3] * m_shell_only
    # Crisp matte technical nylon micro-weave (ripstop feel — masked off bare midriff skin!)
    sub_w = sub.copy()
    apply_soft_fabric_weave(sub_w, u, v, strength=0.013, weave_freq_u=220.0, weave_freq_v=220.0, fleece_mottle=0.008, seed=13)
    if not is_male:
        m_fabric = (1.0 - in_midriff)[..., None]
        sub[..., :3] = sub[..., :3] * (1.0 - m_fabric) + sub_w[..., :3] * m_fabric
    else:
        sub[..., :3] = sub_w[..., :3]

    # =========================================================================
    # ZONE 2: 3D Front Plackets / Lapel Strips / Buckle Tabs (`ZONE_TRIM_FRONT`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TRIM_FRONT)
    if not is_male:
        sub[..., :3] = PAL["shell_lit"]
        sub[..., 3] = 1.0
        # Outer white lapel edge transitioning into sky-blue inner zip trim along u > 0.72
        blend_rgb(sub, smoothstep(0.66, 0.74, u), PAL["sky_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.abs(u - 0.70))) * 0.85, PAL["shell_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.07, u)) * 0.78, PAL["shell_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.07, 1.0 - u)) * 0.78, PAL["sky_ink"])
    else:
        # Left half u in [0, 0.5]: crisp white right-placket with dark zip border & grey buckle tabs
        # Right half u in [0.5, 1.0]: dark navy + vibrant sky-blue left lapel placket
        sub[..., :3] = PAL["shell_lit"]
        sub[..., 3] = 1.0
        is_r = smoothstep(0.49, 0.51, u)
        blend_rgb(sub, is_r, PAL["navy_mid"])
        blend_rgb(sub, is_r * smoothstep(0.68, 0.74, u), PAL["sky_mid"])
        # Horizontal grey tech buckle fasteners on white placket (`u < 0.48`)
        for vb in (0.42, 0.66):
            d_bk = np.abs(v - vb)
            blend_rgb(sub, (1.0 - smoothstep(0.045, 0.060, d_bk)) * (1.0 - is_r), PAL["shell_shd"])
            blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(d_bk - 0.052))) * (1.0 - is_r), PAL["shell_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.04, np.abs(u - 0.50))) * 0.85, PAL["navy_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=90.0, fleece_mottle=0.008, seed=21)

    # =========================================================================
    # ZONE 3: Open-Front Double-Walled High Flared Wing / Stand Windbreaker Collar (`ZONE_COLLAR`)
    #   v in [0.00, 0.50]: Outer crisp white wall (+gold shoulder tips / black triangle / navy left-side)
    #   v in [0.50, 1.00]: Clean vibrant sky-blue interior lining (with subtle geometric light-blue pattern!)
    #   u = 0.0 -> Left front lapel tip -> u = 0.5 -> Back center -> u = 1.0 -> Right front lapel tip
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["shell_lit"]
    sub[..., 3] = 1.0
    in_outer_c = 1.0 - smoothstep(0.49, 0.51, v)
    v_out = np.clip(v / 0.50, 0.0, 1.0)
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.36, v_out)) * in_outer_c * 0.45, PAL["shell_shd"])
    # Crisp sky-blue outer top-edge piping (`v_out > 0.88`)
    blend_rgb(sub, smoothstep(0.87, 0.90, v_out) * in_outer_c, PAL["sky_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v_out - 0.88))) * in_outer_c * 0.75, PAL["shell_ink"])

    if not is_male:
        # Manekina: amber-gold shoulder wing-tip trim near both outer collar corners (`u ~ 0.14` & `0.86`)
        for u_tip in (0.14, 0.86):
            d_gt = _sd_polygon(u, v_out, [(u_tip - 0.065, 0.62), (u_tip + 0.065, 0.62), (u_tip + 0.050, 0.88), (u_tip - 0.050, 0.88)])
            blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.008, d_gt)) * in_outer_c, PAL["gold_lit"])
            blend_rgb(sub, (1.0 - smoothstep(0.004, 0.014, np.abs(d_gt))) * in_outer_c * 0.75, PAL["gold_ink"])
    else:
        # Manekin: crisp white right/back collar + deep navy left half (`u < 0.48`) (collar triangle badge redacted!)
        l_col = (1.0 - smoothstep(0.47, 0.49, u)) * in_outer_c
        blend_rgb(sub, l_col, PAL["navy_mid"])
        # Amber-gold shoulder trim on left collar tip (`u ~ 0.14, v_out ~ 0.58`)
        d_gb = _sd_polygon(u, v_out, [(0.08, 0.42), (0.20, 0.42), (0.18, 0.76), (0.10, 0.76)])
        blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.008, d_gb)) * in_outer_c, PAL["gold_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.014, np.abs(d_gb))) * in_outer_c * 0.75, PAL["gold_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.011, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.007, seed=31)
    # Clean single-color vibrant sky-blue interior wall (`v >= 0.50`) — ZERO Z-fighting!
    in_inner_c = smoothstep(0.49, 0.51, v)
    blend_rgb(sub, in_inner_c, PAL["sky_mid"])
    # Subtle soft tonal sky-blue diamond sheen on the collar interior (matching Sleek Sprint ref!)
    q_col = np.minimum(np.abs(((u * 16.0 + v * 10.0) % 1.0) - 0.5), np.abs(((u * 16.0 - v * 10.0) % 1.0) - 0.5))
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, q_col)) * in_inner_c * 0.25, PAL["sky_lit"])

    # =========================================================================
    # ZONE 4: Compact Inner High-Neck Tech Choker Collar Bib (`ZONE_INNER_BIB`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_BIB)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0
    # Subtle vertical tech ribbing on dark navy mock-neck collar
    c_rib = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.20, 0.90, c_rib) * 0.22, PAL["navy_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, c_rib) * 0.35, PAL["navy_shd"])
    # Amber-gold upper collar trim piping (`v in [0.84, 0.93]`)
    blend_rgb(sub, smoothstep(0.83, 0.86, v) * (1.0 - smoothstep(0.92, 0.95, v)), PAL["gold_lit"])
    # Iconic vertical magenta front choker strap (`u ~ 0.50`) + gold chevron clasp at bottom!
    d_strap = np.abs(u - 0.50)
    strap_m = (1.0 - smoothstep(0.042, 0.056, d_strap)) * smoothstep(0.32, 0.36, v) * (1.0 - smoothstep(0.86, 0.90, v))
    blend_rgb(sub, strap_m, PAL["pink_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(d_strap - 0.048))) * strap_m * 0.70, PAL["pink_ink"])
    # Gold chevron clasp right below magenta strap
    d_clasp = _sd_polygon(u, v, [(0.42, 0.34), (0.58, 0.34), (0.50, 0.16)])
    blend_rgb(sub, 1.0 - smoothstep(-0.008, 0.012, d_clasp), PAL["gold_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(d_clasp))) * 0.80, PAL["gold_ink"])

    # =========================================================================
    # ZONE 5: Matched Bare Anime Skin (`ZONE_NECK_SKIN`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.70, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_shd)

    # =========================================================================
    # ZONE 6: Hardware / Belt Buckle / Magenta Arm Tabs / Amber Straps (`ZONE_ACCENT`)
    # Sub-bands by v:
    #   v in [0.00, 0.33]: Gold hardware & diamond buckle
    #   v in [0.33, 0.66]: Vibrant magenta sleeve loop straps
    #   v in [0.66, 1.00]: Crisp white sleeve utility pocket with amber-gold top trim
    # =========================================================================
    sub, u, v = zone_slice(ZONE_ACCENT)
    sub[..., :3] = PAL["gold_mid"]
    sub[..., 3] = 1.0
    # Lower third: gold buckle with bright beveled center & dark edge ink
    in_gold = 1.0 - smoothstep(0.32, 0.34, v)
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * in_gold * 0.70, PAL["gold_lit"])
    d_gdia = _sd_diamond(u, v, 0.50, 0.165, 0.24, 0.11)
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.14, np.abs(d_gdia))) * in_gold, PAL["gold_ink"])
    # Middle third: vibrant magenta tech strap loop with white/pink tip chevron
    in_pink = smoothstep(0.32, 0.34, v) * (1.0 - smoothstep(0.65, 0.67, v))
    blend_rgb(sub, in_pink, PAL["pink_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.34, np.abs(u - 0.50))) * in_pink * 0.55, PAL["pink_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.08, np.minimum(u, 1.0 - u))) * in_pink * 0.75, PAL["pink_ink"])
    # Top third: crisp white sleeve utility pocket with amber-gold header bar & seam border
    in_wpk = smoothstep(0.65, 0.67, v)
    blend_rgb(sub, in_wpk, PAL["shell_lit"])
    blend_rgb(sub, smoothstep(0.86, 0.89, v) * in_wpk, PAL["gold_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.minimum(u, 1.0 - u))) * in_wpk * 0.72, PAL["shell_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.03, np.abs(v - 0.87))) * in_wpk * 0.75, PAL["shell_ink"])

    # =========================================================================
    # ZONE 7: Asymmetric Welded Sleeves (`ZONE_SLEEVE`)
    #   Left half  u_zone in [0.00, 0.50] -> Right Sleeve (char-R)
    #   Right half u_zone in [0.50, 1.00] -> Left Sleeve  (char-L)
    #   Within each sleeve half, local su = 0.50 is OUTER LATERAL ARM, v=0 wrist -> v=1 shoulder!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["shell_mid"]
    sub[..., 3] = 1.0

    is_left_slv = smoothstep(0.498, 0.502, u)
    # Local circumferential coordinate su in [0, 1] inside each sleeve half
    su = np.where(u < 0.50, u * 2.0, (u - 0.50) * 2.0)
    du_out = np.abs(su - 0.50)

    if not is_male:
        # ---- WOMAN: Crisp off-white blouson sleeves with subtle grey elbow chevron, gold shoulder tab,
        #             white cuff strap & snug dark-navy ribbed wrist cuff! ----
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.36, du_out)) * smoothstep(0.22, 0.86, v) * 0.60, PAL["shell_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.25, np.minimum(su, 1.0 - su))) * 0.48, PAL["shell_shd"])

        # Forearm diamond chevron patch & upper-arm utility pocket graphic redacted to clean base off-white sleeves!

        # White buckled outer cuff band (`v in [0.13, 0.21]`)
        in_wband = smoothstep(0.125, 0.135, v) * (1.0 - smoothstep(0.205, 0.215, v))
        blend_rgb(sub, in_wband, PAL["shell_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.210))) * 0.82, PAL["shell_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.130))) * 0.88, PAL["shell_ink"])
        # Snug dark-navy ribbed inner wrist cuff (`v in [0.00, 0.130]`)
        in_cuff = 1.0 - smoothstep(0.126, 0.134, v)
        blend_rgb(sub, in_cuff, PAL["navy_mid"])
        c_wave = np.cos(su * 16.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, c_wave) * in_cuff * 0.35, PAL["navy_lit"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, c_wave) * in_cuff * 0.55, PAL["navy_ink"])
    else:
        # ---- MAN: Authentic Asymmetric Color-Block Sleeves! ----
        # RIGHT SLEEVE (`is_left_slv < 0.5`): Crisp white upper sleeve (`v >= 0.48`) over deep navy
        #   blouson forearm (`v < 0.48`) with a crisp white wrist tab strap + dark cuff!
        r_mask = 1.0 - is_left_slv
        r_upper = r_mask * smoothstep(0.47, 0.49, v)
        r_lower = r_mask * (1.0 - smoothstep(0.47, 0.49, v))
        blend_rgb(sub, r_upper, PAL["shell_mid"])
        blend_rgb(sub, r_upper * (1.0 - smoothstep(0.08, 0.34, du_out)) * 0.65, PAL["shell_lit"])
        # Gold shoulder accent bar on right upper arm
        r_gtab = r_upper * (1.0 - smoothstep(0.08, 0.10, du_out)) * smoothstep(0.76, 0.78, v) * (1.0 - smoothstep(0.83, 0.85, v))
        blend_rgb(sub, r_gtab, PAL["gold_lit"])
        blend_rgb(sub, r_lower, PAL["navy_mid"])
        blend_rgb(sub, r_lower * (1.0 - smoothstep(0.08, 0.34, du_out)) * 0.52, PAL["navy_lit"])
        # Rolled white sleeve-hem cuff border at elbow (`v ~ 0.48`)
        blend_rgb(sub, r_mask * (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.48))) * 0.88, PAL["navy_ink"])
        # Crisp white velcro strap on lower right wrist cuff (`v in [0.16, 0.25]`)
        r_strap = r_mask * (1.0 - smoothstep(0.14, 0.16, du_out)) * smoothstep(0.155, 0.17, v) * (1.0 - smoothstep(0.24, 0.255, v))
        blend_rgb(sub, r_strap, PAL["shell_lit"])
        blend_rgb(sub, r_mask * (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.16))) * 0.75, PAL["navy_ink"])

        # LEFT SLEEVE (`is_left_slv >= 0.5`): Deep tech-navy full sleeve with bold white chevron graphic
        #   on upper shoulder/bicep, subtle charcoal diamond forearm panel & amber-gold wrist tab!
        l_mask = is_left_slv
        blend_rgb(sub, l_mask, PAL["navy_mid"])
        blend_rgb(sub, l_mask * (1.0 - smoothstep(0.08, 0.34, du_out)) * 0.55, PAL["navy_lit"])
        blend_rgb(sub, l_mask * (1.0 - smoothstep(0.05, 0.25, np.minimum(su, 1.0 - su))) * 0.55, PAL["navy_shd"])
        # Left upper-arm white chevron graphic redacted to clean base tech-navy sleeve!
        # Amber-gold forearm cuff patch on left wrist (`v in [0.16, 0.28]`)
        l_gpatch = l_mask * (1.0 - smoothstep(0.11, 0.13, du_out)) * smoothstep(0.16, 0.18, v) * (1.0 - smoothstep(0.26, 0.28, v))
        blend_rgb(sub, l_gpatch, PAL["gold_lit"])
        # Snug dark ribbed wrist cuff (`v in [0.00, 0.135]`) on both sleeves
        in_cuff = 1.0 - smoothstep(0.130, 0.140, v)
        blend_rgb(sub, in_cuff, PAL["navy_shd"])
        c_wave = np.cos(su * 16.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, c_wave) * in_cuff * 0.32, PAL["navy_mid"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, c_wave) * in_cuff * 0.60, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.135))) * 0.85, PAL["navy_ink"])

    # Sleeve cel folds (elbow V-folds + gathered wrist folds applied over BOTH sleeve halves!)
    for u_off in (0.0, 0.50):
        paint_cel_fold(sub, u, v, (u_off + 0.05, 0.57), (u_off + 0.13, 0.54), (u_off + 0.20, 0.49),
                       shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.58,
                       ink_rgb=PAL["navy_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10))
        paint_cel_fold(sub, u, v, (u_off + 0.45, 0.57), (u_off + 0.37, 0.54), (u_off + 0.30, 0.49),
                       shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                       shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.26, ink_strength=0.58,
                       ink_rgb=PAL["navy_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10))
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.140, v_top=0.32, num_pleats=12, phase_offset=0.25,
        shadow_strength=0.44, highlight_strength=0.28, ink_rgb=PAL["navy_ink"],
        shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.08, 1.08, 1.10), ink_strength=0.46,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=200.0, weave_freq_v=140.0, fleece_mottle=0.009, seed=41)

    # =========================================================================
    # ZONE 8: Woman Asymmetric Navy Wrap Skirt / Man Split Tech Coat-Tails (`ZONE_SKIRT`)
    # u=0.0 -> right slit/back edge, u=0.5 -> main wrap front/back, u=1.0 -> left slit edge
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    if not is_male:
        # Manekina asymmetric navy tech wrap skirt:
        # Rich navy-slate sheen + bold vibrant sky-blue piped diagonal slit edge (near u=0.92..1.00)
        # + dark obsidian mesh/diamond flank panel + amber-gold lower buckle accents & inner hem trim!
        blend_rgb(sub, smoothstep(0.25, 0.88, v) * (1.0 - smoothstep(0.15, 0.45, np.abs(u - 0.50))) * 0.55, PAL["navy_lit"])
        # Dark obsidian quilted flank strip (`u in [0.06, 0.24]`) with gold snaps & diamond grid
        in_flank = smoothstep(0.04, 0.06, u) * (1.0 - smoothstep(0.22, 0.24, u))
        blend_rgb(sub, in_flank, PAL["navy_shd"])
        q_sk = np.minimum(np.abs(((u * 30.0 + v * 14.0) % 1.0) - 0.5), np.abs(((u * 30.0 - v * 14.0) % 1.0) - 0.5))
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, q_sk)) * in_flank * 0.65, PAL["navy_ink"])
        # Gold snap buttons along upper side flap
        for vsnap in (0.64, 0.80):
            d_sn = np.sqrt(((u - 0.14) / 0.018) ** 2 + ((v - vsnap) / 0.042) ** 2)
            blend_rgb(sub, 1.0 - smoothstep(0.8, 1.1, d_sn), PAL["gold_lit"])

        # Razor-crisp vibrant sky-blue piped front slit border along right side of UV (`u in [0.935, 0.992]`)!
        slit_blue = smoothstep(0.932, 0.942, u) * (1.0 - smoothstep(0.985, 0.994, u))
        blend_rgb(sub, slit_blue, PAL["sky_mid"])
        blend_rgb(sub, slit_blue * smoothstep(0.955, 0.972, u) * 0.65, PAL["sky_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(u - 0.936))) * 0.90, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(u - 0.990))) * 0.90, PAL["sky_ink"])
        # High-waisted dark tech belt band along top edge of skirt (`v > 0.90`)
        blend_rgb(sub, smoothstep(0.89, 0.91, v), PAL["navy_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.90))) * 0.88, PAL["navy_ink"])

        # Bottom amber-gold clasp/hem detail & crisp lower tech-trim border
        blend_rgb(sub, (1.0 - smoothstep(0.035, 0.055, v)) * (1.0 - slit_blue), PAL["gold_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.05))) * 0.88, PAL["navy_ink"])
        # Lower skirt gold square emblem redacted to clean base navy skirt!

        # Flowing vertical cel skirt drape folds!
        for fu in (0.34, 0.52, 0.68):
            paint_cel_fold(sub, u, v, (fu, 0.90), (fu + 0.025, 0.50), (fu + 0.04, 0.08),
                           shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                           shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.35, ink_strength=0.60,
                           ink_rgb=PAL["navy_ink"], shadow_tint=(0.66, 0.68, 0.76), highlight_tint=(1.18, 1.18, 1.22))
    else:
        # Manekin split asymmetric mid-thigh tech coat-tails!
        # Left half u in [0, 0.5] = Right tail (white upper -> dark obsidian diamond lower + sky-blue front strip!)
        # Right half u in [0.5, 1.0] = Left tail (deep tech-navy + charcoal diamond grid + sky-blue front strip!)
        is_lt = smoothstep(0.495, 0.505, u)
        lu = np.where(u < 0.50, u * 2.0, (u - 0.50) * 2.0)
        # Right tail: white upper wedge transitioning crisply into dark tech obsidian lower panel!
        r_white = (1.0 - is_lt) * smoothstep(0.506, 0.514, v + 0.22 * (lu - 0.5))
        blend_rgb(sub, r_white, PAL["shell_mid"])
        blend_rgb(sub, r_white * smoothstep(0.60, 0.95, v) * 0.55, PAL["shell_lit"])
        # Diamond tech mesh pattern on dark lower panels of both tails
        in_dark_tail = 1.0 - r_white
        q_ct = np.minimum(np.abs(((lu * 16.0 + v * 12.0) % 1.0) - 0.5), np.abs(((lu * 16.0 - v * 12.0) % 1.0) - 0.5))
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, q_ct)) * in_dark_tail * (1.0 - smoothstep(0.56, 0.64, v)) * 0.55, PAL["navy_ink"])
        # Vibrant sky-blue vertical accent bar along the front edge of each coat-tail (`lu in [0.04, 0.16]`)
        ct_sky = smoothstep(0.03, 0.05, lu) * (1.0 - smoothstep(0.15, 0.17, lu)) * smoothstep(0.08, 0.94, v)
        blend_rgb(sub, ct_sky, PAL["sky_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(lu - 0.16))) * 0.85, PAL["navy_ink"])
        # Bottom hem accent diamond redacted to clean coat-tail hem!
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, v)) * 0.88, PAL["navy_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=180.0, weave_freq_v=90.0, fleece_mottle=0.012, seed=51)

    # =========================================================================
    # ZONE 9: Pelvis (`ZONE_PELVIS`) & ZONE 10: Legs (`ZONE_BOTTOM`)
    #   Woman: Dark-navy high-waisted athletic under-shorts with subtle gold hem band
    #   Man:   Cool charcoal-slate tech cargo joggers with dark side seams & navy ankle cuff!
    # =========================================================================
    STRIPE_SIDE_HW = 0.052  # Exact shared half-width across ZONE_PELVIS & ZONE_BOTTOM!
    base_mid = PAL["navy_mid"] if not is_male else PAL["slate_mid"]
    base_hi = PAL["navy_lit"] if not is_male else PAL["slate_lit"]
    base_shd = PAL["navy_shd"] if not is_male else PAL["slate_shd"]
    base_ink = PAL["navy_ink"] if not is_male else PAL["slate_ink"]

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = base_mid
    sub[..., 3] = 1.0
    hip_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37))) + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.55, base_hi)
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, base_hi)
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, base_shd)

    # Front fly seam & natural crotch Y-tension creases
    paint_seam_line(sub, u, v, (0.50, 0.90), (0.50, 0.50), (0.50, 0.12), width=0.0030, ink_rgb=base_ink, ink_strength=0.76)
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=base_ink, shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.16, 1.16, 1.20))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=base_ink, shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.16, 1.16, 1.20))
    # Continuous dark tech side-panel strip matching leg outer seam 1-to-1!
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        blend_rgb(sub, 1.0 - smoothstep(STRIPE_SIDE_HW, STRIPE_SIDE_HW + 0.008, du_h), PAL["navy_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(du_h - STRIPE_SIDE_HW))) * 0.80, base_ink)
    if not is_male:
        # Dark-navy tech belt band at top of woman's high-waisted bottoms
        blend_rgb(sub, smoothstep(0.76, 0.80, v), PAL["navy_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.78))) * 0.85, PAL["navy_ink"])
    else:
        # Slanted tech cargo pocket seams on upper male hips
        paint_seam_line(sub, u, v, (0.390, 0.88), (0.374, 0.62), (0.362, 0.34), width=0.0030, ink_rgb=base_ink, ink_strength=0.72)
        paint_seam_line(sub, u, v, (0.610, 0.88), (0.626, 0.62), (0.638, 0.34), width=0.0030, ink_rgb=base_ink, ink_strength=0.72)
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=170.0, weave_freq_v=80.0, fleece_mottle=0.014, seed=55)

    # ZONE 10: Legs (`ZONE_BOTTOM`)
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = base_mid
    sub[..., 3] = 1.0
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.60, base_shd)
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34), base_hi)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.minimum(u, 1.0 - u))) * 0.70, base_ink)

    du_side = np.abs(u - 0.50)
    if not is_male:
        # Manekina dark-navy athletic under-shorts with signature gold diagonal thigh hem trim!
        blend_rgb(sub, 1.0 - smoothstep(STRIPE_SIDE_HW, STRIPE_SIDE_HW + 0.008, du_side), PAL["navy_shd"])
        # Warm champagne/gold banded hem trim along lower shorts edge (`v in [0.03, 0.14]`)
        gold_hem = smoothstep(0.025, 0.040, v) * (1.0 - smoothstep(0.135, 0.155, v))
        blend_rgb(sub, gold_hem, PAL["gold_mid"])
        blend_rgb(sub, gold_hem * (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.74))) * 0.55, PAL["gold_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.145))) * 0.85, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, v)) * 0.88, PAL["navy_ink"])
        paint_cel_fold(sub, u, v, (0.86, 0.82), (0.78, 0.52), (0.73, 0.18),
                       shadow_width=0.044, highlight_width=0.032, ink_width=0.0030,
                       shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.34, ink_strength=0.48,
                       ink_rgb=base_ink, shadow_tint=(0.68, 0.70, 0.76), highlight_tint=(1.15, 1.15, 1.19))
    else:
        # Manekin charcoal-slate tech cargo joggers!
        in_leg_body = smoothstep(0.082, 0.092, v)
        # Continuous dark-navy outer side seam strip (exact same STRIPE_SIDE_HW as ZONE_PELVIS!)
        side_strip = (1.0 - smoothstep(STRIPE_SIDE_HW, STRIPE_SIDE_HW + 0.008, du_side)) * in_leg_body
        blend_rgb(sub, side_strip, PAL["navy_shd"])
        # Crisp white/silver vertical tech seam piping along outer cargo track
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(du_side - STRIPE_SIDE_HW))) * in_leg_body * 0.78, PAL["shell_shd"])
        # Articulated tech knee panel dart seam (`v ~ 0.48`)
        paint_seam_line(sub, u, v, (0.58, 0.52), (0.74, 0.50), (0.90, 0.52), width=0.0028, ink_rgb=base_ink, ink_strength=0.68)
        paint_seam_line(sub, u, v, (0.58, 0.42), (0.74, 0.44), (0.90, 0.42), width=0.0028, ink_rgb=base_ink, ink_strength=0.62)

        # Soft natural tech-nylon knee & lower-shin pooling cel folds!
        paint_cel_fold(sub, u, v, (0.94, 0.86), (0.82, 0.79), (0.68, 0.72),
                       shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=base_ink, shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.14, 1.14, 1.18))
        paint_cel_fold(sub, u, v, (0.92, 0.52), (0.79, 0.49), (0.65, 0.46),
                       shadow_width=0.034, highlight_width=0.028, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
                       ink_rgb=base_ink, shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.14, 1.14, 1.18))
        paint_cel_fold(sub, u, v, (0.08, 0.50), (0.25, 0.47), (0.43, 0.49),
                       shadow_width=0.040, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.50,
                       ink_rgb=base_ink, shadow_tint=(0.68, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.18))
        paint_cel_fold(sub, u, v, (0.10, 0.24), (0.50, 0.21), (0.90, 0.25),
                       shadow_width=0.042, highlight_width=0.034, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.54,
                       ink_rgb=base_ink, shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.14, 1.14, 1.18))
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.088, v_top=0.24, num_pleats=8, phase_offset=0.2,
            shadow_strength=0.42, highlight_strength=0.30, ink_rgb=base_ink,
            shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.14, 1.14, 1.18), ink_strength=0.46,
        )
        # Sleek dark-navy ribbed tech jogger ankle cuff (`v in [0.00, 0.088]`)!
        ank_cuff = 1.0 - smoothstep(0.084, 0.092, v)
        blend_rgb(sub, ank_cuff, PAL["navy_mid"])
        ak_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, ak_wave) * ank_cuff * 0.35, PAL["navy_lit"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, ak_wave) * ank_cuff * 0.62, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.088))) * 0.90, PAL["navy_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=180.0, weave_freq_v=200.0, fleece_mottle=0.016, seed=61)

    # =========================================================================
    # ZONE 11: Cool-Grey Thigh-High Tech Socks + Crisp Buckled Garter Straps (`ZONE_SOCK`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    # Smooth cylindrical leg sheen on cool-grey thigh-high stockings
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.28, np.abs(u - 0.50))) * 0.55, PAL["sock_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.45, PAL["sock_shd"])
    # Subtle dark top elastic band (`v > 0.96`)
    blend_rgb(sub, smoothstep(0.955, 0.970, v), PAL["navy_mid"])
    # Two crisp narrow dark-navy + amber-gold horizontal tech garter straps on upper thigh (`v ~ 0.64, 0.76`)
    # (Scaled cleanly for tall sock cylinder aspect ratio so bands stay sharp and proportionate!)
    for vs in (0.64, 0.76):
        st_m = smoothstep(vs - 0.022, vs - 0.015, v) * (1.0 - smoothstep(vs + 0.015, vs + 0.022, v))
        blend_rgb(sub, st_m, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(np.abs(v - vs) - 0.020))) * 0.80, PAL["navy_ink"])
        # Crisp gold buckle clasp strictly on outer lateral side (`u ~ 0.25 & 0.75`)
        for ug in (0.25, 0.75):
            g_m = st_m * (1.0 - smoothstep(0.036, 0.048, np.abs(u - ug)))
            blend_rgb(sub, g_m, PAL["gold_lit"])
    # Compact amber-gold square badge right below lower strap (`v in [0.50, 0.555]`)
    for ug in (0.25, 0.75):
        d_sq = _sd_polygon(u, v, [(ug - 0.042, 0.505), (ug + 0.042, 0.505), (ug + 0.042, 0.555), (ug - 0.042, 0.555)])
        blend_rgb(sub, 1.0 - smoothstep(-0.005, 0.008, d_sq), PAL["gold_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(d_sq))) * 0.80, PAL["gold_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.008, seed=71)

    # =========================================================================
    # ZONE 12: Chunky White / Navy / Amber-Gold High-Top Tech Sneakers (`ZONE_SHOE`)
    # u=0.50 FRONT TOE/TONGUE, u=0/1 HEEL, v=0.0 SOLE -> v=1.0 HIGH-TOP COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_white"]
    sub[..., 3] = 1.0

    # Chunky dark-navy lugged tech outsole (`v < 0.22`) + white sculpted midsole stripe (`v in [0.16, 0.25]`)
    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.22, v), PAL["shoe_sole"])
    blend_rgb(sub, smoothstep(0.14, 0.16, v) * (1.0 - smoothstep(0.23, 0.25, v)), PAL["shoe_grey"])
    blend_rgb(sub, 1.0 - smoothstep(0.08, 0.10, v), PAL["navy_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.24)), PAL["navy_ink"])

    # Sculpted grey toe-cap mudguard & dark navy heel counter
    mud_toe = (1.0 - smoothstep(0.17, 0.21, np.abs(u - 0.50))) * smoothstep(0.24, 0.26, v) * (1.0 - smoothstep(0.46, 0.50, v))
    blend_rgb(sub, mud_toe, PAL["shoe_grey"])
    heel_c = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.24, 0.26, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, heel_c, PAL["navy_mid"])
    # Subtle sky-blue heel tech pip
    heel_sky = (1.0 - smoothstep(0.07, 0.10, np.minimum(u, 1.0 - u))) * smoothstep(0.56, 0.60, v) * (1.0 - smoothstep(0.68, 0.72, v))
    blend_rgb(sub, heel_sky, PAL["sky_mid"])

    # Prominent iconic AMBER-GOLD midfoot tech strap across upper vamp (`v in [0.45, 0.59]`)!
    gold_strap = smoothstep(0.45, 0.47, v) * (1.0 - smoothstep(0.57, 0.59, v)) * (1.0 - smoothstep(0.28, 0.32, np.abs(u - 0.50)))
    blend_rgb(sub, gold_strap, PAL["gold_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.46))) * (1.0 - smoothstep(0.28, 0.32, np.abs(u - 0.50))), PAL["gold_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.58))) * (1.0 - smoothstep(0.28, 0.32, np.abs(u - 0.50))), PAL["gold_ink"])

    # High-top dark navy ankle collar (`v > 0.74`) + dark tongue with orange/gold X-lacing!
    collar_m = smoothstep(0.73, 0.77, v)
    blend_rgb(sub, collar_m, PAL["navy_mid"])
    # White collar rim piping on upper shoe edge
    blend_rgb(sub, smoothstep(0.91, 0.94, v), PAL["shoe_white"])
    tongue = (1.0 - smoothstep(0.10, 0.125, np.abs(u - 0.50))) * smoothstep(0.58, 0.61, v) * (1.0 - smoothstep(0.92, 0.95, v))
    blend_rgb(sub, tongue, PAL["navy_shd"])
    # Crisp amber-orange X-lacing across high-top tongue!
    for va, vb in ((0.62, 0.72), (0.72, 0.82), (0.80, 0.89)):
        dl1 = _sd_segment(u, v, 0.42, va, 0.58, vb)
        dl2 = _sd_segment(u, v, 0.58, va, 0.42, vb)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.minimum(dl1, dl2))) * tongue, PAL["shoe_orange"])

    # Verify 0 NaN/Inf pixels before saving!
    if not np.all(np.isfinite(canvas)):
        raise RuntimeError(f"Non-finite pixel detected in atlas {out_path.name}!")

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


def build_solid_panel_mesh(
    name: str,
    outer_rings: list[list[Vector]],
    inner_rings: list[list[Vector]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    u_range: tuple[float, float] = (0.0, 1.0),
    v_coords: list[float] | None = None,
    outer_taper: float = 0.0,
    inner_taper: float = 1.0,
) -> bpy.types.Object:
    """Build a closed double-walled 3D panel (outer wall + inner wall + stitched perimeter edges)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(outer_rings)
    nu = len(outer_rings[0])
    if v_coords is None:
        v_coords = [iv / float(max(1, nv - 1)) for iv in range(nv)]

    o_verts = [[bm.verts.new(p) for p in ring] for ring in outer_rings]
    i_verts = [[bm.verts.new(p) for p in ring] for ring in inner_rings]

    u_a, u_b = u_range

    def u_map(iu: int) -> float:
        return u_a + (u_b - u_a) * (iu / float(max(1, nu - 1)))

    # Outer face
    for iv in range(nv - 1):
        v0, v1 = v_coords[iv], v_coords[iv + 1]
        for iu in range(nu - 1):
            u0, u1 = u_map(iu), u_map(iu + 1)
            f = bm.faces.new((o_verts[iv][iu], o_verts[iv][iu + 1], o_verts[iv + 1][iu + 1], o_verts[iv + 1][iu]))
            for loop, uv in zip(f.loops, (zone_uv(u0, v0, zone), zone_uv(u1, v0, zone), zone_uv(u1, v1, zone), zone_uv(u0, v1, zone))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - outer_taper)

    # Inner face (reversed winding, OutlineTaper=inner_taper so inner surface never Z-fights)
    for iv in range(nv - 1):
        v0, v1 = v_coords[iv], v_coords[iv + 1]
        for iu in range(nu - 1):
            u0, u1 = u_map(iu), u_map(iu + 1)
            f = bm.faces.new((i_verts[iv][iu + 1], i_verts[iv][iu], i_verts[iv + 1][iu], i_verts[iv + 1][iu + 1]))
            for loop, uv in zip(f.loops, (zone_uv(u1, v0, zone), zone_uv(u0, v0, zone), zone_uv(u0, v1, zone), zone_uv(u1, v1, zone))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - inner_taper)

    # Perimeter edge stitch (bottom, top, left, right)
    for iu in range(nu - 1):
        u0, u1 = u_map(iu), u_map(iu + 1)
        f_bot = bm.faces.new((i_verts[0][iu], i_verts[0][iu + 1], o_verts[0][iu + 1], o_verts[0][iu]))
        for loop in f_bot.loops:
            loop[uv_layer].uv = zone_uv(0.5 * (u0 + u1), v_coords[0], zone)
            loop[taper_layer].uv = (1.0, 1.0 - outer_taper)
        f_top = bm.faces.new((o_verts[-1][iu], o_verts[-1][iu + 1], i_verts[-1][iu + 1], i_verts[-1][iu]))
        for loop in f_top.loops:
            loop[uv_layer].uv = zone_uv(0.5 * (u0 + u1), v_coords[-1], zone)
            loop[taper_layer].uv = (1.0, 1.0 - inner_taper)

    for iv in range(nv - 1):
        vm = 0.5 * (v_coords[iv] + v_coords[iv + 1])
        f_l = bm.faces.new((i_verts[iv][0], o_verts[iv][0], o_verts[iv + 1][0], i_verts[iv + 1][0]))
        for loop in f_l.loops:
            loop[uv_layer].uv = zone_uv(u_a, vm, zone)
            loop[taper_layer].uv = (1.0, 1.0 - outer_taper)
        f_r = bm.faces.new((o_verts[iv][-1], i_verts[iv][-1], i_verts[iv + 1][-1], o_verts[iv + 1][-1]))
        for loop in f_r.loops:
            loop[uv_layer].uv = zone_uv(u_b, vm, zone)
            loop[taper_layer].uv = (1.0, 1.0 - outer_taper)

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
    v_range: tuple[float, float] = (0.0, 1.0),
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
            a = 2.0 * math.pi * iu / nu
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    va, vb = v_range
    v_coords = [va + (vb - va) * (i / float(max(1, n - 1))) for i in range(n)]
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, v_coords=v_coords, cap_bottom=True, cap_top=True,
    )


# -----------------------------------------------------------------------------
# Main Garment Assembly for Sleek Sprint (Female & Male)
# -----------------------------------------------------------------------------

def build_sleek_sprint_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "sage-stone"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_sleek_sprint_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "sage-stone"), None)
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

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep ONLY Head + Hands/Wrists + 2.8 cm Forearm tuck; cull 100% of Chest!)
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (<=0.88 Head) + Compact Inner Collar Bib
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    # Woman wears a cropped waist-length tech windbreaker; Man wears hip-length shell + split coat-tails!
    z_hem = hips_z - (0.008 if not is_male else 0.052) * s
    z_rib_top = z_hem + (0.044 if not is_male else 0.046) * s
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
        # Keep ribcage strictly narrower than LeftArm.x so sleeves stay cleanly separated in Idle/Walk!
        ease_x = (0.009 if not is_male else 0.010) * s + extra_pad
        ease_f = (0.011 if not is_male else 0.012) * s + extra_pad
        ease_b = (0.011 if not is_male else 0.012) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.068 * s, -0.064 * s, 0.062 * s, 0.00),
        (neck_z - 0.020 * s, 0.051 * s, -0.045 * s, 0.045 * s, 0.22),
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

    # Compact High-Neck Tech Choker Collar Bib (`48` segs, strictly inside outer collar footprint:
    # rx <= 0.068*s, yb <= 0.064*s, rolled top rim standing +4 mm outside NeckSkin then turning 90 deg inward!)
    z_v_apex = z_neck_rim - (0.068 if not is_male else 0.074) * s
    z_bib_top = neck_z + (0.022 if not is_male else 0.024) * s  # Sleek high tech mock-neck choker!
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    bib_specs = [
        (0.00, z_v_apex - 0.018 * s, 0.038 * s, y_chest_v - 0.008 * s, 0.048 * s, 0),
        (0.20, z_v_apex - 0.004 * s, 0.048 * s, y_chest_v + 0.002 * s, 0.056 * s, 0),
        (0.42, z_v_apex + 0.014 * s, 0.058 * s, y_chest_v - 0.002 * s, 0.062 * s, 0),
        (0.62, neck_z - 0.018 * s,   0.066 * s, nk_r * 1.32,           0.062 * s, 0),
        (0.78, neck_z + 0.004 * s,   nk_r * 1.16, nk_r * 1.14,         nk_r * 1.08, 1),
        (0.90, z_bib_top - 0.003 * s, nk_r * 1.14, nk_r * 1.12,        nk_r * 1.06, 1),
        (0.96, z_bib_top,            nk_r * 1.11, nk_r * 1.09,         nk_r * 1.03, 2),
        (1.00, z_bib_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,        nk_r * 0.84, 3),
    ]
    n_bib_u = 48
    bib_rings = []
    bib_vs = []
    for f_v, z_b, rx_cap, yf_cap, yb_cap, rim_mode in bib_specs:
        ring_b = []
        for iu in range(n_bib_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_bib_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_raw, yb_raw, rx_raw = body.torso_draped(z_b, ease_x=0.003 * s, ease_front=0.006 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_raw, rx_cap)
                yf = max(yf_raw, -yf_cap)
                yb = min(yb_raw, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.062 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Subtle front dip on high collar for crisp anime jawline framing
            dip = 0.006 * s * (max(0.0, cf) ** 1.8) * (f_v ** 1.4)
            ring_b.append(Vector((x_p, y_p, z_b - dip)))
        bib_rings.append(ring_b)
        bib_vs.append(f_v)
    bib_obj = build_loft_mesh(
        f"{out_stem}_InnerCollarBib", bib_rings, ZONE_INNER_BIB, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=bib_vs,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED WINDBREAKER + SLEEVES MANIFOLD (24-vert armhole 1-to-1 weld!)
    # -------------------------------------------------------------------------
    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     0.003 * s,  0.0, 0.0, 0.14),  # 0 inner tuck hem (clear of skirt/tail!)
        (0.010, z_hem,                 0.012 * s,  0.0, 0.0, 0.15),  # 1 clean level outer bottom hem (+12mm clearance!)
        (0.072, z_hem + 0.022 * s,     0.011 * s,  0.0, 0.0, 0.16),  # 2
        (0.138, z_rib_top - 0.002 * s, 0.009 * s,  0.0, 0.0, 0.17),  # 3
        (0.150, z_rib_top + 0.004 * s, 0.010 * s,  0.4, 0.25, 0.22), # 4 crisp blouson fold
        (0.195, z_rib_top + 0.022 * s, 0.010 * s,  0.7, 0.5, 0.22),  # 5
        (0.265, z_rib_top + 0.056 * s, 0.007 * s,  0.4, 0.4, 0.20),  # 6
        (0.355, z_rib_top + 0.098 * s, 0.004 * s,  0.2, 0.3, 0.18),  # 7 waist S-curve
        (0.455, z_rib_top + 0.142 * s, 0.003 * s,  0.1, 0.2, 0.16),  # 8
        (0.555, z_rib_top + 0.188 * s, 0.002 * s,  0.0, 0.1, 0.16),  # 9
        (0.645, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.05, 0.14), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.12),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.08),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.05),  # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top
        (0.985, sh_z + 0.014 * s,      -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly outside CollarShell inner wall!
        (1.000, sh_z + 0.000 * s,      -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return
    ]

    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.012 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.003 * s if not is_male else 0.0)
    rx_sh_top = max(0.104 * s if not is_male else 0.114 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    torso_rings = []
    torso_vs = []
    open_az_half = math.radians(31.0 if not is_male else 26.0)
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if is_male and 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.145, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.003 * s if v_uv < 0.14 else 0.007 * s) * hem_w)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.009 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0026 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            # Genuine 3D sculpted inward step (~7 mm) across the open-front center zone so the inner
            # crop-top / graphic tee reads physically recessed behind the outer windbreaker lapels!
            in_open_step = (1.0 - _sstep(open_az_half - 0.10, open_az_half + 0.08, abs(az))) * (1.0 - _sstep(0.86, 0.95, v_uv))
            recess_f = 0.0075 * s * in_open_step
            x_p, y_p = body.eval_torso_xy(az, yf + recess_f - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.70:
                front_v = max(0.0, math.cos(az)) ** 1.90
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.080 * s, (z_ring - (z_v_apex - 0.032 * s)))
                drop_b = max(0.036 * s, (z_ring - (sh_z - 0.012 * s)))
                t_top = _sstep(0.70, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # 24-segment Concentric Techwear Sleeves with 3-Ring Rounded Deltoid Dome + Snug Forearm-Anchored Cuffs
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

        k_m = 1.04 if is_male else 1.00
        # Slight crisp sleeve-over-sleeve step on Manekin's right elbow (`v ~ 0.48`) while keeping
        # exact bilateral symmetry of rings & bone weights!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.905), 0.029 * s * k_m, 0.075, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.825), 0.031 * s * k_m, 0.135, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.042 * s * k_m, 0.180, 0.4, 0.25, None),
            (p_el.lerp(p_wr, 0.720), 0.051 * s * k_m, 0.240, 0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.625), 0.054 * s * k_m, 0.310, 0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.500), 0.051 * s * k_m, 0.385, 0.4, 0.35, None),
            (p_el.lerp(p_wr, 0.340), 0.048 * s * k_m, 0.460, 0.25, 0.25, None),
            (p_el.lerp(p_wr, 0.160), 0.046 * s * k_m, 0.535, 0.15, 0.15, None),
            (p_el,                   0.045 * s * k_m, 0.590, 0.10, 0.15, None),
            (p_sh.lerp(p_el, 0.720), 0.046 * s * k_m, 0.675, 0.10, 0.10, None),
            (p_sh.lerp(p_el, 0.480), 0.047 * s * k_m, 0.750, 0.0, 0.08, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT
            (p_sh.lerp(p_el, 0.280), 0.048 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.049 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.050 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.135, depth=0.0075 * s
        )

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

    # Remap Left vs Right sleeve UVs into right half [0.50, 1.00] vs left half [0.00, 0.50] of ZONE_SLEEVE
    # AND suppress inverted-hull outlines on hidden top neckline return faces (`v_uv >= 0.96`)!
    uv0_jw = jacket_obj.data.uv_layers.get("UVMap")
    uv1_jw = jacket_obj.data.uv_layers.get("OutlineTaper")
    if uv0_jw is not None and uv1_jw is not None:
        (su0, su1), (sv0, sv1) = ZONE_SLEEVE
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min, u_t_max = 0.5 + 0.5 * tu0, 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        for poly in jacket_obj.data.polygons:
            us_p = [uv0_jw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_jw.data[li].uv.y for li in poly.loop_indices]
            v_mid = sum(vs_p) / float(len(vs_p))
            if sv0 - 1e-4 <= v_mid <= sv1 + 1e-4:
                is_left_poly = poly.center.x >= 0.0
                for li in poly.loop_indices:
                    u_old = uv0_jw.data[li].uv.x
                    u_local = _clamp01((u_old - (0.5 + 0.5 * su0)) / max(1e-6, 0.5 * (su1 - su0)))
                    u_sub = su0 + (su1 - su0) * ((0.506 + 0.488 * u_local) if is_left_poly else (0.006 + 0.488 * u_local))
                    uv0_jw.data[li].uv.x = 0.5 + 0.5 * u_sub
            elif min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D Sculpted Front Windbreaker Lapels / Zipper Plackets + Sleeve Utility Tabs
    # -------------------------------------------------------------------------
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        pl_rings_out = []
        pl_rings_in = []
        n_pv = 9
        z_pl_bot = z_hem + (0.012 if not is_male else 0.006) * s
        z_pl_top = z_v_apex + 0.020 * s
        for iv in range(n_pv):
            fv = iv / float(n_pv - 1)
            z_p = z_pl_bot + (z_pl_top - z_pl_bot) * fv
            yf, yb, rx = torso_jacket_bounds(z_p, extra_pad=0.005 * s, waist_fill=0.20)
            az_in = sgn * (open_az_half - 0.02)
            az_out = sgn * (open_az_half + 0.16)
            r_out = []
            r_in = []
            for iu in range(4):
                fu = iu / 3.0
                az = az_in + (az_out - az_in) * fu
                proud = (0.0068 if not is_male else 0.0076) * s * (0.65 + 0.35 * math.sin(fu * math.pi))
                xo, yo = body.eval_torso_xy(az, yf - proud, yb, rx + proud)
                xi, yi = body.eval_torso_xy(az, yf + 0.001 * s, yb, rx - 0.001 * s)
                r_out.append(Vector((xo, yo, z_p)))
                r_in.append(Vector((xi, yi, z_p)))
            pl_rings_out.append(r_out)
            pl_rings_in.append(r_in)
        u_rng = (0.52, 0.98) if (is_male and sgn > 0) else ((0.02, 0.48) if is_male else (0.02, 0.98))
        build_solid_panel_mesh(
            f"{out_stem}_FrontPlacket_{tag}",
            pl_rings_out, pl_rings_in, ZONE_TRIM_FRONT, outfit_col, mat,
            bone_names, w_torso, u_range=u_rng, outer_taper=0.22, inner_taper=1.0,
        )

    # 3D Sleeve utility pocket / magenta loop tabs redacted to keep sleeves clean and understated!

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS OPEN-FRONT DOUBLE-WALLED FLARED TECHWEAR WING/STAND COLLAR (`CollarShell`)
    # Sweeps cleanly from Left front lapel (`+open_az`) around Back to Right front lapel (`-open_az`)
    # with ZERO bar blocking the front choker/chest! Outer crisp white wall (`v in [0..0.48]`) +
    # >=14 mm wall thickness -> Clean vibrant sky-blue inner lining (`v in [0.52..1.0]`, OutlineTaper=1.0)!
    # -------------------------------------------------------------------------
    yf_v, _, _ = torso_jacket_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.16)
    y_v_apex = abs(yf_v)
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_col_base = 0.098 * s if not is_male else 0.108 * s

    if not is_male:
        # Manekina: Wide sweeping flared anime wing collar sitting cleanly ABOVE shoulder dome!
        # (f_v, z_front_tip, z_side, z_back, rx_out, ry_f_out, ry_b_out, rx_in, ry_f_in, ry_b_in, y_sh)
        col_rows = [
            (0.00, z_v_apex + 0.006 * s, sh_z + 0.032 * s, sh_z - 0.004 * s, rx_col_base + 0.006 * s, y_v_apex + 0.010 * s, y_b_sh + 0.016 * s, 0.072 * s, y_v_apex - 0.006 * s, 0.068 * s, 0.003 * s),
            (0.24, z_v_apex + 0.018 * s, sh_z + 0.048 * s, sh_z + 0.014 * s, rx_col_base + 0.018 * s, y_v_apex + 0.016 * s, y_b_sh + 0.026 * s, 0.078 * s, y_v_apex - 0.004 * s, 0.076 * s, 0.004 * s),
            (0.55, z_v_apex + 0.028 * s, neck_z + 0.018 * s, neck_z + 0.006 * s, rx_col_base + 0.032 * s, y_v_apex + 0.020 * s, y_b_sh + 0.030 * s, 0.088 * s, y_v_apex - 0.002 * s, 0.086 * s, 0.005 * s),
            (0.82, z_v_apex + 0.036 * s, neck_z + 0.038 * s, neck_z + 0.030 * s, rx_col_base + 0.046 * s, y_v_apex + 0.018 * s, y_b_sh + 0.028 * s, 0.102 * s, y_v_apex + 0.000 * s, 0.094 * s, 0.005 * s),
            (1.00, z_v_apex + 0.034 * s, neck_z + 0.048 * s, neck_z + 0.046 * s, rx_col_base + 0.052 * s, y_v_apex + 0.014 * s, y_b_sh + 0.024 * s, 0.114 * s, y_v_apex + 0.000 * s, 0.098 * s, 0.004 * s),
        ]
    else:
        # Manekin: Tall structured crisp techwear high stand/wing collar open down front!
        col_rows = [
            (0.00, z_v_apex + 0.002 * s, sh_z + 0.024 * s, sh_z - 0.014 * s, rx_col_base + 0.006 * s, y_v_apex + 0.010 * s, y_b_sh + 0.016 * s, 0.076 * s, y_v_apex - 0.005 * s, 0.072 * s, 0.003 * s),
            (0.24, z_v_apex + 0.018 * s, sh_z + 0.046 * s, sh_z + 0.010 * s, rx_col_base + 0.015 * s, y_v_apex + 0.016 * s, y_b_sh + 0.026 * s, 0.082 * s, y_v_apex - 0.003 * s, 0.080 * s, 0.004 * s),
            (0.55, z_v_apex + 0.036 * s, neck_z + 0.024 * s, neck_z + 0.016 * s, rx_col_base + 0.022 * s, y_v_apex + 0.022 * s, y_b_sh + 0.032 * s, 0.088 * s, y_v_apex + 0.000 * s, 0.088 * s, 0.005 * s),
            (0.82, z_v_apex + 0.052 * s, neck_z + 0.048 * s, neck_z + 0.044 * s, rx_col_base + 0.028 * s, y_v_apex + 0.024 * s, y_b_sh + 0.030 * s, 0.094 * s, y_v_apex + 0.004 * s, 0.092 * s, 0.004 * s),
            (1.00, z_v_apex + 0.058 * s, neck_z + 0.064 * s, neck_z + 0.060 * s, rx_col_base + 0.032 * s, y_v_apex + 0.022 * s, y_b_sh + 0.026 * s, 0.098 * s, y_v_apex + 0.004 * s, 0.092 * s, 0.003 * s),
        ]

    # Open U-arc from Left front lapel (`+az_open`) around Back (`pi`) to Right front lapel (`2*pi - az_open`)
    az_col_open = open_az_half + math.radians(4.0 if not is_male else 2.0)
    n_col_u = 30
    col_out_rings = []
    col_in_rings = []
    col_v_list = []
    for f_v, z_f, z_s, z_b, rx_o, ry_fo, ry_bo, rx_i, ry_fi, ry_bi, y_sh in col_rows:
        r_o = []
        r_i = []
        for iu in range(n_col_u):
            fu = iu / float(n_col_u - 1)
            az = az_col_open + (2.0 * math.pi - 2.0 * az_col_open) * fu
            cf = math.cos(az)
            if cf >= 0.0:
                w_v = cf ** 1.15
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_o_cur, ry_i_cur = ry_fo, ry_fi
                wing = math.sin(min(1.0, abs(math.sin(az))) * math.pi) * (0.014 * s if not is_male else 0.006 * s) * f_v
                rx_o_cur, rx_i_cur = rx_o + wing, rx_i + wing * 0.7
            else:
                cb = -cf
                w_b = _sstep(0.06, 0.56, cb)
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                rx_o_cur, rx_i_cur = rx_o, rx_i
                ry_o_cur, ry_i_cur = ry_bo, ry_bi
            r_o.append(Vector((math.sin(az) * rx_o_cur, -math.cos(az) * ry_o_cur + y_sh, z_cur)))
            # Keep >= 14 mm radial wall separation between outer white wall and inner sky-blue wall!
            r_i.append(Vector((math.sin(az) * rx_i_cur, -math.cos(az) * ry_i_cur + y_sh * 0.3, z_cur - 0.002 * s * (1.0 - f_v))))
        col_out_rings.append(r_o)
        col_in_rings.append(r_i)
        col_v_list.append(f_v)

    # Build closed double-walled open-front collar with separate outer v=[0..0.48] and inner v=[0.52..0.98]!
    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")
    tp_c = bm_c.loops.layers.uv.new("OutlineTaper")
    ov_c = [[bm_c.verts.new(p) for p in ring] for ring in col_out_rings]
    iv_c = [[bm_c.verts.new(p) for p in ring] for ring in col_in_rings]
    nv_c = len(col_out_rings)
    for iv_i in range(nv_c - 1):
        vo0, vo1 = 0.48 * col_v_list[iv_i], 0.48 * col_v_list[iv_i + 1]
        vi0, vi1 = 0.52 + 0.46 * col_v_list[iv_i], 0.52 + 0.46 * col_v_list[iv_i + 1]
        for iu in range(n_col_u - 1):
            u0, u1 = iu / float(n_col_u - 1), (iu + 1) / float(n_col_u - 1)
            fo = bm_c.faces.new((ov_c[iv_i][iu], ov_c[iv_i][iu + 1], ov_c[iv_i + 1][iu + 1], ov_c[iv_i + 1][iu]))
            for lp, uv_p in zip(fo.loops, (zone_uv(u0, vo0, ZONE_COLLAR), zone_uv(u1, vo0, ZONE_COLLAR), zone_uv(u1, vo1, ZONE_COLLAR), zone_uv(u0, vo1, ZONE_COLLAR))):
                lp[uv_c].uv = uv_p
                lp[tp_c].uv = (1.0, 1.0)  # Outer wall: full crisp anime outline!
            fi = bm_c.faces.new((iv_c[iv_i][iu + 1], iv_c[iv_i][iu], iv_c[iv_i + 1][iu], iv_c[iv_i + 1][iu + 1]))
            for lp, uv_p in zip(fi.loops, (zone_uv(u1, vi0, ZONE_COLLAR), zone_uv(u0, vi0, ZONE_COLLAR), zone_uv(u0, vi1, ZONE_COLLAR), zone_uv(u1, vi1, ZONE_COLLAR))):
                lp[uv_c].uv = uv_p
                lp[tp_c].uv = (1.0, 0.0)  # Inner wall: OutlineTaper=1.0 (zero Z-fighting speckles!)
    # Stitch rolled top rim, bottom rim, and both front lapel vertical edges!
    for iu in range(n_col_u - 1):
        u0, u1 = iu / float(n_col_u - 1), (iu + 1) / float(n_col_u - 1)
        f_top = bm_c.faces.new((ov_c[-1][iu], ov_c[-1][iu + 1], iv_c[-1][iu + 1], iv_c[-1][iu]))
        for lp in f_top.loops:
            lp[uv_c].uv = zone_uv(0.5 * (u0 + u1), 0.72, ZONE_COLLAR)
            lp[tp_c].uv = (1.0, 0.0)
        f_bot = bm_c.faces.new((iv_c[0][iu], iv_c[0][iu + 1], ov_c[0][iu + 1], ov_c[0][iu]))
        for lp in f_bot.loops:
            lp[uv_c].uv = zone_uv(0.5 * (u0 + u1), 0.04, ZONE_COLLAR)
            lp[tp_c].uv = (1.0, 0.0)
    for iv_i in range(nv_c - 1):
        vm = 0.52 + 0.44 * 0.5 * (col_v_list[iv_i] + col_v_list[iv_i + 1])
        f_l = bm_c.faces.new((iv_c[iv_i][0], ov_c[iv_i][0], ov_c[iv_i + 1][0], iv_c[iv_i + 1][0]))
        for lp in f_l.loops:
            lp[uv_c].uv = zone_uv(0.02, vm, ZONE_COLLAR)
            lp[tp_c].uv = (1.0, 1.0)
        f_r = bm_c.faces.new((ov_c[iv_i][-1], iv_c[iv_i][-1], iv_c[iv_i + 1][-1], ov_c[iv_i + 1][-1]))
        for lp in f_r.loops:
            lp[uv_c].uv = zone_uv(0.98, vm, ZONE_COLLAR)
            lp[tp_c].uv = (1.0, 1.0)
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    c_mesh = bpy.data.meshes.new(f"{out_stem}_CollarShellMesh")
    bm_c.to_mesh(c_mesh)
    bm_c.free()
    c_mesh.polygons.foreach_set("use_smooth", [True] * len(c_mesh.polygons))
    collar_obj = bpy.data.objects.new(f"{out_stem}_CollarShell", c_mesh)
    collar_obj.data.materials.append(mat)
    outfit_col.objects.link(collar_obj)
    assign_weights(collar_obj, bone_names, w_collar)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (`n_pw=24, M=12, K=11 -> 24-vert legs`)
    #   Woman: High-waisted dark navy athletic under-shorts (strictly INSIDE WrapSkirt & JacketWhole!)
    #   Man:   Charcoal-slate tech cargo joggers (tucked strictly INSIDE CoatTail & JacketWhole at waist!)
    # -------------------------------------------------------------------------
    z_waist_top = (z_hem - 0.014 * s) if not is_male else (z_hem + 0.012 * s)
    z_pelv_top_vis = (z_hem - 0.024 * s) if not is_male else (z_hem - 0.018 * s)
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.72, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_pelv_top_vis - z_crotch) * 0.34,
        z_crotch + (z_pelv_top_vis - z_crotch) * 0.68,
        z_pelv_top_vis,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        if not is_male:
            # Under-shorts sit snugly inside WrapSkirt so they NEVER poke out at the back waist!
            yf, yb, rx = body.torso_draped(
                z,
                ease_x=0.002 * s,
                ease_front=0.002 * s,
                ease_back=0.003 * s,
                waist_fill=0.01,
            )
            if iv < 2:
                rx = max(rx, x_outer_top_leg - 0.006 * s)
        else:
            top_tuck = (0.006 * s if iv == len(pelv_zs) - 2 else (0.008 * s if iv == len(pelv_zs) - 1 else 0.0))
            yf, yb, rx = body.torso_draped(
                z,
                ease_x=0.008 * s - top_tuck,
                ease_front=0.004 * s - top_tuck * 0.5,
                ease_back=0.010 * s - top_tuck,
                waist_fill=0.02,
            )
            if iv < len(pelv_zs) - 2:
                t_up = pelv_vs[iv] / 0.72
                rx_smooth = x_outer_top_leg - (0.006 * s) * (t_up ** 1.35)
                rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.sin(6.0 * az) * (1.0 if iv < 2 else 0.0)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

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

        def make_leg_skin_weight_fn(side_name=side, pkn=p_kn, pft=p_ft):
            def w_ls(co: Vector) -> dict[str, float]:
                if co.z > pkn.z + 0.055 * s:
                    return {f"{side_name}Thigh": 1.0}
                if co.z > pkn.z - 0.055 * s:
                    t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
                    return {f"{side_name}Thigh": 1.0 - t_kn, f"{side_name}Leg": t_kn}
                if co.z > pft.z + 0.045 * s:
                    return {f"{side_name}Leg": 1.0}
                t_ft = _sstep(pft.z + 0.045 * s, pft.z + 0.002 * s, co.z)
                return {f"{side_name}Leg": 1.0 - t_ft, f"{side_name}Foot": t_ft}
            return w_ls

        if not is_male:
            # 1. Anatomical S-Curve Bare Upper Thigh (between shorts & thigh-high grey sock!)
            z_sock_top_w = p_th.lerp(p_kn, 0.70).z  # High over-the-knee thigh-high sock top!
            bare_zs = [
                z_sock_top_w - 0.012 * s,
                z_sock_top_w + 0.025 * s,
                p_th.lerp(p_kn, 0.54).z,
                p_th.lerp(p_kn, 0.40).z,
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
                f"{out_stem}_BareThigh_{side}", bare_rings, _bare_leg_zone, outfit_col, mat,
                bone_names, make_leg_skin_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 2. Cool-Grey Thigh-High Tech Socks (from -1.4 cm inside sneaker collar up to mid-thigh!)
            sock_zs = [
                p_ft.z - 0.014 * s,  # tucked -1.4 cm inside sneaker collar at 100% Foot!
                p_ft.z + 0.035 * s,
                p_ft.z + 0.115 * s,
                p_ft.z + 0.210 * s,
                p_ft.z + 0.310 * s,
                p_kn.z - 0.045 * s,
                p_kn.z,
                p_kn.z + 0.055 * s,
                z_sock_top_w - 0.030 * s,
                z_sock_top_w,
            ]
            sock_rings = []
            for iv, z_sk in enumerate(sock_zs):
                bc = leg_bone_center(z_sk)
                yf_l, yb_l, rx_l = body.leg_bounds(z_sk)
                pad = 0.0028 * s if iv < len(sock_zs) - 1 else 0.0036 * s
                yf_s, yb_s, rx_s = yf_l - pad, yb_l + pad, rx_l + pad
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((bc.x + math.sin(2.0 * math.pi * iu / 22.0) * rx_s,
                            bc.y + yc - math.cos(2.0 * math.pi * iu / 22.0) * ry_h, z_sk))
                    for iu in range(22)
                ])
            build_loft_mesh(
                f"{out_stem}_ThighHigh_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_leg_skin_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 3. Sleek Compression Dark-Navy Athletic Under-Shorts (Layer 1 — strictly tucked INSIDE Layer 2 WrapSkirt!)
            p_hem = p_th.lerp(p_kn, 0.46)
            short_levels = [
                (p_hem.z,                    0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.000, 0.0, 0.0),
                (p_hem.z + 0.020 * s,        0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.140, 0.0, 0.0),
                (p_th.lerp(p_kn, 0.36).z,    0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.380, 0.0, 0.0),
                (z_crotch - 0.056 * s,       0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.650, 0.0, 0.0),
                (z_crotch - 0.036 * s,       0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.790, 0.0, 0.0),
                (z_crotch - 0.018 * s,       0.000 * s, 0.0040 * s, 0.0025 * s, 0.0045 * s, 0.910, 0.0, 0.0),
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
                    w_r = 0.0022 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 9.0) + 0.38 * math.sin(8.0 * a))
                    dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.6)
                    dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # Manekin Sleek Charcoal-Slate Tech Cargo Joggers (trim front ease, gentle ankle pooling, -1.4 cm tuck!)
            jog_levels = [
                (p_ft.z - 0.014 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.010 * s, 0.010 * s, 0.009 * s, 0.009 * s, 0.018, 0.0, 0.0),
                (p_ft.z + 0.036 * s, 0.013 * s, 0.012 * s, 0.012 * s, 0.048, 0.0, 0.0),
                (p_ft.z + 0.078 * s, 0.015 * s, 0.013 * s, 0.014 * s, 0.086, 0.0, 0.0),
                (p_ft.z + 0.096 * s, 0.029 * s, 0.021 * s, 0.030 * s, 0.108, 0.85, 0.7),
                (p_ft.z + 0.138 * s, 0.038 * s, 0.025 * s, 0.038 * s, 0.158, 0.95, 0.85),
                (p_ft.z + 0.186 * s, 0.029 * s, 0.018 * s, 0.030 * s, 0.215, 0.65, 0.5),
                (p_ft.z + 0.236 * s, 0.027 * s, 0.016 * s, 0.029 * s, 0.275, 0.60, 0.4),
                (p_kn.lerp(p_ft, 0.42).z, 0.022 * s, 0.011 * s, 0.023 * s, 0.355, 0.35, 0.2),
                (p_kn.z - 0.032 * s, 0.020 * s, 0.009 * s, 0.021 * s, 0.440, 0.40, 0.2),
                (p_kn.z + 0.004 * s, 0.021 * s, 0.010 * s, 0.022 * s, 0.490, 0.45, 0.15),
                (p_kn.z + 0.048 * s, 0.018 * s, 0.009 * s, 0.021 * s, 0.545, 0.30, 0.1),
                (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.007 * s, 0.019 * s, 0.665, 0.20, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.011 * s, 0.0055 * s, 0.017 * s, 0.800, 0.12, 0.0),
                (z_crotch - 0.056 * s,    0.009 * s, 0.0052 * s, 0.015 * s, 0.885, 0.05, 0.0),
                (z_crotch - 0.036 * s,    0.009 * s, 0.0050 * s, 0.014 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.009 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.0),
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
                    w_r = 0.0034 * s * d_wave * (
                        0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.5 if sgn > 0 else -0.5))
                        + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                    )
                    dz = 0.0036 * s * z_wave * math.sin(4.0 * a + 0.6)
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
        leg_zone=ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    # -------------------------------------------------------------------------
    # 7. Layered Outer Skirt (Woman: Asymmetric High-Slit Navy Wrap Skirt) OR
    #    Split Tech Windbreaker Coat-Tails (Man: Bilateral Mid-Thigh Panels) + Surface-Locked Belt/Buckle
    # -------------------------------------------------------------------------
    def w_skirt_or_tail(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=p_kn_l.z + 0.050 * s, s=s,
            chest_z=None, z_waist_anchor=z_hem - 0.002 * s, max_drop=0.95,
            fb_half_span=0.045, ramp_len=0.14,
        )

    if not is_male:
        # Manekina Asymmetric High-Slit Navy Wrap Skirt (Layer 2):
        # Strictly OUTSIDE Layer 1 under-shorts (+18..25 mm over upper/mid thigh so walking NEVER pokes!)
        # AND strictly INSIDE Layer 3 JacketWhole's level back hem (-7 mm at waistband)!
        z_sk_top = z_hem + 0.010 * s
        z_sk_bot = p_kn_l.z + 0.050 * s
        n_sv = 12
        n_su = 28
        sk_out = []
        sk_in = []
        sk_vs = []
        yf_w_top, yb_w_top, rx_w_top = body.torso_draped(
            z_sk_top, ease_x=0.007 * s, ease_front=0.006 * s, ease_back=0.008 * s, waist_fill=0.04
        )
        for iv in range(n_sv):
            fv = iv / float(n_sv - 1)  # 0=bottom hem, 1=waist top
            z_base = z_sk_bot + (z_sk_top - z_sk_bot) * fv
            # Rapid clean A-line release right below waistband so upper-mid thigh & under-shorts have generous clearance!
            t_hip = _sstep(0.96, 0.78, fv)
            flare = (1.0 - fv) ** 1.15
            yf_b, yb_b, rx_b = body.torso_draped(max(z_base, z_crotch), ease_x=0.022 * s, ease_front=0.022 * s, ease_back=0.018 * s, waist_fill=0.03)
            rx_hip_target = max(rx_b, x_outer_top_leg) + 0.032 * s
            rx_cur = rx_w_top * (1.0 - t_hip) + rx_hip_target * t_hip + 0.058 * s * flare
            yf_cur = (yf_w_top * (1.0 - t_hip) + (yf_b - 0.026 * s) * t_hip) - 0.046 * s * flare
            yb_cur = (yb_w_top * (1.0 - t_hip) + (yb_b + 0.014 * s) * t_hip) + 0.038 * s * flare
            # Slit opens wider diagonally downward across the left-front thigh!
            az_start = math.radians(-270.0 - 52.0 * fv)
            az_end = math.radians(14.0 + 26.0 * fv)
            pleat_env = 1.0 - _sstep(0.72, 0.90, fv)
            r_o = []
            r_i = []
            for iu in range(n_su):
                fu = iu / float(n_su - 1)
                az = az_start + (az_end - az_start) * fu
                pleat = 0.0040 * s * flare * pleat_env * math.sin(fu * math.pi * 6.0)
                xo, yo = body.eval_torso_xy(az, yf_cur - pleat, yb_cur + pleat, rx_cur + pleat)
                xi, yi = body.eval_torso_xy(az, yf_cur + 0.0042 * s - pleat, yb_cur - 0.0042 * s + pleat, rx_cur - 0.0042 * s + pleat)
                dz = 0.018 * s * (1.0 - fv) * pleat_env * math.sin(fu * math.pi * 1.4)
                r_o.append(Vector((xo, yo, z_base + dz)))
                r_i.append(Vector((xi, yi, z_base + dz)))
            sk_out.append(r_o)
            sk_in.append(r_i)
            sk_vs.append(fv)

        skirt_obj = build_solid_panel_mesh(
            f"{out_stem}_WrapSkirt", sk_out, sk_in, ZONE_SKIRT, outfit_col, mat,
            bone_names, w_skirt_or_tail, u_range=(0.0, 1.0), v_coords=sk_vs,
            outer_taper=0.0, inner_taper=1.0,
        )
    else:
        # Manekin Split Asymmetric Mid-Thigh Tech Windbreaker Coat-Tails:
        # Top rings tuck strictly -7 mm INSIDE JacketWhole's level bottom hem with matched w_torso
        # weights so the jacket's bottom hem overlaps cleanly OVER the coat-tails with ZERO sawtooth
        # or Z-fighting during Idle, Walk, or Handbag poses!
        z_ct_top = z_hem + 0.018 * s
        z_ct_bot = p_th_l.lerp(p_kn_l, 0.56).z
        n_cv = 12
        n_cu = 14
        yf_j_hem, yb_j_hem, rx_j_hem = torso_jacket_bounds(z_hem, extra_pad=0.012 * s, waist_fill=0.15)
        rx_j_hem = max(rx_j_hem, x_outer_top_leg + 0.008 * s)
        for side, sgn, u_rng in (("Right", -1.0, (0.01, 0.49)), ("Left", 1.0, (0.51, 0.99))):
            ct_out = []
            ct_in = []
            ct_vs = []
            for iv in range(n_cv):
                fv = iv / float(n_cv - 1)  # 0=bottom hem, 1=tucked cleanly inside jacket hem
                z_base = z_ct_bot + (z_ct_top - z_ct_bot) * fv
                # Cleanly intermediate: -7 mm inside JacketWhole at waist, flaring generously outside joggers right below z_hem!
                tuck_in = _sstep(0.86, 0.96, fv) * (0.0070 * s)
                open_fl = 1.0 - _sstep(0.84, 0.96, fv)
                flare = (1.0 - fv) ** 1.15
                rx_cur = (rx_j_hem - tuck_in) + 0.032 * s * open_fl + 0.056 * s * flare
                yf_cur = (yf_j_hem + tuck_in) - 0.024 * s * open_fl - 0.034 * s * flare
                yb_cur = (yb_j_hem - tuck_in) + 0.012 * s * open_fl + 0.038 * s * flare
                # Open cleanly around the front-outer advancing jogger thighs (`az_front >= 64..78 deg`)!
                az_front = sgn * math.radians(78.0 - 14.0 * fv)
                az_back = sgn * math.radians(178.5)
                pleat_env = 1.0 - _sstep(0.72, 0.88, fv)
                r_o = []
                r_i = []
                for iu in range(n_cu):
                    fu = iu / float(n_cu - 1)
                    az = az_front + (az_back - az_front) * fu
                    pleat = 0.0028 * s * flare * pleat_env * math.sin(fu * math.pi * 3.0)
                    xo, yo = body.eval_torso_xy(az, yf_cur - pleat, yb_cur + pleat, rx_cur + pleat)
                    xi, yi = body.eval_torso_xy(az, yf_cur + 0.0042 * s - pleat, yb_cur - 0.0042 * s + pleat, rx_cur - 0.0042 * s + pleat)
                    dz = -0.022 * s * (1.0 - fv) * pleat_env * (fu ** 0.8)
                    r_o.append(Vector((xo, yo, z_base + dz)))
                    r_i.append(Vector((xi, yi, z_base + dz)))
                ct_out.append(r_o)
                ct_in.append(r_i)
                ct_vs.append(fv)

            def make_tail_wfn(side_name=side):
                def w_t(co: Vector) -> dict[str, float]:
                    # Match JacketWhole's w_torso exactly across the waist tuck so they never shear apart!
                    if co.z >= z_hem - 0.008 * s:
                        return w_torso(co)
                    return skirt_contact_weights(
                        co, hips_z=hips_z, z_hem=z_ct_bot, s=s,
                        chest_z=None, z_waist_anchor=z_hem - 0.006 * s, max_drop=0.95,
                        fb_half_span=0.045, ramp_len=0.14,
                    )
                return w_t

            build_solid_panel_mesh(
                f"{out_stem}_CoatTail_{side}", ct_out, ct_in, ZONE_SKIRT, outfit_col, mat,
                bone_names, make_tail_wfn(), u_range=u_rng, v_coords=ct_vs,
                outer_taper=0.0, inner_taper=1.0,
            )

    # Surface-Locked 3D Waist Tech Belt Buckle (Woman) / Right-Hip Amber Strap Accent (Man)!
    bpy.context.view_layer.update()

    def snap_pts_to_obj(target_obj: bpy.types.Object, pts: list[Vector], offset: float) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

    def transfer_weights_from_obj(obj: bpy.types.Object, src_obj: bpy.types.Object) -> None:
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

    if not is_male:
        # Crisp 3D Gold Diamond Waist Belt Buckle snapped proudly onto the outer WrapSkirt waist belt!
        z_belt = z_hem - 0.012 * s
        yf_b, _, _ = torso_jacket_bounds(z_belt, extra_pad=0.004 * s, waist_fill=0.12)
        buckle_pts = snap_pts_to_obj(skirt_obj, [
            Vector((-0.024 * s, yf_b - 0.012 * s, z_belt)),
            Vector((-0.012 * s, yf_b - 0.014 * s, z_belt)),
            Vector((0.000,      yf_b - 0.016 * s, z_belt)),
            Vector((0.012 * s,  yf_b - 0.014 * s, z_belt)),
            Vector((0.024 * s,  yf_b - 0.012 * s, z_belt)),
        ], offset=0.0068 * s)
        o_bkl = build_tube_along_spine(
            f"{out_stem}_GoldBeltBuckle", buckle_pts,
            [0.0080 * s, 0.0120 * s, 0.0145 * s, 0.0120 * s, 0.0080 * s],
            ZONE_ACCENT, outfit_col, mat, bone_names, w_hips_only,
            nu=8, flatten_y=0.45, taper_val=0.18, v_range=(0.02, 0.30),
        )
        transfer_weights_from_obj(o_bkl, skirt_obj)
    else:
        # Side amber waist strap tab removed so the jacket-to-coattail hem stays 100% continuous and unbroken!
        pass

    # -------------------------------------------------------------------------
    # 8. Chunky High-Top Techwear Sneakers (White/Navy/Amber-Gold, 100% Foot!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.07 if is_male else 1.02
        # High-top silhouette rising slightly taller (`0.118*s`) to frame the bold X-lacing & collar!
        shoe_levels = [
            (0.000 * s, 0.044 * s * k_sh, 0.136 * s * k_sh, 0.048 * s * k_sh, 0.00),
            (0.012 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.12),
            (0.030 * s, 0.057 * s * k_sh, 0.158 * s * k_sh, 0.057 * s * k_sh, 0.25),
            (0.048 * s, 0.054 * s * k_sh, 0.142 * s * k_sh, 0.055 * s * k_sh, 0.44),
            (0.068 * s, 0.050 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.62),
            (0.092 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.80),
            (0.116 * s, 0.043 * s * k_sh, 0.056 * s * k_sh, 0.046 * s * k_sh, 1.00),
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
                if v_uv < 0.26 and cf > 0.65:
                    z_cur += 0.006 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.78 and cf > 0.45:
                    z_cur += 0.014 * s * ((cf - 0.45) / 0.55)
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
    # 9. Automated Phase 2 Acceptance Audits (Symmetry, Collar Intrusion, Neck Cap, Ribcage Separation)
    # -------------------------------------------------------------------------
    audit: dict[str, Any] = {}

    # (a) Bilateral limb weight symmetry on welded meshes (JacketWhole & BottomsWhole)
    def count_vg(obj: bpy.types.Object, name: str) -> int:
        vg = obj.vertex_groups.get(name)
        if vg is None:
            return 0
        idx = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == idx and g.weight > 1e-4 for g in v.groups))

    sym_checks = {}
    for pair in (("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")):
        lc, rc = count_vg(jacket_obj, pair[0]), count_vg(jacket_obj, pair[1])
        sym_checks[pair[0].replace("Left", "Top_")] = (lc, rc)
        if lc == 0 or lc != rc:
            raise RuntimeError(f"{out_stem}: asymmetric top bone weights {pair}: L={lc}, R={rc}")
    for pair in (("LeftThigh", "RightThigh"), ("LeftLeg", "RightLeg"), ("LeftFoot", "RightFoot")):
        lc, rc = count_vg(bottoms_obj, pair[0]), count_vg(bottoms_obj, pair[1])
        sym_checks[pair[0].replace("Left", "Bot_")] = (lc, rc)
        if is_male and (lc == 0 or lc != rc):
            raise RuntimeError(f"{out_stem}: asymmetric bottom bone weights {pair}: L={lc}, R={rc}")
        elif not is_male and pair[0] == "LeftThigh" and (lc == 0 or lc != rc):
            raise RuntimeError(f"{out_stem}: asymmetric shorts thigh weights: L={lc}, R={rc}")
    audit["weightSymmetry"] = sym_checks

    # (b) NeckSkin Head weight <= 0.8801
    h_vg = neck_obj.vertex_groups.get("Head")
    max_neck_head = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if h_vg and g.group == h_vg.index),
        default=0.0,
    )
    if max_neck_head > 0.881:
        raise RuntimeError(f"{out_stem}: NeckSkin max Head weight {max_neck_head:.4f} > 0.88")
    audit["neckMaxHeadWeight"] = round(max_neck_head, 4)

    # (c) InnerCollarBib strictly inside collar footprint
    bib_max_rx = max(abs(v.co.x) for v in bib_obj.data.vertices)
    bib_max_yb = max(v.co.y for v in bib_obj.data.vertices)
    if bib_max_rx > 0.070 * s or bib_max_yb > 0.066 * s:
        raise RuntimeError(f"{out_stem}: InnerCollarBib too wide rx={bib_max_rx:.4f}, yb={bib_max_yb:.4f}")
    audit["bibMaxRxOverS"] = round(bib_max_rx / s, 4)
    audit["bibMaxYbOverS"] = round(bib_max_yb / s, 4)

    # (d) 0 JacketWhole vertices inside CollarShell inner opening
    inner_rx_cap = 0.068 * s if not is_male else 0.074 * s
    inner_y_cap = 0.066 * s if not is_male else 0.070 * s
    intruding = sum(
        1 for v in jacket_obj.data.vertices
        if v.co.z > sh_z + 0.006 * s and abs(v.co.x) < inner_rx_cap and abs(v.co.y) < inner_y_cap
    )
    if intruding > 0:
        raise RuntimeError(f"{out_stem}: {intruding} JacketWhole vertices intrude inside CollarShell opening!")
    audit["collarIntrusionVerts"] = intruding

    # (e) Ribcage rx strictly narrower than LeftArm.x
    _, _, rib_rx = body.torso_bounds(chest_z + 0.04 * s)
    if rib_rx >= abs(p_sh_l.x):
        raise RuntimeError(f"{out_stem}: ribcage rx ({rib_rx:.4f}) >= LeftArm.x ({abs(p_sh_l.x):.4f})")
    audit["ribcageRxVsArmX"] = [round(rib_rx, 4), round(abs(p_sh_l.x), 4)]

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
        "audit": audit,
    }


def main() -> None:
    results = [
        build_sleek_sprint_body("woman", "sage-stone"),
        build_sleek_sprint_body("man", "sage-stone-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "sage-stone", "built": results}))


if __name__ == "__main__":
    main()
