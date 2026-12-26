"""Dedicated Phase 2 High-Craft Authoring Script: Serene Sky (slot: `coral-navy`, swap-09).

Translates BOTH Serene Sky reference targets faithfully into Blender 5.3 + crisp 2048x2048
HoYoverse-style soft-cloth cel atlases (using `tools/blender-anime/py/{anime_body,anime_cloth,
anime_garment_mesh}.py`):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/coral-navy.blend` + `coral-navy_atlas.png`
      * Open long dusty rose-pink knit duster cardigan with horizontal-ribbed front plackets,
        half-sleeves with ribbed cuffs, dark buttons, and double-walled blush interior
      * Warm ivory pleated inner blouse with pointed double-lobe dark-piped front collar,
        dark espresso throat ribbon bow, and sculpted 4-petal cream & bronze clover brooch
      * High-waisted dark espresso shorts with 2 stacked bronze hip buttons + 3D white pleated
        ruffle lace hem trim
      * Dark espresso thigh-high stockings with taupe cuff stripes + Mary Jane loafers
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/coral-navy-man.blend` + `coral-navy-man_atlas.png`
      * Open hip-length warm cocoa-brown knit cardigan with ribbed shawl lapels, vertical-ribbed
        bottom hem, 2 dark buttons (right placket) + 2 dark horizontal strap bars (left placket),
        double-walled cocoa interior, and 3/4 ribbed cardigan sleeves stepping continuously into
        pale-cream long inner-sweater sleeves down to snug ribbed wrist cuffs
      * Cream knit inner sweater with warm-taupe horizontal diamond-chain chest motif + 3D
        asymmetric dark charcoal mock-neck collar with twin amber diagonal stripes
      * Tailored dark espresso smart-casual trousers with twin bronze center-front waistband
        buttons + left-thigh compact leather strap pouch + smart-casual Derby ankle boots

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_coral_navy.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/coral-navy.blend
  npm run blender:inspect -- blender/anime-people/outfits/coral-navy-man.blend
  npm run blender:export-outfit -- --outfit coral-navy
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any, Callable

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
from anime_garment_mesh import sculpt_sleeve_folds
from anime_garment_mesh import build_welded_bottoms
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


PAL_W = {
    # Female dusty rose-pink knit cardigan (faithful to Serene Sky Manekina)
    "card_lit": hex_rgb("#E5B2BD"),
    "card_mid": hex_rgb("#D599A7"),
    "card_shd": hex_rgb("#B47485"),
    "card_rib": hex_rgb("#CC8D9C"),
    "card_ink": hex_rgb("#633C4B"),
    "card_in": hex_rgb("#BC7F8E"),
    # Warm ivory inner blouse + double dark-espresso piping
    "top_lit": hex_rgb("#F7F5F2"),
    "top_mid": hex_rgb("#EAE6E0"),
    "top_shd": hex_rgb("#CFC9C1"),
    "top_ink": hex_rgb("#483D3C"),
    "piping": hex_rgb("#352B2B"),
    # Dark espresso neck ribbon & clover brooch
    "neck_lit": hex_rgb("#4A3B39"),
    "neck_mid": hex_rgb("#332827"),
    "neck_shd": hex_rgb("#1E1717"),
    "brooch_cream": hex_rgb("#F4ECE5"),
    "brooch_bronze": hex_rgb("#B87654"),
    "brooch_dark": hex_rgb("#4D2E25"),
    # High-waisted dark charcoal-espresso shorts
    "bot_lit": hex_rgb("#463E40"),
    "bot_mid": hex_rgb("#2F2A2B"),
    "bot_shd": hex_rgb("#1E1A1B"),
    "bot_ink": hex_rgb("#120F10"),
    # Crisp white ruffle lace hem
    "lace_lit": hex_rgb("#F7F7FA"),
    "lace_mid": hex_rgb("#E7E9F0"),
    "lace_shd": hex_rgb("#C4CAD7"),
    "lace_ink": hex_rgb("#6C7282"),
    # Dark espresso thigh-high stockings + warm taupe stripe band
    "sock_lit": hex_rgb("#53413C"),
    "sock_mid": hex_rgb("#3C2F2B"),
    "sock_shd": hex_rgb("#261D1A"),
    "sock_band": hex_rgb("#7C655B"),
    # Mary Jane loafers
    "shoe_lit": hex_rgb("#4C3B37"),
    "shoe_mid": hex_rgb("#322624"),
    "shoe_shd": hex_rgb("#1D1615"),
    "shoe_sole": hex_rgb("#1B1515"),
    "shoe_welt": hex_rgb("#6B4B3B"),
    "btn_dark": hex_rgb("#2A2628"),
    "btn_hi": hex_rgb("#4A4448"),
    "btn_bronze": hex_rgb("#C7895A"),
    "btn_bronze_hi": hex_rgb("#E2A97A"),
}

PAL_M = {
    # Male warm cocoa-brown knit cardigan (faithful to Serene Sky Manekin)
    "card_lit": hex_rgb("#937162"),
    "card_mid": hex_rgb("#7B5B4D"),
    "card_shd": hex_rgb("#5B4136"),
    "card_rib": hex_rgb("#705144"),
    "card_ink": hex_rgb("#34231C"),
    "card_in": hex_rgb("#5E4438"),
    # Warm light cream-ivory inner knit sweater + warm-taupe diamond pattern
    "top_lit": hex_rgb("#F1EDE8"),
    "top_mid": hex_rgb("#E2DCD6"),
    "top_shd": hex_rgb("#C4BCB4"),
    "top_ink": hex_rgb("#5C534E"),
    "diamond": hex_rgb("#9E8E85"),
    "diamond_shd": hex_rgb("#82736B"),
    # Dark charcoal asymmetric mock-neck + warm amber stripes
    "neck_lit": hex_rgb("#3A3535"),
    "neck_mid": hex_rgb("#252122"),
    "neck_shd": hex_rgb("#151213"),
    "amber": hex_rgb("#C97D42"),
    "amber_hi": hex_rgb("#DF995C"),
    # Tailored dark espresso-charcoal trousers
    "bot_lit": hex_rgb("#413B3C"),
    "bot_mid": hex_rgb("#2B2627"),
    "bot_shd": hex_rgb("#1B1718"),
    "bot_ink": hex_rgb("#100E0F"),
    # Compact thigh strap pouch
    "pouch_lit": hex_rgb("#4A3A35"),
    "pouch_mid": hex_rgb("#312623"),
    "pouch_shd": hex_rgb("#1D1614"),
    # Socks & smart-casual Derby ankle boots
    "sock_mid": hex_rgb("#2C2524"),
    "sock_shd": hex_rgb("#1B1615"),
    "shoe_lit": hex_rgb("#513E38"),
    "shoe_mid": hex_rgb("#362824"),
    "shoe_shd": hex_rgb("#201715"),
    "shoe_sole": hex_rgb("#191413"),
    "shoe_welt": hex_rgb("#7A5745"),
    "btn_dark": hex_rgb("#242022"),
    "btn_hi": hex_rgb("#423B3E"),
    "btn_bronze": hex_rgb("#CC8B52"),
    "btn_bronze_hi": hex_rgb("#E8AC74"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives layered sleeves (430x983 px) & bottoms (594x840 px) ~1:1 texels!
ZONE_CARDIGAN = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_LACE_POUCH = ((0.00, 0.12), (0.00, 0.16))
ZONE_SOCK = ((0.12, 0.22), (0.00, 0.16))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.16))
ZONE_CARDIGAN_IN = ((0.42, 0.50), (0.54, 0.64))
ZONE_INNER_TOP = ((0.50, 0.70), (0.54, 0.64))
ZONE_NECK_TRIM = ((0.70, 0.78), (0.54, 0.64))
ZONE_HARDWARE = ((0.78, 0.90), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.90, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.41))

# Sub-zones inside ZONE_HARDWARE for crisp button / brooch / strap color separation
SUB_BTN_DARK = ((0.78, 0.84), (0.54, 0.59))
SUB_BTN_BRONZE = ((0.84, 0.90), (0.54, 0.59))
SUB_BROOCH = ((0.78, 0.90), (0.59, 0.64))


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


def _sd_diamond(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    return np.abs(px - cx) / max(1e-6, rx) + np.abs(py - cy) / max(1e-6, ry) - 1.0


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder (Serene Sky Woman & Man)
# -----------------------------------------------------------------------------

def build_serene_sky_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Serene Sky soft-cloth cel atlas."""
    half = size // 2
    pal = PAL_M if is_male else PAL_W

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
    # ZONE A: Open Cardigan Outer Shell
    # u=0.00 Left-front placket -> u=0.25 Left side -> u=0.50 Back center ->
    # u=0.75 Right side -> u=1.00 Right-front placket; v=0.00 hem -> v=1.00 collar
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CARDIGAN)
    sub[..., :3] = pal["card_mid"]
    sub[..., 3] = 1.0

    # Broad soft knit form shading: shoulder/upper-chest & upper-back warm lift + side crease depth
    upper_lit = smoothstep(0.32, 0.88, v) * (
        0.75 * (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.50)))
        + 0.85 * (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u)))
    )
    blend_rgb(sub, np.clip(upper_lit, 0.0, 1.0) * 0.52, pal["card_lit"])
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.095, side_dist)) * smoothstep(0.12, 0.28, v) * 0.45, pal["card_shd"])

    # Horizontal-ribbed front placket / shawl lapel bands along BOTH front edges (u < 0.105 and u > 0.895)
    # Male shawl lapel widens smoothly toward the collar and tapers cleanly down toward waist!
    du_front = np.minimum(u, 1.0 - u)
    if is_male:
        pw_eff = 0.056 + 0.062 * smoothstep(0.32, 0.96, v)
    else:
        pw_eff = 0.088 + 0.008 * smoothstep(0.65, 0.96, v)
    in_placket = 1.0 - smoothstep(pw_eff - 0.005, pw_eff + 0.005, du_front)
    # Exclude bottom hem band from horizontal placket ribbing
    hem_h = 0.095 if not is_male else 0.125
    above_hem = smoothstep(hem_h - 0.004, hem_h + 0.004, v)
    in_placket_body = in_placket * above_hem
    blend_rgb(sub, in_placket_body, pal["card_rib"])

    # Delicate luxury knit horizontal stitch ridges across front placket / shawl collar (subtle & clean!)
    p_freq = 20.0 if not is_male else 16.0
    p_wave = np.cos(v * p_freq * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.25, 0.90, p_wave) * in_placket_body * 0.22, pal["card_lit"])
    blend_rgb(sub, smoothstep(-0.25, -0.85, p_wave) * in_placket_body * 0.28, pal["card_shd"])
    blend_rgb(sub, smoothstep(-0.90, -0.99, p_wave) * in_placket_body * 0.28, pal["card_ink"])

    # Crisp inner placket seam line + subtle bevel shadow
    d_pl_seam = np.abs(du_front - pw_eff)
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0055, d_pl_seam)) * above_hem * 0.72, pal["card_ink"])
    # Outer front edge dark ink crisp trim
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.007, du_front)) * 0.65, pal["card_ink"])

    # Back shoulder yoke / collar band near v > 0.90
    in_neck_band = smoothstep(0.905, 0.915, v) * (1.0 - in_placket)
    blend_rgb(sub, in_neck_band * 0.75, pal["card_rib"])
    nb_wave = np.cos(u * 38.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.55, -0.96, nb_wave) * in_neck_band * 0.45, pal["card_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - 0.910))) * (1.0 - in_placket) * 0.75, pal["card_ink"])

    # Soft HoYoverse cel drape folds across cardigan body (sides, waist curve, back shoulder blades)
    shd_tint = (0.72, 0.65, 0.70) if not is_male else (0.64, 0.60, 0.62)
    hi_tint = (1.12, 1.11, 1.13) if not is_male else (1.16, 1.14, 1.14)
    # Armpit-to-front-panel soft diagonal tension folds
    paint_cel_fold(sub, u, v, (0.23, 0.70), (0.18, 0.58), (0.12, 0.44),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.77, 0.70), (0.82, 0.58), (0.88, 0.44),
                   shadow_width=0.025, highlight_width=0.018, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.32, ink_strength=0.62,
                   ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    # Back shoulder-blade drape & waist sway folds
    paint_cel_fold(sub, u, v, (0.31, 0.72), (0.37, 0.60), (0.43, 0.47),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    paint_cel_fold(sub, u, v, (0.69, 0.72), (0.63, 0.60), (0.57, 0.47),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    # Lower drape creases flowing toward bottom hem
    if not is_male:
        # Soft gentle vertical knit drape folds along long duster back/sides (subtle & airy!)
        for fu, sgn in ((0.20, 1.0), (0.40, -1.0), (0.60, 1.0), (0.80, -1.0)):
            paint_cel_fold(sub, u, v, (fu, 0.40), (fu + sgn * 0.008, 0.25), (fu + sgn * 0.014, 0.11),
                           shadow_width=0.020, highlight_width=0.015, ink_width=0.0014,
                           shadow_side=sgn, shadow_strength=0.28, highlight_strength=0.20, ink_strength=0.26,
                           ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
    else:
        # Clean tailored soft lumbar drape creases above male ribbed hem (zero dotted spots!)
        paint_cel_fold(sub, u, v, (0.34, 0.28), (0.42, 0.22), (0.49, 0.25),
                       shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                       shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
                       ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)
        paint_cel_fold(sub, u, v, (0.66, 0.28), (0.58, 0.22), (0.51, 0.25),
                       shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                       shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.40,
                       ink_rgb=pal["card_ink"], shadow_tint=shd_tint, highlight_tint=hi_tint)

    # Bottom Hem Band (v in [0.00, hem_h])
    in_hem = 1.0 - smoothstep(hem_h - 0.004, hem_h + 0.004, v)
    blend_rgb(sub, in_hem, pal["card_rib"])
    if is_male:
        # Crisp vertical knit ribbing on male cardigan hem (exact Serene Sky Manekin!)
        h_wave = np.cos(u * 28.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, h_wave) * in_hem * 0.30, pal["card_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, h_wave) * in_hem * 0.46, pal["card_shd"])
        blend_rgb(sub, smoothstep(-0.86, -0.985, h_wave) * in_hem * 0.72, pal["card_ink"])
    else:
        # Clean wide horizontal hem band on female duster cardigan (exact Serene Sky Manekina!)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.060, v)) * in_hem * 0.22, pal["card_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.006, np.abs(v - hem_h * 0.50))) * in_hem * 0.35, pal["card_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - hem_h))) * 0.82, pal["card_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, v)) * 0.86, pal["card_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=170.0, weave_freq_v=140.0, fleece_mottle=0.015, seed=13)

    # =========================================================================
    # ZONE B: Single-Color Cardigan Interior (ZERO stripes, ZERO Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_CARDIGAN_IN)
    sub[..., :3] = pal["card_in"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE C: Inner Top (Female Ivory Pleated Blouse w/ Double-Piped Collar OR
    #         Male Cream Knit Sweater w/ Warm-Taupe Horizontal Diamond Chain)
    # u = 0.50 FRONT CENTER, u = 0/1 BACK
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TOP)
    sub[..., :3] = pal["top_mid"]
    sub[..., 3] = 1.0

    # Broad soft center-chest highlight + side shadow under cardigan lapels
    c_hi = smoothstep(0.18, 0.85, v) * (1.0 - smoothstep(0.06, 0.24, np.abs(u - 0.50)))
    blend_rgb(sub, c_hi * 0.55, pal["top_lit"])
    lapel_ao = smoothstep(0.10, 0.24, np.abs(u - 0.50))
    blend_rgb(sub, lapel_ao * 0.58, pal["top_shd"])

    if not is_male:
        # FEMALE IVORY BLOUSE: vertical center pleats + iconic double-lobe pointed bib collar!
        # 1. Soft vertical blouse pleats below collar (v in [0.04, 0.72])
        for pu, sgn in ((0.445, -1.0), (0.478, -1.0), (0.522, 1.0), (0.555, 1.0)):
            paint_cel_fold(sub, u, v, (pu, 0.72), (pu + sgn * 0.004, 0.38), (pu + sgn * 0.006, 0.06),
                           shadow_width=0.014, highlight_width=0.011, ink_width=0.0022,
                           shadow_side=sgn, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.45,
                           ink_rgb=pal["top_ink"], shadow_tint=(0.82, 0.80, 0.82), highlight_tint=(1.06, 1.06, 1.07))
        # Center vertical blouse placket line
        paint_seam_line(sub, u, v, (0.50, 0.88), (0.50, 0.45), (0.50, 0.04),
                        width=0.0026, ink_rgb=pal["top_ink"], ink_strength=0.55)

        # 2. Iconic Double-Lobe Pointed Sailor/Peter-Pan Collar Panels with Double Dark-Espresso Piping!
        # Wide graceful rounded-pointed lobes sweeping generously across the open blouse chest!
        for sgn in (-1.0, 1.0):
            lobe_pts = [
                (0.500 + sgn * 0.005, 0.94),
                (0.500 + sgn * 0.026, 0.72),
                (0.500 + sgn * 0.056, 0.50),
                (0.500 + sgn * 0.098, 0.36),
                (0.500 + sgn * 0.145, 0.44),
                (0.500 + sgn * 0.172, 0.66),
                (0.500 + sgn * 0.165, 0.94),
            ]
            d_lobe = _sd_polygon(u, v, lobe_pts) - 0.014
            # Soft drop shadow cast underneath the collar lobe onto the pleated blouse
            d_shd = _sd_polygon(u, v + 0.022, lobe_pts) - 0.014
            blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.028, d_shd)) * 0.48, pal["top_shd"])
            # Crisp bright ivory collar lobe fill
            in_lobe = 1.0 - smoothstep(-0.003, 0.004, d_lobe)
            blend_rgb(sub, in_lobe, pal["top_lit"])
            # Subtle inner shade along lobe center
            blend_rgb(sub, smoothstep(-0.045, -0.012, d_lobe) * in_lobe * 0.16, pal["top_mid"])
            # DOUBLE DARK-ESPRESSO PIPING LINES around lobe edge!
            pipe_outer = 1.0 - smoothstep(0.0022, 0.0052, np.abs(d_lobe + 0.001))
            pipe_inner = 1.0 - smoothstep(0.0018, 0.0045, np.abs(d_lobe + 0.014))
            blend_rgb(sub, np.maximum(pipe_outer, pipe_inner * 0.85) * 0.92, pal["piping"])
    else:
        # MALE CREAM KNIT SWEATER: Warm-taupe diamond-chain chest motif redacted to clean base cream knit!
        # Soft knit drape folds across lower stomach & waist tuck
        paint_cel_fold(sub, u, v, (0.41, 0.42), (0.48, 0.32), (0.56, 0.25),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0022,
                       shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.45,
                       ink_rgb=pal["top_ink"], shadow_tint=(0.82, 0.80, 0.80), highlight_tint=(1.06, 1.06, 1.06))
        paint_cel_fold(sub, u, v, (0.58, 0.20), (0.50, 0.15), (0.42, 0.11),
                       shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                       shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.22, ink_strength=0.45,
                       ink_rgb=pal["top_ink"], shadow_tint=(0.82, 0.80, 0.80), highlight_tint=(1.06, 1.06, 1.06))
        # Subtle shadow near waist tuck into dark trousers
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.12, v)) * 0.42, pal["top_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.012, seed=29)

    # =========================================================================
    # ZONE D: Neck Trim (Female Dark Espresso Ribbon OR Male Asymmetric Mock-Neck + Amber Stripes)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_TRIM)
    sub[..., :3] = pal["neck_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.45, 0.90, v) * 0.45, pal["neck_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.30, v)) * 0.55, pal["neck_shd"])
    if is_male:
        # Crisp twin warm-amber diagonal accent stripes on the right-chest asymmetric mock-neck flap!
        # On MockNeck UV: u=0.50 is front center, u=0.34..0.47 is wearer's right chest (viewer's left!)
        for v_off in (0.20, 0.30):
            d_st = _sd_segment(u, v, 0.33, v_off + 0.16, 0.46, v_off)
            blend_rgb(sub, 1.0 - smoothstep(0.014, 0.024, d_st), pal["amber"])
            blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, d_st)) * 0.45, pal["amber_hi"])
        # Diagonal overlap fold seam line
        paint_seam_line(sub, u, v, (0.34, 0.16), (0.50, 0.54), (0.64, 0.84),
                        width=0.008, ink_rgb=pal["neck_shd"], ink_strength=0.80)
    else:
        # Subtle silk sheen + crisp edge shadow along espresso neck ribbon
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.minimum(u, 1.0 - u))) * 0.65, pal["neck_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=55.0, weave_freq_v=45.0, fleece_mottle=0.010, seed=37)

    # =========================================================================
    # ZONE E: Hardware Sub-Zones (Dark Buttons, Bronze Waist Buttons, 4-Petal Clover Brooch)
    # =========================================================================
    sub, u, v = zone_slice(SUB_BTN_DARK)
    sub[..., :3] = pal["btn_dark"]
    sub[..., 3] = 1.0
    r_b = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, r_b)) * 0.55, pal["btn_hi"])
    blend_rgb(sub, smoothstep(0.36, 0.48, r_b) * 0.65, pal["bot_ink"])

    sub, u, v = zone_slice(SUB_BTN_BRONZE)
    sub[..., :3] = pal["btn_bronze"]
    sub[..., 3] = 1.0
    r_b = np.sqrt((u - 0.46) ** 2 + (v - 0.56) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.30, r_b)) * 0.72, pal["btn_bronze_hi"])
    blend_rgb(sub, smoothstep(0.38, 0.50, np.sqrt((u - 0.5) ** 2 + (v - 0.5) ** 2)) * 0.55, pal["card_ink"])

    sub, u, v = zone_slice(SUB_BROOCH)
    if not is_male:
        # 4-Petal Cream & Warm-Bronze Clover Flower Brooch (exact Serene Sky Manekina centerpiece!)
        sub[..., :3] = pal["brooch_dark"]
        sub[..., 3] = 1.0
        # 4 overlapping circular cream petals + warm bronze rim + dark gold center dot
        d_pet = np.full_like(u, 10.0)
        for px_c, py_c in ((0.50, 0.68), (0.50, 0.32), (0.32, 0.50), (0.68, 0.50)):
            d_pet = np.minimum(d_pet, np.sqrt((u - px_c) ** 2 + (v - py_c) ** 2) - 0.19)
        blend_rgb(sub, 1.0 - smoothstep(0.02, 0.06, d_pet), pal["brooch_bronze"])
        blend_rgb(sub, 1.0 - smoothstep(-0.02, 0.015, d_pet), pal["brooch_cream"])
        # Inner petal crease ticks
        r_ctr = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.075, 0.105, r_ctr), pal["brooch_bronze"])
        blend_rgb(sub, 1.0 - smoothstep(0.035, 0.060, r_ctr), pal["brooch_cream"])
    else:
        sub[..., :3] = pal["amber"]
        sub[..., 3] = 1.0
        blend_rgb(sub, smoothstep(0.30, 0.80, v) * 0.45, pal["amber_hi"])

    # =========================================================================
    # ZONE F: Bare Anime Neck & Leg Skin (median bright alpha=1.0 cheek sample!)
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
    # ZONE G: Sleeves (u=0.50 OUTER ARM; v=0.00 cuff -> v=1.00 shoulder cap)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    if not is_male:
        # FEMALE HALF-SLEEVE: Rose-pink knit + soft diagonal folds + crisp ribbed elbow cuff!
        sub[..., :3] = pal["card_mid"]
        sub[..., 3] = 1.0
        outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.82, v)
        blend_rgb(sub, outer_hi * 0.48, pal["card_lit"])
        inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
        blend_rgb(sub, inner_arm * 0.50, pal["card_shd"])

        # Soft upper-arm cel folds
        paint_cel_fold(sub, u, v, (0.14, 0.54), (0.28, 0.46), (0.44, 0.38),
                       shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=pal["card_ink"], shadow_tint=(0.74, 0.67, 0.72), highlight_tint=(1.10, 1.10, 1.12))
        paint_cel_fold(sub, u, v, (0.86, 0.54), (0.72, 0.46), (0.56, 0.38),
                       shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=pal["card_ink"], shadow_tint=(0.74, 0.67, 0.72), highlight_tint=(1.10, 1.10, 1.12))

        # Ribbed Half-Sleeve Cuff (v in [0.00, 0.22])
        in_cuff = 1.0 - smoothstep(0.214, 0.224, v)
        blend_rgb(sub, in_cuff, pal["card_rib"])
        c_wave = np.cos(u * 22.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, c_wave) * in_cuff * 0.28, pal["card_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, c_wave) * in_cuff * 0.42, pal["card_shd"])
        blend_rgb(sub, smoothstep(-0.86, -0.985, c_wave) * in_cuff * 0.62, pal["card_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.220))) * 0.85, pal["card_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.85, pal["card_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=41)
    else:
        # MALE LAYERED 3/4 CARDIGAN SLEEVE (v >= 0.34) + EMERGING CREAM INNER SLEEVE (v < 0.34)!
        sub[..., :3] = pal["top_mid"]
        sub[..., 3] = 1.0
        # 1. Cream inner sweater lower-forearm sleeve (v in [0.00, 0.34])
        in_cream = 1.0 - smoothstep(0.335, 0.345, v)
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * in_cream * 0.45, pal["top_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))) * in_cream * 0.48, pal["top_shd"])
        # Soft cast shadow from overhanging brown cardigan cuff onto top of cream inner sleeve
        blend_rgb(sub, smoothstep(0.26, 0.34, v) * in_cream * 0.65, pal["top_shd"])
        # Subtle wrist gathering creases above snug cream wrist cuff (v in [0.08, 0.26])
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.082, v_top=0.25, num_pleats=7, phase_offset=0.2,
            shadow_strength=0.38, highlight_strength=0.22, ink_rgb=pal["top_ink"],
            shadow_tint=(0.80, 0.78, 0.78), highlight_tint=(1.07, 1.07, 1.08), ink_strength=0.45,
        )
        # Snug cream ribbed wrist cuff (v in [0.00, 0.082])
        in_wc = 1.0 - smoothstep(0.078, 0.086, v)
        wc_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.88, wc_wave) * in_wc * 0.38, pal["top_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.082))) * 0.72, pal["top_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.78, pal["top_ink"])

        # 2. Cocoa-brown 3/4 cardigan sleeve (v in [0.34, 1.00])
        in_card_slv = smoothstep(0.335, 0.345, v)
        blend_rgb(sub, in_card_slv, pal["card_mid"])
        outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.46, 0.88, v) * in_card_slv
        blend_rgb(sub, outer_hi * 0.50, pal["card_lit"])
        inner_arm = (1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))) * in_card_slv
        blend_rgb(sub, inner_arm * 0.52, pal["card_shd"])

        # Elbow V-folds on brown cardigan sleeve (v ~ 0.58..0.72)
        paint_cel_fold(sub, u, v, (0.10, 0.68), (0.24, 0.63), (0.40, 0.57),
                       shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                       ink_rgb=pal["card_ink"], shadow_tint=(0.66, 0.62, 0.64), highlight_tint=(1.14, 1.13, 1.14))
        paint_cel_fold(sub, u, v, (0.90, 0.68), (0.76, 0.63), (0.60, 0.57),
                       shadow_width=0.036, highlight_width=0.025, ink_width=0.0032,
                       shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.34, ink_strength=0.62,
                       ink_rgb=pal["card_ink"], shadow_tint=(0.66, 0.62, 0.64), highlight_tint=(1.14, 1.13, 1.14))

        # Chunky Ribbed Brown 3/4 Cuff (v in [0.34, 0.48]) — exact Serene Sky Manekin cuff!
        in_mid_cuff = smoothstep(0.335, 0.345, v) * (1.0 - smoothstep(0.475, 0.485, v))
        blend_rgb(sub, in_mid_cuff, pal["card_rib"])
        mc_wave = np.cos(u * 18.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, mc_wave) * in_mid_cuff * 0.32, pal["card_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, mc_wave) * in_mid_cuff * 0.50, pal["card_shd"])
        blend_rgb(sub, smoothstep(-0.85, -0.985, mc_wave) * in_mid_cuff * 0.78, pal["card_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.480))) * 0.88, pal["card_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.340))) * 0.92, pal["card_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=43)

    # =========================================================================
    # ZONE H1: Pelvis & Structured High Waistband (u=0.50 FRONT CENTER)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = pal["bot_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.38)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.62)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, pal["bot_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.14), np.abs(u - 0.86)))
    blend_rgb(sub, back_hi * 0.32, pal["bot_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.42, pal["bot_shd"])

    # Structured High Waistband Seam (v ~ 0.66) + subtle waistband bevel!
    in_wb = smoothstep(0.66, 0.68, v)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.024, np.abs(v - 0.67))) * 0.88, pal["bot_ink"])
    blend_rgb(sub, smoothstep(0.68, 0.78, v) * (1.0 - smoothstep(0.86, 0.96, v)) * in_wb * 0.24, pal["bot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, 1.0 - v)) * 0.80, pal["bot_ink"])

    # Center fly seam & soft crotch Y-folds below waistband
    paint_seam_line(sub, u, v, (0.50, 0.66), (0.50, 0.38), (0.50, 0.10),
                    width=0.0030, ink_rgb=pal["bot_ink"], ink_strength=0.78)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.36), (0.35, 0.54),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=pal["bot_ink"], shadow_tint=(0.64, 0.64, 0.68), highlight_tint=(1.18, 1.18, 1.20))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.36), (0.65, 0.54),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
                   ink_rgb=pal["bot_ink"], shadow_tint=(0.64, 0.64, 0.68), highlight_tint=(1.18, 1.18, 1.20))
    # Tailored front darts descending from waistband
    for pu, sgn in ((0.41, -1.0), (0.59, 1.0)):
        paint_seam_line(sub, u, v, (pu, 0.65), (pu + sgn * 0.008, 0.44), (pu + sgn * 0.014, 0.24),
                        width=0.0026, ink_rgb=pal["bot_ink"], ink_strength=0.65)
    # Back center seam + under-seat soft folds
    paint_seam_line(sub, u, v, (0.005, 0.66), (0.005, 0.36), (0.005, 0.08),
                    width=0.0030, ink_rgb=pal["bot_ink"], ink_strength=0.72)
    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=160.0, weave_freq_v=75.0, fleece_mottle=0.018, seed=55)

    # =========================================================================
    # ZONE H2: Legs (Female Tailored A-Line Shorts vs. Male Tailored Smart-Casual Trousers)
    # u=0.50 OUTER LEG, u=0.75 FRONT, u=0.25 BACK, u=0/1 INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = pal["bot_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, pal["bot_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.75))) * smoothstep(0.08, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.25))) * smoothstep(0.12, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), pal["bot_lit"])

    # Clean tailored outseam & inseam stitch lines
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.minimum(u, 1.0 - u))) * 0.72, pal["bot_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(u - 0.50))) * 0.58, pal["bot_ink"])

    if not is_male:
        # Soft A-line shorts vertical pleats & gentle thigh drape
        paint_cel_fold(sub, u, v, (0.85, 0.86), (0.80, 0.50), (0.76, 0.12),
                       shadow_width=0.045, highlight_width=0.032, ink_width=0.0032,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.36, ink_strength=0.52,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.64, 0.64, 0.68), highlight_tint=(1.18, 1.18, 1.20))
        paint_cel_fold(sub, u, v, (0.68, 0.80), (0.65, 0.46), (0.62, 0.10),
                       shadow_width=0.036, highlight_width=0.026, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.46,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.66, 0.66, 0.70), highlight_tint=(1.16, 1.16, 1.18))
        paint_cel_fold(sub, u, v, (0.16, 0.82), (0.23, 0.48), (0.28, 0.14),
                       shadow_width=0.042, highlight_width=0.030, ink_width=0.0030,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.32, ink_strength=0.50,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.66, 0.66, 0.70), highlight_tint=(1.16, 1.16, 1.18))
        # Crisp hem stitch
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, v)) * 0.88, pal["bot_ink"])
    else:
        # Tailored smart-casual trousers: crisp front trouser crease + subtle knee & ankle break folds!
        # Subtle vertical tailored front trouser press ridge (u = 0.75)
        paint_seam_line(sub, u, v, (0.75, 0.90), (0.75, 0.50), (0.75, 0.10),
                        width=0.0020, ink_rgb=pal["bot_lit"], ink_strength=0.24)
        # Upper thigh diagonal drape
        paint_cel_fold(sub, u, v, (0.94, 0.86), (0.83, 0.79), (0.70, 0.73),
                       shadow_width=0.038, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.48,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.66, 0.66, 0.70), highlight_tint=(1.16, 1.16, 1.18))
        # Knee front & back soft creases
        paint_cel_fold(sub, u, v, (0.92, 0.52), (0.79, 0.49), (0.65, 0.47),
                       shadow_width=0.034, highlight_width=0.026, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.68, 0.68, 0.72), highlight_tint=(1.16, 1.16, 1.18))
        paint_cel_fold(sub, u, v, (0.08, 0.50), (0.25, 0.47), (0.44, 0.49),
                       shadow_width=0.038, highlight_width=0.026, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.66, 0.66, 0.70), highlight_tint=(1.16, 1.16, 1.18))
        # Neat tailored ankle break fold right above boot collar
        paint_cel_fold(sub, u, v, (0.14, 0.14), (0.50, 0.11), (0.88, 0.14),
                       shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.52,
                       ink_rgb=pal["bot_ink"], shadow_tint=(0.68, 0.68, 0.72), highlight_tint=(1.16, 1.16, 1.18))
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, v)) * 0.88, pal["bot_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=150.0, weave_freq_v=180.0, fleece_mottle=0.018, seed=67)

    # =========================================================================
    # ZONE I: Female White Pleated Ruffle Lace Trim OR Male Left-Thigh Strap Pouch
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LACE_POUCH)
    if not is_male:
        sub[..., :3] = pal["lace_mid"]
        sub[..., 3] = 1.0
        # Crisp repeating pleated lace ruffles
        pleat = np.cos(u * 16.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, pleat) * 0.70, pal["lace_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.82, pleat) * 0.68, pal["lace_shd"])
        blend_rgb(sub, smoothstep(-0.86, -0.985, pleat) * 0.75, pal["lace_ink"])
        # Soft cast shadow from shorts hem above
        blend_rgb(sub, smoothstep(0.70, 0.98, v) * 0.55, pal["lace_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, v)) * 0.65, pal["lace_ink"])
    else:
        sub[..., :3] = pal["pouch_mid"]
        sub[..., 3] = 1.0
        blend_rgb(sub, smoothstep(0.30, 0.85, v) * (1.0 - smoothstep(0.15, 0.45, np.abs(u - 0.50))) * 0.55, pal["pouch_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.16, np.minimum(u, 1.0 - u))) * 0.65, pal["pouch_shd"])
        # Twin warm amber-bronze horizontal accent straps across the thigh pouch (exact ref detail!)
        for v_s in (0.34, 0.56):
            band = 1.0 - smoothstep(0.045, 0.065, np.abs(v - v_s))
            blend_rgb(sub, band, pal["amber"])
            blend_rgb(sub, (1.0 - smoothstep(0.012, 0.025, np.abs(v - v_s))) * 0.45, pal["amber_hi"])
        # Top flap seam
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - 0.76))) * 0.85, pal["pouch_shd"])

    # =========================================================================
    # ZONE J: Socks / Thigh-High Stockings
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    if not is_male:
        sub[..., :3] = pal["sock_mid"]
        sub[..., 3] = 1.0
        # Soft cylindrical stocking sheen down front/outer leg
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * 0.48, pal["sock_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.22, np.minimum(u, 1.0 - u))) * 0.55, pal["sock_shd"])
        # Iconic warm-taupe/cocoa top horizontal stripe band near thigh-high cuff (visible in ref!)
        blend_rgb(sub, 1.0 - smoothstep(0.026, 0.040, np.abs(v - 0.89)), pal["sock_band"])
        blend_rgb(sub, 1.0 - smoothstep(0.018, 0.030, np.abs(v - 0.81)), pal["sock_band"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.025, 1.0 - v)) * 0.85, pal["sock_shd"])
    else:
        sub[..., :3] = pal["sock_mid"]
        sub[..., 3] = 1.0
        s_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.35, pal["sock_shd"])

    # =========================================================================
    # ZONE K: Footwear (Female Mary Jane Loafers vs. Male Smart-Casual Derby Boots)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = pal["shoe_mid"]
    sub[..., 3] = 1.0
    # Glossy leather highlight across vamp/toe box
    vamp_hi = (1.0 - smoothstep(0.06, 0.26, np.abs(u - 0.50))) * smoothstep(0.28, 0.62, v) * (1.0 - smoothstep(0.64, 0.82, v))
    blend_rgb(sub, vamp_hi * 0.60, pal["shoe_lit"])
    # Sole & warm cocoa stitched welt
    blend_rgb(sub, 1.0 - smoothstep(0.22, 0.25, v), pal["shoe_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - 0.25))) * 0.90, pal["shoe_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.28))) * 0.80, pal["shoe_shd"])

    if not is_male:
        # Mary Jane instep strap + warm bronze buckle + clean dark sock collar peek
        strap = (1.0 - smoothstep(0.028, 0.042, np.abs(v - 0.72))) * (1.0 - smoothstep(0.18, 0.24, np.abs(u - 0.50)))
        blend_rgb(sub, strap, pal["shoe_shd"])
        # Warm bronze buckle on outer side of Mary Jane strap
        d_bk = np.sqrt(((u - 0.35) / 0.028) ** 2 + ((v - 0.72) / 0.042) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.05, d_bk), pal["btn_bronze"])
        d_bk2 = np.sqrt(((u - 0.65) / 0.028) ** 2 + ((v - 0.72) / 0.042) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.05, d_bk2), pal["btn_bronze"])
        # Open instep peek showing dark espresso stocking cleanly inside loafer
        instep = (1.0 - smoothstep(0.10, 0.13, np.abs(u - 0.50))) * smoothstep(0.56, 0.60, v) * (1.0 - smoothstep(0.68, 0.71, v))
        blend_rgb(sub, instep, pal["sock_mid"])
        collar = smoothstep(0.84, 0.88, v)
        blend_rgb(sub, collar, pal["shoe_shd"])
    else:
        # Smart-casual Derby ankle boot: stitched toe cap + tongue laces + padded dark collar
        toe_seam = (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.44))) * (1.0 - smoothstep(0.16, 0.22, np.abs(u - 0.50)))
        blend_rgb(sub, toe_seam * 0.75, pal["shoe_shd"])
        tongue = (1.0 - smoothstep(0.08, 0.11, np.abs(u - 0.50))) * smoothstep(0.50, 0.54, v)
        blend_rgb(sub, tongue * 0.65, pal["shoe_shd"])
        for lv in (0.58, 0.66, 0.74, 0.82):
            dl = _sd_segment(u, v, 0.42, lv, 0.58, lv)
            blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, dl)) * tongue, pal["shoe_welt"])
        blend_rgb(sub, smoothstep(0.88, 0.92, v) * (1.0 - tongue), pal["shoe_shd"])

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
# Clean 3D Geometry, Welded Open Cardigan Manifold, & Weighting Helpers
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


