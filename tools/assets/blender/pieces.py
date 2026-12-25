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


class Piece(Builder):
    """Malla de una pieza en un nivel de detalle."""

    def __init__(self, seed, lod):
        super().__init__()
        self.rng, self.lod = random.Random(seed), lod

    def tint(self, lo=0.72, hi=1.0, warm=0.03):
        k, w = self.rng.uniform(lo, hi), self.rng.uniform(-warm, warm)
        return (min(1, k * (1 + w)), k, min(1, k * (1 - w)))

    def poly(self, pts, normals, uvs, color, mat, facing):
        flat = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        ids = [self.vert(p, uv, n, color) for p, uv, n in zip(pts, uvs, normals)]
        self.face(ids if flat.dot(facing) >= 0 else ids[::-1], mat)

    def slab(self, poly, n0, n1, at, mat=0, bevel=0.0, back=True, sides=True, front=True, grain="v", scale=1.0,
             offset=None, color=(1, 1, 1), bump=0.0, uv=None, lift=None):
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
                return (x + c, g) if along else (x, g + c)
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
        mapping = None
        if uv_wrap:
            shift = self.rng.randrange(8) / 8
            mapping = lambda u, v: ((u + width / 2) * uv_wrap, shift + v)
        self.slab(rect(-width / 2, width / 2, 0, length), -depth / 2, depth / 2, at, mat, bevel, color=color or self.tint(), scale=scale, uv=mapping)


# ---------------------------------------------------------------- ramas

BARK, ROPE = 0, 1


def stick(b, p, q, r, bend=0.012, knots=True, parts=4):
    """Rama entre dos puntos: algo torcida, más fina en una punta, con nudos."""
    rng = b.rng
    p, q = Vector(p), Vector(q)
    length = (q - p).length
    axis = (q - p).normalized()
    s = axis.orthogonal().normalized()
    o = axis.cross(s)
    phase, wave, thin = rng.uniform(0, 6.3), rng.uniform(1.6, 3.2), rng.uniform(0.72, 0.9)
    knot, tone, spin = rng.uniform(0.2, 0.8), b.tint(0.55, 1.0, 0.07), rng.uniform(0, 6.3)
    if rng.random() < 0.5:
        p, q, axis = q, p, -axis
    n = max(1, [min(parts, round(length / 0.75) + 1), min(2, round(length / 1.2)), 1][b.lod])
    path, radii = [], []
    for i in range(n + 1):
        t = i / n
        # En las puntas el desvío es cero: la pieza de al lado empalma.
        d = math.sin(t * math.pi) * bend * min(1, length)
        path.append(p.lerp(q, t) + (s * math.sin(phase + t * wave * 2) + o * math.cos(phase + t * wave * 3)) * d)
        k = 1 - (1 - thin) * t + (0.12 * math.exp(-((t - knot) * 9) ** 2) if knots else 0)
        radii.append(lambda a, k=k: r * k * (1 + 0.06 * math.cos(2 * a + spin)))
    b.tube(path, radii, [6 if r > 0.045 else 5, 4, 3][b.lod], BARK, v_scale=1.0, u_repeat=0.3, color=lambda *_: tone, cap=b.lod < 2)


def lash(b, center, axis, rx, ry=None, width=0.045):
    """Atadura: un anillo de soga ancho, con el bulto de las vueltas."""
    if b.lod == 2:
        return
    axis = Vector(axis).normalized()
    s = Vector((0, 1, 0)) if abs(axis.y) < 0.8 else Vector((1, 0, 0))
    s = (s - axis * s.dot(axis)).normalized()
    o = axis.cross(s)
    ry = ry or rx
    sides = 7 if b.lod == 0 else 4
    prof = [(-1, 0.9), (-0.35, 1.08), (0.35, 1.0), (1, 0.9)] if b.lod == 0 else [(-1, 1.0), (1, 1.0)]
    tone, tilt = b.tint(0.8, 1.0), b.rng.uniform(-0.25, 0.25)
    rows = []
    for t, k in prof:
        row = []
        for i in range(sides + 1):
            a = -2 * math.pi * i / sides
            n = s * math.cos(a) + o * math.sin(a)
            pos = Vector(center) + s * math.cos(a) * ry * k + o * math.sin(a) * rx * k + axis * (t * width / 2 + math.cos(a) * tilt * rx)
            row.append(b.vert(pos, (t * width * 4, i / sides * 1.2), n + axis * t * 0.5, tone))
        rows.append(row)
    b.grid(rows, ROPE)
    # El sentido depende del eje: se corrige mirando la primera cara.
    count = (len(prof) - 1) * sides
    f = b.faces[-count]
    v0, v1, v2 = (Vector(b.verts[i]) for i in f[:3])
    if (v1 - v0).cross(v2 - v0).dot(Vector(b.normals[f[0]])) < 0:
        for i in range(len(b.faces) - count, len(b.faces)):
            b.faces[i] = b.faces[i][::-1]


