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

    # Local 2D tangent frame for exact curved-polygon quarter-window closure
    ref_u = (corners[0] - ctr)
    ref_u -= n_avg * ref_u.dot(n_avg)
    ref_u.normalize()
    ref_v = n_avg.cross(ref_u).normalized()

    def target_loop(normal_offset):
        # Offset purely along n_avg so the inner boundary stays at exact sd = 0.0 in the
        # window tangent plane (tucked ~3.2 mm behind the seal inner rim and 11-45 mm inside outer skirt).
        return [p + n_avg * normal_offset for p in loop_pts]

    return {
        "corners": corners,
        "center": ctr,
        "normal": n_avg,
        "ref_u": ref_u,
        "ref_v": ref_v,
        "planes": planes_with_pad(0.006),
        "planes_livery": planes_with_pad(0.001),
        "loop": loop_pts,
        "target_livery": target_loop(-0.0068),
        "target_shell": target_loop(-0.0132),
        "target_lining": target_loop(-0.0285),
    }


def _to2d(p, ctr, ref_u, ref_v):
    d = p - ctr
    return (d.dot(ref_u), d.dot(ref_v))


def _project_onto_closed_poly2d(q, poly2d, cum_len, total_len):
    """Return (signed_dist, s_param, seg_idx, seg_t) of 2D point q relative to CCW closed polygon."""
    import math
    x, y = q
    n = len(poly2d)
    inside = False
    for i in range(n):
        x1, y1 = poly2d[i]
        x2, y2 = poly2d[(i + 1) % n]
        if ((y1 > y) != (y2 > y)) and (x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1):
            inside = not inside
    best_d = 1e9
    best_s = 0.0
    best_i = 0
    best_t = 0.0
    for i in range(n):
        x1, y1 = poly2d[i]
        x2, y2 = poly2d[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        l2 = dx * dx + dy * dy
        t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / l2)) if l2 > 0 else 0.0
        d = math.hypot(x1 + t * dx - x, y1 + t * dy - y)
        if d < best_d:
            best_d = d
            best_i = i
            best_t = t
            seg_len = math.sqrt(l2)
            best_s = (cum_len[i] + t * seg_len) % total_len
    return (best_d if inside else -best_d, best_s, best_i, best_t)


def _ordered_loop_verts(comp_edges, ctr, n_avg):
    """Order a simple closed boundary-edge loop into CCW vertices around n_avg."""
    adj = {}
    for e in comp_edges:
        v0, v1 = e.verts[0], e.verts[1]
        adj.setdefault(v0, []).append(v1)
        adj.setdefault(v1, []).append(v0)
    if not adj or not all(len(nb) == 2 for nb in adj.values()):
        return None
    start = next(iter(adj))
    loop = [start]
    prev_v, cur_v = None, start
    while True:
        nxts = [v for v in adj[cur_v] if v != prev_v]
        if not nxts or nxts[0] == start or len(loop) > len(adj):
            break
        prev_v, cur_v = cur_v, nxts[0]
        loop.append(cur_v)
    if len(loop) != len(adj):
        return None
    area = Vector((0.0, 0.0, 0.0))
    for i in range(len(loop)):
        a = loop[i].co - ctr
        b = loop[(i + 1) % len(loop)].co - ctr
        area += a.cross(b)
    if area.dot(n_avg) < 0:
        loop.reverse()
    return loop


