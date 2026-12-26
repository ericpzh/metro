"""Dedicated Phase 2 High-Craft Authoring Script: Autumn Veins (slot: `street-rain`).

Translates BOTH Autumn Veins reference targets faithfully into Blender 5.3 + crisp 2048x2048
HoYoverse-style soft-cloth cel & knit/wool atlases (NO hats/headwear — hairstyles are modular):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-rain.blend` + `street-rain_atlas.png`
      * Cozy olive/moss-green long open knit cardigan coat with welded concentric sleeves,
        3-ring rounded deltoid shoulders, forearm-anchored ribbed cuffs, clean single-color
        double-walled interior (`OutlineTaper=1.0`), ribbed front placket, wooden buttons,
        and 3D sculpted patch pockets with leaf-chevron tabs
      * Cream scalloped-collar corset-laced inner dress with brown chest bow, sage V-gusset
        criss-cross lacing & waist bow, two-tier pleated sage-cream & ivory-ruffle skirt with
        golden maple-leaf hem patch
      * Sculpted sage-green & butter-cream striped knit scarf wrapped cleanly around neck
        (clearing chin & shoulders) with surface-snapped weight-transferred tails & 3D layered
        autumn maple leaves
      * Welded manifold warm taupe-grey opaque tights (`build_welded_bottoms`) + cocoa-brown
        autumn ankle boots with golden-tan side ribbon bows

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/street-rain-man.blend` + `street-rain-man_atlas.png`
      * Cozy warm oatmeal-beige open knit cardigan with welded concentric sleeves, chunky
        folded-back ribbed cardigan cuffs over ivory ribbed inner sweater cuffs, clean
        single-color double-walled interior, dark forest-green inner placket accent trim,
        wooden buttons, and 3D patch pockets
      * Ivory-cream vertical-ribbed V-neck knit sweater over olive-green collared shirt
      * Sculpted burnt-rust/terracotta knit scarf with golden-cream dashed stitches wrapped
        cleanly around neck, surface-snapped weight-transferred front & back tails, 3D layered
        maple leaves (front) and knitted fringe tips (back)
      * Welded manifold dark espresso-charcoal autumn trousers (`build_welded_bottoms`) with
        maple-leaf & dashed stitch shin accents and 3D rolled camel ankle cuffs + chunky
        cocoa-brown lace-up autumn ankle boots

Run via:
  blender --background --factory-startup --python blender/anime-people/outfits/build_street_rain.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-rain.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-rain-man.blend
  npm run blender:export-outfit -- --outfit street-rain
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


# -----------------------------------------------------------------------------
# Reference-Matched Autumn Veins Color Palettes (Female & Male)
# -----------------------------------------------------------------------------

PAL_F = {
    # Moss / olive-green cozy wool cardigan
    "coat_lit": hex_rgb("#869B69"),
    "coat_mid": hex_rgb("#6E8354"),
    "coat_shd": hex_rgb("#4D5F3A"),
    "coat_rib": hex_rgb("#627649"),
    "coat_in":  hex_rgb("#586A42"),
    "coat_ink": hex_rgb("#26301C"),
    "btn_mid":  hex_rgb("#6F4B32"),
    "btn_hi":   hex_rgb("#8F6445"),
    "btn_ink":  hex_rgb("#2F1E12"),
    # Sage-green & butter-cream striped knit scarf
    "scarf_lit": hex_rgb("#A9CB86"),
    "scarf_mid": hex_rgb("#8EB36C"),
    "scarf_shd": hex_rgb("#648548"),
    "scarf_str": hex_rgb("#EFE5A6"),
    "scarf_tip": hex_rgb("#DFBF70"),
    "scarf_ink": hex_rgb("#354724"),
    # Autumn maple leaves (coral-terracotta + golden-amber)
    "leaf_a_lit": hex_rgb("#E38867"),
    "leaf_a_mid": hex_rgb("#D26D4F"),
    "leaf_a_shd": hex_rgb("#A64C34"),
    "leaf_b_lit": hex_rgb("#F3CA80"),
    "leaf_b_mid": hex_rgb("#E3AE5E"),
    "leaf_b_shd": hex_rgb("#BA8239"),
    "leaf_ink":   hex_rgb("#5E321C"),
    # Cream scalloped-collar corset dress + two-tier sage/ivory skirt
    "dress_lit":  hex_rgb("#FAF6EA"),
    "dress_mid":  hex_rgb("#EDE6D2"),
    "dress_shd":  hex_rgb("#CEC4A8"),
    "dress_ink":  hex_rgb("#59503E"),
    "gusset_mid": hex_rgb("#D5DC9E"),
    "gusset_shd": hex_rgb("#B3BC7E"),
    "collar_lit": hex_rgb("#F7ECA9"),
    "collar_mid": hex_rgb("#EAD88B"),
    "collar_shd": hex_rgb("#C9B467"),
    "bow_brn":    hex_rgb("#9A6842"),
    "bow_brn_s":  hex_rgb("#6F472B"),
    "skirt_lit":  hex_rgb("#E5EAB9"),
    "skirt_mid":  hex_rgb("#D2DAA0"),
    "skirt_shd":  hex_rgb("#ABB577"),
    "skirt_ink":  hex_rgb("#565E38"),
    "petti_lit":  hex_rgb("#FAF7EE"),
    "petti_mid":  hex_rgb("#EFEADE"),
    "petti_shd":  hex_rgb("#CEC6B4"),
    # Warm taupe-grey opaque tights
    "tight_lit":  hex_rgb("#B5ACA4"),
    "tight_mid":  hex_rgb("#9B928A"),
    "tight_shd":  hex_rgb("#756D66"),
    "tight_ink":  hex_rgb("#48423D"),
    # Cocoa-brown autumn ankle boots + golden-tan side ribbons
    "boot_lit":   hex_rgb("#846557"),
    "boot_mid":   hex_rgb("#6C5044"),
    "boot_shd":   hex_rgb("#4C362D"),
    "boot_sole":  hex_rgb("#392720"),
    "boot_ink":   hex_rgb("#231712"),
    "boot_rib":   hex_rgb("#E2BA78"),
}

PAL_M = {
    # Warm oatmeal-beige chunky wool cardigan
    "coat_lit": hex_rgb("#EBE3C7"),
    "coat_mid": hex_rgb("#D8CCA8"),
    "coat_shd": hex_rgb("#B3A37C"),
    "coat_rib": hex_rgb("#C8B98E"),
    "coat_in":  hex_rgb("#BCA980"),
    "coat_ink": hex_rgb("#4A3F2B"),
    "btn_mid":  hex_rgb("#6D4A31"),
    "btn_hi":   hex_rgb("#8D6244"),
    "btn_ink":  hex_rgb("#2E1D11"),
    # Forest/moss-green inner cardigan edge trim & collared shirt
    "trim_lit": hex_rgb("#73915B"),
    "trim_mid": hex_rgb("#597546"),
    "trim_shd": hex_rgb("#3E5430"),
    "trim_ink": hex_rgb("#23311B"),
    # Ivory-cream cable-rib V-neck inner sweater + inner wrist cuff
    "swtr_lit": hex_rgb("#F6F1E3"),
    "swtr_mid": hex_rgb("#E8E0CC"),
    "swtr_shd": hex_rgb("#C9BEA4"),
    "swtr_ink": hex_rgb("#665B47"),
    # Burnt-rust / maple-red knit scarf with cream dashed stitches
    "scarf_lit": hex_rgb("#E17B54"),
    "scarf_mid": hex_rgb("#C85D3B"),
    "scarf_shd": hex_rgb("#953D24"),
    "scarf_str": hex_rgb("#F2DD9E"),
    "scarf_tip": hex_rgb("#B24A2E"),
    "scarf_ink": hex_rgb("#522114"),
    # Layered autumn maple leaves (coral-orange + golden star center; deep maple red)
    "leaf_a_lit": hex_rgb("#EE8B62"),
    "leaf_a_mid": hex_rgb("#DB6D48"),
    "leaf_a_shd": hex_rgb("#AC472A"),
    "leaf_b_lit": hex_rgb("#C85337"),
    "leaf_b_mid": hex_rgb("#AE3F28"),
    "leaf_b_shd": hex_rgb("#7E2918"),
    "leaf_star":  hex_rgb("#F2DC96"),
    "leaf_ink":   hex_rgb("#4B1D10"),
    # Dark espresso-charcoal wool trousers + rolled camel cuff
    "pant_lit":   hex_rgb("#544B48"),
    "pant_mid":   hex_rgb("#3C3533"),
    "pant_shd":   hex_rgb("#282321"),
    "pant_ink":   hex_rgb("#161312"),
    "cuff_lit":   hex_rgb("#E0CCA6"),
    "cuff_mid":   hex_rgb("#C9B289"),
    "cuff_shd":   hex_rgb("#9E8762"),
    "pant_leaf":  hex_rgb("#8C4B36"),
    # Chunky cocoa-chestnut lace-up autumn boots
    "boot_lit":   hex_rgb("#946D5E"),
    "boot_mid":   hex_rgb("#785649"),
    "boot_shd":   hex_rgb("#543A30"),
    "boot_sole":  hex_rgb("#3C2821"),
    "boot_ink":   hex_rgb("#241712"),
    "boot_lace":  hex_rgb("#E8D6B3"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives ribbed sleeves (430x983 px) & bottoms (594x635 px) ~1:1 texels!
ZONE_COAT      = ((0.00, 1.00), (0.68, 1.00))
ZONE_SLEEVE    = ((0.00, 0.42), (0.20, 0.68))
ZONE_BOOT      = ((0.00, 0.42), (0.00, 0.20))
ZONE_SCARF     = ((0.42, 0.64), (0.57, 0.68))
ZONE_INNER_TOP = ((0.64, 0.84), (0.57, 0.68))
ZONE_POCKET    = ((0.84, 1.00), (0.57, 0.68))
ZONE_SKIRT     = ((0.42, 0.78), (0.43, 0.57))
ZONE_LEAF      = ((0.78, 0.86), (0.43, 0.57))
ZONE_TRIM      = ((0.86, 0.92), (0.43, 0.57))
ZONE_NECK_SKIN = ((0.92, 0.96), (0.43, 0.57))
ZONE_COAT_IN   = ((0.96, 1.00), (0.50, 0.57))
ZONE_SKIRT_IN  = ((0.96, 1.00), (0.43, 0.50))
ZONE_PELVIS    = ((0.42, 1.00), (0.31, 0.43))
ZONE_BOTTOM    = ((0.42, 1.00), (0.00, 0.31))

# Sub-zones inside ZONE_LEAF and ZONE_TRIM
ZONE_LEAF_A    = ((0.78, 0.86), (0.50, 0.57))
ZONE_LEAF_B    = ((0.78, 0.86), (0.43, 0.50))
ZONE_TRIM_A    = ((0.86, 0.92), (0.535, 0.57))  # F: yellow scalloped collar / M: olive shirt collar
ZONE_TRIM_B    = ((0.86, 0.92), (0.500, 0.535))  # F: brown chest bow / M: dark-green inner trim
ZONE_TRIM_C    = ((0.86, 0.92), (0.465, 0.500))  # F: golden-tan boot ribbon / M: wooden buttons
ZONE_TRIM_D    = ((0.86, 0.92), (0.430, 0.465))  # F: crisp ivory-cream corset waist bow / M: ivory accent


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


def _maple_leaf_sdf(lx: np.ndarray, ly: np.ndarray) -> np.ndarray:
    """Plump, broad-lobed HoYoverse anime autumn maple leaf signed distance in [-1, 1]^2 space."""
    ang = np.arctan2(ly, lx)
    rad = np.sqrt(lx * lx + ly * ly)
    # 5 plump broad maple lobes (high base radius 0.73 + gentle 0.21 lobe undulation — never skinny starfish!)
    a5 = 5.0 * (ang - math.pi * 0.5)
    lobe = 0.73 + 0.21 * np.cos(a5) + 0.035 * np.cos(2.0 * a5)
    # Slightly fuller upper-center lobe & gently rounded lower base
    lobe = lobe + 0.06 * np.maximum(0.0, np.sin(ang)) - 0.08 * np.maximum(0.0, -np.sin(ang)) ** 2.0
    d_body = rad - lobe
    # Short cute stem at bottom
    d_stem = _sd_segment(lx, ly, 0.0, -0.52, 0.0, -0.94) - 0.068
    return np.minimum(d_body, d_stem)


def _paint_maple_graphic(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    su: float,
    sv: float,
    col_lit: tuple[float, float, float],
    col_mid: tuple[float, float, float],
    col_shd: tuple[float, float, float],
    col_ink: tuple[float, float, float],
    star_center: tuple[float, float, float] | None = None,
    tilt_deg: float = 0.0,
) -> None:
    lx0 = (u - cx) / max(1e-5, su)
    ly0 = (v - cy) / max(1e-5, sv)
    tr = math.radians(tilt_deg)
    ct, st = math.cos(tr), math.sin(tr)
    lx = lx0 * ct + ly0 * st
    ly = -lx0 * st + ly0 * ct
    d = _maple_leaf_sdf(lx, ly)
    aa = 0.03
    in_leaf = 1.0 - smoothstep(-aa, aa, d)
    blend_rgb(buf, in_leaf, col_mid)
    # Soft gradient highlight toward upper lobe, shade toward base
    hi_m = smoothstep(-0.2, 0.75, ly) * in_leaf * 0.58
    sh_m = smoothstep(0.15, -0.65, ly) * in_leaf * 0.55
    blend_rgb(buf, hi_m, col_lit)
    blend_rgb(buf, sh_m, col_shd)
    # Subtle central veins
    for ang_d in (90.0, 20.0, 160.0, -45.0, -135.0):
        ar = math.radians(ang_d)
        dv = _sd_segment(lx, ly, 0.0, -0.10, 0.52 * math.cos(ar), 0.52 * math.sin(ar))
        blend_rgb(buf, (1.0 - smoothstep(0.016, 0.036, dv)) * in_leaf * 0.52, col_ink)
    if star_center is not None:
        d_st = _maple_leaf_sdf(lx * 2.15, ly * 2.15)
        blend_rgb(buf, (1.0 - smoothstep(-0.04, 0.04, d_st)) * in_leaf, star_center)
    # Crisp dark ink outline
    ink_m = (1.0 - smoothstep(0.015, 0.075, np.abs(d)))
    blend_rgb(buf, ink_m * 0.88, col_ink)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Autumn Veins Soft-Knit & Wool Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_rain_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Autumn Veins soft-wool & knit cel atlas."""
    half = size // 2
    P = PAL_M if is_male else PAL_F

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
    # ZONE 1: Cozy Knit Cardigan Coat Body
    # u=0/1 back center, u=0.25 Right (-X), u=0.50 Front opening center, u=0.75 Left (+X)
    # Right placket lies on u in [0.40, 0.46]; Left placket lies on u in [0.54, 0.60]
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COAT)
    sub[..., :3] = P["coat_mid"]
    sub[..., 3] = 1.0

    # Broad soft wool form lighting (warm upper shoulder/chest lift + side/underarm depth)
    upper_sheen = smoothstep(0.32, 0.90, v) * (
        0.75 * (1.0 - smoothstep(0.08, 0.30, np.abs(u - 0.50)))
        + 0.65 * (1.0 - smoothstep(0.06, 0.26, np.minimum(u, 1.0 - u)))
    )
    blend_rgb(sub, np.clip(upper_sheen, 0.0, 1.0) * 0.52, P["coat_lit"])
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.11, side_dist)) * smoothstep(0.10, 0.28, v) * 0.45, P["coat_shd"])

    # Soft scarf contact shadow across upper chest & back shoulders
    scarf_ao = smoothstep(0.76, 0.94, v) * 0.46
    blend_rgb(sub, scarf_ao, P["coat_shd"])

    # Cozy vertical wool knit panel seams / broad rib channels down cardigan body
    for u_ch in (0.09, 0.17, 0.33, 0.67, 0.83, 0.91):
        d_ch = np.abs(u - u_ch)
        in_body = smoothstep(0.105, 0.125, v) * (1.0 - smoothstep(0.88, 0.95, v))
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, d_ch)) * in_body * 0.36, P["coat_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.008, np.abs(u - (u_ch + 0.007)))) * in_body * 0.22, P["coat_lit"])

    # Soft pocket contact shadow on lower front flanks
    for p_cx in (0.34, 0.66):
        d_pao = _sd_polygon(u, v, [(p_cx - 0.055, 0.115), (p_cx + 0.055, 0.115), (p_cx + 0.052, 0.31), (p_cx - 0.052, 0.31)])
        blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.022, d_pao)) * 0.42, P["coat_shd"])

    # HoYoverse cel-fold wool drape creases (armpit diagonals, waist movement, lower coat sway)
    paint_cel_fold(sub, u, v, (0.28, 0.72), (0.33, 0.62), (0.39, 0.52),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=P["coat_ink"])
    paint_cel_fold(sub, u, v, (0.72, 0.72), (0.67, 0.62), (0.61, 0.52),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.58,
                   ink_rgb=P["coat_ink"])
    # Back vertical drape & shoulder-blade creases
    paint_cel_fold(sub, u, v, (0.20, 0.68), (0.15, 0.52), (0.11, 0.24),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=P["coat_ink"])
    paint_cel_fold(sub, u, v, (0.80, 0.68), (0.85, 0.52), (0.89, 0.24),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=P["coat_ink"])
    # Soft lower hem vertical drape flutes
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.105, v_top=0.34, num_pleats=10 if not is_male else 8, phase_offset=0.3,
        shadow_strength=0.36, highlight_strength=0.25, ink_rgb=P["coat_ink"],
        shadow_tint=(0.72, 0.72, 0.76), highlight_tint=(1.10, 1.10, 1.12), ink_strength=0.38,
    )

    # Thick Horizontal Ribbed Knit Bottom Hem Band (v in [0.00, rib_v_top])
    rib_v_top = 0.102 if not is_male else 0.125
    in_hem = 1.0 - smoothstep(rib_v_top - 0.003, rib_v_top + 0.003, v)
    blend_rgb(sub, in_hem, P["coat_rib"])
    hem_wave = np.cos(u * 38.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, hem_wave) * in_hem * 0.30, P["coat_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.82, hem_wave) * in_hem * 0.40, P["coat_shd"])
    blend_rgb(sub, smoothstep(-0.86, -0.98, hem_wave) * in_hem * 0.48, P["coat_ink"])
    # Subtle soft seam above bottom rib (never a heavy black bar!)
    blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, np.abs(v - rib_v_top))) * 0.62, P["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0055, v)) * 0.65, P["coat_ink"])

    # Thick Vertical Ribbed Knit Front Plackets along BOTH open cardigan edges!
    # Right placket u in [0.398, 0.460], Left placket u in [0.540, 0.602]
    r_plack = smoothstep(0.395, 0.401, u) * (1.0 - smoothstep(0.459, 0.465, u))
    l_plack = smoothstep(0.535, 0.541, u) * (1.0 - smoothstep(0.599, 0.605, u))
    plack = np.maximum(r_plack, l_plack)
    blend_rgb(sub, plack, P["coat_rib"])
    p_rib = np.cos(v * 34.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, p_rib) * plack * 0.24, P["coat_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.82, p_rib) * plack * 0.34, P["coat_shd"])
    blend_rgb(sub, smoothstep(-0.86, -0.98, p_rib) * plack * 0.42, P["coat_ink"])
    # Crisp placket seam boundaries
    for u_edge in (0.398, 0.456, 0.544, 0.602):
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, np.abs(u - u_edge))) * 0.65, P["coat_ink"])

    # Warm wooden cardigan buttons along Left placket (u ~ 0.570, viewer's right!)
    btn_vs = (0.21, 0.37, 0.53, 0.69) if not is_male else (0.24, 0.41, 0.58)
    for bv in btn_vs:
        db = np.sqrt(((u - 0.570) / 0.0115) ** 2 + ((v - bv) / 0.0165) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.92, 1.15, db), P["btn_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.75, 0.92, db), P["btn_mid"])
        # Button rim & upper highlight
        dhi = np.sqrt(((u - 0.567) / 0.005) ** 2 + ((v - (bv + 0.005)) / 0.007) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.6, 1.0, dhi)) * 0.65, P["btn_hi"])
        # Two tiny dark thread holes
        for hx in (-0.0032, 0.0032):
            dh = np.sqrt(((u - (0.570 + hx)) / 0.0018) ** 2 + ((v - bv) / 0.0026) ** 2)
            blend_rgb(sub, 1.0 - smoothstep(0.7, 1.1, dh), P["btn_ink"])

    # Cozy wool micro-weave & knit grain
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=190.0, weave_freq_v=160.0, fleece_mottle=0.016, seed=101)

    # =========================================================================
    # ZONE 2: Welded Knit Sleeves + Ribbed Cuffs (Male has folded oatmeal cuff + ivory inner cuff!)
    # u=0.50 outer arm; v=0.00 wrist -> v=1.00 shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = P["coat_mid"]
    sub[..., 3] = 1.0

    # Broad outer sheen & inner-arm shadow
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.85, v) * 0.45, P["coat_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * 0.52, P["coat_shd"])

    # Subtle vertical knit ribbing channels along cardigan sleeve body
    cuff_v_top = 0.165 if not is_male else 0.265
    in_slv_body = smoothstep(cuff_v_top - 0.005, cuff_v_top + 0.008, v)
    slv_rib = np.cos(u * 14.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.40, 0.92, slv_rib) * in_slv_body * 0.18, P["coat_lit"])
    blend_rgb(sub, smoothstep(-0.45, -0.92, slv_rib) * in_slv_body * 0.24, P["coat_shd"])

    # Soft elbow compression V-folds + forearm knit gather folds
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.21, 0.54), (0.35, 0.49),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=P["coat_ink"])
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.79, 0.54), (0.65, 0.49),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=P["coat_ink"])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=cuff_v_top, v_top=cuff_v_top + 0.18, num_pleats=8, phase_offset=0.25,
        shadow_strength=0.45, highlight_strength=0.30, ink_rgb=P["coat_ink"],
        shadow_tint=(0.72, 0.72, 0.77), highlight_tint=(1.10, 1.10, 1.12), ink_strength=0.46,
    )

    if not is_male:
        # Female: Cozy thick olive ribbed cardigan wrist cuff (v in [0.00, 0.165])
        in_cuff = 1.0 - smoothstep(0.160, 0.168, v)
        blend_rgb(sub, in_cuff, P["coat_rib"])
        cw = np.cos(u * 18.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.12, 0.85, cw) * in_cuff * 0.34, P["coat_lit"])
        blend_rgb(sub, smoothstep(-0.12, -0.80, cw) * in_cuff * 0.48, P["coat_shd"])
        blend_rgb(sub, smoothstep(-0.84, -0.98, cw) * in_cuff * 0.72, P["coat_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.165)), P["coat_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.012, v), P["coat_ink"])
    else:
        # Male: Iconic folded-back chunky oatmeal cardigan cuff (v in [0.125, 0.265])
        #       + snug ivory-cream ribbed inner sweater cuff peeking below (v in [0.00, 0.125])!
        in_fold_cuff = smoothstep(0.122, 0.128, v) * (1.0 - smoothstep(0.261, 0.269, v))
        blend_rgb(sub, in_fold_cuff, P["coat_rib"])
        cw1 = np.cos(u * 16.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.10, 0.85, cw1) * in_fold_cuff * 0.32, P["coat_lit"])
        blend_rgb(sub, smoothstep(-0.12, -0.82, cw1) * in_fold_cuff * 0.50, P["coat_shd"])
        blend_rgb(sub, smoothstep(-0.84, -0.98, cw1) * in_fold_cuff * 0.72, P["coat_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.265)), P["coat_ink"])

        in_inner_cuff = 1.0 - smoothstep(0.122, 0.128, v)
        blend_rgb(sub, in_inner_cuff, P["swtr_mid"])
        cw2 = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.12, 0.85, cw2) * in_inner_cuff * 0.30, P["swtr_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, cw2) * in_inner_cuff * 0.42, P["swtr_shd"])
        blend_rgb(sub, smoothstep(-0.85, -0.98, cw2) * in_inner_cuff * 0.56, P["swtr_ink"])
        # Contact shadow under folded cardigan cuff
        blend_rgb(sub, smoothstep(0.085, 0.125, v) * in_inner_cuff * 0.52, P["swtr_shd"])
        blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.125)), P["coat_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.012, v), P["swtr_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.014, seed=107)

    # =========================================================================
    # ZONE 3: Signature Cozy Knit Scarf (u=lengthwise wrap / v=across width)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SCARF)
    sub[..., :3] = P["scarf_mid"]
    sub[..., 3] = 1.0
    if not is_male:
        # Female: Fresh sage-green scarf with crisp lengthwise butter-cream knit stripes + golden gradient toward tip!
        tip_grad = smoothstep(0.68, 0.98, u)
        blend_rgb(sub, tip_grad * 0.72, P["scarf_tip"])
        # 4 lengthwise butter-cream knit stripes along scarf width (v)
        for sv_c in (0.16, 0.38, 0.62, 0.84):
            d_st = np.abs(v - sv_c)
            blend_rgb(sub, 1.0 - smoothstep(0.042, 0.056, d_st), P["scarf_str"])
        # Soft highlight crest along center & dark shadow on edges
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.42, np.abs(v - 0.50))) * 0.25, P["scarf_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.12, np.minimum(v, 1.0 - v))) * 0.45, P["scarf_shd"])
    else:
        # Male: Warm burnt-rust terracotta knit scarf with crisp discrete golden-cream dashed stitches (`- - -`)!
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.40, np.abs(v - 0.50))) * 0.40, P["scarf_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.16, np.minimum(v, 1.0 - v))) * 0.52, P["scarf_shd"])
        # Aspect-corrected discrete rounded dashes (clear rust gaps between every golden-cream stitch!)
        for k in range(8):
            ua = 0.035 + k * 0.122
            ub = ua + 0.056
            du_seg = np.maximum(0.0, np.maximum(ua - u, u - ub))
            dv_seg = np.abs(v - 0.50)
            dd_rect = np.sqrt((du_seg / 0.014) ** 2 + (dv_seg / 0.046) ** 2)
            blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, dd_rect), P["scarf_str"])
        # Subtle contrasting warm dark band near lower edge
        blend_rgb(sub, smoothstep(0.02, 0.06, v) * (1.0 - smoothstep(0.12, 0.16, v)) * 0.48, P["scarf_shd"])

    # Plush folded knit wrap creases across scarf
    for pu in (0.20, 0.48, 0.76):
        paint_cel_fold(sub, u, v, (pu - 0.08, 0.12), (pu, 0.50), (pu + 0.07, 0.88),
                       shadow_width=0.045, highlight_width=0.032, ink_width=0.0045,
                       shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.52,
                       ink_rgb=P["scarf_ink"])
    # Crisp edge stitch line along scarf borders
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.minimum(v, 1.0 - v))) * 0.65, P["scarf_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.028, weave_freq_u=95.0, weave_freq_v=55.0, fleece_mottle=0.018, seed=113)

    # =========================================================================
    # ZONE 4: Inner Garment (Female: Cream Corset-Laced Dress Bodice / Male: Ivory V-Neck Knit Sweater)
    # u=0.50 front center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TOP)
    if not is_male:
        sub[..., :3] = P["dress_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.32, np.abs(u - 0.50))) * smoothstep(0.25, 0.90, v) * 0.55, P["dress_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.20, np.minimum(u, 1.0 - u))) * 0.45, P["dress_shd"])
        # Pointed inverted-V pale sage-green corset gusset panel spanning lower bodice (v in [0.02, 0.54])!
        d_gus = _sd_polygon(u, v, [(0.34, 0.00), (0.66, 0.00), (0.50, 0.56)])
        in_gus = 1.0 - smoothstep(-0.006, 0.008, d_gus)
        blend_rgb(sub, in_gus, P["gusset_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(d_gus))) * 0.72, P["dress_ink"])
        # Three full crisp criss-cross ivory corset lacings (`X X X`) visible cleanly above the skirt tier!
        for lv0, lv1, hw in ((0.06, 0.19, 0.118), (0.19, 0.32, 0.092), (0.32, 0.44, 0.065)):
            dx1 = _sd_segment(u, v, 0.50 - hw, lv0, 0.50 + hw, lv1)
            dx2 = _sd_segment(u, v, 0.50 + hw, lv0, 0.50 - hw, lv1)
            d_x = np.minimum(dx1, dx2)
            blend_rgb(sub, 1.0 - smoothstep(0.013, 0.021, d_x), P["dress_ink"])
            blend_rgb(sub, 1.0 - smoothstep(0.007, 0.013, d_x), P["dress_lit"])
        # Crisp hem stitch at bottom of cream corset bodice panel
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, v)) * 0.65, P["dress_ink"])
        # Soft bodice vertical princess seams
        for su_p in (0.34, 0.66):
            paint_seam_line(sub, u, v, (su_p, 0.92), (su_p + (0.02 if su_p < 0.5 else -0.02), 0.50), (su_p, 0.06),
                            width=0.0035, ink_rgb=P["dress_ink"], ink_strength=0.52)
        apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=90.0, weave_freq_v=80.0, fleece_mottle=0.010, seed=121)
    else:
        sub[..., :3] = P["swtr_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.90, v) * 0.52, P["swtr_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.45, P["swtr_shd"])
        # Chunky vertical knit sweater ribs (soft cel contrast)
        rib_w = np.cos(u * 14.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.18, 0.85, rib_w) * 0.22, P["swtr_lit"])
        blend_rgb(sub, smoothstep(-0.22, -0.85, rib_w) * 0.28, P["swtr_shd"])
        blend_rgb(sub, smoothstep(-0.88, -0.98, rib_w) * 0.36, P["swtr_ink"])
        # Crisp V-neck knit ribbed collar trim around upper front V (v in [0.64, 0.98])
        d_vn1 = _sd_segment(u, v, 0.33, 0.98, 0.50, 0.65)
        d_vn2 = _sd_segment(u, v, 0.67, 0.98, 0.50, 0.65)
        d_vn = np.minimum(d_vn1, d_vn2)
        blend_rgb(sub, 1.0 - smoothstep(0.028, 0.038, d_vn), P["swtr_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(d_vn - 0.030))) * 0.68, P["swtr_ink"])
        # Olive-green collared shirt peeking cleanly inside the V-neck apex!
        d_in_v = _sd_polygon(u, v, [(0.36, 1.00), (0.64, 1.00), (0.50, 0.69)])
        blend_rgb(sub, 1.0 - smoothstep(-0.005, 0.006, d_in_v), P["trim_mid"])
        # Horizontal ribbed sweater waistband hem (v in [0.00, 0.16])
        in_sw_hem = 1.0 - smoothstep(0.155, 0.165, v)
        blend_rgb(sub, in_sw_hem, P["swtr_shd"])
        blend_rgb(sub, smoothstep(0.15, 0.85, np.cos(u * 22.0 * math.pi * 2.0)) * in_sw_hem * 0.45, P["swtr_lit"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.160)), P["swtr_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=95.0, weave_freq_v=85.0, fleece_mottle=0.012, seed=125)

    # =========================================================================
    # ZONE 5: 3D Sculpted Cardigan Patch Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = P["coat_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.44, np.abs(u - 0.50))) * smoothstep(0.20, 0.82, v) * 0.45, P["coat_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * 0.48, P["coat_shd"])
    # Ribbed top cuff trim on patch pocket (v in [0.76, 1.00])
    in_ptop = smoothstep(0.75, 0.78, v)
    blend_rgb(sub, in_ptop, P["coat_rib"])
    pw = np.cos(u * 12.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.85, pw) * in_ptop * 0.48, P["coat_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.76)), P["coat_ink"])
    # Pocket stitched perimeter border
    edge_d = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.055, edge_d)) * 0.82, P["coat_ink"])
    if not is_male:
        # Cute inverted-V folded leaf chevron tab stitched on center of female pocket!
        d_tab = np.minimum(
            _sd_segment(u, v, 0.36, 0.44, 0.50, 0.62),
            _sd_segment(u, v, 0.64, 0.44, 0.50, 0.62),
        )
        blend_rgb(sub, 1.0 - smoothstep(0.024, 0.042, d_tab), P["coat_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.010, 0.024, d_tab), P["coat_lit"])
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=60.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=131)

    # =========================================================================
    # ZONE 6: Female Two-Tier Autumn Skirt (v in [0.00, 0.36] ivory ruffled petticoat,
    #         v in [0.36, 1.00] sage-cream pleated upper tier + golden maple-leaf patch!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    if not is_male:
        sub[..., :3] = P["skirt_mid"]
        sub[..., 3] = 1.0
        # Soft vertical pleated flutes across the sage-cream A-line skirt
        pl_w = np.cos(u * 14.0 * math.pi * 2.0 + 0.35 * np.sin(u * 4.0 * math.pi))
        in_up = smoothstep(0.34, 0.37, v)
        blend_rgb(sub, smoothstep(0.15, 0.85, pl_w) * in_up * 0.46, P["skirt_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, pl_w) * in_up * 0.52, P["skirt_shd"])
        blend_rgb(sub, smoothstep(-0.86, -0.98, pl_w) * in_up * 0.62, P["skirt_ink"])
        # Subtle horizontal stitched tier seam band across mid-skirt (v ~ 0.72) & crisp sage hem (v ~ 0.385)
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.72))) * in_up * 0.45, P["skirt_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.385))) * in_up * 0.62, P["skirt_ink"])
        # Maple-leaf skirt patch redacted to clean base sage-cream pleated skirt!
        # Lower ivory-cream ruffled petticoat band (v in [0.00, 0.36])
        in_pet = 1.0 - smoothstep(0.35, 0.37, v)
        blend_rgb(sub, in_pet, P["petti_mid"])
        # Soft overhang shadow cast by sage tier onto petticoat
        blend_rgb(sub, smoothstep(0.24, 0.36, v) * in_pet * 0.65, P["petti_shd"])
        # Fine ruffled vertical gathers along ivory petticoat
        rf_w = np.cos(u * 26.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, rf_w) * in_pet * 0.42, P["petti_lit"])
        blend_rgb(sub, smoothstep(-0.18, -0.85, rf_w) * in_pet * 0.48, P["petti_shd"])
        blend_rgb(sub, smoothstep(-0.86, -0.98, rf_w) * in_pet * 0.58, P["dress_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, v)) * 0.78, P["dress_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=130.0, weave_freq_v=70.0, fleece_mottle=0.012, seed=139)
    else:
        # Male: Olive-green inner plaid/striped accent hem strip!
        sub[..., :3] = P["trim_mid"]
        sub[..., 3] = 1.0
        pl_s = np.cos(u * 18.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.25, 0.88, pl_s) * 0.40, P["trim_lit"])
        blend_rgb(sub, smoothstep(-0.25, -0.88, pl_s) * 0.50, P["trim_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, np.abs(v - 0.16))) * 0.72, P["coat_lit"])
        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=90.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=141)

    # =========================================================================
    # ZONE 7: Sculpted 3D Maple Leaves (Leaf A upper, Leaf B lower)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LEAF_A)
    sub[..., :3] = P["leaf_a_mid"]
    sub[..., 3] = 1.0
    _paint_maple_graphic(
        sub, u, v, cx=0.50, cy=0.50, su=0.44, sv=0.44,
        col_lit=P["leaf_a_lit"], col_mid=P["leaf_a_mid"], col_shd=P["leaf_a_shd"], col_ink=P["leaf_ink"],
        star_center=(P["leaf_star"] if is_male else None),
    )

    sub, u, v = zone_slice(ZONE_LEAF_B)
    sub[..., :3] = P["leaf_b_mid"]
    sub[..., 3] = 1.0
    _paint_maple_graphic(
        sub, u, v, cx=0.50, cy=0.50, su=0.44, sv=0.44,
        col_lit=P["leaf_b_lit"], col_mid=P["leaf_b_mid"], col_shd=P["leaf_b_shd"], col_ink=P["leaf_ink"],
    )

    # =========================================================================
    # ZONE 8: Trim Accents (Collars, Bows, Ribbons, Buttons, Green Placket Trim)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TRIM_A)
    if not is_male:
        # Pale butter-cream scalloped Peter-Pan collar!
        sub[..., :3] = P["collar_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.50, P["collar_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.25, v)) * 0.45, P["collar_shd"])
        sc_w = np.cos(u * 10.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.78, -0.96, sc_w) * (1.0 - smoothstep(0.15, 0.45, v)) * 0.55, P["dress_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, v)) * 0.72, P["dress_ink"])
    else:
        # Olive-green collared shirt neck!
        sub[..., :3] = P["trim_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, smoothstep(0.30, 0.85, v) * 0.45, P["trim_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.28, v)) * 0.52, P["trim_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, v)) * 0.78, P["trim_ink"])

    sub, u, v = zone_slice(ZONE_TRIM_B)
    if not is_male:
        # Warm chestnut-brown chest ribbon bow
        sub[..., :3] = P["bow_brn"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.52, P["bow_brn_s"])
    else:
        # Forest-green cardigan inner placket trim strip
        sub[..., :3] = P["trim_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.20, np.minimum(u, 1.0 - u))) * 0.55, P["trim_shd"])

    sub, u, v = zone_slice(ZONE_TRIM_C)
    if not is_male:
        # Warm golden-tan boot side ribbon bows
        sub[..., :3] = P["boot_rib"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.45, P["collar_shd"])
    else:
        # Warm wooden button 3D tone
        sub[..., :3] = P["btn_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, smoothstep(0.45, 0.90, v) * 0.55, P["btn_hi"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.25, v)) * 0.65, P["btn_ink"])

    sub, u, v = zone_slice(ZONE_TRIM_D)
    if not is_male:
        # Crisp ivory-cream corset waist ribbon bow (matches the white/cream corset lacing!)
        sub[..., :3] = P["dress_lit"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.06, 0.20, np.minimum(u, 1.0 - u))) * 0.42, P["dress_shd"])
    else:
        sub[..., :3] = P["swtr_lit"]
        sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 9: Matched Anime Neck Skin (median cheek sample) + Clean Coat & Skirt Interiors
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

    sub, u, v = zone_slice(ZONE_COAT_IN)
    # Clean uniform single-color coat interior (ZERO zebra striping or Z-fighting!)
    sub[..., :3] = P["coat_in"]
    sub[..., 3] = 1.0

    sub, u, v = zone_slice(ZONE_SKIRT_IN)
    # Clean uniform single-color ivory-cream petticoat interior (female) / trouser interior (male)
    sub[..., :3] = P["petti_mid"] if not is_male else P["pant_shd"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 10 & 11: Welded Bottoms (Female: Warm Taupe-Grey Tights / Male: Espresso Trousers + Camel Cuff)
    # =========================================================================
    if not is_male:
        sub, u, v = zone_slice(ZONE_PELVIS)
        sub[..., :3] = P["tight_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, np.abs(u - 0.50))) * 0.30, P["tight_shd"])

        sub, u, v = zone_slice(ZONE_BOTTOM)
        sub[..., :3] = P["tight_mid"]
        sub[..., 3] = 1.0
        # Soft matte stocking sheen down front shin/knee & inner-leg depth
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, np.abs(u - 0.74))) * smoothstep(0.08, 0.92, v) * 0.55, P["tight_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.52, P["tight_shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=180.0, weave_freq_v=200.0, fleece_mottle=0.008, seed=151)
    else:
        sub, u, v = zone_slice(ZONE_PELVIS)
        sub[..., :3] = P["pant_mid"]
        sub[..., 3] = 1.0
        hip_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37))) + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
        blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.50, P["pant_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v)) * 0.42, P["pant_shd"])
        paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.12), width=0.0032, ink_rgb=P["pant_ink"], ink_strength=0.78)
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.56,
                       ink_rgb=P["pant_ink"], shadow_tint=(0.66, 0.64, 0.68), highlight_tint=(1.18, 1.16, 1.16))
        paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                       shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.56,
                       ink_rgb=P["pant_ink"], shadow_tint=(0.66, 0.64, 0.68), highlight_tint=(1.18, 1.16, 1.16))
        apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=160.0, weave_freq_v=80.0, fleece_mottle=0.018, seed=157)

        sub, u, v = zone_slice(ZONE_BOTTOM)
        sub[..., :3] = P["pant_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * 0.58, P["pant_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.12, 0.90, v) * 0.56, P["pant_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.86, v) * 0.34, P["pant_lit"])
        # Outer & inner tailored trouser seam lines
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.50))) * 0.62, P["pant_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.68, P["pant_ink"])

        # Maple-leaf shin embroidery redacted to clean base dark espresso wool trousers!
        # Cream dashed hand-stitch accent above cuff (`- - - -`)
        for k in range(8):
            ua = 0.04 + k * 0.12
            dd = _sd_segment(u, v, ua, 0.155, ua + 0.065, 0.155)
            blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, dd)) * 0.72, P["cuff_lit"])

        # Soft natural trouser thigh, knee & lower-shin drape cel folds
        paint_cel_fold(sub, u, v, (0.94, 0.86), (0.82, 0.79), (0.68, 0.72),
                       shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                       ink_rgb=P["pant_ink"], shadow_tint=(0.66, 0.65, 0.69), highlight_tint=(1.18, 1.16, 1.16))
        paint_cel_fold(sub, u, v, (0.92, 0.52), (0.79, 0.49), (0.65, 0.46),
                       shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                       ink_rgb=P["pant_ink"], shadow_tint=(0.68, 0.67, 0.71), highlight_tint=(1.16, 1.15, 1.15))
        paint_cel_fold(sub, u, v, (0.08, 0.50), (0.24, 0.47), (0.42, 0.49),
                       shadow_width=0.040, highlight_width=0.028, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=P["pant_ink"], shadow_tint=(0.66, 0.65, 0.69), highlight_tint=(1.15, 1.14, 1.14))

        # Distinct 3D Rolled-Up Camel/Tan Autumn Trouser Cuff (v in [0.00, 0.115])!
        in_rcuff = 1.0 - smoothstep(0.111, 0.119, v)
        blend_rgb(sub, in_rcuff, P["cuff_mid"])
        blend_rgb(sub, smoothstep(0.055, 0.105, v) * in_rcuff * 0.42, P["cuff_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.050, v)) * in_rcuff * 0.52, P["cuff_shd"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.115)), P["pant_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), P["pant_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=150.0, weave_freq_v=175.0, fleece_mottle=0.020, seed=163)

    # =========================================================================
    # ZONE 12: Warm Cocoa-Brown Autumn Ankle Boots (u=0.50 front toe/vamp)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOOT)
    sub[..., :3] = P["boot_mid"]
    sub[..., 3] = 1.0

    # Soft suede/leather form shading (upper toe/vamp highlight + heel/inner shadow)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50))) * smoothstep(0.24, 0.72, v) * 0.52, P["boot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.48, P["boot_shd"])

    # Dark lug sole & stacked autumn boot welt (v in [0.00, 0.22])
    in_sole = 1.0 - smoothstep(0.20, 0.22, v)
    blend_rgb(sub, in_sole, P["boot_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.215)), P["boot_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.11))) * 0.45, P["boot_ink"])

    # Stitched toe cap & heel counter seams
    toe_cap = (1.0 - smoothstep(0.15, 0.18, np.abs(u - 0.50))) * smoothstep(0.22, 0.24, v) * (1.0 - smoothstep(0.46, 0.50, v))
    blend_rgb(sub, toe_cap * 0.22, P["boot_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.48))) * (1.0 - smoothstep(0.16, 0.20, np.abs(u - 0.50))) * 0.72, P["boot_ink"])

    if not is_male:
        # Female: Sleek mid-ankle autumn suede boot with vertical side seams & clean rolled top cuff
        for su_b in (0.25, 0.75):
            blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(u - su_b))) * smoothstep(0.22, 0.28, v) * 0.70, P["boot_ink"])
        # Top boot shaft hem + subtle cream lining lip
        blend_rgb(sub, smoothstep(0.88, 0.94, v) * 0.55, P["boot_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.025, 1.0 - v)) * 0.85, P["boot_ink"])
    else:
        # Male: Chunky lace-up autumn hiking/commuter boot with tan front laces & folded padded collar!
        tongue = (1.0 - smoothstep(0.09, 0.11, np.abs(u - 0.50))) * smoothstep(0.45, 0.50, v)
        blend_rgb(sub, tongue * 0.55, P["boot_shd"])
        for lv in (0.54, 0.64, 0.74, 0.84):
            dl1 = _sd_segment(u, v, 0.42, lv, 0.58, lv + 0.05)
            dl2 = _sd_segment(u, v, 0.58, lv, 0.42, lv + 0.05)
            d_l = np.minimum(dl1, dl2)
            blend_rgb(sub, 1.0 - smoothstep(0.014, 0.024, d_l), P["boot_ink"])
            blend_rgb(sub, 1.0 - smoothstep(0.007, 0.015, d_l), P["boot_lace"])
        # Folded cuff lip at top of boot shaft
        blend_rgb(sub, smoothstep(0.86, 0.92, v) * 0.45, P["boot_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.86))) * 0.78, P["boot_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=120.0, weave_freq_v=50.0, fleece_mottle=0.014, seed=173)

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
    taper_val: float = 0.15,
    ref_vec: Vector | None = None,
) -> bpy.types.Object:
    rings = []
    n = len(spine)
    ref_base = ref_vec if ref_vec is not None else Vector((0.0, 1.0, 0.0))
    for i, (pt, rad) in enumerate(zip(spine, rads)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        ref = ref_base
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


def build_scarf_ribbon_tail(
    name: str,
    spine: list[Vector],
    normals: list[Vector],
    half_widths: list[float],
    thicknesses: list[float],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.08,
) -> bpy.types.Object:
    """Build a thick, closed-section plush knitted scarf tail ribbon hugging a surface normal."""
    rings = []
    n = len(spine)
    nu = 14
    for i in range(n):
        pt = spine[i]
        nrm = normals[i].normalized()
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        side_ax = tang.cross(nrm)
        if side_ax.length_squared < 1e-8:
            side_ax = Vector((1.0, 0.0, 0.0))
        side_ax.normalize()
        n_ortho = side_ax.cross(tang).normalized()
        if n_ortho.dot(nrm) < 0.0:
            n_ortho = -n_ortho
        hw = half_widths[i]
        th = thicknesses[i]
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            # Rounded-rectangle plush knit cross-section
            ca = math.cos(a)
            sa = math.sin(a)
            sx = math.copysign(abs(ca) ** 0.72, ca) * hw
            sy = math.copysign(abs(sa) ** 0.78, sa) * th
            ring.append(pt + side_ax * sx + n_ortho * sy)
        rings.append(ring)

    # Note: scarf UV maps u along spine (lengthwise stripes) and v across ribbon width!
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    nv = len(rings)
    for iv in range(nv - 1):
        u0 = 0.38 + 0.60 * (iv / float(max(1, nv - 1)))
        u1 = 0.38 + 0.60 * ((iv + 1) / float(max(1, nv - 1)))
        for iu in range(nu):
            niu = (iu + 1) % nu
            # Map ribbon width symmetrically across v in [0, 1]
            v0 = 0.5 + 0.48 * math.cos(2.0 * math.pi * iu / float(nu))
            v1 = 0.5 + 0.48 * math.cos(2.0 * math.pi * niu / float(nu))
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u0, v1, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u1, v0, zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)
    # Cap both ends cleanly
    for end_idx, rev in ((0, True), (nv - 1, False)):
        c_pos = sum(rings[end_idx], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        u_end = 0.40 if end_idx == 0 else 0.96
        for iu in range(nu):
            niu = (iu + 1) % nu
            tri = (verts[end_idx][niu], verts[end_idx][iu], vc) if rev else (verts[end_idx][iu], verts[end_idx][niu], vc)
            f = bm.faces.new(tri)
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(u_end, 0.50, zone)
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


def build_maple_leaf_3d(
    name: str,
    center: Vector,
    normal: Vector,
    up_hint: Vector,
    radius: float,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    tilt_deg: float = 0.0,
) -> bpy.types.Object:
    """Build a crisp, beveled 3D 5-lobed autumn maple leaf medallion oriented along a cloth surface."""
    n_ax = normal.normalized()
    u_ax = (up_hint - n_ax * up_hint.dot(n_ax))
    if u_ax.length_squared < 1e-8:
        u_ax = Vector((0.0, 0.0, 1.0))
    u_ax.normalize()
    r_ax = u_ax.cross(n_ax).normalized()
    # Apply subtle tilt in plane
    tr = math.radians(tilt_deg)
    r_t = r_ax * math.cos(tr) + u_ax * math.sin(tr)
    u_t = -r_ax * math.sin(tr) + u_ax * math.cos(tr)

    n_rim = 30
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    front_c = bm.verts.new(center + n_ax * (thickness * 0.65))
    back_c = bm.verts.new(center - n_ax * (thickness * 0.45))

    front_ring = []
    back_ring = []
    uv_ring = []
    for i in range(n_rim):
        ang = 2.0 * math.pi * i / float(n_rim)
        a5 = 5.0 * (ang - math.pi * 0.5)
        lobe = 0.73 + 0.21 * math.cos(a5) + 0.035 * math.cos(2.0 * a5)
        lobe += 0.06 * max(0.0, math.sin(ang)) - 0.08 * (max(0.0, -math.sin(ang)) ** 2.0)
        lx = math.cos(ang) * lobe
        ly = math.sin(ang) * lobe
        p_base = center + r_t * (lx * radius) + u_t * (ly * radius)
        # Gentle organic cup curve so leaf feels sculpted, not flat cardboard
        cup = -0.14 * thickness * (lobe ** 2)
        front_ring.append(bm.verts.new(p_base + n_ax * (thickness * 0.45 + cup)))
        back_ring.append(bm.verts.new(p_base - n_ax * (thickness * 0.45 - cup)))
        uv_ring.append((0.50 + 0.44 * lx, 0.50 + 0.44 * ly))

    uv_c = zone_uv(0.50, 0.50, zone)
    for i in range(n_rim):
        ni = (i + 1) % n_rim
        uv0 = zone_uv(*uv_ring[i], zone)
        uv1 = zone_uv(*uv_ring[ni], zone)
        # Front face
        f1 = bm.faces.new((front_c, front_ring[i], front_ring[ni]))
        for loop, uv in zip(f1.loops, (uv_c, uv0, uv1)):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.85)
        # Back face
        f2 = bm.faces.new((back_c, back_ring[ni], back_ring[i]))
        for loop, uv in zip(f2.loops, (uv_c, uv1, uv0)):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.85)
        # Rim bevel edge
        f3 = bm.faces.new((front_ring[ni], front_ring[i], back_ring[i], back_ring[ni]))
        for loop, uv in zip(f3.loops, (uv1, uv0, uv0, uv1)):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 0.85)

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
# Main Garment Assembly for Autumn Veins (Female & Male)
# -----------------------------------------------------------------------------

