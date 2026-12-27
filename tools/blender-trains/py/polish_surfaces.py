"""Repair the imported train skins in place, without re-importing the cars.

Run in Blender on an upgraded car or roof with --python polish_surfaces.py -- --save.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import STOCK_SPECS, emit_json, parse_script_args

CAB_PANELS = {
    "cab-shell",
    "cab-face-paint",
    "cab-livery-paint",
    "a-cab-apron-paint",
    "b-cab-accent-paint",
    "c-cab-cheek-paint",
    "c-cab-cheek-livery",
    "c-cab-skirt-paint",
}


def profile_width(profile, z):
    for (a, y0), (b, y1) in zip(profile, profile[1:]):
        if a - 0.00001 <= z <= b + 0.00001 and b > a:
            return y0 + (y1 - y0) * (z - a) / (b - a)
    raise ValueError(f"Off profile at {z}")


def d_paint():
    """Loft the D nose bands together. Offsetting split triangles tore the paint."""
    shell = bpy.data.objects["d-cab-shell"]
    # Work in nose coordinates on both ends. The imported mask and the hardware
    # follow DTrainCabFace's ellipse, projected vertically onto this exact mesh.
    tree = BVHTree.FromPolygons(
        [v.co for v in shell.data.vertices], [p.vertices[:] for p in shell.data.polygons]
    )
    length, width = 2.205, 1.175
    sign = -1 if bpy.context.scene["metro_train_lamp"] == "tail" else 1

    def point(angle, inset):
        c, s = math.cos(angle), math.sin(angle)
        nx, ny = c / length, s / width
        scale = inset / math.hypot(nx, ny)
        return Vector((-2.35 + length * c - nx * scale, width * s - ny * scale, 4))

    # Arc length along the paint centreline locates the two quarter lights.
    arc = [0.0]
    for i in range(256):
        arc.append(arc[-1] + (point((i + 1) * math.pi / 256, 0) - point(i * math.pi / 256, 0)).length)

    def angle_at(distance):
        i = next(i for i in range(256) if arc[i + 1] >= distance)
        return (i + (distance - arc[i]) / (arc[i + 1] - arc[i])) * math.pi / 256

    def ring(inset, lift):
        # Leave a 12 mm overlap behind the rubber seals. Fade back to the
        # original 128 stations at the edge of the black windscreen mask.
        t = min(1.0, max(0.0, (inset - 0.105) / 0.136))
        across = (0.012 + t * 0.136) / 0.16
        start = angle_at(2.400 - 0.13 * across)
        end = angle_at(2.958 + 0.38 * across)
        weight = min(1.0, (0.33 - inset) / 0.089)
        row = []
        for j in range(128):
            k = min(j, 128 - j)
            if k <= 28:
                a = start * k / 28
            elif k <= 40:
                a = start + (end - start) * (k - 28) / 12
            else:
                a = end + (math.pi - end) * (k - 40) / 24
            a = weight * a + (1 - weight) * math.pi * k / 64
            p = point(a if j <= 64 else -a, inset)
            p.x *= sign
            p.y *= sign
            if 0.105 < inset < 0.241 and 28 < k < 40:
                row.append(None)
                continue
            hit = tree.ray_cast(p, (0, 0, -1))[0]
            if hit is None or hit.z < 1:
                raise ValueError(f"Paint missed nose at {p}")
            hit.z += lift
            row.append(hit)
        return row

    for name, courses in (
        (
            "d-cab-livery",
            [
                (0, 0.010),
                (0.035, 0.010),
                (0.07, 0.010),
                (0.105, 0.010),
                (0.139, 0.010),
                (0.173, 0.010),
                (0.207, 0.010),
                (0.241, 0.010),
                (0.27, 0.010),
                (0.30, 0.010),
                (0.33, 0.010),
            ],
        ),
        ("d-cab-gold-trim", [(-0.025, -0.002), (-0.025, 0.010), (-0.0125, 0.010), (0, 0.010)]),
    ):
        obj = bpy.data.objects[name]
        transform = obj.matrix_world.inverted() @ shell.matrix_world
        bm = bmesh.new()
        prev = None
        for inset, lift in courses:
            row = [bm.verts.new(transform @ p) if p is not None else None for p in ring(inset, lift)]
            if prev:
                for j in range(128):
                    if 0.105 < inset <= 0.241 and 28 <= min(j, 127 - j) < 40:
                        continue
                    k = (j + 1) % 128
                    face = bm.faces.new((prev[j], prev[k], row[k], row[j]))
                    face.smooth = True
            prev = row
        bm.normal_update()
        for edge in bm.edges:
            edge.smooth = edge.calc_face_angle(0.0) < 0.6
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
        if "custom_normal" in obj.data.attributes:
            obj.data.attributes.remove(obj.data.attributes["custom_normal"])


def underfloor(stock):
    """Close the open strip between the rolled bottom edges above the bogies."""
    sill = bpy.data.objects["d-car-sill" if stock == "D" else "car-side-skin"]
    # The object's cached bound_box still describes the unexpanded D sill.
    points = [sill.matrix_world @ v.co for v in sill.data.vertices]
    ends = min(p.x for p in points), max(p.x for p in points)
    half = min(abs(p.y) for p in points)
    bottom = min(p.z for p in points)
    mesh = bpy.data.meshes.new("metro-underfloor")
    mesh.from_pydata([(x, y, bottom) for x in ends for y in (-half, half)], [], [(0, 1, 3, 2)])
    mesh.materials.append(sill.active_material)
    bpy.data.collections["TrainBody"].objects.link(bpy.data.objects.new(mesh.name, mesh))


def section_normal(stock, p):
    """Common tangents at the sill, waist, crown and removable roof joins."""
    y, z = abs(p.y), p.z
    side = math.copysign(1, p.y)
    half = STOCK_SPECS[stock]["width"] / 2
    if stock == "D":
        if z >= 2.30:
            return Vector((0, side * max(0, y - 0.5) / 1.15**2, (z - 2.30) / 0.95**2)).normalized()
        if z >= 1.05:
            t = min(1.0, (z - 1.05) / 0.8)
            return Vector((0, side, -0.225 * t * (1 - t))).normalized()
        if z >= 0.57 - 1e-5:
            r = (1.05 - z) / 0.60
            slope = 0.41 * 0.72 / 0.60 * r / math.sqrt(1 - r * r)
            return Vector((0, side, -slope)).normalized()
        return Vector((0, side * max(0, y - 1.06992) / 0.72**2, (z - 1.05) / 0.60**2)).normalized()
    if z >= 2.73:
        return Vector((0, side * max(0, y - half + 0.42), z - 2.73)).normalized()
    if z >= 0.91:
        return Vector((0, side, 0))
    # The widened base compresses the upper section of the original .42 m
    # circle horizontally. Ease its tangent through the lower rolled edge.
    if z >= 0.57 - 1e-5:
        dz = z - 0.91
        return Vector((0, side * math.sqrt(0.42**2 - dz**2), 0.54 * dz)).normalized()
    return Vector((0, side * max(0, y - half + 0.33953), z - 0.91)).normalized()


def cab_normal(stock, p):
    """Undo CabRake's setback before evaluating the rounded box. Paint cuts
    and the adjoining white panels need the same normal at any point."""
    spec = STOCK_SPECS[stock]
    nose = spec["length"] / 2 + spec["cab_extension"]
    rake = 0.29 if stock == "C" else 0.18
    front = abs(p.x) - nose + rake * max(0, p.z - 0.90)
    nx = max(0, front + 0.42)
    ny = max(0, abs(p.y) - spec["width"] / 2 + 0.42)
    nz = p.z - min(2.73, max(0.91, p.z))
    if nz < 0:
        # The forward 82 cm fades out the extra width of the lower skin.
        t = min(1, max(0, (abs(p.x) - nose + 0.85) / 0.82))
        fade = 1 - t * t * (3 - 2 * t)
        rise = min(0.34, -nz)
        ny = max(0, ny - 0.46 * fade * (0.42 - math.sqrt(0.42**2 - rise**2)))
        nz *= 1 - 0.46 * fade * min(1, max(0, (p.z - 0.51) / 0.06))
    if p.z > 0.90:
        nz += nx * rake
    return Vector((math.copysign(nx, p.x), math.copysign(ny, p.y), nz)).normalized()


def d_nose_normal(p, normal):
    # The quarter-light cutters crossed the underside too. Use the original
    # streamlined loft's normal field instead of averaging sliver triangles.
    t = min(1.0, max(0.0, (10.05 - abs(p.x)) / 4.6))
    w = math.sqrt(t * (2 - t))
    n = Vector(
        (math.copysign((1 - t) / 4.6, p.x), p.y / 1.65**2, (p.z - 0.78 - 1.07 * w) / 1.4**2)
    ).normalized()
    u = min(1.0, max(0.0, (t - 0.36) / 0.49))
    return n.lerp(normal, u * u * (3 - 2 * u)).normalized()


def bridge_bottom(bm, first, second):
    # Rows run from -Y to +Y, stations increase in world X.
    for a, b, c, d in zip(first, first[1:], second[1:], second):
        bm.faces.new((a, b, c, d))


def restore_d_bottom(bm):
    """Remove the projection of the quarter-light cutters on the belly.
    Retain the original 64-station loft vertices, including the tip taper."""
    stations = [10.05 - 4.6 * i / 64 for i in range(26, 43)]
    patch = [
        f
        for f in bm.faces
        if all(stations[-1] - 0.00001 < abs(v.co.x) < stations[0] + 0.00001 and v.co.z < 1 for v in f.verts)
    ]
    verts = {v for f in patch for v in f.verts}
    rows = []
    for x in stations:
        row = sorted((v for v in verts if abs(abs(v.co.x) - x) < 0.00001), key=lambda v: v.co.y)

        # Only the inserted intersections are collinear on each side arc.
        def error(i):
            a, b, c = (v.co for v in row[i - 1 : i + 2])
            return (b - a).cross(c - a).length / (c - a).length

        while len(row) > 51:
            # Do not simplify the flat 32-segment centre of the section.
            candidates = (i for i in range(1, len(row) - 1) if abs(row[i].co.y) > 0.85)
            row.pop(min(candidates, key=error))
        if len(row) != 51 or abs(row[25].co.y) > 0.00001:
            raise ValueError("Unexpected D underbody section")
        rows.append(row)
    bmesh.ops.delete(bm, geom=patch, context="FACES_ONLY")
    rows.sort(key=lambda row: row[0].co.x)
    for a, b in zip(rows, rows[1:]):
        bridge_bottom(bm, a, b)


def restore_cab_bottom(bm, stock):
    """Re-loft the skirt between the passenger body and bumper. Independent
    cab cuts left T-junctions that split apart when the base was widened."""
    nose = STOCK_SPECS[stock]["length"] / 2 + 1.8
    front = nose - 0.42
    patch = [f for f in bm.faces if all(abs(v.co.x) < front + 0.00001 and v.co.z < 0.75403 for v in f.verts)]
    verts = {v for f in patch for v in f.verts}
    bmesh.ops.delete(bm, geom=patch, context="FACES_ONLY")
    # Sample the actual body, including its clipped course at the door sill.
    section = set()
    for obj in bpy.context.scene.objects:
        if obj.name.startswith("car-side-skin") and obj.active_material.name == "trainBody":
            for v in obj.data.vertices:
                p = obj.matrix_world @ v.co
                if p.z < 0.75403:
                    section.add((round(p.z, 5), round(abs(p.y), 5)))
    rear = sorted(section)
    sides = []
    for side in (-1, 1):
        tip = sorted(
            (round(v.co.z, 5), abs(v.co.y))
            for v in verts
            if abs(abs(v.co.x) - front) < 0.00001 and v.co.y * side > 0
        )
        tip = [max(p for p in tip if p[0] == z) for z in sorted(set(p[0] for p in tip))]
        top = sorted(
            (v for v in verts if abs(v.co.z - 0.75402) < 0.00001 and v.co.y * side > 0), key=lambda v: v.co.x
        )
        levels = sorted({z for z, _ in rear + tip})
        rows = []
        for upper in top:
            t = (abs(upper.co.y) - rear[-1][1]) / (tip[-1][1] - rear[-1][1])
            row = []
            for z in levels:
                y = (1 - t) * profile_width(rear, z) + t * profile_width(tip, z)
                row.append(bm.verts.new((upper.co.x, side * y, z)))
            rows.append(row if side > 0 else row[::-1])
        for a, b in zip(rows, rows[1:]):
            bridge_bottom(bm, a, b)
        sides.append(rows)
    # The flat centre meets the underframe, leaving the coupler pocket ahead.
    for a, b in zip(*sides, strict=True):
        if abs(a[-1].co.x - b[0].co.x) > 0.00001:
            raise ValueError("Asymmetric cab skirt stations")
    floor = [[a[-1], b[0]] for a, b in zip(*sides)]
    for a, b in zip(floor, floor[1:]):
        bridge_bottom(bm, a, b)


def clean_skin(obj, stock, name):
    mesh = obj.data
    if mesh.users > 1:
        mesh = obj.data = mesh.copy()
    bm = bmesh.new()
    bm.from_mesh(mesh)
    wm = obj.matrix_world
    bm.transform(wm)
    bm.normal_update()
    if name in ("a-cab-apron-paint", "c-cab-skirt-paint"):
        # The previous widening skipped these two pieces of the shell.
        from upgrade_train_models import imported_bodyside_profile, base_extension

        profile = imported_bodyside_profile(stock)
        for v in bm.verts:
            p = v.co
            t = min(1, max(0, (abs(p.x) - STOCK_SPECS[stock]["length"] / 2 - 0.95) / 0.82))
            reach = base_extension(stock, profile, p.z) * (1 - t * t * (3 - 2 * t))
            p.y += math.copysign(reach * min(1, abs(p.y) / 0.85), p.y)
    lining = name == "cabin-wall-lining"
    if lining and next(iter(bm.faces)).normal.y * next(iter(bm.verts)).co.y > 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))

    if name in ("d-car-sill", "d-car-lower-skin"):
        # widen_base used to skip the bottom course. Match the cab loft below
        # the door cut, then the clipped lower side panel at the cut itself.
        # z=.57 falls between two original loft rows, not on an arc sample.
        joint = profile_width([(0.55657, 1.47955), (0.61531, 1.52828)], 0.57)
        for v in bm.verts:
            p = v.co
            if p.z < 0.57001:
                p.y = math.copysign(joint if p.z > 0.569 else abs(p.y) + 0.16992, p.y)
    if name in ("d-car-window-pillar", "d-car-window-surround"):
        # These panels ARE the skin. The 8 mm paint lift exposed daylight at
        # the shoulder, glazing, lower bodyside and cab joint.
        for v in bm.verts:
            v.co.y -= math.copysign(0.008, v.co.y)

    # Imported aperture cuts have split corners and zero-area slivers. Weld
    # only within a panel, never across a glass / gasket or door boundary.
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.00001)
    if name == "d-cab-shell":
        restore_d_bottom(bm)
    if name == "cab-shell":
        restore_cab_bottom(bm, stock)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.00008)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-12], context="FACES")
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.normal_update()
    for f in bm.faces:
        if name in CAB_PANELS and f.normal.dot(cab_normal(stock, f.calc_center_median())) < 0:
            f.normal_flip()
        f.smooth = True
    for e in bm.edges:
        e.smooth = e.calc_face_angle(0.0) < math.radians(35)

    # Discard stale imported loop normals after welding or reversing faces.
    # The roof well returns and recess walls keep their own hard normals.
    bm.transform(wm.inverted())
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    if "custom_normal" in mesh.attributes:
        mesh.attributes.remove(mesh.attributes["custom_normal"])
    mesh.update()
    section = name in (
        "car-roof",
        "car-side-skin",
        "d-car-sill",
        "d-car-lower-skin",
        "d-car-window-pillar",
        "d-car-window-surround",
        "d-car-shoulder",
    )
    if section or name in CAB_PANELS or name == "d-cab-shell":
        normals = []
        local = wm.to_3x3().transposed()
        for loop in mesh.loops:
            p = wm @ mesh.vertices[loop.vertex_index].co
            n = mesh.corner_normals[loop.index].vector.copy()
            if name in CAB_PANELS:
                n = (local @ cab_normal(stock, p)).normalized()
            elif name == "d-cab-shell" and abs(p.x) > 5.4501:
                n = (local @ d_nose_normal(p, wm.to_3x3() @ n)).normalized()
            else:
                target = (local @ section_normal(stock, p)).normalized()
                if n.dot(target) > 0.85:
                    n = target
            normals.append(n)
        mesh.normals_split_custom_set(normals)


def fit_d_inserts():
    """Seat the generated panels on the actual chords of the imported drum."""

    def edge(names):
        points = set()
        for name in names:
            obj = bpy.data.objects[name]
            for v in obj.data.vertices:
                p = obj.matrix_world @ v.co
                points.add((round(p.z, 5), round(abs(p.y), 5)))
        return sorted(points)

    # Align the skirt below each door with the sill and adjoining wall.
    lower = edge(["d-car-lower-skin"])
    pocket = bpy.data.objects["metro-doorway-pockets-grooved"]
    for v in pocket.data.vertices:
        if v.co.z <= 0.62001:
            y = profile_width(lower, v.co.z)
            if abs(v.co.y) < y - 0.025:
                y -= 0.055
            v.co.y = math.copysign(y, v.co.y)
    pocket.data.update()

    flank = bpy.data.objects.get("metro-d-flank")
    if flank:
        upper = edge(["d-car-window-surround", "d-car-window-pillar", "d-car-window-surround.001"])
        for v in flank.data.vertices:
            if v.co.z >= 1.52 - 1e-5:
                v.co.y = math.copysign(profile_width(upper, v.co.z), v.co.y)
        flank.data.update()


def polish():
    scene = bpy.context.scene
    stock, kind = scene["metro_train_stock"], scene["metro_train_kind"]
    if kind not in ("cab", "mid", "roof-well", "roof-plain") or scene.get("metro_surfaces_v1"):
        return False
    if kind.startswith("roof") and stock == "D":
        return False
    if kind in ("cab", "mid") and not scene.get("metro_wide_sill_v1"):
        raise ValueError("Run upgrade_train_models.py before polishing the shell")
    targets = CAB_PANELS | {
        "driver-cab-lining",
        "car-roof",
        "car-side-skin",
        "cabin-wall-lining",
        "cabin-roof-lining",
        "d-cab-shell",
        "d-cab-mask",
        "d-car-lower-skin",
        "d-car-sill",
        "d-car-shoulder",
        "d-car-window-surround",
        "d-car-window-pillar",
    }
    for obj in list(scene.objects):
        name = obj.name.split(".")[0]
        if obj.type == "MESH" and name in targets:
            clean_skin(obj, stock, name)
    if kind in ("cab", "mid"):
        underfloor(stock)
        if stock == "D":
            fit_d_inserts()
    if kind == "cab" and stock == "D":
        d_paint()
    scene["metro_surfaces_v1"] = True
    return True


if __name__ == "__main__":
    changed = polish()
    if changed and "--save" in parse_script_args():
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_mainfile(compress=True)
    emit_json({"slug": bpy.context.scene["metro_train_slug"], "changed": changed})
