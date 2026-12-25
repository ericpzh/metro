"""Render crisp studio preview images for the Phase 3 · Polish & Upgrades tab in /anime-people.html.

Outputs to `.preview/blender-anime/renders/phase3/`:
  - `seated/<outfit>-<body>.png` — 12 ANPM v2 SeatedDrape Sit@4s renders with bench & Blender hair
  - `footwear/<outfit>-<body>.png` — 5 close-up footwear & sock silhouette renders
  - `bags/<outfit>-<bag>.png` — 6 decoupled streetwear + Layer-5 cleared bag renders (tinted!)
"""

from __future__ import annotations

import json
import math
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common

manifest = common.load_game_manifest()
staging = common.load_staging_manifest()
bone_names = manifest["boneNames"]

OUT_ROOT = common.STAGING_ROOT / "renders" / "phase3"
(OUT_ROOT / "seated").mkdir(parents=True, exist_ok=True)
(OUT_ROOT / "footwear").mkdir(parents=True, exist_ok=True)
(OUT_ROOT / "bags").mkdir(parents=True, exist_ok=True)

SEATED_CASES = [
    ("blouse-skirt", "girl", "F02"),
    ("blouse-skirt", "woman", "F02"),
    ("street-cardigan", "girl", "F01"),
    ("street-cardigan", "woman", "F01"),
    ("street-rain", "woman", "F02"),
    ("sage-stone", "woman", "F08"),
    ("rose-slate-skirt", "woman", "F01"),
    ("burgundy-sand", "woman", "F02"),
    ("tee-skirt", "woman", "F03"),
    ("blue-navy-skirt", "woman", "F02"),
    ("navy-sand", "woman", "F04"),
    ("olive-charcoal", "woman", "F06"),
]

FOOTWEAR_CASES = [
    ("casual-shirt", "man"),
    ("blue-navy-skirt", "woman"),
    ("stripe", "woman"),
    ("street-denim", "man"),
    ("street-vest", "woman"),
]

BAG_CASES = [
    ("street-rain", "woman", "F02", "daypack", "#7c4f38", (1.25, 1.55, 0.32)),
    ("street-trench", "man", "M02", "crossbody-left", "#5c4334", (1.15, -1.65, 0.28)),
    ("street-cardigan", "woman", "F01", "handbag-left", "#7a5540", (1.20, -1.65, 0.18)),
    ("street-denim", "man", "M02", "shoulder-left", "#3d4a5e", (1.25, -1.65, 0.28)),
    ("street-vest", "woman", "F02", "hiking", "#4c4743", (1.25, 1.55, 0.30)),
    ("street-bomber", "man", "M02", "daypack", "#3c4452", (1.25, 1.55, 0.30)),
]


def hex_to_linear_rgb(h: str) -> tuple[float, float, float]:
    h = h.lstrip("#")
    vals = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in vals)


def create_tinted_anime_material(name: str, atlas_path: Path, tint_hex: str) -> bpy.types.Material:
    mat = common.create_anime_material(name, atlas_path, cel_shaded=True)
    nt = mat.node_tree
    tex_node = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None)
    if tex_node is not None and tint_hex.lower() != "#ffffff":
        tr, tg, tb = hex_to_linear_rgb(tint_hex)
        # Insert a Multiply Mix node between tex_node.outputs["Color"] and its consumers
        targets = [(lnk.to_socket) for lnk in list(tex_node.outputs["Color"].links)]
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (tr, tg, tb, 1.0)
        nt.links.new(tex_node.outputs["Color"], mix.inputs["A"])
        for sock in targets:
            for lnk in list(sock.links):
                nt.links.remove(lnk)
            nt.links.new(mix.outputs["Result"], sock)
    return mat


def sample_clip_pose_three(body_def: dict, clip_name: str, t: float) -> tuple[tuple[float, float, float], list[tuple[float, float, float, float]]]:
    clip = next(c for c in body_def["clips"] if c["name"] == clip_name)
    raw = (common.MODEL_PUBLIC_ROOT / body_def["clipsFile"]).read_bytes()
    clip_bones = manifest["clipBoneCount"]
    stride = 3 + clip_bones * 4
    floats = struct.unpack_from(f"<{clip['byteLength'] // 4}f", raw, clip["byteOffset"])
    f = min(clip["steps"], int((t / clip["duration"]) * clip["steps"]))
    base = f * stride
    hip_pos = (floats[base], floats[base + 1], floats[base + 2])
    quats = []
    for bi in range(clip_bones):
        o = base + 3 + bi * 4
        quats.append((floats[o], floats[o + 1], floats[o + 2], floats[o + 3]))
    return hip_pos, quats


