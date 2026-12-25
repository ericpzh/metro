"""Dedicated Phase 2 High-Craft Authoring Script: T-shirt & skirt (slot: `tee-skirt`).

Elevates `tee-skirt` (female-only: `woman`, `girl`) from a flat procedural tube to genuine
HoYoverse / Genshin Phase 2 layered craft while faithfully preserving its unmistakable in-game
color palette & identity (warm cream cotton pocket-tee, dusty slate-blue pleated A-line skirt
with double cream hem stripes, cream ribbed crew socks, and cream/slate low-top court sneakers):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/tee-skirt.blend`
                              + `blender/anime-people/outfits/tee-skirt_atlas.png`

Key Phase 2 High-Craft Features (All 6 Criteria Enforced):
  1. Anatomical S-curve body profile (`AnimeBodyProfile`, female) with ribcage strictly narrower
     than `LeftArm.x` so dropped arms stay cleanly separated with a crisp arm-torso outline.
  2. Continuous welded manifold short-sleeve tee (`TeeWhole` via `build_welded_top_with_sleeves`,
     C-backed `bm.verts.layers.int`, exact `Left == Right > 0` symmetry) featuring:
       - Sculpted 3D rolled ribbed crewneck collar with clean inward return (`OutlineTaper = 1.0`).
       - 3-ring rounded anime deltoid shoulder dome (`Chest -> Arm` progressive blend).
       - Concentric bone-wrapped short sleeves with double-walled 4 mm folded hem & single-color
         inner return (`OutlineTaper = 1.0`).
       - Soft blouson waist tuck into the high-waisted skirt + surface-locked 3D slate-blue chest
         pocket (`ChestPocket`, `closest_point_on_mesh` + `DATA_TRANSFER`).
  3. 36-segment continuous `NeckSkin` capped at `0.88 Head` extending deep into the jaw so
     `woman` and `girl` refits keep a seamless connected neck.
  4. High-waisted dusty slate-blue softly box-pleated A-line skirt (`Skirt`):
       - Sculpted fitted waistband with topstitching and 16 flowing 3D soft pleats.
       - Double crisp cream horizontal hem stripes shaded organically under cel pleat folds.
       - Continuous double-walled hem rolling into a single-color slate interior (`OutlineTaper = 1.0`).
       - Smooth walking skirt drape weights (`Hips` + symmetric `LeftThigh`/`RightThigh` blend).
       - Concealed modest welded undershorts (`UnderShorts` via `build_welded_bottoms`,
         `Left == Right > 0`, `OutlineTaper = 1.0`).
  5. Explicit covered-bone culling on `BaseSkin` keeping `Head`, `Wrists`, and all 10 articulated
     fingers intact; sculpted bare S-curve arms & legs mapped to cheek/wrist-matched `ZONE_SKIN`.
  6. Warm cream ribbed crew socks tucked `-1.4 cm` inside sculpted cream/slate court sneakers
     (`100% Foot`, exact `Left == Right > 0` symmetry) and 2048x2048 soft-cotton cel atlas via
     `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_tee_skirt.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/tee-skirt.blend
  npm run blender:export-outfit -- --outfit tee-skirt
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


# `tee-skirt` Palette — faithfully matched to `.preview/genshin-human-ref/ingame/outfits/tee-skirt.png`
PAL = {
    # Warm ivory-cream soft cotton crewneck tee
    "tee_lit": hex_rgb("#FAF5E8"),
    "tee_mid": hex_rgb("#F2EBD7"),
    "tee_shd": hex_rgb("#DDD2B9"),
    "tee_rib": hex_rgb("#EAE0C8"),
    "tee_inner": hex_rgb("#D6CAB0"),
    "tee_ink": hex_rgb("#8B7E68"),
    # Dusty slate-blue / chambray pleated A-line skirt & matching left-chest pocket
    "slate_lit": hex_rgb("#7C92AC"),
    "slate_mid": hex_rgb("#667C96"),
    "slate_shd": hex_rgb("#4B5F77"),
    "slate_deep": hex_rgb("#37485C"),
    "slate_lining": hex_rgb("#3A495C"),
    "slate_ink": hex_rgb("#263242"),
    # Crisp cream skirt hem stripes & topstitch accent
    "stripe_cream": hex_rgb("#F3EDE0"),
    "stripe_shd": hex_rgb("#D6CEBE"),
    # Modest enclosed slate-navy undershorts
    "under_lit": hex_rgb("#435368"),
    "under_mid": hex_rgb("#354356"),
    "under_shd": hex_rgb("#273242"),
    # Warm cream ribbed crew socks with delicate slate-blue cuff ring
    "sock_lit": hex_rgb("#F7F2E4"),
    "sock_mid": hex_rgb("#EDE4CE"),
    "sock_shd": hex_rgb("#D2C6AB"),
    "sock_ink": hex_rgb("#9B8E74"),
    # Cream & slate-blue low-top court sneakers
    "shoe_upper": hex_rgb("#F3EFE6"),
    "shoe_hi": hex_rgb("#FAF8F3"),
    "shoe_shd": hex_rgb("#DDD6C8"),
    "shoe_sole": hex_rgb("#EFEBE2"),
    "shoe_tread": hex_rgb("#5A6675"),
    "shoe_slate": hex_rgb("#5B718B"),
    "shoe_slate_dk": hex_rgb("#3E5066"),
    "shoe_lace": hex_rgb("#7B8594"),
    "shoe_ink": hex_rgb("#384352"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 1.00), (0.46, 0.64))
ZONE_SKIRT = ((0.00, 1.00), (0.20, 0.46))
ZONE_SKIRT_LINING = ((0.00, 0.22), (0.10, 0.20))
ZONE_POCKET = ((0.22, 0.44), (0.10, 0.20))
ZONE_UNDERSHORTS = ((0.44, 0.72), (0.10, 0.20))
ZONE_SKIN = ((0.72, 1.00), (0.10, 0.20))
ZONE_SOCK = ((0.00, 0.42), (0.00, 0.10))
ZONE_SHOE = ((0.42, 1.00), (0.00, 0.10))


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


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cotton Cel Atlas Builder (`tee-skirt`)
# -----------------------------------------------------------------------------

def build_tee_skirt_atlas(
    base_atlas_path: Path,
    out_path: Path,
    hand_skin_rgb: tuple[float, float, float] | None = None,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse soft-cotton cel atlas for `tee-skirt`."""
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

    # Sample exact cheek skin from BaseSkin left-half & anchor wrist skin to exact measured MannequinBody wrist median!
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_face = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_face = (0.945, 0.871, 0.839)
    skin_hand = hand_skin_rgb if hand_skin_rgb is not None else (0.9608, 0.8353, 0.8039)
    skin_body = (
        0.52 * skin_face[0] + 0.48 * skin_hand[0],
        0.52 * skin_face[1] + 0.48 * skin_hand[1],
        0.52 * skin_face[2] + 0.48 * skin_hand[2],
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
    # ZONE 1: Warm Cream Cotton Crewneck Tee Torso
    # u=0.50 FRONT, u=0.25 RIGHT (-X), u=0.75 LEFT (+X), u=0/1 BACK
    # v=0.00 tucked waist -> v=0.14 skirt waistband lip -> v=0.89 collar base -> v=0.96 crest -> v=1.00 inner return
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0

    # Broad soft jersey form shading
    front_hi = smoothstep(0.28, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.32, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(front_hi, back_hi * 0.72) * 0.65, PAL["tee_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.85, v)
    blend_rgb(sub, side_ao * 0.42, PAL["tee_shd"])

    # Gentle under-bust shadow & tucked-waist soft contact shadow right above skirt waistband!
    underbust = (
        (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.50)))
        * smoothstep(0.42, 0.49, v)
        * (1.0 - smoothstep(0.51, 0.59, v))
    )
    blend_rgb(sub, underbust * 0.28, PAL["tee_shd"])
    waist_ao = (1.0 - smoothstep(0.06, 0.22, v)) * 0.38
    blend_rgb(sub, waist_ao, PAL["tee_shd"])

    # Tailored side seams along u=0.25 and u=0.75
    for u_s in (0.25, 0.75):
        paint_seam_line(sub, u, v, (u_s, 0.64), (u_s, 0.36), (u_s, 0.08),
                        width=0.0020, ink_rgb=PAL["tee_ink"], ink_strength=0.35)

    # HoYoverse cel-cloth folds: armpit diagonal tension creases + soft tucked-waist blouson gathers!
    paint_cel_fold(sub, u, v, (0.295, 0.70), (0.348, 0.61), (0.408, 0.53),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.40,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.82, 0.79), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.705, 0.70), (0.652, 0.61), (0.592, 0.53),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.40,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.82, 0.79), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.315, 0.48), (0.360, 0.39), (0.405, 0.29),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0017,
                   shadow_side=-1.0, shadow_strength=0.30, highlight_strength=0.20, ink_strength=0.32,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.86, 0.84, 0.81), highlight_tint=(1.05, 1.05, 1.04))
    paint_cel_fold(sub, u, v, (0.685, 0.48), (0.640, 0.39), (0.595, 0.29),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0017,
                   shadow_side=1.0, shadow_strength=0.30, highlight_strength=0.20, ink_strength=0.32,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.86, 0.84, 0.81), highlight_tint=(1.05, 1.05, 1.04))

    # Back shoulder-blade & lumbar drape creases
    paint_cel_fold(sub, u, v, (0.205, 0.68), (0.155, 0.56), (0.105, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.83, 0.80), highlight_tint=(1.05, 1.05, 1.04))
    paint_cel_fold(sub, u, v, (0.795, 0.68), (0.845, 0.56), (0.895, 0.42),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.38,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.83, 0.80), highlight_tint=(1.05, 1.05, 1.04))

    # Soft waist-tuck gathering pleats radiating gently upward above skirt waistband (v in [0.09, 0.34])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.09, v_top=0.34, num_pleats=8, phase_offset=0.35,
        shadow_strength=0.28, highlight_strength=0.20, ink_rgb=PAL["tee_ink"],
        shadow_tint=(0.86, 0.84, 0.81), highlight_tint=(1.05, 1.05, 1.04), ink_strength=0.28,
    )

    # Sculpted 3D Ribbed Crewneck Collar Band (v in [0.892, 0.968]) + Clean Single-Color Inner Return (v >= 0.968)
    in_collar = smoothstep(0.890, 0.898, v) * (1.0 - smoothstep(0.964, 0.972, v))
    blend_rgb(sub, in_collar, PAL["tee_rib"])
    c_rib = np.cos(u * 48.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_collar * 0.42, PAL["tee_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, c_rib) * in_collar * 0.50, PAL["tee_shd"])
    # Crisp stitched crewneck seam right at collar base (v = 0.894) & subtle top rim shading
    blend_rgb(sub, (1.0 - smoothstep(0.0030, 0.0075, np.abs(v - 0.894))) * 0.85, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0065, np.abs(v - 0.962))) * 0.60, PAL["tee_ink"])
    # Clean single-color inner collar return (v >= 0.968)
    blend_rgb(sub, smoothstep(0.966, 0.974, v), PAL["tee_inner"])

    # Soft cotton jersey micro-weave
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=200.0, weave_freq_v=170.0, fleece_mottle=0.012, seed=13)

    # =========================================================================
    # ZONE 2: Short Sleeves (v in [0.00, 0.14] = clean single-color inner sleeve return;
    # v in [0.14, 1.00] = outer cream cotton short sleeve with double-needle stitched hem!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0

    outer_s = smoothstep(0.135, 0.145, v)
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.86, v) * outer_s
    blend_rgb(sub, outer_hi * 0.56, PAL["tee_lit"])
    inner_arm = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * outer_s
    blend_rgb(sub, inner_arm * 0.45, PAL["tee_shd"])

    # Soft natural short-sleeve drape creases
    paint_cel_fold(sub, u, v, (0.14, 0.72), (0.28, 0.54), (0.38, 0.24),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.25, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.80, 0.77), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.86, 0.72), (0.72, 0.54), (0.62, 0.24),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.25, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.80, 0.77), highlight_tint=(1.06, 1.06, 1.05))

    # Crisp double-needle stitched short-sleeve cuff hem at v = 0.21 & subtle hem edge shadow at v = 0.15
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.215))) * 0.58, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.195))) * 0.35, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, np.abs(v - 0.148))) * 0.48, PAL["tee_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=150.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=29)

    # Clean single-color inner sleeve lining (v < 0.14, OutlineTaper = 1.0 -> zero Z-fighting!)
    blend_rgb(sub, 1.0 - smoothstep(0.130, 0.142, v), PAL["tee_inner"])

    # =========================================================================
    # ZONE 3: Dusty Slate-Blue Pleated A-Line Skirt with Double Cream Hem Stripes!
    # u=0.50 FRONT, u=0.25 RIGHT, u=0.75 LEFT, u=0/1 BACK
    # v=0.00 bottom hem -> v=0.86 waistband seam -> v=1.00 waistband top edge
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT)
    sub[..., :3] = PAL["slate_mid"]
    sub[..., 3] = 1.0

    # Broad matte cotton-twill form lighting
    front_s = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.06, 0.86, v)
    back_s = (1.0 - smoothstep(0.08, 0.30, np.minimum(u, 1.0 - u))) * smoothstep(0.06, 0.86, v)
    blend_rgb(sub, np.maximum(front_s, back_s * 0.72) * 0.52, PAL["slate_lit"])

    # 1. PAINT DOUBLE CRISP CREAM HORIZONTAL HEM STRIPES FIRST (exact match to `tee-skirt.png`!)
    # Painted BEFORE pleat cel shading so stripes naturally darken inside pleat valleys & lift on crests!
    stripe_1 = 1.0 - smoothstep(0.014, 0.020, np.abs(v - 0.072))
    stripe_2 = 1.0 - smoothstep(0.011, 0.017, np.abs(v - 0.120))
    blend_rgb(sub, np.maximum(stripe_1, stripe_2), PAL["stripe_cream"])
    # Subtle fine ink hairlines framing stripes
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - 0.072) - 0.018))) * 0.32, PAL["slate_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(np.abs(v - 0.120) - 0.015))) * 0.32, PAL["slate_ink"])

    # 2. 16 FLOWING SOFT PLEATS (matched in phase to the 3D pleated skirt geometry!)
    # Smoothly fade out across the tailored waistband (v > 0.86)
    in_pleat_body = 1.0 - smoothstep(0.845, 0.870, v)
    n_pleats = 16.0
    p_wave = np.cos(u * n_pleats * math.pi * 2.0)
    # Soft HoYoverse cel-pleat lighting: crisp shaded valleys + lifted crests!
    p_shd = smoothstep(-0.08, -0.78, p_wave) * in_pleat_body * 0.72
    p_hi = smoothstep(0.22, 0.88, p_wave) * in_pleat_body * 0.36
    # Slightly softer depth right under waistband, full rich depth down the flared skirt!
    depth_ramp = 0.65 + 0.35 * (1.0 - smoothstep(0.10, 0.82, v))
    modulate_lighting(
        sub, p_shd * depth_ramp, p_hi * depth_ramp,
        shadow_tint=(0.64, 0.67, 0.74), highlight_tint=(1.13, 1.14, 1.16),
    )
    # Crisp tapered valley crease ink lines running vertically along each pleat trough
    trough_ink = smoothstep(-0.88, -0.992, p_wave) * in_pleat_body * smoothstep(0.01, 0.06, v)
    blend_rgb(sub, trough_ink * 0.76, PAL["slate_ink"])

    # 3. Tailored High-Waistband (v in [0.86, 1.00]) with clean stitched seam & subtle waist shading!
    in_wb = smoothstep(0.855, 0.868, v)
    blend_rgb(sub, in_wb * 0.38, PAL["slate_shd"])
    # Subtle soft highlight along center of waistband
    wb_hi = in_wb * (1.0 - smoothstep(0.02, 0.06, np.abs(v - 0.93))) * (1.0 - smoothstep(0.12, 0.38, np.abs(u - 0.50)))
    blend_rgb(sub, wb_hi * 0.45, PAL["slate_lit"])
    # Crisp stitched waistband bottom & top edge seams
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.862))) * 0.82, PAL["slate_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, 1.0 - v)) * 0.75, PAL["slate_ink"])
    # Delicate cream-thread topstitch dashes along waistband seam
    dash_m = ((u * 56.0) % 1.0 < 0.52).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.876))) * dash_m * 0.45, PAL["stripe_cream"])
    # Bottom skirt hem border ink line
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.85, PAL["slate_ink"])

    # Tactile matte cotton-twill weave across the pleated skirt!
    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=190.0, weave_freq_v=140.0, fleece_mottle=0.016, seed=41)

    # =========================================================================
    # ZONE 4: Clean Single-Color Slate Skirt Inner Lining (OutlineTaper = 1.0!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIRT_LINING)
    sub[..., :3] = PAL["slate_lining"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 5: 3D Raised Slate-Blue Left-Chest Pocket (matches `tee-skirt.png`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["slate_mid"]
    sub[..., 3] = 1.0
    # Soft rounded highlight + lower bevel shadow
    pk_hi = (1.0 - smoothstep(0.10, 0.45, np.abs(u - 0.50))) * smoothstep(0.22, 0.85, v)
    blend_rgb(sub, pk_hi * 0.52, PAL["slate_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, v)) * 0.45, PAL["slate_shd"])
    # Crisp stitched pocket perimeter & top cuff fold!
    edge_d = np.minimum(np.minimum(u, 1.0 - u), v)
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.055, edge_d)) * 0.72, PAL["slate_ink"])
    # Top hem band of pocket (v in [0.80, 1.00]) with crisp stitched horizontal line
    blend_rgb(sub, smoothstep(0.80, 0.84, v) * 0.30, PAL["slate_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.026, np.abs(v - 0.80))) * 0.78, PAL["slate_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.032, 1.0 - v)) * 0.80, PAL["slate_ink"])
    # Subtle cream topstitch dashes along pocket rim
    pk_dash_h = ((u * 8.0) % 1.0 < 0.55).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.835))) * pk_dash_h * 0.50, PAL["stripe_cream"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=60.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=53)

    # =========================================================================
    # ZONE 6: Modest Enclosed Slate-Navy UnderShorts
    # =========================================================================
    sub, u, v = zone_slice(ZONE_UNDERSHORTS)
    sub[..., :3] = PAL["under_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.35, PAL["under_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * 0.42, PAL["under_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.035, v)) * 0.55, PAL["slate_ink"])

    # =========================================================================
    # ZONE 7: Cheek-Matched & Wrist-Matched Warm Anime Skin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    t_top = smoothstep(0.84, 0.98, v)[..., None]
    t_bot = (1.0 - smoothstep(0.04, 0.34, v))[..., None]
    col_body = np.array(skin_body, dtype=np.float32)[None, None, :]
    col_face = np.array(skin_face, dtype=np.float32)[None, None, :]
    col_hand = np.array(skin_hand, dtype=np.float32)[None, None, :]
    skin_grad = col_body * (1.0 - t_top) + col_face * t_top
    skin_grad = skin_grad * (1.0 - t_bot) + col_hand * t_bot
    sub[..., :3] = skin_grad
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.85, 0.98, v) * (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.55, skin_shd)

    # =========================================================================
    # ZONE 8: Warm Cream Ribbed Crew Socks (matches `tee-skirt.png`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.38, np.abs(u - 0.50))) * 0.45, PAL["sock_lit"])
    s_wave = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, s_wave) * 0.28, PAL["sock_lit"])
    blend_rgb(sub, smoothstep(-0.18, -0.88, s_wave) * 0.38, PAL["sock_shd"])
    # Subtle slate-blue sporty rib band near cuff top + clean knit rim
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.032, np.abs(v - 0.84))) * 0.72, PAL["slate_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, 1.0 - v)) * 0.62, PAL["sock_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=90.0, weave_freq_v=65.0, fleece_mottle=0.012, seed=67)

    # =========================================================================
    # ZONE 9: Cream & Slate-Blue Low-Top Court Sneakers (matches `tee-skirt.png`!)
    # u=0.50 FRONT TOE, u=0/1 HEEL, v=0.00 outsole -> v=0.28 midsole -> v=1.00 ankle collar
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_upper"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.32, 0.82, v) * (1.0 - smoothstep(0.12, 0.40, np.abs(u - 0.50))) * 0.45, PAL["shoe_hi"])

    # Midsole & slate-grey rubber outsole tread
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.095, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.29)), PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.18))) * 0.25, PAL["shoe_ink"])

    # Clean rounded cream toe-cap stitch & slate-blue heel tab
    toe_cap = (1.0 - smoothstep(0.16, 0.20, np.abs(u - 0.50))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.50, 0.54, v))
    blend_rgb(sub, toe_cap * 0.55, PAL["shoe_shd"])
    heel_tab = (1.0 - smoothstep(0.12, 0.16, np.minimum(u, 1.0 - u))) * smoothstep(0.58, 0.62, v) * (1.0 - smoothstep(0.86, 0.90, v))
    blend_rgb(sub, heel_tab, PAL["shoe_slate"])

    # Iconic diagonal slate-blue side accent swoop on both flanks (matches `tee-skirt.png`!)
    for sgn_s in (-1.0, 1.0):
        u_a = 0.50 + sgn_s * 0.19
        u_b = 0.50 + sgn_s * 0.37
        d_sw = _sd_segment(u, v, u_a, 0.40, u_b, 0.54)
        blend_rgb(sub, (1.0 - smoothstep(0.026, 0.036, d_sw)) * smoothstep(0.30, 0.33, v), PAL["shoe_slate"])
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.012, np.abs(d_sw - 0.032))) * smoothstep(0.30, 0.33, v) * 0.45, PAL["shoe_ink"])

    # Crisp tongue & 4 slate-grey horizontal lace bars (matches `tee-skirt.png`!)
    tongue = (1.0 - smoothstep(0.11, 0.13, np.abs(u - 0.50))) * smoothstep(0.52, 0.56, v)
    blend_rgb(sub, tongue, PAL["shoe_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, np.abs(np.abs(u - 0.50) - 0.12))) * smoothstep(0.54, 0.58, v) * 0.50, PAL["shoe_ink"])
    for lv in (0.58, 0.66, 0.74, 0.82):
        dl = _sd_segment(u, v, 0.40, lv, 0.60, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.013, 0.023, dl)) * tongue, PAL["shoe_lace"])

    # Soft slate-trimmed padded ankle collar
    collar = smoothstep(0.85, 0.89, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_slate_dk"])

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
# Main Garment Assembly: T-shirt & skirt (`tee-skirt`, female-only woman -> woman+girl)
# -----------------------------------------------------------------------------

def build_tee_skirt() -> dict[str, Any]:
    body_key = "woman"
    out_stem = "tee-skirt"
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

    # Dynamically sample the EXACT wrist skin median from MannequinBody LeftWrist/RightWrist UV loops!
    hand_skin_rgb: tuple[float, float, float] | None = None
    _tmp_img = bpy.data.images.load(str(template_atlas), check_existing=False)
    _sw, _sh = _tmp_img.size[0], _tmp_img.size[1]
    _arr = np.empty(_sw * _sh * 4, dtype=np.float32)
    _tmp_img.pixels.foreach_get(_arr)
    _arr = _arr.reshape((_sh, _sw, 4))
    bpy.data.images.remove(_tmp_img)
    _uv_m = mannequin.data.uv_layers.get("UVMap")
    _vg_m = {vg.index: vg.name for vg in mannequin.vertex_groups}
    if _uv_m is not None:
        _w_px = []
        for poly in mannequin.data.polygons:
            for li in poly.loop_indices:
                v_idx = mannequin.data.loops[li].vertex_index
                if any(_vg_m.get(g.group, "") in ("LeftWrist", "RightWrist") and g.weight > 0.5 for g in mannequin.data.vertices[v_idx].groups):
                    u_px = min(_sw - 1, max(0, int(_uv_m.data[li].uv.x * _sw)))
                    v_px = min(_sh - 1, max(0, int(_uv_m.data[li].uv.y * _sh)))
                    _w_px.append(_arr[v_px, u_px, :3])
        if _w_px:
            _med = np.median(np.array(_w_px, dtype=np.float32), axis=0)
            hand_skin_rgb = (float(_med[0]), float(_med[1]), float(_med[2]))

    build_tee_skirt_atlas(template_atlas, atlas_path, hand_skin_rgb=hand_skin_rgb, size=2048)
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

    # Measure exact wrist boundary centers & elliptical cross-section on MannequinBody BEFORE culling
    # so bare forearms match the BaseSkin hand-wrist opening with ZERO pinch/step!
    vg_names_m = {vg.index: vg.name for vg in mannequin.vertex_groups}
    wrist_ring_center: dict[str, Vector] = {}
    wrist_ring_axes: dict[str, tuple[float, float]] = {}
    for side in ("Left", "Right"):
        pw = bone_pos(arm, f"{side}Wrist")
        pel = bone_pos(arm, f"{side}Forearm")
        sgn_w = 1.0 if pw.x >= 0.0 else -1.0
        tang_w = (pw - pel).normalized()
        out_pref_w = Vector((sgn_w, 0.0, 0.18)).normalized()
        out_ax_w = (out_pref_w - tang_w * out_pref_w.dot(tang_w)).normalized()
        fwd_ax_w = tang_w.cross(out_ax_w).normalized()
        if fwd_ax_w.y > 0.0:
            fwd_ax_w = -fwd_ax_w
        pts = []
        for v in mannequin.data.vertices:
            bn, bw = "", -1.0
            for g in v.groups:
                if g.weight > bw:
                    bw, bn = g.weight, vg_names_m.get(g.group, "")
            if bn == f"{side}Wrist" and v.co.z > pw.z - 0.008 * s:
                pts.append(v.co.copy())
        if pts:
            c_w = sum(pts, Vector((0.0, 0.0, 0.0))) / float(len(pts))
            rx_w = max(0.013 * s, max(abs((p - c_w).dot(out_ax_w)) for p in pts))
            ry_w = max(0.013 * s, max(abs((p - c_w).dot(fwd_ax_w)) for p in pts))
            wrist_ring_center[side] = c_w
            wrist_ring_axes[side] = (rx_w, ry_w)
        else:
            wrist_ring_center[side] = pw
            wrist_ring_axes[side] = (0.0170 * s, 0.0165 * s)

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head, Wrists & ALL 10 articulated fingers!)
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
        if dom in covered_bones:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()

    # Suppress inverted-hull outline right along the BaseSkin wrist boundary edge (`z > pw.z - 0.012*s`)
    # so the overlapping BareArm -> BaseSkin wrist join has ZERO dark horizontal crease line!
    uv1_bs = base_copy.data.uv_layers.get("OutlineTaper")
    if uv1_bs is not None:
        vg_bs = {vg.index: vg.name for vg in base_copy.vertex_groups}
        z_wr_min = min(bone_pos(arm, "LeftWrist").z, bone_pos(arm, "RightWrist").z)
        for poly in base_copy.data.polygons:
            v_list = [base_copy.data.vertices[vi] for vi in poly.vertices]
            is_wrist_poly = any(
                any(vg_bs.get(g.group, "") in ("LeftWrist", "RightWrist") and g.weight > 0.35 for g in v.groups)
                for v in v_list
            )
            if is_wrist_poly and max(v.co.z for v in v_list) >= z_wr_min - 0.010 * s:
                for li in poly.loop_indices:
                    uv1_bs.data[li].uv = (1.0, 0.0)

    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Female Body Profile & 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + 0.012 * s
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

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.0355 * s
    # Keep NeckSkin cleanly behind the scooped crewneck collar front rim (`yf <= -0.052*s` at clavicle base,
    # narrowing to `-0.038*s` at z = 1.292) so the sculpted 3D ribbed crewneck wraps continuously across
    # front center without NeckSkin ever clipping through!
    neck_levels = [
        (sh_z - 0.055 * s, 0.058 * s, -0.052 * s, 0.052 * s, 0.56),
        (neck_z - 0.034 * s, 0.043 * s, -0.040 * s, 0.041 * s, 0.66),
        (neck_z - 0.010 * s, nk_r * 1.03, -nk_r * 1.01, nk_r * 0.96, 0.74),
        (neck_z + 0.008 * s, nk_r * 1.00, -nk_r * 0.98, nk_r * 0.93, 0.80),
        (head_z - 0.012 * s, nk_r * 0.97, -nk_r * 0.96, nk_r * 0.91, 0.86),
        (head_z + 0.016 * s, nk_r * 0.94, -nk_r * 0.92, nk_r * 0.88, 0.93),
        (head_z + 0.046 * s, nk_r * 0.85, -nk_r * 0.80, nk_r * 0.80, 1.00),  # deep inside jaw/cranium!
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED SHORT-SLEEVE CREWNECK TEE (`TeeWhole`)
    # Sculpted 3D rolled ribbed crewneck collar + soft waist tuck blouson + 3-ring rounded
    # deltoid shoulder dome + concentric double-walled short sleeves!
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.078 * s    # High-waisted skirt top (~1.050)
    z_tee_tuck = z_waist_top - 0.036 * s
    n_u = 48

    # Vertical rings 8..12 (4 vertical steps) x 8 cols -> 2*(4+8) = 24-vert armhole loop!
    # Strictly monotonic Z from tucked waist (1.014) -> bust (1.180) -> armhole (1.227..1.326) -> rolled crewneck!
    # Spec: (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill, collar_mode)
    tee_v_levels = [
        (0.000, z_tee_tuck,              -0.006 * s, 0.0, 0.0, 0.00, 0),  # 0 tucked cleanly inside skirt waistband
        (0.070, z_waist_top - 0.010 * s, -0.002 * s, 0.15, 0.1, 0.04, 0), # 1 waist tuck entry
        (0.140, z_waist_top + 0.008 * s,  0.005 * s, 0.65, 0.4, 0.10, 0), # 2 soft waist-tuck blouson lip!
        (0.220, z_waist_top + 0.030 * s,  0.007 * s, 0.80, 0.5, 0.12, 0), # 3 soft tucked blouson puff
        (0.330, z_waist_top + 0.062 * s,  0.005 * s, 0.35, 0.3, 0.10, 0), # 4 slim waist / lower ribcage (1.112)
        (0.450, z_waist_top + 0.096 * s,  0.005 * s, 0.15, 0.2, 0.08, 0), # 5 lower bust (1.146)
        (0.560, z_waist_top + 0.130 * s,  0.006 * s, 0.05, 0.15, 0.06, 0),# 6 bust apex (1.180)
        (0.630, sh_z - 0.098 * s,         0.005 * s, 0.0, 0.1, 0.05, 0),  # 7 upper chest below armhole (1.205)
        (0.690, sh_z - 0.076 * s,         0.004 * s, 0.0, 0.05, 0.04, 0), # 8 <- armhole bottom (armpit, 1.227)
        (0.750, sh_z - 0.040 * s,         0.003 * s, 0.0, 0.0, 0.03, 0),  # 9 (1.263)
        (0.805, sh_z - 0.004 * s,         0.002 * s, 0.0, 0.0, 0.02, 0),  # 10 (1.299)
        (0.845, sh_z + 0.012 * s,         0.001 * s, 0.0, 0.0, 0.00, 0),  # 11 (1.315)
        (0.875, sh_z + 0.022 * s,         0.000 * s, 0.0, 0.0, 0.00, 0),  # 12 <- armhole top (shoulder slope, 1.325)
        (0.896, neck_z - 0.002 * s,       0.000 * s, 0.0, 0.0, 0.00, 1),  # 13 crewneck collar base seam (1.326 side / 1.284 front!)
        (0.926, neck_z + 0.004 * s,       0.0040 * s, 0.0, 0.0, 0.00, 2), # 14 3D proud ribbed collar outer wall
        (0.958, neck_z + 0.011 * s,       0.0036 * s, 0.0, 0.0, 0.00, 3), # 15 rolled crewneck collar top crest (1.339 side / 1.297 front!)
        (0.978, neck_z + 0.009 * s,      -0.0015 * s, 0.0, 0.0, 0.00, 4), # 16 inner lip turn
        (1.000, neck_z - 0.005 * s,      -0.0065 * s, 0.0, 0.0, 0.00, 5), # 17 clean 90-deg inward return inside NeckSkin (taper=1.0)
    ]
    for k_chk in range(15):
        if tee_v_levels[k_chk + 1][1] <= tee_v_levels[k_chk][1]:
            raise RuntimeError(f"Non-monotonic tee ring Z at {k_chk}: {tee_v_levels[k_chk][1]} -> {tee_v_levels[k_chk + 1][1]}")

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill, cmode in tee_v_levels:
        ease_x = 0.006 * s + extra_pad
        ease_f = 0.007 * s + extra_pad
        ease_b = 0.007 * s + extra_pad
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            # Compute actual scooped height z_cur FIRST, then evaluate anatomical clavicle/chest bounds
            # AT z_cur so the front neckline & 3D ribbed collar stay strictly proud outside NeckSkin!
            z_cur = z_ring
            if v_uv >= 0.78 and cmode == 0:
                t_sc = _sstep(0.78, 0.896, v_uv)
                z_cur -= ((0.042 * s) * (max(0.0, cf) ** 1.65) + (0.012 * s) * (max(0.0, -cf) ** 1.60)) * t_sc
            elif cmode >= 1:
                z_cur -= (0.042 * s) * (max(0.0, cf) ** 1.65) + (0.012 * s) * (max(0.0, -cf) ** 1.60)

            yf, yb, rx = body.torso_draped(z_cur, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=wfill)
            # Keep ribcage strictly narrower than LeftArm.x so dropped arms never clip torso!
            if 0.14 <= v_uv <= 0.72:
                rx = min(rx, abs(p_sh_l.x) - 0.006 * s)

            if cmode >= 1:
                # Smoothly wrap the 3D rolled ribbed collar around the curved neckline:
                # Front dips onto upper clavicle (cleanly 18-24 mm forward of NeckSkin), sides & back hug neck!
                front_w = max(0.0, cf) ** 1.25
                if cmode == 1:
                    rx_c = nk_r + 0.022 * s
                    yf_c = -(nk_r + 0.016 * s + 0.022 * s * front_w)
                    yb_c = nk_r + 0.016 * s
                elif cmode == 2:
                    rx_c = nk_r + 0.019 * s
                    yf_c = -(nk_r + 0.015 * s + 0.021 * s * front_w)
                    yb_c = nk_r + 0.014 * s
                elif cmode == 3:
                    rx_c = nk_r + 0.013 * s
                    yf_c = -(nk_r + 0.011 * s + 0.017 * s * front_w)
                    yb_c = nk_r + 0.010 * s
                elif cmode == 4:
                    rx_c = nk_r + 0.004 * s
                    yf_c = -(nk_r + 0.004 * s + 0.011 * s * front_w)
                    yb_c = nk_r + 0.004 * s
                else:
                    rx_c = nk_r * 0.92
                    yf_c = -(nk_r * 0.92 + 0.005 * s * front_w)
                    yb_c = nk_r * 0.88
                rx, yf, yb = rx_c, yf_c, yb_c

            w_mod = (
                0.0020 * s * wave_amt * (0.65 * math.cos(8.0 * az + 0.35) + 0.35 * math.sin(6.0 * az))
                + 0.0014 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric Short Sleeves with 3-Ring Rounded Deltoid Dome + Double-Walled Hem Return!
    sleeve_rings_by_side: dict[str, list[list[Vector]]] = {}
    sleeve_vs_by_side: dict[str, list[float]] = {}
    arm_axes: dict[str, tuple[Vector, Vector, Vector, Vector, float, Vector, float]] = {}

    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        p_wr_ring = wrist_ring_center[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_dir_u = p_el - p_sh
        arm_len_u = max(0.05, arm_dir_u.length)
        arm_dir_u_n = arm_dir_u / arm_len_u
        arm_dir_f = p_wr_ring - p_el
        arm_len_f = max(0.05, arm_dir_f.length)
        arm_dir_f_n = arm_dir_f / arm_len_f
        arm_axes[side] = (p_sh, p_el, p_wr_ring, arm_dir_u_n, arm_len_u, arm_dir_f_n, arm_len_f)

        # Relaxed casual cotton short sleeve down to ~58% upper arm (matching `tee-skirt.png`!)
        # Rings 0..2 = clean inner sleeve return (v <= 0.12, single-color lining, OutlineTaper=1.0)
        # Ring 3 = rolled 4 mm bottom hem lip; Rings 4..7 = outer relaxed short sleeve;
        # Rings 8..10 = 3-ring rounded anime deltoid shoulder dome welded 1-to-1 to armhole!
        slv_profile = [
            (p_sh.lerp(p_el, 0.360), 0.0345 * s, 0.000, 0.0, None),  # 0 inner sleeve wall top (clear of 0.030 bare arm!)
            (p_sh.lerp(p_el, 0.480), 0.0375 * s, 0.060, 0.0, None),  # 1 inner sleeve wall mid
            (p_sh.lerp(p_el, 0.565), 0.0405 * s, 0.115, 0.0, None),  # 2 inner sleeve hem corner
            (p_sh.lerp(p_el, 0.585), 0.0445 * s, 0.145, 0.3, None),  # 3 rolled 4 mm outer hem bottom lip
            (p_sh.lerp(p_el, 0.565), 0.0470 * s, 0.195, 0.5, None),  # 4 stitched hem band
            (p_sh.lerp(p_el, 0.490), 0.0462 * s, 0.350, 0.4, None),  # 5 lower short sleeve
            (p_sh.lerp(p_el, 0.410), 0.0452 * s, 0.520, 0.25, None), # 6 mid short sleeve
            (p_sh.lerp(p_el, 0.340), 0.0445 * s, 0.680, 0.1, None),  # 7 upper short sleeve
            # 3-ring rounded anime deltoid dome curving monotonically down & out!
            (p_sh.lerp(p_el, 0.250), 0.0442 * s, 0.800, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.030 * s)), 0.0448 * s, 0.885, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.014 * s, 0.0, -0.020 * s)), 0.0455 * s, 0.948, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24  # Exact 1-to-1 match with 24-vert armhole perimeter!
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif i <= 2:
                # Inner return runs parallel to outer arm axis (pointing UP toward shoulder)
                tang = -arm_dir_u_n
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(3, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            upper_inner_ease = _sstep(0.55, 0.70, v_uv) * (1.0 - _sstep(0.80, 0.90, v_uv))
            ring = []
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = rad + 0.0016 * s * wave * (0.65 * math.cos(5.0 * a + 0.4) + 0.35 * math.sin(3.0 * a))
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
            inward = _sstep(0.024 * s, -0.032 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    tee_obj = build_welded_top_with_sleeves(
        f"{out_stem}_TeeWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_TORSO,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(8, 12),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_tee_whole,
        taper_val=0.0,
    )

    # Disable inverted-hull outline on:
    # (a) inner collar return faces (ZONE_TORSO, v >= 0.966)
    # (b) tucked tee bottom faces inside skirt (ZONE_TORSO, v <= 0.085)
    # (c) inner short-sleeve return faces (ZONE_SLEEVE, v <= 0.135)
    uv0_tw = tee_obj.data.uv_layers.get("UVMap")
    uv1_tw = tee_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        v_col_cut = ZONE_TORSO[1][0] + (ZONE_TORSO[1][1] - ZONE_TORSO[1][0]) * (0.008 + 0.984 * 0.964)
        v_tuck_cut = ZONE_TORSO[1][0] + (ZONE_TORSO[1][1] - ZONE_TORSO[1][0]) * (0.008 + 0.984 * 0.085)
        v_slv_in_cut = ZONE_SLEEVE[1][0] + (ZONE_SLEEVE[1][1] - ZONE_SLEEVE[1][0]) * (0.008 + 0.984 * 0.135)
        for poly in tee_obj.data.polygons:
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            v_min_p, v_max_p = min(vs_p), max(vs_p)
            in_torso = v_min_p >= ZONE_TORSO[1][0] - 1e-4
            in_sleeve = (v_min_p >= ZONE_SLEEVE[1][0] - 1e-4) and (v_max_p <= ZONE_SLEEVE[1][1] + 1e-4)
            if (in_torso and (v_max_p >= v_col_cut or v_min_p <= v_tuck_cut)) or (in_sleeve and v_min_p <= v_slv_in_cut):
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D SCULPTED SLATE-BLUE LEFT-CHEST POCKET (raycast-conformed onto TeeWhole!)
    # Placed on wearer's left chest (+X), using straight +Y ray_cast so the pocket keeps full
    # tailored height across the convex bust curve (zero vertical collapse!) and sits proudly +3.5 mm!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    z_pk_bot = z_waist_top + 0.112 * s  # ~1.162 (matches `tee-skirt.png` pocket placement!)
    z_pk_top = z_waist_top + 0.178 * s  # ~1.228 (6.6 cm tall x 4.6 cm wide crisp shirt pocket)
    pk_rings = []
    pk_vs = [k / 9.0 for k in range(10)]
    for v_uv in pk_vs:
        z_p = z_pk_bot + (z_pk_top - z_pk_bot) * v_uv
        v_edge = _sstep(0.0, 0.14, v_uv) * _sstep(0.0, 0.14, 1.0 - v_uv)
        # Clean tailored shirt pocket silhouette (gently beveled bottom corners)
        x_lo = (0.024 + 0.004 * (1.0 - _sstep(0.0, 0.22, v_uv))) * s
        x_hi = (0.070 - 0.004 * (1.0 - _sstep(0.0, 0.22, v_uv))) * s
        ring = []
        for iu in range(10):
            fu = iu / 9.0
            x_q = x_lo + (x_hi - x_lo) * fu
            u_edge = _sstep(0.0, 0.15, fu) * _sstep(0.0, 0.15, 1.0 - fu)
            proud = 0.0018 * s + 0.0036 * s * (u_edge * v_edge)
            ok, loc, nrm, _fi = tee_obj.ray_cast(Vector((x_q, -0.35 * s, z_p)), Vector((0.0, 1.0, 0.0)))
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.18, -0.98, 0.0))
                if n_out.y > 0.0:
                    n_out = -n_out
                ring.append(loc + n_out * proud)
            else:
                ring.append(Vector((x_q, -0.130 * s, z_p)))
        pk_rings.append(ring)

    pk_obj = build_loft_mesh(
        f"{out_stem}_ChestPocket", pk_rings, ZONE_POCKET, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, taper_val=0.45, v_coords=pk_vs,
    )
    transfer_weights_from_obj(pk_obj, tee_obj, bone_names)

    # -------------------------------------------------------------------------
    # 5. BARE ANATOMICAL S-CURVE ARMS (`BareArm_Left`, `BareArm_Right`, Exact Left == Right > 0!)
    # Start deep inside short sleeves & join seamlessly onto `BaseSkin` wrists/hands!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr_ring, du, lu, df, lf = arm_axes[side]
        rx_wr, ry_wr = wrist_ring_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_profile = [
            (p_wr_ring + df * (0.010 * s),  rx_wr * 0.86, ry_wr * 0.86, 0.00), # 0 tucked cleanly inside hand
            (p_wr_ring,                     rx_wr * 0.99, ry_wr * 0.99, 0.02), # 1 exact elliptical wrist match!
            (p_el.lerp(p_wr_ring, 0.935),   max(rx_wr, 0.0176 * s), max(ry_wr, 0.0172 * s), 0.07), # 2 smooth wrist flare
            (p_el.lerp(p_wr_ring, 0.820),   0.0200 * s,       0.0194 * s,       0.18), # 3 lower forearm
            (p_el.lerp(p_wr_ring, 0.640),   0.0234 * s,       0.0228 * s,       0.28), # 4 mid forearm
            (p_el.lerp(p_wr_ring, 0.420),   0.0258 * s,       0.0250 * s,       0.38), # 5 upper forearm swell
            (p_el.lerp(p_wr_ring, 0.180),   0.0266 * s,       0.0258 * s,       0.44), # 6 below elbow
            (p_el,                          0.0262 * s,       0.0256 * s,       0.48), # 7 sleek elbow
            (p_sh.lerp(p_el, 0.780),        0.0280 * s,       0.0272 * s,       0.54), # 8 lower bicep
            (p_sh.lerp(p_el, 0.600),        0.0294 * s,       0.0286 * s,       0.60), # 9 sleeve exit (well inside 0.039 inner wall!)
            (p_sh.lerp(p_el, 0.420),        0.0298 * s,       0.0290 * s,       0.65), # 10 tucked inside sleeve
            (p_sh.lerp(p_el, 0.280),        0.0285 * s,       0.0278 * s,       0.68), # 11 high inside sleeve
        ]
        a_rings = []
        a_vs = []
        a_tapers = []
        pts_a = [item[0] for item in arm_profile]
        for i, (pt, rx_a, ry_a, v_uv) in enumerate(arm_profile):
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
            for iu in range(22):
                a = -math.pi + (2.0 * math.pi * iu) / 22.0
                ring.append(pt + out_ax * (math.cos(a) * rx_a) + fwd_ax * (math.sin(a) * ry_a))
            a_rings.append(ring)
            a_vs.append(v_uv)
            if i < len(arm_profile) - 1:
                # Suppress outline across the overlapping wrist-join zone (i <= 1) & tucked upper sleeve top (i >= 9)
                a_tapers.append(1.0 if (i <= 1 or i >= 9) else 0.0)

        def make_bare_arm_w(side_name=side, psh=p_sh, pel=p_el, du_s=du, lu_s=lu, df_s=df, lf_s=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(df_s) / lf_s
                if tf < -0.18:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.86:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.86, 1.00, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", a_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_w(), closed_u=True, taper_val=0.0,
            v_coords=a_vs, per_ring_tapers=a_tapers,
        )

    # -------------------------------------------------------------------------
    # 6. HIGH-WAISTED DUSTY SLATE-BLUE PLEATED A-LINE SKIRT (`Skirt`)
    # Double-walled continuous manifold: 16 soft sculpted pleats + tailored fitted waistband
    # + single-color dark slate inner lining (`OutlineTaper = 1.0`) + smooth walking drape!
    # -------------------------------------------------------------------------
    z_skirt_hem = p_th_l.lerp(p_kn_l, 0.68).z  # Breezy above-knee hem (~0.668, matching `tee-skirt.png`!)
    z_wb_bot = z_waist_top - 0.036 * s
    n_su_sk = 64  # Divisible by 16 pleats -> 4 verts per pleat for crisp smooth soft-pleat crests/valleys!

    yf_hip_ref, yb_hip_ref, rx_hip_ref = body.torso_bounds(body.z_pelv_bot)

    # Spec: (v_uv, z_r, ex, ef, eb, flx, flf, flb, pleat_amp, is_lining)
    # Inner lining stays cleanly 14-18 mm INSIDE the outer skirt's deepest pleat troughs at every ring
    # above the hem turn so ZERO lining vertices can ever poke through the outer pleats!
    skirt_specs = [
        # --- Inner Single-Color Slate Skirt Lining (tucked cleanly inside up to hips, OutlineTaper = 1.0!) ---
        (0.55, hips_z - 0.015 * s,      0.002 * s, 0.002 * s, 0.002 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, True),
        (0.32, z_skirt_hem + 0.160 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.018 * s, 0.014 * s, 0.018 * s, 0.00, True),
        (0.14, z_skirt_hem + 0.068 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.044 * s, 0.036 * s, 0.042 * s, 0.20, True),
        (0.02, z_skirt_hem + 0.008 * s, 0.007 * s, 0.007 * s, 0.008 * s, 0.077 * s, 0.062 * s, 0.070 * s, 0.85, True),
        # --- Clean 4.5 mm Rolled Bottom Hem Lip ---
        (0.00, z_skirt_hem,             0.012 * s, 0.012 * s, 0.014 * s, 0.085 * s, 0.070 * s, 0.079 * s, 1.00, False),
        # --- Outer Flowing 16-Pleat A-Line Skirt (dense ~2.5 cm rings for smooth walking bend!) ---
        (0.08, z_skirt_hem + 0.036 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.075 * s, 0.062 * s, 0.070 * s, 0.94, False),
        (0.18, z_skirt_hem + 0.082 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.062 * s, 0.051 * s, 0.058 * s, 0.84, False),
        (0.28, z_skirt_hem + 0.128 * s, 0.012 * s, 0.012 * s, 0.014 * s, 0.050 * s, 0.041 * s, 0.046 * s, 0.72, False),
        (0.39, z_skirt_hem + 0.175 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.038 * s, 0.031 * s, 0.035 * s, 0.58, False),
        (0.50, z_skirt_hem + 0.222 * s, 0.011 * s, 0.011 * s, 0.013 * s, 0.026 * s, 0.021 * s, 0.024 * s, 0.44, False),
        (0.62, hips_z - 0.022 * s,      0.010 * s, 0.010 * s, 0.012 * s, 0.016 * s, 0.013 * s, 0.014 * s, 0.30, False),
        (0.74, hips_z + 0.012 * s,      0.010 * s, 0.010 * s, 0.011 * s, 0.008 * s, 0.007 * s, 0.007 * s, 0.18, False),
        (0.86, z_wb_bot,                0.009 * s, 0.009 * s, 0.010 * s, 0.002 * s, 0.002 * s, 0.002 * s, 0.06, False),
        # --- Sculpted High-Waistband (snug over tucked cream tee!) ---
        (0.93, z_wb_bot + 0.018 * s,    0.008 * s, 0.008 * s, 0.009 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        (1.00, z_waist_top,             0.008 * s, 0.008 * s, 0.009 * s, 0.000 * s, 0.000 * s, 0.000 * s, 0.00, False),
        # --- Rolled Waistband Inner Return (tucked cleanly into tee tuck, OutlineTaper = 1.0!) ---
        (0.96, z_waist_top - 0.006 * s, -0.002 * s, -0.002 * s, -0.002 * s, 0.0, 0.0, 0.0, 0.00, True),
    ]

    skirt_rings = []
    skirt_vs = []
    skirt_ring_zones = []
    skirt_ring_tapers = []

    # Smooth monotonic A-line base contour from waistband (z_wb_bot) smoothly down to hem (zero back-hip shelf!)
    yf_wb_ref, yb_wb_ref, rx_wb_ref = body.torso_draped(z_wb_bot, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.06)
    yf_base_sk = min(yf_hip_ref, -0.088 * s)
    yb_base_sk = 0.112 * s
    rx_base_sk = max(rx_hip_ref, 0.125 * s)

    for idx_s, (v_uv, z_r, ex, ef, eb, flx, flf, flb, p_amp, is_lin) in enumerate(skirt_specs):
        if z_r <= z_wb_bot:
            t_sk = _clamp01((z_wb_bot - z_r) / max(0.05, z_wb_bot - z_skirt_hem))
            t_hip_curve = _sstep(0.0, 0.42, t_sk)
            yf_b = yf_wb_ref * (1.0 - t_hip_curve) + yf_base_sk * t_hip_curve
            yb_b = yb_wb_ref * (1.0 - t_hip_curve) + yb_base_sk * t_hip_curve
            rx_b = rx_wb_ref * (1.0 - t_hip_curve) + rx_base_sk * t_hip_curve
        else:
            yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=0.0, ease_front=0.0, ease_back=0.0, waist_fill=0.06)

        rx_cur = rx_b + ex + flx
        yf_cur = yf_b - ef - flf
        yb_cur = yb_b + eb + flb

        ring = []
        for iu in range(n_su_sk):
            u01 = iu / float(n_su_sk)
            az = -math.pi + (2.0 * math.pi * iu) / float(n_su_sk)
            # 16 flowing soft accordion/box pleats matched 1:1 in phase to ZONE_SKIRT (`cos(u * 16 * 2pi)`)!
            pleat_r = 0.0062 * s * p_amp * math.cos(u01 * 16.0 * math.pi * 2.0)
            # Gentle symmetric organic A-line swing wave so skirt silhouette reads soft & alive!
            swing_r = 0.0028 * s * p_amp * math.cos(4.0 * az)
            x_p, y_p = body.eval_torso_xy(az, yf_cur - (pleat_r + swing_r), yb_cur + (pleat_r + swing_r), rx_cur + (pleat_r + swing_r))
            z_cur = z_r + 0.0018 * s * p_amp * math.cos(u01 * 16.0 * math.pi * 2.0)
            ring.append(Vector((x_p, y_p, z_cur)))

        skirt_rings.append(ring)
        skirt_vs.append(v_uv)
        if idx_s < len(skirt_specs) - 1:
            next_is_lin = skirt_specs[idx_s + 1][9]
            if is_lin or next_is_lin:
                if idx_s == 3:
                    skirt_ring_zones.append(ZONE_SKIRT)
                    skirt_ring_tapers.append(0.0)
                else:
                    skirt_ring_zones.append(ZONE_SKIRT_LINING)
                    skirt_ring_tapers.append(1.0)
            else:
                skirt_ring_zones.append(ZONE_SKIRT)
                skirt_ring_tapers.append(0.0)

    def w_skirt(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_skirt_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.025 * s, max_drop=0.94,
        )

    build_loft_mesh(
        f"{out_stem}_Skirt",
        skirt_rings,
        ZONE_SKIRT,
        outfit_col,
        mat,
        bone_names,
        w_skirt,
        closed_u=True,
        taper_val=0.0,
        v_coords=skirt_vs,
        per_ring_zones=skirt_ring_zones,
        per_ring_tapers=skirt_ring_tapers,
    )

    # -------------------------------------------------------------------------
    # 7. MODEST ENCLOSED UNDERSHORTS (`UnderShorts` via `build_welded_bottoms`, Left == Right > 0!)
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_us_top = hips_z + 0.024 * s
    z_us_hem = p_th_l.lerp(p_kn_l, 0.44).z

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
        yf, yb, rx = body.torso_draped(z, ease_x=0.001 * s, ease_front=0.001 * s, ease_back=0.001 * s, waist_fill=0.0)
        # Keep concealed UnderShorts strictly >=10 mm inside Skirt's back pleat troughs!
        yb = min(yb, 0.088 * s)
        yf = max(yf, -0.082 * s)
        rx = min(rx, 0.116 * s)
        pelv_rings.append([
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / float(n_pw), yf, yb, rx), z))
            for iu in range(n_pw)
        ])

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
        for z_l, ex, ef, eb, v_uv in us_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            l_rings.append([
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 24.0) * rx_d,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 24.0) * ry_h, z_l))
                for iu in range(24)
            ])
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
        taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 8. BARE ANATOMICAL S-CURVE LEGS, RIBBED CREW SOCKS (-1.4 cm TUCK) & COURT SNEAKERS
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

        # (a) Bare S-curve anime legs (tucked cleanly inside Crew Socks at bottom & UnderShorts at top!)
        bare_zs = [
            p_ft.z + 0.055 * s,
            p_ft.z + 0.130 * s,
            p_ft.z + 0.210 * s,
            p_ft.z + 0.295 * s,
            p_kn.z - 0.052 * s,
            p_kn.z,
            p_kn.z + 0.055 * s,
            p_th.lerp(p_kn, 0.72).z,
            p_th.lerp(p_kn, 0.54).z,
            p_th.lerp(p_kn, 0.36).z,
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
            bare_vs.append(0.22 + 0.44 * (idx_b / float(len(bare_zs) - 1)))

        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_w(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # (b) Warm Cream Ribbed Crew Socks (`-1.4 cm` tucked inside sneaker collar at 100% Foot!)
        def make_sock_w(side_name=side, pft=p_ft):
            def w_sk(co: Vector) -> dict[str, float]:
                if co.z <= pft.z + 0.015 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = _sstep(pft.z + 0.010 * s, pft.z + 0.055 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_sk

        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.178 * s) * f
            pt = leg_bone_center_s(z_s)
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            pad_s = 0.0042 * s if iv < 7 else 0.0032 * s
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(2.0 * math.pi * iu / 20.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 20.0) * ry_h, z_s))
                for iu in range(20)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_sock_w(), closed_u=True, taper_val=0.16,
        )

        # (c) Cream & Slate-Blue Low-Top Court Sneakers (100% Foot!)
        shoe_levels = [
            (0.000 * s, 0.041 * s, 0.130 * s, 0.045 * s, 0.00),
            (0.010 * s, 0.052 * s, 0.148 * s, 0.052 * s, 0.10),
            (0.026 * s, 0.053 * s, 0.150 * s, 0.054 * s, 0.28),
            (0.042 * s, 0.050 * s, 0.134 * s, 0.052 * s, 0.46),
            (0.058 * s, 0.046 * s, 0.100 * s, 0.050 * s, 0.68),
            (0.076 * s, 0.043 * s, 0.068 * s, 0.047 * s, 0.86),
            (0.088 * s, 0.040 * s, 0.052 * s, 0.043 * s, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx_sh, ry_f, ry_b, v_uv in shoe_levels:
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
                ring.append(Vector((p_ft.x + math.sin(az) * rx_sh, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        def make_shoe_w(side_name=side):
            return lambda _co: {f"{side_name}Foot": 1.0}

        build_loft_mesh(
            f"{out_stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, make_shoe_w(), closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        )

    # -------------------------------------------------------------------------
    # 9. MANDATORY PHASE 2 AUDITS (Limb Symmetry, Neck Head Cap, 10 Fingers!)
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

    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    vg_head = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = 0.0
    if vg_head is not None:
        for v in neck_obj.data.vertices:
            for g in v.groups:
                if g.group == vg_head.index and g.weight > max_neck_head_w:
                    max_neck_head_w = g.weight
    if max_neck_head_w > 0.89:
        raise RuntimeError(f"NeckSkin Head weight cap violated: max={max_neck_head_w:.3f} > 0.88")

    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    preserved_finger_bones = sum(1 for bn in finger_bones if bone_counts.get(bn, 0) > 0)
    if preserved_finger_bones < 10:
        raise RuntimeError(f"Finger bones missing in BaseSkin! Found only {preserved_finger_bones}/{len(finger_bones)}")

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
    }


def main() -> None:
    res = build_tee_skirt()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "tee-skirt", "built": [res]}))


if __name__ == "__main__":
    main()