def assign_weights(obj: bpy.types.Object, bone_names: list[str], weight_fn: Callable[[Vector], dict[str, float]]) -> None:
    vgs: dict[str, bpy.types.VertexGroup] = {}
    for bn in bone_names:
        vgs[bn] = obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)
    for v in obj.data.vertices:
        wdict = weight_fn(v.co)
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
    weight_fn: Callable[[Vector], dict[str, float]],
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
    weight_fn: Callable[[Vector], dict[str, float]],
    nu: int = 10,
    flatten_y: float = 1.0,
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
            a = 2.0 * math.pi * iu / nu
            ring.append(pt + u_ax * (math.cos(a) * rad) + v_ax * (math.sin(a) * rad * flatten_y))
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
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
    weight_fn: Callable[[Vector], dict[str, float]],
    nu: int = 14,
    taper_val: float = 0.35,
) -> bpy.types.Object:
    """Build a crisp rounded 3D button/brooch disc sitting flush on a cloth surface."""
    n = normal.normalized() if normal.length_squared > 1e-10 else Vector((0.0, -1.0, 0.0))
    ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(n).normalized()
    v_ax = n.cross(u_ax).normalized()

    # Build disc with planar top UV mapping so radial highlights / clover petals map cleanly!
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    ring_spec = [
        (-thickness * 0.25, radius * 0.85),
        (thickness * 0.25, radius * 1.00),
        (thickness * 0.78, radius * 0.96),
        (thickness * 1.00, radius * 0.65),
    ]
    rings = []
    for h_off, rad in ring_spec:
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            p = center + n * h_off + (u_ax * math.cos(a) + v_ax * math.sin(a)) * rad
            ring.append(bm.verts.new(p))
        rings.append(ring)

    v_top = bm.verts.new(center + n * (thickness * 1.06))
    v_bot = bm.verts.new(center - n * (thickness * 0.30))

    def disc_uv(p: Vector) -> tuple[float, float]:
        rel = p - center
        lu = 0.5 + 0.45 * (rel.dot(u_ax) / max(1e-5, radius))
        lv = 0.5 + 0.45 * (rel.dot(v_ax) / max(1e-5, radius))
        return zone_uv(lu, lv, zone)

    for iv in range(len(rings) - 1):
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((rings[iv][iu], rings[iv][niu], rings[iv + 1][niu], rings[iv + 1][iu]))
            for loop in f.loops:
                loop[uv_layer].uv = disc_uv(loop.vert.co)
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    for iu in range(nu):
        niu = (iu + 1) % nu
        f_t = bm.faces.new((rings[-1][iu], rings[-1][niu], v_top))
        for loop in f_t.loops:
            loop[uv_layer].uv = disc_uv(loop.vert.co)
            loop[taper_layer].uv = (1.0, 1.0 - taper_val)
        f_b = bm.faces.new((rings[0][niu], rings[0][iu], v_bot))
        for loop in f_b.loops:
            loop[uv_layer].uv = zone_uv(0.5, 0.05, zone)
            loop[taper_layer].uv = (1.0, 0.0)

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