def close_curved_quarter_window_gap(bm, end, side, spec, target_key, flip_normal=False):
    """Bridge any over-wide flat-chord cutout edges inward onto the exact curved glass perimeter.

    Preserves mesh topology (1 hole stays 1 hole, so Euler V - E + F = -2 is invariant on d-cab-livery)
    and eliminates the curved leading-edge gap outside d-cab-quarter-window-seal.
    """
    import math
    ctr = spec["center"]
    n_avg = spec["normal"]
    ref_u = spec["ref_u"]
    ref_v = spec["ref_v"]
    target_pts = spec[target_key]
    n_t = len(target_pts)
    poly2d = [_to2d(p, ctr, ref_u, ref_v) for p in target_pts]
    cum_len = [0.0]
    for i in range(n_t):
        x1, y1 = poly2d[i]
        x2, y2 = poly2d[(i + 1) % n_t]
        cum_len.append(cum_len[-1] + math.hypot(x2 - x1, y2 - y1))
    total_len = cum_len[-1]

    # Find the main quarter-window boundary loop on this side
    target_comp = None
    best_dist = 1e9
    for comp in open_edge_components(bm):
        if len(comp) < 20:
            continue
        pts = [v.co for e in comp for v in e.verts]
        mx = sum(p.x for p in pts) / len(pts)
        my = sum(p.y for p in pts) / len(pts)
        mz = sum(p.z for p in pts) / len(pts)
        if end * mx < 7.1 or end * mx > 8.5 or my * side < 0.55 or mz < 1.8:
            continue
        d_ctr = (Vector((mx, my, mz)) - ctr).length
        if d_ctr < best_dist:
            best_dist = d_ctr
            target_comp = comp
    if target_comp is None:
        return 0

    # Collect all unique boundary vertices and project each onto the exact curved target polyline.
    # Operating directly on boundary edges handles pinch/degree-4 vertices cleanly without skipping.
    adj_mats = Counter()
    for e in target_comp:
        for f in e.link_faces:
            adj_mats[f.material_index] += 1
    mat_idx = adj_mats.most_common(1)[0][0] if adj_mats else 0
    ref_out = -n_avg if flip_normal else n_avg

    verts_in_comp = list({v for e in target_comp for v in e.verts})
    proj_map = {}
    inner_map = {}
    corner_cache = {}
    for v in verts_in_comp:
        sd, s_param, seg_i, seg_t = _project_onto_closed_poly2d(
            _to2d(v.co, ctr, ref_u, ref_v), poly2d, cum_len, total_len
        )
        proj_map[v] = (sd, s_param, seg_i, seg_t)
        if sd >= -0.0040:
            inner_map[v] = v
        else:
            p0 = target_pts[seg_i]
            p1 = target_pts[(seg_i + 1) % n_t]
            q3 = p0.lerp(p1, seg_t)
            if (v.co - q3).length < 0.0030:
                inner_map[v] = v
            else:
                inner_map[v] = bm.verts.new(q3)

    def get_target_vert(idx):
        if idx not in corner_cache:
            corner_cache[idx] = bm.verts.new(target_pts[idx])
        return corner_cache[idx]

    created = 0
    for e in target_comp:
        v0, v1 = e.verts[0], e.verts[1]
        # Orient (v0 -> v1) counter-clockwise around n_avg to match target_pts ordering
        if (v0.co - ctr).cross(v1.co - ctr).dot(n_avg) < 0:
            v0, v1 = v1, v0
        w0, w1 = inner_map[v0], inner_map[v1]
        if w0 == v0 and w1 == v1:
            continue
        s0 = proj_map[v0][1]
        s1 = proj_map[v1][1]
        ds = (s1 - s0) % total_len
        mids = []
        if 0.002 < ds < total_len * 0.45 and w0 != v0 and w1 != v1:
            for k in range(n_t):
                sk = cum_len[k]
                dk = (sk - s0) % total_len
                if 0.0015 < dk < ds - 0.0015:
                    mids.append((dk, get_target_vert(k)))
            mids.sort(key=lambda item: item[0])

        ring = [v0, v1]
        if w1 != v1:
            ring.append(w1)
        for _, mv in reversed(mids):
            if mv not in ring:
                ring.append(mv)
        if w0 != v0 and w0 not in ring:
            ring.append(w0)
        if len(ring) < 3:
            continue
        clean = []
        for rv in ring:
            if not clean or (rv.co - clean[-1].co).length > 1e-5:
                clean.append(rv)
        if len(clean) >= 2 and (clean[0].co - clean[-1].co).length <= 1e-5:
            clean.pop()
        if len(clean) < 3:
            continue
        try:
            f = bm.faces.new(clean)
        except ValueError:
            continue
        f.material_index = mat_idx
        f.smooth = True
        bm.normal_update()
        if f.normal.dot(ref_out) < 0:
            f.normal_flip()
        if len(clean) > 3:
            res = bmesh.ops.triangulate(bm, faces=[f])
            for tf in res.get("faces", []):
                if tf.is_valid:
                    tf.material_index = mat_idx
                    tf.smooth = True
                    created += 1
        else:
            created += 1

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    return created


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


def _is_already_aligned_qw_loop(comp, end, qw_specs):
    """True when an open loop already encloses one of the new quarter windows without intruding inside."""
    if len(comp) < 20:
        return False
    pts = [v.co for e in comp for v in e.verts]
    mx = sum(p.x for p in pts) / len(pts)
    my = sum(p.y for p in pts) / len(pts)
    mz = sum(p.z for p in pts) / len(pts)
    side = 1.0 if my >= 0 else -1.0
    spec = qw_specs.get(side)
    if spec is None or end * mx < 7.1 or end * mx > 8.5 or abs(my) < 0.55 or mz < 1.8:
        return False
    ctr, ref_u, ref_v = spec["center"], spec["ref_u"], spec["ref_v"]
    poly2d = [_to2d(p, ctr, ref_u, ref_v) for p in spec["loop"]]
    import math
    cum = [0.0]
    for i in range(len(poly2d)):
        x1, y1 = poly2d[i]
        x2, y2 = poly2d[(i + 1) % len(poly2d)]
        cum.append(cum[-1] + math.hypot(x2 - x1, y2 - y1))
    tot = cum[-1]
    sds = [_project_onto_closed_poly2d(_to2d(p, ctr, ref_u, ref_v), poly2d, cum, tot)[0] for p in pts]
    return max(sds) <= 0.004


