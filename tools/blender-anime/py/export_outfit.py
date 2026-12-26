"""Phase 2 Exporter: Blender outfit (.blend) -> staged ANPM (.mesh.bin) + 2048 atlas PNG + GLB + 4-angle renders.

Pipeline steps:
1. Collect all renderable meshes in the `Outfit` collection.
2. For any object missing canonical 50-bone vertex groups, auto-transfer weights from `MannequinBody`
   via Blender's DATA_TRANSFER modifier (POLYINTERP_NEAREST).
3. Resolve the outfit's 2048x2048 sRGB atlas PNG (either from the assigned ShaderNodeTexImage or
   a sibling `<outfitId>_atlas.png`, or fall back to current procedural atlas if unchanged).
4. Fit across requested target bodies (woman / man / boy / girl) using proportional landmark scaling.
5. Write ANPM v1 .mesh.bin + .atlas.png + .glb + 4-angle studio renders into `.preview/blender-anime/`.
6. Update `.preview/blender-anime/manifest.json` (never touches in-game files).
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from mathutils import Vector

from anime_face import (
    fit_body_position_landmark,
    replace_head_mesh_with_anime_face,
)
from anime_hand_fix import fix_hand_palm_and_wrist, weld_continuous_bare_arms_in_blender
from anime_seated_drape import compute_seated_skirt_morphs, refine_skirt_bend_mesh
from common import (
    BODY_PROPORTIONS,
    MODEL_PUBLIC_ROOT,
    REPO_ROOT,
    STAGING_ROOT,
    attach_inverted_hull_outline,
    blender_to_three_pos,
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
    render_turnaround,
    reset_scene,
    save_staging_entry,
    three_to_blender_pos,
    write_anpm,
)


# Phase 3 Model Upgrade: adult business suits & adult tailored trench are adult-only (woman, man)
ADULT_ONLY_OUTFITS = frozenset({
    "navy-suit",
    "charcoal-suit",
    "beige-blazer",
    "street-suit",
    "street-trench",
})


def _load_swap_in_bodies(outfit_id: str) -> list[str]:
    """Read optional .preview/genshin-human-ref/compare-data.js to pick up unisex swap inBodies."""
    js_path = REPO_ROOT / ".preview" / "genshin-human-ref" / "compare-data.js"
    if not js_path.exists():
        return []
    try:
        raw = js_path.read_text(encoding="utf-8").strip()
        eq = raw.find("=")
        if eq == -1:
            return []
        payload = raw[eq + 1 :].strip()
        if payload.endswith(";"):
            payload = payload[:-1].strip()
        data = json.loads(payload)
        for sw in data.get("outfitSwaps", []):
            if sw.get("outId") == outfit_id:
                return [b for b in sw.get("inBodies", []) if b in ("woman", "man", "boy", "girl")]
    except Exception:
        return []
    return []


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--blend", required=True)
    p.add_argument("--outfit", required=True, help="Outfit id from manifest.outfitDefs")
    p.add_argument("--bodies", default=None, help="Comma-separated target bodies (default: all eligible bodies)")
    p.add_argument("--no-render", action="store_true")
    p.add_argument("--render-size", type=int, default=2048)
    return p.parse_args(argv)


def transfer_weights_from_mannequin(
    target_obj: bpy.types.Object,
    mannequin_obj: bpy.types.Object,
    bone_names: list[str],
) -> bool:
    """Transfer 50-bone vertex weights from MannequinBody onto an unweighted garment mesh."""
    existing = {vg.name for vg in target_obj.vertex_groups}
    if existing.intersection(bone_names):
        return False

    for bn in bone_names:
        if bn not in target_obj.vertex_groups:
            target_obj.vertex_groups.new(name=bn)

    mod = target_obj.modifiers.new(name="AutoWeightTransfer", type="DATA_TRANSFER")
    mod.object = mannequin_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"

    bpy.context.view_layer.objects.active = target_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return True


def resolve_atlas_image(
    outfit_objs: list[bpy.types.Object],
    blend_path: Path,
    outfit_id: str,
    manifest: dict[str, Any],
    source_body: str,
    dest_path: Path,
) -> tuple[Path, str]:
    """Find and save/copy the outfit atlas PNG to dest_path. Returns (dest_path, source_note)."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)

    # 1. Check sibling `<outfitId>_atlas.png` next to .blend
    sibling = blend_path.parent / f"{outfit_id}_atlas.png"
    if sibling.exists():
        shutil.copy2(sibling, dest_path)
        return dest_path, "sibling-png"

    # 2. Check active material image texture on any Outfit object
    for obj in outfit_objs:
        for slot in obj.material_slots:
            mat = slot.material
            if mat and mat.node_tree:
                for node in mat.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image is not None:
                        img = node.image
                        if img.packed_file is not None or not img.filepath:
                            img.filepath_raw = str(dest_path)
                            img.file_format = "PNG"
                            img.save()
                            return dest_path, "packed-image"
                        src_file = Path(bpy.path.abspath(img.filepath))
                        if src_file.exists():
                            shutil.copy2(src_file, dest_path)
                            return dest_path, "material-image"

    # 3. Fallback to current procedural atlas for this outfit/body
    cur = next(
        (o for o in manifest["outfitMeshes"] if o["outfitId"] == outfit_id and o["body"] == source_body),
        None,
    )
    if cur is not None:
        shutil.copy2(MODEL_PUBLIC_ROOT / cur["atlas"], dest_path)
        return dest_path, "fallback-current-atlas"

    raise FileNotFoundError(f"No atlas texture found for outfit '{outfit_id}'")


