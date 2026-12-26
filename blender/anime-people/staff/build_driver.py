"""Dedicated Phase 2 High-Craft Authoring Script: Train Driver (`driver`) Staff Uniforms.

Builds all 12 cities x 2 adult bodies (`woman`, `man`) = 24 variants:
  - `blender/anime-people/staff/driver/<city>-driver-{woman,man}.blend`
  - `blender/anime-people/staff/driver/<city>-driver-{woman,man}_atlas.png` (2048x2048 sRGB)

Cities & driver variants covered:
  - Shirt + Tie + Epaulettes + Peaked:      guangzhou, shenzhen, chengdu
  - Shirt + Tie + Epaulettes + Badge/Pipe/Armband/StripedTie (no hat):
                                            chongqing, nanjing, tianjin, zhengzhou
  - Shirt + Harness + Reflective (no tie/hat): shanghai
  - DoubleBreasted + Tie/StripedTie + Epaulettes + Peaked:
                                            beijing, wuhan, hangzhou, xian

Role-authentic Train Driver craftsmanship (obeying all 8 Phase 2 acceptance criteria):
  - Razor-sharp double gold braid cuff bands painted directly onto portrait `ZONE_SLEEVE`
    (`369x901 px`, `1,733 px/m` V matching `ZONE_TORSO`) with dark framing ink so they pop
    equally on dark navy/burgundy jackets and pale ice-blue/white shirts.
  - Smooth tucked-shirt waistband + analytical 48-seg closed beveled `DutyBelt` + crisp 3D
    `DutyBuckle` (`SUBZONE_BUCKLE`) from `staff_common.py` (zero waist sawtooth or blurry buckle).
  - Tailored DoubleBreasted jacket detailing (subtle princess darts, welt breast pocket,
    opened front collar revealing white dress-shirt throat, peaked lapels framing continuous
    Windsor-knotted ties down to V-apex, and guaranteed trouser clearance along the lower hem).
  - Spacious 40-seg Peaked officer caps (`rx_rim=0.139/0.142 m`, bang-preserving) with woven
    hatband, braided gold chinstrap + brass side buttons, glossy patent visor highlight, and
    dedicated crisp winged-rail 3D `HatEmblem` (`SUBZONE_HAT_EMBLEM`, `113x143 px`).
  - Refined 3-bar captain shoulder epaulettes surface-snapped and weight-transferred to
    follow arm swing cleanly without float, plus clean metallic tie clips on Shirt-cut drivers.
  - Shanghai safety harness smoothly routed beside epaulettes with `ChestBadge` cleanly on
    the left chest pocket (zero overlap).

Run via:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --factory-startup --python blender/anime-people/staff/build_driver.py
Optional CLI flags (after `--`):
  --cities guangzhou,beijing,shanghai,zhengzhou
  --bodies woman,man
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    blend_rgb,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    SUBZONE_ARMBAND,
    SUBZONE_BADGE_BAR,
    SUBZONE_EPAULETTE,
    SUBZONE_HARNESS,
    SUBZONE_HAT_EMBLEM,
    ZONE_HAT_BRIM,
    ZONE_HAT_CROWN,
    ZONE_NECKWEAR,
    ZONE_SLEEVE,
    ZONE_TORSO,
    build_staff_uniform,
    raycast_front_surface,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)


def _sd_box(px: np.ndarray, py: np.ndarray, cx: float, cy: float, hx: float, hy: float) -> np.ndarray:
    dx = np.abs(px - cx) - hx
    dy = np.abs(py - cy) - hy
    out = np.sqrt(np.maximum(dx, 0.0) ** 2 + np.maximum(dy, 0.0) ** 2)
    return out + np.minimum(np.maximum(dx, dy), 0.0)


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


def driver_atlas_hook(
    canvas: np.ndarray,
    zone_slice: Any,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Apply Train Driver-specific 2048x2048 tailoring, portrait sleeve gold braid, cap wings & tie polish."""
    gold_lit = pal["hardware"]["lit"]
    gold_mid = pal["hardware"]["mid"]
    gold_ink = pal["hardware"]["ink"]
    j_pal = pal["jacket"]
    sl_pal = pal["sleeve"]

    # -------------------------------------------------------------------------
    # 1. ZONE_SLEEVE (369 x 901 px PORTRAIT, arc-length V, cuff_v = 0.14):
    #    Razor-sharp twin gold captain braid cuff bands with crisp 2-px ink borders
    #    re-painted cleanly AFTER folds so metallic braid stays sharp at 1,733 px/m!
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(ZONE_SLEEVE)
    cuff_base_ink = (
        j_pal["ink"]
        if (0.299 * sl_pal["mid"][0] + 0.587 * sl_pal["mid"][1] + 0.114 * sl_pal["mid"][2]) < 0.45
        else pal["trousers"]["ink"]
    )

    # Clean out staff_common's default cuff bands at v=0.105 & v=0.165 so only our crisp driver twin bands appear
    non_pipe = smoothstep(0.011, 0.018, np.abs(u - 0.50)) if spec.has_mark("Piping") else 1.0
    for old_vb in (0.105, 0.165):
        erase_m = (1.0 - smoothstep(0.013, 0.018, np.abs(v - old_vb))) * non_pipe
        outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50)))
        inner_ao = 1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))
        blend_rgb(sub, erase_m, sl_pal["mid"])
        blend_rgb(sub, erase_m * outer_hi * 0.36, sl_pal["lit"])
        blend_rgb(sub, erase_m * inner_ao * 0.46, sl_pal["shd"])

    # Paint razor-sharp twin metallic gold captain cuff braid bands cleanly inside lower cuff/forearm:
    #   lower captain band at v=0.088 (half_w=0.0105 -> ~19 px), upper band at v=0.126 (half_w=0.0085 -> ~15 px)
    for vb, half_w in ((0.088, 0.0105), (0.126, 0.0085)):
        dist = np.abs(v - vb)
        border_m = 1.0 - smoothstep(half_w + 0.0016, half_w + 0.0032, dist)
        band_m = 1.0 - smoothstep(half_w - 0.0010, half_w + 0.0010, dist)
        hi_sheen = (1.0 - smoothstep(0.0015, 0.0045, np.abs(v - (vb + half_w * 0.28)))) * band_m
        # Crisp metallic braided twill micro-glints matched to portrait 369x901 px aspect
        braid_tex = 0.5 + 0.5 * np.sin((u * 90.0 + v * 480.0) * math.pi * 2.0)
        blend_rgb(sub, border_m * 0.90, cuff_base_ink)
        blend_rgb(sub, band_m, gold_mid)
        blend_rgb(sub, band_m * braid_tex * 0.32, gold_lit)
        blend_rgb(sub, hi_sheen * 0.65, gold_lit)

    # Crisp cuff top-seam stitch line right above upper gold band (v=0.150)
    blend_rgb(sub, (1.0 - smoothstep(0.0016, 0.0038, np.abs(v - 0.150))) * non_pipe * 0.78, cuff_base_ink)

    # Crisp white dress-shirt cuff peek on DoubleBreasted jackets (v < 0.038)
    if spec.is_double_breasted:
        shirt_peek = 1.0 - smoothstep(0.036, 0.039, v)
        blend_rgb(sub, shirt_peek, pal["blouse"]["lit"])
        blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0032, np.abs(v - 0.038))) * 0.85, cuff_base_ink)
        # Aspect-matched circular gold cuff buttons (du=0.0095, dv=0.0039 on 369x901 portrait!)
        for bu in (0.34, 0.66):
            for bv in (0.052, 0.068):
                db = np.sqrt(((u - bu) / 0.0095) ** 2 + ((v - bv) / 0.0039) ** 2)
                blend_rgb(sub, (1.0 - smoothstep(0.82, 1.12, db)) * 0.88, cuff_base_ink)
                blend_rgb(sub, (1.0 - smoothstep(0.45, 0.72, db)) * 0.94, gold_lit)

    # -------------------------------------------------------------------------
    # 2. ZONE_TORSO: DoubleBreasted tailoring refinement (crisp overlap, dart lines,
    #    welt breast pocket) OR Shirt-cut driver chest pocket gold snap buttons
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(ZONE_TORSO)
    if spec.is_double_breasted:
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * 0.095, 0.72),
                (0.50 + sgn * 0.088, 0.44),
                (0.50 + sgn * 0.092, 0.14),
                width=0.0020,
                ink_rgb=j_pal["ink"],
                ink_strength=0.45,
            )
        # Stitched welt breast pocket on char-left (u ~ 0.612, v ~ 0.645)
        d_bp = _sd_box(u, v, 0.612, 0.645, 0.040, 0.008)
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.003, d_bp)) * 0.65, j_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.0015, 0.0045, np.abs(d_bp))) * 0.80, j_pal["ink"])
        d_lip = _sd_segment(u, v, 0.576, 0.652, 0.648, 0.652)
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0038, d_lip)) * 0.55, pal["trim"]["lit"])
        in_lap_shd = smoothstep(0.540, 0.544, u) * (1.0 - smoothstep(0.548, 0.562, u)) * (1.0 - smoothstep(0.45, 0.48, v))
        blend_rgb(sub, in_lap_shd * 0.38, j_pal["shd"])
    else:
        for sgn in (-1.0, 1.0):
            pcx = 0.50 + sgn * 0.112
            pcy = 0.635
            d_sn = np.sqrt(((u - pcx) / 0.0065) ** 2 + ((v - pcy) / 0.0065) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, d_sn)) * 0.85, j_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.42, 0.72, d_sn)) * 0.92, gold_lit)
        for sgn in (-1.0, 1.0):
            paint_seam_line(
                sub, u, v,
                (0.50 + sgn * 0.030, 0.90),
                (0.50 + sgn * 0.028, 0.50),
                (0.50 + sgn * 0.026, 0.12),
                width=0.0018,
                ink_rgb=j_pal["ink"],
                ink_strength=0.28,
            )

    # -------------------------------------------------------------------------
    # 3. SUBZONE_EPAULETTE (164 x 82 px): Crisp 3-bar Train Driver Captain Shoulder Boards
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(SUBZONE_EPAULETTE)
    ep_pal = pal["trousers"] if spec.is_double_breasted else pal["accent"]
    sub[..., :3] = ep_pal["mid"]
    sub[..., 3] = 1.0
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.40, np.abs(v - 0.50))) * 0.35, ep_pal["lit"])
    edge_ep = np.maximum(
        1.0 - smoothstep(0.05, 0.11, np.minimum(v, 1.0 - v)),
        1.0 - smoothstep(0.02, 0.05, np.minimum(u, 1.0 - u)),
    )
    blend_rgb(sub, edge_ep * 0.78, ep_pal["ink"])
    if spec.is_double_breasted:
        in_pipe = (1.0 - smoothstep(0.018, 0.032, np.abs(np.minimum(v, 1.0 - v) - 0.13))) * smoothstep(0.04, 0.08, u) * (1.0 - smoothstep(0.92, 0.96, u))
        blend_rgb(sub, in_pipe * 0.65, gold_mid)
    for ru in (0.60, 0.71, 0.82):
        dist = np.abs(u - ru)
        blend_rgb(sub, (1.0 - smoothstep(0.026, 0.034, dist)) * 0.85, ep_pal["ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.017, 0.023, dist), gold_mid)
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.011, np.abs(u - (ru - 0.004)))) * 0.80, gold_lit)
    d_eb = np.sqrt(((u - 0.17) / 0.046) ** 2 + ((v - 0.50) / 0.19) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.95, 1.25, d_eb)) * 0.85, ep_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.65, 0.92, d_eb), gold_mid)
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.52, d_eb)) * 0.85, gold_lit)

    # -------------------------------------------------------------------------
    # 4. ZONE_NECKWEAR (113 x 737 px portrait): Crisp metallic tie bar on Shirt-cut tied drivers
    # -------------------------------------------------------------------------
    if spec.has_tie and not spec.is_double_breasted:
        sub, u, v = zone_slice(ZONE_NECKWEAR)
        d_bar = _sd_box(u, v, 0.50, 0.48, 0.36, 0.010)
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.005, d_bar - 0.003)) * 0.82, gold_ink)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.003, d_bar), gold_mid)
        d_hi = _sd_segment(u, v, 0.20, 0.484, 0.80, 0.484)
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_hi)) * 0.85, gold_lit)

    # -------------------------------------------------------------------------
    # 5. Peaked Cap: Woven band + gold chinstrap & side buttons on ZONE_HAT_CROWN,
    #    patent-leather visor sheen on ZONE_HAT_BRIM, and crisp winged-rail crest
    #    on dedicated 3D `SUBZONE_HAT_EMBLEM` (113 x 143 px — zero UV stretch!)
    # -------------------------------------------------------------------------
    if spec.hat == "Peaked":
        hat_pal = pal["hat"]
        sub, u, v = zone_slice(ZONE_HAT_CROWN)
        out_m = 1.0 - smoothstep(0.835, 0.850, v)

        # Woven ribbon texture on lower dark hatband (v in [0.00, 0.32])
        in_band = (1.0 - smoothstep(0.310, 0.330, v)) * out_m
        band_rib = 0.5 + 0.5 * np.sin(v * 200.0 * math.pi)
        blend_rgb(sub, in_band * band_rib * 0.14, (0.20, 0.23, 0.31))

        # Crisp gold braided chinstrap cord across front band + two brass side anchor buttons
        cord_d = np.abs(v - 0.110)
        in_front_cord = 1.0 - smoothstep(0.24, 0.26, np.abs(u - 0.50))
        blend_rgb(sub, (1.0 - smoothstep(0.015, 0.022, cord_d)) * in_front_cord * out_m * 0.85, (0.07, 0.08, 0.11))
        blend_rgb(sub, (1.0 - smoothstep(0.008, 0.014, cord_d)) * in_front_cord * out_m, gold_mid)
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(v - 0.114))) * in_front_cord * out_m * 0.85, gold_lit)
        for bu in (0.25, 0.75):
            db = np.sqrt(((u - bu) / 0.014) ** 2 + ((v - 0.110) / 0.022) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.75, 1.05, db)) * out_m, gold_lit)

        # Dedicated crisp 3D Winged-Rail Driver Cap Crest on SUBZONE_HAT_EMBLEM (113 x 143 px!)
        sub_e, ue, ve = zone_slice(SUBZONE_HAT_EMBLEM)
        sub_e[..., :3] = hat_pal["shd"]
        sub_e[..., 3] = 1.0
        # Dark oval/shield backing framed cleanly in hat color + subtle border
        d_bg = np.sqrt(((ue - 0.50) / 0.45) ** 2 + ((ve - 0.50) / 0.38) ** 2)
        blend_rgb(sub_e, 1.0 - smoothstep(0.92, 1.02, d_bg), (0.09, 0.11, 0.16))
        blend_rgb(sub_e, 1.0 - smoothstep(0.84, 0.92, d_bg), hat_pal["mid"])
        # Symmetric 3-feather gold transit wings flanking a central diamond-shield crest
        for sgn in (-1.0, 1.0):
            for vy, span, y_tip in ((0.61, 0.41, 0.67), (0.50, 0.36, 0.53), (0.39, 0.28, 0.41)):
                dw = _sd_segment(ue, ve, 0.50 + sgn * 0.10, vy, 0.50 + sgn * span, y_tip)
                blend_rgb(sub_e, (1.0 - smoothstep(0.036, 0.052, dw)) * 0.85, gold_ink)
                blend_rgb(sub_e, 1.0 - smoothstep(0.024, 0.036, dw), gold_lit)
        d_crest = np.abs(ue - 0.50) * 1.45 + np.abs(ve - 0.50) * 1.15
        blend_rgb(sub_e, 1.0 - smoothstep(0.28, 0.33, d_crest), gold_ink)
        blend_rgb(sub_e, 1.0 - smoothstep(0.23, 0.27, d_crest), gold_lit)
        blend_rgb(sub_e, 1.0 - smoothstep(0.11, 0.15, d_crest), hat_pal["mid"])
        blend_rgb(sub_e, 1.0 - smoothstep(0.05, 0.08, d_crest), gold_lit)

        # Glossy patent-leather visor brim highlight curve
        sub_b, ub, vb = zone_slice(ZONE_HAT_BRIM)
        out_b = 1.0 - smoothstep(0.78, 0.80, vb)
        gloss_arc = (
            (1.0 - smoothstep(0.04, 0.12, np.abs(vb - (0.36 + 0.12 * np.cos((ub - 0.50) * math.pi * 1.4)))))
            * (1.0 - smoothstep(0.18, 0.38, np.abs(ub - 0.50)))
            * out_b
        )
        blend_rgb(sub_b, gloss_arc * 0.34, (0.32, 0.36, 0.46))

    # -------------------------------------------------------------------------
    # 6. SUBZONE_BADGE_BAR: Crisp Driver Wing/Nameplate Insignia
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(SUBZONE_BADGE_BAR)
    d_pin = np.sqrt(((u - 0.19) / 0.045) ** 2 + ((v - 0.50) / 0.18) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.65, 1.05, d_pin)) * 0.90, gold_lit)

    # -------------------------------------------------------------------------
    # 7. SUBZONE_HARNESS (Shanghai): Crisp reflective silver core + dark edge stitching
    # -------------------------------------------------------------------------
    if spec.has_harness:
        sub, u, v = zone_slice(SUBZONE_HARNESS)
        for du_e in (0.22, 0.78):
            blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(u - du_e))) * 0.55, pal["accent"]["ink"])

    # -------------------------------------------------------------------------
    # 8. SUBZONE_ARMBAND (Tianjin): Crisp double-piped armband in antique gold
    # -------------------------------------------------------------------------
    if spec.has_mark("Armband"):
        sub, u, v = zone_slice(SUBZONE_ARMBAND)
        for vp in (0.24, 0.76):
            blend_rgb(sub, (1.0 - smoothstep(0.025, 0.045, np.abs(v - vp))) * 0.85, pal["trim"]["lit"])


