"""Piezas de la estación: constructor de mallas, chapa acanalada, madera, vías, locomotora y vagones.

Ejes de Blender: X = lado de la estación, Y = frente (en el juego, -Z), Z = arriba. 1 unidad de UV = 2 m.
`Builder.lod` 0 = con biseles, onda de la chapa, clavos y remaches; 1 = las mismas piezas, lisas.
"""
import math
import random

import bpy
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

PITCH = 2 / 16  # una onda de la chapa: 16 por cada 2 m, en fase con las texturas `corrugated_*`
PHASE = 0.54
RAIL_TOP = 0.36
WHITE = (1.0, 1.0, 1.0)


def rot(x=0.0, y=0.0, z=0.0):
    return (Matrix.Rotation(z, 3, "Z") @ Matrix.Rotation(y, 3, "Y") @ Matrix.Rotation(x, 3, "X"))


def shade(rng, lo=0.8, hi=1.1, warm=0.05):
    k = rng.uniform(lo, hi)
    w = rng.uniform(-warm, warm)
    return (k * (1 + w), k, k * (1 - w))


def subtract(rects, holes):
    """Rectángulos (u0, v0, u1, v1) menos huecos."""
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
    return [r for r in rects if r[2] - r[0] > 0.004 and r[3] - r[1] > 0.004]


def round_rect(x0, y0, x1, y1, r, n=3):
    pts = []
    for cx, cy, a in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for i in range(n + 1):
            t = math.radians(a + 90 * i / n)
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return pts


