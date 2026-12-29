"""Animation-safe global visibility hidden-face culler for Blender 5.3 train models.

Removes ONLY permanently invisible static opaque faces using a two-stage visibility proof:
  Stage 1 — Dense global raycast visibility sweep (~1.8M–2.2M rays) from:
            * Full exterior 360-degree sphere + close-ups (flanks, ends, roof, underframe, bogies)
            * Dense interior passenger cabin walk grid (all 6 cubemap directions along the aisle)
            * Driver cab interior grid (driver eye, console close-ups, footwell, side windows)
            * Doorway threshold & pocket inspection views (with ALL doors & crew doors removed!)
            * Cutaway roof-off overhead views (with roof/ceiling excluded as occluders!)
  Stage 2 — Sub-pixel exterior escape guard: any unhit face whose centroid or inset corners
            have an unobstructed outward hemisphere ray escaping the car's bounding box is kept.

Animation & contract safety:
  - Movable/animated objects (passenger doors, crew doors, wheels, axles, wipers, pantograph,
    gangways) and glass materials are NEVER culled and NEVER act as occluders.
  - Roof/ceiling shells are excluded during the cutaway visibility pass so interior faces
    revealed by Train Studio roof-cutaway or Station cutaway are never culled.
  - Runtime-bound materials and walkthrough-contract meshes remain untouched.
"""

import argparse
import math
import os
import sys
import time
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    CABIN_FLOOR_Z,
    DOOR_NAME_RE,
    EXPORT_COLLECTIONS,
    STOCK_SPECS,
    canonical_doorways,
    emit_json,
    parse_script_args,
)

GLASS_MATS = {"glass", "trainGlass", "cabPanelGlass"}

PROTECTED_MATS = {
    "glass", "trainGlass", "cabPanelGlass", "lineLivery", "bCabAccent",
    "trainMark", "chongqingTrainMark", "nanjingTrainMark",
    "headlight", "taillight",
    "driverCabDisplay", "cabinRouteArtwork", "cabinTvArtwork",
    "cabinGangwayArtwork", "cabinNetworkMap", "cabinDoorDecals",
    "cabSwitchLegends", "cabPrint", "floor.hardwood", "floor.softwood",
}

PROTECTED_NAME_SUBSTRS = (
    "crew-door", "wheel", "axle", "livery", "mark", "headlight", "taillight", "lamp",
    "display-screen", "route-display", "tv-screen", "network-map-screen", "gangway-display-screen",
    "label", "stripe", "artwork", "wiper", "door-guides", "cabin-ceiling", "metro-underfloor",
    "car-side-skin", "d-car-sill", "d-car-lower-skin", "car-end-bulkhead",
    "d-driver-cab-partition", "overhead-handrail", "d-transverse-seat", "d-cab-shell",
    "cab-shell", "metro-d-undertray", "metro-d-sidewall-finishes", "bumper-grille",
    "driver-cab-seat", "intercar-gangway", "pantograph", "car-roof", "cabin-roof",
    "cabin-wall-lining", "window-seal",
)

# Animated/rotating/transparent parts NEVER occlude static geometry.
MOVABLE_NON_OCCLUDER_SUBSTRS = (
    "crew-door", "wheel", "axle", "wiper", "pantograph", "intercar-gangway",
)

ROOF_CUTAWAY_SUBSTRS = (
    "car-roof", "cabin-roof", "cabin-ceiling", "roof-well", "roof-plain",
)


def is_protected_from_cull(col_name, obj_name):
    if col_name in ("DoorsPlus", "DoorsMinus"):
        return True
    if DOOR_NAME_RE.search(obj_name):
        return True
    lo = obj_name.lower()
    return any(k in lo for k in PROTECTED_NAME_SUBSTRS)


def is_static_occluder(col_name, obj_name, exclude_roof=False):
    if col_name in ("DoorsPlus", "DoorsMinus"):
        return False
    if DOOR_NAME_RE.search(obj_name):
        return False
    lo = obj_name.lower()
    if any(k in lo for k in MOVABLE_NON_OCCLUDER_SUBSTRS):
        return False
    if exclude_roof and any(k in lo for k in ROOF_CUTAWAY_SUBSTRS):
        return False
    return True


