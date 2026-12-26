"""High-Craft 3D Sculpted Anime Footwear Library (`anime_footwear.py`).

Replaces low-poly 7-ring elliptical blobs with anatomically contoured, multi-part
3D Genshin/HoYoverse-grade footwear silhouettes:
  - Asymmetric Left/Right anatomical foot last (subtle medial big-toe fullness + lateral curve)
  - Separate sculpted outsole with prominent welt overhang, carved midfoot arch waist,
    distinct block heel, and optional 3D lug-tread teeth
  - Crisp horizontal-to-vertical instep break (rounded toe dome -> curved instep -> upright collar/shaft)
  - Genuine 3D secondary forms:
      * Scooped double-walled open collars (Mary Janes / loafers) that genuinely cradle the sock
      * 3D arched instep strap + beveled 3D buckle (Mary Janes)
      * 3D raised moc-toe apron ridge + split Derby eyestays + 3D lace bars (Derby loafers)
      * 3D split flared eyestay flaps + thick proud tongue + 3D criss-cross laces + 3D tied bow
        + 3D brass eyelets + rolled padded collar cuff (Trail & Work ankle boots)
      * 3D welt shelf + sculpted elastic-gore border frames + 3D rear pull-tab loop (Chelsea boots)

All builders preserve exact `Left == Right` vertex/bone symmetry, map cleanly onto the
standard outfit `ZONE_SHOE` UV convention (`u = 0.50` toe front, `v = 0` sole -> `v = 1` collar),
and use `OutlineTaper = 1.0` on inner wall returns so inverted-hull outlines stay razor-clean.
"""

from __future__ import annotations

import math
from typing import Callable

import bmesh
import bpy
from mathutils import Vector


def _clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def _sstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-8:
        return 0.0
    t = _clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def _zone_uv(u01: float, v01: float, zone: tuple[tuple[float, float], tuple[float, float]]) -> tuple[float, float]:
    (u_min, u_max), (v_min, v_max) = zone
    u_local = u_min + (u_max - u_min) * (0.008 + 0.984 * _clamp01(u01))
    v_local = v_min + (v_max - v_min) * (0.008 + 0.984 * _clamp01(v01))
    return (0.5 + 0.5 * u_local, v_local)


def make_ankle_weight_fn(side: str, p_ft_z: float, s: float) -> Callable[[Vector], dict[str, float]]:
    """Canonical Foot <-> Leg weight ramp shared by sculpted shoes/boots AND tucked pants/socks.

    Using the exact same Z transition on both layers guarantees lockstep deformation across
    Idle, WalkSlow, Walk, WalkFast, and Sit with zero ankle-flexion shear or poke-through.
    """
    z0 = p_ft_z + 0.008 * s
    z1 = p_ft_z + 0.056 * s

    def w_ankle(co: Vector) -> dict[str, float]:
        if co.z <= z0:
            return {f"{side}Foot": 1.0}
        if co.z >= z1:
            return {f"{side}Leg": 1.0}
        t_lg = _sstep(z0, z1, co.z)
        return {f"{side}Foot": 1.0 - t_lg, f"{side}Leg": t_lg}

    return w_ankle


def _shaft_center_xy(
    z_world: float,
    p_ft: Vector,
    p_kn: Vector | None,
    s: float,
    k_sh: float,
) -> tuple[float, float]:
    """Smoothly track the shin axis (p_ft -> p_kn) above the instep crease so boot shafts stay concentric."""
    if p_kn is None or p_kn.z <= p_ft.z + 0.05:
        return p_ft.x, p_ft.y
    blend = _sstep(0.072 * s * k_sh, 0.118 * s * k_sh, z_world)
    t_shin = _clamp01((z_world - p_ft.z) / (p_kn.z - p_ft.z))
    c = p_ft.lerp(p_kn, t_shin)
    return p_ft.x + (c.x - p_ft.x) * blend, p_ft.y + (c.y - p_ft.y) * blend


def _assign_weights(
    obj: bpy.types.Object,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
) -> None:
    vgs = {bn: (obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)) for bn in bone_names}
    for v in obj.data.vertices:
        wd = weight_fn(v.co)
        tot = sum(max(0.0, w) for w in wd.values())
        if tot <= 1e-6:
            continue
        for bn, w in wd.items():
            if w > 1e-5 and bn in vgs:
                vgs[bn].add([v.index], w / tot, "REPLACE")