def twig_columns(b, poly, at, n, step=0.112, r=(0.022, 0.044), top=None, trim=0.0):
    """Ramas paralelas a v que llenan un polígono. Con `top`, la cara de arriba queda a esa altura."""
    u0, u1, _, _ = box2(poly)
    count = max(1, round((u1 - u0) / step))
    w = (u1 - u0) / count
    for i in range(count):
        rad = b.rng.uniform(*r)
        u = u0 + w * (i + 0.5) + b.rng.uniform(-1, 1) * max(0, w / 2 - rad) * 0.7
        strip = cell(poly, u - 0.004, u + 0.004, -9, 9)
        if not strip:
            continue
        _, _, v0, v1 = box2(strip)
        lo, hi = v0 + trim, v1 - trim - (b.rng.uniform(0, 0.03) if trim else 0)
        if hi - lo < 0.12:
            continue
        h = n if top is None else top - rad * 1.06 - b.rng.uniform(0.001, 0.007)
        lean = 0 if top is not None else b.rng.uniform(-0.022, 0.022)
        a, c = max(u0 + 0.02, min(u1 - 0.02, u - lean)), max(u0 + 0.02, min(u1 - 0.02, u + lean))
        stick(b, at(a, lo, h), at(c, hi, h), rad, 0.004 if top is not None else 0.022, knots=top is None)


def twig_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    cols = [rect(-1.44, 1.44, lo, hi)]
    if hole:
        w, z0, z1 = hole
        cols = [rect(-1.44, -w - 0.09, lo, hi), rect(w + 0.09, 1.44, lo, hi), rect(-w - 0.08, w + 0.08, z1 + 0.09, hi)]
        if z0 > 0.2:
            cols.append(rect(-w - 0.08, w + 0.08, lo, z0 - 0.09))
    for c in cols:
        twig_columns(b, c, WALL, 0.042)
    posts = [-1.445, 1.445]
    for x in posts:
        stick(b, (x, 0, lo), (x, 0, hi), 0.052, 0.004)
    rails = [0.2, h / 2, h - 0.16] if h > 2 else [0.2, h - 0.16]
    for z in rails:
        if hole and hole[1] - 0.02 < z < hole[2]:
            for s in (-1, 1):
                stick(b, (s * 1.495, -0.045, z), (s * (hole[0] + 0.05), -0.045, z), 0.038)
        else:
            stick(b, (-1.495, -0.045, z), (1.495, -0.045, z), 0.038, 0.008)
        for x in posts:
            lash(b, (x, -0.016, z), (0.5 * math.copysign(1, x), 0, 1), 0.068, 0.082, 0.075)
    if hole:
        w, z0, z1 = hole
        for s in (-1, 1):
            stick(b, (s * (w + 0.047), 0, lo), (s * (w + 0.047), 0, hi), 0.042, 0.0)
        stick(b, (-w - 0.12, 0, z1 + 0.047), (w + 0.12, 0, z1 + 0.047), 0.042, 0.0)
        if z0 > 0.2:
            stick(b, (-w - 0.12, 0, z0 - 0.047), (w + 0.12, 0, z0 - 0.047), 0.042, 0.0)
        for s in (-1, 1):
            for z in ([z1 + 0.05, z0 - 0.05] if z0 > 0.2 else [z1 + 0.05]):
                lash(b, (s * (w + 0.055), 0, z), (s, 0, 1), 0.06, 0.056)
    else:
        # Diagonal del lado de adentro.
        stick(b, (-1.35, -0.062, 0.12), (1.35, -0.062, h - 0.12), 0.028, 0.004)
        lash(b, (0, -0.03, h / 2), (1, 0, 1), 0.055, 0.075)
        for x in (-0.72, 0.72):
            for z in rails:
                lash(b, (x, -0.002, z), (0.6 * math.copysign(1, x), 0, 1), 0.058, 0.094, 0.07)


