"""Generate canonical 50-bone mannequin .blend templates for all 4 bodies.

Creates:
- blender/anime-people/templates/mannequin-woman.blend
- blender/anime-people/templates/mannequin-man.blend
- blender/anime-people/templates/mannequin-boy.blend
- blender/anime-people/templates/mannequin-girl.blend
- blender/anime-people/templates/mannequins-all.blend
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bmesh
import bpy
from mathutils import Vector

from common import (
    MODEL_PUBLIC_ROOT,
    TEMPLATES_DIR,
    compute_head_metrics_blender,
    create_anime_material,
    create_canonical_armature,
    create_studio_rig,
    ensure_collection,
    get_body_def,
    import_anpm_as_mesh_object,
    load_game_manifest,
    reset_scene,
)

# Clean neutral short-sleeve / shorts reference outfit per body so limbs & neckline are clear
MANNEQUIN_OUTFIT = {
    "woman": "tee-shorts",
    "man": "tee-shorts",
    "boy": "tee-shorts",
    "girl": "tee-shorts",
}


def build_scalp_and_hat_guides(
    body_def: dict,
    collection: bpy.types.Collection,
) -> tuple[bpy.types.Object, bpy.types.Object]:
    """Create non-exported ScalpGuide and HatCompressCage guides around the head."""
    hm = compute_head_metrics_blender(body_def)
    head_z = hm["head"].z
    crown_z = hm["crown_z"]
    center_z = 0.5 * (head_z + crown_z) + 0.015
    rx = hm["head_depth"] * 0.78
    ry = hm["head_depth"] * 0.84
    rz = max(0.085, (crown_z - head_z) * 0.44)

    # ScalpGuide wireframe ellipsoid
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz + center_z))
    scalp_mesh = bpy.data.meshes.new("ScalpGuideMesh")
    bm.to_mesh(scalp_mesh)
    bm.free()
    scalp_obj = bpy.data.objects.new("ScalpGuide", scalp_mesh)
    scalp_obj.display_type = "WIRE"
    scalp_obj.hide_render = True
    collection.objects.link(scalp_obj)

    # HatCompressCage (marks crown compression plane for hat-compressed hair)
    hat_z = crown_z - hm["head_height"] * 0.28
    bm2 = bmesh.new()
    bmesh.ops.create_cone(
        bm2,
        cap_ends=True,
        cap_tris=False,
        segments=24,
        radius1=rx * 1.18,
        radius2=rx * 1.02,
        depth=hm["head_height"] * 0.32,
    )
    for v in bm2.verts:
        v.co.z += hat_z + hm["head_height"] * 0.14
    hat_mesh = bpy.data.meshes.new("HatCompressCageMesh")
    bm2.to_mesh(hat_mesh)
    bm2.free()
    hat_obj = bpy.data.objects.new("HatCompressCage", hat_mesh)
    hat_obj.display_type = "WIRE"
    hat_obj.hide_render = True
    hat_obj.hide_viewport = True
    collection.objects.link(hat_obj)

    return scalp_obj, hat_obj


def build_single_template(manifest: dict, body_key: str) -> Path:
    reset_scene()
    body_def = get_body_def(manifest, body_key)
    bone_names = manifest["boneNames"]

    ref_col = ensure_collection("Reference")
    studio_col = ensure_collection("StudioRig")

    arm_obj = create_canonical_armature(body_def, name="Armature", collection=ref_col)

    outfit_id = MANNEQUIN_OUTFIT.get(body_key, "tee-shorts")
    entry = next(
        o for o in manifest["outfitMeshes"]
        if o["body"] == body_key and o["outfitId"] == outfit_id
    )
    body_mat = create_anime_material(
        f"MannequinMat_{body_key}",
        image_path=MODEL_PUBLIC_ROOT / entry["atlas"],
    )
    mannequin = import_anpm_as_mesh_object(
        MODEL_PUBLIC_ROOT / entry["mesh"],
        name="MannequinBody",
        bone_names=bone_names,
        armature_obj=arm_obj,
        material=body_mat,
        collection=ref_col,
    )
    mannequin["metro_body_key"] = body_key
    mannequin["metro_role"] = "mannequin"

    # Pre-create canonical AnimeHairRamp material so hair authors can assign it immediately
    create_anime_material(
        "AnimeHairMat",
        image_path=MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"],
    )

    build_scalp_and_hat_guides(body_def, ref_col)
    create_studio_rig(body_def, studio_col, head_focus=False)

    TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    out_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_path))
    return out_path


def build_lineup_template(manifest: dict) -> Path:
    reset_scene()
    bone_names = manifest["boneNames"]
    lineup_col = ensure_collection("Mannequins")
    studio_col = ensure_collection("StudioRig")

    offsets = {"woman": -0.9, "man": -0.3, "boy": 0.35, "girl": 0.9}
    for body_key, x_off in offsets.items():
        body_def = get_body_def(manifest, body_key)
        arm = create_canonical_armature(body_def, name=f"Armature_{body_key}", collection=lineup_col)
        arm.location.x = x_off
        entry = next(
            o for o in manifest["outfitMeshes"]
            if o["body"] == body_key and o["outfitId"] == "tee-shorts"
        )
        mat = create_anime_material(f"MannequinMat_{body_key}", MODEL_PUBLIC_ROOT / entry["atlas"])
        mesh_obj = import_anpm_as_mesh_object(
            MODEL_PUBLIC_ROOT / entry["mesh"],
            name=f"Mannequin_{body_key}",
            bone_names=bone_names,
            armature_obj=arm,
            material=mat,
            collection=lineup_col,
        )
        mesh_obj["metro_body_key"] = body_key

    create_studio_rig(get_body_def(manifest, "woman"), studio_col, head_focus=False)
    out_path = TEMPLATES_DIR / "mannequins-all.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_path))
    return out_path


def main() -> None:
    manifest = load_game_manifest()
    built = []
    for body_key in ("woman", "man", "boy", "girl"):
        p = build_single_template(manifest, body_key)
        built.append(str(p))
    lineup = build_lineup_template(manifest)
    built.append(str(lineup))
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "templates": built}))


if __name__ == "__main__":
    main()
