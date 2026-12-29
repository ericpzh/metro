"""Silhouette- & shading-preserving triangle reduction for Blender 5.3 train models.

Runs two safe passes on static non-contract fittings while keeping exterior skins,
doors, guides, glazing, screens, labels, louvers, and walkthrough-contract meshes crisp:
  Pass 1 — Lossless weld (0.05 mm) + coplanar dissolve (<= 1.2 deg, delimited by MATERIAL/UV/SEAM/SHARP).
  Pass 2 — Smooth-curvature-only collapse decimation:
           * Builds a per-object vertex group selecting ONLY vertices on genuinely curved smooth
             surfaces (adjacent smooth edges with dihedral angle 1.5..35 deg), leaving flat sharp-edged
             boxes, louver slats, rectangular bezels, and switch plates 100% locked (weight 0).
           * Runs MATERIAL/UV/SEAM/SHARP-delimited COLLAPSE targeting smooth vertices only.
           * Restores crisp sharp edges (>= 35 deg & material seams) and polygon smooth flags so
             flat faces and 90-deg rims never turn blobby.
"""

import argparse
import math
import os
import sys
import time
import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DOOR_NAME_RE, EXPORT_COLLECTIONS, emit_json, parse_script_args

GLASS_MATS = {"glass", "trainGlass", "cabPanelGlass"}

# Meshes that must remain 100% untouched (exterior skins, doors, guides, glazing, walkthrough contracts).
PROTECTED_PREFIXES = (
    "cab-shell", "d-cab-shell", "d-cab-livery", "d-cab-mask", "d-cab-gold-trim",
    "cab-face-paint", "cab-livery-paint", "a-cab-apron-paint", "b-cab-accent-paint",
    "c-cab-cheek-", "c-cab-skirt-paint", "car-side-skin", "d-car-sill", "d-car-lower-skin",
    "car-end-bulkhead", "car-roof", "cabin-roof", "cabin-ceiling", "cabin-wall-lining",
    "driver-cab-lining", "metro-underfloor", "metro-d-undertray", "metro-d-flank",
    "metro-d-quarter-seals", "metro-d-sidewall-finishes", "d-driver-cab-partition",
    "overhead-handrail", "d-transverse-seat", "metro-door-guides", "metro-operator-fascia",
    "metro-doorway-pockets-grooved",
    "driver-cab-seat", "metro-cab-rear-panels", "metro-cab-rear-panel-details", "metro-crew-door", "car-intercar-gangway", "d-intercar-gangway",
    "cabin-aisle-floor", "cabin-floor", "metro-gangway-threshold",
    "bogie-upper-cheek-frame", "bogie-side-frame",
    "cabin-centre-pole", "bogie-wheel-tyre", "bogie-wheel-web", "bogie-axle",
    "train-roof-ac-housing",
)

PROTECTED_SUBSTRS = (
    "window", "seal", "livery", "mark", "headlight", "taillight", "lamp",
    "display-screen", "route-display", "tv-screen", "tv-housing", "network-map",
    "gangway-display", "label", "stripe", "artwork", "bumper-grille", "wiper",
)

# Target collapse ratios applied ONLY to smooth curved vertices (flat boxes/louvers are masked out).
# (prefix_tuple, smooth_ratio, min_smooth_verts)
COLLAPSE_TIERS = [
    # Tiny <= 5 cm circular hardware, bolts, indicator rings, strap pivots, cab micro-controls, conduits
    ((
        "bogie-wheel-face-bolt",
        "metro-cabinet-hardware",
        "metro-bogie-hardware",
        "metro-underframe-piping",
        "metro-coupler-details",
        "metro-hvac-screens",
        "metro-door-indicators",
        "metro-handle-pivots",
        "metro-driver-cab-micro-controls",
        "metro-d-undertray-fittings",
        "metro-d-sidewall-vents",
        "underframe-vent",
    ), 0.38, 24),
    # High-segment curved interior fittings, hanging straps, benches, seat rails/grips, pole flanges, springs
    ((
        "metro-door-portal",
        "metro-seat-windscreen",
        "metro-interior-mounts",
        "hanging-strap",
        "cabin-bench",
        "seat-end-grip",
        "seat-end-handrail",
        "seat-end-trim",
        "seat-end-panel",
        "cabin-ring-light",
        "cabin-centre-grip",
        "cabin-centre-pole",
        "cabin-rail-hanger",
        "cabin-pole-foot",
        "metro-cab-partition-fittings",
        "metro-pillar-fittings",
        "metro-light-housings",
        "d-seatback-grab-handle",
        "d-seat-armrest",
        "d-seat-pair-base",
        "bogie-primary-coil-spring",
        "bogie-damper-",
        "bogie-bearing-",
        "bogie-trailing-arm-",
        "bogie-brake-",
        "underframe-air-reservoir",
        "underframe-tank-strap",
    ), 0.45, 32),
    # Hero wheelsets, underframe, console, doorway pockets (gentle smooth reduction)
    ((
        "bogie-wheel-tyre",
        "bogie-wheel-web",
        "bogie-axle",
        "bogie-",
        "underframe-",
        "metro-driver-cab-console-hero",
        "metro-doorway-pockets-grooved",
    ), 0.65, 48),
]


