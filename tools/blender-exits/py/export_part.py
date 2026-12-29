"""Export a Blender 5.3 exit .blend to Unity High/Balanced/Low GLBs (and optional Eevee renders)."""

import argparse
import math
import os
import sys
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hidden_faces import cull_hidden_faces
from common import (
    EXPORT_COLLECTIONS,
    emit_json,
    parse_script_args,
    render_exit_views,
    triangle_count,
    world_bounds,
)


def collect_source_meshes(tier):
    """Collect exportable mesh objects for the requested LOD tier."""
    override_col = None
    if tier == "balanced":
        override_col = bpy.data.collections.get("LOD_Balanced")
    elif tier == "low":
        override_col = bpy.data.collections.get("LOD_Low")

    if override_col is not None and any(o.type == "MESH" for o in override_col.all_objects):
        raw = [o for o in override_col.all_objects if o.type == "MESH"]
    else:
        raw = []
        for col_name in EXPORT_COLLECTIONS:
            col = bpy.data.collections.get(col_name)
            if not col:
                continue
            for o in col.all_objects:
                if o.type != "MESH":
                    continue
                if o.hide_viewport and o.hide_render:
                    continue
                lod_min = str(o.get("metro_lod_min", "low")).lower()
                if tier == "balanced" and lod_min == "high":
                    continue
                if tier == "low" and lod_min in ("high", "balanced"):
                    continue
                raw.append(o)

    seen = set()
    uniq = []
    for o in raw:
        if o.name not in seen:
            seen.add(o.name)
            uniq.append(o)
    return uniq


