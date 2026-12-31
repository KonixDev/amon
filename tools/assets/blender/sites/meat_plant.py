"""Frigorifico abandonado: nave de ladrillo con lucernario, grua portico, galpon abierto, cintas cubiertas, tanques y playa de carga.

    blender -b --factory-startup -P meat_plant.py -- <carpeta de salida> <carpeta blood/sites>

Se arma en un marco girado: x a la derecha y z hacia quien llega, con la nave de esquina respecto del camino.
"""
import math
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
from common_site import BOTH, FAR, NEAR, UV, Site
import parts_meat_plant as more
from parts_road import letters
from parts_secure import BLUE, FUSE_BOX, FUSE_SEC, MILITARY, PICKUP, RED, SWITCH, conduit, doorway, plate, table

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
UP = Vector((0, 1, 0))
# Lo que dura el interruptor: uno solo llega corriendo a la puerta, con apuro (lo mide sites_tests.blood).
SWITCH_SEC = 12.0
IRON, BRICK = "metal_rust", "brick_red"
FLOOR = 0.15
TURN = math.radians(40)
s = Site("meat_plant", seed=29)
R = s.rng
s.push(yaw=math.pi - TURN)


full_sheet = s.sheet


def sheet(o, u, v, mat="corrugated_rust", tint=None, curl=0.0):
    """Chapa con onda de verdad afuera y reverso plano: la mitad de triangulos."""
    o, u, v = Vector(o), Vector(u), Vector(v)
    tint = tint or s.tint(0.16)
    full_sheet(o, u, v, mat, tint, True, curl, False)
    n = u.cross(v).normalized()
    s.poly([q - n * 0.014 for q in (o, o + u, o + u + v, o + v)], -n, [(0, 0), (u.length * UV, 0), (u.length * UV, v.length * UV), (0, v.length * UV)], mat, [c * 0.8 for c in tint])


s.sheet = sheet


# --- Piezas ------------------------------------------------------------------------------------------------------------
def cut(rects, holes):
    for a0, b0, a1, b1 in holes:
        out = []
        for u0, v0, u1, v1 in rects:
            if a0 >= u1 or a1 <= u0 or b0 >= v1 or b1 <= v0:
                out.append((u0, v0, u1, v1))
                continue
            if a0 > u0:
                out.append((u0, v0, a0, v1))
            if a1 < u1:
                out.append((a1, v0, u1, v1))
            if b0 > v0:
                out.append((max(u0, a0), v0, min(u1, a1), b0))
            if b1 < v1:
                out.append((max(u0, a0), b1, min(u1, a1), v1))
        rects = out
    return rects


def block(c, size, mat=BRICK, tint=(0.95, 0.95, 0.95), lods=BOTH, step=1.0, top=None, solid=False):
    """Caja con las hiladas acostadas en las cuatro caras."""
    (x, y, z), (w, h, d) = c, size
    for n, o, u, l in (((0, 0, 1), (x - w / 2, y - h / 2, z + d / 2), (w, 0, 0), x), ((0, 0, -1), (x + w / 2, y - h / 2, z - d / 2), (-w, 0, 0), x),
                       ((1, 0, 0), (x + w / 2, y - h / 2, z + d / 2), (0, 0, -d), z), ((-1, 0, 0), (x - w / 2, y - h / 2, z - d / 2), (0, 0, d), z)):
        s.plane(o, u, (0, h, 0), mat, tint, lods, step, n, (l * UV, (y - h / 2) * UV))
    s.plane((x - w / 2, y + h / 2, z + d / 2), (w, 0, 0), (0, 0, -d), top or mat, tint, lods, step, UP)
    s.plane((x - w / 2, y - h / 2, z - d / 2), (w, 0, 0), (0, 0, d), mat, tint, lods, 4.0, -UP)
    if solid:
        s.solid(c, size)


def wall(a, b, y0, y1, windows=(), doors=(), thick=0.4, inner="plaster_damp", grid=(5, 6), broken=0.55):
    """Pared de ladrillo de `a` a `b`; afuera queda a la derecha. Ventanales de hierro con dintel a sardinel y umbral."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    n = d.cross(UP)
    for x0, lo, x1, hi in cut([(0, y0, L, y1)], [*windows, *doors]):
        if x1 - x0 < 0.01 or hi - lo < 0.01:
            continue
        s.plane(a + d * x0 + UP * lo + n * thick / 2, d * (x1 - x0), UP * (hi - lo), BRICK, (0.95, 0.94, 0.93), BOTH, 0.8, n, (x0 * UV, lo * UV))
        s.plane(a + d * x0 + UP * lo - n * thick / 2, d * (x1 - x0), UP * (hi - lo), inner, (0.8, 0.8, 0.78), BOTH, 1.3, -n, (x0 * UV, lo * UV))
    for h in [*windows, *doors]:
        x0, lo, x1, hi = h
        door = h in doors
        for o, u, v, m in ((a + d * x0 + UP * lo, n, UP * (hi - lo), -d), (a + d * x1 + UP * lo, n, UP * (hi - lo), d)):
            s.plane(o - n * thick / 2, u * thick, v, BRICK, (0.8, 0.78, 0.76), BOTH, 1.5, -m)
        s.plane(a + d * x0 + UP * hi - n * thick / 2, d * (x1 - x0), n * thick, "concrete_worn", (0.7, 0.7, 0.7), BOTH, 2.0, -UP)
        yaw = math.atan2(-d.z, d.x)
        s.push(*(a + d * (x0 + x1) / 2), yaw)
        w = x1 - x0
        count = round((w + 0.4) / 0.085)
        for i in range(count):
            if R.random() > 0.05:
                s.box((-w / 2 - 0.2 + (i + 0.5) * (w + 0.4) / count, hi + 0.13 + R.uniform(-0.008, 0.008), thick / 2 + 0.01), (0.072, 0.26, 0.09 + R.uniform(-0.02, 0.02)), BRICK, s.tint(0.18, 0.82), NEAR)
        s.box((0, hi + 0.13, thick / 2 + 0.01), (w + 0.4, 0.26, 0.05), "concrete_worn", (0.62, 0.52, 0.48), BOTH)
        if door:
            for sx in (-1, 1):
                s.box((sx * (w / 2 - 0.05), (lo + hi) / 2, 0), (0.1, hi - lo, thick + 0.08), IRON, (0.7, 0.6, 0.55))
            s.box((0, hi - 0.06, 0), (w, 0.12, thick + 0.08), IRON, (0.7, 0.6, 0.55))
        else:
            for i in range(max(1, round(w / 0.6))):
                k = max(1, round(w / 0.6))
                s.box((-w / 2 - 0.1 + (i + 0.5) * (w + 0.2) / k, lo - 0.06, thick / 2 + 0.03), ((w + 0.2) / k - 0.012, 0.12, 0.2), "concrete_worn", s.tint(0.12, 0.85), NEAR)
            s.box((0, lo - 0.06, thick / 2 + 0.01), (w + 0.2, 0.11, 0.14), "concrete_worn", (0.8, 0.8, 0.8), BOTH)
        s.pop()
        if not door:
            p, q = a + d * x0, a + d * x1
            s.window((p.x, p.z), (q.x, q.z), lo, hi, *grid, broken, IRON)
    s.plane(a + UP * y1 - n * thick / 2, d * L, n * thick, BRICK, (0.8, 0.8, 0.8), BOTH, 2.0, UP)
    s.wall_boxes(a, d, L, y0, y1, [*doors, *windows], thick)


def rewall(seed, a, b, y0, y1, old, new, **kw):
    """La pared `new` (ventanas, puertas) en el lugar de `old`: gasta el azar de la vieja, y así lo que sigue no se mueve."""
    with s.discard():
        wall(a, b, y0, y1, *old, **kw)
    with s.aside(seed):
        wall(a, b, y0, y1, *new, **kw)


def pilaster(x, z, y0, y1, n, wide=0.62, proud=0.16):
    """Pilastra con basa y remate; `n` = hacia afuera."""
    size = lambda w, p: (w, p) if n[1] else (p, w)
    for lo, hi, w, p in ((y0, y0 + 0.9, wide + 0.12, proud + 0.07), (y0 + 0.9, y1 - 0.35, wide, proud), (y1 - 0.35, y1 - 0.2, wide + 0.08, proud + 0.05), (y1 - 0.2, y1, wide + 0.16, proud + 0.1)):
        a, b = size(w, p)
        block((x + n[0] * p / 2, (lo + hi) / 2, z + n[1] * p / 2), (a, hi - lo, b), tint=s.tint(0.05, 0.93))


def corner(x, z, sx, sz, y0, y1):
    """Esquina de ladrillos sueltos trabados: algunos faltan, otros quedaron salidos."""
    rows = int((y1 - y0) / 0.088)
    gap = 0
    for r in range(rows):
        y = y0 + (r + 0.5) * 0.088
        gap = gap - 1 if gap > 0 else (R.randrange(2, 6) if R.random() < 0.035 else 0)
        for k in range(3):
            if (gap and k == 0) or R.random() < 0.04:
                continue
            long = (r + k) % 2 == 0
            o = 0.02 + R.uniform(-0.012, 0.014)
            s.box((x + sx * (o - 0.13 - (0 if k == 0 else 0.27 if k == 1 else 0.0)), y, z + sz * (o - (0.06 if k != 2 else 0.32))), (0.255, 0.074, 0.12) if k != 2 else (0.12, 0.074, 0.255), BRICK, s.tint(0.2, 0.78), NEAR)


def cornice(a, b, y):
    """Tres hiladas que van saliendo, dentellones y tapa de hormigon."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    s.push(*((a + b) / 2), math.atan2(-d.z, d.x))
    for k, p in enumerate((0.26, 0.33, 0.41)):
        block((0, y + 0.05 + k * 0.1, 0), (L + p * 2, 0.1, 0.4 + p), tint=s.tint(0.05, 0.85 + 0.05 * k), step=2.0)
    for i in range(round(L / 0.42)):
        if R.random() > 0.08:
            s.box((-L / 2 + (i + 0.5) * 0.42, y - 0.08, 0.27), (0.14, 0.16, 0.16), BRICK, s.tint(0.15, 0.8), NEAR)
    k = round(L / 1.3)
    for i in range(k):
        s.box((-L / 2 - 0.35 + (i + 0.5) * (L + 0.7) / k, y + 0.34 + R.uniform(-0.01, 0.01), 0), ((L + 0.7) / k - 0.015, 0.09, 0.95), "concrete_mossy", s.tint(0.12, 0.85), BOTH)
    s.pop()


def rail(points, high=1.05, solid=True, gap=1.5):
    """Baranda de caño: parantes, pasamanos y travesaño, con alguna abolladura."""
    points = [Vector(p) for p in points]
    for a, b in zip(points, points[1:]):
        k = max(1, round((b - a).length / gap))
        for i in range(k + 1):
            p = a.lerp(b, i / k)
            s.tube(p, p + UP * high + Vector((R.uniform(-0.03, 0.03), 0, R.uniform(-0.03, 0.03))), 0.024, sides=6, mat=IRON, caps=False)
        s.tube(a + UP * high, b + UP * high, 0.027, sides=6, mat=IRON, caps=False)
        s.tube(a + UP * high * 0.52, b + UP * high * 0.52, 0.02, sides=5, mat=IRON, caps=False, lods=NEAR)
        s.beam(a + UP * 0.05, b + UP * 0.05, 0.012, 0.1, IRON, lods=NEAR)
        if solid:
            d = b - a
            s.solid((a + b) / 2 + UP * high / 2, (math.hypot(d.x, d.z), high + abs(d.y), 0.08), math.atan2(-d.z, d.x), open=True)


def ladder(x, z, y0, y1, face, cage=True):
    """Escalera de gato: `face` = hacia donde mira (x, z)."""
    f = Vector((face[0], 0, face[1])).normalized()
    d = f.cross(UP)
    o = Vector((x, 0, z))
    for sx in (-0.22, 0.22):
        s.tube(o + d * sx + UP * y0, o + d * sx + UP * (y1 + 1.0), 0.024, sides=6, mat=IRON, caps=False)
    for i in range(int((y1 - y0) / 0.3)):
        s.tube(o - d * 0.22 + UP * (y0 + 0.2 + i * 0.3), o + d * 0.22 + UP * (y0 + 0.2 + i * 0.3), 0.013, sides=5, mat=IRON, caps=False, lods=NEAR)
    if cage:
        ring = [d * 0.36 * math.cos(t) + f * (0.62 * math.sin(t)) for t in [math.pi * i / 6 for i in range(7)]]
        y = y0 + 2.2
        while y < y1 + 1.0:
            for p, q in zip(ring, ring[1:]):
                s.beam(o + p + UP * y, o + q + UP * y, 0.01, 0.05, IRON, lods=NEAR)
            y += 0.8
        for p in ring[1:6]:
            s.beam(o + p + UP * (y0 + 2.2), o + p + UP * (y1 + 0.9), 0.012, 0.035, IRON, lods=NEAR)


