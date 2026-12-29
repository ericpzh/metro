"""Deterministic CPU BVHTree shape & visual-geometry regression checker for Blender 5.3 train GLBs.

Evaluates exported train GLBs in canonical upright Z-up train coordinates (+X lead nose, +Y +bank, +Z up)
without GPU/driver variance. Covers:
  Layer 1 — Multi-view deterministic raycast (Silhouette IoU, depth error, signed interpolated shading-normal
            error, material-ID match) across exterior, underframe/bogie, interior aisle, driver cab POV,
            glazing, doors-closed, doors-open (animated t=1.0), and doors-removed (pocket/track inspection).
  Layer 2 — 3D candidate->reference surface deviation via BVHTree.find_nearest with per-node culprit reporting.
  Diagnostics — Pure-Python PNG 3-panel diff strips (Ref | Cand | Error heat-map) when views fail or requested.
"""

import argparse
import json
import math
import os
import re
import struct
import sys
import time
import zlib
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (
    CABIN_FLOOR_Z,
    DOOR_NAME_RE,
    STOCK_SPECS,
    canonical_doorways,
    emit_json,
    parse_script_args,
)

GLASS_MATS = {"glass", "trainGlass"}

# Threshold profiles
PROFILES = {
    # Zero-visible-change culling (e.g. removing permanently occluded internal faces).
    "strict": {
        "min_iou": 0.9990,
        "max_depth_bad_pct": 0.15,
        "depth_tol_mm": 3.0,
        "max_normal_bad_pct": 0.25,
        "normal_tol_deg": 10.0,
        "min_mat_match_pct": 99.6,
        "max_cand_to_ref_p99_mm": 0.5,
        "max_cand_to_ref_max_mm": 2.0,
    },
    # Silhouette- & shading-preserving geometry optimization (tessellation reduction, simplification).
    "optimize": {
        "min_iou": 0.9940,
        "max_depth_bad_pct": 0.80,
        "depth_tol_mm": 5.0,
        "max_normal_bad_pct": 1.50,
        "normal_tol_deg": 15.0,
        "min_mat_match_pct": 98.5,
        "max_cand_to_ref_p99_mm": 4.0,
        "max_cand_to_ref_max_mm": 15.0,
    },
    # Balanced LOD vs High
    "balanced": {
        "min_iou": 0.9850,
        "max_depth_bad_pct": 3.50,
        "depth_tol_mm": 8.0,
        "max_normal_bad_pct": 4.00,
        "normal_tol_deg": 20.0,
        "min_mat_match_pct": 94.0,
        "max_cand_to_ref_p99_mm": 5.0,
        "max_cand_to_ref_max_mm": 25.0,
    },
    # Low LOD vs High
    "low": {
        "min_iou": 0.9700,
        "max_depth_bad_pct": 8.00,
        "depth_tol_mm": 15.0,
        "max_normal_bad_pct": 8.00,
        "normal_tol_deg": 25.0,
        "min_mat_match_pct": 88.0,
        "max_cand_to_ref_p99_mm": 15.0,
        "max_cand_to_ref_max_mm": 65.0,
    },
    # Exterior-preserving Balanced LOD vs untouched High baseline (strict on outer silhouette/shell/doors)
    "exterior_balanced": {
        "views_only": (
            "ext_side_plus", "ext_side_minus", "ext_front", "ext_rear",
            "ext_top", "ext_glass_side", "ext_three_quarter", "ext_cab_front",
            "ext_doorway_closed",
        ),
        "min_iou": 0.9900,
        "max_depth_bad_pct": 4.00,
        "depth_tol_mm": 8.0,
        "max_normal_bad_pct": 3.50,
        "normal_tol_deg": 18.0,
        "min_mat_match_pct": 95.0,
        "max_cand_to_ref_p99_mm": 8.0,
        "max_cand_to_ref_max_mm": 45.0,
    },
    # Exterior-preserving Low LOD vs untouched High baseline (strict on outer silhouette/shell/doors)
    "exterior_low": {
        "views_only": (
            "ext_side_plus", "ext_side_minus", "ext_front", "ext_rear",
            "ext_top", "ext_glass_side", "ext_three_quarter", "ext_cab_front",
            "ext_doorway_closed",
        ),
        "min_iou": 0.9850,
        "max_depth_bad_pct": 6.50,
        "depth_tol_mm": 12.0,
        "max_normal_bad_pct": 5.50,
        "normal_tol_deg": 22.0,
        "min_mat_match_pct": 92.0,
        "max_cand_to_ref_p99_mm": 15.0,
        "max_cand_to_ref_max_mm": 85.0,
    },
}


def _read_accessor(doc, data, bin_off, acc_idx):
    acc = doc["accessors"][acc_idx]
    bv = doc["bufferViews"][acc["bufferView"]]
    off = bin_off + bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    ctype = acc["componentType"]
    dtype_map = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    comp_map = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    dt = dtype_map[ctype]
    ncomp = comp_map[acc["type"]]
    count = acc["count"]
    itemsize = np.dtype(dt).itemsize
    stride = bv.get("byteStride")
    if stride and stride != itemsize * ncomp:
        raw = np.frombuffer(data, dtype=np.uint8, count=stride * count, offset=off).reshape(count, stride)
        arr = np.frombuffer(np.ascontiguousarray(raw[:, :itemsize * ncomp]).tobytes(), dtype=dt).reshape(count, ncomp)
    else:
        arr = np.frombuffer(data, dtype=dt, count=count * ncomp, offset=off)
        if ncomp > 1:
            arr = arr.reshape(count, ncomp)
    return arr


def _node_local_matrix(node, override_translation=None):
    if "matrix" in node and override_translation is None:
        m = node["matrix"]
        return Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed()
    t = override_translation if override_translation is not None else node.get("translation", [0.0, 0.0, 0.0])
    r_xyzw = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
    s = node.get("scale", [1.0, 1.0, 1.0])
    return (
        Matrix.Translation(t)
        @ Quaternion((r_xyzw[3], r_xyzw[0], r_xyzw[1], r_xyzw[2])).to_matrix().to_4x4()
        @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    )


def _extract_open_door_translations(doc, data, bin_off):
    """Read final (t=1.0) door leaf translations from OpenPlus/OpenMinus animations."""
    open_tr = {}
    for anim in doc.get("animations", []):
        if anim.get("name") not in ("OpenPlus", "OpenMinus"):
            continue
        for ch in anim.get("channels", []):
            if ch.get("target", {}).get("path") != "translation":
                continue
            node_idx = ch["target"]["node"]
            sampler = anim["samplers"][ch["sampler"]]
            out_arr = _read_accessor(doc, data, bin_off, sampler["output"])
            if len(out_arr) > 0:
                open_tr[node_idx] = [float(out_arr[-1][0]), float(out_arr[-1][1]), float(out_arr[-1][2])]
    return open_tr


