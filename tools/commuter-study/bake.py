"""Run with Python 3 and numpy. Only clothed previews are exported."""

from pathlib import Path
import os, urllib.request, struct
import numpy as np, json, collections

cache = Path(__file__).resolve().parents[2] / ".preview/people/makehuman"
cache.mkdir(parents=True, exist_ok=True)
os.chdir(cache)
source = "https://raw.githubusercontent.com/makehumancommunity/makehuman/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/"
names = ["asian-female-young"]
for path in ["LICENSE.ASSETS.md", "3dobjs/base.obj", "rigs/default.mhskel"] + [
    "targets/macrodetails/" + n + ".target" for n in names
]:
    dest = Path(path).name
    if not Path(dest).exists():
        urllib.request.urlretrieve(
            source + ("" if path.startswith("LICENSE") else "makehuman/data/") + path,
            dest,
        )
v = []
groups = collections.defaultdict(list)
for line in open("base.obj"):
    a = line.split()
    if not a:
        continue
    if a[0] == "v":
        v.append(list(map(float, a[1:])))
    if a[0] == "g":
        g = a[1]
    if a[0] == "f":
        groups[g].append([int(q.split("/")[0]) - 1 for q in a[1:]])
rig = json.load(open("default.mhskel"))


def model(name):
    p = np.array(v)
    for l in open(name + ".target"):
        if l.startswith("#") or not l.strip():
            continue
        i, *a = l.split()
        p[int(i)] += np.array(a, float)
    return p / 10


p = model("asian-female-young")


def joint(n):
    return p[rig["joints"][rig["bones"][n]["head"]]].mean(0)


bones = list(rig["bones"])

from math import sin, cos, pi, exp, sqrt

body = np.unique(groups["body"])
p[:, 1] -= p[body, 1].min()
p *= 1.64 / p[body, 1].max()
rest = {b: joint(b) for b in bones}
V = []
F = []


# Axis conventions: metres, Y up, +Z forward. Each patch supplies a
# position, a set of joint influences, and an occlusion multiplier.
def grid(mat, n, m, fn):
    for j in range(m + 1):
        for i in range(n + 1):
            pt, w, ao = fn(i / n, j / m)
            a = len(V)
            V.append((pt, w, ao))
            if i and j:
                F.append((mat, a - n - 2, a - n - 1, a, a - 1))


def blend(a, b, f):
    f = max(0, min(1, f))
    f = f * f * (3 - 2 * f)
    return [(a, 1 - f), (b, f)]


def profile(rows, y):
    for a, b in zip(rows, rows[1:]):
        if y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            return [x + t * (z - x) for x, z in zip(a[1:], b[1:])]
    return rows[-1][1:]


def oval(mat, center, size, bone, ao=1):
    x, y, z = center
    rx, ry, rz = size

    def point(u, v):
        a = u * 2 * pi
        t = (v - 0.5) * pi
        return (
            (x + rx * sin(a) * cos(t), y + ry * sin(t), z + rz * cos(a) * cos(t)),
            (bone if isinstance(bone, list) else [(bone, 1)]),
            ao,
        )

    grid(mat, 24, 14, point)


def strip(mat, path, width, bone, axis=(1, 0, 0)):
    def point(u, v):
        k = min(len(path) - 2, int(v * (len(path) - 1)))
        t = v * (len(path) - 1) - k
        return (
            np.array(path[k]) * (1 - t)
            + np.array(path[k + 1]) * t
            + np.array(axis) * width * (u - 0.5),
            [(bone, 1)],
            1 - 0.18 * abs(2 * u - 1),
        )

    grid(mat, 5, 4 * (len(path) - 1), point)


def torso(y):
    return blend("root", "spine02", (y - 0.93) / 0.24)


def gauss(x):
    return exp(-x * x)


# Skin and bob. Hairstyle uses overlapping tapered locks and a curved fringe.
oval(0, (0, 1.393, 0.025), (0.041, 0.092, 0.045), "neck01", 0.78)


