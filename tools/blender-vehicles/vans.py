"""Photorealistic Guangzhou MPV (BYD M6), high-roof minivan (Jinbei Haise), and boxy 4x4 (BYD Ti 7).

All coordinates are metres, Z-up, +Y forward.
Every trim strip, shutline, lamp housing, grille, and two-tone applique is projected
directly onto the evaluated (post-Subsurf) Coachwork Surface so zero floating shards,
wavy shutlines, or protruding bars can occur.
"""
from math import exp
from shop import *
from shop import _build_ribbon


# ---------------------------------------------------------------------------
# Shared watertight Coachwork, grounded wheel wells, full arch flares & cabin
# ---------------------------------------------------------------------------

def _soft_min(a, b, k=0.05):
    h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return lerp(b, a, h) - k * h * (1.0 - h)


def _arch_height(y, ys, r, a, squared=False):
    dy = min(abs(y - yc) for yc in ys)
    if dy >= a:
        return r
    sz = sqrt(max(0.0, 1.0 - (dy / a) ** 2))
    if squared:
        # Chiseled trapezoidal 4x4 opening capped below 0.85m (< 0.91m rig limit).
        return r + a * _soft_min(0.95, 1.24 * sz, 0.08)
    return r + a * sz


def _full_arch_flare(surf, s, y, a, r, floor, width=0.036, proud=0.012, sink=0.012,
                     mat='trim', steps=44, squared=False, name='Arch flare'):
    """Contoured round or squared wheel-arch flare extending cleanly down to z=floor+0.008 (zero cut-off gap)."""
    a_mid = a + width * 0.44
    z_bot = floor + 0.008
    leg_x = a_mid * (1.08 if squared else 1.0)
    pts = []
    # Front vertical leg from lower sill edge up to wheel centerline (C1 tangent with upper arc).
    leg_steps = 8
    for k in range(leg_steps):
        t = k / leg_steps
        pts.append((s * 1.4, y + leg_x, lerp(z_bot, r, t)))
    # Upper arch sweep from +Y to -Y.
    for k in range(steps + 1):
        ang = pi * k / steps
        cy = cos(ang)
        sz = sin(ang)
        if squared:
            dy = a_mid * (0.94 * cy + 0.14 * (cy ** 3))
            dz = a_mid * _soft_min(0.96, 1.20 * sz, 0.07)
        else:
            dy = a_mid * cy
            dz = a_mid * sz
        pts.append((s * 1.4, y + dy, r + dz))
    # Rear vertical leg from wheel centerline down to lower sill edge.
    for k in range(1, leg_steps + 1):
        t = k / leg_steps
        pts.append((s * 1.4, y - leg_x, lerp(r, z_bot, t)))
    pn = surf.curve(pts, samples=0, offset=0.0, direction=(-s, 0.0, 0.0), smooth_iters=2, closed=False)
    return _build_ribbon(name, mat, pn, width=width, proud=proud, sink=sink,
                         taper_ends=True, closed=False, profile='blade')


def _rounded_rect_uv(u0, u1, v0, v1, ru, rv, arc_segs=6):
    """Exact analytical rounded-rectangle UV loop (zero Catmull-Rom corner overshoot)."""
    pts = []
    # Bottom edge (left -> right)
    for i in range(4):
        pts.append((lerp(u0 + ru, u1 - ru, i / 4), v0))
    # Bottom-right corner
    for i in range(arc_segs):
        a = -pi * 0.5 + (pi * 0.5) * (i / arc_segs)
        pts.append((u1 - ru + ru * cos(a), v0 + rv + rv * sin(a)))
    # Right edge (bottom -> top)
    for i in range(4):
        pts.append((u1, lerp(v0 + rv, v1 - rv, i / 4)))
    # Top-right corner
    for i in range(arc_segs):
        a = 0.0 + (pi * 0.5) * (i / arc_segs)
        pts.append((u1 - ru + ru * cos(a), v1 - rv + rv * sin(a)))
    # Top edge (right -> left)
    for i in range(4):
        pts.append((lerp(u1 - ru, u0 + ru, i / 4), v1))
    # Top-left corner
    for i in range(arc_segs):
        a = pi * 0.5 + (pi * 0.5) * (i / arc_segs)
        pts.append((u0 + ru + ru * cos(a), v1 - rv + rv * sin(a)))
    # Left edge (top -> bottom)
    for i in range(4):
        pts.append((u0, lerp(v1 - rv, v0 + rv, i / 4)))
    # Bottom-left corner
    for i in range(arc_segs + 1):
        a = pi + (pi * 0.5) * (i / arc_segs)
        pts.append((u0 + ru + ru * cos(a), v0 + rv + rv * sin(a)))
    return pts


def _wheel_well_grounded(s, y, r, a, floor, x_outer, depth=0.33, squared=False, mat='rubber',
                         steps=36, x_fn=None, surf=None):
    """Full U-shaped opaque wheel-well drum radially oversized +32mm behind Coachwork arch & lower legs (0 sky pixels!)."""
    z_lo = max(floor + 0.010, 0.040)
    # Oversize liner drum radially by +32mm behind the solid fender skin so ZERO daylight slit can leak past the cutout!
    a_liner = a + 0.032
    leg_dy = a_liner * (1.08 if squared else 1.0)
    raw_pts = []
    # Front vertical leg from lower sill up to wheel centerline (strictly 32mm ahead of arch cutout, inside solid fender!).
    leg_steps = 6
    for k in range(leg_steps):
        t = k / leg_steps
        raw_pts.append((y + leg_dy, lerp(z_lo, r, t)))
    # Upper arch sweep from +Y to -Y.
    for k in range(steps + 1):
        ang = pi * k / steps
        cy = cos(ang)
        sz = sin(ang)
        if squared:
            dy = a_liner * (0.94 * cy + 0.14 * (cy ** 3))
            dz = a_liner * _soft_min(0.96, 1.22 * sz, 0.08)
        else:
            dy = a_liner * cy
            dz = a_liner * sz
        raw_pts.append((y + dy, max(z_lo, r + dz)))
    # Rear vertical leg from wheel centerline down to lower sill (strictly 32mm aft of arch cutout, inside solid fender!).
    for k in range(1, leg_steps + 1):
        t = k / leg_steps
        raw_pts.append((y - leg_dy, lerp(r, z_lo, t)))

    arc_outer = []
    for py, pz in raw_pts:
        low_tuck = 0.008 * smoothstep(r + a * 0.15, z_lo, pz)
        xk = ((x_fn(py, pz) - 0.012) if x_fn is not None else (x_outer - 0.012)) - low_tuck
        if surf is not None:
            loc, _, ok = surf._project_raw((s * 1.4, py, pz), direction=(-s, 0.0, 0.0))
            if ok:
                # Keep outer rim 11-19mm strictly inboard of evaluated painted skin (ZERO poke-through, ZERO sky slit!).
                xk = min(xk, abs(loc.x) - (0.011 + low_tuck))
        arc_outer.append((s * xk, py, pz))

    n_u = len(arc_outer) - 1
    inner_x = x_outer - depth
    grid('Wheel well', mat, n_u, 2,
         lambda u, v: (lerp(arc_outer[round(u * n_u)][0], s * inner_x, v), *arc_outer[round(u * n_u)][1:]), s < 0)
    grid('Inner arch wall', mat, n_u, 1,
         lambda u, v: (s * inner_x, arc_outer[round(u * n_u)][1], lerp(z_lo, arc_outer[round(u * n_u)][2], v)), s > 0)
    # Recessed lower end caps bridging inner wall to lower sill tuck cleanly behind the U-drum legs.
    guard_outer = x_outer - 0.048
    if surf is not None:
        for sign in SIDES:
            for z_probe in (z_lo + 0.02, r - 0.03):
                loc, _, ok = surf._project_raw((s * 1.4, y + sign * leg_dy, z_probe), direction=(-s, 0.0, 0.0))
                if ok:
                    guard_outer = min(guard_outer, abs(loc.x) - 0.024)
    guard_w = max(0.08, guard_outer - inner_x)
    guard_cx = inner_x + guard_w * 0.5
    guard_h = max(0.06, (r + 0.04) - z_lo)
    for sign in SIDES:
        box(mat, (s * guard_cx, y + sign * (leg_dy + 0.008), z_lo + guard_h * 0.5),
            (guard_w, 0.020, guard_h), 0.005, name='Splash baffle')


def _build_coachwork_shell(rear, nose, ys, r, a, floor, belt_fn, side_fn, deck_fn,
                           end_bulge_fn, mat='paint', across=48, upper=18, lower=6,
                           squared_arch=False, creases=None, warp=None,
                           subsurf=1, weighted_normals=False):
    """Build a single guaranteed-watertight Coachwork control cage (boundary edges ONLY below wheel arches)."""
    sections, rockers = wheel_stations(rear, nose, ys, a)
    skin = Coachwork()

    def station(u):
        return sections[round(u * (len(sections) - 1))]

    def deck_safe(t, y):
        if abs(t) >= 0.999999:
            return side_fn(1 if t > 0 else -1, y, belt_fn(y))
        return deck_fn(t, y)

    skin.patch(across, len(sections) - 1, lambda u, v: deck_safe(2 * u - 1, station(v)))

    def roll(p, t):
        x, y, z = p
        c = 1.0 - cos(t * pi * 0.5)
        return (x * (1.0 - 0.115 * c), y * (1.0 - 0.036 * c), z - 0.046 * sin(t * pi * 0.5))

    for end in SIDES:
        y = nose if end == 1 else rear
        by = belt_fn(y)

        def face_pt(t, z_base):
            if abs(t) >= 0.999999:
                return side_fn(1 if t > 0 else -1, y, z_base)
            v_face = clamp((z_base - floor) / max(0.05, by - floor), 0.0, 1.0)
            x = side_fn(1, y, z_base)[0] * t
            z_top_delta = deck_safe(t, y)[2] - by
            z = z_base + (v_face ** 1.6) * z_top_delta
            edge_mask = smoothstep(1.0, 0.95, abs(t)) * smoothstep(1.0, 0.95, v_face) * smoothstep(0.0, 0.05, v_face)
            dy = end_bulge_fn(end, x, z, t, v_face) * edge_mask
            return (x, y + end * dy, z)

        skin.patch(across, 4, lambda u, v: roll(face_pt(2 * u - 1, floor), v), end < 0)
        skin.patch(across, lower, lambda u, v: face_pt(2 * u - 1, floor + (r - floor) * v), end > 0)
        skin.patch(across, upper, lambda u, v: face_pt(2 * u - 1, r + (by - r) * v), end > 0)

    for s in SIDES:
        def panel(u, v):
            y = station(u)
            z0 = _arch_height(y, ys, r, a, squared=squared_arch)
            return side_fn(s, y, z0 + v * (belt_fn(y) - z0))

        skin.patch(len(sections) - 1, upper, panel, s < 0)
        for y0, y1, n in rockers:
            skin.patch(n, lower, lambda u, v: side_fn(s, y0 + u * (y1 - y0), floor + (r - floor) * v), s < 0)
            skin.patch(n, 4, lambda u, v: roll(side_fn(s, y0 + u * (y1 - y0), floor), v), s > 0)

    if creases:
        for pred, weight in creases:
            skin.crease(pred, weight)
    return skin.finish('Coachwork', mat=mat, subsurf=subsurf, warp=warp, weighted_normals=weighted_normals)


def _cabin_interior(y_dash, seat_ys, half_w, z_floor, z_belt):
    """Dark interior cabin silhouette (leather seats stripped in game packs, adds Cycles glass depth)."""
    box('trim', (0.0, y_dash, z_belt - 0.04), (half_w * 1.56, 0.42, 0.24), .06, name='Dashboard')
    box('trim', (-half_w * 0.40, y_dash - 0.16, z_belt + 0.02), (0.34, 0.12, 0.18), .04, name='Instrument hood')
    box('trim', (0.0, (y_dash + seat_ys[0]) * 0.5, z_floor + 0.24),
        (half_w * 1.52, max(1.6, y_dash - seat_ys[0] + 0.85), 0.30), .04, name='Cabin tub')
    for row_i, sy in enumerate(seat_ys):
        xs = (-half_w * 0.42, half_w * 0.42) if row_i < len(seat_ys) - 1 else (-half_w * 0.44, 0.0, half_w * 0.44)
        for sx in xs:
            box('leather', (sx, sy, z_belt - 0.04), (0.40, 0.16, 0.52), .06, (-.16, 0, 0), 'Seat back')
            box('leather', (sx, sy - 0.06, z_belt + 0.27), (0.21, 0.11, 0.17), .045, (-.10, 0, 0), 'Headrest')


def _rounded_ring(x, lo, hi, rad):
    """Counter-clockwise closed 160-point rounded rectangle ring in XY."""
    pts = []
    for s in SIDES:
        for i in range(32):
            pts.append((s * x, (lo + hi) * 0.5 + s * ((hi - lo) * 0.5 - rad) * (2 * i / 32 - 1)))
        for i in range(10):
            t = pi * i / 20
            pts.append((s * (x - rad + rad * cos(t)), (hi if s > 0 else lo) + s * rad * (sin(t) - 1)))
        for i in range(28):
            pts.append((s * (x - rad) * (1 - 2 * i / 28), hi if s > 0 else lo))
        for i in range(10):
            t = pi * i / 20
            pts.append((-s * (x - rad + rad * sin(t)), (hi if s > 0 else lo) + s * rad * (cos(t) - 1)))
    return pts


def _band(name, mat, rows, start, count):
    return grid(name, mat, count, len(rows) - 1,
                lambda u, v: rows[round(v * (len(rows) - 1))][(start + round(u * count)) % 160])


