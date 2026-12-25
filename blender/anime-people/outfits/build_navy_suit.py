"""Dedicated Phase 2 High-Craft Authoring Script: Navy Suit (slot: `navy-suit`, unisex 4 bodies).

Upgrades Station Designer's classic Navy Suit (`navy-suit`) to HoYoverse Phase 2 tailoring quality
while faithfully preserving its iconic deep marine-navy wool suiting, crisp white dress shirt +
visible French cuff peek, crimson-ruby silk tie & pocket square, and polished dark espresso Oxfords:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/navy-suit.blend` + `navy-suit_atlas.png`
      * Tailored single-breasted waist-suppressed navy worsted wool blazer (welded manifold torso +
        concentric tailored sleeves with 3-ring rounded anime deltoid shoulders & 3-button cuff vent)
      * 3D double-walled notched blazer lapels & back suit collar (single-color navy lining, OutlineTaper=1.0)
      * Compact crisp white collared dress shirt strictly inside the blazer collar footprint + 3D folded
        pointed collar + crisp white shirt cuff peeks at both wrists
      * 3D surface-snapped slim crimson-ruby silk necktie (Windsor knot + subtle silver tie clip),
        3D crimson breast pocket square, dual surface-snapped horn buttons & tailored hip pocket flaps
      * Continuous welded tailored slim-straight navy wool trousers (trim front thigh ease, C1 Hips->Thigh
        blend, crisp pressed center creases, -1.4 cm ankle tuck inside dark dress Oxfords)

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/navy-suit-man.blend` + `navy-suit-man_atlas.png`
      * Structured classic 2-button navy worsted wool suit jacket (athletic shoulder line, crisp waist
        drape, double-walled notched lapels & back stand collar, 3D crimson pocket square, horn buttons,
        tailored hip pocket flaps, concentric tailored sleeves + crisp white shirt cuff peeks)
      * Compact crisp white collared dress shirt + 3D folded pointed collar + classic crimson silk
        regimental-striped necktie with Windsor knot & silver tie bar
      * Continuous welded tailored navy wool dress trousers (pressed center crease, slanted side pockets,
        subtle trouser break above shoe, dark navy dress sock bridge) + polished dark espresso Oxfords

Run via:
  & "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_navy_suit.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 4-angle Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/navy-suit.blend
  npm run blender:inspect -- blender/anime-people/outfits/navy-suit-man.blend
  npm run blender:export-outfit -- --outfit navy-suit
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
    # Signature rich classic marine-navy worsted wool suiting (lifted matte cel range, never flat!)
    "navy_hi": hex_rgb("#3F5F8E"),
    "navy_lit": hex_rgb("#32507C"),
    "navy_mid": hex_rgb("#243E64"),
    "navy_shd": hex_rgb("#172A47"),
    "navy_lining": hex_rgb("#1B2D4A"),
    "navy_ink": hex_rgb("#0D182B"),
    "navy_stitch": hex_rgb("#486B9C"),

    # Crisp pure-white dress poplin shirt & French cuff peek
    "shirt_lit": hex_rgb("#FAFBFD"),
    "shirt_mid": hex_rgb("#F1F4F8"),
    "shirt_shd": hex_rgb("#D2DAE6"),
    "shirt_ink": hex_rgb("#5A6578"),

    # Iconic crimson-ruby silk tie & matching breast pocket square
    "tie_lit": hex_rgb("#D93342"),
    "tie_mid": hex_rgb("#B21C2A"),
    "tie_shd": hex_rgb("#7A101B"),
    "tie_ink": hex_rgb("#42070E"),
    "tie_stripe": hex_rgb("#E8B6BD"),

    # Tailoring hardware: dark tortoise-horn buttons & brushed silver tie bar
    "btn_hi": hex_rgb("#684B39"),
    "btn_mid": hex_rgb("#3D2A20"),
    "btn_shd": hex_rgb("#211610"),
    "silver_hi": hex_rgb("#EEF2F8"),
    "silver_mid": hex_rgb("#C5CEDB"),
    "silver_shd": hex_rgb("#7B8698"),

    # Dark midnight-navy ribbed dress sock bridge
    "sock_mid": hex_rgb("#1B2840"),
    "sock_shd": hex_rgb("#111A2C"),

    # Polished dark espresso-brown leather cap-toe dress Oxfords (matching navy-suit.png!)
    "shoe_hi": hex_rgb("#5A423C"),
    "shoe_lit": hex_rgb("#47342F"),
    "shoe_mid": hex_rgb("#352623"),
    "shoe_shd": hex_rgb("#221816"),
    "shoe_sole": hex_rgb("#140E0D"),
    "shoe_welt": hex_rgb("#694C42"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Every zone is strictly disjoint with clean buffer padding!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_LAPEL = ((0.00, 0.36), (0.54, 0.64))
ZONE_SHIRT = ((0.36, 0.62), (0.54, 0.64))
ZONE_TIE = ((0.62, 0.78), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.78, 0.88), (0.54, 0.64))
ZONE_HARDWARE = ((0.88, 1.00), (0.54, 0.64))
ZONE_SLEEVE = ((0.00, 1.00), (0.34, 0.54))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.08, 0.25))
ZONE_SOCK = ((0.00, 0.42), (0.00, 0.08))
ZONE_SHOE = ((0.42, 1.00), (0.00, 0.08))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Worsted Wool Micro-Weave Helpers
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


def apply_worsted_wool_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.020,
    freq_u: float = 210.0,
    freq_v: float = 185.0,
    seed: int = 17,
) -> None:
    """Fine soft worsted wool twill micro-weave (strictly using np.maximum(0.0, sin(...)) -> zero NaNs)."""
    apply_soft_fabric_weave(
        buf, u, v, strength=strength * 0.65, weave_freq_u=freq_u, weave_freq_v=freq_v,
        fleece_mottle=0.012, seed=seed,
    )
    twill_a = np.maximum(0.0, np.sin((u * freq_u * 1.10 + v * freq_v * 0.70) * math.pi * 2.0)) ** 1.35
    twill_b = np.maximum(0.0, np.sin((u * freq_u * 0.55 - v * freq_v * 0.90) * math.pi * 2.0)) ** 1.35
    delta = ((twill_a - 0.36) * strength * 0.52 + (twill_b - 0.36) * strength * 0.25)[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# 2048x2048 Soft-Wool Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_navy_suit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse cel-shaded navy worsted wool suit atlas."""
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
    # ZONE A: Tailored Navy Blazer Torso
    # u=0.50 FRONT CENTER, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # 1. Broad tailored worsted-wool form shading (soft chest/shoulder lift + side waist contour depth)
    chest_hi = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.08, 0.30, np.abs(u - 0.50)))
    back_hi = smoothstep(0.38, 0.88, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.65, PAL["navy_lit"])
    # Subtle shoulder-cap wool sheen
    sh_hi = smoothstep(0.76, 0.96, v) * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50)))
    blend_rgb(sub, sh_hi * 0.30, PAL["navy_hi"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.115, side_dist)) * smoothstep(0.06, 0.22, v)
    blend_rgb(sub, side_ao * 0.62, PAL["navy_shd"])

    # Soft lapel cast AO shadow flanking the V-opening on upper front chest
    d_lapel_shd_l = _sd_polygon(u, v, [(0.50, 0.42), (0.61, 0.90), (0.66, 0.86), (0.54, 0.42)])
    d_lapel_shd_r = _sd_polygon(u, v, [(0.50, 0.42), (0.39, 0.90), (0.34, 0.86), (0.46, 0.42)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.020, np.minimum(d_lapel_shd_l, d_lapel_shd_r))) * 0.48, PAL["navy_shd"])

    # 2. Tailored Front Center Button Placket Overlap & Bottom Cutaway Split!
    # Men's left-over-right (`u_edge = 0.494`), women's right-over-left (`u_edge = 0.506`)
    u_placket = 0.494 if is_male else 0.506
    v_btn_top = 0.445 if is_male else 0.470
    # Crisp vertical front placket edge from bottom cutaway up to top button
    paint_seam_line(
        sub, u, v, (u_placket, 0.12), (u_placket, 0.28), (u_placket, v_btn_top),
        width=0.0032, ink_rgb=PAL["navy_ink"], ink_strength=0.88,
    )
    # Subtle soft shadow tucked just beside the overlapping placket edge
    plack_shd_side = -1.0 if is_male else 1.0
    d_ps = (u - u_placket) * plack_shd_side
    plack_ao = smoothstep(0.001, 0.004, d_ps) * (1.0 - smoothstep(0.008, 0.022, d_ps)) * smoothstep(0.11, 0.14, v) * (1.0 - smoothstep(v_btn_top - 0.01, v_btn_top + 0.01, v))
    blend_rgb(sub, plack_ao * 0.45, PAL["navy_shd"])

    # Subtle curved front-bottom blazer cutaway corners (v in [0.00, 0.13])
    d_cut_l = _sd_segment(u, v, u_placket, 0.125, 0.525, 0.012)
    d_cut_r = _sd_segment(u, v, u_placket, 0.125, 0.475, 0.012)
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.minimum(d_cut_l, d_cut_r))) * 0.80, PAL["navy_ink"])
    d_cut_tri = _sd_polygon(u, v, [(u_placket, 0.120), (0.522, 0.00), (0.478, 0.00)])
    blend_rgb(sub, (1.0 - smoothstep(-0.003, 0.003, d_cut_tri)) * 0.72, PAL["navy_shd"])

    # 3. Tailored Princess Seams / Chest Darts + Side Body Seams + Center Back Seam & Vent!
    if not is_male:
        # Woman: sleek curved waist-shaping princess darts on front & back
        for sgn_d in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn_d * 0.115, 0.68), (0.50 + sgn_d * 0.098, 0.42), (0.50 + sgn_d * 0.108, 0.14),
                width=0.0022, ink_rgb=PAL["navy_ink"], ink_strength=0.65,
            )
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn_d * 0.395, 0.66), (0.50 + sgn_d * 0.415, 0.40), (0.50 + sgn_d * 0.402, 0.10),
                width=0.0022, ink_rgb=PAL["navy_ink"], ink_strength=0.58,
            )
    else:
        # Man: crisp structured vertical front chest darts & clean tailored side-panel seams
        for sgn_d in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn_d * 0.112, 0.56), (0.50 + sgn_d * 0.108, 0.38), (0.50 + sgn_d * 0.110, 0.18),
                width=0.0022, ink_rgb=PAL["navy_ink"], ink_strength=0.58,
            )
    # Center back seam + crisp tailored center-back suit vent (u near 0.0 / 1.0)
    paint_seam_line(sub, u, v, (0.004, 0.94), (0.004, 0.50), (0.004, 0.04),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.996, 0.94), (0.996, 0.50), (0.996, 0.04),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    # Tailored vent overlap step at lower back center (`v in [0.02, 0.24]`)
    vent_ao = (1.0 - smoothstep(0.003, 0.024, u)) * smoothstep(0.02, 0.05, v) * (1.0 - smoothstep(0.22, 0.26, v))
    blend_rgb(sub, vent_ao * 0.58, PAL["navy_shd"])

    # 4. Left-Chest Breast Welt Pocket + Crimson Silk Pocket Square Peek (char-Left = viewer-Right!)
    d_ps_paint = _sd_polygon(u, v, [(0.600, 0.680), (0.614, 0.706), (0.630, 0.692), (0.646, 0.708), (0.654, 0.680)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.003, d_ps_paint), PAL["tie_mid"])
    blend_rgb(sub, (1.0 - smoothstep(-0.001, 0.003, d_ps_paint)) * smoothstep(0.685, 0.705, v) * 0.55, PAL["tie_lit"])
    d_welt = _sd_box(u, v, 0.628, 0.675, 0.036, 0.008, r=0.002)
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_welt)) * 0.65, PAL["navy_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.001, 0.004, np.abs(d_welt))) * 0.90, PAL["navy_ink"])
    welt_ao = (1.0 - smoothstep(0.001, 0.010, np.abs(v - 0.662))) * (1.0 - smoothstep(0.032, 0.042, np.abs(u - 0.628)))
    blend_rgb(sub, welt_ao * 0.55, PAL["navy_shd"])

    # Subtle contact AO behind the two 3D tailored hip pocket flaps (aligned 1-to-1 with 3D PocketFlaps!)
    for u_pk in (0.370, 0.630):
        d_pka = _sd_box(u, v, u_pk, 0.215, 0.052, 0.012, r=0.002)
        blend_rgb(sub, (1.0 - smoothstep(-0.003, 0.010, d_pka)) * 0.52, PAL["navy_shd"])

    # 5. Authentic HoYoverse Tailored Suit Cloth Folds (crisp structured wool drape — clean, not sloppy!)
    # Armpit-to-button gentle tension folds framing the buttoned waist cleanly
    paint_cel_fold(sub, u, v, (0.295, 0.64), (0.365, 0.56), (0.455, 0.47),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.705, 0.64), (0.635, 0.56), (0.545, 0.47),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    # Subtle waist-button pull creases radiating outward from top button
    paint_cel_fold(sub, u, v, (0.485, v_btn_top), (0.420, v_btn_top - 0.03), (0.345, v_btn_top - 0.07),
                   shadow_width=0.016, highlight_width=0.012, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.12, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.515, v_btn_top), (0.580, v_btn_top - 0.03), (0.655, v_btn_top - 0.07),
                   shadow_width=0.016, highlight_width=0.012, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.12, 1.13, 1.15))
    # Back shoulder-blade & lumbar tailored suit folds
    paint_cel_fold(sub, u, v, (0.205, 0.66), (0.155, 0.56), (0.095, 0.44),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.54,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.11, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.795, 0.66), (0.845, 0.56), (0.905, 0.44),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.54,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.11, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.04, 0.34), (0.12, 0.28), (0.20, 0.22),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.10, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.96, 0.34), (0.88, 0.28), (0.80, 0.22),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.10, 1.11, 1.14))

    # Crisp bottom blazer hem edge + subtle tailored topstitching
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.88, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - 0.028))) * 0.38, PAL["navy_stitch"])

    apply_worsted_wool_weave(sub, u, v, strength=0.018, freq_u=220.0, freq_v=190.0, seed=11)

    # =========================================================================
    # ZONE B1: 3D Double-Walled Notched Blazer Lapels + Stand Collar + Pocket Flaps
    # v in [0.00, 0.82] = outer navy worsted wool face (with crisp lapel edge pick-stitch & notch!)
    # v in [0.85, 1.00] = clean UNIFORM single-color dark navy interior lining (`OutlineTaper=1.0`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LAPEL)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0
    in_outer_lap = 1.0 - smoothstep(0.81, 0.84, v)

    # Soft sculpted lapel roll highlight along outer lapel face & crisp dark crease along gorge/notch
    lap_hi = smoothstep(0.18, 0.74, v) * (1.0 - smoothstep(0.10, 0.44, np.abs(u - 0.50))) * in_outer_lap
    blend_rgb(sub, lap_hi * 0.68, PAL["navy_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.18, v)) * in_outer_lap * 0.45, PAL["navy_shd"])
    # Subtle lapel-edge hand pick-stitching along outer edge (`v ~ 0.08`) & roll fold crease (`v ~ 0.76`)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.03))) * in_outer_lap * 0.85, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.09))) * in_outer_lap * 0.35, PAL["navy_stitch"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.025, np.abs(v - 0.77))) * in_outer_lap * 0.55, PAL["navy_shd"])

    # Painted notched-lapel gorge seam lines on left & right lapel shoulders (`u ~ 0.26 & 0.74`)
    for u_g in (0.26, 0.74):
        d_gorge = _sd_segment(u, v, u_g - 0.025, 0.05, u_g + 0.018, 0.70)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, d_gorge)) * in_outer_lap * 0.82, PAL["navy_ink"])

    apply_worsted_wool_weave(sub, u, v, strength=0.016, freq_u=95.0, freq_v=70.0, seed=23)
    # Clean uniform single-color inner lining wall (`v >= 0.84`): zero stripes, zero artifacts!
    blend_rgb(sub, smoothstep(0.83, 0.86, v), PAL["navy_lining"])

    # =========================================================================
    # ZONE B2: Crisp Pure-White Dress Shirt + Folded Pointed Collar + French Cuff Peek
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0
    # Bright clean poplin lift across center front + subtle collar crease depth (zero grey stripes!)
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.38, np.abs(u - 0.50))) * smoothstep(0.12, 0.86, v) * 0.65, PAL["shirt_lit"])
    # Subtle shirt front placket vertical topstitch line at u = 0.50
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(u - 0.50))) * (1.0 - smoothstep(0.76, 0.84, v)) * 0.32, PAL["shirt_shd"])
    # Subtle soft shading along collar edge (`v ~ 0.02`) & cuff rim
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.030, v)) * 0.35, PAL["shirt_shd"])

    # =========================================================================
    # ZONE B3: Iconic Crimson-Ruby Silk Necktie & Breast Pocket Square
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TIE)
    sub[..., :3] = PAL["tie_mid"]
    sub[..., 3] = 1.0
    # Crisp luminous silk vertical crown highlight along center of tie + shadowed edges
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * 0.58, PAL["tie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.68, PAL["tie_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, np.minimum(u, 1.0 - u))) * 0.72, PAL["tie_ink"])
    # Subtle classic tailored diagonal regimental silk stripe (man bolder, woman delicate tonal!)
    diag_p = (u * 2.2 + v * 5.2) % 1.0
    stripe_m = (1.0 - smoothstep(0.04, 0.085, np.abs(diag_p - 0.50))) * smoothstep(0.08, 0.88, v)
    blend_rgb(sub, stripe_m * (0.34 if is_male else 0.18), PAL["tie_stripe"])
    stripe_d = (1.0 - smoothstep(0.03, 0.070, np.abs(diag_p - 0.42))) * smoothstep(0.08, 0.88, v)
    blend_rgb(sub, stripe_d * 0.32, PAL["tie_shd"])
    # Subtle silk twill sheen
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=60.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=37)

    # =========================================================================
    # ZONE B4: Anime Neck Skin (Median bright alpha=1.0 cheek sample + soft chin shadow)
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
    # ZONE B5: Hardware Swatches (v < 0.50 = Dark Tortoise-Horn Buttons; v >= 0.50 = Brushed Silver Tie Bar)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HARDWARE)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    # Lower half (v < 0.48): polished tortoise-horn suit button with warm bevel & dark rim
    in_btn = 1.0 - smoothstep(0.46, 0.50, v)
    b_rad = np.sqrt(((u - 0.50) / 0.44) ** 2 + ((v - 0.24) / 0.22) ** 2)
    blend_rgb(sub, in_btn * smoothstep(0.55, 0.95, b_rad) * 0.75, PAL["btn_shd"])
    blend_rgb(sub, in_btn * (1.0 - smoothstep(0.15, 0.65, np.sqrt((u - 0.40) ** 2 + (v - 0.29) ** 2) / 0.32)) * 0.65, PAL["btn_hi"])
    # Upper half (v >= 0.50): sleek brushed silver tie bar / belt buckle
    in_silv = smoothstep(0.49, 0.53, v)
    blend_rgb(sub, in_silv, PAL["silver_mid"])
    blend_rgb(sub, in_silv * (1.0 - smoothstep(0.08, 0.36, np.abs(v - 0.78))) * 0.70, PAL["silver_hi"])
    blend_rgb(sub, in_silv * (1.0 - smoothstep(0.04, 0.14, np.minimum(v - 0.50, 1.0 - v))) * 0.55, PAL["silver_shd"])

    # =========================================================================
    # ZONE C: Tailored Suit Sleeves (u=0.50 OUTER LATERAL ARM, v=0 CUFF -> v=1 SHOULDER)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Broad tailored wool sleeve form highlight along outer arm + cool inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.10, 0.88, v)
    blend_rgb(sub, outer_hi * 0.55, PAL["navy_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.62, PAL["navy_shd"])

    # Crisp tailored two-piece suit sleeve back/outer vent seam + 3 small horn cuff buttons (`u ~ 0.36`, `v ~ 0.08..0.19`)
    paint_seam_line(sub, u, v, (0.35, 0.06), (0.35, 0.50), (0.35, 0.94),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.68)
    for bv in (0.095, 0.135, 0.175):
        d_cb = np.sqrt(((u - 0.382) / 0.015) ** 2 + ((v - bv) / 0.012) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.95, 1.25, d_cb), PAL["navy_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.65, 0.92, d_cb), PAL["btn_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.15, 0.55, d_cb)) * 0.60, PAL["btn_hi"])

    # Tailored suit sleeve elbow compression cel creases (clean structured wool creases!)
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.55), (0.34, 0.50),
                   shadow_width=0.030, highlight_width=0.020, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.55), (0.66, 0.50),
                   shadow_width=0.030, highlight_width=0.020, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    # Subtle lower forearm tailored drape creases
    paint_cel_fold(sub, u, v, (0.18, 0.34), (0.30, 0.28), (0.42, 0.22),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.10, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.82, 0.34), (0.70, 0.28), (0.58, 0.22),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.74, 0.80), highlight_tint=(1.10, 1.11, 1.14))

    # Crisp cuff hem rim + turned-inward clean single-color dark lining lip (`v < 0.048`)
    blend_rgb(sub, 1.0 - smoothstep(0.042, 0.055, v), PAL["navy_lining"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.054))) * 0.90, PAL["navy_ink"])
    apply_worsted_wool_weave(sub, u, v, strength=0.016, freq_u=160.0, freq_v=140.0, seed=47)

    # =========================================================================
    # ZONE D1: Tailored Trouser Pelvis / Hip Zone
    # u=0.50 FRONT CENTER, u=0.25 RIGHT HIP, u=0.75 LEFT HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Broad lifted wool form sheen matching ZONE_BOTTOM seamlessly
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.56, PAL["navy_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["navy_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.44, PAL["navy_shd"])

    # Tailored trouser waistband (`v > 0.78`) + belt line + center J-fly stitch + slanted pockets
    in_wb = smoothstep(0.78, 0.82, v)
    blend_rgb(sub, in_wb * 0.45, PAL["navy_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.80))) * 0.82, PAL["navy_ink"])
    # Subtle dark leather dress belt painted onto upper waistband (`v in [0.82, 0.96]`)
    in_belt = smoothstep(0.82, 0.84, v) * (1.0 - smoothstep(0.95, 0.97, v))
    blend_rgb(sub, in_belt, PAL["shoe_mid"])
    blend_rgb(sub, in_belt * (1.0 - smoothstep(0.015, 0.032, np.abs(u - 0.50))), PAL["silver_mid"])

    paint_seam_line(sub, u, v, (0.50, 0.78), (0.50, 0.46), (0.50, 0.10),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.375, 0.78), (0.360, 0.54), (0.348, 0.28),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.625, 0.78), (0.640, 0.54), (0.652, 0.28),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.70)
    # Crisp crotch Y-tension creases
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.43, 0.32), (0.35, 0.48),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.66, 0.68, 0.76), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.57, 0.32), (0.65, 0.48),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.66, 0.68, 0.76), highlight_tint=(1.16, 1.17, 1.20))
    # Back center seam + under-seat drape creases
    paint_seam_line(sub, u, v, (0.005, 0.80), (0.005, 0.44), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.02, 0.22), (0.09, 0.32), (0.17, 0.42),
                   shadow_width=0.028, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.64,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.64, 0.66, 0.74), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.98, 0.22), (0.91, 0.32), (0.83, 0.42),
                   shadow_width=0.028, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.64,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.64, 0.66, 0.74), highlight_tint=(1.16, 1.17, 1.20))

    apply_worsted_wool_weave(sub, u, v, strength=0.020, freq_u=175.0, freq_v=80.0, seed=53)

    # =========================================================================
    # ZONE D2: Tailored Navy Wool Trouser Legs (Pressed Center Crease + Crisp Drape!)
    # u=0.50 OUTER LATERAL SEAM, u=0.75 FRONT CENTER CREASE, u=0.25 BACK CREASE, u=0/1 INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # Inner leg AO + rounded front/back worsted wool volume sheen
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.64, PAL["navy_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.75))) * smoothstep(0.06, 0.92, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.25))) * smoothstep(0.08, 0.90, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.60, back_sheen * 0.38), PAL["navy_lit"])

    # Signature CRISP PRESSED TAILORED TROUSER CREASE down front (`u=0.75`) and back (`u=0.25`)!
    # Light ridge on one side + razor shadow edge right next to it -> unmistakably ironed dress trousers!
    for u_cr in (0.75, 0.25):
        du_cr = u - u_cr
        cr_hi = smoothstep(-0.022, -0.002, du_cr) * (1.0 - smoothstep(0.001, 0.010, du_cr)) * smoothstep(0.05, 0.88, v)
        cr_sh = smoothstep(0.000, 0.006, du_cr) * (1.0 - smoothstep(0.008, 0.028, du_cr)) * smoothstep(0.05, 0.88, v)
        blend_rgb(sub, cr_hi * (0.48 if u_cr > 0.5 else 0.32), PAL["navy_hi"])
        blend_rgb(sub, cr_sh * (0.45 if u_cr > 0.5 else 0.30), PAL["navy_shd"])

    # Clean outer lateral seam (`u=0.50`) & inner leg inseam (`u=0/1`)
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.007, np.abs(u - 0.50))) * 0.65, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0035, 0.010, np.minimum(u, 1.0 - u))) * 0.72, PAL["navy_ink"])

    # Tailored trouser knee drape folds & subtle clean ankle break over the dress Oxford
    paint_cel_fold(sub, u, v, (0.94, 0.86), (0.83, 0.79), (0.71, 0.73),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.14, 1.15, 1.18))
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.80, 0.49), (0.68, 0.47),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.28, ink_strength=0.46,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.72, 0.80), highlight_tint=(1.14, 1.15, 1.18))
    # Back-of-knee subtle tailored diagonal creases (clean pressed wool, never heavy horizontal bar!)
    paint_cel_fold(sub, u, v, (0.10, 0.51), (0.22, 0.48), (0.34, 0.46),
                   shadow_width=0.022, highlight_width=0.015, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.18, ink_strength=0.34,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.74, 0.76, 0.82), highlight_tint=(1.10, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.40, 0.50), (0.30, 0.48), (0.20, 0.45),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0016,
                   shadow_side=1.0, shadow_strength=0.24, highlight_strength=0.15, ink_strength=0.28,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.76, 0.78, 0.84), highlight_tint=(1.09, 1.10, 1.13))
    # Subtle clean single-break trouser crease right above shoe vamp (`v ~ 0.10`)
    paint_cel_fold(sub, u, v, (0.60, 0.12), (0.75, 0.09), (0.90, 0.12),
                   shadow_width=0.028, highlight_width=0.022, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.14, 1.15, 1.18))

    # Crisp blind-stitched trouser bottom hem
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.014, v)) * 0.88, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(v - 0.032))) * 0.45, PAL["navy_shd"])

    apply_worsted_wool_weave(sub, u, v, strength=0.020, freq_u=165.0, freq_v=190.0, seed=61)

    # =========================================================================
    # ZONE E1: Dark Midnight-Navy Ribbed Dress Socks (hidden ankle bridge)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_rib = np.cos(u * 28.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_rib) * 0.45, PAL["sock_shd"])

    # =========================================================================
    # ZONE E2: Polished Dark Espresso-Brown Cap-Toe Leather Dress Oxfords
    # u=0.50 TOE/VAMP FRONT, u=0.25/0.75 QUARTERS, u=0/1 HEEL, v=0 SOLE -> v=1 COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0

    # Sleek stacked dress outsole & leather welt line (`v < 0.24`)
    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.24, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.24)), PAL["shoe_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.26))) * 0.85, PAL["shoe_sole"])

    # Polished leather specular sheen on cap-toe & heel counter
    toe_hi = (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50))) * smoothstep(0.28, 0.54, v) * (1.0 - smoothstep(0.56, 0.72, v))
    blend_rgb(sub, toe_hi * 0.72, PAL["shoe_lit"])
    toe_glint = (1.0 - smoothstep(0.03, 0.13, np.abs(u - 0.50))) * smoothstep(0.32, 0.44, v) * (1.0 - smoothstep(0.46, 0.54, v))
    blend_rgb(sub, toe_glint * 0.58, PAL["shoe_hi"])

    # Crisp stitched Oxford cap-toe seam (`v ~ 0.48` across front toe)
    cap_seam = (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.48))) * (1.0 - smoothstep(0.18, 0.25, np.abs(u - 0.50)))
    blend_rgb(sub, cap_seam * 0.88, PAL["shoe_sole"])
    # Quarter facing curved seam along sides (`u ~ 0.28 & 0.72`)
    for sgn_q in (-1.0, 1.0):
        d_q = _sd_segment(u, v, 0.50 + sgn_q * 0.13, 0.78, 0.50 + sgn_q * 0.26, 0.28)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, d_q)) * smoothstep(0.25, 0.30, v) * 0.82, PAL["shoe_sole"])

    # Closed-lacing Oxford vamp & crisp bar laces
    vamp = (1.0 - smoothstep(0.08, 0.11, np.abs(u - 0.50))) * smoothstep(0.56, 0.62, v)
    blend_rgb(sub, vamp * 0.65, PAL["shoe_shd"])
    for lv in (0.64, 0.71, 0.78, 0.85):
        dl = _sd_segment(u, v, 0.43, lv, 0.57, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.019, dl)) * vamp, PAL["shoe_sole"])
    # Subtle dark ankle collar rim
    blend_rgb(sub, smoothstep(0.88, 0.94, v) * (1.0 - vamp) * 0.75, PAL["shoe_shd"])

    # Guard against NaN/Inf anywhere in atlas
    if not np.all(np.isfinite(canvas)):
        raise RuntimeError(f"Non-finite pixel values in atlas {out_path}")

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
# Clean 3D Geometry + Surface-Snapped Tailoring + Bone-Weighting Helpers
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