class Builder:
    def __init__(self, lod, name, seed=1):
        self.lod, self.hi, self.name = lod, lod == 0, name
        self.M = Matrix.Identity(4)
        self.rng = random.Random(seed)
        self.v, self.uv, self.c, self.n, self.f, self.m, self.mats = [], [], [], [], [], [], []

    def vert(self, p, uv, c=WHITE, n=None):
        self.v.append(self.M @ Vector(p))
        self.uv.append(uv)
        self.c.append(c)
        self.n.append((self.M.to_3x3() @ Vector(n)).normalized() if n is not None else None)
        return len(self.v) - 1

    def face(self, idx, mat, ref=None, d=None):
        p = [self.v[i] for i in idx]
        n = (p[2] - p[0]).cross(p[3] - p[1]) if len(p) == 4 else (p[1] - p[0]).cross(p[2] - p[0])
        if ref is not None:
            d = sum(p, Vector()) / len(p) - self.M @ Vector(ref)
        elif d is not None:
            d = self.M.to_3x3() @ Vector(d)
        if d is not None and n.dot(d) < 0:
            idx = idx[::-1]
        if mat not in self.mats:
            self.mats.append(mat)
        self.f.append(tuple(idx))
        self.m.append(self.mats.index(mat))

    # --- cajas, tirantes y tablas ---
    def box(self, center, size, mat, r=None, tint=WHITE, bevel=0.008, jit=0.0, along=None, uv=None):
        """Caja biselada de 24 vértices: cada cara conserva su normal y el bisel la funde con la vecina."""
        r = r or Matrix.Identity(3)
        c, h = Vector(center), Vector(size) / 2
        b = min(bevel, min(h) * 0.6) if self.hi else 0.0
        rng = self.rng
        long = along if along is not None else max(range(3), key=lambda i: h[i])
        ou, ov = rng.random(), rng.random()
        if mat == "planks_weathered":
            ou = (rng.randrange(7) + 0.64) / 7  # siete tablas por mapa: cada pieza cae entera en una
        if uv:
            ou, ov = uv
        signs = [(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        shift = {s: Vector([rng.uniform(-jit, jit) for _ in range(3)]) if jit else Vector() for s in signs}
        ids = {}
        for k in range(3):
            a, e = [i for i in range(3) if i != k]
            if a == long:
                a, e = e, a
            for s in signs:
                p = Vector([s[i] * (h[i] if i == k else h[i] - b) for i in range(3)]) + shift[s]
                n = Vector([s[i] if i == k else 0 for i in range(3)])
                ids[(k, s)] = self.vert(c + r @ p, (p[a] / 2 + ou, p[e] / 2 + ov), tint, r @ n)
        for k in range(3):
            a, e = [i for i in range(3) if i != k]
            for sk in (-1, 1):
                def at(sa, se):
                    s = [0, 0, 0]
                    s[k], s[a], s[e] = sk, sa, se
                    return ids[(k, tuple(s))]
                self.face((at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)), mat, ref=center)
        if b <= 0:
            return
        for k in range(3):  # aristas paralelas al eje k
            a, e = [i for i in range(3) if i != k]
            for sa in (-1, 1):
                for se in (-1, 1):
                    lo, hi = [0, 0, 0], [0, 0, 0]
                    lo[k], hi[k] = -1, 1
                    lo[a] = hi[a] = sa
                    lo[e] = hi[e] = se
                    lo, hi = tuple(lo), tuple(hi)
                    self.face((ids[(a, lo)], ids[(a, hi)], ids[(e, hi)], ids[(e, lo)]), mat, ref=center)
        for s in signs:
            self.face((ids[(0, s)], ids[(1, s)], ids[(2, s)]), mat, ref=center)

    def beam(self, p0, p1, w, h, mat, tint=WHITE, bevel=0.01, up=(0, 0, 1), jit=0.0):
        p0, p1 = Vector(p0), Vector(p1)
        y = (p1 - p0).normalized()
        x = y.cross(Vector(up))
        x = x.normalized() if x.length > 1e-4 else Vector((1, 0, 0))
        z = x.cross(y)
        self.box((p0 + p1) / 2, (w, (p1 - p0).length, h), mat, Matrix((x, y, z)).transposed(), tint, bevel, jit, along=1)

    def tube(self, path, radius, mat, sides=8, tint=WHITE, cap=True, curve=0):
        path = [Vector(p) for p in path]
        if curve and self.hi:  # redondea los codos (Catmull-Rom)
            ends = [path[0], *path, path[-1]]
            path = [0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                    for a, b, c, d in zip(ends, ends[1:], ends[2:], ends[3:]) for t in [k / curve for k in range(curve)]] + [path[-1]]
        sides = sides if self.hi else 3
        rows, dist = [], 0.0
        for i, p in enumerate(path):
            if i:
                dist += (p - path[i - 1]).length
            t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            x = t.cross(up).normalized()
            y = x.cross(t)
            r = radius[i] if isinstance(radius, (list, tuple)) else radius
            row = []
            for k in range(sides + 1):
                a = 2 * math.pi * k / sides
                n = x * math.cos(a) + y * math.sin(a)
                row.append(self.vert(p + n * r, (k / sides * max(r, 0.04) * 3.1, dist / 2), tint, n))
            rows.append(row)
        for i in range(len(rows) - 1):
            mid = (path[i] + path[i + 1]) / 2
            for k in range(sides):
                self.face((rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]), mat, ref=mid)
        if cap and self.hi:
            for row, p, q in ((rows[0], path[0], path[1]), (rows[-1], path[-1], path[-2])):
                n = (p - q).normalized()
                ring = [self.vert(self.M.inverted() @ self.v[i], self.uv[i], tint, n) for i in row[:-1]]
                for k in range(1, sides - 1):
                    self.face((ring[0], ring[k], ring[k + 1]), mat, d=n)

    def lathe(self, profile, origin, axis, mat, sides=16, tint=WHITE):
        """Torno: `profile` es (radio, avance por el eje). Arista viva entre tramos."""
        o, t = Vector(origin), Vector(axis).normalized()
        x = t.orthogonal().normalized()
        y = t.cross(x)
        sides = sides if self.hi else max(6, sides // 3)
        for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
            slope = Vector((h1 - h0, r0 - r1))
            if slope.length < 1e-6:
                continue
            slope.normalize()
            rows = ([], [])
            for k in range(sides + 1):
                a = 2 * math.pi * k / sides
                n = x * math.cos(a) + y * math.sin(a)
                nn = n * slope.x + t * slope.y
                for row, r, h in ((rows[0], r0, h0), (rows[1], r1, h1)):
                    uv = (k / sides * max(r0, r1) * 3.1, h / 2) if abs(h1 - h0) > abs(r1 - r0) else (r * math.cos(a) / 2, r * math.sin(a) / 2)
                    row.append(self.vert(o + n * r + t * h, uv, tint, nn))
            a, b = rows
            for k in range(sides):
                n = self.n[a[k]]
                quad = [a[k], a[k + 1], b[k + 1], b[k]]
                if r0 < 1e-5:
                    quad = [a[k], b[k + 1], b[k]]
                elif r1 < 1e-5:
                    quad = [a[k], a[k + 1], b[k]]
                self.face(quad, mat, d=self.M.to_3x3().inverted() @ n)

    def rivet(self, p, n, r=0.014, mat="metal_rust", tint=(0.8, 0.8, 0.8)):
        if not self.hi:
            return
        p, n = Vector(p), Vector(n).normalized()
        x = n.orthogonal().normalized()
        y = n.cross(x)
        top = self.vert(p + n * r * 0.7, (0.5, 0.5), tint, n)
        ring = []
        for k in range(5):
            q = x * math.cos(k * 1.2566) + y * math.sin(k * 1.2566)
            ring.append(self.vert(p + q * r, (0.5 + q.x * 0.01, 0.5), tint, (q + n * 0.5).normalized()))
        for k in range(5):
            self.face((top, ring[k], ring[(k + 1) % 5]), mat, d=n)

    def patch(self, pts, mat, tint=WHITE, both=True, uv=None):
        """Polígono suelto (vidrio, hoja, cartel)."""
        pts = [Vector(p) for p in pts]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
        x = (pts[1] - pts[0]).normalized()
        y = n.cross(x)
        for sign in ((1, -1) if both else (1,)):
            ids = [self.vert(p, uv[i] if uv else ((p - pts[0]).dot(x) / 2, (p - pts[0]).dot(y) / 2), tint, n * sign) for i, p in enumerate(pts)]
            for k in range(1, len(ids) - 1):
                self.face((ids[0], ids[k], ids[k + 1]), mat, d=n * sign)

    def panel(self, o, u, v, outer, holes, thick, mat, tint=WHITE):
        """Chapa plana con huecos redondeados; espesor hacia el reverso de u × v."""
        o, u, v = Vector(o), Vector(u).normalized(), Vector(v).normalized()
        n = u.cross(v)
        loops = [outer, *holes]
        flat = [p for loop in loops for p in loop]
        tris = tessellate_polygon([[Vector((a, b, 0)) for a, b in loop] for loop in loops])
        for sign, off in ((1, 0.0), (-1, -thick)):
            ids = [self.vert(o + u * a + v * b + n * off, (a / 2, b / 2), tint, n * sign) for a, b in flat]
            for t in tris:
                self.face([ids[i] for i in t], mat, d=n * sign)
        for loop, inner in [(outer, False), *[(h, True) for h in holes]]:
            cx = sum(p[0] for p in loop) / len(loop)
            cy = sum(p[1] for p in loop) / len(loop)
            for i, a in enumerate(loop):
                b = loop[(i + 1) % len(loop)]
                mid = Vector(((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy))
                e = Vector((b[1] - a[1], a[0] - b[0]))
                if (e.dot(mid) < 0) != inner:
                    e = -e
                nn = (u * e.x + v * e.y).normalized()
                q = [self.vert(o + u * p[0] + v * p[1] + n * z, (p[0] / 2, p[1] / 2 + z), tint, nn) for p, z in ((a, 0), (b, 0), (b, -thick), (a, -thick))]
                self.face(q, mat, d=nn)

    def loft(self, sections, mat, tint=WHITE, uvs=None):
        rows, dist = [], 0.0
        for i, s in enumerate(sections):
            if i:
                dist += (Vector(s[0]) - Vector(sections[i - 1][0])).length
            row, across = [], 0.0
            for k, p in enumerate(s):
                if k:
                    across += (Vector(p) - Vector(s[k - 1])).length
                row.append(self.vert(p, (dist / 2, across / 2), tint))
            rows.append(row)
        for i in range(len(rows) - 1):
            pts = [Vector(p) for p in (*sections[i], *sections[i + 1])]
            mid = sum(pts, Vector()) / len(pts)
            for k in range(len(rows[0]) - 1):
                self.face((rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]), mat, ref=mid)

    # --- chapa acanalada ---
    def sheet(self, o, u, v, rect, mat, tint=WHITE, holes=(), top=None, rows=3, back="flat", amp=0.016, skew=0.0, curl=0.0, lift=0.0):
        """Chapa con onda de verdad en el plano (o, u, v); la onda corre por v. `curl` levanta una punta."""
        o, u, v = Vector(o), Vector(u).normalized(), Vector(v).normalized()
        n = u.cross(v)
        U0, V0, U1, V1 = rect
        step = PITCH / 4
        ou, ov = self.rng.randrange(16) / 16, self.rng.random()  # cada chapa cae en otra parte del mapa, sin perder la fase
        for u0, v0, u1, v1 in subtract([rect], holes):
            if self.hi:
                cols = [u0] + [k * step for k in range(int(u0 / step) + 1, int(u1 / step) + 1) if u0 + 0.004 < k * step < u1 - 0.004] + [u1]
                nr = max(1, round(rows * (v1 - v0) / (V1 - V0)))
            else:
                k = max(1, round((u1 - u0) / 0.6)) if top or curl else 1
                cols = [u0 + (u1 - u0) * i / k for i in range(k + 1)]
                nr = 1
            for side, detail in ((1, True), (-1, back == "wave")):
                use = cols if detail or not self.hi else [u0, (u0 + u1) / 2, u1]
                grid = []
                nr = nr if side > 0 or curl else 1
                for a in use:
                    vt = min(v1, top(a)) if top else v1
                    ph = 2 * math.pi * a / PITCH + PHASE
                    wave = amp * math.sin(ph) if self.hi and detail else 0.0
                    slope = amp * 2 * math.pi / PITCH * math.cos(ph) if self.hi and detail else 0.0
                    col = []
                    for j in range(nr + 1):
                        b = v0 + max(0.0, vt - v0) * j / nr
                        s, t = (a - U0) / (U1 - U0), (b - V0) / (V1 - V0)
                        bend = curl * (s * (1 - t)) ** 2
                        p = o + u * (a + skew * (b - V0)) + v * b + n * (wave + lift + bend - (0.004 if side < 0 else 0))
                        col.append(self.vert(p, (a / 2 + ou, b / 2 + ov), tint, (n - u * slope) * side))
                    grid.append((col, vt > v0 + 0.002))
                for (c0, k0), (c1, k1) in zip(grid, grid[1:]):
                    if not (k0 or k1):
                        continue
                    for j in range(nr):
                        self.face((c0[j], c1[j], c1[j + 1], c0[j + 1]), mat, d=n * side)

    def object(self, collection=None):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        if mesh.validate(clean_customdata=False):
            print("AVISO: caras repetidas o nulas en", self.name)
        for name in self.mats:
            mesh.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
        if len(mesh.polygons) == len(self.f):
            mesh.polygons.foreach_set("material_index", self.m)
        else:
            by_face = {frozenset(f): m for f, m in zip(self.f, self.m)}
            mesh.polygons.foreach_set("material_index", [by_face[frozenset(f.vertices)] for f in mesh.polygons])
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        layer = mesh.uv_layers.new(name="UVMap")
        for loop in mesh.loops:
            layer.data[loop.index].uv = self.uv[loop.vertex_index]
        tint = mesh.attributes.new("Col", "FLOAT_COLOR", "POINT")
        tint.data.foreach_set("color", [x for c in self.c for x in (*c, 1.0)])
        acc = [Vector() for _ in self.v]
        for f in self.f:
            p = [self.v[i] for i in f]
            n = (p[2] - p[0]).cross(p[3] - p[1]) if len(p) == 4 else (p[1] - p[0]).cross(p[2] - p[0])
            for i in f:
                acc[i] += n
        mesh.normals_split_custom_set_from_vertices([self.n[i] or (acc[i].normalized() if acc[i].length > 1e-12 else Vector((0, 0, 1))) for i in range(len(self.v))])
        obj = bpy.data.objects.new(self.name, mesh)
        (collection or bpy.context.scene.collection).objects.link(obj)
        return obj


# --- vías ---
RAIL = [(-0.065, 0), (0.065, 0), (0.065, 0.012), (0.011, 0.028), (0.011, 0.1), (0.036, 0.11), (0.036, 0.137), (0.026, 0.146),
        (-0.026, 0.146), (-0.036, 0.137), (-0.036, 0.11), (-0.011, 0.1), (-0.011, 0.028), (-0.065, 0.012)]
RAIL_LOW = [(-0.05, 0), (0.05, 0), (0.036, 0.146), (-0.036, 0.146)]


def rail(b, path, tint=(0.8, 0.74, 0.7)):
    """Riel por un camino de puntos (centro de la base)."""
    prof = RAIL if b.hi else RAIL_LOW
    path = [Vector(p) for p in path]
    for i in range(len(path) - 1):
        p, q = path[i], path[i + 1]
        t = (q - p).normalized()
        x = t.cross(Vector((0, 0, 1))).normalized()
        for k, (a, z) in enumerate(prof):
            c, w = prof[(k + 1) % len(prof)]
            n = (x * (w - z) - Vector((0, 0, 1)) * (c - a)).normalized()
            top = z > 0.13 and w > 0.13
            col = (0.95, 0.9, 0.88) if top else tint
            ids = [b.vert(s + x * a1 + Vector((0, 0, z1)), (l / 2, (a1 + z1) / 2 + k * 0.07), col, n)
                   for s, a1, z1, l in ((p, a, z, 0), (p, c, w, 0), (q, c, w, (q - p).length), (q, a, z, (q - p).length))]
            b.face(ids, "metal_rust", d=n)
        if b.hi:
            for s, d in ((p, -t), (q, t)):
                ids = [b.vert(s + x * a + Vector((0, 0, z)), (a, z), tint, d) for a, z in prof]
                for f in tessellate_polygon([[Vector((a, z, 0)) for a, z in prof]]):
                    b.face([ids[i] for i in f], "metal_rust", d=d)


def sleeper(b, x, y, yaw, length=2.35, plates=(-0.7525, 0.7525), broken=False):
    rng = b.rng
    r = rot(rng.uniform(-0.02, 0.02), rng.uniform(-0.012, 0.012), yaw + rng.uniform(-0.03, 0.03))
    z = RAIL_TOP - 0.146 - 0.085 + rng.uniform(-0.012, 0.004)
    b.box((x, y, z), (length * rng.uniform(0.94, 1.03), rng.uniform(0.2, 0.25), 0.15), "wood_sleeper", r, shade(rng, 0.62, 1.0), 0.018, 0.014)
    for a in plates:
        p = Vector((x, y, RAIL_TOP - 0.153)) + rot(z=yaw) @ Vector((a, 0, 0))
        if b.hi:
            b.box(p, (0.27, 0.16, 0.014), "metal_rust", rot(z=yaw), (0.6, 0.55, 0.5), 0.0)
            for s in (-0.1, 0.1):
                b.box(p + rot(z=yaw) @ Vector((s, rng.choice((-0.04, 0.04)), 0.022)), (0.035, 0.03, 0.04), "metal_rust", rot(0, 0, yaw + 0.3), (0.55, 0.5, 0.45), 0.0)


PEBBLE = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
PEBBLE_F = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]


