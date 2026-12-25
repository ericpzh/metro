"""Dedicated Phase 2 High-Craft Authoring Script: Cotton T-shirt & Shorts (slot: `tee-shorts`).

Elevates Station Designer's everyday casual summer `tee-shorts` outfit to HoYoverse Phase 2
layered craft while faithfully preserving its signature warm-cream graphic tee, petrol-teal
shorts, striped crew socks, and cream/teal streetwear sneakers:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/tee-shorts.blend` + `tee-shorts_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/tee-shorts-man.blend` + `tee-shorts-man_atlas.png`

Layered Craft Highlights:
  1. Anatomical S-curve body profile (`AnimeBodyProfile`) across torso, relaxed tee drape,
     cuffed shorts, concentric bare S-curve arms, and sleek bare S-curve calves/thighs.
  2. Continuous welded manifolds (`build_welded_top_with_sleeves` + `build_welded_bottoms`)
     with C-backed `bm.verts.layers.int` region tags and asserted `Left == Right > 0` symmetry.
  3. Sculpted 3D rolled ribbed crewneck collar turning 90° cleanly into 36-seg `NeckSkin`
     (capped at `0.88 Head`), relaxed short sleeves with 3-ring rounded anime deltoid domes
     and single-color inner hem returns (`OutlineTaper = 1.0`), and sculpted tee bottom hem overhang.
  4. Cuffed petrol-teal cotton-twill shorts with slanted hip pockets, fly J-stitch, back welt
     pockets, 3D folded cuffs with inner return (`OutlineTaper = 1.0`), and surface-snapped
     waist drawstring + antique-brass aglets (`DATA_TRANSFER` weights from `BottomsWhole`).
  5. Explicit covered-bone culling on `BaseSkin` preserving `Head` + all 10 articulated fingers,
     wrist-matched skin swatch for bare arms/legs, `-1.4 cm` sock-in-sneaker tuck at `100% Foot`,
     and 2048x2048 HoYoverse soft-cotton cel atlas via `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_tee_shorts.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 4-angle 1024x1024 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/tee-shorts.blend
  npm run blender:inspect -- blender/anime-people/outfits/tee-shorts-man.blend
  npm run blender:export-outfit -- --outfit tee-shorts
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


PAL = {
    # Warm Cream / Ivory Soft Cotton T-Shirt (faithful to tee-shorts.png!)
    "tee_lit": hex_rgb("#FAF5E9"),
    "tee_mid": hex_rgb("#F0E7D4"),
    "tee_shd": hex_rgb("#D7CAB2"),
    "tee_inner": hex_rgb("#C9BBA1"),
    "tee_rib": hex_rgb("#E8DEC8"),
    "tee_ink": hex_rgb("#6D5E4C"),
    # Iconic Mountain-Sunrise Chest Graphic
    "sun_lit": hex_rgb("#FFD16D"),
    "sun_mid": hex_rgb("#F5AD3B"),
    "sun_shd": hex_rgb("#DC8B23"),
    "mtn_teal_hi": hex_rgb("#5A93A5"),
    "mtn_teal": hex_rgb("#3A7082"),
    "mtn_navy": hex_rgb("#1C2F47"),
    "mtn_navy_hi": hex_rgb("#2C4562"),
    "mtn_ink": hex_rgb("#132032"),
    # Casual Petrol-Teal Cotton-Twill Shorts
    "short_lit": hex_rgb("#4F8B9F"),
    "short_mid": hex_rgb("#3B7184"),
    "short_shd": hex_rgb("#275060"),
    "short_inner": hex_rgb("#1E3E4B"),
    "short_cuff": hex_rgb("#457E91"),
    "short_ink": hex_rgb("#16303B"),
    "stitch_hi": hex_rgb("#7BAFC0"),
    # Waist Drawstring & Antique-Brass Aglets
    "cord_lit": hex_rgb("#F5EFE0"),
    "cord_mid": hex_rgb("#E5DAC4"),
    "cord_shd": hex_rgb("#BEB095"),
    "cord_ink": hex_rgb("#5D5140"),
    "brass_lit": hex_rgb("#E4BF76"),
    "brass_mid": hex_rgb("#BC934C"),
    "brass_shd": hex_rgb("#7B5E2E"),
    # Striped Cream Crew Socks
    "sock_lit": hex_rgb("#FAF6EC"),
    "sock_mid": hex_rgb("#EFE7D6"),
    "sock_shd": hex_rgb("#D2C7B0"),
    "sock_teal": hex_rgb("#3A7084"),
    "sock_gold": hex_rgb("#E6A339"),
    # Streetwear Cream & Teal Low-Top Sneakers
    "shoe_canvas": hex_rgb("#EFE9DC"),
    "shoe_canvas_hi": hex_rgb("#F9F5EC"),
    "shoe_canvas_shd": hex_rgb("#D3C9B6"),
    "shoe_sole": hex_rgb("#F6F4EE"),
    "shoe_tread": hex_rgb("#29323D"),
    "shoe_teal": hex_rgb("#396F82"),
    "shoe_teal_hi": hex_rgb("#548FA2"),
    "shoe_navy": hex_rgb("#23364B"),
    "shoe_lace": hex_rgb("#798390"),
    "shoe_collar": hex_rgb("#263445"),
    "shoe_ink": hex_rgb("#2A3038"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_COLLAR = ((0.00, 0.44), (0.54, 0.64))
ZONE_LIMB_SKIN = ((0.44, 0.72), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.72, 0.88), (0.54, 0.64))
ZONE_WAIST_CORD = ((0.88, 1.00), (0.54, 0.64))
ZONE_SLEEVE = ((0.00, 1.00), (0.34, 0.54))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.08, 0.25))
ZONE_SOCK = ((0.00, 0.42), (0.00, 0.08))
ZONE_SHOE = ((0.42, 1.00), (0.00, 0.08))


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


def _draw_mountain_sunrise_graphic(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
) -> None:
    """Paint the iconic tee-shorts golden-sun + twin teal/navy mountains chest graphic."""
    lx = (u_grid - cx) / max(1e-6, scale_u)
    ly = (v_grid - cy) / max(1e-6, scale_v)
    aa = 0.022

    # 1. Warm rising amber sun tucked behind the twin peaks
    r_sun = np.sqrt((lx + 0.06) ** 2 + (ly - 0.14) ** 2)
    sun_mask = (1.0 - smoothstep(0.46 - aa, 0.46 + aa, r_sun)) * smoothstep(-0.32, -0.25, ly)
    blend_rgb(buf, sun_mask, PAL["sun_mid"])
    # Subtle warm sunlit crescent highlight at upper-left of sun
    r_hi = np.sqrt((lx + 0.14) ** 2 + (ly - 0.25) ** 2)
    blend_rgb(buf, sun_mask * (1.0 - smoothstep(0.24, 0.40, r_hi)) * 0.55, PAL["sun_lit"])
    # Subtle warm amber horizon rays hugging the sun rim
    blend_rgb(buf, sun_mask * smoothstep(0.36, 0.46, r_sun) * 0.35, PAL["sun_shd"])

    # 2. Left petrol-teal mountain peak (mid-ground)
    d_mtn_l = _sd_polygon(lx, ly, [
        (-0.92, -0.34),
        (-0.34, 0.38),
        (0.18, -0.34),
    ])
    mtn_l_fill = 1.0 - smoothstep(-aa, aa, d_mtn_l)
    blend_rgb(buf, mtn_l_fill, PAL["mtn_teal"])
    # Sunlit right slope highlight on the teal peak
    d_mtn_l_hi = _sd_polygon(lx, ly, [
        (-0.34, 0.38),
        (-0.18, 0.15),
        (-0.36, 0.08),
        (-0.24, -0.10),
        (0.06, -0.34),
        (0.18, -0.34),
    ])
    blend_rgb(buf, mtn_l_fill * (1.0 - smoothstep(-aa, aa, d_mtn_l_hi)) * 0.65, PAL["mtn_teal_hi"])

    # 3. Right deep slate-navy mountain peak (foreground, overlapping teal peak!)
    d_mtn_r = _sd_polygon(lx, ly, [
        (-0.46, -0.34),
        (0.22, 0.24),
        (0.94, -0.34),
    ])
    mtn_r_fill = 1.0 - smoothstep(-aa, aa, d_mtn_r)
    blend_rgb(buf, mtn_r_fill, PAL["mtn_navy"])
    # Crisp lit ridge facet on the left-facing slope catching the golden sun
    d_mtn_r_hi = _sd_polygon(lx, ly, [
        (-0.46, -0.34),
        (0.22, 0.24),
        (0.10, -0.02),
        (-0.08, -0.12),
        (-0.16, -0.34),
    ])
    blend_rgb(buf, mtn_r_fill * (1.0 - smoothstep(-aa, aa, d_mtn_r_hi)) * 0.55, PAL["mtn_navy_hi"])

    # 4. Crisp subtle base horizon rule & tiny wave accent bar under the peaks
    d_base = _sd_segment(lx, ly, -0.94, -0.36, 0.96, -0.36)
    blend_rgb(buf, 1.0 - smoothstep(0.026, 0.048, d_base), PAL["mtn_ink"])
    d_sub = _sd_segment(lx, ly, -0.58, -0.49, 0.58, -0.49)
    blend_rgb(buf, (1.0 - smoothstep(0.018, 0.036, d_sub)) * 0.72, PAL["mtn_teal"])


# -----------------------------------------------------------------------------
# Skin Tone Sampling Helpers (Cheek for NeckSkin, Wrist/Hand for Bare Arms/Legs!)
# -----------------------------------------------------------------------------

def _sample_skin_tones(
    src_arr: np.ndarray,
    mannequin_obj: bpy.types.Object,
) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """Sample cheek median (for NeckSkin) and wrist/hand median (for BareArm & BareLeg)."""
    sh, sw = src_arr.shape[0], src_arr.shape[1]

    # 1. Cheek skin median
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_c = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_c):
        mc = np.median(cheek_patch[valid_c, :3], axis=0)
        cheek_rgb = (float(mc[0]), float(mc[1]), float(mc[2]))
    else:
        cheek_rgb = (0.9451, 0.8706, 0.8392)

    # 2. Wrist/hand skin median directly from MannequinBody's LeftWrist/RightWrist UV loops!
    vgs = {vg.index: vg.name for vg in mannequin_obj.vertex_groups}
    uv_layer = mannequin_obj.data.uv_layers.get("UVMap")
    wrist_samples = []
    if uv_layer is not None:
        for poly in mannequin_obj.data.polygons:
            bns = [
                vgs[max(mannequin_obj.data.vertices[vi].groups, key=lambda g: g.weight).group]
                for vi in poly.vertices
                if mannequin_obj.data.vertices[vi].groups
            ]
            if any(b in ("LeftWrist", "RightWrist", "LeftForearm", "RightForearm") for b in bns):
                if any(mannequin_obj.data.vertices[vi].co.z < 0.96 for vi in poly.vertices):
                    for li in poly.loop_indices:
                        u0, v0 = uv_layer.data[li].uv.x, uv_layer.data[li].uv.y
                        px = min(sw - 1, max(0, int(u0 * sw)))
                        py = min(sh - 1, max(0, int(v0 * sh)))
                        if src_arr[py, px, 3] > 0.95 and src_arr[py, px, 0] > 0.72:
                            wrist_samples.append(src_arr[py, px, :3])
    if wrist_samples:
        mw = np.median(np.array(wrist_samples, dtype=np.float32), axis=0)
        limb_rgb = (float(mw[0]), float(mw[1]), float(mw[2]))
    else:
        limb_rgb = (0.9608, 0.8314, 0.8039)

    return cheek_rgb, limb_rgb


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cotton Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_tee_shorts_atlas(
    base_atlas_path: Path,
    mannequin_obj: bpy.types.Object,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse soft-cotton cel atlas for `tee-shorts`."""
    half = size // 2

    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = src_img.size[0], src_img.size[1]
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    cheek_skin, limb_skin = _sample_skin_tones(src_arr, mannequin_obj)
    neck_shd = (cheek_skin[0] * 0.90, cheek_skin[1] * 0.83, cheek_skin[2] * 0.80)
    limb_shd = (limb_skin[0] * 0.93, limb_skin[1] * 0.87, limb_skin[2] * 0.85)
    limb_hi = (min(1.0, limb_skin[0] * 1.02), min(1.0, limb_skin[1] * 1.02), min(1.0, limb_skin[2] * 1.02))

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
    # ZONE A: Warm Cream Cotton T-Shirt Torso
    # v in [0.00..0.055] = clean single-color inner hem return (OutlineTaper = 1.0)
    # v in [0.055..1.00] = outer cotton tee surface
    # u=0.50 FRONT CENTER, u=0.25 CHAR-R, u=0.75 CHAR-L, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    in_outer_tee = smoothstep(0.052, 0.058, v)

    # 1. Soft everyday cotton form shading (sunlit chest/shoulder lift + side waist depth)
    chest_hi = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.09, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.34, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.58 * in_outer_tee, PAL["tee_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.20, v)
    blend_rgb(sub, side_ao * 0.48 * in_outer_tee, PAL["tee_shd"])

    # Subtle side body tailored seams (char-R u=0.25, char-L u=0.75)
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.07), (su, 0.34), (su, 0.62),
                        width=0.0022, ink_rgb=PAL["tee_ink"], ink_strength=0.45)

    # Subtle collar-drop shadow hugging neckline
    collar_ao = smoothstep(0.86, 0.96, v) * 0.45
    blend_rgb(sub, collar_ao * in_outer_tee, PAL["tee_shd"])

    # 2. Iconic Mountain-Sunrise Graphic (painted BEFORE cloth fold lighting!)
    _draw_mountain_sunrise_graphic(
        sub, u, v,
        cx=0.50,
        cy=0.555 if not is_male else 0.570,
        scale_u=0.090 if not is_male else 0.098,
        scale_v=0.132 if not is_male else 0.116,
    )

    # Small woven coastal-teal & gold brand tab stitched near the lower-left front hem!
    d_tab = _sd_polygon(u, v, [(0.618, 0.068), (0.644, 0.068), (0.644, 0.108), (0.618, 0.108)])
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_tab)) * in_outer_tee, PAL["short_mid"])
    d_tab_dot = np.sqrt(((u - 0.631) / 0.006) ** 2 + ((v - 0.088) / 0.009) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.75, 1.15, d_tab_dot)) * in_outer_tee, PAL["sun_mid"])

    # Subtle double-needle bottom hem topstitching (v ~ 0.095 & 0.108)
    for hv in (0.092, 0.105):
        dash = (np.sin(u * 145.0 * math.pi * 2.0) > -0.10).astype(np.float32)
        st_m = (1.0 - smoothstep(0.0020, 0.0046, np.abs(v - hv))) * dash * in_outer_tee
        blend_rgb(sub, st_m * 0.52, PAL["tee_ink"])
    # Crisp bottom hem lip ink definition
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.058))) * 0.72, PAL["tee_ink"])

    # 3. Soft HoYoverse Cotton Tee Drape Folds (applied OVER graphic & base shading!)
    # Gentle armpit-to-chest diagonal cotton tension folds (softer & lighter than heavy hoodie fleece!)
    paint_cel_fold(sub, u, v, (0.285, 0.64), (0.335, 0.57), (0.392, 0.49),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.715, 0.64), (0.665, 0.57), (0.608, 0.49),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))
    # Subtle waist-to-hem vertical relaxed cotton drape creases
    paint_cel_fold(sub, u, v, (0.365, 0.36), (0.352, 0.22), (0.345, 0.09),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.25, ink_strength=0.44,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.81, 0.78), highlight_tint=(1.05, 1.05, 1.04))
    paint_cel_fold(sub, u, v, (0.635, 0.36), (0.648, 0.22), (0.655, 0.09),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.25, ink_strength=0.44,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.81, 0.78), highlight_tint=(1.05, 1.05, 1.04))
    # Back shoulder-blade & lumbar drape creases so Back view feels like soft draped jersey!
    paint_cel_fold(sub, u, v, (0.215, 0.65), (0.165, 0.54), (0.115, 0.40),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.785, 0.65), (0.835, 0.54), (0.885, 0.40),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.04, 0.25), (0.12, 0.21), (0.21, 0.24),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.83, 0.80, 0.77), highlight_tint=(1.05, 1.05, 1.04))
    paint_cel_fold(sub, u, v, (0.96, 0.25), (0.88, 0.21), (0.79, 0.24),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.83, 0.80, 0.77), highlight_tint=(1.05, 1.05, 1.04))

    # Fine combed-cotton jersey micro-weave
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=210.0, weave_freq_v=175.0, fleece_mottle=0.012, seed=17)

    # Clean uniform single-color inner hem return (v < 0.055 -> zero pattern, zero Z-fighting!)
    blend_rgb(sub, 1.0 - in_outer_tee, PAL["tee_inner"])

    # =========================================================================
    # ZONE B: Sculpted 3D Rolled Ribbed Crewneck Collar
    # v in [0.00..0.78] = outer ribbed knit collar band
    # v in [0.78..1.00] = clean single-color 90° inward return wall (OutlineTaper = 1.0)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., 3] = 1.0
    in_c_out = 1.0 - smoothstep(0.76, 0.79, v)
    in_c_in = smoothstep(0.76, 0.79, v)

    sub[..., :3] = PAL["tee_rib"]
    c_wave = np.cos(u * 46.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_c_out * 0.36, PAL["tee_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, c_wave) * in_c_out * 0.50, PAL["tee_shd"])
    # Subtle top-crest highlight & crisp coverstitch base seam line
    blend_rgb(sub, smoothstep(0.45, 0.72, v) * in_c_out * 0.36, PAL["tee_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.030, 0.085, v)) * in_c_out * 0.88, PAL["tee_ink"])
    # Subtle inner edge rim definition right before the 90-deg inward turn
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, np.abs(v - 0.74))) * 0.48, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=95.0, weave_freq_v=55.0, fleece_mottle=0.010, seed=29)
    # Clean single-color inner collar return wall!
    blend_rgb(sub, in_c_in, PAL["tee_inner"])

    # =========================================================================
    # ZONE C: Wrist-Matched Bare Limb Skin (BareArm & BareLeg) + Cheek-Matched NeckSkin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LIMB_SKIN)
    sub[..., :3] = limb_skin
    sub[..., 3] = 1.0
    # Very gentle natural limb volume shading (keeps 100% seamless match at wrist u/v edges!)
    inner_limb = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    limb_fade = smoothstep(0.08, 0.24, v) * (1.0 - smoothstep(0.84, 0.96, v))
    blend_rgb(sub, inner_limb * limb_fade * 0.36, limb_shd)
    outer_limb = (1.0 - smoothstep(0.06, 0.30, np.abs(u - 0.50))) * limb_fade
    blend_rgb(sub, outer_limb * 0.26, limb_hi)

    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = cheek_skin
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.68, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, neck_shd)

    # =========================================================================
    # ZONE D: Waist Drawstring Cord + Antique-Brass Aglets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_WAIST_CORD)
    sub[..., :3] = PAL["cord_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.45, PAL["cord_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.16, np.minimum(u, 1.0 - u))) * 0.55, PAL["cord_shd"])
    # Subtle braided diagonal cord ridges
    braid = np.sin((u * 8.0 + v * 28.0) * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.3, -0.95, braid) * 0.26, PAL["cord_shd"])
    # Antique-brass metal aglet tips at cord ends (v > 0.84)
    in_aglet = smoothstep(0.83, 0.86, v)
    blend_rgb(sub, in_aglet, PAL["brass_mid"])
    blend_rgb(sub, in_aglet * (1.0 - smoothstep(0.12, 0.36, np.abs(u - 0.50))) * 0.62, PAL["brass_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.845))) * 0.82, PAL["cord_ink"])

    # =========================================================================
    # ZONE E: Relaxed Short Sleeves
    # v in [0.00..0.14] = clean single-color inner sleeve cuff return (OutlineTaper = 1.0)
    # v in [0.14..1.00] = outer cotton short sleeve (u=0.50 = outer lateral arm)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    in_slv_out = smoothstep(0.135, 0.145, v)

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.88, v)
    blend_rgb(sub, outer_hi * 0.55 * in_slv_out, PAL["tee_lit"])
    inner_arm = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.52 * in_slv_out, PAL["tee_shd"])

    # Crisp double-needle sleeve hem topstitching & subtle folded hem edge
    for sv in (0.195, 0.215):
        dash = (np.sin(u * 96.0 * math.pi * 2.0) > -0.10).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - sv))) * dash * 0.54 * in_slv_out, PAL["tee_ink"])
    # Subtle warm sand hem band rim right at the folded cuff edge (matches tee-shorts.png sleeve edge!)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.148))) * 0.70, PAL["tee_ink"])

    # Soft cotton short-sleeve drape creases
    paint_cel_fold(sub, u, v, (0.12, 0.68), (0.24, 0.52), (0.36, 0.30),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.88, 0.68), (0.76, 0.52), (0.64, 0.30),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.79, 0.76), highlight_tint=(1.06, 1.06, 1.05))

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=43)
    # Clean single-color inner sleeve hem return!
    blend_rgb(sub, 1.0 - in_slv_out, PAL["tee_inner"])

    # =========================================================================
    # ZONE F1: Petrol-Teal Shorts Pelvis / Hip / Slanted Pockets / Fly J-Stitch
    # u=0.50 FRONT CENTER, u=0.25 CHAR-R HIP, u=0.75 CHAR-L HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["short_mid"]
    sub[..., 3] = 1.0

    # Broad cotton-twill form lighting (seamless with ZONE_BOTTOM!)
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["short_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["short_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["short_shd"])

    # Waistband seam + subtle topstitching + front metal eyelets for drawstring
    paint_seam_line(sub, u, v, (0.00, 0.76), (0.50, 0.76), (1.00, 0.76),
                    width=0.0040, ink_rgb=PAL["short_ink"], ink_strength=0.72)
    for eu in (0.482, 0.518):
        d_eye = np.sqrt(((u - eu) / 0.008) ** 2 + ((v - 0.84) / 0.036) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, d_eye), PAL["brass_mid"])
        blend_rgb(sub, 1.0 - smoothstep(0.35, 0.60, d_eye), PAL["short_ink"])

    # Front fly J-stitch + crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.75), (0.50, 0.42), (0.50, 0.12),
                    width=0.0034, ink_rgb=PAL["short_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.528, 0.75), (0.528, 0.44), (0.506, 0.26),
                    width=0.0024, ink_rgb=PAL["stitch_hi"], ink_strength=0.68, stitch_dash_count=10)

    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.34, 0.52),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.58,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.66, 0.70, 0.74), highlight_tint=(1.15, 1.16, 1.18))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.66, 0.52),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.58,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.66, 0.70, 0.74), highlight_tint=(1.15, 1.16, 1.18))

    # Slanted side hip pockets with crisp topstitching (signature detail from tee-shorts.png!)
    paint_seam_line(sub, u, v, (0.382, 0.75), (0.345, 0.48), (0.305, 0.18),
                    width=0.0040, ink_rgb=PAL["short_ink"], ink_strength=0.84)
    paint_seam_line(sub, u, v, (0.394, 0.75), (0.358, 0.48), (0.318, 0.18),
                    width=0.0022, ink_rgb=PAL["stitch_hi"], ink_strength=0.72, stitch_dash_count=12)
    paint_seam_line(sub, u, v, (0.618, 0.75), (0.655, 0.48), (0.695, 0.18),
                    width=0.0040, ink_rgb=PAL["short_ink"], ink_strength=0.84)
    paint_seam_line(sub, u, v, (0.606, 0.75), (0.642, 0.48), (0.682, 0.18),
                    width=0.0022, ink_rgb=PAL["stitch_hi"], ink_strength=0.72, stitch_dash_count=12)

    # Outer side seams at u=0.25 and u=0.75 (continuous with ZONE_BOTTOM outer seam at u=0.50!)
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.96), (su, 0.50), (su, 0.02),
                        width=0.0034, ink_rgb=PAL["short_ink"], ink_strength=0.75)

    # Back seat center seam + clean tailored back welt pockets (with tiny button dots!)
    paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.50), (0.004, 0.06),
                    width=0.0034, ink_rgb=PAL["short_ink"], ink_strength=0.72)
    for pu_a, pu_b in ((0.065, 0.175), (0.825, 0.935)):
        paint_seam_line(sub, u, v, (pu_a, 0.56), (0.5 * (pu_a + pu_b), 0.55), (pu_b, 0.56),
                        width=0.0044, ink_rgb=PAL["short_ink"], ink_strength=0.82)
        paint_seam_line(sub, u, v, (pu_a, 0.62), (0.5 * (pu_a + pu_b), 0.61), (pu_b, 0.62),
                        width=0.0022, ink_rgb=PAL["stitch_hi"], ink_strength=0.65, stitch_dash_count=8)
        pc = 0.5 * (pu_a + pu_b)
        d_b = np.sqrt(((u - pc) / 0.009) ** 2 + ((v - 0.51) / 0.036) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.15, d_b), PAL["short_ink"])

    paint_cel_fold(sub, u, v, (0.02, 0.24), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.72), highlight_tint=(1.15, 1.16, 1.18))
    paint_cel_fold(sub, u, v, (0.98, 0.24), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.64, 0.68, 0.72), highlight_tint=(1.15, 1.16, 1.18))

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=180.0, weave_freq_v=90.0, fleece_mottle=0.016, seed=53)

    # =========================================================================
    # ZONE F2: Cuffed Petrol-Teal Shorts Legs
    # v in [0.00..0.075] = clean single-color inner cuff return (OutlineTaper = 1.0)
    # v in [0.075..0.245] = 3D folded rolled cuff band with crisp topstitching
    # v in [0.245..1.000] = main shorts thigh cloth (u=0.50 OUTER, u=0.75 FRONT, u=0.25 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["short_mid"]
    sub[..., 3] = 1.0
    in_leg_out = smoothstep(0.072, 0.078, v)

    # 1. Broad soft cotton-twill form lighting
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.56 * in_leg_out, PAL["short_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34) * in_leg_out, PAL["short_lit"])

    # Outer lateral side seam (u = 0.50) + inner tailored inseam (u = 0 / 1)
    paint_seam_line(sub, u, v, (0.50, 0.08), (0.50, 0.54), (0.50, 0.99),
                    width=0.0036, ink_rgb=PAL["short_ink"], ink_strength=0.74)
    paint_seam_line(sub, u, v, (0.514, 0.25), (0.514, 0.62), (0.514, 0.98),
                    width=0.0020, ink_rgb=PAL["stitch_hi"], ink_strength=0.62, stitch_dash_count=16)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.68 * in_leg_out, PAL["short_ink"])

    # 2. 3D Folded Cuffed Hem Band (v in [0.078..0.235])
    in_cuff_band = smoothstep(0.074, 0.082, v) * (1.0 - smoothstep(0.228, 0.238, v))
    blend_rgb(sub, in_cuff_band, PAL["short_cuff"])
    # Subtle highlight on rolled cuff face + dark cast shadow just above & below fold crease
    blend_rgb(sub, in_cuff_band * smoothstep(0.11, 0.19, v) * 0.32, PAL["short_lit"])
    blend_rgb(sub, smoothstep(0.235, 0.245, v) * (1.0 - smoothstep(0.250, 0.295, v)) * 0.48, PAL["short_shd"])
    # Crisp cuff top edge seam + contrast topstitch dashes + bottom fold lip ink
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.234))) * 0.84, PAL["short_ink"])
    dash_c = (np.sin(u * 110.0 * math.pi * 2.0) > -0.10).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.205))) * dash_c * 0.68, PAL["stitch_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.078))) * 0.85, PAL["short_ink"])

    # 3. Soft Draped Shorts Cel Folds
    paint_cel_fold(sub, u, v, (0.86, 0.84), (0.80, 0.56), (0.76, 0.28),
                   shadow_width=0.038, highlight_width=0.028, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.28, ink_strength=0.34,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.72, 0.76, 0.80), highlight_tint=(1.12, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.96, 0.76), (0.85, 0.62), (0.74, 0.48),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.36,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.70, 0.74, 0.78), highlight_tint=(1.12, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.16, 0.80), (0.22, 0.54), (0.27, 0.28),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.26, ink_strength=0.34,
                   ink_rgb=PAL["short_ink"], shadow_tint=(0.72, 0.76, 0.80), highlight_tint=(1.12, 1.13, 1.15))

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=165.0, weave_freq_v=145.0, fleece_mottle=0.016, seed=61)
    # Clean single-color inner cuff return!
    blend_rgb(sub, 1.0 - in_leg_out, PAL["short_inner"])

    # =========================================================================
    # ZONE G: Ribbed Warm-Cream Crew Socks with Dual Petrol-Teal & Sun-Gold Stripes
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, s_wave) * 0.28, PAL["sock_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.34, PAL["sock_shd"])
    # Dual athletic stripes near sock cuff (matching tee sun-gold + shorts petrol-teal!)
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.038, np.abs(v - 0.73)), PAL["sock_teal"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.034, np.abs(v - 0.85)), PAL["sock_gold"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.58, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=85.0, weave_freq_v=65.0, fleece_mottle=0.010, seed=71)

    # =========================================================================
    # ZONE H: Detailed Streetwear Cream & Petrol-Teal Sneakers
    # u=0.50 TOE/TONGUE FRONT, u=0/1 HEEL BACK, v=0.00 SOLE -> v=1.00 ANKLE COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_canvas"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.32, 0.82, v) * (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.50))) * 0.38, PAL["shoe_canvas_hi"])

    # Vulcanized white rubber midsole + dark slate tread outsole + crisp teal foxing pinstripe!
    blend_rgb(sub, 1.0 - smoothstep(0.285, 0.305, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.072, 0.090, v), PAL["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, np.abs(v - 0.215))) * 0.85, PAL["shoe_teal"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.298)), PAL["shoe_ink"])

    # Cream rubber toe bumper + petrol-teal side swoop + deep slate-navy heel counter!
    toe_cap = (1.0 - smoothstep(0.16, 0.19, np.abs(u - 0.50))) * smoothstep(0.295, 0.315, v) * (1.0 - smoothstep(0.49, 0.53, v))
    blend_rgb(sub, toe_cap, PAL["shoe_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.51))) * (1.0 - smoothstep(0.16, 0.20, np.abs(u - 0.50))) * 0.65, PAL["shoe_ink"])

    heel_pan = (1.0 - smoothstep(0.13, 0.165, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.78, 0.82, v))
    blend_rgb(sub, heel_pan, PAL["shoe_navy"])

    # Signature angled petrol-teal side stripe/swoop matching tee-shorts.png sneakers!
    for sgn in (-1.0, 1.0):
        d_sw = _sd_segment(u, v, 0.50 + sgn * 0.19, 0.42, 0.50 + sgn * 0.36, 0.53)
        blend_rgb(sub, 1.0 - smoothstep(0.036, 0.052, d_sw), PAL["shoe_teal"])
        d_sw2 = _sd_segment(u, v, 0.50 + sgn * 0.22, 0.39, 0.50 + sgn * 0.34, 0.47)
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.026, d_sw2)) * 0.65, PAL["shoe_teal_hi"])

    # White tongue + 4 crisp slate-grey lace bars + padded dark collar
    tongue = (1.0 - smoothstep(0.095, 0.115, np.abs(u - 0.50))) * smoothstep(0.51, 0.55, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.58, 0.66, 0.74, 0.82):
        dl = _sd_segment(u, v, 0.415, lv, 0.585, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.025, dl)) * tongue, PAL["shoe_lace"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_collar"])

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
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def suppress_zone_outline_taper(
    obj: bpy.types.Object,
    zone: tuple[tuple[float, float], tuple[float, float]],
    v_lo: float | None = None,
    v_hi: float | None = None,
) -> None:
    """Set `OutlineTaper = 1.0` (`uv1.y = 0.0`) on polygons inside a zone's inner-return UV band."""
    uv0 = obj.data.uv_layers.get("UVMap")
    uv1 = obj.data.uv_layers.get("OutlineTaper")
    if uv0 is None or uv1 is None:
        return
    (zu0, zu1), (zv0, zv1) = zone
    u_min = 0.5 + 0.5 * zu0 - 1e-4
    u_max = 0.5 + 0.5 * zu1 + 1e-4
    v_cut_lo = (zv0 + (zv1 - zv0) * (0.008 + 0.984 * v_lo)) if v_lo is not None else -1.0
    v_cut_hi = (zv0 + (zv1 - zv0) * (0.008 + 0.984 * v_hi)) if v_hi is not None else 2.0
    for poly in obj.data.polygons:
        us = [uv0.data[li].uv.x for li in poly.loop_indices]
        vs = [uv0.data[li].uv.y for li in poly.loop_indices]
        if min(us) < u_min or max(us) > u_max:
            continue
        if v_lo is not None and min(vs) < v_cut_lo:
            continue
        if v_hi is not None and max(vs) > v_cut_hi:
            continue
        for li in poly.loop_indices:
            uv1.data[li].uv = (1.0, 0.0)


def verify_left_right_weight_symmetry(outfit_col: bpy.types.Collection) -> dict[str, tuple[int, int]]:
    """Assert exact Left == Right > 0 weighted-vertex symmetry across key paired limb bones."""
    pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    counts: dict[str, int] = {bn: 0 for p in pairs for bn in p}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
        obj_c: dict[str, int] = {}
        for v in obj.data.vertices:
            for g in v.groups:
                bn = vg_map.get(g.group, "")
                if bn in counts and g.weight > 0.05:
                    counts[bn] += 1
                    obj_c[bn] = obj_c.get(bn, 0) + 1
    report: dict[str, tuple[int, int]] = {}
    for l_bn, r_bn in pairs:
        lc, rc = counts[l_bn], counts[r_bn]
        report[l_bn.replace("Left", "")] = (lc, rc)
        if lc == 0 or lc != rc:
            # Diagnose per-object diff
            per_obj = []
            for obj in outfit_col.objects:
                if obj.type != "MESH":
                    continue
                vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
                ol = sum(1 for v in obj.data.vertices if any(vg_map.get(g.group) == l_bn and g.weight > 0.05 for g in v.groups))
                orr = sum(1 for v in obj.data.vertices if any(vg_map.get(g.group) == r_bn and g.weight > 0.05 for g in v.groups))
                if ol != orr:
                    per_obj.append(f"{obj.name}({ol}/{orr})")
            raise RuntimeError(f"Bone weight asymmetry on {l_bn}/{r_bn}: Left={lc}, Right={rc} diff={per_obj}")
    return report


# -----------------------------------------------------------------------------
# Main Garment Assembly for Cotton T-shirt & Shorts (`tee-shorts`)
# -----------------------------------------------------------------------------

def build_tee_shorts_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "tee-shorts"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_tee_shorts_atlas(template_atlas, mannequin, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "tee-shorts"), None)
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

    # -------------------------------------------------------------------------
    # 1. BaseSkin: Explicit Covered-Bone Culling (preserves Head + all 10 articulated fingers!)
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

    COVERED_BONES = {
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
    for f in bm.faces:
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom == "Head":
            continue
        if dom in COVERED_BONES:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.012 if not is_male else 0.006)
    z_hem = hips_z - (0.044 if not is_male else 0.056) * s
    z_neck_rim = neck_z + (0.001 if not is_male else 0.002) * s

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

    def torso_tee_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.20) -> tuple[float, float, float]:
        """Drape soft cotton tee preserving anatomical S-curve while keeping ribcage < LeftArm.x!"""
        ease_x = (0.0075 if not is_male else 0.0085) * s + extra_pad
        ease_f = (0.0095 if not is_male else 0.0105) * s + extra_pad
        ease_b = (0.0105 if not is_male else 0.0115) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped at 0.88 Head so boy/girl refits NEVER chop NeckSkin!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.022 * s, 0.050 * s, -0.046 * s, 0.046 * s, 0.22),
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
    # 3. Sculpted 3D Rolled Ribbed Crewneck Collar (48-seg, turning 90° cleanly into NeckSkin!)
    # -------------------------------------------------------------------------
    col_rx = (0.056 if not is_male else 0.064) * s
    col_yf = (0.054 if not is_male else 0.062) * s
    col_yb = (0.050 if not is_male else 0.058) * s
    # (v_uv, z_base, dr_x, dr_f, dr_b) — proud sculpted 1.9 cm ribbed collar rolling 90° inward into NeckSkin!
    collar_specs = [
        (0.00, z_neck_rim - 0.020 * s,  0.0095 * s,  0.0095 * s,  0.0085 * s),  # outer stitched base on tee
        (0.18, z_neck_rim - 0.013 * s,  0.0110 * s,  0.0110 * s,  0.0095 * s),  # proud lower ribbed band
        (0.46, z_neck_rim - 0.003 * s,  0.0082 * s,  0.0082 * s,  0.0072 * s),  # mid rolled band
        (0.68, z_neck_rim + 0.005 * s,  0.0036 * s,  0.0036 * s,  0.0032 * s),  # upper outer roll
        (0.77, z_neck_rim + 0.007 * s, -0.0010 * s, -0.0010 * s, -0.0010 * s),  # rounded top crest
        (0.84, z_neck_rim + 0.004 * s, -0.0075 * s, -0.0075 * s, -0.0070 * s),  # 90° inward turn into NeckSkin!
        (0.93, z_neck_rim - 0.007 * s, -0.0145 * s, -0.0140 * s, -0.0130 * s),  # single-color inner return wall
        (1.00, z_neck_rim - 0.018 * s, -0.0175 * s, -0.0165 * s, -0.0155 * s),  # tucked deep into NeckSkin
    ]
    n_col_u = 48
    collar_rings = []
    collar_vs = []
    for v_uv, z_c, drx, drf, drb in collar_specs:
        ring_c = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            # Crisp anatomical crewneck front scoop (reveals clean clavicle/neck V-curve!)
            scoop = (0.034 if not is_male else 0.028) * s * (max(0.0, cf) ** 1.65)
            nape_lift = 0.007 * s * (max(0.0, -cf) ** 1.40)
            rx_c = col_rx + drx
            yf_c = -(col_yf + drf)
            yb_c = col_yb + drb
            x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
            ring_c.append(Vector((x_p, y_p, z_c - scoop + nape_lift)))
        collar_rings.append(ring_c)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_CrewCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_chest_only, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    # Single-color inner collar return gets OutlineTaper = 1.0 (zero Z-fighting against NeckSkin!)
    suppress_zone_outline_taper(collar_obj, ZONE_COLLAR, v_lo=0.77)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED T-SHIRT + RELAXED SHORT SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.012 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)

    n_u = 48
    # Vertical rings 10..14 (4 steps) x 8 cols -> 2*(4+8) = 24-vert armhole welded 1-to-1 to 24-seg sleeves!
    # Ring 0 tucks inward + upward inside the tee hem (`v_uv=0.00`, OutlineTaper=1.0) for real 3D cloth hem!
    v_levels = [
        (0.000, z_hem + 0.010 * s,     -0.007 * s, 0.0, 0.0, 0.24),  # 0 inner hem return tucked inside!
        (0.058, z_hem,                 0.006 * s,  0.4, 0.3, 0.34),  # 1 crisp bottom tee hem lip
        (0.115, z_hem + 0.024 * s,     0.006 * s,  0.5, 0.4, 0.35),  # 2 hem overhang fold
        (0.185, z_hem + 0.058 * s,     0.005 * s,  0.4, 0.35, 0.34), # 3 lower waist
        (0.265, z_hem + 0.098 * s,     0.004 * s,  0.30, 0.30, 0.32),# 4 waist S-curve
        (0.355, z_hem + 0.142 * s,     0.003 * s,  0.20, 0.25, 0.28),# 5 upper waist
        (0.450, z_hem + 0.188 * s,     0.003 * s,  0.10, 0.20, 0.22),# 6 lower ribcage
        (0.545, z_hem + 0.232 * s,     0.003 * s,  0.05, 0.16, 0.18),# 7 chest / bust
        (0.600, sh_z - 0.112 * s,      0.002 * s,  0.0, 0.10, 0.15), # 8 below armpit
        (0.625, sh_z - 0.098 * s,      0.002 * s,  0.0, 0.08, 0.14), # 9
        (0.650, sh_z - 0.084 * s,      0.002 * s,  0.0, 0.06, 0.14), # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.10),  # 11
        (0.815, sh_z - 0.006 * s,      0.000 * s,  0.0, 0.0, 0.06),  # 12
        (0.890, sh_z + 0.012 * s,      -0.002 * s, 0.0, 0.0, 0.03),  # 13
        (0.950, sh_z + 0.025 * s,      -0.003 * s, 0.0, 0.0, 0.01),  # 14 <- armhole top (sleek shoulder slope!)
        (0.980, z_neck_rim - 0.015 * s, -0.002 * s, 0.0, 0.0, 0.00), # 15 meets outer CrewCollar base
        (1.000, z_neck_rim - 0.017 * s, -0.004 * s, 0.0, 0.0, 0.00), # 16 tucked inside CrewCollar
    ]

    # Measure ribcage half-width at v=0.545 so the relaxed casual tee drapes smoothly from ribcage
    # down over the hip (`x_outer_top_leg + 5 mm`) with ONE continuous natural curve (ZERO hip shelf kink!)
    _, _, rx_rib_anchor = torso_tee_bounds(z_hem + 0.232 * s, extra_pad=0.003 * s, waist_fill=0.18)
    rx_hem_target = x_outer_top_leg + 0.0045 * s

    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_tee_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.050 <= v_uv <= 0.545:
            # Smooth relaxed cotton tee silhouette from ribcage down to hem (subtle waist cinch + gentle drape!)
            t_drape = _sstep(0.058, 0.545, v_uv)
            # Subtle graceful waist contour (~6 mm narrower at mid-waist than straight chord on woman, ~4 mm on man)
            waist_cinch = (0.0065 if not is_male else 0.0045) * s * math.sin(t_drape * math.pi)
            rx_chord = rx_hem_target * (1.0 - t_drape) + rx_rib_anchor * t_drape - waist_cinch
            rx = max(rx, rx_chord)
            hem_w = 1.0 - _sstep(0.058, 0.32, v_uv)
            yf = min(yf, body.torso_draped(z_ring, ease_front=(0.012 if not is_male else 0.011) * s, waist_fill=0.10)[0] - 0.004 * s * hem_w)
            yb = max(yb, body.torso_draped(z_ring, ease_back=0.017 * s, waist_fill=0.10)[1] + 0.004 * s * hem_w)
        if iv in (12, 13, 14):
            # Keep upper-back shoulder profile sleek and athletic (zero hunched back bulge!)
            yb -= (0.005 if not is_male else 0.008) * s
        if iv == 0:
            # Inner bottom hem return tucked cleanly inside
            rx = max(0.08 * s, x_outer_top_leg - 0.006 * s)
        if iv >= 15:
            # Meet CrewCollar base smoothly around neck!
            t_in = 0.0 if iv == 15 else 1.0
            rx = col_rx + (0.0075 - 0.0055 * t_in) * s
            yf = -(col_yf + (0.0075 - 0.0055 * t_in) * s)
            yb = col_yb + (0.0065 - 0.0050 * t_in) * s

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            w_mod = (
                0.0028 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            scoop = (0.034 if not is_male else 0.028) * s * (max(0.0, cf) ** 1.65)
            nape_lift = 0.007 * s * (max(0.0, -cf) ** 1.40)
            if iv >= 15:
                z_cur = z_ring - scoop + nape_lift
            elif iv >= 12:
                # Smoothly scoop the front collarbone of TeeWhole into the CrewCollar opening so
                # the 3D rolled ribbed crewneck collar reads cleanly from Front, 3/4, Side & Back!
                t_col = _sstep(0.78, 0.955, v_uv)
                z_cur = z_ring - (scoop * 1.18) * t_col
            elif v_uv < 0.18 and iv > 0:
                # Subtle organic hem wave + gentle back shirt tail dip
                z_cur -= max(0.0, -cf) * 0.006 * s * (1.0 - v_uv / 0.18)
                z_cur += 0.0016 * s * math.sin(6.0 * az + 0.4) * (1.0 - v_uv / 0.18)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-seg relaxed short sleeves (with inner cuff return at idx=0..1 + 3-ring deltoid dome!)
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

        k_m = 1.08 if is_male else 1.00
        # Relaxed short sleeve extending smoothly to ~62% of upper arm (classic casual summer tee!)
        # Rings 0..1 form the single-color inner sleeve hem return tucked cleanly inside the cuff!
        t_hem = 0.62 if not is_male else 0.66
        slv_profile = [
            (p_sh.lerp(p_el, t_hem - 0.10), 0.032 * s * k_m, 0.000, 0.0, 0.0, None),  # inner return tucked near bicep!
            (p_sh.lerp(p_el, t_hem - 0.02), 0.044 * s * k_m, 0.085, 0.2, 0.0, None),  # inner lip roll
            (p_sh.lerp(p_el, t_hem),        0.049 * s * k_m, 0.145, 0.5, 0.3, None),  # crisp flared outer cuff hem!
            (p_sh.lerp(p_el, t_hem - 0.07), 0.048 * s * k_m, 0.260, 0.4, 0.3, None),
            (p_sh.lerp(p_el, t_hem - 0.16), 0.046 * s * k_m, 0.410, 0.25, 0.2, None),
            (p_sh.lerp(p_el, t_hem - 0.26), 0.045 * s * k_m, 0.570, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.32),         0.045 * s * k_m, 0.700, 0.08, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT from shoulder into arm!
            (p_sh.lerp(p_el, 0.24),         0.046 * s * k_m, 0.805, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.048 * s * k_m, 0.880, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.049 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif i < 2:
                # Keep inner cuff return aligned with the upper-arm axis
                tang = -arm_dir_u_n
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(2, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            upper_inner_ease = _sstep(0.42, 0.60, v_uv) * (1.0 - _sstep(0.76, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0018 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(4.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                # Concentric around bone axis (`out_shift = 0`), gentle inner armpit clearance only!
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
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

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
    # Suppress outlines on inner tee hem return, hidden neckline tuck, and inner short-sleeve hem returns!
    suppress_zone_outline_taper(tee_obj, ZONE_TORSO, v_hi=0.056)
    suppress_zone_outline_taper(tee_obj, ZONE_TORSO, v_lo=0.962)
    suppress_zone_outline_taper(tee_obj, ZONE_SLEEVE, v_hi=0.140)

    # -------------------------------------------------------------------------
    # 5. Concentric Anatomical Bare S-Curve Arms (Left & Right, Wrist-Matched Skin!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        k_arm = 1.06 if is_male else 1.00

        # Anatomical S-curve bare arm profile from high inside short sleeve -> sculpted bicep ->
        # sleek elbow -> gentle forearm curve -> snug oval wrist tucked 1.0 cm into BaseSkin hand!
        # (pt, r_lat, r_fwd, y_curve_off, v_uv)
        bare_arm_specs = [
            (p_wr + df * (0.011 * s),  0.0155 * s * k_arm, 0.0128 * s * k_arm,  0.000 * s, 0.00),  # tucked inside BaseSkin wrist!
            (p_wr + df * (0.002 * s),  0.0176 * s * k_arm, 0.0146 * s * k_arm,  0.000 * s, 0.05),  # exact wrist join!
            (p_el.lerp(p_wr, 0.88),    0.0192 * s * k_arm, 0.0168 * s * k_arm,  0.000 * s, 0.14),  # lower slim wrist
            (p_el.lerp(p_wr, 0.68),    0.0226 * s * k_arm, 0.0205 * s * k_arm, -0.001 * s, 0.28),  # mid forearm
            (p_el.lerp(p_wr, 0.42),    0.0268 * s * k_arm, 0.0252 * s * k_arm, -0.002 * s, 0.44),  # upper forearm swell
            (p_el.lerp(p_wr, 0.18),    0.0282 * s * k_arm, 0.0265 * s * k_arm,  0.000 * s, 0.56),
            (p_el,                     0.0278 * s * k_arm, 0.0262 * s * k_arm,  0.002 * s, 0.64),  # sleek anatomical elbow!
            (p_sh.lerp(p_el, 0.82),    0.0294 * s * k_arm, 0.0280 * s * k_arm,  0.001 * s, 0.74),  # lower bicep
            (p_sh.lerp(p_el, 0.62),    0.0315 * s * k_arm, 0.0305 * s * k_arm, -0.001 * s, 0.84),  # mid bicep right at cuff
            (p_sh.lerp(p_el, 0.42),    0.0322 * s * k_arm, 0.0312 * s * k_arm,  0.000 * s, 0.93),  # tucked high inside sleeve!
            (p_sh.lerp(p_el, 0.26),    0.0310 * s * k_arm, 0.0300 * s * k_arm,  0.000 * s, 1.00),  # inner upper arm cap
        ]

        arm_rings = []
        arm_vs = []
        n_au = 20
        pts_a = [item[0] for item in bare_arm_specs]
        for i, (pt, r_lat, r_fwd, y_off, v_uv) in enumerate(bare_arm_specs):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            c_pt = pt + Vector((0.0, y_off, 0.0))
            ring = [
                c_pt + out_ax * (math.cos(-math.pi + 2.0 * math.pi * iu / n_au) * r_lat)
                     + fwd_ax * (math.sin(-math.pi + 2.0 * math.pi * iu / n_au) * r_fwd)
                for iu in range(n_au)
            ]
            arm_rings.append(ring)
            arm_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, psh=p_sh, pel=p_el, d_u=du, l_u=lu, d_f=df, l_f=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(d_f) / l_f
                if tf < -0.18:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.88:
                    return {f"{side_name}Forearm": 1.0}
                # Smooth transition into 100% Wrist at the tucked socket so hand never detaches!
                t_wr = _sstep(0.88, 1.02, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        ba_obj = build_loft_mesh(
            f"{out_stem}_BareArm_{side}", arm_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=arm_vs, cap_bottom=True, cap_top=True,
        )
        # Suppress outline strictly on the tiny wrist-tuck cap (`v < 0.045`) and upper-arm cap (`v > 0.94`)
        suppress_zone_outline_taper(ba_obj, ZONE_LIMB_SKIN, v_hi=0.045)
        suppress_zone_outline_taper(ba_obj, ZONE_LIMB_SKIN, v_lo=0.940)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED CUFFED SHORTS MANIFOLD + ANATOMICAL BARE LEGS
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
            ease_front=(0.006 if not is_male else 0.005) * s - top_tuck,
            ease_back=0.013 * s - top_tuck,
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

    # Central curved crotch-saddle bridge (`K = 11` -> two exact 24-vert leg loops!)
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

        # 1. SLEEK ANATOMICAL S-CURVE BARE LEGS (both woman & man wear casual summer shorts!)
        z_bare_top = p_th.lerp(p_kn, 0.48 if not is_male else 0.56).z
        bare_zs = [
            p_ft.z + 0.05 * s,
            p_ft.z + 0.13 * s,
            p_ft.z + 0.21 * s,
            p_ft.z + 0.30 * s,
            p_kn.z - 0.05 * s,
            p_kn.z,
            p_kn.z + 0.06 * s,
            p_th.lerp(p_kn, 0.72).z,
            z_bare_top,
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
        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
        )

        # 2. SCULPTED 3D CUFFED SUMMER SHORTS LEGS (welded seamlessly to crotch loop at v=1.0!)
        # Woman: casual mid-thigh cuffed shorts (0.64); Man: relaxed just-above-knee summer shorts (0.76)!
        # Trim front ease (`ef = 0.006-0.008*s`), generous rear slack (`eb = 0.015-0.026*s`),
        # dense ~1.8 cm upper-hip rings, and real 3D folded cuff with single-color inner return (`v=0.00`)!
        t_sh_hem = 0.64 if not is_male else 0.76
        p_hem = p_th.lerp(p_kn, t_sh_hem)
        cuff_h = 0.024 * s
        short_levels = [
            # (z_l, x_sh, ex, ef, eb, v_uv, d_wave, z_wave)
            (p_hem.z + 0.014 * s,        0.004 * s, 0.006 * s, 0.0030 * s, 0.008 * s, 0.000, 0.0,  0.0),  # inner cuff return!
            (p_hem.z,                    0.009 * s, 0.023 * s, 0.0095 * s, 0.027 * s, 0.078, 0.45, 0.3),  # bottom cuff lip
            (p_hem.z + cuff_h * 0.55,    0.009 * s, 0.024 * s, 0.0100 * s, 0.028 * s, 0.160, 0.40, 0.2),  # proud folded cuff mid
            (p_hem.z + cuff_h,           0.008 * s, 0.022 * s, 0.0092 * s, 0.026 * s, 0.234, 0.35, 0.15), # top edge of folded cuff
            (p_hem.z + cuff_h + 0.006*s, 0.008 * s, 0.018 * s, 0.0072 * s, 0.023 * s, 0.252, 0.40, 0.15), # step-in into shorts body!
            (p_th.lerp(p_kn, t_sh_hem * 0.78).z, 0.006 * s, 0.016 * s, 0.0068 * s, 0.021 * s, 0.450, 0.30, 0.08),
            (z_crotch - 0.056 * s,       0.004 * s, 0.013 * s, 0.0062 * s, 0.018 * s, 0.680, 0.16, 0.0),
            (z_crotch - 0.036 * s,       0.003 * s, 0.012 * s, 0.0058 * s, 0.016 * s, 0.800, 0.08, 0.0),
            (z_crotch - 0.018 * s,       0.002 * s, 0.011 * s, 0.0055 * s, 0.014 * s, 0.910, 0.03, 0.0),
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
                w_r = 0.0026 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 8.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.6)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Single C1-continuous Hips -> Thigh ramp with shared lat_eff across z_crotch!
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
            return {f"{side_name}Thigh" if False else f"{side_n}Thigh": 1.0}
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
        leg_zone=ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )
    # Suppress outlines on the inner shorts-cuff return wall!
    suppress_zone_outline_taper(bottoms_obj, ZONE_BOTTOM, v_hi=0.074)

    # -------------------------------------------------------------------------
    # 7. Surface-Snapped Waist Drawstring Knot & Aglet Cords (DATA_TRANSFER weights!)
    # -------------------------------------------------------------------------
    z_waist_tie = z_hem - 0.008 * s
    yf_w, _, _ = body.torso_draped(z_waist_tie, ease_x=0.008 * s, ease_front=0.008 * s, ease_back=0.010 * s, waist_fill=0.04)
    y_waist_front = yf_w

    bpy.context.view_layer.update()

    def snap_pts_to_bottoms(pts: list[Vector], offset: float) -> list[Vector]:
        snapped: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fidx = bottoms_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > 0.0:
                    n_out = Vector((0.0, -1.0, 0.0))
                snapped.append(loc + n_out * offset)
            else:
                snapped.append(p)
        return snapped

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

    knot_spine = snap_pts_to_bottoms([
        Vector((-0.007 * s, y_waist_front - 0.005 * s, z_waist_tie)),
        Vector((0.000,      y_waist_front - 0.007 * s, z_waist_tie)),
        Vector((0.007 * s,  y_waist_front - 0.005 * s, z_waist_tie)),
    ], offset=0.0028 * s)
    o_knot = build_tube_along_spine(
        f"{out_stem}_WaistKnot", knot_spine, [0.0048 * s, 0.0062 * s, 0.0048 * s],
        ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.65, taper_val=0.25,
    )
    transfer_weights_from_bottoms(o_knot)

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        # Neat hanging drawstring tails trimmed above the crotch split!
        tail_pts = snap_pts_to_bottoms([
            Vector((sgn * 0.004 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.001 * s)),
            Vector((sgn * 0.010 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.014 * s)),
            Vector((sgn * 0.015 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.028 * s)),
            Vector((sgn * 0.018 * s, y_waist_front - 0.005 * s, z_waist_tie - 0.042 * s)),
        ], offset=0.0024 * s)
        o_tail = build_tube_along_spine(
            f"{out_stem}_WaistCord_{tag}", tail_pts, [0.0042 * s, 0.0046 * s, 0.0046 * s, 0.0038 * s],
            ZONE_WAIST_CORD, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.55, taper_val=0.25,
        )
        transfer_weights_from_bottoms(o_tail)

    # -------------------------------------------------------------------------
    # 8. Striped Crew Socks (-1.4 cm tuck into sneaker at 100% Foot!) & Streetwear Sneakers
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

        sock_h = (0.168 if not is_male else 0.180) * s
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + sock_h * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - 0.004 * s, yb_l + 0.004 * s, rx_l + 0.004 * s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                for iu in range(18)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
        )

        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.10),
            (0.028 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.28),
            (0.044 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.062 * s, 0.049 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.68),
            (0.082 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.86),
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

    sym_report = verify_left_right_weight_symmetry(outfit_col)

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
        "symmetry": sym_report,
    }


def main() -> None:
    results = [
        build_tee_shorts_body("woman", "tee-shorts"),
        build_tee_shorts_body("man", "tee-shorts-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "tee-shorts", "built": results}))


if __name__ == "__main__":
    main()
