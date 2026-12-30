"""Piezas para recorrer un monumento: escaleras, pisos altos con baranda, techos que se pisan, bolsas de arena, valijas, carpas y
camiones a los que se entra. Todo en el marco local de un `Site` (`common_site.py`), con su choque: escalones de hasta 0,40 m.
"""
import math

from mathutils import Vector

from common_site import BOTH, FAR, NEAR, UV

UP = Vector((0, 1, 0))
IRON, WOOD, DARK, PAINT, CANVAS = "metal_rust", "planks_weathered", "timber_dark", "metal_painted", "canvas_worn"
OLIVE, NAVY, CREAM, MAROON = (0.34, 0.38, 0.24), (0.22, 0.31, 0.40), (0.78, 0.74, 0.62), (0.46, 0.17, 0.14)


def flat_sheets(s):
    """Las chapas sin onda de geometría: de cerca alcanza la del relieve, y pesan treinta veces menos."""
    full = s.sheet
    s.sheet = lambda o, u, v, mat="corrugated_rust", tint=None, wavy=False, curl=0.0, both=True: full(o, u, v, mat, tint, wavy, curl, both)


def solids(s, x0, x1, y0, y1, z0, z1, seg=99.0):
    """Choque de `z0` a `z1` en tramos: dentro de un marco inclinado, cada tramo queda como un escalón."""
    n = max(1, math.ceil((z1 - z0) / seg - 1e-6))
    for k in range(n):
        a, b = z0 + (z1 - z0) * k / n, z0 + (z1 - z0) * (k + 1) / n
        s.solid(((x0 + x1) / 2, (y0 + y1) / 2, (a + b) / 2), (x1 - x0, y1 - y0, b - a))


def stairs(s, x, y, z, high, yaw=0.0, wide=1.1, rise=0.38, run=0.30, mat=IRON, side=IRON, rails=(True, True), tint=(0.72, 0.64, 0.6)):
    """Sube `high` metros hacia el +z local desde (x, y, z). Devuelve cuánto avanzó: el último escalón queda al nivel del piso alto."""
    n = math.ceil(high / rise - 1e-6)
    h = high / n
    s.push(x, y, z, yaw)
    for i in range(n):
        s.box((0, h * (i + 1) - 0.025, (i + 0.5) * run), (wide, 0.05, run + 0.03), mat, tint if mat == IRON else s.tint(0.12, 0.8), BOTH, step=2.0)
        s.solid((0, h * (i + 1) - 0.15, (i + 0.5) * run), (wide, 0.3, run + 0.02))
    for e, on in zip((-1, 1), rails):
        q = e * (wide / 2 + 0.03)
        s.beam((q, -0.02, -0.02), (q, high - 0.06, n * run - 0.02), 0.05, 0.24, side)
        if not on:
            continue
        s.beam((q, 1.0, 0.1), (q, high + 1.0, n * run), 0.045, 0.05, side)
        s.beam((q, 0.55, 0.1), (q, high + 0.55, n * run), 0.03, 0.03, side, lods=NEAR)
        for i in range(0, n + 1, 3):
            s.beam((q, h * i, i * run), (q, h * i + 1.02, i * run), 0.045, 0.045, side)
        for i in range(0, n, 2):
            k = min(2, n - i)
            s.solid((q, h * (i + k / 2) + 0.55, (i + k / 2) * run), (0.06, 1.1 + h, run * k), open=True)
    s.pop()
    return n * run


