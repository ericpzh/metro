"""Vehicle workshop. Metres, Z up, front along positive Y."""
import bpy
from pathlib import Path
from math import sin, cos, pi, tau, sqrt, atan2
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree
from contextlib import contextmanager

PALETTE = {
    'rubber':   ('17191e', .84, .00),
    'trim':     ('101318', .24, .12),
    'glass':    ('0e1b28', .06, .14),
    'metal':    ('dce1e8', .14, .93),
    'rotor':    ('4d545e', .32, .80),
    'pale':     ('eeede7', .20, .14),
    'amber':    ('ff9d12', .16, .18),
    'lamp':     ('f2f8ff', .08, .10),
    'tail':     ('bf0816', .10, .12),
    'accent':   ('087777', .20, .28),
    'contrast': ('9ea4ae', .22, .48),
    'leather':  ('6e5a49', .70, .00),
    'plate':    ('ffffff', .26, .08),
}
SIDES = (-1, 1)
_PLATES_DIR = Path(__file__).parent / 'plates'


def _srgb_hex_to_linear(hexcode):
    return [((v / 255.0 + .055) / 1.055) ** 2.4 for v in bytes.fromhex(hexcode)]


def obj(name, data):
    o = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(o)
    return o


def start(name, paint, paint_rough=None, paint_metal=None, plate_style='ev-small'):
    global root, parent
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root = parent = obj(name, None)
    root['distance_m'] = 0.
    root['lamps'] = 0.
    root.id_properties_ui('lamps').update(min=0., max=1., description='Running light intensity')
    root.id_properties_ui('distance_m').update(description='Travel along Y in metres, including wheel rotation')
    driver(root.driver_add('location', 1), 'distance_m', 'v')

    # Light/pearl paints stay crisp white/pearl at lower metalness; darker metallic paints get richer metallic response.
    lin = _srgb_hex_to_linear(paint)
    lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
    p_rough = paint_rough if paint_rough is not None else (.18 if lum > .55 else .19)
    p_metal = paint_metal if paint_metal is not None else (.24 if lum > .55 else .38)

    materials = dict(PALETTE, paint=(paint, p_rough, p_metal))
    for key, (hexcode, rough, metal) in materials.items():
        m = bpy.data.materials.new(key)
        if m.node_tree is None:
            m.use_nodes = True
        m.diffuse_color = _srgb_hex_to_linear(hexcode) + [1.0]
        m.roughness, m.metallic = rough, metal
        bs_node = m.node_tree.nodes.get('Principled BSDF')
        bs = bs_node.inputs
        bs['Base Color'].default_value = m.diffuse_color
        bs['Roughness'].default_value = rough
        bs['Metallic'].default_value = metal
        if key == 'paint':
            bs['Coat Weight'].default_value = .90
            bs['Coat Roughness'].default_value = .045
            bs['Coat IOR'].default_value = 1.54
        elif key in ('pale', 'accent', 'contrast'):
            bs['Coat Weight'].default_value = .82
            bs['Coat Roughness'].default_value = .06
            bs['Coat IOR'].default_value = 1.52
        elif key == 'trim':
            bs['Coat Weight'].default_value = .28
            bs['Coat Roughness'].default_value = .16
        elif key == 'metal':
            bs['Coat Weight'].default_value = .30
            bs['Coat Roughness'].default_value = .06
        elif key == 'amber':
            bs['Coat Weight'].default_value = .78
            bs['Coat Roughness'].default_value = .06
        elif key == 'plate':
            bs['Coat Weight'].default_value = .42
            bs['Coat Roughness'].default_value = .14
            if plate_style:
                plate_png = _PLATES_DIR / f'{plate_style}.png'
                if plate_png.exists():
                    tex = m.node_tree.nodes.new('ShaderNodeTexImage')
                    tex.image = bpy.data.images.load(str(plate_png))
                    tex.image.pack()
                    m.node_tree.links.new(tex.outputs['Color'], bs['Base Color'])
        elif key == 'glass':
            bs['Base Color'].default_value = (.09, .14, .21, 1.0)
            bs['Transmission Weight'].default_value = .82
            bs['IOR'].default_value = 1.52
            bs['Roughness'].default_value = .055
            bs['Coat Weight'].default_value = .92
            bs['Coat Roughness'].default_value = .03
        elif key in ('lamp', 'tail'):
            bs['Coat Weight'].default_value = .90
            bs['Coat Roughness'].default_value = .04
            bs['Emission Color'].default_value = m.diffuse_color
            driver(bs['Emission Strength'].driver_add('default_value'), 'lamps', 'v*' + ('8' if key == 'lamp' else '2'))
    return root


def driver(fcurve, prop, expression):
    d = fcurve.driver
    v = d.variables.new()
    v.name = 'v'
    v.targets[0].id = root
    v.targets[0].data_path = '["' + prop + '"]'
    d.expression = expression


@contextmanager
def axle(y, radius):
    global parent
    parent = obj('Front axle' if y > 0 else 'Rear axle', None)
    parent.parent = root
    parent.location = (0, y, radius)
    parent['radius'] = radius
    driver(parent.driver_add('rotation_euler', 0), 'distance_m', f'-v/{radius}')
    yield
    parent = root


# ---------------------------------------------------------------------------
# Math, SDF, and spline helpers
# ---------------------------------------------------------------------------

def clamp(x, lo=0.0, hi=1.0):
    return lo if x < lo else hi if x > hi else x


def lerp(a, b, t):
    return a + (b - a) * t


def smoothstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smootherstep(e0, e1, x):
    if e1 == e0:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def sdf_box(x, y, cx, cy, hx, hy, r=0.0):
    """Exact 2D signed distance to a rounded axis-aligned box (< 0 inside)."""
    dx = abs(x - cx) - max(0.0, hx - r)
    dy = abs(y - cy) - max(0.0, hy - r)
    out = sqrt(max(dx, 0.0) ** 2 + max(dy, 0.0) ** 2)
    inside = min(max(dx, dy), 0.0)
    return out + inside - r


def sdf_poly(x, y, pts, r=0.0):
    """Exact 2D signed distance to an arbitrary closed polygon (< 0 inside)."""
    n = len(pts)
    d2 = 1e18
    sign = 1.0
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i - 1) % n]
        ex, ey = bx - ax, by - ay
        wx, wy = x - ax, y - ay
        ee = ex * ex + ey * ey
        t = clamp((wx * ex + wy * ey) / ee, 0.0, 1.0) if ee > 1e-12 else 0.0
        px, py = wx - ex * t, wy - ey * t
        d2 = min(d2, px * px + py * py)
        c1 = y >= ay
        c2 = y < by
        c3 = ex * wy > ey * wx
        if (c1 and c2 and c3) or ((not c1) and (not c2) and (not c3)):
            sign = -sign
    return sign * sqrt(d2) - r


def sdf_trapezoid(x, y, cx, cy, hw_bot, hw_top, hh, r=0.0):
    """Exact 2D signed distance to a symmetric rounded trapezoid (< 0 inside)."""
    pts = [
        (cx - hw_bot, cy - hh),
        (cx + hw_bot, cy - hh),
        (cx + hw_top, cy + hh),
        (cx - hw_top, cy + hh),
    ]
    return sdf_poly(x, y, pts, r=r)


def cavity(d, depth, border=0.018):
    """Smooth C2 indentation depth (0 outside, +depth deep inside where d < -border)."""
    return depth * smootherstep(border, -border, d)


def sample(rows, t):
    """Cubic Hermite interpolation of measured sections with nonuniform spacing."""
    i = 0
    while i < len(rows) - 2 and t > rows[i + 1][0]:
        i += 1
    a, b, c, d = rows[max(0, i - 1)], rows[i], rows[i + 1], rows[min(i + 2, len(rows) - 1)]
    h = c[0] - b[0]
    u = max(0, min(1, (t - b[0]) / h))
    return tuple(
        y + (z - y) * (3 - 2 * u) * u * u
        + h * u * (1 - u) * ((1 - u) * (z - x) / (c[0] - a[0]) - u * (w - y) / (d[0] - b[0]))
        for x, y, z, w in list(zip(a, b, c, d))[1:]
    )


def sweep(points, n):
    rows = [(i, *p) for i, p in enumerate(points)]
    return [sample(rows, i * (len(rows) - 1) / n) for i in range(n + 1)]


def catmull_rom(points, n, closed=False):
    """Arc-length-uniform centripetal Catmull-Rom spline (zero cusps/overshoot)."""
    pts = [Vector(p) for p in points]
    if len(pts) < 2 or n <= 0:
        return [tuple(p) for p in pts]
    if len(pts) == 2:
        return [tuple(pts[0].lerp(pts[1], i / n)) for i in range(n + 1)]

    if closed:
        ext = [pts[-1]] + pts + [pts[0], pts[1]]
        seg_count = len(pts)
    else:
        p_first = pts[0] + (pts[0] - pts[1])
        p_last = pts[-1] + (pts[-1] - pts[-2])
        ext = [p_first] + pts + [p_last]
        seg_count = len(pts) - 1

    # Oversample centripetal segments then resample by uniform arc length.
    dense = []
    sub = max(6, int(n * 3 / max(1, seg_count)))
    for s in range(seg_count):
        p0, p1, p2, p3 = ext[s], ext[s + 1], ext[s + 2], ext[s + 3]
        t0 = 0.0
        t1 = t0 + max(1e-5, (p1 - p0).length) ** 0.5
        t2 = t1 + max(1e-5, (p2 - p1).length) ** 0.5
        t3 = t2 + max(1e-5, (p3 - p2).length) ** 0.5
        steps = sub if (s < seg_count - 1 or closed) else sub + 1
        for k in range(steps):
            t = t1 + (t2 - t1) * (k / sub)
            a1 = p0 * ((t1 - t) / (t1 - t0)) + p1 * ((t - t0) / (t1 - t0))
            a2 = p1 * ((t2 - t) / (t2 - t1)) + p2 * ((t - t1) / (t2 - t1))
            a3 = p2 * ((t3 - t) / (t3 - t2)) + p3 * ((t - t2) / (t3 - t2))
            b1 = a1 * ((t2 - t) / (t2 - t0)) + a2 * ((t - t0) / (t2 - t0))
            b2 = a2 * ((t3 - t) / (t3 - t1)) + a3 * ((t - t1) / (t3 - t1))
            c = b1 * ((t2 - t) / (t2 - t1)) + b2 * ((t - t1) / (t2 - t1))
            dense.append(c)
    if closed:
        dense.append(dense[0].copy())

    cum = [0.0]
    for i in range(1, len(dense)):
        cum.append(cum[-1] + (dense[i] - dense[i - 1]).length)
    total = cum[-1]
    if total < 1e-8:
        return [tuple(pts[0])] * (n if closed else n + 1)

    count = n if closed else n + 1
    out = []
    j = 0
    for i in range(count):
        target = total * (i / n)
        while j < len(cum) - 2 and cum[j + 1] < target:
            j += 1
        seg = cum[j + 1] - cum[j]
        f = clamp((target - cum[j]) / seg, 0.0, 1.0) if seg > 1e-12 else 0.0
        out.append(tuple(dense[j].lerp(dense[j + 1], f)))
    return out


