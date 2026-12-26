"""Dedicated Phase 2 High-Craft Authoring Script: Sport T-Shirt & Shorts (slot: `sport-shorts`).

Translates the signature slate-navy & burnt-tangerine chevron athletic tech tee (with double white
shoulder/sleeve racing stripes and breathable mesh side panels) + slate-navy athletic shorts with
razor-straight continuous orange side stripes + orange-striped ribbed crew socks + off-white &
slate-navy running sneakers into HoYoverse Phase 2 quality across both eligible male bodies:

  - Male (`man` / `boy`) -> `blender/anime-people/outfits/sport-shorts.blend` + `sport-shorts_atlas.png`
    (`metro_source_body = "man"`; NO `-woman.blend`, NO headwear, NO baked bag)

Craft & Phase 2 Architecture:
  1. Anatomical S-Curve (`AnimeBodyProfile`) with strict `ribcage_rx < LeftArm.x` separation.
  2. Single continuous welded manifold athletic short-sleeve tech tee (`TeeWhole`) via
     `build_welded_top_with_sleeves` (24-vert armholes welded 1-to-1 to concentric 24-seg short
     sleeves with double white shoulder-to-cuff stripes + 3-ring rounded anime deltoid dome +
     turned-in inner cuff & bottom hem returns with `OutlineTaper = 1.0`).
  3. Continuous closed double-walled ribbed athletic crew/shallow-V collar (`SportCollar`) with
     single-color inner wall (`OutlineTaper = 1.0`) and `0` `TeeWhole` vertices intruding inside
     the collar opening.
  4. Surface-snapped 3D rubberized athletic chest emblem (`ChestBadge`) locked to `TeeWhole` via
     `closest_point_on_mesh` + `DATA_TRANSFER` (`POLYINTERP_NEAREST`) weights.
  5. Single continuous welded athletic running shorts (`BottomsWhole`) via `build_welded_bottoms`
     (`n_pw = 24, M = 12, K = 11 -> 24-vert` legs, `Δu_pelvis == Δu_leg == 1/24` with outer hip
     pinned deterministically to `u = 0.50` for razor-straight continuous orange side stripes!),
     trim front thigh ease + C1 `Hips -> Thigh` blend across dense ~1.8 cm upper-hip rings.
  6. Explicit covered-bone culling on `BaseSkin` preserving `Head`, `Wrists`, and all 10
     articulated fingers (`assert >= 10`); 36-seg `NeckSkin` capped at `0.88 Head`; anatomical
     `BareArm` & `BareLeg` meshes textured with exact wrist-matched skin sampled directly from
     `MannequinBody`'s `LeftWrist`/`RightWrist` UVs; orange-striped athletic ribbed crew socks
     tucked `-1.4 cm` inside running sneakers at `100% Foot`.
  7. 2048x2048 sRGB breathable athletic-mesh HoYoverse cel atlas painted via `anime_cloth.py`
     with NaN-safe `np.maximum(0.0, sin(...))`.

Run via:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python-exit-code 1 --python blender/anime-people/outfits/build_sport_shorts.py
Then inspect & export both male bodies (`man`, `boy`) + 4-angle 1024x1024 Eevee renders:
  npm run blender:inspect -- blender/anime-people/outfits/sport-shorts.blend
  npm run blender:export-outfit -- --outfit sport-shorts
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
    # Signature Athletic Slate-Navy Tech Mesh (matched to ingame/outfits/sport-shorts.png)
    "navy_lit": hex_rgb("#485B75"),
    "navy_mid": hex_rgb("#34445B"),
    "navy_shd": hex_rgb("#243043"),
    "navy_deep": hex_rgb("#1B2433"),
    "navy_ink": hex_rgb("#121924"),
    # Vibrant Burnt-Tangerine / Athletic Coral-Orange Chest & Side Stripes
    "orange_lit": hex_rgb("#EE854F"),
    "orange_mid": hex_rgb("#D86A36"),
    "orange_shd": hex_rgb("#AD4E23"),
    "orange_deep": hex_rgb("#883A18"),
    "orange_ink": hex_rgb("#5A240E"),
    # Crisp Athletic White Piping & Racing Stripes
    "white_pure": hex_rgb("#F5F3EE"),
    "white_shd": hex_rgb("#D2D4DB"),
    # Breathable Mesh Side-Panel Dark Charcoal-Slate
    "mesh_mid": hex_rgb("#2A374A"),
    "mesh_shd": hex_rgb("#1E2837"),
    # Ribbed Athletic Crew Socks (Warm Cream-White + Twin Tangerine Stripes)
    "sock_white": hex_rgb("#F4F0E2"),
    "sock_shd": hex_rgb("#D8D2C0"),
    "sock_ink": hex_rgb("#6E685B"),
    # Athletic Running Sneakers (Off-White Mesh + Slate-Navy Swoop + Cool-Grey Laces + Tangerine Accent)
    "shoe_white": hex_rgb("#F1EFE8"),
    "shoe_white_hi": hex_rgb("#FAF9F5"),
    "shoe_sole": hex_rgb("#F6F5F0"),
    "shoe_mid_grey": hex_rgb("#D4D6DC"),
    "shoe_tread": hex_rgb("#263040"),
    "shoe_slate": hex_rgb("#737B88"),
    "shoe_collar": hex_rgb("#2C394E"),
}

# Right-half UV layout (u in [0.5, 1.0], Blender bottom-up v_bl in [0.0, 1.0])
# Portrait 2-column packing gives striped sleeves (430x942 px) & shorts (594x819 px) ~1:1 texels!
ZONE_TORSO = ((0.00, 1.00), (0.64, 1.00))
ZONE_SLEEVE = ((0.00, 0.42), (0.18, 0.64))
ZONE_ACCENT = ((0.00, 0.10), (0.00, 0.18))
ZONE_SOCK = ((0.10, 0.22), (0.00, 0.18))
ZONE_SHOE = ((0.22, 0.42), (0.00, 0.18))
ZONE_COLLAR = ((0.42, 0.62), (0.54, 0.64))
ZONE_BADGE = ((0.62, 0.72), (0.54, 0.64))
ZONE_HEM_INNER = ((0.72, 0.82), (0.54, 0.64))
ZONE_NECK_SKIN = ((0.82, 0.91), (0.54, 0.64))
ZONE_LIMB_SKIN = ((0.91, 1.00), (0.54, 0.64))
ZONE_PELVIS = ((0.42, 1.00), (0.41, 0.54))
ZONE_SHORTS = ((0.42, 1.00), (0.00, 0.402))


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


def _apply_athletic_mesh_microtexture(
    buf: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    freq_u: float = 200.0,
    freq_v: float = 170.0,
    strength: float = 0.022,
    seed: int = 23,
) -> None:
    """Apply breathable athletic dry-fit micro-mesh pore texture + soft jersey grain.

    Always guards fractional powers with `np.maximum(0.0, ...)` to prevent NaN patches.
    """
    p2 = math.pi * 2.0
    pore_a = np.maximum(0.0, np.sin(u * freq_u * p2)) * np.maximum(0.0, np.sin(v * freq_v * p2))
    pore_b = np.maximum(0.0, np.sin((u * freq_u + 0.5) * p2)) * np.maximum(0.0, np.sin((v * freq_v + 0.5) * p2))
    mesh_pat = ((pore_a + pore_b) ** 0.85) - 0.30
    buf[..., :3] = np.clip(buf[..., :3] * (1.0 + mesh_pat[..., None] * strength), 0.0, 1.0)
    apply_soft_fabric_weave(
        buf, u, v, strength=strength * 0.45, weave_freq_u=freq_u * 0.8,
        weave_freq_v=freq_v * 0.8, fleece_mottle=0.010, seed=seed,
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
    cheek = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid = (cheek[..., 3] > 0.95) & (cheek[..., 0] > 0.75) & (cheek[..., 1] > 0.65)
    if np.any(valid):
        med = np.median(cheek[valid, :3], axis=0)
        return (float(med[0]), float(med[1]), float(med[2]))
    return (0.968, 0.865, 0.825)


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
        return (max(0.015, min(0.025, r_lat)), max(0.014, min(0.024, r_fwd)))
    return (0.0195, 0.0190)


# -----------------------------------------------------------------------------
# 2048x2048 High-Craft Breathable Athletic Tech Cel Atlas Builder
# -----------------------------------------------------------------------------

def build_sport_shorts_atlas(
    base_atlas_path: Path,
    mannequin: bpy.types.Object,
    out_path: Path,
    size: int = 2048,
) -> Path:
    """Paint crisp 2048x2048 Sport T-Shirt & Shorts athletic-mesh cel atlas (`man` source)."""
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

    # Cheek skin for NeckSkin
    cheek_patch = src_arr[int(0.35 * sh):int(0.405 * sh), int(0.14 * sw):int(0.32 * sw), :]
    valid_cheek = (cheek_patch[..., 3] > 0.95) & (cheek_patch[..., 0] > 0.75) & (cheek_patch[..., 1] > 0.65)
    if np.any(valid_cheek):
        med_c = np.median(cheek_patch[valid_cheek, :3], axis=0)
        neck_skin_base = (float(med_c[0]), float(med_c[1]), float(med_c[2]))
    else:
        neck_skin_base = (0.968, 0.865, 0.825)
    neck_skin_shd = (neck_skin_base[0] * 0.90, neck_skin_base[1] * 0.83, neck_skin_base[2] * 0.80)

    # Exact wrist-matched skin swatch for BareArm & BareLeg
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
    # ZONE 1: Athletic Tech Sport Tee Torso
    # u=0.50 Front Center, u=0.25 Right Side (-X), u=0.75 Left Side (+X), u=0/1 Back Center
    # Color-blocked slate-navy upper yoke & mesh flanks + vibrant burnt-tangerine lower body
    # divided by the iconic crisp white V-chevron piping (`sport-shorts.png`)!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    # 1. Base slate-navy upper yoke & shoulder form lighting
    yoke_hi = smoothstep(0.55, 0.92, v) * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
    back_yoke_hi = smoothstep(0.55, 0.90, v) * (1.0 - smoothstep(0.08, 0.28, np.minimum(u, 1.0 - u)))
    blend_rgb(sub, np.maximum(yoke_hi, back_yoke_hi * 0.80) * 0.56, PAL["navy_lit"])

    # 2. Front & Back Burnt-Tangerine Athletic Lower Panels (framed cleanly by slate-navy side panels!)
    # Front panel: u in [0.345..0.655] (du_f <= 0.155), V-chevron rising from (0.50, 0.495) up to (0.345/0.655, 0.650)!
    du_f = np.abs(u - 0.50)
    v_chev_f = 0.495 + 1.02 * du_f  # crisp sporty ~45 deg V-chevron matching sport-shorts.png!
    in_front_panel = (1.0 - smoothstep(0.150, 0.158, du_f)) * (1.0 - smoothstep(v_chev_f - 0.005, v_chev_f + 0.005, v)) * smoothstep(0.042, 0.052, v)

    # Back panel: u near 0.0 / 1.0 (du_b <= 0.155), matching clean V-chevron on back!
    du_b = np.minimum(u, 1.0 - u)
    v_chev_b = 0.545 + 0.78 * du_b
    in_back_panel = (1.0 - smoothstep(0.150, 0.158, du_b)) * (1.0 - smoothstep(v_chev_b - 0.005, v_chev_b + 0.005, v)) * smoothstep(0.042, 0.052, v)

    in_orange = np.clip(in_front_panel + in_back_panel, 0.0, 1.0)
    blend_rgb(sub, in_orange, PAL["orange_mid"])
    # Broad athletic torso highlight down front & back center tangerine panels
    o_hi_f = (1.0 - smoothstep(0.02, 0.13, du_f)) * smoothstep(0.10, 0.56, v) * in_front_panel
    o_hi_b = (1.0 - smoothstep(0.02, 0.13, du_b)) * smoothstep(0.12, 0.58, v) * in_back_panel
    blend_rgb(sub, np.maximum(o_hi_f * 0.58, o_hi_b * 0.36), PAL["orange_lit"])
    # Soft side-panel shadow along orange edges
    blend_rgb(sub, smoothstep(0.11, 0.155, du_f) * in_front_panel * 0.42, PAL["orange_shd"])
    blend_rgb(sub, smoothstep(0.11, 0.155, du_b) * in_back_panel * 0.42, PAL["orange_shd"])

    # 3. Breathable Charcoal-Slate Side Mesh Flank Panels (`du_side < 0.095`, u ~ 0.25 & 0.75)
    du_side = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
    in_flank = (1.0 - smoothstep(0.090, 0.098, du_side)) * (1.0 - smoothstep(0.68, 0.74, v)) * smoothstep(0.042, 0.052, v)
    blend_rgb(sub, in_flank, PAL["mesh_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.060, du_side)) * in_flank * 0.48, PAL["mesh_shd"])
    # Subtle fine athletic mesh grid inside side panels
    side_grid = np.maximum(0.0, np.sin(u * 260.0 * math.pi * 2.0)) * np.maximum(0.0, np.sin(v * 200.0 * math.pi * 2.0))
    blend_rgb(sub, side_grid * in_flank * 0.28, PAL["navy_ink"])

    # 4. Crisp White V-Chevron Piping Divider (FRONT & BACK, matching sport-shorts.png!)
    # Front white chevron stripe + dark seam outline hugging the orange-to-navy seam!
    f_in_u = 1.0 - smoothstep(0.151, 0.158, du_f)
    d_f_chev = np.abs(v - v_chev_f)
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.022, d_f_chev)) * f_in_u, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.016, d_f_chev)) * f_in_u, PAL["white_pure"])
    # Back white chevron stripe
    b_in_u = 1.0 - smoothstep(0.151, 0.158, du_b)
    d_b_chev = np.abs(v - v_chev_b)
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.018, d_b_chev)) * b_in_u, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.013, d_b_chev)) * b_in_u, PAL["white_pure"])

    # Crisp Raglan Shoulder Yoke & Side-Panel Flatlock Seams!
    for u_seam in (0.346, 0.654, 0.154, 0.846):
        paint_seam_line(sub, u, v, (u_seam, 0.05), (u_seam, 0.36), (u_seam, 0.68),
                        width=0.0024, ink_rgb=PAL["navy_ink"], ink_strength=0.78)
    for ax, ay, bx, by in [
        (0.415, 0.94, 0.305, 0.68),
        (0.585, 0.94, 0.695, 0.68),
        (0.085, 0.94, 0.195, 0.68),
        (0.915, 0.94, 0.805, 0.68),
    ]:
        paint_seam_line(sub, u, v, (ax, ay), (0.5 * (ax + bx), 0.5 * (ay + by) - 0.010), (bx, by),
                        width=0.0026, ink_rgb=PAL["navy_ink"], ink_strength=0.72)
    # Subtle twin white shoulder piping stripes feeding cleanly from neck into the sleeve double-stripes!
    for u_sh in (0.25, 0.75):
        # Upper shoulder cap zone (`v >= 0.82`)
        d_sh_s = np.abs(u - u_sh)
        in_sh_top = smoothstep(0.84, 0.87, v) * (1.0 - smoothstep(0.955, 0.975, v))
        blend_rgb(sub, (1.0 - smoothstep(0.005, 0.009, np.abs(d_sh_s - 0.018))) * in_sh_top * 0.88, PAL["white_pure"])

    # 5. HoYoverse Soft Athletic Jersey Cel Folds (applied OVER BOTH navy & orange panels + chevron!)
    paint_cel_fold(sub, u, v, (0.315, 0.60), (0.370, 0.51), (0.430, 0.40),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.68, 0.74), highlight_tint=(1.12, 1.11, 1.13))
    paint_cel_fold(sub, u, v, (0.685, 0.60), (0.630, 0.51), (0.570, 0.40),
                   shadow_width=0.024, highlight_width=0.017, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.46, highlight_strength=0.28, ink_strength=0.52,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.68, 0.74), highlight_tint=(1.12, 1.11, 1.13))
    paint_cel_fold(sub, u, v, (0.360, 0.28), (0.420, 0.22), (0.485, 0.16),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.42,
                   ink_rgb=PAL["orange_ink"], shadow_tint=(0.74, 0.70, 0.72), highlight_tint=(1.10, 1.10, 1.11))
    paint_cel_fold(sub, u, v, (0.640, 0.28), (0.580, 0.22), (0.515, 0.16),
                   shadow_width=0.022, highlight_width=0.016, ink_width=0.0020,
                   shadow_side=1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.42,
                   ink_rgb=PAL["orange_ink"], shadow_tint=(0.74, 0.70, 0.72), highlight_tint=(1.10, 1.10, 1.11))
    # Back drape folds
    paint_cel_fold(sub, u, v, (0.190, 0.62), (0.135, 0.50), (0.075, 0.36),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.68, 0.74), highlight_tint=(1.12, 1.11, 1.13))
    paint_cel_fold(sub, u, v, (0.810, 0.62), (0.865, 0.50), (0.925, 0.36),
                   shadow_width=0.024, highlight_width=0.016, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.44, highlight_strength=0.26, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.70, 0.68, 0.74), highlight_tint=(1.12, 1.11, 1.13))

    # 6. Double-needle bottom hem stitch (`v = 0.085`) & clean single-color inner hem return (`v < 0.045`)
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.088))) * in_orange * 0.62, PAL["orange_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.003, 0.008, np.abs(v - 0.088))) * (1.0 - in_orange) * 0.68, PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.050))) * 0.80, PAL["navy_ink"])
    # Turned-in bottom hem underside (`v < 0.044`, OutlineTaper=1.0)
    blend_rgb(sub, 1.0 - smoothstep(0.038, 0.048, v), PAL["navy_deep"])

    _apply_athletic_mesh_microtexture(sub, u, v, freq_u=210.0, freq_v=175.0, strength=0.022, seed=13)

    # =========================================================================
    # ZONE 2: Double-Walled Ribbed Athletic Crew/Shallow-V Collar (`SportCollar`)
    # v in [0.00, 0.78] = Ribbed slate-navy outer collar with subtle crisp white upper piping
    # v in [0.80, 1.00] = Single-color deep slate-navy inner wall (`OutlineTaper = 1.0`, ZERO Z-fighting!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_COLLAR)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0
    in_c_out = 1.0 - smoothstep(0.78, 0.80, v)
    in_c_in = smoothstep(0.78, 0.80, v)

    c_rib = np.cos(u * 38.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(0.15, 0.85, c_rib) * in_c_out * 0.30, PAL["navy_lit"])
    blend_rgb(sub, smoothstep(-0.20, -0.90, c_rib) * in_c_out * 0.50, PAL["navy_ink"])
    # Subtle crisp white athletic collar edge piping near top roll (`v = 0.66`)
    blend_rgb(sub, (1.0 - smoothstep(0.024, 0.040, np.abs(v - 0.66))) * in_c_out * 0.92, PAL["white_pure"])
    # Subtle burnt-tangerine accent notch right at front center V (`u = 0.50`)
    d_notch = _sd_polygon(u, v, [(0.475, 0.14), (0.525, 0.14), (0.500, 0.54)])
    blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.008, d_notch)) * in_c_out * 0.90, PAL["orange_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.032, v)) * in_c_out * 0.82, PAL["navy_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=85.0, weave_freq_v=55.0, fleece_mottle=0.008, seed=29)
    # Clean single-color inner collar lining!
    blend_rgb(sub, in_c_in, PAL["navy_shd"])

    # =========================================================================
    # ZONE 3: 3D Rubberized Athletic Chest Emblem Badge (`ChestBadge`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BADGE)
    sub[..., :3] = PAL["navy_deep"]
    sub[..., 3] = 1.0
    # Crisp dynamic white + tangerine angled sport chevron emblem!
    d_bd = _sd_polygon(u, v, [(0.14, 0.86), (0.86, 0.86), (0.82, 0.30), (0.50, 0.10), (0.18, 0.30)])
    blend_rgb(sub, 1.0 - smoothstep(-0.02, 0.02, d_bd), PAL["white_pure"])
    d_bd2 = _sd_polygon(u, v, [(0.24, 0.76), (0.76, 0.76), (0.73, 0.36), (0.50, 0.21), (0.27, 0.36)])
    blend_rgb(sub, 1.0 - smoothstep(-0.02, 0.02, d_bd2), PAL["navy_mid"])
    d_ch = np.minimum(
        _sd_segment(u, v, 0.33, 0.54, 0.50, 0.37),
        _sd_segment(u, v, 0.50, 0.37, 0.67, 0.54),
    )
    blend_rgb(sub, 1.0 - smoothstep(0.052, 0.072, d_ch), PAL["orange_mid"])

    # =========================================================================
    # ZONE 4: Single-Color Inner Hem Return (`ZONE_HEM_INNER`)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_HEM_INNER)
    sub[..., :3] = PAL["navy_deep"]
    sub[..., 3] = 1.0

    # =========================================================================
    # ZONE 5 & 6: Cheek-Matched NeckSkin + Exact Wrist-Matched Limb Skin
    # =========================================================================
    sub, u, v = zone_slice(ZONE_NECK_SKIN)
    sub[..., :3] = neck_skin_base
    sub[..., 3] = 1.0
    chin_shd = smoothstep(0.70, 0.96, v) * (1.0 - smoothstep(0.10, 0.30, np.abs(u - 0.50)))
    blend_rgb(sub, chin_shd * 0.62, neck_skin_shd)

    sub, u, v = zone_slice(ZONE_LIMB_SKIN)
    sub[..., :3] = wrist_skin_base
    sub[..., 3] = 1.0
    inner_limb = (1.0 - smoothstep(0.02, 0.16, np.minimum(u, 1.0 - u))) * smoothstep(0.18, 0.35, v)
    blend_rgb(sub, inner_limb * 0.24, wrist_skin_shd)

    # =========================================================================
    # ZONE 7: Welded Short Athletic Sleeves with Iconic Double White Shoulder-to-Cuff Stripes!
    # u=0.50 Outer Lateral Arm; v=0.00 turned-in inner cuff -> v=0.06..0.14 cuff stitch -> v=1.00 shoulder
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    outer_lit = (1.0 - smoothstep(0.08, 0.36, np.abs(u - 0.50))) * smoothstep(0.22, 0.88, v)
    blend_rgb(sub, outer_lit * 0.50, PAL["navy_lit"])
    inner_arm = 1.0 - smoothstep(0.05, 0.24, np.minimum(u, 1.0 - u))
    blend_rgb(sub, inner_arm * 0.54, PAL["navy_shd"])

    # ICONIC DOUBLE WHITE ATHLETIC SHOULDER-TO-CUFF STRIPES (`u = 0.50 ± 0.044`, matching sport-shorts.png!)
    in_slv_out = smoothstep(0.052, 0.062, v)
    du_s = np.abs(u - 0.50)
    stripe_track = (1.0 - smoothstep(0.066, 0.074, du_s)) * in_slv_out
    blend_rgb(sub, stripe_track * 0.45, PAL["navy_deep"])
    for u_off in (-0.036, 0.036):
        d_st = np.abs(u - (0.50 + u_off))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.021, d_st)) * in_slv_out, PAL["white_pure"])
    # Subtle thin orange piping bar right at cuff edge (`v = 0.10`) tying sleeve into orange torso!
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.014, np.abs(v - 0.115))) * in_slv_out * (1.0 - stripe_track) * 0.78, PAL["orange_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.005, 0.011, np.abs(v - 0.062))) * 0.85, PAL["navy_ink"])

    # Soft sleeve folds shaded OVER stripes & navy mesh!
    paint_cel_fold(sub, u, v, (0.14, 0.66), (0.26, 0.52), (0.38, 0.34),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=-1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["navy_ink"])
    paint_cel_fold(sub, u, v, (0.86, 0.66), (0.74, 0.52), (0.62, 0.34),
                   shadow_width=0.036, highlight_width=0.024, ink_width=0.0028,
                   shadow_side=1.0, shadow_strength=0.48, highlight_strength=0.28, ink_strength=0.56,
                   ink_rgb=PAL["navy_ink"])
    # Single-color turned-in inner sleeve cuff (`v < 0.055`, OutlineTaper=1.0)
    blend_rgb(sub, 1.0 - smoothstep(0.048, 0.058, v), PAL["navy_deep"])

    _apply_athletic_mesh_microtexture(sub, u, v, freq_u=165.0, freq_v=125.0, strength=0.020, seed=41)

    # =========================================================================
    # ZONE 8 & 9: Athletic Running Shorts (`ZONE_PELVIS` + `ZONE_SHORTS`)
    # Shared EXACT side-stripe half-widths (`STRIPE_ORANGE_HW`, `STRIPE_WHITE_EDGE_HW`) because
    # `n_pw = 24, M = 12, K = 11` gives `Δu_pelvis == Δu_leg == 1/24` with outer hip pinned to u=0.50!
    # =========================================================================
    STRIPE_ORANGE_HW = 0.088
    STRIPE_EDGE_HW = 0.098

    # Fill inter-zone gutter between ZONE_SHORTS (v=0.244) and ZONE_PELVIS (v=0.256) with navy_mid
    # so mipmap/bilinear filtering NEVER bleeds ZONE_SHORTS's u=0.50 orange stripe into ZONE_PELVIS's u=0.50 crotch!
    sub_gut, _, _ = zone_slice(((0.00, 1.00), (0.244, 0.256)))
    sub_gut[..., :3] = PAL["navy_mid"]
    sub_gut[..., 3] = 1.0

    # --- ZONE 8: Athletic Shorts Pelvis (u=0.50 Front, u=0.25 R-Hip, u=0.75 L-Hip, u=0/1 Back) ---
    sub, u, v = zone_slice(ZONE_PELVIS)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    hip_hi = (
        (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.37)))
        + (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.63)))
    )
    blend_rgb(sub, np.clip(hip_hi, 0.0, 1.0) * 0.52, PAL["navy_lit"])
    back_hi = 1.0 - smoothstep(0.04, 0.20, np.minimum(np.abs(u - 0.13), np.abs(u - 0.87)))
    blend_rgb(sub, back_hi * 0.30, PAL["navy_lit"])
    crotch_ao = (1.0 - smoothstep(0.02, 0.10, np.abs(u - 0.50))) * (1.0 - smoothstep(0.04, 0.32, v))
    blend_rgb(sub, crotch_ao * 0.45, PAL["navy_shd"])

    # Razor-straight continuous burnt-tangerine outer hip stripes (`u = 0.25, 0.75`) matching leg stripes 1:1!
    for u_hip in (0.25, 0.75):
        du_h = np.abs(u - u_hip)
        blend_rgb(sub, 1.0 - smoothstep(STRIPE_EDGE_HW, STRIPE_EDGE_HW + 0.006, du_h), PAL["navy_ink"])
        o_h = 1.0 - smoothstep(STRIPE_ORANGE_HW, STRIPE_ORANGE_HW + 0.006, du_h)
        blend_rgb(sub, o_h, PAL["orange_mid"])
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.065, du_h)) * o_h * 0.36, PAL["orange_lit"])

    # Athletic center front seam, crotch Y-folds, & angled zip-pocket seams (cleanly in front of stripe!)
    paint_seam_line(sub, u, v, (0.50, 0.90), (0.50, 0.48), (0.50, 0.10),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.72)
    paint_seam_line(sub, u, v, (0.375, 0.84), (0.362, 0.56), (0.355, 0.26),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    paint_seam_line(sub, u, v, (0.625, 0.84), (0.638, 0.56), (0.645, 0.26),
                    width=0.0030, ink_rgb=PAL["navy_ink"], ink_strength=0.76)
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.43, 0.34), (0.36, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0024,
                   shadow_side=-1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"])
    paint_cel_fold(sub, u, v, (0.50, 0.18), (0.57, 0.34), (0.64, 0.50),
                   shadow_width=0.032, highlight_width=0.024, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.45, highlight_strength=0.28, ink_strength=0.48,
                   ink_rgb=PAL["navy_ink"])
    paint_seam_line(sub, u, v, (0.004, 0.90), (0.004, 0.48), (0.004, 0.08),
                    width=0.0028, ink_rgb=PAL["navy_ink"], ink_strength=0.68)

    _apply_athletic_mesh_microtexture(sub, u, v, freq_u=180.0, freq_v=85.0, strength=0.020, seed=53)

    # --- ZONE 9: Athletic Running Shorts Legs ---
    # u=0.50 EXACT OUTER LATERAL LEG (pinned 1-to-1 to pelvis hip!); u=0.75 Front; u=0.25 Back; u=0/1 Inseam
    sub, u, v = zone_slice(ZONE_SHORTS)
    sub[..., :3] = PAL["navy_mid"]
    sub[..., 3] = 1.0

    inner_leg = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.78, 0.98, v))
    blend_rgb(sub, inner_leg * 0.58, PAL["navy_shd"])
    front_sheen = (1.0 - smoothstep(0.04, 0.24, np.abs(u - 0.74))) * smoothstep(0.14, 0.92, v)
    back_sheen = (1.0 - smoothstep(0.05, 0.22, np.abs(u - 0.26))) * smoothstep(0.14, 0.88, v)
    blend_rgb(sub, np.maximum(front_sheen * 0.56, back_sheen * 0.34), PAL["navy_lit"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, np.minimum(u, 1.0 - u))) * 0.72, PAL["navy_ink"])

    # 1. RAZOR-STRAIGHT CONTINUOUS ORANGE SIDE STRIPE (exact same half-width as ZONE_PELVIS!)
    in_leg_out = smoothstep(0.050, 0.060, v)
    du_leg = np.abs(u - 0.50)
    blend_rgb(sub, (1.0 - smoothstep(STRIPE_EDGE_HW, STRIPE_EDGE_HW + 0.006, du_leg)) * in_leg_out, PAL["navy_ink"])
    o_leg = (1.0 - smoothstep(STRIPE_ORANGE_HW, STRIPE_ORANGE_HW + 0.006, du_leg)) * in_leg_out
    blend_rgb(sub, o_leg, PAL["orange_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.015, 0.065, du_leg)) * o_leg * 0.36, PAL["orange_lit"])

    # 2. Iconic Crisp Burnt-Tangerine Bottom Hem Binding Trim (`v in [0.062..0.145]`, matching sport-shorts.png!)
    hem_trim = smoothstep(0.056, 0.064, v) * (1.0 - smoothstep(0.138, 0.146, v))
    blend_rgb(sub, hem_trim, PAL["orange_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.144))) * (1.0 - o_leg) * 0.82, PAL["navy_ink"])
    # Clean turned-in single-color warm shadowed-orange inner hem (`v < 0.056`, OutlineTaper=1.0 -> zero dark specks!)
    blend_rgb(sub, 1.0 - smoothstep(0.048, 0.060, v), PAL["orange_shd"])

    # 3. Soft athletic cloth drape folds shaded OVER BOTH navy cloth & orange side stripe!
    paint_cel_fold(sub, u, v, (0.88, 0.86), (0.81, 0.56), (0.76, 0.20),
                   shadow_width=0.040, highlight_width=0.028, ink_width=0.0024,
                   shadow_side=1.0, shadow_strength=0.40, highlight_strength=0.26, ink_strength=0.40,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.14, 1.13, 1.15))
    paint_cel_fold(sub, u, v, (0.68, 0.80), (0.65, 0.52), (0.62, 0.20),
                   shadow_width=0.032, highlight_width=0.022, ink_width=0.0020,
                   shadow_side=-1.0, shadow_strength=0.34, highlight_strength=0.22, ink_strength=0.36,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.74, 0.74, 0.80), highlight_tint=(1.12, 1.12, 1.14))
    paint_cel_fold(sub, u, v, (0.16, 0.82), (0.23, 0.52), (0.28, 0.20),
                   shadow_width=0.038, highlight_width=0.026, ink_width=0.0022,
                   shadow_side=-1.0, shadow_strength=0.38, highlight_strength=0.24, ink_strength=0.38,
                   ink_rgb=PAL["navy_ink"], shadow_tint=(0.72, 0.72, 0.78), highlight_tint=(1.14, 1.13, 1.15))

    _apply_athletic_mesh_microtexture(sub, u, v, freq_u=165.0, freq_v=145.0, strength=0.020, seed=61)

    # =========================================================================
    # ZONE 10: Athletic Accent Swatch (Tangerine / White)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_ACCENT)
    sub[..., :3] = PAL["orange_mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.4, 0.9, v) * 0.45, PAL["orange_lit"])

    # =========================================================================
    # ZONE 11: Ribbed Athletic Crew Socks with Twin Burnt-Tangerine Stripes (`sport-shorts.png`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SOCK)
    sub[..., :3] = PAL["sock_white"]
    sub[..., 3] = 1.0
    s_wave = np.cos(u * 22.0 * math.pi * 2.0)
    blend_rgb(sub, smoothstep(-0.20, -0.90, s_wave) * 0.26, PAL["sock_shd"])
    # Twin crisp tangerine-orange athletic cuff stripes matching sport-shorts.png!
    blend_rgb(sub, 1.0 - smoothstep(0.024, 0.040, np.abs(v - 0.76)), PAL["orange_mid"])
    blend_rgb(sub, 1.0 - smoothstep(0.022, 0.038, np.abs(v - 0.87)), PAL["orange_mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.014, 0.030, 1.0 - v)) * 0.56, PAL["sock_ink"])
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=80.0, weave_freq_v=60.0, fleece_mottle=0.008, seed=71)

    # =========================================================================
    # ZONE 12: Sleek Off-White & Slate-Navy Running Sneakers (`sport-shorts.png`!)
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SHOE)
    sub[..., :3] = PAL["shoe_white"]
    sub[..., 3] = 1.0
    blend_rgb(sub, smoothstep(0.38, 0.82, v) * 0.40, PAL["shoe_white_hi"])
    # Sculpted athletic EVA midsole + slate-navy rubber tread outsole + subtle midsole channel
    blend_rgb(sub, 1.0 - smoothstep(0.29, 0.31, v), PAL["shoe_sole"])
    blend_rgb(sub, 1.0 - smoothstep(0.080, 0.100, v), PAL["shoe_tread"])
    blend_rgb(sub, 1.0 - smoothstep(0.009, 0.020, np.abs(v - 0.30)), PAL["navy_ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.19))) * 0.45, PAL["shoe_mid_grey"])
    # Slate-navy heel stabilizer counter + dynamic forward-sweeping navy athletic side swoop!
    heel_pan = (1.0 - smoothstep(0.13, 0.17, np.minimum(u, 1.0 - u))) * smoothstep(0.30, 0.32, v) * (1.0 - smoothstep(0.74, 0.78, v))
    blend_rgb(sub, heel_pan, PAL["navy_mid"])
    # Dynamic slanted side stripe swoop (`sport-shorts.png` signature dark-navy side flash!)
    du_sh = np.abs(u - 0.50)
    v_swoop = 0.48 - 0.24 * np.clip((du_sh - 0.16) / 0.26, 0.0, 1.0)
    swoop_m = (
        (1.0 - smoothstep(0.042, 0.058, np.abs(v - v_swoop)))
        * smoothstep(0.15, 0.19, du_sh)
        * (1.0 - smoothstep(0.38, 0.42, du_sh))
        * smoothstep(0.30, 0.33, v)
    )
    blend_rgb(sub, swoop_m, PAL["navy_mid"])
    # Tiny energetic tangerine heel-pull accent tab!
    heel_tab = (1.0 - smoothstep(0.055, 0.085, np.minimum(u, 1.0 - u))) * smoothstep(0.74, 0.78, v) * (1.0 - smoothstep(0.90, 0.94, v))
    blend_rgb(sub, heel_tab, PAL["orange_mid"])
    # Cool slate-grey athletic mesh vamp & tongue with crisp white speed laces!
    tongue = (1.0 - smoothstep(0.105, 0.125, np.abs(u - 0.50))) * smoothstep(0.46, 0.50, v)
    blend_rgb(sub, tongue, PAL["shoe_slate"])
    for lv in (0.54, 0.62, 0.70, 0.78):
        dl = _sd_segment(u, v, 0.405, lv, 0.595, lv)
        blend_rgb(sub, (1.0 - smoothstep(0.011, 0.022, dl)) * tongue, PAL["shoe_sole"])
    # Padded slate-navy athletic ankle collar rim
    collar = smoothstep(0.84, 0.88, v) * (1.0 - tongue)
    blend_rgb(sub, collar, PAL["shoe_collar"])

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
# Main Garment Assembly for Sport T-Shirt & Shorts (`sport-shorts`, Male-Only `man` + `boy`)
# -----------------------------------------------------------------------------

def build_sport_shorts() -> dict[str, Any]:
    body_key = "man"
    out_stem = "sport-shorts"
    is_male = True

    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.open_mainfile(filepath=str(template_path))

    scene = bpy.context.scene
    scene["metro_asset_kind"] = "outfit"
    scene["metro_asset_id"] = "sport-shorts"
    scene["metro_source_body"] = body_key

    arm = bpy.data.objects["Armature"]
    mannequin = bpy.data.objects["MannequinBody"]

    template_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
    atlas_path = OUTFIT_SRC_DIR / f"{out_stem}_atlas.png"
    build_sport_shorts_atlas(template_atlas, mannequin, atlas_path, size=2048)
    mat = create_anime_material(f"OutfitMat_{out_stem}", image_path=atlas_path, cel_shaded=True)

    cur_entry = next(
        (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == "sport-shorts"),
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
    neck_z = head_z - 0.048
    s = head_z / 1.3723

    # Measure exact bare wrist radii BEFORE hiding MannequinBody
    wr_r_lat, wr_r_fwd = _measure_wrist_radius(mannequin, arm, "Left")

    def w_torso(co: Vector) -> dict[str, float]:
        t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
        return {"Hips": 1.0 - t_ch, "Chest": t_ch}

    def w_collar(co: Vector) -> dict[str, float]:
        t_hd = 0.12 * _sstep(neck_z + 0.01 * s, neck_z + 0.055 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    def w_chest_only(_co: Vector) -> dict[str, float]:
        return {"Chest": 1.0}

    # -------------------------------------------------------------------------
    # 1. BaseSkin: Explicit Covered-Bone Culling Keeping Head, Wrists & ALL 10 Articulated Fingers!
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
    sh_half_x = abs(p_sh_l.x) + 0.008
    z_tee_hem = hips_z - 0.042 * s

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

    def tee_bounds(z: float, extra_pad: float = 0.0, waist_fill: float = 0.24) -> tuple[float, float, float]:
        # Crisp athletic performance tee drape: preserves ~76% of the male S-curve while staying
        # strictly narrower than LeftArm.x at the ribcage for clean arm-torso outline separation!
        return body.torso_draped(
            z,
            ease_x=0.009 * s + extra_pad,
            ease_front=0.010 * s + extra_pad,
            ease_back=0.011 * s + extra_pad,
            waist_fill=waist_fill,
        )

    def w_neck(co: Vector) -> dict[str, float]:
        # Capped at 0.88 Head so boy refit (anime_face.py > 0.92) never chops off the neck!
        t_hd = 0.88 * _sstep(head_z - 0.036 * s, head_z + 0.018 * s, co.z)
        return {"Chest": 1.0 - t_hd, "Head": t_hd}

    nk_r = 0.041 * s
    neck_levels = [
        (sh_z - 0.065 * s, 0.072 * s, -0.068 * s, 0.064 * s, 0.00),
        (neck_z - 0.020 * s, 0.052 * s, -0.048 * s, 0.046 * s, 0.22),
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
    # 3. ONE CONTINUOUS WELDED ATHLETIC TECH SPORT TEE MANIFOLD (`TeeWhole`)
    # -------------------------------------------------------------------------
    # Precompute top-thigh outer X so untucked athletic tee hem clears shorts hips cleanly (+6 mm!)
    z_crotch = p_th_l.z - 0.088 * s
    z_top_leg_ref = z_crotch - 0.048 * s
    t_leg_ref = _clamp01((z_top_leg_ref - p_kn_l.z) / max(0.05, p_th_l.z - p_kn_l.z))
    bc_x_ref = abs(p_kn_l.lerp(p_th_l, t_leg_ref).x)
    _, _, rx_leg_ref = body.leg_bounds(z_top_leg_ref)
    x_outer_top_leg = bc_x_ref + rx_leg_ref + 0.011 * s

    n_u = 48
    collar_rx_inner = nk_r * 1.15
    z_arm_bot = sh_z - 0.082 * s
    z_span = max(0.10 * s, z_arm_bot - z_tee_hem)
    z_sh_top = sh_z + 0.015 * s
    z_nk_seam = max(z_sh_top + 0.012 * s, neck_z + 0.002 * s)
    z_trap_mid = 0.5 * (z_sh_top + z_nk_seam)

    # Armhole rows iv = 10..14 (4 steps) x 8 cols (half_span=4) -> 24-vert armhole welded 1-to-1 to 24-seg sleeves!
    # Row 0 is turned-in inner hem (`OutlineTaper = 1.0`) cleanly tucked inside row 1!
    v_levels = [
        (0.000, z_tee_hem + 0.010 * s,         -0.006 * s, 0.0, 0.0, 0.16), # 0 turned-in inner hem (OutlineTaper=1.0)
        (0.050, z_tee_hem,                      0.006 * s, 0.55, 0.35, 0.28),# 1 crisp athletic bottom hem!
        (0.120, z_tee_hem + z_span * 0.10,      0.005 * s, 0.45, 0.30, 0.28),# 2 lower hip drape
        (0.200, z_tee_hem + z_span * 0.22,      0.004 * s, 0.32, 0.25, 0.26),# 3 lower waist
        (0.290, z_tee_hem + z_span * 0.35,      0.003 * s, 0.22, 0.20, 0.24),# 4 waist S-curve
        (0.380, z_tee_hem + z_span * 0.48,      0.002 * s, 0.14, 0.16, 0.22),# 5 lower ribcage
        (0.470, z_tee_hem + z_span * 0.61,      0.002 * s, 0.08, 0.12, 0.18),# 6 mid chest (V-chevron!)
        (0.555, z_tee_hem + z_span * 0.74,      0.001 * s, 0.04, 0.08, 0.14),# 7 upper chest
        (0.620, z_tee_hem + z_span * 0.84,      0.001 * s, 0.00, 0.04, 0.10),# 8
        (0.675, z_tee_hem + z_span * 0.93,      0.001 * s, 0.00, 0.00, 0.08),# 9
        (0.715, z_arm_bot,                      0.001 * s, 0.00, 0.00, 0.08),# 10 <- armhole bottom (armpit)
        (0.785, sh_z - 0.046 * s,               0.001 * s, 0.00, 0.00, 0.06),# 11
        (0.850, sh_z - 0.016 * s,               0.000 * s, 0.00, 0.00, 0.04),# 12
        (0.905, sh_z + 0.002 * s,              -0.001 * s, 0.00, 0.00, 0.02),# 13
        (0.950, z_sh_top,                      -0.001 * s, 0.00, 0.00, 0.00),# 14 <- armhole top (shoulder slope start)
        (0.978, z_trap_mid,                    -0.001 * s, 0.00, 0.00, 0.00),# 15 smooth trapezius slope
        (1.000, z_nk_seam,                     -0.002 * s, 0.00, 0.00, 0.00),# 16 clean neck seam strictly outside collar inner wall!
    ]
    for iv_chk in range(1, 16):
        if v_levels[iv_chk + 1][1] <= v_levels[iv_chk][1] + 0.002 * s:
            raise RuntimeError(f"{out_stem}: non-monotonic torso ring Z at iv={iv_chk}: {v_levels[iv_chk][1]:.4f} -> {v_levels[iv_chk + 1][1]:.4f}")

    yf_sh14, yb_sh14, rx_sh14 = tee_bounds(z_sh_top, extra_pad=-0.001 * s, waist_fill=0.0)
    torso_rings = []
    torso_vs = []
    for iv_row, (v_uv, z_ring, extra_pad, wave_amt, drape_amt, wfill) in enumerate(v_levels):
        yf, yb, rx = tee_bounds(z_ring, extra_pad=extra_pad, waist_fill=wfill)
        # Keep untucked athletic tee lower hem smoothly clearing shorts waistband (+6 mm!)
        if 0.04 <= v_uv <= 0.24:
            hem_w = 1.0 - _sstep(0.05, 0.24, v_uv)
            rx = max(rx, x_outer_top_leg + 0.005 * s * hem_w)
            yf = min(yf, body.torso_bounds(z_ring)[0] - (0.015 + 0.005 * hem_w) * s)
            yb = max(yb, body.torso_bounds(z_ring)[1] + (0.016 + 0.004 * hem_w) * s)
        elif iv_row == 0:
            # Turned-in inner hem lip stays neatly tucked inside row 1 & outside shorts
            rx = max(rx, x_outer_top_leg - 0.001 * s)
        if iv_row == 15:
            rx = rx_sh14 * 0.52 + (nk_r * 1.32) * 0.48
            yf = yf_sh14 * 0.50 + (-nk_r * 1.30) * 0.50
            yb = yb_sh14 * 0.50 + (nk_r * 1.28) * 0.50
        elif iv_row == 16:
            rx = nk_r * 1.30
            yf = -nk_r * 1.28
            yb = nk_r * 1.26

        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_u)
            w_mod = (
                0.0024 * s * wave_amt * (0.65 * math.cos(7.0 * az + 0.3) + 0.35 * math.sin(11.0 * az))
                + 0.0015 * s * drape_amt * math.sin(5.0 * az + v_uv * 8.0) * (abs(math.sin(az)) ** 0.7)
            )
            x_p, y_p = body.eval_torso_xy(az, yf - w_mod, yb + w_mod, rx + w_mod)
            z_cur = z_ring
            if iv_row >= 15:
                # Subtle athletic shallow-V / crew front neckline scoop
                front_v = max(0.0, math.cos(az)) ** 1.75
                t_top = 0.52 if iv_row == 15 else 1.00
                z_cur -= 0.022 * s * front_v * t_top
            if iv_row in (1, 2):
                # Subtle athletic drop-tail hem dip at back
                z_cur -= max(0.0, -math.cos(az)) * 0.005 * s * (1.0 if iv_row == 1 else 0.45)
            ring.append(Vector((x_p, y_p, z_cur)))
        torso_rings.append(ring)
        torso_vs.append(v_uv)

    # Concentric 24-seg short athletic raglan sleeves + 3-ring rounded anime deltoid shoulder dome!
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

        # Sporty short athletic sleeve ending cleanly at ~66% down upper arm (above elbow)
        # with crisp turned-in cuff interior (`idx=0`, OutlineTaper=1.0) and 3-ring rounded deltoid dome!
        slv_profile = [
            (p_sh.lerp(p_el, 0.595), 0.036 * s, 0.000, 0.0, None),  # 0 turned-in cuff interior (OutlineTaper=1.0)
            (p_sh.lerp(p_el, 0.665), 0.045 * s, 0.062, 0.22, None), # 1 athletic sleeve cuff rim
            (p_sh.lerp(p_el, 0.610), 0.047 * s, 0.165, 0.24, None), # 2 cuff stitch band
            (p_sh.lerp(p_el, 0.530), 0.048 * s, 0.320, 0.20, None), # 3 lower athletic sleeve
            (p_sh.lerp(p_el, 0.430), 0.048 * s, 0.500, 0.14, None), # 4 mid bicep
            (p_sh.lerp(p_el, 0.325), 0.048 * s, 0.690, 0.06, None), # 5 upper bicep
            # 3-ring rounded anime deltoid shoulder dome curving monotonically DOWN & OUT!
            (p_sh.lerp(p_el, 0.230), 0.049 * s, 0.815, 0.0, Vector((-sgn * 0.40, 0.0, 0.916)).normalized()),
            (p_sh + Vector((sgn * 0.002 * s, 0.0, -0.032 * s)), 0.050 * s, 0.892, 0.0, Vector((-sgn * 0.68, 0.0, 0.733)).normalized()),
            (p_sh + Vector((-sgn * 0.015 * s, 0.0, -0.020 * s)), 0.051 * s, 0.948, 0.0, Vector((-sgn * 0.90, 0.0, 0.436)).normalized()),
        ]

        slv_rings = []
        slv_vs = []
        n_su = 24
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
            # 100% concentric around bone axis (`out_shift = 0`); tiny armpit ease high on bicep only!
            upper_inner_ease = _sstep(0.54, 0.68, v_uv) * (1.0 - _sstep(0.78, 0.88, v_uv))
            for iu in range(n_su):
                a = -math.pi + (2.0 * math.pi * iu) / float(n_su)
                ca = math.cos(a)
                sa = math.sin(a)
                r_mod = rad + 0.0014 * s * wave * (0.65 * math.cos(6.0 * a + 0.3) + 0.35 * math.sin(4.0 * a))
                r_lat = r_mod * (1.0 - 0.14 * upper_inner_ease * ((-ca) ** 0.85)) if ca < 0.0 else r_mod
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
        psh, pel, _pwr, du, lu, _df, _lf = arm_axes[side_name]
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

    # Suppress inverted-hull outlines on:
    #  - turned-in bottom tee hem (`v_torso <= 0.046`)
    #  - hidden top neck seam (`v_torso >= 0.968`)
    #  - turned-in short-sleeve inner cuff (`v_slv <= 0.055`)
    uv0_tw = tee_obj.data.uv_layers.get("UVMap")
    uv1_tw = tee_obj.data.uv_layers.get("OutlineTaper")
    if uv0_tw is not None and uv1_tw is not None:
        (_, _), (tv0, tv1) = ZONE_TORSO
        v_t_lo = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.046)
        v_t_hi = tv0 + (tv1 - tv0) * (0.008 + 0.984 * 0.968)
        (_, _), (sv0, sv1) = ZONE_SLEEVE
        v_s_lo = sv0 + (sv1 - sv0) * (0.008 + 0.984 * 0.055)
        for poly in tee_obj.data.polygons:
            vs_p = [uv0_tw.data[li].uv.y for li in poly.loop_indices]
            if min(vs_p) >= tv0 - 1e-4:
                if min(vs_p) <= v_t_lo or max(vs_p) >= v_t_hi:
                    for li in poly.loop_indices:
                        uv1_tw.data[li].uv = (1.0, 0.0)
            elif min(vs_p) >= sv0 - 1e-4 and max(vs_p) <= sv1 + 1e-4 and min(vs_p) <= v_s_lo:
                for li in poly.loop_indices:
                    uv1_tw.data[li].uv = (1.0, 0.0)

    # -------------------------------------------------------------------------
    # 4. Continuous Double-Walled Ribbed Athletic Crew/Shallow-V Collar (`SportCollar`)
    # Clean raised athletic rib collar wrapping the neck opening (`OutlineTaper=1.0` single-color
    # inner wall + 0 intrusion of `TeeWhole` inside collar opening!).
    # -------------------------------------------------------------------------
    bpy.context.view_layer.update()

    def drape_point_on_tee(pt: Vector, offset: float) -> Vector:
        ok, loc, nrm, _ = tee_obj.closest_point_on_mesh(pt)
        if not ok:
            return pt
        n_out = nrm.normalized() if nrm.length_squared > 1e-8 else Vector((pt.x, pt.y, 0.5)).normalized()
        rad_dir = Vector((loc.x, loc.y, 0.0))
        if rad_dir.length_squared > 1e-6 and n_out.dot(rad_dir.normalized()) < -0.15:
            n_out = (rad_dir.normalized() + Vector((0.0, 0.0, 0.55))).normalized()
        return loc + n_out * offset

    n_col_u = 48
    # (v_uv, mode, r_scale, dz_off, proud_out)
    # mode 0: outer bottom rib tucked neatly over TeeWhole neck seam (+4.5 mm!)
    # mode 1: mid ribbed band standing crisply around neck
    # mode 2: top rolled athletic collar crest (+white piping!)
    # mode 3: inner single-color wall turning cleanly 90 deg inward (`OutlineTaper=1.0`)
    col_specs = [
        (0.00, 0, 1.44, -0.008 * s, 0.0045 * s), # 0 outer bottom edge seated over tee neck seam
        (0.28, 1, 1.36,  0.001 * s, 0.0052 * s), # 1 lower-mid rib band
        (0.56, 1, 1.28,  0.011 * s, 0.0048 * s), # 2 upper rib band (white piping)
        (0.76, 2, 1.22,  0.017 * s, 0.0000 * s), # 3 rolled top crest
        (0.86, 3, 1.12,  0.015 * s, 0.0000 * s), # 4 single-color inner rim (`OutlineTaper=1.0`)
        (0.94, 3, 1.10,  0.002 * s, 0.0000 * s), # 5 inner wall hugging NeckSkin
        (1.00, 3, 1.08, -0.014 * s, 0.0000 * s), # 6 inner bottom tucked cleanly inside neck seam
    ]
    col_rings = []
    col_vs = []
    for iv_c, (v_uv, mode, r_sc, dz_off, proud_out) in enumerate(col_specs):
        ring = []
        for iu in range(n_col_u):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_col_u)
            cf = math.cos(az)
            front_w = max(0.0, cf)
            # Crisp athletic shallow-V crew dip at front center!
            z_base = z_nk_seam - 0.022 * s * (front_w ** 1.75)
            rx_c = nk_r * r_sc
            yf_c = -nk_r * (r_sc * 0.99)
            yb_c = nk_r * (r_sc * 0.97)
            x_p, y_p = body.eval_torso_xy(az, yf_c, yb_c, rx_c)
            pt_c = Vector((x_p, y_p, z_base + dz_off))
            if mode == 0:
                pt_c = drape_point_on_tee(pt_c, proud_out)
            ring.append(pt_c)
        col_rings.append(ring)
        col_vs.append(v_uv)

    def collar_taper_fn(iv: int, _iu: int, _um: float, _vm: float) -> float:
        return 1.0 if iv >= 3 else 0.15

    build_loft_mesh(
        f"{out_stem}_SportCollar", col_rings, ZONE_COLLAR, outfit_col, mat,
        bone_names, w_collar, closed_u=True, v_coords=col_vs, face_taper_fn=collar_taper_fn,
    )

    # -------------------------------------------------------------------------
    # 5. Surface-Snapped 3D Rubberized Athletic Chest Badge (`ChestBadge`, char-left upper navy yoke!)
    # -------------------------------------------------------------------------
    z_bd_bot = chest_z + 0.095 * s
    z_bd_top = chest_z + 0.134 * s
    az_bd_c = math.radians(26.0)  # char-left upper chest (+X), cleanly above white V-chevron!
    az_bd_hw = math.radians(8.5)
    bd_rings = []
    bd_vs = []
    for v_uv, proud_b in ((0.00, 0.0005 * s), (0.15, 0.0034 * s), (0.50, 0.0038 * s), (0.85, 0.0034 * s), (1.00, 0.0005 * s)):
        z_p = z_bd_bot + (z_bd_top - z_bd_bot) * v_uv
        yf_p, yb_p, rx_p = tee_bounds(z_p, extra_pad=0.002 * s, waist_fill=0.12)
        ring = []
        for iu in range(6):
            fu = iu / 5.0
            az = az_bd_c + (-1.0 + 2.0 * fu) * az_bd_hw
            edge = _sstep(0.0, 0.22, fu) * _sstep(0.0, 0.22, 1.0 - fu)
            off = 0.0005 * s + (proud_b - 0.0005 * s) * edge
            x_q, y_q = body.eval_torso_xy(az, yf_p - 0.006 * s, yb_p, rx_p + 0.006 * s)
            ok_b, loc_b, nrm_b, _ = tee_obj.closest_point_on_mesh(Vector((x_q, y_q, z_p)))
            if ok_b:
                nb = nrm_b.normalized() if nrm_b.length_squared > 1e-8 else Vector((0.0, -1.0, 0.0))
                if nb.y > 0.0:
                    nb = -nb
                ring.append(loc_b + nb * off)
            else:
                ring.append(Vector((x_q, y_q, z_p)))
        bd_rings.append(ring)
        bd_vs.append(v_uv)

    badge_obj = build_loft_mesh(
        f"{out_stem}_ChestBadge", bd_rings, ZONE_BADGE, outfit_col, mat,
        bone_names, w_chest_only, closed_u=False, taper_val=0.45, v_coords=bd_vs,
    )
    transfer_weights_from_target(badge_obj, tee_obj, bone_names)

    # -------------------------------------------------------------------------
    # 6. Anatomical Male Bare Arms (`BareArm_Left`, `BareArm_Right`) — Wrist-Matched Skin Swatch!
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        p_sh, p_el, p_wr, du, lu, df, lf = arm_axes[side]
        sgn = 1.0 if p_sh.x >= 0.0 else -1.0

        arm_skin_profile = [
            (p_el.lerp(p_wr, 1.045), wr_r_lat * 0.88, wr_r_fwd * 0.88, 0.00), # tucked cleanly into BaseSkin hand
            (p_el.lerp(p_wr, 1.000), wr_r_lat * 1.00, wr_r_fwd * 1.00, 0.06), # exact wrist joint match!
            (p_el.lerp(p_wr, 0.890), wr_r_lat * 1.06, wr_r_fwd * 1.05, 0.15), # distal wrist
            (p_el.lerp(p_wr, 0.700), 0.0252 * s,      0.0240 * s,      0.30), # lower forearm
            (p_el.lerp(p_wr, 0.460), 0.0300 * s,      0.0285 * s,      0.46), # mid forearm athletic swell
            (p_el.lerp(p_wr, 0.210), 0.0328 * s,      0.0312 * s,      0.60), # upper forearm
            (p_el,                   0.0308 * s,      0.0292 * s,      0.69), # sleek elbow
            (p_sh.lerp(p_el, 0.800), 0.0334 * s,      0.0318 * s,      0.79), # lower bicep emerging from sleeve
            (p_sh.lerp(p_el, 0.600), 0.0350 * s,      0.0335 * s,      0.90), # mid bicep inside sleeve cuff
            (p_sh.lerp(p_el, 0.420), 0.0355 * s,      0.0340 * s,      1.00), # deep inside short sleeve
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
    # 7. ONE CONTINUOUS WELDED ATHLETIC RUNNING SHORTS MANIFOLD (`BottomsWhole`)
    # `n_pw = 24, M = 12, K = 11 -> 24-vert` legs for razor-straight continuous orange side stripes!
    # -------------------------------------------------------------------------
    z_waist_top = z_tee_hem + 0.032 * s
    pelv_rings = []
    pelv_vs = [0.00, 0.25, 0.50, 0.74, 1.00]
    pelv_zs = [
        z_crotch,
        z_crotch + (z_tee_hem - z_crotch) * 0.34,
        z_crotch + (z_tee_hem - z_crotch) * 0.68,
        z_tee_hem - 0.004 * s,
        z_waist_top,
    ]
    n_pw = 24
    for iv, z in enumerate(pelv_zs):
        top_tuck = 0.008 * s if iv == len(pelv_zs) - 1 else 0.0
        yf, yb, rx = body.torso_draped(
            z,
            ease_x=0.010 * s - top_tuck,
            ease_front=0.006 * s - top_tuck,
            ease_back=0.014 * s - top_tuck,
            waist_fill=0.04,
        )
        if iv < len(pelv_zs) - 1:
            t_up = pelv_vs[iv] / 0.74
            rx_smooth = x_outer_top_leg - (0.005 * s) * (t_up ** 1.35)
            rx = max(rx, rx_smooth)
        ring = []
        for iu in range(n_pw):
            az = -math.pi + (2.0 * math.pi * iu) / float(n_pw)
            w_p = 0.0010 * s * math.sin(6.0 * az) * max(0.0, 1.0 - iv * 0.30)
            x_p, y_p = body.eval_torso_xy(az, yf - w_p, yb + w_p, rx + w_p)
            ring.append(Vector((x_p, y_p, z)))
        pelv_rings.append(ring)

    # Central curved crotch-saddle bridge (`K = 11` interior points -> exact 24-vert leg loops!)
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
            z_hip_hi_l = z_tee_hem + 0.014 * s
            z_hip_lo_l = z_crotch - 0.125 * s
            def w_bl(co: Vector) -> dict[str, float]:
                # Match BottomsWhole Hips -> Thigh ramp in upper overlap zone so Layer 0 bare skin
                # NEVER pierces Layer 1 running shorts front or back during peak walk strides!
                if co.z > z_hip_lo_l:
                    crotch_prox = _sstep(z_crotch - 0.045 * s, z_crotch + 0.005 * s, co.z)
                    lat_core = _sstep(0.008 * s, 0.042 * s, abs(co.x))
                    lat_eff = 1.0 - crotch_prox * (1.0 - lat_core)
                    t_th = _sstep(z_hip_hi_l, z_hip_lo_l, co.z) * lat_eff
                    return {"Hips": 1.0 - t_th, f"{side_name}Thigh": t_th}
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

        # Classic sporty mid-thigh running shorts length (matching sport-shorts.png!)
        z_short_hem = p_th.lerp(p_kn, 0.56).z

        # 1. Anatomical S-Curve Bare Male Legs (wrist-matched skin swatch, stopping cleanly inside shorts!)
        bare_zs = [
            p_ft.z + 0.055 * s,
            p_ft.z + 0.130 * s,
            p_ft.z + 0.215 * s,
            p_ft.z + 0.305 * s,
            p_kn.z - 0.048 * s,
            p_kn.z,
            p_kn.z + 0.055 * s,
            z_short_hem - 0.010 * s,
            z_short_hem + 0.038 * s,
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

        # 2. Athletic Running Shorts Legs (welded 1-to-1 to 24-vert crotch loop!)
        # Trim front ease (`ef = 0.0058..0.0082*s`), sporty rear slack (`eb = 0.014..0.025*s`),
        # dense ~1.8 cm upper-hip rings for buttery smooth C1 walking drape, and turned-in inner hem!
        short_levels = [
            (z_short_hem + 0.016 * s, 0.000 * s, 0.006 * s, 0.006 * s, 0.006 * s, 0.000, 0.0, 0.0),   # 0 turned-in hem cleanly tucked
            (z_short_hem,             0.007 * s, 0.019 * s, 0.0115 * s, 0.026 * s, 0.062, 0.55, 0.32), # 1 hem rim
            (z_short_hem + 0.024 * s, 0.006 * s, 0.018 * s, 0.0110 * s, 0.025 * s, 0.160, 0.45, 0.18), # 2 orange binding top
            (p_th.lerp(p_kn, 0.46).z, 0.005 * s, 0.016 * s, 0.0102 * s, 0.022 * s, 0.380, 0.32, 0.08), # 3 mid thigh
            (p_th.lerp(p_kn, 0.36).z, 0.003 * s, 0.014 * s, 0.0094 * s, 0.019 * s, 0.580, 0.20, 0.0),  # 4 upper thigh
            (z_crotch - 0.056 * s,    0.002 * s, 0.012 * s, 0.0086 * s, 0.017 * s, 0.740, 0.10, 0.0),  # 5 dense hip bend
            (z_crotch - 0.036 * s,    0.002 * s, 0.011 * s, 0.0080 * s, 0.016 * s, 0.850, 0.05, 0.0),  # 6 dense hip bend
            (z_crotch - 0.018 * s,    0.001 * s, 0.010 * s, 0.0074 * s, 0.015 * s, 0.940, 0.02, 0.0),  # 7 dense hip bend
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
                # Subtle athletic curved side-hem runner notch lift right at outer side (`a ~ 0`)!
                side_lift = 0.0045 * s * (max(0.0, math.cos(a)) ** 4.0) * (1.0 - _sstep(0.06, 0.32, v_uv)) * (1.0 if v_uv > 0.02 else 0.0)
                dz = 0.0020 * s * z_wave * math.sin(4.0 * a + 0.5) + side_lift
                dx = sgn * (math.cos(a) * (rx_d + w_r) + x_sh)
                dy = yc - math.sin(a) * (ry_h + w_r)
                ring.append(Vector((bc.x + dx, bc.y + dy, z_l + dz)))
            leg_rings.append(ring)
            leg_vs.append(v_uv)

        leg_rings_by_side[side] = leg_rings
        leg_vs_by_side[side] = leg_vs

    def w_bottoms_whole(co: Vector, region: str) -> dict[str, float]:
        # Single C1-continuous Hips -> Thigh ramp with shared `lat_eff` across `z_crotch`!
        z_hip_hi = z_tee_hem + 0.014 * s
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

    # Suppress inverted-hull outlines on turned-in inner shorts hem (`v < 0.055`)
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
    # 8. Orange-Striped Athletic Crew Socks (-1.4 cm Tuck) & Running Sneakers (`100% Foot`)!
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

        # Athletic ribbed crew socks tucked -1.4 cm inside running shoe collar (`100% Foot`)!
        sock_rings = []
        for iv in range(8):
            f = iv / 7.0
            z_s = (p_ft.z - 0.014 * s) + (0.184 * s) * f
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

        # Sleek Athletic Running Sneakers (sculpted aerodynamic toe spring & cushioned heel, 100% Foot)
        k_sh = 1.06
        shoe_levels = [
            (0.000 * s, 0.041 * s * k_sh, 0.132 * s * k_sh, 0.047 * s * k_sh, 0.00),
            (0.010 * s, 0.053 * s * k_sh, 0.152 * s * k_sh, 0.055 * s * k_sh, 0.10),
            (0.027 * s, 0.055 * s * k_sh, 0.156 * s * k_sh, 0.057 * s * k_sh, 0.28),
            (0.043 * s, 0.051 * s * k_sh, 0.138 * s * k_sh, 0.054 * s * k_sh, 0.46),
            (0.060 * s, 0.047 * s * k_sh, 0.104 * s * k_sh, 0.051 * s * k_sh, 0.68),
            (0.078 * s, 0.044 * s * k_sh, 0.070 * s * k_sh, 0.048 * s * k_sh, 0.86),
            (0.092 * s, 0.040 * s * k_sh, 0.053 * s * k_sh, 0.043 * s * k_sh, 1.00),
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
                if v_uv < 0.30 and cf > 0.60:
                    z_cur += 0.007 * s * ((cf - 0.60) / 0.40) ** 1.5
                if v_uv > 0.80 and cf > 0.48:
                    z_cur += 0.012 * s * ((cf - 0.48) / 0.52)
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
    # 9. Built-In Phase 2 Quantitative Audits (Symmetry, Clearance, Neck Cap, 0 Collar Intrusion!)
    # -------------------------------------------------------------------------
    asym_accessories = {f"{out_stem}_BaseSkin", f"{out_stem}_ChestBadge"}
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
        if obj.type != "MESH" or obj.name in asym_accessories:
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
    for v in tee_obj.data.vertices:
        if v.co.z >= collar_z_check and math.hypot(v.co.x, v.co.y) < collar_rx_inner:
            collar_intruding += 1
    if collar_intruding > 0:
        raise RuntimeError(f"{out_stem}: {collar_intruding} TeeWhole vertices intrude inside collar inner wall!")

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
    res = build_sport_shorts()
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "outfit": "sport-shorts", "built": res}))


if __name__ == "__main__":
    main()
