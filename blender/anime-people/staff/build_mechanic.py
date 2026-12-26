r"""Dedicated Phase 2 Authoring Script: Station Mechanic (`mechanic`) Staff Uniforms.

Builds all 12 cities x 2 adult bodies (`woman`, `man`) = 24 variants under:
  `blender/anime-people/staff/mechanic/<city>-mechanic-{woman,man}.blend`
  `blender/anime-people/staff/mechanic/<city>-mechanic-{woman,man}_atlas.png` (2048x2048 sRGB)

Mechanic Role Craftsmanship (obeying all 8 Phase 2 Acceptance Criteria):
  - Cuts: Trades work-jacket Shirt (11 cities) & TwoTone yoke work-jacket (Tianjin),
    long cuffed sleeves, anatomical S-curve with strict arm-torso separation.
  - Hats (ALL 12 cities, 100% Head-weighted, dark inner lining OutlineTaper=1.0):
      * HardHat (6 cities: guangzhou, shanghai, chengdu, chongqing, wuhan, nanjing)
      * Cap     (6 cities: shenzhen, beijing, tianjin, hangzhou, xian, zhengzhou)
  - Safety & Trades Marks:
      * Crisp retro-reflective chest/back/bicep/lower-leg safety bands with dark stitched edges
      * Continuous over-shoulder reflective safety Harness + chest clip (beijing, wuhan, zhengzhou)
      * Contrast yoke/sleeve/collar Piping, CollarAndCuffs (shenzhen), Chest Badges
      * Center-front heavy zipper placket with storm-flap stitch & pull tab
      * Twin snap-flap chest pockets, back reflective utility plate (understated, zero text/logos)
  - Utility Gear:
      * Surface-snapped DutyBelt + 3D beveled metallic buckle + twin leather tool pouches
        with belt-keeper loops & brass snap hardware on left & right hips
  - Workwear Trousers & Boots:
      * Welded manifold trousers with articulated reinforced front knee panels, utility cargo
        pocket seams, lower-leg reflective safety bands, and rugged lugged work boots.

Run via:
  & 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --factory-startup --python blender/anime-people/staff/build_mechanic.py
Optional args after `--`:
  --cities guangzhou,wuhan,tianjin,shenzhen
  --bodies woman,man
  --no-audit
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

from anime_body import AnimeBodyProfile
from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    modulate_lighting,
    paint_seam_line,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec, staff_atlas_path
from staff_common import (
    STAFF_ZONES,
    SUBZONE_BELT_POUCH,
    SUBZONE_BELT_STRAP,
    SUBZONE_BUTTON,
    SUBZONE_HARNESS,
    ZONE_BOTTOM,
    ZONE_HAT_BRIM,
    ZONE_HAT_CROWN,
    ZONE_SLEEVE,
    ZONE_TORSO,
    _clamp01,
    _sd_box,
    _sd_segment,
    build_loft_mesh,
    build_role_uniforms,
    build_staff_uniform,
    snap_points_to_mesh,
    transfer_weights_from_mesh,
)


# -----------------------------------------------------------------------------
# Role-Authentic Mechanic 2048x2048 Atlas Craftsmanship Hook
# -----------------------------------------------------------------------------

def _paint_reflective_microprism(
    sub: np.ndarray,
    u: np.ndarray,
    v: np.ndarray,
    band_mask: np.ndarray,
    silver_lit: tuple[float, float, float],
    silver_mid: tuple[float, float, float],
    freq_u: float = 90.0,
    freq_v: float = 90.0,
) -> None:
    """Paint crisp diagonal retro-reflective micro-prism shimmer inside a silver safety strip."""
    prism = 0.5 + 0.5 * np.sin((u * freq_u + v * freq_v) * math.pi * 2.0) * np.cos(
        (u * freq_u - v * freq_v) * math.pi * 2.0
    )
    blend_rgb(sub, band_mask * 0.70, silver_lit)
    blend_rgb(sub, band_mask * (1.0 - prism) * 0.22, silver_mid)


def mechanic_atlas_hook(
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Layer authentic transit-mechanic tailoring, reflective tape, reinforced knees & work-boot details."""
    j_pal = pal["jacket"]
    tr_pal = pal["trousers"]
    sl_pal = pal["sleeve"]
    hw_lit = pal["hardware"]["lit"]
    hw_ink = pal["hardware"]["ink"]
    sil_lit = pal["silver"]["lit"]
    sil_mid = pal["silver"]["mid"]
    lth_mid = pal["leather"]["mid"]
    lth_ink = pal["leather"]["ink"]

    # =========================================================================
    # 1. ZONE_TORSO — Zipper storm flap, snap rivets, crisp reflective band, back utility plate
    # =========================================================================
    sub, u, v = zone_slice(ZONE_TORSO)
    du_f = np.abs(u - 0.50)

    # Heavy-duty zipper storm-flap stitch lines flanking center front zip (u = 0.50 +- 0.015)
    for sgn in (-1.0, 1.0):
        d_st = np.abs(u - (0.50 + sgn * 0.016))
        dash = (np.sin(v * 210.0) > -0.15).astype(np.float32)
        blend_rgb(sub, (1.0 - smoothstep(0.0014, 0.0032, d_st)) * dash * 0.65 * smoothstep(0.04, 0.08, v), j_pal["ink"])
    # Compact metallic zipper pull slider near top throat (u=0.50, v=0.875)
    d_pull = _sd_box(u, v, 0.50, 0.875, 0.007, 0.016)
    blend_rgb(sub, 1.0 - smoothstep(-0.001, 0.002, d_pull), sil_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.001, 0.003, np.abs(d_pull))) * 0.85, j_pal["ink"])

    # Twin chest patch pockets: metallic snap rivets + pen-slot divider on left chest pocket
    for sgn in (-1.0, 1.0):
        pcx = 0.50 + sgn * 0.112
        pcy = 0.625
        # Subtle shadow directly beneath pocket flap lip
        flap_shd = (1.0 - smoothstep(0.004, 0.014, np.abs(v - (pcy + 0.016)))) * (
            1.0 - smoothstep(0.042, 0.049, np.abs(u - pcx))
        )
        modulate_lighting(sub, flap_shd * 0.38, None)
        # Centered brass/silver snap stud on pocket flap
        d_riv = np.sqrt(((u - pcx) / 0.0065) ** 2 + ((v - (pcy + 0.032)) / 0.0075) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, d_riv), j_pal["ink"])
        blend_rgb(sub, 1.0 - smoothstep(0.45, 0.80, d_riv), hw_lit)
        # Pen-slot vertical topstitch inside character-left chest pocket (u around 0.612)
        if sgn > 0:
            pen_x = pcx - 0.024
            d_pen = _sd_segment(u, v, pen_x, pcy - 0.052, pen_x, pcy + 0.018)
            blend_rgb(sub, (1.0 - smoothstep(0.0016, 0.0035, d_pen)) * 0.72, j_pal["ink"])

    # Enhanced retro-reflective torso safety band (v = 0.38) with razor-sharp borders & micro-prism sheen
    # Mask cleanly outside the front center zipper (`du_f > 0.011`) like a real zip-front work jacket!
    v_ref = 0.38
    not_zip = smoothstep(0.009, 0.013, du_f)
    band_silver = (1.0 - smoothstep(0.016, 0.021, np.abs(v - v_ref))) * not_zip
    _paint_reflective_microprism(sub, u, v, band_silver, sil_lit, sil_mid, freq_u=110.0, freq_v=85.0)
    # Re-sharpen center front zip cleanly across the reflective stripe
    zip_bg = 1.0 - smoothstep(0.007, 0.011, du_f)
    blend_rgb(sub, zip_bg, lth_mid)
    zip_teeth = (1.0 - smoothstep(0.0025, 0.0045, du_f)) * (0.55 + 0.45 * np.sin(v * 240.0))
    blend_rgb(sub, zip_teeth * 0.65, sil_mid)
    # Crisp stitched dark lines framing both silver core & outer accent trim
    for dv in (0.019, 0.040):
        edge = (1.0 - smoothstep(0.0020, 0.0045, np.abs(np.abs(v - v_ref) - dv))) * not_zip
        blend_rgb(sub, edge * 0.82, j_pal["ink"])

    # Understated dark back utility/reflective plate (centered at back u=0.0/1.0, v=0.62, ZERO text/logos!)
    u_back = np.minimum(u, 1.0 - u)
    in_bplate = (1.0 - smoothstep(0.072, 0.078, u_back)) * (1.0 - smoothstep(0.042, 0.048, np.abs(v - 0.62)))
    blend_rgb(sub, in_bplate * 0.92, lth_mid)
    bplate_border = (
        (1.0 - smoothstep(0.0025, 0.0055, np.abs(u_back - 0.075))) * (1.0 - smoothstep(0.042, 0.049, np.abs(v - 0.62)))
        + (1.0 - smoothstep(0.0025, 0.0055, np.abs(np.abs(v - 0.62) - 0.045))) * (1.0 - smoothstep(0.072, 0.078, u_back))
    )
    blend_rgb(sub, np.clip(bplate_border, 0.0, 1.0) * 0.88, lth_ink)
    # Two clean understated horizontal silver reflective bars inside the back plate
    for v_bar in (0.635, 0.605):
        bar_m = (1.0 - smoothstep(0.052, 0.057, u_back)) * (1.0 - smoothstep(0.006, 0.009, np.abs(v - v_bar)))
        blend_rgb(sub, bar_m * 0.90, sil_lit)

    # Extra subtle workwear canvas diagonal twill reinforcement
    apply_soft_fabric_weave(sub, u, v, strength=0.012, weave_freq_u=220.0, weave_freq_v=220.0, fleece_mottle=0.008, seed=101)

    # =========================================================================
    # 2. ZONE_SLEEVE (369 x 901 px PORTRAIT, arc-length V, cuff_v=0.14)
    #    Crisp bicep reflective micro-prism matching torso sharpness + cuff snap
    # =========================================================================
    sub, u, v = zone_slice(ZONE_SLEEVE)
    r_core = 1.0 - smoothstep(0.019, 0.0215, np.abs(v - 0.64))
    _paint_reflective_microprism(sub, u, v, r_core, sil_lit, sil_mid, freq_u=46.0, freq_v=112.0)
    for dv in (0.0205, 0.042):
        edge = 1.0 - smoothstep(0.0014, 0.0030, np.abs(np.abs(v - 0.64) - dv))
        blend_rgb(sub, edge * 0.84, sl_pal["ink"])
    # Subtle metallic snap stud on outer wrist cuff (u=0.50, v=0.070, circular in 369x901 px)
    d_cstud = np.sqrt(((u - 0.50) / 0.020) ** 2 + ((v - 0.070) / 0.0085) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.85, 1.15, d_cstud), sl_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.45, 0.80, d_cstud), hw_lit)

    # =========================================================================
    # 3. ZONE_BOTTOM (369 x 696 px PORTRAIT) — Articulated reinforced knee pads,
    #    outer cargo pocket & razor-sharp reflective shin tape matching torso!
    # =========================================================================
    sub, u, v = zone_slice(ZONE_BOTTOM)
    # Articulated horizontal knee-pad double-needle seams + corner bar-tacks (u~0.75, v~0.49)
    in_knee_u = 1.0 - smoothstep(0.132, 0.142, np.abs(u - 0.75))
    for v_dart in (0.525, 0.455):
        d_dart = 1.0 - smoothstep(0.0015, 0.0032, np.abs(v - v_dart))
        blend_rgb(sub, d_dart * in_knee_u * 0.76, tr_pal["ink"])
    # Subtle highlight ridge on center of reinforced knee pad so it reads as padded canvas
    knee_hi = (1.0 - smoothstep(0.03, 0.11, np.abs(u - 0.75))) * (1.0 - smoothstep(0.015, 0.045, np.abs(v - 0.49)))
    blend_rgb(sub, knee_hi * 0.24, tr_pal["mid"])
    # Corner reinforcement bar-tacks
    for ku in (0.625, 0.875):
        for kv in (0.415, 0.565):
            d_bt = _sd_box(u, v, ku, kv, 0.009, 0.0045)
            blend_rgb(sub, (1.0 - smoothstep(-0.001, 0.0025, d_bt)) * 0.82, tr_pal["ink"])

    # Outer-thigh work cargo pocket outline (centered at outer leg u=0.50, v=0.72)
    d_cargo = _sd_box(u, v, 0.50, 0.72, 0.092, 0.072)
    blend_rgb(sub, (1.0 - smoothstep(-0.002, 0.004, d_cargo)) * 0.20, tr_pal["shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0044, np.abs(d_cargo))) * 0.78, tr_pal["ink"])
    d_cflap = _sd_segment(u, v, 0.412, 0.758, 0.588, 0.758)
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0044, d_cflap)) * 0.82, tr_pal["ink"])
    d_csnap = np.sqrt(((u - 0.50) / 0.014) ** 2 + ((v - 0.772) / 0.0075) ** 2)
    blend_rgb(sub, 1.0 - smoothstep(0.80, 1.15, d_csnap), tr_pal["ink"])
    blend_rgb(sub, 1.0 - smoothstep(0.40, 0.75, d_csnap), hw_lit)

    # Crisp retro-reflective lower-leg safety band (v = 0.18) with dark stitched borders
    r_leg_s = 1.0 - smoothstep(0.014, 0.0165, np.abs(v - 0.18))
    _paint_reflective_microprism(sub, u, v, r_leg_s, sil_lit, sil_mid, freq_u=48.0, freq_v=90.0)
    for dv in (0.0155, 0.034):
        edge = 1.0 - smoothstep(0.0015, 0.0032, np.abs(np.abs(v - 0.18) - dv))
        blend_rgb(sub, edge * 0.84, tr_pal["ink"])

    # (ZONE_SHOE is painted cleanly by staff_common.py for Phase 3 sculpted 3D `work_boot`
    #  with lug outsole, gold Goodyear welt, rubber toe bumper, 3D laces & 3D brass eyelets.)

    # =========================================================================
    # 5. ZONE_HAT_CROWN & ZONE_HAT_BRIM — Crisp HardHat ridge flutes & reflective band / Cap topstitch
    # =========================================================================
    hat_pal = pal["hat"]
    sub, u, v = zone_slice(ZONE_HAT_CROWN)
    out_m = 1.0 - smoothstep(0.835, 0.850, v)
    if spec.hat == "HardHat":
        # Twin crisp molded-ABS shadow flutes flanking the raised center crown ridge
        for sgn in (-1.0, 1.0):
            flute = (1.0 - smoothstep(0.008, 0.018, np.abs(u - (0.50 + sgn * 0.056)))) * smoothstep(0.26, 0.42, v) * out_m
            blend_rgb(sub, flute * 0.52, hat_pal["shd"])
        # Clean ink outlines framing the lower reflective helmet safety stripe (v = 0.22)
        # Critical on white/yellow helmets (Wuhan, Guangzhou, Shanghai, Nanjing) so band reads crisply!
        hh_core = (1.0 - smoothstep(0.019, 0.025, np.abs(v - 0.22))) * out_m
        _paint_reflective_microprism(sub, u, v, hh_core, sil_lit, sil_mid, freq_u=64.0, freq_v=46.0)
        edge = (1.0 - smoothstep(0.003, 0.007, np.abs(np.abs(v - 0.22) - 0.024))) * out_m
        blend_rgb(sub, edge * 0.78, hat_pal["ink"])
        # Crisp anime cel highlight ribbon along upper shell (never a soft blurry oval)
        dome_glint = (1.0 - smoothstep(0.022, 0.032, np.abs(v - 0.62))) * (
            1.0 - smoothstep(0.14, 0.17, np.abs(u - 0.48))
        ) * out_m
        blend_rgb(sub, dome_glint * 0.30, (1.0, 1.0, 1.0))
    else:
        # Transit Work Cap: crown top button & clean front sweatband seam
        top_btn = smoothstep(0.77, 0.81, v) * out_m
        blend_rgb(sub, top_btn * 0.65, hat_pal["shd"])
        band_seam = (1.0 - smoothstep(0.006, 0.014, np.abs(v - 0.14))) * out_m
        blend_rgb(sub, band_seam * 0.62, hat_pal["ink"])

        sub_b, ub, vb = zone_slice(ZONE_HAT_BRIM)
        out_b = 1.0 - smoothstep(0.78, 0.80, vb)
        for v_arc in (0.46, 0.60):
            st_arc = (1.0 - smoothstep(0.008, 0.018, np.abs(vb - v_arc))) * out_b
            blend_rgb(sub_b, st_arc * 0.45, hat_pal["ink"])

    # =========================================================================
    # 6. SUBZONE_BELT_STRAP & SUBZONE_BELT_POUCH — Utility keepers, brass rivets & tool loop
    #    (Leaves staff_common.py's crisp SUBZONE_BUCKLE untouched!)
    # =========================================================================
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    # Dark stitched belt loops spaced cleanly around waist (outside center DutyBuckle)
    for lu in (0.14, 0.34, 0.43, 0.57, 0.66, 0.86):
        d_lp = _sd_box(u, v, lu, 0.50, 0.014, 0.44)
        blend_rgb(sub, (1.0 - smoothstep(-0.004, 0.006, d_lp)) * 0.78, lth_ink)

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    # Heavy stitched leather perimeter + brass corner rivets + lower tool-pocket divider
    perim = np.maximum(
        1.0 - smoothstep(0.03, 0.07, np.minimum(u, 1.0 - u)),
        1.0 - smoothstep(0.03, 0.07, np.minimum(v, 1.0 - v)),
    )
    blend_rgb(sub, perim * 0.75, lth_ink)
    # Vertical stitched tool-slot divider on lower pouch front (v < 0.54)
    d_div = _sd_segment(u, v, 0.50, 0.12, 0.50, 0.54)
    blend_rgb(sub, (1.0 - smoothstep(0.012, 0.024, d_div)) * 0.78, lth_ink)
    # Twin brass reinforcement rivets near flap corners
    for ru in (0.20, 0.80):
        dr = np.sqrt(((u - ru) / 0.045) ** 2 + ((v - 0.78) / 0.045) ** 2)
        blend_rgb(sub, 1.0 - smoothstep(0.75, 1.15, dr), hw_lit)

    # =========================================================================
    # 7. SUBZONE_HARNESS (56 x 82 px) — Crisp reflective center micro-prism + stitched edges
    # =========================================================================
    if spec.has_harness:
        sub, u, v = zone_slice(SUBZONE_HARNESS)
        h_core = 1.0 - smoothstep(0.18, 0.24, np.abs(u - 0.50))
        _paint_reflective_microprism(sub, u, v, h_core, sil_lit, sil_mid, freq_u=16.0, freq_v=24.0)
        for du in (0.21, 0.44):
            edge = 1.0 - smoothstep(0.016, 0.032, np.abs(np.abs(u - 0.50) - du))
            blend_rgb(sub, edge * 0.75, pal["accent"]["ink"])