def build_skin_mats(body_def: dict, hip_pos: tuple[float, float, float], clip_quats: list[tuple[float, float, float, float]], zero_skirt_bones: bool = True) -> list[Matrix]:
    bones_def = body_def["bones"]
    n_bones = len(bones_def)
    bind_world = [None] * n_bones
    posed_world = [None] * n_bones
    for i, b in enumerate(bones_def):
        p_loc = Vector(b["pos"])
        par = int(b["parent"])
        if par < 0:
            bind_world[i] = p_loc
            q_loc = Quaternion((clip_quats[0][3], clip_quats[0][0], clip_quats[0][1], clip_quats[0][2]))
            posed_world[i] = Matrix.Translation(Vector(hip_pos)) @ q_loc.to_matrix().to_4x4()
        else:
            bind_world[i] = bind_world[par] + p_loc
            if i < len(clip_quats) and not (zero_skirt_bones and i in (20, 21)):
                qx, qy, qz, qw = clip_quats[i]
                q_loc = Quaternion((qw, qx, qy, qz))
            else:
                q_loc = Quaternion((1.0, 0.0, 0.0, 0.0))
            posed_world[i] = posed_world[par] @ (Matrix.Translation(p_loc) @ q_loc.to_matrix().to_4x4())
    return [posed_world[i] @ Matrix.Translation(-bind_world[i]) for i in range(n_bones)]


def build_posed_mesh_object(
    name: str,
    parsed: dict,
    skin_mats: list[Matrix],
    atlas_path: Path,
    apply_morph_frame: int | None = None,
    outline_thickness: float = 0.0018,
    tint_hex: str = "#ffffff",
) -> bpy.types.Object:
    vc = parsed["v_count"]
    p_flat = parsed["positions"]
    positions = [[p_flat[i * 3], p_flat[i * 3 + 1], p_flat[i * 3 + 2]] for i in range(vc)]
    if apply_morph_frame is not None and parsed["morphs"]:
        fr = parsed["morphs"][apply_morph_frame]
        for vi, (dp, _dn) in fr["deltas"].items():
            positions[vi][0] += dp[0]
            positions[vi][1] += dp[1]
            positions[vi][2] += dp[2]

    si_flat = parsed["skin_idx"]
    sw_flat = parsed["skin_w"]
    posed_bl = []
    for vi in range(vc):
        vp = Vector(positions[vi])
        out = Vector((0.0, 0.0, 0.0))
        for k in range(4):
            w = sw_flat[vi * 4 + k]
            if w > 1e-6:
                out += (skin_mats[si_flat[vi * 4 + k]] @ vp) * w
        posed_bl.append(common.three_to_blender_pos((out.x, out.y, out.z)))

    mesh_data = bpy.data.meshes.new(name)
    tris = [(parsed["indices"][i], parsed["indices"][i + 1], parsed["indices"][i + 2]) for i in range(0, len(parsed["indices"]), 3)]
    mesh_data.from_pydata(posed_bl, [], tris)
    uv_layer = mesh_data.uv_layers.new(name="UVMap")
    uv0 = parsed["uv0"]
    for poly in mesh_data.polygons:
        for li in poly.loop_indices:
            vi = mesh_data.loops[li].vertex_index
            uv_layer.data[li].uv = (uv0[vi * 2], 1.0 - uv0[vi * 2 + 1])
    mesh_data.polygons.foreach_set("use_smooth", [True] * len(mesh_data.polygons))
    mesh_data.update()

    obj = bpy.data.objects.new(name, mesh_data)
    bpy.context.scene.collection.objects.link(obj)
    mat = create_tinted_anime_material(f"Mat_{name}", atlas_path, tint_hex)
    obj.data.materials.append(mat)
    common.attach_inverted_hull_outline(obj, thickness=outline_thickness, ink_color=(0.08, 0.08, 0.10, 1.0))
    return obj


