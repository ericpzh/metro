"""Larger, longer twin streamlined roof HVAC units for Types A, B, C, and D cars.

Matches Guangzhou / Chinese metro Type A (5-door, 22.0 m x 3.0 m), Type B
(4-door, 19.5 m x 2.8 m), Type C (4-door, 19.0 m x 2.6 m), and Type D
(CRRC Line 18/22, 20.1 m x 3.3 m curved drum roof) reference photos:
  - Type A: two symmetric 4.10 m units at [-7.05, -2.95] and [+2.95, +7.05]
    (spanning W12+Door 2 and Door 4+W45, 0.705 m clear of the [-9.995, -7.755] roof well),
    1.96 m wide (|y| <= 0.98 on the flat 3.15 m roof deck), 0.26 m above roof crown (z=3.41).
  - Type B: two symmetric 4.25 m units at [-6.20, -1.95] and [+1.95, +6.20]
    (spanning D1-edge..W12..D2 and D3..W34..D4-edge, 0.305 m clear of the [-8.745, -6.505] roof well),
    1.84 m wide (|y| <= 0.92 on the flat 3.15 m roof deck), 0.26 m above roof crown (z=3.41).
  - Type C: two symmetric 4.10 m units at [-5.95, -1.85] and [+1.85, +5.95]
    (spanning D1-edge..W12..D2 and D3..W34..D4-edge, 0.305 m clear of the [-8.495, -6.255] roof well),
    1.72 m wide (|y| <= 0.86 on the flat 3.15 m roof deck), 0.26 m above roof crown (z=3.41).
  - Type D: two 4.10 m units, 2.00 m wide (|y| <= 1.00, skirt buried to z=3.12 into the curved
    drum roof shoulder z=3.154 at |y|=1.00, 0.26 m above the 3.25 m roof crown -> z=3.51):
      - cab-lead: [-6.50, -2.40] (0.305 m clear of roof well, over rear twin windows + D1)
        and [+0.05, +4.15] (over D2 + front twin windows, before crew door and nose taper).
      - cab-trail: exact X-mirror [-4.15, -0.05] and [+2.40, +6.50].
      - mid: symmetric [-6.35, -2.25] and [+2.25, +6.35] (0.455 m clear of roof well).
"""

import math
import bpy
import bmesh
from mathutils import Vector

from common import ensure_collection


def _make_mesh(name, bm, materials, collection, lod_min=None, smooth_angle=32.0, recalc_normals=True):
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in materials:
        mesh.materials.append(m)
    if smooth_angle is not None:
        rad = math.radians(smooth_angle)
        for p in mesh.polygons:
            p.use_smooth = True
        bm_e = bmesh.new()
        bm_e.from_mesh(mesh)
        bm_e.edges.ensure_lookup_table()
        for e in bm_e.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > rad:
                e.smooth = False
        bm_e.to_mesh(mesh)
        bm_e.free()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj["metro_upgrade_v1"] = True
    if lod_min:
        obj["metro_lod_min"] = lod_min
    collection.objects.link(obj)
    return obj


def _box(bm, xc, yc, zc, dx, dy, dz, mat_idx, rot_x=0.0, skip=()):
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
        lx = v.co.x * dx
        ly = v.co.y * dy
        lz = v.co.z * dz
        ry = ly * ca - lz * sa
        rz = ly * sa + lz * ca
        v.co = Vector((xc + lx, yc + ry, zc + rz))
    for f in faces:
        f.material_index = mat_idx