def load_glb_geometry(path):
    """Parse GLB into canonical upright Z-up triangle buffers for closed, open, and no-doors states."""
    with open(path, "rb") as f:
        data = f.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen + 8

    nodes = doc.get("nodes", [])
    parents = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parents[c] = i

    # Detect Unity -90 deg X wrapper rotation on scene root and normalize back to upright Z-up.
    root_fix = Matrix.Identity(4)
    scene_nodes = doc.get("scenes", [{}])[doc.get("scene", 0)].get("nodes", [])
    if scene_nodes:
        r0 = nodes[scene_nodes[0]].get("rotation")
        if r0 and abs(r0[0] + math.sqrt(0.5)) < 1e-3 and abs(r0[3] - math.sqrt(0.5)) < 1e-3:
            root_fix = Matrix.Rotation(math.pi * 0.5, 4, "X")

    open_translations = _extract_open_door_translations(doc, data, bin_off)

    def build_world_mats(overrides):
        cache = {}
        def get(idx):
            if idx in cache:
                return cache[idx]
            m = _node_local_matrix(nodes[idx], overrides.get(idx))
            if idx in parents:
                m = get(parents[idx]) @ m
            else:
                m = root_fix @ m
            cache[idx] = m
            return m
        return {i: get(i) for i in range(len(nodes))}

    wm_closed = build_world_mats({})
    wm_open = build_world_mats(open_translations) if open_translations else wm_closed

    def assemble(wm_map, exclude_glass=False, exclude_doors=False):
        v_list, vn_list, t_list = [], [], []
        mat_names, node_names = [], []
        v_off = 0
        for ni, n in enumerate(nodes):
            if "mesh" not in n:
                continue
            nname = n.get("name", f"node_{ni}")
            # Check if node or parent is a movable door / crew door
            is_door = bool(DOOR_NAME_RE.search(nname)) or nname.startswith("metro-crew-door-")
            if not is_door and ni in parents:
                pname = nodes[parents[ni]].get("name", "")
                if DOOR_NAME_RE.search(pname):
                    is_door = True
            if exclude_doors and is_door:
                continue

            wm = np.array(wm_map[ni], dtype=np.float32)
            rot = wm[:3, :3].T
            tr = wm[:3, 3]
            try:
                nmat = np.linalg.inv(wm[:3, :3]).T.T  # transpose(inv(M)) applied to row vecs -> inv(M)
                nmat = np.linalg.inv(wm[:3, :3])
            except np.linalg.LinAlgError:
                nmat = rot

            for prim in doc["meshes"][n["mesh"]].get("primitives", []):
                mat_idx = prim.get("material")
                mname = doc["materials"][mat_idx].get("name", "__default__") if mat_idx is not None else "__default__"
                if exclude_glass and mname in GLASS_MATS:
                    continue
                pos = _read_accessor(doc, data, bin_off, prim["attributes"]["POSITION"]).astype(np.float32)
                wpos = pos @ rot + tr

                if "NORMAL" in prim["attributes"]:
                    nrm = _read_accessor(doc, data, bin_off, prim["attributes"]["NORMAL"]).astype(np.float32)
                    wnrm = nrm @ nmat
                    nlen = np.linalg.norm(wnrm, axis=1, keepdims=True)
                    wnrm = wnrm / np.maximum(nlen, 1e-12)
                else:
                    wnrm = np.zeros_like(wpos)

                if "indices" in prim:
                    idx = _read_accessor(doc, data, bin_off, prim["indices"]).astype(np.int32).reshape(-1, 3) + v_off
                else:
                    idx = np.arange(len(wpos), dtype=np.int32).reshape(-1, 3) + v_off

                v_list.append(wpos)
                vn_list.append(wnrm)
                t_list.append(idx)
                ntris = len(idx)
                mat_names.extend([mname] * ntris)
                node_names.extend([nname] * ntris)
                v_off += len(wpos)

        if not v_list:
            empty_v = np.zeros((0, 3), dtype=np.float32)
            empty_t = np.zeros((0, 3), dtype=np.int32)
            return empty_v, empty_v, empty_t, [], [], None

        V = np.vstack(v_list)
        VN = np.vstack(vn_list)
        T = np.vstack(t_list)
        bvh = BVHTree.FromPolygons(V.tolist(), T.tolist())
        return V, VN, T, mat_names, node_names, bvh

    all_closed = assemble(wm_closed, exclude_glass=False, exclude_doors=False)
    opaque_closed = assemble(wm_closed, exclude_glass=True, exclude_doors=False)
    opaque_open = assemble(wm_open, exclude_glass=True, exclude_doors=False) if open_translations else opaque_closed
    opaque_nodoors = assemble(wm_closed, exclude_glass=True, exclude_doors=True) if open_translations else opaque_closed

    V0 = all_closed[0]
    bmin = V0.min(axis=0).tolist() if len(V0) else [0.0, 0.0, 0.0]
    bmax = V0.max(axis=0).tolist() if len(V0) else [0.0, 0.0, 0.0]

    # Locate driver-cab-seat and console bounds if present (for accurate int_driver_cab framing)
    seat_box = None
    console_box = None
    N0 = all_closed[4]
    T0 = all_closed[2]
    seat_tris = [i for i, nm in enumerate(N0) if "driver-cab-seat" in nm]
    if seat_tris:
        sp = V0[T0[seat_tris].ravel()]
        seat_box = (sp.min(axis=0).tolist(), sp.max(axis=0).tolist())
    console_tris = [i for i, nm in enumerate(N0) if "driver-cab-console" in nm]
    if console_tris:
        cp = V0[T0[console_tris].ravel()]
        console_box = (cp.min(axis=0).tolist(), cp.max(axis=0).tolist())

    return {
        "all_closed": all_closed,
        "opaque_closed": opaque_closed,
        "opaque_open": opaque_open,
        "opaque_nodoors": opaque_nodoors,
        "triangles": int(len(all_closed[2])),
        "has_door_anim": bool(open_translations),
        "bounds_min": [round(float(x), 5) for x in bmin],
        "bounds_max": [round(float(x), 5) for x in bmax],
        "seat_box": seat_box,
        "console_box": console_box,
    }