def add_studio_lights_and_cam(eye: Vector, tgt: Vector, lens: float = 50.0) -> None:
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = lens
    cam = bpy.data.objects.new("Cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.location = eye
    cam.rotation_euler = (tgt - eye).to_track_quat("-Z", "Y").to_euler()

    key = bpy.data.lights.new("Key", "SUN")
    key.energy = 2.6
    key_o = bpy.data.objects.new("Key", key)
    bpy.context.scene.collection.objects.link(key_o)
    key_o.rotation_euler = (math.radians(48), 0.0, math.radians(-35))


def fit_bag_positions_to_outfit(bag_parsed: dict, body_parsed: dict, body_def: dict, bag_id: str) -> dict:
    """Exact Python mirror of loader.js _fitBagGeometryToOutfit so renders match live WebGL 1:1."""
    hip_y = float(body_def["bones"][0]["pos"][1])
    s = hip_y / 0.972
    sh_y = hip_y + float(body_def["bones"][1]["pos"][1])
    y_min = hip_y - 0.30 * s
    y_max = sh_y + 0.14 * s

    mp = body_parsed["positions"]
    msi = body_parsed["skin_idx"]
    msw = body_parsed["skin_w"]
    torso_pts = []
    for i in range(body_parsed["v_count"]):
        x, y, z = mp[i * 3], mp[i * 3 + 1], mp[i * 3 + 2]
        if y < y_min or y > y_max or abs(x) > 0.25 * s:
            continue
        w_t = sum(msw[i * 4 + k] for k in range(4) if msi[i * 4 + k] in (0, 1, 11, 15))
        if w_t < 0.35:
            continue
        r = math.hypot(x, z)
        if r < 0.04 * s:
            continue
        torso_pts.append((x, y, z, r, x / r, z / r))

    bp = list(bag_parsed["positions"])
    is_pack = bag_id in ("daypack", "hiking")
    clear_rad = 0.0085 * s
    clear_top = 0.0085 * s

    pack_push_z = 0.0
    if is_pack:
        for i in range(bag_parsed["v_count"]):
            bx, by, bz = bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2]
            if bz > -0.075 * s or bz < -0.175 * s:
                continue
            min_bz = 0.0
            for tx, ty, tz, *_ in torso_pts:
                if tz >= 0.0 or abs(ty - by) > 0.028 * s or abs(tx - bx) > 0.032 * s:
                    continue
                if tz < min_bz:
                    min_bz = tz
            if min_bz < 0.0:
                pack_push_z = max(pack_push_z, bz - (min_bz - 0.006 * s))
        pack_push_z = min(0.038 * s, max(0.0, pack_push_z))

    for i in range(bag_parsed["v_count"]):
        bx, by, bz = bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2]
        if is_pack and bz < -0.08 * s and pack_push_z > 0.0:
            bz -= pack_push_z
        r_bag = math.hypot(bx, bz)
        if r_bag > 0.03 * s and (not is_pack or bz > -0.14 * s):
            nx, nz = bx / r_bag, bz / r_bag
            max_br = 0.0
            max_by = -1e9
            near_sh = by > sh_y - 0.04 * s
            for tx, ty, tz, tr, tnx, tnz in torso_pts:
                if abs(ty - by) <= 0.044 * s and (nx * tnx + nz * tnz) >= 0.90:
                    if tr > max_br:
                        max_br = tr
                if near_sh and abs(tx - bx) <= 0.036 * s and abs(tz - bz) <= 0.036 * s:
                    if ty > max_by:
                        max_by = ty
            if max_br > 0.0 and r_bag < max_br + clear_rad:
                push = min(0.042 * s, (max_br + clear_rad) - r_bag)
                bx += nx * push
                bz += nz * push
            if near_sh and max_by > -1e8 and by < max_by + clear_top:
                by += min(0.032 * s, (max_by + clear_top) - by)
        bp[i * 3], bp[i * 3 + 1], bp[i * 3 + 2] = bx, by, bz

    out = dict(bag_parsed)
    out["positions"] = tuple(bp)
    return out


# 1. Render 12 Seated Skirt Drape previews
for outfit_id, body_key, hair_code in SEATED_CASES:
    body_def = common.get_body_def(manifest, body_key)
    v = staging["outfits"][outfit_id]["variants"][body_key]
    parsed = common.read_anpm(common.STAGING_ROOT / v["mesh"])
    hip_pos, quats = sample_clip_pose_three(body_def, "Sit", 4.0)
    skin_mats = build_skin_mats(body_def, hip_pos, quats, zero_skirt_bones=True)

    common.reset_scene()
    build_posed_mesh_object(
        f"Sit_{outfit_id}_{body_key}", parsed, skin_mats, common.STAGING_ROOT / v["atlas"],
        apply_morph_frame=-1, outline_thickness=0.0018,
    )
    h_var = staging["hairs"][hair_code]["variants"][body_key]
    h_parsed = common.read_anpm(common.STAGING_ROOT / h_var["mesh"])
    h_atlas = common.STAGING_ROOT / (h_var.get("atlas") or staging["hairs"][hair_code]["atlas"])
    build_posed_mesh_object(
        f"Hair_{hair_code}", h_parsed, skin_mats, h_atlas,
        apply_morph_frame=None, outline_thickness=0.0013,
    )

    s = body_def["bones"][0]["pos"][1] / 0.972
    seat_h = hip_pos[1] - 0.095 * s
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -hip_pos[2] - 0.04 * s, seat_h - 0.025))
    bench = bpy.context.active_object
    bench.scale = (0.72, 0.34, 0.05)
    bmat = bpy.data.materials.new("BenchMat")
    bmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.48, 0.45, 0.40, 1.0)
    bench.data.materials.append(bmat)

    tgt = Vector((0.0, -(hip_pos[2] + 0.10 * s), hip_pos[1] + 0.14 * s))
    eye = tgt + Vector((1.65 * s, -1.35 * s, 0.38 * s))
    add_studio_lights_and_cam(eye, tgt, lens=50.0)
    common.configure_render_settings(size=768)
    bpy.context.scene.render.filepath = str(OUT_ROOT / "seated" / f"{outfit_id}-{body_key}.png")
    bpy.ops.render.render(write_still=True)

