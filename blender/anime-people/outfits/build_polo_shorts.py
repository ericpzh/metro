"""Dedicated Phase 2 High-Craft Authoring Script: Polo & Chino Shorts (slot: `polo-shorts`).

Translates the signature forest-green pique polo + butter-cream collar/placket/tipped cuffs +
warm khaki tailored chino shorts + green-striped cream crew socks + cream/khaki sneakers into
HoYoverse Phase 2 quality across all 4 bodies (unisex):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/polo-shorts.blend` + `polo-shorts_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/polo-shorts-man.blend` + `polo-shorts-man_atlas.png`

Craft & Phase 2 Architecture:
  1. Anatomical S-Curve (`AnimeBodyProfile`) with strict `ribcage_rx < LeftArm.x` separation.
  2. Single continuous welded manifold short-sleeve knit polo (`PoloWhole`) via
     `build_welded_top_with_sleeves` (24-vert armholes welded 1-to-1 to concentric 24-seg short
     sleeves + 3-ring rounded anime deltoid shoulder dome + turned-in inner cuff lip).
  3. Continuous closed double-walled 3D folded knit polo collar (`PoloCollar`) in butter-cream
     with crisp pointed collar tips, subtle forest-green edge tipping, single-color inner collar
     stand (`OutlineTaper = 1.0`), and 0 `PoloWhole` vertices intruding inside the collar opening.
  4. Surface-snapped cream 2-button front placket (`PoloPlacket`) + 2 sculpted 3D horn buttons
     (`PoloButton_1`, `PoloButton_2`) locked to `PoloWhole` via `closest_point_on_mesh` +
     `DATA_TRANSFER` (`POLYINTERP_NEAREST`) weights.
  5. Single continuous welded tailored chino shorts (`BottomsWhole`) via `build_welded_bottoms`
     (`n_pw = 24, M = 12, K = 11 -> 24-vert` legs), trim front thigh ease + C1 `Hips -> Thigh`
     blend across dense ~1.8 cm upper-hip rings, plus surface-snapped chestnut leather belt,
     brushed antique-brass buckle, and 5 tailored chino belt loops.
  6. Explicit covered-bone culling on `BaseSkin` preserving `Head`, `Wrists`, and all 10
     articulated fingers (`assert >= 10`); 36-seg `NeckSkin` capped at `0.88 Head`; anatomical
     `BareArm` & `BareLeg` meshes textured with exact wrist-matched skin sampled directly from
     `MannequinBody`'s `LeftWrist`/`RightWrist` UV pixels; crew socks tucked `-1.4 cm` inside
     low-top cream/khaki court sneakers at `100% Foot`.
  7. 2048x2048 sRGB pique-knit & chino-twill HoYoverse cel atlas painted via `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_polo_shorts.py
Then inspect & export all 4 bodies (`woman`, `man`, `boy`, `girl`) + 4-angle 1024x1024 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/polo-shorts.blend
  npm run blender:inspect -- blender/anime-people/outfits/polo-shorts-man.blend
  npm run blender:export-outfit -- --outfit polo-shorts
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


PAL = {
    # Signature Forest-Sage Pique Knit Polo (matched to ingame/outfits/polo-shorts.png)
    "polo_lit": hex_rgb("#5EA27C"),
    "polo_mid": hex_rgb("#428260"),
    "polo_shd": hex_rgb("#2C5D43"),
    "polo_deep": hex_rgb("#204733"),
    "polo_ink": hex_rgb("#163122"),
    # Butter-Cream Knit Collar, Placket & Sleeve Cuff Tipping
    "cream_lit": hex_rgb("#FAF5DF"),
    "cream_mid": hex_rgb("#EFE5C2"),
    "cream_shd": hex_rgb("#D0C398"),
    "cream_in": hex_rgb("#E7DDBB"),
    "cream_ink": hex_rgb("#695D3E"),
    # Horn / Tortoiseshell Polo Buttons & Embroidery Accent
    "btn_lit": hex_rgb("#B58E5A"),
    "btn_mid": hex_rgb("#8C673B"),
    "btn_shd": hex_rgb("#5A3E20"),
    "crest_gold": hex_rgb("#E5CE86"),
    # Tailored Warm Khaki / Sand Chino Shorts
    "chino_lit": hex_rgb("#DFC495"),
    "chino_mid": hex_rgb("#CBA873"),
    "chino_shd": hex_rgb("#A68452"),
    "chino_deep": hex_rgb("#8B6C3F"),
    "chino_ink": hex_rgb("#554123"),
    # Chestnut Leather Belt & Antique-Brass Buckle
    "belt_lit": hex_rgb("#885C3A"),
    "belt_mid": hex_rgb("#694429"),
    "belt_shd": hex_rgb("#482D1A"),
    "belt_ink": hex_rgb("#2C1A0E"),
    "brass_lit": hex_rgb("#F2DFA0"),
    "brass_mid": hex_rgb("#D4B465"),
    "brass_shd": hex_rgb("#947638"),
    # Cream Crew Socks with Signature Double Forest-Green Stripes
    "sock_white": hex_rgb("#F4F0E4"),
    "sock_shd": hex_rgb("#D6D0BE"),
    "sock_ink": hex_rgb("#686254"),
    # Preppy Low-Top Cream / Khaki / Slate Court Sneakers
    "shoe_cream": hex_rgb("#EFECE2"),
    "shoe_cream_hi": hex_rgb("#F9F7F0"),
    "shoe_sole": hex_rgb("#F5F3EC"),
    "shoe_tread": hex_rgb("#8E7A5B"),
    "shoe_suede": hex_rgb("#C3A26E"),
    "shoe_suede_shd": hex_rgb("#9B7C4D"),
    "shoe_slate": hex_rgb("#737A86"),
    "shoe_slate_dk": hex_rgb("#494F5A"),
    "shoe_collar": hex_rgb("#D9D3C3"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives tipped sleeves (430x942 px) & shorts (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.18, 0.64))
ZONE_BELT_LOOP = ((0.00, 0.10), (0.00, 0.18))
ZONE_SOCK = ((0.10, 0.22), (0.00, 0.18))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.18))
ZONE_COLLAR = ((0.42, 0.58), (0.54, 0.64))
ZONE_PLACKET = ((0.58, 0.66), (0.54, 0.64))
ZONE_BUTTON = ((0.66, 0.72), (0.54, 0.64))
ZONE_BELT = ((0.72, 0.82), (0.54, 0.64))
ZONE_BUCKLE = ((0.82, 0.88), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.88, 0.94), (0.54, 0.64))
ZONE_LIMB_SKIN = ((0.94, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_SHORTS = ((0.42, 1.00), (0.00, 0.41))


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


def _sd_circle(px: np.ndarray, py: np.ndarray, cx: float, cy: float, r: float, aspect_x: float = 1.0) -> np.ndarray:
    return np.sqrt(((px - cx) * aspect_x) ** 2 + (py - cy) ** 2) - r


def _apply_pique_knit_microtexture(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    freq_u: float = 210.0,
    freq_v: float = 175.0,
    strength: float = 0.022,
    seed: int = 19,
) -> None:
    """Apply breathable honeycomb cotton pique-knit texture + soft cel cotton grain.

    Uses `np.maximum(0.0, ...)` everywhere before fractional powers to guarantee zero NaN pixels.
    """
    p2 = math.pi * 2.0
    # Staggered honeycomb pique micro-dimples
    cell_a = np.maximum(0.0, np.sin(u * freq_u * p2)) * np.maximum(0.0, np.sin(v * freq_v * p2))
    cell_b = np.maximum(0.0, np.sin((u * freq_u + 0.5) * p2)) * np.maximum(0.0, np.sin((v * freq_v + 0.5) * p2))
    pique = (cell_a + cell_b) - 0.32
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + pique[..., None] * strength), 0.0, 1.0)
    apply_soft_fabric_weave(
        buf, u, v, strength=strength * 0.55, weave_freq_u=freq_u * 0.75,
        weave_freq_v=freq_v * 0.75, fleece_mottle=0.012, seed=seed,
    )


def _sample_wrist_skin_rgb(
    mannequin: bpy.types.Object,
    src_arr: np.ndarray,
) -> tuple[float, float, float]:
    """Sample exact wrist/hand skin median RGB directly from MannequinBody's LeftWrist/RightWrist UVs."""
    sh, sw = src_arr.shape[0], src_arr.shape[1]
    uv_layer = mannequin.data.uv_layers.get("UVMap")
    if uv_layer is not None:
        vg_names = {vg.index: vg.name for vg in mannequin.vertex_groups}
        wrist_vidxs: set[int] = set()
        for v in mannequin.data.vertices:
            for g in v.groups:
                if g.weight > 0.45 and vg_names.get(g.group) in ("LeftWrist", "RightWrist"):
                    wrist_vidxs.add(v.index)
                    break
        samples = []
        for poly in mannequin.data.polygons:
            for li in poly.loop_indices:
                vi = mannequin.data.loops[li].vertex_index
                if vi in wrist_vidxs:
                    uv = uv_layer.data[li].uv
                    px = int(np.clip(round(uv.x * (sw - 1)), 0, sw - 1))
                    py = int(np.clip(round(uv.y * (sh - 1)), 0, sh - 1))
                    rgba = src_arr[py, px]
                    if rgba[3] > 0.95 and rgba[0] > 0.65 and rgba[1] > 0.55:
                        samples.append(rgba[:3])
        if len(samples) >= 8:
            med = np.median(np.array(samples, dtype=np.float32), axis=0)
            return (float(med[0]), float(med[1]), float(med[2]))
    # Fallback to cheek patch if UVs unavailable
    cheek = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid = (cheek[..., 3] > 0.95) & (cheek[..., 0] > 0.75) & (cheek[..., 1] > 0.65)
    if np.any(valid):
        med = np.median(cheek[valid, :3], axis=0)
        return (float(med[0]), float(med[1]), float(med[2]))
    return (0.974, 0.875, 0.832)