def _windshield_cowl(surf, ws_surf, panes, mat='rubber', cowl_v=0.068, fwd_depth=0.056):
    """Sculpted closed-manifold matte-rubber wiper cowl bridging hood crown to windscreen glass.

    Computes the exact post-Subsurf intersection between the evaluated Coachwork hood and
    the windscreen glass at every lateral station so the dark cowl & wiper pivots always sit
    cleanly ABOVE the crowned hood (never buried underneath paint, zero open backfaces).
    Returns a dict with helpers (`vf_top`, `pivot_pt`, `glass_pt`) for wiper placement.
    """
    n_rows = len(panes) - 1
    cols = list(range(150, 121, -1))  # 29 columns: -X (driver A-pillar) -> +X (passenger A-pillar)
    n_cols = len(cols)

    def sample_ws(ci, vf):
        f = clamp(vf, 0.0, 1.0) * n_rows
        j0 = min(n_rows - 1, int(f))
        t = f - j0
        p0 = panes[j0][ci]
        p1 = panes[j0 + 1][ci]
        return Vector((lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t), lerp(p0[2], p1[2], t)))

    def hood_hit(x, y, z_ref):
        hp, hn = surf.project((x, y, z_ref + 0.45), direction=(0.0, 0.0, -1.0))
        if hn.z < 0.0:
            hn = -hn
        return hp, hn

    # 1. Exact hood-to-windscreen intersection curve vf_hit[k] at every lateral column.
    vf_hit = []
    for ci in cols:
        lo, hi = 0.0, 0.36
        for _ in range(12):
            mid = 0.5 * (lo + hi)
            pm = sample_ws(ci, mid)
            hp, _ = hood_hit(pm.x, pm.y, pm.z)
            if pm.z < hp.z:
                lo = mid
            else:
                hi = mid
        vf_hit.append(0.5 * (lo + hi))

    # Gentle interior smoothing so the cowl line flows silkily across the crowned hood.
    for _ in range(2):
        sm = vf_hit[:]
        for k in range(1, n_cols - 1):
            sm[k] = 0.25 * vf_hit[k - 1] + 0.50 * vf_hit[k] + 0.25 * vf_hit[k + 1]
        vf_hit = sm

    # 2. Build a 100% closed manifold matte-rubber wiper plenum shroud with subtle molded step.
    ring_n = 8
    verts = []
    xs = []
    vf_tops = []
    piv_pts = []
    for k, ci in enumerate(cols):
        vh = vf_hit[k]
        vt = min(0.45, vh + cowl_v)
        p_inter = sample_ws(ci, vh)
        p_glass_lo = sample_ws(ci, vh + cowl_v * 0.46)
        p_top = sample_ws(ci, vt)

        # Tuck outer ends slightly laterally into the A-pillar edges so zero corner gap exists.
        x_ext = -0.018 if k == 0 else (0.018 if k == n_cols - 1 else 0.0)
        dx_v = Vector((x_ext, 0.0, 0.0))
        p_inter_e = p_inter + dx_v
        p_glass_lo_e = p_glass_lo + dx_v
        p_top_e = p_top + dx_v

        n_ws = ws_surf.closest(p_top, 0.0)[1]
        if n_ws.y * 0.5 + n_ws.z * 0.5 < 0.0:
            n_ws = -n_ws

        p_fwd, n_fwd = hood_hit(p_inter_e.x, p_inter_e.y + fwd_depth, p_inter_e.z)
        p_mid, n_mid = hood_hit(p_inter_e.x, p_inter_e.y + fwd_depth * 0.48, p_inter_e.z)
        n_avg = (n_mid + n_ws).normalized()

        # Closed 8-point cross-section (buried into both hood and glass; crisp raised cowl tray).
        cowl_deck = p_mid + n_mid * 0.0085
        cowl_crest = p_inter_e + n_avg * 0.0115
        ring = [
            p_fwd - n_fwd * 0.014,              # 0 front root buried under hood
            p_fwd + n_fwd * 0.0038,             # 1 crisp front weatherstrip lip on hood
            cowl_deck,                          # 2 exposed matte-rubber wiper plenum tray
            cowl_crest,                         # 3 molded cowl step crest over hood/glass seam
            p_glass_lo_e + n_ws * 0.0072,       # 4 upper cowl ramp hugging glass
            p_top_e + n_ws * 0.0030,            # 5 flush upper rubber wiper seal on glass
            p_top_e - n_ws * 0.014,             # 6 rear root buried behind glass
            p_inter_e - n_avg * 0.016,          # 7 underside anchor
        ]
        verts.extend(ring)
        xs.append(p_inter.x)
        vf_tops.append(vt)
        # Wiper pivot rests squarely on the exposed dark matte-rubber plenum tray above the hood!
        piv_pts.append(cowl_deck.lerp(cowl_crest, 0.62))

    faces = []
    for k in range(n_cols - 1):
        b0 = k * ring_n
        b1 = (k + 1) * ring_n
        for j in range(ring_n):
            j2 = (j + 1) % ring_n
            faces.append((b0 + j, b1 + j, b1 + j2, b0 + j2))
    faces.append(tuple(range(ring_n)))
    faces.append(tuple(reversed(range((n_cols - 1) * ring_n, n_cols * ring_n))))

    # Enforce strictly positive signed volume (zero backface culling in WebGL/Unity!).
    vol6 = 0.0
    for f in faces:
        v0 = verts[f[0]]
        for j in range(1, len(f) - 1):
            vol6 += v0.dot(verts[f[j]].cross(verts[f[j + 1]]))
    if vol6 < 0.0:
        faces = [tuple(reversed(f)) for f in faces]
    mesh('Windscreen cowl', mat, verts, faces, smooth=True)

    # 3. Slim matte-rubber A-pillar windscreen side gaskets strictly above the cowl!
    for end_k, ci in ((0, 150), (n_cols - 1, 122)):
        v0 = vf_hit[end_k]
        g_pts = [sample_ws(ci, lerp(v0, 1.0, i / 14)) for i in range(15)]
        pipe(mat, g_pts, 0.008, 8, 'Windscreen side gasket')

    def _interp_idx(x_val):
        if x_val <= xs[0]:
            return 0, 0, 0.0
        if x_val >= xs[-1]:
            return n_cols - 1, n_cols - 1, 0.0
        for i in range(n_cols - 1):
            if xs[i] <= x_val <= xs[i + 1]:
                denom = max(1e-6, xs[i + 1] - xs[i])
                return i, i + 1, (x_val - xs[i]) / denom
        return n_cols - 1, n_cols - 1, 0.0

    def vf_top_at(x_val):
        i0, i1, t = _interp_idx(x_val)
        return lerp(vf_tops[i0], vf_tops[i1], t)

    def pivot_at(x_val):
        i0, i1, t = _interp_idx(x_val)
        return piv_pts[i0].lerp(piv_pts[i1], t)

    return {'vf_top': vf_top_at, 'pivot_pt': pivot_at}


# ---------------------------------------------------------------------------
# 1. MPV — BYD M6 (Pearl White / Midnight Navy)
# ---------------------------------------------------------------------------