def build_camera_suite(kind, stock, lamp, bounds_min, bounds_max, seat_box=None, console_box=None):
    """Return canonical Z-up camera specs covering exterior, interior, cab, bogies, and animated door states."""
    mn = np.array(bounds_min, dtype=np.float64)
    mx = np.array(bounds_max, dtype=np.float64)
    center = 0.5 * (mn + mx)
    size = np.maximum(mx - mn, 0.2)
    pad = 0.25

    cams = []

    if kind in ("cab", "mid") and stock in STOCK_SPECS:
        spec = STOCK_SPECS[stock]
        half_w = spec["width"] * 0.5
        body_half = (spec["length"] - 0.25) * 0.5
        nose_sign = -1.0 if lamp == "tail" else 1.0
        nose_x = mx[0] if nose_sign > 0 else mn[0]
        doorways = canonical_doorways(stock, kind)
        flip_x = -1.0 if (kind == "cab" and lamp == "tail" and stock == "D") else 1.0
        # Pick an outer passenger doorway (skip Type D single crew door)
        pass_doors = [(flip_x * cx, dw) for (cx, dw, is_single) in doorways if not is_single]
        door_x = pass_doors[-1][0] if pass_doors else 0.0

        # --- Exterior orthographic (6 faces) ---
        cams.append({
            "name": "ext_side_plus", "state": "opaque_closed", "proj": "ortho",
            "w": 256, "h": 64,
            "eye": [center[0], mx[1] + 5.0, center[2]],
            "target": [center[0], center[1], center[2]],
            "up": [0.0, 0.0, 1.0],
            "span_u": size[0] + 0.6, "span_v": size[2] + 0.5, "max_dist": 12.0,
        })
        cams.append({
            "name": "ext_side_minus", "state": "opaque_closed", "proj": "ortho",
            "w": 256, "h": 64,
            "eye": [center[0], mn[1] - 5.0, center[2]],
            "target": [center[0], center[1], center[2]],
            "up": [0.0, 0.0, 1.0],
            "span_u": size[0] + 0.6, "span_v": size[2] + 0.5, "max_dist": 12.0,
        })
        cams.append({
            "name": "ext_front", "state": "opaque_closed", "proj": "ortho",
            "w": 96, "h": 96,
            "eye": [mx[0] + 5.0, 0.0, center[2]],
            "target": [center[0], 0.0, center[2]],
            "up": [0.0, 0.0, 1.0],
            "span_u": size[1] + 0.6, "span_v": size[2] + 0.6, "max_dist": size[0] + 8.0,
        })
        cams.append({
            "name": "ext_rear", "state": "opaque_closed", "proj": "ortho",
            "w": 96, "h": 96,
            "eye": [mn[0] - 5.0, 0.0, center[2]],
            "target": [center[0], 0.0, center[2]],
            "up": [0.0, 0.0, 1.0],
            "span_u": size[1] + 0.6, "span_v": size[2] + 0.6, "max_dist": size[0] + 8.0,
        })
        cams.append({
            "name": "ext_top", "state": "opaque_closed", "proj": "ortho",
            "w": 256, "h": 64,
            "eye": [center[0], 0.0, mx[2] + 5.0],
            "target": [center[0], 0.0, center[2]],
            "up": [0.0, 1.0, 0.0],
            "span_u": size[0] + 0.6, "span_v": size[1] + 0.6, "max_dist": 12.0,
        })
        cams.append({
            "name": "ext_bottom", "state": "opaque_closed", "proj": "ortho",
            "w": 256, "h": 64,
            "eye": [center[0], 0.0, mn[2] - 5.0],
            "target": [center[0], 0.0, center[2]],
            "up": [0.0, -1.0, 0.0],
            "span_u": size[0] + 0.6, "span_v": size[1] + 0.6, "max_dist": 12.0,
        })
        # Glazing preservation pass (all meshes including glass)
        cams.append({
            "name": "ext_glass_side", "state": "all_closed", "proj": "ortho",
            "w": 256, "h": 64,
            "eye": [center[0], mx[1] + 5.0, center[2]],
            "target": [center[0], center[1], center[2]],
            "up": [0.0, 0.0, 1.0],
            "span_u": size[0] + 0.6, "span_v": size[2] + 0.5, "max_dist": 12.0,
        })

        # --- Exterior perspective hero & detail views ---
        if kind == "cab":
            cams.append({
                "name": "ext_three_quarter", "state": "opaque_closed", "proj": "persp",
                "w": 128, "h": 80, "fov_deg": 45.0,
                "eye": [nose_x + nose_sign * 4.8, 4.2, 2.45],
                "target": [nose_x - nose_sign * 3.2, 0.0, 1.55],
                "up": [0.0, 0.0, 1.0], "max_dist": 40.0,
            })
            cams.append({
                "name": "ext_cab_front", "state": "opaque_closed", "proj": "persp",
                "w": 96, "h": 96, "fov_deg": 46.0,
                "eye": [nose_x + nose_sign * 3.0, 2.1, 1.9],
                "target": [nose_x - nose_sign * 1.2, 0.0, 1.65],
                "up": [0.0, 0.0, 1.0], "max_dist": 25.0,
            })
        else:
            cams.append({
                "name": "ext_three_quarter", "state": "opaque_closed", "proj": "persp",
                "w": 128, "h": 80, "fov_deg": 45.0,
                "eye": [center[0] + size[0] * 0.55, size[0] * 0.45, 3.0],
                "target": [center[0], 0.0, 1.55],
                "up": [0.0, 0.0, 1.0], "max_dist": 45.0,
            })

        # Doorway close-ups: closed, animated open (t=1), and doors-removed (pocket/tracks)
        for vname, state in (
            ("ext_doorway_closed", "opaque_closed"),
            ("ext_doorway_open", "opaque_open"),
            ("ext_doorway_pocket", "opaque_nodoors"),
        ):
            cams.append({
                "name": vname, "state": state, "proj": "persp",
                "w": 96, "h": 96, "fov_deg": 52.0,
                "eye": [door_x, half_w + 2.35, 1.68],
                "target": [door_x, half_w - 0.15, 1.60],
                "up": [0.0, 0.0, 1.0], "max_dist": 10.0,
            })

        # Track-level bogie & underframe angle
        bogie_x = nose_sign * (body_half - 3.2)
        cams.append({
            "name": "ext_bogie", "state": "opaque_closed", "proj": "persp",
            "w": 128, "h": 64, "fov_deg": 48.0,
            "eye": [bogie_x + nose_sign * 1.6, half_w + 2.2, 0.55],
            "target": [bogie_x, 0.0, 0.35],
            "up": [0.0, 0.0, 1.0], "max_dist": 12.0,
        })

        # --- Interior perspective views (passenger cabin + doorway + driver cab) ---
        aisle_x0 = -nose_sign * (body_half * 0.45)
        aisle_x1 = nose_sign * (body_half * 0.45)
        cams.append({
            "name": "int_aisle_fwd", "state": "opaque_closed", "proj": "persp",
            "w": 128, "h": 96, "fov_deg": 68.0,
            "eye": [aisle_x0, 0.0, 1.65],
            "target": [aisle_x1, 0.0, 1.60],
            "up": [0.0, 0.0, 1.0], "max_dist": 28.0,
        })
        cams.append({
            "name": "int_aisle_bwd", "state": "opaque_closed", "proj": "persp",
            "w": 128, "h": 96, "fov_deg": 68.0,
            "eye": [aisle_x1, 0.0, 1.65],
            "target": [aisle_x0, 0.0, 1.60],
            "up": [0.0, 0.0, 1.0], "max_dist": 28.0,
        })
        cams.append({
            "name": "int_sidewall_open", "state": "opaque_open", "proj": "persp",
            "w": 128, "h": 80, "fov_deg": 65.0,
            "eye": [door_x, -0.35, 1.58],
            "target": [door_x, half_w, 1.55],
            "up": [0.0, 0.0, 1.0], "max_dist": 8.0,
        })

        if kind == "cab":
            # Driver POV inside cab anchored to actual driver-cab-seat & console bounds
            if seat_box and console_box:
                smin, smax = seat_box
                cmin, cmax = console_box
                scx = 0.5 * (smin[0] + smax[0])
                scy = 0.5 * (smin[1] + smax[1])
                ccx = 0.5 * (cmin[0] + cmax[0])
                ccy = 0.5 * (cmin[1] + cmax[1])
                ccz = 0.5 * (cmin[2] + cmax[2])
                cab_eye = [scx + nose_sign * 0.10, scy, smax[2] + 0.76]
                cab_tgt = [ccx + nose_sign * 0.55, ccy, ccz + 0.05]
            elif stock == "D":
                cab_eye = [nose_sign * 5.6, 0.0, 2.02]
                cab_tgt = [nose_sign * 8.4, 0.0, 1.82]
            else:
                cab_eye = [nose_sign * (body_half + 0.25), -nose_sign * 0.35, 1.85]
                cab_tgt = [nose_sign * (body_half + 1.65), -nose_sign * 0.15, 1.55]
            cams.append({
                "name": "int_driver_cab", "state": "opaque_closed", "proj": "persp",
                "w": 128, "h": 96, "fov_deg": 74.0,
                "eye": cab_eye, "target": cab_tgt,
                "up": [0.0, 0.0, 1.0], "max_dist": 10.0,
            })
    else:
        # Gangway, roof, pantograph, or mark: 6 ortho views + 3/4 hero
        span = float(max(size[0], size[1], size[2], 0.5))
        dist = span * 2.5 + 1.0
        ortho_specs = [
            ("ext_side_plus",  [center[0], mx[1] + dist, center[2]], [0, 0, 1], size[0] + pad, size[2] + pad),
            ("ext_side_minus", [center[0], mn[1] - dist, center[2]], [0, 0, 1], size[0] + pad, size[2] + pad),
            ("ext_front",      [mx[0] + dist, center[1], center[2]], [0, 0, 1], size[1] + pad, size[2] + pad),
            ("ext_rear",       [mn[0] - dist, center[1], center[2]], [0, 0, 1], size[1] + pad, size[2] + pad),
            ("ext_top",        [center[0], center[1], mx[2] + dist], [0, 1, 0], size[0] + pad, size[1] + pad),
            ("ext_bottom",     [center[0], center[1], mn[2] - dist], [0, -1, 0], size[0] + pad, size[1] + pad),
        ]
        for vname, eye, up, su, sv in ortho_specs:
            cams.append({
                "name": vname, "state": "all_closed", "proj": "ortho",
                "w": 96, "h": 96,
                "eye": eye, "target": center.tolist(), "up": up,
                "span_u": float(su), "span_v": float(sv), "max_dist": float(dist * 3.0),
            })
        cams.append({
            "name": "ext_three_quarter", "state": "all_closed", "proj": "persp",
            "w": 128, "h": 96, "fov_deg": 45.0,
            "eye": (center + np.array([span * 1.15, span * 1.05, span * 0.6])).tolist(),
            "target": center.tolist(), "up": [0.0, 0.0, 1.0], "max_dist": float(span * 6.0),
        })

    return cams


