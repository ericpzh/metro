"""Shared Blender 5.3 utilities for the Station Designer anime human pipeline.

Coordinate convention:
- model/public/anime-people/ (ANPM .mesh.bin & manifest.json):
    Right-handed Y-up (Three.js): +X = character left, +Y = up, +Z = forward.
    UV v = 0 at top of PNG (Three.js tex.flipY = false).
- Blender scene:
    Right-handed Z-up: +X = character left, -Y = forward (faces Numpad 1 Front), +Z = up.
    Transform: (x, y, z)_three -> (x, -z, y)_blender (det = +1, triangle winding preserved).
    Inverse:   (bx, by, bz)_blender -> (bx, bz, -by)_three.
    UV v_blender = 1.0 - v_three.
"""

from __future__ import annotations

import json
import math
import os
import struct
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import bpy
from mathutils import Euler, Matrix, Vector

ANPM_MAGIC = 0x4D504E41  # "ANPM"
ANPM_VERSION_STATIC = 1
ANPM_VERSION_MORPH = 2

REPO_ROOT = Path(__file__).resolve().parents[3]
MODEL_PUBLIC_ROOT = REPO_ROOT / "model" / "public" / "anime-people"
MANIFEST_PATH = MODEL_PUBLIC_ROOT / "manifest.json"
BLENDER_PROJECT_ROOT = REPO_ROOT / "blender" / "anime-people"
TEMPLATES_DIR = BLENDER_PROJECT_ROOT / "templates"
HAIR_SRC_DIR = BLENDER_PROJECT_ROOT / "hair"
OUTFIT_SRC_DIR = BLENDER_PROJECT_ROOT / "outfits"
STAGING_ROOT = REPO_ROOT / ".preview" / "blender-anime"
STAGING_MANIFEST_PATH = STAGING_ROOT / "manifest.json"

STUDIO_ANGLES = [
    ("front", "Front (0°)", 0.0),
    ("three-quarter", "3/4 (37°)", 37.0),
    ("side", "Side (90°)", 90.0),
    ("back", "Back (180°)", 180.0),
]

# Body landmark heights (metres, Y-up) from unity/Assets/StationDesigner/Editor/PassengerBases.cs
# Used for proportional refitting across woman / man / boy / girl.
BODY_PROPORTIONS: dict[str, dict[str, float]] = {
    "woman": {
        "height": 1.644,
        "head_breadth": 1.00,
        "body_breadth": 1.00,
    },
    "man": {
        "height": 1.750,
        "head_breadth": 1.04,
        "body_breadth": 1.12,
    },
    "boy": {
        "height": 1.320,
        "head_breadth": 0.94,
        "body_breadth": 0.84,
    },
    "girl": {
        "height": 1.250,
        "head_breadth": 0.92,
        "body_breadth": 0.80,
    },
}


def load_game_manifest() -> dict[str, Any]:
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def get_body_def(manifest: dict[str, Any], body_key: str) -> dict[str, Any]:
    for b in manifest["bodies"]:
        if b["key"] == body_key:
            return b
    raise ValueError(f"Unknown body key: {body_key}")


def three_to_blender_pos(v: tuple[float, float, float] | list[float]) -> Vector:
    return Vector((float(v[0]), -float(v[2]), float(v[1])))


def blender_to_three_pos(v: Vector) -> tuple[float, float, float]:
    return (float(v.x), float(v.z), float(-v.y))


def three_to_blender_norm(n: tuple[float, float, float] | list[float]) -> Vector:
    vec = Vector((float(n[0]), -float(n[2]), float(n[1])))
    if vec.length_squared > 1e-12:
        vec.normalize()
    return vec


def blender_to_three_norm(n: Vector) -> tuple[float, float, float]:
    vec = Vector((float(n.x), float(n.z), float(-n.y)))
    if vec.length_squared > 1e-12:
        vec.normalize()
    return (float(vec.x), float(vec.y), float(vec.z))


