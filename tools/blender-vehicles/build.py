"""Run Blender in background with -P tools/blender-vehicles/build.py -- sedan [suv ...] [--render] [--views <dir>]."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from shop import *
from cars import car

OUT = Path('blender/vehicles').resolve()
PREVIEW = Path('.preview/vehicles').resolve()
PAINT = {
    'sedan': 'dce5ed',
    'suv': '3a716b',
    'taxi': '20a574',
    'mpv': 'f2f3ee',
    'minivan': 'e6e8ed',
    'offroad': 'b9a282',
    'bus-red': 'dc3040',
    'bus-orange': 'f96218',
    'bus-mosaic': 'b81428',
    'box-truck': 'eef0f3',
    'flatbed': 'f5a814',
    'mixer': 'f1f3f5',
    'bicycle': 'ffbd05',
    'moped': '16ae9f',
    'moped-rider': 'e94339',
    'bicycle-rider': '259bde',
}
PLATE_STYLE = {
    'sedan': 'ev-small',
    'suv': 'phev-small',
    'taxi': 'ev-small',
    'mpv': 'ev-small',
    'minivan': 'gas-small',
    'offroad': 'phev-small',
    'bus-red': 'ev-large',
    'bus-orange': 'ev-large',
    'bus-mosaic': 'ev-large',
    'box-truck': 'ev-small',
    'flatbed': 'gas-large',
    'mixer': 'ev-large',
}


def _enable_cycles_gpu(scene):
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    if any(d.use for d in prefs.devices):
        scene.cycles.device = 'GPU'


def _parse_args(argv):
    args = argv[argv.index('--') + 1:] if '--' in argv else []
    keys = []
    do_render = False
    views_dir = None
    do_night = False
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--render':
            do_render = True
        elif a == '--night':
            do_night = True
        elif a == '--views' and i + 1 < len(args):
            views_dir = Path(args[i + 1]).resolve()
            i += 1
        elif not a.startswith('--'):
            keys.append(a)
        i += 1
    return keys or list(PAINT), do_render, views_dir, do_night


def studio(key, root, do_render=False, views_dir=None, do_night=False):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1280, 800
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio')
    scene.world.color = (.123, .153, .20)
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.fps = 30
    scene.frame_end = 180
    scene.render.filepath = '//' + key + '.png'
    large = key.startswith('bus') or key == 'mixer'
    small = key.startswith(('bicycle', 'moped'))
    ridden = key.endswith('-rider')
    k = .612 if ridden else 1.97 if large else .46 if small else 1.23 if key in ('box-truck', 'flatbed') else 1
    z = (.845 if ridden else .57 if small else 1.45 if large
         else 1.077 if key in ('mpv', 'offroad', 'minivan')
         else 1.36 if key == 'box-truck' else 1 if key == 'flatbed' else .74)
    collection = bpy.data.collections.new('Photography')
    scene.collection.children.link(collection)

    def rig(o):
        bpy.context.collection.objects.unlink(o)
        collection.objects.link(o)
        return o

    floor = bpy.data.materials.new('Cyclorama')
    if floor.node_tree is None:
        floor.use_nodes = True
    bs = floor.node_tree.nodes.get('Principled BSDF').inputs
    bs['Base Color'].default_value = (.042, .052, .07, 1)
    bs['Roughness'].default_value = .39
    stage = rig(box('Cyclorama', (0, 0, -.101), (300, 300, .20), name='Studio floor'))
    stage.parent = None

    def point(o, at=(0, 0, z)):
        o.rotation_euler = (Vector(at) - o.location).to_track_quat('-Z', 'Y').to_euler()

    lights = []
    for pos, w, h, power, col in [
        ((-3, 3, 4.4), 5, 2.6, 610, (.93, .96, 1)),
        ((3.6, 0, 3.8), 1.3, 6, 740, (1, .95, .9)),
        ((-1, -4, 3.3), 5, .52, 825, (.8, .89, 1)),
        ((0, 5, 1.9), 3, .38, 172, (1, 1, 1)),
        ((-4, -3, 1.4), .45, 3, 212, (.8, .9, 1)),
        ((4, -4, 2.3), 3, .5, 260, (.72, .85, 1)),
    ]:
        l = bpy.data.lights.new('Softbox', 'AREA')
        l.shape, l.size, l.size_y, l.energy, l.color = 'RECTANGLE', w * k, h * k, power * k * k, col
        o = rig(obj('Softbox', l))
        o.location = Vector(pos) * k
        point(o)
        lights.append((l, power * k * k))

    pivot = rig(obj('Orbit', None))
    scene.camera = cam = rig(obj('Camera', bpy.data.cameras.new('Camera')))
    cam.data.lens = 62
    cam.parent = pivot
    cam.location = Vector((8.58, 7.13, 2.12 if not small else 3.4)) * k
    point(cam)
    for i in range(13):
        pivot.rotation_euler.z = tau * i / 12
        pivot.keyframe_insert(data_path='rotation_euler', frame=1 + i * 15)
    for curve in pivot.animation_data.action.layers[0].strips[0].channelbags[0].fcurves:
        for pt in curve.keyframe_points:
            pt.interpolation = 'LINEAR'
    scene.frame_set(1)
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.region_3d.view_perspective = 'CAMERA'
            space.overlay.show_overlays = False
            space.shading.color_type = 'MATERIAL'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / (key + '.blend')), compress=True)

    if do_render or views_dir is not None:
        _enable_cycles_gpu(scene)
    if do_render:
        scene.render.filepath = str(PREVIEW / (key + '.png'))
        bpy.ops.render.render(write_still=True)

    if views_dir is not None:
        views_dir.mkdir(exist_ok=True, parents=True)
        # Render multi-angle QA views AFTER saving the clean .blend (never mutates saved rig).
        qa_cam = rig(obj('QACamera', bpy.data.cameras.new('QACamera')))
        scene.camera = qa_cam
        qa_cam.data.lens = 68
        # Compute world bounds of vehicle meshes for crisp close-up framing.
        graph = bpy.context.evaluated_depsgraph_get()
        xs, ys, zs = [], [], []
        for ch in root.children_recursive:
            if ch.type == 'MESH':
                ev = ch.evaluated_get(graph)
                for corner in ev.bound_box:
                    p = ev.matrix_world @ Vector(corner)
                    xs.append(p.x); ys.append(p.y); zs.append(p.z)
        cx = (min(xs) + max(xs)) * 0.5 if xs else 0.0
        cy = (min(ys) + max(ys)) * 0.5 if ys else 0.0
        cz = (min(zs) + max(zs)) * 0.5 if zs else z
        half_y = max(1.0, (max(ys) - min(ys)) * 0.5) if ys else 2.4
        half_x = max(0.5, (max(xs) - min(xs)) * 0.5) if xs else 1.0
        max_z = max(zs) if zs else z * 2.0

        shots = [
            ('front34', (8.2 * k, 6.8 * k, 2.0 * k), (cx, cy, cz), 64),
            ('rear34', (-8.0 * k, -6.8 * k, 2.0 * k), (cx, cy, cz), 64),
            ('side', (11.5 * k, cy, cz + 0.12 * k), (cx, cy, cz), 78),
            ('front-close', (half_x * 2.2, half_y + 3.2 * k, cz * 0.95), (half_x * 0.22, half_y * 0.72, cz * 0.86), 72),
            ('rear-close', (-half_x * 2.3, -half_y - 3.2 * k, cz * 1.05), (-half_x * 0.20, -half_y * 0.75, cz * 0.92), 72),
        ]
        for suffix, loc, target, lens in shots:
            qa_cam.data.lens = lens
            qa_cam.location = Vector(loc)
            point(qa_cam, target)
            scene.render.filepath = str(views_dir / f'{key}-{suffix}.png')
            bpy.ops.render.render(write_still=True)
        if do_night:
            root['lamps'] = 1.0
            root.update_tag()
            scene.world.color = (.018, .024, .038)
            for l, base_p in lights:
                l.energy = base_p * 0.18
            qa_cam.data.lens = 64
            qa_cam.location = Vector((8.2 * k, 6.8 * k, 2.0 * k))
            point(qa_cam, (cx, cy, cz))
            scene.render.filepath = str(views_dir / f'{key}-night.png')
            bpy.ops.render.render(write_still=True)


def make(key, do_render=False, views_dir=None, do_night=False):
    # Reset per-vehicle livery slots cleanly before building each model.
    PALETTE['pale'] = ('eeede7', .20, .14)
    PALETTE['accent'] = (
        ('21489e', .20, .24) if key == 'bus-red'
        else ('2cbca8', .20, .24) if key == 'mixer'
        else ('087777', .20, .28)
    )
    PALETTE['contrast'] = (
        ('727682', .22, .44) if key == 'minivan'
        else ('f6be28', .20, .20) if key == 'bus-red'
        else ('a4aab4', .22, .50) if key == 'taxi'
        else ('cc222a', .22, .16) if key in ('box-truck', 'flatbed', 'mixer')
        else ('9ea4ae', .22, .48)
    )
    root = start(key, PAINT[key], plate_style=PLATE_STYLE.get(key))
    if key in ('sedan', 'suv', 'taxi'):
        car(key == 'suv', key == 'taxi')
    elif key in ('mpv', 'minivan', 'offroad'):
        from vans import wagon
        wagon(key)
    elif key.startswith(('moped', 'bicycle')):
        from cycles_model import cycle
        bike = key.startswith('bicycle')
        ridden = key.endswith('-rider')
        cycle(bike, ridden)
        if ridden:
            from riders import passenger
            passenger(root, bike)
    else:
        from commercial import commercial
        commercial(key)
    studio(key, root, do_render=do_render, views_dir=views_dir, do_night=do_night)


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True, parents=True)
    PREVIEW.mkdir(exist_ok=True, parents=True)
    keys, do_render, views_dir, do_night = _parse_args(sys.argv)
    for key in keys:
        make(key, do_render=do_render, views_dir=views_dir, do_night=do_night)
