"""Import a promoted Unity train GLB into a clean, upright Blender 5.3 Z-up .blend source file."""

import argparse
import json
import os
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    DOOR_NAME_RE,
    DOOR_PLUG_TRAVEL,
    EXPORT_COLLECTIONS,
    STOCK_SPECS,
    build_hardpoint_guides,
    canonical_doorways,
    classify_object_collection,
    emit_json,
    ensure_collection,
    move_to_collection,
    parse_script_args,
    setup_studio_rig,
    triangle_count,
    world_bounds,
)


def extract_door_action_meta():
    """Read imported OpenPlus/OpenMinus actions to preserve exact plug/slide travel on each door leaf."""
    meta = {}
    for act in bpy.data.actions:
        if act.name not in ("OpenPlus", "OpenMinus"):
            continue
        side = 1 if act.name == "OpenPlus" else -1
        if not hasattr(act, "layers") or not act.layers:
            continue
        strip = act.layers[0].strips[0]
        for slot in act.slots:
            cb = strip.channelbag(slot)
            if not cb:
                continue
            # Slot name_display usually matches object name
            obj_name = slot.name_display
            fcurves = {fc.array_index: fc for fc in cb.fcurves if fc.data_path == "location"}
            if 0 not in fcurves:
                continue
            pts_x = [(k.co[0], k.co[1]) for k in fcurves[0].keyframe_points]
            if len(pts_x) >= 2:
                dx = pts_x[-1][1] - pts_x[0][1]
                if abs(dx) > 1e-4:
                    # glTF's up-axis conversion can put the lateral stroke on
                    # either Y or Z. Preserve D's 90 mm stroke on migration.
                    lateral = [abs(fc.keyframe_points[-1].co.y - fc.keyframe_points[0].co.y)
                               for axis, fc in fcurves.items() if axis and len(fc.keyframe_points) >= 2]
                    meta[obj_name] = {
                        "side": side,
                        "open_sign": 1.0 if dx > 0 else -1.0,
                        "travel": round(abs(dx), 5),
                        "plug_travel": round(max(lateral, default=0), 5) or DOOR_PLUG_TRAVEL,
                    }
    return meta


def bake_to_clean_zup():
    """Remove glTF root -90° X wrapper and bake every mesh cleanly into upright Blender Z-up space."""
    bpy.context.view_layer.update()
    # Snapshot world matrices before unparenting
    world_mats = {o.name: o.matrix_world.copy() for o in bpy.data.objects}

    # Unparent all mesh objects and remove empty wrapper nodes
    empties = []
    meshes = []
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            meshes.append(o)
        elif o.type == "EMPTY":
            empties.append(o)

    for o in meshes:
        wm = world_mats[o.name]
        o.parent = None
        # Clear animation data (export_part.py regenerates OpenPlus/OpenMinus cleanly from door metadata)
        if o.animation_data:
            o.animation_data_clear()
        if DOOR_NAME_RE.search(o.name):
            # Keep door leaf origin at its world translation (so door animation stays pure translation)
            # and bake any rotation/scale into its mesh vertices!
            loc, rot, scale = wm.decompose()
            rot_scale = rot.to_matrix().to_4x4() @ Matrix.Diagonal((scale.x, scale.y, scale.z, 1.0))
            if rot_scale != Matrix.Identity(4):
                o.data = o.data.copy()
                o.data.transform(rot_scale)
                o.data.update()
            o.location = loc
            o.rotation_mode = "XYZ"
            o.rotation_euler = (0.0, 0.0, 0.0)
            o.scale = (1.0, 1.0, 1.0)
        else:
            # Keep non-door object origin at its world position, bake rotation/scale into mesh
            loc, rot, scale = wm.decompose()
            rot_scale = rot.to_matrix().to_4x4() @ Matrix.Diagonal((scale.x, scale.y, scale.z, 1.0))
            if rot_scale != Matrix.Identity(4):
                o.data = o.data.copy()
                o.data.transform(rot_scale)
                o.data.update()
            o.location = loc
            o.rotation_mode = "XYZ"
            o.rotation_euler = (0.0, 0.0, 0.0)
            o.scale = (1.0, 1.0, 1.0)

    for e in empties:
        bpy.data.objects.remove(e, do_unlink=True)

    # Remove old actions (will be generated deterministically on export)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)

    bpy.context.view_layer.update()
    return meshes