def _camera_basis(eye, target, up):
    fwd = np.array(target, dtype=np.float64) - np.array(eye, dtype=np.float64)
    fwd /= max(np.linalg.norm(fwd), 1e-12)
    up_v = np.array(up, dtype=np.float64)
    right = np.cross(fwd, up_v)
    if np.linalg.norm(right) < 1e-5:
        right = np.cross(fwd, np.array([1.0, 0.0, 0.0]))
    right /= max(np.linalg.norm(right), 1e-12)
    true_up = np.cross(right, fwd)
    return np.array(eye, dtype=np.float64), fwd, right, true_up


def _cast_persp(bvh, visible_mask, eye, target, up, w, h, fov_deg=75.0, max_dist=35.0):
    eye_np, fwd, right, tup = _camera_basis(eye, target, up)
    tan_v = math.tan(math.radians(fov_deg) * 0.5)
    tan_u = tan_v * (w / float(h))
    eye_v = Vector((float(eye_np[0]), float(eye_np[1]), float(eye_np[2])))
    us = (np.arange(w, dtype=np.float64) + 0.5) / w - 0.5
    vs = 0.5 - (np.arange(h, dtype=np.float64) + 0.5) / h
    rc = bvh.ray_cast
    for v_norm in vs:
        row_dir = fwd + (v_norm * 2.0 * tan_v) * tup
        for u_norm in us:
            d = row_dir + (u_norm * 2.0 * tan_u) * right
            inv_l = 1.0 / math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2])
            _loc, _hn, tidx, _hd = rc(eye_v, Vector((d[0] * inv_l, d[1] * inv_l, d[2] * inv_l)), max_dist)
            if tidx is not None:
                visible_mask[tidx] = True


def _cast_ortho(bvh, visible_mask, eye, target, up, w, h, span_u, span_v, max_dist=30.0):
    eye_np, fwd, right, tup = _camera_basis(eye, target, up)
    d_vec = Vector((float(fwd[0]), float(fwd[1]), float(fwd[2])))
    us = ((np.arange(w, dtype=np.float64) + 0.5) / w - 0.5) * span_u
    vs = (0.5 - (np.arange(h, dtype=np.float64) + 0.5) / h) * span_v
    rc = bvh.ray_cast
    for v_off in vs:
        row_base = eye_np + v_off * tup
        for u_off in us:
            o = row_base + u_off * right
            _loc, _hn, tidx, _hd = rc(Vector((float(o[0]), float(o[1]), float(o[2]))), d_vec, max_dist)
            if tidx is not None:
                visible_mask[tidx] = True


def _cast_cubemap(bvh, visible_mask, eye, res=56, max_dist=25.0):
    ex, ey, ez = eye
    faces = (
        ((ex + 1, ey, ez), (0, 0, 1)),
        ((ex - 1, ey, ez), (0, 0, 1)),
        ((ex, ey + 1, ez), (0, 0, 1)),
        ((ex, ey - 1, ez), (0, 0, 1)),
        ((ex, ey, ez + 1), (0, 1, 0)),
        ((ex, ey, ez - 1), (0, -1, 0)),
    )
    for tgt, up in faces:
        _cast_persp(bvh, visible_mask, eye, tgt, up, res, res, fov_deg=94.0, max_dist=max_dist)


