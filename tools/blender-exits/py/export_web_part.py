"""Export a Blender 5.3 exit .blend to Web-optimized Z-up Draco GLBs (High/Balanced/Low).

Differences from export_part.py (Unity):
  - Pure Z-up coordinates (export_yup=False, no -90° X rotation) matching Web ExitModel.ts directly.
  - Strips `ExitPad` (`exit-concrete-base`) because Web composes exact wellway-cutout pads at runtime.
  - Preserves `exit-threshold` as a child node at `metro_threshold_origin` so Web can counter-scale
    step depth cleanly on stretched exits.
  - Preserves signage/logo nodes (`*-entrance-sign`, `beijing-rooftop-*`, `shanghai-entrance-side-logo`,
    etc.) as independent named meshes and strips baked header PNGs so Web paints live bilingual signs.
  - Merges remaining static opaque house/canopy meshes per material slot for minimal draw calls.
  - Applies Draco mesh compression (quantization 14/10/12, level 6).
"""

import argparse
import os
import sys
import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hidden_faces import cull_hidden_faces
from common import (
    emit_json,
    is_sign_object,
    parse_script_args,
    world_bounds,
)
from export_part import apply_tier_decimation, collect_source_meshes


def strip_header_textures(sign_objs):
    """Strip baked PNG textures from primary entrance-sign materials (Web repaints live canvas)."""
    for o in sign_objs:
        n = o.name.lower()
        if "entrance-sign" not in n and "rooftop-front-sign" not in n and "rooftop-side-sign" not in n:
            continue
        for mat in (o.data.materials or []):
            if not mat or not mat.use_nodes or not mat.node_tree:
                continue
            nt = mat.node_tree
            for node in list(nt.nodes):
                if node.type == "TEX_IMAGE":
                    nt.nodes.remove(node)