def _build_loft(
    name: str,
    rings: list[list[Vector]],
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    closed_u: bool = True,
    v_coords: list[float] | None = None,
    u_range: tuple[float, float] = (0.0, 1.0),
    taper_per_ring: list[float] | float = 0.0,
    cap_bottom: bool = False,
    cap_top: bool = False,
    flip_normals: bool = False,
    crease_rings: set[int] | None = None,
) -> bpy.types.Object:
    """Create a smooth lofted mesh with exact UVs, OutlineTaper, and bone weights."""
    bm = bmesh.new()
    n_v = len(rings)
    n_u = len(rings[0])
    if v_coords is None:
        v_coords = [i / max(1, n_v - 1) for i in range(n_v)]
    if isinstance(taper_per_ring, (int, float)):
        tapers = [float(taper_per_ring)] * n_v
    else:
        tapers = list(taper_per_ring)

    grid = [[bm.verts.new(p) for p in ring] for ring in rings]
    bm.verts.ensure_lookup_table()
    uv0_l = bm.loops.layers.uv.new("UVMap")
    uv1_l = bm.loops.layers.uv.new("OutlineTaper")

    u_lo, u_hi = u_range
    u_steps = n_u if closed_u else (n_u - 1)
    for iv in range(n_v - 1):
        v0, v1 = v_coords[iv], v_coords[iv + 1]
        t0, t1 = tapers[iv], tapers[iv + 1]
        for iu in range(u_steps):
            iu_next = (iu + 1) % n_u
            u0 = u_lo + (u_hi - u_lo) * (iu / max(1, u_steps))
            u1 = u_lo + (u_hi - u_lo) * ((iu + 1) / max(1, u_steps))
            verts = (
                [grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][iu_next], grid[iv][iu_next]]
                if flip_normals
                else [grid[iv][iu], grid[iv][iu_next], grid[iv + 1][iu_next], grid[iv + 1][iu]]
            )
            uvs = (
                [(u0, v0), (u0, v1), (u1, v1), (u1, v0)]
                if flip_normals
                else [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            )
            tps = ([t0, t1, t1, t0] if flip_normals else [t0, t0, t1, t1])
            try:
                f = bm.faces.new(verts)
                f.smooth = True
                for lp, (uu, vv), tp in zip(f.loops, uvs, tps):
                    lp[uv0_l].uv = _zone_uv(uu, vv, zone)
                    lp[uv1_l].uv = (0.0, 1.0 - tp)
            except ValueError:
                pass

    if cap_bottom and closed_u:
        ctr = sum(rings[0], Vector((0.0, 0.0, 0.0))) / n_u
        vc = bm.verts.new(ctr)
        for iu in range(n_u):
            iu_n = (iu + 1) % n_u
            verts = [vc, grid[0][iu], grid[0][iu_n]] if flip_normals else [vc, grid[0][iu_n], grid[0][iu]]
            try:
                f = bm.faces.new(verts)
                f.smooth = True
                for lp in f.loops:
                    lp[uv0_l].uv = _zone_uv(0.50, v_coords[0], zone)
                    lp[uv1_l].uv = (0.0, 1.0 - tapers[0])
            except ValueError:
                pass

    if cap_top and closed_u:
        ctr = sum(rings[-1], Vector((0.0, 0.0, 0.0))) / n_u
        vc = bm.verts.new(ctr)
        for iu in range(n_u):
            iu_n = (iu + 1) % n_u
            verts = [vc, grid[-1][iu_n], grid[-1][iu]] if flip_normals else [vc, grid[-1][iu], grid[-1][iu_n]]
            try:
                f = bm.faces.new(verts)
                f.smooth = True
                for lp in f.loops:
                    lp[uv0_l].uv = _zone_uv(0.50, v_coords[-1], zone)
                    lp[uv1_l].uv = (0.0, 1.0 - tapers[-1])
            except ValueError:
                pass

    if crease_rings:
        for iv in crease_rings:
            if 0 <= iv < n_v:
                for iu in range(u_steps):
                    iu_n = (iu + 1) % n_u
                    e = bm.edges.get((grid[iv][iu], grid[iv][iu_n]))
                    if e is not None:
                        e.smooth = False

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Ensure intended normal direction for closed tubular lofts
    if flip_normals:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    _assign_weights(obj, bone_names, weight_fn)
    return obj


def _build_tube_along_curve(
    name: str,
    pts: list[Vector],
    radii: list[tuple[float, float]],
    n_seg: int,
    zone: tuple[tuple[float, float], tuple[float, float]],
    uv_center: tuple[float, float],
    uv_span: tuple[float, float],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    taper_val: float = 0.25,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Build a smooth elliptical 3D cord/strap/lace tube along a 3D polyline."""
    rings: list[list[Vector]] = []
    n_p = len(pts)
    for i, p in enumerate(pts):
        if i == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif i == n_p - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[i + 1] - pts[i - 1]).normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(tan.z) < 0.90 else Vector((1.0, 0.0, 0.0))
        side_v = tan.cross(ref).normalized()
        up_v = side_v.cross(tan).normalized()
        ra, rb = radii[i]
        ring = []
        for k in range(n_seg):
            a = 2.0 * math.pi * k / n_seg
            ring.append(p + side_v * (math.cos(a) * ra) + up_v * (math.sin(a) * rb))
        rings.append(ring)

    u_c, v_c = uv_center
    du, dv = uv_span
    v_coords = [v_c - 0.5 * dv + dv * (i / max(1, n_p - 1)) for i in range(n_p)]
    return _build_loft(
        name,
        rings,
        zone,
        col,
        mat,
        bone_names,
        weight_fn,
        closed_u=True,
        v_coords=v_coords,
        u_range=(max(0.01, u_c - 0.5 * du), min(0.99, u_c + 0.5 * du)),
        taper_per_ring=taper_val,
        cap_bottom=cap_ends,
        cap_top=cap_ends,
    )


def _foot_ring_xy(
    az: float,
    rx_fore: float,
    rx_heel: float,
    ry_f: float,
    ry_b: float,
    side_sign: float,
    arch_pinch: float = 0.14,
    toe_squareness: float = 0.18,
) -> tuple[float, float]:
    """Anatomical asymmetric foot planform (X = medial/lateral, Y = -front/+back).

    `az = 0` is dead toe front (`-Y`), `az = ±pi` is dead heel back (`+Y`).
    `side_sign = +1` for Left foot (medial/arch is `-X`), `-1` for Right foot (medial/arch is `+X`).
    """
    sa = math.sin(az)
    ca = math.cos(az)

    # Smooth forefoot-to-heel width taper + realistic midfoot arch waist pinch!
    t_front = 0.5 + 0.5 * ca  # 1 at toe, 0 at heel
    rx = rx_heel + (rx_fore - rx_heel) * _sstep(0.18, 0.72, t_front)

    # Carve a subtle waist in the midfoot (`ca` around -0.15..+0.25), deeper on the medial arch
    is_medial = (-sa * side_sign) > 0.0
    waist_bell = math.exp(-((ca - 0.04) / 0.36) ** 2)
    rx *= 1.0 - waist_bell * (arch_pinch * (1.28 if is_medial else 0.62))

    # Subtle rounded-square forefoot fullness (`toe_squareness`) & anatomical big-toe skew
    if ca > 0.0:
        # Superellipse-like forefoot shoulder fullness around az = ±40 deg
        shoulder_bell = math.exp(-((abs(az) - 0.68) / 0.44) ** 2)
        rx *= 1.0 + toe_squareness * shoulder_bell
        # Slight anatomical big-toe shift toward medial side near the very tip
        x_skew = -side_sign * 0.0055 * rx_fore * (ca ** 3)
    else:
        x_skew = 0.0

    ry = ry_f if ca >= 0.0 else ry_b
    # Slightly fuller rounded toe front (`|ca|` power)
    if ca > 0.0:
        ca_s = (ca ** 0.90)
        y_off = -ca_s * ry
    else:
        y_off = -ca * ry

    return sa * rx + x_skew, y_off


def _build_sculpted_sole(
    name: str,
    p_ft: Vector,
    s: float,
    k_sh: float,
    side_sign: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    rx_fore: float,
    rx_heel: float,
    ry_f: float,
    ry_b: float,
    sole_h: float,
    heel_h: float,
    arch_lift: float,
    toe_spring: float,
    welt_bevel: float = 0.0025,
    lug_depth: float = 0.0,
    lug_count: int = 16,
    v_sole_top: float = 0.25,
    n_u: int = 32,
) -> bpy.types.Object:
    """Build a crisp 3D sculpted outsole + midsole + carved arch + distinct block heel + welt step."""
    # 7 vertical rings from ground contact -> lug edge -> sole waist -> welt top -> tucked inner ledge
    levels = [
        (0.00, 0.88, 0.00),             # 0: recessed ground contact sole
        (0.18, 1.00, 0.05),             # 1: bottom tread bevel
        (0.42, 1.03, 0.11),             # 2: lower lug wall
        (0.68, 1.01, 0.17),             # 3: midsole side wall
        (0.92, 1.025, v_sole_top - 0.02),  # 4: prominent outsole/welt lip overhang!
        (1.00, 0.985, v_sole_top),      # 5: welt top bevel step inward
        (1.03, 0.88, v_sole_top + 0.01),  # 6: tucked inside upper base (zero gap)
    ]

    rings: list[list[Vector]] = []
    vs: list[float] = []
    for f_z, r_mult, v_uv in levels:
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / n_u
            ca = math.cos(az)
            dx, dy = _foot_ring_xy(
                az,
                rx_fore * s * k_sh * r_mult,
                rx_heel * s * k_sh * r_mult,
                ry_f * s * k_sh * r_mult,
                ry_b * s * k_sh * r_mult,
                side_sign,
                arch_pinch=0.16,
                toe_squareness=0.20,
            )

            # Distinct heel height vs forefoot sole height (smooth transition across arch)
            is_heel = _sstep(-0.08, -0.42, ca)
            local_h = (sole_h + (heel_h - sole_h) * is_heel) * s * k_sh

            # Carved midfoot arch cutout on the bottom of the sole (f_z < 0.65)!
            arch_bell = math.exp(-((ca + 0.12) / 0.28) ** 2)
            z_bottom = arch_lift * s * k_sh * arch_bell * (1.0 - _sstep(0.15, 0.85, f_z))

            # Subtle anime toe spring lifting the front toe tip slightly off the ground
            if ca > 0.58:
                spring_t = ((ca - 0.58) / 0.42) ** 1.6
                z_bottom += toe_spring * s * k_sh * spring_t

            # 3D notched lug tread teeth around the lower sole perimeter for boots!
            lug_out = 0.0
            if lug_depth > 0.0 and 0.10 <= f_z <= 0.58:
                # Carve clean lug notches along forefoot & heel (smooth across the arch)
                lug_mask = 1.0 - 0.85 * arch_bell
                tooth = 0.5 + 0.5 * math.cos(az * lug_count)
                lug_out = lug_depth * s * k_sh * (tooth - 0.35) * lug_mask
                if f_z <= 0.25:
                    z_bottom += 0.0022 * s * k_sh * (1.0 - tooth) * lug_mask

            if lug_out != 0.0:
                rr = max(1e-5, math.hypot(dx, dy))
                dx += (dx / rr) * lug_out
                dy += (dy / rr) * lug_out

            # Crisp welt shelf top elevation
            z_cur = z_bottom + (local_h - z_bottom) * min(1.0, f_z)
            if f_z > 1.0:
                z_cur = local_h + welt_bevel * s * k_sh

            ring.append(Vector((p_ft.x + dx, p_ft.y + dy, z_cur)))
        rings.append(ring)
        vs.append(v_uv)

    return _build_loft(
        name,
        rings,
        zone,
        col,
        mat,
        bone_names,
        weight_fn,
        closed_u=True,
        v_coords=vs,
        taper_per_ring=[0.0, 0.0, 0.0, 0.0, 0.0, 0.12, 1.0],
        cap_bottom=True,
        crease_rings={1, 4},
    )


def _build_3d_eyelets_and_laces(
    stem: str,
    p_ft: Vector,
    s: float,
    k_sh: float,
    vamp_pts: list[tuple[float, float, float]],  # (z, y_front, half_width)
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    lace_uv: tuple[float, float] = (0.50, 0.66),
    eyelet_uv: tuple[float, float] = (0.39, 0.66),
    add_bow: bool = True,
    cord_radius: float = 0.0032,
) -> list[bpy.types.Object]:
    """Build real 3D criss-cross shoelace cords, brass eyelets, and an optional tied lace bow!"""
    objs: list[bpy.types.Object] = []
    n_rows = len(vamp_pts)
    r_cord = cord_radius * s * k_sh

    # Horizontal + X-crossed 3D lace bars
    for i, (zl, yl, hw) in enumerate(vamp_pts):
        # Slightly arched 3D lace cord spanning left eyelet -> center arch -> right eyelet
        pts = [
            Vector((p_ft.x - hw, p_ft.y + yl + 0.002 * s, zl)),
            Vector((p_ft.x - hw * 0.45, p_ft.y + yl - 0.0035 * s, zl + 0.0012 * s)),
            Vector((p_ft.x, p_ft.y + yl - 0.0048 * s, zl + 0.0018 * s)),
            Vector((p_ft.x + hw * 0.45, p_ft.y + yl - 0.0035 * s, zl + 0.0012 * s)),
            Vector((p_ft.x + hw, p_ft.y + yl + 0.002 * s, zl)),
        ]
        objs.append(
            _build_tube_along_curve(
                f"{stem}_Lace_{i}",
                pts,
                [(r_cord, r_cord * 0.72)] * len(pts),
                8,
                zone,
                lace_uv,
                (0.06, 0.03),
                col,
                mat,
                bone_names,
                weight_fn,
                taper_val=0.35,
            )
        )
        # Diagonal cross segment up to next row
        if i < n_rows - 1:
            zn, yn, hwn = vamp_pts[i + 1]
            for sgn in (-1.0, 1.0):
                c_pts = [
                    Vector((p_ft.x + sgn * hw * 0.88, p_ft.y + yl, zl)),
                    Vector((p_ft.x, p_ft.y + 0.5 * (yl + yn) - 0.0038 * s, 0.5 * (zl + zn))),
                    Vector((p_ft.x - sgn * hwn * 0.88, p_ft.y + yn, zn)),
                ]
                objs.append(
                    _build_tube_along_curve(
                        f"{stem}_LaceX_{i}_{'L' if sgn > 0 else 'R'}",
                        c_pts,
                        [(r_cord * 0.85, r_cord * 0.65)] * 3,
                        6,
                        zone,
                        lace_uv,
                        (0.04, 0.03),
                        col,
                        mat,
                        bone_names,
                        weight_fn,
                        taper_val=0.45,
                    )
                )

        # Tiny 3D metal eyelet studs flanking each lace row
        for sgn in (-1.0, 1.0):
            ex = p_ft.x + sgn * (hw + 0.0025 * s * k_sh)
            ey = p_ft.y + yl + 0.0025 * s * k_sh
            e_pts = [
                Vector((ex, ey + 0.0025 * s, zl)),
                Vector((ex, ey - 0.0028 * s, zl)),
            ]
            objs.append(
                _build_tube_along_curve(
                    f"{stem}_Eye_{i}_{'L' if sgn > 0 else 'R'}",
                    e_pts,
                    [(0.0036 * s * k_sh, 0.0036 * s * k_sh)] * 2,
                    8,
                    zone,
                    eyelet_uv,
                    (0.014, 0.014),
                    col,
                    mat,
                    bone_names,
                    weight_fn,
                    taper_val=0.55,
                )
            )

    if add_bow and n_rows >= 2:
        zt, yt, hwt = vamp_pts[-1]
        knot = Vector((p_ft.x, p_ft.y + yt - 0.0065 * s * k_sh, zt + 0.003 * s * k_sh))
        # Twin 3D anime bow loops + short hanging tails (like Autumn Veins / Study in Bloom!)
        for sgn in (-1.0, 1.0):
            loop_pts = [
                knot,
                knot + Vector((sgn * 0.011 * s * k_sh, -0.004 * s * k_sh, 0.009 * s * k_sh)),
                knot + Vector((sgn * 0.022 * s * k_sh, -0.001 * s * k_sh, 0.005 * s * k_sh)),
                knot + Vector((sgn * 0.014 * s * k_sh, 0.001 * s * k_sh, -0.004 * s * k_sh)),
                knot,
            ]
            objs.append(
                _build_tube_along_curve(
                    f"{stem}_BowLoop_{'L' if sgn > 0 else 'R'}",
                    loop_pts,
                    [(r_cord * 0.95, r_cord * 0.70)] * len(loop_pts),
                    7,
                    zone,
                    lace_uv,
                    (0.04, 0.03),
                    col,
                    mat,
                    bone_names,
                    weight_fn,
                    taper_val=0.20,
                    cap_ends=False,
                )
            )
            tail_pts = [
                knot,
                knot + Vector((sgn * 0.009 * s * k_sh, -0.005 * s * k_sh, -0.010 * s * k_sh)),
                knot + Vector((sgn * 0.015 * s * k_sh, -0.004 * s * k_sh, -0.022 * s * k_sh)),
            ]
            objs.append(
                _build_tube_along_curve(
                    f"{stem}_BowTail_{'L' if sgn > 0 else 'R'}",
                    tail_pts,
                    [(r_cord * 0.85, r_cord * 0.62)] * len(tail_pts),
                    6,
                    zone,
                    lace_uv,
                    (0.03, 0.02),
                    col,
                    mat,
                    bone_names,
                    weight_fn,
                    taper_val=0.25,
                )
            )
    return objs


# =============================================================================
# 1. SCULPTED MARY JANE STRAP LOAFERS (A Study in Bloom / Preppy Skirt Style)
# =============================================================================

def build_mary_jane_loafer(
    stem: str,
    side: str,
    p_ft: Vector,
    s: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    k_sh: float = 1.00,
    sock_zone: tuple[tuple[float, float], tuple[float, float]] | None = None,
) -> list[bpy.types.Object]:
    """Sculpted Mary Jane with block heel, arch cut-in, scooped open collar, socked foot, 3D strap & buckle."""
    side_sign = 1.0 if side == "Left" else -1.0
    n_u = 32
    objs: list[bpy.types.Object] = []

    # (0) If sock_zone is given, build an anatomical sock-clad foot instep nestled cleanly inside
    # the scooped open Mary Jane collar so the sock flows seamlessly from ankle into the shoe
    # without intersecting the outer Sock cylinder or the Mary Jane inner heel wall!
    if sock_zone is not None:
        sock_foot_levels = [
            (0.024, 0.036, 0.030, 0.096, 0.035, 0.04),
            (0.038, 0.036, 0.030, 0.092, 0.034, 0.09),
            (0.050, 0.032, 0.027, 0.068, 0.028, 0.14),
            (0.060, 0.025, 0.024, 0.034, 0.025, 0.18),
            (0.070, 0.023, 0.023, 0.024, 0.024, 0.22),
        ]
        sf_rings = []
        sf_vs = []
        for z_l, rxf, rxh, ryf, ryb, v_uv in sock_foot_levels:
            ring = []
            for iu in range(24):
                az = -math.pi + (2.0 * math.pi * iu) / 24.0
                dx, dy = _foot_ring_xy(
                    az,
                    rxf * s * k_sh,
                    rxh * s * k_sh,
                    ryf * s * k_sh,
                    ryb * s * k_sh,
                    side_sign,
                    arch_pinch=0.08,
                    toe_squareness=0.10,
                )
                ring.append(Vector((p_ft.x + dx, p_ft.y + dy, z_l * s * k_sh)))
            sf_rings.append(ring)
            sf_vs.append(v_uv)
        objs.append(
            _build_loft(
                f"{stem}_SockInstep",
                sf_rings,
                sock_zone,
                col,
                mat,
                bone_names,
                weight_fn,
                closed_u=True,
                v_coords=sf_vs,
                taper_per_ring=0.55,
                cap_bottom=True,
            )
        )

    # (a) Sculpted sole with real block heel & carved arch waist
    objs.append(
        _build_sculpted_sole(
            f"{stem}_Sole",
            p_ft,
            s,
            k_sh,
            side_sign,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            rx_fore=0.050,
            rx_heel=0.044,
            ry_f=0.148,
            ry_b=0.054,
            sole_h=0.018,
            heel_h=0.028,
            arch_lift=0.009,
            toe_spring=0.005,
            v_sole_top=0.24,
            n_u=n_u,
        )
    )

    # (b) Sculpted double-walled Mary Jane upper with deep scooped open instep & rounded anime toe box!
    # Outer rings rise from welt -> bulbous toe dome -> low-cut scooped topline -> rolled lip -> inner lining wall
    # Height of topline varies dramatically by azimuth:
    #   - Toe front (ca=1): vamp rises to ~0.047*s then opens cleanly behind the toes
    #   - Midfoot sides (ca ~ 0.15): dips low to ~0.044*s (exposing the sock cleanly!)
    #   - Heel counter (ca=-1): curves up smoothly to ~0.072*s cradling the Achilles!
    upper_stations = [
        # (f_h, r_scale_x, r_scale_yf, r_scale_yb, v_uv, taper)
        (0.00, 0.96, 0.96, 0.96, 0.25, 0.0),
        (0.28, 0.99, 0.99, 0.98, 0.36, 0.0),
        (0.58, 0.96, 0.93, 0.96, 0.50, 0.0),
        (0.82, 0.91, 0.78, 0.94, 0.68, 0.0),
        (0.95, 0.87, 0.64, 0.92, 0.84, 0.0),
        (1.00, 0.85, 0.58, 0.90, 0.91, 0.0),   # crisp outer topline rim
        (1.005, 0.81, 0.54, 0.86, 0.95, 0.35), # rolled collar top
        (0.84, 0.79, 0.51, 0.83, 0.96, 1.0),   # inner lining return tucked down inside shoe (clears sock!)
        (0.55, 0.77, 0.49, 0.81, 0.97, 1.0),
    ]
    rings: list[list[Vector]] = []
    vs: list[float] = []
    tapers: list[float] = []
    for f_h, sx, syf, syb, v_uv, tp in upper_stations:
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / n_u
            ca = math.cos(az)
            is_heel = _sstep(-0.08, -0.42, ca)
            z_base = (0.017 + 0.010 * is_heel) * s * k_sh
            # Scooped topline curve around the foot:
            # heel = 0.074*s, side arch dip = 0.044*s, toe vamp crest = 0.052*s
            z_heel = 0.074 * s * k_sh
            z_side = 0.045 * s * k_sh
            z_vamp = 0.052 * s * k_sh
            if ca >= 0.0:
                z_top = z_side + (z_vamp - z_side) * _sstep(0.20, 0.85, ca)
            else:
                z_top = z_side + (z_heel - z_side) * _sstep(-0.10, -0.80, ca)

            dx, dy = _foot_ring_xy(
                az,
                0.049 * sx * s * k_sh,
                0.044 * sx * s * k_sh,
                0.142 * syf * s * k_sh,
                0.052 * syb * s * k_sh,
                side_sign,
                arch_pinch=0.14,
                toe_squareness=0.22,
            )
            # Rounded bulbous toe dome elevation along the front
            z_cur = z_base + (z_top - z_base) * f_h
            if ca > 0.45 and f_h < 0.90:
                # Plump rounded toe-box puff before curving back over the vamp
                puff = math.sin(math.pi * _clamp01(f_h / 0.90)) * ((ca - 0.45) / 0.55)
                z_cur += 0.005 * s * k_sh * puff
            ring.append(Vector((p_ft.x + dx, p_ft.y + dy, z_cur)))
        rings.append(ring)
        vs.append(v_uv)
        tapers.append(tp)

    objs.append(
        _build_loft(
            f"{stem}_Upper",
            rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=True,
            v_coords=vs,
            taper_per_ring=tapers,
            crease_rings={5},
        )
    )

    # (c) Separate 3D arched Mary Jane instep strap (thick beveled leather band!)
    strap_rings: list[list[Vector]] = []
    n_st = 18
    for iv, (dy_s, dz_s) in enumerate([(-0.0085, 0.0), (-0.0085, 0.0038), (0.0085, 0.0038), (0.0085, 0.0)]):
        ring = []
        for iu in range(n_st):
            t_a = -0.56 * math.pi + 1.12 * math.pi * (iu / (n_st - 1))
            rx_st = 0.043 * s * k_sh
            rz_st = 0.022 * s * k_sh
            x_st = p_ft.x + math.sin(t_a) * rx_st
            z_st = (0.046 + dz_s) * s * k_sh + math.cos(t_a) * rz_st
            y_st = p_ft.y - (0.046 + dy_s) * s * k_sh - math.cos(t_a) * (0.010 * s * k_sh)
            ring.append(Vector((x_st, y_st, z_st)))
        strap_rings.append(ring)
    # Close the rectangular strap cross-section by duplicating row 0 at end
    strap_rings.append([p.copy() for p in strap_rings[0]])
    objs.append(
        _build_loft(
            f"{stem}_MJStrap",
            strap_rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=False,
            v_coords=[0.62, 0.66, 0.72, 0.76, 0.62],
            u_range=(0.25, 0.75),
            taper_per_ring=0.10,
        )
    )

    # (d) Crisp 3D metallic buckle frame on the outer side of the Mary Jane strap!
    outer_sgn = side_sign  # +X on Left foot, -X on Right foot
    b_ctr = Vector((
        p_ft.x + outer_sgn * 0.0425 * s * k_sh,
        p_ft.y - 0.048 * s * k_sh,
        0.056 * s * k_sh,
    ))
    b_pts = [
        b_ctr + Vector((0.0, -0.008 * s * k_sh, -0.005 * s * k_sh)),
        b_ctr + Vector((0.0, 0.008 * s * k_sh, -0.005 * s * k_sh)),
        b_ctr + Vector((0.0, 0.008 * s * k_sh, 0.005 * s * k_sh)),
        b_ctr + Vector((0.0, -0.008 * s * k_sh, 0.005 * s * k_sh)),
        b_ctr + Vector((0.0, -0.008 * s * k_sh, -0.005 * s * k_sh)),
    ]
    objs.append(
        _build_tube_along_curve(
            f"{stem}_MJBuckle",
            b_pts,
            [(0.0022 * s * k_sh, 0.0020 * s * k_sh)] * len(b_pts),
            6,
            zone,
            (0.31 if outer_sgn < 0 else 0.69, 0.69),
            (0.02, 0.02),
            col,
            mat,
            bone_names,
            weight_fn,
            taper_val=0.30,
            cap_ends=False,
        )
    )
    return objs


# =============================================================================
# 2. SCULPTED SUEDE DERBY LOAFERS (Smart-Casual / Casual Shirt Style)
# =============================================================================

def build_derby_loafer(
    stem: str,
    side: str,
    p_ft: Vector,
    s: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    k_sh: float = 1.05,
) -> list[bpy.types.Object]:
    """Sculpted Derby loafer with Goodyear welt, block heel, moc-toe ridge, split quarters & 3D laces."""
    side_sign = 1.0 if side == "Left" else -1.0
    n_u = 32
    objs: list[bpy.types.Object] = []

    # (a) Sculpted leather outsole + sleek Goodyear welt overhang + distinct block heel
    objs.append(
        _build_sculpted_sole(
            f"{stem}_Sole",
            p_ft,
            s,
            k_sh,
            side_sign,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            rx_fore=0.051,
            rx_heel=0.045,
            ry_f=0.152,
            ry_b=0.054,
            sole_h=0.017,
            heel_h=0.026,
            arch_lift=0.008,
            toe_spring=0.005,
            v_sole_top=0.25,
            n_u=n_u,
        )
    )

    # (b) Sculpted Derby upper with crisp horizontal toe box, moc-toe apron ridge & clean ankle-cut collar!
    upper_stations = [
        (0.00, 0.96, 0.96, 0.96, 0.27, 0.0),
        (0.24, 0.98, 0.97, 0.97, 0.36, 0.0),
        (0.50, 0.95, 0.88, 0.96, 0.48, 0.0),
        (0.72, 0.90, 0.72, 0.93, 0.64, 0.0),
        (0.88, 0.87, 0.56, 0.90, 0.80, 0.0),
        (1.00, 0.85, 0.47, 0.88, 0.91, 0.0),
        (1.00, 0.81, 0.43, 0.84, 0.96, 0.50),
        (0.76, 0.79, 0.41, 0.82, 0.97, 1.0),
    ]
    rings: list[list[Vector]] = []
    vs: list[float] = []
    tapers: list[float] = []
    for f_h, sx, syf, syb, v_uv, tp in upper_stations:
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / n_u
            ca = math.cos(az)
            is_heel = _sstep(-0.08, -0.42, ca)
            z_base = (0.016 + 0.010 * is_heel) * s * k_sh
            # Ankle-cut collar: dips neatly under the ankle bone on the sides, rises at tongue & heel!
            z_heel = 0.082 * s * k_sh
            z_side = 0.068 * s * k_sh
            z_front = 0.088 * s * k_sh
            if ca >= 0.0:
                z_top = z_side + (z_front - z_side) * _sstep(0.45, 0.92, ca)
            else:
                z_top = z_side + (z_heel - z_side) * _sstep(-0.15, -0.78, ca)

            dx, dy = _foot_ring_xy(
                az,
                0.051 * sx * s * k_sh,
                0.045 * sx * s * k_sh,
                0.150 * syf * s * k_sh,
                0.053 * syb * s * k_sh,
                side_sign,
                arch_pinch=0.12,
                toe_squareness=0.14,
            )
            z_cur = z_base + (z_top - z_base) * f_h
            # Subtle 3D raised moc-toe apron ridge at f_h ~ 0.50 across the forefoot!
            if 0.42 <= f_h <= 0.58 and ca > 0.25:
                moc = math.exp(-((f_h - 0.50) / 0.08) ** 2) * _sstep(0.25, 0.55, ca)
                z_cur += 0.0028 * s * k_sh * moc
            ring.append(Vector((p_ft.x + dx, p_ft.y + dy, z_cur)))
        rings.append(ring)
        vs.append(v_uv)
        tapers.append(tp)

    objs.append(
        _build_loft(
            f"{stem}_Upper",
            rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=True,
            v_coords=vs,
            taper_per_ring=tapers,
            crease_rings={5},
        )
    )

    # (c) 3D Derby quarter lace flaps flanking the instep + 3D horizontal dress laces!
    for sgn in (-1.0, 1.0):
        flap_rings = []
        for iv, (zf, yf, wf) in enumerate([
            (0.056 * s * k_sh, -0.098 * s * k_sh, 0.022 * s * k_sh),
            (0.068 * s * k_sh, -0.082 * s * k_sh, 0.024 * s * k_sh),
            (0.080 * s * k_sh, -0.064 * s * k_sh, 0.023 * s * k_sh),
            (0.087 * s * k_sh, -0.052 * s * k_sh, 0.018 * s * k_sh),
        ]):
            # 4 points sweeping from medial edge out along quarter side
            r_pts = []
            for iu in range(5):
                tu = iu / 4.0
                x_f = p_ft.x + sgn * (0.011 * s * k_sh + wf * tu)
                y_f = p_ft.y + yf + 0.026 * s * k_sh * (tu ** 1.3)
                z_f = zf - 0.010 * s * k_sh * (tu ** 1.2)
                r_pts.append(Vector((x_f, y_f, z_f)))
            flap_rings.append(r_pts)
        objs.append(
            _build_loft(
                f"{stem}_DerbyFlap_{'L' if sgn > 0 else 'R'}",
                flap_rings,
                zone,
                col,
                mat,
                bone_names,
                weight_fn,
                closed_u=False,
                v_coords=[0.56, 0.66, 0.78, 0.86],
                u_range=(0.56, 0.74) if sgn > 0 else (0.26, 0.44),
                taper_per_ring=0.15,
                flip_normals=(sgn < 0),
            )
        )

    vamp_pts = [
        (0.062 * s * k_sh, -0.092 * s * k_sh, 0.014 * s * k_sh),
        (0.072 * s * k_sh, -0.077 * s * k_sh, 0.015 * s * k_sh),
        (0.082 * s * k_sh, -0.062 * s * k_sh, 0.016 * s * k_sh),
    ]
    objs.extend(
        _build_3d_eyelets_and_laces(
            stem,
            p_ft,
            s,
            k_sh,
            vamp_pts,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            lace_uv=(0.50, 0.73),
            eyelet_uv=(0.41, 0.73),
            add_bow=False,
            cord_radius=0.0024,
        )
    )
    return objs


# =============================================================================
# 3. SCULPTED ANKLE BOOTS (Trail Outdoor Boot / Honey-Wheat Work Boot)
# =============================================================================

def build_lace_ankle_boot(
    stem: str,
    side: str,
    p_ft: Vector,
    s: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    k_sh: float = 1.04,
    shaft_top_z: float = 0.142,
    lug_depth: float = 0.0042,
    add_bow: bool = True,
    add_toe_bumper: bool = True,
    padded_collar: bool = True,
    lace_uv: tuple[float, float] = (0.50, 0.66),
    eyelet_uv: tuple[float, float] = (0.39, 0.66),
    collar_v_range: tuple[float, float] = (0.85, 0.96),
    p_kn: Vector | None = None,
) -> list[bpy.types.Object]:
    """Sculpted outdoor/work ankle boot with lugged arch sole, crisp instep break, 3D tongue,
    flared eyestay flaps, 3D criss-cross laces + bow, brass eyelets, and rolled padded collar cuff!"""
    side_sign = 1.0 if side == "Left" else -1.0
    n_u = 32
    objs: list[bpy.types.Object] = []

    # (a) Chunky lugged outsole + carved arch waist + distinct block heel + welt shelf!
    objs.append(
        _build_sculpted_sole(
            f"{stem}_Sole",
            p_ft,
            s,
            k_sh,
            side_sign,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            rx_fore=0.056,
            rx_heel=0.048,
            ry_f=0.158,
            ry_b=0.056,
            sole_h=0.024,
            heel_h=0.032,
            arch_lift=0.009,
            toe_spring=0.007,
            lug_depth=lug_depth,
            lug_count=16,
            v_sole_top=0.25,
            n_u=n_u,
        )
    )

    # (b) Sculpted Boot Upper + Crisp Horizontal-to-Vertical Instep Break + Upright Ankle Shaft!
    # Notice how ry_f stays FULL across the rounded toe box (z = 0.023 -> 0.056), then breaks
    # cleanly inward at the instep crease (z = 0.072) into a fitted vertical ankle shaft (z = 0.088 -> shaft_top_z)
    # that sits cleanly OUTSIDE tucked pants/socks (Layering: Pants -> Shoe)!
    sh_mid = 0.072 + (shaft_top_z - 0.072) * 0.45
    sh_collar_bot = shaft_top_z - 0.020
    top_r = (0.047, 0.048, 0.054, 0.049) if padded_collar else (0.044, 0.045, 0.050, 0.046)
    boot_levels = [
        # (z_l, rx_f, rx_h, ry_f, ry_b, v_uv, taper)
        (0.023, 0.053, 0.046, 0.152, 0.054, 0.26, 0.0),   # 0: tucked cleanly on welt shelf
        (0.036, 0.054, 0.047, 0.152, 0.054, 0.34, 0.0),   # 1: bulbous toe dome wall
        (0.050, 0.051, 0.046, 0.136, 0.053, 0.42, 0.0),   # 2: upper toe dome curve
        (0.062, 0.048, 0.045, 0.106, 0.051, 0.50, 0.0),   # 3: vamp curve back to instep
        (0.074, 0.046, 0.045, 0.074, 0.049, 0.59, 0.0),   # 4: CRISP INSTEP CREASE!
        (0.090, 0.045 if padded_collar else 0.043, 0.046 if padded_collar else 0.044, 0.056 if padded_collar else 0.052, 0.048 if padded_collar else 0.046, 0.69, 0.0),
        (sh_mid, 0.046 if padded_collar else 0.043, 0.047 if padded_collar else 0.044, 0.054 if padded_collar else 0.051, 0.048 if padded_collar else 0.046, 0.77, 0.0),
        (sh_collar_bot, 0.046 if padded_collar else 0.043, 0.047 if padded_collar else 0.044, 0.054 if padded_collar else 0.050, 0.048 if padded_collar else 0.046, 0.84, 0.0),
        (shaft_top_z - 0.008, top_r[0], top_r[1], top_r[2], top_r[3], 0.93, 0.0),
        (shaft_top_z, top_r[0] - 0.0025, top_r[1] - 0.0025, top_r[2] - 0.0025, top_r[3] - 0.0025, 0.98, 0.25),
        (shaft_top_z - 0.026, top_r[0] - 0.0045, top_r[1] - 0.0045, top_r[2] - 0.0050, top_r[3] - 0.0045, 0.99, 1.0),
    ]
    rings = []
    vs = []
    tapers = []
    for z_l, rxf, rxh, ryf, ryb, v_uv, tp in boot_levels:
        ring = []
        cx_z, cy_z = _shaft_center_xy(z_l * s * k_sh, p_ft, p_kn, s, k_sh)
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / n_u
            ca = math.cos(az)
            is_heel = _sstep(-0.08, -0.42, ca)
            z_cur = z_l * s * k_sh
            if z_l <= 0.025:
                z_cur += 0.007 * s * k_sh * is_heel
            # Subtle heel counter curve and slight forward dip at Achilles notch on top collar
            if z_l >= sh_collar_bot:
                z_cur -= 0.006 * s * k_sh * _sstep(-0.35, -0.95, ca)
            dx, dy = _foot_ring_xy(
                az,
                rxf * s * k_sh,
                rxh * s * k_sh,
                ryf * s * k_sh,
                ryb * s * k_sh,
                side_sign,
                arch_pinch=0.10 if z_l < 0.070 else 0.02,
                toe_squareness=0.22 if z_l < 0.060 else 0.03,
            )
            ring.append(Vector((cx_z + dx, cy_z + dy, z_cur)))
        rings.append(ring)
        vs.append(v_uv)
        tapers.append(tp)

    objs.append(
        _build_loft(
            f"{stem}_BootBody",
            rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=True,
            v_coords=vs,
            taper_per_ring=tapers,
            crease_rings={4, 7},
        )
    )

    # (c) Optional 3D Raised Rubber Toe Bumper Cap (gives real stepped silhouette like Study in Bloom!)
    if add_toe_bumper:
        bumper_rings = []
        n_b = 15
        for z_b, r_m, v_b in [
            (0.023, 1.028, 0.26),
            (0.034, 1.035, 0.32),
            (0.044, 1.018, 0.38),
            (0.048, 0.990, 0.40),
        ]:
            ring = []
            for iu in range(n_b):
                az = -0.38 * math.pi + 0.76 * math.pi * (iu / (n_b - 1))
                dx, dy = _foot_ring_xy(
                    az,
                    0.054 * r_m * s * k_sh,
                    0.046 * r_m * s * k_sh,
                    0.153 * r_m * s * k_sh,
                    0.054 * r_m * s * k_sh,
                    side_sign,
                    arch_pinch=0.08,
                    toe_squareness=0.22,
                )
                ring.append(Vector((p_ft.x + dx, p_ft.y + dy, z_b * s * k_sh)))
            bumper_rings.append(ring)
        objs.append(
            _build_loft(
                f"{stem}_ToeBumper",
                bumper_rings,
                zone,
                col,
                mat,
                bone_names,
                weight_fn,
                closed_u=False,
                v_coords=[0.26, 0.32, 0.38, 0.40],
                u_range=(0.31, 0.69),
                taper_per_ring=0.0,
            )
        )

    # (d) Proud 3D Thick Tongue (tracks shaft center & stays cleanly in front of tucked pants!)
    t_top_z = (shaft_top_z + 0.010) if padded_collar else (shaft_top_z + 0.004)
    t_top_y = -0.062 if padded_collar else -0.056
    t_rings = []
    for iv, (zt, yt, wt, th) in enumerate([
        (0.058, -0.106, 0.022, 0.005),
        (0.076, -0.075, 0.022, 0.006),
        (0.094, -0.060, 0.022, 0.005),
        (min(shaft_top_z - 0.014, t_top_z - 0.008), -0.057 if padded_collar else -0.053, 0.022, 0.005),
        (t_top_z, t_top_y, 0.020, 0.004),
    ]):
        cx_t, cy_t = _shaft_center_xy(zt * s * k_sh, p_ft, p_kn, s, k_sh)
        ring = []
        for iu in range(9):
            tu = -1.0 + 2.0 * (iu / 8.0)
            xt = cx_t + tu * wt * s * k_sh
            y_cur = cy_t + (yt + 0.007 * (tu * tu) - th) * s * k_sh
            z_cur = zt * s * k_sh + (0.004 * (1.0 - tu * tu) * s * k_sh if iv == 4 else 0.0)
            ring.append(Vector((xt, y_cur, z_cur)))
        t_rings.append(ring)
    objs.append(
        _build_loft(
            f"{stem}_Tongue",
            t_rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=False,
            v_coords=[0.48, 0.58, 0.70, 0.82, 0.90],
            u_range=(0.43, 0.57),
            taper_per_ring=0.05,
        )
    )

    # (e) 3D Split Flared Eyestay Flaps framing the tongue & carrying the eyelets!
    for sgn in (-1.0, 1.0):
        fl_rings = []
        for zf, yf, flare in [
            (0.062, -0.098, 0.001),
            (0.080, -0.072, 0.002),
            (0.102, -0.059, 0.003),
            (shaft_top_z - 0.016, -0.058, 0.006),
        ]:
            cx_f, cy_f = _shaft_center_xy(zf * s * k_sh, p_ft, p_kn, s, k_sh)
            ring = []
            for iu in range(5):
                tu = iu / 4.0
                xf = cx_f + sgn * (0.018 + 0.027 * tu + flare * (1.0 - tu)) * s * k_sh
                y_cur = cy_f + (yf - 0.004 * (1.0 - tu) + 0.024 * (tu ** 1.3)) * s * k_sh
                z_cur = (zf - 0.006 * tu) * s * k_sh
                ring.append(Vector((xf, y_cur, z_cur)))
            fl_rings.append(ring)
        objs.append(
            _build_loft(
                f"{stem}_Eyestay_{'L' if sgn > 0 else 'R'}",
                fl_rings,
                zone,
                col,
                mat,
                bone_names,
                weight_fn,
                closed_u=False,
                v_coords=[0.50, 0.62, 0.74, 0.83],
                u_range=(0.56, 0.72) if sgn > 0 else (0.28, 0.44),
                taper_per_ring=0.08,
                flip_normals=(sgn < 0),
            )
        )

    # (f) Thick Rolled 3D Padded Ankle Collar Cuff wrapping cleanly around the boot top!
    if padded_collar:
        col_rings = []
        n_c = 26
        z_c_mid = (shaft_top_z - 0.010) * s * k_sh
        r_tube = 0.0095 * s * k_sh
        v_c0, v_c1 = collar_v_range
        cx_c, cy_c = _shaft_center_xy(z_c_mid, p_ft, p_kn, s, k_sh)
        # Wrap around back and sides, opening cleanly at the front tongue (`az` in [-pi..-0.24pi] U [0.24pi..pi])
        for iv in range(7):
            ang_p = -0.5 * math.pi + math.pi * (iv / 6.0)
            r_out = math.cos(ang_p) * r_tube
            z_off = math.sin(ang_p) * r_tube * 1.15
            ring = []
            for iu in range(n_c):
                # Sweep from right-front (+0.26*pi) around back (pi/-pi) to left-front (-0.26*pi)
                az = 0.26 * math.pi + (1.48 * math.pi) * (iu / (n_c - 1))
                ca = math.cos(az)
                dx, dy = _foot_ring_xy(
                    az,
                    top_r[0] * s * k_sh + r_out,
                    top_r[1] * s * k_sh + r_out,
                    top_r[2] * s * k_sh + r_out,
                    top_r[3] * s * k_sh + r_out,
                    side_sign,
                    arch_pinch=0.02,
                    toe_squareness=0.02,
                )
                z_dip = -0.006 * s * k_sh * _sstep(-0.35, -0.95, ca)
                ring.append(Vector((cx_c + dx, cy_c + dy, z_c_mid + z_off + z_dip)))
            col_rings.append(ring)
        objs.append(
            _build_loft(
                f"{stem}_PaddedCollar",
                col_rings,
                zone,
                col,
                mat,
                bone_names,
                weight_fn,
                closed_u=False,
                v_coords=[v_c0 + (v_c1 - v_c0) * (i / 6.0) for i in range(7)],
                u_range=(0.04, 0.96),
                taper_per_ring=[0.35, 0.0, 0.0, 0.0, 0.0, 0.0, 0.55],
            )
        )

    # (g) Real 3D Criss-Cross Shoelaces, Brass Eyelets & Optional Tied Bow!
    cx_l, cy_l = _shaft_center_xy(0.096 * s * k_sh, p_ft, p_kn, s, k_sh)
    p_lace_ref = Vector((cx_l, cy_l, p_ft.z))
    if padded_collar:
        vamp_pts = [
            (0.064 * s * k_sh, -0.098 * s * k_sh, 0.017 * s * k_sh),
            (0.079 * s * k_sh, -0.076 * s * k_sh, 0.018 * s * k_sh),
            (0.096 * s * k_sh, -0.063 * s * k_sh, 0.019 * s * k_sh),
            (min(shaft_top_z - 0.024, 0.114) * s * k_sh, -0.061 * s * k_sh, 0.020 * s * k_sh),
        ]
    else:
        vamp_pts = [
            (0.062 * s * k_sh, -0.100 * s * k_sh, 0.017 * s * k_sh),
            (0.076 * s * k_sh, -0.078 * s * k_sh, 0.018 * s * k_sh),
            (0.092 * s * k_sh, -0.063 * s * k_sh, 0.018 * s * k_sh),
        ]
    objs.extend(
        _build_3d_eyelets_and_laces(
            stem,
            p_lace_ref,
            s,
            k_sh,
            vamp_pts,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            lace_uv=lace_uv,
            eyelet_uv=eyelet_uv,
            add_bow=add_bow,
            cord_radius=0.0031,
        )
    )
    return objs


# =============================================================================
# 4. SCULPTED CHELSEA ANKLE BOOTS (Street Vest / Trench / Urban Commuter Style)
# =============================================================================

def build_chelsea_boot(
    stem: str,
    side: str,
    p_ft: Vector,
    s: float,
    zone: tuple[tuple[float, float], tuple[float, float]],
    col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector], dict[str, float]],
    *,
    k_sh: float = 1.03,
    shaft_top_z: float = 0.132,
    p_kn: Vector | None = None,
) -> list[bpy.types.Object]:
    """Sculpted Chelsea boot with lugged platform sole, welt rim, instep break, 3D gore frames & pull-tab.
    Sits cleanly ON TOP OF tucked trousers (Layering: Pants -> Shoe)."""
    side_sign = 1.0 if side == "Left" else -1.0
    n_u = 32
    objs: list[bpy.types.Object] = []

    # (a) Chunky lugged Chelsea platform sole + carved arch + distinct heel block + welt shelf!
    objs.append(
        _build_sculpted_sole(
            f"{stem}_Sole",
            p_ft,
            s,
            k_sh,
            side_sign,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            rx_fore=0.054,
            rx_heel=0.047,
            ry_f=0.156,
            ry_b=0.055,
            sole_h=0.023,
            heel_h=0.032,
            arch_lift=0.009,
            toe_spring=0.006,
            lug_depth=0.0038,
            lug_count=16,
            v_sole_top=0.27,
            n_u=n_u,
        )
    )

    # (b) Sleek Sculpted Chelsea Vamp -> Crisp Instep Break -> Upright Mid-Ankle Shaft (sits ON TOP of tucked trousers!)
    sh_mid = 0.076 + (shaft_top_z - 0.076) * 0.50
    ch_levels = [
        (0.022, 0.051, 0.045, 0.150, 0.053, 0.28, 0.0),
        (0.035, 0.052, 0.046, 0.148, 0.053, 0.36, 0.0),
        (0.048, 0.049, 0.045, 0.130, 0.051, 0.46, 0.0),
        (0.062, 0.046, 0.045, 0.096, 0.049, 0.58, 0.0),
        (0.076, 0.045, 0.045, 0.066, 0.047, 0.70, 0.0),
        (sh_mid, 0.045, 0.046, 0.052, 0.046, 0.84, 0.0),
        (shaft_top_z, 0.045, 0.046, 0.050, 0.046, 0.96, 0.0),
        (shaft_top_z - 0.024, 0.0415, 0.0425, 0.0465, 0.0425, 0.98, 1.0),
    ]
    rings = []
    vs = []
    tapers = []
    for z_l, rxf, rxh, ryf, ryb, v_uv, tp in ch_levels:
        cx_z, cy_z = _shaft_center_xy(z_l * s * k_sh, p_ft, p_kn, s, k_sh)
        ring = []
        for iu in range(n_u):
            az = -math.pi + (2.0 * math.pi * iu) / n_u
            ca = math.cos(az)
            is_heel = _sstep(-0.08, -0.42, ca)
            z_cur = z_l * s * k_sh + (0.007 * s * k_sh * is_heel if z_l <= 0.024 else 0.0)
            dx, dy = _foot_ring_xy(
                az,
                rxf * s * k_sh,
                rxh * s * k_sh,
                ryf * s * k_sh,
                ryb * s * k_sh,
                side_sign,
                arch_pinch=0.12 if z_l < 0.065 else 0.02,
                toe_squareness=0.14 if z_l < 0.055 else 0.02,
            )
            # Subtle 3D recessed channel on the elastic side-gore panels (az near ±pi/2, z > 0.058)!
            if z_l >= 0.058 and z_l <= shaft_top_z - 0.006 and tp < 0.5:
                gore_bell = math.exp(-((abs(az) - 0.50 * math.pi) / 0.24) ** 2)
                dx *= 1.0 - 0.045 * gore_bell
            ring.append(Vector((cx_z + dx, cy_z + dy, z_cur)))
        rings.append(ring)
        vs.append(v_uv)
        tapers.append(tp)

    objs.append(
        _build_loft(
            f"{stem}_ChelseaBody",
            rings,
            zone,
            col,
            mat,
            bone_names,
            weight_fn,
            closed_u=True,
            v_coords=vs,
            taper_per_ring=tapers,
            crease_rings={4, 6},
        )
    )

    # (c) Crisp 3D U-shaped Leather Gore Border Piping framing both elastic side gussets!
    gore_top_z = shaft_top_z - 0.010
    cx_gt, cy_gt = _shaft_center_xy(gore_top_z * s * k_sh, p_ft, p_kn, s, k_sh)
    cx_gm, cy_gm = _shaft_center_xy(0.070 * s * k_sh, p_ft, p_kn, s, k_sh)
    cx_gb, cy_gb = _shaft_center_xy(0.058 * s * k_sh, p_ft, p_kn, s, k_sh)
    for sgn in (-1.0, 1.0):
        g_pts = [
            Vector((cx_gt + sgn * 0.0445 * s * k_sh, cy_gt - 0.015 * s * k_sh, gore_top_z * s * k_sh)),
            Vector((cx_gm + sgn * 0.0445 * s * k_sh, cy_gm - 0.015 * s * k_sh, 0.070 * s * k_sh)),
            Vector((cx_gb + sgn * 0.0450 * s * k_sh, cy_gb + 0.000 * s * k_sh, 0.058 * s * k_sh)),
            Vector((cx_gm + sgn * 0.0445 * s * k_sh, cy_gm + 0.015 * s * k_sh, 0.070 * s * k_sh)),
            Vector((cx_gt + sgn * 0.0445 * s * k_sh, cy_gt + 0.015 * s * k_sh, gore_top_z * s * k_sh)),
        ]
        objs.append(
            _build_tube_along_curve(
                f"{stem}_GoreRim_{'L' if sgn > 0 else 'R'}",
                g_pts,
                [(0.0018 * s * k_sh, 0.0018 * s * k_sh)] * len(g_pts),
                6,
                zone,
                (0.08, 0.36),
                (0.02, 0.02),
                col,
                mat,
                bone_names,
                weight_fn,
                taper_val=0.35,
                cap_ends=True,
            )
        )

    # (d) 3D Rear Heel Pull-Tab Loop cleanly on the outer back rim of the Chelsea collar!
    cx_pt, cy_pt = _shaft_center_xy(shaft_top_z * s * k_sh, p_ft, p_kn, s, k_sh)
    pt_pts = [
        Vector((cx_pt, cy_pt + 0.0475 * s * k_sh, (shaft_top_z - 0.012) * s * k_sh)),
        Vector((cx_pt, cy_pt + 0.0525 * s * k_sh, (shaft_top_z + 0.001) * s * k_sh)),
        Vector((cx_pt, cy_pt + 0.0505 * s * k_sh, (shaft_top_z + 0.006) * s * k_sh)),
        Vector((cx_pt, cy_pt + 0.0465 * s * k_sh, (shaft_top_z - 0.002) * s * k_sh)),
    ]
    objs.append(
        _build_tube_along_curve(
            f"{stem}_PullTab",
            pt_pts,
            [(0.0065 * s * k_sh, 0.0020 * s * k_sh)] * len(pt_pts),
            6,
            zone,
            (0.02, 0.82),
            (0.02, 0.04),
            col,
            mat,
            bone_names,
            weight_fn,
            taper_val=0.20,
            cap_ends=True,
        )
    )
    return objs


def assert_zero_shoe_bottoms_overlap(
    outfit_col: bpy.types.Collection,
    stem: str,
) -> dict[str, int]:
    """Verify zero BVH triangle overlaps between sculpted footwear and pants/socks/bare legs.

    Enforces the layering rule: Skin -> Socks -> Pants -> Shoe (strictly outside/on top).
    Raises RuntimeError if any conflict is detected.
    """
    from mathutils.bvhtree import BVHTree

    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    shoes = [
        o for o in outfit_col.objects
        if o.type == "MESH" and any(k in o.name for k in ("Shoe", "Boot", "Loafer", "Sneaker"))
    ]
    bottoms = [
        o for o in outfit_col.objects
        if o.type == "MESH"
        and any(k in o.name for k in ("Bottoms", "Trouser", "Pant", "Jean", "Chino", "Jogger", "Sock", "BareLeg"))
        and o not in shoes
    ]
    shoe_trees = [(so, BVHTree.FromObject(so, deps)) for so in shoes]
    conflicts: dict[str, int] = {}
    for bo in bottoms:
        bt = BVHTree.FromObject(bo, deps)
        for so, st in shoe_trees:
            ov = bt.overlap(st)
            if ov:
                conflicts[f"{bo.name} x {so.name}"] = len(ov)
    if conflicts:
        raise RuntimeError(f"{stem}: shoe/bottoms layering conflicts detected: {conflicts}")
    return {"checkedShoes": len(shoes), "checkedBottoms": len(bottoms), "conflicts": 0}