def deck(s, x0, x1, z0, z1, y, mat=WOOD, board=0.26, along="x", tint=0.8, joists=True, solid=True, lost=(), dark=IRON):
    """Piso alto de tablas (o chapas) con sus vigas; `y` = la cara de arriba. `lost` = tablas que faltan: ahí también falta el choque."""
    w = (z1 - z0) if along == "x" else (x1 - x0)
    n = max(1, round(w / board))
    for i in range(n):
        if i in lost:
            continue
        a = (i + 0.5) / n
        t, dy = s.tint(0.14, tint), s.rng.uniform(-0.012, 0.0)
        if along == "x":
            s.box(((x0 + x1) / 2, y - 0.03 + dy, z0 + w * a), (x1 - x0 - s.rng.uniform(0, 0.05), 0.05, w / n - 0.012), mat, t, NEAR, step=2.5)
        else:
            s.box((x0 + w * a, y - 0.03 + dy, (z0 + z1) / 2), (w / n - 0.012, 0.05, z1 - z0 - s.rng.uniform(0, 0.05)), mat, t, NEAR, step=2.5)
    spans, i = [], 0
    while i < n:
        k = i
        while k < n and k not in lost:
            k += 1
        if k > i:
            spans.append((i / n, k / n))
        i = k + 1
    for a, b in spans:
        c = ((x0 + x1) / 2, y - 0.03, z0 + w * (a + b) / 2) if along == "x" else (x0 + w * (a + b) / 2, y - 0.03, (z0 + z1) / 2)
        size = (x1 - x0, 0.05, w * (b - a)) if along == "x" else (w * (b - a), 0.05, z1 - z0)
        s.box(c, size, mat, (tint, tint, tint), FAR)
        if solid:
            s.solid((c[0], y - 0.08, c[2]), (size[0], 0.16, size[2]))
    if joists:
        long = (x1 - x0) if along == "x" else (z1 - z0)
        k = max(2, round(long / 1.8) + 1)
        for i in range(k):
            a = 0.06 + (long - 0.12) * i / (k - 1)
            if along == "x":
                s.box((x0 + a, y - 0.14, (z0 + z1) / 2), (0.1, 0.16, z1 - z0), dark, None, BOTH, step=3.0)
            else:
                s.box(((x0 + x1) / 2, y - 0.14, z0 + a), (x1 - x0, 0.16, 0.1), dark, None, BOTH, step=3.0)


def railing(s, points, high=1.05, solid=True, mat=IRON, gap=1.6):
    """Baranda de hierro por una línea de puntos (x, y, z)."""
    points = [Vector(p) for p in points]
    for a, b in zip(points, points[1:]):
        k = max(1, round((b - a).length / gap))
        for i in range(k + 1):
            p = a.lerp(b, i / k)
            s.beam(p, p + UP * high, 0.045, 0.045, mat)
        s.beam(a + UP * high, b + UP * high, 0.05, 0.05, mat)
        s.beam(a + UP * high * 0.55, b + UP * high * 0.55, 0.03, 0.035, mat, lods=NEAR)
        s.beam(a + UP * 0.06, b + UP * 0.06, 0.015, 0.1, mat, lods=NEAR)
        if solid:
            d = b - a
            s.solid((a + b) / 2 + UP * high / 2, (math.hypot(d.x, d.z), high + abs(d.y), 0.08), math.atan2(-d.z, d.x), open=True)


def slope_roof(s, x0, x1, z0, z1, y0, y1, along="z", steps=None, thick=0.16):
    """Choque de un faldón que sube de `y0` a `y1`: franjas chatas de hasta 0,38 m de salto. `along` = el eje por el que sube."""
    n = steps or max(1, math.ceil(abs(y1 - y0) / 0.38))
    for i in range(n):
        a, b, y = i / n, (i + 1) / n, y0 + (y1 - y0) * (i + 0.5) / n
        if along == "x":
            s.solid((x0 + (x1 - x0) * (a + b) / 2, y - thick / 2, (z0 + z1) / 2), (abs(x1 - x0) / n, thick + abs(y1 - y0) / n, z1 - z0))
        else:
            s.solid(((x0 + x1) / 2, y - thick / 2, z0 + (z1 - z0) * (a + b) / 2), (x1 - x0, thick + abs(y1 - y0) / n, abs(z1 - z0) / n))


def truss(s, x0, x1, z, y, rise, mat=DARK, along="x"):
    """Cabriada a la vista."""
    at = (lambda a, h: (a, h, z)) if along == "x" else (lambda a, h: (z, h, a))
    m = (x0 + x1) / 2
    s.beam(at(x0, y), at(x1, y), 0.12, 0.2, mat)
    for e in (x0, x1):
        s.beam(at(e, y + 0.05), at(m, y + rise), 0.12, 0.17, mat)
        s.beam(at((e + m) / 2, y + rise / 2), at(m + (e - m) * 0.08, y + 0.1), 0.09, 0.1, mat, lods=NEAR)
    s.beam(at(m, y), at(m, y + rise), 0.12, 0.12, mat)


