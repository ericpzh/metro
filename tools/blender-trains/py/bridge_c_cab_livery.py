"""Bridge the front-to-side A-pillar gap on Type C cab liveries.

Connects `cab-face-paint` (`trainDark`) cleanly across the rounded corner to
`c-cab-cheek-paint` (both top brow and side pillar), removes the thin vertical
`cab-livery-paint` sliver along the outer edge of `cab-face-paint`, and bridges
the lower `cab-livery-paint` (`lineLivery`) chin ribbon with C1 continuity into
`c-cab-cheek-livery`.

Run in Blender on `train-c-cab-lead.blend` and `train-c-cab-trail.blend`:
  blender --background --factory-startup <blend> --python tools/blender-trains/py/bridge_c_cab_livery.py -- --save
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import emit_json, parse_script_args
import polish_surfaces

# RoundedBoxGeometry(2.8, 2.6, 2.66, 5, 0.42) corner geometry in unraked shell-local coords:
#   shell center = (outward * 9.9, 0, 1.82), nose = outward * 11.3, rake = 0.29 above z = 0.9
#   corner center: ux_c = 0.98, ay_c = 0.88, radius = 0.42 (z in [0.91, 2.73], sphere above 2.73)
UX_C = 0.98
AY_C = 0.88
RAKE = 0.29
RAKE_Z0 = 0.90
SHELL_CX = 9.9

# Exact anchor angles (radians) around the rounded corner:
#   TH_FRONT: front face sill end (ay = 0.923, ux = 1.3957)
#   TH_CHEEK_BOT: bottom tip of c-cab-cheek-paint / c-cab-cheek-livery (ux = 1.3060, ay = 1.1446)
#   TH_CHEEK_TOP: top peak of c-cab-cheek-paint (ux = 1.1435, ay = 1.1803, z = 2.9724)
TH_FRONT = math.atan2(0.923 - AY_C, 1.3957 - UX_C)          # 0.10256 rad (5.88 deg)
TH_CHEEK_BOT = math.atan2(1.1446 - AY_C, 1.3060 - UX_C)     # 0.68184 rad (39.07 deg)
TH_CHEEK_TOP = math.atan2(1.1803 - AY_C, 1.1435 - UX_C)     # 1.07219 rad (61.43 deg)


def hermite(s, z0, z1, m0, m1):
    s2 = s * s
    s3 = s2 * s
    return (2 * s3 - 3 * s2 + 1) * z0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * z1 + (s3 - s2) * m1


def sample_cubic_bezier(p0, p1, p2, p3, n=48):
    pts = []
    for i in range(n + 1):
        t = i / n
        u = 1.0 - t
        x = u**3 * p0[0] + 3 * u**2 * t * p1[0] + 3 * u * t**2 * p2[0] + t**3 * p3[0]
        z = u**3 * p0[1] + 3 * u**2 * t * p1[1] + 3 * u * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, z))
    return pts


# Exact trailing curves of c-cab-cheek-paint (rim=False) and c-cab-cheek-livery (rim=True)
# from CCabFace.ts: bezierCurveTo(1.056/1.02, 2.47, 1.08/1.051, 1.585, 1.306, 1.322/1.255)
# and top rear curve from (1.1435, 2.9724) back to (1.102, 2.893)
CHEEK_TRAIL_DARK = sample_cubic_bezier((1.102, 2.893), (1.056, 2.47), (1.080, 1.585), (1.306, 1.322), 64)
CHEEK_TRAIL_LIVERY = sample_cubic_bezier((1.102, 2.893), (1.020, 2.47), (1.051, 1.585), (1.306, 1.255), 64)


def x_along_curve(pts, z):
    """Return unraked local x along a cheek trailing curve at height z (pts ordered top->bottom)."""
    if z >= pts[0][1]:
        return pts[0][0]
    if z <= pts[-1][1]:
        return pts[-1][0]
    for i in range(len(pts) - 1):
        x0, z0 = pts[i]
        x1, z1 = pts[i + 1]
        if z0 >= z >= z1:
            f = (z0 - z) / max(1e-9, z0 - z1)
            return x0 + (x1 - x0) * f
    return pts[-1][0]


def world_to_unraked(p, outward):
    x_out = outward * p.x
    ux = x_out + RAKE * max(0.0, p.z - RAKE_Z0) - SHELL_CX
    ay = abs(p.y)
    return ux, ay, p.z


def corner_theta(ux, ay):
    return math.atan2(max(0.0, ay - AY_C), max(1e-7, ux - UX_C))


def z_top_curve(th):
    """Smooth upper brow curve from cab-face-paint crown (th=0, z=2.980) to cheek peak (th=TH_CHEEK_TOP, z=2.9724)."""
    if th <= 0.0:
        return 2.980
    if th <= TH_CHEEK_TOP:
        s = th / TH_CHEEK_TOP
        # Monotonic smooth curve: z(0)=2.980, z(1)=2.9724, gentle downward tangent at 0, flat (0 slope) at peak
        return hermite(s, 2.980, 2.9724, -0.022, 0.0)
    # Past the cheek peak (aft on the rear crown of c-cab-cheek-paint), drop below the rear crown
    # so white cab-shell faces aft of the peak are never claimed.
    d = th - TH_CHEEK_TOP
    return 2.9724 - 0.50 * d


def z_dark_bot_curve(th):
    """C1 lower dark-mask sill bridging front mask (ay=0.88..0.923) to cheek bottom tip (th=TH_CHEEK_BOT, z=1.322)."""
    if th <= TH_FRONT:
        # Match CCabFace sill slope linearly on [0, TH_FRONT]: ay=0.88 -> 1.2297, ay=0.923 -> 1.233
        s = max(0.0, th) / TH_FRONT
        return 1.2297 + (1.233 - 1.2297) * s
    if th <= TH_CHEEK_BOT:
        dth = TH_CHEEK_BOT - TH_FRONT
        s = (th - TH_FRONT) / dth
        return hermite(s, 1.233, 1.322, 0.03214 * dth, 0.308 * dth)
    # Past the cheek bottom tip, rise steeply (matching cheek trailing slope) so aft cab-shell stays white
    return 1.322 + 0.45 * (th - TH_CHEEK_BOT)


def z_livery_bot_curve(th):
    """C1 lower line-livery edge bridging front chin ribbon (z=1.1647..1.168) to cheek livery tip (z=1.255)."""
    if th <= TH_FRONT:
        s = max(0.0, th) / TH_FRONT
        return 1.1647 + (1.168 - 1.1647) * s
    if th <= TH_CHEEK_BOT:
        dth = TH_CHEEK_BOT - TH_FRONT
        s = (th - TH_FRONT) / dth
        return hermite(s, 1.168, 1.255, 0.03214 * dth, 0.342 * dth)
    return 1.255 + 0.45 * (th - TH_CHEEK_BOT)


def split_triangles_by_fn(tris, fn, filter_tri):
    """Split a list of triangles [(p0, p1, p2), ...] cleanly along fn(p) == 0.

    Only triangles where `filter_tri(tri)` is True are tested. Because edge crossings
    are computed deterministically from ordered endpoint coords, shared edges between
    adjacent triangles always receive the exact same split point (zero T-junctions).
    """
    out = []
    for tri in tris:
        if not filter_tri(tri):
            out.append(tri)
            continue
        vals = [fn(p) for p in tri]
        eps = 1e-6
        pos = [v > eps for v in vals]
        neg = [v < -eps for v in vals]
        if not (any(pos) and any(neg)):
            out.append(tri)
            continue

        # Bisect edge (a, b) deterministically regardless of vertex order
        def cut_edge(pa, va, pb, vb):
            # Canonical order by coordinate tuple so shared edges match bit-for-bit
            ta = (round(pa.x, 7), round(pa.y, 7), round(pa.z, 7))
            tb = (round(pb.x, 7), round(pb.y, 7), round(pb.z, 7))
            if ta > tb:
                pa, va, pb, vb = pb, vb, pa, va
            lo, hi = 0.0, 1.0
            vlo = va
            for _ in range(24):
                mid = 0.5 * (lo + hi)
                pm = pa.lerp(pb, mid)
                vm = fn(pm)
                if (vm > 0) == (vlo > 0):
                    lo, vlo = mid, vm
                else:
                    hi = mid
            return pa.lerp(pb, 0.5 * (lo + hi))

        # Split polygon into positive and negative polygons
        poly_pos = []
        poly_neg = []
        for i in range(3):
            pa, va = tri[i], vals[i]
            pb, vb = tri[(i + 1) % 3], vals[(i + 1) % 3]
            if va >= -eps:
                poly_pos.append(pa)
            if va <= eps:
                poly_neg.append(pa)
            if (va > eps and vb < -eps) or (va < -eps and vb > eps):
                pm = cut_edge(pa, va, pb, vb)
                poly_pos.append(pm)
                poly_neg.append(pm)

        for poly in (poly_pos, poly_neg):
            # Deduplicate consecutive identical points
            clean = []
            for pt in poly:
                if not clean or (pt - clean[-1]).length > 1e-6:
                    clean.append(pt)
            if len(clean) >= 3 and (clean[0] - clean[-1]).length <= 1e-6:
                clean.pop()
            for j in range(1, len(clean) - 1):
                a, b, c = clean[0], clean[j], clean[j + 1]
                if (b - a).cross(c - a).length > 1e-10:
                    out.append((a, b, c))
    return out


def extract_world_tris(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    wm = obj.matrix_world
    tris = [tuple((wm @ v.co).copy() for v in f.verts) for f in bm.faces]
    bm.free()
    return tris


def write_world_tris(obj, tris):
    wm_inv = obj.matrix_world.inverted()
    bm = bmesh.new()
    for a, b, c in tris:
        va = bm.verts.new(wm_inv @ a)
        vb = bm.verts.new(wm_inv @ b)
        vc = bm.verts.new(wm_inv @ c)
        try:
            bm.faces.new((va, vb, vc))
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-12], context="FACES")
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def bridge_c_cab():
    scene = bpy.context.scene
    stock = scene.get("metro_train_stock")
    if stock != "C":
        raise RuntimeError(f"Expected Type C blend, got stock={stock!r}")
    outward = -1.0 if scene.get("metro_train_lamp") == "tail" else 1.0

    shell_obj = bpy.data.objects["cab-shell"]
    face_obj = bpy.data.objects["cab-face-paint"]
    livery_obj = bpy.data.objects["cab-livery-paint"]

    shell_tris = extract_world_tris(shell_obj)
    face_tris = extract_world_tris(face_obj)
    livery_tris = extract_world_tris(livery_obj)

    orig_counts = {
        "shell": len(shell_tris),
        "face": len(face_tris),
        "livery": len(livery_tris),
    }

    # Filter: only triangles in the rounded front-corner zone (both +Y and -Y sides)
    def in_corner_zone(tri):
        for p in tri:
            ux, ay, z = world_to_unraked(p, outward)
            if ux >= 1.04 and ay >= 0.86 and 1.12 <= z <= 3.02:
                return True
        return False

    # Signed-distance curves for splitting cab-shell along exact top/dark-bot/livery-bot boundaries
    def phi_top(p):
        ux, ay, z = world_to_unraked(p, outward)
        return z - z_top_curve(corner_theta(ux, ay))

    def phi_dark_bot(p):
        ux, ay, z = world_to_unraked(p, outward)
        return z - z_dark_bot_curve(corner_theta(ux, ay))

    def phi_livery_bot(p):
        ux, ay, z = world_to_unraked(p, outward)
        return z - z_livery_bot_curve(corner_theta(ux, ay))

    def phi_ay_cut(p):
        _, ay, _ = world_to_unraked(p, outward)
        return ay - AY_C

    def phi_cheek_bot_stop(p):
        ux, ay, _ = world_to_unraked(p, outward)
        return corner_theta(ux, ay) - TH_CHEEK_BOT

    def phi_cheek_top_stop(p):
        ux, ay, _ = world_to_unraked(p, outward)
        return corner_theta(ux, ay) - TH_CHEEK_TOP

    # Split cab-shell triangles cleanly at all bridge boundaries
    for fn in (phi_ay_cut, phi_cheek_bot_stop, phi_cheek_top_stop, phi_top, phi_dark_bot, phi_livery_bot):
        shell_tris = split_triangles_by_fn(shell_tris, fn, in_corner_zone)

    # Also split cab-livery-paint at phi_dark_bot so the thin vertical side sliver cleanly separates
    # from the lower front chin ribbon
    livery_tris = split_triangles_by_fn(livery_tris, phi_dark_bot, in_corner_zone)

    # Re-classify cab-shell triangles:
    # A triangle in cab-shell moves to:
    #   - cab-face-paint if inside the A-pillar dark bridge
    #   - cab-livery-paint if inside the lower corner livery ribbon bridge
    #   - stays in cab-shell otherwise
    kept_shell = []
    added_face_from_shell = 0
    added_livery_from_shell = 0

    for tri in shell_tris:
        c = (tri[0] + tri[1] + tri[2]) / 3.0
        ux, ay, z = world_to_unraked(c, outward)
        if ay >= AY_C - 1e-5 and ux >= UX_C:
            th = corner_theta(ux, ay)
            zt = z_top_curve(th)
            zd = z_dark_bot_curve(th)
            zl = z_livery_bot_curve(th)
            # Check dark bridge: th <= TH_CHEEK_TOP, between zd and zt, and forward of cheek trailing curve
            if th <= TH_CHEEK_TOP + 1e-4 and zd <= z <= zt:
                x_trail = x_along_curve(CHEEK_TRAIL_DARK, z) if z >= 1.322 else 1.306
                if ux >= x_trail - 0.002 and (z >= 1.322 or th <= TH_CHEEK_BOT + 1e-4):
                    face_tris.append(tri)
                    added_face_from_shell += 1
                    continue
            # Check green livery bridge: th <= TH_CHEEK_BOT, between zl and zd
            if th <= TH_CHEEK_BOT + 1e-4 and zl <= z < zd:
                livery_tris.append(tri)
                added_livery_from_shell += 1
                continue
        kept_shell.append(tri)

    # Re-classify cab-livery-paint triangles: move the thin vertical side sliver (z > z_dark_bot)
    # into cab-face-paint so no green hairline bleeds between front mask and dark bridge!
    kept_livery = []
    moved_sliver_to_face = 0
    for tri in livery_tris:
        c = (tri[0] + tri[1] + tri[2]) / 3.0
        ux, ay, z = world_to_unraked(c, outward)
        if ay >= AY_C - 1e-4:
            th = corner_theta(ux, ay)
            if z > z_dark_bot_curve(th) + 1e-4:
                face_tris.append(tri)
                moved_sliver_to_face += 1
                continue
        kept_livery.append(tri)

    write_world_tris(shell_obj, kept_shell)
    write_world_tris(face_obj, face_tris)
    write_world_tris(livery_obj, kept_livery)

    # Re-apply polish_surfaces analytic cab normals so shading across the seams is 100% seamless
    for obj, name in ((shell_obj, "cab-shell"), (face_obj, "cab-face-paint"), (livery_obj, "cab-livery-paint")):
        polish_surfaces.clean_skin(obj, "C", name)

    return {
        "lamp": scene.get("metro_train_lamp"),
        "orig": orig_counts,
        "addedFaceFromShell": added_face_from_shell,
        "addedLiveryFromShell": added_livery_from_shell,
        "movedSliverToFace": moved_sliver_to_face,
        "final": {
            "shell": len(shell_obj.data.polygons),
            "face": len(face_obj.data.polygons),
            "livery": len(livery_obj.data.polygons),
        },
    }


def main():
    args = parse_script_args()
    result = bridge_c_cab()
    if "--save" in args:
        bpy.ops.wm.save_mainfile()
        result["saved"] = True
    emit_json(result)


if __name__ == "__main__":
    main()