def pipe(path, r, mat=IRON, tint=None, bend=2.2, flange=True, sides=14):
    """Caño con codos redondeados y bridas con bulones."""
    path = [Vector(p) for p in path]
    tint = tint or s.tint(0.12, 0.9)
    pts = [path[0]]
    for a, b, c in zip(path, path[1:], path[2:]):
        u, v = (a - b).normalized(), (c - b).normalized()
        k = min(r * bend, (a - b).length * 0.48, (c - b).length * 0.48)
        for i in range(6):
            t = i / 5
            pts.append((b + u * k) * (1 - t) ** 2 + b * 2 * t * (1 - t) + (b + v * k) * t * t)
    pts.append(path[-1])
    pts = [p for i, p in enumerate(pts) if i == 0 or (p - pts[i - 1]).length > 0.002]
    dirs = [(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(len(pts))]
    x = dirs[0].orthogonal().normalized()
    far = [i for i in range(len(pts)) if i in (0, len(pts) - 1) or (i - 1) % 6 in (0, 3, 5)]
    for lod, use, n in ((0, range(len(pts)), sides), (1, far, max(5, sides // 2))):
        side, along, last = x, 0.0, None
        for i in use:
            side = (side - dirs[i] * side.dot(dirs[i])).normalized()
            up = dirs[i].cross(side)
            out = [side * math.cos(2 * math.pi * k / n) + up * math.sin(2 * math.pi * k / n) for k in range(n + 1)]
            if last:
                q, o0, v0 = last
                along = v0 + (pts[i] - q).length * UV
                for k in range(n):
                    u0, u1 = k / n * max(r, 0.1) * 3.1, (k + 1) / n * max(r, 0.1) * 3.1
                    s.poly([q + o0[k] * r, q + o0[k + 1] * r, pts[i] + out[k + 1] * r, pts[i] + out[k] * r], o0[k] + o0[k + 1] + out[k],
                           [(u0, v0), (u1, v0), (u1, along), (u0, along)], mat, tint, (lod,), [o0[k], o0[k + 1], out[k + 1], out[k]])
            last = (pts[i], out, along)
    if flange:
        for a, b in zip(path, path[1:]):
            d = (b - a).normalized()
            L = (b - a).length
            for t in (r * bend + 0.1, L - r * bend - 0.1, L / 2 if L > 4 else -1):
                if 0 < t < L:
                    for off in (-0.03, 0.03):
                        s.tube(a + d * (t + off - 0.022), a + d * (t + off + 0.022), r * 1.3 + 0.02, sides=sides, mat=IRON, tint=(0.7, 0.6, 0.55), lods=NEAR)


def conveyor(p0, p1, wide=1.5, high=2.35, legs=(), gate=()):
    """Cinta cubierta: tunel de chapas sobre dos vigas reticuladas, con techito, ventanucos y paneles caidos. Se camina por adentro.
    `gate` = (lado, tramos) sin chapa: por ahi se sale."""
    p0, p1 = Vector(p0), Vector(p1)
    D = p1 - p0
    k = round(D.length / 0.84)
    e = D / k
    n = Vector((D.x, 0, D.z)).normalized().cross(UP)
    dropped = set()
    for side in (-1, 1):
        q = n * side * wide / 2
        s.beam(p0 + q, p1 + q, 0.12, 0.24, IRON, (0.75, 0.62, 0.56))
        s.beam(p0 + q + UP * high, p1 + q + UP * high, 0.08, 0.1, "timber_dark")
        s.beam(p0 + q - UP * 0.55, p1 + q - UP * 0.55, 0.09, 0.09, IRON, (0.75, 0.62, 0.56))
        for i in range(k):
            a = p0 + e * i + q
            s.beam(a - UP * (0.55 if i % 2 else 0), a + e - UP * (0 if i % 2 else 0.55), 0.05, 0.05, IRON, lods=NEAR)
            s.beam(a, a + UP * high, 0.07, 0.07, "timber_dark", lods=NEAR)
            win = i % 3 == 1
            if R.random() < 0.05:
                dropped.add((side, i))
                continue
            o, u = (a, e * 1.03) if side > 0 else (a + e, -e * 1.03)
            if gate and gate[0] == side and i in gate[1]:
                with s.discard():
                    s.sheet(o, u, UP, s.pick_sheet(0.5), curl=0.1 if R.random() < 0.12 else 0)
                    if win:
                        s.sheet(o, u, UP, s.pick_sheet(0.5))
                continue
            s.sheet(o + n * side * 0.06, u, UP * (high * (0.5 if win else 1.0)), s.pick_sheet(0.5), curl=0.1 if R.random() < 0.12 else 0)
            if win:
                s.sheet(o + n * side * 0.06 + UP * high * 0.84, u, UP * high * 0.16, s.pick_sheet(0.5))
        for i in range(k):
            if R.random() > 0.05:
                o, u = p0 + e * i + UP * (high + 0.34), e * 1.05
                v = n * side * (wide / 2 + 0.28) - UP * 0.42
                s.sheet(*((o, u, v) if side < 0 else (o + u, -u, v)), s.pick_sheet(0.65), curl=0.12 if R.random() < 0.15 else 0)
    s.poly([p0 + n * wide / 2, p1 + n * wide / 2, p1 - n * wide / 2, p0 - n * wide / 2], -UP, [(0, 0), (0, D.length * UV), (wide * UV, D.length * UV), (wide * UV, 0)], "timber_dark", (0.5, 0.5, 0.5))
    s.poly([p0 + n * wide / 2 + UP * 0.05, p1 + n * wide / 2 + UP * 0.05, p1 - n * wide / 2 + UP * 0.05, p0 - n * wide / 2 + UP * 0.05], UP, [(0, 0), (0, D.length * UV), (wide * UV, D.length * UV), (wide * UV, 0)], "planks_weathered", (0.5, 0.5, 0.5))
    s.beam(p0 + UP * 0.1, p1 + UP * 0.1, 0.8, 0.05, "timber_dark", (0.3, 0.3, 0.3))
    yaw = math.atan2(n.x, n.z)
    for i in range(k):
        c = p0 + e * (i + 0.5)
        flat = math.hypot(e.x, e.z)
        s.solid(c - UP * 0.1, (flat + 0.02, 0.4, wide + 0.1), yaw)
        s.solid(c + UP * (high + 0.3), (flat + 0.02, 0.36, wide + 0.3), yaw)
        for side in (-1, 1):
            if (gate and gate[0] == side and i in gate[1]) or (side, i) in dropped:
                continue
            wall_o = c + n * side * (wide / 2 + 0.05)
            if i % 3 == 1:
                s.solid(wall_o + UP * (high * 0.25), (flat + 0.02, high * 0.5 + 0.1, 0.1), yaw)
                s.solid(wall_o + UP * (high * 0.92 + 0.12), (flat + 0.02, high * 0.16 + 0.25, 0.1), yaw)
            else:
                s.solid(wall_o + UP * (high / 2 + 0.05), (flat + 0.02, high + 0.4, 0.1), yaw)
    for t in legs:
        c = p0 + D * t
        for side in (-1, 1):
            foot = c + n * side * (wide / 2 + 0.45)
            foot.y = 0
            s.beam(foot, c + n * side * wide / 2 - UP * 0.5, 0.16, 0.16, IRON, (0.75, 0.62, 0.56))
            block((foot.x, 0.15, foot.z), (0.6, 0.5, 0.6), "concrete_worn")
            s.solid((foot.x, c.y / 2, foot.z), (0.45, c.y, 0.45))
        for f in (0.3, 0.62):
            h = c.y * f
            g = lambda y: n * (wide / 2 + 0.45 * (1 - y / c.y))
            base = Vector((c.x, 0, c.z))
            s.beam(base + g(h) + UP * h, base - g(h) + UP * h, 0.08, 0.1, IRON)
            s.beam(base + g(h) + UP * h, base - g(h + c.y * 0.3) + UP * (h + c.y * 0.3), 0.06, 0.06, IRON, lods=NEAR)


def truss(x0, x1, z, y, rise, mat="timber_dark", along="x"):
    """Cabriada a la vista."""
    at = (lambda a, h: (a, h, z)) if along == "x" else (lambda a, h: (z, h, a))
    m = (x0 + x1) / 2
    s.beam(at(x0, y), at(x1, y), 0.12, 0.2, mat)
    for e in (x0, x1):
        s.beam(at(e, y + 0.05), at(m, y + rise), 0.12, 0.17, mat)
        s.beam(at((e + m) / 2, y + rise / 2), at(m + (e - m) * 0.08, y + 0.1), 0.09, 0.1, mat)
    s.beam(at(m, y), at(m, y + rise), 0.12, 0.12, mat)


def crate(x, z, y=0.0, w=0.9, h=0.7, d=0.7, yaw=0.0):
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0), (w - 0.06, h - 0.04, d - 0.06), "timber_dark", (0.5, 0.48, 0.45), BOTH)
    for side in (-1, 1):
        for i in range(4):
            s.box((0, h * (i + 0.5) / 4, side * d / 2), (w, h / 4 - 0.02, 0.022), "planks_weathered", s.tint(0.15, 0.85), NEAR)
            s.box((side * w / 2, h * (i + 0.5) / 4, 0), (0.022, h / 4 - 0.02, d), "planks_weathered", s.tint(0.15, 0.85), NEAR)
        for sx in (-1, 1):
            s.box((sx * (w / 2 - 0.05), h / 2, side * (d / 2 + 0.02)), (0.09, h, 0.02), "planks_weathered", s.tint(0.12, 0.75), NEAR)
    for i in range(4):
        s.box((0, h, d * ((i + 0.5) / 4 - 0.5)), (w, 0.022, d / 4 - 0.015), "planks_weathered", s.tint(0.15, 0.9), NEAR)
    s.solid((0, h / 2, 0), (w, h, d))
    s.pop()


def pallet(x, z, y=0.0, yaw=0.0, count=1):
    s.push(x, y, z, yaw)
    for k in range(count):
        for i in range(6):
            s.box((-0.5 + i * 0.2, 0.115 + 0.13 * k, 0), (0.12, 0.022, 1.0), "planks_weathered", lods=NEAR if i % 2 else BOTH)
        for z1 in (-0.45, 0, 0.45):
            s.box((0, 0.055 + 0.13 * k, z1), (1.12, 0.09, 0.09), "planks_weathered", lods=BOTH if k == 0 else NEAR)
    s.solid((0, 0.065 * count, 0), (1.12, 0.13 * count, 1.0))
    s.pop()


DRUMS = [(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6), (0.5, 0.56, 0.42)]


def drums(rows, y=0.0):
    for x, z, *l in rows:
        s.drum(x, z, y, l[0] if l else None, IRON if R.random() < 0.5 else "metal_painted", R.choice(DRUMS))


# --- Nave principal: x -3..9, z -20..6 -----------------------------------------------------------------------------------
X0, X1, Z0, Z1, EAVE = -3.0, 9.0, -20.0, 6.0, 9.4
LX0, LX1, LLOW, LHIGH, RIDGE = 0.4, 5.6, 11.3, 13.0, 14.3
MEZZ, MZ = 4.65, -11.0
s.chunk("c00")
bays = [Z1 - 2.6 - i * 5.2 for i in range(5)]
low = lambda c, start: (abs(c - start) - 1.05, 1.5, abs(c - start) + 1.05, 4.0)
high = lambda c, start: (abs(c - start) - 1.15, 5.5, abs(c - start) + 1.15, 8.5)
wall((X0, Z1), (X1, Z1), 0, EAVE, [(1.0, 5.6, 3.3, 8.5), (4.85, 5.6, 7.15, 8.5), (8.7, 5.6, 11.0, 8.5)], [(3.2, 0, 6.2, 3.5)])
# Donde entran las cintas hay un paso a la altura de la pasarela de adentro.
rewall(71, (X1, Z1), (X1, Z0), 0, EAVE, ([low(c, Z1) for c in bays[1:]] + [high(c, Z1) for c in bays],),
       ([low(c, Z1) for c in bays[1:]] + [(0.75, 5.5, 2.95, 8.5)] + [high(c, Z1) for c in bays[1:]], [(3.4, 6.55, 4.8, 8.85)]))
s.chunk("c01")
wall((X1, Z0), (X0, Z0), 0, EAVE, [(1.6, 5.6, 3.9, 8.5), (8.1, 5.6, 10.4, 8.5)], [(4.8, 0, 7.0, 3.0)])
rewall(72, (X0, Z0), (X0, Z1), 0, EAVE, ([low(c, Z0) for c in bays[1:4]] + [high(c, Z0) for c in bays],),
       ([low(c, Z0) for c in bays[1:4]] + [high(c, Z0) for c in bays[1:]], [(22.5, 6.15, 23.9, 8.45)]))
for i in range(6):
    z = Z1 - 0.32 - i * (Z1 - Z0 - 0.64) / 5
    pilaster(X1 + 0.2, z, 0, EAVE - 0.05, (1, 0))
    pilaster(X0 - 0.2, z, 0, EAVE - 0.05, (-1, 0))
for x in (X0 + 0.35, X0 + 4.08, X0 + 7.92, X1 - 0.35):
    pilaster(x, Z1 + 0.2, 0 if x < 0 or x > 6 else 3.9, EAVE - 0.05, (0, 1))
    pilaster(x, Z0 - 0.2, 0, EAVE - 0.05, (0, -1))
for sx, sz in ((1, 1), (-1, 1), (1, -1)):
    corner((X1 if sx > 0 else X0) + sx * 0.38, (Z1 if sz > 0 else Z0) + sz * 0.38, sx, sz, 1.0, EAVE - 0.4)
cornice((X0, Z1), (X1, Z1), EAVE)
cornice((X1, Z1), (X1, Z0), EAVE)
cornice((X0, Z0), (X0, Z1), EAVE)
cornice((X1, Z0), (X0, Z0), EAVE)
# Faja de hormigon entre pisos y zocalo.
for a, b in (((X1 + 0.23, 4.85, Z1), (X1 + 0.23, 4.85, Z0)), ((X0 - 0.23, 4.85, Z0), (X0 - 0.23, 4.85, Z1)), ((X0, 4.85, Z1 + 0.23), (X1, 4.85, Z1 + 0.23))):
    s.beam(a, b, 0.12, 0.28, "concrete_worn", (0.72, 0.7, 0.68))
for a, b in (((X1 + 0.24, 0.3, Z1), (X1 + 0.24, 0.3, Z0)), ((X0 - 0.24, 0.3, Z0), (X0 - 0.24, 0.3, Z1))):
    s.beam(a, b, 0.14, 0.7, "concrete_mossy", (0.8, 0.8, 0.8))
# Remiendos de chapa sobre el ladrillo.
for z, y, w, h in ((-1.2, 0.6, 1.7, 3.2), (-9.1, 5.0, 1.7, 2.6), (-16.9, 1.0, 2.5, 3.4)):
    for i in range(round(w / 0.84)):
        s.sheet((X1 + 0.26 + 0.01 * i, y + R.uniform(-0.1, 0.1), z - i * 0.82), (0, R.uniform(-0.02, 0.02), -0.86), (0, h, 0), s.pick_sheet(0.5), curl=0.08)

# Techo: faldones bajos, lucernario y sus frentes de chapa.
s.chunk("c02")
s.sheet_roof((LX1 - 0.1, LLOW, Z1 + 0.6), (0, 0, Z0 - Z1 - 1.2), (X1 - LX1 + 0.85, EAVE + 0.45 - LLOW, 0), missing=0.02, rust=0.55)
s.sheet_roof((LX0 + 0.1, LLOW, Z1 + 0.6), (0, 0, Z0 - Z1 - 1.2), (X0 - LX0 - 0.85, EAVE + 0.45 - LLOW, 0), missing=0.02, rust=0.55)
s.chunk("c03")
MID = (LX0 + LX1) / 2
for e in (-1, 1):
    lantern_roof = lambda skip=(): s.sheet_roof((MID, RIDGE, Z1 + 0.9), (0, 0, Z0 - Z1 - 1.8), (e * (LX1 - MID + 0.5), LHIGH - 0.15 - RIDGE, 0), missing=0.025, rust=0.45, skip=skip)
    if e > 0:
        lantern_roof()
        continue
    with s.discard():
        lantern_roof()
    with s.aside(73):  # la claraboya rota: por ahí se baja a la nave
        lantern_roof([(i, k) for i in (9, 10, 11, 12) for k in range(2)])
s.beam((MID, RIDGE + 0.03, Z1 + 0.9), (MID, RIDGE + 0.03, Z0 - 0.9), 0.4, 0.05, IRON)
glass = [(1.2 + i * 3.1, LLOW + 0.45, 3.3 + i * 3.1, LHIGH - 0.35) for i in range(8)]
s.sheet_wall((LX1, Z1), (LX1, Z0), LLOW - 0.15, LHIGH, glass, out=-1, rust=0.35, solid=False)
with s.discard():
    s.sheet_wall((LX0, Z0), (LX0, Z1), LLOW - 0.15, LHIGH, glass, out=-1, rust=0.35, solid=False)
with s.aside(74):
    s.sheet_wall((LX0, Z0), (LX0, Z1), LLOW - 0.15, LHIGH, [*glass[:5], (*glass[5][:1], LLOW - 0.15, glass[5][2], LHIGH), *glass[6:]], out=-1, rust=0.35, solid=False)
for h in glass:
    s.window((LX1, Z1 - h[0]), (LX1, Z1 - h[2]), h[1], h[3], 5, 2, 0.6, IRON)
    if h != glass[5]:
        s.window((LX0, Z0 + h[0]), (LX0, Z0 + h[2]), h[1], h[3], 5, 2, 0.6, IRON)
        continue
    with s.discard():
        s.window((LX0, Z0 + h[0]), (LX0, Z0 + h[2]), h[1], h[3], 5, 2, 0.6, IRON)
gable = lambda t: RIDGE - 0.1 - abs(t - 0.5) * 2 * (RIDGE - LHIGH)
for z, e in ((Z1 + 0.05, -1), (Z0 - 0.05, 1)):
    hole = [(1.2, 11.2, 4.0, 13.0)]
    s.sheet_wall((LX0, z), (LX1, z), EAVE + 0.3, 0, hole, out=e, rust=0.3, solid=False, top=gable, missing=0.04)
    s.window((LX0 + 1.2, z), (LX0 + 4.0, z), 11.2, 13.0, 4, 3, 0.9, "timber_dark")
    s.sheet_wall((LX1, z), (X1, z), EAVE + 0.3, 0, (), out=e, rust=0.5, solid=False, top=lambda t: LLOW - 0.08 - t * (LLOW - EAVE - 0.35))
    s.sheet_wall((X0, z), (LX0, z), EAVE + 0.3, 0, (), out=e, rust=0.5, solid=False, top=lambda t: EAVE + 0.35 + t * (LLOW - EAVE - 0.43))
    for a, b in (((MID, RIDGE - 0.02), (LX1 + 0.45, LHIGH - 0.2)), ((MID, RIDGE - 0.02), (LX0 - 0.45, LHIGH - 0.2)), ((LX1, LLOW), (X1 + 0.8, EAVE + 0.4)), ((LX0, LLOW), (X0 - 0.8, EAVE + 0.4))):
        s.beam((a[0], a[1], z - e * 0.6), (b[0], b[1], z - e * 0.6), 0.05, 0.24, "planks_weathered", s.tint(0.1, 0.8))
for i in range(6):
    truss(X0 + 0.2, X1 - 0.2, Z1 - 2.6 - i * 4.2, EAVE - 0.1, 1.9, IRON)
for z, h, r in ((2.0, 1.5, 0.17), (-8.0, 1.2, 0.3), (-15.0, 1.3, 0.22)):
    s.tube((MID + 0.6, RIDGE - 0.5, z), (MID + 0.6, RIDGE + h, z), r, sides=14, mat=IRON, caps=False)
    s.tube((MID + 0.6, RIDGE + h + 0.12, z), (MID + 0.6, RIDGE + h + 0.34, z), r * 1.7, 0.03, sides=14, mat=IRON)
# Canaletas y bajadas.
s.beam((X1 + 0.95, EAVE + 0.28, Z1 + 0.6), (X1 + 0.95, EAVE + 0.2, Z0 - 0.6), 0.16, 0.13, IRON)
for z in (Z1 - 5.1, Z1 - 15.4):
    pipe([(X1 + 0.95, EAVE + 0.2, z), (X1 + 0.95, EAVE - 0.35, z), (X1 + 0.48, EAVE - 0.7, z), (X1 + 0.48, 0.3, z)], 0.06, sides=8, flange=False)

# Adentro: piso, columnas, rieles con ganchos, mesadas, camara fria, escalera y entrepiso con oficina.
s.chunk("c04")
for i in range(4):
    for k in range(9):
        z = Z1 - 0.2 - (k + 0.5) * 2.85
        s.box((X0 + 0.2 + (i + 0.5) * 2.9, 0.0 + R.uniform(-0.008, 0), z), (2.88, 0.3, 2.83), "concrete_worn", s.tint(0.1, 0.72), BOTH, step=1.4, skip=("-y",))
s.solid((MID, 0, -7), (11.8, 0.3, 26.2))
for z in (1.5, -3.5, -8.5, -13.5, -18.0):
    for x in (-0.2, 6.0):
        s.tube((x, 0.1, z), (x, 4.4, z), 0.11, sides=14, mat=IRON)
        for y, r in ((0.2, 0.19), (4.2, 0.17)):
            s.tube((x, y, z), (x, y + 0.12, z), r, sides=14, mat=IRON, lods=NEAR)
        s.solid((x, 2.3, z), (0.26, 4.4, 0.26))
    s.beam((X0 + 0.2, 4.42, z), (X1 - 0.2, 4.42, z), 0.18, 0.3, IRON, (0.8, 0.66, 0.6))
for x in (1.2, 2.6, 4.4):
    s.beam((x, 3.95, 5.0), (x, 3.95, -13.2), 0.05, 0.12, IRON, (0.6, 0.55, 0.52))
    for z in (1.5, -3.5, -8.5):
        s.beam((x, 3.98, z), (x, 4.4, z), 0.05, 0.05, IRON, lods=NEAR)
    for i in range(13):
        z = 4.2 - i * 1.3 + R.uniform(-0.3, 0.3)
        if R.random() < 0.2:
            continue
        a = R.uniform(-0.06, 0.06)
        s.tube((x - 0.02, 3.88, z), (x + 0.02, 3.88, z), 0.07, sides=10, mat=IRON, lods=NEAR)
        prev = Vector((x, 3.85, z))
        for p in [(a * 0.6, 3.3, 0), (a, 2.75, 0)] + [(a + 0.09 - 0.09 * math.cos(t), 2.7 - 0.11 * math.sin(t), 0) for t in (0.5, 1.2, 1.9, 2.6, 3.3)]:
            q = Vector((x + p[0], p[1], z))
            s.tube(prev, q, 0.012, sides=5, mat=IRON, caps=False, lods=NEAR)
            prev = q
for z in (0.6, -2.6, -6.4):  # mesadas de chapa contra la izquierda
    s.box((-1.7, 1.02, z), (1.0, 0.05, 2.3), "metal_painted", (0.62, 0.66, 0.68), BOTH, step=0.6)
    s.box((-1.7, 0.42, z), (0.9, 0.03, 2.1), "metal_painted", (0.5, 0.52, 0.54), NEAR)
    for sx in (-0.42, 0.42):
        for sz in (-1.05, 1.05):
            s.tube((-1.7 + sx, 0.15, z + sz), (-1.7 + sx, 1.0, z + sz), 0.025, sides=6, mat=IRON, caps=False)
    s.box((-2.18, 1.15, z), (0.03, 0.24, 2.3), "metal_painted", (0.6, 0.63, 0.66), NEAR)
    s.solid((-1.7, 0.6, z), (1.0, 0.95, 2.3))
# Camara fria debajo del entrepiso: tabiques revocados y, donde estaba la puerta gruesa, la de seguridad.
CX, CZ = 2.4, -13.9
for c, w in (((X0 + 0.65, 2.15, CZ), (0.9, 4.0, 0.3)), ((0.5 + 1.0, 2.15, CZ), (1.8, 4.0, 0.3)), ((-0.65, 3.5, CZ), (2.5, 1.3, 0.3)), ((CX, 2.15, -16.8), (0.3, 4.0, 6.0))):
    s.box(c, w, "plaster_damp", (0.86, 0.88, 0.88), BOTH, solid=True)
with s.discard():
    for k in range(5):
        s.box((0, 0, 0), (1, 1, 1), IRON, None if k else (1, 1, 1), NEAR)
with s.aside(61):
    DX = -1.3  # la columna de z -13,5 queda al costado del paso
    for x0, x1, lo, hi in ((DX + 0.6, 0.6, FLOOR, 2.85), (DX - 0.6, DX + 0.6, FLOOR + 2.2, 2.85)):
        s.box(((x0 + x1) / 2, (lo + hi) / 2, CZ), (x1 - x0, hi - lo, 0.3), "plaster_damp", (0.80, 0.83, 0.83), BOTH, step=0.5, solid=True)
    # Hasta el entrepiso, y la rendija contra el porton de atras.
    s.box(((X0 + 0.2 + CX) / 2, 4.32, CZ), (CX - X0 - 0.2, 0.36, 0.3), "plaster_damp", (0.78, 0.8, 0.8), BOTH, solid=True)
    s.box((CX, 4.32, -16.8), (0.3, 0.36, 6.0), "plaster_damp", (0.78, 0.8, 0.8), BOTH, solid=True)
    block((2.2, 1.5, -20.0), (0.46, 3.0, 0.42), solid=True)
    s.push(DX, FLOOR, CZ, math.pi)
    doorway(s, BLUE, 0.15, 0.15, SWITCH_SEC)
    s.pop()
    s.fixture(MILITARY, 1, (-2.46, FLOOR, -16.6), -math.pi / 2)
    s.fixture(MILITARY, 1, (-1.55, FLOOR, -19.46), math.pi)
    s.fixture(MILITARY, 1, (1.15, FLOOR, -19.46), math.pi)
    high = table(s, 1.9, FLOOR, -16.6, 1.1, 0.62, 0.8, math.pi / 2)
    s.fixture(PICKUP, RED, (1.85, high, -16.5), 1.9)
    s.lantern(0.6, 2.75, -16.8, reach=9.0)
    s.room((-0.275, 2.3, -16.925), (5.05, 4.3, 5.75))
for x in (-1.9, -0.4, 1.1):
    s.beam((x, 3.6, -14.3), (x, 3.6, -19.6), 0.05, 0.1, IRON)
    for z in (-15.2, -16.4, -17.8):
        s.tube((x, 3.55, z), (x, 2.7, z), 0.012, sides=5, mat=IRON, caps=False, lods=NEAR)
        s.beam((x - 0.1, 2.66, z), (x + 0.06, 2.6, z), 0.02, 0.02, IRON, lods=NEAR)
for i in range(6):
    s.tube((X0 + 0.32, 1.2 + i * 0.32, -14.5), (X0 + 0.32, 1.2 + i * 0.32, -19.5), 0.04, sides=8, mat="metal_painted", tint=(0.75, 0.8, 0.82), lods=NEAR)
# Entrepiso con hueco para la escalera (x 6.9..8.7, z -5.4..-11).
s.chunk("c05")
for k in range(9):
    z = MZ - (k + 0.5) * 0.97
    s.box((MID, MEZZ - 0.05, z), (11.6, 0.1, 0.95), "planks_weathered", s.tint(0.14, 0.7), BOTH, step=2.0)
s.solid((MID, MEZZ - 0.1, (MZ + Z0 + 0.2) / 2), (11.6, 0.2, MZ - Z0 - 0.2))
s.beam((X0 + 0.2, MEZZ - 0.22, MZ), (X1 - 0.2, MEZZ - 0.22, MZ), 0.14, 0.3, IRON)
STEPS = 18
rise, run = (MEZZ - FLOOR) / STEPS, 0.3
for i in range(STEPS):
    y, z = FLOOR + rise * (i + 1), MZ + run * (STEPS - 1 - i) + run / 2
    s.box((7.9, y - 0.02, z), (1.3, 0.04, run + 0.03), IRON, (0.7, 0.62, 0.58), BOTH)
    s.solid((7.9, y - 0.1, z), (1.3, 0.2, run + 0.02))
for x in (7.22, 8.58):
    s.beam((x, FLOOR, MZ + run * STEPS), (x, MEZZ - 0.1, MZ), 0.06, 0.28, IRON)
    s.beam((x, FLOOR + 1.1, MZ + run * STEPS), (x, MEZZ + 1.0, MZ), 0.045, 0.045, IRON)
    for i in range(0, STEPS, 3):
        y, z = FLOOR + rise * (i + 1), MZ + run * (STEPS - 1 - i)
        s.tube((x, y, z), (x, y + 1.05, z), 0.018, sides=6, mat=IRON, caps=False, lods=NEAR)
with s.discard():
    rail([(X0 + 0.3, MEZZ, MZ + 0.02), (7.15, MEZZ, MZ + 0.02)])
with s.aside(75):  # a la izquierda sigue la pasarela
    rail([(-1.35, MEZZ, MZ + 0.02), (7.15, MEZZ, MZ + 0.02)])
# Oficina: tabique de tablas y ventanas.
for a, b, holes in (((-2.8, -15.0), (4.0, -15.0), [(0.8, MEZZ + 1.0, 2.8, MEZZ + 2.2), (4.6, MEZZ, 5.7, MEZZ + 2.2)]), ((4.0, -15.0), (4.0, -19.8), [(1.4, MEZZ + 1.0, 3.4, MEZZ + 2.2)])):
    d = (Vector((b[0], 0, b[1])) - Vector((a[0], 0, a[1])))
    L = d.length
    d /= L
    for x0, lo, x1, hi in cut([(0, MEZZ, L, MEZZ + 2.8)], holes):
        k = max(1, round((x1 - x0) / 0.24))
        for i in range(k):
            c = Vector((a[0], 0, a[1])) + d * (x0 + (i + 0.5) * (x1 - x0) / k)
            w = (x1 - x0) / k - 0.006
            s.box((c.x, (lo + hi) / 2, c.z), (w if d.x else 0.05, hi - lo, 0.05 if d.x else w), "planks_weathered", s.tint(0.12, 0.72), BOTH if k < 4 else NEAR)
        c = Vector((a[0], 0, a[1])) + d * (x0 + x1) / 2
        s.box((c.x, (lo + hi) / 2, c.z), ((x1 - x0) if d.x else 0.02, hi - lo, 0.02 if d.x else (x1 - x0)), "planks_weathered", (0.6, 0.6, 0.6), FAR)
    h = holes[0]
    p, q = Vector((a[0], 0, a[1])) + d * h[0], Vector((a[0], 0, a[1])) + d * h[2]
    s.window((p.x, p.z), (q.x, q.z), h[1], h[3], 3, 2, 0.5)
    s.wall_boxes(Vector((a[0], 0, a[1])), d, L, MEZZ, MEZZ + 2.8, holes, 0.14)
s.box((-1.6, MEZZ + 0.76, -18.6), (1.7, 0.06, 0.85), "planks_weathered", None, BOTH, solid=True)
for sx in (-0.72, 0.72):
    s.box((-1.6 + sx, MEZZ + 0.37, -18.6), (0.1, 0.74, 0.75), "planks_weathered", lods=BOTH)
s.solid((-1.6, MEZZ + 0.4, -18.6), (1.7, 0.8, 0.85))
s.box((1.6, MEZZ + 0.7, -19.4), (0.9, 1.4, 0.5), "metal_painted", (0.45, 0.52, 0.5), BOTH, solid=True)
for y in (0.28, 0.72, 1.14):
    s.box((1.6, MEZZ + y, -19.14), (0.8, 0.4, 0.02), "metal_painted", (0.52, 0.6, 0.57), NEAR)
s.lantern(4.4, 3.45, -6.0, reach=12.0)
s.lantern(0.9, MEZZ + 2.1, -17.4, reach=8.0)

# --- Anexo de chapa con porton, delante de la nave: x -2.5..7.5, z 6.2..11.6 ------------------------------------------------
s.chunk("c06")
AX0, AX1, AZ0, AZ1 = -2.5, 7.6, 6.3, 11.6
slope = lambda z: 5.0 - (z - AZ0) * 0.27
door = [(2.9, 0, 5.9, 3.1), (0.7, 1.4, 2.0, 2.5), (7.2, 1.4, 9.2, 2.6)]
s.sheet_wall((AX0, AZ1), (AX1, AZ1), 0.5, slope(AZ1) - 0.05, door, out=-1, rust=0.4)
s.sheet_wall((AX1, AZ1), (AX1, AZ0), 0.5, 0, [(1.5, 1.4, 3.2, 2.6)], out=-1, rust=0.4, top=lambda t: slope(AZ1) + t * (slope(AZ0) - slope(AZ1)) - 0.05)
s.sheet_wall((AX0, AZ0), (AX0, AZ1), 0.5, 0, (), out=-1, rust=0.5, top=lambda t: slope(AZ0) + t * (slope(AZ1) - slope(AZ0)) - 0.05)
s.window((AX0 + 0.7, AZ1), (AX0 + 2.0, AZ1), 1.4, 2.5, 4, 3, 0.6, IRON)
s.window((AX0 + 7.2, AZ1), (AX0 + 9.2, AZ1), 1.4, 2.6, 6, 3, 0.6, IRON)
s.window((AX1, AZ1 - 1.5), (AX1, AZ1 - 3.2), 1.4, 2.6, 5, 3, 0.6, IRON)
for a, b in (((AX0, AZ1), (AX0 + 2.9, AZ1)), ((AX0 + 5.9, AZ1), (AX1, AZ1)), ((AX1, AZ1), (AX1, AZ0)), ((AX0, AZ1), (AX0, AZ0))):
    c, w = ((a[0] + b[0]) / 2, 0.25, (a[1] + b[1]) / 2), (abs(a[0] - b[0]) + 0.24, 0.62, abs(a[1] - b[1]) + 0.24)
    s.box(c, w, "concrete_mossy", None, BOTH, solid=True)
s.sheet_roof((AX0 - 0.4, slope(AZ0) + 0.12, AZ0 - 0.05), (AX1 - AX0 + 0.9, 0, 0), (0, -0.27 * 5.9, 5.9), missing=0.02, rust=0.65)
for i in range(7):
    x = AX0 + 0.1 + i * (AX1 - AX0 - 0.2) / 6
    s.beam((x, slope(AZ0) - 0.08, AZ0), (x, slope(AZ1 + 0.5) - 0.08, AZ1 + 0.5), 0.09, 0.15, "timber_dark")
s.push(AX0 + 7.45, 0.1, AZ1 + 0.18)  # hoja corrediza, corrida a un lado
for i in range(3):
    s.sheet((-1.35 + i * 0.86, 0.1, 0.05), (0.9, 0, 0), (0, 2.95, 0), s.pick_sheet(0.35), curl=0.06)
for y in (0.2, 1.5, 3.0):
    s.box((-0.05, y, 0.09), (2.65, 0.1, 0.04), IRON, lods=BOTH)
s.beam((-1.3, 0.25, 0.09), (1.2, 2.95, 0.09), 0.03, 0.09, IRON, lods=NEAR)
s.pop()
s.beam((AX0 + 2.6, 3.28, AZ1 + 0.2), (AX1 + 0.9, 3.28, AZ1 + 0.2), 0.05, 0.09, IRON)
s.solid((AX0 + 7.45, 1.6, AZ1 + 0.22), (2.7, 3.1, 0.12))
s.box((MID, 0.0, 8.95), (10.0, 0.28, 5.4), "concrete_worn", s.tint(0.05, 0.75), BOTH, step=1.2)
s.solid((MID, 0.0, 8.95), (10.0, 0.28, 5.4))
drums([(-1.6, 7.2), (-1.0, 7.0), (-1.7, 7.9), (6.8, 7.1)], 0.14)
crate(6.7, 8.6, 0.14, yaw=0.1)
s.lantern(AX0 + 4.4, 3.55, AZ1 + 0.75, (0.0, -0.7), 12.0)

# --- Grua portico: viga por z 5.8..23 en x = 5 --------------------------------------------------------------------------
s.chunk("c07")
GX, GY, G0, G1, GL = 5.0, 9.1, 6.2, 23.5, (16.2, 19.4)
rusty = lambda: s.tint(0.1, 0.92)
for sx in (-0.75, 0.75):
    s.box((GX + sx, GY, (G0 + G1) / 2), (0.05, 0.95, G1 - G0), IRON, rusty(), BOTH, step=1.2)
    for y in (-0.5, 0.5):
        s.box((GX + sx, GY + y, (G0 + G1) / 2), (0.36, 0.07, G1 - G0), IRON, rusty(), BOTH, step=1.6)
    for i in range(18):
        z = G0 + 0.3 + i * (G1 - G0 - 0.6) / 17
        s.box((GX + sx, GY, z), (0.3, 0.9, 0.035), IRON, rusty(), NEAR)
    s.box((GX + sx, GY + 0.57, (G0 + G1) / 2), (0.08, 0.1, G1 - G0), IRON, (0.6, 0.55, 0.52), BOTH, step=3)
    for i in range(12):
        z = G0 + 0.8 + i * 1.42
        s.box((GX + sx * 1.5, GY + 0.42, z), (0.75, 0.05, 1.4), "planks_weathered", s.tint(0.15, 0.7), BOTH)
        s.beam((GX + sx * 1.24, GY + 0.36, z), (GX + sx * 1.95, GY + 0.36, z), 0.05, 0.07, IRON, lods=NEAR)
        s.beam((GX + sx * 1.24, GY - 0.35, z), (GX + sx * 1.9, GY + 0.34, z), 0.04, 0.05, IRON, lods=NEAR)
    rail([(GX + sx * 2.0, GY + 0.45, G0 + 0.1), (GX + sx * 2.0, GY + 0.45, G1)], solid=False)
for z in (G0 + 0.2, 9.5, 13.0, GL[0], GL[1], G1 - 0.1):
    s.box((GX, GY, z), (1.5, 0.8, 0.16), IRON, rusty())
rail([(GX - 1.5, GY + 0.45, G1), (GX + 1.5, GY + 0.45, G1)], solid=False)
foot = lambda sx, k: Vector((GX + sx * 2.5, 0.75, GL[k] + (k * 2 - 1) * 0.9))
top = lambda sx, k: Vector((GX + sx * 0.85, GY - 0.5, GL[k]))
for k in (0, 1):
    for sx in (-1, 1):
        a, b = foot(sx, k), top(sx, k)
        for off in (-0.17, 0.17):
            s.beam(a + Vector((0, 0, off)), b + Vector((0, 0, off)), 0.36, 0.06, IRON, rusty())
        s.beam(a, b, 0.06, 0.34, IRON, rusty())
        n = 14
        for i in range(n):
            p = a.lerp(b, (i + 0.5) / n)
            s.box(p, (0.34, 0.05, 0.36), IRON, rusty(), NEAR)
        s.solid((a.lerp(b, 0.16).x, 1.3, a.z), (0.75, 2.6, 0.6))
        for i in range(3):
            t = 0.236 + (1.0 - 0.236) * (i + 0.5) / 3
            p = a.lerp(b, t)
            s.solid((p.x, p.y, p.z), (0.65, 2.04, 0.52))
    for t in (0.2, 0.52, 0.8):
        s.beam(foot(-1, k).lerp(top(-1, k), t), foot(1, k).lerp(top(1, k), t), 0.14, 0.18, IRON, rusty())
    for t, v in ((0.2, 0.52), (0.52, 0.8)):
        s.beam(foot(-1, k).lerp(top(-1, k), t), foot(1, k).lerp(top(1, k), v), 0.09, 0.09, IRON, rusty())
        s.beam(foot(1, k).lerp(top(1, k), t), foot(-1, k).lerp(top(-1, k), v), 0.09, 0.09, IRON, rusty())
for sx in (-1, 1):  # testeros con ruedas sobre su riel
    for t, v in ((0.0, 0.0), (0.45, 0.45), (0.0, 0.45), (0.45, 0.9)):
        s.beam(foot(sx, 0).lerp(top(sx, 0), t), foot(sx, 1).lerp(top(sx, 1), v), 0.14 if t == v else 0.08, 0.18 if t == v else 0.08, IRON, rusty())
    x = GX + sx * 2.5
    s.box((x, 0.68, sum(GL) / 2), (0.5, 0.34, 6.4), IRON, rusty(), BOTH)
    for z in (GL[0] - 1.35, GL[0] - 0.5, GL[1] + 0.5, GL[1] + 1.35):
        s.tube((x - 0.1, 0.42, z), (x + 0.1, 0.42, z), 0.27, sides=18, mat=IRON)
        s.tube((x - 0.28, 0.42, z), (x + 0.28, 0.42, z), 0.07, sides=8, mat=IRON, lods=NEAR)
        s.box((x, 0.6, z), (0.56, 0.4, 0.3), IRON, (0.7, 0.52, 0.44), NEAR)
    s.box((x, 0.16, sum(GL) / 2), (0.14, 0.12, 12.5), IRON, (0.6, 0.55, 0.52), BOTH)
    s.solid((x, 0.5, sum(GL) / 2), (0.55, 0.8, 6.4))
# Carro con sala de maquinas arriba, cabina colgada, cables y gancho.
s.chunk("c08")
hut = 17.6
s.box((GX, GY + 0.75, hut), (2.1, 0.16, 2.6), IRON, rusty())
for i in range(3):
    for sx in (-1, 1):
        o, u = ((GX + 0.95, GY + 0.82, hut + 1.15 - i * 0.77), (0, 0, -0.8)) if sx > 0 else ((GX - 0.95, GY + 0.82, hut - 1.15 + i * 0.77), (0, 0, 0.8))
        s.sheet(o, u, (0, 1.45 if i != 1 else 0.6, 0), "corrugated_rust")
for sz in (-1, 1):
    for i in range(2):
        o, u = ((GX - 0.95 + i * 0.95, GY + 0.82, hut + 1.15), (0.98, 0, 0)) if sz > 0 else ((GX + 0.95 - i * 0.95, GY + 0.82, hut - 1.15), (-0.98, 0, 0))
        s.sheet(o, u, (0, 1.45, 0), "corrugated_rust")
s.box((GX, GY + 1.5, hut), (1.7, 1.2, 2.0), "timber_dark", (0.18, 0.18, 0.18), BOTH)
s.box((GX, GY + 2.33, hut), (2.3, 0.08, 2.7), IRON, rusty())
cab = Vector((GX + 1.5, GY - 1.9, 14.6))
for c, w in (((0, -0.85, 0), (1.5, 0.08, 1.8)), ((0, 0.85, 0), (1.6, 0.08, 1.9)), ((0, -0.5, 0.88), (1.45, 0.65, 0.05)), ((0, -0.5, -0.88), (1.45, 0.65, 0.05)), ((0.72, -0.5, 0), (0.05, 0.65, 1.75)), ((-0.72, 0, 0), (0.05, 1.65, 1.75))):
    s.box(cab + Vector(c), w, "metal_painted", (0.62, 0.42, 0.32), BOTH, step=0.5)
s.window((cab.x - 0.7, cab.z + 0.88), (cab.x + 0.7, cab.z + 0.88), cab.y - 0.18, cab.y + 0.8, 3, 2, 0.4, IRON)
s.window((cab.x + 0.72, cab.z + 0.86), (cab.x + 0.72, cab.z - 0.86), cab.y - 0.18, cab.y + 0.8, 4, 2, 0.4, IRON)
for x, z in ((-0.6, -0.7), (-0.6, 0.7), (0.6, -0.7), (0.6, 0.7)):
    s.beam(cab + Vector((x, 0.85, z)), (cab.x + x * 0.8, GY + 0.36, cab.z + z), 0.07, 0.07, IRON)
hook = Vector((GX, 5.0, 12.4))
s.box((GX, GY + 0.72, hook.z), (1.2, 0.25, 1.3), IRON, rusty())
s.tube((GX - 0.5, GY + 1.05, hook.z), (GX + 0.5, GY + 1.05, hook.z), 0.3, sides=18, mat=IRON)
for dx, dz in ((-0.16, -0.1), (0.16, -0.1), (-0.16, 0.1), (0.16, 0.1)):
    s.tube((GX + dx, GY + 0.9, hook.z + dz), hook + Vector((dx * 0.8, 0.45, dz * 0.6)), 0.014, sides=5, mat="timber_dark", tint=(0.35, 0.33, 0.32), caps=False)
s.box(hook + Vector((0, 0.25, 0)), (0.46, 0.6, 0.12), "metal_painted", (0.72, 0.5, 0.22), BOTH)
for dx in (-0.08, 0.08):
    s.tube(hook + Vector((dx - 0.03, 0.32, 0)), hook + Vector((dx + 0.03, 0.32, 0)), 0.24, sides=18, mat=IRON)
prev = hook + Vector((0, -0.05, 0))
for i in range(12):
    t = -0.6 + i * 0.4
    q = hook + Vector((0.24 * math.sin(t) + 0.05, -0.48 + 0.24 * math.cos(t), 0))
    s.tube(prev, q, 0.055 * (1 - i / 22), sides=8, mat=IRON, caps=i == 11)
    prev = q
for z0, z1, x, sag in ((G1, 19.8, GX - 0.9, 1.0), (19.2, 15.6, GX + 0.95, 0.8), (14.0, 7.5, GX + 1.0, 1.5), (13.5, 6.5, GX - 1.0, 1.1), (22.5, G1 + 0.1, GX + 0.9, 1.6)):
    prev = None
    for i in range(13):
        t = i / 12
        q = Vector((x, GY - 0.5 - 4 * sag * t * (1 - t), z0 + (z1 - z0) * t))
        if prev:
            s.tube(prev, q, 0.022, sides=5, mat="timber_dark", tint=(0.2, 0.2, 0.2), caps=False)
        prev = q
ladder(GX - 1.9, GL[1] + 1.35, 0.8, GY - 0.3, (0, 1))

# --- Galpon abierto: x 13.4..23, z 13..20, cumbrera por x --------------------------------------------------------------
s.chunk("c09")
HX0, HX1, HZ0, HZ1, HE, HR = 13.2, 23.0, 13.0, 20.0, 3.1, 4.75
HM = (HZ0 + HZ1) / 2
for i, x in enumerate((13.4, 16.55, 19.7, 22.8)):
    for z in (HZ0 + 0.15, HZ1 - 0.15):
        lean = R.uniform(-0.05, 0.05)
        s.beam((x, 0, z), (x + lean, HE, z), 0.24, 0.24, IRON if i % 2 else "timber_dark", s.tint(0.1, 0.85))
        s.box((x, 0.18, z), (0.5, 0.5, 0.5), "concrete_worn", None, BOTH)
        s.solid((x, 1.6, z), (0.3, 3.2, 0.3))
        for e in (-1, 1):
            if HX0 < x + e * 0.8 < HX1:
                s.beam((x, HE - 0.9, z), (x + e * 0.8, HE - 0.05, z), 0.09, 0.11, "timber_dark")
    truss(HZ0 - 0.3, HZ1 + 0.3, x, HE, HR - HE - 0.1, along="z")
for z in (HZ0 + 0.15, HZ1 - 0.15):
    s.beam((HX0 - 0.4, HE - 0.02, z), (HX1 + 0.4, HE - 0.06, z), 0.17, 0.22, "timber_dark")
tan = (HR - HE) / (HM - HZ0 + 0.3)
for e in (-1, 1):
    for i in range(5):
        a = 0.1 + i * 0.95
        s.beam((HX0 - 0.6, HR - a * tan + 0.02, HM + e * a), (HX1 + 0.6, HR - a * tan + 0.02, HM + e * a), 0.08, 0.07, "timber_dark")
    s.sheet_roof((HX0 - 0.7, HR + 0.1, HM), (HX1 - HX0 + 1.4, 0, 0), (0, -tan * 4.5, e * 4.5), length=2.3, missing=0.03, rust=0.72)
s.beam((HX0 - 0.7, HR + 0.14, HM), (HX1 + 0.7, HR + 0.12, HM), 0.36, 0.05, IRON)
for x in (HX0 - 0.65, HX1 + 0.65):
    for e in (-1, 1):
        s.beam((x, HR + 0.02, HM), (x, HR - tan * 4.5 + 0.02, HM + e * 4.5), 0.05, 0.22, "planks_weathered", s.tint(0.1, 0.75))
# Muros bajos y chapas de cierre: el paso queda libre del frente al fondo por x 16.8..19.5.
for x0, x1, z in ((13.2, 16.4, HZ1), (19.9, 23.0, HZ0), (13.2, 16.4, HZ0)):
    s.box(((x0 + x1) / 2, 0.5, z), (x1 - x0, 1.1, 0.24), "concrete_mossy", None, BOTH, solid=True)
s.box((HX0, 0.5, HM), (0.24, 1.1, 6.9), "concrete_mossy", None, BOTH, solid=True)
for k in range(8):
    if k != 5:
        s.sheet((HX0 - 0.1, 0.75 + R.uniform(-0.1, 0.1), HZ0 + 0.1 + k * 0.85), (0, R.uniform(-0.03, 0.03), 0.88), (0, 2.2, 0), s.pick_sheet(0.45), curl=0.1)
s.solid((HX0, 1.85, (13.1 + 17.38) / 2), (0.2, 2.2, 17.38 - 13.1))
s.solid((HX0, 1.85, (18.20 + 19.93) / 2), (0.2, 2.2, 19.93 - 18.20))
for k in range(4):
    if k != 2:
        sy = 0.7 + R.uniform(-0.15, 0.1)
        dy = R.uniform(-0.04, 0.04)
        sh = R.uniform(1.4, 2.2)
        s.sheet((13.3 + k * 0.8, sy, HZ1 + 0.1), (0.84, dy, 0), (0, sh, 0), s.pick_sheet(0.4), curl=0.1)
        s.solid((13.3 + k * 0.8 + 0.42, sy + sh / 2, HZ1 + 0.1), (0.84, sh, 0.16))
    s.sheet((20.0 + k * 0.8, 0.6, HZ0 - 0.1), (0.84, R.uniform(-0.02, 0.02), 0), (0, 2.3, 0), s.pick_sheet(0.6))
s.sheet((15.9, 0.0, HZ1 + 0.75), (0.86, 0.02, 0.0), (0.05, 2.35, -0.55), "corrugated_grey")
s.solid((16.35, 1.18, HZ1 + 0.48), (0.88, 2.35, 0.25))
s.solid((21.6, 1.75, HZ0), (3.3, 2.4, 0.2))
s.box((18.1, -0.06, HM), (9.6, 0.2, 7.0), "concrete_worn", (0.55, 0.53, 0.5), BOTH, step=1.2)
s.lantern(18.4, 2.55, 17.6, reach=17.0, color=0xFFA850)
# Generador: bastidor de caño, tanque amarillo, motor y escape.
s.push(20.9, 0.06, HZ1 - 0.6, 0.12)
for sx in (-0.5, 0.5):
    pipe([(sx, 0.0, -0.32), (sx, 0.78, -0.32), (sx, 0.78, 0.32), (sx, 0.0, 0.32)], 0.025, sides=8, flange=False, bend=4)
for y, z in ((0.05, -0.32), (0.05, 0.32), (0.78, -0.3), (0.78, 0.3)):
    s.tube((-0.5, y, z), (0.5, y, z), 0.022, sides=6, mat=IRON, caps=False)
s.box((0, 0.63, 0), (0.86, 0.24, 0.5), "metal_painted", (0.95, 0.68, 0.14), BOTH, step=0.3)
s.box((0.16, 0.3, 0), (0.44, 0.38, 0.4), IRON, (0.4, 0.4, 0.4), BOTH)
s.tube((-0.42, 0.3, 0), (-0.08, 0.3, 0), 0.19, sides=16, mat="metal_painted", tint=(0.35, 0.36, 0.38))
s.tube((0.2, 0.3, 0.24), (0.42, 0.42, 0.3), 0.06, sides=10, mat=IRON, lods=NEAR)
s.solid((0, 0.4, 0), (1.05, 0.85, 0.7))
s.pop()
drums([(14.1, 14.0), (14.8, 13.9), (14.2, 14.7), (22.3, 14.1)])
crate(14.3, 17.6, 0.04, yaw=0.2)
crate(14.35, 17.6, 0.74, 0.7, 0.55, 0.6, 0.45)
pallet(14.5, 16.0, 0.04, 0.1, 4)

# --- Bloque de ladrillo con tanques, ciclon y chimeneas: x 11..22, z -13..-1 -----------------------------------------------
s.chunk("c10")
BX0, BX1, BZ0, BZ1, BH = 11.0, 22.0, -13.0, -1.0, 4.3
for a, b, holes, doors in (((BX0, BZ1), (BX1, BZ1), [(5.4, 1.5, 6.9, 3.2)], []), ((BX1, BZ1), (BX1, BZ0), [(1.2, 1.4, 2.9, 3.3), (4.6, 1.4, 6.3, 3.3), (8.0, 1.4, 9.7, 3.3)], []),
                           ((BX1, BZ0), (BX0, BZ0), [], []), ((BX0, BZ0), (BX0, BZ1), [], [])):
    passes = {(BX0, BZ1): [(2.0, 0, 4.0, 2.65)], (BX1, BZ0): [(5.2, 0, 6.8, 2.4)]}.get(a, [])
    rewall(76 + round(a[0] + a[1]), a, b, 0, BH, (holes, doors), (holes, passes), grid=(4, 4), broken=0.4)
    cornice(a, b, BH - 0.1)
s.solid(((BX0 + BX1) / 2, BH + 0.06, (BZ0 + BZ1) / 2), (BX1 - BX0 + 0.7, 0.32, BZ1 - BZ0 + 0.7))
s.box(((BX0 + BX1) / 2, BH + 0.1, (BZ0 + BZ1) / 2), (BX1 - BX0, 0.24, BZ1 - BZ0), "concrete_worn", (0.7, 0.7, 0.68), BOTH, step=1.5, skip=("-y",))
for x in (11.3, 14.8, 18.4, 21.7):
    pilaster(x, BZ1 + 0.2, 0, BH - 0.15, (0, 1), 0.5, 0.12)
for z in (-1.3, -5.0, -8.6, -12.7):
    pilaster(BX1 + 0.2, z, 0, BH - 0.15, (1, 0), 0.5, 0.12)
corner(BX1 + 0.34, BZ1 + 0.34, 1, 1, 0.6, BH - 0.4)
with s.discard():
    rail([(BX0 + 4, BH + 0.3, BZ1 + 0.1), (BX1 + 0.1, BH + 0.3, BZ1 + 0.1), (BX1 + 0.1, BH + 0.3, BZ0)], solid=False)
with s.aside(77):  # deja libre la llegada de la escalera
    rail([(BX0 + 4, BH + 0.22, BZ1 + 0.1), (BX1 + 0.1, BH + 0.22, BZ1 + 0.1), (BX1 + 0.1, BH + 0.22, more.LAND[1])])
    rail([(BX1 + 0.1, BH + 0.22, more.LAND[0]), (BX1 + 0.1, BH + 0.22, BZ0)])
s.chunk("c11")
for x, z, r, h in ((18.9, -4.3, 1.95, 6.0), (14.4, -4.9, 1.85, 5.4), (19.1, -9.6, 1.8, 5.2)):
    y0 = BH + 0.55
    s.tube((x, BH + 0.2, z), (x, y0, z), r + 0.22, sides=32, mat="concrete_worn")
    s.tube((x, y0, z), (x, y0 + h, z), r, sides=36, mat=IRON, tint=s.tint(0.08, 0.95), caps=False, rows=6)
    s.tube((x, y0 + h, z), (x, y0 + h + 0.42, z), r, 0.3, sides=36, mat=IRON, tint=(0.85, 0.75, 0.7))
    for i in range(7):
        y = y0 + 0.04 + i * (h - 0.08) / 6
        s.tube((x, y - 0.035, z), (x, y + 0.035, z), r + 0.03, sides=36, mat=IRON, tint=(0.75, 0.62, 0.56), caps=False, lods=NEAR)
    for i in range(18):
        a = 2 * math.pi * i / 18
        y = y0 + (i % 6) * h / 6
        s.beam((x + math.cos(a) * (r + 0.015), y, z + math.sin(a) * (r + 0.015)), (x + math.cos(a) * (r + 0.015), y + h / 6, z + math.sin(a) * (r + 0.015)), 0.05, 0.02, IRON, lods=NEAR)
    ring = [Vector((x + math.cos(2 * math.pi * i / 14) * (r + 0.05), y0 + h, z + math.sin(2 * math.pi * i / 14) * (r + 0.05))) for i in range(15)]
    for k, (p, q) in enumerate(zip(ring, ring[1:])):
        s.tube(p, p + UP * 0.95, 0.022, sides=5, mat=IRON, caps=False, lods=BOTH)
        if (x, k) in ((18.9, 4), (18.9, 5)):  # por acá entra la escalera caracol
            with s.discard():
                s.tube(p, q, 0.026, sides=6, mat=IRON, caps=False)
                s.tube(p, q, 0.018, sides=5, mat=IRON, caps=False, lods=NEAR)
            continue
        s.tube(p + UP * 0.95, q + UP * 0.95, 0.026, sides=6, mat=IRON, caps=False)
        s.tube(p + UP * 0.5, q + UP * 0.5, 0.018, sides=5, mat=IRON, caps=False, lods=NEAR)
with s.discard():
    ladder(18.9 + 2.15, -4.3, BH + 0.3, BH + 6.6, (1, 0))
ladder(14.4, -4.9 + 2.05, BH + 0.3, BH + 6.0, (0, 1))
pipe([(16.9, BH + 0.3, -3.2), (16.9, BH + 4.4, -3.2), (16.9, BH + 4.4, -6.5), (16.9, BH + 0.4, -6.5)], 0.22)
pipe([(18.9, BH + 1.3, -2.4), (18.9, BH + 1.3, -0.4), (18.9, 2.6, -0.4), (18.9, 2.6, 0.1), (18.9, 0.0, 0.1)], 0.24)
pipe([(12.4, 3.0, -0.8), (12.4, 3.0, -0.35), (17.0, 3.0, -0.35), (17.0, 0.0, -0.35)], 0.13)
s.push(13.6, BH + 1.0, -1.95)  # tanque acostado al borde
s.tube((-1.3, 0, 0), (1.3, 0, 0), 0.6, sides=24, mat=IRON, tint=(0.95, 0.75, 0.66), caps=False, rows=3)
for e in (-1, 1):
    s.tube((e * 1.3, 0, 0), (e * 1.55, 0, 0), 0.6, 0.3, sides=24, mat=IRON, tint=(0.85, 0.7, 0.6))
    s.box((e * 0.8, -0.5, 0), (0.25, 0.55, 1.0), "concrete_worn", None, BOTH)
s.pop()
# Ciclon: cuerpo, cono, patas y caño grueso que entra a la nave.
s.chunk("c12")
CYX, CYZ, CB = 12.6, -9.6, BH + 0.2
for sx in (-1, 1):
    for sz in (-1, 1):
        s.beam((CYX + sx * 1.35, CB, CYZ + sz * 1.35), (CYX + sx * 1.15, CB + 4.2, CYZ + sz * 1.15), 0.14, 0.14, IRON)
    for y in (0.3, 2.3):
        s.beam((CYX + sx * 1.3, CB + y, CYZ - 1.3), (CYX + sx * 1.2, CB + y + 1.9, CYZ + 1.3), 0.07, 0.07, IRON)
        s.beam((CYX - 1.3, CB + y, CYZ + sx * 1.3), (CYX + 1.3, CB + y + 1.9, CYZ + sx * 1.2), 0.07, 0.07, IRON)
    for y in (2.2, 4.2):
        s.beam((CYX + sx * 1.2, CB + y, CYZ - 1.3), (CYX + sx * 1.2, CB + y, CYZ + 1.3), 0.13, 0.13, IRON)
        s.beam((CYX - 1.3, CB + y, CYZ + sx * 1.2), (CYX + 1.3, CB + y, CYZ + sx * 1.2), 0.13, 0.13, IRON)
s.tube((CYX, CB + 0.9, CYZ), (CYX, CB + 4.0, CYZ), 0.28, 1.15, sides=28, mat=IRON, caps=False, rows=3)
s.tube((CYX, CB + 4.0, CYZ), (CYX, CB + 6.3, CYZ), 1.15, sides=28, mat=IRON, caps=False, rows=2)
s.tube((CYX, CB + 6.3, CYZ), (CYX, CB + 7.1, CYZ), 1.15, 0.45, sides=28, mat=IRON)
for y in (4.0, 5.2, 6.3):
    s.tube((CYX, CB + y - 0.05, CYZ), (CYX, CB + y + 0.05, CYZ), 1.2, sides=28, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False, lods=NEAR)
rail([(CYX + 1.3, CB + 4.25, CYZ - 1.3), (CYX + 1.3, CB + 4.25, CYZ + 1.3), (CYX - 1.3, CB + 4.25, CYZ + 1.3)], solid=False)
pipe([(CYX, CB + 7.0, CYZ), (CYX, CB + 8.6, CYZ), (CYX - 2.2, CB + 8.6, CYZ), (CYX - 2.2, 8.0, CYZ), (8.9, 8.0, CYZ)], 0.42, sides=20, bend=1.6)
s.solid((CYX, CB + 7.8, CYZ), (0.84, 1.65, 0.84))
s.solid((CYX - 1.1, CB + 8.6, CYZ), (2.4, 0.84, 0.84))
s.solid((CYX - 2.2, (CB + 8.6 + 8.0) / 2, CYZ), (0.84, CB + 8.6 - 8.0, 0.84))
s.solid((9.65, 8.0, CYZ), (1.7, 0.84, 0.84))
pipe([(CYX, CB + 1.0, CYZ), (CYX, CB + 0.55, CYZ), (CYX + 2.5, CB + 0.55, CYZ)], 0.26)
# Chimenea de chapa con zunchos y chimenea de ladrillo.
CH = Vector((11.9, 0, -16.2))
block((CH.x, 1.6, CH.z), (2.3, 3.3, 2.3), solid=True)
s.tube(CH + UP * 3.2, CH + UP * 27.5, 0.82, 0.62, sides=28, mat=IRON, tint=(0.9, 0.72, 0.64), caps=False, rows=14)
s.tube(CH + UP * 24.0, CH + UP * 25.3, 0.74, 0.71, sides=28, mat="metal_painted", tint=(0.78, 0.24, 0.17), caps=False, rows=1)
s.tube(CH + UP * 27.4, CH + UP * 3.2, 0.6, 0.6, sides=16, mat="timber_dark", tint=(0.1, 0.1, 0.1), caps=False, lods=NEAR)
s.tube(CH + UP * 27.4, CH + UP * 28.1, 0.62, 1.02, sides=28, mat=IRON, tint=(0.82, 0.66, 0.58), rows=1)
s.tube(CH + UP * 28.1, CH + UP * 28.4, 1.02, 0.78, sides=28, mat="metal_painted", tint=(0.76, 0.23, 0.16), caps=True, rows=1)
s.tube(CH + UP * 28.3, CH + UP * 30.2, 0.04, 0.025, sides=6, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
s.tube(CH + UP * 30.0, CH + UP * 30.25, 0.14, 0.06, sides=8, mat="lamp_glow", tint=(1, 0.32, 0.2))
for a, b, r in ((3.3, 11.8, 0.78), (11.8, 20.2, 0.72), (20.2, 28.0, 0.64)):
    for t in (0.0, math.pi / 4):
        s.solid((CH.x, (a + b) / 2, CH.z), (r * 1.5, b - a, r * 1.5), t)
s.solid((CH.x, 28.55, CH.z), (1.8, 0.9, 1.8))
for i in range(15):
    y = 3.5 + i * 1.72
    s.tube(CH + UP * (y - 0.06), CH + UP * (y + 0.06), 0.84 - i * 0.012, sides=28, mat=IRON, tint=(0.7, 0.55, 0.5), caps=False, lods=NEAR)
ladder(CH.x, CH.z + 0.95, 3.2, 16.4, (0, 1))
for sx in (-0.22, 0.22):
    s.tube((CH.x + sx, 16.4, CH.z + 0.95), (CH.x + sx, 26.2, CH.z + 0.95), 0.024, sides=6, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
for i in range(int((26.2 - 16.4) / 0.3)):
    y = 16.6 + i * 0.3
    s.tube((CH.x - 0.22, y, CH.z + 0.95), (CH.x + 0.22, y, CH.z + 0.95), 0.013, sides=5, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False, lods=NEAR)
KX, KZ = 5.2, -22.2
for i in range(7):
    w = 1.9 - i * 0.12
    block((KX, 1.0 + i * 2.1, KZ), (w, 2.1, w), tint=s.tint(0.06, 0.88))
for k in range(3):
    block((KX, 14.8 + k * 0.12, KZ), (1.2 + k * 0.12, 0.12, 1.2 + k * 0.12), step=2.0)
s.solid((KX, 7, KZ), (1.9, 14, 1.9))

# --- Cintas cubiertas ------------------------------------------------------------------------------------------------------
s.chunk("c13")
conveyor((9.1, 6.6, 1.9), (17.6, 3.0, 1.9), legs=(0.62,), gate=(-1, (5, 6)))
block((18.3, 1.1, 1.9), (1.7, 2.3, 2.0), "concrete_worn", solid=True)
s.box((18.55, 3.6, 1.9), (1.9, 2.9, 2.1), "corrugated_rust", None, BOTH, step=0.5, solid=True)
conveyor((-3.2, 6.2, 3.2), (-13.2, 2.35, 1.2), legs=(0.35, 0.72))

# --- Segundo galpon al fondo: x -22..-12.5, z -11..4 --------------------------------------------------------------------------
s.chunk("c14")
SX0, SX1, SZ0, SZ1, SE, SR = -22.0, -12.5, -11.0, 4.0, 5.2, 7.8
SM = (SX0 + SX1) / 2
peak = lambda t: SR - 0.08 - abs(t - 0.5) * 2 * (SR - SE)
s.sheet_wall((SX0, SZ1), (SX1, SZ1), 0.6, 0, [(3.0, 0, 6.4, 3.6), (0.8, 3.0, 2.2, 4.6), (7.2, 3.0, 8.6, 4.6)], out=-1, rust=0.4, top=peak)
s.sheet_wall((SX1, SZ0), (SX0, SZ0), 0.6, 0, [(3.4, 0, 6.0, 3.0)], out=-1, rust=0.5, top=peak)
side = [(1.2 + i * 3.6, 2.4, 3.6 + i * 3.6, 4.2) for i in range(4)]
with s.discard():
    s.sheet_wall((SX1, SZ1), (SX1, SZ0), 0.6, SE, side, out=-1, rust=0.45)
with s.aside(78):
    s.sheet_wall((SX1, SZ1), (SX1, SZ0), 0.6, SE, [(1.75, 2.35, 3.55, 5.1), *side[1:]], out=-1, rust=0.45)
s.sheet_wall((SX0, SZ0), (SX0, SZ1), 0.6, SE, side, out=-1, rust=0.5, missing=0.04)
for h in side:
    if h == side[0]:
        with s.discard():
            s.window((SX1, SZ1 - h[0]), (SX1, SZ1 - h[2]), h[1], h[3], 6, 4, 0.55, IRON)
    else:
        s.window((SX1, SZ1 - h[0]), (SX1, SZ1 - h[2]), h[1], h[3], 6, 4, 0.55, IRON)
    s.window((SX0, SZ0 + h[0]), (SX0, SZ0 + h[2]), h[1], h[3], 6, 4, 0.55, IRON)
for a in (0.8, 7.2):
    s.window((SX0 + a, SZ1), (SX0 + a + 1.4, SZ1), 3.0, 4.6, 4, 4, 0.5, IRON)
for x in (SX0, SX1):
    s.box((x, 0.32, (SZ0 + SZ1) / 2), (0.3, 0.7, SZ1 - SZ0 + 0.3), "concrete_mossy", None, BOTH, solid=True)
for z, d0, d1 in ((SZ1, 3.0, 6.4), (SZ0, 3.5, 6.1)):
    for x0, x1 in ((SX0, SX0 + d0), (SX0 + d1, SX1)):
        s.box(((x0 + x1) / 2, 0.32, z), (x1 - x0, 0.7, 0.3), "concrete_mossy", None, BOTH, solid=True)
for e in (-1, 1):
    s.sheet_roof((SM, SR + 0.05, SZ1 + 0.5), (0, 0, SZ0 - SZ1 - 1.0), (e * 5.3, (SE - SR) * 5.3 / 4.75, 0), missing=0.04, rust=0.65)
s.beam((SM, SR + 0.1, SZ1 + 0.5), (SM, SR + 0.1, SZ0 - 0.5), 0.4, 0.05, IRON)
for i in range(5):
    truss(SX0 + 0.1, SX1 - 0.1, SZ1 - 0.5 - i * 3.5, SE - 0.1, SR - SE - 0.1)
s.box((SM, 0.0, (SZ0 + SZ1) / 2), (9.3, 0.24, 14.8), "concrete_worn", (0.6, 0.6, 0.58), BOTH, step=1.6)
s.solid((SM, 0.0, (SZ0 + SZ1) / 2), (9.3, 0.24, 14.8))
s.tube((SM + 1.5, SR - 0.5, -1), (SM + 1.5, SR + 1.0, -1), 0.3, sides=14, mat=IRON)
s.tube((SM + 1.5, SR + 1.1, -1), (SM + 1.5, SR + 1.4, -1), 0.5, 0.05, sides=14, mat=IRON)
drums([(-20.9, 1.5), (-20.3, 1.9), (-20.8, 0.8), (-13.4, -8.9), (-14.1, -9.3)], 0.12)
for x, z, a in ((-20.6, -4.0, 0.1), (-20.5, -5.3, -0.15), (-13.6, 1.8, 0.05)):
    crate(x, z, 0.12, 1.1, 0.9, 0.9, a)
pallet(-14.2, -4.0, 0.12, 0.2, 5)

# Tablero de la camara fria, en este galpon; el interruptor, en el abierto de la otra punta.
with s.aside(62):
    s.chunk("c14")
    plate(s, -12.62, 0.95, -1.6, 0.95, 1.1, math.pi / 2)
    s.fixture(FUSE_BOX, BLUE, (-12.62 - 0.09, 1.1, -1.6), math.pi / 2, FUSE_SEC)
    conduit(s, [(-12.6, 2.05, -1.6), (-12.6, 4.9, -1.6)])
    s.chunk("c09")
    plate(s, 21.2, 0.85, 13.16, 0.7, 0.95, math.pi)
    s.fixture(SWITCH, BLUE, (21.2, 1.05, 13.16 + 0.08), math.pi, SWITCH_SEC)
    conduit(s, [(21.2, 1.8, 13.12), (21.2, 3.0, 13.12)])

# --- Playa de carga: plataforma de hormigon, muelle corto, tinglado y playon --------------------------------------------------
s.chunk("c15")
PX0, PX1, PZ0, PZ1, PH = -13.0, -2.6, 13.6, 21.0, 0.9
for i in range(4):
    for k in range(3):
        w, d = (PX1 - PX0) / 4, (PZ1 - PZ0) / 3
        s.box((PX0 + (i + 0.5) * w, PH / 2 - 0.1 + R.uniform(-0.012, 0), PZ0 + (k + 0.5) * d), (w - 0.03, PH + 0.2, d - 0.03), "concrete_worn", s.tint(0.08, 0.8), BOTH, step=1.0, skip=("-y",))
s.solid(((PX0 + PX1) / 2, PH / 2, (PZ0 + PZ1) / 2), (PX1 - PX0, PH, PZ1 - PZ0))
for i in range(9):
    x = PX0 + 0.6 + i * 1.15
    s.box((x, PH / 2 + 0.05, PZ1 + 0.09), (0.26, PH, 0.18), "timber_dark", None, BOTH)
for i in range(6):
    s.box((PX1 + 0.09, PH / 2 + 0.05, PZ0 + 0.7 + i * 1.2), (0.18, PH, 0.26), "timber_dark", None, BOTH)
for k in range(2):  # escalones
    s.box((-7.5, 0.3 * (k + 1) / 2, PZ0 - 0.2 - 0.36 * (1 - k)), (2.4, 0.3 * (k + 1), 0.4), "concrete_worn", None, BOTH, solid=True)
with s.discard():
    rail([(PX0 + 0.1, PH, PZ0 + 0.1), (PX0 + 0.1, PH, PZ1 - 0.1), (-10.2, PH, PZ1 - 0.1)])
with s.aside(79):  # contra el medio quedó un camión de culata
    rail([(PX0 + 0.1, PH, PZ0 + 0.1), (PX0 + 0.1, PH, 17.3)])
    rail([(PX0 + 0.1, PH, 19.9), (PX0 + 0.1, PH, PZ1 - 0.1), (-10.2, PH, PZ1 - 0.1)])
rail([(-5.8, PH, PZ1 - 0.1), (PX1 - 0.1, PH, PZ1 - 0.1)])
rail([(PX0 + 0.1, PH, PZ0 + 0.1), (-9.0, PH, PZ0 + 0.1)])
# Muelle: tablones sobre vigas de hierro y pilotes cruzados.
MX0, MX1, MZ1 = -10.0, -6.0, 28.5
for i in range(30):
    if i not in (11, 22):
        s.box((-8 + R.uniform(-0.05, 0.05), PH - 0.04, PZ1 + 0.13 + i * 0.25), (4.1, 0.08, 0.225), "planks_weathered", s.tint(0.18, 0.72), BOTH if i % 2 else NEAR)
s.solid((-8, PH - 0.1, (PZ1 + MZ1) / 2), (4.0, 0.2, MZ1 - PZ1))
for x in (MX0 + 0.2, MX1 - 0.2):
    s.beam((x, PH - 0.25, PZ1), (x, PH - 0.25, MZ1), 0.2, 0.32, IRON)
    for z in (22.6, 25.4, 28.2):
        s.beam((x, -0.6, z), (x, PH + 0.35, z), 0.26, 0.26, "timber_dark")
        s.solid((x, 0.5, z), (0.28, 1.5, 0.28))
    for z in (22.6, 25.4):
        s.beam((x, 0.05, z), (x, PH - 0.35, z + 2.8), 0.08, 0.12, "timber_dark")
        s.beam((x, 0.05, z + 2.8), (x, PH - 0.35, z), 0.08, 0.12, "timber_dark")
rail([(MX0 + 0.1, PH, PZ1 + 0.2), (MX0 + 0.1, PH, MZ1), (MX1 - 0.1, PH, MZ1), (MX1 - 0.1, PH, 25.4)])
# Tinglado de la plataforma.
for x in (-12.4, -9.2):
    for z in (14.4, 17.2, 20.0):
        s.beam((x, PH, z), (x, PH + 2.9, z), 0.17, 0.17, "timber_dark")
        s.solid((x, PH + 1.4, z), (0.2, 2.9, 0.2))
for z in (14.4, 17.2, 20.0):
    truss(-12.6, -9.0, z, PH + 2.85, 0.75)
for e in (-1, 1):
    s.sheet_roof((-10.8, PH + 3.75, 13.9), (0, 0, 6.6), (e * 2.4, -0.95, 0), length=2.5, missing=0.05, rust=0.7)
crate(-11.6, 15.6, PH, 1.1, 0.8, 0.8, 0.1)
crate(-11.5, 16.7, PH, 0.9, 0.7, 0.7, -0.2)
crate(-11.6, 15.6, PH + 0.8, 0.8, 0.6, 0.6, 0.3)
drums([(-10.0, 14.6), (-9.9, 19.4), (-3.4, 20.0), (-4.1, 20.2)], PH)
pallet(-4.6, 15.2, PH, 0.1, 3)
pallet(-5.9, 15.0, PH, -0.2, 1)
# Playon de losas entre la nave, la grua y el galpon.
s.chunk("c16")
for i in range(6):
    for k in range(5):
        x, z = -1.0 + i * 2.6, 13.1 + k * 2.6
        if (i, k) in ((5, 4), (0, 4)) or (x > 11.6 and z > 12.9):
            continue
        s.push(x, R.uniform(-0.04, 0.0), z, tilt=R.uniform(-0.008, 0.008), roll=R.uniform(-0.008, 0.008))
        s.box((0, -0.05, 0), (2.56, 0.3, 2.56), "concrete_worn", s.tint(0.12, 0.72), BOTH, step=1.3, skip=("-y",))
        s.pop()
s.solid((4.2, -0.05, 18.3), (12.8, 0.28, 13.0))
for x, z, a in ((-0.9, 24.8, 0.05), (1.4, 24.9, -0.04), (11.6, 23.6, 0.6)):  # defensas de hormigon
    s.push(x, 0, z, a)
    s.box((0, 0.2, 0), (2.0, 0.42, 0.56), "concrete_mossy", None, BOTH, step=0.6)
    s.box((0, 0.62, 0), (2.0, 0.5, 0.26), "concrete_mossy", None, BOTH, step=0.6)
    s.solid((0, 0.44, 0), (2.0, 0.88, 0.5))
    s.pop()
drums([(9.6, 12.4), (10.2, 12.0), (9.9, 13.1), (10.6, 12.8, 0.8), (-3.6, 9.4), (-3.9, 8.7)])
pallet(9.3, 9.6, 0, 0.3, 3)
crate(10.4, 9.0, 0, 1.2, 1.0, 1.0, -0.1)
# Rejas a la derecha y al fondo.
s.chunk("c17")


def fence(a, b, gone=()):
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    k = round((b - a).length / 2.6)
    for i in range(k + 1):
        p = a.lerp(b, i / k)
        q = p + Vector((R.uniform(-0.08, 0.08), 2.25, R.uniform(-0.08, 0.08)))
        s.tube(p - UP * 0.3, q, 0.04, sides=8, mat=IRON)
        s.solid(p + UP * 1.1, (0.12, 2.3, 0.12))
        if i == k or i in gone:
            continue
        n = a.lerp(b, (i + 1) / k)
        for y in (0.12, 2.15):
            s.tube(p + UP * y, n + UP * (y + R.uniform(-0.04, 0.04)), 0.02, sides=5, mat=IRON, caps=False)
        for j in range(15):
            t = j / 15
            s.tube(p.lerp(n, t) + UP * 0.12, p.lerp(n, min(1, t + 0.26)) + UP * 2.15, 0.0045, sides=3, mat="metal_painted", tint=(0.6, 0.62, 0.62), caps=False, lods=NEAR)
            s.tube(p.lerp(n, min(1, t + 0.26)) + UP * 0.12, p.lerp(n, t) + UP * 2.15, 0.0045, sides=3, mat="metal_painted", tint=(0.6, 0.62, 0.62), caps=False, lods=NEAR)
        d = n - p
        s.solid((p + n) / 2 + UP * 1.1, (d.length, 2.2, 0.06), math.atan2(-d.z, d.x), open=True)


fence((22.6, -1.0), (33.0, 4.0), (2,))
fence((33.0, 4.0), (34.0, 14.0))
fence((-13.0, -22.0), (3.6, -26.0), (3,))
for x, z, a in ((24.5, 2.6, 0.45), (26.6, 3.7, 0.5)):
    s.push(x, 0, z, -a)
    s.box((0, 0.5, 0), (2.1, 1.1, 0.35), "concrete_mossy", None, BOTH, step=0.6, solid=True)
    s.pop()


# --- Mugre: oclusion, manchas, hollin y oxido corrido en COLOR_0 ---------------------------------------------------------------
def weather(rays=12, far=7.0, dark=0.36):
    verts, faces = [], []
    skip = {s.mat(m) for m in ("glass_dirty", "lamp_glow")}
    for near, _ in s.chunks.values():
        base = len(verts)
        verts += near.v
        faces += [tuple(i + base for i in f) for f, m in zip(near.f, near.m) if m not in skip]
    base = len(verts)
    verts += [(-90, -0.02, -90), (90, -0.02, -90), (90, -0.02, 90), (-90, -0.02, 90)]
    faces.append((base, base + 3, base + 2, base + 1))
    tree = BVHTree.FromPolygons(verts, faces)
    golden = math.pi * (3 - math.sqrt(5))
    dirs = [(math.sqrt((i + 0.5) / rays) * math.cos(i * golden), math.sqrt((i + 0.5) / rays) * math.sin(i * golden), math.sqrt(1 - (i + 0.5) / rays)) for i in range(rays)]
    seen = {}
    names = s.mats
    for pair in s.chunks.values():
        for b in pair:
            b.v = [tuple(round(c * 1024) / 1024 for c in p) for p in b.v]  # medidas y UV al milimetro: comprimen mucho mejor
            b.uv = [(round(u * 1024) / 1024, round(v * 1024) / 1024) for u, v in b.uv]
            b.n = [tuple(round(c * 127) / 127 for c in n) for n in b.n]
            mat = [0] * len(b.v)
            for f, m in zip(b.f, b.m):
                for i in f:
                    mat[i] = m
            for i, (p, n) in enumerate(zip(b.v, b.n)):
                name = names[mat[i]]
                if name in ("lamp_glow", "glass_dirty"):
                    continue
                key = (round(p[0] * 2.5), round(p[1] * 2.5), round(p[2] * 2.5), round(n[0]), round(n[1]), round(n[2]))
                ao = seen.get(key)
                if ao is None:
                    N = Vector(n)
                    X = N.orthogonal().normalized()
                    Y = N.cross(X)
                    o = Vector(p) + N * 0.04
                    hit = 0.0
                    for x, y, z in dirs:
                        dist = tree.ray_cast(o, X * x + Y * y + N * z, far)[3]
                        if dist is not None:
                            hit += 1 - (dist / far) ** 1.5 * 0.6
                    ao = seen[key] = dark + (1 - dark) * (1 - hit / rays) ** 0.85
                x, y, z = p
                side = 1 - abs(n[1])
                low = max(0.0, 1 - max(y, 0) / 0.9) * side
                big = noise.noise((x * 0.35, y * 0.3, z * 0.35))
                run = noise.noise((x * 2.3, y * 0.28, z * 2.3)) * side
                k = ao * (1 + 0.22 * big + 0.2 * min(run, 0.3))
                r, g, c = b.c[i]
                if name == BRICK:
                    wet = max(0.0, run + big * 0.6 - 0.05)
                    k *= 1 - 0.5 * min(1.0, wet)
                    r, g, c = r * (1 - 0.1 * wet), g, c
                elif name == "corrugated_grey" or name == "metal_painted":
                    rust = max(0.0, min(1.0, (run + big * 0.5 - 0.02) * 2.4))
                    r, g, c = r, g * (1 - 0.3 * rust), c * (1 - 0.5 * rust)
                elif name in (IRON, "corrugated_rust"):
                    t = 0.5 + 0.5 * run
                    r, g, c = r, g * (0.98 - 0.14 * t), c * (0.96 - 0.24 * t)
                elif name.startswith("concrete"):
                    k *= 1 - 0.35 * max(0.0, run + 0.1)
                b.c[i] = (max(0.0, r * k * (1 - 0.3 * low)), max(0.0, g * k * (1 - 0.25 * low)), max(0.0, c * k * (1 - 0.38 * low)))


# --- Hitos de silueta: silos altos, tanque elevado y cartel en la nave (pasada 2B) -----------------------------------------------
def storage_silo(cx, cz, r, high, seed, name):
    """Silo de chapa con anillos, banda pintada, cono, balcón, escalera y baliza."""
    s.chunk(name)
    s.push(cx, 0, cz)
    with s.aside(seed):
        s.tube((0, -0.6, 0), (0, 1.0, 0), r + 0.32, r + 0.28, sides=28, mat="concrete_worn", tint=(0.78, 0.77, 0.73), rows=1)
        s.tube((0, 0.95, 0), (0, 1.25, 0), r + 0.34, r + 0.22, sides=28, mat="concrete_mossy", tint=(0.82, 0.82, 0.78), rows=1)
        band0 = high - 3.3
        s.tube((0, 1.2, 0), (0, band0, 0), r, r, sides=32, mat="corrugated_grey", tint=(0.86, 0.85, 0.82), caps=False, rows=8)
        s.tube((0, band0, 0), (0, high - 0.12, 0), r + 0.02, r + 0.02, sides=32, mat="metal_painted", tint=(0.74, 0.22, 0.15), caps=False, rows=2)
        for k, y in enumerate((2.3, band0 * 0.5, band0, high - 1.7, high - 0.2)):
            s.tube((0, y - 0.075, 0), (0, y + 0.075, 0), r + 0.06, sides=32, mat="metal_rust", tint=(0.72, 0.61, 0.54), caps=False, lods=BOTH if k in (0, 3, 4) else NEAR)
        for i in range(16):
            a = 2 * math.pi * i / 16
            s.tube((math.cos(a) * (r + 0.03), 1.35, math.sin(a) * (r + 0.03)), (math.cos(a) * (r + 0.03), high - 0.25, math.sin(a) * (r + 0.03)), 0.045, sides=5, mat="metal_rust", tint=(0.68, 0.58, 0.51), caps=False, lods=NEAR)
        s.tube((0, high - 0.14, 0), (0, high + r * 0.48, 0), r + 0.14, 0.42, sides=32, mat="metal_painted", tint=(0.6, 0.56, 0.52), caps=True, rows=2)
        top = high + r * 0.48
        s.tube((0, top - 0.1, 0), (0, top + 0.95, 0), 0.3, 0.16, sides=12, mat="metal_rust", tint=(0.72, 0.6, 0.52))
        s.tube((0, top + 0.92, 0), (0, top + 1.12, 0), 0.15, 0.09, sides=10, mat="lamp_glow", tint=(1, 0.34, 0.2))
        s.tube((0, high - 0.34, 0), (0, high - 0.22, 0), r + 0.38, sides=32, mat="metal_rust", tint=(0.68, 0.57, 0.5), rows=1)
        ring = [Vector((math.cos(2 * math.pi * i / 10) * (r + 0.31), high - 0.22, math.sin(2 * math.pi * i / 10) * (r + 0.31))) for i in range(11)]
        rail(ring, 1.05, solid=False)
        ladder(r + 0.26, 0.0, 1.3, high - 0.25, (1, 0), cage=False)
        s.solid((0, high / 2, 0), ((r + 0.3) * 1.84, high, (r + 0.3) * 1.84))
    s.pop()


with s.aside(131):
    storage_silo(26.2, 8.8, 2.4, 24.0, 132, "c30")
    storage_silo(29.8, 14.2, 2.7, 29.0, 133, "c31")
    storage_silo(27.2, 21.2, 2.4, 25.5, 134, "c32")


# Tanque de agua elevado sobre cuatro patas retejidas, con cañería, pasarela y baliza.
s.chunk("c33")
s.push(-22.8, 0, 9.2)
with s.aside(141):
    HIGH, RT = 19.0, 3.6
    corners = [(-2.85, -2.85), (2.85, -2.85), (2.85, 2.85), (-2.85, 2.85)]
    for k, (lx, lz) in enumerate(corners):
        s.beam((lx * 1.12, 0.2, lz * 1.12), (lx * 0.78, HIGH, lz * 0.78), 0.34, 0.34, IRON, s.tint(0.08, 0.94))
        s.box((lx * 1.12, 0.25, lz * 1.12), (0.9, 0.7, 0.9), "concrete_worn", (0.8, 0.79, 0.75), BOTH, step=1.2)
        s.solid((lx * 1.05, HIGH / 2, lz * 1.05), (0.56, HIGH, 0.56))
    for y in (3.8, 8.2, 12.6, 17.0):
        t = y / HIGH
        r = 3.2 * (1 - t) + 2.3 * t
        pts = [Vector((math.cos(math.pi / 4 + i * math.pi / 2) * r * math.sqrt(2), y, math.sin(math.pi / 4 + i * math.pi / 2) * r * math.sqrt(2))) for i in range(4)]
        for a, b in zip(pts, pts[1:4]):
            s.beam(a, b, 0.16, 0.2, IRON, s.tint(0.08, 0.9))
        for i, (a, b) in enumerate(zip(pts, pts[1:4])):
            nxt = pts[(i + 1) % 4]
            s.beam(Vector((a.x, y - 1.8 if y > 4 else 0.3, a.z)), Vector((nxt.x, y, nxt.z)), 0.09, 0.09, IRON, s.tint(0.08, 0.86), lods=NEAR)
    s.tube((0, 0.2, 0), (0, HIGH + 0.85, 0), 0.36, 0.3, sides=12, mat="metal_rust", tint=(0.74, 0.62, 0.54), caps=False, rows=8)
    s.solid((0, HIGH / 2, 0), (0.62, HIGH, 0.62))
    s.tube((0, HIGH, 0), (0, HIGH + 0.95, 0), 1.2, RT, sides=28, mat="metal_rust", tint=(0.72, 0.6, 0.52), rows=2)
    s.tube((0, HIGH + 0.85, 0), (0, HIGH + 4.85, 0), RT, RT, sides=32, mat="metal_painted", tint=(0.82, 0.8, 0.72), caps=False, rows=6)
    s.tube((0, HIGH + 3.55, 0), (0, HIGH + 4.9, 0), RT + 0.02, RT + 0.02, sides=32, mat="metal_painted", tint=(0.74, 0.22, 0.15), caps=False, rows=2)
    for y in (HIGH + 1.0, HIGH + 2.4, HIGH + 3.55, HIGH + 4.85):
        s.tube((0, y - 0.07, 0), (0, y + 0.07, 0), RT + 0.06, sides=32, mat="metal_rust", tint=(0.72, 0.6, 0.53), caps=False, lods=NEAR)
    for i in range(12):
        a = 2 * math.pi * i / 12
        s.tube((math.cos(a) * (RT + 0.03), HIGH + 1.0, math.sin(a) * (RT + 0.03)), (math.cos(a) * (RT + 0.03), HIGH + 4.8, math.sin(a) * (RT + 0.03)), 0.05, sides=5, mat="metal_rust", tint=(0.68, 0.57, 0.5), caps=False, lods=NEAR)
    s.tube((0, HIGH + 4.8, 0), (0, HIGH + 6.3, 0), RT + 0.12, 0.28, sides=32, mat="corrugated_rust", tint=(0.8, 0.66, 0.58), caps=True, rows=2)
    s.tube((0, HIGH + 6.2, 0), (0, HIGH + 7.6, 0), 0.06, 0.03, sides=6, mat=IRON, caps=False)
    s.tube((0, HIGH + 7.4, 0), (0, HIGH + 7.7, 0), 0.16, 0.08, sides=8, mat="lamp_glow", tint=(1, 0.34, 0.2))
    s.tube((0, HIGH + 4.80, 0), (0, HIGH + 4.94, 0), RT + 0.34, sides=32, mat="metal_rust", tint=(0.68, 0.58, 0.5), rows=1)
    ring = [Vector((math.cos(2 * math.pi * i / 12) * (RT + 0.30), HIGH + 4.88, math.sin(2 * math.pi * i / 12) * (RT + 0.30))) for i in range(13)]
    rail(ring, 1.1, solid=False)
    ladder(RT + 0.36, 0.0, 0.35, HIGH + 4.8, (1, 0), cage=False)
    s.solid((0, HIGH + 2.95, 0), (RT * 1.84, 4.1, RT * 1.84))
s.pop()


# Cartel grande FRIO sobre el frente de la nave.
with s.aside(151):
    s.chunk("c34")
    for y in (10.35, 11.35, 12.35):
        s.beam((0.25, y, 6.44), (5.75, y, 6.44), 0.08, 0.14, IRON, s.tint(0.08, 0.88))
    for x in (0.3, 1.65, 3.0, 4.35, 5.7):
        s.beam((x, 9.55, 6.36), (x, 12.45, 6.42), 0.09, 0.12, IRON, s.tint(0.08, 0.84))
        s.beam((x, 9.45, 6.1), (x, 10.4, 6.44), 0.07, 0.08, IRON, s.tint(0.08, 0.8), lods=NEAR)
    letters(s, "FRIO", (3.0, 11.35, 6.52), 2.0, wide=0.95, thick=0.22, mat="whitewash", tint=(0.94, 0.9, 0.78), deep=0.05, lods=BOTH, facing=1)


# --- Botin y recorrido ----------------------------------------------------------------------------------------------------------
for at, a in (((-2.0, FLOOR, -9.3), 0.0), ((2.9, MEZZ, -18.9), 0.0)):
    s.spot(at, a)
more.build(s, SimpleNamespace(**globals()))


def walk(name, path, y=0.0, radius=0.35, high=1.8, step=0.32):
    """Camina una linea quebrada contra las cajas de choque: escalones de hasta 0,32 m y cuerpo de 1,8 m."""
    boxes = [(b, math.cos(b[6]), math.sin(b[6])) for b in s.boxes]

    def near(p, r):
        for b, c, k in boxes:
            dx, dz = p.x - b[0], p.z - b[2]
            u, w = dx * c - dz * k, dx * k + dz * c
            if math.hypot(max(0, abs(u) - b[3]), max(0, abs(w) - b[5])) < r:
                yield b
    for a, b in zip(path, path[1:]):
        a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
        for i in range(math.ceil((b - a).length / 0.1) + 1):
            p = s.M @ a.lerp(b, min(1, i * 0.1 / (b - a).length))
            tops = [q[1] + q[4] for q in near(p, radius) if q[1] + q[4] <= y + step]
            y = max(0.0, *tops) if tops else 0.0
            for q in near(p, radius):
                if q[1] + q[4] > y + 0.01 and q[1] - q[4] < y + high:
                    print("RECORRIDO TRABADO", name, a.lerp(b, min(1, i * 0.1 / (b - a).length))[:], round(y, 2), [round(v, 2) for v in q])
                    return
    print("RECORRIDO BIEN", name, "termina a", round(y, 2))


walk("galpon", [(28, 30), (21.5, 22.5), (18.3, 21.5), (18.2, 11.0), (12.0, 10.5)])
walk("porton y nave", [(28, 30), (9.2, 26.5), (9.2, 14.0), (1.9, 13.6), (1.9, 4.0), (3.5, 2.0), (3.5, -12.5)])
walk("entrepiso", [(1.9, 13.6), (1.9, 4.0), (3.6, 1.0), (4.8, -1.2), (7.9, -2.2), (7.9, -4.5), (7.9, -12.2), (2.4, -13.4), (2.4, -16.5)])
walk("camara fria", [(1.9, 4.0), (1.9, -11.5), (-1.3, -12.4), (-1.3, -17.0)])
walk("galpon del fondo", [(-17.3, 9.0), (-17.3, -14.0)])
walk("plataforma y muelle", [(-7.5, 10.5), (-7.5, 27.5)])

if "--solo-choque" not in sys.argv:
    s.bake = weather
    s.save(OUT, DATA, "frigorífico")
    for lod in (0, 1):
        print("TOTAL LOD", lod, sum(len(f) - 2 for pair in s.chunks.values() for f in pair[lod].f))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "meat_plant.blend"), compress=False)