def twig_deck(b, poly, top, low, at=GROUND, trim=0.0):
    twig_columns(b, poly, at, 0, 0.088, (0.036, 0.043), top, trim)
    _, _, v0, v1 = box2(poly)
    count = max(3, round((v1 - v0) / 0.75))
    for i in range(count):
        v = v0 + 0.09 + (v1 - v0 - 0.18) * i / (count - 1)
        strip = cell(poly, -9, 9, v - 0.004, v + 0.004)
        if not strip:
            continue
        a, c, _, _ = box2(strip)
        if c - a < 0.25:
            continue
        r = 0.05
        n = top - 0.08 - r
        stick(b, at(a + 0.01, v, n), at(c - 0.01, v, n), r, 0.006)
        for u in (a + 0.14, c - 0.14):
            along = at(1, 0, 0) - at(0, 0, 0)
            lash(b, at(u, v, n + 0.02), along, 0.064, 0.064, 0.06)
    return low


def edges(poly, gap=0.0):
    small = inset(poly, gap) if gap else poly
    return list(zip(small, small[1:] + small[:1]))


def twig_foundation(b, poly):
    twig_deck(b, poly, 0.30, 0)
    for p, q in edges(poly, 0.075):
        stick(b, (*p, 0.075), (*q, 0.075), 0.072, 0.0)
    for p in inset(poly, 0.16):
        stick(b, (*p, -1.5), (*p, 0.2), 0.082, 0.006, parts=2)
        lash(b, (p[0], p[1], 0.06), (0, 0, 1), 0.098, 0.098, 0.09)
    for p, q in edges(poly, 0.16):
        m = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        stick(b, (*m, -1.5), (*m, 0.2), 0.07, 0.006, parts=2)
        stick(b, (*p, -0.95), (*m, 0.0), 0.036, parts=2)
        stick(b, (*q, -0.95), (*m, 0.0), 0.036, parts=2)


def twig_roof(b):
    twig_deck(b, rect(-1.5, 1.5, 0, SLOPE_LEN), 0, 0, SLOPE)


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
        stick(b, (x, -1.42, 0.02), (x, 1.44, 2.86), 0.075, 0.0)
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        for k in range(4):
            r = b.rng.uniform(0.042, 0.047)
            stick(b, (-STAIR_W, y + 0.047 + 0.0935 * k, z - r), (STAIR_W, y + 0.047 + 0.0935 * k, z - r), r, 0.006)
        if i % 2 == 0:
            for x in (-1.05, 1.05):
                lash(b, (x, y + 0.19, z - 0.09), (0, 1, 1), 0.09, 0.09, 0.07)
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
                b.slab(part, n0 + d, n1 + d, at, 0, bevel, color=b.tint(0.66, 1.0) if b.lod < 2 else (0.83, 0.83, 0.83), sides=sides)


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
                b.beam((p, -0.04, z), (q, -0.04, z), 0.115, 0.14)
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
                b.slab(rect(lo, hi, v0, v1), -0.030, -0.002, shingle(v0), 0, 0.005, grain="u", color=tone)
    else:
        b.slab(rect(-1.5, 1.5, 0, SLOPE_LEN), -0.03, -0.004, SLOPE, 0, grain="u", color=(0.78, 0.78, 0.78), back=False)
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
            b.slab(rect(-STAIR_W, STAIR_W, max(-1.5, lo), min(1.5, lo + d - 0.004)), z - 0.05, z - b.rng.uniform(0, 0.003), GROUND, 0, 0.007, grain="u", color=b.tint())
        b.slab(rect(-STAIR_W + 0.03, STAIR_W - 0.03, z - STEP + 0.002, z - 0.052), -(y + 0.045), -(y + 0.015), INNER, 0, 0.0, grain="u", color=b.tint(0.5, 0.72))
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


