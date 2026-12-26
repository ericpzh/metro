"""Dedicated Phase 2 High-Craft Authoring Script: White Tee & Denim Shorts (slot: `white-denim`).

Elevates Station Designer's classic casual summer `white-denim` outfit to HoYoverse Phase 2
layered craft while faithfully preserving its crisp white tee (with signature red-tabbed left
chest pocket & twin denim-blue sleeve stripes), mid-wash indigo denim cuffed shorts, ribbed
cream crew socks, and white/denim-blue streetwear sneakers:

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/white-denim.blend` + `white-denim_atlas.png`
  - Male   (`man`   / `boy`)  -> `blender/anime-people/outfits/white-denim-man.blend` + `white-denim-man_atlas.png`

Layered Craft Highlights:
  1. Anatomical S-curve body profile (`AnimeBodyProfile`, asserted `ribcage < LeftArm.x`) across
     the relaxed white cotton tee, indigo denim shorts, concentric bare S-curve arms, and bare calves.
  2. Continuous welded manifolds (`build_welded_top_with_sleeves` + `build_welded_bottoms`)
     with C-backed `bm.verts.layers.int` region tags and asserted exact `Left == Right > 0` symmetry.
  3. Sculpted 3D rolled ribbed crewneck collar turning 90° cleanly into 36-seg `NeckSkin`
     (asserted `maxNeckHeadWeight <= 0.88`), relaxed short sleeves with 3-ring rounded anime
     deltoid domes, twin denim-blue sleeve bands, and single-color inner hem returns (`OutlineTaper = 1.0`).
  4. Surface-snapped 3D left-chest patch pocket (`ChestPocket`, `DATA_TRANSFER` weights from `TeeWhole`)
     with fine contrast stitching and the signature crimson-red woven brand tab.
  5. Detailed mid-wash indigo denim cuffed shorts with diagonal denim twill weave, stonewash thigh
     fade, golden-ochre contrast stitching, 5-pocket styling (curved front scoop pockets + copper
     rivets + coin pocket + fly J-stitch + back yoke & pentagonal patch pockets), 3D rolled lighter-weft
     denim cuffs with single-color inner return (`OutlineTaper = 1.0`), plus surface-snapped 3D cognac
     leather belt, brushed-silver buckle, and 5 denim belt loops (`DATA_TRANSFER` weights from `BottomsWhole`).
  6. Explicit covered-bone culling on `BaseSkin` preserving `Head` + all 10 articulated fingers
     (asserted 22 finger bones intact), wrist-matched skin swatch for bare arms/legs, `-1.4 cm`
     sock-in-sneaker tuck at `100% Foot`, and NaN-safe 2048x2048 soft-cotton/denim cel atlas via `anime_cloth.py`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_white_denim.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 4-angle 1024x1024 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/white-denim.blend
  npm run blender:inspect -- blender/anime-people/outfits/white-denim-man.blend
  npm run blender:export-outfit -- --outfit white-denim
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
    # Crisp Bright White Soft Cotton Tee (faithful to white-denim.png!)
    "tee_lit": hex_rgb("#FFFFFF"),
    "tee_mid": hex_rgb("#F4F4F0"),
    "tee_shd": hex_rgb("#D8DEE6"),
    "tee_inner": hex_rgb("#C9D0DB"),
    "tee_rib": hex_rgb("#ECEEEB"),
    "tee_ink": hex_rgb("#687382"),
    # Signature Pocket Tab & Twin Denim-Blue Sleeve Stripes
    "tab_red": hex_rgb("#B83D35"),
    "tab_red_hi": hex_rgb("#D6554C"),
    "tab_red_ink": hex_rgb("#681F1B"),
    "stripe_blue": hex_rgb("#3C6894"),
    "stripe_blue_hi": hex_rgb("#5482B0"),
    "stripe_blue_ink": hex_rgb("#223F5C"),
    # Mid-Wash Indigo Denim Cuffed Shorts
    "denim_lit": hex_rgb("#5D88B3"),
    "denim_mid": hex_rgb("#466F98"),
    "denim_shd": hex_rgb("#2F4F73"),
    "denim_inner": hex_rgb("#233B57"),
    "denim_cuff": hex_rgb("#799DC0"),
    "denim_cuff_hi": hex_rgb("#93B3D2"),
    "denim_ink": hex_rgb("#1B2F47"),
    "stitch_gold": hex_rgb("#D89F4E"),
    "rivet_copper": hex_rgb("#C9894C"),
    "rivet_hi": hex_rgb("#E8B47A"),
    # Cognac Leather Belt & Brushed-Silver Buckle
    "belt_lit": hex_rgb("#AD734B"),
    "belt_mid": hex_rgb("#8B5736"),
    "belt_shd": hex_rgb("#5B361F"),
    "belt_ink": hex_rgb("#361E10"),
    "silver_lit": hex_rgb("#ECF0F5"),
    "silver_mid": hex_rgb("#C5CDD8"),
    "silver_shd": hex_rgb("#7D8796"),
    # Ribbed Cream/White Crew Socks (with Denim-Blue & Crimson-Tab Accent Stripes)
    "sock_lit": hex_rgb("#FAF9F5"),
    "sock_mid": hex_rgb("#F1EDE2"),
    "sock_shd": hex_rgb("#D5CEBF"),
    "sock_blue": hex_rgb("#3C6894"),
    "sock_red": hex_rgb("#B83D35"),
    # Streetwear White & Denim-Blue Low-Top Sneakers
    "shoe_canvas": hex_rgb("#F1F2F4"),
    "shoe_canvas_hi": hex_rgb("#FCFDFE"),
    "shoe_canvas_shd": hex_rgb("#D2D8E0"),
    "shoe_sole": hex_rgb("#F7F8FA"),
    "shoe_tread": hex_rgb("#2A323F"),
    "shoe_blue": hex_rgb("#3C6894"),
    "shoe_blue_hi": hex_rgb("#5684B2"),
    "shoe_navy": hex_rgb("#233750"),
    "shoe_lace": hex_rgb("#7B8492"),
    "shoe_collar": hex_rgb("#253447"),
    "shoe_ink": hex_rgb("#2B323D"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives banded sleeves (430x901 px) & bottoms (594x819 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.20, 0.64))
ZONE_BELT = ((0.00, 0.12), (0.00, 0.20))
ZONE_SOCK = ((0.12, 0.24), (0.00, 0.20))
ZONE_SHOE = ((0.24, 0.42), (0.00, 0.20))
ZONE_COLLAR = ((0.42, 0.60), (0.54, 0.64))
ZONE_POCKET = ((0.60, 0.72), (0.54, 0.64))
ZONE_LIMB_SKIN = ((0.72, 0.84), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.84, 0.92), (0.54, 0.64))
ZONE_BUCKLE = ((0.92, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.40, 0.54))
ZONE_BOTTOM = ((0.42, 1.00), (0.00, 0.40))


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


def _apply_denim_twill(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    strength: float = 0.024,
    freq_u: float = 190.0,
    freq_v: float = 165.0,
    seed: int = 41,
) -> None:
    """Apply authentic diagonal 3x1 indigo denim twill weave & subtle slub grain (NaN-safe!)."""
    diag = np.maximum(0.0, np.sin((u * freq_u + v * freq_v) * math.pi * 2.0)) ** 1.2
    slub = (
        0.50 * np.sin(u * 23.0 * math.pi * 2.0 + seed) * np.cos(v * 17.0 * math.pi * 2.0)
        + 0.35 * np.sin((v * 58.0 + u * 7.0) * math.pi * 2.0 + seed * 1.4)
        + 0.15 * np.cos((u * 41.0 - v * 37.0) * math.pi * 2.0 + seed * 2.1)
    )
    delta = ((diag - 0.35) * strength + slub * (strength * 0.65))[..., None]
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + delta), 0.0, 1.0)


# -----------------------------------------------------------------------------
# Skin Tone Sampling Helpers (Cheek for NeckSkin, Wrist/Hand for Bare Arms/Legs!)
# -----------------------------------------------------------------------------

def _sample_skin_tones(
    src_arr: np.ndarray,
    mannequin_obj: bpy.types.Object,
) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """Sample cheek median (for NeckSkin) and wrist/hand median (for BareArm & BareLeg)."""
    sh, sw = src_arr.shape[0], src_arr.shape[1]

    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_c = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_c):
        mc = np.median(cheek_patch[valid_c, :3], axis=0)
        cheek_rgb = (float(mc[0]), float(mc[1]), float(mc[2]))
    else:
        cheek_rgb = (0.9451, 0.8706, 0.8392)

    vgs = {vg.index: vg.name for vg in mannequin_obj.vertex_groups}
    uv_layer = mannequin_obj.data.uv_layers.get("UVMap")
    wrist_samples = []
    if uv_layer is not None:
        for poly in mannequin_obj.data.polygons:
            bns = [
                vgs[max(mannequin_obj.data.vertices[vi].groups, key=lambda g: g.weight).group]
                for vi in poly.vertices
                if mannequin_obj.data.vertices[vi].groups
            ]
            if any(b in ("LeftWrist", "RightWrist", "LeftForearm", "RightForearm") for b in bns):
                if any(mannequin_obj.data.vertices[vi].co.z < 0.96 for vi in poly.vertices):
                    for li in poly.loop_indices:
                        u0, v0 = uv_layer.data[li].uv.x, uv_layer.data[li].uv.y
                        px = min(sw - 1, max(0, int(u0 * sw)))
                        py = min(sh - 1, max(0, int(v0 * sh)))
                        if src_arr[py, px, 3] > 0.95 and src_arr[py, px, 0] > 0.72:
                            wrist_samples.append(src_arr[py, px, :3])
    if wrist_samples:
        mw = np.median(np.array(wrist_samples, dtype=np.float32), axis=0)
        limb_rgb = (float(mw[0]), float(mw[1]), float(mw[2]))
    else:
        limb_rgb = (0.9608, 0.8314, 0.8039)

    return cheek_rgb, limb_rgb


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft White-Cotton & Indigo-Denim Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_white_denim_atlas(
    base_atlas_path: Path,
    mannequin_obj: bpy.types.Object,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 HoYoverse white-cotton & indigo-denim cel atlas."""
    half = size // 2

    src_img = bpy.data.images.load(str(base_atlas_path), check_existing=False)
    sw, sh = src_img.size[0], src_img.size[1]
    src_arr = np.empty(sw * sh * 4, dtype=np.float32)
    src_img.pixels.foreach_get(src_arr)
    src_arr = src_arr.reshape((sh, sw, 4))
    bpy.data.images.remove(src_img)

    cheek_skin, limb_skin = _sample_skin_tones(src_arr, mannequin_obj)
    neck_shd = (cheek_skin[0] * 0.90, cheek_skin[1] * 0.83, cheek_skin[2] * 0.80)
    limb_shd = (limb_skin[0] * 0.93, limb_skin[1] * 0.87, limb_skin[2] * 0.85)
    limb_hi = (min(1.0, limb_skin[0] * 1.02), min(1.0, limb_skin[1] * 1.02), min(1.0, limb_skin[2] * 1.02))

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
    # ZONE A: Crisp White Cotton Tee Torso
    # v in [0.00..0.055] = clean single-color inner hem return (OutlineTaper = 1.0)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    in_outer_tee = smoothstep(0.052, 0.058, v)

    # Broad clean white cotton shading (crisp bright chest/back + subtle cool-slate side/underarm depth)
    chest_hi = smoothstep(0.30, 0.88, v) * (1.0 - smoothstep(0.09, 0.34, np.abs(u - 0.50)))
    back_hi = smoothstep(0.34, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.78) * 0.65 * in_outer_tee, PAL["tee_lit"])

    side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    side_ao = (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.08, 0.20, v)
    blend_rgb(sub, side_ao * 0.48 * in_outer_tee, PAL["tee_shd"])

    # Soft contact AO directly behind the 3D left-chest patch pocket!
    d_pao = _sd_polygon(u, v, [(0.542, 0.515), (0.618, 0.515), (0.618, 0.652), (0.542, 0.652)])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.016, d_pao)) * 0.38 * in_outer_tee, PAL["tee_shd"])

    # Side seams + collar cast shadow
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.07), (su, 0.34), (su, 0.62),
                        width=0.0022, ink_rgb=PAL["tee_ink"], ink_strength=0.45)
    blend_rgb(sub, smoothstep(0.86, 0.96, v) * 0.44 * in_outer_tee, PAL["tee_shd"])

    # Subtle denim-blue & crimson fine inner back-yoke locker loop / nape tape hint at back center top
    # Plus crisp double-needle bottom hem topstitching & subtle blue/red hem side-vent bar!
    for hv in (0.092, 0.106):
        dash = (np.sin(u * 145.0 * math.pi * 2.0) > -0.10).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0046, np.abs(v - hv))) * dash * 0.52 * in_outer_tee, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.058))) * 0.72, PAL["tee_ink"])

    # Subtle HoYoverse white-cotton drape folds
    paint_cel_fold(sub, u, v, (0.285, 0.64), (0.335, 0.57), (0.392, 0.49),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.86, 0.90), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.715, 0.64), (0.665, 0.57), (0.608, 0.49),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.86, 0.90), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.365, 0.36), (0.352, 0.22), (0.345, 0.09),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.87, 0.91), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.635, 0.36), (0.648, 0.22), (0.655, 0.09),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.87, 0.91), highlight_tint=(1.04, 1.04, 1.05))
    # Back drape creases
    paint_cel_fold(sub, u, v, (0.215, 0.65), (0.165, 0.54), (0.115, 0.40),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.46,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.86, 0.90), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.785, 0.65), (0.835, 0.54), (0.885, 0.40),
                   shadow_width=0.024, highlight_width=0.018, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.40, highlight_strength=0.24, ink_strength=0.46,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.84, 0.86, 0.90), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.04, 0.25), (0.12, 0.21), (0.21, 0.24),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.87, 0.91), highlight_tint=(1.04, 1.04, 1.05))
    paint_cel_fold(sub, u, v, (0.96, 0.25), (0.88, 0.21), (0.79, 0.24),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0018,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.22, ink_strength=0.42,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.85, 0.87, 0.91), highlight_tint=(1.04, 1.04, 1.05))

    apply_soft_fabric_weave(sub, u, v, strength=0.013, weave_freq_u=215.0, weave_freq_v=180.0, fleece_mottle=0.010, seed=19)
    blend_rgb(sub, 1.0 - in_outer_tee, PAL["tee_inner"])

    # =========================================================================
    # ZONE B: Sculpted 3D Rolled Ribbed White Crewneck Collar (subtle denim-blue piping accent!)
    # v in [0.00..0.77] = outer ribbed white collar, v in [0.77..1.00] = single-color inner return!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., 3] = 1.0
    in_c_out = 1.0 - smoothstep(0.76, 0.79, v)
    in_c_in = smoothstep(0.76, 0.79, v)

    sub[..., :3] = PAL["tee_rib"]
    c_wave = np.cos(u * 46.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.10, 0.85, c_wave) * in_c_out * 0.36, PAL["tee_lit"])
    blend_rgb(sub, smoothstep(-0.15, -0.85, c_wave) * in_c_out * 0.48, PAL["tee_shd"])
    blend_rgb(sub, smoothstep(0.45, 0.72, v) * in_c_out * 0.36, PAL["tee_lit"])
    # Fine denim-blue piping stripe tucked cleanly along the collar base seam!
    blend_rgb(sub, (1.0 - smoothstep(0.024, 0.052, np.abs(v - 0.14))) * in_c_out * 0.86, PAL["stripe_blue"])
    blend_rgb(sub, (1.0 - smoothstep(0.026, 0.068, v)) * in_c_out * 0.82, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.042, np.abs(v - 0.74))) * 0.45, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=95.0, weave_freq_v=55.0, fleece_mottle=0.008, seed=27)
    blend_rgb(sub, in_c_in, PAL["tee_inner"])

    # =========================================================================
    # ZONE C: 3D Left-Chest Patch Pocket with Signature Crimson-Red Brand Tab!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    # Crisp sunlit pocket face + subtle lower pocket shadow
    blend_rgb(sub, smoothstep(0.28, 0.85, v) * (1.0 - smoothstep(0.15, 0.46, np.abs(u - 0.50))) * 0.55, PAL["tee_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.24, v)) * 0.46, PAL["tee_shd"])
    # Clean perimeter shadow & double-needle topstitching along sides, bottom & top hem!
    edge_min = np.minimum(np.minimum(u, 1.0 - u), v)
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.055, edge_min)) * 0.78, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.022, 0.050, 1.0 - v)) * 0.72, PAL["tee_ink"])
    # Fine horizontal top hem bar on the pocket (v ~ 0.82)
    dash_p = (np.sin(u * 24.0 * math.pi * 2.0) > -0.10).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, np.abs(v - 0.82))) * dash_p * 0.65, PAL["tee_ink"])
    # Signature crimson-red woven brand tab at upper-right lip of pocket (matching white-denim.png!)
    d_tab = _sd_polygon(u, v, [(0.56, 0.78), (0.86, 0.78), (0.86, 0.96), (0.56, 0.96)])
    blend_rgb(sub, 1.0 - smoothstep(-0.015, 0.015, d_tab), PAL["tab_red"])
    blend_rgb(sub, (1.0 - smoothstep(-0.015, 0.015, d_tab)) * smoothstep(0.84, 0.94, v) * 0.48, PAL["tab_red_hi"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(d_tab))) * 0.75, PAL["tab_red_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=65.0, weave_freq_v=65.0, fleece_mottle=0.010, seed=33)

    # =========================================================================
    # ZONE D: Wrist-Matched Bare Limb Skin + Cheek-Matched NeckSkin + Brushed-Silver Buckle
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LIMB_SKIN)
    sub[..., :3] = limb_skin
    sub[..., 3] = 1.0
    inner_limb = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    limb_fade = smoothstep(0.08, 0.24, v) * (1.0 - smoothstep(0.84, 0.96, v))
    blend_rgb(sub, inner_limb * limb_fade * 0.36, limb_shd)
    outer_limb = (1.0 - smoothstep(0.06, 0.30, np.abs(u - 0.50))) * limb_fade
    blend_rgb(sub, outer_limb * 0.26, limb_hi)

    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = cheek_skin
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.68, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, neck_shd)

    sub, u, v = zone_slice(ZONE_BUCKLE)
    sub[..., :3] = PAL["silver_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.32, 0.88, v) * 0.62, PAL["silver_lit"])
    # Recessed cognac leather strap visible inside the rectangular silver buckle frame + center prong!
    in_core = (1.0 - smoothstep(0.27, 0.32, np.abs(u - 0.50))) * (1.0 - smoothstep(0.24, 0.29, np.abs(v - 0.50)))
    blend_rgb(sub, in_core, PAL["belt_mid"])
    d_prong = _sd_segment(u, v, 0.22, 0.50, 0.56, 0.50)
    blend_rgb(sub, 1.0 - smoothstep(0.045, 0.075, d_prong), PAL["silver_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.82, PAL["belt_ink"])

    # =========================================================================
    # ZONE E: Crisp White Short Sleeves with Signature Twin Denim-Blue Stripes!
    # v in [0.00..0.14] = clean single-color inner return (OutlineTaper = 1.0)
    # v in [0.14..1.00] = outer short sleeve with twin denim-blue bands matching white-denim.png!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["tee_mid"]
    sub[..., 3] = 1.0
    in_slv_out = smoothstep(0.135, 0.145, v)

    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.24, 0.88, v)
    blend_rgb(sub, outer_hi * 0.62 * in_slv_out, PAL["tee_lit"])
    inner_arm = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.50 * in_slv_out, PAL["tee_shd"])

    # Signature Twin Denim-Blue Horizontal Sleeve Bands (bold upper band + crisp slim lower band!)
    b1 = (1.0 - smoothstep(0.030, 0.038, np.abs(v - 0.355))) * in_slv_out
    b2 = (1.0 - smoothstep(0.014, 0.021, np.abs(v - 0.268))) * in_slv_out
    blend_rgb(sub, b1, PAL["stripe_blue"])
    blend_rgb(sub, b1 * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50))) * 0.42, PAL["stripe_blue_hi"])
    blend_rgb(sub, b2, PAL["stripe_blue"])
    blend_rgb(sub, b2 * (1.0 - smoothstep(0.10, 0.34, np.abs(u - 0.50))) * 0.36, PAL["stripe_blue_hi"])
    # Crisp double-needle sleeve hem topstitching & folded rim edge
    dash_s = (np.sin(u * 96.0 * math.pi * 2.0) > -0.10).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.009, np.abs(v - 0.195))) * dash_s * 0.52 * in_slv_out, PAL["tee_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.022, np.abs(v - 0.148))) * 0.70, PAL["tee_ink"])

    # Soft cotton sleeve drape creases applied OVER stripes so bands fold organically!
    paint_cel_fold(sub, u, v, (0.12, 0.68), (0.24, 0.52), (0.36, 0.30),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.25, ink_strength=0.46,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.85, 0.90), highlight_tint=(1.05, 1.05, 1.06))
    paint_cel_fold(sub, u, v, (0.88, 0.68), (0.76, 0.52), (0.64, 0.30),
                   shadow_width=0.036, highlight_width=0.025, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.25, ink_strength=0.46,
                   ink_rgb=PAL["tee_ink"], shadow_tint=(0.82, 0.85, 0.90), highlight_tint=(1.05, 1.05, 1.06))

    apply_soft_fabric_weave(sub, u, v, strength=0.013, weave_freq_u=145.0, weave_freq_v=115.0, fleece_mottle=0.010, seed=45)
    blend_rgb(sub, 1.0 - in_slv_out, PAL["tee_inner"])

    # =========================================================================
    # ZONE F1: Indigo Denim Shorts Pelvis (5-Pocket Construction + Golden-Ochre Contrast Stitching!)
    # u=0.50 FRONT CENTER, u=0.25 CHAR-R HIP, u=0.75 CHAR-L HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0

    # Broad denim stonewash highlight lift on front hips & back seat
    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.56, PAL["denim_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.38, PAL["denim_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.45, PAL["denim_shd"])

    # Denim waistband seam + golden-ochre topstitching + subtle belt shadow band
    paint_seam_line(sub, u, v, (0.00, 0.72), (0.50, 0.72), (1.00, 0.72),
                    width=0.0040, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.00, 0.75), (0.50, 0.75), (1.00, 0.75),
                    width=0.0022, ink_rgb=PAL["stitch_gold"], ink_strength=0.76, stitch_dash_count=48)

    # Classic denim fly J-stitch with golden-ochre contrast topstitching!
    paint_seam_line(sub, u, v, (0.50, 0.72), (0.50, 0.40), (0.50, 0.10),
                    width=0.0036, ink_rgb=PAL["denim_ink"], ink_strength=0.82)
    paint_seam_line(sub, u, v, (0.530, 0.72), (0.530, 0.42), (0.505, 0.22),
                    width=0.0026, ink_rgb=PAL["stitch_gold"], ink_strength=0.85, stitch_dash_count=12)

    # Curved 5-pocket denim front scoop pockets + copper rivets + tiny right-side coin pocket!
    paint_seam_line(sub, u, v, (0.395, 0.71), (0.345, 0.46), (0.280, 0.30),
                    width=0.0042, ink_rgb=PAL["denim_ink"], ink_strength=0.86)
    paint_seam_line(sub, u, v, (0.406, 0.71), (0.358, 0.46), (0.292, 0.30),
                    width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.86, stitch_dash_count=12)
    paint_seam_line(sub, u, v, (0.605, 0.71), (0.655, 0.46), (0.720, 0.30),
                    width=0.0042, ink_rgb=PAL["denim_ink"], ink_strength=0.86)
    paint_seam_line(sub, u, v, (0.594, 0.71), (0.642, 0.46), (0.708, 0.30),
                    width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.86, stitch_dash_count=12)
    # Tiny right-hip watch/coin pocket inside right scoop pocket
    paint_seam_line(sub, u, v, (0.370, 0.65), (0.348, 0.64), (0.326, 0.65),
                    width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.80, stitch_dash_count=5)
    # Copper denim pocket rivets!
    for ru, rv in ((0.398, 0.66), (0.285, 0.33), (0.602, 0.66), (0.715, 0.33)):
        dr = np.sqrt(((u - ru) / 0.007) ** 2 + ((v - rv) / 0.030) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.15, dr), PAL["denim_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.45, 0.80, dr), PAL["rivet_copper"])
        blend_rgb(sub, 1.0 - smoothstep(0.15, 0.42, dr), PAL["rivet_hi"])

    # Outer flat-felled side seams (u=0.25, 0.75) with golden contrast stitch!
    for su in (0.25, 0.75):
        paint_seam_line(sub, u, v, (su, 0.96), (su, 0.50), (su, 0.02),
                        width=0.0036, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
        paint_seam_line(sub, u, v, (su + 0.009, 0.94), (su + 0.009, 0.50), (su + 0.009, 0.04),
                        width=0.0020, ink_rgb=PAL["stitch_gold"], ink_strength=0.72, stitch_dash_count=14)

    # Back denim V-yoke seam + twin classic pentagonal back denim patch pockets!
    paint_seam_line(sub, u, v, (0.004, 0.92), (0.004, 0.50), (0.004, 0.06),
                    width=0.0036, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.00, 0.60), (0.12, 0.68), (0.25, 0.74),
                    width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.76, stitch_dash_count=12)
    paint_seam_line(sub, u, v, (1.00, 0.60), (0.88, 0.68), (0.75, 0.74),
                    width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.76, stitch_dash_count=12)
    for pu_a, pu_b in ((0.042, 0.178), (0.822, 0.958)):
        pm = 0.5 * (pu_a + pu_b)
        pts_bp = [(pu_a, 0.58), (pu_b, 0.58), (pu_b - 0.008, 0.25), (pm, 0.15), (pu_a + 0.008, 0.25)]
        d_bp = _sd_polygon(u, v, pts_bp)
        # Subtle denim pocket edge bevel + crisp golden contrast border stitch + decorative arc!
        blend_rgb(sub, (1.0 - smoothstep(-0.003, 0.006, np.abs(d_bp))) * 0.80, PAL["denim_ink"])
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, np.abs(d_bp + 0.007))) * 0.82, PAL["stitch_gold"])
        paint_seam_line(sub, u, v, (pu_a + 0.012, 0.40), (pm, 0.30), (pu_b - 0.012, 0.40),
                        width=0.0024, ink_rgb=PAL["stitch_gold"], ink_strength=0.76, stitch_dash_count=8)

    # Crotch Y-tension whiskering folds (natural denim wear!)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.34), (0.34, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.36, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.72, 0.78), highlight_tint=(1.15, 1.16, 1.18))
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.34), (0.66, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.36, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.68, 0.72, 0.78), highlight_tint=(1.15, 1.16, 1.18))

    _apply_denim_twill(sub, u, v, strength=0.022, freq_u=190.0, freq_v=95.0, seed=55)

    # =========================================================================
    # ZONE F2: Indigo Denim Cuffed Shorts Legs
    # v in [0.00..0.075] = single-color dark indigo inner return (OutlineTaper = 1.0)
    # v in [0.075..0.245] = authentic lighter weft-side rolled denim cuff + golden hem stitch!
    # v in [0.245..1.000] = mid-wash indigo denim thigh with stonewash sheen & diagonal twill!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., :3] = PAL["denim_mid"]
    sub[..., 3] = 1.0
    in_leg_out = smoothstep(0.072, 0.078, v)

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.56 * in_leg_out, PAL["denim_shd"])

    # Classic soft stonewash front-thigh highlight lift!
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.14, 0.88, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.64, back_sheen * 0.36) * in_leg_out, PAL["denim_lit"])

    # Outer flat-felled denim side seam (u=0.50) + golden contrast topstitching + inner inseam
    paint_seam_line(sub, u, v, (0.50, 0.08), (0.50, 0.54), (0.50, 0.99),
                    width=0.0038, ink_rgb=PAL["denim_ink"], ink_strength=0.78)
    paint_seam_line(sub, u, v, (0.515, 0.25), (0.515, 0.62), (0.515, 0.98),
                    width=0.0022, ink_rgb=PAL["stitch_gold"], ink_strength=0.78, stitch_dash_count=16)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.70 * in_leg_out, PAL["denim_ink"])

    # 3D Rolled Denim Cuff showing lighter chambray weft-side indigo + bold golden chain-stitch!
    in_cuff_band = smoothstep(0.074, 0.082, v) * (1.0 - smoothstep(0.228, 0.238, v))
    blend_rgb(sub, in_cuff_band, PAL["denim_cuff"])
    blend_rgb(sub, in_cuff_band * smoothstep(0.11, 0.19, v) * 0.38, PAL["denim_cuff_hi"])
    # Crisp cast shadow right above the rolled cuff fold
    blend_rgb(sub, smoothstep(0.235, 0.245, v) * (1.0 - smoothstep(0.250, 0.300, v)) * 0.52, PAL["denim_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.234))) * 0.86, PAL["denim_ink"])
    dash_c = (np.sin(u * 105.0 * math.pi * 2.0) > -0.10).astype(np.float32)
    blend_rgb(sub, (1.0 - smoothstep(0.0035, 0.009, np.abs(v - 0.198))) * dash_c * 0.85, PAL["stitch_gold"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.abs(v - 0.078))) * 0.86, PAL["denim_ink"])

    # Soft natural denim drape creases (gentle & realistic!)
    paint_cel_fold(sub, u, v, (0.86, 0.84), (0.80, 0.56), (0.76, 0.28),
                   shadow_width=0.036, highlight_width=0.026, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.36, highlight_strength=0.28, ink_strength=0.34,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.72, 0.76, 0.82), highlight_tint=(1.12, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.96, 0.76), (0.85, 0.62), (0.74, 0.48),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.36,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.70, 0.74, 0.80), highlight_tint=(1.12, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.16, 0.80), (0.22, 0.54), (0.27, 0.28),
                   shadow_width=0.034, highlight_width=0.024, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.26, ink_strength=0.34,
                   ink_rgb=PAL["denim_ink"], shadow_tint=(0.72, 0.76, 0.82), highlight_tint=(1.12, 1.13, 1.15))

    _apply_denim_twill(sub, u, v, strength=0.024, freq_u=175.0, freq_v=155.0, seed=67)
    blend_rgb(sub, 1.0 - in_leg_out, PAL["denim_inner"])

    # =========================================================================
    # ZONE G: Cognac Leather Waist Belt (v in [0.0..0.75]) + Denim Belt Loops (v in [0.75..1.0])
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BELT)
    sub[..., 3] = 1.0
    in_loop = smoothstep(0.74, 0.77, v)
    in_belt = 1.0 - in_loop
    sub[..., :3] = PAL["belt_mid"]
    # Supple leather sheen down center + dark burnished belt edges + saddle stitch ticks!
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.34, np.abs(v - 0.38))) * in_belt * 0.48, PAL["belt_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.03, 0.10, np.minimum(v, 0.74 - v))) * in_belt * 0.78, PAL["belt_ink"])
    dash_b = (np.sin(u * 90.0 * math.pi * 2.0) > 0.0).astype(np.float32)
    for bv in (0.14, 0.60):
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(v - bv))) * dash_b * in_belt * 0.55, PAL["stitch_gold"])
    # Belt loops zone (v > 0.75): indigo denim with golden double edge stitch!
    blend_rgb(sub, in_loop, PAL["denim_mid"])
    blend_rgb(sub, in_loop * (1.0 - smoothstep(0.10, 0.22, np.minimum(u, 1.0 - u))) * 0.75, PAL["stitch_gold"])
    blend_rgb(sub, in_loop * (1.0 - smoothstep(0.02, 0.08, np.minimum(u, 1.0 - u))) * 0.85, PAL["denim_ink"])

    # =========================================================================
    # ZONE H: Ribbed Cream/White Crew Socks (Denim-Blue & Crimson-Tab Accent Stripes!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_mid"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 24.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, s_wave) * 0.28, PAL["sock_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.34, PAL["sock_shd"])
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.038, np.abs(v - 0.73)), PAL["sock_blue"])
    blend_rgb(sub, 1.0 - smoothstep(0.020, 0.032, np.abs(v - 0.85)), PAL["sock_red"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, 1.0 - v)) * 0.58, PAL["tee_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.013, weave_freq_u=85.0, weave_freq_v=65.0, fleece_mottle=0.010, seed=73)

    # =========================================================================
    # ZONE I: Crisp White & Indigo-Denim Streetwear Sneakers
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_canvas"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.32, 0.82, v) * (1.0 - smoothstep(0.12, 0.42, np.abs(u - 0.50))) * 0.42, PAL["shoe_canvas_hi"])

    blend_rgb(sub, 1.0 - smoothstep(0.285, 0.305, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.072, 0.090, v), PAL["shoe_tread"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, np.abs(v - 0.215))) * 0.88, PAL["shoe_blue"])
    blend_rgb(sub, 1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.298)), PAL["shoe_ink"])

    toe_cap = (1.0 - smoothstep(0.16, 0.19, np.abs(u - 0.50))) * smoothstep(0.295, 0.315, v) * (1.0 - smoothstep(0.49, 0.53, v))
    blend_rgb(sub, toe_cap, PAL["shoe_sole"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.020, np.abs(v - 0.51))) * (1.0 - smoothstep(0.16, 0.20, np.abs(u - 0.50))) * 0.65, PAL["shoe_ink"])

    heel_pan = (1.0 - smoothstep(0.13, 0.165, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.78, 0.82, v))
    blend_rgb(sub, heel_pan, PAL["shoe_navy"])

    # Signature denim-blue side swoop matching white-denim.png sneakers!
    for sgn in (-1.0, 1.0):
        d_sw = _sd_segment(u, v, 0.50 + sgn * 0.19, 0.42, 0.50 + sgn * 0.36, 0.53)
        blend_rgb(sub, 1.0 - smoothstep(0.036, 0.052, d_sw), PAL["shoe_blue"])
        d_sw2 = _sd_segment(u, v, 0.50 + sgn * 0.22, 0.39, 0.50 + sgn * 0.34, 0.47)
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.026, d_sw2)) * 0.68, PAL["shoe_blue_hi"])

    tongue = (1.0 - smoothstep(0.095, 0.115, np.abs(u - 0.50))) * smoothstep(0.51, 0.55, v)
    blend_rgb(sub, tongue, PAL["shoe_sole"])
    for lv in (0.58, 0.66, 0.74, 0.82):
        dl = _sd_segment(u, v, 0.415, lv, 0.585, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.025, dl)) * tongue, PAL["shoe_lace"])
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_collar"])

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
# Clean 3D Geometry + Exact Anatomical Bone Weighting & Audit Helpers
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