def compute_bone_world_positions_three(body_def: dict[str, Any]) -> list[Vector]:
    """Compute world-space bind positions in Three.js Y-up coordinates."""
    world: list[Vector] = []
    for b in body_def["bones"]:
        local = Vector((float(b["pos"][0]), float(b["pos"][1]), float(b["pos"][2])))
        parent_idx = int(b["parent"])
        if parent_idx < 0:
            world.append(local)
        else:
            world.append(world[parent_idx] + local)
    return world


def compute_bone_world_positions_blender(body_def: dict[str, Any]) -> list[Vector]:
    return [three_to_blender_pos((p.x, p.y, p.z)) for p in compute_bone_world_positions_three(body_def)]


def compute_head_metrics_blender(body_def: dict[str, Any]) -> dict[str, Any]:
    """Return Head, Fringe, HairBack positions and crown/chin Z estimates in Blender Z-up space."""
    wpos = compute_bone_world_positions_blender(body_def)
    names = [b["name"] for b in body_def["bones"]]
    idx = {n: i for i, n in enumerate(names)}
    head = wpos[idx["Head"]]
    fringe = wpos[idx["Fringe"]]
    hair_back = wpos[idx["HairBack"]]
    crown_z = float(body_def["baseHeightMetres"])
    head_height = max(0.15, crown_z - head.z)
    head_depth = max(0.08, abs(fringe.y - hair_back.y))
    return {
        "head": head,
        "fringe": fringe,
        "hair_back": hair_back,
        "crown_z": crown_z,
        "head_height": head_height,
        "head_depth": head_depth,
        "eye_z": float(body_def["eyeHeightMetres"]),
    }


def read_anpm(path: Path) -> dict[str, Any]:
    """Read an ANPM v1 or v2 .mesh.bin file into Python lists (in Three.js Y-up coords)."""
    raw = path.read_bytes()
    magic, version, v_count, i_count = struct.unpack_from("<IIII", raw, 0)
    if magic != ANPM_MAGIC:
        raise ValueError(f"Invalid ANPM magic 0x{magic:08x} in {path}")
    if version not in (1, 2):
        raise ValueError(f"Unsupported ANPM version {version} in {path}")

    off = 16
    pos_size = v_count * 3 * 4
    positions = struct.unpack_from(f"<{v_count * 3}f", raw, off)
    off += pos_size
    normals = struct.unpack_from(f"<{v_count * 3}f", raw, off)
    off += pos_size
    uv0 = struct.unpack_from(f"<{v_count * 2}f", raw, off)
    off += v_count * 2 * 4
    uv1 = struct.unpack_from(f"<{v_count * 2}f", raw, off)
    off += v_count * 2 * 4
    skin_idx = struct.unpack_from(f"<{v_count * 4}B", raw, off)
    off += v_count * 4
    skin_w = struct.unpack_from(f"<{v_count * 4}f", raw, off)
    off += v_count * 4 * 4
    indices = struct.unpack_from(f"<{i_count}I", raw, off)
    off += i_count * 4

    morphs = []
    if version == 2 and off + 4 <= len(raw):
        frame_count = struct.unpack_from("<I", raw, off)[0]
        off += 4
        for _ in range(frame_count):
            stop = struct.unpack_from("<f", raw, off)[0]
            off += 4
            deltas: dict[int, tuple[tuple[float, float, float], tuple[float, float, float]]] = {}
            while off + 4 <= len(raw):
                vi = struct.unpack_from("<i", raw, off)[0]
                off += 4
                if vi == -1:
                    break
                dx, dy, dz, nx, ny, nz = struct.unpack_from("<6f", raw, off)
                off += 24
                deltas[vi] = ((dx, dy, dz), (nx, ny, nz))
            morphs.append({"stop": stop, "deltas": deltas})

    return {
        "version": version,
        "v_count": v_count,
        "i_count": i_count,
        "positions": positions,
        "normals": normals,
        "uv0": uv0,
        "uv1": uv1,
        "skin_idx": skin_idx,
        "skin_w": skin_w,
        "indices": indices,
        "morphs": morphs,
    }