def courses(b, poly, at, n0, n1, height=0.375, width=0.56, ends=False, **more):
    """Hiladas trabadas que llenan un polígono."""
    u0, u1, v0, v1 = box2(poly)
    if b.lod == 2:
        height, width = height * 2, width * 2.7
    rows = max(1, round((v1 - v0) / height))
    h = (v1 - v0) / rows
    for r in range(rows):
        lo, hi = v0 + h * r, v0 + h * (r + 1)
        strip = cell(poly, -9, 9, lo, hi)
        if not strip:
            continue
        a, c, _, _ = box2(strip)
        count = max(1, round((c - a) / width))
        w = (c - a) / count
        cuts = [a] + [a + w * (i + (0.27 if r % 2 else -0.23) + b.rng.uniform(-0.13, 0.13)) for i in range(1, count)] + [c]
        if count > 1 and r % 2:
            cuts.insert(1, a + w * 0.52)
        cuts = sorted(cuts)
        for p, q in zip(cuts, cuts[1:]):
            part = cell(strip, p, q, lo, hi)
            if part and ends:
                part = [(u + math.copysign(0.0085, u) if abs(abs(u) - 1.5) < 1e-4 else u, v) for u, v in part]
            if part and area(part) > 0.006:
                block(b, part, n0, n1, at, **more)


MORTAR = (0.30, 0.285, 0.27)
PLASTER = (1.0, 0.97, 0.92)


def stone_wall(b, h=3.0, hole=None):
    lo, hi = LOW, h + HIGH
    if hole:
        w, z0, z1 = hole
        areas = [rect(-1.5, -w, lo, hi), rect(w, 1.5, lo, hi), rect(-w, w, z1, hi)]
        if z0 > 0.2:
            areas.append(rect(-w, w, lo, z0))
    else:
        areas = [rect(-1.5, 1.5, lo, hi)]
    for a in areas:
        u0, u1, v0, v1 = box2(a)
        # Núcleo: junta hundida afuera, revoque adentro.
        core = [(max(-1.496, min(1.496, p[0])), p[1]) for p in a]
        b.slab(core, -0.05, 0.080, WALL, 0, 0, back=False, color=MORTAR, scale=STONE_UV)
        inner = [(-p[0], p[1]) for p in core]
        flip = plane((0, 0, 0), (-1, 0, 0), (0, 0, 1), (0, -1, 0))
        b.slab(inner, 0.0, 0.074, flip, 0, 0, back=False, color=PLASTER, scale=0.45)
        full = v1 - v0 > 1.2
        if hole and full and b.lod < 2:
            # Jamba: bloques largos y cortos, pasantes al hueco.
            s = -1 if u1 < 0 else 1
            edge = s * hole[0]
            rows = 8
            for r in range(rows):
                z, zz = v0 + (v1 - v0) * r / rows, v0 + (v1 - v0) * (r + 1) / rows
                reach = 0.34 if r % 2 else 0.22
                block(b, rect(*sorted((edge, edge + s * reach)), z, zz), -0.1, 0.1, WALL, joint=0.006, proud=0, back=True)
                rest = rect(*sorted((edge + s * reach, s * 1.5)), z, zz)
                half = (rest[0][0] + rest[1][0]) / 2 + b.rng.uniform(-0.08, 0.08)
                grow = [0.0085 if abs(abs(u) - 1.5) < 1e-4 else 0 for u in (rest[0][0], rest[1][0])]
                block(b, rect(rest[0][0] - grow[0], half, z, zz), 0.03, 0.1, WALL)
                block(b, rect(half, rest[1][0] + grow[1], z, zz), 0.03, 0.1, WALL)
        elif hole and not full and b.lod < 2:
            # Dintel o antepecho: una piedra entera contra el hueco.
            top = v0 >= hole[2] - 0.01
            near = (v0, v0 + 0.3) if top else (v1 - 0.16, v1)
            block(b, rect(u0, u1, *near), -0.1, 0.1, WALL, joint=0.004, proud=0, back=True, tone=(0.8, 0.79, 0.77))
            far = (near[1], v1) if top else (v0, near[0])
            courses(b, rect(u0, u1, *far), WALL, 0.03, 0.1, 0.32 if not top else 0.5, 0.5)
        else:
            courses(b, a, WALL, 0.03, 0.1, ends=True)
    # Adentro: zócalo, remate y pilastras de piedra labrada sobre el revoque.
    flat = dict(joint=0.004, bevel=0.012, amount=0.012, proud=0.003)
    if b.lod == 2:
        return
    bands = [(lo, 0.2), (hi - 0.2, hi)]
    for z0, z1 in bands:
        spans = [(-1.5, 1.5)]
        if hole and not (hole[1] > 0.3 or z0 > 1):
            spans = [(-1.5, -hole[0] - 0.34), (hole[0] + 0.34, 1.5)]
        for p, q in spans:
            n = max(1, round((q - p) / 0.6))
            for i in range(n):
                block(b, rect(p + (q - p) * i / n, p + (q - p) * (i + 1) / n, z0, z1), 0.05, 0.1, INNER, tone=b.tint(0.50, 0.70), **flat)
    for s in (-1, 1):
        n = 5 if h > 2 else 2
        for i in range(n):
            z0, z1 = 0.2 + (hi - 0.4) * i / n, 0.2 + (hi - 0.4) * (i + 1) / n
            block(b, rect(*sorted((s * 1.5, s * 1.28)), z0, z1), 0.05, 0.1, INNER, tone=b.tint(0.50, 0.70), **flat)


