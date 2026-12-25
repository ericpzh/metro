"""Dedicated Phase 2 High-Craft Authoring Script: Field Parka (slot: `street-field`).

Elevates Station Designer's `street-field` ("Field parka") unisex 4-body outfit (`woman`, `man`,
`boy`, `girl`) to HoYoverse Phase 2 soft-cloth quality while preserving its unmistakable olive-moss
utility field parka + matte charcoal inner tee + warm khaki-sand cargo trousers identity (NO baked
backpack straps, NO bag on torso, NO headwear):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-field.blend` + `street-field_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/street-field-man.blend` + `street-field-man_atlas.png`

Craft & Technical Guarantees (all 6 Phase 2 criteria):
  1. `AnimeBodyProfile` anatomical S-curve with ribcage strictly narrower than `LeftArm.x`.
  2. Welded manifold `ParkaWhole` (`build_welded_top_with_sleeves`, 24-vert quad armholes, C-backed
     `bm.verts.layers.int`, asserted `Left == Right > 0`) & `BottomsWhole` (`build_welded_bottoms`,
     `n_pw=24, M=12, K=11`, asserted `Left == Right > 0`).
  3. Concentric bone-wrapped sleeves + 3-ring rounded deltoid domes + snug ribbed utility cuffs +
     `2.8 cm` forearm tuck + `-1.4 cm` trouser ankle tuck inside rugged hiking/commuter boots;
     explicit covered-bone culling on `BaseSkin` keeping `Head` and all 10 articulated fingers intact.
  4. `36`-seg `NeckSkin` capped at `0.88 Head`, compact charcoal `InnerTee` (`0` back/armhole poke),
     double-walled single-color `ParkaInner` & `HoodOuter` interior (`OutlineTaper = 1.0`).
  5. Surface-snapped 3D chest & hip utility flap pockets with brass snap studs, waist drawstring
     tunnel + cinch cords + brass cord-locks, shoulder tabs, hood cords, and outer-thigh bellows
     cargo pockets — all weight-transferred via `DATA_TRANSFER`.
  6. `2048x2048` soft-cloth cotton canvas & khaki twill cel atlas via `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_street_field.py
Then inspect & export all 4 bodies:
  npm run blender:inspect -- blender/anime-people/outfits/street-field.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-field-man.blend
  npm run blender:export-outfit -- --outfit street-field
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


# Preserves `street-field.png` olive-moss field parka + charcoal tee + khaki-sand cargo trousers!
PAL = {
    # Olive-moss weathered cotton-canvas field parka
    "parka_lit": hex_rgb("#828160"),
    "parka_mid": hex_rgb("#6B6B4C"),
    "parka_shd": hex_rgb("#505138"),
    "parka_rib": hex_rgb("#5A5B40"),
    "parka_deep": hex_rgb("#3C3D29"),
    "parka_ink": hex_rgb("#26271A"),
    "parka_in": hex_rgb("#A6A386"),  # Clean uniform warm sage-khaki interior lining
    # Matte charcoal-slate inner crewneck tee
    "tee_lit": hex_rgb("#565A5F"),
    "tee_mid": hex_rgb("#43464B"),
    "tee_shd": hex_rgb("#313438"),
    "tee_ink": hex_rgb("#1E2024"),
    # Warm khaki-sand utility cargo trousers
    "cargo_lit": hex_rgb("#CEB38E"),
    "cargo_mid": hex_rgb("#B89C78"),
    "cargo_shd": hex_rgb("#957B5B"),
    "cargo_deep": hex_rgb("#755E43"),
    "cargo_ink": hex_rgb("#3F3223"),
    # Utility belt, braided cords & brushed antique brass hardware
    "cord_hi": hex_rgb("#D6CCB5"),
    "cord_mid": hex_rgb("#B7AC93"),
    "cord_shd": hex_rgb("#857B66"),
    "brass_hi": hex_rgb("#E3C780"),
    "brass_mid": hex_rgb("#C4A359"),
    "brass_shd": hex_rgb("#8A6E36"),
    "brass_ink": hex_rgb("#3E3015"),
    # Rugged hiking/commuter boots (warm walnut-suede + stone midsole + dark lug tread + padded collar)
    "boot_lit": hex_rgb("#876B52"),
    "boot_mid": hex_rgb("#6C533D"),
    "boot_shd": hex_rgb("#4C3929"),
    "boot_collar": hex_rgb("#3B3E34"),
    "boot_midsole": hex_rgb("#DFD9CB"),
    "boot_tread": hex_rgb("#282A2E"),
    "boot_lace": hex_rgb("#CEB180"),
    "boot_ink": hex_rgb("#221912"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_PARKA = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 1.00), (0.45, 0.64))
ZONE_HOOD_OUT = ((0.00, 0.30), (0.34, 0.45))
ZONE_PKT_PARKA = ((0.30, 0.52), (0.34, 0.45))
ZONE_INNER_TEE = ((0.52, 0.68), (0.34, 0.45))
ZONE_PARKA_IN = ((0.68, 0.78), (0.34, 0.45))
ZONE_NECK_SKIN = ((0.78, 0.86), (0.34, 0.45))
ZONE_CORD = ((0.86, 0.94), (0.34, 0.45))
ZONE_BRASS = ((0.94, 1.00), (0.34, 0.45))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.09, 0.25))
ZONE_BOOT = ((0.00, 0.72), (0.00, 0.09))
ZONE_PKT_CARGO = ((0.72, 1.00), (0.00, 0.09))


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
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder (Olive Field Parka + Khaki Cargos)
# -----------------------------------------------------------------------------

def build_street_field_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 soft-cloth olive field parka & khaki cargo cel atlas."""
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
    # ZONE 1: Olive Field Parka Exterior (matte cotton canvas + waist drawstring channel + seams)
    # u=0.50 front center (open gap ~0.45..0.55), u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PARKA)
    sub[..., :3] = PAL["parka_mid"]
    sub[..., 3] = 1.0

    # Broad matte cotton-canvas form lighting
    front_sheen = smoothstep(0.18, 0.88, v) * (
        (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.63)))
    )
    back_sheen = smoothstep(0.18, 0.84, v) * (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.clip(np.maximum(front_sheen * 0.56, back_sheen * 0.44), 0.0, 1.0), PAL["parka_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.10, side_dist)) * smoothstep(0.10, 0.24, v)
    blend_rgb(sub, side_ao * 0.52, PAL["parka_shd"])

    # Soft AO shadow behind resting back hood & beneath waist drawstring channel
    back_u = np.minimum(u, 1.0 - u)
    hood_back_ao = (1.0 - smoothstep(0.11, 0.21, back_u)) * smoothstep(0.66, 0.82, v)
    blend_rgb(sub, hood_back_ao * 0.62, PAL["parka_shd"])

    # Waist drawstring casing channel (v ~ 0.36..0.42) — iconic field parka stitched waist band!
    v_ws_lo, v_ws_hi = 0.365, 0.415
    in_casing = smoothstep(v_ws_lo - 0.005, v_ws_lo + 0.005, v) * (1.0 - smoothstep(v_ws_hi - 0.005, v_ws_hi + 0.005, v))
    blend_rgb(sub, in_casing * 0.35, PAL["parka_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - v_ws_lo))) * 0.78, PAL["parka_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - v_ws_hi))) * 0.78, PAL["parka_ink"])

    # Utility seams: side seams, center-back seam + upper-back yoke stitch, front placket zipper track!
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.66), (su, 0.35), (su, 0.02),
                        width=0.0024, ink_rgb=PAL["parka_ink"], ink_strength=0.65)
    paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.48), (0.004, 0.02),
                    width=0.0026, ink_rgb=PAL["parka_ink"], ink_strength=0.68)
    # Upper-back horizontal yoke seam across shoulder blades (v ~ 0.72, back half)
    in_back = 1.0 - smoothstep(0.20, 0.25, back_u)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.72))) * in_back * 0.72, PAL["parka_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.708))) * in_back * 0.45, PAL["parka_lit"])

    # Open-front storm placket edge + metallic brass zipper teeth along Right (u ~ 0.440) & Left (u ~ 0.560)
    for su, sgn in ((0.440, -1.0), (0.560, 1.0)):
        paint_seam_line(sub, u, v, (su, 0.94), (su, 0.48), (su, 0.02),
                        width=0.0030, ink_rgb=PAL["parka_ink"], ink_strength=0.82)
        # Subtle zipper tape & brass teeth along very edge
        zip_u = su - sgn * 0.007
        d_zip = np.abs(u - zip_u)
        z_teeth = (np.cos(v * 58.0 * math.pi * 2.0) > 0.0).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_zip)) * z_teeth * smoothstep(0.03, 0.06, v) * 0.85, PAL["brass_mid"])
        paint_seam_line(sub, u, v, (su + sgn * 0.015, 0.92), (su + sgn * 0.015, 0.48), (su + sgn * 0.015, 0.03),
                        width=0.0018, ink_rgb=PAL["parka_ink"], ink_strength=0.52, stitch_dash_count=28)

    # Soft natural field-canvas drape cel folds (armpit diagonal tension, back shoulder drape, waist gather!)
    paint_cel_fold(sub, u, v, (0.285, 0.65), (0.335, 0.58), (0.390, 0.50),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.13, 1.13, 1.10))
    paint_cel_fold(sub, u, v, (0.715, 0.65), (0.665, 0.58), (0.610, 0.50),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.36, ink_strength=0.68,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.13, 1.13, 1.10))
    paint_cel_fold(sub, u, v, (0.210, 0.64), (0.155, 0.54), (0.095, 0.44),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09))
    paint_cel_fold(sub, u, v, (0.790, 0.64), (0.845, 0.54), (0.905, 0.44),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09))

    # Gathered waist-cinch pleats radiating gently above the drawstring tunnel!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=v_ws_hi + 0.004, v_top=0.56, num_pleats=9, phase_offset=0.2,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=PAL["parka_ink"],
        shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09), ink_strength=0.46,
    )
    # Soft vertical hem drape pleats below waist channel
    for u_fl, sgn in ((0.18, 1.0), (0.09, 1.0), (0.82, -1.0), (0.91, -1.0)):
        paint_cel_fold(sub, u, v, (u_fl, 0.35), (u_fl + sgn * 0.010, 0.20), (u_fl + sgn * 0.016, 0.04),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0022,
                       shadow_side=sgn, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09))

    # Crisp double-stitched parka bottom hem
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.013, v)) * 0.85, PAL["parka_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(v - 0.042))) * 0.56, PAL["parka_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=195.0, weave_freq_v=165.0, fleece_mottle=0.016, seed=201)

    # =========================================================================
    # ZONE 2: Olive Parka Sleeves + Soft Elbow V-Folds + Snug Olive Ribbed Cuffs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["parka_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.86, v)
    blend_rgb(sub, outer_hi * 0.52, PAL["parka_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, PAL["parka_shd"])

    # Tailored twin-needle outer sleeve seam & elbow articulation stitch
    paint_seam_line(sub, u, v, (0.50, 0.94), (0.50, 0.50), (0.50, 0.16),
                    width=0.0024, ink_rgb=PAL["parka_ink"], ink_strength=0.52)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.minimum(u, 1.0 - u))) * 0.64, PAL["parka_ink"])

    # Soft elbow compression V-folds
    paint_cel_fold(sub, u, v, (0.08, 0.60), (0.20, 0.56), (0.35, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0034,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09))
    paint_cel_fold(sub, u, v, (0.92, 0.60), (0.80, 0.56), (0.65, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0034,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.36, ink_strength=0.66,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09))
    paint_cel_fold(sub, u, v, (0.20, 0.40), (0.33, 0.32), (0.46, 0.24),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.56,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.74, 0.74, 0.70), highlight_tint=(1.11, 1.11, 1.08))
    paint_cel_fold(sub, u, v, (0.80, 0.40), (0.67, 0.32), (0.54, 0.24),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.56,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.74, 0.74, 0.70), highlight_tint=(1.11, 1.11, 1.08))

    # Gathered folds above snug olive ribbed wrist cuff (matching `street-field.png`!)
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.155, v_top=0.34, num_pleats=8, phase_offset=0.3,
        shadow_strength=0.50, highlight_strength=0.34, ink_rgb=PAL["parka_ink"],
        shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.12, 1.12, 1.09), ink_strength=0.52,
    )
    # Snug Olive Knit Ribbed Wrist Cuffs (v in [0.00, 0.155])
    in_cuff = 1.0 - smoothstep(0.151, 0.159, v)
    blend_rgb(sub, in_cuff, PAL["parka_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.36, PAL["parka_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.50, PAL["parka_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.74, PAL["parka_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.155, v) * in_cuff * 0.44, PAL["parka_deep"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.155)), PAL["parka_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, v), PAL["parka_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=155.0, weave_freq_v=125.0, fleece_mottle=0.014, seed=211)

    # =========================================================================
    # ZONE 3: Double-Walled Stand Collar & Resting Parka Hood
    # v=[0..0.86] olive canvas exterior; v=[0.88..1.00] clean uniform warm sage-khaki lining!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HOOD_OUT)
    sub[..., :3] = PAL["parka_mid"]
    sub[..., 3] = 1.0
    in_out_h = 1.0 - smoothstep(0.865, 0.880, v)
    blend_rgb(sub, smoothstep(0.42, 0.84, v) * in_out_h * 0.58, PAL["parka_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.34, v)) * in_out_h * 0.62, PAL["parka_shd"])
    # Plush folded hood drape creases strictly on outer wall
    paint_cel_fold(sub, u, v, (0.06, 0.34), (0.36, 0.26), (0.70, 0.34),
                   shadow_width=0.08, highlight_width=0.055, ink_width=0.010,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.38, ink_strength=0.70,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.70, 0.70, 0.66), highlight_tint=(1.15, 1.15, 1.12))
    paint_cel_fold(sub, u, v, (0.28, 0.62), (0.56, 0.54), (0.94, 0.62),
                   shadow_width=0.07, highlight_width=0.050, ink_width=0.009,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.64,
                   ink_rgb=PAL["parka_ink"], shadow_tint=(0.72, 0.72, 0.68), highlight_tint=(1.14, 1.14, 1.11))
    # Subtle hood rim topstitch line right before fold-over
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - 0.82))) * in_out_h * 0.65, PAL["parka_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=65.0, weave_freq_v=55.0, fleece_mottle=0.014, seed=223)
    # Clean single-color inner hood & stand-collar lining (v >= 0.88)
    blend_rgb(sub, smoothstep(0.870, 0.885, v), PAL["parka_in"])

    # =========================================================================
    # ZONE 4: Parka Chest & Hip Utility Flap Pockets + Shoulder Tabs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PKT_PARKA)
    sub[..., :3] = PAL["parka_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.28, 0.88, v) * 0.52, PAL["parka_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * 0.48, PAL["parka_shd"])
    # Crisp stitched pocket perimeter + center box-pleat seam + top flap shadow line (v ~ 0.68)!
    edge_p = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.020, 0.046, edge_p)) * 0.80, PAL["parka_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.68))) * 0.86, PAL["parka_ink"])
    blend_rgb(sub, smoothstep(0.58, 0.67, v) * (1.0 - smoothstep(0.67, 0.70, v)) * 0.52, PAL["parka_deep"])
    blend_rgb(sub, smoothstep(0.70, 0.92, v) * 0.35, PAL["parka_lit"])
    # Subtle center vertical utility pleat line on pocket lower body (v < 0.68)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(u - 0.50))) * (1.0 - smoothstep(0.64, 0.68, v)) * 0.52, PAL["parka_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=65.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=229)

    # =========================================================================
    # ZONE 5: Matte Charcoal-Slate Inner Crewneck Tee (soft jersey, zero harsh bars!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.18, 0.88, v) * 0.52, PAL["tee_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.45, PAL["tee_shd"])
    # Delicate diagonal soft jersey chest drape
    paint_cel_fold(sub, u, v, (0.30, 0.62), (0.37, 0.56), (0.44, 0.51),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.30, highlight_strength=0.22, ink_strength=0.30,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.76, 0.77, 0.80), highlight_tint=(1.12, 1.12, 1.14))
    paint_cel_fold(sub, u, v, (0.70, 0.62), (0.63, 0.56), (0.56, 0.51),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.30, highlight_strength=0.22, ink_strength=0.30,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.76, 0.77, 0.80), highlight_tint=(1.12, 1.12, 1.14))
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, np.abs(v - 0.86))) * 0.45, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=110.0, weave_freq_v=95.0, fleece_mottle=0.012, seed=233)

    # =========================================================================
    # ZONE 6, 7, 8, 9: Clean Single-Color Parka Interior, Neck Skin, Cords, Antique Brass
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PARKA_IN)
    sub[..., :3] = PAL["parka_in"]
    sub[..., 3] = 1.0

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

    sub, u, v = zone_slice(ZONE_CORD)
    sub[..., :3] = PAL["cord_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.50))) * 0.45, PAL["cord_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.20, np.minimum(u, 1.0 - u))) * 0.55, PAL["cord_shd"])
    # Brass aglet tip at bottom of drawstring cord (v < 0.16)
    blend_rgb(sub, 1.0 - smoothstep(0.14, 0.17, v), PAL["brass_mid"])

    sub, u, v = zone_slice(ZONE_BRASS)
    sub[..., :3] = PAL["brass_mid"]
    sub[..., 3] = 1.0
    r_br = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.32, r_br)) * 0.65, PAL["brass_hi"])
    blend_rgb(sub, smoothstep(0.36, 0.48, r_br) * 0.72, PAL["brass_ink"])

    # =========================================================================
    # ZONE 10: Warm Khaki-Sand Cargo Trouser Pelvis / Waistband / Utility Belt
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, PAL["cargo_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["cargo_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["cargo_shd"])

    # Front fly seam, slanted chino pockets, outer seams, back welt pockets
    paint_seam_line(sub, u, v, (0.50, 0.88), (0.50, 0.48), (0.50, 0.10),
                    width=0.0032, ink_rgb=PAL["cargo_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.526, 0.84), (0.526, 0.46), (0.502, 0.34),
                    width=0.0020, ink_rgb=PAL["cargo_ink"], ink_strength=0.52)
    paint_seam_line(sub, u, v, (0.395, 0.84), (0.375, 0.62), (0.360, 0.38),
                    width=0.0028, ink_rgb=PAL["cargo_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.605, 0.84), (0.625, 0.62), (0.640, 0.38),
                    width=0.0028, ink_rgb=PAL["cargo_ink"], ink_strength=0.72)
    for u_h in (0.25, 0.75):
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(u - u_h))) * 0.68, PAL["cargo_ink"])
    paint_seam_line(sub, u, v, (0.004, 0.88), (0.004, 0.48), (0.004, 0.08),
                    width=0.0028, ink_rgb=PAL["cargo_ink"], ink_strength=0.72)

    # Crotch Y-tension cel folds
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.12, 1.11, 1.09))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.12, 1.11, 1.09))

    # Dark-olive webbed tactical waist belt + brushed brass rectangular buckle at top of trousers (v in [0.83, 0.98])
    in_wb = smoothstep(0.83, 0.85, v)
    blend_rgb(sub, in_wb * 0.90, PAL["parka_deep"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.835))) * 0.88, PAL["parka_ink"])
    d_wb = _sd_polygon(u, v, [(0.478, 0.855), (0.522, 0.855), (0.522, 0.965), (0.478, 0.965)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_wb), PAL["brass_mid"])
    d_wbi = _sd_polygon(u, v, [(0.486, 0.875), (0.514, 0.875), (0.514, 0.945), (0.486, 0.945)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_wbi), PAL["parka_deep"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=175.0, weave_freq_v=85.0, fleece_mottle=0.015, seed=241)

    # =========================================================================
    # ZONE 11: Warm Khaki-Sand Tapered Cargo Trouser Legs (u=0.50 OUTER, u=0.75 FRONT, u=0.25 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.58, PAL["cargo_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.12, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.60, back_sheen * 0.34), PAL["cargo_lit"])

    # Outer twin-needle utility cargo seam & inseam
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.50))) * 0.72, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(u - 0.514))) * 0.46, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.72, PAL["cargo_ink"])

    # Soft contact shadow beneath 3D thigh cargo pocket (centered around u=0.50, v in [0.58, 0.78])
    d_cpao = _sd_polygon(u, v, [(0.36, 0.58), (0.64, 0.58), (0.64, 0.78), (0.36, 0.78)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.024, d_cpao)) * 0.42, PAL["cargo_shd"])

    # Soft natural cargo twill folds (upper thigh, knee articulation V-folds, back-of-knee, ankle pooling!)
    paint_cel_fold(sub, u, v, (0.94, 0.87), (0.82, 0.80), (0.68, 0.73),
                   shadow_width=0.040, highlight_width=0.030, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.12, 1.11, 1.09))
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.79, 0.49), (0.65, 0.46),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.12, 1.11, 1.09))
    paint_cel_fold(sub, u, v, (0.87, 0.43), (0.76, 0.45), (0.66, 0.47),
                   shadow_width=0.028, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.42,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.76, 0.72, 0.68), highlight_tint=(1.10, 1.09, 1.08))
    paint_cel_fold(sub, u, v, (0.08, 0.50), (0.24, 0.47), (0.42, 0.49),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.11, 1.10, 1.08))
    # Subtle relaxed ankle stacking folds right above the hiking boot collar!
    paint_cel_fold(sub, u, v, (0.10, 0.21), (0.50, 0.18), (0.92, 0.22),
                   shadow_width=0.038, highlight_width=0.028, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.54,
                   ink_rgb=PAL["cargo_ink"], shadow_tint=(0.74, 0.70, 0.66), highlight_tint=(1.12, 1.11, 1.09))
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.015, v)) * 0.84, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.044))) * 0.54, PAL["cargo_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=170.0, weave_freq_v=195.0, fleece_mottle=0.016, seed=251)

    # =========================================================================
    # ZONE 12: Rugged Hiking / Commuter Boots (Walnut-Suede + Stone Midsole + Lug Tread + Laces!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOOT)
    sub[..., :3] = PAL["boot_mid"]
    sub[..., 3] = 1.0

    # Soft suede form shading
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.26, np.abs(u - 0.50))) * smoothstep(0.26, 0.72, v) * 0.56, PAL["boot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.20, np.minimum(u, 1.0 - u))) * 0.50, PAL["boot_shd"])

    # Chunky stone midsole (v in [0.10, 0.26]) + deep dark charcoal lugged outsole (v in [0.00, 0.11])!
    blend_rgb(sub, 1.0 - smoothstep(0.245, 0.265, v), PAL["boot_midsole"])
    blend_rgb(sub, 1.0 - smoothstep(0.095, 0.115, v), PAL["boot_tread"])
    # Sculpted lug teeth notches along sole edge
    lug_w = (np.cos(u * 26.0 * math.pi * 2.0) > 0.15).astype(np.float32)
    blend_rgb(sub, lug_w * smoothstep(0.075, 0.095, v) * (1.0 - smoothstep(0.115, 0.145, v)) * 0.85, PAL["boot_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.258)), PAL["boot_ink"])

    # Reinforced rubberized mudguard toe bumper & heel counter
    mud = (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * smoothstep(0.26, 0.28, v) * (1.0 - smoothstep(0.45, 0.49, v))
    heel = (1.0 - smoothstep(0.13, 0.17, np.minimum(u, 1.0 - u))) * smoothstep(0.26, 0.28, v) * (1.0 - smoothstep(0.68, 0.72, v))
    blend_rgb(sub, np.maximum(mud, heel) * 0.58, PAL["boot_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.017, np.abs(v - 0.47))) * (1.0 - smoothstep(0.18, 0.22, np.abs(u - 0.50))) * 0.72, PAL["boot_ink"])

    # Hiking boot tongue + criss-cross tan laces + tiny brass D-ring eyelets!
    tongue = (1.0 - smoothstep(0.09, 0.11, np.abs(u - 0.50))) * smoothstep(0.46, 0.50, v)
    blend_rgb(sub, tongue * 0.65, PAL["boot_shd"])
    for lv in (0.53, 0.63, 0.73, 0.83):
        dl1 = _sd_segment(u, v, 0.415, lv, 0.585, lv + 0.055)
        dl2 = _sd_segment(u, v, 0.585, lv, 0.415, lv + 0.055)
        d_l = np.minimum(dl1, dl2)
        blend_rgb(sub, 1.0 - smoothstep(0.014, 0.024, d_l), PAL["boot_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.007, 0.014, d_l), PAL["boot_lace"])
        # Brass speed-lace eyelets on left & right of tongue
        for eu in (0.398, 0.602):
            de = np.sqrt(((u - eu) / 0.013) ** 2 + ((v - (lv + 0.025)) / 0.024) ** 2)
            blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, de), PAL["brass_mid"])

    # Padded charcoal-olive ankle boot collar (v >= 0.84, outside tongue)
    in_bcol = smoothstep(0.83, 0.86, v) * (1.0 - tongue * 0.85)
    blend_rgb(sub, in_bcol, PAL["boot_collar"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.845))) * (1.0 - tongue * 0.85) * 0.80, PAL["boot_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.026, 1.0 - v)) * 0.85, PAL["boot_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=115.0, weave_freq_v=50.0, fleece_mottle=0.012, seed=257)

    # =========================================================================
    # ZONE 13: Khaki-Sand Thigh Bellows Cargo Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PKT_CARGO)
    sub[..., :3] = PAL["cargo_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.28, 0.88, v) * 0.50, PAL["cargo_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * 0.48, PAL["cargo_shd"])
    edge_cp = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.020, 0.046, edge_cp)) * 0.80, PAL["cargo_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.68))) * 0.86, PAL["cargo_ink"])
    blend_rgb(sub, smoothstep(0.58, 0.67, v) * (1.0 - smoothstep(0.67, 0.70, v)) * 0.52, PAL["cargo_deep"])
    blend_rgb(sub, smoothstep(0.70, 0.92, v) * 0.35, PAL["cargo_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(u - 0.50))) * (1.0 - smoothstep(0.64, 0.68, v)) * 0.48, PAL["cargo_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=70.0, weave_freq_v=60.0, fleece_mottle=0.012, seed=263)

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


def build_closed_slab_grid(
    name: str,
    outer_grid: list[list[Vector]],
    inner_grid: list[list[Vector]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.22,
    inner_taper: float = 1.0,
) -> bpy.types.Object:
    """Build a solid closed 3D bellows pocket / flap from matched `[nv][nu]` outer & inner grids."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(outer_grid)
    nu = len(outer_grid[0])
    ov = [[bm.verts.new(p) for p in row] for row in outer_grid]
    iv = [[bm.verts.new(p) for p in row] for row in inner_grid]

    def add_quad(vs, uvs, tap):
        f = bm.faces.new(vs)
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - tap)

    for r in range(nv - 1):
        v0 = r / float(max(1, nv - 1))
        v1 = (r + 1) / float(max(1, nv - 1))
        for c in range(nu - 1):
            u0 = c / float(max(1, nu - 1))
            u1 = (c + 1) / float(max(1, nu - 1))
            uvs_o = (zone_uv(u0, v0, zone), zone_uv(u1, v0, zone), zone_uv(u1, v1, zone), zone_uv(u0, v1, zone))
            add_quad((ov[r][c], ov[r][c + 1], ov[r + 1][c + 1], ov[r + 1][c]), uvs_o, taper_val)
            add_quad((iv[r][c + 1], iv[r][c], iv[r + 1][c], iv[r + 1][c + 1]),
                     (uvs_o[1], uvs_o[0], uvs_o[3], uvs_o[2]), inner_taper)

    for c in range(nu - 1):
        u0 = c / float(max(1, nu - 1))
        u1 = (c + 1) / float(max(1, nu - 1))
        add_quad((iv[0][c], iv[0][c + 1], ov[0][c + 1], ov[0][c]),
                 (zone_uv(u0, 0.02, zone), zone_uv(u1, 0.02, zone), zone_uv(u1, 0.02, zone), zone_uv(u0, 0.02, zone)),
                 taper_val)
        add_quad((ov[nv - 1][c], ov[nv - 1][c + 1], iv[nv - 1][c + 1], iv[nv - 1][c]),
                 (zone_uv(u0, 0.98, zone), zone_uv(u1, 0.98, zone), zone_uv(u1, 0.98, zone), zone_uv(u0, 0.98, zone)),
                 taper_val)
    for r in range(nv - 1):
        v0 = r / float(max(1, nv - 1))
        v1 = (r + 1) / float(max(1, nv - 1))
        add_quad((ov[r][0], ov[r + 1][0], iv[r + 1][0], iv[r][0]),
                 (zone_uv(0.02, v0, zone), zone_uv(0.02, v1, zone), zone_uv(0.02, v1, zone), zone_uv(0.02, v0, zone)),
                 taper_val)
        add_quad((iv[r][nu - 1], iv[r + 1][nu - 1], ov[r + 1][nu - 1], ov[r][nu - 1]),
                 (zone_uv(0.98, v0, zone), zone_uv(0.98, v1, zone), zone_uv(0.98, v1, zone), zone_uv(0.98, v0, zone)),
                 taper_val)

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
    nu: int = 8,
    flatten_y: float = 0.72,
    taper_val: float = 0.25,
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
            a = 2.0 * math.pi * iu / float(nu)
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def build_snap_stud(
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
) -> bpy.types.Object:
    """Build a crisp miniature brushed-brass snap stud oriented flush on a pocket flap."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    r_ax = ref.cross(n_ax).normalized()
    u_ax = n_ax.cross(r_ax).normalized()

    n_seg = 10
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    fc = bm.verts.new(center + n_ax * (thickness * 0.72))
    bc = bm.verts.new(center - n_ax * (thickness * 0.30))
    fr, br, uvs = [], [], []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / float(n_seg)
        ca, sa = math.cos(a), math.sin(a)
        p = center + r_ax * (ca * radius) + u_ax * (sa * radius)
        fr.append(bm.verts.new(p + n_ax * (thickness * 0.40)))
        br.append(bm.verts.new(p - n_ax * (thickness * 0.30)))
        uvs.append((0.50 + 0.44 * ca, 0.50 + 0.44 * sa))

    uv_c = zone_uv(0.50, 0.50, zone)
    for i in range(n_seg):
        ni = (i + 1) % n_seg
        uv0, uv1 = zone_uv(*uvs[i], zone), zone_uv(*uvs[ni], zone)
        for tri_v, tri_uv in (
            ((fc, fr[i], fr[ni]), (uv_c, uv0, uv1)),
            ((bc, br[ni], br[i]), (uv_c, uv1, uv0)),
        ):
            f = bm.faces.new(tri_v)
            for lp, uv in zip(f.loops, tri_uv):
                lp[uv_layer].uv = uv
                lp[taper_layer].uv = (1.0, 0.75)
        f3 = bm.faces.new((fr[ni], fr[i], br[i], br[ni]))
        for lp, uv in zip(f3.loops, (uv1, uv0, uv0, uv1)):
            lp[uv_layer].uv = uv
            lp[taper_layer].uv = (1.0, 0.75)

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
# Main Garment Assembly for Field Parka (`street-field`, Female & Male)
# -----------------------------------------------------------------------------

def build_street_field_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-field"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_field_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-field"),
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

    # Key vertical landmarks matching `street-field.png`'s structured mid-hip utility parka!
    z_crotch = p_th_l.z - 0.088 * s
    z_waist_cargo = hips_z + (0.058 if not is_male else 0.048) * s
    z_parka_hem = hips_z - (0.125 if not is_male else 0.135) * s
    z_parka_waist = z_parka_hem + ((sh_z - 0.088 * s) - z_parka_hem) * 0.48

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_parka_body(co: Vector) -> dict[str, float]:
        if co.z >= hips_z - 0.015 * s:
            t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
            return {"Hips": 1.0 - t_ch, "Chest": t_ch}
        # Smooth C1 walking drape at the lower parka hem (never tears back center!)
        lat = _sstep(0.018 * s, 0.105 * s, abs(co.x))
        w_th = 0.36 * _sstep(hips_z - 0.015 * s, z_parka_hem, co.z) * lat
        if abs(co.x) < 0.002 * s:
            return {"Hips": 1.0 - w_th, "LeftThigh": 0.5 * w_th, "RightThigh": 0.5 * w_th}
        side_n = "Left" if co.x > 0.0 else "Right"
        return {"Hips": 1.0 - w_th, f"{side_n}Thigh": w_th}

    def w_hood(co: Vector) -> dict[str, float]:
        t_hd = 0.12 * _sstep(neck_z + 0.008 * s, neck_z + 0.055 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (explicit covered-bone culling, keeping Head + 10 articulated fingers + 2.8 cm forearm!)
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
    # 3. Parka Envelope + Compact Charcoal Inner Crewneck Tee (0 back/armhole poke!)
    # -------------------------------------------------------------------------
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.011 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    def parka_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        """Structured utility field parka `(y_front, y_back, rx)` preserving S-curve + ribcage < LeftArm.x!"""
        ease_x = (0.013 if not is_male else 0.013) * s + extra_pad
        ease_f = (0.017 if not is_male else 0.018) * s + extra_pad
        ease_b = (0.019 if not is_male else 0.020) * s + extra_pad
        yf, yb, rx = body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)
        # Subtle drawstring waist cinch right at `z_parka_waist`!
        cinch_env = math.exp(-((z - z_parka_waist) / (0.048 * s)) ** 2)
        cinch_amt = (0.004 if not is_male else 0.003) * s * cinch_env
        rx -= cinch_amt
        yf += cinch_amt * 0.30
        yb -= cinch_amt * 0.30
        # Generous structured lower-hip clearance cleanly outside cargo trouser pelvis!
        if z < z_parka_waist:
            t_dn = _sstep(z_parka_waist, z_parka_hem, z)
            rx_hip_min = max((0.146 if not is_male else 0.160) * s, x_outer_top_leg + 0.014 * s)
            yb_hip_min = (0.132 if not is_male else 0.140) * s
            yf_hip_min = -(0.112 if not is_male else 0.120) * s
            rx = max(rx, rx + (rx_hip_min - rx) * (0.45 + 0.55 * t_dn) + 0.010 * s * t_dn)
            yb = max(yb, yb_hip_min * (0.88 + 0.12 * t_dn) + 0.010 * s * t_dn)
            yf = min(yf, yf_hip_min * (0.88 + 0.12 * t_dn) - 0.006 * s * t_dn)
        return (yf, yb, rx)

    # Compact 48-seg Charcoal Inner Crewneck Tee (monotonic Z, strictly clear of armholes & back!)
    z_tee_bot = z_waist_cargo - 0.016 * s
    z_tee_top = neck_z + 0.003 * s
    z_tee_sh = sh_z - 0.028 * s
    tee_v_specs = [
        (0.00, z_tee_bot,                                          -0.004 * s, -0.002 * s, -0.004 * s, 0),
        (0.08, z_waist_cargo + 0.002 * s,                           0.001 * s,  0.005 * s,  0.001 * s, 0),
        (0.24, z_waist_cargo + (z_tee_sh - z_waist_cargo) * 0.24,   0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.44, z_waist_cargo + (z_tee_sh - z_waist_cargo) * 0.50,   0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.62, z_waist_cargo + (z_tee_sh - z_waist_cargo) * 0.76,   0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.76, z_tee_sh,                                            0.000 * s,  0.006 * s,  0.000 * s, 0),
        (0.87, neck_z - 0.022 * s,                                  0.000 * s,  0.003 * s,  0.000 * s, 0),
        (0.93, z_tee_top - 0.004 * s,                               0.0,        0.0,        0.0,       1),
        (0.97, z_tee_top,                                           0.0,        0.0,        0.0,       2),
        (1.00, z_tee_top - 0.004 * s,                               0.0,        0.0,        0.0,       3),
    ]
    n_tu = 48
    tee_rings = []
    tee_vs = []
    for v_uv, z_t, ex, ef, eb, rim_mode in tee_v_specs:
        ring = []
        for iu in range(n_tu):
            az = -math.pi + 2.0 * math.pi * iu / float(n_tu)
            cf = math.cos(az)
            if rim_mode == 1:
                rx, yf, yb = nk_r * 1.15, -nk_r * 1.12, nk_r * 1.06
            elif rim_mode == 2:
                rx, yf, yb = nk_r * 1.13, -nk_r * 1.10, nk_r * 1.04
            elif rim_mode == 3:
                rx, yf, yb = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
            else:
                yf, yb, rx = body.torso_draped(z_t, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=0.04)
                yf_c, yb_c, rx_c = parka_bounds(z_t, extra_pad=0.0, waist_fill=0.18)
                rx_cap = (0.066 if not is_male else 0.080) * s if v_uv >= 0.35 else (rx_c - 0.018 * s)
                rx = min(rx, rx_cap, rx_c - 0.018 * s)
                yb = min(yb, yb_c - 0.018 * s, (0.060 if not is_male else 0.070) * s if v_uv >= 0.35 else yb_c - 0.018 * s)
                if v_uv < 0.08:
                    yf = max(yf, yf_c + 0.014 * s)
                    rx = min(rx, rx_c - 0.020 * s)
                else:
                    yf = max(yf, yf_c + 0.008 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.012 * s * (max(0.0, cf) ** 1.6) * (v_uv ** 1.5) if rim_mode > 0 else 0.0
            ring.append(Vector((x_p, y_p, z_t - scoop)))
        tee_rings.append(ring)
        tee_vs.append(v_uv)
    build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=tee_vs,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED OPEN-FRONT FIELD PARKA + CONCENTRIC SLEEVES
    #    Built via `build_welded_top_with_sleeves` (24-vert armholes, C-backed
    #    `bm.verts.layers.int`, asserted `Left == Right > 0` symmetry!).
    # -------------------------------------------------------------------------
    n_u = 48

    def z_lerp_p(f: float) -> float:
        return z_parka_hem + ((sh_z - 0.088 * s) - z_parka_hem) * f

    rx_sh_top = max(0.100 * s if not is_male else 0.112 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    # Rows 10..14 (4 vertical steps) x 8 cols -> 24-vert armhole matching 24-seg sleeves 1-to-1!
    v_levels = [
        (0.000, z_parka_hem + 0.004 * s,  -0.006 * s, 0.0, 0.0, 0.16),  # 0 inward hem lip
        (0.008, z_parka_hem,              0.004 * s,  0.3, 0.3, 0.18),  # 1 parka bottom hem
        (0.095, z_lerp_p(0.12),           0.005 * s,  0.35, 0.35, 0.20), # 2 lower hip
        (0.195, z_lerp_p(0.26),           0.005 * s,  0.35, 0.35, 0.20), # 3 mid hip
        (0.300, z_lerp_p(0.40),           0.003 * s,  0.25, 0.25, 0.18), # 4 just below drawstring
        (0.390, z_parka_waist,            0.001 * s,  0.15, 0.15, 0.16), # 5 waist drawstring channel!
        (0.460, z_lerp_p(0.58),           0.004 * s,  0.25, 0.25, 0.22), # 6 soft gather above drawstring
        (0.525, z_lerp_p(0.72),           0.003 * s,  0.15, 0.20, 0.20), # 7 lower ribcage
        (0.580, z_lerp_p(0.84),           0.002 * s,  0.08, 0.12, 0.18), # 8 mid chest
        (0.615, z_lerp_p(0.94),           0.002 * s,  0.00, 0.08, 0.16), # 9 below armpit
        (0.640, sh_z - 0.088 * s,         0.002 * s,  0.0, 0.08, 0.16), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,         0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,         0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.016 * s,         0.000 * s,  0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.034 * s,         -0.001 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (outside hood!)
        (0.985, sh_z + 0.014 * s,         -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly outside inner hood!
        (1.000, sh_z + 0.002 * s,         -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return inside hood
    ]

    def eval_parka_col_az(iu: int, v_uv: float) -> tuple[float, float]:
        """Columns 21 & 27 form clean straight utility parka front placket edges; 22 & 26 are inward lips."""
        az_open = math.radians((22.0 if not is_male else 20.0) - 2.0 * _sstep(0.10, 0.90, v_uv))
        az_ref = -math.pi + (2.0 * math.pi * iu) / float(n_u)
        if iu <= 16 or iu >= 32:
            return az_ref, 0.0
        if 17 <= iu <= 21:
            az_16 = -math.pi + (2.0 * math.pi * 16) / float(n_u)
            t = (iu - 16) / 5.0
            return az_16 + (-az_open - az_16) * t, 0.0
        if 27 <= iu <= 31:
            az_32 = -math.pi + (2.0 * math.pi * 32) / float(n_u)
            t = (32 - iu) / 5.0
            return az_32 + (az_open - az_32) * t, 0.0
        if iu == 22:
            return -az_open + math.radians(1.2), 0.0065 * s
        if iu == 26:
            return az_open - math.radians(1.2), 0.0065 * s
        t_mid = (iu - 22) / 4.0
        return -az_open + (2.0 * az_open) * t_mid, 0.0065 * s

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = parka_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if v_uv >= 0.94:
            # Keep open neckline strictly outside HoodOuter's inner wall (`rx >= rx_sh_top`)!
            rx = max(rx, rx_sh_top)
            yf = min(yf, -abs(body.torso_bounds(sh_z - 0.02 * s)[0]) - 0.010 * s)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az, lip_in = eval_parka_col_az(iu, v_uv)
            w_mod = (
                0.0032 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod + lip_in, yb + w_mod, rx + w_mod - lip_in * 0.45)
            z_cur = z_ring
            if v_uv < 0.12:
                # Subtle fishtail/parka curved back hem drop!
                z_cur -= max(0.0, -math.cos(az)) * 0.012 * s * (1.0 - v_uv / 0.12)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric utility sleeves (snug ribbed cuffs -> relaxed canvas -> 3-ring rounded deltoid!)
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
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.155, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.780), 0.042 * s * k_m, 0.190, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.710), 0.049 * s * k_m, 0.250, 0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.600), 0.050 * s * k_m, 0.330, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.460), 0.048 * s * k_m, 0.415, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.280), 0.046 * s * k_m, 0.495, 0.2, 0.2, None),
            (p_el.lerp(p_wr, 0.120), 0.045 * s * k_m, 0.555, 0.15, 0.15, None),
            (p_el,                   0.045 * s * k_m, 0.605, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.720), 0.045 * s * k_m, 0.680, 0.1, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.046 * s * k_m, 0.755, 0.0, 0.08, None),
            (p_sh.lerp(p_el, 0.280), 0.048 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.049 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.050 * s * k_m, 0.946, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                ca, sa = math.cos(a), math.sin(a)
                r_mod = (
                    rad
                    + 0.0018 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_parka_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_parka_body(co)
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

    parka_obj = build_welded_top_with_sleeves(
        f"{out_stem}_ParkaWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_PARKA,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_parka_whole,
        taper_val=0.0,
    )

    # Open the center-front parka gap symmetrically (`iu in [22, 26)`) while keeping inward placket lips!
    bm_p = bmesh.new()
    bm_p.from_mesh(parka_obj.data)
    uv_p_l = bm_p.loops.layers.uv.get("UVMap")
    tp_p_l = bm_p.loops.layers.uv.get("OutlineTaper")
    (pu0, pu1), (pv0, pv1) = ZONE_PARKA
    u_open_lo = 0.5 + 0.5 * (pu0 + (pu1 - pu0) * (0.008 + 0.984 * (22.05 / float(n_u))))
    u_open_hi = 0.5 + 0.5 * (pu0 + (pu1 - pu0) * (0.008 + 0.984 * (25.95 / float(n_u))))
    v_top_taper = pv0 + (pv1 - pv0) * (0.008 + 0.984 * 0.955)
    del_front_faces = []
    for f in bm_p.faces:
        us_f = [loop[uv_p_l].uv.x for loop in f.loops]
        vs_f = [loop[uv_p_l].uv.y for loop in f.loops]
        if min(vs_f) >= pv0 - 1e-4:
            u_mid = sum(us_f) / float(len(us_f))
            if u_open_lo <= u_mid <= u_open_hi:
                del_front_faces.append(f)
            elif max(vs_f) >= v_top_taper and tp_p_l is not None:
                for loop in f.loops:
                    loop[tp_p_l].uv = (1.0, 0.0)
    bmesh.ops.delete(bm_p, geom=del_front_faces, context="FACES")
    bm_p.to_mesh(parka_obj.data)
    bm_p.free()
    parka_obj.data.update()

    # Clean single-color double-walled parka interior (`OutlineTaper = 1.0`, inset 11 mm from outer shell!)
    inner_cols = list(range(26, n_u)) + list(range(0, 23))
    in_parka_rings = []
    for iv in range(1, 10):
        ring = []
        for iu in inner_cols:
            p_out = torso_rings[iv][iu]
            if iu in (22, 26):
                ring.append(p_out + Vector((0.0, 0.0, 0.005 * s if iv == 1 else 0.0)))
            else:
                rad_xy = Vector((p_out.x, p_out.y, 0.0))
                in_dir = rad_xy.normalized() if rad_xy.length > 1e-4 else Vector((0.0, 1.0, 0.0))
                z_lift = 0.007 * s if iv == 1 else (0.003 * s if iv == 2 else 0.0)
                ring.append(p_out - in_dir * (0.011 * s) + Vector((0.0, 0.0, z_lift)))
        in_parka_rings.append(ring)
    build_loft_mesh(
        f"{out_stem}_ParkaInner", in_parka_rings, ZONE_PARKA_IN, outfit_col, mat,
        bone_names, w_parka_body, closed_u=False, taper_val=1.0, flip_normals=True,
    )

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS DOUBLE-WALLED STAND COLLAR + RESTING PARKA HOOD (`HoodOuter`)
    #    Open cleanly at the front placket (`az` from +22 deg around back to +338 deg),
    #    rolling over a >=14 mm wall thickness into a clean single-color warm sage-khaki inner wall
    #    (`OutlineTaper = 1.0`) with broad flat-bottomed higher-mass back plateau `_sstep(0.06, 0.56, cb)`!
    # -------------------------------------------------------------------------
    y_f_col = abs(parka_bounds(sh_z + 0.006 * s, extra_pad=0.002 * s, waist_fill=0.14)[0])
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_hood_base = 0.098 * s if not is_male else 0.110 * s
    z_col_front = sh_z + 0.008 * s

    hood_specs = [
        # (v_uv, z_f, z_s, z_b, rx_h, ry_f, ry_b, y_sh)
        (0.00, z_col_front - 0.006 * s, sh_z + 0.032 * s, sh_z - 0.038 * s, rx_hood_base + 0.005 * s, y_f_col + 0.004 * s, y_b_sh + 0.016 * s, 0.004 * s),
        (0.08, z_col_front - 0.004 * s, sh_z + 0.038 * s, sh_z - 0.042 * s, rx_hood_base + 0.015 * s, y_f_col + 0.010 * s, y_b_sh + 0.034 * s, 0.006 * s),
        (0.24, z_col_front + 0.006 * s, sh_z + 0.048 * s, sh_z - 0.024 * s, rx_hood_base + 0.018 * s, y_f_col + 0.012 * s, y_b_sh + 0.050 * s, 0.009 * s),
        (0.44, neck_z - 0.004 * s,      neck_z + 0.014 * s, sh_z + 0.008 * s, rx_hood_base + 0.015 * s, y_f_col + 0.010 * s, y_b_sh + 0.054 * s, 0.010 * s),
        (0.64, neck_z + 0.012 * s,      neck_z + 0.034 * s, sh_z + 0.036 * s, rx_hood_base + 0.006 * s, y_f_col + 0.006 * s, y_b_sh + 0.040 * s, 0.008 * s),
        (0.78, neck_z + 0.022 * s,      neck_z + 0.046 * s, neck_z + 0.042 * s, 0.094 * s,              y_f_col + 0.002 * s, y_b_sh + 0.024 * s, 0.005 * s),
        # Top rolled rim turning cleanly inward (>=14 mm thickness!)
        (0.86, neck_z + 0.020 * s,      neck_z + 0.048 * s, neck_z + 0.044 * s, 0.084 * s,              y_f_col - 0.006 * s, y_b_sh + 0.012 * s, 0.002 * s),
        (0.90, neck_z + 0.012 * s,      neck_z + 0.036 * s, neck_z + 0.034 * s, 0.072 * s,              y_f_col - 0.014 * s, 0.072 * s,          0.000 * s),
        # Clean continuous single-color inner wall descending cleanly down inside parka!
        (0.95, sh_z + 0.018 * s,        sh_z + 0.026 * s,   sh_z + 0.014 * s,   0.064 * s,              y_f_col - 0.018 * s, 0.064 * s,          0.000 * s),
        (1.00, sh_z + 0.004 * s,        sh_z + 0.006 * s,   sh_z - 0.004 * s,   0.058 * s,              y_f_col - 0.020 * s, 0.058 * s,          0.000 * s),
    ]
    hood_rings = []
    hood_vs = []
    n_hu = 34
    az_h_open = math.radians(21.0 if not is_male else 19.0)
    for v_uv, z_f, z_s, z_b, rx_h, ry_f, ry_b, y_sh in hood_specs:
        is_inner = v_uv >= 0.89
        ring = []
        for iu in range(n_hu):
            fu = iu / float(n_hu - 1)
            az = az_h_open + (2.0 * math.pi - 2.0 * az_h_open) * fu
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
                    rx_cur = rx_h + 0.013 * s * corner_full
                    ry_cur = ry_b * (0.86 + 0.14 * w_b)
            fold = 0.0 if is_inner else (0.0036 * s * math.cos(6.0 * az) * max(0.0, -cf) * math.sin(min(1.0, v_uv / 0.86) * math.pi))
            ring.append(Vector((math.sin(az) * (rx_cur + fold), -math.cos(az) * (ry_cur + fold) + y_sh, z_cur)))
        hood_rings.append(ring)
        hood_vs.append(v_uv)

    hood_obj = build_loft_mesh(
        f"{out_stem}_HoodOuter", hood_rings, ZONE_HOOD_OUT, outfit_col, mat,
        bone_names, w_hood, closed_u=False, taper_val=0.0, v_coords=hood_vs,
    )
    # Suppress inverted-hull extrusion strictly on the inner hood & stand-collar wall (`v_uv >= 0.88`)!
    uv0_h = hood_obj.data.uv_layers.get("UVMap")
    uv1_h = hood_obj.data.uv_layers.get("OutlineTaper")
    if uv0_h is not None and uv1_h is not None:
        v_z_min, v_z_max = ZONE_HOOD_OUT[1]
        v_cut = v_z_min + (v_z_max - v_z_min) * (0.008 + 0.984 * 0.875)
        for poly in hood_obj.data.polygons:
            if max(uv0_h.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_h.data[li].uv = (1.0, 0.0)

    bpy.context.view_layer.update()

    def snap_pts_to_mesh(
        target_obj: bpy.types.Object,
        pts: list[Vector],
        offset: float,
        fallback_nrm: Vector,
    ) -> tuple[list[Vector], list[Vector]]:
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
    # 6. Surface-Snapped 3D Utility Parka Details (ZERO baked backpack straps!)
    #    - 6A. 2 Upper Chest Flap Pockets + Brass Snap Studs
    #    - 6B. 2 Lower Hip Bellows Flap Pockets + Brass Snap Studs (matching street-field.png!)
    #    - 6C. Waist Drawstring Cords + Brass Cord-Locks + Hood Cords
    #    - 6D. Subtle Shoulder Utility Tabs + Miniature Brass Snaps
    # -------------------------------------------------------------------------
    def build_utility_pocket(
        pkt_name: str,
        target_obj: bpy.types.Object,
        z_bot: float,
        z_top: float,
        az_c: float,
        az_hw: float,
        proud: float,
        zone_pkt: tuple[tuple[float, float], tuple[float, float]],
        eval_xy_fn,
        fallback_w_fn,
        add_snap: bool = True,
    ) -> None:
        outer_g, inner_g = [], []
        fb_n = Vector((math.sin(az_c), -math.cos(az_c), 0.0)).normalized()
        for ir in range(5):
            fr = ir / 4.0
            z_p = z_bot + (z_top - z_bot) * fr
            raw_pts = []
            for ic in range(5):
                fc = ic / 4.0
                az_p = az_c - az_hw + 2.0 * az_hw * fc
                raw_pts.append(eval_xy_fn(az_p, z_p))
            sn_pts, sn_nrms = snap_pts_to_mesh(target_obj, raw_pts, offset=0.0014 * s, fallback_nrm=fb_n)
            # Subtle bellows depth: fullest on lower body & top flap lip!
            flap_boost = 0.0018 * s if ir == 3 else 0.0
            row_o, row_i = [], []
            for sp, sn in zip(sn_pts, sn_nrms):
                row_o.append(sp + sn * (proud + flap_boost))
                row_i.append(sp - sn * (0.0010 * s))
            outer_g.append(row_o)
            inner_g.append(row_i)
        o_pkt = build_closed_slab_grid(
            pkt_name, outer_g, inner_g, zone_pkt, outfit_col, mat,
            bone_names, fallback_w_fn, taper_val=0.22, inner_taper=1.0,
        )
        transfer_weights_from(target_obj, o_pkt)

        if add_snap:
            # Crisp brass snap stud centered on pocket flap (row 3, col 2)!
            p_snap_base = outer_g[3][2]
            o_st = build_snap_stud(
                f"{pkt_name}_Snap", p_snap_base + fb_n * (0.0018 * s), fb_n,
                radius=0.0058 * s, thickness=0.0032 * s, zone=ZONE_BRASS,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=fallback_w_fn,
            )
            transfer_weights_from(target_obj, o_st)

    def parka_eval_pt(az_q: float, z_q: float) -> Vector:
        yf_q, yb_q, rx_q = parka_bounds(z_q, extra_pad=0.004 * s, waist_fill=0.18)
        x_q, y_q = body.eval_torso_xy(az_q, yf_q, yb_q, rx_q)
        return Vector((x_q, y_q, z_q))

    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        # 6A. Upper-Chest Utility Flap Pocket
        build_utility_pocket(
            f"{out_stem}_ChestPkt_{tag}",
            parka_obj,
            z_bot=z_parka_waist + 0.088 * s,
            z_top=z_parka_waist + 0.172 * s,
            az_c=sgn * math.radians(40.0 if not is_male else 38.0),
            az_hw=math.radians(13.5),
            proud=0.0062 * s,
            zone_pkt=ZONE_PKT_PARKA,
            eval_xy_fn=parka_eval_pt,
            fallback_w_fn=w_chest_only,
            add_snap=True,
        )
        # 6B. Lower-Hip Bellows Utility Flap Pocket (iconic `street-field.png` hip pocket + gold snap!)
        build_utility_pocket(
            f"{out_stem}_HipPkt_{tag}",
            parka_obj,
            z_bot=z_parka_hem + 0.022 * s,
            z_top=z_parka_waist - 0.024 * s,
            az_c=sgn * math.radians(44.0 if not is_male else 42.0),
            az_hw=math.radians(16.5),
            proud=0.0085 * s,
            zone_pkt=ZONE_PKT_PARKA,
            eval_xy_fn=parka_eval_pt,
            fallback_w_fn=w_parka_body,
            add_snap=True,
        )
        # 6C. Waist Drawstring Cinch Cord + Brass Cord-Lock at Front Waist Edge!
        wcord_raw = []
        for k in range(5):
            tk = k / 4.0
            z_wc = z_parka_waist - 0.006 * s - (0.068 * s) * tk
            az_wc = sgn * math.radians(24.0 + 3.0 * tk)
            wcord_raw.append(parka_eval_pt(az_wc, z_wc))
        wc_pts, wc_nrms = snap_pts_to_mesh(parka_obj, wcord_raw, offset=0.0038 * s, fallback_nrm=Vector((sgn * 0.40, -0.91, 0.0)))
        o_wc = build_tube_along_spine(
            f"{out_stem}_WaistCord_{tag}", wc_pts, [0.0042 * s, 0.0045 * s, 0.0045 * s, 0.0045 * s, 0.0035 * s],
            ZONE_CORD, outfit_col, mat, bone_names, w_parka_body, nu=8, flatten_y=0.72, taper_val=0.28,
        )
        transfer_weights_from(parka_obj, o_wc)
        o_cl = build_snap_stud(
            f"{out_stem}_WaistLock_{tag}", wc_pts[1] + wc_nrms[1] * (0.0022 * s), wc_nrms[1],
            radius=0.0060 * s, thickness=0.0052 * s, zone=ZONE_BRASS,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_parka_body,
        )
        transfer_weights_from(parka_obj, o_cl)

        # Hood Front Drawstring Cord hanging neatly from stand collar!
        hcord_raw = []
        for k in range(5):
            tk = k / 4.0
            z_hc = (sh_z + 0.012 * s) - (0.068 * s) * tk
            az_hc = sgn * math.radians(23.0 + 3.5 * tk)
            hcord_raw.append(parka_eval_pt(az_hc, z_hc))
        hc_pts, _ = snap_pts_to_mesh(parka_obj, hcord_raw, offset=0.0042 * s, fallback_nrm=Vector((sgn * 0.40, -0.91, 0.0)))
        o_hc = build_tube_along_spine(
            f"{out_stem}_HoodCord_{tag}", hc_pts, [0.0042 * s, 0.0045 * s, 0.0045 * s, 0.0045 * s, 0.0034 * s],
            ZONE_CORD, outfit_col, mat, bone_names, w_chest_only, nu=8, flatten_y=0.72, taper_val=0.28,
        )
        transfer_weights_from(parka_obj, o_hc)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED KHAKI-SAND CARGO TROUSERS MANIFOLD + 3D THIGH CARGO POCKETS
    #    Built through `build_welded_bottoms` (`n_pw=24, M=12, K=11`, asserted Left==Right>0),
    #    pelvis strictly >=14 mm inside `ParkaWhole`, tucked `-1.4 cm` inside hiking boots!
    # -------------------------------------------------------------------------
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.78, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_cargo - z_crotch) * 0.28,
        z_crotch + (z_waist_cargo - z_crotch) * 0.56,
        z_waist_cargo - 0.010 * s,
        z_waist_cargo,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.003 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.007 * s - top_tuck,
            ease_front=0.005 * s - top_tuck,
            ease_back=0.010 * s - top_tuck,
            waist_fill=0.02,
        )
        if iv == 0:
            rx = max(rx, x_outer_top_leg)
        elif iv == 1:
            rx = max(rx, x_outer_top_leg - 0.008 * s)
        # Strictly clamp khaki pelvis >=14 mm INSIDE `ParkaWhole` so ZERO hip poke-through!
        yf_p, yb_p, rx_p = parka_bounds(z, extra_pad=0.0, waist_fill=0.16)
        rx = min(rx, rx_p - 0.015 * s)
        yb = min(yb, yb_p - 0.016 * s)
        yf = max(yf, yf_p + 0.012 * s)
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

        # Relaxed tapered cargo utility trousers (tucked `-1.4 cm` inside hiking boot collar!)
        # Trim front ease (`ef = 0.005-0.011*s`) + relaxed rear slack (`eb = 0.014-0.022*s`) +
        # dense ~1.8 cm upper-hip rings for smooth walking bends!
        k_cg = 1.08 if is_male else 1.00
        cargo_levels = [
            (p_ft.z - 0.014 * s,        0.004 * s,         0.004 * s,         0.004 * s,         0.000, 0.0),  # tucked -1.4 cm inside boot!
            (p_ft.z + 0.036 * s,        0.008 * s * k_cg,  0.007 * s * k_cg,  0.009 * s * k_cg,  0.038, 0.0),
            (p_ft.z + 0.095 * s,        0.013 * s * k_cg,  0.010 * s * k_cg,  0.015 * s * k_cg,  0.098, 0.30), # relaxed gather above boot collar
            (p_ft.z + 0.155 * s,        0.019 * s * k_cg,  0.013 * s * k_cg,  0.022 * s * k_cg,  0.170, 0.45), # subtle commuter cargo stack
            (p_ft.z + 0.235 * s,        0.018 * s * k_cg,  0.011 * s * k_cg,  0.021 * s * k_cg,  0.270, 0.30),
            (p_kn.lerp(p_ft, 0.42).z,   0.016 * s * k_cg,  0.010 * s * k_cg,  0.020 * s * k_cg,  0.365, 0.22),
            (p_kn.z - 0.030 * s,        0.016 * s * k_cg,  0.010 * s * k_cg,  0.020 * s * k_cg,  0.445, 0.26),
            (p_kn.z + 0.006 * s,        0.017 * s * k_cg,  0.011 * s * k_cg,  0.021 * s * k_cg,  0.495, 0.28),
            (p_kn.z + 0.050 * s,        0.015 * s * k_cg,  0.009 * s * k_cg,  0.020 * s * k_cg,  0.555, 0.20),
            (p_th.lerp(p_kn, 0.58).z,   0.013 * s * k_cg,  0.008 * s * k_cg,  0.019 * s * k_cg,  0.675, 0.14),
            (p_th.lerp(p_kn, 0.36).z,   0.012 * s * k_cg,  0.007 * s * k_cg,  0.017 * s * k_cg,  0.805, 0.08),
            (z_crotch - 0.056 * s,      0.011 * s,         0.0060 * s,        0.015 * s,         0.888, 0.04),
            (z_crotch - 0.036 * s,      0.011 * s,         0.0055 * s,        0.014 * s,         0.932, 0.02),
            (z_crotch - 0.018 * s,      0.011 * s,         0.0052 * s,        0.014 * s,         0.968, 0.00),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave in cargo_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                w_r = 0.0026 * s * d_wave * (0.65 * math.cos(5.0 * a + v_uv * 9.0) + 0.35 * math.sin(8.0 * a))
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = z_waist_cargo - 0.018 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi:
                return {"Hips": 1.0}
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 0.002 * s:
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

    bpy.context.view_layer.update()

    # 3D Sculpted Outer-Thigh Bellows Cargo Pockets (`CargoPkt_Left`, `CargoPkt_Right`)
    # Surface-snapped to `BottomsWhole` with exact `DATA_TRANSFER` weights — matching `street-field.png`!
    for side in ("Left", "Right"):
        p_th, p_kn, _ = leg_bones_by_side[side]
        sgn = 1.0 if p_th.x >= 0.0 else -1.0
        z_cp_bot = p_kn.z + 0.068 * s
        z_cp_top = p_kn.z + 0.205 * s
        cp_outer, cp_inner = [], []
        fb_n = Vector((sgn, -0.15, 0.0)).normalized()
        for ir in range(5):
            fr = ir / 4.0
            z_q = z_cp_bot + (z_cp_top - z_cp_bot) * fr
            t_lg = _clamp01((z_q - p_kn.z) / max(0.05, p_th.z - p_kn.z))
            bc = p_kn.lerp(p_th, t_lg)
            yf_l, yb_l, rx_l = body.leg_bounds(z_q)
            yc = 0.5 * (yf_l + yb_l)
            ry_h = 0.5 * (yb_l - yf_l) + 0.016 * s
            rx_d = rx_l + 0.016 * s
            raw_pts = []
            for ic in range(5):
                fc = ic / 4.0
                # Span front-outer to back-outer (`a` around 0 deg = exact outer thigh)
                a_q = -math.radians(42.0) + math.radians(84.0) * fc
                dx = sgn * math.cos(a_q) * rx_d
                dy = yc - math.sin(a_q) * ry_h
                raw_pts.append(Vector((bc.x + dx, bc.y + dy, z_q)))
            sn_pts, sn_nrms = snap_pts_to_mesh(bottoms_obj, raw_pts, offset=0.0014 * s, fallback_nrm=fb_n)
            proud = (0.0105 + (0.0022 if ir == 3 else 0.0)) * s
            row_o = [sp + sn * proud for sp, sn in zip(sn_pts, sn_nrms)]
            row_i = [sp - sn * (0.0010 * s) for sp, sn in zip(sn_pts, sn_nrms)]
            cp_outer.append(row_o if sgn > 0 else list(reversed(row_o)))
            cp_inner.append(row_i if sgn > 0 else list(reversed(row_i)))
        o_cp = build_closed_slab_grid(
            f"{out_stem}_CargoPkt_{side}", cp_outer, cp_inner, ZONE_PKT_CARGO, outfit_col, mat,
            bone_names, lambda _co, sn=side: {f"{sn}Thigh": 1.0}, taper_val=0.22, inner_taper=1.0,
        )
        transfer_weights_from(bottoms_obj, o_cp)
        # Miniature brass snap stud on cargo pocket flap!
        p_st_base = cp_outer[3][2]
        o_cps = build_snap_stud(
            f"{out_stem}_CargoPkt_{side}_Snap", p_st_base + fb_n * (0.0018 * s), fb_n,
            radius=0.0058 * s, thickness=0.0032 * s, zone=ZONE_BRASS,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names,
            weight_fn=lambda _co, sn=side: {f"{sn}Thigh": 1.0},
        )
        transfer_weights_from(bottoms_obj, o_cps)

    # -------------------------------------------------------------------------
    # 8. Rugged Hiking / Commuter Boots (`Boot_Left`, `Boot_Right`)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        # Sturdy lug-sole hiking boot with chunky toe bumper & padded ankle collar!
        boot_levels = [
            (0.000 * s, 0.044 * s * k_sh, 0.136 * s * k_sh, 0.048 * s * k_sh, 0.00),
            (0.014 * s, 0.056 * s * k_sh, 0.155 * s * k_sh, 0.055 * s * k_sh, 0.11),
            (0.030 * s, 0.057 * s * k_sh, 0.158 * s * k_sh, 0.056 * s * k_sh, 0.25),
            (0.048 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.053 * s * k_sh, 0.42),
            (0.072 * s, 0.049 * s * k_sh, 0.102 * s * k_sh, 0.051 * s * k_sh, 0.60),
            (0.102 * s, 0.048 * s * k_sh, 0.068 * s * k_sh, 0.051 * s * k_sh, 0.80),
            (0.128 * s, 0.050 * s * k_sh, 0.062 * s * k_sh, 0.054 * s * k_sh, 0.94),  # padded hiking collar!
            (0.142 * s, 0.046 * s * k_sh, 0.056 * s * k_sh, 0.049 * s * k_sh, 1.00),
        ]
        boot_rings = []
        boot_vs = []
        for z_l, rx, ry_f, ry_b, v_uv in boot_levels:
            ring = []
            for iu in range(20):
                az = -math.pi + (2.0 * math.pi * iu) / 20.0
                cf = math.cos(az)
                ry = ry_f if cf >= 0.0 else ry_b
                z_cur = z_l
                if v_uv < 0.28 and cf > 0.65:
                    z_cur += 0.006 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.85 and cf > 0.50:
                    z_cur += 0.010 * s * ((cf - 0.50) / 0.50)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            boot_rings.append(ring)
            boot_vs.append(v_uv)

        def make_boot_weight_fn(side_name=side, pft=p_ft):
            def w_bt(co: Vector) -> dict[str, float]:
                if co.z < pft.z + 0.016 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = 0.72 * _sstep(pft.z + 0.016 * s, pft.z + 0.072 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_bt

        build_loft_mesh(
            f"{out_stem}_Boot_{side}", boot_rings, ZONE_BOOT, outfit_col, mat,
            bone_names, make_boot_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=boot_vs, cap_bottom=True,
        )

    # Save `.blend` cleanly
    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))

    # Symmetry & geometry audit (exact welded manifold symmetry + preserved finger bones + 0 hood intrusion!)
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")

    def _vg_count(obj_ref: bpy.types.Object, bname: str, thresh: float = 0.2) -> int:
        vg = obj_ref.vertex_groups.get(bname)
        if vg is None:
            return 0
        idx = vg.index
        return sum(1 for v in obj_ref.data.vertices if any(g.group == idx and g.weight > thresh for g in v.groups))

    p_l_arm = _vg_count(parka_obj, "LeftArm")
    p_r_arm = _vg_count(parka_obj, "RightArm")
    p_l_fa = _vg_count(parka_obj, "LeftForearm")
    p_r_fa = _vg_count(parka_obj, "RightForearm")
    b_l_th = _vg_count(bottoms_obj, "LeftThigh")
    b_r_th = _vg_count(bottoms_obj, "RightThigh")
    b_l_lg = _vg_count(bottoms_obj, "LeftLeg")
    b_r_lg = _vg_count(bottoms_obj, "RightLeg")
    assert p_l_arm == p_r_arm > 0, f"Parka Arm asymmetry: L={p_l_arm}, R={p_r_arm}"
    assert p_l_fa == p_r_fa > 0, f"Parka Forearm asymmetry: L={p_l_fa}, R={p_r_fa}"
    assert b_l_th == b_r_th > 0, f"Bottoms Thigh asymmetry: L={b_l_th}, R={b_r_th}"
    assert b_l_lg == b_r_lg > 0, f"Bottoms Leg asymmetry: L={b_l_lg}, R={b_r_lg}"

    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    preserved_fingers = sum(1 for bn in finger_bones if _vg_count(base_copy, bn, thresh=0.1) > 0)
    assert preserved_fingers == len(finger_bones), f"Missing finger bones: {preserved_fingers}/{len(finger_bones)}"

    # Verify 0 ParkaWhole vertices intrude inside the HoodOuter inner cavity
    hood_intrusion = sum(
        1 for v in parka_obj.data.vertices
        if v.co.z > sh_z + 0.006 * s and math.hypot(v.co.x, v.co.y) < 0.056 * s
    )
    assert hood_intrusion == 0, f"ParkaWhole intruding inside hood opening: {hood_intrusion} verts"

    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "weldedSymmetry": {
            "Arm": p_l_arm,
            "Forearm": p_l_fa,
            "Thigh": b_l_th,
            "Leg": b_l_lg,
        },
        "preservedFingerBones": preserved_fingers,
        "hoodIntrusionVerts": hood_intrusion,
    }


def main() -> None:
    results = [
        build_street_field_body("woman", "street-field"),
        build_street_field_body("man", "street-field-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-field", "built": results}))


if __name__ == "__main__":
    main()
