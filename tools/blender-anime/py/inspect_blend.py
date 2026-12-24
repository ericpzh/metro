"""Headless JSON inspector & validator for Station Designer anime .blend files.

Allows AI agents to inspect collections, objects, modifiers, vertex/tri counts,
50-bone armature integrity, vertex groups, UV maps, and Phase 1/2 readiness in one call.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from mathutils import Vector

from common import load_game_manifest


def inspect_scene(blend_path: Path) -> dict[str, Any]:
    manifest = load_game_manifest()
    canonical_bones = set(manifest["boneNames"])
    depsgraph = bpy.context.evaluated_depsgraph_get()
    scene = bpy.context.scene

    collections: dict[str, list[str]] = {}
    for col in bpy.data.collections:
        collections[col.name] = [o.name for o in col.objects]

    objects_info: list[dict[str, Any]] = []
    warnings: list[str] = []

    armature = bpy.data.objects.get("Armature")
    armature_info: dict[str, Any] | None = None
    if armature and armature.type == "ARMATURE":
        bone_names = [b.name for b in armature.data.bones]
        missing = [b for b in manifest["boneNames"] if b not in bone_names]
        armature_info = {
            "name": armature.name,
            "boneCount": len(bone_names),
            "missingCanonicalBones": missing,
            "bodyKey": armature.get("metro_body_key"),
        }
        if missing:
            warnings.append(f"Armature missing {len(missing)} canonical bones")
    else:
        warnings.append("Missing canonical 'Armature' object")

    for obj in bpy.data.objects:
        entry: dict[str, Any] = {
            "name": obj.name,
            "type": obj.type,
            "collections": [c.name for c in obj.users_collection],
            "hideViewport": bool(obj.hide_viewport),
            "hideRender": bool(obj.hide_render),
            "modifiers": [m.type for m in obj.modifiers],
            "materials": [s.material.name for s in obj.material_slots if s.material],
        }
        if obj.type in ("MESH", "CURVE", "SURFACE"):
            eval_obj = obj.evaluated_get(depsgraph)
            me = eval_obj.to_mesh()
            if me is not None:
                try:
                    me.calc_loop_triangles()
                    entry["vertices"] = len(me.vertices)
                    entry["triangles"] = len(me.loop_triangles)
                    entry["uvMaps"] = [u.name for u in me.uv_layers]
                    if len(me.vertices) > 0:
                        ws = [obj.matrix_world @ v.co for v in me.vertices]
                        mn = [round(min(p[i] for p in ws), 4) for i in range(3)]
                        mx = [round(max(p[i] for p in ws), 4) for i in range(3)]
                        entry["worldBounds"] = {"min": mn, "max": mx}
                finally:
                    eval_obj.to_mesh_clear()
            vgroups = [vg.name for vg in obj.vertex_groups]
            entry["vertexGroupCount"] = len(vgroups)
            entry["canonicalGroupsMatched"] = sum(1 for g in vgroups if g in canonical_bones)
        objects_info.append(entry)

    kind = scene.get("metro_asset_kind")
    if kind == "hair" and "Hair" not in collections:
        warnings.append("Hair asset missing 'Hair' collection")
    if kind == "outfit" and "Outfit" not in collections:
        warnings.append("Outfit asset missing 'Outfit' collection")

    return {
        "ok": True,
        "blenderVersion": bpy.app.version_string,
        "file": str(blend_path),
        "assetKind": kind,
        "assetId": scene.get("metro_asset_id"),
        "sourceBody": scene.get("metro_source_body"),
        "armature": armature_info,
        "collections": collections,
        "objects": objects_info,
        "warnings": warnings,
    }


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if not argv:
        raise ValueError("Expected path to .blend file")
    blend_path = Path(argv[0]).resolve()
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    report = inspect_scene(blend_path)
    print("METRO_BLENDER_JSON:" + json.dumps(report))


if __name__ == "__main__":
    main()