def stone_deck(b, poly, top, thick):
    b.slab(poly, top - thick, top - 0.022, GROUND, 0, 0, color=MORTAR, scale=STONE_UV)
    courses(b, poly, GROUND, top - 0.05, top, 0.5, 0.62, joint=0.007, bevel=0.010, amount=0.022, proud=0.004)
    if b.lod == 2:
        return
    # Canto a la vista y nervios de abajo.
    for p, q in edges(poly):
        p, q = Vector((*p, 0)), Vector((*q, 0))
        d = (q - p).normalized()
        out = Vector((d.y, -d.x, 0))
        if out.dot((p + q) / 2 - Vector((sum(a[0] for a in poly) / len(poly), sum(a[1] for a in poly) / len(poly), 0))) < 0:
            out = -out
        at = plane(p, d, (0, 0, 1), out)
        n = 5
        for i in range(n):
            length = (q - p).length
            block(b, rect(length * i / n, length * (i + 1) / n, top - thick, top - 0.024), -0.03, 0.0, at, joint=0.005, bevel=0.009, amount=0.012, proud=0.002)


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
    """Losas arriba y muro de contención hasta el fondo."""
    b.slab(poly, 0.0, 0.278, GROUND, 0, 0, color=MORTAR, scale=STONE_UV, sides=False, back=False)
    courses(b, poly, GROUND, 0.25, 0.30, 0.5, 0.62, joint=0.007, bevel=0.010, amount=0.022, proud=0.004)
    mid = Vector((sum(a[0] for a in poly) / len(poly), sum(a[1] for a in poly) / len(poly), 0))
    for p, q in edges(poly):
        p, q = Vector((*p, 0)), Vector((*q, 0))
        d = (q - p).normalized()
        out = Vector((d.y, -d.x, 0))
        if out.dot((p + q) / 2 - mid) < 0:
            out = -out
        at = plane(p, d, (0, 0, 1), out)
        length = (q - p).length
        b.slab(rect(0, length, -1.5, 0.296), -0.05, -0.022, at, 0, 0, back=False, color=MORTAR, scale=STONE_UV, sides=False)
        courses(b, rect(0, length, -1.5, 0.299), at, -0.06, 0.0, 0.45, 0.86)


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
            block(b, rect(p, q, w * r, min(SLOPE_LEN, w * (r + 1) + 0.03)), -0.055, 0.0, at, joint=0.005, bevel=0.010, amount=0.03, proud=0.007)
    if b.lod < 2:
        for u in (-1.38, 0, 1.38):
            b.beam(SLOPE(u, 0.01, -0.175), SLOPE(u, SLOPE_LEN - 0.01, -0.175), 0.2, 0.06, SLOPE(0, 0, 1) - SLOPE(0, 0, 0), bevel=0.012, color=b.tint(0.5, 0.7), scale=STONE_UV)