def infer_missing_door_meta(door_objs, stock_cls, kind, lamp, action_meta):
    """Ensure every door leaf carries metro_side, metro_open_sign, metro_travel, metro_plug_travel."""
    doorways = canonical_doorways(stock_cls, kind)
    flip_x = -1.0 if (kind == "cab" and lamp == "tail" and stock_cls == "D") else 1.0
    centres = [(flip_x * cx, dw, is_single) for (cx, dw, is_single) in doorways]

    for o in door_objs:
        am = action_meta.get(o.name)
        side = am["side"] if am else (1 if o.location.y >= 0.0 else -1)
        if am:
            open_sign = am["open_sign"]
            travel = am["travel"]
            plug = am["plug_travel"]
        elif centres:
            nearest = min(centres, key=lambda c: abs(c[0] - o.location.x))
            cx, dw, is_single = nearest
            if is_single:
                # Single D end door slides away from the cab nose
                open_sign = -1.0 if lamp != "tail" else 1.0
                travel = dw
            else:
                open_sign = 1.0 if o.location.x >= cx else -1.0
                travel = dw * 0.5
            plug = DOOR_PLUG_TRAVEL
        else:
            open_sign = 1.0
            travel = 0.7
            plug = DOOR_PLUG_TRAVEL

        o["metro_door"] = True
        o["metro_side"] = int(side)
        o["metro_open_sign"] = float(open_sign)
        o["metro_travel"] = float(travel)
        o["metro_plug_travel"] = float(plug)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--id", required=True)
    parser.add_argument("--slug", required=True)
    parser.add_argument("--kind", required=True)
    parser.add_argument("--stock", default="")
    parser.add_argument("--lamp", default="")
    args = parser.parse_args(parse_script_args())

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.glb))

    action_meta = extract_door_action_meta()
    # Frame 1 has already started plugging out. Bake the actual closed pose.
    bpy.context.scene.frame_set(0)
    meshes = bake_to_clean_zup()

    # Create logical collections
    cols = {name: ensure_collection(name) for name in EXPORT_COLLECTIONS}
    door_objs = []
    for o in meshes:
        col_name = classify_object_collection(o)
        move_to_collection(o, cols[col_name])
        if DOOR_NAME_RE.search(o.name):
            door_objs.append(o)

    stock_cls = args.stock.upper() if args.stock else None
    lamp = args.lamp if args.lamp else None

    if door_objs:
        infer_missing_door_meta(door_objs, stock_cls, args.kind, lamp, action_meta)

    # Remove empty export collections only if you want, or keep all 7 so artists have ready slots!
    # Keeping all 7 makes Blender Outliner consistent across every car part.
    build_hardpoint_guides(stock_cls, args.kind, lamp)
    mn, mx = world_bounds(meshes)
    setup_studio_rig(mn, mx)

    # Store authoritative metadata on Scene
    scene = bpy.context.scene
    scene["metro_train_id"] = args.id
    scene["metro_train_slug"] = args.slug
    scene["metro_train_kind"] = args.kind
    scene["metro_train_stock"] = stock_cls or ""
    scene["metro_train_lamp"] = lamp or ""
    scene["metro_train_file"] = os.path.basename(args.glb)
    scene["metro_train_source"] = "blender"

    # Pack any embedded textures from the GLB so the .blend is 100% self-contained
    try:
        bpy.ops.file.pack_all()
    except Exception:
        pass

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.out), compress=True)

    emit_json({
        "ok": True,
        "id": args.id,
        "slug": args.slug,
        "kind": args.kind,
        "stock": stock_cls,
        "lamp": lamp,
        "blend": os.path.abspath(args.out),
        "meshes": len(meshes),
        "triangles": triangle_count(meshes),
        "doors": len(door_objs),
        "materials": sorted([m.name for m in bpy.data.materials]),
        "images": len(bpy.data.images),
        "boundsMin": mn,
        "boundsMax": mx,
    })


if __name__ == "__main__":
    main()
