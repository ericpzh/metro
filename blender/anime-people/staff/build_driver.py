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
  - Crisp double gold braid cuff bands on all long sleeves with dark framing ink so they
    read razor-sharp on both dark navy/burgundy jackets and pale ice-blue/white shirts.
  - Refined 3-bar captain shoulder epaulettes surface-snapped and weight-transferred to
    follow arm swing cleanly without shoulder lift or float.
  - Tailored DoubleBreasted jacket detailing (subtle double-column buttonhole stitching,
    clean V-opening tie tuck so the tie blade sits strictly inside the V-opening without
    poking past the buttoned overlap or clipping the lapels).
  - Understated winged-rail driver cap insignia, brass side chinstrap buttons, and glossy
    patent visor highlight on all 7 Peaked driver caps.
  - Clean metallic tie clip on Shirt-cut tied drivers and tailored trouser front creases.
  - Shanghai safety harness neatly cleared around shoulder epaulettes with crisp reflective
    band edges.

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
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender-anime" / "py"))

import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    paint_cel_fold,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
    SUBZONE_ARMBAND,
    SUBZONE_BADGE_BAR,
    SUBZONE_EPAULETTE,
    SUBZONE_HARNESS,
    ZONE_HAT_BRIM,
    ZONE_HAT_CROWN,
    ZONE_NECKWEAR,
    ZONE_SHOE,
    ZONE_SLEEVE,
    ZONE_TORSO,
    build_role_uniforms,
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
    """Apply Train Driver-specific 2048x2048 tailoring, gold braid, cap wings & tie polish."""
    gold_lit = pal["hardware"]["lit"]
    gold_mid = pal["hardware"]["mid"]
    gold_shd = pal["hardware"]["shd"]
    gold_ink = pal["hardware"]["ink"]
    j_pal = pal["jacket"]
    sl_pal = pal["sleeve"]

    # -------------------------------------------------------------------------
    # 1. ZONE_SLEEVE: Razor-sharp double gold driver cuff bands with crisp ink borders
    #    Re-painted cleanly AFTER cloth folds so the metallic braid never muddies!
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(ZONE_SLEEVE)
    # Place twin driver rank cuff braids cleanly around the tailored cuff (v=0.105 and v=0.155)
    # with crisp dark-gold/ink framing lines so they pop equally on pale white/sky shirts & dark jackets.
    cuff_base_ink = (
        j_pal["ink"]
        if (0.299 * sl_pal["mid"][0] + 0.587 * sl_pal["mid"][1] + 0.114 * sl_pal["mid"][2]) < 0.45
        else pal["trousers"]["ink"]
    )
    # Clean sleeve cloth slightly over the old 0.185 band zone so only our crisp twin bands appear
    old_band_patch = 1.0 - smoothstep(0.016, 0.024, np.abs(v - 0.185))
    if not spec.has_mark("Piping"):
        blend_rgb(sub, old_band_patch * 0.92, sl_pal["mid"])
    else:
        non_pipe = smoothstep(0.014, 0.022, np.abs(u - 0.50))
        blend_rgb(sub, old_band_patch * non_pipe * 0.92, sl_pal["mid"])

    # Paint crisp twin metallic gold cuff braid bands (lower band slightly wider, captain-style!)
    for vb, half_w in ((0.095, 0.0115), (0.145, 0.0095)):
        dist = np.abs(v - vb)
        border_m = 1.0 - smoothstep(half_w + 0.0020, half_w + 0.0042, dist)
        band_m = 1.0 - smoothstep(half_w - 0.0012, half_w + 0.0012, dist)
        hi_sheen = (1.0 - smoothstep(0.002, 0.007, np.abs(v - (vb + half_w * 0.28)))) * band_m
        # Subtle braided twill glints along gold cuff band
        braid_tex = 0.5 + 0.5 * np.sin((u * 120.0 + v * 320.0) * math.pi * 2.0)
        blend_rgb(sub, border_m * 0.88, cuff_base_ink)
        blend_rgb(sub, band_m, gold_mid)
        blend_rgb(sub, band_m * braid_tex * 0.35, gold_lit)
        blend_rgb(sub, hi_sheen * 0.65, gold_lit)

    # Crisp cuff wrist edge button detail on outer-back sleeve (u ~ 0.36 / 0.64)
    if spec.is_double_breasted:
        for bu in (0.34, 0.66):
            for bv in (0.055, 0.075):
                db = np.sqrt(((u - bu) / 0.0065) ** 2 + ((v - bv) / 0.0065) ** 2)
                blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, db)) * 0.85, cuff_base_ink)
                blend_rgb(sub, (1.0 - smoothstep(0.45, 0.75, db)) * 0.92, gold_lit)

    # -------------------------------------------------------------------------
    # 2. ZONE_TORSO: DoubleBreasted tailoring refinement (crisp overlap, dart lines,
    #    welt breast pocket) OR Shirt-cut driver chest pocket gold snap buttons
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(ZONE_TORSO)
    if spec.is_double_breasted:
        # Subtle tailored princess/waist dart seams + double-breasted front panel shadow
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
        # Subtle horizontal stitched welt breast pocket on char-left (u ~ 0.61, v ~ 0.64)
        d_bp = _sd_box(u, v, 0.612, 0.645, 0.040, 0.008)
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.003, d_bp)) * 0.65, j_pal["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.0015, 0.0045, np.abs(d_bp))) * 0.80, j_pal["ink"])
        # Clean gold edge highlight along upper welt lip
        d_lip = _sd_segment(u, v, 0.576, 0.652, 0.648, 0.652)
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0038, d_lip)) * 0.55, pal["trim"]["lit"])
        # Subtle double-breasted front lap edge shadow below V-apex (u = 0.542)
        in_lap_shd = smoothstep(0.540, 0.544, u) * (1.0 - smoothstep(0.548, 0.562, u)) * (1.0 - smoothstep(0.45, 0.48, v))
        blend_rgb(sub, in_lap_shd * 0.38, j_pal["shd"])
    else:
        # Dress uniform shirt: crisp gold snap stud on each chest pocket flap
        for sgn in (-1.0, 1.0):
            pcx = 0.50 + sgn * 0.112
            pcy = 0.635
            d_sn = np.sqrt(((u - pcx) / 0.0065) ** 2 + ((v - pcy) / 0.0065) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.85, 1.15, d_sn)) * 0.85, j_pal["ink"])
            blend_rgb(sub, (1.0 - smoothstep(0.42, 0.72, d_sn)) * 0.92, gold_lit)
        # Crisp subtle vertical shirt pleats beside front placket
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
    # 3. SUBZONE_EPAULETTE: Crisp 3-bar Train Driver Captain Shoulder Boards
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(SUBZONE_EPAULETTE)
    ep_pal = pal["trousers"] if spec.is_double_breasted else pal["accent"]
    sub[..., :3] = ep_pal["mid"]
    sub[..., 3] = 1.0
    # Soft central crown highlight & dark tailored stitched border around shoulder board
    blend_rgb(sub, (1.0 - smoothstep(0.10, 0.40, np.abs(v - 0.50))) * 0.35, ep_pal["lit"])
    edge_ep = np.maximum(
        1.0 - smoothstep(0.05, 0.11, np.minimum(v, 1.0 - v)),
        1.0 - smoothstep(0.02, 0.05, np.minimum(u, 1.0 - u)),
    )
    blend_rgb(sub, edge_ep * 0.78, ep_pal["ink"])
    # Subtle fine gold piping inside edge on DoubleBreasted captain boards
    if spec.is_double_breasted:
        in_pipe = (1.0 - smoothstep(0.018, 0.032, np.abs(np.minimum(v, 1.0 - v) - 0.13))) * smoothstep(0.04, 0.08, u) * (1.0 - smoothstep(0.92, 0.96, u))
        blend_rgb(sub, in_pipe * 0.65, gold_mid)
    # 3 razor-sharp metallic gold rank bars with dark separator edges
    for ru in (0.60, 0.71, 0.82):
        dist = np.abs(u - ru)
        blend_rgb(sub, (1.0 - smoothstep(0.026, 0.034, dist)) * 0.85, ep_pal["ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.017, 0.023, dist), gold_mid)
        blend_rgb(sub, (1.0 - smoothstep(0.006, 0.011, np.abs(u - (ru - 0.004)))) * 0.80, gold_lit)
    # Polished brass button near collar end (u = 0.17)
    d_eb = np.sqrt(((u - 0.17) / 0.046) ** 2 + ((v - 0.50) / 0.19) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.95, 1.25, d_eb)) * 0.85, ep_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.65, 0.92, d_eb), gold_mid)
    blend_rgb(sub, (1.0 - smoothstep(0.18, 0.52, d_eb)) * 0.85, gold_lit)

    # -------------------------------------------------------------------------
    # 4. ZONE_NECKWEAR: Subtle metallic driver tie bar clip on Shirt-cut tied drivers
    # -------------------------------------------------------------------------
    if spec.has_tie and not spec.is_double_breasted:
        sub, u, v = zone_slice(ZONE_NECKWEAR)
        # Metallic gold horizontal tie clasp sitting cleanly across mid-tie (v ~ 0.48)
        d_bar = _sd_box(u, v, 0.50, 0.48, 0.36, 0.011)
        blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.006, d_bar - 0.003)) * 0.82, gold_ink)
        blend_rgb(sub, 1.0 - smoothstep(-0.002, 0.003, d_bar), gold_mid)
        d_hi = _sd_segment(u, v, 0.20, 0.484, 0.80, 0.484)
        blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, d_hi)) * 0.85, gold_lit)

    # -------------------------------------------------------------------------
    # 5. ZONE_HAT_CROWN & ZONE_HAT_BRIM: Refined Train Driver Peaked Cap
    #    (Understated winged-rail cap emblem, woven band, brass side buttons, patent brim)
    # -------------------------------------------------------------------------
    if spec.hat == "Peaked":
        hat_pal = pal["hat"]
        sub, u, v = zone_slice(ZONE_HAT_CROWN)
        out_m = 1.0 - smoothstep(0.825, 0.840, v)

        # Woven ribbon texture on lower dark hatband (v in [0.00, 0.34])
        in_band = (1.0 - smoothstep(0.325, 0.345, v)) * out_m
        band_rib = 0.5 + 0.5 * np.sin(v * 210.0 * math.pi)
        blend_rgb(sub, in_band * band_rib * 0.14, (0.20, 0.23, 0.31))

        # Crisp gold braided chinstrap cord across front band + two brass anchor buttons at sides
        cord_d = np.abs(v - 0.105)
        in_front_cord = 1.0 - smoothstep(0.24, 0.26, np.abs(u - 0.50))
        blend_rgb(sub, (1.0 - smoothstep(0.016, 0.024, cord_d)) * in_front_cord * out_m * 0.85, (0.07, 0.08, 0.11))
        blend_rgb(sub, (1.0 - smoothstep(0.009, 0.015, cord_d)) * in_front_cord * out_m, gold_mid)
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.007, np.abs(v - 0.109))) * in_front_cord * out_m * 0.85, gold_lit)
        for bu in (0.25, 0.75):
            db = np.sqrt(((u - bu) / 0.016) ** 2 + ((v - 0.105) / 0.022) ** 2)
            blend_rgb(sub, (1.0 - smoothstep(0.75, 1.05, db)) * out_m, gold_lit)

        # Understated geometric winged-rail gold cap insignia (centered at u=0.50, v=0.45)
        # Clean out the basic diamond zone lightly with hat crown color before painting refined emblem
        em_bg = (1.0 - smoothstep(0.08, 0.11, np.abs(u - 0.50))) * (1.0 - smoothstep(0.07, 0.095, np.abs(v - 0.45))) * out_m
        blend_rgb(sub, em_bg, hat_pal["mid"])
        # Symmetric gold wing feathers flanking a small shield crest (zero text, classic metro cap look)
        for sgn in (-1.0, 1.0):
            for vy, span in ((0.468, 0.058), (0.448, 0.048), (0.428, 0.036)):
                dw = _sd_segment(u, v, 0.50 + sgn * 0.014, vy, 0.50 + sgn * span, vy + 0.006)
                blend_rgb(sub, (1.0 - smoothstep(0.004, 0.007, dw)) * out_m, gold_lit)
        d_crest = np.abs(u - 0.50) * 2.8 + np.abs(v - 0.450) * 1.55
        blend_rgb(sub, (1.0 - smoothstep(0.056, 0.068, d_crest)) * out_m, gold_ink)
        blend_rgb(sub, (1.0 - smoothstep(0.044, 0.054, d_crest)) * out_m, gold_lit)
        blend_rgb(sub, (1.0 - smoothstep(0.020, 0.028, d_crest)) * out_m, hat_pal["mid"])

        # Glossy patent-leather visor brim highlight curve
        sub_b, ub, vb = zone_slice(ZONE_HAT_BRIM)
        out_b = 1.0 - smoothstep(0.80, 0.82, vb)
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
    # Add subtle crisp gold center pin highlight on the driver nameplate
    d_pin = np.sqrt(((u - 0.19) / 0.045) ** 2 + ((v - 0.50) / 0.18) ** 2)
    blend_rgb(sub, (1.0 - smoothstep(0.65, 1.05, d_pin)) * 0.90, gold_lit)

    # -------------------------------------------------------------------------
    # 7. SUBZONE_HARNESS (Shanghai): Crisp reflective silver core + dark edge stitching
    # -------------------------------------------------------------------------
    if spec.has_harness:
        sub, u, v = zone_slice(SUBZONE_HARNESS)
        # Subtle dark framing lines right beside the silver reflective core for extra 2048px crispness
        for du_e in (0.22, 0.78):
            blend_rgb(sub, (1.0 - smoothstep(0.015, 0.032, np.abs(u - du_e))) * 0.55, pal["accent"]["ink"])

    # -------------------------------------------------------------------------
    # 8. SUBZONE_ARMBAND (Tianjin): Crisp double-piped armband in antique gold
    # -------------------------------------------------------------------------
    if spec.has_mark("Armband"):
        sub, u, v = zone_slice(SUBZONE_ARMBAND)
        for vp in (0.24, 0.76):
            blend_rgb(sub, (1.0 - smoothstep(0.025, 0.045, np.abs(v - vp))) * 0.85, pal["trim"]["lit"])

    # -------------------------------------------------------------------------
    # 9. ZONE_SHOE: Subtle polished Oxford toe-cap seam line for Train Drivers
    # -------------------------------------------------------------------------
    sub, u, v = zone_slice(ZONE_SHOE)
    sh_pal = pal["shoe_upper"]
    cap_seam = (1.0 - smoothstep(0.008, 0.016, np.abs(v - 0.46))) * (1.0 - smoothstep(0.16, 0.24, np.abs(u - 0.50)))
    blend_rgb(sub, cap_seam * 0.65, sh_pal["ink"])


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
    """Refine Train Driver 3D geometry so all 5 layers sit cleanly with zero clipping or poke-through.

    1. Shirt-cut drivers (8 cities):
       - Tuck the lower hem of `TopWhole` cleanly inward behind `BottomsWhole` & `DutyBelt` so
         ZERO shirt fabric triangles poke out below the leather duty belt on front or back.
       - Seat `DutyBelt` cleanly proud (+5.2 mm) over the trouser waistband.
    2. DoubleBreasted drivers (`beijing`, `wuhan`, `hangzhou`, `xian`):
       - Open the front-center throat of the jacket `Collar` cleanly behind `InnerShirt` so the
         jacket collar wraps the back/sides and flows into the peaked lapels (zero navy choker
         bar across the white dress-shirt throat).
       - Extend `TieBlade` continuously from the visible `TieKnot` at the throat down into the
         exact bottom of the V-opening (`z_v_apex`) with zero white gap above or below.
       - Sculpt wider authoritative DoubleBreasted peaked lapels framing the V-opening cleanly.
    3. All 11 tied drivers:
       - Snap `TieKnot` cleanly proud (+6.8 mm) at the front collar notch so the 3D Windsor knot
         is crisp and never buried inside the chest/collar.
       - Keep `TieBlade` smoothly seated with softened side-edge outline taper (zero side-view
         dotted outline artifact).
    4. Shanghai (`has_harness`):
       - Shift `ChestBadge` cleanly onto the char-left chest pocket clear of `Harness_L_Front`.
       - Route upper `Harness` shoulder straps smoothly inboard beside epaulettes with zero kink.
    5. All 12 cities:
       - Seat `Epaulette_Left` & `Epaulette_Right` flush with a crisp slightly-fuller captain
         board profile following the rounded deltoid dome cleanly.
    """
    s = body.s
    hips_z = body.hips_z
    sh_z = body.sh_z
    neck_z = body.neck_z

    # -------------------------------------------------------------------------
    # 1. Shirt-cut waist tuck + crisp DutyBelt seating (zero shirt poking below belt!)
    #    Strictly touch ONLY torso vertices (zero Arm/Forearm/Wrist bone weights) so
    #    long sleeves & double gold cuff bands are NEVER affected!
    # -------------------------------------------------------------------------
    if not spec.is_double_breasted:
        sleeve_gids = {
            vg.index
            for vg in top_obj.vertex_groups
            if vg.name in ("LeftArm", "RightArm", "LeftForearm", "RightForearm", "LeftWrist", "RightWrist")
        }
        z_tuck_start = hips_z + 0.008 * s
        z_tuck_floor = hips_z - 0.001 * s
        for v in top_obj.data.vertices:
            if any(g.group in sleeve_gids and g.weight > 1e-4 for g in v.groups):
                continue
            if v.co.z < z_tuck_start:
                # Smoothly pull lower shirt hem strictly inside trouser waist + DutyBelt
                t_in = max(0.0, min(1.0, (z_tuck_start - v.co.z) / max(0.005 * s, z_tuck_start - (hips_z - 0.025 * s))))
                shrink = 1.0 - 0.14 * (t_in ** 0.75)
                v.co.x *= shrink
                v.co.y *= shrink
                if v.co.z < z_tuck_floor:
                    v.co.z = z_tuck_floor
        top_obj.data.update()

        belt_obj = bpy.data.objects.get(f"{stem}_DutyBelt")
        if belt_obj is not None:
            # Ensure DutyBelt cleanly wraps over the waist transition with zero shirt/trouser Z-fight
            snapped_b = snap_points_to_mesh(
                bottoms_obj, [v.co.copy() for v in belt_obj.data.vertices], offset=0.0054 * s
            )
            for v, p in zip(belt_obj.data.vertices, snapped_b):
                v.co = p
            belt_obj.data.update()

    # -------------------------------------------------------------------------
    # 2. DoubleBreasted collar V-opening, lapels & continuous tie fit
    # -------------------------------------------------------------------------
    if spec.is_double_breasted:
        # Open the dark jacket collar cleanly at front-center throat so white InnerShirt shows cleanly!
        collar_obj = bpy.data.objects.get(f"{stem}_Collar")
        if collar_obj is not None:
            for v in collar_obj.data.vertices:
                if v.co.y < -0.014 * s and abs(v.co.x) < 0.044 * s:
                    # Smooth bell across front throat: tuck cleanly behind InnerShirt (+Y inward & slightly down)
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
                # Authoritative DoubleBreasted peaked lapel sweep on outer edge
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
    # 3. Visible 3D Windsor TieKnot + Smooth TieBlade across all 11 tied drivers
    # -------------------------------------------------------------------------
    if spec.has_tie:
        z_knot_target = neck_z - (0.011 * s if spec.is_double_breasted else 0.016 * s)
        knot_probe = Vector((0.0, -0.14 * s, z_knot_target))
        knot_surface = snap_points_to_mesh(top_obj, [knot_probe], offset=0.0068 * s, prefer_front=True)[0]
        knot_obj = bpy.data.objects.get(f"{stem}_TieKnot")
        if knot_obj is not None:
            verts_k = knot_obj.data.vertices
            cur_center = sum((v.co for v in verts_k), Vector((0.0, 0.0, 0.0))) / float(max(1, len(verts_k)))
            delta = knot_surface - cur_center
            for v in verts_k:
                v.co += delta
            knot_obj.data.update()
            transfer_weights_from_mesh(knot_obj, top_obj, bone_names)

        tie_obj = bpy.data.objects.get(f"{stem}_TieBlade")
        if tie_obj is not None:
            z_tie_top = z_knot_target - 0.004 * s
            if spec.is_double_breasted:
                # Run continuously from knot right down into the closed V-apex (zero white gap!)
                z_tie_bot = sh_z - 0.166 * s
                zs_old = [v.co.z for v in tie_obj.data.vertices]
                z_lo, z_hi = min(zs_old), max(zs_old)
                for v in tie_obj.data.vertices:
                    t = max(0.0, min(1.0, (v.co.z - z_lo) / max(0.02, z_hi - z_lo)))
                    v.co.z = z_tie_bot + (z_tie_top - z_tie_bot) * t
                    # Taper lower tip cleanly inside the V-opening so it never clips the lapels
                    if t < 0.30:
                        v.co.x *= 0.35 + 0.65 * (t / 0.30)
                tie_off = 0.0036 * s
            else:
                # Shirt-cut tie: ensure top connects seamlessly right into TieKnot
                zs_old = [v.co.z for v in tie_obj.data.vertices]
                z_lo, z_hi = min(zs_old), max(zs_old)
                for v in tie_obj.data.vertices:
                    t = max(0.0, min(1.0, (v.co.z - z_lo) / max(0.02, z_hi - z_lo)))
                    v.co.z = z_lo + (z_tie_top - z_lo) * t
                tie_off = 0.0036 * s

            snapped_t = snap_points_to_mesh(
                top_obj, [v.co.copy() for v in tie_obj.data.vertices], offset=tie_off, prefer_front=True
            )
            for v, p in zip(tie_obj.data.vertices, snapped_t):
                v.co = p
            # Soften OutlineTaper slightly on thin tie blade so pure side profile has zero dotted edge!
            uv1 = tie_obj.data.uv_layers.get("OutlineTaper")
            if uv1 is not None:
                for item in uv1.data:
                    item.uv = (1.0, 0.58)
            tie_obj.data.update()
            transfer_weights_from_mesh(tie_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 4. Shanghai Harness smooth shoulder routing & ChestBadge clearance
    # -------------------------------------------------------------------------
    if spec.has_harness:
        # Smoothly curve upper harness straps gently inboard toward collar (zero abrupt horizontal kink!)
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
                    if p.z > z_curve_start:
                        t_top = max(0.0, min(1.0, (p.z - z_curve_start) / max(0.01, z_curve_end - z_curve_start)))
                        # Smoothly ease inward by up to 12% so strap clears shoulder epaulette organically
                        p.x *= 1.0 - 0.12 * (t_top * t_top * (3.0 - 2.0 * t_top))
                    pts.append(p)
                snapped = snap_points_to_mesh(
                    top_obj, pts, offset=0.0038 * s, prefer_front=(ftag == "Front")
                )
                for v, p in zip(h_obj.data.vertices, snapped):
                    v.co = p
                h_obj.data.update()
                transfer_weights_from_mesh(h_obj, top_obj, bone_names)

        # Shift Shanghai's ChestBadge cleanly outward onto left chest pocket so it NEVER collides with Harness_L_Front!
        badge_obj = bpy.data.objects.get(f"{stem}_ChestBadge")
        if badge_obj is not None:
            pts = [Vector((v.co.x + 0.026 * s, v.co.y - 0.006 * s, v.co.z - 0.004 * s)) for v in badge_obj.data.vertices]
            snapped_bdg = snap_points_to_mesh(top_obj, pts, offset=0.0044 * s, prefer_front=True)
            for v, p in zip(badge_obj.data.vertices, snapped_bdg):
                v.co = p
            badge_obj.data.update()
            transfer_weights_from_mesh(badge_obj, top_obj, bone_names)

    # -------------------------------------------------------------------------
    # 5. Epaulette crisp pillowy captain-board seating (zero edge float!)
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
            # Slightly widen front-to-back (+12%) so gold captain stripes read clearly from front & 3/4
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

    results = build_role_uniforms(
        "driver",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=driver_atlas_hook,
        custom_mesh_hook=driver_mesh_hook,
        run_audit=True,
    )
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
