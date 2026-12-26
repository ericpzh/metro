"""Dedicated Phase 2 High-Craft Authoring Script: Breton Stripes (slot: `street-breton`).

Preserves the unmistakable French-casual Breton navy & warm-ivory horizontal-striped identity
from `.preview/genshin-human-ref/ingame/outfits/street-breton.png` (NO headwear, NO baked bag
or backpack straps on the torso) while elevating BOTH sexes to HoYoverse Phase 2 quality using
`tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py`:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/street-breton.blend` + `street-breton_atlas.png`
      * Continuous welded Breton navy & warm-ivory horizontal-striped rib-knit pullover sweater
        with aligned horizontal torso + sleeve stripes, soft brushed-knit cel folds, plain ivory
        mariniere shoulder yoke, navy ribbed waist hem & snug navy ribbed wrist cuffs
      * Crisp double-walled rolled ivory knit boatneck collar (single-color inner return,
        OutlineTaper=1.0, 0 top intrusion) over a subtle crisp white cotton inner collar rim
      * 3 sculpted classic French pull-marin antique-brass & navy-enamel left-shoulder buttons
      * Continuous welded high-waisted tailored French slate-indigo denim-twill straight-leg
        trousers with subtle turned-up selvedge ankle cuff tucked -1.4 cm into the sneaker collar
      * Sculpted 3D cognac-tan leather waist belt with brushed-brass buckle, keeper & 5 belt loops
      * French minimalist off-white court sneakers with maritime navy twin side stripes & heel tab

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/street-breton-man.blend` + `street-breton-man_atlas.png`
      * Matching continuous welded Breton navy & warm-ivory horizontal-striped knit pullover
        sweater with athletic S-curve drape, rolled boatneck/crewneck ivory rib collar over crisp
        white cotton inner crew collar, 3 subtle matte-navy & pewter left-shoulder placket buttons
      * Continuous welded tailored deep maritime indigo-navy straight-leg twill trousers with
        clean ankle turn-up cuff tucked -1.4 cm into the sneaker collar
      * Sculpted 3D dark-espresso leather waist belt with brushed-pewter buckle, keeper & 5 loops
      * French minimalist off-white court sneakers with maritime navy side stripes & navy heel tab

Run via:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_street_breton.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + renders:
  npm run blender:inspect -- blender/anime-people/outfits/street-breton.blend
  npm run blender:inspect -- blender/anime-people/outfits/street-breton-man.blend
  npm run blender:export-outfit -- --outfit street-breton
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
        # Warm French mariniere ivory knit (airy, warm cream, never sterile grey-white)
        "ivory_lit": hex_rgb("#F7F3E7"),
        "ivory_mid": hex_rgb("#EFE8D6"),
        "ivory_shd": hex_rgb("#D5CCB7"),
        "ivory_rib": hex_rgb("#E8E0CC"),
        "ivory_in": hex_rgb("#E5DEC9"),
        # Deep maritime Breton navy knit (rich lifted indigo-navy, never dead black)
        "navy_lit": hex_rgb("#3F5073"),
        "navy_mid": hex_rgb("#2C3B59"),
        "navy_shd": hex_rgb("#1D283E"),
        "navy_rib": hex_rgb("#26334E"),
        "navy_ink": hex_rgb("#131A29"),
        # Crisp white cotton inner crew/boatneck undershirt trim
        "inner_tee": hex_rgb("#F5F6F8"),
        # Tailored French trousers: slate-indigo denim-twill (woman, faithful to ref) / deep maritime indigo-navy (man)
        "pant_lit": hex_rgb("#435473") if is_male else hex_rgb("#547299"),
        "pant_mid": hex_rgb("#31415C") if is_male else hex_rgb("#435E82"),
        "pant_shd": hex_rgb("#1F2B40") if is_male else hex_rgb("#2C405C"),
        "pant_ink": hex_rgb("#131A28") if is_male else hex_rgb("#1B283B"),
        "pant_cuff": hex_rgb("#4E6080") if is_male else hex_rgb("#6886AD"),
        "pant_stitch": hex_rgb("#7A869B") if is_male else hex_rgb("#9CB0C9"),
        # Leather belt: warm cognac-tan (woman) / rich dark espresso-cognac (man)
        "belt_lit": hex_rgb("#5E4133") if is_male else hex_rgb("#A66A42"),
        "belt_mid": hex_rgb("#452E24") if is_male else hex_rgb("#885230"),
        "belt_shd": hex_rgb("#2B1B15") if is_male else hex_rgb("#5C351E"),
        "belt_ink": hex_rgb("#1A100C") if is_male else hex_rgb("#3B2011"),
        # Hardware: brushed satin pewter-brass (man) / warm antique brass (woman)
        "metal_lit": hex_rgb("#DCDCE2") if is_male else hex_rgb("#E6CA8A"),
        "metal_mid": hex_rgb("#B2B5C0") if is_male else hex_rgb("#C4A15A"),
        "metal_shd": hex_rgb("#6E7280") if is_male else hex_rgb("#7D612D"),
        "metal_ink": hex_rgb("#2E323D") if is_male else hex_rgb("#3D2D12"),
        # French minimalist off-white court sneakers with maritime navy accents
        "shoe_upper": hex_rgb("#F2EFE8"),
        "shoe_upper_shd": hex_rgb("#DBD5C9"),
        "shoe_suede": hex_rgb("#E2DCD1"),
        "shoe_sole": hex_rgb("#F7F6F2"),
        "shoe_tread": hex_rgb("#293040"),
        "shoe_navy": hex_rgb("#2A3957"),
        "shoe_navy_lit": hex_rgb("#3E5075"),
        "shoe_lace": hex_rgb("#5A657A"),
        "shoe_collar": hex_rgb("#232F47"),
    }


# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing below ZONE_TORSO gives sleeves (430x983 px) and trousers (594x840 px)
# ~1:1 square texels matching ZONE_TORSO (~1750 px/m vertical) — zero mipmap/mosaic blur!
ZONE_TORSO = ((0.00, 1.00), (0.62, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.14, 0.62))
ZONE_SHOE = ((0.00, 0.42), (0.00, 0.14))
ZONE_COLLAR = ((0.42, 0.66), (0.53, 0.62))
ZONE_INNER_TEE = ((0.66, 0.74), (0.53, 0.62))
ZONE_NECK_SKIN = ((0.74, 0.82), (0.53, 0.62))
ZONE_BELT = ((0.82, 0.92), (0.53, 0.62))
ZONE_METAL = ((0.92, 1.00), (0.53, 0.62))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.53))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.41))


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


def _paint_breton_stripes(
    sub: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    bands: list[tuple[float, float]],
    pal: dict[str, tuple[float, float, float]],
    edge_soft: float = 0.0020,
) -> np.ndarray:
    """Paint crisp horizontal Breton navy stripes over warm ivory knit, returning the navy mask."""
    navy_mask = np.zeros_like(v, dtype=np.float32)
    for v_lo, v_hi in bands:
        m = smoothstep(v_lo - edge_soft, v_lo + edge_soft, v) * (1.0 - smoothstep(v_hi - edge_soft, v_hi + edge_soft, v))
        navy_mask = np.maximum(navy_mask, m)
    blend_rgb(sub, navy_mask, pal["navy_mid"])
    # Subtle crisp knit course boundary right along the color change (zero wide halo!)
    for v_lo, v_hi in bands:
        for vb in (v_lo, v_hi):
            edge_m = (1.0 - smoothstep(0.0008, 0.0022, np.abs(v - vb))) * 0.24
            blend_rgb(sub, edge_m, pal["navy_shd"])
    return navy_mask


# -----------------------------------------------------------------------------
# 2048x2048 Soft-Knit Breton Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_street_breton_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 French-casual Breton soft-knit + tailored-twill cel atlas."""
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
    # ZONE A: Breton Striped Knit Sweater Torso
    # u=0.50 front center, u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # v=0.00..0.130 dark navy ribbed waist hem; v=0.130..0.858 alternating ivory/navy stripes;
    # v=0.858..1.000 classic mariniere plain ivory shoulder yoke!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = pal["ivory_mid"]
    sub[..., 3] = 1.0

    # 1. Paint crisp horizontal Breton stripes BEFORE knit form shading & cel folds!
    torso_navy_bands = [
        (0.228, 0.312),
        (0.410, 0.494),
        (0.592, 0.676),
        (0.774, 0.858),
    ]
    navy_m = _paint_breton_stripes(sub, u, v, torso_navy_bands, pal, edge_soft=0.0020)

    # 2. Fine tactile vertical fisherman-knit rib texture across sweater body (v >= 0.130)
    body_mask = smoothstep(0.128, 0.136, v)
    knit_col = np.cos(u * 48.0 * math.pi * 2.0)
    knit_row = np.sin(v * 92.0 * math.pi * 2.0)
    knit_shd = smoothstep(-0.20, -0.92, knit_col) * body_mask * 0.20
    knit_hi = smoothstep(0.25, 0.92, knit_col) * body_mask * 0.14
    knit_purl = smoothstep(-0.35, -0.95, knit_row) * body_mask * 0.08
    modulate_lighting(
        sub,
        np.maximum(knit_shd, knit_purl),
        knit_hi,
        shadow_tint=(0.82, 0.82, 0.86),
        highlight_tint=(1.06, 1.06, 1.07),
    )

    # 3. Broad soft matte-knit form shading (lifted upper chest/back sheen + soft side/armpit AO)
    chest_sheen = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50)))
    back_sheen = smoothstep(0.34, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.13, 0.24, v)
    modulate_lighting(
        sub,
        side_ao * 0.52,
        np.maximum(chest_sheen, back_sheen * 0.72) * 0.42,
        shadow_tint=(0.74, 0.75, 0.82),
        highlight_tint=(1.08, 1.08, 1.09),
    )

    # Bounded set-in / mariniere shoulder knit seams (using _sd_segment so zero unbounded shadow bleed!)
    for ax, ay, bx, by in [
        (0.418, 0.955, 0.305, 0.865),
        (0.582, 0.955, 0.695, 0.865),
        (0.082, 0.955, 0.195, 0.865),
        (0.918, 0.955, 0.805, 0.865),
    ]:
        d_s = _sd_segment(u, v, ax, ay, bx, by)
        blend_rgb(sub, (1.0 - smoothstep(0.0012, 0.0028, d_s)) * 0.42, pal["navy_ink"])

    # Bounded vertical side knit seams running down left & right flanks (u = 0.25, 0.75)
    for us in (0.25, 0.75):
        d_fl = _sd_segment(u, v, us, 0.135, us, 0.625)
        blend_rgb(sub, (1.0 - smoothstep(0.0012, 0.0028, d_fl)) * 0.42, pal["navy_ink"])

    # 4. AUTHENTIC HOYOVERSE SOFT-KNIT CEL FOLDS (modulated OVER the Breton stripes!)
    # Armpit-to-chest curved diagonal tension folds (front left & right)
    paint_cel_fold(
        sub, u, v, (0.285, 0.65), (0.338, 0.57), (0.398, 0.49),
        shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.58,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.10, 1.12),
    )
    paint_cel_fold(
        sub, u, v, (0.296, 0.50), (0.336, 0.41), (0.385, 0.32),
        shadow_width=0.020, highlight_width=0.015, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.74, 0.75, 0.82), highlight_tint=(1.09, 1.09, 1.11),
    )
    paint_cel_fold(
        sub, u, v, (0.715, 0.65), (0.662, 0.57), (0.602, 0.49),
        shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.58,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.72, 0.73, 0.80), highlight_tint=(1.10, 1.10, 1.12),
    )
    paint_cel_fold(
        sub, u, v, (0.704, 0.50), (0.664, 0.41), (0.615, 0.32),
        shadow_width=0.020, highlight_width=0.015, ink_width=0.0020,
        shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.74, 0.75, 0.82), highlight_tint=(1.09, 1.09, 1.11),
    )
    # Soft underbust / mid-torso gentle knit drape shadow (subtle on woman)
    if not is_male:
        paint_cel_fold(
            sub, u, v, (0.415, 0.545), (0.500, 0.528), (0.585, 0.545),
            shadow_width=0.018, highlight_width=0.014, ink_width=0.0014,
            shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.22, ink_strength=0.24,
            ink_rgb=pal["navy_ink"], shadow_tint=(0.82, 0.82, 0.86), highlight_tint=(1.06, 1.06, 1.08),
        )
    # Back shoulder-blade & lumbar soft knit drape folds
    paint_cel_fold(
        sub, u, v, (0.215, 0.64), (0.162, 0.53), (0.105, 0.41),
        shadow_width=0.024, highlight_width=0.017, ink_width=0.0022,
        shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.54,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.73, 0.74, 0.81), highlight_tint=(1.09, 1.09, 1.11),
    )
    paint_cel_fold(
        sub, u, v, (0.785, 0.64), (0.838, 0.53), (0.895, 0.41),
        shadow_width=0.024, highlight_width=0.017, ink_width=0.0022,
        shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.54,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.73, 0.74, 0.81), highlight_tint=(1.09, 1.09, 1.11),
    )
    paint_cel_fold(
        sub, u, v, (0.04, 0.25), (0.13, 0.22), (0.23, 0.27),
        shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.74, 0.75, 0.82), highlight_tint=(1.08, 1.08, 1.10),
    )
    paint_cel_fold(
        sub, u, v, (0.96, 0.25), (0.87, 0.22), (0.77, 0.27),
        shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
        shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.74, 0.75, 0.82), highlight_tint=(1.08, 1.08, 1.10),
    )

    # Gentle blouson knit gathering pleats right above the navy ribbed waist hem (soft & natural!)
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.132, v_top=0.27, num_pleats=9, phase_offset=0.35,
        shadow_strength=0.24, highlight_strength=0.18, ink_rgb=pal["navy_ink"],
        shadow_tint=(0.82, 0.82, 0.86), highlight_tint=(1.07, 1.07, 1.08), ink_strength=0.22,
    )

    # 5. Deep Maritime Navy Ribbed Waist Hem (v in [0.000, 0.132]) with clean single-color inner return (v < 0.016)
    rib_zone = 1.0 - smoothstep(0.128, 0.135, v)
    blend_rgb(sub, rib_zone, pal["navy_rib"])
    rib_wave = np.cos(u * 28.0 * math.pi * 2.0)
    in_outer_rib = rib_zone * smoothstep(0.014, 0.022, v)
    blend_rgb(sub, smoothstep(0.10, 0.85, rib_wave) * in_outer_rib * 0.32, pal["navy_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, rib_wave) * in_outer_rib * 0.48, pal["navy_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, rib_wave) * in_outer_rib * 0.72, pal["navy_ink"])
    # Subtle knit transition groove at top of navy ribbed hem
    blend_rgb(sub, smoothstep(0.095, 0.132, v) * in_outer_rib * 0.42, pal["navy_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.132))) * 0.88, pal["navy_ink"])
    # Clean single-color inner hem return at v < 0.016 (no stripes/noise inside hem lip!)
    in_hem_ret = 1.0 - smoothstep(0.012, 0.018, v)
    blend_rgb(sub, in_hem_ret, pal["navy_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=185.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=19)

    # =========================================================================
    # ZONE B: Crisp Rolled Ivory Boatneck Collar (v=[0..0.82] outer rib knit, v=[0.82..1.00] single-color inner return!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = pal["ivory_rib"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.805, 0.825, v)
    # Soft rolled volume highlight along upper crest + soft shadow at collar-to-yoke seam
    blend_rgb(sub, smoothstep(0.35, 0.76, v) * in_outer_col * 0.55, pal["ivory_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.28, v)) * in_outer_col * 0.55, pal["ivory_shd"])
    # Fine knit ribbing running around the rolled boatneck rim
    c_rib = np.cos(u * 38.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.88, c_rib) * in_outer_col * 0.25, pal["ivory_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, c_rib) * in_outer_col * 0.35, pal["ivory_shd"])
    blend_rgb(sub, smoothstep(-0.86, -0.98, c_rib) * in_outer_col * 0.40, pal["navy_ink"])
    # Delicate navy tipping seam right at the base where collar joins the ivory yoke
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.032, v)) * in_outer_col * 0.45, pal["navy_shd"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=85.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=29)
    # Single-color clean inner collar return (v >= 0.82): ZERO stripes, ZERO Z-fighting!
    in_inner_col = smoothstep(0.810, 0.830, v)
    blend_rgb(sub, in_inner_col, pal["ivory_in"])

    # =========================================================================
    # ZONE C: Crisp Single-Color White Cotton Inner Collar Trim + NeckSkin + Belt + Hardware
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., :3] = pal["inner_tee"]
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

    # Leather Belt (stitched beveled cognac / espresso leather)
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = pal["belt_mid"]
    sub[..., 3] = 1.0
    # Rounded leather strap highlight along center + dark burnished edges top & bottom
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.36, np.abs(v - 0.54))) * 0.55, pal["belt_lit"])
    edge_b = 1.0 - smoothstep(0.08, 0.22, np.minimum(v, 1.0 - v))
    blend_rgb(sub, edge_b * 0.68, pal["belt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.08, np.minimum(v, 1.0 - v))) * 0.85, pal["belt_ink"])
    # Subtle top & bottom saddle-stitch dashes
    dash = ((u * 28.0) % 1.0 < 0.56).astype(np.float32)
    for sv in (0.20, 0.80):
        st_m = (1.0 - smoothstep(0.018, 0.036, np.abs(v - sv))) * dash * 0.55
        blend_rgb(sub, st_m, pal["belt_lit"])
    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=20.0, weave_freq_v=32.0, fleece_mottle=0.022, seed=37)

    # Hardware (Brushed Brass / Pewter Buckle + Breton Shoulder Enamel Buttons)
    sub, u, v = zone_slice(ZONE_METAL)
    sub[..., :3] = pal["metal_mid"]
    sub[..., 3] = 1.0
    # Lower half (v < 0.50): brushed metallic buckle sheen
    diag = np.clip(0.5 + 0.5 * np.sin((u * 1.4 + v * 1.8) * math.pi), 0.0, 1.0)
    blend_rgb(sub, smoothstep(0.55, 0.90, diag) * 0.65, pal["metal_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.15, 0.45, diag)) * 0.55, pal["metal_shd"])
    # Upper half (v >= 0.52): maritime shoulder button rim (metallic rim at edges, deep navy enamel center!)
    in_btn = smoothstep(0.50, 0.53, v)
    bv = (v - 0.52) / 0.48
    r_btn = np.sqrt(((u - 0.50) * 2.0) ** 2 + ((bv - 0.50) * 2.0) ** 2)
    enamel = (1.0 - smoothstep(0.58, 0.66, r_btn)) * in_btn
    blend_rgb(sub, enamel, pal["navy_mid"])
    enamel_hi = (1.0 - smoothstep(0.15, 0.42, np.sqrt(((u - 0.44) * 2.2) ** 2 + ((bv - 0.60) * 2.2) ** 2))) * enamel
    blend_rgb(sub, enamel_hi * 0.55, pal["navy_lit"])
    rim_ink = (1.0 - smoothstep(0.03, 0.08, np.abs(r_btn - 0.62))) * in_btn
    blend_rgb(sub, rim_ink * 0.75, pal["metal_ink"])

    # =========================================================================
    # ZONE D: Breton Striped Knit Sleeves (Portrait 430x983 px, ~1:1 Square Texels!)
    # u=0.50 = OUTER LATERAL ARM; v=0.00..0.135 = navy ribbed cuff; v=0.855..1.00 = plain ivory cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = pal["ivory_mid"]
    sub[..., 3] = 1.0

    # 1. Paint crisp aligned horizontal Breton navy stripes along the sleeve BEFORE cel folds!
    sleeve_navy_bands = [
        (0.207, 0.279),
        (0.351, 0.423),
        (0.495, 0.567),
        (0.639, 0.711),
        (0.783, 0.855),
    ]
    _paint_breton_stripes(sub, u, v, sleeve_navy_bands, pal, edge_soft=0.0014)

    # 2. Fine knit rib grain along sleeve body (v >= 0.135)
    slv_body = smoothstep(0.132, 0.140, v)
    sk_col = np.cos(u * 26.0 * math.pi * 2.0)
    sk_row = np.sin(v * 76.0 * math.pi * 2.0)
    modulate_lighting(
        sub,
        np.maximum(smoothstep(-0.20, -0.92, sk_col) * 0.18, smoothstep(-0.35, -0.95, sk_row) * 0.08) * slv_body,
        smoothstep(0.25, 0.92, sk_col) * 0.13 * slv_body,
        shadow_tint=(0.82, 0.82, 0.86),
        highlight_tint=(1.06, 1.06, 1.07),
    )

    # 3. Broad sleeve form shading (outer arm lift + inner arm shadow)
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.20, 0.82, v)
    inner_arm = 1.0 - smoothstep(0.05, 0.25, np.minimum(u, 1.0 - u))
    modulate_lighting(
        sub,
        inner_arm * 0.52,
        outer_hi * 0.36,
        shadow_tint=(0.74, 0.75, 0.82),
        highlight_tint=(1.08, 1.08, 1.09),
    )

    # 4. Soft HoYoverse Sleeve Knit Folds (applied OVER Breton stripes!)
    # Elbow compression V-folds (aligned to arc-length elbow at v ~ 0.49)
    paint_cel_fold(
        sub, u, v, (0.08, 0.52), (0.20, 0.49), (0.34, 0.45),
        shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.58,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.73, 0.74, 0.82), highlight_tint=(1.09, 1.09, 1.11),
    )
    paint_cel_fold(
        sub, u, v, (0.92, 0.52), (0.80, 0.49), (0.66, 0.45),
        shadow_width=0.034, highlight_width=0.024, ink_width=0.0032,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.58,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.73, 0.74, 0.82), highlight_tint=(1.09, 1.09, 1.11),
    )
    # Mid-forearm gentle diagonal blouson knit drape
    paint_cel_fold(
        sub, u, v, (0.20, 0.36), (0.32, 0.29), (0.44, 0.22),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.75, 0.76, 0.83), highlight_tint=(1.08, 1.08, 1.10),
    )
    paint_cel_fold(
        sub, u, v, (0.80, 0.36), (0.68, 0.29), (0.56, 0.22),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.50,
        ink_rgb=pal["navy_ink"], shadow_tint=(0.75, 0.76, 0.83), highlight_tint=(1.08, 1.08, 1.10),
    )
    # Soft gathered knit pleats right above the dark navy ribbed wrist cuff
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.135, v_top=0.27, num_pleats=8, phase_offset=0.30,
        shadow_strength=0.28, highlight_strength=0.20, ink_rgb=pal["navy_ink"],
        shadow_tint=(0.80, 0.81, 0.86), highlight_tint=(1.07, 1.07, 1.09), ink_strength=0.24,
    )

    # 5. Deep Maritime Navy Ribbed Wrist Cuff (v in [0.000, 0.135])
    in_cuff = 1.0 - smoothstep(0.131, 0.139, v)
    blend_rgb(sub, in_cuff, pal["navy_rib"])
    c_wave = np.cos(u * 18.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_cuff * 0.34, pal["navy_lit"])
    blend_rgb(sub, smoothstep(-0.10, -0.80, c_wave) * in_cuff * 0.48, pal["navy_shd"])
    blend_rgb(sub, smoothstep(-0.84, -0.98, c_wave) * in_cuff * 0.72, pal["navy_ink"])
    blend_rgb(sub, smoothstep(0.095, 0.135, v) * in_cuff * 0.40, pal["navy_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.135))) * 0.88, pal["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, v)) * 0.88, pal["navy_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=68.0, weave_freq_v=165.0, fleece_mottle=0.012, seed=47)

    # =========================================================================
    # ZONE E1: Tailored French Denim / Twill Pelvis & Waistband (u=0.50 FRONT, u=0/1 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = pal["pant_mid"]
    sub[..., 3] = 1.0

    # Broad soft twill sheen across front upper hips & back seat (seamless with ZONE_BOTTOM!)
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, pal["pant_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.32, pal["pant_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, pal["pant_shd"])

    # Tailored waistband topstitch line right below the belt zone (v ~ 0.62)
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, np.abs(v - 0.63))) * 0.72, pal["pant_ink"])
    blend_rgb(sub, smoothstep(0.63, 0.90, v) * 0.28, pal["pant_shd"])

    # Front tailored fly seam + J-stitch curve + crotch Y-tension folds
    paint_seam_line(sub, u, v, (0.50, 0.62), (0.50, 0.36), (0.50, 0.10),
                    width=0.0030, ink_rgb=pal["pant_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.522, 0.62), (0.522, 0.38), (0.502, 0.24),
                    width=0.0022, ink_rgb=pal["pant_stitch"], ink_strength=0.52, stitch_dash_count=7)
    paint_cel_fold(
        sub, u, v, (0.50, 0.18), (0.43, 0.32), (0.34, 0.50),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
        shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.15, 1.15, 1.18),
    )
    paint_cel_fold(
        sub, u, v, (0.50, 0.18), (0.57, 0.32), (0.66, 0.50),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0030,
        shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.36, ink_strength=0.54,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.69, 0.76), highlight_tint=(1.15, 1.15, 1.18),
    )
    # Slanted French chino / denim front side pockets with crisp topstitching
    paint_seam_line(sub, u, v, (0.375, 0.62), (0.348, 0.44), (0.305, 0.26),
                    width=0.0030, ink_rgb=pal["pant_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.625, 0.62), (0.652, 0.44), (0.695, 0.26),
                    width=0.0030, ink_rgb=pal["pant_ink"], ink_strength=0.72)
    # Continuous outer side seam at u = 0.25 and u = 0.75 matching ZONE_BOTTOM u = 0.50 1:1!
    for u_hip in (0.25, 0.75):
        paint_seam_line(sub, u, v, (u_hip, 0.02), (u_hip, 0.34), (u_hip, 0.62),
                        width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.72)
        paint_seam_line(sub, u, v, (u_hip + 0.007, 0.02), (u_hip + 0.007, 0.34), (u_hip + 0.007, 0.62),
                        width=0.0018, ink_rgb=pal["pant_stitch"], ink_strength=0.42, stitch_dash_count=10)
    # Back center seat seam + tailored back welt/patch pocket top lines + under-seat drape creases
    paint_seam_line(sub, u, v, (0.004, 0.62), (0.004, 0.34), (0.004, 0.06),
                    width=0.0030, ink_rgb=pal["pant_ink"], ink_strength=0.70)
    paint_seam_line(sub, u, v, (0.045, 0.48), (0.115, 0.46), (0.185, 0.48),
                    width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.68)
    paint_seam_line(sub, u, v, (0.955, 0.48), (0.885, 0.46), (0.815, 0.48),
                    width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.68)
    paint_cel_fold(
        sub, u, v, (0.02, 0.20), (0.10, 0.29), (0.18, 0.39),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.62,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.66, 0.68, 0.75), highlight_tint=(1.15, 1.15, 1.18),
    )
    paint_cel_fold(
        sub, u, v, (0.98, 0.20), (0.90, 0.29), (0.82, 0.39),
        shadow_width=0.030, highlight_width=0.022, ink_width=0.0028,
        shadow_side=1.0, shadow_strength=0.58, highlight_strength=0.34, ink_strength=0.62,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.66, 0.68, 0.75), highlight_tint=(1.15, 1.15, 1.18),
    )

    apply_soft_fabric_weave(sub, u, v, strength=0.024, weave_freq_u=100.0, weave_freq_v=48.0, fleece_mottle=0.018, seed=53)

    # =========================================================================
    # ZONE E2: Tailored French Straight-Leg Trousers (u=0.50 OUTER LEG, u=0.75 FRONT, u=0.25 BACK)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = pal["pant_mid"]
    sub[..., 3] = 1.0

    # Broad tubular matte-twill sheen down front & back legs + inner thigh AO
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.62, pal["pant_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.08, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.10, 0.88, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.32), pal["pant_lit"])

    # Outer leg tailored topstitched side seam at u = 0.50 (matches ZONE_PELVIS u = 0.25 / 0.75 1:1!)
    in_leg_body = smoothstep(0.082, 0.092, v)
    paint_seam_line(sub, u, v, (0.50, 0.09), (0.50, 0.54), (0.50, 0.99),
                    width=0.0028, ink_rgb=pal["pant_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.507, 0.09), (0.507, 0.54), (0.507, 0.99),
                    width=0.0018, ink_rgb=pal["pant_stitch"], ink_strength=0.40, stitch_dash_count=18)
    # Inner leg tailored inseam
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, pal["pant_ink"])

    # Soft tailored trouser cel folds (natural French denim/twill drape — crisp & understated!)
    # (a) Upper thigh diagonal drape folds descending from crotch
    paint_cel_fold(
        sub, u, v, (0.95, 0.89), (0.83, 0.82), (0.69, 0.75),
        shadow_width=0.038, highlight_width=0.030, ink_width=0.0028,
        shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.50,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.70, 0.77), highlight_tint=(1.15, 1.15, 1.18),
    )
    paint_cel_fold(
        sub, u, v, (0.93, 0.78), (0.83, 0.73), (0.73, 0.68),
        shadow_width=0.030, highlight_width=0.024, ink_width=0.0022,
        shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.26, ink_strength=0.40,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.72, 0.73, 0.79), highlight_tint=(1.13, 1.13, 1.16),
    )
    # (b) Subtle tailored knee creases (front & back of knee)
    paint_cel_fold(
        sub, u, v, (0.92, 0.53), (0.79, 0.50), (0.66, 0.47),
        shadow_width=0.034, highlight_width=0.026, ink_width=0.0024,
        shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.32, ink_strength=0.46,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.70, 0.72, 0.79), highlight_tint=(1.14, 1.14, 1.17),
    )
    paint_cel_fold(
        sub, u, v, (0.08, 0.51), (0.24, 0.48), (0.42, 0.50),
        shadow_width=0.038, highlight_width=0.028, ink_width=0.0026,
        shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.50,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.68, 0.70, 0.77), highlight_tint=(1.13, 1.13, 1.16),
    )
    # (c) Subtle straight-leg ankle break drape creases right above the turned-up cuff (v ~ 0.14..0.24)
    paint_cel_fold(
        sub, u, v, (0.14, 0.22), (0.50, 0.19), (0.88, 0.23),
        shadow_width=0.028, highlight_width=0.022, ink_width=0.0020,
        shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.22, ink_strength=0.32,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.75, 0.76, 0.82), highlight_tint=(1.11, 1.11, 1.13),
    )
    paint_cel_fold(
        sub, u, v, (0.20, 0.14), (0.56, 0.12), (0.90, 0.15),
        shadow_width=0.024, highlight_width=0.020, ink_width=0.0018,
        shadow_side=-1.0, shadow_strength=0.30, highlight_strength=0.20, ink_strength=0.36,
        ink_rgb=pal["pant_ink"], shadow_tint=(0.74, 0.75, 0.81), highlight_tint=(1.10, 1.10, 1.12),
    )

    # (d) Neat Parisian turned-up selvedge ankle cuff (v in [0.032, 0.088]) + dark inner shoe-tuck (v < 0.032)!
    in_turnup = smoothstep(0.030, 0.036, v) * (1.0 - smoothstep(0.084, 0.090, v))
    blend_rgb(sub, in_turnup, pal["pant_cuff"])
    # Subtle soft shading on the turned-up cuff (bright top fold ridge, darker bottom edge)
    blend_rgb(sub, in_turnup * smoothstep(0.062, 0.086, v) * 0.30, pal["pant_lit"])
    blend_rgb(sub, in_turnup * (1.0 - smoothstep(0.034, 0.056, v)) * 0.45, pal["pant_shd"])
    # Crisp selvedge cuff stitch & fold ink lines
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.087))) * 0.85, pal["pant_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.034))) * 0.88, pal["pant_ink"])
    # Inner dark-navy sock/hem bridge tucked -1.4 cm inside the sneaker collar (v < 0.032)
    in_ankle_tuck = 1.0 - smoothstep(0.028, 0.034, v)
    blend_rgb(sub, in_ankle_tuck, pal["shoe_collar"])

    # Tactile diagonal denim/twill weave across legs
    apply_soft_fabric_weave(sub, u, v, strength=0.026, weave_freq_u=100.0, weave_freq_v=145.0, fleece_mottle=0.018, seed=61)

    # =========================================================================
    # ZONE F: French Minimalist Off-White Court Sneakers with Maritime Navy Side Stripes
    # u=0.50 TOE FRONT, u=0.25/0.75 SIDES, u=0/1 HEEL BACK; v=0 sole -> v=1 ankle collar
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = pal["shoe_upper"]
    sub[..., 3] = 1.0

    # Soft rounded leather upper shading (subtle shadow along lower quarter)
    blend_rgb(sub, smoothstep(0.28, 0.48, v) * (1.0 - smoothstep(0.50, 0.72, v)) * 0.25, pal["shoe_upper_shd"])
    # Crisp flat white vulcanized cupsole (v < 0.29) + dark maritime rubber outsole tread (v < 0.09)
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), pal["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.095, v), pal["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.009, 0.022, np.abs(v - 0.295))) * 0.85, pal["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.175))) * 0.28, pal["navy_ink"])

    # Soft stone-beige suede toe bumper mudguard (around u=0.50, v in [0.30, 0.54])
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
    blend_rgb(sub, mud_edge * 0.45, pal["navy_ink"])

    # Signature Maritime Navy Heel Tab + Twin Slanted Navy Side Stripes (honoring street-breton.png!)
    heel_tab = (1.0 - smoothstep(0.11, 0.14, np.minimum(u, 1.0 - u))) * smoothstep(0.54, 0.58, v) * (1.0 - smoothstep(0.84, 0.88, v))
    blend_rgb(sub, heel_tab, pal["shoe_navy"])
    # Twin slanted Breton navy court-sneaker side stripes on both medial & lateral flanks
    for side_sgn in (-1.0, 1.0):
        for du_off in (0.0, 0.055):
            u_bot = 0.50 + side_sgn * (0.225 + du_off)
            u_top = 0.50 + side_sgn * (0.185 + du_off)
            d_st = _sd_segment(u, v, u_bot, 0.32, u_top, 0.62)
            st_m = (1.0 - smoothstep(0.013, 0.020, d_st)) * smoothstep(0.295, 0.315, v)
            blend_rgb(sub, st_m, pal["shoe_navy"])

    # Crisp clean off-white tongue + neat grey-navy court laces
    tongue = (1.0 - smoothstep(0.095, 0.118, np.abs(u - 0.50))) * smoothstep(0.53, 0.57, v)
    blend_rgb(sub, tongue, pal["shoe_sole"])
    for lv in (0.60, 0.68, 0.76, 0.84):
        dl = _sd_segment(u, v, 0.415, lv, 0.585, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.020, dl)) * tongue, pal["shoe_lace"])
    # Dark navy padded ankle collar lining at top rim (v >= 0.86)
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, pal["shoe_collar"])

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
    """Build a crisp beveled rectangular strap/loop/buckle frame along a 3D spine."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    # 8-point chamfered rectangular cross-section (inward back -> outer beveled front)
    # Profile coords: (s_width in [-1, 1], s_thick in [0, 1])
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
            tang = Vector((1.0, 0.0, 0.0))
        else:
            tang.normalize()
        n_out = normals_out[i].normalized() if normals_out[i].length_squared > 1e-10 else Vector((0.0, -1.0, 0.0))
        # Gram-Schmidt orthogonalize n_out against tang
        n_out = (n_out - tang * n_out.dot(tang))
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


def build_button_dome(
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
    """Build a crisp miniature French pull-marin shoulder button dome snapped flush onto cloth."""
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u_ax = n_ax.cross(ref).normalized()
    v_ax = n_ax.cross(u_ax).normalized()

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nu = 12
    # 3 concentric rings + center apex -> beveled disc button mapped onto upper half of ZONE_METAL (v in [0.54, 0.98])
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
# Main Garment Assembly for Breton Stripes (Female & Male)
# -----------------------------------------------------------------------------

def build_street_breton_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "street-breton"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_street_breton_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "street-breton"),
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
        t_hd = 0.08 * _sstep(neck_z, neck_z + 0.045 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (MannequinBody with explicit covered-bone culling, keeping Head + all 10 articulated fingers
    #    + 2.8 cm of distal forearm tucked cleanly inside the knit wrist cuffs!)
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (capped 0.88 Head) + Subtle Inner Collar Trim
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    # Neat Parisian waist hem kissing the top of the high-waisted tailored waistband & leather belt
    z_hem = hips_z + (0.004 if not is_male else -0.002) * s
    z_rib_top = z_hem + 0.048 * s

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

    # Assert ribcage < LeftArm.x for clean arm-torso separation in Idle & Medium walk!
    _, _, rib_rx_raw = body.torso_bounds(chest_z + 0.04 * s)
    assert rib_rx_raw < abs(p_sh_l.x), f"{out_stem}: ribcage rx ({rib_rx_raw:.4f}) >= LeftArm.x ({abs(p_sh_l.x):.4f})"

    def torso_knit_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.16) -> tuple[float, float, float]:
        """Return soft-knit Breton sweater `(y_front, y_back, rx)` preserving ~84% of the S-curve!"""
        ease_x = (0.008 if not is_male else 0.009) * s + extra_pad
        ease_f = (0.009 if not is_male else 0.010) * s + extra_pad
        ease_b = (0.010 if not is_male else 0.011) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Smooth Chest -> Head blend capped strictly at 0.88 Head (preserves neck across boy/girl refits!)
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

    # Subtle Crisp White Cotton Inner Crew/Collar Trim strictly INSIDE the boatneck collar footprint!
    # 48-seg rolled white cotton rim standing +4 mm outside NeckSkin then turning 90-deg inward,
    # staying strictly inside rx <= 0.066*s, yb <= 0.060*s (5+ cm clear of armholes/shoulder blades).
    z_bn_front = sh_z + (0.004 if not is_male else 0.006) * s
    z_bn_side = sh_z + 0.026 * s
    z_bn_back = sh_z + (0.012 if not is_male else 0.014) * s
    z_tee_top = neck_z - (0.003 if not is_male else 0.000) * s
    n_tee_u = 48
    y_chest_bn = abs(body.torso_bounds(z_bn_front)[0])
    tee_v_specs = [
        (0.00, z_bn_front - 0.022 * s, 0.056 * s, y_chest_bn - 0.004 * s, 0.056 * s, 0),
        (0.30, z_bn_front - 0.006 * s, 0.064 * s, y_chest_bn + 0.001 * s, 0.060 * s, 0),
        (0.58, z_bn_front + 0.010 * s, 0.066 * s, nk_r * 1.44,            0.060 * s, 0),
        (0.80, neck_z - 0.016 * s,     0.062 * s, nk_r * 1.28,            0.056 * s, 0),
        (0.92, z_tee_top - 0.004 * s,  nk_r * 1.14, nk_r * 1.11,          nk_r * 1.05, 1),
        (0.97, z_tee_top,              nk_r * 1.12, nk_r * 1.09,          nk_r * 1.03, 2),
        (1.00, z_tee_top - 0.004 * s,  nk_r * 0.90, nk_r * 0.88,          nk_r * 0.84, 3),
    ]
    tee_rings = []
    for f, z, rx_cap, yf_cap, yb_cap, rim_mode in tee_v_specs:
        ring_t = []
        for iu in range(n_tee_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_tee_u)
            cf = math.cos(az)
            if rim_mode in (1, 2, 3):
                rx, yf, yb = rx_cap, -yf_cap, yb_cap
            else:
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.003 * s, ease_front=0.005 * s, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.060 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = (0.012 if not is_male else 0.009) * s * (max(0.0, cf) ** 1.6) * (f ** 1.3)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    build_loft_mesh(
        f"{out_stem}_InnerCollar", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED BRETON STRIPED SWEATER + SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    # Compute hip outer reference so sweater ribbed hem sits cleanly outside the tailored trouser waistband
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.010 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x

    # Collar geometry parameters (computed upfront so BretonTopWhole neckline stays strictly OUTSIDE!)
    rx_col_inner = (0.072 if not is_male else 0.078) * s
    rx_col_outer = (0.094 if not is_male else 0.102) * s
    y_col_front_in = abs(body.torso_bounds(z_bn_front)[0]) - 0.004 * s
    y_col_back_in = abs(body.torso_bounds(z_bn_back)[1]) - 0.006 * s

    # Measure shoulder collar width at ACTUAL shoulder height (`sh_z + 0.016*s`), NEVER at t=1.0 neck base!
    rx_sh_top = max(rx_col_outer + 0.004 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    # Vertical rings 10..14 (4 steps) x 8 cols -> exact 24-vert armhole perimeter!
    # Keep rings 0..12 (v_uv <= 0.850) 100% level horizontal so ALL 4 Breton stripes stay razor-straight!
    v_levels = [
        (0.000, z_hem + 0.004 * s,      -0.007 * s, 0.0, 0.0, 0.10),  # 0 hidden single-color inner hem return
        (0.014, z_hem,                  0.003 * s,  0.0, 0.0, 0.10),  # 1 navy ribbed hem bottom
        (0.070, z_hem + 0.023 * s,      0.003 * s,  0.0, 0.0, 0.10),  # 2 navy ribbed hem mid
        (0.128, z_rib_top - 0.002 * s,  0.003 * s,  0.0, 0.0, 0.12),  # 3 navy ribbed hem top
        (0.142, z_rib_top + 0.003 * s,  0.007 * s,  0.4, 0.3, 0.18),  # 4 subtle blouson knit ease
        (0.185, z_rib_top + 0.020 * s,  0.010 * s,  0.7, 0.6, 0.20),  # 5 peak soft knit gather
        (0.250, z_rib_top + 0.048 * s,  0.007 * s,  0.5, 0.5, 0.18),  # 6
        (0.340, z_rib_top + 0.084 * s,  0.004 * s,  0.3, 0.4, 0.16),  # 7 waist S-curve
        (0.450, z_rib_top + 0.128 * s,  0.003 * s,  0.1, 0.3, 0.14),  # 8
        (0.555, z_rib_top + 0.172 * s,  0.002 * s,  0.0, 0.2, 0.14),  # 9
        (0.640, sh_z - 0.088 * s,       0.002 * s,  0.0, 0.1, 0.12),  # 10 <- armhole bottom (armpit)
        (0.735, sh_z - 0.044 * s,       0.001 * s,  0.0, 0.0, 0.10),  # 11
        (0.830, sh_z - 0.004 * s,       0.001 * s,  0.0, 0.0, 0.08),  # 12 <- top of upper navy stripe (level!)
        (0.900, sh_z + 0.016 * s,       -0.001 * s, 0.0, 0.0, 0.04),  # 13 ivory shoulder yoke
        (0.955, sh_z + 0.034 * s,       -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (strictly outside collar!)
        (0.985, sh_z + 0.018 * s,       -0.001 * s, 0.0, 0.0, 0.00),  # 15 open neckline strictly outside collar inner wall
        (1.000, sh_z + 0.004 * s,       -0.002 * s, 0.0, 0.0, 0.00),  # 16 hidden neckline return inside collar skirt
    ]

    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_knit_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        # Keep ribcage strictly inside LeftArm.x so dropped arms never clip torso!
        if 0.35 <= v_uv <= 0.78:
            rx = min(rx, abs(p_sh_l.x) - (0.0045 if not is_male else 0.0065) * s)
        # Keep sweater waist hem cleanly proud over the tucked trouser top
        if 0.010 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.145, 0.24, v_uv)
            rx = max(rx, body.torso_bounds(z_ring)[2] + (0.011 if v_uv < 0.135 else 0.014) * s * hem_w)
        if v_uv >= 0.94:
            # Keep open neckline STRICTLY OUTSIDE BoatneckCollar's inner wall at every azimuth!
            rx = max(rx, rx_sh_top)
            yf = min(yf, -(y_col_front_in + 0.012 * s))
            yb = max(yb, y_col_back_in + 0.014 * s)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0030 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            # Boatneck cutout strictly inside the plain ivory yoke (v_uv > 0.865) so all 4 stripes stay level!
            if v_uv > 0.865:
                front_b = max(0.0, math.cos(az)) ** 1.75
                back_b = max(0.0, -math.cos(az)) ** 1.75
                drop_f = max(0.030 * s, z_ring - (z_bn_front - 0.014 * s))
                drop_b = max(0.024 * s, z_ring - (z_bn_back - 0.012 * s))
                t_top = _sstep(0.865, 0.985, v_uv)
                z_cur -= (drop_f * front_b + drop_b * back_b) * t_top
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Build 24-seg concentric knit sleeves with 3-ring rounded anime deltoid dome + snug navy ribbed cuffs!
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
        # Concentric soft-knit Breton sweater sleeve with arc-length-uniform v_uv above the cuff
        # (prevents upper-arm stripe stretching so EVERY stripe stays ~1750 px/m crisp!):
        slv_profile_raw = [
            (p_el.lerp(p_wr, 0.995), 0.021 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.027 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.029 * s * k_m, 0.075, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.820), 0.031 * s * k_m, 0.135, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.041 * s * k_m, None,  0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.720), 0.048 * s * k_m, None,  0.7, 0.5, None),
            (p_el.lerp(p_wr, 0.625), 0.049 * s * k_m, None,  0.6, 0.5, None),
            (p_el.lerp(p_wr, 0.500), 0.047 * s * k_m, None,  0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.340), 0.045 * s * k_m, None,  0.25, 0.25, None),
            (p_el.lerp(p_wr, 0.160), 0.043 * s * k_m, None,  0.15, 0.20, None),
            (p_el,                   0.043 * s * k_m, None,  0.15, 0.18, None),
            (p_sh.lerp(p_el, 0.720), 0.043 * s * k_m, None,  0.10, 0.12, None),
            (p_sh.lerp(p_el, 0.480), 0.044 * s * k_m, None,  0.00, 0.08, None),
            # 3-ring rounded anime deltoid dome curving monotonically down & out from collar to arm
            (p_sh.lerp(p_el, 0.280), 0.046 * s * k_m, None,  0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.047 * s * k_m, None, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.048 * s * k_m, 0.955, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]
        # Fill None v_uv entries by exact cumulative 3D Euclidean arc length between cuff top (idx 3) and shoulder top (idx -1)
        cuff_idx = 3
        v_cuff_top = slv_profile_raw[cuff_idx][2]
        v_sh_top = slv_profile_raw[-1][2]
        arc_d = [0.0]
        for j in range(cuff_idx + 1, len(slv_profile_raw)):
            arc_d.append(arc_d[-1] + (slv_profile_raw[j][0] - slv_profile_raw[j - 1][0]).length)
        total_arc = max(1e-6, arc_d[-1])
        slv_profile = []
        for idx_r, item in enumerate(slv_profile_raw):
            v_val = item[2]
            if v_val is None:
                v_val = v_cuff_top + (v_sh_top - v_cuff_top) * (arc_d[idx_r - cuff_idx] / total_arc)
            slv_profile.append((item[0], item[1], v_val, item[3], item[4], item[5]))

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
        f"{out_stem}_BretonTopWhole",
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

    # Set OutlineTaper = 1.0 on BOTH hidden neckline return (v_uv >= 0.96) AND inner waist hem return (v_uv <= 0.015)!
    uv0_tw = top_obj.data.uv_layers.get("UVMap")
    uv1_tw = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_top_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        v_bot_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.015)
        for poly in top_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4:
                if max(vs_p) >= v_top_cut or min(vs_p) <= v_bot_cut:
                    for li in poly.loop_indices:
                        uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS CLOSED DOUBLE-WALLED ROLLED IVORY BOATNECK COLLAR
    #    Outer rolled knit rib wall (v=[0..0.80]) -> clean single-color inner return (v=[0.82..1.00],
    #    OutlineTaper=1.0, >=12 mm wall thickness, ZERO top intrusion inside collar opening!)
    # -------------------------------------------------------------------------
    y_bn_f_out = y_col_front_in + 0.016 * s
    y_bn_b_out = y_col_back_in + 0.018 * s
    collar_specs = [
        # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back)
        (0.00, z_bn_front - 0.022 * s, z_bn_side - 0.002 * s, z_bn_back - 0.018 * s, rx_col_outer + 0.006 * s, y_bn_f_out + 0.004 * s, y_bn_b_out + 0.005 * s),
        (0.16, z_bn_front - 0.016 * s, z_bn_side + 0.003 * s, z_bn_back - 0.012 * s, rx_col_outer + 0.007 * s, y_bn_f_out + 0.006 * s, y_bn_b_out + 0.006 * s),
        (0.42, z_bn_front - 0.006 * s, z_bn_side + 0.010 * s, z_bn_back - 0.004 * s, rx_col_outer + 0.002 * s, y_bn_f_out + 0.003 * s, y_bn_b_out + 0.003 * s),
        (0.68, z_bn_front + 0.002 * s, z_bn_side + 0.016 * s, z_bn_back + 0.005 * s, rx_col_outer - 0.006 * s, y_bn_f_out - 0.002 * s, y_bn_b_out - 0.003 * s),
        # Rolled crest turning cleanly inward with generous >=12 mm wall thickness
        (0.80, z_bn_front + 0.004 * s, z_bn_side + 0.017 * s, z_bn_back + 0.007 * s, rx_col_inner + 0.006 * s, y_col_front_in + 0.004 * s, y_col_back_in + 0.004 * s),
        (0.88, z_bn_front - 0.001 * s, z_bn_side + 0.010 * s, z_bn_back + 0.002 * s, rx_col_inner,             y_col_front_in - 0.002 * s, y_col_back_in - 0.002 * s),
        # Clean single-color inner collar wall descending neatly onto InnerCollar
        (0.95, z_bn_front - 0.010 * s, z_bn_side + 0.000 * s, z_bn_back - 0.007 * s, rx_col_inner - 0.006 * s, y_col_front_in - 0.006 * s, y_col_back_in - 0.006 * s),
        (1.00, z_bn_front - 0.019 * s, z_bn_side - 0.010 * s, z_bn_back - 0.016 * s, rx_col_inner - 0.010 * s, y_col_front_in - 0.010 * s, y_col_back_in - 0.010 * s),
    ]
    collar_rings = []
    collar_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in collar_specs:
        ring = []
        for iu in range(36):
            az = -math.pi + (2.0 * math.pi * iu) / 36.0
            cf = math.cos(az)
            if cf >= 0.0:
                wf = cf ** 1.35
                z_cur = z_f * wf + z_s * (1.0 - wf)
                ry_cur = ry_f
            else:
                wb = (-cf) ** 1.35
                z_cur = z_b * wb + z_s * (1.0 - wb)
                ry_cur = ry_b
            ring.append(Vector((math.sin(az) * rx_c, -cf * ry_cur, z_cur)))
        collar_rings.append(ring)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_BoatneckCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    # Disable inverted-hull extrusion strictly on the inner collar return faces (`v_uv >= 0.82`)
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_z_min, v_z_max = ZONE_COLLAR[1]
        v_cut = v_z_min + (v_z_max - v_z_min) * (0.008 + 0.984 * 0.815)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # Programmatic 0-intrusion audit: verify NO BretonTopWhole vertex enters BoatneckCollar's inner opening!
    intrusion_count = 0
    for v in top_obj.data.vertices:
        if v.co.z > z_bn_front - 0.008 * s:
            ell_x = v.co.x / max(1e-5, rx_col_inner - 0.002 * s)
            ry_lim = (y_col_front_in - 0.002 * s) if v.co.y <= 0.0 else (y_col_back_in - 0.002 * s)
            ell_y = v.co.y / max(1e-5, ry_lim)
            if (ell_x * ell_x + ell_y * ell_y) < 1.0:
                intrusion_count += 1
    assert intrusion_count == 0, f"{out_stem}: {intrusion_count} BretonTopWhole vertices intrude inside BoatneckCollar!"

    # 3 Sculpted French Pull-Marin Left-Shoulder Placket Buttons snapped onto the front-left ivory yoke!
    bpy.context.view_layer.update()
    for b_idx, bx_frac in enumerate((0.26, 0.54, 0.82)):
        bx = rx_col_outer + 0.002 * s + bx_frac * (abs(p_sh_l.x) - rx_col_outer - 0.002 * s)
        probe = Vector((bx, -0.056 * s, sh_z + 0.030 * s - bx_frac * 0.014 * s))
        ok, loc, nrm, _fi = top_obj.closest_point_on_mesh(probe)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -0.7, 0.7)).normalized()
            if n_out.y > 0.2:
                n_out = -n_out
            btn_obj = build_button_dome(
                f"{out_stem}_ShoulderBtn_{b_idx}",
                center=loc + n_out * (0.0005 * s),
                normal=n_out,
                radius=(0.0064 if not is_male else 0.0068) * s,
                height=0.0038 * s,
                zone=ZONE_METAL,
                outfit_col=outfit_col,
                mat=mat,
                bone_names=bone_names,
                weight_fn=w_chest_only,
                taper_val=0.52,
            )
            btn_obj.vertex_groups.clear()
            for bn in bone_names:
                btn_obj.vertex_groups.new(name=bn)
            mod = btn_obj.modifiers.new(name="CopyTopWeights", type="DATA_TRANSFER")
            mod.object = top_obj
            mod.use_vert_data = True
            mod.data_types_verts = {"VGROUP_WEIGHTS"}
            mod.vert_mapping = "POLYINTERP_NEAREST"
            bpy.context.view_layer.objects.active = btn_obj
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS WELDED TAILORED FRENCH TROUSERS MANIFOLD (Waist -> Pelvis -> Crotch -> Legs!)
    #    n_pw = 24 (M = 12) + K = 11 crotch saddle -> exact 24-vert leg loops (`Δu_pelvis == Δu_leg == 1/24`),
    #    trim front thigh ease, dense upper-hip rings, C1 Hips->Thigh blend, -1.4 cm ankle tuck at 100% Foot!
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.024 * s
    z_belt_mid = z_hem - 0.018 * s

    pelv_rings = []
    pelv_vs = [0.00, 0.22, 0.44, 0.64, 0.84, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_belt_mid - z_crotch) * 0.36,
        z_crotch + (z_belt_mid - z_crotch) * 0.72,
        z_belt_mid - 0.010 * s,
        z_hem - 0.002 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.009 * s if iv == len(pelv_zs) - 1 else (0.004 * s if iv == len(pelv_zs) - 2 else 0.0)
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.009 * s - top_tuck,
            ease_front=(0.0055 if not is_male else 0.0050) * s - top_tuck,
            ease_back=(0.013 if not is_male else 0.013) * s - top_tuck,
            waist_fill=0.02,
        )
        # Smooth tangential hip-to-thigh curve up to belt line (zero inward hip kink!)
        if iv <= 3:
            t_up = pelv_vs[iv] / 0.64
            rx_smooth = x_outer_top_leg - (0.007 * s) * (t_up ** 1.30)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.cos(6.0 * az) * (1.0 - iv * 0.16)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # K = 11 interior crotch-saddle bridge points connecting Front (iu=12) -> Back (iu=0)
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

        # Tailored French straight-leg denim/twill trousers:
        # - Inner ankle extension tucks -1.4 cm inside the sneaker collar at 100% Foot (zero gap!)
        # - Crisp turned-up selvedge cuff (`p_ft.z + 0.022*s` to `p_ft.z + 0.068*s`)
        # - Straight-leg relaxed calf drape with subtle ankle break
        # - Trim front thigh ease (`ef = 0.005–0.008*s`) + dense ~1.8 cm upper-hip rings!
        k_st = 1.05 if is_male else 1.00
        trouser_levels = [
            # (z, ease_x, ease_front, ease_back, v_uv, drape_wave, z_wave)
            (p_ft.z - 0.014 * s,        0.003 * s, 0.003 * s, 0.003 * s, 0.000, 0.0, 0.0),  # tucked -1.4 cm inside shoe!
            (p_ft.z + 0.012 * s,        0.008 * s, 0.007 * s, 0.008 * s, 0.024, 0.0, 0.0),  # dark ankle bridge inside cuff
            (p_ft.z + 0.024 * s,        0.020 * s * k_st, 0.016 * s * k_st, 0.020 * s * k_st, 0.036, 0.15, 0.0),  # cuff bottom lip
            (p_ft.z + 0.066 * s,        0.021 * s * k_st, 0.017 * s * k_st, 0.021 * s * k_st, 0.084, 0.15, 0.0),  # cuff top edge
            (p_ft.z + 0.078 * s,        0.020 * s * k_st, 0.015 * s * k_st, 0.022 * s * k_st, 0.098, 0.45, 0.35), # subtle ankle break
            (p_ft.z + 0.135 * s,        0.023 * s * k_st, 0.014 * s * k_st, 0.024 * s * k_st, 0.165, 0.40, 0.25), # lower shin straight drape
            (p_ft.z + 0.215 * s,        0.020 * s * k_st, 0.012 * s * k_st, 0.020 * s * k_st, 0.255, 0.30, 0.15), # mid calf
            (p_kn.lerp(p_ft, 0.42).z,   0.018 * s * k_st, 0.010 * s * k_st, 0.019 * s * k_st, 0.345, 0.25, 0.10), # upper calf
            (p_kn.z - 0.032 * s,        0.017 * s * k_st, 0.009 * s * k_st, 0.019 * s * k_st, 0.435, 0.30, 0.15), # below knee
            (p_kn.z + 0.004 * s,        0.018 * s * k_st, 0.009 * s * k_st, 0.020 * s * k_st, 0.485, 0.32, 0.12), # knee
            (p_kn.z + 0.048 * s,        0.016 * s * k_st, 0.008 * s * k_st, 0.019 * s * k_st, 0.545, 0.25, 0.05), # above knee
            (p_th.lerp(p_kn, 0.56).z,   0.013 * s * k_st, 0.007 * s * k_st, 0.018 * s * k_st, 0.665, 0.18, 0.00), # mid thigh
            (p_th.lerp(p_kn, 0.35).z,   0.011 * s * k_st, 0.006 * s * k_st, 0.016 * s * k_st, 0.800, 0.10, 0.00), # upper thigh
            (z_crotch - 0.056 * s,      0.010 * s,        0.0055 * s,       0.015 * s,        0.885, 0.04, 0.00), # dense hip ring 1
            (z_crotch - 0.036 * s,      0.010 * s,        0.0052 * s,       0.014 * s,        0.930, 0.02, 0.00), # dense hip ring 2
            (z_crotch - 0.018 * s,      0.010 * s,        0.0050 * s,       0.014 * s,        0.968, 0.00, 0.00), # dense hip ring 3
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
                w_r = 0.0024 * s * d_wave * (
                    0.62 * math.cos(5.0 * a + v_uv * 8.0 + (0.4 if sgn > 0 else -0.4))
                    + 0.38 * math.sin(8.0 * a - v_uv * 5.0)
                )
                dz = 0.0028 * s * z_wave * math.sin(4.0 * a + 0.6)
                dx = sgn * math.cos(a) * (rx_d + w_r)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Single C1-continuous Hips -> Thigh ramp (`z_hem + 0.014*s -> z_crotch - 0.125*s`)
        # with shared `lat_eff` across `z_crotch` and exact midline (`x=0`) anchored to Hips!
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
        # Ankle tuck below pft.z + 0.002*s reaches 100% Foot cleanly!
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
    # 6. Sculpted 3D Leather Waist Belt + Metallic Rectangular Buckle + Keeper + 5 Belt Loops
    #    Every spine point snapped onto BottomsWhole via closest_point_on_mesh & weighted via
    #    DATA_TRANSFER (POLYINTERP_NEAREST) -> 100% surface-locked across all 36 animations!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_to_bottoms(pts: list[Vector], offset: float) -> tuple[list[Vector], list[Vector]]:
        snapped: list[Vector] = []
        nrms: list[Vector] = []
        for p in pts:
            ok, loc, nrm, _fi = bottoms_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
                # Ensure outward radial direction
                rad_v = Vector((loc.x, loc.y, 0.0))
                if rad_v.length_squared > 1e-8 and n_out.dot(rad_v) < 0.0:
                    n_out = -n_out
                snapped.append(loc + n_out * offset)
                nrms.append(n_out)
            else:
                rad_v = Vector((p.x, p.y, 0.0))
                n_out = rad_v.normalized() if rad_v.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                snapped.append(p)
                nrms.append(n_out)
        return snapped, nrms

    def transfer_weights_from_bottoms(obj: bpy.types.Object) -> None:
        obj.vertex_groups.clear()
        for bn in bone_names:
            obj.vertex_groups.new(name=bn)
        mod = obj.modifiers.new(name="CopyBottomsWeights", type="DATA_TRANSFER")
        mod.object = bottoms_obj
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    yf_b, yb_b, rx_b = body.torso_draped(z_belt_mid, ease_x=0.016 * s, ease_front=0.014 * s, ease_back=0.018 * s, waist_fill=0.02)
    n_belt = 36
    belt_probe = [
        Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * i / float(n_belt), yf_b, yb_b, rx_b), z_belt_mid))
        for i in range(n_belt)
    ]
    belt_pts, belt_nrms = snap_to_bottoms(belt_probe, offset=0.0022 * s)
    belt_half_w = (0.0110 if not is_male else 0.0125) * s
    belt_thick = 0.0032 * s
    o_belt = build_box_ribbon(
        f"{out_stem}_BeltStrap", belt_pts, belt_nrms,
        half_width=belt_half_w, thickness=belt_thick,
        zone=ZONE_BELT, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_hips_only,
        closed_spine=True, taper_val=0.22,
    )
    transfer_weights_from_bottoms(o_belt)

    # 3D Rectangular Metallic Belt Buckle Frame centered at front (x=0, y_front, z_belt_mid)
    b_hw = (0.0165 if not is_male else 0.0185) * s
    b_hh = belt_half_w + 0.0024 * s
    b_probe_center = Vector((0.0, yf_b - 0.010 * s, z_belt_mid))
    ok_bc, loc_bc, nrm_bc, _ = bottoms_obj.closest_point_on_mesh(b_probe_center)
    n_front = Vector((0.0, -1.0, 0.0))
    if ok_bc and nrm_bc.length_squared > 1e-8:
        n_front = nrm_bc.normalized()
        if n_front.y > 0.0:
            n_front = -n_front
    bc_base = (loc_bc if ok_bc else Vector((0.0, yf_b, z_belt_mid))) + n_front * (belt_thick + 0.0024 * s)
    # Closed rectangular frame loop around front center
    frame_pts_raw = [
        bc_base + Vector((-b_hw, 0.0, -b_hh)),
        bc_base + Vector((b_hw, 0.0, -b_hh)),
        bc_base + Vector((b_hw, 0.0, b_hh)),
        bc_base + Vector((-b_hw, 0.0, b_hh)),
    ]
    frame_pts, frame_nrms = snap_to_bottoms(frame_pts_raw, offset=belt_thick + 0.0026 * s)
    o_buckle = build_box_ribbon(
        f"{out_stem}_BeltBuckle", frame_pts, frame_nrms,
        half_width=0.0030 * s, thickness=0.0032 * s,
        zone=ZONE_METAL, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_hips_only,
        closed_spine=True, taper_val=0.28, v_sub=(0.02, 0.46),
    )
    transfer_weights_from_bottoms(o_buckle)

    # Center horizontal buckle prong pin
    pin_pts, pin_nrms = snap_to_bottoms([
        bc_base + Vector((-b_hw * 0.90, 0.0, 0.0)),
        bc_base + Vector((b_hw * 0.25, 0.0, 0.0)),
    ], offset=belt_thick + 0.0034 * s)
    o_pin = build_box_ribbon(
        f"{out_stem}_BeltPin", pin_pts, pin_nrms,
        half_width=0.0016 * s, thickness=0.0020 * s,
        zone=ZONE_METAL, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_hips_only,
        closed_spine=False, taper_val=0.45, v_sub=(0.02, 0.46),
    )
    transfer_weights_from_bottoms(o_pin)

    # Leather belt keeper loop just to char-left of buckle (+X)
    k_az = math.radians(15.0)
    kx, ky = body.eval_torso_xy(k_az, yf_b, yb_b, rx_b)
    kp_pts, kp_nrms = snap_to_bottoms([
        Vector((kx, ky, z_belt_mid - belt_half_w - 0.0022 * s)),
        Vector((kx, ky, z_belt_mid)),
        Vector((kx, ky, z_belt_mid + belt_half_w + 0.0022 * s)),
    ], offset=belt_thick + 0.0024 * s)
    o_keeper = build_box_ribbon(
        f"{out_stem}_BeltKeeper", kp_pts, kp_nrms,
        half_width=0.0040 * s, thickness=0.0024 * s,
        zone=ZONE_BELT, outfit_col=outfit_col, mat=mat,
        bone_names=bone_names, weight_fn=w_hips_only,
        closed_spine=False, taper_val=0.35,
    )
    transfer_weights_from_bottoms(o_keeper)

    # 5 Tailored Trouser Belt Loops (front-L, front-R, back-L, back-R, back-center)
    for l_idx, deg in enumerate((-38.0, 38.0, -135.0, 135.0, 180.0)):
        laz = math.radians(deg)
        lx, ly = body.eval_torso_xy(laz, yf_b, yb_b, rx_b)
        lp_pts, lp_nrms = snap_to_bottoms([
            Vector((lx, ly, z_belt_mid - belt_half_w - 0.0042 * s)),
            Vector((lx, ly, z_belt_mid)),
            Vector((lx, ly, z_belt_mid + belt_half_w + 0.0042 * s)),
        ], offset=belt_thick + 0.0022 * s)
        o_loop = build_box_ribbon(
            f"{out_stem}_BeltLoop_{l_idx}", lp_pts, lp_nrms,
            half_width=0.0042 * s, thickness=0.0022 * s,
            zone=ZONE_PELVIS, outfit_col=outfit_col, mat=mat,
            bone_names=bone_names, weight_fn=w_hips_only,
            closed_spine=False, taper_val=0.35, v_sub=(0.35, 0.65),
        )
        transfer_weights_from_bottoms(o_loop)

    # -------------------------------------------------------------------------
    # 7. French Minimalist Off-White Court Sneakers with Maritime Navy Side Stripes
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
    # Symmetry checks on welded Top + Bottoms + Shoes + BaseSkin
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
        # Exclude asymmetric decorative shoulder buttons/keeper from strict L==R count
        core_objs = [o for o in mesh_objs if not any(k in o.name for k in ("ShoulderBtn", "BeltKeeper", "BeltPin", "BeltBuckle"))]
        lc = count_bone_verts(core_objs, lb)
        rc = count_bone_verts(core_objs, rb)
        sym_report[lb.replace("Left", "")] = [lc, rc]
        assert lc > 0 and lc == rc, f"{out_stem}: asymmetric core weights {lb}={lc} vs {rb}={rc}"

    # Verify all 10 articulated fingers are preserved on BaseSkin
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
        "collarIntrusions": intrusion_count,
        "fingerBonesPreserved": f"{finger_nonzero}/{len(finger_bones)}",
        "symmetry": sym_report,
    }


def main() -> None:
    results = [
        build_street_breton_body("woman", "street-breton"),
        build_street_breton_body("man", "street-breton-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "street-breton", "built": results}))


if __name__ == "__main__":
    main()
