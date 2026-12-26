"""Dedicated Phase 2 High-Craft Authoring Script: Grand Slam Passion (slot: `beach`, Varsity Jacket Set).

Translates ALL THREE reference targets faithfully into Blender 5.3 + crisp 2048x2048 HoYoverse-style
soft-cloth cel atlases (using `tools/blender-anime/py/{anime_body,anime_cloth,anime_garment_mesh}.py`):

  - Female (`woman` / `girl`) -> `blender/anime-people/outfits/beach.blend` + `beach_atlas.png`
      * Deep navy open varsity jacket with grey flank flame art, cream puffy blouson sleeves
        (stitched baseball patch + diamond emblem), crimson/navy/white striped cuffs & edge piping
      * Recessed crimson & cream vertical-pinstriped baseball jersey with center diamond emblem,
        flank diamonds, white shoulder inserts & dark charcoal V-neck ribbed collar
      * 3D surface-locked black studded belt with rectangular silver buckle
      * Indigo denim cuffed shorts (wide white rolled cuffs, arched tan pocket trim & diamond tabs)
      * Anatomical S-curve bare thighs/knees + white crimson-striped tall socks & cobalt/charcoal
        baseball shin gaiters + chunky white/grey/black-lugged streetwear sneakers

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/beach-man.blend` + `beach-man_atlas.png`
      * Warm cream/oatmeal varsity jacket with taupe button plackets, 3D bronze snap buttons,
        slanted crimson-bordered welt pockets, crimson/navy striped ribbed collar & waistband
      * Deep midnight-navy puffy varsity sleeves with royal-blue shoulder band, crimson/white
        arm stripe + stitched baseball circular patch & crimson ribbed wrist cuffs
      * Recessed ivory vertical-pinstriped inner baseball shirt with twin stacked black/crimson
        center diamonds, crimson ribbed mock-collar & warm taupe split hem tabs
      * Indigo-navy knee-length cuffed baseball shorts (wide white rolled cuffs, crimson/white
        outer side diamond trim) + dark charcoal compression hem over anatomical bare shins
      * Dark navy & crimson ribbed crew socks + chunky navy/crimson/white-lugged streetwear sneakers

  * Modularity: NO baseball cap / headwear on the outfit mesh (hairstyles swap independently).

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python blender/anime-people/outfits/build_beach.py
Then inspect & export all 4 bodies (woman, man, boy, girl) + 4-angle 1024x1024 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/beach.blend
  npm run blender:inspect -- blender/anime-people/outfits/beach-man.blend
  npm run blender:export-outfit -- --outfit beach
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
    # Shared Varsity Accent Tones
    "navy_lit": hex_rgb("#314266"),
    "navy_mid": hex_rgb("#212E4B"),
    "navy_shd": hex_rgb("#141D32"),
    "navy_ink": hex_rgb("#0D1220"),
    "royal_blue": hex_rgb("#3463AE"),
    "royal_lit": hex_rgb("#4A7CC8"),
    "royal_shd": hex_rgb("#224580"),
    "cream_lit": hex_rgb("#ECE6DE"),
    "cream_mid": hex_rgb("#DDD5CC"),
    "cream_shd": hex_rgb("#B6AEA4"),
    "cream_ink": hex_rgb("#5A534C"),
    "white_pure": hex_rgb("#F4F3F1"),
    "white_shd": hex_rgb("#D2D4DC"),
    "crimson_lit": hex_rgb("#BD3B36"),
    "crimson_mid": hex_rgb("#9E2C29"),
    "crimson_shd": hex_rgb("#6E1B1A"),
    "crimson_ink": hex_rgb("#3D0F11"),
    "coral_trim": hex_rgb("#C9473B"),
    # Female-Specific Details
    "flame_grey": hex_rgb("#7C889B"),
    "flame_dark": hex_rgb("#49556B"),
    "jersey_stripe": hex_rgb("#DFD6CA"),
    "diamond_tan": hex_rgb("#D2C2B4"),
    "charcoal_lit": hex_rgb("#393D49"),
    "charcoal_mid": hex_rgb("#252832"),
    "charcoal_shd": hex_rgb("#171921"),
    "charcoal_ink": hex_rgb("#0E1016"),
    "belt_leather": hex_rgb("#22252F"),
    "belt_hi": hex_rgb("#3A3F4F"),
    "silver_lit": hex_rgb("#E8E4DC"),
    "silver_mid": hex_rgb("#C7C1B8"),
    "silver_shd": hex_rgb("#7F7B75"),
    # Male-Specific Details
    "taupe_lit": hex_rgb("#B39B8B"),
    "taupe_mid": hex_rgb("#9B8273"),
    "taupe_shd": hex_rgb("#6E584B"),
    "taupe_ink": hex_rgb("#3F3028"),
    "shirt_ivory": hex_rgb("#EFECE7"),
    "shirt_stripe": hex_rgb("#CEC5BB"),
    "shirt_shd": hex_rgb("#CCC6BF"),
    "bronze_lit": hex_rgb("#D4BA98"),
    "bronze_mid": hex_rgb("#A98E6E"),
    "bronze_shd": hex_rgb("#69553F"),
    # Denim / Baseball Shorts
    "denim_lit": hex_rgb("#3E65A2"),
    "denim_mid": hex_rgb("#2B4D84"),
    "denim_shd": hex_rgb("#1C345C"),
    "denim_ink": hex_rgb("#11213D"),
    "denim_man_lit": hex_rgb("#36568B"),
    "denim_man_mid": hex_rgb("#25416E"),
    "denim_man_shd": hex_rgb("#182C4D"),
    "cuff_white": hex_rgb("#E4E7EC"),
    "cuff_shd": hex_rgb("#C0C6D0"),
    "pocket_tan": hex_rgb("#CFC4B6"),
    "pocket_tan_shd": hex_rgb("#9C9082"),
    # Footwear & Socks
    "sock_white": hex_rgb("#F2F3F6"),
    "sock_shd": hex_rgb("#CFD5E0"),
    "shoe_white": hex_rgb("#EBEEF3"),
    "shoe_grey": hex_rgb("#C8CED8"),
    "shoe_dark": hex_rgb("#262A36"),
    "shoe_tread": hex_rgb("#1C1F28"),
    "shoe_burgundy": hex_rgb("#6B2435"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# ZONE_LAPEL shares the full 737 px vertical height alongside ZONE_TORSO (184x737 portrait!),
# and portrait 2-column packing below gives varsity sleeves (430x983 px) & bottoms (594x840 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 0.82), (0.64, 1.00))
ZONE_LAPEL = ((0.82, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.16, 0.64))
ZONE_BARE_LEG = ((0.00, 0.10), (0.00, 0.16))
ZONE_SOCK = ((0.10, 0.22), (0.00, 0.16))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.16))
ZONE_COLLAR = ((0.42, 0.62), (0.54, 0.64))
ZONE_POCKET = ((0.62, 0.78), (0.54, 0.64))
ZONE_INNER_TEE = ((0.78, 0.86), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.86, 0.93), (0.54, 0.64))
ZONE_TRIM = ((0.93, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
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


def _sd_diamond(px: np.ndarray, py: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    """Signed distance approximation for an axis-aligned anime diamond."""
    return (np.abs(px - cx) / max(1e-6, rx) + np.abs(py - cy) / max(1e-6, ry)) - 1.0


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


def _draw_baseball_patch(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
    red_border: bool = False,
) -> None:
    """Render the signature Grand Slam Passion stitched circular baseball sleeve patch."""
    lx = (u - cx) / max(1e-6, rx)
    ly = (v - cy) / max(1e-6, ry)
    r = np.sqrt(lx * lx + ly * ly)
    ang = np.arctan2(ly, lx)

    if red_border:
        # Male patch: solid crimson border ring + white baseball interior
        blend_rgb(buf, 1.0 - smoothstep(1.16, 1.24, r), PAL["navy_ink"])
        blend_rgb(buf, 1.0 - smoothstep(1.06, 1.14, r), PAL["crimson_mid"])
        blend_rgb(buf, 1.0 - smoothstep(0.88, 0.94, r), PAL["white_pure"])
    else:
        # Female patch: white baseball circle with dark dashed outer stitching ring
        dash = (np.sin(ang * 14.0) > -0.15).astype(np.float32)
        dash_ring = (1.0 - smoothstep(0.055, 0.095, np.abs(r - 1.12))) * dash
        blend_rgb(buf, dash_ring * 0.85, PAL["navy_ink"])
        blend_rgb(buf, 1.0 - smoothstep(0.96, 1.02, r), PAL["navy_ink"])
        blend_rgb(buf, 1.0 - smoothstep(0.90, 0.96, r), PAL["white_pure"])

    # Two curved crimson baseball seam arcs inside the ball!
    in_ball = 1.0 - smoothstep(0.86, 0.92, r)
    # Left & right curved seams (circles centered at (-1.15, 0.08) and (+1.15, -0.08))
    d_arc1 = np.abs(np.sqrt((lx + 1.12) ** 2 + (ly - 0.06) ** 2) - 0.86)
    d_arc2 = np.abs(np.sqrt((lx - 1.12) ** 2 + (ly + 0.06) ** 2) - 0.86)
    seam_m = (1.0 - smoothstep(0.040, 0.075, np.minimum(d_arc1, d_arc2))) * in_ball
    blend_rgb(buf, seam_m, PAL["crimson_mid"])
    # Fine red cross-stitch ticks along seams
    tick_wave = smoothstep(0.55, 0.88, np.cos((ly * 11.0 + lx * 3.0) * math.pi))
    tick_m = (1.0 - smoothstep(0.08, 0.14, np.minimum(d_arc1, d_arc2))) * tick_wave * in_ball
    blend_rgb(buf, tick_m * 0.78, PAL["crimson_shd"])


def _draw_diamond_emblem_patch(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    cx: float,
    cy: float,
    rx: float,
    ry: float,
) -> None:
    """Render the Manekina outer-forearm dark-navy + white + crimson diamond emblem patch."""
    d_out = _sd_diamond(u, v, cx, cy, rx, ry)
    d_mid = _sd_diamond(u, v, cx, cy, rx * 0.72, ry * 0.72)
    d_red = _sd_diamond(u, v, cx, cy, rx * 0.56, ry * 0.56)
    d_in = _sd_diamond(u, v, cx, cy, rx * 0.42, ry * 0.42)

    blend_rgb(buf, 1.0 - smoothstep(-0.02, 0.04, d_out), PAL["navy_mid"])
    blend_rgb(buf, 1.0 - smoothstep(-0.02, 0.04, d_mid), PAL["white_pure"])
    blend_rgb(buf, 1.0 - smoothstep(-0.02, 0.04, d_red), PAL["crimson_mid"])
    blend_rgb(buf, 1.0 - smoothstep(-0.02, 0.04, d_in), PAL["cream_lit"])


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Soft-Cloth Cel Atlas Builder (Female & Male)
# -----------------------------------------------------------------------------

def build_beach_atlas(
    base_atlas_path: Path,
    out_path: Path,
    is_male: bool,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Grand Slam Passion soft-cloth cel atlas."""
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

    # Sample bright alpha=1.0 anime cheek skin directly from mannequin atlas
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_skin = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_skin):
        med_rgb = np.median(cheek_patch[valid_skin, :3], axis=0)
        skin_base = (float(med_rgb[0]), float(med_rgb[1]), float(med_rgb[2]))
    else:
        skin_base = (0.976, 0.878, 0.835)
    skin_shd = (skin_base[0] * 0.90, skin_base[1] * 0.83, skin_base[2] * 0.80)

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
    # ZONE A: Torso (Open Varsity Jacket + Recessed Front Inner Baseball Jersey/Shirt!)
    # u=0.50 front center, u=0.25 char-R, u=0.75 char-L, u=0/1 back center
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., 3] = 1.0
    du_front = np.abs(u - 0.50)

    if not is_male:
        # --- FEMALE TORSO: Deep navy varsity jacket sides/back + crimson pinstriped jersey front! ---
        sub[..., :3] = PAL["navy_mid"]

        # Broad navy jacket form shading
        back_hi = smoothstep(0.34, 0.86, v) * (1.0 - smoothstep(0.08, 0.30, np.minimum(u, 1.0 - u)))
        blend_rgb(sub, back_hi * 0.55, PAL["navy_lit"])
        side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.095, side_dist)) * smoothstep(0.14, 0.26, v) * 0.50, PAL["navy_shd"])

        # Flank flame art & upper-back varsity diamond motif redacted to clean base navy jacket!

        # Jacket striped hem on sides & back (v in [0.00, 0.125], outside front crimson jersey window)
        in_jkt_side = smoothstep(0.105, 0.118, du_front)
        hem_band = (1.0 - smoothstep(0.119, 0.122, v)) * in_jkt_side
        blend_rgb(sub, hem_band, PAL["navy_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.0135, 0.0155, np.abs(v - 0.082))) * hem_band, PAL["coral_trim"])
        blend_rgb(sub, (1.0 - smoothstep(0.0125, 0.0145, np.abs(v - 0.044))) * hem_band, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(v - 0.122))) * in_jkt_side, PAL["navy_ink"])

        # Back & side soft jacket cel folds
        paint_cel_fold(sub, u, v, (0.21, 0.64), (0.16, 0.52), (0.10, 0.36),
                       shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                       shadow_side=1.0, shadow_strength=0.55, highlight_strength=0.35, ink_strength=0.68,
                       ink_rgb=PAL["navy_ink"])
        paint_cel_fold(sub, u, v, (0.79, 0.64), (0.84, 0.52), (0.90, 0.36),
                       shadow_width=0.028, highlight_width=0.020, ink_width=0.0026,
                       shadow_side=-1.0, shadow_strength=0.55, highlight_strength=0.35, ink_strength=0.68,
                       ink_rgb=PAL["navy_ink"])
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.125, v_top=0.30, num_pleats=9, phase_offset=0.3,
            shadow_strength=0.45, highlight_strength=0.28, ink_rgb=PAL["navy_ink"],
            shadow_tint=(0.64, 0.66, 0.74), highlight_tint=(1.15, 1.15, 1.18), ink_strength=0.52,
        )

        # --- RECESSED FRONT CRIMSON PINSTRIPED BASEBALL JERSEY (`du_front < 0.116`) ---
        in_jersey = 1.0 - smoothstep(0.110, 0.120, du_front)
        blend_rgb(sub, in_jersey, PAL["crimson_mid"])
        # Bust/chest warm highlight lift
        j_hi = smoothstep(0.38, 0.80, v) * (1.0 - smoothstep(0.02, 0.095, du_front)) * in_jersey
        blend_rgb(sub, j_hi * 0.52, PAL["crimson_lit"])
        # Soft cast shadow from open jacket lapels on left & right sides of the crimson jersey
        lapel_ao = smoothstep(0.068, 0.112, du_front) * in_jersey
        blend_rgb(sub, lapel_ao * 0.60, PAL["crimson_shd"])

        # Crisp vertical cream baseball pinstripes!
        stripe_phase = np.cos((u - 0.50) * 58.0 * math.pi * 2.0)
        pinstripe = smoothstep(0.60, 0.68, stripe_phase) * in_jersey * (1.0 - smoothstep(0.098, 0.104, du_front))
        blend_rgb(sub, pinstripe * 0.92, PAL["jersey_stripe"])

        # Clean smooth dark-charcoal neckline trim strictly at the top edge (`v >= 0.965`)
        # so crimson pinstripes flow cleanly up to the smooth InnerTee crewneck!
        in_vcollar = smoothstep(0.962, 0.974, v) * in_jersey
        blend_rgb(sub, in_vcollar, PAL["charcoal_mid"])

        # Subtle jersey bust/waist cel folds OVER the pinstripes & diamonds!
        paint_cel_fold(sub, u, v, (0.425, 0.44), (0.460, 0.39), (0.488, 0.36),
                       shadow_width=0.018, highlight_width=0.014, ink_width=0.0020,
                       shadow_side=-1.0, shadow_strength=0.42, highlight_strength=0.25, ink_strength=0.45,
                       ink_rgb=PAL["crimson_ink"])
        paint_cel_fold(sub, u, v, (0.575, 0.44), (0.540, 0.39), (0.512, 0.36),
                       shadow_width=0.018, highlight_width=0.014, ink_width=0.0020,
                       shadow_side=1.0, shadow_strength=0.42, highlight_strength=0.25, ink_strength=0.45,
                       ink_rgb=PAL["crimson_ink"])

        # Jersey bottom tuck shadow right above the black belt
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.14, v)) * in_jersey * 0.48, PAL["crimson_shd"])

        apply_soft_fabric_weave(sub, u, v, strength=0.018, weave_freq_u=180.0, weave_freq_v=145.0, fleece_mottle=0.014, seed=13)

    else:
        # --- MALE TORSO: Warm cream varsity jacket body + ivory pinstriped inner shirt front! ---
        sub[..., :3] = PAL["cream_mid"]

        # Broad warm wool-felt jacket shading
        chest_hi = smoothstep(0.32, 0.88, v) * (1.0 - smoothstep(0.10, 0.36, du_front))
        back_hi = smoothstep(0.35, 0.86, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
        blend_rgb(sub, np.maximum(chest_hi, back_hi * 0.80) * 0.56, PAL["cream_lit"])
        side_dist = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.105, side_dist)) * smoothstep(0.14, 0.26, v) * 0.52, PAL["cream_shd"])

        # Upper back diamond emblem redacted to clean base cream jacket!

        # White decorative chain-stitch shoulder yoke seams (visible on Manekin cream shoulders!)
        for ax, ay, bx, by in [
            (0.41, 0.92, 0.29, 0.84),
            (0.59, 0.92, 0.71, 0.84),
            (0.09, 0.92, 0.21, 0.84),
            (0.91, 0.92, 0.79, 0.84),
        ]:
            paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.008), (bx, by),
                            width=0.0030, ink_rgb=PAL["white_pure"], ink_strength=0.88, stitch_dash_count=10)

        # Jacket folds (armpit tension + back drape + blouson gather above crimson waistband)
        paint_cel_fold(sub, u, v, (0.285, 0.65), (0.335, 0.57), (0.390, 0.48),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.58,
                       ink_rgb=PAL["cream_ink"])
        paint_cel_fold(sub, u, v, (0.715, 0.65), (0.665, 0.57), (0.610, 0.48),
                       shadow_width=0.024, highlight_width=0.018, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.50, highlight_strength=0.32, ink_strength=0.58,
                       ink_rgb=PAL["cream_ink"])
        paint_cel_fold(sub, u, v, (0.215, 0.65), (0.160, 0.54), (0.105, 0.40),
                       shadow_width=0.026, highlight_width=0.018, ink_width=0.0024,
                       shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=PAL["cream_ink"])
        paint_cel_fold(sub, u, v, (0.785, 0.65), (0.840, 0.54), (0.895, 0.40),
                       shadow_width=0.026, highlight_width=0.018, ink_width=0.0024,
                       shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.30, ink_strength=0.55,
                       ink_rgb=PAL["cream_ink"])
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.135, v_top=0.31, num_pleats=10, phase_offset=0.4,
            shadow_strength=0.42, highlight_strength=0.28, ink_rgb=PAL["cream_ink"],
            shadow_tint=(0.74, 0.72, 0.72), highlight_tint=(1.08, 1.08, 1.09), ink_strength=0.44,
        )

        # Crimson-red & dark-navy ribbed jacket waistband (v in [0.00, 0.135], outside center shirt opening)
        in_jkt_body = smoothstep(0.068, 0.078, du_front)
        rib_zone = (1.0 - smoothstep(0.133, 0.136, v)) * in_jkt_body
        blend_rgb(sub, rib_zone, PAL["crimson_mid"])
        rib_wave = np.cos(u * 28.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, rib_wave) * rib_zone * 0.28, PAL["crimson_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.85, rib_wave) * rib_zone * 0.45, PAL["crimson_shd"])
        # Horizontal dark-navy knit stripe across mid-waistband!
        blend_rgb(sub, (1.0 - smoothstep(0.0175, 0.0195, np.abs(v - 0.068))) * rib_zone, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(v - 0.135))) * in_jkt_body, PAL["crimson_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, v)) * in_jkt_body, PAL["crimson_ink"])

        # --- RECESSED FRONT IVORY PINSTRIPED INNER SHIRT (`du_front < 0.078`) ---
        in_shirt = 1.0 - smoothstep(0.072, 0.082, du_front)
        blend_rgb(sub, in_shirt, PAL["shirt_ivory"])
        # Subtle placket cast shadow on left & right edges of the shirt
        blend_rgb(sub, smoothstep(0.048, 0.078, du_front) * in_shirt * 0.55, PAL["shirt_shd"])

        # Subtle vertical tan pinstripes on the ivory shirt (Manekin ref!)
        s_pin = smoothstep(0.62, 0.70, np.cos((u - 0.50) * 68.0 * math.pi * 2.0)) * in_shirt
        blend_rgb(sub, s_pin * 0.72, PAL["shirt_stripe"])

        # Warm taupe split undershirt hem tabs at bottom of center front (v in [0.00, 0.17])!
        in_hem_tab = (1.0 - smoothstep(0.155, 0.168, v)) * in_shirt
        blend_rgb(sub, in_hem_tab, PAL["taupe_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, du_front)) * in_hem_tab, PAL["navy_mid"])  # center V-split
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.162))) * in_shirt, PAL["taupe_ink"])

        # Twin stacked vertical hollow diamonds redacted to clean continuous pinstriped ivory shirt!

        # Subtle vertical shirt drape folds
        paint_cel_fold(sub, u, v, (0.468, 0.76), (0.464, 0.48), (0.468, 0.22),
                       shadow_width=0.014, highlight_width=0.010, ink_width=0.0018,
                       shadow_side=-1.0, shadow_strength=0.35, highlight_strength=0.22, ink_strength=0.42,
                       ink_rgb=PAL["cream_ink"])
        paint_cel_fold(sub, u, v, (0.532, 0.76), (0.536, 0.48), (0.532, 0.22),
                       shadow_width=0.014, highlight_width=0.010, ink_width=0.0018,
                       shadow_side=1.0, shadow_strength=0.35, highlight_strength=0.22, ink_strength=0.42,
                       ink_rgb=PAL["cream_ink"])

        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=180.0, weave_freq_v=145.0, fleece_mottle=0.013, seed=19)

    # =========================================================================
    # ZONE B: 3D Open Jacket Front Lapels (Female) / 3D Taupe Button Plackets (Male)
    # Outer face: v in [0.00, 0.84], Inner wall (clean single-color, OutlineTaper=1.0): v in [0.86, 1.00]
    # u=0.0 -> INNER FRONT EDGE (facing chest opening), u=1.0 -> OUTER BLEND EDGE
    # =========================================================================
    sub, u, v = zone_slice(ZONE_LAPEL)
    sub[..., 3] = 1.0
    in_outer = 1.0 - smoothstep(0.84, 0.86, v)
    in_inner = smoothstep(0.84, 0.86, v)

    if not is_male:
        sub[..., :3] = PAL["navy_mid"]
        # Soft highlight on lapel bend (flame accent redacted to clean base navy lapel!)
        blend_rgb(sub, smoothstep(0.25, 0.78, v) * (1.0 - smoothstep(0.18, 0.55, u)) * in_outer * 0.48, PAL["navy_lit"])
        # Signature Manekina crisp triple-stripe front & bottom lapel piping aligned 1:1 with torso hem!
        # ZONE_LAPEL is 184x737 px (full portrait height matching ZONE_TORSO), so every hem stripe gets
        # ~18-20 solid texels with crisp ~1.5 px anti-aliased edges aligned pixel-for-pixel with TopWhole!
        in_lap_hem = (1.0 - smoothstep(0.100, 0.1025, v)) * in_outer
        blend_rgb(sub, in_lap_hem, PAL["navy_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.0115, 0.0135, np.abs(v - 0.0667))) * in_lap_hem, PAL["coral_trim"])
        blend_rgb(sub, (1.0 - smoothstep(0.0105, 0.0125, np.abs(v - 0.0330))) * in_lap_hem, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.0050, np.abs(v - 0.1015))) * in_outer, PAL["navy_ink"])
        # Crisp vertical white + coral piping strictly along the inner front edge (`u < 0.16`, above bottom hem!)
        above_lap_hem = smoothstep(0.100, 0.1025, v) * in_outer
        blend_rgb(sub, (1.0 - smoothstep(0.156, 0.164, u)) * above_lap_hem, PAL["navy_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.120, 0.128, u)) * above_lap_hem, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.068, 0.076, u)) * above_lap_hem, PAL["coral_trim"])
        blend_rgb(sub, (1.0 - smoothstep(0.034, 0.042, u)) * above_lap_hem, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.016, u)) * above_lap_hem, PAL["navy_mid"])
        # 2 dark metal snap buttons on upper lapel corner!
        for by_s in (0.72, 0.62):
            d_btn = np.sqrt(((u - 0.12) / 0.045) ** 2 + ((v - by_s) / 0.022) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.10, d_btn)) * in_outer, PAL["charcoal_ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.40, 0.65, d_btn)) * in_outer, PAL["silver_shd"])
        apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=38.0, weave_freq_v=145.0, fleece_mottle=0.012, seed=29)
        # Clean uniform single-color dark-navy inner lapel lining!
        blend_rgb(sub, in_inner, PAL["navy_shd"])
    else:
        # Male: Warm taupe-brown vertical button plackets with stitched border & crisp crimson waistband cap
        sub[..., :3] = PAL["taupe_mid"]
        blend_rgb(sub, (1.0 - smoothstep(0.15, 0.55, np.abs(u - 0.45))) * in_outer * 0.40, PAL["taupe_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.minimum(u, 1.0 - u))) * in_outer * 0.68, PAL["taupe_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.045, np.minimum(u, 1.0 - u))) * in_outer * 0.85, PAL["taupe_ink"])
        # Crisp crimson/navy ribbed bottom cap aligned 1:1 with torso waistband at full 737 px portrait height!
        cap_bot = (1.0 - smoothstep(0.1155, 0.1180, v)) * in_outer
        blend_rgb(sub, cap_bot, PAL["crimson_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.0155, 0.0175, np.abs(v - 0.0560))) * cap_bot, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0045, np.abs(v - 0.1170))) * in_outer, PAL["crimson_ink"])
        # Subtle round brass button pads painted cleanly on outer placket (reinforced by 3D buttons!)
        for by_s in (0.24, 0.41, 0.58):
            d_btn = np.sqrt(((u - 0.46) / 0.16) ** 2 + ((v - by_s) / 0.026) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.12, d_btn)) * in_outer, PAL["taupe_ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.55, 0.82, d_btn)) * in_outer, PAL["bronze_mid"])
            blend_rgb(sub, (1.0 - smoothstep(0.25, 0.50, d_btn)) * in_outer, PAL["bronze_lit"])
        apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=35.0, weave_freq_v=145.0, fleece_mottle=0.012, seed=31)
        # Clean uniform single-color inner placket wall!
        blend_rgb(sub, in_inner, PAL["taupe_shd"])

    # =========================================================================
    # ZONE C: Double-Walled Striped Varsity Rib Collar
    # Outer ribbed striped wall: v in [0.00, 0.85], Single-color inner wall (OutlineTaper=1.0): v in [0.87, 1.00]
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., 3] = 1.0
    in_c_out = 1.0 - smoothstep(0.84, 0.86, v)
    in_c_in = smoothstep(0.84, 0.86, v)

    sub[..., :3] = PAL["navy_mid"]
    # Knit ribbing vertically along collar
    c_rib = np.cos(u * 30.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_c_out * 0.25, PAL["navy_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, c_rib) * in_c_out * 0.45, PAL["navy_ink"])
    # Crisp varsity collar stripes (white + crimson red along upper collar band!)
    blend_rgb(sub, (1.0 - smoothstep(0.042, 0.058, np.abs(v - 0.60))) * in_c_out, PAL["white_pure"])
    blend_rgb(sub, (1.0 - smoothstep(0.048, 0.064, np.abs(v - 0.42))) * in_c_out, PAL["crimson_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.025, 0.040, np.abs(v - 0.24))) * in_c_out, PAL["white_pure"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, v)) * in_c_out, PAL["navy_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.015, weave_freq_u=65.0, weave_freq_v=50.0, fleece_mottle=0.010, seed=37)
    # Clean single-color inner collar wall (zero Z-fighting, zero stripes!)
    blend_rgb(sub, in_c_in, PAL["navy_shd"])

    # =========================================================================
    # ZONE POCKET: Female Studded Black Belt (v in [0..1]) / Male Crimson-Bordered Slanted Welt Pockets
    # =========================================================================
    sub, u, v = zone_slice(ZONE_POCKET)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["belt_leather"]
        blend_rgb(sub, (1.0 - smoothstep(0.12, 0.42, np.abs(v - 0.56))) * 0.42, PAL["belt_hi"])
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.10, np.minimum(v, 1.0 - v))) * 0.85, PAL["charcoal_ink"])
        # Silver metallic studs spaced cleanly along the front belt strap
        for su in (0.34, 0.40, 0.60, 0.66):
            for sv in (0.32, 0.68):
                d_st = np.sqrt(((u - su) / 0.016) ** 2 + ((v - sv) / 0.095) ** 2)
                blend_rgb(sub, 1.0 - smoothstep(0.70, 1.10, d_st), PAL["silver_lit"])
    else:
        # Male slanted crimson-bordered white welt pocket strip!
        sub[..., :3] = PAL["crimson_mid"]
        in_w = (1.0 - smoothstep(0.24, 0.30, np.abs(u - 0.50))) * (1.0 - smoothstep(0.32, 0.38, np.abs(v - 0.50)))
        blend_rgb(sub, in_w, PAL["cream_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.10, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.85, PAL["crimson_ink"])

    # =========================================================================
    # ZONE INNER TEE: Compact single-color inner collar bib (Charcoal V-rib Woman / Crimson rib Man)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_INNER_TEE)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["charcoal_mid"]
    else:
        sub[..., :3] = PAL["crimson_mid"]
        r_m = np.cos(u * 24.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.30, -0.90, r_m) * 0.30, PAL["crimson_shd"])

    # =========================================================================
    # ZONE NECK SKIN: Bare Anime Neck + Clavicle Skin (matching mannequin cheek median!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.70, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.65, skin_shd)

    # =========================================================================
    # ZONE TRIM: Silver Rectangular Belt Buckle (Female) / Bronze Snap Buttons (Male)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TRIM)
    sub[..., 3] = 1.0
    if not is_male:
        sub[..., :3] = PAL["silver_mid"]
        blend_rgb(sub, smoothstep(0.35, 0.85, v) * 0.55, PAL["silver_lit"])
        # Inner dark belt core inside the rectangular silver buckle frame!
        in_core = (1.0 - smoothstep(0.28, 0.33, np.abs(u - 0.50))) * (1.0 - smoothstep(0.24, 0.29, np.abs(v - 0.50)))
        blend_rgb(sub, in_core, PAL["belt_leather"])
        blend_rgb(sub, (1.0 - smoothstep(0.03, 0.08, np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v)))) * 0.80, PAL["charcoal_ink"])
    else:
        sub[..., :3] = PAL["bronze_mid"]
        r_b = np.sqrt((u - 0.50) ** 2 + (v - 0.50) ** 2)
        blend_rgb(sub, (1.0 - smoothstep(0.12, 0.32, r_b)) * 0.55, PAL["bronze_lit"])
        blend_rgb(sub, smoothstep(0.32, 0.48, r_b) * 0.72, PAL["bronze_shd"])

    # =========================================================================
    # ZONE SLEEVE: Puffy Varsity Blouson Sleeves + Baseball/Diamond Patches + Striped Ribbed Cuffs
    # u=0.50 = OUTER LATERAL ARM; v=0.00 = wrist cuff -> v=1.00 = shoulder cap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., 3] = 1.0
    in_slv_body = smoothstep(0.155, 0.165, v)
    in_cuff = 1.0 - smoothstep(0.156, 0.164, v)

    if not is_male:
        # FEMALE SLEEVES: Warm cream/stone-beige varsity sleeves + baseball patch + diamond emblem!
        sub[..., :3] = PAL["cream_mid"]
        outer_hi = (1.0 - smoothstep(0.08, 0.35, np.abs(u - 0.50))) * smoothstep(0.24, 0.82, v)
        blend_rgb(sub, outer_hi * 0.50, PAL["cream_lit"])
        inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
        blend_rgb(sub, inner_arm * 0.55, PAL["cream_shd"])

        # Upper shoulder navy raglan join cap (v in [0.89, 1.00]) transitioning cleanly into navy torso!
        in_sh_cap = smoothstep(0.885, 0.905, v)
        blend_rgb(sub, in_sh_cap, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.895))) * 0.85, PAL["navy_ink"])

        # Sleeve baseball circular patch & forearm diamond emblem redacted to clean base cream sleeves!

        # Soft cel sleeve folds applied OVER patches & cream cloth!
        paint_cel_fold(sub, u, v, (0.08, 0.58), (0.20, 0.55), (0.34, 0.50),
                       shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.60,
                       ink_rgb=PAL["cream_ink"], shadow_tint=(0.76, 0.74, 0.74), highlight_tint=(1.08, 1.08, 1.09))
        paint_cel_fold(sub, u, v, (0.92, 0.58), (0.80, 0.55), (0.66, 0.50),
                       shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                       shadow_side=1.0, shadow_strength=0.52, highlight_strength=0.30, ink_strength=0.60,
                       ink_rgb=PAL["cream_ink"], shadow_tint=(0.76, 0.74, 0.74), highlight_tint=(1.08, 1.08, 1.09))
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.160, v_top=0.35, num_pleats=8, phase_offset=0.35,
            shadow_strength=0.48, highlight_strength=0.30, ink_rgb=PAL["cream_ink"],
            shadow_tint=(0.75, 0.74, 0.75), highlight_tint=(1.08, 1.08, 1.09), ink_strength=0.50,
        )

        # Striped ribbed wrist cuff (crimson top -> dark navy -> cream -> dark navy -> crimson!)
        blend_rgb(sub, in_cuff, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.022, np.abs(v - 0.135))) * in_cuff, PAL["crimson_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.020, 0.028, np.abs(v - 0.080))) * in_cuff, PAL["cream_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.022, np.abs(v - 0.025))) * in_cuff, PAL["crimson_mid"])
        c_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.90, c_wave) * in_cuff * 0.42, PAL["navy_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160)), PAL["navy_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, v), PAL["navy_ink"])
    else:
        # MALE SLEEVES: Deep midnight-navy varsity sleeves + royal-blue upper band + crimson/white baseball patch!
        sub[..., :3] = PAL["navy_mid"]
        outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * smoothstep(0.22, 0.78, v)
        blend_rgb(sub, outer_hi * 0.52, PAL["navy_lit"])
        inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
        blend_rgb(sub, inner_arm * 0.55, PAL["navy_shd"])

        # Upper shoulder cream raglan transition cap (v in [0.835, 1.00]) matching cream torso (Manekin ref!)
        in_sh_cap = smoothstep(0.830, 0.848, v)
        blend_rgb(sub, in_sh_cap, PAL["cream_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.838))) * 0.85, PAL["navy_ink"])

        # Crisp royal-blue upper-arm band (v in [0.76, 0.835]) just below cream shoulder cap (Manekin ref!)
        in_royal_band = smoothstep(0.755, 0.768, v) * (1.0 - smoothstep(0.830, 0.842, v))
        blend_rgb(sub, in_royal_band, PAL["royal_blue"])
        blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.760))) * 0.82, PAL["navy_ink"])

        # Crimson & white horizontal armband stripe across outer upper arm (v ~ 0.67..0.72) — razor-crisp edges!
        in_strap = (1.0 - smoothstep(0.022, 0.025, np.abs(v - 0.695))) * (1.0 - smoothstep(0.246, 0.252, np.abs(u - 0.50)))
        in_strap_w = (1.0 - smoothstep(0.009, 0.012, np.abs(v - 0.695))) * (1.0 - smoothstep(0.232, 0.238, np.abs(u - 0.50)))
        blend_rgb(sub, in_strap, PAL["crimson_mid"])
        blend_rgb(sub, in_strap_w, PAL["white_pure"])

        # Baseball circular sleeve patch redacted to clean base navy sleeve!

        # Subtle royal-blue panel accent along lower outer forearm (Manekin ref!)
        d_fpanel = _sd_polygon(u, v, [(0.36, 0.17), (0.64, 0.17), (0.60, 0.45), (0.40, 0.45)])
        blend_rgb(sub, (1.0 - smoothstep(-0.008, 0.010, d_fpanel)) * 0.35, PAL["royal_shd"])

        # Soft cel sleeve folds
        paint_cel_fold(sub, u, v, (0.08, 0.56), (0.20, 0.53), (0.34, 0.48),
                       shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                       shadow_side=-1.0, shadow_strength=0.55, highlight_strength=0.35, ink_strength=0.68,
                       ink_rgb=PAL["navy_ink"])
        paint_cel_fold(sub, u, v, (0.92, 0.56), (0.80, 0.53), (0.66, 0.48),
                       shadow_width=0.036, highlight_width=0.024, ink_width=0.0032,
                       shadow_side=1.0, shadow_strength=0.55, highlight_strength=0.35, ink_strength=0.68,
                       ink_rgb=PAL["navy_ink"])
        paint_gathered_drape_zone(
            sub, u, v, v_cuff=0.160, v_top=0.35, num_pleats=8, phase_offset=0.35,
            shadow_strength=0.52, highlight_strength=0.34, ink_rgb=PAL["navy_ink"],
            shadow_tint=(0.62, 0.65, 0.74), highlight_tint=(1.16, 1.16, 1.20), ink_strength=0.55,
        )

        # Male crimson-red ribbed wrist cuff with diagonal dark-navy stripe accent!
        blend_rgb(sub, in_cuff, PAL["crimson_mid"])
        c_wave = np.cos(u * 20.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, c_wave) * in_cuff * 0.28, PAL["crimson_lit"])
        blend_rgb(sub, smoothstep(-0.15, -0.85, c_wave) * in_cuff * 0.48, PAL["crimson_shd"])
        d_diag = np.abs((u - 0.50) * 0.9 - (v - 0.08) * 1.4)
        blend_rgb(sub, (1.0 - smoothstep(0.038, 0.052, d_diag)) * in_cuff, PAL["navy_mid"])
        blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.160)), PAL["crimson_ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.005, 0.011, v), PAL["crimson_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.016, weave_freq_u=140.0, weave_freq_v=110.0, fleece_mottle=0.012, seed=47)

    # =========================================================================
    # ZONE PELVIS: Indigo Denim Cuffed Shorts (Female) / Indigo-Navy Baseball Shorts (Male)
    # u=0.50 FRONT CENTER, u=0.25 CHAR-RIGHT HIP, u=0.75 CHAR-LEFT HIP, u=0/1 BACK CENTER
    # =========================================================================
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., 3] = 1.0
    d_lit = PAL["denim_man_lit"] if is_male else PAL["denim_lit"]
    d_mid = PAL["denim_man_mid"] if is_male else PAL["denim_mid"]
    d_shd = PAL["denim_man_shd"] if is_male else PAL["denim_shd"]
    sub[..., :3] = d_mid

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, d_lit)
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, d_lit)
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.42, d_shd)

    # Fly seam + subtle denim hip Y-folds
    paint_seam_line(sub, u, v, (0.50, 0.92), (0.50, 0.50), (0.50, 0.14),
                    width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.80)
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.43, 0.35), (0.35, 0.52),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.50, 0.20), (0.57, 0.35), (0.65, 0.52),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.34, ink_strength=0.52,
                   ink_rgb=PAL["denim_ink"])

    # Continuous outer side stripe widths matched 1:1 between ZONE_PELVIS & ZONE_BOTTOM!
    STRIPE_OUT_HW = 0.056 if is_male else 0.000
    STRIPE_IN_HW = 0.026 if is_male else 0.000
    if not is_male:
        # Manekina signature arched cream/tan pocket piping + vertical diamond-tip decorative pocket straps!
        for sgn in (-1.0, 1.0):
            # Curved tan pocket trim sweeping from waistband down toward outer hip
            p0 = (0.50 + sgn * 0.068, 0.88)
            p1 = (0.50 + sgn * 0.115, 0.32)
            p2 = (0.50 + sgn * 0.180, 0.24)
            # Draw thick arched tan piping band via segment chain
            for k in range(8):
                ta = k / 8.0
                tb = (k + 1) / 8.0
                ma, mb = 1.0 - ta, 1.0 - tb
                ax = ma * ma * p0[0] + 2 * ma * ta * p1[0] + ta * ta * p2[0]
                ay = ma * ma * p0[1] + 2 * ma * ta * p1[1] + ta * ta * p2[1]
                bx = mb * mb * p0[0] + 2 * mb * tb * p1[0] + tb * tb * p2[0]
                by = mb * mb * p0[1] + 2 * mb * tb * p1[1] + tb * tb * p2[1]
                d_arch = _sd_segment(u, v, ax, ay, bx, by)
                blend_rgb(sub, 1.0 - smoothstep(0.015, 0.021, d_arch), PAL["denim_ink"])
                blend_rgb(sub, 1.0 - smoothstep(0.010, 0.015, d_arch), PAL["pocket_tan"])
            # Vertical white-bordered dark-navy decorative tab strap with crimson diamond tip!
            tx = 0.50 + sgn * 0.112
            d_tab = _sd_segment(u, v, tx, 0.62, tx, 0.10)
            blend_rgb(sub, 1.0 - smoothstep(0.014, 0.020, d_tab), PAL["white_pure"])
            blend_rgb(sub, 1.0 - smoothstep(0.007, 0.012, d_tab), PAL["charcoal_mid"])
            d_gem = _sd_diamond(u, v, tx, 0.12, 0.014, 0.085)
            blend_rgb(sub, 1.0 - smoothstep(-0.08, 0.08, d_gem), PAL["crimson_mid"])
    else:
        # Male continuous razor-straight crimson+white outer side piping from pelvis into knee shorts!
        for u_hip in (0.25, 0.75):
            du_h = np.abs(u - u_hip)
            blend_rgb(sub, 1.0 - smoothstep(STRIPE_OUT_HW, STRIPE_OUT_HW + 0.008, du_h), PAL["white_pure"])
            blend_rgb(sub, 1.0 - smoothstep(STRIPE_IN_HW, STRIPE_IN_HW + 0.008, du_h), PAL["crimson_mid"])
        # Slanted front pocket seams
        paint_seam_line(sub, u, v, (0.39, 0.88), (0.37, 0.60), (0.36, 0.32),
                        width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.72)
        paint_seam_line(sub, u, v, (0.61, 0.88), (0.63, 0.60), (0.64, 0.32),
                        width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.72)

    # Back pockets + center back seam
    paint_seam_line(sub, u, v, (0.005, 0.92), (0.005, 0.50), (0.005, 0.08),
                    width=0.0032, ink_rgb=PAL["denim_ink"], ink_strength=0.72)
    for bp_u in (0.10, 0.90):
        d_bp = _sd_polygon(u, v, [(bp_u - 0.055, 0.74), (bp_u + 0.055, 0.74), (bp_u + 0.048, 0.34), (bp_u, 0.22), (bp_u - 0.048, 0.34)])
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.008, np.abs(d_bp))) * 0.75, PAL["denim_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=170.0, weave_freq_v=80.0, fleece_mottle=0.018, seed=53)

    # =========================================================================
    # ZONE BOTTOM: Cuffed Indigo Denim Shorts (Woman) / Knee-Length Cuffed Baseball Shorts (Man)
    # u=0.50 = OUTER LATERAL LEG; u=0.75 = FRONT; u=0.25 = BACK; u=0/1 = INNER INSEAM
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    sub[..., 3] = 1.0
    sub[..., :3] = d_mid

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.58, d_shd)
    front_sheen = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * smoothstep(0.16, 0.90, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.16, 0.85, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), d_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["denim_ink"])

    du_side = np.abs(u - 0.50)
    cuff_v = 0.245 if not is_male else 0.165
    in_cuff_bot = 1.0 - smoothstep(cuff_v - 0.008, cuff_v + 0.008, v)
    above_cuff = smoothstep(cuff_v - 0.005, cuff_v + 0.008, v)

    if is_male:
        # Continuous outer side crimson+white piping (outer diamond logo redacted to clean straight stripe!)
        blend_rgb(sub, (1.0 - smoothstep(STRIPE_OUT_HW, STRIPE_OUT_HW + 0.008, du_side)) * above_cuff, PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(STRIPE_IN_HW, STRIPE_IN_HW + 0.008, du_side)) * above_cuff, PAL["crimson_mid"])
    else:
        # Manekina denim pocket subtle vertical topstitch seam aligned cleanly below pelvis pocket strap
        paint_seam_line(sub, u, v, (0.66, 0.98), (0.64, 0.74), (0.63, 0.42),
                        width=0.0030, ink_rgb=PAL["denim_ink"], ink_strength=0.45)

    # Soft cloth shorts folds (shaded OVER denim & side stripes!)
    paint_cel_fold(sub, u, v, (0.88, 0.86), (0.80, 0.58), (0.74, cuff_v + 0.06),
                   shadow_width=0.044, highlight_width=0.032, ink_width=0.0030,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.34, ink_strength=0.48,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.70, 0.80), (0.67, 0.52), (0.64, cuff_v + 0.05),
                   shadow_width=0.034, highlight_width=0.026, ink_width=0.0026,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.28, ink_strength=0.42,
                   ink_rgb=PAL["denim_ink"])
    paint_cel_fold(sub, u, v, (0.16, 0.82), (0.23, 0.54), (0.28, cuff_v + 0.05),
                   shadow_width=0.042, highlight_width=0.030, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.30, ink_strength=0.46,
                   ink_rgb=PAL["denim_ink"])

    # Wide crisp off-white rolled cuff at bottom of shorts!
    blend_rgb(sub, in_cuff_bot, PAL["cuff_white"])
    # Subtle soft cylindrical shadow on lower/inner roll of white cuff
    blend_rgb(sub, (1.0 - smoothstep(0.01, 0.07, v)) * in_cuff_bot * 0.55, PAL["cuff_shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * in_cuff_bot * 0.45, PAL["cuff_shd"])
    if not is_male:
        # Subtle warm tan vertical seam stripe on outer side of female white cuff (Manekina ref!)
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.026, du_side)) * in_cuff_bot * 0.65, PAL["pocket_tan"])
    # Crisp dark seam line right where denim turns into the rolled white cuff + bottom edge
    blend_rgb(sub, 1.0 - smoothstep(0.005, 0.013, np.abs(v - cuff_v)), PAL["denim_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.012, v)) * 0.85, PAL["denim_ink"])

    apply_soft_fabric_weave(sub, u, v, strength=0.022, weave_freq_u=160.0, weave_freq_v=150.0, fleece_mottle=0.018, seed=61)

    # =========================================================================
    # ZONE BARE LEG: Anatomical Bare Skin (+ Male dark charcoal compression shorts hem at top!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BARE_LEG)
    sub[..., :3] = skin_base
    sub[..., 3] = 1.0
    # Subtle inner-leg skin form shading
    blend_rgb(sub, (1.0 - smoothstep(0.05, 0.22, np.minimum(u, 1.0 - u))) * 0.35, skin_shd)
    if is_male:
        # Manekin dark charcoal athletic compression shorts peeking below the white knee cuffs!
        in_comp = smoothstep(0.68, 0.70, v)
        blend_rgb(sub, in_comp, PAL["charcoal_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.08, 0.26, np.abs(u - 0.72))) * in_comp * 0.42, PAL["charcoal_lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.69))) * 0.85, PAL["charcoal_ink"])
        # Subtle cast shadow on shin right below compression hem
        blend_rgb(sub, smoothstep(0.58, 0.68, v) * (1.0 - in_comp) * 0.55, skin_shd)

    # =========================================================================
    # ZONE SOCK: Female Tall White Red-Striped Socks + Cobalt/Black Baseball Shin Gaiters!
    #            Male Dark Navy Crew Socks with Crimson Ribbed Tops!
    # u=0.50 = FRONT SHIN, u=0/1 = BACK CALF
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., 3] = 1.0
    if not is_male:
        # Female: Tall white athletic sock (top band v in [0.76, 1.00]) + sporty cobalt/charcoal shin gaiter (v in [0.00, 0.76])!
        sub[..., :3] = PAL["charcoal_mid"]
        # Front cobalt-blue sculpted shin-guard panel!
        front_shin = (1.0 - smoothstep(0.22, 0.27, np.abs(u - 0.50))) * (1.0 - smoothstep(0.72, 0.76, v))
        blend_rgb(sub, front_shin, PAL["royal_blue"])
        blend_rgb(sub, (1.0 - smoothstep(0.04, 0.14, np.abs(u - 0.50))) * front_shin * 0.50, PAL["royal_lit"])
        # White/ice-grey angled gaiter collar trim + chevron fold flap at top of shin guard (`v ~ 0.64..0.76`)
        v_flap = 0.72 - 0.08 * np.abs(u - 0.50)
        g_rim = 1.0 - smoothstep(0.024, 0.036, np.abs(v - v_flap))
        blend_rgb(sub, g_rim, PAL["cuff_white"])
        blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - (v_flap + 0.030)))), PAL["charcoal_ink"])
        blend_rgb(sub, (1.0 - smoothstep(0.007, 0.016, np.abs(v - (v_flap - 0.030)))), PAL["charcoal_ink"])
        # Side gaiter seam + soft shin-guard crease
        blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(np.abs(u - 0.50) - 0.245))) * (1.0 - smoothstep(0.72, 0.76, v)), PAL["cuff_white"])
        # White ribbed sock peeking above the gaiter (`v in [0.76, 1.00]`) with signature crimson & navy stripes!
        in_sock_top = smoothstep(0.755, 0.770, v)
        blend_rgb(sub, in_sock_top, PAL["sock_white"])
        s_rib = np.cos(u * 22.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(-0.20, -0.90, s_rib) * in_sock_top * 0.28, PAL["sock_shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.020, 0.032, np.abs(v - 0.89))) * in_sock_top, PAL["crimson_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.024, np.abs(v - 0.82))) * in_sock_top, PAL["navy_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, 1.0 - v)) * 0.65, PAL["charcoal_ink"])
    else:
        # Male: Dark navy ribbed crew socks with crimson top cuff stripe!
        sub[..., :3] = PAL["navy_mid"]
        s_rib = np.cos(u * 22.0 * math.pi * 2.0)
        blend_rgb(sub, smoothstep(0.15, 0.85, s_rib) * 0.28, PAL["navy_lit"])
        blend_rgb(sub, smoothstep(-0.20, -0.90, s_rib) * 0.52, PAL["navy_ink"])
        # Crimson cuff accent near ankle/top
        blend_rgb(sub, (1.0 - smoothstep(0.030, 0.045, np.abs(v - 0.84))), PAL["crimson_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.018, 0.030, np.abs(v - 0.74))), PAL["white_pure"])
        blend_rgb(sub, (1.0 - smoothstep(0.014, 0.028, 1.0 - v)) * 0.65, PAL["navy_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.014, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.010, seed=71)

    # =========================================================================
    # ZONE SHOE: Chunky Streetwear Sneakers (Female White/Grey/Charcoal; Male Navy/Crimson/White)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., 3] = 1.0
    if not is_male:
        # Female: Clean chunky white/light-grey streetwear sneakers with dark serrated lug outsole!
        sub[..., :3] = PAL["shoe_white"]
        # Chunky midsole + serrated dark charcoal lug outsole
        blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_grey"])
        lug_wave = 0.028 * np.sin(u * 18.0 * math.pi * 2.0)
        blend_rgb(sub, 1.0 - smoothstep(0.115 + lug_wave, 0.135 + lug_wave, v), PAL["shoe_tread"])
        blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.29)), PAL["charcoal_ink"])
        # Dark toe-cap bumper + subtle grey side swoop overlays
        toe_cap = (1.0 - smoothstep(0.14, 0.17, np.abs(u - 0.50))) * smoothstep(0.29, 0.31, v) * (1.0 - smoothstep(0.46, 0.50, v))
        blend_rgb(sub, toe_cap, PAL["shoe_dark"])
        side_ov = smoothstep(0.32, 0.36, v) * (1.0 - smoothstep(0.64, 0.68, v)) * smoothstep(0.16, 0.20, np.abs(u - 0.50)) * (1.0 - smoothstep(0.38, 0.42, np.abs(u - 0.50)))
        blend_rgb(sub, side_ov, PAL["shoe_grey"])
        # Tongue + crisp dark laces
        tongue = (1.0 - smoothstep(0.10, 0.12, np.abs(u - 0.50))) * smoothstep(0.50, 0.54, v)
        blend_rgb(sub, tongue, PAL["white_pure"])
        for lv in (0.58, 0.67, 0.76):
            dl = _sd_segment(u, v, 0.41, lv, 0.59, lv)
            blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["charcoal_ink"])
        collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
        blend_rgb(sub, collar, PAL["shoe_dark"])
    else:
        # Male: Chunky dark-navy / burgundy athletic high-top sneakers with light-grey lugged sole & straps!
        sub[..., :3] = PAL["navy_mid"]
        # Light-grey chunky serrated sole + dark tread base
        blend_rgb(sub, 1.0 - smoothstep(0.28, 0.30, v), PAL["shoe_grey"])
        lug_wave = 0.024 * np.sin(u * 18.0 * math.pi * 2.0)
        blend_rgb(sub, 1.0 - smoothstep(0.095 + lug_wave, 0.115 + lug_wave, v), PAL["shoe_tread"])
        blend_rgb(sub, 1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.29)), PAL["navy_ink"])
        # Burgundy / crimson heel & upper ankle panel + royal-blue midfoot strap!
        heel_burg = (1.0 - smoothstep(0.18, 0.22, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.33, v)
        blend_rgb(sub, heel_burg, PAL["shoe_burgundy"])
        strap_r = smoothstep(0.46, 0.49, v) * (1.0 - smoothstep(0.58, 0.61, v))
        blend_rgb(sub, strap_r, PAL["royal_blue"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, np.abs(v - 0.48))) * 0.85, PAL["silver_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.016, np.abs(v - 0.60))) * 0.85, PAL["navy_ink"])
        # Crimson padded collar rim + dark laces
        tongue = (1.0 - smoothstep(0.10, 0.12, np.abs(u - 0.50))) * smoothstep(0.52, 0.56, v)
        blend_rgb(sub, tongue, PAL["navy_shd"])
        for lv in (0.60, 0.69, 0.78):
            dl = _sd_segment(u, v, 0.42, lv, 0.58, lv)
            blend_rgb(sub, (1.0 - smoothstep(0.012, 0.022, dl)) * tongue, PAL["white_pure"])
        collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
        blend_rgb(sub, collar, PAL["crimson_mid"])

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


def build_double_walled_panel(
    name: str,
    outer_grid: list[list[Vector]],
    inner_grid: list[list[Vector]],
    v_coords: list[float],
    zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn,
    outer_v_max: float = 0.82,
    inner_v_val: float = 0.94,
    outer_taper: float = 0.10,
) -> bpy.types.Object:
    """Build a closed double-walled 3D garment panel (outer cloth + thick rim + single-color inner wall).

    Inner faces map to `v = inner_v_val` (single-color lining) with `OutlineTaper = 1.0` (`uv1.y = 0.0`)
    so outer/inner inverted hulls NEVER Z-fight!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(outer_grid)
    nu = len(outer_grid[0])
    ov = [[bm.verts.new(p) for p in row] for row in outer_grid]
    iv = [[bm.verts.new(p) for p in row] for row in inner_grid]

    def add_quad(vs, uvs, taper):
        f = bm.faces.new(vs)
        for lp, uv in zip(f.loops, uvs):
            lp[uv_layer].uv = uv
            lp[taper_layer].uv = (1.0, 1.0 - taper)

    # Outer front faces (mapped cleanly to [0..outer_v_max])
    for r in range(nv - 1):
        v0 = v_coords[r] * outer_v_max
        v1 = v_coords[r + 1] * outer_v_max
        for c in range(nu - 1):
            u0 = c / float(nu - 1)
            u1 = (c + 1) / float(nu - 1)
            add_quad(
                (ov[r][c], ov[r][c + 1], ov[r + 1][c + 1], ov[r + 1][c]),
                (zone_uv(u0, v0, zone), zone_uv(u1, v0, zone), zone_uv(u1, v1, zone), zone_uv(u0, v1, zone)),
                outer_taper,
            )

    # Inner lining faces (reversed winding, single-color inner_v_val, OutlineTaper=1.0 -> zero inner outline!)
    for r in range(nv - 1):
        for c in range(nu - 1):
            u0 = c / float(nu - 1)
            u1 = (c + 1) / float(nu - 1)
            add_quad(
                (iv[r][c + 1], iv[r][c], iv[r + 1][c], iv[r + 1][c + 1]),
                (
                    zone_uv(u1, inner_v_val, zone),
                    zone_uv(u0, inner_v_val, zone),
                    zone_uv(u0, inner_v_val, zone),
                    zone_uv(u1, inner_v_val, zone),
                ),
                1.0,
            )

    # Stitch all 4 perimeter rims cleanly (closed solid cloth thickness!)
    # Front opening edge (c = 0)
    for r in range(nv - 1):
        v0 = v_coords[r] * outer_v_max
        v1 = v_coords[r + 1] * outer_v_max
        add_quad(
            (iv[r][0], ov[r][0], ov[r + 1][0], iv[r + 1][0]),
            (zone_uv(0.01, v0, zone), zone_uv(0.02, v0, zone), zone_uv(0.02, v1, zone), zone_uv(0.01, v1, zone)),
            outer_taper,
        )
    # Outer merge edge (c = nu - 1)
    for r in range(nv - 1):
        v0 = v_coords[r] * outer_v_max
        v1 = v_coords[r + 1] * outer_v_max
        add_quad(
            (ov[r][nu - 1], iv[r][nu - 1], iv[r + 1][nu - 1], ov[r + 1][nu - 1]),
            (zone_uv(0.98, v0, zone), zone_uv(0.99, v0, zone), zone_uv(0.99, v1, zone), zone_uv(0.98, v1, zone)),
            1.0,
        )
    # Bottom hem rim (r = 0)
    for c in range(nu - 1):
        u0 = c / float(nu - 1)
        u1 = (c + 1) / float(nu - 1)
        add_quad(
            (iv[0][c], iv[0][c + 1], ov[0][c + 1], ov[0][c]),
            (zone_uv(u0, 0.01, zone), zone_uv(u1, 0.01, zone), zone_uv(u1, 0.02, zone), zone_uv(u0, 0.02, zone)),
            outer_taper,
        )
    # Top shoulder rim (r = nv - 1)
    for c in range(nu - 1):
        u0 = c / float(nu - 1)
        u1 = (c + 1) / float(nu - 1)
        add_quad(
            (ov[nv - 1][c], ov[nv - 1][c + 1], iv[nv - 1][c + 1], iv[nv - 1][c]),
            (zone_uv(u0, inner_v_val, zone), zone_uv(u1, inner_v_val, zone), zone_uv(u1, inner_v_val, zone), zone_uv(u0, inner_v_val, zone)),
            1.0,
        )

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
    for k, (r_s, h_s) in enumerate(((radius * 0.92, -thickness * 0.3), (radius, thickness * 0.35), (radius * 0.85, thickness))):
        ring = [
            center + n_ax * h_s + u_ax * (math.cos(2.0 * math.pi * iu / nu) * r_s) + v_ax * (math.sin(2.0 * math.pi * iu / nu) * r_s)
            for iu in range(nu)
        ]
        rings.append(ring)
    return build_loft_mesh(
        name, rings, zone, outfit_col, mat, bone_names, weight_fn,
        closed_u=True, taper_val=0.35, cap_bottom=True, cap_top=True,
    )


def audit_outfit_collection(outfit_col: bpy.types.Collection, top_obj: bpy.types.Object, collar_z_min: float, collar_rx_inner: float) -> dict[str, Any]:
    """Run automated Phase 2 symmetry & collar-intrusion audits before saving."""
    bone_counts: dict[str, int] = {}
    for obj in outfit_col.objects:
        if obj.type != "MESH":
            continue
        vg_names = {vg.index: vg.name for vg in obj.vertex_groups}
        for v in obj.data.vertices:
            for g in v.groups:
                if g.weight > 0.05:
                    bn = vg_names.get(g.group, "")
                    bone_counts[bn] = bone_counts.get(bn, 0) + 1

    sym_pairs = ["Arm", "Forearm", "Wrist", "Thigh", "Leg", "Foot"]
    sym_report = {}
    for limb in sym_pairs:
        lc = bone_counts.get(f"Left{limb}", 0)
        rc = bone_counts.get(f"Right{limb}", 0)
        sym_report[limb] = {"Left": lc, "Right": rc, "ok": (lc > 0 and lc == rc)}
        if lc == 0 or lc != rc:
            raise RuntimeError(f"Limb weight asymmetry detected for {limb}: Left={lc}, Right={rc}")

    # Verify 0 TopWhole vertices intrude inside the inner collar wall opening
    intruding = 0
    for v in top_obj.data.vertices:
        if v.co.z >= collar_z_min:
            r_xy = math.hypot(v.co.x, v.co.y)
            if r_xy < collar_rx_inner:
                intruding += 1

    return {
        "limbSymmetry": sym_report,
        "collarIntrudingVerts": intruding,
    }


# -----------------------------------------------------------------------------
# Main Garment Assembly for Grand Slam Passion (`beach` & `beach-man`)
# -----------------------------------------------------------------------------

def build_beach_body(body_key: str, out_stem: str) -> dict[str, Any]:
    is_male = body_key == "man"
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "beach"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_beach_atlas(template_atlas, atlas_path, is_male=is_male, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next((o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "beach"), None)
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
        t_hd = 0.14 * _sstep(neck_z + 0.01 * s, neck_z + 0.060 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_hips_only(_co: Vector) -> dict[str, float]:
        return {"Hips": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin (Keep Head + Hands/Wrists + 2.8 cm forearm tuck; cull 100% Chest/Arms/Legs/Feet!)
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
    # 2. Anatomical S-Curve Body Profile + 36-seg NeckSkin (capped 0.88 Head) + Compact InnerTee
    # -------------------------------------------------------------------------
    sh_half_x = abs(p_sh_l.x) + (0.015 if not is_male else 0.010)
    z_belt_mid = hips_z + 0.016 * s
    z_hem = (hips_z - 0.036 * s) if not is_male else (hips_z - 0.050 * s)
    z_rib_top = z_hem + 0.050 * s
    z_neck_rim = neck_z + 0.006 * s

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

    def torso_jacket_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.22) -> tuple[float, float, float]:
        # Keep ribcage strictly narrower than LeftArm.x for crisp arm-torso outline separation!
        ease_x = (0.009 if not is_male else 0.010) * s + extra_pad
        ease_f = (0.010 if not is_male else 0.011) * s + extra_pad
        ease_b = (0.011 if not is_male else 0.012) * s + extra_pad
        return body.torso_draped(z, ease_x=ease_x, ease_front=ease_f, ease_back=ease_b, waist_fill=waist_fill)

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so boy/girl refits never chop off the neck!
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

    # Compact 48-seg InnerTee collar bib strictly inside outer varsity collar footprint!
    # Female: dark charcoal V-neck ribbed collar; Male: crimson ribbed mock turtleneck collar!
    z_v_apex = z_neck_rim - (0.066 if not is_male else 0.052) * s
    z_tee_top = neck_z + (0.004 if not is_male else 0.016) * s
    n_tee_u = 48
    y_chest_v = abs(body.torso_bounds(z_v_apex)[0])
    tee_v_specs = [
        (0.00, z_v_apex - 0.018 * s, 0.036 * s, y_chest_v - 0.010 * s, 0.046 * s, 0),
        (0.24, z_v_apex - 0.002 * s, 0.048 * s, y_chest_v - 0.003 * s, 0.054 * s, 0),
        (0.50, z_v_apex + 0.018 * s, 0.058 * s, y_chest_v - 0.001 * s, 0.060 * s, 0),
        (0.74, neck_z - 0.014 * s,   0.064 * s, nk_r * 1.34,           0.060 * s, 0),
        (0.90, z_tee_top - 0.004 * s, nk_r * 1.15, nk_r * 1.13,        nk_r * 1.06, 1),
        (0.96, z_tee_top,            nk_r * 1.13, nk_r * 1.11,         nk_r * 1.04, 2),
        (1.00, z_tee_top - 0.004 * s, nk_r * 0.90, nk_r * 0.88,        nk_r * 0.84, 3),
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
                ef_tee = 0.0005 * s if (not is_male and f < 0.60) else 0.004 * s
                yf_b, yb_b, rx_b = body.torso_draped(z, ease_x=0.002 * s, ease_front=ef_tee, ease_back=0.002 * s, waist_fill=0.0)
                rx = min(rx_b, rx_cap)
                yf = max(yf_b, -yf_cap)
                yb = min(yb_b, yb_cap)
                if cf < 0.0:
                    yb = min(yb, 0.060 * s)
            x_p, y_p = body.eval_torso_xy(az, yf, yb, rx)
            scoop = (0.022 if not is_male else 0.008) * s * (max(0.0, cf) ** 1.65) * (f ** 1.25)
            ring_t.append(Vector((x_p, y_p, z - scoop)))
        tee_rings.append(ring_t)
    build_loft_mesh(
        f"{out_stem}_InnerTee", tee_rings, ZONE_INNER_TEE, outfit_col, mat,
        bone_names, w_torso, closed_u=True, taper_val=1.0,
    )

    # -------------------------------------------------------------------------
    # 3. ONE CONTINUOUS WELDED VARSITY JACKET + PUFFY SLEEVES MANIFOLD
    # -------------------------------------------------------------------------
    n_u = 48
    v_levels = [
        (0.000, z_hem + 0.003 * s,     -0.005 * s, 0.0, 0.0, 0.14),  # 0
        (0.008, z_hem,                 0.004 * s,  0.0, 0.0, 0.14),  # 1 ribbed hem
        (0.068, z_hem + 0.025 * s,     0.004 * s,  0.0, 0.0, 0.14),  # 2
        (0.128, z_rib_top - 0.003 * s, 0.004 * s,  0.0, 0.0, 0.16),  # 3
        (0.142, z_rib_top + 0.003 * s, 0.008 * s,  0.4, 0.3, 0.22),  # 4 blouson lip
        (0.175, z_rib_top + 0.020 * s, 0.011 * s,  0.8, 0.6, 0.24),  # 5 peak blouson
        (0.230, z_rib_top + 0.050 * s, 0.008 * s,  0.6, 0.5, 0.30),  # 6
        (0.310, z_rib_top + 0.090 * s, 0.005 * s,  0.3, 0.4, 0.30),  # 7 waist S-curve (smooth varsity drape!)
        (0.415, z_rib_top + 0.140 * s, 0.003 * s,  0.15, 0.25, 0.26),# 8
        (0.530, z_rib_top + 0.196 * s, 0.002 * s,  0.0, 0.15, 0.15), # 9
        (0.640, sh_z - 0.088 * s,      0.001 * s,  0.0, 0.10, 0.14), # 10 <- armhole bottom
        (0.735, sh_z - 0.042 * s,      0.001 * s,  0.0, 0.0, 0.12),  # 11
        (0.820, sh_z - 0.004 * s,      0.000 * s,  0.0, 0.0, 0.09),  # 12
        (0.895, sh_z + 0.016 * s,      -0.001 * s, 0.0, 0.0, 0.05),  # 13
        (0.955, sh_z + 0.032 * s,      -0.002 * s, 0.0, 0.0, 0.02),  # 14 <- armhole top (outside collar!)
        (0.985, sh_z + 0.014 * s,      -0.001 * s, 0.0, 0.0, 0.00),  # 15 neckline strictly outside inner collar
        (1.000, sh_z + 0.000 * s,      -0.003 * s, 0.0, 0.0, 0.00),  # 16 hidden return
    ]

    # Precompute top thigh outer X for tangent hip alignment
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    top_leg_ease_x = (0.014 if not is_male else 0.012) * s
    x_outer_top_leg = bc_x_ref + rx_leg_ref + top_leg_ease_x + (0.004 * s if not is_male else 0.002 * s)
    rx_sh_top = max(0.096 * s if not is_male else 0.108 * s, body.torso_bounds(sh_z + 0.016 * s)[2])

    # Front open window angular half-width where TopWhole recesses cleanly into the inner baseball jersey/shirt!
    open_az_rad = math.radians(39.0 if not is_male else 26.0)
    torso_rings = []
    torso_vs = []
    for v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill in v_levels:
        yf, yb, rx = torso_jacket_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        if 0.005 <= v_uv <= 0.38:
            hem_w = 1.0 - _sstep(0.145, 0.38, v_uv)
            rx = max(rx, x_outer_top_leg * (0.94 + 0.06 * hem_w) + (0.002 * s if v_uv < 0.14 else 0.005 * s) * hem_w)
        if v_uv >= 0.94:
            rx = max(rx, rx_sh_top)
            yb = max(yb, abs(body.torso_bounds(sh_z - 0.01 * s)[1]) + 0.013 * s)

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            abs_az = abs(az)
            w_mod = (
                0.0032 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.4) + 0.35 * math.sin(11.0 * az))
                + 0.0020 * s * drape_amt * math.sin(5.0 * az + v_uv * 9.0) * (abs(math.sin(az)) ** 0.7)
            )
            # Smooth physical recess in front center window so inner baseball jersey/shirt sits
            # authentically behind the outer varsity jacket front panels while staying +5 mm outside InnerTee!
            # Keep recess active through v_uv=1.0 so upper neckline rings NEVER fold forward over the chest!
            recess_mask = 1.0 - _sstep(open_az_rad - 0.12, open_az_rad + 0.08, abs_az)
            recess_depth = (0.0045 if not is_male else 0.0055) * s * recess_mask
            yf_cur = yf
            if v_uv >= 0.94 and recess_mask < 0.5:
                yf_cur = min(yf_cur, -abs(body.torso_bounds(z_v_apex)[0]) - 0.008 * s)
            x_p, y_p = body.eval_torso_xy(az, yf_cur - w_mod + recess_depth, yb + w_mod, rx + w_mod)

            z_cur = z_ring
            # For Female: front center crimson jersey tucks cleanly into the waist belt (`z_belt_mid`),
            # while the open navy varsity jacket sides & back drape ~4.8 cm lower over the hips!
            if (not is_male) and v_uv < 0.28:
                t_low = 1.0 - _sstep(0.00, 0.28, v_uv)
                t_front_tuck = 1.0 - _sstep(open_az_rad - 0.10, open_az_rad + 0.10, abs_az)
                z_cur += (z_belt_mid - z_hem) * t_low * t_front_tuck

            if v_uv > 0.70:
                front_v = max(0.0, math.cos(az)) ** 1.95
                back_v = max(0.0, -math.cos(az)) ** 1.45
                drop_f = max(0.074 * s, (z_ring - (z_v_apex - 0.024 * s)))
                drop_b = max(0.032 * s, (z_ring - (sh_z - 0.010 * s)))
                t_top = _sstep(0.70, 0.965, v_uv)
                z_cur -= (drop_f * front_v + drop_b * back_v) * t_top
            if v_uv < 0.20:
                z_cur -= max(0.0, -math.cos(az)) * 0.006 * s * (1.0 - v_uv / 0.20)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # 24-segment concentric puffy varsity blouson sleeves + 3-ring rounded anime deltoid dome!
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
        slv_profile = [
            (p_el.lerp(p_wr, 0.995), 0.022 * s * k_m, 0.000, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.985), 0.028 * s * k_m, 0.012, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.900), 0.030 * s * k_m, 0.085, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.815), 0.032 * s * k_m, 0.158, 0.0, 0.0, None),
            (p_el.lerp(p_wr, 0.785), 0.044 * s * k_m, 0.185, 0.4, 0.3, None),
            (p_el.lerp(p_wr, 0.720), 0.054 * s * k_m, 0.240, 0.8, 0.6, None),
            (p_el.lerp(p_wr, 0.630), 0.057 * s * k_m, 0.310, 0.7, 0.6, None),
            (p_el.lerp(p_wr, 0.505), 0.055 * s * k_m, 0.385, 0.5, 0.4, None),
            (p_el.lerp(p_wr, 0.345), 0.051 * s * k_m, 0.460, 0.3, 0.3, None),
            (p_el.lerp(p_wr, 0.160), 0.048 * s * k_m, 0.535, 0.15, 0.2, None),
            (p_el,                   0.047 * s * k_m, 0.590, 0.15, 0.2, None),
            (p_sh.lerp(p_el, 0.720), 0.047 * s * k_m, 0.675, 0.1, 0.15, None),
            (p_sh.lerp(p_el, 0.480), 0.048 * s * k_m, 0.750, 0.0, 0.10, None),
            # 3-ring rounded anime deltoid dome curving monotonically DOWN & OUT
            (p_sh.lerp(p_el, 0.280), 0.049 * s * k_m, 0.820, 0.0, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.036 * s)), 0.050 * s * k_m, 0.885, 0.0, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.016 * s, 0.0, -0.024 * s)), 0.051 * s * k_m, 0.945, 0.0, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
        pts_only = [item[0] for item in slv_profile]
        for i, (pt, rad, v_uv, wave, ripple, custom_tang) in enumerate(slv_profile):
            tang = custom_tang if custom_tang is not None else (pts_only[min(len(pts_only) - 1, i + 1)] - pts_only[max(0, i - 1)]).normalized()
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
                    + 0.0020 * s * wave * (0.65 * math.cos(7.0 * a + 0.3) + 0.35 * math.sin(5.0 * a))
                    + 0.0014 * s * ripple * math.cos(3.0 * a + v_uv * 12.0)
                )
                r_lat = r_mod * (1.0 - 0.16 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
                ring.append(pt + out_ax * (ca * r_lat) + fwd_ax * (sa * r_mod * 0.96))
            slv_rings.append(ring)
            slv_vs.append(v_uv)

        sleeve_rings_by_side[side], sleeve_vs_by_side[side] = sculpt_sleeve_folds(
            slv_rings, slv_vs, cuff=0.158, depth=0.0055 * s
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
        f"{out_stem}_VarsityWhole",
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
    # Suppress inverted-hull outlines on hidden neckline return faces (`v_uv >= 0.96`)
    uv0_tw = top_obj.data.uv_layers.get("UVMap")
    uv1_tw = top_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (tu0, tu1), (tv0, tv1) = ZONE_TORSO
        u_t_min = 0.5 + 0.5 * tu0
        u_t_max = 0.5 + 0.5 * tu1
        v_t_cut = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.958)
        for poly in top_obj.data.polygons:
            us_p = [uv0_tw.data[li].uv.x for li in poly.loop_indices]
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(us_p) >= u_t_min - 1e-4 and max(us_p) <= u_t_max + 1e-4 and max(vs_p) >= v_t_cut:
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. 3D Double-Walled Open Jacket Lapels (Female) / 3D Taupe Button Plackets + Welt Pockets (Male)
    # -------------------------------------------------------------------------
    if not is_male:
        # Female: Sculpted double-walled open front jacket lapel panels with triple-stripe trim & snap buttons!
        lap_vs = [0.00, 0.065, 0.13, 0.30, 0.48, 0.66, 0.84, 1.00]
        lap_zs = [
            z_hem,
            z_hem + 0.025 * s,
            z_rib_top,
            z_hem + (sh_z - z_hem) * 0.32,
            z_hem + (sh_z - z_hem) * 0.52,
            z_hem + (sh_z - z_hem) * 0.72,
            sh_z - 0.015 * s,
            sh_z + 0.016 * s,
        ]
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            outer_grid = []
            inner_grid = []
            for v_f, z_l in zip(lap_vs, lap_zs):
                yf, yb, rx = torso_jacket_bounds(z_l, extra_pad=0.004 * s, waist_fill=0.22)
                if v_f < 0.26:
                    rx = max(rx, x_outer_top_leg + 0.006 * s)
                # Open V-silhouette: frames the crimson jersey & lets white shoulder straps peek cleanly!
                az_in = math.radians(38.0 - 4.0 * math.sin(v_f * math.pi))
                az_out = math.radians(54.0 - 3.0 * v_f)
                flare = (0.009 * s) * ((1.0 - v_f) ** 1.4)  # gentle open-jacket bottom flare!
                o_row = []
                i_row = []
                for iu in range(7):
                    fu = iu / 6.0
                    az = sgn * (az_in + (az_out - az_in) * fu)
                    # Proud by +10 mm at inner open edge tapering cleanly into jacket body at outer edge
                    edge_lift = (0.0095 * s + flare) * (1.0 - 0.65 * (fu ** 1.4))
                    thick = 0.0068 * s * (1.0 - 0.45 * fu)
                    xo, yo = body.eval_torso_xy(az, yf - edge_lift, yb, rx + edge_lift)
                    xi, yi = body.eval_torso_xy(az, yf - (edge_lift - thick), yb, rx + (edge_lift - thick))
                    o_row.append(Vector((xo, yo, z_l)))
                    i_row.append(Vector((xi, yi, z_l)))
                outer_grid.append(o_row)
                inner_grid.append(i_row)
            build_double_walled_panel(
                f"{out_stem}_JacketLapel_{tag}", outer_grid, inner_grid, lap_vs,
                ZONE_LAPEL, outfit_col, mat, bone_names, w_torso,
                outer_v_max=0.82, inner_v_val=0.94, outer_taper=0.08,
            )
    else:
        # Male: Sculpted 3D double-walled warm-taupe button plackets + 3D bronze buttons + surface-locked crimson welt pockets!
        bpy.context.view_layer.update()

        def snap_pt_to_top(p: Vector, offset: float) -> Vector:
            ok, loc, nrm, _fidx = top_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
                return loc + n_out * offset
            return p

        plk_vs = [0.00, 0.135, 0.142, 0.34, 0.54, 0.74, 0.88, 1.00]
        plk_zs = [
            z_hem,
            z_rib_top - 0.002 * s,
            z_rib_top + 0.003 * s,
            z_hem + (sh_z - z_hem) * 0.34,
            z_hem + (sh_z - z_hem) * 0.54,
            z_hem + (sh_z - z_hem) * 0.74,
            sh_z - 0.010 * s,
            sh_z + 0.018 * s,
        ]
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            outer_grid = []
            inner_grid = []
            for v_f, z_l in zip(plk_vs, plk_zs):
                yf, yb, rx = torso_jacket_bounds(z_l, extra_pad=0.004 * s, waist_fill=0.22)
                if v_f < 0.24:
                    rx = max(rx, x_outer_top_leg + 0.004 * s)
                az_in = math.radians(21.5 + 2.0 * (1.0 - v_f))
                az_out = math.radians(34.5 + 1.5 * (1.0 - v_f))
                o_row = []
                i_row = []
                for iu in range(6):
                    fu = iu / 5.0
                    az = sgn * (az_in + (az_out - az_in) * fu)
                    proud = 0.0078 * s * (1.0 - 0.45 * (fu ** 1.6))
                    thick = 0.0055 * s
                    xo, yo = body.eval_torso_xy(az, yf - proud, yb, rx + proud)
                    xi, yi = body.eval_torso_xy(az, yf - (proud - thick), yb, rx + (proud - thick))
                    o_row.append(Vector((xo, yo, z_l)))
                    i_row.append(Vector((xi, yi, z_l)))
                outer_grid.append(o_row)
                inner_grid.append(i_row)
            build_double_walled_panel(
                f"{out_stem}_JacketPlacket_{tag}", outer_grid, inner_grid, plk_vs,
                ZONE_LAPEL, outfit_col, mat, bone_names, w_torso,
                outer_v_max=0.82, inner_v_val=0.94, outer_taper=0.10,
            )

            # 3 sculpted bronze snap buttons down the placket (larger buttons on Left, sleek studs on Right!)
            btn_r = (0.0095 if sgn > 0 else 0.0058) * s
            for bi, vf_b in enumerate((0.29, 0.50, 0.71)):
                z_b = z_hem + (sh_z - z_hem) * vf_b
                yf_b, yb_b, rx_b = torso_jacket_bounds(z_b, extra_pad=0.004 * s, waist_fill=0.22)
                az_b = sgn * math.radians(27.5)
                xb, yb_p = body.eval_torso_xy(az_b, yf_b - 0.0075 * s, yb_b, rx_b + 0.0075 * s)
                n_btn = Vector((math.sin(az_b) * 0.45, -math.cos(az_b), 0.0)).normalized()
                build_disc_button(
                    f"{out_stem}_SnapBtn_{tag}{bi}",
                    Vector((xb, yb_p, z_b)), n_btn,
                    radius=btn_r, thickness=0.0038 * s,
                    zone=ZONE_TRIM, outfit_col=outfit_col, mat=mat,
                    bone_names=bone_names, weight_fn=w_torso,
                )

            # 3D Raised Slanted Crimson-Bordered Welt Pocket snapped cleanly onto outer jacket surface!
            pk_o_grid = []
            pk_i_grid = []
            pk_vs_l = [0.00, 0.50, 1.00]
            for dz_w, az_shift in ((-0.0095 * s, -0.045), (0.0, 0.0), (0.0095 * s, 0.045)):
                o_r = []
                i_r = []
                for k in range(6):
                    tk = k / 5.0
                    # Slanted cleanly downward & outward across lower front cream jacket panel (Manekin ref!)
                    z_pk = (z_rib_top + 0.115 * s) - 0.088 * s * tk + dz_w
                    az_pk = sgn * (math.radians(38.0 + 26.0 * tk) + az_shift)
                    yf_p, yb_p, rx_p = torso_jacket_bounds(z_pk, extra_pad=0.014 * s, waist_fill=0.24)
                    xp, yp = body.eval_torso_xy(az_pk, yf_p, yb_p, rx_p)
                    p_ref = Vector((xp, yp, z_pk))
                    o_r.append(snap_pt_to_top(p_ref, 0.0068 * s))
                    i_r.append(snap_pt_to_top(p_ref, 0.0005 * s))
                pk_o_grid.append(o_r)
                pk_i_grid.append(i_r)
            build_double_walled_panel(
                f"{out_stem}_WeltPocket_{tag}", pk_o_grid, pk_i_grid, pk_vs_l,
                ZONE_POCKET, outfit_col, mat, bone_names, w_torso,
                outer_v_max=0.98, inner_v_val=0.98, outer_taper=0.22,
            )

    # -------------------------------------------------------------------------
    # 5. ONE CONTINUOUS OPEN-FRONT DOUBLE-WALLED STRIPED VARSITY RIB COLLAR
    # Sweeps around back & sides of neck and terminates cleanly at left/right front jacket edges
    # (`open_col_az`) so the inner baseball jersey / crimson mock-collar stays 100% unobstructed in front!
    # (>= 12 mm wall thickness, crisp striped outer knit, single-color navy inner wall OutlineTaper=1.0!)
    # -------------------------------------------------------------------------
    yf_v, _, _ = torso_jacket_bounds(z_v_apex, extra_pad=0.002 * s, waist_fill=0.14)
    y_v_apex = abs(yf_v)
    y_b_sh = abs(body.torso_bounds(sh_z - 0.01 * s)[1])
    rx_col_base = 0.092 * s if not is_male else 0.104 * s
    col_specs = [
        # (v_uv, z_front, z_side, z_back, rx, ry_front, ry_back)
        (0.00, sh_z + 0.006 * s, sh_z + 0.022 * s, sh_z + 0.010 * s, rx_col_base + 0.003 * s, y_v_apex + 0.003 * s, y_b_sh + 0.010 * s),
        (0.20, sh_z + 0.016 * s, sh_z + 0.036 * s, sh_z + 0.024 * s, rx_col_base + 0.006 * s, y_v_apex + 0.007 * s, y_b_sh + 0.014 * s),
        (0.48, sh_z + 0.026 * s, neck_z + 0.006 * s, neck_z + 0.002 * s, rx_col_base - 0.002 * s, y_v_apex + 0.006 * s, y_b_sh + 0.012 * s),
        (0.74, sh_z + 0.032 * s, neck_z + 0.024 * s, neck_z + 0.022 * s, 0.086 * s, y_v_apex + 0.002 * s, 0.086 * s),
        # Top rounded rim turning inward with >= 12 mm wall thickness!
        (0.84, sh_z + 0.030 * s, neck_z + 0.028 * s, neck_z + 0.026 * s, 0.078 * s, y_v_apex - 0.002 * s, 0.078 * s),
        (0.90, sh_z + 0.022 * s, neck_z + 0.020 * s, neck_z + 0.018 * s, 0.068 * s, y_v_apex - 0.009 * s, 0.068 * s),
        # Clean single-color inner collar wall descending cleanly onto InnerTee!
        (0.96, sh_z + 0.012 * s, sh_z + 0.020 * s, sh_z + 0.014 * s, 0.062 * s, y_v_apex - 0.012 * s, 0.062 * s),
        (1.00, sh_z + 0.000 * s, sh_z + 0.004 * s, sh_z - 0.004 * s, 0.058 * s, y_v_apex - 0.014 * s, 0.058 * s),
    ]
    # Open horseshoe arc from right front placket (+open_col_az around back to 2*pi - open_col_az)
    open_col_az = math.radians(34.0 if not is_male else 23.0)
    n_col_u = 33
    col_rings = []
    col_vs = []
    for v_uv, z_f, z_s, z_b, rx_c, ry_f, ry_b in col_specs:
        ring = []
        for iu in range(n_col_u):
            # Sweep smoothly from Char-Left front opening (+open_col_az) -> Left side -> Back (pi) -> Right side -> Char-Right front opening (2*pi - open_col_az)
            fu = iu / float(n_col_u - 1)
            az = open_col_az + (2.0 * math.pi - 2.0 * open_col_az) * fu
            cf = math.cos(az)
            # Taper end tips slightly inward at the two front ends so collar joins lapels seamlessly
            end_t = min(fu, 1.0 - fu)
            tip_taper = _sstep(0.0, 0.08, end_t)
            if cf >= 0.0:
                w_v = cf ** 1.15
                z_cur = z_f * w_v + z_s * (1.0 - w_v)
                ry_cur = ry_f
            else:
                cb = -cf
                w_b = cb ** 1.15
                z_cur = z_b * w_b + z_s * (1.0 - w_b)
                ry_cur = ry_b
            # Slightly pull collar height down at the two front ends into the lapel/placket top
            z_cur -= (1.0 - tip_taper) * (0.012 * s)
            ring.append(Vector((math.sin(az) * rx_c, -math.cos(az) * ry_cur, z_cur)))
        col_rings.append(ring)
        col_vs.append(v_uv)

    collar_obj = build_loft_mesh(
        f"{out_stem}_VarsityCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=False, taper_val=0.0, v_coords=col_vs,
    )
    # Cap both front ends cleanly (closing the double-walled collar ends with single-color navy)
    bm_c = bmesh.new()
    bm_c.from_mesh(collar_obj.data)
    bm_c.verts.ensure_lookup_table()
    uv_c_l = bm_c.loops.layers.uv.get("UVMap")
    tp_c_l = bm_c.loops.layers.uv.get("OutlineTaper")
    nv_c = len(col_rings)
    for end_iu in (0, n_col_u - 1):
        # Outer wall verts 0..4 paired with inner wall verts 7..4
        for k in range(3):
            v_o0 = bm_c.verts[k * n_col_u + end_iu]
            v_o1 = bm_c.verts[(k + 1) * n_col_u + end_iu]
            v_i1 = bm_c.verts[(nv_c - 2 - k) * n_col_u + end_iu]
            v_i0 = bm_c.verts[(nv_c - 1 - k) * n_col_u + end_iu]
            try:
                f_cap = bm_c.faces.new((v_o0, v_o1, v_i1, v_i0) if end_iu == 0 else (v_i0, v_i1, v_o1, v_o0))
                for lp in f_cap.loops:
                    lp[uv_c_l].uv = zone_uv(0.5, 0.94, ZONE_COLLAR)
                    lp[tp_c_l].uv = (1.0, 0.0)
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    bm_c.to_mesh(collar_obj.data)
    bm_c.free()
    collar_obj.data.update()

    # Disable inverted-hull outlines on inner collar lining (`v_uv >= 0.86`)
    uv0_c = collar_obj.data.uv_layers.get("UVMap")
    uv1_c = collar_obj.data.uv_layers.get("OutlineTaper")
    if uv0_c is not None and uv1_c is not None:
        v_z0, v_z1 = ZONE_COLLAR[1]
        v_cut_c = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.855)
        for poly in collar_obj.data.polygons:
            if max(uv0_c.data[li].uv.y for li in poly.loop_indices) >= v_cut_c:
                for li in poly.loop_indices:
                    uv1_c.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 6. ONE CONTINUOUS WELDED BOTTOMS MANIFOLD (Cuffed Indigo Denim Shorts / Cuffed Baseball Shorts!)
    # n_pw=24 (M=12), K=11 crotch saddle -> two exact 24-vert legs (Δu_pelvis == Δu_leg == 1/24)!
    # -------------------------------------------------------------------------
    z_waist_top = (z_belt_mid + 0.022 * s) if not is_male else (z_hem + 0.032 * s)
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.74, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_waist_top - z_crotch) * 0.28,
        z_crotch + (z_waist_top - z_crotch) * 0.56,
        z_waist_top - 0.020 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.007 * s if (iv == len(pelv_zs) - 1 and is_male) else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
            ease_front=(0.006 if not is_male else 0.0055) * s - top_tuck,
            ease_back=(0.013 if not is_male else 0.014) * s - top_tuck,
            waist_fill=0.03,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.74
            rx_smooth = x_outer_top_leg - (0.006 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0012 * s * math.cos(6.0 * az) * (1.0 - iv * 0.18)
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

        # 1. SLEEK ANATOMICAL S-CURVE BARE LEGS (both Female & Male! Male upper band = charcoal compression hem!)
        if not is_male:
            bare_specs = [
                (p_ft.z + 0.14 * s, 0.000, 0.0),
                (p_ft.z + 0.22 * s, 0.180, 0.0),
                (p_ft.z + 0.30 * s, 0.360, 0.0),
                (p_kn.z - 0.04 * s, 0.500, 0.0),
                (p_kn.z,            0.600, 0.0),
                (p_kn.z + 0.06 * s, 0.720, 0.0),
                (p_th.lerp(p_kn, 0.72).z, 0.860, 0.0),
                (p_th.lerp(p_kn, 0.52).z, 1.000, 0.0),
            ]
        else:
            # Male knee-length shorts end at ~0.82 down thigh; compression hem sits cleanly at ~0.82..0.95!
            z_comp_bot = p_th.lerp(p_kn, 0.94).z
            bare_specs = [
                (p_ft.z + 0.06 * s, 0.000, 0.0),
                (p_ft.z + 0.14 * s, 0.140, 0.0),
                (p_ft.z + 0.24 * s, 0.300, 0.0),
                (p_kn.z - 0.06 * s, 0.460, 0.0),
                (p_kn.z,            0.580, 0.0),
                (z_comp_bot - 0.005 * s, 0.675, 0.0),
                (z_comp_bot,        0.695, 0.0022 * s),  # crisp 2.2mm compression-shorts hem step!
                (p_th.lerp(p_kn, 0.85).z, 0.840, 0.0025 * s),
                (p_th.lerp(p_kn, 0.72).z, 1.000, 0.0025 * s),
            ]
        bare_rings = []
        bare_vs = []
        for z_b, v_b, pad_b in bare_specs:
            bc = leg_bone_center(z_b)
            yf_l, yb_l, rx_l = body.leg_bounds(z_b)
            yf_l -= pad_b
            yb_l += pad_b
            rx_l += pad_b
            yc = 0.5 * (yf_l + yb_l)
            ry_h = 0.5 * (yb_l - yf_l)
            bare_rings.append([
                Vector((bc.x + sgn * math.cos(-math.pi + 2.0 * math.pi * iu / 22.0) * rx_l,
                        bc.y + yc - math.sin(-math.pi + 2.0 * math.pi * iu / 22.0) * ry_h, z_b))
                for iu in range(22)
            ])
            bare_vs.append(v_b)
        build_loft_mesh(
            f"{out_stem}_BareLeg_{side}", bare_rings, ZONE_BARE_LEG, outfit_col, mat,
            bone_names, make_bare_leg_weight_fn(), closed_u=True, taper_val=0.0, v_coords=bare_vs,
        )

        # 2. WELDED CUFFED SHORTS LEGS (with sculpted 3D thick rolled white cuffs at hem!)
        if not is_male:
            p_hem = p_th.lerp(p_kn, 0.58)
            z_cuff_top = p_hem.z + 0.044 * s
            # (z, x_shift, ease_x, ease_front, ease_back, v_uv, d_wave, z_wave)
            short_levels = [
                (p_hem.z + 0.004 * s,        0.006 * s, 0.012 * s, 0.0050 * s, 0.016 * s, 0.000, 0.0, 0.0),   # cuff bottom return
                (p_hem.z,                    0.010 * s, 0.023 * s, 0.0125 * s, 0.029 * s, 0.035, 0.25, 0.2),  # thick rolled cuff bottom
                (p_hem.z + 0.022 * s,        0.010 * s, 0.024 * s, 0.0130 * s, 0.030 * s, 0.135, 0.25, 0.15), # rolled cuff crest
                (z_cuff_top - 0.002 * s,     0.009 * s, 0.023 * s, 0.0120 * s, 0.028 * s, 0.235, 0.20, 0.1),  # rolled cuff top
                (z_cuff_top + 0.003 * s,     0.008 * s, 0.017 * s, 0.0070 * s, 0.023 * s, 0.260, 0.35, 0.1),  # step into denim
                (p_th.lerp(p_kn, 0.44).z,    0.006 * s, 0.015 * s, 0.0064 * s, 0.021 * s, 0.470, 0.30, 0.05),
                (z_crotch - 0.056 * s,       0.004 * s, 0.014 * s, 0.0060 * s, 0.018 * s, 0.680, 0.16, 0.0),
                (z_crotch - 0.036 * s,       0.003 * s, 0.013 * s, 0.0058 * s, 0.016 * s, 0.800, 0.08, 0.0),
                (z_crotch - 0.018 * s,       0.002 * s, 0.012 * s, 0.0056 * s, 0.014 * s, 0.910, 0.03, 0.0),
            ]
        else:
            # Male knee-length cuffed baseball shorts (trim front ease, relaxed rear slack, thick white knee cuff!)
            p_hem = p_th.lerp(p_kn, 0.82)
            z_cuff_top = p_hem.z + 0.044 * s
            short_levels = [
                (p_hem.z + 0.004 * s,        0.004 * s, 0.014 * s, 0.0070 * s, 0.018 * s, 0.000, 0.0, 0.0),
                (p_hem.z,                    0.008 * s, 0.025 * s, 0.0145 * s, 0.030 * s, 0.030, 0.25, 0.2),
                (p_hem.z + 0.022 * s,        0.008 * s, 0.026 * s, 0.0150 * s, 0.031 * s, 0.100, 0.25, 0.15),
                (z_cuff_top - 0.002 * s,     0.007 * s, 0.024 * s, 0.0135 * s, 0.029 * s, 0.160, 0.20, 0.1),
                (z_cuff_top + 0.004 * s,     0.006 * s, 0.019 * s, 0.0082 * s, 0.025 * s, 0.185, 0.40, 0.15),
                (p_th.lerp(p_kn, 0.64).z,    0.005 * s, 0.017 * s, 0.0072 * s, 0.023 * s, 0.360, 0.35, 0.1),
                (p_th.lerp(p_kn, 0.48).z,    0.004 * s, 0.015 * s, 0.0065 * s, 0.021 * s, 0.540, 0.25, 0.05),
                (z_crotch - 0.056 * s,       0.003 * s, 0.013 * s, 0.0058 * s, 0.018 * s, 0.720, 0.14, 0.0),
                (z_crotch - 0.036 * s,       0.002 * s, 0.012 * s, 0.0055 * s, 0.016 * s, 0.830, 0.07, 0.0),
                (z_crotch - 0.018 * s,       0.001 * s, 0.012 * s, 0.0052 * s, 0.014 * s, 0.920, 0.03, 0.0),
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
                w_r = 0.0028 * s * d_wave * (0.62 * math.cos(5.0 * a + v_uv * 9.0) + 0.38 * math.sin(8.0 * a))
                dz = 0.0032 * s * z_wave * math.sin(4.0 * a + 0.6)
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        z_hip_hi = (z_belt_mid if not is_male else z_hem) + 0.014 * s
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
        leg_zone=ZONE_BOTTOM,
        outfit_col=outfit_col,
        mat=mat,
        bone_names=bone_names,
        weight_fn=w_bottoms_whole,
        taper_val=0.0,
    )

    # -------------------------------------------------------------------------
    # 7. Female 3D Surface-Locked Black Studded Belt + Rectangular Silver Buckle
    # -------------------------------------------------------------------------
    if not is_male:
        bpy.context.view_layer.update()

        def snap_pt_to_bottoms(p: Vector, offset: float) -> Vector:
            ok, loc, nrm, _fidx = bottoms_obj.closest_point_on_mesh(p)
            if ok:
                n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((p.x, p.y, 0.0)).normalized()
                return loc + n_out * offset
            return p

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

        belt_rings = []
        belt_vs = [0.00, 0.14, 0.86, 1.00]
        belt_zs = [
            z_belt_mid - 0.015 * s,
            z_belt_mid - 0.013 * s,
            z_belt_mid + 0.013 * s,
            z_belt_mid + 0.015 * s,
        ]
        belt_offs = [0.0005 * s, 0.0042 * s, 0.0042 * s, 0.0005 * s]
        for z_b, off_b in zip(belt_zs, belt_offs):
            yf_b, yb_b, rx_b = body.torso_draped(z_b, ease_x=0.012 * s, ease_front=0.008 * s, ease_back=0.013 * s, waist_fill=0.03)
            ring = []
            for iu in range(32):
                az = -math.pi + (2.0 * math.pi * iu) / 32.0
                xp, yp = body.eval_torso_xy(az, yf_b, yb_b, rx_b)
                ring.append(snap_pt_to_bottoms(Vector((xp, yp, z_b)), off_b))
            belt_rings.append(ring)
        belt_obj = build_loft_mesh(
            f"{out_stem}_WaistBelt", belt_rings, ZONE_POCKET, outfit_col, mat,
            bone_names, w_hips_only, closed_u=True, taper_val=0.18, v_coords=belt_vs,
        )
        transfer_weights_from_bottoms(belt_obj)

        # Rectangular champagne-silver belt buckle centered on front (`az = 0`)
        bk_o_grid = []
        bk_i_grid = []
        bk_vs = [0.00, 0.50, 1.00]
        for z_bk in (z_belt_mid - 0.0175 * s, z_belt_mid, z_belt_mid + 0.0175 * s):
            o_r = []
            i_r = []
            for iu in range(5):
                x_bk = (-0.025 + 0.050 * (iu / 4.0)) * s
                p_ref = Vector((x_bk, -0.11 * s, z_bk))
                o_r.append(snap_pt_to_bottoms(p_ref, 0.0078 * s))
                i_r.append(snap_pt_to_bottoms(p_ref, 0.0020 * s))
            bk_o_grid.append(o_r)
            bk_i_grid.append(i_r)
        buckle_obj = build_double_walled_panel(
            f"{out_stem}_BeltBuckle", bk_o_grid, bk_i_grid, bk_vs,
            ZONE_TRIM, outfit_col, mat, bone_names, w_hips_only,
            outer_v_max=0.98, inner_v_val=0.98, outer_taper=0.20,
        )
        transfer_weights_from_bottoms(buckle_obj)

    # -------------------------------------------------------------------------
    # 8. Tall Socks / Baseball Shin Gaiters (1.4 cm ankle tuck!) & Chunky Streetwear Sneakers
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
            # Female: Tall baseball shin gaiter + white red-striped sock cuff peeking above!
            # Tucks -1.4 cm cleanly inside sneaker collar at 100% Foot!
            sock_h = 0.305 * s
            gaiter_specs = [
                # (v_uv, z_off, ease_x, ease_f, ease_b)
                (0.00, -0.014 * s, 0.004 * s, 0.004 * s, 0.004 * s),
                (0.14, 0.035 * s,  0.008 * s, 0.010 * s, 0.007 * s),
                (0.36, 0.105 * s,  0.009 * s, 0.011 * s, 0.008 * s),
                (0.60, 0.180 * s,  0.010 * s, 0.012 * s, 0.009 * s),
                (0.73, 0.222 * s,  0.013 * s, 0.014 * s, 0.011 * s),  # flared gaiter cuff!
                (0.77, 0.232 * s,  0.005 * s, 0.005 * s, 0.005 * s),  # crisp step into white ribbed sock!
                (0.89, 0.270 * s,  0.0045 * s, 0.0045 * s, 0.0045 * s),
                (1.00, sock_h,     0.0040 * s, 0.0040 * s, 0.0040 * s),
            ]
            sock_rings = []
            sock_vs = []
            for v_uv, dz_s, ex, ef, eb in gaiter_specs:
                z_s = p_ft.z + dz_s
                pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                yf_s, yb_s, rx_s = yf_l - ef, yb_l + eb, rx_l + ex
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                ring = []
                for iu in range(20):
                    az = -math.pi + (2.0 * math.pi * iu) / 20.0
                    # u=0.50 -> az=0 -> front shin (-Y)!
                    ring.append(Vector((pt.x + math.sin(az) * rx_s, pt.y + yc - math.cos(az) * ry_h, z_s)))
                sock_rings.append(ring)
                sock_vs.append(v_uv)
            build_loft_mesh(
                f"{out_stem}_GaiterSock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.10, v_coords=sock_vs,
            )
        else:
            # Male: Dark navy ribbed crew socks with crimson cuff (tucking -1.4 cm into sneaker collar!)
            sock_rings = []
            for iv in range(8):
                f = iv / 7.0
                z_s = (p_ft.z - 0.014 * s) + (0.190 * s) * f
                pt = p_ft.lerp(p_kn, _clamp01((z_s - p_ft.z) / max(0.05, p_kn.z - p_ft.z)))
                yf_l, yb_l, rx_l = body.leg_bounds(z_s)
                yf_s, yb_s, rx_s = yf_l - 0.0045 * s, yb_l + 0.0045 * s, rx_l + 0.0045 * s
                yc = 0.5 * (yf_s + yb_s)
                ry_h = 0.5 * (yb_s - yf_s)
                sock_rings.append([
                    Vector((pt.x + math.sin(-math.pi + 2.0 * math.pi * iu / 18.0) * rx_s,
                            pt.y + yc - math.cos(-math.pi + 2.0 * math.pi * iu / 18.0) * ry_h, z_s))
                    for iu in range(18)
                ])
            build_loft_mesh(
                f"{out_stem}_Sock_{side}", sock_rings, ZONE_SOCK, outfit_col, mat,
                bone_names, make_foot_weight_fn(), closed_u=True, taper_val=0.16,
            )

        # Chunky Lug-Sole Streetwear Sneakers (100% Foot weighted)
        k_sh = 1.07 if is_male else 1.01
        shoe_levels = [
            (0.000 * s, 0.044 * s * k_sh, 0.136 * s * k_sh, 0.048 * s * k_sh, 0.00),
            (0.012 * s, 0.056 * s * k_sh, 0.156 * s * k_sh, 0.056 * s * k_sh, 0.12),
            (0.030 * s, 0.058 * s * k_sh, 0.158 * s * k_sh, 0.058 * s * k_sh, 0.29),
            (0.048 * s, 0.054 * s * k_sh, 0.142 * s * k_sh, 0.055 * s * k_sh, 0.48),
            (0.068 * s, 0.050 * s * k_sh, 0.106 * s * k_sh, 0.053 * s * k_sh, 0.68),
            (0.088 * s, 0.047 * s * k_sh, 0.072 * s * k_sh, 0.050 * s * k_sh, 0.86),
            ((0.100 if not is_male else 0.114) * s, 0.043 * s * k_sh, 0.056 * s * k_sh, 0.045 * s * k_sh, 1.00),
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
                if v_uv < 0.30 and cf > 0.62:
                    z_cur += 0.007 * s * ((cf - 0.62) / 0.38) ** 1.5
                if v_uv > 0.80 and cf > 0.45:
                    z_cur += 0.013 * s * ((cf - 0.45) / 0.55)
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

    # Run automated Phase 2 symmetry + collar-intrusion audit!
    audit = audit_outfit_collection(
        outfit_col,
        top_obj=top_obj,
        collar_z_min=neck_z - 0.010 * s,
        collar_rx_inner=0.060 * s,
    )
    if audit["collarIntrudingVerts"] != 0:
        raise RuntimeError(f"{out_stem}: {audit['collarIntrudingVerts']} TopWhole vertices intrude inside collar opening!")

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
        "audit": audit,
    }


def main() -> None:
    results = [
        build_beach_body("woman", "beach"),
        build_beach_body("man", "beach-man"),
    ]
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "beach", "built": results}))


if __name__ == "__main__":
    main()