def face(u, v):
    a = u * 2 * pi
    y = 1.415 + 0.225 * v
    r, d, z = profile(
        [
            (1.415, 0.008, 0.009, 0.088),
            (1.426, 0.035, 0.042, 0.067),
            (1.455, 0.059, 0.069, 0.05),
            (1.50, 0.074, 0.085, 0.044),
            (1.55, 0.077, 0.09, 0.039),
            (1.60, 0.064, 0.076, 0.035),
            (1.64, 0, 0, 0.035),
        ],
        y,
    )
    return (
        (r * sin(a), y, z + d * cos(a)),
        [("head", 1)],
        0.98 - 0.21 * v**3 - 0.17 * (1 - cos(a)),
    )


grid(0, 64, 52, face)
for s in [-1, 1]:
    oval(0, (s * 0.074, 1.50, 0.033), (0.013, 0.025, 0.016), "head")
    oval(10, (s * 0.082, 1.48, 0.042), (0.004, 0.006, 0.004), "head")


def bob(a, v, offset):
    # Tuck the ends under at the jaw and sweep the front sections away from the face.
    front = max(0, cos(a))
    bang = min(1, max(0, (front - 0.515) / 0.21))
    bottom = 1.437 + 0.121 * bang + 0.012 * sin(a * 3 + 0.8) + 0.006 * sin(11 * a)
    y = bottom + (1.659 - bottom) * v
    t = (y - 1.43) / 0.23
    radius = sqrt(max(0, 1 - (max(0, t - 0.44) / 0.56) ** 2))
    radius *= 0.94 + 0.14 * gauss((t - 0.16) / 0.23) - 0.26 * gauss(t / 0.13)
    angle = a + 0.21 * sin(a) * sin(pi * v) + 0.105 * cos(t * 4)
    r = radius * (1 + offset)
    return (0.099 * r * sin(angle), y, 0.024 + 0.116 * r * cos(angle))


grid(5, 192, 48, lambda u, v: (bob(2 * pi * u, v, 0), [("head", 1)], 0.68))
for i in range(112):
    a = (i + 0.5) * 2 * pi / 112

    def lock(u, v):
        angle = (
            a + (u - 0.5) * 0.093 * (0.5 + 0.5 * sin(v * pi)) + 0.022 * sin(i + 4 * v)
        )
        x, y, z = bob(angle, v, 0.026 + 0.015 * sin(i * 4) + 0.018 * sin(pi * u))
        y += 0.005 * sin(i * 3) * (1 - v)
        return (x, y, z), [("head", 1)], 0.75 + 0.18 * sin(i * 23) + 0.11 * sin(pi * u)

    grid(5, 4, 28, lock)


# Cotton tee, ribbed neckline, waistband.
def shirt(u, v):
    a = u * 2 * pi
    y = 0.954 + 0.398 * v
    r, d = profile(
        [
            (0.954, 0.131, 0.085),
            (1.006, 0.157, 0.113),
            (1.1, 0.143, 0.108),
            (1.22, 0.163, 0.135),
            (1.3, 0.17, 0.109),
            (1.352, 0.039, 0.049),
        ],
        y,
    )
    f = 0.002 * sin(13 * a + 8 * v) * sin(pi * v) + 0.006 * sin(
        55 * y + 3 * sin(3 * a)
    ) * gauss((y - 1.02) / 0.08)
    return (
        ((r + f) * sin(a), y, 0.015 + (d + f) * cos(a)),
        torso(y),
        0.76 + 0.2 * cos(a) + f * 6,
    )


grid(4, 72, 60, shirt)

