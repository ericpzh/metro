"""Phase 2 Staff Uniform Exporter: Blender (.blend) -> staged ANPM + 2048 atlas + GLB + 4-angle Eevee renders.

Supports parallel per-role execution via `--sidecar` and atomic merging via `--merge-manifests`:
  - `--role <role>`                 Export all 12 cities for `<role>`
  - `--city <city> --role <role>`   Export one `<city>-<role>` pair
  - `--all`                         Export all 12 cities x 7 roles = 84 entries
  - `--bodies woman,man`            Target adult bodies (default: woman,man)
  - `--no-render`                   Skip 4-angle Eevee turnaround renders
  - `--render-size 1024`            Eevee render resolution (default: 1024)
  - `--sidecar`                     Write `.preview/blender-anime/staff/manifest-<role>.json`
                                    without touching `.preview/blender-anime/manifest.json`
  - `--merge-manifests`             Atomically merge all `manifest-<role>.json` sidecars into
                                    `.preview/blender-anime/manifest.json` under `"staff"`

In Eevee renders, wears staged Blender hair `F01-hat` / `M02-hat` when `hasHat=true` and
`F01` / `M02` when `hasHat=false`. Never touches in-game files.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy

from anime_hand_fix import fix_hand_palm_and_wrist
from common import (
    MODEL_PUBLIC_ROOT,
    REPO_ROOT,
    STAGING_MANIFEST_PATH,
    STAGING_ROOT,
    attach_inverted_hull_outline,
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
    write_anpm,
)
from staff_catalogue import (
    ADULT_BODIES,
    CITIES,
    ROLES,
    StaffUniformSpec,
    get_staff_spec,
    staff_atlas_path,
    staff_blend_path,
)

STAFF_STAGING_DIR = STAGING_ROOT / "staff"


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--role", default=None, help="Staff role to export (e.g. security)")
    p.add_argument("--city", default=None, help="Single city to export (requires --role)")
    p.add_argument("--all", action="store_true", help="Export all 12 cities x 7 roles")
    p.add_argument("--bodies", default="woman,man", help="Comma-separated adult bodies (default: woman,man)")
    p.add_argument("--no-render", action="store_true")
    p.add_argument("--render-size", type=int, default=1024)
    p.add_argument("--sidecar", action="store_true", help="Write per-role sidecar manifest without mutating manifest.json")
    p.add_argument("--merge-manifests", action="store_true", help="Atomically merge all role sidecar manifests into manifest.json")
    return p.parse_args(argv)


def _atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, sort_keys=True)
    os.replace(tmp, path)


def _sidecar_path(role: str) -> Path:
    return STAFF_STAGING_DIR / f"manifest-{role}.json"


def _load_sidecar(role: str) -> dict[str, Any]:
    p = _sidecar_path(role)
    if p.exists():
        try:
            with open(p, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                data.setdefault("schemaVersion", 1)
                data.setdefault("role", role)
                data.setdefault("entries", {})
                return data
        except Exception:
            pass
    return {
        "schemaVersion": 1,
        "role": role,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "blenderVersion": bpy.app.version_string,
        "entries": {},
    }


def _save_sidecar(role: str, data: dict[str, Any]) -> Path:
    data["role"] = role
    data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    data["blenderVersion"] = bpy.app.version_string
    p = _sidecar_path(role)
    _atomic_write_json(p, data)
    return p


def merge_sidecar_manifests() -> dict[str, Any]:
    """Atomically merge all `.preview/blender-anime/staff/manifest-*.json` sidecars into manifest.json."""
    staging = load_staging_manifest()
    staging.setdefault("staff", {})

    merged_roles: list[str] = []
    merged_entries = 0
    if STAFF_STAGING_DIR.exists():
        for sc_path in sorted(STAFF_STAGING_DIR.glob("manifest-*.json")):
            try:
                with open(sc_path, "r", encoding="utf-8") as f:
                    sc = json.load(f)
            except Exception as err:
                raise RuntimeError(f"Failed reading sidecar {sc_path.name}: {err}") from err
            entries = sc.get("entries") or {}
            for key, entry in entries.items():
                staging["staff"][key] = entry
                merged_entries += 1
            merged_roles.append(str(sc.get("role") or sc_path.stem.replace("manifest-", "")))

    staging["updatedAt"] = datetime.now(timezone.utc).isoformat()
    staging["blenderVersion"] = bpy.app.version_string
    _atomic_write_json(STAGING_MANIFEST_PATH, staging)
    return {
        "ok": True,
        "action": "merge-manifests",
        "mergedRoles": merged_roles,
        "mergedEntries": merged_entries,
        "totalStagedStaff": len(staging["staff"]),
        "manifest": STAGING_MANIFEST_PATH.relative_to(REPO_ROOT).as_posix(),
    }


def _transfer_weights_if_missing(
    target_obj: bpy.types.Object,
    mannequin_obj: bpy.types.Object,
    bone_names: list[str],
) -> bool:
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


def _resolve_staff_atlas(
    outfit_objs: list[bpy.types.Object],
    blend_path: Path,
    dest_path: Path,
) -> tuple[Path, str]:
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    sibling = blend_path.parent / f"{blend_path.stem}_atlas.png"
    if sibling.exists():
        shutil.copy2(sibling, dest_path)
        return dest_path, "sibling-png"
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
    raise FileNotFoundError(f"No 2048x2048 atlas found for {blend_path}")


def _attach_preview_hair(
    arm_obj: bpy.types.Object,
    body_key: str,
    has_hat: bool,
    manifest: dict[str, Any],
    staging_hairs: dict[str, Any],
    bone_names: list[str],
) -> None:
    """Attach staged Blender hair F01/F01-hat (woman) or M02/M02-hat (man) for Eevee turnarounds."""
    hair_code = "F01" if body_key == "woman" else "M02"
    var_key = f"{body_key}-hat" if has_hat else body_key

    staged_hair = staging_hairs.get(hair_code) or {}
    staged_var = (staged_hair.get("variants") or {}).get(var_key) or (staged_hair.get("variants") or {}).get(body_key)
    if staged_var and (STAGING_ROOT / staged_var["mesh"]).exists():
        h_tex = (
            (STAGING_ROOT / staged_var["atlas"])
            if staged_var.get("atlas") and (STAGING_ROOT / staged_var["atlas"]).exists()
            else (
                (STAGING_ROOT / staged_hair["atlas"])
                if staged_hair.get("atlas") and (STAGING_ROOT / staged_hair["atlas"]).exists()
                else (MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"])
            )
        )
        hair_mat = create_anime_material("AnimeHairMat", h_tex, cel_shaded=True)
        hair_obj = import_anpm_as_mesh_object(
            STAGING_ROOT / staged_var["mesh"],
            name="PreviewHair",
            bone_names=bone_names,
            armature_obj=arm_obj,
            material=hair_mat,
        )
        attach_inverted_hull_outline(hair_obj, thickness=0.0014, ink_color=(0.018, 0.020, 0.032, 1.0))
        return

    # Fallback to procedural hair in MODEL_PUBLIC_ROOT
    cut_idx = 0 if body_key == "woman" else 1
    hair_info = next(
        (h for h in manifest["hairs"] if h["body"] == body_key and h["cutIndex"] == cut_idx and h["hatCompressed"] == has_hat),
        None,
    ) or next(
        (h for h in manifest["hairs"] if h["body"] == body_key and h["cutIndex"] == cut_idx and not h["hatCompressed"]),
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


def export_single_variant(
    spec: StaffUniformSpec,
    body_key: str,
    manifest: dict[str, Any],
    staging_hairs: dict[str, Any],
    no_render: bool,
    render_size: int,
) -> tuple[dict[str, Any], dict[str, str] | None]:
    blend_path = staff_blend_path(spec.city, spec.role, body_key)
    if not blend_path.exists():
        raise FileNotFoundError(f"Staff source blend not found: {blend_path}")

    bone_names = manifest["boneNames"]
    bpy.ops.wm.open_mainfile(filepath=str(blend_path))

    mannequin = bpy.data.objects.get("MannequinBody")
    outfit_col = bpy.data.collections.get("Outfit")
    if outfit_col is None:
        raise ValueError(f"{blend_path.name} is missing an 'Outfit' collection")

    outfit_objs = [
        o for o in outfit_col.all_objects
        if o.type in ("MESH", "CURVE", "SURFACE", "META") and not o.hide_render
    ]
    if not outfit_objs:
        raise ValueError(f"{blend_path.name}: 'Outfit' collection has no renderable objects")

    transferred_any = False
    if mannequin is not None:
        for obj in outfit_objs:
            if obj.type == "MESH":
                if _transfer_weights_if_missing(obj, mannequin, bone_names):
                    transferred_any = True

    extracted = extract_evaluated_mesh_for_anpm(outfit_objs, bone_names, default_taper=0.0)
    if len(extracted["triangles"]) == 0:
        raise ValueError(f"{blend_path.name}: evaluated Outfit collection has 0 triangles")

    role_out_dir = STAFF_STAGING_DIR / spec.role
    role_out_dir.mkdir(parents=True, exist_ok=True)
    stem = f"{spec.city}-{spec.role}-{body_key}"
    anpm_path = role_out_dir / f"{stem}.mesh.bin"
    atlas_dest = role_out_dir / f"{stem}.atlas.png"
    glb_path = role_out_dir / f"{stem}.glb"

    _, atlas_source = _resolve_staff_atlas(outfit_objs, blend_path, atlas_dest)

    dst_body_def = get_body_def(manifest, body_key)
    hand_fixed = fix_hand_palm_and_wrist(
        positions_three=extracted["positions"],
        normals_three=extracted["normals"],
        uv0_three=extracted["uv0"],
        uv1_three=extracted["uv1"],
        skin_indices=extracted["skin_indices"],
        skin_weights=extracted["skin_weights"],
        triangles=extracted["triangles"],
        body_def=dst_body_def,
    )

    write_anpm(
        anpm_path,
        positions_three=hand_fixed["positions"],
        normals_three=hand_fixed["normals"],
        uv0_three=hand_fixed["uv0"],
        uv1_three=hand_fixed["uv1"],
        skin_indices=hand_fixed["skin_indices"],
        skin_weights=hand_fixed["skin_weights"],
        triangles=hand_fixed["triangles"],
    )

    reset_scene()
    arm_obj = create_canonical_armature(dst_body_def, name="Armature")
    mat = create_anime_material(f"StaffMat_{stem}", atlas_dest, cel_shaded=True)
    body_mesh_obj = import_anpm_as_mesh_object(
        anpm_path,
        name=f"Staff_{stem}",
        bone_names=bone_names,
        armature_obj=arm_obj,
        material=mat,
    )
    export_selected_glb([body_mesh_obj], glb_path, armature_obj=arm_obj)

    renders: dict[str, str] | None = None
    if not no_render:
        attach_inverted_hull_outline(body_mesh_obj, thickness=0.0020, ink_color=(0.08, 0.08, 0.10, 1.0))
        _attach_preview_hair(arm_obj, body_key, spec.has_hat, manifest, staging_hairs, bone_names)
        studio_col = ensure_collection("StudioRig")
        rig = create_studio_rig(dst_body_def, studio_col, head_focus=False)
        renders = render_turnaround(
            STAGING_ROOT / "renders" / "staff" / spec.role / stem,
            dst_body_def,
            head_focus=False,
            size=render_size,
            camera_obj=rig["camera"],
        )

    variant_meta = {
        "body": body_key,
        "sourceBlend": blend_path.relative_to(REPO_ROOT).as_posix()
        if blend_path.is_relative_to(REPO_ROOT)
        else str(blend_path),
        "mesh": anpm_path.relative_to(STAGING_ROOT).as_posix(),
        "atlas": atlas_dest.relative_to(STAGING_ROOT).as_posix(),
        "atlasSource": atlas_source,
        "glb": glb_path.relative_to(STAGING_ROOT).as_posix(),
        "vertices": len(extracted["positions"]),
        "triangles": len(extracted["triangles"]),
        "transferredWeights": transferred_any,
        "warnings": list(extracted["warnings"]),
    }
    return variant_meta, renders


def main() -> None:
    args = parse_args()

    if args.merge_manifests and not args.all and not args.role and not args.city:
        res = merge_sidecar_manifests()
        print("METRO_BLENDER_JSON:" + json.dumps(res))
        return

    if args.all:
        target_specs = [get_staff_spec(c, r) for r in ROLES for c in CITIES]
    elif args.city and args.role:
        target_specs = [get_staff_spec(args.city, args.role)]
    elif args.role:
        r = args.role.strip().lower()
        if r not in ROLES:
            raise ValueError(f"Unknown role '{args.role}'. Valid: {', '.join(ROLES)}")
        target_specs = [get_staff_spec(c, r) for c in CITIES]
    else:
        raise ValueError("Specify --role <role>, --city <city> --role <role>, --all, or --merge-manifests")

    target_bodies = [b.strip() for b in args.bodies.split(",") if b.strip()]
    for b in target_bodies:
        if b not in ADULT_BODIES:
            raise ValueError(f"Invalid staff body '{b}'. Valid: {', '.join(ADULT_BODIES)}")

    manifest = load_game_manifest()
    # Read staging manifest once (read-only during --sidecar runs so 7 workers never race!)
    staging_snapshot = load_staging_manifest()
    staging_hairs = staging_snapshot.get("hairs") or {}

    sidecars_by_role: dict[str, dict[str, Any]] = {}
    exported_variants: list[str] = []
    updated_entries: dict[str, dict[str, Any]] = {}

    for spec in target_specs:
        if spec.role not in sidecars_by_role:
            sidecars_by_role[spec.role] = _load_sidecar(spec.role)
        sc = sidecars_by_role[spec.role]
        existing_entry = sc["entries"].get(spec.staff_id) or (staging_snapshot.get("staff") or {}).get(spec.staff_id) or {}
        entry: dict[str, Any] = {
            **spec.to_dict(),
            "variants": dict(existing_entry.get("variants") or {}),
            "renders": dict(existing_entry.get("renders") or {}),
        }

        for body_key in target_bodies:
            var_meta, renders = export_single_variant(
                spec=spec,
                body_key=body_key,
                manifest=manifest,
                staging_hairs=staging_hairs,
                no_render=args.no_render,
                render_size=args.render_size,
            )
            entry["variants"][body_key] = var_meta
            if renders is not None:
                entry["renders"][body_key] = renders
            exported_variants.append(var_meta["mesh"])

        # Summary counts from primary variant (prefer woman, else first available)
        primary_var = entry["variants"].get("woman") or next(iter(entry["variants"].values()), None)
        if primary_var:
            entry["vertices"] = primary_var["vertices"]
            entry["triangles"] = primary_var["triangles"]
            entry["atlas"] = primary_var["atlas"]
            entry["sourceBlend"] = primary_var["sourceBlend"]

        sc["entries"][spec.staff_id] = entry
        updated_entries[spec.staff_id] = entry

    written_sidecars: list[str] = []
    for role_key, sc in sidecars_by_role.items():
        p = _save_sidecar(role_key, sc)
        written_sidecars.append(p.relative_to(REPO_ROOT).as_posix())

    merged_info = None
    if args.merge_manifests:
        merged_info = merge_sidecar_manifests()
    elif not args.sidecar:
        # Direct non-sidecar run: atomically merge updated entries into main manifest.json
        staging = load_staging_manifest()
        staging.setdefault("staff", {})
        for k, entry in updated_entries.items():
            staging["staff"][k] = entry
        staging["updatedAt"] = datetime.now(timezone.utc).isoformat()
        staging["blenderVersion"] = bpy.app.version_string
        _atomic_write_json(STAGING_MANIFEST_PATH, staging)

    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "count": len(updated_entries),
        "bodies": target_bodies,
        "sidecar": bool(args.sidecar),
        "sidecarsWritten": written_sidecars,
        "merged": merged_info,
        "exported": exported_variants,
    }))


if __name__ == "__main__":
    main()
