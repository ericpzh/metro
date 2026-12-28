"""Shared Blender 5.3 helpers for Station Designer exit canopy & portal modeling."""

import json
import math
import os
import sys
import bpy
from mathutils import Vector

JSON_MARKER = "METRO_BLENDER_JSON:"

EXPORT_COLLECTIONS = (
    "ExitThreshold",
    "ExitStructure",
    "ExitCanopy",
    "ExitGlazing",
    "ExitSignage",
    "ExitPad",
)

SIGN_NAME_SUBSTRINGS = (
    "entrance-sign",
    "rooftop-front-sign",
    "rooftop-side-sign",
    "entrance-side-logo",
    "shenzhen-blade",
    "nanjing-roof-sign",
    "nanjing-crest",
    "tianjin-roof-sign",
)

THRESHOLD_PREFIXES = (
    "exit-granite-tread",
    "exit-anti-slip-nosing",
    "exit-drain-trench",
    "exit-drain-grate",
    "exit-step-handrail",
)


def parse_script_args():
    if "--" in sys.argv:
        return sys.argv[sys.argv.index("--") + 1:]
    return []


def emit_json(payload):
    print(f"{JSON_MARKER}{json.dumps(payload, separators=(',', ':'))}", flush=True)


def ensure_collection(name, parent=None):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        if parent is None:
            bpy.context.scene.collection.children.link(col)
        else:
            parent.children.link(col)
    return col


def move_to_collection(obj, target_col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    target_col.objects.link(obj)


def is_sign_object(obj):
    n = obj.name.lower()
    if any(tok in n for tok in SIGN_NAME_SUBSTRINGS):
        return True
    for m in (obj.data.materials or []) if obj.type == "MESH" else []:
        if m and ("header" in m.name.lower() or "plate_" in m.name.lower()):
            return True
    return False


def is_glass_object(obj):
    if obj.type != "MESH":
        return False
    if "glass" in obj.name.lower():
        return True
    for m in (obj.data.materials or []):
        if m and m.name.lower() == "glass":
            return True
    return False


def classify_object_collection(obj, in_threshold=False):
    n = obj.name.lower()
    if in_threshold or n.startswith(THRESHOLD_PREFIXES):
        return "ExitThreshold"
    if n.startswith("exit-concrete-base"):
        return "ExitPad"
    if is_sign_object(obj):
        return "ExitSignage"
    if is_glass_object(obj):
        return "ExitGlazing"
    if any(k in n for k in ("roof", "canopy", "soffit", "eave", "vault", "standing-seams", "fascia", "light", "lamp", "downlight")):
        return "ExitCanopy"
    return "ExitStructure"


def triangle_count(obj):
    if obj.type != "MESH" or not obj.data:
        return 0
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def world_bounds(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    found = False
    for o in objs:
        if o.type != "MESH" or not o.data or len(o.data.vertices) == 0:
            continue
        found = True
        for corner in o.bound_box:
            wc = o.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    if not found:
        return {"min": [0, 0, 0], "max": [0, 0, 0], "size": [0, 0, 0]}
    size = max_v - min_v
    return {
        "min": [round(min_v.x, 5), round(min_v.y, 5), round(min_v.z, 5)],
        "max": [round(max_v.x, 5), round(max_v.y, 5), round(max_v.z, 5)],
        "size": [round(size.x, 5), round(size.y, 5), round(size.z, 5)],
    }


def setup_studio_rig():
    col = ensure_collection("StudioRig")
    col.hide_viewport = True
    col.hide_render = False

    scene = bpy.context.scene
    if not scene.world:
        scene.world = bpy.data.worlds.new("MetroExitStudioWorld")
    scene.world.use_nodes = True
    nt = scene.world.node_tree
    bg = nt.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.76, 0.80, 0.86, 1.0)
        bg.inputs[1].default_value = 0.9

    def add_light(name, ltype, energy, loc, rot_deg, size=3.0):
        ldata = bpy.data.lights.new(name=name, type=ltype)
        ldata.energy = energy
        if ltype == "AREA":
            ldata.size = size
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        col.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        return lobj

    add_light("StudioKeySun", "SUN", 2.8, (8.0, 10.0, 14.0), (42.0, 12.0, -35.0))
    add_light("StudioFillArea", "AREA", 220.0, (-8.0, 6.0, 6.0), (60.0, 0.0, 125.0), size=6.0)
    add_light("StudioRimArea", "AREA", 180.0, (0.0, -10.0, 6.5), (55.0, 0.0, 0.0), size=8.0)

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 38.0
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    col.objects.link(cam_obj)
    scene.camera = cam_obj


def render_exit_views(out_dir, meshes, width=960, height=540):
    os.makedirs(out_dir, exist_ok=True)
    scene = bpy.context.scene
    if not bpy.data.collections.get("StudioRig"):
        setup_studio_rig()
    cam = scene.camera
    if not cam:
        return []

    bounds = world_bounds(meshes)
    c = Vector((
        (bounds["min"][0] + bounds["max"][0]) * 0.5,
        (bounds["min"][1] + bounds["max"][1]) * 0.5,
        (bounds["min"][2] + bounds["max"][2]) * 0.5,
    ))
    max_span = max(bounds["size"][0], bounds["size"][1], bounds["size"][2], 4.0)

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    if hasattr(scene, "eevee") and hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 16

    views = [
        ("three-quarter", c + Vector((max_span * 0.78, max_span * 0.92, max_span * 0.42)), c + Vector((0, 0.4, 0.1))),
        ("portal", c + Vector((0.0, bounds["max"][1] - c.y + max_span * 0.65, 0.15)), c + Vector((0, 1.8, 0.2))),
        ("side", c + Vector((max_span * 1.15, 0.0, max_span * 0.18)), c),
    ]

    rendered = []
    for name, eye, target in views:
        cam.location = eye
        direction = (target - eye).normalized()
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        out_path = os.path.join(out_dir, f"{name}.png")
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        rendered.append(out_path)
    return rendered
