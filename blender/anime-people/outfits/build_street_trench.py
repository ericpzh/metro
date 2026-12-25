"""Dedicated Phase 2 High-Craft Authoring Script: Trench & Jeans (slot: `street-trench`).

Elevates Station Designer's `street-trench` ("Trench & jeans") adult unisex outfit to HoYoverse
Phase 2 soft-cloth quality while preserving its unmistakable warm camel-beige trench coat + crisp
ivory knit top + classic mid-indigo tailored denim jeans identity (no baked bag on torso, no hat):

  - Female (`woman`) -> `blender/anime-people/outfits/street-trench.blend` + `street-trench_atlas.png`
  - Male   (`man`)   -> `blender/anime-people/outfits/street-trench-man.blend` + `street-trench-man_atlas.png`

Craft & Technical Guarantees (all 6 Phase 2 criteria):
  1. `AnimeBodyProfile` anatomical S-curve with ribcage strictly narrower than `LeftArm.x`.
  2. Welded manifold `TrenchWhole` (`build_welded_top_with_sleeves`, 24-vert quad armholes, C-backed
     `bm.verts.layers.int`, asserted `Left == Right > 0`) & `BottomsWhole` (`build_welded_bottoms`,
     `n_pw=24, M=12, K=11`, asserted `Left == Right > 0`).
  3. Concentric bone-wrapped sleeves + 3-ring rounded deltoid domes + `2.8 cm` forearm tuck +
     `-1.4 cm` denim ankle tuck inside tailored espresso-leather ankle boots; explicit covered-bone
     culling on `BaseSkin` keeping `Head` and all 10 articulated fingers intact.
  4. `36`-seg `NeckSkin` capped at `0.88 Head`, compact ivory `InnerTop` (`0` back/armhole poke),
     double-walled single-color `TrenchInner` & collar interior (`OutlineTaper = 1.0`).
  5. Surface-snapped 3D double-breasted notched lapels, folded trench collar, right storm flap,
     back rain yoke, shoulder epaulettes, 8 horn buttons, waist belt + 4 belt loops + brass buckle
     + draping belt tail, and wrist cuff straps — all weight-transferred via `DATA_TRANSFER`.
  6. `2048x2048` soft-cloth gabardine twill & indigo denim cel atlas via `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_street_trench.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/street-trench.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-trench-man.blend
  npm run blender:export-outfit -- --outfit street-trench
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


# Preserves `street-trench.png` warm camel-sand trench + ivory knit + classic indigo denim identity!
PAL = {
    # Warm camel-sand gabardine trench coat
    "coat_lit": hex_rgb("#E1CFAF"),
    "coat_mid": hex_rgb("#CEB792"),
    "coat_shd": hex_rgb("#A88F6B"),
    "coat_deep": hex_rgb("#887050"),
    "coat_ink": hex_rgb("#433526"),
    "coat_in": hex_rgb("#E5DAC4"),  # Clean uniform warm-cream coat lining
    # Crisp ivory fine-ribbed inner knit shirt
    "inner_lit": hex_rgb("#FBF9F4"),
    "inner_mid": hex_rgb("#F2EDE3"),
    "inner_shd": hex_rgb("#DDD5C6"),
    "inner_ink": hex_rgb("#6A6053"),
    # Classic mid-indigo vintage denim jeans
    "denim_lit": hex_rgb("#6B8CB6"),
    "denim_mid": hex_rgb("#51739F"),
    "denim_shd": hex_rgb("#3A557A"),
    "denim_deep": hex_rgb("#283E5C"),
    "denim_ink": hex_rgb("#1C2B40"),
    "denim_stitch": hex_rgb("#C4A068"),
    # Dark espresso horn buttons & brushed antique brass hardware
    "btn_hi": hex_rgb("#6D4E38"),
    "btn_mid": hex_rgb("#422E21"),
    "btn_shd": hex_rgb("#261912"),
    "btn_ink": hex_rgb("#18100B"),
    "brass_hi": hex_rgb("#D2B67D"),
    "brass_mid": hex_rgb("#A88B57"),
    "brass_shd": hex_rgb("#735C35"),
    "brass_ink": hex_rgb("#352916"),
    # Tailored dark walnut-espresso leather ankle boots + trouser belt
    "boot_lit": hex_rgb("#664C3C"),
    "boot_mid": hex_rgb("#4B362A"),
    "boot_shd": hex_rgb("#32231B"),
    "boot_sole": hex_rgb("#221914"),
    "boot_gore": hex_rgb("#2A2220"),
    "boot_ink": hex_rgb("#19120E"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_COAT = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 1.00), (0.45, 0.64))
ZONE_INNER_TOP = ((0.00, 0.30), (0.34, 0.45))
ZONE_COLLAR = ((0.30, 0.52), (0.34, 0.45))
ZONE_STORM = ((0.52, 0.72), (0.34, 0.45))
ZONE_COAT_IN = ((0.72, 0.82), (0.34, 0.45))
ZONE_NECK_SKIN = ((0.82, 0.90), (0.34, 0.45))
ZONE_BELT = ((0.90, 1.00), (0.34, 0.45))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.09, 0.25))
ZONE_BOOT = ((0.00, 0.72), (0.00, 0.09))
ZONE_BUTTON = ((0.72, 0.86), (0.00, 0.09))
ZONE_BUCKLE = ((0.86, 1.00), (0.00, 0.09))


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
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder (Trench Gabardine + Indigo Denim)
# -----------------------------------------------------------------------------

def build_street_trench_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 soft-cloth gabardine trench & vintage denim cel atlas."""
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
    # ZONE 1: Trench Coat Exterior (warm camel gabardine twill + waist cinch folds + seams)
    # u=0.50 front center (open gap ~0.45..0.55), u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # v=0.00 coat hem -> v=0.55 waist belt -> v=0.72 armpit -> v=1.00 collar
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COAT)
    sub[..., :3] = PAL["coat_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft tailored gabardine form shading
    front_sheen = smoothstep(0.18, 0.88, v) * (
        (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.03, 0.16, np.abs(u - 0.63)))
    )
    back_sheen = smoothstep(0.16, 0.84, v) * (1.0 - smoothstep(0.04, 0.20, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.clip(np.maximum(front_sheen * 0.54, back_sheen * 0.44), 0.0, 1.0), PAL["coat_lit"])

    # Side underarm & under-hem subtle depth
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.095, side_dist)) * smoothstep(0.12, 0.25, v)
    blend_rgb(sub, side_ao * 0.48, PAL["coat_shd"])

    # Contact shadow band directly beneath the waist belt (v ~ 0.535) & back storm yoke (v ~ 0.73)
    belt_v = 0.545 if not is_male else 0.535
    belt_ao = (1.0 - smoothstep(0.008, 0.048, np.abs(v - belt_v))) * 0.58
    blend_rgb(sub, belt_ao, PAL["coat_shd"])
    back_u = np.minimum(u, 1.0 - u)
    yoke_ao = (1.0 - smoothstep(0.12, 0.22, back_u)) * (1.0 - smoothstep(0.005, 0.052, np.abs(v - 0.735)))
    blend_rgb(sub, yoke_ao * 0.55, PAL["coat_shd"])

    # 2. Tailored Trench Seams (princess/side seams, center-back vent seam, placket edge topstitch!)
    # Side tailoring seams at u=0.25 and u=0.75
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.68), (su, 0.36), (su, 0.02),
                        width=0.0024, ink_rgb=PAL["coat_ink"], ink_strength=0.62)
    # Center-back seam + lower back box vent slit (u near 0.00 / 1.00)
    paint_seam_line(sub, u, v, (0.004, 0.94), (0.004, 0.48), (0.004, 0.02),
                    width=0.0028, ink_rgb=PAL["coat_ink"], ink_strength=0.72)
    # Subtle back vent overlap shadow (v in [0.00, 0.24])
    vent_shd = (1.0 - smoothstep(0.004, 0.022, back_u)) * (1.0 - smoothstep(0.20, 0.26, v))
    blend_rgb(sub, vent_shd * 0.62, PAL["coat_deep"])
    # Double-breasted placket edge crisp topstitching along Right (u ~ 0.435) & Left (u ~ 0.565) openings
    for su, sgn in ((0.436, -1.0), (0.564, 1.0)):
        paint_seam_line(sub, u, v, (su, 0.92), (su, 0.48), (su, 0.02),
                        width=0.0026, ink_rgb=PAL["coat_ink"], ink_strength=0.76)
        paint_seam_line(sub, u, v, (su + sgn * 0.012, 0.90), (su + sgn * 0.012, 0.48), (su + sgn * 0.012, 0.03),
                        width=0.0018, ink_rgb=PAL["coat_ink"], ink_strength=0.45, stitch_dash_count=34)

    # Slanted welt pocket shadows on lower-hip front panels (below belt, v in [0.34, 0.46])
    for ax, ay, bx, by in [
        (0.325, 0.455, 0.375, 0.355),
        (0.675, 0.455, 0.625, 0.355),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by)), (bx, by),
                        width=0.0038, ink_rgb=PAL["coat_ink"], ink_strength=0.78)
        d_pk = _sd_segment(u, v, ax, ay, bx, by)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.015, d_pk)) * 0.45, PAL["coat_shd"])

    # 3. Authentic HoYoverse Tailored Coat Drape Folds!
    # (a) Upper chest & armpit diagonal tension creases
    paint_cel_fold(sub, u, v, (0.280, 0.68), (0.325, 0.63), (0.375, 0.58),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.74, 0.68, 0.64), highlight_tint=(1.10, 1.09, 1.07))
    paint_cel_fold(sub, u, v, (0.720, 0.68), (0.675, 0.63), (0.625, 0.58),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.74, 0.68, 0.64), highlight_tint=(1.10, 1.09, 1.07))

    # (b) Belted waist cinch pleats radiating gently UP and DOWN from the cinched waist belt!
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=belt_v + 0.012, v_top=belt_v + 0.145, num_pleats=9, phase_offset=0.3,
        shadow_strength=0.40, highlight_strength=0.28, ink_rgb=PAL["coat_ink"],
        shadow_tint=(0.76, 0.71, 0.66), highlight_tint=(1.09, 1.08, 1.06), ink_strength=0.42,
    )
    # Long flowing A-line vertical skirt flutes cascading from waist belt down to the trench hem!
    for u_fl, sgn, v_top_fl in (
        (0.39, -1.0, 0.50), (0.31, -1.0, 0.48), (0.18, 1.0, 0.50), (0.08, 1.0, 0.51),
        (0.61, 1.0, 0.50), (0.69, 1.0, 0.48), (0.82, -1.0, 0.50), (0.92, -1.0, 0.51),
    ):
        paint_cel_fold(
            sub, u, v,
            (u_fl, v_top_fl),
            (u_fl + sgn * 0.012, 0.28),
            (u_fl + sgn * 0.020, 0.04),
            shadow_width=0.026, highlight_width=0.020, ink_width=0.0022,
            shadow_side=sgn, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.52,
            ink_rgb=PAL["coat_ink"], shadow_tint=(0.74, 0.69, 0.65), highlight_tint=(1.10, 1.09, 1.07),
        )

    # Bottom trench hem double-stitched border
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.85, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.036))) * 0.48, PAL["coat_ink"])

    # Fine diagonal cotton-gabardine twill weave
    apply_soft_fabric_weave(sub, u, v, strength=0.017, weave_freq_u=210.0, weave_freq_v=170.0, fleece_mottle=0.012, seed=101)

    # =========================================================================
    # ZONE 2: Trench Sleeves (camel gabardine + elbow compression V-folds + wrist strap gather)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["coat_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.86, v)
    blend_rgb(sub, outer_hi * 0.48, PAL["coat_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.52, PAL["coat_shd"])

    # Tailored outer & underarm sleeve seams
    paint_seam_line(sub, u, v, (0.50, 0.94), (0.50, 0.50), (0.50, 0.04),
                    width=0.0024, ink_rgb=PAL["coat_ink"], ink_strength=0.45)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.minimum(u, 1.0 - u))) * 0.60, PAL["coat_ink"])

    # Soft elbow compression V-folds
    paint_cel_fold(sub, u, v, (0.08, 0.60), (0.20, 0.56), (0.35, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.74, 0.69, 0.65), highlight_tint=(1.10, 1.09, 1.07))
    paint_cel_fold(sub, u, v, (0.92, 0.60), (0.80, 0.56), (0.65, 0.51),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.74, 0.69, 0.65), highlight_tint=(1.10, 1.09, 1.07))
    # Lower forearm soft diagonal drape above the belted wrist cuff tab
    paint_cel_fold(sub, u, v, (0.22, 0.38), (0.35, 0.30), (0.48, 0.22),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.76, 0.71, 0.66), highlight_tint=(1.09, 1.08, 1.06))
    paint_cel_fold(sub, u, v, (0.78, 0.38), (0.65, 0.30), (0.52, 0.22),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["coat_ink"], shadow_tint=(0.76, 0.71, 0.66), highlight_tint=(1.09, 1.08, 1.06))

    # Gathered folds puffing softly above the cinched trench wrist strap (v ~ 0.145)
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.145, v_top=0.32, num_pleats=7, phase_offset=0.25,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=PAL["coat_ink"],
        shadow_tint=(0.74, 0.69, 0.65), highlight_tint=(1.09, 1.08, 1.06), ink_strength=0.46,
    )
    # Wrist strap shadow band & crisp cuff hem stitch
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.032, np.abs(v - 0.140))) * 0.45, PAL["coat_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.85, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.042))) * 0.50, PAL["coat_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=165.0, weave_freq_v=130.0, fleece_mottle=0.011, seed=107)

    # =========================================================================
    # ZONE 3: Ivory Fine-Ribbed Knit Inner Top (clean, luminous, delicate cel drape)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TOP)
    sub[..., :3] = PAL["inner_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.18, 0.88, v) * 0.58, PAL["inner_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.42, PAL["inner_shd"])
    # Subtle fine vertical knit ribs (gentle soft contrast so it never looks striped/noisy!)
    rib_k = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.25, 0.88, rib_k) * 0.24, PAL["inner_lit"])
    blend_rgb(sub, smoothstep(-0.25, -0.88, rib_k) * 0.22, PAL["inner_shd"])
    # Delicate bust/waist soft diagonal knit shading (clean ivory, zero horizontal bar!)
    paint_cel_fold(sub, u, v, (0.30, 0.62), (0.37, 0.56), (0.44, 0.51),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0016,
                   shadow_side=-1.0, shadow_strength=0.22, highlight_strength=0.16, ink_strength=0.22,
                   ink_rgb=PAL["inner_ink"], shadow_tint=(0.90, 0.88, 0.85), highlight_tint=(1.03, 1.03, 1.02))
    paint_cel_fold(sub, u, v, (0.70, 0.62), (0.63, 0.56), (0.56, 0.51),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0016,
                   shadow_side=1.0, shadow_strength=0.22, highlight_strength=0.16, ink_strength=0.22,
                   ink_rgb=PAL["inner_ink"], shadow_tint=(0.90, 0.88, 0.85), highlight_tint=(1.03, 1.03, 1.02))
    # Subtle ribbed crewneck collar band at top (v in [0.85, 1.00])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - 0.86))) * 0.34, PAL["inner_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.006, seed=113)

    # =========================================================================
    # ZONE 4: Folded Trench Collar & Double-Breasted Notched Lapels
    # v in [0.00..0.84] = outer camel twill face; v in [0.86..1.00] = clean uniform lining!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["coat_mid"]
    sub[..., 3] = 1.0
    in_out_col = 1.0 - smoothstep(0.845, 0.865, v)
    blend_rgb(sub, smoothstep(0.35, 0.82, v) * in_out_col * 0.56, PAL["coat_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.26, v)) * in_out_col * 0.45, PAL["coat_shd"])
    # Crisp lapel/collar edge topstitching line
    edge_col = np.minimum(np.minimum(u, 1.0 - u), v)
    blend_rgb(sub, (1.0 - smoothstep(0.016, 0.036, edge_col)) * in_out_col * 0.72, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.085))) * in_out_col * 0.45, PAL["coat_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=80.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=117)
    # Clean single-color interior wall for folded collar (v >= 0.86)
    blend_rgb(sub, smoothstep(0.850, 0.870, v), PAL["coat_in"])

    # =========================================================================
    # ZONE 5: Storm Flap, Back Rain Yoke, Epaulettes, Pocket Flaps & Cuff Straps
    # =========================================================================
    sub, u, v = zone_slice(ZONE_STORM)
    sub[..., :3] = PAL["coat_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.32, 0.90, v) * 0.56, PAL["coat_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.26, v)) * 0.48, PAL["coat_shd"])
    edge_st = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.042, edge_st)) * 0.76, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.018, np.abs(edge_st - 0.075))) * 0.45, PAL["coat_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=85.0, weave_freq_v=75.0, fleece_mottle=0.011, seed=121)

    # =========================================================================
    # ZONE 6: Clean Uniform Single-Color Trench Lining (ZERO zebra striping!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COAT_IN)
    sub[..., :3] = PAL["coat_in"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 7: Bare Anime Neck Skin (median bright alpha=1.0 cheek sample!)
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
    # ZONE 8: Trench Waist Belt & Cuff Belt Strap (clean topstitched camel gabardine!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = PAL["coat_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.38, np.abs(v - 0.54))) * 0.48, PAL["coat_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(v, 1.0 - v))) * 0.52, PAL["coat_shd"])
    # Crisp stitched belt borders along top & bottom edges (clean across full waist & back!)
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.075, np.minimum(v, 1.0 - v))) * 0.82, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.034, np.abs(v - 0.18))) * 0.52, PAL["coat_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.034, np.abs(v - 0.82))) * 0.52, PAL["coat_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=60.0, weave_freq_v=30.0, fleece_mottle=0.010, seed=129)

    # =========================================================================
    # ZONE 9: Tailored Indigo Denim Pelvis / Waistband / 5-Pocket Details
    # u=0.50 FRONT CENTER, u=0.25 RIGHT HIP, u=0.75 LEFT HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0

    # Broad denim wash sheen across upper front thighs & back seat
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["denim_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["denim_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["denim_shd"])

    # Classic denim J-stitch fly + top button + front scooped pockets + tan topstitching!
    paint_seam_line(sub, u, v, (0.50, 0.88), (0.50, 0.48), (0.50, 0.10),
                    width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.82)
    paint_seam_line(sub, u, v, (0.528, 0.84), (0.528, 0.46), (0.502, 0.34),
                    width=0.0022, ink_rgb=PAL["denim_stitch"], ink_strength=0.72)
    # Front curved scoop pockets (left & right)
    paint_seam_line(sub, u, v, (0.415, 0.84), (0.375, 0.66), (0.300, 0.58),
                    width=0.0028, ink_rgb=PAL["denim_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.585, 0.84), (0.625, 0.66), (0.700, 0.58),
                    width=0.0028, ink_rgb=PAL["denim_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.410, 0.82), (0.372, 0.64), (0.302, 0.56),
                    width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.65)
    paint_seam_line(sub, u, v, (0.590, 0.82), (0.628, 0.64), (0.698, 0.56),
                    width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.65)
    # Outer hip seams matching leg outer seam 1:1 at u=0.25 & u=0.75
    for u_h in (0.25, 0.75):
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(u - u_h))) * 0.68, PAL["denim_ink"])
    # Back yoke + patch pockets (u near 0.12 & 0.88)
    paint_seam_line(sub, u, v, (0.004, 0.88), (0.004, 0.48), (0.004, 0.08),
                    width=0.0030, ink_rgb=PAL["denim_ink"], ink_strength=0.76)
    for bpk_u in (0.115, 0.885):
        d_bpk = _sd_polygon(u, v, [
            (bpk_u - 0.062, 0.68), (bpk_u + 0.062, 0.68),
            (bpk_u + 0.056, 0.28), (bpk_u, 0.20), (bpk_u - 0.056, 0.28),
        ])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.007, np.abs(d_bpk))) * 0.75, PAL["denim_ink"])
    # Natural denim hip whiskering & crotch Y-tension cel folds!
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.71, 0.78), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.38, ink_strength=0.56,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.71, 0.78), highlight_tint=(1.16, 1.17, 1.20))
    # Denim waistband + espresso leather trouser belt + brass mini buckle at front center (v in [0.82, 0.98])!
    in_wb = smoothstep(0.82, 0.84, v)
    blend_rgb(sub, in_wb * 0.85, PAL["boot_mid"])
    blend_rgb(sub, smoothstep(0.86, 0.94, v) * in_wb * 0.42, PAL["boot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.825))) * 0.88, PAL["boot_ink"])
    # Subtle brass belt buckle right at front jeans waist (u ~ 0.50, v ~ 0.90)
    d_jb = _sd_polygon(u, v, [(0.478, 0.845), (0.522, 0.845), (0.522, 0.965), (0.478, 0.965)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_jb), PAL["brass_mid"])
    d_jb_in = _sd_polygon(u, v, [(0.486, 0.865), (0.514, 0.865), (0.514, 0.945), (0.486, 0.945)])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_jb_in), PAL["boot_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=190.0, weave_freq_v=90.0, fleece_mottle=0.018, seed=137)

    # =========================================================================
    # ZONE 10: Tailored Indigo Denim Legs (u=0.50 OUTER SEAM, u=0.75 FRONT, u=0.25 BACK, u=0/1 INSEAM)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0

    # Natural vintage indigo denim wash: bright soft fade down front thigh/knee, deep inseam & back!
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["denim_shd"])
    front_wash = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.14, 0.90, v)
    back_wash = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.16, 0.86, v)
    blend_rgb(sub, np.maximum(front_wash * 0.64, back_wash * 0.34), PAL["denim_lit"])

    # Classic denim outer seam & inseam with subtle tan topstitching
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.50))) * 0.74, PAL["denim_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(u - 0.512))) * 0.45, PAL["denim_stitch"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.74, PAL["denim_ink"])

    # Soft natural denim cel folds (upper thigh, knee creases, back-of-knee honeycombs, ankle stacks!)
    paint_cel_fold(sub, u, v, (0.94, 0.87), (0.82, 0.80), (0.68, 0.73),
                   shadow_width=0.040, highlight_width=0.030, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.36, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.71, 0.79), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.79, 0.49), (0.65, 0.46),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.70, 0.73, 0.80), highlight_tint=(1.16, 1.17, 1.20))
    paint_cel_fold(sub, u, v, (0.87, 0.43), (0.76, 0.45), (0.66, 0.47),
                   shadow_width=0.028, highlight_width=0.022, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.42,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.72, 0.75, 0.82), highlight_tint=(1.14, 1.15, 1.18))
    paint_cel_fold(sub, u, v, (0.08, 0.50), (0.24, 0.47), (0.42, 0.49),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.71, 0.79), highlight_tint=(1.15, 1.16, 1.19))
    # Subtle lower-shin stacking folds right above the ankle boot shaft!
    paint_cel_fold(sub, u, v, (0.12, 0.19), (0.50, 0.16), (0.90, 0.20),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.71, 0.79), highlight_tint=(1.15, 1.16, 1.19))

    # Tailored denim cuff hem with tan chainstitching
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, v)) * 0.85, PAL["denim_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.042))) * 0.72, PAL["denim_stitch"])

    apply_soft_fabric_weave(sub, u, v, strength=0.025, weave_freq_u=185.0, weave_freq_v=210.0, fleece_mottle=0.018, seed=149)

    # =========================================================================
    # ZONE 11: Tailored Espresso-Walnut Leather Ankle Boots (Chelsea commuter style!)
    # u=0.50 front toe/vamp, u=0.25/0.75 side Chelsea gore panels, u=0/1 heel
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOOT)
    sub[..., :3] = PAL["boot_mid"]
    sub[..., 3] = 1.0

    # Soft polished leather vamp sheen + heel depth
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.26, np.abs(u - 0.50))) * smoothstep(0.24, 0.72, v) * 0.58, PAL["boot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.20, np.minimum(u, 1.0 - u))) * 0.52, PAL["boot_shd"])

    # Stacked dark welt sole & heel block (v in [0.00, 0.22])
    in_sole = 1.0 - smoothstep(0.205, 0.225, v)
    blend_rgb(sub, in_sole, PAL["boot_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.215)), PAL["boot_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - 0.235))) * 0.65, PAL["denim_stitch"])

    # Chelsea boot side elastic gore panels (u near 0.25 & 0.75, v in [0.46, 0.94])
    for gu in (0.25, 0.75):
        d_gore = _sd_polygon(u, v, [
            (gu - 0.055, 0.95), (gu + 0.055, 0.95),
            (gu + 0.048, 0.52), (gu, 0.45), (gu - 0.048, 0.52),
        ])
        in_g = 1.0 - smoothstep(-0.003, 0.005, d_gore)
        blend_rgb(sub, in_g, PAL["boot_gore"])
        g_rib = np.cos(u * 90.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.2, 0.9, g_rib) * in_g * 0.25, PAL["boot_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(d_gore))) * 0.85, PAL["boot_ink"])

    # Subtle toe-cap seam & top ankle shaft border
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.44))) * (1.0 - smoothstep(0.14, 0.20, np.abs(u - 0.50))) * 0.65, PAL["boot_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, 1.0 - v)) * 0.85, PAL["boot_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=110.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=157)

    # =========================================================================
    # ZONE 12 & 13: Dark Tortoiseshell Horn Buttons & Brushed Antique Brass Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTON)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    r_b = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.34, r_b)) * 0.58, PAL["btn_hi"])
    blend_rgb(sub, smoothstep(0.36, 0.48, r_b) * 0.78, PAL["btn_ink"])
    # 4 tiny button thread holes
    for hx, hy in ((0.42, 0.42), (0.58, 0.42), (0.42, 0.58), (0.58, 0.58)):
        dh = np.sqrt((u - hx) ** 2 + (v - hy) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.032, 0.052, dh), PAL["btn_ink"])

    sub, u, v = zone_slice(ZONE_BUCKLE)
    sub[..., :3] = PAL["brass_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.90, v) * 0.60, PAL["brass_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.28, v)) * 0.58, PAL["brass_shd"])
    edge_bk = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, edge_bk)) * 0.75, PAL["brass_ink"])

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
    """Build a solid closed 3D cloth flap/lapel/strap from matched `[nv][nu]` outer & inner grids."""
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

    # Outer face & inner face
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

    # Perimeter rim edges (4 borders)
    for c in range(nu - 1):
        u0 = c / float(max(1, nu - 1))
        u1 = (c + 1) / float(max(1, nu - 1))
        # Bottom border r=0
        add_quad((iv[0][c], iv[0][c + 1], ov[0][c + 1], ov[0][c]),
                 (zone_uv(u0, 0.02, zone), zone_uv(u1, 0.02, zone), zone_uv(u1, 0.02, zone), zone_uv(u0, 0.02, zone)),
                 taper_val)
        # Top border r=nv-1
        add_quad((ov[nv - 1][c], ov[nv - 1][c + 1], iv[nv - 1][c + 1], iv[nv - 1][c]),
                 (zone_uv(u0, 0.98, zone), zone_uv(u1, 0.98, zone), zone_uv(u1, 0.98, zone), zone_uv(u0, 0.98, zone)),
                 taper_val)
    for r in range(nv - 1):
        v0 = r / float(max(1, nv - 1))
        v1 = (r + 1) / float(max(1, nv - 1))
        # Left border c=0
        add_quad((ov[r][0], ov[r + 1][0], iv[r + 1][0], iv[r][0]),
                 (zone_uv(0.02, v0, zone), zone_uv(0.02, v1, zone), zone_uv(0.02, v1, zone), zone_uv(0.02, v0, zone)),
                 taper_val)
        # Right border c=nu-1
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