def pebble(b, p, size, mat="gravel_ballast", tint=WHITE):
    rng = b.rng
    r = rot(rng.uniform(0, 6), rng.uniform(0, 6), rng.uniform(0, 6))
    s = Vector((size * rng.uniform(0.7, 1.3), size * rng.uniform(0.6, 1.1), size * rng.uniform(0.45, 0.8)))
    ou, ov = rng.random(), rng.random()
    pts = [Vector(p) + r @ Vector([c * k * rng.uniform(0.75, 1.2) for c, k in zip(q, s)]) for q in PEBBLE]
    for f in PEBBLE_F[:4] + PEBBLE_F[4:]:
        n = (pts[f[1]] - pts[f[0]]).cross(pts[f[2]] - pts[f[0]])
        if n.z < -0.6 * n.length:
            continue
        ids = [b.vert(pts[i], (ou + (pts[i] - pts[0]).x / 2, ov + (pts[i] - pts[0]).y / 2), tint, n if n.length > 1e-9 else (0, 0, 1)) for i in f]
        b.face(ids, mat, ref=p)


# --- material rodante ---
def wheel(b, x, y, r, side, tint=(0.5, 0.46, 0.44)):
    """Rueda con pestaña, llanta, plato y maza; `side` es el lado de afuera."""
    prof = [(0.0, 0.07), (0.075, 0.07), (0.085, 0.03), (r * 0.42, 0.0), (r * 0.8, -0.005), (r * 0.84, 0.03), (r * 0.98, 0.032), (r, 0.02), (r + 0.003, -0.08), (r + 0.03, -0.09), (r + 0.03, -0.12), (0.06, -0.12)]
    b.lathe(prof, (x, y, RAIL_TOP + r), (side, 0, 0), "metal_rust", 22, tint)
    if b.hi:
        for k in range(8):
            a = k * math.pi / 4
            b.rivet((x + side * 0.004, y + math.cos(a) * r * 0.62, RAIL_TOP + r + math.sin(a) * r * 0.62), (side, 0, 0), 0.03, tint=(0.35, 0.32, 0.3))


def leaf_spring(b, x, y, z, length, n=6, tint=(0.45, 0.42, 0.4)):
    n = n if b.hi else 2
    for k in range(n):
        half = length / 2 * (1 - k / (n + 1.2))
        zk = z - k * 0.016
        pts = [(x, y + half * t, zk + 0.07 * t * t * (half / (length / 2)) ** 2) for t in (-1, -0.45, 0.45, 1)]
        for p, q in zip(pts, pts[1:]):
            b.beam(p, q, 0.08, 0.014, "metal_rust", tint, 0.0)
    b.box((x, y, z - n * 0.008), (0.1, 0.09, 0.03 + n * 0.016), "metal_rust", None, tint, 0.006)


def buffer_stock(b, x, y, z, fwd):
    b.box((x, y + fwd * 0.02, z), (0.36, 0.04, 0.36), "metal_rust", None, (0.7, 0.6, 0.55), 0.008)
    for sx in (-0.13, 0.13):
        for sz in (-0.13, 0.13):
            b.rivet((x + sx, y + fwd * 0.04, z + sz), (0, fwd, 0), 0.02)
    b.lathe([(0.125, 0.03), (0.115, 0.2), (0.13, 0.205), (0.13, 0.235), (0.085, 0.235), (0.08, 0.37), (0.235, 0.385), (0.245, 0.4), (0.24, 0.415), (0.15, 0.428), (0.0, 0.432)], (x, y, z), (0, fwd, 0), "metal_rust", 24, (0.55, 0.45, 0.4))


