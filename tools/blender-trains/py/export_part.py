"""Export a Blender 5.3 train part .blend to High/Balanced/Low GLBs with OpenPlus/OpenMinus clips and Eevee renders."""

import argparse
import json
import math
import os
import struct
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    DOOR_NAME_RE,
    DOOR_PLUG_PHASE,
    DOOR_PLUG_TRAVEL,
    EXPORT_COLLECTIONS,
    STOCK_SPECS,
    emit_json,
    parse_script_args,
    render_train_views,
    world_bounds,
)


LOW_OMIT_PREFIXES = (
    "hanging-strap",
    "metro-handle-pivots",
    "cabin-ring-light",
    "bogie-wheel-face-bolt",
    "seat-end-grip",
    "seat-end-trim",
    "d-seat-armrest-trim",
    "d-seatback-grab-handle",
    "cabin-centre-grip",
)


def collect_source_meshes(tier):
    """Collect mesh objects for the requested LOD tier, honoring LOD_Balanced/LOD_Low overrides and metro_lod_min."""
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
                col_names = {c.name.lower() for c in o.users_collection}
                if "detailhighonly" in col_names:
                    lod_min = "high"
                elif "detailbalancedup" in col_names and lod_min == "low":
                    lod_min = "balanced"
                if tier == "balanced" and lod_min == "high":
                    continue
                if tier == "low" and (lod_min in ("high", "balanced") or o.name.startswith(LOW_OMIT_PREFIXES)):
                    continue
                raw.append(o)

    seen = set()
    uniq = []
    for o in raw:
        if o.name not in seen:
            seen.add(o.name)
            uniq.append(o)
    return uniq


def create_door_action(obj, bank_name, closed_loc, side, open_sign, travel, plug_travel):
    """Create a 3-keyframe linear Action (0s -> 0.18s plug -> 1.0s slide) on obj's NLA track."""
    act_name = f"{bank_name}_{obj.name}"
    act = bpy.data.actions.new(name=act_name)
    obj.animation_data_create()
    obj.animation_data.action = act

    p0 = Vector(closed_loc)
    p1 = Vector((closed_loc[0], closed_loc[1] + side * plug_travel, closed_loc[2]))
    p2 = Vector((closed_loc[0] + open_sign * travel, closed_loc[1] + side * plug_travel, closed_loc[2]))

    end = bpy.context.scene.frame_end
    frames = [0, round(DOOR_PLUG_PHASE * end), end]
    for f, p in zip(frames, (p0, p1, p2)):
        obj.location = p
        obj.keyframe_insert(data_path="location", frame=f)

    if hasattr(act, "layers") and act.layers:
        for layer in act.layers:
            for strip in layer.strips:
                for slot in act.slots:
                    cb = strip.channelbag(slot)
                    if not cb:
                        continue
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points:
                            kp.interpolation = "LINEAR"
    elif hasattr(act, "fcurves"):
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"

    obj.location = p0
    track = obj.animation_data.nla_tracks.new()
    track.name = bank_name
    strip = track.strips.new(bank_name, 0, act)
    strip.frame_start = 0.0
    strip.frame_end = end
    obj.animation_data.action = None
    return act


