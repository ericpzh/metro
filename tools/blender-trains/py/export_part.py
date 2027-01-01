"""Export a Blender 5.3 train part .blend to High/Balanced/Low GLBs with OpenPlus/OpenMinus clips and Eevee renders."""

import argparse
import json
import math
import os
import struct
import sys
import bmesh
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
from optimize_train_meshes import restore_sharp_and_smooth
from train_indices import compact_train_buffers, prune_collapsed_triangles


# Exterior-preserving LOD policy:
# Preserve outer body shells, nose, livery, glazing, roof, gangways, and working sliding doors
# across High / Balanced / Low while progressively stripping small interior & below-floor clutter.
BALANCED_OMIT_PREFIXES = (
    # Small interior clutter (barely visible from outside)
    "hanging-strap",
    "metro-handle-pivots",
    "cabin-ring-light",
    "seat-end-grip",
    "seat-end-trim",
    "d-seat-armrest-trim",
    "d-seatback-grab-handle",
    "cabin-centre-grip",
    "cabin-pole-foot",
    "cabin-rail-hanger",
    "metro-interior-mounts",
    "metro-cab-partition-fittings",
    "metro-pillar-fittings",
    "metro-light-housings",
    # Small underframe / bogie sub-hardware below floor
    "bogie-wheel-face-bolt",
    "underframe-vent",
    "underframe-access-lid",
    "underframe-tank-strap",
    "bogie-brake-",
    "bogie-bearing-",
    "bogie-trailing-arm",
    "bogie-upper-frame-axle-bracket",
    "bogie-axle-box",
    "bogie-damper-",
)

