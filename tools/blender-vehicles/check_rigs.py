import bpy
import bmesh
from mathutils import Vector
from pathlib import Path

FOUR_WHEELERS = {
    'sedan', 'suv', 'taxi', 'mpv', 'minivan', 'offroad',
    'bus-red', 'bus-orange', 'bus-mosaic', 'box-truck', 'flatbed', 'mixer',
}
INTERIOR_HINTS = (
    'well', 'liner', 'inner', 'wheelhouse', 'backing', 'barrel', 'headliner',
    'floor', 'console', 'dash', 'seat', 'parcel', 'shelf', 'chute', 'hopper',
    'turned lip', 'mudguard', 'helmet', 'cavity', 'pocket', 'recess', 'skirt return',
)

for p in sorted(Path('blender/vehicles').resolve().glob('*.blend')):
    bpy.ops.wm.open_mainfile(filepath=str(p))
    root = bpy.data.objects[p.stem]
    scene = bpy.context.scene
    graph = bpy.context.evaluated_depsgraph_get()
    plate_objs = []
    for part in root.children_recursive:
        if part.type == 'FONT':
            assert not part.data.body.replace(' ', '').startswith('AD'), (p, part.data.body)
        elif part.type == 'MESH':
            if part.active_material and part.active_material.name == 'plate':
                plate_objs.append(part)
            # Single-sided WebGL/Unity outward-winding sanity check on evaluated meshes.
            if part.parent and 'radius' not in part.parent and not part.hide_render:
                ev = part.evaluated_get(graph)
                me = ev.to_mesh()
                me.transform(ev.matrix_world)
                bm = bmesh.new()
                bm.from_mesh(me)
                bm.faces.ensure_lookup_table()
                name_l = part.name.lower()
                is_closed = len(bm.edges) > 0 and all(e.is_manifold and e.is_contiguous for e in bm.edges)
                if is_closed and len(bm.faces) >= 4:
                    vol = bm.calc_volume(signed=True)
                    assert vol > -1e-7, (p.stem, part.name, f'inverted closed shell vol={vol:.6f}')
                elif len(bm.faces) > 0 and not any(h in name_l for h in INTERIOR_HINTS):
                    # Check open single-sided exterior shells (e.g. fairings, glass, lightboxes, plates).
                    area_n = Vector((0.0, 0.0, 0.0))
                    centroid = Vector((0.0, 0.0, 0.0))
                    total_a = 0.0
                    for f in bm.faces:
                        a = f.calc_area()
                        if a > 1e-10:
                            area_n += f.normal * a
                            centroid += f.calc_center_median() * a
                            total_a += a
                    if total_a > 1e-6 and area_n.length > 1e-6:
                        avg_n = area_n.normalized()
                        c = centroid / total_a
                        if part.active_material and part.active_material.name == 'plate':
                            radial = Vector((c.x, c.y, 0.0))
                            if radial.length > 0.1:
                                assert avg_n.dot(radial.normalized()) > 0.35, (
                                    p.stem, part.name, 'inverted license plate normal', tuple(avg_n), tuple(c),
                                )
                            assert 'UVMap' in part.data.uv_layers, (p.stem, part.name, 'missing UVMap')
                        else:
                            # Catch inverted side cheeks / lightbox faces (outward X), front/rear faces (outward Y), and top roofs/spoilers (outward Z).
                            if abs(avg_n.x) > 0.72 and abs(c.x) > 0.25 and abs(avg_n.y) < 0.55 and abs(avg_n.z) < 0.55:
                                assert avg_n.x * c.x > 0.0, (
                                    p.stem, part.name, f'inverted side shell avg_n={tuple(round(v,3) for v in avg_n)} cx={c.x:.3f}',
                                )
                            if abs(avg_n.y) > 0.72 and abs(c.y) > 0.50 and abs(avg_n.x) < 0.55 and abs(avg_n.z) < 0.55 and 'rear cab' not in name_l:
                                assert avg_n.y * c.y > 0.0, (
                                    p.stem, part.name, f'inverted end shell avg_n={tuple(round(v,3) for v in avg_n)} cy={c.y:.3f}',
                                )
                            if ('spoiler' in name_l or 'visor' in name_l or 'fairing' in name_l) and 'bottom' not in name_l and 'under' not in name_l:
                                if abs(avg_n.x) < 0.65:
                                    assert avg_n.z > -0.35, (
                                        p.stem, part.name, f'inverted spoiler/visor/fairing avg_n={tuple(round(v,3) for v in avg_n)}',
                                    )
                                if abs(c.y) > 0.8 and abs(avg_n.y) > 0.5:
                                    assert avg_n.y * c.y > 0.0, (
                                        p.stem, part.name, f'inverted spoiler/visor facing wrong Y avg_n={tuple(round(v,3) for v in avg_n)} cy={c.y:.3f}',
                                    )
                bm.free()
                ev.to_mesh_clear()

    if p.stem in FOUR_WHEELERS:
        assert len(plate_objs) >= 2, (p.stem, f'expected front & rear license plates, found {len(plate_objs)}')

    # Single-sided renderers hide inward faces even if the Blender preview looks solid.
    tyres = [o for o in root.children_recursive if o.name.startswith(('Sidewall', 'Pneumatic tyre'))]
    assert len(tyres) == (2 if p.stem.startswith(('moped', 'bicycle')) else 6 if p.stem == 'mixer' else 4), p
    for tyre in tyres:
        bm = bmesh.new()
        bm.from_mesh(tyre.data)
        assert all(e.is_manifold and e.is_contiguous for e in bm.edges), (p, tyre.name)
        assert bm.calc_volume(signed=True) > 0, (p, tyre.name, 'inside out')
        bm.free()
    if p.stem.endswith('-rider'):
        assert not any(o.name.startswith(('Eyes', 'Iris', 'Pupil', 'Catchlight')) for o in root.children_recursive)
        assert {o.name for o in bpy.data.objects['Passenger'].children if o.type == 'MESH'} == {'rider', 'hair'}
    if p.stem in {'sedan', 'suv', 'taxi', 'mpv', 'minivan', 'offroad'}:
        cage = bpy.data.objects['Coachwork']
        bm = bmesh.new()
        bm.from_mesh(cage.data)
        # The only unpaired edges should be the sill returns and wheel wells.
        boundary = [e for e in bm.edges if e.is_boundary]
        assert all(e.is_boundary or e.is_contiguous for e in bm.edges), p
        assert max(v.co.z for e in boundary for v in e.verts) < .91, (p, 'split upper panel')
        bm.free()
    root['distance_m'] = 1.75
    root['lamps'] = 1.
    root.update_tag()
    scene.frame_set(46)
    bpy.context.view_layer.update()
    assert abs(root.location.y - 1.75) < .0001
    assert abs(scene.camera.parent.rotation_euler.z - 1.570796) < .001
    wheels = [c for c in root.children if 'radius' in c]
    assert len(wheels) == (3 if p.stem == 'mixer' else 2)
    for w in wheels:
        assert abs(w.rotation_euler.x * w['radius'] + 1.75) < .0001
    assert bpy.data.materials['lamp'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value == 8.
    print('PASS', p.stem)