def fit_body_position(
    p_three: tuple[float, float, float],
    src_body: str,
    dst_body: str,
) -> tuple[float, float, float]:
    """Piecewise landmark body fitting (0 -> knee -> hip -> shoulder -> chin -> crown)."""
    return fit_body_position_landmark(p_three, src_body, dst_body)


def _load_and_extract_source_blend(
    blend_path: Path,
    outfit_id: str,
    manifest: dict[str, Any],
    bone_names: list[str],
    out_dir: Path,
    atlas_stem: str,
) -> dict[str, Any]:
    """Open a source outfit .blend, transfer weights if needed, extract mesh, and stage atlas PNG."""
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    source_body = str(bpy.context.scene.get("metro_source_body", "woman"))
    mannequin = bpy.data.objects.get("MannequinBody")

    outfit_col = bpy.data.collections.get("Outfit")
    if outfit_col is None:
        raise ValueError(f"{blend_path.name} is missing an 'Outfit' collection")

    outfit_objs = [
        o for o in outfit_col.all_objects
        if o.type in ("MESH", "CURVE", "SURFACE", "META") and not o.hide_render
    ]
    if not outfit_objs:
        raise ValueError(f"{blend_path.name}: 'Outfit' collection contains no renderable mesh objects")

    transferred_any = False
    if mannequin is not None:
        for obj in outfit_objs:
            if obj.type == "MESH":
                if transfer_weights_from_mannequin(obj, mannequin, bone_names):
                    transferred_any = True
        arm_obj_src = bpy.data.objects.get("Armature")
        outfit_objs = weld_continuous_bare_arms_in_blender(
            outfit_objs, mannequin, arm_obj_src, bone_names
        )

    extracted = extract_evaluated_mesh_for_anpm(outfit_objs, bone_names, default_taper=0.0)
    if len(extracted["triangles"]) == 0:
        raise ValueError(f"{blend_path.name}: evaluated Outfit collection has 0 triangles")

    atlas_dest = out_dir / f"{atlas_stem}.atlas.png"
    _, atlas_source = resolve_atlas_image(outfit_objs, blend_path, atlas_stem, manifest, source_body, atlas_dest)
    return {
        "blend_path": blend_path,
        "source_body": source_body,
        "extracted": extracted,
        "atlas_dest": atlas_dest,
        "atlas_source": atlas_source,
        "transferred_any": transferred_any,
    }