def merge_objs_by_material(objs, parent_node, local_inv, prefix="static"):
    """Evaluate modifiers and merge opaque meshes sharing the same material into one mesh."""
    dg = bpy.context.evaluated_depsgraph_get()
    groups = {}
    mats_by_key = {}

    for o in objs:
        eo = o.evaluated_get(dg)
        em = eo.to_mesh()
        if not em or len(em.polygons) == 0:
            eo.to_mesh_clear()
            continue

        rel = local_inv @ o.matrix_world
        src_mats = [bpy.data.materials.get(m.name) if m is not None else None for m in (o.data.materials or [])]
        if not src_mats:
            src_mats = [None]

        bm_src = bmesh.new()
        bm_src.from_mesh(em)
        uv_src = bm_src.loops.layers.uv.active

        faces_by_key = {}
        for f in bm_src.faces:
            mi = f.material_index
            mat = src_mats[mi] if 0 <= mi < len(src_mats) else None
            key = mat.name if mat is not None else "__default__"
            mats_by_key.setdefault(key, mat)
            faces_by_key.setdefault(key, []).append(f)

        for key, flist in faces_by_key.items():
            dst = groups.get(key)
            if dst is None:
                bm_dst = bmesh.new()
                uv_dst = bm_dst.loops.layers.uv.new("UVMap")
                groups[key] = (bm_dst, uv_dst)
            else:
                bm_dst, uv_dst = dst

            vmap = {}
            for f in flist:
                new_verts = []
                for v in f.verts:
                    nv = vmap.get(v.index)
                    if nv is None:
                        nv = bm_dst.verts.new(rel @ v.co)
                        vmap[v.index] = nv
                    new_verts.append(nv)
                try:
                    nf = bm_dst.faces.new(new_verts)
                except ValueError:
                    continue
                nf.smooth = f.smooth
                if uv_src is not None:
                    for sl, dl in zip(f.loops, nf.loops):
                        dl[uv_dst].uv = sl[uv_src].uv.copy()

        bm_src.free()
        eo.to_mesh_clear()

    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)

    created = []
    for key in sorted(groups.keys()):
        bm_dst, _ = groups[key]
        if len(bm_dst.faces) == 0:
            bm_dst.free()
            continue
        safe_name = f"{prefix}_{key}"
        mesh = bpy.data.meshes.new(safe_name)
        bm_dst.to_mesh(mesh)
        bm_dst.free()
        mat = mats_by_key.get(key)
        if mat is not None:
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(safe_name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = parent_node
        obj.matrix_local = Matrix.Identity(4)
        created.append(obj)

    return created


def export_web_tier(blend_path, out_root, tier):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    scene = bpy.context.scene

    part_id = str(scene.get("metro_exit_id", ""))
    slug = str(scene.get("metro_exit_slug", ""))
    file_name = str(scene.get("metro_exit_file", f"{slug}.glb"))
    city = str(scene.get("metro_exit_city", "guangzhou"))
    bays = int(scene.get("metro_exit_bays", 2))
    covered = bool(scene.get("metro_exit_covered", True))
    threshold_origin = list(scene.get("metro_threshold_origin", [0.0, 0.0, 0.0]))

    kept_meshes = collect_source_meshes(tier)
    # Strip concrete pads for Web (Web ExitModel builds dynamic wellway-cutout pads)
    kept_meshes = [o for o in kept_meshes if not o.name.startswith("exit-concrete-base")]
    if not kept_meshes:
        raise RuntimeError(f"{slug} [{tier}]: no exportable web meshes")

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

    bounds = world_bounds(kept_meshes)
    cull_hidden_faces(kept_meshes)

    root = bpy.data.objects.new(part_id, None)
    scene.collection.objects.link(root)
    root.location = (0.0, 0.0, 0.0)
    root.rotation_euler = (0.0, 0.0, 0.0)
    root.scale = (1.0, 1.0, 1.0)

    thr_vec = Vector((threshold_origin[0], threshold_origin[1], threshold_origin[2]))
    thr_objs = [o for o in kept_meshes if bool(o.get("metro_threshold", False))]
    sign_objs = [o for o in kept_meshes if not bool(o.get("metro_threshold", False)) and is_sign_object(o)]
    sign_set = set(sign_objs)
    body_objs = [o for o in kept_meshes if not bool(o.get("metro_threshold", False)) and o not in sign_set]

    # Split body into opaque (merged by material) vs transparent glass (kept merged only per glass material)
    opaque_body = []
    glass_body = []
    for o in body_objs:
        is_alpha = any(m and (m.name.lower() == "glass" or m.blend_method == "BLEND") for m in (o.data.materials or []))
        if is_alpha:
            glass_body.append(o)
        else:
            opaque_body.append(o)

    strip_header_textures(sign_objs)

    final_meshes = []
    if thr_objs:
        thr_empty = bpy.data.objects.new("exit-threshold", None)
        scene.collection.objects.link(thr_empty)
        thr_empty.parent = root
        thr_empty.location = thr_vec
        final_meshes.extend(merge_objs_by_material(thr_objs, thr_empty, Matrix.Translation(-thr_vec), prefix="threshold"))

    final_meshes.extend(merge_objs_by_material(opaque_body, root, Matrix.Identity(4), prefix="exit"))
    final_meshes.extend(merge_objs_by_material(glass_body, root, Matrix.Identity(4), prefix="glass"))

    for o in sign_objs:
        wm = o.matrix_world.copy()
        o.parent = root
        o.matrix_local = wm
        final_meshes.append(o)

    bpy.context.view_layer.update()
    total_tris = sum(sum(max(0, len(p.vertices) - 2) for p in o.data.polygons) for o in final_meshes if o.type == "MESH")

    out_dir = os.path.join(os.path.abspath(out_root), tier)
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
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12,
    )

    return {
        "tier": tier,
        "glb": glb_path,
        "bytes": os.path.getsize(glb_path),
        "meshes": len(final_meshes),
        "triangles": total_tris,
        "bounds": bounds,
        "city": city,
        "bays": bays,
        "covered": covered,
        "thresholdOrigin": threshold_origin,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-root", required=True)
    parser.add_argument("--tiers", default="high,balanced,low")
    args = parser.parse_args(parse_script_args())

    tiers = [t.strip().lower() for t in args.tiers.split(",") if t.strip()]
    results = {}
    meta = {}
    for tier in tiers:
        info = export_web_tier(args.blend, args.out_root, tier)
        results[tier] = info
        meta = info

    scene = bpy.context.scene
    emit_json({
        "ok": True,
        "slug": str(scene.get("metro_exit_slug", "")),
        "id": str(scene.get("metro_exit_id", "")),
        "file": str(scene.get("metro_exit_file", "")),
        "city": meta.get("city", ""),
        "bays": meta.get("bays", 2),
        "covered": meta.get("covered", True),
        "thresholdOrigin": meta.get("thresholdOrigin", [0, 0, 0]),
        "tiers": results,
    })


if __name__ == "__main__":
    main()