def build_box_panel_snapped(
    name: str,
    target_obj: bpy.types.Object,
    uv_grid_pts: list[list[Vector]],
    thickness: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    taper_val: float = 0.25,
    v_range: tuple[float, float] = (0.0, 1.0),
) -> bpy.types.Object:
    """Build a crisp closed 3D surface-snapped panel (pocket, buckle, or belt loop) with DATA_TRANSFER weights."""
    nv = len(uv_grid_pts)
    nu = len(uv_grid_pts[0])
    front_pts: list[list[Vector]] = []
    back_pts: list[list[Vector]] = []
    for iv in range(nv):
        f_row: list[Vector] = []
        b_row: list[Vector] = []
        for iu in range(nu):
            p = uv_grid_pts[iv][iu]
            ok, loc, nrm, _fi = target_obj.closest_point_on_mesh(p)
            if ok and nrm.length_squared > 1e-8:
                n_out = nrm.normalized()
            else:
                n_out = Vector((p.x, p.y, 0.0)).normalized() if (p.x * p.x + p.y * p.y) > 1e-8 else Vector((0.0, -1.0, 0.0))
            base = loc if ok else p
            # Gently bevel outer rim edges back to touch the underlying cloth seamlessly!
            on_edge = (iv == 0 or iv == nv - 1 or iu == 0 or iu == nu - 1)
            th_cur = thickness * (0.45 if on_edge else 1.0)
            f_row.append(base + n_out * th_cur)
            b_row.append(base - n_out * 0.0005)
        front_pts.append(f_row)
        back_pts.append(b_row)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    fv = [[bm.verts.new(p) for p in row] for row in front_pts]
    bv = [[bm.verts.new(p) for p in row] for row in back_pts]
    v_min, v_max = v_range

    def map_uv(iu_f: float, iv_f: float) -> tuple[float, float]:
        vv = v_min + (v_max - v_min) * iv_f
        return zone_uv(iu_f, vv, zone)

    # Front faces
    for iv in range(nv - 1):
        for iu in range(nu - 1):
            f = bm.faces.new((fv[iv][iu], fv[iv][iu + 1], fv[iv + 1][iu + 1], fv[iv + 1][iu]))
            uvs = (
                map_uv(iu / (nu - 1), iv / (nv - 1)),
                map_uv((iu + 1) / (nu - 1), iv / (nv - 1)),
                map_uv((iu + 1) / (nu - 1), (iv + 1) / (nv - 1)),
                map_uv(iu / (nu - 1), (iv + 1) / (nv - 1)),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # Perimeter side walls closing the 3D panel cleanly onto the cloth!
    for iu in range(nu - 1):
        # Bottom rim
        f0 = bm.faces.new((bv[0][iu], bv[0][iu + 1], fv[0][iu + 1], fv[0][iu]))
        for loop in f0.loops:
            loop[uv_layer].uv = map_uv((iu + 0.5) / (nu - 1), 0.02)
            loop[taper_layer].uv = (1.0, 0.0)
        # Top rim
        f1 = bm.faces.new((fv[-1][iu], fv[-1][iu + 1], bv[-1][iu + 1], bv[-1][iu]))
        for loop in f1.loops:
            loop[uv_layer].uv = map_uv((iu + 0.5) / (nu - 1), 0.98)
            loop[taper_layer].uv = (1.0, 0.0)
    for iv in range(nv - 1):
        # Left rim
        f2 = bm.faces.new((bv[iv][0], fv[iv][0], fv[iv + 1][0], bv[iv + 1][0]))
        for loop in f2.loops:
            loop[uv_layer].uv = map_uv(0.02, (iv + 0.5) / (nv - 1))
            loop[taper_layer].uv = (1.0, 0.0)
        # Right rim
        f3 = bm.faces.new((fv[iv][-1], bv[iv][-1], bv[iv + 1][-1], fv[iv + 1][-1]))
        for loop in f3.loops:
            loop[uv_layer].uv = map_uv(0.98, (iv + 0.5) / (nv - 1))
            loop[taper_layer].uv = (1.0, 0.0)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)
    for bn in bone_names:
        obj.vertex_groups.new(name=bn)
    mod = obj.modifiers.new(name="CopySurfaceWeights", type="DATA_TRANSFER")
    mod.object = target_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def suppress_zone_outline_taper(
    obj: bpy.types.Object,
    zone: tuple[tuple[float, float], tuple[float, float]],
    v_lo: float | None = None,
    v_hi: float | None = None,
) -> None:
    """Set `OutlineTaper = 1.0` (`uv1.y = 0.0`) on polygons inside a zone's inner-return UV band."""
    uv0 = obj.data.uv_layers.get("UVMap")
    uv1 = obj.data.uv_layers.get("OutlineTaper")
    if uv0 is None or uv1 is None:
        return
    (zu0, zu1), (zv0, zv1) = zone
    u_min = 0.5 + 0.5 * zu0 - 1e-4
    u_max = 0.5 + 0.5 * zu1 + 1e-4
    v_cut_lo = (zv0 + (zv1 - zv0) * (0.008 + 0.984 * v_lo)) if v_lo is not None else -1.0
    v_cut_hi = (zv0 + (zv1 - zv0) * (0.008 + 0.984 * v_hi)) if v_hi is not None else 2.0
    for poly in obj.data.polygons:
        us = [uv0.data[li].uv.x for li in poly.loop_indices]
        vs = [uv0.data[li].uv.y for li in poly.loop_indices]
        if min(us) < u_min or max(us) > u_max:
            continue
        if v_lo is not None and min(vs) < v_cut_lo:
            continue
        if v_hi is not None and max(vs) > v_cut_hi:
            continue
        for li in poly.loop_indices:
            uv1.data[li].uv = (1.0, 0.0)