# -----------------------------------------------------------------------------
# Role-Authentic Mechanic 3D Geometry Hook
# -----------------------------------------------------------------------------

def mechanic_mesh_hook(
    arm: bpy.types.Object,
    body: AnimeBodyProfile,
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
    """Add Mechanic 3D utility details: continuous over-shoulder harness bridge + chest clip,
    3D beveled brass belt buckle plate, and grounded pouch belt-keeper loops.
    """
    s = body.s
    hips_z = body.hips_z
    sh_z = body.sh_z
    neck_z = body.neck_z
    w_hips = lambda _co: {"Hips": 1.0}
    w_chest = lambda _co: {"Chest": 1.0}

    # 0. Strictly tuck hidden lower NeckSkin chest skirt inward so it NEVER peeks near upper armhole!
    neck_obj = bpy.data.objects.get(f"{stem}_NeckSkin")
    if neck_obj is not None and neck_obj.type == "MESH":
        for v in neck_obj.data.vertices:
            if v.co.z < sh_z - 0.012 * s:
                v.co.x *= 0.74
                v.co.y *= 0.74
        neck_obj.data.update()

    # 0a. Strictly tuck hidden upper pelvis of BottomsWhole cleanly inboard of the untucked mechanic
    #     work jacket (above z_hem + 1.5 cm) so 24-gon trouser pelvis faces NEVER poke a sawtooth
    #     through the 48-gon curved back seat of TopWhole right below DutyBelt!
    if bottoms_obj is not None and bottoms_obj.type == "MESH":
        z_tuck_lo = z_hem + 0.012 * s
        z_tuck_hi = hips_z - 0.010 * s
        span_t = max(0.02 * s, z_tuck_hi - z_tuck_lo)
        for v in bottoms_obj.data.vertices:
            if v.co.z > z_tuck_lo:
                t = _clamp01((v.co.z - z_tuck_lo) / span_t)
                t_sm = t * t * (3.0 - 2.0 * t)
                scale_in = 1.0 - 0.085 * t_sm
                v.co.x *= scale_in
                v.co.y *= scale_in
        bottoms_obj.data.update()

    # 0b. Reposition ChestBadge cleanly ABOVE the left chest pocket flap (Guangzhou, Chongqing, Xian)
    badge_obj = bpy.data.objects.get(f"{stem}_ChestBadge")
    if badge_obj is not None and badge_obj.type == "MESH":
        raw_pts = [Vector((v.co.x, v.co.y - 0.004 * s, v.co.z + 0.032 * s)) for v in badge_obj.data.vertices]
        snapped_pts = snap_points_to_mesh(top_obj, raw_pts, offset=0.0040 * s, prefer_front=True)
        for v, sp in zip(badge_obj.data.vertices, snapped_pts):
            v.co = sp
        badge_obj.data.update()
        transfer_weights_from_mesh(badge_obj, top_obj, bone_names)

    # 1. Continuous Over-Shoulder Harness Bridge + Mid-Chest Retention Clip
    #    (Beijing, Wuhan, Zhengzhou) — reads exact top-row vertices of Harness_Front & Harness_Back
    #    so front, shoulder crest, and back form ONE seamless unbroken reflective strap!
    if spec.has_harness:
        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            f_obj = bpy.data.objects.get(f"{stem}_Harness_{tag}_Front")
            b_obj = bpy.data.objects.get(f"{stem}_Harness_{tag}_Back")
            if f_obj is not None and b_obj is not None and len(f_obj.data.vertices) >= 4 and len(b_obj.data.vertices) >= 4:
                # Top ring of build_loft_mesh (iv = 9, 4 verts) is the last 4 vertices!
                f_row = [v.co.copy() for v in f_obj.data.vertices[-4:]]
                b_row = [v.co.copy() for v in b_obj.data.vertices[-4:]]
                # Match inner-to-outer order along X so the strap never twists across the shoulder!
                f_row.sort(key=lambda p: p.x * sgn)
                b_row.sort(key=lambda p: p.x * sgn)
                bridge_rings = []
                bridge_vs = []
                n_bv = 9
                for iv in range(n_bv):
                    t = iv / float(n_bv - 1)
                    if iv == 0:
                        bridge_rings.append(f_row)
                    elif iv == n_bv - 1:
                        bridge_rings.append(b_row)
                    else:
                        raw = []
                        arch_z = 0.034 * s * math.sin(t * math.pi)
                        for p0, p1 in zip(f_row, b_row):
                            p_lin = p0.lerp(p1, t)
                            raw.append(Vector((p_lin.x, p_lin.y, p_lin.z + arch_z)))
                        snapped = snap_points_to_mesh(
                            top_obj, raw, offset=0.0046 * s, default_normal=Vector((0.0, 0.0, 1.0))
                        )
                        bridge_rings.append(snapped)
                    bridge_vs.append(t)
                br_obj = build_loft_mesh(
                    f"{stem}_HarnessBridge_{tag}", bridge_rings, SUBZONE_HARNESS,
                    outfit_col, mat, bone_names, w_chest, closed_u=False, taper_val=0.14, v_coords=bridge_vs,
                )
                transfer_weights_from_mesh(br_obj, top_obj, bone_names)

        # Horizontal chest retention strap connecting L & R front harness straps + central clasp
        z_clip = sh_z - 0.105 * s
        yf_c, yb_c, rx_c = body.torso_draped(
            z_clip, ease_x=0.010 * s, ease_front=0.012 * s, ease_back=0.012 * s, waist_fill=0.12
        )
        strap_rings = []
        strap_vs = []
        for iv, dz in enumerate((-0.009 * s, 0.0, 0.009 * s)):
            raw = []
            for iu in range(9):
                fu = iu / 8.0
                az = math.radians(-30.0 + 60.0 * fu)
                x_p, y_p = body.eval_torso_xy(az, yf_c - 0.004 * s, yb_c, rx_c + 0.004 * s)
                raw.append(Vector((x_p, y_p, z_clip + dz)))
            strap_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0060 * s, prefer_front=True))
            strap_vs.append(iv / 2.0)
        cs_obj = build_loft_mesh(
            f"{stem}_HarnessChestStrap", strap_rings, SUBZONE_BELT_STRAP,
            outfit_col, mat, bone_names, w_chest, closed_u=False, taper_val=0.18, v_coords=strap_vs,
        )
        transfer_weights_from_mesh(cs_obj, top_obj, bone_names)

        # Compact metallic quick-release clasp centered on chest retention strap
        c_pt = snap_points_to_mesh(
            top_obj, [Vector((0.0, yf_c - 0.006 * s, z_clip))], offset=0.0072 * s, prefer_front=True
        )[0]
        cw, ch, ct = 0.020 * s, 0.020 * s, 0.0045 * s
        clasp_rings = []
        for z_off, sc in ((-ch * 0.5, 0.90), (-ch * 0.35, 1.0), (ch * 0.35, 1.0), (ch * 0.5, 0.90)):
            zc = c_pt.z + z_off
            clasp_rings.append([
                Vector((c_pt.x - cw * 0.5 * sc, c_pt.y + 0.001 * s, zc)),
                Vector((c_pt.x + cw * 0.5 * sc, c_pt.y + 0.001 * s, zc)),
                Vector((c_pt.x + cw * 0.45 * sc, c_pt.y - ct, zc)),
                Vector((c_pt.x - cw * 0.45 * sc, c_pt.y - ct, zc)),
            ])
        clasp_obj = build_loft_mesh(
            f"{stem}_HarnessClasp", clasp_rings, SUBZONE_BUTTON,
            outfit_col, mat, bone_names, w_chest, closed_u=True, taper_val=0.22,
            cap_bottom=True, cap_top=True,
        )
        transfer_weights_from_mesh(clasp_obj, top_obj, bone_names)

    # 2. Grounded 3D Belt-Keeper Loops anchoring both BeltPouch_L & BeltPouch_R onto
    #    staff_common.py's analytical 48-seg DutyBelt (keeping DutyBelt & DutyBuckle untouched!)
    z_belt = hips_z + 0.006 * s
    duty_belt_obj = bpy.data.objects.get(f"{stem}_DutyBelt")
    keeper_anchor_mesh = duty_belt_obj if duty_belt_obj is not None else top_obj
    for side_sgn, side_tag in ((1.0, "L"), (-1.0, "R")):
        az_c = side_sgn * math.radians(66.0)
        out_dir = Vector((math.sin(az_c), -math.cos(az_c), 0.0)).normalized()
        tan_dir = Vector((math.cos(az_c), math.sin(az_c), 0.0)).normalized()
        yf_p, yb_p, rx_p = body.torso_draped(
            z_belt, ease_x=0.016 * s, ease_front=0.016 * s, ease_back=0.018 * s, waist_fill=0.06
        )
        px, py = body.eval_torso_xy(az_c, yf_p, yb_p, rx_p)
        kp_anchor = snap_points_to_mesh(keeper_anchor_mesh, [Vector((px, py, z_belt))], offset=0.0012 * s)[0]
        kw, kh, kd = 0.014 * s, 0.040 * s, 0.009 * s
        for k_idx, t_off in enumerate((-0.016 * s, 0.016 * s)):
            c_lp = kp_anchor + tan_dir * t_off
            lp_rings = []
            for z_off in (-kh * 0.5, 0.0, kh * 0.5):
                zc = c_lp.z + z_off
                lp_rings.append([
                    c_lp + Vector((0.0, 0.0, zc - c_lp.z)) - tan_dir * (kw * 0.5) - out_dir * (0.003 * s),
                    c_lp + Vector((0.0, 0.0, zc - c_lp.z)) + tan_dir * (kw * 0.5) - out_dir * (0.003 * s),
                    c_lp + Vector((0.0, 0.0, zc - c_lp.z)) + tan_dir * (kw * 0.45) + out_dir * kd,
                    c_lp + Vector((0.0, 0.0, zc - c_lp.z)) - tan_dir * (kw * 0.45) + out_dir * kd,
                ])
            build_loft_mesh(
                f"{stem}_PouchKeeper_{side_tag}_{k_idx}", lp_rings, SUBZONE_BELT_POUCH,
                outfit_col, mat, bone_names, w_hips, closed_u=True, taper_val=0.24,
                cap_bottom=True, cap_top=True,
            )