def stone_stairs(b):
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        n = 4 if b.lod < 2 else 1
        cuts = [-STAIR_W] + [-STAIR_W + 2 * STAIR_W * (k + (0.2 if i % 2 else -0.2) + b.rng.uniform(-0.08, 0.08)) / n for k in range(1, n)] + [STAIR_W]
        for p, q in zip(cuts, cuts[1:]):
            tone = b.tint(0.55, 0.92, 0.045)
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


def plates(b, poly, at, n0, n1, size=1.0, back=True, lap=0.004, tones=(0.72, 1.0)):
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
            b.slab(part, n0, n1 + d, at, 0, 0.003, back=back, uv=mapping, color=b.tint(*tones, 0.02))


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
        plates(b, a, WALL, 0.030, 0.062)
    # Afuera: flejes que tapan las juntas.
    strap = 0.074
    full = [(-1.5 + 0.045, lo, hi), (1.5 - 0.045, lo, hi)] + ([] if hole else [(-0.5, lo, hi), (0.5, lo, hi)])
    for x, z0_, z1_ in full:
        iron(b, (x, strap, z0_), (x, strap, z1_), 0.09, 0.026, tone=(0.74, 0.70, 0.67))
        for i in range(round((z1_ - z0_) / 0.25)):
            rivet(b, (x, strap + 0.012, z0_ + 0.125 + 0.25 * i), (0, 1, 0))
    for z in (0.06, h - 0.06):
        spans = [(-1.41, 1.41)]
        if hole and z < 1 and hole[1] < 0.2:
            spans = [(-1.41, -hole[0] - 0.09), (hole[0] + 0.09, 1.41)]
        for p, q in spans:
            iron(b, (p, strap - 0.003, z), (q, strap - 0.003, z), 0.10, 0.024, tone=(0.70, 0.66, 0.63))
    # Adentro: bastidor de perfiles, rehundido entre ellos.
    ins = -0.034
    for z in ((0.055, h / 2, h - 0.06) if h > 2 and b.lod < 2 else (0.055, h - 0.06)):
        spans = [(-1.499, 1.499)]
        if hole and hole[1] - 0.06 < z < hole[2] + 0.05:
            spans = [(-1.499, -hole[0] - 0.08), (hole[0] + 0.08, 1.499)]
        for p, q in spans:
            iron(b, (p, ins, z), (q, ins, z), 0.10, 0.125)
            for i in range(round((q - p) / 0.3)):
                rivet(b, (p + 0.15 + 0.3 * i, ins - 0.0615, z), (0, -1, 0), 0.013)
    for x in (-1.45, 1.45) + (() if hole or b.lod == 2 else (0,)):
        iron(b, (x, ins + 0.002, 0.1), (x, ins + 0.002, h - 0.11), 0.095, 0.118)
    if not hole and b.lod < 2:
        for x in (-0.725, 0.725):
            s = 1 if x > 0 else -1
            for z0_, z1_ in (((0.12, h / 2 - 0.06), (h / 2 + 0.06, h - 0.12)) if h > 2 else ((0.12, h - 0.12),)):
                k = s if z0_ < 1 else -s
                iron(b, (x - k * 0.64, 0.004, z0_), (x + k * 0.64, 0.004, z1_), 0.07, 0.03, tone=(0.55, 0.52, 0.5))
    if hole:
        w, z0, z1 = hole
        window = z0 > 0.2
        base = z0 - 0.08 if window else LOW
        for s in (-1, 1):
            iron(b, (s * (w + 0.041), 0, base), (s * (w + 0.041), 0, z1 + 0.08), 0.08, 0.192, tone=(0.78, 0.72, 0.68))
            for i in range(round((z1 - base) / 0.24)):
                for n in (1, -1):
                    rivet(b, (s * (w + 0.041), n * 0.094, base + 0.14 + 0.24 * i), (0, n, 0), 0.012)
        iron(b, (-w, 0, z1 + 0.041), (w, 0, z1 + 0.041), 0.08, 0.188, tone=(0.78, 0.72, 0.68))
        if window:
            iron(b, (-w, 0, z0 - 0.041), (w, 0, z0 - 0.041), 0.08, 0.188, tone=(0.78, 0.72, 0.68))