def build_combined_scene_bvh(objs, exclude_roof=False):
    """Build BVHTree of all static opaque triangles with mapping back to (obj_idx, poly_idx)."""
    verts_list = []
    tris_list = []
    tri_to_obj_poly = []  # list of (obj_idx, poly_idx)
    v_off = 0

    for oi, (col_name, obj) in enumerate(objs):
        if not is_static_occluder(col_name, obj.name, exclude_roof=exclude_roof):
            continue
        m = obj.data
        if not m or len(m.polygons) == 0:
            continue
        m.calc_loop_triangles()
        wm = obj.matrix_world
        mats = [mat.name if mat else "" for mat in m.materials]
        verts = np.array([wm @ v.co for v in m.vertices], dtype=np.float32)

        op_tris = []
        op_map = []
        for lt in m.loop_triangles:
            mname = mats[lt.material_index] if 0 <= lt.material_index < len(mats) else ""
            if mname in GLASS_MATS:
                continue
            op_tris.append((lt.vertices[0] + v_off, lt.vertices[1] + v_off, lt.vertices[2] + v_off))
            op_map.append((oi, lt.polygon_index))

        if op_tris:
            verts_list.append(verts)
            tris_list.append(np.array(op_tris, dtype=np.int32))
            tri_to_obj_poly.extend(op_map)
            v_off += len(verts)

    if not verts_list:
        return None, [], None, None
    V = np.vstack(verts_list)
    T = np.vstack(tris_list)
    bvh = BVHTree.FromPolygons(V.tolist(), T.tolist())
    return bvh, tri_to_obj_poly, V.min(axis=0), V.max(axis=0)


def _hemisphere_dirs(n_dirs=14):
    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = []
    for k in range(n_dirs):
        z = (k + 0.5) / n_dirs
        r = math.sqrt(max(0.0, 1.0 - z * z))
        th = golden * k
        dirs.append((r * math.cos(th), r * math.sin(th), z))
    return np.array(dirs, dtype=np.float32)


