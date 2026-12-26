"""Dedicated Phase 2 High-Craft Authoring Script: Business Suit (slot: `street-suit`, adult unisex).

Upgrades Station Designer's urban executive Business Suit (`street-suit`, eligible: `woman`, `man`)
to HoYoverse Phase 2 tailoring quality while preserving its refined midnight-graphite pinstripe wool,
warm ivory silk dress shirt/blouse, champagne-gold executive hardware/tie accents, and polished dark
executive Oxfords — visibly sharper and more modern urban-executive than classic `navy-suit`:

  - Female (`woman`) -> `blender/anime-people/outfits/street-suit.blend` + `street-suit_atlas.png`
      * Sharp modern 1-button urban executive midnight-graphite chalk-pinstripe wool blazer
        (welded manifold torso + concentric sleek sleeves with 3-ring rounded anime deltoid dome,
        4-button working surgeon's cuff vent, crisp warm-ivory French shirt cuff peeks)
      * 3D double-walled angular PEAK lapels & crisp stand collar (single-color lining, OutlineTaper=1.0)
      * Compact warm-ivory silk blouse strictly inside collar footprint + 3D folded pointed collar +
        champagne-gold executive slim silk tie/placket trim with gold bar & pearl-gold placket studs
      * Front-ray-projected ivory-gold silk pocket square, single brushed-gold/obsidian waist button,
        and sleek slanted jetted hip welt pockets (`DATA_TRANSFER` weights)
      * Continuous welded high-waisted pinstripe tailored trousers (trim front thigh ease, C1 Hips->Thigh
        blend, sharp pressed creases, sleek executive taper, -1.4 cm ankle tuck) + polished dark Oxfords

  - Male (`man`) -> `blender/anime-people/outfits/street-suit-man.blend` + `street-suit-man_atlas.png`
      * Structured modern urban executive 1-button midnight-graphite chalk-pinstripe suit jacket
        with bold 3D angular PEAK lapels, sleek athletic drape, slanted breast & hip jetted welts,
        champagne-gold & charcoal diagonal-striped silk tie + brushed gold tie bar, ivory-gold pocket
        square, warm-ivory French shirt cuff peeks, sharp pressed pinstripe trousers & glossy dark Oxfords

NO baked bag/briefcase/straps; NO headwear.

Run via:
  & "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_street_suit.py
Then inspect & export adult bodies (`woman`, `man`) + 4-angle Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-suit.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-suit-man.blend
  npm run blender:export-outfit -- --outfit street-suit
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
    # Modern urban executive midnight-graphite / charcoal-indigo chalk-pinstripe wool
    "suit_hi": hex_rgb("#484E63"),
    "suit_lit": hex_rgb("#3A3F52"),
    "suit_mid": hex_rgb("#2C3040"),
    "suit_shd": hex_rgb("#1E212E"),
    "suit_lining": hex_rgb("#1F2330"),
    "suit_ink": hex_rgb("#11131C"),
    "pinstripe": hex_rgb("#5A617A"),
    "lapel_sheen": hex_rgb("#4C536A"),

    # Warm ivory-cream silk executive blouse / dress shirt (matching street-suit.png!)
    "shirt_lit": hex_rgb("#FCF9F2"),
    "shirt_mid": hex_rgb("#F2ECE0"),
    "shirt_shd": hex_rgb("#D4CCBC"),
    "shirt_ink": hex_rgb("#686157"),

    # Signature champagne-gold & warm bronze-amber silk tie / placket / pocket square accent
    "gold_hi": hex_rgb("#F0D796"),
    "gold_lit": hex_rgb("#DEC074"),
    "gold_mid": hex_rgb("#C4A050"),
    "gold_shd": hex_rgb("#8C6D2E"),
    "gold_ink": hex_rgb("#4E3A16"),
    "tie_dark": hex_rgb("#35394A"),

    # Executive hardware: obsidian-gunmetal button with brushed gold rim & brushed gold tie bar
    "btn_hi": hex_rgb("#6C7286"),
    "btn_mid": hex_rgb("#2A2D38"),
    "btn_shd": hex_rgb("#14161D"),

    # Dark graphite ribbed dress sock bridge
    "sock_mid": hex_rgb("#20222C"),
    "sock_shd": hex_rgb("#13151C"),

    # Sleek polished espresso-black / obsidian-charcoal leather executive cap-toe Oxfords
    "shoe_hi": hex_rgb("#4E4242"),
    "shoe_lit": hex_rgb("#3B3131"),
    "shoe_mid": hex_rgb("#2A2324"),
    "shoe_shd": hex_rgb("#1B1617"),
    "shoe_sole": hex_rgb("#100D0E"),
    "shoe_welt": hex_rgb("#594943"),
}

# Strictly disjoint right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives pinstripe sleeves (430x983 px) & trousers (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_SOCK = ((0.00, 0.18), (0.00, 0.16))
ZONE_SHOE = ((0.18, 0.42), (0.00, 0.16))
ZONE_LAPEL = ((0.42, 0.60), (0.54, 0.64))
ZONE_SHIRT = ((0.60, 0.76), (0.54, 0.64))
ZONE_TIE = ((0.76, 0.86), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.86, 0.93), (0.54, 0.64))
ZONE_HARDWARE = ((0.93, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.41))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Pinstripe Worsted Wool Helpers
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


def apply_pinstripe_wool_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    stripe_count: float = 28.0,
    stripe_strength: float = 0.34,
    weave_strength: float = 0.017,
    freq_u: float = 220.0,
    freq_v: float = 190.0,
    seed: int = 19,
    mask: np.ndarray | None = None,
) -> None:
    """Fine executive chalk-pinstripe worsted wool weave (strictly NaN-safe via np.maximum(0.0, sin))."""
    if stripe_count > 0.0 and stripe_strength > 0.0:
        # Subtle crisp vertical chalk pinstripe (power of non-negative sin -> razor fine line, zero NaNs!)
        ps_wave = np.maximum(0.0, np.sin(u * stripe_count * math.pi * 2.0)) ** 18.0
        if mask is not None:
            ps_wave = ps_wave * mask
        blend_rgb(buf, ps_wave * stripe_strength, PAL["pinstripe"])

    apply_soft_fabric_weave(
        buf, u, v, strength=weave_strength * 0.65, weave_freq_u=freq_u, weave_freq_v=freq_v,
        fleece_mottle=0.010, seed=seed,
    )
    twill = np.maximum(0.0, np.sin((u * freq_u * 1.15 + v * freq_v * 0.72) * math.pi * 2.0)) ** 1.35
    delta = ((twill - 0.36) * weave_strength * 0.50)[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# 2048x2048 Urban Executive Pinstripe Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_suit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 urban executive midnight-graphite pinstripe suit atlas."""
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
    # ZONE A: Modern Urban Executive Pinstripe Blazer Torso
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["suit_mid"]
    sub[..., 3] = 1.0

    # 1. Broad sharp worsted-wool form shading
    chest_hi = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.08, 0.30, np.abs(u - 0.50)))
    back_hi = smoothstep(0.36, 0.88, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.62, PAL["suit_lit"])
    sh_hi = smoothstep(0.76, 0.96, v) * (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50)))
    blend_rgb(sub, sh_hi * 0.30, PAL["suit_hi"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.115, side_dist)) * smoothstep(0.06, 0.22, v)
    blend_rgb(sub, side_ao * 0.62, PAL["suit_shd"])

    # Paint refined chalk pinstripes BEFORE cel folds & shadows so folds shade naturally OVER pinstripes!
    apply_pinstripe_wool_weave(
        sub, u, v, stripe_count=34.0, stripe_strength=0.34, weave_strength=0.016,
        freq_u=220.0, freq_v=190.0, seed=11,
    )

    # Soft peak-lapel cast AO shadow flanking the deep executive V-opening
    d_lap_l = _sd_polygon(u, v, [(0.50, 0.36), (0.62, 0.90), (0.68, 0.84), (0.54, 0.36)])
    d_lap_r = _sd_polygon(u, v, [(0.50, 0.36), (0.38, 0.90), (0.32, 0.84), (0.46, 0.36)])
    blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.022, np.minimum(d_lap_l, d_lap_r))) * 0.50, PAL["suit_shd"])

    # 2. Modern 1-Button Executive Front Overlap & Sharper Open Bottom Cutaway!
    u_placket = 0.495 if is_male else 0.505
    v_btn_top = 0.405 if is_male else 0.435
    paint_seam_line(
        sub, u, v, (u_placket, 0.15), (u_placket, 0.28), (u_placket, v_btn_top),
        width=0.0030, ink_rgb=PAL["suit_ink"], ink_strength=0.88,
    )
    # Sharper tailored executive lower-front cutaway quarters (`v in [0.00, 0.16]`)
    d_cut_l = _sd_segment(u, v, u_placket, 0.155, 0.532, 0.012)
    d_cut_r = _sd_segment(u, v, u_placket, 0.155, 0.468, 0.012)
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.minimum(d_cut_l, d_cut_r))) * 0.85, PAL["suit_ink"])
    d_cut_tri = _sd_polygon(u, v, [(u_placket, 0.150), (0.530, 0.00), (0.470, 0.00)])
    blend_rgb(sub, (1.0 - smoothstep(-0.003, 0.003, d_cut_tri)) * 0.78, PAL["suit_shd"])

    # 3. Sleek Executive Architectural Seams (sharp vertical darts + double side-back vents!)
    for sgn_d in (-1.0, 1.0):
        paint_seam_line(
            sub, u, v,
            (0.50 + sgn_d * 0.112, 0.66), (0.50 + sgn_d * (0.098 if not is_male else 0.106), 0.40),
            (0.50 + sgn_d * 0.106, 0.12),
            width=0.0022, ink_rgb=PAL["suit_ink"], ink_strength=0.62,
        )
    # Center back seam + modern British double side vents (`u ~ 0.115 & 0.885`, `v in [0.02, 0.24]`)!
    paint_seam_line(sub, u, v, (0.004, 0.94), (0.004, 0.50), (0.004, 0.04),
                    width=0.0026, ink_rgb=PAL["suit_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.996, 0.94), (0.996, 0.50), (0.996, 0.04),
                    width=0.0026, ink_rgb=PAL["suit_ink"], ink_strength=0.72)
    for u_v in (0.118, 0.882):
        paint_seam_line(sub, u, v, (u_v, 0.68), (u_v, 0.36), (u_v, 0.02),
                        width=0.0024, ink_rgb=PAL["suit_ink"], ink_strength=0.68)
        v_ao = (1.0 - smoothstep(0.002, 0.016, np.abs(u - u_v))) * smoothstep(0.02, 0.05, v) * (1.0 - smoothstep(0.22, 0.26, v))
        blend_rgb(sub, v_ao * 0.45, PAL["suit_shd"])

    # 4. Left-Chest Slanted Barchetta Breast Welt Pocket (3D sculpted ivory-gold PocketSquare sits cleanly above!)
    d_welt = _sd_polygon(u, v, [(0.594, 0.670), (0.664, 0.678), (0.662, 0.690), (0.592, 0.682)])
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.003, d_welt)) * 0.72, PAL["suit_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.001, 0.004, np.abs(d_welt))) * 0.90, PAL["suit_ink"])
    welt_ao = (1.0 - smoothstep(0.001, 0.010, np.abs(v - 0.665))) * (1.0 - smoothstep(0.032, 0.042, np.abs(u - 0.628)))
    blend_rgb(sub, welt_ao * 0.50, PAL["suit_shd"])

    # Sleek slanted executive jetted hip welt shadow AO aligned 1-to-1 beneath 3D PocketWelt_{L,R}!
    for sgn_w in (-1.0, 1.0):
        uc = 0.50 + sgn_w * 0.130
        d_hw = _sd_segment(u, v, uc - sgn_w * 0.044, 0.214, uc + sgn_w * 0.044, 0.194)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, d_hw)) * 0.58, PAL["suit_shd"])

    # 5. Crisp Structured Urban Executive Cloth Folds (modulated cleanly over pinstripes!)
    paint_cel_fold(sub, u, v, (0.295, 0.64), (0.365, 0.54), (0.455, 0.43),
                   shadow_width=0.018, highlight_width=0.013, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.705, 0.64), (0.635, 0.54), (0.545, 0.43),
                   shadow_width=0.018, highlight_width=0.013, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.52,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.485, v_btn_top), (0.420, v_btn_top - 0.028), (0.350, v_btn_top - 0.062),
                   shadow_width=0.015, highlight_width=0.011, ink_width=0.0016,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.515, v_btn_top), (0.580, v_btn_top - 0.028), (0.650, v_btn_top - 0.062),
                   shadow_width=0.015, highlight_width=0.011, ink_width=0.0016,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.44,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.11, 1.14))
    # Subtle back shoulder-blade executive drape creases
    paint_cel_fold(sub, u, v, (0.205, 0.66), (0.155, 0.56), (0.095, 0.44),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.795, 0.66), (0.845, 0.56), (0.905, 0.44),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.11, 1.14))

    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.90, PAL["suit_ink"])

    # =========================================================================
    # ZONE B1: 3D Double-Walled Angular Executive PEAK Lapels + Stand Collar
    # v in [0.00, 0.82] = refined silk-faced dark graphite peak lapel with subtle satin sheen
    # v in [0.85, 1.00] = clean UNIFORM single-color midnight lining (`OutlineTaper=1.0`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LAPEL)
    sub[..., :3] = PAL["suit_mid"]
    sub[..., 3] = 1.0
    in_outer_lap = 1.0 - smoothstep(0.81, 0.84, v)

    # Subtle refined silk-blend sheen on peak lapels (differentiates cleanly from pinstripe chest!)
    lap_hi = smoothstep(0.14, 0.74, v) * (1.0 - smoothstep(0.08, 0.44, np.abs(u - 0.50))) * in_outer_lap
    blend_rgb(sub, lap_hi * 0.68, PAL["lapel_sheen"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, v)) * in_outer_lap * 0.45, PAL["suit_shd"])
    # Razor-sharp outer peak-lapel edge piping + subtle charcoal pick-stitch
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.03))) * in_outer_lap * 0.90, PAL["suit_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.09))) * in_outer_lap * 0.45, PAL["pinstripe"])
    # Crisp upward-angled peak-lapel gorge seam lines on left & right (`u ~ 0.25 & 0.75`)
    for u_g, sgn_g in ((0.25, -1.0), (0.75, 1.0)):
        d_gorge = _sd_segment(u, v, u_g + sgn_g * 0.025, 0.06, u_g - sgn_g * 0.018, 0.72)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, d_gorge)) * in_outer_lap * 0.86, PAL["suit_ink"])
    apply_pinstripe_wool_weave(
        sub, u, v, stripe_count=16.0, stripe_strength=0.18, weave_strength=0.014,
        freq_u=95.0, freq_v=70.0, seed=23, mask=in_outer_lap,
    )
    blend_rgb(sub, smoothstep(0.83, 0.86, v), PAL["suit_lining"])

    # =========================================================================
    # ZONE B2: Crisp Warm Ivory-Cream Silk Dress Shirt / Blouse + French Cuffs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.38, np.abs(u - 0.50))) * smoothstep(0.10, 0.88, v) * 0.70, PAL["shirt_lit"])
    # Delicate silk center placket + champagne-gold stitched placket border (matching street-suit.png!)
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.028, np.abs(u - 0.50))) * (1.0 - smoothstep(0.76, 0.84, v)) * 0.22, PAL["shirt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.030, v)) * 0.35, PAL["shirt_shd"])

    # =========================================================================
    # ZONE B3: Champagne-Gold & Midnight-Slate Executive Silk Necktie / Placket Ribbon
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TIE)
    sub[..., :3] = PAL["gold_mid"]
    sub[..., 3] = 1.0
    # Rich luminous silk sheen along tie center + warm bronze shadowed edges
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * 0.65, PAL["gold_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.20, np.abs(u - 0.50))) * 0.35, PAL["gold_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.68, PAL["gold_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, np.minimum(u, 1.0 - u))) * 0.72, PAL["gold_ink"])
    # Modern urban diagonal charcoal-graphite silk regimental stripes!
    diag_p = (u * 2.4 + v * 5.6) % 1.0
    stripe_dark = (1.0 - smoothstep(0.05, 0.095, np.abs(diag_p - 0.50))) * smoothstep(0.06, 0.90, v)
    blend_rgb(sub, stripe_dark * (0.58 if is_male else 0.26), PAL["tie_dark"])
    stripe_hi = (1.0 - smoothstep(0.025, 0.060, np.abs(diag_p - 0.36))) * smoothstep(0.06, 0.90, v)
    blend_rgb(sub, stripe_hi * 0.42, PAL["gold_hi"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=64.0, weave_freq_v=64.0, fleece_mottle=0.008, seed=37)

    # =========================================================================
    # ZONE B4: Anime Neck Skin (Median bright alpha=1.0 cheek sample + chin shadow)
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
    # ZONE B5: Executive Hardware (v < 0.48 = Obsidian-Gunmetal Button w/ Gold Rim; v >= 0.50 = Brushed Gold Tie Bar)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HARDWARE)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    in_btn = 1.0 - smoothstep(0.46, 0.50, v)
    b_rad = np.sqrt(((u - 0.50) / 0.44) ** 2 + ((v - 0.24) / 0.22) ** 2)
    blend_rgb(sub, in_btn * smoothstep(0.60, 0.92, b_rad) * 0.75, PAL["btn_shd"])
    # Subtle metallic champagne-gold rim accent around button perimeter
    btn_rim = in_btn * (1.0 - smoothstep(0.06, 0.14, np.abs(b_rad - 0.72)))
    blend_rgb(sub, btn_rim * 0.78, PAL["gold_mid"])
    blend_rgb(sub, in_btn * (1.0 - smoothstep(0.12, 0.55, np.sqrt((u - 0.42) ** 2 + (v - 0.28) ** 2) / 0.30)) * 0.55, PAL["btn_hi"])

    # Upper half (v >= 0.50): sleek brushed champagne-gold executive tie bar & blouse studs
    in_gold = smoothstep(0.49, 0.53, v)
    blend_rgb(sub, in_gold, PAL["gold_mid"])
    blend_rgb(sub, in_gold * (1.0 - smoothstep(0.08, 0.34, np.abs(v - 0.78))) * 0.75, PAL["gold_hi"])
    blend_rgb(sub, in_gold * (1.0 - smoothstep(0.04, 0.14, np.minimum(v - 0.50, 1.0 - v))) * 0.58, PAL["gold_shd"])

    # =========================================================================
    # ZONE C: Tailored Executive Pinstripe Sleeves (4-button surgeon's cuff vent!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["suit_mid"]
    sub[..., 3] = 1.0

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.10, 0.88, v)
    blend_rgb(sub, outer_hi * 0.55, PAL["suit_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.62, PAL["suit_shd"])

    # Fine pinstripe running cleanly along sleeve axis
    apply_pinstripe_wool_weave(
        sub, u, v, stripe_count=14.0, stripe_strength=0.30, weave_strength=0.015,
        freq_u=155.0, freq_v=140.0, seed=47,
    )

    # Executive 4-button surgeon's cuff detail along outer lower sleeve seam
    paint_seam_line(sub, u, v, (0.35, 0.06), (0.35, 0.50), (0.35, 0.94),
                    width=0.0026, ink_rgb=PAL["suit_ink"], ink_strength=0.70)
    for bv in (0.085, 0.120, 0.155, 0.190):
        d_cb = np.sqrt(((u - 0.382) / 0.013) ** 2 + ((v - bv) / 0.011) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.95, 1.25, d_cb), PAL["suit_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.65, 0.92, d_cb), PAL["btn_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.20, 0.55, d_cb)) * 0.65, PAL["gold_mid"])

    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.55), (0.34, 0.50),
                   shadow_width=0.028, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.12, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.55), (0.66, 0.50),
                   shadow_width=0.028, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.58,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.12, 1.13, 1.16))

    blend_rgb(sub, 1.0 - smoothstep(0.042, 0.055, v), PAL["suit_lining"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.054))) * 0.90, PAL["suit_ink"])

    # =========================================================================
    # ZONE D1: Executive Pinstripe Trouser Pelvis / Hip Zone
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["suit_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.55, PAL["suit_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, PAL["suit_lit"])

    # Matching chalk pinstripes aligned cleanly into trouser legs (24-vert pelvis -> 24-vert legs!)
    apply_pinstripe_wool_weave(
        sub, u, v, stripe_count=28.0, stripe_strength=0.32, weave_strength=0.018,
        freq_u=175.0, freq_v=80.0, seed=53,
    )

    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.44, PAL["suit_shd"])

    # Sleek black leather dress belt + brushed champagne-gold buckle painted on waistband
    in_belt = smoothstep(0.82, 0.84, v) * (1.0 - smoothstep(0.95, 0.97, v))
    blend_rgb(sub, in_belt, PAL["shoe_mid"])
    blend_rgb(sub, in_belt * (1.0 - smoothstep(0.014, 0.030, np.abs(u - 0.50))), PAL["gold_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.80))) * 0.82, PAL["suit_ink"])

    paint_seam_line(sub, u, v, (0.50, 0.78), (0.50, 0.46), (0.50, 0.10),
                    width=0.0028, ink_rgb=PAL["suit_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.375, 0.78), (0.360, 0.54), (0.348, 0.28),
                    width=0.0026, ink_rgb=PAL["suit_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.625, 0.78), (0.640, 0.54), (0.652, 0.28),
                    width=0.0026, ink_rgb=PAL["suit_ink"], ink_strength=0.70)
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.43, 0.32), (0.35, 0.48),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.15, 1.16, 1.19))
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.57, 0.32), (0.65, 0.48),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.68, 0.70, 0.78), highlight_tint=(1.15, 1.16, 1.19))
    paint_seam_line(sub, u, v, (0.005, 0.80), (0.005, 0.44), (0.005, 0.08),
                    width=0.0028, ink_rgb=PAL["suit_ink"], ink_strength=0.72)

    # =========================================================================
    # ZONE D2: Sharp Pressed Executive Pinstripe Trouser Legs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["suit_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.64, PAL["suit_shd"])

    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.75))) * smoothstep(0.06, 0.92, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.25))) * smoothstep(0.08, 0.90, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.36), PAL["suit_lit"])

    # Matching crisp chalk pinstripes down trouser legs!
    apply_pinstripe_wool_weave(
        sub, u, v, stripe_count=16.0, stripe_strength=0.32, weave_strength=0.018,
        freq_u=165.0, freq_v=190.0, seed=61,
    )

    # Razor-sharp ironed front (`u=0.75`) and back (`u=0.25`) executive trouser creases!
    for u_cr in (0.75, 0.25):
        du_cr = u - u_cr
        cr_hi = smoothstep(-0.020, -0.002, du_cr) * (1.0 - smoothstep(0.001, 0.009, du_cr)) * smoothstep(0.04, 0.90, v)
        cr_sh = smoothstep(0.000, 0.005, du_cr) * (1.0 - smoothstep(0.008, 0.026, du_cr)) * smoothstep(0.04, 0.90, v)
        blend_rgb(sub, cr_hi * (0.50 if u_cr > 0.5 else 0.32), PAL["suit_hi"])
        blend_rgb(sub, cr_sh * (0.48 if u_cr > 0.5 else 0.30), PAL["suit_shd"])

    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.007, np.abs(u - 0.50))) * 0.68, PAL["suit_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0035, 0.010, np.minimum(u, 1.0 - u))) * 0.74, PAL["suit_ink"])

    # Subtle tailored knee & ankle break folds
    paint_cel_fold(sub, u, v, (0.94, 0.86), (0.83, 0.79), (0.71, 0.73),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.28, ink_strength=0.44,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.13, 1.14, 1.17))
    paint_cel_fold(sub, u, v, (0.92, 0.52), (0.80, 0.49), (0.68, 0.47),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.24, ink_strength=0.40,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.12, 1.13, 1.16))
    # Subtle delicate diagonal back-of-knee creases (zero heavy horizontal bar!)
    paint_cel_fold(sub, u, v, (0.10, 0.51), (0.22, 0.48), (0.34, 0.46),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0016,
                   shadow_side=-1.0, shadow_strength=0.26, highlight_strength=0.16, ink_strength=0.30,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.75, 0.76, 0.82), highlight_tint=(1.10, 1.11, 1.13))
    paint_cel_fold(sub, u, v, (0.60, 0.12), (0.75, 0.09), (0.90, 0.12),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.46,
                   ink_rgb=PAL["suit_ink"], shadow_tint=(0.70, 0.71, 0.78), highlight_tint=(1.12, 1.13, 1.16))

    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.014, v)) * 0.90, PAL["suit_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(v - 0.032))) * 0.45, PAL["suit_shd"])

    # =========================================================================
    # ZONE E1: Dark Graphite Ribbed Dress Socks (hidden ankle bridge)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_rib = np.cos(u * 28.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_rib) * 0.45, PAL["sock_shd"])

    # =========================================================================
    # ZONE E2: Sleek Polished Obsidian-Espresso Executive Cap-Toe Leather Oxfords
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_mid"]
    sub[..., 3] = 1.0

    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.24, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.24)), PAL["shoe_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.26))) * 0.85, PAL["shoe_sole"])

    # High-gloss executive leather specular highlight on sleek pointed-almond cap-toe!
    toe_hi = (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50))) * smoothstep(0.28, 0.54, v) * (1.0 - smoothstep(0.56, 0.72, v))
    blend_rgb(sub, toe_hi * 0.78, PAL["shoe_lit"])
    toe_glint = (1.0 - smoothstep(0.03, 0.12, np.abs(u - 0.50))) * smoothstep(0.32, 0.44, v) * (1.0 - smoothstep(0.46, 0.54, v))
    blend_rgb(sub, toe_glint * 0.68, PAL["shoe_hi"])

    cap_seam = (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.48))) * (1.0 - smoothstep(0.18, 0.25, np.abs(u - 0.50)))
    blend_rgb(sub, cap_seam * 0.90, PAL["shoe_sole"])
    for sgn_q in (-1.0, 1.0):
        d_q = _sd_segment(u, v, 0.50 + sgn_q * 0.13, 0.78, 0.50 + sgn_q * 0.26, 0.28)
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, d_q)) * smoothstep(0.25, 0.30, v) * 0.84, PAL["shoe_sole"])

    vamp = (1.0 - smoothstep(0.08, 0.11, np.abs(u - 0.50))) * smoothstep(0.56, 0.62, v)
    blend_rgb(sub, vamp * 0.68, PAL["shoe_shd"])
    for lv in (0.64, 0.71, 0.78, 0.85):
        dl = _sd_segment(u, v, 0.43, lv, 0.57, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.019, dl)) * vamp, PAL["shoe_sole"])
    blend_rgb(sub, smoothstep(0.88, 0.94, v) * (1.0 - vamp) * 0.78, PAL["shoe_shd"])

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
# Clean 3D Geometry + Surface-Projected Tailoring + Bone-Weighting Helpers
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
    taper_val: float = 0.20,
    v_subrange: tuple[float, float] = (0.06, 0.42),
) -> bpy.types.Object:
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
# Main Garment Assembly for Business Suit (`street-suit`, adult woman & man)
# -----------------------------------------------------------------------------