# 2. Render 5 Footwear close-up previews
for outfit_id, body_key in FOOTWEAR_CASES:
    body_def = common.get_body_def(manifest, body_key)
    v = staging["outfits"][outfit_id]["variants"][body_key]
    common.reset_scene()
    arm_obj = common.create_canonical_armature(body_def, name="Armature")
    mat = common.create_anime_material(f"FootMat_{outfit_id}", common.STAGING_ROOT / v["atlas"])
    obj = common.import_anpm_as_mesh_object(
        common.STAGING_ROOT / v["mesh"], name=f"Foot_{outfit_id}",
        bone_names=bone_names, armature_obj=arm_obj, material=mat,
    )
    common.attach_inverted_hull_outline(obj, thickness=0.0016, ink_color=(0.08, 0.08, 0.10, 1.0))
    s = body_def["bones"][0]["pos"][1] / 0.972
    tgt = Vector((0.0, -0.02 * s, 0.22 * s))
    eye = tgt + Vector((0.68 * s, -0.96 * s, 0.22 * s))
    add_studio_lights_and_cam(eye, tgt, lens=65.0)
    common.configure_render_settings(size=768)
    bpy.context.scene.render.filepath = str(OUT_ROOT / "footwear" / f"{outfit_id}-{body_key}.png")
    bpy.ops.render.render(write_still=True)

# 3. Render 6 Streetwear + Decoupled Bag previews (with Layer-5 clearance + harmonized tints!)
for outfit_id, body_key, hair_code, bag_id, tint_hex, cam_off in BAG_CASES:
    body_def = common.get_body_def(manifest, body_key)
    v = staging["outfits"][outfit_id]["variants"][body_key]
    body_parsed = common.read_anpm(common.STAGING_ROOT / v["mesh"])
    bag_info = next(b for b in manifest["bagMeshes"] if b["body"] == body_key and b["bagId"] == bag_id)
    bag_parsed = common.read_anpm(common.MODEL_PUBLIC_ROOT / bag_info["mesh"])
    if not bag_id.startswith(("handbag-", "purse-")):
        bag_parsed = fit_bag_positions_to_outfit(bag_parsed, body_parsed, body_def, bag_id)

    hip_pos, quats = sample_clip_pose_three(body_def, "Idle", 0.0)
    skin_mats = build_skin_mats(body_def, hip_pos, quats, zero_skirt_bones=True)

    common.reset_scene()
    build_posed_mesh_object(
        f"Body_{outfit_id}", body_parsed, skin_mats, common.STAGING_ROOT / v["atlas"],
        apply_morph_frame=None, outline_thickness=0.0018,
    )
    h_var = staging["hairs"][hair_code]["variants"][body_key]
    h_parsed = common.read_anpm(common.STAGING_ROOT / h_var["mesh"])
    h_atlas = common.STAGING_ROOT / (h_var.get("atlas") or staging["hairs"][hair_code]["atlas"])
    build_posed_mesh_object(
        f"Hair_{hair_code}", h_parsed, skin_mats, h_atlas,
        apply_morph_frame=None, outline_thickness=0.0013,
    )
    build_posed_mesh_object(
        f"Bag_{bag_id}", bag_parsed, skin_mats, common.MODEL_PUBLIC_ROOT / manifest["sharedTextures"]["bagAtlas"],
        apply_morph_frame=None, outline_thickness=0.0016, tint_hex=tint_hex,
    )

    s = body_def["bones"][0]["pos"][1] / 0.972
    tgt = Vector((0.0, 0.0, 1.02 * s))
    eye = tgt + Vector((cam_off[0] * s, cam_off[1] * s, cam_off[2] * s))
    add_studio_lights_and_cam(eye, tgt, lens=50.0)
    common.configure_render_settings(size=768)
    bpy.context.scene.render.filepath = str(OUT_ROOT / "bags" / f"{outfit_id}-{bag_id}.png")
    bpy.ops.render.render(write_still=True)

print("METRO_BLENDER_JSON:" + json.dumps({
    "ok": True,
    "seated": len(SEATED_CASES),
    "footwear": len(FOOTWEAR_CASES),
    "bags": len(BAG_CASES),
}))