def apply_tier_decimation(obj, tier):
    """Apply silhouette/UV/material-safe decimation for Balanced/Low tiers."""
    if tier == "high":
        return
    base = obj.name.split(".")[0]
    # Keep flat architectural planes, glass, signs, concrete pads, and steps exact
    if base.startswith((
        "exit-granite-tread", "exit-drain-trench", "exit-concrete-base",
        "exit-shutter-box", "exit-flood-channel", "exit-step-cheek",
        "exit-open-portal-", "exit-guard-curb", "exit-guard-cap", "exit-guard-glass",
        "exit-sign-board",
    )):
        return
    if "sign" in base or "logo" in base or "blade" in base:
        return
    if "glass" in base and len(obj.data.polygons) <= 120:
        return

    poly_count = len(obj.data.polygons)
    if base.startswith("exit-step-handrail"):
        ratio = 0.55 if tier == "balanced" else 0.24
    elif poly_count > (120 if tier == "balanced" else 48):
        ratio = 0.52 if tier == "balanced" else 0.25
    else:
        return

    weld = obj.modifiers.new(name="MetroLODWeld", type="WELD")
    weld.merge_threshold = 0.0001
    mod = obj.modifiers.new(name="MetroLODDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {"MATERIAL", "UV", "SEAM"}


def build_export_tier(blend_path, out_dir, tier, do_render=False, render_dir=None):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    scene = bpy.context.scene

    part_id = str(scene.get("metro_exit_id", ""))
    slug = str(scene.get("metro_exit_slug", ""))
    file_name = str(scene.get("metro_exit_file", f"{slug}.glb"))
    threshold_origin = list(scene.get("metro_threshold_origin", [0.0, 0.0, 0.0]))
    if not part_id or not slug:
        raise RuntimeError(f"{blend_path}: missing metro_exit_id / metro_exit_slug")

    # Capture basis anchors before pruning Hardpoints
    anchors = {}
    for aname in ("AxisX", "Front", "Up", "Approach"):
        ref = bpy.data.objects.get(f"Ref_{aname}")
        if ref is not None:
            anchors[aname] = tuple(float(v) for v in ref.matrix_world.translation)
    if not anchors:
        anchors = {
            "AxisX": (1.0, 0.0, 0.0),
            "Front": (0.0, 1.0, 0.0),
            "Up": (0.0, 0.0, 1.0),
            "Approach": (0.0, 1.0, 0.0),
        }

    kept_meshes = collect_source_meshes(tier)
    if not kept_meshes:
        raise RuntimeError(f"{slug} [{tier}]: no exportable meshes")

    if do_render and tier == "high" and render_dir:
        render_exit_views(render_dir, kept_meshes)

    kept_set = set(kept_meshes)
    for o in list(bpy.data.objects):
        if o not in kept_set:
            bpy.data.objects.remove(o, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)

    has_override = (
        (tier == "balanced" and bpy.data.collections.get("LOD_Balanced") is not None)
        or (tier == "low" and bpy.data.collections.get("LOD_Low") is not None)
    )
    if not has_override:
        for o in kept_meshes:
            apply_tier_decimation(o, tier)

    cull_hidden_faces(kept_meshes)

    # Evaluate modifiers for exact stats
    dg = bpy.context.evaluated_depsgraph_get()
    total_tris = 0
    for o in kept_meshes:
        eo = o.evaluated_get(dg)
        em = eo.to_mesh()
        if em:
            total_tris += sum(max(0, len(p.vertices) - 2) for p in em.polygons)
            eo.to_mesh_clear()

    bounds = world_bounds(kept_meshes)

    # Build Unity glTFast hierarchy: AuxScene -> <RootId> (-90° X) -> { exit-threshold, meshes, AxisX/Front/Up/Approach }
    scene.name = "AuxScene"
    root = bpy.data.objects.new(part_id, None)
    scene.collection.objects.link(root)
    root.location = (0.0, 0.0, 0.0)
    root.rotation_mode = "XYZ"
    root.rotation_euler = (-math.pi * 0.5, 0.0, 0.0)
    root.scale = (1.0, 1.0, 1.0)

    thr_vec = Vector((threshold_origin[0], threshold_origin[1], threshold_origin[2]))
    thr_meshes = [o for o in kept_meshes if bool(o.get("metro_threshold", False))]
    other_meshes = [o for o in kept_meshes if not bool(o.get("metro_threshold", False))]

    if thr_meshes:
        thr_empty = bpy.data.objects.new("exit-threshold", None)
        scene.collection.objects.link(thr_empty)
        thr_empty.parent = root
        thr_empty.location = thr_vec
        thr_empty.rotation_euler = (0.0, 0.0, 0.0)
        thr_empty.scale = (1.0, 1.0, 1.0)
        for o in thr_meshes:
            wm = o.matrix_world.copy()
            o.parent = thr_empty
            o.matrix_local = Matrix.Translation(-thr_vec) @ wm

    for o in other_meshes:
        wm = o.matrix_world.copy()
        o.parent = root
        o.matrix_local = wm

    for aname in ("AxisX", "Front", "Up", "Approach"):
        if aname in anchors:
            e = bpy.data.objects.new(aname, None)
            scene.collection.objects.link(e)
            e.parent = root
            e.location = Vector(anchors[aname])

    bpy.context.view_layer.update()

    os.makedirs(out_dir, exist_ok=True)
    glb_path = os.path.join(out_dir, file_name)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_def_bones=False,
    )

    return {
        "tier": tier,
        "glb": glb_path,
        "bytes": os.path.getsize(glb_path),
        "meshes": len(kept_meshes),
        "triangles": total_tris,
        "bounds": bounds,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-root", required=True)
    parser.add_argument("--tiers", default="high,balanced,low")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--render-dir", default="")
    args = parser.parse_args(parse_script_args())

    tiers = [t.strip().lower() for t in args.tiers.split(",") if t.strip()]
    results = {}
    slug = ""
    part_id = ""
    file_name = ""
    for tier in tiers:
        out_dir = os.path.join(os.path.abspath(args.out_root), tier)
        info = build_export_tier(
            args.blend,
            out_dir,
            tier,
            do_render=args.render,
            render_dir=args.render_dir or None,
        )
        results[tier] = info
        scene = bpy.context.scene
        slug = str(scene.get("metro_exit_slug", slug))
        part_id = str(scene.get("metro_exit_id", part_id))
        file_name = str(scene.get("metro_exit_file", file_name))

    emit_json({
        "ok": True,
        "slug": slug,
        "id": part_id,
        "file": file_name,
        "tiers": results,
    })


if __name__ == "__main__":
    main()