LOW_OMIT_PREFIXES = BALANCED_OMIT_PREFIXES + (
    # Additional below-floor details omitted in Low (keeps main dark bogie frames, wheels, undertray, main boxes)
    "bogie-primary-coil-spring",
    "bogie-secondary-air-cushion",
    "bogie-spring-seat",
    "bogie-air-spring",
    "bogie-gearbox",
    "bogie-gear-case",
    "bogie-motor",
    "bogie-traction-motor",
    "bogie-traction-rod",
    "bogie-axle",
    "bogie-bolster",
    "bogie-frame-crossmember",
    "bogie-air-cushion-seat",
    "bogie-body-load-pad",
    "underframe-air-reservoir",
    "underframe-equipment-rail",
    "underframe-conduit",
    "underframe-pipe",
    # Additional interior & hidden doorway mechanics omitted in Low (exterior shell & working doors stay intact)
    "metro-door-guides",
    "metro-door-indicators",
    "seat-end-handrail",
    "seat-end-panel",
    "cabin-door-jamb-stripe",
    "cabin-door-emergency-cover",
    "cabin-door-emergency-label",
    "metro-gangway-display-housing",
    "metro-gangway-display-screen",
    "metro-network-map-frame",
    "metro-network-map-screen",
    "cabin-tv-housing",
    "cabin-tv-screen",
    "cabin-light-cove",
    "cabin-air-return",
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
                if tier == "balanced" and (lod_min == "high" or o.name.startswith(BALANCED_OMIT_PREFIXES)):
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
    if obj.name.startswith("metro-runner-"):
        # The roller's radial projection follows the linear plug stroke.
        stop, radius = obj["metro_stop"], obj["metro_radius"]
        start = math.asin(math.sin(stop)-plug_travel/radius)
        for f in [*range(frames[1]+1), end]:
            plug = min(1, f/frames[1])
            angle = math.asin(math.sin(stop)-(1-plug)*plug_travel/radius)
            obj.rotation_euler.z = -side*open_sign*(angle-start)
            obj.keyframe_insert(data_path="rotation_euler", index=2, frame=f)
        obj.rotation_euler.z = 0
    else:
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


def _select_active_verts_and_tris(mesh, keep_vert_pred):
    """Return (active_vert_indices, total_tris, active_tris) for vertices matching keep_vert_pred."""
    active_set = {v.index for v in mesh.vertices if keep_vert_pred(v)}
    total_tris = 0
    active_tris = 0
    for p in mesh.polygons:
        t = max(1, len(p.vertices) - 2)
        total_tris += t
        if all(vi in active_set for vi in p.vertices):
            active_tris += t
    return sorted(active_set), total_tris, active_tris


def _collect_locked_material_verts(mesh, locked_mats):
    """Return set of vertex indices touching any polygon whose material name is in locked_mats."""
    mats = [m.name if m else "" for m in mesh.materials]
    locked = set()
    for p in mesh.polygons:
        mn = mats[p.material_index] if 0 <= p.material_index < len(mats) else ""
        if mn in locked_mats:
            locked.update(p.vertices)
    return locked


def _collect_smooth_curved_verts(mesh, sharp_deg=35.0, min_curve_deg=2.0, locked_verts=None):
    """Return vertex indices lying on genuinely smooth curved surfaces (excluding sharp boxes & locked_verts)."""
    locked_verts = locked_verts or set()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.normal_update()
    sharp_rad = math.radians(sharp_deg)
    min_rad = math.radians(min_curve_deg)
    active = []
    for v in bm.verts:
        if v.index in locked_verts:
            continue
        for e in v.link_edges:
            if len(e.link_faces) == 2:
                f0, f1 = e.link_faces[0], e.link_faces[1]
                if f0.material_index == f1.material_index:
                    ang = f0.normal.angle(f1.normal, 0.0)
                    if min_rad < ang < sharp_rad:
                        active.append(v.index)
                        break
    bm.free()
    return active


def _bake_lod_decimate(obj, ratio, weld=False, active_verts=None, active_tris=None, total_tris=None):
    """Apply WELD (optional) + COLLAPSE DECIMATE directly to obj.data and restore crisp 35-deg sharp edges."""
    if obj.data.users > 1:
        obj.data = obj.data.copy()

    vg_name = None
    vg = None
    mesh_ratio = ratio
    if active_verts is not None:
        if len(active_verts) < 12 or not active_tris or not total_tris:
            return
        vg_name = "__MetroLODMask"
        vg = obj.vertex_groups.get(vg_name)
        if vg is not None:
            obj.vertex_groups.remove(vg)
        vg = obj.vertex_groups.new(name=vg_name)
        vg.add(active_verts, 1.0, "REPLACE")
        locked_tris = max(0, total_tris - active_tris)
        target_total = locked_tris + int(round(active_tris * ratio))
        mesh_ratio = max(0.06, min(0.96, target_total / float(max(total_tris, 1))))

    weld_mod = None
    if weld:
        weld_mod = obj.modifiers.new(name="MetroLODWeld", type="WELD")
        weld_mod.merge_threshold = 0.00001

    mod = obj.modifiers.new(name="MetroLODDecimate", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = mesh_ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {"MATERIAL", "UV", "SEAM", "SHARP"}
    if vg_name:
        mod.vertex_group = vg_name
        mod.vertex_group_factor = 1.0

    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    eo = obj.evaluated_get(dg)
    em = eo.to_mesh()
    if em and len(em.polygons) > 0:
        bm = bmesh.new()
        bm.from_mesh(em)
        bm.to_mesh(obj.data)
        bm.free()
    eo.to_mesh_clear()

    obj.modifiers.remove(mod)
    if weld_mod is not None:
        obj.modifiers.remove(weld_mod)
    if vg is not None:
        obj.vertex_groups.remove(vg)
    restore_sharp_and_smooth(obj.data, sharp_deg=35.0)


def apply_tier_decimation(obj, tier):
    """Apply exterior-preserving LOD decimation for Balanced/Low when no explicit LOD collection exists.

    Exterior skins, nose shells, livery bands, glazing, roofs, undertrays, and gangways stay
    untouched to preserve the outer look, while interior, door-leaf internal/rubber detail,
    driver cab, and below-floor assemblies simplify aggressively across Balanced and Low with
    crisp 35-deg sharp-edge restoration.
    """
    if tier == "high":
        return
    # Protect exterior skins, nose/livery/glazing profiles, curved shell linings, roofs, gangways, and contract end-caps.
    if obj.name.startswith(("metro-d-undertray", "cab-shell", "cab-face-paint", "cab-livery-paint",
                            "a-cab-apron-paint", "b-cab-accent-paint", "c-cab-cheek-",
                            "c-cab-skirt-paint", "metro-doorway-pockets-grooved",
                            "d-cab-shell", "d-cab-mask",
                            "d-cab-livery", "d-cab-gold-trim", "metro-d-flank", "metro-d-quarter-seals",
                            "d-car-lower-skin", "d-car-shoulder",
                            "car-intercar-gangway", "d-intercar-gangway", "cabin-gangway-",
                            "cabin-ceiling", "driver-cab-lining", "cabin-wall-lining",
                            "driver-cab-floor", "driver-cab-nose-deck",
                            "a-driver-cab-partition", "b-driver-cab-partition",
                            "c-driver-cab-partition", "l-driver-cab-partition",
                            "car-side-skin", "car-end-bulkhead", "car-roof", "cabin-roof-lining",
                            "train-roof-ac-housing",
                            "metro-d-sidewall-finishes", "metro-d-door-led", "d-driver-cab-partition",
                            "metro-operator-fascia", "metro-underfloor", "driver-cab-seat", "metro-cab-instruments",
                            "metro-cab-rear-panel-details",
                            "metro-cab-anti-climbers", "metro-coupler-head", "collector-shoe-body",
                            "Mesh_")):
        return
    # Allow metro-seat-windscreen (interior clamp collars) while still protecting exterior windows/seals/lights/seams/wipers
    lo_name = obj.name.lower()
    if obj.name != "metro-seat-windscreen" and any(
        k in lo_name for k in (
            "window", "windscreen", "seal", "seam", "headlight", "head-light",
            "taillight", "tail-light", "lamp", "wiper", "bumper", "mark", "livery"
        )
    ):
        return

    mesh = obj.data
    poly_count = len(mesh.polygons)
    if poly_count == 0:
        return

    # 1. Animated passenger doors: lock outer trainBody, lineLivery, glass, decals, guide journals,
    #    and sealed X boundary edges (8 mm); simplify ONLY dense rubber gaskets and inner trim/bevels.
    if DOOR_NAME_RE.search(obj.name):
        if poly_count <= 240:
            return
        locked = _collect_locked_material_verts(mesh, {"trainBody", "lineLivery", "glass", "trainGlass", "cabinDoorDecals"})
        wm = obj.matrix_world
        xs = [v.co.x for v in mesh.vertices]
        min_x, max_x = min(xs), max(xs)
        # Preserve the mounting plates as well as the shoe on D and L.
        sill, head = (.672, 2.556) if obj.name.startswith(("TrainD", "TrainL")) else (.635, 2.610)
        for v in mesh.vertices:
            wz = (wm @ v.co).z
            if wz <= sill or wz >= head or v.co.x <= min_x + 0.008 or v.co.x >= max_x - 0.008:
                locked.add(v.index)
        active_verts, total_tris, active_tris = _select_active_verts_and_tris(mesh, lambda v: v.index not in locked)
        ratio = 0.36 if tier == "balanced" else 0.22
        _bake_lod_decimate(obj, ratio, weld=False, active_verts=active_verts, active_tris=active_tris, total_tris=total_tris)
        return

    # 2. Interior glass seat windscreens (kept in Balanced, omitted in Low): keep glass exact, simplify clamps.
    if obj.name == "metro-seat-windscreen":
        locked = _collect_locked_material_verts(mesh, {"glass", "trainGlass"})
        active_verts, total_tris, active_tris = _select_active_verts_and_tris(mesh, lambda v: v.index not in locked)
        _bake_lod_decimate(obj, 0.24, weld=True, active_verts=active_verts, active_tris=active_tris, total_tris=total_tris)
        return

    if obj.name.startswith("metro-runner-"):
        # Preserve the bearing axis and roller. Simplify screw heads and box bevels.
        active, total, tris = _select_active_verts_and_tris(mesh, lambda v: .005 < v.co.xy.length < .17)
        _bake_lod_decimate(obj, .38 if tier == "balanced" else .16, weld=False,
                           active_verts=active, active_tris=tris, total_tris=total)
        return

    # 3. Preserve skirt clearance. Only D/L have a recessed lower housing.
    if obj.name.startswith("metro-door-portal"):
        wm = obj.matrix_world
        recessed = bpy.context.scene.get("metro_train_stock") in ("D", "L")
        active_verts, total_tris, active_tris = _select_active_verts_and_tris(
            mesh, lambda v: recessed or (wm @ v.co).z >= .76)
        ratio = 0.20 if tier == "balanced" else 0.12
        _bake_lod_decimate(obj, ratio, weld=True, active_verts=active_verts, active_tris=active_tris, total_tris=total_tris)
        return

    # 4. Recessed exterior crew doors: keep flat outer walls, glass, and X clearance crisp; collapse smooth fillets only.
    if obj.name.startswith("metro-crew-door"):
        locked = _collect_locked_material_verts(mesh, {"glass", "trainGlass", "lineLivery"})
        xs = [(obj.matrix_world @ v.co).x for v in mesh.vertices]
        min_x, max_x = min(xs), max(xs)
        for v in mesh.vertices:
            wx = (obj.matrix_world @ v.co).x
            if wx <= min_x + 0.005 or wx >= max_x - 0.005:
                locked.add(v.index)
        smooth_verts = _collect_smooth_curved_verts(mesh, sharp_deg=35.0, min_curve_deg=2.0, locked_verts=locked)
        smooth_set = set(smooth_verts)
        active_verts, total_tris, active_tris = _select_active_verts_and_tris(mesh, lambda v: v.index in smooth_set)
        ratio = 0.44 if tier == "balanced" else 0.28
        _bake_lod_decimate(obj, ratio, weld=False, active_verts=active_verts, active_tris=active_tris, total_tris=total_tris)
        return

    # 5. Overhead handrails: lock end-cap vertices so Type D partition socket bounds (4.091 m) stay exact.
    if obj.name.startswith("overhead-handrail"):
        if poly_count <= 48:
            return
        xs = [v.co.x for v in mesh.vertices]
        min_x, max_x = min(xs), max(xs)
        active_verts, total_tris, active_tris = _select_active_verts_and_tris(
            mesh, lambda v: (min_x + 0.15) < v.co.x < (max_x - 0.15)
        )
        ratio = 0.24 if tier == "balanced" else 0.15
        _bake_lod_decimate(obj, ratio, weld=True, active_verts=active_verts, active_tris=active_tris, total_tris=total_tris)
        return

    # 6. General interior, driver cab, and below-floor assemblies
    weld = obj.name.startswith((
        "bogie-", "underframe-", "cabin-", "seat-end-", "metro-driver-cab-console",
        "metro-door-indicators", "metro-door-guides", "d-cab-upper-projector",
    ))

    if obj.name.startswith("metro-cab-rear-panels"):
        if tier != "low":
            return
        ratio = 0.35
    elif obj.name.startswith("d-cab-upper-projector"):
        if tier != "low" or "bezel" in lo_name:
            return
        ratio = 0.50
    elif obj.name.startswith("metro-driver-cab-console"):
        ratio = 0.14 if tier == "balanced" else 0.06
    elif obj.name.startswith("metro-door-guides"):
        ratio = 0.25 if tier == "balanced" else 0.18
    elif obj.name.startswith("d-transverse-seat"):
        # Keep rolled front edge from folding diagonally across seat pan.
        ratio = 0.45 if tier == "balanced" else 0.38
    elif obj.name.startswith(("bogie-side-frame", "bogie-upper-cheek-frame")):
        # Preserve outer visible bogie silhouette cleanly.
        ratio = 0.45 if tier == "balanced" else 0.20
    elif obj.name.startswith(("bogie-wheel-tyre", "bogie-wheel-web")):
        # Keep circular wheel silhouettes smooth while dropping 48-seg tessellation to ~14-20 segs.
        ratio = 0.32 if tier == "balanced" else 0.14
    elif obj.name.startswith(("cabin-bench", "cabin-centre-pole", "metro-door-indicators", "seat-end-")):
        if poly_count <= 48:
            return
        ratio = 0.22 if tier == "balanced" else 0.12
    elif obj.name.startswith(("bogie-", "underframe-")):
        if poly_count <= 36:
            return
        ratio = 0.20 if tier == "balanced" else 0.12
    else:
        min_polys = 80 if tier == "balanced" else 36
        if poly_count <= min_polys:
            return
        ratio = 0.30 if tier == "balanced" else 0.16

    _bake_lod_decimate(obj, ratio, weld=weld)


def finalize_train_glb(path, doors, express):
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

    binary, removed = prune_collapsed_triangles(doc, memoryview(data)[28+size:])
    binary = compact_train_buffers(doc, binary)
    encoded = json.dumps(doc, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    with open(path, "wb") as out:
        out.write(struct.pack("<4sIII4s", b"glTF", 2, 28+len(encoded)+len(binary), len(encoded), b"JSON"))
        out.write(encoded)
        out.write(struct.pack("<I4s", len(binary), b"BIN\0"))
        out.write(binary)
    return removed


def prepare_driver_doors(stock, lamp):
    """Split the mirrored panel in the export scene only. Keep passenger clips independent."""
    if lamp not in ("head", "tail") or stock == "D":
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

        if o.name.startswith("metro-runner-"):
            side = int(o["metro_side"])
            create_door_action(o, "OpenPlus" if side > 0 else "OpenMinus", tuple(o.location),
                               side, o["metro_open_sign"], 0, o["metro_plug_travel"])
        elif DOOR_NAME_RE.search(o.name):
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
    final_tris -= finalize_train_glb(out_glb, door_infos, stock_cls == "D")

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