def build_ribbon_strap(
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
    taper_val: float = 0.22,
) -> bpy.types.Object:
    """Build a crisp flat beveled belt/strap ribbon hugging surface normals."""
    rings = []
    n = len(spine)
    nu = 12
    for i in range(n):
        pt = spine[i]
        nrm = normals[i].normalized()
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((1.0, 0.0, 0.0))
        else:
            tang.normalize()
        side_ax = tang.cross(nrm)
        if side_ax.length_squared < 1e-8:
            side_ax = Vector((0.0, 0.0, 1.0))
        side_ax.normalize()
        n_ortho = side_ax.cross(tang).normalized()
        if n_ortho.dot(nrm) < 0.0:
            n_ortho = -n_ortho
        hw = half_widths[i]
        th = thicknesses[i]
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            ca, sa = math.cos(a), math.sin(a)
            sx = math.copysign(abs(ca) ** 0.55, ca) * hw
            sy = math.copysign(abs(sa) ** 0.65, sa) * th
            ring.append(pt + side_ax * sx + n_ortho * sy)
        rings.append(ring)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    verts = [[bm.verts.new(p) for p in ring] for ring in rings]
    nv = len(rings)
    for iv in range(nv - 1):
        u0 = iv / float(max(1, nv - 1))
        u1 = (iv + 1) / float(max(1, nv - 1))
        for iu in range(nu):
            niu = (iu + 1) % nu
            v0 = 0.5 + 0.48 * math.cos(2.0 * math.pi * iu / float(nu))
            v1 = 0.5 + 0.48 * math.cos(2.0 * math.pi * niu / float(nu))
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            for loop, uv in zip(f.loops, (zone_uv(u0, v0, zone), zone_uv(u0, v1, zone), zone_uv(u1, v1, zone), zone_uv(u1, v0, zone))):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)
    for end_idx, rev in ((0, True), (nv - 1, False)):
        c_pos = sum(rings[end_idx], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        u_e = 0.02 if end_idx == 0 else 0.98
        for iu in range(nu):
            niu = (iu + 1) % nu
            tri = (verts[end_idx][niu], verts[end_idx][iu], vc) if rev else (verts[end_idx][iu], verts[end_idx][niu], vc)
            f = bm.faces.new(tri)
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(u_e, 0.50, zone)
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
) -> bpy.types.Object:
    """Build a crisp beveled 3D tortoiseshell coat button oriented flush on the trench panel."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    r_ax = ref.cross(n_ax).normalized()
    u_ax = n_ax.cross(r_ax).normalized()

    n_seg = 12
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    fc = bm.verts.new(center + n_ax * (thickness * 0.65))
    bc = bm.verts.new(center - n_ax * (thickness * 0.35))
    fr, br, uvs = [], [], []
    for i in range(n_seg):
        a = 2.0 * math.pi * i / float(n_seg)
        ca, sa = math.cos(a), math.sin(a)
        p = center + r_ax * (ca * radius) + u_ax * (sa * radius)
        fr.append(bm.verts.new(p + n_ax * (thickness * 0.38)))
        br.append(bm.verts.new(p - n_ax * (thickness * 0.35)))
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
                lp[taper_layer].uv = (1.0, 0.72)
        f3 = bm.faces.new((fr[ni], fr[i], br[i], br[ni]))
        for lp, uv in zip(f3.loops, (uv1, uv0, uv0, uv1)):
            lp[uv_layer].uv = uv
            lp[taper_layer].uv = (1.0, 0.72)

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


def build_buckle_frame(
    name: str,
    center: Vector,
    normal: Vector,
    up_hint: Vector,
    half_w: float,
    half_h: float,
    bar_t: float,
    depth: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
) -> bpy.types.Object:
    """Build a crisp hollow rectangular brushed-brass trench belt buckle frame + center prong."""
    n_ax = normal.normalized()
    u_ax = (up_hint - n_ax * up_hint.dot(n_ax))
    u_ax = u_ax.normalized() if u_ax.length_squared > 1e-8 else Vector((0.0, 0.0, 1.0))
    r_ax = u_ax.cross(n_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    def add_box(cx: float, cy: float, hx: float, hy: float, hz: float):
        corners = []
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                for sz in (-1.0, 1.0):
                    p = center + r_ax * (cx + sx * hx) + u_ax * (cy + sy * hy) + n_ax * (sz * hz)
                    corners.append(bm.verts.new(p))
        # 6 box faces (indices: 0:---, 1:--+, 2:-+-, 3:-++, 4:+--, 5:+-+, 6:++-, 7:+++)
        faces_idx = [
            (1, 5, 7, 3),  # +n front
            (0, 2, 6, 4),  # -n back
            (2, 3, 7, 6),  # +u top
            (0, 4, 5, 1),  # -u bottom
            (4, 6, 7, 5),  # +r right
            (0, 1, 3, 2),  # -r left
        ]
        for fi in faces_idx:
            f = bm.faces.new([corners[k] for k in fi])
            for lp, uv in zip(f.loops, (zone_uv(0.15, 0.15, zone), zone_uv(0.85, 0.15, zone), zone_uv(0.85, 0.85, zone), zone_uv(0.15, 0.85, zone))):
                lp[uv_layer].uv = uv
                lp[taper_layer].uv = (1.0, 0.78)

    # Top bar, bottom bar, left bar, right bar, center prong bar
    add_box(0.0, half_h - bar_t * 0.5, half_w, bar_t * 0.5, depth * 0.5)
    add_box(0.0, -(half_h - bar_t * 0.5), half_w, bar_t * 0.5, depth * 0.5)
    add_box(-(half_w - bar_t * 0.5), 0.0, bar_t * 0.5, half_h, depth * 0.5)
    add_box(half_w - bar_t * 0.5, 0.0, bar_t * 0.5, half_h, depth * 0.5)
    add_box(0.0, 0.0, bar_t * 0.38, half_h - bar_t * 0.4, depth * 0.38)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    assign_weights(obj, bone_names, weight_fn)
    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for Trench & Jeans (`street-trench`, Female & Male)
# -----------------------------------------------------------------------------

def build_street_trench_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-trench"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_trench_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-trench"),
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

    # Key vertical landmarks matching `street-trench.png`'s dramatic flowing below-knee trench silhouette!
    z_crotch = p_th_l.z - 0.088 * s
    z_waist_jeans = hips_z + (0.068 if not is_male else 0.056) * s
    z_belt_trench = hips_z + (0.088 if not is_male else 0.072) * s
    z_coat_hem = p_kn_l.z - (0.105 if not is_male else 0.085) * s  # Graceful mid-shin trench length!

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_coat_body(co: Vector) -> dict[str, float]:
        return skirt_contact_weights(
            co, hips_z=hips_z, z_hem=z_coat_hem, s=s,
            chest_z=chest_z, z_waist_anchor=hips_z + 0.008 * s, max_drop=0.96,
            fb_half_span=0.045, ramp_len=0.14,
        )

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.10 * _sstep(neck_z + 0.004 * s, neck_z + 0.032 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody with explicit covered-bone culling, UVs u *= 0.5)
    # Keeps ONLY Head (head + ears) + Wrists/10 articulated fingers + 2.8 cm forearm tuck!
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
    # 3. Compact Ivory Fine-Ribbed Knit Inner Top (strictly inside TrenchWhole, 0 back/armhole poke!)
    # Tucks cleanly into the high-waisted blue jeans at `z_waist_jeans - 0.018*s`,
    # with a crisp 48-seg rolled crewneck/mock-neck standing +4 mm outside NeckSkin!
    # -------------------------------------------------------------------------
    def coat_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.18) -> tuple[float, float, float]:
        """Draped trench coat `(y_front, y_back, rx)` preserving anatomical S-curve + belted waist + A-line flare!"""
        ease_x = (0.015 if not is_male else 0.015) * s + extra_pad
        ease_f = (0.017 if not is_male else 0.018) * s + extra_pad
        ease_b = (0.019 if not is_male else 0.020) * s + extra_pad
        yf, yb, rx = body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)
        # Gentle tailored belted waist cinch centered right at `z_belt_trench` (never narrower than hips!)
        cinch_env = math.exp(-((z - z_belt_trench) / (0.055 * s)) ** 2)
        cinch_amt = (0.004 if not is_male else 0.003) * s * cinch_env
        rx -= cinch_amt
        yf += cinch_amt * 0.35
        yb -= cinch_amt * 0.35
        # Graceful tailored A-line trench coat skirt flaring smoothly starting RIGHT BELOW the waist belt
        # with generous front/outer thigh clearance so advancing legs stride cleanly during Medium walk!
        if z < z_belt_trench:
            t_fl = _sstep(z_belt_trench, z_coat_hem, z)
            t_hip = _sstep(z_belt_trench, hips_z - 0.03 * s, z)
            rx_hip_min = (0.160 if not is_male else 0.180) * s
            yb_hip_min = (0.138 if not is_male else 0.146) * s
            yf_hip_min = -(0.130 if not is_male else 0.148) * s
            rx = max(rx, rx + (rx_hip_min - rx) * t_hip * 0.80)
            rx = max(rx, rx_hip_min * (0.86 + 0.14 * t_hip) + (0.104 if not is_male else 0.112) * s * (t_fl ** 0.96))
            yf = min(yf, yf_hip_min * (0.88 + 0.12 * t_hip) - (0.080 if not is_male else 0.092) * s * (t_fl ** 0.96))
            yb = max(yb, yb_hip_min * (0.88 + 0.12 * t_hip) + (0.068 if not is_male else 0.064) * s * (t_fl ** 0.98))
        return (yf, yb, rx)

    z_inner_bot = z_waist_jeans - 0.016 * s
    z_inner_top = neck_z + 0.004 * s
    z_in_sh = sh_z - 0.026 * s
    inner_v_specs = [
        (0.00, z_inner_bot,                                          -0.004 * s, -0.002 * s, -0.004 * s, 0),  # tucked cleanly inside denim waistband!
        (0.08, z_waist_jeans + 0.002 * s,                             0.001 * s,  0.005 * s,  0.001 * s, 0),
        (0.24, z_waist_jeans + (z_in_sh - z_waist_jeans) * 0.22,      0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.42, z_waist_jeans + (z_in_sh - z_waist_jeans) * 0.48,      0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.60, z_waist_jeans + (z_in_sh - z_waist_jeans) * 0.74,      0.002 * s,  0.007 * s,  0.002 * s, 0),
        (0.76, z_in_sh,                                               0.000 * s,  0.006 * s,  0.000 * s, 0),
        (0.87, neck_z - 0.022 * s,                                    0.000 * s,  0.003 * s,  0.000 * s, 0),
        (0.93, z_inner_top - 0.004 * s,                               0.0,        0.0,        0.0,       1),
        (0.97, z_inner_top,                                           0.0,        0.0,        0.0,       2),
        (1.00, z_inner_top - 0.004 * s,                               0.0,        0.0,        0.0,       3),
    ]
    n_iu = 48
    inner_rings = []
    inner_vs = []
    for v_uv, z_in, ex, ef, eb, rim_mode in inner_v_specs:
        ring = []
        for iu in range(n_iu):
            az = -math.pi + 2.0 * math.pi * iu / float(n_iu)
            cf = math.cos(az)
            if rim_mode == 1:
                rx, yf, yb = nk_r * 1.15, -nk_r * 1.12, nk_r * 1.06
            elif rim_mode == 2:
                rx, yf, yb = nk_r * 1.13, -nk_r * 1.10, nk_r * 1.04
            elif rim_mode == 3:
                rx, yf, yb = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
            else:
                yf, yb, rx = body.torso_draped(z_in, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=0.04)
                # Strictly inset >=16 mm inside coat & compactly clear of armholes/back (Criterion #4: rx <= 0.068*s woman!)
                yf_c, yb_c, rx_c = coat_bounds(z_in, extra_pad=0.0, waist_fill=0.14)
                rx_cap = (0.066 if not is_male else 0.080) * s if v_uv >= 0.35 else (rx_c - 0.018 * s)
                rx = min(rx, rx_cap, rx_c - 0.018 * s)
                yb = min(yb, yb_c - 0.018 * s, (0.060 if not is_male else 0.070) * s if v_uv >= 0.35 else yb_c - 0.018 * s)
                # Tuck cleanly inside jeans waistband at very bottom
                if v_uv < 0.08:
                    yf = max(yf, yf_c + 0.014 * s)
                    rx = min(rx, rx_c - 0.018 * s)
                else:
                    yf = max(yf, yf_c + 0.008 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.011 * s * (max(0.0, cf) ** 1.6) * (v_uv ** 1.5) if rim_mode > 0 else 0.0
            ring.append(Vector((x_p, y_p, z_in - scoop)))
        inner_rings.append(ring)
        inner_vs.append(v_uv)
    build_loft_mesh(
        f"{out_stem}_InnerTop", inner_rings, ZONE_INNER_TOP, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=inner_vs,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED OPEN-FRONT DOUBLE-BREASTED TRENCH COAT + SLEEVES
    #    Built through `build_welded_top_with_sleeves` (24-vert quad armholes,
    #    C-backed `bm.verts.layers.int`, asserted `Left == Right > 0` symmetry!).
    # -------------------------------------------------------------------------
    n_u = 48

    def z_lerp_lower(f: float) -> float:
        return z_coat_hem + (z_belt_trench - z_coat_hem) * f

    def z_lerp_upper(f: float) -> float:
        return z_belt_trench + ((sh_z - 0.088 * s) - z_belt_trench) * f

    # Rows 10..14 (4 steps) x 8 cols -> 24-vert armhole matching 24-seg sleeves 1-to-1!
    v_levels = [
        (0.000, z_coat_hem + 0.005 * s,   -0.006 * s, 0.0, 0.0, 0.08),  # 0 inward hem return
        (0.008, z_coat_hem,               0.004 * s,  0.4, 0.4, 0.10),  # 1 coat bottom hem
        (0.110, z_lerp_lower(0.18),       0.004 * s,  0.5, 0.5, 0.12),  # 2 lower shin
        (0.215, z_lerp_lower(0.36),       0.004 * s,  0.5, 0.5, 0.14),  # 3 knee level
        (0.320, z_lerp_lower(0.55),       0.003 * s,  0.4, 0.4, 0.15),  # 4 mid thigh
        (0.425, z_lerp_lower(0.75),       0.003 * s,  0.3, 0.3, 0.15),  # 5 upper thigh / hip
        (0.510, z_lerp_lower(0.92),       0.002 * s,  0.2, 0.2, 0.12),  # 6 just below waist belt
        (0.545, z_belt_trench,            0.001 * s,  0.1, 0.1, 0.10),  # 7 cinched trench waist belt!
        (0.595, z_lerp_upper(0.35),       0.003 * s,  0.15, 0.15, 0.15), # 8 upper waist / ribcage
        (0.625, z_lerp_upper(0.75),       0.002 * s,  0.05, 0.10, 0.15), # 9 below armpit
        (0.640, sh_z - 0.088 * s,         0.002 * s,  0.0, 0.08, 0.14), # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,         0.002 * s,  0.0, 0.0, 0.12),  # 11
        (0.820, sh_z - 0.004 * s,         0.001 * s,  0.0, 0.0, 0.08),  # 12
        (0.895, sh_z + 0.016 * s,         0.000 * s,  0.0, 0.0, 0.05),  # 13
        (0.955, sh_z + 0.034 * s,         -0.001 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top
        (0.985, neck_z - 0.008 * s,       -0.002 * s, 0.0, 0.0, 0.00),  # 15 collar seam base
        (1.000, neck_z - 0.016 * s,       -0.004 * s, 0.0, 0.0, 0.00),  # 16 hidden return inside collar
    ]

    # Open-front trench silhouette: crisp straight upper lapels opening gracefully into a flowing A-line front split!
    def eval_trench_col_az(iu: int, v_uv: float) -> tuple[float, float]:
        """Return (az, inward_lip_offset). Columns 21 & 27 are front placket edges; 22 & 26 are inward lips."""
        if not is_male:
            # Slightly wider dramatic sweep at lower hem (`44 deg`) narrowing cleanly to `19 deg` at collarbone
            az_open = math.radians(44.0 - 22.0 * _sstep(0.05, 0.56, v_uv) - 3.0 * _sstep(0.56, 0.94, v_uv))
        else:
            az_open = math.radians(48.0 - 26.0 * _sstep(0.05, 0.56, v_uv) - 3.0 * _sstep(0.56, 0.94, v_uv))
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
        yf, yb, rx = coat_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if v_uv >= 0.97:
            rx = min(rx, 0.088 * s if not is_male else 0.098 * s)
            yf = max(yf, -0.086 * s if not is_male else -0.094 * s)
            yb = min(yb, 0.084 * s if not is_male else 0.092 * s)
        ring = []
        for iu in range(n_u):
            az, lip_in = eval_trench_col_az(iu, v_uv)
            # Soft flowing tailored trench flutes below waist!
            w_mod = (
                0.0042 * s * wave_amt * (0.65 * math.cos(6.0 * az + 0.3) + 0.35 * math.sin(10.0 * az))
                + 0.0022 * s * drape_amt * math.sin(4.0 * az + v_uv * 7.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod + lip_in, yb + w_mod, rx + w_mod - lip_in * 0.45)
            z_cur = z_ring
            if v_uv < 0.12:
                z_cur -= max(0.0, -math.cos(az)) * 0.007 * s * (1.0 - v_uv / 0.12)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric tailored trench sleeves (snug cuffed wrist -> slight taper -> 3-ring rounded deltoid dome!)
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
        # Concentric tailored trench sleeve: snug wrist cuff cinched by wrist strap (~0.029-0.032 m)
        # with gentle blouson gather above strap (~0.045-0.048 m), flowing cleanly into 3-ring deltoid dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.029 * s * k_m, 0.014, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.031 * s * k_m, 0.088, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.820), 0.032 * s * k_m, 0.145, 0.0, 0.0, None),  # cinched under wrist strap!
            (p_el.lerp(p_wr, 0.775), 0.041 * s * k_m, 0.185, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.700), 0.046 * s * k_m, 0.250, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.590), 0.047 * s * k_m, 0.330, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.450), 0.046 * s * k_m, 0.415, 0.3, 0.2, None),
            (p_el.lerp(p_wr, 0.280), 0.044 * s * k_m, 0.495, 0.2, 0.2, None),
            (p_el.lerp(p_wr, 0.120), 0.044 * s * k_m, 0.555, 0.15, 0.15, None),
            (p_el,                   0.044 * s * k_m, 0.605, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.720), 0.044 * s * k_m, 0.680, 0.1, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.045 * s * k_m, 0.755, 0.0, 0.08, None),
            (p_sh.lerp(p_el, 0.280), 0.047 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.048 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.049 * s * k_m, 0.946, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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

    def w_trench_whole(co: Vector, region: str) -> dict[str, float]:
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
        f"{out_stem}_TrenchWhole",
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
        weight_fn=w_trench_whole,
        taper_val=0.0,
    )

    # Open the center-front trench gap symmetrically (`iu in [22, 26)`) while keeping the
    # inward-turned placket thickness lips (`iu=22` and `iu=26`) & 100% of welded sleeves!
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
                for loop in f.loops:
                    loop[tp_c_l].uv = (1.0, 0.0)
    bmesh.ops.delete(bm_c, geom=del_front_faces, context="FACES")
    bm_c.to_mesh(coat_obj.data)
    bm_c.free()
    coat_obj.data.update()

    # Clean single-color double-walled trench coat interior (`OutlineTaper = 1.0`, inset 11 mm from outer shell!)
    inner_cols = list(range(26, n_u)) + list(range(0, 23))
    in_coat_rings = []
    for iv in range(1, 10):
        ring = []
        for iu in inner_cols:
            p_out = torso_rings[iv][iu]
            if iu in (22, 26):
                ring.append(p_out + Vector((0.0, 0.0, 0.006 * s if iv == 1 else 0.0)))
            else:
                rad_xy = Vector((p_out.x, p_out.y, 0.0))
                in_dir = rad_xy.normalized() if rad_xy.length > 1e-4 else Vector((0.0, 1.0, 0.0))
                z_lift = 0.008 * s if iv == 1 else (0.004 * s if iv == 2 else 0.0)
                ring.append(p_out - in_dir * (0.011 * s) + Vector((0.0, 0.0, z_lift)))
        in_coat_rings.append(ring)
    build_loft_mesh(
        f"{out_stem}_TrenchInner", in_coat_rings, ZONE_COAT_IN, outfit_col, mat,
        bone_names, w_coat_body, closed_u=False, taper_val=1.0, flip_normals=True,
    )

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
    # 5. Signature Trench Coat Tailoring:
    #    - 5A. Double-Walled Folded Trench Collar (`OutlineTaper = 1.0` on inner wall!)
    #    - 5B. Crisp 3D Double-Breasted Notched Lapels (surface-snapped + DATA_TRANSFER!)
    #    - 5C. Right-Chest Storm Flap (Gun Flap) & Back Rain Yoke (surface-snapped!)
    #    - 5D. Shoulder Epaulettes + Miniature Horn Buttons (surface-snapped!)
    #    - 5E. Waist Belt + 4 Belt Loops + Antique Brass Buckle + Hanging Belt Tail!
    #    - 5F. 8 Double-Breasted Horn Buttons + Slanted Pocket Flaps + Wrist Cuff Straps!
    # -------------------------------------------------------------------------

    # 5A. Double-Walled Folded Trench Collar wrapping cleanly from Right lapel notch around back to Left!
    col_specs = [
        # (v_uv, z_front, z_side, z_back, rx, yf, yb)
        (0.00, sh_z + 0.008 * s, sh_z + 0.022 * s, sh_z + 0.006 * s, 0.100 * s, -0.094 * s, 0.098 * s),  # outer leaf bottom tip
        (0.28, sh_z + 0.022 * s, sh_z + 0.036 * s, sh_z + 0.022 * s, 0.093 * s, -0.088 * s, 0.094 * s),  # outer leaf mid
        (0.58, neck_z + 0.010 * s, neck_z + 0.020 * s, neck_z + 0.022 * s, 0.072 * s, -0.070 * s, 0.074 * s),  # collar stand crest
        (0.78, neck_z + 0.018 * s, neck_z + 0.026 * s, neck_z + 0.030 * s, 0.062 * s, -0.060 * s, 0.064 * s),  # top roll over
        (0.88, neck_z + 0.010 * s, neck_z + 0.016 * s, neck_z + 0.020 * s, 0.054 * s, -0.054 * s, 0.056 * s),  # inner wall top
        (1.00, sh_z + 0.014 * s, sh_z + 0.020 * s, sh_z + 0.016 * s, 0.054 * s, -0.054 * s, 0.056 * s),  # inner wall base
    ]
    k_col_m = 1.12 if is_male else 1.00
    col_rings = []
    col_vs = []
    n_col_u = 28
    # Open at the front neck (`az` from +24 deg around back to +336 deg)
    az_col_start = math.radians(24.0)
    az_col_end = 2.0 * math.pi - math.radians(24.0)
    for v_uv, zf, zs, zb, rx_c, yf_c, yb_c in col_specs:
        ring = []
        for iu in range(n_col_u):
            fu = iu / float(n_col_u - 1)
            az = az_col_start + (az_col_end - az_col_start) * fu
            cf = math.cos(az)
            if cf >= 0.0:
                z_cur = zf * cf + zs * (1.0 - cf)
            else:
                cb = -cf
                z_cur = zb * cb + zs * (1.0 - cb)
            x_p, y_p = body.eval_torso_xy(az, yf_c * k_col_m, yb_c * k_col_m, rx_c * k_col_m)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)
    col_obj = build_loft_mesh(
        f"{out_stem}_TrenchCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=False, taper_val=0.0, v_coords=col_vs,
    )
    # Suppress inverted-hull outline on inner collar wall (`v_uv >= 0.86`)
    uv0_cl = col_obj.data.uv_layers.get("UVMap")
    uv1_cl = col_obj.data.uv_layers.get("OutlineTaper")
    if uv0_cl is not None and uv1_cl is not None:
        v_cl_min, v_cl_max = ZONE_COLLAR[1]
        v_cl_cut = v_cl_min + (v_cl_max - v_cl_min) * (0.008 + 0.984 * 0.855)
        for poly in col_obj.data.polygons:
            if max(uv0_cl.data[li].uv.y for li in poly.loop_indices) >= v_cl_cut:
                for li in poly.loop_indices:
                    uv1_cl.data[li].uv = (1.0, 0.0)

    # 5B. Crisp 3D Double-Breasted Notched Lapels (`Lapel_L`, `Lapel_R`) snapped onto TrenchWhole!
    # Stops cleanly ABOVE the waist belt (`z_belt_trench + 0.072*s`) so upper buttons & belt shine cleanly!
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        z_lap_bot = z_belt_trench + 0.072 * s
        z_lap_top = sh_z + 0.022 * s
        lap_outer = []
        lap_inner = []
        for ir in range(7):
            fr = ir / 6.0
            z_l = z_lap_bot + (z_lap_top - z_lap_bot) * fr
            # Iconic notched trench lapel: crisp wide peak at mid-upper chest, sharp notch near collarbone!
            if fr < 0.68:
                w_deg = 5.0 + 25.0 * (fr / 0.68) ** 0.82
            elif fr < 0.84:
                w_deg = 30.0 - 12.0 * ((fr - 0.68) / 0.16)
            else:
                w_deg = 18.0 - 6.0 * ((fr - 0.84) / 0.16)
            az_in = sgn * math.radians(19.5 if not is_male else 18.0)
            az_out = sgn * (math.radians(19.5 if not is_male else 18.0) + math.radians(w_deg))
            yf_r, yb_r, rx_r = coat_bounds(z_l, extra_pad=0.004 * s, waist_fill=0.14)
            raw_pts = []
            for ic in range(4):
                fc = ic / 3.0
                az_cur = az_in + (az_out - az_in) * fc
                x_p, y_p = body.eval_torso_xy(az_cur, yf_r, yb_r, rx_r)
                raw_pts.append(Vector((x_p, y_p, z_l)))
            fb_nrm = Vector((sgn * 0.32, -0.95, 0.08)).normalized()
            sn_pts, sn_nrms = snap_pts_to_mesh(coat_obj, raw_pts, offset=0.0022 * s, fallback_nrm=fb_nrm)
            row_o, row_i = [], []
            for ic, (sp, sn) in enumerate(zip(sn_pts, sn_nrms)):
                fc = ic / 3.0
                lift = (0.0046 + 0.0036 * math.sin(fc * math.pi * 0.85)) * s
                row_o.append(sp + sn * lift)
                row_i.append(sp - sn * (0.0008 * s))
            lap_outer.append(row_o if sgn > 0 else list(reversed(row_o)))
            lap_inner.append(row_i if sgn > 0 else list(reversed(row_i)))
        o_lap = build_closed_slab_grid(
            f"{out_stem}_Lapel_{tag}", lap_outer, lap_inner, ZONE_COLLAR, outfit_col, mat,
            bone_names, w_chest_only, taper_val=0.18, inner_taper=1.0,
        )
        transfer_weights_from(coat_obj, o_lap)

    # 5C. Classic Asymmetric Right-Chest Storm Flap (Gun Flap) + Smooth Curved Back Rain Yoke!
    z_sf_bot = max(chest_z + 0.022 * s, z_belt_trench + 0.072 * s)
    z_sf_top = sh_z + 0.014 * s
    sf_outer, sf_inner = [], []
    for ir in range(5):
        fr = ir / 4.0
        z_f = z_sf_bot + (z_sf_top - z_sf_bot) * fr
        az_a = -math.radians(24.0 + 4.0 * (1.0 - fr))
        az_b = -math.radians(52.0 + 14.0 * fr)
        yf_f, yb_f, rx_f = coat_bounds(z_f, extra_pad=0.003 * s, waist_fill=0.14)
        raw_pts = [Vector((*body.eval_torso_xy(az_a + (az_b - az_a) * (ic / 4.0), yf_f, yb_f, rx_f), z_f)) for ic in range(5)]
        sn_pts, sn_nrms = snap_pts_to_mesh(coat_obj, raw_pts, offset=0.0018 * s, fallback_nrm=Vector((-0.45, -0.88, 0.15)))
        lift = (0.0050 * (1.0 - 0.55 * fr)) * s
        sf_outer.append([sp + sn * lift for sp, sn in zip(sn_pts, sn_nrms)])
        sf_inner.append([sp - sn * (0.0006 * s) for sp, sn in zip(sn_pts, sn_nrms)])
    o_sf = build_closed_slab_grid(
        f"{out_stem}_StormFlap_R", sf_outer, sf_inner, ZONE_STORM, outfit_col, mat,
        bone_names, w_chest_only, taper_val=0.22, inner_taper=1.0,
    )
    transfer_weights_from(coat_obj, o_sf)

    # Classic Smooth Curved Back Rain Yoke (Storm Shield across upper back shoulder blades!)
    z_by_bot = sh_z - (0.118 if not is_male else 0.132) * s
    z_by_top = sh_z + 0.018 * s
    by_outer, by_inner = [], []
    for ir in range(6):
        fr = ir / 5.0
        z_y = z_by_bot + (z_by_top - z_by_bot) * fr
        # Smooth rounded arch tapering gently toward collar at top so corners never pinch!
        az_span = math.radians(52.0 + 6.0 * math.sin(fr * math.pi))
        yf_y, yb_y, rx_y = coat_bounds(z_y, extra_pad=0.003 * s, waist_fill=0.14)
        raw_pts = []
        for ic in range(11):
            fc = ic / 10.0
            az_cur = math.pi - az_span + 2.0 * az_span * fc
            z_dip = -0.014 * s * (1.0 - fr) * (math.sin(fc * math.pi) ** 1.4)
            x_p, y_p = body.eval_torso_xy(az_cur, yf_y, yb_y, rx_y)
            raw_pts.append(Vector((x_p, y_p, z_y + z_dip)))
        sn_pts, sn_nrms = snap_pts_to_mesh(coat_obj, raw_pts, offset=0.0018 * s, fallback_nrm=Vector((0.0, 1.0, 0.12)))
        lift = (0.0058 * (1.0 - 0.65 * fr)) * s
        by_outer.append([sp + sn * lift for sp, sn in zip(sn_pts, sn_nrms)])
        by_inner.append([sp - sn * (0.0006 * s) for sp, sn in zip(sn_pts, sn_nrms)])
    o_by = build_closed_slab_grid(
        f"{out_stem}_BackRainYoke", by_outer, by_inner, ZONE_STORM, outfit_col, mat,
        bone_names, w_chest_only, taper_val=0.22, inner_taper=1.0,
    )
    transfer_weights_from(coat_obj, o_by)

    # 5D. Shoulder Epaulettes (`Epaulette_L`, `Epaulette_R`) + Miniature Horn Buttons!
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        p_sh_s = bone_pos(arm, f"{'Left' if sgn > 0 else 'Right'}Arm")
        ep_raw = []
        for k in range(5):
            tk = k / 4.0
            x_e = sgn * ((0.068 if not is_male else 0.078) * s + (abs(p_sh_s.x) - (0.056 if not is_male else 0.064) * s) * tk)
            z_e = sh_z + (0.036 - 0.022 * tk) * s
            ep_raw.append(Vector((x_e, 0.006 * s, z_e)))
        ep_pts, ep_nrms = snap_pts_to_mesh(coat_obj, ep_raw, offset=0.0038 * s, fallback_nrm=Vector((sgn * 0.25, 0.0, 0.96)))
        o_ep = build_ribbon_strap(
            f"{out_stem}_Epaulette_{tag}",
            ep_pts, ep_nrms,
            half_widths=[0.011 * s, 0.013 * s, 0.014 * s, 0.014 * s, 0.013 * s],
            thicknesses=[0.0032 * s] * 5,
            zone=ZONE_STORM, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
            weight_fn=w_chest_only, taper_val=0.25,
        )
        transfer_weights_from(coat_obj, o_ep)
        o_eb = build_button_disc(
            f"{out_stem}_EpBtn_{tag}", ep_pts[0] + ep_nrms[0] * (0.0036 * s), ep_nrms[0],
            radius=0.0055 * s, thickness=0.0030 * s, zone=ZONE_BUTTON,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_chest_only,
        )
        transfer_weights_from(coat_obj, o_eb)

    # 5E. Continuous Surface-Snapped Waist Belt + 4 Belt Loops + Prominent Brass Buckle + Hanging Belt Tail!
    az_b_open = math.radians(22.0 if not is_male else 20.0)
    n_belt = 29
    yf_b, yb_b, rx_b = coat_bounds(z_belt_trench, extra_pad=0.004 * s, waist_fill=0.10)
    belt_raw = []
    belt_fb_nrms = []
    for k in range(n_belt):
        fk = k / float(n_belt - 1)
        az_k = az_b_open + (2.0 * math.pi - 2.0 * az_b_open) * fk
        x_p, y_p = body.eval_torso_xy(az_k, yf_b, yb_b, rx_b)
        belt_raw.append(Vector((x_p, y_p, z_belt_trench)))
        belt_fb_nrms.append(Vector((math.sin(az_k), -math.cos(az_k), 0.0)).normalized())
    belt_pts, belt_nrms = [], []
    for pt_r, fn_r in zip(belt_raw, belt_fb_nrms):
        sp, sn = snap_pts_to_mesh(coat_obj, [pt_r], offset=0.0052 * s, fallback_nrm=fn_r)
        belt_pts.append(sp[0])
        belt_nrms.append(sn[0])
    o_belt = build_ribbon_strap(
        f"{out_stem}_WaistBelt",
        belt_pts, belt_nrms,
        half_widths=[0.0175 * s] * n_belt,
        thicknesses=[0.0046 * s] * n_belt,
        zone=ZONE_BELT, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
        weight_fn=w_torso, taper_val=0.18,
    )
    transfer_weights_from(coat_obj, o_belt)

    # 4 Sculpted Vertical Belt Loops holding the waist belt crisply at Front-L, Front-R, Back-L, Back-R!
    for l_tag, az_lp in (
        ("FL", math.radians(54.0)),
        ("FR", -math.radians(54.0)),
        ("BL", math.radians(142.0)),
        ("BR", -math.radians(142.0)),
    ):
        lp_raw = []
        fb_l = Vector((math.sin(az_lp), -math.cos(az_lp), 0.0)).normalized()
        for dz in (-0.024 * s, -0.011 * s, 0.0, 0.011 * s, 0.024 * s):
            x_p, y_p = body.eval_torso_xy(az_lp, yf_b, yb_b, rx_b)
            lp_raw.append(Vector((x_p, y_p, z_belt_trench + dz)))
        lp_pts, lp_nrms = snap_pts_to_mesh(coat_obj, lp_raw, offset=0.0090 * s, fallback_nrm=fb_l)
        lp_pts[0] -= lp_nrms[0] * (0.0055 * s)
        lp_pts[-1] -= lp_nrms[-1] * (0.0055 * s)
        o_lp = build_ribbon_strap(
            f"{out_stem}_BeltLoop_{l_tag}",
            lp_pts, lp_nrms,
            half_widths=[0.0055 * s] * 5,
            thicknesses=[0.0028 * s] * 5,
            zone=ZONE_STORM, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
            weight_fn=w_torso, taper_val=0.30,
        )
        transfer_weights_from(coat_obj, o_lp)

    # Prominent Brushed Antique Brass Buckle Frame seated cleanly proud on the Right-Front Belt End!
    bk_center = belt_pts[-2].lerp(belt_pts[-1], 0.65) + belt_nrms[-1] * (0.0042 * s)
    bk_nrm = Vector((-0.25, -0.97, 0.0)).normalized()
    o_bk = build_buckle_frame(
        f"{out_stem}_BeltBuckle",
        center=bk_center,
        normal=bk_nrm,
        up_hint=Vector((0.0, 0.0, 1.0)),
        half_w=0.018 * s,
        half_h=0.023 * s,
        bar_t=0.0055 * s,
        depth=0.0062 * s,
        zone=ZONE_BUCKLE, outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_torso,
    )
    transfer_weights_from(coat_obj, o_bk)

    # Graceful Hanging Trench Belt Tail draping smoothly down the Left-Front Coat Margin (clear of buttons & pocket!)
    tail_raw = []
    for k in range(7):
        tk = k / 6.0
        z_t = z_belt_trench - (0.148 * s) * tk
        az_t = az_b_open + math.radians(2.0 + 3.5 * tk)
        yf_t, yb_t, rx_t = coat_bounds(z_t, extra_pad=0.004 * s, waist_fill=0.14)
        x_p, y_p = body.eval_torso_xy(az_t, yf_t, yb_t, rx_t)
        tail_raw.append(Vector((x_p, y_p, z_t)))
    tail_pts, tail_nrms = snap_pts_to_mesh(coat_obj, tail_raw, offset=0.0056 * s, fallback_nrm=Vector((0.40, -0.91, 0.0)))
    o_btail = build_ribbon_strap(
        f"{out_stem}_BeltTail_L",
        tail_pts, tail_nrms,
        half_widths=[0.0155 * s, 0.0155 * s, 0.0150 * s, 0.0145 * s, 0.0140 * s, 0.0125 * s, 0.0060 * s],
        thicknesses=[0.0042 * s] * 7,
        zone=ZONE_BELT, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
        weight_fn=w_coat_body, taper_val=0.20,
    )
    transfer_weights_from(coat_obj, o_btail)

    # 5F. 6 Crisp Double-Breasted Tortoiseshell Horn Buttons (3 Left, 3 Right — 100% visible, zero lapel/belt occlusion!)
    btn_zs = [
        z_belt_trench + 0.052 * s,
        z_belt_trench - 0.052 * s,
        z_belt_trench - 0.130 * s,
    ]
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        for bi, bz in enumerate(btn_zs):
            yf_bt, yb_bt, rx_bt = coat_bounds(bz, extra_pad=0.003 * s, waist_fill=0.14)
            # Place cleanly outside BeltTail_L on left and mirrored symmetrically on right!
            az_bt = sgn * math.radians(38.0 if not is_male else 35.0)
            x_p, y_p = body.eval_torso_xy(az_bt, yf_bt, yb_bt, rx_bt)
            bp, bn = snap_pts_to_mesh(coat_obj, [Vector((x_p, y_p, bz))], offset=0.0036 * s, fallback_nrm=Vector((sgn * 0.55, -0.83, 0.0)))
            o_btn = build_button_disc(
                f"{out_stem}_Button_{tag}{bi + 1}", bp[0], bn[0],
                radius=0.0085 * s, thickness=0.0042 * s, zone=ZONE_BUTTON,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_coat_body,
            )
            transfer_weights_from(coat_obj, o_btn)

        # Classic Slanted Trench Welt Pocket Flap on outer-front hip (cleanly clear of buttons & belt tail!)
        pk_raw = []
        z_pk_top = z_belt_trench - 0.072 * s
        z_pk_bot = z_belt_trench - 0.142 * s
        for k in range(5):
            tk = k / 4.0
            z_k = z_pk_top + (z_pk_bot - z_pk_top) * tk
            az_k = sgn * math.radians(66.0 - 15.0 * tk)
            yf_pk, yb_pk, rx_pk = coat_bounds(z_k, extra_pad=0.004 * s, waist_fill=0.14)
            x_p, y_p = body.eval_torso_xy(az_k, yf_pk, yb_pk, rx_pk)
            pk_raw.append(Vector((x_p, y_p, z_k)))
        pk_pts, pk_nrms = snap_pts_to_mesh(coat_obj, pk_raw, offset=0.0042 * s, fallback_nrm=Vector((sgn * 0.80, -0.60, 0.0)))
        o_pk = build_ribbon_strap(
            f"{out_stem}_WeltPocket_{tag}",
            pk_pts, pk_nrms,
            half_widths=[0.0105 * s] * 5,
            thicknesses=[0.0040 * s] * 5,
            zone=ZONE_STORM, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
            weight_fn=w_coat_body, taper_val=0.25,
        )
        transfer_weights_from(coat_obj, o_pk)

        # Classic Belted Trench Wrist Cuff Strap wrapping snugly around sleeve above cuff!
        side_name = "Left" if sgn > 0 else "Right"
        slv_strap_ring = sleeve_rings_by_side[side_name][3]  # index 3 = v_uv 0.145 cinched strap level!
        center_st = sum(slv_strap_ring, Vector((0, 0, 0))) / float(len(slv_strap_ring))
        st_pts = []
        st_nrms = []
        for idx_s in list(range(0, len(slv_strap_ring), 2)) + [0]:
            p_r = slv_strap_ring[idx_s]
            n_r = (p_r - center_st).normalized()
            st_pts.append(p_r + n_r * (0.0036 * s))
            st_nrms.append(n_r)
        o_cs = build_ribbon_strap(
            f"{out_stem}_CuffStrap_{tag}",
            st_pts, st_nrms,
            half_widths=[0.0105 * s] * len(st_pts),
            thicknesses=[0.0035 * s] * len(st_pts),
            zone=ZONE_BELT, outfit_col=outfit_col, mat=mat, bone_names=bone_names,
            weight_fn=lambda _co, sn=side_name: {f"{sn}Forearm": 0.88, f"{sn}Wrist": 0.12},
            taper_val=0.25,
        )
        transfer_weights_from(coat_obj, o_cs)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED TAILORED INDIGO DENIM JEANS MANIFOLD
    #    Built through `build_welded_bottoms` (`n_pw=24, M=12, K=11`, asserted Left==Right>0),
    #    tucked `-1.4 cm` inside the ankle boot shaft at `100% Foot`!
    # -------------------------------------------------------------------------
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.009 if not is_male else 0.008) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.78, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_jeans - z_crotch) * 0.28,
        z_crotch + (z_waist_jeans - z_crotch) * 0.56,
        z_waist_jeans - 0.010 * s,
        z_waist_jeans,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.003 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.006 * s - top_tuck,
            ease_front=0.005 * s - top_tuck,
            ease_back=0.008 * s - top_tuck,
            waist_fill=0.0,
        )
        # Only blend smoothly to meet `x_outer_top_leg` right at `z_crotch` (iv=0..1),
        # and ALWAYS stay strictly >=14 mm INSIDE `TrenchWhole` at sides & back (ZERO hip poke-through!)
        if iv == 0:
            rx = max(rx, x_outer_top_leg)
        elif iv == 1:
            rx = max(rx, x_outer_top_leg - 0.010 * s)
        yf_c, yb_c, rx_c = coat_bounds(z, extra_pad=0.0, waist_fill=0.10)
        rx = min(rx, rx_c - 0.015 * s)
        yb = min(yb, yb_c - 0.016 * s)
        yf = max(yf, yf_c + 0.012 * s)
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

        # Tailored straight-tapered blue denim jeans (tucked `-1.4 cm` inside ankle boot shaft!)
        # Trim front ease (`ef = 0.005-0.009 * s`) + natural rear slack (`eb = 0.013-0.018 * s`) +
        # dense ~1.8 cm upper-hip rings for buttery smooth walking bends!
        k_den = 1.08 if is_male else 1.00
        jean_levels = [
            (p_ft.z - 0.014 * s,        0.004 * s,         0.004 * s,         0.004 * s,         0.000, 0.0),  # tucked -1.4 cm inside boot!
            (p_ft.z + 0.035 * s,        0.007 * s * k_den, 0.007 * s * k_den, 0.008 * s * k_den, 0.038, 0.0),
            (p_ft.z + 0.088 * s,        0.011 * s * k_den, 0.009 * s * k_den, 0.012 * s * k_den, 0.092, 0.25), # boot collar meeting denim
            (p_ft.z + 0.145 * s,        0.014 * s * k_den, 0.011 * s * k_den, 0.016 * s * k_den, 0.160, 0.35), # subtle ankle stack
            (p_ft.z + 0.225 * s,        0.013 * s * k_den, 0.009 * s * k_den, 0.016 * s * k_den, 0.260, 0.20),
            (p_kn.lerp(p_ft, 0.42).z,   0.012 * s * k_den, 0.008 * s * k_den, 0.015 * s * k_den, 0.360, 0.15),
            (p_kn.z - 0.030 * s,        0.012 * s * k_den, 0.008 * s * k_den, 0.015 * s * k_den, 0.445, 0.20),
            (p_kn.z + 0.006 * s,        0.013 * s * k_den, 0.009 * s * k_den, 0.016 * s * k_den, 0.495, 0.22),
            (p_kn.z + 0.050 * s,        0.011 * s * k_den, 0.008 * s * k_den, 0.015 * s * k_den, 0.555, 0.15),
            (p_th.lerp(p_kn, 0.58).z,   0.010 * s * k_den, 0.007 * s * k_den, 0.015 * s * k_den, 0.675, 0.10),
            (p_th.lerp(p_kn, 0.36).z,   0.009 * s * k_den, 0.006 * s * k_den, 0.014 * s * k_den, 0.805, 0.06),
            (z_crotch - 0.056 * s,      0.009 * s,         0.0055 * s,        0.013 * s,         0.888, 0.03),
            (z_crotch - 0.036 * s,      0.009 * s,         0.0052 * s,        0.012 * s,         0.932, 0.02),
            (z_crotch - 0.018 * s,      0.009 * s,         0.0050 * s,        0.012 * s,         0.968, 0.00),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave in jean_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                w_r = 0.0022 * s * d_wave * (0.65 * math.cos(5.0 * a + v_uv * 9.0) + 0.35 * math.sin(8.0 * a))
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = z_waist_jeans - 0.018 * s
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
    # 7. Tailored Espresso-Walnut Leather Ankle Boots (Chelsea commuter boots!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        # Sleek sculpted ankle boot with crisp welt sole + almond toe + tall ankle shaft
        boot_levels = [
            (0.000 * s, 0.040 * s * k_sh, 0.130 * s * k_sh, 0.044 * s * k_sh, 0.00),
            (0.012 * s, 0.050 * s * k_sh, 0.148 * s * k_sh, 0.050 * s * k_sh, 0.11),
            (0.026 * s, 0.051 * s * k_sh, 0.150 * s * k_sh, 0.051 * s * k_sh, 0.22),
            (0.042 * s, 0.048 * s * k_sh, 0.134 * s * k_sh, 0.049 * s * k_sh, 0.36),
            (0.064 * s, 0.045 * s * k_sh, 0.096 * s * k_sh, 0.047 * s * k_sh, 0.52),
            (0.092 * s, 0.044 * s * k_sh, 0.062 * s * k_sh, 0.047 * s * k_sh, 0.72),
            (0.122 * s, 0.045 * s * k_sh, 0.054 * s * k_sh, 0.049 * s * k_sh, 0.90),
            (0.140 * s, 0.044 * s * k_sh, 0.052 * s * k_sh, 0.048 * s * k_sh, 1.00),  # crisp ankle boot cuff over denim!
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
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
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

    # Symmetry & geometry audit (exact welded manifold symmetry + preserved finger bones)
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")

    def _vg_count(obj_ref: bpy.types.Object, bname: str, thresh: float = 0.2) -> int:
        vg = obj_ref.vertex_groups.get(bname)
        if vg is None:
            return 0
        idx = vg.index
        return sum(1 for v in obj_ref.data.vertices if any(g.group == idx and g.weight > thresh for g in v.groups))

    trench_obj = bpy.data.objects[f"{out_stem}_TrenchWhole"]
    bottoms_obj = bpy.data.objects[f"{out_stem}_BottomsWhole"]
    trench_l_arm = _vg_count(trench_obj, "LeftArm")
    trench_r_arm = _vg_count(trench_obj, "RightArm")
    trench_l_fa = _vg_count(trench_obj, "LeftForearm")
    trench_r_fa = _vg_count(trench_obj, "RightForearm")
    bot_l_th = _vg_count(bottoms_obj, "LeftThigh")
    bot_r_th = _vg_count(bottoms_obj, "RightThigh")
    bot_l_lg = _vg_count(bottoms_obj, "LeftLeg")
    bot_r_lg = _vg_count(bottoms_obj, "RightLeg")
    assert trench_l_arm == trench_r_arm > 0, f"Trench Arm asymmetry: L={trench_l_arm}, R={trench_r_arm}"
    assert trench_l_fa == trench_r_fa > 0, f"Trench Forearm asymmetry: L={trench_l_fa}, R={trench_r_fa}"
    assert bot_l_th == bot_r_th > 0, f"Bottoms Thigh asymmetry: L={bot_l_th}, R={bot_r_th}"
    assert bot_l_lg == bot_r_lg > 0, f"Bottoms Leg asymmetry: L={bot_l_lg}, R={bot_r_lg}"

    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    preserved_fingers = sum(1 for bn in finger_bones if _vg_count(base_copy, bn, thresh=0.1) > 0)
    assert preserved_fingers == len(finger_bones), f"Missing finger bones: {preserved_fingers}/{len(finger_bones)}"

    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "weldedSymmetry": {
            "Arm": trench_l_arm,
            "Forearm": trench_l_fa,
            "Thigh": bot_l_th,
            "Leg": bot_l_lg,
        },
        "preservedFingerBones": preserved_fingers,
    }


def main() -> None:
    results = [
        build_street_trench_body("woman", "street-trench"),
        build_street_trench_body("man", "street-trench-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-trench", "built": results}))


if __name__ == "__main__":
    main()
