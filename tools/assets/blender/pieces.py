"""Piezas de construcción por nivel. Blender: x = x del juego, y = -z (afuera / adelante = +Y), z = altura.

Cada pieza se arma tres veces (LOD0, LOD1, LOD2) con la misma semilla: las tablas, bloques y ramas no se
mueven al cambiar de nivel. El color de vértice es un tinte que multiplica a la textura.
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix, Vector
from common import Builder, cli, export, reset, triangles

SRC, OUT, TIER = cli()

ROOT3 = math.sqrt(3)
# Una pared va 10 mm más abajo que su caja: su borde de arriba nunca queda a la altura del piso que apoya ahí,
# y dos paredes apiladas se tocan sin ranura ni encimarse.
LOW, HIGH = -0.010, -0.010
DOOR_W, DOOR_H = 0.55, 2.2
WIN_W, WIN_LO, WIN_HI = 0.6, 1.1, 2.2
STEPS, STEP = 8, 0.375
STAIR_W = 1.39

SQUARE = [(-1.5, -1.5), (1.5, -1.5), (1.5, 1.5), (-1.5, 1.5)]
TRI = [(-1.5, 0.0), (0.0, -1.5 * ROOT3), (1.5, 0.0)]


def rect(u0, u1, v0, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def plane(origin, u, v, n):
    """Marco local de un panel: (a lo ancho, a lo largo, espesor) -> Blender."""
    o, u, v, n = (Vector(a) for a in (origin, u, v, n))
    return lambda a, b, c: o + u * a + v * b + n * c


WALL = plane((0, 0, 0), (1, 0, 0), (0, 0, 1), (0, 1, 0))
INNER = plane((0, 0, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0))
GROUND = plane((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))
_S = 1 / math.sqrt(5)
SLOPE_LEN = 1.5 * math.sqrt(5)
# v corre por la pendiente desde el alero (0) hasta la cumbrera; n = 0 es la cara de arriba.
SLOPE = plane((0, -1.5, 0), (1, 0, 0), (0, 2 * _S, _S), (0, -_S, 2 * _S))


def clip(poly, axis, value, keep_less):
    """Corta un polígono convexo con una recta paralela a un eje."""
    out = []
    side = lambda p: (value - p[axis]) if keep_less else (p[axis] - value)
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da, db = side(a), side(b)
        if da >= 0:
            out.append(a)
        if da * db < 0:
            t = da / (da - db)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    clean = [p for i, p in enumerate(out) if math.dist(p, out[i - 1]) > 1e-5]
    return clean if len(clean) >= 3 else []


def cell(poly, u0, u1, v0, v1):
    for axis, value, less in ((0, u0, False), (0, u1, True), (1, v0, False), (1, v1, True)):
        poly = clip(poly, axis, value, less) if poly else poly
    return poly


def area(poly):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))) / 2


def box2(poly):
    us, vs = [p[0] for p in poly], [p[1] for p in poly]
    return min(us), max(us), min(vs), max(vs)


def inset(poly, d):
    """Achica un polígono convexo corriendo cada lado `d` hacia adentro."""
    n = len(poly)
    turn = 1 if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1])) > 0 else -1
    out = []
    for i in range(n):
        p, q, r = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        e0, e1 = (q - p).normalized(), (r - q).normalized()
        n0, n1 = Vector((-e0.y, e0.x)) * turn, Vector((-e1.y, e1.x)) * turn
        k = 1 + n0.dot(n1)
        m = (n0 + n1) / max(k, 0.35)
        out.append(tuple(q + m * d))
    return out


def edges(poly, gap=0.0):
    small = inset(poly, gap) if gap else poly
    return list(zip(small, small[1:] + small[:1]))


class Piece(Builder):
    """Malla de una pieza en un nivel de detalle."""

    def __init__(self, seed, lod, wood=None):
        super().__init__()
        self.rng, self.lod = random.Random(seed), lod
        # Qué material es el de tablones (cada tabla usa una del escaneo), y a qué altura caen los clavos.
        self.wood, self.nails = wood, self.rng.random()

    def tint(self, lo=0.72, hi=1.0, warm=0.03):
        k, w = self.rng.uniform(lo, hi), self.rng.uniform(-warm, warm)
        return (min(1, k * (1 + w)), k, min(1, k * (1 - w)))

    def poly(self, pts, normals, uvs, color, mat, facing):
        flat = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        ids = [self.vert(p, uv, n, color) for p, uv, n in zip(pts, uvs, normals)]
        self.face(ids if flat.dot(facing) >= 0 else ids[::-1], mat)

    def slab(self, poly, n0, n1, at, mat=0, bevel=0.0, back=True, sides=True, front=True, grain="v", scale=1.0,
             offset=None, color=(1, 1, 1), bump=0.0, uv=None, lift=None, side_uv=1.0):
        """Polígono con espesor y canto matado. `uv` reemplaza a la proyección en metros."""
        rng = self.rng
        off = offset or (rng.random(), rng.random())
        if self.lod:
            bevel = 0.0
        lift = lift or (lambda a, b: 0.0)

        def coord(a, b, c=0.0, along=1):
            # En los costados el espesor `c` se suma al eje que cruza el borde: la textura no se estira ni se tuerce.
            if uv:
                x, g = uv(a, b)
                return (x + c * side_uv, g) if along else (x, g + c * side_uv)
            cu, cv = (c, 0.0) if along else (0.0, c)
            a, b = a + cu, b + cv
            g, x = (b, a) if grain == "v" else (a, b)
            return (off[0] + x * scale, off[1] + g * scale)
        size = len(poly)
        ring = inset(poly, bevel) if bevel else poly
        normal = (at(0, 0, 1) - at(0, 0, 0)).normalized()
        ends = [(n1, normal, 1)] if front else []
        if back:
            ends.append((n0, -normal, -1))
        for level, nrm, sign in ends:
            top = [at(a, b, level + lift(a, b) * sign) for a, b in ring]
            if bump and not self.lod:
                mid = (sum(p[0] for p in ring) / size, sum(p[1] for p in ring) / size)
                heart = at(*mid, level + bump * sign)
                for i in range(size):
                    j = (i + 1) % size
                    self.poly([top[i], top[j], heart], [nrm] * 3, [coord(*ring[i]), coord(*ring[j]), coord(*mid)], color, mat, nrm)
            else:
                self.poly(top, [nrm] * size, [coord(*p) for p in ring], color, mat, nrm)
        center = at(sum(p[0] for p in poly) / size, sum(p[1] for p in poly) / size, 0)
        lo, hi = n0 + (bevel if back else 0), n1 - (bevel if front else 0)
        for i in range(size):
            p, q = poly[i], poly[(i + 1) % size]
            a, b = at(*p, 0), at(*q, 0)
            run = abs(q[1] - p[1]) >= abs(q[0] - p[0])
            out = (b - a).cross(normal).normalized()
            if out.dot((a + b) / 2 - center) < 0:
                out = -out
            if bevel:
                r, s = ring[i], ring[(i + 1) % size]
                edge = tuple(c * 0.92 for c in color)
                for level, base, nrm, sign in ((n1, hi, normal, 1), (n0, lo, -normal, -1))[:1 if not back else 2]:
                    if sign > 0 and not front:
                        continue
                    tilt = (out + nrm * 0.5).normalized()
                    self.poly([at(*p, base), at(*q, base), at(*s, level + lift(*s) * sign), at(*r, level + lift(*r) * sign)],
                              [tilt, tilt, nrm, nrm], [coord(*p, bevel, run), coord(*q, bevel, run), coord(*s), coord(*r)], edge, mat, out + nrm)
            if sides:
                self.poly([at(*p, lo), at(*q, lo), at(*q, hi), at(*p, hi)], [out] * 4,
                          [coord(*p, lo - n1, run), coord(*q, lo - n1, run), coord(*q, 0, run), coord(*p, 0, run)], color, mat, out)

    def beam(self, a, b, width, depth, up=(0, 0, 1), mat=0, bevel=0.006, color=None, scale=1.0, uv_wrap=None, jitter=0.002):
        """Listón entre dos puntos. `depth` va hacia `up`."""
        a, b = Vector(a), Vector(b)
        along = (b - a).normalized()
        up = Vector(up)
        up = (up - along * up.dot(along)).normalized()
        side = along.cross(up)
        j = lambda: self.rng.uniform(-jitter, jitter)
        at = plane(a + side * j() + up * j(), side, along, up)
        length = (b - a).length
        mapping, side_uv = None, 1.0
        if mat == self.wood and not uv_wrap:
            mapping, side_uv = strip_uv(self, -width / 2, width / 2), 0.12
        if uv_wrap:
            shift = self.rng.randrange(8) / 8
            mapping = lambda u, v: ((u + width / 2) * uv_wrap, shift + v)
        self.slab(rect(-width / 2, width / 2, 0, length), -depth / 2, depth / 2, at, mat, bevel, color=color or self.tint(), scale=scale, uv=mapping, side_uv=side_uv)


# Juntas entre tabla y tabla en la textura `planks`, de 0 a 1.
STRIPS = [0.0605, 0.168, 0.2793, 0.3936, 0.5039, 0.6162, 0.7285, 0.8418, 0.9502]


def strip_uv(b, lo, hi, across=0):
    """Una tabla de la geometría usa una tabla del escaneo: con sus cantos, su veta y sus clavos."""
    k = b.rng.randrange(8)
    u0, u1 = STRIPS[k] + 0.004, STRIPS[k + 1] - 0.004
    # Un listón angosto toma una parte: la veta no se aprieta.
    part = min(1.0, (hi - lo) / 0.2)
    u0 += (u1 - u0) * (1 - part) * b.rng.random()
    u1 = u0 + (STRIPS[k + 1] - STRIPS[k] - 0.008) * part
    flip, shift = b.rng.random() < 0.5, b.nails + b.rng.choice((0, 0.4)) + b.rng.uniform(-0.006, 0.006)

    def mapping(u, v):
        x, g = (v, u) if across else (u, v)
        t = min(1.0, max(0.0, (x - lo) / (hi - lo)))
        return (u0 + (u1 - u0) * (1 - t if flip else t), shift + g / 2)
    return mapping


# ---------------------------------------------------------------- ramas y paja

BRUSH, STRAW = 0, 1


def stick(b, p, q, r, bend=0.012, parts=4, tone=None):
    """Rama entre dos puntos: algo torcida y más fina en una punta."""
    rng = b.rng
    p, q = Vector(p), Vector(q)
    length = (q - p).length
    axis = (q - p).normalized()
    s = axis.orthogonal().normalized()
    o = axis.cross(s)
    phase, wave, thin = rng.uniform(0, 6.3), rng.uniform(1.6, 3.2), rng.uniform(0.74, 0.92)
    tone, spin = tone or b.tint(0.72, 1.0, 0.05), rng.uniform(0, 6.3)
    if rng.random() < 0.5:
        p, q, axis = q, p, -axis
    n = max(1, [min(parts, round(length / 0.75) + 1), min(2, round(length / 1.2)), 1][b.lod])
    path, radii = [], []
    for i in range(n + 1):
        t = i / n
        # En las puntas el desvío es cero: la pieza de al lado empalma.
        d = math.sin(t * math.pi) * bend * min(1, length)
        path.append(p.lerp(q, t) + (s * math.sin(phase + t * wave * 2) + o * math.cos(phase + t * wave * 3)) * d)
        k = 1 - (1 - thin) * t
        radii.append(lambda a, k=k: r * k * (1 + 0.06 * math.cos(2 * a + spin)))
    start = len(b.uvs)
    b.tube(path, radii, [6 if r > 0.03 else 4, 4, 3][b.lod], BRUSH, v_scale=0.7, u_repeat=min(0.2, r * 3.2), color=lambda *_: tone, cap=b.lod < 2 and r > 0.02)
    # Cada palo cae en otra parte de la textura.
    du, dv = rng.random(), rng.random()
    b.uvs[start:] = [(u + du, v + dv) for u, v in b.uvs[start:]]


def lash(b, center, axis, rx, ry=None, width=0.045):
    """Atadura: un anillo de fibra ancho, con el bulto de las vueltas."""
    if b.lod == 2:
        return
    axis = Vector(axis).normalized()
    s = Vector((0, 1, 0)) if abs(axis.y) < 0.8 else Vector((1, 0, 0))
    s = (s - axis * s.dot(axis)).normalized()
    o = axis.cross(s)
    ry = ry or rx
    sides = 6 if b.lod == 0 else 4
    prof = [(-1, 0.92), (0, 1.08), (1, 0.92)] if b.lod == 0 else [(-1, 1.0), (1, 1.0)]
    tone, tilt, shift = b.tint(0.50, 0.66), b.rng.uniform(-0.25, 0.25), b.rng.random()
    rows = []
    for t, k in prof:
        row = []
        for i in range(sides + 1):
            a = -2 * math.pi * i / sides
            n = s * math.cos(a) + o * math.sin(a)
            pos = Vector(center) + s * math.cos(a) * ry * k + o * math.sin(a) * rx * k + axis * (t * width / 2 + math.cos(a) * tilt * rx)
            row.append(b.vert(pos, (shift + t * width * 0.6, i / sides * 0.35), n + axis * t * 0.5, tone))
        rows.append(row)
    b.grid(rows, BRUSH)
    # El sentido depende del eje: se corrige mirando la primera cara.
    count = (len(prof) - 1) * sides
    f = b.faces[-count]
    v0, v1, v2 = (Vector(b.verts[i]) for i in f[:3])
    if (v1 - v0).cross(v2 - v0).dot(Vector(b.normals[f[0]])) < 0:
        for i in range(len(b.faces) - count, len(b.faces)):
            b.faces[i] = b.faces[i][::-1]


def bundles(b, poly, at, n0, n1, ragged=0.03, tones=(0.74, 1.0), back=True):
    """Atados de varillas uno al lado del otro: cierran la pared, cada uno con su tono y su punta."""
    u0, u1, v0, v1 = box2(poly)
    count = max(1, round((u1 - u0) / (0.27 if b.lod < 2 else 1.2)))
    w = (u1 - u0) / count
    for i in range(count):
        top = v1 - (b.rng.uniform(0, ragged) if b.lod < 2 else 0)
        part = cell(poly, u0 + w * i, u0 + w * (i + 1), v0, top)
        if not part or area(part) < 0.002:
            continue
        d = b.rng.uniform(-0.014, 0)
        b.slab(part, n0 - d, n1 + d, at, BRUSH, 0.012 if n1 - n0 > 0.04 else 0, back=back, color=b.tint(*tones, 0.05), scale=1.0)


def ties(b, y, z, x0, x1, r=0.013):
    """Travesaño fino atado por delante de las varillas."""
    stick(b, (x0, y, z + b.rng.uniform(-0.015, 0.015)), (x1, y, z + b.rng.uniform(-0.015, 0.015)), r, 0.005, 3, b.tint(0.72, 0.98, 0.04))


def twig_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    edge = 1.42
    cols = [rect(-edge, edge, lo, hi)]
    if hole:
        w, z0, z1 = hole
        cols = [rect(-edge, -w - 0.05, lo, hi), rect(w + 0.05, edge, lo, hi), rect(-w - 0.05, w + 0.05, z1 + 0.05, hi)]
        if z0 > 0.2:
            cols.append(rect(-w - 0.05, w + 0.05, lo, z0 - 0.05))
    for c in cols:
        bundles(b, c, WALL, -0.035, 0.045)
    # Varillas sueltas por delante: dan bulto y rompen la línea.
    if b.lod < 2:
        for c in cols:
            u0, u1, v0, v1 = box2(c)
            for i in range(round((u1 - u0) / (0.15 if b.lod == 0 else 0.4))):
                u = b.rng.uniform(u0 + 0.03, u1 - 0.03)
                lean = b.rng.uniform(-0.05, 0.05)
                a, k = max(u0 + 0.02, min(u1 - 0.02, u - lean)), max(u0 + 0.02, min(u1 - 0.02, u + lean))
                tall = (v1 - v0) * b.rng.uniform(0.55, 0.98)
                s = b.rng.uniform(0, v1 - v0 - tall)
                stick(b, (a, 0.05, v0 + s), (k, 0.05, v0 + s + tall), b.rng.uniform(0.009, 0.017), 0.01, 2)
    # Marco de palos: parados en las puntas, acostados arriba y abajo.
    for x in (-1.45, 1.45):
        stick(b, (x, 0, lo), (x, 0, hi), 0.05, 0.004, 3, b.tint(0.9, 1.0))
    for z in (lo + 0.05, hi - 0.05):
        spans = [(-1.434, 1.434)]
        if hole and hole[1] < 0.2 and z < 1:
            spans = [(-1.434, -hole[0] - 0.05), (hole[0] + 0.05, 1.434)]
        for p, q in spans:
            stick(b, (p, 0.012, z), (q, 0.012, z), 0.045, 0.004, 3)
    rails = [0.5, 1.03, 1.55, 2.08, 2.6] if h > 2 else [0.45, 1.0]
    if b.lod == 2:
        rails = rails[1::2]
    for i, z in enumerate(rails):
        spans = [(-1.47, 1.47)]
        if hole and hole[1] - 0.08 < z < hole[2] + 0.08:
            spans = [(-1.47, -hole[0] - 0.05), (hole[0] + 0.05, 1.47)]
        for p, q in spans:
            ties(b, 0.07, z, p, q, 0.016)
            if b.lod == 0:
                ties(b, 0.068, z + 0.04, p, q, 0.011)
            if i % 2 == 0 or b.lod == 0:
                ties(b, -0.055, z, p, q, 0.022)
        if b.lod == 0:
            for x in (-1.45, 1.45):
                lash(b, (x, 0, z + 0.02), (0.25 * math.copysign(1, x), 0, 1), 0.06, 0.082, 0.07)
    if hole:
        w, z0, z1 = hole
        window = z0 > 0.2
        for s in (-1, 1):
            stick(b, (s * (w + 0.045), 0.01, z0 - 0.09 if window else lo), (s * (w + 0.045), 0.01, z1 + 0.09), 0.043, 0.0, 2)
        stick(b, (-w - 0.1, 0.01, z1 + 0.046), (w + 0.1, 0.01, z1 + 0.046), 0.043, 0.0, 2)
        if window:
            stick(b, (-w - 0.1, 0.01, z0 - 0.046), (w + 0.1, 0.01, z0 - 0.046), 0.043, 0.0, 2)
        for s in (-1, 1):
            for z in ([z1 + 0.05, z0 - 0.05] if window else [z1 + 0.05]):
                lash(b, (s * (w + 0.05), 0.01, z), (s, 0, 1), 0.06, 0.058)


def bed(b, poly, at, top, thick=0.07, gap=0.075):
    """Colchón de paja: apenas ondulado arriba, tejido más oscuro abajo."""
    small = inset(poly, gap)
    u0, u1, v0, v1 = box2(small)
    n = [6, 3, 1][b.lod]
    off = (b.rng.random(), b.rng.random())
    seed = b.rng.randrange(1000)

    def dip(u, v):
        # El mismo punto da siempre lo mismo, así las celdas vecinas empalman. El borde queda parejo.
        inner = min(u - u0, u1 - u, v - v0, v1 - v)
        if b.lod == 2:
            return -0.004
        if inner < 0.01:
            return -0.012
        return -0.013 * random.Random(f"{seed} {u:.3f} {v:.3f}").random()
    up, down = at(0, 0, 1) - at(0, 0, 0), at(0, 0, 0) - at(0, 0, 1)
    tone = (1.0, 0.985, 0.96)
    for i in range(n):
        for j in range(n):
            part = cell(small, u0 + (u1 - u0) * i / n, u0 + (u1 - u0) * (i + 1) / n, v0 + (v1 - v0) * j / n, v0 + (v1 - v0) * (j + 1) / n)
            if not part or area(part) < 1e-5:
                continue
            k = b.rng.uniform(0.9, 1.0)
            b.poly([at(*p, top + dip(*p)) for p in part], [up] * len(part), [(off[0] + p[0] / 1.5, off[1] + p[1] / 1.5) for p in part], tone if b.lod else (tone[0], tone[1], tone[2]), STRAW, up)
    b.poly([at(*p, top - thick) for p in small], [down] * len(small), [(off[0] + p[0] / 1.5, off[1] - p[1] / 1.5) for p in small], (0.62, 0.57, 0.5), STRAW, down)


def twig_deck(b, poly, top, at=GROUND, r=0.046, beams=True):
    """Paja sobre un marco de palos, que se ve alrededor de cada piso."""
    bed(b, poly, at, top)
    corners = inset(poly, r * 0.96)
    for p, q in edges(corners):
        stick(b, at(*p, top - r - 0.003), at(*q, top - r - 0.003), r, 0.0, 3, b.tint(0.82, 1.0))
    if b.lod < 2:
        for p in corners:
            if b.lod == 0 and len(poly) == 4:
                along = at(1, 0, 0) - at(0, 0, 0)
                lash(b, at(p[0] * 0.985, p[1] * 0.985, top - r - 0.006), along, r * 1.12, r * 1.12, 0.06)
    if not beams:
        return
    _, _, v0, v1 = box2(poly)
    for t in (0.25, 0.5, 0.75) if b.lod < 2 else (0.5,):
        v = v0 + (v1 - v0) * t
        a, c, _, _ = box2(cell(poly, -9, 9, v - 0.004, v + 0.004))
        n = top - 0.118
        stick(b, at(a + 0.05, v, n), at(c - 0.05, v, n), 0.048, 0.006, 3)
    # Encañado que sostiene la paja, visto desde abajo.
    if b.lod == 0:
        u0, u1, _, _ = box2(poly)
        for i in range(9):
            u = u0 + (u1 - u0) * (i + 0.5) / 9
            strip = cell(inset(poly, 0.05), u - 0.004, u + 0.004, -9, 9)
            if not strip:
                continue
            _, _, a, c = box2(strip)
            if c - a > 0.2:
                stick(b, at(u, a, top - 0.083), at(u, c, top - 0.083), 0.014, 0.004, 1)


def outward(poly, p, q):
    """Marco (a lo largo, hacia arriba, hacia afuera) del lado `p`-`q` de una planta, y su largo."""
    p, q = Vector((*p, 0)), Vector((*q, 0))
    d = (q - p).normalized()
    out = Vector((d.y, -d.x, 0))
    mid = Vector((sum(a[0] for a in poly) / len(poly), sum(a[1] for a in poly) / len(poly), 0))
    if out.dot((p + q) / 2 - mid) < 0:
        out = -out
    return plane(p, d, (0, 0, 1), out), (q - p).length, d, out


def twig_foundation(b, poly):
    twig_deck(b, poly, 0.30, beams=False)
    # Costados cerrados con varillas hasta el fondo, atadas cada tanto.
    for p, q in edges(poly):
        at, length, _, _ = outward(poly, p, q)
        bundles(b, rect(0.06, length - 0.06, -1.5, 0.235), at, -0.075, -0.028, 0.02, back=False)
        for z in (0.08, -0.35, -0.8) if b.lod < 2 else (-0.1,):
            stick(b, at(0.05, z, -0.022), at(length - 0.05, z, -0.022), 0.018, 0.004, 3, b.tint(0.6, 0.85))
        if b.lod == 0:
            for _ in range(9):
                u, lean = b.rng.uniform(0.15, length - 0.15), b.rng.uniform(-0.05, 0.05)
                stick(b, at(u - lean, b.rng.uniform(-1.5, -0.9), -0.026), at(u + lean, b.rng.uniform(0.05, 0.21), -0.026), b.rng.uniform(0.010, 0.017), 0.008, 2)
    for p in inset(poly, 0.052):
        stick(b, (*p, -1.5), (*p, 0.22), 0.052, 0.004, 2)
        lash(b, (p[0], p[1], 0.05), (0, 0, 1), 0.066, 0.066, 0.08)


def twig_roof(b):
    twig_deck(b, rect(-1.5, 1.5, 0, SLOPE_LEN - 0.04), -0.001, SLOPE)


def stair_rail(b, post, bar):
    for s in (-1, 1):
        x = s * (STAIR_W - 0.05)
        for i in (0, 3, 6):
            y = -1.5 + STEP * (i + 0.5)
            z = STEP * (i + 1)
            post((x, y, z - 0.12), (x, y, z + 0.92))
        bar((x, -1.5 + STEP * 0.3, STEP * 0.8 + 0.88), (x, -1.5 + STEP * 7.3, STEP * 7.8 + 0.88))
        bar((x, -1.5 + STEP * 0.5, STEP + 0.45), (x, -1.5 + STEP * 6.5, STEP * 7 + 0.45))


def twig_stairs(b):
    for x in (-1.05, 0, 1.05):
        stick(b, (x, -1.42, 0.0), (x, 1.44, 2.84), 0.07, 0.0)
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        # Cada escalón: un atado de paja entre dos palos.
        poly = rect(-STAIR_W + 0.04, STAIR_W - 0.04, y + 0.06, y + STEP - 0.05)
        b.slab(poly, z - 0.075, z - 0.008, GROUND, STRAW, 0.012, color=b.tint(0.88, 1.0), scale=1 / 1.5, side_uv=1.0)
        for v in (0.042, STEP - 0.045):
            stick(b, (-STAIR_W, y + v, z - 0.046), (STAIR_W, y + v, z - 0.046), 0.042, 0.004, 2)
        for x in (-1.15, 1.15):
            lash(b, (x, y + 0.042, z - 0.046), (1, 0, 0), 0.05, 0.05, 0.06)
    stair_rail(b, lambda p, q: stick(b, p, q, 0.036, 0.0), lambda p, q: stick(b, p, q, 0.032, 0.006))


# ---------------------------------------------------------------- madera

def boards(b, poly, at, n0, n1, width=0.25, wobble=0.004, joints=0.34, bevel=0.005, sides=True):
    """Tablas a lo largo de v que llenan un polígono, algunas en dos tramos."""
    u0, u1, v0, v1 = box2(poly)
    count = max(1, round((u1 - u0) / width))
    if b.lod == 2:
        count = max(1, math.ceil(count / 4))
    w = (u1 - u0) / count
    for i in range(count):
        a, c = u0 + w * i, u0 + w * (i + 1)
        gap = b.rng.uniform(0.002, 0.005)
        cuts = [v0, v1]
        if b.rng.random() < joints and v1 - v0 > 1.6 and b.lod < 2:
            cuts.insert(1, v0 + (v1 - v0) * b.rng.uniform(0.3, 0.7))
        for lo, hi in zip(cuts, cuts[1:]):
            part = cell(poly, a + (gap if i else 0), c - (gap if i < count - 1 else 0), lo + (0.002 if lo > v0 else 0), hi - (0.002 if hi < v1 else 0))
            if part and area(part) > 0.004:
                d = b.rng.uniform(-wobble, 0)
                if b.lod == 2:
                    b.slab(part, n0 + d, n1 + d, at, 0, bevel, color=(0.74, 0.73, 0.72), sides=sides, scale=0.5)
                else:
                    b.slab(part, n0 + d, n1 + d, at, 0, bevel, color=b.tint(0.52, 0.84, 0.04), sides=sides, uv=strip_uv(b, a, c), side_uv=0.12)


def wood_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    if hole:
        w, z0, z1 = hole
        areas = [rect(-1.5, -w - 0.005, lo, hi), rect(w + 0.005, 1.5, lo, hi), rect(-w - 0.004, w + 0.004, z1 + 0.005, hi)]
        if z0 > 0.2:
            areas.append(rect(-w - 0.004, w + 0.004, lo, z0 - 0.005))
    else:
        areas = [rect(-1.5, 1.5, lo, hi)]
    for a in areas:
        boards(b, a, WALL, 0.022, 0.067, 3 / 13)
    if b.lod == 2:
        b.beam((-1.499, -0.04, h - 0.08), (1.499, -0.04, h - 0.08), 0.115, 0.14)
        for s in (-1, 1):
            b.beam((s * 1.43, -0.04, 0.0), (s * 1.43, -0.04, h - 0.15), 0.14, 0.112, (0, 1, 0))
        if not hole:
            b.beam((-1.36, -0.04, h / 2), (1.36, -0.04, h / 2), 0.115, 0.14)
    else:
        rails = [0.07, 1.5, 2.93] if h > 2 else [0.07, 1.43]
        for z in rails:
            z = min(max(z, lo + 0.07), hi - 0.07)
            spans = [(-1.499, 1.499)]
            if hole and hole[1] - 0.07 < z < hole[2] + 0.07:
                spans = [(-1.499, -hole[0] - 0.14), (hole[0] + 0.14, 1.499)]
            for p, q in spans:
                b.beam((p, -0.04, z), (q, -0.04, z), 0.115, 0.14, jitter=0)
        uprights = [-1.43, 1.43] + ([] if hole else [0])
        for z0, z1 in zip(rails, rails[1:]):
            for x in uprights:
                b.beam((x, -0.04, z0 + 0.071), (x, -0.04, z1 - 0.071), 0.14, 0.112, (0, 1, 0))
            if not hole:
                flip = 1 if z0 < 1 else -1
                for x in (-0.715, 0.715):
                    s = flip * math.copysign(1, x)
                    y = -0.03
                    b.beam((x - s * 0.61, y, z0 + 0.08), (x + s * 0.61, y, z1 - 0.08), 0.11, 0.05, (0, 1, 0))
        for z in (0.10, h - 0.10):
            spans = [(-1.499, 1.499)]
            if hole and hole[1] - 0.05 < z < hole[2]:
                spans = [(-1.499, -hole[0] - 0.11), (hole[0] + 0.11, 1.499)]
            for p, q in spans:
                b.beam((p, 0.082, z), (q, 0.082, z), 0.17, 0.032, (0, 1, 0))
    if hole:
        w, z0, z1 = hole
        window = z0 > 0.2
        base = z0 if window else 0.0
        # Marco del hueco: grueso, asoma de los dos lados.
        for s in (-1, 1):
            b.beam((s * (w + 0.066), 0, base + (LOW if not window else -0.10)), (s * (w + 0.066), 0, z1 + 0.13), 0.13, 0.19, (0, 1, 0), jitter=0)
        b.beam((-w, 0, z1 + 0.066), (w, 0, z1 + 0.066), 0.13, 0.182, (0, 1, 0), jitter=0)
        if window:
            b.beam((-w, 0, z0 - 0.051), (w, 0, z0 - 0.051), 0.10, 0.194, (0, 1, 0), jitter=0)
            if b.lod < 2:
                for x in (-0.72, 0.72):
                    b.beam((x * 0.4, -0.04, 0.14), (x * 0.4, -0.04, z0 - 0.1), 0.1, 0.09, (0, 1, 0))


def wood_deck(b, poly, top, thick=0.055, at=GROUND, depth=0.145):
    boards(b, poly, at, top - thick, top, sides=b.lod < 2)
    small = inset(poly, 0.05)
    normal = at(0, 0, 1) - at(0, 0, 0)
    n = top - thick - 0.002 - depth / 2
    for p, q in edges(small):
        b.beam(at(*p, n), at(*q, n), 0.07, depth, normal)
    if b.lod < 2:
        _, _, v0, v1 = box2(poly)
        for t in (0.34, 0.66):
            v = v0 + (v1 - v0) * t
            strip = cell(poly, -9, 9, v - 0.004, v + 0.004)
            a, c, _, _ = box2(strip)
            b.beam(at(a + 0.09, v, n), at(c - 0.09, v, n), 0.09, depth - 0.01, normal)


def wood_foundation(b, poly):
    wood_deck(b, poly, 0.30, 0.055, GROUND, 0.24)
    corners = inset(poly, 0.18)
    mids = [((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) for p, q in edges(corners)]
    for p in corners + (mids if b.lod < 2 else []):
        b.beam((*p, -1.5), (*p, 0.2), 0.19, 0.19, (0, 1, 0))
    if b.lod == 2:
        return
    # Riostras cruzadas: se ven cuando el terreno cae.
    for p, q in edges(poly, 0.06):
        p, q = Vector(p), Vector(q)
        d = (q - p).normalized()
        out = Vector((d.y, -d.x))
        a, c = p + d * 0.14, q - d * 0.14
        for k, (z0, z1) in enumerate(((-0.86, -0.04), (-0.04, -0.86))):
            shift = out * 0.024 * (k * 2 - 1)
            b.beam((*(a + shift), z0), (*(c + shift), z1), 0.13, 0.045, (out.x, out.y, 0))


def wood_roof(b):
    boards(b, rect(-1.5, 1.5, 0, SLOPE_LEN), SLOPE, -0.075, -0.030, 0.25, 0.0)
    if b.lod < 2:
        # Tablas atravesadas que se pisan, como tejas.
        rows = 11
        w = SLOPE_LEN / rows
        for i in range(rows):
            v0, v1 = i * w, min(SLOPE_LEN, (i + 1) * w + 0.035)
            cut = b.rng.uniform(-0.7, 0.7)
            for lo, hi in ((-1.5, cut - 0.002), (cut + 0.002, 1.5)):
                tone = b.tint(0.6, 0.95)
                b.slab(rect(lo, hi, v0, v1), -0.030, -0.002, shingle(v0), 0, 0.005, color=tone, uv=strip_uv(b, v0, v1, 1), side_uv=0.12)
    else:
        b.slab(rect(-1.5, 1.5, 0, SLOPE_LEN), -0.03, -0.004, SLOPE, 0, grain="u", color=(0.72, 0.71, 0.7), back=False, scale=0.5)
    for u in (-1.44, -0.48, 0.48, 1.44) if b.lod < 2 else (-1.44, 1.44):
        b.beam(SLOPE(u, 0.004, -0.13), SLOPE(u, SLOPE_LEN - 0.004, -0.13), 0.09, 0.11, SLOPE(0, 0, 1) - SLOPE(0, 0, 0))
    for v in (0.05, SLOPE_LEN - 0.05):
        b.beam(SLOPE(-1.39, v, -0.128), SLOPE(1.39, v, -0.128), 0.08, 0.10, SLOPE(0, 0, 1) - SLOPE(0, 0, 0))


def shingle(v0):
    """Cada hilera baja hacia arriba de la pendiente: la de encima la pisa."""
    return lambda u, v, n: SLOPE(u, v, n - (v - v0) * 0.075)


def wood_stairs(b):
    for x in (-1.25, 0, 1.25) if b.lod < 2 else (-1.25, 1.25):
        b.beam((x, -1.40, -0.02 + 0.06), (x, 1.46, 2.80 + 0.04), 0.08, 0.24, (0, -1, 1))
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        parts = 2 if b.lod < 2 else 1
        for k in range(parts):
            d = (STEP + 0.02) / parts
            lo = y - 0.02 + d * k
            v0, v1 = max(-1.5, lo), min(1.5, lo + d - 0.004)
            b.slab(rect(-STAIR_W, STAIR_W, v0, v1), z - 0.05, z - b.rng.uniform(0, 0.003), GROUND, 0, 0.007, color=b.tint(0.66, 0.95), uv=strip_uv(b, v0, v1, 1), side_uv=0.12)
        b.slab(rect(-STAIR_W + 0.03, STAIR_W - 0.03, z - STEP + 0.002, z - 0.052), -(y + 0.045), -(y + 0.015), INNER, 0, 0.0, color=b.tint(0.45, 0.62), uv=strip_uv(b, z - STEP, z - 0.052, 1), side_uv=0.12)
    stair_rail(b, lambda p, q: b.beam(p, q, 0.08, 0.08, (0, 1, 0)), lambda p, q: b.beam(p, q, 0.05, 0.10))


def wood_door(b):
    lo, hi, top = 0.006, 1.094, 2.192
    boards(b, rect(lo, hi, 0.008, top), WALL, -0.012, 0.022, 0.185, 0.003, 0.0)
    if b.lod < 2:
        for z in (0.22, 1.12, 1.98):
            b.beam((lo + 0.02, -0.026, z), (hi - 0.02, -0.026, z), 0.15, 0.027, (0, 1, 0))
        b.beam((lo + 0.1, -0.024, 0.32), (hi - 0.1, -0.024, 1.03), 0.12, 0.022, (0, 1, 0))
        b.beam((lo + 0.1, -0.024, 1.22), (hi - 0.1, -0.024, 1.89), 0.12, 0.022, (0, 1, 0))
    # Herrajes: dos bisagras de fleje y el tirador, con la chapa del nivel de metal.
    for z in (0.22, 1.98):
        iron(b, (0.0, 0.028, z), (0.78, 0.028, z), 0.055, 0.010, 1)
        if b.lod < 2:
            b.tube([(0.004, 0.014, z - 0.05), (0.004, 0.014, z + 0.05)], [0.016] * 2, 6, 1, u_repeat=0.1, color=lambda *_: (0.55, 0.5, 0.48))
        if b.lod == 0:
            for x in (0.12, 0.34, 0.56, 0.73):
                rivet(b, (x, 0.033, z), (0, 1, 0), 0.012, 1)
    handles(b, 1)


def handles(b, mat):
    if b.lod == 2:
        return
    for s in (-1, 1):
        pts = [(0.985, s * 0.020, 1.16), (0.985, s * 0.0385, 1.19), (0.985, s * 0.0385, 1.33), (0.985, s * 0.020, 1.36)]
        b.tube(pts, [0.009] * 4, 5 if b.lod == 0 else 3, mat, u_repeat=0.1, color=lambda *_: (0.5, 0.47, 0.45), cap=False)


# ---------------------------------------------------------------- piedra

def chip(b, poly, amount):
    """Rompe las esquinas de un bloque: ninguna queda en punta y ninguna es igual a otra."""
    out = []
    n = len(poly)
    for i in range(n):
        p, q, r = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        la, lb = (p - q).length, (r - q).length
        if b.lod == 0 and min(la, lb) > 0.09 and b.rng.random() < 0.72:
            big = 2.6 if b.rng.random() < 0.18 else 1.0
            a, c = b.rng.uniform(0.35, 1.1) * amount * big, b.rng.uniform(0.35, 1.1) * amount * big
            out += [tuple(q + (p - q) / la * min(a, la * 0.4)), tuple(q + (r - q) / lb * min(c, lb * 0.4))]
        else:
            out.append(tuple(q))
    return out


STONE_UV = 0.8


def block(b, poly, n0, n1, at, joint=0.009, bevel=0.016, amount=0.026, tone=None, proud=0.008, back=False):
    small = inset(poly, joint)
    if area(small) < 0.002:
        return
    shape = chip(b, small, amount)
    d = b.rng.uniform(-proud, 0)
    tilt = b.rng.uniform(-0.022, 0.022), b.rng.uniform(-0.022, 0.022)
    if b.lod == 2 or proud < 0.005:
        d, tilt = d if b.lod < 2 else 0.0, (0.0, 0.0)
    u0, u1, v0, v1 = box2(poly)
    cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
    lift = lambda u, v: min(0.0, (u - cu) * tilt[0] + (v - cv) * tilt[1]) if proud else 0.0
    b.slab(shape, n0, n1 + d, at, 0, bevel, back=back, grain=b.rng.choice("uv"), scale=STONE_UV,
           color=tone or b.tint(0.46, 0.80, 0.045), bump=min(0.0, d + proud) * 0.5, lift=lift)


MORTAR = (0.52, 0.51, 0.49)
# Igual que `QUOINS` de `pieces-bake.ts`: la textura `masonry` es una pared entera de 3 x 3 m con sus sillares.
QUOIN_ROWS, QUOIN_LONG, QUOIN_SHORT = 8, 0.46, 0.29
STONE, MASONRY, TIMBER = 0, 1, 2


def face_uv(u, v):
    return ((u + 1.5) / 3, v / 3)


def quoins(b, at, n0, n1, v0, v1, uv=face_uv, level=True):
    """Los sillares de las puntas, con bulto sobre los que ya trae dibujados la textura. Sus cantos van apenas torcidos:
    donde se cruzan dos paredes, dos cantos a nivel quedarían encimados y titilarían."""
    if b.lod == 2:
        return
    tall = 3 / QUOIN_ROWS
    for i in range(math.floor(v0 / tall + 0.06), math.ceil(v1 / tall - 0.06)):
        z0, z1 = max(v0, tall * i), min(v1, tall * (i + 1))
        for s in (-1, 1):
            reach = (QUOIN_LONG if (i % QUOIN_ROWS + (0 if s < 0 else 1)) % 2 == 0 else QUOIN_SHORT) - 0.010
            # Entra 3 mm: más afuera quedaría encimado con el canto del piso.
            u0, u1 = sorted((s * 1.4962, s * (1.5 - reach)))
            d = b.rng.uniform(-0.004, 0)
            skew = lambda: b.rng.choice(((0.002, 0.014), (0.014, 0.002)))
            low = skew() if z0 > v0 or not level else (0, 0)
            high = skew() if z1 < v1 or not level else (0, 0)
            b.slab([(u0, z0 + low[0]), (u1, z0 + low[1]), (u1, z1 - high[1]), (u0, z1 - high[0])], n0, n1 + d, at, MASONRY, 0.012,
                   back=False, color=b.tint(0.86, 1.0, 0.01), uv=uv, side_uv=0.33)


def timber(b):
    """Madera clara y lavada, menos naranja que la del nivel de madera."""
    k = b.rng.uniform(0.9, 1.0)
    return (k * 0.96, k * 0.99, k)


def flags(b, poly, at, n0, n1, size=0.62, joint=0.008):
    """Lajas de forma irregular: se parte la planta con cortes torcidos hasta que ninguna queda grande."""
    pending, done = [poly], []
    while pending:
        part = pending.pop()
        u0, u1, v0, v1 = box2(part)
        wide, tall = u1 - u0, v1 - v0
        if max(wide, tall) < size * (1.55 if b.lod < 2 else 3) or len(done) > 60:
            done.append(part)
            continue
        cut = b.rng.uniform(0.38, 0.62)
        slant = b.rng.uniform(-0.16, 0.16) * min(wide, tall)
        cu, cv = u0 + wide * cut, v0 + tall * cut
        p, q = ((cu - slant, v0), (cu + slant, v1)) if wide > tall else ((u0, cv - slant), (u1, cv + slant))
        halves = [slice_poly(part, p, q, k) for k in (1, -1)]
        pending += [h for h in halves if h]
    for part in done:
        block(b, part, n0, n1, at, joint=joint, bevel=0.010, amount=0.03, proud=0.004, tone=b.tint(0.68, 1.0, 0.03))


def slice_poly(poly, p, q, keep):
    """Lo que queda de un polígono convexo de un lado de la recta `p`-`q`."""
    side = lambda a: keep * ((q[0] - p[0]) * (a[1] - p[1]) - (q[1] - p[1]) * (a[0] - p[0]))
    out = []
    for a, c in zip(poly, poly[1:] + poly[:1]):
        da, dc = side(a), side(c)
        if da >= 0:
            out.append(a)
        if da * dc < 0:
            t = da / (da - dc)
            out.append((a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t))
    clean = [a for i, a in enumerate(out) if math.dist(a, out[i - 1]) > 1e-5]
    return clean if len(clean) >= 3 and area(clean) > 1e-4 else []


def stone_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    if hole:
        w, z0, z1 = hole
        areas = [rect(-1.5, -w - 0.02, lo, hi), rect(w + 0.02, 1.5, lo, hi), rect(-w - 0.02, w + 0.02, z1 + 0.02, hi)]
        if z0 > 0.2:
            areas.append(rect(-w - 0.02, w + 0.02, lo, z0 - 0.02))
    else:
        areas = [rect(-1.5, 1.5, lo, hi)]
    # El paño queda apenas hundido entre los sillares, igual de los dos lados.
    # La punta entra 6 mm: la tapan los sillares y no titila con la pared de al lado.
    for a in areas:
        core = [(max(-1.494, min(1.494, p[0])), p[1]) for p in a]
        b.slab(core, -0.079, 0.079, WALL, MASONRY, 0, color=(0.97, 0.97, 0.97) if b.lod < 2 else (0.92, 0.92, 0.92), uv=face_uv, side_uv=0.33)
    quoins(b, WALL, 0.0, 0.1, lo, hi)
    quoins(b, INNER, 0.0, 0.1, lo, hi)
    if b.lod == 2:
        for s in (-1, 1):
            b.slab(rect(*sorted((s * 1.5, s * 1.3)), lo, hi), -0.1, 0.1, WALL, MASONRY, 0, color=(0.92, 0.92, 0.92), uv=face_uv, side_uv=0.33)
    if not hole:
        return
    # Marco de madera clara: grueso, asoma de los dos lados.
    w, z0, z1 = hole
    window = z0 > 0.2
    for s in (-1, 1):
        b.beam((s * (w + 0.061), 0, z0 - 0.09 if window else LOW), (s * (w + 0.061), 0, z1 + 0.12), 0.12, 0.196, (0, 1, 0), TIMBER, color=timber(b), jitter=0)
    b.beam((-w, 0, z1 + 0.061), (w, 0, z1 + 0.061), 0.12, 0.19, (0, 1, 0), TIMBER, color=timber(b), jitter=0)
    if window:
        b.beam((-w, 0, z0 - 0.051), (w, 0, z0 - 0.051), 0.10, 0.2, (0, 1, 0), TIMBER, color=timber(b), jitter=0)


def stone_deck(b, poly, top, thick):
    b.slab(poly, top - thick, top - 0.018, GROUND, STONE, 0, color=MORTAR, scale=STONE_UV)
    flags(b, poly, GROUND, top - 0.04, top)
    if b.lod == 2:
        return
    # Canto a la vista.
    for p, q in edges(poly):
        at, length, _, _ = outward(poly, p, q)
        n = 4
        cuts = [0] + [length * (i + b.rng.uniform(-0.2, 0.2)) / n for i in range(1, n)] + [length]
        for a, c in zip(cuts, cuts[1:]):
            block(b, rect(a, c, top - thick, top - 0.024), -0.03, 0.0, at, joint=0.005, bevel=0.009, amount=0.012, proud=0.002, tone=b.tint(0.62, 0.9, 0.03))


def stone_floor(b, poly):
    stone_deck(b, poly, 0, 0.14 if b.lod < 2 else 0.2)
    if b.lod == 2:
        return
    small = inset(poly, 0.10)
    for p, q in edges(small):
        b.beam((*p, -0.165), (*q, -0.165), 0.18, 0.069, mat=0, bevel=0.012, color=b.tint(0.5, 0.7), scale=STONE_UV)
    _, _, v0, v1 = box2(poly)
    a, c, _, _ = box2(cell(poly, -9, 9, (v0 + v1) / 2 - 0.01, (v0 + v1) / 2 + 0.01))
    b.beam((a + 0.12, (v0 + v1) / 2, -0.166), (c - 0.12, (v0 + v1) / 2, -0.166), 0.2, 0.066, mat=0, bevel=0.012, color=b.tint(0.5, 0.7), scale=STONE_UV)


def stone_foundation(b, poly):
    """Lajas arriba y muro de piedra hasta el fondo."""
    b.slab(poly, 0.0, 0.282, GROUND, STONE, 0, color=MORTAR, scale=STONE_UV, sides=False, back=False)
    flags(b, poly, GROUND, 0.26, 0.30)
    for p, q in edges(poly):
        at, length, _, _ = outward(poly, p, q)
        # La hilada de arriba coincide con la de la pared que se apoya: por eso la altura corre 1,5 m.
        uv = lambda u, v: (u / 3, (v - 0.3) / 3)
        b.slab(rect(0, length, -1.5, 0.284), -0.05, -0.021, at, MASONRY, 0, back=False, color=(0.95, 0.95, 0.95), uv=uv, side_uv=0.33, sides=b.lod == 2)
        middle = plane(at(length / 2, 0.3, 0), at(1, 0, 0) - at(0, 0, 0), (0, 0, 1), at(0, 0, 1) - at(0, 0, 0))
        quoins(b, middle, -0.06, 0.0, -1.8, -0.016, uv=lambda u, v: ((u + 1.5) / 3, v / 3), level=False)


def stone_roof(b):
    """Lajas que se pisan de abajo hacia arriba, sobre una losa con dos vigas."""
    area_ = rect(-1.5, 1.5, 0, SLOPE_LEN)
    b.slab(area_, -0.15, -0.045, SLOPE, 0, 0, color=(0.55, 0.53, 0.50), scale=STONE_UV)
    rows = 8 if b.lod < 2 else 4
    w = SLOPE_LEN / rows
    for r in range(rows):
        at = lambda u, v, n, a=w * r: SLOPE(u, v, n - (v - a) * 0.06)
        count = 6 if b.lod < 2 else 2
        x = 3 / count
        cuts = [-1.5] + [-1.5 + x * (i + (0.25 if r % 2 else -0.2) + b.rng.uniform(-0.12, 0.12)) for i in range(1, count)] + [1.5]
        for p, q in zip(cuts, cuts[1:]):
            block(b, rect(p, q, w * r, min(SLOPE_LEN, w * (r + 1) + 0.03)), -0.055, 0.0, at, joint=0.005, bevel=0.010, amount=0.03, proud=0.007, tone=b.tint(0.6, 0.95, 0.03))
    if b.lod < 2:
        for u in (-1.38, 0, 1.38):
            b.beam(SLOPE(u, 0.01, -0.175), SLOPE(u, SLOPE_LEN - 0.01, -0.175), 0.2, 0.06, SLOPE(0, 0, 1) - SLOPE(0, 0, 0), bevel=0.012, color=b.tint(0.5, 0.7), scale=STONE_UV)


def stone_stairs(b):
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        n = 4 if b.lod < 2 else 1
        cuts = [-STAIR_W] + [-STAIR_W + 2 * STAIR_W * (k + (0.2 if i % 2 else -0.2) + b.rng.uniform(-0.08, 0.08)) / n for k in range(1, n)] + [STAIR_W]
        for p, q in zip(cuts, cuts[1:]):
            tone = b.tint(0.68, 1.0, 0.03)
            # Huella y contrahuella en un solo bloque.
            block(b, rect(p, q, y, min(1.5, y + STEP + 0.02)), z - 0.16, z, GROUND, joint=0.004, bevel=0.016, amount=0.02, tone=tone, proud=0.003)
            block(b, rect(p, q, z - STEP, z - 0.155), -(y + 0.08), -(y + 0.018), INNER, joint=0.004, bevel=0.008, amount=0.012, tone=tuple(c * 0.82 for c in tone), proud=0.002)
    # Costados llenos y losa de abajo: se ve desde el piso de abajo.
    run = plane((0, -1.44, 0.0), (1, 0, 0), Vector((0, 1, 1)).normalized(), Vector((0, -1, 1)).normalized())
    b.slab(rect(-STAIR_W + 0.02, STAIR_W - 0.02, 0.03, 4.12), -0.10, 0.03, run, 0, 0, color=(0.6, 0.58, 0.55), scale=STONE_UV)
    for s in (-1, 1):
        x = s * (STAIR_W - 0.09)
        for i in (0, 2, 4, 6) if b.lod < 2 else (0, 6):
            y, z = -1.5 + STEP * (i + 0.5), STEP * (i + 1)
            b.beam((x, y, z - 0.1), (x, y, z + 0.80), 0.17, 0.17, (0, 1, 0), bevel=0.018, color=b.tint(0.6, 0.85), scale=STONE_UV)
        b.beam((x, -1.5 + STEP * 0.1, STEP * 0.6 + 0.85), (x, -1.5 + STEP * 7.2, STEP * 7.7 + 0.85), 0.2, 0.13, bevel=0.022, color=b.tint(0.65, 0.85), scale=STONE_UV)


# ---------------------------------------------------------------- metal

def rivet(b, p, n, r=0.014, mat=0):
    if b.lod:
        return
    p, n = Vector(p), Vector(n).normalized()
    s = n.orthogonal().normalized()
    o = n.cross(s)
    tone = (0.62, 0.55, 0.5)
    top = b.vert(p + n * r * 0.75, (0.45, 0.45), n, tone)
    ring = []
    for i in range(6):
        d = s * math.cos(i * math.pi / 3) + o * math.sin(i * math.pi / 3)
        ring.append(b.vert(p + d * r, (0.45 + d.x * 0.02, 0.45 + d.z * 0.02), d + n * 0.4, tone))
    for i in range(6):
        b.face((ring[i], ring[(i + 1) % 6], top), mat)


def iron(b, p, q, width, depth, mat=0, up=(0, 1, 0), tone=None):
    """Perfil o fleje: usa la franja del borde de la chapa, con sus remaches y su óxido."""
    b.beam(p, q, width, depth, up, mat, 0.003 if depth < 0.03 else 0.006, tone or b.tint(0.6, 0.85), uv_wrap=min(1.0, 0.1 / width * 1.0), jitter=0)


def plates(b, poly, at, n0, n1, size=1.0, back=True, lap=0.004, tones=(0.72, 1.0), mat=0, front=True):
    """Chapas: cada una usa la textura entera, así el óxido cae en sus bordes. Las cortadas en diagonal conservan la escala."""
    u0, u1, v0, v1 = box2(poly)
    cu, cv = max(1, round((u1 - u0) / size)), max(1, round((v1 - v0) / size))
    du, dv = (u1 - u0) / cu, (v1 - v0) / cv
    for i in range(cu):
        for j in range(cv):
            a, c = u0 + du * i, v0 + dv * j
            part = cell(poly, a, a + du, c, c + dv)
            if not part or area(part) < 0.004:
                continue
            fu, fv = b.rng.random() < 0.5, False
            # Una chapa angosta usa parte de la textura para no estirar los remaches.
            ku, kv = min(1.0, du / size * 1.15) if du < size * 0.8 else 1.0, min(1.0, dv / size * 1.15) if dv < size * 0.8 else 1.0

            def mapping(u, v, a=a, c=c, fu=fu, fv=fv, ku=ku, kv=kv):
                x, y = (u - a) / du * ku, (v - c) / dv * kv
                return (1 - x if fu else x, 1 - y if fv else y)
            d = -lap * ((i + j) % 2)
            b.slab(part, n0, n1 + d, at, mat, 0.003 if front else 0, back=back, front=front, uv=mapping, color=b.tint(*tones, 0.02), side_uv=0.3)


IRON, PLATE = 0, 1
# Ondas por metro, igual que `WAVES` de `pieces-bake.ts`. Franjas de la textura: óxido oscuro, naranja, zinc y amarillento.
WAVES = 12
DARK, ORANGE, ZINC, YELLOW = range(4)


def corrugated(b, center, size, angle, at, n, bounds, strip=DARK, lying=False, tone=None, amp=0.003, rim=0.010):
    """Chapa acanalada recortada a `bounds`: `size` es ancho (cruza las ondas, hasta 1 m) y largo."""
    w, l = size
    if lying:
        angle += 90
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    spot = lambda x, y: (center[0] + x * c - y * s, center[1] + x * s + y * c)
    local = lambda p: ((p[0] - center[0]) * c + (p[1] - center[1]) * s, -(p[0] - center[0]) * s + (p[1] - center[1]) * c)
    tone = tone or b.tint(0.76, 1.0, 0.04)
    first, down = math.floor(b.rng.uniform(0, 1 - w) * WAVES + 0.001) / WAVES, b.rng.random()
    first = max(0.0, min(first, 1 - w))
    mapping = lambda x, y: ((strip + min(0.998, max(0.002, first + x + w / 2))) / 4, down + y / 2)
    up = at(0, 0, 1) - at(0, 0, 0)
    dark = tuple(k * 0.5 for k in tone)
    u0, u1, v0, v1 = bounds

    def lift(x):
        # Cresta en la mitad de cada onda, como en la textura.
        t = (first + x + w / 2) * WAVES
        return amp * (1 - 4 * abs(t - math.floor(t) - 0.5)) if b.lod == 0 else 0.0
    cuts = [-w / 2, w / 2]
    if b.lod == 0:
        k = math.ceil(first * WAVES * 2 + 1e-6)
        while k / (WAVES * 2) < first + w - 1e-6:
            cuts.append(k / (WAVES * 2) - first - w / 2)
            k += 1
        cuts.sort()
    for a, e in zip(cuts, cuts[1:]):
        if e - a < 1e-5:
            continue
        part = cell([spot(a, -l / 2), spot(e, -l / 2), spot(e, l / 2), spot(a, l / 2)], u0, u1, v0, v1)
        if part and area(part) > 1e-6:
            inner = [local(p) for p in part]
            b.poly([at(*p, n + lift(q[0])) for p, q in zip(part, inner)], [up] * len(part), [mapping(*q) for q in inner], tone, IRON, up)
    # Canto de la chapa: es lo que la separa de la de abajo.
    whole = cell([spot(-w / 2, -l / 2), spot(w / 2, -l / 2), spot(w / 2, l / 2), spot(-w / 2, l / 2)], u0, u1, v0, v1)
    if not whole or b.lod == 2:
        return
    mid = at(sum(p[0] for p in whole) / len(whole), sum(p[1] for p in whole) / len(whole), n)
    for p, q in edges(whole):
        x, y = at(*p, n), at(*q, n)
        out = (y - x).cross(up).normalized()
        if out.dot((x + y) / 2 - mid) < 0:
            out = -out
        m, k = mapping(*local(p)), mapping(*local(q))
        b.poly([at(*p, n - rim), at(*q, n - rim), y, x], [out] * 4, [m, k, k, m], dark, IRON, out)


def patchwork(b, u0, u1, v0, v1, at, n, extra=1.0, dim=1.0):
    """Paño cerrado de chapas de distinto tamaño que se pisan, con remiendos torcidos encima."""
    rng, bounds = b.rng, (u0, u1, v0, v1)
    wide, tall = u1 - u0, v1 - v0

    def look(low=0.72, high=1.0):
        pick = rng.random() * (1 if b.lod < 2 else 0.86)
        return dict(strip=DARK if pick < 0.42 else ORANGE if pick < 0.86 else ZINC if pick < 0.94 else YELLOW,
                    tone=tuple(k * dim for k in b.tint(low, high, 0.04)))
    # Chapas de base, en columnas: nunca queda un agujero entre dos.
    columns = max(1, math.ceil(wide / 0.92))
    w = wide / columns
    for i in range(columns):
        rows = max(1, round(tall / 1.15)) if b.lod < 2 else 1
        cuts = [0] + [tall * (k + rng.uniform(-0.16, 0.16)) / rows for k in range(1, rows)] + [tall]
        for k, (a, c) in enumerate(zip(cuts, cuts[1:])):
            over = 0.05 if rows > 1 else 0
            corrugated(b, (u0 + w * (i + 0.5), v0 + (a + c) / 2), (min(1.0, w + 0.07), c - a + over * 2), rng.uniform(-1.4, 1.4) if b.lod < 2 else 0,
                       at, n + 0.006 * ((i + k) % 2), bounds, **look())
    if b.lod == 2:
        return
    # Remiendos: en cuatro capas separadas más que la onda; en una misma capa nunca se tocan.
    taken = [[], [], [], []]
    for i in range(round(wide * tall * 1.9 * extra)):
        spot = (u0 + wide * ((i * 0.618 + rng.uniform(0, 0.2)) % 1), v0 + tall * ((i * 0.381 + rng.uniform(0, 0.25)) % 1))
        size, turn, lying = (rng.uniform(0.3, 0.72), rng.uniform(0.4, 1.05)), rng.gauss(0, 5), rng.random() < 0.36
        reach = math.hypot(*size) / 2
        style = look()
        for k, layer in enumerate(taken):
            if all(math.dist(spot, other) > reach + far for other, far in layer):
                layer.append((spot, reach))
                corrugated(b, spot, size, turn, at, n + 0.0155 + 0.0075 * k, bounds, lying=lying, **style)
                break


def metal_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    if hole:
        w, z0, z1 = hole
        areas = [rect(-1.5, -w - 0.002, lo, hi), rect(w + 0.002, 1.5, lo, hi), rect(-w, w, z1 + 0.002, hi)]
        if z0 > 0.2:
            areas.append(rect(-w, w, lo, z0 - 0.002))
    else:
        areas = [rect(-1.5, 1.5, lo, hi)]
    for a in areas:
        u0, u1, v0, v1 = box2(a)
        # Plancha de atrás: da los cantos y lo que se ve de adentro.
        plates(b, a, WALL, 0.030, 0.052, mat=PLATE, front=False, tones=(0.6, 0.82))
        patchwork(b, u0, u1, v0, v1, WALL, 0.060)
    # Adentro: chapas grandes entre los perfiles del bastidor.
    if b.lod < 2:
        for a in areas:
            u0, u1, v0, v1 = box2(a)
            patchwork(b, -u1, -u0, v0, v1, plane((0, 0, 0), (-1, 0, 0), (0, 0, 1), (0, -1, 0)), -0.018, 0.0, 0.8)
    ins = -0.034
    for z in ((0.055, h / 2, h - 0.06) if h > 2 and b.lod < 2 else (0.055, h - 0.06)):
        spans = [(-1.499, 1.499)]
        if hole and hole[1] - 0.06 < z < hole[2] + 0.05:
            spans = [(-1.499, -hole[0] - 0.08), (hole[0] + 0.08, 1.499)]
        for p, q in spans:
            iron(b, (p, ins, z), (q, ins, z), 0.10, 0.125, PLATE)
            for i in range(round((q - p) / 0.5)):
                rivet(b, (p + 0.25 + 0.5 * i, ins - 0.0615, z), (0, -1, 0), 0.013, PLATE)
    for x in (-1.45, 1.45) + (() if hole or b.lod == 2 else (0,)):
        iron(b, (x, ins + 0.002, 0.1), (x, ins + 0.002, h - 0.11), 0.095, 0.118, PLATE)
    if hole:
        w, z0, z1 = hole
        window = z0 > 0.2
        base = z0 - 0.08 if window else LOW
        tone = (0.85, 0.8, 0.76)
        for s in (-1, 1):
            iron(b, (s * (w + 0.041), 0.004, base), (s * (w + 0.041), 0.004, z1 + 0.08), 0.08, 0.200, PLATE, tone=tone)
            for i in range(round((z1 - base) / 0.4)):
                for n in (1, -1):
                    rivet(b, (s * (w + 0.041), 0.004 + n * 0.098, base + 0.2 + 0.4 * i), (0, n, 0), 0.012, PLATE)
        iron(b, (-w, 0.004, z1 + 0.041), (w, 0.004, z1 + 0.041), 0.08, 0.196, PLATE, tone=tone)
        if window:
            iron(b, (-w, 0.004, z0 - 0.041), (w, 0.004, z0 - 0.041), 0.08, 0.196, PLATE, tone=tone)


def metal_deck(b, poly, top, thick, at=GROUND, frame=0.15, cover=True):
    if cover:
        plates(b, poly, at, top - thick, top, tones=(0.72, 1.0), lap=0.003, mat=PLATE)
    normal = at(0, 0, 1) - at(0, 0, 0)
    n = top - thick - 0.001 - frame / 2
    for p, q in edges(poly, 0.045):
        iron(b, at(*p, n), at(*q, n), 0.08, frame, PLATE, normal)
    if b.lod == 2:
        return
    _, _, v0, v1 = box2(poly)
    for t in (0.333, 0.667):
        v = v0 + (v1 - v0) * t
        a, c, _, _ = box2(cell(poly, -9, 9, v - 0.004, v + 0.004))
        iron(b, at(a + 0.08, v, n), at(c - 0.08, v, n), 0.09, frame - 0.02, PLATE, normal)
    if not cover:
        return
    for p, q in edges(poly, 0.05):
        length = math.dist(p, q)
        for i in range(round(length / 0.375)):
            t = (i + 0.5) / round(length / 0.375)
            rivet(b, at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, top - 0.002), normal, 0.013, PLATE)


def metal_foundation(b, poly):
    metal_deck(b, poly, 0.30, 0.03, GROUND, 0.265)
    for p in inset(poly, 0.12):
        iron(b, (*p, -1.5), (*p, 0.1), 0.16, 0.16, PLATE)
    # Faldón de chapas remendadas entre pilotes, con un fleje arriba.
    for p, q in edges(poly, 0.012):
        at, length, d, out = outward(poly, p, q)
        patchwork(b, 0.0, length, -1.5, 0.10, at, -0.036, 0.8, 0.94)
        p, q = Vector((*p, 0.16)), Vector((*q, 0.16))
        iron(b, p + d * 0.02 + out * -0.006, q - d * 0.02 + out * -0.006, 0.17, 0.03, PLATE, out, (0.86, 0.8, 0.76))
        for i in range(6):
            rivet(b, p + d * (length * (i + 0.5) / 6) + out * 0.008, out, mat=PLATE)


def metal_roof(b):
    metal_deck(b, rect(-1.5, 1.5, 0, SLOPE_LEN), -0.012, 0.02, SLOPE, 0.12, cover=False)
    # De abajo, planchas; de arriba, chapas acanaladas a favor de la pendiente.
    plates(b, rect(-1.5, 1.5, 0, SLOPE_LEN), SLOPE, -0.034, -0.026, mat=PLATE, front=False, tones=(0.6, 0.85))
    patchwork(b, -1.5, 1.5, 0, SLOPE_LEN, SLOPE, -0.024, 0.6)


def metal_stairs(b):
    for s in (-1, 1):
        x = s * (STAIR_W - 0.03)
        iron(b, (x, -1.42, 0.07), (x, 1.44, 2.89), 0.05, 0.26, PLATE, (0, -1, 1), (0.8, 0.75, 0.7))
    if b.lod < 2:
        iron(b, (0, -1.38, 0.0), (0, 1.44, 2.80), 0.08, 0.12, PLATE, (0, -1, 1))
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        for k in range(3 if b.lod < 2 else 1):
            n = 3 if b.lod < 2 else 1
            p, q = -STAIR_W + 0.055 + (2 * STAIR_W - 0.11) * k / n, -STAIR_W + 0.055 + (2 * STAIR_W - 0.11) * (k + 1) / n
            flip = b.rng.random() < 0.5
            mapping = lambda u, v, p=p, q=q, y=y, flip=flip: ((u - p) / (q - p), (v - y) / 0.93 if flip else 1 - (v - y) / 0.93)
            b.slab(rect(p, q, y, y + STEP), z - 0.018, z, GROUND, PLATE, 0.003, uv=mapping, color=b.tint(0.72, 1.0))
        iron(b, (-STAIR_W + 0.055, y + 0.012, z - 0.065), (STAIR_W - 0.055, y + 0.012, z - 0.065), 0.09, 0.022, PLATE, tone=(0.8, 0.74, 0.7))
        for x in (-1.2, -0.6, 0, 0.6, 1.2):
            rivet(b, (x, y + 0.001, z - 0.065), (0, -1, 0), 0.011, PLATE)
    pipe = lambda p, q, r: b.tube([p, q], [r] * 2, [8, 5, 3][b.lod], PLATE, u_repeat=0.12, color=lambda *_: (0.8, 0.74, 0.7), cap=b.lod < 2)
    stair_rail(b, lambda p, q: pipe(p, q, 0.024), lambda p, q: pipe(p, q, 0.022))


def metal_door(b):
    lo, hi, top = 0.006, 1.094, 2.192
    split = 1.1
    for z0, z1 in ((0.008, split), (split, top)):
        plates(b, rect(lo, hi, z0, z1), WALL, -0.018, 0.018, 1.1, lap=0, mat=PLATE)
    # Remiendos: chapas acostadas en el medio y parches torcidos, de los dos lados.
    back = plane((hi + lo, 0, 0), (-1, 0, 0), (0, 0, 1), (0, -1, 0))
    patches = [((0.55, 1.62), (0.42, 0.74), 1.5, ORANGE, True), ((0.50, 1.26), (0.24, 0.70), -2.0, ZINC, True), ((0.36, 0.52), (0.36, 0.62), 4.0, DARK, False),
               ((0.74, 0.38), (0.40, 0.34), -5.0, YELLOW, True), ((0.80, 1.93), (0.34, 0.26), 3.0, DARK, True)]
    inner = (lo + 0.05, hi - 0.05, 0.06, top - 0.05)
    for k, (at, side) in enumerate(((WALL, 1), (back, -1))):
        for i, (spot, size, turn, strip, lying) in enumerate(patches[k * 2:] if b.lod == 0 or k == 0 else []):
            corrugated(b, spot, size, turn * side, at, 0.0215 + 0.0048 * i, inner, strip, lying, b.tint(0.8, 1.0), 0.003, 0.008)
    # Marco de perfil de los dos lados y un travesaño.
    for n in (0.027, -0.027):
        up = (0, 1, 0)
        for x in (lo + 0.045, hi - 0.045):
            iron(b, (x, n, 0.008), (x, n, top), 0.09, 0.022, PLATE, up, (0.86, 0.8, 0.75))
            for i in range(6):
                rivet(b, (x, n + math.copysign(0.0085, n), 0.2 + 0.36 * i), (0, n, 0), 0.011, PLATE)
        for z in (0.053, 0.86, top - 0.045):
            iron(b, (lo + 0.09, n, z), (hi - 0.09, n, z), 0.09, 0.0215, PLATE, up, (0.82, 0.75, 0.7))
    if b.lod < 2:
        for z in (0.35, 1.1, 1.85):
            b.tube([(0.004, 0.0, z - 0.09), (0.004, 0.0, z + 0.09)], [0.022] * 2, 8 if b.lod == 0 else 5, PLATE, u_repeat=0.1, color=lambda *_: (0.7, 0.64, 0.6))
    handles(b, PLATE)


# ---------------------------------------------------------------- armado

WINDOW = (WIN_W, WIN_LO, WIN_HI)
DOORWAY = (DOOR_W, 0.0, DOOR_H)


def tier(wall, foundation, floor, roof, stairs):
    return {
        "foundation": lambda b: foundation(b, SQUARE), "foundation_tri": lambda b: foundation(b, TRI),
        "wall": wall, "half_wall": lambda b: wall(b, 1.5),
        "door_frame": lambda b: wall(b, 3.0, DOORWAY), "window_frame": lambda b: wall(b, 3.0, WINDOW),
        "floor": lambda b: floor(b, SQUARE), "floor_tri": lambda b: floor(b, TRI), "roof": roof, "stairs": stairs,
    }


TIERS = {
    "twig": (["brush", "straw"], tier(twig_wall, twig_foundation, lambda b, p: twig_deck(b, p, 0), twig_roof, twig_stairs)),
    "wood": (["planks", "plate"], {**tier(wood_wall, wood_foundation, lambda b, p: wood_deck(b, p, 0), wood_roof, wood_stairs), "door": wood_door}),
    "stone": (["stone", "masonry", "planks"], tier(stone_wall, stone_foundation, stone_floor, stone_roof, stone_stairs)),
    "metal": (["iron", "plate"], {**tier(metal_wall, metal_foundation, lambda b, p: metal_deck(b, p, 0, 0.03, GROUND, 0.165), metal_roof, metal_stairs), "door": metal_door}),
}

def settle(b, name):
    """En una esquina se cruzan el extremo derecho de una pared y el izquierdo de la otra: con 3 mm de caída a lo
    largo, sus travesaños nunca quedan a la misma altura. En la cumbrera pasa lo mismo con los costados."""
    if name in ("wall", "half_wall", "door_frame", "window_frame"):
        b.verts = [(x, y, z + x * 0.001) for x, y, z in b.verts]
    if name == "roof":
        b.verts = [(x + 0.003, y, z) for x, y, z in b.verts]


materials, pieces = TIERS[TIER]
for index, (name, make) in enumerate(pieces.items()):
    reset()
    counts = []
    for lod in range(3):
        b = Piece(index * 7 + len(TIER), lod, materials.index("planks") if "planks" in materials else None)
        make(b)
        settle(b, name)
        used = sorted(set(b.mats))
        b.mats = [used.index(m) for m in b.mats]
        counts.append(triangles(b.build(f"LOD{lod}", [materials[m] for m in used])))
    if name == "door":
        # Dónde va la cerradura: sobre la cara de afuera, del lado del tirador.
        lock = bpy.data.objects.new("lock", None)
        lock.location = (0.985, 0.036, 1.02)
        bpy.context.scene.collection.objects.link(lock)
    print("TRIS", f"{name}_{TIER}", *counts)
    export(os.path.join(OUT, f"{name}_{TIER}.glb"))
