"""Dedicated Phase 2 High-Craft Authoring Script: Charcoal Suit (slot: `charcoal-suit`, v1).

Preserves the unmistakable in-game `Charcoal suit` color palette & business-tailored identity
(matte charcoal-slate wool blazer & matching pressed trousers, crisp white dress shirt & collar,
signature steel-cobalt blue necktie & matching left-chest pocket square, crisp white shirt cuff
peeks, and sleek dark charcoal-obsidian leather Oxford dress shoes) while upgrading tailoring to
HoYoverse Phase 2 quality:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/charcoal-suit.blend`
                               + `blender/anime-people/outfits/charcoal-suit_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/charcoal-suit-man.blend`
                               + `blender/anime-people/outfits/charcoal-suit-man_atlas.png`

Enforces all 6 Phase 2 Acceptance Criteria:
  1. `AnimeBodyProfile` anatomical S-curve with ribcage strictly narrower than `LeftArm.x`.
  2. Continuous welded manifold `BlazerWhole` (`build_welded_top_with_sleeves`, 24-vert armholes)
     and bifurcated `BottomsWhole` (`build_welded_bottoms`, `n_pw=24, M=12, K=11`), with C-backed
     `bm.verts.layers.int` region tags and asserted `Left == Right > 0` limb bone symmetry.
  3. Concentric tailored suit sleeves + 3-ring rounded anime deltoid shoulders + `2.8 cm` forearm
     tuck inside white dress shirt cuff peeks + `-1.4 cm` trouser/sock ankle tuck at `100% Foot`.
  4. Explicit covered-bone culling on `BaseSkin` keeping `Head` and all 10 articulated fingers
     intact; single `36`-seg `NeckSkin` capped at `0.88 Head`; compact `48`-seg `InnerShirt`
     strictly inside the blazer V-opening/collar (`0` intrusion / `0` back or armpit poke);
     double-walled open blazer V-front + 3D notched lapels & collar with single-color matte
     charcoal-slate interiors (`OutlineTaper = 1.0`).
  5. Trim front thigh ease (`ef = 0.005..0.009 * s`), dense `~1.8 cm` upper-hip rings, C1
     `Hips -> Thigh` blend with shared `lat_eff` across `z_crotch`, and surface-snapped 3D
     necktie, buttons, pocket welt/square, hip flaps, and belt (`closest_point_on_mesh` +
     `DATA_TRANSFER` `POLYINTERP_NEAREST`).
  6. `2048x2048` HoYoverse soft-cloth cel atlas via `anime_cloth.py` (worsteds wool-twill
     micro-weave using `np.maximum(0.0, sin(...))` for zero NaNs, crisp pressed trouser creases,
     cel drape folds, diagonal silk tie weave, and polished dark Oxford leather).

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_charcoal_suit.py
Then inspect & export:
  npm run blender:inspect -- blender/anime-people/outfits/charcoal-suit.blend
  npm run blender:inspect -- blender/anime-people/outfits/charcoal-suit-man.blend
  npm run blender:export-outfit -- --outfit charcoal-suit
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
    # Matte tailored charcoal-slate worsted wool blazer (lifted charcoal, never flat plastic black!)
    "blazer_lit": hex_rgb("#5A5E6A"),
    "blazer_mid": hex_rgb("#454953"),
    "blazer_shd": hex_rgb("#30333C"),
    "blazer_ink": hex_rgb("#1A1C22"),
    "blazer_in": hex_rgb("#262830"),
    "blazer_stitch": hex_rgb("#686D7B"),
    # Tailored charcoal-slate suit trousers (cohesive slightly deeper charcoal matching ref!)
    "trouser_lit": hex_rgb("#4B4F5B"),
    "trouser_mid": hex_rgb("#373A44"),
    "trouser_shd": hex_rgb("#24262E"),
    "trouser_ink": hex_rgb("#14151B"),
    # Crisp white poplin dress shirt & cuffs
    "shirt_lit": hex_rgb("#F7F9FC"),
    "shirt_mid": hex_rgb("#EBF0F6"),
    "shirt_shd": hex_rgb("#CDD5E2"),
    "shirt_ink": hex_rgb("#5E6675"),
    # Signature steel-cobalt blue silk necktie & matching pocket square (charcoal-suit hallmark!)
    "tie_lit": hex_rgb("#5296CC"),
    "tie_mid": hex_rgb("#2E6FA3"),
    "tie_shd": hex_rgb("#1D4C75"),
    "tie_ink": hex_rgb("#102942"),
    "tie_stripe": hex_rgb("#73B0E0"),
    # Dark polished horn suit buttons (clear refined contrast against charcoal wool!)
    "btn_mid": hex_rgb("#3C3844"),
    "btn_hi": hex_rgb("#7C778A"),
    "btn_ink": hex_rgb("#111015"),
    # Tailored black leather belt & brushed gunmetal-silver buckle
    "belt_mid": hex_rgb("#222026"),
    "belt_lit": hex_rgb("#3A3740"),
    "belt_ink": hex_rgb("#111014"),
    "metal_lit": hex_rgb("#CFD5E0"),
    "metal_mid": hex_rgb("#959CAB"),
    "metal_shd": hex_rgb("#525866"),
    # Dark dress sock bridge
    "sock_mid": hex_rgb("#23252D"),
    "sock_shd": hex_rgb("#16181E"),
    # Sleek dark charcoal-obsidian leather Oxford dress shoes
    "oxford_lit": hex_rgb("#423E48"),
    "oxford_mid": hex_rgb("#2B2830"),
    "oxford_shd": hex_rgb("#1B191F"),
    "oxford_sole": hex_rgb("#131216"),
    "oxford_welt": hex_rgb("#362F2D"),
    "oxford_ink": hex_rgb("#0D0C10"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Every zone is strictly disjoint with clean gutter spacing!
ZONE_BLAZER = ((0.00, 1.00), (0.64, 1.00))
ZONE_LAPEL = ((0.00, 0.36), (0.54, 0.64))
ZONE_BLAZER_IN = ((0.36, 0.48), (0.54, 0.64))
ZONE_SHIRT = ((0.48, 0.66), (0.54, 0.64))
ZONE_TIE = ((0.66, 0.78), (0.54, 0.64))
ZONE_ACCENT = ((0.78, 0.88), (0.54, 0.64))
ZONE_BTN = ((0.785, 0.875), (0.544, 0.584))
ZONE_POCKETSQUARE = ((0.785, 0.875), (0.596, 0.636))
ZONE_NECK_SKIN = ((0.88, 1.00), (0.54, 0.64))
ZONE_SLEEVE = ((0.00, 1.00), (0.34, 0.54))
ZONE_PELVIS = ((0.00, 1.00), (0.25, 0.34))
ZONE_BOTTOM = ((0.00, 1.00), (0.08, 0.25))
ZONE_BELT = ((0.00, 0.22), (0.00, 0.08))
ZONE_BELT_STRAP = ((0.005, 0.130), (0.006, 0.074))
ZONE_BELT_BUCKLE = ((0.142, 0.215), (0.006, 0.074))
ZONE_SOCK = ((0.22, 0.44), (0.00, 0.08))
ZONE_SHOE = ((0.44, 1.00), (0.00, 0.08))


# -----------------------------------------------------------------------------
# Vectorized Anti-Aliased SDF & Worsted Wool Suiting Helpers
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


def apply_worsted_wool_weave(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.017,
    freq_u: float = 210.0,
    freq_v: float = 190.0,
    seed: int = 13,
) -> None:
    """Fine diagonal worsted-wool suiting twill + subtle heather depth (zero NaNs via np.maximum)."""
    diag1 = np.maximum(0.0, np.sin((u * freq_u + v * freq_v * 0.65) * math.pi * 2.0)) ** 1.35 - 0.32
    diag2 = np.maximum(0.0, np.sin((u * freq_u * 0.5 - v * freq_v * 0.35) * math.pi * 2.0)) - 0.32
    mottle = (
        0.55 * np.sin(u * 15.0 * math.pi * 2.0 + seed) * np.cos(v * 13.0 * math.pi * 2.0 + seed * 0.7)
        + 0.45 * np.sin((u * 33.0 + v * 29.0) * math.pi * 2.0 + seed * 1.4)
    )
    delta = ((diag1 * 0.62 + diag2 * 0.38) * strength + mottle * (strength * 0.55))[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Charcoal Suit Soft-Cloth Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_charcoal_suit_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Charcoal Suit tailored worsted-wool cel atlas."""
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

    # Pre-fill right half with neutral dark charcoal so inter-zone gutters never bleed bright white!
    canvas[:, half:, :3] = PAL["blazer_in"]
    canvas[:, half:, 3] = 1.0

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
    # ZONE A: Tailored Charcoal-Slate Suit Blazer Torso
    # u=0.50 FRONT CENTER, u=0.25 char-R/viewer-L, u=0.75 char-L/viewer-R, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BLAZER)
    sub[..., :3] = PAL["blazer_mid"]
    sub[..., 3] = 1.0

    # 1. Broad soft worsted-wool form shading (lifted upper chest/shoulder sheen + underarm/side depth)
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.35, 0.88, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_sheen * 0.54, back_sheen * 0.42), PAL["blazer_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.04, 0.22, v)
    blend_rgb(sub, side_ao * 0.55, PAL["blazer_shd"])

    # Soft waist cinch shading right around the tailored button stance (v ~ 0.24..0.44)
    waist_band = np.exp(-((v - 0.34) / 0.14) ** 2) * (1.0 - smoothstep(0.06, 0.26, np.abs(u - 0.50)))
    blend_rgb(sub, waist_band * 0.22, PAL["blazer_shd"])

    # 2. Tailored suit construction seams (front princess/waist darts, center front placket, back center vent!)
    # Front single-breasted overlap edge line below button 1 (u = 0.50, v in [0.04..0.46])
    paint_seam_line(sub, u, v, (0.500, 0.48), (0.500, 0.28), (0.500, 0.04),
                    width=0.0028, ink_rgb=PAL["blazer_ink"], ink_strength=0.82)
    # Subtle horizontal buttonhole stitch ticks at the two button positions
    for bv in (0.405, 0.235):
        d_bh = _sd_segment(u, v, 0.484, bv, 0.504, bv)
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0055, d_bh)) * 0.75, PAL["blazer_ink"])

    # Front tailored vertical princess / waist dart seams (refined, subtle tailored tailoring!)
    paint_seam_line(sub, u, v, (0.382, 0.72), (0.392, 0.40), (0.388, 0.06),
                    width=0.0018, ink_rgb=PAL["blazer_ink"], ink_strength=0.45)
    paint_seam_line(sub, u, v, (0.618, 0.72), (0.608, 0.40), (0.612, 0.06),
                    width=0.0018, ink_rgb=PAL["blazer_ink"], ink_strength=0.45)
    # Side panel seams under armpits
    paint_seam_line(sub, u, v, (0.295, 0.65), (0.292, 0.36), (0.295, 0.04),
                    width=0.0016, ink_rgb=PAL["blazer_ink"], ink_strength=0.38)
    paint_seam_line(sub, u, v, (0.705, 0.65), (0.708, 0.36), (0.705, 0.04),
                    width=0.0016, ink_rgb=PAL["blazer_ink"], ink_strength=0.38)

    # Back center tailored seam + crisp back center blazer vent (v in [0.00..0.28] at u ~ 0.0 / 1.0)
    paint_seam_line(sub, u, v, (0.004, 0.94), (0.004, 0.52), (0.004, 0.02),
                    width=0.0022, ink_rgb=PAL["blazer_ink"], ink_strength=0.58)
    # Subtle back vent overlap shadow on one side of center back
    vent_shd = (1.0 - smoothstep(0.002, 0.018, u)) * (1.0 - smoothstep(0.24, 0.30, v))
    blend_rgb(sub, vent_shd * 0.36, PAL["blazer_shd"])
    # Back princess/tailored side-back seams (refined subtle tailoring!)
    paint_seam_line(sub, u, v, (0.125, 0.80), (0.115, 0.44), (0.122, 0.04),
                    width=0.0018, ink_rgb=PAL["blazer_ink"], ink_strength=0.40)
    paint_seam_line(sub, u, v, (0.875, 0.80), (0.885, 0.44), (0.878, 0.04),
                    width=0.0018, ink_rgb=PAL["blazer_ink"], ink_strength=0.40)

    # Subtle contact AO shadow right under 3D hip flaps & chest welt pocket
    for u_p in (0.375, 0.625):
        d_fl = _sd_box(u, v, u_p, 0.19, 0.056, 0.016, r=0.004)
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.012, d_fl)) * 0.30, PAL["blazer_shd"])
    d_cw = _sd_box(u, v, 0.605, 0.625, 0.040, 0.012, r=0.003)
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.010, d_cw)) * 0.30, PAL["blazer_shd"])

    # 3. HOYOVERSE TAILORED BLAZER CEL FOLDS (soft organic wool drape — never a harsh geometric X!)
    paint_cel_fold(sub, u, v, (0.478, 0.42), (0.410, 0.44), (0.335, 0.50),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.30, highlight_strength=0.22, ink_strength=0.34,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.74, 0.74, 0.80), highlight_tint=(1.12, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.522, 0.42), (0.590, 0.44), (0.665, 0.50),
                   shadow_width=0.018, highlight_width=0.014, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.30, highlight_strength=0.22, ink_strength=0.34,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.74, 0.74, 0.80), highlight_tint=(1.12, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.476, 0.36), (0.418, 0.34), (0.352, 0.29),
                   shadow_width=0.016, highlight_width=0.012, ink_width=0.0016,
                   shadow_side=1.0, shadow_strength=0.26, highlight_strength=0.18, ink_strength=0.30,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.76, 0.76, 0.82), highlight_tint=(1.11, 1.11, 1.14))
    paint_cel_fold(sub, u, v, (0.524, 0.36), (0.582, 0.34), (0.648, 0.29),
                   shadow_width=0.016, highlight_width=0.012, ink_width=0.0016,
                   shadow_side=-1.0, shadow_strength=0.26, highlight_strength=0.18, ink_strength=0.30,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.76, 0.76, 0.82), highlight_tint=(1.11, 1.11, 1.14))
    # Subtle back shoulder-blade & lumbar drape creases
    paint_cel_fold(sub, u, v, (0.210, 0.66), (0.160, 0.54), (0.105, 0.42),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.55,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.14, 1.14, 1.17))
    paint_cel_fold(sub, u, v, (0.790, 0.66), (0.840, 0.54), (0.895, 0.42),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.55,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.14, 1.14, 1.17))
    paint_cel_fold(sub, u, v, (0.04, 0.30), (0.11, 0.26), (0.19, 0.31),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.50,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.16))
    paint_cel_fold(sub, u, v, (0.96, 0.30), (0.89, 0.26), (0.81, 0.31),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.50,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.16))

    # Crisp tailored bottom blazer hem edge + subtle pick-stitching
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.88, PAL["blazer_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(v - 0.032))) * 0.32, PAL["blazer_stitch"])

    apply_worsted_wool_weave(sub, u, v, strength=0.018, freq_u=210.0, freq_v=180.0, seed=11)

    # =========================================================================
    # ZONE B1: 3D Notched Lapels, Collar & Hip Flaps (Outer v=[0..0.82], Single-Color Inner v=[0.85..1.00])
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LAPEL)
    sub[..., :3] = PAL["blazer_mid"]
    sub[..., 3] = 1.0
    in_outer = 1.0 - smoothstep(0.81, 0.84, v)
    # Crisp lifted satin-wool sheen along lapel face so 3D notched lapels pop cleanly against chest!
    blend_rgb(sub, smoothstep(0.16, 0.72, v) * in_outer * 0.72, PAL["blazer_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.16, v)) * in_outer * 0.35, PAL["blazer_shd"])
    # Crisp tailored lapel outer-edge pick-stitching & dark border line
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, np.abs(v - 0.75))) * in_outer * 0.42, PAL["blazer_stitch"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.018, np.abs(v - 0.79))) * in_outer * 0.65, PAL["blazer_ink"])
    apply_worsted_wool_weave(sub, u, v, strength=0.014, freq_u=85.0, freq_v=65.0, seed=21)
    # Clean single-color matte charcoal interior wall (v >= 0.84, zero patterns!)
    blend_rgb(sub, smoothstep(0.83, 0.86, v), PAL["blazer_in"])

    # =========================================================================
    # ZONE B2: Pure Single-Color Blazer Interior Facing (OutlineTaper = 1.0)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BLAZER_IN)
    sub[..., :3] = PAL["blazer_in"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE B3: Crisp White Poplin Dress Shirt, Collar & Cuffs
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHIRT)
    sub[..., :3] = PAL["shirt_mid"]
    sub[..., 3] = 1.0
    # Crisp luminous white poplin front sheen + subtle blue-grey collar fold shadow
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.50))) * smoothstep(0.25, 0.85, v) * 0.55, PAL["shirt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * 0.38, PAL["shirt_shd"])
    # Subtle dress shirt center placket vertical edge lines (u ~ 0.47 & 0.53)
    for pu in (0.468, 0.532):
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(u - pu))) * smoothstep(0.06, 0.78, v) * 0.42, PAL["shirt_ink"])
    # Fine cotton poplin micro-weave
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=90.0, weave_freq_v=80.0, fleece_mottle=0.006, seed=31)

    # =========================================================================
    # ZONE B4: Signature Steel-Cobalt Blue Silk Necktie (Diagonal Regimental Twill!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TIE)
    sub[..., :3] = PAL["tie_mid"]
    sub[..., 3] = 1.0
    # Luminous center silk highlight + darker side edges for 3D silk volume
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * 0.52, PAL["tie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * 0.65, PAL["tie_shd"])
    # Crisp subtle diagonal silk-twill micro-ribbing (classic tailored executive necktie!)
    silk_diag = np.maximum(0.0, np.sin((u * 12.0 + v * 28.0) * math.pi * 2.0))
    blend_rgb(sub, smoothstep(0.75, 0.96, silk_diag) * 0.22, PAL["tie_stripe"])
    # Subtle Windsor knot dimple shadow near top center (v ~ 0.72..0.88)
    dimple = np.exp(-((u - 0.50) / 0.11) ** 2) * np.exp(-((v - 0.80) / 0.10) ** 2)
    blend_rgb(sub, dimple * 0.55, PAL["tie_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.minimum(u, 1.0 - u))) * 0.70, PAL["tie_ink"])

    # =========================================================================
    # ZONE B5: Dark Horn Suit Buttons (Lower) + Steel-Blue Silk Pocket Square (Upper)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BTN)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    r_btn = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.28, 0.42, r_btn)) * smoothstep(0.15, 0.32, r_btn) * 0.55, PAL["btn_hi"])
    blend_rgb(sub, smoothstep(0.38, 0.48, r_btn) * 0.85, PAL["btn_ink"])
    # Tiny 4-hole center stitch cross
    d_cross = np.minimum(_sd_segment(u, v, 0.42, 0.42, 0.58, 0.58), _sd_segment(u, v, 0.42, 0.58, 0.58, 0.42))
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.035, d_cross)) * 0.70, PAL["blazer_stitch"])

    sub, u, v = zone_slice(ZONE_POCKETSQUARE)
    sub[..., :3] = PAL["tie_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.42, 0.92, v) * 0.62, PAL["tie_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.35, v)) * 0.55, PAL["tie_shd"])
    # Crisp crisp folded pocket-square edge line near top
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.038, np.abs(v - 0.82))) * 0.50, PAL["tie_stripe"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, 1.0 - v)) * 0.72, PAL["tie_ink"])

    # =========================================================================
    # ZONE B6: Bare Anime Neck Skin (Median Bright Alpha=1.0 Cheek Sample)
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
    # ZONE C: Tailored Suit Sleeves (u=0.50 OUTER ARM, v=0.00 CUFF -> v=1.00 SHOULDER)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["blazer_mid"]
    sub[..., 3] = 1.0

    # Broad tailored wool sheen along outer/front sleeve + soft inner-arm shadow
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.14, 0.86, v)
    blend_rgb(sub, outer_hi * 0.50, PAL["blazer_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.56, PAL["blazer_shd"])

    # Tailored two-piece suit sleeve under-seam & outer-back cuff vent slit + 3 horn cuff buttons!
    paint_seam_line(sub, u, v, (0.01, 0.96), (0.01, 0.50), (0.01, 0.04),
                    width=0.0030, ink_rgb=PAL["blazer_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.37, 0.24), (0.37, 0.14), (0.37, 0.04),
                    width=0.0032, ink_rgb=PAL["blazer_ink"], ink_strength=0.78)
    for bv in (0.082, 0.128, 0.174):
        r_cb = np.sqrt(((u - 0.405) / 0.016) ** 2 + ((v - bv) / 0.016) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, r_cb), PAL["btn_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.35, 0.72, r_cb)) * 0.45, PAL["btn_hi"])

    # Soft tailored elbow compression cel creases (natural suit wool folds!)
    paint_cel_fold(sub, u, v, (0.08, 0.58), (0.21, 0.54), (0.35, 0.49),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.60,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.17))
    paint_cel_fold(sub, u, v, (0.92, 0.58), (0.79, 0.54), (0.65, 0.49),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.30, ink_strength=0.60,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.70, 0.70, 0.76), highlight_tint=(1.14, 1.14, 1.17))
    paint_cel_fold(sub, u, v, (0.18, 0.36), (0.30, 0.30), (0.42, 0.24),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.12, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.82, 0.36), (0.70, 0.30), (0.58, 0.24),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.48,
                   ink_rgb=PAL["blazer_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.12, 1.12, 1.15))

    # Crisp cuff hem edge & single-color dark inner cuff return (v < 0.042)
    blend_rgb(sub, 1.0 - smoothstep(0.038, 0.048, v), PAL["blazer_in"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.048))) * 0.88, PAL["blazer_ink"])

    apply_worsted_wool_weave(sub, u, v, strength=0.016, freq_u=150.0, freq_v=130.0, seed=41)

    # =========================================================================
    # ZONE D1: Tailored Suit Trousers Pelvis (u=0.50 FRONT CENTER, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["trouser_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["trouser_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.32, PAL["trouser_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.34, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["trouser_shd"])

    # Tailored fly seam, slanted hip pockets, and soft crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.52), (0.50, 0.12),
                    width=0.0032, ink_rgb=PAL["trouser_ink"], ink_strength=0.80)
    paint_seam_line(sub, u, v, (0.375, 0.88), (0.352, 0.62), (0.340, 0.32),
                    width=0.0030, ink_rgb=PAL["trouser_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.625, 0.88), (0.648, 0.62), (0.660, 0.32),
                    width=0.0030, ink_rgb=PAL["trouser_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.35, 0.52),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.54,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.65, 0.52),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.34, ink_strength=0.54,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.66, 0.66, 0.72), highlight_tint=(1.18, 1.18, 1.22))
    # Outer trouser side seam lines at u = 0.25 & u = 0.75 (continuous with leg outer seam u = 0.50!)
    for u_hip in (0.25, 0.75):
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.007, np.abs(u - u_hip))) * 0.68, PAL["trouser_ink"])
    # Back center seam + under-seat subtle creases
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0030, ink_rgb=PAL["trouser_ink"], ink_strength=0.72)
    paint_cel_fold(sub, u, v, (0.02, 0.24), (0.09, 0.34), (0.17, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.65,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.18, 1.18, 1.22))
    paint_cel_fold(sub, u, v, (0.98, 0.24), (0.91, 0.34), (0.83, 0.44),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.65,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.64, 0.64, 0.70), highlight_tint=(1.18, 1.18, 1.22))

    apply_worsted_wool_weave(sub, u, v, strength=0.020, freq_u=165.0, freq_v=80.0, seed=53)

    # =========================================================================
    # ZONE D2: Tailored Pressed-Crease Charcoal Suit Trouser Legs
    # u=0.50 OUTER SEAM, u=0.75 FRONT CREASE, u=0.25 BACK CREASE, u=0/1 INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["trouser_mid"]
    sub[..., 3] = 1.0

    # Broad tailored matte-wool form lighting
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, PAL["trouser_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.06, 0.92, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.88, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), PAL["trouser_lit"])

    # Outer tailored side seam (u=0.50) & inner inseam (u=0/1)
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.007, np.abs(u - 0.50))) * 0.68, PAL["trouser_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.74, PAL["trouser_ink"])

    # SIGNATURE TAILORED PRESSED FRONT & BACK TROUSER CREASES (sharp architectural suit crease!)
    # Front pressed crease at u = 0.75 (crisp lifted highlight edge + thin soft cel shadow flank)
    f_crease_hi = (1.0 - smoothstep(0.005, 0.022, np.abs(u - 0.742))) * smoothstep(0.05, 0.94, v)
    f_crease_sh = (1.0 - smoothstep(0.004, 0.020, np.abs(u - 0.764))) * smoothstep(0.05, 0.94, v)
    blend_rgb(sub, f_crease_hi * 0.42, PAL["trouser_lit"])
    blend_rgb(sub, f_crease_sh * 0.36, PAL["trouser_shd"])
    # Subtle back pressed crease at u = 0.25
    b_crease_hi = (1.0 - smoothstep(0.006, 0.022, np.abs(u - 0.258))) * smoothstep(0.08, 0.88, v)
    b_crease_sh = (1.0 - smoothstep(0.005, 0.020, np.abs(u - 0.238))) * smoothstep(0.08, 0.88, v)
    blend_rgb(sub, b_crease_hi * 0.28, PAL["trouser_lit"])
    blend_rgb(sub, b_crease_sh * 0.26, PAL["trouser_shd"])

    # Natural tailored trouser drape folds (upper inner thigh, knee break, lower ankle trouser break!)
    paint_cel_fold(sub, u, v, (0.95, 0.88), (0.84, 0.81), (0.71, 0.74),
                   shadow_width=0.036, highlight_width=0.028, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.16, 1.16, 1.20))
    # Subtle knee compression creases (soft diagonal organic folds, never harsh horizontal bars!)
    paint_cel_fold(sub, u, v, (0.89, 0.53), (0.79, 0.50), (0.68, 0.48),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.30, highlight_strength=0.22, ink_strength=0.34,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.74, 0.74, 0.80), highlight_tint=(1.13, 1.13, 1.16))
    paint_cel_fold(sub, u, v, (0.14, 0.53), (0.25, 0.49), (0.37, 0.51),
                   shadow_width=0.026, highlight_width=0.018, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.18, ink_strength=0.30,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.75, 0.75, 0.80), highlight_tint=(1.12, 1.12, 1.15))
    # Subtle classic tailored half-break crease just above the Oxford shoe vamp (v ~ 0.08..0.16)
    paint_cel_fold(sub, u, v, (0.60, 0.14), (0.75, 0.11), (0.90, 0.14),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.52,
                   ink_rgb=PAL["trouser_ink"], shadow_tint=(0.68, 0.68, 0.74), highlight_tint=(1.16, 1.16, 1.20))

    # Crisp trouser bottom hem edge
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, v)) * 0.85, PAL["trouser_ink"])
    apply_worsted_wool_weave(sub, u, v, strength=0.022, freq_u=160.0, freq_v=190.0, seed=61)

    # =========================================================================
    # ZONE E1: Tailored Leather Belt & Brushed Gunmetal-Silver Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT_STRAP)
    sub[..., :3] = PAL["belt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.30, 0.78, v) * 0.45, PAL["belt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, np.minimum(v, 1.0 - v))) * 0.80, PAL["belt_ink"])

    sub, u, v = zone_slice(ZONE_BELT_BUCKLE)
    sub[..., :3] = PAL["metal_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.85, v) * 0.65, PAL["metal_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, v)) * 0.55, PAL["metal_shd"])

    # =========================================================================
    # ZONE E2: Dark Dress Sock Bridge
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_rib) * 0.45, PAL["sock_shd"])

    # =========================================================================
    # ZONE E3: Sleek Dark Charcoal-Obsidian Leather Oxford Dress Shoes
    # u=0.50 TOE/VAMP FRONT, u=0.25/0.75 SIDES, u=0/1 HEEL, v=0 SOLE -> v=1 COLLAR
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["oxford_mid"]
    sub[..., 3] = 1.0
    # Soft polished calfskin leather highlight across toe box & vamp
    vamp_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.74, v)
    blend_rgb(sub, vamp_hi * 0.62, PAL["oxford_lit"])
    heel_shd = (1.0 - smoothstep(0.06, 0.22, np.minimum(u, 1.0 - u))) * smoothstep(0.22, 0.85, v)
    blend_rgb(sub, heel_shd * 0.45, PAL["oxford_shd"])
    # Sleek dark leather sole & stacked dress heel + subtle stitched welt seam
    blend_rgb(sub, 1.0 - smoothstep(0.20, 0.23, v), PAL["oxford_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - 0.235))) * 0.85, PAL["oxford_welt"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.215))) * 0.90, PAL["oxford_ink"])
    # Classic Oxford cap-toe seam across toe front (u in [0.32..0.68], v ~ 0.42)
    cap_seam = _sd_segment(u, v, 0.31, 0.42, 0.69, 0.42)
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, cap_seam)) * 0.85, PAL["oxford_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, _sd_segment(u, v, 0.33, 0.445, 0.67, 0.445))) * 0.35, PAL["oxford_lit"])
    # Closed-lacing Oxford quarters seam sweeping back from vamp
    for sgn_q in (-1.0, 1.0):
        d_q = _sd_segment(u, v, 0.50 + sgn_q * 0.11, 0.52, 0.50 + sgn_q * 0.28, 0.26)
        blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, d_q)) * 0.82, PAL["oxford_ink"])
    # Crisp Oxford lacing slit & dark waxed laces (v in [0.54..0.82])
    lacing_zone = (1.0 - smoothstep(0.085, 0.105, np.abs(u - 0.50))) * smoothstep(0.50, 0.54, v) * (1.0 - smoothstep(0.84, 0.88, v))
    blend_rgb(sub, lacing_zone * 0.55, PAL["oxford_shd"])
    for lv in (0.58, 0.65, 0.72, 0.79):
        dl = _sd_segment(u, v, 0.43, lv, 0.57, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, dl)) * 0.92, PAL["oxford_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, _sd_segment(u, v, 0.44, lv + 0.012, 0.56, lv + 0.012))) * 0.30, PAL["oxford_lit"])
    # Crisp ankle collar rim
    blend_rgb(sub, smoothstep(0.86, 0.92, v) * 0.55, PAL["oxford_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, 1.0 - v)) * 0.85, PAL["oxford_ink"])

    # Verify zero NaNs anywhere in the 2048x2048 atlas!
    if not np.all(np.isfinite(canvas)):
        raise RuntimeError(f"{out_path.name}: atlas contains non-finite (NaN/Inf) pixels!")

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
# Clean 3D Geometry + Surface-Snapping + Audit Helpers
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
    taper_per_ring: list[float] | None = None,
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
    if taper_per_ring is None:
        taper_per_ring = [taper_val] * nv

    for iv in range(nv - 1):
        v0 = v_coords[iv]
        v1 = v_coords[iv + 1]
        tp0 = taper_per_ring[iv]
        tp1 = taper_per_ring[iv + 1]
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
            tps = (tp0, tp0, tp1, tp1)
            for loop, uv, tp in zip(f.loops, uvs, tps):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - tp)

    if cap_bottom and closed_u:
        c_pos = sum(rings_pts[0], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[0][niu], verts[0][iu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.02, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_per_ring[0])

    if cap_top and closed_u:
        c_pos = sum(rings_pts[-1], Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            f = bm.faces.new((verts[-1][iu], verts[-1][niu], vc))
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5, 0.98, zone)
                loop[taper_layer].uv = (1.0, 1.0 - taper_per_ring[-1])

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
    taper_val: float = 0.16,
) -> bpy.types.Object:
    """Build a crisp closed beveled 8-sided flat silk ribbon/tie strip along a 3D spine."""
    rings = []
    n = len(spine)
    for i, (pt, hw, ht) in enumerate(zip(spine, half_widths, half_thicks)):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        nrm_f = Vector((0.0, -1.0, 0.0))
        side_ax = tang.cross(nrm_f)
        if side_ax.length_squared < 1e-6:
            side_ax = Vector((1.0, 0.0, 0.0))
        else:
            side_ax.normalize()
        fwd_ax = side_ax.cross(tang).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax
        # Crisp octagonal silk tie cross-section (flat front face, gentle bevel, clean back!)
        prof = [
            (-1.00, 0.00),
            (-0.78, 0.72),
            (0.00,  1.00),
            (0.78,  0.72),
            (1.00,  0.00),
            (0.78, -0.72),
            (0.00, -1.00),
            (-0.78, -0.72),
        ]
        rings.append([pt + side_ax * (px * hw) + fwd_ax * (py * ht) for px, py in prof])
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=taper_val, cap_bottom=True, cap_top=True,
    )


def build_button_disc(
    name: str,
    center: Vector,
    normal: Vector,
    radius: float,
    thick: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    nu: int = 12,
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a crisp flat-domed suit button oriented flush to the garment surface normal."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.92 else Vector((1.0, 0.0, 0.0))
    u_ax = ref.cross(n_ax).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    ring_specs = [
        (-thick * 0.25, radius * 0.96, 0.00),
        (thick * 0.45,  radius * 1.00, 0.42),
        (thick * 0.85,  radius * 0.86, 0.75),
        (thick * 1.00,  radius * 0.45, 0.92),
    ]
    rings = []
    for dz, r, _ in ring_specs:
        ring = []
        for iu in range(nu):
            a = 2.0 * math.pi * iu / float(nu)
            p = center + u_ax * (math.cos(a) * r) + v_ax * (math.sin(a) * r) + n_ax * dz
            ring.append(bm.verts.new(p))
        rings.append(ring)

    def btn_uv(ca: float, sa: float, r_frac: float) -> tuple[float, float]:
        return zone_uv(0.5 + 0.46 * r_frac * ca, 0.5 + 0.46 * r_frac * sa, zone)

    r_fracs = [0.96, 1.00, 0.84, 0.44]
    for iv in range(len(rings) - 1):
        for iu in range(nu):
            niu = (iu + 1) % nu
            a0 = 2.0 * math.pi * iu / float(nu)
            a1 = 2.0 * math.pi * niu / float(nu)
            f = bm.faces.new((rings[iv][iu], rings[iv][niu], rings[iv + 1][niu], rings[iv + 1][iu]))
            uvs = (
                btn_uv(math.cos(a0), math.sin(a0), r_fracs[iv]),
                btn_uv(math.cos(a1), math.sin(a1), r_fracs[iv]),
                btn_uv(math.cos(a1), math.sin(a1), r_fracs[iv + 1]),
                btn_uv(math.cos(a0), math.sin(a0), r_fracs[iv + 1]),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    vc_top = bm.verts.new(center + n_ax * (thick * 1.06))
    for iu in range(nu):
        niu = (iu + 1) % nu
        a0 = 2.0 * math.pi * iu / float(nu)
        a1 = 2.0 * math.pi * niu / float(nu)
        f = bm.faces.new((rings[-1][iu], rings[-1][niu], vc_top))
        uvs = (
            btn_uv(math.cos(a0), math.sin(a0), r_fracs[-1]),
            btn_uv(math.cos(a1), math.sin(a1), r_fracs[-1]),
            zone_uv(0.5, 0.5, zone),
        )
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    vc_bot = bm.verts.new(center - n_ax * (thick * 0.25))
    for iu in range(nu):
        niu = (iu + 1) % nu
        f = bm.faces.new((rings[0][niu], rings[0][iu], vc_bot))
        for loop in f.loops:
            loop[uv_layer].uv = zone_uv(0.5, 0.5, zone)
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


def open_blazer_v_front(
    blazer_obj: bpy.types.Object,
    inner_zone: tuple[tuple[float, float], tuple[float, float]],
    z_btn1: float,
    z_cut_top: float,
    z_hem: float,
    x_v_open_fn,
    s: float,
) -> None:
    """Open the tailored front V-neckline & lower front hem cutaway on `BlazerWhole` and
    extrude a crisp double-walled single-color charcoal interior facing (`OutlineTaper = 1.0`),
    preserving 100% Left/Right bone-weight symmetry!"""
    mesh = blazer_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.get("OutlineTaper") or bm.loops.layers.uv.new("OutlineTaper")
    bm.verts.layers.deform.verify()

    # 1. Delete strictly symmetric front faces inside the upper blazer V-opening (z > z_btn1)
    #    (Lower front hem cutaway is shaped smoothly via curved hem geometry — zero boxy vertical slot!)
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y >= -0.025 * s:
            continue
        if c.z > z_btn1 and abs(c.x) < x_v_open_fn(c.z):
            to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # 2. Collect open front V-opening and bottom hem edges (excluding wrist cuffs & top back nape)
    open_edges = []
    v_edge_verts = set()
    for e in bm.edges:
        if len(e.link_faces) != 1:
            continue
        c = 0.5 * (e.verts[0].co + e.verts[1].co)
        is_v_front = (c.y < -0.02 * s) and (c.z > z_btn1 - 0.012 * s) and (abs(c.x) < 0.125 * s)
        is_hem = (c.z < z_hem + 0.022 * s) and (abs(c.x) < 0.22 * s)
        if is_v_front or is_hem:
            open_edges.append(e)
            if is_v_front:
                v_edge_verts.add(e.verts[0])
                v_edge_verts.add(e.verts[1])

    # Snap upper V-front boundary verts cleanly onto the analytical straight V-line for razor-crisp tailoring!
    for v in v_edge_verts:
        if v.co.z > z_btn1 + 0.006 * s and abs(v.co.x) > 0.002 * s:
            sgn = 1.0 if v.co.x > 0.0 else -1.0
            x_target = x_v_open_fn(v.co.z)
            v.co.x = sgn * x_target

    # 3. Extrude inward (~5.5 mm wall thickness + 12 mm tucked single-color inner facing, OutlineTaper = 1.0!)
    if open_edges:
        ret1 = bmesh.ops.extrude_edge_only(bm, edges=open_edges)
        verts1 = [g for g in ret1["geom"] if isinstance(g, bmesh.types.BMVert)]
        faces1 = [g for g in ret1["geom"] if isinstance(g, bmesh.types.BMFace)]
        edges1 = [g for g in ret1["geom"] if isinstance(g, bmesh.types.BMEdge)]
        for v in verts1:
            if v.co.z < z_hem + 0.022 * s:
                radial = Vector((v.co.x, v.co.y - 0.01 * s, 0.0))
                if radial.length > 1e-4:
                    radial.normalize()
                    v.co -= radial * (0.0055 * s)
                v.co.z += 0.004 * s
            else:
                # V-front edge: extrude strictly backward (+Y) & slightly outward (+sgn*X) so inner wall never crosses V-opening!
                sgn = 1.0 if v.co.x >= 0.0 else -1.0
                v.co.y += 0.0055 * s
                v.co.x += sgn * 0.0015 * s

        ret2 = bmesh.ops.extrude_edge_only(bm, edges=edges1)
        verts2 = [g for g in ret2["geom"] if isinstance(g, bmesh.types.BMVert)]
        faces2 = [g for g in ret2["geom"] if isinstance(g, bmesh.types.BMFace)]
        for v in verts2:
            if v.co.z < z_hem + 0.014 * s:
                v.co.z += 0.014 * s
            else:
                sgn = 1.0 if v.co.x >= 0.0 else -1.0
                v.co.x += sgn * 0.011 * s
                v.co.y += 0.005 * s

        for f in faces1 + faces2:
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.50, 0.50, inner_zone)
                # OutlineTaper = 1.0 (uv1.y = 0.0) so inner facing NEVER extrudes dark speckles!
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


def _audit_limb_symmetry(obj: bpy.types.Object, pairs: list[tuple[str, str]]) -> dict[str, tuple[int, int]]:
    vg_idx = {vg.name: vg.index for vg in obj.vertex_groups}
    counts: dict[str, int] = {bn: 0 for pair in pairs for bn in pair}
    for v in obj.data.vertices:
        for g in v.groups:
            if g.weight > 0.01:
                for bn, idx in vg_idx.items():
                    if idx == g.group and bn in counts:
                        counts[bn] += 1
    result: dict[str, tuple[int, int]] = {}
    for l_bn, r_bn in pairs:
        lc, rc = counts[l_bn], counts[r_bn]
        result[f"{l_bn}/{r_bn}"] = (lc, rc)
        if lc == 0 or lc != rc:
            raise RuntimeError(f"{obj.name}: limb symmetry violation {l_bn}={lc} vs {r_bn}={rc}")
    return result


# -----------------------------------------------------------------------------
# Main Garment Assembly for Charcoal Suit (Female & Male)
# -----------------------------------------------------------------------------

def build_charcoal_suit_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "charcoal-suit"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_charcoal_suit_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "charcoal-suit"), None)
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

    # Key tailored blazer vertical landmarks
    z_crotch = p_th_l.z - 0.088 * s
    z_hem = hips_z - (0.078 if not is_male else 0.090) * s
    z_btn1 = chest_z - (0.044 if not is_male else 0.052) * s
    z_btn2 = z_btn1 - (0.068 if not is_male else 0.072) * s
    z_cut_top = z_btn2 - 0.018 * s
    z_waist_top = hips_z + 0.022 * s

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_blazer_torso(co: Vector) -> dict[str, float]:
        # Above hip bend: smooth Hips -> Chest. Below upper-hip bend (`z < hips_z - 0.018*s`):
        # subtle lateral Thigh follow-through so blazer skirt glides cleanly over advancing trouser thigh!
        z_follow_hi = hips_z - 0.018 * s
        if co.z >= z_follow_hi:
            return w_torso(co)
        t_th = 0.24 * _sstep(z_follow_hi, z_hem - 0.020 * s, co.z) * _sstep(0.016 * s, 0.055 * s, abs(co.x))
        if t_th <= 1e-4:
            return {"Hips": 1.0}
        side_n = "Left" if co.x > 0.0 else "Right"
        return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.14 * _sstep(neck_z + 0.008 * s, neck_z + 0.055 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped strictly at 0.88 Head so boy/girl refits NEVER chop off the neck!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep Head/Ears + All 10 Articulated Fingers + 2.8 cm Forearm Tuck!)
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
    # 2. Anatomical S-Curve Profile + Smooth 36-seg NeckSkin (capped 0.88 Head)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.014 if not is_male else 0.010)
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

    def torso_blazer_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.14) -> tuple[float, float, float]:
        """Tailored worsted-wool suit blazer envelope strictly narrower than LeftArm.x!"""
        ease_x = (0.0085 if not is_male else 0.0095) * s + extra_pad
        ease_f = (0.0100 if not is_male else 0.0110) * s + extra_pad
        ease_b = (0.0105 if not is_male else 0.0115) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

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
    # 3. Compact Crisp White Dress Shirt (`InnerShirt`) + 3D Folded Pointed `ShirtCollar`
    #    Strictly inside the blazer V-opening & collar footprint -> 0 back/armpit pokes,
    #    recessed cleanly behind `BlazerBtn_1` at V-apex -> 0 white slivers!
    # -------------------------------------------------------------------------
    n_sh_u = 48
    z_stand_top = neck_z + 0.019 * s
    rx_cap_max = (0.064 if not is_male else 0.072) * s
    yb_cap_max = (0.054 if not is_male else 0.060) * s

    shirt_specs = [
        # (v_uv, z, rx_cap, yf_pad, yb_cap, mode, taper)
        (0.00, z_btn1 + 0.010 * s, 0.016 * s, -0.018 * s, 0.038 * s, 0, 1.0),
        (0.14, z_btn1 + 0.028 * s, 0.028 * s, -0.008 * s, 0.044 * s, 0, 1.0),
        (0.30, z_btn1 + 0.056 * s, 0.048 * s,  0.002 * s, 0.050 * s, 0, 1.0),
        (0.48, chest_z + 0.014 * s, 0.058 * s, 0.004 * s, 0.052 * s, 0, 1.0),
        (0.64, sh_z - 0.028 * s,   rx_cap_max, 0.002 * s, yb_cap_max, 0, 1.0),
        (0.76, neck_z - 0.016 * s, rx_cap_max, 0.001 * s, yb_cap_max, 0, 1.0),
        (0.85, neck_z + 0.002 * s, nk_r * 1.15, 0.0,      nk_r * 1.08, 1, 0.35),
        (0.93, z_stand_top,        nk_r * 1.13, 0.0,      nk_r * 1.05, 1, 0.30),
        (1.00, z_stand_top - 0.005 * s, nk_r * 0.90, 0.0, nk_r * 0.84, 2, 1.0),
    ]
    shirt_rings = []
    shirt_vs = []
    shirt_tapers = []
    for v_uv, z, rx_cap, yf_pad, yb_cap, mode, tp in shirt_specs:
        ring = []
        for iu in range(n_sh_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_sh_u)
            cf = math.cos(az)
            if mode == 1:
                rx, yf, yb = rx_cap, -(nk_r * 1.13), yb_cap
            elif mode == 2:
                rx, yf, yb = rx_cap, -(nk_r * 0.88), yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.002 * s, ease_front=0.004 * s, ease_back=0.001 * s, waist_fill=0.04)
                rx = min(rx_b, rx_cap)
                yf = yf_b - yf_pad
                yb = min(yb_b, yb_cap)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            front_dip = 0.013 * s * (max(0.0, cf) ** 3.2) * _sstep(0.76, 0.96, v_uv)
            ring.append(Vector((x_p, y_p, z - front_dip)))
        shirt_rings.append(ring)
        shirt_vs.append(v_uv)
        shirt_tapers.append(tp)

    inner_shirt_obj = build_loft_mesh(
        f"{out_stem}_InnerShirt", shirt_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_torso, closed_u=True, v_coords=shirt_vs, taper_per_ring=shirt_tapers,
    )

    # 3D Folded Pointed Dress Shirt Collar (`ShirtCollar`) tucked strictly INSIDE the blazer V-window!
    # Points peak crisply at ±16 deg beside the Windsor knot (`dr_out <= 0.0145*s`), staying tightly
    # wrapped around the neck on the sides/back so BlazerCollar sits 100% OUTSIDE with zero collision!
    col_rings = []
    col_vs = [0.00, 0.24, 0.54, 0.80, 1.00]
    col_tapers = [1.0, 0.45, 0.45, 0.45, 1.0]
    n_col_u = 37
    az_list = [0.055 + (2.0 * math.pi - 0.110) * (iu / float(n_col_u - 1)) for iu in range(n_col_u)]
    for v_uv, (dr_out, dz_drop, inner_flag) in zip(
        col_vs,
        [
            (0.000 * s,  0.000 * s, True),
            (0.0045 * s, -0.002 * s, False),
            (0.0100 * s, -0.013 * s, False),
            (0.0142 * s, -0.025 * s, False),
            (0.0095 * s, -0.022 * s, True),
        ],
    ):
        ring = []
        for az in az_list:
            az_w = ((az + math.pi) % (2.0 * math.pi)) - math.pi
            cf = math.cos(az_w)
            abs_az = abs(az_w)
            # Crisp narrow pointed tips right beside tie knot (±15 deg), compact along sides & back!
            point_peak = math.exp(-((abs_az - math.radians(15.0)) / math.radians(13.0)) ** 2)
            back_scale = 0.36 + 0.44 * _sstep(math.radians(110.0), math.radians(28.0), abs_az)
            drop_scale = back_scale + 0.65 * point_peak
            center_pinch = _sstep(0.055, math.radians(12.0), abs_az)
            cur_drop = dz_drop * drop_scale * (0.28 + 0.72 * center_pinch)
            cur_out = dr_out * (0.50 + 0.45 * point_peak) * (0.45 + 0.55 * center_pinch)
            z_base = z_stand_top - 0.011 * s * (max(0.0, cf) ** 2.6)
            z_cur = z_base + cur_drop

            rx_base = nk_r * 1.15 + cur_out * 0.90
            yf_base = -(nk_r * 1.12 + cur_out * 1.10)
            yb_base = nk_r * 1.05 + cur_out * 0.55
            if cf > 0.35 and v_uv >= 0.45:
                yf_chest = body.torso_bounds(z_cur)[0]
                yf_base = min(yf_base, yf_chest - 0.0065 * s - (0.0015 * s if not inner_flag else -0.0015 * s))
            x_p, y_p = body.eval_torso_xy(az_w, yf_base, yb_base, rx_base)
            ring.append(Vector((x_p, y_p, z_cur)))
        col_rings.append(ring)

    build_loft_mesh(
        f"{out_stem}_ShirtCollar", col_rings, ZONE_SHIRT, outfit_col, mat,
        bone_names, w_collar, closed_u=False, v_coords=col_vs, taper_per_ring=col_tapers,
    )

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED TAILORED SUIT BLAZER + SLEEVES (`BlazerWhole`)
    # -------------------------------------------------------------------------
    # Pre-compute top-thigh outer X so blazer skirt clears the trouser pelvis cleanly (+6.5 mm)!
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.0085 if not is_male else 0.0095) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Analytical front V-opening width: opens cleanly from the exact apex at `z_btn1` up to collarbone!
    rx_v_top = nk_r * (1.38 if not is_male else 1.46)

    def x_v_open(z_q: float) -> float:
        t_v = _clamp01((z_q - z_btn1) / max(0.08 * s, (neck_z - 0.005 * s) - z_btn1))
        return (0.0085 * s) + (rx_v_top - 0.0085 * s) * (t_v ** 0.94)

    n_u = 48
    # Vertical rings 10..14 (4 vertical steps) x 8 cols -> exact 24-vert armhole perimeter!
    v_levels = [
        (0.000, z_hem,                 0.004 * s, 0.2, 0.08),  # 0 tailored blazer bottom hem
        (0.075, z_hem + 0.032 * s,     0.004 * s, 0.15, 0.08), # 1
        (0.155, z_hem + 0.068 * s,     0.003 * s, 0.12, 0.09), # 2 upper hip
        (0.240, z_btn2,                0.002 * s, 0.10, 0.10), # 3 button 2 level
        (0.325, 0.5 * (z_btn2 + z_btn1), 0.001 * s, 0.08, 0.10), # 4
        (0.405, z_btn1,                0.001 * s, 0.05, 0.11), # 5 button 1 / V-apex waist stance
        (0.485, z_btn1 + 0.042 * s,    0.002 * s, 0.05, 0.12), # 6 lower chest
        (0.555, chest_z + 0.006 * s,   0.002 * s, 0.05, 0.13), # 7 mid chest
        (0.610, chest_z + 0.040 * s,   0.002 * s, 0.04, 0.13), # 8
        (0.660, sh_z - 0.110 * s,      0.001 * s, 0.03, 0.12), # 9
        (0.700, sh_z - 0.084 * s,      0.001 * s, 0.02, 0.10), # 10 <- armhole bottom (armpit!)
        (0.770, sh_z - 0.040 * s,      0.001 * s, 0.00, 0.08), # 11
        (0.840, sh_z - 0.002 * s,      0.000 * s, 0.00, 0.06), # 12
        (0.905, sh_z + 0.018 * s,     -0.001 * s, 0.00, 0.03), # 13
        (0.960, sh_z + 0.030 * s,     -0.002 * s, 0.00, 0.00), # 14 <- armhole top
        (0.988, max(sh_z + 0.034 * s, neck_z - 0.006 * s), -0.001 * s, 0.00, 0.00), # 15 monotonic collarbone rise!
        (1.000, max(sh_z + 0.030 * s, neck_z - 0.012 * s), -0.003 * s, 0.00, 0.00), # 16 hidden tuck inside BlazerCollar
    ]

    torso_rings = []
    torso_vs = []
    wf_blazer = 0.34 if not is_male else 0.56
    for v_uv, z_ring, extra_pad, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_blazer_bounds(z_ring, extra_pad=extra_pad, waist_fill=max(wfill, wf_blazer * (1.0 - _sstep(0.62, 0.90, v_uv))))
        # Smooth, organic tailored drape from ribcage -> waist -> hips (ZERO sudden hourglass shelf!)
        # Woman keeps a graceful gentle tailored waist curve; Man has a crisp structured menswear line!
        if v_uv <= 0.62:
            hem_w = 1.0 - _sstep(0.00, 0.62, v_uv)
            waist_nip = (0.010 if not is_male else 0.004) * s * math.sin(_clamp01(v_uv / 0.62) * math.pi)
            rx_target = x_outer_top_leg + 0.0060 * s - waist_nip
            rx = rx * (1.0 - hem_w) + max(rx, rx_target) * hem_w
            yf_hip = body.torso_draped(z_ring, ease_front=0.014 * s, waist_fill=0.14)[0]
            yb_hip = body.torso_draped(z_ring, ease_back=0.020 * s, waist_fill=0.14)[1]
            yf = yf * (1.0 - hem_w * 0.85) + min(yf, yf_hip - 0.002 * s) * (hem_w * 0.85)
            yb = yb * (1.0 - hem_w * 0.85) + max(yb, yb_hip + 0.003 * s) * (hem_w * 0.85)
        if v_uv >= 0.96:
            rx = max(rx, nk_r * 1.54)
            yf = min(yf, -(nk_r * 1.44))
            yb = max(yb, nk_r * 1.38)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = 0.0012 * s * drape_amt * math.sin(6.0 * az + v_uv * 7.0) * (abs(math.sin(az)) ** 0.7)
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            # Crisp tailored single-breasted lower-front curved cutaway hem!
            if v_uv < 0.16:
                z_cur += (max(0.0, math.cos(az)) ** 4.0) * 0.018 * s * (1.0 - v_uv / 0.16)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-segment concentric TAILORED SUIT SLEEVES (rolled hem -> slim forearm -> 3-ring rounded deltoid dome!)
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
        # Sleek structured suit sleeve stopping ~1.8 cm above wrist bone so crisp white shirt cuff peeks out!
        slv_profile = [
            (p_el.lerp(p_wr, 0.895), 0.026 * s * k_m, 0.000, 0.0, 0.0, None),  # tucked dark inner cuff return
            (p_el.lerp(p_wr, 0.922), 0.031 * s * k_m, 0.042, 0.0, 0.0, None),  # crisp tailored blazer cuff lip
            (p_el.lerp(p_wr, 0.855), 0.033 * s * k_m, 0.115, 0.1, 0.1, None),
            (p_el.lerp(p_wr, 0.740), 0.035 * s * k_m, 0.215, 0.15, 0.1, None),
            (p_el.lerp(p_wr, 0.590), 0.037 * s * k_m, 0.320, 0.15, 0.1, None),
            (p_el.lerp(p_wr, 0.420), 0.039 * s * k_m, 0.425, 0.15, 0.1, None),
            (p_el.lerp(p_wr, 0.220), 0.040 * s * k_m, 0.520, 0.15, 0.1, None),
            (p_el,                   0.041 * s * k_m, 0.590, 0.15, 0.1, None),
            (p_sh.lerp(p_el, 0.720), 0.042 * s * k_m, 0.675, 0.1, 0.05, None),
            (p_sh.lerp(p_el, 0.480), 0.044 * s * k_m, 0.750, 0.0, 0.05, None),
            # 3-ring rounded anime deltoid shoulder dome curving monotonically down & out!
            (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.048 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.049 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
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
                    + 0.0012 * s * wave * math.cos(5.0 * a + 0.3)
                    + 0.0009 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_blazer_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_blazer_torso(co)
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
        t_wr = 0.25 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    blazer_obj = build_welded_top_with_sleeves(
        f"{out_stem}_BlazerWhole",
        torso_rings=torso_rings,
        torso_vs=torso_vs,
        torso_zone=ZONE_BLAZER,
        sleeve_zone=ZONE_SLEEVE,
        armhole_iv_range=(10, 14),
        armhole_iu_half_span=4,
        sleeve_rings_by_side=sleeve_rings_by_side,
        sleeve_vs_by_side=sleeve_vs_by_side,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_blazer_whole,
        taper_val=0.0,
    )

    # Open the crisp tailored blazer V-front & lower cutaway + double-walled single-color charcoal lining!
    open_blazer_v_front(
        blazer_obj,
        inner_zone=ZONE_BLAZER_IN,
        z_btn1=z_btn1,
        z_cut_top=z_cut_top,
        z_hem=z_hem,
        x_v_open_fn=x_v_open,
        s=s,
    )

    # Suppress outlines on hidden top neckline tuck & inner sleeve cuff return faces!
    uv0_bw = blazer_obj.data.uv_layers.get("UVMap")
    uv1_bw = blazer_obj.data.uv_layers.get("OutlineTaper")
    if uv0_bw is not None and uv1_bw is not None:
        (_, _), (bv0, bv1) = ZONE_BLAZER
        v_top_cut = bv0 + (bv1 - bv0) * (0.008 + 0.984 * 0.962)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_cuff_in_cut = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.036)
        for poly in blazer_obj.data.polygons:
            vs_p = [uv0_bw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= bv0 - 1e-4 and max(vs_p) >= v_top_cut:
                for li in poly.loop_indices:
                    uv1_bw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_cuff_in_cut:
                for li in poly.loop_indices:
                    uv1_bw.data[li].uv = (1.0, 0.0)

    # Crisp White Dress Shirt Cuff Peeks (`ShirtCuff_Left` & `ShirtCuff_Right`) peeking cleanly ~1.3 cm below blazer sleeves!
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, _du, _lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        k_m = 1.08 if is_male else 1.00
        out_pref = Vector((sgn, 0.0, 0.18)).normalized()
        out_ax = (out_pref - df * out_pref.dot(df)).normalized()
        fwd_ax = df.cross(out_ax).normalized()
        if fwd_ax.y > 0.0:
            fwd_ax = -fwd_ax

        cuff_prof = [
            (p_el.lerp(p_wr, 0.978), 0.0205 * s * k_m, 0.00, 1.0),  # tucked cleanly against bare wrist
            (p_el.lerp(p_wr, 0.988), 0.0265 * s * k_m, 0.22, 0.16), # crisp white shirt cuff outer edge
            (p_el.lerp(p_wr, 0.945), 0.0272 * s * k_m, 0.56, 0.16),
            (p_el.lerp(p_wr, 0.890), 0.0278 * s * k_m, 0.85, 0.45), # tucked cleanly inside blazer sleeve!
            (p_el.lerp(p_wr, 0.865), 0.0255 * s * k_m, 1.00, 1.0),
        ]
        c_rings = []
        c_vs = []
        c_tapers = []
        for pt, rad, v_uv, tp in cuff_prof:
            c_rings.append([
                pt + out_ax * (math.cos(-math.pi + 2.0 * math.pi * iu / 20.0) * rad)
                + fwd_ax * (math.sin(-math.pi + 2.0 * math.pi * iu / 20.0) * rad * 0.94)
                for iu in range(20)
            ])
            c_vs.append(v_uv)
            c_tapers.append(tp)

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
    # 5. CRISP 3D NOTCHED SUIT COLLAR & LAPELS (`BlazerCollar`, `BlazerLapel_L/R`)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_front_ray(target: bpy.types.Object, x: float, z: float, offset: float, fallback: Vector) -> tuple[Vector, Vector]:
        """Ray-cast strictly from outside front (y = -0.35*s) toward +Y so trims ALWAYS land on the OUTER front face!"""
        origin = Vector((x, -0.35 * s, z))
        hit, loc, nrm, _fi = target.ray_cast(origin, Vector((0.0, 1.0, 0.0)), distance=0.45 * s)
        if hit:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if n_out.y > -0.15:
                n_out = Vector((0.0, -1.0, 0.0))
            return (loc + n_out * offset, n_out)
        ok, loc, nrm, _fi = target.closest_point_on_mesh(Vector((x, -0.22 * s, z)))
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if n_out.y > -0.15:
                n_out = Vector((0.0, -1.0, 0.0))
            return (loc + n_out * offset, n_out)
        return (fallback, Vector((0.0, -1.0, 0.0)))

    def snap_to_obj(target: bpy.types.Object, pts: list[Vector], offset: float, bias_front: bool = True) -> list[Vector]:
        out_pts: list[Vector] = []
        for p in pts:
            if bias_front:
                sp, _ = snap_front_ray(target, p.x, p.z, offset, p)
                out_pts.append(sp)
            else:
                ok, loc, nrm, _fi = target.closest_point_on_mesh(p)
                if ok:
                    n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                    out_pts.append(loc + n_out * offset)
                else:
                    out_pts.append(p)
        return out_pts

    # (a) 3D Double-Walled Suit Collar (`BlazerCollar`) wrapping cleanly OUTSIDE ShirtCollar
    #     from back nape around collarbones to the upper lapel gorge (starting at ±0.48 rad so
    #     ShirtCollar points sit 100% unobstructed inside the open V-window with ZERO interpenetration!)
    bcol_rings = []
    bcol_vs = [0.00, 0.22, 0.50, 0.78, 0.90, 1.00]
    bcol_tapers = [1.0, 0.04, 0.04, 0.04, 1.0, 1.0]
    n_bc_u = 37
    az_bc = [0.48 + (2.0 * math.pi - 0.96) * (iu / float(n_bc_u - 1)) for iu in range(n_bc_u)]
    z_gorge = sh_z - (0.014 if not is_male else 0.016) * s
    for v_uv, (dr_out, dz_off, is_in) in zip(
        bcol_vs,
        [
            (0.002 * s,  0.002 * s, True),   # 0: inner collar stand base cleanly OUTSIDE ShirtCollar
            (0.009 * s,  0.006 * s, False),  # 1: crisp raised rolled suit collar top crest!
            (0.022 * s, -0.013 * s, False),  # 2: mid folded wool collar leaf
            (0.032 * s, -0.028 * s, False),  # 3: crisp outer collar leaf hem / upper gorge tip!
            (0.022 * s, -0.024 * s, True),   # 4: crisp underside return (single-color dark lining!)
            (0.008 * s, -0.014 * s, True),   # 5: tucked onto blazer shoulder covering top seam cleanly!
        ],
    ):
        ring = []
        for az in az_bc:
            az_w = ((az + math.pi) % (2.0 * math.pi)) - math.pi
            abs_a = abs(az_w)
            cf = math.cos(az_w)
            leaf_w = 0.74 + 0.50 * _sstep(math.radians(135.0), math.radians(44.0), abs_a)
            tip_t = _sstep(0.48, 0.66, abs_a)
            z_stand = (neck_z + 0.014 * s) * (1.0 - _sstep(math.radians(95.0), math.radians(28.0), abs_a) * 0.28)
            front_drop = _sstep(math.radians(82.0), math.radians(28.0), abs_a) * (z_stand - (z_gorge + 0.018 * s))
            z_cur = z_stand - front_drop + dz_off * leaf_w * (0.50 + 0.50 * tip_t)

            # Strictly OUTSIDE ShirtCollar (`rx >= nk_r * 1.40`, `yb >= nk_r * 1.32`) at all azimuths!
            rx_c = nk_r * 1.42 + dr_out * leaf_w * (0.58 + 0.42 * tip_t)
            yf_c = -(nk_r * 1.38 + dr_out * 1.35 * leaf_w)
            yb_c = nk_r * 1.32 + dr_out * 0.94 * leaf_w
            if cf > 0.15 and v_uv >= 0.38:
                yf_bl, _, rx_bl = torso_blazer_bounds(z_cur, extra_pad=0.002 * s, waist_fill=0.14)
                yf_c = min(yf_c, yf_bl - (0.0062 * s if not is_in else 0.0010 * s))
                rx_c = max(rx_c, rx_bl * 0.56 + dr_out * 0.85)
            x_p, y_p = body.eval_torso_xy(az_w, yf_c, yb_c, rx_c)
            ring.append(Vector((x_p, y_p, z_cur)))
        bcol_rings.append(ring)

    bcol_obj = build_loft_mesh(
        f"{out_stem}_BlazerCollar", bcol_rings, ZONE_LAPEL, outfit_col, mat,
        bone_names, w_collar, closed_u=False, v_coords=bcol_vs, taper_per_ring=bcol_tapers,
    )

    # (b) 3D Sculpted Notched Suit Lapel Wings (`BlazerLapel_Left` & `BlazerLapel_Right`)!
    # Unmistakable HoYoverse tailored notched lapels: ray-cast onto outer front chest surface,
    # bold crisp 3D volume, distinct diagonal gorge notch below BlazerCollar leaf, closing cleanly at button 1!
    lapel_w_max = (0.044 if not is_male else 0.050) * s
    for sgn, tag in ((1.0, "Left"), (-1.0, "Right")):
        lap_stations = [
            (0.00, 0.10, 0.65),  # crisp taper meeting cleanly at button 1 closure
            (0.14, 0.35, 0.92),
            (0.32, 0.58, 1.00),
            (0.52, 0.80, 1.00),
            (0.72, 0.98, 1.00),
            (0.83, 1.12, 1.08),  # BOLD CRISP NOTCHED LAPEL OUTER PEAK!
            (0.91, 0.58, 0.92),  # sharp diagonal gorge notch stepping cleanly inward!
            (1.00, 0.18, 0.70),  # tucked cleanly under BlazerCollar front leaf (strictly outside ShirtCollar!)
        ]
        lap_bm = bmesh.new()
        uv_l = lap_bm.loops.layers.uv.new("UVMap")
        tp_l = lap_bm.loops.layers.uv.new("OutlineTaper")

        xsec = [
            (0.00, -0.0015 * s, 0.92, 1.0),
            (0.05,  0.0048 * s, 0.14, 0.00),
            (0.36,  0.0072 * s, 0.36, 0.00),
            (0.72,  0.0070 * s, 0.58, 0.00),
            (1.00,  0.0058 * s, 0.78, 0.00),
            (0.94,  0.0010 * s, 0.90, 1.0),
            (0.48,  0.0002 * s, 0.94, 1.0),
        ]
        n_xs = len(xsec)
        v_grid = []
        for t_z, w_frac, p_sc in lap_stations:
            z_cur = (z_btn1 - 0.006 * s) + ((z_gorge + 0.012 * s) - (z_btn1 - 0.006 * s)) * t_z
            # At button 1 (t_z=0), close tightly to center (0.001*s) so zero white sliver peeks beside tie!
            x_in = (0.001 * s) if t_z < 0.05 else max(0.004 * s, x_v_open(z_cur) - 0.002 * s)
            w_cur = lapel_w_max * w_frac
            yf_b, yb_b, rx_b = torso_blazer_bounds(z_cur, extra_pad=0.002 * s, waist_fill=wf_blazer)
            row_v = []
            for u_w, prd, _vt, _tp in xsec:
                x_raw = sgn * (x_in + w_cur * u_w)
                az_raw = math.asin(_clamp01(abs(x_raw) / max(0.05, rx_b))) * sgn
                xp, yp = body.eval_torso_xy(az_raw, yf_b, yb_b, rx_b)
                p_final, _ = snap_front_ray(
                    blazer_obj, xp, z_cur, prd * p_sc,
                    Vector((xp, yp - prd * p_sc, z_cur)),
                )
                row_v.append(lap_bm.verts.new(p_final))
            v_grid.append(row_v)

        for iv in range(len(v_grid) - 1):
            u0 = lap_stations[iv][0]
            u1 = lap_stations[iv + 1][0]
            for ix in range(n_xs):
                nix = (ix + 1) % n_xs
                vt0 = xsec[ix][2]
                vt1 = xsec[nix][2]
                tp0 = max(xsec[ix][3], xsec[nix][3])
                f = lap_bm.faces.new((v_grid[iv][ix], v_grid[iv][nix], v_grid[iv + 1][nix], v_grid[iv + 1][ix]))
                uvs = (
                    zone_uv(u0, vt0, ZONE_LAPEL),
                    zone_uv(u0, vt1, ZONE_LAPEL),
                    zone_uv(u1, vt1, ZONE_LAPEL),
                    zone_uv(u1, vt0, ZONE_LAPEL),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_l].uv = uv
                    loop[tp_l].uv = (1.0, 1.0 - tp0)

        # Cap bottom & top tips cleanly
        for end_row, flip in ((v_grid[0], True), (v_grid[-1], False)):
            c_end = sum((v.co for v in end_row), Vector((0, 0, 0))) / float(n_xs)
            vc = lap_bm.verts.new(c_end)
            for ix in range(n_xs):
                nix = (ix + 1) % n_xs
                verts_f = (end_row[nix], end_row[ix], vc) if flip else (end_row[ix], end_row[nix], vc)
                f = lap_bm.faces.new(verts_f)
                for loop in f.loops:
                    loop[uv_l].uv = zone_uv(0.5, 0.92, ZONE_LAPEL)
                    loop[tp_l].uv = (1.0, 0.0)

        bmesh.ops.recalc_face_normals(lap_bm, faces=lap_bm.faces)
        lap_mesh = bpy.data.meshes.new(f"{out_stem}_BlazerLapel_{tag}Mesh")
        lap_bm.to_mesh(lap_mesh)
        lap_bm.free()
        lap_mesh.polygons.foreach_set("use_smooth", [True] * len(lap_mesh.polygons))
        lap_obj = bpy.data.objects.new(f"{out_stem}_BlazerLapel_{tag}", lap_mesh)
        lap_obj.data.materials.append(mat)
        outfit_col.objects.link(lap_obj)
        transfer_weights_from_mesh(lap_obj, blazer_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. SURFACE-SNAPPED 3D STEEL-BLUE NECKTIE, SUIT BUTTONS, POCKET SQUARE & HIP FLAPS!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    # (a) Signature Steel-Cobalt Blue Necktie (Windsor Knot + Tapered Blade snapped onto InnerShirt!)
    z_knot_top = neck_z - 0.008 * s
    z_tie_bot = z_btn1 - 0.012 * s
    yf_k = body.torso_bounds(z_knot_top)[0] - 0.006 * s

    knot_pts = snap_to_obj(inner_shirt_obj, [
        Vector((0.0, yf_k - 0.006 * s, z_knot_top)),
        Vector((0.0, yf_k - 0.009 * s, z_knot_top - 0.012 * s)),
        Vector((0.0, yf_k - 0.006 * s, z_knot_top - 0.023 * s)),
    ], offset=0.0068 * s)
    o_knot = build_ribbon_strip(
        f"{out_stem}_TieKnot", knot_pts,
        [0.0125 * s, 0.0118 * s, 0.0082 * s] if not is_male else [0.0142 * s, 0.0132 * s, 0.0092 * s],
        [0.0042 * s, 0.0058 * s, 0.0044 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )
    transfer_weights_from_mesh(o_knot, inner_shirt_obj, bone_names)

    blade_zs = [
        z_knot_top - 0.021 * s,
        z_knot_top - 0.056 * s,
        chest_z + 0.018 * s,
        z_btn1 + 0.044 * s,
        z_btn1 + 0.012 * s,
        z_btn1 - 0.008 * s,
    ]
    blade_raw = [Vector((0.0, body.torso_bounds(zb)[0] - 0.010 * s, zb)) for zb in blade_zs]
    blade_pts = snap_to_obj(inner_shirt_obj, blade_raw, offset=0.0048 * s)
    blade_pts[-1].y += 0.0065 * s  # Tuck bottom tip cleanly behind buttoned blazer V-apex!
    w_t = 1.00 if not is_male else 1.14
    o_blade = build_ribbon_strip(
        f"{out_stem}_TieBlade", blade_pts,
        [0.0082 * s * w_t, 0.0120 * s * w_t, 0.0148 * s * w_t, 0.0165 * s * w_t, 0.0155 * s * w_t, 0.0120 * s * w_t],
        [0.0030 * s, 0.0034 * s, 0.0034 * s, 0.0032 * s, 0.0026 * s, 0.0018 * s],
        ZONE_TIE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.16,
    )
    transfer_weights_from_mesh(o_blade, inner_shirt_obj, bone_names)

    # (b) Two Surface-Snapped Dark Horn Suit Buttons centered cleanly on OUTER front placket via ray-cast!
    for idx, z_b in enumerate((z_btn1 - 0.008 * s, z_btn2), start=1):
        yf_fb = torso_blazer_bounds(z_b, extra_pad=0.002 * s, waist_fill=wf_blazer)[0]
        b_pos, b_nrm = snap_front_ray(
            blazer_obj, 0.0, z_b, 0.0020 * s,
            Vector((0.0, yf_fb - 0.002 * s, z_b)),
        )
        o_btn = build_button_disc(
            f"{out_stem}_BlazerBtn_{idx}", b_pos, b_nrm,
            radius=(0.0088 if not is_male else 0.0096) * s,
            thick=0.0046 * s,
            zone=ZONE_BTN, outfit_col=outfit_col, mat=mat,
            bone_names=bone_names, weight_fn=w_torso, taper_val=0.08,
        )
        transfer_weights_from_mesh(o_btn, blazer_obj, bone_names)

    # Clean outer-wool sub-zone (strictly within ZONE_LAPEL outer lit cloth, avoiding inner dark stripe!)
    ZONE_POCKET_CLOTH = ((0.04, 0.32), (0.562, 0.606))

    # (c) Signature Left-Chest Welt Pocket + Steel-Blue Folded Pocket Square (`+X` wearer's Left chest!)
    z_welt = chest_z + (0.048 if not is_male else 0.052) * s
    yf_w, yb_w, rx_w = torso_blazer_bounds(z_welt, extra_pad=0.002 * s, waist_fill=0.22)
    welt_x0 = (0.048 if not is_male else 0.056) * s
    welt_x1 = (0.088 if not is_male else 0.104) * s
    welt_pts_raw = []
    for k in range(5):
        fk = k / 4.0
        xw = welt_x0 + (welt_x1 - welt_x0) * fk
        az_w = math.asin(_clamp01(xw / max(0.05, rx_w)))
        xp, yp = body.eval_torso_xy(az_w, yf_w, yb_w, rx_w)
        welt_pts_raw.append(Vector((xp, yp - 0.002 * s, z_welt + 0.0035 * s * fk)))
    welt_pts = snap_to_obj(blazer_obj, welt_pts_raw, offset=0.0034 * s)
    o_welt = build_ribbon_strip(
        f"{out_stem}_ChestWelt", welt_pts,
        [0.0044 * s] * 5, [0.0026 * s] * 5,
        ZONE_POCKET_CLOTH, outfit_col, mat, bone_names, w_chest_only, taper_val=0.20,
    )
    transfer_weights_from_mesh(o_welt, blazer_obj, bone_names)

    # Crisp Steel-Blue Silk Pocket Square peeking neatly ~8 mm above the chest welt (matching charcoal-suit.png!)
    ps_pts_raw = [p + Vector((0.0, 0.0, 0.0072 * s)) for p in welt_pts_raw[0:4]]
    ps_pts_raw[1].z += 0.0020 * s
    ps_pts_raw[2].z += 0.0028 * s
    ps_pts = snap_to_obj(blazer_obj, ps_pts_raw, offset=0.0028 * s)
    o_ps = build_ribbon_strip(
        f"{out_stem}_PocketSquare", ps_pts,
        [0.0048 * s, 0.0068 * s, 0.0070 * s, 0.0048 * s],
        [0.0022 * s] * 4,
        ZONE_POCKETSQUARE, outfit_col, mat, bone_names, w_chest_only, taper_val=0.18,
    )
    transfer_weights_from_mesh(o_ps, blazer_obj, bone_names)

    # (d) Tailored Lower-Hip Blazer Pocket Flaps (`HipFlap_Left` & `HipFlap_Right`)!
    z_flap = z_hem + (0.068 if not is_male else 0.076) * s
    yf_f, yb_f, rx_f = torso_blazer_bounds(z_flap, extra_pad=0.003 * s, waist_fill=0.28)
    for sgn, tag in ((1.0, "Left"), (-1.0, "Right")):
        fx0 = (0.044 if not is_male else 0.052) * s
        fx1 = (0.104 if not is_male else 0.120) * s
        flap_raw = []
        for k in range(5):
            fk = k / 4.0
            xf = fx0 + (fx1 - fx0) * fk
            az_f = sgn * math.asin(_clamp01(xf / max(0.05, rx_f)))
            xp, yp = body.eval_torso_xy(az_f, yf_f, yb_f, rx_f)
            flap_raw.append(Vector((xp, yp - 0.002 * s, z_flap - 0.002 * s * fk)))
        flap_pts = snap_to_obj(blazer_obj, flap_raw, offset=0.0032 * s)
        o_fl = build_ribbon_strip(
            f"{out_stem}_HipFlap_{tag}", flap_pts,
            [0.0095 * s, 0.0115 * s, 0.0118 * s, 0.0115 * s, 0.0095 * s],
            [0.0026 * s] * 5,
            ZONE_POCKET_CLOTH, outfit_col, mat, bone_names, w_blazer_torso, taper_val=0.18,
        )
        transfer_weights_from_mesh(o_fl, blazer_obj, bone_names)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED TAILORED SUIT TROUSERS (`BottomsWhole`)
    # -------------------------------------------------------------------------
    leg_bones_by_side: dict[str, tuple[Vector, Vector, Vector]] = {}
    for side in ("Left", "Right"):
        leg_bones_by_side[side] = (
            bone_pos(arm, f"{side}Thigh"),
            bone_pos(arm, f"{side}Leg"),
            bone_pos(arm, f"{side}Foot"),
        )

    def leg_bone_center_for(side_name: str, z_q: float) -> Vector:
        pth, pkn, pft = leg_bones_by_side[side_name]
        if z_q >= pkn.z:
            t = _clamp01((z_q - pkn.z) / max(0.05, pth.z - pkn.z))
            return pkn.lerp(pth, t)
        t = _clamp01((z_q - pft.z) / max(0.05, pkn.z - pft.z))
        return pft.lerp(pkn, t)

    n_pw = 24
    pelv_vs = [0.00, 0.25, 0.50, 0.72, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (hips_z - z_crotch) * 0.35,
        z_crotch + (hips_z - z_crotch) * 0.70,
        hips_z - 0.002 * s,
        z_waist_top,
    ]
    pelv_rings = []
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.008 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.0085 * s - top_tuck,
            ease_front=0.0050 * s - top_tuck,
            ease_back=0.0130 * s - top_tuck,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0009 * s * math.sin(6.0 * az) * (1.0 - iv * 0.18)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    p_cf = pelv_rings[0][n_pw // 2]
    p_cb = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        tc = k / 12.0
        ptc = p_cf.lerp(p_cb, tc)
        ptc.z -= 0.015 * s * math.sin(tc * math.pi)
        crotch_bridge_pts.append(ptc)

    leg_rings_by_side: dict[str, list[list[Vector]]] = {}
    leg_vs_by_side: dict[str, list[float]] = {}
    for side in ("Left", "Right"):
        p_th, p_kn, p_ft = leg_bones_by_side[side]
        sgn = 1.0 if p_th.x >= 0.0 else -1.0
        # Sleek tailored suit trousers (slightly trimmer slim-straight taper on woman,
        # classic straight-tapered menswear drape on man; -1.4 cm ankle tuck at 100% Foot!)
        k_t = 1.00 if not is_male else 1.12
        trouser_levels = [
            (p_ft.z - 0.014 * s,      0.0035 * s, 0.0035 * s, 0.0035 * s, 0.000, 0.0, 0.0),
            (p_ft.z + 0.010 * s,      0.0115 * s * k_t, 0.0105 * s * k_t, 0.0115 * s * k_t, 0.020, 0.0, 0.0),
            (p_ft.z + 0.036 * s,      0.0155 * s * k_t, 0.0130 * s * k_t, 0.0155 * s * k_t, 0.055, 0.18, 0.12),
            (p_ft.z + 0.075 * s,      0.0175 * s * k_t, 0.0135 * s * k_t, 0.0180 * s * k_t, 0.105, 0.28, 0.18),
            (p_ft.z + 0.130 * s,      0.0165 * s * k_t, 0.0115 * s * k_t, 0.0170 * s * k_t, 0.175, 0.20, 0.10),
            (p_kn.lerp(p_ft, 0.55).z, 0.0150 * s * k_t, 0.0100 * s * k_t, 0.0160 * s * k_t, 0.275, 0.16, 0.08),
            (p_kn.lerp(p_ft, 0.28).z, 0.0140 * s * k_t, 0.0090 * s * k_t, 0.0155 * s * k_t, 0.375, 0.16, 0.08),
            (p_kn.z - 0.028 * s,      0.0135 * s * k_t, 0.0085 * s * k_t, 0.0155 * s * k_t, 0.445, 0.20, 0.08),
            (p_kn.z + 0.012 * s,      0.0140 * s * k_t, 0.0085 * s * k_t, 0.0160 * s * k_t, 0.495, 0.20, 0.08),
            (p_kn.z + 0.052 * s,      0.0125 * s * k_t, 0.0075 * s * k_t, 0.0155 * s * k_t, 0.555, 0.16, 0.04),
            (p_th.lerp(p_kn, 0.58).z, 0.0100 * s * k_t, 0.0062 * s * k_t, 0.0150 * s * k_t, 0.670, 0.12, 0.0),
            (p_th.lerp(p_kn, 0.36).z, 0.0088 * s * k_t, 0.0054 * s * k_t, 0.0145 * s * k_t, 0.805, 0.08, 0.0),
            (z_crotch - 0.056 * s,    0.0082 * s * k_t, 0.0052 * s,       0.0140 * s,       0.885, 0.03, 0.0),
            (z_crotch - 0.036 * s,    0.0080 * s * k_t, 0.0050 * s,       0.0138 * s,       0.930, 0.01, 0.0),
            (z_crotch - 0.018 * s,    0.0080 * s * k_t, 0.0050 * s,       0.0136 * s,       0.968, 0.00, 0.0),
        ]
        leg_rings = []
        leg_vs = []
        n_lu = 24
        for z_l, ex, ef, eb, v_uv, d_wave, z_wave in trouser_levels:
            bc = leg_bone_center_for(side, z_l)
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
                # Subtle architectural front-crease ridge along front center of leg (`a = +pi/2`)!
                crease_ridge = 0.0014 * s * (max(0.0, math.sin(a)) ** 10.0) * smoothstep_py(0.04, 0.22, v_uv) * (1.0 - smoothstep_py(0.75, 0.95, v_uv))
                dz = 0.0020 * s * z_wave * math.sin(4.0 * a + 0.5)
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r + crease_ridge)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)
        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_trousers(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = hips_z - 0.016 * s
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
    # 8. Dark Dress Sock Bridge (-1.4 cm Tuck at 100% Foot) & Sleek Dark Oxfords!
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
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.095 * s) * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            pad_s = 0.0025 * s
            yf_s, yb_s, rx_s = yf_l - pad_s, yb_l + pad_s, rx_l + pad_s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((
                    pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                    pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h,
                    z_s,
                ))
                for iu in range(18)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.90,
        )

        # Sleek Sculpted Dark Oxford Dress Shoes (low-profile almond cap-toe + closed lacing vamp!)
        k_sh = 1.06 if is_male else 0.98
        oxford_levels = [
            (0.000 * s, 0.036 * s * k_sh, 0.132 * s * k_sh, 0.044 * s * k_sh, 0.00),
            (0.010 * s, 0.046 * s * k_sh, 0.150 * s * k_sh, 0.049 * s * k_sh, 0.11),
            (0.022 * s, 0.047 * s * k_sh, 0.152 * s * k_sh, 0.050 * s * k_sh, 0.23),
            (0.036 * s, 0.045 * s * k_sh, 0.138 * s * k_sh, 0.048 * s * k_sh, 0.44),
            (0.052 * s, 0.043 * s * k_sh, 0.104 * s * k_sh, 0.046 * s * k_sh, 0.66),
            (0.068 * s, 0.040 * s * k_sh, 0.068 * s * k_sh, 0.044 * s * k_sh, 0.85),
            (0.079 * s, 0.037 * s * k_sh, 0.050 * s * k_sh, 0.040 * s * k_sh, 1.00),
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
                rx_cur = rx * (0.88 if cf > 0.5 else 1.0)
                if v_uv < 0.25 and cf > 0.65:
                    z_cur += 0.004 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.78 and cf > 0.45:
                    z_cur += 0.013 * s * ((cf - 0.45) / 0.55)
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
    # (a) Anatomical S-curve ribcage separation: ribcage rx strictly < LeftArm.x!
    rx_rib = torso_blazer_bounds(chest_z + 0.015 * s, extra_pad=0.0, waist_fill=wf_blazer)[2]
    left_arm_x = abs(p_sh_l.x)
    if rx_rib >= left_arm_x:
        raise RuntimeError(f"{out_stem}: ribcage separation violated! rx_rib={rx_rib:.4f} >= LeftArm.x={left_arm_x:.4f}")

    # (b) NeckSkin Head-weight cap <= 0.885 (so boy/girl anime_face swap never deletes neck!)
    head_vg = neck_obj.vertex_groups.get("Head")
    max_neck_head_w = 0.0
    if head_vg is not None:
        for v in neck_obj.data.vertices:
            for g in v.groups:
                if g.group == head_vg.index:
                    max_neck_head_w = max(max_neck_head_w, g.weight)
    if max_neck_head_w > 0.885 or max_neck_head_w <= 0.0:
        raise RuntimeError(f"{out_stem}: NeckSkin Head weight audit failed! max_neck_head_w={max_neck_head_w:.4f}")

    # (c) All 10 articulated fingers intact on BaseSkin!
    finger_bone_names = [bn for bn in bone_names if any(tok in bn for tok in ("Thumb", "Index", "Middle", "Ring", "Pinky"))]
    finger_vg_ids = {base_copy.vertex_groups[bn].index for bn in finger_bone_names if bn in base_copy.vertex_groups}
    finger_verts = 0
    preserved_finger_bones: set[int] = set()
    for v in base_copy.data.vertices:
        has_f = False
        for g in v.groups:
            if g.group in finger_vg_ids and g.weight > 0.05:
                has_f = True
                preserved_finger_bones.add(g.group)
        if has_f:
            finger_verts += 1
    if finger_verts == 0 or len(preserved_finger_bones) < len(finger_vg_ids):
        raise RuntimeError(
            f"{out_stem}: finger preservation audit failed! finger_verts={finger_verts}, "
            f"bones={len(preserved_finger_bones)}/{len(finger_vg_ids)}"
        )

    sym_top = _audit_limb_symmetry(
        blazer_obj,
        [("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")],
    )
    sym_bot = _audit_limb_symmetry(
        bottoms_obj,
        [("LeftThigh", "RightThigh"), ("LeftLeg", "RightLeg"), ("LeftFoot", "RightFoot")],
    )

    # Audit 0 outer-shell (`BlazerWhole`) intrusion strictly inside the open blazer V-window!
    v_intrusions = 0
    for v in blazer_obj.data.vertices:
        if v.co.y < -0.04 * s and v.co.z > z_btn1 + 0.020 * s and v.co.z < neck_z - 0.015 * s:
            if abs(v.co.x) < x_v_open(v.co.z) - 0.006 * s:
                v_intrusions += 1

    # Audit 0 `InnerShirt` back/armpit pokes outside compact collar/V footprint!
    shirt_back_pokes = 0
    for v in inner_shirt_obj.data.vertices:
        if v.co.z < neck_z - 0.015 * s:
            if abs(v.co.x) > rx_cap_max + 0.004 * s or v.co.y > yb_cap_max + 0.004 * s:
                shirt_back_pokes += 1

    if v_intrusions > 0 or shirt_back_pokes > 0:
        raise RuntimeError(
            f"{out_stem}: collar/V-front audit failed! v_intrusions={v_intrusions}, "
            f"shirt_back_pokes={shirt_back_pokes}"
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
            "rx_rib": round(rx_rib, 4),
            "left_arm_x": round(left_arm_x, 4),
            "max_neck_head_w": round(max_neck_head_w, 4),
            "finger_verts": finger_verts,
            "preserved_finger_bones": len(preserved_finger_bones),
            "sym_top": sym_top,
            "sym_bot": sym_bot,
            "v_intrusions": v_intrusions,
            "shirt_back_pokes": shirt_back_pokes,
        },
    }


def smoothstep_py(e0: float, e1: float, x: float) -> float:
    return _sstep(e0, e1, x)


def main() -> None:
    results = [
        build_charcoal_suit_body("woman", "charcoal-suit"),
        build_charcoal_suit_body("man", "charcoal-suit-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "charcoal-suit", "built": results}))


if __name__ == "__main__":
    main()
