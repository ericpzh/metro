"""Export a Blender 5.3 train part .blend to Web-optimized Z-up Draco GLBs (High/Balanced/Low).

Differences from export_part.py (Unity):
  - Keeps pure Z-up coordinates (export_yup=False) matching game/src/render/models/pieces/TrainModel.ts
    directly, so door leaves move along local +X/+Y without wrapper rotations.
  - Merges static non-door meshes by material slot so 1,200+ small meshes collapse into ~20-35
    draw-ready single-material meshes, cutting GLB size and Three.js Draco parse time by ~8-10x.
  - Preserves every Train<Stock><Kind>Door<NN> leaf as its own object with metro_* custom properties
    exported via glTF extras (no baked NLA clips needed; Web drives doors procedurally via setDoorsSides).
  - Enables Draco mesh compression (quantization 14/10/12, level 6) for tiny web downloads.
"""

import argparse
import json
import os
from pathlib import Path
import sys
import bmesh
import bpy
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    DOOR_NAME_RE,
    DOOR_PLUG_TRAVEL,
    STOCK_SPECS,
    emit_json,
    parse_script_args,
    world_bounds,
)
from export_part import apply_tier_decimation, collect_source_meshes, prepare_driver_doors

RESOURCES = Path(__file__).resolve().parents[3] / "unity/Assets/StationDesigner/Resources"
DETAIL_SLOTS = json.loads((RESOURCES / "TrainDetailSlots.json").read_text(encoding="utf-8"))


