"""Realistic 1,435 mm standard-gauge bolsterless metro bogie & inward-shifted underframe builder.

Canonical engineering dimensions (upright Z-up metres, rail crown Z = -0.670 m):
  - Standard track gauge:        1,435.0 mm (inner rail faces at |Y| = 0.7175 m)
  - UIC60/CHN60 rail head width:    72.0 mm (rail centrelines at |Y| = 0.7535 m)
  - Wheel back-to-back distance: 1,353.0 mm (|Y| = 0.6765 m)
  - Wheel width & flange:          135.0 mm (|Y| = 0.6765 .. 0.8115 m), 32 mm flange
                                   (|Y| = 0.6765 .. 0.7085 m -> 9.0 mm flangeway)
  - Wheel diameter & radius:       840.0 mm (R = 0.420 m, axle Z = -0.250 m, flange R = 0.448 m)
  - Forged steel axle diameter:    156.0 mm (R = 0.078 m)
  - Bogie wheelbase:             2,200.0 mm (axle half-span = 1.100 m)
  - Outboard journal centres:    1,960.0 mm (|Y| = 0.980 m, side-frame outer face |Y| = 1.030 m,
                                   matching shared collector-shoe.blend mounting plane)
  - Underframe electric boxes:   centred at |Y| = width / 2 - 0.66 m (370 mm setback from
                                   car bodyside, strictly inside the flat metro-underfloor)
"""

import math
import bmesh
import bpy
from mathutils import Vector

from common import STOCK_SPECS, ensure_collection, world_bounds

RAIL_TOP_Z = -0.670
WHEEL_RADIUS = 0.420
FLANGE_RADIUS = 0.448
AXLE_Z = RAIL_TOP_Z + WHEEL_RADIUS        # -0.250 m
RAIL_CENTER_Y = 0.7535                    # 1.435 / 2 + 0.072 / 2
WHEEL_BACK_Y = 0.6765                     # 1.353 / 2
WHEEL_OUTER_Y = 0.8115                    # 0.6765 + 0.135
AXLE_HALF_SPAN = 1.100                    # 2.200 m wheelbase
FRAME_Y = 0.980                           # 1.960 m journal centreline
FRAME_HALF_W = 0.050                      # side-frame web |Y| = [0.930, 1.030]
FRAME_HALF_LEN = AXLE_HALF_SPAN + 0.230   # 1.330 m (2.660 m overall frame length)
AIR_SPRING_Y = 0.800                      # load pad <= 0.945 m (< Type C 0.9605 m underfloor)
UNDERFRAME_BOX_SETBACK = 0.660            # 240 mm further inboard than legacy 0.420 m
UNDERFRAME_CONDUIT_Y = 0.200
D_BOGIE_OPENING_HALF = 1.680              # clears 2.20 m wheelbase + 840 mm wheels cleanly


def canonical_bogie_centres(stock_cls, kind, lamp):
    """Return canonical bogie X centres in car-local metres."""
    if stock_cls == "A":
        return (-7.95, 7.95)
    if stock_cls == "B":
        return (-6.70, 6.70)
    if stock_cls == "C":
        return (-6.45, 6.45)
    if stock_cls == "L":
        return (-5.35, 5.35)
    if stock_cls == "D":
        if kind == "mid":
            return (-7.00, 7.00)
        return (-4.50, 7.00) if lamp == "tail" else (-7.00, 4.50)
    return (-6.70, 6.70)


def _add_revolved_y(bm, cx, y_origin, cz, side, profile_yr, mat_idx, segs=48):
    """Revolve a closed/open 2D (local_y, radius) profile around the Y-axis through (cx, y_origin, cz).
    `local_y` increases outward in the `side` (+1 or -1) direction."""
    rings = []
    for ly, r in profile_yr:
        y = y_origin + side * ly
        if r <= 1e-5:
            rings.append([bm.verts.new((cx, y, cz))])
        else:
            ring = []
            for i in range(segs):
                a = math.tau * i / segs
                ring.append(bm.verts.new((cx + r * math.cos(a), y, cz + r * math.sin(a))))
            rings.append(ring)

    for r0, r1 in zip(rings, rings[1:]):
        if len(r0) == 1 and len(r1) == 1:
            continue
        if len(r0) == 1:
            v0 = r0[0]
            for i in range(segs):
                j = (i + 1) % segs
                verts = [v0, r1[j], r1[i]] if side > 0 else [v0, r1[i], r1[j]]
                bm.faces.new(verts).material_index = mat_idx
        elif len(r1) == 1:
            v1 = r1[0]
            for i in range(segs):
                j = (i + 1) % segs
                verts = [r0[i], r0[j], v1] if side > 0 else [r0[j], r0[i], v1]
                bm.faces.new(verts).material_index = mat_idx
        else:
            for i in range(segs):
                j = (i + 1) % segs
                verts = [r0[i], r0[j], r1[j], r1[i]] if side > 0 else [r0[j], r0[i], r1[i], r1[j]]
                bm.faces.new(verts).material_index = mat_idx


