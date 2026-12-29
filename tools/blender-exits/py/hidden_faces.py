"""Remove buried faces on export copies, after each tier's modifiers."""
from collections import Counter

import bmesh
import bpy
import numpy as np

from common import is_glass_object, is_sign_object


def convex_planes(tris):
    """Accept only closed, consistently wound convex shells (including split UV seams)."""
    edges = Counter()
    for tri in tris:
        a, b, c = map(tuple, tri)
        edges.update(((a, b), (b, c), (c, a)))
    if any(n != 1 or edges[b, a] != 1 for (a, b), n in edges.items()):
        return None
    normals = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    lengths = np.linalg.norm(normals, axis=1)
    if np.min(lengths) < 1e-10:
        return None
    normals /= lengths[:, None]
    offsets = (normals * tris[:, 0]).sum(axis=1)
    distances = tris.reshape(-1, 3) @ normals.T - offsets
    if distances.max() > 1e-8 or distances.min(axis=0).max() > -1e-5:
        return None
    return normals, offsets


def cull_hidden_faces(objects):
    groups = {True: [], False: []}
    dg = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        if (is_glass_object(obj) or is_sign_object(obj) or obj.animation_data or obj.parent
                or obj.data.shape_keys or obj.name.startswith("exit-concrete-base")
                or not obj.data.materials or any(not m or m.diffuse_color[3] < 1
                    or m.blend_method == "BLEND" for m in obj.data.materials)):
            continue
        evaluated = obj.evaluated_get(dg)
        mesh = evaluated.data
        if not mesh.polygons:
            continue
        world = np.array(evaluated.matrix_world)
        points = np.array([v.co[:] for v in mesh.vertices]) @ world[:3, :3].T + world[:3, 3]
        tris = points[[t.vertices[:] for t in mesh.loop_triangles]]
        groups[bool(obj.get("metro_threshold"))].append((obj, tris))

    # Threshold counter-scales independently of the body on stretched exits.
    empty = []
    for group in groups.values():
        solids = []
        for obj, tris in group:
            # Imported trim, grates and rails often pack many disjoint boxes
            # in a single mesh. Never infer solidity from a bounding box.
            stride = 12 if len(tris) % 12 == 0 else len(tris)
            if stride > 64:
                continue
            for start in range(0, len(tris), stride):
                shell = tris[start:start + stride]
                planes = convex_planes(shell)
                if planes:
                    solids.append((obj, start, shell.min(axis=(0, 1)), shell.max(axis=(0, 1)), *planes))
        for obj, tris in group:
            # Don't change the input to LOD collapse or recompute smooth shading.
            mesh = obj.data
            if obj.modifiers or any(p.use_smooth for p in mesh.polygons):
                continue
            directions = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
            directions /= np.maximum(np.linalg.norm(directions, axis=1, keepdims=True), 1e-15)
            hidden = np.zeros(len(tris), dtype=bool)
            lo, hi = tris.min(axis=(0, 1)), tris.max(axis=(0, 1))
            for other, start, lower, upper, normals, offsets in solids:
                if np.any(hi < lower - 1e-6) or np.any(lo > upper + 1e-6):
                    continue
                # All corners inside AND outward side inside. At flush contacts
                # this rejects coincident exterior faces with the same normal.
                inside = (tris @ normals.T - offsets).max(axis=1)
                covered = ((inside <= 1e-6) & (inside + 1e-5 * (directions @ normals.T) < -1e-6)).all(axis=1)
                if other == obj:
                    covered[start:start + len(normals)] = False
                hidden |= covered
            if hidden.all():
                empty.append(obj)
                continue
            if not hidden.any():
                continue
            keep = {t.polygon_index for t, buried in zip(mesh.loop_triangles, hidden) if not buried}
            if len(keep) == len(mesh.polygons):
                continue
            if mesh.users > 1:
                mesh = obj.data = mesh.copy()
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
            bm.to_mesh(mesh)
            bm.free()
    for obj in empty:
        objects.remove(obj)
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.view_layer.update()
