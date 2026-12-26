"""Headless JSON audit of a Blender 5.3 train part .blend file."""

import argparse
import os
import sys
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    CAR_GAP,
    DOOR_NAME_RE,
    EXPORT_COLLECTIONS,
    PANTOGRAPH_CONTACT_Z,
    PANTOGRAPH_MOUNT_Z,
    STOCK_SPECS,
    canonical_doorways,
    emit_json,
    parse_script_args,
    triangle_count,
    world_bounds,
)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", default="")
    args = parser.parse_args(parse_script_args())
    if args.blend:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(args.blend))

    scene = bpy.context.scene
    part_id = str(scene.get("metro_train_id", ""))
    slug = str(scene.get("metro_train_slug", ""))
    kind = str(scene.get("metro_train_kind", ""))
    stock = str(scene.get("metro_train_stock", "")) or None
    lamp = str(scene.get("metro_train_lamp", "")) or None

    export_meshes = []
    col_stats = {}
    for col_name in EXPORT_COLLECTIONS:
        col = bpy.data.collections.get(col_name)
        if not col:
            continue
        objs = [o for o in col.all_objects if o.type == "MESH"]
        export_meshes.extend(objs)
        col_stats[col_name] = {
            "meshes": len(objs),
            "triangles": triangle_count(objs),
        }

    # Deduplicate in case an object lives in two collections
    seen = set()
    uniq_meshes = []
    for o in export_meshes:
        if o.name not in seen:
            seen.add(o.name)
            uniq_meshes.append(o)

    mn, mx = world_bounds(uniq_meshes)
    size = [round(mx[i] - mn[i], 5) for i in range(3)]

    doors = sorted([o for o in uniq_meshes if DOOR_NAME_RE.search(o.name)], key=lambda o: o.name)
    doors_plus = [o for o in doors if int(o.get("metro_side", 1 if o.location.y >= 0 else -1)) > 0]
    doors_minus = [o for o in doors if int(o.get("metro_side", 1 if o.location.y >= 0 else -1)) < 0]

    mat_names = sorted({m.name for o in uniq_meshes for m in o.data.materials if m})
    warnings = []

    if kind in ("cab", "mid") and stock in STOCK_SPECS:
        spec = STOCK_SPECS[stock]
        expected_doorways = canonical_doorways(stock, kind)
        expected_leaves_per_bank = sum(1 if is_single else 2 for (_, _, is_single) in expected_doorways)
        if len(doors_plus) != expected_leaves_per_bank:
            warnings.append(f"DoorsPlus count {len(doors_plus)} != expected {expected_leaves_per_bank}")
        if len(doors_minus) != expected_leaves_per_bank:
            warnings.append(f"DoorsMinus count {len(doors_minus)} != expected {expected_leaves_per_bank}")
        if "lineLivery" not in mat_names:
            warnings.append("Missing required material slot: lineLivery")
        if stock == "B" and kind == "cab" and "bCabAccent" not in mat_names:
            warnings.append("Missing required Type B cab material slot: bCabAccent")
        if kind == "cab" and lamp == "head" and "headlight" not in mat_names:
            warnings.append("Missing required cab-lead material slot: headlight")
        if kind == "cab" and lamp == "tail" and "taillight" not in mat_names:
            warnings.append("Missing required cab-trail material slot: taillight")

    if kind == "pantograph":
        if abs(mx[2] - PANTOGRAPH_CONTACT_Z) > 0.05:
            warnings.append(f"Pantograph top Z {mx[2]:.3f} differs from PANTOGRAPH_CONTACT_Z {PANTOGRAPH_CONTACT_Z}")

    emit_json({
        "ok": len(warnings) == 0,
        "id": part_id,
        "slug": slug,
        "kind": kind,
        "stock": stock,
        "lamp": lamp,
        "meshes": len(uniq_meshes),
        "triangles": triangle_count(uniq_meshes),
        "boundsMin": mn,
        "boundsMax": mx,
        "size": size,
        "doors": {
            "total": len(doors),
            "plus": len(doors_plus),
            "minus": len(doors_minus),
        },
        "collections": col_stats,
        "materials": mat_names,
        "warnings": warnings,
    })


if __name__ == "__main__":
    main()