def coupler(b, y, z, fwd):
    b.box((0, y + fwd * 0.03, z), (0.5, 0.06, 0.34), "metal_rust", None, (0.55, 0.48, 0.45), 0.012)
    b.box((0, y + fwd * 0.16, z), (0.2, 0.26, 0.2), "metal_rust", None, (0.45, 0.4, 0.38), 0.02)
    b.box((-0.09, y + fwd * 0.33, z), (0.11, 0.18, 0.26), "metal_rust", rot(z=fwd * 0.25), (0.42, 0.38, 0.36), 0.025)
    b.box((0.11, y + fwd * 0.3, z), (0.08, 0.14, 0.24), "metal_rust", rot(z=-fwd * 0.3), (0.42, 0.38, 0.36), 0.02)
    if b.hi:
        b.tube([(0.02, y + fwd * 0.36, z + 0.16), (0.02, y + fwd * 0.36, z - 0.17)], 0.028, "metal_rust", 8, (0.4, 0.36, 0.34))
    for x in (0.36, -0.36):
        b.tube([(x, y + fwd * 0.03, z + 0.05), (x, y + fwd * 0.14, z + 0.06), (x * 0.97, y + fwd * 0.2, z - 0.06), (x * 0.92, y + fwd * 0.2, z - 0.3), (x * 0.86, y + fwd * 0.17, z - 0.48)], 0.024, "metal_rust", 7, (0.2, 0.19, 0.19), curve=3)
        b.lathe([(0.04, 0), (0.042, 0.07), (0.0, 0.08)], (x * 0.86, y + fwd * 0.17, z - 0.47), (0, 0, -1), "metal_rust", 8, (0.4, 0.36, 0.34))


def louvres(b, x, y0, y1, z0, z1, side, n, tint):
    """Persiana de chapa: aletas inclinadas en el costado (`side` = ±1) o al frente (`side` = 0, normal +Y)."""
    n = n if b.hi else 0
    for k in range(n):
        z = z0 + (z1 - z0) * (k + 0.5) / n
        if side:
            b.box((x + side * 0.012, (y0 + y1) / 2, z), (0.007, y1 - y0, (z1 - z0) / n * 0.95), "metal_rust", rot(y=side * -0.55), tint, 0.0, along=1)
        else:
            b.box(((y0 + y1) / 2, x + 0.012, z), (y1 - y0, 0.007, (z1 - z0) / n * 0.95), "metal_rust", rot(x=0.55), tint, 0.0, along=0)


def hood(b, y0, y1, w, z0, z1, r, tint, nose):
    """Capó de chapa con hombros y punta redondeados. `nose` = +1/-1: extremo redondeado."""
    n = 5 if b.hi else 2
    def section(y, inset):
        hw, h = w / 2 - inset, z1 - inset * 0.8
        rr = max(0.05, r - inset * 0.3)
        pts = [(-hw, z0), (-hw, (z0 + h) / 2), (-hw, h - rr - 0.03)]
        for k in range(n + 1):
            a = math.pi - math.pi / 2 * k / n
            pts.append((-hw + rr + rr * math.cos(a), h - rr + rr * math.sin(a)))
        pts.append((0, h + 0.025))
        pts += [(-x, z) for x, z in pts[:-1][::-1]]
        return [(x, y, z) for x, z in pts]
    front, back = (y1, y0) if nose > 0 else (y0, y1)
    nr = 0.3
    ds = [0, 0.03, 0.1, 0.19, nr] if b.hi else [0, 0.1, nr]
    secs = [section(front - nose * d, nr - math.sqrt(max(0, nr * nr - (nr - d) ** 2))) for d in ds]
    steps = max(1, int(abs(front - back) / 0.5)) if b.hi else 1
    secs += [section(front - nose * (nr + 0.02 + (abs(front - back) - nr - 0.02) * k / steps), 0) for k in range(steps + 1)]
    b.loft(secs, "metal_rust", tint)
    cap = secs[0]
    c = b.vert((0, front, (z0 + z1) / 2), (0, 0.6), tint, (0, nose, 0))
    ring = [b.vert(p, (p[0] / 2, p[2] / 2), tint, (0, nose, 0)) for p in cap]
    for i in range(len(ring)):
        b.face((c, ring[i], ring[(i + 1) % len(ring)]), "metal_rust", d=(0, nose, 0))


def lamp(b, p, n, r, depth, lit="glass_dirty"):
    n = Vector(n)
    b.lathe([(r * 0.6, -depth), (r * 0.95, -depth * 0.55), (r, 0), (r * 1.1, 0.0), (r * 1.1, 0.05), (r * 0.86, 0.055), (r * 0.84, 0.02)], p, n, "metal_rust", 20, (0.7, 0.55, 0.48))
    b.lathe([(r * 0.86, 0.022), (r * 0.5, 0.045), (0, 0.052)], p, n, lit, 16, (0.75, 0.75, 0.72))