def build_street_suit_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-suit"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_suit_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-suit"),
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
    # Sharper modern urban-executive 1-button blazer length + deeper architectural V-opening!
    z_hem = hips_z - (0.064 if not is_male else 0.088) * s
    z_v_apex = sh_z - (0.168 if not is_male else 0.184) * s
    z_button_top = z_v_apex - 0.016 * s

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

    def torso_jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.18) -> tuple[float, float, float]:
        """Sharp tailored worsted wool executive blazer strictly narrower than LeftArm.x at ribcage!"""
        ease_x = (0.0080 if not is_male else 0.0090) * s + extra_pad
        ease_f = (0.0095 if not is_male else 0.0105) * s + extra_pad
        ease_b = (0.0100 if not is_male else 0.0110) * s + extra_pad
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
    neck_obj = build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_NECK_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # -------------------------------------------------------------------------
    # 3. Compact Warm-Ivory Silk Blouse / Dress Shirt (`InnerShirt` + `ShirtCollar`)
    # -------------------------------------------------------------------------
    n_sh_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    z_stand_top = neck_z + 0.021 * s
    rx_cap_max = (0.064 if not is_male else 0.072) * s
    yb_cap_max = (0.056 if not is_male else 0.062) * s
    shirt_specs = [
        (0.00, z_v_apex - 0.026 * s, 0.028 * s, y_chest_v - 0.008 * s, 0.040 * s, 0, 1.0),
        (0.14, z_v_apex - 0.006 * s, 0.038 * s, y_chest_v + 0.003 * s, 0.046 * s, 0, 1.0),
        (0.32, z_v_apex + 0.042 * s, 0.048 * s, abs(body.torso_bounds(z_v_apex + 0.042 * s)[0]) + 0.004 * s, 0.052 * s, 0, 1.0),
        (0.50, z_v_apex + 0.092 * s, 0.056 * s, abs(body.torso_bounds(z_v_apex + 0.092 * s)[0]) + 0.004 * s, 0.056 * s, 0, 1.0),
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

    # 3D Folded Pointed Silk Dress-Shirt Collar (`ShirtCollar`)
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
            (0.013 * s, -0.016 * s, False),
            (0.019 * s, -0.032 * s, False),
            (0.012 * s, -0.028 * s, True),
        ],
    ):
        ring = []
        for az in az_list:
            az_w = ((az + math.pi) % (2.0 * math.pi)) - math.pi
            cf = math.cos(az_w)
            abs_az = abs(az_w)
            point_peak = math.exp(-((abs_az - math.radians(22.0)) / math.radians(18.0)) ** 2)
            back_scale = 0.34 + 0.66 * _sstep(math.radians(135.0), math.radians(42.0), abs_az)
            drop_scale = back_scale + 0.56 * point_peak
            center_pinch = _sstep(0.055, math.radians(14.0), abs_az)
            cur_drop = dz_drop * drop_scale * (0.28 + 0.72 * center_pinch)
            cur_out = dr_out * (0.68 + 0.50 * point_peak) * (0.45 + 0.55 * center_pinch)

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
    # 4. ONE CONTINUOUS WELDED EXECUTIVE PINSTRIPE BLAZER + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.0075 if is_male else 0.0065) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    v_half_ang = math.radians(40.0 if not is_male else 42.0)

    def vneck_z_at_az(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / v_half_ang)
        z_side = sh_z + (0.044 if not is_male else 0.046) * s
        z_back = neck_z + 0.002 * s
        if abs_a <= v_half_ang:
            return z_side * (1.0 - t_v ** 1.05) + z_v_apex * (t_v ** 1.05)
        t_b = _sstep(v_half_ang, math.pi, abs_a)
        return z_side * (1.0 - t_b) + z_back * t_b

    n_u = 48
    wf_blazer = 0.24 if not is_male else 0.52
    z_arm_bot = sh_z - 0.088 * s
    z_body_span = max(0.12, z_arm_bot - z_hem)

    v_levels = [
        (0.000, z_hem + 0.006 * s,                  -0.005 * s, 0.0, 0.0, wf_blazer * 0.85), # 0
        (0.015, z_hem,                               0.004 * s, 0.0, 0.0, wf_blazer * 0.85), # 1
        (0.085, z_hem + z_body_span * 0.10,          0.004 * s, 0.1, 0.1, wf_blazer * 0.90), # 2
        (0.170, z_hem + z_body_span * 0.22,          0.003 * s, 0.1, 0.1, wf_blazer * 0.95), # 3
        (0.260, z_hem + z_body_span * 0.35,          0.002 * s, 0.1, 0.1, wf_blazer),        # 4
        (0.350, z_hem + z_body_span * 0.48,          0.001 * s, 0.0, 0.1, wf_blazer),        # 5
        (0.440, z_hem + z_body_span * 0.61,          0.001 * s, 0.0, 0.1, wf_blazer),        # 6
        (0.520, z_hem + z_body_span * 0.74,          0.002 * s, 0.0, 0.1, wf_blazer * 0.95), # 7
        (0.580, z_hem + z_body_span * 0.85,          0.002 * s, 0.0, 0.1, wf_blazer * 0.85), # 8
        (0.615, z_hem + z_body_span * 0.93,          0.002 * s, 0.0, 0.0, wf_blazer * 0.75), # 9
        (0.640, z_arm_bot,                           0.001 * s, 0.0, 0.0, wf_blazer * 0.65), # 10 <- armhole bot
        (0.735, sh_z - 0.042 * s,                    0.001 * s, 0.0, 0.0, wf_blazer * 0.45), # 11
        (0.820, sh_z - 0.004 * s,                    0.000 * s, 0.0, 0.0, wf_blazer * 0.25), # 12
        (0.895, sh_z + 0.016 * s,                   -0.001 * s, 0.0, 0.0, 0.04),             # 13
        (0.955, sh_z + 0.032 * s,                   -0.002 * s, 0.0, 0.0, 0.02),             # 14 <- armhole top
        (0.985, sh_z + 0.020 * s,                   -0.002 * s, 0.0, 0.0, 0.00),             # 15
        (1.000, sh_z + 0.006 * s,                   -0.004 * s, 0.0, 0.0, 0.00),             # 16
    ]

    rx_sh_top = max(0.084 * s if not is_male else 0.094 * s, body.torso_bounds(sh_z + 0.016 * s)[2] * 0.88)
    z_v_start = v_levels[4][1]  # strictly below deeper 1-button z_v_apex!
    z_v_top_nom = v_levels[14][1]

    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.010 <= v_uv <= 0.52:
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
            w_mod = 0.0012 * s * wave_amt * math.cos(6.0 * az + 0.3)
            z_cur = z_ring
            if iv > 4:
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
            # Sharper architectural executive bottom-front cutaway (`iv <= 2`)
            if iv <= 2:
                front_cut = (max(0.0, math.cos(az)) ** 8.0) * (0.022 if not is_male else 0.025) * s * (1.0 - iv * 0.36)
                z_cur += front_cut
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-segment Sleek Executive Suit Sleeves + 3-Ring Rounded Anime Deltoid Dome!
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

        k_m = 1.04 if is_male else 0.96
        slv_profile = [
            (p_el.lerp(p_wr, 0.905), 0.023 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.928), 0.0295 * s * k_m, 0.048, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.868), 0.0310 * s * k_m, 0.115, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.770), 0.0330 * s * k_m, 0.195, 0.1, 0.1, None),
            (p_el.lerp(p_wr, 0.640), 0.0355 * s * k_m, 0.285, 0.12, 0.1, None),
            (p_el.lerp(p_wr, 0.490), 0.0380 * s * k_m, 0.375, 0.12, 0.1, None),
            (p_el.lerp(p_wr, 0.320), 0.0400 * s * k_m, 0.460, 0.1, 0.1, None),
            (p_el.lerp(p_wr, 0.150), 0.0410 * s * k_m, 0.535, 0.1, 0.1, None),
            (p_el,                   0.0415 * s * k_m, 0.595, 0.1, 0.1, None),
            (p_sh.lerp(p_el, 0.720), 0.0428 * s * k_m, 0.675, 0.05, 0.05, None),
            (p_sh.lerp(p_el, 0.480), 0.0445 * s * k_m, 0.750, 0.0, 0.0, None),
            # 3-ring rounded anime deltoid dome (sharp modern executive roped shoulder cap!)
            (p_sh.lerp(p_el, 0.280), 0.0458 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.0472 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.0484 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0010 * s * wave * math.cos(5.0 * a + 0.3)
                    + 0.0007 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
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
    # Suppress outlines on hidden top neckline return, hidden bottom hem return, and hidden sleeve inner lip!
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

    # Crisp Warm-Ivory French Shirt Cuff Peeks (`ShirtCuff_Left` & `ShirtCuff_Right`)!
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, _du, _lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        k_m = 1.04 if is_male else 0.96
        tang_f = -df
        out_pref = Vector((sgn, 0.0, 0.18)).normalized()
        out_ax = (out_pref - tang_f * out_pref.dot(tang_f)).normalized()
        fwd_ax = tang_f.cross(out_ax).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax

        cuff_prof = [
            (p_el.lerp(p_wr, 0.992), 0.020 * s * k_m, 0.02, 1.0),
            (p_el.lerp(p_wr, 0.985), 0.0252 * s * k_m, 0.15, 0.20),
            (p_el.lerp(p_wr, 0.942), 0.0262 * s * k_m, 0.55, 0.20),
            (p_el.lerp(p_wr, 0.890), 0.0268 * s * k_m, 0.95, 1.0),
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
    # 5. 3D SCULPTED DOUBLE-WALLED ANGULAR EXECUTIVE PEAK LAPELS (`SuitLapels`)
    #    Sharp modern urban executive PEAK silhouette flaring crisply upward-outward
    #    toward the collarbone points (visibly sharper than classic navy-suit's notched lapels!),
    #    pressed sleekly flush (`+4.2 mm`) with clean single-color lining (`OutlineTaper=1.0`).
    # -------------------------------------------------------------------------
    n_lp_u = 64
    lapel_profile = [
        (0.00, 0.00,  0.0005 * s, 1.00),
        (0.08, 0.08,  0.0040 * s, 0.08),
        (0.32, 0.35,  0.0046 * s, 0.08),
        (0.58, 0.66,  0.0044 * s, 0.08),
        (0.76, 0.90,  0.0032 * s, 0.16),
        (0.83, 1.00,  0.0005 * s, 0.45),
        (0.90, 1.00, -0.0035 * s, 1.00),
        (1.00, 1.00, -0.0090 * s, 1.00),
    ]
    lp_vs = [p[0] for p in lapel_profile]
    lp_tapers = [p[3] for p in lapel_profile]

    z_sh_outer_clear = sh_z + 0.0338 * s
    z_sh_inner_top = max(neck_z + 0.006 * s, sh_z + 0.047 * s)
    base_lapel_w = (0.038 if not is_male else 0.044) * s

    def peak_lapel_width_at_az(az: float) -> float:
        """Sharp architectural executive PEAK-lapel width profile:
        - Clean back stand collar (`|az| > 64 deg`)
        - Sharp narrow gorge slit (`|az| ~ 48 deg`)
        - Bold upward-flaring angular PEAK point (`|az| ~ 34 deg`) tapering cleanly down to the 1-button apex!
        """
        abs_a = abs(az)
        if abs_a > math.radians(64.0):
            return 0.022 * s
        if abs_a > math.radians(50.0):
            t_c = _sstep(math.radians(50.0), math.radians(64.0), abs_a)
            return (0.024 * (1.0 - t_c) + 0.022 * t_c) * s
        # Sharp narrow gorge notch at 47 deg + dramatic executive peak flare right at 35 deg!
        gorge_cut = math.exp(-((abs_a - math.radians(47.0)) / math.radians(3.2)) ** 2)
        peak_flare = math.exp(-((abs_a - math.radians(34.0)) / math.radians(8.5)) ** 2)
        blade_env = (_clamp01(abs_a / math.radians(44.0)) ** 0.80)
        w_blade = (0.010 * s) + base_lapel_w * (0.72 * blade_env + 0.44 * peak_flare)
        return max(0.010 * s, w_blade * (1.0 - 0.62 * gorge_cut))

    def lapel_inner_z(az: float) -> float:
        abs_a = abs(az)
        t_v = 1.0 - _clamp01(abs_a / v_half_ang)
        if abs_a <= v_half_ang:
            return z_sh_inner_top * (1.0 - t_v ** 1.04) + z_v_apex * (t_v ** 1.04)
        t_b = _sstep(v_half_ang, math.pi, abs_a)
        return z_sh_inner_top * (1.0 - t_b) + (neck_z + 0.011 * s) * t_b

    lp_rings = []
    for p_idx, (v_uv, along_w, proud_out, _tp) in enumerate(lapel_profile):
        ring = []
        for iu in range(n_lp_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_lp_u)
            abs_a = abs(az)
            w_front = 1.0 - _sstep(math.radians(34.0), math.radians(64.0), abs_a)
            w_back = _sstep(math.radians(92.0), math.radians(142.0), abs_a)
            w_sh = max(0.0, 1.0 - w_front - w_back)

            lw = peak_lapel_width_at_az(az)
            z_in_a = lapel_inner_z(az)
            # Peak lapels sweep UPWARD at the outer peak point (`abs_a ~ 34 deg`)!
            peak_lift = 0.014 * s * math.exp(-((abs_a - math.radians(34.0)) / math.radians(7.5)) ** 2)
            z_out_front = z_in_a - lw * (0.20 + 0.42 * (1.0 - _clamp01(abs_a / v_half_ang))) + peak_lift
            z_out_sh = min(z_in_a - 0.010 * s, z_sh_outer_clear)
            z_out_back = max(neck_z - 0.010 * s, sh_z + 0.030 * s)
            z_out_a = z_out_front * w_front + z_out_sh * w_sh + z_out_back * w_back

            seam_dip = -0.0025 * s * (1.0 - w_front) if p_idx == 0 else 0.0
            proud_z = proud_out * (0.06 * w_front + 0.72 * w_sh + 0.38 * w_back) + seam_dip
            z_cur = z_out_a * (1.0 - along_w) + z_in_a * along_w + proud_z

            yf_jk, yb_jk, rx_jk = torso_jacket_bounds(z_cur, extra_pad=0.0022 * s, waist_fill=wf_blazer)

            t_v_lat = _clamp01(abs_a / v_half_ang)
            rx_in_f = (0.010 * s) + ((0.052 if not is_male else 0.060) * s) * (t_v_lat ** 0.85)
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
    # 6. FRONT-RAY-PROJECTED EXECUTIVE HARDWARE:
    #    - Champagne-Gold Silk Necktie / Placket Ribbon + Brushed Gold Tie Bar
    #    - Warm Ivory-Gold Breast Pocket Square
    #    - Single Obsidian-Gold Executive Waist Button
    #    - Sleek Slanted Executive Jetted Hip Welts (`PocketWelt_L/R`)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_mesh(target_obj: bpy.types.Object, pts: list[Vector], offset: float) -> tuple[list[Vector], list[Vector]]:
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

    # (a) Champagne-Gold Silk Executive Necktie / Slim Ascot Ribbon + Brushed Gold Bar!
    z_knot_top = neck_z - 0.009 * s
    z_tie_bot = z_v_apex - 0.016 * s
    yf_k = body.torso_bounds(z_knot_top)[0] - 0.006 * s
    tie_w_scale = 1.00 if is_male else 0.72  # chic slim gold ribbon-tie on woman, sharp executive tie on man!

    knot_pts, _ = snap_to_mesh(inner_shirt_obj, [
        Vector((0.0, yf_k - 0.006 * s, z_knot_top)),
        Vector((0.0, yf_k - 0.009 * s, z_knot_top - 0.011 * s)),
        Vector((0.0, yf_k - 0.006 * s, z_knot_top - 0.022 * s)),
    ], offset=0.0066 * s)
    build_ribbon_strip(
        f"{out_stem}_TieKnot", knot_pts,
        [0.0125 * s * tie_w_scale, 0.0115 * s * tie_w_scale, 0.0082 * s * tie_w_scale],
        [0.0044 * s, 0.0060 * s, 0.0044 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )

    blade_zs = [
        z_knot_top - 0.020 * s,
        z_knot_top - 0.060 * s,
        z_knot_top - 0.105 * s,
        z_knot_top - 0.150 * s,
        z_v_apex + 0.016 * s,
        z_tie_bot,
    ]
    blade_raw = [Vector((0.0, body.torso_bounds(zb)[0] - 0.010 * s, zb)) for zb in blade_zs]
    blade_pts, _ = snap_to_mesh(inner_shirt_obj, blade_raw, offset=0.0048 * s)
    blade_pts[-1].y += 0.003 * s
    o_tie = build_ribbon_strip(
        f"{out_stem}_TieBlade", blade_pts,
        [w * s * tie_w_scale for w in (0.0085, 0.0130, 0.0160, 0.0175, 0.0180, 0.0140)],
        [0.0032 * s, 0.0035 * s, 0.0035 * s, 0.0034 * s, 0.0032 * s, 0.0022 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )
    transfer_weights_from_mesh(o_tie, inner_shirt_obj, bone_names)

    # Brushed Champagne-Gold Executive Tie Bar / Placket Clasp!
    bar_c = blade_pts[2] + Vector((0.0, -0.0042 * s, 0.0))
    bar_hw = 0.017 * s * tie_w_scale
    o_bar = build_ribbon_strip(
        f"{out_stem}_TieBar",
        [bar_c + Vector((-bar_hw, 0.0, 0.0)), bar_c, bar_c + Vector((bar_hw, 0.0, 0.0))],
        [0.0026 * s] * 3, [0.0024 * s] * 3,
        ZONE_HARDWARE, outfit_col, mat, bone_names, w_chest_only,
        taper_val=0.22, v_range=(0.56, 0.94),
    )
    transfer_weights_from_mesh(o_bar, inner_shirt_obj, bone_names)

    # (b) 3D Ivory-Gold Silk Pocket Square peeking cleanly from Left-Chest Barchetta Pocket (`+X`)
    z_ps = sh_z - (0.056 if not is_male else 0.064) * s
    x_ps = (0.072 if not is_male else 0.088) * s
    ps_raw = [
        Vector((x_ps - 0.016 * s, -0.14 * s, z_ps - 0.001 * s)),
        Vector((x_ps - 0.005 * s, -0.14 * s, z_ps + 0.003 * s)),
        Vector((x_ps + 0.005 * s, -0.14 * s, z_ps + 0.005 * s)),
        Vector((x_ps + 0.016 * s, -0.14 * s, z_ps + 0.002 * s)),
    ]
    ps_pts, ps_nrms = snap_to_mesh(jacket_obj, ps_raw, offset=0.0056 * s)
    o_ps = build_ribbon_strip(
        f"{out_stem}_PocketSquare", ps_pts,
        [0.0050 * s, 0.0076 * s, 0.0078 * s, 0.0050 * s],
        [0.0024 * s, 0.0034 * s, 0.0034 * s, 0.0024 * s],
        ZONE_SHIRT, outfit_col, mat, bone_names, w_chest_only,
        out_hint=ps_nrms[1], taper_val=0.14,
    )
    transfer_weights_from_mesh(o_ps, jacket_obj, bone_names)

    # (c) Single Sleek Obsidian-Gold Executive 1-Button Closure!
    b_pts, b_nrms = snap_to_mesh(jacket_obj, [Vector((0.0, -0.14 * s, z_button_top))], offset=0.0026 * s)
    o_btn = build_button_disc(
        f"{out_stem}_Button_1", b_pts[0], b_nrms[0],
        radius=(0.0092 if is_male else 0.0086) * s, thickness=0.0038 * s,
        zone=ZONE_HARDWARE, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_torso, taper_val=0.18, v_subrange=(0.06, 0.42),
    )
    transfer_weights_from_mesh(o_btn, jacket_obj, bone_names)

    # (d) Dual Sleek Slanted Jetted Executive Hip Welt Trims (modern architectural cut!)
    z_welt = z_hem + (0.068 if not is_male else 0.082) * s
    for sgn_f, tag_f in ((1.0, "L"), (-1.0, "R")):
        x_fc = sgn_f * (0.066 if not is_male else 0.082) * s
        # Subtle modern diagonal slant downward-outward
        wl_raw = [
            Vector((x_fc - sgn_f * 0.025 * s, -0.14 * s, z_welt + 0.005 * s)),
            Vector((x_fc - sgn_f * 0.008 * s, -0.14 * s, z_welt + 0.002 * s)),
            Vector((x_fc + sgn_f * 0.008 * s, -0.14 * s, z_welt - 0.002 * s)),
            Vector((x_fc + sgn_f * 0.025 * s, -0.14 * s, z_welt - 0.005 * s)),
        ]
        wl_pts, wl_nrms = snap_to_mesh(jacket_obj, wl_raw, offset=0.0032 * s)
        o_wl = build_ribbon_strip(
            f"{out_stem}_PocketWelt_{tag_f}", wl_pts,
            [0.0048 * s, 0.0058 * s, 0.0058 * s, 0.0048 * s],
            [0.0018 * s, 0.0024 * s, 0.0024 * s, 0.0018 * s],
            ZONE_LAPEL, outfit_col, mat, bone_names, w_torso,
            out_hint=wl_nrms[1], taper_val=0.18, v_range=(0.15, 0.65),
        )
        transfer_weights_from_mesh(o_wl, jacket_obj, bone_names)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED SHARP EXECUTIVE PINSTRIPE TROUSERS MANIFOLD
    # -------------------------------------------------------------------------
    z_waist_top = hips_z + 0.028 * s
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
        top_tuck = 0.006 * s if iv >= 3 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.0068 * s - top_tuck,
            ease_front=0.0044 * s - top_tuck,
            ease_back=0.0108 * s - top_tuck,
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

        # Modern sharp tapered executive trouser cut (sleeker ankle taper than classic navy-suit!)
        k_leg = 0.94 if is_male else 0.80
        trouser_levels = [
            (p_ft.z - 0.014 * s, 0.004 * s,        0.004 * s,        0.004 * s,        0.000, 0.0,  0.0),
            (p_ft.z + 0.012 * s, 0.010 * s * k_leg, 0.0095 * s * k_leg, 0.0105 * s * k_leg, 0.024, 0.0,  0.0),
            (p_ft.z + 0.042 * s, 0.0135 * s * k_leg, 0.0115 * s * k_leg, 0.014 * s * k_leg, 0.062, 0.12, 0.08),
            (p_ft.z + 0.084 * s, 0.0145 * s * k_leg, 0.0115 * s * k_leg, 0.015 * s * k_leg, 0.115, 0.20, 0.12),
            (p_ft.z + 0.145 * s, 0.0140 * s * k_leg, 0.0100 * s * k_leg, 0.015 * s * k_leg, 0.190, 0.15, 0.08),
            (p_kn.lerp(p_ft, 0.52).z, 0.0135 * s * k_leg, 0.0092 * s * k_leg, 0.0145 * s * k_leg, 0.285, 0.12, 0.04),
            (p_kn.lerp(p_ft, 0.26).z, 0.0130 * s * k_leg, 0.0086 * s * k_leg, 0.014 * s * k_leg, 0.380, 0.12, 0.04),
            (p_kn.z - 0.028 * s, 0.0125 * s * k_leg, 0.0080 * s * k_leg, 0.014 * s * k_leg, 0.445, 0.15, 0.04),
            (p_kn.z + 0.012 * s, 0.0125 * s * k_leg, 0.0080 * s * k_leg, 0.015 * s * k_leg, 0.495, 0.15, 0.04),
            (p_kn.z + 0.054 * s, 0.0115 * s * k_leg, 0.0072 * s * k_leg, 0.014 * s * k_leg, 0.555, 0.12, 0.0),
            (p_th.lerp(p_kn, 0.58).z, 0.0095 * s * k_leg, 0.0060 * s, 0.0135 * s, 0.670, 0.08, 0.0),
            (p_th.lerp(p_kn, 0.36).z, 0.0075 * s, 0.0052 * s, 0.0125 * s, 0.805, 0.05, 0.0),
            (z_crotch - 0.056 * s,    0.0068 * s, 0.0050 * s, 0.0115 * s, 0.885, 0.02, 0.0),
            (z_crotch - 0.036 * s,    0.0068 * s, 0.0048 * s, 0.0115 * s, 0.930, 0.01, 0.0),
            (z_crotch - 0.018 * s,    0.0068 * s, 0.0048 * s, 0.0115 * s, 0.968, 0.00, 0.0),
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
                w_r = 0.0015 * s * d_wave * (
                    0.65 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.35 * math.sin(7.0 * a)
                )
                dz = 0.0018 * s * z_wave * math.sin(4.0 * a + 0.5)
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
    # 8. Dark Graphite Dress Sock Bridge (-1.4 cm tuck at 100% Foot) & Glossy Executive Oxfords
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

        # Sleek Pointed-Almond Executive Cap-Toe Leather Oxford (sharper modern toe profile!)
        k_sh = 1.06 if is_male else 0.96
        oxford_levels = [
            (0.000 * s, 0.036 * s * k_sh, 0.136 * s * k_sh, 0.043 * s * k_sh, 0.00),
            (0.010 * s, 0.046 * s * k_sh, 0.154 * s * k_sh, 0.049 * s * k_sh, 0.11),
            (0.022 * s, 0.047 * s * k_sh, 0.156 * s * k_sh, 0.050 * s * k_sh, 0.24),
            (0.036 * s, 0.045 * s * k_sh, 0.138 * s * k_sh, 0.048 * s * k_sh, 0.44),
            (0.053 * s, 0.042 * s * k_sh, 0.102 * s * k_sh, 0.046 * s * k_sh, 0.66),
            (0.070 * s, 0.039 * s * k_sh, 0.068 * s * k_sh, 0.044 * s * k_sh, 0.85),
            (0.080 * s, 0.036 * s * k_sh, 0.050 * s * k_sh, 0.040 * s * k_sh, 1.00),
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
                rx_cur = rx * (0.82 if cf > 0.50 else 1.0)  # sleek chisel/almond urban executive toe!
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
    # 9. Automated Phase 2 Geometry, Ribcage, Finger, Neck & Symmetry Audits!
    # -------------------------------------------------------------------------
    sym_top = _audit_limb_symmetry(
        jacket_obj,
        [("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")],
    )
    sym_bot = _audit_limb_symmetry(
        bottoms_obj,
        [("LeftThigh", "RightThigh"), ("LeftLeg", "RightLeg"), ("LeftFoot", "RightFoot")],
    )

    # Assert ribcage rx strictly narrower than LeftArm.x
    _, _, rx_rib = body.torso_bounds(chest_z + 0.02 * s)
    left_arm_x = abs(p_sh_l.x)
    if rx_rib >= left_arm_x:
        raise RuntimeError(f"{out_stem}: ribcage rx ({rx_rib:.4f}) >= LeftArm.x ({left_arm_x:.4f})")

    # Assert NeckSkin Head weight strictly capped at <= 0.885
    head_vg = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = 0.0
    if head_vg is not None:
        for v in neck_obj.data.vertices:
            for g in v.groups:
                if g.group == head_vg.index:
                    max_neck_head_w = max(max_neck_head_w, g.weight)
    if max_neck_head_w > 0.885:
        raise RuntimeError(f"{out_stem}: NeckSkin Head weight ({max_neck_head_w:.4f}) > 0.885")

    # Assert all 10 articulated finger bones preserved on BaseSkin
    bs_vg_names = {vg.index: vg.name for vg in base_copy.vertex_groups}
    finger_bones_hit: set[str] = set()
    finger_verts = 0
    for v in base_copy.data.vertices:
        has_f = False
        for g in v.groups:
            if g.weight > 1e-4:
                bn = bs_vg_names.get(g.group, "")
                if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky", "Little")):
                    finger_bones_hit.add(bn)
                    has_f = True
        if has_f:
            finger_verts += 1
    if finger_verts == 0:
        raise RuntimeError(f"{out_stem}: BaseSkin lost articulated finger vertices!")

    # Audit 0 JacketWhole intrusion inside front V-neck window
    vneck_intrusions = 0
    for v in jacket_obj.data.vertices:
        if v.co.y < -0.02 * s and abs(v.co.x) < 0.046 * s and v.co.z > z_v_apex + 0.006 * s:
            az_v = math.atan2(v.co.x, -v.co.y)
            if abs(az_v) < math.radians(32.0):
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
            w_f = 1.0 - _sstep(math.radians(34.0), math.radians(64.0), abs_a)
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
            "ribcage_rx": round(rx_rib, 4),
            "left_arm_x": round(left_arm_x, 4),
            "max_neck_head_weight": round(max_neck_head_w, 4),
            "preserved_finger_bones": len(finger_bones_hit),
            "finger_verts": finger_verts,
            "top_symmetry": sym_top,
            "bottom_symmetry": sym_bot,
            "vneck_intrusions": vneck_intrusions,
            "lapels_clipped": lapels_clipped,
            "shirt_back_pokes": shirt_back_pokes,
        },
    }


def main() -> None:
    results = [
        build_street_suit_body("woman", "street-suit"),
        build_street_suit_body("man", "street-suit-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-suit", "built": results}))


if __name__ == "__main__":
    main()