def build_mpv():
    """Sleek streamlined modern Guangzhou compact EV MPV (BYD M6).

    Preserves hard axle raycast invariants: ys=(-1.51, 1.47), r=0.351, outer tyre |x|>0.805,
    L<=5.00m, W<=2.25m, H<1.85m, minZ==0.000, watertight Coachwork boundary z<0.91m.
    """
    rear, cowl, nose = -2.38, 1.30, 2.42
    w, h, floor = 0.915, 1.685, 0.205
    r, a = 0.351, 0.405
    ys = (-1.51, 1.47)
    x_wheel = w - 0.125  # 0.790; outer tyre sidewall = 0.908 > 0.805

    box('rubber', (0.0, 0.0, floor + 0.075), (w * 1.44, 4.08, 0.14), .04, name='Underbody')
    box('trim', (0.0, (rear + nose) * 0.5, 0.54), (w * 1.40, nose - rear - 0.54, 0.54), .08, name='Core')

    for y in ys:
        with axle(y, r):
            for s in SIDES:
                wheel(s * x_wheel, y, r, 0.236, style='luxury')
        for s in SIDES:
            brake_caliper(s, x_wheel, y, r, 0.236, mat='rotor', front=(y > 0))

    # Streamlined BYD M6 beltline: convex aerodynamic bonnet curving smoothly down into a rounded nose!
    def belt(y):
        if y > cowl:
            t = clamp((y - cowl) / (nose - cowl))
            # Smooth convex hood drop from z=0.972 at cowl down to z=0.752 at rounded nose brow.
            return 0.972 - 0.220 * (0.28 * t + 0.72 * (t ** 1.95))
        side_rise = 0.056 * smoothstep(cowl, rear, y)
        rear_kick = 0.044 * (smoothstep(-1.25, rear, y) ** 1.6)
        return 0.972 + side_rise + rear_kick

    def side(s, y, z):
        t_front = smoothstep(1.18, nose, y)
        t_rear = smoothstep(-1.52, rear, y)
        taper = 0.064 * (t_front ** 1.75) + 0.052 * (t_rear ** 1.95)
        q = clamp((z - floor) / max(0.1, belt(y) - floor))
        barrel = 0.018 * sin(pi * q) - 0.036 * ((1.0 - q) ** 4.5) - 0.022 * (q ** 9)
        shoulder = 0.012 * exp(-((z - (belt(y) - 0.095)) / 0.052) ** 2)
        door_span = smoothstep(-1.12, -0.78, y) * smoothstep(1.06, 0.72, y)
        scallop = -0.017 * door_span * exp(-((z - 0.385) / 0.088) ** 2)
        return (s * (w + barrel + shoulder + scallop - taper), y, z)

    def deck(t, y):
        width = side(1, y, belt(y))[0]
        edge_taper = 1.0 - t * t
        if y > cowl - 0.05:
            bonnet_t = smoothstep(cowl - 0.05, nose, y)
            crown = (0.058 * edge_taper + 0.020 * (1.0 - t ** 12)) * (1.0 - 0.42 * (bonnet_t ** 1.5))
            rib = 0.008 * edge_taper * bonnet_t * (1.0 - 0.55 * bonnet_t) * exp(-((abs(t) - 0.60) / 0.13) ** 2)
            return (t * width, y, belt(y) + crown + rib)
        crown = 0.042 * edge_taper + 0.016 * (1.0 - t ** 12)
        return (t * width, y, belt(y) + crown * 0.68)

    def end_bulge(end, x, z, t, v):
        if end > 0:
            # Aerodynamic curved BYD M6 nose prow peaking smoothly around mid-bumper (NOT a vertical cliff!).
            prow = (0.068 * sin(pi * (v ** 0.78)) + 0.028 * exp(-((z - 0.46) / 0.14) ** 2)) * (1.0 - t ** 4)
            chin_tuck = -0.032 * ((1.0 - smoothstep(0.0, 0.28, v)) ** 2) * (1.0 - t ** 6)
            d_bar = sdf_box(x, z, 0.0, 0.672, 0.39, 0.030, 0.010)
            d_low = sdf_trapezoid(x, z, 0.0, 0.308, 0.42, 0.34, 0.072, 0.016)
            indent = cavity(d_bar, 0.012, 0.016) + cavity(d_low, 0.022, 0.018)
            return prow + chin_tuck - indent
        else:
            # Gently crowned rear tailgate + subtle sculpted body-colored recess cove (no plate/text!).
            # Keep upper taillight zone smooth (no narrow cavity rim) so full-width lightbar sits laser-clean!
            crown = (0.036 * sin(pi * (v ** 0.85)) + 0.018 * exp(-((z - 0.48) / 0.18) ** 2)) * (1.0 - t ** 5)
            d_cove = sdf_trapezoid(x, z, 0.0, 0.675, 0.28, 0.32, 0.082, 0.024)
            return crown - cavity(d_cove, 0.015, 0.024)

    def mpv_warp(p):
        x, y, z = p.x, p.y, p.z
        xr = clamp(abs(x) / w, 0.0, 1.0)
        # Front aerodynamic curvature: pull upper hood brow & lower chin back + silky plan-view sweep!
        tf = smoothstep(nose - 0.86, nose, y)
        y -= 0.265 * (xr ** 2.20) * (tf ** 1.32)
        y -= 0.095 * (smoothstep(0.52, 0.78, z) ** 1.7) * (tf ** 1.55)
        y -= 0.055 * (smoothstep(0.38, 0.20, z) ** 1.8) * (tf ** 1.50)
        # Rear aerodynamic rake & subtle lower bumper tuck (eliminates 90-degree vertical guillotine!).
        tr = smoothstep(rear + 0.56, rear, y)
        y += 0.145 * (xr ** 2.85) * (tr ** 1.45)
        y += 0.068 * (smoothstep(0.50, 1.08, z) ** 1.4) * (tr ** 1.4)
        y += 0.046 * (smoothstep(0.36, 0.18, z) ** 1.6) * (tr ** 1.4)
        return Vector((x, y, z))

    skin = _build_coachwork_shell(
        rear, nose, ys, r, a, floor, belt, side, deck, end_bulge,
        mat='paint', across=48, upper=18, lower=6, warp=mpv_warp,
    )
    surf = Surface(skin)

    # Wheel wells projected against evaluated Coachwork so ZERO dark box peeks past front/rear arches!
    for y in ys:
        for s in SIDES:
            _wheel_well_grounded(s, y, r, a, floor, w - 0.012, depth=0.33,
                                 x_fn=lambda yy, zz: side(1, yy, zz)[0], surf=surf)

    # --- FRONT FASCIA (BYD M6 Dragon Face 3.0 — Rounded Nose, Swept Almond LEDs, Boomerang Cheeks!) ---
    # 1. Center satin-silver horizontal nose bar tucked cleanly below the curved hood brow.
    surf.applique(
        'Nose bar recess', 'trim', 28, 6,
        lambda u, v: (lerp(-0.39, 0.39, u), nose + 0.15, lerp(0.642, 0.702, v)),
        proud=0.0055, sink=0.016, bevel=True, direction=(0.0, -1.0, 0.0), recess_interior=0.0025,
    )
    surf.applique(
        'Nose chrome bar', 'metal', 28, 6,
        lambda u, v: (lerp(-0.37, 0.37, u), nose + 0.15, lerp(0.651, 0.692, v)),
        proud=0.0095, sink=0.014, bevel=True, direction=(0.0, -1.0, 0.0),
    )

    # 2. Swept almond wraparound LED headlights wrapping cleanly back into the curved fender (NO beak!).
    for s in SIDES:
        def hl_pt(u, v, s=s):
            # u: 0 (inner nose bar) -> 1 (tapered tip tucked cleanly back onto front fender).
            ang = u * 1.32
            cx = lerp(0.382, 0.895, sin(ang) ** 0.78)
            cy = lerp(2.42, 1.86, u ** 1.40)
            z_bot = 0.634 + 0.044 * u + 0.092 * (u ** 1.85)
            height = (0.072 + 0.042 * sin(pi * (u ** 0.76))) * (1.0 - 0.74 * (u ** 2.4))
            return (s * cx, cy, z_bot + height * v)

        hl = surf.lamp_housing(
            'MPV headlamp', 36, 10, hl_pt,
            housing_mat='trim', bezel_mat='metal', bezel_width=0.0052,
            proud=0.0085, sink=0.020, recess_depth=0.0025, direction=None, aim=(s * 0.24, 0.97, 0.0),
        )
        for pu, pv in ((0.20, 0.56), (0.41, 0.57), (0.62, 0.58)):
            hl.projector(pu, pv, radius=0.023, depth=0.016, offset=0.005, aim=(s * 0.26, 0.96, 0.0), name='MPV LED pod')
        hl.led_blade(
            [(0.045, 0.21), (0.28, 0.18), (0.56, 0.21), (0.78, 0.34), (0.90, 0.54), (0.95, 0.72)],
            width=0.012, proud=0.0125, sink=0.008, mat='lamp', samples=30, taper_ends=True, name='MPV DRL',
        )
        hl.led_blade(
            [(0.04, 0.89), (0.35, 0.90), (0.70, 0.87), (0.94, 0.80)],
            width=0.006, proud=0.0115, sink=0.007, mat='metal', samples=26, taper_ends=True, name='Headlamp brow',
        )

    # 3. Recessed trapezoidal lower front grille (strictly ABOVE z=0.238 so chrome chin lip never z-fights!).
    def lower_grille_pt(u, v):
        hw = lerp(0.410, 0.338, v)
        return (lerp(-hw, hw, u), nose + 0.16, lerp(0.240, 0.376, v))

    surf.intake(
        'Lower grille', 30, 8, lower_grille_pt,
        backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
        h_slats=3, slat_width=0.0085, frame_width=0.009, proud=0.005, sink=0.016,
        direction=(0.0, -1.0, 0.0),
    )
    surf.applique(
        'Radar sensor', 'trim', 8, 6,
        lambda u, v: (lerp(-0.068, 0.068, u), nose + 0.16, lerp(0.258, 0.342, v)),
        proud=0.009, sink=0.010, bevel=True, direction=(0.0, -1.0, 0.0),
    )

    # 4. Authentic BYD M6 recessed dark boomerang air curtain + straight dark bridge from lower grille!
    # (Clean concave sculpted pocket + horizontal lower vent louvers — ZERO mustache curl, ZERO floating rod!)
    for s in SIDES:
        # Clean straight dark-trim horizontal brow extending seamlessly from upper lower-grille corner into cheek.
        brow_pts = [
            (s * 0.342, nose + 0.11, 0.370),
            (s * 0.455, nose + 0.07, 0.373),
            (s * 0.575, nose + 0.02, 0.378),
            (s * 0.690, nose - 0.05, 0.385),
        ]
        surf.trim_strip(brow_pts, width=0.018, proud=0.006, sink=0.012, samples=18,
                        mat='trim', name='Grille cheek bridge', direction=None, taper_ends=True, profile='blade')

        # Solid recessed dark sculpted boomerang/crescent cheek intake pocket with recessed lower louver slats.
        # Outer edge sweeps cleanly from (0.81, z=0.285) up to (0.76, z=0.475); inner edge tapers into the dark bridge.
        def cheek_pocket_pt(u, v, s=s):
            # u: 0 (inner crease at x=0.58) -> 1 (outer swept edge near x=0.80)
            # v: 0 (lower vent base) -> 1 (upper sculpted cheek crest)
            # Smoothly widens from a crisp horizontal wedge at u=0 into a tall angled air curtain at u=1!
            z_lo = lerp(0.365, 0.282, u ** 1.15)
            z_hi = lerp(0.386, 0.478, u ** 1.35)
            z = lerp(z_lo, z_hi, v)
            x_in = lerp(0.575, 0.660, v ** 1.2)
            x_out = lerp(0.808, 0.762, v ** 1.1)
            x = lerp(x_in, x_out, u)
            cy = nose + 0.14 - 0.27 * ((x / w) ** 2.2)
            return (s * x, cy, z)

        surf.applique(
            'Cheek air curtain', 'trim', 20, 12, cheek_pocket_pt,
            proud=0.0055, sink=0.018, bevel=True, direction=None, recess_interior=0.0032,
        )
        # Subtle recessed horizontal louver vanes tucked cleanly inside the lower half of the dark cheek pocket.
        def cheek_vent_pt(u, v, s=s):
            x_in = lerp(0.595, 0.640, v)
            x_out = lerp(0.796, 0.785, v)
            x = lerp(x_in, x_out, u)
            z_lo = lerp(0.360, 0.294, u ** 1.10)
            z_hi = lerp(0.376, 0.382, u)
            z = lerp(z_lo, z_hi, v)
            cy = nose + 0.14 - 0.27 * ((x / w) ** 2.2)
            return (s * x, cy, z)

        surf.intake(
            'Cheek vent louvers', 16, 6, cheek_vent_pt,
            backing_mat='rubber', frame_mat=None, slat_mat='rotor',
            h_slats=2, slat_width=0.0065, frame_width=0.006, proud=0.0065, sink=0.014,
            direction=None,
        )

    # ONE clean, smooth, unbroken flush satin-chrome lower splitter lip (ZERO upward diagonal prongs/whiskers!).
    splitter_pts = [
        (-0.805, nose - 0.17, 0.232),
        (-0.680, nose - 0.06, 0.221),
        (-0.520, nose + 0.03, 0.215),
        (-0.360, nose + 0.08, 0.213),
        (0.000,  nose + 0.10, 0.212),
        (0.360,  nose + 0.08, 0.213),
        (0.520,  nose + 0.03, 0.215),
        (0.680,  nose - 0.06, 0.221),
        (0.805,  nose - 0.17, 0.232),
    ]
    surf.trim_strip(splitter_pts, width=0.014, proud=0.0075, sink=0.010, samples=56,
                    mat='metal', name='Lower chrome splitter', direction=None, taper_ends=True, profile='blade')

    # --- REAR FASCIA (ONE continuous flush wraparound taillight — ZERO floating shards!) ---
    def full_tail_pt(u, v):
        t = 2.0 * u - 1.0
        at = abs(t)
        sign = 1.0 if t >= 0.0 else -1.0
        if at <= 0.74:
            frac = at / 0.74
            x = sign * lerp(0.0, 0.805, frac)
            y = rear - 0.02 + 0.105 * (frac ** 2.5)
            z_mid = 0.986 + 0.018 * (frac ** 1.8)
            half_h = lerp(0.028, 0.044, smoothstep(0.32, 0.95, frac))
        else:
            frac = (at - 0.74) / 0.26
            ang = frac * (pi * 0.5)
            x = sign * lerp(0.805, 0.902, sin(ang) ** 0.75)
            y = lerp(rear + 0.085, rear + 0.33, frac ** 1.15)
            z_mid = lerp(1.004, 1.030, frac)
            half_h = lerp(0.044, 0.017, frac ** 1.35)
        return (x, y, z_mid + half_h * (2.0 * v - 1.0))

    tail_frame = surf.lamp_housing(
        'Full-width taillight', 72, 8, full_tail_pt,
        housing_mat='trim', bezel_mat=None, proud=0.0075, sink=0.018,
        recess_depth=0.0022, direction=None, aim=(0.0, -1.0, 0.0),
    )
    tail_frame.led_blade(
        [(0.04 + 0.92 * i / 48, 0.68) for i in range(49)],
        width=0.013, proud=0.0115, sink=0.008, mat='tail', samples=0, taper_ends=True, name='Rear LED bar',
    )
    for u0, u1 in ((0.05, 0.26), (0.74, 0.95)):
        tail_frame.led_blade(
            [(lerp(u0, u1, i / 16), 0.30) for i in range(17)],
            width=0.014, proud=0.0115, sink=0.008, mat='tail', samples=0, taper_ends=True, name='Rear LED wing',
        )
    tail_frame.led_blade(
        [(lerp(0.18, 0.82, i / 28), 0.46) for i in range(29)],
        width=0.0065, proud=0.011, sink=0.007, mat='metal', samples=0, taper_ends=True, name='Rear chrome accent',
    )

    def rear_val_pt(u, v):
        t = 2.0 * u - 1.0
        x = 0.74 * t
        y = rear - 0.10
        z = lerp(0.195, 0.322 + 0.014 * (t ** 4), v)
        return (x, y, z)

    surf.applique('Rear valance', 'trim', 44, 8, rear_val_pt, proud=0.0075, sink=0.018, bevel=True, direction=(0.0, 1.0, 0.0))
    surf.trim_strip(
        [(0.70 * (2 * i / 36 - 1), rear - 0.10, 0.312) for i in range(37)],
        width=0.011, proud=0.0105, sink=0.008, samples=0, mat='metal', name='Rear valance trim',
        direction=(0.0, 1.0, 0.0), taper_ends=True, profile='blade',
    )
    for s in SIDES:
        surf.applique(
            'Rear reflector', 'tail', 10, 4,
            lambda u, v, s=s: (s * lerp(0.50, 0.66, u), rear - 0.10, lerp(0.245, 0.278, v)),
            proud=0.011, sink=0.010, bevel=True, direction=(0.0, 1.0, 0.0),
        )

    # Front & rear Chinese EV license plates (480x140mm green BEV gradient).
    license_plate((0.0, nose + 0.15, 0.515), (0.0, 1.0, 0.0), size=(0.48, 0.14),
                  surf=surf, proud=0.008, sink=0.016, name='Front license plate')
    license_plate((0.0, rear - 0.10, 0.675), (0.0, -1.0, 0.0), size=(0.48, 0.14),
                  surf=surf, proud=0.008, sink=0.016, name='Rear license plate')

    tail_seam = (
        [(lerp(-0.67, -0.68, i / 12), rear - 0.05, lerp(0.975, 0.37, i / 12)) for i in range(13)]
        + [(lerp(-0.65, 0.65, i / 20), rear - 0.05, 0.355) for i in range(21)]
        + [(lerp(0.68, 0.67, i / 12), rear - 0.05, lerp(0.37, 0.975, i / 12)) for i in range(13)]
    )
    surf.shutline(tail_seam, width=0.0044, proud=0.0020, sink=0.0080, samples=64, direction=(0.0, 1.0, 0.0), name='Tailgate shutline')

    # --- SIDE DETAILS (full-length tapered arch flares + closed connected door outline!) ---
    for s in SIDES:
        for y in ys:
            _full_arch_flare(surf, s, y, a, r, floor, width=0.024, proud=0.0055, sink=0.010, mat='paint', name='Arch lip')

        sill_pts = [(s * 1.2, lerp(-1.05, 1.02, i / 24), 0.244) for i in range(25)]
        surf.trim_strip(sill_pts, width=0.015, proud=0.0062, sink=0.008, samples=0,
                        mat='metal', name='Rocker chrome', direction=(-s, 0.0, 0.0), taper_ends=True, profile='blade')

        # Hood shutline terminates cleanly INSIDE dark windscreen cowl at rear and INSIDE headlamp upper bezel at front!
        hood_pts = [(s * lerp(0.70, 0.61, i / 18), lerp(cowl - 0.02, 2.12, i / 18), 1.35) for i in range(19)]
        surf.shutline(hood_pts, width=0.0040, proud=0.0018, sink=0.0080, samples=28, direction=(0.0, 0.0, -1.0), name='Hood shutline')

        door_handle(surf, s, 0.16, 0.880, style='pull', mat='paint')
        door_handle(surf, s, -0.86, 0.908, style='pull', mat='paint')

    # --- GREENHOUSE, ARCHED ROOF, FLOATING D-PILLAR & INTEGRATED REAR SPOILER ---
    top = 1.600
    front_header = 0.20
    back_header = -2.06
    rad = 0.155

    def gh_frame(v):
        hx = w - 0.058 - 0.138 * (v ** 1.08) + 0.016 * sin(pi * v)
        # Match gentle rear tailgate rake cleanly at v=0 -> y_lo = rear + 0.16!
        y_lo = lerp(rear + 0.16, back_header, v ** 0.92)
        y_hi = lerp(cowl + 0.03, front_header, v ** 0.95)
        return hx, y_lo, y_hi

    def gh_z(y, v):
        z_base = belt(min(cowl, y)) + 0.012
        y_norm = clamp((y - back_header) / (front_header - back_header), 0.0, 1.0)
        z_top = top + 0.044 * sin(pi * (y_norm ** 0.88)) - 0.018 * ((1.0 - y_norm) ** 2.2)
        return lerp(z_base, z_top, v)

    def gh_ring_pts(v, offset=0.0):
        hx, y_lo, y_hi = gh_frame(v)
        pts = []
        for x, y in _rounded_ring(hx + offset, y_lo - offset, y_hi + offset, rad):
            bow = 0.048 * (1.0 - (x / w) ** 2) * smoothstep(0.65, 1.0, (y - y_lo) / max(0.2, y_hi - y_lo))
            pts.append((x, y + bow, gh_z(y, v)))
        return pts

    panes = [gh_ring_pts(j / 16) for j in range(17)]
    ws_obj = bl_obj = None
    for start_idx in (0, 80):
        _band('Side glass', 'glass', panes, start_idx, 32)
        pillar_mat = 'paint' if start_idx == 80 else 'trim'
        _band('Pillar', pillar_mat, panes, start_idx + 32, 10)
        g_ob = _band('Windscreen' if start_idx else 'Backlight', 'glass', panes, start_idx + 42, 28)
        if start_idx:
            ws_obj = g_ob
        else:
            bl_obj = g_ob
        _band('Pillar', pillar_mat, panes, start_idx + 70, 10)

    base_ring = gh_ring_pts(0.0, 0.004)
    tucked = [(x * 0.992, y, z - 0.14) for x, y, z in base_ring]
    belt_ret_ob = _band('Belt return', 'paint', [tucked, gh_ring_pts(0.025, 0.001)], 0, 160)
    # Composite Coachwork + Belt return surface so vertical door seams tuck dead-flush INTO Lower window chrome!
    mpv_door_surf = Surface([skin, belt_ret_ob])
    z_door_bot = 0.278
    for s in SIDES:
        lower_door_seam = [(s * 1.2, lerp(-1.07, 0.94, i / 28), z_door_bot) for i in range(29)]
        mpv_door_surf.shutline(lower_door_seam, width=0.0040, proud=0.0018, sink=0.0080, samples=0,
                               direction=(-s, 0.0, 0.0), name='Lower door sill seam')

        def _mpv_vert_zs(y_top):
            zb = belt(y_top)
            zt = gh_z(y_top, 0.020)
            return ([lerp(z_door_bot, zb - 0.015, i / 14) for i in range(15)]
                    + [lerp(zb - 0.015, zt, i / 8) for i in range(1, 9)])

        f_zs = _mpv_vert_zs(0.94)
        fender_seam = [(s * 1.2, 0.94 + 0.024 * sin(pi * clamp((zz - z_door_bot) / max(0.1, f_zs[-1] - z_door_bot))), zz) for zz in f_zs]
        mpv_door_surf.shutline(fender_seam, width=0.0040, proud=0.0018, sink=0.0080, samples=0,
                               direction=(-s, 0.0, 0.0), name='Front door seam')

        mid_seam = [(s * 1.2, -0.04, zz) for zz in _mpv_vert_zs(-0.04)]
        mpv_door_surf.shutline(mid_seam, width=0.0040, proud=0.0018, sink=0.0080, samples=0,
                               direction=(-s, 0.0, 0.0), name='Mid door seam')

        r_zs = _mpv_vert_zs(-1.34)
        rear_seam = [
            (s * 1.2, lerp(-1.07, -1.34, smoothstep(0.22, 0.94, clamp((zz - z_door_bot) / max(0.1, r_zs[-1] - z_door_bot))) ** 1.15), zz)
            for zz in r_zs
        ]
        mpv_door_surf.shutline(rear_seam, width=0.0040, proud=0.0018, sink=0.0080, samples=0,
                               direction=(-s, 0.0, 0.0), name='Rear door seam')

    # Keep lower glass seal strictly along side glass & rear backlight (never peeking below front A-pillar corners!).
    lo_seal = gh_ring_pts(0.01, 0.002)
    pipe('rubber', lo_seal[:113], 0.010, 10, 'Lower glass seal', closed=False)
    pipe('rubber', gh_ring_pts(0.99, 0.002), 0.010, 10, 'Upper glass seal', closed=True)
    ws_surf = Surface(ws_obj)
    bl_surf = Surface(bl_obj)
    cowl_info = _windshield_cowl(surf, ws_surf, panes, mat='rubber', cowl_v=0.068, fwd_depth=0.058)

    for s in SIDES:
        # Front quarter-window vertical mullion terminates dead-flush under slanted Upper window chrome (ZERO gap, ZERO overhang!).
        def q_mullion(u, v, s=s):
            y_base = 0.72 + 0.038 * (u - 0.5)
            vf_top = clamp((1.33 - rad - y_base - 0.018) / 1.07, 0.28, 0.44)
            vf = v * vf_top
            hx, _, _ = gh_frame(vf)
            yy = y_base - 0.06 * vf
            return (s * (hx + 0.004), yy, gh_z(yy, vf))
        grid('Quarter mullion', 'trim', 4, 10, q_mullion, s < 0)

        for y_bar, bar_w, tilt in ((-0.05, 0.088, 0.06), (-1.18, 0.086, 0.04)):
            def pill_fn(u, v, y_bar=y_bar, bar_w=bar_w, tilt=tilt, s=s):
                hx, y_lo, y_hi = gh_frame(v)
                yy = clamp(y_bar + bar_w * (u - 0.5) - tilt * v, y_lo + 0.10, y_hi - 0.10)
                return (s * (hx + 0.005), yy, gh_z(yy, v))
            grid('Side pillar', 'trim', 4, 16, pill_fn, s < 0)

        def d_sail(u, v, s=s):
            hx, y_lo, _ = gh_frame(v)
            yy = y_lo + 0.12 + lerp(0.28, 0.14, v) * u
            return (s * (hx + 0.005), yy, gh_z(yy, v))
        grid('D-pillar sail', 'trim', 6, 16, d_sail, s < 0)

        lo_chrome = []
        for i in range(36):
            yy = lerp(cowl - 0.24, rear + 0.34, i / 35)
            hx, _, _ = gh_frame(0.02)
            lo_chrome.append((s * (hx + 0.006), yy, gh_z(yy, 0.02) - 0.005))
        pipe('metal', lo_chrome, 0.008, 10, 'Lower window chrome', taper_ends=True, tuck=0.014, tuck_dir=(-s, 0.0, 0.0))

        # Smooth C1-rounded upper window chrome strictly following side-glass opening (zero sharp A-pillar corner step!).
        hi_raw = []
        for i in range(12):
            vf = lerp(0.06, 0.95, i / 11)
            hx, _, y_hi = gh_frame(vf)
            yy = y_hi - 0.155
            hi_raw.append((s * (hx + 0.005), yy, gh_z(yy, vf)))
        hx_top, y_lo_top, y_hi_top = gh_frame(0.985)
        for i in range(1, 26):
            tf = i / 25
            yy = lerp(y_hi_top - 0.18, y_lo_top + 0.18, tf)
            hi_raw.append((s * (hx_top + 0.005), yy, gh_z(yy, 0.985)))
        hi_chrome = catmull_rom(hi_raw, 48, closed=False)
        pipe('metal', hi_chrome, 0.0075, 10, 'Upper window chrome', taper_ends=True, tuck=0.014, tuck_dir=(-s, 0.0, 0.0))

        m_p, _ = surf.project((s * 1.2, 0.76, belt(0.76) - 0.035), direction=(-s, 0.0, 0.0))
        wing_mirror(s, m_p, style='mpv', cap_mat='paint', trim_mat='trim', signal_mat='lamp')

    def roof_z(x, y):
        y_mid = (front_header + back_header) * 0.5
        yn = (y - y_mid) / ((front_header - back_header) * 0.5)
        return h - 0.024 * ((x / w) ** 2) - 0.044 * (yn ** 2)

    def roof_rim(t):
        hx, y_lo, y_hi = gh_frame(1.0)
        inset = 1.0 - cos(pi * 0.5 * t)
        pts = []
        for x, y in _rounded_ring(hx + 0.004 - 0.085 * inset, y_lo - 0.004 + 0.095 * inset,
                                  y_hi + 0.004 - 0.125 * inset, rad):
            bow = 0.048 * (1.0 - (x / w) ** 2) * smoothstep(0.65, 1.0, (y - y_lo) / max(0.2, y_hi - y_lo))
            pts.append((x, y + bow))
        return pts

    roof_rows = []
    top_edge = gh_ring_pts(1.0, 0.002)
    for i in range(13):
        t = i / 12
        rim_xy = roof_rim(t)
        row = []
        for idx, (x, y) in enumerate(rim_xy):
            row.append((x, y, lerp(top_edge[idx][2], roof_z(x, y), sin(pi * 0.5 * t))))
        roof_rows.append(row)
    _band('Roof cant rail', 'paint', roof_rows, 0, 160)

    cap = roof_rows[-1]
    mid_y = (front_header + back_header) * 0.5
    for j in range(1, 11):
        f = 1.0 - j / 11
        roof_rows.append([(x * f, mid_y + (y - mid_y) * f, roof_z(x * f, mid_y + (y - mid_y) * f)) for x, y, _ in cap])
    _band('Roof panel', 'paint', roof_rows[12:], 0, 160)
    centre = (0.0, mid_y, roof_z(0.0, mid_y))
    mesh('Roof cap', 'paint', roof_rows[-1] + [centre], [(i, (i + 1) % 160, 160) for i in range(160)])

    grid('Panoramic sunroof', 'glass', 24, 18,
         lambda u, v: (lerp(-0.56, 0.56, u), lerp(-1.55, 0.04, v),
                       roof_z(lerp(-0.56, 0.56, u), lerp(-1.55, 0.04, v)) + 0.0035))
    roof_rails(-1.86, 0.12, 0.615, roof_z, height=0.030, mat='metal', foot_mat='trim', style='flush')
    shark_fin((0.0, -1.75, roof_z(0.0, -1.75) - 0.004), mat='paint', height=0.054)

    # Flush integrated contoured rear roof spoiler — ALL faces strictly outward-wound (zero backface culling!).
    def spoiler_fn(u, v):
        t = 2.0 * u - 1.0
        x = 0.63 * t * (1.0 - 0.04 * v)
        y = lerp(back_header + 0.08, back_header - 0.17, v) + 0.052 * (t ** 2)
        z = roof_z(x, back_header) - 0.002 - 0.036 * (v ** 1.2) - 0.014 * (t ** 2)
        return (x, y, z)
    def spoiler_bot_fn(u, v):
        p = spoiler_fn(u, v)
        return (p[0], p[1], p[2] - 0.042 * (1.0 - 0.45 * v))
    grid('Rear spoiler top', 'paint', 28, 8, spoiler_fn, flip=True)
    grid('Rear spoiler underside', 'trim', 28, 6, spoiler_bot_fn, flip=False)
    grid('Rear spoiler trailing', 'paint', 28, 2,
         lambda u, v: (spoiler_fn(u, 1.0)[0], spoiler_fn(u, 1.0)[1],
                       lerp(spoiler_fn(u, 1.0)[2], spoiler_bot_fn(u, 1.0)[2], v)), flip=True)
    for side_u in (0.0, 1.0):
        grid('Rear spoiler end', 'paint', 8, 2,
             lambda u, v, su=side_u: (
                 lerp(spoiler_fn(su, u)[0], spoiler_bot_fn(su, u)[0], v),
                 lerp(spoiler_fn(su, u)[1], spoiler_bot_fn(su, u)[1], v),
                 lerp(spoiler_fn(su, u)[2], spoiler_bot_fn(su, u)[2], v),
             ), flip=(side_u == 0.0))
    box('tail', (0.0, back_header - 0.172, roof_z(0.0, back_header) - 0.048), (0.46, 0.014, 0.015), .005, name='HMSL')

    # Low-profile realistic aero-beam wipers resting cleanly above the exposed dark matte-rubber cowl.
    for s in SIDES:
        blade = []
        for i in range(9):
            t = i / 8
            xx = (0.03 + 0.56 * t) if s > 0 else (-0.60 + 0.54 * t)
            vf = cowl_info['vf_top'](xx) + (0.028 + 0.016 * t if s > 0 else 0.030 + 0.018 * t)
            _, _, y_hi = gh_frame(vf)
            bow = 0.048 * (1.0 - (xx / w) ** 2)
            blade.append((xx, y_hi + bow, gh_z(y_hi, vf)))
        piv_x = 0.02 if s > 0 else -0.56
        wiper(blade, cowl_info['pivot_pt'](piv_x), surf=ws_surf, scale=0.98)
    _, y_lo_rw, _ = gh_frame(0.11)
    rw_pts = [(lerp(-0.24, 0.12, i / 8), y_lo_rw, gh_z(y_lo_rw, 0.11)) for i in range(9)]
    wiper(rw_pts, (0.02, gh_frame(0.02)[1] - 0.008, gh_z(gh_frame(0.02)[1], 0.02)), surf=bl_surf, scale=0.78)

    _cabin_interior(y_dash=0.90, seat_ys=(-1.42, -0.45, 0.28), half_w=w - 0.14, z_floor=floor, z_belt=0.95)
    # Opaque dark cabin headliner strictly inside roof dome (prevents backface-culled sky bleed through single-sided roof!).
    box('trim', (0.0, -0.92, 1.592), (1.22, 1.94, 0.024), .010, name='Cabin headliner')