def run_visibility_sweep(bvh, tri_count, kind, stock, lamp, bmin, bmax, seat_box, console_box, roof_off=False):
    vis = np.zeros(tri_count, dtype=np.bool_)
    cx, cy, cz = 0.5 * (bmin + bmax)
    sx, sy, sz = np.maximum(bmax - bmin, 0.5)

    if roof_off:
        # Overhead & oblique cutaway views looking down into open cabin & cab
        _cast_ortho(bvh, vis, (cx, 0.0, bmax[2] + 6.0), (cx, 0.0, cz), (0, 1, 0), 256, 72, sx + 0.6, sy + 0.6, 15.0)
        for dy in (-3.5, 3.5):
            _cast_ortho(bvh, vis, (cx, dy, bmax[2] + 5.0), (cx, 0.0, 1.4), (0, 0, 1), 220, 72, sx + 0.8, sy + 2.0, 18.0)
        for dx in (-4.0, 4.0):
            _cast_persp(bvh, vis, (cx + dx, 3.5, 5.5), (cx, 0.0, 1.4), (0, 0, 1), 128, 96, 65.0, 25.0)
            _cast_persp(bvh, vis, (cx + dx, -3.5, 5.5), (cx, 0.0, 1.4), (0, 0, 1), 128, 96, 65.0, 25.0)
        return vis

    # --- 1. Full Exterior Orthographic Coverage (6 faces + 12 oblique angles) ---
    _cast_ortho(bvh, vis, (cx, bmax[1] + 5.0, cz), (cx, 0, cz), (0, 0, 1), 320, 88, sx + 0.6, sz + 0.6, 14.0)
    _cast_ortho(bvh, vis, (cx, bmin[1] - 5.0, cz), (cx, 0, cz), (0, 0, 1), 320, 88, sx + 0.6, sz + 0.6, 14.0)
    _cast_ortho(bvh, vis, (bmax[0] + 5.0, 0, cz), (cx, 0, cz), (0, 0, 1), 128, 128, sy + 0.6, sz + 0.6, sx + 8.0)
    _cast_ortho(bvh, vis, (bmin[0] - 5.0, 0, cz), (cx, 0, cz), (0, 0, 1), 128, 128, sy + 0.6, sz + 0.6, sx + 8.0)
    _cast_ortho(bvh, vis, (cx, 0, bmax[2] + 5.0), (cx, 0, cz), (0, 1, 0), 320, 88, sx + 0.6, sy + 0.6, 14.0)
    _cast_ortho(bvh, vis, (cx, 0, bmin[2] - 5.0), (cx, 0, cz), (0, -1, 0), 320, 88, sx + 0.6, sy + 0.6, 14.0)

    # Oblique exterior ortho passes (catch recessed louvers, underframe sides, roof edges, bevels, bogies)
    for y_sign in (-1.0, 1.0):
        for z_off in (-2.4, 2.8):
            _cast_ortho(bvh, vis, (cx, y_sign * (bmax[1] + 4.5), cz + z_off), (cx, 0, cz), (0, 0, 1),
                        240, 72, sx + 1.0, sz + 1.6, 18.0)
        for x_ang in (-5.5, 5.5):
            _cast_ortho(bvh, vis, (cx + x_ang, y_sign * (bmax[1] + 5.0), cz + 0.4), (cx, 0, cz), (0, 0, 1),
                        220, 72, sx + 2.5, sz + 1.0, 22.0)

    if kind in ("cab", "mid") and stock in STOCK_SPECS:
        spec = STOCK_SPECS[stock]
        half_w = spec["width"] * 0.5
        body_half = (spec["length"] - 0.25) * 0.5
        nose_sign = -1.0 if lamp == "tail" else 1.0
        nose_x = bmax[0] if nose_sign > 0 else bmin[0]

        # --- 2. Exterior close-ups: nose/ends, bogies, underframe, every doorway ---
        for y_s in (-1.0, 1.0):
            for z_h in (0.35, 1.6, 2.9):
                _cast_persp(bvh, vis, (nose_x + nose_sign * 3.8, y_s * 3.2, z_h),
                            (nose_x - nose_sign * 2.0, 0.0, 1.4), (0, 0, 1), 96, 80, 58.0, 20.0)
            # Low trackside sweep along the entire underframe & bogies
            for bx in np.linspace(-body_half + 1.5, body_half - 1.5, 7):
                _cast_persp(bvh, vis, (float(bx), y_s * (half_w + 2.0), 0.35),
                            (float(bx), 0.0, 0.25), (0, 0, 1), 80, 56, 68.0, 10.0)
                # Looking up from under track toward underframe/bogies
                _cast_persp(bvh, vis, (float(bx), y_s * 1.1, -0.95),
                            (float(bx), 0.0, 0.45), (0, 0, 1), 72, 56, 78.0, 8.0)

        # Every doorway threshold from outside AND inside (with doors removed -> exposes all pockets/tracks/portals!)
        doorways = canonical_doorways(stock, kind)
        flip_x = -1.0 if (kind == "cab" and lamp == "tail" and stock == "D") else 1.0
        for cx_d, _dw, _single in doorways:
            dx = flip_x * cx_d
            for y_s in (-1.0, 1.0):
                # Platform eye-level + angled left/right into doorway jambs
                _cast_persp(bvh, vis, (dx, y_s * (half_w + 1.9), 1.65), (dx, y_s * (half_w - 0.3), 1.60), (0, 0, 1), 80, 80, 62.0, 8.0)
                for ang_dx in (-0.85, 0.85):
                    _cast_persp(bvh, vis, (dx + ang_dx, y_s * (half_w + 1.2), 1.55), (dx, y_s * (half_w - 0.15), 1.55), (0, 0, 1), 64, 64, 65.0, 7.0)
                # Looking up into doorway operator soffit / indicators
                _cast_persp(bvh, vis, (dx, y_s * (half_w - 0.55), 1.50), (dx, y_s * (half_w - 0.10), 2.65), (0, 0, 1), 64, 64, 72.0, 5.0)

        # --- 3. Dense Passenger Cabin Interior Walk Grid (6-face cubemaps) ---
        # Stay safely inside passenger cabin bounds (respect Type D cab bulkhead at +-4.10m)
        if kind == "cab" and stock == "D":
            x_lo, x_hi = (-body_half + 0.6, 3.7) if nose_sign > 0 else (-3.7, body_half - 0.6)
        else:
            x_lo, x_hi = -body_half + 0.6, body_half - 0.6

        # Center aisle cubemaps every ~1.8 m at two heights + offset left/right near seats
        xs_aisle = np.linspace(x_lo, x_hi, 11)
        for ax in xs_aisle:
            _cast_cubemap(bvh, vis, (float(ax), 0.0, 1.65), res=52, max_dist=25.0)
        for ax in np.linspace(x_lo + 0.5, x_hi - 0.5, 6):
            _cast_cubemap(bvh, vis, (float(ax), 0.0, 0.95), res=44, max_dist=18.0)
            _cast_cubemap(bvh, vis, (float(ax), 0.0, 2.35), res=44, max_dist=18.0)
            for ay in (-0.55, 0.55):
                _cast_cubemap(bvh, vis, (float(ax), ay, 1.45), res=44, max_dist=15.0)

        # --- 4. Driver Cab Interior Grid (all around driver seat, console, footwell, crew doors) ---
        if kind == "cab" and seat_box and console_box:
            smin, smax = seat_box
            cmin, cmax = console_box
            scx, scy = 0.5 * (smin[0] + smax[0]), 0.5 * (smin[1] + smax[1])
            ccx, ccy, ccz = 0.5 * (cmin[0] + cmax[0]), 0.5 * (cmin[1] + cmax[1]), 0.5 * (cmin[2] + cmax[2])
            cab_pts = [
                (scx + nose_sign * 0.10, scy, smax[2] + 0.76),           # driver eye
                (scx + nose_sign * 0.28, scy, smax[2] + 0.68),           # leaning forward over console
                (scx + nose_sign * 0.15, scy + 0.35, smax[2] + 0.70),    # right shoulder
                (scx + nose_sign * 0.15, scy - 0.35, smax[2] + 0.70),    # left shoulder
                (scx - nose_sign * 0.15, 0.0, smax[2] + 0.95),           # standing behind seat
                (scx + nose_sign * 0.25, scy, smax[2] + 0.10),           # low knee-well / pedals
            ]
            for cp in cab_pts:
                _cast_cubemap(bvh, vis, cp, res=56, max_dist=8.0)
            # High-res focused passes on console & micro-controls from slightly varied angles
            for dy in (-0.28, 0.0, 0.28):
                for dz in (0.55, 0.80):
                    _cast_persp(bvh, vis,
                                (scx + nose_sign * 0.12, scy + dy, smax[2] + dz),
                                (ccx + nose_sign * 0.35, ccy, ccz + 0.05),
                                (0, 0, 1), 96, 80, 74.0, 6.0)
            # High-res focused passes on rear bulkhead cabinets (both flanks, upper/mid/lower)
            seam_x = 4.10 if stock == "D" else spec["length"] * 0.5 + spec["cab_extension"] - spec.get("cab_length", 2.0)
            wall_x = nose_sign * (seam_x + 0.08)
            for ty in (-0.85, 0.0, 0.85):
                for tz in (1.15, 1.75, 2.22):
                    for dy in (-0.25, 0.25):
                        _cast_persp(bvh, vis,
                                    (wall_x + nose_sign * 0.95, ty + dy, tz),
                                    (wall_x, ty, tz),
                                    (0, 0, 1), 96, 80, 72.0, 4.0)
            # Type D cab vestibule between bulkhead (4.10m) and driver seat
            if stock == "D":
                _cast_cubemap(bvh, vis, (nose_sign * 4.75, 0.0, 1.75), res=52, max_dist=8.0)
                _cast_cubemap(bvh, vis, (nose_sign * 5.60, 0.0, 2.00), res=52, max_dist=8.0)
    else:
        # Gangway, roof, pantograph: 12 surrounding perspective views
        span = float(max(sx, sy, sz, 0.5))
        for ang in np.linspace(0, 2 * math.pi, 12, endpoint=False):
            for z_off in (-span * 0.4, span * 0.5):
                eye = (cx + span * 1.8 * math.cos(ang), cy + span * 1.8 * math.sin(ang), cz + z_off)
                _cast_persp(bvh, vis, eye, (cx, cy, cz), (0, 0, 1), 96, 96, 52.0, span * 6.0)

    return vis