def transfer_weights_from_mesh(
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
    taper_per_ring: list[float] | None = None,
    cap_bottom: bool = False,
    cap_top: bool = False,
    u_range: tuple[float, float] = (0.0, 1.0),
) -> bpy.types.Object:
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(rings_pts)
    nu = len(rings_pts[0])
    verts = [[bm.verts.new(p) for p in ring] for ring in rings_pts]

    if v_coords is None:
        v_coords = [iv / float(max(1, nv - 1)) for iv in range(nv)]

    u_lo, u_hi = u_range
    for iv in range(nv - 1):
        v0 = v_coords[iv]
        v1 = v_coords[iv + 1]
        t0 = taper_per_ring[iv] if taper_per_ring is not None else taper_val
        t1 = taper_per_ring[iv + 1] if taper_per_ring is not None else taper_val
        u_steps = nu if closed_u else (nu - 1)
        for iu in range(u_steps):
            niu = (iu + 1) % nu
            u0 = u_lo + (u_hi - u_lo) * (iu / float(u_steps))
            u1 = u_lo + (u_hi - u_lo) * ((iu + 1) / float(u_steps))
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u0, v1, zone),
            )
            for loop, uv, tp in zip(f.loops, uvs, (t0, t0, t1, t1)):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - tp)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        tp0 = taper_per_ring[0] if taper_per_ring is not None else taper_val
        v_cap0 = v_coords[0]
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5 * (u_lo + u_hi), v_cap0, zone)
                loop[taper_layer].uv = (1.0, 1.0 - tp0)

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        tp1 = taper_per_ring[-1] if taper_per_ring is not None else taper_val
        v_cap1 = v_coords[-1]
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5 * (u_lo + u_hi), v_cap1, zone)
                loop[taper_layer].uv = (1.0, 1.0 - tp1)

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
    taper_val: float = 0.18,
    v_range: tuple[float, float] = (0.0, 1.0),
) -> bpy.types.Object:
    """Build a crisp flat-elliptical 3D silk tie / pocket square / bar along a spine."""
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
            ca, sa = math.cos(a), math.sin(a)
            ring.append(pt + side * (math.copysign(abs(ca) ** 0.78, ca) * hw) + fwd * (sa * ht))
        rings.append(ring)
    v0, v1 = v_range
    v_coords = [v0 + (v1 - v0) * (i / float(max(1, n - 1))) for i in range(n)]
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, v_coords=v_coords, cap_bottom=True, cap_top=True,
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
    taper_val: float = 0.35,
    v_subrange: tuple[float, float] = (0.04, 0.44),
) -> bpy.types.Object:
    """Build a crisp low-profile 3D horn suit button disc aligned to surface normal."""
    n_ax = normal.normalized() if normal.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.90 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(n_ax).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    nu = 12
    rings = []
    specs = [
        (-0.20 * thickness, radius * 0.82),
        (0.25 * thickness, radius * 1.00),
        (0.75 * thickness, radius * 0.96),
        (1.00 * thickness, radius * 0.62),
    ]
    for dz, r in specs:
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            ring.append(center + n_ax * dz + u_ax * (math.cos(a) * r) + v_ax * (math.sin(a) * r))
        rings.append(ring)
    v0, v1 = v_subrange
    v_coords = [v0 + (v1 - v0) * (i / 3.0) for i in range(4)]
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, v_coords=v_coords, cap_bottom=True, cap_top=True,
    )