def _camera_basis(eye, target, up):
    fwd = np.array(target, dtype=np.float64) - np.array(eye, dtype=np.float64)
    fwd /= max(np.linalg.norm(fwd), 1e-12)
    up_v = np.array(up, dtype=np.float64)
    right = np.cross(fwd, up_v)
    if np.linalg.norm(right) < 1e-6:
        right = np.cross(fwd, np.array([1.0, 0.0, 0.0]))
    right /= max(np.linalg.norm(right), 1e-12)
    true_up = np.cross(right, fwd)
    return np.array(eye, dtype=np.float64), fwd, right, true_up


def _interp_shading_normal(V, VN, T, tri_idx, hit_loc, face_normal):
    """Compute smooth interpolated vertex normal at hit_loc via barycentric coordinates."""
    i0, i1, i2 = T[tri_idx]
    a, b, c = V[i0], V[i1], V[i2]
    v0 = b - a
    v1 = c - a
    v2 = hit_loc - a
    d00 = float(np.dot(v0, v0))
    d01 = float(np.dot(v0, v1))
    d11 = float(np.dot(v1, v1))
    d20 = float(np.dot(v2, v0))
    d21 = float(np.dot(v2, v1))
    denom = d00 * d11 - d01 * d01
    if abs(denom) < 1e-14:
        return face_normal
    v = (d11 * d20 - d01 * d21) / denom
    w = (d00 * d21 - d01 * d20) / denom
    u = 1.0 - v - w
    n = u * VN[i0] + v * VN[i1] + w * VN[i2]
    nlen = float(np.linalg.norm(n))
    if nlen < 1e-6:
        return face_normal
    return n / nlen