def cull_hidden_in_scene(dry_run=False):
    t0 = time.perf_counter()
    scene = bpy.context.scene
    slug = str(scene.get("metro_train_slug", ""))
    kind = str(scene.get("metro_train_kind", "cab"))
    stock = str(scene.get("metro_train_stock", "")) or None
    lamp = str(scene.get("metro_train_lamp", "")) or None

    objs = []
    seen = set()
    for col_name in EXPORT_COLLECTIONS:
        col = bpy.data.collections.get(col_name)
        if not col:
            continue
        for o in col.all_objects:
            if o.type == "MESH" and o.name not in seen and not (o.hide_viewport and o.hide_render):
                seen.add(o.name)
                objs.append((col_name, o))

    # Locate seat & console boxes for driver cab grid
    def find_box(substr):
        pts = []
        for _cn, o in objs:
            if substr in o.name:
                wm = o.matrix_world
                for c in o.bound_box:
                    pts.append(wm @ Vector(c))
        if not pts:
            return None
        arr = np.array(pts, dtype=np.float64)
        return (arr.min(axis=0).tolist(), arr.max(axis=0).tolist())

    seat_box = find_box("driver-cab-seat")
    console_box = find_box("driver-cab-console")

    # Build main static opaque BVH (doors, crew doors, wheels, glass excluded)
    bvh_main, map_main, bmin, bmax = build_combined_scene_bvh(objs, exclude_roof=False)
    if bvh_main is None:
        return {"ok": True, "slug": slug, "before_tris": 0, "after_tris": 0, "removed_tris": 0}

    # Stage 1A: Full multi-view visibility sweep (roof on, all doors/wheels/glass removed)
    vis_main = run_visibility_sweep(
        bvh_main, len(map_main), kind, stock, lamp, bmin, bmax, seat_box, console_box, roof_off=False
    )
    visible_polys = set()
    for tidx in np.flatnonzero(vis_main):
        visible_polys.add(map_main[int(tidx)])

    # Stage 1B: Cutaway roof-off overhead sweep (roof/ceiling excluded as occluders)
    if kind in ("cab", "mid"):
        bvh_cut, map_cut, _, _ = build_combined_scene_bvh(objs, exclude_roof=True)
        if bvh_cut is not None:
            vis_cut = run_visibility_sweep(
                bvh_cut, len(map_cut), kind, stock, lamp, bmin, bmax, seat_box, console_box, roof_off=True
            )
            for tidx in np.flatnonzero(vis_cut):
                visible_polys.add(map_cut[int(tidx)])

    t_sweep = time.perf_counter() - t0

    # Stage 2: For any polygon NOT hit by Stage 1, verify no outward hemisphere ray escapes to exterior air!
    dirs_hemi = _hemisphere_dirs(14)
    before_tris = 0
    after_tris = 0
    removed_by_obj = []
    escape_saved = 0

    for oi, (col_name, obj) in enumerate(objs):
        mesh = obj.data
        poly_tris = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        before_tris += poly_tris

        if is_protected_from_cull(col_name, obj.name) or len(mesh.polygons) == 0 or mesh.users > 1:
            after_tris += poly_tris
            continue

        mats = [mat.name if mat else "" for mat in mesh.materials]
        wm = obj.matrix_world
        nmat = wm.to_3x3().inverted_safe().transposed()

        # Quick check: any unhit polygons on this object?
        cand_poly_indices = [
            pi for pi, p in enumerate(mesh.polygons)
            if (oi, pi) not in visible_polys
            and (mats[p.material_index] if 0 <= p.material_index < len(mats) else "") not in PROTECTED_MATS
        ]
        if not cand_poly_indices:
            after_tris += poly_tris
            continue

        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.faces.ensure_lookup_table()
        bm.normal_update()

        dead_faces = []
        rc_main = bvh_main.ray_cast
        for pi in cand_poly_indices:
            f = bm.faces[pi]
            if len(f.verts) < 3:
                continue
            wverts = [wm @ v.co for v in f.verts]
            cent = sum(wverts, Vector((0.0, 0.0, 0.0))) / float(len(wverts))
            wn = nmat @ f.normal
            if wn.length < 1e-8:
                continue
            wn.normalize()

            # Sub-pixel visibility escape check (exterior AND interior):
            # Keep the face if ANY outward hemisphere ray from centroid or inset corners either:
            #   (a) escapes completely to open exterior sky/air (hi is None), OR
            #   (b) travels across open interior/recess air (> 0.04 m) to hit a front-facing surface (wd.dot(hn) < -0.05).
            # Only faces unhit by Stage 1 AND completely trapped within <= 4 cm / inside back-facing solids are culled.
            up = Vector((0.0, 0.0, 1.0)) if abs(wn.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            tv = up.cross(wn)
            tv.normalize()
            bv = wn.cross(tv)
            wdirs = [tv * float(d[0]) + bv * float(d[1]) + wn * float(d[2]) for d in dirs_hemi]
            eps_n = wn * 0.0005

            def ray_escapes(orig, rdir):
                _loc, hn, hi, hd = rc_main(orig, rdir, 30.0)
                if hi is None:
                    return True
                if hd > 0.04 and rdir.dot(hn) < -0.05:
                    return True
                return False

            escaped = False
            sample_pts = [cent] + [v * 0.88 + cent * 0.12 for v in wverts]
            for pt in sample_pts:
                orig = pt + eps_n
                if ray_escapes(orig, wn):
                    escaped = True
                    break
                for wd in wdirs:
                    if ray_escapes(orig, wd):
                        escaped = True
                        break
                if escaped:
                    break
            if escaped:
                escape_saved += 1
                continue
            dead_faces.append(f)

        if dead_faces and len(dead_faces) < len(bm.faces):
            removed_tris = sum(max(1, len(f.verts) - 2) for f in dead_faces)
            if not dry_run:
                bmesh.ops.delete(bm, geom=dead_faces, context="FACES")
                loose_v = [v for v in bm.verts if not v.link_faces]
                if loose_v:
                    bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
                bm.to_mesh(mesh)
                mesh.update()
            removed_by_obj.append((removed_tris, poly_tris, col_name, obj.name))
            after_tris += poly_tris - removed_tris
        else:
            after_tris += poly_tris

        bm.free()

    removed_by_obj.sort(reverse=True)
    removed_total = before_tris - after_tris
    return {
        "ok": True,
        "slug": slug,
        "before_tris": before_tris,
        "after_tris": after_tris,
        "removed_tris": removed_total,
        "reduction_pct": round((removed_total / before_tris) * 100.0, 2) if before_tris else 0.0,
        "visible_polys_hit": len(visible_polys),
        "escape_saved_polys": escape_saved,
        "sweep_s": round(t_sweep, 2),
        "elapsed_s": round(time.perf_counter() - t0, 2),
        "dry_run": dry_run,
        "top_removed": [
            {"obj": n, "col": c, "removed": r, "before": b, "pct": round(r / max(b, 1) * 100.0, 1)}
            for r, b, c, n in removed_by_obj[:15]
        ],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", default="")
    parser.add_argument("--out-blend", default="")
    parser.add_argument("--save", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(parse_script_args())

    if args.blend:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(args.blend))

    res = cull_hidden_in_scene(dry_run=args.dry_run)

    if not args.dry_run:
        if args.out_blend:
            os.makedirs(os.path.dirname(os.path.abspath(args.out_blend)), exist_ok=True)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.out_blend), compress=True)
            res["saved_to"] = os.path.abspath(args.out_blend)
        elif args.save:
            bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath, compress=True)
            res["saved_to"] = bpy.data.filepath

    emit_json(res)


if __name__ == "__main__":
    main()