def apply_tier_decimation(obj, tier):
    """Apply silhouette/UV/material-safe decimation for Balanced/Low when no explicit LOD collection exists."""
    if tier == "high":
        return
    # The imported skin, lining and glass meet along split edges. COLLAPSE on
    # those surfaces independently opens cracks through the window and nose.
    # Keep the mating profiles and simplify the solid fittings instead.
    if obj.name.startswith(("metro-d-undertray", "cab-shell", "cab-face-paint", "cab-livery-paint",
                            "a-cab-apron-paint", "b-cab-accent-paint", "c-cab-cheek-",
                            "c-cab-skirt-paint", "metro-doorway-pockets-grooved",
                            "driver-cab-lining", "d-cab-shell", "d-cab-mask",
                            "d-cab-livery", "d-cab-gold-trim", "metro-d-flank", "metro-d-quarter-seals",
                            "car-intercar-gangway", "d-intercar-gangway", "cabin-ceiling",
                            "car-side-skin", "car-end-bulkhead", "car-roof", "cabin-roof-lining",
                            "metro-door-guides", "metro-d-sidewall-finishes", "metro-driver-cab-console", "metro-crew-door")):
        return
    if "window" in obj.name or "windscreen" in obj.name:
        return
    poly_count = len(obj.data.polygons)
    if DOOR_NAME_RE.search(obj.name):
        if poly_count <= 240:
            return
        ratio = 0.72 if tier == "balanced" else 0.55
    elif obj.name.startswith("d-transverse-seat"):
        # At 25% the rolled front edge folds across the seat pan.
        ratio = 0.50
    else:
        min_polys = 120 if tier == "balanced" else 48
        if poly_count <= min_polys:
            return
        ratio = 0.50 if tier == "balanced" else 0.25

    if obj.name.startswith(("bogie-", "underframe-", "cabin-", "seat-end-", "overhead-handrail")):
        # Imported cylinders have independent vertices on each cap triangle.
        # Join coincident positions before reducing so caps stay watertight.
        weld = obj.modifiers.new(name="MetroLODWeld", type="WELD")
        weld.merge_threshold = .00001
    mod = obj.modifiers.new(name="MetroLODDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {"MATERIAL", "UV", "SEAM"}


def bind_formation_doors(path, doors, express):
    """Expose the existing Unity child names without splitting the Blender leaf.

    Blender requires globally unique object names. TrainDoorRig instead resolves
    a marker with the same local name under every D leaf. The decal uses its own
    child renderer so the Unity cabin pass can identify it after import.
    """
    with open(path, "rb") as source:
        data = source.read()
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20+size])
    by_name = {node["name"]: node for node in doc["nodes"] if "name" in node}
    for door in doors:
        node = by_name[door["name"]]
        def child(value):
            node.setdefault("children", []).append(len(doc["nodes"]))
            doc["nodes"].append(value)

        if express:
            child({"name": "d-door-motion", "translation": [
                door["openSign"] * door["travel"], door["side"] * door["plugTravel"], 0]})
        primitives = doc["meshes"][node["mesh"]]["primitives"]
        for prim in list(primitives):
            if doc["materials"][prim["material"]]["name"] == "cabinDoorDecals":
                primitives.remove(prim)
                child({"name": "cabin-door-leaf-warnings", "mesh": len(doc["meshes"])})
                doc["meshes"].append({"primitives": [prim]})

    encoded = json.dumps(doc, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    binary = data[20+size:]
    with open(path, "wb") as out:
        out.write(struct.pack("<4sIII4s", b"glTF", 2, 20+len(encoded)+len(binary), len(encoded), b"JSON"))
        out.write(encoded)
        out.write(binary)


def prepare_driver_doors(stock, lamp):
    """Split the mirrored panel in the export scene only. Keep passenger clips independent."""
    if lamp != "head" or stock == "D":
        return
    import bmesh
    panel = bpy.data.objects.get("metro-crew-door-recessed-panel")
    if stock == "C" and not panel:
        from upgrade_train_models import ensure_upgrade_materials, upgrade_crew_doors
        upgrade_crew_doors(stock, lamp, ensure_upgrade_materials(), convert_drop_light=True)
        panel = bpy.data.objects["metro-crew-door-recessed-panel"]
    for sign, suffix in ((1, "plus"), (-1, "minus")):
        leaf = panel.copy()
        leaf.data = panel.data.copy()
        leaf.name = "metro-crew-door-" + suffix
        panel.users_collection[0].objects.link(leaf)
        bm = bmesh.new()
        bm.from_mesh(leaf.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if sign * v.co.y < 0], context="VERTS")
        bm.to_mesh(leaf.data)
        bm.free()
    bpy.data.objects.remove(panel, do_unlink=True)
    bpy.context.view_layer.update()