def write_anpm(
    path: Path,
    positions_three: list[tuple[float, float, float]],
    normals_three: list[tuple[float, float, float]],
    uv0_three: list[tuple[float, float]],
    uv1_three: list[tuple[float, float]],
    skin_indices: list[tuple[int, int, int, int]],
    skin_weights: list[tuple[float, float, float, float]],
    triangles: list[tuple[int, int, int]],
    morphs: list[dict[str, Any]] | None = None,
) -> None:
    """Write an ANPM v1 (or v2 with morphs) .mesh.bin file compatible with model/src/anime-people/loader.js."""
    v_count = len(positions_three)
    i_count = len(triangles) * 3
    version = ANPM_VERSION_MORPH if morphs else ANPM_VERSION_STATIC

    buf = bytearray()
    buf += struct.pack("<IIII", ANPM_MAGIC, version, v_count, i_count)

    flat_pos = [c for p in positions_three for c in p]
    flat_nrm = [c for n in normals_three for c in n]
    flat_uv0 = [c for u in uv0_three for c in u]
    flat_uv1 = [c for u in uv1_three for c in u]
    flat_si = [max(0, min(49, int(c))) for si in skin_indices for c in si]
    flat_sw = [float(c) for sw in skin_weights for c in sw]
    flat_idx = [int(c) for t in triangles for c in t]

    buf += struct.pack(f"<{len(flat_pos)}f", *flat_pos)
    buf += struct.pack(f"<{len(flat_nrm)}f", *flat_nrm)
    buf += struct.pack(f"<{len(flat_uv0)}f", *flat_uv0)
    buf += struct.pack(f"<{len(flat_uv1)}f", *flat_uv1)
    buf += struct.pack(f"<{len(flat_si)}B", *flat_si)
    buf += struct.pack(f"<{len(flat_sw)}f", *flat_sw)
    buf += struct.pack(f"<{len(flat_idx)}I", *flat_idx)

    if morphs:
        buf += struct.pack("<I", len(morphs))
        for frame in morphs:
            buf += struct.pack("<f", float(frame["stop"]))
            for vi, (dp, dn) in sorted(frame["deltas"].items()):
                buf += struct.pack("<i6f", int(vi), dp[0], dp[1], dp[2], dn[0], dn[1], dn[2])
            buf += struct.pack("<i", -1)

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(bytes(buf))


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    if scene.world is None:
        scene.world = bpy.data.worlds.new("StudioWorld")
    nt = scene.world.node_tree
    if nt is None:
        scene.world.use_nodes = True
        nt = scene.world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        # Match studio #cadbd8 in linear space (~0.59, 0.71, 0.69)
        bg.inputs[0].default_value = (0.588, 0.712, 0.690, 1.0)
        bg.inputs[1].default_value = 0.75


def ensure_collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target = parent or bpy.context.scene.collection
        target.children.link(col)
    return col


