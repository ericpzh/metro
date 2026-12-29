"""Paint Type D roofs behind the front HVAC diagonal transition with metallic gray (doorSatin).

Matches the Guangzhou Metro Line 18/22 Type D reference livery:
  - Lead/trail cabs keep dynamic lineLivery on the cab nose and forward roof ahead of the
    diagonal sweep from (u = 3.90, |y| = 1.422, z = 2.865) to the rear corner of the front
    HVAC unit (u = 0.05, |y| = 1.029, z = 3.143) and across u = 0.05 under the HVAC unit.
  - Everything aft of that boundary on cab-lead/cab-trail, the entire roof crown & upper
    shoulders (z >= 2.69) on train-d-mid, and train-d-roof-plain use doorSatin (metallic gray).
  - Re-applies analytic polish_surfaces.clean_skin normals on d-car-shoulder so the diagonal
    material seam has zero shading crease.
"""

import os
import sys
import bpy
import bmesh
from mathutils import Vector

PY_DIR = os.path.dirname(os.path.abspath(__file__))
if PY_DIR not in sys.path:
    sys.path.insert(0, PY_DIR)
import polish_surfaces

U_DIAG_BOT = 5.45
Z_DIAG_BOT = 2.865
U_DIAG_TOP = 0.05
Z_DIAG_TOP = 3.143
Y_DIAG_TOP = 1.029
Z_SHOULDER_BAND = 2.865


def shoulder_blue_gray_z(u):
    """Laser-straight side-profile line from (U_DIAG_TOP, Z_DIAG_TOP) to (U_DIAG_BOT, Z_DIAG_BOT)."""
    frac = (u - U_DIAG_TOP) / (U_DIAG_BOT - U_DIAG_TOP)
    return Z_DIAG_TOP + (Z_DIAG_BOT - Z_DIAG_TOP) * frac


def ensure_mat_slot(obj, mat):
    for idx, m in enumerate(obj.data.materials):
        if m == mat:
            return idx
    obj.data.materials.append(mat)
    return len(obj.data.materials) - 1


def bisect_roof_crown(obj, end, mat_gray, mat_blue):
    """Split d-car-roof.001 at x = end * U_DIAG_TOP: forward = lineLivery, aft = doorSatin."""
    me = obj.data
    wm = obj.matrix_world
    wm_inv = wm.inverted()
    idx_gray = ensure_mat_slot(obj, mat_gray)
    idx_blue = ensure_mat_slot(obj, mat_blue)

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=Vector((end * U_DIAG_TOP, 0.0, 3.25)),
        plane_no=Vector((end, 0.0, 0.0)),
    )
    for f in bm.faces:
        u = end * f.calc_center_median().x
        f.material_index = idx_blue if u > U_DIAG_TOP else idx_gray

    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()
    # Flat horizontal roof crown: clean +Z normals
    if "custom_normal" in me.attributes:
        me.attributes.remove(me.attributes["custom_normal"])
    me.update()


