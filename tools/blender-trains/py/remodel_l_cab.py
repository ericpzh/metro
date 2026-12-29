"""Type L end-car remodeling pass (Guangzhou Line 4 / Line 5 reference):
  1. Shifts passenger doors on Type L end cars ONLY from [-5.6, 0.0, 5.6] to
     [-5.6, +0.4, +6.4] (mirrored on cab-trail), widening the two double-pane
     windows to 3.00 m and removing the small window between Door 2 and the
     driver crew door so that bay becomes a clean solid white wall.
  2. Heals the old crew door cutout [8.905, 9.465] in cab-shell & lining, shifts
     the crew door aft to [8.34, 8.90], and cuts + glazes a curved raked driver
     cab side window ahead of the crew door [9.01 .. ~9.67].
  3. Adds a continuous BVH-conformed `lineLivery` stripe across the cab flanks
     (and passenger/crew door leaves via upgrade_train_models.py) up to the nose
     corner beneath the cab side window.
  4. Replaces the two short legacy roof AC boxes on Type L end cars with one
     long, large, wide streamlined Guangzhou L-stock roof HVAC fairing spanning
     [-4.95, +6.65] (clear of the roof well at [-7.395, -5.155]) with authentic
     front/rear fiberglass cowls, side louver intakes, sloped shoulder exhaust
     grille banks, and cab roof radio antenna.

Middle cars (`train-l-mid`) keep their original door/window/AC layout untouched.
"""

import math
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon

from common import ensure_collection, world_bounds


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def _edit_world_verts(obj, fn):
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    M = obj.matrix_world
    inv = M.inverted()
    for v in obj.data.vertices:
        p = M @ v.co
        fn(p)
        v.co = inv @ p
    obj.data.update()


def _remap_u_linear(obj, end, u0_a, u0_b, u1_a, u1_b):
    span0 = u0_b - u0_a
    if abs(span0) < 1e-6:
        return
    def _fn(p):
        u = end * p.x
        t = (u - u0_a) / span0
        p.x = end * (u1_a + t * (u1_b - u1_a))
    _edit_world_verts(obj, _fn)


def _rounded_rect_pts(cx, cz, hw, hh, r, corner_segs=6):
    pts = []
    corners = [
        (cx + hw - r, cz - hh + r, -math.pi / 2, 0.0),
        (cx + hw - r, cz + hh - r, 0.0, math.pi / 2),
        (cx - hw + r, cz + hh - r, math.pi / 2, math.pi),
        (cx - hw + r, cz - hh + r, math.pi, 1.5 * math.pi),
    ]
    for ccx, ccz, a0, a1 in corners:
        for i in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (i / corner_segs)
            pts.append((ccx + r * math.cos(a), ccz + r * math.sin(a)))
    return pts


def _bridge_loops(bm, loop_a, loop_b, mat_idx, flip=False):
    n = len(loop_a)
    for i in range(n):
        j = (i + 1) % n
        q = (loop_a[i], loop_b[i], loop_b[j], loop_a[j]) if flip else (loop_a[i], loop_a[j], loop_b[j], loop_b[i])
        bm.faces.new(q).material_index = mat_idx


def _make_mesh(name, bm, mats, col, lod_min=None, smooth_angle=35.0, upgrade_tag=True, recalc_normals=True):
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    mesh = bpy.data.meshes.new(name + "_Mesh")
    for m in mats:
        mesh.materials.append(m)
    bm.to_mesh(mesh)
    bm.free()
    # Smooth shading by angle
    bm2 = bmesh.new()
    bm2.from_mesh(mesh)
    bm2.normal_update()
    thresh = math.radians(smooth_angle)
    for f in bm2.faces:
        f.smooth = True
    for e in bm2.edges:
        e.smooth = (len(e.link_faces) == 2 and e.calc_face_angle(0.0) < thresh)
    bm2.to_mesh(mesh)
    bm2.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    if upgrade_tag:
        obj["metro_upgrade_v1"] = True
    if lod_min:
        obj["metro_lod_min"] = lod_min
    return obj


