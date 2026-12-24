"""Scaffold a Phase 1 hair or Phase 2 outfit .blend working file from the canonical mannequin template.

Usage (via tools/blender-anime/cli.mjs):
  blender --background --python scaffold.py -- --kind hair --id F01 --body woman [--from-current] [--overwrite]
  blender --background --python scaffold.py -- --kind outfit --id burgundy-sand --body woman [--from-current] [--overwrite]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from mathutils import Vector

from common import (
    HAIR_SRC_DIR,
    MODEL_PUBLIC_ROOT,
    OUTFIT_SRC_DIR,
    TEMPLATES_DIR,
    compute_head_metrics_blender,
    create_anime_material,
    ensure_collection,
    get_body_def,
    import_anpm_as_mesh_object,
    load_game_manifest,
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--kind", choices=["hair", "outfit"], required=True)
    p.add_argument("--id", required=True)
    p.add_argument("--body", choices=["woman", "man", "boy", "girl"], default=None)
    p.add_argument("--from-current", action="store_true")
    p.add_argument("--overwrite", action="store_true")
    p.add_argument("--out", default=None)
    return p.parse_args(argv)


def parse_hair_code(code: str) -> tuple[bool, int, str]:
    c = code.strip().upper()
    if len(c) != 3 or c[0] not in ("F", "M") or not c[1:].isdigit():
        raise ValueError(f"Hair code must be F01..F10 or M01..M10, got '{code}'")
    idx = int(c[1:]) - 1
    if idx < 0 or idx > 9:
        raise ValueError(f"Hair index out of range: '{code}'")
    return (c[0] == "M", idx, c)


def add_starter_hair_curve(
    body_def: dict,
    hair_col: bpy.types.Collection,
    hair_mat: bpy.types.Material,
) -> bpy.types.Object:
    """Create a tapered Bezier curve strand using Blender's anime Curve-to-Mesh hair workflow."""
    hm = compute_head_metrics_blender(body_def)
    crown_z = hm["crown_z"]
    head_z = hm["head"].z

    # Shared cross-section bevel profile (diamond/almond strand profile)
    prof_curve = bpy.data.curves.new("HairStrandProfile", type="CURVE")
    prof_curve.dimensions = "2D"
    sp = prof_curve.splines.new("POLY")
    pts = [(-0.022, 0.0, 0.0, 1.0), (0.0, 0.009, 0.0, 1.0), (0.022, 0.0, 0.0, 1.0), (0.0, -0.005, 0.0, 1.0)]
    sp.points.add(len(pts) - 1)
    for i, co in enumerate(pts):
        sp.points[i].co = co
    sp.use_cyclic_u = True
    prof_obj = bpy.data.objects.new("HairStrandProfile", prof_curve)
    prof_obj.hide_render = True
    prof_obj.hide_viewport = True
    ensure_collection("Reference").objects.link(prof_obj)

    curve = bpy.data.curves.new("StarterStrand", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 8
    curve.bevel_mode = "OBJECT"
    curve.bevel_object = prof_obj
    curve.use_fill_caps = True
    if hasattr(curve, "use_uv_as_generated"):
        curve.use_uv_as_generated = False

    spline = curve.splines.new("BEZIER")
    spline.bezier_points.add(2)
    coords = [
        (Vector((0.0, -0.01, crown_z + 0.005)), 0.7),
        (Vector((0.0, -hm["head_depth"] * 0.92, crown_z - hm["head_height"] * 0.22)), 1.0),
        (Vector((0.0, -hm["head_depth"] * 0.96, head_z + hm["head_height"] * 0.35)), 0.08),
    ]
    for i, (co, rad) in enumerate(coords):
        bp = spline.bezier_points[i]
        bp.co = co
        bp.radius = rad
        bp.handle_left_type = "AUTO"
        bp.handle_right_type = "AUTO"

    obj = bpy.data.objects.new("StarterBangStrand", curve)
    obj.data.materials.append(hair_mat)
    hair_col.objects.link(obj)
    return obj


def main() -> None:
    args = parse_args()
    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    if args.kind == "hair":
        is_male, cut_idx, norm_code = parse_hair_code(args.id)
        body_key = args.body or ("man" if is_male else "woman")
        out_path = Path(args.out) if args.out else (HAIR_SRC_DIR / f"{norm_code}.blend")
    else:
        outfit_def = next((o for o in manifest["outfitDefs"] if o["id"] == args.id), None)
        if outfit_def is None:
            raise ValueError(f"Unknown outfit id: '{args.id}'")
        body_key = args.body or ("woman" if outfit_def.get("eligibleWoman") else "man")
        out_path = Path(args.out) if args.out else (OUTFIT_SRC_DIR / f"{args.id}.blend")

    if out_path.exists() and not args.overwrite:
        raise FileExistsError(f"File already exists: {out_path} (pass --overwrite to replace)")

    template_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    if not template_path.exists():
        raise FileNotFoundError(
            f"Missing mannequin template {template_path}. Run `npm run blender:init-templates` first."
        )

    bpy.ops.wm.open_mainfile(filepath=str(template_path))
    body_def = get_body_def(manifest, body_key)
    arm_obj = bpy.data.objects.get("Armature")
    scene = bpy.context.scene
    scene["metro_asset_kind"] = args.kind
    scene["metro_asset_id"] = norm_code if args.kind == "hair" else args.id
    scene["metro_source_body"] = body_key

    if args.kind == "hair":
        hair_col = ensure_collection("Hair")
        hair_mat = bpy.data.materials.get("AnimeHairMat") or create_anime_material(
            "AnimeHairMat", MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"]
        )
        # Always import current procedural hair into CurrentReference for direct silhouette comparison
        cur_entry = next(
            (h for h in manifest["hairs"] if h["body"] == body_key and h["cutIndex"] == cut_idx and not h["hatCompressed"]),
            None,
        )
        if cur_entry is not None:
            cur_col = ensure_collection("CurrentReference")
            cur_obj = import_anpm_as_mesh_object(
                MODEL_PUBLIC_ROOT / cur_entry["mesh"],
                name=f"Current_{norm_code}",
                bone_names=bone_names,
                armature_obj=arm_obj,
                material=hair_mat,
                collection=cur_col,
            )
            cur_obj.hide_render = True
            if args.from_current:
                # Duplicate into editable Hair collection so artist/agent can sculpt directly from current mesh
                dup = cur_obj.copy()
                dup.data = cur_obj.data.copy()
                dup.name = f"{norm_code}_Mesh"
                dup.hide_render = False
                hair_col.objects.link(dup)
                cur_obj.hide_viewport = True
            else:
                cur_obj.display_type = "WIRE"
                add_starter_hair_curve(body_def, hair_col, hair_mat)
        else:
            add_starter_hair_curve(body_def, hair_col, hair_mat)
    else:
        outfit_col = ensure_collection("Outfit")
        cur_entry = next(
            (o for o in manifest["outfitMeshes"] if o["body"] == body_key and o["outfitId"] == args.id),
            None,
        )
        atlas_path = (MODEL_PUBLIC_ROOT / cur_entry["atlas"]) if cur_entry else None
        outfit_mat = create_anime_material(f"OutfitMat_{args.id}", image_path=atlas_path)

        if cur_entry is not None:
            cur_col = ensure_collection("CurrentReference")
            cur_obj = import_anpm_as_mesh_object(
                MODEL_PUBLIC_ROOT / cur_entry["mesh"],
                name=f"Current_{args.id}",
                bone_names=bone_names,
                armature_obj=arm_obj,
                material=outfit_mat,
                collection=cur_col,
            )
            cur_obj.hide_render = True
            if args.from_current:
                dup = cur_obj.copy()
                dup.data = cur_obj.data.copy()
                dup.name = f"{args.id}_Body"
                dup.hide_render = False
                outfit_col.objects.link(dup)
                cur_obj.hide_viewport = True
                # Hide MannequinBody so Outfit is clearly visible
                mannequin = bpy.data.objects.get("MannequinBody")
                if mannequin:
                    mannequin.hide_viewport = True
            else:
                cur_obj.display_type = "WIRE"
                # Copy MannequinBody into Outfit as starting base mesh for layered clothing modeling
                mannequin = bpy.data.objects.get("MannequinBody")
                if mannequin is not None:
                    base_copy = mannequin.copy()
                    base_copy.data = mannequin.data.copy()
                    base_copy.name = f"{args.id}_BaseBody"
                    base_copy.data.materials.clear()
                    base_copy.data.materials.append(outfit_mat)
                    outfit_col.objects.link(base_copy)
                    mannequin.hide_viewport = True

    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out_path))
    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "kind": args.kind,
        "id": scene["metro_asset_id"],
        "body": body_key,
        "path": str(out_path),
        "fromCurrent": bool(args.from_current),
    }))


if __name__ == "__main__":
    main()
