"""Dedicated Phase 2 High-Craft Authoring Script: Autumn Academia (slot: `burgundy-sand`).

Translates BOTH reference targets faithfully into Blender 5.3 + crisp 2048x2048 HoYoverse-style
soft-cloth cel atlases (using `tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py`):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/burgundy-sand.blend` + `burgundy-sand_atlas.png`
      * Warm camel/caramel-tan V-neck preppy knit sweater with subtle cream argyle diamonds
      * 3D double-walled striped ribbed V-neck collar band (cerulean blue / espresso brown / cream)
      * Compact off-white collared dress shirt with 3D folded pointed collar lapels
      * 3D sculpted crimson-red preppy ribbon bow (knot + loops + angled tails)
      * Blouson knit sleeves with matching blue/brown/cream striped ribbed wrist cuffs
      * Chunky dark chocolate-brown ribbed waistband hem
      * 16-pleat 3D dark navy A-line school skirt with burnt-orange hem stripe & closed inner lining
      * Enclosed welded modest dark-navy under-shorts strictly inside the skirt
      * Sleek S-curve bare legs, cream ribbed preppy crew socks, and chestnut-brown penny loafers

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/burgundy-sand-man.blend` + `burgundy-sand-man_atlas.png`
      * Deep slate-navy V-neck preppy knit sweater with muted blue-grey argyle diamond clusters
      * 3D double-walled crimson & golden-ochre striped ribbed V-neck collar band
      * Compact warm-ivory collared dress shirt with 3D folded pointed collar lapels
      * 3D sculpted teal-blue necktie (Windsor knot + tapered blade tucking behind V-apex)
      * Blouson navy knit sleeves with outer upper-arm slate-grey preppy knit emblem & striped cuffs
      * Chunky charcoal-navy ribbed waistband hem
      * Continuous welded tailored camel-tan trousers with subtle burgundy upper-thigh side accent
      * Dark navy dress sock bridge and dark espresso-brown leather penny loafers

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_burgundy_sand.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 4-angle renders:
  npm run blender:inspect -- blender/anime-people/outfits/burgundy-sand.blend
  npm run blender:inspect -- blender/anime-people/outfits/burgundy-sand-man.blend
  npm run blender:export-outfit -- --outfit burgundy-sand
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


PAL_F = {
    # Female camel/caramel-tan preppy knit sweater
    "knit_lit": hex_rgb("#D4A166"),
    "knit_mid": hex_rgb("#C08C52"),
    "knit_shd": hex_rgb("#966837"),
    "knit_ink": hex_rgb("#4A2F19"),
    "argyle": hex_rgb("#E5CCA5"),
    "argyle_edge": hex_rgb("#B2834D"),
    # Dark chocolate ribbed waistband & V-neck brown stripes
    "brown_lit": hex_rgb("#74482D"),
    "brown_mid": hex_rgb("#5B3621"),
    "brown_shd": hex_rgb("#3F2314"),
    "brown_ink": hex_rgb("#26140B"),
    "trim_blue": hex_rgb("#3378B0"),
    "trim_blue_shd": hex_rgb("#225682"),
    "trim_cream": hex_rgb("#F1E9DB"),
    # Crisp ivory dress shirt
    "shirt_lit": hex_rgb("#F6F4F0"),
    "shirt_mid": hex_rgb("#ECE8E2"),
    "shirt_shd": hex_rgb("#CEC8BE"),
    "shirt_ink": hex_rgb("#5A5550"),
    # Crimson red preppy ribbon bow
    "accent_lit": hex_rgb("#D92B32"),
    "accent_mid": hex_rgb("#B71920"),
    "accent_shd": hex_rgb("#7D0F14"),
    "accent_ink": hex_rgb("#47070A"),
    # Dark navy pleated school skirt + burnt orange hem stripe
    "skirt_lit": hex_rgb("#39435E"),
    "skirt_mid": hex_rgb("#293148"),
    "skirt_shd": hex_rgb("#1B2133"),
    "skirt_ink": hex_rgb("#101422"),
    "skirt_stripe": hex_rgb("#CF7B34"),
    "skirt_stripe_shd": hex_rgb("#9A551F"),
    "undershort": hex_rgb("#1B2030"),
    # Preppy crew socks & chestnut penny loafers
    "sock_mid": hex_rgb("#F3EFE8"),
    "sock_shd": hex_rgb("#D7D0C4"),
    "sock_stripe1": hex_rgb("#293148"),
    "sock_stripe2": hex_rgb("#C08C52"),
    "shoe_lit": hex_rgb("#6D432E"),
    "shoe_mid": hex_rgb("#513020"),
    "shoe_shd": hex_rgb("#361E13"),
    "shoe_sole": hex_rgb("#22130C"),
    "shoe_welt": hex_rgb("#8B5B3E"),
}

PAL_M = {
    # Male deep slate-navy preppy knit sweater
    "knit_lit": hex_rgb("#434F6B"),
    "knit_mid": hex_rgb("#323C54"),
    "knit_shd": hex_rgb("#222A3D"),
    "knit_ink": hex_rgb("#121724"),
    "argyle": hex_rgb("#68748E"),
    "argyle_edge": hex_rgb("#48536B"),
    # Charcoal-navy ribbed waistband
    "rib_lit": hex_rgb("#303647"),
    "rib_mid": hex_rgb("#202430"),
    "rib_shd": hex_rgb("#141720"),
    "rib_ink": hex_rgb("#0B0D14"),
    # Crimson & golden-ochre V-neck / cuff trim stripes
    "trim_gold": hex_rgb("#D89E3C"),
    "trim_gold_shd": hex_rgb("#A67525"),
    "trim_red": hex_rgb("#A82D2E"),
    "trim_red_shd": hex_rgb("#781D1E"),
    # Warm stone-ivory dress shirt
    "shirt_lit": hex_rgb("#EFEBE4"),
    "shirt_mid": hex_rgb("#E3DDD4"),
    "shirt_shd": hex_rgb("#C5BEB3"),
    "shirt_ink": hex_rgb("#534E48"),
    # Teal-blue preppy necktie
    "accent_lit": hex_rgb("#2589B8"),
    "accent_mid": hex_rgb("#166C96"),
    "accent_shd": hex_rgb("#0E4A6B"),
    "accent_ink": hex_rgb("#082D42"),
    # Tailored camel/caramel-tan chinos/trousers + burgundy side accent
    "chino_lit": hex_rgb("#CA955A"),
    "chino_mid": hex_rgb("#B58047"),
    "chino_shd": hex_rgb("#8C5F31"),
    "chino_ink": hex_rgb("#4A2F19"),
    "chino_accent": hex_rgb("#8E2528"),
    "chino_accent_shd": hex_rgb("#5E1619"),
    # Dark navy dress sock & dark espresso penny loafers
    "sock_mid": hex_rgb("#23293A"),
    "sock_shd": hex_rgb("#161A26"),
    "shoe_lit": hex_rgb("#5B3826"),
    "shoe_mid": hex_rgb("#412619"),
    "shoe_shd": hex_rgb("#2A170F"),
    "shoe_sole": hex_rgb("#1A0E09"),
    "shoe_welt": hex_rgb("#764C35"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives knit sleeves (430x983 px) & bottoms (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_SOCK = ((0.00, 0.18), (0.00, 0.16))
ZONE_SHOE = ((0.18, 0.42), (0.00, 0.16))
ZONE_VNECK_BAND = ((0.42, 0.62), (0.54, 0.64))
ZONE_SHIRT = ((0.62, 0.78), (0.54, 0.64))
ZONE_TIE_RIBBON = ((0.78, 0.88), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.88, 0.94), (0.54, 0.64))
ZONE_UNDERSHORT = ((0.94, 1.00), (0.54, 0.64))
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


def _sd_diamond(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    return (np.abs(px - cx) / max(1e-6, rx) + np.abs(py - cy) / max(1e-6, ry)) - 1.0


def _draw_argyle_cluster(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    du: float,
    dv: float,
    rx: float,
    ry: float,
    fill_rgb: tuple[float, float, float],
    edge_rgb: tuple[float, float, float],
    pattern: str = "quad",
) -> None:
    """Paint crisp anti-aliased knitted argyle diamond clusters."""
    if pattern == "single":
        centers = [(cx, cy)]
    elif pattern == "quad":
        centers = [
            (cx, cy + dv),
            (cx - du, cy),
            (cx + du, cy),
            (cx, cy - dv),
        ]
    else:
        centers = [
            (cx, cy + dv),
            (cx - du, cy),
            (cx + du, cy),
            (cx, cy - dv),
            (cx - 2.0 * du, cy + dv),
            (cx + 2.0 * du, cy + dv),
        ]
    d_min = np.full_like(u, 1e9, dtype=np.float32)
    for px, py in centers:
        # Wrap horizontally across u=0/1 seam cleanly
        px_w = px % 1.0
        du_wrap = np.abs(u - px_w)
        du_wrap = np.minimum(du_wrap, 1.0 - du_wrap)
        d = (du_wrap / max(1e-6, rx) + np.abs(v - py) / max(1e-6, ry)) - 1.0
        d_min = np.minimum(d_min, d)
    aa = 0.055
    edge_m = (1.0 - smoothstep(0.02, 0.14, np.abs(d_min))) * 0.45
    fill_m = 1.0 - smoothstep(-aa, aa, d_min)
    blend_rgb(buf, edge_m, edge_rgb)
    blend_rgb(buf, fill_m, fill_rgb)


def _draw_sleeve_emblem(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    su: float,
    sv: float,
    fill_rgb: tuple[float, float, float],
) -> None:
    """Paint Manekin's stylized preppy geometric alpha-ribbon/diamond knot emblem on upper outer sleeve."""
    lx = (u - cx) / su
    ly = (v - cy) / sv
    # Upper hollow diamond loop + crossed lower ribbon tails (matches Manekin reference upper sleeve!)
    d_top_l = _sd_segment(lx, ly, 0.0, 0.92, -0.58, 0.25)
    d_top_r = _sd_segment(lx, ly, 0.0, 0.92, 0.58, 0.25)
    d_mid_l = _sd_segment(lx, ly, -0.58, 0.25, 0.44, -0.78)
    d_mid_r = _sd_segment(lx, ly, 0.58, 0.25, -0.44, -0.78)
    d_all = np.minimum(np.minimum(d_top_l, d_top_r), np.minimum(d_mid_l, d_mid_r))
    m = 1.0 - smoothstep(0.145, 0.185, d_all)
    blend_rgb(buf, m * 0.88, fill_rgb)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth & Knit Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_autumn_academia_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Autumn Academia cel-fold + knit micro-weave atlas."""
    half = size // 2
    pal = PAL_M if is_male else PAL_F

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
    # ZONE A: Preppy Knit V-Neck Sweater Torso
    # u=0.50 front center, u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = pal["knit_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft knit form shading (warm upper chest lift + side underarm AO)
    chest_sheen = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.32, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.72) * 0.52, pal["knit_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.14, 0.28, v)
    blend_rgb(sub, side_ao * 0.55, pal["knit_shd"])

    # Soft cast shadow immediately underneath the 3D striped V-neck collar band
    du_f = np.abs(u - 0.50)
    v_vneck_line = 0.56 + np.minimum(1.0, du_f / 0.13) * 0.36
    vneck_ao = (1.0 - smoothstep(0.005, 0.055, np.abs(v - v_vneck_line))) * (1.0 - smoothstep(0.11, 0.17, du_f))
    blend_rgb(sub, vneck_ao * 0.45, pal["knit_shd"])

    # Small, low-contrast intarsia repeats sit below the V and above the ribbing.
    for x in (0.395, 0.605):
        _draw_argyle_cluster(sub, u, v, x, 0.385, 0.024, 0.054, 0.022, 0.050,
                             pal["argyle"], pal["argyle_edge"])

    # 3. HoYoverse Soft Knit Cel Folds (armpit diagonal tension folds + gentle waist blouson!)
    shd_tint = (0.70, 0.67, 0.65) if not is_male else (0.64, 0.66, 0.75)
    hi_tint = (1.13, 1.11, 1.09) if not is_male else (1.15, 1.16, 1.20)
    # Front armpit-to-ribcage tension folds
    paint_cel_fold(sub, u, v, (0.285, 0.65), (0.335, 0.56), (0.390, 0.47),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.66,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.715, 0.65), (0.665, 0.56), (0.610, 0.47),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.66,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.300, 0.46), (0.340, 0.37), (0.395, 0.28),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.54,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.700, 0.46), (0.660, 0.37), (0.605, 0.28),
                   shadow_width=0.020, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.54,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    # Back shoulder-blade & lumbar drape creases
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.165, 0.54), (0.105, 0.42),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.835, 0.54), (0.895, 0.42),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.60,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    # Soft gathered blouson drape right above the contrasting ribbed waistband hem!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.162, v_top=0.33, num_pleats=9, phase_offset=0.35,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=pal["knit_ink"],
        shadow_tint=shd_tint, highlight_tint=hi_tint, ink_strength=0.48,
    )

    # Subtle fine vertical knit stitch wale grain on sweater body!
    wale = np.sin(u * 135.0 * math.pi * 2.0) * smoothstep(0.16, 0.18, v)
    sub[..., :3] = np.clip(sub[..., :3] * (1.0 + 0.016 * wale[..., None]), 0.0, 1.0)

    # 4. Chunky Contrasting Ribbed Waistband Hem (v in [0.00, 0.162])
    #    Female: Rich dark chocolate brown knit rib | Male: Deep charcoal-navy knit rib
    rib_zone = 1.0 - smoothstep(0.158, 0.165, v)
    rib_lit = pal["brown_lit"] if not is_male else pal["rib_lit"]
    rib_mid = pal["brown_mid"] if not is_male else pal["rib_mid"]
    rib_shd = pal["brown_shd"] if not is_male else pal["rib_shd"]
    rib_ink = pal["brown_ink"] if not is_male else pal["rib_ink"]
    blend_rgb(sub, rib_zone, rib_mid)
    rib_freq = 22.0 if not is_male else 20.0
    rib_wave = np.cos(u * rib_freq * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.12, 0.85, rib_wave) * rib_zone * 0.42, rib_lit)
    blend_rgb(sub, smoothstep(-0.08, -0.78, rib_wave) * rib_zone * 0.55, rib_shd)
    blend_rgb(sub, smoothstep(-0.80, -0.97, rib_wave) * rib_zone * 0.82, rib_ink)
    # Soft overhang shadow at top of ribbed hem + crisp dividing ink line & bottom edge
    blend_rgb(sub, smoothstep(0.115, 0.162, v) * rib_zone * 0.45, rib_shd)
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.162)), rib_ink)
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), rib_ink)

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=190.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=13)

    # =========================================================================
    # ZONE B: 3D Striped Ribbed V-Neck Collar Band
    # v=0.00 -> outer sweater join; v=0.06..0.78 -> outer striped rib face; v=0.84..1.00 -> single-color inner wall!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_VNECK_BAND)
    sub[..., 3] = 1.0
    in_outer_band = 1.0 - smoothstep(0.835, 0.850, v)
    in_inner_band = smoothstep(0.838, 0.855, v)

    if not is_male:
        # Manekina V-neck trim (outer -> inner): Blue -> Espresso Brown -> Cream -> Espresso Brown
        sub[..., :3] = pal["brown_mid"]
        # Outer cerulean blue piping stripe (v in [0.00, 0.24])
        m_blue = (1.0 - smoothstep(0.22, 0.25, v)) * in_outer_band
        blend_rgb(sub, m_blue, pal["trim_blue"])
        # Inner cream stripe (v in [0.44, 0.60])
        m_cream = smoothstep(0.42, 0.45, v) * (1.0 - smoothstep(0.58, 0.61, v)) * in_outer_band
        blend_rgb(sub, m_cream, pal["trim_cream"])
        # Subtle perpendicular knit rib lines across the V-neck band
        vrib = np.cos(u * 58.0 * math.pi * 2.0) * in_outer_band
        modulate_lighting(sub, smoothstep(-0.35, -0.95, vrib) * 0.28, smoothstep(0.35, 0.95, vrib) * 0.16,
                          shadow_tint=(0.74, 0.72, 0.74), highlight_tint=(1.10, 1.09, 1.08))
        # Crisp fine dark ink dividers along stripe transitions
        for vt in (0.04, 0.235, 0.435, 0.595, 0.79):
            blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - vt))) * in_outer_band * 0.78, pal["brown_ink"])
        # Single-color dark espresso inner wall (v >= 0.85, zero Z-fighting!)
        blend_rgb(sub, in_inner_band, pal["brown_shd"])
    else:
        # Manekin V-neck trim (outer -> inner): Golden Ochre -> Crimson Red -> Golden Ochre -> Dark Navy inner rim
        sub[..., :3] = pal["trim_red"]
        m_gold_out = (1.0 - smoothstep(0.23, 0.26, v)) * in_outer_band
        m_gold_in = smoothstep(0.57, 0.60, v) * (1.0 - smoothstep(0.74, 0.77, v)) * in_outer_band
        m_navy_rim = smoothstep(0.74, 0.77, v) * in_outer_band
        blend_rgb(sub, m_gold_out, pal["trim_gold"])
        blend_rgb(sub, m_gold_in, pal["trim_gold"])
        blend_rgb(sub, m_navy_rim, pal["knit_shd"])
        vrib = np.cos(u * 56.0 * math.pi * 2.0) * in_outer_band
        modulate_lighting(sub, smoothstep(-0.35, -0.95, vrib) * 0.28, smoothstep(0.35, 0.95, vrib) * 0.16,
                          shadow_tint=(0.72, 0.70, 0.74), highlight_tint=(1.10, 1.10, 1.12))
        for vt in (0.04, 0.245, 0.585, 0.755):
            blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - vt))) * in_outer_band * 0.78, pal["knit_ink"])
        # Single-color dark navy inner wall (v >= 0.85)
        blend_rgb(sub, in_inner_band, pal["knit_shd"])

    # =========================================================================
    # ZONE C: Crisp Collared Dress Shirt (Bib + 3D Folded Pointed Collar Lapels)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT)
    sub[..., :3] = pal["shirt_mid"]
    sub[..., 3] = 1.0
    # Soft crisp cotton sheen on upper chest & collar + subtle shadow right under collar fold
    blend_rgb(sub, smoothstep(0.45, 0.92, v) * 0.55, pal["shirt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.28, v)) * 0.35, pal["shirt_shd"])
    # Clean front center shirt placket line (u near 0.50, lower shirt chest v < 0.74)
    placket = (1.0 - smoothstep(0.012, 0.024, np.abs(u - 0.50))) * (1.0 - smoothstep(0.68, 0.75, v))
    blend_rgb(sub, placket * 0.24, pal["shirt_shd"])
    placket_seam = (1.0 - smoothstep(0.004, 0.010, np.abs(u - 0.515))) * (1.0 - smoothstep(0.68, 0.75, v))
    blend_rgb(sub, placket_seam * 0.45, pal["shirt_ink"])
    # Subtle shirt button dot on lower placket
    d_btn = np.sqrt(((u - 0.50) / 0.012) ** 2 + ((v - 0.38) / 0.022) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.8, 1.2, d_btn)) * 0.40, pal["shirt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=90.0, weave_freq_v=80.0, fleece_mottle=0.006, seed=19)

    # =========================================================================
    # ZONE D: Female Crimson Ribbon Bow / Male Teal-Blue Necktie
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TIE_RIBBON)
    sub[..., :3] = pal["accent_mid"]
    sub[..., 3] = 1.0
    # Crisp anime cel highlight ridge along ribbon/tie center + deep shaded borders & crease!
    center_hi = (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50))) * smoothstep(0.12, 0.88, v)
    edge_shd = 1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))
    blend_rgb(sub, center_hi * 0.58, pal["accent_lit"])
    blend_rgb(sub, edge_shd * 0.55, pal["accent_shd"])
    # Subtle diagonal preppy twill sheen on male necktie / soft center bow pleat on female ribbon
    if is_male:
        diag = np.sin((u * 14.0 + v * 12.0) * math.pi * 2.0)
        sub[..., :3] = np.clip(sub[..., :3] * (1.0 + 0.032 * diag[..., None]), 0.0, 1.0)
        # Shadow right beneath the Windsor knot
        blend_rgb(sub, smoothstep(0.76, 0.92, v) * 0.42, pal["accent_shd"])
    else:
        paint_cel_fold(sub, u, v, (0.20, 0.52), (0.50, 0.48), (0.80, 0.52),
                       shadow_width=0.08, highlight_width=0.06, ink_width=0.010,
                       shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.35, ink_strength=0.55,
                       ink_rgb=pal["accent_ink"], shadow_tint=(0.72, 0.65, 0.68), highlight_tint=(1.15, 1.10, 1.10))
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.042, np.minimum(u, 1.0 - u))) * 0.72, pal["accent_ink"])

    # =========================================================================
    # ZONE E: Bare Anime Neck & Female Bare Leg Skin (median bright cheek sample!)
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

    # Single-color solid dark interior for female under-shorts & skirt lining
    sub, u, v = zone_slice(ZONE_UNDERSHORT)
    sub[..., :3] = PAL_F["undershort"] if not is_male else pal["knit_shd"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE F: Knit Sweater Sleeves + Soft Elbow/Gather Folds + Striped Ribbed Cuffs
    # u=0.50 = OUTER LATERAL ARM; v=0.00 = wrist cuff -> v=1.00 = shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = pal["knit_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.82, v)
    blend_rgb(sub, outer_hi * 0.48, pal["knit_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, pal["knit_shd"])

    # Male upper-sleeve emblem redacted to clean base navy knit sleeve!

    # Soft Knit Sleeve Folds (curved elbow V-creases + mid-forearm drape + cuff gathering pleats!)
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.55), (0.35, 0.50),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.64,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.55), (0.65, 0.50),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.64,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.18, 0.42), (0.31, 0.34), (0.43, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.82, 0.42), (0.69, 0.34), (0.57, 0.25),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=pal["knit_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.165, v_top=0.34, num_pleats=8, phase_offset=0.35,
        shadow_strength=0.50, highlight_strength=0.34, ink_rgb=pal["knit_ink"],
        shadow_tint=shd_tint, highlight_tint=hi_tint, ink_strength=0.52,
    )

    # Fine vertical knit wales on sleeve body
    s_wale = np.sin(u * 96.0 * math.pi * 2.0) * smoothstep(0.165, 0.185, v)
    sub[..., :3] = np.clip(sub[..., :3] * (1.0 + 0.015 * s_wale[..., None]), 0.0, 1.0)

    # Striped Ribbed Wrist Cuffs (v in [0.00, 0.165]) matching each sex's V-neck stripes!
    in_cuff = 1.0 - smoothstep(0.161, 0.168, v)
    if not is_male:
        # Manekina cuff (wrist edge -> up): Blue -> Espresso Brown -> Cream -> Espresso Brown
        blend_rgb(sub, in_cuff, pal["brown_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.038, 0.044, v)) * in_cuff, pal["trim_blue"])
        blend_rgb(sub, smoothstep(0.082, 0.088, v) * (1.0 - smoothstep(0.114, 0.120, v)) * in_cuff, pal["trim_cream"])
        c_ink = pal["brown_ink"]
        c_shd = pal["brown_shd"]
    else:
        # Manekin cuff (wrist edge -> up): Crimson Red -> Dark Navy -> Golden Ochre -> Dark Navy
        blend_rgb(sub, in_cuff, pal["knit_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.044, 0.050, v)) * in_cuff, pal["trim_red"])
        blend_rgb(sub, smoothstep(0.082, 0.088, v) * (1.0 - smoothstep(0.122, 0.128, v)) * in_cuff, pal["trim_gold"])
        c_ink = pal["knit_ink"]
        c_shd = pal["rib_shd"]

    c_wave = np.cos(u * 18.0 * math.pi * 2.0) * in_cuff
    modulate_lighting(sub, smoothstep(-0.15, -0.85, c_wave) * 0.40, smoothstep(0.15, 0.85, c_wave) * 0.22,
                      shadow_tint=(0.72, 0.72, 0.76), highlight_tint=(1.12, 1.12, 1.14))
    blend_rgb(sub, smoothstep(0.125, 0.165, v) * in_cuff * 0.42, c_shd)
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.165)), c_ink)
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), c_ink)

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.012, seed=41)

    # =========================================================================
    # ZONE G1: Pelvis Zone (Male Tailored Camel-Tan Trousers Upper Hip & Pockets)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    if is_male:
        sub[..., :3] = pal["chino_mid"]
        sub[..., 3] = 1.0
        hip_hi = (
            (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
            + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
        )
        blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.50, pal["chino_lit"])
        back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
        blend_rgb(sub, back_hi * 0.30, pal["chino_lit"])
        crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
        blend_rgb(sub, crotch_ao * 0.42, pal["chino_shd"])

        # Crisp tailored fly seam + subtle trouser front crease & slanted side hip pockets
        paint_seam_line(sub, u, v, (0.50, 0.94), (0.50, 0.52), (0.50, 0.12),
                        width=0.0032, ink_rgb=pal["chino_ink"], ink_strength=0.72)
        paint_seam_line(sub, u, v, (0.486, 0.90), (0.486, 0.42), (0.500, 0.26),
                        width=0.0022, ink_rgb=pal["chino_ink"], ink_strength=0.52)
        # Subtle crotch Y-tension creases
        ch_shd_t = (0.72, 0.68, 0.64)
        ch_hi_t = (1.13, 1.11, 1.08)
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.52),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.52),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                       shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        # Slanted tailored chino side pockets
        paint_seam_line(sub, u, v, (0.375, 0.90), (0.352, 0.62), (0.335, 0.34),
                        width=0.0030, ink_rgb=pal["chino_ink"], ink_strength=0.68)
        paint_seam_line(sub, u, v, (0.625, 0.90), (0.648, 0.62), (0.665, 0.34),
                        width=0.0030, ink_rgb=pal["chino_ink"], ink_strength=0.68)
        # Outer side seam tailored stitching + crisp tailored burgundy side-tab accent
        for u_hip in (0.25, 0.75):
            du_h = np.abs(u - u_hip)
            tab_m = (1.0 - smoothstep(0.011, 0.015, du_h)) * (1.0 - smoothstep(0.42, 0.45, v))
            tab_edge = (1.0 - smoothstep(0.013, 0.018, du_h)) * (1.0 - smoothstep(0.41, 0.46, v)) * (1.0 - tab_m)
            blend_rgb(sub, tab_m, pal["chino_accent"])
            blend_rgb(sub, tab_edge * 0.75, pal["chino_ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, du_h)) * 0.58, pal["chino_ink"])
        # Back seat center seam + under-seat drape folds
        paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                        width=0.0030, ink_rgb=pal["chino_ink"], ink_strength=0.68)
        paint_cel_fold(sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.58,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        paint_cel_fold(sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
                       shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                       shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.58,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=160.0, weave_freq_v=85.0, fleece_mottle=0.012, seed=55)
    else:
        sub[..., :3] = pal["skirt_mid"]
        sub[..., 3] = 1.0

    # =========================================================================
    # ZONE G2: Female 16-Pleat Dark Navy School Skirt vs. Male Tailored Camel-Tan Trouser Legs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., 3] = 1.0

    if not is_male:
        # FEMALE PLEATED NAVY SKIRT (16 crisp knife pleats mapped cleanly to u in [0, 1]!)
        # v=0.00 -> bottom skirt hem, v=1.00 -> waist tuck
        sub[..., :3] = pal["skirt_mid"]
        # Gentle vertical gradient (slightly deeper navy toward waist shadow under sweater hem)
        blend_rgb(sub, smoothstep(0.76, 0.98, v) * 0.55, pal["skirt_shd"])
        blend_rgb(sub, smoothstep(0.15, 0.72, v) * (1.0 - smoothstep(0.72, 0.96, v)) * 0.30, pal["skirt_lit"])

        # Signature warm burnt-orange/amber hem stripe (near bottom of skirt, v in [0.068, 0.118])!
        stripe_m = smoothstep(0.066, 0.074, v) * (1.0 - smoothstep(0.114, 0.122, v))
        blend_rgb(sub, stripe_m, pal["skirt_stripe"])
        # Crisp thin dark edge framing the orange stripe
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.068))) * 0.75, pal["skirt_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.118))) * 0.75, pal["skirt_ink"])

        # 16 crisp asymmetric knife-pleat shadows + lifted crest highlights + razor dark fold lines
        # Applied via luminance modulation OVER the orange stripe so the stripe shades inside every pleat!
        n_pleats = 16.0
        phase = (u * n_pleats) % 1.0  # 0.0 = deep trough, 0.50 = outer pleat crest, 0.85 = knife drop
        # Sharp dark valley in trough (phase in [0.0, 0.24] & [0.88, 1.0])
        in_trough = np.maximum(
            1.0 - smoothstep(0.08, 0.28, phase),
            smoothstep(0.80, 0.94, phase),
        )
        # Soft lifted cel highlight along the exposed outer face of each knife pleat (phase in [0.42, 0.76])
        on_crest = smoothstep(0.32, 0.48, phase) * (1.0 - smoothstep(0.70, 0.84, phase))
        # Pleat depth increases gracefully from pressed waist down to flared hem
        pleat_env = 0.55 + 0.45 * (1.0 - smoothstep(0.10, 0.90, v))
        modulate_lighting(
            sub,
            in_trough * pleat_env * 0.76,
            on_crest * pleat_env * 0.46,
            shadow_tint=(0.56, 0.58, 0.68),
            highlight_tint=(1.22, 1.24, 1.30),
        )
        # Crisp dark anime ink crease tucked inside each pleat fold valley
        crease_d = np.minimum(phase, 1.0 - phase)
        crease_ink = (1.0 - smoothstep(0.018, 0.055, crease_d)) * (1.0 - smoothstep(0.86, 0.98, v))
        blend_rgb(sub, crease_ink * 0.82, pal["skirt_ink"])
        # Bottom hem ink edge
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, v)) * 0.86, pal["skirt_ink"])

        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=165.0, weave_freq_v=140.0, fleece_mottle=0.012, seed=63)
    else:
        # MALE TAILORED CAMEL-TAN TROUSER LEGS (u=0.50 outer lateral, u=0.75 front, u=0.25 back, u=0/1 inner)
        sub[..., :3] = pal["chino_mid"]
        inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.98, v))
        blend_rgb(sub, inner_leg * 0.56, pal["chino_shd"])

        # Crisp pressed front trouser crease highlight & subtle back leg volume
        front_sheen = (1.0 - smoothstep(0.04, 0.20, np.abs(u - 0.75))) * smoothstep(0.08, 0.92, v)
        back_sheen = (1.0 - smoothstep(0.05, 0.20, np.abs(u - 0.25))) * smoothstep(0.12, 0.88, v)
        blend_rgb(sub, np.maximum(front_sheen * 0.52, back_sheen * 0.30), pal["chino_lit"])

        # Tailored outer side seam + crisp angular burgundy pennant accent at upper outer thigh (matches Manekin ref!)
        du_side = np.abs(u - 0.50)
        # Tapered pennant width: 0.015 at top (v=1.0) tapering crisply to a sharp V-point at v=0.82!
        pennant_hw = np.clip((v - 0.82) / 0.18, 0.0, 1.0) * 0.015
        accent_tab = (1.0 - smoothstep(pennant_hw - 0.002, pennant_hw + 0.002, du_side)) * smoothstep(0.818, 0.825, v)
        accent_border = (1.0 - smoothstep(pennant_hw + 0.001, pennant_hw + 0.005, du_side)) * smoothstep(0.812, 0.822, v) * (1.0 - accent_tab)
        blend_rgb(sub, accent_tab, pal["chino_accent"])
        blend_rgb(sub, accent_border * 0.78, pal["chino_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.0035, 0.0085, du_side)) * 0.58, pal["chino_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.0035, 0.0085, np.minimum(u, 1.0 - u))) * 0.62, pal["chino_ink"])

        # Soft natural tailored chino drape creases (upper thigh, subtle knee folds, clean ankle break)
        ch_shd_t = (0.72, 0.68, 0.64)
        ch_hi_t = (1.13, 1.11, 1.08)
        paint_cel_fold(sub, u, v, (0.94, 0.88), (0.83, 0.81), (0.70, 0.74),
                       shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        paint_cel_fold(sub, u, v, (0.91, 0.53), (0.78, 0.50), (0.64, 0.47),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.30, ink_strength=0.44,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        paint_cel_fold(sub, u, v, (0.08, 0.51), (0.25, 0.48), (0.42, 0.50),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.48,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        # Subtle ankle trouser break right above the loafer collar
        paint_cel_fold(sub, u, v, (0.14, 0.14), (0.50, 0.11), (0.88, 0.14),
                       shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.30, ink_strength=0.48,
                       ink_rgb=pal["chino_ink"], shadow_tint=ch_shd_t, highlight_tint=ch_hi_t)
        # Clean hem cuff stitch
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.055))) * 0.58, pal["chino_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.80, pal["chino_ink"])

        apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=165.0, weave_freq_v=185.0, fleece_mottle=0.015, seed=67)

    # =========================================================================
    # ZONE H: Preppy Crew Socks (Female: Cream w/ Navy+Camel Stripe | Male: Dark Navy Dress Sock)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = pal["sock_mid"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.18, -0.88, s_wave) * 0.30, pal["sock_shd"])
    if not is_male:
        blend_rgb(sub, 1.0 - smoothstep(0.022, 0.036, np.abs(v - 0.78)), pal["sock_stripe1"])
        blend_rgb(sub, 1.0 - smoothstep(0.020, 0.034, np.abs(v - 0.88)), pal["sock_stripe2"])
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, 1.0 - v)) * 0.55, pal["skirt_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=85.0, weave_freq_v=65.0, fleece_mottle=0.008, seed=73)

    # =========================================================================
    # ZONE I: Sculpted Leather Preppy Penny Loafers
    # u=0.50 front toe/vamp, u=0/1 heel; v=0.00 bottom sole -> v=1.00 collar rim
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = pal["shoe_mid"]
    sub[..., 3] = 1.0

    # Sleek leather sheen across toe box & vamp
    toe_hi = (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50))) * smoothstep(0.28, 0.62, v) * (1.0 - smoothstep(0.68, 0.84, v))
    blend_rgb(sub, toe_hi * 0.65, pal["shoe_lit"])
    # Low stacked dress outsole & heel block (v in [0.00, 0.24])
    sole_m = 1.0 - smoothstep(0.22, 0.25, v)
    blend_rgb(sub, sole_m, pal["shoe_sole"])
    # Subtle leather welt stitch ridge right above the sole (v ~ 0.25)
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.255)), pal["shoe_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.225))) * 0.85, pal["shoe_sole"])

    # Classic Penny Loafer Saddle Strap across the instep (v in [0.56, 0.74], u in [0.24, 0.76])
    du_toe = np.abs(u - 0.50)
    saddle_m = (1.0 - smoothstep(0.22, 0.26, du_toe)) * smoothstep(0.55, 0.58, v) * (1.0 - smoothstep(0.72, 0.75, v))
    blend_rgb(sub, saddle_m, pal["shoe_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.565))) * (1.0 - smoothstep(0.22, 0.26, du_toe)) * 0.85, pal["shoe_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.735))) * (1.0 - smoothstep(0.22, 0.26, du_toe)) * 0.85, pal["shoe_sole"])
    # Signature diamond/oval penny slot cutout at center of saddle strap!
    d_slot = np.sqrt(((u - 0.50) / 0.038) ** 2 + ((v - 0.65) / 0.042) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.75, 1.05, d_slot)) * saddle_m * 0.82, pal["shoe_welt"])

    # Moc-toe apron seam curve on front vamp
    apron_v = 0.44 + 0.10 * np.cos(np.clip((u - 0.50) / 0.18, -1.0, 1.0) * math.pi * 0.5)
    apron_m = (1.0 - smoothstep(0.008, 0.020, np.abs(v - apron_v))) * (1.0 - smoothstep(0.15, 0.20, du_toe))
    blend_rgb(sub, apron_m * 0.78, pal["shoe_sole"])

    # Dark padded leather collar opening rim (v >= 0.86)
    blend_rgb(sub, smoothstep(0.84, 0.90, v), pal["shoe_sole"])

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
    taper_per_ring: list[float] | None = None,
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
        t0 = taper_per_ring[iv] if taper_per_ring is not None else taper_val
        t1 = taper_per_ring[iv + 1] if taper_per_ring is not None else taper_val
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
            tapers = (t0, t0, t1, t1)
            for loop, uv, tp in zip(f.loops, uvs, tapers):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - tp)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        tp0 = taper_per_ring[0] if taper_per_ring is not None else taper_val
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.02, zone)
                loop[taper_layer].uv = (1.0, 1.0 - tp0)

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        tp1 = taper_per_ring[-1] if taper_per_ring is not None else taper_val
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.98, zone)
                loop[taper_layer].uv = (1.0, 1.0 - tp1)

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


def build_ribbon_strip(
    name: str,
    spine: list[Vector],
    half_widths: list[float],
    half_thicks: list[float],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    out_hint: Vector = Vector((0.0, -1.0, 0.0)),
    taper_val: float = 0.22,
) -> bpy.types.Object:
    """Build a crisp, solid flat-elliptical 3D ribbon/necktie strip along a 3D spine."""
    rings = []
    nu = 10
    n = len(spine)
    for i, (pt, hw, ht) in enumerate(zip(spine, half_widths, half_thicks)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        fwd = out_hint - tang * out_hint.dot(tang)
        if fwd.length_squared < 1e-8:
            fwd = Vector((0.0, -1.0, 0.0))
        fwd.normalize()
        side = tang.cross(fwd).normalized()
        ring = []
        for iu in range(nu):
            a = -math.pi + (2.0 * math.pi * iu) / float(nu)
            # Slightly crisp flat-faced ribbon cross-section
            ca = math.cos(a)
            sa = math.sin(a)
            ring.append(pt + side * (math.copysign(abs(ca) ** 0.78, ca) * hw) + fwd * (sa * ht))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def _audit_limb_symmetry(obj: bpy.types.Object, pairs: list[tuple[str, str]]) -> dict[str, tuple[int, int]]:
    """Assert exact Left == Right > 0 vertex weight counts for every specified bone pair."""
    vg_idx = {vg.name: vg.index for vg in obj.vertex_groups}
    counts: dict[str, int] = {bn: 0 for pair in pairs for bn in pair}
    for v in obj.data.vertices:
        for g in v.groups:
            if g.weight > 1e-4:
                for bn, idx in vg_idx.items():
                    if g.group == idx and bn in counts:
                        counts[bn] += 1
    out: dict[str, tuple[int, int]] = {}
    for l_bn, r_bn in pairs:
        lc, rc = counts[l_bn], counts[r_bn]
        out[f"{l_bn}/{r_bn}"] = (lc, rc)
        if lc == 0 or lc != rc:
            raise RuntimeError(f"Symmetry audit failed on {obj.name}: {l_bn}={lc} vs {r_bn}={rc}")
    return out


# -----------------------------------------------------------------------------
# Main Garment Assembly for Autumn Academia (Female & Male)
# -----------------------------------------------------------------------------

def build_autumn_academia_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "burgundy-sand"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_autumn_academia_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "burgundy-sand"),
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

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.12 * _sstep(neck_z + 0.004 * s, neck_z + 0.040 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody keeping ONLY Head + Hands + 2.8 cm Forearm Tuck)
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
    # 2. Anatomical S-Curve Profile + 36-seg NeckSkin (capped at 0.88 Head)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    # Female sweater hem sits crisply at upper-hip/waist over the pleated skirt; male sweater slightly lower
    z_hem = hips_z - (0.020 if not is_male else 0.048) * s
    z_rib_top = z_hem + (0.048 if not is_male else 0.056) * s
    z_v_apex = sh_z - (0.098 if not is_male else 0.116) * s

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

    def torso_sweater_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.18) -> tuple[float, float, float]:
        ease_x = (0.0085 if not is_male else 0.0095) * s + extra_pad
        ease_f = (0.0095 if not is_male else 0.0105) * s + extra_pad
        ease_b = (0.0105 if not is_male else 0.0115) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.068 * s, -0.064 * s, 0.062 * s, 0.00),
        (neck_z - 0.020 * s, 0.050 * s, -0.045 * s, 0.045 * s, 0.22),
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
    # 3. Compact Inner Collared Dress Shirt (Strictly inside outer collar footprint!)
    # -------------------------------------------------------------------------
    # (a) InnerShirt bib + smooth rolled collar stand (`48` segs, `rx <= 0.066*s` / `0.072*s`,
    #     `yb <= 0.058*s` / `0.064*s` -> 5+ cm clear of armholes & shoulder blades, ZERO poke-through!)
    n_sh_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    z_stand_top = neck_z + 0.020 * s
    rx_cap_max = (0.064 if not is_male else 0.072) * s
    yb_cap_max = (0.056 if not is_male else 0.062) * s
    shirt_specs = [
        # (v_uv, z, rx_cap, yf_cap, yb_cap, mode, taper)
        (0.00, z_v_apex - 0.024 * s, 0.030 * s, y_chest_v - 0.007 * s, 0.042 * s, 0, 1.0),
        (0.18, z_v_apex - 0.006 * s, 0.042 * s, y_chest_v + 0.003 * s, 0.048 * s, 0, 1.0),
        (0.38, z_v_apex + 0.026 * s, 0.052 * s, y_chest_v + 0.004 * s, 0.054 * s, 0, 1.0),
        (0.58, z_v_apex + 0.058 * s, 0.060 * s, y_chest_v + 0.000 * s, yb_cap_max, 0, 1.0),
        (0.74, neck_z - 0.018 * s,   rx_cap_max, nk_r * 1.48,          yb_cap_max, 0, 1.0),
        (0.84, neck_z + 0.002 * s,   nk_r * 1.18, nk_r * 1.16,         nk_r * 1.10, 1, 0.35),
        (0.93, z_stand_top,          nk_r * 1.15, nk_r * 1.13,         nk_r * 1.07, 1, 0.30),
        (1.00, z_stand_top - 0.005 * s, nk_r * 0.90, nk_r * 0.88,      nk_r * 0.84, 2, 1.0),
    ]
    shirt_rings = []
    shirt_vs = []
    shirt_tapers = []
    for v_uv, z, rx_cap, yf_cap, yb_cap, mode, tp in shirt_specs:
        ring = []
        for iu in range(n_sh_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_sh_u)
            cf = math.cos(az)
            if mode in (1, 2):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.003 * s, ease_front=0.005 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Subtle front top-button collar dip so tie/ribbon knot sits right at the collar closure
            front_dip = 0.014 * s * (max(0.0, cf) ** 3.2) * _sstep(0.72, 0.96, v_uv)
            ring.append(Vector((x_p, y_p, z - front_dip)))
        shirt_rings.append(ring)
        shirt_vs.append(v_uv)
        shirt_tapers.append(tp)

    inner_shirt_obj = build_loft_mesh(
        f"{out_stem}_InnerShirt", shirt_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, v_coords=shirt_vs, taper_per_ring=shirt_tapers,
    )

    # (b) 3D Sculpted Folded Pointed Dress Shirt Collar Lapels (`ShirtCollar`)
    # Wraps cleanly from back nape around sides to two crisp pointed shirt collar tips on the front chest!
    col_rings = []
    col_vs = [0.00, 0.25, 0.55, 0.80, 1.00]
    col_tapers = [1.0, 0.15, 0.15, 0.15, 1.0]
    n_col_u = 37  # Open in front center gap (-174 deg -> +174 deg, split cleanly at az=0 front center!)
    # Wait: let's sweep from az = +0.06 rad (left front point) around back (+pi / -pi) to az = -0.06 rad (right front point)!
    az_list = [
        0.055 + (2.0 * math.pi - 0.110) * (iu / float(n_col_u - 1))
        for iu in range(n_col_u)
    ]
    for v_uv, (dr_out, dz_drop, inner_flag) in zip(
        col_vs,
        [
            (0.000 * s, 0.000 * s, True),   # 0: top inner fold tucked right into stand collar
            (0.006 * s, -0.002 * s, False), # 1: crisp rolled collar top fold crest
            (0.015 * s, -0.016 * s, False), # 2: mid folded collar lapel face
            (0.022 * s, -0.032 * s, False), # 3: outer pointed collar hem edge!
            (0.015 * s, -0.028 * s, True),  # 4: tucked underside return (clean closed edge!)
        ],
    ):
        ring = []
        for az in az_list:
            # Wrap az into [-pi, pi]
            az_w = ((az + math.pi) % (2.0 * math.pi)) - math.pi
            cf = math.cos(az_w)
            abs_az = abs(az_w)
            # Collar is taller/longer into sharp pointed tips in front (`abs_az ~ 15..35 deg`),
            # neat & compact along the sides & back nape!
            point_peak = math.exp(-((abs_az - math.radians(24.0)) / math.radians(22.0)) ** 2)
            back_scale = 0.52 + 0.48 * _sstep(math.radians(145.0), math.radians(45.0), abs_az)
            drop_scale = back_scale + 0.62 * point_peak
            # Slight notch right at front center (`abs_az < 12 deg`) so collar opens neatly into two points!
            center_pinch = _sstep(0.055, math.radians(16.0), abs_az)
            cur_drop = dz_drop * drop_scale * (0.28 + 0.72 * center_pinch)
            cur_out = dr_out * (0.68 + 0.52 * point_peak) * (0.45 + 0.55 * center_pinch)

            z_base = z_stand_top - 0.012 * s * (max(0.0, cf) ** 2.6)
            z_cur = z_base + cur_drop

            # Keep collar hugging the upper chest smoothly on front points
            rx_base = nk_r * 1.18 + cur_out * 1.05
            yf_base = -(nk_r * 1.15 + cur_out * 1.25)
            yb_base = nk_r * 1.08 + cur_out * 0.75
            # Push front lapel tips smoothly forward to follow the sloping upper chest!
            if cf > 0.25 and v_uv >= 0.45:
                yf_chest = body.torso_bounds(z_cur)[0]
                yf_base = min(yf_base, yf_chest - 0.0085 * s - (0.002 * s if not inner_flag else -0.002 * s))
            x_p, y_p = body.eval_torso_xy(az_w, yf_base, yb_base, rx_base)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)

    build_loft_mesh(
        f"{out_stem}_ShirtCollar", col_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_collar, closed_u=False, v_coords=col_vs, taper_per_ring=col_tapers,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED V-NECK SWEATER + SLEEVES MANIFOLD (24-vert armhole!)
    # -------------------------------------------------------------------------
    # Pre-compute top-thigh outer X (for male trousers / female skirt hip alignment)
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.008 if is_male else 0.006) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Helper for the V-neck curve across azimuth `az` (0 = front V-apex, +-pi = back nape)
    v_half_ang = math.radians(52.0 if not is_male else 50.0)

    def vneck_z_at_az(az: float) -> float:
        abs_a = abs(az)
        # Sharp, crisp preppy V-shape in front, rising smoothly over collarbones & back nape
        t_v = 1.0 - _clamp01(abs_a / v_half_ang)
        z_side = sh_z + (0.044 if not is_male else 0.046) * s
        z_back = neck_z + 0.000 * s
        if abs_a <= v_half_ang:
            return z_side * (1.0 - t_v ** 1.08) + z_v_apex * (t_v ** 1.08)
        t_b = _sstep(v_half_ang, math.pi, abs_a)
        return z_side * (1.0 - t_b) + z_back * t_b

    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.10),  # 0 inner hem return
        (0.010, z_hem,                 0.004 * s,  0.0, 0.0, 0.10),  # 1 ribbed waistband bottom
        (0.085, z_hem + 0.025 * s,     0.004 * s,  0.0, 0.0, 0.10),  # 2 ribbed waistband mid
        (0.156, z_rib_top - 0.002 * s, 0.004 * s,  0.0, 0.0, 0.12),  # 3 ribbed waistband top
        (0.168, z_rib_top + 0.003 * s, 0.008 * s,  0.4, 0.2, 0.18),  # 4 gentle knit blouson lip
        (0.205, z_rib_top + 0.020 * s, 0.012 * s,  0.8, 0.6, 0.20),  # 5 peak knit blouson
        (0.260, z_rib_top + 0.052 * s, 0.008 * s,  0.6, 0.5, 0.18),  # 6
        (0.340, z_rib_top + 0.092 * s, 0.004 * s,  0.3, 0.4, 0.16),  # 7 waist S-curve
        (0.440, z_rib_top + 0.142 * s, 0.002 * s,  0.1, 0.2, 0.15),  # 8
        (0.550, z_rib_top + 0.195 * s, 0.002 * s,  0.0, 0.1, 0.14),  # 9
        (0.640, sh_z - 0.088 * s,      0.001 * s,  0.0, 0.1, 0.13),  # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.11),  # 11
        (0.820, sh_z - 0.004 * s,      0.000 * s,  0.0, 0.0, 0.08),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.05),  # 13
        (0.955, sh_z + 0.032 * s,      -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top
        (0.985, sh_z + 0.020 * s,      -0.002 * s, 0.0, 0.0, 0.00),  # 15 tucked cleanly under VNeckBand!
        (1.000, sh_z + 0.006 * s,      -0.004 * s, 0.0, 0.0, 0.00),  # 16 hidden return strictly outside inner V-opening!
    ]

    rx_sh_top = max(0.084 * s if not is_male else 0.094 * s, body.torso_bounds(sh_z + 0.016 * s)[2] * 0.88)
    z_v_start = v_levels[8][1]  # v_uv = 0.44 (mid-ribcage, strictly below z_v_apex!)
    z_v_top_nom = v_levels[14][1]  # v_uv = 0.955 (armhole top)
    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_sweater_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.008 <= v_uv <= 0.26:
            hem_w = 1.0 - _sstep(0.165, 0.26, v_uv)
            if is_male:
                rx = max(rx, x_outer_top_leg + (0.002 * s if v_uv < 0.16 else 0.006 * s) * hem_w)
            else:
                # Female sweater ribbed waistband sits snugly over the pleated skirt's top waistband
                rx = max(rx, body.torso_bounds(z_ring)[2] + (0.013 if v_uv < 0.16 else 0.017) * s * hem_w)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0030 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            z_cur = z_ring
            if iv > 8:
                # Compress rows 9..14 monotonically below the VNeckBand outer seam line at EVERY azimuth,
                # so ZERO SweaterWhole cloth ever enters the front V-neck window while keeping armhole rows exact!
                z_v_cap = vneck_z_at_az(az) - (0.015 if abs(az) < v_half_ang else 0.010) * s
                if z_v_cap < z_v_top_nom:
                    if iv <= 14:
                        frac_z = _clamp01((z_ring - z_v_start) / max(0.02, z_v_top_nom - z_v_start))
                        z_cur = z_v_start + (z_v_cap - z_v_start) * frac_z
                    elif iv == 15:
                        z_cur = z_v_cap - 0.004 * s
                    else:
                        z_cur = z_v_cap - 0.010 * s
                else:
                    if iv == 15:
                        z_cur = min(z_cur, z_v_cap - 0.002 * s)
                    elif iv == 16:
                        z_cur = min(z_cur, z_v_cap - 0.008 * s)
                yf_c, yb_c, rx_c = torso_sweater_bounds(z_cur, extra_pad=extra_pad, waist_fill=wfill)
                if v_uv >= 0.94:
                    # Tuck hidden top rings (iv=15, 16) slightly inward & down strictly underneath VNeckBand!
                    tuck_in = 0.0 if iv <= 14 else (0.004 * s if iv == 15 else 0.008 * s)
                    rx_c = max(rx_c, rx_sh_top if abs(az) > math.radians(38.0) else (0.078 if not is_male else 0.086) * s) - tuck_in
                    yf_c = min(yf_c, body.torso_bounds(z_cur)[0] - 0.009 * s) + tuck_in
                    yb_c = max(yb_c, body.torso_bounds(z_cur)[1] + 0.009 * s) - tuck_in
                x_p, y_p = body.eval_torso_xy(az, yf_c - w_mod, yb_c + w_mod, rx_c + w_mod)
            else:
                x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.005 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-segment knit sleeves with 3-ring rounded anime deltoid dome & snug forearm cuffs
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

        k_m = 1.04 if is_male else 0.98
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.029 * s * k_m, 0.088, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.810), 0.031 * s * k_m, 0.162, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.780), 0.042 * s * k_m, 0.190, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.715), 0.050 * s * k_m, 0.245, 0.8, 0.6, None),
            (p_el.lerp(p_wr, 0.620), 0.052 * s * k_m, 0.315, 0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.490), 0.049 * s * k_m, 0.390, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.340), 0.046 * s * k_m, 0.465, 0.3, 0.3, None),
            (p_el.lerp(p_wr, 0.160), 0.044 * s * k_m, 0.535, 0.15, 0.2, None),
            (p_el,                   0.043 * s * k_m, 0.590, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.044 * s * k_m, 0.675, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.045 * s * k_m, 0.750, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT
            (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.047 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.048 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
            slv_rings, slv_vs, cuff=0.162, depth=0.006 * s
        )

    def w_sweater_whole(co: Vector, region: str) -> dict[str, float]:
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

    sweater_obj = build_welded_top_with_sleeves(
        f"{out_stem}_SweaterWhole",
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
        weight_fn=w_sweater_whole,
        taper_val=0.0,
    )
    # Suppress outlines strictly on hidden top neckline seam faces tucked under VNeckBand!
    uv0_sw = sweater_obj.data.uv_layers.get("UVMap")
    uv1_sw = sweater_obj.data.uv_layers.get("OutlineTaper")
    if uv0_sw is not None and uv1_sw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.952)
        for poly in sweater_obj.data.polygons:
            us_p = [uv0_sw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_sw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_sw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 5. 3D Closed Double-Walled Striped Ribbed V-Neck Collar Band (`VNeckBand`)
    #    Silky-smooth C1-continuous 360-deg ribbed V-neck band sweeping unbroken from
    #    the crisp front V-apex over both collarbones (flush ABOVE shoulder top) to the
    #    back nape, with single-color inner wall (`OutlineTaper = 1.0`) and ZERO horns/clips!
    # -------------------------------------------------------------------------
    band_w = (0.026 if not is_male else 0.028) * s
    # (v_uv, along_w [0=outer sweater edge, 1=inner shirt edge], proud_out, taper)
    band_profile = [
        (0.00, 0.00, 0.0005 * s, 1.0),  # 0: outer seam hugging SweaterWhole cleanly
        (0.08, 0.08, 0.0046 * s, 0.14), # 1: outer lip crest
        (0.28, 0.32, 0.0054 * s, 0.14), # 2: outer-mid stripe
        (0.50, 0.56, 0.0052 * s, 0.14), # 3: center stripe
        (0.72, 0.80, 0.0045 * s, 0.14), # 4: inner stripe
        (0.82, 0.95, 0.0030 * s, 0.28), # 5: rounded inner V-rim
        (0.88, 1.00, -0.0012 * s, 1.0), # 6: inner wall top (clean single color, OutlineTaper=1.0!)
        (1.00, 1.00, -0.0075 * s, 1.0), # 7: inner wall tucked neatly onto InnerShirt
    ]
    n_vb_u = 48
    vb_rings = []
    vb_vs = [p[0] for p in band_profile]
    vb_tapers = [p[3] for p in band_profile]

    # Smooth height targets for outer edge (along_w=0) and inner edge (along_w=1) at every azimuth:
    # - Front V (az=0): outer = z_v_apex - band_w, inner = z_v_apex
    # - Collarbone shoulders (|az|=60..120 deg): outer = sh_z + 0.0345*s (cleanly ABOVE torso_rings[14]=sh_z+0.032*s!),
    #   inner = neck_z + 0.002*s (hugging ShirtCollar cleanly!)
    # - Back nape (|az|=180 deg): outer = neck_z - 0.015*s, inner = neck_z + 0.002*s
    z_sh_outer_clear = sh_z + 0.0345 * s
    z_sh_inner_top = max(neck_z + 0.001 * s, sh_z + 0.044 * s)

    def vneck_outer_z(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / math.radians(56.0))
        z_front = z_v_apex - band_w * 0.96
        if abs_a <= math.radians(56.0):
            return z_sh_outer_clear * (1.0 - t_v ** 1.10) + z_front * (t_v ** 1.10)
        t_b = _sstep(math.radians(95.0), math.pi, abs_a)
        return z_sh_outer_clear * (1.0 - t_b) + (neck_z - 0.014 * s) * t_b

    def vneck_inner_z(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / math.radians(56.0))
        if abs_a <= math.radians(56.0):
            return z_sh_inner_top * (1.0 - t_v ** 1.08) + z_v_apex * (t_v ** 1.08)
        t_b = _sstep(math.radians(95.0), math.pi, abs_a)
        return z_sh_inner_top * (1.0 - t_b) + (neck_z + 0.002 * s) * t_b

    for p_idx, (v_uv, along_w, proud_out, _tp) in enumerate(band_profile):
        ring = []
        for iu in range(n_vb_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_vb_u)
            abs_a = abs(az)

            # Smooth C1 weights across front V -> collarbone -> back nape
            w_front = 1.0 - _sstep(math.radians(34.0), math.radians(74.0), abs_a)
            w_back = _sstep(math.radians(95.0), math.radians(145.0), abs_a)
            w_shoulder = max(0.0, 1.0 - w_front - w_back)

            z_out_a = vneck_outer_z(az)
            z_in_a = vneck_inner_z(az)
            proud_z = proud_out * (0.08 * w_front + 0.78 * w_shoulder + 0.42 * w_back)
            z_cur = z_out_a * (1.0 - along_w) + z_in_a * along_w + proud_z

            # Smooth radial envelope strictly tracking SweaterWhole chest on front and collarbones on top!
            yf_sw, yb_sw, rx_sw = torso_sweater_bounds(z_cur, extra_pad=0.0, waist_fill=0.05)

            rx_in = (0.058 if not is_male else 0.066) * s * w_front + (nk_r * 1.32) * (1.0 - w_front)
            rx_out_f = max(rx_in + band_w * 0.90, rx_sw * 0.88)
            rx_out_s = nk_r * 1.32 + band_w * 0.95
            rx_out_b = nk_r * 1.34 + band_w * 0.88
            rx_out = rx_out_f * w_front + rx_out_s * w_shoulder + rx_out_b * w_back
            rx_cur = rx_out * (1.0 - along_w) + rx_in * along_w + proud_out * (0.28 * w_front + 0.40 * w_shoulder + 0.42 * w_back)

            yf_sh = body.torso_bounds(z_cur)[0] - 0.005 * s
            in_hug = _sstep(0.55, 0.95, along_w) * w_front
            yf_cur = (yf_sw * (1.0 - in_hug) + yf_sh * in_hug) - proud_out * (1.00 * w_front + 0.65 * w_shoulder + 0.20 * w_back)

            yb_in_b = nk_r * 1.28 + 0.010 * s
            yb_out_b = yb_in_b + band_w * 0.85
            yb_back_s = yb_out_b * (1.0 - along_w) + yb_in_b * along_w
            yb_cur = yb_sw * (1.0 - w_back) + yb_back_s * w_back + proud_out * (0.15 * w_front + 0.50 * w_shoulder + 0.92 * w_back)

            x_p, y_p = body.eval_torso_xy(az, yf_cur, yb_cur, rx_cur)
            ring.append(Vector((x_p, y_p, z_cur)))
        vb_rings.append(ring)

    # Gentle 2-pass circumferential fairing on non-apex columns (`iu != n_vb_u // 2`) so the V-neck
    # band flows with silky-smooth anime curvature while keeping a razor-sharp front V-point!
    iu_front = n_vb_u // 2
    for _pass in range(2):
        for r_idx in range(len(vb_rings)):
            ring_old = vb_rings[r_idx]
            ring_new = []
            for iu in range(n_vb_u):
                if iu == iu_front:
                    ring_new.append(ring_old[iu].copy())
                else:
                    vp = ring_old[(iu - 1) % n_vb_u]
                    vc = ring_old[iu]
                    vn = ring_old[(iu + 1) % n_vb_u]
                    ring_new.append(vc.lerp(0.25 * vp + 0.50 * vc + 0.25 * vn, 0.45))
            vb_rings[r_idx] = ring_new

    vneck_band_obj = build_loft_mesh(
        f"{out_stem}_VNeckBand", vb_rings, ZONE_VNECK_BAND, outfit_col, mat,
        bone_names, w_collar, closed_u=True, v_coords=vb_vs, taper_per_ring=vb_tapers,
    )

    # -------------------------------------------------------------------------
    # 6. 3D Sculpted Preppy Crimson Ribbon Bow (Female) / Teal-Blue Necktie (Male)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_shirt(pts: list[Vector], offset: float) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = inner_shirt_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > -0.25:
                    n_out = Vector((0.0, -1.0, 0.0))
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

    if not is_male:
        # FEMALE CRIMSON RED PREPPY RIBBON BOW (bold, crisp bow loops + angled tails matching Manekina ref!)
        z_bow = neck_z - 0.036 * s
        yf_bow = body.torso_bounds(z_bow)[0] - 0.007 * s

        knot_pts = snap_to_shirt([
            Vector((0.0, yf_bow - 0.006 * s, z_bow + 0.009 * s)),
            Vector((0.0, yf_bow - 0.011 * s, z_bow)),
            Vector((0.0, yf_bow - 0.006 * s, z_bow - 0.009 * s)),
        ], offset=0.0095 * s)
        build_ribbon_strip(
            f"{out_stem}_RibbonKnot", knot_pts,
            [0.0085 * s, 0.0108 * s, 0.0085 * s],
            [0.0052 * s, 0.0068 * s, 0.0052 * s],
            ZONE_TIE_RIBBON, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
        )

        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            # Crisp wide flat-ribbon bow loop flaring gracefully outward & slightly down
            loop_pts = snap_to_shirt([
                Vector((sgn * 0.005 * s, yf_bow - 0.009 * s, z_bow + 0.001 * s)),
                Vector((sgn * 0.023 * s, yf_bow - 0.013 * s, z_bow + 0.008 * s)),
                Vector((sgn * 0.041 * s, yf_bow - 0.011 * s, z_bow - 0.002 * s)),
                Vector((sgn * 0.050 * s, yf_bow - 0.006 * s, z_bow - 0.012 * s)),
            ], offset=0.0092 * s)
            build_ribbon_strip(
                f"{out_stem}_RibbonLoop_{tag}", loop_pts,
                [0.0085 * s, 0.0155 * s, 0.0180 * s, 0.0138 * s],
                [0.0042 * s, 0.0058 * s, 0.0055 * s, 0.0032 * s],
                ZONE_TIE_RIBBON, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
            )
            # Crisp angled hanging ribbon tails draping gracefully over the lower V-neck!
            tail_pts = snap_to_shirt([
                Vector((sgn * 0.007 * s, yf_bow - 0.008 * s, z_bow - 0.006 * s)),
                Vector((sgn * 0.017 * s, yf_bow - 0.011 * s, z_bow - 0.025 * s)),
                Vector((sgn * 0.027 * s, yf_bow - 0.011 * s, z_bow - 0.046 * s)),
                Vector((sgn * 0.036 * s, yf_bow - 0.010 * s, z_bow - 0.064 * s)),
            ], offset=0.0098 * s)
            build_ribbon_strip(
                f"{out_stem}_RibbonTail_{tag}", tail_pts,
                [0.0085 * s, 0.0115 * s, 0.0130 * s, 0.0105 * s],
                [0.0032 * s, 0.0034 * s, 0.0030 * s, 0.0022 * s],
                ZONE_TIE_RIBBON, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
            )
    else:
        # MALE TEAL-BLUE PREPPY NECKTIE (Windsor knot + tapered blade tucking behind V-apex!)
        z_knot_top = neck_z - 0.010 * s
        z_tie_bot = z_v_apex - 0.012 * s
        yf_k = body.torso_bounds(z_knot_top)[0] - 0.006 * s

        knot_pts = snap_to_shirt([
            Vector((0.0, yf_k - 0.006 * s, z_knot_top)),
            Vector((0.0, yf_k - 0.009 * s, z_knot_top - 0.012 * s)),
            Vector((0.0, yf_k - 0.006 * s, z_knot_top - 0.024 * s)),
        ], offset=0.0070 * s)
        build_ribbon_strip(
            f"{out_stem}_TieKnot", knot_pts,
            [0.0135 * s, 0.0125 * s, 0.0088 * s],
            [0.0045 * s, 0.0062 * s, 0.0046 * s],
            ZONE_TIE_RIBBON, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
        )

        # Tapered necktie blade descending cleanly down center chest and tucking behind V-apex!
        blade_zs = [
            z_knot_top - 0.022 * s,
            z_knot_top - 0.048 * s,
            z_knot_top - 0.078 * s,
            z_v_apex + 0.012 * s,
            z_tie_bot,
        ]
        blade_raw = [Vector((0.0, body.torso_bounds(zb)[0] - 0.010 * s, zb)) for zb in blade_zs]
        blade_pts = snap_to_shirt(blade_raw, offset=0.0050 * s)
        # Tuck bottom tip slightly inward right behind the V-neck band apex
        blade_pts[-1].y += 0.003 * s
        build_ribbon_strip(
            f"{out_stem}_TieBlade", blade_pts,
            [0.0090 * s, 0.0145 * s, 0.0175 * s, 0.0185 * s, 0.0150 * s],
            [0.0032 * s, 0.0036 * s, 0.0036 * s, 0.0034 * s, 0.0024 * s],
            ZONE_TIE_RIBBON, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
        )

    # -------------------------------------------------------------------------
    # 7. BOTTOMS: Female 16-Pleat Skirt + Enclosed Welded Under-Shorts vs. Male Tailored Trousers
    # -------------------------------------------------------------------------
    leg_bones_by_side: dict[str, tuple[Vector, Vector, Vector]] = {}
    for side in ("Left", "Right"):
        leg_bones_by_side[side] = (
            bone_pos(arm, f"{side}Thigh"),
            bone_pos(arm, f"{side}Leg"),
            bone_pos(arm, f"{side}Foot"),
        )

    def leg_bone_center_for(side_name: str, z_q: float) -> Vector:
        pth, pkn, pft = leg_bones_by_side[side_name]
        if z_q >= pkn.z:
            t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
            return pkn.lerp(pth, t)
        t = _clamp01((z_q - pft.z) / max(0.05, pkn.z - pft.z))
        return pft.lerp(pkn, t)

    if not is_male:
        # ---------------------------------------------------------------------
        # 7A. FEMALE: Sleek S-Curve Bare Legs + Enclosed Welded Modest Under-Shorts + 16-Pleat Skirt!
        # ---------------------------------------------------------------------
        z_skirt_hem = p_th_l.lerp(p_kn_l, 0.68).z
        z_us_hem = z_skirt_hem + 0.058 * s  # comfortably hidden inside skirt!

        # (1) Bare Anatomical S-Curve Legs (from inside UnderShorts down into crew socks!)
        for side in ("Left", "Right"):
            p_th, p_kn, p_ft = leg_bones_by_side[side]
            sgn = 1.0 if p_th.x >= 0.0 else -1.0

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

            bare_zs = [
                p_ft.z + 0.05 * s,
                p_ft.z + 0.14 * s,
                p_ft.z + 0.22 * s,
                p_ft.z + 0.31 * s,
                p_kn.z - 0.05 * s,
                p_kn.z,
                p_kn.z + 0.06 * s,
                p_th.lerp(p_kn, 0.72).z,
                p_th.lerp(p_kn, 0.44).z,
            ]
            bare_rings = []
            for z_b in bare_zs:
                bc = leg_bone_center_for(side, z_b)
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
            _ns_u0, _ns_u1 = ZONE_NECK_SKIN[0]
            _ns_v0, _ns_v1 = ZONE_NECK_SKIN[1]
            _bare_leg_zone = (
                (_ns_u0 + 0.25 * (_ns_u1 - _ns_u0), _ns_u1 - 0.25 * (_ns_u1 - _ns_u0)),
                (_ns_v0 + 0.10 * (_ns_v1 - _ns_v0), _ns_v0 + 0.50 * (_ns_v1 - _ns_v0)),
            )
            build_loft_mesh(
                f"{out_stem}_BareLeg_{side}", bare_rings, _bare_leg_zone, outfit_col, mat,
                bone_names, make_bare_leg_w(), closed_u=True, taper_val=0.0,
            )

        # (2) Enclosed Welded Modest Under-Shorts inside the Skirt (`build_welded_bottoms`, `OutlineTaper=1.0`)
        n_pw = 24
        us_pelv_zs = [
            z_crotch,
            z_crotch + (z_hem - z_crotch) * 0.45,
            z_hem - 0.008 * s,
            z_hem + 0.012 * s,
        ]
        us_pelv_vs = [0.00, 0.35, 0.72, 1.00]
        us_pelv_rings = []
        for z in us_pelv_zs:
            yf, yb, rx = body.torso_draped(z, ease_x=0.0015 * s, ease_front=0.0015 * s, ease_back=0.0015 * s, waist_fill=0.0)
            us_pelv_rings.append([
                Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / float(n_pw), yf, yb, rx), z))
                for iu in range(n_pw)
            ])
        p_cf = us_pelv_rings[0][n_pw // 2]
        p_cb = us_pelv_rings[0][0]
        us_bridge = []
        for k in range(1, 12):
            tc = k / 12.0
            ptc = p_cf.lerp(p_cb, tc)
            ptc.z -= 0.012 * s * math.sin(tc * math.pi)
            us_bridge.append(ptc)

        us_leg_rings: dict[str, list[list[Vector]]] = {}
        us_leg_vs: dict[str, list[float]] = {}
        for side in ("Left", "Right"):
            sgn = 1.0 if side == "Left" else -1.0
            zs_u = [z_us_hem, z_us_hem + (z_crotch - z_us_hem) * 0.35, z_crotch - 0.036 * s, z_crotch - 0.018 * s]
            vs_u = [0.00, 0.36, 0.72, 0.90]
            l_rings = []
            for z_l in zs_u:
                bc = leg_bone_center_for(side, z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - 0.003 * s, yb_l + 0.004 * s, rx_l + 0.004 * s
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                l_rings.append([
                    Vector((
                        bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 24.0) * rx_d,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 24.0) * ry_h,
                        z_l,
                    ))
                    for iu in range(24)
                ])
            us_leg_rings[side] = l_rings
            us_leg_vs[side] = vs_u

        def w_undershorts(co: Vector, region: str) -> dict[str, float]:
            z_hi = z_hem + 0.010 * s
            z_lo = z_crotch - 0.110 * s
            crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
            lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
            lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
            if region == "Pelvis":
                if co.z >= z_hi or abs(co.x) < 0.004 * s:
                    return {"Hips": 1.0}
                side_n = "Left" if co.x > 0.0 else "Right"
                t_th = _sstep(z_hi, z_lo, co.z) * lat_eff
                return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
            side_n = region
            t_th = _sstep(z_hi, z_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}

        undershorts_obj = build_welded_bottoms(
            f"{out_stem}_UnderShorts",
            waist_rings=us_pelv_rings,
            waist_vs=us_pelv_vs,
            crotch_bridge_pts=us_bridge,
            leg_rings_by_side=us_leg_rings,
            leg_vs_by_side=us_leg_vs,
            pelvis_zone=ZONE_UNDERSHORT,
            leg_zone=ZONE_UNDERSHORT,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_undershorts,
            taper_val=1.0,  # hidden modesty under-shorts: zero outline!
        )

        # (3) 3D 16-Pleat Dark Navy Preppy School Skirt (`SkirtOuter` + closed single-color inner wall!)
        # 64 columns = 16 knife pleats x 4 vertices per pleat!
        n_sk_u = 64
        pleat_shape = (-0.78, 0.28, 1.00, -0.32)  # crisp asymmetric knife-pleat radial pattern

        z_sk_top = z_hem + 0.022 * s
        skirt_len = max(0.24 * s, z_hem - z_skirt_hem)

        # Outer skirt rings (bottom hem -> waist)
        # (v_uv, z, flare_x, flare_f, flare_b, pleat_amp)
        sk_levels = [
            (0.000, z_skirt_hem,                    0.078 * s, 0.084 * s, 0.084 * s, 0.0110 * s),
            (0.085, z_skirt_hem + skirt_len * 0.09, 0.072 * s, 0.078 * s, 0.078 * s, 0.0104 * s),
            (0.200, z_skirt_hem + skirt_len * 0.21, 0.064 * s, 0.070 * s, 0.070 * s, 0.0094 * s),
            (0.350, z_skirt_hem + skirt_len * 0.36, 0.054 * s, 0.058 * s, 0.060 * s, 0.0080 * s),
            (0.520, z_skirt_hem + skirt_len * 0.53, 0.043 * s, 0.046 * s, 0.048 * s, 0.0064 * s),
            (0.680, z_skirt_hem + skirt_len * 0.69, 0.031 * s, 0.033 * s, 0.036 * s, 0.0046 * s),
            (0.820, z_skirt_hem + skirt_len * 0.83, 0.019 * s, 0.020 * s, 0.024 * s, 0.0028 * s),
            (0.925, z_hem - 0.004 * s,              0.009 * s, 0.009 * s, 0.014 * s, 0.0016 * s),
            (1.000, z_sk_top,                       0.002 * s, 0.002 * s, 0.004 * s, 0.0004 * s),
        ]

        # Build skirt outer shell + smooth strictly-inset inward-facing dark navy lining wall!
        sk_outer_rings = []
        sk_outer_vs = []
        sk_inner_rings = []
        for iv_sk, (v_uv, z_s, fx, ff, fb, p_amp) in enumerate(sk_levels):
            z_eval = max(body.z_pelv_bot, z_s)
            yf0, yb0, rx0 = body.torso_bounds(z_eval)
            # Keep waist snugly tucked right inside the dark-brown sweater ribbed hem,
            # with generous back glute clearance so UnderShorts & Lining NEVER poke through any pleat trough!
            yf_cur = yf0 - ff - 0.007 * s
            yb_cur = yb0 + fb + 0.010 * s
            rx_cur = rx0 + fx + 0.007 * s
            ring = []
            for iu in range(n_sk_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_sk_u)
                dp = pleat_shape[iu % 4] * p_amp
                dz_hem = 0.0022 * s * (1.0 - v_uv) * math.cos(2.0 * az)
                x_p, y_p = body.eval_torso_xy(az, yf_cur - dp, yb_cur + dp, rx_cur + dp)
                ring.append(Vector((x_p, y_p, z_s + dz_hem)))
            sk_outer_rings.append(ring)
            sk_outer_vs.append(v_uv)

            # Smooth UN-PLEATED inner lining strictly inset by `0.78*p_amp + 0.010*s` inside the deepest pleat trough!
            if iv_sk <= 6:
                in_margin = 0.78 * p_amp + 0.010 * s
                yf_in = yf_cur + in_margin
                yb_in = yb_cur - in_margin
                rx_in = max(0.08 * s, rx_cur - in_margin)
                in_ring = []
                for iu in range(32):
                    az = -math.pi + (2.0 * math.pi * iu) / 32.0
                    x_p, y_p = body.eval_torso_xy(az, yf_in, yb_in, rx_in)
                    in_ring.append(Vector((x_p, y_p, z_s + (0.004 * s if iv_sk == 0 else 0.0))))
                sk_inner_rings.append(in_ring)

        def w_skirt(co: Vector) -> dict[str, float]:
            return skirt_contact_weights(
                co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
                chest_z=None, z_waist_anchor=z_hem - 0.005 * s, max_drop=0.96,
                fb_half_span=0.045, ramp_len=0.14,
            )

        skirt_obj = build_loft_mesh(
            f"{out_stem}_SkirtOuter", sk_outer_rings, ZONE_BOTTOM, outfit_col, mat,
            bone_names, w_skirt, closed_u=True, taper_val=0.0, v_coords=sk_outer_vs,
        )

        # Single-color closed dark navy inner lining wall (`flip_normals=True`, `OutlineTaper=1.0`, ZERO poke-through!)
        skirt_lining_obj = build_loft_mesh(
            f"{out_stem}_SkirtLining", sk_inner_rings, ZONE_UNDERSHORT, outfit_col, mat,
            bone_names, w_skirt, closed_u=True, taper_val=1.0, flip_normals=True,
        )
        bottoms_audit_obj = undershorts_obj
    else:
        # ---------------------------------------------------------------------
        # 7B. MALE: ONE CONTINUOUS WELDED TAILORED CAMEL-TAN TROUSERS MANIFOLD
        # ---------------------------------------------------------------------
        z_waist_top = z_hem + 0.030 * s
        n_pw = 24
        pelv_vs = [0.00, 0.25, 0.50, 0.72, 1.00]
        pelv_zs = [
            z_crotch,
            z_crotch + (z_hem - z_crotch) * 0.34,
            z_crotch + (z_hem - z_crotch) * 0.68,
            z_hem - 0.004 * s,
            z_waist_top,
        ]
        pelv_rings = []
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
                rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
                rx = max(rx, rx_smooth)
            ring = []
            for iu in range(n_pw):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
                w_p = 0.0010 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
                x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
                ring.append(Vector((x_p, y_p, z)))
            pelv_rings.append(ring)

        p_cf = pelv_rings[0][n_pw // 2]
        p_cb = pelv_rings[0][0]
        crotch_bridge_pts = []
        for k in range(1, 12):
            tc = k / 12.0
            ptc = p_cf.lerp(p_cb, tc)
            ptc.z -= 0.015 * s * math.sin(tc * math.pi)
            crotch_bridge_pts.append(ptc)

        leg_rings_by_side: dict[str, list[list[Vector]]] = {}
        leg_vs_by_side: dict[str, list[float]] = {}
        for side in ("Left", "Right"):
            p_th, p_kn, p_ft = leg_bones_by_side[side]
            sgn = 1.0 if p_th.x >= 0.0 else -1.0
            # Crisp tailored preppy chino/trouser profile: trim front ease (ef ~ 5-10 mm),
            # clean straight-tapered shin, subtle gentle trouser break right above the loafer,
            # and -1.4 cm ankle tuck cleanly inside the loafer collar at 100% Foot!
            chino_levels = [
                (p_ft.z - 0.014 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.010 * s, 0.013 * s, 0.012 * s, 0.013 * s, 0.020, 0.0, 0.0),
                (p_ft.z + 0.036 * s, 0.017 * s, 0.014 * s, 0.017 * s, 0.055, 0.2, 0.15),
                (p_ft.z + 0.075 * s, 0.020 * s, 0.015 * s, 0.020 * s, 0.105, 0.35, 0.25),
                (p_ft.z + 0.130 * s, 0.019 * s, 0.013 * s, 0.019 * s, 0.175, 0.25, 0.15),
                (p_kn.lerp(p_ft, 0.55).z, 0.017 * s, 0.011 * s, 0.018 * s, 0.275, 0.20, 0.10),
                (p_kn.lerp(p_ft, 0.28).z, 0.016 * s, 0.010 * s, 0.017 * s, 0.375, 0.20, 0.10),
                (p_kn.z - 0.028 * s, 0.015 * s, 0.009 * s, 0.017 * s, 0.445, 0.25, 0.10),
                (p_kn.z + 0.012 * s, 0.016 * s, 0.009 * s, 0.018 * s, 0.495, 0.25, 0.10),
                (p_kn.z + 0.052 * s, 0.014 * s, 0.008 * s, 0.017 * s, 0.555, 0.20, 0.05),
                (p_th.lerp(p_kn, 0.58).z, 0.011 * s, 0.0065 * s, 0.016 * s, 0.670, 0.15, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.009 * s, 0.0055 * s, 0.015 * s, 0.805, 0.10, 0.0),
                (z_crotch - 0.056 * s,    0.008 * s, 0.0052 * s, 0.014 * s, 0.885, 0.04, 0.0),
                (z_crotch - 0.036 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.008 * s, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            n_lu = 24
            for z_l, ex, ef, eb, v_uv, d_wave, z_wave in chino_levels:
                bc = leg_bone_center_for(side, z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0022 * s * d_wave * (
                        0.65 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                        + 0.35 * math.sin(7.0 * a)
                    )
                    dz = 0.0024 * s * z_wave * math.sin(4.0 * a + 0.5)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
            leg_rings_by_side[side] = leg_rings
            leg_vs_by_side[side] = leg_vs

        def w_trousers(co: Vector, region: str) -> dict[str, float]:
            z_hip_hi = z_hem + 0.014 * s
            z_hip_lo = z_crotch - 0.125 * s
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

        bottoms_audit_obj = build_welded_bottoms(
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
            weight_fn=w_trousers,
            taper_val=0.0,
        )

    # -------------------------------------------------------------------------
    # 8. Preppy Socks (-1.4 cm ankle tuck at 100% Foot) & Sculpted Penny Loafers
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_th, p_kn, p_ft = leg_bones_by_side[side]

        def make_foot_weight_fn(side_name=side, pft=p_ft):
            def w_foot(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.015 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_foot

        # Female: mid-calf ribbed preppy crew socks; Male: neat hidden dark navy dress sock bridge
        sock_height = (0.215 if not is_male else 0.095) * s
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + sock_height * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            pad_s = (0.0038 if not is_male else 0.0025) * s
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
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
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=(0.18 if not is_male else 0.90),
        )

        # Sleek Sculpted Preppy Penny Loafer (distinct low-profile almond-toe leather dress shoe!)
        k_sh = 1.06 if is_male else 0.98
        loafer_levels = [
            (0.000 * s, 0.038 * s * k_sh, 0.130 * s * k_sh, 0.044 * s * k_sh, 0.00),
            (0.010 * s, 0.048 * s * k_sh, 0.148 * s * k_sh, 0.050 * s * k_sh, 0.11),
            (0.022 * s, 0.049 * s * k_sh, 0.150 * s * k_sh, 0.051 * s * k_sh, 0.24),
            (0.036 * s, 0.047 * s * k_sh, 0.136 * s * k_sh, 0.049 * s * k_sh, 0.44),
            (0.052 * s, 0.044 * s * k_sh, 0.102 * s * k_sh, 0.047 * s * k_sh, 0.66),
            (0.068 * s, 0.041 * s * k_sh, 0.068 * s * k_sh, 0.045 * s * k_sh, 0.85),
            (0.078 * s, 0.038 * s * k_sh, 0.050 * s * k_sh, 0.041 * s * k_sh, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in loafer_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                # Subtle classic almond-toe taper & raised loafer vamp tongue!
                rx_cur = rx * (0.90 if cf > 0.5 else 1.0)
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.78 and cf > 0.45:
                    z_cur += 0.013 * s * ((cf - 0.45) / 0.55)
                # Subtle classic low loafer ankle dip on the sides
                if v_uv > 0.78 and abs(cf) < 0.45:
                    z_cur -= 0.006 * s * (1.0 - abs(cf) / 0.45)
                ring.append(Vector((p_ft.x + math.sin(az) * rx_cur, p_ft.y - cf * ry, z_cur)))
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
    # 9. Automated Phase 2 Geometry & Bone-Weight Audits!
    # -------------------------------------------------------------------------
    sym_top = _audit_limb_symmetry(
        sweater_obj,
        [("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")],
    )
    bot_pairs = [("LeftThigh", "RightThigh")]
    if is_male:
        bot_pairs += [("LeftLeg", "RightLeg"), ("LeftFoot", "RightFoot")]
    sym_bot = _audit_limb_symmetry(bottoms_audit_obj, bot_pairs)

    # Audit 0 outer-shell (SweaterWhole) intrusion inside the front V-neck window
    vneck_intrusions = 0
    for v in sweater_obj.data.vertices:
        if v.co.y < -0.02 * s and abs(v.co.x) < 0.055 * s and v.co.z > z_v_apex + 0.006 * s:
            az_v = math.atan2(v.co.x, -v.co.y)
            if abs(az_v) < math.radians(40.0):
                z_lim = vneck_z_at_az(az_v) - 0.004 * s
                if v.co.z > z_lim:
                    vneck_intrusions += 1

    # Audit 0 InnerShirt poke-through on shoulders / back / sides
    shirt_back_pokes = 0
    for v in inner_shirt_obj.data.vertices:
        if v.co.z < neck_z - 0.015 * s:
            if abs(v.co.x) > (0.070 if not is_male else 0.078) * s or v.co.y > (0.062 if not is_male else 0.068) * s:
                shirt_back_pokes += 1

    # Audit 0 collarbone/shoulder SweaterWhole occlusion over VNeckBand outer stripe rings (p_idx = 1..4)
    # Ray-cast outward along true surface normal (-Y front, +Z/+-X collarbone, +Y/+Z nape):
    # if SweaterWhole ever slices over VNeckBand, the outward ray hits SweaterWhole immediately!
    vneck_band_clipped = 0
    bpy.context.view_layer.update()
    for p_idx in range(1, 5):
        for iu in range(n_vb_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_vb_u)
            abs_a = abs(az)
            w_f = 1.0 - _sstep(math.radians(34.0), math.radians(74.0), abs_a)
            out_dir = Vector((math.sin(az) * (0.35 + 0.50 * (1.0 - w_f)), -math.cos(az), 0.15 * w_f + 0.85 * (1.0 - w_f))).normalized()
            v_co = vneck_band_obj.data.vertices[p_idx * n_vb_u + iu].co
            hit, loc_h, _nrm_h, _fi = sweater_obj.ray_cast(v_co + out_dir * (0.0005 * s), out_dir, distance=0.04 * s)
            if hit:
                vneck_band_clipped += 1

    if vneck_intrusions > 0 or shirt_back_pokes > 0 or vneck_band_clipped > 0:
        raise RuntimeError(
            f"{out_stem}: collar layer audit failed! vneck_intrusions={vneck_intrusions}, "
            f"shirt_back_pokes={shirt_back_pokes}, vneck_band_clipped={vneck_band_clipped}"
        )

    # Audit 0 UnderShorts/SkirtLining poke-through outside SkirtOuter (woman)
    skirt_pokes = 0
    if not is_male:
        bpy.context.view_layer.update()
        for check_obj in (undershorts_obj, skirt_lining_obj):
            for v in check_obj.data.vertices:
                if z_skirt_hem + 0.005 * s <= v.co.z <= z_hem - 0.006 * s:
                    ok, loc, nrm, _fi = skirt_obj.closest_point_on_mesh(v.co)
                    if ok and (v.co - loc).dot(nrm) > -0.001 * s:
                        skirt_pokes += 1
        if skirt_pokes > 0:
            raise RuntimeError(f"{out_stem}: skirt inner clearance audit failed! skirt_pokes={skirt_pokes}")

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
            "top_symmetry": sym_top,
            "bottom_symmetry": sym_bot,
            "vneck_intrusions": vneck_intrusions,
            "vneck_band_clipped": vneck_band_clipped,
            "shirt_back_pokes": shirt_back_pokes,
            "skirt_pokes": skirt_pokes,
        },
    }


def main() -> None:
    results = [
        build_autumn_academia_body("woman", "burgundy-sand"),
        build_autumn_academia_body("man", "burgundy-sand-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "burgundy-sand", "built": results}))


if __name__ == "__main__":
    main()