for s, suf in [(-1, ".R"), (1, ".L")]:
    thigh = "upperleg01" + suf
    calf = "lowerleg01" + suf
    foot = "foot" + suf
    upper = "upperarm01" + suf
    lower = "lowerarm01" + suf
    rest[thigh] = [s * 0.085, 0.838, 0.018]
    rest[calf] = [s * 0.092, 0.46, 0.037]
    rest[foot] = [s * 0.095, 0.079, 0.028]

    # Wide denim. Compressed diagonal ripples at knees, fly and shoe break.
    def denim(u, v):
        a = u * 2 * pi
        y = 0.069 + 0.91 * v
        x, r, d = profile(
            [
                (0.069, 0.099, 0.087, 0.108),
                (0.108, 0.098, 0.09, 0.115),
                (0.22, 0.098, 0.088, 0.096),
                (0.46, 0.092, 0.084, 0.094),
                (0.72, 0.087, 0.093, 0.112),
                (0.84, 0.082, 0.094, 0.111),
                (0.979, 0.066, 0.076, 0.094),
            ],
            y,
        )
        folds = (
            gauss((y - 0.14) / 0.075)
            + 0.5 * gauss((y - 0.46) / 0.09)
            + 0.55 * gauss((y - 0.82) / 0.06)
        )
        f = (
            0.004 * sin(6 * a + 9 * y)
            + 0.003 * sin(10 * a - 5 * y)
            + 0.004 * folds * sin(72 * y + 3 * sin(2 * a + 4 * y) + sin(36 * y + 2 * a))
        )
        ao = 0.88 + f * 8 + 0.08 * sin(3 * a) - 0.24 * gauss((y - 0.98) / 0.07)
        if abs(cos(a)) < 0.052:
            ao *= 0.62
        return (
            (
                s * x + (r + f) * sin(a),
                y + 0.009 * sin(a * 3) * (1 - v),
                0.019 + (d + f) * cos(a),
            ),
            (
                blend(calf, thigh, (y - 0.37) / 0.18)
                if y < 0.73
                else blend(thigh, "root", (y - 0.73) / 0.21)
            ),
            ao,
        )

    grid(2, 64, 104, denim)
    # Sneakers with layered sole, foxing and laces.
    for mat, lo, hi in [(9, 0.003, 0.013), (4, 0.013, 0.038), (7, 0.038, 0.105)]:

        def shoe(u, v):
            a = 2 * pi * u
            y = lo + (hi - lo) * v
            t = max(0, (y - 0.04) / 0.065)
            return (
                (
                    s * 0.095 + sin(a) * 0.055 * (1 - 0.2 * t * t),
                    y,
                    0.079 - 0.043 * t * t + cos(a) * 0.135 * (1 - 0.41 * t * t),
                ),
                [(foot, 1)],
                0.98 - 0.22 * t,
            )

        grid(mat, 52, 10, shoe)
    oval(9, (s * 0.095, 0.006, 0.079), (0.055, 0.006, 0.135), foot)
    for k in range(5):
        oval(
            4,
            (s * 0.095, 0.062 + k * 0.006, 0.193 - k * 0.013),
            (0.034, 0.004, 0.005),
            foot,
        )
    # Repose MakeHuman hands at a low pocket and a raised strap grip.
    elbow = [s * (0.247 if s < 0 else 0.252), 1.04, 0.035]
    wrist = [0.155, 0.936, 0.094] if s > 0 else [-0.152, 1.216, 0.175]
    rest[upper] = [s * 0.163, 1.291, 0.022]
    rest[lower] = elbow
    rest["wrist" + suf] = wrist
    if s < 0:
        # Wrap four fingers around the handle, with the thumb on the far side.
        oval(0, (-0.151, 1.239, 0.185), (0.034, 0.044, 0.024), lower)
        for k in range(4):
            oval(
                0,
                (-0.133 - 0.003 * k, 1.268 - 0.014 * k, 0.202),
                (0.029, 0.009, 0.012),
                lower,
                0.98 - 0.03 * k,
            )
        oval(0, (-0.12, 1.244, 0.176), (0.012, 0.03, 0.012), lower)
    # The other hand stays inside the pocket. Omit covered skin.

    # Raglan sleeves, swept along a curved elbow with gathered cuffs.
    def sleeve(u, v):
        a = u * 2 * pi
        A = np.array(rest[upper])
        B = np.array(elbow)
        C = np.array(wrist)
        t = v * 2
        # Round the elbow with a quadratic fillet. The binormal of the bend
        # stays fixed even where the sleeve tangent points straight forward.
        radius = 0.64 if s < 0 else 0.32
        b = np.clip((t - 1 + radius) / (2 * radius), 0, 1)
        center = (
            A
            + (B - A) * t
            + (C - 2 * B + A) * (radius * b * b + max(0, t - 1 - radius))
        )
        axis = (B - A) * (1 - b) + (C - B) * b
        axis /= np.linalg.norm(axis)
        side = np.cross(B - A, C - B)
        side /= np.linalg.norm(side)
        normal = np.cross(axis, side)
        if s < 0:
            # Spread rotation evenly across the elbow so inner folds do not invert.
            start = (B - A) / np.linalg.norm(B - A)
            end = (C - B) / np.linalg.norm(C - B)
            turn = b * np.arccos(np.clip(np.dot(start, end), -1, 1))
            normal = np.cross(start, side) * cos(turn) + start * sin(turn)
        r = profile(
            [
                (0, 0.072),
                (0.25, 0.076),
                (0.51, 0.068),
                (0.7, 0.061),
                (0.86, 0.05),
                (0.91, 0.052),
                (1, 0.038),
            ],
            v,
        )[0]
        f = 0.004 * sin(7 * a + 5 * v) + (
            0.0006 + 0.003 * gauss((v - 0.79) / 0.14) + 0.004 * gauss((v - 0.48) / 0.08)
        ) * sin(41 * v + 6 * cos(a + v * 4) + 2 * sin(v * 17 + a * 3))
        # Compress the inside of the bent elbow to avoid overlapping rings.
        radial = cos(a) * side + sin(a) * normal
        inside = max(0, -sin(a))
        if s < 0:
            r *= 1 - 0.56 * inside * gauss((v - 0.5) / 0.135)
        return (
            center + (r + f) * radial,
            (
                blend(upper, lower, b)
                if s < 0
                else blend(upper, "root", (v - 0.42) / 0.48)
            ),
            0.92 + f * 8 - (0.22 if 0.9 < v < 0.918 else 0),
        )

    grid(1, 48, 80, sleeve)
    oval(1, rest[upper], (0.071, 0.055, 0.073), upper)