def fix_shell(shell, end, qw_specs):
    me = shell.data
    wm = shell.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # 1. Seal unintended crack loops AND any legacy misaligned quarter-window cutouts,
    #    preserving already-aligned quarter-window loops so smooth nose curvature stays untouched.
    filled_cracks = 0
    filled_old_qw = 0
    for comp in open_edge_components(bm):
        pts = [v.co for e in comp for v in e.verts]
        us = [end * p.x for p in pts]
        ys = [p.y for p in pts]
        u_min, u_max = min(us), max(us)
        y_min, y_max = min(ys), max(ys)

        # Keep rear seam (u ~ 5.45)
        if u_max <= 5.47:
            continue
        # Keep crew doors (u in [5.50, 6.40], large loop)
        if len(comp) >= 40 and u_min >= 5.50 and u_max <= 6.40:
            continue
        # Keep front windscreen (straddles y=0, u > 7.7, large loop)
        if len(comp) >= 60 and y_min < -0.3 and y_max > 0.3 and u_min > 7.7:
            continue
        # Keep already-aligned quarter-window loops (we seal their curved edges via collar below)
        if _is_already_aligned_qw_loop(comp, end, qw_specs):
            continue

        n_new = fill_component_with_adjacent_mat(bm, comp)
        if len(comp) >= 40:
            filled_old_qw += n_new
        else:
            filled_cracks += n_new

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)

    # 2. Cut any remaining faces inside the quarter window, then close curved edge gaps tightly
    #    onto the exact curved glass perimeter (`target_shell`).
    cut_total = 0
    collar_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")
        collar_total += close_curved_quarter_window_gap(bm, end, side, qw_specs[side], "target_shell")

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()

    apply_d_shell_normals(shell)
    return {"filledCracks": filled_cracks, "filledOldQw": filled_old_qw, "cutQwFaces": cut_total, "collarFaces": collar_total}


def fix_lining(lining, end, qw_specs):
    me = lining.data
    wm = lining.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # 1. Close legacy misaligned quarter-window cutouts and small lining pinholes,
    #    keeping already-aligned quarter-window loops to close smoothly via collar.
    filled = 0
    for comp in open_edge_components(bm):
        pts = [v.co for e in comp for v in e.verts]
        us = [end * p.x for p in pts]
        ys = [p.y for p in pts]
        zs = [p.z for p in pts]
        u_min, u_max = min(us), max(us)
        y_min, y_max = min(ys), max(ys)
        z_max = max(zs)

        # Keep outer boundary / floor seam, crew doors, and front windscreen
        if u_min <= 5.46 or (len(comp) >= 40 and u_max <= 6.40):
            continue
        if len(comp) >= 60 and y_min < -0.3 and y_max > 0.3 and u_min > 7.7:
            continue
        if _is_already_aligned_qw_loop(comp, end, qw_specs):
            continue
        # Patch upper-cab openings (z_max > 1.8) in the quarter-window / upper-side zone
        if z_max > 1.8 and u_min > 6.8 and (y_min > 0.25 or y_max < -0.25):
            filled += fill_component_with_adjacent_mat(bm, comp)

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)

    # 2. Cut any remaining faces inside the quarter window and close curved edge gaps tightly
    cut_total = 0
    collar_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")
        collar_total += close_curved_quarter_window_gap(bm, end, side, qw_specs[side], "target_lining", flip_normal=True)

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return {"filledOldQw": filled, "cutQwFaces": cut_total, "collarFaces": collar_total}


def fix_livery(liv, end, qw_specs):
    """Align the two pierced holes in d-cab-livery to the exact curved quarter-window perimeter,
    preserving Euler characteristic V - E + F = -2."""
    me = liv.data
    wm = liv.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    cut_total = 0
    collar_total = 0
    for side in (-1.0, 1.0):
        cut_total += cut_trapezoid_opening(bm, end, side, qw_specs[side], planes_key="planes_livery")
        collar_total += close_curved_quarter_window_gap(bm, end, side, qw_specs[side], "target_livery")

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.normal_update()
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = True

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
    return {"cutQwFaces": cut_total, "collarFaces": collar_total, "euler": euler}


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