def raycast_view(geom_bundle, cam, mat_to_id):
    """Raycast one view against geom_bundle[cam['state']], returning hit/depth/normal/mat arrays."""
    V, VN, T, mat_names, _node_names, bvh = geom_bundle[cam["state"]]
    w, h = cam["w"], cam["h"]
    hit = np.zeros((h, w), dtype=np.bool_)
    depth = np.full((h, w), np.nan, dtype=np.float32)
    normal = np.zeros((h, w, 3), dtype=np.int8)
    mat_id = np.zeros((h, w), dtype=np.uint16)

    if bvh is None:
        return hit, depth, normal, mat_id

    eye, fwd, right, true_up = _camera_basis(cam["eye"], cam["target"], cam["up"])
    max_dist = float(cam["max_dist"])

    us = (np.arange(w, dtype=np.float64) + 0.5) / w - 0.5
    vs = 0.5 - (np.arange(h, dtype=np.float64) + 0.5) / h

    is_ortho = cam["proj"] == "ortho"
    if is_ortho:
        span_u = float(cam["span_u"])
        span_v = float(cam["span_v"])
        d_vec = Vector((float(fwd[0]), float(fwd[1]), float(fwd[2])))
        for iy, v_norm in enumerate(vs):
            row_base = eye + (v_norm * span_v) * true_up
            for ix, u_norm in enumerate(us):
                orig_np = row_base + (u_norm * span_u) * right
                loc, fnorm, tidx, dist = bvh.ray_cast(
                    Vector((float(orig_np[0]), float(orig_np[1]), float(orig_np[2]))),
                    d_vec,
                    max_dist,
                )
                if tidx is None:
                    continue
                hit[iy, ix] = True
                depth[iy, ix] = dist
                sn = _interp_shading_normal(
                    V, VN, T, tidx,
                    np.array((loc.x, loc.y, loc.z), dtype=np.float32),
                    np.array((fnorm.x, fnorm.y, fnorm.z), dtype=np.float32),
                )
                normal[iy, ix] = np.clip(np.round(sn * 127.0), -127, 127).astype(np.int8)
                mname = mat_names[tidx]
                mid = mat_to_id.get(mname)
                if mid is None:
                    mid = len(mat_to_id) + 1
                    mat_to_id[mname] = mid
                mat_id[iy, ix] = mid
    else:
        fov_rad = math.radians(float(cam["fov_deg"]))
        tan_half_v = math.tan(fov_rad * 0.5)
        tan_half_u = tan_half_v * (w / float(h))
        eye_v = Vector((float(eye[0]), float(eye[1]), float(eye[2])))
        for iy, v_norm in enumerate(vs):
            row_dir = fwd + (v_norm * 2.0 * tan_half_v) * true_up
            for ix, u_norm in enumerate(us):
                d_np = row_dir + (u_norm * 2.0 * tan_half_u) * right
                d_np /= math.sqrt(d_np[0] * d_np[0] + d_np[1] * d_np[1] + d_np[2] * d_np[2])
                loc, fnorm, tidx, dist = bvh.ray_cast(
                    eye_v,
                    Vector((float(d_np[0]), float(d_np[1]), float(d_np[2]))),
                    max_dist,
                )
                if tidx is None:
                    continue
                hit[iy, ix] = True
                depth[iy, ix] = dist
                sn = _interp_shading_normal(
                    V, VN, T, tidx,
                    np.array((loc.x, loc.y, loc.z), dtype=np.float32),
                    np.array((fnorm.x, fnorm.y, fnorm.z), dtype=np.float32),
                )
                normal[iy, ix] = np.clip(np.round(sn * 127.0), -127, 127).astype(np.int8)
                mname = mat_names[tidx]
                mid = mat_to_id.get(mname)
                if mid is None:
                    mid = len(mat_to_id) + 1
                    mat_to_id[mname] = mid
                mat_id[iy, ix] = mid

    return hit, depth, normal, mat_id


def _write_png_rgb(path, rgb):
    """Write an (H, W, 3) uint8 numpy array to a PNG file using pure Python zlib."""
    h, w, _ = rgb.shape
    raw_rows = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))
    def chunk(tag, payload):
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw_rows, 6)) + chunk(b"IEND", b"")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(png)


def _shade_panel(hit, normal_i8):
    """Render a clean grayscale normal-shaded preview panel from raycast buffers."""
    h, w = hit.shape
    img = np.full((h, w, 3), 24, dtype=np.uint8)
    n = normal_i8.astype(np.float32) / 127.0
    l1 = np.array([0.45, 0.65, 0.61], dtype=np.float32)
    l2 = np.array([-0.55, -0.45, 0.70], dtype=np.float32)
    shade = np.clip(0.22 + 0.62 * np.abs(n @ l1) + 0.25 * np.abs(n @ l2), 0.0, 1.0)
    val = (shade * 235.0).astype(np.uint8)
    img[hit, 0] = val[hit]
    img[hit, 1] = val[hit]
    img[hit, 2] = val[hit]
    return img