# ---------------------------------------------------------------------------
# 2. MINIVAN — Jinbei Haise High-Roof (Silver-White/Grey & Blue/Grey two-tone)
# ---------------------------------------------------------------------------

def build_minivan():
    """Authentic Guangzhou Jinbei Haise high-roof passenger/commercial minivan.

    Coachwork is built in upper 'paint' so hood, grille surround, and headlamp surrounds
    are pure single-surface paint, while continuous wraparound 'contrast' grey cladding
    eliminates front-corner vertical seam steps, sill notches, and tailgate ridges.
    """
    rear, cowl, nose = -2.36, 1.88, 2.38
    w, h, floor = 0.855, 2.155, 0.225
    r, a = 0.320, 0.372
    ys = (-1.41, 1.39)
    x_wheel = w - 0.112

    box('rubber', (0.0, 0.0, floor + 0.075), (w * 1.42, 4.10, 0.14), .04, name='Underbody')
    box('trim', (0.0, (rear + nose) * 0.5, 0.62), (w * 1.38, nose - rear - 0.44, 0.66), .08, name='Core')

    for y in ys:
        with axle(y, r):
            for s in SIDES:
                wheel(s * x_wheel, y, r, 0.215, style='van')

    def belt(y):
        if y > cowl:
            t = clamp((y - cowl) / (nose - cowl))
            return 1.135 - 0.165 * (0.45 * t + 0.55 * (t ** 1.6))
        front_dip = -0.045 * smoothstep(1.12, 1.65, y) * smoothstep(1.90, 1.72, y)
        return 1.135 + front_dip

    def side(s, y, z):
        t_front = smoothstep(1.82, nose, y)
        t_rear = smoothstep(-1.95, rear, y)
        taper = 0.032 * (t_front ** 2.0) + 0.026 * (t_rear ** 2.0)
        q = clamp((z - floor) / max(0.1, belt(y) - floor))
        barrel = 0.012 * sin(pi * q) - 0.026 * ((1.0 - q) ** 4.5) - 0.012 * (q ** 10)
        crease = 0.006 * exp(-((z - 0.915) / 0.026) ** 2)
        return (s * (w + barrel + crease - taper), y, z)

    def deck(t, y):
        width = side(1, y, belt(y))[0]
        crown = 0.036 * (1.0 - t * t) + 0.014 * (1.0 - t ** 12)
        return (t * width, y, belt(y) + crown)

    def end_bulge(end, x, z, t, v):
        base = (0.022 * sin(pi * v) + 0.018 * exp(-((z - 0.44) / 0.15) ** 2)) * (1.0 - t ** 6)
        if end > 0:
            # Keep bumper ledge strictly below z=0.665 so headlamp lower bezel sits laser-straight!
            d_gr = sdf_trapezoid(x, z, 0.0, 0.822, 0.34, 0.40, 0.112, 0.018)
            d_low = sdf_box(x, z, 0.0, 0.388, 0.46, 0.084, 0.014)
            d_fog = sdf_box(abs(x), z, 0.575, 0.388, 0.056, 0.080, 0.012)
            bumper_ledge = 0.018 * smoothstep(0.665, 0.605, z)
            return base + bumper_ledge - (
                cavity(d_gr, 0.014, 0.018)
                + cavity(d_low, 0.022, 0.016)
                + cavity(d_fog, 0.018, 0.014)
            )
        else:
            bumper_ledge = 0.022 * smoothstep(0.45, 0.38, z)
            return base + bumper_ledge

    def van_warp(p):
        x, y, z = p.x, p.y, p.z
        xr = clamp(abs(x) / w, 0.0, 1.0)
        tf = smoothstep(nose - 0.42, nose, y)
        y -= 0.115 * (xr ** 3.6) * (tf ** 1.5)
        tr = smoothstep(rear + 0.36, rear, y)
        y += 0.085 * (xr ** 3.8) * (tr ** 1.5)
        return Vector((x, y, z))

    skin = _build_coachwork_shell(
        rear, nose, ys, r, a, floor, belt, side, deck, end_bulge,
        mat='paint', across=44, upper=16, lower=6, warp=van_warp,
    )
    surf = Surface(skin)

    # Recessed wheel wells strictly inside evaluated Coachwork & strictly above bottom rocker!
    for y in ys:
        for s in SIDES:
            _wheel_well_grounded(s, y, r, a, floor, w - 0.012, depth=0.31,
                                 x_fn=lambda yy, zz: side(1, yy, zz)[0], surf=surf)

    # --- SEAMLESS WRAPAROUND TWO-TONE LOWER GREY ('contrast') CLADDING ---
    # 1. ONE continuous smooth-corner wraparound front bumper (ZERO white corner streak or vertical seam!).
    def front_bumper_wrap(u, v):
        t = 2.0 * u - 1.0
        at = abs(t)
        sign = 1.0 if t >= 0.0 else -1.0
        if at <= 0.56:
            f = at / 0.56
            x = sign * lerp(0.0, w - 0.18, f)
            y = nose + 0.08 - 0.02 * (f ** 2)
        elif at <= 0.78:
            # Smooth quarter-circle arc hugging the rounded front corner (chords stay strictly outside paint!).
            ang = ((at - 0.56) / 0.22) * (pi * 0.5)
            x = sign * ((w - 0.18) + 0.22 * sin(ang))
            y = (nose - 0.14) + 0.20 * cos(ang)
        else:
            f = (at - 0.78) / 0.22
            x = sign * (w + 0.04)
            y = lerp(nose - 0.14, ys[1] + a + 0.006, f)
        return (x, y, lerp(floor - 0.012, 0.678, v))

    fg_ob, _, _ = surf.applique('Front grey bumper', 'contrast', 72, 12, front_bumper_wrap,
                                proud=0.0028, sink=0.016, bevel=True, direction=None)

    # 2. ONE continuous smooth-corner wraparound rear lower panel + bumper (ZERO corner streak, ZERO ridge!).
    def rear_lower_wrap(u, v):
        t = 2.0 * u - 1.0
        at = abs(t)
        sign = 1.0 if t >= 0.0 else -1.0
        if at <= 0.56:
            f = at / 0.56
            x = sign * lerp(0.0, w - 0.16, f)
            y = rear - 0.06 + 0.015 * (f ** 2)
        elif at <= 0.78:
            ang = ((at - 0.56) / 0.22) * (pi * 0.5)
            x = sign * ((w - 0.16) + 0.20 * sin(ang))
            y = (rear + 0.12) - 0.165 * cos(ang)
        else:
            f = (at - 0.78) / 0.22
            x = sign * (w + 0.04)
            y = lerp(rear + 0.12, ys[0] - a - 0.006, f)
        return (x, y, lerp(floor - 0.012, 0.915, v))

    rg_ob, _, _ = surf.applique('Rear grey lower', 'contrast', 72, 14, rear_lower_wrap,
                                proud=0.0026, sink=0.016, bevel=True, direction=None)

    # 3. Seamless mid-side grey panels (crisp bottom edge, zero scallop Z-shimmer, zero arch overlap ticks!).
    grey_side_obs = []
    for s in SIDES:
        mg_ob, _, _ = surf.applique(
            'Mid side grey', 'contrast', 34, 14,
            lambda u, v, s=s: (s * 1.2, lerp(ys[0] + a + 0.006, ys[1] - a - 0.006, u),
                               lerp(floor - 0.012, 0.915, v)),
            proud=0.0026, sink=0.014, bevel=False, direction=(-s, 0.0, 0.0),
        )
        grey_side_obs.append(mg_ob)
        for yc in ys:
            # Arch bridge sits 0.6mm strictly beneath adjacent panels (proud=0.0020 < 0.0026) under Van arch lip -> ZERO chevron ticks!
            y0, y1 = yc - a - 0.012, yc + a + 0.012
            ag_ob, _, _ = surf.applique(
                'Arch bridge grey', 'contrast', 26, 8,
                lambda u, v, s=s, y0=y0, y1=y1: (
                    s * 1.2, lerp(y0, y1, u),
                    lerp(max(r + 0.012, _arch_height(lerp(y0, y1, u), ys, r, a) + 0.002), 0.915, v),
                ),
                proud=0.0020, sink=0.014, bevel=False, direction=(-s, 0.0, 0.0),
            )
            grey_side_obs.append(ag_ob)

    # Composite exterior surface for crisp, snag-free shutlines across white paint + lower grey cladding!
    ext_surf = Surface([skin, fg_ob, rg_ob, *grey_side_obs])

    # --- FRONT FASCIA (Jinbei Haise 3-bar chrome grille, bright large multi-reflectors, bumper fogs) ---
    def gr_pt(u, v):
        hw = lerp(0.355, 0.415, v)
        return (lerp(-hw, hw, u), nose + 0.14, lerp(0.708, 0.938, v))

    surf.intake(
        'Haise grille', 28, 10, gr_pt,
        backing_mat='trim', frame_mat='metal', slat_mat='metal',
        h_slats=3, slat_width=0.016, frame_width=0.017, proud=0.0075, sink=0.018,
        direction=(0.0, -1.0, 0.0),
    )

    # Laser-straight flush rectangular multi-reflector headlamps with larger bright chrome reflector bowls!
    for s in SIDES:
        def hl_van(u, v, s=s):
            cx = lerp(0.425, 0.835, u ** 0.88)
            cy = lerp(nose + 0.08, nose - 0.13, u ** 2.4)
            z_bot = lerp(0.710, 0.722, u)
            z_top = lerp(0.936, 0.944, u)
            return (s * cx, cy, lerp(z_bot, z_top, v))

        hl = surf.lamp_housing(
            'Haise headlamp', 26, 10, hl_van,
            housing_mat='trim', bezel_mat='metal', bezel_width=0.0075,
            proud=0.008, sink=0.018, recess_depth=0.0025, direction=None, aim=(s * 0.14, 0.98, 0.0),
        )
        # Large bright Jinbei Haise chrome reflector bowls (matching 14042QPI5.jpg!).
        hl.projector(0.28, 0.55, radius=0.060, depth=0.018, offset=0.0055,
                     barrel_mat='metal', optic_mat='metal', led_mat='lamp', aim=(0, 1, 0), name='Low beam')
        hl.projector(0.65, 0.58, radius=0.050, depth=0.016, offset=0.0055,
                     barrel_mat='metal', optic_mat='metal', led_mat='lamp', aim=(s * 0.18, 0.98, 0), name='High beam')
        hl.led_blade([(0.56, 0.21), (0.91, 0.24)], width=0.028, proud=0.011, sink=0.008,
                     mat='amber', samples=10, taper_ends=False, profile='flat', name='Turn lamp')
        hl.led_blade([(0.05, 0.90), (0.93, 0.90)], width=0.011, proud=0.011, sink=0.007,
                     mat='metal', samples=16, taper_ends=False, profile='blade', name='Lamp chrome')

    # Lower bumper intake & recessed vertical fog lamps.
    surf.intake(
        'Van lower intake', 30, 8,
        lambda u, v: (lerp(-0.465, 0.465, u), nose + 0.15, lerp(0.302, 0.474, v)),
        backing_mat='rubber', frame_mat='trim', slat_mat='contrast',
        h_slats=1, v_slats=2, slat_width=0.017, frame_width=0.010, proud=0.009, sink=0.016,
        direction=(0.0, -1.0, 0.0),
    )
    for s in SIDES:
        fg = surf.lamp_housing(
            'Van fog lamp', 10, 10,
            lambda u, v, s=s: (s * lerp(0.525, 0.630, u), nose + 0.15, lerp(0.305, 0.470, v)),
            housing_mat='trim', bezel_mat='metal', bezel_width=0.006,
            proud=0.009, sink=0.016, recess_depth=0.0025, direction=(0.0, -1.0, 0.0), aim=(0, 1, 0),
        )
        fg.projector(0.50, 0.52, radius=0.030, depth=0.014, offset=0.006, aim=(0, 1, 0), name='Fog optic')

    # --- REAR FASCIA (Flush vertical multi-chamber taillights tucked cleanly INSIDE rear corners!) ---
    for s in SIDES:
        def tl_van(u, v, s=s):
            cx = lerp(0.665, 0.822, u ** 0.85)
            cy = lerp(rear - 0.04, rear + 0.11, u ** 2.2)
            z = lerp(0.585, 0.965, v)
            return (s * cx, cy, z)

        tl = surf.lamp_housing(
            'Haise taillight', 16, 16, tl_van,
            housing_mat='trim', bezel_mat='rotor', bezel_width=0.006,
            proud=0.009, sink=0.018, recess_depth=0.0025, direction=None, aim=(s * 0.2, -0.98, 0),
        )
        tl.led_blade([(0.50, 0.64), (0.50, 0.91)], width=0.072, proud=0.012, sink=0.008,
                     mat='tail', samples=10, taper_ends=False, profile='flat', name='Brake chamber')
        tl.led_blade([(0.50, 0.39), (0.50, 0.57)], width=0.070, proud=0.012, sink=0.008,
                     mat='amber', samples=8, taper_ends=False, profile='flat', name='Blinker chamber')
        tl.led_blade([(0.50, 0.21), (0.50, 0.34)], width=0.068, proud=0.012, sink=0.008,
                     mat='lamp', samples=6, taper_ends=False, profile='flat', name='Reverse chamber')
        tl.led_blade([(0.50, 0.08), (0.50, 0.18)], width=0.068, proud=0.012, sink=0.008,
                     mat='tail', samples=6, taper_ends=False, profile='flat', name='Lower tail lens')

        surf.applique(
            'Rear bumper reflector', 'tail', 10, 4,
            lambda u, v, s=s: (s * lerp(0.55, 0.71, u), rear - 0.08, lerp(0.285, 0.320, v)),
            proud=0.0085, sink=0.012, bevel=True, direction=(0.0, 1.0, 0.0),
        )

    # Front & rear Chinese Gas/ICE license plates (440x140mm royal blue — matching 14042QPI5.jpg!).
    license_plate((0.0, nose + 0.15, 0.555), (0.0, 1.0, 0.0), size=(0.44, 0.14),
                  surf=surf, proud=0.012, sink=0.016, name='Front license plate')
    license_plate((0.0, rear - 0.10, 0.665), (0.0, -1.0, 0.0), size=(0.44, 0.14),
                  surf=surf, proud=0.010, sink=0.016, name='Rear license plate')

    surf.applique(
        'Rear step pad', 'rubber', 24, 5,
        lambda u, v: (lerp(-0.52, 0.52, u), rear - 0.08, lerp(0.415, 0.465, v)),
        proud=0.0085, sink=0.010, bevel=True, direction=(0.0, 1.0, 0.0),
    )
    box('trim', (0.0, rear - 0.028, 0.87), (0.18, 0.032, 0.038), .010, name='Hatch handle')
    # Tailgate seam extends cleanly UP into rear backlight gasket (z=1.148) over composite white+grey surface!
    rear_seam = (
        [(lerp(-0.63, -0.63, i / 14), rear - 0.08, lerp(1.148, 0.47, i / 14)) for i in range(15)]
        + [(lerp(-0.61, 0.61, i / 18), rear - 0.08, 0.465) for i in range(19)]
        + [(lerp(0.63, 0.63, i / 14), rear - 0.08, lerp(0.47, 1.148, i / 14)) for i in range(15)]
    )
    ext_surf.shutline(rear_seam, width=0.0044, proud=0.0022, sink=0.0085, samples=60, direction=(0.0, 1.0, 0.0), name='Tailgate seam')

    # --- SIDE DETAILS (full arch flares, crisp two-tone bead, connected door seams over composite surface!) ---
    for s in SIDES:
        for y in ys:
            _full_arch_flare(surf, s, y, a, r, floor, width=0.032, proud=0.0075, sink=0.012, mat='contrast', name='Van arch lip')

        split_pts = [(s * 1.2, lerp(rear + 0.08, 1.78, i / 32), 0.915) for i in range(33)]
        ext_surf.trim_strip(split_pts, width=0.009, proud=0.0032, sink=0.006, samples=0,
                            mat='trim', name='Two-tone bead', direction=(-s, 0.0, 0.0), taper_ends=True, profile='blade')

        # Crisp sliding track cleanly tucked between rear sliding door seam (y=-0.94) and rear quarter!
        ext_surf.sliding_track([(s * 1.2, lerp(-2.14, -0.94, i / 20), 0.878) for i in range(21)],
                               width=0.015, proud=0.0028, sink=0.008, samples=0, direction=(-s, 0.0, 0.0))

        # Subtle lower coach stripe clearly separated below the sliding track (zero line overlap!).
        pts_st = [(s * 1.2, lerp(-2.10, 1.66, i / 32), 0.836 + 0.020 * sin(pi * i / 32)) for i in range(33)]
        ext_surf.trim_strip(pts_st, width=0.014, proud=0.0026, sink=0.006, samples=0,
                            mat='metal', name='Coach stripe', direction=(-s, 0.0, 0.0), taper_ends=True, profile='flat')

        door_handle(ext_surf, s, 0.72, 0.975, style='pull', mat='trim')
        door_handle(ext_surf, s, 0.38, 0.975, style='pull', mat='trim')

        # Proper Jinbei Haise upright rectangular van mirror projected strictly below belt(1.56)=1.094 (W ≈ 2.08m!).
        m_base, _ = surf.project((s * 1.2, 1.56, 1.035), direction=(-s, 0.0, 0.0))
        m_head = Vector((m_base.x + s * 0.135, m_base.y - 0.030, m_base.z + 0.178))
        pipe('trim', [m_base - Vector((s * 0.025, 0, 0.005)),
                      m_base + Vector((s * 0.075, -0.015, 0.035)),
                      m_head - Vector((s * 0.010, 0, 0.060))], 0.016, 10, 'Van mirror lower arm')
        # Upper arm tucks cleanly into the solid painted A-pillar corner (y=1.70, z=1.225).
        pipe('trim', [Vector((s * 0.785, 1.70, 1.225)),
                      Vector((m_base.x + s * 0.075, m_base.y + 0.010, 1.225)),
                      m_head + Vector((-s * 0.010, 0, 0.042))], 0.013, 8, 'Van mirror upper arm')
        box('trim', m_head, (0.118, 0.084, 0.178), 0.032, name='Van mirror housing')
        box('metal', m_head + Vector((0, -0.041, 0.0)), (0.096, 0.010, 0.148), 0.005, name='Van mirror glass')

    # --- GREENHOUSE & SMOOTHLY INTEGRATED HIGH ROOF ---
    win_top = 1.785
    front_win_top = 1.26
    back_win_top = -2.24
    rad = 0.135

    def van_gh_frame(v):
        hx = w - 0.030 - 0.072 * v + 0.008 * sin(pi * v)
        y_lo = lerp(rear + 0.06, back_win_top, v)
        y_hi = lerp(cowl + 0.04, front_win_top, v)
        return hx, y_lo, y_hi

    def van_gh_z(y, v):
        return lerp(belt(min(cowl, y)) + 0.006, win_top, v)

    def van_ring(v, offset=0.0):
        hx, y_lo, y_hi = van_gh_frame(v)
        pts = []
        for x, y in _rounded_ring(hx + offset, y_lo - offset, y_hi + offset, rad):
            bow = 0.032 * (1.0 - (x / w) ** 2) * smoothstep(0.75, 1.0, (y - y_lo) / max(0.2, y_hi - y_lo))
            pts.append((x, y + bow, van_gh_z(y, v)))
        return pts

    panes = [van_ring(j / 16) for j in range(17)]
    van_ws_obj = None
    for start_idx in (0, 80):
        _band('Van side glass', 'glass', panes, start_idx, 32)
        _band('Van corner pillar', 'paint', panes, start_idx + 32, 10)
        g_ob = _band('Van windscreen' if start_idx else 'Van backlight', 'glass', panes, start_idx + 42, 28)
        if start_idx:
            van_ws_obj = g_ob
        _band('Van corner pillar', 'paint', panes, start_idx + 70, 10)

    base_ring = van_ring(0.0, 0.004)
    van_belt_ret = _band('Van belt return', 'paint', [[(x * 0.992, y, z - 0.14) for x, y, z in base_ring], van_ring(0.024, 0.001)], 0, 160)
    van_ws_surf = Surface(van_ws_obj)
    van_cowl = _windshield_cowl(surf, van_ws_surf, panes, mat='rubber', cowl_v=0.062, fwd_depth=0.046)

    van_pil_obs = []
    van_hdr_obs = []
    for s in SIDES:
        for y_pil, pw in ((0.56, 0.135), (-0.72, 0.125), (-2.07, 0.28)):
            def van_pil(u, v, y_pil=y_pil, pw=pw, s=s):
                hx, y_lo, y_hi = van_gh_frame(v)
                yy = clamp(y_pil + pw * (u - 0.5), y_lo + 0.02, y_hi - 0.04)
                return (s * (hx + 0.006), yy, van_gh_z(yy, v))
            van_pil_obs.append(grid('Van pillar', 'paint', 4, 14, van_pil, s < 0))

        # Sliding window mullions strictly bounded INSIDE glass opening [0.068..0.928] (ZERO overshooting needles!).
        for y_mul in (-0.08, -1.36):
            pipe('trim', [(s * (van_gh_frame(lerp(0.068, 0.928, i / 14))[0] + 0.004), y_mul,
                           van_gh_z(y_mul, lerp(0.068, 0.928, i / 14))) for i in range(15)],
                 0.006, 8, 'Sliding mullion', tuck=0.006, tuck_dir=(-s, 0.0, 0.0))

        for v_end, z_off in ((0.0, 0.042), (1.0, -0.046)):
            hx, y_lo, y_hi = van_gh_frame(v_end)
            y_a, y_b = y_lo + 0.12, y_hi - 0.12
            van_hdr_obs.append(grid('Van window header', 'paint', 28, 3,
                 lambda u, t, s=s, hx=hx, y_a=y_a, y_b=y_b, v_end=v_end, z_off=z_off: (
                     s * (hx + 0.005), lerp(y_a, y_b, u), van_gh_z(lerp(y_a, y_b, u), v_end) + z_off * t
                 ), (s < 0) if v_end == 0.0 else (s > 0)))

    # Connected van door shutlines projected over composite Coachwork + cladding + beltline + B-pillar (ZERO top or sill gaps!).
    van_door_surf = Surface([skin, van_belt_ret, *van_pil_obs, *van_hdr_obs, fg_ob, rg_ob, *grey_side_obs])
    z_van_sill = 0.275
    for s in SIDES:
        van_lower_seam = [(s * 1.2, lerp(ys[0] + a + 0.006, ys[1] - a - 0.006, i / 28), z_van_sill) for i in range(29)]
        van_door_surf.shutline(van_lower_seam, width=0.0044, proud=0.0024, sink=0.0085, samples=0,
                               direction=(-s, 0.0, 0.0), name='Van lower sill seam')

        front_van_seam = (
            [(s * 1.2, 1.78, lerp(0.678, belt(1.78) - 0.010, i / 12)) for i in range(13)]
            + [(s * 1.2, 1.78, lerp(belt(1.78) - 0.010, van_gh_z(1.78, 0.068), i / 6)) for i in range(1, 7)]
        )
        van_door_surf.shutline(front_van_seam, width=0.0044, proud=0.0024, sink=0.0085, samples=0,
                               direction=(-s, 0.0, 0.0), name='Van front door seam')

        # B-pillar cab/sliding door seam extends cleanly up the painted B-pillar right into the roof drip rail!
        b_seam = (
            [(s * 1.2, 0.56, lerp(z_van_sill, belt(0.56) - 0.010, i / 14)) for i in range(15)]
            + [(s * 1.2, 0.56, lerp(belt(0.56) - 0.010, win_top - 0.004, i / 14)) for i in range(1, 15)]
        )
        van_door_surf.shutline(b_seam, width=0.0044, proud=0.0024, sink=0.0085, samples=0,
                               direction=(-s, 0.0, 0.0), name='Van door seam')

        # Rear sliding door seam tucks dead-flush INTO Side window gasket bottom edge!
        r_seam = (
            [(s * 1.2, -0.94, lerp(z_van_sill, belt(-0.94) - 0.010, i / 14)) for i in range(15)]
            + [(s * 1.2, -0.94, lerp(belt(-0.94) - 0.010, van_gh_z(-0.94, 0.068), i / 6)) for i in range(1, 7)]
        )
        van_door_surf.shutline(r_seam, width=0.0044, proud=0.0024, sink=0.0085, samples=0,
                               direction=(-s, 0.0, 0.0), name='Van door seam')

    for s in SIDES:

        for y_back, y_fwd in ((-1.94, -0.79), (-0.65, 0.49)):
            loop = []
            v_lo, v_hi = 0.068, 0.928
            for k in range(12):
                yy = lerp(y_back, y_fwd, k / 12)
                loop.append((s * (van_gh_frame(v_lo)[0] + 0.007), yy, van_gh_z(yy, v_lo)))
            for k in range(8):
                vf = lerp(v_lo, v_hi, k / 8)
                loop.append((s * (van_gh_frame(vf)[0] + 0.007), y_fwd, van_gh_z(y_fwd, vf)))
            for k in range(12):
                yy = lerp(y_fwd, y_back, k / 12)
                loop.append((s * (van_gh_frame(v_hi)[0] + 0.007), yy, van_gh_z(yy, v_hi)))
            for k in range(8):
                vf = lerp(v_hi, v_lo, k / 8)
                loop.append((s * (van_gh_frame(vf)[0] + 0.007), y_back, van_gh_z(y_back, vf)))
            pipe('rubber', loop, 0.0085, 8, 'Side window gasket', closed=True)

        cab_loop = []
        v_lo, v_hi = 0.068, 0.928
        y_a_lo = van_gh_frame(v_lo)[2] - 0.14
        y_a_hi = van_gh_frame(v_hi)[2] - 0.14
        for k in range(10):
            yy = lerp(0.63, y_a_lo, k / 10)
            cab_loop.append((s * (van_gh_frame(v_lo)[0] + 0.007), yy, van_gh_z(yy, v_lo)))
        for k in range(10):
            vf = lerp(v_lo, v_hi, k / 10)
            yy = van_gh_frame(vf)[2] - 0.14
            cab_loop.append((s * (van_gh_frame(vf)[0] + 0.007), yy, van_gh_z(yy, vf)))
        for k in range(8):
            yy = lerp(y_a_hi, 0.63, k / 8)
            cab_loop.append((s * (van_gh_frame(v_hi)[0] + 0.007), yy, van_gh_z(yy, v_hi)))
        for k in range(8):
            vf = lerp(v_hi, v_lo, k / 8)
            cab_loop.append((s * (van_gh_frame(vf)[0] + 0.007), 0.63, van_gh_z(0.63, vf)))
        pipe('rubber', cab_loop, 0.0085, 8, 'Cab window gasket', closed=True)

    for idx_start in (42, 122):
        pipe('rubber', panes[-1][idx_start:idx_start + 29], 0.010, 8, 'Glass top gasket')
    pipe('rubber', panes[0][42:42 + 29], 0.010, 8, 'Glass bottom gasket')

    def van_roof_z(x, y):
        y_mid = (front_win_top + back_win_top) * 0.5
        yn = (y - y_mid) / ((front_win_top - back_win_top) * 0.5)
        return h - 0.022 * ((x / w) ** 2) - 0.018 * (yn ** 2)

    hx_top, y_lo_top, y_hi_top = van_gh_frame(1.0)
    # Body-colored painted roof drip molding (matching 14042QPI5.jpg — eliminates harsh black bar over white paint!).
    pipe('paint', van_ring(1.0, 0.002), 0.005, 8, 'Rain gutter', closed=True)

    roof_rows = []
    for i in range(17):
        t = i / 16
        s_lat = smoothstep(0.0, 1.0, t)
        s_z = sin(pi * 0.5 * t) ** 0.78
        x_cur = lerp(hx_top + 0.002, hx_top - 0.135, s_lat ** 1.15)
        y_lo_cur = lerp(y_lo_top, y_lo_top + 0.14, s_lat ** 1.2)
        y_hi_cur = lerp(y_hi_top, y_hi_top - 0.44, s_lat ** 1.05)
        row = []
        for x, y in _rounded_ring(x_cur, y_lo_cur, y_hi_cur, rad * lerp(1.0, 0.85, s_lat)):
            bow = 0.032 * (1.0 - (x / w) ** 2) * smoothstep(0.75, 1.0, (y - y_lo_cur) / max(0.2, y_hi_cur - y_lo_cur))
            yy = y + bow
            row.append((x, yy, lerp(win_top, van_roof_z(x, yy), s_z)))
        roof_rows.append(row)
    _band('High roof rise', 'paint', roof_rows, 0, 160)

    cap = roof_rows[-1]
    mid_y = (y_hi_top - 0.44 + y_lo_top + 0.14) * 0.5
    for j in range(1, 11):
        f = 1.0 - j / 11
        roof_rows.append([(x * f, mid_y + (y - mid_y) * f, van_roof_z(x * f, mid_y + (y - mid_y) * f)) for x, y, _ in cap])
    _band('High roof crown', 'paint', roof_rows[16:], 0, 160)
    centre = (0.0, mid_y, van_roof_z(0.0, mid_y))
    mesh('High roof cap', 'paint', roof_rows[-1] + [centre], [(i, (i + 1) % 160, 160) for i in range(160)])

    for i in range(-3, 4):
        rx = i * 0.145
        pipe('paint', [(rx, lerp(-1.85, 0.58, k / 20), van_roof_z(rx, lerp(-1.85, 0.58, k / 20)) - 0.005)
                       for k in range(21)], 0.014, 8, 'Roof rib')

    box('tail', (0.0, back_win_top - 0.008, win_top + 0.045), (0.34, 0.018, 0.022), .006, name='Van HMSL')

    for s in SIDES:
        blade = []
        for i in range(9):
            t = i / 8
            xx = (0.04 + 0.52 * t) if s > 0 else (-0.56 + 0.50 * t)
            vf = van_cowl['vf_top'](xx) + (0.026 + 0.016 * t if s > 0 else 0.028 + 0.016 * t)
            _, _, y_hi = van_gh_frame(vf)
            bow = 0.032 * (1.0 - (xx / w) ** 2)
            blade.append((xx, y_hi + bow, van_gh_z(y_hi, vf)))
        piv_x = 0.02 if s > 0 else -0.52
        wiper(blade, van_cowl['pivot_pt'](piv_x), surf=van_ws_surf, scale=0.96)

    _cabin_interior(y_dash=1.62, seat_ys=(-1.55, -0.62, 0.35, 1.05), half_w=w - 0.13, z_floor=floor, z_belt=1.08)
    # Opaque dark cabin headliner strictly inside high-roof dome (prevents backface-culled sky bleed through single-sided roof!).
    box('trim', (0.0, -0.52, 1.84), (1.36, 3.16, 0.036), .012, name='Cabin headliner')


