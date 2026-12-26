"""Fix all legacy procedural coplanar Z-fighting seams across Blender 5.3 train .blend files.

Fixes applied (idempotently, recorded via scene['metro_seams_fixed_v1'] = True):
  1. *-driver-cab-partition: inset outer shell contour 28 mm inside cab-shell/d-cab-shell
     so the interior partition wall never pokes through the exterior fuselage or roof.
  2. cabin-floor & cabin-aisle-floor: trim ends 20 mm / 4 mm inside car-end-bulkhead outer face
     so the dark floor slab never Z-fights across the exterior end bulkhead.
  3. car-end-bulkhead: inset outer side/roof rim 5 mm inside car-side-skin/car-roof so the
     80 mm bulkhead rim never Z-fights along the car corner.
  4. driver-cab-lining: pull nose/outer shell 6 mm inward so interior lining never pokes through cab-shell.
  5. Exterior lineLivery / gold trim overlays: push cleanly +4 mm outward from bodyside skin
     to eliminate 1 mm sawtooth Z-fighting along curved side panels.
"""

import argparse
import os
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CAR_GAP, STOCK_SPECS, emit_json, parse_script_args


def inset_outer_contour_yz(obj, inset_m, doorway_y_half, doorway_z_min, doorway_z_max, center_z=1.70):
    """Inset outer perimeter vertices of an X-aligned partition/bulkhead toward (y=0, z=center_z)."""
    me = obj.data
    wm = obj.matrix_world
    wm_inv = wm.inverted()
    moved = 0
    for v in me.vertices:
        p = wm @ v.co
        # Leave central interior doorway cutout untouched
        if abs(p.y) < doorway_y_half and doorway_z_min < p.z < doorway_z_max:
            continue
        vec = Vector((0.0, p.y, p.z - center_z))
        length = vec.length
        if length < 0.05:
            continue
        shrink = min(inset_m, length * 0.25)
        p.y -= (vec.y / length) * shrink
        p.z -= (vec.z / length) * shrink
        v.co = wm_inv @ p
        moved += 1
    me.update()
    return moved


def fix_blend(blend_path):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    scene = bpy.context.scene
    stock = str(scene.get("metro_train_stock", "")).upper()
    kind = str(scene.get("metro_train_kind", ""))
    lamp = str(scene.get("metro_train_lamp", ""))

    if stock not in STOCK_SPECS or kind not in ("cab", "mid"):
        return {"ok": True, "skipped": True, "blend": blend_path}

    if scene.get("metro_seams_fixed_v1"):
        return {"ok": True, "alreadyFixed": True, "blend": blend_path}

    spec = STOCK_SPECS[stock]
    body_half = (spec["length"] - CAR_GAP) * 0.5
    stats = {
        "partitionVerts": 0,
        "bulkheadVerts": 0,
        "floorVerts": 0,
        "liveryVerts": 0,
        "liningVerts": 0,
    }

    # Detect which X ends have a car-end-bulkhead
    bulkhead_ends = []
    for o in bpy.data.objects:
        if o.type == "MESH" and "car-end-bulkhead" in o.name.lower():
            pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
            cx = 0.5 * (min(p.x for p in pts) + max(p.x for p in pts))
            bulkhead_ends.append(-1 if cx < 0 else 1)

    for o in bpy.data.objects:
        if o.type != "MESH" or not o.data:
            continue
        name = o.name.lower()
        mats = {m.name for m in o.data.materials if m}
        wm = o.matrix_world
        wm_inv = wm.inverted()

        # 1. Interior driver-cab partition wall -> inset 28 mm inside outer shell
        if "driver-cab-partition" in name:
            stats["partitionVerts"] += inset_outer_contour_yz(
                o, inset_m=0.028, doorway_y_half=0.52, doorway_z_min=0.58, doorway_z_max=2.35, center_z=1.72
            )

        # 2. Car end bulkhead outer side/roof rim -> inset 5 mm so outer skin wraps cleanly
        elif "car-end-bulkhead" in name:
            stats["bulkheadVerts"] += inset_outer_contour_yz(
                o, inset_m=0.005, doorway_y_half=0.72, doorway_z_min=0.56, doorway_z_max=2.45, center_z=1.72
            )

        # 3. cabin-floor & cabin-aisle-floor -> trim inside outer bulkhead face
        elif name in ("cabin-floor", "cabin-aisle-floor") or name.startswith(("cabin-floor.", "cabin-aisle-floor.")):
            trim = 0.022 if "aisle" not in name else 0.006
            me = o.data
            for v in me.vertices:
                p = wm @ v.co
                changed = False
                if -1 in bulkhead_ends and p.x < -body_half + trim:
                    p.x = -body_half + trim
                    changed = True
                if 1 in bulkhead_ends and p.x > body_half - trim:
                    p.x = body_half - trim
                    changed = True
                if changed:
                    v.co = wm_inv @ p
                    stats["floorVerts"] += 1
            me.update()

        # 4. driver-cab-lining -> inset slightly inward from cab nose tip & sides
        elif "driver-cab-lining" in name:
            nose_sign = -1.0 if lamp == "tail" else 1.0
            me = o.data
            for v in me.vertices:
                p = wm @ v.co
                # Pull outer nose tip back 8 mm so lining never pokes out of nose
                p.x -= nose_sign * 0.008
                v.co = wm_inv @ p
                stats["liningVerts"] += 1
            me.update()

        # 5. Exterior side livery & gold trim bands -> push cleanly +4 mm proud of curved bodyside
        elif (
            ("car-side-skin" in name and "lineLivery" in mats)
            or name.startswith(("d-car-livery", "d-car-gold-line", "d-cab-side-livery-sweep", "d-cab-side-gold-sweep"))
        ):
            offset = 0.0045 if "lineLivery" in mats else 0.0035
            me = o.data
            for v in me.vertices:
                p = wm @ v.co
                if abs(p.y) > 0.2:
                    p.y += (1.0 if p.y > 0 else -1.0) * offset
                    v.co = wm_inv @ p
                    stats["liveryVerts"] += 1
            me.update()

        # 6. Type D streamlined nose livery & gold trim -> clean normal offset stack
        elif name.startswith(("d-cab-livery", "d-cab-gold-trim")):
            offset = 0.0045 if "livery" in name else 0.0022
            me = o.data
            me.calc_normals() if hasattr(me, "calc_normals") else None
            rot3 = wm.to_3x3()
            for v in me.vertices:
                n_w = (rot3 @ v.normal).normalized()
                p = wm @ v.co + n_w * offset
                v.co = wm_inv @ p
                stats["liveryVerts"] += 1
            me.update()

    scene["metro_seams_fixed_v1"] = True
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    return {"ok": True, "blend": os.path.basename(blend_path), "stock": stock, "kind": kind, "stats": stats}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blends", nargs="+", required=True)
    args = parser.parse_args(parse_script_args())
    results = [fix_blend(b) for b in args.blends]
    emit_json({"ok": True, "count": len(results), "results": results})


if __name__ == "__main__":
    main()