# -----------------------------------------------------------------------------
# CLI Entrypoint
# -----------------------------------------------------------------------------

def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="Build Station Designer Mechanic staff uniform .blend + 2048px atlases.")
    ap.add_argument("--cities", default="", help="Comma-separated subset of cities (default: all 12).")
    ap.add_argument("--bodies", default="woman,man", help="Comma-separated adult bodies (default: woman,man).")
    ap.add_argument("--no-audit", action="store_true", help="Skip built-in audit_staff_blend check.")
    return ap.parse_args(argv)


def main() -> None:
    args = parse_args()
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] if args.cities else list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] if args.bodies else list(ADULT_BODIES)

    results = []
    for city in cities:
        for body_key in bodies:
            atlas_p = Path(staff_atlas_path(city, "mechanic", body_key))
            last_err: Exception | None = None
            for attempt in range(6):
                try:
                    if atlas_p.exists():
                        try:
                            atlas_p.unlink()
                        except OSError:
                            pass
                    results.append(
                        build_staff_uniform(
                            city=city,
                            role="mechanic",
                            body_key=body_key,
                            custom_atlas_hook=mechanic_atlas_hook,
                            custom_mesh_hook=mechanic_mesh_hook,
                            run_audit=not args.no_audit,
                        )
                    )
                    last_err = None
                    break
                except RuntimeError as err:
                    if "Could not write image" in str(err) and attempt < 5:
                        last_err = err
                        time.sleep(0.6 * (attempt + 1))
                        continue
                    raise
            if last_err is not None:
                raise last_err
    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "role": "mechanic",
        "count": len(results),
        "built": results,
    }))


if __name__ == "__main__":
    main()
