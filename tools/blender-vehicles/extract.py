"""Evaluate the saved Blender files so artists' edits survive promotion."""
from pathlib import Path
import bpy, json, sys

base = Path('blender/vehicles').resolve()
target = Path('.preview/vehicles').resolve()
target.mkdir(exist_ok=True, parents=True)


def extract(path):
    bpy.ops.wm.open_mainfile(filepath=str(path))
    root = bpy.data.objects[path.stem]
    root['distance_m'] = 0.
    root['lamps'] = 0.
    root.update_tag()
    graph = bpy.context.evaluated_depsgraph_get()
    bins = {}
    for child in sorted(root.children_recursive, key=lambda o: o.name):
        if child.type not in ('MESH', 'FONT', 'CURVE') or child.hide_render:
            continue
        ob = child.evaluated_get(graph)
        mat = ob.active_material
        axle = child.parent if 'radius' in child.parent else None
        y, r = (axle.location.y, axle.location.z) if axle else (0, 0)
        bs = mat.node_tree.nodes.get('Principled BSDF').inputs if getattr(mat, 'node_tree', None) else None
        coat = float(bs['Coat Weight'].default_value) if bs and 'Coat Weight' in bs else 0.0
        coat_rough = float(bs['Coat Roughness'].default_value) if bs and 'Coat Roughness' in bs else 0.06
        group = bins.setdefault((mat.name, y), dict(
            name=mat.name, axle=y, radius=r,
            color=list(mat.diffuse_color)[:3],
            metalness=mat.metallic, roughness=mat.roughness,
            coat=round(coat, 4), coatRoughness=round(coat_rough, 4),
            position=[], normal=[], uv=[], index=[], lookup={},
        ))
        data = ob.to_mesh()
        data.transform(ob.matrix_world)
        data.calc_loop_triangles()
        normals = data.corner_normals
        textured = mat.name in ('rider', 'plate')
        if mat.name == 'rider':
            image = next(n.image for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE')
            (target / (path.stem + '.png.atlas')).write_bytes(image.packed_file.data)
        if textured:
            coords = data.uv_layers['UVMap'].data
        for tri in data.loop_triangles:
            if tri.area < 1e-12:
                continue
            for j in tri.loops:
                p = tuple(round(f, 6) for f in data.vertices[data.loops[j].vertex_index].co)
                nv = normals[j].vector
                n = tuple(round(f, 5) for f in (nv.normalized() if nv.length_squared > 1e-12 else (0.0, 0.0, 1.0)))
                uv = tuple(coords[j].uv) if textured else ()
                if (p, n, uv) not in group['lookup']:
                    group['uv'].extend(uv)
                    group['lookup'][p, n, uv] = len(group['position']) // 3
                    group['position'].extend(p)
                    group['normal'].extend(n)
                group['index'].append(group['lookup'][p, n, uv])
        ob.to_mesh_clear()
    for group in bins.values():
        del group['lookup']
    (target / (path.stem + '.json')).write_text(json.dumps(list(bins.values()), separators=(',', ':')))


selected = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for path in sorted(base.glob('*.blend')):
    if not selected or path.stem in selected:
        extract(path)