def _add_extruded_xz(bm, poly_xz, y0, y1, mat_idx, bevel=0.0):
    """Extrude a CCW 2D polygon in (x, z) from y0 to y1 (y0 < y1)."""
    # Ensure CCW winding in (x, z)
    area = 0.0
    n = len(poly_xz)
    for i in range(n):
        x0, z0 = poly_xz[i]
        x1, z1 = poly_xz[(i + 1) % n]
        area += x0 * z1 - x1 * z0
    pts = list(poly_xz) if area >= 0 else list(reversed(poly_xz))

    v_neg = [bm.verts.new((x, y0, z)) for x, z in pts]
    v_pos = [bm.verts.new((x, y1, z)) for x, z in pts]
    # y0 face normal points -Y; in (x, z) CCW gives +Y for (v1-v0)x(v2-v0), Wait:
    # (1,0,0) x (0,0,1) = (0,-1,0) = -Y! So CCW in (x,z) faces -Y!
    f_neg = bm.faces.new(v_neg)
    f_neg.material_index = mat_idx
    f_pos = bm.faces.new(list(reversed(v_pos)))
    f_pos.material_index = mat_idx
    side_edges = []
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new([v_neg[j], v_neg[i], v_pos[i], v_pos[j]])
        f.material_index = mat_idx
    if bevel > 0.0:
        bm.edges.ensure_lookup_table()
        b_edges = [e for e in bm.edges if e.is_manifold and e.calc_face_angle() > 0.35]
        if b_edges:
            bmesh.ops.bevel(bm, geom=b_edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)


def _add_helical_spring_z(bm, cx, cy, z0, z1, coil_r, wire_r, turns, mat_idx, harness_fn, steps_per_turn=12, tube_segs=8):
    """Build a crisp 3D helical coil spring along +Z from z0 to z1."""
    total = int(turns * steps_per_turn)
    pts = []
    for i in range(total + 1):
        t = i / total
        ang = t * math.tau * turns
        pts.append((cx + coil_r * math.cos(ang), cy + coil_r * math.sin(ang), z0 + (z1 - z0) * t))
    harness_fn(bm, pts, wire_r, mat_idx, round_bends=False, segs=tube_segs)


def _make_part(name, bm, mats_list, col, smooth_angle=35.0, lod_min=None):
    """Create a named mesh object in `BogiesUnderframe` with clean outward normals."""
    from upgrade_train_models import create_mesh_object
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    obj = create_mesh_object(name, bm, mats_list, col, lod_min=lod_min, smooth_angle=smooth_angle)
    obj["metro_bogie_v2"] = True
    return obj