def crate(s, x, z, y=0.0, w=0.9, h=0.8, d=0.8, yaw=0.0, solid=True, tint=0.85):
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0), (w - 0.05, h - 0.03, d - 0.05), WOOD, (0.42 * tint, 0.4 * tint, 0.37 * tint), BOTH, step=2.0)
    for e in (-1, 1):
        for i in range(3):
            s.box((0, h * (i + 0.5) / 3, e * d / 2), (w, h / 3 - 0.025, 0.022), WOOD, s.tint(0.15, tint), NEAR, step=2.0)
            s.box((e * w / 2, h * (i + 0.5) / 3, 0), (0.022, h / 3 - 0.025, d), WOOD, s.tint(0.15, tint), NEAR, step=2.0)
        for sx in (-1, 1):
            s.box((sx * (w / 2 - 0.05), h / 2, e * (d / 2 + 0.02)), (0.09, h, 0.02), WOOD, s.tint(0.12, tint * 0.85), NEAR, step=2.0)
    for i in range(3):
        s.box((0, h, d * ((i + 0.5) / 3 - 0.5)), (w, 0.022, d / 3 - 0.018), WOOD, s.tint(0.15, tint * 1.05), NEAR, step=2.0)
    if solid:
        s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def bag(s, x, y, z, yaw=0.0, tint=None, mat=CANVAS, long=0.58, wide=0.32, high=0.2):
    """Bolsa llena: panza y dos puntas chatas."""
    s.push(x, y, z, yaw + s.rng.uniform(-0.12, 0.12), 0.0, s.rng.uniform(-0.05, 0.05))
    tint = tint or s.tint(0.12, 0.78)
    rings = [(-0.5, 0.35, 0.3), (-0.3, 1.0, 0.95), (0.3, 1.0, 0.95), (0.5, 0.35, 0.3)]
    n = 8
    at = lambda r, k: Vector((r[0] * long, high / 2 + math.sin(2 * math.pi * k / n) * high / 2 * r[2], math.cos(2 * math.pi * k / n) * wide / 2 * r[1]))
    for p, q in zip(rings, rings[1:]):
        for k in range(n):
            a, b = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
            na, nb = (Vector((0, math.sin(t), math.cos(t))) for t in (a, b))
            s.poly([at(p, k), at(p, k + 1), at(q, k + 1), at(q, k)], na + nb, [(p[0] * 0.7, k / 7), (p[0] * 0.7, (k + 1) / 7), (q[0] * 0.7, (k + 1) / 7), (q[0] * 0.7, k / 7)], mat, tint, NEAR, [na, nb, nb, na])
    for r, e in ((rings[0], -1), (rings[-1], 1)):
        s.poly([at(r, k) for k in range(n)], (e, 0, 0), [(k / 16, 0.1) for k in range(n)], mat, tint, NEAR)
    s.pop()


def sandbags(s, x, z, length, rows=4, yaw=0.0, y=0.0, double=False):
    """Parapeto de bolsas de arena trabadas, con las puntas en escalera."""
    s.push(x, y, z, yaw)
    n = max(2, round(length / 0.54))
    for r in range(rows):
        k = n - (r % 2) - (1 if r == rows - 1 else 0)
        for i in range(k):
            if r == rows - 1 and s.rng.random() < 0.15:
                continue
            bag(s, (i - (k - 1) / 2) * 0.54, r * 0.175, s.rng.uniform(-0.02, 0.02))
            if double:
                bag(s, (i - (k - 1) / 2) * 0.54 + 0.1, r * 0.175, 0.3 + s.rng.uniform(-0.02, 0.02))
    deep = 0.62 if double else 0.32
    s.box((0, rows * 0.0875, 0.15 if double else 0), (n * 0.54, rows * 0.175, deep), CANVAS, (0.72, 0.72, 0.7), FAR)
    s.solid((0, rows * 0.09, 0.15 if double else 0), (n * 0.54, rows * 0.18, deep))
    s.pop()


