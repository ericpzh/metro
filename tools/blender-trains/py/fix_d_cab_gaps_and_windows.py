"""Fix Type D cab lower-cheek model gaps and open full see-through cab quarter windows.

1. Seals all unintended T-junction crack loops on d-cab-shell (including the two prominent
   vertical slits at u=8.181 and u=7.031 on both sides) and re-applies smooth analytic normals.
2. Closes the misaligned legacy quarter-window cutouts in d-cab-shell and driver-cab-lining.
3. Cuts exact matching 4-sided swept-trapezoid openings aligned with d-cab-quarter-window-glass
   through d-cab-shell, driver-cab-lining, and d-cab-livery (preserving Euler V - E + F = -2).
4. Switches d-cab-quarter-window-glass* from opaque quarterLightTint to transparent glass
   (matching d-cab-windscreen) and rebuilds metro-d-quarter-seals as a hollow perimeter reveal
   hugging driver-cab-lining with zero solid backing faces blocking the view.
"""

import os
import sys
from collections import Counter
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PY_DIR = os.path.dirname(os.path.abspath(__file__))
if PY_DIR not in sys.path:
    sys.path.insert(0, PY_DIR)
import polish_surfaces


def ordered_boundary_loop(mesh_obj):
    """Return ordered 3D world-space perimeter loop of a single-holeless patch mesh (like glass)."""
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    b_edges = [e for e in bm.edges if e.is_boundary]
    adj = {}
    for e in b_edges:
        v0, v1 = e.verts[0], e.verts[1]
        adj.setdefault(v0, []).append(v1)
        adj.setdefault(v1, []).append(v0)
    start = b_edges[0].verts[0]
    loop_v = [start]
    prev_v, cur_v = None, start
    while True:
        nxts = [v for v in adj.get(cur_v, []) if v != prev_v]
        if not nxts or nxts[0] == start:
            break
        prev_v, cur_v = cur_v, nxts[0]
        loop_v.append(cur_v)
    wm = mesh_obj.matrix_world
    pts = [wm @ v.co for v in loop_v]
    bm.free()
    return pts


def extract_quarter_window_spec(glass_obj, side, end):
    """Extract ordered 4 corners (C0..C3), cutting planes, average outward normal, and perimeter loop."""
    wm = glass_obj.matrix_world
    rot3 = wm.to_3x3()
    bm = bmesh.new()
    bm.from_mesh(glass_obj.data)
    bm.faces.ensure_lookup_table()

    # Average outward normal
    n_sum = Vector((0.0, 0.0, 0.0))
    for f in bm.faces:
        n_sum += (rot3 @ f.normal).normalized()
    n_avg = n_sum.normalized()
    if n_avg.y * side < 0 and n_avg.z < 0:
        n_avg = -n_avg

    # The 4 corners of the quad grid have exactly 1 linked face
    corner_verts = [v for v in bm.verts if len(v.link_faces) == 1]
    if len(corner_verts) != 4:
        # Fallback: pick 4 boundary vertices with sharpest angle
        raise RuntimeError(f"Expected 4 corner verts on {glass_obj.name}, got {len(corner_verts)}")
    corners = [wm @ v.co for v in corner_verts]
    ctr = sum(corners, Vector((0.0, 0.0, 0.0))) / 4.0

    # Order corners counter-clockwise around ctr when viewed from outside (+n_avg)
    ref_u = (corners[0] - ctr)
    ref_u -= n_avg * ref_u.dot(n_avg)
    ref_u.normalize()
    ref_v = n_avg.cross(ref_u).normalized()

    import math
    def angle_of(p):
        d = p - ctr
        return math.atan2(d.dot(ref_v), d.dot(ref_u))

    corners.sort(key=angle_of)

    bm.free()
    loop_pts = ordered_boundary_loop(glass_obj)
    # Orient loop_pts counter-clockwise around n_avg
    area_vec = Vector((0.0, 0.0, 0.0))
    for i in range(len(loop_pts)):
        a = loop_pts[i] - ctr
        b = loop_pts[(i + 1) % len(loop_pts)] - ctr
        area_vec += a.cross(b)
    if area_vec.dot(n_avg) < 0:
        loop_pts.reverse()

    # Build 4 inward-pointing cutting planes anchored to the OUTERMOST extent of the curved
    # loop_pts along each edge normal so curved edges never bow outside the flat cutting planes.
    def planes_with_pad(pad):
        out = []
        for k in range(4):
            c0 = corners[k]
            c1 = corners[(k + 1) % 4]
            edge = (c1 - c0).normalized()
            n_in = n_avg.cross(edge).normalized()
            if (ctr - c0).dot(n_in) < 0:
                n_in = -n_in
            min_proj = min((p - c0).dot(n_in) for p in loop_pts)
            p_co = c0 + n_in * (min_proj - pad)
            out.append((p_co, n_in))
        return out

    return {
        "corners": corners,
        "center": ctr,
        "normal": n_avg,
        "planes": planes_with_pad(0.006),
        "planes_livery": planes_with_pad(0.001),
        "loop": loop_pts,
    }