def band(u, v):
    a = 2 * pi * u
    return (
        (0.153 * sin(a), 0.938 + 0.043 * v, 0.014 + 0.112 * cos(a)),
        [("root", 1)],
        0.79 + 0.16 * sin(v * pi),
    )


grid(2, 72, 8, band)
# Overlapping fly placket and topstitch.
strip(2, [(0, 0.83, 0.138), (0, 0.884, 0.14), (0, 0.955, 0.128)], 0.034, "root")
strip(
    9,
    [(0.014, 0.836, 0.14), (0.014, 0.884, 0.142), (0.014, 0.955, 0.129)],
    0.0016,
    "root",
)
oval(10, (0, 0.961, 0.13), (0.008, 0.008, 0.004), "root")
for i in (-2, -1, 1, 2):
    x = i * 0.052
    z = 0.016 + 0.112 * sqrt(1 - (x / 0.153) ** 2)
    strip(2, [(x, 0.936, z), (x, 0.96, z + 0.005), (x, 0.985, z)], 0.012, "root")


# Open trench. Each front panel follows a fraction of the nearest thigh.
def panel(u, v):
    y = 0.215 + 1.173 * v
    w, d, gap = profile(
        [
            (0.215, 0.331, 0.31, 0.77),
            (0.55, 0.296, 0.285, 0.70),
            (0.86, 0.246, 0.239, 0.51),
            (1.06, 0.195, 0.161, 0.47),
            (1.22, 0.204, 0.169, 0.46),
            (1.32, 0.209, 0.139, 0.49),
            (1.388, 0.075, 0.091, 0.48),
        ],
        y,
    )
    a = gap + u * (2 * pi - 2 * gap)
    f = (
        (0.005 + 0.007 * (1 - v)) * sin(9 * a + 2 * v + sin(4 * a + v * 3))
        + 0.004 * sin(17 * a - 3 * v)
        + 0.002 * sin(31 * a + 7 * v)
    )
    f += 0.004 * gauss((y - 1.04) / 0.104) * sin(64 * y + 3 * sin(a * 4))
    x = (w + f) * sin(a)
    z = (
        (d + f) * cos(a)
        + 0.007
        - 0.115 * (1 - v) ** 3
        + 0.064 * gauss((y - 0.65) / 0.22) * max(0, cos(a))
    )
    if y < 0.92:
        ws = blend(
            "root",
            "upperleg01" + (".L" if x > 0 else ".R"),
            min(0.77, (0.92 - y) * 1.68) * min(1, abs(x) * 9),
        )
        # Ease the trailing hem behind the shin as the knee flexes.
        flex = max(0, -cos(a)) * min(0.68, max(0, (0.5 - y) * 2.8))
        if flex:
            shin = "lowerleg01" + (".L" if x > 0 else ".R")
            thigh, weight = ws.pop()
            ws.extend([(thigh, weight * (1 - flex)), (shin, weight * flex)])
    else:
        ws = torso(y)
    return (
        (x, y + 0.02 * (1 - v) * sin(6 * a + v), z),
        ws,
        0.91
        + f * 5
        - 0.20 * gauss((y - 1.25) / 0.1) * abs(sin(a)) ** 4
        - 0.24 * max(0, -cos(a)),
    )