# ---------------------------------------------------------------------------
# 3. OFFROAD 4x4 — BYD Fangchengbao Ti 7 / 钛7 (Sand / Olive Green)
# ---------------------------------------------------------------------------

def build_offroad():
    """Chiseled modern boxy 4x4 SUV (BYD Fangchengbao Ti 7).

    Crisp flat bonnet with raised side shoulders, laser-straight twin-tier horizontal LED
    headlights, rugged matte-black + chamfered satin-silver H-frame bumper with flush
    recessed cheek bezels, full-length squared wheel-arch flares, analytical crisp dual-ring
    vertical rear LEDs, flush boxy roofline, and square tailgate gear pack.
    """
    rear, cowl, nose = -2.26, 0.98, 2.40
    w, h, floor = 0.955, 1.870, 0.275
    r, a = 0.404, 0.452  # squared arch capped at 0.834m (< 0.91m rig limit!)
    ys = (-1.47, 1.45)
    x_wheel = w - 0.128  # 0.827

    box('rubber', (0.0, 0.0, floor + 0.085), (w * 1.44, 3.96, 0.16), .04, name='Skid chassis')
    box('trim', (0.0, (rear + nose) * 0.5, 0.68), (w * 1.42, nose - rear - 0.46, 0.70), .08, name='Core')

    for y in ys:
        with axle(y, r):
            for s in SIDES:
                wheel(s * x_wheel, y, r, 0.260, style='offroad')
                for k in range(36):
                    ang = tau * k / 36
                    box('rubber',
                        (s * x_wheel, y + (r - 0.015) * cos(ang), r + (r - 0.015) * sin(ang)),
                        (0.250, 0.022, 0.028), 0, (ang, 0, 0), 'AT tread')
        for s in SIDES:
            brake_caliper(s, x_wheel, y, r, 0.260, mat='rotor', front=(y > 0))

    def belt(y):
        if y > cowl:
            t = clamp((y - cowl) / (nose - cowl))
            return 1.158 - 0.034 * (t ** 1.35)
        return 1.158

    def side(s, y, z):
        t_front = smoothstep(2.05, nose, y)
        t_rear = smoothstep(-1.95, rear, y)
        taper = 0.024 * (t_front ** 2.2) + 0.022 * (t_rear ** 2.2)
        q = clamp((z - floor) / max(0.1, belt(y) - floor))
        slab = 0.008 * sin(pi * q) - 0.034 * ((1.0 - q) ** 5.5) - 0.014 * (q ** 12)
        haunch = 0.012 * (
            exp(-((y - ys[1]) / 0.44) ** 2) + exp(-((y - ys[0]) / 0.44) ** 2)
        ) * smoothstep(0.62, 0.94, z) * smoothstep(1.16, 1.02, z)
        shelf = 0.008 * exp(-((z - 1.065) / 0.035) ** 2)
        return (s * (w + slab + haunch + shelf - taper), y, z)

    def deck(t, y):
        width = side(1, y, belt(y))[0]
        edge_taper = 1.0 - t * t
        if y > cowl - 0.04:
            bonnet_t = smoothstep(cowl - 0.04, cowl + 0.22, y) * smoothstep(nose, nose - 0.14, y)
            base_crown = 0.026 * (1.0 - t ** 8)
            shoulders = 0.024 * edge_taper * bonnet_t * exp(-((abs(t) - 0.72) / 0.14) ** 2)
            center_dish = -0.008 * edge_taper * bonnet_t * exp(-(t / 0.36) ** 2)
            return (t * width, y, belt(y) + base_crown + shoulders + center_dish)
        return (t * width, y, belt(y) + 0.020 * (1.0 - t ** 8))

    def end_bulge(end, x, z, t, v):
        base = 0.014 * sin(pi * v) * (1.0 - t ** 8)
        if end > 0:
            # Clean painted bridge between upper mask and lower bumper (removed isolated mid-slot!).
            d_band = sdf_box(x, z, 0.0, 0.985, 0.86, 0.102, 0.020)
            d_low = sdf_box(x, z, 0.0, 0.520, 0.38, 0.150, 0.016)
            bumper_step = 0.034 * smoothstep(0.76, 0.71, z) * smoothstep(0.27, 0.34, z)
            return base + bumper_step - (
                cavity(d_band, 0.010, 0.024)
                + cavity(d_low, 0.024, 0.016)
            )
        else:
            bumper_step = 0.038 * smoothstep(0.55, 0.50, z)
            return base + bumper_step

    def offroad_warp(p):
        x, y, z = p.x, p.y, p.z
        xr = clamp(abs(x) / w, 0.0, 1.0)
        tf = smoothstep(nose - 0.34, nose, y)
        y -= 0.072 * (xr ** 4.4) * (tf ** 1.55)
        tr = smoothstep(rear + 0.30, rear, y)
        y += 0.064 * (xr ** 4.6) * (tr ** 1.55)
        return Vector((x, y, z))

    creases = [
        (lambda m: abs(m.z - 1.13) < 0.05 and m.y < nose - 0.1, 0.55),
        (lambda m: m.y > nose - 0.06 and abs(m.z - 0.74) < 0.04, 0.60),
    ]
    skin = _build_coachwork_shell(
        rear, nose, ys, r, a, floor, belt, side, deck, end_bulge,
        mat='paint', across=46, upper=16, lower=6, squared_arch=True,
        creases=creases, warp=offroad_warp,
    )
    surf = Surface(skin)

    # Recessed squared wheel wells strictly inside evaluated Coachwork (ZERO protruding dark box!).
    for y in ys:
        for s in SIDES:
            _wheel_well_grounded(s, y, r, a, floor, w - 0.010, depth=0.35, squared=True,
                                 x_fn=lambda yy, zz: side(1, yy, zz)[0], surf=surf)

    # --- FRONT FASCIA (BYD Ti 7 — Laser-Straight Twin-Tier LEDs + Split Silver/Black Bumper!) ---
    surf.applique(
        'Ti7 nose mask', 'trim', 28, 8,
        lambda u, v: (lerp(-0.47, 0.47, u), nose + 0.12, lerp(0.896, 1.072, v)),
        proud=0.006, sink=0.018, bevel=True, direction=(0.0, -1.0, 0.0), recess_interior=0.0025,
    )
    for zv in (0.916, 1.052):
        surf.trim_strip([(lerp(-0.43, 0.43, i / 18), nose + 0.10, zv) for i in range(19)],
                        width=0.010, proud=0.0095, sink=0.008, samples=0,
                        mat='rotor', name='Grille accent', direction=(0.0, -1.0, 0.0), taper_ends=False, profile='blade')
    surf.trim_strip([(lerp(-0.38, 0.38, i / 16), nose + 0.10, 0.984) for i in range(17)],
                    width=0.009, proud=0.009, sink=0.006, samples=0,
                    mat='rotor', name='Center grille bar', direction=(0.0, -1.0, 0.0), taper_ends=True, profile='flat')

    for s in SIDES:
        def hl_ti7(u, v, s=s):
            ang = smoothstep(0.62, 1.0, u) * (pi * 0.5)
            cx = lerp(0.475, 0.855, min(1.0, u / 0.68)) + 0.092 * sin(ang)
            cy = (nose + 0.05) - 0.035 * (min(1.0, u / 0.68) ** 3) - 0.155 * (1.0 - cos(ang))
            return (s * cx, cy, lerp(0.896, 1.072, v))

        hl = surf.lamp_housing(
            'Ti7 headlamp', 28, 10, hl_ti7,
            housing_mat='trim', bezel_mat='rotor', bezel_width=0.006,
            proud=0.0095, sink=0.020, recess_depth=0.0025, direction=None, aim=(s * 0.14, 0.99, 0.0),
        )
        hl.led_blade([(0.05, 0.79), (0.94, 0.79)], width=0.020, proud=0.013, sink=0.008,
                     mat='lamp', samples=26, taper_ends=False, profile='blade', name='Upper LED blade')
        hl.led_blade([(0.05, 0.23), (0.94, 0.23)], width=0.020, proud=0.013, sink=0.008,
                     mat='lamp', samples=26, taper_ends=False, profile='blade', name='Lower LED blade')
        hl.led_blade([(0.075, 0.24), (0.075, 0.78)], width=0.018, proud=0.013, sink=0.008,
                     mat='lamp', samples=8, taper_ends=False, profile='blade', name='Inner vertical LED')
        for pu in (0.28, 0.54):
            hl.projector(pu, 0.51, radius=0.021, depth=0.015, offset=0.006, aim=(0, 1, 0), name='Ti7 projector')

    # Heavy matte-black split front bumper wrapping smoothly around the chamfered corner to front arch flare!
    def front_armor_pt(u, v):
        t = 2.0 * u - 1.0
        at = abs(t)
        sign = 1.0 if t >= 0.0 else -1.0
        if at <= 0.62:
            f = at / 0.62
            x = sign * lerp(0.0, w - 0.16, f)
            y = nose + 0.07 - 0.02 * (f ** 2.4)
        elif at <= 0.80:
            ang = ((at - 0.62) / 0.18) * (pi * 0.5)
            x = sign * ((w - 0.16) + 0.20 * sin(ang))
            y = (nose - 0.12) + 0.17 * cos(ang)
        else:
            f = (at - 0.80) / 0.20
            x = sign * (w + 0.04)
            y = lerp(nose - 0.12, ys[1] + a + 0.01, f)
        return (x, y, lerp(0.278, 0.726, v))

    surf.applique('Front bumper armor', 'trim', 64, 10, front_armor_pt, proud=0.0125, sink=0.022, bevel=True, direction=None)

    surf.intake(
        'Ti7 lower intake', 24, 8,
        lambda u, v: (lerp(-0.37, 0.37, u), nose + 0.14, lerp(0.395, 0.685, v)),
        backing_mat='rubber', frame_mat='trim', slat_mat='rotor',
        h_slats=3, slat_width=0.011, frame_width=0.012, proud=0.0145, sink=0.016,
        direction=(0.0, -1.0, 0.0),
    )

    # Sleek chamfered satin-silver H-frame bull-bar + flush recessed outer cheek bezels (matching 1.webp!).
    surf.applique(
        'Front skid guard', 'metal', 24, 6,
        lambda u, v: (lerp(-0.48, 0.48, u), nose + 0.14, lerp(0.282, 0.388, v)),
        proud=0.0195, sink=0.018, bevel=True, direction=(0.0, -1.0, 0.0),
    )
    for s in SIDES:
        surf.applique(
            'Bumper silver pillar', 'metal', 8, 12,
            lambda u, v, s=s: (s * lerp(0.378, 0.485, u), nose + 0.14, lerp(0.365, 0.716, v)),
            proud=0.0205, sink=0.018, bevel=True, direction=(0.0, -1.0, 0.0),
        )
        # Sleek flush recessed satin-grey cheek insert (replaces protruding pillow block!).
        surf.applique(
            'Bumper cheek insert', 'contrast', 16, 8,
            lambda u, v, s=s: (s * lerp(0.505, 0.815, u), nose + 0.12 - 0.05 * ((lerp(0.505, 0.815, u) / w) ** 3.6),
                               lerp(0.478, 0.665, v)),
            proud=0.0150, sink=0.016, bevel=True, direction=None, recess_interior=0.0022,
        )

    # --- REAR FASCIA (Analytical Crisp Dual-Ring Vertical LEDs + Square Gear Pack + Skid Bumper!) ---
    for s in SIDES:
        def tl_ti7(u, v, s=s):
            ang = smoothstep(0.66, 1.0, u) * (pi * 0.5)
            cx = lerp(0.745, 0.875, min(1.0, u / 0.70)) + 0.072 * sin(ang)
            cy = (rear - 0.05) + 0.028 * (min(1.0, u / 0.70) ** 3) + 0.125 * (1.0 - cos(ang))
            return (s * cx, cy, lerp(0.765, 1.125, v))

        tl = surf.lamp_housing(
            'Ti7 taillight', 18, 16, tl_ti7,
            housing_mat='trim', bezel_mat='rotor', bezel_width=0.006,
            proud=0.0085, sink=0.018, recess_depth=0.0025, direction=None, aim=(s * 0.15, -0.98, 0.0),
        )
        # Exact analytical rounded-rectangle UV loops (samples=0 -> ZERO Catmull-Rom corner wobble!).
        for v_lo, v_hi in ((0.56, 0.90), (0.10, 0.44)):
            ring_uv = _rounded_rect_uv(0.15, 0.85, v_lo, v_hi, ru=0.14, rv=0.075, arc_segs=6)
            tl.led_blade(ring_uv, width=0.0135, proud=0.012, sink=0.008, mat='tail',
                         samples=0, taper_ends=False, profile='blade', name='Tail LED ring')
        # 7-point horizontal amber turn bar ensures positive signed volume (zero inverted single-sided faces!).
        tl.led_blade([(lerp(0.16, 0.82, i / 6), 0.50) for i in range(7)], width=0.014, proud=0.0115, sink=0.007,
                     mat='amber', samples=0, taper_ends=False, profile='flat', name='Rear turn bar')

    pack_y = rear - 0.085
    box('trim', (0.0, rear - 0.018, 0.89), (0.64, 0.070, 0.56), .028, name='Gear pack mount')
    box('paint', (0.0, pack_y, 0.89), (0.61, 0.145, 0.53), .045, name='Gear pack shell')
    box('trim', (0.0, pack_y - 0.055, 0.89), (0.50, 0.050, 0.42), .026, name='Gear pack recess')
    box('paint', (0.0, pack_y - 0.068, 0.89), (0.46, 0.036, 0.38), .022, name='Gear pack face')
    box('metal', (0.0, pack_y - 0.085, 0.75), (0.20, 0.016, 0.022), .006, name='Gear pack clasp')

    def rear_armor_pt(u, v):
        t = 2.0 * u - 1.0
        at = abs(t)
        sign = 1.0 if t >= 0.0 else -1.0
        ang = smoothstep(0.68, 1.0, at) * (pi * 0.5)
        x = sign * (lerp(0.0, 0.850, min(1.0, at / 0.72)) + 0.100 * sin(ang))
        y = (rear - 0.06) + 0.030 * (min(1.0, at / 0.72) ** 3.2) + 0.340 * (1.0 - cos(ang))
        return (x, y, lerp(0.278, 0.535, v))

    surf.applique('Rear bumper armor', 'trim', 56, 8, rear_armor_pt, proud=0.012, sink=0.022, bevel=True, direction=None)
    surf.applique(
        'Rear skid guard', 'metal', 24, 6,
        lambda u, v: (lerp(-0.46, 0.46, u), rear - 0.12, lerp(0.290, 0.440, v)),
        proud=0.020, sink=0.018, bevel=True, direction=(0.0, 1.0, 0.0),
    )
    for s in SIDES:
        surf.applique(
            'Rear bumper reflector', 'tail', 10, 4,
            lambda u, v, s=s: (s * lerp(0.56, 0.74, u), rear - 0.12, lerp(0.365, 0.405, v)),
            proud=0.017, sink=0.014, bevel=True, direction=(0.0, 1.0, 0.0),
        )

    # Front & rear Chinese dual-powertrain license plates (460x140mm: PHEV green on Sand Ti 7, Gas blue on Olive 4x4).
    # Front plate mounts squarely in the H-frame lower intake (matching 1.webp); rear sits cleanly on rear bumper below gear pack!
    license_plate((0.0, nose + 0.16, 0.545), (0.0, 1.0, 0.0), size=(0.46, 0.14),
                  surf=surf, proud=0.022, sink=0.018, name='Front license plate')
    license_plate((0.0, rear - 0.14, 0.415), (0.0, -1.0, 0.0), size=(0.46, 0.14),
                  surf=surf, proud=0.025, sink=0.018, name='Rear license plate')

    # Tailgate shutline top ends tuck cleanly into black rear beltline weatherstrip (z=1.170)!
    tg_seam = (
        [(lerp(-0.71, -0.71, i / 14), rear - 0.10, lerp(1.170, 0.55, i / 14)) for i in range(15)]
        + [(lerp(-0.70, 0.70, i / 18), rear - 0.10, 0.545) for i in range(19)]
        + [(lerp(0.71, 0.71, i / 14), rear - 0.10, lerp(0.55, 1.170, i / 14)) for i in range(15)]
    )
    surf.shutline(tg_seam, width=0.0046, proud=0.0022, sink=0.0080, samples=56, direction=(0.0, 1.0, 0.0), name='Tailgate shutline')

    # --- SIDE ARMOR, FULL-HEIGHT SQUARED ARCH FLARES, RUNNING BOARDS & RUGGED SUV MIRRORS ---
    for s in SIDES:
        # Full-height squared matte-black flares extending cleanly down to meet bumpers & running board!
        for y in ys:
            _full_arch_flare(surf, s, y, a, r, floor, width=0.054, proud=0.018, sink=0.014,
                             mat='trim', squared=True, name='Squared arch flare')

        # Split factory beveled door rub pads per door (crisp clean edges, zero pinched notches, zero seam overlap!).
        for y_a, y_b in ((-0.950, -0.088), (-0.032, 0.830)):
            surf.applique(
                'Door rub strip', 'trim', 16, 4,
                lambda u, v, s=s, y_a=y_a, y_b=y_b: (s * 1.25, lerp(y_a, y_b, u), lerp(0.432, 0.498, v)),
                proud=0.010, sink=0.014, bevel=True, direction=(-s, 0.0, 0.0),
            )
        # Running board aligned cleanly to meet front & rear squared arch flare lower legs!
        box('trim', (s * (w - 0.006), -0.01, floor + 0.042), (0.095, 1.92, 0.088), .024, name='Side step')
        box('metal', (s * (w + 0.036), -0.01, floor + 0.042), (0.022, 1.86, 0.028), .008, name='Side step trim')

        # Fender vent positioned cleanly forward of the y=0.86 front door seam (zero seam-through-vent overlap!).
        surf.applique(
            'Fender vent', 'trim', 10, 4,
            lambda u, v, s=s: (s * 1.25, lerp(0.89, 1.08, u), lerp(0.955, 1.000, v)),
            proud=0.006, sink=0.012, bevel=True, direction=(-s, 0.0, 0.0),
        )

        door_handle(surf, s, 0.08, 1.01, style='pull', mat='paint')
        door_handle(surf, s, -0.82, 1.01, style='pull', mat='paint')

    # Continuous clamshell U-shaped hood shutline tucked into dark windscreen cowl on both sides (ZERO dangling front stubs!).
    ti7_hood_u = (
        [(-0.78, lerp(cowl - 0.02, nose - 0.045, i / 16), 1.38) for i in range(17)]
        + [(lerp(-0.74, 0.74, i / 22), nose - 0.032, 1.38) for i in range(23)]
        + [(0.78, lerp(nose - 0.045, cowl - 0.02, i / 16), 1.38) for i in range(17)]
    )
    surf.shutline(ti7_hood_u, width=0.0044, proud=0.0020, sink=0.0080, samples=64, direction=(0.0, 0.0, -1.0), name='Hood shutline')

    for s in SIDES:

        # Fuller chiseled BYD Ti 7 boxy SUV mirror on short clean door stalk (total W ≈ 2.21m <= 2.25m!).
        m_base, _ = surf.project((s * 1.25, 0.74, 1.135), direction=(-s, 0.0, 0.0))
        m_head = Vector((m_base.x + s * 0.088, m_base.y - 0.040, m_base.z + 0.072))
        pipe('trim', [m_base - Vector((s * 0.02, 0, 0.010)),
                      m_base + Vector((s * 0.050, -0.020, 0.025)),
                      m_head - Vector((s * 0.010, 0, 0.052))], 0.020, 10, 'Ti7 mirror stalk')
        box('trim', m_head + Vector((0, 0, -0.022)), (0.146, 0.112, 0.090), 0.026, name='Ti7 mirror base')
        box('paint', m_head + Vector((0, 0.004, 0.028)), (0.150, 0.108, 0.076), 0.028, name='Ti7 mirror cap')
        box('metal', m_head + Vector((0, -0.055, 0.002)), (0.122, 0.010, 0.108), 0.005, name='Ti7 mirror glass')
        box('lamp', m_head + Vector((s * 0.010, 0.056, 0.000)), (0.102, 0.009, 0.013), 0.004, name='Ti7 mirror LED')

    # --- BOXY GREENHOUSE, GLOSS-BLACK PILLARS, BODY-COLORED ROOF & RAISED ROOF RAILS ---
    top = 1.815
    front_header = 0.44
    back_header = -2.14
    rad = 0.115

    def ti7_gh_frame(v):
        hx = w - 0.062 - 0.085 * v + 0.006 * sin(pi * v)
        y_lo = lerp(rear + 0.08, back_header, v)
        y_hi = lerp(cowl + 0.02, front_header, v)
        return hx, y_lo, y_hi

    def ti7_gh_z(y, v):
        return lerp(belt(min(cowl, y)) + 0.008, top, v)

    def ti7_ring(v, offset=0.0):
        hx, y_lo, y_hi = ti7_gh_frame(v)
        pts = []
        for x, y in _rounded_ring(hx + offset, y_lo - offset, y_hi + offset, rad):
            bow = 0.024 * (1.0 - (x / w) ** 2) * smoothstep(0.75, 1.0, (y - y_lo) / max(0.2, y_hi - y_lo))
            pts.append((x, y + bow, ti7_gh_z(y, v)))
        return pts

    panes = [ti7_ring(j / 16) for j in range(17)]
    ti7_ws_obj = ti7_bl_obj = None
    for start_idx in (0, 80):
        _band('Ti7 side glass', 'glass', panes, start_idx, 32)
        _band('Ti7 corner pillar', 'trim', panes, start_idx + 32, 10)
        g_ob = _band('Ti7 windscreen' if start_idx else 'Ti7 backlight', 'glass', panes, start_idx + 42, 28)
        if start_idx:
            ti7_ws_obj = g_ob
        else:
            ti7_bl_obj = g_ob
        _band('Ti7 corner pillar', 'trim', panes, start_idx + 70, 10)

    # Inset corner-pillar seam backing overlapping 2 columns into adjacent glass on all 4 corners (eliminates quantization pinholes!).
    ti7_back_rows = [ti7_ring(lerp(-0.02, 1.02, j / 16), -0.005) for j in range(17)]
    for b_start in (30, 68, 110, 148):
        _band('Ti7 pillar seal', 'trim', ti7_back_rows, b_start, 14)

    base_ring = ti7_ring(0.0, 0.004)
    ti7_belt_ret = _band('Ti7 belt return', 'paint', [[(x * 0.992, y, z - 0.14) for x, y, z in base_ring], ti7_ring(0.024, 0.001)], 0, 160)
    # Composite Coachwork + Belt return surface so vertical door seams tuck dead-flush INTO Beltline weatherstrip!
    ti7_door_surf = Surface([skin, ti7_belt_ret])
    z_ti7_sill = 0.365
    for s in SIDES:
        ti7_lower_seam = [(s * 1.25, lerp(-0.98, 0.86, i / 28), z_ti7_sill) for i in range(29)]
        ti7_door_surf.shutline(ti7_lower_seam, width=0.0044, proud=0.0020, sink=0.0080, samples=0,
                               direction=(-s, 0.0, 0.0), name='Lower door sill seam')
        for y_seam in (0.86, -0.06, -0.98):
            zb = belt(y_seam)
            zt = ti7_gh_z(y_seam, 0.014)
            zs = [lerp(z_ti7_sill, zb - 0.015, i / 14) for i in range(15)] + [lerp(zb - 0.015, zt, i / 8) for i in range(1, 9)]
            pts_d = [(s * 1.25, y_seam, zz) for zz in zs]
            ti7_door_surf.shutline(pts_d, width=0.0044, proud=0.0020, sink=0.0080, samples=0,
                                   direction=(-s, 0.0, 0.0), name='Door shutline')

    ti7_lo_seal = ti7_ring(0.01, 0.003)
    pipe('rubber', ti7_lo_seal[:113], 0.012, 10, 'Beltline weatherstrip', closed=False)
    pipe('rubber', ti7_ring(0.99, 0.003), 0.011, 10, 'Header weatherstrip', closed=True)
    ti7_ws_surf = Surface(ti7_ws_obj)
    ti7_bl_surf = Surface(ti7_bl_obj)
    ti7_cowl = _windshield_cowl(surf, ti7_ws_surf, panes, mat='rubber', cowl_v=0.064, fwd_depth=0.056)

    for s in SIDES:
        for y_bar, bw in ((-0.06, 0.095), (-1.10, 0.155)):
            def ti7_pil(u, v, y_bar=y_bar, bw=bw, s=s):
                hx, y_lo, y_hi = ti7_gh_frame(v)
                yy = clamp(y_bar + bw * (u - 0.5) - 0.03 * v, y_lo + 0.08, y_hi - 0.08)
                return (s * (hx + 0.006), yy, ti7_gh_z(yy, v))
            grid('Ti7 side pillar', 'trim', 4, 14, ti7_pil, s < 0)

        def q_badge(u, v, s=s):
            vf = lerp(0.08, 0.24, v)
            hx, _, _ = ti7_gh_frame(vf)
            yy = lerp(-1.98, -1.52, u)
            return (s * (hx + 0.008), yy, ti7_gh_z(yy, vf))
        grid('Quarter accent panel', 'trim', 10, 4, q_badge, s < 0)
        pipe('rotor', [q_badge(i / 10, 0.0) for i in range(11)]
             + [q_badge(1.0, i / 4) for i in range(1, 5)]
             + [q_badge(1.0 - i / 10, 1.0) for i in range(1, 11)]
             + [q_badge(0.0, 1.0 - i / 4) for i in range(1, 4)],
             0.0045, 6, 'Quarter accent border', closed=True)

    def ti7_roof_z(x, y):
        y_mid = (front_header + back_header) * 0.5
        yn = (y - y_mid) / ((front_header - back_header) * 0.5)
        return h - 0.012 * ((x / w) ** 2) - 0.010 * (yn ** 2)

    roof_rows = []
    top_edge = ti7_ring(1.0, 0.002)
    hx_t, y_lo_t, y_hi_t = ti7_gh_frame(1.0)
    for i in range(11):
        t = i / 10
        inset = 1.0 - cos(pi * 0.5 * t)
        rim = _rounded_ring(hx_t + 0.003 - 0.055 * inset, y_lo_t - 0.003 + 0.055 * inset,
                            y_hi_t + 0.003 - 0.075 * inset, rad)
        row = []
        for idx, (x, y) in enumerate(rim):
            bow = 0.024 * (1.0 - (x / w) ** 2) * smoothstep(0.75, 1.0, (y - y_lo_t) / max(0.2, y_hi_t - y_lo_t))
            yy = y + bow
            row.append((x, yy, lerp(top_edge[idx][2], ti7_roof_z(x, yy), sin(pi * 0.5 * t))))
        roof_rows.append(row)
    _band('Ti7 roof edge', 'paint', roof_rows, 0, 160)

    cap = roof_rows[-1]
    mid_y = (front_header + back_header) * 0.5
    for j in range(1, 10):
        f = 1.0 - j / 10
        roof_rows.append([(x * f, mid_y + (y - mid_y) * f, ti7_roof_z(x * f, mid_y + (y - mid_y) * f)) for x, y, _ in cap])
    _band('Ti7 roof panel', 'paint', roof_rows[10:], 0, 160)
    centre = (0.0, mid_y, ti7_roof_z(0.0, mid_y))
    mesh('Ti7 roof cap', 'paint', roof_rows[-1] + [centre], [(i, (i + 1) % 160, 160) for i in range(160)])

    # Flush boxy Ti 7 roof trailing edge + flush HMSL (trimmed protruding shelf cleanly per 1.webp!).
    grid('Ti7 sunroof', 'glass', 20, 14,
         lambda u, v: (lerp(-0.54, 0.54, u), lerp(-1.42, 0.05, v),
                       ti7_roof_z(lerp(-0.54, 0.54, u), lerp(-1.42, 0.05, v)) + 0.0035))
    roof_rails(-2.00, 0.24, 0.695, ti7_roof_z, height=0.068, mat='trim', foot_mat='trim', style='raised')
    shark_fin((0.0, -1.84, ti7_roof_z(0.0, -1.84) - 0.004), mat='paint', height=0.056)
    box('tail', (0.0, back_header - 0.008, h - 0.036), (0.44, 0.016, 0.018), .005, name='Ti7 HMSL')

    for s in SIDES:
        blade = []
        for i in range(9):
            t = i / 8
            xx = (0.04 + 0.56 * t) if s > 0 else (-0.60 + 0.54 * t)
            vf = ti7_cowl['vf_top'](xx) + (0.026 + 0.016 * t if s > 0 else 0.028 + 0.018 * t)
            _, _, y_hi = ti7_gh_frame(vf)
            bow = 0.024 * (1.0 - (xx / w) ** 2)
            blade.append((xx, y_hi + bow, ti7_gh_z(y_hi, vf)))
        piv_x = 0.02 if s > 0 else -0.56
        wiper(blade, ti7_cowl['pivot_pt'](piv_x), surf=ti7_ws_surf, scale=1.0)
    _, y_lo_rw, _ = ti7_gh_frame(0.11)
    rw_pts = [(lerp(-0.22, 0.12, i / 8), y_lo_rw, ti7_gh_z(y_lo_rw, 0.11)) for i in range(9)]
    wiper(rw_pts, (0.02, ti7_gh_frame(0.02)[1] - 0.008, ti7_gh_z(ti7_gh_frame(0.02)[1], 0.02)), surf=ti7_bl_surf, scale=0.78)

    _cabin_interior(y_dash=0.68, seat_ys=(-1.25, -0.18), half_w=w - 0.15, z_floor=floor, z_belt=1.10)
    # Opaque dark cabin headliner strictly inside boxy roof crown (prevents backface-culled sky bleed through single-sided roof!).
    box('trim', (0.0, -0.86, 1.822), (1.42, 2.30, 0.022), .010, name='Cabin headliner')


# ---------------------------------------------------------------------------
# Entry point called by tools/blender-vehicles/build.py
# ---------------------------------------------------------------------------

def wagon(key):
    if key == 'mpv':
        build_mpv()
    elif key == 'minivan':
        build_minivan()
    elif key == 'offroad':
        build_offroad()
    else:
        raise ValueError(f'Unknown vans.py vehicle key: {key!r}')