def suitcase(s, x, y, z, yaw=0.0, flat=True, k=1.0):
    w, h, d = 0.62 * k, 0.4 * k, 0.17 * k
    tint = s.rng.choice(((0.42, 0.26, 0.16), (0.24, 0.2, 0.17), (0.5, 0.4, 0.26), (0.2, 0.27, 0.3), (0.42, 0.15, 0.13)))
    s.push(x, y + (d / 2 if flat else h / 2), z, yaw, math.pi / 2 if flat else s.rng.uniform(-0.12, 0.12))
    s.box((0, 0, 0), (w, h, d), DARK, [min(1.0, c * 2.2) for c in tint], NEAR, step=2.0)
    for e in (-1, 1):
        s.box((e * w * 0.3, 0, 0), (0.035, h + 0.012, d + 0.012), DARK, (0.45, 0.35, 0.28), NEAR, step=2.0)
    s.box((0, h / 2 + 0.025, 0), (0.14, 0.03, 0.03), DARK, (0.4, 0.32, 0.26), NEAR, step=2.0)
    s.pop()


def tent(s, x, z, yaw=0.0, wide=4.0, long=5.0, high=2.6, side=1.25, tint=OLIVE, torn=()):
    """Carpa de campaña con paredes, abierta por el frente (−z local). `torn` = paños del techo que ya no están."""
    s.push(x, 0, z, yaw)
    W, n = wide / 2, 4
    both = lambda pts, normal, uvs, t: (s.poly(pts, normal, uvs, CANVAS, t), s.poly([Vector(p) - Vector(normal).normalized() * 0.012 for p in pts], -Vector(normal), uvs, CANVAS, [c * 0.8 for c in t]))
    for e in (-1, 1):
        for i in range(n):
            a, b = -long / 2 + long * i / n, -long / 2 + long * (i + 1) / n
            t = [c * s.rng.uniform(0.9, 1.1) for c in tint]
            both([(e * W, 0.02, a), (e * W, 0.02, b), (e * W, side, b), (e * W, side, a)], (e, 0, 0), [(a * UV, 0), (b * UV, 0), (b * UV, side * UV), (a * UV, side * UV)], t)
            if (e, i) in torn:
                continue
            m = Vector(((e * (W + 0.1)) / 2, (side + high) / 2 - 0.09, 0))
            L = math.hypot(W, high - side)
            for (px, py), (qx, qy), v0 in (((e * (W + 0.12), side - 0.05), (m.x, m.y), 0.0), ((m.x, m.y), (0.0, high), L / 2)):
                normal = Vector((e * (high - side), W, 0))
                both([(px, py, a), (px, py, b), (qx, qy, b), (qx, qy, a)], normal, [(a * UV, v0 * UV), (b * UV, v0 * UV), (b * UV, (v0 + L / 2) * UV), (a * UV, (v0 + L / 2) * UV)], t)
        for i in range(0, n + 1, 2):
            q = -long / 2 + long * i / n
            s.beam((e * (W + 0.1), side, q), (e * (W + 1.0), 0.05, q), 0.012, 0.012, DARK, (0.6, 0.55, 0.45), NEAR)
        s.solid((e * W, side / 2, 0), (0.1, side, long))
        i0 = 0
        while i0 < n:
            if (e, i0) in torn:
                i0 += 1
                continue
            i1 = i0 + 1
            while i1 < n and (e, i1) not in torn:
                i1 += 1
            slope_roof(s, e * W, 0.0, -long / 2 + long * i0 / n, -long / 2 + long * i1 / n, side, high, "x", 4, 0.08)
            i0 = i1
    both([(-W, 0.02, long / 2), (W, 0.02, long / 2), (W, side, long / 2), (0, high, long / 2), (-W, side, long / 2)], (0, 0, 1), [(-W * UV, 0), (W * UV, 0), (W * UV, side * UV), (0, high * UV), (-W * UV, side * UV)], tint)
    s.solid((0, side / 2, long / 2), (wide, side, 0.1))
    s.solid((0, (side + high) / 2, long / 2), (wide / 2, high - side, 0.1))
    for e in (-1, 1):  # las hojas de la entrada, recogidas
        both([(e * W, 0.02, -long / 2), (e * (W - 0.55), 0.02, -long / 2 - 0.12), (e * (W - 0.35), side + 0.25, -long / 2 - 0.05), (e * W, side, -long / 2)], (0, 0, -1), [(0, 0), (0.3, 0), (0.2, 0.7), (0, 0.6)], [c * 0.92 for c in tint])
    for q in (-long / 2 + 0.05, long / 2 - 0.08):
        s.tube((0, 0, q), (0, high + 0.12, q), 0.035, sides=7, mat=WOOD, lods=BOTH)
    s.beam((0, high - 0.05, -long / 2), (0, high - 0.05, long / 2), 0.06, 0.06, WOOD)
    s.solid((0, high / 2, -long / 2 + 0.05), (0.1, high, 0.1))
    s.pop()