grid(1, 152, 112, panel)


# Storm shield across the shoulder blades.
def shield(u, v):
    a = 1.29 + u * (2 * pi - 2.58)
    y = 1.147 + 0.219 * v - 0.032 * sin(pi * u) * (1 - v)
    r, d = profile(
        [
            (1.1, 0.23, 0.197),
            (1.25, 0.221, 0.194),
            (1.32, 0.224, 0.159),
            (1.366, 0.137, 0.126),
        ],
        y,
    )
    return (r * sin(a), y, 0.007 + d * cos(a)), torso(y), 0.94 + 0.043 * sin(6 * a)


grid(1, 72, 24, shield)


def collar(u, v):
    a = 0.68 + u * (2 * pi - 1.36)
    return (
        (
            (0.107 - 0.023 * v) * sin(a),
            1.349 + 0.063 * v,
            0.023 + (0.11 - 0.025 * v) * cos(a),
        ),
        [("spine02", 1)],
        0.91,
    )


grid(6, 56, 8, collar)
for s in [-1, 1]:

    def edge(u, v):
        pt, w, ao = panel(0.004 * u if s > 0 else 1 - 0.004 * u, v)
        x, y, z = pt
        return (x, y, z + 0.002), w, ao * 0.78

    grid(6, 3, 112, edge)
    for y in [0.47, 0.658, 0.84, 1.014, 1.181]:
        pt, ws, _ = panel(0.024 if s > 0 else 0.976, (y - 0.215) / 1.173)
        x, y, z = pt
        bone = ws
        oval(3, (x, y, z + 0.004), (0.011, 0.011, 0.006), bone)
        oval(10, (x, y, z + 0.009), (0.005, 0.005, 0.002), bone)

    # Sew the welt onto the coat, sharing the panel weights at each end.
    def welt(u, v):
        y = 0.865 + 0.145 * v + 0.012 * (u - 0.5)
        a = 0.045 + 0.069 * v + 0.029 * (u - 0.5)
        (x, h, z), ws, _ = panel(a if s > 0 else 1 - a, (y - 0.215) / 1.173)
        lift = 0.002 + 0.007 * sin(pi * u) * sin(pi * v)
        return (x + s * lift * 0.7, h, z + lift), ws, 0.85 + 0.12 * sin(pi * u)

    grid(6, 8, 32, welt)

    def lapel(u, v):
        y = 1.069 + 0.315 * v
        width = profile(
            [
                (1.069, 0.001),
                (1.285, 0.084),
                (1.301, 0.05),
                (1.309, 0.096),
                (1.384, 0.065),
            ],
            y,
        )[0]
        a = u * width
        (x, h, z), ws, _ = panel(a if s > 0 else 1 - a, (y - 0.215) / 1.173)
        # Roll the free edge inward and keep the lower tip flush.
        roll = sin(pi * v) ** 0.65
        x -= s * 0.033 * (1 - u) * roll
        z += 0.003 + (0.014 + 0.011 * sin(pi * u)) * roll
        return (x, h, z), ws, 0.87 + 0.12 * sin(pi * u)

    grid(6, 20, 72, lapel)


# Canvas shopper with dropped handles, piping and a stitched top hem.
bones.append("tote")
rest["tote"] = [-0.151, 1.24, 0.18]
rig["bones"]["tote"] = {"parent": "spine02"}


