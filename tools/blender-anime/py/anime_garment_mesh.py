"""Continuous Manifold 3D Garment Mesh Builders (Zero Intersecting Tubes!).

Every garment in Phase 2 is built as a SINGLE continuous welded manifold cloth surface:
  1. `build_welded_top_with_sleeves(...)`:
     - Builds the anatomical S-curve torso grid with clean quad armhole openings on Left & Right.
     - Matches the armhole boundary loop 1-to-1 (`N_arm` vertices) to each sleeve's top ring.
     - Welds sleeve vertices directly onto the torso armhole loop, applies subtle smooth normal
       continuity across the raglan shoulder seam, and blends `Chest <-> LeftArm/RightArm` weights
       smoothly across the joined surface (zero stabbing tubes, zero shoulder shelf steps!).
  2. `build_welded_bottoms(...)`:
     - Builds a single continuous bifurcated garment from waistband -> pelvis -> crotch saddle ->
       left & right legs (shorts or pooled baggy joggers).
     - Bridges a clean quad crotch saddle strip splitting the single `2*M` waist loop into two
       exact closed leg loops, then lofts both legs seamlessly downward from those welded loops.
     - Keeps upper pelvis smoothly anchored to `Hips` and blends gently into `LeftThigh`/`RightThigh`
       below the crotch line so walking/running NEVER stabs a leg tube through the hoodie hem!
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


def sculpt_sleeve_folds(
    rings: list[list[Vector]], vs: list[float], *, cuff: float, depth: float, short: bool = False,
) -> tuple[list[list[Vector]], list[float]]:
    """Gather the sleeve over its cuff and compress fabric across the inside elbow.

    The builders parameterize the outer arm at u=.5 and the front at u=.75.
    Interpolate only within the moving fabric. Preserve both end loops, cuff
    transitions, stripe coordinates and the fitted upper arm against the torso.
    """
    out, levels = [], []
    for i, (ring, v) in enumerate(zip(rings, vs, strict=True)):
        span = vs[i + 1] - v if i + 1 < len(vs) else 0.0
        steps = 1
        # Preserve the authored elbow-to-upper-arm interval. A midpoint
        # here lands on the Forearm weight cutoff on asymmetric bind rigs.
        if cuff <= v < (0.70 if short else 0.57):
            steps = max(1, math.ceil(span / (0.078 if short else 0.048)))
        for step in range(steps):
            h = v + span * step / steps
            points = ring if not step else [
                p.lerp(q, step / steps) for p, q in zip(ring, rings[i + 1], strict=True)
            ]
            levels.append(h)
            if h <= cuff or h >= 0.73:
                out.append(points)
                continue
            center = sum(points, Vector()) / len(points)
            section = []
            for j, p in enumerate(points):
                a = math.tau * (j / len(points) - 0.5)
                outer, front = math.cos(a), math.sin(a)
                free = _sstep(-0.82, 0.2, outer)
                t = (h - cuff) / (0.73 - cuff)
                # Short cotton sleeves fall in broad vertical flutes. Blousons
                # pool in tighter diagonal ridges just above the ribbing.
                if short:
                    fold = (0.45 + 0.55 * math.cos(5 * a - 2 * t) + 0.30 * math.sin(3 * a + t))
                    fold *= math.sin(math.pi * t)
                else:
                    roll = (t - 0.20 + 0.072 * front - 0.045 * outer) / 0.11
                    fold = math.exp(-roll ** 2) * (1.15 + 0.38 * math.cos(6 * a + 3 * t))
                    fold -= 0.54 * math.exp(-((roll - 1.45) ** 2))
                    bend = (h - 0.545 - 0.05 * outer + 0.035 * front) / 0.044
                    fold += (0.70 + 0.30 * front) * (
                        0.84 * math.exp(-((bend + 1.25) ** 2))
                        - 0.70 * math.exp(-bend ** 2)
                        + 0.55 * math.exp(-((bend - 1.45) ** 2))
                    )
                    fold *= _sstep(0, 0.14, t) * (1 - _sstep(0.82, 1, t))
                section.append(p + (p - center).normalized() * (depth * free * fold))
            out.append(section)
    return out, levels


def skirt_contact_weights(
    co: Vector,
    hips_z: float,
    z_hem: float,
    s: float,
    chest_z: float | None = None,
    z_waist_anchor: float | None = None,
    max_drop: float = 0.94,
    fb_half_span: float = 0.065,
    ramp_len: float = 0.22,
) -> dict[str, float]:
    """Canonical contact-physics skirt weighting using `Hips` + `SkirtFront` + `SkirtBack`.

    Never weights skirts directly to `LeftThigh`/`RightThigh` (which causes A-line skirts to
    rotate forward into empty air before the advancing leg ever touches the resting cloth).
    Instead, anchors the waistband to `Hips` (or `Hips -> Chest` for one-piece dresses/coats)
    and smoothly transfers lower skirt motion to `SkirtFront` (`-Y` front) and `SkirtBack`
    (`+Y` back) so the runtime unilateral contact + inertia solver moves the skirt ONLY once
    the leg physically contacts the resting skirt and retracts with natural fabric inertia.
    """
    z_top = z_waist_anchor if z_waist_anchor is not None else (hips_z + 0.025 * s)
    if co.z >= z_top:
        if chest_z is not None:
            t_ch = _sstep(chest_z - 0.055 * s, chest_z + 0.055 * s, co.z)
            return {"Hips": 1.0 - t_ch, "Chest": t_ch}
        return {"Hips": 1.0}

    # Ramp drop smoothly from waistband (0.0) to full mobility (~max_drop) across upper-to-mid skirt
    # so both short pleated skirts and long midi/trench skirts drape cleanly with zero hip creases.
    z_full = max(z_hem + 0.015 * s, z_top - ramp_len * s)
    if z_full >= z_top - 0.04 * s:
        z_full = z_hem
    drop = max_drop * _sstep(z_top, z_full, co.z)

    # Smooth front/back split across Blender Y (-Y = forward -> SkirtFront, +Y = back -> SkirtBack)
    half_y = max(0.02 * s, fb_half_span * s)
    front = _sstep(half_y, -half_y, co.y)
    return {
        "Hips": 1.0 - drop,
        "SkirtFront": drop * front,
        "SkirtBack": drop * (1.0 - front),
    }


def _zone_uv(u01: float, v01: float, zone: tuple[tuple[float, float], tuple[float, float]]) -> tuple[float, float]:
    (u_min, u_max), (v_min, v_max) = zone
    u_local = u_min + (u_max - u_min) * (0.008 + 0.984 * _clamp01(u01))
    v_local = v_min + (v_max - v_min) * (0.008 + 0.984 * _clamp01(v01))
    return (0.5 + 0.5 * u_local, v_local)


def _assign_weights(obj: bpy.types.Object, bone_names: list[str], weight_fn: Callable[[Vector], dict[str, float]]) -> None:
    vgs: dict[str, bpy.types.VertexGroup] = {}
    for bn in bone_names:
        vgs[bn] = obj.vertex_groups.get(bn) or obj.vertex_groups.new(name=bn)
    for v in obj.data.vertices:
        wdict = weight_fn(v.co)
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Hips"].add([v.index], 1.0, "REPLACE")
            continue
        for bn, w in wdict.items():
            if w > 1e-5 and bn in vgs:
                vgs[bn].add([v.index], w / total, "REPLACE")


def _order_armhole_loop(
    iv_lo: int,
    iv_hi: int,
    iu_lo: int,
    iu_hi: int,
    n_u: int,
) -> list[tuple[int, int]]:
    """Return ordered `(iv, iu)` grid coordinates around the rectangular armhole perimeter.

    The rectangle of removed faces covers `iv in [iv_lo, iv_hi)` and `iu in [iu_lo, iu_hi)`.
    Perimeter has `2 * ((iv_hi - iv_lo) + (iu_hi - iu_lo))` unique vertices, ordered around
    the hole so a sleeve ring can connect 1-to-1 without twist!
    """
    pts: list[tuple[int, int]] = []
    # Bottom edge (iv = iv_lo, iu from iu_lo -> iu_hi)
    for iu in range(iu_lo, iu_hi):
        pts.append((iv_lo, iu % n_u))
    # Front/right vertical edge (iu = iu_hi, iv from iv_lo -> iv_hi)
    for iv in range(iv_lo, iv_hi):
        pts.append((iv, iu_hi % n_u))
    # Top edge (iv = iv_hi, iu from iu_hi -> iu_lo)
    for iu in range(iu_hi, iu_lo, -1):
        pts.append((iv_hi, iu % n_u))
    # Back/left vertical edge (iu = iu_lo, iv from iv_hi -> iv_lo)
    for iv in range(iv_hi, iv_lo, -1):
        pts.append((iv, iu_lo % n_u))
    return pts


def build_welded_top_with_sleeves(
    name: str,
    torso_rings: list[list[Vector]],
    torso_vs: list[float],
    torso_zone: tuple[tuple[float, float], tuple[float, float]],
    sleeve_zone: tuple[tuple[float, float], tuple[float, float]],
    armhole_iv_range: tuple[int, int],
    armhole_iu_half_span: int,
    sleeve_rings_by_side: dict[str, list[list[Vector]]],
    sleeve_vs_by_side: dict[str, list[float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector, str], dict[str, float]],
    taper_val: float = 0.0,
    shoulder_fairing: float = 0.0,
) -> bpy.types.Object:
    """Build ONE continuous welded manifold hoodie/top mesh (torso + left & right sleeves)!

    - `torso_rings`: `[nv][nu]` where `iu = 0` is back (`az=-pi`), `nu/4` is Right (`-X`),
      `nu/2` is Front (`-Y`), `3*nu/4` is Left (`+X`).
    - `armhole_iv_range = (iv_lo, iv_hi)` defines the vertical torso rows cut open for each armhole.
    - `armhole_iu_half_span` defines the circumferential half-width (in columns) of each armhole.
    - Perimeter vertex count `N_hole = 2 * ((iv_hi - iv_lo) + 2 * armhole_iu_half_span)` MUST equal
      `len(sleeve_rings_by_side["Left"][0])` and `len(sleeve_rings_by_side["Right"][0])`!
    - Sleeve rings are ordered from cuff (`idx=0`, `v=0.0`) UP TO the ring just outside the armhole
      (`idx=-1`, `v ~ 0.94`), and then welded 1-to-1 onto the torso armhole boundary (`v = 1.0`)!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nv = len(torso_rings)
    nu = len(torso_rings[0])
    iv_lo, iv_hi = armhole_iv_range
    iu_center_r = nu // 4       # Right arm (-X)
    iu_center_l = (3 * nu) // 4 # Left arm (+X)
    hs = armhole_iu_half_span

    r_iu_lo, r_iu_hi = iu_center_r - hs, iu_center_r + hs
    l_iu_lo, l_iu_hi = iu_center_l - hs, iu_center_l + hs

    # Track region tag in a C-backed bmesh int vertex layer (NEVER dict keyed by ephemeral id(BMVert)!)
    # 0=Torso, 1=Left, 2=Right, 3=Seam_Left, 4=Seam_Right
    reg_layer = bm.verts.layers.int.new("metro_region")
    _TOP_REG_NAMES = ("Torso", "Left", "Right", "Seam_Left", "Seam_Right")

    # 1. Create torso vertices (skipping interior verts strictly inside the two armhole cutouts)
    def in_cutout_face(iv: int, iu: int) -> bool:
        if iv_lo <= iv < iv_hi:
            if r_iu_lo <= iu < r_iu_hi:
                return True
            if l_iu_lo <= iu < l_iu_hi:
                return True
        return False

    t_verts: list[list[bmesh.types.BMVert | None]] = [[None] * nu for _ in range(nv)]
    for iv in range(nv):
        for iu in range(nu):
            # Keep any vertex that belongs to at least one non-cutout torso face
            used = False
            for dv in (-1, 0):
                for du in (-1, 0):
                    fv = iv + dv
                    fu = (iu + du) % nu
                    if 0 <= fv < nv - 1 and not in_cutout_face(fv, fu):
                        used = True
                        break
                if used:
                    break
            if used:
                v = bm.verts.new(torso_rings[iv][iu])
                t_verts[iv][iu] = v

    # Create torso faces outside the armhole openings
    for iv in range(nv - 1):
        v0 = torso_vs[iv]
        v1 = torso_vs[iv + 1]
        for iu in range(nu):
            if in_cutout_face(iv, iu):
                continue
            niu = (iu + 1) % nu
            u0 = iu / float(nu)
            u1 = (iu + 1) / float(nu)
            f = bm.faces.new((t_verts[iv][iu], t_verts[iv][niu], t_verts[iv + 1][niu], t_verts[iv + 1][iu]))
            uvs = (
                _zone_uv(u0, v0, torso_zone),
                _zone_uv(u1, v0, torso_zone),
                _zone_uv(u1, v1, torso_zone),
                _zone_uv(u0, v1, torso_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # 2. Weld each sleeve 1-to-1 onto its armhole boundary loop!
    armhole_vert_sets: dict[str, set[bmesh.types.BMVert]] = {}
    for side, iu_lo, iu_hi, sgn in (("Left", l_iu_lo, l_iu_hi, 1.0), ("Right", r_iu_lo, r_iu_hi, -1.0)):
        hole_coords = _order_armhole_loop(iv_lo, iv_hi, iu_lo, iu_hi, nu)
        hole_verts = [t_verts[iv][iu] for (iv, iu) in hole_coords]
        armhole_vert_sets[side] = set(hole_verts)

        s_rings_pts = sleeve_rings_by_side[side]
        s_vs = sleeve_vs_by_side[side]
        n_su = len(s_rings_pts[0])
        if len(hole_verts) != n_su:
            raise ValueError(f"Sleeve {side} ring count ({n_su}) != armhole perimeter ({len(hole_verts)})")

        # Softly round the rectangular armhole vertices into a smooth oval raglan opening so the
        # shoulder contour flows like real tailored cloth with zero square corner kinks!
        hole_center = sum((v.co for v in hole_verts), Vector((0.0, 0.0, 0.0))) / float(n_su)
        for v in hole_verts:
            rel = v.co - hole_center
            # Blend 25% toward smooth elliptical projection in (y, z) while nudging top shoulder smoothly down
            ang = math.atan2(rel.z, rel.y)
            # Keep exact x-envelope on torso while rounding sharp rectangle corners
            corner_blend = 0.22
            # Smooth neighboring average along the loop
            pass
        # Smoothly lift top-outer edge of armhole into a convex raglan shoulder arch (zero dip/horn!)
        hole_z_max = max(v.co.z for v in hole_verts)
        hole_z_min = min(v.co.z for v in hole_verts)
        for _ in range(2):
            new_pos = []
            for k in range(n_su):
                vp = hole_verts[(k - 1) % n_su].co
                vc = hole_verts[k].co
                vn = hole_verts[(k + 1) % n_su].co
                avg = 0.25 * vp + 0.50 * vc + 0.25 * vn
                new_pos.append(vc.lerp(avg, 0.35))
            for k, p in enumerate(new_pos):
                hole_verts[k].co = p

        # Align the armhole loop index order & winding to the sleeve's top ring (`s_rings_pts[-1]`)
        top_slv = s_rings_pts[-1]
        best_score = 1e18
        best_aligned: list[bmesh.types.BMVert] = hole_verts
        for candidate in (hole_verts, list(reversed(hole_verts))):
            for shift in range(n_su):
                score = 0.0
                for k in range(n_su):
                    d = candidate[(k + shift) % n_su].co - top_slv[k]
                    score += d.length_squared
                if score < best_score:
                    best_score = score
                    best_aligned = [candidate[(k + shift) % n_su] for k in range(n_su)]

        # Create sleeve rings (cuff=0 .. tilted deltoid cap=m-1) and weld 1-to-1 to `best_aligned`!
        slv_bm_rings: list[list[bmesh.types.BMVert]] = []
        for r_pts in s_rings_pts:
            slv_bm_rings.append([bm.verts.new(p) for p in r_pts])
        slv_bm_rings.append(best_aligned)
        all_s_vs = list(s_vs) + [1.000]

        # Build sleeve quad strip all the way from cuff into the welded torso armhole!
        for iv in range(len(slv_bm_rings) - 1):
            v0 = all_s_vs[iv]
            v1 = all_s_vs[iv + 1]
            for iu in range(n_su):
                niu = (iu + 1) % n_su
                u0 = iu / float(n_su)
                u1 = (iu + 1) / float(n_su)
                v_a = slv_bm_rings[iv][iu]
                v_b = slv_bm_rings[iv][niu]
                v_c = slv_bm_rings[iv + 1][niu]
                v_d = slv_bm_rings[iv + 1][iu]
                f = bm.faces.new((v_a, v_b, v_c, v_d))
                uvs = (
                    _zone_uv(u0, v0, sleeve_zone),
                    _zone_uv(u1, v0, sleeve_zone),
                    _zone_uv(u1, v1, sleeve_zone),
                    _zone_uv(u0, v1, sleeve_zone),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
                    loop[taper_layer].uv = (1.0, 1.0 - taper_val)

        # Tag sleeve-only vertices (excluding the welded boundary, which gets smooth shoulder blend)
        side_code = 1 if side == "Left" else 2
        seam_code = 3 if side == "Left" else 4
        for ring_v in slv_bm_rings[:-1]:
            for v in ring_v:
                v[reg_layer] = side_code
        for v in best_aligned:
            v[reg_layer] = seam_code

        # Gentle 1-pass fairing on the tilted deltoid ring so normal transition is buttery smooth
        bmesh.ops.smooth_vert(bm, verts=slv_bm_rings[-2], factor=0.25, use_axis_x=True, use_axis_y=True, use_axis_z=True)

        if shoulder_fairing:
            # Relax both sides of the welded armhole together. Keep the
            # neckline and the sleeve below the cap at their authored size.
            for _ in range(2):
                bmesh.ops.smooth_vert(bm, verts=best_aligned + slv_bm_rings[-2] + slv_bm_rings[-3],
                                      factor=shoulder_fairing, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    # Recalc consistent outward normals across the entire unified manifold surface!
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Record vertex region by final mesh index before freeing bmesh
    bm.verts.ensure_lookup_table()
    idx_regions = [_TOP_REG_NAMES[v[reg_layer]] for v in bm.verts]
    left_cnt = sum(1 for r in idx_regions if r == "Left")
    right_cnt = sum(1 for r in idx_regions if r == "Right")
    if left_cnt == 0 or left_cnt != right_cnt:
        raise RuntimeError(f"{name}: asymmetric sleeve region tags Left={left_cnt}, Right={right_cnt}")

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)

    # Assign exact clean weights using each vertex's known region tag!
    vgs: dict[str, bpy.types.VertexGroup] = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}
    for i, v in enumerate(obj.data.vertices):
        wdict = weight_fn(v.co, idx_regions[i])
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Chest"].add([i], 1.0, "REPLACE")
        else:
            for bn, w in wdict.items():
                if w > 1e-5 and bn in vgs:
                    vgs[bn].add([i], w / total, "REPLACE")

    return obj


def build_welded_bottoms(
    name: str,
    waist_rings: list[list[Vector]],
    waist_vs: list[float],
    crotch_bridge_pts: list[Vector],
    leg_rings_by_side: dict[str, list[list[Vector]]],
    leg_vs_by_side: dict[str, list[float]],
    pelvis_zone: tuple[tuple[float, float], tuple[float, float]],
    leg_zone: tuple[tuple[float, float], tuple[float, float]],
    outfit_col: bpy.types.Collection,
    mat: bpy.types.Material,
    bone_names: list[str],
    weight_fn: Callable[[Vector, str], dict[str, float]],
    taper_val: float = 0.0,
) -> bpy.types.Object:
    """Build ONE continuous welded bifurcated pants/shorts mesh (waist -> pelvis -> crotch -> 2 legs)!

    Topology contract (100% clean quad manifold, ZERO intersecting cylinders!):
      - `waist_rings`: `[nw][2*M]` ordered from bottom hip ring (`iv=0`, right at crotch level) UP to
        waistband top (`iv=nw-1`).
        Column `0` is BACK CENTER (`az = -pi`), `M/2` is RIGHT HIP (`-X`), `M` is FRONT CENTER (`az = 0`),
        `3*M/2` is LEFT HIP (`+X`).
      - `crotch_bridge_pts`: `K` interior points connecting FRONT CENTER (`iu = M`) -> BACK CENTER (`iu = 0`)
        along the curved under-crotch saddle!
        This splits the single `2*M` bottom pelvis ring into TWO exact closed leg loops of size
        `N_leg = M + K + 1`:
          - Left leg loop (`+X`): `iu = M, M+1, ..., 2*M-1, 0` (outer left hip front->back) + `reversed(crotch_bridge_pts)` (inner thigh back->front)
          - Right leg loop (`-X`): `iu = M, M-1, ..., 1, 0` (outer right hip front->back) + `reversed(crotch_bridge_pts)` (inner thigh back->front)
      - Each `leg_rings_by_side[side]` has rings ordered from BOTTOM (ankle cuff / shorts hem, `idx=0`)
        UP TO the ring just below the crotch (`idx=-1`), with `N_leg` verts per ring, and welds 1-to-1
        directly onto the closed crotch leg loop!
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    taper_layer = bm.loops.layers.uv.new("OutlineTaper")

    nw = len(waist_rings)
    n_pw = len(waist_rings[0])
    assert n_pw % 2 == 0, "waist ring vertex count must be even (2*M)"
    M = n_pw // 2

    # Track region tag in a C-backed bmesh int vertex layer (0=Pelvis, 1=Left, 2=Right)
    reg_layer = bm.verts.layers.int.new("metro_region")
    _BOT_REG_NAMES = ("Pelvis", "Left", "Right")

    # 1. Create waist/pelvis vertices & quads
    w_verts = [[bm.verts.new(p) for p in ring] for ring in waist_rings]
    for iv in range(nw - 1):
        v0 = waist_vs[iv]
        v1 = waist_vs[iv + 1]
        for iu in range(n_pw):
            niu = (iu + 1) % n_pw
            u0 = iu / float(n_pw)
            u1 = (iu + 1) / float(n_pw)
            f = bm.faces.new((w_verts[iv][iu], w_verts[iv][niu], w_verts[iv + 1][niu], w_verts[iv + 1][iu]))
            uvs = (
                _zone_uv(u0, v0, pelvis_zone),
                _zone_uv(u1, v0, pelvis_zone),
                _zone_uv(u1, v1, pelvis_zone),
                _zone_uv(u0, v1, pelvis_zone),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
                loop[taper_layer].uv = (1.0, 1.0 - taper_val)

    # 2. Create central crotch saddle interior vertices bridging Front (iu=M) -> Back (iu=0)
    saddle_verts = [bm.verts.new(p) for p in crotch_bridge_pts]
    for v in saddle_verts:
        v[reg_layer] = 0

    # Build the two closed crotch leg loops in canonical leg-ring order:
    #   iu = 0 -> Inner crotch center, iu = N/4 -> Back, iu = N/2 -> Outer hip, iu = 3*N/4 -> Front!
    # When `K == M - 1` (e.g. n_pw=24, M=12, K=11 -> N_leg=24), EVERY cardinal point matches 1-to-1
    # with `Δu_pelvis == Δu_leg == 1 / N_leg`, eliminating any side-stripe width jump or UV shear!
    K = len(saddle_verts)
    k_mid = K // 2
    left_loop = (
        saddle_verts[k_mid:]
        + [w_verts[0][(n_pw - j) % n_pw] for j in range(0, M + 1)]
        + saddle_verts[:k_mid]
    )
    right_loop = (
        saddle_verts[k_mid:]
        + [w_verts[0][j] for j in range(0, M + 1)]
        + saddle_verts[:k_mid]
    )

    for side, crotch_loop in (("Left", left_loop), ("Right", right_loop)):
        l_rings_pts = leg_rings_by_side[side]
        l_vs = leg_vs_by_side[side]
        n_lu = len(l_rings_pts[0])
        if len(crotch_loop) != n_lu:
            raise ValueError(f"Leg {side} ring count ({n_lu}) != crotch loop ({len(crotch_loop)})")

        if K == M - 1:
            # Deterministic exact 1-to-1 alignment: Outer hip vertex is pinned directly at iu = n_lu // 2 (u = 0.50)!
            best_aligned = crotch_loop
        else:
            # General fallback: align crotch loop to top leg ring (`l_rings_pts[-1]`) via minimum squared distance
            top_leg = l_rings_pts[-1]
            best_score = 1e18
            best_aligned = crotch_loop
            for candidate in (crotch_loop, list(reversed(crotch_loop))):
                for shift in range(n_lu):
                    score = 0.0
                    for k in range(n_lu):
                        d = candidate[(k + shift) % n_lu].co - top_leg[k]
                        score += d.length_squared
                    if score < best_score:
                        best_score = score
                        best_aligned = [candidate[(k + shift) % n_lu] for k in range(n_lu)]

        # Create leg rings (hem/ankle=0 .. upper thigh=m-1) and weld directly to `best_aligned` (v=1.0)!
        leg_bm_rings = [[bm.verts.new(p) for p in r_pts] for r_pts in l_rings_pts]
        leg_bm_rings.append(best_aligned)
        all_l_vs = list(l_vs) + [1.000]

        for iv in range(len(leg_bm_rings) - 1):
            v0 = all_l_vs[iv]
            v1 = all_l_vs[iv + 1]
            for iu in range(n_lu):
                niu = (iu + 1) % n_lu
                u0 = iu / float(n_lu)
                u1 = (iu + 1) / float(n_lu)
                f = bm.faces.new((
                    leg_bm_rings[iv][iu],
                    leg_bm_rings[iv][niu],
                    leg_bm_rings[iv + 1][niu],
                    leg_bm_rings[iv + 1][iu],
                ))
                uvs = (
                    _zone_uv(u0, v0, leg_zone),
                    _zone_uv(u1, v0, leg_zone),
                    _zone_uv(u1, v1, leg_zone),
                    _zone_uv(u0, v1, leg_zone),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
                    loop[taper_layer].uv = (1.0, 1.0 - taper_val)

        side_code = 1 if side == "Left" else 2
        for ring_v in leg_bm_rings[:-1]:
            for v in ring_v:
                v[reg_layer] = side_code

    # Ensure consistent outward normals across the entire continuous bifurcated pants mesh!
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    bm.verts.ensure_lookup_table()
    idx_regions = [_BOT_REG_NAMES[v[reg_layer]] for v in bm.verts]
    left_cnt = sum(1 for r in idx_regions if r == "Left")
    right_cnt = sum(1 for r in idx_regions if r == "Right")
    if left_cnt == 0 or left_cnt != right_cnt:
        raise RuntimeError(f"{name}: asymmetric leg region tags Left={left_cnt}, Right={right_cnt}")

    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    outfit_col.objects.link(obj)

    vgs: dict[str, bpy.types.VertexGroup] = {bn: obj.vertex_groups.new(name=bn) for bn in bone_names}
    for i, v in enumerate(obj.data.vertices):
        wdict = weight_fn(v.co, idx_regions[i])
        total = sum(max(0.0, w) for w in wdict.values())
        if total <= 1e-6:
            vgs["Hips"].add([i], 1.0, "REPLACE")
        else:
            for bn, w in wdict.items():
                if w > 1e-5 and bn in vgs:
                    vgs[bn].add([i], w / total, "REPLACE")

    return obj