def _audit_limb_symmetry(obj: bpy.types.Object, pairs: list[tuple[str, str]]) -> dict[str, tuple[int, int]]:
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
# Main Garment Assembly for Navy Suit (Female & Male)
# -----------------------------------------------------------------------------

def build_navy_suit_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "navy-suit"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_navy_suit_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "navy-suit"),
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
    # 1. BaseSkin (Keep Head/Ears + All 10 Articulated Fingers/Hands + 2.8 cm Forearm Tuck)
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
    # 2. Anatomical S-Curve Profile + 36-Seg Smooth NeckSkin (Capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.014 if not is_male else 0.010)
    # Classic tailored blazer hem covering upper hip cleanly (woman sleek waist-tailored;
    # man classic tailored suit jacket length!)
    z_hem = hips_z - (0.070 if not is_male else 0.094) * s
    # Crisp single-breasted 2-button V-opening down to the top waist button!
    z_v_apex = sh_z - (0.146 if not is_male else 0.164) * s
    z_button_top = z_v_apex - 0.016 * s
    z_button_bot = z_button_top - (0.056 if not is_male else 0.064) * s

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

    def torso_jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.12) -> tuple[float, float, float]:
        """Tailored worsted wool blazer envelope strictly narrower than LeftArm.x at ribcage/waist!"""
        ease_x = (0.0085 if not is_male else 0.0095) * s + extra_pad
        ease_f = (0.0100 if not is_male else 0.0110) * s + extra_pad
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
    # 3. Compact Crisp White Collared Dress Shirt (`InnerShirt` + `ShirtCollar`)
    #    Strictly inside the blazer collar & V-opening footprint -> 0 back/armpit poke!
    # -------------------------------------------------------------------------
    n_sh_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    z_stand_top = neck_z + 0.021 * s
    rx_cap_max = (0.064 if not is_male else 0.072) * s
    yb_cap_max = (0.056 if not is_male else 0.062) * s
    shirt_specs = [
        # (v_uv, z, rx_cap, yf_cap, yb_cap, mode, taper)
        (0.00, z_v_apex - 0.026 * s, 0.028 * s, y_chest_v - 0.008 * s, 0.040 * s, 0, 1.0),
        (0.14, z_v_apex - 0.006 * s, 0.038 * s, y_chest_v + 0.003 * s, 0.046 * s, 0, 1.0),
        (0.32, z_v_apex + 0.036 * s, 0.048 * s, abs(body.torso_bounds(z_v_apex + 0.036 * s)[0]) + 0.004 * s, 0.052 * s, 0, 1.0),
        (0.50, z_v_apex + 0.082 * s, 0.056 * s, abs(body.torso_bounds(z_v_apex + 0.082 * s)[0]) + 0.004 * s, 0.056 * s, 0, 1.0),
        (0.66, sh_z - 0.026 * s,     0.062 * s, abs(body.torso_bounds(sh_z - 0.026 * s)[0]) + 0.003 * s, yb_cap_max, 0, 1.0),
        (0.76, neck_z - 0.018 * s,   rx_cap_max, nk_r * 1.48,          yb_cap_max, 0, 1.0),
        (0.86, neck_z + 0.002 * s,   nk_r * 1.18, nk_r * 1.16,         nk_r * 1.10, 1, 0.35),
        (0.94, z_stand_top,          nk_r * 1.15, nk_r * 1.13,         nk_r * 1.07, 1, 0.30),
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
            front_dip = 0.013 * s * (max(0.0, cf) ** 3.2) * _sstep(0.74, 0.96, v_uv)
            ring.append(Vector((x_p, y_p, z - front_dip)))
        shirt_rings.append(ring)
        shirt_vs.append(v_uv)
        shirt_tapers.append(tp)

    inner_shirt_obj = build_loft_mesh(
        f"{out_stem}_InnerShirt", shirt_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, v_coords=shirt_vs, taper_per_ring=shirt_tapers,
    )

    # 3D Folded Pointed Dress-Shirt Collar (`ShirtCollar`) hugging the neck stand cleanly inside lapels
    col_rings = []
    col_vs = [0.00, 0.25, 0.55, 0.80, 1.00]
    col_tapers = [1.0, 0.18, 0.18, 0.18, 1.0]
    n_col_u = 37
    az_list = [0.055 + (2.0 * math.pi - 0.110) * (iu / float(n_col_u - 1)) for iu in range(n_col_u)]
    for v_uv, (dr_out, dz_drop, inner_flag) in zip(
        col_vs,
        [
            (0.000 * s,  0.000 * s, True),
            (0.005 * s, -0.002 * s, False),
            (0.013 * s, -0.015 * s, False),
            (0.019 * s, -0.030 * s, False),
            (0.012 * s, -0.026 * s, True),
        ],
    ):
        ring = []
        for az in az_list:
            az_w = ((az + math.pi) % (2.0 * math.pi)) - math.pi
            cf = math.cos(az_w)
            abs_az = abs(az_w)
            point_peak = math.exp(-((abs_az - math.radians(24.0)) / math.radians(20.0)) ** 2)
            back_scale = 0.34 + 0.66 * _sstep(math.radians(135.0), math.radians(42.0), abs_az)
            drop_scale = back_scale + 0.54 * point_peak
            center_pinch = _sstep(0.055, math.radians(15.0), abs_az)
            cur_drop = dz_drop * drop_scale * (0.28 + 0.72 * center_pinch)
            cur_out = dr_out * (0.68 + 0.48 * point_peak) * (0.45 + 0.55 * center_pinch)

            z_base = z_stand_top - 0.011 * s * (max(0.0, cf) ** 2.6)
            z_cur = z_base + cur_drop

            rx_base = nk_r * 1.18 + cur_out * 0.98
            yf_base = -(nk_r * 1.15 + cur_out * 1.18)
            yb_base = nk_r * 1.08 + cur_out * 0.70
            if cf > 0.25 and v_uv >= 0.45:
                yf_chest = body.torso_bounds(z_cur)[0]
                yf_base = min(yf_base, yf_chest - 0.0075 * s - (0.002 * s if not inner_flag else -0.002 * s))
            x_p, y_p = body.eval_torso_xy(az_w, yf_base, yb_base, rx_base)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)

    build_loft_mesh(
        f"{out_stem}_ShirtCollar", col_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_collar, closed_u=False, v_coords=col_vs, taper_per_ring=col_tapers,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED TAILORED BLAZER + SLEEVES MANIFOLD (24-vert armhole!)
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.008 if is_male else 0.007) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Blazer V-neckline angle: crisp tall narrow V opening down to the top jacket button!
    v_half_ang = math.radians(42.0 if not is_male else 44.0)

    def vneck_z_at_az(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / v_half_ang)
        z_side = sh_z + (0.044 if not is_male else 0.046) * s
        z_back = neck_z + 0.002 * s
        if abs_a <= v_half_ang:
            return z_side * (1.0 - t_v ** 1.06) + z_v_apex * (t_v ** 1.06)
        t_b = _sstep(v_half_ang, math.pi, abs_a)
        return z_side * (1.0 - t_b) + z_back * t_b

    n_u = 48
    # Woman: refined hourglass waist tailoring (waist_fill=0.26); Man: sleek athletic straight-tapered
    # suit jacket (waist_fill=0.54 -> zero hourglass hip pinch!)
    wf_blazer = 0.26 if not is_male else 0.54
    z_arm_bot = sh_z - 0.088 * s
    z_body_span = max(0.12, z_arm_bot - z_hem)

    # 17 rings: rows 10..14 (4 vertical steps) x 8 cols -> exact 24-vert armhole loop!
    v_levels = [
        (0.000, z_hem + 0.006 * s,                  -0.005 * s, 0.0, 0.0, wf_blazer * 0.85), # 0 inward hem return
        (0.015, z_hem,                               0.004 * s, 0.0, 0.0, wf_blazer * 0.85), # 1 crisp blazer bottom hem
        (0.085, z_hem + z_body_span * 0.10,          0.004 * s, 0.1, 0.1, wf_blazer * 0.90), # 2 lower hip drape
        (0.170, z_hem + z_body_span * 0.22,          0.003 * s, 0.1, 0.1, wf_blazer * 0.95), # 3 mid hip
        (0.260, z_hem + z_body_span * 0.35,          0.002 * s, 0.1, 0.1, wf_blazer),        # 4 upper hip
        (0.350, z_hem + z_body_span * 0.48,          0.001 * s, 0.0, 0.1, wf_blazer),        # 5 smooth tailored waist
        (0.440, z_hem + z_body_span * 0.61,          0.001 * s, 0.0, 0.1, wf_blazer),        # 6 button waist level
        (0.520, z_hem + z_body_span * 0.74,          0.002 * s, 0.0, 0.1, wf_blazer * 0.95), # 7 lower ribcage
        (0.580, z_hem + z_body_span * 0.85,          0.002 * s, 0.0, 0.1, wf_blazer * 0.85), # 8 mid chest
        (0.615, z_hem + z_body_span * 0.93,          0.002 * s, 0.0, 0.0, wf_blazer * 0.75), # 9 below armhole
        (0.640, z_arm_bot,                           0.001 * s, 0.0, 0.0, wf_blazer * 0.65), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,                    0.001 * s, 0.0, 0.0, wf_blazer * 0.45), # 11
        (0.820, sh_z - 0.004 * s,                    0.000 * s, 0.0, 0.0, wf_blazer * 0.25), # 12
        (0.895, sh_z + 0.016 * s,                   -0.001 * s, 0.0, 0.0, 0.04),             # 13
        (0.955, sh_z + 0.032 * s,                   -0.002 * s, 0.0, 0.0, 0.02),             # 14 <- armhole top
        (0.985, sh_z + 0.020 * s,                   -0.002 * s, 0.0, 0.0, 0.00),             # 15 tucked strictly under SuitLapels!
        (1.000, sh_z + 0.006 * s,                   -0.004 * s, 0.0, 0.0, 0.00),             # 16 hidden return strictly outside V-window
    ]

    rx_sh_top = max(0.084 * s if not is_male else 0.094 * s, body.torso_bounds(sh_z + 0.016 * s)[2] * 0.88)
    z_v_start = v_levels[5][1]  # strictly below z_v_apex so front rows compress cleanly below V-lapels!
    z_v_top_nom = v_levels[14][1]

    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.010 <= v_uv <= 0.52:
            # Smooth C1 continuous waist-to-hip blazer drape (ZERO sudden hip shelf!)
            hem_w = 1.0 - _sstep(0.02, 0.52, v_uv)
            target_rx = x_outer_top_leg + (0.004 if not is_male else 0.003) * s
            rx = rx * (1.0 - hem_w) + max(rx, target_rx) * hem_w
            yf = min(yf, body.torso_bounds(z_ring)[0] - (0.011 + 0.003 * hem_w) * s)
            yb = max(yb, body.torso_bounds(z_ring)[1] + (0.013 + 0.004 * hem_w) * s)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = 0.0014 * s * wave_amt * math.cos(6.0 * az + 0.3)
            z_cur = z_ring
            if iv > 5:
                # Compress rows 6..14 monotonically below the V-lapel inner edge at every front azimuth
                # while keeping side/armhole rows (`abs(az) > v_half_ang`) completely untouched!
                z_v_cap = vneck_z_at_az(az) - (0.014 if abs(az) < v_half_ang else 0.008) * s
                if z_v_cap < z_v_top_nom and abs(az) < v_half_ang + math.radians(12.0):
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
                yf_c, yb_c, rx_c = torso_jacket_bounds(z_cur, extra_pad=extra_pad, waist_fill=wfill)
                if v_uv >= 0.94:
                    tuck_in = 0.0 if iv <= 14 else (0.004 * s if iv == 15 else 0.008 * s)
                    rx_c = max(rx_c, rx_sh_top if abs(az) > math.radians(38.0) else (0.076 if not is_male else 0.084) * s) - tuck_in
                    yf_c = min(yf_c, body.torso_bounds(z_cur)[0] - 0.009 * s) + tuck_in
                    yb_c = max(yb_c, body.torso_bounds(z_cur)[1] + 0.009 * s) - tuck_in
                x_p, y_p = body.eval_torso_xy(az, yf_c - w_mod, yb_c + w_mod, rx_c + w_mod)
            else:
                x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            # Subtle tailored blazer front hem cutaway notch right at front center (`az ~ 0`, `iv <= 2`)
            if iv <= 2:
                front_cut = (max(0.0, math.cos(az)) ** 10.0) * (0.014 if not is_male else 0.016) * s * (1.0 - iv * 0.38)
                z_cur += front_cut
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-segment Tailored Suit Sleeves + 3-Ring Rounded Anime Deltoid Dome!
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

        k_m = 1.05 if is_male else 0.98
        # Sleek tailored suit sleeve: stops cleanly at 0.925 Forearm->Wrist so the crisp white
        # French dress shirt cuff peeks out ~1.2 cm cleanly right above the wrist!
        slv_profile = [
            (p_el.lerp(p_wr, 0.905), 0.023 * s * k_m, 0.000, 0.0, 0.0, None),  # tucked inner cuff lining lip
            (p_el.lerp(p_wr, 0.930), 0.030 * s * k_m, 0.048, 0.0, 0.0, None),  # crisp tailored jacket cuff edge
            (p_el.lerp(p_wr, 0.870), 0.0315 * s * k_m, 0.115, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.770), 0.0335 * s * k_m, 0.195, 0.1, 0.1, None),
            (p_el.lerp(p_wr, 0.640), 0.0360 * s * k_m, 0.285, 0.15, 0.1, None),
            (p_el.lerp(p_wr, 0.490), 0.0385 * s * k_m, 0.375, 0.15, 0.1, None),
            (p_el.lerp(p_wr, 0.320), 0.0405 * s * k_m, 0.460, 0.1, 0.1, None),
            (p_el.lerp(p_wr, 0.150), 0.0415 * s * k_m, 0.535, 0.1, 0.1, None),
            (p_el,                   0.0420 * s * k_m, 0.595, 0.1, 0.1, None),
            (p_sh.lerp(p_el, 0.720), 0.0430 * s * k_m, 0.675, 0.05, 0.05, None),
            (p_sh.lerp(p_el, 0.480), 0.0445 * s * k_m, 0.750, 0.0, 0.0, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT
            (p_sh.lerp(p_el, 0.280), 0.0455 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.0468 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.0480 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif i == 0:
                tang = -arm_dir_f_n
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(1, i - 1)]).normalized()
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
                ca, sa = math.cos(a), math.sin(a)
                r_mod = (
                    rad
                    + 0.0012 * s * wave * math.cos(5.0 * a + 0.3)
                    + 0.0008 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.95))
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
    # Suppress outlines on hidden top neckline return (`v >= 0.955` in torso), hidden bottom hem return
    # (`v <= 0.012`), and hidden inner sleeve cuff lip (`v <= 0.044` in sleeve)!
    uv0_jw = jacket_obj.data.uv_layers.get("UVMap")
    uv1_jw = jacket_obj.data.uv_layers.get("OutlineTaper")
    if uv0_jw is not None and uv1_jw is not None:
        (_, _), (tv0, tv1) = ZONE_TORSO
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.952)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.012)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_slv_cut = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.044)
        for poly in jacket_obj.data.polygons:
            vs_p = [uv0_jw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= tv0 - 1e-4 and (max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut):
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_slv_cut:
                for li in poly.loop_indices:
                    uv1_jw.data[li].uv = (1.0, 0.0)

    # Crisp White Dress Shirt Cuff Peeks (`ShirtCuff_Left` & `ShirtCuff_Right`) protruding ~1.2 cm from jacket cuffs!
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, _du, _lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        k_m = 1.05 if is_male else 0.98
        tang_f = -df
        out_pref = Vector((sgn, 0.0, 0.18)).normalized()
        out_ax = (out_pref - tang_f * out_pref.dot(tang_f)).normalized()
        fwd_ax = tang_f.cross(out_ax).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax

        cuff_prof = [
            (p_el.lerp(p_wr, 0.992), 0.020 * s * k_m, 0.02, 1.0),  # tucked cleanly against bare wrist
            (p_el.lerp(p_wr, 0.985), 0.0255 * s * k_m, 0.15, 0.20), # crisp white French cuff rim
            (p_el.lerp(p_wr, 0.945), 0.0265 * s * k_m, 0.55, 0.20), # exposed white cuff band
            (p_el.lerp(p_wr, 0.890), 0.0270 * s * k_m, 0.95, 1.0),  # tucked deep inside navy jacket sleeve
        ]
        c_rings = []
        c_vs = []
        c_tapers = []
        for pt_c, rad_c, v_c, tp_c in cuff_prof:
            c_rings.append([
                pt_c + out_ax * (math.cos(-math.pi + 2.0 * math.pi * iu / 18.0) * rad_c)
                + fwd_ax * (math.sin(-math.pi + 2.0 * math.pi * iu / 18.0) * rad_c * 0.94)
                for iu in range(18)
            ])
            c_vs.append(v_c)
            c_tapers.append(tp_c)

        def make_cuff_w(side_name=side, pel=p_el, df_n=df, lf_v=lf):
            def w_cuff(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(df_n) / lf_v
                t_wr = 0.35 * _sstep(0.86, 1.00, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_cuff

        build_loft_mesh(
            f"{out_stem}_ShirtCuff_{side}", c_rings, ZONE_SHIRT, outfit_col, mat,
            bone_names, make_cuff_w(), closed_u=True, v_coords=c_vs, taper_per_ring=c_tapers,
        )

    # -------------------------------------------------------------------------
    # 5. 3D SCULPTED DOUBLE-WALLED NOTCHED BLAZER LAPELS + STAND COLLAR (`SuitLapels`)
    #    Pressed sleekly flush against JacketWhole (`+4.2 mm` crisp cloth thickness, ZERO
    #    protruding side-profile bib, ZERO shoulder-seam gap!) with a crisp 3D lapel notch
    #    and clean single-color dark navy interior lining (`OutlineTaper = 1.0`).
    # -------------------------------------------------------------------------
    n_lp_u = 64  # high resolution so the crisp 3D notched lapel step reads razor-sharp!
    # (v_uv, along_w [0=outer lapel edge, 1=inner V-roll edge], proud_out, taper)
    lapel_profile = [
        (0.00, 0.00,  0.0005 * s, 1.00),  # 0: outer lapel contact edge resting flush on blazer chest/shoulder
        (0.08, 0.08,  0.0040 * s, 0.10),  # 1: crisp sculpted outer lapel bevel edge!
        (0.32, 0.35,  0.0046 * s, 0.10),  # 2: pressed flat outer lapel blade face
        (0.58, 0.66,  0.0044 * s, 0.10),  # 3: mid lapel roll
        (0.76, 0.90,  0.0032 * s, 0.18),  # 4: inner rolled lapel fold crest
        (0.83, 1.00,  0.0005 * s, 0.45),  # 5: inner turn-over lip
        (0.90, 1.00, -0.0035 * s, 1.00),  # 6: clean single-color dark navy inner lining (OutlineTaper=1.0!)
        (1.00, 1.00, -0.0090 * s, 1.00),  # 7: inner lining tucked neatly onto InnerShirt
    ]
    lp_vs = [p[0] for p in lapel_profile]
    lp_tapers = [p[3] for p in lapel_profile]

    # Sit collar outer edge snugly over `v_levels[14]` (`sh_z + 0.032*s`) so ZERO white shirt gap appears!
    z_sh_outer_clear = sh_z + 0.0338 * s
    z_sh_inner_top = max(neck_z + 0.006 * s, sh_z + 0.047 * s)
    base_lapel_w = (0.034 if not is_male else 0.040) * s

    def lapel_width_at_az(az: float) -> float:
        abs_a = abs(az)
        if abs_a > math.radians(66.0):
            return 0.022 * s
        if abs_a > math.radians(48.0):
            t_c = _sstep(math.radians(48.0), math.radians(66.0), abs_a)
            return (0.025 * (1.0 - t_c) + 0.022 * t_c) * s
        notch_dip = math.exp(-((abs_a - math.radians(44.0)) / math.radians(4.0)) ** 2)
        blade_env = math.sin(_clamp01(abs_a / math.radians(46.0)) * math.pi * 0.85) ** 0.72
        w_blade = (0.010 * s) + base_lapel_w * blade_env
        return max(0.010 * s, w_blade * (1.0 - 0.58 * notch_dip))

    def lapel_inner_z(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / v_half_ang)
        if abs_a <= v_half_ang:
            return z_sh_inner_top * (1.0 - t_v ** 1.05) + z_v_apex * (t_v ** 1.05)
        t_b = _sstep(v_half_ang, math.pi, abs_a)
        return z_sh_inner_top * (1.0 - t_b) + (neck_z + 0.011 * s) * t_b

    lp_rings = []
    for p_idx, (v_uv, along_w, proud_out, _tp) in enumerate(lapel_profile):
        ring = []
        for iu in range(n_lp_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_lp_u)
            abs_a = abs(az)
            w_front = 1.0 - _sstep(math.radians(32.0), math.radians(64.0), abs_a)
            w_back = _sstep(math.radians(92.0), math.radians(142.0), abs_a)
            w_sh = max(0.0, 1.0 - w_front - w_back)

            lw = lapel_width_at_az(az)
            z_in_a = lapel_inner_z(az)
            z_out_front = z_in_a - lw * (0.26 + 0.42 * (1.0 - _clamp01(abs_a / v_half_ang)))
            z_out_sh = min(z_in_a - 0.010 * s, z_sh_outer_clear)
            z_out_back = max(neck_z - 0.010 * s, sh_z + 0.030 * s)
            z_out_a = z_out_front * w_front + z_out_sh * w_sh + z_out_back * w_back

            # Tuck the outer hem edge (`p_idx=0`) down 2 mm into the shoulder seam so ZERO gap shows in side view!
            seam_dip = -0.0025 * s * (1.0 - w_front) if p_idx == 0 else 0.0
            proud_z = proud_out * (0.06 * w_front + 0.72 * w_sh + 0.38 * w_back) + seam_dip
            z_cur = z_out_a * (1.0 - along_w) + z_in_a * along_w + proud_z

            yf_jk, yb_jk, rx_jk = torso_jacket_bounds(z_cur, extra_pad=0.0022 * s, waist_fill=wf_blazer)

            t_v_lat = _clamp01(abs_a / v_half_ang)
            rx_in_f = (0.010 * s) + ((0.054 if not is_male else 0.062) * s) * (t_v_lat ** 0.85)
            rx_in = rx_in_f * w_front + (nk_r * 1.28) * (1.0 - w_front)
            rx_out_f = min(rx_jk * 0.94, rx_in_f + lw * 1.12)
            rx_out_s = nk_r * 1.32 + lw * 1.02
            rx_out_b = max(rx_jk * 0.88, nk_r * 1.34 + lw * 0.92)
            rx_out = rx_out_f * w_front + rx_out_s * w_sh + rx_out_b * w_back
            rx_cur = rx_out * (1.0 - along_w) + rx_in * along_w + proud_out * (0.25 * w_front + 0.55 * w_sh + 0.50 * w_back)

            yf_sh = body.torso_bounds(z_cur)[0] - 0.005 * s
            in_hug = _sstep(0.78, 0.98, along_w) * w_front
            yf_cur = (yf_jk * (1.0 - in_hug) + yf_sh * in_hug) - proud_out * (1.05 * w_front + 0.75 * w_sh + 0.18 * w_back)

            yb_in_b = nk_r * 1.24 + 0.011 * s
            yb_out_b = max(yb_jk + 0.005 * s, yb_in_b + lw * 0.94)
            yb_back_s = yb_out_b * (1.0 - along_w) + yb_in_b * along_w
            yb_cur = yb_jk * (1.0 - w_back) + yb_back_s * w_back + proud_out * (0.15 * w_front + 0.72 * w_sh + 1.08 * w_back)

            x_p, y_p = body.eval_torso_xy(az, yf_cur, yb_cur, rx_cur)
            if w_front > 0.15 and abs_a > 0.02:
                sgn_x = 1.0 if az >= 0.0 else -1.0
                rx_proj_ref = max(rx_jk, rx_sh_top)
                x_target = sgn_x * min(rx_proj_ref * 0.88, rx_in_f * along_w + rx_out_f * (1.0 - along_w))
                x_p = x_p * (1.0 - w_front) + x_target * w_front
                az_proj = min(math.radians(64.0), math.asin(_clamp01(abs(x_p) / max(0.05, rx_proj_ref)))) * sgn_x
                _, y_proj = body.eval_torso_xy(az_proj, yf_cur, yb_cur, rx_proj_ref)
                y_p = y_p * (1.0 - w_front) + y_proj * w_front
            ring.append(Vector((x_p, y_p, z_cur)))
        lp_rings.append(ring)

    lapels_obj = build_loft_mesh(
        f"{out_stem}_SuitLapels", lp_rings, ZONE_LAPEL, outfit_col, mat,
        bone_names, w_collar, closed_u=True, v_coords=lp_vs, taper_per_ring=lp_tapers,
    )

    # -------------------------------------------------------------------------
    # 6. 3D SURFACE-SNAPPED SILK NECKTIE, TIE BAR, POCKET SQUARE, BUTTONS & POCKET FLAPS
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_mesh(target_obj: bpy.types.Object, pts: list[Vector], offset: float) -> tuple[list[Vector], list[Vector]]:
        """Project front-facing tailoring details straight onto `target_obj` along +Y so exact (x, z)
        positions are preserved without curving inward toward center front!"""
        snapped: list[Vector] = []
        nrms: list[Vector] = []
        ray_dir = Vector((0.0, 1.0, 0.0))
        for p in pts:
            origin = Vector((p.x, -0.32 * s, p.z))
            hit, loc, nrm, _fi = target_obj.ray_cast(origin, ray_dir, distance=0.45 * s)
            if not hit:
                q = Vector((p.x, p.y - 0.02 * s, p.z))
                hit, loc, nrm, _fi = target_obj.closest_point_on_mesh(q)
            if hit:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > -0.15:
                    n_out = Vector((0.0, -1.0, 0.0))
                snapped.append(loc + n_out * offset)
                nrms.append(n_out)
            else:
                snapped.append(p)
                nrms.append(Vector((0.0, -1.0, 0.0)))
        return snapped, nrms

    # (a) 3D Crimson-Ruby Silk Necktie (Windsor Knot + Tapered Blade tucking cleanly behind V-apex!)
    z_knot_top = neck_z - 0.009 * s
    z_tie_bot = z_v_apex - 0.016 * s
    yf_k = body.torso_bounds(z_knot_top)[0] - 0.006 * s

    knot_pts, _ = snap_to_mesh(inner_shirt_obj, [
        Vector((0.0, yf_k - 0.006 * s, z_knot_top)),
        Vector((0.0, yf_k - 0.009 * s, z_knot_top - 0.011 * s)),
        Vector((0.0, yf_k - 0.006 * s, z_knot_top - 0.022 * s)),
    ], offset=0.0066 * s)
    tie_w_scale = 1.00 if is_male else 0.80  # sleek slim tailored tie on woman, classic tie on man!
    build_ribbon_strip(
        f"{out_stem}_TieKnot", knot_pts,
        [0.0125 * s * tie_w_scale, 0.0115 * s * tie_w_scale, 0.0082 * s * tie_w_scale],
        [0.0044 * s, 0.0060 * s, 0.0044 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )

    blade_zs = [
        z_knot_top - 0.020 * s,
        z_knot_top - 0.055 * s,
        z_knot_top - 0.095 * s,
        z_knot_top - 0.135 * s,
        z_v_apex + 0.016 * s,
        z_tie_bot,
    ]
    blade_raw = [Vector((0.0, body.torso_bounds(zb)[0] - 0.010 * s, zb)) for zb in blade_zs]
    blade_pts, _ = snap_to_mesh(inner_shirt_obj, blade_raw, offset=0.0048 * s)
    blade_pts[-1].y += 0.003 * s  # tuck bottom tip neatly behind the buttoned blazer V-apex
    o_tie = build_ribbon_strip(
        f"{out_stem}_TieBlade", blade_pts,
        [w * s * tie_w_scale for w in (0.0085, 0.0135, 0.0165, 0.0180, 0.0185, 0.0145)],
        [0.0032 * s, 0.0035 * s, 0.0035 * s, 0.0034 * s, 0.0032 * s, 0.0022 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )
    transfer_weights_from_mesh(o_tie, inner_shirt_obj, bone_names)

    # Sleek Brushed Silver Tie Bar clipped across mid-chest of crimson necktie!
    bar_c = blade_pts[2] + Vector((0.0, -0.0040 * s, 0.0))
    bar_hw = 0.016 * s * tie_w_scale
    o_bar = build_ribbon_strip(
        f"{out_stem}_TieBar",
        [bar_c + Vector((-bar_hw, 0.0, 0.0)), bar_c, bar_c + Vector((bar_hw, 0.0, 0.0))],
        [0.0024 * s] * 3, [0.0022 * s] * 3,
        ZONE_HARDWARE, outfit_col, mat, bone_names, w_chest_only,
        taper_val=0.25, v_range=(0.56, 0.94),
    )
    transfer_weights_from_mesh(o_bar, inner_shirt_obj, bone_names)

    # (b) 3D Crimson Silk Pocket Square peeking neatly from Left-Chest Breast Welt Pocket (`+X`, char-Left!)
    #     Ray-projected cleanly OUTSIDE the left lapel blade right above the breast welt pocket!
    z_ps = sh_z - (0.056 if not is_male else 0.064) * s
    x_ps = (0.072 if not is_male else 0.088) * s
    ps_raw = [
        Vector((x_ps - 0.015 * s, -0.14 * s, z_ps + 0.000 * s)),
        Vector((x_ps - 0.005 * s, -0.14 * s, z_ps + 0.004 * s)),
        Vector((x_ps + 0.005 * s, -0.14 * s, z_ps + 0.005 * s)),
        Vector((x_ps + 0.015 * s, -0.14 * s, z_ps + 0.001 * s)),
    ]
    ps_pts, ps_nrms = snap_to_mesh(jacket_obj, ps_raw, offset=0.0055 * s)
    o_ps = build_ribbon_strip(
        f"{out_stem}_PocketSquare", ps_pts,
        [0.0052 * s, 0.0076 * s, 0.0078 * s, 0.0052 * s],
        [0.0026 * s, 0.0036 * s, 0.0036 * s, 0.0026 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only,
        out_hint=ps_nrms[1], taper_val=0.14,
    )
    transfer_weights_from_mesh(o_ps, jacket_obj, bone_names)

    # (c) 2 Surface-Snapped 3D Dark Tortoise-Horn Suit Buttons centered on the front placket!
    for idx_b, z_b in enumerate((z_button_top, z_button_bot)):
        b_pts, b_nrms = snap_to_mesh(jacket_obj, [Vector((0.0, -0.14 * s, z_b))], offset=0.0024 * s)
        o_btn = build_button_disc(
            f"{out_stem}_Button_{idx_b + 1}", b_pts[0], b_nrms[0],
            radius=(0.0086 if is_male else 0.0080) * s, thickness=0.0036 * s,
            zone=ZONE_HARDWARE, outfit_col=outfit_col, mat=mat,
            bone_names=bone_names, weight_fn=w_torso, taper_val=0.18, v_subrange=(0.06, 0.42),
        )
        transfer_weights_from_mesh(o_btn, jacket_obj, bone_names)

    # (d) Dual Surface-Snapped 3D Tailored Hip Pocket Flaps (Left & Right lower blazer front, exact X!)
    z_flap = z_hem + (0.066 if not is_male else 0.080) * s
    for sgn_f, tag_f in ((1.0, "L"), (-1.0, "R")):
        x_fc = sgn_f * (0.066 if not is_male else 0.082) * s
        fl_raw = [
            Vector((x_fc - sgn_f * 0.025 * s, -0.14 * s, z_flap + 0.001 * s)),
            Vector((x_fc - sgn_f * 0.008 * s, -0.14 * s, z_flap)),
            Vector((x_fc + sgn_f * 0.008 * s, -0.14 * s, z_flap)),
            Vector((x_fc + sgn_f * 0.025 * s, -0.14 * s, z_flap + 0.001 * s)),
        ]
        fl_pts, fl_nrms = snap_to_mesh(jacket_obj, fl_raw, offset=0.0034 * s)
        o_fl = build_ribbon_strip(
            f"{out_stem}_PocketFlap_{tag_f}", fl_pts,
            [0.0082 * s, 0.0102 * s, 0.0102 * s, 0.0082 * s],
            [0.0018 * s, 0.0026 * s, 0.0026 * s, 0.0018 * s],
            ZONE_LAPEL, outfit_col, mat, bone_names, w_torso,
            out_hint=fl_nrms[1], taper_val=0.18, v_range=(0.15, 0.65),
        )
        transfer_weights_from_mesh(o_fl, jacket_obj, bone_names)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED TAILORED NAVY WOOL TROUSERS MANIFOLD
    #    (`n_pw=24, M=12, K=11`, trim front ease, dense hip rings, C1 Hips->Thigh blend!)
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.026 * s
    n_pw = 24
    pelv_vs = [0.00, 0.24, 0.50, 0.76, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_top - z_crotch) * 0.26,
        z_crotch + (z_waist_top - z_crotch) * 0.52,
        z_crotch + (z_waist_top - z_crotch) * 0.78,
        z_waist_top,
    ]
    pelv_rings = []
    for iv, z in enumerate(pelv_zs):
        # Tuck upper trouser waistband cleanly inward beneath the tailored blazer skirt!
        top_tuck = 0.006 * s if iv >= 3 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.007 * s - top_tuck,
            ease_front=0.0045 * s - top_tuck,
            ease_back=0.011 * s - top_tuck,
            waist_fill=0.02,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.76
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth - (0.004 * s if iv >= 3 else 0.0))
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            xp, yp = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((xp, yp, z)))
        pelv_rings.append(ring)

    p_cf = pelv_rings[0][n_pw // 2]
    p_cb = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        tc = k / 12.0
        ptc = p_cf.lerp(p_cb, tc)
        ptc.x = 0.0
        ptc.z -= 0.014 * s * math.sin(tc * math.pi)
        crotch_bridge_pts.append(ptc)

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

        # Tailored dress trousers: trim front thigh ease (`ef = 0.005-0.009*s`), crisp slim-straight
        # drape down calf (`woman` sleeker tailored cigarette-straight; `man` classic tailored straight),
        # gentle single break over Oxford, tucked `-1.4 cm` inside Oxford collar at `100% Foot`!
        k_leg = 1.00 if is_male else 0.86
        trouser_levels = [
            (p_ft.z - 0.014 * s, 0.004 * s,        0.004 * s,        0.004 * s,        0.000, 0.0,  0.0),
            (p_ft.z + 0.012 * s, 0.012 * s * k_leg, 0.011 * s * k_leg, 0.012 * s * k_leg, 0.024, 0.0,  0.0),
            (p_ft.z + 0.042 * s, 0.016 * s * k_leg, 0.013 * s * k_leg, 0.016 * s * k_leg, 0.062, 0.15, 0.10),
            (p_ft.z + 0.084 * s, 0.017 * s * k_leg, 0.013 * s * k_leg, 0.017 * s * k_leg, 0.115, 0.25, 0.15),
            (p_ft.z + 0.145 * s, 0.016 * s * k_leg, 0.011 * s * k_leg, 0.017 * s * k_leg, 0.190, 0.18, 0.10),
            (p_kn.lerp(p_ft, 0.52).z, 0.015 * s * k_leg, 0.010 * s * k_leg, 0.016 * s * k_leg, 0.285, 0.15, 0.05),
            (p_kn.lerp(p_ft, 0.26).z, 0.014 * s * k_leg, 0.009 * s * k_leg, 0.015 * s * k_leg, 0.380, 0.15, 0.05),
            (p_kn.z - 0.028 * s, 0.013 * s * k_leg, 0.0085 * s * k_leg, 0.015 * s * k_leg, 0.445, 0.18, 0.05),
            (p_kn.z + 0.012 * s, 0.013 * s * k_leg, 0.0085 * s * k_leg, 0.016 * s * k_leg, 0.495, 0.18, 0.05),
            (p_kn.z + 0.054 * s, 0.012 * s * k_leg, 0.0075 * s * k_leg, 0.015 * s * k_leg, 0.555, 0.14, 0.0),
            (p_th.lerp(p_kn, 0.58).z, 0.010 * s * k_leg, 0.0062 * s, 0.014 * s, 0.670, 0.10, 0.0),
            (p_th.lerp(p_kn, 0.36).z, 0.008 * s, 0.0055 * s, 0.013 * s, 0.805, 0.06, 0.0),
            (z_crotch - 0.056 * s,    0.007 * s, 0.0052 * s, 0.012 * s, 0.885, 0.03, 0.0),
            (z_crotch - 0.036 * s,    0.007 * s, 0.0050 * s, 0.012 * s, 0.930, 0.01, 0.0),
            (z_crotch - 0.018 * s,    0.007 * s, 0.0050 * s, 0.012 * s, 0.968, 0.00, 0.0),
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
                w_r = 0.0018 * s * d_wave * (
                    0.65 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.35 * math.sin(7.0 * a)
                )
                dz = 0.0020 * s * z_wave * math.sin(4.0 * a + 0.5)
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
        weight_fn=w_trousers,
        taper_val=0.0,
    )

    # -------------------------------------------------------------------------
    # 8. Dark Navy Dress Sock Bridge (-1.4 cm tuck at 100% Foot) & Polished Dress Oxfords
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

        sock_rings = []
        for iv in range(6):
            f = iv / 5.0
            z_s = (p_ft.z - 0.014 * s) + (0.092 * s) * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            pad_s = 0.0022 * s
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((
                    pt.x + math.sin(2.0 * math.pi * iu / 16.0) * rx_s,
                    pt.y + yc - math.cos(2.0 * math.pi * iu / 16.0) * ry_h,
                    z_s,
                ))
                for iu in range(16)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.90,
        )

        # Sleek Sculpted Dark Espresso Cap-Toe Leather Dress Oxford
        k_sh = 1.06 if is_male else 0.97
        oxford_levels = [
            (0.000 * s, 0.037 * s * k_sh, 0.132 * s * k_sh, 0.044 * s * k_sh, 0.00),
            (0.010 * s, 0.047 * s * k_sh, 0.150 * s * k_sh, 0.050 * s * k_sh, 0.11),
            (0.022 * s, 0.048 * s * k_sh, 0.152 * s * k_sh, 0.051 * s * k_sh, 0.24),
            (0.036 * s, 0.046 * s * k_sh, 0.136 * s * k_sh, 0.049 * s * k_sh, 0.44),
            (0.053 * s, 0.043 * s * k_sh, 0.102 * s * k_sh, 0.047 * s * k_sh, 0.66),
            (0.070 * s, 0.040 * s * k_sh, 0.068 * s * k_sh, 0.045 * s * k_sh, 0.85),
            (0.080 * s, 0.037 * s * k_sh, 0.050 * s * k_sh, 0.041 * s * k_sh, 1.00),
        ]
        shoe_rings = []
        shoe_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in oxford_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                rx_cur = rx * (0.88 if cf > 0.50 else 1.0)  # sleek tailored almond dress toe!
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.78 and cf > 0.45:
                    z_cur += 0.012 * s * ((cf - 0.45) / 0.55)
                if v_uv > 0.78 and abs(cf) < 0.45:
                    z_cur -= 0.005 * s * (1.0 - abs(cf) / 0.45)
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
        jacket_obj,
        [("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")],
    )
    sym_bot = _audit_limb_symmetry(
        bottoms_obj,
        [("LeftThigh", "RightThigh"), ("LeftLeg", "RightLeg"), ("LeftFoot", "RightFoot")],
    )

    # Audit 0 JacketWhole intrusion inside front V-neck window
    vneck_intrusions = 0
    for v in jacket_obj.data.vertices:
        if v.co.y < -0.02 * s and abs(v.co.x) < 0.048 * s and v.co.z > z_v_apex + 0.006 * s:
            az_v = math.atan2(v.co.x, -v.co.y)
            if abs(az_v) < math.radians(34.0):
                z_lim = vneck_z_at_az(az_v) - 0.004 * s
                if v.co.z > z_lim:
                    vneck_intrusions += 1

    # Audit 0 InnerShirt poke-through on shoulders / back / sides
    shirt_back_pokes = 0
    for v in inner_shirt_obj.data.vertices:
        if v.co.z < neck_z - 0.015 * s:
            if abs(v.co.x) > (0.070 if not is_male else 0.078) * s or v.co.y > (0.062 if not is_male else 0.068) * s:
                shirt_back_pokes += 1

    # Audit 0 JacketWhole occlusion over SuitLapels outer blade rings (p_idx = 1..3)
    lapels_clipped = 0
    clip_samples = []
    bpy.context.view_layer.update()
    for p_idx in range(1, 4):
        for iu in range(n_lp_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_lp_u)
            abs_a = abs(az)
            w_f = 1.0 - _sstep(math.radians(32.0), math.radians(64.0), abs_a)
            w_b = _sstep(math.radians(92.0), math.radians(142.0), abs_a)
            w_s = max(0.0, 1.0 - w_f - w_b)
            out_dir = Vector((math.sin(az) * (0.35 + 0.50 * w_s), -math.cos(az), 0.15 * w_f + 0.85 * w_s + 0.25 * w_b)).normalized()
            v_co = lapels_obj.data.vertices[p_idx * n_lp_u + iu].co
            hit, _loc_h, _nrm_h, _fi = jacket_obj.ray_cast(v_co + out_dir * (0.0005 * s), out_dir, distance=0.04 * s)
            if hit:
                lapels_clipped += 1
                if len(clip_samples) < 8:
                    clip_samples.append((p_idx, round(math.degrees(az), 1), round(v_co.z, 4), round(_loc_h.z, 4)))

    if vneck_intrusions > 0 or shirt_back_pokes > 0 or lapels_clipped > 0:
        raise RuntimeError(
            f"{out_stem}: collar/lapel audit failed! vneck_intrusions={vneck_intrusions}, "
            f"shirt_back_pokes={shirt_back_pokes}, lapels_clipped={lapels_clipped}, samples={clip_samples}"
        )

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
            "lapels_clipped": lapels_clipped,
            "shirt_back_pokes": shirt_back_pokes,
        },
    }


def main() -> None:
    results = [
        build_navy_suit_body("woman", "navy-suit"),
        build_navy_suit_body("man", "navy-suit-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "navy-suit", "built": results}))


if __name__ == "__main__":
    main()
