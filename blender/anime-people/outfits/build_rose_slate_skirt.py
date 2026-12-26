"""Dedicated Phase 2 High-Craft Authoring Script: Leisurely Holiday (slot: `rose-slate-skirt`).

Translates the `Leisurely Holiday (Manekina)` reference faithfully into Blender 5.3 + crisp
2048x2048 HoYoverse-style light-cotton cel & tropical botanical print atlas:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/rose-slate-skirt.blend`
                              + `blender/anime-people/outfits/rose-slate-skirt_atlas.png`

Key Phase 2 High-Craft Features:
  1. Anatomical S-curve body profile (`AnimeBodyProfile`, female) for bare shoulders, collarbone,
     bodice, flared A-line sundress, bare legs, and enclosed modest under-shorts.
  2. Continuous welded manifold bare upper-torso + 3-ring rounded deltoid shoulder dome + slender
     bare anime arms (`build_welded_top_with_sleeves`, C-backed `bm.verts.layers.int`, exact
     `Left == Right > 0` bone-weight symmetry), joining smoothly onto `BaseSkin` hands at the exact
     measured wrist boundary loop — plus a sculpted dark-brown woven leather wrap bracelet on the
     right wrist (matching reference without breaking `Left == Right` bone-weight symmetry!).
  3. 36-segment continuous `NeckSkin` capped at `0.88 Head` extending deep into the jaw so
     `woman` and `girl` refits keep a seamless connected neck.
  4. Double-walled A-line sleeveless summer sundress (`Sundress`) in airy pale sage-mint cotton:
     - Square-to-V front placket with sage piping, vertical pintuck bands, 3D crisscross corset
       lacing cords, and 2 sculpted 3D sage-rimmed cream buttons (all snapped via
       `closest_point_on_mesh` + `DATA_TRANSFER`).
     - Surface-locked tailored shoulder straps curving cleanly over the bare shoulders.
     - Crisp scalloped petal-arch lower hem with single-color inner lining (`OutlineTaper = 1.0`),
       delicate peeking box-pleated pale-slate/cream petticoat ruffle (`Petticoat`), and modest
       welded bifurcated under-shorts (`UnderShorts`, `build_welded_bottoms`, `Left == Right > 0`).
     - Smooth walking skirt drape weights (`Hips` + symmetric `LeftThigh`/`RightThigh` blend) with
       generous front clearance so advancing thighs never poke through during walk/sit/climb.
  5. Crisp HoYoverse botanical print (forest-green notched Monstera leaves, coral-peach 5-petal
     Hibiscus blossom with cream pistil, deep navy-slate & dusty-seafoam tropical fronds) shaded
     organically underneath cel A-line drape folds (`anime_cloth.py`, `np.maximum(0.0, sin(...))`).
  6. Sleek anatomical S-curve bare legs, sculpted bare anime feet, and breezy flat cork-sole summer
     strap sandals (`SandalSole`, `SandalStrap`) with exact `Left == Right > 0` symmetry.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_rose_slate_skirt.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/rose-slate-skirt.blend
  npm run blender:export-outfit -- --outfit rose-slate-skirt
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


# Leisurely Holiday Palette — faithfully matched to `Leisurely Holiday (Manekina).png`
PAL = {
    # Airy pale sage-mint summer cotton sundress
    "dress_lit": hex_rgb("#EDF3EE"),
    "dress_mid": hex_rgb("#E1EAE4"),
    "dress_shd": hex_rgb("#BFD0C7"),
    "dress_lining": hex_rgb("#C9D9D0"),
    "dress_ink": hex_rgb("#486157"),
    # Sage-green bodice piping, pintucks & scalloped hem border
    "sage_trim": hex_rgb("#729486"),
    "sage_trim_dk": hex_rgb("#4E6E61"),
    "sage_pintuck": hex_rgb("#C5D6CD"),
    "placket_in": hex_rgb("#F2F6F3"),
    "lace_cord": hex_rgb("#88A99C"),
    # Tropical botanical print (Monstera, Coral Hibiscus, Navy & Seafoam Fronds)
    "monstera_lit": hex_rgb("#4E8058"),
    "monstera_mid": hex_rgb("#3C6B47"),
    "monstera_dk": hex_rgb("#2A4D33"),
    "hibiscus_lit": hex_rgb("#ECA996"),
    "hibiscus_mid": hex_rgb("#DF9682"),
    "hibiscus_shd": hex_rgb("#C37461"),
    "hibiscus_ink": hex_rgb("#8F4F41"),
    "stamen_wht": hex_rgb("#F6F2EC"),
    "stamen_gold": hex_rgb("#E8C47C"),
    "frond_navy": hex_rgb("#263544"),
    "frond_navy_hi": hex_rgb("#374A5D"),
    "frond_teal": hex_rgb("#A6C7BF"),
    "frond_teal_shd": hex_rgb("#80A69E"),
    # Peeking box-pleated pale slate-blue & cream petticoat ruffle
    "petti_lit": hex_rgb("#EDF1F4"),
    "petti_mid": hex_rgb("#CFDCE5"),
    "petti_shd": hex_rgb("#A3B6C4"),
    "petti_ink": hex_rgb("#5A7080"),
    # Modest enclosed cream-white under-shorts
    "shorts_lit": hex_rgb("#F2F4F0"),
    "shorts_mid": hex_rgb("#E5EAE6"),
    "shorts_shd": hex_rgb("#C8D3CD"),
    # Decorative buttons
    "btn_rim": hex_rgb("#5C7E71"),
    "btn_face": hex_rgb("#F0F4F1"),
    "btn_hole": hex_rgb("#3C564C"),
    # Right-wrist dark-brown woven leather wrap bracelet
    "leather_hi": hex_rgb("#5B4034"),
    "leather_mid": hex_rgb("#422D24"),
    "leather_shd": hex_rgb("#281A14"),
    # Summer cork & tan leather flat sandals
    "cork_lit": hex_rgb("#D6B48C"),
    "cork_mid": hex_rgb("#BF986E"),
    "cork_shd": hex_rgb("#96714B"),
    "sole_rubber": hex_rgb("#3B2B22"),
    "footbed": hex_rgb("#EADAC2"),
    "strap_tan": hex_rgb("#9A6D49"),
    "strap_tan_hi": hex_rgb("#B88961"),
    "strap_tan_shd": hex_rgb("#6D492E"),
    "brass": hex_rgb("#DFBE72"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_DRESS = ((0.00, 1.00), (0.42, 1.00))
ZONE_DRESS_LINING = ((0.00, 0.24), (0.30, 0.42))
ZONE_PETTICOAT = ((0.24, 0.72), (0.30, 0.42))
ZONE_UNDERSHORTS = ((0.72, 1.00), (0.30, 0.42))
ZONE_STRAP_TRIM = ((0.00, 0.36), (0.18, 0.30))
ZONE_BUTTONS = ((0.36, 0.56), (0.18, 0.30))
ZONE_BRACELET = ((0.56, 0.76), (0.18, 0.30))
ZONE_SKIN = ((0.76, 1.00), (0.18, 0.30))
ZONE_SANDAL_SOLE = ((0.00, 0.50), (0.00, 0.18))
ZONE_SANDAL_STRAP = ((0.50, 1.00), (0.00, 0.18))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF Botanical & Graphic Primitives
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


def _draw_palm_frond(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    angle_deg: float,
    base_rgb: tuple[float, float, float],
    hi_rgb: tuple[float, float, float],
    notch_count: int = 3,
    flip_x: bool = False,
) -> None:
    """Paint a graceful, sweeping pointed tropical palm/fern frond with organic curved notches."""
    lx = (u - cx) / max(1e-5, scale_u)
    ly = (v - cy) / max(1e-5, scale_v)
    if flip_x:
        lx = -lx
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    rx = lx * ca + ly * sa
    ry = -lx * sa + ly * ca

    # Sweeping curved botanical arch
    rx_b = rx - 0.24 * (ry * ry) + 0.08 * ry
    # Sleek tapered spear-like tropical frond (broadest around lower-mid, razor-clean pointed tip!)
    t_len = np.clip((ry + 1.0) * 0.5, 0.0, 1.0)
    half_w = 0.44 * (np.maximum(0.0, np.sin(t_len * math.pi)) ** 0.80) * (1.18 - 0.52 * t_len)
    d_leaf = np.maximum(np.abs(rx_b) - half_w, np.abs(ry) - 1.0)

    # Diagonal swept frond notches angling gracefully toward the tip
    for k in range(notch_count):
        ny = -0.32 + k * (0.88 / max(1, notch_count))
        sgn_n = 1.0 if (k % 2 == 0) else -1.0
        d_notch = _sd_segment(rx_b, ry, sgn_n * 0.08, ny - 0.10, sgn_n * 0.65, ny + 0.14) - 0.036
        d_leaf = np.maximum(d_leaf, -d_notch)

    aa = 0.016
    fill_m = 1.0 - smoothstep(-aa, aa, d_leaf)
    blend_rgb(buf, fill_m, base_rgb)
    hi_m = fill_m * smoothstep(-0.06, 0.22, rx_b) * 0.48
    blend_rgb(buf, hi_m, hi_rgb)


def _draw_monstera_leaf(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    angle_deg: float,
    flip_x: bool = False,
) -> None:
    """Paint the iconic Leisurely Holiday large organic heart-pointed Monstera leaf!"""
    lx = (u - cx) / max(1e-5, scale_u)
    ly = (v - cy) / max(1e-5, scale_v)
    if flip_x:
        lx = -lx
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    rx = lx * ca + ly * sa
    ry = -lx * sa + ly * ca

    # Organic heart-shaped pointed Monstera contour (NOT a circle!):
    # Broad lush rounded base lobes, tapering cleanly upward to a graceful curved tropical leaf point!
    t_y = np.clip((ry + 1.0) * 0.5, 0.0, 1.0)
    rx_curve = rx - 0.10 * (t_y - 0.4) ** 2
    # Asymmetric heart width envelope: wide lower-mid, tapering smoothly to pointed apex at ry = +1
    w_env = (
        0.92 * (np.maximum(0.0, np.sin(t_y * math.pi)) ** 0.62) * (1.15 - 0.42 * (t_y ** 1.35))
        + 0.12 * np.exp(-((t_y - 0.22) / 0.22) ** 2)
    )
    # Soft heart-notch indentation at bottom base (ry near -1)
    y_bot = -0.96 + 0.14 * np.exp(-(rx_curve / 0.26) ** 2)
    d = np.maximum(np.abs(rx_curve) - w_env, np.maximum(y_bot - ry, ry - 0.98))
    # Smooth corners slightly via soft bevel
    d = d - 0.04

    # 4 lush organic angled Monstera finger-splits (angled UPWARD outward like authentic botanical lobes!)
    notches = [
        (-1.02,  0.34, -0.44,  0.08, 0.056),
        (-1.06, -0.14, -0.46, -0.34, 0.062),
        ( 1.00,  0.40,  0.42,  0.14, 0.054),
        ( 1.04, -0.08,  0.44, -0.28, 0.060),
    ]
    for ax, ay, bx, by, nr in notches:
        dn = _sd_segment(rx_curve, ry, ax, ay, bx, by) - nr
        d = np.maximum(d, -dn)

    aa = 0.016
    fill = 1.0 - smoothstep(-aa, aa, d)
    # Two-tone HoYoverse cel leaf shading (lush lit upper-left lobe vs deeper emerald lower-right)
    blend_rgb(buf, fill, PAL["monstera_mid"])
    lit_half = fill * smoothstep(-0.10, 0.22, -rx_curve + 0.35 * ry)
    blend_rgb(buf, lit_half * 0.72, PAL["monstera_lit"])
    # Subtle organic curved midrib vein (never harsh!)
    d_vein = _sd_segment(rx_curve, ry, 0.0, -0.78, 0.02, 0.72) - 0.016
    blend_rgb(buf, (1.0 - smoothstep(-aa, aa, d_vein)) * fill * 0.38, PAL["monstera_dk"])
    edge = (1.0 - smoothstep(0.0, 0.024, np.abs(d))) * 0.35
    blend_rgb(buf, edge, PAL["monstera_dk"])


def _draw_hibiscus_flower(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    angle_deg: float = 12.0,
) -> None:
    """Paint the soft coral-peach 5-petal tropical Hibiscus with cream-white stamen/pistil."""
    lx = (u - cx) / max(1e-5, scale_u)
    ly = (v - cy) / max(1e-5, scale_v)
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    rx = lx * ca + ly * sa
    ry = -lx * sa + ly * ca

    # 5 overlapping rounded hibiscus petals
    d_petals = np.full_like(rx, 1e9, dtype=np.float32)
    for k in range(5):
        ang = math.radians(k * 72.0 + 18.0)
        px = rx - 0.44 * math.cos(ang)
        py = ry - 0.44 * math.sin(ang)
        # Rotate petal frame outward
        c_p, s_p = math.cos(ang), math.sin(ang)
        ul = px * c_p + py * s_p
        vl = -px * s_p + py * c_p
        # Slightly wider ruffled outer lobe
        dp = np.sqrt((ul / 0.56) ** 2 + (vl / (0.44 + 0.08 * np.clip(ul, -0.5, 0.5))) ** 2) - 1.0
        d_petals = np.minimum(d_petals, dp)

    aa = 0.020
    fill = 1.0 - smoothstep(-aa, aa, d_petals)
    r_center = np.sqrt(rx * rx + ry * ry)

    # Outer soft coral-peach outline, warm coral petals, rich warm-rose center throat
    blend_rgb(buf, (1.0 - smoothstep(0.025 - aa, 0.025 + aa, d_petals)) * 0.42, PAL["hibiscus_ink"])
    blend_rgb(buf, fill, PAL["hibiscus_mid"])
    outer_lit = fill * smoothstep(0.32, 0.85, r_center) * 0.65
    blend_rgb(buf, outer_lit, PAL["hibiscus_lit"])
    center_shd = fill * (1.0 - smoothstep(0.08, 0.46, r_center)) * 0.72
    blend_rgb(buf, center_shd, PAL["hibiscus_shd"])

    # Delicate radiating petal crease lines
    for k in range(5):
        ang = math.radians(k * 72.0 + 54.0)
        dc = _sd_segment(rx, ry, 0.05 * math.cos(ang), 0.05 * math.sin(ang), 0.62 * math.cos(ang), 0.62 * math.sin(ang))
        blend_rgb(buf, (1.0 - smoothstep(0.014, 0.032, dc)) * fill * 0.42, PAL["hibiscus_shd"])

    # Iconic crisp cream-white hibiscus stamen column curving up-left with golden pollen tips!
    d_st = _sd_segment(rx, ry, 0.02, -0.02, -0.16, 0.54) - 0.055
    st_m = 1.0 - smoothstep(-aa, aa, d_st)
    blend_rgb(buf, st_m, PAL["stamen_wht"])
    for tx, ty in ((-0.20, 0.58), (-0.12, 0.60), (-0.16, 0.48), (-0.23, 0.48)):
        dt = np.sqrt((rx - tx) ** 2 + (ry - ty) ** 2) - 0.058
        blend_rgb(buf, 1.0 - smoothstep(-aa, aa, dt), PAL["stamen_wht"])
        dt_g = np.sqrt((rx - tx) ** 2 + (ry - ty) ** 2) - 0.026
        blend_rgb(buf, (1.0 - smoothstep(-aa, aa, dt_g)) * 0.75, PAL["stamen_gold"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Light-Cotton & Tropical Botanical Atlas Builder
# -----------------------------------------------------------------------------

def build_rose_slate_skirt_atlas(
    base_atlas_path: Path,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Leisurely Holiday sundress + botanical print + warm skin atlas."""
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

    # Sample exact cheek skin from BaseSkin left-half so Neck & Upper Chest match seamlessly,
    # and anchor lower wrist skin to the measured hand tone so wrists blend seamlessly into hands!
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_face = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_face = (0.945, 0.871, 0.839)
    skin_hand = (0.957, 0.831, 0.804)
    skin_body = (
        0.55 * skin_face[0] + 0.45 * skin_hand[0],
        0.55 * skin_face[1] + 0.45 * skin_hand[1],
        0.55 * skin_face[2] + 0.45 * skin_hand[2],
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
    # ZONE 1: Main One-Piece Summer Sundress (u=0.50 FRONT, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK)
    # v=0.00 scalloped hem -> v=0.55 waist -> v=0.82 bust -> v=1.00 neckline top bar
    # =========================================================================
    sub, u, v = zone_slice(ZONE_DRESS)
    sub[..., :3] = PAL["dress_mid"]
    sub[..., 3] = 1.0

    # 1. Broad airy cotton form shading (luminous bust/front-skirt highlight + soft side/underbust AO)
    front_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.92, v)
    back_hi = (1.0 - smoothstep(0.06, 0.28, np.minimum(u, 1.0 - u))) * smoothstep(0.22, 0.88, v)
    blend_rgb(sub, np.maximum(front_hi, back_hi * 0.72) * 0.68, PAL["dress_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.12, 0.88, v)
    blend_rgb(sub, side_ao * 0.36, PAL["dress_shd"])

    # Gentle under-bust cel shadow curve
    underbust = (
        (1.0 - smoothstep(0.02, 0.13, np.abs(u - 0.50)))
        * smoothstep(0.68, 0.74, v)
        * (1.0 - smoothstep(0.75, 0.81, v))
    )
    blend_rgb(sub, underbust * 0.32, PAL["dress_shd"])

    # 2. Vertical sage-mint princess pintuck bands (flanking front placket & back seam)
    for u_pin in (0.412, 0.588):
        # Curved gently outward as the A-line skirt flares below waist!
        u_shift = (u_pin - 0.50) * (1.0 + 0.14 * np.clip((0.68 - v) / 0.68, 0.0, 1.0))
        d_pin = np.abs((u - 0.50) - u_shift)
        pin_band = (1.0 - smoothstep(0.006, 0.010, d_pin)) * smoothstep(0.08, 0.16, v) * (1.0 - smoothstep(0.96, 0.99, v))
        blend_rgb(sub, pin_band * 0.82, PAL["sage_pintuck"])
        pin_edge = (1.0 - smoothstep(0.0012, 0.0032, np.abs(d_pin - 0.0085))) * smoothstep(0.10, 0.16, v) * (1.0 - smoothstep(0.96, 0.99, v))
        blend_rgb(sub, pin_edge * 0.42, PAL["sage_trim"])

    # Back subtle vertical princess seams + center-back invisible seam
    for u_bpin in (0.085, 0.915):
        d_bp = np.abs(u - u_bpin)
        bp_m = (1.0 - smoothstep(0.004, 0.008, d_bp)) * smoothstep(0.12, 0.22, v) * (1.0 - smoothstep(0.96, 0.99, v))
        blend_rgb(sub, bp_m * 0.62, PAL["sage_pintuck"])
    paint_seam_line(sub, u, v, (0.003, 0.96), (0.003, 0.52), (0.003, 0.12),
                    width=0.0022, ink_rgb=PAL["dress_ink"], ink_strength=0.42)

    # 3. Front Square-to-V Laced Placket Inset (u in [0.435, 0.565], v in [0.78, 0.99])
    # V-panel interior triangle (clean airy pale cream-white inset matching reference!)
    v_poly = [(0.448, 0.968), (0.552, 0.968), (0.500, 0.805)]
    d_vpanel = _sd_polygon(u, v, v_poly)
    blend_rgb(sub, 1.0 - smoothstep(-0.003, 0.003, d_vpanel), PAL["placket_in"])

    # Clean sage-green border along V-placket edges
    d_vleft = _sd_segment(u, v, 0.445, 0.970, 0.500, 0.800)
    d_vright = _sd_segment(u, v, 0.555, 0.970, 0.500, 0.800)
    d_vbar = np.minimum(d_vleft, d_vright)
    blend_rgb(sub, 1.0 - smoothstep(0.0055, 0.0090, d_vbar), PAL["sage_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.0016, 0.0036, np.abs(d_vbar - 0.0072))) * 0.62, PAL["sage_trim_dk"])

    # Delicate airy crisscross lattice lacing inside the V (cleanly spaced like Leisurely Holiday!)
    for (ax, ay, bx, by) in [
        (0.456, 0.955, 0.526, 0.885),
        (0.544, 0.955, 0.474, 0.885),
        (0.474, 0.896, 0.514, 0.838),
        (0.526, 0.896, 0.486, 0.838),
    ]:
        dl = _sd_segment(u, v, ax, ay, bx, by)
        blend_rgb(sub, (1.0 - smoothstep(0.0040, 0.0072, dl)) * 0.82, PAL["sage_trim"])
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, dl)) * 0.92, PAL["placket_in"])

    # Top neckline & armhole sage-green piping border (v in [0.962, 1.00])
    top_trim = smoothstep(0.964, 0.972, v)
    blend_rgb(sub, top_trim, PAL["sage_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0045, np.abs(v - 0.966))) * 0.72, PAL["sage_trim_dk"])
    blend_rgb(sub, smoothstep(0.988, 0.996, v) * 0.55, PAL["sage_trim_dk"])

    # Subtle contact AO shadow directly beneath the 2 sculpted 3D chest buttons
    for v_btn in (0.715, 0.622):
        db = np.sqrt(((u - 0.50) / 0.022) ** 2 + ((v - (v_btn - 0.004)) / 0.022) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.70, 1.25, db)) * 0.36, PAL["dress_shd"])

    # Small embroidered sprays along alternate scallops, shaded by the skirt folds.
    for k in range(6):
        cx = (2 * k + 1) / 12
        for sign in (-1, 1):
            _draw_palm_frond(sub, u, v, cx + sign * 0.019, 0.136, 0.012, 0.052,
                             -sign * 32, PAL["sage_trim"], PAL["sage_pintuck"],
                             notch_count=2, flip_x=sign < 0)
        _draw_hibiscus_flower(sub, u, v, cx, 0.117, 0.021, 0.034)

    # 5. Scalloped Embroidered Hem Trim along bottom edge (v in [0.00, 0.072])
    # 12 crisp petal arches around circumference matching the 3D scalloped edge geometry!
    n_scallops = 12.0
    scallop_arch = np.abs(np.sin(u * n_scallops * math.pi))
    v_scal_edge = 0.022 + 0.030 * (scallop_arch ** 0.72)
    hem_band = smoothstep(v_scal_edge - 0.018, v_scal_edge - 0.010, v) * (1.0 - smoothstep(v_scal_edge, v_scal_edge + 0.008, v))
    below_scal = 1.0 - smoothstep(v_scal_edge - 0.014, v_scal_edge - 0.006, v)
    blend_rgb(sub, below_scal, PAL["dress_mid"])
    blend_rgb(sub, hem_band * 0.80, PAL["sage_pintuck"])
    scal_line = 1.0 - smoothstep(0.0025, 0.0060, np.abs(v - v_scal_edge))
    blend_rgb(sub, scal_line * 0.82, PAL["sage_trim_dk"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, v)) * 0.85, PAL["dress_ink"])

    # 6. HOYOVERSE CEL-FOLD SHADING MULTIPLIED OVER COTTON + TROPICAL PRINT!
    # Armpit-to-waist soft diagonal drape creases (bodice)
    paint_cel_fold(sub, u, v, (0.295, 0.84), (0.345, 0.74), (0.395, 0.62),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["dress_ink"], shadow_tint=(0.80, 0.84, 0.83), highlight_tint=(1.08, 1.08, 1.07))
    paint_cel_fold(sub, u, v, (0.705, 0.84), (0.655, 0.74), (0.605, 0.62),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["dress_ink"], shadow_tint=(0.80, 0.84, 0.83), highlight_tint=(1.08, 1.08, 1.07))

    # Graceful vertical A-line skirt drape flutes descending from waist into the scalloped hem!
    skirt_folds = [
        ((0.465, 0.52), (0.452, 0.30), (0.440, 0.06), -1.0),
        ((0.538, 0.52), (0.550, 0.30), (0.562, 0.06), 1.0),
        ((0.365, 0.50), (0.345, 0.28), (0.328, 0.06), -1.0),
        ((0.635, 0.50), (0.655, 0.28), (0.672, 0.06), 1.0),
        ((0.185, 0.50), (0.172, 0.28), (0.160, 0.06), 1.0),
        ((0.815, 0.50), (0.828, 0.28), (0.840, 0.06), -1.0),
        ((0.055, 0.48), (0.048, 0.26), (0.042, 0.06), 1.0),
        ((0.945, 0.48), (0.952, 0.26), (0.958, 0.06), -1.0),
    ]
    for p0, p1, p2, s_side in skirt_folds:
        paint_cel_fold(
            sub, u, v, p0, p1, p2,
            shadow_width=0.028, highlight_width=0.022, ink_width=0.0022,
            shadow_side=s_side, shadow_strength=0.36, highlight_strength=0.24, ink_strength=0.38,
            ink_rgb=PAL["dress_ink"], shadow_tint=(0.82, 0.85, 0.85), highlight_tint=(1.07, 1.07, 1.06),
        )

    # Gentle waist-gathering soft ripples
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.05, v_top=0.34, num_pleats=8, phase_offset=0.2,
        shadow_strength=0.22, highlight_strength=0.16, ink_rgb=PAL["dress_ink"],
        shadow_tint=(0.86, 0.89, 0.88), highlight_tint=(1.05, 1.05, 1.04), ink_strength=0.22,
    )

    # Crisp light summer cotton micro-weave!
    apply_soft_fabric_weave(sub, u, v, strength=0.013, weave_freq_u=210.0, weave_freq_v=180.0, fleece_mottle=0.010, seed=19)

    # =========================================================================
    # ZONE 2: Clean Single-Color Sundress Inner Lining (zero Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_DRESS_LINING)
    sub[..., :3] = PAL["dress_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 3: Peeking Pleated Pale-Slate & Cream Petticoat Ruffle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PETTICOAT)
    sub[..., :3] = PAL["petti_lit"]
    sub[..., 3] = 1.0
    pleat_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.05, -0.70, pleat_wave) * 0.85, PAL["petti_mid"])
    blend_rgb(sub, smoothstep(-0.62, -0.95, pleat_wave) * 0.78, PAL["petti_shd"])
    blend_rgb(sub, smoothstep(-0.88, -0.99, pleat_wave) * 0.72, PAL["petti_ink"])
    # Subtle soft shadow along upper tucked region right under the scalloped dress hem!
    blend_rgb(sub, smoothstep(0.55, 0.95, v) * 0.55, PAL["petti_shd"])
    # Crisp fine hem stitch along bottom edge
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.030, v)) * 0.72, PAL["petti_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=110.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=29)

    # =========================================================================
    # ZONE 4: Modest Enclosed Cream-White Under-Shorts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_UNDERSHORTS)
    sub[..., :3] = PAL["shorts_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.40, PAL["shorts_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * 0.42, PAL["shorts_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, v)) * 0.55, PAL["dress_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=37)

    # =========================================================================
    # ZONE 5: Shoulder Straps & Front Lacing Trim (pale sage-mint center + sage piping borders!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_STRAP_TRIM)
    sub[..., :3] = PAL["dress_lit"]
    sub[..., 3] = 1.0
    edge_d = np.minimum(u, 1.0 - u)
    blend_rgb(sub, 1.0 - smoothstep(0.14, 0.20, edge_d), PAL["sage_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.09, edge_d)) * 0.78, PAL["sage_trim_dk"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=60.0, weave_freq_v=140.0, fleece_mottle=0.008, seed=43)

    # =========================================================================
    # ZONE 6: 3D Sculpted Front Decorative Buttons (radial disc UV)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTONS)
    sub[..., :3] = PAL["btn_rim"]
    sub[..., 3] = 1.0
    r_b = np.sqrt(((u - 0.50) / 0.44) ** 2 + ((v - 0.50) / 0.44) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.68, 0.74, r_b), PAL["btn_face"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, np.abs(r_b - 0.72))) * 0.75, PAL["sage_trim_dk"])
    blend_rgb(sub, smoothstep(0.88, 0.98, r_b) * 0.70, PAL["sage_trim_dk"])
    # Twin small buttonholes + thread stitch
    for hx in (0.445, 0.555):
        dh = np.sqrt((u - hx) ** 2 + (v - 0.50) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.025, 0.040, dh), PAL["btn_hole"])
    d_st = _sd_segment(u, v, 0.445, 0.50, 0.555, 0.50)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, d_st)) * 0.70, PAL["sage_trim"])

    # =========================================================================
    # ZONE 7: Right-Wrist Dark-Brown Woven Leather Wrap Bracelet
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BRACELET)
    sub[..., :3] = PAL["leather_mid"]
    sub[..., 3] = 1.0
    # Crossed diagonal wrapped leather strap bands!
    diag1 = np.cos((u * 3.0 + v * 1.4) * math.pi * 2.0)
    diag2 = np.cos((u * 3.0 - v * 1.4) * math.pi * 2.0)
    strap_band = np.maximum(smoothstep(0.25, 0.75, diag1), smoothstep(0.25, 0.75, diag2))
    blend_rgb(sub, strap_band * 0.55, PAL["leather_hi"])
    gap_ink = (1.0 - smoothstep(-0.20, 0.15, np.maximum(diag1, diag2)))
    blend_rgb(sub, gap_ink * 0.82, PAL["leather_shd"])
    # Crisp dark borders along top & bottom edges of the wrap bracelet
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.11, np.minimum(v, 1.0 - v))) * 0.85, PAL["leather_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=80.0, weave_freq_v=50.0, fleece_mottle=0.014, seed=59)

    # =========================================================================
    # ZONE 8: Matching Warm Anime Skin (smoothly bridges cheek -> uniform neck/chest/body -> hand!)
    # v in [0.40, 0.85] is uniform seamless body/neck tone so neck-to-shoulder has ZERO tone seam!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    t_top = smoothstep(0.84, 0.98, v)[..., None]
    t_bot = (1.0 - smoothstep(0.02, 0.16, v))[..., None]
    col_body = np.array(skin_body, dtype=np.float32)[None, None, :]
    col_face = np.array(skin_face, dtype=np.float32)[None, None, :]
    col_hand = np.array(skin_hand, dtype=np.float32)[None, None, :]
    skin_grad = col_body * (1.0 - t_top) + col_face * t_top
    skin_grad = skin_grad * (1.0 - t_bot) + col_hand * t_bot
    sub[..., :3] = skin_grad
    sub[..., 3] = 1.0
    # Subtle soft warm chin shadow right under the jaw (v in [0.85, 0.98], u near 0.50)
    chin_shd = smoothstep(0.85, 0.98, v) * (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.55, skin_shd)

    # =========================================================================
    # ZONE 9: Summer Flat Sandal Cork/Woven Sole
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SANDAL_SOLE)
    sub[..., :3] = PAL["cork_mid"]
    sub[..., 3] = 1.0
    # Bottom thin dark outsole tread (v < 0.24)
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.26, v), PAL["sole_rubber"])
    # Woven cork midsole texture (v in [0.24, 0.78])
    in_cork = smoothstep(0.24, 0.28, v) * (1.0 - smoothstep(0.76, 0.80, v))
    cork_w = np.sin((u * 42.0 + v * 12.0) * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, cork_w) * in_cork * 0.35, PAL["cork_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, cork_w) * in_cork * 0.35, PAL["cork_shd"])
    # Soft cream footbed top surface (v >= 0.78)
    blend_rgb(sub, smoothstep(0.77, 0.82, v), PAL["footbed"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, np.abs(v - 0.78))) * 0.58, PAL["cork_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=120.0, weave_freq_v=60.0, fleece_mottle=0.015, seed=67)

    # =========================================================================
    # ZONE 10: Summer Sandal Leather Straps & Gold Buckle Accent
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SANDAL_STRAP)
    sub[..., :3] = PAL["strap_tan"]
    sub[..., 3] = 1.0
    # Soft highlight down center of leather strap + dark stitched edges
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.abs(v - 0.50))) * 0.45, PAL["strap_tan_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.16, np.minimum(v, 1.0 - v))) * 0.72, PAL["strap_tan_shd"])
    # Small brass buckle glint near outer ankle strap end (u in [0.84, 0.94])
    d_buck = np.maximum(np.abs(u - 0.88) - 0.045, np.abs(v - 0.50) - 0.28)
    blend_rgb(sub, (1.0 - smoothstep(-0.01, 0.01, d_buck)) * 0.90, PAL["brass"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=90.0, weave_freq_v=40.0, fleece_mottle=0.010, seed=73)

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


def build_ribbon_along_surface(
    name: str,
    spine: list[Vector],
    normals: list[Vector],
    half_widths: list[float],
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp closed flat cloth strap/ribbon following a snapped 3D spine & surface normals."""
    rings = []
    n = len(spine)
    # 8-vertex smooth beveled cloth strap cross-section (ALL points >= 0.0 so outer edges NEVER sink
    # underneath curved skin/cloth to cause jagged sawtooth Z-clipping!)
    profile = [
        (-1.00,  0.18),
        (-0.84,  0.76),
        (-0.36,  1.00),
        ( 0.36,  1.00),
        ( 0.84,  0.76),
        ( 1.00,  0.18),
        ( 0.65,  0.00),
        (-0.65,  0.00),
    ]
    for i, (pt, nrm, hw) in enumerate(zip(spine, normals, half_widths)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        n_ax = (nrm - tang * nrm.dot(tang))
        if n_ax.length_squared < 1e-8:
            n_ax = Vector((0.0, -1.0, 0.0))
        n_ax.normalize()
        w_ax = tang.cross(n_ax).normalized()
        ring = []
        for wu, nv_p in profile:
            ring.append(pt + w_ax * (wu * hw) + n_ax * (nv_p * thickness))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def build_button_disc(
    name: str,
    center: Vector,
    normal: Vector,
    radius: float,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    nu: int = 16,
) -> bpy.types.Object:
    """Build a crisp beveled 3D round button mapped radially to ZONE_BUTTONS."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(n_ax).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    # 3 concentric rings + front/back centers: back base -> outer bevel -> front rim -> center face
    ring_specs = [
        (0.95 * radius, -0.15 * thickness, 0.44),
        (1.00 * radius,  0.45 * thickness, 0.44),
        (0.84 * radius,  1.00 * thickness, 0.37),
        (0.55 * radius,  0.86 * thickness, 0.24),
    ]
    rings = []
    for r_k, h_k, uv_r in ring_specs:
        r_verts = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            p = center + u_ax * (math.cos(a) * r_k) + v_ax * (math.sin(a) * r_k) + n_ax * h_k
            r_verts.append((bm.verts.new(p), 0.50 + math.cos(a) * uv_r, 0.50 + math.sin(a) * uv_r))
        rings.append(r_verts)

    for ir in range(len(rings) - 1):
        for iu in range(nu):
            niu = (iu + 1) % nu
            v0, u0, w0 = rings[ir][iu]
            v1, u1, w1 = rings[ir][niu]
            v2, u2, w2 = rings[ir + 1][niu]
            v3, u3, w3 = rings[ir + 1][iu]
            f = bm.faces.new((v0, v1, v2, v3))
            for loop, (uu, vv) in zip(f.loops, ((u0, w0), (u1, w1), (u2, w2), (u3, w3))):
                loop[uv_layer].uv = zone_uv(uu, vv, zone)
                loop[taper_layer].uv = (1.0, 0.65)

    vc_front = bm.verts.new(center + n_ax * (0.82 * thickness))
    for iu in range(nu):
        niu = (iu + 1) % nu
        v0, u0, w0 = rings[-1][iu]
        v1, u1, w1 = rings[-1][niu]
        f = bm.faces.new((v0, v1, vc_front))
        for loop, (uu, vv) in zip(f.loops, ((u0, w0), (u1, w1), (0.50, 0.50))):
            loop[uv_layer].uv = zone_uv(uu, vv, zone)
            loop[taper_layer].uv = (1.0, 0.65)

    vc_back = bm.verts.new(center - n_ax * (0.15 * thickness))
    for iu in range(nu):
        niu = (iu + 1) % nu
        v0, _, _ = rings[0][niu]
        v1, _, _ = rings[0][iu]
        f = bm.faces.new((v0, v1, vc_back))
        for loop in f.loops:
            loop[uv_layer].uv = zone_uv(0.50, 0.50, zone)
            loop[taper_layer].uv = (1.0, 0.0)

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


def snap_pts_to_mesh(
    target_obj: bpy.types.Object,
    pts: list[Vector],
    offset: float,
    fallback_dir: Vector = Vector((0.0, -1.0, 0.0)),
) -> tuple[list[Vector], list[Vector]]:
    snapped: list[Vector] = []
    normals: list[Vector] = []
    for p in pts:
        ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_dir.normalized()
            if n_out.dot(fallback_dir) < -0.35:
                n_out = -n_out
            snapped.append(loc + n_out * offset)
            normals.append(n_out)
        else:
            n_out = fallback_dir.normalized()
            snapped.append(p)
            normals.append(n_out)
    return snapped, normals


def transfer_weights_from_obj(
    obj: bpy.types.Object,
    src_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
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


# -----------------------------------------------------------------------------
# Main Garment Assembly: Leisurely Holiday (`rose-slate-skirt`, woman -> woman+girl)
# -----------------------------------------------------------------------------

def build_rose_slate_skirt() -> dict[str, Any]:
    body_key = "woman"
    out_stem = "rose-slate-skirt"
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
    build_rose_slate_skirt_atlas(template_atlas, atlas_path, size=2048)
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
    p_el_l = bone_pos(arm, "LeftForearm")
    p_wr_l = bone_pos(arm, "LeftWrist")
    p_th_l = bone_pos(arm, "LeftThigh")
    p_kn_l = bone_pos(arm, "LeftLeg")
    p_ft_l = bone_pos(arm, "LeftFoot")

    hips_z = p_hips.z
    chest_z = p_chest.z
    head_z = p_head.z
    sh_z = p_sh_l.z
    neck_z = head_z - 0.044
    s = head_z / 1.3723

    # Measure exact top wrist boundary centers of MannequinBody BEFORE culling so bare forearms
    # meet the hands seamlessly with ZERO gap and ZERO step!
    vg_names_m = {vg.index: vg.name for vg in mannequin.vertex_groups}
    wrist_ring_center: dict[str, Vector] = {}
    wrist_ring_radius: dict[str, float] = {}
    for side in ("Left", "Right"):
        pw = bone_pos(arm, f"{side}Wrist")
        pts = []
        for v in mannequin.data.vertices:
            bn, bw = "", -1.0
            for g in v.groups:
                if g.weight > bw:
                    bw, bn = g.weight, vg_names_m.get(g.group, "")
            if bn == f"{side}Wrist" and v.co.z > pw.z - 0.010 * s:
                pts.append(v.co.copy())
        if pts:
            c_w = sum(pts, Vector((0.0, 0.0, 0.0))) / float(len(pts))
            r_w = sum((p - c_w).length for p in pts) / float(len(pts))
            wrist_ring_center[side] = c_w
            wrist_ring_radius[side] = r_w
        else:
            wrist_ring_center[side] = pw
            wrist_ring_radius[side] = 0.0170 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody keeping ONLY Head + Hands, UVs u *= 0.5)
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
        # Explicitly delete ONLY covered torso/limb bones so Head, Wrists, AND all 10 articulated fingers stay intact!
        if dom in covered_bones:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Female Body Profile & ONE CONTINUOUS WELDED BARE UPPER TORSO + NECK + ARMS!
    # Built as a SINGLE strictly-monotonic continuous manifold mesh (chest -> collarbone -> trapezius
    # -> neck -> inside jaw, welded 1-to-1 to rounded deltoid shoulders + bare anime arms!) so there
    # is ZERO separate NeckSkin seam, ZERO collarbone fold/shelf, and 100% exact Left == Right symmetry!
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.008 * s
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

    nk_r = 0.0355 * s
    n_skin_u = 48
    # Vertical rings 2..6 (4 vertical steps) x 8 cols -> 2*(4+8) = 24-vert armhole loop!
    # Rings 6..12 rise STRICTLY MONOTONICALLY through a smooth clavicle/trapezius fillet into the
    # continuous neck and deep inside the jaw (`head_z + 0.046*s`) — ZERO separate NeckSkin seam!
    # Spec: (v_uv, z_r, pad, neck_blend)
    skin_v_levels = [
        (0.42, sh_z - 0.135 * s, -0.008 * s, 0.00),  # 0 tucked deeply inside bodice
        (0.46, sh_z - 0.095 * s, -0.006 * s, 0.00),  # 1 inside upper bodice
        (0.50, sh_z - 0.062 * s, -0.004 * s, 0.00),  # 2 <- armhole bottom (armpit, inside bodice)
        (0.55, sh_z - 0.032 * s, -0.002 * s, 0.00),  # 3 upper chest/back (clear of bodice rim)
        (0.60, sh_z - 0.006 * s,  0.000 * s, 0.00),  # 4 lower clavicle
        (0.64, sh_z + 0.011 * s,  0.000 * s, 0.12),  # 5 upper clavicle / shoulder slope
        (0.68, sh_z + 0.024 * s,  0.000 * s, 0.36),  # 6 <- armhole top (smooth trapezius shoulder crest)
        (0.72, neck_z + 0.006 * s, 0.000 * s, 0.68), # 7 smooth clavicle-to-neck fillet
        (0.76, neck_z + 0.016 * s, 0.000 * s, 0.90), # 8 lower neck base
        (0.80, neck_z + 0.028 * s, 0.000 * s, 1.00), # 9 mid neck
        (0.86, head_z - 0.006 * s, 0.000 * s, 1.00), # 10 upper neck (smooth chin-shadow zone)
        (0.93, head_z + 0.016 * s, 0.000 * s, 1.00), # 11 under-jaw
        (1.00, head_z + 0.046 * s, 0.000 * s, 1.00), # 12 deep inside cranium/jaw!
    ]
    for k_chk in range(len(skin_v_levels) - 1):
        if skin_v_levels[k_chk + 1][1] <= skin_v_levels[k_chk][1] + 1e-4:
            raise RuntimeError(
                f"Non-monotonic bare torso/neck ring Z at {k_chk}: "
                f"{skin_v_levels[k_chk][1]:.4f} -> {skin_v_levels[k_chk + 1][1]:.4f}"
            )

    skin_torso_rings = []
    skin_torso_vs = []
    for idx_sv, (v_uv, z_r, pad, t_nk) in enumerate(skin_v_levels):
        yf, yb, rx = body.torso_bounds(min(z_r, body.z_neck_top))
        # Taper smoothly into canonical anime neck cylinder (`nk_r`) and narrow gently inside jaw
        neck_scale = 1.00
        if idx_sv == 10:
            neck_scale = 0.97
        elif idx_sv == 11:
            neck_scale = 0.94
        elif idx_sv >= 12:
            neck_scale = 0.85
        rx_nk = nk_r * neck_scale
        yf_nk = -nk_r * (0.96 if idx_sv <= 10 else (0.92 if idx_sv == 11 else 0.80))
        yb_nk = nk_r * (0.92 if idx_sv <= 10 else (0.88 if idx_sv == 11 else 0.80))
        if t_nk > 0.0:
            rx = rx * (1.0 - t_nk) + rx_nk * t_nk
            yf = yf * (1.0 - t_nk) + yf_nk * t_nk
            yb = yb * (1.0 - t_nk) + yb_nk * t_nk
        ring = []
        for iu in range(n_skin_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_skin_u)
            # Inside the covered front/back bodice zone (below z_r <= sh_z - 0.030*s), tuck skin slightly inward
            cov_t = _sstep(sh_z - 0.020 * s, sh_z - 0.055 * s, z_r)
            fb_mask = abs(math.cos(az)) ** 1.4
            extra_in = -0.0045 * s * cov_t * fb_mask
            x_p, y_p = body.eval_torso_xy(az, yf - (pad + extra_in), yb + (pad + extra_in), rx + pad)
            ring.append(Vector((x_p, y_p, z_r)))
        skin_torso_rings.append(ring)
        skin_torso_vs.append(v_uv)

    bare_arm_rings_by_side: dict[str, list[list[Vector]]] = {}
    bare_arm_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        p_wr_ring = wrist_ring_center[side]
        r_wr_ring = wrist_ring_radius[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = p_el - p_sh
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = p_wr_ring - p_el
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr_ring, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        # Slender, graceful anatomical anime bare arm + 3-ring rounded deltoid shoulder dome!
        # Indices 3..6 form the 2.8 cm wrist-bracelet zone (expanded radially on Right arm only!).
        # (pt, rx_out, ry_fwd, v_uv, custom_tang_or_None)
        arm_profile = [
            (p_wr_ring + arm_dir_f_n * (0.008 * s), r_wr_ring * 0.88, r_wr_ring * 0.86, 0.02, None),  # 0 tucked cleanly inside hand!
            (p_wr_ring,                              r_wr_ring * 1.01, r_wr_ring * 0.99, 0.05, None),  # 1 exact wrist boundary match!
            (p_el.lerp(p_wr_ring, 0.945),            0.0176 * s,       0.0172 * s,       0.08, None),  # 2 bare wrist just above hand
            (p_el.lerp(p_wr_ring, 0.905),            0.0185 * s,       0.0180 * s,       0.12, None),  # 3 bracelet bottom lip
            (p_el.lerp(p_wr_ring, 0.865),            0.0196 * s,       0.0190 * s,       0.15, None),  # 4 bracelet lower-mid
            (p_el.lerp(p_wr_ring, 0.815),            0.0208 * s,       0.0202 * s,       0.18, None),  # 5 bracelet upper-mid
            (p_el.lerp(p_wr_ring, 0.770),            0.0218 * s,       0.0212 * s,       0.21, None),  # 6 bracelet top lip
            (p_el.lerp(p_wr_ring, 0.650),            0.0238 * s,       0.0232 * s,       0.27, None),  # 7 mid forearm
            (p_el.lerp(p_wr_ring, 0.440),            0.0260 * s,       0.0252 * s,       0.34, None),  # 8 upper forearm swell
            (p_el.lerp(p_wr_ring, 0.200),            0.0268 * s,       0.0260 * s,       0.40, None),  # 9 below elbow
            (p_el,                                   0.0264 * s,       0.0258 * s,       0.45, None),  # 10 sleek elbow joint
            (p_sh.lerp(p_el, 0.760),                 0.0282 * s,       0.0274 * s,       0.50, None),  # 11 lower biceps
            (p_sh.lerp(p_el, 0.500),                 0.0306 * s,       0.0298 * s,       0.55, None),  # 12 mid biceps
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.270),                 0.0332 * s,       0.0324 * s,       0.60, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.026 * s)), 0.0358 * s, 0.0348 * s, 0.64, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.012 * s, 0.0, -0.016 * s)), 0.0378 * s, 0.0364 * s, 0.68, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        a_rings = []
        a_vs = []
        n_su = 24  # Exact 1-to-1 match with 24-vert bare shoulder armhole!
        pts_only = [item[0] for item in arm_profile]
        for i, (pt, rx_a, ry_a, v_uv, custom_tang) in enumerate(arm_profile):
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

            # On Right arm ONLY (`side == "Right"`), sculpt the dark-brown woven leather wrap bracelet
            # smoothly on rings 3..6 (zero extra vertices -> 100% exact Left == Right bone symmetry!)
            brac_push = 0.0
            if side == "Right" and i in (3, 4, 5, 6):
                brac_push = (0.0020 if i in (3, 6) else 0.0030) * s

            ring = []
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                # Subtle crossed-wrap thickness modulation on the leather bracelet
                wrap_mod = 0.0005 * s * math.cos(2.0 * a + i * 0.9) if brac_push > 0.0 else 0.0
                ring.append(pt + out_ax * (ca * (rx_a + brac_push + wrap_mod)) + fwd_ax * (sa * (ry_a + brac_push + wrap_mod)))
            a_rings.append(ring)
            a_vs.append(v_uv)

        bare_arm_rings_by_side[side] = a_rings
        bare_arm_vs_by_side[side] = a_vs

    def w_bare_upper_arms(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            # Smooth Chest -> Head blend along the integrated continuous neck (capped at 0.88 Head
            # so anime_face.py never chops off the neck during woman -> girl refit!)
            if co.z > head_z - 0.042 * s:
                t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
                return {"Chest": 1.0 - t_hd, "Head": t_hd}
            return {"Chest": 1.0}
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, df, lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        tf = (co - pel).dot(df) / lf
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.022 * s, -0.032 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        if tf < -0.18:
            return {f"{side_name}Arm": 1.0}
        if tf < 0.18:
            t_el = _sstep(-0.18, 0.18, tf)
            return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
        if tf < 0.86:
            return {f"{side_name}Forearm": 1.0}
        # Smooth forearm -> wrist join reaching 100% Wrist right at the tucked hand rim!
        t_wr = _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    bare_arms_obj = build_welded_top_with_sleeves(
        f"{out_stem}_BareUpperArms",
        torso_rings=skin_torso_rings,
        torso_vs=skin_torso_vs,
        torso_zone=ZONE_SKIN,
        sleeve_zone=ZONE_SKIN,
        armhole_iv_range=(2, 6),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=bare_arm_rings_by_side,
        sleeve_vs_by_side=bare_arm_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bare_upper_arms,
        taper_val=0.0,
    )

    # Apply 3 passes of gentle Laplacian fairing across the collarbone-to-neck fillet
    # (`z in [sh_z - 0.012*s, neck_z + 0.024*s]` and `|x| < 0.088*s`) so the neck melts into the
    # chest and trapezius as one butter-smooth anime surface with zero crease or step!
    bm_fa = bmesh.new()
    bm_fa.from_mesh(bare_arms_obj.data)
    fillet_verts = [
        v for v in bm_fa.verts
        if (sh_z - 0.012 * s) <= v.co.z <= (neck_z + 0.024 * s) and abs(v.co.x) < 0.088 * s
    ]
    if fillet_verts:
        for _ in range(3):
            bmesh.ops.smooth_vert(bm_fa, verts=fillet_verts, factor=0.45, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bmesh.ops.recalc_face_normals(bm_fa, faces=bm_fa.faces)
        bm_fa.to_mesh(bare_arms_obj.data)
    bm_fa.free()
    bare_arms_obj.data.update()

    # Suppress inverted-hull outline strictly on the tucked inside-jaw top ring & inside-hand wrist tip
    # (NEVER at the visible collarbone/neck base — keeping the continuous silhouette smooth & clean!)
    uv1_ba = bare_arms_obj.data.uv_layers.get("OutlineTaper")
    if uv1_ba is not None:
        for poly in bare_arms_obj.data.polygons:
            verts_p = [bare_arms_obj.data.vertices[vi].co for vi in poly.vertices]
            max_z_p = max(vp.z for vp in verts_p)
            min_z_p = min(vp.z for vp in verts_p)
            if max_z_p >= head_z + 0.014 * s or min_z_p <= min(wrist_ring_center["Left"].z, wrist_ring_center["Right"].z) - 0.002 * s:
                for li in poly.loop_indices:
                    uv1_ba.data[li].uv = (1.0, 0.0)

    # Remap the sculpted Right-wrist bracelet polygons (co.x < 0, tf in [0.765, 0.910]) to ZONE_BRACELET!
    # Preserves 100% exact Left == Right vertex count and bone weights while painting the woven leather bracelet!
    uv0_ba = bare_arms_obj.data.uv_layers.get("UVMap")
    if uv0_ba is not None:
        _, pel_r, pwr_r, _, _, df_r, lf_r = arm_axes["Right"]
        for poly in bare_arms_obj.data.polygons:
            verts_p = [bare_arms_obj.data.vertices[vi].co for vi in poly.vertices]
            if any(vp.x > -0.10 * s for vp in verts_p):
                continue
            tfs = [(vp - pel_r).dot(df_r) / lf_r for vp in verts_p]
            if min(tfs) >= 0.762 and max(tfs) <= 0.912:
                for li in poly.loop_indices:
                    vco = bare_arms_obj.data.vertices[bare_arms_obj.data.loops[li].vertex_index].co
                    tf_v = _clamp01(((vco - pel_r).dot(df_r) / lf_r - 0.768) / 0.140)
                    proj = pel_r + df_r * ((vco - pel_r).dot(df_r))
                    rel = vco - proj
                    ang = (math.atan2(rel.y, rel.x) + math.pi) / (2.0 * math.pi)
                    uv0_ba.data[li].uv = zone_uv(ang, 1.0 - tf_v, ZONE_BRACELET)

    # -------------------------------------------------------------------------
    # 4. MAIN ONE-PIECE SUMMER SUNDRESS (Double-Walled Continuous Manifold!)
    # Airy A-line tank-style sundress over AnimeBodyProfile, integrated sleeveless armhole peaks,
    # crisp scalloped hem, clean single-color inner lining (`OutlineTaper = 1.0`), smooth skirt drape!
    # -------------------------------------------------------------------------
    z_neck_dress = sh_z - 0.036 * s     # ~1.267 (tailored summer square neckline below collarbone)
    z_waist = hips_z + 0.088 * s        # ~1.060 (graceful high-natural waist)
    z_skirt_hem = p_th_l.lerp(p_kn_l, 0.72).z  # ~0.652 (breezy above-knee summer sundress hem!)

    n_du = 60  # High circumferential smoothness for 12 crisp scalloped hem arches & airy pleats!

    # Spec: (v_uv, z, ex, ef, eb, flare_x, flare_f, flare_b, pleat_amp, scallop_w, is_lining)
    dress_specs = [
        # --- Inner Single-Color Skirt Lining (strictly 12-16 mm INSIDE outer dress flutes, OutlineTaper = 1.0!) ---
        (0.45, hips_z - 0.025 * s,      0.002 * s, 0.002 * s, 0.002 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.0, 0.0, True),
        (0.30, z_skirt_hem + 0.165 * s, 0.003 * s, 0.003 * s, 0.004 * s, 0.034 * s, 0.028 * s, 0.028 * s, 0.0, 0.0, True),
        (0.15, z_skirt_hem + 0.075 * s, 0.004 * s, 0.004 * s, 0.005 * s, 0.064 * s, 0.052 * s, 0.054 * s, 0.15, 0.15, True),
        (0.03, z_skirt_hem + 0.010 * s, 0.007 * s, 0.007 * s, 0.009 * s, 0.100 * s, 0.078 * s, 0.084 * s, 0.85, 0.88, True),
        # --- Clean 4.5 mm Rolled Scalloped Hem Bottom Lip ---
        (0.00, z_skirt_hem,             0.012 * s, 0.012 * s, 0.014 * s, 0.110 * s, 0.089 * s, 0.095 * s, 1.0, 1.0, False),
        # --- Outer Flared A-Line Skirt (dense ~2.4 cm rings for smooth walking cloth bend!) ---
        (0.06, z_skirt_hem + 0.036 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.100 * s, 0.082 * s, 0.085 * s, 0.92, 0.45, False),
        (0.14, z_skirt_hem + 0.082 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.086 * s, 0.072 * s, 0.072 * s, 0.80, 0.12, False),
        (0.22, z_skirt_hem + 0.130 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.074 * s, 0.062 * s, 0.060 * s, 0.65, 0.0, False),
        (0.30, z_skirt_hem + 0.178 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.060 * s, 0.050 * s, 0.048 * s, 0.50, 0.0, False),
        (0.38, z_skirt_hem + 0.228 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.046 * s, 0.038 * s, 0.035 * s, 0.35, 0.0, False),
        (0.45, z_skirt_hem + 0.278 * s, 0.010 * s, 0.010 * s, 0.012 * s, 0.032 * s, 0.026 * s, 0.024 * s, 0.22, 0.0, False),
        (0.51, hips_z - 0.005 * s,      0.010 * s, 0.009 * s, 0.010 * s, 0.020 * s, 0.018 * s, 0.014 * s, 0.12, 0.0, False),
        (0.58, hips_z + 0.042 * s,      0.009 * s, 0.008 * s, 0.010 * s, 0.008 * s, 0.008 * s, 0.008 * s, 0.06, 0.0, False),
        # --- Softly Skimmed Summer Sundress Waist & S-Curve Bodice (narrower than LeftArm.x!) ---
        (0.65, z_waist + 0.028 * s,     0.008 * s, 0.009 * s, 0.010 * s, 0.002 * s, 0.002 * s, 0.004 * s, 0.02, 0.0, False),
        (0.73, chest_z + 0.028 * s,     0.008 * s, 0.011 * s, 0.010 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, 0.0, False),
        (0.81, chest_z + 0.072 * s,     0.008 * s, 0.012 * s, 0.010 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, 0.0, False),
        (0.89, sh_z - 0.082 * s,        0.008 * s, 0.012 * s, 0.010 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, 0.0, False),
        (0.95, sh_z - 0.056 * s,        0.008 * s, 0.012 * s, 0.010 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, 0.0, False),
        (1.00, z_neck_dress,            0.007 * s, 0.011 * s, 0.009 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, 0.0, False),
        # --- Rolled Top Neckline Return (tucked cleanly inward onto skin, OutlineTaper = 1.0!) ---
        (0.98, z_neck_dress - 0.006 * s, -0.003 * s, -0.003 * s, -0.003 * s, 0.0, 0.0, 0.0, 0.0, 0.0, True),
    ]

    # Reference hip base dimensions at z_pelv_bot so A-line flare expands smoothly from hip -> hem!
    yf_hip_ref, yb_hip_ref, rx_hip_ref = body.torso_bounds(body.z_pelv_bot)

    dress_rings = []
    dress_vs = []
    dress_ring_zones = []
    dress_ring_tapers = []

    for idx_s, (v_uv, z_r, ex, ef, eb, flx, flf, flb, p_amp, sc_w, is_lin) in enumerate(dress_specs):
        # Smooth continuous A-line bell flow from lumbar waist over the seat down to hem (no back bump!)
        if z_r < body.z_pelv_bot:
            yf_b, yb_b, rx_b = yf_hip_ref, yb_hip_ref, rx_hip_ref
            # Smooth glute-to-hem back line (slightly gentler base yb so side silhouette flows smoothly!)
            yb_b = min(yb_b, 0.098 * s)
        else:
            yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.30)
            if z_r < hips_z + 0.05 * s:
                yb_b = min(yb_b, 0.100 * s)

        # Keep upper ribcage strictly inside LeftArm.x (= 0.118 * s) so bare arms hang cleanly outside bodice!
        rx_cur = rx_b + ex + flx
        if z_r >= z_waist and not is_lin:
            rx_cur = min(rx_cur, abs(p_sh_l.x) - 0.005 * s)
        yf_cur = yf_b - ef - flf
        yb_cur = yb_b + eb + flb

        ring = []
        for iu in range(n_du):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_du)
            cf = math.cos(az)
            sa = abs(math.sin(az))
            flute = (
                0.0055 * s * p_amp * (0.65 * math.cos(8.0 * az + 0.3) + 0.35 * math.cos(12.0 * az))
                + 0.004 * s * p_amp * (1.0 - math.cos(12 * az))
            )
            x_p, y_p = body.eval_torso_xy(az, yf_cur - flute, yb_cur + flute, rx_cur + flute)
            z_cur = z_r

            # Crisp 3D scalloped petal-arch edge right along the bottom hem (12 arches around circumference!)
            if sc_w > 0.0:
                u01 = iu / float(n_du)
                arch = abs(math.sin(u01 * 12.0 * math.pi)) ** 0.72
                z_cur += (0.0095 * s * sc_w) * (1.0 - arch)

            # Integrated tank-sundress bodice contour at top neckline & armholes (matching reference!):
            # Raises smoothly into the wide tank straps at |az| ~ 42 deg (front) & ~138 deg (back),
            # keeping the square neckline crisp across center front & dipping cleanly under the armpits!
            if idx_s >= 15:
                t_arm_top = _sstep(14.0, 18.0, float(idx_s))
                arm_dip = (0.044 * s) * (sa ** 2.8) * t_arm_top
                abs_az = abs(az)
                # Front strap peak (around |az| ~ 0.72 rad) and back strap peak (|az| ~ 2.42 rad)
                pk_front = math.exp(-((abs_az - 0.72) / 0.26) ** 2)
                pk_back = math.exp(-((abs_az - 2.42) / 0.26) ** 2)
                strap_lift = (0.018 * s * pk_front + 0.016 * s * pk_back) * t_arm_top
                z_cur = z_cur - arm_dip + strap_lift

            ring.append(Vector((x_p, y_p, z_cur)))

        dress_rings.append(ring)
        dress_vs.append(v_uv)
        if idx_s < len(dress_specs) - 1:
            next_is_lin = dress_specs[idx_s + 1][10]
            if is_lin or next_is_lin:
                # Inner lining uses clean single-color zone & OutlineTaper = 1.0 (zero Z-fighting!)
                if idx_s == 3:
                    # Hem turnover face uses outer dress color so outer rim stays crisp!
                    dress_ring_zones.append(ZONE_DRESS)
                    dress_ring_tapers.append(0.0)
                else:
                    dress_ring_zones.append(ZONE_DRESS_LINING)
                    dress_ring_tapers.append(1.0)
            else:
                dress_ring_zones.append(ZONE_DRESS)
                dress_ring_tapers.append(0.0)

    def w_sundress(co: Vector) -> dict[str, float]:
        # Contact-physics skirt weights (Hips + SkirtFront + SkirtBack): skirt stays naturally at rest
        # until the advancing leg physically touches it, then rides flush and retracts with inertia!
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.025 * s, max_drop=0.96,
            fb_half_span=0.045, ramp_len=0.12,
        )

    sundress_obj = build_loft_mesh(
        f"{out_stem}_Sundress",
        dress_rings,
        ZONE_DRESS,
        outfit_col,
        mat,
        bone_names,
        w_sundress,
        closed_u=True,
        taper_val=0.0,
        v_coords=dress_vs,
        per_ring_zones=dress_ring_zones,
        per_ring_tapers=dress_ring_tapers,
    )

    # -------------------------------------------------------------------------
    # 5. PEEKING BOX-PLEATED PETTICOAT / UNDERSKIRT RUFFLE (matches Leisurely Holiday hem!)
    # Starts tucked cleanly inside the sundress & emerges ~2.6 cm below the scalloped arches!
    # -------------------------------------------------------------------------
    z_petti_bot = z_skirt_hem - 0.026 * s
    z_petti_top = z_skirt_hem + 0.058 * s
    n_pu = 60
    petti_specs = [
        # Inner lining return (OutlineTaper = 1.0)
        (0.40, z_petti_bot + 0.036 * s, 0.064 * s, 0.050 * s, 0.058 * s, 0.25, True),
        (0.05, z_petti_bot + 0.004 * s, 0.079 * s, 0.062 * s, 0.072 * s, 0.85, True),
        # Outer pleated ruffle wall
        (0.00, z_petti_bot,             0.083 * s, 0.065 * s, 0.076 * s, 1.00, False),
        (0.28, z_petti_bot + 0.022 * s, 0.076 * s, 0.060 * s, 0.070 * s, 0.88, False),
        (0.62, z_petti_bot + 0.048 * s, 0.066 * s, 0.052 * s, 0.061 * s, 0.55, False),
        (1.00, z_petti_top,             0.052 * s, 0.040 * s, 0.048 * s, 0.20, False),
    ]
    petti_rings = []
    petti_vs = []
    petti_tapers = []
    for idx_p, (v_uv, z_p, flx, flf, flb, p_amp, is_lin) in enumerate(petti_specs):
        rx_p = rx_hip_ref + 0.006 * s + flx
        yf_p = yf_hip_ref - 0.006 * s - flf
        yb_p = yb_hip_ref + 0.008 * s + flb
        ring = []
        for iu in range(n_pu):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pu)
            # Crisp 18-wave box-pleat ruffle matching the painted ZONE_PETTICOAT pleats!
            pleat = 0.0048 * s * p_amp * math.cos(18.0 * az)
            x_p, y_p = body.eval_torso_xy(az, yf_p - pleat, yb_p + pleat, rx_p + pleat)
            ring.append(Vector((x_p, y_p, z_p)))
        petti_rings.append(ring)
        petti_vs.append(v_uv)
        if idx_p < len(petti_specs) - 1:
            petti_tapers.append(1.0 if (is_lin or petti_specs[idx_p + 1][6]) and idx_p != 1 else 0.12)

    petti_obj = build_loft_mesh(
        f"{out_stem}_Petticoat",
        petti_rings,
        ZONE_PETTICOAT,
        outfit_col,
        mat,
        bone_names,
        w_sundress,
        closed_u=True,
        taper_val=0.12,
        v_coords=petti_vs,
        per_ring_tapers=petti_tapers,
    )

    # -------------------------------------------------------------------------
    # 6. MODEST ENCLOSED UNDER-SHORTS (Welded Bifurcated Safety Shorts, Left == Right > 0!)
    # Discreetly concealed beneath the flared sundress & petticoat for 100% modest coverage!
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_us_top = hips_z + 0.024 * s
    z_us_hem = p_th_l.lerp(p_kn_l, 0.44).z  # ~0.774 (12 cm above skirt hem!)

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
        yf, yb, rx = body.torso_draped(z, ease_x=0.004 * s, ease_front=0.004 * s, ease_back=0.006 * s, waist_fill=0.0)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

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
        n_lu = 24
        for z_l, ex, ef, eb, v_uv in us_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                dx = sgn * math.cos(a) * rx_d
                dy = yc - math.sin(a) * ry_h
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
            l_rings.append(ring)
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
        taper_val=1.0,  # Concealed under-shorts: zero outer outline poking through flared skirt!
    )

    # -------------------------------------------------------------------------
    # 7. SURFACE-LOCKED SHOULDER STRAPS, 3D CRISS-CROSS LACING & 2 SCULPTED CHEST BUTTONS!
    # Every trim is snapped via `closest_point_on_mesh` and weighted via `DATA_TRANSFER`!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    # (a) Tailored Sleeveless Tank-Sundress Shoulder Straps (40-station full-width surface-conformed!
    # Every vertex across the strap width is individually conformed outside BareUpperArms/Sundress
    # and faired lengthwise -> razor-smooth continuous strap edges, ZERO sawtooth Z-clipping!)
    strap_objs: dict[str, bpy.types.Object] = {}
    max_strap_gap = 0.0
    strap_profile = [
        (-1.00, 0.0010 * s),  # left outer beveled edge (+1.0 mm clear of skin!)
        (-0.82, 0.0024 * s),  # left top bevel
        (-0.35, 0.0029 * s),  # left-center crown
        ( 0.35, 0.0029 * s),  # right-center crown
        ( 0.82, 0.0024 * s),  # right top bevel
        ( 1.00, 0.0010 * s),  # right outer beveled edge (+1.0 mm clear of skin!)
        ( 0.65, 0.0007 * s),  # inner underside right (cleanly above skin, never sinking!)
        (-0.65, 0.0007 * s),  # inner underside left
    ]
    n_prof = len(strap_profile)
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        raw_pts = []
        smooth_nrms = []
        n_st = 40
        for k in range(n_st):
            t = k / float(n_st - 1)
            ang = math.pi * t  # 0 = front bodice rim, pi/2 = shoulder crest, pi = back bodice rim
            x_s = sgn * (0.068 * s + 0.015 * s * math.sin(ang))
            y_s = -math.cos(ang) * (0.098 * s if math.cos(ang) >= 0.0 else 0.094 * s)
            z_s = (z_neck_dress - 0.010 * s) + (0.074 * s) * (math.sin(ang) ** 0.85)
            raw_pts.append(Vector((x_s, y_s, z_s)))
            smooth_nrms.append(Vector((sgn * 0.22 * math.sin(ang), -math.cos(ang), math.sin(ang))).normalized())

        # Snap centerline onto exact outer skin/bodice surface & smooth gently
        spine = []
        for k, (pt, sn) in enumerate(zip(raw_pts, smooth_nrms)):
            use_dress = (k <= 3 or k >= n_st - 4)
            target = sundress_obj if use_dress else bare_arms_obj
            ok, loc, _nrm, _fi = target.closest_point_on_mesh(pt)
            spine.append((loc + sn * (0.0010 * s)) if ok else pt)
        for _ in range(5):
            sm = [spine[0]]
            for k in range(1, n_st - 1):
                avg = 0.25 * spine[k - 1] + 0.50 * spine[k] + 0.25 * spine[k + 1]
                sm.append(spine[k].lerp(avg, 0.48))
            sm.append(spine[-1])
            for k in range(n_st):
                sn = smooth_nrms[k]
                use_dress = (k <= 3 or k >= n_st - 4)
                target = sundress_obj if use_dress else bare_arms_obj
                ok, loc, _nrm, _fi = target.closest_point_on_mesh(sm[k])
                if ok:
                    sm[k] = loc + sn * (0.0010 * s)
            spine = sm

        # Build full-width surface-conformed rings: EVERY profile vertex (especially left & right edges)
        # is snapped individually onto the curved skin/bodice surface so edges NEVER sink into the chest!
        hws = [((0.0148 - 0.0022 * math.sin((k / float(n_st - 1)) * math.pi)) * s) for k in range(n_st)]
        strap_rings: list[list[Vector]] = []
        for k in range(n_st):
            tang = spine[min(n_st - 1, k + 1)] - spine[max(0, k - 1)]
            tang = tang.normalized() if tang.length_squared > 1e-10 else Vector((0.0, 0.0, -1.0))
            n_ax = smooth_nrms[k] - tang * smooth_nrms[k].dot(tang)
            n_ax = n_ax.normalized() if n_ax.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            w_ax = tang.cross(n_ax).normalized()
            use_dress = (k <= 3 or k >= n_st - 4)
            target = sundress_obj if use_dress else bare_arms_obj
            ring = []
            for wu, h_out in strap_profile:
                probe = spine[k] + w_ax * (wu * hws[k])
                ray_orig = probe + n_ax * (0.045 * s)
                ray_dir = -n_ax
                best_t = 1e9
                best_hit = None
                targets = (bare_arms_obj, sundress_obj) if use_dress else (bare_arms_obj,)
                for tgt in targets:
                    ok_r, loc_r, _nr, _fr = tgt.ray_cast(ray_orig, ray_dir, distance=0.095 * s)
                    if ok_r:
                        dist_r = (loc_r - ray_orig).dot(ray_dir)
                        if dist_r < best_t:
                            best_t = dist_r
                            best_hit = loc_r
                if best_hit is not None:
                    best_p = best_hit + n_ax * h_out
                else:
                    ok_s, loc_s, _ns, _fs = bare_arms_obj.closest_point_on_mesh(probe)
                    best_p = (loc_s + n_ax * h_out) if ok_s else (probe + n_ax * h_out)
                ring.append(best_p)
            strap_rings.append(ring)

        # 5-pass lengthwise fairing along every column + strict raycast clearance floor & ceiling!
        for _ in range(5):
            new_rings = [strap_rings[0]]
            for k in range(1, n_st - 1):
                nr = []
                sn = smooth_nrms[k]
                use_dress = (k <= 3 or k >= n_st - 4)
                targets = (bare_arms_obj, sundress_obj) if use_dress else (bare_arms_obj,)
                for j in range(n_prof):
                    avg = 0.25 * strap_rings[k - 1][j] + 0.50 * strap_rings[k][j] + 0.25 * strap_rings[k + 1][j]
                    p_sm = strap_rings[k][j].lerp(avg, 0.50)
                    ray_orig = p_sm + sn * (0.045 * s)
                    best_t = 1e9
                    best_hit = None
                    for tgt in targets:
                        ok_r, loc_r, _nr, _fr = tgt.ray_cast(ray_orig, -sn, distance=0.095 * s)
                        if ok_r:
                            dist_r = (loc_r - ray_orig).dot(-sn)
                            if dist_r < best_t:
                                best_t = dist_r
                                best_hit = loc_r
                    if best_hit is not None:
                        cur_h = (p_sm - best_hit).dot(sn)
                        min_h = strap_profile[j][1] * 0.90
                        max_h = strap_profile[j][1] + 0.0007 * s
                        if cur_h < min_h:
                            p_sm = best_hit + sn * min_h
                        elif cur_h > max_h:
                            p_sm = best_hit + sn * (cur_h * 0.35 + max_h * 0.65)
                    nr.append(p_sm)
                new_rings.append(nr)
            new_rings.append(strap_rings[-1])
            strap_rings = new_rings

        # Measure actual final strap-to-union-surface gap along underside center for automated audit
        for k in range(n_st):
            p_under = 0.5 * (strap_rings[k][6] + strap_rings[k][7])
            d_min = 1e9
            for tgt in (bare_arms_obj, sundress_obj):
                ok, loc, _nrm, _fi = tgt.closest_point_on_mesh(p_under)
                if ok:
                    d_min = min(d_min, (p_under - loc).length)
            if d_min < 1e8 and d_min > max_strap_gap:
                max_strap_gap = d_min

        o_strap = build_loft_mesh(
            f"{out_stem}_Strap_{tag}",
            strap_rings,
            ZONE_STRAP_TRIM,
            outfit_col,
            mat,
            bone_names,
            w_chest_only,
            closed_u=True,
            taper_val=0.38,
            cap_bottom=True,
            cap_top=True,
        )
        transfer_weights_from_obj(o_strap, bare_arms_obj, bone_names)
        strap_objs[tag] = o_strap

    # Mirror exact DATA_TRANSFER weights from Strap_L -> Strap_R (swapping Left* <-> Right*)
    # so tiny triangle-diagonal ties on closest_point_on_mesh never create 1-vert asymmetry!
    sl_obj, sr_obj = strap_objs["L"], strap_objs["R"]
    if len(sl_obj.data.vertices) == len(sr_obj.data.vertices):
        sl_vmap = {vg.index: vg.name for vg in sl_obj.vertex_groups}
        sr_obj.vertex_groups.clear()
        sr_vgs = {bn: sr_obj.vertex_groups.new(name=bn) for bn in bone_names}
        for vi, v in enumerate(sl_obj.data.vertices):
            for g in v.groups:
                if g.weight > 1e-5:
                    bn = sl_vmap[g.group]
                    if bn.startswith("Left"):
                        bn = "Right" + bn[4:]
                    elif bn.startswith("Right"):
                        bn = "Left" + bn[5:]
                    if bn in sr_vgs:
                        sr_vgs[bn].add([vi], g.weight, "REPLACE")

    # (b) 3D Raised Crisscross Placket Lacing Ribbons (delicate airy X-crossings inside front V-placket!)
    z_pl_top = z_neck_dress - 0.016 * s
    z_pl_mid = z_neck_dress - 0.048 * s
    z_pl_bot = z_neck_dress - 0.076 * s
    lace_segs = [
        ("X1L", Vector((-0.025 * s, -0.14 * s, z_pl_top)), Vector((0.018 * s, -0.14 * s, z_pl_mid))),
        ("X1R", Vector((0.025 * s, -0.14 * s, z_pl_top)),  Vector((-0.018 * s, -0.14 * s, z_pl_mid))),
        ("X2L", Vector((-0.018 * s, -0.14 * s, z_pl_mid + 0.004 * s)), Vector((0.010 * s, -0.14 * s, z_pl_bot))),
        ("X2R", Vector((0.018 * s, -0.14 * s, z_pl_mid + 0.004 * s)),  Vector((-0.010 * s, -0.14 * s, z_pl_bot))),
    ]
    for tag, pa, pb in lace_segs:
        raw_l = [pa.lerp(pb, k / 5.0) for k in range(6)]
        pts_l, nrms_l = snap_pts_to_mesh(sundress_obj, raw_l, offset=0.0012 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
        o_lace = build_ribbon_along_surface(
            f"{out_stem}_Lace_{tag}",
            pts_l, nrms_l,
            half_widths=[0.0022 * s] * 6,
            thickness=0.0012 * s,
            zone=ZONE_STRAP_TRIM,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_chest_only,
            taper_val=0.80,
        )
        transfer_weights_from_obj(o_lace, sundress_obj, bone_names)

    # (c) Two Sculpted 3D Decorative Chest Buttons (with clean breathing room below the V-tip!)
    for idx_b, z_btn in enumerate((z_neck_dress - 0.142 * s, z_neck_dress - 0.192 * s), start=1):
        probe = Vector((0.0, -0.15 * s, z_btn))
        pts_b, nrms_b = snap_pts_to_mesh(sundress_obj, [probe], offset=0.0008 * s, fallback_dir=Vector((0.0, -1.0, 0.0)))
        o_btn = build_button_disc(
            f"{out_stem}_Button_{idx_b}",
            center=pts_b[0],
            normal=nrms_b[0],
            radius=0.0135 * s,
            thickness=0.0046 * s,
            zone=ZONE_BUTTONS,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_chest_only,
            nu=16,
        )
        transfer_weights_from_obj(o_btn, sundress_obj, bone_names)

    # -------------------------------------------------------------------------
    # 8. ANATOMICAL S-CURVE BARE LEGS, SCULPTED BARE FEET & SUMMER FLAT SANDALS
    # Exact `Left == Right > 0` symmetry across legs, feet, sandal soles, and straps!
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

        def make_bare_leg_weight_fn(side_name=side, pkn=p_kn, pft=p_ft):
            def w_bl(co: Vector) -> dict[str, float]:
                if co.z > pkn.z + 0.055 * s:
                    return {f"{side_name}Thigh": 1.0}
                if co.z > pkn.z - 0.055 * s:
                    t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
                    return {f"{side_name}Thigh": 1.0 - t_kn, f"{side_name}Leg": t_kn}
                if co.z > pft.z + 0.040 * s:
                    return {f"{side_name}Leg": 1.0}
                t_ft = _sstep(pft.z + 0.040 * s, pft.z + 0.002 * s, co.z)
                return {f"{side_name}Leg": 1.0 - t_ft, f"{side_name}Foot": t_ft}
            return w_bl

        # (a) Sleek Anatomical S-Curve Bare Anime Legs (from ankle up into UnderShorts!)
        bare_zs = [
            p_ft.z - 0.008 * s,
            p_ft.z + 0.015 * s,
            p_ft.z + 0.065 * s,
            p_ft.z + 0.130 * s,
            p_ft.z + 0.205 * s,
            p_ft.z + 0.285 * s,
            p_kn.z - 0.055 * s,
            p_kn.z,
            p_kn.z + 0.055 * s,
            p_th.lerp(p_kn, 0.72).z,
            p_th.lerp(p_kn, 0.56).z,
            p_th.lerp(p_kn, 0.36).z,  # tucked cleanly inside UnderShorts!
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
            bare_vs.append(0.18 + 0.45 * (idx_b / float(len(bare_zs) - 1)))

        bare_leg_obj = build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # (b) Sculpted Bare Anime Foot resting naturally on the flat summer sandal footbed!
        foot_levels = [
            (0.014 * s, 0.036 * s, 0.126 * s, 0.038 * s, 0.25),
            (0.022 * s, 0.039 * s, 0.130 * s, 0.040 * s, 0.30),
            (0.034 * s, 0.037 * s, 0.114 * s, 0.039 * s, 0.35),
            (0.048 * s, 0.034 * s, 0.078 * s, 0.037 * s, 0.42),
            (0.064 * s, 0.031 * s, 0.044 * s, 0.034 * s, 0.48),
            (p_ft.z + 0.014 * s, 0.029 * s, 0.031 * s, 0.032 * s, 0.52),  # merges smoothly into BareLeg ankle!
        ]
        foot_rings = []
        foot_vs = []
        for z_f, rx_f, ry_ff, ry_fb, v_uv in foot_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_ff if cf >= 0.0 else ry_fb
                # Gentle rounded forefoot toe dome tapering smoothly toward front
                z_cur = z_f
                if v_uv >= 0.30 and cf > 0.65:
                    z_cur -= 0.005 * s * ((cf - 0.65) / 0.35) ** 1.4
                ring.append(Vector((p_ft.x + math.sin(az) * rx_f, p_ft.y - cf * ry, z_cur)))
            foot_rings.append(ring)
            foot_vs.append(v_uv)

        def make_foot_w(side_name=side, pft=p_ft):
            def w_f(co: Vector) -> dict[str, float]:
                if co.z <= pft.z + 0.004 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.004 * s, pft.z + 0.022 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_f

        bare_foot_obj = build_loft_mesh(
            f"{out_stem}_BareFoot_{side}", foot_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_foot_w(), closed_u=True, taper_val=0.0, v_coords=foot_vs,
            cap_bottom=True,
        )

        # (c) Breezy Summer Flat Cork-Sole Sandal (`SandalSole`)
        sole_levels = [
            (0.000 * s, 0.040 * s, 0.132 * s, 0.042 * s, 0.02),
            (0.005 * s, 0.045 * s, 0.142 * s, 0.046 * s, 0.24),
            (0.013 * s, 0.046 * s, 0.144 * s, 0.046 * s, 0.72),
            (0.017 * s, 0.044 * s, 0.139 * s, 0.044 * s, 0.86),
            (0.016 * s, 0.036 * s, 0.124 * s, 0.038 * s, 0.98),  # recessed footbed under bare foot!
        ]
        sole_rings = []
        sole_vs = []
        for z_sl, rx_sl, ry_sf, ry_sb, v_uv in sole_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_sf if cf >= 0.0 else ry_sb
                z_cur = z_sl
                if cf > 0.70:
                    z_cur += 0.004 * s * ((cf - 0.70) / 0.30) ** 1.4
                ring.append(Vector((p_ft.x + math.sin(az) * rx_sl, p_ft.y - cf * ry, z_cur)))
            sole_rings.append(ring)
            sole_vs.append(v_uv)

        def make_sole_w(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        build_loft_mesh(
            f"{out_stem}_SandalSole_{side}", sole_rings, ZONE_SANDAL_SOLE, outfit_col, mat,
            bone_names, make_sole_w(), closed_u=True, taper_val=0.0, v_coords=sole_vs,
            cap_bottom=True, cap_top=True,
        )

        # (d) Crossed Woven Tan-Leather Forefoot Straps + Slim Ankle Strap (snapped to BareFoot!)
        bpy.context.view_layer.update()
        # Two crossed diagonal straps across forefoot/instep
        for tag_x, y_a, y_b in (("Cross1", -0.098 * s, -0.056 * s), ("Cross2", -0.056 * s, -0.098 * s)):
            raw_sp = []
            raw_fb = []
            for k in range(9):
                t = k / 8.0
                ang = -math.pi * 0.50 + math.pi * t  # -90 deg (side A) -> 0 (instep top) -> +90 deg (side B)
                xs_p = p_ft.x + math.sin(ang) * (0.044 * s)
                ys_p = p_ft.y + (y_a * (1.0 - t) + y_b * t)
                zs_p = 0.015 * s + (0.036 * s) * (math.cos(ang) ** 0.75)
                raw_sp.append(Vector((xs_p, ys_p, zs_p)))
                raw_fb.append(Vector((math.sin(ang), -0.25 * math.cos(ang), max(0.15, math.cos(ang)))).normalized())
            pts_s, nrms_s = snap_pts_to_mesh(bare_foot_obj, raw_sp, offset=0.0018 * s, fallback_dir=Vector((0.0, -0.2, 1.0)))
            # Keep strap ends tucked cleanly into the cork midsole edge!
            pts_s[0] = Vector((p_ft.x - 0.041 * s, p_ft.y + y_a, 0.014 * s))
            pts_s[-1] = Vector((p_ft.x + 0.041 * s, p_ft.y + y_b, 0.014 * s))
            o_st = build_ribbon_along_surface(
                f"{out_stem}_Sandal{tag_x}_{side}",
                pts_s, nrms_s,
                half_widths=[0.0085 * s] * 9,
                thickness=0.0022 * s,
                zone=ZONE_SANDAL_STRAP,
                outfit_col=outfit_col,
                mat=mat,
                bone_names=bone_names,
                weight_fn=make_sole_w(),
                taper_val=0.25,
            )
            transfer_weights_from_obj(o_st, bare_foot_obj, bone_names)

        # Delicate ankle strap wrapping snugly around bare ankle (snapped onto BareLeg!)
        ank_z = p_ft.z + 0.010 * s
        raw_ank = []
        raw_afb = []
        n_ank = 16
        for k in range(n_ank + 1):
            ang = 2.0 * math.pi * k / float(n_ank)
            raw_ank.append(Vector((p_ft.x + math.sin(ang) * 0.036 * s, p_ft.y - math.cos(ang) * 0.036 * s, ank_z)))
            raw_afb.append(Vector((math.sin(ang), -math.cos(ang), 0.0)).normalized())
        pts_a, nrms_a = [], []
        for pt, fb in zip(raw_ank, raw_afb):
            ok, loc, nrm, _fi = bare_leg_obj.closest_point_on_mesh(pt)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fb
                if n_out.dot(fb) < 0.0:
                    n_out = -n_out
                pts_a.append(loc + n_out * (0.0020 * s))
                nrms_a.append(n_out)
            else:
                pts_a.append(pt)
                nrms_a.append(fb)
        o_ank = build_ribbon_along_surface(
            f"{out_stem}_SandalAnkle_{side}",
            pts_a, nrms_a,
            half_widths=[0.0048 * s] * (n_ank + 1),
            thickness=0.0018 * s,
            zone=ZONE_SANDAL_STRAP,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=make_foot_w(),
            taper_val=0.30,
        )
        transfer_weights_from_obj(o_ank, bare_leg_obj, bone_names)

        # Slim heel counter sling connecting cork heel to ankle strap!
        raw_hl = [
            Vector((p_ft.x, p_ft.y + 0.042 * s, 0.014 * s)),
            Vector((p_ft.x, p_ft.y + 0.042 * s, 0.036 * s)),
            Vector((p_ft.x, p_ft.y + 0.038 * s, 0.060 * s)),
            Vector((p_ft.x, p_ft.y + 0.035 * s, ank_z + 0.003 * s)),
        ]
        pts_h, nrms_h = snap_pts_to_mesh(bare_foot_obj, raw_hl, offset=0.0020 * s, fallback_dir=Vector((0.0, 1.0, 0.0)))
        pts_h[0] = Vector((p_ft.x, p_ft.y + 0.041 * s, 0.014 * s))
        o_hl = build_ribbon_along_surface(
            f"{out_stem}_SandalHeel_{side}",
            pts_h, nrms_h,
            half_widths=[0.011 * s, 0.010 * s, 0.008 * s, 0.007 * s],
            thickness=0.0022 * s,
            zone=ZONE_SANDAL_STRAP,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=make_foot_w(),
            taper_val=0.25,
        )
        transfer_weights_from_obj(o_hl, bare_foot_obj, bone_names)

    # -------------------------------------------------------------------------
    # 9. MANDATORY LIMB BONE-WEIGHT SYMMETRY AUDIT (Exact Left == Right > 0!)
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

    # Verify integrated continuous neck (`BareUpperArms`) max Head weight <= 0.89
    # (preserves connected neck across woman & girl refits!)
    neck_obj = bpy.data.objects[f"{out_stem}_BareUpperArms"]
    vg_head = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = 0.0
    if vg_head is not None:
        for v in neck_obj.data.vertices:
            for g in v.groups:
                if g.group == vg_head.index and g.weight > max_neck_head_w:
                    max_neck_head_w = g.weight
    if max_neck_head_w > 0.89 or max_neck_head_w < 0.70:
        raise RuntimeError(f"Integrated neck Head weight out of range: max={max_neck_head_w:.3f}")

    # Verify all 10 finger bones are preserved in BaseSkin (no stubby mitten hands!)
    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    preserved_finger_bones = sum(1 for bn in finger_bones if bone_counts.get(bn, 0) > 0)
    if preserved_finger_bones < 10:
        raise RuntimeError(f"Finger bones missing in BaseSkin! Found only {preserved_finger_bones}/{len(finger_bones)}")

    # Verify strap max surface gap <= 2.2 mm (zero floating shoulder strap!)
    if max_strap_gap > 0.0022 * s:
        raise RuntimeError(f"Strap gap too large: {max_strap_gap * 1000:.2f} mm > 2.2 mm")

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
        "maxStrapGapMm": round(max_strap_gap * 1000.0, 2),
    }


def main() -> None:
    res = build_rose_slate_skirt()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "rose-slate-skirt", "built": [res]}))


if __name__ == "__main__":
    main()
