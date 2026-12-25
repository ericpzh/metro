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

from anime_face import apply_anime_face_to_mannequin
from common import (
    MODEL_PUBLIC_ROOT,
    STAGING_ROOT,
    TEMPLATES_DIR,
    compute_head_metrics_blender,
    create_anime_material,
    create_canonical_armature,
    create_studio_rig,
    ensure_collection,
    export_selected_glb,
    extract_evaluated_mesh_for_anpm,
    get_body_def,
    import_anpm_as_mesh_object,
    load_game_manifest,
    load_staging_manifest,
    reset_scene,
    save_staging_manifest,
    write_anpm,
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


def build_single_template(manifest: dict, body_key: str) -> tuple[Path, dict]:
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
    TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    raw_atlas_path = MODEL_PUBLIC_ROOT / entry["atlas"]
    face_atlas_path = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"

    mannequin = import_anpm_as_mesh_object(
        MODEL_PUBLIC_ROOT / entry["mesh"],
        name="MannequinBody",
        bone_names=bone_names,
        armature_obj=arm_obj,
        material=None,
        collection=ref_col,
    )
    # Apply reference-matched Genshin anime head/jaw/chin/nose + sculpted ears & atlas art
    apply_anime_face_to_mannequin(
        mannequin,
        atlas_in_path=raw_atlas_path,
        atlas_out_path=face_atlas_path,
        body_key=body_key,
        uv_u_scale=1.0,
    )
    body_mat = create_anime_material(
        f"MannequinMat_{body_key}",
        image_path=face_atlas_path,
    )
    mannequin.data.materials.clear()
    mannequin.data.materials.append(body_mat)
    mannequin["metro_body_key"] = body_key
    mannequin["metro_role"] = "mannequin"
    mannequin["metro_anime_face"] = "genshin-ref-v1"

    # Stage clean anime-face tee-shorts mannequin body so export_hair.py renders and
    # /anime-people.html Side-by-Side 3D view immediately show the updated anime face!
    out_dir = STAGING_ROOT / "outfits"
    out_dir.mkdir(parents=True, exist_ok=True)
    extracted = extract_evaluated_mesh_for_anpm([mannequin], bone_names, default_taper=0.0)
    anpm_path = out_dir / f"tee-shorts-{body_key}.mesh.bin"
    glb_path = out_dir / f"tee-shorts-{body_key}.glb"
    staged_atlas = out_dir / f"tee-shorts-{body_key}.atlas.png"
    import shutil
    shutil.copy2(face_atlas_path, staged_atlas)
    write_anpm(
        anpm_path,
        positions_three=extracted["positions"],
        normals_three=extracted["normals"],
        uv0_three=extracted["uv0"],
        uv1_three=extracted["uv1"],
        skin_indices=extracted["skin_indices"],
        skin_weights=extracted["skin_weights"],
        triangles=extracted["triangles"],
    )
    export_selected_glb([mannequin], glb_path, armature_obj=arm_obj)
    staged_variant = {
        "body": body_key,
        "mesh": anpm_path.relative_to(STAGING_ROOT).as_posix(),
        "atlas": staged_atlas.relative_to(STAGING_ROOT).as_posix(),
        "glb": glb_path.relative_to(STAGING_ROOT).as_posix(),
        "vertices": len(extracted["positions"]),
        "triangles": len(extracted["triangles"]),
    }

    # Pre-create canonical AnimeHairRamp material so hair authors can assign it immediately
    create_anime_material(
        "AnimeHairMat",
        image_path=MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"],
    )

    build_scalp_and_hat_guides(body_def, ref_col)
    create_studio_rig(body_def, studio_col, head_focus=False)

    out_path = TEMPLATES_DIR / f"mannequin-{body_key}.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(out_path))
    return out_path, staged_variant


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
        staged_anpm = STAGING_ROOT / "outfits" / f"tee-shorts-{body_key}.mesh.bin"
        staged_atlas = TEMPLATES_DIR / f"mannequin-{body_key}_atlas.png"
        entry = next(
            o for o in manifest["outfitMeshes"]
            if o["body"] == body_key and o["outfitId"] == "tee-shorts"
        )
        mesh_src = staged_anpm if staged_anpm.exists() else (MODEL_PUBLIC_ROOT / entry["mesh"])
        atlas_src = staged_atlas if staged_atlas.exists() else (MODEL_PUBLIC_ROOT / entry["atlas"])
        mat = create_anime_material(f"MannequinMat_{body_key}", atlas_src)
        mesh_obj = import_anpm_as_mesh_object(
            mesh_src,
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
    tee_variants = {}
    for body_key in ("woman", "man", "boy", "girl"):
        p, variant = build_single_template(manifest, body_key)
        built.append(str(p))
        tee_variants[body_key] = variant

    # Register anime-face tee-shorts mannequin in staging manifest so /anime-people.html
    # shows the updated anime face live in Blender / Side-by-Side 3D view!
    staging = load_staging_manifest()
    tee_def = next((o for o in manifest["outfitDefs"] if o["id"] == "tee-shorts"), None)
    staging["outfits"]["tee-shorts"] = {
        "id": "tee-shorts",
        "label": tee_def["label"] if tee_def else "Cotton T-shirt & shorts",
        "sourceBlend": "blender/anime-people/templates/mannequin-woman.blend",
        "sourceBody": "woman",
        "atlas": tee_variants["woman"]["atlas"],
        "atlasSource": "anime-face-template",
        "vertices": tee_variants["woman"]["vertices"],
        "triangles": tee_variants["woman"]["triangles"],
        "transferredWeights": False,
        "warnings": [],
        "variants": tee_variants,
        "renders": staging["outfits"].get("tee-shorts", {}).get("renders", {}),
    }
    save_staging_manifest(staging)

    lineup = build_lineup_template(manifest)
    built.append(str(lineup))
    print("METRO_BLENDER_JSON:" + json.dumps({"ok": True, "templates": built}))


if __name__ == "__main__":
    main()