def _rebuild_l_window_bays(end, mats):
    """Replace Bay 1, Bay 2 (3.00 m double-pane windows) and Bay 3 (solid blank wall) on L cabs."""
    body_col = ensure_collection("TrainBody")
    # Remove old Bay 1, 2, 3 window panels/seals/glass/mullions (keep Bay 0 gangway small window at u < -6.0!)
    win_prefixes = (
        "l-car-window-panel",
        "l-car-window-seal",
        "l-car-big-window",
        "l-car-small-window",
        "l-window-mullion",
    )
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            continue
        if o.name.split(".")[0] not in win_prefixes:
            continue
        lo, hi = world_bounds([o])
        u_mid = end * (lo[0] + hi[0]) * 0.5
        if u_mid > -6.0:
            bpy.data.objects.remove(o, do_unlink=True)

    # 1. Bay 1 [-4.90, -0.30] (center -2.60) & Bay 2 [+1.10, +5.70] (center +3.40): 3.00 m wide double-pane windows
    z_bot, z_top = 1.60, 2.63
    win_w, win_h, win_r = 3.00, 0.83, 0.09
    win_cz = 2.115  # z in [1.70, 2.53]
    for bay_idx, (ua, ub) in enumerate(((-4.90, -0.30), (1.10, 5.70))):
        uc = 0.5 * (ua + ub)
        for side in (-1, 1):
            y_out = side * 1.400
            y_in = side * 1.340
            # Build exact corner-preserving hole & outer rectangle rings (4 corners × 7 pts = 28 pts):
            # Corner 0 = BR (ub, z_bot), Corner 1 = TR (ub, z_top), Corner 2 = TL (ua, z_top), Corner 3 = BL (ua, z_bot).
            # Mapping each rounded corner arc's midpoint directly to the exact 90-deg rectangle corner
            # guarantees zero clipped/missing corner triangles at z=1.60 or z=2.63!
            c_segs = 6
            hole_pts = _rounded_rect_pts(uc, win_cz, win_w * 0.5, win_h * 0.5, win_r, corner_segs=c_segs)
            rect_pts = []
            exact_corners = [(ub, z_bot), (ub, z_top), (ua, z_top), (ua, z_bot)]
            for idx, (pu, pz) in enumerate(hole_pts):
                ci = idx // (c_segs + 1)
                li = idx % (c_segs + 1)
                if li == c_segs // 2:
                    rect_pts.append(exact_corners[ci])
                elif (ci == 0 and li < c_segs // 2) or (ci == 3 and li > c_segs // 2):
                    rect_pts.append((pu, z_bot))
                elif (ci == 0 and li > c_segs // 2) or (ci == 1 and li < c_segs // 2):
                    rect_pts.append((ub, pz))
                elif (ci == 1 and li > c_segs // 2) or (ci == 2 and li < c_segs // 2):
                    rect_pts.append((pu, z_top))
                else:
                    rect_pts.append((ua, pz))
            bm_p = bmesh.new()
            out_r = [bm_p.verts.new((end * u, y_out, z)) for u, z in rect_pts]
            out_h = [bm_p.verts.new((end * u, y_out, z)) for u, z in hole_pts]
            in_r = [bm_p.verts.new((end * u, y_in, z)) for u, z in rect_pts]
            in_h = [bm_p.verts.new((end * u, y_in, z)) for u, z in hole_pts]
            _bridge_loops(bm_p, out_r, out_h, 0, flip=(side * end < 0))
            _bridge_loops(bm_p, in_h, in_r, 1, flip=(side * end < 0))
            _bridge_loops(bm_p, out_r, in_r, 0, flip=(side * end > 0))
            _bridge_loops(bm_p, out_h, in_h, 0, flip=(side * end < 0))
            _make_mesh(f"l-car-window-panel.bay{bay_idx}_{'p' if side > 0 else 'm'}",
                       bm_p, [mats["trainBody"], mats["cabinLining"]], body_col, upgrade_tag=False)

            # Rubber window seal (outer & inner lips)
            bm_s = bmesh.new()
            s_out = _rounded_rect_pts(uc, win_cz, win_w * 0.5, win_h * 0.5, win_r, corner_segs=6)
            s_in = _rounded_rect_pts(uc, win_cz, win_w * 0.5 - 0.045, win_h * 0.5 - 0.045, 0.055, corner_segs=6)
            vo_o = [bm_s.verts.new((end * u, side * 1.402, z)) for u, z in s_out]
            vo_i = [bm_s.verts.new((end * u, side * 1.402, z)) for u, z in s_in]
            vi_o = [bm_s.verts.new((end * u, side * 1.338, z)) for u, z in s_out]
            vi_i = [bm_s.verts.new((end * u, side * 1.338, z)) for u, z in s_in]
            _bridge_loops(bm_s, vo_o, vo_i, 0)
            _bridge_loops(bm_s, vi_i, vi_o, 0)
            _bridge_loops(bm_s, vo_o, vi_o, 0)
            _bridge_loops(bm_s, vo_i, vi_i, 0)
            _make_mesh(f"l-car-window-seal.bay{bay_idx}_{'p' if side > 0 else 'm'}",
                       bm_s, [mats["rubber"]], body_col, upgrade_tag=False)

            # Glass pane (double-sided glazing material -> single clean pane at |y| = 1.37)
            bm_g = bmesh.new()
            g_pts = _rounded_rect_pts(uc, win_cz, win_w * 0.5 - 0.042, win_h * 0.5 - 0.042, 0.055, corner_segs=6)
            gv = [bm_g.verts.new((end * u, side * 1.370, z)) for u, z in g_pts]
            bm_g.faces.new(gv).material_index = 0
            _make_mesh(f"l-car-big-window.bay{bay_idx}_{'p' if side > 0 else 'm'}",
                       bm_g, [mats["glass"]], body_col, upgrade_tag=False)

            # Center vertical rubber mullion
            bm_m = bmesh.new()
            x0, x1 = sorted((end * (uc - 0.0225), end * (uc + 0.0225)))
            y0, y1 = sorted((side * 1.337, side * 1.403))
            z0, z1 = 1.73, 2.50
            bmesh.ops.create_cube(bm_m, size=1.0)
            for v in bm_m.verts:
                v.co.x = x0 if v.co.x < 0 else x1
                v.co.y = y0 if v.co.y < 0 else y1
                v.co.z = z0 if v.co.z < 0 else z1
            _make_mesh(f"l-window-mullion.bay{bay_idx}_{'p' if side > 0 else 'm'}",
                       bm_m, [mats["rubber"]], body_col, upgrade_tag=False)

    # 2. Bay 3 [+7.10, +8.20]: SOLID BLANK WALL PANEL (NO window between Door 2 and driver crew door!)
    for side in (-1, 1):
        bm_b = bmesh.new()
        x0, x1 = sorted((end * 7.10, end * 8.20))
        y_out = side * 1.400
        y_in = side * 1.340
        v_o = [
            bm_b.verts.new((x0, y_out, z_bot)),
            bm_b.verts.new((x1, y_out, z_bot)),
            bm_b.verts.new((x1, y_out, z_top)),
            bm_b.verts.new((x0, y_out, z_top)),
        ]
        v_i = [
            bm_b.verts.new((x0, y_in, z_bot)),
            bm_b.verts.new((x1, y_in, z_bot)),
            bm_b.verts.new((x1, y_in, z_top)),
            bm_b.verts.new((x0, y_in, z_top)),
        ]
        bm_b.faces.new(v_o if side < 0 else v_o[::-1]).material_index = 0
        bm_b.faces.new(v_i if side > 0 else v_i[::-1]).material_index = 1
        _bridge_loops(bm_b, v_o, v_i, 0)
        _make_mesh(f"l-car-window-panel.blank_{'p' if side > 0 else 'm'}",
                   bm_b, [mats["trainBody"], mats["cabinLining"]], body_col, upgrade_tag=False)


# ---------------------------------------------------------------------------
# Cab shell hole healing + curved driver cab side window + cab flank livery
# ---------------------------------------------------------------------------

def _heal_crew_opening(obj, end, profile_fn, inset=0.0, u0=8.905, u1=9.465, z0=0.76, z1=2.56, flip_normals=False):
    """Patch the old rectangular crew-door opening in cab-shell or driver-cab-lining cleanly."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    M = obj.matrix_world
    inv = M.inverted()

    # Keep all exact lower tumblehome curve stations (<= 0.91) plus boundary vertices along u0/u1
    # so the curved lower sill matches 0.00 mm while the flat side wall above z=0.91 stays clean.
    z_stations = {z0, 0.781, 0.806, 0.828, 0.838, 0.852, 0.864, 0.878, 0.892, 0.91, z1}
    # Also include exact z values of existing boundary vertices along u0 and u1
    extra_z = {-1: set(z_stations), 1: set(z_stations)}
    for v in bm.verts:
        p = M @ v.co
        u = end * p.x
        if abs(p.y) > 1.1 and z0 - 0.002 <= p.z <= z1 + 0.002:
            if abs(u - u0) < 0.004 or abs(u - u1) < 0.004:
                extra_z[1 if p.y > 0 else -1].add(round(p.z, 5))

    for side in (-1, 1):
        zs = sorted(extra_z[side])
        # Collapse near-identical z values within 1 mm
        clean_z = [zs[0]]
        for z in zs[1:]:
            if z - clean_z[-1] > 0.0015:
                clean_z.append(z)
        if clean_z[-1] < z1 - 0.0005:
            clean_z.append(z1)
        prev_row = None
        for z in clean_z:
            y = side * (profile_fn(z) - inset)
            v0 = bm.verts.new(inv @ Vector((end * u0, y, z)))
            v1 = bm.verts.new(inv @ Vector((end * u1, y, z)))
            if prev_row is not None:
                a0, a1 = prev_row
                q = (a0, a1, v1, v0)
                f = bm.faces.new(q)
                f.smooth = True
                # Orient normal outward (+side) for shell, inward (-side) for lining
                bm.normal_update()
                world_n = M.to_3x3() @ f.normal
                want = -side if flip_normals else side
                if world_n.y * want < 0:
                    f.normal_flip()
            prev_row = (v0, v1)

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.0015)
    bm.normal_update()
    # Ensure consistent smooth shading across the healed flat side wall (eliminates patch seam!)
    thresh = math.radians(35.0)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = (len(e.link_faces) == 2 and e.calc_face_angle(0.0) < thresh)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


# 6-vertex stepped quarter-window profile for the Type L driver cab side window (CCW in (u, z)):
# Matches Guangzhou Line 4 / Line 5 reference (`05A009` / `04003`):
#   - Front straight edge raked parallel to cab nose (du/dz = -0.24)
#   - Bottom drops down to z=1.32 m (well below the 1.60 m crew door window, right above the 1.22 m livery band)
#   - Stepped rear-bottom notch clears the crew door latch/handle area!
L_CAB_WIN_POLY = [
    (9.20, 1.32),   # P0: lower-rear bottom
    (9.685, 1.32),  # P1: lower-front bottom (on nose rake)
    (9.416, 2.44),  # P2: upper-front top (on nose rake, du/dz = -0.24)
    (9.01, 2.44),   # P3: upper-rear top
    (9.01, 1.66),   # P4: mid-rear vertical drop
    (9.20, 1.56),   # P5: inner stepped reflex knee
]
L_CAB_WIN_RADII = [0.045, 0.050, 0.065, 0.050, 0.055, 0.065]


def _point_in_poly_2d(px, pz, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if ((z1 > pz) != (z2 > pz)) and (px < (x2 - x1) * (pz - z1) / (z2 - z1) + x1):
            inside = not inside
    return inside


def _cut_l_cab_side_window(obj, end):
    """Cut the 6-vertex stepped driver cab side window opening through cab-shell / lining."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    M = obj.matrix_world
    inv = M.inverted()

    def _plane_local(pt_w, n_w):
        pl = inv @ Vector(pt_w)
        nl = (inv.to_3x3() @ Vector(n_w)).normalized()
        return pl, nl

    # Bisect ONLY faces in the local side-cheek window band so roof, floor, nose, and rear stay untouched!
    n = len(L_CAB_WIN_POLY)
    for i in range(n):
        u1, z1 = L_CAB_WIN_POLY[i]
        u2, z2 = L_CAB_WIN_POLY[(i + 1) % n]
        du, dz = u2 - u1, z2 - z1
        pl, nl = _plane_local((end * u1, 0.0, z1), (-end * dz, 0.0, du))
        local_faces = []
        for f in bm.faces:
            xs = [end * (M @ v.co).x for v in f.verts]
            ys = [abs((M @ v.co).y) for v in f.verts]
            zs = [(M @ v.co).z for v in f.verts]
            if max(ys) > 1.05 and max(xs) > 8.85 and min(xs) < 9.85 and max(zs) > 1.20 and min(zs) < 2.58:
                local_faces.append(f)
        if not local_faces:
            continue
        local_edges = list({e for f in local_faces for e in f.edges})
        local_verts = list({v for f in local_faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=local_verts + local_edges + local_faces,
                               plane_co=pl, plane_no=nl, clear_inner=False, clear_outer=False)

    to_del = []
    for f in bm.faces:
        c = M @ f.calc_center_median()
        if abs(c.y) < 1.05:
            continue
        if _point_in_poly_2d(end * c.x, c.z, L_CAB_WIN_POLY):
            to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="FACES")

    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def _build_l_cab_side_window_and_livery(end, mats, profile_fn):
    """Build the smooth analytical 6-corner stepped driver cab side window + continuous cab flank lineLivery."""
    body_col = ensure_collection("TrainBody")
    shell = bpy.data.objects.get("cab-shell")
    if shell is None:
        return

    # 1. Razor-smooth 6-corner stepped Driver Cab Side Window (`metro-l-cab-side-window`)
    # Every vertex sits strictly on the flat |y| = profile_fn(z) cheek of cab-shell!
    def _rounded_stepped_loop(inset):
        """Exact smooth rounded-corner polygon offset inward by `inset` along every edge normal,
        handling both convex corners and the single reflex notch corner with concentric radii."""
        n = len(L_CAB_WIN_POLY)
        # Compute offset edge lines (point, unit dir) shifted inward by `inset`
        lines = []
        for i in range(n):
            p1 = Vector(L_CAB_WIN_POLY[i])
            p2 = Vector(L_CAB_WIN_POLY[(i + 1) % n])
            d = (p2 - p1).normalized()
            n_in = Vector((-d.y, d.x))  # CCW inward normal
            lines.append((p1 + n_in * inset, d))
        # Intersect consecutive offset lines to get exact offset vertices
        verts = []
        for i in range(n):
            o1, d1 = lines[(i - 1) % n]
            o2, d2 = lines[i]
            det = d1.x * d2.y - d1.y * d2.x
            if abs(det) < 1e-9:
                verts.append(o2)
            else:
                rhs = o2 - o1
                t = (rhs.x * d2.y - rhs.y * d2.x) / det
                verts.append(o1 + d1 * t)

        pts = []
        for i in range(n):
            p_prev = verts[(i - 1) % n]
            p_curr = verts[i]
            p_next = verts[(i + 1) % n]
            e_in = (p_curr - p_prev).normalized()
            e_out = (p_next - p_curr).normalized()
            cross = e_in.x * e_out.y - e_in.y * e_out.x  # >0 convex (CCW), <0 reflex (CW)
            v1 = -e_in
            v2 = e_out
            cos_a = max(-0.999, min(0.999, v1.dot(v2)))
            half_ang = 0.5 * math.acos(cos_a)
            # Concentric radius: convex shrinks with +inset, reflex grows with +inset
            r_base = L_CAB_WIN_RADII[i]
            r = max(0.012, r_base - inset if cross > 0 else r_base + inset)
            dist = r / math.tan(half_ang)
            t1 = p_curr + v1 * dist
            t2 = p_curr + v2 * dist
            bis = (v1 + v2).normalized()
            center = p_curr + bis * (r / math.sin(half_ang))
            a1 = math.atan2(t1.y - center.y, t1.x - center.x)
            a2 = math.atan2(t2.y - center.y, t2.x - center.x)
            if cross > 0:
                da = (a2 - a1) % math.tau
                if da > math.pi:
                    da -= math.tau
            else:
                da = -((a1 - a2) % math.tau)
                if da < -math.pi:
                    da += math.tau
            segs = 8
            for k in range(segs + 1):
                ang = a1 + da * (k / segs)
                pts.append((center.x + r * math.cos(ang), center.y + r * math.sin(ang)))
        return pts

    bm_win = bmesh.new()
    win_mats = [mats["rubber"], mats["glass"], mats["trainDark"]]
    for side in (-1, 1):
        rings_spec = (
            (-0.022,  0.002, 0),  # outer skirt tucked cleanly into cab-shell
            (-0.022, -0.006, 0),  # outer flange proud 6 mm over cab-shell
            ( 0.018, -0.006, 0),  # flat face of rubber gasket
            ( 0.030,  0.008, 0),  # beveled inner rubber lip
            ( 0.030,  0.028, 0),  # glass channel pocket
            (-0.010,  0.034, 2),  # inner dark cab reveal flange (tucked 10 mm past wall cut)
        )
        rings = []
        for inset, depth, _ in rings_spec:
            loop_pts = _rounded_stepped_loop(inset)
            ring = [bm_win.verts.new((end * u, side * (profile_fn(z) - depth), z)) for u, z in loop_pts]
            rings.append(ring)
        # Omit the buried 5->6->0 back-cavity return (432 permanently hidden tris); orient visible strips directly.
        flip_side = (end * side > 0)
        for i in range(len(rings) - 1):
            _bridge_loops(bm_win, rings[i], rings[i + 1], rings_spec[i][2], flip=flip_side)

        # Exact tessellation for the non-convex 6-corner glass pane (zero overlapping triangles!)
        g_loop = _rounded_stepped_loop(0.026)
        g_verts = [bm_win.verts.new((end * u, side * (profile_fn(z) - 0.018), z)) for u, z in g_loop]
        tris = tessellate_polygon([[Vector((u, z, 0.0)) for u, z in g_loop]])
        for i0, i1, i2 in tris:
            tri = (g_verts[i0], g_verts[i1], g_verts[i2])
            bm_win.faces.new(tri if side * end > 0 else tri[::-1]).material_index = 1

    _make_mesh("metro-l-cab-side-window", bm_win, win_mats, body_col, smooth_angle=35.0, recalc_normals=False)

    # 2. Continuous cab flank `lineLivery` stripe (`metro-l-cab-side-livery`, closed 3 mm solid ribbon)
    # Build BVH of cab-shell ONLY for the curved nose tip u > 9.52 at z in [0.88, 1.22] (strictly uncut zone!).
    bm_ref = bmesh.new()
    bm_ref.from_mesh(shell.data)
    bmesh.ops.transform(bm_ref, matrix=shell.matrix_world, verts=bm_ref.verts)
    bvh = BVHTree.FromBMesh(bm_ref)
    bm_ref.free()

    def livery_surface(u, side, z):
        y_flat = profile_fn(z)
        if u <= 9.52:
            return Vector((end * u, side * y_flat, z)), Vector((0.0, side, 0.0))
        hit, nrm, _, _ = bvh.ray_cast(Vector((end * u, side * 1.65, z)), Vector((0.0, -side, 0.0)), 0.55)
        if hit is not None and abs(hit.y) > 1.20:
            if nrm.y * side < 0:
                nrm = -nrm
            # Ensure outward normal never pushes inward
            nrm = Vector((nrm.x, abs(nrm.y) * side, nrm.z)).normalized()
            return hit, nrm
        return Vector((end * u, side * y_flat, z)), Vector((0.0, side, 0.0))

    bm_liv = bmesh.new()
    # profile_fn(z) is strictly flat (1.400) for z >= 0.91, so only [0.88, 0.91, 1.22] is needed!
    # Likewise u in [8.20, 8.34] and [8.90, 9.52] are strictly flat; only [9.52, 9.74] curves into the nose.
    # Omit the permanently buried inward back face and orient the outer face + perimeter lips directly outward.
    z_levels = [0.88, 0.91, 1.22]
    u_spans = (
        [8.20, 8.34],
        [8.90, 9.52] + [9.52 + 0.22 * (i / 9.0) for i in range(1, 10)],
    )
    for side in (-1, 1):
        for us in u_spans:
            nu = len(us) - 1
            cols_out = []
            cols_in = []
            for u in us:
                co, ci = [], []
                for z in z_levels:
                    pt, nrm = livery_surface(u, side, z)
                    co.append(bm_liv.verts.new(pt + nrm * 0.0055))
                    ci.append(bm_liv.verts.new(pt + nrm * 0.0020))
                cols_out.append(co)
                cols_in.append(ci)
            nz = len(z_levels) - 1
            def _orient(f, want_dir):
                f.normal_update()
                if f.normal.dot(want_dir) < 0:
                    f.normal_flip()
                f.material_index = 0
            for iu in range(nu):
                for iz in range(nz):
                    f = bm_liv.faces.new((cols_out[iu][iz], cols_out[iu + 1][iz], cols_out[iu + 1][iz + 1], cols_out[iu][iz + 1]))
                    _orient(f, Vector((0.0, side, 0.0)))
                fb = bm_liv.faces.new((cols_in[iu][0], cols_in[iu + 1][0], cols_out[iu + 1][0], cols_out[iu][0]))
                _orient(fb, Vector((0.0, 0.0, -1.0)))
                ft = bm_liv.faces.new((cols_out[iu][nz], cols_out[iu + 1][nz], cols_in[iu + 1][nz], cols_in[iu][nz]))
                _orient(ft, Vector((0.0, 0.0, 1.0)))
            for iz in range(nz):
                f0 = bm_liv.faces.new((cols_in[0][iz], cols_out[0][iz], cols_out[0][iz + 1], cols_in[0][iz + 1]))
                _orient(f0, Vector((-end, 0.0, 0.0)))
                f1 = bm_liv.faces.new((cols_out[nu][iz], cols_in[nu][iz], cols_in[nu][iz + 1], cols_out[nu][iz + 1]))
                _orient(f1, Vector((end, 0.0, 0.0)))
    _make_mesh("metro-l-cab-side-livery", bm_liv, [bpy.data.materials["lineLivery"]],
               body_col, smooth_angle=45.0, recalc_normals=False)


# ---------------------------------------------------------------------------
# Large, long Guangzhou L-stock roof HVAC fairing (end cars ONLY)
# ---------------------------------------------------------------------------

def build_l_cab_hvac(lamp, mats):
    """Replace the two tiny legacy roof AC boxes on Type L cabs with one large, long, tall
    white streamlined Guangzhou L-stock roof HVAC fairing ([-4.95, +7.35], clear of the roof well).
    """
    roof_col = ensure_collection("RoofEquipment")
    end = -1.0 if lamp == "tail" else 1.0

    # Remove all legacy small roof AC parts and previous metro-hvac-screens
    for o in list(bpy.data.objects):
        if o.type == "MESH" and (o.name.startswith("train-roof-ac-") or o.name == "metro-hvac-screens"):
            bpy.data.objects.remove(o, do_unlink=True)

    # Cross-section profile of the full-width, tall streamlined Guangzhou L-stock HVAC fairing:
    # Base embeds cleanly into the arched roof at |y|=1.06, z=3.00 (roof crown=3.15, roof shoulder=2.73 at |y|=1.40)
    # Prominent vertical lower side skirt: |y|=1.06, z=3.00..3.31 (16 cm visible above roof crown from side view!)
    # Chamfered upper shoulder slope (~30 deg): (1.06, 3.31) -> (0.68, 3.53)
    # Flat top deck: |y| <= 0.68, z=3.53 (0.38 m above roof crown, safely below 3.57 m catenary contact!)
    def section_pts(hw_base, hw_top, z_base, z_knee, z_top):
        return [
            (-hw_base, z_base),
            (-hw_base, z_knee),
            (-hw_top,  z_top),
            ( hw_top,  z_top),
            ( hw_base, z_knee),
            ( hw_base, z_base),
        ]

    # Materials for main fairing (`train-roof-ac-housing`, kept on High/Balanced/Low):
    # 0: trainBody (crisp white fiberglass cowls, upper slopes, side skirt & roof deck — matches all photos!)
    # 1: doorSatin (light satin metallic trim frames & side louver panel bezels)
    # 2: trainDark (dark recessed intake/exhaust grille cavities)
    # 3: darkSteel (panel seam shadows & cab roof radio antenna)
    # 4: steel (bright metallic grille slats/dividers)
    main_mats = [mats["trainBody"], mats["doorSatin"], mats["trainDark"], mats["darkSteel"], mats["steel"]]
    bm_main = bmesh.new()

    # Longitudinal stations from abrupt rear end (u=-4.48, well clear of roof well [-7.395, -5.155])
    # to abrupt front white nose cowl (u=+6.15); keep -0.38 and +5.25 rings so smooth bevel normals
    # terminate identically on the flat top deck while omitting the buried underside and +0.38 ring:
    stations = [
        (-4.48, 0.94, 0.60, 3.02, 3.16, 3.22, 0, 0),  # abrupt rear end base
        (-4.36, 1.02, 0.65, 3.00, 3.26, 3.42, 0, 0),  # steep rear bevel
        (-4.15, 1.06, 0.68, 3.00, 3.31, 3.53, 0, 0),  # rear cowl meets main shroud
        (-0.38, 1.06, 0.68, 3.00, 3.31, 3.53, 0, 0),  # rear bevel smooth-normal stop
        ( 5.25, 1.06, 0.68, 3.00, 3.31, 3.53, 0, 0),  # front bevel smooth-normal stop
        ( 5.75, 1.06, 0.68, 3.00, 3.31, 3.53, 0, 0),  # continuous uniform shroud to front cowl top
        ( 6.00, 1.01, 0.64, 3.01, 3.25, 3.41, 0, 0),  # steep abrupt front bevel
        ( 6.15, 0.92, 0.58, 3.03, 3.15, 3.21, 0, 0),  # abrupt front base meeting roof
    ]

    rings = []
    for u, hwb, hwt, zb, zk, zt, _, _ in stations:
        pts = section_pts(hwb, hwt, zb, zk, zt)
        rings.append([bm_main.verts.new((end * u, y, z)) for y, z in pts])

    bm_main.faces.new(rings[0] if end > 0 else rings[0][::-1]).material_index = 0
    bm_main.faces.new(rings[-1][::-1] if end > 0 else rings[-1]).material_index = 0

    for i in range(len(stations) - 1):
        side_mat = stations[i + 1][6]
        top_mat = stations[i + 1][7]
        ra, rb = rings[i], rings[i + 1]
        seg_mats = (side_mat, side_mat, top_mat, side_mat, side_mat)
        for seg, m_idx in enumerate(seg_mats):
            q = (ra[seg], rb[seg], rb[seg + 1], ra[seg + 1])
            bm_main.faces.new(q if end > 0 else q[::-1]).material_index = m_idx

    def _box(bm, u_c, y_c, z_c, du, dy, dz, mat_idx, rot_x=0.0, skip=()):
        res = bmesh.ops.create_cube(bm, size=1.0)
        verts = res["verts"]
        faces = list({f for v in verts for f in v.link_faces})
        if skip:
            to_del = []
            for f in faces:
                f.normal_update()
                n = f.normal
                if (("-x" in skip and n.x < -0.5) or ("+x" in skip and n.x > 0.5) or
                    ("-y" in skip and n.y < -0.5) or ("+y" in skip and n.y > 0.5) or
                    ("-z" in skip and n.z < -0.5) or ("+z" in skip and n.z > 0.5)):
                    to_del.append(f)
            if to_del:
                bmesh.ops.delete(bm, geom=to_del, context="FACES_ONLY")
                faces = [f for f in faces if f.is_valid]
        ca, sa = math.cos(rot_x), math.sin(rot_x)
        for v in verts:
            if not v.is_valid:
                continue
            lx = v.co.x * du * end
            ly = v.co.y * dy
            lz = v.co.z * dz
            ry = ly * ca - lz * sa
            rz = ly * sa + lz * ca
            v.co = Vector((end * u_c + lx, y_c + ry, z_c + rz))
        for f in faces:
            if end < 0:
                f.normal_flip()
            f.material_index = mat_idx

    # Slope geometry for upper chamfer: from (y=1.06, z=3.31) to (y=0.68, z=3.53)
    dy_s, dz_s = 0.38, 0.22
    slope_len = math.hypot(dy_s, dz_s)  # ~0.439 m
    slope_angle = math.atan2(dz_s, dy_s)  # ~30.1 deg from horizontal
    ny_s, nz_s = dz_s / slope_len, dy_s / slope_len
    yc_s_abs, zc_s = 0.87, 3.42

    # Two HVAC bay definitions matching the close-up photos:
    # Rear bay [-4.05, -0.44], Front bay [+0.44, +5.15]
    bay_specs = (
        (
            -4.05, -0.44,
            [(-3.72, 0.44), (-3.05, 0.72), (-2.12, 0.72), (-1.15, 0.72)],
            [(-3.28, 1.12), (-1.48, 1.32)],
            [-3.28, -1.48],
        ),
        (
            0.44, 5.15,
            [(0.84, 0.58), (1.76, 0.86), (2.88, 0.86), (4.00, 0.86), (4.82, 0.40)],
            [(1.58, 1.50), (3.72, 1.62)],
            [1.58, 3.72],
        ),
    )

    for u0, u1, side_grilles, slope_banks, top_fans in bay_specs:
        bay_c = 0.5 * (u0 + u1)
        bay_w = u1 - u0
        for side in (-1, 1):
            inward_y = ("-y",) if side > 0 else ("+y",)
            # Subtle satin metallic equipment skirt fascia over the HVAC module vertical wall
            _box(bm_main, bay_c, side * 1.062, 3.210, bay_w, 0.008, 0.195, 1, skip=inward_y + ("+z",))
            # Vertical skirt dark recessed louver cavities (clearly visible in side elevation!)
            for gu, gw in side_grilles:
                _box(bm_main, gu, side * 1.068, 3.215, gw, 0.010, 0.135, 2, skip=inward_y)
            # Angled upper shoulder dark recessed exhaust grille banks
            rot_x = -side * slope_angle
            for bu, bw in slope_banks:
                _box(bm_main, bu, side * (yc_s_abs + ny_s * 0.006), zc_s + nz_s * 0.006,
                     bw, 0.305, 0.010, 2, rot_x=rot_x, skip=("-z",))
        # Top deck recessed exhaust condenser ports
        for fu in top_fans:
            _box(bm_main, fu, 0.0, 3.534, 1.00, 0.86, 0.010, 2, skip=("-z",))

    # Center bridge recessed side vent panel (embeds 2 mm inside |y|=1.060 wall, proud to 1.073 -> zero Z-fighting!)
    for side in (-1, 1):
        inward_y = ("-y",) if side > 0 else ("+y",)
        _box(bm_main, 0.0, side * 1.066, 3.215, 0.48, 0.014, 0.124, 2, skip=inward_y)

    _make_mesh("train-roof-ac-housing", bm_main, main_mats, roof_col, smooth_angle=32.0, recalc_normals=False)

    # High-tier detailed HVAC louver blades, shoulder drip rails, panel seams, and crisscrossed grille bars
    metals = [mats[k] for k in ("steel", "darkSteel", "trainDark", "doorSatin")]
    bm_hi = bmesh.new()

    for u0, u1, side_grilles, slope_banks, top_fans in bay_specs:
        bay_c = 0.5 * (u0 + u1)
        bay_w = u1 - u0
        for side in (-1, 1):
            inward_y = ("-y",) if side > 0 else ("+y",)
            # Longitudinal shoulder drip/hinge rail along the knee crease (|y|=1.06, z=3.31)
            _box(bm_hi, bay_c, side * 1.072, 3.308, bay_w + 0.06, 0.022, 0.016, 3, skip=inward_y)
            _box(bm_hi, bay_c, side * 1.068, 3.294, bay_w + 0.04, 0.014, 0.008, 1, skip=inward_y)
            # Vertical panel seam joints & access latch cleats along the side skirt
            n_seams = max(3, int(round(bay_w / 0.85)))
            for k in range(n_seams + 1):
                su = u0 + bay_w * (k / n_seams)
                _box(bm_hi, su, side * 1.068, 3.210, 0.012, 0.012, 0.195, 1, skip=inward_y)
                _box(bm_hi, su, side * 1.074, 3.308, 0.024, 0.028, 0.024, 0, skip=inward_y)
            # Horizontal steel louver slats inside each vertical side intake grille
            for gu, gw in side_grilles:
                for dz_f in (-0.068, 0.068):
                    _box(bm_hi, gu, side * 1.073, 3.215 + dz_f, gw + 0.016, 0.012, 0.009, 3, skip=inward_y)
                for row in range(-2, 3):
                    _box(bm_hi, gu, side * 1.076, 3.215 + row * 0.024, gw - 0.024, 0.016, 0.007, 0, rot_x=side * 0.38, skip=inward_y)
            # Crisscrossed metallic exhaust grille bars on the sloped upper shoulder banks
            rot_x = -side * slope_angle
            for bu, bw in slope_banks:
                n_ribs = max(6, int(round(bw / 0.11)))
                for ir in range(n_ribs + 1):
                    ru = bu - bw * 0.5 + bw * (ir / n_ribs)
                    _box(bm_hi, ru, side * (yc_s_abs + ny_s * 0.012), zc_s + nz_s * 0.012,
                         0.022, 0.305, 0.011, 0, rot_x=rot_x, skip=("-z", "-y", "+y"))
                for off_s in (-0.145, -0.048, 0.048, 0.145):
                    ty = -side * math.cos(slope_angle) * off_s
                    tz = math.sin(slope_angle) * off_s
                    _box(bm_hi, bu, side * yc_s_abs + ty + side * ny_s * 0.015, zc_s + tz + nz_s * 0.015,
                         bw + 0.02, 0.018, 0.012, 3, rot_x=rot_x, skip=("-z",))

        # Top deck slatted condenser exhaust screen bars
        for fu in top_fans:
            for ir in range(-4, 5):
                _box(bm_hi, fu + ir * 0.11, 0.0, 3.541, 0.022, 0.86, 0.010, 0, skip=("-z", "-y", "+y"))
            for iy in (-0.42, -0.14, 0.14, 0.42):
                _box(bm_hi, fu, iy, 3.543, 1.01, 0.022, 0.012, 3, skip=("-z",))

    # Center bridge perimeter frame & fine horizontal slats (cleanly proud of 1.073 dark backing)
    for side in (-1, 1):
        inward_y = ("-y",) if side > 0 else ("+y",)
        for dz_f in (-0.064, 0.064):
            _box(bm_hi, 0.0, side * 1.074, 3.215 + dz_f, 0.496, 0.012, 0.009, 3, skip=inward_y)
        for row in range(-2, 3):
            _box(bm_hi, 0.0, side * 1.078, 3.215 + row * 0.021, 0.45, 0.014, 0.007, 0, rot_x=side * 0.35, skip=inward_y)

    _make_mesh("metro-hvac-screens", bm_hi, metals, roof_col, lod_min="high", smooth_angle=35.0, recalc_normals=False)


# ---------------------------------------------------------------------------
# Entry point called from upgrade_train_models.py
# ---------------------------------------------------------------------------

def remodel_l_cab_layout(lamp, mats, profile_fn):
    """Idempotent Type L end-car layout remodel (doors, windows, blank wall, cab side window, livery)."""
    scene = bpy.context.scene
    end = -1.0 if lamp == "tail" else 1.0

    if not scene.get("metro_l_cab_remodel_v1"):
        # 1. Hardpoint door centre empties
        for o in bpy.data.objects:
            if o.type == "EMPTY" and o.name.startswith("Ref_DoorCentre_"):
                u = end * o.location.x
                if abs(u - 0.0) < 0.25:
                    o.location.x = end * 0.40
                elif abs(u - 5.6) < 0.25:
                    o.location.x = end * 6.40

        # 2. Door leaf origins (DoorsPlus / DoorsMinus)
        for o in bpy.data.objects:
            if o.type == "MESH" and "Door" in o.name and o.get("metro_door"):
                u = end * o.location.x
                if abs(u - 0.0) < 0.70:
                    o.location.x += end * 0.40
                elif abs(u - 5.6) < 0.70:
                    o.location.x += end * 0.80

        # 3. Doorway-centered interior objects
        door_prefixes = (
            "cabin-door-threshold",
            "cabin-door-jamb-stripe",
            "cabin-door-emergency-cover",
            "cabin-door-emergency-label",
            "cabin-centre-pole",
            "cabin-centre-grip",
            "cabin-pole-foot",
            "cabin-ring-light",
            "cabin-route-display-housing",
            "cabin-route-display-bezel",
            "cabin-route-display-screen",
        )
        for o in bpy.data.objects:
            if o.type != "MESH" or o.name.split(".")[0] not in door_prefixes:
                continue
            lo, hi = world_bounds([o])
            u_mid = end * (lo[0] + hi[0]) * 0.5
            nearest = min((-5.6, 0.0, 5.6), key=lambda d: abs(u_mid - d))
            du = 0.0 if nearest < -2.0 else (0.40 if nearest < 2.0 else 0.80)
            if abs(du) > 1e-6:
                _edit_world_verts(o, lambda p, dx=end * du: setattr(p, "x", p.x + dx))

        # 4. Sidewall TV units (shift with their adjacent doorway)
        tv_prefixes = ("cabin-tv-housing", "cabin-tv-bezel", "cabin-tv-screen")
        for o in bpy.data.objects:
            if o.type != "MESH" or o.name.split(".")[0] not in tv_prefixes:
                continue
            lo, hi = world_bounds([o])
            u_mid = end * (lo[0] + hi[0]) * 0.5
            if abs(u_mid - (-1.2)) < 0.5 or abs(u_mid - 1.2) < 0.5:
                du = 0.40
            elif abs(u_mid - 4.4) < 0.5:
                du = 0.80
            else:
                du = 0.0
            if abs(du) > 1e-6:
                _edit_world_verts(o, lambda p, dx=end * du: setattr(p, "x", p.x + dx))

        # 5. Shift Nanjing side mark onto the clean solid blank wall [7.10, 8.20]
        for o in bpy.data.objects:
            if o.type == "MESH" and o.name.split(".")[0] == "l-nanjing-side-mark":
                _edit_world_verts(o, lambda p, dx=end * (-0.815): setattr(p, "x", p.x + dx))

        # 6. Linearly remap lower side skins, lineLivery strips, cabin-wall-lining, benches & plinths
        for o in list(bpy.data.objects):
            if o.type != "MESH":
                continue
            base = o.name.split(".")[0]
            lo, hi = world_bounds([o])
            ua, ub = sorted((end * lo[0], end * hi[0]))
            mat0 = o.data.materials[0].name if o.data.materials and o.data.materials[0] else ""

            if base in ("car-side-skin", "cabin-wall-lining"):
                if mat0 == "lineLivery":
                    if abs(ua - (-8.275)) < 0.05 and abs(ub - (-6.35)) < 0.08:
                        _remap_u_linear(o, end, ua, ub, -8.275, -6.30)
                    elif abs(ua - (-4.85)) < 0.08 and abs(ub - (-0.75)) < 0.08:
                        _remap_u_linear(o, end, ua, ub, -4.90, -0.30)
                    elif abs(ua - 0.75) < 0.08 and abs(ub - 4.85) < 0.08:
                        _remap_u_linear(o, end, ua, ub, 1.10, 5.70)
                    elif abs(ua - 6.35) < 0.08 and abs(ub - 8.20) < 0.08:
                        _remap_u_linear(o, end, ua, ub, 7.10, 8.20)
                elif hi[2] < 1.65 and lo[2] > 0.55:
                    if abs(ua - (-4.90)) < 0.05 and abs(ub - (-0.70)) < 0.05:
                        _remap_u_linear(o, end, ua, ub, -4.90, -0.30)
                    elif abs(ua - 0.70) < 0.05 and abs(ub - 4.90) < 0.05:
                        _remap_u_linear(o, end, ua, ub, 1.10, 5.70)
                    elif abs(ua - 6.30) < 0.05 and abs(ub - 8.20) < 0.05:
                        _remap_u_linear(o, end, ua, ub, 7.10, 8.20)
            elif base == "cabin-bench":
                if abs(ua - (-4.58)) < 0.05 and abs(ub - (-1.02)) < 0.05:
                    _remap_u_linear(o, end, ua, ub, -4.58, -0.62)
                elif abs(ua - 1.02) < 0.05 and abs(ub - 4.58) < 0.05:
                    _remap_u_linear(o, end, ua, ub, 1.42, 5.38)
                elif ua > 6.4:
                    # Remove cramped cab-end bay seat (Bay 3 between Door 2 and cab bulkhead is open standing space)
                    bpy.data.objects.remove(o, do_unlink=True)
            elif base.startswith("Mesh_") and mat0 == "cabinLining" and 0.65 <= lo[2] <= 0.70 and 1.00 <= hi[2] <= 1.05:
                # Under-seat plinth boxes
                if abs(ua - (-4.49)) < 0.05 and abs(ub - (-1.11)) < 0.05:
                    _remap_u_linear(o, end, ua, ub, -4.49, -0.71)
                elif abs(ua - 1.11) < 0.05 and abs(ub - 4.49) < 0.05:
                    _remap_u_linear(o, end, ua, ub, 1.51, 5.29)
                elif ua > 6.4:
                    bpy.data.objects.remove(o, do_unlink=True)
            elif base in ("seat-end-panel", "seat-end-trim", "seat-end-handrail", "seat-end-grip"):
                u_mid = 0.5 * (ua + ub)
                if u_mid > 6.4:
                    bpy.data.objects.remove(o, do_unlink=True)
                    continue
                du = 0.0
                if abs(u_mid - (-1.02)) < 0.06:
                    du = 0.40
                elif abs(u_mid - 1.02) < 0.06:
                    du = 0.40
                elif abs(u_mid - 4.58) < 0.06:
                    du = 0.80
                if abs(du) > 1e-6:
                    _edit_world_verts(o, lambda p, dx=end * du: setattr(p, "x", p.x + dx))

        # 7. Rebuild Bay 1 & Bay 2 big windows (3.00 m wide) and Bay 3 solid blank wall (no window!)
        _rebuild_l_window_bays(end, mats)

        # 8. Heal old crew door opening [8.905, 9.465] in cab-shell & driver-cab-lining,
        #    update crew door coordinates to [8.34, 8.90], and cut the new curved cab side window!
        shell = bpy.data.objects.get("cab-shell")
        lining = bpy.data.objects.get("driver-cab-lining")
        if shell is not None:
            _heal_crew_opening(shell, end, profile_fn, inset=0.0, flip_normals=False)
            _cut_l_cab_side_window(shell, end)
        if lining is not None:
            _heal_crew_opening(lining, end, profile_fn, inset=0.012, flip_normals=True)
            _cut_l_cab_side_window(lining, end)

        c0, c1 = sorted((end * 8.34, end * 8.90))
        scene["metro_crew_x0"] = round(c0, 4)
        scene["metro_crew_x1"] = round(c1, 4)
        scene["metro_crew_cut_v1"] = False  # let upgrade_crew_doors cut the new [8.34, 8.90] opening!
        scene["metro_l_cab_remodel_v1"] = True

    # Always rebuild metro_upgrade_v1 smooth cab side window + continuous cab flank lineLivery
    _build_l_cab_side_window_and_livery(end, mats, profile_fn)