def export_single_tier(blend_path, out_root, tier):
    """Open blend fresh, prune non-exported objects in place (preserving exact names), and export GLB."""
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    scene = bpy.context.scene
    # NLA export samples whole frames. Frame 9 is exactly the end of the plug.
    scene.render.fps = 50
    scene.render.fps_base = 1.0
    scene.frame_start = 0
    scene.frame_end = scene.render.fps

    part_id = str(scene.get("metro_train_id", ""))
    slug = str(scene.get("metro_train_slug", ""))
    kind = str(scene.get("metro_train_kind", ""))
    stock_cls = str(scene.get("metro_train_stock", "")) or None
    lamp = str(scene.get("metro_train_lamp", "")) or None
    file_name = str(scene.get("metro_train_file", f"{slug}.glb"))

    if not part_id or not slug:
        raise RuntimeError(f"{blend_path}: missing metro_train_id / metro_train_slug scene properties")

    has_override_lod = (
        (tier == "balanced" and bpy.data.collections.get("LOD_Balanced") is not None)
        or (tier == "low" and bpy.data.collections.get("LOD_Low") is not None)
    )

    prepare_driver_doors(stock_cls, lamp)
    kept_meshes = collect_source_meshes(tier)
    if not kept_meshes:
        raise RuntimeError(f"{slug} [{tier}]: no exportable meshes found in {EXPORT_COLLECTIONS}")

    kept_set = set(kept_meshes)
    # Remove every object not in kept_set so exact object names (e.g. TrainACabLeadDoor00) are preserved
    # and zero non-export objects (Hardpoints, StudioRig, cameras, lights) enter the GLB.
    for o in list(bpy.data.objects):
        if o not in kept_set:
            bpy.data.objects.remove(o, do_unlink=True)

    # Clear old actions
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)

    # Wrap cleanly under <PartId> -> <PartId>Part with exact world transforms preserved
    root = bpy.data.objects.new(part_id, None)
    part_node = bpy.data.objects.new(f"{part_id}Part", None)
    scene.collection.objects.link(root)
    scene.collection.objects.link(part_node)
    part_node.parent = root

    bpy.context.view_layer.update()
    door_infos = []
    for o in kept_meshes:
        wm = o.matrix_world.copy()
        o.parent = part_node
        o.matrix_local = wm
        if o.animation_data:
            o.animation_data_clear()

        if DOOR_NAME_RE.search(o.name):
            side = int(o.get("metro_side", 1 if o.location.y >= 0.0 else -1))
            open_sign = float(o.get("metro_open_sign", 1.0))
            travel = float(o.get("metro_travel", STOCK_SPECS.get(stock_cls, {}).get("door_width", 1.4) * 0.5))
            plug = float(o.get("metro_plug_travel", DOOR_PLUG_TRAVEL))
            crew_only = bool(o.get("metro_crew_only", False))
            if not crew_only:
                bank_name = "OpenPlus" if side > 0 else "OpenMinus"
                create_door_action(o, bank_name, tuple(o.location), side, open_sign, travel, plug)
            door_infos.append({
                "name": o.name,
                "side": side,
                "openSign": open_sign,
                "travel": travel,
                "plugTravel": plug,
                "crewOnly": crew_only,
                "closed": [round(v, 5) for v in o.location],
            })

        if not has_override_lod:
            apply_tier_decimation(o, tier)

    bpy.context.view_layer.update()
    eval_dg = bpy.context.evaluated_depsgraph_get()
    final_tris = 0
    for o in kept_meshes:
        eo = o.evaluated_get(eval_dg)
        em = eo.to_mesh()
        for poly in em.polygons:
            final_tris += max(1, len(poly.vertices) - 2)
        eo.to_mesh_clear()

    mn, mx = world_bounds(kept_meshes)
    # Formation prefabs bind to glTFast's AuxScene root and override the root
    # rotation (-90 deg X converts Z-up children to glTF Y-up). Keep ALL train
    # parts (cars, roofs, gangways, pantograph, marks) on this exact hierarchy.
    root.rotation_euler.x = -math.pi / 2
    scene.name = "AuxScene"
    out_glb = os.path.join(out_root, tier, file_name)
    os.makedirs(os.path.dirname(os.path.abspath(out_glb)), exist_ok=True)

    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(out_glb),
        export_format="GLB",
        use_selection=False,
        use_active_scene=True,
        export_yup=False,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_animations=len(door_infos) > 0,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_force_sampling=False,
        export_frame_range=True,
        export_rest_position_armature=False,
        export_cameras=False,
        export_lights=False,
    )
    if door_infos:
        bind_formation_doors(out_glb, door_infos, stock_cls == "D")

    return {
        "meta": {
            "id": part_id,
            "slug": slug,
            "file": file_name,
            "kind": kind,
            "stock": stock_cls,
            "lamp": lamp,
        },
        "tierResult": {
            "tier": tier,
            "glb": os.path.abspath(out_glb),
            "bytes": os.path.getsize(out_glb),
            "meshes": len(kept_meshes),
            "triangles": final_tris,
            "boundsMin": mn,
            "boundsMax": mx,
            "doors": len(door_infos),
            "clips": sorted(list({("OpenPlus" if d["side"] > 0 else "OpenMinus") for d in door_infos})),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", required=True)
    parser.add_argument("--out-root", required=True)
    parser.add_argument("--tiers", default="high,balanced,low")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--render-width", type=int, default=1024)
    parser.add_argument("--render-height", type=int, default=640)
    args = parser.parse_args(parse_script_args())

    tiers = [t.strip().lower() for t in args.tiers.split(",") if t.strip()]
    results = {}
    meta = None
    for tier in tiers:
        r = export_single_tier(args.blend, args.out_root, tier)
        meta = r["meta"]
        results[tier] = r["tierResult"]

    renders = {}
    if args.render:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(args.blend))
        high_meshes = collect_source_meshes("high")
        mn, mx = world_bounds(high_meshes)
        render_dir = os.path.join(args.out_root, "renders", meta["slug"])
        renders = render_train_views(
            render_dir, meta["kind"], meta["stock"], meta["lamp"], mn, mx,
            width=args.render_width, height=args.render_height,
        )

    emit_json({
        "ok": True,
        **meta,
        "tiers": results,
        "renders": renders,
    })


if __name__ == "__main__":
    main()