def link_only_to_collection(obj: bpy.types.Object, col: bpy.types.Collection) -> None:
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def create_canonical_armature(
    body_def: dict[str, Any],
    name: str = "Armature",
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    """Create the exact 50-bone Station Designer armature in Blender Z-up space."""
    arm_data = bpy.data.armatures.new(name + "Data")
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new(name, arm_data)
    col = collection or bpy.context.scene.collection
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    wpos = compute_bone_world_positions_blender(body_def)
    bones_def = body_def["bones"]
    children_map: dict[int, list[int]] = {i: [] for i in range(len(bones_def))}
    for i, b in enumerate(bones_def):
        p = int(b["parent"])
        if p >= 0:
            children_map[p].append(i)

    edit_bones: list[bpy.types.EditBone] = []
    for i, b in enumerate(bones_def):
        eb = arm_data.edit_bones.new(b["name"])
        head = wpos[i]
        eb.head = head

        # Choose a clean visual tail pointing toward primary child (or short canonical offset).
        kids = children_map[i]
        tail = None
        if len(kids) == 1:
            cand = wpos[kids[0]]
            if (cand - head).length > 0.004:
                tail = cand
        if tail is None:
            bname = b["name"]
            if bname == "Head":
                tail = head + Vector((0.0, 0.0, 0.16))
            elif bname == "Fringe":
                tail = head + Vector((0.0, -0.04, -0.05))
            elif bname == "HairBack":
                tail = head + Vector((0.0, 0.05, -0.10))
            elif "Foot" in bname:
                tail = head + Vector((0.0, -0.08, -0.02))
            elif "Thumb" in bname or "Index" in bname or "Middle" in bname or "Ring" in bname or "Little" in bname:
                tail = head + Vector((0.0, 0.0, -0.02))
            else:
                tail = head + Vector((0.0, 0.0, 0.06))
        eb.tail = tail
        eb.use_deform = True
        edit_bones.append(eb)

    for i, b in enumerate(bones_def):
        p = int(b["parent"])
        if p >= 0:
            edit_bones[i].parent = edit_bones[p]
            edit_bones[i].use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")
    arm_obj.show_in_front = True
    arm_obj["metro_body_key"] = body_def["key"]
    arm_obj["metro_bone_count"] = len(bones_def)
    return arm_obj


def create_anime_material(
    name: str,
    image_path: Path | None = None,
    base_color: tuple[float, float, float, float] = (0.14, 0.16, 0.22, 1.0),
    cel_shaded: bool = True,
) -> bpy.types.Material:
    """Create a crisp 2D cel-shaded Blender material matching StationAnimePerson.shader."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = mat.node_tree
    if nt is None:
        mat.use_nodes = True
        nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (760, 0)

    if image_path is not None and image_path.exists():
        img = bpy.data.images.load(str(image_path), check_existing=True)
        img.colorspace_settings.name = "sRGB"
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-360, 120)
        tex.image = img
        tex.extension = "EXTEND"
        # Use Closest + 16x Eevee TAA supersampling so Blender 5.3 headless Eevee's isotropic
        # mipmap selection never crushes stretched garment UV zones (lapels, sleeves, pockets).
        tex.interpolation = "Closest"
        color_socket = tex.outputs["Color"]
    else:
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.location = (-360, 120)
        rgb.outputs[0].default_value = base_color
        color_socket = rgb.outputs["Color"]

    if cel_shaded:
        # Exact linear-space match to StationAnimePerson.shader (material.js):
        # TexImage (sRGB) -> linear albedo; multiply by luminous skyAmb + wrapKey direct (0.94..1.14)
        # so dark/black hair stays crisp and luminous from every angle (never crushed dark on back!).
        geom = nt.nodes.new("ShaderNodeNewGeometry")
        geom.location = (-460, -180)

        # Key light matching Three.js uLightDir = normalize(-0.45, 0.72, 0.53) -> Blender (-0.45, -0.53, 0.72)
        dot = nt.nodes.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        dot.location = (-240, -180)
        dot.inputs[1].default_value = (-0.452, -0.532, 0.723)
        nt.links.new(geom.outputs["Normal"], dot.inputs[0])

        # Bright wrap studio fill (mirrors skyAmb ~0.42 + direct 0.64*(0.62+0.38*wrapKey) -> [0.92, 1.14])
        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.location = (-20, -180)
        ramp.clamp = True
        ramp.inputs["From Min"].default_value = -0.35
        ramp.inputs["From Max"].default_value = 0.65
        ramp.inputs["To Min"].default_value = 0.94
        ramp.inputs["To Max"].default_value = 1.14
        nt.links.new(dot.outputs["Value"], ramp.inputs["Value"])

        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.location = (240, 60)
        mix.inputs["Factor"].default_value = 1.0
        nt.links.new(color_socket, mix.inputs[6])
        nt.links.new(ramp.outputs["Result"], mix.inputs[7])

        emis = nt.nodes.new("ShaderNodeEmission")
        emis.location = (500, 40)
        emis.inputs["Strength"].default_value = 1.0
        nt.links.new(mix.outputs[2], emis.inputs["Color"])
        nt.links.new(emis.outputs["Emission"], out.inputs["Surface"])
    else:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (220, 0)
        bsdf.inputs["Roughness"].default_value = 0.88
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.12
        nt.links.new(color_socket, bsdf.inputs["Base Color"])
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    return mat


def create_outline_material(
    name: str = "AnimeOutlineMat",
    color: tuple[float, float, float, float] = (0.025, 0.028, 0.042, 1.0),
) -> bpy.types.Material:
    """Backface-culled dark ink material for inverted-hull anime outlines in Eevee renders."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = mat.node_tree
    if nt is None:
        mat.use_nodes = True
        nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emis = nt.nodes.new("ShaderNodeEmission")
    emis.inputs["Color"].default_value = color
    emis.inputs["Strength"].default_value = 1.0
    nt.links.new(emis.outputs["Emission"], out.inputs["Surface"])
    if hasattr(mat, "use_backface_culling"):
        mat.use_backface_culling = True
    return mat


def attach_inverted_hull_outline(
    obj: bpy.types.Object,
    thickness: float = 0.0022,
    ink_color: tuple[float, float, float, float] = (0.025, 0.028, 0.042, 1.0),
) -> None:
    """Attach a crisp inverted-hull anime outline modifier (matching StationAnimePerson.shader)."""
    outline_mat = create_outline_material(f"{obj.name}_OutlineMat", ink_color)
    if outline_mat.name not in [m.name for m in obj.data.materials if m]:
        obj.data.materials.append(outline_mat)
    mat_idx = len(obj.data.materials) - 1
    mod = obj.modifiers.new(name="AnimeOutline", type="SOLIDIFY")
    mod.thickness = -abs(thickness)
    mod.offset = 1.0
    mod.use_flip_normals = True
    mod.material_offset = mat_idx
    mod.use_rim = False


def import_anpm_as_mesh_object(
    anpm_path: Path,
    name: str,
    bone_names: list[str],
    armature_obj: bpy.types.Object | None = None,
    material: bpy.types.Material | None = None,
    collection: bpy.types.Collection | None = None,
) -> bpy.types.Object:
    """Import an ANPM .mesh.bin file into Blender with exact vertices, UVs, and 50-bone vertex groups."""
    data = read_anpm(anpm_path)
    v_count = data["v_count"]
    i_count = data["i_count"]
    pos = data["positions"]
    uv0 = data["uv0"]
    uv1 = data["uv1"]
    skin_idx = data["skin_idx"]
    skin_w = data["skin_w"]
    indices = data["indices"]

    verts = [
        three_to_blender_pos((pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]))
        for i in range(v_count)
    ]
    faces = [
        (indices[i], indices[i + 1], indices[i + 2])
        for i in range(0, i_count, 3)
        if indices[i] != indices[i + 1] and indices[i + 1] != indices[i + 2] and indices[i] != indices[i + 2]
    ]

    mesh = bpy.data.meshes.new(name + "Mesh")
    mesh.from_pydata(verts, [], faces)
    mesh.update()

    # Populate UVMap and uv1 (outline taper)
    uv_layer0 = mesh.uv_layers.new(name="UVMap")
    uv_layer1 = mesh.uv_layers.new(name="OutlineTaper")
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            uv_layer0.data[li].uv = (uv0[vi * 2], 1.0 - uv0[vi * 2 + 1])
            uv_layer1.data[li].uv = (uv1[vi * 2], 1.0 - uv1[vi * 2 + 1])

    # Smooth shading + restore exact exported custom vertex normals (e.g. 90% smooth anime hair normals)
    if hasattr(mesh, "polygons"):
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    normals = data.get("normals")
    if normals and len(normals) == v_count * 3 and hasattr(mesh, "normals_split_custom_set_from_vertices"):
        custom_norms = [
            three_to_blender_norm((normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]))
            for i in range(v_count)
        ]
        try:
            mesh.normals_split_custom_set_from_vertices(custom_norms)
        except Exception:
            pass

    obj = bpy.data.objects.new(name, mesh)
    col = collection or bpy.context.scene.collection
    col.objects.link(obj)

    if material is not None:
        obj.data.materials.append(material)

    # Create all 50 canonical vertex groups in order
    vgroups = [obj.vertex_groups.new(name=bn) for bn in bone_names]
    for vi in range(v_count):
        base = vi * 4
        for k in range(4):
            w = float(skin_w[base + k])
            if w > 1e-5:
                bi = int(skin_idx[base + k])
                if 0 <= bi < len(vgroups):
                    vgroups[bi].add([vi], w, "ADD")

    if armature_obj is not None:
        obj.parent = armature_obj
        mod = obj.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = armature_obj

    return obj