def apply_d_shell_normals(shell):
    """Apply exact analytic d_nose_normal / section_normal shading without running restore_d_bottom."""
    mesh = shell.data
    wm = shell.matrix_world
    rot3 = wm.to_3x3()
    local = rot3.transposed()
    for p in mesh.polygons:
        p.use_smooth = True
    if "custom_normal" in mesh.attributes:
        mesh.attributes.remove(mesh.attributes["custom_normal"])
    mesh.update()
    normals = []
    for loop in mesh.loops:
        p = wm @ mesh.vertices[loop.vertex_index].co
        n = mesh.corner_normals[loop.index].vector.copy()
        if abs(p.x) > 5.4501:
            n = (local @ polish_surfaces.d_nose_normal(p, rot3 @ n)).normalized()
        else:
            target = (local @ polish_surfaces.section_normal("D", p)).normalized()
            if n.dot(target) > 0.85:
                n = target
        normals.append(n)
    mesh.normals_split_custom_set(normals)
    mesh.update()


def open_edge_components(bm):
    open_e = [e for e in bm.edges if len(e.link_faces) == 1]
    visited = set()
    comps = []
    for e in open_e:
        if e in visited:
            continue
        stack = [e]
        comp = []
        while stack:
            cur = stack.pop()
            if cur in visited:
                continue
            visited.add(cur)
            comp.append(cur)
            for v in cur.verts:
                for ne in v.link_edges:
                    if len(ne.link_faces) == 1 and ne not in visited:
                        stack.append(ne)
        comps.append(comp)
    return comps


def fill_component_with_adjacent_mat(bm, comp_edges, outward_ref=None):
    """Fill an open-edge loop with triangulated faces matching adjacent face materials and orientation."""
    adj_mats = Counter()
    adj_n_sum = Vector((0.0, 0.0, 0.0))
    for e in comp_edges:
        for f in e.link_faces:
            adj_mats[f.material_index] += 1
            adj_n_sum += f.normal
    mat_idx = adj_mats.most_common(1)[0][0] if adj_mats else 0

    res = bmesh.ops.holes_fill(bm, edges=comp_edges, sides=0)
    new_faces = list(res.get("faces", []))
    if not new_faces:
        # Direct ordered-cycle face fill for thin lens-shaped T-junction cracks that holes_fill skips
        adj = {}
        for e in comp_edges:
            v0, v1 = e.verts[0], e.verts[1]
            adj.setdefault(v0, []).append(v1)
            adj.setdefault(v1, []).append(v0)
        if adj and all(len(nb) == 2 for nb in adj.values()):
            start = next(iter(adj))
            loop_v = [start]
            prev_v, cur_v = None, start
            while True:
                nxts = [v for v in adj[cur_v] if v != prev_v]
                if not nxts or nxts[0] == start or len(loop_v) > len(adj):
                    break
                prev_v, cur_v = cur_v, nxts[0]
                loop_v.append(cur_v)
            if len(loop_v) >= 3:
                try:
                    new_faces = [bm.faces.new(loop_v)]
                except ValueError:
                    new_faces = []
    if not new_faces:
        try:
            res2 = bmesh.ops.contextual_create(bm, geom=comp_edges)
            new_faces = list(res2.get("faces", []))
        except Exception:
            new_faces = []
    if not new_faces:
        return 0

    tri_res = bmesh.ops.triangulate(bm, faces=new_faces)
    tri_faces = [f for f in tri_res.get("faces", new_faces) if f.is_valid]
    bm.normal_update()

    ref_n = adj_n_sum.normalized() if adj_n_sum.length > 1e-6 else outward_ref
    for f in tri_faces:
        f.material_index = mat_idx
        f.smooth = True
        if ref_n is not None and f.normal.dot(ref_n) < 0:
            f.normal_flip()
    return len(tri_faces)