def cot(s, x, z, y=0.0, yaw=0.0, tint=(0.62, 0.6, 0.5)):
    """Catre de campaña con manta."""
    s.push(x, y, z, yaw)
    s.box((0, 0.4, 0), (0.72, 0.09, 1.9), CANVAS, tint, BOTH, step=1.0)
    s.box((0.02, 0.46, 0.25), (0.76, 0.05, 1.2), CANVAS, s.rng.choice(((0.3, 0.32, 0.26), (0.42, 0.3, 0.24), (0.28, 0.3, 0.36))), NEAR, step=1.0)
    s.box((0, 0.48, -0.75), (0.5, 0.09, 0.3), CANVAS, (0.8, 0.78, 0.7), NEAR)
    for e in (-1, 1):
        s.beam((e * 0.36, 0.38, -0.95), (e * 0.36, 0.38, 0.95), 0.04, 0.05, WOOD, lods=NEAR)
        for q in (-0.7, 0.7):
            s.beam((e * 0.34, 0.0, q - 0.18), (e * 0.34, 0.37, q + 0.18), 0.035, 0.035, WOOD, lods=NEAR)
    s.solid((0, 0.24, 0), (0.76, 0.48, 1.9))
    s.pop()


def wheel(s, x, y, z, r=0.5, w=0.28, flat=False):
    """Cubierta con llanta, eje a lo ancho; `flat` = desinflada."""
    y0 = y - (r * 0.12 if flat else 0)
    s.tube((x - w / 2, y0, z), (x + w / 2, y0, z), r, sides=18, mat=DARK, tint=(0.2, 0.2, 0.2))
    s.tube((x - w / 2 - 0.012, y0, z), (x + w / 2 + 0.012, y0, z), r * 0.56, sides=12, mat=IRON, tint=(0.7, 0.62, 0.56), lods=BOTH)
    s.tube((x - w / 2 - 0.05, y0, z), (x + w / 2 + 0.05, y0, z), r * 0.17, sides=8, mat=IRON, tint=(0.5, 0.45, 0.42), lods=NEAR)


def truck_cab(s, tint=NAVY, wide=2.4):
    """Cabina con trompa, mirando a −z: ocupa z −3,1 … 0. Vidrios rotos y una puerta abierta."""
    W = wide / 2
    dark = [c * 0.75 for c in tint]
    s.box((0, 0.78, -1.5), (1.0, 0.24, 3.4), IRON, (0.5, 0.45, 0.42), BOTH, step=2.0)
    s.box((0, 1.32, -2.3), (1.5, 0.72, 1.5), PAINT, tint, BOTH, step=0.8)              # capot
    s.box((0, 1.22, -3.07), (1.3, 0.6, 0.06), IRON, (0.4, 0.36, 0.34), BOTH, step=1.0)  # parrilla
    for i in range(6):
        s.box((-0.5 + i * 0.2, 1.22, -3.11), (0.03, 0.52, 0.03), IRON, (0.8, 0.7, 0.62), NEAR)
    s.box((0, 0.72, -3.2), (wide, 0.24, 0.12), IRON, (0.7, 0.6, 0.54), BOTH, step=2.0)   # paragolpes
    for e in (-1, 1):
        s.box((e * (W - 0.24), 1.12, -2.35), (0.46, 0.08, 1.35), PAINT, dark, BOTH, step=1.0)
        s.box((e * (W - 0.24), 0.92, -3.0), (0.46, 0.34, 0.07), PAINT, dark, BOTH)
        s.tube((e * (W - 0.24), 1.1, -3.06), (e * (W - 0.24), 1.1, -3.14), 0.12, sides=12, mat="glass_dirty", tint=(0.9, 0.9, 0.85), lods=NEAR)
        wheel(s, e * (W - 0.18), 0.48, -2.35, 0.48, flat=e > 0)
        s.box((e * (W - 0.04), 1.2, -0.75), (0.07, 0.75, 1.4), PAINT, tint, BOTH, step=0.8)
        s.box((e * (W - 0.05), 2.1, -0.08), (0.08, 1.05, 0.14), PAINT, tint, BOTH)
        s.beam((e * (W - 0.06), 1.56, -1.44), (e * (W - 0.12), 2.6, -1.2), 0.08, 0.08, PAINT, tint)
    s.box((0, 1.5, -0.03), (wide - 0.1, 2.2, 0.07), PAINT, tint, BOTH, step=0.8)
    s.box((0, 1.58, -1.5), (wide - 0.12, 0.1, 0.1), PAINT, dark, BOTH)
    s.box((0, 2.64, -0.65), (wide - 0.06, 0.08, 1.35), PAINT, tint, BOTH, step=0.8)
    s.window((-W + 0.12, -1.36), (W - 0.12, -1.36), 1.64, 2.56, 2, 1, 0.75, IRON)
    s.box((0, 1.12, -0.42), (wide - 0.3, 0.16, 0.5), WOOD, (0.4, 0.3, 0.24), NEAR, step=1.0)
    s.box((0, 1.48, -0.17), (wide - 0.3, 0.6, 0.12), WOOD, (0.4, 0.3, 0.24), NEAR, step=1.0)
    s.solid((0, 1.0, -2.35), (wide, 1.36, 1.7))
    s.solid((0, 1.0, -0.72), (wide, 1.2, 1.45))
    s.solid((0, 2.1, -0.03), (wide - 0.06, 1.0, 0.1))
    s.solid((0, 2.1, -0.76), (wide, 1.0, 1.36), open=True)
    s.solid((0, 2.65, -0.66), (wide - 0.04, 0.10, 1.36))