def bisect_cab_shoulder(obj, end, mat_gray, mat_blue):
    """Split d-car-shoulder along a single laser-straight (u, z) plane from (5.45, 2.865) to
    (0.05, 3.143) on rows z >= 2.865, |y| >= Y_DIAG_TOP, and along u = 0.05 for |y| <= Y_DIAG_TOP."""
    me = obj.data
    wm = obj.matrix_world
    wm_inv = wm.inverted()
    idx_gray = ensure_mat_slot(obj, mat_gray)
    idx_blue = ensure_mat_slot(obj, mat_blue)

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.transform(wm)

    ys = [v.co.y for v in bm.verts]
    side = 1.0 if sum(ys) >= 0.0 else -1.0

    # 1. Single clean (u, z) plane parallel to Y axis on outer curved shoulder (z >= 2.864, |y| >= Y_DIAG_TOP)
    outer_faces = [
        f for f in bm.faces
        if f.calc_center_median().z >= Z_SHOULDER_BAND - 0.001
        and abs(f.calc_center_median().y) >= Y_DIAG_TOP - 0.001
    ]
    outer_edges = {e for f in outer_faces for e in f.edges}
    outer_verts = {v for f in outer_faces for v in f.verts}

    # Segment from (U_DIAG_TOP, Z_DIAG_TOP) to (U_DIAG_BOT, Z_DIAG_BOT) in (u, z):
    du = U_DIAG_BOT - U_DIAG_TOP   # +5.40
    dz = Z_DIAG_BOT - Z_DIAG_TOP   # -0.278
    # Plane normal in world (x, y, z) pointing up/forward (+z, +end*x): (-end*dz, 0, du)
    plane_co_diag = Vector((end * U_DIAG_TOP, side * Y_DIAG_TOP, Z_DIAG_TOP))
    plane_no_diag = Vector((-end * dz, 0.0, du)).normalized()

    bmesh.ops.bisect_plane(
        bm,
        geom=list(outer_verts) + list(outer_edges) + outer_faces,
        plane_co=plane_co_diag,
        plane_no=plane_no_diag,
    )

    # 2. Transverse cut at u = U_DIAG_TOP on inner crown shoulder band (|y| <= Y_DIAG_TOP + 0.001)
    inner_faces = [
        f for f in bm.faces
        if abs(f.calc_center_median().y) <= Y_DIAG_TOP + 0.001
    ]
    inner_edges = {e for f in inner_faces for e in f.edges}
    inner_verts = {v for f in inner_faces for v in f.verts}

    bmesh.ops.bisect_plane(
        bm,
        geom=list(inner_verts) + list(inner_edges) + inner_faces,
        plane_co=Vector((end * U_DIAG_TOP, side * Y_DIAG_TOP, 3.20)),
        plane_no=Vector((end, 0.0, 0.0)),
    )

    # 3. Assign materials cleanly across all faces
    for f in bm.faces:
        c = f.calc_center_median()
        if c.z < 2.689:
            # Keep crisp white trainBody strip directly above black window surround
            continue
        if c.z < Z_SHOULDER_BAND - 0.001:
            f.material_index = idx_gray
            continue
        ay = abs(c.y)
        u = end * c.x
        if ay <= Y_DIAG_TOP:
            f.material_index = idx_blue if u > U_DIAG_TOP else idx_gray
        else:
            z_cut = shoulder_blue_gray_z(u)
            f.material_index = idx_blue if (u > U_DIAG_TOP and c.z > z_cut) else idx_gray

    # Weld exact boundary vertices shared at (end*U_DIAG_TOP, side*Y_DIAG_TOP)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-4)

    bm.transform(wm_inv)
    bm.to_mesh(me)
    bm.free()
    me.update()

    # Re-apply analytic smooth section normals matching the rest of Type D drum shell
    polish_surfaces.clean_skin(obj, "D", "d-car-shoulder")


def paint_cab(blend_path, end):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    mat_gray = bpy.data.materials["doorSatin"]
    mat_blue = bpy.data.materials["lineLivery"]

    # Process every d-car-roof* piece by world-space u = end * x (short aft piece behind roof well
    # becomes 100% doorSatin; long piece spanning across u = U_DIAG_TOP splits cleanly into blue/gray).
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name.split(".")[0] == "d-car-roof":
            bisect_roof_crown(o, end, mat_gray, mat_blue)

    # Both left and right shoulders
    for name in ("d-car-shoulder", "d-car-shoulder.001"):
        sh = bpy.data.objects.get(name)
        if sh:
            bisect_cab_shoulder(sh, end, mat_gray, mat_blue)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    print(f"Updated {os.path.basename(blend_path)} (end={end:+.0f})")


def paint_mid(blend_path):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    mat_gray = bpy.data.materials["doorSatin"]
    for name in ("d-car-roof", "d-car-roof.001"):
        o = bpy.data.objects.get(name)
        if not o:
            continue
        idx_gray = ensure_mat_slot(o, mat_gray)
        for p in o.data.polygons:
            p.material_index = idx_gray
        o.data.update()
    for name in ("d-car-shoulder", "d-car-shoulder.001"):
        o = bpy.data.objects.get(name)
        if not o:
            continue
        idx_gray = ensure_mat_slot(o, mat_gray)
        wm = o.matrix_world
        for p in o.data.polygons:
            cz = (wm @ p.center).z
            if cz >= 2.689:
                p.material_index = idx_gray
        o.data.update()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    print(f"Updated {os.path.basename(blend_path)}")


def paint_plain_roof(blend_path, donor_blend):
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(blend_path))
    with bpy.data.libraries.load(os.path.abspath(donor_blend), link=False) as (data_from, data_to):
        data_to.materials = ["doorSatin"]
    mat_gray = bpy.data.materials["doorSatin"]
    o = bpy.data.objects["d-car-roof"]
    o.data.materials.clear()
    o.data.materials.append(mat_gray)
    for p in o.data.polygons:
        p.material_index = 0
    for m in list(bpy.data.materials):
        if m != mat_gray and m.users == 0:
            bpy.data.materials.remove(m)
    o.data.update()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(blend_path), compress=True)
    print(f"Updated {os.path.basename(blend_path)} -> doorSatin")


def main():
    paint_cab("blender/trains/type-d/train-d-cab-lead.blend", +1.0)
    paint_cab("blender/trains/type-d/train-d-cab-trail.blend", -1.0)
    paint_mid("blender/trains/type-d/train-d-mid.blend")
    paint_plain_roof("blender/trains/type-d/train-d-roof-plain.blend", "blender/trains/type-d/train-d-mid.blend")


if __name__ == "__main__":
    main()
