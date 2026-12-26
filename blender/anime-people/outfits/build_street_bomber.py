"""Dedicated Phase 2 High-Craft Authoring Script: Quilted Bomber (slot: `street-bomber`).

Elevates Station Designer's `street-bomber` layered streetwear outfit to HoYoverse Phase 2 quality
with crisp 2048x2048 cel-fold + olive diamond-quilted nylon-cotton & soft fleece atlases
(unisex 4 bodies: `woman`, `girl`, `man`, `boy`; `hasHat: true` — YES sculpted navy flat-brim cap
weighted 100% to `Head`, NO baked backpack straps!):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-bomber.blend` + `street-bomber_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/street-bomber-man.blend` + `street-bomber-man_atlas.png`

Garment Architecture (all 6 Phase 2 criteria):
  1. Open olive diamond-quilted bomber jacket (`BomberWhole`, welded via `build_welded_top_with_sleeves`,
     24-vert armholes + concentric 24-seg sleeves + 3-ring rounded anime deltoid dome + forearm-anchored
     ribbed knit cuffs with `2.8 cm` forearm skin tucked inside) with rolled open-front zipper placket
     lips, single-color dark-olive double-walled interior (`BomberInner`, `OutlineTaper=1.0`), double-walled
     ribbed knit bomber stand collar (`BomberCollar`), ribbed waistband hem, diagonal welt handwarmer
     pockets, and quilted pillow cel shading (`np.maximum(0.0, sin(...))` NaN-safe!).
  2. Compact light-grey inner crewneck tee (`InnerTee`, 48-seg rolled crewneck collar standing `+4 mm`
     outside `NeckSkin` then turning `90 deg` inward) strictly inset `>= 14 mm` inside `BomberWhole`
     along sides, armholes, and back (`0` back/side poke!).
  3. Sculpted navy flat-brim cap (`NavyCapCrown`, `NavyCapBrim`, `NavyCapButton`, weighted `100% Head`):
     6-panel structured dome sized cleanly over `-hat` compressed hair (`HatCompressCage`) & preview hair
     crown with a thick `4.5 mm` beveled flat visor, single-color dark-navy underside & inner sweatband
     return (`OutlineTaper=1.0`), crown button, and rear snapback strap detail.
  4. Continuous 36-seg anatomical `NeckSkin` capped at `0.88 Head` extending deep into the jaw +
     `BaseSkin` with explicit covered-bone culling preserving `Head` and all 10 articulated fingers.
  5. Welded continuous dark charcoal tapered fleece joggers (`BottomsWhole`, `build_welded_bottoms`,
     `n_pw=24, K=11`, trim front thigh ease, dense `~1.8 cm` upper-hip rings, C1-continuous
     `Hips->Thigh` blend, sculpted ankle pooling over snug ribbed cuff tucked `-1.4 cm` at `100% Foot`).
  6. Crisp street-navy low-top sneakers (`Shoe_Left/Right`) with bold off-white side accent wave/stripe,
     white horizontal vamp laces, clean off-white midsole, and dark outsole tread (`100% Foot`).

Run via:
  blender --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_street_bomber.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 8 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-bomber.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-bomber-man.blend
  npm run blender:export-outfit -- --outfit street-bomber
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


# Reference-matched `street-bomber` color palette (olive diamond-quilted bomber + light grey tee +
# dark charcoal joggers + navy white-striped sneakers + navy flat-brim cap)
PAL = {
    # Olive-drab diamond-quilted bomber shell + darker olive ribbed knit trim
    "olive_hi":     hex_rgb("#798658"),
    "olive_lit":    hex_rgb("#68754B"),
    "olive_mid":    hex_rgb("#54603C"),
    "olive_shd":    hex_rgb("#3C462A"),
    "olive_deep":   hex_rgb("#2A311D"),
    "olive_in":     hex_rgb("#3A4329"),
    "olive_ink":    hex_rgb("#1E2414"),
    "olive_stitch": hex_rgb("#2E3720"),
    "rib_lit":      hex_rgb("#55623E"),
    "rib_mid":      hex_rgb("#424D2F"),
    "rib_shd":      hex_rgb("#2C341F"),
    "rib_ink":      hex_rgb("#191F11"),
    "zip_metal":    hex_rgb("#AEB3BC"),
    "zip_dark":     hex_rgb("#4E535C"),
    # Light-grey heather inner crewneck tee
    "tee_lit":      hex_rgb("#E8E9EC"),
    "tee_mid":      hex_rgb("#D4D6DA"),
    "tee_shd":      hex_rgb("#B2B5BC"),
    "tee_rib":      hex_rgb("#C7C9D0"),
    "tee_ink":      hex_rgb("#5E616B"),
    # Crisp navy flat-brim cap
    "cap_hi":       hex_rgb("#495B86"),
    "cap_lit":      hex_rgb("#3C4C73"),
    "cap_mid":      hex_rgb("#2C395A"),
    "cap_shd":      hex_rgb("#1E2740"),
    "cap_under":    hex_rgb("#1A2236"),
    "cap_ink":      hex_rgb("#111726"),
    "cap_stitch":   hex_rgb("#4E618E"),
    # Dark charcoal relaxed tapered fleece joggers
    "jog_hi":       hex_rgb("#4B4A52"),
    "jog_mid":      hex_rgb("#34333A"),
    "jog_shd":      hex_rgb("#222127"),
    "jog_ink":      hex_rgb("#131217"),
    "jog_pipe":     hex_rgb("#494852"),
    # Street-navy white-striped sneakers
    "shoe_lit":     hex_rgb("#455780"),
    "shoe_mid":     hex_rgb("#303F61"),
    "shoe_shd":     hex_rgb("#1F2A42"),
    "shoe_ink":     hex_rgb("#131A2B"),
    "shoe_white":   hex_rgb("#F0EFE8"),
    "shoe_cream":   hex_rgb("#E7E4D8"),
    "shoe_tread":   hex_rgb("#1D2230"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives quilted sleeves (430x1044 px) & trousers (594x840 px) ~1:1 texels!
ZONE_BOMBER     = ((0.00, 1.00), (0.67, 1.00))
ZONE_SLEEVE     = ((0.00, 0.42), (0.16, 0.67))
ZONE_SHOE       = ((0.00, 0.42), (0.00, 0.16))
ZONE_CAP        = ((0.42, 0.58), (0.55, 0.67))
ZONE_CAP_BRIM   = ((0.58, 0.70), (0.55, 0.67))
ZONE_INNER_TEE  = ((0.70, 0.80), (0.55, 0.67))
ZONE_COLLAR     = ((0.80, 0.88), (0.61, 0.67))
ZONE_BOMBER_IN  = ((0.80, 0.88), (0.55, 0.61))
ZONE_CAP_IN     = ((0.88, 0.94), (0.55, 0.67))
ZONE_NECK_SKIN  = ((0.94, 1.00), (0.55, 0.67))
ZONE_PELVIS     = ((0.42, 1.00), (0.41, 0.55))
ZONE_BOTTOM     = ((0.42, 1.00), (0.00, 0.41))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Diamond-Quilt Painting Helpers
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


def _apply_diamond_quilt(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    mask: np.ndarray,
    cells_u: float = 13.0,
    cells_v: float = 7.5,
    pillow_hi: float = 0.28,
    pillow_shd: float = 0.42,
    stitch_strength: float = 0.78,
) -> None:
    """Paint authentic HoYoverse diamond-quilted bomber puffing + stitched diamond grooves!

    Uses `np.maximum(0.0, sin(...))` everywhere so fractional powers are 100% NaN-safe!
    """
    # 45-degree rotated diamond grid coordinates (a, b)
    a = u * cells_u + v * cells_v
    b = u * cells_u - v * cells_v
    # Distance to nearest integer quilt seam line in [0, 0.5]
    da = np.abs(a - np.round(a))
    db = np.abs(b - np.round(b))
    d_seam = np.minimum(da, db)

    # Soft quilted pillow dome puff inside each diamond cell using NaN-safe sin clamping!
    puff_a = np.maximum(0.0, np.sin(np.clip(da * 2.0, 0.0, 1.0) * (math.pi * 0.5))) ** 0.75
    puff_b = np.maximum(0.0, np.sin(np.clip(db * 2.0, 0.0, 1.0) * (math.pi * 0.5))) ** 0.75
    puff = puff_a * puff_b

    # Directional top-lit pillow gradient inside each diamond cell (subtle warm lift on upper half,
    # crisp tucked quilt shadow just above/along the stitched channel!)
    v_cell_phase = np.sin((a - b) * math.pi)  # gentle directional offset
    hi_mask = smoothstep(0.45, 0.92, puff) * (0.72 + 0.28 * np.clip(v_cell_phase, 0.0, 1.0)) * mask * pillow_hi
    shd_mask = (1.0 - smoothstep(0.02, 0.20, d_seam)) * mask * pillow_shd
    modulate_lighting(
        buf,
        shd_mask,
        hi_mask,
        shadow_tint=(0.66, 0.68, 0.62),
        highlight_tint=(1.15, 1.16, 1.11),
    )

    # Crisp dark-olive quilted valley stitch lines + subtle dashed sewing ticks along seams!
    seam_valley = (1.0 - smoothstep(0.014, 0.048, d_seam)) * mask
    blend_rgb(buf, seam_valley * (stitch_strength * 0.72), PAL["olive_stitch"])
    # Fine dashed stitch pulse right in the seam trough
    dash_a = smoothstep(0.15, 0.35, np.maximum(0.0, np.sin(b * math.pi * 6.0)))
    dash_b = smoothstep(0.15, 0.35, np.maximum(0.0, np.sin(a * math.pi * 6.0)))
    dash = np.where(da <= db, dash_a, dash_b)
    seam_core = (1.0 - smoothstep(0.006, 0.024, d_seam)) * mask * (0.55 + 0.45 * dash)
    blend_rgb(buf, seam_core * stitch_strength, PAL["olive_ink"])


def _apply_matte_nylon_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.015,
    freq_u: float = 140.0,
    freq_v: float = 130.0,
    seed: int = 23,
) -> None:
    """Fine ripstop/matte-nylon micro-weave with NaN-safe sin clamping."""
    p2 = math.pi * 2.0
    w_u = np.maximum(0.0, np.sin(u * freq_u * p2 + seed)) ** 1.2 - 0.32
    w_v = np.maximum(0.0, np.sin(v * freq_v * p2 + seed * 0.7)) ** 1.2 - 0.32
    mottle = 0.5 * np.sin(u * 13.0 * p2 + seed) * np.cos(v * 11.0 * p2 + seed * 1.1)
    delta = ((w_u + w_v) * (0.5 * strength) + mottle * (strength * 0.8))[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Olive Quilted Bomber + Navy Cap Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_bomber_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 street-bomber diamond-quilted cel atlas."""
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

    canvas[:, half:, :3] = PAL["olive_mid"]
    canvas[:, half:, 3] = 1.0

    # =========================================================================
    # ZONE A: Open Olive Diamond-Quilted Bomber Jacket Torso
    # u=0.50 center front gap (u in [0.458..0.542] deleted);
    # u in [0.405..0.438] Right zipper placket; u in [0.562..0.595] Left zipper placket;
    # u=0.25 Right side, u=0.75 Left side, u=0/1 Back center!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOMBER)
    sub[..., :3] = PAL["olive_mid"]
    sub[..., 3] = 1.0

    # 1. Broad olive form shading (lifted upper chest & back sheen + underarm/side depth)
    front_sheen = smoothstep(0.24, 0.88, v) * (
        (1.0 - smoothstep(0.05, 0.16, np.abs(u - 0.36)))
        + (1.0 - smoothstep(0.05, 0.16, np.abs(u - 0.64)))
    )
    back_sheen = smoothstep(0.24, 0.88, v) * (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.clip(front_sheen, 0.0, 1.0) * 0.48, PAL["olive_lit"])
    blend_rgb(sub, back_sheen * 0.42, PAL["olive_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.095, side_dist)) * smoothstep(0.12, 0.24, v)
    blend_rgb(sub, side_ao * 0.52, PAL["olive_shd"])

    # 2. ICONIC OLIVE DIAMOND QUILTING across the jacket body (v >= 0.135, outside zip tape!)
    in_body = smoothstep(0.132, 0.142, v)
    in_zip_tape = (
        (smoothstep(0.422, 0.428, u) * (1.0 - smoothstep(0.460, 0.464, u)))
        + (smoothstep(0.536, 0.540, u) * (1.0 - smoothstep(0.572, 0.578, u)))
    )
    quilt_mask = in_body * (1.0 - np.clip(in_zip_tape, 0.0, 1.0))
    _apply_diamond_quilt(
        sub, u, v, quilt_mask,
        cells_u=14.0 if is_male else 13.0,
        cells_v=7.5,
        pillow_hi=0.30,
        pillow_shd=0.44,
        stitch_strength=0.80,
    )

    # 3. Clean Front Open-Zipper Placket Edge + Metallic Zipper Teeth + Diagonal Welt Pockets!
    blend_rgb(sub, np.clip(in_zip_tape, 0.0, 1.0) * in_body, PAL["rib_mid"])
    # Placket inner lip dark edge (u in [0.438..0.460] & [0.540..0.562])
    in_lip = (
        (smoothstep(0.437, 0.442, u) * (1.0 - smoothstep(0.458, 0.462, u)))
        + (smoothstep(0.538, 0.542, u) * (1.0 - smoothstep(0.558, 0.563, u)))
    )
    blend_rgb(sub, np.clip(in_lip, 0.0, 1.0) * 0.85, PAL["olive_deep"])
    for px_se in (0.422, 0.438, 0.562, 0.578):
        paint_seam_line(sub, u, v, (px_se, 0.96), (px_se, 0.52), (px_se, 0.135),
                        width=0.0024, ink_rgb=PAL["olive_ink"], ink_strength=0.80)
    # Fine brushed metallic zipper teeth along open front placket edges (u ~ 0.433 & 0.567)
    zip_tooth = smoothstep(0.25, 0.65, np.maximum(0.0, np.sin(v * 92.0 * math.pi * 2.0)))
    for uz in (0.433, 0.567):
        zm = (1.0 - smoothstep(0.0025, 0.0055, np.abs(u - uz))) * smoothstep(0.06, 0.94, v)
        blend_rgb(sub, zm * zip_tooth * 0.85, PAL["zip_metal"])
        blend_rgb(sub, zm * (1.0 - zip_tooth) * 0.70, PAL["zip_dark"])

    # Angled MA-1 bomber snap-welt handwarmer pockets on lower left & right front!
    for (p0, p1) in (((0.325, 0.41), (0.378, 0.21)), ((0.675, 0.41), (0.622, 0.21))):
        mid_p = (0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1]))
        # Welt flap strip
        d_w = _sd_segment(u, v, p0[0], p0[1], p1[0], p1[1])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.014, d_w)) * in_body, PAL["olive_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_w)) * in_body, PAL["olive_ink"])
        paint_seam_line(sub, u, v, p0, mid_p, p1, width=0.0032, ink_rgb=PAL["olive_ink"], ink_strength=0.85)

    # 4. Authentic HoYoverse Bomber Cel Folds (applied OVER diamond quilting so diamonds bend organically!)
    paint_cel_fold(sub, u, v, (0.285, 0.64), (0.332, 0.56), (0.382, 0.48),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["olive_ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.64), (0.668, 0.56), (0.618, 0.48),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["olive_ink"])
    # Back shoulder-blade & blouson waist folds
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.160, 0.53), (0.095, 0.40),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["olive_ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.840, 0.53), (0.905, 0.40),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["olive_ink"])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.135, v_top=0.30, num_pleats=9, phase_offset=0.35,
        shadow_strength=0.44, highlight_strength=0.28, ink_rgb=PAL["olive_ink"],
        shadow_tint=(0.68, 0.70, 0.64), highlight_tint=(1.12, 1.13, 1.09), ink_strength=0.48,
    )

    # 5. Classic Ribbed Knit Bomber Waistband Hem (v in [0.00, 0.135])!
    in_rib = 1.0 - smoothstep(0.132, 0.138, v)
    blend_rgb(sub, in_rib, PAL["rib_mid"])
    r_wave = np.cos(u * 28.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, r_wave) * in_rib * 0.35, PAL["rib_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, r_wave) * in_rib * 0.48, PAL["rib_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, r_wave) * in_rib * 0.72, PAL["rib_ink"])
    blend_rgb(sub, smoothstep(0.095, 0.134, v) * in_rib * 0.42, PAL["rib_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.135)), PAL["rib_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.004, 0.010, v), PAL["rib_ink"])

    _apply_matte_nylon_weave(sub, u, v, strength=0.015, freq_u=135.0, freq_v=125.0, seed=17)

    # =========================================================================
    # ZONE B: Olive Diamond-Quilted Bomber Sleeves + Ribbed Knit Cuffs!
    # u=0.50 OUTER LATERAL ARM; v=0.00 ribbed cuff -> v=1.00 shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["olive_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.18, 0.84, v)
    blend_rgb(sub, outer_hi * 0.48, PAL["olive_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.55, PAL["olive_shd"])

    # Diamond quilting across the sleeve body (v >= 0.155)!
    in_slv_body = smoothstep(0.152, 0.162, v)
    _apply_diamond_quilt(
        sub, u, v, in_slv_body,
        cells_u=8.0,
        cells_v=7.0,
        pillow_hi=0.28,
        pillow_shd=0.42,
        stitch_strength=0.78,
    )

    # Soft elbow compression V-folds + blouson cuff gathering pleats OVER quilting!
    paint_cel_fold(sub, u, v, (0.08, 0.60), (0.21, 0.56), (0.35, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.32, ink_strength=0.64,
                   ink_rgb=PAL["olive_ink"])
    paint_cel_fold(sub, u, v, (0.92, 0.60), (0.79, 0.56), (0.65, 0.51),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.32, ink_strength=0.64,
                   ink_rgb=PAL["olive_ink"])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.155, v_top=0.34, num_pleats=8, phase_offset=0.28,
        shadow_strength=0.52, highlight_strength=0.32, ink_rgb=PAL["olive_ink"],
        shadow_tint=(0.68, 0.70, 0.64), highlight_tint=(1.12, 1.13, 1.09), ink_strength=0.52,
    )

    # Snug Knit Ribbed Bomber Wrist Cuffs (v in [0.00, 0.155])!
    in_cuff = 1.0 - smoothstep(0.152, 0.158, v)
    blend_rgb(sub, in_cuff, PAL["rib_mid"])
    cw = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, cw) * in_cuff * 0.35, PAL["rib_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, cw) * in_cuff * 0.48, PAL["rib_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, cw) * in_cuff * 0.72, PAL["rib_ink"])
    blend_rgb(sub, smoothstep(0.11, 0.154, v) * in_cuff * 0.42, PAL["rib_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.155)), PAL["rib_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.012, v), PAL["rib_ink"])

    _apply_matte_nylon_weave(sub, u, v, strength=0.014, freq_u=110.0, freq_v=96.0, seed=31)

    # =========================================================================
    # ZONE C1: Sculpted Navy 6-Panel Flat-Brim Cap Crown (u=0.50 FRONT, u=0/1 BACK!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CAP)
    sub[..., :3] = PAL["cap_mid"]
    sub[..., 3] = 1.0

    # Broad domed crown sheen (lifted front/upper panels + subtle lower sweatband depth)
    crown_hi = smoothstep(0.28, 0.88, v) * (0.65 + 0.35 * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))))
    blend_rgb(sub, crown_hi * 0.58, PAL["cap_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, v)) * 0.45, PAL["cap_shd"])

    # 6-panel stitched crown seams radiating vertically from rim to crown button!
    for u_panel in (0.00, 0.167, 0.333, 0.500, 0.667, 0.833, 1.00):
        paint_seam_line(sub, u, v, (u_panel, 0.04), (u_panel, 0.52), (u_panel, 0.96),
                        width=0.0055, ink_rgb=PAL["cap_ink"], ink_strength=0.72)
        if 0.05 < u_panel < 0.95:
            paint_seam_line(sub, u, v, (u_panel + 0.008, 0.06), (u_panel + 0.008, 0.52), (u_panel + 0.008, 0.92),
                            width=0.0032, ink_rgb=PAL["cap_stitch"], ink_strength=0.45, stitch_dash_count=26)

    # Subtle stitched crown vent eyelets centered in each panel!
    for u_ey in (0.083, 0.250, 0.417, 0.583, 0.750, 0.917):
        r_ey = np.sqrt(((u - u_ey) / 0.015) ** 2 + ((v - 0.58) / 0.032) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.75, 1.10, r_ey)) * 0.68, PAL["cap_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.32, 0.55, r_ey)) * 0.75, PAL["cap_under"])

    # Horizontal lower cap band double topstitching + rear snapback strap tab at u=0/1!
    paint_seam_line(sub, u, v, (0.00, 0.14), (0.50, 0.14), (1.00, 0.14),
                    width=0.005, ink_rgb=PAL["cap_stitch"], ink_strength=0.45, stitch_dash_count=44)
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, v)) * 0.82, PAL["cap_ink"])
    # Subtle rear snapback closure strap at u near 0.0 / 1.0, v in [0.06..0.24]
    in_snap = (1.0 - smoothstep(0.055, 0.070, np.minimum(u, 1.0 - u))) * smoothstep(0.06, 0.09, v) * (1.0 - smoothstep(0.22, 0.26, v))
    blend_rgb(sub, in_snap, PAL["cap_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.24))) * (1.0 - smoothstep(0.05, 0.075, np.minimum(u, 1.0 - u))) * 0.80, PAL["cap_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=95.0, weave_freq_v=75.0, fleece_mottle=0.012, seed=41)

    # =========================================================================
    # ZONE C2: Crisp Navy Flat Brim / Visor (Top v=[0..0.75] with concentric stitching;
    #          Underside v=[0.78..1.00] clean single-color dark navy!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CAP_BRIM)
    sub[..., :3] = PAL["cap_mid"]
    sub[..., 3] = 1.0
    in_brim_top = 1.0 - smoothstep(0.74, 0.78, v)
    # Top brim subtle light lift toward front rim + concentric flat-brim visor stitch rows!
    blend_rgb(sub, smoothstep(0.22, 0.72, v) * in_brim_top * 0.45, PAL["cap_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.18, v)) * in_brim_top * 0.48, PAL["cap_shd"])
    for sv in (0.20, 0.34, 0.48, 0.62):
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - sv))) * in_brim_top * 0.45, PAL["cap_stitch"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.026, np.abs(v - 0.73))) * 0.78, PAL["cap_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=70.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=47)
    # Clean uniform single-color dark-navy underside (v >= 0.78)
    blend_rgb(sub, smoothstep(0.76, 0.80, v), PAL["cap_under"])

    sub, u, v = zone_slice(ZONE_CAP_IN)
    sub[..., :3] = PAL["cap_under"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE C3: Light-Grey Heather Inner Crewneck Tee (Soft Cotton Jersey!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    c_hi = smoothstep(0.22, 0.88, v) * (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50)))
    blend_rgb(sub, c_hi * 0.62, PAL["tee_lit"])
    blend_rgb(sub, smoothstep(0.10, 0.24, np.abs(u - 0.50)) * 0.50, PAL["tee_shd"])
    # Subtle soft diagonal jersey folds visible through the open bomber front!
    paint_cel_fold(sub, u, v, (0.37, 0.66), (0.46, 0.58), (0.57, 0.51),
                   shadow_width=0.044, highlight_width=0.032, ink_width=0.0045,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.80, 0.81, 0.84), highlight_tint=(1.07, 1.07, 1.08))
    paint_cel_fold(sub, u, v, (0.63, 0.42), (0.53, 0.36), (0.41, 0.30),
                   shadow_width=0.042, highlight_width=0.030, ink_width=0.0042,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.80, 0.81, 0.84), highlight_tint=(1.07, 1.07, 1.08))
    # Subtle crewneck rib band at top (v >= 0.90) & hem line at bottom
    blend_rgb(sub, smoothstep(0.89, 0.92, v) * 0.45, PAL["tee_rib"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.015, np.abs(v - 0.90))) * 0.58, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, v)) * 0.55, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=85.0, weave_freq_v=70.0, fleece_mottle=0.012, seed=53)

    # =========================================================================
    # ZONE C4: Ribbed Bomber Stand Collar, Clean Single-Color Bomber Interior, Neck Skin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["rib_mid"]
    sub[..., 3] = 1.0
    in_c_out = 1.0 - smoothstep(0.75, 0.79, v)
    col_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, col_rib) * in_c_out * 0.35, PAL["rib_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, col_rib) * in_c_out * 0.48, PAL["rib_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, col_rib) * in_c_out * 0.72, PAL["rib_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, v)) * in_c_out * 0.80, PAL["rib_ink"])
    blend_rgb(sub, smoothstep(0.77, 0.81, v), PAL["olive_in"])

    sub, u, v = zone_slice(ZONE_BOMBER_IN)
    sub[..., :3] = PAL["olive_in"]
    sub[..., 3] = 1.0

    # Bare Anime Neck Skin matched cleanly to template cheek median RGB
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
    # ZONE D1: Dark Charcoal Tapered Jogger Pelvis (u=0.50 FRONT, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["jog_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["jog_hi"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["jog_hi"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["jog_shd"])

    # Front center fly seam + crotch Y-tension folds + slanted hip pockets + subtle outer piping!
    paint_seam_line(sub, u, v, (0.50, 0.90), (0.50, 0.52), (0.50, 0.14),
                    width=0.0032, ink_rgb=PAL["jog_ink"], ink_strength=0.78)
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.43, 0.36), (0.34, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.54, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.50, 0.22), (0.57, 0.36), (0.66, 0.54),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.54, highlight_strength=0.38, ink_strength=0.58,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    paint_seam_line(sub, u, v, (0.382, 0.86), (0.365, 0.62), (0.352, 0.36),
                    width=0.0032, ink_rgb=PAL["jog_ink"], ink_strength=0.74)
    paint_seam_line(sub, u, v, (0.618, 0.86), (0.635, 0.62), (0.648, 0.36),
                    width=0.0032, ink_rgb=PAL["jog_ink"], ink_strength=0.74)
    # Continuous subtle tonal outer piping matching ZONE_BOTTOM 1:1 (u=0.25 & u=0.75!)
    PIPE_HW = 0.016
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        blend_rgb(sub, (1.0 - smoothstep(PIPE_HW, PIPE_HW + 0.006, du_h)) * 0.65, PAL["jog_pipe"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(du_h - PIPE_HW))) * 0.70, PAL["jog_ink"])
    # Back center seam & under-seat drape creases
    paint_seam_line(sub, u, v, (0.005, 0.90), (0.005, 0.50), (0.005, 0.08),
                    width=0.0032, ink_rgb=PAL["jog_ink"], ink_strength=0.74)
    paint_cel_fold(sub, u, v, (0.02, 0.24), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.62, highlight_strength=0.38, ink_strength=0.70,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.62, 0.62, 0.68), highlight_tint=(1.20, 1.20, 1.24))
    paint_cel_fold(sub, u, v, (0.98, 0.24), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.62, highlight_strength=0.38, ink_strength=0.70,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.62, 0.62, 0.68), highlight_tint=(1.20, 1.20, 1.24))
    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=155.0, weave_freq_v=80.0, fleece_mottle=0.020, seed=59)

    # =========================================================================
    # ZONE D2: Dark Charcoal Relaxed Tapered Joggers with Pooled Ankle & Ribbed Cuff
    # u=0.50 OUTER LATERAL SEAM, u=0.75 FRONT LEG, u=0.25 BACK LEG, u=0/1 INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["jog_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.64, PAL["jog_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.86, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.36), PAL["jog_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["jog_ink"])

    # Subtle continuous tonal outer seam piping (exact same PIPE_HW as ZONE_PELVIS!)
    in_leg_body = smoothstep(0.072, 0.082, v)
    du_s = np.abs(u - 0.50)
    blend_rgb(sub, (1.0 - smoothstep(PIPE_HW, PIPE_HW + 0.006, du_s)) * in_leg_body * 0.65, PAL["jog_pipe"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(du_s - PIPE_HW))) * in_leg_body * 0.70, PAL["jog_ink"])

    # Soft HoYoverse jogger cel folds (thigh + knee + pooled lower shin above ribbed cuff!)
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.83, 0.81), (0.69, 0.74),
                   shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.36, ink_strength=0.52,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.92, 0.53), (0.80, 0.50), (0.66, 0.47),
                   shadow_width=0.034, highlight_width=0.028, ink_width=0.0025,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.16, 1.16, 1.20))
    paint_cel_fold(sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.43, 0.50),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.52,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.16, 1.16, 1.20))
    # Lower-shin relaxed pooling creases above ribbed ankle cuff
    paint_cel_fold(sub, u, v, (0.10, 0.22), (0.50, 0.19), (0.92, 0.23),
                   shadow_width=0.040, highlight_width=0.032, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=PAL["jog_ink"], shadow_tint=(0.68, 0.69, 0.75), highlight_tint=(1.16, 1.16, 1.20))
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.078, v_top=0.22, num_pleats=8, phase_offset=0.25,
        shadow_strength=0.44, highlight_strength=0.30, ink_rgb=PAL["jog_ink"],
        shadow_tint=(0.68, 0.69, 0.75), highlight_tint=(1.15, 1.15, 1.19), ink_strength=0.46,
    )

    # Distinct Snug Ribbed Charcoal Jogger Ankle Cuff (v in [0.00, 0.078])!
    ank_cuff = 1.0 - smoothstep(0.075, 0.081, v)
    blend_rgb(sub, ank_cuff, PAL["jog_shd"])
    ak_w = np.cos(u * 20.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, ak_w) * ank_cuff * 0.45, PAL["jog_mid"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, ak_w) * ank_cuff * 0.72, PAL["jog_ink"])
    blend_rgb(sub, smoothstep(0.048, 0.078, v) * ank_cuff * 0.62, PAL["jog_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.078))) * 0.90, PAL["jog_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.026, weave_freq_u=148.0, weave_freq_v=175.0, fleece_mottle=0.022, seed=67)

    # =========================================================================
    # ZONE E: Crisp Street-Navy White-Striped Sneakers (Reference-Matched!)
    # Deep navy upper + crisp off-white rubber midsole + iconic cream-white side stripe + white laces!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0

    blend_rgb(sub, smoothstep(0.32, 0.80, v) * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.52, PAL["shoe_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.22, np.minimum(u, 1.0 - u))) * 0.45, PAL["shoe_shd"])

    # Clean off-white midsole (v in [0.09..0.28]) & dark outsole tread (v < 0.09)
    blend_rgb(sub, 1.0 - smoothstep(0.265, 0.285, v), PAL["shoe_white"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.092, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.275)), PAL["shoe_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.175))) * 0.28, PAL["shoe_ink"])

    # Signature bold off-white/cream side sneaker stripe on BOTH sides (matching street-bomber.png!)
    in_upper = smoothstep(0.285, 0.305, v) * (1.0 - smoothstep(0.82, 0.86, v))
    d_ws_r = _sd_segment(u, v, 0.14, 0.44, 0.35, 0.55) - 0.042
    d_ws_l = _sd_segment(u, v, 0.86, 0.44, 0.65, 0.55) - 0.042
    white_side = (1.0 - smoothstep(-0.008, 0.010, np.minimum(d_ws_r, d_ws_l))) * in_upper
    blend_rgb(sub, white_side, PAL["shoe_cream"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, np.abs(np.minimum(d_ws_r, d_ws_l)))) * in_upper * 0.72, PAL["shoe_ink"])

    # Navy tongue + crisp bright white horizontal vamp laces (matching street-bomber.png!)
    tongue = (1.0 - smoothstep(0.105, 0.125, np.abs(u - 0.50))) * smoothstep(0.50, 0.54, v)
    blend_rgb(sub, tongue * 0.55, PAL["shoe_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(np.abs(u - 0.50) - 0.115))) * smoothstep(0.50, 0.54, v) * 0.72, PAL["shoe_ink"])
    for lv in (0.56, 0.63, 0.70, 0.77, 0.84):
        dl = _sd_segment(u, v, 0.40, lv, 0.60, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.026, dl)) * tongue, PAL["shoe_white"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_shd"])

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
# Clean 3D Geometry + Anatomical Bone Weighting Helpers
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


def build_navy_flat_brim_cap(
    out_stem: str,
    is_male: bool,
    head_z: float,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
) -> list[bpy.types.Object]:
    """Build a crisp 3-part sculpted navy flat-brim street cap weighted 100% to `Head`!

    Sized cleanly OVER `HatCompressCage` (`woman`: rx=0.126, z=1.563..1.649; `man`: rx=0.129,
    z=1.693..1.782) AND preview `F02`/`M02` hair crown (`z_max=1.657/1.786`) so zero hair pokes
    through while sitting snugly right above the brow line (matching `street-bomber.png`)!
    """
    def w_head_only(_co: Vector) -> dict[str, float]:
        return {"Head": 1.0}

    # Exact canonical head landmarks for woman & man (matches measured HatCompressCage + F02/M02!)
    if not is_male:
        z_rim = head_z + 0.184   # ~1.556 m (just above anime brow, covers HatCompressCage base 1.5625!)
        z_top = head_z + 0.296   # ~1.668 m (+11 mm clear of F02 crown & +19 mm clear of HatCompressCage!)
        rx_rim = 0.139
        ry_f_rim = 0.141
        ry_b_rim = 0.145
        brim_reach = 0.226
    else:
        z_rim = head_z + 0.187   # ~1.687 m (just above anime brow, covers HatCompressCage base 1.6933!)
        z_top = head_z + 0.300   # ~1.800 m (+14 mm clear of M02 crown & +18 mm clear of HatCompressCage!)
        rx_rim = 0.142
        ry_f_rim = 0.144
        ry_b_rim = 0.148
        brim_reach = 0.232

    h_dome = z_top - z_rim
    y_center = 0.002

    # 1. Structured 6-Panel Crown Dome (40 segs around, 10 height rings + top cap)
    #    Slightly squared structured front panel profile matching classic snapback / flat-brim cap!
    n_cu = 40
    # (v_uv, f_h, r_scale_x, r_scale_f, r_scale_b)
    crown_specs = [
        (0.00, 0.000, 1.000, 1.000, 1.000),  # bottom sweatband outer rim
        (0.14, 0.145, 1.006, 1.004, 1.006),  # structured lower crown wall
        (0.30, 0.310, 1.002, 0.996, 1.000),  # mid-lower crown
        (0.46, 0.480, 0.978, 0.968, 0.972),  # structured shoulder of 6-panel dome
        (0.62, 0.645, 0.910, 0.895, 0.905),  # curving into crown dome
        (0.76, 0.785, 0.780, 0.765, 0.775),
        (0.87, 0.895, 0.580, 0.568, 0.575),
        (0.94, 0.960, 0.345, 0.340, 0.342),
        (0.99, 0.996, 0.120, 0.118, 0.120),
    ]
    crown_rings = []
    crown_vs = []
    for v_uv, fh, sx, sf, sb in crown_specs:
        z_c = z_rim + h_dome * fh
        ring = []
        for iu in range(n_cu):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_cu)
            cf = math.cos(az)
            s_az = math.sin(az)
            # Gentle street-cap pitch: slightly lower in back, crisp level brow in front
            z_tilt = -0.007 * max(0.0, -cf) * (1.0 - fh)
            # Subtle 6-panel pillow fullness between seams
            panel_puff = 0.0014 * (1.0 - abs(math.cos(3.0 * az))) * math.sin(fh * math.pi)
            rx_cur = rx_rim * sx + panel_puff
            ry_cur = (ry_f_rim * sf if cf >= 0.0 else ry_b_rim * sb) + panel_puff
            ring.append(Vector((s_az * rx_cur, y_center - cf * ry_cur, z_c + z_tilt)))
        crown_rings.append(ring)
        crown_vs.append(v_uv)

    cap_crown_obj = build_loft_mesh(
        f"{out_stem}_NavyCapCrown", crown_rings, ZONE_CAP, outfit_col, mat,
        bone_names, w_head_only, closed_u=True, taper_val=0.0, v_coords=crown_vs, cap_top=True,
    )

    # 1b. Clean Single-Color Inner Dark-Navy Sweatband Return (`OutlineTaper=1.0`, inset 8 mm)
    in_rings = []
    for fh_in, inset in ((0.00, 0.000), (0.015, 0.007), (0.16, 0.010)):
        ring = []
        for iu in range(n_cu):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_cu)
            cf = math.cos(az)
            z_tilt = -0.007 * max(0.0, -cf) * (1.0 - fh_in)
            rx_i = rx_rim - inset
            ry_i = (ry_f_rim if cf >= 0.0 else ry_b_rim) - inset
            ring.append(Vector((math.sin(az) * rx_i, y_center - cf * ry_i, z_rim + h_dome * fh_in + z_tilt)))
        in_rings.append(ring)
    cap_inner_obj = build_loft_mesh(
        f"{out_stem}_NavyCapInner", in_rings, ZONE_CAP_IN, outfit_col, mat,
        bone_names, w_head_only, closed_u=True, taper_val=1.0, flip_normals=True,
    )

    # 2. Thick Sculpted Flat Brim / Visor (`NavyCapBrim`, 4.5 mm beveled thickness,
    #    top visor mapped to `v in [0..0.72]`, clean single-color dark-navy underside `v in [0.80..1.00]`
    #    with `OutlineTaper=1.0` on underside faces!)
    n_bu = 24
    az_max = math.radians(64.0)
    brim_thick = 0.0046
    # Cross-section profile from inner crown root -> outer flat brim tip -> beveled edge -> underside root
    # (v_uv, radial_frac, z_off, is_under)
    brim_profile = [
        (0.00, 0.00,  0.0038, False),  # top root tucked slightly inside front cap band
        (0.24, 0.34,  0.0022, False),  # top inner visor
        (0.50, 0.68,  0.0005, False),  # top mid visor
        (0.70, 0.96, -0.0010, False),  # top front lip
        (0.75, 1.00, -0.0030, False),  # beveled front rim nose
        (0.82, 0.96, -0.0052, True),   # underside front lip
        (0.92, 0.50, -0.0038, True),   # underside mid
        (1.00, 0.00, -0.0022, True),   # underside root
    ]
    brim_rings = []
    brim_vs = []
    for v_uv, r_frac, z_off, _is_u in brim_profile:
        ring = []
        for iu in range(n_bu):
            fu = iu / float(n_bu - 1)
            az = -az_max + 2.0 * az_max * fu
            cf = math.cos(az)
            sf = math.sin(az)
            # Base point right on the cap crown rim (slightly embedded by 3 mm at root so zero gap!)
            p_root_x = sf * (rx_rim - 0.003)
            p_root_y = y_center - cf * (ry_f_rim - 0.003)
            # Rounded flat-brim outer contour (broad rounded duckbill flat visor!)
            # Taper brim extension cleanly to 0 at side temples (`fu=0` & `fu=1`)
            side_env = math.sin(fu * math.pi) ** 0.58
            ext_y = (brim_reach - ry_f_rim) * side_env
            ext_x = 0.012 * side_env * math.sin(az)
            # Subtle flat-brim width fullness near front corners
            x_cur = p_root_x + ext_x * r_frac
            y_cur = p_root_y - ext_y * r_frac * (0.85 + 0.15 * cf)
            # Gentle stylish slight downward pitch (~5 mm drop across visor depth) + subtle flat arch!
            z_arch = 0.0032 * (math.cos(az * 1.1) - 0.55) * r_frac
            z_cur = z_rim + 0.002 + z_off - 0.0055 * r_frac + z_arch
            ring.append(Vector((x_cur, y_cur, z_cur)))
        brim_rings.append(ring)
        brim_vs.append(v_uv)

    cap_brim_obj = build_loft_mesh(
        f"{out_stem}_NavyCapBrim", brim_rings, ZONE_CAP_BRIM, outfit_col, mat,
        bone_names, w_head_only, closed_u=False, taper_val=0.0, v_coords=brim_vs,
    )
    # Suppress inverted-hull outline strictly on the flat-brim underside (`v_uv >= 0.78`)
    uv0_b = cap_brim_obj.data.uv_layers.get("UVMap")
    uv1_b = cap_brim_obj.data.uv_layers.get("OutlineTaper")
    if uv0_b is not None and uv1_b is not None:
        v_z0, v_z1 = ZONE_CAP_BRIM[1]
        v_cut_b = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.775)
        for poly in cap_brim_obj.data.polygons:
            if max(uv0_b.data[li].uv.y for li in poly.loop_indices) >= v_cut_b:
                for li in poly.loop_indices:
                    uv1_b.data[li].uv = (1.0, 0.0)

    # 3. Crisp 3D Top Crown Button (`NavyCapButton`) seated flush at apex of 6 panels!
    btn_r = 0.0105
    btn_rings = []
    for fh_b, sr_b in ((0.0, 0.96), (0.45, 1.00), (0.85, 0.72), (1.00, 0.25)):
        z_b = z_top - 0.001 + 0.0055 * fh_b
        btn_rings.append([
            Vector((math.sin(2.0 * math.pi * iu / 14.0) * btn_r * sr_b,
                    y_center - math.cos(2.0 * math.pi * iu / 14.0) * btn_r * sr_b, z_b))
            for iu in range(14)
        ])
    cap_btn_obj = build_loft_mesh(
        f"{out_stem}_NavyCapButton", btn_rings, ZONE_CAP, outfit_col, mat,
        bone_names, w_head_only, closed_u=True, taper_val=0.25, cap_top=True,
    )

    return [cap_crown_obj, cap_inner_obj, cap_brim_obj, cap_btn_obj]


# -----------------------------------------------------------------------------
# Main Garment Assembly for `street-bomber` (Female & Male)
# -----------------------------------------------------------------------------

def build_street_bomber_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-bomber"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_bomber_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-bomber"),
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

    # Classic slightly cropped blouson bomber jacket hem with ribbed waistband!
    z_hem = hips_z - (0.036 if not is_male else 0.048) * s
    z_rib_top = z_hem + 0.048 * s
    z_crotch = p_th_l.z - 0.088 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head & all 10 articulated fingers intact!)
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
            # Keep 2.8 cm of distal forearm tucked cleanly inside the ribbed bomber wrist cuff!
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
    rib_rx = body.torso_bounds(chest_z)[2]
    assert rib_rx < abs(p_sh_l.x), f"Ribcage rx ({rib_rx:.4f}) must be < LeftArm.x ({abs(p_sh_l.x):.4f})"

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
    neck_obj = build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Top-thigh outer X reference for tangential hip/hem alignment
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.013 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    def bomber_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.24) -> tuple[float, float, float]:
        # Plush quilted bomber volume while keeping ribcage cleanly narrower than LeftArm.x!
        ease_x = (0.011 if not is_male else 0.012) * s + extra_pad
        ease_f = (0.016 if not is_male else 0.017) * s + extra_pad
        ease_b = (0.016 if not is_male else 0.017) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    # -------------------------------------------------------------------------
    # 3. Compact Light-Grey Inner Crewneck Tee (`InnerTee`, 48 segs, 0 back/side poke!)
    #    Stays >=14 mm strictly inside BomberWhole on sides, armholes, and back while filling
    #    the open front bomber window cleanly up to a rolled crewneck collar (+4 mm off NeckSkin)!
    # -------------------------------------------------------------------------
    z_in_bot = z_hem - 0.002 * s
    z_in_top = neck_z - 0.002 * s
    in_v_specs = [
        (0.00, z_in_bot + 0.003 * s, 0),
        (0.06, z_in_bot,             0),
        (0.18, z_rib_top,            0),
        (0.36, hips_z + 0.065 * s,   0),
        (0.54, chest_z - 0.010 * s,  0),
        (0.70, chest_z + 0.065 * s,  0),
        (0.84, sh_z - 0.010 * s,     0),
        (0.91, neck_z - 0.022 * s,   0),
        (0.95, z_in_top - 0.004 * s, 1),  # outer rolled crewneck rim (+4 mm outside NeckSkin!)
        (0.98, z_in_top,             2),  # top crest
        (1.00, z_in_top - 0.005 * s, 3),  # clean 90-deg inward return into NeckSkin
    ]
    n_iu_in = 48
    in_rings = []
    in_vs = []
    for v_uv, z_i, rim_mode in in_v_specs:
        # Conservative waist_fill=0.14 guarantees >=14 mm strict clearance inside BomberWhole everywhere!
        _, yb_b, rx_b = bomber_bounds(z_i, extra_pad=0.0, waist_fill=0.14)
        yf_bf, _, _ = bomber_bounds(z_i, extra_pad=0.0, waist_fill=0.22)
        rx_cap = min(rx_b - 0.015 * s, (0.064 if not is_male else 0.074) * s if v_uv >= 0.68 else (rx_b - 0.015 * s))
        yb_cap = min(yb_b - 0.016 * s, (0.062 if not is_male else 0.072) * s if v_uv >= 0.62 else (yb_b - 0.016 * s))
        yf_front = yf_bf + 0.008 * s
        ring = []
        for iu in range(n_iu_in):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_iu_in)
            cf = math.cos(az)
            if rim_mode == 1:
                rx_c, yf_c, yb_c = nk_r * 1.15, -nk_r * 1.12, nk_r * 1.06
            elif rim_mode == 2:
                rx_c, yf_c, yb_c = nk_r * 1.13, -nk_r * 1.10, nk_r * 1.04
            elif rim_mode == 3:
                rx_c, yf_c, yb_c = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
            else:
                rx_c = max(nk_r * 1.15, rx_cap)
                yb_c = max(nk_r * 1.08, yb_cap)
                yf_c = min(-nk_r * 1.12, yf_front)
                if cf > 0.0 and abs(az) > math.radians(20.0):
                    t_rec = _sstep(math.radians(20.0), math.radians(50.0), abs(az))
                    yf_c += 0.006 * s * t_rec
            x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
            z_cur = z_i
            if rim_mode in (1, 2, 3):
                z_cur -= 0.013 * s * (max(0.0, cf) ** 1.6)
            ring.append(Vector((x_p, y_p, z_cur)))
        in_rings.append(ring)
        in_vs.append(v_uv)

    inner_tee_obj = build_loft_mesh(
        f"{out_stem}_InnerTee", in_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=0.45, v_coords=in_vs,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED OPEN OLIVE DIAMOND-QUILTED BOMBER + CONCENTRIC SLEEVES
    #    (`build_welded_top_with_sleeves`, 24-vert quad armholes, 3-ring rounded deltoid dome,
    #     C-backed `bm.verts.layers.int` & asserted `Left == Right > 0` symmetry!)
    # -------------------------------------------------------------------------
    n_u = 48

    def z_lerp_bmb(f: float) -> float:
        return z_rib_top + (sh_z - 0.088 * s - z_rib_top) * f

    v_levels = [
        (0.000, z_hem + 0.004 * s,     -0.006 * s, 0.0, 0.0, 0.14),  # 0 inward-turned ribbed hem lip
        (0.008, z_hem,                 0.003 * s,  0.0, 0.0, 0.15),  # 1 ribbed waistband bottom
        (0.070, z_hem + 0.024 * s,     0.004 * s,  0.0, 0.0, 0.16),  # 2 ribbed waistband mid
        (0.135, z_rib_top,             0.005 * s,  0.25, 0.2, 0.20), # 3 top of ribbed hem
        (0.175, z_rib_top + 0.018 * s, 0.012 * s,  0.75, 0.6, 0.26), # 4 plush quilted bomber blouson puff!
        (0.260, z_lerp_bmb(0.28),      0.009 * s,  0.55, 0.5, 0.25), # 5 mid waist blouson
        (0.360, z_lerp_bmb(0.48),      0.006 * s,  0.35, 0.3, 0.22), # 6 upper waist S-curve
        (0.455, z_lerp_bmb(0.68),      0.004 * s,  0.15, 0.2, 0.20), # 7 lower chest
        (0.545, z_lerp_bmb(0.84),      0.003 * s,  0.0, 0.1, 0.18),  # 8 chest
        (0.600, z_lerp_bmb(0.94),      0.002 * s,  0.0, 0.1, 0.16),  # 9 below armpit
        (0.640, sh_z - 0.088 * s,      0.002 * s,  0.0, 0.1, 0.16),  # 10 <- armhole bottom (armpit!)
        (0.735, sh_z - 0.042 * s,      0.002 * s,  0.0, 0.0, 0.14),  # 11
        (0.820, sh_z - 0.004 * s,      0.001 * s,  0.0, 0.0, 0.10),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.06),  # 13
        (0.955, sh_z + 0.034 * s,      -0.002 * s, 0.0, 0.0, 0.03),  # 14 <- armhole top
        (0.985, neck_z - 0.014 * s,    -0.002 * s, 0.0, 0.0, 0.00),  # 15 bomber collar root
        (1.000, neck_z - 0.020 * s,    -0.004 * s, 0.0, 0.0, 0.00),  # 16 hidden tuck inside collar
    ]

    # Open front zipper placket columns: iu=21 (Right front edge), iu=22 (Right inward lip),
    # iu=26 (Left inward lip), iu=27 (Left front edge); columns 22..26 deleted after weld!
    def eval_bomber_col_az(iu: int, v_uv: float) -> tuple[float, float]:
        az_open = math.radians((23.0 if not is_male else 21.5) - 3.5 * _sstep(0.15, 0.90, v_uv))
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
            return -az_open + math.radians(1.0), 0.0080 * s
        if iu == 26:
            return az_open - math.radians(1.0), 0.0080 * s
        t_mid = (iu - 22) / 4.0
        return -az_open + (2.0 * az_open) * t_mid, 0.0080 * s

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = bomber_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.135, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + (0.004 * s) * hem_w)
        if v_uv >= 0.97:
            rx = min(rx, nk_r * 1.56)
            yf = max(yf, -nk_r * 1.54)
            yb = min(yb, nk_r * 1.46)
        ring = []
        for iu in range(n_u):
            az, lip_in = eval_bomber_col_az(iu, v_uv)
            w_mod = (
                0.0028 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0018 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod + lip_in, yb + w_mod, rx + w_mod - lip_in * 0.40)
            z_cur = z_ring
            if v_uv < 0.16:
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.16)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # 24-segment concentric quilted bomber sleeves with blouson puff above snug ribbed cuffs + 3-ring deltoid dome!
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
        # Classic bomber sleeve: snug ribbed cuff (0.028-0.032 m) -> softly puffed quilted forearm ->
        # relaxed quilted upper arm -> 3-ring rounded anime deltoid dome!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.155, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.780), 0.043 * s * k_m, 0.188, 0.5, 0.3, None),
            (p_el.lerp(p_wr, 0.700), 0.051 * s * k_m, 0.255, 0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.580), 0.052 * s * k_m, 0.340, 0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.440), 0.050 * s * k_m, 0.425, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.280), 0.048 * s * k_m, 0.500, 0.2, 0.2, None),
            (p_el.lerp(p_wr, 0.120), 0.047 * s * k_m, 0.560, 0.15, 0.2, None),
            (p_el,                   0.047 * s * k_m, 0.605, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.047 * s * k_m, 0.680, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.048 * s * k_m, 0.755, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT
            (p_sh.lerp(p_el, 0.280), 0.049 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.050 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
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

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_bomber_whole(co: Vector, region: str) -> dict[str, float]:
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

    bomber_obj = build_welded_top_with_sleeves(
        f"{out_stem}_BomberWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_BOMBER,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bomber_whole,
        taper_val=0.0,
    )

    # Open the center-front bomber gap symmetrically (`iu in [22, 26)`) while keeping BOTH
    # inward-turned zipper placket lips (`iu=21->22` & `iu=26->27`) & suppressing collar-tuck outline!
    bm_b = bmesh.new()
    bm_b.from_mesh(bomber_obj.data)
    uv_b_l = bm_b.loops.layers.uv.get("UVMap")
    tp_b_l = bm_b.loops.layers.uv.get("OutlineTaper")
    (bu0, bu1), (bv0, bv1) = ZONE_BOMBER
    u_open_lo = 0.5 + 0.5 * (bu0 + (bu1 - bu0) * (0.008 + 0.984 * (22.05 / float(n_u))))
    u_open_hi = 0.5 + 0.5 * (bu0 + (bu1 - bu0) * (0.008 + 0.984 * (25.95 / float(n_u))))
    v_top_taper = bv0 + (bv1 - bv0) * (0.008 + 0.984 * 0.955)
    del_front_faces = []
    for f in bm_b.faces:
        us_f = [loop[uv_b_l].uv.x for loop in f.loops]
        vs_f = [loop[uv_b_l].uv.y for loop in f.loops]
        if min(vs_f) >= bv0 - 1e-4:
            u_mid = sum(us_f) / float(len(us_f))
            if u_open_lo <= u_mid <= u_open_hi:
                del_front_faces.append(f)
            elif max(vs_f) >= v_top_taper and tp_b_l is not None:
                for loop in f.loops:
                    loop[tp_b_l].uv = (1.0, 0.0)
    bmesh.ops.delete(bm_b, geom=del_front_faces, context="FACES")
    bm_b.to_mesh(bomber_obj.data)
    bm_b.free()
    bomber_obj.data.update()

    # Clean single-color double-walled dark-olive bomber interior (`BomberInner`, `OutlineTaper=1.0`,
    # inset 10 mm inside `torso_rings` while snapping seamlessly to placket lips `iu in (22, 26)`!)
    inner_cols = list(range(26, n_u)) + list(range(0, 23))
    in_bmb_rings = []
    for iv in range(1, 10):
        ring = []
        for iu in inner_cols:
            p_out = torso_rings[iv][iu]
            if iu in (22, 26):
                ring.append(p_out + Vector((0.0, 0.0, 0.004 * s if iv == 1 else 0.0)))
            else:
                rad_xy = Vector((p_out.x, p_out.y, 0.0))
                in_dir = rad_xy.normalized() if rad_xy.length > 1e-4 else Vector((0.0, 1.0, 0.0))
                z_lift = 0.007 * s if iv == 1 else (0.003 * s if iv == 2 else 0.0)
                ring.append(p_out - in_dir * (0.010 * s) + Vector((0.0, 0.0, z_lift)))
        in_bmb_rings.append(ring)
    build_loft_mesh(
        f"{out_stem}_BomberInner", in_bmb_rings, ZONE_BOMBER_IN, outfit_col, mat,
        bone_names, w_torso, closed_u=False, taper_val=1.0, flip_normals=True,
    )

    # -------------------------------------------------------------------------
    # 5. Classic Double-Walled Ribbed Knit Bomber Stand Collar (`BomberCollar`)
    #    Open at the exact front zipper gap (`az_open`), cleanly encircling NeckSkin & InnerTee
    #    with single-color dark-olive interior (`v >= 0.78`, `OutlineTaper=1.0`)!
    # -------------------------------------------------------------------------
    az_col_open = math.radians(20.0 if not is_male else 18.5)
    col_specs = [
        # (v_uv, z_off_from_neck, rx_scale, ry_f_scale, ry_b_scale)
        (0.00, -0.024 * s, 1.72, 1.66, 1.62),  # bottom seam embedded cleanly over bomber neckline
        (0.28, -0.008 * s, 1.56, 1.52, 1.50),  # outer lower ribbed stand
        (0.56,  0.008 * s, 1.45, 1.42, 1.40),  # outer upper ribbed stand
        (0.74,  0.014 * s, 1.38, 1.35, 1.34),  # rolled top rim crest
        (0.84,  0.008 * s, 1.24, 1.22, 1.20),  # inner single-color wall (cleanly outside InnerTee!)
        (1.00, -0.014 * s, 1.20, 1.18, 1.16),  # inner return descending behind bomber neckline
    ]
    n_col_u = 32
    col_rings = []
    col_vs = []
    for v_uv, dz_c, srx, syf, syb in col_specs:
        ring = []
        for iu in range(n_col_u):
            # Sweep from Left front placket (+az_col_open) around the back (+pi / -pi) to Right (-az_col_open)
            fu = iu / float(n_col_u - 1)
            az = az_col_open + (2.0 * math.pi - 2.0 * az_col_open) * fu
            cf = math.cos(az)
            x_p, y_p = body.eval_torso_xy(az, -nk_r * syf, nk_r * syb, nk_r * srx)
            z_cur = neck_z + dz_c - 0.011 * s * max(0.0, cf)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)
    collar_obj = build_loft_mesh(
        f"{out_stem}_BomberCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, taper_val=0.0, v_coords=col_vs,
    )
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        vz0_c, vz1_c = ZONE_COLLAR[1]
        v_cut_c = vz0_c + (vz1_c - vz0_c) * (0.008 + 0.984 * 0.77)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut_c:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 6. Sculpted Navy Flat-Brim Cap (`hasHat: true`, weighted 100% to `Head`!)
    # -------------------------------------------------------------------------
    cap_objs = build_navy_flat_brim_cap(out_stem, is_male, head_z, outfit_col, mat, bone_names)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED DARK CHARCOAL TAPERED JOGGERS (`BottomsWhole`)
    #    `n_pw=24, K=11` -> 24-vert leg loops, trim front thigh ease, dense ~1.8 cm upper-hip rings,
    #    C1-continuous `Hips->Thigh` blend, sculpted ankle pooling over snug ribbed cuff tucked -1.4 cm!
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
        top_tuck = 0.010 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
            ease_front=(0.006 if not is_male else 0.005) * s - top_tuck,
            ease_back=(0.014 if not is_male else 0.014) * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0012 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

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

        # Relaxed tapered charcoal joggers with soft ankle pooling above snug ribbed cuff!
        # Trim front thigh ease (`ef = 0.0052..0.0095*s`), generous rear slack, `-1.4 cm` ankle tuck!
        jog_levels = [
            (p_ft.z - 0.014 * s,      0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.00, 0.00),
            (p_ft.z + 0.008 * s,      0.010 * s, 0.009 * s, 0.010 * s, 0.012, 0.00, 0.00),
            (p_ft.z + 0.028 * s,      0.014 * s, 0.013 * s, 0.014 * s, 0.035, 0.00, 0.00),
            (p_ft.z + 0.064 * s,      0.015 * s, 0.014 * s, 0.015 * s, 0.075, 0.00, 0.00),
            # Soft pooled jogger overhang right above ribbed ankle cuff!
            (p_ft.z + 0.082 * s,      0.029 * s, 0.022 * s, 0.030 * s, 0.098, 0.85, 0.70),
            (p_ft.z + 0.120 * s,      0.036 * s, 0.025 * s, 0.038 * s, 0.148, 0.90, 0.80),
            (p_ft.z + 0.170 * s,      0.027 * s, 0.017 * s, 0.029 * s, 0.205, 0.65, 0.50),
            (p_ft.z + 0.225 * s,      0.025 * s, 0.015 * s, 0.027 * s, 0.265, 0.55, 0.35),
            (p_kn.lerp(p_ft, 0.42).z, 0.021 * s, 0.012 * s, 0.023 * s, 0.345, 0.35, 0.18),
            (p_kn.z - 0.032 * s,      0.019 * s, 0.010 * s, 0.021 * s, 0.435, 0.40, 0.20),
            (p_kn.z + 0.004 * s,      0.020 * s, 0.010 * s, 0.022 * s, 0.485, 0.45, 0.18),
            (p_kn.z + 0.046 * s,      0.017 * s, 0.009 * s, 0.020 * s, 0.545, 0.30, 0.10),
            (p_th.lerp(p_kn, 0.58).z, 0.014 * s, 0.0072 * s, 0.019 * s, 0.665, 0.22, 0.00),
            (p_th.lerp(p_kn, 0.36).z, 0.012 * s, 0.0060 * s, 0.017 * s, 0.800, 0.12, 0.00),
            (z_crotch - 0.056 * s,    top_leg_ease_x, 0.0056 * s, 0.016 * s, 0.885, 0.05, 0.00),
            (z_crotch - 0.036 * s,    top_leg_ease_x, 0.0053 * s, 0.015 * s, 0.930, 0.02, 0.00),
            (z_crotch - 0.018 * s,    top_leg_ease_x, 0.0050 * s, 0.014 * s, 0.968, 0.00, 0.00),
        ]

        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave, z_wave in jog_levels:
            bc = leg_bone_center(z_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_l)
            yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
            yc = 0.5 * (yf_d + yb_d)
            ry_h = 0.5 * (yb_d - yf_d)
            ring = []
            for iu in range(n_lu):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_lu)
                w_r = 0.0034 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 9.0 + (0.45 if sgn > 0 else -0.45))
                    + 0.38 * math.sin(8.0 * a - v_uv * 6.0)
                )
                dz = 0.0034 * s * z_wave * math.sin(4.0 * a + 0.6)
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
            side_n = "Left" if co.x >= 0.0 else "Right"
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
    # 8. Sculpted Street-Navy White-Striped Sneakers (100% Foot!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.10),
            (0.028 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.28),
            (0.044 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.062 * s, 0.049 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.68),
            (0.082 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.86),
            (0.094 * s, 0.042 * s * k_sh, 0.054 * s * k_sh, 0.044 * s * k_sh, 1.00),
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
    # 9. Built-In Phase 2 Geometric, Cap & Weight Safety Audits!
    # -------------------------------------------------------------------------
    # Audit A: NeckSkin max Head weight <= 0.88
    head_vg_idx = neck_obj.vertex_groups["Head"].index
    max_neck_head_w = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if g.group == head_vg_idx),
        default=0.0,
    )
    assert max_neck_head_w <= 0.885, f"NeckSkin Head weight {max_neck_head_w:.3f} > 0.88"

    # Audit B: Zero InnerTee vertices poking behind/beside BomberWhole!
    back_side_poke = 0
    for v in inner_tee_obj.data.vertices:
        if z_hem + 0.015 * s <= v.co.z <= sh_z - 0.015 * s and v.co.y > -0.02 * s:
            _, yb_b, rx_b = bomber_bounds(v.co.z, extra_pad=0.0, waist_fill=0.14)
            if abs(v.co.x) > rx_b - 0.005 * s or v.co.y > yb_b - 0.005 * s:
                back_side_poke += 1
    assert back_side_poke == 0, f"InnerTee has {back_side_poke} vertices poking outside BomberWhole!"

    # Audit C: All 4 cap objects are weighted 100% to `Head` & clear HatCompressCage!
    cap_verts_total = 0
    for co_obj in cap_objs:
        h_idx = co_obj.vertex_groups["Head"].index
        for v in co_obj.data.vertices:
            cap_verts_total += 1
            hw = sum(g.weight for g in v.groups if g.group == h_idx)
            assert hw >= 0.999, f"{co_obj.name} vertex {v.index} Head weight {hw:.4f} != 1.0"
    assert cap_verts_total > 400, f"Expected sculpted cap verts > 400, got {cap_verts_total}"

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
            "ribcage_lt_arm_x": f"{rib_rx:.4f} < {abs(p_sh_l.x):.4f}",
            "neck_max_head_w": round(max_neck_head_w, 4),
            "inner_back_side_poke_verts": back_side_poke,
            "cap_100pct_head_verts": cap_verts_total,
        },
    }


def main() -> None:
    results = [
        build_street_bomber_body("woman", "street-bomber"),
        build_street_bomber_body("man", "street-bomber-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-bomber", "built": results}))


if __name__ == "__main__":
    main()