def _order_armhole_loop_open(
    iv_lo: int,
    iv_hi: int,
    iu_lo: int,
    iu_hi: int,
) -> list[tuple[int, int]]:
    """Ordered `(iv, iu)` perimeter around rectangular armhole `[iv_lo, iv_hi) x [iu_lo, iu_hi)`."""
    pts: list[tuple[int, int]] = []
    for iu in range(iu_lo, iu_hi):
        pts.append((iv_lo, iu))
    for iv in range(iv_lo, iv_hi):
        pts.append((iv, iu_hi))
    for iu in range(iu_hi, iu_lo, -1):
        pts.append((iv_hi, iu))
    for iv in range(iv_hi, iv_lo, -1):
        pts.append((iv, iu_lo))
    return pts


def build_welded_open_cardigan_with_sleeves(
    name: str,
    outer_rings: list[list[Vector]],
    inner_rings: list[list[Vector]],
    torso_vs: list[float],
    outer_zone: tuple[tuple[float, float], tuple[float, float]],
    inner_zone: tuple[tuple[float, float], tuple[float, float]],
    sleeve_zone: tuple[tuple[float, float], tuple[float, float]],
    armhole_iv_range: tuple[int, int],
    armhole_left_iu_center: int,
    armhole_right_iu_center: int,
    armhole_iu_half_span: int,
    sleeve_rings_by_side: dict[str, list[list[Vector]]],
    sleeve_vs_by_side: dict[str, list[float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector, str], dict[str, float]],
    taper_outer: float = 0.0,
) -> bpy.types.Object:
    """Build ONE continuous welded double-walled OPEN cardigan + sleeves manifold!

    Conventions:
      - `outer_rings` / `inner_rings`: `[nv][nu]` where `iu = 0` is Left-front placket (`+X, -Y`),
        `iu = armhole_left_iu_center` is Left side (`+X`), `iu = nu//2` is Back center (`+Y`),
        `iu = armhole_right_iu_center` is Right side (`-X`), `iu = nu-1` is Right-front placket (`-X, -Y`).
      - Quad armholes are cut cleanly on BOTH sides and welded 1-to-1 to the 24-seg sleeves.
      - Double-walled inner lining wraps seamlessly around the Left front placket edge (`iu=0`),
        Right front placket edge (`iu=nu-1`), Bottom hem (`iv=0`), and Top back collar (`iv=nv-1`)
        using clean single-color `inner_zone` with `OutlineTaper = 1.0` (zero Z-fighting!).
      - Region tags stored in C-backed `bm.verts.layers.int` (NEVER `id(BMVert)` dicts!), with
        asserted `Left == Right > 0` symmetry!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    # 0=Torso, 1=Left, 2=Right, 3=Seam_Left, 4=Seam_Right
    reg_layer = bm.verts.layers.int.new("metro_region")
    _REG_NAMES = ("Torso", "Left", "Right", "Seam_Left", "Seam_Right")

    nv = len(outer_rings)
    nu = len(outer_rings[0])
    iv_lo, iv_hi = armhole_iv_range
    hs = armhole_iu_half_span
    l_iu_lo, l_iu_hi = armhole_left_iu_center - hs, armhole_left_iu_center + hs
    r_iu_lo, r_iu_hi = armhole_right_iu_center - hs, armhole_right_iu_center + hs

    def in_cutout_face(iv: int, iu: int) -> bool:
        if iv_lo <= iv < iv_hi:
            if l_iu_lo <= iu < l_iu_hi:
                return True
            if r_iu_lo <= iu < r_iu_hi:
                return True
        return False

    # 1. Create outer cardigan vertices & quads (skipping interior of left/right armholes)
    o_verts: list[list[bmesh.types.BMVert | None]] = [[None] * nu for _ in range(nv)]
    for iv in range(nv):
        for iu in range(nu):
            used = False
            for dv in (-1, 0):
                for du in (-1, 0):
                    fv = iv + dv
                    fu = iu + du
                    if 0 <= fv < nv - 1 and 0 <= fu < nu - 1 and not in_cutout_face(fv, fu):
                        used = True
                        break
                if used:
                    break
            if used:
                v = bm.verts.new(outer_rings[iv][iu])
                v[reg_layer] = 0
                o_verts[iv][iu] = v

    outer_faces: list[bmesh.types.BMFace] = []
    for iv in range(nv - 1):
        v0, v1 = torso_vs[iv], torso_vs[iv + 1]
        for iu in range(nu - 1):
            if in_cutout_face(iv, iu):
                continue
            u0 = iu / float(nu - 1)
            u1 = (iu + 1) / float(nu - 1)
            # Winding: iu runs Left-front -> Left -> Back -> Right -> Right-front, so (a,b,c,d) faces OUTWARD!
            f = bm.faces.new((o_verts[iv][iu], o_verts[iv][iu + 1], o_verts[iv + 1][iu + 1], o_verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, outer_zone),
                zone_uv(u1, v0, outer_zone),
                zone_uv(u1, v1, outer_zone),
                zone_uv(u0, v1, outer_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_outer)
            outer_faces.append(f)

    # 2. Create clean single-color INNER cardigan lining wall (taper=1.0 -> zero inner outline Z-fighting!)
    # Covers ALL faces outside the two armhole cutouts so the interior is 100% continuous & clean!
    i_verts: list[list[bmesh.types.BMVert | None]] = [[None] * nu for _ in range(nv)]
    for iv in range(nv):
        for iu in range(nu):
            if o_verts[iv][iu] is not None:
                v = bm.verts.new(inner_rings[iv][iu])
                v[reg_layer] = 0
                i_verts[iv][iu] = v

    for iv in range(nv - 1):
        v0, v1 = torso_vs[iv], torso_vs[iv + 1]
        for iu in range(nu - 1):
            if in_cutout_face(iv, iu):
                continue
            u0 = iu / float(nu - 1)
            u1 = (iu + 1) / float(nu - 1)
            # Reversed winding so inner lining faces INWARD (visible through the open cardigan front!)
            f = bm.faces.new((i_verts[iv][iu + 1], i_verts[iv][iu], i_verts[iv + 1][iu], i_verts[iv + 1][iu + 1]))
            uvs = (
                zone_uv(u1, v0, inner_zone),
                zone_uv(u0, v0, inner_zone),
                zone_uv(u0, v1, inner_zone),
                zone_uv(u1, v1, inner_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 0.0)  # taper=1.0 -> NO inner-wall outline extrusion!

    # 3. Bridge rounded 3D perimeter rims sealing Outer <-> Inner walls cleanly:
    # (a) Left-front vertical placket rim (iu = 0)
    for iv in range(nv - 1):
        v0, v1 = torso_vs[iv], torso_vs[iv + 1]
        f = bm.faces.new((i_verts[iv][0], o_verts[iv][0], o_verts[iv + 1][0], i_verts[iv + 1][0]))
        uvs = (
            zone_uv(0.01, v0, outer_zone),
            zone_uv(0.00, v0, outer_zone),
            zone_uv(0.00, v1, outer_zone),
            zone_uv(0.01, v1, outer_zone),
        )
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_outer)

    # (b) Right-front vertical placket rim (iu = nu - 1)
    last_u = nu - 1
    for iv in range(nv - 1):
        v0, v1 = torso_vs[iv], torso_vs[iv + 1]
        f = bm.faces.new((o_verts[iv][last_u], i_verts[iv][last_u], i_verts[iv + 1][last_u], o_verts[iv + 1][last_u]))
        uvs = (
            zone_uv(1.00, v0, outer_zone),
            zone_uv(0.99, v0, outer_zone),
            zone_uv(0.99, v1, outer_zone),
            zone_uv(1.00, v1, outer_zone),
        )
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_outer)

    # (c) Bottom hem thickness rim (iv = 0)
    for iu in range(nu - 1):
        u0 = iu / float(nu - 1)
        u1 = (iu + 1) / float(nu - 1)
        f = bm.faces.new((i_verts[0][iu], i_verts[0][iu + 1], o_verts[0][iu + 1], o_verts[0][iu]))
        uvs = (
            zone_uv(u0, 0.01, outer_zone),
            zone_uv(u1, 0.01, outer_zone),
            zone_uv(u1, 0.00, outer_zone),
            zone_uv(u0, 0.00, outer_zone),
        )
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_outer)

    # (d) Top rolled neckline / shawl collar rim (iv = nv - 1)
    top_iv = nv - 1
    for iu in range(nu - 1):
        u0 = iu / float(nu - 1)
        u1 = (iu + 1) / float(nu - 1)
        f = bm.faces.new((o_verts[top_iv][iu], o_verts[top_iv][iu + 1], i_verts[top_iv][iu + 1], i_verts[top_iv][iu]))
        uvs = (
            zone_uv(u0, 1.00, outer_zone),
            zone_uv(u1, 1.00, outer_zone),
            zone_uv(u1, 0.99, outer_zone),
            zone_uv(u0, 0.99, outer_zone),
        )
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_outer)

    # 4. Weld Left & Right 24-seg sleeves 1-to-1 onto the outer cardigan's quad armhole loops!
    for side, iu_lo, iu_hi in (("Left", l_iu_lo, l_iu_hi), ("Right", r_iu_lo, r_iu_hi)):
        hole_coords = _order_armhole_loop_open(iv_lo, iv_hi, iu_lo, iu_hi)
        hole_verts = [o_verts[iv][iu] for (iv, iu) in hole_coords]
        inner_hole_verts = [i_verts[iv][iu] for (iv, iu) in hole_coords]

        s_rings_pts = sleeve_rings_by_side[side]
        s_vs = sleeve_vs_by_side[side]
        n_su = len(s_rings_pts[0])
        if len(hole_verts) != n_su:
            raise ValueError(f"Sleeve {side} ring count ({n_su}) != armhole perimeter ({len(hole_verts)})")

        # Softly round rectangular armhole corners into a smooth anime raglan oval
        for _ in range(2):
            new_pos = []
            for k in range(n_su):
                vp = hole_verts[(k - 1) % n_su].co
                vc = hole_verts[k].co
                vn = hole_verts[(k + 1) % n_su].co
                avg = 0.25 * vp + 0.50 * vc + 0.25 * vn
                new_pos.append(vc.lerp(avg, 0.35))
            for k, p in enumerate(new_pos):
                hole_verts[k].co = p

        # Align armhole loop 1-to-1 to the sleeve's top ring (`s_rings_pts[-1]`)
        top_slv = s_rings_pts[-1]
        best_score = 1e18
        best_aligned: list[bmesh.types.BMVert] = hole_verts
        for candidate in (hole_verts, list(reversed(hole_verts))):
            for shift in range(n_su):
                score = 0.0
                for k in range(n_su):
                    d = candidate[(k + shift) % n_su].co - top_slv[k]
                    score += d.length_squared
                if score < best_score:
                    best_score = score
                    best_aligned = [candidate[(k + shift) % n_su] for k in range(n_su)]

        slv_bm_rings: list[list[bmesh.types.BMVert]] = [
            [bm.verts.new(p) for p in r_pts] for r_pts in s_rings_pts
        ]
        slv_bm_rings.append(best_aligned)
        all_s_vs = list(s_vs) + [1.000]

        # Build sleeve quads from cuff -> welded armhole with exact outward winding & matched UVs!
        # CRITICAL: assign UVs to vertices BEFORE flipping normals (or construct already outward)
        # so `f.normal_flip()` never swaps `vb` <-> `vd` UVs on the Left sleeve!
        slv_faces: list[bmesh.types.BMFace] = []
        for iv in range(len(slv_bm_rings) - 1):
            v0, v1 = all_s_vs[iv], all_s_vs[iv + 1]
            c0 = sum((v.co for v in slv_bm_rings[iv]), Vector((0.0, 0.0, 0.0))) / float(n_su)
            c1 = sum((v.co for v in slv_bm_rings[iv + 1]), Vector((0.0, 0.0, 0.0))) / float(n_su)
            c_mid = 0.5 * (c0 + c1)
            for iu in range(n_su):
                niu = (iu + 1) % n_su
                u0 = iu / float(n_su)
                u1 = (iu + 1) / float(n_su)
                va, vb = slv_bm_rings[iv][iu], slv_bm_rings[iv][niu]
                vc, vd = slv_bm_rings[iv + 1][niu], slv_bm_rings[iv + 1][iu]
                uv_a = zone_uv(u0, v0, sleeve_zone)
                uv_b = zone_uv(u1, v0, sleeve_zone)
                uv_c = zone_uv(u1, v1, sleeve_zone)
                uv_d = zone_uv(u0, v1, sleeve_zone)
                # Compute outward normal test BEFORE creating face so winding + UVs match 1:1!
                e1 = vb.co - va.co
                e2 = vd.co - va.co
                fc = 0.25 * (va.co + vb.co + vc.co + vd.co)
                if e1.cross(e2).dot(fc - c_mid) >= 0.0:
                    f = bm.faces.new((va, vb, vc, vd))
                    uvs = (uv_a, uv_b, uv_c, uv_d)
                else:
                    f = bm.faces.new((va, vd, vc, vb))
                    uvs = (uv_a, uv_d, uv_c, uv_b)
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
                    loop[taper_layer].uv = (1.0, 1.0 - taper_outer)
                slv_faces.append(f)

        # Seal inner cardigan armhole loop cleanly into the hidden sleeve shoulder seam (zero open border!)
        for k in range(n_su):
            nk = (k + 1) % n_su
            try:
                f_seal = bm.faces.new((inner_hole_verts[k], inner_hole_verts[nk], hole_verts[nk], hole_verts[k]))
                for loop in f_seal.loops:
                    loop[uv_layer].uv = zone_uv(0.5, 0.5, inner_zone)
                    loop[taper_layer].uv = (1.0, 0.0)
            except ValueError:
                pass

        # Tag vertex regions in C-backed bmesh int layer!
        side_code = 1 if side == "Left" else 2
        seam_code = 3 if side == "Left" else 4
        for ring_v in slv_bm_rings[:-1]:
            for v in ring_v:
                v[reg_layer] = side_code
        for v in best_aligned:
            v[reg_layer] = seam_code
        for v in inner_hole_verts:
            v[reg_layer] = seam_code

        bmesh.ops.smooth_vert(bm, verts=slv_bm_rings[-2], factor=0.25, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    # Assert exact Left == Right > 0 sleeve vertex symmetry before converting to mesh!
    bm.verts.ensure_lookup_table()
    idx_regions = [_REG_NAMES[v[reg_layer]] for v in bm.verts]
    left_cnt = sum(1 for r in idx_regions if r == "Left")
    right_cnt = sum(1 for r in idx_regions if r == "Right")
    if left_cnt == 0 or left_cnt != right_cnt:
        raise RuntimeError(f"{name}: asymmetric sleeve region tags Left={left_cnt}, Right={right_cnt}")

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)

    vgs: dict[str, bpy.types.VertexGroup] = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}
    for i, v in enumerate(obj.data.vertices):
        wdict = weight_fn(v.co, idx_regions[i])
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Chest"].add([i], 1.0, "REPLACE")
        else:
            for bn, w in wdict.items():
                if w > 1e-5 and bn in vgs:
                    vgs[bn].add([i], w / total, "REPLACE")

    return obj


# -----------------------------------------------------------------------------
# Main Garment Assembly for Serene Sky (Female & Male)
# -----------------------------------------------------------------------------

def build_serene_sky_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "coral-navy"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_serene_sky_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "coral-navy"), None)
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
    # 1. BaseSkin (MannequinBody with covered garments culled, UVs u *= 0.5)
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
        # Cull 100% of Chest (zero double neck!), Hips, Arms, Legs, Feet!
        if dom in ("Hips", "Chest", "LeftArm", "RightArm", "LeftThigh", "RightThigh", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"):
            to_del.append(f)
        elif dom in ("LeftForearm", "RightForearm"):
            # Female has elbow-length half-sleeves -> keep full bare forearm (tucks >=2.8cm inside half-sleeve!)
            # Male has full inner sweater sleeve -> keep 2.8cm bare forearm tucked inside wrist cuff!
            if is_male and c.z > p_wr_l.z + 0.028 * s:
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
    # 2. Anatomical S-Curve Body Profile + Smooth 36-seg NeckSkin (capped 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    z_waist_line = hips_z + (0.048 if not is_male else 0.016) * s
    z_crotch = p_th_l.z - 0.088 * s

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
        # Capped at 0.88 Head so boy/girl anime_face.py refits (which delete Head > 0.92) NEVER chop off the neck!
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
    # 3. Inner Top (Female Ivory Pleated Blouse OR Male Cream Diamond Knit Sweater)
    #    Strictly compact inside the outer cardigan's lateral/back footprint (ZERO poke-through!),
    #    tucked cleanly into high-waisted bottoms!
    # -------------------------------------------------------------------------
    z_top_bot = z_waist_line - 0.042 * s
    z_top_top = neck_z + (0.004 if not is_male else 0.000) * s
    n_it_u = 48
    it_levels = [
        (0.00, z_top_bot,                          -0.005 * s, -0.005 * s, -0.004 * s, 0),
        (0.14, z_waist_line + 0.008 * s,           -0.003 * s, -0.002 * s, -0.002 * s, 0),
        (0.32, z_waist_line + 0.050 * s,           0.002 * s,  0.004 * s,  0.001 * s, 0),
        (0.52, chest_z + 0.015 * s,                0.002 * s,  0.006 * s,  0.001 * s, 0),
        (0.72, sh_z - 0.055 * s,                   0.001 * s,  0.005 * s,  0.000 * s, 0),
        (0.86, sh_z + 0.002 * s,                   -0.004 * s, 0.004 * s,  -0.002 * s, 0),
        (0.93, neck_z - 0.012 * s,                 -0.004 * s, 0.004 * s,  -0.002 * s, 1),
        (0.97, z_top_top,                          0.000,      0.000,      0.000,      2),
        (1.00, z_top_top - 0.004 * s,              0.000,      0.000,      0.000,      3),
    ]
    it_rings = []
    it_vs = []
    for v_uv, z_r, ex, ef, eb, mode in it_levels:
        ring = []
        for iu in range(n_it_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_it_u)
            cf = math.cos(az)
            if mode == 1:
                rx = nk_r * 1.48
                yf = -nk_r * 1.38
                yb = nk_r * 1.24
            elif mode == 2:
                rx = nk_r * 1.13
                yf = -nk_r * 1.11
                yb = nk_r * 1.04
            elif mode == 3:
                rx = nk_r * 0.90
                yf = -nk_r * 0.88
                yb = nk_r * 0.84
            else:
                wf_it = 0.02 if v_uv <= 0.20 else 0.06
                yf_b, yb_b, rx_b = body.torso_draped(z_r, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=wf_it)
                # Keep lateral width & back strictly compact inside cardigan armpits & back wall!
                rx_lim = (0.092 if not is_male else 0.114) * s
                rx = min(rx_b, rx_lim)
                # Slightly tuck back/sides so cardigan outer & inner walls have 7+ mm clean clearance
                yb = yb_b - (0.003 * s if cf < 0.0 else 0.0)
                yf = yf_b
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            # Gentle front collar scoop on blouse/sweater neckline
            scoop = (0.008 if not is_male else 0.010) * s * (max(0.0, cf) ** 1.6) * _sstep(0.85, 1.0, v_uv)
            ring.append(Vector((x_p, y_p, z_r - scoop)))
        it_rings.append(ring)
        it_vs.append(v_uv)

    inner_top_obj = build_loft_mesh(
        f"{out_stem}_InnerTop", it_rings, ZONE_INNER_TOP, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0, v_coords=it_vs,
    )
    # Give crisp subtle outline only on exposed front chest faces (`cos(az) > 0.65`), zero outline on covered back/sides!
    uv1_it = inner_top_obj.data.uv_layers.get("OutlineTaper")
    if uv1_it is not None:
        for poly in inner_top_obj.data.polygons:
            c_p = poly.center
            if c_p.y < -0.05 * s and abs(c_p.x) < 0.068 * s:
                for li in poly.loop_indices:
                    uv1_it.data[li].uv = (1.0, 0.55)

    # -------------------------------------------------------------------------
    # 4. Neck Signature Accessory:
    #    - Female: Dark Espresso Neckband + Bow Tails + 3D 4-Petal Cream & Bronze Clover Brooch!
    #    - Male:   3D Asymmetric Dark Charcoal High Mock-Neck Collar w/ Twin Amber Diagonal Stripes!
    # -------------------------------------------------------------------------
    if not is_male:
        # 4a. Crisp dark espresso neckband collar hugging the throat cleanly above InnerBlouse
        nb_specs = [
            (0.00, neck_z - 0.008 * s, nk_r * 1.18, -nk_r * 1.18, nk_r * 1.10),
            (0.45, neck_z + 0.006 * s, nk_r * 1.14, -nk_r * 1.15, nk_r * 1.06),
            (0.85, neck_z + 0.018 * s, nk_r * 1.10, -nk_r * 1.12, nk_r * 1.03),
            (1.00, neck_z + 0.014 * s, nk_r * 0.94, -nk_r * 0.94, nk_r * 0.88),
        ]
        nb_rings = [[
            Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 32.0, yf_n, yb_n, rx_n), z_n))
            for iu in range(32)
        ] for _, z_n, rx_n, yf_n, yb_n in nb_specs]
        build_loft_mesh(
            f"{out_stem}_NeckRibbon", nb_rings, ZONE_NECK_TRIM, outfit_col, mat,
            bone_names, w_chest_only, closed_u=True, taper_val=0.25, v_coords=[x[0] for x in nb_specs],
        )

        # 4b. Twin dark espresso bow ribbon tails draping cleanly down center chest
        z_br = neck_z - 0.008 * s
        yf_br, _, _ = body.torso_draped(z_br, ease_x=0.002 * s, ease_front=0.010 * s, ease_back=0.0, waist_fill=0.0)
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            # Small dark ribbon bow ear peeking behind the flower brooch
            ear_pts = [
                Vector((sgn * 0.006 * s, yf_br - 0.005 * s, z_br + 0.002 * s)),
                Vector((sgn * 0.024 * s, yf_br - 0.003 * s, z_br + 0.008 * s)),
                Vector((sgn * 0.032 * s, yf_br + 0.003 * s, z_br - 0.002 * s)),
                Vector((sgn * 0.022 * s, yf_br - 0.001 * s, z_br - 0.010 * s)),
                Vector((sgn * 0.006 * s, yf_br - 0.005 * s, z_br - 0.003 * s)),
            ]
            build_tube_along_spine(
                f"{out_stem}_RibbonEar_{tag}", ear_pts, [0.004 * s, 0.0065 * s, 0.0072 * s, 0.0060 * s, 0.004 * s],
                ZONE_NECK_TRIM, outfit_col, mat, bone_names, w_chest_only, nu=8, flatten_y=0.45, taper_val=0.25,
            )
            # Hanging ribbon tail curving neatly down chest
            tail_pts = []
            for k in range(5):
                tk = k / 4.0
                zt = z_br - 0.006 * s - 0.056 * s * tk
                yft, _, rxt = body.torso_draped(zt, ease_x=0.002 * s, ease_front=0.008 * s, ease_back=0.0, waist_fill=0.0)
                xt = sgn * (0.008 * s + 0.014 * s * tk)
                azt = math.asin(_clamp01(abs(xt) / max(0.05, rxt))) * sgn
                _, yt = body.eval_torso_xy(azt, yft, 0.05 * s, rxt)
                tail_pts.append(Vector((xt, yt - 0.005 * s, zt)))
            build_tube_along_spine(
                f"{out_stem}_RibbonTail_{tag}", tail_pts, [0.0068 * s, 0.0074 * s, 0.0078 * s, 0.0072 * s, 0.0045 * s],
                ZONE_NECK_TRIM, outfit_col, mat, bone_names, w_chest_only, nu=8, flatten_y=0.32, taper_val=0.25,
            )

        # 4c. 3D Sculpted 4-Petal Cream & Warm-Bronze Clover Brooch seated flush at throat center!
        brooch_pos = Vector((0.0, yf_br - 0.0065 * s, z_br - 0.002 * s))
        build_button_disc(
            f"{out_stem}_CloverBrooch", brooch_pos, Vector((0.0, -0.94, 0.34)),
            radius=0.025 * s, thickness=0.0075 * s, zone=SUB_BROOCH,
            outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_chest_only,
            nu=16, taper_val=0.22,
        )
    else:
        # 4m. Male 3D Asymmetric Dark Charcoal High Mock-Neck Collar w/ Diagonal Flap & Amber Stripes!
        def w_mockneck(co: Vector) -> dict[str, float]:
            t_hd = 0.28 * _sstep(neck_z + 0.008 * s, head_z - 0.005 * s, co.z)
            return {"Chest": 1.0 - t_hd, "Head": t_hd}

        z_mn_top = neck_z + 0.028 * s
        mn_rings = []
        mn_vs = [0.00, 0.18, 0.38, 0.60, 0.80, 0.94, 1.00]
        n_mn_u = 36
        for iv, v_uv in enumerate(mn_vs):
            ring = []
            for iu in range(n_mn_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_mn_u)
                # Asymmetric chest dip: dips deeper on wearer's right chest (az around -24 deg)
                # while keeping a crisp diagonal overlap across center & left collarbone (zero white gap!)
                right_flap = max(0.0, math.cos(az + math.radians(22.0))) ** 2.1
                left_flap = max(0.0, math.cos(az - math.radians(16.0))) ** 2.0
                z_lo_az = (sh_z + 0.018 * s) - 0.072 * s * right_flap - 0.036 * s * left_flap
                if iv < 5:
                    t_v = v_uv / 0.80
                    z_cur = z_lo_az * (1.0 - t_v) + (neck_z + 0.008 * s) * t_v
                    # Stay strictly +5 mm proud of InnerTop across the entire collar-to-chest transition!
                    yf_b, yb_b, rx_b = body.torso_draped(z_cur, ease_x=0.007 * s, ease_front=0.013 * s, ease_back=0.006 * s, waist_fill=0.0)
                    t_nk = _sstep(0.52, 0.88, v_uv)
                    rx = min(rx_b, 0.092 * s) * (1.0 - t_nk) + (nk_r * 1.24) * t_nk
                    yf = min(yf_b, -nk_r * 1.24) * (1.0 - t_nk) + (-nk_r * 1.24) * t_nk
                    yb = min(yb_b, 0.074 * s) * (1.0 - t_nk) + (nk_r * 1.14) * t_nk
                elif iv == 5:
                    z_cur = z_mn_top
                    rx, yf, yb = nk_r * 1.18, -nk_r * 1.18, nk_r * 1.10
                else:
                    z_cur = z_mn_top - 0.006 * s
                    rx, yf, yb = nk_r * 0.90, -nk_r * 0.88, nk_r * 0.84
                x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
                ring.append(Vector((x_p, y_p, z_cur)))
            mn_rings.append(ring)
        build_loft_mesh(
            f"{out_stem}_MockNeck", mn_rings, ZONE_NECK_TRIM, outfit_col, mat,
            bone_names, w_mockneck, closed_u=True, taper_val=0.15, v_coords=mn_vs,
        )

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS WELDED DOUBLE-WALLED OPEN CARDIGAN + SLEEVES MANIFOLD!
    #    - Female: Long duster cardigan down to mid-thigh + half-sleeves with ribbed cuffs
    #    - Male:   Hip-length cardigan + 3/4 brown ribbed cuffs stepping into cream wrist cuffs
    # -------------------------------------------------------------------------
    # Precompute top-thigh outer X so lower cardigan hangs smoothly OUTSIDE shorts/trousers!
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.018 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)

    z_short_hem = p_th_l.lerp(p_kn_l, 0.56).z
    z_card_hem = (z_short_hem - 0.030 * s) if not is_male else (hips_z - 0.068 * s)
    z_card_mid = 0.5 * (z_card_hem + (sh_z - 0.086 * s))

    # 16 vertical rings (iv 10..14 = 4 vertical armhole steps x 8 cols -> 24-vert welded armhole!)
    if not is_male:
        card_v_levels = [
            # (v_uv, z_ring, extra_pad, flare_x, flare_b, open_deg, wfill)
            (0.000, z_card_hem,                             0.006 * s, 0.032 * s, 0.032 * s, 40.0, 0.16), # 0 long duster hem
            (0.080, z_card_hem + 0.048 * s,                 0.005 * s, 0.028 * s, 0.028 * s, 38.0, 0.18), # 1 hem band top
            (0.165, z_card_hem + 0.105 * s,                 0.004 * s, 0.024 * s, 0.024 * s, 35.5, 0.20), # 2 upper thigh
            (0.255, z_crotch + 0.010 * s,                   0.004 * s, 0.020 * s, 0.020 * s, 33.0, 0.20), # 3 lower hip
            (0.345, hips_z - 0.010 * s,                     0.004 * s, 0.016 * s, 0.016 * s, 31.0, 0.18), # 4 hip apex
            (0.430, z_waist_line - 0.012 * s,               0.003 * s, 0.010 * s, 0.012 * s, 29.0, 0.18), # 5 waist cinch
            (0.510, z_waist_line + 0.042 * s,               0.003 * s, 0.006 * s, 0.009 * s, 28.0, 0.18), # 6 lower rib
            (0.575, chest_z + 0.015 * s,                    0.003 * s, 0.004 * s, 0.007 * s, 27.5, 0.16), # 7 bust/chest
            (0.625, sh_z - 0.118 * s,                       0.003 * s, 0.002 * s, 0.005 * s, 27.0, 0.14), # 8 upper chest
            (0.665, sh_z - 0.098 * s,                       0.002 * s, 0.000,     0.003 * s, 26.5, 0.14), # 9
            (0.700, sh_z - 0.084 * s,                       0.002 * s, 0.000,     0.002 * s, 26.0, 0.14), # 10 <- armhole bottom
            (0.775, sh_z - 0.040 * s,                       0.002 * s, 0.000,     0.001 * s, 25.5, 0.12), # 11
            (0.845, sh_z - 0.002 * s,                       0.001 * s, 0.000,     0.000,     25.0, 0.08), # 12
            (0.910, sh_z + 0.018 * s,                       0.000,     0.000,     0.000,     24.0, 0.04), # 13
            (0.960, sh_z + 0.036 * s,                       0.000,     0.000,     0.000,     22.5, 0.02), # 14 <- armhole top
            (1.000, neck_z - 0.004 * s,                     0.000,     0.000,     0.000,     20.0, 0.00), # 15 collar edge
        ]
    else:
        # Male hip-length open cocoa cardigan (shorter, crisp vertical-ribbed hem right below waist!)
        card_v_levels = [
            (0.000, z_card_hem,                             0.006 * s, 0.016 * s, 0.018 * s, 30.0, 0.18), # 0 hem bottom
            (0.115, z_card_hem + 0.048 * s,                 0.006 * s, 0.015 * s, 0.017 * s, 29.5, 0.20), # 1 ribbed hem top
            (0.190, z_card_hem + 0.082 * s,                 0.008 * s, 0.014 * s, 0.016 * s, 29.0, 0.22), # 2 slight knit ease
            (0.275, hips_z + 0.022 * s,                     0.006 * s, 0.010 * s, 0.013 * s, 28.5, 0.20), # 3
            (0.360, hips_z + 0.068 * s,                     0.005 * s, 0.006 * s, 0.010 * s, 28.0, 0.18), # 4 waist
            (0.440, chest_z - 0.038 * s,                    0.004 * s, 0.004 * s, 0.008 * s, 27.5, 0.18), # 5
            (0.510, chest_z + 0.005 * s,                    0.004 * s, 0.003 * s, 0.006 * s, 27.0, 0.16), # 6
            (0.575, chest_z + 0.048 * s,                    0.003 * s, 0.002 * s, 0.005 * s, 26.5, 0.16), # 7
            (0.625, sh_z - 0.125 * s,                       0.003 * s, 0.001 * s, 0.004 * s, 26.0, 0.14), # 8
            (0.665, sh_z - 0.104 * s,                       0.002 * s, 0.000,     0.003 * s, 25.5, 0.14), # 9
            (0.700, sh_z - 0.088 * s,                       0.002 * s, 0.000,     0.002 * s, 25.0, 0.14), # 10 <- armhole bottom
            (0.775, sh_z - 0.042 * s,                       0.002 * s, 0.000,     0.001 * s, 24.5, 0.12), # 11
            (0.845, sh_z - 0.002 * s,                       0.001 * s, 0.000,     0.000,     24.0, 0.08), # 12
            (0.910, sh_z + 0.018 * s,                       0.000,     0.000,     0.000,     23.0, 0.04), # 13
            (0.960, sh_z + 0.036 * s,                       0.000,     0.000,     0.000,     21.5, 0.02), # 14 <- armhole top
            (1.000, neck_z - 0.004 * s,                     0.000,     0.000,     0.000,     19.5, 0.00), # 15 collar edge
        ]

    # Open shell column layout: nu_open = 41
    # iu=0 (Left-front +az_open) -> iu=10 (Left +90°) -> iu=20 (Back +180°) -> iu=30 (Right -90°) -> iu=40 (Right-front -az_open)
    nu_open = 41
    wall_thick = (0.0075 if not is_male else 0.0090) * s
    outer_rings: list[list[Vector]] = []
    inner_rings: list[list[Vector]] = []
    torso_vs: list[float] = []

    for iv, (v_uv, z_ring, extra_pad, flare_x, flare_b, open_deg, wfill) in enumerate(card_v_levels):
        # Evaluate anatomical torso bounds (clamped cleanly at pelvis base for long female duster!)
        z_eval = max(body.z_pelv_bot, z_ring)
        ease_x_base = (0.010 if not is_male else 0.012) * s + extra_pad + flare_x
        ease_f_base = (0.012 if not is_male else 0.013) * s + extra_pad + flare_x * 0.45
        ease_b_base = (0.012 if not is_male else 0.014) * s + extra_pad + flare_b
        yf_o, yb_o, rx_o = body.torso_draped(z_eval, ease_x=ease_x_base, ease_front=ease_f_base, ease_back=ease_b_base, waist_fill=wfill)

        # Smooth continuous A-line drape for female long duster cardigan (ZERO hip step & ZERO shorts poke-through!)
        if not is_male and z_ring < chest_z:
            # Measure actual pelvis/shorts outer clearance at this height and flare smoothly A-line!
            t_drape = _clamp01((chest_z - z_ring) / max(0.05, chest_z - z_card_hem))
            # Smooth concave-to-linear A-line curve: hugs waist gently, clears hip apex cleanly by +15 mm,
            # and flows smoothly out to mid-thigh hem!
            t_hip = _sstep(chest_z, z_crotch, z_ring)
            t_low = _sstep(z_crotch, z_card_hem, z_ring)
            rx_target = (
                (0.114 * s) * (1.0 - t_hip)
                + (x_outer_top_leg + 0.018 * s) * t_hip
                + 0.012 * s * t_low
            )
            yb_target = (
                (0.110 * s) * (1.0 - t_hip)
                + (0.132 * s) * t_hip
                + 0.012 * s * t_low
            )
            rx_o = max(rx_o, rx_target)
            yb_o = max(yb_o, yb_target)
        elif is_male and z_ring < hips_z + 0.02 * s:
            low_w = _sstep(hips_z + 0.02 * s, z_crotch - 0.02 * s, z_ring)
            min_rx = x_outer_top_leg + 0.012 * s * (0.45 + 0.55 * low_w)
            rx_o = max(rx_o, min_rx)

        # Top collar ring hugs cleanly outside neck/mock-neck without intruding into neckline!
        if iv == len(card_v_levels) - 1:
            rx_col = (0.068 if not is_male else 0.074) * s
            yf_o = -(0.060 if not is_male else 0.068) * s
            yb_o = (0.064 if not is_male else 0.072) * s
            rx_o = rx_col

        # Inner cardigan wall strictly inside outer wall by `wall_thick`, yet strictly OUTSIDE inner top!
        rx_i = max(0.050 * s, rx_o - wall_thick)
        yf_i = yf_o + wall_thick * 0.85
        yb_i = max(0.050 * s, yb_o - wall_thick)

        az_open = math.radians(open_deg)
        o_ring = []
        i_ring = []
        for iu in range(nu_open):
            # Piecewise linear azimuth pinning exact cardinal landmarks:
            # iu=0 -> +az_open, iu=10 -> +pi/2, iu=20 -> +pi, iu=30 -> +3*pi/2, iu=40 -> 2*pi - az_open
            if iu <= 10:
                t_seg = iu / 10.0
                az = az_open + (0.5 * math.pi - az_open) * t_seg
            elif iu <= 20:
                t_seg = (iu - 10) / 10.0
                az = 0.5 * math.pi + 0.5 * math.pi * t_seg
            elif iu <= 30:
                t_seg = (iu - 20) / 10.0
                az = math.pi + 0.5 * math.pi * t_seg
            else:
                t_seg = (iu - 30) / 10.0
                az = 1.5 * math.pi + (0.5 * math.pi - az_open) * t_seg

            # Subtle organic soft knit drape wave along lower hanging hem
            hem_wave = (1.0 - _sstep(0.0, 0.40, v_uv)) * 0.0022 * s * math.cos(5.0 * az + 0.4)
            xo, yo = body.eval_torso_xy(az, yf_o - hem_wave, yb_o + hem_wave, rx_o + hem_wave)
            xi, yi = body.eval_torso_xy(az, yf_i - hem_wave * 0.6, yb_i + hem_wave * 0.6, rx_i + hem_wave * 0.6)

            z_cur = z_ring
            # Smooth shawl collar rise at back of neck on top ring (`iv == 15`)
            if iv == len(card_v_levels) - 1:
                back_w = max(0.0, -math.cos(az))
                z_cur += (0.016 if not is_male else 0.024) * s * (back_w ** 1.2)
            # Gentle rounded hem curve on front placket corner (smart-casual jacket cut)
            if iv == 0:
                front_edge = max(0.0, 1.0 - min(iu, nu_open - 1 - iu) / 4.0)
                z_cur += (0.008 if not is_male else 0.004) * s * (front_edge ** 1.5)

            o_ring.append(Vector((xo, yo, z_cur)))
            i_ring.append(Vector((xi, yi, z_cur)))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric sleeves welded 1-to-1 onto the cardigan armholes!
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

        if not is_male:
            # FEMALE HALF-SLEEVE ending cleanly just past the elbow (`p_el.lerp(p_wr, 0.14)`) with ribbed cuff
            # + tucked inner return lip so the bare forearm emerges cleanly with ZERO gap!
            slv_profile = [
                (p_el.lerp(p_wr, 0.060), 0.025 * s, 0.000, 0.0, 0.0, None),  # inner tucked cuff lip
                (p_el.lerp(p_wr, 0.135), 0.036 * s, 0.015, 0.0, 0.0, None),  # ribbed cuff bottom edge
                (p_el.lerp(p_wr, 0.045), 0.038 * s, 0.120, 0.0, 0.0, None),  # ribbed cuff mid
                (p_sh.lerp(p_el, 0.930), 0.039 * s, 0.215, 0.0, 0.0, None),  # ribbed cuff top
                (p_sh.lerp(p_el, 0.860), 0.043 * s, 0.300, 0.3, 0.2, None),  # soft knit ease above cuff
                (p_sh.lerp(p_el, 0.720), 0.044 * s, 0.440, 0.3, 0.2, None),
                (p_sh.lerp(p_el, 0.560), 0.044 * s, 0.590, 0.2, 0.15, None),
                (p_sh.lerp(p_el, 0.400), 0.045 * s, 0.720, 0.1, 0.10, None),
                # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT!
                (p_sh.lerp(p_el, 0.250), 0.046 * s, 0.815, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.047 * s, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.014 * s, 0.0, -0.022 * s)), 0.048 * s, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
            ]
        else:
            # MALE LAYERED 3/4 COCOA CARDIGAN SLEEVE + CHUNKY RIBBED CUFF + CREAM INNER WRIST SLEEVE!
            # All ONE continuous welded manifold sleeve with a crisp 3D stepped cuff overhang at v=0.34!
            k_m = 1.04
            slv_profile = [
                # Cream inner sweater wrist cuff (tucks 2.8 cm over BaseSkin bare wrist!)
                (p_el.lerp(p_wr, 0.995), 0.023 * s * k_m, 0.000, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.985), 0.029 * s * k_m, 0.012, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.078, 0.0, 0.0, None),
                (p_el.lerp(p_wr, 0.820), 0.035 * s * k_m, 0.130, 0.35, 0.25, None),
                (p_el.lerp(p_wr, 0.680), 0.036 * s * k_m, 0.220, 0.30, 0.20, None),
                (p_el.lerp(p_wr, 0.560), 0.035 * s * k_m, 0.315, 0.10, 0.10, None),  # tucked under brown cuff
                # Crisp 3D stepped overhang of chunky brown ribbed 3/4 cuff (`v = 0.340..0.480`)!
                (p_el.lerp(p_wr, 0.555), 0.046 * s * k_m, 0.342, 0.0, 0.0, None),    # chunky brown cuff lip!
                (p_el.lerp(p_wr, 0.440), 0.047 * s * k_m, 0.415, 0.0, 0.0, None),    # chunky brown cuff mid
                (p_el.lerp(p_wr, 0.330), 0.046 * s * k_m, 0.478, 0.0, 0.0, None),    # chunky brown cuff top
                (p_el.lerp(p_wr, 0.180), 0.046 * s * k_m, 0.550, 0.2, 0.15, None),
                (p_el,                   0.046 * s * k_m, 0.615, 0.2, 0.15, None),
                (p_sh.lerp(p_el, 0.720), 0.047 * s * k_m, 0.690, 0.1, 0.10, None),
                (p_sh.lerp(p_el, 0.480), 0.048 * s * k_m, 0.760, 0.0, 0.05, None),
                # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT!
                (p_sh.lerp(p_el, 0.280), 0.049 * s * k_m, 0.825, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
                (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.050 * s * k_m, 0.888, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
                (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.051 * s * k_m, 0.946, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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

            upper_inner_ease = _sstep(0.55, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            ring = []
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca, sa = math.cos(a), math.sin(a)
                r_mod = (
                    rad
                    + 0.0016 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.342 if is_male else 0.215, depth=0.004 * s, short=not is_male
        )

    def w_cardigan_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            if co.z >= hips_z - 0.015 * s:
                return w_torso(co)
            if not is_male:
                # Female long duster cardigan tails: blend smoothly into Left/RightThigh on outer panels
                # so walking strides sway the hanging tails cleanly with the legs (zero thigh poke-through!)
                t_low = 0.56 * _sstep(hips_z - 0.015 * s, z_card_hem, co.z)
                lat = _sstep(0.018 * s, 0.085 * s, abs(co.x))
                w_th = t_low * lat
                side_n = "Left" if co.x >= 0.0 else "Right"
                return {"Hips": 1.0 - w_th, f"{side_n}Thigh": w_th}
            return {"Hips": 1.0}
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

    cardigan_obj = build_welded_open_cardigan_with_sleeves(
        f"{out_stem}_CardiganWhole",
        outer_rings=outer_rings,
        inner_rings=inner_rings,
        torso_vs=torso_vs,
        outer_zone=ZONE_CARDIGAN,
        inner_zone=ZONE_CARDIGAN_IN,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_left_iu_center=10,
        armhole_right_iu_center=30,
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_cardigan_whole,
        taper_outer=0.0,
    )

    # -------------------------------------------------------------------------
    # 6. Surface-Snapped 3D Cardigan Placket Buttons & Male Horizontal Toggle Bars!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_mesh(target_obj: bpy.types.Object, pt: Vector, offset: float) -> tuple[Vector, Vector]:
        ok, loc, nrm, _fi = target_obj.closest_point_on_mesh(pt)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if n_out.y > 0.25:
                n_out = Vector((pt.x, -abs(pt.y), 0.0)).normalized()
            return loc + n_out * offset, n_out
        return pt, Vector((0.0, -1.0, 0.0))

    def copy_weights_from(obj: bpy.types.Object, src_obj: bpy.types.Object) -> None:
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

    if not is_male:
        # Female: 2 dark round cardigan buttons on left placket (visible prominently in ref!) +
        # matching 2 dark buttons on right placket!
        for side_tag, iv_idx, iu_idx in (
            ("L1", 4, 2),
            ("L2", 2, 2),
            ("R1", 4, nu_open - 3),
            ("R2", 2, nu_open - 3),
        ):
            p_raw = outer_rings[iv_idx][iu_idx]
            p_snap, n_snap = snap_to_mesh(cardigan_obj, p_raw, offset=0.0015 * s)
            btn = build_button_disc(
                f"{out_stem}_CardBtn_{side_tag}", p_snap, n_snap,
                radius=0.0115 * s, thickness=0.0050 * s, zone=SUB_BTN_DARK,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_hips_only,
                nu=12, taper_val=0.35,
            )
            copy_weights_from(btn, cardigan_obj)
    else:
        # Male: Exact Serene Sky Manekin asymmetric closure!
        # - Wearer's RIGHT placket (viewer's left, iu near nu_open-2): 2 dark round buttons!
        for b_tag, iv_idx in (("R1", 3), ("R2", 1)):
            p_raw = outer_rings[iv_idx][nu_open - 3]
            p_snap, n_snap = snap_to_mesh(cardigan_obj, p_raw, offset=0.0015 * s)
            btn = build_button_disc(
                f"{out_stem}_CardBtn_{b_tag}", p_snap, n_snap,
                radius=0.011 * s, thickness=0.0055 * s, zone=SUB_BTN_DARK,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_hips_only,
                nu=12, taper_val=0.35,
            )
            copy_weights_from(btn, cardigan_obj)
        # - Wearer's LEFT placket (viewer's right, iu near 0..4): 2 crisp dark horizontal strap bars!
        for s_tag, iv_idx in (("L1", 3), ("L2", 1)):
            pts_bar = []
            for iu_k in (0, 1, 2, 3, 4):
                p_sn, _ = snap_to_mesh(cardigan_obj, outer_rings[iv_idx][iu_k], offset=0.0042 * s)
                pts_bar.append(p_sn)
            bar = build_tube_along_spine(
                f"{out_stem}_CardBar_{s_tag}", pts_bar,
                [0.0046 * s, 0.0058 * s, 0.0058 * s, 0.0058 * s, 0.0046 * s],
                SUB_BTN_DARK, outfit_col, mat, bone_names, w_hips_only, nu=8, flatten_y=0.52, taper_val=0.30,
            )
            copy_weights_from(bar, cardigan_obj)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (High-Waisted Shorts OR Tailored Trousers!)
    # -------------------------------------------------------------------------
    z_waist_top = z_waist_line + (0.010 if not is_male else 0.008) * s
    pelv_rings = []
    pelv_vs = [0.00, 0.24, 0.48, 0.72, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_line - z_crotch) * 0.34,
        z_crotch + (z_waist_line - z_crotch) * 0.68,
        z_waist_line - 0.004 * s,
        z_waist_top,
    ]
    n_pw = 24
    # Keep female shorts pelvis sleek & tailored underneath the open duster cardigan
    for iv, z in enumerate(pelv_zs):
        top_ease = 0.003 * s if iv >= len(pelv_zs) - 2 else 0.006 * s
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=top_ease + (0.003 * s if iv == 0 else 0.0),
            ease_front=(0.009 if not is_male else 0.009) * s,
            ease_back=(0.010 if not is_male else 0.012) * s,
            waist_fill=0.02,
        )
        if iv < len(pelv_zs) - 2:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.018 if not is_male else 0.008) * s * (t_up ** 1.10)
            rx = max(rx, rx_smooth)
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

        def make_leg_weight_fn(side_name=side, pth=p_th, pkn=p_kn, pft=p_ft):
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

        if not is_male:
            # 7a. Female: Sleek Anatomical Bare Upper Thigh (exposed band between shorts & thigh-high socks!)
            z_sock_top = p_th.lerp(p_kn, 0.78).z
            bare_zs = [
                z_sock_top - 0.025 * s,
                z_sock_top,
                z_sock_top + 0.045 * s,
                p_th.lerp(p_kn, 0.52).z,
                p_th.lerp(p_kn, 0.40).z,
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
            _ns_u0, _ns_u1 = ZONE_NECK_SKIN[0]
            _ns_v0, _ns_v1 = ZONE_NECK_SKIN[1]
            _bare_leg_zone = (
                (_ns_u0 + 0.25 * (_ns_u1 - _ns_u0), _ns_u1 - 0.25 * (_ns_u1 - _ns_u0)),
                (_ns_v0 + 0.10 * (_ns_v1 - _ns_v0), _ns_v0 + 0.50 * (_ns_v1 - _ns_v0)),
            )
            build_loft_mesh(
                f"{out_stem}_BareThigh_{side}", bare_rings, _bare_leg_zone, outfit_col, mat,
                bone_names, make_leg_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 7b. Female: Dark Espresso Thigh-High Stockings (tucked -1.4 cm inside Mary Jane shoe collar!)
            sock_zs = [
                p_ft.z - 0.014 * s,
                p_ft.z + 0.025 * s,
                p_ft.z + 0.110 * s,
                p_ft.z + 0.210 * s,
                p_ft.z + 0.300 * s,
                p_kn.z - 0.045 * s,
                p_kn.z + 0.005 * s,
                p_kn.z + 0.055 * s,
                z_sock_top - 0.030 * s,
                z_sock_top,
            ]
            sock_rings = []
            sock_vs = []
            for idx_s, z_s in enumerate(sock_zs):
                bc = leg_bone_center(z_s)
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                pad_s = 0.0032 * s if idx_s == len(sock_zs) - 1 else 0.0022 * s
                yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_s,
                            bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h, z_s))
                    for iu in range(22)
                ])
                sock_vs.append(idx_s / float(len(sock_zs) - 1))
            build_loft_mesh(
                f"{out_stem}_Stocking_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_leg_weight_fn(), closed_u=True, taper_val=0.0, v_coords=sock_vs,
            )

            # 7c. Female: Tailored High-Waisted A-Line Shorts Legs (welded 1-to-1 to crotch loop!)
            p_hem = p_th.lerp(p_kn, 0.56)
            short_levels = [
                (p_hem.z,                 0.008 * s, 0.020 * s, 0.008 * s, 0.024 * s, 0.000, 0.70, 0.50),
                (p_hem.z + 0.022 * s,     0.007 * s, 0.018 * s, 0.0075 * s, 0.022 * s, 0.120, 0.55, 0.30),
                (p_th.lerp(p_kn, 0.45).z, 0.006 * s, 0.016 * s, 0.007 * s, 0.019 * s, 0.340, 0.38, 0.15),
                (z_crotch - 0.056 * s,    0.004 * s, 0.014 * s, 0.006 * s, 0.016 * s, 0.620, 0.20, 0.05),
                (z_crotch - 0.036 * s,    0.003 * s, 0.013 * s, 0.0055 * s, 0.014 * s, 0.780, 0.10, 0.00),
                (z_crotch - 0.018 * s,    0.002 * s, 0.012 * s, 0.0052 * s, 0.012 * s, 0.900, 0.04, 0.00),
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
                    w_r = 0.0028 * s * d_wave * (0.60 * math.cos(6.0 * a + 0.3) + 0.40 * math.sin(8.0 * a))
                    dz = 0.0030 * s * z_wave * math.sin(4.0 * a + 0.5)
                    dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # 7m. Male: Tailored Smart-Casual Tapered Trousers (tucked -1.4 cm inside Derby boots!)
            trouser_levels = [
                (p_ft.z - 0.014 * s,      0.005 * s, 0.005 * s, 0.005 * s, 0.000, 0.0, 0.0),
                (p_ft.z + 0.020 * s,      0.013 * s, 0.010 * s, 0.012 * s, 0.030, 0.15, 0.10),
                (p_ft.z + 0.070 * s,      0.015 * s, 0.011 * s, 0.015 * s, 0.095, 0.35, 0.25),
                (p_ft.z + 0.140 * s,      0.016 * s, 0.011 * s, 0.016 * s, 0.185, 0.30, 0.15),
                (p_kn.lerp(p_ft, 0.44).z, 0.015 * s, 0.010 * s, 0.016 * s, 0.310, 0.25, 0.10),
                (p_kn.z - 0.030 * s,      0.014 * s, 0.009 * s, 0.016 * s, 0.435, 0.28, 0.12),
                (p_kn.z + 0.010 * s,      0.015 * s, 0.010 * s, 0.017 * s, 0.495, 0.30, 0.10),
                (p_kn.z + 0.055 * s,      0.014 * s, 0.009 * s, 0.016 * s, 0.560, 0.22, 0.05),
                (p_th.lerp(p_kn, 0.56).z, 0.012 * s, 0.008 * s, 0.015 * s, 0.680, 0.15, 0.00),
                (p_th.lerp(p_kn, 0.35).z, 0.010 * s, 0.0065 * s, 0.014 * s, 0.800, 0.10, 0.00),
                (z_crotch - 0.056 * s,    0.009 * s, 0.0055 * s, 0.013 * s, 0.885, 0.05, 0.00),
                (z_crotch - 0.036 * s,    0.009 * s, 0.0052 * s, 0.012 * s, 0.930, 0.02, 0.00),
                (z_crotch - 0.018 * s,    0.009 * s, 0.0050 * s, 0.012 * s, 0.968, 0.00, 0.00),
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
                    w_r = 0.0022 * s * d_wave * (0.60 * math.cos(5.0 * a + v_uv * 8.0) + 0.40 * math.sin(7.0 * a))
                    dz = 0.0024 * s * z_wave * math.sin(4.0 * a + 0.5)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = z_waist_line - 0.010 * s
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

    # -------------------------------------------------------------------------
    # 8. Signature Bottoms Details (Surface-Snapped & Weight-Transferred!)
    #    - Female: 2 Stacked Bronze Buttons on Right Waistband + 3D White Pleated Ruffle Lace Hem!
    #    - Male:   2 Side-by-Side Bronze Waistband Buttons + 3D Left-Thigh Compact Utility Strap Pouch!
    # -------------------------------------------------------------------------
    if not is_male:
        # 8a. 2 stacked warm bronze buttons on wearer's right front waistband (viewer's left in ref!)
        for idx_b, z_off in enumerate((0.004 * s, -0.015 * s)):
            z_b = z_waist_line + z_off
            yf_b, _, rx_b = body.torso_draped(z_b, ease_x=0.004 * s, ease_front=0.006 * s, ease_back=0.0, waist_fill=0.0)
            p_raw = Vector((-0.042 * s, yf_b - 0.004 * s, z_b))
            p_sn, n_sn = snap_to_mesh(bottoms_obj, p_raw, offset=0.0012 * s)
            btn = build_button_disc(
                f"{out_stem}_WaistBtn_{idx_b}", p_sn, n_sn,
                radius=0.0072 * s, thickness=0.0038 * s, zone=SUB_BTN_BRONZE,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_hips_only,
                nu=12, taper_val=0.35,
            )
            copy_weights_from(btn, bottoms_obj)

        # 8b. 3D White Pleated Ruffle Lace Trim peeking cleanly underneath both shorts leg openings!
        for side in ("Left", "Right"):
            p_th, p_kn, _ = leg_bones_by_side[side]
            sgn = 1.0 if p_th.x >= 0.0 else -1.0
            p_hem = p_th.lerp(p_kn, 0.56)
            lace_rings = []
            lace_vs = [0.00, 0.40, 0.78, 1.00]
            lace_specs = [
                (p_hem.z - 0.026 * s, 0.022 * s, 0.010 * s, 0.025 * s, 0.0075 * s, 0.0045 * s),
                (p_hem.z - 0.014 * s, 0.020 * s, 0.009 * s, 0.023 * s, 0.0052 * s, 0.0025 * s),
                (p_hem.z - 0.002 * s, 0.017 * s, 0.007 * s, 0.019 * s, 0.0022 * s, 0.0008 * s),
                (p_hem.z + 0.010 * s, 0.014 * s, 0.004 * s, 0.015 * s, 0.0000,     0.0000),
            ]
            n_lace = 32
            for z_r, ex_r, ef_r, eb_r, r_pleat, z_pleat in lace_specs:
                t_l = _clamp01((z_r - p_kn.z) / max(0.05, p_th.z - p_kn.z))
                bc = p_kn.lerp(p_th, t_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_r)
                yf_d, yb_d, rx_d = yf_l - ef_r, yb_l + eb_r, rx_l + ex_r
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(n_lace):
                    a = -math.pi + (2.0 * math.pi * iu) / float(n_lace)
                    # Crisp undulating lace ruffle pleats around the whole hem!
                    pl = math.cos(10.0 * a + (0.4 if sgn > 0 else -0.4))
                    rad_p = r_pleat * pl
                    dz_p = z_pleat * abs(math.sin(5.0 * a))
                    dx = sgn * (math.cos(a) * (rx_d + rad_p) + 0.008 * s)
                    dy = yc - math.sin(a) * (ry_h + rad_p)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_r - dz_p)))
                lace_rings.append(ring)
            o_lace = build_loft_mesh(
                f"{out_stem}_ShortsLace_{side}", lace_rings, ZONE_LACE_POUCH, outfit_col, mat,
                bone_names, lambda _c, sn=side: {f"{sn}Thigh": 1.0}, closed_u=True, taper_val=0.15, v_coords=lace_vs,
            )
            copy_weights_from(o_lace, bottoms_obj)
    else:
        # 8m-a. Male: 2 side-by-side warm bronze center-front waistband buttons (exact ref!)
        for b_tag, x_b in (("R", -0.022 * s), ("L", 0.022 * s)):
            z_b = z_waist_line - 0.006 * s
            yf_b, _, _ = body.torso_draped(z_b, ease_x=0.004 * s, ease_front=0.006 * s, ease_back=0.0, waist_fill=0.0)
            p_sn, n_sn = snap_to_mesh(bottoms_obj, Vector((x_b, yf_b - 0.005 * s, z_b)), offset=0.0014 * s)
            btn = build_button_disc(
                f"{out_stem}_WaistBtn_{b_tag}", p_sn, n_sn,
                radius=0.0080 * s, thickness=0.0042 * s, zone=SUB_BTN_BRONZE,
                outfit_col=outfit_col, mat=mat, bone_names=bone_names, weight_fn=w_hips_only,
                nu=12, taper_val=0.35,
            )
            copy_weights_from(btn, bottoms_obj)

        # 8m-b. Male: 3D Compact Dark Utility Pouch w/ Warm Amber Straps on Left Outer Thigh (exact ref!)
        p_th_l_pos, p_kn_l_pos, _ = leg_bones_by_side["Left"]
        z_pouch_bot = p_th_l_pos.lerp(p_kn_l_pos, 0.56).z
        z_pouch_top = p_th_l_pos.lerp(p_kn_l_pos, 0.28).z
        pouch_rings = []
        pouch_vs = [0.00, 0.14, 0.50, 0.86, 1.00]
        pouch_depths = [0.001 * s, 0.017 * s, 0.021 * s, 0.017 * s, 0.001 * s]
        for v_p, d_p in zip(pouch_vs, pouch_depths):
            z_p = z_pouch_bot + (z_pouch_top - z_pouch_bot) * v_p
            t_l = _clamp01((z_p - p_kn_l_pos.z) / max(0.05, p_th_l_pos.z - p_kn_l_pos.z))
            bc = p_kn_l_pos.lerp(p_th_l_pos, t_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_p)
            ring = []
            for iu in range(10):
                fu = iu / 9.0
                # Centered on outer-front left thigh (`az_leg` around -25°..+25° from pure outer +X)
                ang = math.radians(-30.0 + 60.0 * fu)
                edge_f = _sstep(0.0, 0.18, fu) * _sstep(0.0, 0.18, 1.0 - fu)
                rad_out = rx_l + 0.011 * s + d_p * edge_f
                px = bc.x + math.cos(ang) * rad_out
                py = bc.y + 0.5 * (yf_l + yb_l) + math.sin(ang) * 0.044 * s
                ring.append(Vector((px, py, z_p)))
            pouch_rings.append(ring)
        o_pouch = build_loft_mesh(
            f"{out_stem}_ThighPouch_L", pouch_rings, ZONE_LACE_POUCH, outfit_col, mat,
            bone_names, lambda _c: {"LeftThigh": 1.0}, closed_u=False, taper_val=0.20, v_coords=pouch_vs,
        )
        copy_weights_from(o_pouch, bottoms_obj)

    # -------------------------------------------------------------------------
    # 9. Smart-Casual Footwear (Female Mary Jane Loafers vs. Male Derby Ankle Boots)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_ft = bone_pos(arm, f"{side}Foot")
        k_sh = 1.05 if is_male else 0.96
        if not is_male:
            # Refined low-profile Mary Jane / Loafer silhouette
            shoe_levels = [
                (0.000 * s, 0.038 * s * k_sh, 0.126 * s * k_sh, 0.044 * s * k_sh, 0.00),
                (0.012 * s, 0.047 * s * k_sh, 0.142 * s * k_sh, 0.048 * s * k_sh, 0.14),
                (0.025 * s, 0.048 * s * k_sh, 0.144 * s * k_sh, 0.049 * s * k_sh, 0.28),
                (0.042 * s, 0.045 * s * k_sh, 0.124 * s * k_sh, 0.047 * s * k_sh, 0.48),
                (0.058 * s, 0.041 * s * k_sh, 0.086 * s * k_sh, 0.045 * s * k_sh, 0.72),
                (0.074 * s, 0.038 * s * k_sh, 0.058 * s * k_sh, 0.042 * s * k_sh, 0.90),
                (0.082 * s, 0.036 * s * k_sh, 0.048 * s * k_sh, 0.038 * s * k_sh, 1.00),
            ]
        else:
            # Smart-casual structured Derby ankle boot
            shoe_levels = [
                (0.000 * s, 0.042 * s * k_sh, 0.134 * s * k_sh, 0.047 * s * k_sh, 0.00),
                (0.012 * s, 0.052 * s * k_sh, 0.152 * s * k_sh, 0.053 * s * k_sh, 0.12),
                (0.028 * s, 0.053 * s * k_sh, 0.154 * s * k_sh, 0.054 * s * k_sh, 0.26),
                (0.046 * s, 0.050 * s * k_sh, 0.136 * s * k_sh, 0.052 * s * k_sh, 0.46),
                (0.068 * s, 0.047 * s * k_sh, 0.100 * s * k_sh, 0.050 * s * k_sh, 0.68),
                (0.092 * s, 0.045 * s * k_sh, 0.068 * s * k_sh, 0.048 * s * k_sh, 0.88),
                (0.106 * s, 0.043 * s * k_sh, 0.056 * s * k_sh, 0.045 * s * k_sh, 1.00),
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
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
                if is_male and v_uv > 0.82 and cf > 0.50:
                    z_cur += 0.010 * s * ((cf - 0.50) / 0.50)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            shoe_rings.append(ring)
            shoe_vs.append(v_uv)

        build_loft_mesh(
            f"{out_stem}_Shoe_{side}", shoe_rings, ZONE_SHOE, outfit_col, mat,
            bone_names, lambda _c, sn=side: {f"{sn}Foot": 1.0}, closed_u=True, taper_val=0.0,
            v_coords=shoe_vs, cap_bottom=True,
        )

    # -------------------------------------------------------------------------
    # 10. Built-in Geometry & Weight Symmetry Self-Audits
    # -------------------------------------------------------------------------
    def _audit_lr_weights(obj: bpy.types.Object, left_bone: str, right_bone: str) -> tuple[int, int]:
        lvg = obj.vertex_groups.get(left_bone)
        rvg = obj.vertex_groups.get(right_bone)
        if lvg is None or rvg is None:
            return (0, 0)
        l_cnt = sum(1 for v in obj.data.vertices if any(g.group == lvg.index and g.weight > 0.25 for g in v.groups))
        r_cnt = sum(1 for v in obj.data.vertices if any(g.group == rvg.index and g.weight > 0.25 for g in v.groups))
        if l_cnt == 0 or l_cnt != r_cnt:
            raise RuntimeError(f"Weight symmetry failure on {obj.name} ({left_bone}={l_cnt}, {right_bone}={r_cnt})")
        return (l_cnt, r_cnt)

    slv_l, slv_r = _audit_lr_weights(cardigan_obj, "LeftArm", "RightArm")
    leg_l, leg_r = _audit_lr_weights(bottoms_obj, "LeftThigh", "RightThigh")

    # Audit 0 outer-cardigan intrusion into the inner neckline cylinder (r < nk_r * 1.12 above sh_z + 0.015*s)
    neck_intrusion = sum(
        1 for v in cardigan_obj.data.vertices
        if v.co.z > sh_z + 0.015 * s and math.hypot(v.co.x, v.co.y) < nk_r * 1.12
    )
    if neck_intrusion > 0:
        raise RuntimeError(f"{cardigan_obj.name}: {neck_intrusion} vertices intrude into inner neckline!")

    # Audit 0 poke-through of BottomsWhole & InnerTop outside CardiganWhole's covered side/back shell!
    # Check outer-ring radial envelope at matching Z for covered azimuths (|az| > 46 deg)
    def _audit_covered_poke(inner_obj: bpy.types.Object) -> int:
        pokes = 0
        for v in inner_obj.data.vertices:
            z_v = v.co.z
            if z_v < z_card_hem + 0.01 * s or z_v > sh_z - 0.01 * s:
                continue
            az_v = math.atan2(v.co.x, -v.co.y)  # 0 = front (-Y), +-pi/2 = side, +-pi = back
            if abs(az_v) < math.radians(48.0):
                continue  # inside open front window
            # Find surrounding outer_rings by Z
            r_v = math.hypot(v.co.x, v.co.y)
            best_iv = min(range(len(outer_rings)), key=lambda idx: abs(outer_rings[idx][20].z - z_v))
            ring_c = outer_rings[best_iv]
            # Find nearest azimuth vertex on outer_rings[best_iv]
            best_pt = min(ring_c, key=lambda p: abs(math.atan2(p.x, -p.y) - az_v))
            r_c = math.hypot(best_pt.x, best_pt.y)
            if r_v > r_c - 0.001 * s:
                pokes += 1
        return pokes

    bot_pokes = _audit_covered_poke(bottoms_obj)
    top_pokes = _audit_covered_poke(inner_top_obj)
    if bot_pokes > 0 or top_pokes > 0:
        raise RuntimeError(f"{out_stem}: covered poke-through detected! bottoms={bot_pokes}, inner_top={top_pokes}")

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
        "audit": {
            "sleeveArmWeightsLR": [slv_l, slv_r],
            "bottomsThighWeightsLR": [leg_l, leg_r],
            "neckIntrusion": neck_intrusion,
            "coveredPokes": {"bottoms": bot_pokes, "innerTop": top_pokes},
        },
    }


def main() -> None:
    results = [
        build_serene_sky_body("woman", "coral-navy"),
        build_serene_sky_body("man", "coral-navy-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "coral-navy", "built": results}))


if __name__ == "__main__":
    main()
