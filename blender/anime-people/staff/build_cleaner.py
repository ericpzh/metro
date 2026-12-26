"""Dedicated Phase 2 High-Craft Authoring Script: Metro Cleaner (`cleaner`) Staff Uniforms.

Builds all 12 cities x 2 adult bodies (`woman`, `man`) = 24 `.blend` + `2048x2048` `_atlas.png`
pairs under `blender/anime-people/staff/cleaner/` obeying all 8 Phase 2 Outfit Acceptance Criteria:

  Cities & Cleaner Variants:
    - guangzhou : Trades Shirt + 3D Reflective H-Harness + Gloves + Right Utility Pouch
    - shenzhen  : Trades Shirt + CollarAndCuffs + Spacious Open Sun Visor (`#b92e42`) + Gloves
    - shanghai  : Trades Shirt + ChestStripe + 3D Chest Badge + Gloves
    - beijing   : TwoTone Work Shirt + Reflective Bands (torso & sleeves) + Gloves
    - chengdu   : Trades Shirt + CollarAndCuffs + 3D Left Armband + Gloves
    - chongqing : TwoTone Work Shirt + Double Rolled-Cuff Bands + Gloves
    - wuhan     : Trades Shirt + CollarAndCuffs + Gloves
    - nanjing   : Trades Shirt + CollarAndCuffs + Spacious 6-Panel Service Cap (`#c5c4b6`) + 3D Emblem + Gloves
    - tianjin   : Trades Shirt + 3D Left Armband + Double Rolled-Cuff Bands + Gloves
    - hangzhou  : HighVisibility Vest + Reflective Bands + 3D Harness + Gloves
    - xian      : Trades Shirt + CollarAndCuffs + 3D Chest Badge + Gloves
    - zhengzhou : Trades Shirt + Mark.Gloves + CollarAndCuffs + Gloves

  Role-Authentic Cleaner Craftsmanship:
    - ALL 12 cities wear rolled short work sleeves over `staff_common.py`'s seamless unbroken
      `BaseSkin` bare arm+elbow+forearm skin (zero elbow bridge tube, zero mid-forearm step or
      color seam) transitioning cleanly into protective cleaning gloves preserving 100% of the
      canonical 28-bone hand rigging (`LeftWrist`/`RightWrist` + all 10 finger chains) with 3D
      beaded `GloveCuff` collars.
    - Razor-sharp portrait `ZONE_SLEEVE` (`369x901 px`, arc-length V, `cuff_v = 0.14`) and
      `ZONE_BOTTOM` (`369x696 px`) texel density matching `ZONE_TORSO` so TwoTone sleeve caps,
      bicep reflective bands, rolled-cuff bands, and lower-leg hem bands stay crisp at close-up.
    - Smooth C1 untucked trades waist-to-hip flare, analytical double-walled `DutyBelt` + 3D
      `DutyBuckle` + right-side accent cleaner pouch, and spacious 40-seg `Cap`/`Visor` + 3D
      `HatEmblem` preserving full forehead bangs.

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

import bpy
import numpy as np
from mathutils import Vector

from anime_cloth import (
    apply_soft_fabric_weave,
    blend_rgb,
    smoothstep,
)
from staff_catalogue import ADULT_BODIES, CITIES, StaffUniformSpec
from staff_common import (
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


# -----------------------------------------------------------------------------
# Cleaner-Specific 2048x2048 Atlas Refinements (Aligned to Portrait UV Repack)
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

    # 1. ZONE_TORSO (799 x 737 px): Understated trades upper-back reflective tab + hem topstitching
    sub, u, v = zone_slice(ZONE_TORSO)
    j_pal = pal["jacket"]

    # Subtle trades back safety reflective bar centered on upper back (u near 0.0 / 1.0, v ~ 0.655)
    u_back = np.minimum(u, 1.0 - u)
    d_btab = _sd_box(u_back, v, 0.0, 0.655, 0.088, 0.024)
    in_btab = 1.0 - smoothstep(-0.002, 0.004, d_btab)
    blend_rgb(sub, in_btab * 0.92, pal["leather"]["mid"])
    blend_rgb(sub, (1.0 - smoothstep(0.002, 0.005, np.abs(d_btab))) * 0.85, j_pal["ink"])
    # 3 clean segmented silver safety ticks inside the dark back tab (zero commercial text/logos)
    in_bar_y = 1.0 - smoothstep(0.010, 0.014, np.abs(v - 0.655))
    seg_x = (1.0 - smoothstep(0.068, 0.072, u_back)) * (
        (1.0 - smoothstep(0.014, 0.018, u_back))
        + (1.0 - smoothstep(0.011, 0.015, np.abs(u_back - 0.044)))
    )
    blend_rgb(sub, np.clip(seg_x, 0.0, 1.0) * in_bar_y * 0.95, pal["silver"]["lit"])

    # Clean double-needle work-hem topstitch line near bottom of trades top (v ~ 0.042)
    hem_st = 1.0 - smoothstep(0.002, 0.005, np.abs(v - 0.042))
    blend_rgb(sub, hem_st * 0.42, j_pal["ink"])

    # For HighVisibility vest (Hangzhou), add crisp dark armhole/hem binding so the hi-vis vest
    # reads cleanly as a separate Layer 3 shell over the navy work shirt!
    if spec.cut == "HighVisibility":
        arm_bind_u = np.minimum(np.abs(u - 0.25), np.abs(u - 0.75))
        arm_bind = (1.0 - smoothstep(0.052, 0.060, arm_bind_u)) * smoothstep(0.60, 0.64, v)
        blend_rgb(sub, arm_bind * 0.85, pal["shirt"]["shd"])
        hem_bind = 1.0 - smoothstep(0.022, 0.028, v)
        blend_rgb(sub, hem_bind * 0.92, pal["shirt"]["shd"])
        blend_rgb(sub, (1.0 - smoothstep(0.003, 0.006, np.abs(v - 0.026))) * 0.85, j_pal["ink"])

    # 2. ZONE_SLEEVE (369 x 901 px PORTRAIT, arc-length V, cuff crease at v = 0.14):
    #    Crisp accent rolled-cuff turnback + razor-sharp rolled-sleeve CuffBands (Chongqing/Tianjin)
    sub, u, v = zone_slice(ZONE_SLEEVE)
    sl_pal = pal["sleeve"]
    cuff_v = 0.140
    in_cuff = 1.0 - smoothstep(cuff_v - 0.0025, cuff_v + 0.0025, v)

    # All cleaners wear accent-trimmed rolled cuffs (matching PassengerUniforms.cs `rolled` rule).
    cuff_pal = pal["accent"]
    blend_rgb(sub, in_cuff, cuff_pal["mid"])
    outer_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * in_cuff
    inner_ao = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * in_cuff
    blend_rgb(sub, outer_hi * 0.42, cuff_pal["lit"])
    blend_rgb(sub, inner_ao * 0.48, cuff_pal["shd"])
    # Crisp rolled-fold shadow right above the cuff turnback & clean topstitching at 901 px density
    blend_rgb(
        sub,
        (1.0 - smoothstep(cuff_v, cuff_v + 0.036, v)) * smoothstep(cuff_v - 0.002, cuff_v + 0.002, v) * 0.36,
        sl_pal["shd"],
    )
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0045, np.abs(v - cuff_v))) * 0.88, sl_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0045, np.abs(v - 0.078))) * 0.34, cuff_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.0020, 0.0050, v)) * 0.86, cuff_pal["ink"])

    # Rolled-sleeve CuffBands (Chongqing & Tianjin cleaners): twin razor-sharp hardware trim bands
    # right above the rolled cuff crease (`v = 0.190, 0.245`) calibrated to 901 px vertical density!
    if spec.has_cuff_bands:
        for vb in (0.190, 0.245):
            cb_m = 1.0 - smoothstep(0.0095, 0.0120, np.abs(v - vb))
            blend_rgb(sub, cb_m, pal["hardware"]["lit"])
            cb_edge = 1.0 - smoothstep(0.0016, 0.0036, np.abs(np.abs(v - vb) - 0.0108))
            blend_rgb(sub, cb_edge * 0.72, sl_pal["ink"])

    # 3. ZONE_GLOVE (164 x 164 px square): Protective cleaning gloves with distinct beaded gauntlet cuff
    sub, u, v = zone_slice(ZONE_GLOVE)
    gl_pal = pal["accent"]
    sub[..., :3] = gl_pal["mid"]
    sub[..., 3] = 1.0

    hand_hi = (1.0 - smoothstep(0.08, 0.34, np.abs(u - 0.50))) * (1.0 - smoothstep(0.66, 0.72, v))
    hand_ao = (1.0 - smoothstep(0.04, 0.22, np.minimum(u, 1.0 - u))) * (1.0 - smoothstep(0.68, 0.74, v))
    blend_rgb(sub, hand_hi * 0.44, gl_pal["lit"])
    blend_rgb(sub, hand_ao * 0.42, gl_pal["shd"])

    # Subtle reinforced dipped-grip fingertips & palm pad (v in [0.00, 0.22])
    tip_grip = 1.0 - smoothstep(0.16, 0.24, v)
    blend_rgb(sub, tip_grip * 0.30, gl_pal["shd"])

    # Subtle knuckle crease across back of hand (v ~ 0.38)
    knuckle_l = (1.0 - smoothstep(0.008, 0.020, np.abs(v - 0.38))) * (1.0 - smoothstep(0.14, 0.36, np.abs(u - 0.50)))
    blend_rgb(sub, knuckle_l * 0.30, gl_pal["ink"])

    # Reinforced glove gauntlet cuff band (v >= 0.71): visually distinct even when trim == accent!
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
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.71))) * 0.88, cuff_ink)
    blend_rgb(sub, (1.0 - smoothstep(0.018, 0.036, np.abs(v - 0.90))) * 0.55, cuff_lit)
    blend_rgb(sub, (1.0 - smoothstep(0.010, 0.022, np.abs(v - 0.955))) * 0.82, cuff_ink)
    apply_soft_fabric_weave(sub, u, v, strength=0.010, weave_freq_u=75.0, weave_freq_v=75.0, fleece_mottle=0.007, seed=73)

    # 4. ZONE_BOTTOM (369 x 696 px PORTRAIT): Razor-sharp Cleaner trouser accent lower-hem band
    sub, u, v = zone_slice(ZONE_BOTTOM)
    tr_pal = pal["trousers"]
    hem_c = 0.090
    hem_hw = 0.022
    hem_band = 1.0 - smoothstep(hem_hw - 0.0020, hem_hw + 0.0020, np.abs(v - hem_c))
    blend_rgb(sub, hem_band, pal["accent"]["mid"])
    front_hi = (1.0 - smoothstep(0.04, 0.22, np.abs(u - 0.74))) * hem_band
    inner_ao = (1.0 - smoothstep(0.04, 0.24, np.minimum(u, 1.0 - u))) * hem_band
    blend_rgb(sub, front_hi * 0.40, pal["accent"]["lit"])
    blend_rgb(sub, inner_ao * 0.45, pal["accent"]["shd"])
    for vb in (hem_c - hem_hw, hem_c + hem_hw):
        blend_rgb(sub, (1.0 - smoothstep(0.0018, 0.0040, np.abs(v - vb))) * 0.82, tr_pal["ink"])

    # 5. SUBZONE_BELT_STRAP & SUBZONE_BELT_POUCH: Cleaner belt keeper loops & stitched pouch flap
    sub, u, v = zone_slice(SUBZONE_BELT_STRAP)
    belt_pal = pal["trousers"]
    for lu in (0.16, 0.34, 0.66, 0.84):
        lp = 1.0 - smoothstep(0.012, 0.018, np.abs(u - lu))
        blend_rgb(sub, lp * 0.75, belt_pal["shd"])
        lp_e = 1.0 - smoothstep(0.003, 0.006, np.abs(np.abs(u - lu) - 0.015))
        blend_rgb(sub, lp_e * 0.80, belt_pal["ink"])

    sub, u, v = zone_slice(SUBZONE_BELT_POUCH)
    pch_pal = pal["accent"]
    d_flap = _sd_box(u, v, 0.50, 0.76, 0.40, 0.18)
    blend_rgb(sub, (1.0 - smoothstep(0.006, 0.014, np.abs(d_flap))) * 0.72, pch_pal["ink"])
    blend_rgb(sub, (1.0 - smoothstep(0.02, 0.14, v)) * 0.35, pch_pal["shd"])


# -----------------------------------------------------------------------------
# Cleaner-Specific 3D Geometry Refinements (Continuous Over-Shoulder H-Harness)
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
    """Add seamless over-shoulder Harness bridges & Guangzhou 360-deg waist harness band.

    Relies directly on `staff_common.py`'s seamless unbroken `BaseSkin` rolled-sleeve arm,
    preserved 28-bone gloved hands + `GloveCuff`, smooth C1 untucked hip flare, analytical
    `DutyBelt` + 3D `DutyBuckle`, and spacious 40-seg `Cap`/`Visor` + 3D `HatEmblem`.
    """
    s = body.s

    # 1. Keep covered upper pelvis of BottomsWhole strictly inboard of the untucked trades TopWhole
    #    above z_hem so the female glute curve never pokes dark triangles below DutyBelt in back view!
    for v in bottoms_obj.data.vertices:
        if v.co.z > z_hem + 0.008 * s:
            t_in = min(1.0, (v.co.z - (z_hem + 0.008 * s)) / (0.036 * s))
            t_in = t_in * t_in * (3.0 - 2.0 * t_in)
            v.co.x *= 1.0 - 0.035 * t_in
            v.co.y *= 1.0 - 0.055 * t_in
    bottoms_obj.data.update()

    # 2. Extend the upper rim of GloveCuff_{Left,Right} +7 mm further up the distal forearm so
    #    every distal BaseSkin triangle mapped to ZONE_GLOVE stays 100% concealed inside the 3D cuff!
    for side in ("Left", "Right"):
        cuff_obj = next((o for o in outfit_col.objects if o.name.endswith(f"_GloveCuff_{side}")), None)
        if cuff_obj is None:
            continue
        p_el = bone_pos(arm, f"{side}Forearm")
        p_wr = bone_pos(arm, f"{side}Wrist")
        tang = (p_wr - p_el).normalized()
        for v in cuff_obj.data.vertices:
            along = (v.co - p_wr).dot(tang)
            if along < -0.022 * s:
                t_up = min(1.0, (-0.022 * s - along) / (0.014 * s))
                v.co -= tang * (0.0075 * s * t_up)
        cuff_obj.data.update()

    if spec.has_harness:
        sh_z = body.sh_z
        w_chest = lambda _co: {"Chest": 1.0}
        # Seat Guangzhou's reflective waist harness strap cleanly above DutyBelt's top rim!
        z_h_belt = body.hips_z + 0.042 * s
        if spec.cut != "HighVisibility" and not spec.has_reflective:
            for obj in list(outfit_col.objects):
                if "_Harness_" in obj.name and ("_Front" in obj.name or "_Back" in obj.name):
                    z_floor = z_h_belt - 0.006 * s
                    for v in obj.data.vertices:
                        if v.co.z < z_floor:
                            v.co.z = z_floor
                    obj.data.update()

        for sgn, tag in ((1.0, "L"), (-1.0, "R")):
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

        # Crisp horizontal 360-deg waist reflective strap on Guangzhou Harness (classic H-harness)
        if spec.cut != "HighVisibility" and not spec.has_reflective:
            hb_h = 0.026 * s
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