# ---------------------------------------------------------------------------
# Core mesh primitives
# ---------------------------------------------------------------------------

def mesh(name, mat, verts, faces, smooth=True, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    data.materials.append(bpy.data.materials[mat])
    o = obj(name, data)
    o.parent = parent
    if parent != root:
        o.location = -parent.location
    if smooth or bevel:
        data.polygons.foreach_set('use_smooth', [True] * len(faces))
    if bevel:
        b = o.modifiers.new('Edge radius', 'BEVEL')
        b.width = bevel
        b.segments = 8 if bevel >= .05 else 5 if bevel >= .02 else 3
        b.harden_normals = True
        w = o.modifiers.new('Surface normals', 'WEIGHTED_NORMAL')
        w.keep_sharp = True
    return o


def box(mat, p, size, b=0, rot=(0, 0, 0), name='Panel'):
    R = Euler(rot).to_matrix()
    v = [
        Vector(p) + R @ Vector([s * n * .5 for s, n in zip(signs, size)])
        for z in SIDES
        for signs in [(-1, -1, z), (1, -1, z), (1, 1, z), (-1, 1, z)]
    ]
    faces = [(3, 2, 1, 0), (4, 5, 6, 7)] + [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]
    return mesh(name, mat, v, faces, False, b)


def grid(name, mat, n, m, fn, flip=False, loop=False, wrap_v=False):
    w = n if loop else n + 1
    v = [fn(i / n, j / m) for j in range(m if wrap_v else m + 1) for i in range(w)]
    faces = []
    for j in range(m):
        for i in range(n):
            a, b = j * w + i, j * w + (i + 1) % w
            c, d = (b + w) % len(v), (a + w) % len(v)
            faces.append((a, d, c, b) if flip else (a, b, c, d))
    return mesh(name, mat, v, faces)


def oval(mat, p, r, name='Dome', n=24):
    def at(u, v):
        t = (v - .5) * (pi - .001)
        return (
            p[0] + r[0] * cos(u * tau) * cos(t),
            p[1] + r[1] * sin(u * tau) * cos(t),
            p[2] + r[2] * sin(t),
        )
    return grid(name, mat, n, n // 2, at, loop=True)


def pipe(mat, path, r, n=8, name='Moulding', closed=False, taper_ends=False, tuck=0.0, tuck_dir=None):
    path = [Vector(p) for p in path]
    count = len(path)
    if count < 2:
        return None
    if tuck > 0.0 and not closed and count >= 5:
        tdir = Vector(tuck_dir).normalized() if tuck_dir is not None else None
        tucked = []
        span = max(2.0, count * 0.14)
        for i, p in enumerate(path):
            edge_d = min(i, count - 1 - i) / span
            if edge_d < 1.0:
                amt = tuck * (1.0 - smoothstep(0.0, 1.0, edge_d))
                d = tdir if tdir is not None else Vector((-1.0 if p.x > 0 else (1.0 if p.x < 0 else 0.0), 0.0, -0.35)).normalized()
                tucked.append(p + d * amt)
            else:
                tucked.append(p)
        path = tucked

    v, faces = [], []
    a = None
    for i, p in enumerate(path):
        nxt = path[(i + 1) % count] if closed else path[min(i + 1, count - 1)]
        prv = path[i - 1] if closed else path[max(0, i - 1)]
        t = (nxt - prv)
        t = t.normalized() if t.length_squared > 1e-12 else Vector((0, 1, 0))
        if a is None:
            a = t.orthogonal().normalized()
        else:
            cand = a - t * a.dot(t)
            a = cand.normalized() if cand.length_squared > 1e-10 else t.orthogonal().normalized()
        b = t.cross(a)
        ri = r
        if taper_ends and not closed and count >= 5:
            edge_d = min(i, count - 1 - i) / max(2.0, count * 0.14)
            if edge_d < 1.0:
                ri = r * lerp(0.32, 1.0, smoothstep(0.0, 1.0, edge_d))
        for j in range(n):
            v.append(p + ri * (cos(tau * j / n) * a + sin(tau * j / n) * b))
            if i or closed:
                k, h = i * n + j, i * n + (j + 1) % n
                faces.append(((k - n) % (n * count), (h - n) % (n * count), h, k))
    if not closed:
        faces += [tuple(reversed(range(n))), tuple(range(len(v) - n, len(v)))]
    return mesh(name, mat, v, faces)


def rod(mat, a, b, r, n=10, name='Strut'):
    return pipe(mat, [a, b], r, n, name)


def label(msg, mat, p, h, rot=(pi / 2, 0, pi), name='Lettering'):
    f = bpy.data.curves.new(name, 'FONT')
    f.body, f.align_x, f.align_y, f.size, f.resolution_u = msg, 'CENTER', 'CENTER', h, 3
    f.extrude = .0008
    f.materials.append(bpy.data.materials[mat])
    o = obj(name, f)
    o.parent = parent
    o.location, o.rotation_euler = p, rot
    return o


class Coachwork:
    """Lay adjacent panels on the same control cage so their edge normals agree."""
    def __init__(self):
        self.points = {}
        self.faces = []
        self._creases = []

    def patch(self, n, m, fn, flip=False):
        last = []
        for j in range(m + 1):
            row = []
            for i in range(n + 1):
                p = tuple(round(x, 6) for x in fn(i / n, j / m))
                row.append(self.points.setdefault(p, len(self.points)))
                if i and j:
                    face = (last[i - 1], last[i], row[i], row[i - 1])
                    self.faces.append(face[::-1] if flip else face)
            last = row

    def crease(self, predicate, weight=0.6):
        """Mark control-cage edges whose midpoint satisfies predicate(Vector) with Subsurf crease weight."""
        self._creases.append((predicate, weight))

    def finish(self, name='Coachwork', mat='paint', subsurf=1, warp=None, weighted_normals=False):
        verts = list(self.points)
        if warp is not None:
            verts = [tuple(warp(Vector(p))) for p in verts]
        skin = mesh(name, mat, verts, self.faces)
        if self._creases:
            data = skin.data
            attr = data.attributes.get('crease_edge') or data.attributes.new('crease_edge', 'FLOAT', 'EDGE')
            for ei, edge in enumerate(data.edges):
                mid = (data.vertices[edge.vertices[0]].co + data.vertices[edge.vertices[1]].co) * 0.5
                w = 0.0
                for pred, cw in self._creases:
                    if pred(mid):
                        w = max(w, cw)
                if w > 0.0:
                    attr.data[ei].value = w
        if subsurf > 0:
            smooth = skin.modifiers.new('Continuous panel curvature', 'SUBSURF')
            smooth.levels = smooth.render_levels = subsurf
            smooth.boundary_smooth = 'PRESERVE_CORNERS'
        if weighted_normals:
            wn = skin.modifiers.new('Surface normals', 'WEIGHTED_NORMAL')
            wn.keep_sharp = True
        return skin


def wheel_stations(rear, nose, centres, a):
    """Share stations between the upper panels, arch lips and rocker panels."""
    rows = [rear]
    rockers = []
    for y in [*centres, nose + a]:
        start_y = rows[-1]
        end_y = y - a
        n = max(8, round((end_y - start_y) / .105))
        rows.extend(start_y + (end_y - start_y) * k / n for k in range(1, n + 1))
        rockers.append((start_y, end_y, n))
        if y in centres:
            rows.extend(y - a * cos(pi * k / 28) for k in range(1, 29))
    return rows, rockers


# ---------------------------------------------------------------------------
# Evaluated-surface projection & conforming detail builders
# ---------------------------------------------------------------------------

def _oriented_faces(verts, faces, ref_normal):
    """Ensure face list winds outward along ref_normal."""
    if not faces:
        return faces
    f = faces[len(faces) // 2]
    p0, p1, p2 = Vector(verts[f[0]]), Vector(verts[f[1]]), Vector(verts[f[2]])
    fn = (p1 - p0).cross(p2 - p0)
    if fn.dot(ref_normal) < 0.0:
        return [tuple(reversed(face)) for face in faces]
    return faces


class LampFrame:
    """Coordinate frame projected onto a recessed lamp/grille housing on a Surface.

    All u, v coordinates stay strictly inside the housing so DRL blades,
    projectors, and slats can never overhang or poke out past curved fenders.
    """
    def __init__(self, surf, P_grid, N_grid, default_aim=None):
        self.surf = surf
        self.P = P_grid
        self.N = N_grid
        self.m = len(P_grid) - 1
        self.n = len(P_grid[0]) - 1
        self.default_aim = Vector(default_aim).normalized() if default_aim is not None else None

    def at(self, u, v, offset=0.0):
        u = clamp(u, 0.0, 1.0)
        v = clamp(v, 0.0, 1.0)
        fu, fv = u * self.n, v * self.m
        i0 = min(self.n - 1, int(fu))
        j0 = min(self.m - 1, int(fv))
        su, sv = fu - i0, fv - j0
        p00, p10 = self.P[j0][i0], self.P[j0][i0 + 1]
        p01, p11 = self.P[j0 + 1][i0], self.P[j0 + 1][i0 + 1]
        n00, n10 = self.N[j0][i0], self.N[j0][i0 + 1]
        n01, n11 = self.N[j0 + 1][i0], self.N[j0 + 1][i0 + 1]
        p = p00.lerp(p10, su).lerp(p01.lerp(p11, su), sv)
        n = n00.lerp(n10, su).lerp(n01.lerp(n11, su), sv)
        n = n.normalized() if n.length_squared > 1e-12 else Vector((0, 1, 0))
        return p + n * offset, n

    def projector(self, u, v, radius=0.025, depth=0.016, aim=None, offset=0.002,
                  barrel_mat='metal', optic_mat='glass', led_mat='lamp', name='Projector'):
        """Place a clean 3D recessed projector barrel inside the lamp housing."""
        pos, norm = self.at(clamp(u, 0.08, 0.92), clamp(v, 0.14, 0.86), offset)
        if aim is not None:
            axis = (Vector(aim).normalized() * 0.72 + norm * 0.28).normalized()
        elif self.default_aim is not None:
            axis = (self.default_aim * 0.72 + norm * 0.28).normalized()
        else:
            axis = norm
        # Shroud barrel tucked slightly back into housing, protruding cleanly to flush lens.
        p_back = pos - axis * (depth * 0.85)
        p_mid = pos + axis * (depth * 0.18)
        p_front = pos + axis * (depth * 0.34)
        rod(barrel_mat, p_back, p_mid, radius, 20, name + ' shroud')
        if optic_mat:
            rod(optic_mat, p_mid - axis * 0.003, p_front, radius * 0.76, 18, name + ' optic')
        if led_mat:
            rod(led_mat, p_front - axis * 0.002, p_front + axis * 0.0035, radius * 0.48, 16, name + ' LED')

    def led_blade(self, uv_pts, width=0.011, proud=0.007, sink=0.007, mat='lamp',
                  samples=32, taper_ends=True, profile='blade', name='LED blade'):
        """Conforming LED DRL or taillight ribbon clamped strictly inside the housing."""
        raw = []
        for u, v in uv_pts:
            p, n = self.at(clamp(u, 0.035, 0.965), clamp(v, 0.06, 0.94), 0.0)
            raw.append((p, n))
        pts = [p for p, _ in raw]
        if samples > 0 and len(pts) >= 2:
            pts = [Vector(q) for q in catmull_rom(pts, samples, closed=False)]
            # Re-snap onto underlying surface so curved blades hug the housing cleanly.
            pn = [self.surf.closest(q, 0.0) for q in pts]
        else:
            pn = raw
        return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                             taper_ends=taper_ends, closed=False, profile=profile)

    def slat(self, v_pos, u0=0.03, u1=0.97, width=0.009, proud=0.007, sink=0.007,
             mat='rotor', samples=28, name='Housing slat'):
        pts = [(u0 + (u1 - u0) * i / samples, v_pos) for i in range(samples + 1)]
        return self.led_blade(pts, width=width, proud=proud, sink=sink, mat=mat,
                              samples=0, taper_ends=False, profile='blade', name=name)


def _build_ribbon(name, mat, pn, width, proud, sink, taper_ends=False, closed=False, profile='rounded'):
    """Sweep a closed cross-section tucked -sink into the body and rising +proud along smooth surface normal."""
    count = len(pn)
    if count < 2:
        return None
    hw = width * 0.5
    if profile == 'shutline':
        shape = [(-1.15, -1.0), (-1.0, 1.0), (1.0, 1.0), (1.15, -1.0)]
    elif profile == 'flat':
        shape = [(-1.05, -1.0), (-0.95, 1.0), (0.95, 1.0), (1.05, -1.0)]
    elif profile == 'blade':
        shape = [(-1.08, -1.0), (-1.0, 0.18), (-0.72, 1.0), (0.72, 1.0), (1.0, 0.18), (1.08, -1.0)]
    elif profile == 'channel':
        shape = [(-1.15, -1.0), (-1.0, 0.65), (-0.55, 0.65), (-0.42, 0.08),
                 (0.42, 0.08), (0.55, 0.65), (1.0, 0.65), (1.15, -1.0)]
    else:  # rounded
        shape = [(-1.05, -1.0), (-1.0, 0.25), (-0.58, 0.94), (0.58, 0.94), (1.0, 0.25), (1.05, -1.0)]

    ring_n = len(shape)
    verts = []
    prev_b = None
    for i, (p, n) in enumerate(pn):
        nxt = pn[(i + 1) % count][0] if closed else pn[min(i + 1, count - 1)][0]
        prv = pn[i - 1][0] if closed else pn[max(0, i - 1)][0]
        d_fwd = nxt - p
        d_bwd = p - prv
        t = (d_fwd.normalized() if d_fwd.length_squared > 1e-12 else Vector((0, 0, 0))) + \
            (d_bwd.normalized() if d_bwd.length_squared > 1e-12 else Vector((0, 0, 0)))
        t = t - n * t.dot(n)
        if t.length_squared < 1e-12:
            t = n.orthogonal()
        t.normalize()
        b = n.cross(t)
        if b.length_squared < 1e-12:
            b = n.orthogonal()
        b.normalize()
        if prev_b is not None and b.dot(prev_b) < 0.0:
            b = -b
        prev_b = b

        end_scale = 1.0
        w_scale = 1.0
        if taper_ends and not closed and count >= 5:
            edge_d = min(i, count - 1 - i) / max(2.0, count * 0.12)
            if edge_d < 1.0:
                s_val = smoothstep(0.0, 1.0, edge_d)
                end_scale = lerp(-0.22, 1.0, s_val)
                w_scale = lerp(0.58, 1.0, s_val)
        elif profile == 'shutline' and not closed and count >= 5:
            edge_d = min(i, count - 1 - i) / 2.0
            if edge_d < 1.0:
                end_scale = lerp(0.75, 1.0, smoothstep(0.0, 1.0, edge_d))

        for sb, sn in shape:
            off_n = (proud * sn * end_scale) if sn > 0 else (-sink * abs(sn))
            verts.append(p + b * (hw * sb * w_scale) + n * off_n)

    faces = []
    segs = count if closed else count - 1
    for i in range(segs):
        i_next = (i + 1) % count
        base0 = i * ring_n
        base1 = i_next * ring_n
        for k in range(ring_n):
            k_next = (k + 1) % ring_n
            # Outward winding: T x B = +N on top face where sb increases from k to k_next.
            faces.append((base0 + k, base1 + k, base1 + k_next, base0 + k_next))
    if not closed:
        faces.append(tuple(range(ring_n)))
        faces.append(tuple(reversed(range((count - 1) * ring_n, count * ring_n))))

    # Verify outward winding on the middle top quad against the smooth surface normal.
    mid_i = count // 2
    top_k = ring_n // 2 - 1
    f_test = faces[mid_i * ring_n + top_k]
    p0, p1, p2 = verts[f_test[0]], verts[f_test[1]], verts[f_test[2]]
    if (p1 - p0).cross(p2 - p0).dot(pn[mid_i][1]) < 0.0:
        faces = [tuple(reversed(f)) for f in faces]
    return mesh(name, mat, verts, faces, smooth=(profile != 'flat'))


class Surface:
    """Query the ACTUAL evaluated (post-Subsurf / post-modifier) surface of a body mesh
    with C1-smooth barycentric-interpolated vertex normals.

    Use this after `skin = skin.finish(...)` to project shutlines, trim strips,
    wraparound lamps, grilles, intakes, handles, and two-tone appliques directly
    onto the final coachwork with zero floating edges or waviness.
    """
    def __init__(self, targets):
        if not isinstance(targets, (list, tuple)):
            targets = [targets]
        targets = [ob for ob in targets if ob is not None]
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        verts = []
        tris = []
        for ob in targets:
            ev = ob.evaluated_get(graph)
            me = ev.to_mesh()
            me.transform(ev.matrix_world)
            me.calc_loop_triangles()
            offset = len(verts)
            verts.extend(v.co.copy() for v in me.vertices)
            for tri in me.loop_triangles:
                if tri.area > 1e-12:
                    tris.append((tri.vertices[0] + offset, tri.vertices[1] + offset, tri.vertices[2] + offset))
            ev.to_mesh_clear()

        vnorms = [Vector((0.0, 0.0, 0.0)) for _ in verts]
        for i0, i1, i2 in tris:
            fn = (verts[i1] - verts[i0]).cross(verts[i2] - verts[i0])
            vnorms[i0] += fn
            vnorms[i1] += fn
            vnorms[i2] += fn
        for i, n in enumerate(vnorms):
            if n.length_squared > 1e-16:
                n.normalize()
            else:
                vnorms[i] = Vector((0.0, 0.0, 1.0))

        self.verts = verts
        self.tris = tris
        self.vnorms = vnorms
        self.bvh = BVHTree.FromPolygons(verts, tris)

    def _smooth_normal(self, loc, face_norm, idx):
        i0, i1, i2 = self.tris[idx]
        p0, p1, p2 = self.verts[i0], self.verts[i1], self.verts[i2]
        v0 = p1 - p0
        v1 = p2 - p0
        v2 = loc - p0
        d00 = v0.dot(v0)
        d01 = v0.dot(v1)
        d11 = v1.dot(v1)
        d20 = v2.dot(v0)
        d21 = v2.dot(v1)
        denom = d00 * d11 - d01 * d01
        if abs(denom) < 1e-16:
            return face_norm.normalized()
        v = clamp((d11 * d20 - d01 * d21) / denom, 0.0, 1.0)
        w = clamp((d00 * d21 - d01 * d20) / denom, 0.0, 1.0)
        u = max(0.0, 1.0 - v - w)
        n = self.vnorms[i0] * u + self.vnorms[i1] * v + self.vnorms[i2] * w
        if n.length_squared < 1e-12:
            return face_norm.normalized()
        n.normalize()
        if n.dot(face_norm) < 0.0:
            n = -n
        return n

    def closest(self, pt, offset=0.0):
        loc, fn, idx, _ = self.bvh.find_nearest(Vector(pt))
        n = self._smooth_normal(loc, fn, idx)
        return loc + n * offset, n

    def ray(self, origin, direction, offset=0.0, fallback=True, max_dist=10.0):
        d = Vector(direction).normalized()
        loc, fn, idx, _ = self.bvh.ray_cast(Vector(origin), d, max_dist)
        if loc is not None:
            n = self._smooth_normal(loc, fn, idx)
            return loc + n * offset, n
        if fallback:
            return self.closest(origin, offset)
        return None

    def _project_raw(self, pt, direction=None, standoff=0.6):
        """Directional exterior ray-cast returning (loc, smooth_norm, hit_ok).

        Accepts any front-facing exterior ray hit along `direction` (no tight
        distance cutoff that used to reject tucked rockers/shoulders and cause
        hairpin/J-hook fallbacks to `closest()`).
        """
        p = Vector(pt)
        if direction is not None:
            d = Vector(direction).normalized()
            back = max(standoff, 1.2)
            loc, fn, idx, _ = self.bvh.ray_cast(p - d * back, d, back + 2.8)
            if loc is not None and fn.dot(d) > 0.25:
                # Origin happened to lie inside the mesh; back up further outside.
                loc, fn, idx, _ = self.bvh.ray_cast(p - d * (back + 1.6), d, back + 4.4)
            if loc is not None and fn.dot(d) <= 0.25:
                n = self._smooth_normal(loc, fn, idx)
                return loc, n, True
        loc, n = self.closest(p, 0.0)
        return loc, n, False

    def project(self, pt, direction=None, offset=0.0, standoff=0.6):
        loc, n, _ = self._project_raw(pt, direction=direction, standoff=standoff)
        return loc + n * offset, n

    def curve(self, pts, samples=0, offset=0.0, direction=None, smooth_iters=2,
              closed=False, normal_smooth=2):
        if samples > 0 and len(pts) >= 2:
            pts = catmull_rom(pts, samples, closed=closed)
        raw_pts = [Vector(p) for p in pts]
        projected = [self._project_raw(p, direction=direction) for p in raw_pts]
        count = len(projected)

        # When projecting directionally, if leading/trailing samples overshoot the
        # silhouette edge (ray miss), binary-search cleanly to the exact panel edge
        # instead of snapping backward via `closest()` (prevents ∩ and ✓ hooks!).
        if direction is not None and not closed and count >= 3:
            hits = [item[2] for item in projected]
            if any(hits) and not all(hits):
                first_hit = next(i for i, h in enumerate(hits) if h)
                last_hit = count - 1 - next(i for i, h in enumerate(reversed(hits)) if h)
                if first_hit > 0:
                    p_in = raw_pts[first_hit]
                    p_out = raw_pts[first_hit - 1]
                    best = projected[first_hit]
                    lo, hi = 0.0, 1.0
                    for _ in range(8):
                        mid = 0.5 * (lo + hi)
                        cand = self._project_raw(p_in.lerp(p_out, mid), direction=direction)
                        if cand[2]:
                            best = cand
                            lo = mid
                        else:
                            hi = mid
                    for k in range(first_hit):
                        projected[k] = best
                if last_hit < count - 1:
                    p_in = raw_pts[last_hit]
                    p_out = raw_pts[last_hit + 1]
                    best = projected[last_hit]
                    lo, hi = 0.0, 1.0
                    for _ in range(8):
                        mid = 0.5 * (lo + hi)
                        cand = self._project_raw(p_in.lerp(p_out, mid), direction=direction)
                        if cand[2]:
                            best = cand
                            lo = mid
                        else:
                            hi = mid
                    for k in range(last_hit + 1, count):
                        projected[k] = best

        snapped = [(loc, n) for loc, n, _ in projected]

        # Collapse duplicate consecutive points created by silhouette clamping while keeping >= 2 pts.
        if not closed and len(snapped) >= 3:
            dedup = [snapped[0]]
            for item in snapped[1:]:
                if (item[0] - dedup[-1][0]).length_squared > 1e-9:
                    dedup.append(item)
            if len(dedup) >= 2:
                snapped = dedup
        count = len(snapped)

        # Endpoint foldback guard: prevent any reversed hairpin at open endpoints.
        if not closed and count >= 4:
            v0 = snapped[1][0] - snapped[0][0]
            v1 = snapped[2][0] - snapped[1][0]
            if v0.length_squared > 1e-10 and v1.length_squared > 1e-10:
                if v0.normalized().dot(v1.normalized()) < -0.15:
                    snapped = snapped[1:]
                    count = len(snapped)
            if count >= 4:
                ve = snapped[-1][0] - snapped[-2][0]
                vp = snapped[-2][0] - snapped[-3][0]
                if ve.length_squared > 1e-10 and vp.length_squared > 1e-10:
                    if ve.normalized().dot(vp.normalized()) < -0.15:
                        snapped = snapped[:-1]
                        count = len(snapped)

        # Directional interior smoothing (never unconstrained closest() when direction is known!).
        for _ in range(smooth_iters):
            nxt = list(snapped)
            rng = range(count) if closed else range(1, count - 1)
            for i in rng:
                p_prev = snapped[(i - 1) % count][0]
                p_curr = snapped[i][0]
                p_next = snapped[(i + 1) % count][0]
                avg = p_curr * 0.5 + (p_prev + p_next) * 0.25
                if direction is not None:
                    loc, n, ok = self._project_raw(avg, direction=direction)
                    nxt[i] = (loc, n) if ok else self.closest(avg, 0.0)
                else:
                    nxt[i] = self.closest(avg, 0.0)
            snapped = nxt

        # Smooth ribbon normals along the curve so crossing raised stripes/skirts never pinches or twists.
        if normal_smooth > 0 and count >= 3:
            norms = [n.copy() for _, n in snapped]
            for _ in range(normal_smooth):
                nxt_n = list(norms)
                rng = range(count) if closed else range(1, count - 1)
                for i in rng:
                    acc = norms[i] * 0.5 + (norms[(i - 1) % count] + norms[(i + 1) % count]) * 0.25
                    nxt_n[i] = acc.normalized() if acc.length_squared > 1e-12 else norms[i]
                norms = nxt_n
            snapped = [(snapped[i][0], norms[i]) for i in range(count)]

        if offset != 0.0:
            return [(p + n * offset, n) for p, n in snapped]
        return snapped

    def shutline(self, pts, width=0.0044, proud=0.0022, sink=0.0080, samples=48,
                 direction=None, name='Shut line', mat='trim', closed=False, taper_ends=False):
        """Crisp, flush surface-conformal panel gap ribbon (hook-free across multi-surface appliques)."""
        pn = self.curve(pts, samples=samples, offset=0.0, direction=direction,
                        smooth_iters=3, closed=closed, normal_smooth=3)
        return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                             taper_ends=taper_ends, closed=closed, profile='shutline')

    def trim_strip(self, pts, width=0.016, proud=0.006, sink=0.008, samples=40,
                   mat='metal', name='Trim strip', direction=None, taper_ends=True,
                   closed=False, profile='rounded'):
        """Conforming 3D chrome/trim/DRL moulding tucked cleanly into the coachwork."""
        pn = self.curve(pts, samples=samples, offset=0.0, direction=direction,
                        smooth_iters=2, closed=closed, normal_smooth=2)
        return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                             taper_ends=taper_ends, closed=closed, profile=profile)

    def sliding_track(self, pts, width=0.018, proud=0.0032, sink=0.008, samples=36,
                      mat='trim', name='Sliding track', direction=None):
        """Conforming recessed channel for MPV/minivan sliding-door rail."""
        pn = self.curve(pts, samples=samples, offset=0.0, direction=direction, smooth_iters=2, closed=False)
        return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                             taper_ends=True, closed=False, profile='channel')

    def applique(self, name, mat, n, m, pt_fn, proud=0.005, sink=0.014, bevel=True,
                 direction=None, recess_interior=0.0):
        """Watertight surface-conforming solid patch with chamfered rim and sunk perimeter skirt.

        Automatically orients all quads outward along the evaluated surface normal.
        If `recess_interior > 0`, the interior steps inward relative to the outer rim
        (ideal for recessed lamp housings, grille pockets, and intake coves).
        """
        P = [[None] * (n + 1) for _ in range(m + 1)]
        N = [[None] * (n + 1) for _ in range(m + 1)]
        for j in range(m + 1):
            v = j / m
            for i in range(n + 1):
                u = i / n
                p, norm = self.project(pt_fn(u, v), direction=direction, offset=0.0)
                P[j][i] = p
                N[j][i] = norm

        w = n + 1
        verts = []
        for j in range(m + 1):
            for i in range(n + 1):
                on_edge = (i == 0 or i == n or j == 0 or j == m)
                on_rim = (i == 1 or i == n - 1 or j == 1 or j == m - 1)
                if bevel and n >= 4 and m >= 4:
                    if on_edge:
                        h = proud * 0.25
                    elif on_rim:
                        h = proud
                    else:
                        h = proud - recess_interior
                else:
                    h = proud if on_edge else (proud - recess_interior)
                verts.append(P[j][i] + N[j][i] * h)

        # Build outer surface faces and check winding against the center normal.
        top_faces = []
        for j in range(m):
            for i in range(n):
                a = j * w + i
                b = a + 1
                c = a + w + 1
                d = a + w
                top_faces.append((a, b, c, d))

        mid_n = N[m // 2][n // 2]
        mid_f = top_faces[(m // 2) * n + (n // 2)]
        fn = (verts[mid_f[1]] - verts[mid_f[0]]).cross(verts[mid_f[2]] - verts[mid_f[0]])
        flip = fn.dot(mid_n) < 0.0
        if flip:
            top_faces = [tuple(reversed(f)) for f in top_faces]

        # Build closed perimeter skirt ring tucked -sink inside the coachwork.
        # Walk perimeter in counter-clockwise index order (or reversed if flipped).
        perim = []
        for i in range(n):
            perim.append((i, 0))
        for j in range(m):
            perim.append((n, j))
        for i in range(n, 0, -1):
            perim.append((i, m))
        for j in range(m, 0, -1):
            perim.append((0, j))

        skirt_start = len(verts)
        for i, j in perim:
            verts.append(P[j][i] - N[j][i] * sink)

        skirt_faces = []
        plen = len(perim)
        for k in range(plen):
            k2 = (k + 1) % plen
            i0, j0 = perim[k]
            i1, j1 = perim[k2]
            t0 = j0 * w + i0
            t1 = j1 * w + i1
            b0 = skirt_start + k
            b1 = skirt_start + k2
            face = (t0, b0, b1, t1) if not flip else (t1, b1, b0, t0)
            skirt_faces.append(face)

        ob = mesh(name, mat, verts, top_faces + skirt_faces, smooth=True)
        return ob, P, N

    def lamp_housing(self, name, n, m, pt_fn, housing_mat='trim', bezel_mat='metal',
                     bezel_width=0.007, proud=0.005, sink=0.016, recess_depth=0.003,
                     direction=None, aim=None):
        """Build a watertight surface-conforming lamp housing and return a LampFrame."""
        _, P, N = self.applique(
            name, housing_mat, n, m, pt_fn,
            proud=proud, sink=sink, bevel=True, direction=direction,
            recess_interior=recess_depth,
        )
        if bezel_mat:
            loop_pts = []
            for i in range(n):
                loop_pts.append(P[0][i])
            for j in range(m):
                loop_pts.append(P[j][n])
            for i in range(n, 0, -1):
                loop_pts.append(P[m][i])
            for j in range(m, 0, -1):
                loop_pts.append(P[j][0])
            pn = [(p, self.closest(p, 0.0)[1]) for p in loop_pts]
            _build_ribbon(name + ' bezel', bezel_mat, pn, width=bezel_width,
                          proud=proud + 0.0025, sink=sink * 0.6, closed=True, profile='blade')
        return LampFrame(self, P, N, default_aim=aim)

    def intake(self, name, n, m, pt_fn, backing_mat='rubber', frame_mat='trim',
               slat_mat='rotor', h_slats=3, v_slats=0, slat_width=0.009,
               frame_width=0.013, proud=0.005, sink=0.016, direction=None):
        """Build a conforming recessed grille or bumper intake pocket with strictly bounded slats."""
        _, P, N = self.applique(
            name, backing_mat, n, m, pt_fn,
            proud=proud, sink=sink, bevel=True, direction=direction,
            recess_interior=proud * 0.55,
        )
        frame = LampFrame(self, P, N)
        if frame_mat:
            loop_pts = []
            for i in range(n):
                loop_pts.append(P[0][i])
            for j in range(m):
                loop_pts.append(P[j][n])
            for i in range(n, 0, -1):
                loop_pts.append(P[m][i])
            for j in range(m, 0, -1):
                loop_pts.append(P[j][0])
            pn = [(p, self.closest(p, 0.0)[1]) for p in loop_pts]
            _build_ribbon(name + ' frame', frame_mat, pn, width=frame_width,
                          proud=proud + 0.003, sink=sink * 0.65, closed=True, profile='blade')
        if slat_mat and h_slats > 0:
            for k in range(h_slats):
                v = (k + 1) / (h_slats + 1)
                frame.slat(v, u0=0.03, u1=0.97, width=slat_width,
                           proud=proud + 0.003, sink=0.006, mat=slat_mat,
                           samples=max(16, n), name=name + ' vane')
        if slat_mat and v_slats > 0:
            for k in range(v_slats):
                u = (k + 1) / (v_slats + 1)
                pts = [(u, 0.04 + 0.92 * j / max(8, m)) for j in range(max(8, m) + 1)]
                frame.led_blade(pts, width=slat_width * 0.85, proud=proud + 0.0025,
                                sink=0.006, mat=slat_mat, samples=0, taper_ends=False,
                                profile='blade', name=name + ' bar')
        return frame


# ---------------------------------------------------------------------------
# Wheels, brakes, arches, mirrors, handles, wipers, roof hardware
# ---------------------------------------------------------------------------

def wheel(x, y, r, w, utility=False, suv=False, style=None):
    """Build manifold tire + rim + rotor + styled spokes under the active axle()."""
    s = 1 if x > 0 else -1
    face = abs(x) + w / 2
    if style is None:
        style = 'van' if utility else 'suv' if suv else 'sport'
    rim_scale = {
        'van': .58, 'utility': .58, 'heavy': .56,
        'offroad': .64, 'suv': .71, 'luxury': .73, 'sport': .73,
    }.get(style, .72)
    rim = r * rim_scale

    def point(d, rad, a):
        return (s * (face + d), y + rad * cos(a), r + rad * sin(a))

    def lathe(mat, profile, name, inside=False, closed=False, segs=80):
        steps = len(profile) if closed else len(profile) - 1
        grid(name, mat, segs, steps, lambda u, v: point(*profile[round(v * steps)], u * tau),
             (s < 0) != inside, True, closed)

    # Realistic rounded tire tread + shoulder + sidewall + rim-protector bead.
    # Name MUST start with 'Sidewall' (checked by check_rigs.py for manifoldness & positive volume).
    shoulder = [
        (-.046, r), (-.031, r * .996), (-.018, r * .984), (-.008, r * .958),
        (-.002, r * .920), (.001, r * .856), (-.001, rim + .026),
        (-.006, rim + .009), (-.014, rim - .003), (-.026, rim - .009),
    ]
    inner = [(-w - dx, rad) for dx, rad in reversed(shoulder)]
    lathe('rubber', inner + shoulder, 'Sidewall', closed=True)
    # Subtle sidewall shoulder detail ribs.
    for f in (.81, .90):
        lathe('rubber', [(-.004, r * f + .0025), (.0018 if f < .85 else -.0012, r * f),
                         (-.004, r * f - .0025)], 'Mould line', segs=64)

    # Turned outer rim lip & inner barrel.
    lip_mat = 'rotor' if style == 'offroad' else 'metal'
    lathe(lip_mat, [
        (-w + .012, rim + .002), (-w + .013, rim - .015), (-.016, rim - .016),
        (-.005, rim - .012), (-.003, rim), (-.008, rim + .007), (-.024, rim + .009),
    ], 'Turned lip', inside=True, closed=True)

    def disc(mat, offset, radius, length, steps=32, name='Hub'):
        rod(mat, point(offset - length, 0, 0), point(offset, 0, 0), radius, steps, name)

    # Inner dark wheel barrel backplate + ventilated brake disc.
    disc('rubber', -.084, rim * .98, .024, 32, 'Barrel')
    disc('rotor', -.056, rim * .80, .022, 48, 'Brake rotor')
    disc('trim', -.046, rim * .38, .016, 28, 'Rotor hat')

    if style in ('van', 'utility', 'heavy'):
        heavy = style == 'heavy'
        dish = -.036 if heavy else -.020
        disc('metal', dish, rim * .965, .042, 36, 'Steel wheel face')
        disc('rotor', .010 if heavy else .006, rim * (.42 if heavy else .45), .036, 28, 'Hub dome')
        holes = 10 if heavy else 8
        for i in range(holes):
            a = tau * i / holes
            rod('rubber', point(dish - .010, rim * .74, a), point(dish + .004, rim * .74, a),
                rim * (.105 if heavy else .125), 10, 'Vent hole')
            rod('metal', point(-.004, rim * .33, a), point(.016, rim * .33, a),
                rim * .048, 8, 'Lug nut')
        return

    def spoke_prism(mat, path, a_base, branch, d, depth, bevel=.002):
        def blade(f, angle, depth_off):
            return point(depth_off, f * rim, a_base + angle * branch)
        verts = [blade(f, angle, d + dz - .014 * f) for dz in (0, -depth) for f, angle in path]
        n = len(path)
        faces = [list(range(n)), list(reversed(range(n, n * 2)))] + [
            [k, k + n, n + (k + 1) % n, (k + 1) % n] for k in range(n)
        ]
        mesh('Forged spoke', mat, verts, faces if s * branch == 1 else [p[::-1] for p in faces], False, bevel)

    if style == 'luxury':
        # 10-blade sculpted turbine multi-spoke luxury alloy (BYD M6 / modern Chinese MPV).
        for i in range(10):
            a = tau * i / 10
            outline = [(.18, -.02), (.32, .06), (.72, .11), (.98, .05), (.98, .15), (.70, .19), (.30, .14)]
            spoke_prism('trim', outline, a, 1, .001, .026)
            spoke_prism('metal', [(f, ang * .72 + .022) for f, ang in outline], a, 1, .004, .005)
        lugs = 5
    elif style == 'offroad':
        # Bold 6-spoke heavy geometric off-road alloy + beadlock rim bolts.
        for i in range(6):
            a = tau * i / 6 + .08
            for branch in SIDES:
                outline = [(.18, .01), (.28, .13), (.97, .07), (.97, .20), (.26, .28)]
                spoke_prism('trim', outline, a, branch, .001, .032)
                spoke_prism('rotor', [(f, ang * .72 + .03) for f, ang in outline], a, branch, .004, .006)
        for i in range(18):
            a = tau * i / 18
            rod('metal', point(-.010, rim * .95, a), point(-.002, rim * .95, a), .0055, 6, 'Beadlock bolt')
        lugs = 6
    else:
        # 'sport' (5 twin-spoke Y-alloy) or 'suv' (bold 5-spoke split machined crossover alloy).
        for i in range(5):
            a = tau * i / 5 + .11
            for branch in SIDES:
                if style == 'suv':
                    outline = [(.15, 0), (.23, .14), (.98, .07), (.98, .23), (.24, .36)]
                else:
                    outline = [(.16, .03), (.26, .17), (.66, .24), (.98, .105), (.99, .245), (.69, .363), (.32, .293)]
                spoke_prism('trim', outline, a, branch, .002, .029)
                spoke_prism('metal', [(f, ang * .69 + .046) for f, ang in outline], a, branch, .0045, .0045)
        lugs = 5

    # Center cap & recessed lug nuts.
    for i in range(lugs):
        a = tau * i / lugs + .11
        rod('metal', point(-.010, .044, a), point(.005, .044, a), .0075, 6, 'Lug nut')
    disc('trim', -.001, .062, .052, 28, 'Center cap')
    disc('metal', .005, .033, .010, 24, 'Cap ring')
    disc('trim', .007, .026, .005, 20, 'Cap core')
    # Cross-drilled rotor cooling slots.
    for i in range(24):
        a = tau * i / 24
        rod('trim', point(-.059, rim * .68, a), point(-.055, rim * .68, a), .003, 5, 'Rotor slot')


def brake_caliper(s, x_wheel_abs, y, r, w, mat='amber', front=True):
    """Fixed brake caliper placed cleanly INSIDE the wheel barrel (call OUTSIDE `with axle(...)`)."""
    face = x_wheel_abs + w * 0.5
    cal_x = s * (face - 0.056)
    cal_y = y + (r * 0.42 if front else -r * 0.42)
    box(mat, (cal_x, cal_y, r + 0.008), (.042, .076, r * 0.52), .016, name='Fixed caliper')


def wheel_well(s, y, r, a, floor, x_outer, depth=0.34, mat='rubber', steps=40, surf=None, radial_pad=0.048):
    """Watertight U-shaped wheel-well liner tucked radially behind the fender arch & down to the sill.

    Oversizes the barrel radius by `radial_pad` (+48 mm) behind the arch cutout while staying
    strictly >= 12 mm inboard of evaluated `surf` (and clamped above rising bumper valances),
    eliminating all oblique wheel-arch daylight crescents without ever poking through paint.
    """
    floor_val = floor(y) if callable(floor) else float(floor)
    z_base = max(floor_val + 0.010, 0.03)
    a_well = a + radial_pad
    leg_steps = 4

    def _leg_floor(y_leg):
        if surf is None:
            return z_base
        _, _, ok0 = surf._project_raw((s * 1.4, y_leg, z_base), direction=(-s, 0.0, 0.0))
        if ok0:
            return z_base
        for step_k in range(1, 24):
            zt = z_base + step_k * 0.008
            if zt >= r:
                break
            _, _, ok2 = surf._project_raw((s * 1.4, y_leg, zt), direction=(-s, 0.0, 0.0))
            if ok2:
                return min(r, zt + 0.006)
        return r

    # Continuous U-arch profile: front bottom -> front springline -> upper semicircle -> rear springline -> rear bottom.
    z_front_bot = _leg_floor(y + a_well)
    z_rear_bot = _leg_floor(y - a_well)
    raw_yz = []
    if r > z_front_bot + 0.010:
        for k in range(leg_steps):
            t = k / leg_steps
            raw_yz.append((y + a_well, lerp(z_front_bot, r, t)))
    for k in range(steps + 1):
        ang = pi * k / steps
        raw_yz.append((y + a_well * cos(ang), max(z_base, r + a_well * sin(ang))))
    if r > z_rear_bot + 0.010:
        for k in range(1, leg_steps + 1):
            t = k / leg_steps
            raw_yz.append((y - a_well, lerp(r, z_rear_bot, t)))

    arc = []
    for py, pz in raw_yz:
        low_tuck = 0.032 * smoothstep(r + a * 0.25, z_base, pz)
        xo = x_outer - 0.014 - low_tuck
        if surf is not None:
            loc, _, ok = surf._project_raw((s * 1.4, py, pz), direction=(-s, 0.0, 0.0))
            if ok:
                xo = min(x_outer - 0.010, abs(loc.x) - 0.012)
            else:
                xo = min(xo, x_outer - depth * 0.45)
        xo = max(xo, x_outer - depth + 0.03)
        arc.append((s * xo, py, pz))

    inner_x = x_outer - depth
    n_arc = len(arc) - 1
    grid('Wheel well', mat, n_arc, 2,
         lambda u, v: (lerp(arc[round(u * n_arc)][0], s * inner_x, v), *arc[round(u * n_arc)][1:]), s < 0)

    # Full inner wheelhouse bulkhead sealing the entire U-arch down to z_base.
    z_wall_bot = max(floor_val + 0.004, 0.025)
    wall_ring = [(s * inner_x, p[1], p[2]) for p in arc]
    if wall_ring[-1][2] > z_wall_bot + 0.004:
        wall_ring.append((s * inner_x, y - a_well, z_wall_bot))
    if wall_ring[0][2] > z_wall_bot + 0.004:
        wall_ring.append((s * inner_x, y + a_well, z_wall_bot))
    loop_n = len(wall_ring)
    wall_verts = wall_ring + [(s * inner_x, y, z_wall_bot + (r + a_well - z_wall_bot) * 0.45)]
    wall_faces = [
        (loop_n, k, (k + 1) % loop_n) if s > 0 else (loop_n, (k + 1) % loop_n, k)
        for k in range(loop_n)
    ]
    mesh('Inner arch', mat, wall_verts, wall_faces, False)


def arch_flare(surf, s, y, a, r, width=0.036, proud=0.012, sink=0.012, mat='trim',
               steps=44, squared=False, name='Arch flare', floor=None, taper_ends=True):
    """Contoured round or squared/trapezoidal wheel-arch flare extending cleanly down to the sill.

    `floor` may be a float, a callable `floor(y)`, or `None` (auto-probes downward on `surf`
    to the exact bottom edge of the fender/rocker so the arch lip never stops cut-off in mid-air).
    """
    a_mid = a + width * 0.42

    def _leg_bottom(y_leg):
        if floor is not None:
            zf = floor(y_leg) if callable(floor) else float(floor)
            return zf + 0.008
        # Auto-probe downward from z = r along the fender/rocker until leaving the skin.
        z_low = r
        for step_k in range(1, 32):
            zt = r - step_k * 0.018
            if zt < 0.06:
                break
            _, _, ok = surf._project_raw((s * 1.4, y_leg, zt), direction=(-s, 0.0, 0.0))
            if ok:
                z_low = zt
            else:
                break
        return z_low + 0.006 if z_low < r - 0.01 else r

    pts = []
    # Front leg: rise cleanly from lower bumper/sill edge up to z = r (C1 tangent with ang = 0).
    y_front_leg = y + (a_mid * 1.08 if squared else a_mid)
    z_front_bot = _leg_bottom(y_front_leg)
    leg_steps = 8
    if z_front_bot < r - 0.012:
        for k in range(leg_steps):
            t = k / leg_steps
            pts.append((s * 1.4, y_front_leg, lerp(z_front_bot, r, t)))

    # Upper arch sweep ang in [0, pi].
    for k in range(steps + 1):
        ang = pi * k / steps
        cy = cos(ang)
        sz = sin(ang)
        if squared:
            dy = a_mid * (0.94 * cy + 0.14 * (cy ** 3))
            dz = a_mid * min(0.96, 1.18 * sz)
        else:
            dy = a_mid * cy
            dz = a_mid * sz
        pts.append((s * 1.4, y + dy, r + dz))

    # Rear leg: descend cleanly from z = r down to lower rocker/bumper edge (C1 tangent with ang = pi).
    y_rear_leg = y - (a_mid * 1.08 if squared else a_mid)
    z_rear_bot = _leg_bottom(y_rear_leg)
    if z_rear_bot < r - 0.012:
        for k in range(1, leg_steps + 1):
            t = k / leg_steps
            pts.append((s * 1.4, y_rear_leg, lerp(r, z_rear_bot, t)))

    pn = surf.curve(pts, samples=0, offset=0.0, direction=(-s, 0.0, 0.0),
                    smooth_iters=2, closed=False, normal_smooth=2)
    return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                         taper_ends=taper_ends, closed=False, profile='blade')


def wing_mirror(s, mount_pt, style='car', cap_mat='paint', trim_mat='trim', signal_mat='lamp'):
    """Sculpted aerodynamic wing mirror (replaces boxy marshmallow mirrors)."""
    mx, my, mz = mount_pt
    if style == 'bus':
        # Curved overhead rabbit-ear coach mirror arm + dual-pane vertical mirror head.
        head = Vector((mx + s * 0.17, my + 0.22, mz - 0.18))
        arm_pts = [
            (mx - s * 0.05, my - 0.10, mz + 0.12),
            (mx + s * 0.09, my + 0.06, mz + 0.15),
            (mx + s * 0.17, my + 0.21, mz + 0.09),
            (head.x, head.y, head.z + 0.10),
        ]
        pipe(trim_mat, catmull_rom(arm_pts, 18), .024, 10, 'Mirror arm')
        box(trim_mat, head, (.175, .118, .38), .052, name='Mirror housing')
        box(cap_mat, head + Vector((0, .032, .16)), (.182, .085, .11), .040, name='Mirror crown')
        box('metal', head + Vector((0, -.058, 0)), (.142, .012, .32), .005, name='Mirror glass')
        return
    if style == 'truck':
        # Forward-control heavy truck twin-arm mirror bracket + main & convex wide-angle mirror.
        head = Vector((mx + s * 0.20, my + 0.14, mz + 0.05))
        pipe(trim_mat, catmull_rom([
            (mx - s * 0.04, my - 0.10, mz + 0.36),
            (mx + s * 0.16, my + 0.06, mz + 0.36),
            (head.x, head.y, head.z + 0.20),
        ], 14), .017, 8, 'Upper mirror arm')
        pipe(trim_mat, catmull_rom([
            (mx - s * 0.04, my - 0.04, mz - 0.22),
            (mx + s * 0.16, my + 0.08, mz - 0.20),
            (head.x, head.y, head.z - 0.18),
        ], 14), .017, 8, 'Lower mirror arm')
        box(trim_mat, head, (.168, .105, .36), .042, name='Truck mirror')
        box('metal', head + Vector((0, -.052, .03)), (.136, .012, .25), .005, name='Main mirror glass')
        box('metal', head + Vector((0, -.052, -.125)), (.130, .012, .072), .005, name='Wide mirror glass')
        return

    # Passenger car / SUV / MPV / offroad / van door-mounted flag mirror (protrudes ~0.16-0.18m past mount).
    scale_x, scale_y, scale_z = {
        'car':     (.088, .068, .048),
        'mpv':     (.094, .074, .054),
        'suv':     (.096, .076, .058),
        'offroad': (.096, .080, .078),
        'van':     (.090, .074, .092),
    }.get(style, (.092, .072, .052))
    reach_x = scale_x * 0.92
    reach_y = -0.040
    reach_z = 0.048 if style in ('car', 'mpv', 'suv') else 0.034

    # Sculpted base triangle & swept stalk anchoring solidly into door panel.
    base_p = Vector((mx - s * 0.025, my + 0.015, mz - 0.010))
    neck_p = Vector((mx + s * (reach_x * 0.72), my + reach_y * 0.65, mz + reach_z * 0.52))
    head_p = Vector((mx + s * reach_x, my + reach_y, mz + reach_z))
    pipe(trim_mat, [base_p, (base_p + neck_p) * 0.5 + Vector((0, 0, .008)), neck_p,
                    head_p - Vector((s * 0.015, 0, scale_z * 0.45))], .020, 10, 'Mirror stalk')

    if style in ('offroad', 'van'):
        # Rugged squared beveled housing with dark lower base and recessed glass.
        box(trim_mat, head_p + Vector((0, 0, -scale_z * 0.16)),
            (scale_x * 1.62, scale_y * 1.48, scale_z * 1.32), .028, name='Mirror cradle')
        box(cap_mat, head_p + Vector((0, .006, scale_z * 0.24)),
            (scale_x * 1.66, scale_y * 1.44, scale_z * 1.02), .030, name='Mirror cap')
        box('metal', head_p + Vector((0, -scale_y * 0.72, .004)),
            (scale_x * 1.32, .012, scale_z * 1.24), .006, name='Mirror glass')
        if signal_mat:
            box(signal_mat, head_p + Vector((s * scale_x * 0.18, scale_y * 0.73, .002)),
                (scale_x * 1.05, .010, .013), .004, name='Mirror signal')
        return

    # Upper painted dome & lower dark cradle.
    def dome_pt(u, v, z_sign):
        phi = u * tau
        theta = v * (pi * 0.495)
        # Smooth ellipsoid flattened on rear (-Y) mirror face and tapered outboard.
        cx = cos(phi) * cos(theta)
        cy = sin(phi) * cos(theta)
        cz = sin(theta) * z_sign
        taper = 1.0 - 0.22 * max(0.0, cx)
        y_scale = scale_y * (1.12 if cy > 0 else 0.72)
        return head_p + Vector((s * cx * scale_x, cy * y_scale * taper - 0.022 * max(0.0, cx), cz * scale_z * taper))

    grid('Mirror cap', cap_mat, 24, 8, lambda u, v: dome_pt(u, v, 1.0), s < 0, loop=True)
    grid('Mirror base', trim_mat, 24, 8, lambda u, v: dome_pt(u, v, -1.0), s > 0, loop=True)
    oval('metal', head_p + Vector((0, -scale_y * 0.66, 0)), (scale_x * 0.78, .012, scale_z * 0.72), 'Mirror glass', 18)
    if signal_mat:
        pts = [dome_pt(0.04 + 0.34 * i / 12, 0.04, 1.0) + Vector((0, .003, 0)) for i in range(13)]
        pipe(signal_mat, pts, .0045, 6, 'Mirror signal')


def door_handle(surf, s, y, z, style='pull', mat='paint', pocket_mat='trim', direction=None):
    """Surface-conforming door handle ('pull', 'flush', or 'vertical') anchored cleanly into door."""
    dir_v = direction if direction is not None else (-s, 0.0, 0.0)
    center, norm = surf.project((s * 1.4, y, z), direction=dir_v, offset=0.0)
    if style == 'flush':
        # Modern EV/luxury flush retractable handle nestled in a dark chamfered recess.
        surf.applique('Handle recess', pocket_mat, 8, 4,
                      lambda u, v: (s * 1.4, y + (u - 0.5) * 0.175, z + (v - 0.5) * 0.036),
                      proud=0.0025, sink=0.008, bevel=True, direction=dir_v)
        surf.trim_strip([(s * 1.4, y - 0.072, z), (s * 1.4, y + 0.072, z)],
                        width=0.022, proud=0.006, sink=0.005, samples=10,
                        mat=mat, name='Flush handle', direction=dir_v, taper_ends=False, profile='blade')
        return
    if style == 'vertical':
        # Commercial van/truck recessed vertical pull handle.
        surf.applique('Handle pocket', pocket_mat, 6, 8,
                      lambda u, v: (s * 1.4, y + (u - 0.5) * 0.056, z + (v - 0.5) * 0.155),
                      proud=0.003, sink=0.009, bevel=True, direction=dir_v)
        surf.trim_strip([(s * 1.4, y, z - 0.062), (s * 1.4, y, z + 0.062)],
                        width=0.026, proud=0.018, sink=0.006, samples=10,
                        mat=mat, name='Vertical handle', direction=dir_v, taper_ends=False, profile='rounded')
        return
    # Classic sculpted automotive grip handle with concave finger cup + anchored pedestals.
    surf.applique('Finger cup', pocket_mat, 8, 4,
                  lambda u, v: (s * 1.4, y + (u - 0.5) * 0.135, z + (v - 0.5) * 0.042),
                  proud=0.002, sink=0.008, bevel=True, direction=dir_v)
    p_front, n_front = surf.project((s * 1.4, y + 0.078, z), direction=dir_v, offset=0.0)
    p_mid, n_mid = surf.project((s * 1.4, y, z), direction=dir_v, offset=0.0)
    p_rear, n_rear = surf.project((s * 1.4, y - 0.078, z), direction=dir_v, offset=0.0)
    handle_pts = [
        p_rear - n_rear * 0.006,
        p_rear + n_rear * 0.022,
        p_mid + n_mid * 0.026,
        p_front + n_front * 0.022,
        p_front - n_front * 0.006,
    ]
    pipe(mat, catmull_rom(handle_pts, 14), .0135, 10, 'Door handle')


def _sweep_closed_beam(name, mat, frames, profile_fn, smooth=True):
    """Sweep a closed 2D (b, n) profile along [(pos, tangent, normal), ...] with guaranteed outward winding."""
    count = len(frames)
    if count < 2:
        return None
    sample0 = profile_fn(0.0)
    ring_n = len(sample0)
    verts = []
    for i, (p, t, n) in enumerate(frames):
        u = i / max(1, count - 1)
        t_u = t - n * t.dot(n)
        t_u = t_u.normalized() if t_u.length_squared > 1e-12 else n.orthogonal().normalized()
        b_u = n.cross(t_u)
        b_u = b_u.normalized() if b_u.length_squared > 1e-12 else n.orthogonal().normalized()
        for sb, sn in profile_fn(u):
            verts.append(p + b_u * sb + n * sn)

    faces = []
    for i in range(count - 1):
        b0 = i * ring_n
        b1 = (i + 1) * ring_n
        for k in range(ring_n):
            k2 = (k + 1) % ring_n
            faces.append((b0 + k, b1 + k, b1 + k2, b0 + k2))
    faces.append(tuple(range(ring_n)))
    faces.append(tuple(reversed(range((count - 1) * ring_n, count * ring_n))))

    # Verify positive signed volume (guaranteed outward normals for single-sided WebGL/Unity).
    vol6 = 0.0
    for f in faces:
        v0 = verts[f[0]]
        for j in range(1, len(f) - 1):
            vol6 += v0.dot(verts[f[j]].cross(verts[f[j + 1]]))
    if vol6 < 0.0:
        faces = [tuple(reversed(f)) for f in faces]
    return mesh(name, mat, verts, faces, smooth=smooth)


def wiper(blade_pts, pivot_pt, mat='trim', blade_mat='rubber', surf=None,
          glass_normal=None, scale=1.0):
    """Realistic low-profile automotive aero-beam wiper resting flush near the windshield cowl.

    Features a matte-black cowl pivot cap, articulated flat-tapered metal arm with realistic
    elbow/kink, compact central aero blade clip, slim rubber squeegee edge touching the glass,
    and tapered aerodynamic spoiler spine (never a thick floating garden-hose tube!).
    """
    sc = float(scale)
    piv = Vector(pivot_pt)
    if surf is not None:
        pn = surf.curve(blade_pts, samples=16, offset=0.0, smooth_iters=1)
        pts = [p for p, _ in pn]
        norms = [n for _, n in pn]
    else:
        pts = [Vector(p) for p in catmull_rom(blade_pts, 16)]
        if glass_normal is not None:
            gn = Vector(glass_normal).normalized()
        else:
            chord = pts[-1] - pts[0]
            mid_v = pts[len(pts) // 2] - piv
            gn = chord.cross(mid_v)
            if gn.length_squared < 1e-10:
                gn = Vector((0.0, 0.68, 0.73))
            gn.normalize()
            if gn.y * 0.65 + gn.z * 0.75 < 0.0:
                gn = -gn
        norms = [gn.copy() for _ in pts]

    # Build smooth tangent-aligned frames along the blade.
    count = len(pts)
    blade_frames = []
    for i in range(count):
        nxt = pts[min(count - 1, i + 1)]
        prv = pts[max(0, i - 1)]
        t = (nxt - prv)
        t = t.normalized() if t.length_squared > 1e-12 else Vector((1, 0, 0))
        blade_frames.append((pts[i], t, norms[i]))

    # 1. Slim lower rubber squeegee lip resting dead-flush on the windshield glass.
    def squeegee_profile(u):
        hw = 0.0020 * sc
        h0 = 0.0005 * sc
        h1 = 0.0052 * sc
        return [(-hw, h0), (-hw * 0.85, h1), (hw * 0.85, h1), (hw, h0)]

    _sweep_closed_beam('Wiper squeegee', blade_mat, blade_frames, squeegee_profile, smooth=False)

    # 2. Low-profile aerodynamic spoiler spine tapering sleekly toward both end-caps.
    def spine_profile(u):
        taper = 0.58 + 0.42 * (sin(pi * u) ** 0.35)
        hw = 0.0044 * sc * taper
        h0 = 0.0038 * sc
        h1 = (0.0064 + 0.0042 * taper) * sc
        return [(-hw, h0), (-hw * 0.92, h0 + 0.0022 * sc), (-hw * 0.35, h1),
                (hw * 0.35, h1), (hw * 0.92, h0 + 0.0022 * sc), (hw, h0)]

    _sweep_closed_beam('Wiper blade', mat, blade_frames, spine_profile, smooth=True)

    # 3. Compact central aero-clip adapter clamping the arm onto the blade spine.
    mid_i = count // 2
    clip_p, clip_t, clip_n = blade_frames[mid_i]
    clip_b = clip_n.cross(clip_t).normalized()
    clip_len = 0.036 * sc
    clip_frames = [
        (clip_p - clip_t * (clip_len * 0.5), clip_t, clip_n),
        (clip_p + clip_t * (clip_len * 0.5), clip_t, clip_n),
    ]
    _sweep_closed_beam(
        'Wiper clip', mat, clip_frames,
        lambda u: [
            (-0.0062 * sc, 0.0040 * sc), (-0.0062 * sc, 0.0115 * sc),
            (-0.0042 * sc, 0.0145 * sc), (0.0042 * sc, 0.0145 * sc),
            (0.0062 * sc, 0.0115 * sc), (0.0062 * sc, 0.0040 * sc),
        ],
        smooth=False,
    )

    # 4. Low-profile matte-black pivot nut cap + cowl stem anchored into the dark cowl.
    piv_n = norms[mid_i]
    oval(mat, piv + piv_n * (0.003 * sc), (0.014 * sc, 0.014 * sc, 0.008 * sc), 'Wiper pivot', 12)
    rod(mat, piv - piv_n * (0.014 * sc), piv + piv_n * (0.005 * sc), 0.009 * sc, 10, 'Wiper spindle')

    # 5. Articulated flat-tapered wiper arm with realistic automotive elbow hugging low over glass.
    clip_top = clip_p + clip_n * (0.0125 * sc)
    piv_top = piv + piv_n * (0.0075 * sc)
    arm_vec = clip_top - piv_top
    arm_dir = arm_vec.normalized() if arm_vec.length_squared > 1e-10 else clip_t
    side_v = piv_n.cross(arm_dir)
    side_v = side_v.normalized() if side_v.length_squared > 1e-10 else clip_b
    # Subtle kink away from the top of the windshield (toward lower cowl edge) before reaching clip.
    if side_v.z > 0.0:
        side_v = -side_v
    p1 = piv_top.lerp(clip_top, 0.22) + piv_n * (0.0025 * sc)
    p2 = piv_top.lerp(clip_top, 0.58) + side_v * (0.016 * sc) + piv_n * (0.0030 * sc)
    p3 = piv_top.lerp(clip_top, 0.88) + side_v * (0.006 * sc) + piv_n * (0.0022 * sc)
    arm_pts = [Vector(q) for q in catmull_rom([piv_top, p1, p2, p3, clip_top], 12)]
    arm_frames = []
    for i, ap in enumerate(arm_pts):
        nxt = arm_pts[min(len(arm_pts) - 1, i + 1)]
        prv = arm_pts[max(0, i - 1)]
        at = (nxt - prv).normalized() if (nxt - prv).length_squared > 1e-12 else arm_dir
        an = surf.closest(ap, 0.0)[1] if surf is not None else piv_n
        arm_frames.append((ap, at, an))

    def arm_profile(u):
        hw = lerp(0.0068, 0.0038, u) * sc
        ht = lerp(0.0028, 0.0020, u) * sc
        return [(-hw, -ht), (-hw * 0.9, ht), (hw * 0.9, ht), (hw, -ht)]

    _sweep_closed_beam('Wiper arm', mat, arm_frames, arm_profile, smooth=False)


def license_plate(center, normal_dir, size=(0.46, 0.14), surf=None,
                  frame_mat='trim', plate_mat='plate',
                  frame_border=0.007, depth=0.009, proud=0.007, sink=0.014,
                  tilt_x=0.0, name='License plate'):
    """Mount a crisp, outward-facing UV-mapped Chinese (粤A) license plate with dark plinth holder.

    - Standard widths: `(0.48, 0.14)` for pure EV (`taxi`, `mpv`, `bus-*`, `mixer`),
      `(0.44, 0.14)` for pure gas/diesel (`minivan`, `flatbed`), and `(0.46, 0.14)` for
      dual-powertrain shared bodies (`sedan`, `suv`, `offroad`, `box-truck`).
    - Automatically bridges curved bumpers when `surf` is supplied so all 4 corners anchor
      solidly with zero floating gaps and zero backface culling.
    """
    out_n = Vector(normal_dir).normalized()
    up = Vector((0.0, 0.0, 1.0)) - out_n * out_n.z
    up = up.normalized() if up.length_squared > 1e-10 else Vector((0.0, 1.0, 0.0))
    right = up.cross(out_n).normalized()

    if tilt_x != 0.0:
        rot = Matrix.Rotation(tilt_x, 3, right)
        out_n = (rot @ out_n).normalized()
        up = (rot @ up).normalized()

    hw = size[0] * 0.5
    hh = size[1] * 0.5
    c0 = Vector(center)

    if surf is not None:
        # Snap center and all 4 frame corners onto the evaluated Surface.
        samples = [
            c0,
            c0 - right * (hw + frame_border),
            c0 + right * (hw + frame_border),
            c0 - up * (hh + frame_border),
            c0 + up * (hh + frame_border),
        ]
        hits = [surf.project(pt, direction=-out_n, offset=0.0) for pt in samples]
        # Adopt gentle vertical pitch of the surface at center (keeping horizontal level!).
        if tilt_x == 0.0:
            n_mid = hits[0][1]
            # Remove lateral yaw so centered plates stay level; keep gentle vertical rake (clamped +/-18 deg).
            n_pitch = (n_mid - right * n_mid.dot(right)).normalized()
            if n_pitch.dot(out_n) > 0.94:
                out_n = n_pitch
                up = (Vector((0.0, 0.0, 1.0)) - out_n * out_n.z).normalized()
                right = up.cross(out_n).normalized()
        proj_d = [(hp - c0).dot(out_n) for hp, _ in hits]
        s_max = max(proj_d)
        s_min = min(proj_d)
        face_c = c0 + out_n * (s_max + proud)
        back_depth = (s_max - s_min) + proud + sink
    else:
        face_c = c0 + out_n * proud
        back_depth = depth + sink

    # 1. Closed manifold matte-black license plate holder plinth bridging solidly into the bumper.
    fw = hw + frame_border
    fh = hh + frame_border
    front_z = -0.0018
    back_z = -max(depth, back_depth)
    # 8-vertex oriented box with verified outward faces (+right x +up == +out_n).
    plinth_verts = [
        face_c - right * fw - up * fh + out_n * back_z,   # 0 BL back
        face_c + right * fw - up * fh + out_n * back_z,   # 1 BR back
        face_c + right * fw + up * fh + out_n * back_z,   # 2 TR back
        face_c - right * fw + up * fh + out_n * back_z,   # 3 TL back
        face_c - right * fw - up * fh + out_n * front_z,  # 4 BL front
        face_c + right * fw - up * fh + out_n * front_z,  # 5 BR front
        face_c + right * fw + up * fh + out_n * front_z,  # 6 TR front
        face_c - right * fw + up * fh + out_n * front_z,  # 7 TL front
    ]
    plinth_faces = [
        (3, 2, 1, 0),  # back (-out_n)
        (4, 5, 6, 7),  # front (+out_n)
        (0, 1, 5, 4),  # bottom (-up)
        (1, 2, 6, 5),  # right (+right)
        (2, 3, 7, 6),  # top (+up)
        (3, 0, 4, 7),  # left (-right)
    ]
    mesh(name + ' holder', frame_mat, plinth_verts, plinth_faces, smooth=False, bevel=0.0025)

    # 2. Outward-facing UV-mapped [0..1, 0..1] plate face (BL->BR->TR->TL -> normal == +out_n).
    p_verts = [
        face_c - right * hw - up * hh,  # 0 BL -> UV (0, 0)
        face_c + right * hw - up * hh,  # 1 BR -> UV (1, 0)
        face_c + right * hw + up * hh,  # 2 TR -> UV (1, 1)
        face_c - right * hw + up * hh,  # 3 TL -> UV (0, 1)
    ]
    plate_obj = mesh(name, plate_mat, p_verts, [(0, 1, 2, 3)], smooth=False)
    uv_layer = plate_obj.data.uv_layers.new(name='UVMap')
    uv_coords = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
    for loop_idx, uv in enumerate(uv_coords):
        uv_layer.data[loop_idx].uv = uv
    return plate_obj


def shark_fin(pos, mat='paint', base_mat='trim', length=0.175, width=0.066, height=0.062):
    """Sleek aerodynamic roof shark-fin antenna."""
    cx, cy, cz = pos
    # Sculpted tapered fin swept backward toward -Y.
    def fin(u, v):
        # u: 0..1 around loop, v: 0 (base) .. 1 (crest)
        ang = u * tau
        taper_x = (1.0 - 0.86 * (v ** 0.72)) * (width * 0.5)
        taper_y = (1.0 - 0.64 * (v ** 0.88)) * (length * 0.5)
        sweep_y = -0.34 * length * (v ** 1.15)
        # Teardrop cross section: sharper nose (+Y), fuller tail (-Y).
        sy = sin(ang)
        sx = cos(ang) * (0.72 + 0.28 * (1.0 - sy) * 0.5)
        return (cx + sx * taper_x, cy + sweep_y + sy * taper_y, cz + height * v)

    grid('Shark fin', mat, 18, 8, fin, loop=True)
    oval(base_mat, (cx, cy, cz + .004), (width * 0.55, length * 0.52, .008), 'Antenna gasket', 16)


def roof_rails(y0, y1, x_abs, z_fn, height=0.048, mat='trim', foot_mat='trim',
               style='flush', steps=28):
    """Matched left/right roof rails with anchored front & rear stanchions."""
    for s in SIDES:
        pts = []
        for i in range(steps + 1):
            t = i / steps
            y = lerp(y0, y1, t)
            z0 = z_fn(s * x_abs, y)
            if style == 'raised':
                # Raised off-road/SUV rail with arched front/rear stanchions.
                lift = height * smoothstep(0.0, 0.14, t) * smoothstep(0.0, 0.14, 1.0 - t)
                z = z0 + lift - 0.008 * (1.0 - lift / max(1e-4, height))
            else:
                # Sleek low-profile flush rail hugging the roofline.
                lift = height * 0.58 * sin(pi * t) ** 0.35
                z = z0 + lift - 0.006
            pts.append((s * x_abs, y, z))
        pipe(mat, pts, .016 if style == 'raised' else .013, 10, 'Roof rail')
        if style == 'raised':
            for ty in (0.12, 0.88):
                y = lerp(y0, y1, ty)
                z0 = z_fn(s * x_abs, y)
                rod(foot_mat, (s * x_abs, y, z0 - .010), (s * x_abs, y, z0 + height), .017, 10, 'Rail stanchion')


def recessed_box_lamp(p, size, face_dir=(0, 1, 0), housing_mat='trim', bezel_mat='metal',
                      light_mat='lamp', amber_side=0, cells=2, bevel=0.012, name='Lamp'):
    """Clean recessed multi-cell rectangular lamp module for trucks, buses, and boxy 4x4s.

    face_dir: outward direction tuple, e.g. (0, 1, 0) front or (0, -1, 0) rear.
    amber_side: -1 (left), +1 (right), or 0 (none) for outer turn-signal chamber.
    """
    cx, cy, cz = p
    sx, sy, sz = size
    fy = 1 if face_dir[1] >= 0 else -1
    # Outer housing & recessed bezel surround.
    box(housing_mat, (cx, cy, cz), (sx, sy, sz), bevel, name=name + ' housing')
    if bezel_mat:
        box(bezel_mat, (cx, cy + fy * sy * 0.38, cz), (sx * 0.90, sy * 0.34, sz * 0.84),
            bevel * 0.6, name=name + ' bezel')
    # Inner chambers neatly separated inside the housing.
    inner_w = sx * 0.82
    inner_h = sz * 0.72
    total_cells = cells + (1 if amber_side else 0)
    cell_w = inner_w / max(1, total_cells)
    start_x = cx - inner_w * 0.5 + cell_w * 0.5
    for i in range(total_cells):
        is_amber = (amber_side < 0 and i == 0) or (amber_side > 0 and i == total_cells - 1)
        mat = 'amber' if is_amber else light_mat
        x_i = start_x + i * cell_w
        box(mat, (x_i, cy + fy * (sy * 0.50 + 0.004), cz),
            (cell_w * 0.82, .014, inner_h * 0.84), .005, name=name + ' optic')
