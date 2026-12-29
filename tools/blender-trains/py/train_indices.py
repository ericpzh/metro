"""Exact index cleanup for rigid, uncompressed Blender train exports."""

from collections import Counter, defaultdict

import numpy as np


def prune_collapsed_triangles(doc, binary):
    """Return rebuilt BIN payload and removed count. Leave all vertex streams intact."""
    primitives = [p for mesh in doc["meshes"] for p in mesh["primitives"]]
    groups = defaultdict(list)
    for p in primitives:
        if "indices" in p:
            groups[p["indices"]].append(p)
    views = doc["bufferViews"]
    accessors = doc["accessors"]
    owners = Counter(a.get("bufferView") for a in accessors)
    replacements = {}
    removed = 0
    for index, group in groups.items():
        # Node animation moves the whole leaf. Skinning and morphs could
        # separate coincident corners, so never prune deformable primitives.
        if any(p.get("mode", 4) != 4 or "targets" in p or "JOINTS_0" in p["attributes"]
               or "extensions" in p for p in group):
            continue
        positions = [accessors[p["attributes"]["POSITION"]] for p in group]
        idx = accessors[index]
        if any("sparse" in a or "bufferView" not in a for a in [idx, *positions]):
            continue
        vi = idx["bufferView"]
        iv = views[vi]
        dtype = {5121: "u1", 5123: "<u2", 5125: "<u4"}.get(idx["componentType"])
        if (not dtype or owners[vi] != 1 or "byteStride" in iv or idx.get("byteOffset", 0)
                or any(pos["componentType"] != 5126 or "byteStride" in views[pos["bufferView"]]
                       for pos in positions)):
            continue
        tris = np.frombuffer(binary, dtype, idx["count"], iv.get("byteOffset", 0)).reshape(-1, 3)
        # Blender shares index streams across wheels with different positions.
        # Every consumer must agree before we can remove a triangle.
        dead = np.ones(len(tris), dtype=bool)
        for pos in positions:
            pv = views[pos["bufferView"]]
            xyz = np.frombuffer(binary, "<f4", pos["count"] * 3,
                                pv.get("byteOffset", 0) + pos.get("byteOffset", 0)).reshape(-1, 3)
            a, b, c = xyz[tris].transpose(1, 0, 2)
            dead &= (a == b).all(1) | (b == c).all(1) | (c == a).all(1)
            if not dead.any():
                break
        if not dead.any() or dead.all():  # glTF requires nonempty accessors
            continue
        kept = tris[~dead]
        removed += (len(tris) - len(kept)) * len(group)
        idx["count"] = kept.size
        if "min" in idx:
            idx["min"] = [int(kept.min())]
        if "max" in idx:
            idx["max"] = [int(kept.max())]
        replacements[vi] = kept.tobytes()

    if not removed:
        return binary, 0
    return _pack_views(doc, binary, replacements), removed


def _pack_views(doc, binary, replacements):
    """Keep view IDs and metadata stable but store identical payloads once."""
    packed = bytearray()
    offsets = {}
    for i, view in enumerate(doc["bufferViews"]):
        start = view.get("byteOffset", 0)
        data = replacements.get(i)
        if data is None:
            data = bytes(binary[start:start + view["byteLength"]])
        if data not in offsets:
            offsets[data] = len(packed)
            packed.extend(data)
            packed.extend(bytes(-len(packed) % 4))
        view.update(byteOffset=offsets[data], byteLength=len(data))
    doc["buffers"][0]["byteLength"] = len(packed)
    return packed


def compact_train_buffers(doc, binary):
    """Merge byte-identical vertex records in private, tightly packed Blender streams."""
    primitives = [p for mesh in doc["meshes"] for p in mesh["primitives"]]
    accessors = doc["accessors"]
    views = doc["bufferViews"]
    owners = Counter(a.get("bufferView") for a in accessors)
    uses = Counter(i for p in primitives for i in [*p["attributes"].values(), p.get("indices")])
    for p in primitives:
        for target in p.get("targets", []):
            uses.update(target.values())
    for anim in doc.get("animations", []):
        for sampler in anim["samplers"]:
            uses.update([sampler["input"], sampler["output"]])

    replacements = {}
    for p in primitives:
        if "indices" not in p or "targets" in p or "extensions" in p:
            continue
        ids = [*p["attributes"].values(), p["indices"]]
        if any(uses[i] != 1 for i in ids):
            continue
        streams = [accessors[i] for i in ids]
        if any("sparse" in a or a.get("byteOffset", 0) or "bufferView" not in a
               or owners[a["bufferView"]] != 1 or "byteStride" in views[a["bufferView"]]
               for a in streams):
            continue
        idx = streams[-1]
        dtype = {5121: "u1", 5123: "<u2", 5125: "<u4"}.get(idx["componentType"])
        if not dtype:
            continue
        arrays = []
        for a in streams:
            view = views[a["bufferView"]]
            arrays.append(np.frombuffer(binary, "u1", view["byteLength"],
                                        view.get("byteOffset", 0)).reshape(a["count"], -1))
        # Include every attribute, even signed zero bits, UVs and split normals.
        rows = np.hstack(arrays[:-1])
        keys = rows.view(np.dtype((np.void, rows.shape[1]))).ravel()
        _, first, inverse = np.unique(keys, return_index=True, return_inverse=True)
        if len(first) == len(rows):
            continue
        # Preserve original order of first occurrences.
        order = first.argsort()
        keep = first[order]
        remap = order.argsort()[inverse.ravel()]
        indices = arrays[-1].view(dtype).ravel()
        mapped = remap[indices].astype(dtype)
        for a, array in zip(streams[:-1], arrays[:-1]):
            a["count"] = len(keep)
            replacements[a["bufferView"]] = array[keep].tobytes()
        replacements[idx["bufferView"]] = mapped.tobytes()
        if "min" in idx:
            idx["min"] = [int(mapped.min())]
        if "max" in idx:
            idx["max"] = [int(mapped.max())]
    return _pack_views(doc, binary, replacements)
