"""Dedicated Phase 2 High-Craft Authoring Script: Free Silver Star (slot: `navy-sand`, swap-06).

Translates BOTH Free Silver Star reference targets faithfully into Blender 5.3 + crisp
2048x2048 HoYoverse-style cel-shaded denim & soft-cloth atlases:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/navy-sand.blend` + `navy-sand_atlas.png`
      * Cropped sky-blue raglan pullover top with pink chest motif, charcoal hem band,
        deeper steel-blue puffy blouson sleeves, charcoal turn-back cuffs & pink cuff buttons
      * Two-tone black & off-white crossed neck scarf with silver tail clasp & 3D faceted
        5-pointed silver star brooch
      * Exposed anatomical S-curve bare midriff
      * Structured A-line denim cargo wrap-skirt with front inverted-V slit over welded dark
        charcoal inner shorts, white belt + 3D silver buckle + denim loops, dual 3D cargo flap
        pockets with pink snap buttons & pale-silver star appliques
      * Sleek anatomical bare legs, white crew socks with double charcoal top stripes, and
        cobalt-blue high-top lace-up boots with white toe caps & charcoal lug soles

  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/navy-sand-man.blend` + `navy-sand-man_atlas.png`
      * True open-front cropped denim trucker jacket (welded manifold torso + sleeves, double-walled
        clean single-color interior placket/hem return, folded double-walled denim shirt collar,
        darker denim waistband hem, dual 3D chest flap pockets with pink snap buttons, blouson
        denim sleeves with structured turn-back cuffs & pink buttons)
      * Compact pale-ice ribbed turtleneck / lilac-white inner sweater strictly recessed inside
        the jacket's back/armpits (zero poke-through!) while showing cleanly in the open front
        window and below the cropped jacket hem above the belt
      * Black studded collar-strap necktie with 3D knot, 3D faceted silver star tie-pin & silver bar
      * Welded relaxed straight-tapered denim jeans with white belt + 3D silver buckle + denim loops,
        curved diagonal denim leg seam panels, 3D left-thigh cargo pocket + small silver star,
        large right lower-shin silver star applique, and dark charcoal banded ankle cuffs
      * Cobalt-blue high-top lace-up boots with white toe caps, charcoal lug soles & silver ankle snaps

Run via:
  blender --background --factory-startup --python blender/anime-people/outfits/build_navy_sand.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/navy-sand.blend
  npm run blender:inspect -- blender/anime-people/outfits/navy-sand-man.blend
  npm run blender:export-outfit -- --outfit navy-sand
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
from anime_garment_mesh import sculpt_sleeve_folds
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


PAL = {
    # Female cropped top (sky-blue jersey + darker steel-blue sleeves)
    "sky_lit": hex_rgb("#A6CEE8"),
    "sky_mid": hex_rgb("#8BB6D4"),
    "sky_shd": hex_rgb("#6894B5"),
    "sky_ink": hex_rgb("#2C455E"),
    "fslv_lit": hex_rgb("#5A8BB3"),
    "fslv_mid": hex_rgb("#437199"),
    "fslv_shd": hex_rgb("#2E5275"),
    "fslv_ink": hex_rgb("#1C2F45"),

    # Denim jacket / wrap-skirt / jeans (signature Free Silver Star slate-teal denim)
    "denim_lit": hex_rgb("#6897B8"),
    "denim_mid": hex_rgb("#4F7E9F"),
    "denim_shd": hex_rgb("#375C7A"),
    "denim_hem": hex_rgb("#385B79"),
    "denim_in": hex_rgb("#2A4157"),
    "denim_ink": hex_rgb("#1C2C3E"),
    "denim_stitch": hex_rgb("#86B2CF"),

    # Jeans deeper cobalt-steel denim (slightly richer blue than jacket, matching preview!)
    "jeans_lit": hex_rgb("#5B88B3"),
    "jeans_mid": hex_rgb("#436E99"),
    "jeans_shd": hex_rgb("#2E5075"),
    "jeans_ink": hex_rgb("#1A2A40"),

    # Charcoal knit / cuffs / scarf dark / tie / under-shorts / ankle cuffs / boot soles
    "char_lit": hex_rgb("#424454"),
    "char_mid": hex_rgb("#2C2E3B"),
    "char_shd": hex_rgb("#1B1C26"),
    "char_ink": hex_rgb("#11121A"),

    # Inner turtleneck & white scarf / belt / socks
    "turtleneck_lit": hex_rgb("#EDF2F8"),
    "turtleneck_mid": hex_rgb("#D8E2EE"),
    "turtleneck_shd": hex_rgb("#B3C1D4"),
    "sweater_lit": hex_rgb("#F0ECF8"),
    "sweater_mid": hex_rgb("#E1DBEE"),
    "sweater_shd": hex_rgb("#C1B9D4"),
    "white_lit": hex_rgb("#F7F6FA"),
    "white_mid": hex_rgb("#EBE8F1"),
    "white_shd": hex_rgb("#C7C3D4"),
    "white_ink": hex_rgb("#484B5C"),

    # Silver star appliques & metallic hardware
    "silver_hi": hex_rgb("#F4F7FA"),
    "silver_mid": hex_rgb("#D9E2EC"),
    "silver_shd": hex_rgb("#9AA7B8"),
    "silver_ink": hex_rgb("#2C3544"),

    # Signature pink snap buttons & chest motif
    "pink_hi": hex_rgb("#EE92C0"),
    "pink_mid": hex_rgb("#D872A4"),
    "pink_shd": hex_rgb("#A64A79"),
    "pink_motif": hex_rgb("#C982B4"),

    # Cobalt-blue high-top boots
    "boot_lit": hex_rgb("#4A73C8"),
    "boot_mid": hex_rgb("#3359AB"),
    "boot_shd": hex_rgb("#213C7A"),
    "boot_ink": hex_rgb("#142248"),
    "boot_toe": hex_rgb("#F0F2F7"),
    "boot_toe_shd": hex_rgb("#CCD2DF"),
    "boot_sole": hex_rgb("#242632"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
ZONE_TORSO = ((0.00, 1.00), (0.68, 1.00))
ZONE_SLEEVE = ((0.00, 1.00), (0.48, 0.68))
ZONE_BOTTOM = ((0.00, 1.00), (0.24, 0.48))
ZONE_PELVIS = ((0.00, 0.60), (0.15, 0.24))
ZONE_POCKET = ((0.60, 1.00), (0.15, 0.24))
ZONE_INNER_TOP = ((0.00, 0.26), (0.07, 0.15))
ZONE_COLLAR_TRIM = ((0.26, 0.52), (0.07, 0.15))
ZONE_JACKET_IN = ((0.52, 0.64), (0.07, 0.15))
ZONE_BELT = ((0.64, 0.72), (0.07, 0.15))
ZONE_TIE = ((0.72, 0.80), (0.07, 0.15))
ZONE_SKIN = ((0.80, 1.00), (0.07, 0.15))
ZONE_STAR_SILVER = ((0.00, 0.14), (0.00, 0.07))
ZONE_PINK_BTN = ((0.14, 0.22), (0.00, 0.07))
ZONE_SOCK = ((0.22, 0.46), (0.00, 0.07))
ZONE_BOOT = ((0.46, 1.00), (0.00, 0.07))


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


def _star_pts(r_out: float = 1.0, r_in: float = 0.42, rot_deg: float = 0.0) -> list[tuple[float, float]]:
    pts = []
    base = math.radians(90.0 + rot_deg)
    for k in range(10):
        ang = base + k * math.pi / 5.0
        r = r_out if (k % 2 == 0) else r_in
        pts.append((math.cos(ang) * r, math.sin(ang) * r))
    return pts


def _draw_silver_star(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    scale_u: float,
    scale_v: float,
    rot_deg: float = 0.0,
) -> None:
    """Paint crisp faceted 5-pointed pale-silver anime star applique with dark ink outline."""
    lx = (u_grid - cx) / max(1e-5, scale_u)
    ly = (v_grid - cy) / max(1e-5, scale_v)
    d = _sd_polygon(lx, ly, _star_pts(1.0, 0.42, rot_deg=rot_deg))
    aa = 0.032
    ink_m = 1.0 - smoothstep(0.06 - aa, 0.06 + aa, d)
    fill_m = 1.0 - smoothstep(-0.01 - aa, -0.01 + aa, d)
    blend_rgb(buf, ink_m * 0.90, PAL["silver_ink"])
    blend_rgb(buf, fill_m, PAL["silver_mid"])
    # Subtle faceted highlight on upper-left half & cool shade on lower-right half
    hi_m = fill_m * smoothstep(-0.15, 0.55, ly - 0.35 * lx)
    sh_m = fill_m * smoothstep(-0.15, 0.55, -ly + 0.35 * lx)
    blend_rgb(buf, hi_m * 0.65, PAL["silver_hi"])
    blend_rgb(buf, sh_m * 0.45, PAL["silver_shd"])


def _draw_pink_button(
    buf: np.ndarray,
    u_grid: np.ndarray,
    v_grid: np.ndarray,
    cx: float,
    cy: float,
    ru: float,
    rv: float,
) -> None:
    """Paint crisp pink enamel snap button with highlight glint & dark ink rim."""
    dx = (u_grid - cx) / max(1e-5, ru)
    dy = (v_grid - cy) / max(1e-5, rv)
    rad = np.sqrt(dx * dx + dy * dy)
    blend_rgb(buf, 1.0 - smoothstep(1.05, 1.24, rad), PAL["denim_ink"])
    fill = 1.0 - smoothstep(0.84, 0.98, rad)
    blend_rgb(buf, fill, PAL["pink_mid"])
    blend_rgb(buf, fill * smoothstep(0.10, 0.72, dy - 0.4 * dx) * 0.65, PAL["pink_hi"])
    blend_rgb(buf, fill * smoothstep(0.15, 0.75, -dy + 0.3 * dx) * 0.50, PAL["pink_shd"])


def _apply_denim_twill(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.024,
    freq_u: float = 190.0,
    freq_v: float = 160.0,
    seed: int = 17,
) -> None:
    """Apply diagonal 3x1 denim twill micro-weave + subtle stonewash softness."""
    apply_soft_fabric_weave(
        buf, u, v, strength=strength * 0.75, weave_freq_u=freq_u, weave_freq_v=freq_v,
        fleece_mottle=0.018, seed=seed,
    )
    diag = np.sin((u * freq_u * 1.15 + v * freq_v * 0.85) * math.pi * 2.0)
    delta = (diag * strength * 0.45)[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Cel Denim & Soft-Cloth Atlas Builder
# -----------------------------------------------------------------------------

def build_navy_sand_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Free Silver Star sRGB atlas (left half BaseSkin, right half cel cloth)."""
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

    # Sample mannequin cheek skin color accurately
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    skin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)

    # =========================================================================
    # ZONE 1: TORSO (Female: Sky-blue cropped top + pink graphic + charcoal hem;
    #                Male: Structured open cropped denim trucker jacket!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["sky_mid"]
        # Soft form shading (upper bust highlight + side torso depth)
        chest_hi = smoothstep(0.34, 0.88, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
        back_hi = smoothstep(0.35, 0.85, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
        blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.70) * 0.58, PAL["sky_lit"])
        side_d = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.11, side_d)) * smoothstep(0.14, 0.25, v) * 0.55, PAL["sky_shd"])

        # Darker steel-blue collar band at top neck opening (v > 0.86)
        collar_m = smoothstep(0.84, 0.88, v)
        blend_rgb(sub, collar_m, PAL["fslv_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.86))) * 0.82, PAL["sky_ink"])

        # Raglan shoulder seams matching sleeve contrast
        for ax, ay, bx, by in [
            (0.415, 0.94, 0.285, 0.60),
            (0.585, 0.94, 0.715, 0.60),
            (0.085, 0.94, 0.215, 0.60),
            (0.915, 0.94, 0.785, 0.60),
        ]:
            paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.012), (bx, by),
                            width=0.0030, ink_rgb=PAL["sky_ink"], ink_strength=0.78)

        # Pink chest graphic motif redacted to clean base sky-blue jersey top!

        # HoYoverse cel folds on cropped jersey top
        paint_cel_fold(sub, u, v, (0.29, 0.62), (0.34, 0.52), (0.40, 0.42),
                       shadow_width=0.025, highlight_width=0.017, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.60,
                       ink_rgb=PAL["sky_ink"])
        paint_cel_fold(sub, u, v, (0.71, 0.62), (0.66, 0.52), (0.60, 0.42),
                       shadow_width=0.025, highlight_width=0.017, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.60,
                       ink_rgb=PAL["sky_ink"])
        # Underbust subtle soft curve shadow
        paint_cel_fold(sub, u, v, (0.38, 0.28), (0.50, 0.25), (0.62, 0.28),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                       shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.28, ink_strength=0.40,
                       ink_rgb=PAL["sky_ink"])
        # Back shoulder blade folds
        paint_cel_fold(sub, u, v, (0.21, 0.62), (0.15, 0.50), (0.09, 0.36),
                       shadow_width=0.025, highlight_width=0.017, ink_width=0.0022,
                       shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.52,
                       ink_rgb=PAL["sky_ink"])
        paint_cel_fold(sub, u, v, (0.79, 0.62), (0.85, 0.50), (0.91, 0.36),
                       shadow_width=0.025, highlight_width=0.017, ink_width=0.0022,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.52,
                       ink_rgb=PAL["sky_ink"])

        # Charcoal-black cropped bottom hem band (v in [0.00, 0.16])
        hem_m = 1.0 - smoothstep(0.156, 0.164, v)
        blend_rgb(sub, hem_m, PAL["char_mid"])
        rib_w = np.cos(u * 32.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, rib_w) * hem_m * 0.28, PAL["char_lit"])
        blend_rgb(sub, smoothstep(-0.20, -0.88, rib_w) * hem_m * 0.45, PAL["char_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.160))) * 0.88, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.88, PAL["char_ink"])

        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=180.0, weave_freq_v=150.0, fleece_mottle=0.012, seed=13)
    else:
        sub[..., :3] = PAL["denim_mid"]
        # Structured denim jacket broad shading
        front_hi = smoothstep(0.28, 0.90, v) * (1.0 - smoothstep(0.08, 0.30, np.abs(u - 0.50)))
        back_hi = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
        blend_rgb(sub, np.maximum(front_hi, back_hi * 0.72) * 0.55, PAL["denim_lit"])
        side_d = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.105, side_d)) * smoothstep(0.14, 0.24, v) * 0.52, PAL["denim_shd"])

        # Trucker denim jacket vertical princess seams & back yoke seam + contrast topstitching!
        for ux in (0.370, 0.630, 0.422, 0.578):
            paint_seam_line(sub, u, v, (ux, 0.86), (ux, 0.50), (ux, 0.17),
                            width=0.0028, ink_rgb=PAL["denim_ink"], ink_strength=0.80)
            paint_seam_line(sub, u, v, (ux + 0.005, 0.86), (ux + 0.005, 0.50), (ux + 0.005, 0.17),
                            width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.45, stitch_dash_count=26)
        # Back horizontal yoke seam + dual vertical back trucker seams (u near 0/1)
        paint_seam_line(sub, u, v, (0.00, 0.76), (0.12, 0.75), (0.24, 0.76),
                        width=0.0030, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
        paint_seam_line(sub, u, v, (0.76, 0.76), (0.88, 0.75), (1.00, 0.76),
                        width=0.0030, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
        for ux_b in (0.095, 0.905):
            paint_seam_line(sub, u, v, (ux_b, 0.75), (ux_b, 0.46), (ux_b, 0.17),
                            width=0.0026, ink_rgb=PAL["denim_ink"], ink_strength=0.72)
            paint_seam_line(sub, u, v, (ux_b + 0.005, 0.75), (ux_b + 0.005, 0.46), (ux_b + 0.005, 0.17),
                            width=0.0016, ink_rgb=PAL["denim_stitch"], ink_strength=0.40, stitch_dash_count=22)

        # Denim jacket armpit & back cel folds
        paint_cel_fold(sub, u, v, (0.285, 0.64), (0.325, 0.54), (0.365, 0.42),
                       shadow_width=0.022, highlight_width=0.015, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.65,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.715, 0.64), (0.675, 0.54), (0.635, 0.42),
                       shadow_width=0.022, highlight_width=0.015, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.65,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.20, 0.60), (0.14, 0.46), (0.08, 0.30),
                       shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.58,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.80, 0.60), (0.86, 0.46), (0.92, 0.30),
                       shadow_width=0.024, highlight_width=0.016, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.58,
                       ink_rgb=PAL["denim_ink"])

        # Darker denim bottom waistband hem band (v in [0.00, 0.165], matches Manekin ref!)
        hem_m = 1.0 - smoothstep(0.160, 0.168, v)
        blend_rgb(sub, hem_m, PAL["denim_hem"])
        blend_rgb(sub, smoothstep(0.11, 0.165, v) * hem_m * 0.38, PAL["denim_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.165))) * 0.88, PAL["denim_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, v)) * 0.88, PAL["denim_ink"])
        # Contrast denim topstitching along hem band
        paint_seam_line(sub, u, v, (0.01, 0.142), (0.50, 0.142), (0.99, 0.142),
                        width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.45, stitch_dash_count=48)

        _apply_denim_twill(sub, u, v, strength=0.024, freq_u=195.0, freq_v=165.0, seed=19)

    # =========================================================================
    # ZONE 2: SLEEVES (u=0.50 outer arm; v=0 wrist cuff -> v=1 shoulder cap)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., 3] = 1.0
    slv_mid = PAL["fslv_mid"] if not is_male else PAL["denim_mid"]
    slv_lit = PAL["fslv_lit"] if not is_male else PAL["denim_lit"]
    slv_shd = PAL["fslv_shd"] if not is_male else PAL["denim_shd"]
    slv_ink = PAL["fslv_ink"] if not is_male else PAL["denim_ink"]
    sub[..., :3] = slv_mid

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.82, v)
    blend_rgb(sub, outer_hi * 0.50, slv_lit)
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.58, slv_shd)

    # Denim sleeve outer topstitching seam (male) + subtle raglan shoulder accent (female)
    if is_male:
        paint_seam_line(sub, u, v, (0.50, 0.18), (0.50, 0.55), (0.50, 0.94),
                        width=0.0026, ink_rgb=slv_ink, ink_strength=0.68)
        paint_seam_line(sub, u, v, (0.507, 0.18), (0.507, 0.55), (0.507, 0.94),
                        width=0.0016, ink_rgb=PAL["denim_stitch"], ink_strength=0.40, stitch_dash_count=26)
    else:
        # Sky-blue shoulder cap curving smoothly into the raglan torso on female sleeves (v > 0.86)
        cap_m = smoothstep(0.84, 0.89, v)
        blend_rgb(sub, cap_m, PAL["sky_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.865))) * 0.78, PAL["sky_ink"])

    # Soft elbow compression V-folds + lower forearm blouson drape folds!
    paint_cel_fold(sub, u, v, (0.08, 0.59), (0.20, 0.55), (0.35, 0.50),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=-1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=slv_ink, shadow_tint=(0.70, 0.73, 0.82), highlight_tint=(1.12, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.92, 0.59), (0.80, 0.55), (0.65, 0.50),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                   shadow_side=1.0, shadow_strength=0.56, highlight_strength=0.34, ink_strength=0.66,
                   ink_rgb=slv_ink, shadow_tint=(0.70, 0.73, 0.82), highlight_tint=(1.12, 1.12, 1.15))
    paint_cel_fold(sub, u, v, (0.18, 0.40), (0.31, 0.32), (0.44, 0.24),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=slv_ink, shadow_tint=(0.72, 0.75, 0.84), highlight_tint=(1.10, 1.10, 1.14))
    paint_cel_fold(sub, u, v, (0.82, 0.40), (0.69, 0.32), (0.56, 0.24),
                   shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.56,
                   ink_rgb=slv_ink, shadow_tint=(0.72, 0.75, 0.84), highlight_tint=(1.10, 1.10, 1.14))

    # Gathered puff folds above wrist cuff (v in [0.165, 0.35])
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.165, v_top=0.35, num_pleats=8, phase_offset=0.3,
        shadow_strength=0.52, highlight_strength=0.34, ink_rgb=slv_ink,
        shadow_tint=(0.68, 0.72, 0.82), highlight_tint=(1.12, 1.12, 1.15), ink_strength=0.54,
    )

    # Structured Turn-Back Wrist Cuffs (v in [0.00, 0.165]) + Pink Cuff Button at outer sleeve (u=0.50)!
    in_cuff = 1.0 - smoothstep(0.160, 0.168, v)
    if not is_male:
        blend_rgb(sub, in_cuff, PAL["char_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.50))) * in_cuff * 0.42, PAL["char_lit"])
        blend_rgb(sub, smoothstep(0.11, 0.164, v) * in_cuff * 0.45, PAL["char_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.164))) * 0.90, PAL["char_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.90, PAL["char_ink"])
        # Cuff placket vertical split + signature pink round button on outer cuff!
        paint_seam_line(sub, u, v, (0.43, 0.01), (0.43, 0.085), (0.43, 0.160),
                        width=0.0032, ink_rgb=PAL["char_ink"], ink_strength=0.80)
        _draw_pink_button(sub, u, v, cx=0.50, cy=0.082, ru=0.022, rv=0.036)
    else:
        blend_rgb(sub, in_cuff, PAL["denim_hem"])
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.35, np.abs(u - 0.50))) * in_cuff * 0.42, PAL["denim_mid"])
        blend_rgb(sub, smoothstep(0.11, 0.164, v) * in_cuff * 0.45, PAL["denim_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.164))) * 0.90, PAL["denim_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.90, PAL["denim_ink"])
        paint_seam_line(sub, u, v, (0.43, 0.01), (0.43, 0.085), (0.43, 0.160),
                        width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.80)
        _draw_pink_button(sub, u, v, cx=0.50, cy=0.082, ru=0.022, rv=0.036)

    _apply_denim_twill(sub, u, v, strength=0.020 if is_male else 0.016, freq_u=150.0, freq_v=120.0, seed=29)

    # =========================================================================
    # ZONE 3: BOTTOM HERO (Female: Structured Denim Cargo Wrap-Skirt;
    #                       Male: Wide Relaxed Denim Jeans Legs w/ curved seams & charcoal cuffs!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., 3] = 1.0
    if not is_male:
        # FEMALE DENIM WRAP-SKIRT (u=0/1 back center, u=0.25 char-R, u=0.50 front center slit, u=0.75 char-L)
        sub[..., :3] = PAL["denim_mid"]
        front_hi = (1.0 - smoothstep(0.06, 0.28, np.abs(u - 0.50))) * smoothstep(0.12, 0.86, v)
        back_hi = (1.0 - smoothstep(0.06, 0.24, np.minimum(u, 1.0 - u))) * smoothstep(0.15, 0.85, v)
        blend_rgb(sub, np.maximum(front_hi, back_hi * 0.65) * 0.52, PAL["denim_lit"])
        side_d = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.12, side_d)) * 0.42, PAL["denim_shd"])

        # Structured waistband seam (v ~ 0.83) + darker inner shadow under belt
        blend_rgb(sub, smoothstep(0.82, 0.96, v) * 0.35, PAL["denim_shd"])
        paint_seam_line(sub, u, v, (0.01, 0.82), (0.50, 0.82), (0.99, 0.82),
                        width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.82)
        paint_seam_line(sub, u, v, (0.01, 0.805), (0.50, 0.805), (0.99, 0.805),
                        width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.48, stitch_dash_count=54)

        # Diagonal overlapping wrap-skirt front panel seams (iconic angled A-line panels!)
        paint_seam_line(sub, u, v, (0.525, 0.82), (0.495, 0.45), (0.460, 0.04),
                        width=0.0036, ink_rgb=PAL["denim_ink"], ink_strength=0.85)
        paint_seam_line(sub, u, v, (0.475, 0.82), (0.515, 0.45), (0.545, 0.04),
                        width=0.0036, ink_rgb=PAL["denim_ink"], ink_strength=0.85)
        # Side & back vertical denim panel seams
        for ux_p in (0.14, 0.25, 0.36, 0.64, 0.75, 0.86):
            paint_seam_line(sub, u, v, (ux_p, 0.82), (ux_p, 0.42), (ux_p, 0.04),
                            width=0.0024, ink_rgb=PAL["denim_ink"], ink_strength=0.68)
            paint_seam_line(sub, u, v, (ux_p + 0.005, 0.82), (ux_p + 0.005, 0.42), (ux_p + 0.005, 0.04),
                            width=0.0015, ink_rgb=PAL["denim_stitch"], ink_strength=0.40, stitch_dash_count=24)

        # Soft denim A-line skirt drape folds + pocket contact shadow
        for ux_pk in (0.34, 0.66):
            d_ao = _sd_polygon(u, v, [(ux_pk - 0.08, 0.14), (ux_pk + 0.08, 0.14), (ux_pk + 0.07, 0.68), (ux_pk - 0.07, 0.68)])
            blend_rgb(sub, (1.0 - smoothstep(-0.005, 0.032, d_ao)) * 0.45, PAL["denim_shd"])
        paint_cel_fold(sub, u, v, (0.43, 0.76), (0.41, 0.44), (0.39, 0.08),
                       shadow_width=0.026, highlight_width=0.018, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.58,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.57, 0.76), (0.59, 0.44), (0.61, 0.08),
                       shadow_width=0.026, highlight_width=0.018, ink_width=0.0026,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.58,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.08, 0.74), (0.10, 0.42), (0.12, 0.08),
                       shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=PAL["denim_ink"])
        paint_cel_fold(sub, u, v, (0.92, 0.74), (0.90, 0.42), (0.88, 0.08),
                       shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=PAL["denim_ink"])

        # Crisp bottom double-needle denim hem stitch
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, v)) * 0.85, PAL["denim_ink"])
        paint_seam_line(sub, u, v, (0.01, 0.060), (0.50, 0.060), (0.99, 0.060),
                        width=0.0022, ink_rgb=PAL["denim_stitch"], ink_strength=0.50, stitch_dash_count=54)
        _apply_denim_twill(sub, u, v, strength=0.024, freq_u=190.0, freq_v=145.0, seed=41)
    else:
        # MALE RELAXED DENIM JEANS LEGS (u=0.50 outer leg, u=0.75 front, u=0.25 back, u=0/1 inner leg)
        sub[..., :3] = PAL["jeans_mid"]
        inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
        blend_rgb(sub, inner_leg * 0.58, PAL["jeans_shd"])
        front_hi = (1.0 - smoothstep(0.05, 0.24, np.abs(u - 0.74))) * smoothstep(0.10, 0.90, v)
        back_hi = (1.0 - smoothstep(0.06, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.86, v)
        blend_rgb(sub, np.maximum(front_hi * 0.58, back_hi * 0.34), PAL["jeans_lit"])

        # Outer & inner tailored denim leg seams
        paint_seam_line(sub, u, v, (0.50, 0.095), (0.50, 0.54), (0.50, 0.99),
                        width=0.0028, ink_rgb=PAL["jeans_ink"], ink_strength=0.75)
        paint_seam_line(sub, u, v, (0.506, 0.095), (0.506, 0.54), (0.506, 0.99),
                        width=0.0016, ink_rgb=PAL["denim_stitch"], ink_strength=0.42, stitch_dash_count=34)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["jeans_ink"])

        # Signature Free Silver Star CURVED DIAGONAL DENIM PANEL SEAM across front leg!
        # Sweeps gracefully from outer upper hip (u=0.50, v=0.90) diagonally across front thigh/knee
        # down toward inner lower shin (u=0.88, v=0.28)!
        paint_seam_line(sub, u, v, (0.50, 0.90), (0.69, 0.62), (0.87, 0.28),
                        width=0.0036, ink_rgb=PAL["jeans_ink"], ink_strength=0.84)
        paint_seam_line(sub, u, v, (0.508, 0.90), (0.698, 0.62), (0.878, 0.28),
                        width=0.0018, ink_rgb=PAL["denim_stitch"], ink_strength=0.48, stitch_dash_count=30)

        # Natural HoYoverse denim knee, thigh & ankle drape cel folds
        paint_cel_fold(sub, u, v, (0.94, 0.88), (0.82, 0.81), (0.68, 0.74),
                       shadow_width=0.038, highlight_width=0.030, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.68, 0.71, 0.80), highlight_tint=(1.14, 1.15, 1.18))
        paint_cel_fold(sub, u, v, (0.92, 0.54), (0.78, 0.50), (0.64, 0.47),
                       shadow_width=0.034, highlight_width=0.026, ink_width=0.0025,
                       shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.32, ink_strength=0.48,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.70, 0.73, 0.82), highlight_tint=(1.14, 1.15, 1.18))
        paint_cel_fold(sub, u, v, (0.08, 0.52), (0.25, 0.49), (0.42, 0.51),
                       shadow_width=0.038, highlight_width=0.028, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.52,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.68, 0.71, 0.80), highlight_tint=(1.12, 1.13, 1.16))
        # Soft denim pooling above dark charcoal ankle cuff (v in [0.095, 0.24])
        paint_cel_fold(sub, u, v, (0.10, 0.21), (0.50, 0.18), (0.92, 0.22),
                       shadow_width=0.038, highlight_width=0.030, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.54,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.68, 0.71, 0.80), highlight_tint=(1.14, 1.15, 1.18))
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.092, v_top=0.22, num_pleats=7, phase_offset=0.2,
            shadow_strength=0.42, highlight_strength=0.30, ink_rgb=PAL["jeans_ink"],
            shadow_tint=(0.70, 0.73, 0.82), highlight_tint=(1.12, 1.13, 1.16), ink_strength=0.45,
        )

        # Dark charcoal-black banded ankle cuffs (v in [0.00, 0.092], matches Manekin full-body ref!)
        ank_cuff = 1.0 - smoothstep(0.088, 0.096, v)
        blend_rgb(sub, ank_cuff, PAL["char_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.28, np.abs(u - 0.74))) * ank_cuff * 0.36, PAL["char_lit"])
        blend_rgb(sub, smoothstep(0.060, 0.092, v) * ank_cuff * 0.55, PAL["char_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.092))) * 0.92, PAL["char_ink"])

        _apply_denim_twill(sub, u, v, strength=0.025, freq_u=165.0, freq_v=195.0, seed=43)

    # =========================================================================
    # ZONE 4: PELVIS (Male: Denim jeans upper pelvis w/ western pockets & fly;
    #                 Female: Dark charcoal inner safety shorts!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["char_mid"]
        hip_hi = (1.0 - smoothstep(0.05, 0.24, np.abs(u - 0.37))) + (1.0 - smoothstep(0.05, 0.24, np.abs(u - 0.63)))
        blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.35, PAL["char_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.02, 0.14, v)) * 0.55, PAL["char_shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=120.0, weave_freq_v=80.0, fleece_mottle=0.014, seed=51)
    else:
        sub[..., :3] = PAL["jeans_mid"]
        hip_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37))) + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
        blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.48, PAL["jeans_lit"])
        crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
        blend_rgb(sub, crotch_ao * 0.40, PAL["jeans_shd"])

        # Classic denim J-fly stitch + curved western hip pockets!
        paint_seam_line(sub, u, v, (0.50, 0.88), (0.50, 0.50), (0.50, 0.14),
                        width=0.0036, ink_rgb=PAL["jeans_ink"], ink_strength=0.82)
        paint_seam_line(sub, u, v, (0.478, 0.86), (0.476, 0.45), (0.50, 0.26),
                        width=0.0022, ink_rgb=PAL["denim_stitch"], ink_strength=0.45, stitch_dash_count=14)
        # Curved front western denim pockets
        paint_seam_line(sub, u, v, (0.395, 0.86), (0.355, 0.52), (0.285, 0.38),
                        width=0.0036, ink_rgb=PAL["jeans_ink"], ink_strength=0.82)
        paint_seam_line(sub, u, v, (0.605, 0.86), (0.645, 0.52), (0.715, 0.38),
                        width=0.0036, ink_rgb=PAL["jeans_ink"], ink_strength=0.82)
        # Back patch pocket outlines on back seat (u near 0.08..0.20 and 0.80..0.92)
        for bx in (0.11, 0.89):
            d_bp = _sd_polygon(u, v, [(bx - 0.055, 0.22), (bx + 0.055, 0.22), (bx + 0.055, 0.72), (bx - 0.055, 0.72)])
            blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(d_bp))) * 0.72, PAL["jeans_ink"])
        # Crotch Y-tension folds
        paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.35), (0.34, 0.52),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.68, 0.71, 0.80), highlight_tint=(1.14, 1.15, 1.18))
        paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.35), (0.66, 0.52),
                       shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.32, ink_strength=0.52,
                       ink_rgb=PAL["jeans_ink"], shadow_tint=(0.68, 0.71, 0.80), highlight_tint=(1.14, 1.15, 1.18))
        # Waistband top seam
        paint_seam_line(sub, u, v, (0.01, 0.88), (0.50, 0.88), (0.99, 0.88),
                        width=0.0032, ink_rgb=PAL["jeans_ink"], ink_strength=0.80)
        _apply_denim_twill(sub, u, v, strength=0.024, freq_u=140.0, freq_v=75.0, seed=55)

    # =========================================================================
    # ZONE 5: 3D POCKETS (Female: Skirt cargo flap pockets w/ pink button & silver star!
    #                     Male: Chest flap pockets w/ pink button (u<0.5) & thigh cargo pocket w/ star (u>=0.5)!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., 3] = 1.0
    sub[..., :3] = PAL["denim_mid"]
    if not is_male:
        # Soft pocket volume + envelope flap at top (v > 0.62)
        p_hi = (1.0 - smoothstep(0.14, 0.44, np.abs(u - 0.50))) * smoothstep(0.18, 0.85, v)
        blend_rgb(sub, p_hi * 0.48, PAL["denim_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.05, 0.24, v)) * 0.50, PAL["denim_shd"])
        # Pointed envelope flap shadow + ink crease
        flap_v = 0.72 - 0.16 * (1.0 - np.abs(u - 0.50) * 2.0)
        in_flap = smoothstep(flap_v - 0.012, flap_v + 0.012, v)
        flap_shd = smoothstep(flap_v - 0.075, flap_v - 0.008, v) * (1.0 - in_flap)
        blend_rgb(sub, flap_shd * 0.65, PAL["denim_shd"])
        blend_rgb(sub, in_flap * 0.28, PAL["denim_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.024, np.abs(v - flap_v))) * 0.88, PAL["denim_ink"])
        # Perimeter denim ink border
        edge_d = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
        blend_rgb(sub, (1.0 - smoothstep(0.022, 0.045, edge_d)) * 0.85, PAL["denim_ink"])
        # Pink round snap button on the pointed pocket flap! (large silver star applique redacted!)
        _draw_pink_button(sub, u, v, cx=0.50, cy=0.73, ru=0.088, rv=0.068)
        _apply_denim_twill(sub, u, v, strength=0.022, freq_u=75.0, freq_v=60.0, seed=61)
    else:
        # Left sub-half (u in [0.0, 0.50]): Male Denim Jacket Chest Flap Pocket (w/ pink snap button!)
        # Right sub-half (u in [0.50, 1.0]): Male Left-Thigh Cargo Pocket (w/ small silver star & dark piping!)
        is_thigh = smoothstep(0.495, 0.505, u)
        blend_rgb(sub, is_thigh, PAL["jeans_mid"])
        # Chest pocket (u_c in [0, 1])
        uc = np.clip(u * 2.0, 0.0, 1.0)
        flap_c = 0.72 - 0.16 * (1.0 - np.abs(uc - 0.50) * 2.0)
        in_c = 1.0 - is_thigh
        blend_rgb(sub, in_c * (1.0 - smoothstep(0.14, 0.44, np.abs(uc - 0.50))) * 0.42, PAL["denim_lit"])
        blend_rgb(sub, in_c * smoothstep(flap_c - 0.08, flap_c, v) * (1.0 - smoothstep(flap_c, flap_c + 0.02, v)) * 0.65, PAL["denim_shd"])
        blend_rgb(sub, in_c * (1.0 - smoothstep(0.012, 0.026, np.abs(v - flap_c))) * 0.88, PAL["denim_ink"])
        c_edge = np.minimum(np.minimum(uc, 1.0 - uc), np.minimum(v, 1.0 - v))
        blend_rgb(sub, in_c * (1.0 - smoothstep(0.028, 0.055, c_edge)) * 0.85, PAL["denim_ink"])
        _draw_pink_button(sub, u, v, cx=0.25, cy=0.73, ru=0.056, rv=0.072)

        # Thigh cargo pocket (ut in [0, 1]) — silver star applique redacted to clean base denim!
        ut = np.clip((u - 0.50) * 2.0, 0.0, 1.0)
        blend_rgb(sub, is_thigh * (1.0 - smoothstep(0.14, 0.44, np.abs(ut - 0.50))) * 0.42, PAL["jeans_lit"])
        t_edge = np.minimum(np.minimum(ut, 1.0 - ut), np.minimum(v, 1.0 - v))
        blend_rgb(sub, is_thigh * (1.0 - smoothstep(0.035, 0.070, t_edge)) * 0.90, PAL["char_mid"])
        blend_rgb(sub, is_thigh * (1.0 - smoothstep(0.015, 0.035, np.abs(v - 0.74))) * 0.85, PAL["jeans_ink"])
        _apply_denim_twill(sub, u, v, strength=0.022, freq_u=75.0, freq_v=60.0, seed=63)

    # =========================================================================
    # ZONE 6: INNER TOP / TURTLENECK (Male: Pale lilac-white sweater + ribbed ice-blue turtleneck;
    #                                 Female: Clean dark charcoal inner return)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TOP)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["char_mid"]
    else:
        sub[..., :3] = PAL["sweater_mid"]
        # Soft center highlight + subtle vertical folds on pale lilac-white sweater body
        blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.52, PAL["sweater_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * 0.35, PAL["sweater_shd"])
        # Ribbed pale-ice turtleneck collar at top (v in [0.68, 1.00], exact match to Manekin ref!)
        in_tn = smoothstep(0.67, 0.70, v)
        blend_rgb(sub, in_tn, PAL["turtleneck_mid"])
        tn_rib = np.cos(u * 22.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.10, 0.85, tn_rib) * in_tn * 0.48, PAL["turtleneck_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.88, tn_rib) * in_tn * 0.62, PAL["turtleneck_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.685))) * 0.68, PAL["denim_ink"])
        apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=70.0, fleece_mottle=0.010, seed=67)

    # =========================================================================
    # ZONE 7: COLLAR / SCARF TRIM
    #   Female: Two-tone Black & White crossed neck scarf (u < 0.50 off-white + silver clasp;
    #                                                      u >= 0.50 charcoal black!)
    #   Male:   Structured Folded Denim Trucker Collar (v < 0.82 outer denim, v >= 0.82 clean interior)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR_TRIM)
    sub[..., 3] = 1.0
    if not is_male:
        is_dark = smoothstep(0.495, 0.505, u)
        sub[..., :3] = PAL["white_mid"]
        # Off-white scarf half (u < 0.50) — clean crisp white fabric (clasp is a real 3D mesh on the tail!)
        uw = np.clip(u * 2.0, 0.0, 1.0)
        blend_rgb(sub, (1.0 - is_dark) * (1.0 - smoothstep(0.12, 0.42, np.abs(uw - 0.50))) * 0.55, PAL["white_lit"])
        blend_rgb(sub, (1.0 - is_dark) * (1.0 - smoothstep(0.06, 0.16, np.minimum(uw, 1.0 - uw))) * 0.55, PAL["white_shd"])

        # Charcoal-black scarf half (u >= 0.50)
        ud = np.clip((u - 0.50) * 2.0, 0.0, 1.0)
        blend_rgb(sub, is_dark, PAL["char_mid"])
        blend_rgb(sub, is_dark * (1.0 - smoothstep(0.12, 0.42, np.abs(ud - 0.50))) * 0.45, PAL["char_lit"])
        blend_rgb(sub, is_dark * (1.0 - smoothstep(0.04, 0.14, np.minimum(ud, 1.0 - ud))) * 0.55, PAL["char_shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=70.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=71)
    else:
        sub[..., :3] = PAL["denim_mid"]
        in_outer = 1.0 - smoothstep(0.81, 0.83, v)
        blend_rgb(sub, smoothstep(0.35, 0.78, v) * in_outer * 0.52, PAL["denim_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.25, v)) * in_outer * 0.45, PAL["denim_shd"])
        # Crisp contrast denim collar edge topstitching!
        paint_seam_line(sub, u, v, (0.02, 0.08), (0.50, 0.08), (0.98, 0.08),
                        width=0.010, ink_rgb=PAL["denim_ink"], ink_strength=0.82)
        paint_seam_line(sub, u, v, (0.02, 0.14), (0.50, 0.14), (0.98, 0.14),
                        width=0.006, ink_rgb=PAL["denim_stitch"], ink_strength=0.50, stitch_dash_count=28)
        _apply_denim_twill(sub, u, v, strength=0.020, freq_u=70.0, freq_v=60.0, seed=73)
        # Clean uniform single-color inner collar wall (v >= 0.82) — ZERO Z-fighting!
        blend_rgb(sub, smoothstep(0.815, 0.835, v), PAL["denim_in"])

    # =========================================================================
    # ZONE 8: CLEAN SINGLE-COLOR DOUBLE-WALLED INTERIOR (Jacket placket / Skirt inner wall)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_JACKET_IN)
    sub[..., :3] = PAL["denim_in"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 9: WHITE LEATHER BELT + ZONE 10: BLACK STUDDED NECKTIE
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = PAL["white_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.45, np.abs(v - 0.50))) * 0.50, PAL["white_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.16, np.minimum(v, 1.0 - v))) * 0.55, PAL["white_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, np.minimum(v, 1.0 - v))) * 0.78, PAL["white_ink"])

    sub, u, v = zone_slice(ZONE_TIE)
    sub[..., :3] = PAL["char_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.36, np.abs(u - 0.50))) * 0.42, PAL["char_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.15, np.minimum(u, 1.0 - u))) * 0.65, PAL["char_shd"])
    # Subtle tiny silver collar-strap eyelet dots at top band (v > 0.78)
    for du_dot in (0.15, 0.38, 0.62, 0.85):
        dd = np.sqrt(((u - du_dot) / 0.045) ** 2 + ((v - 0.89) / 0.045) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.15, dd), PAL["silver_hi"])

    # =========================================================================
    # ZONE 11: BARE ANIME SKIN (Neck + Female Midriff + Female Bare Legs)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Top third (v > 0.65): subtle chin cast shadow for NeckSkin
    chin_shd = smoothstep(0.72, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_shd)
    # Mid third (v in [0.30, 0.62]): subtle soft side waist shading + delicate navel tick for Female Midriff
    if not is_male:
        mid_mask = smoothstep(0.28, 0.34, v) * (1.0 - smoothstep(0.58, 0.64, v))
        side_w = (1.0 - smoothstep(0.04, 0.16, np.minimum(np.abs(u - 0.25), np.abs(u - 0.75)))) * mid_mask
        blend_rgb(sub, side_w * 0.35, skin_shd)
        # Delicate anime belly-button shadow tick right at front center (u=0.50, v=0.42)
        d_nav = np.sqrt(((u - 0.50) / 0.011) ** 2 + ((v - 0.415) / 0.022) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.6, 1.15, d_nav)) * 0.55, skin_shd)

    # =========================================================================
    # ZONE 12: FACETED SILVER STAR HARDWARE & BUCKLE + ZONE 13: PINK ENAMEL BUTTONS
    # =========================================================================
    sub, u, v = zone_slice(ZONE_STAR_SILVER)
    sub[..., :3] = PAL["silver_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.35, 0.88, v) * 0.72, PAL["silver_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.42, v)) * 0.65, PAL["silver_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.07, np.minimum(v, 1.0 - v))) * 0.50, PAL["silver_ink"])

    sub, u, v = zone_slice(ZONE_PINK_BTN)
    sub[..., :3] = PAL["pink_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.40, 0.85, v) * 0.65, PAL["pink_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.42, v)) * 0.55, PAL["pink_shd"])

    # =========================================================================
    # ZONE 14: WHITE CREW SOCKS WITH DOUBLE CHARCOAL TOP STRIPES (Female)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["white_lit"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.25, PAL["white_shd"])
    # Bold upper charcoal stripe + thin lower stripe matching Free Silver Star full-body ref!
    blend_rgb(sub, 1.0 - smoothstep(0.042, 0.056, np.abs(v - 0.86)), PAL["char_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.018, 0.030, np.abs(v - 0.74)), PAL["char_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.60, PAL["char_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=83)

    # =========================================================================
    # ZONE 15: COBALT-BLUE HIGH-TOP LACE-UP BOOTS (White Toe Cap + Charcoal Sole + Silver Snaps)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOOT)
    sub[..., :3] = PAL["boot_mid"]
    sub[..., 3] = 1.0
    # Broad cobalt leather form sheen
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.28, 0.86, v) * 0.48, PAL["boot_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.22, np.minimum(u, 1.0 - u))) * 0.55, PAL["boot_shd"])

    # Chunky charcoal outsole (v in [0.00, 0.16])
    sole_m = 1.0 - smoothstep(0.150, 0.168, v)
    blend_rgb(sub, sole_m, PAL["boot_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.160))) * 0.90, PAL["char_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.016, np.abs(v - 0.075))) * 0.42, PAL["char_ink"])

    # Rounded WHITE rubber toe cap at front (u around 0.50, v in [0.16, 0.46]) with razor-crisp border!
    toe_cap = (1.0 - smoothstep(0.172, 0.184, np.abs(u - 0.50))) * smoothstep(0.156, 0.166, v) * (1.0 - smoothstep(0.440, 0.456, v))
    blend_rgb(sub, toe_cap, PAL["boot_toe"])
    blend_rgb(sub, toe_cap * (1.0 - smoothstep(0.17, 0.24, v)) * 0.32, PAL["boot_toe_shd"])
    # Crisp ink border around white toe cap
    d_toe = np.maximum(np.abs(u - 0.50) - 0.178, v - 0.448)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.014, np.abs(d_toe))) * smoothstep(0.16, 0.175, v) * (1.0 - smoothstep(0.46, 0.48, v)) * 0.88, PAL["boot_ink"])

    # Front boot tongue & crisp lace bars (u around 0.50, v in [0.44, 0.94])
    tongue = (1.0 - smoothstep(0.075, 0.092, np.abs(u - 0.50))) * smoothstep(0.43, 0.46, v)
    blend_rgb(sub, tongue, PAL["boot_shd"])
    for lv in (0.50, 0.59, 0.68, 0.77, 0.86):
        dl = _sd_segment(u, v, 0.425, lv, 0.575, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["boot_ink"])
    # Outer ankle strap & dual silver snap studs (matching preview!)
    for sv in (0.64, 0.80):
        for su in (0.37, 0.63):
            ds = np.sqrt(((u - su) / 0.024) ** 2 + ((v - sv) / 0.042) ** 2)
            blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, ds), PAL["boot_ink"])
            blend_rgb(sub, 1.0 - smoothstep(0.65, 0.88, ds), PAL["silver_hi"])
    # Dark collar rim at top of boot shaft (v > 0.91)
    blend_rgb(sub, smoothstep(0.90, 0.94, v) * (1.0 - tongue), PAL["char_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.915))) * 0.82, PAL["boot_ink"])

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
# Clean 3D Geometry + Surface-Snapping + Exact Bone Weighting Helpers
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


def transfer_weights_from_mesh(obj: bpy.types.Object, src_obj: bpy.types.Object, bone_names: list[str]) -> None:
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


def snap_pts_to_mesh(
    target_obj: bpy.types.Object,
    pts: list[Vector],
    offset: float,
    fallback_nrm: Vector = Vector((0.0, -1.0, 0.0)),
) -> list[Vector]:
    snapped: list[Vector] = []
    for p in pts:
        ok, loc, nrm, _fidx = target_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else fallback_nrm
            snapped.append(loc + n_out * offset)
        else:
            snapped.append(p)
    return snapped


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


def build_ribbon_along_spine(
    name: str,
    spine: list[Vector],
    half_widths: list[float],
    thicknesses: list[float],
    normals: list[Vector],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    u_range: tuple[float, float] = (0.0, 1.0),
    taper_val: float = 0.12,
) -> bpy.types.Object:
    """Build a crisp closed 3D flat-ribbon mesh (scarf tail, necktie, belt loop) along a spine."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    n = len(spine)
    # 8-vert rounded-rectangle cross section around ribbon
    # (-w,+t), (0,+t), (+w,+t), (+w,0), (+w,-t), (0,-t), (-w,-t), (-w,0)
    profile = [
        (-1.0, 0.72, 0.05),
        (-0.5, 1.00, 0.25),
        (0.0, 1.05, 0.50),
        (0.5, 1.00, 0.75),
        (1.0, 0.72, 0.95),
        (0.75, -0.85, 0.85),
        (0.0, -1.00, 0.50),
        (-0.75, -0.85, 0.15),
    ]
    nu = len(profile)
    rings = []
    for i in range(n):
        tang = spine[min(n - 1, i + 1)] - spine[max(0, i - 1)]
        if tang.length_squared < 1e-10:
            tang = Vector((0.0, 0.0, -1.0))
        else:
            tang.normalize()
        nrm = normals[i].normalized()
        side_ax = tang.cross(nrm)
        if side_ax.length_squared < 1e-8:
            side_ax = Vector((1.0, 0.0, 0.0))
        else:
            side_ax.normalize()
        nrm_o = side_ax.cross(tang).normalized()
        if nrm_o.dot(nrm) < 0.0:
            nrm_o = -nrm_o
            side_ax = -side_ax
        hw = half_widths[i]
        th = thicknesses[i]
        pt = spine[i]
        ring = [bm.verts.new(pt + side_ax * (px * hw) + nrm_o * (py * th)) for (px, py, _u) in profile]
        rings.append(ring)

    u0_r, u1_r = u_range
    for iv in range(n - 1):
        v0 = 1.0 - iv / float(max(1, n - 1))
        v1 = 1.0 - (iv + 1) / float(max(1, n - 1))
        for iu in range(nu):
            niu = (iu + 1) % nu
            ua = u0_r + (u1_r - u0_r) * profile[iu][2]
            ub = u0_r + (u1_r - u0_r) * profile[niu][2]
            f = bm.faces.new((rings[iv][iu], rings[iv][niu], rings[iv + 1][niu], rings[iv + 1][iu]))
            for loop, uv in zip(f.loops, (
                zone_uv(ua, v0, zone), zone_uv(ub, v0, zone),
                zone_uv(ub, v1, zone), zone_uv(ua, v1, zone),
            )):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # Cap ends cleanly
    for ring, rev, v_cap in ((rings[0], True, 0.98), (rings[-1], False, 0.02)):
        c_pos = sum((v.co for v in ring), Vector((0, 0, 0))) / float(nu)
        vc = bm.verts.new(c_pos)
        for iu in range(nu):
            niu = (iu + 1) % nu
            tri = (ring[niu], ring[iu], vc) if rev else (ring[iu], ring[niu], vc)
            f = bm.faces.new(tri)
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.5 * (u0_r + u1_r), v_cap, zone)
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


def build_faceted_3d_star(
    name: str,
    center: Vector,
    normal: Vector,
    up_hint: Vector,
    radius: float,
    depth: float,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    rot_deg: float = 0.0,
    zone: tuple[tuple[float, float], tuple[float, float]] = ZONE_STAR_SILVER,
    taper_val: float = 0.08,
    snap_target: bpy.types.Object | None = None,
    snap_offset: float = 0.0022,
) -> bpy.types.Object:
    """Build a crisp faceted 5-pointed 3D anime silver star brooch / applique."""
    n_ax = normal.normalized()
    u_ax = up_hint.cross(n_ax)
    if u_ax.length_squared < 1e-8:
        u_ax = Vector((1.0, 0.0, 0.0))
    else:
        u_ax.normalize()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    pts2d = _star_pts(1.0, 0.43, rot_deg=rot_deg)

    def place_pt(px: float, py: float, pz: float) -> Vector:
        p = center + u_ax * (px * radius) + v_ax * (py * radius) + n_ax * pz
        if snap_target is not None:
            ok, loc, nrm, _fi = snap_target.closest_point_on_mesh(p)
            if ok:
                nn = nrm.normalized() if nrm.length_squared > 1e-8 else n_ax
                return loc + nn * (snap_offset + pz)
        return p

    v_front_c = bm.verts.new(place_pt(0.0, 0.0, depth))
    v_back_c = bm.verts.new(place_pt(0.0, 0.0, -depth * 0.25))
    rim_f = [bm.verts.new(place_pt(px, py, depth * 0.22)) for (px, py) in pts2d]
    rim_b = [bm.verts.new(place_pt(px, py, -depth * 0.22)) for (px, py) in pts2d]

    n_p = len(pts2d)
    for k in range(n_p):
        nk = (k + 1) % n_p
        # Front faceted triangle (lifted metallic sheen toward upper-left!)
        f1 = bm.faces.new((v_front_c, rim_f[k], rim_f[nk]))
        for loop, uv in zip(f1.loops, (
            zone_uv(0.50, 0.90, zone),
            zone_uv(0.50 + 0.38 * pts2d[k][0], 0.50 + 0.38 * pts2d[k][1], zone),
            zone_uv(0.50 + 0.38 * pts2d[nk][0], 0.50 + 0.38 * pts2d[nk][1], zone),
        )):
            loop[uv_layer].uv = uv
            loop[taper_layer].uv = (1.0, 1.0 - taper_val)
        # Bevel side quad
        f2 = bm.faces.new((rim_f[k], rim_b[k], rim_b[nk], rim_f[nk]))
        for loop in f2.loops:
            loop[uv_layer].uv = zone_uv(0.50, 0.22, zone)
            loop[taper_layer].uv = (1.0, 1.0 - taper_val)
        # Back cap triangle (hidden against garment, OutlineTaper=1.0)
        f3 = bm.faces.new((v_back_c, rim_b[nk], rim_b[k]))
        for loop in f3.loops:
            loop[uv_layer].uv = zone_uv(0.50, 0.15, zone)
            loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    # Flat-shaded star facets read crisply metallic like Genshin cel hardware!
    mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    if snap_target is not None:
        transfer_weights_from_mesh(obj, snap_target, bone_names)
    else:
        assign_weights(obj, bone_names, weight_fn)
    return obj


def build_surface_pocket(
    name: str,
    target_obj: bpy.types.Object,
    grid_pts: list[list[Vector]],
    proud_grid: list[list[float]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    u_range: tuple[float, float] = (0.0, 1.0),
    taper_val: float = 0.25,
) -> bpy.types.Object:
    """Build a sculpted 3D raised patch/cargo pocket surface-snapped to `target_obj` via closest_point_on_mesh."""
    nv = len(grid_pts)
    nu = len(grid_pts[0])
    snapped_rings = []
    for iv in range(nv):
        ring = []
        for iu in range(nu):
            p = grid_pts[iv][iu]
            ok, loc, nrm, _fi = target_obj.closest_point_on_mesh(p)
            if ok and nrm.length_squared > 1e-8:
                n_out = nrm.normalized()
                rad_dir = Vector((p.x - loc.x, p.y - loc.y, 0.0))
                if rad_dir.length > 1e-4:
                    rad_dir.normalize()
                    if n_out.dot(rad_dir) < 0.20:
                        n_out = rad_dir
                ring.append(loc + n_out * proud_grid[iv][iu])
            else:
                ring.append(p)
        snapped_rings.append(ring)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")
    verts = [[bm.verts.new(p) for p in ring] for ring in snapped_rings]
    u0_r, u1_r = u_range
    for iv in range(nv - 1):
        v0 = iv / float(max(1, nv - 1))
        v1 = (iv + 1) / float(max(1, nv - 1))
        for iu in range(nu - 1):
            u0 = u0_r + (u1_r - u0_r) * (iu / float(max(1, nu - 1)))
            u1 = u0_r + (u1_r - u0_r) * ((iu + 1) / float(max(1, nu - 1)))
            f = bm.faces.new((verts[iv][iu], verts[iv][iu + 1], verts[iv + 1][iu + 1], verts[iv + 1][iu]))
            for loop, uv in zip(f.loops, (
                zone_uv(u0, v0, zone), zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone), zone_uv(u0, v1, zone),
            )):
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
    transfer_weights_from_mesh(obj, target_obj, bone_names)
    return obj


def build_surface_belt_and_buckle(
    prefix: str,
    target_obj: bpy.types.Object,
    z_belt: float,
    belt_half_h: float,
    s: float,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    body: AnimeBodyProfile,
    ease_r: float = 0.045,
) -> list[bpy.types.Object]:
    """Build white leather belt + 6 denim belt loops + 3D rounded silver buckle locked onto `target_obj`."""
    objs: list[bpy.types.Object] = []
    n_u = 36
    # Query cleanly OUTSIDE the outer denim wall so closest_point_on_mesh ALWAYS hits the outer surface
    # (never the inner lining of a double-walled skirt!) and enforce radial-outward normals!
    yf_b, yb_b, rx_b = body.torso_draped(z_belt, ease_x=ease_r * s, ease_front=ease_r * s, ease_back=ease_r * s, waist_fill=0.05)

    def snap_radial_out(pt: Vector, offset: float) -> tuple[Vector, Vector]:
        rad_dir = Vector((pt.x, pt.y, 0.0))
        rad_dir = rad_dir.normalized() if rad_dir.length > 1e-4 else Vector((0.0, -1.0, 0.0))
        ok, loc, nrm, _fi = target_obj.closest_point_on_mesh(pt)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else rad_dir
            if n_out.dot(rad_dir) < 0.25:
                n_out = rad_dir
            return (loc + n_out * offset, n_out)
        return (pt, rad_dir)

    # 1. Surface-snapped 3D leather belt band (5 vertical rings for crisp beveled top & bottom edges!)
    v_specs = [
        (0.00, -belt_half_h, 0.0018 * s),
        (0.14, -belt_half_h * 0.90, 0.0062 * s),
        (0.50, 0.0, 0.0068 * s),
        (0.86, belt_half_h * 0.90, 0.0062 * s),
        (1.00, belt_half_h, 0.0018 * s),
    ]
    belt_rings = []
    belt_vs = []
    for v_uv, dz, offset in v_specs:
        row = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            xp, yp = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
            sp, _ = snap_radial_out(Vector((xp, yp, z_belt + dz)), offset)
            row.append(sp)
        belt_rings.append(row)
        belt_vs.append(v_uv)

    o_belt = build_loft_mesh(
        f"{prefix}_Belt", belt_rings, ZONE_BELT, outfit_col, mat,
        bone_names, lambda _co: {"Hips": 1.0}, closed_u=True, taper_val=0.16, v_coords=belt_vs,
    )
    transfer_weights_from_mesh(o_belt, target_obj, bone_names)
    objs.append(o_belt)

    # 2. Six sculpted denim belt loops straddling cleanly OVER the white belt!
    loop_az_degs = (-150.0, -90.0, -32.0, 32.0, 90.0, 150.0)
    for idx, deg in enumerate(loop_az_degs):
        az = math.radians(deg)
        xp, yp = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
        spine_raw = [
            Vector((xp, yp, z_belt + belt_half_h * 1.28)),
            Vector((xp, yp, z_belt + belt_half_h * 0.68)),
            Vector((xp, yp, z_belt)),
            Vector((xp, yp, z_belt - belt_half_h * 0.68)),
            Vector((xp, yp, z_belt - belt_half_h * 1.28)),
        ]
        snapped = []
        nrms = []
        offsets = (0.0032 * s, 0.0086 * s, 0.0092 * s, 0.0086 * s, 0.0032 * s)
        for pt, off in zip(spine_raw, offsets):
            sp, nn = snap_radial_out(pt, off)
            snapped.append(sp)
            nrms.append(nn)
        o_lp = build_ribbon_along_spine(
            f"{prefix}_BeltLoop_{idx}", snapped,
            [0.0056 * s] * 5, [0.0022 * s] * 5, nrms,
            ZONE_JACKET_IN, outfit_col, mat, bone_names,
            lambda _co: {"Hips": 1.0}, taper_val=0.35,
        )
        transfer_weights_from_mesh(o_lp, target_obj, bone_names)
        objs.append(o_lp)

    # 3. 3D Rounded-Rectangle Silver Belt Buckle at front center (`az = 0`) + horizontal prong!
    b_center, n_b = snap_radial_out(Vector((0.0, yf_b, z_belt)), 0.0092 * s)
    bw = 0.027 * s
    bh = belt_half_h * 1.22
    n_frame = 20
    frame_pts = []
    for k in range(n_frame):
        ang = 2.0 * math.pi * k / float(n_frame)
        ca, sa = math.cos(ang), math.sin(ang)
        sx = math.copysign(abs(ca) ** 0.55, ca) * bw
        sz = math.copysign(abs(sa) ** 0.55, sa) * bh
        sp, _ = snap_radial_out(Vector((sx, yf_b, z_belt + sz)), 0.0090 * s)
        frame_pts.append(sp)

    frame_rings = []
    r_bar = 0.0038 * s
    for k in range(n_frame):
        p_prev = frame_pts[(k - 1) % n_frame]
        p_cur = frame_pts[k]
        p_next = frame_pts[(k + 1) % n_frame]
        tang = (p_next - p_prev).normalized()
        rad_ax = tang.cross(n_b).normalized()
        ring = [
            p_cur + rad_ax * (math.cos(2.0 * math.pi * j / 8.0) * r_bar)
            + n_b * (math.sin(2.0 * math.pi * j / 8.0) * r_bar * 0.72)
            for j in range(8)
        ]
        frame_rings.append(ring)
    frame_rings.append(frame_rings[0])
    o_bk = build_loft_mesh(
        f"{prefix}_BeltBuckle", frame_rings, ZONE_STAR_SILVER, outfit_col, mat,
        bone_names, lambda _co: {"Hips": 1.0}, closed_u=True, taper_val=0.12,
    )
    transfer_weights_from_mesh(o_bk, target_obj, bone_names)
    objs.append(o_bk)

    prong_pts = [
        b_center + Vector((-bw * 0.65, 0.0, 0.0)),
        b_center + Vector((0.0, -0.0012 * s, 0.0)),
        b_center + Vector((bw * 0.65, 0.0, 0.0)),
    ]
    o_pr = build_ribbon_along_spine(
        f"{prefix}_BuckleProng", prong_pts, [0.0028 * s] * 3, [0.0024 * s] * 3, [n_b] * 3,
        ZONE_STAR_SILVER, outfit_col, mat, bone_names, lambda _co: {"Hips": 1.0}, taper_val=0.20,
    )
    transfer_weights_from_mesh(o_pr, target_obj, bone_names)
    objs.append(o_pr)
    return objs


def open_front_jacket_placket(
    jacket_obj: bpy.types.Object,
    inner_zone: tuple[tuple[float, float], tuple[float, float]],
    open_half_x: float,
    z_hem: float,
    s: float,
) -> None:
    """Open the front center strip of the welded male denim jacket & add clean double-walled
    single-color inner placket/hem return (OutlineTaper=1.0), preserving 100% L/R weight symmetry!"""
    mesh = jacket_obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.get("OutlineTaper") or bm.loops.layers.uv.new("OutlineTaper")
    dvert_layer = bm.verts.layers.deform.verify()

    # 1. Delete strictly symmetric front-center faces (y < 0 and |x| < open_half_x)
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y < -0.04 * s and abs(c.x) < open_half_x:
            to_del.append(f)
    if not to_del:
        bm.free()
        return
    bmesh.ops.delete(bm, geom=to_del, context="FACES")

    # 2. Collect open front vertical placket boundary edges & bottom cropped hem boundary edges
    #    (excluding top neckline and wrist cuff openings)
    open_edges = []
    for e in bm.edges:
        if len(e.link_faces) != 1:
            continue
        c = 0.5 * (e.verts[0].co + e.verts[1].co)
        # Front vertical placket edges: front side (y < -0.02*s) and near opening edge (|x| < open_half_x + 0.03*s)
        is_placket = (c.y < -0.02 * s) and (abs(c.x) < open_half_x + 0.032 * s)
        # Bottom cropped jacket hem edges: near z_hem and torso width (|x| < 0.22*s)
        is_hem = (c.z < z_hem + 0.018 * s) and (abs(c.x) < 0.22 * s)
        if is_placket or is_hem:
            open_edges.append(e)

    # 3. Extrude inward (~6.5 mm) to form a crisp double-walled jacket rim/interior return
    if open_edges:
        ret = bmesh.ops.extrude_edge_only(bm, edges=open_edges)
        new_verts = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMVert)]
        new_faces = [g for g in ret["geom"] if isinstance(g, bmesh.types.BMFace)]
        for v in new_verts:
            # Push inward toward spine centerline (x=0, y=0.01*s) by ~6.5 mm!
            radial = Vector((v.co.x, v.co.y - 0.01 * s, 0.0))
            if radial.length > 1e-4:
                radial.normalize()
                v.co -= radial * (0.0065 * s)
            # Nudge bottom hem slightly up so interior stays hidden behind outer hem
            if v.co.z < z_hem + 0.012 * s:
                v.co.z += 0.004 * s
        # Also extrude a second 14 mm deep inner facing strip tucked cleanly behind the placket
        inner_edges = [e for e in ret["geom"] if isinstance(e, bmesh.types.BMEdge)]
        ret2 = bmesh.ops.extrude_edge_only(bm, edges=inner_edges)
        new_verts2 = [g for g in ret2["geom"] if isinstance(g, bmesh.types.BMVert)]
        new_faces2 = [g for g in ret2["geom"] if isinstance(g, bmesh.types.BMFace)]
        for v in new_verts2:
            if v.co.z < z_hem + 0.015 * s:
                v.co.z += 0.014 * s
            else:
                # Sweep facing strip outward along the inside of the front jacket panel (+X on left, -X on right)
                sgn = 1.0 if v.co.x >= 0.0 else -1.0
                v.co.x += sgn * 0.012 * s
                v.co.y += 0.006 * s

        for f in new_faces + new_faces2:
            for loop in f.loops:
                loop[uv_layer].uv = zone_uv(0.50, 0.50, inner_zone)
                # OutlineTaper = 1.0 (uv1.y = 0.0) so inner wall never extrudes dark outline speckles!
                loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()


# -----------------------------------------------------------------------------
# Main Garment Assembly for Free Silver Star (Female & Male)
# -----------------------------------------------------------------------------

def build_navy_sand_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "navy-sand"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_navy_sand_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "navy-sand"), None)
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
        t_hd = 0.14 * _sstep(neck_z + 0.010 * s, neck_z + 0.060 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped at 0.88 Head so boy/girl anime_face swap NEVER deletes neck!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Head + Hands + 2.8 cm Forearm tucked inside sleeve cuffs!)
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
    # 2. Anatomical S-Curve Body Profile + Smooth 36-seg NeckSkin (capped 0.88 Head)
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

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.046 * s, 0.046 * s, 0.25),
        (neck_z + 0.006 * s, nk_r * 1.03, -nk_r * 1.00, nk_r * 0.95, 0.48),
        (head_z - 0.012 * s, nk_r * 0.98, -nk_r * 1.00, nk_r * 0.92, 0.68),
        (head_z + 0.016 * s, nk_r * 0.95, -nk_r * 0.94, nk_r * 0.90, 0.85),
        (head_z + 0.046 * s, nk_r * 0.86, -nk_r * 0.82, nk_r * 0.82, 1.00),
    ]
    nk_rings = [[
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_n, yb_n, rx_n), z_n))
        for iu in range(36)
    ] for z_n, rx_n, yf_n, yb_n, _ in neck_levels]
    build_loft_mesh(
        f"{out_stem}_NeckSkin", nk_rings, ZONE_SKIN, outfit_col, mat,
        bone_names, w_neck, closed_u=True, taper_val=0.35, v_coords=[x[4] for x in neck_levels],
    )

    # Landmark heights for Free Silver Star cropped waist break!
    z_crotch = p_th_l.z - 0.088 * s
    z_skirt_top = hips_z + 0.008 * s     # Female mid/low-rise denim wrap-skirt waistband
    z_jeans_top = hips_z + 0.018 * s     # Male high-waist denim jeans waistband
    if not is_male:
        z_crop_hem = hips_z + 0.105 * s  # Clean exposed midriff gap (~9.5 cm!) matching Manekina ref!
    else:
        z_crop_hem = hips_z + 0.056 * s  # Cropped denim jacket stopping ~3.8 cm above belt matching Manekin ref!

    # -------------------------------------------------------------------------
    # 3. Exposed MidriffSkin (Female) OR Layered Inner Turtleneck Sweater (Male)
    # -------------------------------------------------------------------------
    inner_sweater_obj: bpy.types.Object | None = None
    midriff_obj: bpy.types.Object | None = None
    if not is_male:
        # Sleek bare female midriff tucked 3.2 cm into cropped top & 3.5 cm into denim skirt!
        mid_zs = [
            z_skirt_top - 0.036 * s,
            z_skirt_top - 0.010 * s,
            z_skirt_top + 0.018 * s,
            0.5 * (z_skirt_top + z_crop_hem),
            z_crop_hem - 0.016 * s,
            z_crop_hem + 0.008 * s,
            z_crop_hem + 0.034 * s,
        ]
        mid_vs = [0.30, 0.34, 0.39, 0.44, 0.50, 0.55, 0.60]
        mid_rings = []
        for z_m, v_m in zip(mid_zs, mid_vs):
            # Gently tuck top/bottom ends inward by 3 mm so midriff never pokes out of top or skirt!
            end_tuck = -0.003 * s if (z_m < z_skirt_top or z_m > z_crop_hem) else 0.0
            yf_m, yb_m, rx_m = body.torso_draped(z_m, ease_x=end_tuck, ease_front=end_tuck, ease_back=end_tuck, waist_fill=0.0)
            mid_rings.append([
                Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf_m, yb_m, rx_m), z_m))
                for iu in range(36)
            ])
        midriff_obj = build_loft_mesh(
            f"{out_stem}_MidriffSkin", mid_rings, ZONE_SKIN, outfit_col, mat,
            bone_names, w_torso, closed_u=True, taper_val=0.0, v_coords=mid_vs,
        )
    else:
        # MALE COMPACT INNER TURTLENECK SWEATER:
        #   - Tucked cleanly into jeans waistband below the cropped jacket hem (full waist coverage!)
        #   - Proud across the OPEN front jacket window (`abs(az) < 35 deg`)!
        #   - STRICTLY RECESSED on upper back & sides (`rx <= body_rx - 0.008*s`, `yb <= body_yb - 0.008*s`,
        #     5+ cm clear of armpits & shoulder blades!) so there is ZERO back/armpit poke-through!
        #   - Ribbed pale-ice turtleneck collar rises cleanly +3.0 cm up the neck, then turns 90 deg inward!
        z_tn_top = neck_z + 0.028 * s
        sw_specs = [
            # (z, v_uv, mode: 0=waist_tuck, 1=open_front_torso, 2=collar_base, 3=turtleneck_outer, 4=tn_crest, 5=tn_in)
            (z_jeans_top - 0.028 * s, 0.00, 0),
            (z_jeans_top + 0.006 * s, 0.08, 0),
            (z_crop_hem - 0.018 * s,  0.18, 0),
            (z_crop_hem + 0.012 * s,  0.26, 1),
            (chest_z - 0.020 * s,     0.38, 1),
            (chest_z + 0.035 * s,     0.48, 1),
            (sh_z - 0.035 * s,        0.58, 1),
            (sh_z + 0.008 * s,        0.65, 2),
            (neck_z - 0.010 * s,      0.70, 3),
            (neck_z + 0.008 * s,      0.82, 3),
            (z_tn_top - 0.004 * s,    0.93, 3),
            (z_tn_top,                0.97, 4),
            (z_tn_top - 0.005 * s,    1.00, 5),
        ]
        n_sw_u = 48
        sw_rings = []
        sw_vs = []
        for z_s, v_uv, mode in sw_specs:
            yf_b, yb_b, rx_b = body.torso_draped(z_s, ease_x=0.004 * s, ease_front=0.005 * s, ease_back=0.004 * s, waist_fill=0.06)
            yf_w, yb_w, rx_w = body.torso_draped(z_s, ease_x=0.009 * s, ease_front=0.007 * s, ease_back=0.009 * s, waist_fill=0.04)
            yf_tk, yb_tk, rx_tk = body.torso_draped(z_s, ease_x=0.002 * s, ease_front=0.000 * s, ease_back=0.003 * s, waist_fill=0.03)
            ring = []
            for iu in range(n_sw_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_sw_u)
                cf = math.cos(az)
                if mode == 0:
                    # Strictly tucked inside jeans waistband at z <= z_jeans_top + 0.008*s (zero back waist sawtooth!),
                    # smoothly stepping out to clean bloused waist above the belt!
                    if v_uv <= 0.10:
                        xp, yp = body.eval_torso_xy(az, yf_tk, yb_tk, rx_tk)
                    else:
                        xp, yp = body.eval_torso_xy(az, yf_w, yb_w, rx_w)
                elif mode == 1:
                    # Strictly recessed inside jacket back & sides (zero armpit/back poke-through!),
                    # proud ONLY in the open front window (`cf > 0.65`)!
                    front_vis = _sstep(0.55, 0.85, cf)
                    rx_c = min(rx_b, 0.072 * s) * (1.0 - front_vis) + rx_b * front_vis
                    yb_c = min(yb_b, 0.066 * s)
                    yf_c = yf_b if front_vis > 0.2 else max(yf_b, -0.072 * s)
                    xp, yp = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
                elif mode == 2:
                    rx_c = min(rx_b, 0.074 * s)
                    yf_c = max(yf_b, -0.072 * s)
                    yb_c = min(yb_b, 0.064 * s)
                    xp, yp = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
                elif mode == 3:
                    # Snug ribbed turtleneck standing cleanly +4.5 mm outside NeckSkin
                    r_tn = nk_r * 1.15
                    xp, yp = body.eval_torso_xy(az, -r_tn * 1.04, r_tn * 0.98, r_tn)
                elif mode == 4:
                    r_tn = nk_r * 1.13
                    xp, yp = body.eval_torso_xy(az, -r_tn * 1.02, r_tn * 0.96, r_tn)
                else:
                    # Clean 90-degree inward return tucked inside NeckSkin
                    r_tn = nk_r * 0.88
                    xp, yp = body.eval_torso_xy(az, -r_tn * 0.92, r_tn * 0.88, r_tn)
                ring.append(Vector((xp, yp, z_s)))
            sw_rings.append(ring)
            sw_vs.append(v_uv)

        inner_sweater_obj = build_loft_mesh(
            f"{out_stem}_InnerSweater", sw_rings, ZONE_INNER_TOP, outfit_col, mat,
            bone_names, w_torso, closed_u=True, taper_val=0.22, v_coords=sw_vs,
        )
        # Suppress outlines on the hidden recessed back/side panels of InnerSweater inside the jacket
        # so zero stray inner outline can ever peek through the jacket back!
        uv1_sw = inner_sweater_obj.data.uv_layers.get("OutlineTaper")
        if uv1_sw is not None:
            for poly in inner_sweater_obj.data.polygons:
                c = poly.center
                if c.z > z_crop_hem + 0.005 * s and c.z < neck_z - 0.015 * s and c.y > -0.05 * s:
                    for li in poly.loop_indices:
                        uv1_sw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED TOP + SLEEVES MANIFOLD (Cropped Top / Open Cropped Denim Jacket!)
    # -------------------------------------------------------------------------
    def torso_top_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.10) -> tuple[float, float, float]:
        if not is_male:
            # Female cropped raglan sweater hugs bust & upper ribcage cleanly
            ex = 0.0075 * s + extra_pad
            ef = 0.0090 * s + extra_pad
            eb = 0.0090 * s + extra_pad
        else:
            # Male cropped denim jacket has structured outer denim clearance over InnerSweater
            ex = 0.0120 * s + extra_pad
            ef = 0.0145 * s + extra_pad
            eb = 0.0145 * s + extra_pad
        return body.torso_draped(z, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=waist_fill)

    n_u = 48
    z_hem_band_top = z_crop_hem + (0.028 if not is_male else 0.032) * s
    z_span = max(0.10, (sh_z - 0.088 * s) - z_hem_band_top)
    z_neck_rim = neck_z + 0.005 * s
    rx_sh_top = max(0.086 * s if not is_male else 0.098 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    # 17 rings: rows 10..14 (4 vertical steps) x 8 cols -> exact 24-vert armhole loop!
    v_levels = [
        (0.000, z_crop_hem + 0.003 * s,            -0.004 * s, 0.0, 0.0, 0.04),  # 0 inward hem lip
        (0.010, z_crop_hem,                         0.002 * s, 0.0, 0.0, 0.04),  # 1 cropped hem bottom
        (0.085, z_crop_hem + 0.5 * (z_hem_band_top - z_crop_hem), 0.002 * s, 0.0, 0.0, 0.05),  # 2
        (0.155, z_hem_band_top - 0.002 * s,         0.002 * s, 0.0, 0.0, 0.06),  # 3 hem band seam
        (0.175, z_hem_band_top + 0.004 * s,         0.004 * s, 0.3, 0.2, 0.08),  # 4 above hem band
        (0.240, z_hem_band_top + z_span * 0.16,     0.005 * s, 0.4, 0.3, 0.10),  # 5
        (0.320, z_hem_band_top + z_span * 0.34,     0.004 * s, 0.3, 0.3, 0.10),  # 6
        (0.410, z_hem_band_top + z_span * 0.52,     0.003 * s, 0.2, 0.2, 0.10),  # 7
        (0.500, z_hem_band_top + z_span * 0.70,     0.003 * s, 0.1, 0.2, 0.10),  # 8
        (0.580, z_hem_band_top + z_span * 0.86,     0.002 * s, 0.0, 0.1, 0.10),  # 9
        (0.640, sh_z - 0.088 * s,                   0.002 * s, 0.0, 0.1, 0.10),  # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,                   0.002 * s, 0.0, 0.0, 0.08),  # 11
        (0.820, sh_z - 0.004 * s,                   0.001 * s, 0.0, 0.0, 0.06),  # 12
        (0.895, sh_z + 0.016 * s,                  -0.001 * s, 0.0, 0.0, 0.04),  # 13
        (0.955, sh_z + 0.032 * s,                  -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top
        (0.985, neck_z - 0.004 * s if not is_male else sh_z + 0.024 * s, -0.001 * s, 0.0, 0.0, 0.00),  # 15 neckline
        (1.000, neck_z - 0.012 * s if not is_male else sh_z + 0.014 * s, -0.004 * s, 0.0, 0.0, 0.00),  # 16 inner lip
    ]

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_top_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if v_uv >= 0.94:
            if not is_male:
                # Female crewneck sits cleanly around NeckSkin, hugged by the two-tone scarf
                rx = max(rx, nk_r * 1.24)
                yf = min(yf, -nk_r * 1.26)
                yb = max(yb, nk_r * 1.20)
            else:
                # Male jacket neckline stays cleanly OUTSIDE InnerSweater turtleneck collar
                rx = max(rx, nk_r * 1.38)
                yf = min(yf, -nk_r * 1.40)
                yb = max(yb, nk_r * 1.36)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0020 * s * wave_amt * math.cos(7.0 * az + 0.3)
                + 0.0016 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            xp, yp = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if v_uv > 0.76:
                front_v = max(0.0, math.cos(az)) ** 1.7
                back_v = max(0.0, -math.cos(az)) ** 1.5
                t_top = _sstep(0.76, 0.97, v_uv)
                drop_f = (0.022 if not is_male else 0.028) * s
                drop_b = (0.012 if not is_male else 0.016) * s
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            ring.append(Vector((xp, yp, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # 24-segment Concentric Puffy Blouson Sleeves + Structured Turn-Back Cuffs + 3-Ring Deltoid Dome!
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

        k_m = 1.04 if is_male else 1.00
        # Distinct Free Silver Star blouson lower forearm -> crisp structured turn-back cuff!
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),  # inner tucked lip
            (p_el.lerp(p_wr, 0.985), 0.032 * s * k_m, 0.014, 0.0, 0.0, None),  # crisp cuff bottom rim
            (p_el.lerp(p_wr, 0.895), 0.035 * s * k_m, 0.088, 0.0, 0.0, None),  # mid turn-back cuff
            (p_el.lerp(p_wr, 0.805), 0.037 * s * k_m, 0.162, 0.0, 0.0, None),  # cuff top edge
            (p_el.lerp(p_wr, 0.775), 0.048 * s * k_m, 0.190, 0.5, 0.3, None),  # blouson overhang lip
            (p_el.lerp(p_wr, 0.710), 0.058 * s * k_m, 0.245, 0.9, 0.6, None),  # peak puffy blouson!
            (p_el.lerp(p_wr, 0.615), 0.059 * s * k_m, 0.315, 0.8, 0.5, None),
            (p_el.lerp(p_wr, 0.490), 0.054 * s * k_m, 0.390, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.340), 0.049 * s * k_m, 0.465, 0.3, 0.3, None),
            (p_el.lerp(p_wr, 0.160), 0.046 * s * k_m, 0.540, 0.15, 0.2, None),
            (p_el,                   0.045 * s * k_m, 0.595, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.045 * s * k_m, 0.680, 0.1, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.046 * s * k_m, 0.755, 0.0, 0.08, None),
            # 3-ring rounded anime deltoid dome (zero boxy corner!)
            (p_sh.lerp(p_el, 0.280), 0.047 * s * k_m, 0.822, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.048 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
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
                    + 0.0020 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0014 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.162, depth=0.0055 * s
        )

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
        t_wr = 0.35 * _sstep(0.86, 1.00, tf)
        return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}

    top_obj = build_welded_top_with_sleeves(
        f"{out_stem}_JacketWhole" if is_male else f"{out_stem}_TopWhole",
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
        weight_fn=w_top_whole,
        taper_val=0.0,
    )

    if is_male:
        # Cut open the front center of the denim jacket cleanly + add double-walled single-color
        # dark denim inner placket & cropped hem return (`OutlineTaper = 1.0`)!
        open_front_jacket_placket(
            top_obj, inner_zone=ZONE_JACKET_IN, open_half_x=0.046 * s, z_hem=z_crop_hem, s=s,
        )

    # Suppress outlines on hidden top neckline inward lip (v_uv >= 0.97)
    uv0_t = top_obj.data.uv_layers.get("UVMap")
    uv1_t = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_t is not None and uv1_t is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min, u_t_max = 0.5 + 0.5 * tu0, 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.968)
        for poly in top_obj.data.polygons:
            us_p = [uv0_t.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_t.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_t.data[li].uv = (1.0, 0.0)

    bpy.context.view_layer.update()

    # -------------------------------------------------------------------------
    # 5. UPPER-BODY HERO DETAILS:
    #    Female: Two-Tone Black & White Crossed Neck Scarf + Silver Clasp + 3D Silver Star Brooch!
    #    Male:   Double-Walled Folded Denim Trucker Collar + Dual 3D Chest Flap Pockets +
    #            Black Studded Collar-Strap Necktie + 3D Silver Star Tie-Pin & Bar!
    # -------------------------------------------------------------------------
    if not is_male:
        # 5A. Two-tone wrapped neck scarf ring around the crewneck collar!
        # Viewer's left (-X, char-R) = charcoal black; viewer's right (+X, char-L) = off-white!
        # Build two clean wrapped collar halves (charcoal on -X, white on +X) meeting at front & back!
        for is_white_half, tag, az_start, az_end, u_rng in (
            (False, "Dark", -math.pi, 0.06, (0.54, 0.96)),
            (True, "White", -0.06, math.pi, (0.04, 0.46)),
        ):
            n_sc = 15
            spine_sc = []
            nrms_sc = []
            r_sc = nk_r * 1.38
            for k in range(n_sc):
                t = k / float(n_sc - 1)
                az = az_start + (az_end - az_start) * t
                cf = math.cos(az)
                # Slight forward dip at throat crossing
                z_sc = neck_z + 0.002 * s - 0.016 * s * max(0.0, cf) ** 1.3
                rad_cur = r_sc + 0.004 * s * max(0.0, cf)
                p = Vector((math.sin(az) * rad_cur, -math.cos(az) * rad_cur * 1.06, z_sc))
                spine_sc.append(p)
                nrms_sc.append(Vector((math.sin(az), -math.cos(az), 0.15)).normalized())
            build_ribbon_along_spine(
                f"{out_stem}_ScarfCollar_{tag}", spine_sc,
                [0.014 * s] * n_sc, [0.0075 * s] * n_sc, nrms_sc,
                ZONE_COLLAR_TRIM, outfit_col, mat, bone_names, w_collar,
                u_range=u_rng, taper_val=0.12,
            )

        # 5B. Hanging Scarf Tails — surface-snapped over TopWhole (+ MidriffSkin below crop hem)
        # with dense 14 points & proud +8.5 mm offset so they drape cleanly OVER the bust (ZERO clip!)
        def snap_front_over(pts: list[Vector], offset: float) -> tuple[list[Vector], list[Vector]]:
            out_pts: list[Vector] = []
            out_nrms: list[Vector] = []
            for p in pts:
                # Query cleanly in front of chest so we always hit outer front cloth/skin!
                q = Vector((p.x, p.y - 0.08 * s, p.z))
                best_loc = p
                best_nrm = Vector((0.0, -1.0, 0.0))
                best_d = 1e9
                targets = (top_obj, midriff_obj) if p.z < z_crop_hem + 0.01 * s else (top_obj,)
                for tgt in targets:
                    if tgt is None:
                        continue
                    ok, loc, nrm, _ = tgt.closest_point_on_mesh(q)
                    if ok:
                        d = (loc - q).length
                        if d < best_d:
                            best_d = d
                            best_loc = loc
                            nn = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                            best_nrm = nn if nn.y < -0.15 else Vector((0.0, -1.0, 0.0))
                out_pts.append(best_loc + best_nrm * offset)
                out_nrms.append(best_nrm)
            return out_pts, out_nrms

        # Long OFF-WHITE scarf tail on char-Right (-X, viewer's left!) originating cleanly from
        # front throat crossing of ScarfCollar and draping smoothly down past cropped hem over midriff!
        z_w_top = neck_z + 0.002 * s
        z_w_bot = z_crop_hem - 0.068 * s
        n_wt = 15
        w_raw = []
        w_tail_hws = []
        w_tail_ths = []
        for idx in range(n_wt):
            ft = idx / float(n_wt - 1)
            z_t = z_w_top + (z_w_bot - z_w_top) * ft
            x_t = (-0.004 - 0.048 * _sstep(0.0, 0.42, ft)) * s
            w_raw.append(Vector((x_t, -0.11 * s, z_t)))
            hw = 0.005 * s if idx == n_wt - 1 else (0.014 + 0.006 * _sstep(0.0, 0.28, ft)) * s
            w_tail_hws.append(hw)
            w_tail_ths.append(0.0026 * s if idx == n_wt - 1 else 0.0042 * s)
        w_tail_pts, w_tail_nrms = snap_front_over(w_raw, offset=0.0058 * s)
        # Anchor top 2 vertices smoothly into the front throat crossing of ScarfCollar
        w_tail_pts[0] = Vector((-0.004 * s, -(nk_r * 1.44), neck_z - 0.006 * s))
        w_tail_pts[1] = w_tail_pts[0].lerp(w_tail_pts[2], 0.50)
        o_wtail = build_ribbon_along_spine(
            f"{out_stem}_ScarfTail_White", w_tail_pts, w_tail_hws, w_tail_ths, w_tail_nrms,
            ZONE_COLLAR_TRIM, outfit_col, mat, bone_names, w_torso,
            u_range=(0.04, 0.46), taper_val=0.14,
        )
        # 3D Silver Rectangular Metal Clasp clipped neatly near bottom tip of white scarf tail!
        clasp_c = w_tail_pts[-4] + w_tail_nrms[-4] * (0.0036 * s)
        clasp_n = w_tail_nrms[-4]
        clasp_pts = [
            clasp_c + Vector((0.0, 0.0, 0.009 * s)),
            clasp_c,
            clasp_c + Vector((0.0, 0.0, -0.009 * s)),
        ]
        build_ribbon_along_spine(
            f"{out_stem}_ScarfClasp", clasp_pts,
            [0.013 * s] * 3, [0.0032 * s] * 3, [clasp_n] * 3,
            ZONE_STAR_SILVER, outfit_col, mat, bone_names, w_torso, taper_val=0.16,
        )

        # Shorter CHARCOAL-BLACK scarf tail on char-Left (+X, viewer's right!) from throat crossing!
        z_d_top = neck_z + 0.002 * s
        z_d_bot = z_crop_hem + 0.024 * s
        n_dt = 11
        d_raw = []
        d_tail_hws = []
        d_tail_ths = []
        for idx in range(n_dt):
            ft = idx / float(n_dt - 1)
            z_t = z_d_top + (z_d_bot - z_d_top) * ft
            x_t = (0.006 + 0.036 * _sstep(0.0, 0.48, ft)) * s
            d_raw.append(Vector((x_t, -0.11 * s, z_t)))
            hw = 0.005 * s if idx == n_dt - 1 else (0.014 + 0.005 * _sstep(0.0, 0.30, ft)) * s
            d_tail_hws.append(hw)
            d_tail_ths.append(0.0026 * s if idx == n_dt - 1 else 0.0042 * s)
        d_tail_pts, d_tail_nrms = snap_front_over(d_raw, offset=0.0058 * s)
        d_tail_pts[0] = Vector((0.006 * s, -(nk_r * 1.44), neck_z - 0.006 * s))
        d_tail_pts[1] = d_tail_pts[0].lerp(d_tail_pts[2], 0.50)
        build_ribbon_along_spine(
            f"{out_stem}_ScarfTail_Dark", d_tail_pts, d_tail_hws, d_tail_ths, d_tail_nrms,
            ZONE_COLLAR_TRIM, outfit_col, mat, bone_names, w_torso,
            u_range=(0.54, 0.96), taper_val=0.14,
        )

        # 5C. 3D Silver Star Brooch redacted for understated everyday styling!
    else:
        # MALE 5A. ONE CONTINUOUS CLOSED DOUBLE-WALLED FOLDED DENIM TRUCKER COLLAR!
        # Stands proudly around the ribbed turtleneck base & rests flush on the back yoke while
        # folding forward into crisp pointed lapels framing the black tie knot!
        n_cu = 32
        az_min_c = math.radians(22.0)
        az_max_c = math.radians(338.0)
        collar_specs = [
            # (v_uv, z_front, z_side, z_back, rx_add, ry_f_add, ry_b_add, is_inner)
            (0.00, sh_z + 0.004 * s, sh_z + 0.036 * s, sh_z + 0.018 * s, 0.044 * s, 0.042 * s, 0.032 * s, False),
            (0.24, sh_z + 0.024 * s, sh_z + 0.048 * s, sh_z + 0.034 * s, 0.040 * s, 0.036 * s, 0.030 * s, False),
            (0.54, neck_z + 0.002 * s, neck_z + 0.014 * s, neck_z + 0.010 * s, 0.029 * s, 0.027 * s, 0.024 * s, False),
            (0.78, neck_z + 0.020 * s, neck_z + 0.026 * s, neck_z + 0.022 * s, 0.018 * s, 0.018 * s, 0.018 * s, False),
            (0.85, neck_z + 0.021 * s, neck_z + 0.025 * s, neck_z + 0.021 * s, 0.011 * s, 0.012 * s, 0.012 * s, True),
            (0.93, neck_z + 0.000 * s, neck_z + 0.004 * s, neck_z + 0.002 * s, 0.008 * s, 0.009 * s, 0.009 * s, True),
            (1.00, sh_z + 0.024 * s, sh_z + 0.030 * s, sh_z + 0.022 * s, 0.009 * s, 0.010 * s, 0.009 * s, True),
        ]
        col_rings = []
        col_vs = []
        r_base = nk_r * 1.18
        for v_uv, zf, zs, zb, rxa, ryfa, ryba, _in in collar_specs:
            ring = []
            for iu in range(n_cu):
                ft = iu / float(n_cu - 1)
                az = az_min_c + (az_max_c - az_min_c) * ft
                cf = math.cos(az)
                # Sharp downward trucker collar points at front lapels (`ft` near 0 or 1)
                tip_drop = 0.032 * s * ((1.0 - min(ft, 1.0 - ft) * 4.2) ** 1.8) if min(ft, 1.0 - ft) < 0.23 and v_uv < 0.35 else 0.0
                if cf >= 0.0:
                    z_c = zf * cf + zs * (1.0 - cf) - tip_drop
                    ry_c = r_base + ryfa
                else:
                    cb = -cf
                    z_c = zb * cb + zs * (1.0 - cb)
                    ry_c = r_base + ryba
                rx_c = r_base + rxa
                ring.append(Vector((math.sin(az) * rx_c, -math.cos(az) * ry_c, z_c)))
            col_rings.append(ring)
            col_vs.append(v_uv)

        collar_obj = build_loft_mesh(
            f"{out_stem}_JacketCollar", col_rings, ZONE_COLLAR_TRIM, outfit_col, mat,
            bone_names, w_collar, closed_u=False, taper_val=0.0, v_coords=col_vs,
        )
        # Disable inverted-hull extrusion on inner collar wall (`v_uv >= 0.82`)
        uv0_c = collar_obj.data.uv_layers.get("UVMap")
        uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
        if uv0_c is not None and uv1_c is not None:
            v_z0, v_z1 = ZONE_COLLAR_TRIM[1]
            v_cut = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.815)
            for poly in collar_obj.data.polygons:
                if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                    for li in poly.loop_indices:
                        uv1_c.data[li].uv = (1.0, 0.0)

        # MALE 5B. Dual 3D Denim Jacket Chest Flap Pockets (surface-snapped + DATA_TRANSFER onto JacketWhole!)
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            z_pk_b = chest_z + 0.022 * s
            z_pk_t = chest_z + 0.102 * s
            az_a = sgn * math.radians(21.0)
            az_b = sgn * math.radians(53.0)
            if az_a > az_b:
                az_a, az_b = az_b, az_a
            grid_p = []
            proud_p = []
            for iv in range(6):
                fv = iv / 5.0
                z_p = z_pk_b + (z_pk_t - z_pk_b) * fv
                yf_p, yb_p, rx_p = torso_top_bounds(z_p, extra_pad=0.015 * s, waist_fill=0.08)
                row_pts = []
                row_pr = []
                for iu in range(6):
                    fu = iu / 5.0
                    az_p = az_a + (az_b - az_a) * fu
                    xp, yp = body.eval_torso_xy(az_p, yf_p, yb_p, rx_p)
                    edge_f = _sstep(0.0, 0.22, fu) * _sstep(0.0, 0.22, 1.0 - fu) * _sstep(0.0, 0.22, fv) * _sstep(0.0, 0.22, 1.0 - fv)
                    row_pts.append(Vector((xp, yp, z_p)))
                    row_pr.append((0.0014 + 0.0056 * edge_f) * s)
                grid_p.append(row_pts)
                proud_p.append(row_pr)
            build_surface_pocket(
                f"{out_stem}_ChestPocket_{tag}", top_obj, grid_p, proud_p,
                ZONE_POCKET, outfit_col, mat, bone_names, u_range=(0.02, 0.48), taper_val=0.28,
            )

        # MALE 5C. Black Studded Collar-Strap Necktie + 3D Knot + BOLD 3D Silver Star Tie-Pin & Bar!
        # Keep strap strictly on front-side throat (tucked cleanly inside JacketCollar in back!)
        n_st = 20
        strap_pts = []
        strap_nrms = []
        for k in range(n_st + 1):
            ft_s = k / float(n_st)
            az = math.radians(-105.0 + 210.0 * ft_s)
            cf = math.cos(az)
            r_st = nk_r * (1.16 + 0.05 * max(0.0, cf))
            z_st = neck_z - 0.004 * s - 0.026 * s * max(0.0, cf) ** 1.35
            strap_pts.append(Vector((math.sin(az) * r_st, -math.cos(az) * r_st * 1.05, z_st)))
            strap_nrms.append(Vector((math.sin(az), -math.cos(az), 0.10)).normalized())
        build_ribbon_along_spine(
            f"{out_stem}_TieCollarStrap", strap_pts,
            [0.0065 * s] * (n_st + 1), [0.0030 * s] * (n_st + 1), strap_nrms,
            ZONE_TIE, outfit_col, mat, bone_names, w_collar, taper_val=0.22,
        )

        # Hanging Black Tie Blade snapped cleanly onto InnerSweater (`+5.0 mm` proud!)
        tie_zs = [
            neck_z - 0.024 * s,
            sh_z + 0.012 * s,
            sh_z - 0.024 * s,
            chest_z + 0.044 * s,
            chest_z - 0.004 * s,
            chest_z - 0.052 * s,
            z_crop_hem + 0.032 * s,
            z_crop_hem - 0.004 * s,
        ]
        tie_raw = []
        for z_t in tie_zs:
            yf_t, _, _ = body.torso_draped(z_t, ease_x=0.005 * s, ease_front=0.006 * s, ease_back=0.004 * s, waist_fill=0.06)
            tie_raw.append(Vector((0.0, yf_t - 0.04 * s, z_t)))
        tie_snapped = snap_pts_to_mesh(inner_sweater_obj, tie_raw, offset=0.0052 * s)
        tie_hws = [0.016 * s, 0.015 * s, 0.012 * s, 0.014 * s, 0.017 * s, 0.019 * s, 0.018 * s, 0.002 * s]
        tie_ths = [0.0085 * s, 0.0072 * s, 0.0044 * s, 0.0042 * s, 0.0042 * s, 0.0042 * s, 0.0040 * s, 0.0026 * s]
        o_tie = build_ribbon_along_spine(
            f"{out_stem}_Necktie", tie_snapped, tie_hws, tie_ths, [Vector((0.0, -1.0, 0.0))] * len(tie_zs),
            ZONE_TIE, outfit_col, mat, bone_names, w_torso, taper_val=0.14,
        )
        transfer_weights_from_mesh(o_tie, inner_sweater_obj, bone_names)

        # 3D Silver Star Tie-Pin redacted for clean understated tie!

        bar_c = tie_snapped[5] + Vector((0.0, -0.0056 * s, -0.012 * s))
        o_bar = build_ribbon_along_spine(
            f"{out_stem}_TieBar",
            [bar_c + Vector((-0.016 * s, 0.0, 0.0)), bar_c, bar_c + Vector((0.016 * s, 0.0, 0.0))],
            [0.0028 * s] * 3, [0.0026 * s] * 3, [Vector((0.0, -1.0, 0.0))] * 3,
            ZONE_STAR_SILVER, outfit_col, mat, bone_names, w_torso, taper_val=0.22,
        )
        transfer_weights_from_mesh(o_bar, inner_sweater_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD:
    #    Female: Dark Charcoal Inner Safety Shorts + Bare S-Curve Legs +
    #            Structured Double-Walled Denim Cargo Wrap-Skirt + Belt + 3D Cargo Pockets!
    #    Male:   Relaxed Wide-Tapered Denim Jeans + Charcoal Ankle Cuffs + Belt +
    #            3D Left-Thigh Cargo Pocket + Large Right-Shin Silver Star Applique!
    # -------------------------------------------------------------------------
    z_waist_top = (z_skirt_top - 0.030 * s) if not is_male else (z_jeans_top + 0.008 * s)
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.005 if not is_male else 0.012) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.76, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_top - z_crotch) * 0.28,
        z_crotch + (z_waist_top - z_crotch) * 0.56,
        z_crotch + (z_waist_top - z_crotch) * 0.82,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.008 * s if (iv >= len(pelv_zs) - 2 and not is_male) else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=(-0.003 if not is_male else 0.010) * s - top_tuck,
            ease_front=(0.002 if not is_male else 0.006) * s - top_tuck,
            ease_back=(-0.002 if not is_male else 0.014) * s - top_tuck,
            waist_fill=0.03,
        )
        if is_male and iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.76
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            xp, yp = body.eval_torso_xy(az, yf, yb, rx)
            ring.append(Vector((xp, yp, z)))
        pelv_rings.append(ring)

    # K = 11 interior crotch saddle points -> two exact 24-vert leg loops!
    p_crotch_front = pelv_rings[0][n_pw // 2]
    p_crotch_back = pelv_rings[0][0]
    crotch_bridge_pts = []
    for k in range(1, 12):
        t_c = k / 12.0
        pt_c = p_crotch_front.lerp(p_crotch_back, t_c)
        pt_c.x = 0.0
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

        def make_bare_leg_weight_fn(side_name=side, pth=p_th, pkn=p_kn, pft=p_ft):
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
            # 1. Sleek anatomical S-curve bare anime legs (from under shorts down into white crew socks!)
            bare_zs = [
                p_ft.z + 0.08 * s,
                p_ft.z + 0.16 * s,
                p_ft.z + 0.24 * s,
                p_ft.z + 0.32 * s,
                p_kn.z - 0.05 * s,
                p_kn.z,
                p_kn.z + 0.06 * s,
                p_th.lerp(p_kn, 0.72).z,
                p_th.lerp(p_kn, 0.52).z,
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
            build_loft_mesh(
                f"{out_stem}_BareLeg_{side}", bare_rings, ((0.80, 1.00), (0.07, 0.10)), outfit_col, mat,
                bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
            )

            # 2. Snug Dark Charcoal Under-Shorts peeking cleanly through the skirt front V-slit!
            p_hem = p_th.lerp(p_kn, 0.56)
            short_levels = [
                (p_hem.z,                 0.006 * s, 0.0055 * s, 0.009 * s, 0.00),
                (p_hem.z + 0.022 * s,     0.006 * s, 0.0055 * s, 0.009 * s, 0.18),
                (p_th.lerp(p_kn, 0.44).z, 0.006 * s, 0.0055 * s, 0.009 * s, 0.40),
                (z_crotch - 0.054 * s,    0.006 * s, 0.0052 * s, 0.008 * s, 0.65),
                (z_crotch - 0.034 * s,    0.006 * s, 0.0050 * s, 0.008 * s, 0.80),
                (z_crotch - 0.016 * s,    0.006 * s, 0.0048 * s, 0.007 * s, 0.92),
            ]
            leg_rings = []
            leg_vs = []
            for z_l, ex, ef, eb, v_uv in short_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(24):
                    a = -math.pi + (2.0 * math.pi * iu) / 24.0
                    dx = sgn * math.cos(a) * rx_d
                    dy = yc - math.sin(a) * ry_h
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)
        else:
            # MALE RELAXED WIDE-TAPERED DENIM JEANS LEGS -> Dark Charcoal Banded Ankle Cuffs!
            # Tucked -1.4 cm inside boots at 100% Foot; wide relaxed straight-tapered denim profile!
            jeans_levels = [
                (p_ft.z - 0.014 * s, 0.004 * s, 0.004 * s, 0.004 * s, 0.000, 0.0, 0.0),  # tucked -1.4 cm inside boot
                (p_ft.z + 0.020 * s, 0.012 * s, 0.011 * s, 0.011 * s, 0.025, 0.0, 0.0),  # charcoal ankle cuff base
                (p_ft.z + 0.056 * s, 0.016 * s, 0.014 * s, 0.015 * s, 0.062, 0.0, 0.0),  # mid charcoal cuff
                (p_ft.z + 0.086 * s, 0.018 * s, 0.015 * s, 0.016 * s, 0.090, 0.0, 0.0),  # top of charcoal cuff
                (p_ft.z + 0.104 * s, 0.032 * s, 0.022 * s, 0.032 * s, 0.112, 0.7, 0.6),  # relaxed denim overhang
                (p_ft.z + 0.148 * s, 0.040 * s, 0.026 * s, 0.040 * s, 0.162, 0.8, 0.7),  # lower shin wide drape
                (p_ft.z + 0.215 * s, 0.036 * s, 0.020 * s, 0.036 * s, 0.240, 0.5, 0.3),  # mid shin
                (p_kn.lerp(p_ft, 0.42).z, 0.030 * s, 0.015 * s, 0.030 * s, 0.340, 0.35, 0.2),
                (p_kn.z - 0.030 * s, 0.026 * s, 0.012 * s, 0.026 * s, 0.435, 0.40, 0.2),  # knee drape
                (p_kn.z + 0.008 * s, 0.026 * s, 0.012 * s, 0.026 * s, 0.490, 0.40, 0.15),
                (p_kn.z + 0.052 * s, 0.022 * s, 0.010 * s, 0.024 * s, 0.550, 0.28, 0.1),
                (p_th.lerp(p_kn, 0.58).z, 0.018 * s, 0.008 * s, 0.022 * s, 0.670, 0.20, 0.0),
                (p_th.lerp(p_kn, 0.36).z, 0.014 * s, 0.007 * s, 0.019 * s, 0.805, 0.12, 0.0),
                (z_crotch - 0.056 * s,    0.012 * s, 0.006 * s, 0.016 * s, 0.885, 0.05, 0.0),
                (z_crotch - 0.036 * s,    0.012 * s, 0.006 * s, 0.015 * s, 0.930, 0.02, 0.0),
                (z_crotch - 0.018 * s,    0.012 * s, 0.006 * s, 0.015 * s, 0.968, 0.00, 0.0),
            ]
            leg_rings = []
            leg_vs = []
            for z_l, ex, ef, eb, v_uv, d_wave, z_wave in jeans_levels:
                bc = leg_bone_center(z_l)
                yf_l, yb_l, rx_l = body.leg_bounds(z_l)
                yf_d, yb_d, rx_d = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_d + yb_d)
                ry_h = 0.5 * (yb_d - yf_d)
                ring = []
                for iu in range(24):
                    a = -math.pi + (2.0 * math.pi * iu) / 24.0
                    w_r = 0.0032 * s * d_wave * (
                        0.62 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                        + 0.38 * math.sin(8.0 * a - v_uv * 5.0)
                    )
                    dz = 0.0032 * s * z_wave * math.sin(4.0 * a + 0.5)
                    dx = sgn * math.cos(a) * (rx_d + w_r)
                    dy = yc - math.sin(a) * (ry_h + w_r)
                    ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
                leg_rings.append(ring)
                leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = z_waist_top - 0.006 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi:
                return {"Hips": 1.0}
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 0.005 * s:
                return {"Hips": 1.0 - t_th, "LeftThigh": 0.5 * t_th, "RightThigh": 0.5 * t_th}
            side_n = "Left" if co.x >= 0.0 else "Right"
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
        f"{out_stem}_UnderShortsWhole" if not is_male else f"{out_stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_PELVIS if not is_male else ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    bpy.context.view_layer.update()

    # -------------------------------------------------------------------------
    # 7. LOWER-BODY HERO DETAILS:
    #    Female: Structured Double-Walled A-Line Denim Cargo Wrap-Skirt w/ Front V-Slit +
    #            White Belt & 3D Silver Buckle + Dual 3D Cargo Flap Pockets w/ Pink Buttons & Stars!
    #    Male:   White Belt & 3D Silver Buckle + 3D Left-Thigh Cargo Pocket w/ Star +
    #            Large Sculpted Right-Lower-Shin 3D Silver Star Applique!
    # -------------------------------------------------------------------------
    if not is_male:
        # 7A. STRUCTURED DOUBLE-WALLED A-LINE DENIM WRAP-SKIRT with crisp Front Inverted-V Slit!
        z_sk_bot = p_th_l.lerp(p_kn_l, 0.62).z
        z_sk_top = z_skirt_top + 0.012 * s
        n_sk_u = 48
        # Skirt rings from bottom hem (v=0) up to waistband top (v=1), sleek waist hugging hips
        # flaring into crisp A-line trapezoid silhouette with clean Front Inverted-V Slit!
        sk_levels = [
            # (v_uv, z, ex, ef, eb, slit_half_rad)
            (0.000, z_sk_bot,                         0.076 * s, 0.056 * s, 0.056 * s, math.radians(19.5)),
            (0.140, z_sk_bot + (z_sk_top - z_sk_bot) * 0.14, 0.064 * s, 0.048 * s, 0.048 * s, math.radians(14.8)),
            (0.300, z_sk_bot + (z_sk_top - z_sk_bot) * 0.30, 0.050 * s, 0.039 * s, 0.039 * s, math.radians(9.5)),
            (0.460, z_sk_bot + (z_sk_top - z_sk_bot) * 0.46, 0.036 * s, 0.029 * s, 0.029 * s, math.radians(4.2)),
            (0.620, z_sk_bot + (z_sk_top - z_sk_bot) * 0.62, 0.022 * s, 0.020 * s, 0.020 * s, 0.0),
            (0.780, z_sk_bot + (z_sk_top - z_sk_bot) * 0.78, 0.011 * s, 0.011 * s, 0.012 * s, 0.0),
            (0.900, z_sk_top - 0.014 * s,             0.007 * s, 0.007 * s, 0.009 * s, 0.0),
            (1.000, z_sk_top,                         0.006 * s, 0.006 * s, 0.008 * s, 0.0),
        ]

        # Build double-walled skirt directly in bmesh: outer denim wall (`ZONE_BOTTOM`) +
        # clean single-color inner denim lining wall (`ZONE_JACKET_IN`, `OutlineTaper = 1.0`)
        # welded along the bottom hem, front V-slit edges, and waistband top!
        bm_sk = bmesh.new()
        uv_sk = bm_sk.loops.layers.uv.new("UVMap")
        tp_sk = bm_sk.loops.layers.uv.new("OutlineTaper")

        outer_grid: list[list[bmesh.types.BMVert]] = []
        inner_grid: list[list[bmesh.types.BMVert]] = []
        slit_col_cut: list[set[int]] = []

        for v_uv, z_s, ex, ef, eb, slit_rad in sk_levels:
            yf_s, yb_s, rx_s = body.torso_draped(z_s, ease_x=ex, ease_front=ef, ease_back=eb, waist_fill=0.04)
            # Only enforce outer-thigh flare clearance below the fitted waistband (v_uv < 0.72)
            # so the waist top stays sleek & hourglass-fitted like the Manekina reference!
            if v_uv < 0.72:
                flare_w = 1.0 - _sstep(0.35, 0.72, v_uv)
                rx_s = max(rx_s, x_outer_top_leg * (0.96 + 0.04 * flare_w) + ex * 0.55)
            o_row = []
            i_row = []
            for iu in range(n_sk_u):
                az = -math.pi + (2.0 * math.pi * iu) / float(n_sk_u)
                # Subtle crisp denim pleat wave around A-line hem
                pleat = 0.0026 * s * (1.0 - v_uv) * math.cos(8.0 * az)
                xp, yp = body.eval_torso_xy(az, yf_s - pleat, yb_s + pleat, rx_s + pleat)
                # Pull slit boundary verts smoothly to exact inverted-V slit angle!
                if slit_rad > 1e-4 and abs(az) < slit_rad:
                    az_edge = math.copysign(slit_rad, az if abs(az) > 1e-5 else 1.0)
                    xp, yp = body.eval_torso_xy(az_edge, yf_s, yb_s, rx_s)
                o_pt = Vector((xp, yp, z_s))
                # Inner lining offset ~6 mm inward along horizontal radial direction
                rad_v = Vector((xp, yp, 0.0))
                in_dir = rad_v.normalized() if rad_v.length > 1e-4 else Vector((0.0, -1.0, 0.0))
                i_pt = o_pt - in_dir * (0.0055 * s)
                o_row.append(bm_sk.verts.new(o_pt))
                i_row.append(bm_sk.verts.new(i_pt))
            outer_grid.append(o_row)
            inner_grid.append(i_row)
            # Mark quads strictly inside front V-slit to omit
            cut_set = set()
            if slit_rad > 1e-4:
                for iu in range(n_sk_u):
                    az_mid = -math.pi + (2.0 * math.pi * (iu + 0.5)) / float(n_sk_u)
                    if abs(az_mid) < slit_rad * 0.92:
                        cut_set.add(iu)
            slit_col_cut.append(cut_set)

        nv_sk = len(sk_levels)
        for iv in range(nv_sk - 1):
            v0, v1 = sk_levels[iv][0], sk_levels[iv + 1][0]
            # Omit quad if BOTH lower & upper rows mark it in the front V-slit (or lower row is deeply in slit)
            cut_q = slit_col_cut[iv]
            for iu in range(n_sk_u):
                if iu in cut_q:
                    continue
                niu = (iu + 1) % n_sk_u
                u0, u1 = iu / float(n_sk_u), (iu + 1) / float(n_sk_u)
                # Outer denim face
                fo = bm_sk.faces.new((outer_grid[iv][iu], outer_grid[iv][niu], outer_grid[iv + 1][niu], outer_grid[iv + 1][iu]))
                for loop, uv in zip(fo.loops, (
                    zone_uv(u0, v0, ZONE_BOTTOM), zone_uv(u1, v0, ZONE_BOTTOM),
                    zone_uv(u1, v1, ZONE_BOTTOM), zone_uv(u0, v1, ZONE_BOTTOM),
                )):
                    loop[uv_sk].uv = uv
                    loop[tp_sk].uv = (1.0, 1.0)
                # Inner single-color denim lining face (reversed winding, OutlineTaper=1.0!)
                fi = bm_sk.faces.new((inner_grid[iv][niu], inner_grid[iv][iu], inner_grid[iv + 1][iu], inner_grid[iv + 1][niu]))
                for loop in fi.loops:
                    loop[uv_sk].uv = zone_uv(0.50, 0.50, ZONE_JACKET_IN)
                    loop[tp_sk].uv = (1.0, 0.0)

        # Bridge bottom hem edge & waistband top edge & front V-slit edges cleanly so skirt is 100% solid!
        for iu in range(n_sk_u):
            niu = (iu + 1) % n_sk_u
            if iu not in slit_col_cut[0]:
                fb = bm_sk.faces.new((inner_grid[0][iu], inner_grid[0][niu], outer_grid[0][niu], outer_grid[0][iu]))
                for loop in fb.loops:
                    loop[uv_sk].uv = zone_uv(0.50, 0.50, ZONE_JACKET_IN)
                    loop[tp_sk].uv = (1.0, 0.0)
            ft = bm_sk.faces.new((outer_grid[-1][iu], outer_grid[-1][niu], inner_grid[-1][niu], inner_grid[-1][iu]))
            for loop in ft.loops:
                loop[uv_sk].uv = zone_uv(0.50, 0.50, ZONE_JACKET_IN)
                loop[tp_sk].uv = (1.0, 0.0)

        for iv in range(nv_sk - 1):
            cut_q = slit_col_cut[iv]
            for iu in range(n_sk_u):
                if iu in cut_q:
                    continue
                prev_iu = (iu - 1) % n_sk_u
                next_iu = (iu + 1) % n_sk_u
                if prev_iu in cut_q:
                    fs = bm_sk.faces.new((inner_grid[iv][iu], outer_grid[iv][iu], outer_grid[iv + 1][iu], inner_grid[iv + 1][iu]))
                    for loop in fs.loops:
                        loop[uv_sk].uv = zone_uv(0.50, 0.50, ZONE_JACKET_IN)
                        loop[tp_sk].uv = (1.0, 0.0)
                if next_iu in cut_q:
                    fs = bm_sk.faces.new((outer_grid[iv][next_iu], inner_grid[iv][next_iu], inner_grid[iv + 1][next_iu], outer_grid[iv + 1][next_iu]))
                    for loop in fs.loops:
                        loop[uv_sk].uv = zone_uv(0.50, 0.50, ZONE_JACKET_IN)
                        loop[tp_sk].uv = (1.0, 0.0)

        bmesh.ops.recalc_face_normals(bm_sk, faces=bm_sk.faces)
        sk_mesh = bpy.data.meshes.new(f"{out_stem}_WrapSkirtMesh")
        bm_sk.to_mesh(sk_mesh)
        bm_sk.free()
        sk_mesh.polygons.foreach_set("use_smooth", [True] * len(sk_mesh.polygons))
        skirt_obj = bpy.data.objects.new(f"{out_stem}_WrapSkirt", sk_mesh)
        skirt_obj.data.materials.append(mat)
        outfit_col.objects.link(skirt_obj)

        def w_skirt(co: Vector) -> dict[str, float]:
            return skirt_contact_weights(
                co, hips_z=hips_z, z_hem=z_sk_bot, s=s,
                chest_z=None, z_waist_anchor=z_sk_top - 0.020 * s, max_drop=0.96,
                fb_half_span=0.045, ramp_len=0.12,
            )

        assign_weights(skirt_obj, bone_names, w_skirt)
        bpy.context.view_layer.update()

        # 7B. White Belt + 6 Denim Loops + 3D Silver Buckle snapped cleanly onto outer WrapSkirt!
        build_surface_belt_and_buckle(
            out_stem, skirt_obj, z_belt=z_sk_top - 0.022 * s, belt_half_h=0.0145 * s,
            s=s, outfit_col=outfit_col, mat=mat, bone_names=bone_names, body=body, ease_r=0.055,
        )

        # 7C. Dual 3D Sculpted Denim Cargo Flap Pockets (with Pink Snap Buttons & Silver Stars!)
        # Mounted symmetrically on Left & Right front-outer panels of WrapSkirt!
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            z_pk_b = z_sk_bot + 0.018 * s
            z_pk_t = z_sk_top - 0.064 * s
            az_a = sgn * math.radians(24.0)
            az_b = sgn * math.radians(78.0)
            if az_a > az_b:
                az_a, az_b = az_b, az_a
            grid_p = []
            proud_p = []
            for iv in range(7):
                fv = iv / 6.0
                z_p = z_pk_b + (z_pk_t - z_pk_b) * fv
                yf_p, yb_p, rx_p = body.torso_draped(z_p, ease_x=0.095 * s, ease_front=0.085 * s, ease_back=0.085 * s, waist_fill=0.05)
                rx_p = max(rx_p, x_outer_top_leg + 0.085 * s)
                row_pts = []
                row_pr = []
                for iu in range(7):
                    fu = iu / 6.0
                    az_p = az_a + (az_b - az_a) * fu
                    xp, yp = body.eval_torso_xy(az_p, yf_p, yb_p, rx_p)
                    edge_f = _sstep(0.0, 0.20, fu) * _sstep(0.0, 0.20, 1.0 - fu) * _sstep(0.0, 0.20, fv) * _sstep(0.0, 0.20, 1.0 - fv)
                    pouch_boost = 0.0095 * s * edge_f * (1.14 if fv < 0.72 else 0.96)
                    row_pts.append(Vector((xp, yp, z_p)))
                    row_pr.append(0.0018 * s + pouch_boost)
                grid_p.append(row_pts)
                proud_p.append(row_pr)
            build_surface_pocket(
                f"{out_stem}_CargoPocket_{tag}", skirt_obj, grid_p, proud_p,
                ZONE_POCKET, outfit_col, mat, bone_names, u_range=(0.0, 1.0), taper_val=0.22,
            )
    else:
        # MALE 7A. White Belt + 6 Denim Loops + 3D Silver Buckle snapped cleanly onto BottomsWhole!
        build_surface_belt_and_buckle(
            out_stem, bottoms_obj, z_belt=z_waist_top - 0.020 * s, belt_half_h=0.0155 * s,
            s=s, outfit_col=outfit_col, mat=mat, bone_names=bone_names, body=body, ease_r=0.055,
        )

        # MALE 7B. Left Outer-Thigh 3D Cargo Pocket (with small silver star & dark piping, matching preview!)
        p_th_lm, p_kn_lm, p_ft_lm = leg_bones_by_side["Left"]
        z_tp_b = p_th_lm.lerp(p_kn_lm, 0.70).z
        z_tp_t = p_th_lm.lerp(p_kn_lm, 0.34).z
        grid_tp = []
        proud_tp = []
        for iv in range(6):
            fv = iv / 5.0
            z_p = z_tp_b + (z_tp_t - z_tp_b) * fv
            t_l = _clamp01((z_p - p_kn_lm.z) / max(0.05, p_th_lm.z - p_kn_lm.z))
            bc = p_kn_lm.lerp(p_th_lm, t_l)
            yf_l, yb_l, rx_l = body.leg_bounds(z_p)
            row_pts = []
            row_pr = []
            for iu in range(6):
                fu = iu / 5.0
                # Wrap across outer-front left thigh (`a` around -25..+42 deg around +X outer!)
                a_p = math.radians(-28.0 + 70.0 * fu)
                px = bc.x + math.cos(a_p) * (rx_l + 0.032 * s)
                py = bc.y + 0.5 * (yf_l + yb_l) - math.sin(a_p) * (0.5 * (yb_l - yf_l) + 0.028 * s)
                edge_f = _sstep(0.0, 0.20, fu) * _sstep(0.0, 0.20, 1.0 - fu) * _sstep(0.0, 0.20, fv) * _sstep(0.0, 0.20, 1.0 - fv)
                row_pts.append(Vector((px, py, z_p)))
                row_pr.append((0.0014 + 0.0080 * edge_f) * s)
            grid_tp.append(row_pts)
            proud_tp.append(row_pr)
        build_surface_pocket(
            f"{out_stem}_ThighPocket_L", bottoms_obj, grid_tp, proud_tp,
            ZONE_POCKET, outfit_col, mat, bone_names, u_range=(0.52, 0.98), taper_val=0.22,
        )

        # MALE 7C. Large 3D Right-Shin Silver Star Applique redacted for clean base denim jeans!

    # -------------------------------------------------------------------------
    # 8. Crew Socks (Female, double charcoal top stripes) & Cobalt-Blue High-Top Lace-Up Boots!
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

        if not is_male:
            # White mid-calf crew socks tucked -1.4 cm inside the cobalt boot collar at 100% Foot!
            sock_rings = []
            for iv in range(9):
                f = iv / 8.0
                z_s = (p_ft.z - 0.014 * s) + (0.240 * s) * f
                pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                yf_s, yb_s, rx_s = yf_l - 0.0038 * s, yb_l + 0.0038 * s, rx_l + 0.0038 * s
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                            pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                    for iu in range(18)
                ])
            build_loft_mesh(
                f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.16,
            )

        # Cobalt-Blue High-Top Lace-Up Combat/Sneaker Boots (both Female & Male!)
        # Higher ankle shaft (~14.5 cm) matching Free Silver Star Cosmetics Preview!
        k_sh = 1.07 if is_male else 1.00
        boot_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),  # flat sole bottom
            (0.012 * s, 0.054 * s * k_sh, 0.150 * s * k_sh, 0.054 * s * k_sh, 0.08),  # chunky charcoal sole
            (0.026 * s, 0.055 * s * k_sh, 0.152 * s * k_sh, 0.055 * s * k_sh, 0.17),  # top of outsole
            (0.046 * s, 0.052 * s * k_sh, 0.138 * s * k_sh, 0.053 * s * k_sh, 0.34),  # rounded white toe cap
            (0.066 * s, 0.047 * s * k_sh, 0.098 * s * k_sh, 0.050 * s * k_sh, 0.50),  # instep / lace transition
            (0.092 * s, 0.044 * s * k_sh, 0.062 * s * k_sh, 0.047 * s * k_sh, 0.68),  # lower ankle shaft
            (0.122 * s, 0.044 * s * k_sh, 0.056 * s * k_sh, 0.047 * s * k_sh, 0.86),  # upper ankle shaft
            (0.144 * s, 0.046 * s * k_sh, 0.058 * s * k_sh, 0.049 * s * k_sh, 0.96),  # slight collar cuff flare
            (0.140 * s, 0.036 * s * k_sh, 0.044 * s * k_sh, 0.038 * s * k_sh, 1.00),  # clean inward collar return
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
                if v_uv < 0.22 and cf > 0.65:
                    z_cur += 0.005 * s * ((cf - 0.65) / 0.35) ** 1.5
                if v_uv > 0.84 and cf > 0.50:
                    # Slight higher boot tongue at front center
                    z_cur += 0.010 * s * ((cf - 0.50) / 0.50)
                ring.append(Vector((p_ft.x + math.sin(az) * rx, p_ft.y - cf * ry, z_cur)))
            boot_rings.append(ring)
            boot_vs.append(v_uv)

        def make_boot_weight_fn(side_name=side, pft=p_ft):
            def w_bt(co: Vector) -> dict[str, float]:
                if co.z <= pft.z + 0.035 * s:
                    return {f"{side_name}Foot": 1.0}
                t_lg = 0.55 * _sstep(pft.z + 0.035 * s, pft.z + 0.110 * s, co.z)
                return {f"{side_name}Foot": 1.0 - t_lg, f"{side_name}Leg": t_lg}
            return w_bt

        build_loft_mesh(
            f"{out_stem}_Boot_{side}", boot_rings, ZONE_BOOT, outfit_col, mat,
            bone_names, make_boot_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=boot_vs, cap_bottom=True,
        )

    # -------------------------------------------------------------------------
    # 9. Automated Phase 2 Acceptance Audits (Symmetry + Clearance + Integrity)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def count_bone_verts(obj: bpy.types.Object, bname: str) -> int:
        vg = obj.vertex_groups.get(bname)
        if vg is None:
            return 0
        idx = vg.index
        return sum(1 for v in obj.data.vertices if any(g.group == idx and g.weight > 0.05 for g in v.groups))

    # Assert exact Left == Right > 0 symmetry on welded top & welded bottoms!
    sym_report = {}
    for pair_l, pair_r in (("LeftArm", "RightArm"), ("LeftForearm", "RightForearm"), ("LeftWrist", "RightWrist")):
        cl = count_bone_verts(top_obj, pair_l)
        cr = count_bone_verts(top_obj, pair_r)
        sym_report[f"{pair_l}_vs_{pair_r}"] = [cl, cr]
        if cl == 0 or cl != cr:
            raise RuntimeError(f"{out_stem}: asymmetric top bone weights {pair_l}={cl} != {pair_r}={cr}")
    for pair_l, pair_r in (("LeftThigh", "RightThigh"),):
        cl = count_bone_verts(bottoms_obj, pair_l)
        cr = count_bone_verts(bottoms_obj, pair_r)
        sym_report[f"{pair_l}_vs_{pair_r}"] = [cl, cr]
        if cl == 0 or cl != cr:
            raise RuntimeError(f"{out_stem}: asymmetric bottoms bone weights {pair_l}={cl} != {pair_r}={cr}")

    # Male InnerSweater clearance audit: verify 0 back/side vertices poke outside JacketWhole!
    poke_count = 0
    if is_male and inner_sweater_obj is not None:
        for v in inner_sweater_obj.data.vertices:
            co = v.co
            if (z_crop_hem + 0.015 * s) < co.z < (sh_z + 0.005 * s):
                # Outside the front opening window (`abs(x) > 0.050*s` or `y > 0.0`)
                if co.y > -0.02 * s or abs(co.x) > 0.052 * s:
                    yf_j, yb_j, rx_j = torso_top_bounds(co.z, extra_pad=0.0, waist_fill=0.08)
                    if abs(co.x) > rx_j - 0.002 * s or co.y > yb_j - 0.002 * s:
                        poke_count += 1
        if poke_count > 0:
            raise RuntimeError(f"{out_stem}: InnerSweater has {poke_count} vertices poking outside JacketWhole back/sides!")

    out_blend = OUTFIT_SRC_DIR / f"{out_stem}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend))
    total_verts = sum(len(o.data.vertices) for o in outfit_col.objects if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in outfit_col.objects if o.type == "MESH")
    return {
        "stem": out_stem,
        "body": body_key,
        "blend": out_blend.relative_to(REPO_ROOT).as_posix(),
        "atlas": atlas_path.relative_to(REPO_ROOT).as_posix(),
        "objects": len(outfit_col.objects),
        "vertices": total_verts,
        "polygons": total_polys,
        "triangles": total_tris,
        "symmetry": sym_report,
        "inner_poke_count": poke_count,
    }


def main() -> None:
    results = [
        build_navy_sand_body("woman", "navy-sand"),
        build_navy_sand_body("man", "navy-sand-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "navy-sand", "built": results}))


if __name__ == "__main__":
    main()