def create_studio_rig(
    body_def: dict[str, Any],
    collection: bpy.types.Collection,
    head_focus: bool = False,
) -> dict[str, bpy.types.Object]:
    """Create studio key/fill lights and 4 turntable cameras matching model/anime-compare."""
    height = float(body_def["baseHeightMetres"])
    target_z = height * (0.835 if head_focus else 0.54)
    radius = height * (0.64 if head_focus else 2.15)
    cam_off_z = height * (0.03 if head_focus else 0.14)

    target = bpy.data.objects.new("StudioTarget", None)
    target.empty_display_type = "PLAIN_AXES"
    target.empty_display_size = 0.08
    target.location = (0.0, 0.0, target_z)
    collection.objects.link(target)

    # Key directional sun matching Three.js keyLight (-3, 5, 4) -> Blender (-3, -4, 5)
    sun_data = bpy.data.lights.new("StudioKeyLight", type="SUN")
    sun_data.energy = 2.4
    sun_data.color = (1.0, 0.98, 0.94)
    sun_obj = bpy.data.objects.new("StudioKeyLight", sun_data)
    sun_obj.location = (-2.0, -3.0, 4.0)
    sun_dir = (Vector((0.0, 0.0, target_z)) - sun_obj.location).normalized()
    sun_obj.rotation_euler = sun_dir.to_track_quat("-Z", "Y").to_euler()
    collection.objects.link(sun_obj)

    fill_data = bpy.data.lights.new("StudioFillLight", type="SUN")
    fill_data.energy = 0.9
    fill_data.color = (0.92, 0.96, 1.0)
    fill_obj = bpy.data.objects.new("StudioFillLight", fill_data)
    fill_obj.location = (2.5, 2.0, 2.2)
    fill_dir = (Vector((0.0, 0.0, target_z)) - fill_obj.location).normalized()
    fill_obj.rotation_euler = fill_dir.to_track_quat("-Z", "Y").to_euler()
    collection.objects.link(fill_obj)

    cam_data = bpy.data.cameras.new("StudioCamera")
    cam_data.lens_unit = "FOV"
    cam_data.angle = math.radians(32.0)
    cam_data.clip_start = 0.05
    cam_data.clip_end = 50.0
    cam_obj = bpy.data.objects.new("StudioCamera", cam_data)
    collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    # Default to 3/4 view
    place_studio_camera(cam_obj, target_z, radius, cam_off_z, 37.0)

    return {
        "target": target,
        "key_light": sun_obj,
        "fill_light": fill_obj,
        "camera": cam_obj,
    }


