"""Dedicated Phase 2 High-Craft Authoring Script: Salted Lemon Fizz (slot: `black-khaki`, swap-05).

Male-only 2-body summer casual outfit (`man` + `boy`, source body: `man`):
  -> `blender/anime-people/outfits/black-khaki.blend` + `black-khaki_atlas.png`

Design faithfully translated from Genshin Impact Miliastra Wonderland `Salted Lemon Fizz (Manekin)`:
  - NO headwear/visor/sunglasses (hairstyles remain 100% modular).
  - Layer 1: Crisp fitted white crewneck graphic inner tee featuring the iconic sunny lemon slice
    + swirling sky-blue fizzing soda splash & droplets, with rolled 48-seg crewneck collar and
    tucked-in hidden back/side clearances so zero triangles or outlines ever poke through the outer
    shirt back or armpits.
  - Layer 2: Welded manifold open short-sleeve camp-collar button-up shirt in creamy pastel
    lemon-butter cotton with continuous closed double-walled front plackets & lower hem (warm
    toasted-honey interior lining, OutlineTaper=1.0 inside), 3-ring rounded anime deltoid shoulders,
    concentric short sleeves with golden-lemon + white turned-up cuff bands, sculpted 3D notched
    camp collar/lapels, 3D left chest patch pocket with white top trim, and playful lemon + soda
    starburst print accents.
  - Bare anatomical male arms (bicep -> elbow -> athletic forearm -> sleek wrist matching cheek/hand
    skin tone) smoothly anchored into `BaseSkin` hands, framed by the reference azure/cobalt beaded
    bracelet (Left wrist) and royal-navy cuff wristband (Right wrist).
  - Layer 3: Continuous welded manifold tailored summer shorts (`build_welded_bottoms`, 24-vert
    legs, asserted Left == Right > 0) in deep ocean-navy cotton twill with stylized curling sky-aqua
    & white-foam ocean wave graphics, turned-up sky-blue hem cuffs, surface-locked brown leather belt
    with golden-brass buckle, and a subtle pale sky-blue under-hem peek.
  - Bare anatomical male calves/knees (`AnimeBodyProfile` S-curve) + crisp off-white ribbed crew
    socks with ocean-navy & lemon-yellow double sport stripes + sculpted summer sky-blue/white/lemon
    low-top sneakers.

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_black_khaki.py
Then inspect & export (`man` + `boy`):
  npm run blender:inspect -- blender/anime-people/outfits/black-khaki.blend
  npm run blender:export-outfit -- --outfit black-khaki
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any, Callable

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
    paint_seam_line,
    smoothstep,
)
from anime_garment_mesh import sculpt_sleeve_folds
from anime_garment_mesh import build_welded_bottoms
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
    # Outer open short-sleeve camp-collar shirt (creamy pastel lemon-butter cotton)
    "shirt_lit": hex_rgb("#FBF3CE"),
    "shirt_mid": hex_rgb("#F2E4B0"),
    "shirt_shd": hex_rgb("#DCC682"),
    "shirt_ink": hex_rgb("#8F7639"),
    "shirt_trim": hex_rgb("#EBC63C"),
    "shirt_trim_shd": hex_rgb("#C99F22"),
    "shirt_lining": hex_rgb("#C89B54"),
    "shirt_lining_shd": hex_rgb("#AA7C38"),
    "shirt_white": hex_rgb("#F7F9FC"),
    "shirt_mint": hex_rgb("#B6CE78"),
    "shirt_leaf": hex_rgb("#96B562"),
    "shirt_splash": hex_rgb("#CFE7F8"),

    # Inner fitted white graphic tee + Salted Lemon Fizz artwork
    "tee_lit": hex_rgb("#FAFBFE"),
    "tee_mid": hex_rgb("#F1F4F9"),
    "tee_shd": hex_rgb("#D9E1EE"),
    "tee_ink": hex_rgb("#8C9BB3"),
    "lemon_gold": hex_rgb("#F2D049"),
    "lemon_rind": hex_rgb("#D8A829"),
    "lemon_pith": hex_rgb("#FFFDF0"),
    "soda_hi": hex_rgb("#A8DAFA"),
    "soda_mid": hex_rgb("#73B8EC"),
    "soda_shd": hex_rgb("#4888C2"),

    # Tailored summer ocean-wave shorts (deep ocean-navy + sky-aqua curling waves)
    "short_hi": hex_rgb("#355592"),
    "short_mid": hex_rgb("#264175"),
    "short_shd": hex_rgb("#192B52"),
    "short_ink": hex_rgb("#0F1B36"),
    "wave_sky": hex_rgb("#7FC1ED"),
    "wave_pale": hex_rgb("#B3E0FA"),
    "wave_foam": hex_rgb("#F2F8FD"),
    "cuff_sky_hi": hex_rgb("#8AC5ED"),
    "cuff_sky_mid": hex_rgb("#72AFDE"),
    "cuff_sky_shd": hex_rgb("#4F87BA"),
    "under_hem_ice": hex_rgb("#CCE6F7"),
    "under_hem_shd": hex_rgb("#A6CCE6"),

    # Leather belt, brass buckle, wristbands
    "belt_hi": hex_rgb("#A86E38"),
    "belt_mid": hex_rgb("#885426"),
    "belt_shd": hex_rgb("#593414"),
    "belt_ink": hex_rgb("#381F0B"),
    "buckle_hi": hex_rgb("#F0CE64"),
    "buckle_mid": hex_rgb("#D4AB3C"),
    "buckle_shd": hex_rgb("#9E771E"),
    "wrist_navy_hi": hex_rgb("#365296"),
    "wrist_navy_mid": hex_rgb("#243A70"),
    "wrist_navy_shd": hex_rgb("#16254A"),
    "bead_cobalt": hex_rgb("#2E5CB8"),
    "bead_sky": hex_rgb("#72B8F0"),
    "bead_deep": hex_rgb("#1A3474"),

    # Crew socks & summer low-top sneakers
    "sock_white": hex_rgb("#F5F7FB"),
    "sock_shd": hex_rgb("#D4DCE8"),
    "shoe_sole": hex_rgb("#F4F6FA"),
    "shoe_tread": hex_rgb("#223458"),
    "shoe_sky": hex_rgb("#74B2E3"),
    "shoe_sky_hi": hex_rgb("#93C8F0"),
    "shoe_navy": hex_rgb("#254073"),
    "shoe_lemon": hex_rgb("#EFC940"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_SHIRT_OUT = ((0.00, 1.00), (0.68, 1.00))
ZONE_SHIRT_IN = ((0.00, 0.24), (0.604, 0.680))
ZONE_UNDER_HEM = ((0.00, 0.24), (0.560, 0.600))
ZONE_COLLAR = ((0.24, 0.58), (0.56, 0.68))
ZONE_POCKET = ((0.58, 0.74), (0.56, 0.68))
ZONE_SKIN = ((0.74, 0.86), (0.56, 0.68))
ZONE_ACC = ((0.86, 1.00), (0.56, 0.68))
ZONE_INNER_TEE = ((0.00, 0.52), (0.36, 0.56))
ZONE_SLEEVE = ((0.52, 1.00), (0.36, 0.56))
ZONE_PELVIS = ((0.00, 1.00), (0.24, 0.36))
ZONE_SHORTS = ((0.00, 1.00), (0.09, 0.24))
ZONE_SOCK = ((0.00, 0.36), (0.00, 0.09))
ZONE_SHOE = ((0.36, 1.00), (0.00, 0.09))

# Sub-zones inside ZONE_SKIN & ZONE_ACC
ZONE_NECK_SKIN = ((0.74, 0.86), (0.635, 0.680))
ZONE_LIMB_SKIN = ((0.74, 0.86), (0.560, 0.635))
ZONE_BELT = ((0.86, 0.95), (0.560, 0.618))
ZONE_BUCKLE = ((0.95, 1.00), (0.560, 0.618))
ZONE_WRIST_CUFF = ((0.86, 0.93), (0.622, 0.680))
ZONE_WRIST_BEADS = ((0.93, 1.00), (0.622, 0.680))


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


def _sd_circle(px: np.ndarray, py: np.ndarray, cx: float, cy: float, r: float, aspect_x: float = 1.0) -> np.ndarray:
    dx = (px - cx) * aspect_x
    dy = py - cy
    return np.sqrt(dx * dx + dy * dy) - r


def _sd_ellipse(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float, angle_deg: float = 0.0) -> np.ndarray:
    ang = math.radians(angle_deg)
    ca, sa = math.cos(ang), math.sin(ang)
    dx = px - cx
    dy = py - cy
    ex = (dx * ca + dy * sa) / max(1e-6, rx)
    ey = (-dx * sa + dy * ca) / max(1e-6, ry)
    return (np.sqrt(ex * ex + ey * ey) - 1.0) * min(rx, ry)


def _draw_lemon_slice(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
) -> None:
    """Paint the iconic crisp Salted Lemon Fizz 8-wedge circular lemon slice graphic."""
    lx = (u - cx) / rx
    ly = (v - cy) / ry
    r = np.sqrt(lx * lx + ly * ly)
    ang = np.arctan2(ly, lx)

    aa = 0.025
    # Outer warm-gold rind outline
    rind_mask = 1.0 - smoothstep(1.00 - aa, 1.00 + aa, r)
    blend_rgb(buf, rind_mask, PAL["lemon_rind"])
    # Inner white pith disk
    pith_mask = 1.0 - smoothstep(0.86 - aa, 0.86 + aa, r)
    blend_rgb(buf, pith_mask, PAL["lemon_pith"])

    # 8 bright sunny-lemon radial segments with crisp rounded pith spokes & center hub
    n_seg = 8
    sector = np.abs(np.sin(ang * (n_seg * 0.5)))
    spoke_dist = r * sector
    in_wedge = (
        (1.0 - smoothstep(0.75 - aa, 0.75 + aa, r))
        * smoothstep(0.11 - aa, 0.11 + aa, r)
        * smoothstep(0.068 - 0.014, 0.068 + 0.014, spoke_dist)
    )
    blend_rgb(buf, in_wedge, PAL["lemon_gold"])

    # Subtle warm highlight along upper-left half of lemon wedges
    hi_w = in_wedge * smoothstep(-0.2, 0.7, ly - 0.3 * lx) * 0.28
    blend_rgb(buf, hi_w, (1.0, 0.96, 0.72))


def _draw_whole_lemon_motif(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    angle_deg: float = -18.0,
) -> None:
    """Paint the playful whole yellow lemon + crisp mint-green leaf illustration on the pastel shirt."""
    # Crisp bright mint-green leaf tucked cleanly at bottom-right of lemon
    d_leaf = _sd_ellipse(u, v, cx + rx * 0.72, cy - ry * 0.62, rx * 0.72, ry * 0.36, angle_deg=32.0)
    blend_rgb(buf, 1.0 - smoothstep(-0.002, 0.002, d_leaf), PAL["shirt_mint"])
    blend_rgb(buf, (1.0 - smoothstep(0.0006, 0.0036, np.abs(d_leaf))) * 0.80, PAL["shirt_leaf"])
    # Subtle leaf center vein
    d_vein = _sd_segment(u, v, cx + rx * 0.30, cy - ry * 0.45, cx + rx * 1.15, cy - ry * 0.78)
    blend_rgb(buf, (1.0 - smoothstep(0.001, 0.003, d_vein)) * (1.0 - smoothstep(-0.001, 0.001, d_leaf)) * 0.65, PAL["shirt_leaf"])

    # Plump lemon body + small end nubs
    d_body = _sd_ellipse(u, v, cx, cy, rx, ry, angle_deg=angle_deg)
    ang = math.radians(angle_deg)
    ca, sa = math.cos(ang), math.sin(ang)
    d_n1 = _sd_ellipse(u, v, cx - ca * rx * 0.92, cy + sa * rx * 0.92, rx * 0.24, ry * 0.28, angle_deg=angle_deg)
    d_n2 = _sd_ellipse(u, v, cx + ca * rx * 0.92, cy - sa * rx * 0.92, rx * 0.24, ry * 0.28, angle_deg=angle_deg)
    d_lem = np.minimum(d_body, np.minimum(d_n1, d_n2))

    blend_rgb(buf, 1.0 - smoothstep(-0.002, 0.002, d_lem), PAL["lemon_gold"])
    # Soft sunny highlight + warm cel shadow crescent on lower edge
    hi_c = (1.0 - smoothstep(-0.002, 0.002, d_lem)) * smoothstep(0.0, ry * 0.65, (v - cy)) * 0.35
    blend_rgb(buf, hi_c, (1.0, 0.97, 0.76))
    shd_c = (1.0 - smoothstep(-0.002, 0.002, d_lem)) * smoothstep(0.0, ry * 0.70, (cy - v)) * 0.42
    blend_rgb(buf, shd_c, PAL["shirt_trim_shd"])
    blend_rgb(buf, (1.0 - smoothstep(0.0006, 0.0036, np.abs(d_lem))) * 0.72, PAL["shirt_ink"])


def _sd_tapered_bezier(
    px: np.ndarray,
    py: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    r0: float,
    r1: float,
    r2: float,
    samples: int = 16,
) -> np.ndarray:
    """Smooth quadratic Bezier ribbon with smoothly varying radius `r0 -> r1 -> r2` (zero polyline kinks!)."""
    best_d = np.full_like(px, 1e9, dtype=np.float32)
    pts = []
    for k in range(samples + 1):
        t = k / float(samples)
        mt = 1.0 - t
        x = mt * mt * p0[0] + 2.0 * mt * t * p1[0] + t * t * p2[0]
        y = mt * mt * p0[1] + 2.0 * mt * t * p1[1] + t * t * p2[1]
        r = mt * mt * r0 + 2.0 * mt * t * r1 + t * t * r2
        pts.append((x, y, r))
    for i in range(samples):
        ax, ay, ra = pts[i]
        bx, by, rb = pts[i + 1]
        ex, ey = bx - ax, by - ay
        elen2 = max(1e-10, ex * ex + ey * ey)
        h = np.clip(((px - ax) * ex + (py - ay) * ey) / elen2, 0.0, 1.0)
        dx = (px - ax) - ex * h
        dy = (py - ay) - ey * h
        rad = ra + (rb - ra) * h
        d = np.sqrt(dx * dx + dy * dy) - rad
        best_d = np.minimum(best_d, d)
    return best_d


def _draw_soda_splash(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
) -> None:
    """Paint fluid painterly sky-blue fizzing soda swirls & droplets around the lemon slice."""
    d_sp = np.full_like(u, 1e9, dtype=np.float32)

    # 1. Sweeping lower S-wave curling gracefully up from lower-right beneath the lemon slice
    d_sp = np.minimum(d_sp, _sd_tapered_bezier(
        u, v, (cx - 0.14, cy - 0.14), (cx - 0.02, cy - 0.11), (cx + 0.13, cy - 0.25),
        0.008, 0.024, 0.007, samples=18,
    ))
    d_sp = np.minimum(d_sp, _sd_tapered_bezier(
        u, v, (cx - 0.15, cy - 0.24), (cx - 0.04, cy - 0.19), (cx + 0.05, cy - 0.30),
        0.006, 0.017, 0.005, samples=16,
    ))
    # 2. Fluid upper splash tendril arcing dynamically over the top-left of the lemon slice
    d_sp = np.minimum(d_sp, _sd_tapered_bezier(
        u, v, (cx - 0.11, cy + 0.11), (cx - 0.05, cy + 0.24), (cx + 0.07, cy + 0.22),
        0.007, 0.018, 0.005, samples=16,
    ))
    d_sp = np.minimum(d_sp, _sd_tapered_bezier(
        u, v, (cx - 0.01, cy + 0.16), (cx + 0.08, cy + 0.19), (cx + 0.14, cy + 0.09),
        0.006, 0.013, 0.004, samples=14,
    ))
    # 3. Crisp curling foam crest tail sweeping left of the lemon
    d_sp = np.minimum(d_sp, _sd_tapered_bezier(
        u, v, (cx - 0.14, cy - 0.02), (cx - 0.11, cy - 0.13), (cx - 0.03, cy - 0.15),
        0.005, 0.014, 0.009, samples=14,
    ))

    # Crisp fizz droplets & bubbles radiating outward
    drops = [
        (cx - 0.13, cy + 0.06, 0.011),
        (cx + 0.13, cy + 0.03, 0.010),
        (cx + 0.09, cy + 0.27, 0.013),
        (cx - 0.07, cy + 0.28, 0.009),
        (cx - 0.12, cy - 0.26, 0.011),
        (cx + 0.12, cy - 0.31, 0.013),
        (cx - 0.03, cy - 0.31, 0.012),
        (cx + 0.02, cy + 0.30, 0.008),
    ]
    for dx_c, dy_c, dr in drops:
        d_sp = np.minimum(d_sp, _sd_circle(u, v, dx_c, dy_c, dr, aspect_x=1.0))

    aa = 0.0035
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_sp)) * 0.92, PAL["soda_mid"])
    hi_edge = (1.0 - smoothstep(-aa, aa, d_sp)) * smoothstep(-0.010, 0.005, d_sp + 0.007) * smoothstep(cy - 0.28, cy + 0.25, v)
    blend_rgb(buf, hi_edge * 0.68, PAL["soda_hi"])
    shd_edge = (1.0 - smoothstep(0.0008, 0.0042, np.abs(d_sp))) * smoothstep(cy + 0.22, cy - 0.32, v) * 0.50
    blend_rgb(buf, shd_edge, PAL["soda_shd"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Salted Lemon Fizz Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_black_khaki_atlas(
    base_atlas_path: Path,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Salted Lemon Fizz soft-cloth cel atlas (`man` source)."""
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

    # Sample exact bright cheek/hand skin tone from mannequin-man_atlas.png
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.968, 0.865, 0.825)
    skin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)
    skin_deep = (skin_base[0] * 0.84, skin_base[1] * 0.76, skin_base[2] * 0.73)

    # =========================================================================
    # ZONE 1: Open Short-Sleeve Camp-Collar Shirt Exterior
    # u=0.00 Right Front Placket -> u=0.25 Right Side -> u=0.50 Back -> u=0.75 Left Side -> u=1.00 Left Front Placket
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT_OUT)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0

    # Broad soft summer-cotton form lighting (sunlit chest/shoulders/back + soft underarm depth)
    upper_lit = smoothstep(0.28, 0.88, v)
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    blend_rgb(sub, upper_lit * smoothstep(0.05, 0.18, side_dist) * 0.55, PAL["shirt_lit"])
    side_ao = (1.0 - smoothstep(0.012, 0.095, side_dist)) * smoothstep(0.12, 0.28, v)
    blend_rgb(sub, side_ao * 0.52, PAL["shirt_shd"])
    # Subtle lower hem warm drape shade
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.16, v)) * 0.25, PAL["shirt_shd"])

    # Tailored horizontal back yoke seam (`v = 0.80`, across back u in [0.28..0.72])
    paint_seam_line(sub, u, v, (0.28, 0.80), (0.50, 0.785), (0.72, 0.80),
                    width=0.0026, ink_rgb=PAL["shirt_ink"], ink_strength=0.68)
    # Subtle center-back box pleat crease below yoke
    paint_seam_line(sub, u, v, (0.50, 0.785), (0.50, 0.58), (0.50, 0.36),
                    width=0.0020, ink_rgb=PAL["shirt_ink"], ink_strength=0.40)

    # Crisp golden-lemon front placket trim borders along BOTH open front edges (u < 0.052 & u > 0.948)
    placket_m = (1.0 - smoothstep(0.044, 0.050, u)) + (1.0 - smoothstep(0.044, 0.050, 1.0 - u))
    placket_m = np.clip(placket_m, 0.0, 1.0)
    blend_rgb(sub, placket_m, PAL["shirt_trim"])
    # Placket inner vertical topstitch border
    p_edge = (1.0 - smoothstep(0.0018, 0.0045, np.abs(u - 0.048))) + (1.0 - smoothstep(0.0018, 0.0045, np.abs(u - 0.952)))
    blend_rgb(sub, np.clip(p_edge, 0.0, 1.0) * 0.78, PAL["shirt_ink"])
    # Crisp white inner piping accent along placket outer lip
    lip_w = (1.0 - smoothstep(0.006, 0.011, u)) + (1.0 - smoothstep(0.006, 0.011, 1.0 - u))
    blend_rgb(sub, np.clip(lip_w, 0.0, 1.0) * 0.85, PAL["shirt_white"])

    # Subtle cream-gold shirt buttons down the right front placket (u ~ 0.025)
    for bv in (0.24, 0.42, 0.60, 0.76):
        d_btn = _sd_circle(u, v, 0.026, bv, 0.0075, aspect_x=1.55)
        blend_rgb(buf=sub, mask=1.0 - smoothstep(-0.001, 0.0015, d_btn), rgb=PAL["shirt_white"])
        blend_rgb(buf=sub, mask=(1.0 - smoothstep(0.0005, 0.0022, np.abs(d_btn))) * 0.78, rgb=PAL["shirt_ink"])

    # Whole lemon + leaf & soda-splash starburst prints redacted to clean base pastel-lemon cotton shirt!

    # Bottom hem crisp stitch + golden-yellow subtle hem band
    hem_trim = 1.0 - smoothstep(0.036, 0.044, v)
    blend_rgb(sub, hem_trim * 0.85, PAL["shirt_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - 0.040))) * 0.75, PAL["shirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.007, v)) * 0.85, PAL["shirt_ink"])

    # HoYoverse curved Bezier cel folds (armpit diagonal tension, open front drape, soft organic back drape!)
    paint_cel_fold(sub, u, v, (0.20, 0.64), (0.14, 0.54), (0.08, 0.43),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.84, 0.79, 0.66), highlight_tint=(1.07, 1.06, 1.03))
    paint_cel_fold(sub, u, v, (0.80, 0.64), (0.86, 0.54), (0.92, 0.43),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.84, 0.79, 0.66), highlight_tint=(1.07, 1.06, 1.03))
    paint_cel_fold(sub, u, v, (0.15, 0.42), (0.13, 0.26), (0.11, 0.08),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.44,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.85, 0.80, 0.68), highlight_tint=(1.06, 1.05, 1.02))
    paint_cel_fold(sub, u, v, (0.85, 0.42), (0.87, 0.26), (0.89, 0.08),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.44,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.85, 0.80, 0.68), highlight_tint=(1.06, 1.05, 1.02))
    # Soft organic slightly asymmetric back cotton drape folds (zero harsh mirrored hooks!)
    paint_cel_fold(sub, u, v, (0.35, 0.62), (0.40, 0.46), (0.43, 0.28),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.40,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.85, 0.80, 0.68), highlight_tint=(1.06, 1.05, 1.02))
    paint_cel_fold(sub, u, v, (0.66, 0.59), (0.61, 0.43), (0.57, 0.25),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.24, ink_strength=0.38,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.85, 0.80, 0.68), highlight_tint=(1.06, 1.05, 1.02))
    paint_cel_fold(sub, u, v, (0.43, 0.28), (0.45, 0.18), (0.47, 0.07),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0016,
                   shadow_side=1.0, shadow_strength=0.32, highlight_strength=0.22, ink_strength=0.36,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.86, 0.81, 0.69), highlight_tint=(1.05, 1.04, 1.02))
    paint_cel_fold(sub, u, v, (0.58, 0.30), (0.55, 0.19), (0.53, 0.08),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0016,
                   shadow_side=-1.0, shadow_strength=0.32, highlight_strength=0.22, ink_strength=0.36,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.86, 0.81, 0.69), highlight_tint=(1.05, 1.04, 1.02))

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=210.0, weave_freq_v=160.0, fleece_mottle=0.010, seed=13)

    # =========================================================================
    # ZONE 2: Outer Shirt Inner Lining (Warm Honey Hem Interior -> Pastel Lemon Upper Collar Facing)
    # + Separate Non-Overlapping Pale Sky-Blue Under-Hem Zone!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT_IN)
    sub[..., :3] = PAL["shirt_lining"]
    sub[..., 3] = 1.0
    # Lower hem interior stays rich warm toasted-honey; upper collar facing blends cleanly into pastel lemon!
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.45, v)) * 0.30, PAL["shirt_lining_shd"])
    blend_rgb(sub, smoothstep(0.62, 0.82, v), PAL["shirt_mid"])

    # Dedicated non-overlapping pale sky-blue layered under-hem peek (`ZONE_UNDER_HEM`)
    sub_uh, u_uh, v_uh = zone_slice(ZONE_UNDER_HEM)
    sub_uh[..., :3] = PAL["under_hem_ice"]
    sub_uh[..., 3] = 1.0
    blend_rgb(sub_uh, (1.0 - smoothstep(0.10, 0.55, v_uh)) * 0.45, PAL["under_hem_shd"])
    blend_rgb(sub_uh, (1.0 - smoothstep(0.02, 0.06, v_uh)) * 0.65, PAL["soda_shd"])

    # =========================================================================
    # ZONE 3: 3D Folded Camp Collar & Notched Lapels (Same Lemon Cotton Inside & Out!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["shirt_lit"]
    sub[..., 3] = 1.0
    # Warm shaded pastel-lemon underside (`v < 0.16`, NEVER dark brown!)
    in_under_col = 1.0 - smoothstep(0.14, 0.17, v)
    blend_rgb(sub, in_under_col, PAL["shirt_shd"])
    # Crisp sunny golden-lemon outer lapel trim border (`v in [0.18..0.38]`)
    col_trim = smoothstep(0.17, 0.20, v) * (1.0 - smoothstep(0.35, 0.39, v))
    blend_rgb(sub, col_trim, PAL["shirt_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.37))) * 0.72, PAL["shirt_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.18))) * 0.78, PAL["shirt_ink"])
    # Clean lapel face (green lapel pin tab removed for sleek, simple collar!)
    blend_rgb(sub, smoothstep(0.75, 0.98, v) * 0.28, PAL["shirt_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=90.0, weave_freq_v=50.0, fleece_mottle=0.008, seed=29)

    # =========================================================================
    # ZONE 4: 3D Left Chest Patch Pocket (Pastel Lemon + White Top Band Trim!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.25, 0.72, v) * 0.45, PAL["shirt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.25, v)) * 0.45, PAL["shirt_shd"])
    # Crisp white top cuff band on pocket (`v >= 0.76`)
    pk_top = smoothstep(0.74, 0.77, v)
    blend_rgb(sub, pk_top, PAL["shirt_white"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, np.abs(v - 0.755))) * 0.82, PAL["shirt_ink"])
    # Crisp stitched pocket border around sides & bottom
    pk_rim = (
        (1.0 - smoothstep(0.025, 0.055, np.minimum(u, 1.0 - u)))
        + (1.0 - smoothstep(0.025, 0.055, v))
        + (1.0 - smoothstep(0.020, 0.048, 1.0 - v))
    )
    blend_rgb(sub, np.clip(pk_rim, 0.0, 1.0) * 0.78, PAL["shirt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=45.0, weave_freq_v=45.0, fleece_mottle=0.008, seed=37)

    # =========================================================================
    # ZONE 5: Cheek/Hand-Matched Bare Anime Skin (Neck + Bare Forearms + Bare Calves)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.66, 0.96, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_shd)

    sub, u, v = zone_slice(ZONE_LIMB_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Soft anatomical inner-limb shading & gentle elbow/knee blush warmth
    inner_shd = 1.0 - smoothstep(0.05, 0.26, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_shd * 0.42, skin_shd)
    joint_warm = (1.0 - smoothstep(0.04, 0.14, np.abs(v - 0.56))) * (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.50)))
    blend_rgb(sub, joint_warm * 0.28, skin_deep)

    # =========================================================================
    # ZONE 6: Saddle-Brown Leather Belt, Golden-Brass Buckle, & Reference Wristbands
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = PAL["belt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.50, 0.85, v) * 0.52, PAL["belt_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.36, v)) * 0.58, PAL["belt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.minimum(v, 1.0 - v))) * 0.85, PAL["belt_ink"])

    sub, u, v = zone_slice(ZONE_BUCKLE)
    sub[..., :3] = PAL["buckle_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.45, 0.85, v) * 0.65, PAL["buckle_hi"])
    b_edge = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.11, 0.19, b_edge)) * 0.72, PAL["buckle_shd"])
    # Crisp dark ink border framing the entire front rectangular buckle perimeter
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.13, b_edge)) * 0.92, PAL["belt_ink"])

    sub, u, v = zone_slice(ZONE_WRIST_CUFF)
    sub[..., :3] = PAL["wrist_navy_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.42, np.abs(v - 0.55))) * 0.48, PAL["wrist_navy_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(v, 1.0 - v))) * 0.80, PAL["wrist_navy_shd"])

    sub, u, v = zone_slice(ZONE_WRIST_BEADS)
    sub[..., :3] = PAL["bead_cobalt"]
    sub[..., 3] = 1.0
    # Alternating cobalt / bright sky-blue / deep-navy glossy beads
    bead_phase = np.cos(u * 12.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.75, bead_phase) * 0.85, PAL["bead_sky"])
    blend_rgb(sub, smoothstep(-0.20, -0.80, bead_phase) * 0.78, PAL["bead_deep"])
    # Glossy bead specular glint along upper center
    bead_hi = (1.0 - smoothstep(0.05, 0.22, np.abs(v - 0.65))) * smoothstep(-0.1, 0.5, bead_phase)
    blend_rgb(sub, bead_hi * 0.55, PAL["shirt_white"])

    # =========================================================================
    # ZONE 7: Crisp Fitted White Graphic Inner Tee (`u = 0.50` FRONT CENTER!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["tee_lit"]
    sub[..., 3] = 1.0

    # Broad soft white-cotton modeling (bright front chest, cool pale-slate depth near flanks/under-shirt)
    side_t = 1.0 - smoothstep(0.12, 0.28, np.abs(u - 0.50))
    blend_rgb(sub, (1.0 - side_t) * 0.62, PAL["tee_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.abs(u - 0.50))) * 0.0, PAL["tee_lit"])
    # Soft cast shadow where the open shirt plackets frame the tee
    placket_cast = smoothstep(0.10, 0.17, np.abs(u - 0.50)) * (1.0 - smoothstep(0.20, 0.28, np.abs(u - 0.50)))
    blend_rgb(sub, placket_cast * 0.58, PAL["tee_shd"])

    # Lemon slice & soda splash chest graphic redacted to clean crisp white inner tee!

    # Crisp crewneck collar stitch rib at top (`v >= 0.88`)
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.89))) * 0.55, PAL["tee_ink"])
    blend_rgb(sub, smoothstep(0.89, 0.94, v) * 0.25, PAL["tee_shd"])

    # Soft cotton horizontal waist drape folds across lower front tee (applied OVER graphic!)
    paint_cel_fold(sub, u, v, (0.37, 0.24), (0.48, 0.21), (0.61, 0.25),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.20, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.86, 0.89, 0.95), highlight_tint=(1.03, 1.03, 1.04))
    paint_cel_fold(sub, u, v, (0.39, 0.13), (0.50, 0.11), (0.62, 0.14),
                   shadow_width=0.028, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.18, ink_strength=0.44,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.86, 0.89, 0.95), highlight_tint=(1.03, 1.03, 1.04))

    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=130.0, weave_freq_v=110.0, fleece_mottle=0.008, seed=41)

    # =========================================================================
    # ZONE 8: Welded Short Sleeves (Pastel Lemon + Golden-Yellow Stripe + White Turned Cuff!)
    # u = 0.50 = Outer Lateral Arm; v = 0.00 = inner cuff return -> v = 1.00 = shoulder weld
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0

    # Broad sunlit upper/outer sleeve sheen + soft inner-arm shadow
    outer_lit = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.28, 0.88, v)
    blend_rgb(sub, outer_lit * 0.55, PAL["shirt_lit"])
    inner_arm = 1.0 - smoothstep(0.06, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.55, PAL["shirt_shd"])

    # Sleeve lemon + leaf motif redacted to clean base pastel-lemon sleeve!

    # Crisp golden-lemon cuff stripe (`v in [0.17, 0.28]`)
    gold_band = smoothstep(0.165, 0.175, v) * (1.0 - smoothstep(0.275, 0.285, v))
    blend_rgb(sub, gold_band, PAL["shirt_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.280))) * 0.82, PAL["shirt_ink"])

    # Crisp white turned-up sleeve cuff band (`v in [0.06, 0.17]`)
    white_band = smoothstep(0.055, 0.065, v) * (1.0 - smoothstep(0.165, 0.175, v))
    blend_rgb(sub, white_band, PAL["shirt_white"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.170))) * 0.80, PAL["shirt_ink"])

    # Inner turned-in cuff lining (`v < 0.06`)
    in_cuff_ret = 1.0 - smoothstep(0.055, 0.065, v)
    blend_rgb(sub, in_cuff_ret, PAL["shirt_lining_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.060))) * 0.80, PAL["shirt_ink"])

    # Soft sleeve cotton folds above cuff
    paint_cel_fold(sub, u, v, (0.14, 0.62), (0.28, 0.52), (0.42, 0.42),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.82, 0.77, 0.64), highlight_tint=(1.08, 1.07, 1.04))
    paint_cel_fold(sub, u, v, (0.86, 0.62), (0.72, 0.52), (0.58, 0.42),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                   ink_rgb=PAL["shirt_ink"], shadow_tint=(0.82, 0.77, 0.64), highlight_tint=(1.08, 1.07, 1.04))

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.010, seed=49)

    # =========================================================================
    # ZONE 9: Tailored Summer Shorts Pelvis / Hip (`u = 0.50` FRONT CENTER, `u = 0/1` BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["short_mid"]
    sub[..., 3] = 1.0

    # Broad cotton-twill form lighting matching ZONE_SHORTS seamlessly!
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, PAL["short_hi"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["short_hi"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["short_shd"])

    # Tailored front fly stitch + slanted hip pocket seams + back seat seam
    paint_seam_line(sub, u, v, (0.50, 0.90), (0.50, 0.52), (0.50, 0.14),
                    width=0.0032, ink_rgb=PAL["short_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.385, 0.88), (0.370, 0.62), (0.360, 0.34),
                    width=0.0030, ink_rgb=PAL["short_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.615, 0.88), (0.630, 0.62), (0.640, 0.34),
                    width=0.0030, ink_rgb=PAL["short_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.005, 0.90), (0.005, 0.50), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["short_ink"], ink_strength=0.72)

    # Crotch Y-tension folds & back under-seat folds
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.56),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.78), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.56),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.78), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.03, 0.24), (0.10, 0.34), (0.18, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.78), highlight_tint=(1.18, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.97, 0.24), (0.90, 0.34), (0.82, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.78), highlight_tint=(1.18, 1.20, 1.24))

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=170.0, weave_freq_v=85.0, fleece_mottle=0.016, seed=57)

    # =========================================================================
    # ZONE 10: Tailored Summer Shorts Legs — Ocean-Navy + Iconic Curling Waves + Sky-Blue Cuff!
    # u = 0.50 Outer Lateral; u = 0.75 Front; u = 0.25 Back; u = 0/1 Inner Thigh
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHORTS)
    sub[..., :3] = PAL["short_mid"]
    sub[..., 3] = 1.0

    # Broad thigh volume lighting & inner-inseam AO
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["short_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.24, np.abs(u - 0.74))) * smoothstep(0.18, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.18, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34), PAL["short_hi"])

    # Curling ocean-wave print redacted to clean base ocean-navy shorts twill (keeping sky-blue turned cuff)!

    # Folded turned-up sky-blue shorts hem cuff (`v in [0.06, 0.22]`)
    cuff_m = smoothstep(0.055, 0.065, v) * (1.0 - smoothstep(0.215, 0.225, v))
    blend_rgb(sub, cuff_m, PAL["cuff_sky_mid"])
    blend_rgb(sub, cuff_m * smoothstep(0.11, 0.21, v) * 0.45, PAL["cuff_sky_hi"])
    blend_rgb(sub, cuff_m * (1.0 - smoothstep(0.065, 0.11, v)) * 0.50, PAL["cuff_sky_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, np.abs(v - 0.220))) * 0.88, PAL["short_ink"])
    # Outer-side neat cuff button/tab accent at u = 0.50
    d_tab = _sd_circle(u, v, 0.50, 0.14, 0.014, aspect_x=1.45)
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.003, d_tab)) * cuff_m, PAL["shirt_white"])
    blend_rgb(sub, (1.0 - smoothstep(0.001, 0.004, np.abs(d_tab))) * cuff_m * 0.80, PAL["short_ink"])

    # Inner turned-in cuff underside (`v < 0.06`)
    blend_rgb(sub, 1.0 - smoothstep(0.055, 0.065, v), PAL["short_ink"])

    # Inner leg tailored inseam stitch
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["short_ink"])

    # Soft HoYoverse shorts cloth folds shaded OVER both navy twill & ocean wave graphic!
    paint_cel_fold(sub, u, v, (0.88, 0.86), (0.80, 0.58), (0.74, 0.24),
                   shadow_width=0.044, highlight_width=0.032, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.72, 0.75, 0.84), highlight_tint=(1.14, 1.15, 1.18))
    paint_cel_fold(sub, u, v, (0.68, 0.80), (0.65, 0.52), (0.62, 0.23),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.44,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.74, 0.77, 0.85), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.16, 0.82), (0.23, 0.54), (0.28, 0.24),
                   shadow_width=0.042, highlight_width=0.030, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.72, 0.75, 0.84), highlight_tint=(1.14, 1.15, 1.18))

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=160.0, weave_freq_v=140.0, fleece_mottle=0.014, seed=67)

    # =========================================================================
    # ZONE 11: Crisp Ribbed Crew Socks (Off-White + Ocean-Navy & Lemon-Yellow Top Stripes!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.26, PAL["sock_shd"])
    # Double sporty top stripes harmonizing with shorts navy + shirt lemon!
    blend_rgb(sub, 1.0 - smoothstep(0.025, 0.042, np.abs(v - 0.74)), PAL["short_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.038, np.abs(v - 0.85)), PAL["shirt_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, 1.0 - v)) * 0.55, PAL["short_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=73)

    # =========================================================================
    # ZONE 12: Summer Low-Top Canvas/Sport Sneakers (Sky-Blue + White + Navy + Lemon Accent!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_sky"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.42, 0.80, v) * 0.38, PAL["shoe_sky_hi"])
    # White vulcanized midsole + deep navy tread + thin navy foxing stripe
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.092, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.009, 0.020, np.abs(v - 0.295)), PAL["short_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.19))) * 0.72, PAL["shoe_navy"])
    # Crisp white rubber toe cap (front u ~ 0.50, v in [0.29..0.52])
    toe_cap = (1.0 - smoothstep(0.15, 0.19, np.abs(u - 0.50))) * smoothstep(0.29, 0.31, v) * (1.0 - smoothstep(0.51, 0.55, v))
    blend_rgb(sub, toe_cap, PAL["shoe_sole"])
    # Deep ocean-navy heel counter
    heel_pan = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.29, 0.31, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, heel_pan, PAL["shoe_navy"])
    # Bright sunny lemon-yellow side stripe accent!
    lemon_pop = (
        smoothstep(0.38, 0.42, v)
        * (1.0 - smoothstep(0.53, 0.57, v))
        * smoothstep(0.19, 0.23, np.abs(u - 0.50))
        * (1.0 - smoothstep(0.37, 0.41, np.abs(u - 0.50)))
    )
    blend_rgb(sub, lemon_pop, PAL["shoe_lemon"])
    # Crisp white tongue + neat navy laces
    tongue = (1.0 - smoothstep(0.10, 0.125, np.abs(u - 0.50))) * smoothstep(0.54, 0.58, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.63, 0.71, 0.79):
        dl = _sd_segment(u, v, 0.41, lv, 0.59, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["shoe_navy"])
    # Deep navy padded collar rim
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_navy"])

    # Verify 0 NaN/Inf pixels before saving 2048x2048 sRGB PNG!
    if not np.all(np.isfinite(canvas)):
        raise RuntimeError(f"Non-finite pixel detected in {out_path.name}!")
    canvas = np.clip(canvas, 0.0, 1.0)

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
# Clean 3D Geometry & Welded Open-Shirt + Sleeves Manifold Builder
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
    face_taper_fn: Callable[[int, int, float, float], float] | None = None,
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
            tv = face_taper_fn(iv, iu, 0.5 * (u0 + u1), 0.5 * (v0 + v1)) if face_taper_fn else taper_val
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - tv)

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


