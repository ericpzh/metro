"""Run bake-wipers.mjs first, then Blender -b -P tools/blender-trains/py/wipers.py."""
import json
from pathlib import Path

import bpy
from mathutils import Vector

parts = json.loads(Path(".preview/wipers.json").read_text())
for stock, meshes in parts.items():
    for end, sign in (("lead", 1), ("trail", -1)):
        path = Path(f"blender/trains/type-{stock}/train-{stock}-cab-{end}.blend").resolve()
        bpy.ops.wm.open_mainfile(filepath=str(path))
        bpy.context.preferences.filepaths.save_version = 0
        for name, data in meshes.items():
            obj = bpy.data.objects[name]
            inverse = obj.matrix_world.inverted()
            points = []
            for i in range(0, len(data), 3):
                x, y, z = data[i:i+3]
                if stock == "d" and bpy.context.scene.get("metro_d_nose_drop_v2"):
                    # Upper face branch of upgrade_train_models.drop_d_nose.
                    t = min(1, max(0, (x - 5.85) / 3.8))
                    z -= .56 * t * t * (3 - 2 * t)
                points.append(inverse @ Vector((sign*x, sign*y, z)))
            mesh = obj.data
            mesh.clear_geometry()
            mesh.from_pydata(points, [], [(i, i+1, i+2) for i in range(0, len(points), 3)])
            mesh.update()
            assert obj.active_material and not mesh.validate()
        bpy.ops.wm.save_as_mainfile(filepath=str(path))