def place_studio_camera(
    cam_obj: bpy.types.Object,
    target_z: float,
    radius: float,
    cam_off_z: float,
    azimuth_deg: float,
) -> None:
    """Position camera around character in Blender Z-up space (0° = front -Y, 90° = side +X, 180° = back +Y)."""
    rad = math.radians(azimuth_deg)
    # Match model/anime-compare angles: 0° faces front (-Y), +37° moves toward +X (character left).
    x = math.sin(rad) * radius
    y = -math.cos(rad) * radius
    z = target_z + cam_off_z
    cam_obj.location = (x, y, z)
    direction = (Vector((0.0, 0.0, target_z)) - cam_obj.location).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def configure_render_settings(size: int = 2048) -> None:
    scene = bpy.context.scene
    # Factory-startup defaults to FILTER_2 (2x anisotropy), which crushes stretched UV zones
    # (sleeves, lapels, pockets) by 3-4 mip levels in Eevee! Force full 16x anisotropic filtering.
    try:
        bpy.context.preferences.system.anisotropic_filter = "FILTER_16"
    except Exception:
        pass
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.filter_size = 0.55
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 16
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = False


def render_turnaround(
    out_dir: Path,
    body_def: dict[str, Any],
    head_focus: bool = False,
    size: int = 2048,
    camera_obj: bpy.types.Object | None = None,
) -> dict[str, str]:
    """Render 4 studio angles (front, three-quarter, side, back) and return angle->relative path map."""
    out_dir.mkdir(parents=True, exist_ok=True)
    configure_render_settings(size=size)

    cam = camera_obj or bpy.context.scene.camera
    if cam is None:
        studio_col = ensure_collection("StudioRig")
        rig = create_studio_rig(body_def, studio_col, head_focus=head_focus)
        cam = rig["camera"]

    height = float(body_def["baseHeightMetres"])
    target_z = height * (0.835 if head_focus else 0.54)
    radius = height * (0.64 if head_focus else 2.15)
    cam_off_z = height * (0.03 if head_focus else 0.14)

    result: dict[str, str] = {}
    for angle_id, _label, az_deg in STUDIO_ANGLES:
        place_studio_camera(cam, target_z, radius, cam_off_z, az_deg)
        out_path = out_dir / f"{angle_id}.png"
        bpy.context.scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
        result[angle_id] = out_path.relative_to(STAGING_ROOT).as_posix()
    return result


