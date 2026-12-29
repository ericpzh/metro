"""Author the canonical shared Blender 5.3 third-rail collector shoe (集电靴) model.

Outputs `blender/trains/shared/collector-shoe.blend` in upright Z-up metres:
  - Centered at X = 0 (bogie centreline) so a single shared GLB drops onto any powered
    bogie across all five stock classes (A, B, C, D, L), all of which share the exact
    same bogie side-frame (|Y| = 1.030 m, Z = [-0.185, 0.154]) and rail head (-0.670 m).
  - Paired on both sides (+Y and -Y) strictly between the twin vertical bogie dampers
    (|X| <= 0.155 m vs damper eyes at |X| = 0.164 m) and beneath the centre lateral
    bump-stop snubber (Z <= +0.025 m vs snubber bottom +0.037 m).
  - Ramped dark-graphite / cast-iron contact slipper (`滑板`) bottom sits at Z = -0.655 m
    (flush on top of the in-game third rail `0.62 + 0.045 - 0.94 - 0.38 = -0.655 m`) and
    spans |Y| = [1.02, 1.21] m (riding cleanly on the conductor bar at |Y| = 1.05 m while
    clearing the yellow protective cover at Z = -0.545 m and Type C's 1.30 m envelope).

Usage:
  blender --background --factory-startup --python tools/blender-trains/py/build_collector_shoe.py -- --save
"""

import argparse
import math
import os
import sys
import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    EXPORT_COLLECTIONS,
    add_empty,
    emit_json,
    ensure_collection,
    parse_script_args,
    triangle_count,
    world_bounds,
)
from upgrade_train_models import (
    add_box_to_bm,
    add_bridged_rings,
    add_cylinder_to_bm,
    create_mesh_object,
    ensure_pbr_mat,
    ensure_upgrade_materials,
    harness,
    turned_part,
)


def _add_helical_spring(bm, x, y, z0, z1, coil_r, wire_r, turns, mat_idx, segs_per_turn=14, tube_segs=8):
    """Build a crisp 3D helical coil spring along +Z from z0 to z1."""
    total_steps = turns * segs_per_turn
    pts = []
    for i in range(total_steps + 1):
        t = i / total_steps
        ang = t * math.tau * turns
        # Pull first & last half-turn gently inward toward end hook axis
        r = coil_r
        pts.append((x + r * math.cos(ang), y + r * math.sin(ang), z0 + (z1 - z0) * t))
    harness(bm, pts, wire_r, mat_idx, round_bends=False, segs=tube_segs)