# Stock-specific twin roof HVAC layout specs (A/B/C symmetric around x = 0; D handles cab nose)
AB_HVAC_SPECS = {
    "A": {
        "units": ((-7.05, -2.95), (2.95, 7.05)),
        "hw_base": 0.98,
        "hw_top": 0.76,
        "z_crown": 3.15,
        "z_base": 3.13,
        "z_knee": 3.29,
        "z_top": 3.41,
        "top_fan_y": 0.96,
        "top_fan_x": 1.12,
    },
    "B": {
        "units": ((-6.20, -1.95), (1.95, 6.20)),
        "hw_base": 0.92,
        "hw_top": 0.70,
        "z_crown": 3.15,
        "z_base": 3.13,
        "z_knee": 3.29,
        "z_top": 3.41,
        "top_fan_y": 0.88,
        "top_fan_x": 1.18,
    },
    "C": {
        "units": ((-5.95, -1.85), (1.85, 5.95)),
        "hw_base": 0.86,
        "hw_top": 0.64,
        "z_crown": 3.15,
        "z_base": 3.13,
        "z_knee": 3.29,
        "z_top": 3.41,
        "top_fan_y": 0.80,
        "top_fan_x": 1.12,
    },
    "D": {
        "units_cab_lead": ((-6.50, -2.40), (0.05, 4.15)),
        "units_cab_trail": ((-4.15, -0.05), (2.40, 6.50)),
        "units_mid": ((-6.35, -2.25), (2.25, 6.35)),
        "hw_base": 1.00,
        "hw_top": 0.78,
        "z_crown": 3.25,
        "z_base": 3.12,
        "z_knee": 3.39,
        "z_top": 3.51,
        "top_fan_y": 0.98,
        "top_fan_x": 1.12,
    },
}