def _measure_wrist_radius(mannequin: bpy.types.Object, arm: bpy.types.Object, side: str) -> tuple[float, float]:
    """Measure exact bare wrist lateral/forward radii from MannequinBody near Wrist bone head."""
    p_wr = arm.matrix_world @ arm.data.bones[f"{side}Wrist"].head_local
    p_el = arm.matrix_world @ arm.data.bones[f"{side}Forearm"].head_local
    df = (p_wr - p_el).normalized()
    sgn = 1.0 if p_wr.x >= 0.0 else -1.0
    out_pref = Vector((sgn, 0.0, 0.18)).normalized()
    out_ax = (out_pref - df * out_pref.dot(df)).normalized()
    fwd_ax = df.cross(out_ax).normalized()

    vg_names = {vg.index: vg.name for vg in mannequin.vertex_groups}
    lat_vals: list[float] = []
    fwd_vals: list[float] = []
    for v in mannequin.data.vertices:
        rel = v.co - p_wr
        proj_d = rel.dot(df)
        if -0.020 <= proj_d <= 0.012:
            is_wr = any(
                g.weight > 0.35 and vg_names.get(g.group) in (f"{side}Wrist", f"{side}Forearm")
                for g in v.groups
            )
            if is_wr:
                lat_vals.append(abs(rel.dot(out_ax)))
                fwd_vals.append(abs(rel.dot(fwd_ax)))
    if len(lat_vals) >= 6:
        r_lat = float(np.percentile(lat_vals, 85))
        r_fwd = float(np.percentile(fwd_vals, 85))
        return (max(0.014, min(0.025, r_lat)), max(0.013, min(0.024, r_fwd)))
    return (0.0185, 0.0175)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Pique-Knit Polo & Chino Shorts Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_polo_shorts_atlas(
    base_atlas_path: Path,
    mannequin: bpy.types.Object,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Polo & Chino Shorts soft-cloth cel atlas."""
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

    # Cheek skin for NeckSkin (seamless face-to-neck blend)
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_cheek = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_cheek):
        med_c = np.median(cheek_patch[valid_cheek, :3], axis=0)
        neck_skin_base = (float(med_c[0]), float(med_c[1]), float(med_c[2]))
    else:
        neck_skin_base = (0.976, 0.878, 0.835)
    neck_skin_shd = (neck_skin_base[0] * 0.90, neck_skin_base[1] * 0.83, neck_skin_base[2] * 0.80)

    # Exact wrist-matched skin swatch for BareArm & BareLeg (seamless wrist-to-hand join!)
    wrist_skin_base = _sample_wrist_skin_rgb(mannequin, src_arr)
    wrist_skin_shd = (wrist_skin_base[0] * 0.92, wrist_skin_base[1] * 0.86, wrist_skin_base[2] * 0.83)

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
    # ZONE 1: Forest-Green Pique Knit Polo Torso
    # u=0.50 Front Center, u=0.25 Right Side (-X), u=0.75 Left Side (+X), u=0/1 Back Center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["polo_mid"]
    sub[..., 3] = 1.0

    # Broad sunlit chest/shoulder/back soft knit modeling + side-seam depth
    chest_hi = smoothstep(0.30, 0.86, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.34, 0.84, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.56, PAL["polo_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.22, v) * 0.55, PAL["polo_shd"])

    # Soft cast shadow beneath the 3D folded cream polo collar & down around the placket box
    d_col_ao = _sd_polygon(u, v, [
        (0.37, 0.94), (0.63, 0.94), (0.60, 0.79), (0.50, 0.83), (0.40, 0.79),
    ])
    blend_rgb(sub, (1.0 - smoothstep(-0.008, 0.032, d_col_ao)) * 0.52, PAL["polo_shd"])
    back_col_ao = (1.0 - smoothstep(0.11, 0.21, np.minimum(u, 1.0 - u))) * smoothstep(0.75, 0.92, v)
    blend_rgb(sub, back_col_ao * 0.55, PAL["polo_shd"])

    # Placket shadow halo down front center upper chest (frames the raised 3D cream placket cleanly)
    d_plk_ao = _sd_polygon(u, v, [(0.476, 0.565), (0.524, 0.565), (0.524, 0.92), (0.476, 0.92)])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.018, d_plk_ao)) * 0.45, PAL["polo_deep"])

    # Tailored side seams (`u = 0.25` and `u = 0.75`) + upper shoulder yoke seams
    paint_seam_line(sub, u, v, (0.25, 0.02), (0.25, 0.36), (0.25, 0.68),
                    width=0.0024, ink_rgb=PAL["polo_ink"], ink_strength=0.62)
    paint_seam_line(sub, u, v, (0.75, 0.02), (0.75, 0.36), (0.75, 0.68),
                    width=0.0024, ink_rgb=PAL["polo_ink"], ink_strength=0.62)
    # Subtle back yoke curve
    paint_seam_line(sub, u, v, (0.00, 0.82), (0.10, 0.81), (0.21, 0.83),
                    width=0.0022, ink_rgb=PAL["polo_ink"], ink_strength=0.46)
    paint_seam_line(sub, u, v, (1.00, 0.82), (0.90, 0.81), (0.79, 0.83),
                    width=0.0022, ink_rgb=PAL["polo_ink"], ink_strength=0.46)

    # Minimalist Preppy Embroidered Shield Crest on char-left chest (`u = 0.585, v = 0.655`)
    cx_e, cy_e = 0.585, 0.655
    d_sh = _sd_polygon(u, v, [
        (cx_e - 0.015, cy_e + 0.028),
        (cx_e + 0.015, cy_e + 0.028),
        (cx_e + 0.014, cy_e - 0.006),
        (cx_e, cy_e - 0.028),
        (cx_e - 0.014, cy_e - 0.006),
    ])
    blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.004, d_sh), PAL["polo_ink"])
    blend_rgb(sub, 1.0 - smoothstep(-0.004, 0.001, d_sh + 0.003), PAL["cream_mid"])
    d_bar = _sd_segment(u, v, cx_e - 0.009, cy_e + 0.004, cx_e + 0.009, cy_e + 0.004)
    blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0045, d_bar)) * (1.0 - smoothstep(-0.001, 0.002, d_sh)), PAL["polo_mid"])
    d_dot = _sd_circle(u, v, cx_e, cy_e + 0.015, 0.0035, aspect_x=1.2)
    blend_rgb(sub, (1.0 - smoothstep(-0.001, 0.002, d_dot)), PAL["crest_gold"])

    # HoYoverse Knit Polo Soft-Cloth Cel Folds (armpit diagonal tension + subtle waist tuck drape!)
    paint_cel_fold(sub, u, v, (0.285, 0.64), (0.340, 0.56), (0.405, 0.47),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["polo_ink"])
    paint_cel_fold(sub, u, v, (0.715, 0.64), (0.660, 0.56), (0.595, 0.47),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.62,
                   ink_rgb=PAL["polo_ink"])
    paint_cel_fold(sub, u, v, (0.310, 0.46), (0.355, 0.36), (0.415, 0.28),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.25, ink_strength=0.48,
                   ink_rgb=PAL["polo_ink"])
    paint_cel_fold(sub, u, v, (0.690, 0.46), (0.645, 0.36), (0.585, 0.28),
                   shadow_width=0.020, highlight_width=0.014, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.25, ink_strength=0.48,
                   ink_rgb=PAL["polo_ink"])
    # Back shoulder-blade & lumbar drape creases
    paint_cel_fold(sub, u, v, (0.215, 0.64), (0.160, 0.52), (0.100, 0.38),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["polo_ink"])
    paint_cel_fold(sub, u, v, (0.785, 0.64), (0.840, 0.52), (0.900, 0.38),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["polo_ink"])
    # Soft natural knit tuck gathers right above the chino waistband (`v in [0.06..0.28]`)
    paint_gathered_drape_zone(
        sub, u, v, v_cuff=0.065, v_top=0.28, num_pleats=9, phase_offset=0.35,
        shadow_strength=0.42, highlight_strength=0.28, ink_rgb=PAL["polo_ink"],
        shadow_tint=(0.68, 0.72, 0.72), highlight_tint=(1.12, 1.13, 1.12), ink_strength=0.46,
    )
    # Soft belt/waistband cast shadow along lower tucked margin
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.11, v)) * 0.55, PAL["polo_deep"])

    _apply_pique_knit_microtexture(sub, u, v, freq_u=215.0, freq_v=180.0, strength=0.024, seed=11)

    # =========================================================================
    # ZONE 2: Double-Walled 3D Folded Cream Knit Polo Collar
    # v in [0.00, 0.80] = Outer folded cream collar leaf (v=0 outer tip edge -> v=0.80 neck fold roll)
    # v in [0.82, 1.00] = Single-color inner collar stand wall (OutlineTaper=1.0, ZERO Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["cream_mid"]
    sub[..., 3] = 1.0
    in_outer_col = 1.0 - smoothstep(0.79, 0.81, v)
    in_inner_col = smoothstep(0.79, 0.81, v)

    # Soft sunlit crest along upper collar fold roll + warm shadow toward outer edge
    blend_rgb(sub, smoothstep(0.35, 0.78, v) * in_outer_col * 0.55, PAL["cream_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.24, v)) * in_outer_col * 0.34, PAL["cream_shd"])
    # Fine knit collar ribbing lines perpendicular to collar edge
    col_rib = np.cos(u * 42.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.25, -0.90, col_rib) * in_outer_col * 0.16, PAL["cream_shd"])
    # Crisp butter-cream knit collar edge ink border along outer leaf rim & pointed collar tips
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.028, v)) * in_outer_col * 0.78, PAL["cream_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.020, np.minimum(u, 1.0 - u))) * in_outer_col * 0.75, PAL["cream_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=90.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=23)
    # Clean uniform single-color inner collar stand wall (zero stripes, zero Z-fighting!)
    blend_rgb(sub, in_inner_col, PAL["cream_in"])

    # =========================================================================
    # ZONE 3: Cream Knit 2-Button Front Polo Placket (u=0.5 center, v=0 bottom box -> v=1 collar V)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PLACKET)
    sub[..., :3] = PAL["cream_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.44, np.abs(u - 0.50))) * smoothstep(0.15, 0.85, v) * 0.45, PAL["cream_lit"])
    # Crisp stitched placket perimeter & bottom box-stitch bar
    edge_u = np.minimum(u, 1.0 - u)
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.06, edge_u)) * 0.78, PAL["cream_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.04, v)) * 0.80, PAL["cream_ink"])
    # Box-stitch horizontal seam near bottom of placket (`v = 0.14`)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.14))) * 0.65, PAL["cream_ink"])
    # Subtle center placket overlap line (`u = 0.52`, above box-stitch)
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.032, np.abs(u - 0.52))) * smoothstep(0.14, 0.18, v) * 0.52, PAL["cream_ink"])
    # Subtle horizontal buttonhole ticks behind the 2 3D buttons
    for bv in (0.36, 0.64):
        d_bh = _sd_segment(u, v, 0.36, bv, 0.64, bv)
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, d_bh)) * 0.55, PAL["cream_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=48.0, weave_freq_v=90.0, fleece_mottle=0.008, seed=29)

    # =========================================================================
    # ZONE 4: 3D Horn Polo Buttons
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BUTTON)
    sub[..., :3] = PAL["btn_mid"]
    sub[..., 3] = 1.0
    r_b = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.34, r_b)) * 0.60, PAL["btn_lit"])
    blend_rgb(sub, smoothstep(0.32, 0.48, r_b) * 0.72, PAL["btn_shd"])
    # Four tiny stitched thread holes in button center
    for hx, hy in ((0.44, 0.44), (0.56, 0.44), (0.44, 0.56), (0.56, 0.56)):
        dh = _sd_circle(u, v, hx, hy, 0.032)
        blend_rgb(sub, 1.0 - smoothstep(-0.008, 0.012, dh), PAL["cream_lit"])

    # =========================================================================
    # ZONE 5 & 6: Chestnut Leather Belt & Brushed Antique-Brass Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., :3] = PAL["belt_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.42, np.abs(v - 0.60))) * 0.48, PAL["belt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.08, 0.30, v)) * 0.55, PAL["belt_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.09, np.minimum(v, 1.0 - v))) * 0.85, PAL["belt_ink"])
    # Subtle warm top & bottom saddle-stitch dashes
    dash_m = (np.sin(u * 46.0 * math.pi * 2.0) > 0.10).astype(np.float32)
    stitch_v = (1.0 - smoothstep(0.012, 0.028, np.abs(v - 0.22))) + (1.0 - smoothstep(0.012, 0.028, np.abs(v - 0.78)))
    blend_rgb(sub, np.clip(stitch_v, 0.0, 1.0) * dash_m * 0.45, PAL["brass_mid"])

    sub, u, v = zone_slice(ZONE_BUCKLE)
    sub[..., :3] = PAL["brass_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.42, 0.88, v) * 0.65, PAL["brass_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.06, 0.20, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.72, PAL["brass_shd"])
    # Recessed dark leather strap center inside rectangular brass buckle frame + center prong!
    in_bk_hole = (1.0 - smoothstep(0.24, 0.29, np.abs(u - 0.50))) * (1.0 - smoothstep(0.24, 0.29, np.abs(v - 0.50)))
    blend_rgb(sub, in_bk_hole, PAL["belt_mid"])
    d_prong = _sd_segment(u, v, 0.28, 0.50, 0.62, 0.50)
    blend_rgb(sub, (1.0 - smoothstep(0.038, 0.065, d_prong)) * in_bk_hole, PAL["brass_lit"])

    # =========================================================================
    # ZONE 7 & 8: Cheek-Matched NeckSkin + Exact Wrist-Matched Limb Skin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = neck_skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.70, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.62, neck_skin_shd)

    sub, u, v = zone_slice(ZONE_LIMB_SKIN)
    sub[..., :3] = wrist_skin_base
    sub[..., 3] = 1.0
    # Very gentle anime ambient skin contour along inner-limb edge only (keeps wrists 100% matched!)
    inner_limb = (1.0 - smoothstep(0.02, 0.16, np.minimum(u, 1.0 - u))) * smoothstep(0.18, 0.35, v)
    blend_rgb(sub, inner_limb * 0.24, wrist_skin_shd)

    # =========================================================================
    # ZONE 9: Welded Short Polo Sleeves + Signature Cream-Tipped Ribbed Cuffs
    # u=0.50 Outer Lateral Arm; v=0.00 inner turned cuff -> v=0.07..0.28 ribbed tipped cuff -> v=1.00 shoulder
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["polo_mid"]
    sub[..., 3] = 1.0

    # Broad sunlit outer-shoulder/bicep sheen + soft inner-arm shadow
    outer_lit = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.28, 0.88, v)
    blend_rgb(sub, outer_lit * 0.52, PAL["polo_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, PAL["polo_shd"])

    # Soft short-sleeve bicep/armhole drape folds (painted before knit cuff band)
    paint_cel_fold(sub, u, v, (0.14, 0.68), (0.26, 0.55), (0.38, 0.38),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["polo_ink"])
    paint_cel_fold(sub, u, v, (0.86, 0.68), (0.74, 0.55), (0.62, 0.38),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["polo_ink"])

    # Ribbed Knit Sleeve Cuff (`v in [0.06, 0.25]`) with Signature Double Cream-Ivory Tipping Stripes!
    in_cuff = smoothstep(0.055, 0.065, v) * (1.0 - smoothstep(0.245, 0.255, v))
    blend_rgb(sub, in_cuff, PAL["polo_shd"])
    c_rib = np.cos(u * 26.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_cuff * 0.28, PAL["polo_mid"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, c_rib) * in_cuff * 0.45, PAL["polo_ink"])
    # Crisp twin butter-cream knit tipping bands matching polo-shorts.png!
    blend_rgb(sub, (1.0 - smoothstep(0.024, 0.032, np.abs(v - 0.115))) * in_cuff, PAL["cream_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.023, np.abs(v - 0.195))) * in_cuff, PAL["cream_mid"])
    # Crisp cuff join ink stitch
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, np.abs(v - 0.250))) * 0.85, PAL["polo_ink"])
    # Clean single-color turned-in cuff interior (`v < 0.06`, OutlineTaper=1.0)
    blend_rgb(sub, 1.0 - smoothstep(0.055, 0.065, v), PAL["polo_deep"])

    _apply_pique_knit_microtexture(sub, u, v, freq_u=165.0, freq_v=125.0, strength=0.020, seed=43)

    # =========================================================================
    # ZONE 10: Tailored Khaki Chino Shorts Pelvis (u=0.50 Front, u=0.25 R-Hip, u=0.75 L-Hip, u=0/1 Back)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["chino_mid"]
    sub[..., 3] = 1.0

    # Broad warm cotton-twill form lighting (seamless with ZONE_SHORTS!)
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.54, PAL["chino_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.32, PAL["chino_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, PAL["chino_shd"])

    # Tailored chino waistband top seam (`v = 0.80`) + subtle shadow under belt
    blend_rgb(sub, smoothstep(0.70, 0.86, v) * 0.25, PAL["chino_shd"])
    paint_seam_line(sub, u, v, (0.00, 0.78), (0.50, 0.78), (1.00, 0.78),
                    width=0.0024, ink_rgb=PAL["chino_ink"], ink_strength=0.65)

    # Tailored front J-fly stitch + crisp front chino pleats/Y-tension creases!
    paint_seam_line(sub, u, v, (0.50, 0.78), (0.50, 0.44), (0.50, 0.12),
                    width=0.0028, ink_rgb=PAL["chino_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.522, 0.78), (0.522, 0.42), (0.502, 0.26),
                    width=0.0022, ink_rgb=PAL["chino_ink"], ink_strength=0.58)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.35, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["chino_ink"])
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.65, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.48,
                   ink_rgb=PAL["chino_ink"])

    # Signature slanted chino side slash pockets with crisp dark pocket shadow & bar-tack!
    for p_top, p_mid, p_bot, side_sgn in (
        (0.365, 0.330, 0.295, -1.0),
        (0.635, 0.670, 0.705, 1.0),
    ):
        paint_seam_line(sub, u, v, (p_top, 0.76), (p_mid, 0.52), (p_bot, 0.24),
                        width=0.0034, ink_rgb=PAL["chino_ink"], ink_strength=0.84)
        # Soft pocket-mouth recess shadow tucked just inside the slash opening
        d_pk_sh = _sd_segment(u, v, p_top - side_sgn * 0.006, 0.75, p_bot - side_sgn * 0.006, 0.25)
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.012, d_pk_sh)) * 0.45, PAL["chino_deep"])

    # Tailored outer side seam (`u = 0.25, 0.75`) + back seat seam + welt back pockets with button!
    for u_s in (0.25, 0.75, 0.004):
        paint_seam_line(sub, u, v, (u_s, 0.78), (u_s, 0.44), (u_s, 0.04),
                        width=0.0024, ink_rgb=PAL["chino_ink"], ink_strength=0.62)
    for bp_u in (0.115, 0.885):
        d_welt = _sd_segment(u, v, bp_u - 0.052, 0.56, bp_u + 0.052, 0.56)
        blend_rgb(sub, 1.0 - smoothstep(0.012, 0.022, d_welt), PAL["chino_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.56))) * (np.abs(u - bp_u) < 0.054), PAL["chino_ink"])
        # Tiny horn welt pocket button
        d_wb = _sd_circle(u, v, bp_u, 0.51, 0.009, aspect_x=1.6)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.003, d_wb), PAL["btn_mid"])
    # Subtle back seat curve folds
    paint_cel_fold(sub, u, v, (0.02, 0.22), (0.09, 0.30), (0.17, 0.40),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["chino_ink"])
    paint_cel_fold(sub, u, v, (0.98, 0.22), (0.91, 0.30), (0.83, 0.40),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["chino_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=175.0, weave_freq_v=85.0, fleece_mottle=0.014, seed=53)

    # =========================================================================
    # ZONE 11: Tailored Khaki Chino Shorts Legs
    # u=0.50 Outer Lateral Seam; u=0.75 Front Thigh; u=0.25 Back Thigh; u=0/1 Inner Inseam
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHORTS)
    sub[..., :3] = PAL["chino_mid"]
    sub[..., 3] = 1.0

    # Broad cotton-twill volume lighting + inner-thigh shadow
    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.56, PAL["chino_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.24, np.abs(u - 0.74))) * smoothstep(0.14, 0.92, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.88, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.58, back_sheen * 0.34), PAL["chino_lit"])

    # Tailored outer side seam (`u = 0.50`) + inner leg seam (`u = 0/1`)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.009, np.abs(u - 0.50))) * smoothstep(0.06, 0.08, v) * 0.62, PAL["chino_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.68, PAL["chino_ink"])

    # Soft HoYoverse tailored chino thigh drape folds (gentle curved twill creases)
    paint_cel_fold(sub, u, v, (0.87, 0.86), (0.80, 0.56), (0.76, 0.24),
                   shadow_width=0.038, highlight_width=0.026, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.34, highlight_strength=0.24, ink_strength=0.32,
                   ink_rgb=PAL["chino_ink"])
    paint_cel_fold(sub, u, v, (0.69, 0.80), (0.66, 0.52), (0.64, 0.22),
                   shadow_width=0.028, highlight_width=0.020, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.28, highlight_strength=0.20, ink_strength=0.28,
                   ink_rgb=PAL["chino_ink"])
    paint_cel_fold(sub, u, v, (0.16, 0.82), (0.23, 0.52), (0.28, 0.22),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.32,
                   ink_rgb=PAL["chino_ink"])

    # Signature tailored chino double-line stitched hem band (`v in [0.068, 0.168]`, matching polo-shorts.png!)
    hem_cuff = smoothstep(0.064, 0.072, v) * (1.0 - smoothstep(0.164, 0.172, v))
    blend_rgb(sub, hem_cuff * 0.24, PAL["chino_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.166))) * 0.72, PAL["chino_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.120))) * 0.48, PAL["chino_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.070))) * 0.72, PAL["chino_ink"])
    # Clean turned-in inner hem underside (`v < 0.050`, warm shadow khaki, OutlineTaper=1.0 -> zero dark specks!)
    blend_rgb(sub, 1.0 - smoothstep(0.044, 0.056, v), PAL["chino_shd"])

    apply_soft_fabric_weave(sub, u, v, strength=0.020, weave_freq_u=165.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=61)

    # =========================================================================
    # ZONE 12: Chino Belt Loops
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT_LOOP)
    sub[..., :3] = PAL["chino_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.50))) * 0.45, PAL["chino_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, np.minimum(u, 1.0 - u))) * 0.72, PAL["chino_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.12, np.minimum(v, 1.0 - v))) * 0.72, PAL["chino_ink"])

    # =========================================================================
    # ZONE 13: Off-White Ribbed Crew Socks with Signature Double Forest-Green Stripes!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.25, PAL["sock_shd"])
    # Iconic twin forest-green ribbed top cuff stripes matching polo-shorts.png!
    blend_rgb(sub, 1.0 - smoothstep(0.026, 0.042, np.abs(v - 0.75)), PAL["polo_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.040, np.abs(v - 0.87)), PAL["polo_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, 1.0 - v)) * 0.58, PAL["sock_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=71)

    # =========================================================================
    # ZONE 14: Preppy Cream / Khaki Suede / Slate-Laced Low-Top Court Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_cream"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.36, 0.80, v) * 0.42, PAL["shoe_cream_hi"])
    # Crisp vulcanized cup midsole + warm gum-tan outsole tread + foxing seam
    blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.075, 0.095, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.009, 0.020, np.abs(v - 0.295)), PAL["chino_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - 0.19))) * 0.45, PAL["shoe_suede_shd"])
    # Warm khaki-tan suede heel counter + signature side suede swoop panel (matching polo-shorts.png!)
    heel_pan = (1.0 - smoothstep(0.14, 0.18, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.76, 0.80, v))
    blend_rgb(sub, heel_pan, PAL["shoe_suede"])
    side_swoop = (
        smoothstep(0.32, 0.35, v)
        * (1.0 - smoothstep(0.49, 0.53, v))
        * smoothstep(0.16, 0.20, np.abs(u - 0.50))
        * (1.0 - smoothstep(0.38, 0.42, np.abs(u - 0.50)))
    )
    blend_rgb(sub, side_swoop, PAL["shoe_suede"])
    # Subtle forest-green heel tab detail tying shoe back to the polo shirt!
    heel_tab = (1.0 - smoothstep(0.06, 0.09, np.minimum(u, 1.0 - u))) * smoothstep(0.74, 0.78, v) * (1.0 - smoothstep(0.88, 0.92, v))
    blend_rgb(sub, heel_tab, PAL["polo_mid"])
    # Cool slate-grey laced vamp/tongue panel matching polo-shorts.png!
    tongue = (1.0 - smoothstep(0.105, 0.125, np.abs(u - 0.50))) * smoothstep(0.48, 0.52, v)
    blend_rgb(sub, tongue, PAL["shoe_slate"])
    for lv in (0.56, 0.64, 0.72, 0.80):
        dl = _sd_segment(u, v, 0.405, lv, 0.595, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.022, dl)) * tongue, PAL["shoe_sole"])
    # Padded ankle collar rim
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_collar"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.85))) * (1.0 - tongue) * 0.55, PAL["chino_ink"])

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
    face_taper_fn=None,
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
            tv = face_taper_fn(iv, iu, 0.5 * (u0 + u1), 0.5 * (v0 + v1)) if face_taper_fn is not None else taper_val
            f = bm.faces.new((verts[iv][iu], verts[iv][niu], verts[iv + 1][niu], verts[iv + 1][iu]))
            uvs = (
                zone_uv(u0, v0, zone),
                zone_uv(u1, v0, zone),
                zone_uv(u1, v1, zone),
                zone_uv(u0, v1, zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - tv)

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


def build_disc_button(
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
    nu: int = 12,
) -> bpy.types.Object:
    n_ax = normal.normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n_ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u_ax = n_ax.cross(ref).normalized()
    v_ax = u_ax.cross(n_ax).normalized()
    rings = []
    for r_s, h_s in ((radius * 0.92, -thickness * 0.25), (radius, thickness * 0.40), (radius * 0.82, thickness)):
        ring = [
            center + n_ax * h_s
            + u_ax * (math.cos(2.0 * math.pi * iu / nu) * r_s)
            + v_ax * (math.sin(2.0 * math.pi * iu / nu) * r_s)
            for iu in range(nu)
        ]
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=0.45, cap_bottom=True, cap_top=True,
    )


def transfer_weights_from_target(
    obj: bpy.types.Object,
    target_obj: bpy.types.Object,
    bone_names: list[str],
) -> None:
    obj.vertex_groups.clear()
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = target_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


# -----------------------------------------------------------------------------
# Main Garment Assembly for Polo & Chino Shorts (`polo-shorts` & `polo-shorts-man`)
# -----------------------------------------------------------------------------

def build_polo_shorts_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "polo-shorts"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_polo_shorts_atlas(template_atlas, mannequin, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "polo-shorts"),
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

    # Measure exact wrist radii from MannequinBody BEFORE hiding it so BareArm meets hands seamlessly!
    wr_r_lat, wr_r_fwd = _measure_wrist_radius(mannequin, arm, "Left")

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.12 * _sstep(neck_z + 0.01 * s, neck_z + 0.055 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin: Explicit Covered-Bone Culling Preserving Head, Wrists & ALL 10 Articulated Fingers!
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

    covered_bones = {
        "Hips", "Chest",
        "LeftArm", "RightArm",
        "LeftForearm", "RightForearm",
        "LeftThigh", "RightThigh",
        "LeftLeg", "RightLeg",
        "LeftFoot", "RightFoot",
    }
    bm = bmesh.new()
    bm.from_mesh(base_copy.data)
    bm.verts.ensure_lookup_table()
    to_del = []
    preserved_bones: set[str] = set()
    for f in bm.faces:
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom in covered_bones:
            to_del.append(f)
        else:
            preserved_bones.add(dom)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()

    preserved_finger_bones = sum(
        1 for bn in preserved_bones
        if any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Pinky"))
    )
    if preserved_finger_bones < 10:
        raise RuntimeError(f"{out_stem}: BaseSkin lost articulated fingers! preservedFingerBones={preserved_finger_bones}")
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (capped at 0.88 Head)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.012 if not is_male else 0.008)
    z_waist_belt = hips_z + (0.044 if not is_male else 0.024) * s
    z_polo_tuck = z_waist_belt - 0.016 * s
    z_neck_rim = neck_z + 0.004 * s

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

    def polo_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.14) -> tuple[float, float, float]:
        # Smart tailored knit polo fit: preserves ~86% of the anatomical S-curve while staying
        # strictly narrower than LeftArm.x at the ribcage for crisp arm-torso outline separation!
        ease_x = (0.0065 if not is_male else 0.0075) * s + extra_pad
        ease_f = (0.0075 if not is_male else 0.0085) * s + extra_pad
        ease_b = (0.0080 if not is_male else 0.0090) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so boy/girl refits (anime_face.py > 0.92) never chop off the neck!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.068 * s, -0.064 * s, 0.062 * s, 0.00),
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
    # 3. ONE CONTINUOUS WELDED SHORT-SLEEVE PIQUE POLO MANIFOLD (`PoloWhole`)
    # -------------------------------------------------------------------------
    n_u = 48
    # Armhole rows iv = 10..14 (4 steps) x 8 cols (half_span=4) -> 24-vert armhole welded 1-to-1 to 24-seg sleeves!
    # Collar inner stand radius = `nk_r * 1.13` (~0.041*s woman / 0.046*s man);
    # PoloWhole slopes smoothly along the anatomical trapezius into the neck seam at `nk_r * 1.26`,
    # staying strictly OUTSIDE `collar_rx_inner` (`nk_r * 1.15`) -> 0 intruding vertices!
    collar_rx_inner = nk_r * 1.15
    z_v_neck = z_neck_rim - 0.034 * s

    # Strictly monotonic torso rings from tucked waist -> armhole bottom (`sh_z - 0.080*s`) -> smooth trapezius neck seam!
    z_arm_bot = sh_z - 0.080 * s
    z_mid_start = z_waist_belt + 0.022 * s
    z_span = max(0.10 * s, z_arm_bot - z_mid_start)
    z_sh_top = sh_z + 0.015 * s
    z_nk_seam = max(z_sh_top + 0.012 * s, neck_z + 0.004 * s)
    z_trap_mid = 0.5 * (z_sh_top + z_nk_seam)
    v_levels = [
        (0.000, z_polo_tuck,                   -0.005 * s, 0.0, 0.0, 0.06),  # 0 tucked strictly inside chino waistband!
        (0.055, z_waist_belt + 0.006 * s,      -0.002 * s, 0.2, 0.1, 0.10),  # 1 emerges cleanly above belt rim
        (0.115, z_mid_start,                    0.005 * s, 0.55, 0.35, 0.16),# 2 subtle natural tucked-polo blouson puff
        (0.195, z_mid_start + z_span * 0.14,    0.003 * s, 0.38, 0.28, 0.15),# 3 lower waist S-curve
        (0.285, z_mid_start + z_span * 0.28,    0.002 * s, 0.22, 0.22, 0.14),# 4 waist
        (0.375, z_mid_start + z_span * 0.43,    0.002 * s, 0.14, 0.18, 0.13),# 5 lower ribcage
        (0.465, z_mid_start + z_span * 0.58,    0.002 * s, 0.08, 0.14, 0.12),# 6 mid chest / bust
        (0.550, z_mid_start + z_span * 0.72,    0.001 * s, 0.04, 0.08, 0.10),# 7 upper chest
        (0.615, z_mid_start + z_span * 0.83,    0.001 * s, 0.00, 0.04, 0.08),# 8
        (0.670, z_mid_start + z_span * 0.92,    0.001 * s, 0.00, 0.00, 0.08),# 9
        (0.715, z_arm_bot,                      0.001 * s, 0.00, 0.00, 0.08),# 10 <- armhole bottom (armpit)
        (0.785, sh_z - 0.046 * s,               0.001 * s, 0.00, 0.00, 0.06),# 11
        (0.850, sh_z - 0.016 * s,               0.000 * s, 0.00, 0.00, 0.04),# 12
        (0.905, sh_z + 0.002 * s,              -0.001 * s, 0.00, 0.00, 0.02),# 13
        (0.950, z_sh_top,                      -0.001 * s, 0.00, 0.00, 0.00),# 14 <- armhole top (shoulder slope start)
        (0.978, z_trap_mid,                    -0.001 * s, 0.00, 0.00, 0.00),# 15 smooth anatomical trapezius slope!
        (1.000, z_nk_seam,                     -0.002 * s, 0.00, 0.00, 0.00),# 16 clean neck seam tucked under collar roll!
    ]
    for iv_chk in range(16):
        if v_levels[iv_chk + 1][1] <= v_levels[iv_chk][1] + 0.002 * s:
            raise RuntimeError(f"{out_stem}: non-monotonic torso ring Z at iv={iv_chk}: {v_levels[iv_chk][1]:.4f} -> {v_levels[iv_chk + 1][1]:.4f}")

    yf_sh14, yb_sh14, rx_sh14 = polo_bounds(z_sh_top, extra_pad=-0.001 * s, waist_fill=0.0)
    torso_rings = []
    torso_vs = []
    for iv_row, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = polo_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if iv_row == 15:
            # Smooth convex trapezius slope halfway from shoulder top (`iv=14`) into collar neck seam!
            rx = rx_sh14 * 0.52 + (nk_r * 1.30) * 0.48
            yf = yf_sh14 * 0.50 + (-nk_r * 1.28) * 0.50
            yb = yb_sh14 * 0.50 + (nk_r * 1.26) * 0.50
        elif iv_row == 16:
            # Clean neck seam strictly outside `collar_rx_inner` (`nk_r * 1.15`), tucked inside collar roll!
            rx = nk_r * 1.28
            yf = -nk_r * 1.26
            yb = nk_r * 1.24
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0024 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0016 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if iv_row >= 15:
                # Neat front collarbone V-dip where the collar meets the 2-button placket
                front_v = max(0.0, math.cos(az)) ** 1.8
                t_top = 0.55 if iv_row == 15 else 1.00
                z_cur -= 0.026 * s * front_v * t_top
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-seg short polo sleeves + 3-ring rounded anime deltoid shoulder dome + turned-in cuff lip!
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

        k_m = 1.06 if is_male else 0.92
        # Crisp tailored short polo sleeve ending gracefully at ~64% down upper arm (above elbow)
        # with neat ribbed knit cuff (snugger than oversized camp shirt, clearly clears bare bicep!)
        slv_profile = [
            (p_sh.lerp(p_el, 0.585), 0.031 * s * k_m, 0.000, 0.0, None),  # 0 turned-in cuff interior (OutlineTaper=1.0)
            (p_sh.lerp(p_el, 0.655), 0.039 * s * k_m, 0.062, 0.15, None), # 1 ribbed cuff bottom rim
            (p_sh.lerp(p_el, 0.615), 0.041 * s * k_m, 0.155, 0.15, None), # 2 ribbed cuff mid (double cream tipping!)
            (p_sh.lerp(p_el, 0.575), 0.042 * s * k_m, 0.250, 0.20, None), # 3 ribbed cuff top join
            (p_sh.lerp(p_el, 0.500), 0.044 * s * k_m, 0.390, 0.22, None), # 4 mid short-sleeve soft knit
            (p_sh.lerp(p_el, 0.400), 0.045 * s * k_m, 0.560, 0.12, None), # 5 upper bicep
            (p_sh.lerp(p_el, 0.310), 0.045 * s * k_m, 0.710, 0.05, None), # 6
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.225), 0.046 * s * k_m, 0.815, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.032 * s)), 0.047 * s * k_m, 0.890, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.020 * s)), 0.048 * s * k_m, 0.948, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24  # Exact 1-to-1 match with 24-vert armhole perimeter!
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
            out_pref = (
                Vector((sgn * 0.75, 0.0, 0.66)).normalized()
                if custom_tang is not None
                else Vector((sgn, 0.0, 0.18)).normalized()
            )
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            # 100% concentric around bone axis (`out_shift = 0`); tiny inner armpit ease high on bicep only!
            upper_inner_ease = _sstep(0.54, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = rad + 0.0012 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(4.0 * a))
                r_lat = r_mod * (1.0 - 0.14 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_polo_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    polo_obj = build_welded_top_with_sleeves(
        f"{out_stem}_PoloWhole",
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
        weight_fn=w_polo_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outlines on hidden top neckline return (`v_uv >= 0.96`) AND
    # turned-in inner short-sleeve cuff lip (`v_slv <= 0.055`)!
    uv0_pw = polo_obj.data.uv_layers.get("UVMap")
    uv1_pw = polo_obj.data.uv_layers.get("OutlineTaper")
    if uv0_pw is not None and uv1_pw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_s_cut = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.055)
        for poly in polo_obj.data.polygons:
            vs_p = [uv0_pw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= tv0 - 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_pw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_s_cut:
                for li in poly.loop_indices:
                    uv1_pw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. Continuous Closed Double-Walled 3D Folded Knit Polo Collar (`PoloCollar`)
    # Compact, tailored preppy butter-cream folded knit polo collar draping smoothly OVER
    # PoloWhole's convex trapezius dome (+5..8 mm perpendicular clearance -> ZERO green poke-through
    # from front, side, back, or top-down!), rolling into a single-color inner stand wall (`OutlineTaper = 1.0`)!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_pt_to_mesh(target: bpy.types.Object, p: Vector, offset: float, force_front: bool = False) -> tuple[Vector, Vector]:
        ok, loc, nrm, _fidx = target.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
            if force_front and n_out.y > 0.0:
                n_out = -n_out
            return (loc + n_out * offset, n_out)
        return (p, Vector((0.0, -1.0, 0.0)))

    def drape_point_on_polo_dome(pt: Vector, offset: float) -> Vector:
        """Project a collar-leaf query point smoothly onto PoloWhole's convex upper dome + `offset` outward."""
        ok, loc, nrm, _ = polo_obj.closest_point_on_mesh(pt)
        if not ok:
            return pt
        n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((pt.x, pt.y, 0.5)).normalized()
        # Ensure normal points outward from torso spine (never inward at neck opening!)
        rad_dir = Vector((loc.x, loc.y, 0.0))
        if rad_dir.length_squared > 1e-6 and n_out.dot(rad_dir.normalized()) < -0.15:
            n_out = (rad_dir.normalized() + Vector((0.0, 0.0, 0.55))).normalized()
        return loc + n_out * offset

    n_col_u = 45
    # Compact folded collar cross-section:
    # iv=0: underside tuck (+1.6 mm above PoloWhole, strictly behind outer leaf, OutlineTaper=1.0)
    # iv=1: outer folded pointed leaf edge (+6.8 mm above PoloWhole!)
    # iv=2: mid outer leaf (+7.8 mm above PoloWhole!)
    # iv=3: upper outer leaf rising smoothly into collar roll (+8.2 mm above PoloWhole!)
    # iv=4: rolled top collar fold crest around neck
    # iv=5..7: single-color inner collar stand wall hugging NeckSkin (`OutlineTaper = 1.0`)
    col_v_specs = [
        (0.00, True,  0.94, 0.0016 * s), # 0 underside tuck
        (0.10, False, 1.00, 0.0068 * s), # 1 crisp folded outer collar edge
        (0.34, False, 0.68, 0.0078 * s), # 2 mid folded collar leaf
        (0.58, False, 0.34, 0.0080 * s), # 3 upper collar slope
        (0.76, False, 0.00, 0.0060 * s), # 4 rolled collar crest around neck
        (0.84, True,  0.00, 0.0000 * s), # 5 inner fold turn (single-color lining)
        (0.92, True,  0.00, 0.0000 * s), # 6 inner stand wall
        (1.00, True,  0.00, 0.0000 * s), # 7 inner stand bottom seated inside neck seam
    ]
    col_rings = []
    col_vs = []
    az_gap = math.radians(10.0)
    for iv_c, (v_uv, is_inner, flap_frac, proud_out) in enumerate(col_v_specs):
        ring = []
        for iu in range(n_col_u):
            fu = iu / float(n_col_u - 1)  # 0.0 Right front tip -> 0.5 Back nape -> 1.0 Left front tip
            az = -az_gap - fu * (2.0 * math.pi - 2.0 * az_gap)
            cf = math.cos(az)
            front_w = max(0.0, cf)
            back_w = max(0.0, -cf)

            # Classic compact preppy knit polo collar silhouette (matches polo-shorts.png!):
            # Crisp pointed collar tips framing the front placket, neat compact fold across back nape!
            tip_taper = _sstep(0.0, 0.055, fu) * _sstep(0.0, 0.055, 1.0 - fu)
            point_boost = (
                math.exp(-((fu - 0.095) / 0.068) ** 2) + math.exp(-((fu - 0.905) / 0.068) ** 2)
            )
            # Compact radial reach from neck stand: ~2.6 cm at back nape, ~4.4 cm at front collar points!
            reach = (0.025 * s + 0.020 * s * point_boost + 0.004 * s * front_w) * (0.32 + 0.68 * tip_taper)
            z_neck_base = (neck_z + 0.002 * s) - 0.024 * s * (front_w ** 1.55)

            if iv_c >= 5:
                # Single-color inner collar stand wall hugging NeckSkin (`nk_r * 1.13`)
                rx_i = nk_r * (1.17 if iv_c == 5 else (1.13 if iv_c == 6 else 1.11))
                yf_i = -nk_r * (1.15 if iv_c == 5 else (1.11 if iv_c == 6 else 1.09))
                yb_i = nk_r * (1.13 if iv_c == 5 else (1.09 if iv_c == 6 else 1.07))
                dz_i = 0.022 * s if iv_c == 5 else (0.006 * s if iv_c == 6 else -0.016 * s)
                x_p, y_p = body.eval_torso_xy(az, yf_i, yb_i, rx_i)
                ring.append(Vector((x_p, y_p, z_neck_base + dz_i)))
            elif iv_c == 4:
                # Rolled top fold crest wrapping smoothly around neck
                rx_r = nk_r * 1.35
                yf_r = -nk_r * 1.33
                yb_r = nk_r * 1.31
                x_p, y_p = body.eval_torso_xy(az, yf_r, yb_r, rx_r)
                ring.append(Vector((x_p, y_p, z_neck_base + 0.024 * s)))
            else:
                # Outer folded collar leaf (iv=1,2,3) & underside tuck (iv=0) draped directly OVER PoloWhole!
                # Query target spreads radially outward from the neck crest by `reach * flap_frac`
                # and dips gently down the collarbone/trapezius, then projects onto PoloWhole + `proud_out`!
                r_x = nk_r * 1.34 + reach * flap_frac * (0.95 + 0.10 * front_w)
                r_yf = -(nk_r * 1.32 + reach * flap_frac * (1.05 + 0.15 * point_boost))
                r_yb = nk_r * 1.30 + reach * flap_frac * 0.92
                x_q, y_q = body.eval_torso_xy(az, r_yf, r_yb, r_x)
                z_q = z_neck_base + 0.018 * s * (1.0 - flap_frac) - reach * (0.72 + 0.25 * front_w + 0.18 * point_boost) * flap_frac
                pt_draped = drape_point_on_polo_dome(Vector((x_q, y_q, z_q)), proud_out)
                ring.append(pt_draped)
        col_rings.append(ring)
        col_vs.append(v_uv)

    # Gentle 1-pass fairing along U on the outer leaf rings (iv=1,2,3) while re-locking surface clearance!
    for iv_s, p_clr in ((1, 0.0068 * s), (2, 0.0078 * s), (3, 0.0080 * s)):
        orig = list(col_rings[iv_s])
        for iu in range(1, n_col_u - 1):
            sm = orig[iu - 1] * 0.22 + orig[iu] * 0.56 + orig[iu + 1] * 0.22
            col_rings[iv_s][iu] = drape_point_on_polo_dome(sm, p_clr)

    def collar_taper_fn(iv: int, _iu: int, _um: float, _vm: float) -> float:
        # Inner underside (iv==0) and inner stand wall (iv>=4) get OutlineTaper = 1.0 -> zero inner Z-fighting!
        return 1.0 if (iv == 0 or iv >= 4) else 0.12

    collar_obj = build_loft_mesh(
        f"{out_stem}_PoloCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=False, v_coords=col_vs, face_taper_fn=collar_taper_fn,
    )

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped Cream 2-Button Front Placket (`PoloPlacket`) + 2 3D Horn Buttons!
    # -------------------------------------------------------------------------

    z_plk_top = z_v_neck + 0.012 * s
    z_plk_bot = z_v_neck - (0.118 if not is_male else 0.132) * s
    plk_hw = (0.0165 if not is_male else 0.0185) * s
    plk_v_specs = [
        (0.00, 0.0005 * s),
        (0.08, 0.0042 * s),
        (0.35, 0.0046 * s),
        (0.65, 0.0046 * s),
        (0.92, 0.0042 * s),
        (1.00, 0.0008 * s),
    ]
    plk_rings = []
    plk_vs = []
    for v_uv, proud_p in plk_v_specs:
        z_p = z_plk_bot + (z_plk_top - z_plk_bot) * v_uv
        yf_p, _, _ = polo_bounds(z_p, extra_pad=0.004 * s, waist_fill=0.10)
        ring = []
        for iu in range(8):
            fu = iu / 7.0
            x_p = (-1.0 + 2.0 * fu) * plk_hw
            edge = _sstep(0.0, 0.18, fu) * _sstep(0.0, 0.18, 1.0 - fu)
            off = 0.0006 * s + (proud_p - 0.0006 * s) * edge
            snapped, _ = snap_pt_to_mesh(polo_obj, Vector((x_p, yf_p - 0.008 * s, z_p)), off, force_front=True)
            ring.append(snapped)
        plk_rings.append(ring)
        plk_vs.append(v_uv)

    placket_obj = build_loft_mesh(
        f"{out_stem}_PoloPlacket", plk_rings, ZONE_PLACKET, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, taper_val=0.35, v_coords=plk_vs,
    )
    transfer_weights_from_target(placket_obj, polo_obj, bone_names)

    # Two sculpted 3D horn buttons surface-snapped right onto the raised cream placket!
    for bi, v_btn in enumerate((0.36, 0.64), start=1):
        z_b = z_plk_bot + (z_plk_top - z_plk_bot) * v_btn
        yf_b, _, _ = polo_bounds(z_b, extra_pad=0.005 * s, waist_fill=0.10)
        b_pos, b_nrm = snap_pt_to_mesh(polo_obj, Vector((0.0, yf_b - 0.012 * s, z_b)), 0.0052 * s, force_front=True)
        btn_obj = build_disc_button(
            f"{out_stem}_PoloButton_{bi}", b_pos, b_nrm,
            radius=(0.0054 if not is_male else 0.0058) * s,
            thickness=0.0028 * s,
            zone=ZONE_BUTTON, outfit_col=outfit_col, mat=mat,
            bone_names=bone_names, weight_fn=w_chest_only, nu=12,
        )
        transfer_weights_from_target(btn_obj, polo_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. Anatomical Bare Arms (`BareArm_Left`, `BareArm_Right`) — Wrist-Matched Skin Swatch!
    # Smoothly anchored from deep inside short polo sleeves down into BaseSkin wrist collar!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        # Scale bicep/forearm gently for female vs male while mating EXACTLY to measured wrist radius!
        k_arm = 1.00 if is_male else 0.84
        arm_skin_profile = [
            (p_el.lerp(p_wr, 1.045), wr_r_lat * 0.88, wr_r_fwd * 0.88, 0.00),  # tucked cleanly inside BaseSkin hand
            (p_el.lerp(p_wr, 1.000), wr_r_lat * 1.00, wr_r_fwd * 1.00, 0.06),  # exact wrist joint match!
            (p_el.lerp(p_wr, 0.890), wr_r_lat * 1.06, wr_r_fwd * 1.05, 0.15),  # distal wrist
            (p_el.lerp(p_wr, 0.700), 0.0245 * s * k_arm, 0.0232 * s * k_arm, 0.30), # lower forearm
            (p_el.lerp(p_wr, 0.450), 0.0285 * s * k_arm, 0.0270 * s * k_arm, 0.46), # mid forearm swell
            (p_el.lerp(p_wr, 0.200), 0.0308 * s * k_arm, 0.0292 * s * k_arm, 0.60), # upper forearm
            (p_el,                   0.0288 * s * k_arm, 0.0274 * s * k_arm, 0.69), # sleek elbow
            (p_sh.lerp(p_el, 0.800), 0.0310 * s * k_arm, 0.0295 * s * k_arm, 0.79), # lower bicep emerging from cuff
            (p_sh.lerp(p_el, 0.600), 0.0322 * s * k_arm, 0.0308 * s * k_arm, 0.90), # mid bicep inside sleeve cuff
            (p_sh.lerp(p_el, 0.420), 0.0326 * s * k_arm, 0.0312 * s * k_arm, 1.00), # deep inside short sleeve
        ]
        bare_arm_rings = []
        bare_arm_vs = []
        pts_a = [item[0] for item in arm_skin_profile]
        n_au = 20
        for i, (pt, r_lat, r_fwd, v_uv) in enumerate(arm_skin_profile):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            ring = []
            for iu in range(n_au):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_au)
                ring.append(pt + out_ax * (math.cos(a) * r_lat) + fwd_ax * (math.sin(a) * r_fwd))
            bare_arm_rings.append(ring)
            bare_arm_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, pel=p_el, d_f=df, l_f=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(d_f) / l_f
                if tf < -0.16:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.16:
                    t_el = _sstep(-0.16, 0.16, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.86:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.86, 1.01, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        build_loft_mesh(
            f"{out_stem}_BareArm_{side}", bare_arm_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_arm_vs,
        )

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED TAILORED CHINO SHORTS MANIFOLD (`BottomsWhole`)
    # `n_pw = 24, M = 12, K = 11 -> 24-vert` legs, trim front ease + C1 Hips -> Thigh blend!
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_waist_top = z_waist_belt + 0.018 * s

    # Tangent pelvis-to-top-thigh outer X alignment
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.011 if not is_male else 0.010) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.003 * s if not is_male else 0.001 * s)

    pelv_rings = []
    pelv_vs = [0.00, 0.24, 0.50, 0.78, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_belt - z_crotch) * 0.34,
        z_crotch + (z_waist_belt - z_crotch) * 0.68,
        z_waist_belt,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_ease = 0.002 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.009 * s - top_ease,
            ease_front=0.006 * s - top_ease,
            ease_back=0.013 * s - top_ease,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.78
            rx_smooth = x_outer_top_leg - (0.012 * s if not is_male else 0.009 * s) * (t_up ** 1.25)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            # Keep waistband rings smooth (zero ripple on top two rings so leather belt hugs cleanly!)
            w_p = 0.0010 * s * math.sin(6.0 * az) * max(0.0, 1.0 - iv * 0.35)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Central curved crotch-saddle bridge (`K = 11` interior points -> 24-vert leg loops!)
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

        def make_bare_leg_weight_fn(side_name=side, pkn=p_kn, pft=p_ft):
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

        # Above-knee chino shorts hem (feminine tailored mid-lower thigh vs classic male just-above-knee!)
        z_short_hem = p_kn.z + (0.095 if not is_male else 0.062) * s

        # 1. Anatomical S-Curve Bare Legs (wrist-matched skin swatch, extending up inside shorts hem!)
        bare_zs = [
            p_ft.z + 0.055 * s,
            p_ft.z + 0.125 * s,
            p_ft.z + 0.205 * s,
            p_ft.z + 0.295 * s,
            p_kn.z - 0.048 * s,
            p_kn.z,
            p_kn.z + 0.045 * s,
            z_short_hem + 0.025 * s,
            z_short_hem + 0.085 * s,
        ]
        bare_rings = []
        for z_b in bare_zs:
            bc = leg_bone_center(z_b)
            yf_l, yb_l, rx_l = body.leg_bounds(z_b)
            yc = 0.5 * (yf_l + yb_l)
            ry_h = 0.5 * (yb_l - yf_l)
            bare_rings.append([
                Vector((
                    bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_l,
                    bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h,
                    z_b,
                ))
                for iu in range(22)
            ])
        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
        )

        # 2. Tailored Chino Shorts Legs (welded 1-to-1 to 24-vert crotch loop!)
        # Trim front ease (`ef = 0.0058..0.0085*s`), tailored rear slack (`eb = 0.015..0.024*s`),
        # dense ~1.8 cm upper-hip rings for buttery smooth C1 walking drape, and turned-in hem lip!
        short_levels = [
            (z_short_hem + 0.010 * s, 0.000 * s, 0.003 * s, 0.003 * s, 0.003 * s, 0.000, 0.0, 0.0),   # 0 turned-in hem
            (z_short_hem,             0.006 * s, 0.015 * s, 0.0085 * s, 0.024 * s, 0.062, 0.50, 0.30), # 1 hem bottom
            (z_short_hem + 0.028 * s, 0.006 * s, 0.015 * s, 0.0082 * s, 0.023 * s, 0.165, 0.42, 0.18), # 2 stitched hem top
            (z_short_hem + 0.070 * s, 0.005 * s, 0.014 * s, 0.0076 * s, 0.022 * s, 0.340, 0.34, 0.10), # 3 lower thigh
            (p_th.lerp(p_kn, 0.52).z, 0.004 * s, 0.013 * s, 0.0070 * s, 0.020 * s, 0.520, 0.24, 0.05), # 4 mid thigh
            (p_th.lerp(p_kn, 0.38).z, 0.003 * s, 0.012 * s, 0.0064 * s, 0.018 * s, 0.680, 0.14, 0.0),  # 5 upper thigh
            (z_crotch - 0.056 * s,    0.002 * s, 0.011 * s, 0.0062 * s, 0.016 * s, 0.790, 0.08, 0.0),  # 6 dense hip bend
            (z_crotch - 0.036 * s,    0.002 * s, 0.010 * s, 0.0060 * s, 0.015 * s, 0.875, 0.04, 0.0),  # 7 dense hip bend
            (z_crotch - 0.018 * s,    0.001 * s, 0.010 * s, 0.0058 * s, 0.014 * s, 0.948, 0.02, 0.0),  # 8 dense hip bend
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
                w_r = 0.0018 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 7.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0020 * s * z_wave * math.sin(4.0 * a + 0.5)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Single C1-continuous Hips -> Thigh ramp with shared `lat_eff` across `z_crotch`!
        z_hip_hi = z_waist_belt + 0.010 * s
        z_hip_lo = z_crotch - 0.125 * s
        crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
        lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
        lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
        if region == "Pelvis":
            if co.z >= z_hip_hi or abs(co.x) < 0.004 * s:
                return {"Hips": 1.0}
            side_n = "Left" if co.x >= 0.0 else "Right"
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        side_n = region
        _pth, pkn, _pft = leg_bones_by_side[side_n]
        if co.z > z_hip_lo:
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            return {"Hips": 1.0 - t_th, f"{side_n}Thigh": t_th}
        if co.z > pkn.z + 0.055 * s:
            return {f"{side_n}Thigh": 1.0}
        t_kn = _sstep(pkn.z + 0.055 * s, pkn.z - 0.055 * s, co.z)
        return {f"{side_n}Thigh": 1.0 - t_kn, f"{side_n}Leg": t_kn}

    bottoms_obj = build_welded_bottoms(
        f"{out_stem}_BottomsWhole",
        waist_rings=pelv_rings,
        waist_vs=pelv_vs,
        crotch_bridge_pts=crotch_bridge_pts,
        leg_rings_by_side=leg_rings_by_side,
        leg_vs_by_side=leg_vs_by_side,
        pelvis_zone=ZONE_PELVIS,
        leg_zone=ZONE_SHORTS,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    # Suppress inverted-hull outlines on turned-in inner shorts hem faces (`v < 0.055`)
    uv0_b = bottoms_obj.data.uv_layers.get("UVMap")
    uv1_b = bottoms_obj.data.uv_layers.get("OutlineTaper")
    if uv0_b is not None and uv1_b is not None:
        v_sh_min, v_sh_max = ZONE_SHORTS[1]
        v_cut_in = v_sh_min + (v_sh_max - v_sh_min) * (0.008 + 0.984 * 0.055)
        for poly in bottoms_obj.data.polygons:
            vs_p = [uv0_b.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) < v_cut_in and max(vs_p) <= v_sh_max + 1e-4:
                for li in poly.loop_indices:
                    uv1_b.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 8. Surface-Snapped Chestnut Leather Belt, Brass Buckle & 5 Tailored Belt Loops!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def snap_pt_to_bottoms(p: Vector, offset: float) -> Vector:
        ok, loc, nrm, _fidx = bottoms_obj.closest_point_on_mesh(p)
        if ok:
            n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
            return loc + n_out * offset
        return p

    belt_z_specs = [
        (z_waist_belt - 0.014 * s, 0.0010 * s, 0.00),
        (z_waist_belt - 0.011 * s, 0.0052 * s, 0.16),
        (z_waist_belt + 0.000 * s, 0.0056 * s, 0.50),
        (z_waist_belt + 0.011 * s, 0.0052 * s, 0.84),
        (z_waist_belt + 0.014 * s, 0.0010 * s, 1.00),
    ]
    belt_rings = []
    belt_vs = []
    for z_b, off_b, v_uv in belt_z_specs:
        yf_b, yb_b, rx_b = body.torso_draped(z_b, ease_x=0.012 * s, ease_front=0.009 * s, ease_back=0.015 * s, waist_fill=0.03)
        ring = []
        for iu in range(32):
            az = -math.pi + (2.0 * math.pi * iu) / 32.0
            xp, yp = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
            ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_b)), off_b))
        belt_rings.append(ring)
        belt_vs.append(v_uv)
    belt_obj = build_loft_mesh(
        f"{out_stem}_LeatherBelt", belt_rings, ZONE_BELT, outfit_col, mat,
        bone_names, w_hips_only, closed_u=True, taper_val=0.22, v_coords=belt_vs,
    )
    transfer_weights_from_target(belt_obj, bottoms_obj, bone_names)

    # Brushed Antique-Brass Rectangular Buckle centered cleanly at front waist!
    bk_rings = []
    bk_z_specs = [
        (z_waist_belt - 0.016 * s, 0.0042 * s),
        (z_waist_belt - 0.013 * s, 0.0086 * s),
        (z_waist_belt + 0.013 * s, 0.0086 * s),
        (z_waist_belt + 0.016 * s, 0.0042 * s),
    ]
    for z_k, off_k in bk_z_specs:
        yf_k, yb_k, rx_k = body.torso_draped(z_k, ease_x=0.012 * s, ease_front=0.009 * s, ease_back=0.015 * s, waist_fill=0.03)
        ring = []
        for iu in range(8):
            fu = iu / 7.0
            az = math.radians(-10.0 + 20.0 * fu)
            edge = _sstep(0.0, 0.18, fu) * _sstep(0.0, 0.18, 1.0 - fu)
            xp, yp = body.eval_torso_xy(az, yf_k, yb_k, rx_k)
            ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_k)), 0.0036 * s + (off_k - 0.0036 * s) * edge))
        bk_rings.append(ring)
    buckle_obj = build_loft_mesh(
        f"{out_stem}_BeltBuckle", bk_rings, ZONE_BUCKLE, outfit_col, mat,
        bone_names, w_hips_only, closed_u=False, taper_val=0.35,
    )
    transfer_weights_from_target(buckle_obj, bottoms_obj, bone_names)

    # 5 Symmetric Tailored Chino Belt Loops (front-L, front-R, back-L, back-R, center-back)
    for li, az_deg in enumerate((-28.0, 28.0, -135.0, 135.0, 180.0), start=1):
        lp_rings = []
        for z_lp, off_lp in (
            (z_waist_belt - 0.016 * s, 0.0016 * s),
            (z_waist_belt - 0.011 * s, 0.0074 * s),
            (z_waist_belt + 0.011 * s, 0.0074 * s),
            (z_waist_belt + 0.016 * s, 0.0016 * s),
        ):
            yf_lp, yb_lp, rx_lp = body.torso_draped(z_lp, ease_x=0.012 * s, ease_front=0.009 * s, ease_back=0.015 * s, waist_fill=0.03)
            ring = []
            for iu in range(4):
                fu = iu / 3.0
                az = math.radians(az_deg + (-3.2 + 6.4 * fu))
                xp, yp = body.eval_torso_xy(az, yf_lp, yb_lp, rx_lp)
                ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_lp)), off_lp))
            lp_rings.append(ring)
        lp_obj = build_loft_mesh(
            f"{out_stem}_BeltLoop_{li}", lp_rings, ZONE_BELT_LOOP, outfit_col, mat,
            bone_names, w_hips_only, closed_u=False, taper_val=0.45,
        )
        transfer_weights_from_target(lp_obj, bottoms_obj, bone_names)

    # -------------------------------------------------------------------------
    # 9. Green-Striped Cream Crew Socks (-1.4 cm Tuck) & Preppy Court Sneakers!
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

        # Crew socks tucked -1.4 cm inside sneaker collar (`100% Foot`) rising cleanly to lower calf!
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.168 * s) * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - 0.004 * s, yb_l + 0.004 * s, rx_l + 0.004 * s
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
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
        )

        # Preppy Cream/Khaki Low-Top Court Sneakers (100% Foot)
        k_sh = 1.05 if is_male else 0.98
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.130 * s * k_sh, 0.045 * s * k_sh, 0.00),
            (0.010 * s, 0.052 * s * k_sh, 0.148 * s * k_sh, 0.052 * s * k_sh, 0.10),
            (0.026 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.28),
            (0.042 * s, 0.051 * s * k_sh, 0.136 * s * k_sh, 0.052 * s * k_sh, 0.46),
            (0.058 * s, 0.047 * s * k_sh, 0.102 * s * k_sh, 0.049 * s * k_sh, 0.68),
            (0.076 * s, 0.044 * s * k_sh, 0.068 * s * k_sh, 0.047 * s * k_sh, 0.86),
            (0.089 * s, 0.040 * s * k_sh, 0.052 * s * k_sh, 0.042 * s * k_sh, 1.00),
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
    # 10. Built-In Phase 2 Quantitative Audits (Symmetry, Clearance, Neck Cap, 0 Collar Intrusion!)
    # -------------------------------------------------------------------------
    limb_pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    bone_vert_counts: dict[str, int] = {bn: 0 for bn in bone_names}
    for obj in outfit_col.objects:
        if obj.type != "MESH" or obj.name == f"{out_stem}_BaseSkin":
            continue
        vgn = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 0.05:
                    bn = vgn.get(g.group)
                    if bn in bone_vert_counts:
                        bone_vert_counts[bn] += 1

    symmetry_report = {}
    for lb, rb in limb_pairs:
        lc, rc = bone_vert_counts[lb], bone_vert_counts[rb]
        symmetry_report[f"{lb}/{rb}"] = [lc, rc]
        if lc == 0 or lc != rc:
            raise RuntimeError(f"{out_stem}: Limb weight symmetry mismatch: {lb}={lc}, {rb}={rc}")

    ribcage_rx = body.torso_bounds(chest_z + 0.04 * s)[2]
    if ribcage_rx >= abs(p_sh_l.x):
        raise RuntimeError(f"{out_stem}: Ribcage rx ({ribcage_rx:.4f}) >= LeftArm.x ({abs(p_sh_l.x):.4f})")

    neck_obj = bpy.data.objects[f"{out_stem}_NeckSkin"]
    h_idx = neck_obj.vertex_groups["Head"].index
    neck_max_head = max(
        (g.weight for v in neck_obj.data.vertices for g in v.groups if g.group == h_idx),
        default=0.0,
    )
    if neck_max_head > 0.885:
        raise RuntimeError(f"{out_stem}: NeckSkin max Head weight {neck_max_head:.4f} exceeds 0.88 cap!")

    collar_intruding = 0
    collar_z_check = sh_z + 0.002 * s
    for v in polo_obj.data.vertices:
        if v.co.z >= collar_z_check and math.hypot(v.co.x, v.co.y) < collar_rx_inner:
            collar_intruding += 1
    if collar_intruding > 0:
        raise RuntimeError(f"{out_stem}: {collar_intruding} PoloWhole vertices intrude inside collar inner stand!")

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
        "symmetry": symmetry_report,
        "ribcageRx": round(ribcage_rx, 4),
        "leftArmX": round(abs(p_sh_l.x), 4),
        "neckMaxHead": round(neck_max_head, 4),
        "collarIntrudingVerts": collar_intruding,
        "preservedFingerBones": preserved_finger_bones,
        "wristRadius": [round(wr_r_lat, 4), round(wr_r_fwd, 4)],
    }


def main() -> None:
    results = [
        build_polo_shorts_body("woman", "polo-shorts"),
        build_polo_shorts_body("man", "polo-shorts-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "polo-shorts", "built": results}))


if __name__ == "__main__":
    main()