def rebuild_realistic_bogies(stock_cls, kind, lamp, mats):
    """Replace all bogie meshes in the active Blender scene with realistic 1,435 mm standard-gauge CRRC bogies."""
    from upgrade_train_models import add_box_to_bm, add_cylinder_to_bm, harness, turned_part

    col = ensure_collection("BogiesUnderframe")

    # Remove all previous bogie meshes and hero bogie hardware cleanly.
    removed = 0
    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        if obj.name.startswith("bogie-") or obj.name == "metro-bogie-hardware":
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1

    centres = canonical_bogie_centres(stock_cls, kind, lamp)
    m_steel = mats["steel"]
    m_dark = mats["darkSteel"]
    m_black = mats["trainDark"]
    m_satin = mats["doorSatin"]
    m_rubber = mats["rubber"]
    m_red = mats["cabBreakerRed"]

    # Shared bmeshes grouped by canonical prefix so export_part.py LODs & high.mjs rules apply cleanly.
    bm_tyre = bmesh.new()
    bm_web = bmesh.new()
    bm_bolts = bmesh.new()
    bm_axle = bmesh.new()
    bm_side_frame = bmesh.new()
    bm_crossmember = bmesh.new()
    bm_bolster = bmesh.new()
    bm_air_seat = bmesh.new()
    bm_air_cushion = bmesh.new()
    bm_load_pad = bmesh.new()
    bm_axle_box = bmesh.new()
    bm_bearing_cap = bmesh.new()
    bm_bearing_centre = bmesh.new()
    bm_trailing_arm = bmesh.new()
    bm_spring = bmesh.new()
    bm_spring_seat = bmesh.new()
    bm_damper_body = bmesh.new()
    bm_damper_rod = bmesh.new()
    bm_brake_disc = bmesh.new()
    bm_brake_caliper = bmesh.new()
    bm_motor = bmesh.new()
    bm_gear = bmesh.new()
    bm_coupling = bmesh.new()
    bm_hw = bmesh.new()
    hw_mats = [m_steel, m_dark, m_black, m_satin, m_red]
    hw_steel, hw_dark, hw_black, hw_silver, hw_red = range(5)

    # S1002 / LM 1,435 mm standard-gauge 840 mm wheel tyre profile (relative to y_origin = 0):
    #   Back face:  0.6765 m (1,353 mm back-to-back)
    #   Flange:     0.6765 .. 0.7085 m (32 mm thick, R = 0.448 m, 9.0 mm flangeway to 0.7175 m rail)
    #   Tread:      0.7140 .. 0.8060 m (R = 0.4200 m across rail crown 0.7535 m)
    #   Outer rim:  0.8115 m (135 mm wheel width)
    tyre_profile = [
        (0.6765, 0.340),
        (0.6765, 0.432),
        (0.6805, 0.443),
        (0.6865, 0.448),
        (0.6995, 0.448),
        (0.7055, 0.441),
        (0.7085, 0.428),
        (0.7140, 0.420),
        (0.8060, 0.420),
        (0.8115, 0.413),
        (0.8115, 0.344),
        (0.7940, 0.340),
        (0.6765, 0.340),
    ]
    # Recessed forged S-web wheel disc connecting hub (R = 0.140) to tyre inner bore (R = 0.342)
    web_profile = [
        (0.6820, 0.088),
        (0.6820, 0.142),
        (0.6960, 0.150),
        (0.7140, 0.168),
        (0.7180, 0.325),
        (0.7060, 0.342),
        (0.7880, 0.342),
        (0.7740, 0.325),
        (0.7700, 0.168),
        (0.7880, 0.150),
        (0.8040, 0.142),
        (0.8040, 0.088),
        (0.6820, 0.088),
    ]

    # Classic CRRC swan-neck welded box-girder side-frame silhouette (relative to bogie centre X = 0)
    frame_poly = [
        (-FRAME_HALF_LEN, 0.020),
        (-FRAME_HALF_LEN, 0.165),
        (-0.840, 0.165),
        (-0.480, 0.060),
        ( 0.480, 0.060),
        ( 0.840, 0.165),
        ( FRAME_HALF_LEN, 0.165),
        ( FRAME_HALF_LEN, 0.020),
        ( 0.860, 0.020),
        ( 0.460, -0.200),
        (-0.460, -0.200),
        (-0.860, 0.020),
    ]

    for bx in centres:
        # ------------------------------------------------------------------
        # 1. Welded Swan-Neck Side Frames (|Y| = 0.930 .. 1.030, exact match for collector-shoe!)
        # ------------------------------------------------------------------
        for s in (-1.0, 1.0):
            y_in = s * (FRAME_Y - FRAME_HALF_W)
            y_out = s * (FRAME_Y + FRAME_HALF_W)
            y0, y1 = (min(y_in, y_out), max(y_in, y_out))
            poly_world = [(bx + px, pz) for px, pz in frame_poly]
            _add_extruded_xz(bm_side_frame, poly_world, y0, y1, 0, bevel=0.006)

            # Top & bottom welded flange plates along axlebox arches & dropped waist
            add_box_to_bm(bm_side_frame, (bx, s * FRAME_Y, -0.204), (0.94, 0.128, 0.022), 0, bevel=0.003)
            add_box_to_bm(bm_side_frame, (bx, s * FRAME_Y,  0.064), (0.96, 0.128, 0.022), 0, bevel=0.003)
            for end in (-1.0, 1.0):
                add_box_to_bm(bm_side_frame, (bx + end * 1.09, s * FRAME_Y, 0.170), (0.50, 0.128, 0.022), 0, bevel=0.003)
                # Sloped transition top flange
                p0 = Vector((bx + end * 0.48, s * FRAME_Y, 0.064))
                p1 = Vector((bx + end * 0.84, s * FRAME_Y, 0.170))
                mid = 0.5 * (p0 + p1)
                ang = math.atan2(p1.z - p0.z, p1.x - p0.x)
                add_box_to_bm(bm_side_frame, mid, ((p1 - p0).length + 0.02, 0.124, 0.020), 0, (0.0, -ang, 0.0), bevel=0.002)
                # Bolted side inspection hatch plate on swan neck
                add_box_to_bm(bm_side_frame, (bx + end * 0.65, s * (FRAME_Y + FRAME_HALF_W + 0.006), -0.020), (0.24, 0.014, 0.14), 0, bevel=0.002)

            # Secondary air-spring lower mounting pocket bridging side frame inboard to AIR_SPRING_Y
            add_box_to_bm(bm_air_seat, (bx, s * (AIR_SPRING_Y + 0.04), 0.056), (0.48, 0.42, 0.048), 0, bevel=0.005)
            # Ribbed secondary air spring bellows (|Y| = 0.800 m, Z = 0.080 .. 0.355 m)
            air_prof = [
                (0.000, 0.155), (0.014, 0.180), (0.040, 0.215), (0.085, 0.228),
                (0.135, 0.214), (0.185, 0.228), (0.235, 0.215), (0.262, 0.178), (0.275, 0.155),
            ]
            turned_part(bm_air_cushion, (bx, s * AIR_SPRING_Y, 0.080), (0, 0, 1), air_prof, 0, steps=36)
            # Carbody bolster load pad (outer |Y| = 0.945 < Type C 0.9605 flat underfloor; top Z = 0.448 < Type D 0.450!)
            add_box_to_bm(bm_load_pad, (bx, s * AIR_SPRING_Y, 0.402), (0.48, 0.29, 0.092), 0, bevel=0.006)

            # Longitudinal brake pipe along side frame inner face
            add_cylinder_to_bm(bm_hw, (bx - 1.15, s * (FRAME_Y - 0.065), -0.04),
                               (bx + 1.15, s * (FRAME_Y - 0.065), -0.04), 0.012, hw_black, 14)

            # Center lateral rubber bump-stop snubber (Z = +0.085 -> clears collector-shoe top Z = +0.024!)
            turned_part(bm_hw, (bx, s * (FRAME_Y + FRAME_HALF_W), 0.085), (0, s, 0),
                        [(0.0, 0.044), (0.016, 0.044), (0.020, 0.032), (0.050, 0.032), (0.056, 0.024)],
                        hw_black, 28)

            # Twin vertical secondary hydraulic dampers flanking bogie centre (|X| = 0.240 -> clears collector-shoe |X| <= 0.155!)
            for d_sign in (-1.0, 1.0):
                dx = bx + d_sign * 0.240
                dy = s * (FRAME_Y + FRAME_HALF_W + 0.056)
                # Lower piston rod + upper cylinder body + red collar band (non-overlapping)
                turned_part(bm_hw, (dx, dy, -0.145), (0, 0, 1),
                            [(0.0, 0.032), (0.028, 0.040), (0.048, 0.040), (0.056, 0.020), (0.195, 0.020)], hw_steel, 24)
                turned_part(bm_hw, (dx, dy, 0.045), (0, 0, 1),
                            [(0.0, 0.034), (0.014, 0.046), (0.132, 0.046)], hw_dark, 28)
                turned_part(bm_hw, (dx, dy, 0.177), (0, 0, 1),
                            [(0.0, 0.0465), (0.022, 0.0465)], hw_red, 28)
                turned_part(bm_hw, (dx, dy, 0.199), (0, 0, 1),
                            [(0.0, 0.046), (0.058, 0.046), (0.074, 0.036), (0.098, 0.036)], hw_dark, 28)
                # Lower & upper clevis mounting pins & hex nuts
                for cz in (-0.135, 0.290):
                    turned_part(bm_hw, (dx, s * (FRAME_Y + 0.025), cz), (0, s, 0),
                                [(0.0, 0.034), (0.115, 0.034)], hw_dark, 24)
                    turned_part(bm_hw, (dx, s * (FRAME_Y + 0.140), cz), (0, s, 0),
                                [(0.0, 0.020), (0.018, 0.020)], hw_silver, 6)
                # Inspection hatch corner bolts
                for bdx in (-0.095, 0.095):
                    for bdz in (-0.050, 0.050):
                        turned_part(bm_hw, (bx + d_sign * 0.65 + bdx, s * (FRAME_Y + FRAME_HALF_W + 0.012), -0.020 + bdz),
                                    (0, s, 0), [(0.0, 0.009), (0.010, 0.009)], hw_silver, 6)

        # ------------------------------------------------------------------
        # 2. Twin Tubular Cross-Transoms & Centre Pivot / Traction Assembly
        # ------------------------------------------------------------------
        for t_sign in (-1.0, 1.0):
            tx = bx + t_sign * 0.360
            add_cylinder_to_bm(bm_crossmember, (tx, -(FRAME_Y - FRAME_HALF_W), -0.095),
                               (tx, (FRAME_Y - FRAME_HALF_W), -0.095), 0.068, 0, 28)
            for s in (-1.0, 1.0):
                add_box_to_bm(bm_crossmember, (tx, s * (FRAME_Y - 0.090), -0.095), (0.20, 0.10, 0.16), 0, bevel=0.005)
        # Centre pivot bolster beam + carbody upper cross-bolster + centre traction pin + twin traction rods
        add_box_to_bm(bm_bolster, (bx, 0.0, -0.095), (0.76, 0.34, 0.15), 0, bevel=0.006)
        add_box_to_bm(bm_bolster, (bx, 0.0, 0.405), (0.40, AIR_SPRING_Y * 2.0 + 0.12, 0.086), 0, bevel=0.006)
        turned_part(bm_bolster, (bx, 0.0, -0.080), (0, 0, 1),
                    [(0.0, 0.115), (0.04, 0.115), (0.06, 0.088), (0.44, 0.088), (0.46, 0.120), (0.49, 0.120)], 0, 28)
        for s in (-1.0, 1.0):
            add_cylinder_to_bm(bm_bolster, (bx - 0.34, s * 0.14, -0.095), (bx + 0.34, s * 0.14, -0.095), 0.028, 0, 16)

        # ------------------------------------------------------------------
        # 3. Twin Transverse AC Traction Motors & Helical Gearboxes (Z >= -0.43 m)
        # ------------------------------------------------------------------
        for end in (-1.0, 1.0):
            mx = bx + end * 0.440
            gx = bx + end * (AXLE_HALF_SPAN - 0.140)
            my = end * 0.150
            # Ribbed AC traction motor barrel suspended from cross-transom
            turned_part(bm_motor, (mx, my - 0.28, -0.215), (0, 1, 0),
                        [(0.0, 0.132), (0.035, 0.156), (0.525, 0.156), (0.560, 0.132)], 0, 32)
            # Cooling fins on motor housing
            for fk in range(6):
                fy = my - 0.20 + fk * 0.08
                turned_part(bm_motor, (mx, fy, -0.215), (0, 1, 0), [(0.0, 0.165), (0.014, 0.165)], 0, 32)
            # Cast helical gearbox riding on axle (bottom Z = -0.425 m -> 245 mm above rail!)
            add_box_to_bm(bm_gear, (gx, -end * 0.250, AXLE_Z), (0.42, 0.22, 0.35), 0, bevel=0.012)
            # Flexible gear coupling connecting motor shaft to gearbox pinion
            add_cylinder_to_bm(bm_coupling, (mx, -end * 0.250, -0.230), (gx, -end * 0.250, AXLE_Z), 0.044, 0, 24)

        # ------------------------------------------------------------------
        # 4. Exact 1,435 mm Standard-Gauge Wheelsets, Axleboxes, Primary Springs & Brakes
        # ------------------------------------------------------------------
        for end in (-1.0, 1.0):
            ax = bx + end * AXLE_HALF_SPAN
            # 156 mm forged steel axle with stepped wheel-seats & journal ends
            axle_prof = [
                (-1.035, 0.068), (-0.855, 0.068), (-0.840, 0.088), (-0.665, 0.088),
                (-0.650, 0.078), ( 0.650, 0.078), ( 0.665, 0.088), ( 0.840, 0.088),
                ( 0.855, 0.068), ( 1.035, 0.068),
            ]
            turned_part(bm_axle, (ax, 0.0, AXLE_Z), (0, 1, 0), axle_prof, 0, 36)

            for s in (-1.0, 1.0):
                # 840 mm standard-gauge wheel tyre & dished web
                _add_revolved_y(bm_tyre, ax, 0.0, AXLE_Z, s, tyre_profile, 0, segs=48)
                _add_revolved_y(bm_web, ax, 0.0, AXLE_Z, s, web_profile, 0, segs=48)

                # 6 wheel-face bolts on outer wheel web
                for i in range(6):
                    a = math.tau * i / 6.0
                    turned_part(bm_bolts, (ax + 0.235 * math.cos(a), s * 0.772, AXLE_Z + 0.235 * math.sin(a)),
                                (0, s, 0), [(0.0, 0.014), (0.016, 0.014)], 0, 12)

                # Ventilated axle-mounted brake disc (570 mm dia, |Y| = 0.560 m) + caliper + actuator
                turned_part(bm_brake_disc, (ax, s * 0.542, AXLE_Z), (0, s, 0),
                            [(0.0, 0.078), (0.0, 0.285), (0.036, 0.285), (0.036, 0.078)], 0, 48)
                cal_x = ax - end * 0.255
                add_box_to_bm(bm_brake_caliper, (cal_x, s * 0.560, AXLE_Z + 0.035), (0.18, 0.13, 0.22), 0, bevel=0.008)
                # Pneumatic brake cylinder actuator on caliper (hero hardware)
                turned_part(bm_hw, (cal_x, s * 0.545, AXLE_Z + 0.080), (0, s, 0),
                            [(0.0, 0.056), (0.014, 0.062), (0.095, 0.062),
                             (0.105, 0.044), (0.125, 0.044), (0.132, 0.024)], hw_dark, 28)

                # Cast outboard axlebox housing centred at (ax, s * 0.980, -0.250)
                add_box_to_bm(bm_axle_box, (ax, s * FRAME_Y, AXLE_Z), (0.26, 0.18, 0.24), 0, bevel=0.012)
                # Integrated front & rear primary spring-seat wings on axlebox top
                add_box_to_bm(bm_spring_seat, (ax, s * FRAME_Y, -0.132), (0.42, 0.17, 0.024), 0, bevel=0.004)
                add_box_to_bm(bm_spring_seat, (ax, s * FRAME_Y,  0.022), (0.42, 0.17, 0.022), 0, bevel=0.004)

                # Machined circular bearing cover + speed-sensor centre hub + 6 hex bolts
                turned_part(bm_bearing_cap, (ax, s * (FRAME_Y + 0.090), AXLE_Z), (0, s, 0),
                            [(0.0, 0.106), (0.026, 0.106), (0.032, 0.098)], 0, 36)
                turned_part(bm_bearing_centre, (ax, s * (FRAME_Y + 0.120), AXLE_Z), (0, s, 0),
                            [(0.0, 0.044), (0.018, 0.044), (0.022, 0.038)], 0, 28)
                for i in range(6):
                    a = math.tau * i / 6.0
                    bx_s = ax + 0.078 * math.cos(a)
                    bz_s = AXLE_Z + 0.078 * math.sin(a)
                    turned_part(bm_hw, (bx_s, s * (FRAME_Y + 0.118), bz_s), (0, s, 0),
                                [(0.0, 0.011), (0.014, 0.011)], hw_silver, 6)

                # Forged trailing-arm journal guidance link from axlebox to side-frame pivot
                piv_x = bx + end * (AXLE_HALF_SPAN - 0.360)
                add_cylinder_to_bm(bm_trailing_arm, (ax, s * FRAME_Y, AXLE_Z),
                                   (piv_x, s * FRAME_Y, -0.140), 0.036, 0, 20)
                turned_part(bm_trailing_arm, (piv_x, s * (FRAME_Y - 0.065), -0.140), (0, s, 0),
                            [(0.0, 0.052), (0.145, 0.052)], 0, 24)

                # Twin real 3D helical primary coil springs directly over axlebox wings under side frame
                for sp_sign in (-1.0, 1.0):
                    spx = ax + sp_sign * 0.135
                    _add_helical_spring_z(bm_spring, spx, s * FRAME_Y, -0.122, 0.016,
                                          coil_r=0.056, wire_r=0.013, turns=6.5, mat_idx=0,
                                          harness_fn=harness, steps_per_turn=10, tube_segs=8)
                    turned_part(bm_spring_seat, (spx, s * FRAME_Y, -0.125), (0, 0, 1),
                                [(0.0, 0.070), (0.014, 0.070)], 0, 24)

                # Outboard primary vertical hydraulic damper
                d_bot = Vector((ax + end * 0.145, s * (FRAME_Y + 0.095), -0.250))
                d_top = Vector((ax + end * 0.115, s * (FRAME_Y + 0.095),  0.115))
                d_mid = d_bot.lerp(d_top, 0.56)
                add_cylinder_to_bm(bm_damper_body, d_bot, d_mid, 0.030, 0, 20)
                add_cylinder_to_bm(bm_damper_rod, d_mid, d_top, 0.014, 0, 16)

                # Axle speed-sensor pickup cable routed cleanly into side-frame clips (hero hardware)
                harness(bm_hw, [
                    (ax, s * (FRAME_Y + 0.138), AXLE_Z),
                    (ax + end * 0.06, s * (FRAME_Y + 0.155), AXLE_Z - 0.04),
                    (ax + end * 0.17, s * (FRAME_Y + 0.145), AXLE_Z + 0.02),
                    (ax + end * 0.22, s * (FRAME_Y + 0.125), -0.06),
                    (ax + end * 0.18, s * (FRAME_Y + 0.095),  0.09),
                    (ax + end * 0.08, s * (FRAME_Y + 0.060),  0.12),
                ], 0.010, hw_black, round_bends=True, segs=12)

                # Wheel-flange lubricator / sand-pipe nozzle aimed at outer wheel tread
                harness(bm_hw, [
                    (ax + end * 0.20, s * 0.890,  0.04),
                    (ax + end * 0.28, s * 0.820, -0.18),
                    (ax + end * 0.25, s * 0.765, -0.44),
                ], 0.010, hw_steel, round_bends=True, segs=12)

    _make_part("bogie-wheel-tyre", bm_tyre, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-wheel-web", bm_web, [m_dark], col, smooth_angle=45.0)
    _make_part("bogie-wheel-face-bolt", bm_bolts, [m_steel], col, smooth_angle=35.0)
    _make_part("bogie-axle", bm_axle, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-side-frame", bm_side_frame, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-frame-crossmember", bm_crossmember, [m_dark], col, smooth_angle=40.0)
    _make_part("bogie-bolster", bm_bolster, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-air-cushion-seat", bm_air_seat, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-secondary-air-cushion", bm_air_cushion, [m_rubber], col, smooth_angle=45.0)
    _make_part("bogie-body-load-pad", bm_load_pad, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-axle-box", bm_axle_box, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-bearing-cap", bm_bearing_cap, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-bearing-centre", bm_bearing_centre, [m_black], col, smooth_angle=45.0)
    _make_part("bogie-trailing-arm", bm_trailing_arm, [m_dark], col, smooth_angle=40.0)
    _make_part("bogie-primary-coil-spring", bm_spring, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-spring-seat", bm_spring_seat, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-damper-body", bm_damper_body, [m_dark], col, smooth_angle=45.0)
    _make_part("bogie-damper-rod", bm_damper_rod, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-brake-disc", bm_brake_disc, [m_steel], col, smooth_angle=45.0)
    _make_part("bogie-brake-caliper", bm_brake_caliper, [m_black], col, smooth_angle=35.0)
    _make_part("bogie-traction-motor", bm_motor, [m_black], col, smooth_angle=45.0)
    _make_part("bogie-gear-case", bm_gear, [m_dark], col, smooth_angle=35.0)
    _make_part("bogie-motor-coupling", bm_coupling, [m_steel], col, smooth_angle=45.0)
    _make_part("metro-bogie-hardware", bm_hw, hw_mats, col, smooth_angle=40.0, lod_min="high")

    return {"removed_bogie_objs": removed, "bogie_centres": list(centres)}


def _exact_world_bounds(objs):
    """Compute exact world-space AABB directly from vertex coordinates (never stale obj.bound_box)."""
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    any_v = False
    for o in objs:
        if o.type != "MESH" or not o.data or not o.data.vertices:
            continue
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            any_v = True
            if p.x < mn[0]: mn[0] = p.x
            if p.y < mn[1]: mn[1] = p.y
            if p.z < mn[2]: mn[2] = p.z
            if p.x > mx[0]: mx[0] = p.x
            if p.y > mx[1]: mx[1] = p.y
            if p.z > mx[2]: mx[2] = p.z
    return (mn, mx) if any_v else ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0])


def _shift_mesh_world_y(obj, dy):
    """Shift every vertex of `obj` by `dy` in world Y, keeping its object matrix unchanged."""
    if abs(dy) < 1e-6 or obj.type != "MESH":
        return
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    mw = obj.matrix_world
    inv = mw.inverted()
    for v in obj.data.vertices:
        p = mw @ v.co
        p.y += dy
        v.co = inv @ p
    obj.data.update()


def shift_underframe_inward(stock_cls, mats):
    """Shift A/B/C/L underframe electric boxes, rails, brackets, air reservoir & conduits inward
    so boxes sit strictly inside the flat metro-underfloor with generous platform clearance."""
    from upgrade_train_models import (
        _fit_tank_hangers,
        add_box_to_bm,
        add_cylinder_to_bm,
        create_mesh_object,
        detail_air_brake_and_piping,
        harness,
        set_smooth_by_angle,
        turned_part,
    )

    if stock_cls == "D":
        return {"shifted_objs": 0, "delta_y": 0.0}

    spec = STOCK_SPECS[stock_cls]
    target_rail_y = spec["width"] * 0.5 - UNDERFRAME_BOX_SETBACK

    rails = [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("underframe-equipment-rail")]
    if not rails:
        return {"shifted_objs": 0, "delta_y": 0.0}

    cur_abs_ys = []
    for r in rails:
        lo, hi = world_bounds([r])
        cur_abs_ys.append(abs(0.5 * (lo[1] + hi[1])))
    cur_rail_y = sum(cur_abs_ys) / len(cur_abs_ys)
    delta = cur_rail_y - target_rail_y

    shifted = 0
    if abs(delta) > 1e-4:
        for obj in list(bpy.data.objects):
            if obj.type != "MESH" or not obj.name.startswith("underframe-"):
                continue
            if obj.name.startswith("underframe-cable-conduit"):
                continue
            lo, hi = world_bounds([obj])
            cy = 0.5 * (lo[1] + hi[1])
            if abs(cy) < 0.05:
                continue
            sign = 1.0 if cy > 0 else -1.0
            _shift_mesh_world_y(obj, -sign * delta)
            shifted += 1

    # Trim mounting-bracket Y span to 0.60 m centred on target_rail_y so outer edge stays inside flat underfloor.
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.name.startswith("underframe-mounting-bracket"):
            continue
        lo, hi = world_bounds([obj])
        cy = 0.5 * (lo[1] + hi[1])
        sign = 1.0 if cy > 0 else -1.0
        half_span = 0.30
        if (hi[1] - lo[1]) > 0.61:
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            mw = obj.matrix_world
            inv = mw.inverted()
            y_target_c = sign * target_rail_y
            y_lo = y_target_c - half_span
            y_hi = y_target_c + half_span
            for v in obj.data.vertices:
                p = mw @ v.co
                if p.y < y_lo:
                    p.y = y_lo
                elif p.y > y_hi:
                    p.y = y_hi
                v.co = inv @ p
            obj.data.update()

    # Move cable conduits inboard to ±UNDERFRAME_CONDUIT_Y (0.20 m) for wide clearance to Type C cabinets.
    for obj in list(bpy.data.objects):
        if obj.type != "MESH" or not obj.name.startswith("underframe-cable-conduit"):
            continue
        lo, hi = world_bounds([obj])
        cy = 0.5 * (lo[1] + hi[1])
        if abs(cy) < 0.02:
            continue
        sign = 1.0 if cy > 0 else -1.0
        cdelta = abs(cy) - UNDERFRAME_CONDUIT_Y
        if abs(cdelta) > 1e-4:
            _shift_mesh_world_y(obj, -sign * cdelta)
            shifted += 1

    # Refresh depsgraph / object bound_boxes so downstream world_bounds() reads post-shift coordinates.
    bpy.context.view_layer.update()

    # Rebuild tank hangers, pneumatic piping, and hero cabinet hardware at the new inward coordinates.
    for name in ("metro-underframe-piping", "metro-cabinet-hardware"):
        old = bpy.data.objects.get(name)
        if old:
            bpy.data.objects.remove(old, do_unlink=True)

    parts = list(bpy.context.scene.objects)
    _fit_tank_hangers(parts)
    metals = [mats[name] for name in ("steel", "darkSteel", "trainDark", "doorSatin")]
    detail_air_brake_and_piping(parts, metals, mats)

    # Rebuild metro-cabinet-hardware around the newly shifted cabinets
    steel, dark, black, silver, yellow = range(5)
    bm = bmesh.new()
    sockets = {}

    def box(center, size, material, tilt=0):
        add_box_to_bm(bm, center, size, material, (tilt, 0, 0))

    for obj in list(bpy.context.scene.objects):
        if obj.type != "MESH" or not obj.name.startswith(("underframe-inverter", "underframe-battery-cabinet")):
            continue
        lo, hi = _exact_world_bounds([obj])
        x, z = (lo[0] + hi[0]) / 2.0, (lo[2] + hi[2]) / 2.0
        w = hi[0] - lo[0]
        side = 1 if (lo[1] + hi[1]) > 0 else -1
        face = (hi[1] if side > 0 else lo[1]) + side * 0.012

        def panel(u, depth, v, size, mat, tilt=0):
            box((x + u, face + side * depth, z + v), size, mat, side * tilt)

        for sign in (-1, 1):
            panel(0, 0.01, sign * 0.334, (w - 0.07, 0.023, 0.023), dark)
            for dx in (-0.43, -0.22, 0.22, 0.43):
                mount = (x + w * dx, face, z + sign * 0.284)
                turned_part(bm, mount, (0, side, 0), [(-0.002, 0.021), (0.006, 0.021)], dark, 24)
                turned_part(bm, mount, (0, side, 0), [(0.006, 0.014), (0.016, 0.014)], silver, 6)
            panel(sign * (w / 2 - 0.048), 0.009, 0, (0.023, 0.021, 0.65), dark)
            u = sign * w * 0.38
            panel(u, 0.012, -0.041, (0.068, 0.028, 0.028), silver)
            panel(u, 0.019, 0.009, (0.026, 0.019, 0.093), dark)
            turned_part(bm, (x + u, face + side * 0.027, z + 0.04), (0, side, 0),
                        [(0, 0.017), (0.009, 0.017)], silver, 24)
            panel(u, 0.012, -0.295, (0.095, 0.025, 0.056), dark)
            add_cylinder_to_bm(bm, (x + u - 0.06, face + side * 0.026, z - 0.314),
                               (x + u + 0.06, face + side * 0.026, z - 0.314), 0.013, silver, 20)
        if obj.name.startswith("underframe-inverter"):
            for sign in (-1, 1):
                panel(sign * (w * 0.285 + 0.012), 0.025, 0, (0.024, 0.04, 0.437), silver)
                panel(0, 0.025, sign * 0.213, (w * 0.57, 0.04, 0.021), silver)
            for j in range(-11, 12):
                panel(w * 0.024 * j, 0.038, 0, (0.009, 0.009, 0.406), steel)
            for row in range(-5, 6):
                panel(0, 0.018, row * 0.038 + 0.008, (w * 0.57, 0.034, 0.009), dark, -0.37)
        else:
            panel(0, 0.004, 0, (0.014, 0.01, 0.65), black)
            for sign in (-1, 1):
                panel(sign * 0.17, 0.006, 0.155, (0.135, 0.014, 0.075), silver)
                for j in range(3):
                    panel(sign * 0.17, 0.014, 0.139 + j * 0.016, (0.099, 0.004, 0.005), dark)
            for sign in (-1, 1):
                u = sign * w * 0.19
                panel(u, 0.005, 0.016, (0.21, 0.012, 0.097), dark)
                for end in (-1, 1):
                    panel(u + end * 0.079, 0.024, 0.016, (0.023, 0.043, 0.023), silver)
                panel(u, 0.044, 0.016, (0.18, 0.023, 0.023), silver)
            turned_part(bm, (x, face + side * 0.008, z - 0.21), (0, side, 0),
                        [(0.0, 0.036), (0.010, 0.036), (0.014, 0.024)], steel, 28)

        for depth, size, mat in ((0.019, 0.064, black), (0.022, 0.051, yellow)):
            vertices = [bm.verts.new((x + u * size, face + side * depth, z + 0.269 + v * size))
                        for u, v in ((-1, -0.65), (1, -0.65), (0, 1.05))]
            bm.faces.new(vertices if side < 0 else vertices[::-1]).material_index = mat
        bolt = [(0.005, 0.025), (-0.018, -0.003), (-0.003, -0.003),
                (-0.008, -0.025), (0.018, 0.004), (0.003, 0.004)]
        verts = [bm.verts.new((x + u, face + side * 0.024, z + 0.268 + v)) for u, v in bolt]
        bm.faces.new(verts if side < 0 else verts[::-1]).material_index = black
        sockets.setdefault(side, []).append((x, w, face, z))

    for side, row in sockets.items():
        row.sort()
        for (x, w, y, z), (next_x, next_w, _, _) in zip(row, row[1:]):
            a, b = x + 0.39 * w, next_x - 0.39 * next_w
            if b - a > 0.55:
                continue
            for u in (a, b):
                box((u, y + side * 0.009, z + 0.176), (0.107, 0.02, 0.164), dark)
            for j in range(3):
                h = z + 0.224 - j * 0.048
                for u in (a, b):
                    turned_part(bm, (u, y, h), (0, side, 0),
                                [(0.018, 0.021), (0.038, 0.021), (0.04, 0.016), (0.053, 0.016)], silver, 24)
                points = [(a + (b - a) * (0.5 - 0.5 * math.cos(math.pi * t)),
                           y + side * (0.049 + 0.033 * math.sin(math.pi * t)),
                           h - (0.103 + j * 0.014) * math.sin(math.pi * t) ** 2) for t in (i / 12 for i in range(13))]
                harness(bm, points, 0.013, black, segs=16)

    create_mesh_object("metro-cabinet-hardware", bm, metals + [mats["cabSafetyYellow"]],
                       ensure_collection("BogiesUnderframe"), lod_min="high")

    return {"shifted_objs": shifted, "delta_y": round(delta, 4), "target_rail_y": round(target_rail_y, 4)}


def upgrade_undercarriage(stock_cls, kind, lamp, mats):
    """Run full realistic 1,435 mm bogie + inward underframe upgrade on the active car .blend."""
    from upgrade_train_models import d_undertray

    bogie_res = rebuild_realistic_bogies(stock_cls, kind, lamp, mats)
    if stock_cls == "D":
        for name in ("metro-d-undertray", "metro-d-undertray-fittings"):
            old = bpy.data.objects.get(name)
            if old:
                bpy.data.objects.remove(old, do_unlink=True)
        metals = [mats[name] for name in ("steel", "darkSteel", "trainDark", "doorSatin")]
        d_undertray(list(bpy.context.scene.objects), metals)
        uf_res = {"shifted_objs": 0, "d_undertray_rebuilt": True}
    else:
        uf_res = shift_underframe_inward(stock_cls, mats)
    return {**bogie_res, **uf_res}