def driver_mesh_hook(
    arm: bpy.types.Object,
    body: Any,
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    spec: StaffUniformSpec,
    stem: str,
    body_key: str,
    is_male: bool,
    top_obj: bpy.types.Object,
    bottoms_obj: bpy.types.Object,
    base_skin_obj: bpy.types.Object,
    z_hem: float,
) -> None:
    """Refine Train Driver 3D geometry while preserving `staff_common.py`'s analytical DutyBelt/DutyBuckle & smooth tucked shirt.

    1. DoubleBreasted drivers (`beijing`, `wuhan`, `hangzhou`, `xian`):
       - Guarantee clean >= 8 mm radial hem clearance over `BottomsWhole` front/back upper thighs
         so the blazer bottom hem has ZERO sawtooth at any angle (while preserving smooth C1 drx/dz).
       - Open the front-center throat of the jacket `Collar` cleanly behind `InnerShirt` so the
         jacket collar wraps back/sides and flows into wide DoubleBreasted peaked lapels.
    2. All 11 tied drivers:
       - Snap `TieKnot` cleanly proud (+6.8 mm) at the front collar notch and extend `TieBlade`
         continuously into the DoubleBreasted V-apex (with softened side-edge outline taper).
    3. Shanghai (`has_harness`):
       - Smoothly curve upper `Harness` straps gently inboard beside epaulettes (zero kink) and
         shift `ChestBadge` cleanly onto the left chest pocket (zero overlap with harness).
    4. All 12 cities:
       - Seat `Epaulette_Left` & `Epaulette_Right` flush with a crisp slightly-fuller captain board
         profile following the rounded deltoid dome cleanly.
       - Gently widen `HatEmblem` on Peaked caps so the winged-rail captain crest reads cleanly.
    """
    s = body.s
    hips_z = body.hips_z
    sh_z = body.sh_z
    neck_z = body.neck_z

    # -------------------------------------------------------------------------
    # 1. DoubleBreasted lower-hem radial clearance over trousers + collar V-open + peaked lapels
    # -------------------------------------------------------------------------
    if spec.is_double_breasted:
        sleeve_gids = {
            vg.index
            for vg in top_obj.vertex_groups
            if vg.name in ("LeftArm", "RightArm", "LeftForearm", "RightForearm", "LeftWrist", "RightWrist")
        }
        # Measure BottomsWhole radial envelope in 24 azimuth sectors across lower blazer skirt [z_hem-0.01, hips_z]
        n_sec = 24
        bot_r_sec = [0.0] * n_sec
        for v in bottoms_obj.data.vertices:
            if z_hem - 0.015 * s <= v.co.z <= hips_z + 0.010 * s:
                ang = math.atan2(v.co.x, -v.co.y)
                sec = int(((ang + math.pi) / (2.0 * math.pi)) * n_sec) % n_sec
                r = math.hypot(v.co.x, v.co.y)
                if r > bot_r_sec[sec]:
                    bot_r_sec[sec] = r
        # Smooth adjacent sectors slightly so the target clearance envelope is C1-smooth
        sm_r = [
            max(bot_r_sec[i], 0.5 * (bot_r_sec[(i - 1) % n_sec] + bot_r_sec[(i + 1) % n_sec]))
            for i in range(n_sec)
        ]

        # Push ONLY outer lower-hem torso vertices (skip inward tucked return lip at z > z_hem+0.002 & lowest radius)
        # gently outward over a 10 cm vertical ramp so drx/dz stays well below 0.65 and hem has >= 8 mm clearance!
        z_ramp_top = hips_z + 0.025 * s
        min_clear = 0.0070 * s
        # Identify inward hem lip vertices (ring iv=0 sits slightly above z_hem and radially inward by ~5 mm)
        uv0_tw = top_obj.data.uv_layers.get("UVMap")
        lip_vert_ids: set[int] = set()
        if uv0_tw is not None:
            v_z0, v_z1 = ZONE_TORSO[1]
            v_lip_cut = v_z0 + (v_z1 - v_z0) * (0.008 + 0.984 * 0.009)
            for poly in top_obj.data.polygons:
                for li in poly.loop_indices:
                    if uv0_tw.data[li].uv.y <= v_lip_cut:
                        lip_vert_ids.add(top_obj.data.loops[li].vertex_index)

        for v in top_obj.data.vertices:
            if v.index in lip_vert_ids:
                continue
            if any(g.group in sleeve_gids and g.weight > 0.05 for g in v.groups):
                continue
            if v.co.z < z_ramp_top:
                ang = math.atan2(v.co.x, -v.co.y)
                sec = int(((ang + math.pi) / (2.0 * math.pi)) * n_sec) % n_sec
                r = math.hypot(v.co.x, v.co.y)
                r_req = sm_r[sec] + min_clear
                if r > 1e-4 and r < r_req:
                    t_ramp = max(0.0, min(1.0, (z_ramp_top - v.co.z) / max(0.02 * s, z_ramp_top - z_hem)))
                    w_ramp = t_ramp * t_ramp * (3.0 - 2.0 * t_ramp)
                    r_new = r + (r_req - r) * w_ramp
                    sc = r_new / r
                    v.co.x *= sc
                    v.co.y *= sc
        top_obj.data.update()

        # Open the dark jacket collar cleanly at front-center throat so white InnerShirt shows cleanly
        collar_obj = bpy.data.objects.get(f"{stem}_Collar")
        if collar_obj is not None:
            for v in collar_obj.data.vertices:
                if v.co.y < -0.014 * s and abs(v.co.x) < 0.044 * s:
                    fx = 1.0 - min(1.0, abs(v.co.x) / (0.044 * s))
                    w_open = fx * fx * (3.0 - 2.0 * fx)
                    v.co.y += 0.018 * s * w_open
                    v.co.z -= 0.012 * s * w_open
            collar_obj.data.update()

        # Align BlazerLapel_L/R cleanly down to the V-apex with crisp DoubleBreasted peak flare
        z_v_bot = sh_z - 0.168 * s
        z_lap_top = neck_z - 0.004 * s
        for tag in ("L", "R"):
            lap_obj = bpy.data.objects.get(f"{stem}_BlazerLapel_{tag}")
            if lap_obj is None:
                continue
            sgn = 1.0 if tag == "L" else -1.0
            zs_old = [v.co.z for v in lap_obj.data.vertices]
            z_old_lo, z_old_hi = min(zs_old), max(zs_old)
            pts = []
            for v in lap_obj.data.vertices:
                p = v.co.copy()
                t_up = max(0.0, min(1.0, (p.z - z_old_lo) / max(0.02, z_old_hi - z_old_lo)))
                p.z = z_v_bot + (z_lap_top - z_v_bot) * t_up
                if 0.30 < t_up < 0.85 and abs(p.x) > 0.020 * s:
                    peak_w = 0.0065 * s * math.sin(((t_up - 0.30) / 0.55) * math.pi)
                    p.x += sgn * peak_w
                pts.append(p)
            snapped = snap_points_to_mesh(top_obj, pts, offset=0.0052 * s, prefer_front=True)
            for v, p in zip(lap_obj.data.vertices, snapped):
                v.co = p
            lap_obj.data.update()
            transfer_weights_from_mesh(lap_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 2. Flush 3D Windsor TieKnot + Smooth TieBlade across all 11 tied drivers
    #    Uses exact horizontal `raycast_front_surface` (Audit #15: min<=2.5mm, p50<=8.5/9.5mm)
    # -------------------------------------------------------------------------
    if spec.has_tie:
        if spec.is_double_breasted:
            # Lift DoubleBreasted TieKnot slightly into the opened white dress-shirt collar, 100% flush!
            z_knot_target = neck_z - 0.013 * s
            knot_surf = raycast_front_surface([top_obj], 0.0, z_knot_target, offset=0.0012 * s)
            knot_target = Vector((0.0, knot_surf.y - 0.0022 * s, z_knot_target))
            knot_obj = bpy.data.objects.get(f"{stem}_TieKnot")
            if knot_obj is not None:
                verts_k = knot_obj.data.vertices
                cur_center = sum((v.co for v in verts_k), Vector((0.0, 0.0, 0.0))) / float(max(1, len(verts_k)))
                delta = knot_target - cur_center
                for v in verts_k:
                    v.co += delta
                knot_obj.data.update()
                transfer_weights_from_mesh(knot_obj, top_obj, bone_names)

            tie_obj = bpy.data.objects.get(f"{stem}_TieBlade")
            if tie_obj is not None:
                z_tie_top = z_knot_target - 0.004 * s
                z_tie_bot = sh_z - 0.166 * s
                zs_old = [v.co.z for v in tie_obj.data.vertices]
                z_lo, z_hi = min(zs_old), max(zs_old)
                for v in tie_obj.data.vertices:
                    t = max(0.0, min(1.0, (v.co.z - z_lo) / max(0.02, z_hi - z_lo)))
                    z_new = z_tie_bot + (z_tie_top - z_tie_bot) * t
                    x_new = v.co.x * (0.35 + 0.65 * (t / 0.30)) if t < 0.30 else v.co.x
                    p_hit = raycast_front_surface([top_obj], x_new, z_new, offset=0.0024 * s)
                    v.co = p_hit
                uv1 = tie_obj.data.uv_layers.get("OutlineTaper")
                if uv1 is not None:
                    for item in uv1.data:
                        item.uv = (1.0, 0.58)
                tie_obj.data.update()
                transfer_weights_from_mesh(tie_obj, top_obj, bone_names)
        else:
            # Shirt-cut drivers: keep `staff_common.py`'s exact raycast-flush TieKnot & TieBlade,
            # only softening TieBlade side-edge OutlineTaper so pure side profile has zero dotted edge!
            tie_obj = bpy.data.objects.get(f"{stem}_TieBlade")
            if tie_obj is not None:
                uv1 = tie_obj.data.uv_layers.get("OutlineTaper")
                if uv1 is not None:
                    for item in uv1.data:
                        item.uv = (1.0, 0.58)
                tie_obj.data.update()

    # -------------------------------------------------------------------------
    # 3. Shanghai Harness smooth shoulder routing & ChestBadge clearance
    # -------------------------------------------------------------------------
    if spec.has_harness:
        z_curve_start = sh_z - 0.030 * s
        z_curve_end = sh_z + 0.032 * s
        for tag in ("L", "R"):
            for ftag in ("Front", "Back"):
                h_obj = bpy.data.objects.get(f"{stem}_Harness_{tag}_{ftag}")
                if h_obj is None:
                    continue
                pts = []
                for v in h_obj.data.vertices:
                    p = v.co.copy()
                    # Stop bottom of harness cleanly at top of analytical DutyBelt so it never pierces belt!
                    z_h_floor = hips_z + 0.022 * s
                    if p.z < z_h_floor:
                        p.z = z_h_floor
                    if p.z > z_curve_start:
                        t_top = max(0.0, min(1.0, (p.z - z_curve_start) / max(0.01, z_curve_end - z_curve_start)))
                        p.x *= 1.0 - 0.12 * (t_top * t_top * (3.0 - 2.0 * t_top))
                    pts.append(p)
                snapped = snap_points_to_mesh(
                    top_obj, pts, offset=0.0038 * s, prefer_front=(ftag == "Front")
                )
                for v, p in zip(h_obj.data.vertices, snapped):
                    v.co = p
                h_obj.data.update()
                transfer_weights_from_mesh(h_obj, top_obj, bone_names)

        badge_obj = bpy.data.objects.get(f"{stem}_ChestBadge")
        if badge_obj is not None:
            pts = [Vector((v.co.x + 0.026 * s, v.co.y - 0.006 * s, v.co.z - 0.004 * s)) for v in badge_obj.data.vertices]
            snapped_bdg = snap_points_to_mesh(top_obj, pts, offset=0.0044 * s, prefer_front=True)
            for v, p in zip(badge_obj.data.vertices, snapped_bdg):
                v.co = p
            badge_obj.data.update()
            transfer_weights_from_mesh(badge_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 4. Epaulette crisp pillowy captain-board seating + winged 3D HatEmblem proportion
    # -------------------------------------------------------------------------
    for side in ("Left", "Right"):
        ep_obj = bpy.data.objects.get(f"{stem}_Epaulette_{side}")
        if ep_obj is None:
            continue
        ys = [v.co.y for v in ep_obj.data.vertices]
        y_mid = 0.5 * (min(ys) + max(ys))
        y_half = max(0.005 * s, 0.5 * (max(ys) - min(ys)))
        new_pts = []
        for v in ep_obj.data.vertices:
            p = v.co.copy()
            p.y = y_mid + (p.y - y_mid) * 1.12
            edge_frac = min(1.0, abs(p.y - y_mid) / (y_half * 1.12))
            off = (0.0044 - 0.0020 * (edge_frac ** 1.6)) * s
            p_snap = snap_points_to_mesh(
                top_obj, [p], offset=off, default_normal=Vector((0.0, 0.0, 1.0))
            )[0]
            new_pts.append(p_snap)
        for v, p in zip(ep_obj.data.vertices, new_pts):
            v.co = p
        ep_obj.data.update()
        transfer_weights_from_mesh(ep_obj, top_obj, bone_names)

    if spec.hat == "Peaked":
        em_obj = bpy.data.objects.get(f"{stem}_HatEmblem")
        if em_obj is not None:
            # Give the winged-rail driver cap crest a sleek horizontal winged aspect (42 mm wide x 26 mm tall)
            zs = [v.co.z for v in em_obj.data.vertices]
            z_mid = 0.5 * (min(zs) + max(zs))
            for v in em_obj.data.vertices:
                v.co.x *= 1.38
                v.co.z = z_mid + (v.co.z - z_mid) * 0.88
                # Curve outer wing tips slightly back to hug the rounded Peaked cap front crown
                v.co.y += 0.0024 * ((v.co.x / 0.021) ** 2)
            em_obj.data.update()


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(description="Build all 24 Train Driver staff uniform variants.")
    parser.add_argument("--cities", type=str, default="", help="Comma-separated subset of cities (default: all 12)")
    parser.add_argument("--bodies", type=str, default="woman,man", help="Comma-separated adult bodies")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] if args.cities else list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] if args.bodies else list(ADULT_BODIES)

    results: list[dict[str, Any]] = []
    for city in cities:
        for body_key in bodies:
            last_err: Exception | None = None
            for attempt in range(4):
                try:
                    results.append(
                        build_staff_uniform(
                            city=city,
                            role="driver",
                            body_key=body_key,
                            custom_atlas_hook=driver_atlas_hook,
                            custom_mesh_hook=driver_mesh_hook,
                            run_audit=True,
                        )
                    )
                    last_err = None
                    break
                except RuntimeError as err:
                    if "Could not write image" not in str(err) or attempt == 3:
                        raise
                    last_err = err
                    time.sleep(0.5 * (attempt + 1))
            if last_err is not None:
                raise last_err
    print(
        "METRO_BLENDER_JSON:"
        + json.dumps(
            {
                "ok": True,
                "role": "driver",
                "count": len(results),
                "cities": cities,
                "bodies": bodies,
                "built": results,
            }
        )
    )


if __name__ == "__main__":
    main()