def metal_deck(b, poly, top, thick, at=GROUND, frame=0.15):
    plates(b, poly, at, top - thick, top, tones=(0.66, 0.92), lap=0.003)
    normal = at(0, 0, 1) - at(0, 0, 0)
    n = top - thick - 0.001 - frame / 2
    for p, q in edges(poly, 0.045):
        iron(b, at(*p, n), at(*q, n), 0.08, frame, up=normal)
    if b.lod == 2:
        return
    _, _, v0, v1 = box2(poly)
    for t in (0.333, 0.667):
        v = v0 + (v1 - v0) * t
        a, c, _, _ = box2(cell(poly, -9, 9, v - 0.004, v + 0.004))
        iron(b, at(a + 0.08, v, n), at(c - 0.08, v, n), 0.09, frame - 0.02, up=normal)
    for p, q in edges(poly, 0.05):
        length = math.dist(p, q)
        for i in range(round(length / 0.375)):
            t = (i + 0.5) / round(length / 0.375)
            rivet(b, at(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, top - 0.002), normal, 0.013)


def metal_foundation(b, poly):
    metal_deck(b, poly, 0.30, 0.03, GROUND, 0.265)
    corners = inset(poly, 0.12)
    for p in corners:
        iron(b, (*p, -1.5), (*p, 0.1), 0.16, 0.16)
    mid = Vector((sum(a[0] for a in poly) / len(poly), sum(a[1] for a in poly) / len(poly), 0))
    # Faldón de chapa entre pilotes.
    for p, q in edges(poly, 0.012):
        p, q = Vector((*p, 0)), Vector((*q, 0))
        d = (q - p).normalized()
        out = Vector((d.y, -d.x, 0))
        if out.dot((p + q) / 2 - mid) < 0:
            out = -out
        at = plane(p, d, (0, 0, 1), out)
        length = (q - p).length
        plates(b, rect(0.03, length - 0.03, -1.5, 0.0), at, -0.05, -0.03, tones=(0.5, 0.75), back=False)
        iron(b, p + d * 0.02 + Vector((0, 0, 0.13)) + out * -0.01, q - d * 0.02 + Vector((0, 0, 0.13)) + out * -0.01, 0.1, 0.03, up=out, tone=(0.75, 0.68, 0.63))
        for i in range(8):
            rivet(b, p + d * (length * (i + 0.5) / 8) + Vector((0, 0, 0.13)) + out * 0.004, out)


def metal_roof(b):
    poly = rect(-1.5, 1.5, 0, SLOPE_LEN)
    metal_deck(b, poly, -0.012, 0.02, SLOPE, 0.12)
    normal = SLOPE(0, 0, 1) - SLOPE(0, 0, 0)
    for u in (-0.5, 0.5):
        iron(b, SLOPE(u, 0.003, -0.012), SLOPE(u, SLOPE_LEN - 0.003, -0.012), 0.085, 0.024, up=normal, tone=(0.76, 0.7, 0.66))
        for i in range(12):
            rivet(b, SLOPE(u, 0.14 + 0.28 * i, -0.001), normal)