def main() -> None:
    args = parse_args()
    blend_path = Path(args.blend).resolve()
    if not blend_path.exists():
        raise FileNotFoundError(f"Blend file not found: {blend_path}")

    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]
    outfit_def = next((o for o in manifest["outfitDefs"] if o["id"] == args.outfit), None)
    if outfit_def is None:
        raise ValueError(f"Unknown outfit id: '{args.outfit}'")

    out_dir = STAGING_ROOT / "outfits"
    out_dir.mkdir(parents=True, exist_ok=True)

    primary = _load_and_extract_source_blend(
        blend_path, args.outfit, manifest, bone_names, out_dir, args.outfit
    )
    source_body = primary["source_body"]
    extracted = primary["extracted"]
    atlas_dest = primary["atlas_dest"]
    atlas_source = primary["atlas_source"]
    transferred_any = primary["transferred_any"]

    # Optional sex-matched companion blend (e.g. trail-man.blend alongside trail.blend)
    companion: dict[str, Any] | None = None
    companion_bodies: set[str] = set()
    if source_body in ("woman", "girl"):
        male_blend = blend_path.parent / f"{args.outfit}-man.blend"
        if male_blend.exists():
            companion = _load_and_extract_source_blend(
                male_blend, args.outfit, manifest, bone_names, out_dir, f"{args.outfit}-man"
            )
            companion_bodies = {"man", "boy"}
    elif source_body in ("man", "boy"):
        female_blend = blend_path.parent / f"{args.outfit}-woman.blend"
        if female_blend.exists():
            companion = _load_and_extract_source_blend(
                female_blend, args.outfit, manifest, bone_names, out_dir, f"{args.outfit}-woman"
            )
            companion_bodies = {"woman", "girl"}

    if args.bodies:
        target_bodies = [b.strip() for b in args.bodies.split(",") if b.strip()]
    else:
        elig = outfit_def.get("eligible") or {}
        swap_bodies = _load_swap_in_bodies(args.outfit)
        target_bodies = [
            b for b in ("woman", "man", "boy", "girl")
            if (elig.get(b) or outfit_def.get(f"eligible{b.capitalize()}") or (b in swap_bodies))
            and not (args.outfit in ADULT_ONLY_OUTFITS and b in ("boy", "girl"))
        ]
        if not target_bodies:
            target_bodies = [source_body]

    staging = load_staging_manifest()
    outfit_entry: dict[str, Any] = staging["outfits"].get(args.outfit, {})
    if not args.bodies and "variants" in outfit_entry:
        # Remove stale variants outside target_bodies (e.g. child variants on adult-only suits)
        for stale_b in list(outfit_entry["variants"].keys()):
            if stale_b not in target_bodies:
                outfit_entry["variants"].pop(stale_b, None)
                outfit_entry.get("renders", {}).pop(stale_b, None)
    repo_root = Path(__file__).resolve().parents[3]
    all_warnings = list(extracted["warnings"])
    if companion is not None:
        all_warnings.extend(companion["extracted"]["warnings"])

    outfit_entry.update({
        "id": args.outfit,
        "label": outfit_def["label"],
        "sourceBlend": blend_path.relative_to(repo_root).as_posix()
        if blend_path.is_relative_to(repo_root)
        else str(blend_path),
        "sourceBody": source_body,
        "atlas": atlas_dest.relative_to(STAGING_ROOT).as_posix(),
        "atlasSource": atlas_source,
        "vertices": len(extracted["positions"]),
        "triangles": len(extracted["triangles"]),
        "transferredWeights": transferred_any or bool(companion and companion["transferred_any"]),
        "warnings": all_warnings,
        "variants": outfit_entry.get("variants", {}),
        "renders": outfit_entry.get("renders", {}),
    })

    exported_files: list[str] = []
    for body_key in target_bodies:
        src_pack = companion if (companion is not None and body_key in companion_bodies) else primary
        pack_source_body = src_pack["source_body"]
        pack_extracted = src_pack["extracted"]
        pack_atlas_dest = src_pack["atlas_dest"]

        dst_body_def = get_body_def(manifest, body_key)
        stem = f"{args.outfit}-{body_key}"
        anpm_path = out_dir / f"{stem}.mesh.bin"
        glb_path = out_dir / f"{stem}.glb"

        fitted_pos = [fit_body_position(p, pack_source_body, body_key) for p in pack_extracted["positions"]]
        hand_fixed = fix_hand_palm_and_wrist(
            positions_three=fitted_pos,
            normals_three=pack_extracted["normals"],
            uv0_three=pack_extracted["uv0"],
            uv1_three=pack_extracted["uv1"],
            skin_indices=pack_extracted["skin_indices"],
            skin_weights=pack_extracted["skin_weights"],
            triangles=pack_extracted["triangles"],
            body_def=dst_body_def,
        )
        refined = refine_skirt_bend_mesh(
            positions_three=hand_fixed["positions"],
            normals_three=hand_fixed["normals"],
            uv0_three=hand_fixed["uv0"],
            uv1_three=hand_fixed["uv1"],
            skin_indices=hand_fixed["skin_indices"],
            skin_weights=hand_fixed["skin_weights"],
            triangles=hand_fixed["triangles"],
            body_def=dst_body_def,
        )
        seated_morphs = compute_seated_skirt_morphs(
            positions_three=refined["positions"],
            normals_three=refined["normals"],
            skin_indices=refined["skin_indices"],
            skin_weights=refined["skin_weights"],
            triangles=refined["triangles"],
            body_def=dst_body_def,
        )

        write_anpm(
            anpm_path,
            positions_three=refined["positions"],
            normals_three=refined["normals"],
            uv0_three=refined["uv0"],
            uv1_three=refined["uv1"],
            skin_indices=refined["skin_indices"],
            skin_weights=refined["skin_weights"],
            triangles=refined["triangles"],
            morphs=seated_morphs,
        )

        reset_scene()
        arm_obj = create_canonical_armature(dst_body_def, name="Armature")
        mat = create_anime_material(f"OutfitMat_{stem}", pack_atlas_dest)
        body_mesh_obj = import_anpm_as_mesh_object(
            anpm_path,
            name=f"Outfit_{stem}",
            bone_names=bone_names,
            armature_obj=arm_obj,
            material=mat,
        )

        # When refitting to another body (e.g. woman -> girl or man -> boy), swap in that exact
        # target body's reference-matched anime face + ears!
        if body_key != pack_source_body and body_mesh_obj.vertex_groups.get("Head") is not None:
            uv_l = body_mesh_obj.data.uv_layers[0].data
            hvg = body_mesh_obj.vertex_groups["Head"].index
            hv_set = {v.index for v in body_mesh_obj.data.vertices if any(g.group == hvg and g.weight > 0.5 for g in v.groups)}
            # Filter to face/scalp/ear polys in the left-half mannequin UV zone (u <= 0.50) so
            # Head-weighted headwear or neck meshes in the right-half outfit atlas (u > 0.50)
            # never skew uv_u_scale during boy/girl face-swap refits.
            h_us: list[float] = []
            for p in body_mesh_obj.data.polygons:
                if all(vi in hv_set for vi in p.vertices):
                    poly_us = [uv_l[li].uv.x for li in p.loop_indices]
                    if poly_us and max(poly_us) <= 0.50:
                        h_us.extend(poly_us)
            uv_u_scale = 0.5 if (h_us and max(h_us) < 0.32) else 1.0
            replace_head_mesh_with_anime_face(body_mesh_obj, body_key=body_key, uv_u_scale=uv_u_scale)
            re_ext = extract_evaluated_mesh_for_anpm([body_mesh_obj], bone_names, default_taper=0.0)
            re_hand = fix_hand_palm_and_wrist(
                positions_three=re_ext["positions"],
                normals_three=re_ext["normals"],
                uv0_three=re_ext["uv0"],
                uv1_three=re_ext["uv1"],
                skin_indices=re_ext["skin_indices"],
                skin_weights=re_ext["skin_weights"],
                triangles=re_ext["triangles"],
                body_def=dst_body_def,
            )
            re_ref = refine_skirt_bend_mesh(
                positions_three=re_hand["positions"],
                normals_three=re_hand["normals"],
                uv0_three=re_hand["uv0"],
                uv1_three=re_hand["uv1"],
                skin_indices=re_hand["skin_indices"],
                skin_weights=re_hand["skin_weights"],
                triangles=re_hand["triangles"],
                body_def=dst_body_def,
            )
            seated_morphs = compute_seated_skirt_morphs(
                positions_three=re_ref["positions"],
                normals_three=re_ref["normals"],
                skin_indices=re_ref["skin_indices"],
                skin_weights=re_ref["skin_weights"],
                triangles=re_ref["triangles"],
                body_def=dst_body_def,
            )
            write_anpm(
                anpm_path,
                positions_three=re_ref["positions"],
                normals_three=re_ref["normals"],
                uv0_three=re_ref["uv0"],
                uv1_three=re_ref["uv1"],
                skin_indices=re_ref["skin_indices"],
                skin_weights=re_ref["skin_weights"],
                triangles=re_ref["triangles"],
                morphs=seated_morphs,
            )
            var_verts = len(re_ref["positions"])
            var_tris = len(re_ref["triangles"])
        else:
            var_verts = len(refined["positions"])
            var_tris = len(refined["triangles"])

        export_selected_glb([body_mesh_obj], glb_path, armature_obj=arm_obj)
        exported_files.append(anpm_path.relative_to(STAGING_ROOT).as_posix())

        outfit_entry["variants"][body_key] = {
            "body": body_key,
            "mesh": anpm_path.relative_to(STAGING_ROOT).as_posix(),
            "atlas": pack_atlas_dest.relative_to(STAGING_ROOT).as_posix(),
            "glb": glb_path.relative_to(STAGING_ROOT).as_posix(),
            "vertices": var_verts,
            "triangles": var_tris,
            "hasSeatedDrape": bool(seated_morphs),
        }

        if not args.no_render and body_key == pack_source_body:
            attach_inverted_hull_outline(body_mesh_obj, thickness=0.0020, ink_color=(0.08, 0.08, 0.10, 1.0))
            # Prefer staged Blender hair if available, else fall back to default procedural hair
            hair_code = "F02" if body_key in ("woman", "girl") else "M02"
            staged_hair = staging.get("hairs", {}).get(hair_code)
            staged_var = staged_hair.get("variants", {}).get(body_key) if staged_hair else None
            if staged_var and (STAGING_ROOT / staged_var["mesh"]).exists():
                h_tex = (STAGING_ROOT / staged_var["atlas"]) if staged_var.get("atlas") else (MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"])
                hair_mat = create_anime_material("AnimeHairMat", h_tex, cel_shaded=True)
                hair_obj = import_anpm_as_mesh_object(
                    STAGING_ROOT / staged_var["mesh"],
                    name="PreviewHair",
                    bone_names=bone_names,
                    armature_obj=arm_obj,
                    material=hair_mat,
                )
                attach_inverted_hull_outline(hair_obj, thickness=0.0014, ink_color=(0.018, 0.020, 0.032, 1.0))
            else:
                hair_cut = 1 if body_key in ("woman", "girl") else 1
                hair_info = next(
                    (h for h in manifest["hairs"] if h["body"] == body_key and h["cutIndex"] == hair_cut and not h["hatCompressed"]),
                    None,
                )
                if hair_info is not None:
                    hair_mat = create_anime_material(
                        "AnimeHairMat", MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"], cel_shaded=True
                    )
                    hair_obj = import_anpm_as_mesh_object(
                        MODEL_PUBLIC_ROOT / hair_info["mesh"],
                        name="PreviewHair",
                        bone_names=bone_names,
                        armature_obj=arm_obj,
                        material=hair_mat,
                    )
                    attach_inverted_hull_outline(hair_obj, thickness=0.0014, ink_color=(0.018, 0.020, 0.032, 1.0))
            studio_col = ensure_collection("StudioRig")
            rig = create_studio_rig(dst_body_def, studio_col, head_focus=False)
            renders = render_turnaround(
                STAGING_ROOT / "renders" / "outfits" / stem,
                dst_body_def,
                head_focus=False,
                size=args.render_size,
                camera_obj=rig["camera"],
            )
            outfit_entry["renders"][body_key] = renders

    save_staging_entry("outfits", args.outfit, outfit_entry)

    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "outfit": args.outfit,
        "bodies": target_bodies,
        "vertices": outfit_entry["vertices"],
        "triangles": outfit_entry["triangles"],
        "atlasSource": atlas_source,
        "transferredWeights": outfit_entry["transferredWeights"],
        "exported": exported_files,
        "warnings": outfit_entry["warnings"],
    }))


if __name__ == "__main__":
    main()