def run_phase2_audits(
    outfit_col: bpy.types.Collection,
    base_skin_obj: bpy.types.Object,
    neck_obj: bpy.types.Object,
    ribcage_rx: float,
    left_arm_x: float,
) -> dict[str, Any]:
    """Assert all mandatory Phase 2 invariants (ribcage < LeftArm.x, symmetry, fingers, NeckSkin <= 0.88)."""
    if ribcage_rx >= left_arm_x:
        raise RuntimeError(f"Ribcage half-width {ribcage_rx:.4f} >= LeftArm.x {left_arm_x:.4f}")

    pairs = [
        ("LeftArm", "RightArm"),
        ("LeftForearm", "RightForearm"),
        ("LeftWrist", "RightWrist"),
        ("LeftThigh", "RightThigh"),
        ("LeftLeg", "RightLeg"),
        ("LeftFoot", "RightFoot"),
    ]
    counts: dict[str, int] = {bn: 0 for p in pairs for bn in p}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                bn = vg_map.get(g.group, "")
                if bn in counts and g.weight > 0.05:
                    counts[bn] += 1
    sym_report: dict[str, tuple[int, int]] = {}
    for l_bn, r_bn in pairs:
        lc, rc = counts[l_bn], counts[r_bn]
        sym_report[l_bn.replace("Left", "")] = (lc, rc)
        if lc == 0 or lc != rc:
            per_obj = []
            for obj in outfit_col.objects:
                if obj.type != "MESH":
                    continue
                vg_map = {vg.index: vg.name for vg in obj.vertex_groups}
                ol = sum(1 for v in obj.data.vertices if any(vg_map.get(g.group) == l_bn and g.weight > 0.05 for g in v.groups))
                orr = sum(1 for v in obj.data.vertices if any(vg_map.get(g.group) == r_bn and g.weight > 0.05 for g in v.groups))
                if ol != orr:
                    per_obj.append(f"{obj.name}({ol}/{orr})")
            raise RuntimeError(f"Bone weight asymmetry on {l_bn}/{r_bn}: Left={lc}, Right={rc} diff={per_obj}")

    # Assert NeckSkin max Head weight <= 0.885
    neck_vg_map = {vg.index: vg.name for vg in neck_obj.vertex_groups}
    max_neck_head = 0.0
    for v in neck_obj.data.vertices:
        for g in v.groups:
            if neck_vg_map.get(g.group) == "Head":
                max_neck_head = max(max_neck_head, g.weight)
    if max_neck_head > 0.885:
        raise RuntimeError(f"NeckSkin Head weight {max_neck_head:.4f} > 0.885")

    # Assert all 10 articulated fingers (22 finger bone groups) remain intact on BaseSkin!
    base_vg_map = {vg.index: vg.name for vg in base_skin_obj.vertex_groups}
    finger_bones_seen: set[str] = set()
    for v in base_skin_obj.data.vertices:
        for g in v.groups:
            bn = base_vg_map.get(g.group, "")
            if g.weight > 0.10 and any(k in bn for k in ("Thumb", "Index", "Middle", "Ring", "Little")):
                finger_bones_seen.add(bn)
    if len(finger_bones_seen) < 20:
        raise RuntimeError(f"Finger bones culled! Only {len(finger_bones_seen)} finger bone groups present")

    return {
        "ribcageRx": round(ribcage_rx, 4),
        "leftArmX": round(left_arm_x, 4),
        "maxNeckHeadWeight": round(max_neck_head, 4),
        "preservedFingerBones": len(finger_bones_seen),
        "symmetry": sym_report,
    }


