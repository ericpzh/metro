"""Run with blender -b --factory-startup --python-exit-code 1 -P tools/blender-exits/py/test_hidden_faces.py."""
import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hidden_faces import cull_hidden_faces


def box(name, x, y, material):
    bpy.ops.mesh.primitive_cube_add(size=2, location=(x, y, 0))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(material)
    return obj


opaque = bpy.data.materials.new("steel")
glass = bpy.data.materials.new("glass")
subjects = []
objects = []
for i, kind in enumerate(("solid", "threshold", "animated", "glass", "open", "partial", "gap")):
    subject = box("trim", 0, i * 5, opaque)
    subject.scale = (.5, .5, .5)
    cover = box("panel", 1.4, i * 5, glass if kind == "glass" else opaque)
    if kind == "threshold":
        cover["metro_threshold"] = True
    elif kind == "animated":
        cover.keyframe_insert(data_path="location", frame=1)
    elif kind == "open":
        bm = bmesh.new()
        bm.from_mesh(cover.data)
        bm.faces.remove(next(iter(bm.faces)))
        bm.to_mesh(cover.data)
        bm.free()
    elif kind == "partial":
        cover.location.y += .6
    elif kind == "gap":
        cover.location.x = 1.501
    subjects.append(subject)
    objects.extend([subject, cover])

bpy.context.view_layer.update()
cull_hidden_faces(objects)
assert [len(obj.data.polygons) for obj in subjects] == [5, 6, 6, 6, 6, 6, 6]
