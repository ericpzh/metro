"""Dedicated Phase 2 High-Craft Authoring Script: Puffer Vest (slot: `street-vest`).

Preserves the unmistakable burgundy quilted puffer vest + warm-cream cable/rib-knit sweater +
charcoal-espresso tailored trousers + off-white court sneaker identity from
`.preview/genshin-human-ref/ingame/outfits/street-vest.png` (NO headwear, NO baked bag/backpack
straps) while elevating BOTH sexes to HoYoverse Phase 2 quality using
`tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py`:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-vest.blend` + `street-vest_atlas.png`
      * Continuous welded 3D quilted burgundy horizontal-baffle puffer vest (5 sculpted pillowy
        baffle chambers + tucked warm-cream ribbed knit lower hem peeking cleanly underneath)
        welded 1-to-1 to cozy warm-cream chunky rib-knit sleeves with dark-burgundy armhole piping
        and snug cream ribbed wrist cuffs
      * Closed double-walled quilted burgundy stand collar (single-color deep plum inner lining,
        OutlineTaper=1.0, 0 vest intrusion) with crisp front throat V-opening revealing a compact
        warm-cream knit crewneck collar bib (`0` back/armhole poke) & 36-seg `NeckSkin` (`<= 0.88 Head`)
      * Surface-snapped 3D center-front zipper placket, metallic zipper pull, 4 subtle matte-brass
        placket snap studs, and dual slanted dark-welted hand-warmer pockets (`DATA_TRANSFER` weights)
      * Continuous welded warm charcoal-espresso tailored straight-leg trousers with trim front
        thigh ease, C1 `Hips->Thigh` blend, and `-1.4 cm` ankle tuck at `100% Foot`
      * Off-white minimalist street sneakers with charcoal-espresso side stripes & burgundy heel tab

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/street-vest-man.blend` + `street-vest-man_atlas.png`
      * Matching continuous welded 3D quilted deep wine-burgundy puffer vest + chunky warm-oatmeal
        rib-knit long sleeves, double-walled burgundy stand collar over compact oatmeal knit inner
        collar bib, gunmetal front zip placket + snaps + slanted welt pockets, deep espresso-charcoal
        tailored straight-leg trousers, and matching off-white/espresso street sneakers

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_street_vest.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-vest.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-vest-man.blend
  npm run blender:export-outfit -- --outfit street-vest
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


def get_palette(is_male: bool) -> dict[str, tuple[float, float, float]]:
    return {
        # Rich wine-burgundy matte puffer taffeta/nylon (faithful to street-vest.png!)
        "vest_lit": hex_rgb("#763746") if is_male else hex_rgb("#823E4E"),
        "vest_mid": hex_rgb("#5B2634") if is_male else hex_rgb("#662C3B"),
        "vest_shd": hex_rgb("#3E1822") if is_male else hex_rgb("#451B26"),
        "vest_ink": hex_rgb("#220B11"),
        "vest_trim": hex_rgb("#35141D"),
        "vest_lining": hex_rgb("#441C27"),
        # Cozy warm-cream / oatmeal chunky rib-knit sweater sleeves, inner neck bib & peeking lower hem
        "knit_lit": hex_rgb("#F4ECE0") if is_male else hex_rgb("#F8F1E4"),
        "knit_mid": hex_rgb("#E8DEC9") if is_male else hex_rgb("#EFE5D2"),
        "knit_shd": hex_rgb("#CBBFA8") if is_male else hex_rgb("#D2C5AE"),
        "knit_rib": hex_rgb("#E0D5BE") if is_male else hex_rgb("#E7DCC6"),
        "knit_ink": hex_rgb("#7C6F5B"),
        "knit_in": hex_rgb("#E3D9C5"),
        # Zipper & snap hardware (brushed gunmetal on man, warm antique brass on woman)
        "metal_lit": hex_rgb("#D0D3DC") if is_male else hex_rgb("#E3C688"),
        "metal_mid": hex_rgb("#969AA8") if is_male else hex_rgb("#BC9A58"),
        "metal_shd": hex_rgb("#545864") if is_male else hex_rgb("#735929"),
        "metal_ink": hex_rgb("#22252C") if is_male else hex_rgb("#382910"),
        # Tailored warm charcoal-espresso trousers (faithful to street-vest.png!)
        "pant_lit": hex_rgb("#564E49") if is_male else hex_rgb("#635952"),
        "pant_mid": hex_rgb("#423B37") if is_male else hex_rgb("#4D443E"),
        "pant_shd": hex_rgb("#2C2623") if is_male else hex_rgb("#342E2A"),
        "pant_ink": hex_rgb("#191513") if is_male else hex_rgb("#1F1B18"),
        "pant_stitch": hex_rgb("#766C65"),
        # Off-white street sneakers with charcoal-espresso side stripes & subtle burgundy heel tab
        "shoe_upper": hex_rgb("#F2EFE9"),
        "shoe_upper_shd": hex_rgb("#DBD4C9"),
        "shoe_suede": hex_rgb("#E1DAD0"),
        "shoe_sole": hex_rgb("#F7F6F3"),
        "shoe_tread": hex_rgb("#282422"),
        "shoe_dark": hex_rgb("#393330"),
        "shoe_accent": hex_rgb("#5D2735"),
        "shoe_lace": hex_rgb("#68615C"),
        "shoe_collar": hex_rgb("#2C2624"),
    }


# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.62, 1.00))
ZONE_COLLAR = ((0.00, 0.36), (0.52, 0.62))
ZONE_INNER_KNIT = ((0.36, 0.54), (0.52, 0.62))
ZONE_NECK_SKIN = ((0.54, 0.66), (0.52, 0.62))
ZONE_PLACKET = ((0.66, 0.84), (0.52, 0.62))
ZONE_METAL = ((0.84, 1.00), (0.52, 0.62))
ZONE_SLEEVE = ((0.00, 1.00), (0.32, 0.52))
ZONE_PELVIS = ((0.00, 1.00), (0.23, 0.32))
ZONE_BOTTOM = ((0.00, 1.00), (0.07, 0.23))
ZONE_SHOE = ((0.00, 1.00), (0.00, 0.07))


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


# -----------------------------------------------------------------------------
# 2048x2048 Quilted Puffer Nylon + Chunky Knit + Espresso Twill Cel Atlas
# -----------------------------------------------------------------------------

def build_street_vest_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse quilted puffer vest + chunky cream knit cel atlas."""
    pal = get_palette(is_male)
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
    # ZONE A: Quilted Burgundy Puffer Vest Torso (v >= 0.072) + Peeking Cream Knit Hem (v < 0.072)
    # u=0.50 FRONT CENTER, u=0.25 char-R, u=0.75 char-L, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = pal["vest_mid"]
    sub[..., 3] = 1.0

    in_vest = smoothstep(0.068, 0.076, v)

    # 1. Broad soft matte-nylon form lighting (upper chest & back sheen + lateral side depth)
    chest_sheen = smoothstep(0.28, 0.90, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * in_vest
    blend_rgb(sub, np.maximum(chest_sheen, back_sheen * 0.72) * in_vest * 0.48, pal["vest_lit"])
    blend_rgb(sub, side_ao * 0.52, pal["vest_shd"])

    # 2. 5 PLUSH HORIZONTAL QUILTED PUFFER BAFFLES matching exact 3D mesh seam rings!
    # Baffle bands: (0.072..0.224), (0.224..0.380), (0.380..0.540), (0.540..0.720), (0.720..0.960)
    baffle_bounds = [
        (0.072, 0.224),
        (0.224, 0.380),
        (0.380, 0.540),
        (0.540, 0.720),
        (0.720, 0.945),
    ]
    for b_lo, b_hi in baffle_bounds:
        span = max(1e-5, b_hi - b_lo)
        tb = np.clip((v - b_lo) / span, 0.0, 1.0)
        in_b = smoothstep(b_lo - 0.002, b_lo + 0.004, v) * (1.0 - smoothstep(b_hi - 0.004, b_hi + 0.002, v))
        # Upper-half soft pillowy dome highlight (peaks at tb ~ 0.64 where top light hits the curved chamber!)
        hi_dome = np.exp(-((tb - 0.64) / 0.24) ** 2) * in_b
        # Lower-half curved under-baffle shadow (deepens smoothly into the bottom quilt seam!)
        shd_bot = (1.0 - smoothstep(0.0, 0.36, tb)) * in_b
        # Soft top pinch AO right below upper quilt seam
        shd_top = smoothstep(0.84, 1.0, tb) * in_b * 0.45
        modulate_lighting(
            sub,
            np.maximum(shd_bot * 0.58, shd_top),
            hi_dome * 0.42,
            shadow_tint=(0.64, 0.60, 0.66),
            highlight_tint=(1.18, 1.15, 1.17),
        )

    # Crisp horizontal quilt stitch channels + subtle stitched dashes at every baffle boundary!
    stitch_dash = ((u * 56.0) % 1.0 < 0.62).astype(np.float32)
    for vs in (0.224, 0.380, 0.540, 0.720):
        # Deep pinched valley shadow + razor dark quilt seam line
        valley = (1.0 - smoothstep(0.002, 0.015, np.abs(v - vs))) * 0.58
        blend_rgb(sub, valley, pal["vest_shd"])
        line_m = (1.0 - smoothstep(0.0018, 0.0048, np.abs(v - vs))) * (0.72 + 0.24 * stitch_dash)
        blend_rgb(sub, line_m, pal["vest_ink"])

    # Bounded vertical side panel seams (u = 0.25, 0.75) + front zipper-channel shadow (u = 0.50)
    for us in (0.25, 0.75):
        d_fl = _sd_segment(u, v, us, 0.074, us, 0.648)
        blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0036, d_fl)) * 0.68, pal["vest_ink"])
    d_zip_ao = _sd_segment(u, v, 0.50, 0.072, 0.50, 0.84)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, d_zip_ao)) * 0.48 * in_vest, pal["vest_shd"])

    # Soft subtle diagonal baffle tension folds near armpits & lower front pockets (authentic quilted cloth!)
    paint_cel_fold(
        sub, u, v, (0.285, 0.64), (0.338, 0.57), (0.390, 0.51),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
        ink_rgb=pal["vest_ink"], shadow_tint=(0.70, 0.66, 0.72), highlight_tint=(1.10, 1.09, 1.10),
    )
    paint_cel_fold(
        sub, u, v, (0.715, 0.64), (0.662, 0.57), (0.610, 0.51),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
        shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
        ink_rgb=pal["vest_ink"], shadow_tint=(0.70, 0.66, 0.72), highlight_tint=(1.10, 1.09, 1.10),
    )
    # Soft back shoulder-blade quilted compression creases
    paint_cel_fold(
        sub, u, v, (0.215, 0.64), (0.165, 0.54), (0.115, 0.44),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
        shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.42,
        ink_rgb=pal["vest_ink"], shadow_tint=(0.70, 0.66, 0.72), highlight_tint=(1.10, 1.09, 1.10),
    )
    paint_cel_fold(
        sub, u, v, (0.785, 0.64), (0.835, 0.54), (0.885, 0.44),
        shadow_width=0.020, highlight_width=0.014, ink_width=0.0018,
        shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.42,
        ink_rgb=pal["vest_ink"], shadow_tint=(0.70, 0.66, 0.72), highlight_tint=(1.10, 1.09, 1.10),
    )

    # Dark burgundy elastic bottom hem binding right along bottom edge of puffer vest (v in [0.068, 0.088])
    in_hem_bind = smoothstep(0.068, 0.072, v) * (1.0 - smoothstep(0.084, 0.090, v))
    blend_rgb(sub, in_hem_bind, pal["vest_trim"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - 0.086))) * 0.85, pal["vest_ink"])

    # Matte puffer nylon micro-ripstop weave across vest body
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=210.0, weave_freq_v=190.0, fleece_mottle=0.012, seed=17)

    # 3. Peeking Warm-Cream Ribbed Knit Sweater Hem beneath the vest (v in [0.014, 0.070]) + single-color return (v < 0.014)!
    in_cream_hem = 1.0 - smoothstep(0.068, 0.074, v)
    blend_rgb(sub, in_cream_hem, pal["knit_rib"])
    in_outer_hem = in_cream_hem * smoothstep(0.012, 0.018, v)
    h_rib = np.cos(u * 30.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, h_rib) * in_outer_hem * 0.34, pal["knit_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, h_rib) * in_outer_hem * 0.44, pal["knit_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, h_rib) * in_outer_hem * 0.56, pal["knit_ink"])
    # Cast overhang shadow from the puffed burgundy vest lip right onto the top of the cream knit hem!
    blend_rgb(sub, smoothstep(0.044, 0.070, v) * in_outer_hem * 0.62, pal["knit_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - 0.070))) * 0.88, pal["vest_ink"])
    # Clean single-color inner hem return at v < 0.014 (OutlineTaper=1.0)
    blend_rgb(sub, 1.0 - smoothstep(0.011, 0.016, v), pal["knit_in"])

    # =========================================================================
    # ZONE B: Closed Double-Walled Quilted Burgundy Stand Collar
    # v=[0..0.80] puffed matte burgundy outer collar; v=[0.82..1.00] single-color plum inner lining!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = pal["vest_mid"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.795, 0.815, v)
    blend_rgb(sub, np.exp(-((v - 0.50) / 0.24) ** 2) * in_outer_col * 0.52, pal["vest_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * in_outer_col * 0.62, pal["vest_shd"])
    # Crisp mid-collar horizontal quilt channel & base join stitch
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.032, np.abs(v - 0.42))) * in_outer_col * 0.48, pal["vest_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.030, v)) * in_outer_col * 0.72, pal["vest_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=90.0, weave_freq_v=65.0, fleece_mottle=0.010, seed=29)
    # Single-color clean inner stand-collar wall (v >= 0.81): ZERO Z-fighting!
    blend_rgb(sub, smoothstep(0.800, 0.820, v), pal["vest_lining"])

    # =========================================================================
    # ZONE C: Compact Single-Color Warm-Cream Knit Inner Collar Bib + NeckSkin + Placket + Metal
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_KNIT)
    # Clean single-color warm cream knit bib (zero grey stripes or busy noise inside V-opening!)
    sub[..., :3] = pal["knit_lit"]
    sub[..., 3] = 1.0

    # Sample median bright alpha=1.0 cheek skin from template atlas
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

    # Front Zipper Placket & Slanted Pocket Welts (rich dark burgundy storm placket + crisp center zip teeth!)
    sub, u, v = zone_slice(ZONE_PLACKET)
    sub[..., :3] = pal["vest_trim"]
    sub[..., 3] = 1.0
    # Lower half (v < 0.55): storm-flap zipper placket with subtle vertical matte highlight & center zip line
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.34, np.abs(v - 0.26))) * 0.45, pal["vest_mid"])
    edge_p = 1.0 - smoothstep(0.05, 0.14, np.minimum(v, np.abs(v - 0.55)))
    blend_rgb(sub, edge_p * 0.72, pal["vest_ink"])
    # Fine metallic zipper teeth razor-centered on the front placket face (v = 0.26)
    z_teeth = ((u * 44.0) % 1.0 < 0.52).astype(np.float32)
    z_line = (1.0 - smoothstep(0.020, 0.042, np.abs(v - 0.26))) * z_teeth * 0.55
    blend_rgb(sub, z_line, pal["metal_mid"])
    # Upper half (v >= 0.55): dark burgundy welt pocket lip & recessed pocket opening shadow
    in_pkt = smoothstep(0.54, 0.57, v)
    blend_rgb(sub, in_pkt, pal["vest_shd"])
    blend_rgb(sub, in_pkt * (1.0 - smoothstep(0.04, 0.14, np.abs(v - 0.82))) * 0.60, pal["vest_mid"])
    blend_rgb(sub, in_pkt * (1.0 - smoothstep(0.03, 0.12, np.abs(v - 0.62))) * 0.88, pal["vest_ink"])

    # Metallic Hardware (Zipper Pull + Matte Snap Studs)
    sub, u, v = zone_slice(ZONE_METAL)
    sub[..., :3] = pal["metal_mid"]
    sub[..., 3] = 1.0
    diag = np.clip(0.5 + 0.5 * np.sin((u * 1.4 + v * 1.8) * math.pi), 0.0, 1.0)
    blend_rgb(sub, smoothstep(0.55, 0.90, diag) * 0.65, pal["metal_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.15, 0.45, diag)) * 0.55, pal["metal_shd"])
    # Upper half (v >= 0.52): matte burgundy-rimmed snap button dome
    in_btn = smoothstep(0.50, 0.53, v)
    bv = (v - 0.52) / 0.48
    r_btn = np.sqrt(((u - 0.50) * 2.0) ** 2 + ((bv - 0.50) * 2.0) ** 2)
    cap = (1.0 - smoothstep(0.56, 0.66, r_btn)) * in_btn
    blend_rgb(sub, cap, pal["vest_shd"])
    cap_hi = (1.0 - smoothstep(0.15, 0.42, np.sqrt(((u - 0.44) * 2.2) ** 2 + ((bv - 0.60) * 2.2) ** 2))) * cap
    blend_rgb(sub, cap_hi * 0.55, pal["vest_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.abs(r_btn - 0.62))) * in_btn * 0.80, pal["metal_ink"])

    # =========================================================================
    # ZONE D: Cozy Warm-Cream Chunky Rib-Knit Sweater Sleeves + Burgundy Armhole Piping!
    # u=0.50 = OUTER LATERAL ARM; v=0.00..0.145 = snug cream ribbed cuff;
    # v=0.925..1.00 = dark-burgundy vest armhole elastic binding + tucked seam shadow!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = pal["knit_mid"]
    sub[..., 3] = 1.0

    # 1. Signature chunky fisherman/waffle rib-knit texture matching street-vest.png!
    in_knit_slv = smoothstep(0.140, 0.148, v) * (1.0 - smoothstep(0.915, 0.928, v))
    rib_col = np.cos(u * 20.0 * math.pi * 2.0)
    knit_v_stitch = np.cos(v * 52.0 * math.pi * 2.0 + 0.55 * np.sin(u * 20.0 * math.pi * 2.0))
    rib_hi = smoothstep(0.15, 0.88, rib_col) * in_knit_slv * 0.42
    rib_sh = smoothstep(-0.12, -0.86, rib_col) * in_knit_slv * 0.44
    waffle_sh = smoothstep(-0.20, -0.92, knit_v_stitch) * in_knit_slv * 0.22
    blend_rgb(sub, rib_hi, pal["knit_lit"])
    blend_rgb(sub, np.maximum(rib_sh, waffle_sh), pal["knit_shd"])
    blend_rgb(sub, smoothstep(-0.86, -0.98, rib_col) * in_knit_slv * 0.34, pal["knit_ink"])

    # 2. Broad soft knit form lighting (outer arm lift + inner arm shadow)
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.84, v) * in_knit_slv
    inner_arm = (1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))) * in_knit_slv
    modulate_lighting(
        sub,
        inner_arm * 0.46,
        outer_hi * 0.32,
        shadow_tint=(0.78, 0.76, 0.74),
        highlight_tint=(1.08, 1.08, 1.07),
    )

    # 3. Authentic HoYoverse Sleeve Knit Folds (elbow compression + forearm drape + wrist gather)
    paint_cel_fold(
        sub, u, v, (0.08, 0.58), (0.20, 0.55), (0.34, 0.50),
        shadow_width=0.032, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=pal["knit_ink"], shadow_tint=(0.78, 0.76, 0.74), highlight_tint=(1.08, 1.08, 1.07),
    )
    paint_cel_fold(
        sub, u, v, (0.92, 0.58), (0.80, 0.55), (0.66, 0.50),
        shadow_width=0.032, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=pal["knit_ink"], shadow_tint=(0.78, 0.76, 0.74), highlight_tint=(1.08, 1.08, 1.07),
    )
    paint_cel_fold(
        sub, u, v, (0.20, 0.40), (0.32, 0.32), (0.44, 0.24),
        shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
        ink_rgb=pal["knit_ink"], shadow_tint=(0.80, 0.78, 0.76), highlight_tint=(1.07, 1.07, 1.06),
    )
    paint_cel_fold(
        sub, u, v, (0.80, 0.40), (0.68, 0.32), (0.56, 0.24),
        shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
        shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
        ink_rgb=pal["knit_ink"], shadow_tint=(0.80, 0.78, 0.76), highlight_tint=(1.07, 1.07, 1.06),
    )
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.145, v_top=0.30, num_pleats=8, phase_offset=0.25,
        shadow_strength=0.28, highlight_strength=0.20, ink_rgb=pal["knit_ink"],
        shadow_tint=(0.80, 0.78, 0.76), highlight_tint=(1.07, 1.07, 1.07), ink_strength=0.28,
    )

    # 4. Crisp Warm-Cream Ribbed Wrist Cuff (v in [0.000, 0.145])
    in_cuff = 1.0 - smoothstep(0.141, 0.149, v)
    blend_rgb(sub, in_cuff, pal["knit_rib"])
    c_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.36, pal["knit_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.46, pal["knit_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.56, pal["knit_ink"])
    blend_rgb(sub, smoothstep(0.10, 0.145, v) * in_cuff * 0.38, pal["knit_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.145))) * 0.72, pal["knit_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.75, pal["knit_ink"])

    # 5. Crisp Dark-Burgundy Vest Armhole Binding Lip at Top of Sleeve Weld (v in [0.942, 1.000])
    #    Reads cleanly as a sleeveless quilted puffer vest resting over a chunky cream knit sweater!
    arm_cast_ao = smoothstep(0.924, 0.942, v) * (1.0 - smoothstep(0.942, 0.946, v)) * 0.34
    blend_rgb(sub, arm_cast_ao, pal["knit_shd"])
    in_arm_bind = smoothstep(0.942, 0.946, v)
    blend_rgb(sub, in_arm_bind, pal["vest_trim"])
    blend_rgb(sub, smoothstep(0.968, 0.996, v) * in_arm_bind * 0.55, pal["vest_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.944))) * 0.85, pal["vest_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.012, seed=47)

    # =========================================================================
    # ZONE E1: Tailored Charcoal-Espresso Trousers Pelvis (u=0.50 FRONT, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = pal["pant_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, pal["pant_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.34, pal["pant_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.44, pal["pant_shd"])

    # Front fly seam + J-stitch + crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.90), (0.50, 0.50), (0.50, 0.12),
                    width=0.0030, ink_rgb=pal["pant_ink"], ink_strength=0.78)
    paint_cel_fold(
        sub, u, v, (0.50, 0.20), (0.43, 0.35), (0.34, 0.54),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.67, 0.70), highlight_tint=(1.15, 1.14, 1.15),
    )
    paint_cel_fold(
        sub, u, v, (0.50, 0.20), (0.57, 0.35), (0.66, 0.54),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.67, 0.70), highlight_tint=(1.15, 1.14, 1.15),
    )
    # Slanted side pockets & continuous outer side seam at u = 0.25, 0.75 matching ZONE_BOTTOM u = 0.50!
    paint_seam_line(sub, u, v, (0.382, 0.82), (0.355, 0.56), (0.320, 0.30),
                    width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.68)
    paint_seam_line(sub, u, v, (0.618, 0.82), (0.645, 0.56), (0.680, 0.30),
                    width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.68)
    for u_hip in (0.25, 0.75):
        d_os = _sd_segment(u, v, u_hip, 0.01, u_hip, 0.95)
        blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0036, d_os)) * 0.72, pal["pant_ink"])
    # Back center seam & soft under-seat drape creases
    d_bs = _sd_segment(u, v, 0.004, 0.04, 0.004, 0.90)
    blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0036, d_bs)) * 0.70, pal["pant_ink"])
    paint_cel_fold(
        sub, u, v, (0.02, 0.22), (0.10, 0.31), (0.18, 0.42),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.60,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.66, 0.65, 0.68), highlight_tint=(1.15, 1.14, 1.15),
    )
    paint_cel_fold(
        sub, u, v, (0.98, 0.22), (0.90, 0.31), (0.82, 0.42),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.60,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.66, 0.65, 0.68), highlight_tint=(1.15, 1.14, 1.15),
    )

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=165.0, weave_freq_v=85.0, fleece_mottle=0.018, seed=53)

    # =========================================================================
    # ZONE E2: Tailored Charcoal-Espresso Straight-Leg Trousers (u=0.50 OUTER, u=0.75 FRONT, u=0.25 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = pal["pant_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, pal["pant_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.88, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), pal["pant_lit"])

    # Outer tailored side seam at u = 0.50 (matches ZONE_PELVIS u = 0.25/0.75 1:1!) & inner inseam
    d_ls = _sd_segment(u, v, 0.50, 0.04, 0.50, 0.99)
    blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0036, d_ls)) * 0.72, pal["pant_ink"])
    dash_ls = ((v * 26.0) % 1.0 < 0.58).astype(np.float32)
    d_lst = _sd_segment(u, v, 0.507, 0.04, 0.507, 0.99)
    blend_rgb(sub, (1.0 - smoothstep(0.0010, 0.0024, d_lst)) * dash_ls * 0.38, pal["pant_stitch"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, pal["pant_ink"])

    # Soft tailored chino/twill leg folds
    paint_cel_fold(
        sub, u, v, (0.95, 0.89), (0.83, 0.82), (0.69, 0.75),
        shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
        shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.67, 0.70), highlight_tint=(1.14, 1.13, 1.14),
    )
    paint_cel_fold(
        sub, u, v, (0.92, 0.53), (0.79, 0.50), (0.66, 0.47),
        shadow_width=0.032, highlight_width=0.024, ink_width=0.0022,
        shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.30, ink_strength=0.44,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.70, 0.69, 0.72), highlight_tint=(1.13, 1.12, 1.13),
    )
    paint_cel_fold(
        sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.42, 0.50),
        shadow_width=0.036, highlight_width=0.026, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.48,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.67, 0.70), highlight_tint=(1.12, 1.11, 1.12),
    )
    # Soft natural ankle break fold right above the hem
    paint_cel_fold(
        sub, u, v, (0.14, 0.16), (0.52, 0.13), (0.90, 0.17),
        shadow_width=0.026, highlight_width=0.020, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.32, highlight_strength=0.22, ink_strength=0.38,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.72, 0.71, 0.74), highlight_tint=(1.11, 1.10, 1.11),
    )
    # Crisp stitched trouser bottom hem (v ~ 0.042) + dark ankle tuck inside shoe collar (v < 0.036)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.042))) * 0.82, pal["pant_ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.032, 0.038, v), pal["shoe_collar"])

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=165.0, weave_freq_v=190.0, fleece_mottle=0.018, seed=61)

    # =========================================================================
    # ZONE F: Off-White Street Sneakers with Charcoal-Espresso Side Stripes & Burgundy Heel Tab
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = pal["shoe_upper"]
    sub[..., 3] = 1.0

    blend_rgb(sub, smoothstep(0.28, 0.48, v) * (1.0 - smoothstep(0.50, 0.72, v)) * 0.25, pal["shoe_upper_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), pal["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.095, v), pal["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.009, 0.022, np.abs(v - 0.295))) * 0.85, pal["pant_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.175))) * 0.28, pal["pant_ink"])

    mudguard = (
        (1.0 - smoothstep(0.17, 0.21, np.abs(u - 0.50)))
        * smoothstep(0.29, 0.31, v)
        * (1.0 - smoothstep(0.51, 0.55, v))
    )
    blend_rgb(sub, mudguard, pal["shoe_suede"])
    mud_edge = (
        (1.0 - smoothstep(0.006, 0.016, np.abs(v - 0.53)))
        * (1.0 - smoothstep(0.17, 0.21, np.abs(u - 0.50)))
    )
    blend_rgb(sub, mud_edge * 0.45, pal["pant_ink"])

    # Burgundy heel tab echoing the puffer vest + dark charcoal-espresso slanted side stripes!
    heel_tab = (1.0 - smoothstep(0.11, 0.14, np.minimum(u, 1.0 - u))) * smoothstep(0.54, 0.58, v) * (1.0 - smoothstep(0.84, 0.88, v))
    blend_rgb(sub, heel_tab, pal["shoe_accent"])
    for side_sgn in (-1.0, 1.0):
        for du_off in (0.0, 0.055):
            u_bot = 0.50 + side_sgn * (0.225 + du_off)
            u_top = 0.50 + side_sgn * (0.185 + du_off)
            d_st = _sd_segment(u, v, u_bot, 0.32, u_top, 0.62)
            st_m = (1.0 - smoothstep(0.013, 0.020, d_st)) * smoothstep(0.295, 0.315, v)
            blend_rgb(sub, st_m, pal["shoe_dark"])

    tongue = (1.0 - smoothstep(0.095, 0.118, np.abs(u - 0.50))) * smoothstep(0.53, 0.57, v)
    blend_rgb(sub, tongue, pal["shoe_sole"])
    for lv in (0.60, 0.68, 0.76, 0.84):
        dl = _sd_segment(u, v, 0.415, lv, 0.585, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.020, dl)) * tongue, pal["shoe_lace"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, pal["shoe_collar"])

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