def locomotive(b):
    """Diésel de maniobras, sin marca: capó largo, chimenea contra la cabina, capó corto atrás. Frente +Y, centro en el origen."""
    rng = b.rng
    zr = RAIL_TOP
    deck = zr + 1.27
    rust = lambda lo=0.85, hi=1.08: shade(rng, lo, hi, 0.06)
    F, R = 4.55, -4.55
    # bastidor y plataforma, con chapas estriadas sueltas
    for x in (-0.62, 0.62):
        b.box((x, 0, deck - 0.3), (0.12, 8.9, 0.42), "metal_rust", None, (0.55, 0.46, 0.42), 0.012)
    for x in (-1.32, 1.32):
        b.box((x, 0, deck - 0.12), (0.05, 9.0, 0.24), "metal_rust", None, (0.88, 0.74, 0.68), 0.008)
        b.box((x * 0.985, 0, deck - 0.235), (0.1, 9.0, 0.018), "metal_rust", None, (0.7, 0.6, 0.55), 0.004)
        for k in range(28):
            b.rivet((x + math.copysign(0.026, x), -4.3 + k * 0.32, deck - 0.07), (x, 0, 0))
    for k in range(9):
        y = -4.05 + k * 1.0125
        for x in (-1.0, 1.0):
            b.box((x, y, deck + 0.008), (0.7, 1.0, 0.016), "metal_rust", rot(rng.uniform(-0.006, 0.006), rng.uniform(-0.01, 0.01)), rust(0.6, 0.85), 0.004)
    b.box((0, 0, deck - 0.03), (2.6, 9.0, 0.03), "metal_rust", None, (0.45, 0.4, 0.38), 0)
    for f in (1, -1):
        y = F * f
        b.box((0, y, deck - 0.26), (2.7, 0.07, 0.56), "metal_rust", None, rust(0.9, 1.05), 0.012)
        b.box((0, y - f * 0.12, deck + 0.012), (2.74, 0.36, 0.05), "metal_rust", None, (0.75, 0.64, 0.58), 0.012)
        for x in (-1.22, -1.02, -0.55, -0.3, 0.3, 0.55, 1.02, 1.22):
            for z in (deck - 0.05, deck - 0.47):
                b.rivet((x, y + f * 0.036, z), (0, f, 0), 0.02)
        # faldón inferior, con los faldones de los costados
        b.panel((0, y - f * 0.03, zr + 0.17), (-f, 0, 0), (0, 0, 1), [(-1.15, 0.03), (-1.0, 0), (1.0, 0), (1.15, 0.03), (1.25, 0.58), (-1.25, 0.58)], [], 0.04, "metal_rust", (0.72, 0.58, 0.52))
        for x in (-0.62, 0.62):
            b.box((x, y + f * 0.0, zr + 0.42), (0.1, 0.05, 0.5), "metal_rust", None, (0.6, 0.5, 0.45), 0.01)
        for x in (-0.92, 0.92):
            buffer_stock(b, x, y + f * 0.02, zr + 1.03, f)
        coupler(b, y + f * 0.03, zr + 1.0, f)
        # estribos en las esquinas
        for s in (-1, 1):
            yy = y - f * 0.36
            for k, z in enumerate((zr + 0.32, zr + 0.62, zr + 0.93)):
                b.box((s * 1.2, yy, z), (0.34, 0.5, 0.025), "metal_rust", rot(rng.uniform(-0.04, 0.04)), (0.72, 0.6, 0.55), 0.005)
            for d in (-0.26, 0.26):
                b.box((s * 1.24, yy + d, zr + 0.75), (0.26, 0.018, 0.92), "metal_rust", None, (0.66, 0.54, 0.5), 0.004)
        # baranda delantera: baja en curva hacia los costados, como en la lámina
        t, rr = (0.95, 0.72, 0.62), 0.021
        top = deck + 0.98
        yb = y - f * 0.05
        bow = 0.04 if f > 0 else 0
        b.tube([(-1.31, yb - f * 0.62, deck - 0.5), (-1.33, yb - f * 0.6, deck + 0.55), (-1.31, yb - f * 0.5, deck + 0.78), (-1.2, yb - f * 0.12, top - 0.03), (-1.05, yb, top), (0, yb + f * bow, top - 0.015), (1.05, yb, top), (1.2, yb - f * 0.12, top - 0.03), (1.31, yb - f * 0.5, deck + 0.78), (1.33, yb - f * 0.6, deck + 0.55), (1.31, yb - f * 0.62, deck - 0.5)], rr, "metal_rust", 8, t, curve=3)
        for x in (-1.05, -0.42, 0.42, 1.05):
            b.tube([(x, yb, deck), (x * 0.995, yb + f * 0.01, top)], rr * 0.85, "metal_rust", 7, t)
            b.lathe([(0.05, 0), (0.05, 0.02), (0.02, 0.05)], (x, yb, deck + 0.03), (0, 0, 1), "metal_rust", 8, t)
    # capós
    H1, H0, HW = 4.02, 0.85, 1.94
    z1 = deck + 1.62
    hood(b, H0, H1, HW, deck, z1, 0.36, (0.98, 0.86, 0.8), 1)
    hood(b, -4.0, -1.1, 1.86, deck, deck + 1.42, 0.3, (0.92, 0.8, 0.74), -1)
    for y0, y1, w, zt, count in ((H0 + 0.05, H1 - 0.32, HW, deck + 1.18, 5), (-3.66, -1.15, 1.86, deck + 1.0, 4)):
        for s in (-1, 1):
            x = s * w / 2
            b.box((x + s * 0.012, (y0 + y1) / 2, zt + 0.05), (0.035, y1 - y0 + 0.1, 0.03), "metal_rust", None, (0.72, 0.6, 0.54), 0.006)
            b.box((x + s * 0.014, (y0 + y1) / 2, deck + 0.05), (0.04, y1 - y0 + 0.1, 0.07), "metal_rust", None, (0.7, 0.58, 0.52), 0.006)
            step = (y1 - y0) / count
            for k in range(count):
                a, c = y0 + k * step + 0.012, y0 + (k + 1) * step - 0.012
                tone = rust(0.82, 1.12)
                ajar = 0.0
                if s < 0 and k == 1 and w == HW:
                    ajar = 0.09
                b.box((x + s * 0.012 + s * ajar / 2, (a + c) / 2, (deck + 0.1 + zt) / 2), (0.018, c - a, zt - deck - 0.12), "metal_painted" if rng.random() < 0.25 else "metal_rust", rot(z=s * ajar), tone, 0.006, along=2)
                if (k + (w == HW)) % 2 or w != HW:
                    louvres(b, x + s * 0.02, a + 0.09, (a + c) / 2 - 0.02, zt - 0.62, zt - 0.1, s, 9, tone)
                    louvres(b, x + s * 0.02, (a + c) / 2 + 0.02, c - 0.09, zt - 0.62, zt - 0.1, s, 9, tone)
                if b.hi:
                    for z in (deck + 0.3, zt - 0.2):
                        b.tube([(x + s * 0.028, a + 0.012, z - 0.05), (x + s * 0.028, a + 0.012, z + 0.05)], 0.013, "metal_rust", 6, (0.6, 0.5, 0.45))
                    b.box((x + s * 0.035, c - 0.07, deck + 0.55), (0.025, 0.03, 0.12), "metal_rust", None, (0.5, 0.42, 0.38), 0.004)
                    for z in (deck + 0.14, deck + 0.4, deck + 0.66, zt - 0.06):
                        b.rivet((x + s * 0.021, c - 0.02, z), (s, 0, 0), 0.01)
    # punta: dos hojas con persianas, faro grande y dos chicos, pasamanos
    y = H1
    for s in (-1, 1):
        tone = rust(0.95, 1.15)
        b.box((s * 0.33, y + 0.006, deck + 0.62), (0.62, 0.016, 1.06), "metal_painted", None, tone, 0.006, along=2)
        louvres(b, y + 0.014, s * 0.33 - 0.24, s * 0.33 + 0.24, deck + 0.3, deck + 0.68, 0, 8, (0.85, 0.7, 0.62))
        for z in (deck + 0.25, deck + 0.95):
            b.box((s * 0.62, y + 0.022, z), (0.12, 0.02, 0.05), "metal_rust", None, (0.6, 0.48, 0.43), 0.004)
            b.rivet((s * 0.59, y + 0.034, z), (0, 1, 0))
            b.rivet((s * 0.65, y + 0.034, z), (0, 1, 0))
        lamp(b, (s * 0.78, y + 0.2, deck + 0.2), (0, 1, 0), 0.1, 0.12)
        b.box((s * 0.78, y + 0.13, deck + 0.06), (0.05, 0.05, 0.14), "metal_rust", None, (0.6, 0.5, 0.45), 0.005)
    b.box((0, y + 0.018, deck + 0.62), (0.035, 0.02, 1.06), "metal_rust", None, (0.7, 0.56, 0.5), 0.004)
    b.tube([(-0.62, y + 0.01, deck + 1.2), (-0.6, y + 0.07, deck + 1.22), (0.6, y + 0.07, deck + 1.22), (0.62, y + 0.01, deck + 1.2)], 0.013, "metal_rust", 6, (0.8, 0.62, 0.55))
    lamp(b, (0, y + 0.1, z1 - 0.16), (0, 1, 0), 0.2, 0.3)
    lamp(b, (0, -4.12, deck + 1.26), (0, -1, 0), 0.15, 0.2)
    # techo del capó: tapas, tornillos y juntas
    for yy, l in ((1.85, 0.7), (2.75, 0.62), (3.45, 0.4), (-1.9, 0.8), (-2.9, 0.7)):
        zt = (z1 if yy > 0 else deck + 1.42) + 0.028
        b.box((0, yy, zt), (0.86, l, 0.03), "metal_rust", rot(z=rng.uniform(-0.02, 0.02)), rust(0.75, 0.95), 0.008)
        for s in (-0.38, 0.38):
            for e in (-0.42, 0.42):
                b.rivet((s, yy + e * l, zt + 0.015), (0, 0, 1), 0.016)
    b.lathe([(0.0, 0.0), (0.11, 0.0), (0.12, 0.1), (0.07, 0.16), (0.0, 0.17)], (0.28, 2.3, z1), (0, 0, 1), "metal_rust", 12, (0.7, 0.58, 0.52))
    # cabina
    C0, C1, CW = -1.12, 0.88, 2.62
    ze, ridge = deck + 1.98, deck + 2.42
    def arch(x, w=CW / 2, lo=ze, hi=ridge):
        return hi - (hi - lo) * (abs(x) / w) ** 2
    curve = [CW / 2 * (1 - 2 * k / 12) for k in range(13)]
    gable = [(-CW / 2, 0), (CW / 2, 0)] + [(x, arch(x) - deck) for x in curve]
    wins = [round_rect(0.3, 1.32, 0.86, 2.05, 0.09), round_rect(-0.86, 1.32, -0.3, 2.05, 0.09), round_rect(0.97, 1.02, 1.21, 1.86, 0.07), round_rect(-1.21, 1.02, -0.97, 1.86, 0.07)]
    tone = (0.95, 0.82, 0.76)
    for yy, f in ((C1, 1), (C0, -1)):
        b.panel((0, yy, deck), (-f, 0, 0), (0, 0, 1), gable, wins, 0.035, "metal_rust", tone)
        for w in wins:
            if b.hi:
                ring = [(-f * p[0], yy + f * 0.004, deck + p[1]) for p in w]
                b.tube(ring + ring[:1], 0.014, "metal_rust", 5, (0.5, 0.4, 0.36), False)
        for k in range(11):
            x = -1.2 + k * 0.24
            b.rivet((x, yy + f * 0.002, deck + 2.12 - 0.2 * (abs(x) / 1.3) ** 2 + 0.06), (0, f, 0), 0.012)
    side = [(0, 0), (C1 - C0, 0), (C1 - C0, ze - deck), (0, ze - deck)]
    for s in (-1, 1):
        # u × v = normal de afuera
        u = (0, s, 0)
        o = (s * CW / 2, C0 if s > 0 else C1, deck)
        swin = [round_rect(0.14, 1.05, 0.62, 1.82, 0.07), round_rect(1.32, 1.05, 1.86, 1.82, 0.07), round_rect(0.74, 0.06, 1.24, 1.84, 0.05)] if s < 0 else [round_rect(0.14, 1.05, 0.68, 1.82, 0.07), round_rect(1.38, 1.05, 1.86, 1.82, 0.07), round_rect(0.76, 0.06, 1.26, 1.84, 0.05)]
        b.panel(o, u, (0, 0, 1), side, swin, 0.035, "metal_rust", tone)
        if b.hi:
            for w in swin[:2]:
                ring = [(s * (CW / 2 + 0.004), o[1] + s * p[0], deck + p[1]) for p in w]
                b.tube(ring + ring[:1], 0.014, "metal_rust", 5, (0.5, 0.4, 0.36), False)
        # puerta corrediza a medio cerrar, por dentro
        dy = o[1] + s * 1.16
        b.panel((s * (CW / 2 - 0.05), dy - s * 0.3, deck + 0.05), u, (0, 0, 1), [(0, 0), (0.56, 0), (0.56, 1.82), (0, 1.82)], [round_rect(0.09, 1.0, 0.47, 1.7, 0.06)], 0.025, "metal_painted", rust(0.9, 1.05))
        b.box((s * (CW / 2 + 0.015), (C0 + C1) / 2, deck + 0.94), (0.03, C1 - C0, 0.035), "metal_rust", None, (0.68, 0.55, 0.5), 0.005)
        for k in range(9):
            b.rivet((s * (CW / 2 + 0.002), C0 + 0.1 + k * 0.225, deck + 0.88), (s, 0, 0), 0.012)
            b.rivet((s * (CW / 2 + 0.002), C0 + 0.1 + k * 0.225, ze - 0.05), (s, 0, 0), 0.012)
        for e in (C0 - 0.03, C1 + 0.03):
            b.tube([(s * (CW / 2 + 0.03), e, deck + 0.2), (s * (CW / 2 + 0.06), e, deck + 0.28), (s * (CW / 2 + 0.06), e, deck + 1.45), (s * (CW / 2 + 0.03), e, deck + 1.52)], 0.014, "metal_rust", 6, (0.85, 0.66, 0.58))
    # techo curvo con voladizo, doble cara y juntas
    n = 14 if b.hi else 6
    for z_off, inner in ((0.045, False), (0.0, True)):
        rows = []
        for yy in (C0 - 0.17, (C0 + C1) / 2, C1 + 0.2):
            rows.append([(x, yy, arch(x, CW / 2 + 0.09, ze - 0.05, ridge) + z_off) for x in [(CW / 2 + 0.09) * (1 - 2 * k / n) for k in range(n + 1)]])
        ids = [[b.vert(p, (p[0] / 2, p[1] / 2), (0.85, 0.75, 0.7)) for p in row] for row in rows]
        for a, c in zip(ids, ids[1:]):
            for k in range(n):
                b.face((a[k], a[k + 1], c[k + 1], c[k]), "metal_rust", d=(0, 0, -1 if inner else 1))
        if not inner:
            for row in (rows[0], rows[1], rows[2]):
                b.tube([(p[0], p[1], p[2] - 0.012) for p in row], 0.026, "metal_rust", 6, (0.62, 0.5, 0.45))
    for s in (-1, 1):
        b.box((s * (CW / 2 + 0.085), (C0 + C1) / 2 + 0.015, ze - 0.025), (0.03, C1 - C0 + 0.37, 0.06), "metal_rust", None, (0.62, 0.5, 0.45), 0.006)
    b.lathe([(0.1, 0), (0.11, 0.1), (0.15, 0.11), (0.15, 0.16), (0.0, 0.19)], (0.35, -0.3, ridge), (0, 0, 1), "metal_rust", 12, (0.85, 0.5, 0.4))
    b.lathe([(0.1, 0), (0.11, 0.08), (0.14, 0.09), (0.14, 0.13), (0.0, 0.16)], (-0.35, -0.6, ridge), (0, 0, 1), "metal_rust", 12, (0.85, 0.5, 0.4))
    # interior de la cabina
    b.box((0, C1 - 0.3, deck + 0.5), (1.7, 0.42, 0.95), "metal_painted", None, (0.5, 0.55, 0.5), 0.02)
    b.box((0, C1 - 0.36, deck + 1.02), (1.6, 0.34, 0.08), "metal_rust", rot(x=0.35), (0.4, 0.38, 0.36), 0.01)
    for x in (-0.5, -0.2, 0.15, 0.5):
        b.lathe([(0.06, 0), (0.06, 0.03), (0, 0.032)], (x, C1 - 0.42, deck + 1.06), (0, -0.5, 1), "glass_dirty", 10, (0.5, 0.5, 0.45))
    b.box((0.65, -0.45, deck + 0.5), (0.44, 0.44, 0.09), "metal_painted", rot(z=0.4), (0.35, 0.3, 0.26), 0.03)
    b.box((0.65, -0.68, deck + 0.8), (0.42, 0.07, 0.5), "metal_painted", rot(x=-0.12, z=0.4), (0.35, 0.3, 0.26), 0.025)
    b.tube([(0.65, -0.45, deck), (0.65, -0.45, deck + 0.46)], 0.05, "metal_rust", 8, (0.5, 0.45, 0.4))
    # chimenea contra la cabina
    b.lathe([(0.27, 0), (0.27, 0.05), (0.215, 0.07), (0.205, 1.06), (0.235, 1.07), (0.24, 1.14), (0.2, 1.145), (0.185, 0.75), (0.0, 0.7)], (0, C1 + 0.27, z1 - 0.02), (0, 0, 1), "metal_rust", 24, (0.98, 0.78, 0.7))
    for z in (0.35, 0.72):
        b.lathe([(0.212, 0), (0.224, 0.005), (0.224, 0.035), (0.21, 0.04)], (0, C1 + 0.27, z1 + z), (0, 0, 1), "metal_rust", 20, (0.7, 0.55, 0.5))
    # cajón y barandas de los costados
    for s in (-1, 1):
        b.box((s * 1.13, C1 + 0.42, deck + 0.24), (0.34, 0.7, 0.46), "metal_rust", None, rust(0.75, 0.9), 0.015)
        b.box((s * 1.13, C1 + 0.42, deck + 0.48), (0.38, 0.74, 0.025), "metal_rust", rot(rng.uniform(-0.04, 0.04)), rust(0.75, 0.9), 0.006)
        t = (0.95, 0.72, 0.62)
        for a, c in ((-3.95, -1.35), (1.65, 3.2)):
            sag = rng.uniform(-0.05, 0.03)
            b.tube([(s * 1.29, a, deck), (s * 1.3, a, deck + 0.85), (s * 1.3, a + 0.08, deck + 0.93), (s * 1.3, (a + c) / 2, deck + 0.93 + sag), (s * 1.3, c - 0.08, deck + 0.93), (s * 1.3, c, deck + 0.85), (s * 1.29, c, deck)], 0.02, "metal_rust", 8, t, curve=2)
            for k in (1, 2):
                yy = a + (c - a) * k / 3
                b.tube([(s * 1.29, yy, deck), (s * 1.3, yy, deck + 0.93 + sag * 0.8)], 0.017, "metal_rust", 6, t)
        # escalerita del medio y tanque
        b.lathe([(0.0, 0), (0.33, 0.0), (0.36, 0.04), (0.36, 1.36), (0.33, 1.4), (0.0, 1.4)], (s * 0.93, -0.72, zr + 0.62), (0, 1, 0), "metal_painted", 18, (0.6, 0.55, 0.5))
        for k in range(3):
            b.lathe([(0.362, 0), (0.375, 0.005), (0.375, 0.05), (0.362, 0.055)], (s * 0.93, -0.5 + k * 0.45, zr + 0.62), (0, 1, 0), "metal_rust", 18, (0.55, 0.45, 0.4))
        for d in (0.95, 1.3):
            b.tube([(s * 1.3, d, deck - 0.1), (s * 1.31, d, zr + 0.35)], 0.016, "metal_rust", 6, t)
        for z in (zr + 0.38, zr + 0.68, zr + 0.95):
            b.box((s * 1.3, 1.125, z), (0.12, 0.36, 0.02), "metal_rust", None, (0.7, 0.56, 0.5), 0.004)
    # bogies
    for yc in (2.55, -2.65):
        for s in (-1, 1):
            x = s * 0.98
            for d in (-0.82, 0.82):
                wheel(b, s * 0.78, yc + d, 0.44, s)
                b.box((x + s * 0.02, yc + d, zr + 0.45), (0.2, 0.26, 0.3), "metal_rust", None, (0.5, 0.42, 0.38), 0.02)
                b.lathe([(0.1, 0), (0.1, 0.06), (0.06, 0.08), (0, 0.085)], (x + s * 0.12, yc + d, zr + 0.45), (s, 0, 0), "metal_rust", 12, (0.55, 0.42, 0.37))
                leaf_spring(b, x + s * 0.02, yc + d, zr + 0.76, 0.86)
                b.box((s * 0.78, yc + d * 1.6, zr + 0.42), (0.09, 0.07, 0.34), "metal_rust", rot(x=math.copysign(0.18, d)), (0.4, 0.35, 0.32), 0.015)
                b.tube([(s * 0.8, yc + d * 1.6, zr + 0.55), (s * 0.84, yc + d * 1.5, zr + 0.98)], 0.022, "metal_rust", 6, (0.45, 0.38, 0.35))
            b.beam((x, yc - 1.25, zr + 0.62), (x, yc - 0.45, zr + 0.5), 0.07, 0.16, "metal_rust", (0.52, 0.42, 0.38), 0.01)
            b.beam((x, yc - 0.45, zr + 0.42), (x, yc + 0.45, zr + 0.42), 0.09, 0.22, "metal_rust", (0.55, 0.44, 0.4), 0.012)
            b.beam((x, yc + 0.45, zr + 0.5), (x, yc + 1.25, zr + 0.62), 0.07, 0.16, "metal_rust", (0.52, 0.42, 0.38), 0.01)
            b.tube([(x + s * 0.09, yc - 0.95, zr + 0.28), (x + s * 0.09, yc + 0.95, zr + 0.3)], 0.024, "metal_rust", 6, (0.6, 0.48, 0.43))
        for d in (-0.82, 0.82):
            b.tube([(-0.8, yc + d, zr + 0.44), (0.8, yc + d, zr + 0.44)], 0.07, "metal_rust", 8, (0.4, 0.35, 0.32))