def metal_stairs(b):
    for s in (-1, 1):
        x = s * (STAIR_W - 0.03)
        iron(b, (x, -1.42, 0.07), (x, 1.44, 2.89), 0.05, 0.26, up=(0, -1, 1), tone=(0.66, 0.6, 0.56))
    if b.lod < 2:
        iron(b, (0, -1.38, 0.0), (0, 1.44, 2.80), 0.08, 0.12, up=(0, -1, 1))
    for i in range(STEPS):
        y, z = -1.5 + STEP * i, STEP * (i + 1)
        for k in range(3 if b.lod < 2 else 1):
            n = 3 if b.lod < 2 else 1
            p, q = -STAIR_W + 0.055 + (2 * STAIR_W - 0.11) * k / n, -STAIR_W + 0.055 + (2 * STAIR_W - 0.11) * (k + 1) / n
            flip = b.rng.random() < 0.5
            mapping = lambda u, v, p=p, q=q, y=y, flip=flip: ((u - p) / (q - p), (v - y) / 0.93 if flip else 1 - (v - y) / 0.93)
            b.slab(rect(p, q, y, y + STEP), z - 0.018, z, GROUND, 0, 0.003, uv=mapping, color=b.tint(0.66, 0.92))
        iron(b, (-STAIR_W + 0.055, y + 0.012, z - 0.065), (STAIR_W - 0.055, y + 0.012, z - 0.065), 0.09, 0.022, tone=(0.72, 0.64, 0.58))
        for x in (-1.2, -0.6, 0, 0.6, 1.2):
            rivet(b, (x, y + 0.001, z - 0.065), (0, -1, 0), 0.011)
    pipe = lambda p, q, r: b.tube([p, q], [r] * 2, [8, 5, 3][b.lod], 0, u_repeat=0.12, color=lambda *_: (0.66, 0.6, 0.56), cap=b.lod < 2)
    stair_rail(b, lambda p, q: pipe(p, q, 0.024), lambda p, q: pipe(p, q, 0.022))


def metal_door(b):
    lo, hi, top = 0.006, 1.094, 2.192
    split = 1.1
    for z0, z1 in ((0.008, split), (split, top)):
        plates(b, rect(lo, hi, z0, z1), WALL, -0.018, 0.018, 1.1, lap=0)
    # Marco de perfil de los dos lados, cruz de refuerzo afuera y travesaños adentro.
    for n in (0.025, -0.025):
        up = (0, 1, 0)
        for x in (lo + 0.045, hi - 0.045):
            iron(b, (x, n, 0.008), (x, n, top), 0.09, 0.022, up=up, tone=(0.74, 0.67, 0.62))
            for i in range(9):
                rivet(b, (x, n + math.copysign(0.0105, n), 0.13 + 0.24 * i), (0, n, 0), 0.0055 * 2, 0)
        for z in (0.053, split, top - 0.045):
            iron(b, (lo + 0.09, n, z), (hi - 0.09, n, z), 0.09, 0.0215, up=up, tone=(0.7, 0.63, 0.58))
    if b.lod < 2:
        for z0, z1 in ((0.10, split - 0.05), (split + 0.05, top - 0.1)):
            iron(b, (lo + 0.1, 0.022, z0), (hi - 0.1, 0.022, z1), 0.07, 0.016, tone=(0.62, 0.56, 0.52))
        for z in (0.35, 1.1, 1.85):
            b.tube([(0.004, 0.0, z - 0.09), (0.004, 0.0, z + 0.09)], [0.022] * 2, 8 if b.lod == 0 else 5, 0, u_repeat=0.1, color=lambda *_: (0.6, 0.54, 0.5))
    handles(b, 0)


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
    "twig": (["twig", "rope"], tier(twig_wall, twig_foundation, lambda b, p: twig_deck(b, p, 0, -0.2), twig_roof, twig_stairs)),
    "wood": (["planks", "plate"], {**tier(wood_wall, wood_foundation, lambda b, p: wood_deck(b, p, 0), wood_roof, wood_stairs), "door": wood_door}),
    "stone": (["stone"], tier(stone_wall, stone_foundation, stone_floor, stone_roof, stone_stairs)),
    "metal": (["plate"], {**tier(metal_wall, metal_foundation, lambda b, p: metal_deck(b, p, 0, 0.03, GROUND, 0.165), metal_roof, metal_stairs), "door": metal_door}),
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
        b = Piece(index * 7 + len(TIER), lod)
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