def load_staging_manifest() -> dict[str, Any]:
    if STAGING_MANIFEST_PATH.exists():
        try:
            with open(STAGING_MANIFEST_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                data.setdefault("schemaVersion", 1)
                data.setdefault("hairs", {})
                data.setdefault("outfits", {})
                return data
        except Exception:
            pass
    return {
        "schemaVersion": 1,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
        "blenderVersion": bpy.app.version_string,
        "hairs": {},
        "outfits": {},
    }


def save_staging_entry(section: str, key: str, entry: dict[str, Any]) -> None:
    """Publish one finished export without rolling back other concurrent exports."""
    STAGING_ROOT.mkdir(parents=True, exist_ok=True)
    with (STAGING_ROOT / "manifest.lock").open("a+b") as lock:
        # Process-owned locks are released on close, even if Blender exits early.
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX)

        data = load_staging_manifest()
        data[section][key] = entry
        data["updatedAt"] = datetime.now(timezone.utc).isoformat()
        data["blenderVersion"] = bpy.app.version_string
        temp = STAGING_MANIFEST_PATH.with_suffix(".tmp")
        temp.write_text(json.dumps(data, indent=2, sort_keys=True), encoding="utf-8")
        temp.replace(STAGING_MANIFEST_PATH)


def extract_evaluated_mesh_for_anpm(
    objs: list[bpy.types.Object],
    bone_names: list[str],
    default_taper: float = 0.0,
) -> dict[str, Any]:
    """Evaluate curves/meshes in world space, triangulate, and pack arrays ready for write_anpm."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    bone_idx_map = {name: i for i, name in enumerate(bone_names)}

    positions_three: list[tuple[float, float, float]] = []
    normals_three: list[tuple[float, float, float]] = []
    uv0_three: list[tuple[float, float]] = []
    uv1_three: list[tuple[float, float]] = []
    skin_indices: list[tuple[int, int, int, int]] = []
    skin_weights: list[tuple[float, float, float, float]] = []
    triangles: list[tuple[int, int, int]] = []
    warnings: list[str] = []

    for obj in objs:
        if obj.type not in ("MESH", "CURVE", "SURFACE", "META"):
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        me = eval_obj.to_mesh()
        if me is None or len(me.vertices) == 0:
            if me is not None:
                eval_obj.to_mesh_clear()
            continue

        try:
            me.transform(obj.matrix_world)
            me.calc_loop_triangles()

            uv0_layer = me.uv_layers.get("UVMap") or (me.uv_layers[0] if len(me.uv_layers) > 0 else None)
            uv1_layer = me.uv_layers.get("OutlineTaper") or me.uv_layers.get("uv1")

            if uv0_layer is None:
                warnings.append(f"{obj.name}: missing UVMap; defaulted to (0.5, 0.5)")

            vg_to_bone: dict[int, int] = {}
            for vg in obj.vertex_groups:
                if vg.name in bone_idx_map:
                    vg_to_bone[vg.index] = bone_idx_map[vg.name]

            # Preserve both texture seams and per-corner outline suppression.
            vert_cache: dict[tuple[Any, ...], int] = {}

            for tri in me.loop_triangles:
                # UV sphere poles can have distinct IDs at the same point.
                # Keep coincident seams that can open under different skinning.
                corners = [me.vertices[i] for i in tri.vertices]
                if any(
                    a.co[:] == b.co[:]
                    and [(g.group, g.weight) for g in a.groups] == [(g.group, g.weight) for g in b.groups]
                    for a, b in zip(corners, corners[1:] + corners[:1])
                ):
                    continue
                tri_verts = []
                for li in tri.loops:
                    loop = me.loops[li]
                    vi = loop.vertex_index
                    v = me.vertices[vi]
                    p_three = blender_to_three_pos(v.co)
                    n_bl = loop.normal if loop.normal.length_squared > 1e-12 else v.normal
                    n_three = blender_to_three_norm(n_bl)

                    if uv0_layer is not None:
                        u0, v0 = uv0_layer.data[li].uv
                        uv0_val = (float(u0), float(1.0 - v0))
                    else:
                        uv0_val = (0.5, 0.5)

                    if uv1_layer is not None:
                        u1, v1 = uv1_layer.data[li].uv
                        uv1_val = (float(u1), float(1.0 - v1))
                    else:
                        uv1_val = (1.0, float(default_taper))

                    key = (
                        vi,
                        round(uv0_val[0], 5),
                        round(uv0_val[1], 5),
                        uv1_val,
                        round(n_three[0], 4),
                        round(n_three[1], 4),
                        round(n_three[2], 4),
                    )
                    out_vi = vert_cache.get(key)
                    if out_vi is None:
                        out_vi = len(positions_three)
                        vert_cache[key] = out_vi
                        positions_three.append(p_three)
                        normals_three.append(n_three)
                        uv0_three.append(uv0_val)
                        uv1_three.append(uv1_val)

                        # Top-4 bone weights normalized to sum = 1.0
                        pairs = []
                        for g in v.groups:
                            bi = vg_to_bone.get(g.group)
                            if bi is not None and g.weight > 1e-5:
                                pairs.append((bi, float(g.weight)))
                        pairs.sort(key=lambda item: item[1], reverse=True)
                        pairs = pairs[:4]
                        if not pairs:
                            pairs = [(0, 1.0)]
                        total_w = sum(w for _, w in pairs)
                        if total_w <= 1e-6:
                            pairs = [(0, 1.0)]
                            total_w = 1.0
                        norm_pairs = [(bi, w / total_w) for bi, w in pairs]
                        while len(norm_pairs) < 4:
                            norm_pairs.append((0, 0.0))
                        skin_indices.append(tuple(p[0] for p in norm_pairs))
                        skin_weights.append(tuple(p[1] for p in norm_pairs))

                    tri_verts.append(out_vi)

                if tri_verts[0] != tri_verts[1] and tri_verts[1] != tri_verts[2] and tri_verts[0] != tri_verts[2]:
                    triangles.append((tri_verts[0], tri_verts[1], tri_verts[2]))
        finally:
            eval_obj.to_mesh_clear()

    return {
        "positions": positions_three,
        "normals": normals_three,
        "uv0": uv0_three,
        "uv1": uv1_three,
        "skin_indices": skin_indices,
        "skin_weights": skin_weights,
        "triangles": triangles,
        "warnings": warnings,
    }


def export_selected_glb(objs: list[bpy.types.Object], out_path: Path, armature_obj: bpy.types.Object | None = None) -> None:
    """Export selected objects (+ optional armature) as a clean +Y-up GLB."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.select_set(True)
    if armature_obj is not None:
        armature_obj.select_set(True)
        bpy.context.view_layer.objects.active = armature_obj
    elif objs:
        bpy.context.view_layer.objects.active = objs[0]

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_skins=True,
        export_animations=False,
    )
