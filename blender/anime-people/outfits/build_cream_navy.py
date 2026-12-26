"""Dedicated Phase 2 High-Craft Authoring Script: Cream Shirt & Navy Trousers (slot: `cream-navy`).

Elevates the unisex `cream-navy` outfit (4 bodies: woman, man, boy, girl) into genuinely
tailored 3D anime button-down shirts & pressed navy trousers with crisp 2048x2048 HoYoverse-style
soft-cloth cel atlases:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/cream-navy.blend` + `cream-navy_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/cream-navy-man.blend` + `cream-navy-man_atlas.png`

Craft & Phase 2 Compliance:
  1. Anatomical S-Curve (`AnimeBodyProfile`) with slim tailored ribcage (`rx < LeftArm.x`) and
     subtle tucked-in blouson waist overhang cleanly meeting the high-waisted trouser belt.
  2. Continuous welded manifold top+sleeves (`build_welded_top_with_sleeves`, 24-vert armhole)
     with 3-ring rounded anime deltoid shoulders, concentric sleeves, buttoned double-walled
     barrel cuffs (`OutlineTaper=1.0` inside, `2.8 cm` forearm tuck), and C-backed `Left == Right`
     weight symmetry.
  3. 3D folded tailored shirt collar (`48` segs, double-walled with single-color inner collar
     stand, `OutlineTaper=1.0` inside, `0` shirt-collar intrusion) over a single `36`-seg
     `NeckSkin` capped strictly at `0.88 Head`.
  4. Surface-snapped 3D tailored details (`closest_point_on_mesh` + `DATA_TRANSFER` weights):
     vertical front button placket, 6 domed horn/gold placket buttons + cuff buttons, left-chest
     patch pocket, cognac leather belt + 4 trouser belt loops + brushed-brass metallic buckle.
  5. Continuous welded bifurcated tailored navy trousers (`build_welded_bottoms`, `n_pw=24, M=12,
     K=11`, pinned `u=0.50`) with crisp front pressed crease, trim front thigh ease, dense
     upper-hip rings, C1 `Hips->Thigh` blend, and `-1.4 cm` ankle tuck into tailored leather
     loafers (woman) / stitched cap-toe Oxfords (man).

Run via:
  & "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_cream_navy.py
Then export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:export-outfit -- --outfit cream-navy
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
    # Warm cream / ivory Oxford cotton shirt (preserving cream-navy.png identity!)
    "cream_hi": hex_rgb("#FAF6EC"),
    "cream_lit": hex_rgb("#F3ECE0"),
    "cream_mid": hex_rgb("#E7DEC9"),
    "cream_shd": hex_rgb("#C9BEA5"),
    "cream_deep": hex_rgb("#A6997E"),
    "cream_ink": hex_rgb("#5A5040"),
    # Crisp bright ivory contrast collar & placket
    "collar_hi": hex_rgb("#FCFBF7"),
    "collar_mid": hex_rgb("#F4EFE3"),
    "collar_shd": hex_rgb("#D8CFC0"),
    "collar_in": hex_rgb("#EFE9DB"),
    # Subtle warm tonal Oxford weave & button accents
    "weave_tint": hex_rgb("#D9CEB6"),
    "btn_hi": hex_rgb("#E8C882"),
    "btn_mid": hex_rgb("#C59A4E"),
    "btn_shd": hex_rgb("#8B672C"),
    "btn_ink": hex_rgb("#4C3717"),
    # Tailored midnight/slate navy wool-cotton trousers (rich lifted cel navy, never dead flat!)
    "navy_hi": hex_rgb("#476082"),
    "navy_lit": hex_rgb("#39506F"),
    "navy_mid": hex_rgb("#2B3F5B"),
    "navy_shd": hex_rgb("#1E2E45"),
    "navy_deep": hex_rgb("#162336"),
    "navy_ink": hex_rgb("#0F1826"),
    # Rich cognac / saddle-brown leather belt & dress shoes (harmonizes with bagColorHex #99744e)
    "leather_hi": hex_rgb("#9A6844"),
    "leather_lit": hex_rgb("#835434"),
    "leather_mid": hex_rgb("#6A4126"),
    "leather_shd": hex_rgb("#4B2C18"),
    "leather_ink": hex_rgb("#2B170C"),
    # Brushed brass metallic buckle
    "brass_hi": hex_rgb("#F3DA94"),
    "brass_mid": hex_rgb("#D3AA56"),
    "brass_shd": hex_rgb("#936F2A"),
    # Dress socks & shoe soles
    "sock_ivory": hex_rgb("#EFECE2"),
    "sock_ivory_shd": hex_rgb("#CFC9BA"),
    "sock_navy": hex_rgb("#22324A"),
    "sock_navy_shd": hex_rgb("#162133"),
    "sole_dark": hex_rgb("#261C17"),
    "sole_welt": hex_rgb("#543825"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives Oxford-check sleeves (430x983 px) & bottoms (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_BELT = ((0.00, 0.12), (0.00, 0.16))
ZONE_SOCK = ((0.12, 0.22), (0.00, 0.16))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.16))
ZONE_COLLAR = ((0.42, 0.60), (0.54, 0.64))
ZONE_POCKET = ((0.60, 0.72), (0.54, 0.64))
ZONE_PLACKET = ((0.72, 0.80), (0.54, 0.64))
ZONE_BUTTON = ((0.80, 0.86), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.86, 0.93), (0.54, 0.64))
ZONE_BUCKLE = ((0.93, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.41))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Soft Oxford Cotton Texture Helpers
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


def apply_oxford_subtle_check(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    freq_u: float = 28.0,
    freq_v: float = 22.0,
    strength: float = 0.14,
) -> None:
    """Paint the delicate tonal warm-cream Oxford weave check echoing cream-navy.png!"""
    # Strictly clamp sin >= 0.0 so fractional powers never produce NaN!
    stripe_u = np.maximum(0.0, np.sin(u * freq_u * math.pi * 2.0)) ** 10.0
    stripe_v = np.maximum(0.0, np.sin(v * freq_v * math.pi * 2.0)) ** 10.0
    check = np.clip(stripe_u * 0.75 + stripe_v * 0.55, 0.0, 1.0) * strength
    blend_rgb(buf, check, PAL["weave_tint"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_cream_navy_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Cream Shirt & Navy Trousers soft-cloth cel atlas."""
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
    # ZONE A: Tailored Cream Oxford Button-Down Shirt Torso
    # u=0.50 FRONT CENTER, u=0.25 RIGHT SIDE, u=0.75 LEFT SIDE, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["cream_mid"]
    sub[..., 3] = 1.0

    # Broad soft cotton form lighting (luminous cream upper chest & upper back + crisp side depth)
    chest_hi = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.36, 0.88, v) * (1.0 - smoothstep(0.06, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.82) * 0.65, PAL["cream_lit"])
    blend_rgb(sub, smoothstep(0.62, 0.94, v) * (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50))) * 0.35, PAL["cream_hi"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.22, v)
    blend_rgb(sub, side_ao * 0.52, PAL["cream_shd"])

    # Subtle tonal warm-cream Oxford weave check (before folds so folds shade over it!)
    apply_oxford_subtle_check(sub, u, v, freq_u=32.0, freq_v=24.0, strength=0.18)

    # Soft cast shadow beneath the folded shirt collar around the upper yoke
    collar_ao_f = (1.0 - smoothstep(0.04, 0.16, np.abs(u - 0.50))) * smoothstep(0.76, 0.94, v)
    collar_ao_b = (1.0 - smoothstep(0.05, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.80, 0.96, v)
    blend_rgb(sub, np.maximum(collar_ao_f * 0.38, collar_ao_b * 0.44), PAL["cream_shd"])

    # Tailored shirt back horizontal shoulder yoke seam + neat center box pleat!
    back_mask = 1.0 - smoothstep(0.20, 0.23, np.minimum(u, 1.0 - u))
    yoke_line = (1.0 - smoothstep(0.0025, 0.0065, np.abs(v - 0.80))) * back_mask
    blend_rgb(sub, yoke_line * 0.62, PAL["cream_ink"])
    # Back center box pleat lines (u near 0.025 and 0.975 below yoke)
    for u_pl in (0.022, 0.978):
        paint_seam_line(sub, u, v, (u_pl, 0.795), (u_pl, 0.50), (u_pl, 0.18),
                        width=0.0024, ink_rgb=PAL["cream_ink"], ink_strength=0.48)

    # Subtle tailored side-seam topstitching (clean blouse front without harsh bracket dart lines)
    for u_sd in (0.25, 0.75):
        paint_seam_line(sub, u, v, (u_sd, 0.64), (u_sd, 0.36), (u_sd, 0.06),
                        width=0.0024, ink_rgb=PAL["cream_ink"], ink_strength=0.46)

    # Soft contact AO right behind the 3D front placket & left-chest pocket (u ~ 0.57..0.67)
    d_plk_ao = _sd_box(u, v, 0.50, 0.46, 0.026, 0.44, r=0.005)
    blend_rgb(sub, (1.0 - smoothstep(0.0, 0.014, d_plk_ao)) * 0.30, PAL["cream_shd"])
    d_pk_ao = _sd_box(u, v, 0.618, 0.640, 0.048, 0.088, r=0.006)
    blend_rgb(sub, (1.0 - smoothstep(0.0, 0.016, d_pk_ao)) * 0.35, PAL["cream_shd"])

    # HoYoverse crisp soft-cotton shirt folds (armpit tension folds + back drape + waist tuck!)
    paint_cel_fold(sub, u, v, (0.290, 0.65), (0.345, 0.57), (0.415, 0.48),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.08, 1.08, 1.06))
    paint_cel_fold(sub, u, v, (0.710, 0.65), (0.655, 0.57), (0.585, 0.48),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.08, 1.08, 1.06))
    paint_cel_fold(sub, u, v, (0.300, 0.46), (0.355, 0.37), (0.425, 0.28),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.24, ink_strength=0.44,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.84, 0.82, 0.78), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.700, 0.46), (0.645, 0.37), (0.575, 0.28),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.24, ink_strength=0.44,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.84, 0.82, 0.78), highlight_tint=(1.06, 1.06, 1.05))

    # Back shoulder-blade & lumbar tuck folds
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.155, 0.52), (0.095, 0.38),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.07, 1.07, 1.05))
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.845, 0.52), (0.905, 0.38),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.07, 1.07, 1.05))

    # Soft gathered waist-tuck overhang creases puffing gently above the trouser waistband (v in [0.06, 0.24])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.065, v_top=0.255, num_pleats=12, phase_offset=0.3,
        shadow_strength=0.40, highlight_strength=0.28, ink_rgb=PAL["cream_ink"],
        shadow_tint=(0.80, 0.78, 0.74), highlight_tint=(1.08, 1.08, 1.06), ink_strength=0.44,
    )
    # Soft tuck contact shadow right along belt tuck line (v < 0.08)
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.11, v)) * 0.45, PAL["cream_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=210.0, weave_freq_v=175.0, fleece_mottle=0.010, seed=11)

    # =========================================================================
    # ZONE B1: 3D Folded Tailored Shirt Collar (v=[0..0.72] outer leaf; v=[0.74..1.00] UNIFORM single-color inner stand!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["collar_mid"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.71, 0.735, v)
    # Luminous top fold highlight + soft underside shadow along outer collar leaf
    blend_rgb(sub, smoothstep(0.32, 0.68, v) * in_outer_col * 0.78, PAL["collar_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.22, v)) * in_outer_col * 0.58, PAL["collar_shd"])
    # Crisp tailored edge topstitching near outer collar leaf edge (v ~ 0.12)
    st_edge = (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.12))) * in_outer_col
    dash_c = (np.sin(u * 64.0 * math.pi * 2.0) > 0.0).astype(np.float32)
    blend_rgb(sub, st_edge * dash_c * 0.52, PAL["cream_ink"])
    # Crisp outer leaf hem ink accent so folded collar points pop cleanly over the cream shirt!
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.034, v)) * in_outer_col * 0.78, PAL["cream_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.008, seed=21)
    # Inner collar stand (v >= 0.74): 100% uniform single-color soft ivory (ZERO stripes, ZERO Z-fighting!)
    in_inner_col = smoothstep(0.725, 0.745, v)
    blend_rgb(sub, in_inner_col, PAL["collar_in"])

    # =========================================================================
    # ZONE B2: Tailored Left-Chest Patch Pocket (chamfered classic dress-shirt pocket)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["cream_lit"]
    sub[..., 3] = 1.0
    apply_oxford_subtle_check(sub, u, v, freq_u=6.0, freq_v=6.0, strength=0.18)
    # Soft pillowy highlight + lower pocket rim shading
    blend_rgb(sub, smoothstep(0.25, 0.85, v) * (1.0 - smoothstep(0.10, 0.45, np.abs(u - 0.50))) * 0.42, PAL["cream_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.25, v)) * 0.40, PAL["cream_shd"])
    # Crisp double-stitched top cuff band of chest pocket (v in [0.76, 0.92])
    blend_rgb(sub, smoothstep(0.76, 0.80, v) * (1.0 - smoothstep(0.92, 0.95, v)) * 0.35, PAL["collar_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, np.abs(v - 0.77))) * 0.62, PAL["cream_ink"])
    # Outer edge stitched border around pocket sides & bottom
    pk_edge = np.minimum(np.minimum(u, 1.0 - u), v)
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.06, pk_edge)) * 0.58, PAL["cream_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.04, 1.0 - v)) * 0.65, PAL["cream_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=60.0, weave_freq_v=55.0, fleece_mottle=0.008, seed=25)

    # =========================================================================
    # ZONE B3: Vertical Front Button Placket (crisp contrast ivory + double topstitch + buttonholes!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PLACKET)
    sub[..., :3] = PAL["collar_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.40, np.abs(u - 0.50))) * 0.55, PAL["collar_hi"])
    # Left & right crisp placket edge shadows + topstitching lines
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.11, np.minimum(u, 1.0 - u))) * 0.72, PAL["cream_ink"])
    for us in (0.19, 0.81):
        d_st = np.abs(u - us)
        dash_p = (np.sin(v * 52.0 * math.pi * 2.0) > 0.0).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.016, 0.034, d_st)) * dash_p * 0.42, PAL["cream_ink"])
    # Neat vertical buttonhole stitch ticks
    for bv in (0.14, 0.30, 0.46, 0.62, 0.78, 0.92):
        d_bh = _sd_segment(u, v, 0.50, bv - 0.022, 0.50, bv + 0.022)
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.035, d_bh)) * 0.60, PAL["cream_ink"])

    # =========================================================================
    # ZONE B4: Warm Horn / Gold Shirt Buttons (glossy cel dome + thread cross!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTON)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    r_btn = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.30, np.sqrt((u - 0.42) ** 2 + (v - 0.60) ** 2))) * 0.78, PAL["btn_hi"])
    blend_rgb(sub, smoothstep(0.32, 0.48, r_btn) * 0.65, PAL["btn_shd"])
    blend_rgb(sub, smoothstep(0.42, 0.50, r_btn) * 0.80, PAL["btn_ink"])
    # Tiny inner button rim + thread holes
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.05, np.abs(r_btn - 0.30))) * 0.55, PAL["btn_shd"])
    d_x1 = _sd_segment(u, v, 0.43, 0.43, 0.57, 0.57)
    d_x2 = _sd_segment(u, v, 0.43, 0.57, 0.57, 0.43)
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.045, np.minimum(d_x1, d_x2))) * 0.65, PAL["collar_hi"])

    # =========================================================================
    # ZONE B5: Bare Anime Neck Skin (median bright cheek sample from template!)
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

    # =========================================================================
    # ZONE B6: Brushed Brass Metallic Belt Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUCKLE)
    sub[..., :3] = PAL["brass_mid"]
    sub[..., 3] = 1.0
    # Crisp metallic cel sheen band diagonal across buckle
    diag = np.abs((u - 0.5) * 0.7 + (v - 0.5) * 0.7)
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.24, diag)) * 0.82, PAL["brass_hi"])
    blend_rgb(sub, smoothstep(0.28, 0.50, diag) * 0.65, PAL["brass_shd"])
    edge_b = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, edge_b)) * 0.55, PAL["btn_ink"])

    # =========================================================================
    # ZONE C: Tailored Cream Oxford Long Sleeves + Double-Walled Buttoned Barrel Cuffs
    # u=0.50 OUTER LATERAL ARM; v=[0.00..0.06] UNIFORM inner cuff wall; v=[0.06..0.19] barrel cuff; v=[0.19..1.00] sleeve
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["cream_mid"]
    sub[..., 3] = 1.0

    # Broad soft cotton form sheen + inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.82, v)
    blend_rgb(sub, outer_hi * 0.62, PAL["cream_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.20, np.abs(u - 0.50))) * smoothstep(0.35, 0.80, v) * 0.30, PAL["cream_hi"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, PAL["cream_shd"])

    # Tonal warm-cream Oxford weave check on sleeve body (v >= 0.19)
    apply_oxford_subtle_check(sub, u, v, freq_u=16.0, freq_v=20.0, strength=0.16)

    # Sleeve placket slit seam on outer-back wrist (u ~ 0.34, v in [0.19, 0.35])
    paint_seam_line(sub, u, v, (0.34, 0.19), (0.34, 0.27), (0.34, 0.35),
                    width=0.0032, ink_rgb=PAL["cream_ink"], ink_strength=0.62)

    # Crisp elbow compression V-creases & forearm tailored drape folds
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.22, 0.55), (0.36, 0.50),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.08, 1.08, 1.06))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.78, 0.55), (0.64, 0.50),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.82, 0.80, 0.76), highlight_tint=(1.08, 1.08, 1.06))
    paint_cel_fold(sub, u, v, (0.22, 0.41), (0.34, 0.34), (0.45, 0.26),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.84, 0.82, 0.78), highlight_tint=(1.06, 1.06, 1.05))
    paint_cel_fold(sub, u, v, (0.78, 0.41), (0.66, 0.34), (0.55, 0.26),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["cream_ink"], shadow_tint=(0.84, 0.82, 0.78), highlight_tint=(1.06, 1.06, 1.05))

    # Gathered shirt pleats tucking neatly into the tailored barrel cuff (v in [0.19, 0.34])!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.192, v_top=0.345, num_pleats=7, phase_offset=0.25,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=PAL["cream_ink"],
        shadow_tint=(0.80, 0.78, 0.74), highlight_tint=(1.08, 1.08, 1.06), ink_strength=0.46,
    )

    # Crisp Tailored Barrel Cuff (v in [0.065, 0.192]) — matching ivory collar brightness!
    in_cuff = smoothstep(0.062, 0.068, v) * (1.0 - smoothstep(0.188, 0.196, v))
    blend_rgb(sub, in_cuff, PAL["collar_mid"])
    blend_rgb(sub, in_cuff * (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.50))) * 0.55, PAL["collar_hi"])
    blend_rgb(sub, in_cuff * inner_arm * 0.45, PAL["collar_shd"])
    # Cuff top seam & bottom edge crisp ink lines + subtle overlap slit
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.192))) * 0.82, PAL["cream_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.068))) * 0.75, PAL["cream_ink"])
    d_cslit = _sd_segment(u, v, 0.34, 0.072, 0.34, 0.188)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, d_cslit)) * in_cuff * 0.75, PAL["cream_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.013, weave_freq_u=140.0, weave_freq_v=115.0, fleece_mottle=0.009, seed=41)

    # Inner turned-in cuff wall (v < 0.062): 100% uniform single-color soft ivory (ZERO stripes!)
    in_cuff_inner = 1.0 - smoothstep(0.058, 0.066, v)
    blend_rgb(sub, in_cuff_inner, PAL["collar_in"])

    # =========================================================================
    # ZONE D1: Tailored Navy Trouser Pelvis / Waistband / Slash Pockets / Fly
    # u=0.50 FRONT CENTER, u=0.25 RIGHT HIP, u=0.75 LEFT HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Broad soft wool-twill form lighting (seamless with ZONE_BOTTOM!)
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.56, PAL["navy_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["navy_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.45, PAL["navy_shd"])

    # Tailored waistband horizontal seam (v ~ 0.78) + belt shadow right beneath it
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, np.abs(v - 0.78))) * 0.75, PAL["navy_ink"])
    blend_rgb(sub, smoothstep(0.66, 0.77, v) * (1.0 - smoothstep(0.77, 0.82, v)) * 0.42, PAL["navy_shd"])

    # Crisp center trouser fly seam + subtle tailored J-stitch curve
    paint_seam_line(sub, u, v, (0.50, 0.78), (0.50, 0.48), (0.50, 0.14),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.80)
    paint_seam_line(sub, u, v, (0.522, 0.76), (0.522, 0.44), (0.500, 0.24),
                    width=0.0022, ink_rgb=PAL["navy_ink"], ink_strength=0.58)

    # Slanted tailored trouser hip slash pockets
    paint_seam_line(sub, u, v, (0.372, 0.76), (0.342, 0.52), (0.320, 0.28),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.628, 0.76), (0.658, 0.52), (0.680, 0.28),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.76)

    # Crisp tailored trouser outer side seams (u=0.25 and u=0.75, continuous 1:1 with leg u=0.50!)
    for u_sd in (0.254, 0.746):
        paint_seam_line(sub, u, v, (u_sd, 0.78), (u_sd, 0.40), (u_sd, 0.02),
                        width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.70)

    # Subtle tailored front trouser waist darts / single pleats flowing straight into leg press crease!
    for u_cr, sgn_c in ((0.38, -1.0), (0.62, 1.0)):
        paint_cel_fold(sub, u, v, (u_cr, 0.76), (u_cr, 0.42), (u_cr, 0.04),
                       shadow_width=0.018, highlight_width=0.016, ink_width=0.0022,
                       shadow_side=sgn_c, shadow_strength=0.38, highlight_strength=0.36, ink_strength=0.45,
                       ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.18, 1.19, 1.22))

    # Soft natural crotch Y-tension folds
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.35, 0.48),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.54,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.18, 1.19, 1.22))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.65, 0.48),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.54,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.18, 1.19, 1.22))

    # Back seat center seam + neat tailored welt pocket slits + under-seat drape creases
    paint_seam_line(sub, u, v, (0.005, 0.78), (0.005, 0.42), (0.005, 0.06),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.72)
    for u_pa, u_pb in ((0.06, 0.16), (0.84, 0.94)):
        paint_seam_line(sub, u, v, (u_pa, 0.56), (0.5 * (u_pa + u_pb), 0.555), (u_pb, 0.56),
                        width=0.0042, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    paint_cel_fold(sub, u, v, (0.02, 0.22), (0.09, 0.32), (0.17, 0.42),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.66, 0.68, 0.76), highlight_tint=(1.18, 1.19, 1.22))
    paint_cel_fold(sub, u, v, (0.98, 0.22), (0.91, 0.32), (0.83, 0.42),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.66, 0.68, 0.76), highlight_tint=(1.18, 1.19, 1.22))

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=170.0, weave_freq_v=80.0, fleece_mottle=0.016, seed=53)

    # =========================================================================
    # ZONE D2: Tailored Navy Trouser Legs (pressed front crease + outer seam + subtle ankle break!)
    # u=0.50 EXACT OUTER SIDE SEAM; u=0.75 FRONT CENTER; u=0.25 BACK CENTER; u=0/1 INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Inner leg AO & crisp tubular trouser sheen
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.80, 0.99, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["navy_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.75))) * smoothstep(0.06, 0.94, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.25))) * smoothstep(0.08, 0.92, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34), PAL["navy_lit"])

    # Tailored vertical front pressed trouser crease (razor-clean highlight crest + soft side shadow at u=0.75!)
    crease_hi = (1.0 - smoothstep(0.006, 0.030, np.abs(u - 0.742))) * smoothstep(0.05, 0.96, v)
    crease_sh = (1.0 - smoothstep(0.006, 0.036, np.abs(u - 0.772))) * smoothstep(0.05, 0.96, v)
    blend_rgb(sub, crease_hi * 0.42, PAL["navy_hi"])
    blend_rgb(sub, crease_sh * 0.32, PAL["navy_shd"])

    # Outer tailored side seam (u=0.50, continuous 1:1 with pelvis u=0.25/0.75!) + subtle dark-navy welt highlight
    paint_seam_line(sub, u, v, (0.50, 0.99), (0.50, 0.50), (0.50, 0.02),
                    width=0.0032, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.018, np.abs(u - 0.484))) * 0.22, PAL["navy_hi"])
    # Inner leg tailored inseam
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["navy_ink"])

    # Natural tailored trouser cel drape folds (upper inner thigh, subtle knee crease, neat ankle break!)
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.85, 0.82), (0.72, 0.76),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.18, 1.19, 1.22))
    # Subtle front knee ease fold
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.80, 0.49), (0.68, 0.47),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.30, ink_strength=0.42,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.79), highlight_tint=(1.16, 1.17, 1.20))
    # Back-of-knee tailored trouser compression creases
    paint_cel_fold(sub, u, v, (0.08, 0.51), (0.25, 0.48), (0.42, 0.50),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.50,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.12, 0.44), (0.26, 0.46), (0.40, 0.44),
                   shadow_width=0.026, highlight_width=0.020, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.24, ink_strength=0.40,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.14, 1.15, 1.18))
    # Neat single ankle break fold right above the shoe vamp (v ~ 0.10..0.15)
    paint_cel_fold(sub, u, v, (0.60, 0.14), (0.76, 0.11), (0.92, 0.14),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.18, 1.19, 1.22))

    # Crisp blind-hem trouser cuff edge & ankle shadow (v < 0.05)
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.045, v)) * 0.55, PAL["navy_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.055))) * 0.65, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.85, PAL["navy_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=165.0, weave_freq_v=185.0, fleece_mottle=0.018, seed=61)

    # Match the cloth colour across welded UV boundaries. The 0.8% padding
    # in _zone_uv moves the hip side seams to 0.254/0.746. The outer half
    # of each leg covers a full half of the pelvis at the same texel scale.
    for zone in (ZONE_PELVIS, ZONE_BOTTOM):
        sub, u, v = zone_slice(zone)
        pelvis = zone == ZONE_PELVIS
        distance = np.abs(np.abs(u - 0.5) - 0.246) if pelvis else np.abs(u - 0.5)
        band = 1.0 - smoothstep(0.025, 0.32 if pelvis else 0.12, v if pelvis else 1.0 - v)
        blend_rgb(sub, band, PAL["navy_mid"])
        blend_rgb(sub, band * smoothstep(0.02, 0.15, distance) * 0.32, PAL["navy_lit"])
        blend_rgb(sub, band * (1.0 - smoothstep(0.002, 0.005, distance)) * 0.68, PAL["navy_ink"])

    # Feather the two different painted highlights into the same cotton at
    # the armhole perimeter. Leave the collar, yoke centre and bust intact.
    sub, u, v = zone_slice(ZONE_TORSO)
    du = np.abs(np.abs(u - 0.5) - 0.246)
    armhole = (1.0 - smoothstep(0.089, 0.145, du)) * smoothstep(0.57, 0.65, v)
    blend_rgb(sub, armhole, PAL["cream_mid"])
    sub, u, v = zone_slice(ZONE_SLEEVE)
    blend_rgb(sub, smoothstep(0.79, 0.98, v), PAL["cream_mid"])

    # =========================================================================
    # ZONE E1: Cognac Leather Belt (rich leather sheen + top/bottom stitch + brass eyelets)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = PAL["leather_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.42, np.abs(v - 0.56))) * 0.62, PAL["leather_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.22, np.abs(v - 0.62))) * 0.35, PAL["leather_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.24, np.minimum(v, 1.0 - v))) * 0.68, PAL["leather_shd"])
    # Fine top & bottom saddle-stitching lines along leather belt
    dash_b = (np.sin(u * 48.0 * math.pi * 2.0) > 0.0).astype(np.float32)
    for vs in (0.22, 0.78):
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.05, np.abs(v - vs))) * dash_b * 0.55, PAL["btn_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.minimum(v, 1.0 - v))) * 0.85, PAL["leather_ink"])

    # =========================================================================
    # ZONE E2: Dress Socks (woman: soft ivory ribbed; man: tailored dark navy ribbed)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["sock_ivory"]
        s_wave = np.cos(u * 24.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.30, PAL["sock_ivory_shd"])
    else:
        sub[..., :3] = PAL["sock_navy"]
        s_wave = np.cos(u * 24.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.35, PAL["sock_navy_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=71)

    # =========================================================================
    # ZONE E3: Tailored Footwear (Woman: Cognac & Cream Penny Loafers; Man: Cognac Cap-Toe Oxfords!)
    # u=0.50 TOE FRONT, u=0.25/0.75 SIDES, u=0/1 HEEL, v=0 SOLE -> v=1 COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["leather_mid"]
    sub[..., 3] = 1.0
    # Smooth leather vamp highlight
    vamp_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.28, 0.72, v)
    blend_rgb(sub, vamp_hi * 0.65, PAL["leather_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.abs(u - 0.50))) * smoothstep(0.32, 0.58, v) * 0.42, PAL["leather_hi"])
    # Dark stacked leather sole + welt stitch line
    blend_rgb(sub, 1.0 - smoothstep(0.23, 0.26, v), PAL["sole_dark"])
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.045, np.abs(v - 0.26))) * 0.85, PAL["sole_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.29))) * 0.85, PAL["leather_ink"])
    # Heel counter depth
    heel_p = (1.0 - smoothstep(0.14, 0.19, np.minimum(u, 1.0 - u))) * smoothstep(0.26, 0.30, v) * (1.0 - smoothstep(0.78, 0.84, v))
    blend_rgb(sub, heel_p * 0.42, PAL["leather_shd"])

    if not is_male:
        # Woman: Classic penny loafer with crisp cream-ivory saddle apron & penny strap + stitched moccasin toe!
        moc_seam = (1.0 - smoothstep(0.14, 0.16, np.abs(u - 0.50))) * (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.46)))
        blend_rgb(sub, moc_seam * 0.80, PAL["leather_ink"])
        # Penny strap across instep (v in [0.58, 0.72]) with crisp cream-ivory accent & brass penny coin glint!
        strap = (1.0 - smoothstep(0.16, 0.19, np.abs(u - 0.50))) * smoothstep(0.57, 0.60, v) * (1.0 - smoothstep(0.72, 0.75, v))
        blend_rgb(sub, strap, PAL["collar_mid"])
        blend_rgb(sub, strap * (1.0 - smoothstep(0.02, 0.05, np.abs(v - 0.66))) * (1.0 - smoothstep(0.03, 0.05, np.abs(u - 0.50))), PAL["brass_hi"])
        # Loafer collar piping
        collar = smoothstep(0.84, 0.88, v)
        blend_rgb(sub, collar, PAL["leather_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.85))) * 0.78, PAL["leather_ink"])
    else:
        # Man: Classic stitched cap-toe Oxford derby shoe with neat laces & dark heel counter!
        cap_line = (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * (1.0 - smoothstep(0.012, 0.024, np.abs(v - 0.44)))
        blend_rgb(sub, cap_line * 0.82, PAL["leather_ink"])
        # Quarter facing panel
        quarter = smoothstep(0.14, 0.18, np.abs(u - 0.50)) * (1.0 - smoothstep(0.36, 0.40, np.abs(u - 0.50))) * smoothstep(0.30, 0.34, v) * (1.0 - smoothstep(0.80, 0.84, v))
        blend_rgb(sub, quarter * 0.22, PAL["leather_shd"])
        # Crisp Oxford lace stay & dark waxed dress laces
        tongue = (1.0 - smoothstep(0.095, 0.115, np.abs(u - 0.50))) * smoothstep(0.52, 0.56, v)
        blend_rgb(sub, tongue * 0.65, PAL["leather_shd"])
        for lv in (0.60, 0.68, 0.76, 0.84):
            dl = _sd_segment(u, v, 0.42, lv, 0.58, lv)
            blend_rgb(sub, (1.0 - smoothstep(0.011, 0.022, dl)) * tongue, PAL["leather_ink"])
        collar = smoothstep(0.86, 0.90, v) * (1.0 - tongue)
        blend_rgb(sub, collar, PAL["leather_shd"])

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


def build_domed_buttons_mesh(
    name: str,
    placements: list[tuple[Vector, Vector, float, float]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    taper_val: float = 0.35,
) -> bpy.types.Object:
    """Build crisp 3D domed circular buttons (each `(center, normal, radius, thickness)`)."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    nu = 12
    for center, nrm, rad, thick in placements:
        n = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
        ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_ax = ref.cross(n).normalized()
        v_ax = n.cross(u_ax).normalized()

        ring_base = []
        ring_rim = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            ca, sa = math.cos(a), math.sin(a)
            radial = u_ax * ca + v_ax * sa
            ring_base.append(bm.verts.new(center + radial * (rad * 0.92) - n * (thick * 0.15)))
            ring_rim.append(bm.verts.new(center + radial * rad + n * (thick * 0.65)))
        v_apex = bm.verts.new(center + n * thick)

        for iu in range(nu):
            niu = (iu + 1) % nu
            a0 = 2.0 * math.pi * iu / float(nu)
            a1 = 2.0 * math.pi * niu / float(nu)
            f_side = bm.faces.new((ring_base[iu], ring_base[niu], ring_rim[niu], ring_rim[iu]))
            for loop, ang in zip(f_side.loops, (a0, a1, a1, a0)):
                loop[uv_layer].uv = zone_uv(0.5 + 0.44 * math.cos(ang), 0.5 + 0.44 * math.sin(ang), zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)
            f_cap = bm.faces.new((ring_rim[iu], ring_rim[niu], v_apex))
            uvs_cap = (
                zone_uv(0.5 + 0.42 * math.cos(a0), 0.5 + 0.42 * math.sin(a0), zone),
                zone_uv(0.5 + 0.42 * math.cos(a1), 0.5 + 0.42 * math.sin(a1), zone),
                zone_uv(0.5, 0.5, zone),
            )
            for loop, uv in zip(f_cap.loops, uvs_cap):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    return obj


def build_rectangular_buckle(
    name: str,
    center: Vector,
    normal: Vector,
    half_w: float,
    half_h: float,
    bar_t: float,
    depth: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp 3D rectangular brushed-brass belt buckle frame + center prong."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    n = normal.normalized()
    u_ax = Vector((1.0, 0.0, 0.0))
    v_ax = n.cross(u_ax).normalized()
    u_ax = v_ax.cross(n).normalized()

    def add_bar(cx: float, cz: float, hx: float, hz: float, d_off: float, d_th: float) -> None:
        corners = []
        for sx in (-1.0, 1.0):
            for sz in (-1.0, 1.0):
                for sn in (d_off, d_off + d_th):
                    p = center + u_ax * (cx + sx * hx) + v_ax * (cz + sz * hz) + n * sn
                    corners.append(bm.verts.new(p))
        # indices: 0:(-,-,0), 1:(-,-,1), 2:(-,+,0), 3:(-,+,1), 4:(+,-,0), 5:(+,-,1), 6:(+,+,0), 7:(+,+,1)
        quads = [
            (1, 5, 7, 3),  # front (+n)
            (0, 2, 6, 4),  # back (-n)
            (0, 1, 3, 2),  # left
            (4, 6, 7, 5),  # right
            (2, 3, 7, 6),  # top
            (0, 4, 5, 1),  # bottom
        ]
        for q in quads:
            f = bm.faces.new([corners[idx] for idx in q])
            for li, loop in enumerate(f.loops):
                lu = 0.15 if li in (0, 3) else 0.85
                lv = 0.15 if li in (0, 1) else 0.85
                loop[uv_layer].uv = zone_uv(lu, lv, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # Top & bottom horizontal bars
    add_bar(0.0, half_h - bar_t * 0.5, half_w, bar_t * 0.5, 0.0, depth)
    add_bar(0.0, -(half_h - bar_t * 0.5), half_w, bar_t * 0.5, 0.0, depth)
    # Left & right vertical bars
    add_bar(-(half_w - bar_t * 0.5), 0.0, bar_t * 0.5, half_h, 0.0, depth)
    add_bar(half_w - bar_t * 0.5, 0.0, bar_t * 0.5, half_h, 0.0, depth)
    # Center buckle prong bar
    add_bar(0.0, 0.0, half_w * 0.48, bar_t * 0.38, depth * 0.35, depth * 0.65)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    return obj


def transfer_weights_from_surface(
    target_obj: bpy.types.Object,
    source_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    """Copy exact interpolated bone weights from `source_obj` via DATA_TRANSFER POLYINTERP_NEAREST."""
    target_obj.vertex_groups.clear()
    for bn in bone_names:
        target_obj.vertex_groups.new(name=bn)
    mod = target_obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = source_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = target_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# -----------------------------------------------------------------------------
# Main Garment Assembly for Cream Shirt & Navy Trousers (Female & Male)
# -----------------------------------------------------------------------------

def build_cream_navy_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "cream-navy"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_cream_navy_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "cream-navy"), None)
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
        t_hd = 0.14 * _sstep(neck_z + 0.008 * s, neck_z + 0.052 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep Head/Ears + Hands/Wrists + 2.8 cm Forearm Tuck; cull covered bones!)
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
        # Keep Head (head + ears) and all 10 articulated fingers/wrists; keep 2.8 cm forearm tuck!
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
    # 2. Anatomical S-Curve Body Profile + Single 36-Seg Smooth Anime Neck (Capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.011 if not is_male else 0.008)
    # High-waisted tailored trouser waistline for woman, classic natural waistline for man
    z_waist_belt = hips_z + (0.044 if not is_male else 0.018) * s
    z_belt_half_h = (0.014 if not is_male else 0.016) * s
    z_shirt_tuck = z_waist_belt - 0.004 * s
    z_neck_rim = neck_z + 0.005 * s
    z_v_apex = z_neck_rim - (0.052 if not is_male else 0.056) * s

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

    wf_shirt = 0.14 if not is_male else 0.22

    def torso_shirt_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = wf_shirt) -> tuple[float, float, float]:
        """Return tailored Oxford shirt `(y_front, y_back, rx)` strictly inside LeftArm.x!"""
        ease_x = (0.0055 if not is_male else 0.0072) * s + extra_pad
        ease_f = (0.0072 if not is_male else 0.0085) * s + extra_pad
        ease_b = (0.0076 if not is_male else 0.0092) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped strictly at 0.88 Head so boy/girl anime_face refit NEVER deletes NeckSkin!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.070 * s, 0.068 * s, -0.066 * s, 0.062 * s, 0.00),
        (neck_z - 0.022 * s, 0.052 * s, -0.046 * s, 0.046 * s, 0.22),
        (neck_z + 0.005 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.44),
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
    # 3. ONE CONTINUOUS WELDED TAILORED BUTTON-DOWN SHIRT + LONG SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    # Strictly monotonic vertical rings 0..16 (ZERO inverted Z rings on either woman or man!)
    # Vertical rings 10..14 (4 vertical steps) x 8 circumferential cols -> 24-vert armhole loop!
    z_tuck_puff = z_waist_belt + z_belt_half_h + 0.014 * s
    z_arm_bot = sh_z - 0.082 * s
    z_mid_span = z_arm_bot - z_tuck_puff

    v_levels = [
        (0.000, z_shirt_tuck - 0.010 * s,               -0.0055 * s, 0.0, 0.0, 0.04),          # 0 tucked inside trouser waistband
        (0.045, z_waist_belt + z_belt_half_h - 0.002 * s, 0.0015 * s, 0.3, 0.2, 0.08),         # 1 tuck crease right at top of belt
        (0.095, z_waist_belt + z_belt_half_h + 0.006 * s, 0.0072 * s, 0.9, 0.6, 0.18),         # 2 subtle waist-tuck blouson overhang!
        (0.155, z_tuck_puff + z_mid_span * 0.06,         0.0060 * s,  0.7, 0.5, wf_shirt),     # 3 soft blouson taper
        (0.235, z_tuck_puff + z_mid_span * 0.19,         0.0028 * s,  0.35, 0.35, wf_shirt),   # 4 waist S-curve
        (0.325, z_tuck_puff + z_mid_span * 0.33,         0.0015 * s,  0.2, 0.25, wf_shirt),    # 5 lower ribcage
        (0.415, z_tuck_puff + z_mid_span * 0.48,         0.0012 * s,  0.1, 0.15, wf_shirt),    # 6 mid ribcage
        (0.500, z_tuck_puff + z_mid_span * 0.63,         0.0012 * s,  0.0, 0.10, wf_shirt),    # 7 bust / lower chest
        (0.575, z_tuck_puff + z_mid_span * 0.77,         0.0010 * s,  0.0, 0.05, wf_shirt * 0.8),  # 8 upper bust
        (0.625, z_tuck_puff + z_mid_span * 0.89,         0.0010 * s,  0.0, 0.05, wf_shirt * 0.6),  # 9 strictly below armhole bottom!
        (0.665, z_arm_bot,                               0.0010 * s,  0.0, 0.05, wf_shirt * 0.5),  # 10 <- armhole bottom (armpit!)
        (0.745, sh_z - 0.040 * s,                        0.0008 * s,  0.0, 0.0,  wf_shirt * 0.3),  # 11
        (0.825, sh_z - 0.004 * s,                        0.0000 * s,  0.0, 0.0,  0.08),        # 12
        (0.895, sh_z + 0.016 * s,                        -0.0010 * s, 0.0, 0.0,  0.03),        # 13
        (0.955, sh_z + 0.032 * s,                        -0.0015 * s, 0.0, 0.0,  0.00),        # 14 <- armhole top
        (0.985, neck_z - 0.014 * s,                      -0.0010 * s, 0.0, 0.0,  0.00),        # 15 collar seam (strictly OUTSIDE inner stand!)
        (1.000, neck_z - 0.020 * s,                      -0.0020 * s, 0.0, 0.0,  0.00),        # 16 hidden return inside outer collar shell
    ]

    # Guarantee collar seam stays strictly outside collar inner wall (`nk_r * 1.44` vs inner wall `nk_r * 1.10`)
    rx_col_seam_min = nk_r * 1.44
    yf_col_seam_min = -(nk_r * 1.38)
    yb_col_seam_min = nk_r * 1.34

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_shirt_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if v_uv >= 0.96:
            rx = max(rx, rx_col_seam_min)
            yf = min(yf, yf_col_seam_min)
            yb = max(yb, yb_col_seam_min)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0022 * s * wave_amt * (0.65 * math.cos(8.0 * az + 0.4) + 0.35 * math.sin(12.0 * az))
                + 0.0014 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.78:
                # Crisp front V-collar drop strictly inside the open top-button collar notch!
                front_v = max(0.0, math.cos(az)) ** 2.30
                back_v = max(0.0, -math.cos(az)) ** 1.40
                drop_f = max(0.036 * s, (z_ring - (z_v_apex - 0.005 * s)))
                drop_b = max(0.010 * s, (z_ring - (neck_z - 0.015 * s)))
                t_top = _sstep(0.78, 0.985, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric TAILORED LONG SHIRT SLEEVES + DOUBLE-WALLED BARREL CUFFS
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

        k_m = 1.08 if is_male else 1.00
        yf_sh_c, yb_sh_c, _ = torso_shirt_bounds(sh_z - 0.024 * s, extra_pad=0.0, waist_fill=0.08)
        y_armhole_c = 0.5 * (yf_sh_c + yb_sh_c)
        dy_sh = y_armhole_c - p_sh.y

        # Concentric tailored Oxford long sleeves:
        # Clean inner cuff return (`v <= 0.06`, OutlineTaper=1.0) -> crisp structured barrel cuff
        # (`r ~ 0.028-0.032 m` snug around bare wrist) -> soft shirt-sleeve puff gather above cuff ->
        # sleek tailored forearm & upper arm -> 3-ring rounded anime deltoid dome aligned cleanly in Y!
        slv_profile = [
            (p_el.lerp(p_wr, 0.920), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),   # inner cuff wall (hidden/single-color)
            (p_el.lerp(p_wr, 0.992), 0.024 * s * k_m, 0.058, 0.0, 0.0, None),   # inner lip turn at wrist opening
            (p_el.lerp(p_wr, 0.992), 0.0285 * s * k_m, 0.072, 0.0, 0.0, None),  # outer barrel cuff bottom edge
            (p_el.lerp(p_wr, 0.900), 0.0298 * s * k_m, 0.130, 0.0, 0.0, None),  # mid barrel cuff
            (p_el.lerp(p_wr, 0.800), 0.0308 * s * k_m, 0.192, 0.0, 0.0, None),  # top seam of barrel cuff
            (p_el.lerp(p_wr, 0.765), 0.0385 * s * k_m, 0.222, 0.5, 0.3, None),  # soft pleated gather into cuff!
            (p_el.lerp(p_wr, 0.680), 0.0415 * s * k_m, 0.285, 0.55, 0.4, None),
            (p_el.lerp(p_wr, 0.520), 0.0405 * s * k_m, 0.385, 0.35, 0.25, None),
            (p_el.lerp(p_wr, 0.300), 0.0398 * s * k_m, 0.490, 0.20, 0.15, None),
            (p_el,                   0.0400 * s * k_m, 0.585, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.720), 0.0410 * s * k_m, 0.675, 0.10, 0.10, None),
            (p_sh.lerp(p_el, 0.480), 0.0425 * s * k_m, 0.750, 0.0, 0.05, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT, aligned to torso armhole Y!
            (p_sh.lerp(p_el, 0.280) + Vector((0.0, dy_sh * 0.35, 0.0)), 0.0445 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, dy_sh * 0.70, -0.034 * s)), 0.0470 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, dy_sh * 0.95, -0.022 * s)), 0.0495 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif v_uv < 0.58:
                # Keep tangent stably along forearm axis (even on rolled inner cuff return!)
                tang = -arm_dir_f_n
            else:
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
            upper_inner_ease = _sstep(0.55, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0016 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0010 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_shirt_whole(co: Vector, region: str) -> dict[str, float]:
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
        # Cuff weighted 65% Forearm / 35% Wrist at bottom rim (snug & twist-free with handbags!)
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    shirt_obj = build_welded_top_with_sleeves(
        f"{out_stem}_ShirtWhole",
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
        weight_fn=w_shirt_whole,
        shoulder_fairing=0.50,
        taper_val=0.0,
    )
    # Disable inverted-hull outlines on hidden neckline return (`v >= 0.96`), tucked waist return (`v <= 0.03`),
    # and inner barrel-cuff wall (`v <= 0.062` in ZONE_SLEEVE) -> zero stray dark artifacts!
    uv0_sw = shirt_obj.data.uv_layers.get("UVMap")
    uv1_sw = shirt_obj.data.uv_layers.get("OutlineTaper")
    if uv0_sw is not None and uv1_sw is not None:
        (_, _), (tv0, tv1) = ZONE_TORSO
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.960)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.032)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_cuff_in_cut = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.064)
        for poly in shirt_obj.data.polygons:
            vs_p = [uv0_sw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= tv0 - 1e-4 and (max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut):
                for li in poly.loop_indices:
                    uv1_sw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_cuff_in_cut:
                for li in poly.loop_indices:
                    uv1_sw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D FOLDED TAILORED SHIRT COLLAR (48 segs, Crisp Pointed Collar Leaves + Single-Color Inner Stand!)
    # -------------------------------------------------------------------------
    # Outer folded leaf lies flat and tailored across the back yoke while sweeping cleanly forward
    # into crisp pointed shirt-collar tips framing an open V-notch above the top placket button;
    # rolls smoothly over the stand crest (>= 7 mm thickness) into a uniform single-color inner stand!
    yf_col_base = abs(body.torso_bounds(z_v_apex)[0]) + 0.007 * s
    yb_col_base = abs(body.torso_bounds(neck_z - 0.014 * s)[1]) + 0.005 * s
    rx_col_leaf = nk_r * (2.10 if not is_male else 2.18)

    # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back, tip_drop, tip_flare)
    col_specs = [
        # Outer collar leaf bottom edge (flat tailored back lie + crisp pointed front collar tips!)
        (0.00, z_v_apex - 0.001 * s, neck_z - 0.022 * s, neck_z - 0.016 * s, rx_col_leaf,           yf_col_base + 0.004 * s, yb_col_base + 0.004 * s, 0.035 * s, 0.010 * s),
        (0.18, z_v_apex + 0.005 * s, neck_z - 0.010 * s, neck_z - 0.006 * s, rx_col_leaf * 0.95,    yf_col_base + 0.006 * s, yb_col_base + 0.005 * s, 0.022 * s, 0.008 * s),
        (0.42, z_v_apex + 0.012 * s, neck_z + 0.008 * s, neck_z + 0.012 * s, nk_r * 1.56,           yf_col_base + 0.003 * s, nk_r * 1.44,           0.007 * s, 0.003 * s),
        (0.62, z_v_apex + 0.018 * s, neck_z + 0.022 * s, neck_z + 0.025 * s, nk_r * 1.32,           nk_r * 1.30,             nk_r * 1.26,           0.000 * s, 0.000 * s),
        # Smooth rolled collar top fold (>= 7 mm wall thickness!)
        (0.72, z_v_apex + 0.019 * s, neck_z + 0.025 * s, neck_z + 0.027 * s, nk_r * 1.21,           nk_r * 1.21,             nk_r * 1.17,           0.000 * s, 0.000 * s),
        # Clean single-color inner collar stand wall descending cleanly onto NeckSkin (`OutlineTaper=1.0`!)
        (0.82, z_v_apex + 0.010 * s, neck_z + 0.013 * s, neck_z + 0.015 * s, nk_r * 1.07,           nk_r * 1.08,             nk_r * 1.02,           0.000 * s, 0.000 * s),
        (1.00, z_v_apex - 0.008 * s, neck_z - 0.016 * s, neck_z - 0.016 * s, nk_r * 0.90,           nk_r * 0.90,             nk_r * 0.86,           0.000 * s, 0.000 * s),
    ]

    n_col_u = 48
    col_rings = []
    col_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b, tip_drop, tip_flare in col_specs:
        is_inner = v_uv >= 0.75
        ring = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            abs_az = abs(az)
            if cf >= 0.0:
                w_v = cf ** 2.15
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
            else:
                w_b = (-cf) ** 1.30
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                ry_cur = ry_b

            # Tailored pointed shirt-collar tips peaking crisply at az ~ +-26 deg, opening clean V at az = 0!
            tip_env = 0.0
            if not is_inner and tip_drop > 1e-6 and cf > 0.15:
                tip_env = math.exp(-((abs_az - 0.45) / 0.24) ** 2) * _sstep(0.05, 0.24, abs_az)
                z_cur -= tip_drop * tip_env
                ry_cur += tip_flare * tip_env * 0.70
                rx_eff = rx_c + tip_flare * tip_env * 0.50
            else:
                rx_eff = rx_c
            ring.append(Vector((math.sin(az) * rx_eff, -math.cos(az) * ry_cur, z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_ShirtCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=col_vs,
    )
    # Set OutlineTaper = 1.0 (uv1.y = 0.0) on ALL inner collar stand faces (`v >= 0.715`) -> zero inner zigzag!
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        vc0, vc1 = ZONE_COLLAR[1]
        v_cut_c = vc0 + (vc1 - vc0) * (0.008 + 0.984 * 0.715)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut_c:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 5. SURFACE-SNAPPED 3D BUTTON PLACKET, CHEST POCKET & DOMED BUTTONS
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_shirt(pt: Vector, offset: float) -> tuple[Vector, Vector]:
        ok, loc, nrm, _fi = shirt_obj.closest_point_on_mesh(pt)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            return loc + n_out * offset, n_out
        return pt, Vector((0.0, -1.0, 0.0))

    # 5a. 3D Front Button Placket strip running cleanly from collar V-apex down into waist tuck!
    z_plk_top = z_v_apex + 0.004 * s
    z_plk_bot = z_waist_belt + z_belt_half_h - 0.001 * s
    plk_hw = (0.0125 if not is_male else 0.0145) * s
    plk_rings = []
    plk_vs = []
    n_plk_v = 14
    for iv in range(n_plk_v):
        fv = iv / float(n_plk_v - 1)
        z_p = z_plk_bot + (z_plk_top - z_plk_bot) * fv
        yf_s, _, _ = torso_shirt_bounds(z_p, extra_pad=0.005 * s)
        ring = []
        # 6-column profiled strip: left tuck -> left edge -> mid-L -> mid-R -> right edge -> right tuck
        u_cols = [
            (-plk_hw * 1.05, 0.0002 * s),
            (-plk_hw,        0.0028 * s),
            (-plk_hw * 0.35, 0.0032 * s),
            (plk_hw * 0.35,  0.0032 * s),
            (plk_hw,         0.0028 * s),
            (plk_hw * 1.05,  0.0002 * s),
        ]
        for x_off, proud in u_cols:
            p_sn, _ = snap_to_shirt(Vector((x_off, yf_s - 0.015 * s, z_p)), offset=proud)
            ring.append(p_sn)
        plk_rings.append(ring)
        plk_vs.append(fv)

    placket_obj = build_loft_mesh(
        f"{out_stem}_ButtonPlacket", plk_rings, ZONE_PLACKET, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=0.45, v_coords=plk_vs,
    )
    transfer_weights_from_surface(placket_obj, shirt_obj, bone_names)

    # 5b. 3D Tailored Left-Chest Patch Pocket (on character's left chest, +X side!)
    z_pk_top = chest_z + (0.114 if not is_male else 0.128) * s
    z_pk_bot = z_pk_top - (0.064 if not is_male else 0.072) * s
    x_pk_c = (0.056 if not is_male else 0.068) * s
    pk_hw = (0.028 if not is_male else 0.032) * s
    pk_rings = []
    pk_vs = []
    pk_v_specs = [
        (0.00, z_pk_bot,                         0.0004 * s, 0.86),  # chamfered bottom return
        (0.10, z_pk_bot + 0.005 * s,             0.0030 * s, 0.95),
        (0.32, z_pk_bot + (z_pk_top - z_pk_bot) * 0.32, 0.0036 * s, 1.00),
        (0.66, z_pk_bot + (z_pk_top - z_pk_bot) * 0.66, 0.0035 * s, 1.00),
        (0.92, z_pk_top - 0.003 * s,             0.0032 * s, 1.00),
        (1.00, z_pk_top,                         0.0005 * s, 1.00),  # neat top return
    ]
    for fv, z_p, proud, w_fac in pk_v_specs:
        yf_s, _, rx_s = torso_shirt_bounds(z_p, extra_pad=0.004 * s)
        ring = []
        for iu in range(10):
            fu = iu / 9.0
            edge_t = _sstep(0.0, 0.14, fu) * _sstep(0.0, 0.14, 1.0 - fu)
            x_cur = x_pk_c + (fu - 0.5) * 2.0 * pk_hw * w_fac
            az_cur = math.asin(_clamp01(x_cur / max(0.05, rx_s)))
            _, y_cur = body.eval_torso_xy(az_cur, yf_s, 0.08 * s, rx_s)
            p_sn, _ = snap_to_shirt(Vector((x_cur, y_cur - 0.015 * s, z_p)), offset=proud * edge_t + 0.0004 * s)
            ring.append(p_sn)
        pk_rings.append(ring)
        pk_vs.append(fv)

    pocket_obj = build_loft_mesh(
        f"{out_stem}_ChestPocket", pk_rings, ZONE_POCKET, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=0.35, v_coords=pk_vs,
    )
    transfer_weights_from_surface(pocket_obj, shirt_obj, bone_names)

    # 5c. 3D Sculpted Horn/Gold Placket Buttons (6 down front) + Barrel Cuff Buttons (1 per cuff!)
    bpy.context.view_layer.update()
    btn_placements: list[tuple[Vector, Vector, float, float]] = []
    btn_r = (0.0044 if not is_male else 0.0048) * s
    for bv in (0.14, 0.30, 0.46, 0.62, 0.78, 0.92):
        z_b = z_plk_bot + (z_plk_top - z_plk_bot) * bv
        yf_s, _, _ = torso_shirt_bounds(z_b, extra_pad=0.005 * s)
        ok, loc, nrm, _ = placket_obj.closest_point_on_mesh(Vector((0.0, yf_s - 0.025 * s, z_b)))
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            btn_placements.append((loc + n_out * (0.0006 * s), n_out, btn_r, 0.0024 * s))

    # Cuff buttons on outer-back of each barrel cuff
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, _du, _lu, df, _lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        pt_cuff = p_el.lerp(p_wr, 0.90) + Vector((sgn * 0.036 * s, 0.012 * s, 0.0))
        ok, loc, nrm, _ = shirt_obj.closest_point_on_mesh(pt_cuff)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((sgn, 0.3, 0.0)).normalized()
            btn_placements.append((loc + n_out * (0.0006 * s), n_out, btn_r * 0.82, 0.0020 * s))

    buttons_obj = build_domed_buttons_mesh(
        f"{out_stem}_ShirtButtons", btn_placements, ZONE_BUTTON, outfit_col, mat, taper_val=0.45,
    )
    transfer_weights_from_surface(buttons_obj, shirt_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED TAILORED NAVY TROUSERS MANIFOLD (Waist -> Pelvis -> Crotch -> Legs!)
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_waist_top = z_waist_belt + z_belt_half_h + 0.004 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.010 if not is_male else 0.011) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    pelv_rings = []
    pelv_vs = [0.00, 0.24, 0.48, 0.72, 0.86, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_belt - z_crotch) * 0.30,
        z_crotch + (z_waist_belt - z_crotch) * 0.60,
        z_waist_belt - z_belt_half_h - 0.004 * s,
        z_waist_belt,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.002 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.008 * s - top_tuck,
            ease_front=0.006 * s - top_tuck,
            ease_back=0.011 * s - top_tuck,
            waist_fill=0.04,
        )
        # Smooth tangential hip curve meeting top leg outer X with zero sharp inward notch!
        if iv <= 2:
            t_up = pelv_vs[iv] / 0.48
            rx_smooth = x_outer_top_leg - (0.004 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Central curved crotch-saddle bridge (`K = 11` interior points -> two exact 24-vert leg loops!)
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

        # Tailored Navy Trouser Leg Profile:
        # Clean straight-tapered silhouette (sleek tailored ankle break for woman, classic tailored
        # straight-taper drape for man), trim front thigh ease (`ef = 5–9 mm`), dense ~1.8 cm
        # upper-hip rings, and `-1.4 cm` ankle tuck cleanly inside shoe/sock collar!
        k_t = 1.00 if not is_male else 1.16
        trouser_levels = [
            # (z, ex, ef, eb, v_uv, d_wave, crease_sharp)
            (p_ft.z - 0.014 * s,        0.003 * s,       0.003 * s,       0.003 * s,       0.000, 0.0,  0.0),  # tucked inside sock/shoe!
            (p_ft.z + 0.016 * s,        0.012 * s * k_t, 0.010 * s * k_t, 0.012 * s * k_t, 0.032, 0.15, 0.4),  # clean tailored trouser hem!
            (p_ft.z + 0.052 * s,        0.015 * s * k_t, 0.012 * s * k_t, 0.015 * s * k_t, 0.075, 0.25, 0.6),  # subtle single ankle break
            (p_ft.z + 0.115 * s,        0.015 * s * k_t, 0.010 * s * k_t, 0.016 * s * k_t, 0.145, 0.20, 0.7),
            (p_ft.z + 0.205 * s,        0.013 * s * k_t, 0.009 * s * k_t, 0.015 * s * k_t, 0.250, 0.15, 0.8),
            (p_kn.lerp(p_ft, 0.36).z,   0.012 * s * k_t, 0.008 * s * k_t, 0.015 * s * k_t, 0.365, 0.15, 0.8),
            (p_kn.z - 0.030 * s,        0.013 * s * k_t, 0.008 * s * k_t, 0.016 * s * k_t, 0.445, 0.22, 0.8),
            (p_kn.z + 0.006 * s,        0.013 * s * k_t, 0.008 * s * k_t, 0.016 * s * k_t, 0.495, 0.20, 0.8),
            (p_kn.z + 0.048 * s,        0.012 * s * k_t, 0.007 * s * k_t, 0.016 * s * k_t, 0.555, 0.15, 0.75),
            (p_th.lerp(p_kn, 0.58).z,   0.011 * s * k_t, 0.0065 * s,      0.016 * s * k_t, 0.665, 0.10, 0.65),
            (p_th.lerp(p_kn, 0.36).z,   0.010 * s * k_t, 0.0058 * s,      0.015 * s * k_t, 0.795, 0.06, 0.50),
            (z_crotch - 0.056 * s,      0.010 * s,       0.0055 * s,      0.014 * s,       0.885, 0.03, 0.35),
            (z_crotch - 0.036 * s,      0.010 * s,       0.0052 * s,      0.013 * s,       0.930, 0.00, 0.20),
            (z_crotch - 0.018 * s,      0.010 * s,       0.0050 * s,      0.012 * s,       0.968, 0.00, 0.10),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave, c_sharp in trouser_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                # Subtle 3D pressed front trouser crease ridge along front center (a = +pi/2 -> sin(a) = 1)!
                front_ridge = max(0.0, math.sin(a)) ** 8.0 * (0.0026 * s * c_sharp)
                w_r = 0.0018 * s * d_wave * (0.60 * math.cos(5.0 * a + v_uv * 8.0) + 0.40 * math.sin(7.0 * a))
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r + front_ridge)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Smooth C1-continuous Hips -> Thigh ramp with shared lat_eff across z_crotch!
        z_hip_hi = z_waist_belt - z_belt_half_h + 0.008 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.055 * s, z_crotch - 0.018 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.008 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_core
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
    # 7. SURFACE-SNAPPED 3D COGNAC LEATHER BELT, 4 BELT LOOPS & BRUSHED-BRASS BUCKLE!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_bottoms(pt: Vector, offset: float) -> tuple[Vector, Vector]:
        ok, loc, nrm, _fi = bottoms_obj.closest_point_on_mesh(pt)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            return loc + n_out * offset, n_out
        return pt, Vector((0.0, -1.0, 0.0))

    # 7a. Contoured 3D Leather Belt Strap (36 segs, beveled top & bottom returns snapped to trousers!)
    n_belt_u = 36
    belt_v_specs = [
        (0.00, z_waist_belt - z_belt_half_h,             0.0003 * s),
        (0.14, z_waist_belt - z_belt_half_h + 0.002 * s, 0.0044 * s),
        (0.50, z_waist_belt,                             0.0048 * s),
        (0.86, z_waist_belt + z_belt_half_h - 0.002 * s, 0.0044 * s),
        (1.00, z_waist_belt + z_belt_half_h,             0.0003 * s),
    ]
    belt_rings = []
    belt_vs = []
    yf_bw, yb_bw, rx_bw = body.torso_draped(z_waist_belt, ease_x=0.012 * s, ease_front=0.010 * s, ease_back=0.014 * s, waist_fill=0.04)
    for fv, z_b, off in belt_v_specs:
        ring = []
        for iu in range(n_belt_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_belt_u)
            x_q, y_q = body.eval_torso_xy(az, yf_bw - 0.015 * s, yb_bw + 0.015 * s, rx_bw + 0.015 * s)
            p_sn, _ = snap_to_bottoms(Vector((x_q, y_q, z_b)), offset=off)
            ring.append(p_sn)
        belt_rings.append(ring)
        belt_vs.append(fv)

    belt_obj = build_loft_mesh(
        f"{out_stem}_WaistBelt", belt_rings, ZONE_BELT, outfit_col, mat,
        bone_names, w_hips_only, closed_u=True, taper_val=0.22, v_coords=belt_vs,
    )
    transfer_weights_from_surface(belt_obj, bottoms_obj, bone_names)

    # 7b. 4 Neat Tailored Trouser Belt Loops straddling the leather belt (front-L/R & back-L/R)
    for loop_tag, az_deg in (("FL", 28.0), ("FR", -28.0), ("BL", 142.0), ("BR", -142.0)):
        az_l = math.radians(az_deg)
        d_az = math.radians(3.4)
        lp_rings = []
        lp_vs = [0.00, 0.18, 0.50, 0.82, 1.00]
        lp_specs = [
            (z_waist_belt - z_belt_half_h - 0.003 * s, 0.0010 * s),
            (z_waist_belt - z_belt_half_h + 0.001 * s, 0.0064 * s),
            (z_waist_belt,                             0.0068 * s),
            (z_waist_belt + z_belt_half_h - 0.001 * s, 0.0064 * s),
            (z_waist_belt + z_belt_half_h + 0.003 * s, 0.0010 * s),
        ]
        for z_l, off in lp_specs:
            ring = []
            for s_u in (-1.0, 0.0, 1.0):
                az_cur = az_l + s_u * d_az
                x_q, y_q = body.eval_torso_xy(az_cur, yf_bw - 0.018 * s, yb_bw + 0.018 * s, rx_bw + 0.018 * s)
                p_sn, _ = snap_to_bottoms(Vector((x_q, y_q, z_l)), offset=off)
                ring.append(p_sn)
            lp_rings.append(ring)
        lp_obj = build_loft_mesh(
            f"{out_stem}_BeltLoop_{loop_tag}", lp_rings, ZONE_PELVIS, outfit_col, mat,
            bone_names, w_hips_only, closed_u=False, taper_val=0.40, v_coords=lp_vs,
        )
        transfer_weights_from_surface(lp_obj, bottoms_obj, bone_names)

    # 7c. 3D Sculpted Brushed-Brass Belt Buckle at front center of WaistBelt!
    bpy.context.view_layer.update()
    ok_bk, loc_bk, nrm_bk, _ = belt_obj.closest_point_on_mesh(Vector((0.0, yf_bw - 0.03 * s, z_waist_belt)))
    bk_center = (loc_bk + Vector((0.0, -0.0005 * s, 0.0))) if ok_bk else Vector((0.0, yf_bw - 0.005 * s, z_waist_belt))
    bk_nrm = nrm_bk.normalized() if (ok_bk and nrm_bk.length_squared > 1e-8) else Vector((0.0, -1.0, 0.0))
    buckle_obj = build_rectangular_buckle(
        f"{out_stem}_BeltBuckle",
        center=bk_center,
        normal=bk_nrm,
        half_w=(0.019 if not is_male else 0.022) * s,
        half_h=z_belt_half_h * 1.18,
        bar_t=0.0042 * s,
        depth=0.0042 * s,
        zone=ZONE_BUCKLE,
        outfit_col=outfit_col,
        mat=mat,
        taper_val=0.30,
    )
    transfer_weights_from_surface(buckle_obj, bottoms_obj, bone_names)

    # -------------------------------------------------------------------------
    # 8. Fine Dress Socks (-1.4 cm tuck inside shoe collar) + Tailored Leather Loafers / Oxfords!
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

        # Ankle dress socks tucked -1.4 cm inside shoe collar (zero ankle gap mid-stride!)
        sock_rings = []
        for iv in range(6):
            f = iv / 5.0
            z_s = (p_ft.z - 0.014 * s) + (0.105 * s) * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - 0.0025 * s, yb_l + 0.0025 * s, rx_l + 0.0025 * s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(-math.pi + 2.0 * math.pi * iu / 18.0) * rx_s,
                        pt.y + yc - math.cos(-math.pi + 2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                for iu in range(18)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.22,
        )

        # Tailored Leather Penny Loafers (Woman) / Cap-Toe Oxfords (Man) — sleek dress-shoe silhouette!
        k_sh = 1.07 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.036 * s * k_sh, 0.132 * s * k_sh, 0.042 * s * k_sh, 0.00),
            (0.008 * s, 0.047 * s * k_sh, 0.150 * s * k_sh, 0.049 * s * k_sh, 0.10),
            (0.022 * s, 0.049 * s * k_sh, 0.154 * s * k_sh, 0.051 * s * k_sh, 0.26),
            (0.038 * s, 0.046 * s * k_sh, 0.136 * s * k_sh, 0.049 * s * k_sh, 0.46),
            (0.055 * s, 0.043 * s * k_sh, 0.098 * s * k_sh, 0.047 * s * k_sh, 0.68),
            (0.072 * s, 0.040 * s * k_sh, 0.066 * s * k_sh, 0.044 * s * k_sh, 0.86),
            (0.084 * s, 0.036 * s * k_sh, 0.048 * s * k_sh, 0.040 * s * k_sh, 1.00),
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
                if v_uv < 0.28 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.010 * s * ((cf - 0.50) / 0.50)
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
    # 9. Built-in Phase 2 Acceptance Audits (Symmetry, Neck Cap, Ribcage, Collar Intrusion)
    # -------------------------------------------------------------------------
    def count_group_verts(obj: bpy.types.Object, gname: str) -> int:
        vg = obj.vertex_groups.get(gname)
        if vg is None:
            return 0
        gi = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == gi and g.weight > 1e-4 for g in v.groups))

    l_arm_cnt = count_group_verts(shirt_obj, "LeftArm")
    r_arm_cnt = count_group_verts(shirt_obj, "RightArm")
    l_fa_cnt = count_group_verts(shirt_obj, "LeftForearm")
    r_fa_cnt = count_group_verts(shirt_obj, "RightForearm")
    if l_arm_cnt == 0 or l_arm_cnt != r_arm_cnt or l_fa_cnt == 0 or l_fa_cnt != r_fa_cnt:
        raise RuntimeError(
            f"{out_stem}: asymmetric shirt sleeve weights "
            f"Arm=({l_arm_cnt},{r_arm_cnt}), Forearm=({l_fa_cnt},{r_fa_cnt})"
        )

    l_th_cnt = count_group_verts(bottoms_obj, "LeftThigh")
    r_th_cnt = count_group_verts(bottoms_obj, "RightThigh")
    l_lg_cnt = count_group_verts(bottoms_obj, "LeftLeg")
    r_lg_cnt = count_group_verts(bottoms_obj, "RightLeg")
    if l_th_cnt == 0 or l_th_cnt != r_th_cnt or l_lg_cnt == 0 or l_lg_cnt != r_lg_cnt:
        raise RuntimeError(
            f"{out_stem}: asymmetric trouser leg weights "
            f"Thigh=({l_th_cnt},{r_th_cnt}), Leg=({l_lg_cnt},{r_lg_cnt})"
        )

    # Assert NeckSkin Head weight <= 0.8801
    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    vg_hd = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if vg_hd and g.group == vg_hd.index),
        default=0.0,
    )
    if max_neck_head_w > 0.885:
        raise RuntimeError(f"{out_stem}: NeckSkin Head weight {max_neck_head_w:.3f} exceeds 0.88 cap!")

    # Assert ribcage lateral half-width strictly narrower than LeftArm.x
    _, _, rx_rib = torso_shirt_bounds(chest_z + 0.04 * s, waist_fill=wf_shirt)
    if rx_rib >= abs(p_sh_l.x):
        raise RuntimeError(f"{out_stem}: ribcage rx={rx_rib:.4f} >= LeftArm.x={abs(p_sh_l.x):.4f}!")

    # Assert 0 ShirtWhole vertices intruding strictly inside the collar's inner neck opening
    collar_intrusion = 0
    for v in shirt_obj.data.vertices:
        if v.co.z > z_v_apex + 0.008 * s:
            r_norm = math.hypot(v.co.x / (nk_r * 1.12), v.co.y / (nk_r * 1.12))
            if r_norm < 1.0:
                collar_intrusion += 1
    if collar_intrusion > 0:
        raise RuntimeError(f"{out_stem}: {collar_intrusion} ShirtWhole vertices intrude inside collar opening!")

    # Assert BaseSkin keeps articulated finger bones intact!
    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    finger_verts = sum(count_group_verts(base_copy, bn) for bn in finger_bones)
    if finger_verts == 0:
        raise RuntimeError(f"{out_stem}: BaseSkin lost articulated finger vertices!")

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
            "sleeveSymmetry": f"LeftArm={l_arm_cnt}==RightArm={r_arm_cnt}, LeftForearm={l_fa_cnt}==RightForearm={r_fa_cnt}",
            "trouserSymmetry": f"LeftThigh={l_th_cnt}==RightThigh={r_th_cnt}, LeftLeg={l_lg_cnt}==RightLeg={r_lg_cnt}",
            "maxNeckHeadWeight": round(max_neck_head_w, 4),
            "ribcageVsLeftArmX": f"{rx_rib:.4f} < {abs(p_sh_l.x):.4f}",
            "collarIntrusion": collar_intrusion,
            "fingerVerts": finger_verts,
        },
    }


def main() -> None:
    results = [
        build_cream_navy_body("woman", "cream-navy"),
        build_cream_navy_body("man", "cream-navy-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "cream-navy", "built": results}))


if __name__ == "__main__":
    main()
