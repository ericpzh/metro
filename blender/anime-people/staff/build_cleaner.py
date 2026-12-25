"""Dedicated Phase 2 High-Craft Authoring Script: Metro Cleaner (`cleaner`) Staff Uniforms.

Builds all 12 cities x 2 adult bodies (`woman`, `man`) = 24 `.blend` + `2048x2048` `_atlas.png`
pairs under `blender/anime-people/staff/cleaner/` obeying all 8 Phase 2 Outfit Acceptance Criteria:

  Cities & Cleaner Variants:
    - guangzhou : Trades Shirt + 3D Reflective Harness + Gloves + Right Utility Pouch
    - shenzhen  : Trades Shirt + CollarAndCuffs + Open Sun Visor (`#b92e42`) + Gloves
    - shanghai  : Trades Shirt + ChestStripe + 3D Chest Badge + Gloves
    - beijing   : TwoTone Work Shirt + Reflective Bands (torso & sleeves) + Gloves
    - chengdu   : Trades Shirt + CollarAndCuffs + 3D Left Armband + Gloves
    - chongqing : TwoTone Work Shirt + Double Rolled-Cuff Bands + Gloves
    - wuhan     : Trades Shirt + CollarAndCuffs + Gloves
    - nanjing   : Trades Shirt + CollarAndCuffs + 6-Panel Service Cap (`#c5c4b6`) + Gloves
    - tianjin   : Trades Shirt + 3D Left Armband + Double Rolled-Cuff Bands + Gloves
    - hangzhou  : HighVisibility Vest + Reflective Bands + 3D Harness + Gloves
    - xian      : Trades Shirt + CollarAndCuffs + 3D Chest Badge + Gloves
    - zhengzhou : Trades Shirt + Mark.Gloves + CollarAndCuffs + Gloves

  Role-Authentic Cleaner Craftsmanship:
    - ALL 12 cities wear rolled short work sleeves over bare forearms (`2.8 cm` forearm tuck)
      and full protective cleaning gloves preserving 100% of the canonical 28-bone hand rigging
      (`LeftWrist`/`RightWrist` + all 10 finger chains) with 3D beaded glove cuff collars.
    - Trades work shirt tailoring: front center zip placket, twin chest pockets (when not vest),
      understated upper-back reflective safety bar (zero loud logos), crisp double-needle hems.
    - Utility DutyBelt + right-side accent cleaner pouch snapped cleanly to waist/hips.
    - Work trousers with crisp stitched accent lower-hem safety band & durable non-slip work shoes.
    - Continuous 3D over-shoulder harness bridge straps on Harness / HighVisibility variants so
      front & back straps connect seamlessly over the trapezius without gaps or clipping.

Run via:
  & 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe' --background --factory-startup --python blender/anime-people/staff/build_cleaner.py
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

import bmesh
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
    HAND_BONE_NAMES,
    STAFF_ZONES,
    SUBZONE_BELT_POUCH,
    SUBZONE_BELT_STRAP,
    SUBZONE_HARNESS,
    ZONE_BOTTOM,
    ZONE_GLOVE,
    ZONE_SLEEVE,
    ZONE_TORSO,
    bone_pos,
    build_loft_mesh,
    build_role_uniforms,
    snap_points_to_mesh,
    tint_rgb,
    transfer_weights_from_mesh,
    zone_uv,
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


# -----------------------------------------------------------------------------
# Cleaner-Specific 2048x2048 Atlas Refinements
# -----------------------------------------------------------------------------

def cleaner_atlas_hook(
    *,
    canvas: np.ndarray,
    zone_slice,
    pal: dict[str, Any],
    spec: StaffUniformSpec,
    is_male: bool,
) -> None:
    """Layer role-authentic Cleaner workwear details onto the 2048x2048 cel+weave atlas."""

    # 1. ZONE_TORSO: Understated trades upper-back reflective tab + crisp zip-pull + hem topstitching
    sub, u, v = zone_slice(ZONE_TORSO)
    j_pal = pal["jacket"]

    # Subtle trades back safety reflective bar centered on upper back (u near 0.0 / 1.0, v ~ 0.65)
    # Matches PassengerUniforms.cs trades back reflective detail with zero commercial text/logos.
    u_back = np.minimum(u, 1.0 - u)
    d_btab = _sd_box(u_back, v, 0.0, 0.655, 0.088, 0.024)
    in_btab = 1.0 - smoothstep(-0.002, 0.004, d_btab)
    blend_rgb(sub, in_btab * 0.92, pal["leather"]["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(d_btab))) * 0.85, j_pal["ink"])
    # 3 clean segmented silver safety ticks inside the dark back tab
    in_bar_y = 1.0 - smoothstep(0.010, 0.014, np.abs(v - 0.655))
    seg_x = (1.0 - smoothstep(0.068, 0.072, u_back)) * (
        (1.0 - smoothstep(0.014, 0.018, u_back))
        + (1.0 - smoothstep(0.011, 0.015, np.abs(u_back - 0.044)))
    )
    blend_rgb(sub, np.clip(seg_x, 0.0, 1.0) * in_bar_y * 0.95, pal["silver"]["lit"])

    # Clean double-needle work-hem topstitch line near bottom of trades top (v ~ 0.042)
    hem_st = 1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.042))
    blend_rgb(sub, hem_st * 0.42, j_pal["ink"])

    # For HighVisibility vest (Hangzhou), add crisp dark inner armhole/hem binding so the
    # hi-vis vest reads cleanly as a separate Layer 3 shell over the navy work shirt!
    if spec.cut == "HighVisibility":
        arm_bind_u = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        arm_bind = (1.0 - smoothstep(0.052, 0.060, arm_bind_u)) * smoothstep(0.60, 0.64, v)
        blend_rgb(sub, arm_bind * 0.85, pal["shirt"]["shd"])
        hem_bind = 1.0 - smoothstep(0.022, 0.028, v)
        blend_rgb(sub, hem_bind * 0.92, pal["shirt"]["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(v - 0.026))) * 0.85, j_pal["ink"])

    # 2. ZONE_SLEEVE: Cleaner rolled short-sleeve accent turnback cuff + CuffBands on rolled cuffs
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sl_pal = pal["sleeve"]
    cuff_v = 0.165
    in_cuff = 1.0 - smoothstep(cuff_v - 0.006, cuff_v + 0.006, v)

    # All cleaners wear accent-trimmed rolled cuffs (matching PassengerUniforms.cs `rolled` rule).
    # On HighVisibility (Hangzhou), accent is hi-vis lime while sleeve is dark navy -> crisp contrast!
    cuff_pal = pal["accent"]
    blend_rgb(sub, in_cuff, cuff_pal["mid"])
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * in_cuff
    inner_ao = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * in_cuff
    blend_rgb(sub, outer_hi * 0.42, cuff_pal["lit"])
    blend_rgb(sub, inner_ao * 0.48, cuff_pal["shd"])
    # Crisp rolled-fold shadow right above the cuff turnback & topstitching line
    fold_ao = smoothstep(cuff_v, cuff_v + 0.050, v) * (1.0 - smoothstep(cuff_v + 0.050, cuff_v + 0.090, v))
    blend_rgb(sub, (1.0 - smoothstep(cuff_v, cuff_v + 0.050, v)) * smoothstep(cuff_v - 0.005, cuff_v + 0.005, v) * 0.38, sl_pal["shd"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - cuff_v))) * 0.88, sl_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.010, np.abs(v - 0.090))) * 0.35, cuff_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.004, 0.011, v)) * 0.85, cuff_pal["ink"])

    # Rolled-sleeve CuffBands (Chongqing & Tianjin cleaners!): twin crisp hardware/trim bands
    # sitting cleanly right above the rolled cuff crease so they are never dropped by has_rolled_sleeves!
    if spec.has_cuff_bands:
        for vb in (0.215, 0.275):
            cb_m = 1.0 - smoothstep(0.013, 0.019, np.abs(v - vb))
            blend_rgb(sub, cb_m, pal["hardware"]["lit"])
            cb_edge = 1.0 - smoothstep(0.003, 0.006, np.abs(np.abs(v - vb) - 0.016))
            blend_rgb(sub, cb_edge * 0.65, sl_pal["ink"])

    # 3. ZONE_GLOVE: High-craft protective cleaning gloves (distinct cuff bead, grip shading, crisp seam)
    sub, u, v = zone_slice(ZONE_GLOVE)
    gl_pal = pal["accent"]
    sub[..., :3] = gl_pal["mid"]
    sub[..., 3] = 1.0

    # Smooth rubber/nitrile work-glove shading: luminous highlight along back of hand/fingers,
    # deeper tone on inner palm & subtle fingertip reinforcement tint (v < 0.20)
    hand_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * (1.0 - smoothstep(0.66, 0.72, v))
    hand_ao = (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.68, 0.74, v))
    blend_rgb(sub, hand_hi * 0.44, gl_pal["lit"])
    blend_rgb(sub, hand_ao * 0.42, gl_pal["shd"])

    # Subtle reinforced dipped-grip fingertips & palm pad (v in [0.00, 0.22])
    tip_grip = 1.0 - smoothstep(0.16, 0.24, v)
    blend_rgb(sub, tip_grip * 0.30, gl_pal["shd"])

    # Subtle knuckle crease line across back of hand (v ~ 0.38)
    knuckle_l = (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.38))) * (1.0 - smoothstep(0.14, 0.36, np.abs(u - 0.50)))
    blend_rgb(sub, knuckle_l * 0.30, gl_pal["ink"])

    # Reinforced glove gauntlet cuff band (v >= 0.71): always visually distinct even when trim == accent!
    in_gcuff = smoothstep(0.695, 0.725, v)
    if spec.trim != spec.accent:
        cuff_base = pal["trim"]["mid"]
        cuff_lit = pal["trim"]["lit"]
        cuff_shd = pal["trim"]["shd"]
        cuff_ink = pal["trim"]["ink"]
    else:
        cuff_base = tint_rgb(gl_pal["shd"], 0.96, 0.01)
        cuff_lit = gl_pal["mid"]
        cuff_shd = tint_rgb(gl_pal["shd"], 0.80)
        cuff_ink = gl_pal["ink"]
    blend_rgb(sub, in_gcuff, cuff_base)
    blend_rgb(sub, in_gcuff * (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * 0.40, cuff_lit)
    blend_rgb(sub, in_gcuff * (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * 0.45, cuff_shd)
    # Crisp double wrist-seam groove (v ~ 0.71) + rolled rubber cuff bead highlight near top rim (v ~ 0.90)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.71))) * 0.88, cuff_ink)
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.036, np.abs(v - 0.90))) * 0.55, cuff_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.955))) * 0.82, cuff_ink)
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=110.0, weave_freq_v=90.0, fleece_mottle=0.007, seed=73)

    # 4. ZONE_BOTTOM: Sharpen Cleaner trouser lower-hem accent safety band + stitched borders
    sub, u, v = zone_slice(ZONE_BOTTOM)
    tr_pal = pal["trousers"]
    hem_c = 0.092
    hem_hw = 0.026
    hem_band = 1.0 - smoothstep(hem_hw - 0.003, hem_hw + 0.003, np.abs(v - hem_c))
    blend_rgb(sub, hem_band, pal["accent"]["mid"])
    # Preserve cylindrical front/back sheen across the accent hem band so it never looks pasted-on
    front_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * hem_band
    inner_ao = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * hem_band
    blend_rgb(sub, front_hi * 0.40, pal["accent"]["lit"])
    blend_rgb(sub, inner_ao * 0.45, pal["accent"]["shd"])
    # Razor-crisp top & bottom ink seam borders around the hem accent band
    for vb in (hem_c - hem_hw, hem_c + hem_hw):
        blend_rgb(sub, (1.0 - smoothstep(0.0025, 0.006, np.abs(v - vb))) * 0.82, tr_pal["ink"])

    # 5. SUBZONE_BELT_STRAP & SUBZONE_BELT_POUCH: Practical cleaner utility belt loops & stitched pouch flap
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    belt_pal = pal["trousers"]
    # Crisp evenly spaced keeper loops along belt
    for lu in (0.16, 0.34, 0.66, 0.84):
        lp = 1.0 - smoothstep(0.012, 0.018, np.abs(u - lu))
        blend_rgb(sub, lp * 0.75, belt_pal["shd"])
        lp_e = 1.0 - smoothstep(0.003, 0.006, np.abs(np.abs(u - lu) - 0.015))
        blend_rgb(sub, lp_e * 0.80, belt_pal["ink"])

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    pch_pal = pal["accent"]
    # Add crisp double topstitch border on cleaner pouch flap & subtle lower pocket shadow
    d_flap = _sd_box(u, v, 0.50, 0.76, 0.40, 0.18)
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(d_flap))) * 0.72, pch_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.14, v)) * 0.35, pch_pal["shd"])


# -----------------------------------------------------------------------------
# Cleaner-Specific 3D Geometry Refinements
# -----------------------------------------------------------------------------

def cleaner_mesh_hook(
    *,
    arm: bpy.types.Object,
    body,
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
    """Refine Cleaner 3D geometry:
      1. Clean wrist-to-glove UV transition boundary strictly inside the 3D GloveCuff so zero
         glove-colored triangles ever peek above the cuff rim onto the bare forearm.
      2. Continuous over-shoulder reflective harness bridge straps on Harness / HighVisibility
         variants (Guangzhou & Hangzhou) so front & back straps connect seamlessly with zero gap.
      3. Snap cleaner BeltPouch_R tightly against DutyBelt so there is zero floating gap.
    """
    s = body.s

    # 1. Replace the partial BareElbowBridge + jagged MannequinBody mid-forearm with ONE continuous,
    #    silky-smooth 20-seg bare forearm+elbow mesh per side extending from deep inside the rolled
    #    short sleeve cuff (0.72 upper arm) smoothly down inside the 3D GloveCuff (0.97 forearm).
    #    Meanwhile, cull ONLY the bare proximal forearm faces above the glove cuff (`along < -0.024*s`)
    #    from BaseSkin while keeping 100% of the exact 28-bone gloved hands & wrists untouched!
    p_wr_l = bone_pos(arm, "LeftWrist")
    p_el_l = bone_pos(arm, "LeftForearm")
    p_wr_r = bone_pos(arm, "RightWrist")
    p_el_r = bone_pos(arm, "RightForearm")
    arm_dir_l = (p_wr_l - p_el_l).normalized()
    arm_dir_r = (p_wr_r - p_el_r).normalized()

    vg_names = {vg.index: vg.name for vg in base_skin_obj.vertex_groups}
    bm = bmesh.new()
    bm.from_mesh(base_skin_obj.data)
    bm.verts.ensure_lookup_table()
    uv_layer = bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.active
    deform_layer = bm.verts.layers.deform.active
    if uv_layer is not None and deform_layer is not None:
        to_del = []
        for f in bm.faces:
            c = f.calc_center_median()
            dom_bones = []
            for v in f.verts:
                d = v[deform_layer]
                if len(d) > 0:
                    best_g = max(d.items(), key=lambda kv: kv[1])[0]
                    dom_bones.append(vg_names.get(best_g, ""))
            dom = max(set(dom_bones), key=dom_bones.count) if dom_bones else ""
            if dom in ("LeftForearm", "RightForearm"):
                is_left = c.x >= 0.0
                p_wr = p_wr_l if is_left else p_wr_r
                arm_dir = arm_dir_l if is_left else arm_dir_r
                along = (c - p_wr).dot(arm_dir)
                if along < -0.024 * s:
                    # Cull proximal bare forearm faces replaced by smooth continuous BareForearm mesh
                    to_del.append(f)
                else:
                    # Ensure distal forearm inside glove cuff cleanly carries ZONE_GLOVE
                    for loop in f.loops:
                        v_co = loop.vert.co
                        a_v = (v_co - p_wr).dot(arm_dir)
                        v01 = max(0.0, min(1.0, 0.70 - (a_v / (0.145 * s)) * 0.65))
                        rel = v_co - p_wr
                        u01 = 0.5 + 0.45 * math.atan2(rel.y, rel.x * (1.0 if is_left else -1.0)) / math.pi
                        loop[uv_layer].uv = zone_uv(u01, v01, ZONE_GLOVE)
        if to_del:
            bmesh.ops.delete(bm, geom=to_del, context="FACES")
    bm.to_mesh(base_skin_obj.data)
    bm.free()
    base_skin_obj.data.update()

    # Remove the shorter BareElbowBridge meshes so our full-length BareForearm replaces them cleanly
    for obj in list(outfit_col.objects):
        if "_BareElbowBridge_" in obj.name:
            mesh_data = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if mesh_data and mesh_data.users == 0:
                bpy.data.meshes.remove(mesh_data)

    # Build full-length continuous bare forearms (tucked inside rolled sleeve AND inside GloveCuff!)
    k_fa = 1.07 if is_male else 1.00
    z_skin_zone = STAFF_ZONES["NECK_SKIN"]
    for side in ("Left", "Right"):
        p_sh = bone_pos(arm, f"{side}Arm")
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        sgn = 1.0 if side == "Left" else -1.0

        du = p_el - p_sh
        lu = max(0.05, du.length)
        du_n = du / lu
        df = p_wr - p_el
        lf = max(0.05, df.length)
        df_n = df / lf

        fa_profile = [
            (p_el.lerp(p_wr, 0.96), 0.0195 * s * k_fa, 0.05),  # tucked cleanly inside 3D GloveCuff!
            (p_el.lerp(p_wr, 0.80), 0.0210 * s * k_fa, 0.16),
            (p_el.lerp(p_wr, 0.58), 0.0240 * s * k_fa, 0.30),
            (p_el.lerp(p_wr, 0.34), 0.0272 * s * k_fa, 0.44),
            (p_el.lerp(p_wr, 0.14), 0.0290 * s * k_fa, 0.56),
            (p_el,                  0.0295 * s * k_fa, 0.65),  # smooth anatomical elbow
            (p_sh.lerp(p_el, 0.88), 0.0312 * s * k_fa, 0.78),
            (p_sh.lerp(p_el, 0.72), 0.0325 * s * k_fa, 0.92),  # tucked deep inside rolled short sleeve!
        ]
        pts_only = [item[0] for item in fa_profile]
        fa_rings = []
        fa_vs = []
        n_fa_u = 20
        for idx, (pt, rad, v_uv) in enumerate(fa_profile):
            tang = (pts_only[min(len(pts_only) - 1, idx + 1)] - pts_only[max(0, idx - 1)]).normalized()
            out_ax = Vector((sgn, 0.0, 0.0)) - tang * (sgn * tang.x)
            if out_ax.length_squared < 1e-8:
                out_ax = Vector((sgn, 0.0, 0.0))
            out_ax.normalize()
            fwd_ax = tang.cross(out_ax).normalized()
            if fwd_ax.y > 0.0:
                fwd_ax = -fwd_ax
            fa_rings.append([
                pt + out_ax * (math.cos(2.0 * math.pi * iu / float(n_fa_u)) * rad)
                + fwd_ax * (math.sin(2.0 * math.pi * iu / float(n_fa_u)) * rad * 0.92)
                for iu in range(n_fa_u)
            ])
            # Keep v strictly in [0.10, 0.58] of ZONE_NECK_SKIN (pure uniform cheek skin, below chin shadow!)
            fa_vs.append(0.10 + 0.48 * v_uv)

        def make_fa_w(sn=side, psh=p_sh, pel=p_el, dun=du_n, lun=lu, dfn=df_n, lfn=lf):
            def w_fn(co: Vector) -> dict[str, float]:
                tf = (co - pel).dot(dfn) / lfn
                if tf <= -0.18:
                    return {f"{sn}Arm": 1.0}
                if tf < 0.18:
                    t_el = max(0.0, min(1.0, (tf + 0.18) / 0.36))
                    t_el = t_el * t_el * (3.0 - 2.0 * t_el)
                    return {f"{sn}Arm": 1.0 - t_el, f"{sn}Forearm": t_el}
                if tf < 0.86:
                    return {f"{sn}Forearm": 1.0}
                t_wr = 0.35 * max(0.0, min(1.0, (tf - 0.86) / 0.14))
                return {f"{sn}Forearm": 1.0 - t_wr, f"{sn}Wrist": t_wr}
            return w_fn

        build_loft_mesh(
            f"{stem}_BareForearm_{side}",
            fa_rings,
            z_skin_zone,
            outfit_col,
            mat,
            bone_names,
            make_fa_w(),
            closed_u=True,
            taper_val=0.0,
            v_coords=fa_vs,
        )

    # 2. Seamless over-shoulder Harness Top Bridge & clean H-harness waist termination
    if spec.has_harness:
        sh_z = body.sh_z
        w_chest = lambda _co: {"Chest": 1.0}
        z_h_belt = body.hips_z + 0.038 * s
        # Keep Guangzhou vertical harness straps terminating cleanly at Harness_WaistBand
        # (never dangling down past the waist harness strap onto the DutyBelt!)
        if spec.cut != "HighVisibility" and not spec.has_reflective:
            for obj in list(outfit_col.objects):
                if "_Harness_" in obj.name and ("_Front" in obj.name or "_Back" in obj.name):
                    z_floor = z_h_belt - 0.006 * s
                    for v in obj.data.vertices:
                        if v.co.z < z_floor:
                            v.co.z = z_floor
                    obj.data.update()

        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
            # Bridge over the trapezius crest connecting Harness_{tag}_Front top -> Harness_{tag}_Back top
            x_mid = sgn * (0.068 if not is_male else 0.078) * s
            hw_x = 0.0155 * s
            rings = []
            vs = []
            for iv in range(7):
                t = iv / 6.0  # 0=front shoulder -> 0.5=shoulder crest -> 1=back shoulder
                y_probe = (-0.056 + 0.120 * t) * s
                z_probe = sh_z + (0.024 + 0.034 * math.sin(t * math.pi)) * s
                raw = []
                for iu in range(4):
                    fu = iu / 3.0
                    xp = x_mid + (fu - 0.5) * 2.0 * hw_x
                    raw.append(Vector((xp, y_probe, z_probe)))
                snapped = snap_points_to_mesh(
                    top_obj, raw, offset=0.0046 * s, default_normal=Vector((0.0, 0.0, 1.0))
                )
                rings.append(snapped)
                vs.append(t)
            bridge = build_loft_mesh(
                f"{stem}_Harness_{tag}_ShoulderBridge",
                rings,
                SUBZONE_HARNESS,
                outfit_col,
                mat,
                bone_names,
                w_chest,
                closed_u=False,
                taper_val=0.14,
                v_coords=vs,
            )
            transfer_weights_from_mesh(bridge, top_obj, bone_names)

        # Crisp horizontal waist reflective strap on Guangzhou Harness (classic full H-harness)
        if spec.cut != "HighVisibility" and not spec.has_reflective:
            hb_h = 0.028 * s
            hb_rings = []
            hb_vs = [0.0, 0.5, 1.0]
            for dz in (-hb_h * 0.5, 0.0, hb_h * 0.5):
                z_p = z_h_belt + dz
                yf, yb, rx = body.torso_draped(
                    z_p, ease_x=0.011 * s, ease_front=0.012 * s, ease_back=0.013 * s, waist_fill=0.14
                )
                raw = [
                    Vector((*body.eval_torso_xy(-math.pi + 2.0 * math.pi * iu / 36.0, yf, yb, rx), z_p))
                    for iu in range(36)
                ]
                hb_rings.append(snap_points_to_mesh(top_obj, raw, offset=0.0052 * s))
            h_belt = build_loft_mesh(
                f"{stem}_Harness_WaistBand",
                hb_rings,
                SUBZONE_HARNESS,
                outfit_col,
                mat,
                bone_names,
                w_chest,
                closed_u=True,
                taper_val=0.12,
                v_coords=hb_vs,
            )
            # Transpose UV inside SUBZONE_HARNESS so the silver reflective center strip (u=0.50)
            # runs horizontally 360 degrees around the waist strap!
            uv0_hb = h_belt.data.uv_layers.get("UVMap")
            if uv0_hb is not None:
                (su0, su1), (sv0, sv1) = SUBZONE_HARNESS
                u_min = 0.5 + 0.5 * su0
                u_max = 0.5 + 0.5 * su1
                for item in uv0_hb.data:
                    u_norm = (item.uv.x - u_min) / max(1e-6, u_max - u_min)
                    v_norm = (item.uv.y - sv0) / max(1e-6, sv1 - sv0)
                    item.uv.x, item.uv.y = zone_uv(v_norm, u_norm, SUBZONE_HARNESS)
            transfer_weights_from_mesh(h_belt, top_obj, bone_names)

    # 3. Shenzhen Open Visor & Nanjing Cap: nudge front headband/crown & brim slightly outward
    #    so F01-hat / M02-hat forehead bangs never kiss or poke through the front panel!
    if spec.hat in ("Visor", "Cap"):
        for obj in list(outfit_col.objects):
            if "_HatCrown" in obj.name or "_HatBrim" in obj.name or "_HatInner" in obj.name:
                for v in obj.data.vertices:
                    v.co.x *= 1.032 if spec.hat == "Visor" else 1.022
                    if v.co.y < 0.0:
                        v.co.y -= (0.0045 if spec.hat == "Visor" else 0.0038) * s
                obj.data.update()


def parse_args(argv: list[str]) -> argparse.Namespace:
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Build all 24 Cleaner staff uniform .blend + atlas files.")
    parser.add_argument("--cities", default="", help="Comma-separated city subset (default: all 12 cities)")
    parser.add_argument("--bodies", default="woman,man", help="Comma-separated adult bodies (default: woman,man)")
    parser.add_argument("--no-audit", action="store_true", help="Skip audit_staff_blend validation")
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args(sys.argv)
    cities = [c.strip().lower() for c in args.cities.split(",") if c.strip()] or list(CITIES)
    bodies = [b.strip().lower() for b in args.bodies.split(",") if b.strip()] or list(ADULT_BODIES)
    results = build_role_uniforms(
        "cleaner",
        cities=cities,
        bodies=bodies,
        custom_atlas_hook=cleaner_atlas_hook,
        custom_mesh_hook=cleaner_mesh_hook,
        run_audit=not args.no_audit,
    )
    print(
        "METRO_BLENDER_JSON:"
        + json.dumps({"ok": True, "role": "cleaner", "count": len(results), "built": results})
    )


if __name__ == "__main__":
    main()
