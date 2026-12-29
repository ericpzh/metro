"""One-percent High export guard. Compare both surfaces with identical camera rays."""

import sys
import os
import math

import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shape_check as sc
from common import emit_json, parse_script_args


# Vectorize barycentric normal interpolation after BVH traversal. Unlike stored
# baseline images this keeps full precision and the identity of the hit node.
def render(geometry, cam, materials, nodes):
    vertices, normals, triangles, material_names, node_names, b = geometry[cam["state"]]
    w, h = cam["w"] * 2, cam["h"] * 2
    eye, f, r, u = sc._camera_basis(cam["eye"], cam["target"], cam["up"])
    y, x = np.mgrid[:h, :w]
    x = (x.ravel() + 0.5) / w - 0.5
    y = 0.5 - (y.ravel() + 0.5) / h
    if cam["proj"] == "ortho":
        origins = eye + np.outer(x * cam["span_u"], r) + np.outer(y * cam["span_v"], u)
        dirs = np.broadcast_to(f, origins.shape)
    else:
        dirs = f + (np.outer(x * w / h, r) + np.outer(y, u)) * 2 * math.tan(
            math.radians(cam["fov_deg"] / 2)
        )
        dirs /= np.linalg.norm(dirs, axis=1)[:, None]
        origins = np.broadcast_to(eye, dirs.shape)
    cast = b.ray_cast
    depth = np.zeros(w * h)
    norm = np.zeros((w * h, 3))
    mat = np.zeros(w * h, int)
    obj = np.zeros(w * h, int)
    ids = []
    loc = []
    ix = []
    for i, (a, d) in enumerate(zip(origins.tolist(), dirs.tolist())):
        p, _, j, dist = cast(Vector(a), Vector(d), cam["max_dist"])
        if j is not None:
            depth[i] = dist
            ids.append(j)
            loc.append(tuple(p))
            ix.append(i)
            mat[i] = materials[material_names[j]]
            obj[i] = nodes[node_names[j]]
    if ids:
        t = triangles[ids]
        a, b, d = vertices[t].astype("d").transpose(1, 0, 2)
        edge1 = b - a
        edge2 = d - a
        q = np.array(loc) - a

        def dot(a, b):
            return np.einsum("ij,ij->i", a, b)

        ee, el, ll, qe, ql = (
            dot(edge1, edge1),
            dot(edge1, edge2),
            dot(edge2, edge2),
            dot(q, edge1),
            dot(q, edge2),
        )
        den = np.maximum(ee * ll - el * el, 1e-30)
        s = (ll * qe - el * ql) / den
        z = (ee * ql - el * qe) / den
        n = np.einsum("ij,ijk->ik", np.stack([1 - s - z, s, z], 1), normals[t])
        norm[ix] = n / np.maximum(np.linalg.norm(n, axis=1)[:, None], 1e-10)
    return depth, norm, mat, obj


def cameras(ref, kind, stock, lamp):
    cams = sc.build_camera_suite(
        kind,
        stock,
        lamp,
        ref["bounds_min"],
        ref["bounds_max"],
        ref["seat_box"],
        ref["console_box"],
    )
    if kind == "cab":
        sign = -1 if lamp == "tail" else 1
        lo, hi = ref["seat_box"]
        x = (lo[0] + hi[0]) / 2
        y = (lo[1] + hi[1]) / 2
        if stock == "D":
            eye = [sign * 6.86, 0, 2.15]
            target = [sign * 7.6, 0, 1.74]
        else:
            offset = {"A": 0.045, "C": 0.095}.get(stock, 0)
            eye = [x + sign * 0.05, y - sign * offset, 1.86]
            target = [x + sign * 0.71, y - sign * offset, 1.45]
        cams.append(dict(cams[-1], name="int_desk", eye=eye, target=target, fov_deg=55))
    return cams


def compare(source, candidate, kind, stock, lamp, parts):
    ref = sc.load_glb_geometry(source)
    test = sc.load_glb_geometry(candidate)
    if ref["seat_box"] != test["seat_box"] or not test["has_door_anim"]:
        raise ValueError("High preset changed the seat anchor or lost door clips")
    materials = {
        name: i + 1 for i, name in enumerate(sorted(set(ref["all_closed"][3])))
    }
    nodes = {name: i + 1 for i, name in enumerate(sorted(set(ref["all_closed"][4])))}
    changed_names = set(parts.split("|"))
    changed = np.array(
        [False] + [name.split(".")[0] in changed_names for name in nodes]
    )
    views = {}
    for cam in cameras(ref, kind, stock, lamp):
        depth, normal, material, node = render(ref, cam, materials, nodes)
        test_depth, test_normal, test_material, test_node = render(
            test, cam, materials, nodes
        )
        both = (material > 0) & (test_material > 0)
        union = (material > 0) | (test_material > 0)
        # Coincident, unchanged surfaces can swap ray hit order after BVH rebuild.
        ties = (abs(depth - test_depth) < 0.0002) & ~changed[node] & ~changed[test_node]
        bad = ((material > 0) ^ (test_material > 0)) | (
            both
            & (
                (abs(depth - test_depth) > 0.005)
                | ((normal * test_normal).sum(1) < math.cos(math.radians(15)))
                | ((material != test_material) & ~ties)
            )
        )
        views[cam["name"]] = 100 * int(bad.sum()) / max(1, int(union.sum()))
    return dict(views=views, triangles=test["triangles"])


if __name__ == "__main__":
    emit_json(compare(*parse_script_args()))