def truck(s, x, z, yaw=0.0, tint=NAVY, box=(0.82, 0.82, 0.78), long=6.0, floor=1.08, high=2.35, kind="box", cab=True, ramp=0, tilt=0.0):
    """Camión con caja a la que se entra por atrás (+z local). `kind`: "box" = furgón frigorífico, "army" = arcos y lona.
    `ramp` = escalones de cajones para subir (0 = está contra un muelle)."""
    s.push(x, 0, z, yaw)
    if cab:
        s.push(0, 0, 0)
        truck_cab(s, tint)
        s.pop()
    W, z0, z1 = 1.25, 0.15, 0.15 + long
    for e in (-1, 1):
        s.box((e * 0.42, floor - 0.28, (z0 + z1) / 2), (0.12, 0.26, long), IRON, (0.55, 0.48, 0.45), BOTH, step=3.0)
        for q in (z1 - 1.1, z1 - 2.15):
            wheel(s, e * 1.02, 0.48, q, 0.48, 0.36, flat=e < 0)
    s.box((0, floor - 0.07, (z0 + z1) / 2), (W * 2, 0.14, long), WOOD, (0.55, 0.52, 0.48), BOTH, step=1.2)
    s.solid((0, floor - 0.15, (z0 + z1) / 2), (W * 2, 0.3, long))
    s.solid((0, 0.42, z1 - 1.6), (2.3, 0.8, 2.1))
    if kind == "box":
        for e in (-1, 1):
            s.box((e * (W - 0.05), floor + high / 2, (z0 + z1) / 2), (0.1, high, long), PAINT, box, BOTH, step=1.1)
            for i in range(round(long / 0.75) + 1):
                s.box((e * (W + 0.015), floor + high / 2, z0 + 0.03 + (long - 0.06) * i / round(long / 0.75)), (0.03, high, 0.05), IRON, (0.8, 0.72, 0.66), NEAR, step=3.0)
            s.solid((e * (W - 0.05), floor + high / 2, (z0 + z1) / 2), (0.1, high, long))
            # hojas de atrás abiertas contra los costados
            s.box((e * (W + 0.09), floor + high / 2, z1 - 0.62), (0.06, high - 0.06, 1.2), PAINT, [c * 0.9 for c in box], BOTH, step=1.0)
            s.solid((e * (W + 0.09), floor + high / 2, z1 - 0.62), (0.08, high, 1.2))
        s.box((0, floor + high / 2, z0 + 0.05), (W * 2, high, 0.1), PAINT, box, BOTH, step=1.1, solid=True)
        s.box((0, floor + high + 0.05, (z0 + z1) / 2), (W * 2, 0.1, long), PAINT, box, BOTH, step=1.1, solid=True)
        s.box((0, floor + high - 0.35, z0 - 0.3), (1.5, 0.6, 0.55), PAINT, (0.6, 0.62, 0.6), BOTH, step=1.0)  # equipo de frío
        for i in range(4):
            s.box((0, floor + high - 0.55 + i * 0.12, z0 - 0.58), (1.3, 0.05, 0.03), IRON, (0.5, 0.45, 0.42), NEAR)
    else:
        for e in (-1, 1):
            s.box((e * (W - 0.03), floor + 0.36, (z0 + z1) / 2), (0.06, 0.72, long), WOOD, OLIVE, BOTH, step=1.5)
            s.solid((e * (W - 0.03), floor + 0.36, (z0 + z1) / 2), (0.08, 0.72, long))
            s.box((e * (W - 0.3), floor + 0.42, (z0 + z1) / 2 - 0.2), (0.4, 0.06, long - 1.0), WOOD, None, BOTH, step=1.5)
            s.solid((e * (W - 0.3), floor + 0.22, (z0 + z1) / 2 - 0.2), (0.4, 0.44, long - 1.0))
        s.box((0, floor + 0.4, z0 + 0.03), (W * 2, 0.8, 0.06), WOOD, OLIVE, BOTH, step=1.5, solid=True)
        arch = [(-W, 0.7), (-W, 1.5), (-0.75, 1.95), (0, 2.05), (0.75, 1.95), (W, 1.5), (W, 0.7)]
        n = 4
        for i in range(n + 1):
            q = z0 + 0.05 + (long - 0.1) * i / n
            for p, r in zip(arch, arch[1:]):
                s.beam((p[0], floor + p[1], q), (r[0], floor + r[1], q), 0.035, 0.035, IRON, lods=NEAR)
        for i in range(n):
            a, b = z0 + 0.05 + (long - 0.1) * i / n, z0 + 0.05 + (long - 0.1) * (i + 1) / n
            t = [c * s.rng.uniform(0.9, 1.1) for c in OLIVE]
            for k, (p, r) in enumerate(zip(arch, arch[1:])):
                if (i, k) in ((1, 4), (1, 5), (3, 0)):
                    continue
                m = Vector(((p[1] - r[1]), (r[0] - p[0]), 0)).normalized()
                m = m if m.dot(Vector(((p[0] + r[0]) / 2, (p[1] + r[1]) / 2 - 1.0, 0))) > 0 else -m
                q = [Vector((c[0], floor + c[1], d)) + m * 0.03 for c, d in ((p, a), (r, a), (r, b), (p, b))]
                uv = [(a * UV, k * 0.3), (a * UV, k * 0.3 + 0.3), (b * UV, k * 0.3 + 0.3), (b * UV, k * 0.3)]
                s.poly(q, m, uv, CANVAS, t)
                s.poly([v - m * 0.012 for v in q], -m, uv, CANVAS, [c * 0.75 for c in t])
        for e, miss in ((-1, {3}), (1, {1})):
            i0 = 0
            while i0 < n:
                if i0 in miss:
                    i0 += 1
                    continue
                i1 = i0 + 1
                while i1 < n and i1 not in miss:
                    i1 += 1
                za = z0 + 0.05 + (long - 0.1) * i0 / n
                zb = z0 + 0.05 + (long - 0.1) * i1 / n
                s.solid((e * (W - 0.02), floor + 1.16, (za + zb) / 2), (0.08, 0.88, zb - za))
                i0 = i1
        s.solid((0, floor + 2.03, (z0 + z1) / 2), (W * 1.5, 0.12, long))
    for k in range(ramp):
        h = floor * (ramp - k) / (ramp + 1)
        crate(s, 0.15 * (-1) ** k, z1 + 0.27 + k * 0.5, 0, 1.2, h, 0.48)
    s.pop()


def lamp_post(s, x, z, high=4.6, lit=False, lean=0.0):
    s.push(x, 0, z, 0.0, 0.0, lean)
    s.tube((0, 0, 0), (0, high, 0), 0.07, 0.05, sides=8, mat=IRON)
    s.beam((0, high - 0.05, 0), (0.8, high + 0.1, 0), 0.05, 0.05, IRON)
    s.pop()
    s.solid((x, high / 2, z), (0.18, high, 0.18))
    if lit:
        s.lantern(x + 0.8, high - 0.4, z)