def build_ab_hvac(stock, lamp, mats, kind=None):
    """Replace legacy small twin roof AC pods on Type A/B/C/D cars with larger, longer streamlined HVAC units."""
    spec = AB_HVAC_SPECS.get(stock)
    if spec is None:
        return

    if kind is None:
        kind = str(bpy.context.scene.get("metro_train_kind", "mid"))

    if "units" in spec:
        units = spec["units"]
    elif kind == "mid":
        units = spec["units_mid"]
    elif lamp == "tail":
        units = spec["units_cab_trail"]
    else:
        units = spec["units_cab_lead"]

    roof_col = ensure_collection("RoofEquipment")

    # Remove all legacy small roof AC parts and previous metro-hvac-screens
    for o in list(bpy.data.objects):
        if o.type == "MESH" and (o.name.startswith("train-roof-ac-") or o.name == "metro-hvac-screens"):
            bpy.data.objects.remove(o, do_unlink=True)

    hw_base = spec["hw_base"]
    hw_top = spec["hw_top"]
    z_crown = spec["z_crown"]
    z_base = spec["z_base"]
    z_knee = spec["z_knee"]
    z_top = spec["z_top"]
    top_fan_y = spec["top_fan_y"]
    top_fan_x = spec["top_fan_x"]

    z_side = z_crown + 0.072
    z_grille = z_crown + 0.074
    z_bevel_k0 = z_crown + 0.04
    z_bevel_t0 = z_crown + 0.08

    # Upper chamfer slope geometry: (hw_base, z_knee) -> (hw_top, z_top)
    dy_s = hw_base - hw_top          # 0.22 m
    dz_s = z_top - z_knee            # 0.12 m
    slope_len = math.hypot(dy_s, dz_s)  # ~0.2506 m
    slope_angle = math.atan2(dz_s, dy_s)  # ~28.6 deg from horizontal
    ny_s, nz_s = dz_s / slope_len, dy_s / slope_len
    yc_s_abs = 0.5 * (hw_base + hw_top)
    zc_s = 0.5 * (z_knee + z_top)

    def section_pts(hwb, hwt, zb, zk, zt):
        return [
            (-hwb, zb),
            (-hwb, zk),
            (-hwt, zt),
            ( hwt, zt),
            ( hwb, zk),
            ( hwb, zb),
        ]

    # Materials for main fairing (`train-roof-ac-housing`, preserved on High/Balanced/Low):
    # 0 & 1: darkSteel (#3c434c deep charcoal gray) on Type D, trainBody / doorSatin on A/B/C
    # 2: trainDark, 3: darkSteel, 4: steel
    if stock == "D":
        main_mats = [mats["darkSteel"], mats["darkSteel"], mats["trainDark"], mats["darkSteel"], mats["steel"]]
    else:
        main_mats = [mats["trainBody"], mats["doorSatin"], mats["trainDark"], mats["darkSteel"], mats["steel"]]
    bm_main = bmesh.new()

    # Materials for High-tier slatted grilles/louvers (`metro-hvac-screens`, lod_min="high"):
    metals = [mats[k] for k in ("steel", "darkSteel", "trainDark", "doorSatin")]
    bm_hi = bmesh.new()

    for u0, u1 in units:
        uc = 0.5 * (u0 + u1)
        length = u1 - u0

        # Abrupt ~45 deg beveled end cowls + smooth-normal bevel stop rings; buried bottom omitted.
        stations = [
            (u0,        hw_base - 0.10, hw_top - 0.08, z_base, z_bevel_k0,    z_bevel_t0),
            (u0 + 0.10, hw_base - 0.03, hw_top - 0.02, z_base, z_knee - 0.04, z_top - 0.07),
            (u0 + 0.22, hw_base,        hw_top,        z_base, z_knee,        z_top),
            (u0 + 0.34, hw_base,        hw_top,        z_base, z_knee,        z_top),
            (u1 - 0.34, hw_base,        hw_top,        z_base, z_knee,        z_top),
            (u1 - 0.22, hw_base,        hw_top,        z_base, z_knee,        z_top),
            (u1 - 0.10, hw_base - 0.03, hw_top - 0.02, z_base, z_knee - 0.04, z_top - 0.07),
            (u1,        hw_base - 0.10, hw_top - 0.08, z_base, z_bevel_k0,    z_bevel_t0),
        ]

        rings = []
        for u, hwb, hwt, zb, zk, zt in stations:
            rings.append([bm_main.verts.new((u, y, z)) for y, z in section_pts(hwb, hwt, zb, zk, zt)])

        bm_main.faces.new(rings[0]).material_index = 0
        bm_main.faces.new(rings[-1][::-1]).material_index = 0
        for i in range(len(stations) - 1):
            ra, rb = rings[i], rings[i + 1]
            for seg in range(5):
                bm_main.faces.new((ra[seg], rb[seg], rb[seg + 1], ra[seg + 1])).material_index = 0

        # Active equipment bay inside the flat main shroud [u0 + 0.28, u1 - 0.28]
        bay0, bay1 = u0 + 0.28, u1 - 0.28
        bay_w = bay1 - bay0
        bay_c = 0.5 * (bay0 + bay1)

        # 4 side intake grille bays along the vertical wall
        n_side = 4
        side_slot = bay_w / n_side
        side_grilles = [(bay0 + (k + 0.5) * side_slot, side_slot - 0.14) for k in range(n_side)]

        # 2 wide angled upper shoulder louver banks per side
        slope_off = bay_w * 0.24
        slope_w = bay_w * 0.41
        slope_banks = [(bay_c - slope_off, slope_w), (bay_c + slope_off, slope_w)]

        # 2 wide flat top deck condenser exhaust ports
        top_off = bay_w * 0.245
        top_fans = (bay_c - top_off, bay_c + top_off)

        for side in (-1, 1):
            inward_y = ("-y",) if side > 0 else ("+y",)
            # Subtle satin equipment skirt fascia embedded 2 mm into hw_base, proud 4 mm
            _box(bm_main, bay_c, side * (hw_base + 0.001), z_side, bay_w, 0.006, 0.124, 1, skip=inward_y)
            # Dark recessed vertical side intake grille cavities (proud 8 mm off hw_base)
            for gu, gw in side_grilles:
                _box(bm_main, gu, side * (hw_base + 0.004), z_grille, gw, 0.010, 0.088, 2, skip=inward_y)
            # Angled upper shoulder dark recessed exhaust banks
            rot_x = -side * slope_angle
            for bu, bw in slope_banks:
                _box(bm_main, bu, side * (yc_s_abs + ny_s * 0.004), zc_s + nz_s * 0.004,
                     bw, slope_len * 0.72, 0.010, 2, rot_x=rot_x, skip=("-z",))

            # --- High-tier crisp louver slats, shoulder drip rail & cleats ---
            # Longitudinal shoulder drip/hinge rail along the knee crease
            _box(bm_hi, bay_c, side * (hw_base + 0.010), z_knee - 0.002, bay_w + 0.04, 0.020, 0.014, 3, skip=inward_y)
            _box(bm_hi, bay_c, side * (hw_base + 0.006), z_knee - 0.013, bay_w + 0.02, 0.012, 0.007, 1, skip=inward_y)
            # Panel seam joints & access latch cleats between side grille bays
            for k in range(n_side + 1):
                su = bay0 + k * side_slot
                _box(bm_hi, su, side * (hw_base + 0.006), z_side, 0.011, 0.010, 0.124, 1, skip=inward_y)
                _box(bm_hi, su, side * (hw_base + 0.012), z_knee - 0.002, 0.022, 0.024, 0.020, 0, skip=inward_y)
            # Horizontal steel louver slats inside each vertical side intake grille
            for gu, gw in side_grilles:
                for dz_f in (-0.045, 0.045):
                    _box(bm_hi, gu, side * (hw_base + 0.011), z_grille + dz_f, gw + 0.014, 0.010, 0.008, 3, skip=inward_y)
                for row in (-1, 0, 1):
                    _box(bm_hi, gu, side * (hw_base + 0.014), z_grille + row * 0.023, gw - 0.020, 0.014, 0.007,
                         0, rot_x=side * 0.36, skip=inward_y)
            # Crisscrossed metallic exhaust grille bars on the sloped upper shoulder banks
            for bu, bw in slope_banks:
                n_ribs = max(6, int(round(bw / 0.12)))
                for ir in range(n_ribs + 1):
                    ru = bu - bw * 0.5 + bw * (ir / n_ribs)
                    _box(bm_hi, ru, side * (yc_s_abs + ny_s * 0.010), zc_s + nz_s * 0.010,
                         0.020, slope_len * 0.72, 0.010, 0, rot_x=rot_x, skip=("-z",))
                for off_s in (-0.082, 0.0, 0.082):
                    ty = -side * math.cos(slope_angle) * off_s
                    tz = math.sin(slope_angle) * off_s
                    _box(bm_hi, bu, side * yc_s_abs + ty + side * ny_s * 0.013, zc_s + tz + nz_s * 0.013,
                         bw + 0.016, 0.015, 0.010, 3, rot_x=rot_x, skip=("-z",))

        # Top deck recessed condenser exhaust ports + slatted screen bars
        for fu in top_fans:
            _box(bm_main, fu, 0.0, z_top + 0.003, top_fan_x, top_fan_y, 0.008, 2, skip=("-z",))
            n_top = 9
            for ir in range(n_top):
                ru = fu + (ir - (n_top - 1) * 0.5) * (top_fan_x / (n_top - 0.4))
                _box(bm_hi, ru, 0.0, z_top + 0.009, 0.020, top_fan_y, 0.009, 0, skip=("-z",))
            for frac in (-0.48, -0.16, 0.16, 0.48):
                _box(bm_hi, fu, frac * top_fan_y, z_top + 0.011, top_fan_x + 0.016, 0.020, 0.010, 3, skip=("-z",))

    _make_mesh("train-roof-ac-housing", bm_main, main_mats, roof_col, smooth_angle=32.0, recalc_normals=False)
    _make_mesh("metro-hvac-screens", bm_hi, metals, roof_col, lod_min="high", smooth_angle=35.0, recalc_normals=False)