def build_street_rain_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-rain"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_rain_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-rain"),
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

    # Key vertical garment landmarks
    z_crotch = p_th_l.z - 0.088 * s
    z_coat_hem = p_th_l.lerp(p_kn_l, 0.56).z if not is_male else (hips_z - 0.112 * s)
    z_coat_rib_top = z_coat_hem + (0.062 if not is_male else 0.056) * s
    z_skirt_mid = p_th_l.lerp(p_kn_l, 0.90).z
    z_skirt_hem = p_kn_l.z - 0.025 * s  # Graceful knee-grazing ruffled petticoat hem!

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_coat_body(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_coat_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z - 0.015 * s,
            max_drop=0.90 if not is_male else 0.45,
        )

    def w_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z - 0.01 * s, max_drop=0.96,
            fb_half_span=0.045, ramp_len=0.12,
        )

    def w_scarf_wrap(co: Vector) -> dict[str, float]:
        # Mostly Chest-anchored so wrap never pulls away from collar, with tiny 8% Head nod at upper nape
        t_hd = 0.08 * _sstep(neck_z + 0.004 * s, neck_z + 0.028 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody with covered garments culled, UVs u *= 0.5)
    # Keep ONLY Head + Hands/Wrists + distal 2.8 cm of Forearms tucked inside cuffs!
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
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # -------------------------------------------------------------------------
    # 3. Inner Layer:
    #    - Female: Cream Corset-Laced Dress Bodice + Scalloped Collar + Layered Two-Tier Skirt!
    #    - Male:   Ivory Vertical-Ribbed V-Neck Knit Sweater + Olive-Green Shirt Collar + Green Trim!
    # -------------------------------------------------------------------------
    if not is_male:
        # 3A. Cream Dress Bodice (extends down to upper-thigh waist seam so ALL 3 corset X-lacings + bow
        #     sit cleanly proud above the sage-green pleated skirt tier, while staying strictly >=12 mm
        #     inside the olive cardigan on the sides and back — ZERO side/back poke-through!)
        z_dress_bot = hips_z - 0.165 * s
        dress_v_specs = [
            (0.00, z_dress_bot,            0.018 * s, 0.024 * s, 0.014 * s, 0.06),
            (0.18, hips_z - 0.085 * s,     0.006 * s, 0.014 * s, 0.006 * s, 0.04),
            (0.36, hips_z - 0.015 * s,     0.002 * s, 0.010 * s, 0.004 * s, 0.02),
            (0.54, hips_z + 0.075 * s,     0.002 * s, 0.008 * s, 0.003 * s, 0.02),
            (0.72, chest_z + 0.025 * s,    0.002 * s, 0.007 * s, 0.003 * s, 0.00),
            (0.86, sh_z - 0.015 * s,       0.000 * s, 0.005 * s, 0.000 * s, 0.00),
            (0.95, neck_z - 0.020 * s,     0.000 * s, 0.003 * s, 0.000 * s, 0.00),
            (1.00, neck_z - 0.008 * s,     0.000 * s, 0.000 * s, 0.000 * s, 0.00),
        ]
        n_du = 36
        dress_rings = []
        dress_vs = []
        for v_uv, z_d, ex, ef, eb, wf in dress_v_specs:
            yf, yb, rx = body.torso_draped(z_d, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=wf)
            # Compute outer coat envelope at z_d and guarantee >=12 mm lateral/back clearance inside coat!
            yf_c_ref, yb_c_ref, rx_c_ref = body.torso_draped(z_d, ease_x=0.011 * s, ease_front=0.015 * s, ease_back=0.016 * s, waist_fill=0.20)
            if z_d < hips_z:
                t_fl_r = _sstep(hips_z, z_coat_hem, z_d)
                rx_c_ref = max(rx_c_ref, 0.132 * s + 0.054 * s * t_fl_r)
                yf_c_ref = min(yf_c_ref, -0.104 * s - 0.044 * s * t_fl_r)
                yb_c_ref = max(yb_c_ref, 0.124 * s + 0.046 * s * t_fl_r)
            rx = min(rx, rx_c_ref - 0.014 * s)
            yb = min(yb, yb_c_ref - 0.014 * s)
            yf = max(yf, yf_c_ref + 0.008 * s)
            if v_uv >= 0.72:
                rx = min(rx, 0.092 * s)
            if v_uv >= 0.94:
                rx, yf, yb = nk_r * 1.25, -nk_r * 1.22, nk_r * 1.15
            if v_uv >= 0.99:
                rx, yf, yb = nk_r * 0.94, -nk_r * 0.92, nk_r * 0.88
            ring = []
            for iu in range(n_du):
                az = -math.pi + 2.0 * math.pi * iu / float(n_du)
                x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
                ring.append(Vector((x_p, y_p, z_d)))
            dress_rings.append(ring)
            dress_vs.append(v_uv)
        build_loft_mesh(
            f"{out_stem}_InnerDressBodice", dress_rings, ZONE_INNER_TOP, outfit_col, mat,
            bone_names, w_skirt, closed_u=True, taper_val=0.35, v_coords=dress_vs,
        )

        # 3B. Pale Butter-Cream Scalloped Peter-Pan Collar seated cleanly BELOW ScarfWrap & strictly inboard of sleeves!
        col_specs = [
            (0.00, sh_z - 0.012 * s,   0.082 * s, -0.098 * s, 0.076 * s, 0.005 * s),
            (0.38, sh_z + 0.004 * s,   0.074 * s, -0.088 * s, 0.068 * s, 0.003 * s),
            (0.75, sh_z + 0.018 * s,   0.062 * s, -0.068 * s, 0.060 * s, 0.000 * s),
            (1.00, neck_z - 0.018 * s, nk_r * 1.12, -nk_r * 1.10, nk_r * 1.06, 0.000 * s),
        ]
        col_rings = []
        col_vs = []
        for v_uv, z_c, rx_c, yf_c, yb_c, sc_amp in col_specs:
            ring = []
            for iu in range(40):
                az = -math.pi + 2.0 * math.pi * iu / 40.0
                # Distinct 10-lobe scalloped Peter-Pan edge peeking cleanly beneath scarf!
                scallop = sc_amp * abs(math.sin(5.0 * az))
                x_p, y_p = body.eval_torso_xy(az, yf_c - scallop, yb_c + scallop, rx_c + scallop)
                z_drop = 0.014 * s * max(0.0, math.cos(az)) * (1.0 - v_uv)
                ring.append(Vector((x_p, y_p, z_c - z_drop)))
            col_rings.append(ring)
            col_vs.append(v_uv)
        build_loft_mesh(
            f"{out_stem}_ScallopedCollar", col_rings, ZONE_TRIM_A, outfit_col, mat,
            bone_names, w_chest_only, closed_u=True, taper_val=0.18, v_coords=col_vs,
        )

        # 3C. Two-Tier Layered Autumn Skirt (Sage-Cream A-line upper tier + Ivory Ruffled Petticoat + Clean Underside!)
        # Starts cleanly tucked under the cream corset bodice bottom (`z_dress_bot + 0.03*s`)!
        z_sk_top = z_dress_bot + 0.035 * s
        skirt_specs = [
            # (v_uv, z, rx_flare, yf_flare, yb_flare, pleat_amp, pleat_freq)
            (0.000, z_skirt_hem,               0.228 * s, -0.186 * s, 0.204 * s, 0.008 * s, 14.0),  # ivory ruffle hem
            (0.140, z_skirt_hem + 0.032 * s,   0.214 * s, -0.176 * s, 0.192 * s, 0.0065 * s, 14.0),
            (0.300, z_skirt_mid - 0.008 * s,   0.200 * s, -0.166 * s, 0.178 * s, 0.005 * s, 12.0),  # petticoat tuck under sage tier
            (0.355, z_skirt_mid - 0.010 * s,   0.214 * s, -0.178 * s, 0.190 * s, 0.0075 * s, 10.0),  # sage tier crisp overhanging lip!
            (0.460, z_skirt_mid + 0.038 * s,   0.204 * s, -0.170 * s, 0.182 * s, 0.0065 * s, 10.0),
            (0.620, p_th_l.lerp(p_kn_l, 0.58).z, 0.188 * s, -0.156 * s, 0.166 * s, 0.0055 * s, 10.0),
            (0.780, p_th_l.lerp(p_kn_l, 0.36).z, 0.168 * s, -0.138 * s, 0.148 * s, 0.0035 * s, 10.0),
            (0.920, z_dress_bot + 0.005 * s,   0.148 * s, -0.118 * s, 0.130 * s, 0.002 * s, 8.0),
            (1.000, z_sk_top,                  0.124 * s, -0.096 * s, 0.110 * s, 0.000 * s, 8.0),
        ]
        n_sku = 44
        sk_rings = []
        sk_vs = []
        for v_uv, z_s, rx_s, yf_s, yb_s, p_amp, p_frq in skirt_specs:
            ring = []
            for iu in range(n_sku):
                az = -math.pi + 2.0 * math.pi * iu / float(n_sku)
                pl = p_amp * (0.65 * math.cos(p_frq * az) + 0.35 * math.sin((p_frq * 0.5) * az + 0.4))
                dz = (0.004 * s if v_uv < 0.40 else 0.0) * math.cos(p_frq * az)
                x_p, y_p = body.eval_torso_xy(az, yf_s - pl, yb_s + pl, rx_s + pl)
                ring.append(Vector((x_p, y_p, z_s + dz)))
            sk_rings.append(ring)
            sk_vs.append(v_uv)
        build_loft_mesh(
            f"{out_stem}_AutumnSkirt", sk_rings, ZONE_SKIRT, outfit_col, mat,
            bone_names, w_skirt, closed_u=True, taper_val=0.0, v_coords=sk_vs,
        )
        # Clean single-color ivory-cream skirt inner lining (`ZONE_SKIRT_IN`, `OutlineTaper=1.0`),
        # inset a guaranteed 14 mm inside EVERY pleat trough & lifted +12 mm above outer hem so it
        # NEVER pokes through the ivory ruffles!
        sk_in_rings = []
        for ir, ring in enumerate(sk_rings[:5]):
            in_ring = []
            z_lift = (0.012 * s if ir == 0 else 0.006 * s)
            for p in ring:
                rad_xy = Vector((p.x, p.y, 0.0))
                if rad_xy.length > 1e-4:
                    in_ring.append(p - rad_xy.normalized() * (0.014 * s) + Vector((0.0, 0.0, z_lift)))
                else:
                    in_ring.append(p)
            sk_in_rings.append(in_ring)
        build_loft_mesh(
            f"{out_stem}_AutumnSkirtInner", sk_in_rings, ZONE_SKIRT_IN, outfit_col, mat,
            bone_names, w_skirt, closed_u=True, taper_val=1.0, flip_normals=True,
        )

        # 3D. Warm Chestnut-Brown Chest Ribbon Bow (knot + dainty loops + tapered flush tails!)
        z_cbow = sh_z - 0.048 * s
        yf_cb, _, _ = body.torso_draped(z_cbow, ease_x=0.006 * s, ease_front=0.009 * s, ease_back=0.006 * s, waist_fill=0.0)
        # Small center knot tucked neatly under scarf
        build_tube_along_spine(
            f"{out_stem}_ChestRibbonKnot",
            [Vector((-0.006 * s, yf_cb - 0.005 * s, z_cbow + 0.008 * s)),
             Vector((0.0,        yf_cb - 0.008 * s, z_cbow + 0.008 * s)),
             Vector((0.006 * s,  yf_cb - 0.005 * s, z_cbow + 0.008 * s))],
            [0.005 * s, 0.0068 * s, 0.005 * s],
            ZONE_TRIM_B, outfit_col, mat, bone_names, w_torso, nu=8, flatten_y=0.55, taper_val=0.25,
        )
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            ribbon_spine = []
            for k in range(5):
                t = k / 4.0
                z_r = (z_cbow + 0.006 * s) - (0.095 * s) * t
                yf_r, _, _ = body.torso_draped(z_r, ease_x=0.006 * s, ease_front=0.008 * s, ease_back=0.006 * s, waist_fill=0.0)
                ribbon_spine.append(Vector((sgn * (0.004 + 0.013 * t) * s, yf_r - 0.0045 * s, z_r)))
            build_tube_along_spine(
                f"{out_stem}_ChestRibbon_{tag}", ribbon_spine,
                [0.0048 * s, 0.0072 * s, 0.0080 * s, 0.0078 * s, 0.0065 * s],
                ZONE_TRIM_B, outfit_col, mat, bone_names, w_torso, nu=8, flatten_y=0.32, taper_val=0.25,
            )
        # Crisp Ivory-Cream Corset Waist Bow tied right at the base of the 3 X-lacings!
        z_wbow = z_dress_bot + 0.022 * s
        yf_wb, _, _ = body.torso_draped(z_wbow, ease_x=0.032 * s, ease_front=0.032 * s, ease_back=0.032 * s, waist_fill=0.08)
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            b_loop = [
                Vector((0.0,             yf_wb - 0.005 * s, z_wbow + 0.003 * s)),
                Vector((sgn * 0.022 * s, yf_wb - 0.009 * s, z_wbow + 0.013 * s)),
                Vector((sgn * 0.035 * s, yf_wb - 0.008 * s, z_wbow + 0.001 * s)),
                Vector((sgn * 0.022 * s, yf_wb - 0.007 * s, z_wbow - 0.009 * s)),
                Vector((0.0,             yf_wb - 0.005 * s, z_wbow - 0.002 * s)),
            ]
            build_tube_along_spine(
                f"{out_stem}_CorsetBowLoop_{tag}", b_loop,
                [0.0038 * s, 0.0052 * s, 0.0055 * s, 0.0048 * s, 0.0038 * s],
                ZONE_TRIM_D, outfit_col, mat, bone_names, w_skirt, nu=8, flatten_y=0.40, taper_val=0.25,
            )
            b_tail = [
                Vector((sgn * 0.004 * s, yf_wb - 0.006 * s, z_wbow - 0.002 * s)),
                Vector((sgn * 0.010 * s, yf_wb - 0.013 * s, z_wbow - 0.030 * s)),
                Vector((sgn * 0.016 * s, yf_wb - 0.020 * s, z_wbow - 0.062 * s)),
            ]
            build_tube_along_spine(
                f"{out_stem}_CorsetBowTail_{tag}", b_tail,
                [0.0042 * s, 0.0048 * s, 0.0038 * s],
                ZONE_TRIM_D, outfit_col, mat, bone_names, w_skirt, nu=8, flatten_y=0.38, taper_val=0.25,
            )
    else:
        # Male 3A: Ivory-Cream Vertical-Ribbed V-Neck Knit Sweater
        # Strict Layer Priority: Pants (Layer 1) < InnerSweater (Layer 2) < GreenPlacketTrim/Cardigan (Layer 3)!
        # Lower hem sits cleanly +8 mm OUTSIDE trousers with matched Hips->Thigh follow so walking
        # NEVER pierces the sweater hem; upper chest stays compactly INSIDE the cardigan & green placket trim!
        z_sw_bot = hips_z - 0.074 * s
        sw_v_specs = [
            (0.00, z_sw_bot,              0.013 * s, 0.013 * s, 0.013 * s, 0.08),
            (0.18, z_sw_bot + 0.042 * s,  0.012 * s, 0.012 * s, 0.012 * s, 0.08),
            (0.38, hips_z + 0.045 * s,    0.005 * s, 0.006 * s, 0.005 * s, 0.05),
            (0.64, chest_z + 0.02 * s,    0.004 * s, 0.005 * s, 0.004 * s, 0.04),
            (0.84, sh_z - 0.012 * s,      0.001 * s, 0.004 * s, 0.001 * s, 0.00),
            (0.95, neck_z - 0.018 * s,    0.000 * s, 0.002 * s, 0.000 * s, 0.00),
            (1.00, neck_z - 0.006 * s,    0.000 * s, 0.000 * s, 0.000 * s, 0.00),
        ]
        n_su_in = 36
        sw_rings = []
        sw_vs = []
        for v_uv, z_sw, ex, ef, eb, wf in sw_v_specs:
            yf, yb, rx = body.torso_draped(z_sw, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=wf)
            if v_uv >= 0.35:
                rx = min(rx, 0.110 * s)
            if v_uv >= 0.94:
                rx, yf, yb = nk_r * 1.24, -nk_r * 1.20, nk_r * 1.12
            if v_uv >= 0.99:
                rx, yf, yb = nk_r * 0.92, -nk_r * 0.90, nk_r * 0.86
            ring = []
            for iu in range(n_su_in):
                az = -math.pi + 2.0 * math.pi * iu / float(n_su_in)
                x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
                ring.append(Vector((x_p, y_p, z_sw)))
            sw_rings.append(ring)
            sw_vs.append(v_uv)

        def w_inner_sweater(co: Vector) -> dict[str, float]:
            z_hip_hi = hips_z + 0.010 * s
            z_hip_lo = z_crotch - 0.125 * s
            if co.z >= z_hip_hi:
                return w_torso(co)
            # Match BottomsWhole pelvis Hips -> Thigh blend below hips_z so trousers NEVER pierce the sweater!
            crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
            lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
            lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 0.004 * s:
                return {"Hips": 1.0 - t_th, "LeftThigh": 0.5 * t_th, "RightThigh": 0.5 * t_th}
            side_n = "Left" if co.x > 0.0 else "Right"
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}

        build_loft_mesh(
            f"{out_stem}_InnerSweater", sw_rings, ZONE_INNER_TOP, outfit_col, mat,
            bone_names, w_inner_sweater, closed_u=True, taper_val=0.35, v_coords=sw_vs,
        )

        # Male 3B: Olive-Green Collared Shirt Neck peeking cleanly around NeckSkin!
        col_m_specs = [
            (0.00, neck_z - 0.022 * s, nk_r * 1.28, -nk_r * 1.24, nk_r * 1.18),
            (0.45, neck_z + 0.002 * s, nk_r * 1.20, -nk_r * 1.16, nk_r * 1.10),
            (0.85, neck_z + 0.016 * s, nk_r * 1.15, -nk_r * 1.12, nk_r * 1.06),
            (1.00, neck_z + 0.012 * s, nk_r * 0.94, -nk_r * 0.92, nk_r * 0.90),
        ]
        col_m_rings = []
        for _, z_c, rx_c, yf_c, yb_c in col_m_specs:
            ring = []
            for iu in range(32):
                az = -math.pi + 2.0 * math.pi * iu / 32.0
                x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
                ring.append(Vector((x_p, y_p, z_c - 0.010 * s * max(0.0, math.cos(az)))))
            col_m_rings.append(ring)
        build_loft_mesh(
            f"{out_stem}_ShirtCollar", col_m_rings, ZONE_TRIM_A, outfit_col, mat,
            bone_names, w_chest_only, closed_u=True, taper_val=0.30,
        )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED OPEN-FRONT CARDIGAN COAT + CONCENTRIC SLEEVES
    #    Built through `build_welded_top_with_sleeves` (24-vert quad armholes,
    #    C-backed `bm.verts.layers.int`, asserted `Left == Right > 0` symmetry!),
    #    with cleanly rolled open-front placket + single-color double-walled interior!
    # -------------------------------------------------------------------------
    n_u = 48
    # Compute top-thigh outer X so lower cardigan cleanly drapes outside the hip/skirt!
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    x_outer_top_leg = bc_x_ref + rx_leg_ref + (0.014 if not is_male else 0.010) * s

    def coat_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        # Strictly keeps ribcage narrower than LeftArm.x while giving cozy wool coat volume!
        ease_x = (0.011 if not is_male else 0.014) * s + extra_pad
        ease_f = (0.015 if not is_male else 0.020) * s + extra_pad
        ease_b = (0.016 if not is_male else 0.018) * s + extra_pad
        yf, yb, rx = body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)
        # For female long A-line autumn coat, flare gracefully below the hips over the layered skirt!
        if not is_male and z < hips_z:
            # Follow the actual dress loft, including pleat crests. Leave room
            # for the 11 mm lining, turned placket and the cardigan's own folds.
            # Continue the flare through the tucked waist instead of tracing
            # the hidden step at the top of the dress.
            drop = hips_z - z
            for _, level, width, front, back, pleat, _ in skirt_specs:
                if level < z_coat_hem - 0.025 * s:
                    continue
                t = drop / (hips_z - level)
                clearance = pleat + 0.018 * s
                rx = max(rx, (1 - t) * 0.134 * s + t * (width + clearance))
                yf = min(yf, (1 - t) * -0.109 * s + t * (front - clearance))
                yb = max(yb, (1 - t) * 0.126 * s + t * (back + clearance))
        elif is_male and z < hips_z:
            t_fl = _sstep(hips_z, z_coat_hem, z)
            rx = max(rx, x_outer_top_leg + 0.014 * s + 0.010 * s * t_fl)
            yf = min(yf, -0.118 * s - 0.012 * s * t_fl)
            yb = max(yb, 0.130 * s + 0.020 * s * t_fl)
        return (yf, yb, rx)

    # Vertical torso rings: rows 10..14 (4 steps) x 8 cols -> 24-vert armhole matching 24-seg sleeves 1-to-1!
    def z_lerp_coat(f: float) -> float:
        return z_coat_rib_top + (sh_z - 0.088 * s - z_coat_rib_top) * f

    v_levels = [
        (0.000, z_coat_hem + 0.004 * s,     -0.002 * s, 0.0, 0.0, 0.12),  # 0 inward-turned bottom hem lip
        (0.008, z_coat_hem,                 0.008 * s,  0.2, 0.2, 0.14),  # 1 bottom hem outer edge
        (0.055, z_coat_hem + 0.028 * s,     0.007 * s,  0.3, 0.3, 0.15),  # 2 ribbed hem mid
        (0.105, z_coat_rib_top,             0.005 * s,  0.4, 0.4, 0.18),  # 3 top of ribbed hem
        (0.180, z_lerp_coat(0.14),          0.006 * s,  0.5, 0.5, 0.20),  # 4 lower coat / hip
        (0.270, z_lerp_coat(0.32),          0.005 * s,  0.4, 0.4, 0.22),  # 5 mid hip
        (0.365, z_lerp_coat(0.50),          0.004 * s,  0.3, 0.3, 0.22),  # 6 waist S-curve
        (0.455, z_lerp_coat(0.68),          0.003 * s,  0.2, 0.2, 0.20),  # 7 upper waist
        (0.545, z_lerp_coat(0.84),          0.003 * s,  0.1, 0.1, 0.18),  # 8 lower chest
        (0.600, z_lerp_coat(0.94),          0.002 * s,  0.0, 0.1, 0.16),  # 9 below armpit
        (0.640, sh_z - 0.088 * s,           0.002 * s,  0.0, 0.1, 0.16),  # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,           0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,           0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.010 * s,           0.000 * s,  0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.022 * s,           -0.001 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (natural slope under scarf!)
        (0.985, neck_z - 0.010 * s,         -0.002 * s, 0.0, 0.0, 0.00),  # 15 collar base tucked under scarf!
        (1.000, neck_z - 0.018 * s,         -0.004 * s, 0.0, 0.0, 0.00),  # 16 hidden return under scarf
    ]

    # Map column index `iu` -> azimuth `az` so columns 21 (Right placket edge) & 27 (Left placket edge)
    # form a crisp open-front cardigan V/straight opening while keeping armholes 100% undistorted!
    def eval_coat_col_az(iu: int, v_uv: float) -> tuple[float, float]:
        """Return (az, inward_lip_offset_m). Columns 22..26 are the open front gap (22 & 26 are inward lips)."""
        # Desired half-angle of front opening (narrower at scarf collar, gracefully wider at coat hem)
        if not is_male:
            az_open = math.radians(31.0 - 11.0 * _sstep(0.15, 0.90, v_uv))
        else:
            az_open = math.radians(24.0 - 4.0 * _sstep(0.15, 0.90, v_uv))
        az_ref = -math.pi + (2.0 * math.pi * iu) / float(n_u)
        if iu <= 16 or iu >= 32:
            return az_ref, 0.0
        if 17 <= iu <= 21:
            # Interpolate smoothly from iu=16 (-pi/3) -> iu=21 (-az_open)
            az_16 = -math.pi + (2.0 * math.pi * 16) / float(n_u)
            t = (iu - 16) / 5.0
            return az_16 + (-az_open - az_16) * t, 0.0
        if 27 <= iu <= 31:
            az_32 = -math.pi + (2.0 * math.pi * 32) / float(n_u)
            t = (32 - iu) / 5.0
            return az_32 + (az_open - az_32) * t, 0.0
        if iu == 22:
            # Right placket inward-turned thickness lip (tucked 6 mm inward for solid 3D edge!)
            return -az_open + math.radians(1.2), 0.0065 * s
        if iu == 26:
            # Left placket inward-turned thickness lip
            return az_open - math.radians(1.2), 0.0065 * s
        # Placeholder center-front columns (deleted cleanly right after weld!)
        t_mid = (iu - 22) / 4.0
        return -az_open + (2.0 * az_open) * t_mid, 0.0065 * s

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = coat_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if v_uv >= 0.97:
            rx = min(rx, 0.088 * s if not is_male else 0.098 * s)
            yf = max(yf, -0.086 * s if not is_male else -0.094 * s)
            yb = min(yb, 0.084 * s if not is_male else 0.092 * s)
        ring = []
        for iu in range(n_u):
            az, lip_in = eval_coat_col_az(iu, v_uv)
            w_mod = (
                0.0030 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod + lip_in, yb + w_mod, rx + w_mod - lip_in * 0.45)
            z_cur = z_ring
            if v_uv < 0.12:
                # Subtle organic A-line coat hem drop in back
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.12)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric cozy knit sleeves (cuff=0 -> 3-ring rounded deltoid dome -> welded armhole!)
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
        if not is_male:
            # Female: Snug olive ribbed knit cuff (0.028-0.032 m) -> relaxed cozy wool sleeve -> 3-ring deltoid dome
            slv_profile = [
                (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.088, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.165, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.780), 0.041 * s * k_m, 0.195, 0.4, 0.3, None),
                (p_el.lerp(p_wr, 0.710), 0.047 * s * k_m, 0.255, 0.6, 0.5, None),
                (p_el.lerp(p_wr, 0.600), 0.048 * s * k_m, 0.330, 0.5, 0.4, None),
                (p_el.lerp(p_wr, 0.460), 0.047 * s * k_m, 0.415, 0.4, 0.3, None),
                (p_el.lerp(p_wr, 0.280), 0.045 * s * k_m, 0.495, 0.2, 0.2, None),
                (p_el.lerp(p_wr, 0.120), 0.044 * s * k_m, 0.555, 0.15, 0.2, None),
                (p_el,                   0.044 * s * k_m, 0.605, 0.15, 0.2, None),
                (p_sh.lerp(p_el, 0.720), 0.044 * s * k_m, 0.680, 0.1, 0.15, None),
                (p_sh.lerp(p_el, 0.480), 0.045 * s * k_m, 0.755, 0.0, 0.10, None),
                (p_sh.lerp(p_el, 0.280), 0.045 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.042 * s)), 0.045 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.031 * s)), 0.046 * s * k_m, 0.946, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]
        else:
            # Male: Snug ivory ribbed inner sweater cuff (v=0..0.125) -> chunky folded-back oatmeal cardigan
            #       cuff step (v=0.125..0.265) -> relaxed wool cardigan sleeve -> 3-ring rounded deltoid dome!
            slv_profile = [
                (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.895), 0.029 * s * k_m, 0.085, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.835), 0.030 * s * k_m, 0.122, 0.0, 0.0, None),
                # Crisp step out to chunky folded-back oatmeal cardigan cuff!
                (p_el.lerp(p_wr, 0.828), 0.042 * s * k_m, 0.132, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.740), 0.044 * s * k_m, 0.200, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.660), 0.043 * s * k_m, 0.262, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.620), 0.048 * s * k_m, 0.295, 0.5, 0.4, None),
                (p_el.lerp(p_wr, 0.480), 0.050 * s * k_m, 0.390, 0.4, 0.3, None),
                (p_el.lerp(p_wr, 0.300), 0.048 * s * k_m, 0.485, 0.2, 0.2, None),
                (p_el,                   0.046 * s * k_m, 0.585, 0.15, 0.2, None),
                (p_sh.lerp(p_el, 0.720), 0.046 * s * k_m, 0.675, 0.1, 0.15, None),
                (p_sh.lerp(p_el, 0.480), 0.047 * s * k_m, 0.750, 0.0, 0.10, None),
                (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.042 * s)), 0.046 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.031 * s)), 0.047 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
            slv_rings, slv_vs, cuff=0.262 if is_male else 0.165, depth=0.005 * s
        )

    def w_cardigan_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_coat_body(co)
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

    coat_obj = build_welded_top_with_sleeves(
        f"{out_stem}_CardiganWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_COAT,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_cardigan_whole,
        taper_val=0.0,
    )

    # Open the center-front cardigan gap symmetrically (`iu in [22, 26)` -> ZONE_COAT u_local in (0.459, 0.541))
    # while preserving the inward-turned placket thickness lips (`iu=22` and `iu=26`) & 100% of welded sleeves!
    bm_c = bmesh.new()
    bm_c.from_mesh(coat_obj.data)
    uv_c_l = bm_c.loops.layers.uv.get("UVMap")
    tp_c_l = bm_c.loops.layers.uv.get("OutlineTaper")
    (cu0, cu1), (cv0, cv1) = ZONE_COAT
    u_open_lo = 0.5 + 0.5 * (cu0 + (cu1 - cu0) * (0.008 + 0.984 * (22.05 / float(n_u))))
    u_open_hi = 0.5 + 0.5 * (cu0 + (cu1 - cu0) * (0.008 + 0.984 * (25.95 / float(n_u))))
    v_top_taper = cv0 + (cv1 - cv0) * (0.008 + 0.984 * 0.955)
    del_front_faces = []
    for f in bm_c.faces:
        us_f = [loop[uv_c_l].uv.x for loop in f.loops]
        vs_f = [loop[uv_c_l].uv.y for loop in f.loops]
        if min(vs_f) >= cv0 - 1e-4:
            u_mid = sum(us_f) / float(len(us_f))
            if u_open_lo <= u_mid <= u_open_hi:
                del_front_faces.append(f)
            elif max(vs_f) >= v_top_taper and tp_c_l is not None:
                # Suppress outline on collar lip tucked under scarf
                for loop in f.loops:
                    loop[tp_c_l].uv = (1.0, 0.0)
    bmesh.ops.delete(bm_c, geom=del_front_faces, context="FACES")
    bm_c.to_mesh(coat_obj.data)
    bm_c.free()
    coat_obj.data.update()

    # Clean single-color double-walled cardigan interior (`OutlineTaper = 1.0`, inset a guaranteed 11 mm
    # directly from EVERY actual `torso_rings[iv][iu]` point including wave troughs so it NEVER pokes
    # through the outer coat back/hem, while meeting the inward placket lip seamlessly at `iu in (22, 26)`!)
    inner_cols = list(range(26, n_u)) + list(range(0, 23))
    in_coat_rings = []
    for iv in range(1, 10):
        ring = []
        for iu in inner_cols:
            p_out = torso_rings[iv][iu]
            if iu in (22, 26):
                # Snap exact border to outer placket lip (lifted slightly at bottom hem)
                ring.append(p_out + Vector((0.0, 0.0, 0.005 * s if iv == 1 else 0.0)))
            else:
                rad_xy = Vector((p_out.x, p_out.y, 0.0))
                in_dir = rad_xy.normalized() if rad_xy.length > 1e-4 else Vector((0.0, 1.0, 0.0))
                z_lift = 0.008 * s if iv == 1 else (0.004 * s if iv == 2 else 0.0)
                ring.append(p_out - in_dir * (0.011 * s) + Vector((0.0, 0.0, z_lift)))
        in_coat_rings.append(ring)
    build_loft_mesh(
        f"{out_stem}_CardiganInner", in_coat_rings, ZONE_COAT_IN, outfit_col, mat,
        bone_names, w_coat_body, closed_u=False, taper_val=1.0, flip_normals=True,
    )

    # Male-only signature forest-green inner placket accent strip framing BOTH open cardigan edges!
    # Anchored strictly on Layer 3 (OUTER cardigan edge iu=21/27, staying +8 mm in front of Layer 2 InnerSweater!)
    if is_male:
        for edge_iu, sgn, tag in ((21, -1.0, "R"), (27, 1.0, "L")):
            trim_rings = []
            for iv in range(1, 14):
                p_edge = torso_rings[iv][edge_iu]
                z_ext = p_edge.z - (0.008 * s if iv == 1 else 0.0)
                p_outer = Vector((p_edge.x, p_edge.y - 0.0015 * s, z_ext))
                p_inner = Vector((p_edge.x - sgn * 0.015 * s, p_edge.y - 0.0005 * s, z_ext))
                trim_rings.append([p_outer, p_inner] if sgn > 0 else [p_inner, p_outer])
            build_loft_mesh(
                f"{out_stem}_GreenPlacketTrim_{tag}", trim_rings, ZONE_TRIM_B, outfit_col, mat,
                bone_names, w_coat_body, closed_u=False, taper_val=0.35,
            )

    bpy.context.view_layer.update()

    def snap_pts_to_mesh(target_obj: bpy.types.Object, pts: list[Vector], offset: float, fallback_nrm: Vector) -> tuple[list[Vector], list[Vector]]:
        snapped: list[Vector] = []
        nrms: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_nrm.normalized()
                if n_out.dot(fallback_nrm) < -0.15:
                    n_out = -n_out
                snapped.append(loc + n_out * offset)
                nrms.append(n_out)
            else:
                snapped.append(p)
                nrms.append(fallback_nrm.normalized())
        return snapped, nrms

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

    # -------------------------------------------------------------------------
    # 5. 3D Sculpted Cardigan Patch Pockets + Raised Wooden Buttons (surface-locked!)
    # -------------------------------------------------------------------------
    z_pk_bot = z_coat_rib_top + 0.008 * s
    z_pk_top = z_pk_bot + (0.118 if not is_male else 0.112) * s
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        pk_rings = []
        pk_vs = []
        az_c = sgn * math.radians(52.0 if not is_male else 50.0)
        az_hw = math.radians(17.5 if not is_male else 16.5)
        pk_v_specs = [
            (0.00, z_pk_bot, 0.001 * s),
            (0.10, z_pk_bot + 0.010 * s, 0.0075 * s),
            (0.45, z_pk_bot + (z_pk_top - z_pk_bot) * 0.45, 0.0090 * s),
            (0.82, z_pk_bot + (z_pk_top - z_pk_bot) * 0.82, 0.0082 * s),
            (0.95, z_pk_top - 0.004 * s, 0.0068 * s),
            (1.00, z_pk_top, 0.001 * s),
        ]
        for v_uv, z_p, proud in pk_v_specs:
            yf, yb, rx = coat_bounds(z_p, extra_pad=0.0045 * s, waist_fill=0.18)
            ring = []
            for iu in range(12):
                fu = iu / 11.0
                az = az_c - az_hw + 2.0 * az_hw * fu
                edge_t = _sstep(0.0, 0.14, fu) * _sstep(0.0, 0.14, 1.0 - fu)
                p_cur = proud * edge_t + 0.0015 * s
                x_p, y_p = body.eval_torso_xy(az, yf - p_cur, yb, rx + p_cur)
                ring.append(Vector((x_p, y_p, z_p)))
            pk_rings.append(ring)
            pk_vs.append(v_uv)
        o_pk = build_loft_mesh(
            f"{out_stem}_PatchPocket_{tag}", pk_rings, ZONE_POCKET, outfit_col, mat,
            bone_names, w_coat_body, closed_u=False, taper_val=0.25, v_coords=pk_vs,
        )
        transfer_weights_from(coat_obj, o_pk)

    # -------------------------------------------------------------------------
    # 6. Signature Sculpted Cozy Knit Scarf Wrap + Surface-Snapped Tails + 3D Maple Leaves!
    #    Clears chin/jaw (`z_max <= head_z - 0.020*s`) & shoulders cleanly; zero floating tails!
    # -------------------------------------------------------------------------
    # 6A. Chunky Folded Knit Neck Wrap (`ScarfWrap`, 44 segs around neck, 18 segs around tube)
    # Strict Layer Priority: Layer 4 Scarf rests flush & plush 100% ON TOP OF Layer 3 Cardigan shoulders
    # (zero air gap AND zero sleeve poke-through even when Arms drop -16 deg!)
    n_sw_u = 44
    n_sw_v = 18
    sc_rings = []
    z_sc_base = sh_z + (0.044 if not is_male else 0.049) * s
    rx_sc_mid = nk_r + (0.043 if not is_male else 0.050) * s
    ry_sc_f   = nk_r + (0.056 if not is_male else 0.062) * s
    ry_sc_b   = nk_r + (0.048 if not is_male else 0.054) * s
    r_tube_x  = (0.032 if not is_male else 0.035) * s
    r_tube_z  = (0.031 if not is_male else 0.034) * s

    # Ensure top of wrap NEVER exceeds `head_z - 0.018*s` (clean clearance under chin!)
    max_sc_z = head_z - 0.018 * s
    for iv in range(n_sw_v):
        phi = 2.0 * math.pi * iv / float(n_sw_v)
        cp = math.cos(phi)
        sp = math.sin(phi)
        # Pillowy rounded-oval folded knit cross-section resting flush ON TOP of the sloped shoulders!
        rr_out = math.copysign(abs(cp) ** 0.82, cp) * r_tube_x
        rr_z   = math.copysign(abs(sp) ** 0.85, sp) * r_tube_z
        ring = []
        for iu in range(n_sw_u):
            az = -math.pi + 2.0 * math.pi * iu / float(n_sw_u)
            cf = math.cos(az)
            sf = math.sin(az)
            # Bias the drape toward the tucked tail. The outer roll sags more
            # than the neckline, opening a soft diagonal fold across the chest.
            drape = max(0.0, math.cos(az + 0.28)) ** 1.5
            z_dip = s * (0.006 * sf - (0.031 + 0.015 * cp) * drape)
            fold_w = s * (0.003 * math.cos(3 * az + 2 * phi)
                          - 0.006 * max(0.0, cp) * math.cos(4 * phi - 1.6 * sf))
            rx_c = rx_sc_mid + rr_out + fold_w
            ry_c = (ry_sc_f if cf >= 0.0 else ry_sc_b) + rr_out + fold_w
            min_inner = nk_r + 0.005 * s
            rx_c = max(rx_c, min_inner)
            ry_c = max(ry_c, min_inner)
            x_p = sf * rx_c
            y_p = -cf * ry_c + 0.004 * s
            # Ease the crest under the chin without flattening the upper rings.
            z_center = min(max_sc_z - r_tube_z, z_sc_base + z_dip)
            # Nest the underside over the shoulder seam while keeping
            # the front loose and the upper rim below the jaw.
            lift = 0.017 * s * sf ** 4 * max(0.0, -sp)
            z_p = z_center + rr_z + lift
            ring.append(Vector((x_p, y_p, z_p)))
        sc_rings.append(ring)

    # Build ScarfWrap manually so UV wraps u=around neck (lengthwise stripes!) & v=around tube!
    bm_sc = bmesh.new()
    uv_sc = bm_sc.loops.layers.uv.new("UVMap")
    tp_sc = bm_sc.loops.layers.uv.new("OutlineTaper")
    sv_grid = [[bm_sc.verts.new(p) for p in ring] for ring in sc_rings]
    for iv in range(n_sw_v):
        niv = (iv + 1) % n_sw_v
        v0 = iv / float(n_sw_v)
        v1 = (iv + 1) / float(n_sw_v)
        for iu in range(n_sw_u):
            niu = (iu + 1) % n_sw_u
            u0 = 0.02 + 0.66 * (iu / float(n_sw_u))
            u1 = 0.02 + 0.66 * ((iu + 1) / float(n_sw_u))
            f = bm_sc.faces.new((sv_grid[iv][iu], sv_grid[iv][niu], sv_grid[niv][niu], sv_grid[niv][iu]))
            for loop, uv in zip(f.loops, (
                zone_uv(u0, v0, ZONE_SCARF),
                zone_uv(u1, v0, ZONE_SCARF),
                zone_uv(u1, v1, ZONE_SCARF),
                zone_uv(u0, v1, ZONE_SCARF),
            )):
                loop[uv_sc].uv = uv
                loop[tp_sc].uv = (1.0, 1.0)
    bmesh.ops.recalc_face_normals(bm_sc, faces=bm_sc.faces)
    sc_mesh = bpy.data.meshes.new(f"{out_stem}_ScarfWrapMesh")
    bm_sc.to_mesh(sc_mesh)
    bm_sc.free()
    sc_mesh.polygons.foreach_set("use_smooth", [True] * len(sc_mesh.polygons))
    sc_obj = bpy.data.objects.new(f"{out_stem}_ScarfWrap", sc_mesh)
    sc_obj.data.materials.append(mat)
    outfit_col.objects.link(sc_obj)
    assign_weights(sc_obj, bone_names, w_scarf_wrap)

    # 6B. Front Scarf Tail (drapes down right chest viewer's left, snapped + weight-transferred to Coat!)
    # Stops cleanly on mid-chest / upper-waist well above hips & thighs!
    tail_f_len = (0.238 if not is_male else 0.218) * s
    z_tf_start = z_sc_base - 0.004 * s
    raw_tf_pts = []
    for k in range(8):
        t = k / 7.0
        z_t = z_tf_start - tail_f_len * t
        yf_t, _, rx_t = coat_bounds(z_t, extra_pad=0.004 * s, waist_fill=0.18)
        # Drapes naturally down character's right front chest (-X, viewer's left!)
        x_t = -(0.056 + 0.026 * t + 0.008 * math.sin(t * math.pi)) * s if not is_male else -(0.062 + 0.018 * t) * s
        az_t = -math.asin(_clamp01(abs(x_t) / max(0.06, rx_t)))
        _, y_surf = body.eval_torso_xy(az_t, yf_t, 0.10 * s, rx_t)
        raw_tf_pts.append(Vector((x_t, y_surf - 0.008 * s, z_t)))

    snapped_tf, nrms_tf = snap_pts_to_mesh(coat_obj, raw_tf_pts, offset=0.0085 * s, fallback_nrm=Vector((-0.25, -0.96, 0.0)))
    tf_hw = [((0.032 + 0.008 * (k / 7.0)) if not is_male else (0.036 + 0.006 * (k / 7.0))) * s for k in range(8)]
    tf_th = [0.0072 * s for _ in range(8)]
    o_tf = build_scarf_ribbon_tail(
        f"{out_stem}_ScarfTailFront", snapped_tf, nrms_tf, tf_hw, tf_th,
        ZONE_SCARF, outfit_col, mat, bone_names, w_coat_body, taper_val=0.05,
    )
    transfer_weights_from(coat_obj, o_tf)

    # 3D Front scarf maple leaf patches redacted for clean understated knit scarf!

    # 6C. Back Scarf Tail (hugs upper-back cardigan cleanly — ZERO floating in air or arm clipping!)
    # Female: drapes down character's left upper back (+X, +Y); Male: character's right upper back (-X, +Y)
    back_sgn = 1.0 if not is_male else -1.0
    tail_b_len = (0.215 if not is_male else 0.225) * s
    z_tb_start = z_sc_base - 0.002 * s
    raw_tb_pts = []
    for k in range(8):
        t = k / 7.0
        z_t = z_tb_start - tail_b_len * t
        _, yb_t, rx_t = coat_bounds(z_t, extra_pad=0.004 * s, waist_fill=0.18)
        x_t = back_sgn * (0.048 + 0.022 * t) * s
        az_b = math.pi - math.asin(_clamp01(abs(x_t) / max(0.06, rx_t)))
        if back_sgn < 0:
            az_b = -az_b
        _, y_surf = body.eval_torso_xy(az_b, -0.10 * s, yb_t, rx_t)
        raw_tb_pts.append(Vector((x_t, y_surf + 0.008 * s, z_t)))

    snapped_tb, nrms_tb = snap_pts_to_mesh(coat_obj, raw_tb_pts, offset=0.0085 * s, fallback_nrm=Vector((back_sgn * 0.22, 0.97, 0.0)))
    tb_hw = [((0.030 + 0.006 * (k / 7.0)) if not is_male else (0.033 + 0.006 * (k / 7.0))) * s for k in range(8)]
    tb_th = [0.0068 * s for _ in range(8)]
    o_tb = build_scarf_ribbon_tail(
        f"{out_stem}_ScarfTailBack", snapped_tb, nrms_tb, tb_hw, tb_th,
        ZONE_SCARF, outfit_col, mat, bone_names, w_coat_body, taper_val=0.05,
    )
    transfer_weights_from(coat_obj, o_tb)

    if not is_male:
        # 3D Back scarf maple leaf patches redacted for clean understated knit scarf!
        pass
    else:
        # Male back scarf tail knitted fringe tassels (3 neat surface-snapped tassels!)
        for idx_f, dx_f in enumerate((-0.016, 0.0, 0.016)):
            p0_f = snapped_tb[-1] + Vector((dx_f * s, 0.0, 0.002 * s))
            p1_f = p0_f + Vector((dx_f * 0.25 * s, 0.003 * s, -0.022 * s))
            p2_f = p0_f + Vector((dx_f * 0.45 * s, 0.005 * s, -0.044 * s))
            fr_pts, _ = snap_pts_to_mesh(coat_obj, [p0_f, p1_f, p2_f], offset=0.0065 * s, fallback_nrm=nrms_tb[-1])
            o_fr = build_tube_along_spine(
                f"{out_stem}_ScarfFringe_{idx_f}", fr_pts, [0.0052 * s, 0.0050 * s, 0.0036 * s],
                ZONE_SCARF, outfit_col, mat, bone_names, w_coat_body, nu=8, flatten_y=0.62, taper_val=0.20,
            )
            transfer_weights_from(coat_obj, o_fr)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (`build_welded_bottoms`, Left == Right > 0!)
    #    - Female: Warm Taupe-Grey Opaque Tights (waist -> crotch -> S-curve legs -> -1.4cm inside boots!)
    #    - Male:   Dark Espresso-Charcoal Trousers + 3D Rolled Camel Cuffs (-1.4cm inside boots!)
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.020 * s
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.72, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (hips_z - 0.04 * s - z_crotch) * 0.40,
        z_crotch + (hips_z - 0.04 * s - z_crotch) * 0.80,
        hips_z - 0.02 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.006 * s if iv == len(pelv_zs) - 1 else 0.0
        ex_p = (0.002 if not is_male else 0.008) * s - top_tuck
        ef_p = (0.002 if not is_male else 0.004) * s - top_tuck
        eb_p = (0.003 if not is_male else 0.012) * s - top_tuck
        yf, yb, rx = body.torso_draped(z, ease_x=ex_p, ease_front=ef_p, ease_back=eb_p, waist_fill=0.02)
        if not is_male:
            # Tuck the concealed tights inside the fitted corset and skirt seam.
            rx *= 0.82
            yf *= 0.84
            yb *= 0.84
        if is_male and iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx = max(rx, x_outer_top_leg - (0.005 * s) * (t_up ** 1.35))
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.z -= (0.012 if not is_male else 0.015) * s * math.sin(t_c * math.pi)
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

        n_lu = 24
        leg_rings = []
        leg_vs = []
        if not is_male:
            # Female: Sleek anatomical S-curve opaque taupe-grey tights tucked -1.4 cm inside boot collar!
            tight_levels = [
                (p_ft.z - 0.014 * s, 0.001 * s, 0.001 * s, 0.001 * s, 0.000),
                (p_ft.z + 0.040 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.080),
                (p_ft.z + 0.115 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.180),
                (p_ft.z + 0.210 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.300),
                (p_kn.z - 0.055 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.420),
                (p_kn.z,             0.002 * s, 0.002 * s, 0.002 * s, 0.500),
                (p_kn.z + 0.060 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.580),
                (p_th.lerp(p_kn, 0.54).z, 0.002 * s, 0.002 * s, 0.002 * s, 0.700),
                (z_crotch - 0.056 * s,    0.002 * s, 0.002 * s, 0.002 * s, 0.840),
                (z_crotch - 0.036 * s,    0.002 * s, 0.002 * s, 0.002 * s, 0.905),
                (z_crotch - 0.018 * s,    0.002 * s, 0.002 * s, 0.002 * s, 0.960),
            ]
            for z_l, ex, ef, eb, v_uv in tight_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = [
                    Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / float(n_lu)) * rx_d,
                            bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / float(n_lu)) * ry_h, z_l))
                    for iu in range(n_lu)
                ]
                # Release the tuck above the first exposed thigh section.
                tuck = _sstep(z_crotch - 0.14 * s, z_crotch - 0.045 * s, z_l)
                for p in ring:
                    p.x *= 1.0 - 0.22 * tuck
                    p.y *= 1.0 - 0.18 * tuck
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # Male: Tailored dark espresso-charcoal trousers + sculpted 3D rolled camel ankle cuff!
            # Bottom ring tucked -1.4 cm inside boot collar at 100% Foot (Criterion 3)!
            pant_levels = [
                (p_ft.z - 0.014 * s, 0.003 * s, 0.003 * s, 0.003 * s, 0.000, 0.0),  # tucked deep inside boot!
                (p_ft.z + 0.048 * s, 0.014 * s, 0.012 * s, 0.013 * s, 0.025, 0.0),  # lower rolled camel cuff
                (p_ft.z + 0.092 * s, 0.018 * s, 0.015 * s, 0.017 * s, 0.075, 0.0),  # mid rolled camel cuff (proud!)
                (p_ft.z + 0.118 * s, 0.018 * s, 0.015 * s, 0.017 * s, 0.112, 0.0),  # top lip of rolled camel cuff
                (p_ft.z + 0.125 * s, 0.011 * s, 0.008 * s, 0.013 * s, 0.122, 0.2),  # crisp tuck into dark trouser shin!
                (p_ft.z + 0.185 * s, 0.012 * s, 0.009 * s, 0.015 * s, 0.215, 0.2),
                (p_kn.lerp(p_ft, 0.40).z, 0.013 * s, 0.009 * s, 0.016 * s, 0.340, 0.25),
                (p_kn.z - 0.032 * s, 0.013 * s, 0.009 * s, 0.016 * s, 0.440, 0.25),
                (p_kn.z + 0.004 * s, 0.014 * s, 0.010 * s, 0.017 * s, 0.490, 0.25),
                (p_kn.z + 0.048 * s, 0.013 * s, 0.009 * s, 0.017 * s, 0.550, 0.20),
                (p_th.lerp(p_kn, 0.58).z, 0.012 * s, 0.008 * s, 0.017 * s, 0.665, 0.15),
                (p_th.lerp(p_kn, 0.36).z, 0.010 * s, 0.007 * s, 0.016 * s, 0.795, 0.10),
                (z_crotch - 0.056 * s,    0.009 * s, 0.006 * s, 0.015 * s, 0.880, 0.05),
                (z_crotch - 0.036 * s,    0.009 * s, 0.006 * s, 0.014 * s, 0.928, 0.02),
                (z_crotch - 0.018 * s,    0.009 * s, 0.006 * s, 0.014 * s, 0.966, 0.00),
            ]
            for z_l, ex, ef, eb, v_uv, d_wave in pant_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lu):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                    w_r = 0.0022 * s * d_wave * math.cos(5.0 * a + v_uv * 8.0)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = hips_z + 0.010 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi:
                return {"Hips": 1.0}
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 0.003 * s:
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
    # 8. Sculpted Cocoa-Brown Autumn Ankle Boots (+ Female Golden-Tan Side Ribbon Bows!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        p_kn = bone_pos(arm, f"{side}Leg")
        sgn = 1.0 if p_ft.x >= 0.0 else -1.0

        def make_boot_weight_fn(side_name=side, pft=p_ft):
            def w_boot(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.032 * s:
                    return {f"{side_name}Foot": 1.0}
                # Upper ankle boot shaft blends softly to Leg so calf bends cleanly during stride!
                t_lg = _sstep(pft.z + 0.032 * s, pft.z + 0.135 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_boot

        k_b = 1.06 if is_male else 1.00
        if not is_male:
            # Female: Cozy mid-ankle cocoa suede autumn boots rising cleanly ~17 cm up the shin!
            boot_levels = [
                (0.000 * s, 0.040 * s, 0.126 * s, 0.045 * s, 0.00),
                (0.012 * s, 0.050 * s, 0.144 * s, 0.052 * s, 0.10),
                (0.028 * s, 0.051 * s, 0.146 * s, 0.052 * s, 0.22),
                (0.046 * s, 0.048 * s, 0.130 * s, 0.050 * s, 0.36),
                (0.068 * s, 0.044 * s, 0.092 * s, 0.047 * s, 0.50),
                (0.095 * s, 0.041 * s, 0.056 * s, 0.044 * s, 0.64),
                (0.138 * s, 0.042 * s, 0.048 * s, 0.045 * s, 0.80),
                (0.175 * s, 0.044 * s, 0.049 * s, 0.047 * s, 0.94),
                (0.178 * s, 0.041 * s, 0.045 * s, 0.043 * s, 0.98),
                (0.168 * s, 0.033 * s, 0.035 * s, 0.036 * s, 1.00),  # clean inward collar return onto tights!
            ]
        else:
            # Male: Chunky cocoa-chestnut lace-up autumn ankle boots with thick lug sole & padded collar!
            boot_levels = [
                (0.000 * s, 0.044 * s * k_b, 0.136 * s * k_b, 0.048 * s * k_b, 0.00),
                (0.012 * s, 0.056 * s * k_b, 0.156 * s * k_b, 0.056 * s * k_b, 0.10),
                (0.030 * s, 0.058 * s * k_b, 0.160 * s * k_b, 0.058 * s * k_b, 0.22),
                (0.048 * s, 0.054 * s * k_b, 0.140 * s * k_b, 0.056 * s * k_b, 0.38),
                (0.072 * s, 0.050 * s * k_b, 0.102 * s * k_b, 0.053 * s * k_b, 0.56),
                (0.102 * s, 0.048 * s * k_b, 0.070 * s * k_b, 0.051 * s * k_b, 0.76),
                (0.126 * s, 0.050 * s * k_b, 0.064 * s * k_b, 0.052 * s * k_b, 0.92),  # padded folded boot collar!
                (0.130 * s, 0.045 * s * k_b, 0.056 * s * k_b, 0.047 * s * k_b, 0.97),
                (0.118 * s, 0.036 * s * k_b, 0.042 * s * k_b, 0.039 * s * k_b, 1.00),  # clean inward collar return!
            ]

        boot_rings = []
        boot_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in boot_levels:
            # Center upper boot shaft gently along anatomical foot->knee centerline
            t_sh = _clamp01((z_l - p_ft.z) / max(0.05, p_kn.z - p_ft.z)) if z_l > p_ft.z else 0.0
            bc_b = p_ft.lerp(p_kn, t_sh)
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.24 and cf > 0.65:
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
                if is_male and 0.85 <= v_uv <= 0.96 and cf > 0.45:
                    z_cur += 0.010 * s * ((cf - 0.45) / 0.55)
                ring.append(Vector((bc_b.x + math.sin(az) * rx, bc_b.y - cf * ry, z_cur)))
            boot_rings.append(ring)
            boot_vs.append(v_uv)

        build_loft_mesh(
            f"{out_stem}_Boot_{side}", boot_rings, ZONE_BOOT, outfit_col, mat,
            bone_names, make_boot_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=boot_vs, cap_bottom=True,
        )

        if not is_male:
            # Cute golden-tan side ribbon bow near the outer upper rim of each female boot!
            z_br = 0.160 * s
            t_br = _clamp01((z_br - p_ft.z) / max(0.05, p_kn.z - p_ft.z))
            bc_br = p_ft.lerp(p_kn, t_br)
            bx_out = bc_br.x + sgn * 0.046 * s
            for tail_i, dy_b in enumerate((-0.008, 0.008)):
                b_sp = [
                    Vector((bx_out,                bc_br.y + dy_b * 0.4 * s, z_br)),
                    Vector((bx_out + sgn * 0.009 * s, bc_br.y + dy_b * 1.2 * s, z_br - 0.014 * s)),
                    Vector((bx_out + sgn * 0.006 * s, bc_br.y + dy_b * 1.6 * s, z_br - 0.032 * s)),
                ]
                build_tube_along_spine(
                    f"{out_stem}_BootRibbon_{side}_{tail_i}", b_sp, [0.0040 * s, 0.0048 * s, 0.0036 * s],
                    ZONE_TRIM_C, outfit_col, mat, bone_names, make_boot_weight_fn(), nu=6, flatten_y=0.45, taper_val=0.25,
                    ref_vec=Vector((1.0, 0.0, 0.0)),
                )

    # -------------------------------------------------------------------------
    # 9. Automated Quality Audits (Left==Right symmetry + Chin clearance!)
    # -------------------------------------------------------------------------
    sc_z_max = max(v.co.z for v in sc_obj.data.vertices)
    if sc_z_max > head_z - 0.015 * s:
        raise RuntimeError(f"{out_stem}: ScarfWrap top z={sc_z_max:.4f} too close to head/chin z={head_z:.4f}")

    # Verify strict Left/Right bone weight symmetry on CardiganWhole & BottomsWhole
    for check_obj in (coat_obj, bpy.data.objects[f"{out_stem}_BottomsWhole"]):
        vg_l = [vg.index for vg in check_obj.vertex_groups if vg.name.startswith("Left")]
        vg_r = [vg.index for vg in check_obj.vertex_groups if vg.name.startswith("Right")]
        cnt_l = sum(1 for v in check_obj.data.vertices if any(g.group in vg_l and g.weight > 0.05 for g in v.groups))
        cnt_r = sum(1 for v in check_obj.data.vertices if any(g.group in vg_r and g.weight > 0.05 for g in v.groups))
        if cnt_l == 0 or cnt_l != cnt_r:
            raise RuntimeError(f"{check_obj.name}: Left/Right limb weight count mismatch Left={cnt_l}, Right={cnt_r}")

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
        "scarf_z_max": round(sc_z_max, 4),
        "head_z": round(head_z, 4),
    }


def main() -> None:
    results = [
        build_street_rain_body("woman", "street-rain"),
        build_street_rain_body("man", "street-rain-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-rain", "built": results}))


if __name__ == "__main__":
    main()