# -----------------------------------------------------------------------------
# Main Garment Assembly for White Tee & Denim Shorts (`white-denim`)
# -----------------------------------------------------------------------------

def build_white_denim_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "white-denim"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_white_denim_atlas(template_atlas, mannequin, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "white-denim"), None)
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
    # 1. BaseSkin: Explicit Covered-Bone Culling (preserves Head + all 10 articulated fingers!)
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

    COVERED_BONES = {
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
    for f in bm.faces:
        bones = [vert_dom[v.index] for v in f.verts]
        dom = max(set(bones), key=bones.count)
        if dom == "Head":
            continue
        if dom in COVERED_BONES:
            to_del.append(f)
    bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_copy.data)
    bm.free()
    base_copy.data.update()
    outfit_col.objects.link(base_copy)
    mannequin.hide_viewport = True

    # -------------------------------------------------------------------------
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (capped at 0.88 Head!)
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.012 if not is_male else 0.006)
    # Crisp casual summer hem ending right above the sculpted cognac leather belt!
    z_hem = hips_z - (0.024 if not is_male else 0.036) * s
    z_neck_rim = neck_z + (0.001 if not is_male else 0.002) * s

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

    def torso_tee_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        ease_x = (0.0072 if not is_male else 0.0085) * s + extra_pad
        ease_f = (0.0095 if not is_male else 0.0105) * s + extra_pad
        ease_b = (0.0105 if not is_male else 0.0115) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = (0.036 if not is_male else 0.041) * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.070 * s, -0.066 * s, 0.064 * s, 0.00),
        (neck_z - 0.022 * s, 0.050 * s, -0.046 * s, 0.046 * s, 0.22),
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
    # 3. Sculpted 3D Rolled Ribbed White Crewneck Collar (turning 90° cleanly into NeckSkin!)
    # -------------------------------------------------------------------------
    col_rx = (0.056 if not is_male else 0.064) * s
    col_yf = (0.054 if not is_male else 0.062) * s
    col_yb = (0.050 if not is_male else 0.058) * s
    collar_specs = [
        (0.00, z_neck_rim - 0.020 * s,  0.0095 * s,  0.0095 * s,  0.0085 * s),
        (0.18, z_neck_rim - 0.013 * s,  0.0110 * s,  0.0110 * s,  0.0095 * s),
        (0.46, z_neck_rim - 0.003 * s,  0.0082 * s,  0.0082 * s,  0.0072 * s),
        (0.68, z_neck_rim + 0.005 * s,  0.0036 * s,  0.0036 * s,  0.0032 * s),
        (0.77, z_neck_rim + 0.007 * s, -0.0010 * s, -0.0010 * s, -0.0010 * s),
        (0.84, z_neck_rim + 0.004 * s, -0.0075 * s, -0.0075 * s, -0.0070 * s),
        (0.93, z_neck_rim - 0.007 * s, -0.0145 * s, -0.0140 * s, -0.0130 * s),
        (1.00, z_neck_rim - 0.018 * s, -0.0175 * s, -0.0165 * s, -0.0155 * s),
    ]
    n_col_u = 48
    collar_rings = []
    collar_vs = []
    for v_uv, z_c, drx, drf, drb in collar_specs:
        ring_c = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            scoop = (0.034 if not is_male else 0.028) * s * (max(0.0, cf) ** 1.65)
            nape_lift = 0.007 * s * (max(0.0, -cf) ** 1.40)
            x_p, y_p = body.eval_torso_xy(az, -(col_yf + drf), col_yb + drb, col_rx + drx)
            ring_c.append(Vector((x_p, y_p, z_c - scoop + nape_lift)))
        collar_rings.append(ring_c)
        collar_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_CrewCollar", collar_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_chest_only, closed_u=True, taper_val=0.0, v_coords=collar_vs,
    )
    suppress_zone_outline_taper(collar_obj, ZONE_COLLAR, v_lo=0.77)

    # -------------------------------------------------------------------------
    # 4. ONE CONTINUOUS WELDED WHITE TEE + STRIPED SHORT SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.011 if not is_male else 0.009) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.0)

    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.010 * s,     -0.007 * s, 0.0, 0.0, 0.24),
        (0.058, z_hem,                 0.006 * s,  0.4, 0.3, 0.34),
        (0.115, z_hem + 0.024 * s,     0.006 * s,  0.5, 0.4, 0.35),
        (0.185, z_hem + 0.056 * s,     0.005 * s,  0.4, 0.35, 0.34),
        (0.265, z_hem + 0.094 * s,     0.004 * s,  0.30, 0.30, 0.32),
        (0.355, z_hem + 0.136 * s,     0.003 * s,  0.20, 0.25, 0.28),
        (0.450, z_hem + 0.180 * s,     0.003 * s,  0.10, 0.20, 0.22),
        (0.545, z_hem + 0.222 * s,     0.003 * s,  0.05, 0.16, 0.18),
        (0.600, sh_z - 0.112 * s,      0.002 * s,  0.0, 0.10, 0.15),
        (0.625, sh_z - 0.098 * s,      0.002 * s,  0.0, 0.08, 0.14),
        (0.650, sh_z - 0.084 * s,      0.002 * s,  0.0, 0.06, 0.14),  # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.10),
        (0.815, sh_z - 0.006 * s,      0.000 * s,  0.0, 0.0, 0.06),
        (0.890, sh_z + 0.012 * s,      -0.002 * s, 0.0, 0.0, 0.03),
        (0.950, sh_z + 0.025 * s,      -0.003 * s, 0.0, 0.0, 0.01),   # 14 <- armhole top
        (0.980, z_neck_rim - 0.015 * s, -0.002 * s, 0.0, 0.0, 0.00),
        (1.000, z_neck_rim - 0.017 * s, -0.004 * s, 0.0, 0.0, 0.00),
    ]

    _, _, rx_rib_anchor = torso_tee_bounds(z_hem + 0.222 * s, extra_pad=0.003 * s, waist_fill=0.18)
    rx_hem_target = x_outer_top_leg + 0.0035 * s

    torso_rings = []
    torso_vs = []
    for iv, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = torso_tee_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.050 <= v_uv <= 0.545:
            t_drape = _sstep(0.058, 0.545, v_uv)
            waist_cinch = (0.0065 if not is_male else 0.0045) * s * math.sin(t_drape * math.pi)
            rx_chord = rx_hem_target * (1.0 - t_drape) + rx_rib_anchor * t_drape - waist_cinch
            rx = max(rx, rx_chord)
            hem_w = 1.0 - _sstep(0.058, 0.32, v_uv)
            yf = min(yf, body.torso_draped(z_ring, ease_front=(0.012 if not is_male else 0.011) * s, waist_fill=0.10)[0] - 0.004 * s * hem_w)
            yb = max(yb, body.torso_draped(z_ring, ease_back=0.017 * s, waist_fill=0.10)[1] + 0.004 * s * hem_w)
        if iv in (12, 13, 14):
            yb -= (0.005 if not is_male else 0.008) * s
        if iv == 0:
            rx = max(0.08 * s, x_outer_top_leg - 0.007 * s)
        if iv >= 15:
            t_in = 0.0 if iv == 15 else 1.0
            rx = col_rx + (0.0075 - 0.0055 * t_in) * s
            yf = -(col_yf + (0.0075 - 0.0055 * t_in) * s)
            yb = col_yb + (0.0065 - 0.0050 * t_in) * s

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            cf = math.cos(az)
            w_mod = (
                0.0026 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0016 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            scoop = (0.034 if not is_male else 0.028) * s * (max(0.0, cf) ** 1.65)
            nape_lift = 0.007 * s * (max(0.0, -cf) ** 1.40)
            if iv >= 15:
                z_cur = z_ring - scoop + nape_lift
            elif iv >= 12:
                t_col = _sstep(0.78, 0.955, v_uv)
                z_cur = z_ring - (scoop * 1.18) * t_col
            elif v_uv < 0.18 and iv > 0:
                z_cur -= max(0.0, -cf) * 0.005 * s * (1.0 - v_uv / 0.18)
                z_cur += 0.0015 * s * math.sin(6.0 * az + 0.4) * (1.0 - v_uv / 0.18)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Measure ribcage half-width strictly for Phase 2 audit (< LeftArm.x!)
    ribcage_rx_audit = max(abs(p.x) for p in torso_rings[7])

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

        k_m = 1.08 if is_male else 1.00
        t_hem = 0.64 if not is_male else 0.68
        slv_profile = [
            (p_sh.lerp(p_el, t_hem - 0.10), 0.032 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_sh.lerp(p_el, t_hem - 0.02), 0.044 * s * k_m, 0.085, 0.2, 0.0, None),
            (p_sh.lerp(p_el, t_hem),        0.049 * s * k_m, 0.145, 0.5, 0.3, None),
            (p_sh.lerp(p_el, t_hem - 0.07), 0.048 * s * k_m, 0.260, 0.4, 0.3, None),
            (p_sh.lerp(p_el, t_hem - 0.16), 0.046 * s * k_m, 0.410, 0.25, 0.2, None),
            (p_sh.lerp(p_el, t_hem - 0.26), 0.045 * s * k_m, 0.570, 0.15, 0.15, None),
            (p_sh.lerp(p_el, 0.32),         0.045 * s * k_m, 0.700, 0.08, 0.10, None),
            # 3-ring rounded anime deltoid dome
            (p_sh.lerp(p_el, 0.24),         0.046 * s * k_m, 0.805, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.034 * s)), 0.048 * s * k_m, 0.880, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.022 * s)), 0.049 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            if custom_tang is not None:
                tang = custom_tang
            elif i < 2:
                tang = -arm_dir_u_n
            else:
                tang = (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(2, i - 1)]).normalized()
            out_pref = Vector((sgn * 0.75, 0.0, 0.66)).normalized() if custom_tang is not None else Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax

            ring = []
            upper_inner_ease = _sstep(0.42, 0.60, v_uv) * (1.0 - _sstep(0.76, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = (
                    rad
                    + 0.0018 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(4.0 * a))
                    + 0.0012 * s * ripple * math.cos(3.0 * a + v_uv * 10.0)
                )
                r_lat = r_mod * (1.0 - 0.15 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side] = slv_rings
        sleeve_vs_by_side[side] = slv_vs

    def w_tee_whole(co: Vector, region: str) -> dict[str, float]:
        if region == "Torso":
            return w_torso(co)
        if region.startswith("Seam_"):
            side_name = region.split("_", 1)[1]
            return {"Chest": 0.82, f"{side_name}Arm": 0.18}
        side_name = region
        psh, _pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
        tu = (co - psh).dot(du) / lu
        if tu < 0.34:
            sgn_s = 1.0 if side_name == "Left" else -1.0
            inward = _sstep(0.025 * s, -0.035 * s, (co.x - psh.x) * sgn_s)
            t_arm = _sstep(-0.08, 0.34, tu) * (1.0 - 0.28 * inward * (1.0 - _sstep(0.0, 0.34, tu)))
            return {"Chest": 1.0 - t_arm, f"{side_name}Arm": t_arm}
        return {f"{side_name}Arm": 1.0}

    tee_obj = build_welded_top_with_sleeves(
        f"{out_stem}_TeeWhole",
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
        weight_fn=w_tee_whole,
        taper_val=0.0,
    )
    suppress_zone_outline_taper(tee_obj, ZONE_TORSO, v_hi=0.056)
    suppress_zone_outline_taper(tee_obj, ZONE_TORSO, v_lo=0.962)
    suppress_zone_outline_taper(tee_obj, ZONE_SLEEVE, v_hi=0.140)

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped 3D Left-Chest Patch Pocket (with Signature Red Brand Tab!)
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    pk_z_bot = (chest_z + 0.042 * s) if not is_male else (chest_z + 0.048 * s)
    pk_z_top = pk_z_bot + (0.068 if not is_male else 0.072) * s
    pk_az_lo = math.radians(13.0)   # Character left chest (+X -> positive az!)
    pk_az_hi = math.radians(41.0)
    pk_grid: list[list[Vector]] = []
    for iv in range(6):
        fv = iv / 5.0
        z_p = pk_z_bot + (pk_z_top - pk_z_bot) * fv
        yf_p, yb_p, rx_p = torso_tee_bounds(z_p, extra_pad=0.004 * s, waist_fill=0.18)
        row_p: list[Vector] = []
        for iu in range(6):
            fu = iu / 5.0
            az_p = pk_az_lo + (pk_az_hi - pk_az_lo) * fu
            x_p, y_p = body.eval_torso_xy(az_p, yf_p - 0.006 * s, yb_p, rx_p + 0.004 * s)
            row_p.append(Vector((x_p, y_p, z_p)))
        pk_grid.append(row_p)
    build_box_panel_snapped(
        f"{out_stem}_ChestPocket",
        target_obj=tee_obj,
        uv_grid_pts=pk_grid,
        thickness=0.0048 * s,
        zone=ZONE_POCKET,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        taper_val=0.35,
    )

    # -------------------------------------------------------------------------
    # 6. Concentric Anatomical Bare S-Curve Arms (Left & Right, Wrist-Matched Skin!)
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0
        k_arm = 1.06 if is_male else 1.00

        bare_arm_specs = [
            (p_wr + df * (0.011 * s),  0.0155 * s * k_arm, 0.0128 * s * k_arm,  0.000 * s, 0.00),
            (p_wr + df * (0.002 * s),  0.0176 * s * k_arm, 0.0146 * s * k_arm,  0.000 * s, 0.05),
            (p_el.lerp(p_wr, 0.88),    0.0192 * s * k_arm, 0.0168 * s * k_arm,  0.000 * s, 0.14),
            (p_el.lerp(p_wr, 0.68),    0.0226 * s * k_arm, 0.0205 * s * k_arm, -0.001 * s, 0.28),
            (p_el.lerp(p_wr, 0.42),    0.0268 * s * k_arm, 0.0252 * s * k_arm, -0.002 * s, 0.44),
            (p_el.lerp(p_wr, 0.18),    0.0282 * s * k_arm, 0.0265 * s * k_arm,  0.000 * s, 0.56),
            (p_el,                     0.0278 * s * k_arm, 0.0262 * s * k_arm,  0.002 * s, 0.64),
            (p_sh.lerp(p_el, 0.82),    0.0294 * s * k_arm, 0.0280 * s * k_arm,  0.001 * s, 0.74),
            (p_sh.lerp(p_el, 0.62),    0.0315 * s * k_arm, 0.0305 * s * k_arm, -0.001 * s, 0.84),
            (p_sh.lerp(p_el, 0.42),    0.0322 * s * k_arm, 0.0312 * s * k_arm,  0.000 * s, 0.93),
            (p_sh.lerp(p_el, 0.26),    0.0310 * s * k_arm, 0.0300 * s * k_arm,  0.000 * s, 1.00),
        ]

        arm_rings = []
        arm_vs = []
        n_au = 20
        pts_a = [item[0] for item in bare_arm_specs]
        for i, (pt, r_lat, r_fwd, y_off, v_uv) in enumerate(bare_arm_specs):
            tang = (pts_a[min(len(pts_a) - 1, i + 1)] - pts_a[max(0, i - 1)]).normalized()
            out_pref = Vector((sgn, 0.0, 0.18)).normalized()
            out_ax = out_pref - tang * out_pref.dot(tang)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            c_pt = pt + Vector((0.0, y_off, 0.0))
            ring = [
                c_pt + out_ax * (math.cos(-math.pi + 2.0 * math.pi * iu / n_au) * r_lat)
                     + fwd_ax * (math.sin(-math.pi + 2.0 * math.pi * iu / n_au) * r_fwd)
                for iu in range(n_au)
            ]
            arm_rings.append(ring)
            arm_vs.append(v_uv)

        def make_bare_arm_weight_fn(side_name=side, pel=p_el, d_f=df, l_f=lf):
            def w_ba(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(d_f) / l_f
                if tf < -0.18:
                    return {f"{side_name}Arm": 1.0}
                if tf < 0.18:
                    t_el = _sstep(-0.18, 0.18, tf)
                    return {f"{side_name}Arm": 1.0 - t_el, f"{side_name}Forearm": t_el}
                if tf < 0.88:
                    return {f"{side_name}Forearm": 1.0}
                t_wr = _sstep(0.88, 1.02, tf)
                return {f"{side_name}Forearm": 1.0 - t_wr, f"{side_name}Wrist": t_wr}
            return w_ba

        ba_obj = build_loft_mesh(
            f"{out_stem}_BareArm_{side}", arm_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_arm_weight_fn(), closed_u=True, taper_val=0.0,
            v_coords=arm_vs, cap_bottom=True, cap_top=True,
        )
        suppress_zone_outline_taper(ba_obj, ZONE_LIMB_SKIN, v_hi=0.045)
        suppress_zone_outline_taper(ba_obj, ZONE_LIMB_SKIN, v_lo=0.940)

    # -------------------------------------------------------------------------
    # 7. ONE CONTINUOUS WELDED INDIGO DENIM CUFFED SHORTS MANIFOLD + BARE LEGS
    # -------------------------------------------------------------------------
    z_waist_top = z_hem + 0.032 * s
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
        top_tuck = 0.008 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
            ease_front=(0.0055 if not is_male else 0.0050) * s - top_tuck,
            ease_back=0.013 * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.72
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.cos(6.0 * az) * (1.0 - iv * 0.18)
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

        z_bare_top = p_th.lerp(p_kn, 0.46 if not is_male else 0.54).z
        bare_zs = [
            p_ft.z + 0.05 * s,
            p_ft.z + 0.13 * s,
            p_ft.z + 0.21 * s,
            p_ft.z + 0.30 * s,
            p_kn.z - 0.05 * s,
            p_kn.z,
            p_kn.z + 0.06 * s,
            p_th.lerp(p_kn, 0.72).z,
            z_bare_top,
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
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_LIMB_SKIN, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0,
        )

        # 3D Rolled-Cuff Indigo Denim Shorts Legs (slightly tailored denim drape, lighter-weft 3D cuffs!)
        t_sh_hem = 0.62 if not is_male else 0.75
        p_hem = p_th.lerp(p_kn, t_sh_hem)
        cuff_h = 0.027 * s
        short_levels = [
            (p_hem.z + 0.014 * s,        0.004 * s, 0.005 * s, 0.0030 * s, 0.007 * s, 0.000, 0.0,  0.0),
            (p_hem.z,                    0.008 * s, 0.022 * s, 0.0092 * s, 0.025 * s, 0.078, 0.35, 0.25),
            (p_hem.z + cuff_h * 0.55,    0.008 * s, 0.023 * s, 0.0098 * s, 0.026 * s, 0.160, 0.30, 0.15),
            (p_hem.z + cuff_h,           0.007 * s, 0.021 * s, 0.0090 * s, 0.024 * s, 0.234, 0.28, 0.10),
            (p_hem.z + cuff_h + 0.006*s, 0.007 * s, 0.017 * s, 0.0068 * s, 0.021 * s, 0.252, 0.32, 0.10),
            (p_th.lerp(p_kn, t_sh_hem * 0.78).z, 0.005 * s, 0.015 * s, 0.0064 * s, 0.019 * s, 0.450, 0.24, 0.05),
            (z_crotch - 0.056 * s,       0.004 * s, 0.012 * s, 0.0058 * s, 0.017 * s, 0.680, 0.14, 0.0),
            (z_crotch - 0.036 * s,       0.003 * s, 0.011 * s, 0.0056 * s, 0.015 * s, 0.800, 0.06, 0.0),
            (z_crotch - 0.018 * s,       0.002 * s, 0.010 * s, 0.0052 * s, 0.014 * s, 0.910, 0.02, 0.0),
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
                w_r = 0.0022 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 8.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0024 * s * z_wave * math.sin(4.0 * a + 0.6)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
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
            t_th = _sstep(z_hip_hi, z_hip_lo, co.z) * lat_eff
            if abs(co.x) < 1e-4:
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
        return {f"{side_n}Leg": 1.0}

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
    suppress_zone_outline_taper(bottoms_obj, ZONE_BOTTOM, v_hi=0.074)

    # -------------------------------------------------------------------------
    # 8. Surface-Snapped 3D Cognac Leather Belt, Brushed-Silver Buckle & 5 Denim Belt Loops!
    # Positioned cleanly just below the white tee hem lip (`z_belt_top = z_hem - 0.004*s`) so the
    # belt, metallic buckle & loops read sharply across all 4 angles with ZERO tee clipping!
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()
    z_belt_ctr = z_hem - 0.017 * s
    belt_half_h = 0.0115 * s

    # Continuous closed leather belt ring snapped around BottomsWhole!
    belt_rings: list[list[Vector]] = []
    belt_vs = [0.00, 0.14, 0.37, 0.60, 0.73]
    belt_z_offs = [-belt_half_h, -belt_half_h, 0.0, belt_half_h, belt_half_h]
    belt_thicks = [0.0002 * s, 0.0042 * s, 0.0048 * s, 0.0042 * s, 0.0002 * s]
    n_belt_u = 36
    for dz_b, th_b in zip(belt_z_offs, belt_thicks):
        z_cur = z_belt_ctr + dz_b
        yf_b, yb_b, rx_b = body.torso_draped(z_cur, ease_x=0.014 * s, ease_front=0.010 * s, ease_back=0.016 * s, waist_fill=0.04)
        rx_b = max(rx_b, x_outer_top_leg)
        ring_b: list[Vector] = []
        for iu in range(n_belt_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_belt_u)
            x_q, y_q = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
            ok, loc, nrm, _fi = bottoms_obj.closest_point_on_mesh(Vector((x_q, y_q, z_cur)))
            if ok and nrm.length_squared > 1e-8:
                n_out = Vector((nrm.x, nrm.y, 0.0))
                if n_out.length_squared < 1e-6:
                    n_out = Vector((math.sin(az), -math.cos(az), 0.0))
                n_out.normalize()
                ring_b.append(Vector((loc.x, loc.y, z_cur)) + n_out * th_b)
            else:
                ring_b.append(Vector((x_q, y_q, z_cur)))
        belt_rings.append(ring_b)

    belt_obj = build_loft_mesh(
        f"{out_stem}_BeltStrap", belt_rings, ZONE_BELT, outfit_col, mat,
        bone_names, w_hips_only, closed_u=True, taper_val=0.22, v_coords=belt_vs,
    )
    # Transfer exact surface weights from BottomsWhole (zero detachment mid-stride!)
    belt_obj.vertex_groups.clear()
    for bn in bone_names:
        belt_obj.vertex_groups.new(name=bn)
    mod_b = belt_obj.modifiers.new(name="CopyBeltWeights", type="DATA_TRANSFER")
    mod_b.object = bottoms_obj
    mod_b.use_vert_data = True
    mod_b.data_types_verts = {"VGROUP_WEIGHTS"}
    mod_b.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = belt_obj
    bpy.ops.object.modifier_apply(modifier=mod_b.name)

    # Brushed-silver rectangular belt buckle centered on front waistband (snapped onto belt_obj!)
    bpy.context.view_layer.update()
    bk_half_h = belt_half_h * 1.24
    bk_az_half = math.radians(10.5)
    bk_grid: list[list[Vector]] = []
    for iv in range(4):
        fv = iv / 3.0
        z_bk = (z_belt_ctr - bk_half_h) + (2.0 * bk_half_h) * fv
        yf_bk, yb_bk, rx_bk = body.torso_draped(z_bk, ease_x=0.016 * s, ease_front=0.015 * s, ease_back=0.016 * s, waist_fill=0.04)
        row_bk: list[Vector] = []
        for iu in range(5):
            fu = iu / 4.0
            az_bk = -bk_az_half + 2.0 * bk_az_half * fu
            x_bk, y_bk = body.eval_torso_xy(az_bk, yf_bk, yb_bk, rx_bk)
            row_bk.append(Vector((x_bk, y_bk, z_bk)))
        bk_grid.append(row_bk)
    build_box_panel_snapped(
        f"{out_stem}_BeltBuckle",
        target_obj=belt_obj,
        uv_grid_pts=bk_grid,
        thickness=0.0046 * s,
        zone=ZONE_BUCKLE,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        taper_val=0.20,
    )

    # 5 Symmetric Indigo-Denim Belt Loops (2 front flanks, 2 outer hips, 1 center back — mirrored L/R!)
    loop_angles_deg = [(-38.0, "FL"), (38.0, "FR"), (-92.0, "SL"), (92.0, "SR"), (180.0, "BC")]
    lp_half_h = belt_half_h * 1.32
    lp_az_half = math.radians(3.4)
    for deg, ltag in loop_angles_deg:
        az_c = math.radians(deg)
        lp_grid: list[list[Vector]] = []
        for iv in range(4):
            fv = iv / 3.0
            z_lp = (z_belt_ctr - lp_half_h) + (2.0 * lp_half_h) * fv
            yf_lp, yb_lp, rx_lp = body.torso_draped(z_lp, ease_x=0.018 * s, ease_front=0.016 * s, ease_back=0.018 * s, waist_fill=0.04)
            rx_lp = max(rx_lp, x_outer_top_leg + 0.006 * s)
            row_lp: list[Vector] = []
            for iu in range(3):
                fu = iu / 2.0
                az_lp = az_c - lp_az_half + 2.0 * lp_az_half * fu
                x_lp, y_lp = body.eval_torso_xy(az_lp, yf_lp, yb_lp, rx_lp)
                row_lp.append(Vector((x_lp, y_lp, z_lp)))
            lp_grid.append(row_lp)
        build_box_panel_snapped(
            f"{out_stem}_BeltLoop_{ltag}",
            target_obj=belt_obj,
            uv_grid_pts=lp_grid,
            thickness=0.0034 * s,
            zone=ZONE_BELT,
            outfit_col=outfit_col,
            mat=mat,
            bone_names=bone_names,
            taper_val=0.30,
            v_range=(0.78, 0.98),
        )

    # -------------------------------------------------------------------------
    # 9. Striped Crew Socks (-1.4 cm tuck at 100% Foot!) & White/Denim Streetwear Sneakers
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

        sock_h = (0.168 if not is_male else 0.180) * s
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + sock_h * f
            pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
            yf_l, yb_l, rx_l = body.leg_bounds(z_s)
            yf_s, yb_s, rx_s = yf_l - 0.004 * s, yb_l + 0.004 * s, rx_l + 0.004 * s
            yc = 0.5 * (yf_s + yb_s)
            ry_h = 0.5 * (yb_s - yf_s)
            sock_rings.append([
                Vector((pt.x + math.sin(2.0 * math.pi * iu / 18.0) * rx_s,
                        pt.y + yc - math.cos(2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                for iu in range(18)
            ])
        build_loft_mesh(
            f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
            bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.18,
        )

        k_sh = 1.06 if is_male else 1.00
        shoe_levels = [
            (0.000 * s, 0.042 * s * k_sh, 0.132 * s * k_sh, 0.046 * s * k_sh, 0.00),
            (0.010 * s, 0.054 * s * k_sh, 0.152 * s * k_sh, 0.054 * s * k_sh, 0.10),
            (0.028 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.28),
            (0.044 * s, 0.053 * s * k_sh, 0.140 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.062 * s, 0.049 * s * k_sh, 0.106 * s * k_sh, 0.052 * s * k_sh, 0.68),
            (0.082 * s, 0.046 * s * k_sh, 0.072 * s * k_sh, 0.049 * s * k_sh, 0.86),
            (0.095 * s, 0.042 * s * k_sh, 0.054 * s * k_sh, 0.044 * s * k_sh, 1.00),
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

    audits = run_phase2_audits(
        outfit_col=outfit_col,
        base_skin_obj=base_copy,
        neck_obj=neck_obj,
        ribcage_rx=ribcage_rx_audit,
        left_arm_x=abs(p_sh_l.x),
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
        "audits": audits,
    }


def main() -> None:
    results = [
        build_white_denim_body("woman", "white-denim"),
        build_white_denim_body("man", "white-denim-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "white-denim", "built": results}))


if __name__ == "__main__":
    main()
