r"""Dedicated Phase 2 High-Craft Authoring Script: Hoodie & Cargos (slot: `street-hoodie`).

Female-only casual streetwear outfit (`woman`, `girl`) ->
  `blender/anime-people/outfits/street-hoodie.blend` + `street-hoodie_atlas.png`
(No `-man.blend`, no headwear, no baked backpack straps on torso.)

Preserves the unmistakable palette & identity of `street-hoodie`:
  - Cozy dusty blush-rose relaxed pullover hoodie with subtle vertical fine-rib knit texture,
    closed double-walled resting hood (soft blush-cream interior lining), neat short cream
    drawstrings with warm tan aglets, compact white inner crewneck tee, 3D raised kangaroo
    pocket with topstitching, and blouson ribbed waist & wrist cuffs.
  - Warm sand/khaki relaxed utility cargo trousers with crisp 3D surface-snapped outer-thigh
    box-pleat flap pockets, outer double-stitch seam accent, natural knee/ankle drape folds,
    and cinched cuffed ankles tucked cleanly into the sneakers.
  - Crisp off-white chunky streetwear sneakers with warm sand side trim, horizontal taupe
    laces, and charcoal rubber outsole tread.

Run via:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_street_hoodie.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/street-hoodie.blend
  npm run blender:export-outfit -- --outfit street-hoodie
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
    # Signature cozy dusty blush-rose hoodie
    "hoodie_lit": hex_rgb("#EBB2BD"),
    "hoodie_mid": hex_rgb("#DC99A7"),
    "hoodie_shd": hex_rgb("#B67080"),
    "hoodie_rib": hex_rgb("#CC8695"),
    "hoodie_ink": hex_rgb("#6E3E4C"),
    "hood_lining": hex_rgb("#F6EBEE"),
    "inner_tee": hex_rgb("#F8F6F2"),
    # Cream hoodie drawstrings + warm tan aglets
    "cord_cream": hex_rgb("#F4EFE7"),
    "cord_shd": hex_rgb("#D6CEC2"),
    "cord_aglet": hex_rgb("#886E56"),
    "cord_aglet_shd": hex_rgb("#644F3C"),
    # Warm sand / khaki utility cargo pants
    "cargo_lit": hex_rgb("#E4D1B1"),
    "cargo_mid": hex_rgb("#CFB790"),
    "cargo_shd": hex_rgb("#A78D67"),
    "cargo_cuff": hex_rgb("#BFA67E"),
    "cargo_ink": hex_rgb("#5F4B35"),
    "cargo_stitch_hi": hex_rgb("#EEE2CD"),
    "cargo_snap": hex_rgb("#7A654F"),
    # Chunky off-white streetwear sneakers with warm sand accent
    "shoe_sole": hex_rgb("#FAF8F4"),
    "shoe_tread": hex_rgb("#484443"),
    "shoe_upper": hex_rgb("#F2EFE9"),
    "shoe_panel": hex_rgb("#E2DCD2"),
    "shoe_accent": hex_rgb("#C9B08A"),
    "shoe_lace": hex_rgb("#78716E"),
    "shoe_collar": hex_rgb("#D9D1C6"),
    "shoe_ink": hex_rgb("#4E4742"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_POCKET = ((0.00, 0.34), (0.54, 0.64))
ZONE_HOOD_OUT = ((0.34, 0.56), (0.54, 0.64))
ZONE_HOOD_IN = ((0.56, 0.72), (0.54, 0.64))
ZONE_INNER_TEE = ((0.72, 0.83), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.83, 0.92), (0.54, 0.64))
ZONE_HOOD_CORD = ((0.92, 1.00), (0.54, 0.64))
ZONE_SLEEVE = ((0.00, 1.00), (0.34, 0.54))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.08, 0.25))
ZONE_CARGO_POCKET = ((0.00, 0.28), (0.00, 0.08))
ZONE_CARGO_FLAP = ((0.28, 0.46), (0.00, 0.08))
ZONE_SHOE = ((0.46, 1.00), (0.00, 0.08))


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


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_hoodie_atlas(
    base_atlas_path: Path,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 soft-cloth cel atlas for `street-hoodie`."""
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
    # ZONE A: Dusty Rose Pullover Hoodie Torso (fine cozy knit rib + HoYoverse cel folds)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0

    # Broad soft matte-fleece form shading
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.35, 0.85, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.72) * 0.58, PAL["hoodie_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.13, 0.24, v)
    blend_rgb(sub, side_ao * 0.50, PAL["hoodie_shd"])

    # Subtle signature fine vertical sweater-knit ribbing (refined, tactile nod to street-hoodie ref!)
    knit_body = smoothstep(0.140, 0.155, v)
    fine_rib = np.cos(u * 46.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.30, 0.92, fine_rib) * knit_body * 0.12, PAL["hoodie_lit"])
    blend_rgb(sub, smoothstep(-0.30, -0.92, fine_rib) * knit_body * 0.14, PAL["hoodie_shd"])

    # Contact AO behind kangaroo pocket, beneath back hood, and under front V-collar
    d_pao = _sd_polygon(u, v, [(0.378, 0.145), (0.622, 0.145), (0.580, 0.445), (0.420, 0.445)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.028, d_pao)) * 0.44, PAL["hoodie_shd"])
    back_u = np.minimum(u, 1.0 - u)
    hood_back_ao = (1.0 - smoothstep(0.11, 0.20, back_u)) * smoothstep(0.62, 0.78, v)
    blend_rgb(sub, hood_back_ao * 0.58, PAL["hoodie_shd"])
    d_vshd = _sd_polygon(u, v, [(0.42, 0.90), (0.58, 0.90), (0.50, 0.73)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.032, d_vshd)) * 0.40, PAL["hoodie_shd"])

    # Tailored raglan diagonal stitch seams (no backpack straps!)
    for ax, ay, bx, by in [
        (0.425, 0.96, 0.282, 0.64),
        (0.575, 0.96, 0.718, 0.64),
        (0.075, 0.96, 0.218, 0.64),
        (0.925, 0.96, 0.782, 0.64),
    ]:
        paint_seam_line(
            sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.014), (bx, by),
            width=0.0028, ink_rgb=PAL["hoodie_ink"], ink_strength=0.68,
        )

    # Cozy HoYoverse hoodie cloth folds (front armpit tension + back shoulder drape + waist blouson)
    shd_tint_pink = (0.76, 0.68, 0.73)
    hi_tint_pink = (1.10, 1.09, 1.10)
    paint_cel_fold(
        sub, u, v, (0.285, 0.66), (0.335, 0.59), (0.398, 0.50),
        shadow_width=0.025, highlight_width=0.018, ink_width=0.0025,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.298, 0.53), (0.338, 0.45), (0.382, 0.37),
        shadow_width=0.021, highlight_width=0.014, ink_width=0.0022,
        shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.52,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.715, 0.66), (0.665, 0.59), (0.602, 0.50),
        shadow_width=0.025, highlight_width=0.018, ink_width=0.0025,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.702, 0.53), (0.662, 0.45), (0.618, 0.37),
        shadow_width=0.021, highlight_width=0.014, ink_width=0.0022,
        shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.52,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    # Back drape folds
    paint_cel_fold(
        sub, u, v, (0.215, 0.65), (0.165, 0.55), (0.110, 0.43),
        shadow_width=0.025, highlight_width=0.018, ink_width=0.0023,
        shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.785, 0.65), (0.835, 0.55), (0.890, 0.43),
        shadow_width=0.025, highlight_width=0.018, ink_width=0.0023,
        shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.04, 0.25), (0.13, 0.23), (0.22, 0.30),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
        shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.36,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.96, 0.25), (0.87, 0.23), (0.78, 0.30),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
        shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.36,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )

    # Gathered blouson drape above ribbed waistband
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.143, v_top=0.33, num_pleats=10, phase_offset=0.4,
        shadow_strength=0.42, highlight_strength=0.28, ink_rgb=PAL["hoodie_ink"],
        shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink, ink_strength=0.46,
    )

    # Ribbed Waistband Hem (v in [0.00, 0.143])
    rib_zone = 1.0 - smoothstep(0.140, 0.146, v)
    blend_rgb(sub, rib_zone, PAL["hoodie_rib"])
    rib_wave = np.cos(u * 28.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, rib_wave) * rib_zone * 0.30, PAL["hoodie_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, rib_wave) * rib_zone * 0.42, PAL["hoodie_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, rib_wave) * rib_zone * 0.62, PAL["hoodie_ink"])
    blend_rgb(sub, smoothstep(0.10, 0.142, v) * rib_zone * 0.38, PAL["hoodie_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.143))) * 0.88, PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.88, PAL["hoodie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=180.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=13)

    # =========================================================================
    # ZONE B: 3D Raised Kangaroo Pocket (matching cozy rose fleece + topstitching)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0
    p_hi = (1.0 - smoothstep(0.12, 0.44, np.abs(u - 0.50))) * smoothstep(0.22, 0.82, v)
    blend_rgb(sub, p_hi * 0.50, PAL["hoodie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.28, v)) * 0.48, PAL["hoodie_shd"])
    # Subtle matching vertical knit rib on pocket
    p_rib = np.cos(u * 16.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.30, 0.90, p_rib) * 0.10, PAL["hoodie_lit"])
    blend_rgb(sub, smoothstep(-0.30, -0.90, p_rib) * 0.12, PAL["hoodie_shd"])

    paint_cel_fold(
        sub, u, v, (0.20, 0.18), (0.34, 0.24), (0.46, 0.20),
        shadow_width=0.055, highlight_width=0.040, ink_width=0.007,
        shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.80, 0.18), (0.66, 0.24), (0.54, 0.20),
        shadow_width=0.055, highlight_width=0.040, ink_width=0.007,
        shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )

    flank = (1.0 - smoothstep(0.06, 0.125, np.minimum(u, 1.0 - u))) * smoothstep(0.12, 0.22, v)
    blend_rgb(sub, flank * 0.82, PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, v)) * 0.85, PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, 1.0 - v)) * 0.55, PAL["hoodie_shd"])

    # Refined fine dashed topstitching along top & slanted pocket entries
    for i in range(6):
        da = 0.175 + i * 0.112
        db = da + 0.068
        dd = _sd_segment(u, v, da, 0.870, db, 0.870)
        blend_rgb(sub, (1.0 - smoothstep(0.009, 0.017, dd)) * 0.56, PAL["hoodie_ink"])
    for side_u in (0.148, 0.852):
        for j in range(6):
            va = 0.14 + j * 0.128
            vb = va + 0.078
            dd = _sd_segment(u, v, side_u, va, side_u, vb)
            blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, dd)) * 0.56, PAL["hoodie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=65.0, weave_freq_v=55.0, fleece_mottle=0.012, seed=29)

    # =========================================================================
    # ZONE C: Matching Rose Hood Exterior (v=[0..0.88]) + Single-Color Soft Blush-Cream Interior (v=[0.88..1.00])
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HOOD_OUT)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0
    in_outer_hood = 1.0 - smoothstep(0.865, 0.880, v)
    blend_rgb(sub, smoothstep(0.42, 0.84, v) * in_outer_hood * 0.55, PAL["hoodie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.36, v)) * in_outer_hood * 0.62, PAL["hoodie_shd"])
    # Plush resting hood fold creases strictly on outer shell
    paint_cel_fold(
        sub, u, v, (0.06, 0.34), (0.35, 0.26), (0.68, 0.34),
        shadow_width=0.08, highlight_width=0.06, ink_width=0.009,
        shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.38, ink_strength=0.68,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.28, 0.62), (0.55, 0.54), (0.94, 0.62),
        shadow_width=0.07, highlight_width=0.05, ink_width=0.008,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=60.0, weave_freq_v=50.0, fleece_mottle=0.012, seed=37)
    # Clean single-color inner hood lining (zero stripes, zero Z-fighting!)
    in_inner_hood = smoothstep(0.870, 0.885, v)
    blend_rgb(sub, in_inner_hood, PAL["hood_lining"])

    sub, u, v = zone_slice(ZONE_HOOD_IN)
    sub[..., :3] = PAL["hood_lining"]
    sub[..., 3] = 1.0

    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["inner_tee"]
    sub[..., 3] = 1.0

    # Bare Anime Neck Skin matched to mannequin cheek median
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

    # Cream Drawstrings with Warm Tan Aglet Tips (matching ref!)
    sub, u, v = zone_slice(ZONE_HOOD_CORD)
    sub[..., :3] = PAL["cord_cream"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.minimum(u, 1.0 - u))) * 0.52, PAL["cord_shd"])
    # Bottom aglet tip (v in [0.00, 0.22] because spine builds top->bottom or bottom->top; put aglet at v >= 0.80!)
    # Note: spine goes from top (v=0) -> bottom (v=1), so aglet is at v >= 0.78!
    in_aglet = smoothstep(0.77, 0.80, v)
    blend_rgb(sub, in_aglet, PAL["cord_aglet"])
    blend_rgb(sub, in_aglet * (1.0 - smoothstep(0.10, 0.35, np.minimum(u, 1.0 - u))) * 0.55, PAL["cord_aglet_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.785))) * 0.80, PAL["cargo_ink"])

    # =========================================================================
    # ZONE D: Cozy Blouson Dusty-Rose Sleeves + Elbow/Wrist Gather Folds + Ribbed Cuffs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["hoodie_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.82, v)
    blend_rgb(sub, outer_hi * 0.52, PAL["hoodie_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, PAL["hoodie_shd"])

    # Matching subtle knit rib along sleeve body
    slv_body = smoothstep(0.156, 0.168, v)
    s_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.30, 0.92, s_rib) * slv_body * 0.10, PAL["hoodie_lit"])
    blend_rgb(sub, smoothstep(-0.30, -0.92, s_rib) * slv_body * 0.12, PAL["hoodie_shd"])

    # Elbow compression folds + forearm blouson folds + radiating wrist gather pleats
    paint_cel_fold(
        sub, u, v, (0.08, 0.59), (0.20, 0.56), (0.34, 0.51),
        shadow_width=0.035, highlight_width=0.024, ink_width=0.0032,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.60,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.92, 0.59), (0.80, 0.56), (0.66, 0.51),
        shadow_width=0.035, highlight_width=0.024, ink_width=0.0032,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.60,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.20, 0.42), (0.32, 0.34), (0.44, 0.25),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.52,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_cel_fold(
        sub, u, v, (0.80, 0.42), (0.68, 0.34), (0.56, 0.25),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.52,
        ink_rgb=PAL["hoodie_ink"], shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink,
    )
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.160, v_top=0.35, num_pleats=8, phase_offset=0.35,
        shadow_strength=0.48, highlight_strength=0.32, ink_rgb=PAL["hoodie_ink"],
        shadow_tint=shd_tint_pink, highlight_tint=hi_tint_pink, ink_strength=0.48,
    )

    # Ribbed Wrist Cuffs (v in [0.00, 0.160])
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)
    blend_rgb(sub, in_cuff, PAL["hoodie_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.32, PAL["hoodie_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.45, PAL["hoodie_shd"])
    blend_rgb(sub, smoothstep(-0.85, -0.98, c_wave) * in_cuff * 0.65, PAL["hoodie_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.160, v) * in_cuff * 0.40, PAL["hoodie_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160))) * 0.88, PAL["hoodie_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.88, PAL["hoodie_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=140.0, weave_freq_v=115.0, fleece_mottle=0.012, seed=43)

    # =========================================================================
    # ZONE E1: Cargo Pants Pelvis / Hip / Fly / Slanted Pockets
    # =========================================================================
    shd_tint_cargo = (0.76, 0.72, 0.66)
    hi_tint_cargo = (1.10, 1.09, 1.07)

    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.50, PAL["cargo_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["cargo_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.38, PAL["cargo_shd"])

    # Front fly stitch + crotch Y-tension folds + slanted utility hip pockets
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.14),
                    width=0.0030, ink_rgb=PAL["cargo_ink"], ink_strength=0.72)
    paint_cel_fold(
        sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
        shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
        shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.54,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
        shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
        shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.54,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_seam_line(sub, u, v, (0.390, 0.88), (0.372, 0.62), (0.360, 0.34),
                    width=0.0030, ink_rgb=PAL["cargo_ink"], ink_strength=0.68)
    paint_seam_line(sub, u, v, (0.610, 0.88), (0.628, 0.62), (0.640, 0.34),
                    width=0.0030, ink_rgb=PAL["cargo_ink"], ink_strength=0.68)

    # Outer hip tailored cargo double-stitch seam (continuous with u=0.50 outer leg seam!)
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, du_h)) * 0.65, PAL["cargo_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(du_h - 0.009))) * 0.52, PAL["cargo_stitch_hi"])

    # Back seat seam + under-seat drape creases
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["cargo_ink"], ink_strength=0.68)
    paint_cel_fold(
        sub, u, v, (0.02, 0.25), (0.09, 0.34), (0.17, 0.44),
        shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.62,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.98, 0.25), (0.91, 0.34), (0.83, 0.44),
        shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.62,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=170.0, weave_freq_v=85.0, fleece_mottle=0.015, seed=57)

    # =========================================================================
    # ZONE E2: Relaxed Utility Cargo Trouser Legs + Articulated Knee/Ankle Folds + Cuffed Ankles
    # u=0.50 = OUTER LATERAL LEG; u=0.75 = FRONT; u=0.25 = BACK; u=0/1 = INNER LEG
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.56, PAL["cargo_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.10, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), PAL["cargo_lit"])

    # Inseam & outer cargo double-stitched side seam (subtle warm sand highlight piping like ref!)
    in_leg_body = smoothstep(0.070, 0.080, v)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.minimum(u, 1.0 - u))) * 0.65, PAL["cargo_ink"])
    du_side = np.abs(u - 0.50)
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, du_side)) * in_leg_body * 0.68, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.0055, np.abs(du_side - 0.009))) * in_leg_body * 0.55, PAL["cargo_stitch_hi"])

    # Subtle contact AO shadow on the outer thigh behind the 3D Cargo Pocket (v in [0.56, 0.80], u near 0.50)
    d_cp_ao = _sd_polygon(u, v, [(0.39, 0.56), (0.61, 0.56), (0.61, 0.80), (0.39, 0.80)])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.026, d_cp_ao)) * 0.42, PAL["cargo_shd"])

    # Subtle tailored knee tuck seams on outer/inner flanks only (no blocky horizontal knee stamp!)
    for v_dart in (0.535, 0.455):
        for u_a, u_b in ((0.58, 0.64), (0.86, 0.92)):
            d_dt = _sd_segment(u, v, u_a, v_dart, u_b, v_dart)
            blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0042, d_dt)) * 0.34, PAL["cargo_ink"])

    # Soft HoYoverse cotton-twill cargo folds (upper thigh, gentle knee, back knee, pooled lower shin)
    paint_cel_fold(
        sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
        shadow_width=0.038, highlight_width=0.030, ink_width=0.0025,
        shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.30, ink_strength=0.44,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.91, 0.525), (0.80, 0.502), (0.68, 0.482),
        shadow_width=0.030, highlight_width=0.024, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.26, ink_strength=0.38,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.84, 0.448), (0.76, 0.462), (0.68, 0.472),
        shadow_width=0.024, highlight_width=0.018, ink_width=0.0016,
        shadow_side=1.0, shadow_strength=0.28, highlight_strength=0.20, ink_strength=0.30,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.07, 0.51), (0.24, 0.48), (0.43, 0.50),
        shadow_width=0.042, highlight_width=0.030, ink_width=0.0026,
        shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.50,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.08, 0.25), (0.48, 0.22), (0.92, 0.26),
        shadow_width=0.042, highlight_width=0.034, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_cel_fold(
        sub, u, v, (0.14, 0.16), (0.56, 0.14), (0.94, 0.17),
        shadow_width=0.038, highlight_width=0.032, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.56,
        ink_rgb=PAL["cargo_ink"], shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo,
    )
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.076, v_top=0.22, num_pleats=8, phase_offset=0.25,
        shadow_strength=0.42, highlight_strength=0.30, ink_rgb=PAL["cargo_ink"],
        shadow_tint=shd_tint_cargo, highlight_tint=hi_tint_cargo, ink_strength=0.46,
    )

    # Cinched Elastic/Ribbed Cargo Ankle Cuff (v in [0.00, 0.076])
    ank_cuff = 1.0 - smoothstep(0.073, 0.079, v)
    blend_rgb(sub, ank_cuff, PAL["cargo_cuff"])
    ak_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, ak_wave) * ank_cuff * 0.35, PAL["cargo_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.88, ak_wave) * ank_cuff * 0.55, PAL["cargo_shd"])
    blend_rgb(sub, smoothstep(0.048, 0.076, v) * ank_cuff * 0.50, PAL["cargo_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.076))) * 0.88, PAL["cargo_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=165.0, weave_freq_v=190.0, fleece_mottle=0.016, seed=67)

    # =========================================================================
    # ZONE F1: 3D Utility Cargo Pocket Body & Overhanging Flap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CARGO_POCKET)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0
    # Lit center pouch face + deep shaded side gusset walls (u < 0.14 or u > 0.86, v < 0.12)
    blend_rgb(sub, (1.0 - smoothstep(0.14, 0.38, np.abs(u - 0.50))) * smoothstep(0.18, 0.78, v) * 0.50, PAL["cargo_lit"])
    side_wall = 1.0 - smoothstep(0.08, 0.16, np.minimum(u, 1.0 - u))
    bot_wall = 1.0 - smoothstep(0.06, 0.15, v)
    blend_rgb(sub, np.maximum(side_wall, bot_wall) * 0.65, PAL["cargo_shd"])
    # Cast shadow right below the overhanging flap (v > 0.66)
    blend_rgb(sub, smoothstep(0.64, 0.86, v) * 0.62, PAL["cargo_shd"])
    # Center vertical box-pleat crease on cargo pocket
    d_pl = _sd_segment(u, v, 0.50, 0.16, 0.50, 0.78)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, d_pl)) * 0.52, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(u - 0.468))) * smoothstep(0.16, 0.24, v) * 0.30, PAL["cargo_lit"])
    # Subtle inner topstitching border (strictly on flat front face, clear of side gusset fold)
    d_bdr = np.minimum(np.minimum(np.abs(u - 0.20), np.abs(u - 0.80)), np.abs(v - 0.18))
    in_face = smoothstep(0.16, 0.21, u) * smoothstep(0.16, 0.21, 1.0 - u) * smoothstep(0.14, 0.19, v) * (1.0 - smoothstep(0.76, 0.82, v))
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, d_bdr)) * in_face * 0.48, PAL["cargo_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=65.0, weave_freq_v=65.0, fleece_mottle=0.012, seed=73)

    sub, u, v = zone_slice(ZONE_CARGO_FLAP)
    sub[..., :3] = PAL["cargo_lit"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.65, v)) * 0.40, PAL["cargo_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.15, v)) * 0.72, PAL["cargo_shd"])
    # Double-stitch seam around lower flap edge + matte bronze snap button
    d_fl_b = _sd_segment(u, v, 0.12, 0.18, 0.88, 0.18)
    blend_rgb(sub, (1.0 - smoothstep(0.016, 0.032, d_fl_b)) * 0.76, PAL["cargo_ink"])
    d_fl_t = _sd_segment(u, v, 0.10, 0.88, 0.90, 0.88)
    blend_rgb(sub, (1.0 - smoothstep(0.016, 0.032, d_fl_t)) * 0.76, PAL["cargo_ink"])
    d_snap = np.sqrt(((u - 0.50) / 0.065) ** 2 + ((v - 0.36) / 0.115) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.82, 1.12, d_snap), PAL["cargo_snap"])
    blend_rgb(sub, (1.0 - smoothstep(0.80, 1.15, np.abs(d_snap - 1.0) * 3.0)) * 0.65, PAL["cargo_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=55.0, weave_freq_v=35.0, fleece_mottle=0.010, seed=79)

    # =========================================================================
    # ZONE F2: Chunky Off-White Streetwear Sneakers (warm sand swoosh + taupe laces)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_upper"]
    sub[..., 3] = 1.0
    # Chunky platform midsole + charcoal outsole tread
    blend_rgb(sub, 1.0 - smoothstep(0.30, 0.32, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.080, 0.098, v), PAL["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.31))) * 0.82, PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.19))) * 0.32, PAL["shoe_ink"])

    # Soft stone-ivory toe mudguard & heel stabilizer overlay
    mudguard = (1.0 - smoothstep(0.20, 0.24, np.abs(u - 0.50))) * smoothstep(0.31, 0.33, v) * (1.0 - smoothstep(0.55, 0.59, v))
    heel_pan = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.31, 0.33, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, np.maximum(mudguard, heel_pan), PAL["shoe_panel"])

    # Warm sand/khaki streetwear side accent bar (matching street-hoodie ref!)
    swoop = (
        smoothstep(0.38, 0.42, v) * (1.0 - smoothstep(0.54, 0.58, v))
        * smoothstep(0.18, 0.22, np.abs(u - 0.50)) * (1.0 - smoothstep(0.38, 0.42, np.abs(u - 0.50)))
    )
    blend_rgb(sub, swoop, PAL["shoe_accent"])
    # Subtle heel tab accent matching cargo pants
    heel_tab = (1.0 - smoothstep(0.06, 0.09, np.minimum(u, 1.0 - u))) * smoothstep(0.74, 0.78, v) * (1.0 - smoothstep(0.90, 0.94, v))
    blend_rgb(sub, heel_tab, PAL["shoe_accent"])

    # Tongue + crisp horizontal taupe-grey laces (matching street-hoodie ref!)
    tongue = (1.0 - smoothstep(0.10, 0.125, np.abs(u - 0.50))) * smoothstep(0.54, 0.58, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.60, 0.67, 0.74, 0.81):
        dl = _sd_segment(u, v, 0.405, lv, 0.595, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.013, 0.023, dl)) * tongue, PAL["shoe_lace"])

    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_collar"])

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
    taper_val: float = 0.15,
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


def transfer_weights_from_surface(
    obj: bpy.types.Object,
    source_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = source_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def build_surface_snapped_cargo_box(
    name: str,
    target_obj: bpy.types.Object,
    leg_center_fn,
    sgn: float,
    z_bot: float,
    z_top: float,
    ang_half_deg: float,
    proud_dist: float,
    embed_dist: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    taper_val: float = 0.20,
) -> bpy.types.Object:
    """Build a crisp 3D box-profile cargo pocket or overhanging flap snapped directly onto
    `target_obj` (`BottomsWhole`) along outward surface normals, with exact transferred weights!

    Evaluates a `(nv x nu)` raised shell whose perimeter embeds `-embed_dist` into the pant leg
    and rises cleanly `+proud_dist` outward along the leg's outward normal — zero floating gaps,
    crisp 3D side gusset volume, and 100% flush deformation during walk/sit/stairs!
    """
    n_u = 14
    n_v = 9
    # Profile ramp along U (0..1) and V (0..1): sharp beveled 3D box edges (not a flat pancake!)
    u_prof = [0.00, 0.08, 0.16, 0.25, 0.34, 0.42, 0.50, 0.58, 0.66, 0.75, 0.84, 0.92, 1.00]
    u_elev = [0.00, 0.72, 0.96, 1.00, 1.00, 0.92, 0.86, 0.92, 1.00, 1.00, 0.96, 0.72, 0.00]  # subtle center box-pleat dip!
    v_prof = [0.00, 0.08, 0.18, 0.34, 0.52, 0.70, 0.84, 0.93, 1.00]
    v_elev = [0.00, 0.78, 0.98, 1.00, 1.00, 0.98, 0.95, 0.75, 0.00]
    n_u = len(u_prof)
    n_v = len(v_prof)

    ang_half = math.radians(ang_half_deg)
    rings: list[list[Vector]] = []
    for iv, fv in enumerate(v_prof):
        z_cur = z_bot + (z_top - z_bot) * fv
        bc = leg_center_fn(z_cur)
        ev = v_elev[iv]
        ring: list[Vector] = []
        for iu, fu in enumerate(u_prof):
            # Sweep from back-outer (-ang_half) -> outer (0) -> front-outer (+ang_half)
            # Keep Left (+X) and Right (-X) mirrored cleanly in world space!
            ang = (-ang_half + 2.0 * ang_half * fu)
            probe_dir = Vector((sgn * math.cos(ang), -math.sin(ang), 0.0)).normalized()
            probe = Vector((bc.x, bc.y, z_cur)) + probe_dir * 0.16
            ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(probe)
            if ok:
                out_n = nrm.normalized() if nrm.length_squared > 1e-8 else probe_dir
                if out_n.dot(probe_dir) < 0.0:
                    out_n = probe_dir
                # Blend surface normal with radial probe_dir for ultra-smooth 3D box face
                dir_n = (out_n * 0.75 + probe_dir * 0.25).normalized()
                elev = u_elev[iu] * ev
                offset = -embed_dist + (proud_dist + embed_dist) * elev
                ring.append(loc + dir_n * offset)
            else:
                ring.append(Vector((bc.x, bc.y, z_cur)) + probe_dir * (0.075 + proud_dist * u_elev[iu] * ev))
        rings.append(ring)

    # Ensure consistent outward winding on Left vs Right by reversing ring order on Right (-X)
    if sgn < 0.0:
        rings = [list(reversed(r)) for r in rings]

    obj = build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names,
        weight_fn=lambda _co: {"Hips": 1.0},
        closed_u=False, taper_val=taper_val, v_coords=v_prof,
    )
    transfer_weights_from_surface(obj, target_obj, bone_names)
    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for `street-hoodie` (Female-Only: woman -> refits girl)
# -----------------------------------------------------------------------------

def build_street_hoodie_body(body_key: str = "woman", out_stem: str = "street-hoodie") -> dict[str, Any]:
    is_male = False
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-hoodie"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_hoodie_atlas(template_atlas, atlas_path, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-hoodie"),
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

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_hood(co: Vector) -> dict[str, float]:
        t_hd = 0.14 * _sstep(neck_z + 0.01 * s, neck_z + 0.065 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit Covered-Bone Culling keeping Head + all 10 fingers + 2.8 cm forearm tuck)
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
        if dom in (
            "Hips", "Chest",
            "LeftArm", "RightArm",
            "LeftThigh", "RightThigh",
            "LeftLeg", "RightLeg",
            "LeftFoot", "RightFoot",
        ):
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin + Compact Solid-White InnerTee
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.016
    z_hem = hips_z - 0.048 * s
    z_rib_top = z_hem + 0.054 * s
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

    def torso_hoodie_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.24) -> tuple[float, float, float]:
        ease_x = 0.010 * s + extra_pad
        ease_f = 0.011 * s + extra_pad
        ease_b = 0.012 * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.036 * s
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

    # Compact Solid-White Crewneck Collar Bib strictly inside hood opening (zero back/shoulder poke!)
    z_v_apex = z_neck_rim - 0.070 * s
    z_tee_top = neck_z + 0.002 * s
    n_tee_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    tee_v_specs = [
        (0.00, z_v_apex - 0.020 * s, 0.034 * s, y_chest_v - 0.012 * s, 0.046 * s, 0),
        (0.22, z_v_apex - 0.006 * s, 0.044 * s, y_chest_v - 0.005 * s, 0.054 * s, 0),
        (0.44, z_v_apex + 0.010 * s, 0.054 * s, y_chest_v - 0.005 * s, 0.058 * s, 0),
        (0.64, z_v_apex + 0.028 * s, 0.060 * s, y_chest_v - 0.008 * s, 0.060 * s, 0),
        (0.80, neck_z - 0.016 * s,   0.064 * s, nk_r * 1.32,           0.060 * s, 0),
        (0.92, z_tee_top - 0.004 * s, nk_r * 1.15, nk_r * 1.12,        nk_r * 1.06, 1),
        (0.97, z_tee_top,            nk_r * 1.13, nk_r * 1.10,         nk_r * 1.04, 2),
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,        nk_r * 0.84, 3),
    ]
    tee_rings = []
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(
                    z, ease_x=0.002 * s, ease_front=0.002 * s, ease_back=0.002 * s, waist_fill=0.0
                )
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.062 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.013 * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    inner_tee_obj = build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED PULLOVER HOODIE + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.006 * s, 0.0, 0.0, 0.14),
        (0.008, z_hem,                 0.005 * s,  0.0, 0.0, 0.14),
        (0.072, z_hem + 0.027 * s,     0.005 * s,  0.0, 0.0, 0.14),
        (0.136, z_rib_top - 0.003 * s, 0.005 * s,  0.0, 0.0, 0.16),
        (0.145, z_rib_top + 0.002 * s, 0.009 * s,  0.5, 0.3, 0.24),
        (0.175, z_rib_top + 0.018 * s, 0.014 * s,  1.0, 0.8, 0.26),
        (0.225, z_rib_top + 0.048 * s, 0.010 * s,  0.8, 0.7, 0.24),
        (0.300, z_rib_top + 0.088 * s, 0.005 * s,  0.4, 0.5, 0.20),
        (0.400, z_rib_top + 0.138 * s, 0.003 * s,  0.15, 0.3, 0.18),
        (0.520, z_rib_top + 0.195 * s, 0.003 * s,  0.0, 0.2, 0.18),
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.1, 0.16),  # 10 armhole bottom
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.03),  # 14 armhole top
        (0.985, sh_z + 0.014 * s,      -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly outside hood inner wall
        (1.000, sh_z + 0.000 * s,      -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return tucked inside outer hood
    ]

    # Top thigh reference outer X for seamless hip-to-thigh silhouette & waistband clearance
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = 0.010 * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + 0.002 * s
    rx_sh_top = max(0.102 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_hoodie_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.145, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.002 * s if v_uv < 0.14 else 0.006 * s) * hem_w)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(z_v_apex)[0]) - 0.008 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0036 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0022 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.70:
                front_v = max(0.0, math.cos(az)) ** 1.90
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.082 * s, (z_ring - (z_v_apex - 0.032 * s)))
                drop_b = max(0.036 * s, (z_ring - (sh_z - 0.012 * s)))
                t_top = _sstep(0.70, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.007 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-segment cozy blouson sleeves + 3-ring rounded anime deltoid dome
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

        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.043 * s, 0.185, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.725), 0.052 * s, 0.240, 0.8, 0.6, None),
            (p_el.lerp(p_wr, 0.635), 0.055 * s, 0.310, 0.7, 0.6, None),
            (p_el.lerp(p_wr, 0.510), 0.053 * s, 0.385, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.350), 0.050 * s, 0.460, 0.3, 0.3, None),
            (p_el.lerp(p_wr, 0.160), 0.047 * s, 0.535, 0.15, 0.2, None),
            (p_el,                   0.046 * s, 0.590, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.046 * s, 0.675, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.047 * s, 0.750, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome
            (p_sh.lerp(p_el, 0.280), 0.048 * s, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.049 * s, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.050 * s, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0020 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0014 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_hoodie_whole(co: Vector, region: str) -> dict[str, float]:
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

    hoodie_obj = build_welded_top_with_sleeves(
        f"{out_stem}_HoodieWhole",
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
        weight_fn=w_hoodie_whole,
        taper_val=0.0,
    )
    # Suppress inverted-hull outlines on hidden top neckline return faces of HoodieWhole
    uv0_hw = hoodie_obj.data.uv_layers.get("UVMap")
    uv1_hw = hoodie_obj.data.uv_layers.get("OutlineTaper")
    if uv0_hw is not None and uv1_hw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        for poly in hoodie_obj.data.polygons:
            us_p = [uv0_hw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_hw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_hw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D Sculpted Raised Kangaroo Pocket
    # -------------------------------------------------------------------------
    z_pk_bot = z_rib_top + 0.008 * s
    z_pk_top = z_rib_top + 0.125 * s
    pk_v_specs = [
        (0.00, z_pk_bot, 0.001 * s),
        (0.08, z_pk_bot + 0.008 * s, 0.0072 * s),
        (0.28, z_pk_bot + (z_pk_top - z_pk_bot) * 0.28, 0.0092 * s),
        (0.55, z_pk_bot + (z_pk_top - z_pk_bot) * 0.55, 0.0086 * s),
        (0.80, z_pk_bot + (z_pk_top - z_pk_bot) * 0.80, 0.0074 * s),
        (0.94, z_pk_top - 0.004 * s, 0.0058 * s),
        (1.00, z_pk_top, 0.0005 * s),
    ]
    pk_rings = []
    pk_vs = []
    for v_uv, z_p, proud in pk_v_specs:
        az_max = math.radians(36.0 - 14.0 * (v_uv ** 1.15))
        t_bl = _sstep(z_rib_top, z_rib_top + 0.018 * s, z_p) * (1.0 - _sstep(z_rib_top + 0.05 * s, z_rib_top + 0.14 * s, z_p))
        yf, yb, rx = torso_hoodie_bounds(z_p, extra_pad=0.004 * s + 0.009 * s * t_bl, waist_fill=0.24)
        ring = []
        for iu in range(16):
            fu = iu / 15.0
            az = -az_max + 2.0 * az_max * fu
            edge_t = _sstep(0.0, 0.12, fu) * _sstep(0.0, 0.12, 1.0 - fu)
            p_cur = proud * edge_t + 0.001 * s
            x_p, y_p = body.eval_torso_xy(az, yf - p_cur, yb, rx + p_cur)
            ring.append(Vector((x_p, y_p, z_p)))
        pk_rings.append(ring)
        pk_vs.append(v_uv)

    build_loft_mesh(
        f"{out_stem}_KangarooPocket", pk_rings, ZONE_POCKET, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=0.30, v_coords=pk_vs,
    )

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS CLOSED DOUBLE-WALLED RESTING HOOD (Rose Outer + Blush-Cream Inner)
    # -------------------------------------------------------------------------
    yf_v, yb_v, _ = torso_hoodie_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.16)
    y_v_apex = abs(yf_v)
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_hood_base = 0.098 * s
    hood_specs = [
        (0.00, z_v_apex - 0.014 * s, sh_z + 0.036 * s, sh_z - 0.036 * s, rx_hood_base + 0.004 * s, y_v_apex + 0.006 * s, y_b_sh + 0.016 * s, 0.004 * s),
        (0.08, z_v_apex - 0.016 * s, sh_z + 0.042 * s, sh_z - 0.040 * s, rx_hood_base + 0.015 * s, y_v_apex + 0.014 * s, y_b_sh + 0.034 * s, 0.006 * s),
        (0.24, z_v_apex - 0.007 * s, sh_z + 0.052 * s, sh_z - 0.022 * s, rx_hood_base + 0.018 * s, y_v_apex + 0.018 * s, y_b_sh + 0.050 * s, 0.009 * s),
        (0.44, z_v_apex + 0.005 * s, neck_z + 0.014 * s, sh_z + 0.008 * s, rx_hood_base + 0.016 * s, y_v_apex + 0.018 * s, y_b_sh + 0.054 * s, 0.010 * s),
        (0.64, z_v_apex + 0.016 * s, neck_z + 0.038 * s, sh_z + 0.038 * s, rx_hood_base + 0.008 * s, y_v_apex + 0.014 * s, y_b_sh + 0.040 * s, 0.008 * s),
        (0.78, z_v_apex + 0.020 * s, neck_z + 0.054 * s, neck_z + 0.046 * s, 0.098 * s,              y_v_apex + 0.010 * s, y_b_sh + 0.024 * s, 0.005 * s),
        (0.86, z_v_apex + 0.015 * s, neck_z + 0.056 * s, neck_z + 0.048 * s, 0.088 * s,              y_v_apex + 0.002 * s, y_b_sh + 0.012 * s, 0.002 * s),
        (0.90, z_v_apex + 0.006 * s, neck_z + 0.044 * s, neck_z + 0.038 * s, 0.076 * s,              y_v_apex - 0.006 * s, 0.076 * s,          0.000 * s),
        (0.95, z_v_apex - 0.005 * s, sh_z + 0.030 * s, sh_z + 0.014 * s, 0.068 * s,                  y_v_apex - 0.010 * s, 0.066 * s,          0.000 * s),
        (1.00, z_v_apex - 0.016 * s, sh_z + 0.006 * s, sh_z - 0.008 * s, 0.060 * s,                  y_v_apex - 0.014 * s, 0.058 * s,          0.000 * s),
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
                ry_cur = ry_f
                rx_cur = rx_h
            else:
                cb = -cf
                if is_inner:
                    w_b = cb ** 1.1
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    rx_cur = rx_h
                    ry_cur = ry_b
                else:
                    w_b = _sstep(0.06, 0.56, cb)
                    z_cur = z_b * w_b + z_s * (1.0 - w_b)
                    corner_full = math.sin(min(1.0, cb * 1.45) * math.pi) * (1.0 - _sstep(0.70, 0.86, v_uv))
                    rx_cur = rx_h + 0.014 * s * corner_full
                    ry_cur = ry_b * (0.86 + 0.14 * w_b)
            fold = 0.0 if is_inner else (
                0.0036 * s * math.cos(6.0 * az) * max(0.0, -cf) * math.sin(min(1.0, v_uv / 0.86) * math.pi)
            )
            ring.append(Vector((math.sin(az) * (rx_cur + fold), -math.cos(az) * (ry_cur + fold) + y_sh, z_cur)))
        hood_rings.append(ring)
        hood_vs.append(v_uv)

    hood_obj = build_loft_mesh(
        f"{out_stem}_HoodOuter", hood_rings, ZONE_HOOD_OUT, outfit_col, mat,
        bone_names, w_hood, closed_u=True, taper_val=0.0, v_coords=hood_vs,
    )
    uv0_h = hood_obj.data.uv_layers.get("UVMap")
    uv1_h = hood_obj.data.uv_layers.get("OutlineTaper")
    if uv0_h is not None and uv1_h is not None:
        v_zone_min, v_zone_max = ZONE_HOOD_OUT[1]
        v_cut = v_zone_min + (v_zone_max - v_zone_min) * (0.008 + 0.984 * 0.875)
        for poly in hood_obj.data.polygons:
            if max(uv0_h.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_h.data[li].uv = (1.0, 0.0)

    # Short Neat Surface-Snapped Cream Drawstrings with Warm Tan Aglets (NO backpack straps!)
    bpy.context.view_layer.update()
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        cord_len = 0.088 * s
        cord_r = 0.0046 * s
        z_start = z_v_apex + 0.020 * s
        spine = []
        rads = []
        for k in range(7):
            t = k / 6.0
            z_c = z_start - cord_len * t
            yf, yb, rx_s = torso_hoodie_bounds(z_c, extra_pad=0.002 * s, waist_fill=0.18)
            x_c = sgn * (0.032 * s + 0.008 * s * t)
            az_c = math.asin(_clamp01(abs(x_c) / max(0.05, rx_s))) * sgn
            _, y_surf = body.eval_torso_xy(az_c, yf, yb, rx_s)
            probe = Vector((x_c, y_surf - 0.020 * s, z_c))
            ok, loc, nrm, _ = hoodie_obj.closest_point_on_mesh(probe)
            if ok and k >= 1:
                out_n = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if out_n.y > 0.0:
                    out_n = Vector((0.0, -1.0, 0.0))
                spine.append(loc + out_n * (0.0040 * s))
            else:
                spine.append(Vector((x_c, y_surf - 0.0042 * s, z_c)))
            rads.append(cord_r * (1.18 if k == 5 else (0.78 if k == 6 else 1.0)))
        o_cord = build_tube_along_spine(
            f"{out_stem}_HoodCord_{tag}", spine, rads, ZONE_HOOD_CORD, outfit_col, mat,
            bone_names, w_chest_only, nu=10, flatten_y=0.72, taper_val=0.25,
        )
        transfer_weights_from_surface(o_cord, hoodie_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED UTILITY CARGO TROUSERS MANIFOLD
    #    (Waist -> Pelvis -> Crotch Saddle -> Relaxed Full-Length Cuffed Legs!)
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
            ease_x=0.011 * s - top_tuck,
            ease_front=0.006 * s - top_tuck,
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
            w_p = 0.0014 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.x = 0.0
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

        # Relaxed streetwear utility cargo trousers:
        # - Trim front thigh ease (ef = 5.5..10 mm) -> zero protruding front air tent during walks
        # - Relaxed rear slack & straight-tapered cargo leg pooling gently above cinched ankle cuff
        # - Ankle cuff tucks -1.4 cm cleanly inside sneaker collar at 100% Foot weight!
        cargo_levels = [
            (p_ft.z - 0.014 * s,      0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),
            (p_ft.z + 0.008 * s,      0.010 * s, 0.009 * s, 0.009 * s, 0.014, 0.0, 0.0),
            (p_ft.z + 0.028 * s,      0.014 * s, 0.013 * s, 0.013 * s, 0.036, 0.0, 0.0),
            (p_ft.z + 0.064 * s,      0.015 * s, 0.014 * s, 0.014 * s, 0.074, 0.0, 0.0),
            (p_ft.z + 0.080 * s,      0.029 * s, 0.021 * s, 0.029 * s, 0.095, 0.85, 0.7),
            (p_ft.z + 0.118 * s,      0.036 * s, 0.025 * s, 0.036 * s, 0.145, 0.95, 0.85),
            (p_ft.z + 0.165 * s,      0.028 * s, 0.018 * s, 0.029 * s, 0.198, 0.65, 0.5),
            (p_ft.z + 0.215 * s,      0.027 * s, 0.016 * s, 0.028 * s, 0.258, 0.70, 0.45),
            (p_kn.lerp(p_ft, 0.42).z, 0.021 * s, 0.011 * s, 0.023 * s, 0.340, 0.35, 0.2),
            (p_kn.z - 0.032 * s,      0.019 * s, 0.010 * s, 0.021 * s, 0.435, 0.40, 0.2),
            (p_kn.z + 0.004 * s,      0.020 * s, 0.010 * s, 0.022 * s, 0.485, 0.45, 0.18),
            (p_kn.z + 0.046 * s,      0.017 * s, 0.009 * s, 0.020 * s, 0.540, 0.30, 0.1),
            (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.007 * s, 0.018 * s, 0.660, 0.20, 0.0),
            (p_th.lerp(p_kn, 0.36).z, 0.011 * s, 0.0060 * s, 0.016 * s, 0.800, 0.12, 0.0),
            (z_crotch - 0.056 * s,    0.010 * s, 0.0056 * s, 0.015 * s, 0.885, 0.06, 0.0),
            (z_crotch - 0.036 * s,    0.010 * s, 0.0055 * s, 0.014 * s, 0.930, 0.03, 0.0),
            (z_crotch - 0.018 * s,    0.010 * s, 0.0055 * s, 0.014 * s, 0.968, 0.00, 0.0),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave, z_wave in cargo_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                w_r = 0.0034 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 9.0)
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
    # 7. 3D Surface-Snapped Utility Side Cargo Pockets & Overhanging Flaps (L & R Outer Thigh)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    for side in ("Left", "Right"):
        p_th, p_kn, p_ft = leg_bones_by_side[side]
        sgn = 1.0 if p_th.x >= 0.0 else -1.0

        def leg_c_fn(z_q: float, pth=p_th, pkn=p_kn) -> Vector:
            t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
            return pkn.lerp(pth, t)

        z_cp_bot = p_kn.lerp(p_th, 0.24).z
        z_cp_top = p_kn.lerp(p_th, 0.62).z
        z_fl_bot = z_cp_bot + (z_cp_top - z_cp_bot) * 0.66
        z_fl_top = z_cp_top + 0.010 * s

        # Raised 3D cargo pouch box
        build_surface_snapped_cargo_box(
            f"{out_stem}_CargoPocket_{side}",
            bottoms_obj,
            leg_c_fn,
            sgn=sgn,
            z_bot=z_cp_bot,
            z_top=z_cp_top,
            ang_half_deg=34.0,
            proud_dist=0.0105 * s,
            embed_dist=0.0020 * s,
            zone=ZONE_CARGO_POCKET,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            taper_val=0.22,
        )
        # Overhanging 3D top pocket flap
        build_surface_snapped_cargo_box(
            f"{out_stem}_CargoFlap_{side}",
            bottoms_obj,
            leg_c_fn,
            sgn=sgn,
            z_bot=z_fl_bot,
            z_top=z_fl_top,
            ang_half_deg=36.0,
            proud_dist=0.0135 * s,
            embed_dist=0.0015 * s,
            zone=ZONE_CARGO_FLAP,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            taper_val=0.18,
        )

    # -------------------------------------------------------------------------
    # 8. Chunky Off-White Streetwear Sneakers
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        shoe_levels = [
            (0.000 * s, 0.043 * s, 0.134 * s, 0.047 * s, 0.00),
            (0.011 * s, 0.056 * s, 0.155 * s, 0.055 * s, 0.10),
            (0.030 * s, 0.058 * s, 0.159 * s, 0.057 * s, 0.28),
            (0.046 * s, 0.054 * s, 0.142 * s, 0.055 * s, 0.46),
            (0.064 * s, 0.050 * s, 0.108 * s, 0.052 * s, 0.68),
            (0.084 * s, 0.046 * s, 0.072 * s, 0.049 * s, 0.86),
            (0.097 * s, 0.042 * s, 0.054 * s, 0.044 * s, 1.00),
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
    # 9. Automated Phase 2 Geometry & Symmetry Audits
    # -------------------------------------------------------------------------
    # (a) Exact Left == Right bone-weight vertex count symmetry across all Outfit meshes
    bone_counts: dict[str, int] = {bn: 0 for bn in bone_names}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 1e-4:
                    bname = vg_map.get(g.group)
                    if bname in bone_counts:
                        bone_counts[bname] += 1

    paired_checks = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    sym_report = {}
    for lb, rb in paired_checks:
        lc, rc = bone_counts[lb], bone_counts[rb]
        sym_report[lb.replace("Left", "")] = {"L": lc, "R": rc}
        if lc == 0 or lc != rc:
            raise RuntimeError(f"Asymmetric bone weights on {out_stem}: {lb}={lc}, {rb}={rc}")

    # (b) Verify all 10 articulated finger roots remain intact on BaseSkin
    finger_bones = [bn for bn in bone_names if ("Thumb" in bn or "Index" in bn or "Middle" in bn or "Ring" in bn or "Pinky" in bn)]
    missing_fingers = [bn for bn in finger_bones if bone_counts.get(bn, 0) == 0]
    if missing_fingers:
        raise RuntimeError(f"Missing finger weights on BaseSkin: {missing_fingers}")

    # (c) Verify 0 HoodieWhole vertices intrude inside the HoodOuter inner collar opening
    # Inner hood opening cylinder upper region: z >= sh_z + 0.015*s, rx < 0.072*s, -y < y_v_apex - 0.008*s, y < 0.068*s
    hood_intrusion = 0
    for v in hoodie_obj.data.vertices:
        co = v.co
        if co.z > sh_z + 0.020 * s and abs(co.x) < 0.068 * s and (-co.y) < (y_v_apex - 0.010 * s) and co.y < 0.064 * s:
            hood_intrusion += 1
    if hood_intrusion > 0:
        raise RuntimeError(f"{out_stem}: {hood_intrusion} HoodieWhole vertices intrude inside HoodOuter opening!")

    # (d) Verify 0 InnerTee back/shoulder poke outside HoodieWhole
    back_poke = 0
    for v in inner_tee_obj.data.vertices:
        co = v.co
        if co.y > 0.068 * s or abs(co.x) > 0.072 * s:
            back_poke += 1
    if back_poke > 0:
        raise RuntimeError(f"{out_stem}: {back_poke} InnerTee vertices exceed compact collar bib envelope!")

    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    total_tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "triangles": total_tris,
        "symmetry": sym_report,
        "fingerBonesIntact": len(finger_bones),
        "hoodIntrusion": hood_intrusion,
        "innerTeeBackPoke": back_poke,
    }


def main() -> None:
    results = [
        build_street_hoodie_body("woman", "street-hoodie"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-hoodie", "built": results}))


if __name__ == "__main__":
    main()