def compare_views(ref_hit, ref_depth, ref_nrm, ref_mat, ref_id_to_mat,
                  cand_hit, cand_depth, cand_nrm, cand_mat, cand_id_to_mat,
                  depth_tol_mm, normal_tol_deg, diff_png_path=None,
                  ref_geom_state=None, cam=None):
    """Compare one view's raycast buffers and optionally emit a 3-panel diagnostic PNG."""
    inter = ref_hit & cand_hit
    union = ref_hit | cand_hit
    union_cnt = int(union.sum())
    inter_cnt = int(inter.sum())
    iou = float(inter_cnt / union_cnt) if union_cnt > 0 else 1.0

    if inter_cnt > 0:
        dd_mm = np.abs(cand_depth[inter] - ref_depth[inter]) * 1000.0
        depth_p95 = float(np.percentile(dd_mm, 95))
        depth_p99 = float(np.percentile(dd_mm, 99))
        depth_max = float(dd_mm.max())
        depth_bad_mask_flat = dd_mm > depth_tol_mm
        depth_bad_pct = float(depth_bad_mask_flat.mean() * 100.0)

        # Evaluate normal & material on depth-matched pixels so silhouette grazing edges don't distort stats.
        dm = dd_mm <= max(depth_tol_mm, 5.0)
        dm_cnt = int(dm.sum())
        if dm_cnt > 0:
            rn = ref_nrm[inter][dm].astype(np.float32) / 127.0
            cn = cand_nrm[inter][dm].astype(np.float32) / 127.0
            rlen = np.maximum(np.linalg.norm(rn, axis=1, keepdims=True), 1e-6)
            clen = np.maximum(np.linalg.norm(cn, axis=1, keepdims=True), 1e-6)
            dots = np.clip(np.sum((rn / rlen) * (cn / clen), axis=1), -1.0, 1.0)
            angles = np.degrees(np.arccos(dots))
            normal_p95 = float(np.percentile(angles, 95))
            normal_bad_pct = float((angles > normal_tol_deg).mean() * 100.0)

            rm_ids = ref_mat[inter][dm]
            cm_ids = cand_mat[inter][dm]
            # Remap cand IDs to ref material space
            cand_to_ref = np.zeros(max(int(cand_mat.max()), 1) + 1, dtype=np.int32)
            ref_name_to_id = {name: i for i, name in ref_id_to_mat.items()}
            for cid, cname in cand_id_to_mat.items():
                if cid < len(cand_to_ref):
                    cand_to_ref[cid] = ref_name_to_id.get(cname, -1)
            mat_same = cand_to_ref[cm_ids] == rm_ids
            # Resolve coplanar BVH tie-breaks: if ref & cand agree in depth to < 0.2mm but pick different
            # overlapping coplanar triangles (common on existing double-skinned bulkheads), verify whether
            # ref also contains a coplanar triangle of cand's material within 0.25mm along the ray.
            if ref_geom_state is not None and cam is not None and not mat_same.all():
                bvh_ref = ref_geom_state[5]
                ref_mat_names = ref_geom_state[3]
                if bvh_ref is not None:
                    ys_inter, xs_inter = np.nonzero(inter)
                    ys_dm, xs_dm = ys_inter[dm], xs_inter[dm]
                    dd_dm = dd_mm[dm]
                    eye, fwd, right, tup = _camera_basis(cam["eye"], cam["target"], cam["up"])
                    w, h = cam["w"], cam["h"]
                    is_ortho = cam["proj"] == "ortho"
                    if not is_ortho:
                        tan_v = math.tan(math.radians(float(cam["fov_deg"])) * 0.5)
                        tan_u = tan_v * (w / float(h))
                    mat_same = mat_same.copy()
                    for k in np.flatnonzero(~mat_same):
                        if dd_dm[k] > 0.2:
                            continue
                        iy, ix = int(ys_dm[k]), int(xs_dm[k])
                        u_n = (ix + 0.5) / w - 0.5
                        v_n = 0.5 - (iy + 0.5) / h
                        if is_ortho:
                            o = eye + (u_n * float(cam["span_u"])) * right + (v_n * float(cam["span_v"])) * tup
                            d_np = fwd
                        else:
                            o = eye
                            d_np = fwd + (u_n * 2.0 * tan_u) * right + (v_n * 2.0 * tan_v) * tup
                            d_np = d_np / max(np.linalg.norm(d_np), 1e-12)
                        hit_p = o + float(cand_depth[iy, ix]) * d_np
                        want_mat = cand_id_to_mat.get(int(cm_ids[k]), "")
                        # Check all coplanar triangles within 0.5mm of hit_p in ref
                        for _hl, _hn, ti, _hd in bvh_ref.find_nearest_range(
                            Vector((float(hit_p[0]), float(hit_p[1]), float(hit_p[2]))), 0.0005
                        ):
                            if ref_mat_names[ti] == want_mat:
                                mat_same[k] = True
                                break
            mat_match_pct = float(mat_same.mean() * 100.0)
        else:
            normal_p95 = 0.0
            normal_bad_pct = 0.0
            mat_match_pct = 100.0
    else:
        depth_p95 = depth_p99 = depth_max = depth_bad_pct = 0.0
        normal_p95 = normal_bad_pct = 0.0
        mat_match_pct = 100.0

    if diff_png_path:
        p_ref = _shade_panel(ref_hit, ref_nrm)
        p_cand = _shade_panel(cand_hit, cand_nrm)
        p_err = p_cand.copy()
        sil_diff = ref_hit ^ cand_hit
        p_err[sil_diff] = [245, 48, 48]  # red = silhouette mismatch
        if inter_cnt > 0:
            dd_full = np.zeros(ref_hit.shape, dtype=np.float32)
            dd_full[inter] = np.abs(cand_depth[inter] - ref_depth[inter]) * 1000.0
            p_err[inter & (dd_full > depth_tol_mm)] = [250, 210, 40]  # yellow = depth error
            # Normal error overlay on depth-matched pixels
            rn_f = ref_nrm.astype(np.float32) / 127.0
            cn_f = cand_nrm.astype(np.float32) / 127.0
            dot_f = np.clip(np.sum(rn_f * cn_f, axis=2), -1.0, 1.0)
            ang_f = np.degrees(np.arccos(dot_f))
            p_err[inter & (dd_full <= depth_tol_mm) & (ang_f > normal_tol_deg)] = [235, 65, 225]  # magenta = normal error
        sep = np.full((ref_hit.shape[0], 2, 3), 80, dtype=np.uint8)
        strip = np.concatenate([p_ref, sep, p_cand, sep, p_err], axis=1)
        _write_png_rgb(diff_png_path, strip)

    return {
        "iou": round(iou, 6),
        "depth_p95_mm": round(depth_p95, 2),
        "depth_p99_mm": round(depth_p99, 2),
        "depth_max_mm": round(depth_max, 2),
        "depth_bad_pct": round(depth_bad_pct, 3),
        "normal_p95_deg": round(normal_p95, 2),
        "normal_bad_pct": round(normal_bad_pct, 3),
        "mat_match_pct": round(mat_match_pct, 2),
        "pixels_union": union_cnt,
    }


def _point_to_triangle_dist_f64(p, a, b, c):
    """Exact float64 point-to-triangle distance (immune to float32 cancellation on long skinny triangles)."""
    ab = b - a
    ac = c - a
    ap = p - a
    d1 = float(np.dot(ab, ap))
    d2 = float(np.dot(ac, ap))
    if d1 <= 0.0 and d2 <= 0.0:
        return float(np.linalg.norm(ap))
    bp = p - b
    d3 = float(np.dot(ab, bp))
    d4 = float(np.dot(ac, bp))
    if d3 >= 0.0 and d4 <= d3:
        return float(np.linalg.norm(bp))
    vc = d1 * d4 - d3 * d2
    if vc <= 0.0 and d1 >= 0.0 and d3 <= 0.0:
        v = d1 / max(d1 - d3, 1e-30)
        return float(np.linalg.norm(p - (a + v * ab)))
    cp = p - c
    d5 = float(np.dot(ab, cp))
    d6 = float(np.dot(ac, cp))
    if d6 >= 0.0 and d5 <= d6:
        return float(np.linalg.norm(cp))
    vb = d5 * d2 - d1 * d6
    if vb <= 0.0 and d2 >= 0.0 and d6 <= 0.0:
        w = d2 / max(d2 - d6, 1e-30)
        return float(np.linalg.norm(p - (a + w * ac)))
    va = d3 * d6 - d5 * d4
    if va <= 0.0 and (d4 - d3) >= 0.0 and (d5 - d6) >= 0.0:
        w = (d4 - d3) / max((d4 - d3) + (d5 - d6), 1e-30)
        return float(np.linalg.norm(p - (b + w * (c - b))))
    denom = 1.0 / max(va + vb + vc, 1e-30)
    v = vb * denom
    w = vc * denom
    return float(np.linalg.norm(p - (a + v * ab + w * ac)))


