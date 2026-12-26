"""Phase 1 Exporter: Blender hairstyle (.blend) -> staged ANPM (.mesh.bin) + GLB + 4-angle renders.

Pipeline steps per target body (e.g. woman + girl for F01..F10, man + boy for M01..M10):
1. Collect all renderable curves/meshes in the `Hair` collection.
2. Convert curves/modifiers to evaluated mesh in world space.
3. Auto-fit head proportions from source body to each target body (using Head/Fringe/HairBack/crown landmarks).
4. Generate normal AND hat-compressed variants (radial/crown compression above hat brim).
5. Compute/validate 3-bone hair weights (`Head`=2, `Fringe`=3, `HairBack`=4 in canonical 50-bone rig).
   Preserves hand-painted weights if vertex groups already exist; otherwise auto-assigns smooth weights.
6. Project clean AnimeHairRamp UVs if any mesh lacks a UVMap (preserving artist UVs if already authored).
7. Write ANPM v1 .mesh.bin + .glb + 4-angle studio PNGs into `.preview/blender-anime/` (never touches in-game files).
8. Update `.preview/blender-anime/manifest.json`.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bpy
from mathutils import Vector

from common import (
    HAIR_SRC_DIR,
    MODEL_PUBLIC_ROOT,
    STAGING_ROOT,
    attach_inverted_hull_outline,
    blender_to_three_norm,
    blender_to_three_pos,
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
    render_turnaround,
    reset_scene,
    save_staging_entry,
    three_to_blender_pos,
    write_anpm,
)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--blend", required=True)
    p.add_argument("--cut", required=True, help="Hair code F01..F10 or M01..M10")
    p.add_argument("--bodies", default=None, help="Comma-separated bodies (default: woman,girl for F; man,boy for M)")
    p.add_argument("--no-render", action="store_true")
    p.add_argument("--render-size", type=int, default=2048)
    return p.parse_args(argv)


def parse_hair_code(code: str) -> tuple[bool, int, str]:
    c = code.strip().upper()
    if len(c) != 3 or c[0] not in ("F", "M") or not c[1:].isdigit():
        raise ValueError(f"Hair code must be F01..F10 or M01..M10, got '{code}'")
    idx = int(c[1:]) - 1
    if idx < 0 or idx > 9:
        raise ValueError(f"Hair index out of range: '{code}'")
    return (c[0] == "M", idx, c)


def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def smoothstep(e0: float, e1: float, x: float) -> float:
    if abs(e1 - e0) < 1e-6:
        return 0.0
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def fit_position_between_heads(
    p_three: tuple[float, float, float],
    src_hm: dict[str, Any],
    dst_hm: dict[str, Any],
    hat_compressed: bool,
) -> tuple[float, float, float]:
    """Scale and translate a hair vertex cleanly from source head landmarks to target head landmarks."""
    p_bl = three_to_blender_pos(p_three)
    rel = p_bl - src_hm["head"]
    sx = dst_hm["head_depth"] / max(1e-5, src_hm["head_depth"])
    sy = sx
    sz = dst_hm["head_height"] / max(1e-5, src_hm["head_height"])
    fitted = Vector((
        dst_hm["head"].x + rel.x * sx,
        dst_hm["head"].y + rel.y * sy,
        dst_hm["head"].z + rel.z * sz,
    ))

    if hat_compressed:
        # Skull-safe hat compression: preserve front forehead bangs and temple side locks 100%
        # outside the skull while gently tucking excess upper-crown puffiness/tall buns/quiffs
        # inside the spacious hat crown (`rx_rim ~= 0.139..0.142 m`).
        hb = dst_hm["head_depth"] / 0.13688
        brim_z = dst_hm["crown_z"] - dst_hm["head_height"] * 0.28
        if fitted.z > brim_z:
            t = smoothstep(brim_z, dst_hm["crown_z"], fitted.z)
            dx = fitted.x - dst_hm["head"].x
            dy = fitted.y - (dst_hm["head"].y + 0.002 * hb)
            r_xy = math.hypot(dx, dy)
            # Protect front forehead bangs (Blender -Y is forward) below upper crown so bangs
            # NEVER get pushed behind the forehead skull!
            front_protect = (
                smoothstep(-0.012 * hb, -0.048 * hb, dy)
                * (1.0 - smoothstep(brim_z + 0.028 * hb, dst_hm["crown_z"] - 0.008 * hb, fitted.z))
            )
            # Only tuck radial volume that exceeds spacious inner hat clearance (`0.123 * hb`),
            # never pulling close-fitting hair inward toward the skull!
            r_safe_cap = 0.123 * hb
            if r_xy > r_safe_cap:
                tuck = t * (1.0 - front_protect)
                target_r = r_xy + (r_safe_cap - r_xy) * (0.85 * tuck)
                scale_r = target_r / max(1e-6, r_xy)
                fitted.x = dst_hm["head"].x + dx * scale_r
                fitted.y = (dst_hm["head"].y + 0.002 * hb) + dy * scale_r
            # Gently cap tall crown volume/topknots/buns above crown_z so they never poke through
            z_cap_start = dst_hm["crown_z"] - 0.022 * hb
            z_cap_max = dst_hm["crown_z"] + 0.004 * hb
            if fitted.z > z_cap_start:
                over = fitted.z - z_cap_start
                fitted.z = z_cap_start + (z_cap_max - z_cap_start) * math.tanh(over / max(0.015, z_cap_max - z_cap_start))

    return blender_to_three_pos(fitted)


def auto_hair_weights(
    p_three: tuple[float, float, float],
    hm: dict[str, Any],
) -> tuple[tuple[int, int, int, int], tuple[float, float, float, float]]:
    """Assign smooth 3-bone weights (Head=2, Fringe=3, HairBack=4) based on head-relative location."""
    p_bl = three_to_blender_pos(p_three)
    head = hm["head"]
    crown_z = hm["crown_z"]
    h_span = max(0.12, crown_z - head.z)

    # Distance down from crown (0 at crown, 1 near chin/neck, >1 below neck)
    drop = clamp01((crown_z - p_bl.z) / (h_span * 1.15))

    # Front bangs (negative Y in Blender) blend Head -> Fringe
    if p_bl.y < -0.025 and p_bl.z > head.z - 0.03:
        w_fringe = 0.65 * smoothstep(0.28, 0.85, drop) * smoothstep(-0.02, -0.06, p_bl.y)
        w_head = 1.0 - w_fringe
        return ((2, 3, 0, 0), (w_head, w_fringe, 0.0, 0.0))

    # Back lengths (positive Y in Blender) blend Head -> HairBack
    if p_bl.y > 0.015:
        w_back = 0.88 * smoothstep(0.35, 1.0, drop) * smoothstep(0.01, 0.055, p_bl.y)
        w_head = 1.0 - w_back
        return ((2, 4, 0, 0), (w_head, w_back, 0.0, 0.0))

    return ((2, 0, 0, 0), (1.0, 0.0, 0.0, 0.0))


def auto_hair_ramp_uv(
    p_three: tuple[float, float, float],
    n_three: tuple[float, float, float],
    hm: dict[str, Any],
) -> tuple[float, float]:
    """Map vertex height and sculpted ridge/groove normal onto AnimeHairRamp.png.

    Outward-facing ribbon crests map to the bright upper ramp (catching the staggered anime halo),
    while recessed strand valleys, edges, and undersides map deeper into the shadow half so every
    sculpted lock clump reads crisply in cel shading.
    """
    p_bl = three_to_blender_pos(p_three)
    crown_z = hm["crown_z"]
    head_z = hm["head"].z
    radial = Vector((p_bl.x, p_bl.y - 0.004, 0.0))
    if radial.length_squared > 1e-6:
        radial.normalize()
    else:
        radial = Vector((0.0, -1.0, 0.0))

    n_bl = Vector((n_three[0], -n_three[2], n_three[1]))
    if n_bl.length_squared > 1e-6:
        n_bl.normalize()

    ang = math.atan2(p_bl.x, -p_bl.y)
    # Stagger the crown gloss band gently across azimuth so the anime halo breaks naturally
    stagger = 0.022 * math.sin(6.0 * ang + 0.8) + 0.012 * math.cos(11.0 * ang)
    u = clamp01((crown_z - p_bl.z) / max(0.18, (crown_z - head_z) * 1.60) + stagger)

    # Outwardness separates bright sculpted crests from darker side bevels / inner valleys
    out_dot = radial.x * n_bl.x + radial.y * n_bl.y
    up_dot = n_bl.z
    crown_w = clamp01((p_bl.z - (crown_z - 0.10)) / 0.10)
    exposure = out_dot * (1.0 - 0.65 * crown_w) + up_dot * (0.35 + 0.65 * crown_w)
    light = clamp01(0.42 + 0.48 * clamp01(exposure * 0.65 + 0.35) + 0.08 * clamp01(up_dot))
    return (u, 1.0 - light)


def smooth_anime_hair_normals(
    positions_three: list[tuple[float, float, float]],
    normals_three: list[tuple[float, float, float]],
    hm: dict[str, Any],
    blend: float = 0.82,
) -> list[tuple[float, float, float]]:
    """Genshin/2.5D anime normal transfer: blend local normals toward a smooth head ellipsoid.

    Eliminates harsh 3D clay-tube shading so the hair lights as a clean, unified 2D anime form
    while painted interior ink lines and cel outlines carry all strand detail.
    """
    head_bl = hm["head"]
    crown_z = hm["crown_z"]
    center_bl = Vector((head_bl.x, head_bl.y + 0.005, head_bl.z + (crown_z - head_bl.z) * 0.52))
    out: list[tuple[float, float, float]] = []
    for p_t, n_t in zip(positions_three, normals_three):
        p_bl = three_to_blender_pos(p_t)
        sph = Vector((p_bl.x - center_bl.x, p_bl.y - center_bl.y, (p_bl.z - center_bl.z) * 0.85))
        if sph.length_squared > 1e-8:
            sph.normalize()
        else:
            sph = Vector((0.0, 0.0, 1.0))
        sph_t = Vector(blender_to_three_norm(sph))
        orig_t = Vector(n_t)
        mixed = orig_t * (1.0 - blend) + sph_t * blend
        if mixed.length_squared > 1e-8:
            mixed.normalize()
        else:
            mixed = sph_t
        out.append((float(mixed.x), float(mixed.y), float(mixed.z)))
    return out


def resolve_custom_hair_atlas(blend_path: Path, norm_code: str, out_dir: Path) -> Path | None:
    """Check for a dedicated dye-compatible hair ink-line atlas (<CODE>_hair_atlas.png)."""
    candidates = [
        blend_path.parent / f"{norm_code}_hair_atlas.png",
        blend_path.parent / f"{norm_code.lower()}_hair_atlas.png",
    ]
    for src in candidates:
        if src.exists():
            dst = out_dir / f"{norm_code.lower()}-hair.atlas.png"
            out_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            return dst
    return None


def main() -> None:
    args = parse_args()
    is_male, cut_idx, norm_code = parse_hair_code(args.cut)
    blend_path = Path(args.blend).resolve()
    if not blend_path.exists():
        raise FileNotFoundError(f"Blend file not found: {blend_path}")

    manifest = load_game_manifest()
    bone_names = manifest["boneNames"]

    bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    source_body = str(bpy.context.scene.get("metro_source_body", "man" if is_male else "woman"))
    normal_smooth = float(bpy.context.scene.get("metro_hair_normal_smooth", 0.82))
    src_body_def = get_body_def(manifest, source_body)
    src_hm = compute_head_metrics_blender(src_body_def)

    hair_col = bpy.data.collections.get("Hair")
    if hair_col is None:
        raise ValueError(f"{blend_path.name} is missing a 'Hair' collection")

    hair_objs = [
        o for o in hair_col.all_objects
        if o.type in ("MESH", "CURVE", "SURFACE", "META") and not o.hide_render
    ]
    if not hair_objs:
        raise ValueError(f"{blend_path.name}: 'Hair' collection contains no renderable mesh/curve objects")

    # Check whether artist painted explicit hair vertex groups or custom UVs
    has_explicit_weights = any(
        any(vg.name in ("Head", "Fringe", "HairBack") for vg in o.vertex_groups)
        for o in hair_objs
    )
    has_explicit_uvs = all(
        (o.type == "MESH" and len(o.data.uv_layers) > 0)
        for o in hair_objs
    )

    # Optional authored gather for cuts which cannot fit by crown compression alone.
    keys = [o.data.shape_keys.key_blocks["HatFit"] for o in hair_objs
            if getattr(o.data, "shape_keys", None) and "HatFit" in o.data.shape_keys.key_blocks]
    for key in keys:
        key.value = 0.0
    if keys:
        bpy.context.view_layer.update()
    normal_mesh = extract_evaluated_mesh_for_anpm(hair_objs, bone_names, default_taper=0.05)
    hat_mesh = normal_mesh
    if keys:
        for key in keys:
            key.value = 1.0
        bpy.context.view_layer.update()
        hat_mesh = extract_evaluated_mesh_for_anpm(hair_objs, bone_names, default_taper=0.05)
    extracted = normal_mesh
    if len(extracted["triangles"]) == 0:
        raise ValueError(f"{blend_path.name}: evaluated Hair collection has 0 triangles")

    if args.bodies:
        target_bodies = [b.strip() for b in args.bodies.split(",") if b.strip()]
    else:
        target_bodies = ["man", "boy"] if is_male else ["woman", "girl"]

    hair_out_dir = STAGING_ROOT / "hair"
    hair_out_dir.mkdir(parents=True, exist_ok=True)
    custom_atlas = resolve_custom_hair_atlas(blend_path, norm_code, hair_out_dir)
    hair_texture_path = custom_atlas or (MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["hairRamp"])

    staging = load_staging_manifest()
    hair_entry: dict[str, Any] = staging["hairs"].get(norm_code, {})
    hair_entry.update({
        "code": norm_code,
        "cutIndex": cut_idx,
        "sex": "male" if is_male else "female",
        "sourceBlend": blend_path.relative_to(Path(__file__).resolve().parents[3]).as_posix()
        if blend_path.is_relative_to(Path(__file__).resolve().parents[3])
        else str(blend_path),
        "sourceBody": source_body,
        "atlas": custom_atlas.relative_to(STAGING_ROOT).as_posix() if custom_atlas else None,
        "vertices": len(extracted["positions"]),
        "triangles": len(extracted["triangles"]),
        "usedAutoWeights": not has_explicit_weights,
        "usedAutoUv": not has_explicit_uvs,
        "warnings": extracted["warnings"],
        "variants": hair_entry.get("variants", {}),
        "renders": hair_entry.get("renders", {}),
    })

    exported_files: list[str] = []

    for body_key in target_bodies:
        dst_body_def = get_body_def(manifest, body_key)
        dst_hm = compute_head_metrics_blender(dst_body_def)

        for hat_compressed in (False, True):
            extracted = hat_mesh if hat_compressed else normal_mesh
            suffix = "-hat" if hat_compressed else ""
            stem = f"{norm_code.lower()}-{body_key}{suffix}"
            anpm_path = hair_out_dir / f"{stem}.mesh.bin"
            glb_path = hair_out_dir / f"{stem}.glb"

            fitted_pos = [
                fit_position_between_heads(p, src_hm, dst_hm, hat_compressed)
                for p in extracted["positions"]
            ]
            smoothed_norms = smooth_anime_hair_normals(
                fitted_pos, extracted["normals"], dst_hm, blend=normal_smooth
            )

            if has_explicit_weights:
                # Clamp weights strictly to Head(2)/Fringe(3)/HairBack(4)
                si_list = []
                sw_list = []
                for si, sw in zip(extracted["skin_indices"], extracted["skin_weights"]):
                    pairs = [(b, w) for b, w in zip(si, sw) if b in (2, 3, 4) and w > 1e-5]
                    if not pairs:
                        pairs = [(2, 1.0)]
                    s = sum(w for _, w in pairs)
                    pairs = [(b, w / s) for b, w in pairs]
                    while len(pairs) < 4:
                        pairs.append((0, 0.0))
                    si_list.append(tuple(p[0] for p in pairs))
                    sw_list.append(tuple(p[1] for p in pairs))
            else:
                si_list = []
                sw_list = []
                for p in fitted_pos:
                    si, sw = auto_hair_weights(p, dst_hm)
                    si_list.append(si)
                    sw_list.append(sw)

            if has_explicit_uvs:
                uv0_list = extracted["uv0"]
            else:
                uv0_list = [
                    auto_hair_ramp_uv(p, n, dst_hm)
                    for p, n in zip(fitted_pos, extracted["normals"])
                ]

            write_anpm(
                anpm_path,
                positions_three=fitted_pos,
                normals_three=smoothed_norms,
                uv0_three=uv0_list,
                uv1_three=extracted["uv1"],
                skin_indices=si_list,
                skin_weights=sw_list,
                triangles=extracted["triangles"],
            )

            # Build clean scene to export GLB (and render primary non-hat turnaround)
            reset_scene()
            arm_obj = create_canonical_armature(dst_body_def, name="Armature")
            hair_mat = create_anime_material("AnimeHairMat", hair_texture_path, cel_shaded=True)
            hair_mesh_obj = import_anpm_as_mesh_object(
                anpm_path,
                name=f"Hair_{stem}",
                bone_names=bone_names,
                armature_obj=arm_obj,
                material=hair_mat,
            )
            export_selected_glb([hair_mesh_obj], glb_path, armature_obj=arm_obj)
            exported_files.append(anpm_path.relative_to(STAGING_ROOT).as_posix())

            vkey = f"{body_key}{suffix}"
            hair_entry["variants"][vkey] = {
                "body": body_key,
                "hatCompressed": hat_compressed,
                "mesh": anpm_path.relative_to(STAGING_ROOT).as_posix(),
                "atlas": custom_atlas.relative_to(STAGING_ROOT).as_posix() if custom_atlas else None,
                "glb": glb_path.relative_to(STAGING_ROOT).as_posix(),
                "vertices": len(fitted_pos),
                "triangles": len(extracted["triangles"]),
            }

            if not args.no_render and not hat_compressed and body_key == source_body:
                # Fine inverted-hull cel outline for studio renders (matches WebGL/Unity AnimeOutline)
                attach_inverted_hull_outline(hair_mesh_obj, thickness=0.0014, ink_color=(0.018, 0.020, 0.032, 1.0))
                # Prefer the latest staged Phase 2 `tee-shorts` mesh + its exact matching atlas from staging manifest
                # (never pair a 2-zone Phase 2 mesh with a stale legacy `tee-shorts-<body_key>.atlas.png`!)
                staged_tee_var = staging.get("outfits", {}).get("tee-shorts", {}).get("variants", {}).get(body_key)
                staged_mannequin_mesh = (STAGING_ROOT / staged_tee_var["mesh"]) if staged_tee_var and staged_tee_var.get("mesh") else None
                staged_mannequin_atlas = (STAGING_ROOT / staged_tee_var["atlas"]) if staged_tee_var and staged_tee_var.get("atlas") else None
                if staged_mannequin_mesh and staged_mannequin_atlas and staged_mannequin_mesh.exists() and staged_mannequin_atlas.exists():
                    body_mesh_path = staged_mannequin_mesh
                    body_atlas_path = staged_mannequin_atlas
                else:
                    outfit_entry = next(
                        o for o in manifest["outfitMeshes"]
                        if o["body"] == body_key and o["outfitId"] == "tee-shorts"
                    )
                    body_mesh_path = MODEL_PUBLIC_ROOT / outfit_entry["mesh"]
                    body_atlas_path = MODEL_PUBLIC_ROOT / outfit_entry["atlas"]
                body_mat = create_anime_material(
                    f"BodyMat_{body_key}", body_atlas_path, cel_shaded=True
                )
                body_obj = import_anpm_as_mesh_object(
                    body_mesh_path,
                    name="MannequinBody",
                    bone_names=bone_names,
                    armature_obj=arm_obj,
                    material=body_mat,
                )
                attach_inverted_hull_outline(body_obj, thickness=0.0020, ink_color=(0.14, 0.12, 0.12, 1.0))
                studio_col = ensure_collection("StudioRig")
                rig = create_studio_rig(dst_body_def, studio_col, head_focus=True)
                # Frame tall quiffs and high ponytails even at the closest angle.
                height = dst_body_def["baseHeightMetres"]
                extent = max(
                    abs(y - height * 0.835) / max(0.01, height * 0.64 - math.hypot(x, z))
                    for x, y, z in fitted_pos
                )
                camera = rig["camera"].data
                camera.angle = max(camera.angle, 2 * math.atan(extent * 1.06))
                renders = render_turnaround(
                    STAGING_ROOT / "renders" / "hair" / f"{norm_code.lower()}-{body_key}",
                    dst_body_def,
                    head_focus=True,
                    size=args.render_size,
                    camera_obj=rig["camera"],
                )
                hair_entry["renders"][body_key] = renders

    save_staging_entry("hairs", norm_code, hair_entry)

    print("METRO_BLENDER_JSON:" + json.dumps({
        "ok": True,
        "cut": norm_code,
        "bodies": target_bodies,
        "vertices": hair_entry["vertices"],
        "triangles": hair_entry["triangles"],
        "usedAutoWeights": hair_entry["usedAutoWeights"],
        "usedAutoUv": hair_entry["usedAutoUv"],
        "exported": exported_files,
        "warnings": hair_entry["warnings"],
    }))


if __name__ == "__main__":
    main()