def build_box_ribbon(
    name: str,
    spine: list[Vector],
    normals_out: list[Vector],
    half_width: float,
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    closed_spine: bool = False,
    taper_val: float = 0.25,
    v_sub: tuple[float, float] = (0.0, 1.0),
) -> bpy.types.Object:
    """Build a crisp beveled rectangular placket/welt/zipper pull strip along a 3D spine."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    prof = [
        (-1.00, 0.00),
        (-1.00, 0.72),
        (-0.82, 1.00),
        (0.82, 1.00),
        (1.00, 0.72),
        (1.00, 0.00),
    ]
    n_p = len(prof)
    n_s = len(spine)
    rings: list[list[bmesh.types.BMVert]] = []

    for i in range(n_s):
        p_prev = spine[(i - 1) % n_s] if closed_spine else spine[max(0, i - 1)]
        p_next = spine[(i + 1) % n_s] if closed_spine else spine[min(n_s - 1, i + 1)]
        tang = p_next - p_prev
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, 1.0))
        else:
            tang.normalize()
        n_out = normals_out[i].normalized() if normals_out[i].length_squared > 1e-10 else Vector((0.0, -1.0, 0.0))
        n_out = n_out - tang * n_out.dot(tang)
        if n_out.length_squared < 1e-10:
            n_out = Vector((0.0, -1.0, 0.0))
        n_out.normalize()
        binorm = tang.cross(n_out).normalized()
        ring = []
        for sw, st in prof:
            pt = spine[i] + binorm * (sw * half_width) + n_out * (st * thickness)
            ring.append(bm.verts.new(pt))
        rings.append(ring)

    s_steps = n_s if closed_spine else (n_s - 1)
    for i in range(s_steps):
        ni = (i + 1) % n_s
        u0 = i / float(max(1, s_steps))
        u1 = (i + 1) / float(max(1, s_steps))
        for k in range(n_p):
            nk = (k + 1) % n_p
            v0 = v_sub[0] + (v_sub[1] - v_sub[0]) * (k / float(n_p))
            v1 = v_sub[0] + (v_sub[1] - v_sub[0]) * ((k + 1) / float(n_p))
            f = bm.faces.new((rings[i][k], rings[ni][k], rings[ni][nk], rings[i][nk]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u0, v1, zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    if not closed_spine:
        for end_ring, flip in ((rings[0], True), (rings[-1], False)):
            verts_cap = list(reversed(end_ring)) if flip else end_ring
            f = bm.faces.new(verts_cap)
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.5 * (v_sub[0] + v_sub[1]), zone)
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


def build_snap_stud(
    name: str,
    center: Vector,
    normal: Vector,
    radius: float,
    height: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    taper_val: float = 0.55,
) -> bpy.types.Object:
    """Build a crisp miniature puffer-vest snap stud dome snapped onto the front placket."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u_ax = n_ax.cross(ref).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nu = 12
    specs = [
        (radius * 0.96, 0.00 * height, 0.44),
        (radius * 1.00, 0.55 * height, 0.44),
        (radius * 0.72, 0.92 * height, 0.30),
    ]
    rings = []
    for rad, h_off, uv_r in specs:
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            pt = center + n_ax * h_off + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad)
            ring.append((bm.verts.new(pt), 0.5 + math.cos(a) * uv_r, 0.76 + math.sin(a) * (uv_r * 0.44)))
        rings.append(ring)

    for ir in range(len(rings) - 1):
        for iu in range(nu):
            niu = (iu + 1) % nu
            va, ua, va_uv = rings[ir][iu]
            vb, ub, vb_uv = rings[ir][niu]
            vc, uc, vc_uv = rings[ir + 1][niu]
            vd, ud, vd_uv = rings[ir + 1][iu]
            f = bm.faces.new((va, vb, vc, vd))
            for loop, (uu, vv) in zip(f.loops, ((ua, va_uv), (ub, vb_uv), (uc, vc_uv), (ud, vd_uv))):
                loop[uv_layer].uv = zone_uv(uu, vv, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    v_top = bm.verts.new(center + n_ax * height)
    for iu in range(nu):
        niu = (iu + 1) % nu
        va, ua, va_uv = rings[-1][iu]
        vb, ub, vb_uv = rings[-1][niu]
        f = bm.faces.new((va, vb, v_top))
        for loop, (uu, vv) in zip(f.loops, ((ua, va_uv), (ub, vb_uv), (0.5, 0.76))):
            loop[uv_layer].uv = zone_uv(uu, vv, zone)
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


# -----------------------------------------------------------------------------
# Main Garment Assembly for Puffer Vest (Female & Male)
# -----------------------------------------------------------------------------

def build_street_vest_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-vest"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_vest_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-vest"),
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
        t_hd = 0.12 * _sstep(neck_z + 0.005 * s, neck_z + 0.055 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Explicit covered-bone culling keeping Head + all 10 articulated fingers
    #    + 2.8 cm of distal forearm tucked cleanly inside the cream ribbed knit cuffs!)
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
            "Hips", "Chest", "LeftArm", "RightArm",
            "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot",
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (<= 0.88 Head) + Compact Cream InnerKnit Bib
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.014 if not is_male else 0.010)
    z_hem = hips_z - (0.044 if not is_male else 0.050) * s
    z_vest_bot = z_hem + 0.018 * s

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

    _, _, rib_rx_raw = body.torso_bounds(chest_z + 0.04 * s)
    assert rib_rx_raw < abs(p_sh_l.x), f"{out_stem}: ribcage rx ({rib_rx_raw:.4f}) >= LeftArm.x ({abs(p_sh_l.x):.4f})"

    def torso_vest_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        """Return quilted puffer vest `(y_front, y_back, rx)` preserving anatomical S-curve!"""
        ease_x = (0.0085 if not is_male else 0.0095) * s + extra_pad * 0.45
        ease_f = (0.012 if not is_male else 0.013) * s + extra_pad
        ease_b = (0.013 if not is_male else 0.014) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped strictly at 0.88 Head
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

    # Compact Warm-Cream Knit Inner Collar Bib strictly INSIDE the stand-collar V-opening!
    # 48-seg rolled crewneck rim standing +4 mm outside NeckSkin then turning 90-deg inward;
    # rx <= 0.064*s, yb <= 0.058*s -> 5+ cm clear of armholes & shoulder blades (0 back/side poke!)
    z_v_apex = sh_z - (0.040 if not is_male else 0.044) * s
    z_tee_top = neck_z - 0.002 * s
    n_tee_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    knit_v_specs = [
        (0.00, z_v_apex - 0.018 * s, 0.036 * s, y_chest_v - 0.006 * s, 0.048 * s, 0),
        (0.24, z_v_apex - 0.004 * s, 0.046 * s, y_chest_v + 0.005 * s, 0.054 * s, 0),
        (0.48, z_v_apex + 0.014 * s, 0.056 * s, y_chest_v + 0.004 * s, 0.058 * s, 0),
        (0.68, z_v_apex + 0.032 * s, 0.062 * s, y_chest_v - 0.003 * s, 0.058 * s, 0),
        (0.82, neck_z - 0.016 * s,   0.062 * s, nk_r * 1.38,           0.056 * s, 0),
        (0.92, z_tee_top - 0.004 * s, nk_r * 1.15, nk_r * 1.12,        nk_r * 1.06, 1),
        (0.97, z_tee_top,            nk_r * 1.13, nk_r * 1.10,         nk_r * 1.04, 2),
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,        nk_r * 0.84, 3),
    ]
    knit_rings = []
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in knit_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.004 * s, ease_front=0.008 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.058 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = 0.012 * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        knit_rings.append(ring_t)
    inner_knit_obj = build_loft_mesh(
        f"{out_stem}_InnerKnit", knit_rings, ZONE_INNER_KNIT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED QUILTED PUFFER VEST + CREAM KNIT SLEEVES MANIFOLD
    #    18 vertical torso rings (iv=11..15 -> 4 steps x 8 cols = 24-vert armhole!)
    #    5 REAL 3D sculpted horizontal pillowy quilted baffles along the torso!
    # -------------------------------------------------------------------------
    n_u = 48
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.010 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Stand collar radii (computed at actual collarbone level so StandCollar hugs sleekly & 0 intrusion!)
    rx_col_in = (0.068 if not is_male else 0.074) * s
    rx_col_out = (0.086 if not is_male else 0.094) * s
    yf_v_ref, _, _ = torso_vest_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.14)
    y_col_f_in = abs(body.torso_bounds(sh_z - 0.012 * s)[0]) - 0.004 * s
    y_col_b_in = abs(body.torso_bounds(sh_z - 0.012 * s)[1]) - 0.004 * s
    rx_sh_top = max(rx_col_out + 0.004 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    # (v_uv, z_ring, extra_pad, baffle_puff, wfill)
    span_lo = (sh_z - 0.088 * s) - z_vest_bot
    v_levels = [
        (0.000, z_hem + 0.004 * s,               -0.008 * s, 0.00, 0.16),  # 0 hidden single-color inner cream hem return
        (0.014, z_hem,                           -0.001 * s, 0.00, 0.16),  # 1 peeking warm-cream ribbed knit hem bottom
        (0.062, z_vest_bot,                      -0.002 * s, 0.00, 0.18),  # 2 top of cream knit hem tucked under vest
        (0.072, z_vest_bot + 0.002 * s,           0.004 * s, 0.10, 0.30),  # 3 puffer vest bottom binding lip
        (0.148, z_vest_bot + span_lo * 0.145,     0.005 * s, 0.92, 0.34),  # 4 Baffle 1 crest
        (0.224, z_vest_bot + span_lo * 0.290,     0.003 * s, 0.00, 0.34),  # 5 Quilt seam 1
        (0.302, z_vest_bot + span_lo * 0.435,     0.006 * s, 0.98, 0.36),  # 6 Baffle 2 crest
        (0.380, z_vest_bot + span_lo * 0.580,     0.003 * s, 0.00, 0.34),  # 7 Quilt seam 2
        (0.460, z_vest_bot + span_lo * 0.725,     0.006 * s, 0.98, 0.30),  # 8 Baffle 3 crest
        (0.540, z_vest_bot + span_lo * 0.870,     0.003 * s, 0.00, 0.24),  # 9 Quilt seam 3
        (0.605, z_vest_bot + span_lo * 0.945,     0.005 * s, 0.80, 0.20),  # 10 Baffle 4 lower rise
        (0.648, sh_z - 0.088 * s,                 0.006 * s, 0.95, 0.16),  # 11 <- iv_lo armhole bottom (Baffle 4 crest!)
        (0.720, sh_z - 0.050 * s,                 0.002 * s, 0.00, 0.12),  # 12 Quilt seam 4
        (0.805, sh_z - 0.010 * s,                 0.005 * s, 0.78, 0.08),  # 13 Baffle 5 upper chest crest
        (0.885, sh_z + 0.014 * s,                 0.002 * s, 0.25, 0.04),  # 14 Upper shoulder yoke
        (0.952, sh_z + 0.034 * s,                -0.001 * s, 0.00, 0.02),  # 15 <- iv_hi armhole top (strictly outside collar!)
        (0.985, sh_z + 0.014 * s,                -0.001 * s, 0.00, 0.00),  # 16 open neckline strictly outside inner collar wall
        (1.000, sh_z + 0.000 * s,                -0.002 * s, 0.00, 0.00),  # 17 hidden return inside outer collar wall
    ]

    torso_rings = []
    torso_vs = []
    max_rib_rx_actual = 0.0
    for v_uv, z_ring, extra_pad, puff, wfill in v_levels:
        yf, yb, rx = torso_vest_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        # Keep vest hip hem sleekly outside pelvis outer line without flaring wide
        if 0.070 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.14, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + 0.0005 * s * hem_w)
        # Keep ribcage strictly narrower than LeftArm.x so dropped arms NEVER clip the vest!
        if 0.30 <= v_uv <= 0.78:
            rx = min(rx, abs(p_sh_l.x) - (0.0045 if not is_male else 0.0065) * s)
        if v_uv >= 0.80:
            yf = min(yf, -(y_col_f_in + 0.012 * s))
            yb = max(yb, y_col_b_in + 0.012 * s)
        if v_uv >= 0.88:
            rx = max(rx, rx_sh_top)

        # Apply REAL 3D sculpted horizontal puffer baffle pillowing (stronger on front/back, subtle laterally!)
        puff_fb = 0.0085 * s * puff
        puff_lat = 0.0026 * s * puff
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            # Pinch gently at front center zipper channel (az ~ 0) so quilted chambers cushion either side of zip!
            zip_pinch = 1.0 - 0.55 * (max(0.0, cf) ** 14.0) if v_uv >= 0.070 else 1.0
            pf_cur = puff_fb * zip_pinch
            rx_cur = rx + puff_lat
            if 0.30 <= v_uv <= 0.78:
                rx_cur = min(rx_cur, abs(p_sh_l.x) - (0.0035 if not is_male else 0.0050) * s)
                max_rib_rx_actual = max(max_rib_rx_actual, rx_cur)
            x_p, y_p = body.eval_torso_xy(az, yf - pf_cur, yb + pf_cur, rx_cur)
            z_cur = z_ring
            if v_uv > 0.72:
                # Front V-throat opening strictly aligned with StandCollar front V-notch
                front_v = max(0.0, cf) ** 2.15
                back_v = max(0.0, -cf) ** 1.65
                drop_f = max(0.056 * s, z_ring - (z_v_apex - 0.018 * s))
                drop_b = max(0.022 * s, z_ring - (sh_z - 0.004 * s))
                t_top = _sstep(0.72, 0.975, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    assert max_rib_rx_actual < abs(p_sh_l.x), (
        f"{out_stem}: actual vest ribcage rx ({max_rib_rx_actual:.4f}) >= LeftArm.x ({abs(p_sh_l.x):.4f})"
    )

    # Build 24-seg concentric chunky cream rib-knit sleeves with 3-ring rounded anime deltoid shoulders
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

        k_m = 1.05 if is_male else 1.00
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.029 * s * k_m, 0.080, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.820), 0.031 * s * k_m, 0.145, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.041 * s * k_m, 0.175, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.720), 0.048 * s * k_m, 0.235, 0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.625), 0.050 * s * k_m, 0.305, 0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.500), 0.048 * s * k_m, 0.380, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.340), 0.046 * s * k_m, 0.455, 0.25, 0.25, None),
            (p_el.lerp(p_wr, 0.160), 0.044 * s * k_m, 0.530, 0.15, 0.20, None),
            (p_el,                   0.044 * s * k_m, 0.585, 0.15, 0.18, None),
            (p_sh.lerp(p_el, 0.720), 0.044 * s * k_m, 0.670, 0.10, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.045 * s * k_m, 0.745, 0.00, 0.08, None),
            # 3-ring rounded anime deltoid dome curving monotonically down & out from vest armhole
            (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, 0.818, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.047 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.049 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0018 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_top_whole(co: Vector, region: str) -> dict[str, float]:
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
        # Cuff weighted 65% Forearm / 35% Wrist at bottom rim
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    top_obj = build_welded_top_with_sleeves(
        f"{out_stem}_VestSweaterWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_TORSO,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(11, 15),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_top_whole,
        taper_val=0.0,
    )

    # Set OutlineTaper = 1.0 on BOTH hidden neckline return (v_uv >= 0.96) AND inner hem return (v_uv <= 0.015)!
    uv0_tw = top_obj.data.uv_layers.get("UVMap")
    uv1_tw = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.956)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.015)
        for poly in top_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4:
                if max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut:
                    for li in poly.loop_indices:
                        uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS CLOSED DOUBLE-WALLED QUILTED BURGUNDY STAND COLLAR
    #    Outer quilted wall (v=[0..0.79]) -> single-color deep plum inner wall (v=[0.81..1.00],
    #    OutlineTaper=1.0, >=12 mm wall thickness, ZERO vest intrusion inside opening!)
    # -------------------------------------------------------------------------
    y_col_f_out = y_col_f_in + 0.015 * s
    y_col_b_out = y_col_b_in + 0.016 * s
    y_nape_out = nk_r * 1.56 + 0.012 * s
    y_nape_in = nk_r * 1.30
    z_sc_side = neck_z + (0.015 if not is_male else 0.018) * s
    z_sc_back = neck_z + (0.018 if not is_male else 0.022) * s
    collar_specs = [
        # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back)
        (0.00, z_v_apex - 0.014 * s, sh_z + 0.014 * s,      sh_z - 0.010 * s,      rx_col_out + 0.007 * s, y_col_f_out + 0.006 * s, y_col_b_out + 0.009 * s),
        (0.18, z_v_apex - 0.004 * s, sh_z + 0.028 * s,      sh_z + 0.012 * s,      rx_col_out + 0.007 * s, y_col_f_out + 0.007 * s, y_col_b_out + 0.008 * s),
        (0.45, z_v_apex + 0.008 * s, z_sc_side - 0.010 * s, z_sc_back - 0.010 * s, rx_col_out + 0.002 * s, y_col_f_out + 0.003 * s, 0.55 * y_col_b_out + 0.45 * y_nape_out),
        (0.72, z_v_apex + 0.016 * s, z_sc_side,             z_sc_back,             rx_col_out - 0.007 * s, y_col_f_out - 0.004 * s, y_nape_out + 0.006 * s),
        # Rolled plush top crest turning cleanly inward with >=11 mm wall thickness & sleek nape taper
        (0.81, z_v_apex + 0.015 * s, z_sc_side + 0.003 * s, z_sc_back + 0.003 * s, rx_col_in + 0.004 * s,  y_col_f_in + 0.002 * s,  y_nape_in + 0.008 * s),
        (0.88, z_v_apex + 0.006 * s, z_sc_side - 0.006 * s, z_sc_back - 0.006 * s, rx_col_in - 0.002 * s,  y_col_f_in - 0.003 * s,  y_nape_in + 0.002 * s),
        # Clean single-color inner stand-collar wall descending neatly onto InnerKnit
        (0.95, z_v_apex - 0.006 * s, sh_z + 0.022 * s,      sh_z + 0.010 * s,      rx_col_in - 0.006 * s,  y_col_f_in - 0.006 * s,  y_nape_in - 0.004 * s),
        (1.00, z_v_apex - 0.016 * s, sh_z + 0.006 * s,      sh_z - 0.004 * s,      rx_col_in - 0.010 * s,  y_col_f_in - 0.010 * s,  y_nape_in - 0.008 * s),
    ]
    collar_rings = []
    collar_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in collar_specs:
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                wf = cf ** 1.55
                z_cur = z_f * wf + z_s * (1.0 - wf)
                ry_cur = ry_f
            else:
                wb = (-cf) ** 1.25
                z_cur = z_b * wb + z_s * (1.0 - wb)
                ry_cur = ry_b
            ring.append(Vector((math.sin(az) * rx_c, -cf * ry_cur, z_cur)))
        collar_rings.append(ring)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_StandCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_z_min, v_z_max = ZONE_COLLAR[1]
        v_cut = v_z_min + (v_z_max - v_z_min) * (0.008 + 0.984 * 0.805)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # Programmatic 0-intrusion & 0-inner-back-poke audits!
    vest_intrusions = 0
    for v in top_obj.data.vertices:
        if v.co.z > z_v_apex + 0.004 * s:
            ex = v.co.x / max(1e-5, rx_col_in - 0.002 * s)
            ry_lim = (y_col_f_in - 0.002 * s) if v.co.y <= 0.0 else (y_col_b_in - 0.002 * s)
            ey = v.co.y / max(1e-5, ry_lim)
            if (ex * ex + ey * ey) < 1.0:
                vest_intrusions += 1
    assert vest_intrusions == 0, f"{out_stem}: {vest_intrusions} VestSweaterWhole verts intrude inside StandCollar!"

    inner_back_poke = 0
    for v in inner_knit_obj.data.vertices:
        if v.co.y > 0.064 * s or abs(v.co.x) > 0.068 * s:
            inner_back_poke += 1
    assert inner_back_poke == 0, f"{out_stem}: {inner_back_poke} InnerKnit verts exceed compact collar footprint!"

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped 3D Front Zipper Placket, Metallic Zipper Pull, 4 Snap Studs & 2 Slanted Welt Pockets
    #    All snapped directly onto VestSweaterWhole + DATA_TRANSFER weights -> zero float or clip!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_vest(pts: list[Vector], offset: float) -> tuple[list[Vector], list[Vector]]:
        snapped: list[Vector] = []
        nrms: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fi = top_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if n_out.y > 0.2:
                    n_out = -n_out
                snapped.append(loc + n_out * offset)
                nrms.append(n_out)
            else:
                snapped.append(p)
                nrms.append(Vector((0.0, -1.0, 0.0)))
        return snapped, nrms

    def transfer_weights_from_vest(obj: bpy.types.Object) -> None:
        obj.vertex_groups.clear()
        for bn in bone_names:
            obj.vertex_groups.new(name=bn)
        mod = obj.modifiers.new(name="CopyVestWeights", type="DATA_TRANSFER")
        mod.object = top_obj
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    # Center-front storm zipper placket (from vest bottom lip up to V-apex)
    n_plk = 16
    plk_probe = []
    for k in range(n_plk):
        tk = k / float(n_plk - 1)
        zk = (z_vest_bot + 0.004 * s) + (z_v_apex - 0.006 * s - (z_vest_bot + 0.004 * s)) * tk
        yf_k, _, _ = torso_vest_bounds(zk, extra_pad=0.014 * s, waist_fill=0.22)
        plk_probe.append(Vector((0.0, yf_k - 0.025 * s, zk)))
    plk_pts, plk_nrms = snap_to_vest(plk_probe, offset=0.0018 * s)
    o_plk = build_box_ribbon(
        f"{out_stem}_ZipPlacket", plk_pts, plk_nrms,
        half_width=(0.0110 if not is_male else 0.0122) * s, thickness=0.0036 * s,
        zone=ZONE_PLACKET, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_torso,
        closed_spine=False, taper_val=0.24, v_sub=(0.02, 0.50),
    )
    transfer_weights_from_vest(o_plk)

    # Sculpted metallic zipper slider & pull tab resting neatly at the front V-apex!
    zp_pts, zp_nrms = snap_to_vest([
        Vector((0.0, yf_v_ref - 0.035 * s, z_v_apex - 0.006 * s)),
        Vector((0.0, yf_v_ref - 0.035 * s, z_v_apex - 0.028 * s)),
    ], offset=0.0056 * s)
    o_zpull = build_box_ribbon(
        f"{out_stem}_ZipPull", zp_pts, zp_nrms,
        half_width=0.0044 * s, thickness=0.0030 * s,
        zone=ZONE_METAL, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_chest_only,
        closed_spine=False, taper_val=0.35, v_sub=(0.02, 0.46),
    )
    transfer_weights_from_vest(o_zpull)

    # 4 Subtle Matte-Burgundy & Brass Placket Snap Studs down the storm placket
    for s_idx, f_snap in enumerate((0.14, 0.36, 0.58, 0.80)):
        zs = (z_vest_bot + 0.008 * s) + (z_v_apex - 0.022 * s - (z_vest_bot + 0.008 * s)) * f_snap
        yf_s, _, _ = torso_vest_bounds(zs, extra_pad=0.014 * s, waist_fill=0.22)
        sp_pts, sp_nrms = snap_to_vest([Vector((0.0, yf_s - 0.025 * s, zs))], offset=0.0048 * s)
        o_snap = build_snap_stud(
            f"{out_stem}_SnapStud_{s_idx}",
            center=sp_pts[0],
            normal=sp_nrms[0],
            radius=0.0048 * s,
            height=0.0026 * s,
            zone=ZONE_METAL,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            weight_fn=w_torso,
            taper_val=0.55,
        )
        transfer_weights_from_vest(o_snap)

    # Dual Slanted Lower-Front Hand-Warmer Welt Pockets (symmetric Left & Right!)
    for sgn, tag in ((1.0, "L"), (-1.0, "R")):
        pkt_probe = []
        for k in range(6):
            tk = k / 5.0
            zk = z_vest_bot + (0.042 + 0.088 * tk) * s
            az_p = sgn * math.radians(46.0 - 15.0 * tk)
            yf_p, yb_p, rx_p = torso_vest_bounds(zk, extra_pad=0.015 * s, waist_fill=0.22)
            xp, yp = body.eval_torso_xy(az_p, yf_p - 0.020 * s, yb_p, rx_p + 0.016 * s)
            pkt_probe.append(Vector((xp, yp, zk)))
        pkt_pts, pkt_nrms = snap_to_vest(pkt_probe, offset=0.0024 * s)
        o_pkt = build_box_ribbon(
            f"{out_stem}_WeltPocket_{tag}", pkt_pts, pkt_nrms,
            half_width=0.0085 * s, thickness=0.0040 * s,
            zone=ZONE_PLACKET, outfit_col=outfit_col, mat=mat,
            bone_names=bone_names, weight_fn=w_torso,
            closed_spine=False, taper_val=0.28, v_sub=(0.56, 0.98),
        )
        transfer_weights_from_vest(o_pkt)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED TAILORED CHARCOAL-ESPRESSO TROUSERS MANIFOLD
    #    n_pw = 24 (M = 12) + K = 11 crotch saddle -> exact 24-vert leg loops,
    #    trim front thigh ease, dense upper-hip rings, C1 Hips->Thigh blend, -1.4 cm ankle tuck!
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.036 * s
    pelv_rings = []
    pelv_vs = [0.00, 0.24, 0.50, 0.74, 1.00]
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
            ease_x=0.009 * s - top_tuck,
            ease_front=(0.0055 if not is_male else 0.0050) * s - top_tuck,
            ease_back=(0.013 if not is_male else 0.013) * s - top_tuck,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.74
            rx_smooth = x_outer_top_leg - (0.006 * s) * (t_up ** 1.30)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.cos(6.0 * az) * (1.0 - iv * 0.16)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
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

        k_st = 1.05 if is_male else 1.00
        trouser_levels = [
            (p_ft.z - 0.014 * s,        0.003 * s,        0.003 * s,        0.003 * s,        0.000, 0.0, 0.0),  # tucked -1.4 cm inside shoe!
            (p_ft.z + 0.014 * s,        0.008 * s,        0.007 * s,        0.008 * s,        0.028, 0.0, 0.0),
            (p_ft.z + 0.026 * s,        0.021 * s * k_st, 0.016 * s * k_st, 0.021 * s * k_st, 0.044, 0.20, 0.0), # trouser bottom hem
            (p_ft.z + 0.072 * s,        0.022 * s * k_st, 0.015 * s * k_st, 0.023 * s * k_st, 0.095, 0.40, 0.30),
            (p_ft.z + 0.135 * s,        0.023 * s * k_st, 0.014 * s * k_st, 0.024 * s * k_st, 0.165, 0.38, 0.22),
            (p_ft.z + 0.215 * s,        0.020 * s * k_st, 0.012 * s * k_st, 0.020 * s * k_st, 0.255, 0.28, 0.14),
            (p_kn.lerp(p_ft, 0.42).z,   0.018 * s * k_st, 0.010 * s * k_st, 0.019 * s * k_st, 0.345, 0.24, 0.10),
            (p_kn.z - 0.032 * s,        0.017 * s * k_st, 0.009 * s * k_st, 0.019 * s * k_st, 0.435, 0.28, 0.14),
            (p_kn.z + 0.004 * s,        0.018 * s * k_st, 0.009 * s * k_st, 0.020 * s * k_st, 0.485, 0.30, 0.10),
            (p_kn.z + 0.048 * s,        0.016 * s * k_st, 0.008 * s * k_st, 0.019 * s * k_st, 0.545, 0.24, 0.05),
            (p_th.lerp(p_kn, 0.56).z,   0.013 * s * k_st, 0.007 * s * k_st, 0.018 * s * k_st, 0.665, 0.16, 0.00),
            (p_th.lerp(p_kn, 0.35).z,   0.011 * s * k_st, 0.006 * s * k_st, 0.016 * s * k_st, 0.800, 0.10, 0.00),
            (z_crotch - 0.056 * s,      0.010 * s,        0.0055 * s,       0.015 * s,        0.885, 0.04, 0.00),
            (z_crotch - 0.036 * s,      0.010 * s,        0.0052 * s,       0.014 * s,        0.930, 0.02, 0.00),
            (z_crotch - 0.018 * s,      0.010 * s,        0.0050 * s,       0.014 * s,        0.968, 0.00, 0.00),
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
                w_r = 0.0022 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.38 * math.sin(8.0 * a - v_uv * 5.0)
                )
                dz = 0.0026 * s * z_wave * math.sin(4.0 * a + 0.6)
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
            if co.z >= z_hip_hi or abs(co.x) < 0.003 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x > 0.0 else "Right"
            lat_mid = _sstep(0.003 * s, 0.022 * s, abs(co.x))
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff * lat_mid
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
    # 7. Off-White Minimalist Street Sneakers with Charcoal-Espresso Side Stripes & Burgundy Heel Tab
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.130 * s * k_sh, 0.045 * s * k_sh, 0.00),
            (0.009 * s, 0.052 * s * k_sh, 0.148 * s * k_sh, 0.052 * s * k_sh, 0.10),
            (0.026 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.28),
            (0.042 * s, 0.051 * s * k_sh, 0.138 * s * k_sh, 0.052 * s * k_sh, 0.46),
            (0.060 * s, 0.047 * s * k_sh, 0.104 * s * k_sh, 0.050 * s * k_sh, 0.68),
            (0.079 * s, 0.044 * s * k_sh, 0.070 * s * k_sh, 0.047 * s * k_sh, 0.86),
            (0.092 * s, 0.041 * s * k_sh, 0.053 * s * k_sh, 0.043 * s * k_sh, 1.00),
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
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.80 and cf > 0.50:
                    z_cur += 0.011 * s * ((cf - 0.50) / 0.50)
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
    # 8. Built-in Phase 2 Symmetry, Finger Preservation & Intrusion Audit!
    # -------------------------------------------------------------------------
    def count_bone_verts(obj_list: list[bpy.types.Object], bname: str) -> int:
        cnt = 0
        for o in obj_list:
            vg = o.vertex_groups.get(bname)
            if vg is None:
                continue
            gi = vg.index
            for v in o.data.vertices:
                if any(g.group == gi and g.weight > 1e-4 for g in v.groups):
                    cnt += 1
        return cnt

    mesh_objs = [o for o in outfit_col.objects if o.type == "MESH"]
    sym_pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    sym_report: dict[str, list[int]] = {}
    for lb, rb in sym_pairs:
        lc = count_bone_verts(mesh_objs, lb)
        rc = count_bone_verts(mesh_objs, rb)
        sym_report[lb.replace("Left", "")] = [lc, rc]
        assert lc > 0 and lc == rc, f"{out_stem}: asymmetric weights {lb}={lc} vs {rb}={rc}"

    finger_bones = [bn for bn in bone_names if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    finger_nonzero = sum(1 for bn in finger_bones if count_bone_verts([base_copy], bn) > 0)
    assert finger_nonzero == len(finger_bones) and finger_nonzero > 0, (
        f"{out_stem}: missing articulated finger weights ({finger_nonzero}/{len(finger_bones)})"
    )

    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
    total_verts = sum(len(o.data.vertices) for o in mesh_objs)
    total_polys = sum(len(o.data.polygons) for o in mesh_objs)
    total_tris = sum(len(p.vertices) - 2 for o in mesh_objs for p in o.data.polygons)
    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(mesh_objs),
        "vertices": total_verts,
        "polygons": total_polys,
        "triangles": total_tris,
        "maxRibRx": round(max_rib_rx_actual, 4),
        "leftArmX": round(abs(p_sh_l.x), 4),
        "vestIntrusions": vest_intrusions,
        "innerBackPoke": inner_back_poke,
        "fingerBonesPreserved": f"{finger_nonzero}/{len(finger_bones)}",
        "symmetry": sym_report,
    }


def main() -> None:
    results = [
        build_street_vest_body("woman", "street-vest"),
        build_street_vest_body("man", "street-vest-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-vest", "built": results}))


if __name__ == "__main__":
    main()