def is_protected(col_name, obj_name):
    if col_name in ("DoorsPlus", "DoorsMinus"):
        return True
    if DOOR_NAME_RE.search(obj_name):
        return True
    if obj_name.startswith(PROTECTED_PREFIXES):
        return True
    if obj_name in ("metro-seat-windscreen", "metro-hvac-screens"):
        return False
    lo = obj_name.lower()
    return any(k in lo for k in PROTECTED_SUBSTRS)


def target_tier(obj_name):
    for prefixes, ratio, min_sv in COLLAPSE_TIERS:
        if obj_name.startswith(prefixes):
            return ratio, min_sv
    return 0.65, 64


def restore_sharp_and_smooth(mesh, sharp_deg=35.0):
    """Set crisp Blender 5.3 sharp_edge attribute on creases >= sharp_deg and material boundaries,
    while marking flat-bounded polygons flat and curved polygons smooth."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    sharp_rad = math.radians(sharp_deg)
    planar_rad = math.radians(2.0)

    # First classify each edge as sharp vs smooth
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if f0.material_index != f1.material_index:
                e.smooth = False
            else:
                ang = f0.normal.angle(f1.normal, 0.0)
                e.smooth = ang < sharp_rad
        else:
            e.smooth = False

    # A face should be smooth iff at least one of its edges is a genuinely curved smooth edge (2..35 deg)
    for f in bm.faces:
        has_curve = False
        for e in f.edges:
            if e.smooth and len(e.link_faces) == 2:
                ang = e.link_faces[0].normal.angle(e.link_faces[1].normal, 0.0)
                if ang > planar_rad:
                    has_curve = True
                    break
        f.smooth = has_curve

    bm.to_mesh(mesh)
    bm.free()

    # Explicitly sync Blender 5.3 edge attribute `sharp_edge` for glTF exporter split-normal accuracy
    if "sharp_edge" in mesh.attributes:
        mesh.attributes.remove(mesh.attributes["sharp_edge"])
    sharp_attr = mesh.attributes.new("sharp_edge", "BOOLEAN", "EDGE")
    bm2 = bmesh.new()
    bm2.from_mesh(mesh)
    bm2.edges.ensure_lookup_table()
    bm2.normal_update()
    flags = []
    for e in bm2.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            is_sharp = (f0.material_index != f1.material_index) or (f0.normal.angle(f1.normal, 0.0) >= sharp_rad)
        else:
            is_sharp = True
        flags.append(is_sharp)
    bm2.free()
    sharp_attr.data.foreach_set("value", flags)
    mesh.update()


def planar_clean_and_find_smooth_verts(obj, sharp_deg=35.0, planar_deg=1.2):
    """Weld coincident splits, dissolve coplanar faces, and return indices of vertices on curved smooth surfaces."""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.00005)
    bm.normal_update()

    sharp_rad = math.radians(sharp_deg)
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            e.smooth = (f0.material_index == f1.material_index) and (f0.normal.angle(f1.normal, 0.0) < sharp_rad)
        else:
            e.smooth = False

    bmesh.ops.dissolve_limit(
        bm,
        angle_limit=math.radians(planar_deg),
        use_dissolve_boundaries=False,
        verts=bm.verts[:],
        edges=bm.edges[:],
        delimit={"MATERIAL", "UV", "SEAM", "SHARP"},
    )
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons, quad_method="BEAUTY", ngon_method="BEAUTY")

    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.normal_update()

    # Identify vertices belonging to genuinely curved smooth surfaces (exclude glass & pure sharp-box verts!)
    mats = [m.name if m else "" for m in mesh.materials]
    min_curve_rad = math.radians(2.0)
    smooth_vert_indices = []
    smooth_tri_count = 0

    curved_faces = set()
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if f0.material_index == f1.material_index:
                mname = mats[f0.material_index] if 0 <= f0.material_index < len(mats) else ""
                if mname in GLASS_MATS:
                    continue
                ang = f0.normal.angle(f1.normal, 0.0)
                if min_curve_rad < ang < sharp_rad:
                    curved_faces.add(f0)
                    curved_faces.add(f1)

    for f in curved_faces:
        smooth_tri_count += max(1, len(f.verts) - 2)

    for v in bm.verts:
        # Vertex is eligible if it touches a curved smooth edge AND does not touch any glass face
        touches_glass = any(
            (mats[f.material_index] if 0 <= f.material_index < len(mats) else "") in GLASS_MATS
            for f in v.link_faces
        )
        if touches_glass:
            continue
        has_curved_edge = False
        for e in v.link_edges:
            if len(e.link_faces) == 2:
                f0, f1 = e.link_faces[0], e.link_faces[1]
                if f0.material_index == f1.material_index:
                    ang = f0.normal.angle(f1.normal, 0.0)
                    if min_curve_rad < ang < sharp_rad:
                        has_curved_edge = True
                        break
        if has_curved_edge:
            smooth_vert_indices.append(v.index)

    bm.to_mesh(mesh)
    bm.free()
    restore_sharp_and_smooth(mesh, sharp_deg=sharp_deg)
    return smooth_vert_indices, smooth_tri_count


def apply_smooth_only_decimate(obj, smooth_vert_indices, smooth_ratio, total_tris, smooth_tris):
    """Decimate ONLY the smooth-curved vertices via vertex group so flat boxes/louvers stay untouched."""
    vg_name = "__MetroSmoothOpt"
    vg = obj.vertex_groups.get(vg_name)
    if vg is not None:
        obj.vertex_groups.remove(vg)
    vg = obj.vertex_groups.new(name=vg_name)
    vg.add(smooth_vert_indices, 1.0, "REPLACE")

    # Compute whole-mesh DECIMATE ratio that reduces only the smooth_tris portion by smooth_ratio
    locked_tris = max(0, total_tris - smooth_tris)
    target_total = locked_tris + int(round(smooth_tris * smooth_ratio))
    mesh_ratio = max(0.20, min(0.96, target_total / float(max(total_tris, 1))))

    mod = obj.modifiers.new(name="MetroOptimizeSmooth", type="DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = mesh_ratio
    mod.use_collapse_triangulate = True
    mod.delimit = {"MATERIAL", "UV", "SEAM", "SHARP"}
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
    obj.vertex_groups.remove(vg)
    restore_sharp_and_smooth(obj.data, sharp_deg=35.0)


def lossless_planar_dissolve(obj, planar_deg=0.1):
    """Strictly lossless coplanar cleanup: dissolves strictly coplanar (<= 0.1 deg) flat
    subdivisions delimited by MATERIAL/UV/SEAM/SHARP while preserving custom normals,
    original smooth/flat flags, and sharp_edge creases."""
    mesh = obj.data
    if getattr(mesh, "has_custom_normals", False):
        return

    t_before = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
    if t_before == 0:
        return

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # Sync existing sharp_edge attribute into bmesh edge.smooth before dissolving
    sharp_attr = mesh.attributes.get("sharp_edge")
    if sharp_attr is not None and sharp_attr.domain == "EDGE" and len(sharp_attr.data) == len(bm.edges):
        for e, item in zip(bm.edges, sharp_attr.data):
            if item.value:
                e.smooth = False
    bm.normal_update()

    rad = math.radians(planar_deg)
    # Never dissolve across material seams, smooth/flat transitions, boundaries, or sharp edges
    cand_edges = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            f0, f1 = e.link_faces[0], e.link_faces[1]
            if (
                e.smooth
                and f0.material_index == f1.material_index
                and f0.smooth == f1.smooth
                and f0.normal.angle(f1.normal, 0.0) <= rad
            ):
                cand_edges.append(e)
            elif f0.material_index != f1.material_index or f0.smooth != f1.smooth:
                e.smooth = False
        else:
            e.smooth = False

    if not cand_edges:
        bm.free()
        return

    bmesh.ops.dissolve_limit(
        bm,
        angle_limit=rad,
        use_dissolve_boundaries=False,
        verts=bm.verts[:],
        edges=cand_edges,
        delimit={"MATERIAL", "UV", "SEAM", "SHARP"},
    )
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons, quad_method="BEAUTY", ngon_method="BEAUTY")

    t_after = sum(max(1, len(f.verts) - 2) for f in bm.faces)
    if len(bm.faces) > 0 and t_after < t_before:
        bm.to_mesh(mesh)
        mesh.update()
    bm.free()


def optimize_scene(dry_run=False, ratio_scale=1.0, lossless_only=False):
    t0 = time.perf_counter()
    scene = bpy.context.scene
    slug = str(scene.get("metro_train_slug", ""))

    objs = []
    seen = set()
    for col_name in EXPORT_COLLECTIONS:
        col = bpy.data.collections.get(col_name)
        if not col:
            continue
        for o in col.all_objects:
            if o.type == "MESH" and o.name not in seen and not (o.hide_viewport and o.hide_render):
                seen.add(o.name)
                objs.append((col_name, o))

    before_tris = 0
    after_tris = 0
    savings = []

    for col_name, obj in objs:
        mesh = obj.data
        t_before = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        before_tris += t_before

        if is_protected(col_name, obj.name) or len(mesh.polygons) == 0 or mesh.users > 1:
            after_tris += t_before
            continue

        mats = [m.name if m else "" for m in mesh.materials]
        if mats and all(mn in GLASS_MATS for mn in mats):
            after_tris += t_before
            continue

        if not dry_run:
            if lossless_only:
                lossless_planar_dissolve(obj, planar_deg=0.1)
            else:
                smooth_ratio, min_sv = target_tier(obj.name)
                smooth_ratio = max(0.20, min(0.95, smooth_ratio * ratio_scale))
                smooth_verts, smooth_tris = planar_clean_and_find_smooth_verts(obj, sharp_deg=35.0, planar_deg=1.2)
                t_mid = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
                if len(smooth_verts) >= min_sv and smooth_tris >= 36:
                    apply_smooth_only_decimate(obj, smooth_verts, smooth_ratio, t_mid, smooth_tris)

        t_after = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        after_tris += t_after
        if t_before > t_after:
            savings.append((t_before - t_after, t_before, t_after, col_name, obj.name))

    savings.sort(reverse=True)
    removed = before_tris - after_tris
    return {
        "ok": True,
        "slug": slug,
        "before_tris": before_tris,
        "after_tris": after_tris,
        "removed_tris": removed,
        "reduction_pct": round((removed / before_tris) * 100.0, 2) if before_tris else 0.0,
        "elapsed_s": round(time.perf_counter() - t0, 2),
        "top_reduced": [
            {"obj": n, "col": c, "before": b, "after": a, "removed": r, "pct": round(r / max(b, 1) * 100.0, 1)}
            for r, b, a, c, n in savings[:15]
        ],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", default="")
    parser.add_argument("--out-blend", default="")
    parser.add_argument("--save", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--ratio-scale", type=float, default=1.0)
    parser.add_argument("--lossless-only", action="store_true")
    args = parser.parse_args(parse_script_args())

    if args.blend:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(args.blend))

    res = optimize_scene(dry_run=args.dry_run, ratio_scale=args.ratio_scale, lossless_only=args.lossless_only)

    if not args.dry_run:
        if args.out_blend:
            os.makedirs(os.path.dirname(os.path.abspath(args.out_blend)), exist_ok=True)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.out_blend), compress=True)
            res["saved_to"] = os.path.abspath(args.out_blend)
        elif args.save:
            bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath, compress=True)
            res["saved_to"] = bpy.data.filepath

    emit_json(res)


if __name__ == "__main__":
    main()