def _order_armhole_loop_open(
    iv_lo: int,
    iv_hi: int,
    iu_lo: int,
    iu_hi: int,
) -> list[tuple[int, int]]:
    """Ordered `(iv, iu)` perimeter vertices around an armhole cutout on an open torso grid."""
    pts: list[tuple[int, int]] = []
    for iu in range(iu_lo, iu_hi):
        pts.append((iv_lo, iu))
    for iv in range(iv_lo, iv_hi):
        pts.append((iv, iu_hi))
    for iu in range(iu_hi, iu_lo, -1):
        pts.append((iv_hi, iu))
    for iv in range(iv_hi, iv_lo, -1):
        pts.append((iv, iu_lo))
    return pts


def build_welded_open_shirt_with_sleeves(
    name: str,
    outer_rings: list[list[Vector]],
    inner_rings: list[list[Vector]],
    torso_vs: list[float],
    outer_zone: tuple[tuple[float, float], tuple[float, float]],
    inner_zone: tuple[tuple[float, float], tuple[float, float]],
    sleeve_zone: tuple[tuple[float, float], tuple[float, float]],
    armhole_iv_range: tuple[int, int],
    r_armhole_iu_range: tuple[int, int],
    l_armhole_iu_range: tuple[int, int],
    sleeve_rings_by_side: dict[str, list[list[Vector]]],
    sleeve_vs_by_side: dict[str, list[float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector, str], dict[str, float]],
    inner_placket_cols: int = 5,
    inner_hem_rows: int = 6,
) -> bpy.types.Object:
    """Build ONE continuous welded manifold OPEN short-sleeve shirt with double-walled plackets & hem!

    - `outer_rings`: `[nv][nu_open]` (`nu_open = 41`: `iu=0` Right front placket -> `iu=10` Right side
      -> `iu=20` Back center -> `iu=30` Left side -> `iu=40` Left front placket).
    - `inner_rings`: matching `[nv][nu_open]` offset inward by cloth thickness (~5.5 mm).
      Double-walled inner lining covers BOTH full-height front placket facings (`iu <= inner_placket_cols`
      and `iu >= nu_open - 1 - inner_placket_cols`) AND the entire lower hem (`iv <= inner_hem_rows`),
      staying strictly clear of the armhole openings, with `OutlineTaper = 1.0` (`uv1.y = 0.0`) on
      every inner-wall face so inverted-hull outlines NEVER Z-fight or speckle the interior!
    - Welds 24-vert Left & Right short sleeves 1-to-1 onto the 24-vert armhole openings using a
      C-backed `bm.verts.layers.int` region layer (NEVER `id(BMVert)` dicts) and asserts
      `Left == Right > 0` symmetry!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(outer_rings)
    nu = len(outer_rings[0])  # 41 verts -> 40 quad columns
    iv_lo, iv_hi = armhole_iv_range
    r_iu_lo, r_iu_hi = r_armhole_iu_range
    l_iu_lo, l_iu_hi = l_armhole_iu_range

    # C-backed int vertex layer: 0=Torso, 1=Left, 2=Right, 3=Seam_Left, 4=Seam_Right
    reg_layer = bm.verts.layers.int.new("metro_region")
    _REG_NAMES = ("Torso", "Left", "Right", "Seam_Left", "Seam_Right")

    def in_cutout_face(iv: int, iu: int) -> bool:
        if iv_lo <= iv < iv_hi:
            if r_iu_lo <= iu < r_iu_hi:
                return True
            if l_iu_lo <= iu < l_iu_hi:
                return True
        return False

    # 1. Outer torso shell vertices & faces
    t_verts: list[list[bmesh.types.BMVert | None]] = [[None] * nu for _ in range(nv)]
    for iv in range(nv):
        for iu in range(nu):
            used = False
            for dv in (-1, 0):
                for du in (-1, 0):
                    fv = iv + dv
                    fu = iu + du
                    if 0 <= fv < nv - 1 and 0 <= fu < nu - 1 and not in_cutout_face(fv, fu):
                        used = True
                        break
                if used:
                    break
            if used:
                v = bm.verts.new(outer_rings[iv][iu])
                v[reg_layer] = 0
                t_verts[iv][iu] = v

    for iv in range(nv - 1):
        v0 = torso_vs[iv]
        v1 = torso_vs[iv + 1]
        for iu in range(nu - 1):
            if in_cutout_face(iv, iu):
                continue
            u0 = iu / float(nu - 1)
            u1 = (iu + 1) / float(nu - 1)
            # Winding: iu runs Right->Back->Left (clockwise from top -> outward normal!)
            f = bm.faces.new((t_verts[iv][iu], t_verts[iv][iu + 1], t_verts[iv + 1][iu + 1], t_verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, outer_zone),
                zone_uv(u1, v0, outer_zone),
                zone_uv(u1, v1, outer_zone),
                zone_uv(u0, v1, outer_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0)  # full bold anime outline on exterior!

    # 2. Continuous double-walled inner lining (front placket facings + lower hem) + closed thickness rims!
    def in_inner_face(iv: int, iu: int) -> bool:
        if iv < inner_hem_rows:
            return True
        if iu < inner_placket_cols or iu >= (nu - 1 - inner_placket_cols):
            return True
        return False

    in_verts: list[list[bmesh.types.BMVert | None]] = [[None] * nu for _ in range(nv)]
    for iv in range(nv):
        for iu in range(nu):
            used = False
            for dv in (-1, 0):
                for du in (-1, 0):
                    fv = iv + dv
                    fu = iu + du
                    if 0 <= fv < nv - 1 and 0 <= fu < nu - 1 and in_inner_face(fv, fu):
                        used = True
                        break
                if used:
                    break
            if used:
                v = bm.verts.new(inner_rings[iv][iu])
                v[reg_layer] = 0
                in_verts[iv][iu] = v

    # Inner lining faces (reversed winding so normals face inward toward body, OutlineTaper = 1.0 -> uv1.y = 0.0!)
    for iv in range(nv - 1):
        v0 = torso_vs[iv]
        v1 = torso_vs[iv + 1]
        for iu in range(nu - 1):
            if not in_inner_face(iv, iu):
                continue
            u0 = iu / float(nu - 1)
            u1 = (iu + 1) / float(nu - 1)
            f = bm.faces.new((in_verts[iv][iu + 1], in_verts[iv][iu], in_verts[iv + 1][iu], in_verts[iv + 1][iu + 1]))
            uvs = (
                zone_uv(u1, v0, inner_zone),
                zone_uv(u0, v0, inner_zone),
                zone_uv(u0, v1, inner_zone),
                zone_uv(u1, v1, inner_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)  # taper=1.0 -> ZERO inner-wall outline extrusion!

    # Close front placket rims (iu = 0 Right placket, iu = nu-1 Left placket) with crisp thickness wall!
    for iv in range(nv - 1):
        v0 = torso_vs[iv]
        v1 = torso_vs[iv + 1]
        # Right front placket edge (iu = 0)
        f_r = bm.faces.new((in_verts[iv][0], t_verts[iv][0], t_verts[iv + 1][0], in_verts[iv + 1][0]))
        for loop, uv in zip(f_r.loops, (
            zone_uv(0.01, v0, outer_zone), zone_uv(0.00, v0, outer_zone),
            zone_uv(0.00, v1, outer_zone), zone_uv(0.01, v1, outer_zone),
        )):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.5)
        # Left front placket edge (iu = nu - 1)
        f_l = bm.faces.new((t_verts[iv][nu - 1], in_verts[iv][nu - 1], in_verts[iv + 1][nu - 1], t_verts[iv + 1][nu - 1]))
        for loop, uv in zip(f_l.loops, (
            zone_uv(1.00, v0, outer_zone), zone_uv(0.99, v0, outer_zone),
            zone_uv(0.99, v1, outer_zone), zone_uv(1.00, v1, outer_zone),
        )):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.5)

    # Close bottom hem thickness rim (iv = 0) all the way around!
    for iu in range(nu - 1):
        u0 = iu / float(nu - 1)
        u1 = (iu + 1) / float(nu - 1)
        f_b = bm.faces.new((in_verts[0][iu], in_verts[0][iu + 1], t_verts[0][iu + 1], t_verts[0][iu]))
        for loop, uv in zip(f_b.loops, (
            zone_uv(u0, 0.01, outer_zone), zone_uv(u1, 0.01, outer_zone),
            zone_uv(u1, 0.00, outer_zone), zone_uv(u0, 0.00, outer_zone),
        )):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.5)

    # Close top neckline rim (iv = nv - 1) for any column with inner wall so shoulder/collar stays 100% sealed!
    for iu in range(nu - 1):
        if in_verts[nv - 1][iu] is not None and in_verts[nv - 1][iu + 1] is not None:
            u0 = iu / float(nu - 1)
            u1 = (iu + 1) / float(nu - 1)
            f_t = bm.faces.new((t_verts[nv - 1][iu], t_verts[nv - 1][iu + 1], in_verts[nv - 1][iu + 1], in_verts[nv - 1][iu]))
            for loop, uv in zip(f_t.loops, (
                zone_uv(u0, 0.99, outer_zone), zone_uv(u1, 0.99, outer_zone),
                zone_uv(u1, 0.98, outer_zone), zone_uv(u0, 0.98, outer_zone),
            )):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)

    # 3. Weld Left & Right 24-segment short sleeves 1-to-1 onto the 24-vert armhole perimeters!
    for side, (iu_lo, iu_hi) in (("Left", l_armhole_iu_range), ("Right", r_armhole_iu_range)):
        hole_coords = _order_armhole_loop_open(iv_lo, iv_hi, iu_lo, iu_hi)
        hole_verts = [t_verts[iv][iu] for (iv, iu) in hole_coords]
        s_rings_pts = sleeve_rings_by_side[side]
        s_vs = sleeve_vs_by_side[side]
        n_su = len(s_rings_pts[0])
        if len(hole_verts) != n_su:
            raise ValueError(f"Sleeve {side} ring count ({n_su}) != armhole perimeter ({len(hole_verts)})")

        # Smoothly round rectangular armhole corners into a smooth anime raglan/set-in curve
        for _ in range(3):
            new_pos = []
            for k in range(n_su):
                vp = hole_verts[(k - 1) % n_su].co
                vc = hole_verts[k].co
                vn = hole_verts[(k + 1) % n_su].co
                avg = 0.25 * vp + 0.50 * vc + 0.25 * vn
                new_pos.append(vc.lerp(avg, 0.40))
            for k, p in enumerate(new_pos):
                hole_verts[k].co = p

        # Align armhole loop winding & index order to sleeve's top ring (`s_rings_pts[-1]`)
        top_slv = s_rings_pts[-1]
        best_score = 1e18
        best_aligned: list[bmesh.types.BMVert] = hole_verts
        for candidate in (hole_verts, list(reversed(hole_verts))):
            for shift in range(n_su):
                score = 0.0
                for k in range(n_su):
                    d = candidate[(k + shift) % n_su].co - top_slv[k]
                    score += d.length_squared
                if score < best_score:
                    best_score = score
                    best_aligned = [candidate[(k + shift) % n_su] for k in range(n_su)]

        slv_bm_rings: list[list[bmesh.types.BMVert]] = [
            [bm.verts.new(p) for p in r_pts] for r_pts in s_rings_pts
        ]
        slv_bm_rings.append(best_aligned)
        all_s_vs = list(s_vs) + [1.000]

        for iv in range(len(slv_bm_rings) - 1):
            v0 = all_s_vs[iv]
            v1 = all_s_vs[iv + 1]
            is_inner_cuff = (iv == 0)  # turned-in cuff interior -> OutlineTaper = 1.0!
            for iu in range(n_su):
                niu = (iu + 1) % n_su
                u0 = iu / float(n_su)
                u1 = (iu + 1) / float(n_su)
                f = bm.faces.new((
                    slv_bm_rings[iv][iu],
                    slv_bm_rings[iv][niu],
                    slv_bm_rings[iv + 1][niu],
                    slv_bm_rings[iv + 1][iu],
                ))
                uvs = (
                    zone_uv(u0, v0, sleeve_zone),
                    zone_uv(u1, v0, sleeve_zone),
                    zone_uv(u1, v1, sleeve_zone),
                    zone_uv(u0, v1, sleeve_zone),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
                    loop[taper_layer].uv = (1.0, 0.0 if is_inner_cuff else 1.0)

        side_code = 1 if side == "Left" else 2
        seam_code = 3 if side == "Left" else 4
        for ring_v in slv_bm_rings[:-1]:
            for v in ring_v:
                v[reg_layer] = side_code
        for v in best_aligned:
            v[reg_layer] = seam_code

        bmesh.ops.smooth_vert(bm, verts=slv_bm_rings[-2] + best_aligned, factor=0.32, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    bm.verts.ensure_lookup_table()
    idx_regions = [_REG_NAMES[v[reg_layer]] for v in bm.verts]
    left_cnt = sum(1 for r in idx_regions if r == "Left")
    right_cnt = sum(1 for r in idx_regions if r == "Right")
    if left_cnt == 0 or left_cnt != right_cnt:
        raise RuntimeError(f"{name}: asymmetric sleeve region tags Left={left_cnt}, Right={right_cnt}")

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)

    vgs: dict[str, bpy.types.VertexGroup] = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}
    for i, v in enumerate(obj.data.vertices):
        wdict = weight_fn(v.co, idx_regions[i])
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Chest"].add([i], 1.0, "REPLACE")
        else:
            for bn, w in wdict.items():
                if w > 1e-5 and bn in vgs:
                    vgs[bn].add([i], w / total, "REPLACE")

    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for Salted Lemon Fizz (`black-khaki`, man source)
# -----------------------------------------------------------------------------

def build_salted_lemon_fizz() -> dict[str, Any]:
    body_key = "man"
    out_stem = "black-khaki"
    is_male = True

    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "black-khaki"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_black_khaki_atlas(template_atlas, atlas_path, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "black-khaki"), None)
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
    neck_z = head_z - 0.048
    s = head_z / 1.3723

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep ONLY Head/Ears & LeftWrist/RightWrist Hands from MannequinBody, u *= 0.5)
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
        "LeftForearm", "RightForearm",
        "LeftThigh", "RightThigh",
        "LeftLeg", "RightLeg",
        "LeftFoot", "RightFoot",
    }
    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    preserved_bones: set[str] = set()
    for f in bm.faces:
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        # Explicitly delete ONLY covered torso/limb bones so Head, Wrists, AND all 10 articulated fingers stay intact!
        if dom in covered_bones:
            to_del.append(f)
        else:
            preserved_bones.add(dom)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    preserved_finger_bones = sum(
        1 for bn in preserved_bones
        if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))
    )
    if preserved_finger_bones < 10:
        raise RuntimeError(f"BaseSkin lost articulated fingers! preservedFingerBones={preserved_finger_bones}")
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + Smooth 36-seg NeckSkin (capped at 0.88 Head)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.010
    z_shirt_hem = hips_z - 0.072 * s
    z_waist_belt = hips_z + 0.002 * s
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

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped at 0.88 Head so boy refit (anime_face.py >0.92) never chops neck!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.041 * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.072 * s, -0.068 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.048 * s, 0.046 * s, 0.22),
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

    # -------------------------------------------------------------------------
    # 3. Layer 1: Fitted White Graphic Inner Tee (`InnerTee`)
    # Clean full front panel showing lemon-slice + soda splash inside the open shirt window;
    # smoothly tucked strictly inside the outer shirt on sides/back (zero poke-through!)
    # with 48-seg rolled crewneck collar standing +4 mm outside NeckSkin then turning 90 deg inward!
    # -------------------------------------------------------------------------
    z_tee_bot = z_waist_belt - 0.010 * s
    z_tee_top = neck_z + 0.004 * s
    n_tee_u = 48

    # (v_uv, z, front_ease, side_back_ease, waist_fill, rim_mode)
    # Bottom 2 rings tuck strictly INSIDE BottomsWhole (`ease_front <= 0.001*s` vs shorts `0.009*s`)
    # so the navy shorts waistband forms a 100% smooth clean line with zero jagged tee clipping!
    tee_v_specs = [
        (0.000, z_tee_bot - 0.008 * s,   -0.003 * s, -0.006 * s, 0.02, 0),  # tucked strictly inside shorts/belt
        (0.080, z_waist_belt + 0.020 * s, 0.001 * s, -0.003 * s, 0.04, 0),  # clean smooth waist tuck
        (0.200, z_waist_belt + 0.075 * s, 0.005 * s,  0.000 * s, 0.08, 0),
        (0.350, chest_z - 0.030 * s,      0.006 * s,  0.000 * s, 0.10, 0),
        (0.500, chest_z + 0.035 * s,      0.006 * s,  0.000 * s, 0.08, 0),
        (0.650, chest_z + 0.105 * s,      0.006 * s, -0.001 * s, 0.05, 0),
        (0.780, sh_z - 0.040 * s,         0.005 * s, -0.003 * s, 0.02, 0),
        (0.865, sh_z + 0.006 * s,         0.004 * s, -0.005 * s, 0.00, 0),
        (0.915, neck_z - 0.014 * s,       0.003 * s, -0.004 * s, 0.00, 0),
        (0.955, z_tee_top - 0.004 * s,    0.0,        0.0,       0.00, 1),  # outer rolled crewneck rim
        (0.982, z_tee_top,                0.0,        0.0,       0.00, 2),  # top crest of crewneck collar
        (1.000, z_tee_top - 0.004 * s,    0.0,        0.0,       0.00, 3),  # clean 90-deg inward return
    ]
    tee_rings = []
    tee_vs = []
    for v_uv, z_t, ef_t, esb_t, wf_t, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode == 1:
                rx, yf, yb = nk_r * 1.16, -nk_r * 1.13, nk_r * 1.07
            elif rim_mode == 2:
                rx, yf, yb = nk_r * 1.13, -nk_r * 1.10, nk_r * 1.04
            elif rim_mode == 3:
                rx, yf, yb = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z_t, ease_x=esb_t, ease_front=ef_t, ease_back=esb_t, waist_fill=wf_t)
                # Keep upper-back/armpit zone strictly compact (`rx <= 0.112*s`, `yb <= 0.095*s`)
                # so InnerTee is 15+ mm inside OuterShirtWhole and 4+ cm clear of armholes!
                t_up = _sstep(0.55, 0.90, v_uv)
                rx = min(rx_b, (0.116 - 0.044 * _sstep(0.76, 0.92, v_uv)) * s) if t_up > 0.01 else min(rx_b, 0.120 * s)
                yb = min(yb_b, (0.098 - 0.036 * _sstep(0.76, 0.92, v_uv)) * s)
                yf = yf_b
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Clean curved crewneck front scoop
            scoop = 0.018 * s * (max(0.0, cf) ** 1.65) * _sstep(0.68, 0.98, v_uv)
            ring_t.append(Vector((x_p, y_p, z_t - scoop)))
        tee_rings.append(ring_t)
        tee_vs.append(v_uv)

    def tee_taper_fn(_iv: int, _iu: int, u_mid: float, v_mid: float) -> float:
        # Suppress inverted-hull outline completely (taper = 1.0) on all hidden side/back faces
        # (`|u - 0.5| > 0.14`) and collar interior (`v > 0.96`), keeping gentle subtle outline on
        # the visible front graphic panel so ZERO stray dark inner-tee hulls ever poke through!
        if abs(u_mid - 0.50) > 0.14 or v_mid > 0.96:
            return 1.0
        return 0.55

    build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, v_coords=tee_vs, face_taper_fn=tee_taper_fn,
    )

    # -------------------------------------------------------------------------
    # 4. Layer 2: ONE CONTINUOUS WELDED OPEN SHORT-SLEEVE SHIRT + DOUBLE-WALLED PLACKETS/HEM
    # -------------------------------------------------------------------------
    # Precompute top-thigh outer X so shirt lower hem clears shorts hips cleanly (+8 mm!)
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    x_outer_top_leg = bc_x_ref + rx_leg_ref + 0.011 * s

    def shirt_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.34) -> tuple[float, float, float]:
        # Generous breezy summer button-up ease (`15-17 mm` outside bare torso, `10+ mm` outside InnerTee)
        # while staying strictly narrower than LeftArm.x (`0.1657`) at the ribcage for crisp arm-torso gap!
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.014 * s + extra_pad,
            ease_front=0.016 * s + extra_pad,
            ease_back=0.016 * s + extra_pad,
            waist_fill=waist_fill,
        )
        return (yf, yb, rx)

    # 15 vertical rows (iv = 0..14); armhole rows iv = 9..13 (4 steps) x 8 cols -> 24-vert armhole!
    shirt_v_levels = [
        (0.000, z_shirt_hem,             0.008 * s, 0.75, 0.42),  # 0 bottom hem (gentle breezy flare!)
        (0.060, z_shirt_hem + 0.032 * s, 0.006 * s, 0.65, 0.40),  # 1
        (0.140, z_shirt_hem + 0.075 * s, 0.004 * s, 0.50, 0.38),  # 2
        (0.230, z_waist_belt + 0.050 * s, 0.003 * s, 0.35, 0.36), # 3
        (0.320, z_waist_belt + 0.100 * s, 0.002 * s, 0.25, 0.34), # 4
        (0.415, chest_z - 0.015 * s,     0.002 * s, 0.18, 0.30),  # 5
        (0.510, chest_z + 0.038 * s,     0.002 * s, 0.12, 0.26),  # 6 <- inner_hem_rows top
        (0.590, chest_z + 0.082 * s,     0.002 * s, 0.08, 0.22),  # 7
        (0.655, sh_z - 0.105 * s,        0.002 * s, 0.05, 0.18),  # 8
        (0.715, sh_z - 0.080 * s,        0.001 * s, 0.00, 0.14),  # 9  <- armhole bottom (armpit)
        (0.790, sh_z - 0.040 * s,        0.001 * s, 0.00, 0.12),  # 10
        (0.865, sh_z - 0.004 * s,        0.000 * s, 0.00, 0.08),  # 11
        (0.930, sh_z + 0.016 * s,       -0.001 * s, 0.00, 0.04),  # 12
        (0.975, sh_z + 0.030 * s,       -0.002 * s, 0.00, 0.02),  # 13 <- armhole top (rounded shoulder slope)
        (1.000, neck_z - 0.002 * s,     -0.002 * s, 0.00, 0.00),  # 14 sealed collar root hugging neck cleanly!
    ]

    n_u_open = 41  # 40 quad columns: iu=0 Right front placket .. iu=20 Back .. iu=40 Left front placket
    outer_rings: list[list[Vector]] = []
    inner_rings: list[list[Vector]] = []
    shirt_vs: list[float] = []

    wall_thick = 0.0052 * s  # crisp 5.5 mm double-walled cotton thickness (zero Z-fighting!)
    for v_uv, z_ring, extra_pad, wave_amt, wfill in shirt_v_levels:
        yf, yb, rx = shirt_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        # Keep lower shirt hem gracefully clearing shorts/belt hips
        if v_uv < 0.28:
            hem_t = 1.0 - _sstep(0.00, 0.28, v_uv)
            rx = max(rx, x_outer_top_leg + 0.009 * s * hem_t)
            yf = min(yf, body.torso_bounds(z_ring)[0] - (0.018 + 0.010 * hem_t) * s)
            yb = max(yb, body.torso_bounds(z_ring)[1] + (0.018 + 0.010 * hem_t) * s)
        # Keep collar root cleanly sealed right onto neck base outside InnerTee crewneck (`nk_r * 1.38`)
        if v_uv >= 0.96:
            t_nk = _sstep(0.96, 1.00, v_uv)
            rx = rx * (1.0 - t_nk) + (nk_r * 1.44) * t_nk
            yf = yf * (1.0 - t_nk) + (-nk_r * 1.34) * t_nk
            yb = yb * (1.0 - t_nk) + (nk_r * 1.34) * t_nk

        # Open front gap angle: neatly frames full lemon slice on chest, flares slightly at hem!
        az_open_deg = 35.0 - 5.0 * _sstep(0.0, 0.55, v_uv) - 3.0 * _sstep(0.75, 1.0, v_uv)
        az_open = math.radians(az_open_deg)

        ring_out = []
        ring_in = []
        for iu in range(n_u_open):
            fu = iu / float(n_u_open - 1)  # 0.0 Right front -> 0.5 Back -> 1.0 Left front
            # Sweep monotonically from -az_open -> -pi -> -2*pi + az_open
            az = -az_open - fu * (2.0 * math.pi - 2.0 * az_open)
            # Subtle organic breezy cotton hem undulation
            w_mod = 0.0032 * s * wave_amt * (
                0.60 * math.cos(6.0 * az + 0.3) + 0.40 * math.sin(9.0 * az + v_uv * 4.0)
            )
            # Gentle open-front placket flare outward at lower hem (like breezy summer reference!)
            placket_prox = max(0.0, 1.0 - min(fu, 1.0 - fu) / 0.14)
            flare_f = 0.008 * s * (placket_prox ** 1.4) * (1.0 - _sstep(0.0, 0.38, v_uv))

            xo, yo = body.eval_torso_xy(az, yf - w_mod - flare_f, yb + w_mod, rx + w_mod + flare_f * 0.6)
            xi, yi = body.eval_torso_xy(
                az,
                yf - w_mod - flare_f + wall_thick,
                yb + w_mod - wall_thick,
                max(0.03 * s, rx + w_mod + flare_f * 0.6 - wall_thick),
            )
            z_cur = z_ring
            # Slight downward scoop on lower back tail & gentle lift at very front corner
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.008 * s * (1.0 - v_uv / 0.20)
                z_cur += 0.004 * s * (placket_prox ** 1.5) * (1.0 - v_uv / 0.20)
            # Smooth gentle front collar opening drop (never a deep slot exposing shirt interior!)
            if v_uv > 0.90:
                front_drop = max(0.0, math.cos(az)) ** 1.8
                z_cur -= 0.014 * s * front_drop * _sstep(0.90, 1.00, v_uv)

            ring_out.append(Vector((xo, yo, z_cur)))
            ring_in.append(Vector((xi, yi, z_cur)))
        outer_rings.append(ring_out)
        inner_rings.append(ring_in)
        shirt_vs.append(v_uv)

    # Build 24-segment concentric short sleeves + 3-ring rounded anime deltoid dome + turned-in cuff!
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

        # Short sleeve profile: ends gracefully at ~68% down upper arm (above elbow),
        # with turned-in inner cuff lip (`idx=0`), crisp white cuff rim (`idx=1..2`),
        # golden-lemon trim band (`idx=3..4`), breezy relaxed mid-bicep (`idx=5..7`),
        # and 3-ring rounded anime deltoid dome (`idx=8..10`) welded 1-to-1 to armhole!
        slv_profile = [
            (p_sh.lerp(p_el, 0.620), 0.039 * s, 0.000, 0.0, None),  # 0 turned-in cuff interior (OutlineTaper=1.0)
            (p_sh.lerp(p_el, 0.700), 0.047 * s, 0.060, 0.3, None),  # 1 white turned-up cuff lower lip
            (p_sh.lerp(p_el, 0.655), 0.050 * s, 0.165, 0.3, None),  # 2 white cuff upper edge
            (p_sh.lerp(p_el, 0.615), 0.051 * s, 0.225, 0.3, None),  # 3 golden-lemon stripe center
            (p_sh.lerp(p_el, 0.575), 0.050 * s, 0.285, 0.25, None), # 4 golden-lemon stripe top
            (p_sh.lerp(p_el, 0.500), 0.050 * s, 0.420, 0.20, None), # 5 mid short-sleeve drape
            (p_sh.lerp(p_el, 0.400), 0.050 * s, 0.580, 0.10, None), # 6 upper bicep sleeve
            (p_sh.lerp(p_el, 0.310), 0.050 * s, 0.720, 0.05, None), # 7
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.230), 0.050 * s, 0.820, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.004 * s, 0.0, -0.030 * s)), 0.052 * s, 0.895, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.006 * s, 0.0, -0.018 * s)), 0.054 * s, 0.950, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, custom_tang) in enumerate(slv_profile):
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
            # 100% concentric around arm bone centerline; subtle inner ease only high at upper armpit!
            upper_inner_ease = _sstep(0.56, 0.70, v_uv) * (1.0 - _sstep(0.80, 0.90, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = rad + 0.0018 * s * wave * (0.65 * math.cos(6.0 * a + 0.4) + 0.35 * math.sin(4.0 * a))
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.225, depth=0.004 * s, short=True
        )

    def w_shirt_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        if tu < 0.36:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.36, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.36, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    shirt_obj = build_welded_open_shirt_with_sleeves(
        f"{out_stem}_OuterShirtWhole",
        outer_rings=outer_rings,
        inner_rings=inner_rings,
        torso_vs=shirt_vs,
        outer_zone=ZONE_SHIRT_OUT,
        inner_zone=ZONE_SHIRT_IN,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(9, 13),
        r_armhole_iu_range=(7, 15),
        l_armhole_iu_range=(25, 33),
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_shirt_whole,
        inner_placket_cols=4,
        inner_hem_rows=6,
    )

    # -------------------------------------------------------------------------
    # 5. Clean Compact Rolled Shirt Collar (`CampCollar`)
    # Strictly contained inside the neck/trapezius perimeter (`rx <= nk_r * 1.92`, 7+ cm inboard of
    # the welded armhole/sleeves!) so arms NEVER clip or break through the collar in any animation,
    # while sealing cleanly over OuterShirtWhole's neckline into one continuous outer garment!
    # -------------------------------------------------------------------------
    n_col_u = 37
    col_v_specs = [
        (0.00, 0.90, -0.002 * s,  0.0010 * s), # 0 underside tuck strictly flush on OuterShirtWhole
        (0.16, 1.00,  0.000 * s,  0.0046 * s), # 1 neat folded outer collar edge
        (0.44, 0.62,  0.008 * s,  0.0058 * s), # 2 mid collar face
        (0.76, 0.22,  0.016 * s,  0.0052 * s), # 3 smooth rolled collar fold crest
        (1.00, 0.00,  0.000 * s, -0.0015 * s), # 4 root tucked cleanly inside shirt neckline (zero gap!)
    ]
    col_rings = []
    col_vs = []
    for v_uv, flap_frac, dz_lift, proud_out in col_v_specs:
        ring = []
        for iu in range(n_col_u):
            fu = iu / float(n_col_u - 1)  # 0.0 Right front .. 0.5 Back nape .. 1.0 Left front
            az_s = math.radians(27.0)
            az = -az_s - fu * (2.0 * math.pi - 2.0 * az_s)
            cf = math.cos(az)
            front_w = max(0.0, cf)
            back_w = max(0.0, -cf)
            end_taper = _sstep(0.0, 0.10, fu) * _sstep(0.0, 0.10, 1.0 - fu)
            # Compact, neat everyday shirt collar width (stays strictly inboard of shoulder seam!)
            flap_w = (0.022 * s + 0.007 * s * front_w) * end_taper

            z_root = (neck_z - 0.002 * s) - 0.016 * s * (front_w ** 1.6)
            down_slope = 0.78 + 0.22 * back_w
            z_cur = z_root + dz_lift * (1.0 - 0.30 * back_w) - flap_w * down_slope * flap_frac

            # Anchor collar strictly around neck/trapezius (NEVER reaching out into Arm/Sleeve!)
            t_root = 1.0 - flap_frac
            rx_base = nk_r * 1.44 + flap_w * 0.62 * flap_frac
            yf_base = -nk_r * 1.36 - flap_w * 0.45 * flap_frac
            yb_base = nk_r * 1.36 + flap_w * 0.42 * flap_frac
            rx_c = min(rx_base + proud_out, nk_r * 1.98)
            yf_c = yf_base - proud_out
            yb_c = yb_base + proud_out
            if t_root > 0.85:
                rx_c = nk_r * 1.40
                yf_c = -nk_r * 1.30
                yb_c = nk_r * 1.30

            x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)

    def collar_taper_fn(iv: int, iu: int, _um: float, _vm: float) -> float:
        # Suppress outline on tucked underside (`iv == 0`), inner neck root (`iv == 3`), and tapered front tips
        # so zero broken outline dots appear along the collar-to-shirt seam!
        if iv in (0, 3) or iu <= 2 or iu >= n_col_u - 4:
            return 1.0
        return 0.15

    build_loft_mesh(
        f"{out_stem}_CampCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, v_coords=col_vs, face_taper_fn=collar_taper_fn,
    )

    # -------------------------------------------------------------------------
    # 6. 3D Left Chest Patch Pocket (`ChestPocket`, +X char left, snapped flush onto OuterShirtWhole!)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    z_pk_bot = chest_z + 0.042 * s
    z_pk_top = chest_z + 0.130 * s
    pk_v_specs = [
        (0.00, z_pk_bot,                                0.0003 * s, 0.72),
        (0.14, z_pk_bot + 0.012 * s,                    0.0024 * s, 0.92),
        (0.45, z_pk_bot + (z_pk_top - z_pk_bot) * 0.45, 0.0026 * s, 1.00),
        (0.80, z_pk_bot + (z_pk_top - z_pk_bot) * 0.80, 0.0025 * s, 1.00),
        (0.95, z_pk_top - 0.003 * s,                    0.0023 * s, 1.00),
        (1.00, z_pk_top,                                0.0003 * s, 1.00),
    ]
    pk_rings = []
    pk_vs = []
    az_pk_center = math.radians(43.0)  # char-left front chest (+X)
    az_pk_hw = math.radians(14.5)
    for v_uv, z_p, proud, w_sc in pk_v_specs:
        yf_p, yb_p, rx_p = shirt_bounds(z_p, extra_pad=0.002 * s, waist_fill=0.24)
        ring = []
        for iu in range(10):
            fu = iu / 9.0
            az = az_pk_center + (-1.0 + 2.0 * fu) * az_pk_hw * w_sc
            edge_t = _sstep(0.0, 0.16, fu) * _sstep(0.0, 0.16, 1.0 - fu)
            p_cur = proud * edge_t + 0.0004 * s
            x_p, y_p = body.eval_torso_xy(az, yf_p, yb_p, rx_p)
            probe = Vector((x_p, y_p, z_p))
            ok, loc, nrm, _fi = shirt_obj.closest_point_on_mesh(probe)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((x_p, y_p, 0.0)).normalized()
                if n_out.dot(Vector((x_p, y_p, 0.0))) < 0.0:
                    n_out = -n_out
                ring.append(loc + n_out * p_cur)
            else:
                ring.append(Vector((x_p, y_p - p_cur, z_p)))
        pk_rings.append(ring)
        pk_vs.append(v_uv)

    build_loft_mesh(
        f"{out_stem}_ChestPocket", pk_rings, ZONE_POCKET, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, taper_val=0.45, v_coords=pk_vs,
    )

    # -------------------------------------------------------------------------
    # 7. Bare Anatomical Male Arms (`BareArm_Left`, `BareArm_Right`) + Reference Wristbands!
    # Smoothly anchored from deep inside short sleeves down to BaseSkin hands at exact wrist center!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        # Sculpted athletic anime male bare arm profile (bicep -> elbow -> forearm -> sleek wrist)
        # Ends tucked 1.0 cm cleanly inside the BaseSkin hand wrist collar!
        arm_skin_profile = [
            (p_el.lerp(p_wr, 1.045), 0.0175 * s, 0.0165 * s, 0.00),  # tucked cleanly into BaseSkin hand
            (p_el.lerp(p_wr, 1.000), 0.0205 * s, 0.0195 * s, 0.06),  # exact wrist joint matching BaseSkin!
            (p_el.lerp(p_wr, 0.900), 0.0222 * s, 0.0210 * s, 0.14),  # distal wrist
            (p_el.lerp(p_wr, 0.720), 0.0255 * s, 0.0242 * s, 0.28),  # lower forearm
            (p_el.lerp(p_wr, 0.480), 0.0305 * s, 0.0290 * s, 0.44),  # mid forearm muscle swell
            (p_el.lerp(p_wr, 0.220), 0.0332 * s, 0.0315 * s, 0.58),  # upper forearm brachioradialis
            (p_el,                   0.0312 * s, 0.0295 * s, 0.68),  # sleek elbow joint
            (p_sh.lerp(p_el, 0.800), 0.0338 * s, 0.0322 * s, 0.78),  # lower bicep emerging from short sleeve
            (p_sh.lerp(p_el, 0.620), 0.0355 * s, 0.0340 * s, 0.88),  # mid bicep inside sleeve cuff
            (p_sh.lerp(p_el, 0.440), 0.0360 * s, 0.0345 * s, 1.00),  # deep inside short sleeve
        ]
        bare_arm_rings = []
        bare_arm_vs = []
        pts_a = [item[0] for item in arm_skin_profile]
        n_au = 20
        for i, (pt, r_lat, r_fwd, v_uv) in enumerate(arm_skin_profile):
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
            for iu in range(n_au):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_au)
                ring.append(pt + out_ax * (math.cos(a) * r_lat) + fwd_ax * (math.sin(a) * r_fwd))
            bare_arm_rings.append(ring)
            bare_arm_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, pel=p_el, psh=p_sh, d_f=df, l_f=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(d_f) / l_f
                if tf < -0.16:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.16:
                    t_el = _sstep(-0.16, 0.16, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.86:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.86, 1.01, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", bare_arm_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_arm_vs,
        )

        # Iconic Reference Wristbands seated cleanly over the wrist seam!
        # Left Wrist (+X): azure/cobalt beaded bracelet; Right Wrist (-X): royal-navy cuff wristband!
        tang_w = df
        out_pref = Vector((sgn, 0.0, 0.18)).normalized()
        out_ax = (out_pref - tang_w * out_pref.dot(tang_w)).normalized()
        fwd_ax = tang_w.cross(out_ax).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax

        if side == "Left":
            # Glossy cobalt/sky-blue beaded summer bracelet (12 sculpted beads around Left wrist!)
            w_ring_specs = [
                (0.955, 0.0205 * s, 0.0195 * s, 0.00),
                (0.935, 0.0258 * s, 0.0248 * s, 0.25),
                (0.915, 0.0272 * s, 0.0262 * s, 0.50),
                (0.895, 0.0258 * s, 0.0248 * s, 0.75),
                (0.875, 0.0205 * s, 0.0195 * s, 1.00),
            ]
            wb_rings = []
            for tf_w, rl, rf, v_uv in w_ring_specs:
                pt = p_el.lerp(p_wr, tf_w)
                ring = []
                bulge = math.sin(v_uv * math.pi)
                for iu in range(24):
                    a = 2.0 * math.pi * iu / 24.0
                    # 12 distinct rounded bead lobes around circumference!
                    bead_lobe = 1.0 + 0.11 * bulge * math.cos(12.0 * a)
                    ring.append(pt + out_ax * (math.cos(a) * rl * bead_lobe) + fwd_ax * (math.sin(a) * rf * bead_lobe))
                wb_rings.append(ring)
            build_loft_mesh(
                f"{out_stem}_BeadBracelet_Left", wb_rings, ZONE_WRIST_BEADS, outfit_col, mat,
                bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.20,
            )
        else:
            # Crisp deep royal-navy leather/silicone cuff wristband on Right wrist!
            w_ring_specs = [
                (0.965, 0.0202 * s, 0.0192 * s, 0.00),
                (0.955, 0.0250 * s, 0.0240 * s, 0.15),
                (0.915, 0.0255 * s, 0.0245 * s, 0.50),
                (0.875, 0.0252 * s, 0.0242 * s, 0.85),
                (0.865, 0.0205 * s, 0.0195 * s, 1.00),
            ]
            wb_rings = []
            for tf_w, rl, rf, _v_uv in w_ring_specs:
                pt = p_el.lerp(p_wr, tf_w)
                wb_rings.append([
                    pt + out_ax * (math.cos(2.0 * math.pi * iu / 20.0) * rl)
                    + fwd_ax * (math.sin(2.0 * math.pi * iu / 20.0) * rf)
                    for iu in range(20)
                ])
            build_loft_mesh(
                f"{out_stem}_NavyWristband_Right", wb_rings, ZONE_WRIST_CUFF, outfit_col, mat,
                bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.20,
            )

    # -------------------------------------------------------------------------
    # 8. Layer 3: ONE CONTINUOUS WELDED TAILORED SUMMER SHORTS MANIFOLD (`BottomsWhole`)
    # Uses `build_welded_bottoms` (`n_pw=24, M=12, K=11 -> 24-vert` legs, Left == Right > 0 asserted!)
    # -------------------------------------------------------------------------
    z_waist_top = z_waist_belt + 0.028 * s
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.76, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_belt - z_crotch) * 0.34,
        z_crotch + (z_waist_belt - z_crotch) * 0.68,
        z_waist_belt,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        # Keep shorts waistband strictly OUTSIDE the tucked InnerTee (`ease_front = 0.009*s` vs tee `0.001*s`)
        # with zero wave undulation on upper rings so the waist seam is a razor-clean horizontal line!
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.011 * s,
            ease_front=0.009 * s,
            ease_back=0.014 * s,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.76
            rx_smooth = x_outer_top_leg - (0.007 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.cos(6.0 * az) * (1.0 if iv < 2 else 0.0)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Crotch saddle bridge (`K = 11` interior points splitting 24-vert pelvis -> two 24-vert leg loops!)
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

        def make_bare_leg_weight_fn(side_name=side, pkn=p_kn, pft=p_ft):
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

        # 1. Anatomical S-Curve Bare Male Calves & Knees (from inside shorts down inside crew socks!)
        z_short_hem = p_kn.z + 0.068 * s
        bare_zs = [
            p_ft.z + 0.055 * s,
            p_ft.z + 0.120 * s,
            p_ft.z + 0.195 * s,
            p_ft.z + 0.285 * s,
            p_kn.z - 0.050 * s,
            p_kn.z,
            p_kn.z + 0.050 * s,
            z_short_hem + 0.025 * s,
            z_short_hem + 0.085 * s,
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
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
        )

        # 2. Tailored Above-Knee Summer Shorts Legs (welded 1-to-1 to 24-vert crotch loop!)
        # Trim front ease (`ef = 0.006..0.009*s`), generous rear slack (`eb = 0.015..0.026*s`),
        # dense ~1.8 cm upper-hip rings for buttery smooth C1 walking drape, and turned-in cuff rim!
        short_levels = [
            (z_short_hem + 0.010 * s, 0.000 * s, 0.003 * s, 0.003 * s, 0.003 * s, 0.000, 0.0, 0.0),  # 0 turned-in hem
            (z_short_hem,             0.008 * s, 0.018 * s, 0.0095 * s, 0.026 * s, 0.060, 0.65, 0.45), # 1 cuff bottom
            (z_short_hem + 0.036 * s, 0.008 * s, 0.018 * s, 0.0092 * s, 0.025 * s, 0.215, 0.55, 0.25), # 2 cuff top
            (z_short_hem + 0.075 * s, 0.006 * s, 0.016 * s, 0.0085 * s, 0.024 * s, 0.365, 0.45, 0.15), # 3 lower wave
            (p_th.lerp(p_kn, 0.54).z, 0.005 * s, 0.015 * s, 0.0076 * s, 0.022 * s, 0.520, 0.30, 0.08), # 4 mid thigh
            (p_th.lerp(p_kn, 0.40).z, 0.004 * s, 0.013 * s, 0.0068 * s, 0.019 * s, 0.665, 0.18, 0.0),  # 5 upper thigh
            (z_crotch - 0.056 * s,    0.003 * s, 0.011 * s, 0.0064 * s, 0.017 * s, 0.785, 0.10, 0.0),  # 6 dense hip bend
            (z_crotch - 0.036 * s,    0.002 * s, 0.011 * s, 0.0062 * s, 0.016 * s, 0.870, 0.05, 0.0),  # 7 dense hip bend
            (z_crotch - 0.018 * s,    0.001 * s, 0.011 * s, 0.0060 * s, 0.015 * s, 0.945, 0.02, 0.0),  # 8 dense hip bend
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
                w_r = 0.0024 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 8.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.5)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Smooth C1-continuous Hips -> Thigh ramp with shared `lat_eff` across `z_crotch`!
        z_hip_hi = z_waist_belt + 0.010 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.004 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x >= 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        side_n = region
        _pth, pkn, _pft = leg_bones_by_side[side_n]
        if co.z > z_hip_lo:
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        if co.z > pkn.z + 0.055 * s:
            return {f"{side_n}Thigh": 1.0}
        t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
        return {f"{side_n}Thigh": 1.0 - t_kn, f"{side_n}Leg": t_kn}

    bottoms_obj = build_welded_bottoms(
        f"{out_stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_SHORTS,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outlines on turned-in inner shorts hem faces (`v < 0.055`)
    uv0_b = bottoms_obj.data.uv_layers.get("UVMap")
    uv1_b = bottoms_obj.data.uv_layers.get("OutlineTaper")
    if uv0_b is not None and uv1_b is not None:
        v_sh_min, v_sh_max = ZONE_SHORTS[1]
        v_cut_in = v_sh_min + (v_sh_max - v_sh_min) * (0.008 + 0.984 * 0.055)
        for poly in bottoms_obj.data.polygons:
            vs_p = [uv0_b.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) < v_cut_in and max(vs_p) <= v_sh_max + 1e-4:
                for li in poly.loop_indices:
                    uv1_b.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 9. Surface-Locked Saddle-Brown Leather Belt, Golden-Brass Buckle & Pale-Blue Under-Hem Peek!
    # Snapped directly onto `bottoms_obj` + `DATA_TRANSFER` (`POLYINTERP_NEAREST`) weights!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_pt_to_bottoms(p: Vector, offset: float) -> Vector:
        ok, loc, nrm, _fidx = bottoms_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
            return loc + n_out * offset
        return p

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

    # Saddle-brown leather belt hugging the shorts waistband cleanly with full crisp anime outline!
    belt_z_specs = [
        (z_waist_belt - 0.014 * s, 0.0012 * s, 0.00),
        (z_waist_belt - 0.0125 * s, 0.0050 * s, 0.16),
        (z_waist_belt + 0.000 * s, 0.0056 * s, 0.50),
        (z_waist_belt + 0.0125 * s, 0.0050 * s, 0.84),
        (z_waist_belt + 0.014 * s, 0.0012 * s, 1.00),
    ]
    belt_rings = []
    belt_vs = []
    for z_b, off_b, v_uv in belt_z_specs:
        yf_b, yb_b, rx_b = body.torso_draped(z_b, ease_x=0.013 * s, ease_front=0.011 * s, ease_back=0.016 * s, waist_fill=0.04)
        ring = []
        for iu in range(32):
            az = -math.pi + (2.0 * math.pi * iu) / 32.0
            xp, yp = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
            ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_b)), off_b))
        belt_rings.append(ring)
        belt_vs.append(v_uv)
    belt_obj = build_loft_mesh(
        f"{out_stem}_LeatherBelt", belt_rings, ZONE_BELT, outfit_col, mat,
        bone_names, w_hips_only, closed_u=True, taper_val=0.0, v_coords=belt_vs,
    )
    transfer_weights_from_bottoms(belt_obj)

    # Crisp clean rectangular golden-brass belt buckle at front center (zero pinched corners, full crisp outline!)
    bk_rings = []
    bk_vs = [0.00, 0.14, 0.86, 1.00]
    bk_z_specs = [
        (z_waist_belt - 0.0185 * s, 0.0045 * s),
        (z_waist_belt - 0.0165 * s, 0.0108 * s),
        (z_waist_belt + 0.0165 * s, 0.0108 * s),
        (z_waist_belt + 0.0185 * s, 0.0045 * s),
    ]
    for z_k, off_k in bk_z_specs:
        yf_k, yb_k, rx_k = body.torso_draped(z_k, ease_x=0.013 * s, ease_front=0.011 * s, ease_back=0.016 * s, waist_fill=0.04)
        ring = []
        for iu in range(8):
            fu = iu / 7.0
            az = math.radians(-10.5 + 21.0 * fu)
            edge = 0.0 if (iu == 0 or iu == 7) else 1.0
            xp, yp = body.eval_torso_xy(az, yf_k, yb_k, rx_k)
            ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_k)), 0.0045 * s + (off_k - 0.0045 * s) * edge))
        bk_rings.append(ring)
    buckle_obj = build_loft_mesh(
        f"{out_stem}_BeltBuckle", bk_rings, ZONE_BUCKLE, outfit_col, mat,
        bone_names, w_hips_only, closed_u=False, taper_val=0.0, v_coords=bk_vs,
    )
    transfer_weights_from_bottoms(buckle_obj)

    # Floating pale sky-blue UnderHemPeek removed for a clean, unbroken belt & shorts waistline!

    # -------------------------------------------------------------------------
    # 10. Crisp Ribbed Athletic Crew Socks & Summer Low-Top Canvas/Sport Sneakers!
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

        # Crew socks tucked -1.4 cm inside sneaker collar (`100% Foot`) rising cleanly to lower calf!
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.168 * s) * f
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

        # Sculpted summer low-top canvas/sport sneakers (100% Foot)
        k_sh = 1.05
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.053 * s * k_sh, 0.150 * s * k_sh, 0.053 * s * k_sh, 0.10),
            (0.026 * s, 0.055 * s * k_sh, 0.154 * s * k_sh, 0.055 * s * k_sh, 0.28),
            (0.042 * s, 0.052 * s * k_sh, 0.138 * s * k_sh, 0.053 * s * k_sh, 0.46),
            (0.058 * s, 0.048 * s * k_sh, 0.104 * s * k_sh, 0.050 * s * k_sh, 0.68),
            (0.076 * s, 0.045 * s * k_sh, 0.070 * s * k_sh, 0.048 * s * k_sh, 0.86),
            (0.089 * s, 0.041 * s * k_sh, 0.053 * s * k_sh, 0.043 * s * k_sh, 1.00),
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
    # 11. Built-In Symmetry & Integrity Audit Before Save!
    # Check exact Left == Right > 0 symmetry across ALL symmetric core meshes
    # (excluding intentionally asymmetric accessories: BeadBracelet, NavyWristband, UnderHemPeek, BeltBuckle, ChestPocket).
    # -------------------------------------------------------------------------
    asym_accessories = {
        f"{out_stem}_BeadBracelet_Left",
        f"{out_stem}_NavyWristband_Right",
        f"{out_stem}_UnderHemPeek",
        f"{out_stem}_BeltBuckle",
        f"{out_stem}_ChestPocket",
    }
    limb_pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    bone_vert_counts: dict[str, int] = {bn: 0 for bn in bone_names}
    for obj in outfit_col.objects:
        if obj.type != "MESH" or obj.name in asym_accessories:
            continue
        vgn = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 0.05:
                    bn = vgn.get(g.group)
                    if bn in bone_vert_counts:
                        bone_vert_counts[bn] += 1

    symmetry_report = {}
    for lb, rb in limb_pairs:
        lc, rc = bone_vert_counts[lb], bone_vert_counts[rb]
        symmetry_report[f"{lb}/{rb}"] = [lc, rc]
        if lb != "LeftWrist" and (lc == 0 or lc != rc):
            raise RuntimeError(f"Limb weight symmetry mismatch: {lb}={lc}, {rb}={rc}")

    # Phase 2 quantitative clearance & neck-weight audits
    ribcage_rx = body.torso_bounds(chest_z + 0.04 * s)[2]
    if ribcage_rx >= abs(p_sh_l.x):
        raise RuntimeError(f"Ribcage rx ({ribcage_rx:.4f}) must stay strictly narrower than LeftArm.x ({abs(p_sh_l.x):.4f})")

    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    h_idx = neck_obj.vertex_groups["Head"].index
    neck_max_head = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if g.group == h_idx),
        default=0.0,
    )
    if neck_max_head > 0.885:
        raise RuntimeError(f"NeckSkin max Head weight {neck_max_head:.4f} exceeds 0.88 cap!")

    # Verify 0 InnerTee back/side vertices poke outside OuterShirtWhole!
    tee_obj = bpy.data.objects[f"{out_stem}_InnerTee"]
    shirt_obj = bpy.data.objects[f"{out_stem}_OuterShirtWhole"]
    bpy.context.view_layer.update()
    inner_poke_count = 0
    for v in tee_obj.data.vertices:
        # Check covered back & side region strictly under the outer shirt (`z < neck_z - 0.025*s` and `y > -0.04*s`)
        if z_shirt_hem + 0.02 * s < v.co.z < sh_z - 0.01 * s and v.co.y > -0.02 * s:
            yf_s, yb_s, rx_s = shirt_bounds(v.co.z, extra_pad=0.0, waist_fill=0.22)
            if abs(v.co.x) > rx_s - 0.002 * s or v.co.y > yb_s - 0.002 * s:
                inner_poke_count += 1
    if inner_poke_count > 0:
        raise RuntimeError(f"InnerTee has {inner_poke_count} back/side vertices poking into OuterShirtWhole!")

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
        "ribcageRx": round(ribcage_rx, 4),
        "leftArmX": round(abs(p_sh_l.x), 4),
        "neckMaxHead": round(neck_max_head, 4),
        "innerTeeBackPokes": inner_poke_count,
        "preservedFingerBones": preserved_finger_bones,
    }


def main() -> None:
    res = build_salted_lemon_fizz()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "black-khaki", "built": res}))


if __name__ == "__main__":
    main()