def compare_surface_cand_to_ref(cand_geom, ref_geom, samples=25000, seed=1337):
    """Layer 2: Area-weighted 3D candidate->reference BVHTree distance + per-node worst offenders."""
    Vc, VNc, Tc, Mc, Nc, _ = cand_geom["all_closed"]
    Vr, VNr, Tr, Mr, _Nr, bvh_r = ref_geom["all_closed"]
    if len(Tc) == 0 or bvh_r is None:
        return {"p95_mm": 0.0, "p99_mm": 0.0, "max_mm": 0.0, "mean_mm": 0.0, "worst_nodes": []}

    Vr64 = Vr.astype(np.float64)
    a, b, c = Vc[Tc[:, 0]].astype(np.float64), Vc[Tc[:, 1]].astype(np.float64), Vc[Tc[:, 2]].astype(np.float64)
    areas = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    total_area = float(areas.sum())
    if total_area <= 1e-12:
        return {"p95_mm": 0.0, "p99_mm": 0.0, "max_mm": 0.0, "mean_mm": 0.0, "worst_nodes": []}

    rng = np.random.default_rng(seed)
    probs = areas / total_area
    fi = rng.choice(len(Tc), size=samples, p=probs)
    u = rng.random(samples)
    v = rng.random(samples)
    flip = (u + v) > 1.0
    u[flip] = 1.0 - u[flip]
    v[flip] = 1.0 - v[flip]
    pts = a[fi] + u[:, None] * (b[fi] - a[fi]) + v[:, None] * (c[fi] - a[fi])
    fnorms = np.cross(b[fi] - a[fi], c[fi] - a[fi])
    fnlen = np.maximum(np.linalg.norm(fnorms, axis=1, keepdims=True), 1e-12)
    fnorms = fnorms / fnlen

    dists = np.empty(samples, dtype=np.float64)
    node_worst = {}
    for i in range(samples):
        p = pts[i]
        pv = Vector((float(p[0]), float(p[1]), float(p[2])))
        _loc, _nrm, _idx, d = bvh_r.find_nearest(pv)
        # Refine when BVHTree float32 reports > 0.2mm (guards skinny high-aspect triangles).
        if d > 0.0002:
            # First probe along ±face_normal via ray_cast (exact even on 500:1 skinny triangles)
            fn = Vector((float(fnorms[i, 0]), float(fnorms[i, 1]), float(fnorms[i, 2])))
            best = d
            for sgn in (1.0, -1.0):
                loc, _rn, _ri, rd = bvh_r.ray_cast(pv + fn * (sgn * 0.0005), fn * (-sgn), min(best + 0.001, 0.25))
                if loc is not None:
                    ed = (loc - pv).length
                    if ed < best:
                        best = ed
            if best > 0.0002:
                hits = bvh_r.find_nearest_range(pv, min(best + 0.05, 0.25))
                for _hl, _hn, hidx, _hd in hits:
                    t = Tr[hidx]
                    ed = _point_to_triangle_dist_f64(p, Vr64[t[0]], Vr64[t[1]], Vr64[t[2]])
                    if ed < best:
                        best = ed
                        if best < 1e-5:
                            break
            d = best
        dists[i] = d
        d_mm = d * 1000.0
        nname = Nc[fi[i]]
        prev = node_worst.get(nname)
        if prev is None or d_mm > prev[0]:
            node_worst[nname] = (d_mm, [round(float(p[0]), 3), round(float(p[1]), 3), round(float(p[2]), 3)])

    worst = sorted(node_worst.items(), key=lambda kv: kv[1][0], reverse=True)[:8]
    return {
        "mean_mm": round(float(dists.mean() * 1000.0), 3),
        "p95_mm": round(float(np.percentile(dists, 95) * 1000.0), 3),
        "p99_mm": round(float(np.percentile(dists, 99) * 1000.0), 3),
        "max_mm": round(float(dists.max() * 1000.0), 3),
        "worst_nodes": [
            {"node": k, "max_mm": round(v[0], 2), "at": v[1]}
            for k, v in worst if v[0] > 0.05
        ],
    }


def capture_baseline(args):
    t0 = time.perf_counter()
    geom = load_glb_geometry(args.glb)
    cams = build_camera_suite(
        args.kind, args.stock or None, args.lamp or None,
        geom["bounds_min"], geom["bounds_max"],
        seat_box=geom["seat_box"], console_box=geom["console_box"],
    )
    mat_to_id = {}
    arrays = {}
    for cam in cams:
        hit, depth, normal, mat_id = raycast_view(geom, cam, mat_to_id)
        prefix = cam["name"]
        arrays[f"{prefix}__hit"] = hit
        arrays[f"{prefix}__depth"] = depth
        arrays[f"{prefix}__normal"] = normal
        arrays[f"{prefix}__mat_id"] = mat_id

    meta = {
        "schemaVersion": 1,
        "slug": args.slug,
        "kind": args.kind,
        "stock": args.stock or None,
        "lamp": args.lamp or None,
        "triangles": geom["triangles"],
        "bounds_min": geom["bounds_min"],
        "bounds_max": geom["bounds_max"],
        "has_door_anim": geom["has_door_anim"],
        "materials": {str(v): k for k, v in mat_to_id.items()},
        "cameras": cams,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out_npz)), exist_ok=True)
    arrays["__meta_json__"] = np.array(json.dumps(meta))
    np.savez_compressed(args.out_npz, **arrays)
    emit_json({
        "ok": True,
        "slug": args.slug,
        "triangles": geom["triangles"],
        "views": len(cams),
        "npz": os.path.abspath(args.out_npz),
        "npz_bytes": os.path.getsize(args.out_npz),
        "elapsed_s": round(time.perf_counter() - t0, 2),
    })


