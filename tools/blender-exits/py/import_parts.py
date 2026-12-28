"""Import a promoted Unity exit GLB into a clean upright Blender 5.3 Z-up .blend file."""

import argparse
import os
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    EXPORT_COLLECTIONS,
    classify_object_collection,
    emit_json,
    ensure_collection,
    move_to_collection,
    parse_script_args,
    setup_studio_rig,
    triangle_count,
    world_bounds,
)


def is_descendant_of(obj, ancestor_name):
    p = obj.parent
    while p is not None:
        if p.name == ancestor_name:
            return True
        p = p.parent
    return False


def bake_to_clean_zup():
    """Remove glTF -90° X root wrapper and bake every mesh cleanly into upright Blender Z-up space."""
    bpy.context.view_layer.update()
    world_mats = {o.name: o.matrix_world.copy() for o in bpy.data.objects}

    threshold_node = bpy.data.objects.get("exit-threshold")
    threshold_origin = [0.0, 0.0, 0.0]
    if threshold_node is not None:
        t_pos = world_mats[threshold_node.name].translation
        threshold_origin = [round(float(t_pos.x), 6), round(float(t_pos.y), 6), round(float(t_pos.z), 6)]

    threshold_members = set()
    meshes = []
    empties = []
    anchors = {}
    for o in list(bpy.data.objects):
        if o.type == "MESH":
            meshes.append(o)
            if is_descendant_of(o, "exit-threshold"):
                threshold_members.add(o.name)
        elif o.type == "EMPTY":
            if o.name in ("AxisX", "Front", "Up", "Approach"):
                p = world_mats[o.name].translation
                anchors[o.name] = [round(float(p.x), 6), round(float(p.y), 6), round(float(p.z), 6)]
            empties.append(o)

    for o in meshes:
        wm = world_mats[o.name]
        o.parent = None
        if o.animation_data:
            o.animation_data_clear()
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
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)

    bpy.context.view_layer.update()
    return meshes, threshold_members, threshold_origin, anchors


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--id", required=True)
    parser.add_argument("--slug", required=True)
    parser.add_argument("--city", required=True)
    parser.add_argument("--kind", required=True)
    parser.add_argument("--bays", type=int, required=True)
    parser.add_argument("--covered", type=int, required=True)
    parser.add_argument("--pad-free", type=int, required=True)
    parser.add_argument("--flat-roof", type=int, required=True)
    parser.add_argument("--glass-roof", type=int, required=True)
    args = parser.parse_args(parse_script_args())

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.glb))

    meshes, threshold_members, threshold_origin, anchors = bake_to_clean_zup()
    cols = {name: ensure_collection(name) for name in EXPORT_COLLECTIONS}

    for o in meshes:
        in_thr = o.name in threshold_members
        if in_thr:
            o["metro_threshold"] = True
        col_name = classify_object_collection(o, in_threshold=in_thr)
        move_to_collection(o, cols[col_name])

    # Preserve basis anchors in Hardpoints collection (re-emitted on Unity export)
    hp_col = ensure_collection("Hardpoints")
    default_anchors = {
        "AxisX": [1.0, 0.0, 0.0],
        "Front": [0.0, 1.0, 0.0],
        "Up": [0.0, 0.0, 1.0],
        "Approach": [0.0, 1.0, 0.0],
    }
    for aname, default_pos in default_anchors.items():
        pos = anchors.get(aname, default_pos)
        e = bpy.data.objects.new(f"Ref_{aname}", None)
        e.empty_display_type = "PLAIN_AXES"
        e.empty_display_size = 0.25
        e.location = Vector(pos)
        hp_col.objects.link(e)
    hp_col.hide_viewport = True
    hp_col.hide_render = True

    setup_studio_rig()

    scene = bpy.context.scene
    scene["metro_exit_id"] = args.id
    scene["metro_exit_slug"] = args.slug
    scene["metro_exit_file"] = f"{args.slug}.glb"
    scene["metro_exit_city"] = args.city
    scene["metro_exit_kind"] = args.kind
    scene["metro_exit_bays"] = int(args.bays)
    scene["metro_exit_covered"] = bool(args.covered)
    scene["metro_exit_pad_free"] = bool(args.pad_free)
    scene["metro_exit_flat_roof"] = bool(args.flat_roof)
    scene["metro_exit_glass_roof"] = bool(args.glass_roof)
    scene["metro_threshold_origin"] = threshold_origin

    # Pack all imported header/logo textures so every .blend is self-contained
    bpy.ops.file.pack_all()

    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=out_path)

    total_tris = sum(triangle_count(o) for o in meshes)
    emit_json({
        "ok": True,
        "slug": args.slug,
        "id": args.id,
        "out": out_path,
        "meshes": len(meshes),
        "triangles": total_tris,
        "thresholdOrigin": threshold_origin,
        "bounds": world_bounds(meshes),
    })


if __name__ == "__main__":
    main()