def build_collector_shoe_scene():
    # Start from a completely clean factory scene.
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "Scene"
    scene["metro_train_id"] = "TrainCollectorShoe"
    scene["metro_train_slug"] = "collector-shoe"
    scene["metro_train_kind"] = "collector-shoe"
    scene["metro_train_stock"] = ""
    scene["metro_train_lamp"] = ""
    scene["metro_train_file"] = "collector-shoe.glb"
    scene["metro_train_source"] = "blender"

    for col_name in list(EXPORT_COLLECTIONS) + ["Hardpoints", "StudioRig"]:
        ensure_collection(col_name)

    # Author only the materials actually used by the collector shoe (exact canonical PBR values).
    mats = {
        "cabConsoleSlate": ensure_pbr_mat("cabConsoleSlate", (0.11, 0.13, 0.16, 1.0), 0.42, 0.15),
        "darkSteel": ensure_pbr_mat("darkSteel", (0.045, 0.056, 0.072, 1.0), 0.55, 0.40),
        "trainDark": ensure_pbr_mat("trainDark", (0.017, 0.020, 0.027, 1.0), 0.45, 0.30),
        "doorSatin": ensure_pbr_mat("doorSatin", (0.49, 0.53, 0.56, 1.0), 0.32, 0.70),
        "cabSafetyYellow": ensure_pbr_mat("cabSafetyYellow", (0.94, 0.74, 0.04, 1.0), 0.32, 0.05),
        "steel": ensure_pbr_mat("steel", (0.474, 0.509, 0.552, 1.0), 0.23, 0.93),
        "rubber": ensure_pbr_mat("rubber", (0.014, 0.015, 0.018, 1.0), 0.78, 0.02),
        "cabEmergencyRed": ensure_pbr_mat("cabEmergencyRed", (0.82, 0.05, 0.04, 1.0), 0.28, 0.05),
    }
    # Warm satin cast brass/bronze for the T-shaped current-collecting swing arm & shoe holder (Images 1 & 2).
    brass_mat = ensure_pbr_mat("collectorBrass", (0.58, 0.44, 0.16, 1.0), 0.34, 0.82)
    graphite_mat = ensure_pbr_mat("collectorGraphite", (0.045, 0.048, 0.055, 1.0), 0.36, 0.55)
    body_mats = [
        mats["cabConsoleSlate"],  # 0: dark grey fiberglass insulated base (绝缘底座)
        mats["darkSteel"],        # 1: structural steel / mounting bosses
        mats["trainDark"],        # 2: dark recesses / shadow faces
        mats["doorSatin"],        # 3: satin cast steel yoke / cylinder / pillow blocks
        brass_mat,                # 4: brass/bronze T-shaped swing arm & holder (T型摆臂)
        graphite_mat,             # 5: beveled dark cast-iron/graphite contact slipper (滑板)
        mats["cabSafetyYellow"],  # 6: high-voltage warning triangle (Image 3)
        mats["steel"],            # 7: bright stainless pivot axle / springs / bolts
        mats["rubber"],           # 8: black HV shunt cable / hose / dust boot
        mats["cabEmergencyRed"],  # 9: red insulating terminal boot / label accent (Image 1)
    ]
    slate, dark, black, satin, brass, graphite, yellow, steel, rubber, red = range(10)

    bogie_col = ensure_collection("BogiesUnderframe")
    bm_body = bmesh.new()
    bm_detail = bmesh.new()

    for side in (-1.0, 1.0):
        # Right-handed side-local helper (det = +1 on both +Y and -Y):
        #   +lx = along track (sign = side so winding is identical on both sides),
        #   ly  = outward distance from track centreline (1.030 = bogie side-frame outer face),
        #   lz  = train-local Z (-0.670 = running rail head, -0.655 = third rail top)
        def pt(lx, ly, lz):
            return (side * lx, side * ly, lz)

        def sbox(bm, lx, ly, lz, sx, sy, sz, mat, bevel=0.0, rot=(0.0, 0.0, 0.0)):
            r = (side * rot[0], rot[1], rot[2])
            add_box_to_bm(bm, pt(lx, ly, lz), (sx, sy, sz), mat, r, bevel=bevel, bevel_segs=1 if bevel > 0 else None)

        # ==================================================================
        # 1. CORE COLLECTOR SHOE BODY (High / Balanced / Low, protected)
        # ==================================================================

        # (a) Heavy dark-grey fiberglass insulated mounting base (绝缘底座) bolted to bogie side-frame.
        #     Strictly inside |lx| <= 0.148 (clears damper clevises at 0.164) and z <= +0.024 (clears bump-stop at +0.037).
        # Rear mounting plate seated flush against bogie side-frame outer wall (ly = 1.024..1.056)
        sbox(bm_body, 0.0, 1.042, -0.105, 0.292, 0.036, 0.252, dark, bevel=0.004)
        # Main stepped composite insulator housing block (ly = 1.056..1.112)
        sbox(bm_body, 0.0, 1.084, -0.115, 0.256, 0.056, 0.220, slate, bevel=0.006)
        # Prominent horizontal stepped insulator drip skirt / flange ledge (Image 5!) — stops cleanly behind cylinder
        sbox(bm_body, 0.0, 1.080, -0.232, 0.278, 0.060, 0.026, dark, bevel=0.004)
        # Lower insulated carrier drop leg extending down to the pivot bearing axle (z = -0.24..-0.475)
        sbox(bm_body, 0.0, 1.062, -0.360, 0.214, 0.068, 0.246, slate, bevel=0.005)
        # Vertical reinforcing side cheeks along the drop leg
        for sx in (-1.0, 1.0):
            sbox(bm_body, sx * 0.108, 1.080, -0.358, 0.022, 0.072, 0.242, dark, bevel=0.003)

        # Yellow high-voltage warning triangle plaque on outer face of insulated base (Image 3!)
        sbox(bm_body, 0.0, 1.114, -0.058, 0.076, 0.004, 0.068, yellow, bevel=0.001)
        for depth, sz, mat in ((1.117, 0.024, black), (1.118, 0.019, yellow)):
            verts = [bm_body.verts.new(pt(u * sz, depth, -0.062 + v * sz))
                     for u, v in ((-1.0, -0.65), (1.0, -0.65), (0.0, 1.05))]
            bm_body.faces.new(verts if side < 0 else verts[::-1]).material_index = mat
        # Small black lightning bolt inside the yellow triangle
        bolt = [(0.002, 0.011), (-0.007, -0.001), (-0.001, -0.001),
                (-0.003, -0.011), (0.007, 0.002), (0.001, 0.002)]
        bverts = [bm_body.verts.new(pt(u, 1.1195, -0.062 + v)) for u, v in bolt]
        bm_body.faces.new(bverts if side < 0 else bverts[::-1]).material_index = black

        # (b) Horizontal pivot axle (转轴) & pillow bearing blocks at z = -0.478
        add_cylinder_to_bm(bm_body, pt(-0.132, 1.078, -0.478), pt(0.132, 1.078, -0.478), 0.017, steel, 14)
        for sx in (-1.0, 1.0):
            sbox(bm_body, sx * 0.104, 1.078, -0.478, 0.036, 0.058, 0.054, satin, bevel=0.004)
        # Central cast-steel pivot clevis yoke linking springs & swing arm
        sbox(bm_body, 0.0, 1.096, -0.468, 0.205, 0.036, 0.028, satin, bevel=0.003)

        # (c) Brass/bronze T-shaped swing arm (T型摆臂 / 受流支撑臂, Images 1, 2, 5!)
        #     Angled cleanly from the pivot axle (ly=1.078, lz=-0.478) down & outward to the shoe cradle (ly=1.132, lz=-0.618).
        arm_p0 = Vector(pt(0.0, 1.078, -0.478))
        arm_p1 = Vector(pt(0.0, 1.124, -0.616))
        arm_mid = 0.5 * (arm_p0 + arm_p1)
        arm_vec = arm_p1 - arm_p0
        arm_len = arm_vec.length
        # Tilt angle around local X axis
        tilt_x = math.atan2(side * (1.124 - 1.078), -0.478 - (-0.616))
        # Main central brass arm blade + twin side reinforcement flanges
        add_box_to_bm(bm_body, arm_mid, (0.088, 0.026, arm_len + 0.015), brass, (tilt_x, 0.0, 0.0), bevel=0.003, bevel_segs=1)
        for sx in (-1.0, 1.0):
            flange_mid = arm_mid + Vector((sx * 0.044, 0.0, 0.0))
            add_box_to_bm(bm_body, flange_mid, (0.014, 0.042, arm_len * 0.88), brass, (tilt_x, 0.0, 0.0), bevel=0.002, bevel_segs=1)
        # Pivot boss collar at top of brass arm
        sbox(bm_body, 0.0, 1.084, -0.478, 0.118, 0.052, 0.046, brass, bevel=0.004)
        # Transverse brass T-bar shoe cradle sitting directly on top of the contact slipper (z = -0.625..-0.608)
        sbox(bm_body, 0.0, 1.124, -0.616, 0.335, 0.142, 0.018, brass, bevel=0.003)

        # (d) Ramped beveled dark-graphite / forged-iron contact slipper (滑板, Images 1, 3, 4, 5!)
        #     Bottom contact face at Z = -0.655 m (flush on top of the in-game third rail!).
        #     Spans lx = [-0.230, +0.230] (46 cm long) with crisp 32-deg ski-tip entry/exit ramps,
        #     and ly = [1.022, 1.216] (19.4 cm wide, centered over third rail at 1.05..1.12 m).
        # Build clean watertight beveled slipper extruded across Y!
        z_bot = -0.655
        z_top = -0.624
        z_ramp = -0.635
        xz_shoe = [
            (-0.175, z_bot),   # flat bottom contact zone start
            (0.175, z_bot),    # flat bottom contact zone end
            (0.230, z_ramp),   # +X ski ramp tip bottom
            (0.230, z_top),    # +X top end
            (-0.230, z_top),   # -X top end
            (-0.230, z_ramp),  # -X ski ramp tip bottom
        ]
        y_in, y_out = 1.022, 1.216
        y_bev = 0.012
        def shoe_ring(y_val, x_shrink=0.0, z_shrink=0.0):
            return [
                bm_body.verts.new(pt(
                    x - math.copysign(x_shrink, x) if abs(x) > 0.01 else x,
                    y_val,
                    z + (z_shrink if z == z_bot else (-z_shrink if z == z_top else 0.0)),
                ))
                for x, z in xz_shoe
            ]
        sr0 = shoe_ring(y_in, 0.008, 0.004)
        sr1 = shoe_ring(y_in + y_bev, 0.0, 0.0)
        sr2 = shoe_ring(y_out - y_bev, 0.0, 0.0)
        sr3 = shoe_ring(y_out, 0.008, 0.004)
        add_bridged_rings(bm_body, sr0, sr1, graphite)
        add_bridged_rings(bm_body, sr1, sr2, graphite)
        add_bridged_rings(bm_body, sr2, sr3, graphite)
        bm_body.faces.new(list(reversed(sr0))).material_index = graphite
        bm_body.faces.new(sr3).material_index = graphite

        # ==================================================================
        # 2. FINE COLLECTOR SHOE MECHANICS (High / Balanced)
        # ==================================================================

        # (a) Four recessed circular elastomeric mounting bushings + hex bolts on base corners (Image 1)
        for sx in (-1.0, 1.0):
            for sz in (-0.024, -0.188):
                turned_part(bm_detail, pt(sx * 0.104, 1.110, sz), (0.0, side, 0.0),
                            [(0.0, 0.017), (0.012, 0.017), (0.016, 0.013)], dark, 12)
                turned_part(bm_detail, pt(sx * 0.104, 1.122, sz), (0.0, side, 0.0),
                            [(0.0, 0.009), (0.012, 0.009)], steel, 6)

        # (b) Central vertical pneumatic / retraction cylinder with clamp collars & rubber bellows boot (Image 1!)
        turned_part(bm_detail, pt(0.0, 1.132, -0.345), (0.0, 0.0, 1.0),
                    [(0.0, 0.018), (0.014, 0.027), (0.024, 0.020), (0.036, 0.027), (0.048, 0.022)],
                    rubber, 14)
        turned_part(bm_detail, pt(0.0, 1.132, -0.298), (0.0, 0.0, 1.0),
                    [(0.0, 0.028), (0.024, 0.028), (0.026, 0.026), (0.145, 0.026), (0.147, 0.028), (0.172, 0.028)],
                    satin, 16)
        for cz in (-0.286, -0.212, -0.138):
            sbox(bm_detail, 0.0, 1.130, cz, 0.066, 0.056, 0.022, black, bevel=0.003)
        # Pushrod connecting cylinder down to central swing-arm clevis
        add_cylinder_to_bm(bm_detail, pt(0.0, 1.120, -0.468), pt(0.0, 1.132, -0.340), 0.011, steel, 10)

        # (c) Twin vertical helical steel tension springs (拉伸弹簧, Image 1 & Image 5!)
        for sx in (-1.0, 1.0):
            _add_helical_spring(bm_detail, side * (sx * 0.074), side * 1.118, -0.462, -0.252,
                                coil_r=0.017, wire_r=0.0042, turns=9, mat_idx=steel, segs_per_turn=8, tube_segs=5)
            # Upper & lower spring anchor clevises
            turned_part(bm_detail, pt(sx * 0.074, 1.118, -0.244), (0.0, 0.0, 1.0),
                        [(0.0, 0.016), (0.018, 0.016)], dark, 10)
            turned_part(bm_detail, pt(sx * 0.074, 1.118, -0.478), (0.0, 0.0, 1.0),
                        [(0.0, 0.015), (0.018, 0.015)], dark, 10)

        # (d) Side indicator / manual lift linkage rod + red insulated high-voltage cable boot (Image 1)
        add_cylinder_to_bm(bm_detail, pt(0.104, 1.126, -0.465), pt(0.104, 1.126, -0.135), 0.006, steel, 8)
        sbox(bm_detail, 0.068, 1.095, -0.502, 0.044, 0.036, 0.030, red, bevel=0.004)
        # Red/black technical placard on upper right mounting ear (Image 1)
        sbox(bm_detail, 0.122, 1.084, -0.095, 0.036, 0.004, 0.026, black)
        sbox(bm_detail, 0.110, 1.087, -0.095, 0.007, 0.003, 0.020, red)

        # (e) Curved flexible high-voltage shunt cable + pneumatic hose looping into bogie frame (Image 1)
        harness(bm_detail, [
            pt(-0.088, 1.045, 0.015),
            pt(-0.112, 1.135, -0.065),
            pt(-0.108, 1.158, -0.175),
            pt(-0.078, 1.155, -0.265),
            pt(-0.032, 1.128, -0.280),
        ], 0.011, rubber, round_bends=True, segs=8)
        harness(bm_detail, [
            pt(0.068, 1.092, -0.502),
            pt(0.125, 1.052, -0.510),
            pt(0.155, 0.990, -0.465),
            pt(0.145, 0.955, -0.350),
        ], 0.013, rubber, round_bends=True, segs=8)

    create_mesh_object("collector-shoe-body", bm_body, body_mats, bogie_col, smooth_angle=35.0)
    create_mesh_object("collector-shoe-details", bm_detail, body_mats, bogie_col, lod_min="balanced", smooth_angle=35.0)

    # Non-exported reference hardpoints for visual snap checks in Blender.
    hp_col = ensure_collection("Hardpoints")
    add_empty(hp_col, "Ref_BogieCentre_X0", (0.0, 0.0, 0.0))
    add_empty(hp_col, "Ref_ThirdRailTop_PlusY", (0.0, 1.05, -0.655))
    add_empty(hp_col, "Ref_ThirdRailTop_MinusY", (0.0, -1.05, -0.655))
    add_empty(hp_col, "Ref_RunningRailHead_Z", (0.0, 0.7525, -0.670))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=os.path.join("blender", "trains", "shared", "collector-shoe.blend"))
    parser.add_argument("--save", action="store_true")
    args = parser.parse_args(parse_script_args())

    build_collector_shoe_scene()

    if args.save:
        out_path = os.path.abspath(args.out)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=out_path, compress=True)

    all_meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    mn, mx = world_bounds(all_meshes)
    emit_json({
        "ok": True,
        "slug": "collector-shoe",
        "out": os.path.abspath(args.out),
        "meshes": len(all_meshes),
        "triangles": triangle_count(all_meshes),
        "boundsMin": [round(v, 4) for v in mn],
        "boundsMax": [round(v, 4) for v in mx],
    })


if __name__ == "__main__":
    main()