def cut_trapezoid_opening(bm, end, side, spec, u_pad=0.35, planes_key="planes"):
    """Bisect mesh faces near the quarter window with the 4 window planes and delete interior faces."""
    corners = spec["corners"]
    planes = spec[planes_key]
    us = [end * p.x for p in corners]
    zs = [p.z for p in corners]
    u_lo, u_hi = min(us) - u_pad, max(us) + u_pad
    z_lo, z_hi = min(zs) - 0.25, max(zs) + 0.25

    for p_co, p_no in planes:
        cand_faces = []
        for f in bm.faces:
            c = f.calc_center_median()
            u = end * c.x
            if c.y * side < 0.35:
                continue
            if u < u_lo or u > u_hi or c.z < z_lo or c.z > z_hi:
                continue
            cand_faces.append(f)
        if not cand_faces:
            continue
        cand_edges = {e for f in cand_faces for e in f.edges}
        cand_verts = {v for f in cand_faces for v in f.verts}
        bmesh.ops.bisect_plane(
            bm,
            geom=list(cand_verts) + list(cand_edges) + cand_faces,
            plane_co=p_co,
            plane_no=p_no,
        )

    dead_faces = []
    for f in bm.faces:
        c = f.calc_center_median()
        if c.y * side < 0.35:
            continue
        if all((c - p_co).dot(p_no) > 1e-4 for p_co, p_no in planes):
            dead_faces.append(f)
    if dead_faces:
        bmesh.ops.delete(bm, geom=dead_faces, context="FACES")
    loose_v = [v for v in bm.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
    return len(dead_faces)


def fix_shell(shell, end, qw_specs):
    me = shell.data
    wm = shell.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # 1. Seal ALL unintended crack loops AND the 2 old legacy quarter-window cutouts
    filled_cracks = 0
    filled_old_qw = 0
    for comp in open_edge_components(bm):
        pts = [v.co for e in comp for v in e.verts]
        us = [end * p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        u_min, u_max = min(us), max(us)
        y_min, y_max = min(ys), max(ys)
        z_min, z_max = min(zs), max(zs)

        # Keep rear seam (u ~ 5.45)
        if u_max <= 5.47:
            continue
        # Keep crew doors (u in [5.50, 6.40], large loop)
        if len(comp) >= 40 and u_min >= 5.50 and u_max <= 6.40:
            continue
        # Keep front windscreen (straddles y=0, u > 7.7, large loop)
        if len(comp) >= 60 and y_min < -0.3 and y_max > 0.3 and u_min > 7.7:
            continue

        # Everything else is either an unintended cheek/hull crack (len <= 20)
        # or one of the 2 old misaligned quarter-window cutouts (u in [7.0, 8.2], |y| > 0.7)
        n_new = fill_component_with_adjacent_mat(bm, comp)
        if len(comp) >= 40:
            filled_old_qw += n_new
        else:
            filled_cracks += n_new

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)

    # 2. Cut the exact new 4-sided swept-trapezoid openings matching d-cab-quarter-window-glass
    cut_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()

    apply_d_shell_normals(shell)
    return {"filledCracks": filled_cracks, "filledOldQw": filled_old_qw, "cutQwFaces": cut_total}


def fix_lining(lining, end, qw_specs):
    me = lining.data
    wm = lining.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # 1. Close the 2 old misaligned quarter-window cutouts (and small lining cracks in the upper cab)
    filled = 0
    for comp in open_edge_components(bm):
        pts = [v.co for e in comp for v in e.verts]
        us = [end * p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        u_min, u_max = min(us), max(us)
        y_min, y_max = min(ys), max(ys)
        z_min, z_max = min(zs), max(zs)

        # Keep outer boundary / floor seam, crew doors, and front windscreen
        if u_min <= 5.46 or (len(comp) >= 40 and u_max <= 6.40):
            continue
        if len(comp) >= 60 and y_min < -0.3 and y_max > 0.3 and u_min > 7.7:
            continue
        # Only patch upper-cab openings (z_max > 1.8) in the quarter-window / upper-side zone
        if z_max > 1.8 and u_min > 6.8 and (y_min > 0.25 or y_max < -0.25):
            filled += fill_component_with_adjacent_mat(bm, comp)

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)

    # 2. Cut the exact matching 4-sided quarter-window openings
    cut_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return {"filledOldQw": filled, "cutQwFaces": cut_total}


def fix_livery(liv, end, qw_specs):
    """Widen the two pierced holes in d-cab-livery to match the exact 4-sided quarter windows,
    preserving Euler characteristic V - E + F = -2."""
    me = liv.data
    wm = liv.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    cut_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bm.normal_update()
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = e.calc_face_angle(0.0) < 0.785

    euler = len(bm.verts) - len(bm.edges) + len(bm.faces)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if "custom_normal" in me.attributes:
        me.attributes.remove(me.attributes["custom_normal"])
    me.update()
    if euler != -2:
        raise RuntimeError(f"d-cab-livery Euler characteristic expected -2, got {euler}")
    return {"cutQwFaces": cut_total, "euler": euler}


def rebuild_hollow_quarter_seals(lining, qw_specs):
    """Rebuild metro-d-quarter-seals as an open hollow dark-rubber window frame/reveal
    connecting the outer gasket cleanly into driver-cab-lining with ZERO solid backing faces."""
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name == "metro-d-quarter-seals":
            bpy.data.objects.remove(o, do_unlink=True)

    lwm = lining.matrix_world
    lin_tree = BVHTree.FromPolygons(
        [lwm @ v.co for v in lining.data.vertices],
        [p.vertices[:] for p in lining.data.polygons],
    )

    bm = bmesh.new()
    rubber_mat = bpy.data.materials.get("rubber") or bpy.data.materials["trainDark"]
    dark_mat = bpy.data.materials.get("trainDark") or rubber_mat

    for side in (-1.0, 1.0):
        spec = qw_specs[side]
        loop_pts = spec["loop"]
        n_avg = spec["normal"]
        ctr = spec["center"]
        n_pts = len(loop_pts)

        # Outer ring sits cleanly at the glass perimeter (+2 mm outward into the exterior seal)
        # Inner ring follows driver-cab-lining smoothly (+2.5 mm cab-ward of the lining face)
        outer_v = []
        inner_v = []
        bezel_v = []
        for p in loop_pts:
            out_rad = (p - ctr)
            out_rad -= n_avg * out_rad.dot(n_avg)
            out_rad = out_rad.normalized() if out_rad.length > 1e-6 else Vector((0, 0, 0))
            p_top = p + n_avg * 0.002

            # Sample nearest point on driver-cab-lining just outside the cut opening
            probe = p + out_rad * 0.022 - n_avg * 0.031
            loc, _, _, _ = lin_tree.find_nearest(probe)
            if loc is not None:
                lin_depth = (p - loc).dot(n_avg)
                depth = max(0.028, min(0.046, lin_depth + 0.006))
            else:
                depth = 0.036
            p_bot = p - n_avg * depth

            # Interior trim bezel extends 18 mm outward, sitting 5 mm proud of curved lining so
            # straight bezel chords never dip behind convex interior lining facets.
            bez_probe = p + out_rad * 0.018 - n_avg * 0.031
            loc_b, _, _, _ = lin_tree.find_nearest(bez_probe)
            if loc_b is not None:
                bez_depth = max(0.028, min(0.046, (p - loc_b).dot(n_avg) + 0.005))
            else:
                bez_depth = depth
            p_bez = p + out_rad * 0.018 - n_avg * bez_depth

            outer_v.append(bm.verts.new(p_top))
            inner_v.append(bm.verts.new(p_bot))
            bezel_v.append(bm.verts.new(p_bez))

        for i in range(n_pts):
            j = (i + 1) % n_pts
            # 1) Tunnel wall facing inward toward window center
            q = (outer_v[i], outer_v[j], inner_v[j], inner_v[i])
            mid = (outer_v[i].co + outer_v[j].co) * 0.5
            in_dir = (ctr - mid)
            fn = (q[1].co - q[0].co).cross(q[3].co - q[0].co)
            if fn.dot(in_dir) < 0:
                q = q[::-1]
            f = bm.faces.new(q)
            f.material_index = 0
            f.smooth = False

            # 2) Thin interior trim flange facing into the cab (-n_avg) to frame the cut opening cleanly
            qb = (inner_v[i], inner_v[j], bezel_v[j], bezel_v[i])
            fnb = (qb[1].co - qb[0].co).cross(qb[3].co - qb[0].co)
            if fnb.dot(-n_avg) < 0:
                qb = qb[::-1]
            fb = bm.faces.new(qb)
            fb.material_index = 0
            fb.smooth = False

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    me = bpy.data.meshes.new("metro-d-quarter-seals")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(rubber_mat)
    me.materials.append(dark_mat)
    obj = bpy.data.objects.new("metro-d-quarter-seals", me)
    col = bpy.data.collections.get("TrainBody") or bpy.context.scene.collection
    col.objects.link(obj)
    return len(me.polygons)


def make_quarter_glass_transparent():
    glass_mat = bpy.data.materials["glass"]
    changed = []
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name.startswith("d-cab-quarter-window-glass"):
            o.data.materials.clear()
            o.data.materials.append(glass_mat)
            for p in o.data.polygons:
                p.material_index = 0
            o.data.update()
            changed.append(o.name)
    # Clean up unused opaque quarterLightTint material
    old_tint = bpy.data.materials.get("quarterLightTint")
    if old_tint and old_tint.users == 0:
        bpy.data.materials.remove(old_tint)
    return changed


def process_cab(blend_path, end):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    shell = bpy.data.objects["d-cab-shell"]
    lining = bpy.data.objects["driver-cab-lining"]
    liv = bpy.data.objects["d-cab-livery"]

    qw_specs = {}
    for side in (-1.0, 1.0):
        g_obj = next(
            o for o in bpy.data.objects
            if o.type == "MESH"
            and o.name.startswith("d-cab-quarter-window-glass")
            and any((o.matrix_world @ v.co).y * side > 0.5 for v in o.data.vertices)
        )
        qw_specs[side] = extract_quarter_window_spec(g_obj, side, end)

    s_shell = fix_shell(shell, end, qw_specs)
    s_lin = fix_lining(lining, end, qw_specs)
    s_liv = fix_livery(liv, end, qw_specs)
    n_seals = rebuild_hollow_quarter_seals(lining, qw_specs)
    g_changed = make_quarter_glass_transparent()

    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    print(f"Fixed {os.path.basename(blend_path)}: shell={s_shell} lining={s_lin} livery={s_liv} seals={n_seals} glass={g_changed}")


def main():
    process_cab("blender/trains/type-d/train-d-cab-lead.blend", +1.0)
    process_cab("blender/trains/type-d/train-d-cab-trail.blend", -1.0)


if __name__ == "__main__":
    main()