def bag(u, v):
    a = u * 2 * pi
    f = 0.009 * sin(7 * a + 2 * v) + 0.002 * sin(31 * v + 3 * a) * gauss(
        (v - 0.13) / 0.13
    )
    r = 1 - 0.24 * (1 - v) ** 9
    return (
        (
            -0.291 + (0.069 + f) * r * sin(a),
            0.726 + 0.32 * v + 0.024 * cos(2 * a) * v,
            0.005 + (0.163 + f) * r * cos(a),
        ),
        [("tote", 1)],
        0.9 + f * 6 - 0.12 * (v > 0.929),
    )


grid(7, 76, 56, bag)


def bag_base(u, v):
    (x, y, z), ws, ao = bag(u, 0)
    return (-0.291 + (x + 0.291) * v, y, 0.005 + (z - 0.005) * v), ws, ao * 0.82


grid(7, 76, 4, bag_base)


# A loaded strap has two taut spans and a rounded bearing surface.
# The bag moves independently below the grip and the shoulder.
def strap(u, v):
    # Centreline from the front rim through the grip, over the shoulder
    # and down the back. Tangents are continuous between contact points.
    front = bag(0, 1)[0]
    back = bag(0.5, 1)[0]
    path = np.array(
        [
            front,
            (-0.212, 1.157, 0.205),
            (-0.146, 1.237, 0.19),
            (-0.147, 1.296, 0.165),
            (-0.148, 1.329, 0.116),
            (-0.149, 1.348, 0.056),
            (-0.149, 1.355, 0.008),
            (-0.153, 1.35, -0.05),
            (-0.17, 1.328, -0.098),
            (-0.201, 1.274, -0.132),
            back,
        ]
    )
    t = v * (len(path) - 1)
    k = min(int(t), len(path) - 2)
    f = t - k
    a, b = path[k : k + 2]
    da = (b - path[max(k - 1, 0)]) * 0.5 if k else b - a
    db = (path[min(k + 2, len(path) - 1)] - a) * 0.5 if k + 2 < len(path) else b - a
    point = a + (b - a) * f * f * (3 - 2 * f) + f * (1 - f) * ((1 - f) * da - f * db)
    if t <= 2:
        ws = blend("tote", "lowerarm01.R", t / 2)
    elif t < 4:
        ws = blend("lowerarm01.R", "spine02", (t - 2) / 2)
    else:
        ws = blend("spine02", "tote", (t - 8) / 2)
    # Rounded thickness keeps the strap visible edge-on.
    angle = 2 * pi * u
    point[0] += 0.017 * cos(angle)
    point[1] += 0.003 * sin(angle) * sin(pi * v)
    point[2] += 0.003 * sin(angle) * cos(pi * v)
    return point, ws, 0.94 - 0.12 * abs(cos(angle)) ** 12


grid(7, 16, 100, strap)

# Opposite edges of each strap cross-section must straddle its attachment.
for t, anchor, bone in [
    (0, bag(0, 1)[0], "tote"),
    (0.2, (-0.146, 1.237, 0.19), "lowerarm01.R"),
    (0.6, (-0.149, 1.355, 0.008), "spine02"),
    (1, bag(0.5, 1)[0], "tote"),
]:
    left, weights, _ = strap(0, t)
    right, _, _ = strap(0.5, t)
    np.testing.assert_allclose((left + right) / 2, anchor, atol=1e-6)
    assert dict(weights)[bone] == 1


with open("trench.bin", "wb") as out:

    def write(fmt, *a):
        out.write(struct.pack("<" + fmt, *a))

    write("i", len(bones))
    for b in bones:
        par = rig["bones"][b]["parent"]
        write("B", len(b))
        out.write(b.encode())
        write("i3f", bones.index(par) if par else -1, *rest[b])
    write("i", len(V))
    for pt, ws, ao in V:
        write("4f", *pt, ao)
        for b, w in sorted(ws, key=lambda item: -item[1]) + [("root", 0)] * (
            4 - len(ws)
        ):
            write("if", bones.index(b), w)
    write("i", len(F))
    for f in F:
        write("5i", *f)
print(len(V), "vertices", len(F), "quads")