def merge_static_by_material(static_objs, parent_node, stock):
    """Evaluate modifiers on static objects and merge triangles sharing the same material into one mesh."""
    eval_dg = bpy.context.evaluated_depsgraph_get()
    # Group (bm, material) by material pointer name (or None for untextured fallback)
    groups = {}
    mats_by_key = {}

    for o in static_objs:
        eo = o.evaluated_get(eval_dg)
        em = eo.to_mesh()
        if not em or len(em.polygons) == 0:
            eo.to_mesh_clear()
            continue

        wm = o.matrix_world.copy()
        src_mats = [bpy.data.materials.get(m.name) if m is not None else None for m in (o.data.materials or [])]
        if not src_mats:
            src_mats = [None]

        # Extract per-material buckets from evaluated mesh
        bm_src = bmesh.new()
        bm_src.from_mesh(em)
        bm_src.verts.ensure_lookup_table()
        bm_src.faces.ensure_lookup_table()
        uv_src = bm_src.loops.layers.uv.active

        # Keep independently painted parts separate even when they share
        # stock steel or trim with other fittings. Retain the original material.
        slot = DETAIL_SLOTS.get(o.name.split(".")[0])
        faces_by_key = {}
        for f in bm_src.faces:
            mi = f.material_index
            mat = src_mats[mi] if 0 <= mi < len(src_mats) else None
            key = mat.name if mat is not None else "__default__"
            if slot == "front":
                # Keep the original face available for cities without a match.
                if stock in ("A", "B", "C", "L"):
                    key = f"front_{key}"
            elif slot:
                key = f"city_{slot}"
                if key in mats_by_key and mats_by_key[key] != mat:
                    raise ValueError(f"{o.name}: incompatible materials for {key}")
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
                        nv = bm_dst.verts.new(wm @ v.co)
                        vmap[v.index] = nv
                    new_verts.append(nv)
                try:
                    nf = bm_dst.faces.new(new_verts)
                except ValueError:
                    # Duplicate face / degenerate
                    continue
                nf.smooth = f.smooth
                if uv_src is not None:
                    for src_loop, dst_loop in zip(f.loops, nf.loops):
                        dst_loop[uv_dst].uv = src_loop[uv_src].uv.copy()

        bm_src.free()
        eo.to_mesh_clear()

    # Remove original static objects
    for o in static_objs:
        bpy.data.objects.remove(o, do_unlink=True)

    # Create one clean merged object per material
    created = []
    for key in sorted(groups.keys()):
        bm_dst, _ = groups[key]
        if len(bm_dst.faces) == 0:
            bm_dst.free()
            continue
        safe_name = f"static_{key}"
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
    """Export one tier as a Z-up Draco-compressed GLB optimized for Web Three.js."""
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    scene = bpy.context.scene

    part_id = str(scene.get("metro_train_id", ""))
    slug = str(scene.get("metro_train_slug", ""))
    kind = str(scene.get("metro_train_kind", ""))
    stock_cls = str(scene.get("metro_train_stock", "")) or None
    lamp = str(scene.get("metro_train_lamp", "")) or None
    file_name = str(scene.get("metro_train_file", f"{slug}.glb"))

    if not part_id or not slug:
        raise RuntimeError(f"{blend_path}: missing metro_train_id / metro_train_slug")

    # Capture Ref_RoofWell_Centre X before pruning Hardpoints
    roof_well_x = None
    ref_well = bpy.data.objects.get("Ref_RoofWell_Centre")
    if ref_well is not None:
        roof_well_x = round(float(ref_well.matrix_world.translation.x), 5)

    has_override_lod = (
        (tier == "balanced" and bpy.data.collections.get("LOD_Balanced") is not None)
        or (tier == "low" and bpy.data.collections.get("LOD_Low") is not None)
    )

    prepare_driver_doors(stock_cls, lamp)
    kept_meshes = collect_source_meshes(tier)
    if not kept_meshes:
        raise RuntimeError(f"{slug} [{tier}]: no exportable meshes found")

    kept_set = set(kept_meshes)
    for o in list(bpy.data.objects):
        if o not in kept_set:
            bpy.data.objects.remove(o, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)

    root = bpy.data.objects.new(part_id, None)
    scene.collection.objects.link(root)

    # Static batching removes the named cushion. Preserve its car-local centre
    # on the part so the game can place the driver in the correct windscreen.
    if kind == "cab":
        lo, hi = world_bounds([bpy.data.objects["driver-cab-seat"]])
        root["metro_driver_seat"] = [round((a+b)/2, 5) for a,b in zip(lo, hi)]

    bpy.context.view_layer.update()
    door_objs = []
    crew_objs = []
    static_objs = []
    for o in kept_meshes:
        if o.animation_data:
            o.animation_data_clear()
        if not has_override_lod:
            apply_tier_decimation(o, tier)
        if o.name in ("metro-crew-door-plus", "metro-crew-door-minus"):
            o.parent = root
            crew_objs.append(o)
        elif DOOR_NAME_RE.search(o.name) or o.name.startswith("metro-runner-"):
            door_objs.append(o)
        else:
            static_objs.append(o)

    bpy.context.view_layer.update()

    # Keep door leaves independent with baked world-space origin and metro_* extras
    for o in door_objs:
        wm = o.matrix_world.copy()
        o.parent = root
        o.matrix_local = wm
        side = int(o.get("metro_side", 1 if o.location.y >= 0.0 else -1))
        open_sign = float(o.get("metro_open_sign", 1.0))
        travel = float(o.get("metro_travel", STOCK_SPECS.get(stock_cls, {}).get("door_width", 1.4) * 0.5))
        plug = float(o.get("metro_plug_travel", DOOR_PLUG_TRAVEL))
        o["metro_side"] = side
        o["metro_open_sign"] = open_sign
        o["metro_travel"] = travel
        o["metro_plug_travel"] = plug

    merged_static = merge_static_by_material(static_objs, root, stock_cls)
    all_final = door_objs + merged_static + crew_objs

    # Web `blenderTrains.ts` paints city- and line-adaptive canvases onto these
    # cabin screen material slots at runtime, so strip their baked PNG textures
    # from Web Draco GLBs to avoid duplicating ~800 KB per car body.
    for mat_name in ("cabinRouteArtwork", "cabinTvArtwork", "cabinGangwayArtwork", "cabinNetworkMap"):
        mat = bpy.data.materials.get(mat_name)
        if mat and mat.use_nodes and mat.node_tree:
            for node in list(mat.node_tree.nodes):
                if node.type == "TEX_IMAGE":
                    mat.node_tree.nodes.remove(node)

    bpy.context.view_layer.update()
    eval_dg = bpy.context.evaluated_depsgraph_get()
    final_tris = 0
    for o in all_final:
        eo = o.evaluated_get(eval_dg)
        em = eo.to_mesh()
        for poly in em.polygons:
            final_tris += max(1, len(poly.vertices) - 2)
        eo.to_mesh_clear()

    mn, mx = world_bounds(all_final)
    out_glb = os.path.abspath(os.path.join(out_root, tier, file_name))
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)
    tmp_glb = f"{out_glb}.{os.getpid()}.tmp.glb"
    try:
        bpy.ops.export_scene.gltf(
            filepath=tmp_glb,
            export_format="GLB",
            use_selection=False,
            use_active_scene=True,
            export_yup=False,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_image_format="AUTO",
            export_extras=True,
            export_animations=False,
            export_cameras=False,
            export_lights=False,
            export_draco_mesh_compression_enable=True,
            export_draco_mesh_compression_level=6,
            export_draco_position_quantization=14,
            export_draco_normal_quantization=10,
            export_draco_texcoord_quantization=12,
        )
        import time
        for attempt in range(8):
            try:
                os.replace(tmp_glb, out_glb)
                break
            except OSError:
                if attempt == 7:
                    raise
                time.sleep(0.15 * (attempt + 1))
    finally:
        if os.path.exists(tmp_glb):
            try:
                os.remove(tmp_glb)
            except OSError:
                pass

    return {
        "meta": {
            "id": part_id,
            "slug": slug,
            "file": file_name,
            "kind": kind,
            "stock": stock_cls,
            "lamp": lamp,
            "roofWellX": roof_well_x,
        },
        "tierResult": {
            "tier": tier,
            "glb": os.path.abspath(out_glb),
            "bytes": os.path.getsize(out_glb),
            "meshes": len(all_final),
            "triangles": final_tris,
            "boundsMin": mn,
            "boundsMax": mx,
            "doors": sum(bool(DOOR_NAME_RE.search(o.name)) for o in door_objs),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-root", required=True)
    parser.add_argument("--tiers", default="high,balanced,low")
    args = parser.parse_args(parse_script_args())

    tiers = [t.strip().lower() for t in args.tiers.split(",") if t.strip()]
    results = {}
    meta = None
    for tier in tiers:
        r = export_web_tier(args.blend, args.out_root, tier)
        meta = r["meta"]
        results[tier] = r["tierResult"]

    emit_json({
        "ok": True,
        **meta,
        "tiers": results,
    })


if __name__ == "__main__":
    main()