def compare_candidate(args):
    t0 = time.perf_counter()
    profile = PROFILES[args.profile]
    cand_geom = load_glb_geometry(args.cand_glb)

    ref_geom = None
    if args.ref_glb and os.path.exists(args.ref_glb):
        ref_geom = load_glb_geometry(args.ref_glb)

    if args.baseline_npz and os.path.exists(args.baseline_npz):
        npz = np.load(args.baseline_npz, allow_pickle=False)
        meta = json.loads(str(npz["__meta_json__"]))
        cams = meta["cameras"]
        ref_id_to_mat = {int(k): v for k, v in meta["materials"].items()}
        ref_tris = int(meta["triangles"])
        ref_views = {}
        for cam in cams:
            p = cam["name"]
            ref_views[p] = (npz[f"{p}__hit"], npz[f"{p}__depth"], npz[f"{p}__normal"], npz[f"{p}__mat_id"])
    elif ref_geom is not None:
        cams = build_camera_suite(
            args.kind, args.stock or None, args.lamp or None,
            ref_geom["bounds_min"], ref_geom["bounds_max"],
            seat_box=ref_geom["seat_box"], console_box=ref_geom["console_box"],
        )
        ref_mat_to_id = {}
        ref_views = {}
        for cam in cams:
            ref_views[cam["name"]] = raycast_view(ref_geom, cam, ref_mat_to_id)
        ref_id_to_mat = {v: k for k, v in ref_mat_to_id.items()}
        ref_tris = ref_geom["triangles"]
    else:
        raise RuntimeError("Either --baseline-npz or --ref-glb must exist")

    cand_mat_to_id = {}
    view_results = {}
    failures = []
    allowed_views = set(profile["views_only"]) if "views_only" in profile else None

    for cam in cams:
        vname = cam["name"]
        if allowed_views is not None and vname not in allowed_views:
            continue
        c_hit, c_depth, c_nrm, c_mat = raycast_view(cand_geom, cam, cand_mat_to_id)
        cand_id_to_mat = {v: k for k, v in cand_mat_to_id.items()}
        r_hit, r_depth, r_nrm, r_mat = ref_views[vname]

        # First evaluate metrics without writing PNG
        res = compare_views(
            r_hit, r_depth, r_nrm, r_mat, ref_id_to_mat,
            c_hit, c_depth, c_nrm, c_mat, cand_id_to_mat,
            depth_tol_mm=profile["depth_tol_mm"],
            normal_tol_deg=profile["normal_tol_deg"],
            ref_geom_state=ref_geom[cam["state"]] if ref_geom is not None else None,
            cam=cam,
        )

        v_fails = []
        if res["iou"] < profile["min_iou"]:
            v_fails.append(f"iou {res['iou']:.4f} < {profile['min_iou']}")
        if res["depth_bad_pct"] > profile["max_depth_bad_pct"]:
            v_fails.append(f"depth_bad {res['depth_bad_pct']:.2f}% > {profile['max_depth_bad_pct']}% (p99={res['depth_p99_mm']}mm)")
        if res["normal_bad_pct"] > profile["max_normal_bad_pct"]:
            v_fails.append(f"normal_bad {res['normal_bad_pct']:.2f}% > {profile['max_normal_bad_pct']}% (p95={res['normal_p95_deg']}deg)")
        if res["mat_match_pct"] < profile["min_mat_match_pct"]:
            v_fails.append(f"mat_match {res['mat_match_pct']:.2f}% < {profile['min_mat_match_pct']}%")

        if args.diff_dir and (args.write_diffs or v_fails):
            png_path = os.path.join(args.diff_dir, f"{vname}.png")
            compare_views(
                r_hit, r_depth, r_nrm, r_mat, ref_id_to_mat,
                c_hit, c_depth, c_nrm, c_mat, cand_id_to_mat,
                depth_tol_mm=profile["depth_tol_mm"],
                normal_tol_deg=profile["normal_tol_deg"],
                diff_png_path=png_path,
            )
            res["diff_png"] = os.path.abspath(png_path)

        res["ok"] = len(v_fails) == 0
        if v_fails:
            res["failures"] = v_fails
            failures.append(f"{vname}: {'; '.join(v_fails)}")
        view_results[vname] = res

    surface_res = None
    if ref_geom is not None:
        surface_res = compare_surface_cand_to_ref(cand_geom, ref_geom, samples=args.samples)
        if surface_res["p99_mm"] > profile["max_cand_to_ref_p99_mm"]:
            failures.append(
                f"3d_cand_to_ref: p99 {surface_res['p99_mm']}mm > {profile['max_cand_to_ref_p99_mm']}mm"
            )
        if surface_res["max_mm"] > profile["max_cand_to_ref_max_mm"]:
            failures.append(
                f"3d_cand_to_ref: max {surface_res['max_mm']}mm > {profile['max_cand_to_ref_max_mm']}mm "
                f"(worst={surface_res['worst_nodes'][0]['node'] if surface_res['worst_nodes'] else '?'})"
            )

    delta_tris = cand_geom["triangles"] - ref_tris
    reduction_pct = round((-delta_tris / ref_tris) * 100.0, 2) if ref_tris > 0 else 0.0

    worst_iou = min(v["iou"] for v in view_results.values())
    worst_depth_bad = max(v["depth_bad_pct"] for v in view_results.values())
    worst_normal_bad = max(v["normal_bad_pct"] for v in view_results.values())
    worst_mat = min(v["mat_match_pct"] for v in view_results.values())

    emit_json({
        "ok": len(failures) == 0,
        "slug": args.slug,
        "profile": args.profile,
        "ref_triangles": ref_tris,
        "cand_triangles": cand_geom["triangles"],
        "delta_triangles": delta_tris,
        "reduction_pct": reduction_pct,
        "summary": {
            "worst_iou": worst_iou,
            "worst_depth_bad_pct": worst_depth_bad,
            "worst_normal_bad_pct": worst_normal_bad,
            "worst_mat_match_pct": worst_mat,
            "surface_p99_mm": surface_res["p99_mm"] if surface_res else None,
            "surface_max_mm": surface_res["max_mm"] if surface_res else None,
        },
        "failures": failures,
        "surface": surface_res,
        "views": view_results,
        "elapsed_s": round(time.perf_counter() - t0, 2),
    })


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", required=True, choices=["capture", "compare"])
    parser.add_argument("--slug", required=True)
    parser.add_argument("--kind", default="cab")
    parser.add_argument("--stock", default="")
    parser.add_argument("--lamp", default="")
    parser.add_argument("--glb", default="")
    parser.add_argument("--out-npz", default="")
    parser.add_argument("--cand-glb", default="")
    parser.add_argument("--ref-glb", default="")
    parser.add_argument("--baseline-npz", default="")
    parser.add_argument("--profile", default="strict", choices=list(PROFILES.keys()))
    parser.add_argument("--samples", type=int, default=25000)
    parser.add_argument("--diff-dir", default="")
    parser.add_argument("--write-diffs", action="store_true")
    args = parser.parse_args(parse_script_args())

    if args.mode == "capture":
        capture_baseline(args)
    else:
        compare_candidate(args)


if __name__ == "__main__":
    main()