def wagon(b, length=7.2, open_side=0, missing=(), tint=(1.05, 0.5, 0.38), door_open=0.0):
    """Vagón cerrado de tablas y perfiles, techo curvo. `open_side`: 0 cerrado, ±1 lado con la puerta corrida, 2 los dos."""
    rng = b.rng
    zr, L, W = RAIL_TOP, length / 2, 1.27
    fl, hh = zr + 1.16, 2.12
    iron = (0.72, 0.56, 0.5)
    def paint(lo=0.75, hi=1.12):
        k = rng.uniform(lo, hi)
        return (tint[0] * k, tint[1] * k, tint[2] * k)
    # bastidor
    for s in (-1, 1):
        b.box((s * 1.14, 0, fl - 0.2), (0.09, length, 0.24), "metal_rust", None, iron, 0.01)
        b.box((s * 1.18, 0, fl - 0.09), (0.12, length, 0.025), "metal_rust", None, iron, 0.004)
        b.box((s * 0.4, 0, fl - 0.2), (0.08, length, 0.2), "metal_rust", None, (0.45, 0.38, 0.35), 0.008)
    for f in (-1, 1):
        b.box((0, f * L, fl - 0.18), (2.56, 0.09, 0.32), "metal_rust", None, iron, 0.012)
        for x in (-0.9, 0.9):
            buffer_stock(b, x, f * (L + 0.04), zr + 1.03, f)
        coupler(b, f * (L + 0.04), zr + 1.0, f)
    # piso de tablas
    n = int(length / 0.2)
    for k in range(n):
        y = -L + 0.1 + k * (length - 0.2) / (n - 1)
        if (k * 7) % 23 == 5 and open_side:
            continue
        b.box((0, y, fl - 0.035), (2.46, 0.19, 0.05), "planks_weathered", rot(rng.uniform(-0.02, 0.02)), shade(rng, 0.6, 0.95), 0.006 if open_side else 0.0, 0.004)
    # costados: parantes, diagonales y tablas horizontales entre parantes
    D = 0.86  # media puerta
    posts = [-L + 0.04, -L + (L - D) / 2, -D - 0.04, D + 0.04, L - (L - D) / 2, L - 0.04]
    rows = 10 if b.hi else 2
    for s in (-1, 1):
        for y in posts:
            b.box((s * (W + 0.02), y, fl + hh / 2 - 0.05), (0.07, 0.085, hh + 0.14), "metal_rust", rot(rng.uniform(-0.006, 0.006)), iron, 0.01)
            for z in (0.12, 0.6, 1.1, 1.6, 2.0):
                b.rivet((s * (W + 0.056), y, fl + z), (s, 0, 0), 0.014)
        for i, (y0, y1) in enumerate(zip(posts, posts[1:])):
            if i == 2:
                continue
            for k in range(rows):
                key = (s, i, k)
                if key in missing:
                    continue
                z = fl + (k + 0.5) * hh / rows
                cut = rng.uniform(0.3, 0.6) if (key[0], i, k) in {(1, 0, 7), (-1, 4, 3)} else 0
                b.box((s * (W - 0.03), (y0 + y1) / 2 - cut / 2, z), (0.034, y1 - y0 - 0.05 - cut, hh / rows - rng.uniform(0.006, 0.016)), "planks_weathered", rot(rng.uniform(-0.01, 0.01), 0, 0), paint(), 0.006, 0.003, along=1)
            d = 1 if i in (0, 3) else -1
            z0, z1 = fl + 0.05, fl + hh - 0.05
            b.beam((s * (W + 0.0), y0 + 0.04, z0 if d > 0 else z1), (s * (W + 0.0), y1 - 0.04, z1 if d > 0 else z0), 0.02, 0.07, "metal_rust", iron, 0.004, up=(s, 0, 0))
        b.box((s * (W + 0.02), 0, fl + hh + 0.03), (0.08, length, 0.1), "metal_rust", None, iron, 0.01)
        b.box((s * (W + 0.075), 0.35, fl + hh - 0.02), (0.03, 3.9, 0.06), "metal_rust", None, iron, 0.006)
        b.box((s * (W + 0.075), 0.35, fl - 0.02), (0.035, 3.9, 0.045), "metal_rust", None, iron, 0.006)
        # puerta corrediza con nervios horizontales
        slid = D * 2 * (0.94 if open_side in (s, 2) else door_open)
        y = slid
        lean = 0.02 if slid else 0
        b.box((s * (W + 0.085), y, fl + hh / 2 - 0.02), (0.02, 2 * D + 0.08, hh - 0.08), "metal_painted", rot(lean), paint(0.95, 1.1), 0.006, along=2)
        for k in range(9):
            b.box((s * (W + 0.1), y, fl + 0.14 + k * (hh - 0.3) / 8), (0.03, 2 * D - 0.1, 0.1), "metal_painted", rot(lean), paint(0.85, 1.05), 0.014, along=1)
        for e in (-D, 0, D):
            b.box((s * (W + 0.105), y + e, fl + hh / 2 - 0.02), (0.045, 0.06, hh - 0.06), "metal_rust", rot(lean), iron, 0.008)
        for e in (-0.6, 0.6):
            b.lathe([(0.05, 0), (0.05, 0.03), (0, 0.035)], (s * (W + 0.1), y + e, fl + hh - 0.0), (s, 0, 0), "metal_rust", 10, iron)
        b.tube([(s * (W + 0.14), y - D + 0.12, fl + 0.7), (s * (W + 0.17), y - D + 0.12, fl + 0.74), (s * (W + 0.17), y - D + 0.12, fl + 1.0), (s * (W + 0.14), y - D + 0.12, fl + 1.04)], 0.012, "metal_rust", 6, iron)
    # testeros
    def arch(x):
        return fl + hh + 0.42 * (1 - (x / 1.36) ** 2)
    for f in (-1, 1):
        for k in range(rows + 2):
            z = fl + (k + 0.5) * hh / rows
            half = W - 0.05
            if z > fl + hh:
                half = 1.36 * math.sqrt(max(0.0, 1 - (z + 0.06 - fl - hh) / 0.42)) - 0.06
            if half > 0.1:
                b.box((0, f * (L - 0.03), z), (2 * half, 0.034, hh / rows - rng.uniform(0.006, 0.014)), "planks_weathered", None, paint(), 0.006, 0.003, along=0)
        for x in (-W, -0.45, 0.45, W):
            b.box((x, f * (L + 0.01), (fl + arch(x)) / 2 - 0.04), (0.08, 0.06, arch(x) - fl), "metal_rust", None, iron, 0.01)
        if f > 0:
            for k in range(5):
                b.tube([(0.98, L + 0.03, fl + 0.3 + k * 0.4), (0.98, L + 0.09, fl + 0.3 + k * 0.4), (1.24, L + 0.09, fl + 0.3 + k * 0.4), (1.24, L + 0.03, fl + 0.3 + k * 0.4)], 0.011, "metal_rust", 5, iron)
    # techo: chapa curva por paños solapados, doble cara, con listones
    n = 12 if b.hi else 6
    bays = 6 if b.hi else 1
    for j in range(bays):
        y0, y1 = -L - 0.08 + (length + 0.16) * j / bays, -L - 0.08 + (length + 0.16) * (j + 1) / bays + (0.02 if b.hi else 0)
        k0 = rng.uniform(0.75, 1.05)
        for off, d in ((0.03 + (j % 2) * 0.005, 1), (0.0, -1)):
            ids = [[b.vert((x, y, arch(x) + off), (x / 2, y / 2), (0.82 * k0, 0.7 * k0, 0.64 * k0)) for x in [1.4 * (1 - 2 * k / n) for k in range(n + 1)]] for y in (y0, y1)]
            for k in range(n):
                b.face((ids[0][k], ids[0][k + 1], ids[1][k + 1], ids[1][k]), "metal_rust", d=(0, 0, d))
        if b.hi:
            b.tube([(x, y0, arch(x) + 0.034) for x in [1.4 * (1 - 2 * k / n) for k in range(n + 1)]], 0.02, "metal_rust", 5, iron)
    for f in (-1, 1):
        for a, c in zip(range(8), range(1, 9)):
            xa, xc = 1.4 * (1 - 2 * a / 8), 1.4 * (1 - 2 * c / 8)
            b.beam((xa, f * (L + 0.08), arch(xa) + 0.0), (xc, f * (L + 0.08), arch(xc) + 0.0), 0.03, 0.07, "metal_rust", iron, 0.004)
    # rodado de dos ejes
    for y in (-L * 0.6, L * 0.6):
        for s in (-1, 1):
            wheel(b, s * 0.78, y, 0.46, s)
            b.box((s * 1.06, y, zr + 0.46), (0.2, 0.24, 0.26), "metal_rust", None, (0.5, 0.42, 0.38), 0.02)
            b.lathe([(0.08, 0), (0.08, 0.05), (0, 0.06)], (s * 1.16, y, zr + 0.46), (s, 0, 0), "metal_rust", 12, (0.55, 0.43, 0.38))
            leaf_spring(b, s * 1.08, y, zr + 0.8, 1.15, 7)
            for d in (-0.17, 0.17):
                b.beam((s * 1.02, y + d, zr + 0.3), (s * 1.02, y + d * 1.5, fl - 0.28), 0.025, 0.06, "metal_rust", (0.52, 0.42, 0.38), 0.004, up=(1, 0, 0))
            b.beam((s * 1.02, y - 0.32, zr + 0.25), (s * 1.02, y + 0.32, zr + 0.25), 0.03, 0.05, "metal_rust", (0.52, 0.42, 0.38), 0.004)
        b.tube([(-0.95, y, zr + 0.46), (0.95, y, zr + 0.46)], 0.065, "metal_rust", 8, (0.4, 0.35, 0.32))
    b.tube([(-0.2, -L * 0.55, zr + 0.6), (0.1, L * 0.55, zr + 0.66)], 0.025, "metal_rust", 6, (0.45, 0.38, 0.35))
    b.lathe([(0, 0), (0.2, 0.0), (0.2, 0.7), (0, 0.7)], (0.2, 0.1, zr + 0.62), (0, 1, 0), "metal_rust", 12, (0.45, 0.38, 0.35))
