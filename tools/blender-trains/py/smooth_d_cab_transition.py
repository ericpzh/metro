"""Smooth the Type D cab roof-to-nose paint transition (eliminating the sharp kink at u=6.86).

Replaces the straight upward-tilted doorSatin/trainBody line (u=5.45..6.86) + abrupt ~41 deg
corner into d-cab-gold-trim with a C1-continuous quadratic Bezier fillet from
  P0 = (u=5.65, z=2.690, dz/du=0)  -- horizontal join to d-car-shoulder (u=5.45)
  P1 = (u=6.948, z=2.690)          -- exact tangent intersection
  P2 = (u=7.429, z=2.328, dz/du=-0.753) -- exact C1 tangent join to d-cab-gold-trim & d-cab-livery

Updates:
  1. d-cab-shell: bisects smooth 18-segment fillet seams for trainBody/doorSatin/lineLivery
     and re-applies polish_surfaces.clean_skin analytic d_nose_normal shading.
  2. d-cab-gold-trim: replaces the straight u < 7.425 upper tail with a smooth 14-station
     curved ribbon following the exact fillet and feathering cleanly into the shell at u=5.85.
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PY_DIR = os.path.dirname(os.path.abspath(__file__))
if PY_DIR not in sys.path:
    sys.path.insert(0, PY_DIR)
import polish_surfaces

U_SEAM = 5.450
Z_HORIZ = 2.690
# Exact circular-arc fillet tangent to horizontal z = 2.690 and the untouched d-cab-gold-trim
# diagonal at station u = 7.5284 (z = 2.2536, slope dz/du = -0.7364, angle = 36.37 deg):
#   apex u_apex = 7.5284 + (2.690 - 2.2536) / (-0.7364) = 6.9358
#   tangent leg L = hypot(7.5284 - 6.9358, 2.2536 - 2.690) = 0.7359 m
#   constant radius R = L / tan(theta/2) = 2.238 m  -> zero knee at either end!
U_JOIN = 7.5284
Z_JOIN = 2.2536
SLOPE_JOIN = -0.7364
THETA_JOIN = math.atan(-SLOPE_JOIN)
U_APEX = U_JOIN + (Z_HORIZ - Z_JOIN) / SLOPE_JOIN
LEG_LEN = math.hypot(U_JOIN - U_APEX, Z_JOIN - Z_HORIZ)
ARC_R = LEG_LEN / math.tan(0.5 * THETA_JOIN)
U_ARC_START = U_APEX - LEG_LEN   # ~6.200
Z_ARC_CENTER = Z_HORIZ - ARC_R   # ~0.452
U_GRAY_END = 6.900
GRAY_H0 = 0.175  # 2.865 - 2.690 at u=5.45


def fillet_uz(t):
    """Parameterize the exact circular-arc fillet for t in [0, 1] (u=U_ARC_START .. U_JOIN)."""
    ang = t * THETA_JOIN
    u = U_ARC_START + ARC_R * math.sin(ang)
    z = Z_ARC_CENTER + ARC_R * math.cos(ang)
    return u, z


def fillet_z_at_u(u):
    """Exact height of the smooth circular-arc blue/gray-to-white fillet curve at u = end * x."""
    if u <= U_ARC_START:
        return Z_HORIZ
    if u >= U_JOIN:
        return Z_JOIN + SLOPE_JOIN * (u - U_JOIN)
    du = u - U_ARC_START
    return Z_ARC_CENTER + math.sqrt(max(0.0, ARC_R * ARC_R - du * du))


def gray_top_z_at_u(u):
    """C1-smooth continuation of the d-car-shoulder blue-to-gray line (slope -0.0515 at u=5.45)
    curving smoothly into the circular-arc fillet at u = U_GRAY_END (6.90)."""
    zb = fillet_z_at_u(u)
    if u >= U_GRAY_END:
        return zb
    span = U_GRAY_END - U_SEAM
    s = max(0.0, min(1.0, (u - U_SEAM) / span))
    z0 = Z_HORIZ + GRAY_H0  # 2.865 at u=5.45
    z1 = fillet_z_at_u(U_GRAY_END)  # ~2.578 at u=6.90
    slope0 = (2.865 - 3.143) / (5.45 - 0.05)  # exact slope matching d-car-shoulder (-0.05148)
    # Quadratic matching z(0)=z0, z'(0)=slope0*span, z(1)=z1 (also arrives nearly tangent to fillet at u=6.90!)
    return z0 + (slope0 * span) * s + (z1 - z0 - slope0 * span) * s * s


def ensure_mat_slot(obj, mat):
    for i, m in enumerate(obj.data.materials):
        if m == mat:
            return i
    obj.data.materials.append(mat)
    return len(obj.data.materials) - 1


def bisect_polyline_on_shell(bm, end, side, pts_uz, z_margin=0.22):
    """Cut a smooth piecewise-linear polyline in (u, z) into d-cab-shell faces on one side."""
    for (u0, z0), (u1, z1) in zip(pts_uz, pts_uz[1:]):
        du = u1 - u0
        dz = z1 - z0
        ln = math.hypot(du, dz)
        if ln < 1e-6:
            continue
        # Plane normal in world (x, y, z) perpendicular to segment in (u, z), vertical in y
        plane_co = Vector((end * u0, side * 1.2, z0))
        plane_no = Vector((-end * dz, 0.0, du)).normalized()
        u_lo, u_hi = min(u0, u1) - 0.002, max(u0, u1) + 0.002
        z_lo, z_hi = min(z0, z1) - z_margin, max(z0, z1) + z_margin

        # Only bisect faces whose vertices overlap this segment's u-interval and z-band on this side
        seg_faces = []
        for f in bm.faces:
            xs = [end * v.co.x for v in f.verts]
            ys = [side * v.co.y for v in f.verts]
            zs = [v.co.z for v in f.verts]
            if max(ys) < 0.45:
                continue
            if max(xs) < u_lo or min(xs) > u_hi:
                continue
            if max(zs) < z_lo or min(zs) > z_hi:
                continue
            # Also ensure face actually straddles or touches the segment u-range (exclude far-away faces)
            # Restrict further: centroid u within [u0 - 0.08, u1 + 0.08] and centroid z near segment
            c = f.calc_center_median()
            cu = end * c.x
            if cu < u_lo - 0.08 or cu > u_hi + 0.08:
                continue
            seg_faces.append(f)
        if not seg_faces:
            continue
        seg_edges = {e for f in seg_faces for e in f.edges}
        seg_verts = {v for f in seg_faces for v in f.verts}
        bmesh.ops.bisect_plane(
            bm,
            geom=list(seg_verts) + list(seg_edges) + seg_faces,
            plane_co=plane_co,
            plane_no=plane_no,
        )


def smooth_shell(shell, end, mat_body, mat_gray, mat_blue):
    me = shell.data
    wm = shell.matrix_world
    wm_inv = wm.inverted()
    idx_body = ensure_mat_slot(shell, mat_body)
    idx_gray = ensure_mat_slot(shell, mat_gray)
    idx_blue = ensure_mat_slot(shell, mat_blue)

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # Build smooth 20-segment circular-arc fillet polyline (u=5.45 .. 7.56) and 14-segment gray-top polyline
    bot_pts = [(U_SEAM, Z_HORIZ)]
    n_bot = 20
    for i in range(n_bot + 1):
        bot_pts.append(fillet_uz(i / n_bot))
    bot_pts.append((7.58, fillet_z_at_u(7.58)))

    top_pts = []
    n_top = 14
    for i in range(n_top + 1):
        u = U_SEAM + (U_GRAY_END - U_SEAM) * (i / n_top)
        top_pts.append((u, gray_top_z_at_u(u)))

    for side in (-1.0, 1.0):
        bisect_polyline_on_shell(bm, end, side, bot_pts, z_margin=0.14)
        bisect_polyline_on_shell(bm, end, side, top_pts, z_margin=0.14)

    # Re-assign materials across u in [5.45, 7.56], |y| > 0.35, z > 2.15
    for f in bm.faces:
        c = f.calc_center_median()
        u = end * c.x
        ay = abs(c.y)
        if u < U_SEAM - 0.01 or u > 7.56:
            continue
        if c.z < 2.18:
            continue
        zb = fillet_z_at_u(u)
        zt = gray_top_z_at_u(u)
        if ay < 0.45 and c.z > 2.85:
            # Top crown above nose mask
            f.material_index = idx_blue
            continue
        if c.z < zb:
            f.material_index = idx_body
        elif u < U_GRAY_END and c.z < zt:
            f.material_index = idx_gray
        else:
            f.material_index = idx_blue

    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)
    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()

    # Restore exact analytic smooth nose normals
    polish_surfaces.clean_skin(shell, "D", "d-cab-shell")


def smooth_gold_trim(gt, shell, end):
    """Replace the sharp u < 7.425 upper ends of d-cab-gold-trim with a smooth curved ribbon
    following the Bezier fillet and feathering cleanly into d-cab-shell at u = 5.85."""
    swm = shell.matrix_world
    shell_tree = BVHTree.FromPolygons(
        [swm @ v.co for v in shell.data.vertices],
        [p.vertices[:] for p in shell.data.polygons],
    )

    def shell_hit(u, side, z):
        # Cast ray inward from outside the cheek toward the centerline
        origin = Vector((end * u, side * 2.5, z))
        direction = Vector((0.0, -side, 0.0))
        loc, nrm, _, _ = shell_tree.ray_cast(origin, direction, 3.0)
        if loc is None:
            # Fallback to nearest point
            loc, nrm, _, _ = shell_tree.find_nearest(Vector((end * u, side * 1.2, z)))
        # Ensure normal points outward
        if nrm.y * side < 0 and nrm.z < 0:
            nrm = -nrm
        return loc, nrm.normalized()

    me = gt.data
    wm = gt.matrix_world
    wm_inv = wm.inverted()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    # Delete faces strictly aft of the join station (u < 7.524)
    dead_faces = [f for f in bm.faces if end * f.calc_center_median().x < 7.524]
    if dead_faces:
        bmesh.ops.delete(bm, geom=dead_faces, context="FACES")
    loose_verts = [v for v in bm.verts if not v.link_faces]
    if loose_verts:
        bmesh.ops.delete(bm, geom=loose_verts, context="VERTS")

    # For each side, find the 4 boundary vertices right at the join station (u ~ 7.528)
    for side in (1.0, -1.0):
        join_verts = [
            v for v in bm.verts
            if side * v.co.y > 0.5 and abs(end * v.co.x - U_JOIN) < 0.02
        ]
        # Order by z ascending: [c0 (tucked outer), c1 (outer top), c2 (mid), c3 (inner top)]
        join_verts.sort(key=lambda v: v.co.z)
        if len(join_verts) != 4:
            raise RuntimeError(f"Expected 4 join vertices on side {side}, got {len(join_verts)}")

        # Determine existing face winding at the join edge (between c0..c3)
        e01 = bm.edges.get((join_verts[0], join_verts[1]))
        flip = False
        if e01 and e01.link_faces:
            f_adj = e01.link_faces[0]
            loops = list(f_adj.loops)
            for li, lp in enumerate(loops):
                if lp.vert == join_verts[0] and loops[(li + 1) % len(loops)].vert == join_verts[1]:
                    flip = True
                    break

        # Measure exact join geometry at u = U_JOIN
        p0_j, p1_j, p2_j, p3_j = [v.co.copy() for v in join_verts]
        loc_j, nrm_j = shell_hit(U_JOIN, side, p1_j.z)
        lift_j = (p1_j - loc_j).dot(nrm_j)
        dz_rib_j = p3_j.z - p1_j.z  # ~0.028 m vertical span of the 25mm ribbon
        dz_lip_j = p1_j.z - p0_j.z  # ~0.012 m tucked outer lip drop

        # Generate 18 smooth stations along the circular arc from U_JOIN back to U_ARC_START (6.20),
        # then feather cleanly horizontally to u = 5.95 while tapering width smoothly down to 0.04.
        n_arc = 16
        n_tail = 3
        stations = []
        for i in range(1, n_arc + 1):
            t = 1.0 - i / n_arc
            u, z_out = fillet_uz(t)
            frac = (u - 5.95) / (U_JOIN - 5.95)
            stations.append((u, z_out, max(0.0, frac)))
        for i in range(1, n_tail + 1):
            u = U_ARC_START - (U_ARC_START - 5.95) * (i / n_tail)
            frac = max(0.0, (u - 5.95) / (U_JOIN - 5.95))
            stations.append((u, Z_HORIZ, frac))

        prev_row = join_verts
        for idx_s, (u, z_out, frac) in enumerate(stations):
            is_last = idx_s == len(stations) - 1
            w_scale = 0.05 + 0.95 * math.pow(frac, 0.85)
            if is_last:
                lift = -0.0025
            else:
                lift = 0.0022 + (lift_j - 0.0022) * math.pow(frac, 0.8)

            dz_tot = dz_rib_j * w_scale
            loc1, n1 = shell_hit(u, side, z_out)
            loc2, n2 = shell_hit(u, side, z_out + 0.5 * dz_tot)
            loc3, n3 = shell_hit(u, side, z_out + dz_tot)

            c1 = loc1 + n1 * lift
            c0 = loc1 - n1 * 0.003 + Vector((0.0, 0.0, -dz_lip_j * w_scale * 0.7))
            c2 = loc2 + n2 * lift
            c3 = loc3 + n3 * lift

            cur_row = [bm.verts.new(c0), bm.verts.new(c1), bm.verts.new(c2), bm.verts.new(c3)]
            for k in range(3):
                if flip:
                    quad = (prev_row[k + 1], prev_row[k], cur_row[k], cur_row[k + 1])
                else:
                    quad = (prev_row[k], prev_row[k + 1], cur_row[k + 1], cur_row[k])
                f = bm.faces.new(quad)
                f.smooth = True
            prev_row = cur_row

    bm.normal_update()
    for e in bm.edges:
        e.smooth = e.calc_face_angle(0.0) < 0.6

    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()
    if "custom_normal" in me.attributes:
        me.attributes.remove(me.attributes["custom_normal"])
    me.update()


def process_cab(blend_path, end):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    shell = bpy.data.objects["d-cab-shell"]
    gt = bpy.data.objects["d-cab-gold-trim"]
    mat_body = bpy.data.materials["trainBody"]
    mat_gray = bpy.data.materials["doorSatin"]
    mat_blue = bpy.data.materials["lineLivery"]

    smooth_shell(shell, end, mat_body, mat_gray, mat_blue)
    smooth_gold_trim(gt, shell, end)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    print(f"Smoothed {os.path.basename(blend_path)} (end={end:+.0f})")


def main():
    process_cab("blender/trains/type-d/train-d-cab-lead.blend", +1.0)
    process_cab("blender/trains/type-d/train-d-cab-trail.blend", -1.0)


if __name__ == "__main__":
    main()
