"""Base de radar abandonada: antena parabolica sobre un cerro, bunker semienterrado, casilla con azotea, torres y cerco roto;
y, unidos por pasarelas, torre de control, radomo, hangar con un helicóptero, barraca y un polvorín tapado de tierra.

    blender -b --factory-startup -P radar_base.py -- <carpeta de salida> <carpeta blood/sites>

El cerro es una malla propia y sus choques son terrazas de 0,3 m: se sube caminando.
"""
import math
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_heavy import (OLIVE, army_truck, bar, booth, catwalk, flight, helicopter, leg, masonry, pierced, rails, sandbags, slab, spool, tin_roof)
from parts_loader import patch
from parts_rock import surf
from parts_secure import ELITE, FUSE_BOX, FUSE_SEC, MILITARY, RED, SWITCH, conduit, doorway, plate

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
CACHE = os.path.join(OUT, "..", "..")
# Los baja `src/sites.ts` antes de correr este script.
ROCK_SCAN = os.path.join(CACHE, "polyhaven", "rock_moss_set_01", "2k")
# Los dos interruptores: lo que dura cada uno alcanza para ir corriendo del primero al segundo; el lector, para volver al
# bunker (lo mide sites_tests.blood).
SWITCH_SEC, READER_SEC = 15.0, 60.0
GROUND, TUFT, FENCE, ROCK = "radar_ground", "radar_tuft", "radar_fence", "radar_rock"
OWN = {GROUND: 0.95, TUFT: 0.85, FENCE: 0.6, ROCK: 0.9}
THIN = {TUFT, FENCE, "glass_dirty", "lamp_glow"}


def n3(p, k=1.0, seed=0.0):
    return noise.noise((p[0] * k + seed, p[1] * k + seed * 0.7, p[2] * k - seed))


class Base(Site):
    """Un `Site` con hormigon de bordes comidos, manchas que chorrean y materiales propios."""

    def hexa(self, bottom, top, mat, tint=None, step=0.6, chip=0.035, lods=BOTH, skip=()):
        """Bloque de ocho esquinas (4 abajo y 4 arriba, en ronda): los cantos salen comidos."""
        tint = tint or self.tint(0.07)
        b, t = [Vector(p) for p in bottom], [Vector(p) for p in top]
        mid = sum(b + t, Vector()) / 8
        nu = max((b[1] - b[0]).length, (b[2] - b[3]).length, (t[1] - t[0]).length)
        nw = max((b[3] - b[0]).length, (b[2] - b[1]).length)
        nh = max((t[i] - b[i]).length for i in range(4))
        faces = {"-z": (b[0], b[1], t[1], t[0], nu, nh), "+z": (b[3], b[2], t[2], t[3], nu, nh), "-x": (b[0], b[3], t[3], t[0], nw, nh),
                 "+x": (b[1], b[2], t[2], t[1], nw, nh), "+y": (t[0], t[1], t[2], t[3], nu, nw), "-y": (b[0], b[1], b[2], b[3], nu, nw)}
        off = (self.rng.random(), self.rng.random())
        for name, (p00, p10, p11, p01, lu, lv) in faces.items():
            if name in skip:
                continue
            n = (p10 - p00).cross(p01 - p00)
            if n.length < 1e-9:
                continue
            n.normalize()
            if n.dot((p00 + p10 + p11 + p01) / 4 - mid) < 0:
                n = -n
            for lod in lods:
                cu, cv = (max(1, math.ceil(lu / step)), max(1, math.ceil(lv / step))) if lod == 0 else (max(1, math.ceil(lu / 4)), max(1, math.ceil(lv / 4)))

                def at(i, k):
                    a, c = i / cu, k / cv
                    p = p00.lerp(p10, a).lerp(p01.lerp(p11, a), c)
                    if lod == 0 and chip and (i in (0, cu) or k in (0, cv)):
                        w = self.M @ p
                        p = p + (mid - p).normalized() * chip * max(0.0, 0.35 + 1.5 * n3(w, 1.9, 3.0))
                    return p
                for i in range(cu):
                    for k in range(cv):
                        uv = [(off[0] + x / cu * lu * UV, off[1] + y / cv * lv * UV) for x, y in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
                        self.poly([at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], n, uv, mat, tint, (lod,))

    def block(self, c, size, mat, tint=None, step=0.6, chip=0.035, lods=BOTH, solid=False, skip=()):
        (x, y, z), (a, h, d) = c, [v / 2 for v in size]
        ring = ((-a, -d), (a, -d), (a, d), (-a, d))
        self.hexa([(x + p, y - h, z + q) for p, q in ring], [(x + p, y + h, z + q) for p, q in ring], mat, tint, step, chip, lods, skip)
        if solid:
            self.solid(c, size)

    def wall(self, a, b, y0, y1, thick=0.3, holes=(), mat="concrete_worn", panel=(2.4, 1.15), step=0.4, solid=True, base=1.0, plugs=True):
        """Pared de hormigon de `a` a `b` (x, z) con la marca de cada panel del encofrado. `holes` = (desde, abajo, hasta, arriba)."""
        a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
        L = (b - a).length
        d = (b - a) / L
        self.push(a.x, 0, a.z, math.atan2(-d.z, d.x))
        xs = sorted({0.0, L, *[v for h in holes for v in (h[0], h[2])], *[L * i / max(1, round(L / panel[0])) for i in range(1, max(1, round(L / panel[0])))]})
        ys = sorted({y0, y1, *[v for h in holes for v in (h[1], h[3]) if y0 < v < y1], *[y0 + panel[1] * i for i in range(1, 9) if y0 + panel[1] * i < y1 - 0.2]})
        xs = [x for i, x in enumerate(xs) if i == 0 or x - xs[i - 1] > 0.02]
        for x0, x1 in zip(xs, xs[1:]):
            for q0, q1 in zip(ys, ys[1:]):
                if q1 - q0 < 0.02 or any(h[0] - 0.01 < (x0 + x1) / 2 < h[2] + 0.01 and h[1] < (q0 + q1) / 2 < h[3] for h in holes):
                    continue
                t = thick + self.rng.uniform(-0.012, 0.012)
                self.block(((x0 + x1) / 2, (q0 + q1) / 2, 0), (x1 - x0 - 0.012, q1 - q0 - 0.012, t), mat, self.tint(0.09, base), step, 0.02, NEAR)
                self.box(((x0 + x1) / 2, (q0 + q1) / 2, 0), (x1 - x0, q1 - q0, thick - 0.05), mat, (0.4, 0.4, 0.38), NEAR, step=4.0)
                self.box(((x0 + x1) / 2, (q0 + q1) / 2, 0), (x1 - x0, q1 - q0, thick), mat, self.tint(0.05, base * 0.95), FAR, step=4.0)
                if plugs and x1 - x0 > 1.2 and q1 - q0 > 0.7:
                    for px in (x0 + 0.3, x1 - 0.3):
                        for s in (-1, 1):
                            self.tube((px, (q0 + q1) / 2, s * (t / 2 - 0.01)), (px, (q0 + q1) / 2, s * (t / 2 + 0.003)), 0.022, sides=6, mat=mat, tint=(0.25, 0.22, 0.2), lods=NEAR)
        if solid:
            self.wall_boxes(Vector((0, 0, 0)), Vector((1, 0, 0)), L, y0, y1, holes, thick)
        self.pop()

    def rail(self, pts, y, high=1.05, every=1.5, mat="metal_rust", solid=True):
        """Baranda de cano por los puntos (x, z)."""
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            a, b = Vector((x0, y, z0)), Vector((x1, y, z1))
            L = (b - a).length
            for i in range(max(1, round(L / every)) + 1):
                p = a.lerp(b, i / max(1, round(L / every)))
                self.tube(p, p + Vector((self.rng.uniform(-.03, .03), high, self.rng.uniform(-.03, .03))), 0.024, sides=6, mat=mat, caps=False)
            for k in (1.0, 0.55):
                self.tube(a + Vector((0, high * k, 0)), b + Vector((0, high * k + self.rng.uniform(-.03, .02), 0)), 0.022, sides=6, mat=mat, caps=False)
            if solid:
                c = (a + b) / 2
                self.solid((c.x, y + high / 2, c.z), (L, high, 0.08), math.atan2(-(z1 - z0), x1 - x0), open=True)

    def lattice(self, base, high, wide, top=None, bays=None, r=0.03, legs=4, mat="metal_rust", tint=(0.8, 0.78, 0.76)):
        """Torre reticulada de seccion cuadrada."""
        top = top or wide * 0.55
        bays = bays or max(3, round(high / 1.1))
        B = Vector(base)

        def at(i, k):
            w = lerp(wide, top, k / bays) / 2
            a = 2 * math.pi * i / legs + math.pi / 4
            return B + Vector((math.cos(a) * w * 1.414, high * k / bays, math.sin(a) * w * 1.414))
        for i in range(legs):
            self.tube(at(i, 0), at(i, bays), r, sides=5, mat=mat, tint=tint, caps=False)
            for k in range(bays):
                self.tube(at(i, k), at(i + 1, k + 1), r * 0.55, sides=4, mat=mat, tint=tint, caps=False, lods=NEAR if k % 2 else BOTH)
                self.tube(at(i, k + 1), at(i + 1, k + 1), r * 0.55, sides=4, mat=mat, tint=tint, caps=False, lods=NEAR)

    def cable(self, a, b, sag=0.3, r=0.012, parts=8, mat="timber_dark", tint=(0.2, 0.2, 0.2), lods=NEAR):
        a, b = Vector(a), Vector(b)
        pts = [a.lerp(b, i / parts) - Vector((0, sag * 4 * (i / parts) * (1 - i / parts), 0)) for i in range(parts + 1)]
        for p, q in zip(pts, pts[1:]):
            self.tube(p, q, r, sides=4, mat=mat, tint=tint, caps=False, lods=lods)

    def bake(self, rays=12, far=6.0, dark=0.42, ground=True):
        """Oclusion por vertice y, sobre el hormigon y la chapa, mugre, chorreado y oxido."""
        verts, faces = [], []
        for near, _ in self.chunks.values():
            base = len(verts)
            verts += near.v
            faces += [tuple(i + base for i in f) for f, m in zip(near.f, near.m) if self.mats[m] not in THIN]
        tree = BVHTree.FromPolygons(verts, faces)
        golden = math.pi * (3 - math.sqrt(5))
        dirs = [(math.sqrt((i + .5) / rays) * math.cos(i * golden), math.sqrt((i + .5) / rays) * math.sin(i * golden), math.sqrt(1 - (i + .5) / rays)) for i in range(rays)]
        seen = {}
        for pair in self.chunks.values():
            for b in pair:
                kind = [None] * len(b.v)
                for f, m in zip(b.f, b.m):
                    for i in f:
                        kind[i] = self.mats[m]
                for i, (p, n) in enumerate(zip(b.v, b.n)):
                    if kind[i] in THIN:
                        continue
                    key = (round(p[0], 1), round(p[1], 1), round(p[2], 1), round(n[0]), round(n[1]), round(n[2]))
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
                                hit += 1 - (dist / far) * 0.6
                        ao = seen[key] = dark + (1 - dark) * (1 - hit / rays) ** 0.85
                    c = b.c[i]
                    r, g, l = c[0] * ao, c[1] * ao, c[2] * ao
                    if kind[i].startswith("concrete") or kind[i] == "plaster_damp":
                        side = 1 - abs(n[1])
                        # Chorreado: columnas finas que bajan, y manchas anchas.
                        run = noise.noise((p[0] * 2.7, p[1] * 0.22, p[2] * 2.7)) * 0.5 + 0.5
                        wide = noise.noise((p[0] * 0.5, p[1] * 0.4, p[2] * 0.5 + 9)) * 0.5 + 0.5
                        k = 1 - side * 0.55 * max(0.0, run - 0.42) * 1.9 - 0.30 * max(0.0, wide - 0.45)
                        rust = side * max(0.0, noise.noise((p[0] * 1.6 + 31, p[1] * 0.16, p[2] * 1.6)) - 0.12) * 1.5
                        rust = min(0.7, rust)
                        r, g, l = r * k * (1 - 0.10 * rust), g * k * (1 - 0.42 * rust), l * k * (1 - 0.68 * rust)
                    b.c[i] = (r, g, l)

    def objects(self):
        for name, rough in OWN.items():
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = rough
        made = super().objects()
        # Para mirarlo sin el juego (radar_base_view.py).
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "radar_base.blend"), compress=False)
        return made


s = Base("radar_base", seed=23)
R = s.rng

# --- El cerro ---------------------------------------------------------------------------------------------------------
BUNKER = (-4.5, -29.0, math.radians(18))
DISH, HUT, GUARD = (3.5, 23.0, 5.4), (19.5, 13.0, 4.8), (-20.0, 1.0, 2.4)
TO_BUNKER = Matrix.Translation((BUNKER[0], 0, BUNKER[1])) @ Matrix.Rotation(BUNKER[2], 4, "Y")
FROM_BUNKER = TO_BUNKER.inverted()


def rounded(t):
    """Baja derecho de 1 a 0, con las dos puntas redondeadas."""
    t = np.clip(t, 0, 1)
    e = 0.14
    y = np.where(t < e, 1 - t * t / (2 * e) - e / 2 * 0, np.where(t > 1 - e, (1 - t) ** 2 / (2 * e), 1 - t))
    return np.where(t < e, 1 - t * t / (2 * e), np.where(t > 1 - e, y, 1 - e / 2 - (t - e) * (1 - e) / (1 - 2 * e)))


def cone(x, z, at, flat, run):
    return at[2] * rounded((np.hypot(x - at[0], z - at[1]) - flat) / run)


def local(x, z):
    m = FROM_BUNKER
    return m[0][0] * x + m[0][2] * z + m[0][3], m[2][0] * x + m[2][2] * z + m[2][3]


def hill(x, z):
    x, z = np.asarray(x, dtype=float), np.asarray(z, dtype=float)
    lx, lz = local(x, z)
    dx = np.maximum(np.abs(lx) - 5.7, 0) / 10.5
    dz = np.where(lz < 1.0, (1.0 - lz) / 7.9, np.maximum(lz - 16.5, 0) / 11.0)
    b = 3.5 * rounded(np.hypot(dx, dz))
    parts = [b, cone(x, z, DISH, 8.0, 20.5), cone(x, z, HUT, 7.6, 17.0), cone(x, z, GUARD, 3.6, 10.5)]
    top = np.max(parts, axis=0)
    soft = 0.55 * np.log(sum(np.exp(p / 0.55) for p in parts) - (len(parts) - 1))
    return np.where(top > 0.001, np.minimum(soft, top + 0.35), 0.0)


def flatness(x, z):
    """0 donde hay un edificio apoyado: ahi el suelo no tiene lomas."""
    lx, lz = local(x, z)
    k = min(1, max(0, (math.hypot(x - DISH[0], z - DISH[1]) - 6.5) / 3)) * min(1, max(0, (math.hypot(x - HUT[0], z - HUT[1]) - 7) / 2.5)) * min(1, max(0, (math.hypot(x - GUARD[0], z - GUARD[1]) - 3.2) / 2))
    near = max(abs(lx) - 6, -lz - 6.5, lz - 17)
    return k * min(1, max(0, near / 2.5))


def height(x, z):
    h = float(hill(x, z))
    return h + (0.34 * noise.noise((x * 0.21, z * 0.21, 4.0)) + 0.16 * noise.noise((x * 0.6, z * 0.6, 9.0))) * flatness(x, z) * min(1, h / 0.8)


TRAIL = [(4.5, -44), (6.5, -33), (8, -22), (11, -10), (14, 0), (17, 7)]
TRAIL2 = [(11, -10), (7, 0), (4, 12)]


def from_trail(x, z):
    best = 99.0
    for path in (TRAIL, TRAIL2):
        for (ax, az), (bx, bz) in zip(path, path[1:]):
            dx, dz = bx - ax, bz - az
            t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
            best = min(best, math.hypot(x - ax - dx * t, z - az - dz * t))
    return best


def spread(marks, cell):
    out = [marks[0]]
    for a, b in zip(marks, marks[1:]):
        c = max(1, math.ceil((b - a) / cell - 1e-6))
        out += [a + (b - a) * i / c for i in range(1, c + 1)]
    return out


NOTCH, LIP = 3.86, 0.9


def build_hill():
    for lod, cell in ((0, 0.85), (1, 2.6)):
        xs, zs = spread([-44, -NOTCH, NOTCH, 58], cell), spread([-9, LIP, 90], cell)
        pts, cols = {}, {}
        for i, lx in enumerate(xs):
            for k, lz in enumerate(zs):
                w = TO_BUNKER @ Vector((lx, 0, lz))
                h = height(w.x, w.z)
                pts[i, k] = Vector((w.x, h - (0.06 if h < 0.05 else 0), w.z))
                worn = max(0.0, 1 - from_trail(w.x, w.z) / 1.7) + max(0.0, noise.noise((w.x * 0.16, w.z * 0.16, 2)) - 0.25)
                worn = min(1.0, worn * (1 + 0.6 * noise.noise((w.x, w.z, 0))))
                v = 0.80 + 0.22 * noise.noise((w.x * 0.33, w.z * 0.33, 7)) + 0.10 * noise.noise((w.x * 1.3, w.z * 1.3, 1))
                cols[i, k] = tuple(lerp(g, m, worn) * v for g, m in zip((0.86, 0.92, 0.72), (0.62, 0.52, 0.44)))
        norm = {}
        for i, k in pts:
            a, b = pts.get((i - 1, k), pts[i, k]), pts.get((i + 1, k), pts[i, k])
            c, d = pts.get((i, k - 1), pts[i, k]), pts.get((i, k + 1), pts[i, k])
            norm[i, k] = (d - c).cross(b - a).normalized()
        for i in range(len(xs) - 1):
            for k in range(len(zs) - 1):
                q = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
                if max(pts[c].y for c in q) < 0.02:
                    continue
                if abs((xs[i] + xs[i + 1]) / 2) < NOTCH and (zs[k] + zs[k + 1]) / 2 < LIP:
                    continue
                c = pts[q[0]]
                s.chunk("c10" if c.z < -8 else "c11" if c.x < 10 else "c12")
                b = s.current[lod]
                for tri in ((q[0], q[1], q[2]), (q[0], q[2], q[3])) if (i + k) % 2 else ((q[0], q[1], q[3]), (q[1], q[2], q[3])):
                    base = len(b.v)
                    ps = [pts[t] for t in tri]
                    order = (0, 1, 2) if (ps[1] - ps[0]).cross(ps[2] - ps[0]).y > 0 else (0, 2, 1)
                    for o in order:
                        b.v.append(ps[o][:])
                        b.n.append(norm[tri[o]][:])
                        b.uv.append((ps[o].x * 0.42, ps[o].z * 0.42))
                        b.c.append(cols[tri[o]])
                    b.f.append((base, base + 1, base + 2))
                    b.m.append(s.mat(GROUND))


def build_steps(step=0.3, cell=1.0):
    """Terrazas de choque: por cada nivel, los rectangulos mas grandes que entran en lo que llega a esa altura."""
    xs, zs = np.arange(-44, 58, cell) + cell / 2, np.arange(-9, 90, cell) + cell / 2
    gx, gz = np.meshgrid(xs, zs, indexing="ij")
    m = TO_BUNKER
    H = np.vectorize(height)(m[0][0] * gx + m[0][2] * gz + m[0][3], m[2][0] * gx + m[2][2] * gz + m[2][3])
    room = (np.abs(gx) < 5.5) & (gz > 0) & (gz < 16)
    notch = (np.abs(gx) < 4.0) & (gz < 1)
    s.stack.append(s.M.copy())
    s.M = s.M @ TO_BUNKER
    total = 0
    for k in range(1, int(H.max() / step + 0.5) + 1):
        top = k * step
        level = (H >= top - step / 2) & ~notch
        higher = (H >= top + step / 2)
        if top < 3.25:
            level &= ~room
        need = level & ~higher
        while need.any():
            best = None
            cells = np.argwhere(need)
            for ci, ck in cells[[0, len(cells) // 3, len(cells) * 2 // 3, -1]]:
                for order in ("xz", "zx"):
                    a, b, c, d = ci, ci + 1, ck, ck + 1
                    for axis in order:
                        if axis == "x":
                            while a > 0 and level[a - 1, c:d].all():
                                a -= 1
                            while b < level.shape[0] and level[b, c:d].all():
                                b += 1
                        else:
                            while c > 0 and level[a:b, c - 1].all():
                                c -= 1
                            while d < level.shape[1] and level[a:b, d].all():
                                d += 1
                    gain = need[a:b, c:d].sum()
                    if best is None or gain > best[0]:
                        best = (gain, a, b, c, d)
            _, a, b, c, d = best
            need[a:b, c:d] = False
            deep = 0.9
            s.solid(((xs[a] + xs[b - 1]) / 2, top - deep / 2, (zs[c] + zs[d - 1]) / 2), ((b - a) * cell, deep, (d - c) * cell))
            total += 1
    s.pop()
    print("TRIS terrazas", total)


build_hill()
build_steps()

# --- Bunker -----------------------------------------------------------------------------------------------------------
# Local: +X a la izquierda de quien entra, +Z hacia adentro, la boca en z = 0.
s.chunk("c00")
s.push(BUNKER[0], 0, BUNKER[1], BUNKER[2])
DOOR = (0.25, 1.85)
FLOOR = 0.10
s.wall((-3.9, 0.15), (3.9, 0.15), 0, 2.78, 0.5, holes=[(3.9 + DOOR[0], 0, 3.9 + DOOR[1], 2.25)], step=0.3, base=0.95)
# Cornisa gruesa, en tres tramos con junta.
for x0, x1 in ((-4.35, -1.5), (-1.48, 1.62), (1.64, 4.35)):
    s.block(((x0 + x1) / 2, 3.09, 0.42), (x1 - x0, 0.62, 1.95), "concrete_mossy", s.tint(0.06, 0.95), 0.3, 0.09)
s.solid((0, 3.09, 0.42), (8.7, 0.62, 1.95))
s.block((0, 2.70, -0.14), (8.0, 0.16, 0.16), "concrete_worn", (0.7, 0.7, 0.68), 0.4, 0.03)
# Marco de la puerta, saliente.
for x in (DOOR[0] - 0.14, DOOR[1] + 0.14):
    s.block((x, 1.18, -0.16), (0.26, 2.36, 0.24), "concrete_worn", s.tint(0.05, 0.86), 0.3, 0.03)
s.block(((DOOR[0] + DOOR[1]) / 2, 2.38, -0.16), (2.14, 0.24, 0.24), "concrete_worn", s.tint(0.05, 0.86), 0.3, 0.03)
for x in (DOOR[0] + 0.02, DOOR[1] - 0.02):
    s.box((x, 1.18, 0.1), (0.05, 2.16, 0.56), "metal_rust", (0.8, 0.7, 0.62), BOTH)
s.box(((DOOR[0] + DOOR[1]) / 2, 2.23, 0.1), (1.6, 0.05, 0.56), "metal_rust", (0.8, 0.7, 0.62), BOTH)
# Hoja de metal, abierta contra la pared.
s.push(DOOR[0] - 0.02, FLOOR, -0.30, math.radians(158))
s.box((0.74, 1.07, 0), (1.46, 2.12, 0.055), "metal_rust", (0.95, 0.80, 0.70), BOTH, step=0.3)
for y in (0.12, 1.05, 2.0):
    s.box((0.74, y, -0.04), (1.42, 0.09, 0.04), "metal_rust", (0.7, 0.6, 0.55), NEAR)
    s.box((0.74, y, 0.04), (1.42, 0.09, 0.04), "metal_rust", (0.7, 0.6, 0.55), NEAR)
for x in (0.05, 1.42):
    s.box((x, 1.07, 0.04), (0.08, 2.1, 0.04), "metal_rust", (0.7, 0.6, 0.55), NEAR)
s.tube((1.15, 1.1, 0.05), (1.15, 1.1, 0.16), 0.02, sides=6, mat="metal_rust", lods=NEAR)
for i in range(12):
    a0, a1 = i * math.pi / 6, (i + 1) * math.pi / 6
    s.tube((1.15 + 0.15 * math.cos(a0), 1.1 + 0.15 * math.sin(a0), 0.16), (1.15 + 0.15 * math.cos(a1), 1.1 + 0.15 * math.sin(a1), 0.16), 0.013, sides=5, mat="metal_rust", caps=False, lods=NEAR)
s.solid((0.74, 1.07, 0), (1.46, 2.12, 0.1))
s.pop()
# Muros de contencion: bajan hacia adelante y se abren apenas.
for side in (-1, 1):
    a, b, L = 3.95 * side, 4.55 * side, 6.4
    t = 0.24
    ring = [(a - t, 0.0), (a + t, 0.0), (b + t, -L), (b - t, -L)]
    s.hexa([(x, -0.4, z) for x, z in ring], [(x, 3.12 if i < 2 else 0.62, z) for i, (x, z) in enumerate(ring)], "concrete_worn", s.tint(0.04, 0.92), 0.36, 0.05)
    # Albardilla, un poco mas ancha.
    ring = [(a - t - 0.06, -0.02), (a + t + 0.06, -0.02), (b + t + 0.06, -L - 0.08), (b - t - 0.06, -L - 0.08)]
    s.hexa([(x, 3.10 if i < 2 else 0.58, z) for i, (x, z) in enumerate(ring)], [(x, 3.27 if i < 2 else 0.75, z) for i, (x, z) in enumerate(ring)], "concrete_mossy", s.tint(0.05, 1.0), 0.36, 0.06)
    for i in range(8):
        f = (i + 0.5) / 8
        s.solid((lerp(a, b, f), lerp(3.2, 0.7, f) / 2, -L * f), (0.56, lerp(3.2, 0.7, f), L / 8 + 0.05))
# Plataforma de la entrada: losas partidas.
for i in range(3):
    for k in range(3):
        x0, z0 = -3.6 + i * 2.42, -6.1 + k * 2.02
        s.push(x0 + 1.2, R.uniform(-0.02, 0.012), z0 + 1.0, R.uniform(-0.01, 0.01), R.uniform(-0.008, 0.008), R.uniform(-0.008, 0.008))
        s.block((0, 0, 0), (2.39, 0.16, 1.99), "concrete_worn", s.tint(0.10, 0.72), 0.4, 0.06, skip=("-y",))
        s.pop()
s.solid((0, 0, -3.1), (7.2, 0.16, 6.2))
# Cuerpo: piso, techo, paredes.
CEIL = 2.62
s.block((0, FLOOR / 2 - 0.1, 8.2), (11, FLOOR + 0.2, 16.4), "concrete_worn", (0.62, 0.62, 0.60), 1.0, 0.0, skip=("-y",))
s.solid((0, FLOOR / 2 - 0.1, 8.0), (11, FLOOR + 0.2, 16.2))
s.box((0, CEIL + 0.3, 8.4), (11, 0.6, 15.6), "concrete_worn", (0.72, 0.72, 0.70), BOTH, step=1.2)
s.solid((0, CEIL + 0.3, 8.2), (11, 0.6, 16))
s.chunk("c01")
CM = dict(mat="plaster_damp", step=0.6, plugs=False)
s.wall((2.15, 0.4), (2.15, 8.7), FLOOR, CEIL, 0.2, holes=[(4.0, FLOOR, 5.0, 2.15)], **CM)
s.wall((-0.05, 0.4), (-0.05, 8.7), FLOOR, CEIL, 0.2, holes=[(2.6, FLOOR, 3.6, 2.15)], **CM)
with s.aside(71):
    s.wall((-5.3, 8.8), (5.3, 8.8), FLOOR, CEIL, 0.2, holes=[(5.8, FLOOR, 7.0, FLOOR + 2.2)], **CM)
with s.discard():
    s.wall((-5.3, 8.8), (5.3, 8.8), FLOOR, CEIL, 0.2, holes=[(5.75, FLOOR, 7.05, 2.2)], **CM)
s.wall((-5.3, 1.8), (-0.1, 1.8), FLOOR, CEIL, 0.3, **CM)
s.wall((2.2, 1.8), (5.3, 1.8), FLOOR, CEIL, 0.3, **CM)
s.wall((-5.35, 1.7), (-5.35, 16), FLOOR, CEIL, 0.3, **CM)
s.wall((5.35, 1.7), (5.35, 16), FLOOR, CEIL, 0.3, **CM)
s.wall((-5.4, 15.9), (5.4, 15.9), FLOOR, CEIL, 0.3, **CM)
for z in (3.4, 6.0, 8.2):
    s.box((1.05, CEIL - 0.09, z), (2.0, 0.18, 0.16), "concrete_worn", (0.7, 0.7, 0.68), NEAR)
for y, x, r in ((2.42, 1.95, 0.05), (2.28, 1.98, 0.03), (2.45, 0.2, 0.04)):
    s.tube((x, y, 0.45), (x, y, 8.6), r, sides=8, mat="metal_rust", caps=False)


def caged(x, y, z, wall, reach, color=0xFFA94F):
    """Farol de pared con jaula; `wall` = de que lado (z) esta la pared."""
    s.tube((x, y, z + 0.17 * wall), (x, y, z + 0.09 * wall), 0.085, sides=12, mat="metal_rust", lods=NEAR)
    s.tube((x, y, z + 0.09 * wall), (x, y, z + 0.0 * wall), 0.055, 0.062, sides=12, mat="lamp_glow", tint=(1, 1, 1))
    s.tube((x, y, z), (x, y, z - 0.05 * wall), 0.062, 0.03, sides=12, mat="lamp_glow", tint=(1, 1, 1))
    for i in range(6):
        a = i * math.pi / 3
        d = Vector((math.cos(a), math.sin(a), 0)) * 0.078
        c = Vector((x, y, z))
        s.tube(c + d + Vector((0, 0, 0.12 * wall)), c + d - Vector((0, 0, 0.03 * wall)), 0.006, sides=4, mat="metal_rust", caps=False, lods=NEAR)
        s.tube(c + d - Vector((0, 0, 0.03 * wall)), c - Vector((0, 0, 0.09 * wall)), 0.006, sides=4, mat="metal_rust", caps=False, lods=NEAR)
    s.lamp((x, y - 0.05, z - 0.25 * wall), reach, color)


caged(1.05, 2.56, -0.38, 1, 15.0)
s.box((-0.45, 1.75, -0.2), (0.34, 0.46, 0.16), "metal_painted", (0.55, 0.55, 0.48), NEAR)
s.cable((-0.45, 1.98, -0.16), (0.98, 2.62, -0.16), -0.05, 0.012)
s.cable((-0.45, 1.98, -0.17), (-3.4, 2.62, -0.17), 0.12, 0.012)
s.lantern(1.05, 2.05, 6.6, reach=8.0)
s.lantern(-0.6, 2.05, 12.2, reach=10.0)


def console(x, z, yaw, lit=False):
    """Consola de mando: pupitre inclinado, pantalla de tubo, perillas y llaves."""
    s.push(x, FLOOR, z, yaw)
    green = R.choice([(0.42, 0.47, 0.40), (0.50, 0.52, 0.46), (0.40, 0.44, 0.45)])
    s.box((0, 0.40, 0.1), (1.18, 0.80, 0.62), "metal_painted", green, BOTH, step=0.4)
    s.box((0, 0.05, 0.08), (1.2, 0.1, 0.66), "metal_rust", (0.5, 0.45, 0.42), NEAR)
    for i in range(3):
        s.box((-0.38 + i * 0.38, 0.42, -0.215), (0.34, 0.5, 0.012), "metal_painted", [c * 0.8 for c in green], NEAR)
        s.box((-0.38 + i * 0.38, 0.6, -0.23), (0.10, 0.02, 0.02), "metal_rust", lods=NEAR)
    s.hexa([(-0.59, 0.80, -0.38), (0.59, 0.80, -0.38), (0.59, 0.80, 0.4), (-0.59, 0.80, 0.4)], [(-0.59, 0.86, -0.38), (0.59, 0.86, -0.38), (0.59, 1.02, 0.4), (-0.59, 1.02, 0.4)], "metal_painted", green, 0.6, 0)
    s.box((0, 1.34, 0.28), (1.18, 0.66, 0.34), "metal_painted", green, BOTH, step=0.4)
    for i, sx in enumerate((-0.3, 0.27)):
        s.box((sx, 1.38, 0.105), (0.44, 0.38, 0.02), "metal_rust", (0.35, 0.33, 0.32), NEAR)
        s.tube((sx, 1.38, 0.10), (sx, 1.38, 0.085), 0.165, 0.15, sides=18, mat="glass_dirty" if i else "timber_dark", tint=(1, 1, 1) if i else (0.10, 0.16, 0.12), lods=NEAR)
        s.tube((sx, 1.38, 0.106), (sx, 1.38, 0.09), 0.185, sides=18, mat="metal_rust", tint=(0.55, 0.52, 0.5), caps=False, lods=NEAR)
    for i in range(7):
        for k in range(2):
            y, z0 = 0.885 + 0.035 * k * 2, -0.28 + 0.17 * k * 2
            s.tube((-0.48 + i * 0.16, y, z0), (-0.48 + i * 0.16, y + 0.035, z0), 0.02, sides=7, mat="timber_dark", tint=R.choice([(0.2, 0.2, 0.2), (0.7, 0.25, 0.18), (0.7, 0.66, 0.5)]), lods=NEAR)
    s.solid((0, 0.84, 0.1), (1.18, 1.68, 0.66))
    s.pop()


s.chunk("c02")
for i in range(5):
    console(-3.6 + i * 1.24, 15.1, 0.0)
for i in range(2):
    console(-4.72, 13.2 - i * 1.24, math.pi / 2 * -1)
# Armarios de aparatos.
for i in range(4):
    s.push(4.8, FLOOR, 10.2 + i * 0.86, math.pi / 2)
    c = s.tint(0.1, 0.55)
    s.box((0, 1.02, 0), (0.82, 2.04, 0.62), "metal_painted", c, BOTH, step=0.5)
    for k in range(6):
        s.box((0, 0.28 + k * 0.3, -0.32), (0.72, 0.26, 0.02), "metal_painted" if R.random() < 0.6 else "metal_rust", s.tint(0.2, 0.5), NEAR)
        for j in range(4):
            s.tube((-0.27 + j * 0.18, 0.3 + k * 0.3, -0.33), (-0.27 + j * 0.18, 0.3 + k * 0.3, -0.355), 0.022, sides=6, mat="timber_dark", tint=(0.25, 0.25, 0.25), lods=NEAR)
    s.solid((0, 1.02, 0), (0.82, 2.04, 0.62))
    s.pop()
# Mesa con mapa y sillas.
s.box((0.6, 0.86, 12.0), (2.0, 0.05, 1.1), "planks_weathered", (0.7, 0.7, 0.7), BOTH, step=0.5)
s.box((0.55, 0.89, 12.0), (1.3, 0.006, 0.8), "plaster_damp", (0.85, 0.82, 0.68), NEAR)
for x in (-0.32, 1.52):
    for z in (11.55, 12.45):
        s.box((x, 0.47, z), (0.07, 0.76, 0.07), "timber_dark", lods=NEAR)
s.solid((0.6, 0.5, 12.0), (2.0, 0.8, 1.1))
for x, z, yaw in ((-0.9, 14.2, 0.4), (1.3, 14.0, -0.5), (-3.4, 12.8, 1.8)):
    s.push(x, FLOOR, z, yaw)
    s.box((0, 0.46, 0), (0.42, 0.05, 0.42), "metal_painted", (0.4, 0.42, 0.4), NEAR)
    s.box((0, 0.82, -0.2), (0.4, 0.3, 0.03), "metal_painted", (0.4, 0.42, 0.4), NEAR)
    for px, pz in ((-.18, -.18), (.18, -.18), (.18, .18), (-.18, .18)):
        s.tube((px, 0, pz), (px, 0.98 if pz < 0 else 0.46, pz), 0.013, sides=5, mat="metal_rust", caps=False, lods=NEAR)
    s.pop()


def crate(x, y, z, size=(0.9, 0.55, 0.6), yaw=0.0, mat="planks_weathered", tint=None):
    s.push(x, y, z, yaw)
    w, h, d = size
    t = tint or s.tint(0.12, 0.85)
    s.box((0, h / 2, 0), (w - 0.04, h - 0.04, d - 0.04), mat, [c * 0.75 for c in t], BOTH)
    for yy in np.arange(0.07, h, 0.15):
        for zz in (-d / 2, d / 2):
            s.box((0, yy, zz), (w, 0.13, 0.022), mat, s.tint(0.15, 0.85), NEAR)
        for xx in (-w / 2, w / 2):
            s.box((xx, yy, 0), (0.022, 0.13, d), mat, s.tint(0.15, 0.85), NEAR)
    for xx in (-w / 2 + 0.06, w / 2 - 0.06):
        for zz in (-d / 2 - 0.02, d / 2 + 0.02):
            s.box((xx, h / 2, zz), (0.1, h, 0.022), "timber_dark", lods=NEAR)
    s.solid((0, h / 2, 0), size)
    s.pop()


# Deposito (a la izquierda del pasillo) y cuarto del generador (a la derecha).
for z in (3.0, 5.0, 7.4):
    s.push(4.85, FLOOR, z)
    for y in (0.2, 0.85, 1.5):
        s.box((0, y, 0), (0.55, 0.035, 1.7), "metal_rust", lods=BOTH)
        for k in range(4):
            if R.random() < 0.7:
                q = -0.62 + k * 0.4
                if R.random() < 0.5:
                    s.box((0, y + 0.15, q), (0.34, 0.26, 0.3), "planks_weathered", s.tint(0.2, 0.75), NEAR)
                else:
                    s.tube((0, y + 0.02, q), (0, y + 0.26, q), 0.1, sides=10, mat="metal_painted", tint=s.tint(0.3, 0.6), lods=NEAR)
    for x in (-0.26, 0.26):
        for q in (-0.83, 0.83):
            s.box((x, 0.95, q), (0.04, 1.9, 0.04), "metal_rust", lods=NEAR)
    s.solid((0, 0.95, 0), (0.55, 1.9, 1.7))
    s.pop()
crate(3.0, FLOOR, 7.9, yaw=0.1)
crate(3.05, FLOOR + 0.56, 7.95, (0.7, 0.4, 0.5), 0.3)


def generator(x, y, z, yaw):
    s.push(x, y, z, yaw)
    s.block((0, 0.08, 0), (2.3, 0.16, 1.15), "concrete_worn", None, 0.5, 0.03)
    for k in (-0.35, 0.35):
        s.box((0, 0.22, k), (2.0, 0.12, 0.1), "metal_rust", lods=NEAR)
    s.box((-0.35, 0.72, 0), (1.05, 0.9, 0.66), "metal_painted", (0.40, 0.46, 0.38), BOTH, step=0.35)
    s.tube((0.2, 0.68, 0), (0.95, 0.68, 0), 0.34, sides=18, mat="metal_painted", tint=(0.38, 0.42, 0.37))
    for k in range(7):
        s.box((-0.35, 0.42 + k * 0.1, -0.335), (0.8, 0.025, 0.03), "metal_rust", (0.5, 0.45, 0.42), NEAR)
    s.box((-0.95, 0.72, 0), (0.12, 0.8, 0.6), "metal_rust", (0.6, 0.55, 0.5), NEAR)
    s.tube((-0.4, 1.15, 0.15), (-0.4, 1.7, 0.15), 0.05, sides=8, mat="metal_rust")
    s.box((0.55, 1.12, 0), (0.4, 0.3, 0.3), "metal_painted", (0.5, 0.5, 0.45), NEAR)
    s.solid((0, 0.62, 0), (2.2, 1.24, 0.9))
    s.pop()


generator(-3.2, FLOOR, 6.9, 0.0)
for x, z in ((-4.7, 2.6), (-4.65, 3.25), (-4.0, 2.6)):
    s.drum(x, z, FLOOR, mat="metal_rust", tint=s.tint(0.2, 0.8))
s.spot((-2.2, FLOOR, 2.75), 0.0)
# Sala de control: la puerta roja, lo mejor del juego y el tablero, que esta en el cuarto del generador.
with s.aside(72):
    s.push(1.1, FLOOR, 8.8)
    doorway(s, RED, 0.1, 0.1, READER_SEC, reader_x=-0.88, wide=0.1)
    s.pop()
    s.fixture(ELITE, 1, (2.75, FLOOR, 15.4), 0.0)
    s.fixture(ELITE, 1, (-3.5, FLOOR, 9.26), math.pi)
    s.fixture(MILITARY, 1, (4.15, FLOOR, 15.42), 0.0)
    s.fixture(MILITARY, 1, (3.3, FLOOR, 9.24), math.pi)
    plate(s, -0.19, FLOOR + 0.8, 5.6, 0.95, 1.1, math.pi / 2)
    s.fixture(FUSE_BOX, RED, (-0.19 - 0.09, FLOOR + 0.95, 5.6), math.pi / 2, FUSE_SEC)
    conduit(s, [(-0.17, 2.0, 5.6), (-0.17, 2.5, 5.6), (-0.17, 2.5, 7.4)])
    s.room((0, FLOOR + 1.26, 12.35), (10.5, 2.52, 6.9), 0.8)
    s.room((0, 1.36, 4.5), (10.5, 2.52, 8.6), 0.25)
# Afuera: tambores, tablones y tarimas junto a la boca.
s.chunk("c00")
s.drum(-2.6, -0.75, 0.06, mat="metal_rust", tint=(0.85, 0.72, 0.62))
s.drum(-3.2, -1.15, 0.06, mat="metal_painted", tint=(0.5, 0.42, 0.34))
crate(-3.1, 0.07, -2.2, (0.8, 0.5, 0.55), 0.25)
s.pop()


def pallet(x, z, count=3, yaw=0.0, y=None):
    y = height(x, z) if y is None else y
    for k in range(count):
        s.push(x + R.uniform(-.04, .04), y + 0.145 * k, z + R.uniform(-.04, .04), yaw + R.uniform(-.08, .08))
        for i in range(6):
            s.box((-0.5 + i * 0.2, 0.125, 0), (0.13, 0.022, 1.05), "planks_weathered", s.tint(0.2, 0.7), lods=NEAR if i % 2 else BOTH)
        for q in (-0.46, 0, 0.46):
            s.box((0, 0.06, q), (1.14, 0.1, 0.09), "planks_weathered", s.tint(0.2, 0.6), lods=BOTH)
        s.pop()
    s.solid((x, y + 0.07 * count, z), (1.15, 0.145 * count, 1.05), yaw)


pallet(-13.2, -34.6, 4, 0.5)
pallet(-14.3, -33.9, 2, 0.8)

# --- Antena -----------------------------------------------------------------------------------------------------------
s.chunk("c03")
s.push(DISH[0], DISH[2], DISH[1])


def octagon(y0, y1, r0, r1, mat, tint, step=0.5, sides=8, chip=0.05):
    for i in range(sides):
        a0, a1 = 2 * math.pi * i / sides + math.pi / sides, 2 * math.pi * (i + 1) / sides + math.pi / sides
        p = lambda a, r, y: Vector((math.cos(a) * r, y, math.sin(a) * r))
        s.hexa([p(a0, 0.05, y0), p(a0, r0, y0), p(a1, r0, y0), p(a1, 0.05, y0)], [p(a0, 0.05, y1), p(a0, r1, y1), p(a1, r1, y1), p(a1, 0.05, y1)], mat, s.tint(0.05, tint), step, chip, skip=("-y", "-x"))
    for a in range(sides // 2):
        t = math.pi * a / (sides / 2)
        m = max(r0, r1) * math.cos(math.pi / sides)
        s.solid((0, (y0 + y1) / 2, 0), (2 * m, y1 - y0, 2 * m * math.tan(math.pi / sides)), t)


octagon(-0.5, 1.15, 4.9, 4.7, "concrete_worn", 0.9)
octagon(1.15, 1.4, 5.0, 5.0, "concrete_mossy", 0.95)
ring = [(math.cos(math.pi / 4 * i + math.pi / 8) * 4.8, math.sin(math.pi / 4 * i + math.pi / 8) * 4.8) for i in range(9)]
s.rail(ring[6:9] + ring[1:6], 1.4)
for i in range(5):
    # Escalera de hormigon, por el frente.
    y = 1.4 - (i + 1) * 0.28
    if y > 0:
        s.block((0, y / 2 - 0.2, -4.75 - i * 0.3), (1.5, y + 0.4, 0.32), "concrete_worn", s.tint(0.06, 0.9), 0.4, 0.04, solid=True)
PAINT = (0.62, 0.60, 0.56)
s.tube((0, 1.4, 0), (0, 4.6, 0), 1.75, 1.35, sides=28, mat="metal_painted", tint=PAINT, rows=6)
s.solid((0, 3.0, 0), (2.7, 3.2, 2.7))
for i in range(12):
    a = i * math.pi / 6
    d = Vector((math.cos(a), 0, math.sin(a)))
    s.hexa([d * 1.6 + Vector((0, 1.4, 0)) + Vector((-d.z, 0, d.x)) * q for q in (-.03, .03)] + [d * 2.15 + Vector((0, 1.4, 0)) + Vector((-d.z, 0, d.x)) * q for q in (.03, -.03)],
           [d * 1.5 + Vector((0, 2.5, 0)) + Vector((-d.z, 0, d.x)) * q for q in (-.03, .03)] + [d * 1.66 + Vector((0, 2.5, 0)) + Vector((-d.z, 0, d.x)) * q for q in (.03, -.03)], "metal_rust", None, 1, 0)
for y, r in ((1.45, 2.2), (4.6, 1.75), (4.75, 1.95), (4.95, 1.75)):
    s.tube((0, y - 0.07, 0), (0, y + 0.07, 0), r, sides=28, mat="metal_rust", tint=(0.72, 0.62, 0.56))
AXIS = Vector((-0.67, 0.585, -0.455)).normalized()
heading = math.atan2(-AXIS.x, -AXIS.z)
# Plataforma de servicio a media altura, con su escalera de gato.
for i in range(16):
    a0, a1 = 2 * math.pi * i / 16, 2 * math.pi * (i + 1) / 16
    s.poly([(math.cos(a) * r, 4.0, math.sin(a) * r) for a, r in ((a0, 1.4), (a1, 1.4), (a1, 2.7), (a0, 2.7))], (0, 1, 0), [(0, 0), (.4, 0), (.4, .6), (0, .6)], "metal_rust", (0.6, 0.55, 0.5))
    s.poly([(math.cos(a) * r, 3.96, math.sin(a) * r) for a, r in ((a0, 1.4), (a1, 1.4), (a1, 2.7), (a0, 2.7))], (0, -1, 0), [(0, 0), (.4, 0), (.4, .6), (0, .6)], "metal_rust", (0.5, 0.45, 0.42))
    if i % 2 == 0:
        s.tube((math.cos(a0) * 1.55, 3.1, math.sin(a0) * 1.55), (math.cos(a0) * 2.6, 3.95, math.sin(a0) * 2.6), 0.03, sides=5, mat="metal_rust", caps=False)
with s.discard():
    # La baranda chica y la escalera de gato de antes: ahora la plataforma es más ancha y se camina (al final del archivo).
    s.rail([(math.cos(math.pi / 8 * i) * 2.65, math.sin(math.pi / 8 * i) * 2.65) for i in range(1, 17)], 4.0, every=1.1, solid=False)
    for q in (-0.22, 0.22):
        s.tube((2.72, 1.4, q), (2.72, 5.0, q), 0.025, sides=6, mat="metal_rust", caps=False)
    for k in range(12):
        s.tube((2.72, 1.65 + k * 0.28, -0.22), (2.72, 1.65 + k * 0.28, 0.22), 0.014, sides=5, mat="metal_rust", caps=False, lods=NEAR)
# Frente de la plataforma de servicio a y = 4,0 (el lado de atrás lo cubre la pasarela ancha).
front_a = math.atan2(AXIS.z, AXIS.x)
for i in range(6):
    a0 = front_a + math.radians(-62 + 124 * i / 6)
    a1 = front_a + math.radians(-62 + 124 * (i + 1) / 6)
    am = (a0 + a1) / 2
    s.solid((math.cos(am) * 2.05, 3.93, math.sin(am) * 2.05), (2 * 2.7 * math.tan((a1 - a0) / 2), 0.14, 1.3), math.pi / 2 - am)

# Horquilla, contrapesos y eje de elevacion, girados hacia donde mira el plato.
s.push(0, 0, 0, heading)
EL = 7.1
s.box((0, 5.35, 0.1), (3.3, 0.7, 2.3), "metal_painted", PAINT, BOTH, step=0.4)
s.solid((0, 5.35, 0.1), (3.3, 0.7, 2.3))
for x in (-1.45, 1.45):
    s.hexa([(x - .24, 5.6, -1.0), (x + .24, 5.6, -1.0), (x + .24, 5.6, 1.25), (x - .24, 5.6, 1.25)], [(x - .2, EL + .45, -.42), (x + .2, EL + .45, -.42), (x + .2, EL + .45, .42), (x - .2, EL + .45, .42)], "metal_painted", PAINT, 0.4, 0)
    s.tube((x - 0.34, EL, 0), (x + 0.34, EL, 0), 0.40, sides=18, mat="metal_rust", tint=(0.8, 0.7, 0.62))
    s.solid((x, 6.55, 0.05), (0.55, 1.95, 1.6))
s.tube((-1.5, EL, 0), (1.5, EL, 0), 0.22, sides=12, mat="metal_rust")
s.solid((0, EL, 0), (3.2, 0.45, 0.45))
s.tube((0.55, 5.7, 0.9), (0.4, 7.9, 1.7), 0.10, sides=10, mat="metal_rust")
s.box((0.55, 5.95, 1.0), (0.5, 0.6, 0.6), "metal_painted", (0.5, 0.5, 0.42), BOTH)
s.solid((0.55, 5.95, 1.0), (0.5, 0.6, 0.6))
tilt = math.asin(AXIS.y)
DISH_M = Matrix.Translation((0, EL, 0)) @ Matrix.Rotation(-(math.pi / 2 - tilt), 4, "X")
s.stack.append(s.M.copy())
# Marco del plato: el eje que mira al cielo es +Y local.
s.M = s.M @ DISH_M
RAD, FOCAL, OFF = 7.5, 5.4, 1.5


def bowl(r, a, off=0.0):
    return Vector((math.cos(a) * r, OFF + r * r / (4 * FOCAL) - off, math.sin(a) * r))


for x in (-1.0, 1.0):
    s.beam((x, -1.9, 0), (x, OFF + 0.1, 0), 0.24, 0.5, "metal_painted", PAINT)
    s.box((x * 1.05, -2.1, 0), (0.6, 0.9, 1.1), "metal_rust", (0.7, 0.6, 0.54), BOTH, step=0.4)
s.tube((0, -0.1, 0), (0, OFF - 0.05, 0), 1.0, 1.35, sides=20, mat="metal_painted", tint=PAINT, rows=2)
s.chunk("c04")
GORES, RINGS = 24, [0.35, 1.7, 3.1, 4.5, 6.0, RAD]
for g in range(GORES):
    a0, a1 = 2 * math.pi * g / GORES, 2 * math.pi * (g + 1) / GORES
    for k, (r0, r1) in enumerate(zip(RINGS, RINGS[1:])):
        if k > 2 and R.random() < 0.035:
            continue
        roll = R.random()
        mat, tint = ("metal_rust", s.tint(0.15, 0.82)) if roll < 0.27 else ("metal_painted", (0.80 * (q := R.uniform(0.82, 1.1)), 0.74 * q, 0.70 * q)) if roll < 0.72 else ("metal_painted", (0.74, 0.56, 0.48))
        lift = R.uniform(0, 0.02) + (R.uniform(0.05, 0.16) if R.random() < 0.04 else 0)
        nr, na = 3, 2
        gap = 0.012
        u0, v0 = R.random(), R.random()
        for lod in BOTH:
            nr, na = (3, 2) if lod == 0 else (1, 1)
            for i in range(nr):
                for j in range(na):
                    q = []
                    for ii, jj in ((i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)):
                        r = lerp(r0 + gap, r1 - gap, ii / nr)
                        a = lerp(a0, a1, jj / na)
                        a += (gap / r) * (1 - 2 * jj / na)
                        q.append((r, a))
                    top = [bowl(r, a, -lift * (r - r0) / (r1 - r0)) for r, a in q]
                    nrm = [Vector((-math.cos(a) * r / (2 * FOCAL), 1, -math.sin(a) * r / (2 * FOCAL))) for r, a in q]
                    uv = [(u0 + a * 3.5 * UV * 0.6, v0 + r * UV) for r, a in q]
                    # Oxido que baja desde las juntas y el borde.
                    base = len(s.current[lod].c)
                    s.poly(top, nrm[0], uv, mat, tint, (lod,), nrm)
                    s.poly([p - Vector((0, 0.03, 0)) for p in top], -nrm[0], uv, "metal_painted", [c * 0.62 for c in tint], (lod,), [-n for n in nrm])
                    col = s.current[lod].c
                    for c in range(base, base + 4):
                        w = s.current[lod].v[c]
                        k2 = max(0.0, noise.noise((w[0] * 0.8, w[1] * 0.35, w[2] * 0.8)) * 1.5)
                        col[c] = (col[c][0] * (1 - 0.18 * k2), col[c][1] * (1 - 0.42 * k2), col[c][2] * (1 - 0.55 * k2))
s.chunk("c05")
STEEL = (0.62, 0.55, 0.50)
RIB = [1.35, 2.5, 3.7, 4.9, 6.1, RAD]


def rear(r, a):
    return bowl(r, a, lerp(1.75, 0.28, (r / RAD) ** 1.3))


for g in range(GORES):
    a = 2 * math.pi * g / GORES
    far = BOTH if g % 2 == 0 else NEAR
    for k in range(len(RIB) - 1):
        s.tube(bowl(RIB[k], a, 0.06), bowl(RIB[k + 1], a, 0.06), 0.035, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=NEAR)
        s.tube(rear(RIB[k], a), rear(RIB[k + 1], a), 0.045, sides=5, mat="metal_rust", tint=STEEL, caps=False, lods=far)
        s.tube(bowl(RIB[k], a, 0.06), rear(RIB[k + 1], a), 0.028, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=NEAR)
        s.tube(bowl(RIB[k + 1], a, 0.06), rear(RIB[k + 1], a), 0.028, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=far)
        b = a + 2 * math.pi / GORES
        s.tube(rear(RIB[k + 1], a), rear(RIB[k + 1], b), 0.032, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=BOTH if k in (2, 4) else NEAR)
        if k % 2:
            s.tube(rear(RIB[k + 1], a), rear(RIB[k], b), 0.022, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=NEAR)
    b = a + 2 * math.pi / GORES
    s.tube(bowl(RAD, a, 0.0), bowl(RAD, b, 0.0), 0.06, sides=6, mat="metal_rust", tint=STEEL, caps=False)
# Patas del alimentador, reticuladas, y la caja del foco.
TOP = Vector((0, OFF + FOCAL, 0))
for g in range(3):
    a = 2 * math.pi * g / 3 + math.pi / 2 + 0.25
    foot = bowl(RAD * 0.72, a)
    side = Vector((-math.sin(a), 0, math.cos(a)))
    ax = (TOP - foot).normalized()
    out = side.cross(ax)
    cs = [side * 0.17 + out * 0.1, side * -0.17 + out * 0.1, out * -0.2]
    for i, c in enumerate(cs):
        s.tube(foot + c, TOP + c * 0.6 - ax * 0.4, 0.042, sides=5, mat="metal_rust", tint=STEEL, caps=False)
        for k in range(9):
            p, q = foot.lerp(TOP, k / 9.6), foot.lerp(TOP, (k + 1) / 9.6)
            s.tube(p + c, q + cs[(i + 1) % 3], 0.018, sides=4, mat="metal_rust", tint=STEEL, caps=False, lods=NEAR)
s.tube(TOP - Vector((0, 0.75, 0)), TOP + Vector((0, 0.35, 0)), 0.42, 0.36, sides=14, mat="metal_painted", tint=(0.6, 0.55, 0.5))
s.tube(TOP - Vector((0, 1.05, 0)), TOP - Vector((0, 0.75, 0)), 0.30, 0.20, sides=14, mat="metal_rust")
s.box(TOP + Vector((0.1, 0.55, 0)), (0.5, 0.5, 0.7), "metal_rust", STEEL, BOTH)
s.tube(TOP + Vector((0.1, 0.7, 0)), TOP + Vector((0.1, 1.6, 0.3)), 0.02, sides=5, mat="metal_rust", caps=False)
s.pop()
# Colliders del plato de 15 m, contrapesos, eje central y foco (en el marco solo girado en Y).
for x in (-1.05, 1.05):
    s.solid(DISH_M @ Vector((x, -2.1, 0)), (0.65, 1.1, 1.1))
s.solid(DISH_M @ Vector((0, 0.7, 0)), (2.3, 1.8, 1.8))
s.solid(DISH_M @ TOP, (0.7, 1.4, 0.7))
for r_row in range(10):
    v0 = -RAD + 2 * RAD * r_row / 10
    v1 = -RAD + 2 * RAD * (r_row + 1) / 10
    vm = (v0 + v1) / 2
    umax = math.sqrt(max(0.0, RAD * RAD - vm * vm))
    if umax < 0.8:
        continue
    segs = max(1, min(5, round(2 * umax / 2.6)))
    for u_i in range(segs):
        u0 = -umax + 2 * umax * u_i / segs
        u1 = -umax + 2 * umax * (u_i + 1) / segs
        um = (u0 + u1) / 2
        rm = min(RAD, math.hypot(um, vm))
        # Superficie frontal y costilla trasera del plato en este tramo.
        back_off = lerp(1.75, 0.28, (rm / RAD) ** 1.3)
        p_front = DISH_M @ Vector((um, OFF + rm * rm / (4 * FOCAL), vm))
        p_back = DISH_M @ Vector((um, OFF + rm * rm / (4 * FOCAL) - back_off * 0.5, vm))
        p_lo = DISH_M @ Vector((um, OFF + (um * um + v0 * v0) / (4 * FOCAL), v0))
        p_hi = DISH_M @ Vector((um, OFF + (um * um + v1 * v1) / (4 * FOCAL), v1))
        p_u0 = DISH_M @ Vector((u0, OFF + (u0 * u0 + vm * vm) / (4 * FOCAL), vm))
        p_u1 = DISH_M @ Vector((u1, OFF + (u1 * u1 + vm * vm) / (4 * FOCAL), vm))
        c_p = (p_front + p_back) / 2
        seg_w = math.hypot(p_u1.x - p_u0.x, p_u1.z - p_u0.z) + 0.08
        seg_yaw = math.atan2(-(p_u1.z - p_u0.z), p_u1.x - p_u0.x)
        seg_h = abs(p_hi.y - p_lo.y) + abs(p_front.y - p_back.y) + 0.16
        seg_d = abs(p_hi.z - p_lo.z) + abs(p_front.z - p_back.z) + 0.25
        s.solid(c_p, (seg_w, seg_h, seg_d), seg_yaw)
s.pop()
# Tablero y cables al pie.
s.chunk("c03")
s.box((-2.6, 2.1, -1.6), (0.9, 1.4, 0.45), "metal_painted", (0.45, 0.48, 0.42), BOTH, step=0.4, solid=True)
s.cable((-2.6, 2.75, -1.5), (-1.2, 4.0, -0.7), 0.3, 0.03)
s.pop()

# --- Casilla ----------------------------------------------------------------------------------------------------------
s.chunk("c06")
s.push(HUT[0], HUT[2], HUT[1], 0.16)
s.block((0, -0.1, 0), (9.6, 0.5, 5.6), "concrete_mossy", (0.8, 0.8, 0.78), 0.6, 0.04, skip=("-y",))
s.solid((0, -0.1, 0), (9.6, 0.5, 5.6))
Y0, Y1 = 0.15, 3.15
s.wall((-4.5, -2.5), (4.5, -2.5), Y0, Y1, 0.3, holes=[(1.0, 1.35, 2.5, 2.3), (3.7, 0.15, 4.7, 2.25), (6.2, 1.35, 7.9, 2.3)], step=0.35, base=0.95)
s.wall((-4.5, 2.5), (4.5, 2.5), Y0, Y1, 0.3, holes=[(3.6, 1.35, 5.4, 2.3)], step=0.5, base=0.95)
s.wall((-4.5, -2.35), (-4.5, 2.35), Y0, Y1, 0.3, holes=[(1.6, 1.35, 3.1, 2.3)], step=0.4, base=0.95)
s.wall((4.5, -2.35), (4.5, 2.35), Y0, Y1, 0.3, holes=[(1.6, 1.35, 3.1, 2.3)], step=0.4, base=0.95)
for a, b in (((-3.5, -2.5), (-2.0, -2.5)), ((1.7, -2.5), (3.4, -2.5)), ((-0.9, 2.5), (0.9, 2.5)), ((-4.5, -0.75), (-4.5, 0.75)), ((4.5, -0.75), (4.5, 0.75))):
    s.window(a, b, 1.35, 2.3, 3, 1, 0.6, "metal_rust")
s.block((0, 3.28, 0), (10.1, 0.30, 6.1), "concrete_mossy", (0.86, 0.86, 0.84), 0.5, 0.07)
s.solid((0, 3.28, 0), (10.1, 0.30, 6.1))
for a, b in (((0, -2.9), (9.8, 0.22)), ((0, 2.9), (9.8, 0.22))):
    s.block((a[0], 3.55, a[1]), (b[0], 0.26, b[1]), "concrete_worn", None, 0.5, 0.05, solid=True)
for x in (-4.8, 4.8):
    s.block((x, 3.55, 0), (0.22, 0.26, 5.6), "concrete_worn", None, 0.5, 0.05, solid=True)
with s.discard():
    # Ahora se abre para las pasarelas: está más abajo, con ellas.
    s.rail([(-4.75, -2.85), (4.75, -2.85), (4.75, 2.85), (-1.0, 2.85)], 3.66)
s.push(-0.75, Y0, -2.36, math.radians(-70))
s.box((0.48, 1.03, 0), (0.95, 2.05, 0.05), "metal_rust", (0.85, 0.75, 0.68), BOTH, step=0.4)
s.solid((0.48, 1.03, 0), (0.95, 2.05, 0.08))
s.pop()
s.block((-0.3, -0.02, -3.05), (1.6, 0.18, 0.7), "concrete_worn", None, 0.4, 0.04, solid=True)
# Azotea: mastil con plato chico y caseta.
s.tube((1.4, 3.4, 0.4), (1.4, 7.6, 0.4), 0.05, 0.03, sides=8, mat="metal_rust")
s.tube((1.4, 7.6, 0.4), (1.4, 9.0, 0.4), 0.012, sides=4, mat="metal_rust", caps=False)
s.tube((1.4, 6.2, 0.3), (1.25, 6.25, -0.05), 0.42, 0.44, sides=18, mat="metal_painted", tint=(0.75, 0.72, 0.68))
for x, z in ((-1.6, 2.3), (4.4, 2.3), (1.4, -2.7)):
    s.cable((x, 3.7, z), (1.4, 6.9, 0.4), 0.05, 0.008, 3, lods=BOTH)
s.block((-2.6, 3.95, 0.8), (1.5, 1.1, 1.2), "concrete_worn", None, 0.4, 0.05, solid=True)
s.lantern(0.2, 2.45, 0.3, reach=9.0)
# Adentro.
console(3.2, 1.75, 0.0)
console(1.9, 1.75, 0.0)
s.box((-3.6, 0.9, 1.5), (0.95, 0.05, 1.6), "planks_weathered", (0.7, 0.7, 0.68), BOTH)
for z in (0.8, 2.2):
    s.box((-3.6, 0.5, z), (0.9, 0.75, 0.06), "timber_dark", lods=NEAR)
s.solid((-3.6, 0.5, 1.5), (0.95, 0.8, 1.6))
s.spot((-3.4, Y0, -1.5), 0.0)
with s.aside(73):
    plate(s, -1.6, Y0 + 0.85, 2.31, 0.6, 0.85)
    s.fixture(SWITCH, RED, (-1.6, Y0 + 1.05, 2.31 - 0.08), 0.0, SWITCH_SEC)
    conduit(s, [(-1.6, Y0 + 1.7, 2.33), (-1.6, 3.1, 2.33)])
# Anexo bajo, a la derecha de la lamina, y escalera a la azotea.
s.push(-7.2, 0, 0.6)
s.wall((-2.3, -1.7), (2.55, -1.7), -0.3, 2.0, 0.28, holes=[(2.6, 0.9, 3.6, 1.5)], step=0.4, base=0.9)
s.wall((-2.3, 1.7), (2.55, 1.7), -0.3, 2.0, 0.28, step=0.6, base=0.9)
s.wall((-2.3, -1.6), (-2.3, 1.6), -0.3, 2.0, 0.28, step=0.5, base=0.9)
s.block((0.1, 2.12, 0), (5.2, 0.24, 3.8), "concrete_mossy", None, 0.5, 0.06, solid=True)
s.pop()
crate(-5.7, 2.24, 0.7, (1.1, 0.5, 0.9), 0.0, "planks_weathered")
s.pop()

# --- Torres de antenas con tensores -----------------------------------------------------------------------------------


def mast(x, z, high, wide, dishes=0, name="c07", guys=True):
    s.chunk(name)
    y = height(x, z)
    s.push(x, y, z, R.uniform(0, 0.6))
    s.block((0, 0.1, 0), (wide + 0.7, 0.6, wide + 0.7), "concrete_worn", None, 0.5, 0.05, solid=True)
    s.lattice((0, 0.4, 0), high, wide, wide * 0.55)
    s.solid((0, 1.6, 0), (wide * 0.95, 3.0, wide * 0.95), open=True)
    top = 0.4 + high
    for k in range(4):
        a = k * math.pi / 2 + 0.3
        d = Vector((math.cos(a), 0, math.sin(a)))
        base = Vector((0, top - 0.9 - 0.5 * (k % 2), 0))
        s.tube(base, base + d * 1.0, 0.022, sides=5, mat="metal_rust", caps=False)
        s.tube(base + d * 1.0 - Vector((0, 0.7, 0)), base + d * 1.0 + Vector((0, 1.0, 0)), 0.024, sides=5, mat="metal_painted", tint=(0.7, 0.68, 0.64), caps=False)
    s.tube((0, top, 0), (0, top + 2.6, 0), 0.025, 0.012, sides=5, mat="metal_rust", caps=False)
    for k in range(dishes):
        d = Vector((-0.5, 0, -0.86)) if k % 2 == 0 else Vector((0.7, 0, -0.7))
        c = Vector((0, high * (0.86 - 0.14 * k), 0)) + d * 0.5
        s.tube(c, c + d * 0.3, 0.16, 0.46, sides=16, mat="metal_painted", tint=(0.7, 0.66, 0.6))
    s.pop()
    if guys:
        for k in range(3):
            a = k * 2.094 + 0.5
            gx, gz = x + math.cos(a) * high * 0.55, z + math.sin(a) * high * 0.55
            gy = height(gx, gz)
            s.cable((x, y + high * 0.82, z), (gx, gy + 0.2, gz), 0.25, 0.011, 6, "metal_rust", (0.5, 0.48, 0.46), BOTH)
            s.block((gx, gy, gz), (0.5, 0.5, 0.5), "concrete_mossy", None, 0.5, 0.04, solid=True)


mast(31.0, 27.0, 15.0, 1.3, 2, "c07")
mast(42.0, 34.0, 9.0, 1.0, 0, "c07")
mast(-13.5, 27.0, 7.0, 0.7, 1, "c08")

# --- Puesto de guardia -------------------------------------------------------------------------------------------------
s.chunk("c08")
s.push(GUARD[0], GUARD[2], GUARD[1], -0.2)
s.block((0, -0.15, 0), (4.4, 0.5, 3.6), "concrete_worn", None, 0.6, 0.04, solid=True, skip=("-y",))
s.wall((-2, -1.6), (2, -1.6), 0.1, 2.5, 0.35, holes=[(0.8, 1.2, 3.2, 1.75)], step=0.35, base=0.9)
s.wall((-2, 1.6), (2, 1.6), 0.1, 2.5, 0.35, holes=[(1.5, 0.1, 2.5, 2.1)], step=0.5, base=0.9)
s.wall((-2, -1.45), (-2, 1.45), 0.1, 2.5, 0.35, holes=[(0.9, 1.2, 2.0, 1.75)], step=0.4, base=0.9)
s.wall((2, -1.45), (2, 1.45), 0.1, 2.5, 0.35, holes=[(0.9, 1.2, 2.0, 1.75)], step=0.4, base=0.9)
s.block((0, 2.66, 0), (5.0, 0.32, 4.2), "concrete_mossy", None, 0.4, 0.08, solid=True)
s.tube((1.6, 2.8, 1.2), (1.6, 6.0, 1.2), 0.035, sides=6, mat="metal_rust")
s.box((1.6, 5.6, 1.2), (0.9, 0.04, 0.04), "metal_rust", lods=BOTH)
s.spot((-0.9, 0.1, 0.6), 0.0)
with s.aside(74):
    plate(s, 1.15, 0.95, 1.385, 0.6, 0.85)
    s.fixture(SWITCH, RED, (1.15, 1.15, 1.385 - 0.08), 0.0, SWITCH_SEC)
    conduit(s, [(1.15, 1.8, 1.4), (1.15, 2.45, 1.4)])
s.pop()

# --- Cerco ------------------------------------------------------------------------------------------------------------


def fence(points, bad=0.25, name="c09", every=2.9):
    """Alambre tejido con postes en Y y tres puas por brazo. `bad` = que parte esta vencida o caida."""
    s.chunk(name)
    posts = []
    for (x0, z0), (x1, z1) in zip(points, points[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        c = max(1, round(L / every))
        for i in range(c + (1 if (x1, z1) == tuple(points[-1]) else 0)):
            posts.append((lerp(x0, x1, i / c), lerp(z0, z1, i / c)))
    tops = []
    for i, (x, z) in enumerate(posts):
        n = posts[min(i + 1, len(posts) - 1)]
        p = posts[max(i - 1, 0)]
        along = Vector((n[0] - p[0], 0, n[1] - p[1])).normalized()
        side = Vector((-along.z, 0, along.x))
        lean = side * R.uniform(-0.04, 0.04) + along * R.uniform(-0.03, 0.03)
        if R.random() < bad:
            lean = side * R.choice((-1, 1)) * R.uniform(0.25, 0.75) + along * R.uniform(-0.3, 0.3)
        up = (Vector((0, 1, 0)) + lean).normalized()
        foot = Vector((x, height(x, z), z))
        top = foot + up * 2.15
        wood = R.random() < 0.18
        s.tube(foot - up * 0.4, top, 0.042 if not wood else 0.07, sides=7, mat="timber_dark" if wood else "metal_rust", tint=(0.72, 0.62, 0.55))
        for q in (-1, 1):
            s.tube(top, top + (up + side * q).normalized() * 0.5, 0.022, sides=5, mat="metal_rust", tint=(0.7, 0.6, 0.54), caps=False)
        tops.append((foot, up, side, top, lean.length > 0.2))
        s.solid((x, foot.y + 1.0, z), (0.14, 2.1, 0.14))
    for a, b in zip(tops, tops[1:]):
        gone = R.random()
        if gone < bad * 0.35:
            continue
        torn = a[4] or b[4] or gone < bad
        nu, nv = 4, 4
        L = (b[0] - a[0]).length

        def at(i, k):
            f, h = i / nu, k / nv
            p = a[0].lerp(b[0], f) + a[1].lerp(b[1], f) * (0.04 + 2.06 * h)
            ground = height(p.x, p.z)
            sag = math.sin(f * math.pi) * h * (0.35 if torn else 0.05)
            p = p - Vector((0, sag * (1.6 if torn else 1), 0)) + a[2] * (sag * 0.9 + 0.05 * n3(p, 1.3, 5) * (1 if torn else 0.4))
            p.y = max(p.y, ground + 0.02)
            return p
        for i in range(nu):
            for k in range(nv):
                if torn and k > 0 and noise.noise((a[0].x + i * 0.9, k * 0.8, a[0].z)) > 0.22:
                    continue
                q = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
                s.poly([at(*c) for c in q], a[2], [(x / nu * L * 1.6, y / nv * 2.06 * 1.6) for x, y in q], FENCE, (0.75, 0.72, 0.68))
        for q in (-1, 1):
            for r in (0.18, 0.33, 0.48):
                if R.random() < (0.5 if torn else 0.1):
                    continue
                p0, p1 = a[3] + (a[1] + a[2] * q).normalized() * r, b[3] + (b[1] + b[2] * q).normalized() * r
                s.cable(p0, p1, R.uniform(0.02, 0.10) + (0.25 if torn else 0), 0.007, 4, "metal_rust", (0.5, 0.45, 0.42), BOTH if r > 0.4 else NEAR)
                for t in range(1, int(L / 0.3)):
                    c = p0.lerp(p1, t * 0.3 / L) - Vector((0, 0.03, 0))
                    s.tube(c + Vector((-.02, -.03, 0)), c + Vector((.02, .03, 0)), 0.004, sides=3, mat="metal_rust", caps=False, lods=NEAR)
        if not torn:
            c = (a[0] + b[0]) / 2
            s.solid((c.x, c.y + 1.05, c.z), (L, 2.1, 0.06), math.atan2(-(b[0].z - a[0].z), b[0].x - a[0].x), open=True)


ARC = [(math.cos(math.radians(a)) * 57, math.sin(math.radians(a)) * 57) for a in range(0, 360, 12)]
fence([(9, -49), (17, -52), (27, -48)], 0.3, "c09")
fence([(27, -48), (37, -40), (46, -30), (52, -18)], 0.3, "c13")
fence([(3.2, -30.5), (6.2, -25), (13, -21), (21, -18)], 0.65, "c09")
fence([(52, -18), (56, 0), (54, 18), (46, 34)], 0.25, "c13")
fence([(-12, -48), (-24, -44), (-36, -36), (-47, -24)], 0.4, "c14")
fence([(-47, -24), (-55, -8), (-56, 10), (-48, 28), (-36, 44)], 0.3, "c14")
fence([(-9, 8), (-13, 12), (-14, 20), (-8, 30)], 0.15, "c08")
fence([(27, 5), (32, 12), (31, 21)], 0.15, "c07")
fence([(46, 34), (34, 46), (18, 55), (0, 57), (-18, 54), (-36, 44)], 0.25, "c15")

# --- Piedras, tablones y tambores sueltos --------------------------------------------------------------------------------


def load_rocks():
    """Piedras escaneadas (Poly Haven): cada una como lista de caras ya reducidas."""
    folder = ROCK_SCAN
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(folder, "rock_moss_set_01.gltf"))
    out = []
    for o in [o for o in bpy.data.objects if o not in before and o.type == "MESH"]:
        pair = []
        for want in (420, 90):
            c = o.copy()
            c.data = o.data.copy()
            bpy.context.scene.collection.objects.link(c)
            mod = c.modifiers.new("d", "DECIMATE")
            mod.ratio = min(1, want / max(1, len(c.data.polygons)))
            me = c.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
            pts = [o.matrix_world @ v.co for v in me.vertices]
            lo = Vector([min(p[i] for p in pts) for i in range(3)])
            hi = Vector([max(p[i] for p in pts) for i in range(3)])
            k = 1 / max(hi.x - lo.x, hi.y - lo.y)
            mid = (lo + hi) / 2
            # Blender -> juego: (x, z, -y), con el lado largo en 1 m y apoyada en y = 0.
            v = [Vector(((p.x - mid.x) * k, (p.z - lo.z) * k, -(p.y - mid.y) * k)) for p in pts]
            nr = [n.vector for n in me.corner_normals]
            rot = o.matrix_world.to_3x3()
            uv = me.uv_layers.active.data
            faces = []
            for f in me.polygons:
                loops = list(f.loop_indices)
                ns = [rot @ nr[l] for l in loops]
                faces.append(([v[me.loops[l].vertex_index] for l in loops], [Vector((n.x, n.z, -n.y)) for n in ns], [tuple(uv[l].uv) for l in loops]))
            pair.append((faces, (hi.z - lo.z) * k))
        out.append(pair)
    return out


ROCKS = load_rocks()


def rock(x, z, size, sink=0.22, solid=True):
    pair = R.choice(ROCKS)
    y = height(x, z)
    s.push(x, y - sink * size * pair[0][1], z, R.uniform(0, 6.28), R.uniform(-.15, .15), R.uniform(-.15, .15))
    tint = s.tint(0.1, 0.85)
    for lod in BOTH:
        for ps, ns, uv in pair[lod][0]:
            n = sum(ns, Vector())
            s.poly([p * size for p in ps], n, uv, ROCK, tint, (lod,), ns)
    h = pair[0][1] * size
    if solid and size >= 0.9:
        s.solid((0, h * 0.42, 0), (size * 0.72, h * 0.8, size * 0.55))
    s.pop()


s.chunk("c10")
for x, z, size in ((4.4, -34.5, 1.5), (3.1, -31.6, 1.2), (6.0, -36.8, 1.0), (-13.4, -29.5, 1.9), (-15.0, -27.0, 1.5), (-12.6, -26.4, 1.2), (-17.0, -31.4, 1.2), (9.0, -27.5, 1.6), (-9.5, -42.5, 1.1),
                   (11.5, -40.0, 1.7), (14.5, -43.5, 2.0), (12.9, -38.2, 1.0), (-15.5, -45.0, 2.1), (-17.6, -46.4, 1.5), (18.0, -35.0, 1.5), (7.8, -46.5, 0.9), (-22, -36, 1.8), (-20.0, -24.0, 1.7)):
    rock(x, z, size)
s.chunk("c12")
for x, z, size in ((24.5, 3.0, 4.2), (27.5, 4.5, 3.4), (22.0, 1.5, 2.4), (29.5, 1.0, 2.5), (30.0, -6.0, 2.0), (18.0, -2.0, 1.3), (36.0, 12.0, 2.6), (12.0, 5.0, 1.2)):
    rock(x, z, size)
s.chunk("c11")
for x, z, size in ((-10.5, 9.0, 2.8), (-12.5, 7.5, 2.0), (-8.0, 8.0, 1.6), (-25.5, -5.0, 2.2), (-27.0, -2.5, 1.6), (-30.0, -14.0, 2.4), (-4.0, 3.0, 1.2), (3.0, 1.0, 1.0), (-14, 34, 2.4), (8, 40, 2.0)):
    rock(x, z, size)
for k in range(46):
    x, z = R.uniform(-26, 36), R.uniform(-46, 20)
    lx, lz = local(x, z)
    if abs(lx) < 5 and lz < 1 or flatness(x, z) < 0.5 and lz < 1:
        continue
    s.chunk("c10" if z < -8 else "c11" if x < 10 else "c12")
    rock(x, z, R.uniform(0.25, 0.6), 0.3, False)
s.chunk("c09")
for x, z, yaw, L in ((9.5, -45.5, 0.4, 3.0), (10.3, -44.9, 1.1, 2.4), (-7.4, -39.3, 0.2, 2.6), (13.0, -33.0, 2.0, 3.2), (12.4, -32.4, 1.6, 2.6)):
    s.push(x, height(x, z) + 0.05, z, yaw, R.uniform(-.04, .04), R.uniform(-.1, .1))
    s.box((0, 0, 0), (0.2, 0.05, L), "planks_weathered", s.tint(0.15, 0.7), BOTH)
    s.pop()
for x, z, lying in ((13.5, 6.5, None), (14.1, 7.0, None), (13.4, 7.3, 0.8), (-15.5, -1.5, None), (-16.0, -0.9, 0.4)):
    s.chunk("c12" if x > 0 else "c08")
    s.drum(x, z, height(x, z) - 0.02, lying, "metal_rust" if R.random() < 0.6 else "metal_painted", s.tint(0.2, 0.7))
s.chunk("c03")
generator(10.6, height(10.6, 24.6) - 0.05, 24.6, 0.5)
pallet(9.6, 19.4, 3, 0.4)
crate(9.0, height(9.0, 17.6), 17.6, yaw=0.5)
s.cable((9.6, 6.2, 24.4), (6.0, 6.6, 23.6), 0.6, 0.03)

# --- Pasto sobre el cerro ----------------------------------------------------------------------------------------------


def tuft(x, z, big):
    y = height(x, z)
    dry = R.random()
    root = (0.20, 0.23, 0.10)
    tip = (0.62, 0.55, 0.30) if dry < 0.35 else (0.40, 0.45, 0.19)
    for i in range(R.choice((6, 7, 8))):
        a = R.uniform(0, 6.283)
        d = Vector((math.cos(a), 0, math.sin(a)))
        side = Vector((-d.z, 0, d.x)) * R.uniform(0.010, 0.018) * big * 1.5
        o = Vector((x, y - 0.05, z)) + d * R.uniform(0, 0.10)
        h, bend = R.uniform(0.30, 0.62) * big, R.uniform(0.12, 0.42) * big
        mid, end = o + Vector((0, h * 0.62, 0)) + d * bend * 0.35, o + Vector((0, h, 0)) + d * bend
        up = (Vector((0, 1, 0)) + d * 0.3).normalized()
        lods = BOTH if i < 2 and big > 0.95 else NEAR
        for lod in lods:
            b = s.current[lod]
            w = side * (1 if lod == 0 else 2.6)
            quad = [o - w, o + w, mid + w * 0.8, mid - w * 0.8, end]
            col = [root, root, [lerp(p, q, 0.6) for p, q in zip(root, tip)], [lerp(p, q, 0.6) for p, q in zip(root, tip)], tip]
            for flip in (False, True):
                base = len(b.v)
                for p, c in zip(quad, col):
                    b.v.append(p[:])
                    b.n.append(up[:])
                    b.uv.append((p.x, p.y))
                    b.c.append(tuple(c))
                for f in ((0, 1, 2, 3), (3, 2, 4)):
                    b.f.append(tuple(base + j for j in (reversed(f) if flip else f)))
                    b.m.append(s.mat(TUFT))


count = 0
for _ in range(9000):
    if count >= 2300:
        break
    x, z = R.uniform(-32, 46), R.uniform(-38, 50)
    # El lado que se ve al llegar lleva mas pasto que el fondo.
    if z > 26 and R.random() < 0.7 or float(hill(x, z)) < 0.12:
        continue
    lx, lz = local(x, z)
    if abs(lx) < 4.6 and lz < 0.8 or from_trail(x, z) < 1.0 + 0.5 * R.random():
        continue
    if math.hypot(x - DISH[0], z - DISH[1]) < 5.4 or math.hypot(x - HUT[0], z - HUT[1]) < 5.6 or math.hypot(x - GUARD[0], z - GUARD[1]) < 2.9 or (10 < x < 15.5 and 11 < z < 17):
        continue
    if noise.noise((x * 0.25, z * 0.25, 5)) < R.uniform(-0.5, 0.15):
        continue
    s.chunk("c10" if z < -8 else "c11" if x < 10 else "c12")
    size = R.uniform(0.7, 1.35)
    if math.hypot(x - 24.0, z - 41.0) < 8.8 or math.hypot(x - 36.0, z - 26.0) < 2.6 or math.hypot(x + 43.0, z - 5.0) < 4.8:
        # Gasta el mismo azar que una mata de verdad, pero no la deja adentro de un hito nuevo.
        with s.discard():
            tuft(x, z, size)
        count += 1
        continue
    tuft(x, z, size)
    count += 1


# ==================================================================================================================================
# Lo que se agrega a la base: torre de control, radomo, hangar con el helicóptero, barraca, polvorín tapado de tierra, generadores,
# entrada con garitas y las pasarelas que unen los techos. Con su propio azar: no mueve nada de lo de antes.


def frame(x, y, z, yaw):
    """De los metros de un cuerpo girado a los del sitio."""
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Y")
    return lambda a, b, c: m @ Vector((a, b, c))


def trestle(p, side, wide=0.75):
    """Pata doble bajo una pasarela, apoyada en el cerro."""
    feet = []
    for e in (-1, 1):
        top = p + side * e * wide - Vector((0, 0.25, 0))
        ground = height(top.x, top.z)
        base = Vector((top.x, ground - 0.3, top.z)) + side * e * 0.03 * (top.y - ground)
        bar(s, base, top, 0.14, None)
        s.box((base.x, ground, base.z), (0.5, 0.4, 0.5), "concrete_worn", s.tint(0.05, 0.85), BOTH, step=9)
        s.solid(((base.x + top.x) / 2, (ground + top.y) / 2, (base.z + top.z) / 2), (0.2, top.y - ground, 0.2))
        feet.append((base, top))
    (a, b), (c, d) = feet
    bar(s, a.lerp(b, 0.15), c.lerp(d, 0.92), 0.07, None)
    bar(s, c.lerp(d, 0.15), a.lerp(b, 0.92), 0.07, None)


def walkway(a, b, wide=1.35, posts=(0.33, 0.67)):
    catwalk(s, a, b, wide, (1, 1), "metal_rust", (0.72, 0.66, 0.6))
    d = Vector((b.x - a.x, 0, b.z - a.z)).normalized()
    for t in posts:
        trestle(a.lerp(b, t), Vector((-d.z, 0, d.x)))


SHELLS = (0.44, 0.46, 0.34)

with s.aside(91):
    # --- Torre de control: tres tramos de escalera por dentro y un piso de vidrio arriba de todo ----------------------------------------------
    TOWER = (-36.0, 0.0, 14.0, 0.68)
    s.chunk("c16")
    s.push(*TOWER)
    H, C = 2.5, 12.0
    s.block((0, 0.0, 0), (5.7, 0.4, 5.7), "concrete_mossy", (0.8, 0.8, 0.78), 1.4, 0.04, skip=("-y",))
    s.solid((0, 0.0, 0), (5.3, 0.4, 5.3))
    slits = [(2.0, 2.4, 2.9, 3.6), (2.0, 6.4, 2.9, 7.6), (2.0, 10.0, 2.9, 11.0)]
    for a, b, holes in (((-H, -H), (H, -H), slits), ((-H, H), (H, H), [(2.0, 4.6, 2.9, 5.6), (2.0, 8.4, 2.9, 9.4)]), ((-H, -H + 0.15), (-H, H - 0.15), [(2.0, 5.4, 2.8, 6.4)]),
                        ((H, -H + 0.15), (H, H - 0.15), [(0.2, 0.2, 1.3, 2.35), (0.2, 4.13, 1.3, 6.3)])):
        s.wall(a, b, 0.0, C - 0.2, 0.3, holes=holes, step=1.25, plugs=False, base=0.95, solid=False)
        pierced(s, a, b, 0.0, C - 0.2, holes, 0.3)
    G = 0.2
    for k in range(3):
        y0 = G if k == 0 else 4.0 * k + G * (1 - k / 3)
        y1 = 4.0 * (k + 1) + G * (1 - (k + 1) / 3) if k < 2 else C
        ym = (y0 + y1) / 2
        flight(s, (-1.45, y0, -1.15), (-1.45, ym, 1.1), 1.55, (1, 0), "concrete_worn", (0.72, 0.72, 0.7))
        flight(s, (1.45, ym, 1.1), (1.45, y1, -1.15), 1.55, (1, 0), "concrete_worn", (0.72, 0.72, 0.7))
        slab(s, (0, ym - 0.08, 1.72), (4.7, 0.16, 1.26), "concrete_worn", (0.7, 0.7, 0.68))
        if k < 2:
            slab(s, (0, y1 - 0.08, -1.75), (4.7, 0.16, 1.22), "concrete_worn", (0.7, 0.7, 0.68))
            rails(s, [(-0.62, y1, -1.17), (0.62, y1, -1.17)])
        rails(s, [(-0.62, ym, 1.12), (0.62, ym, 1.12)])
    # El piso de vidrio: vuela 1,3 m por lado sobre el fuste.
    s.chunk("c17")
    Q = 3.7
    for (x0, x1, z0, z1) in ((-Q, Q, -Q, -1.15), (-Q, Q, 2.3, Q), (-Q, -2.3, -1.15, 2.3), (2.3, Q, -1.15, 2.3), (-2.3, 0.62, -1.15, -0.25)):
        slab(s, ((x0 + x1) / 2, C - 0.1, (z0 + z1) / 2), (x1 - x0, 0.2, z1 - z0), "concrete_worn", (0.74, 0.74, 0.71))
    for e in (-1, 1):
        s.block((e * Q, C - 0.12, 0), (0.24, 0.5, 2 * Q + 0.24), "concrete_mossy", None, 1.4, 0.05)
        s.block((0, C - 0.12, e * Q), (2 * Q - 0.24, 0.5, 0.24), "concrete_mossy", None, 1.4, 0.05)
        for z in (-1.6, 0, 1.6):
            bar(s, (e * 2.6, C - 1.5, z), (e * (Q - 0.1), C - 0.3, z), 0.16, 0.2, "concrete_worn", (0.7, 0.7, 0.68))
    rails(s, [(-2.3, C, -0.2), (0.6, C, -0.2), (0.6, C, -1.12)])
    rails(s, [(-2.3, C, -0.2), (-2.3, C, 2.3), (2.3, C, 2.3), (2.3, C, -1.12)])
    lo, hi = Q - 0.08, Q + 0.22
    for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
        p0, p1 = Vector((a[0] * lo, C, a[1] * lo)), Vector((b[0] * lo, C, b[1] * lo))
        q0, q1 = Vector((a[0] * hi, C + 2.75, a[1] * hi)), Vector((b[0] * hi, C + 2.75, b[1] * hi))
        out = Vector(((a[0] + b[0]) / 2, 0.1, (a[1] + b[1]) / 2))
        n = out.normalized() * 0.05
        for way, tint in ((1, OLIVE), (-1, (0.6, 0.6, 0.55))):
            patch(s, p0 + n * way, p1 + n * way, p1.lerp(q1, 0.33) + n * way, p0.lerp(q0, 0.33) + n * way, out * way, "metal_painted", tint, BOTH, 1.6)
        for i in range(6):
            t = i / 5
            bar(s, p0.lerp(p1, t).lerp(q0.lerp(q1, t), 0.33), q0.lerp(q1, t), 0.11 if i in (0, 5) else 0.07, None, "metal_painted", (0.42, 0.45, 0.38))
        bar(s, p0.lerp(q0, 0.34), p1.lerp(q1, 0.34), 0.12, 0.08, "metal_painted", (0.42, 0.45, 0.38))
        for i in range(5):
            if R.random() < 0.22:
                continue
            q = [p0.lerp(p1, i / 5).lerp(q0.lerp(q1, i / 5), 0.35), p0.lerp(p1, (i + 1) / 5).lerp(q0.lerp(q1, (i + 1) / 5), 0.35), q0.lerp(q1, (i + 1) / 5), q0.lerp(q1, i / 5)]
            if R.random() < 0.35:
                q[2] = q[1].lerp(q[2], R.uniform(0.25, 0.6))
                q[3] = q[0].lerp(q[3], R.uniform(0.15, 0.8))
            s.poly(q, out, [((v.x + v.z) * UV, v.y * UV) for v in q], "glass_dirty", (1, 1, 1), BOTH)
        c = (p0 + p1) / 2
        s.solid((c.x + out.x * 0.08, C + 0.455, c.z + out.z * 0.08), (abs(p1.x - p0.x) + 0.3, 0.91, abs(p1.z - p0.z) + 0.3))
        s.solid((c.x + out.x * 0.18, C + 1.83, c.z + out.z * 0.18), (abs(p1.x - p0.x) + 0.3, 1.84, abs(p1.z - p0.z) + 0.3), open=True)
    s.block((0, C + 2.9, 0), (2 * hi + 0.7, 0.3, 2 * hi + 0.7), "concrete_mossy", (0.86, 0.86, 0.84), 1.6, 0.07)
    s.solid((0, C + 2.9, 0), (2 * hi + 0.7, 0.3, 2 * hi + 0.7))
    # Consolas mirando a la pista, y lo mejor en la punta de atrás.
    s.box((0.2, C + 0.42, -3.05), (4.2, 0.84, 0.7), "metal_painted", OLIVE, BOTH, True, 1.4)
    for i in range(4):
        s.box((-1.3 + i * 1.0, C + 1.02, -3.15), (0.62, 0.42, 0.4), "metal_painted", [c * R.uniform(0.8, 1.1) for c in OLIVE], NEAR, step=9)
        s.box((-1.3 + i * 1.0, C + 1.03, -2.94), (0.44, 0.28, 0.02), "timber_dark", (0.10, 0.16, 0.12), NEAR, step=9)
    s.box((-3.1, C + 0.5, 0.9), (0.6, 1.0, 1.6), "metal_painted", (0.5, 0.5, 0.46), BOTH, True, 9)
    s.spot((2.75, C, 2.95), 0.0, 2)
    s.lantern(-0.6, C + 2.1, -1.9, reach=16.0)
    s.tube((-2.4, C + 3.05, 2.4), (-2.4, C + 8.2, 2.4), 0.07, 0.03, sides=6, mat="metal_rust")
    s.solid((-2.4, C + 5.6, 2.4), (0.16, 5.15, 0.16))
    for k in range(3):
        s.tube((-3.0, C + 5.0 + k * 0.9, 2.4), (-1.8, C + 5.0 + k * 0.9, 2.4), 0.025, sides=4, mat="metal_rust", caps=False)
    s.tube((1.6, C + 3.05, 0), (1.6, C + 4.0, 0), 0.16, sides=8, mat="metal_rust")
    s.solid((1.6, C + 3.55, 0), (0.36, 1.0, 0.36))
    s.push(1.6, C + 4.25, 0, 0.7)
    for flip in (False, True):
        surf(s, lambda u, v: (u * 1.9, v * 0.42, 0.35 * (1 - u * u) - 0.25 * v * v), [-1 + i / 4 for i in range(9)], [-1, 0, 1], "metal_painted", (0.66, 0.30, 0.22) if flip else (0.75, 0.72, 0.66), BOTH, lambda u, v, p: (p.x * UV, p.y * UV), flip=flip)
    s.solid((0, 0, 0.12), (3.8, 0.86, 0.45))
    s.pop()
    s.tube((2.9, C + 3.05, 2.9), (2.9, C + 3.45, 2.9), 0.1, sides=8, mat="lamp_glow", tint=(1, 0.4, 0.25))
    s.lamp((2.9, C + 3.6, 2.9), 24.0, 0xFF5A34)
    s.pop()

    # --- Pasarela de la torre al techo del puesto de guardia, y el nido de bolsas que quedó arriba ----------------------------------------------
    s.chunk("c18")
    at_tower, at_guard = frame(*TOWER), frame(GUARD[0], GUARD[2], GUARD[1], -0.2)
    a, b = at_tower(2.35, 4.13, -1.75), at_guard(-2.35, 2.82, -0.3)
    walkway(a, b, 1.35, (0.3, 0.62))
    s.push(GUARD[0], GUARD[2] + 2.82, GUARD[1], -0.2)
    sandbags(s, 0.2, -1.75, math.pi / 2, 3.4, 4)
    sandbags(s, 2.15, -0.4, 0.0, 2.4, 4)
    s.pop()

    # --- Techo de la casilla: escaleras, y de ahí dos pasarelas: al plato y al radomo --------------------------------------------------------------
    s.chunk("c19")
    at_hut = frame(HUT[0], HUT[2], HUT[1], 0.16)
    foot = at_hut(-13.0, 0, 0.9)
    s.push(HUT[0], HUT[2], HUT[1], 0.16)
    low = height(foot.x, foot.z) - HUT[2]
    flight(s, (-13.0, low - 0.05, 0.9), (-9.75, 2.24, 0.9), 1.4)
    flight(s, (-7.1, 2.24, -0.42), (-5.08, 3.69, -0.42), 1.2)
    rails(s, [(-9.6, 2.24, -1.2), (-5.2, 2.24, -1.2)])
    rails(s, [(-9.65, 2.24, 0.1), (-9.65, 2.24, -1.2)])
    rails(s, [(-4.75, 3.43, -1.15), (-4.75, 3.43, -2.85), (4.75, 3.43, -2.85), (4.75, 3.43, -0.85)])
    rails(s, [(4.75, 3.43, 0.85), (4.75, 3.43, 2.85), (-1.6, 3.43, 2.85)])
    sandbags(s, 2.6, -2.2, math.pi / 2, 2.4, 3, 3.43)
    s.pop()
    # Plataforma nueva alrededor del pie del plato, del lado de atrás.
    s.push(DISH[0], DISH[2], DISH[1])
    back = math.atan2(-AXIS.z, -AXIS.x)
    ring = [back + math.radians(-118 + 236 * i / 14) for i in range(15)]
    pt = lambda a, r, y: Vector((math.cos(a) * r, y, math.sin(a) * r))
    RIN, ROUT, PY = 1.9, 3.95, 4.02
    entry = at_hut(-3.4, 3.69, 2.95)
    toward = math.atan2(entry.z - DISH[1], entry.x - DISH[0])
    for a0, a1 in zip(ring, ring[1:]):
        q = [pt(a0, RIN, PY), pt(a1, RIN, PY), pt(a1, ROUT, PY), pt(a0, ROUT, PY)]
        s.poly(q, (0, 1, 0), [(p.x * UV, p.z * UV) for p in q], "metal_rust", (0.72, 0.66, 0.6))
        s.poly([p - Vector((0, 0.09, 0)) for p in q], (0, -1, 0), [(p.x * UV, p.z * UV) for p in q], "metal_rust", (0.45, 0.4, 0.37))
        mid = (a0 + a1) / 2
        s.poly([q[2], q[3], q[3] - Vector((0, 0.18, 0)), q[2] - Vector((0, 0.18, 0))], pt(mid, 1, 0), [(0, 0), (0.5, 0), (0.5, 0.09), (0, 0.09)], "metal_rust", (0.7, 0.64, 0.58))
        s.solid(pt(mid, (RIN + ROUT) / 2, PY - 0.1), (2 * ROUT * math.tan((a1 - a0) / 2) - 0.02, 0.2, ROUT - RIN), math.pi / 2 - mid)
        bar(s, pt(a0, 1.6, 2.9), pt(a0, ROUT - 0.15, PY - 0.14), 0.09)
        near = abs((mid - toward + math.pi) % (2 * math.pi) - math.pi)
        if near > 0.24:
            rails(s, [pt(a0, ROUT - 0.05, PY), pt(a1, ROUT - 0.05, PY)])
    for a in (ring[0], ring[-1]):
        rails(s, [pt(a, RIN + 0.1, PY), pt(a, ROUT - 0.05, PY)])
    # Del lado contrario al de la llegada, para tener que dar la vuelta.
    far = ring[-2] if abs((ring[-2] - toward + math.pi) % (2 * math.pi) - math.pi) > abs((ring[1] - toward + math.pi) % (2 * math.pi) - math.pi) else ring[1]
    c = pt(far, 3.05, PY)
    s.spot((c.x, c.y, c.z), math.pi / 2 - far, 1)
    end = pt(toward, ROUT - 0.1, PY)
    s.pop()
    walkway(entry, Vector((DISH[0], DISH[2], DISH[1])) + end, 1.35, (0.5,))

    # --- Radomo: esfera de paneles sobre un tambor de hormigón -------------------------------------------------------------------------------------
    s.chunk("c20")
    RX, RZ, RY, BR = 46.0, 1.0, 5.4, 6.2
    exit_at = at_hut(4.85, 3.69, 0.0)
    door = math.atan2(exit_at.z - RZ, exit_at.x - RX)
    s.push(RX, 0, RZ)
    N = 16
    for i in range(N):
        a0, a1 = door + 2 * math.pi * (i - 0.5) / N, door + 2 * math.pi * (i + 0.5) / N
        for r, y0, y1, mat, k in ((5.0, -0.3, RY - 0.45, "concrete_worn", 0.92), (5.45, RY - 0.45, RY - 0.02, "concrete_mossy", 0.95)):
            q = [pt(a0, r, y0), pt(a1, r, y0), pt(a1, r, y1), pt(a0, r, y1)]
            for h0, h1 in (((0, 0.5), (0.5, 1)) if y1 > y0 + 2 else ((0, 1),)):
                p = [q[0].lerp(q[3], h0), q[1].lerp(q[2], h0), q[1].lerp(q[2], h1), q[0].lerp(q[3], h1)]
                w = 2 * r * math.sin(math.pi / N) * UV
                s.poly(p, pt((a0 + a1) / 2, 1, 0), [(i * w, p[0].y * UV), (i * w + w, p[0].y * UV), (i * w + w, p[2].y * UV), (i * w, p[2].y * UV)], mat, s.tint(0.05, k))
        q = [pt(a0, 5.45, RY - 0.02), pt(a1, 5.45, RY - 0.02), Vector((0, RY - 0.02, 0))]
        s.poly(q, (0, 1, 0), [(p.x * UV, p.z * UV) for p in q], "concrete_worn", (0.72, 0.72, 0.7))
        q = [pt(a0, 5.45, RY - 0.45), pt(a1, 5.45, RY - 0.45), pt(a1, 5.0, RY - 0.45), pt(a0, 5.0, RY - 0.45)]
        s.poly(q, (0, -1, 0), [(p.x * UV, p.z * UV) for p in q], "concrete_worn", (0.5, 0.5, 0.48))
    for k in range(4):
        w = 5.45 * math.cos(math.pi / 8)
        s.solid((0, RY / 2 - 0.12, 0), (2 * w, RY + 0.2, 2 * w * math.tan(math.pi / 8)), -door + k * math.pi / 4)
    CY = RY + 3.4
    lats = [math.radians(v) for v in (-33, -10, 12, 33, 54, 74)]
    ball = lambda a, f, r=BR: Vector((math.cos(a) * math.cos(f) * r, CY + math.sin(f) * r, math.sin(a) * math.cos(f) * r))
    gone = {(0, 0), (0, 1), (5, 3), (6, 3), (6, 4), (11, 2), (2, 4), (13, 3)}
    for i in range(N):
        a0, a1 = door + 2 * math.pi * (i - 0.5) / N, door + 2 * math.pi * (i + 0.5) / N
        for k, (f0, f1) in enumerate(zip(lats, lats[1:])):
            q = [ball(a0, f0), ball(a1, f0), ball(a1, f1), ball(a0, f1)]
            bar(s, q[0], q[3], 0.09, None, "metal_painted", (0.55, 0.56, 0.54))
            bar(s, q[3], q[2], 0.07, None, "metal_painted", (0.55, 0.56, 0.54))
            if (i, k) in gone:
                continue
            shade, whole = R.uniform(0.84, 1.04), R.random() < 0.86
            mid = sum(q, Vector()) / 4 - Vector((0, CY, 0))
            # Los sanos toman un pedazo de la pintura donde casi no hay óxido, muy ampliado; los otros, la chapa entera.
            size, u0, v0 = (0.035, R.uniform(0.122, 0.150), R.uniform(0.725, 0.765)) if whole else (1.1, i * 0.37, k * 0.23)
            for way, tint in ((1, (0.96 * shade, 0.94 * shade, 0.88 * shade)), (-1, (0.62 * shade, 0.62 * shade, 0.58 * shade))):
                n = mid.normalized() * (0.02 * way)
                s.poly([p + n for p in q], mid * way, [(u0 + u * size, v0 + v * size) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))], "metal_painted", tint)
        a = (a0 + a1) / 2
        for k, (f0, f1) in enumerate(zip(lats, lats[1:])):
            if (i, k) in gone:
                continue
            y0_r = RY if k == 0 else CY + math.sin(f0) * BR
            y1_r = CY + math.sin(f1) * BR
            r0_k, r1_k = math.cos(f0) * BR, math.cos(f1) * BR
            rm = (r0_k + r1_k) / 2
            thick = max(0.26, abs(r0_k - r1_k) * 0.58)
            c = pt(a, rm, (y0_r + y1_r) / 2)
            s.solid((c.x, c.y, c.z), (thick, y1_r - y0_r + 0.04, 2 * max(r0_k, r1_k) * math.tan(math.pi / N) + 0.04), -a)
    s.solid((0, CY + 6.05, 0), (3.8, 0.4, 3.8))
    top = [ball(door + 2 * math.pi * (i - 0.5) / N, lats[-1]) for i in range(N)]
    for p, q in zip(top, top[1:] + top[:1]):
        s.poly([p, q, Vector((0, CY + BR, 0))], (0, 1, 0), [(0, 0), (0.4, 0), (0.2, 0.6)], "metal_painted", (0.85, 0.85, 0.8))
        s.poly([p, q, Vector((0, CY + BR - 0.03, 0))], (0, -1, 0), [(0, 0), (0.4, 0), (0.2, 0.6)], "metal_painted", (0.5, 0.5, 0.46))
    # Adentro: el radar chico parado sobre su pedestal, tableros contra la curva y la caja del otro lado.
    s.tube((0, RY, 0), (0, RY + 1.9, 0), 0.75, 0.5, sides=12, mat="metal_painted", tint=OLIVE)
    s.solid((0, RY + 1.2, 0), (1.3, 2.4, 1.3))
    s.push(0, RY + 3.0, 0, -door + 0.6)
    bar(s, (0, -1.1, 0), (0, 0.4, 0), 0.4, None, "metal_painted", OLIVE)
    for flip in (False, True):
        surf(s, lambda u, v: (u * 2.7, v * 0.9 + 0.3, 0.8 - 0.6 * (1 - u * u) - 0.25 * (1 - v * v)), [-1 + i / 5 for i in range(11)], [-1, -0.4, 0.4, 1], "metal_painted", (0.52, 0.55, 0.45) if flip else (0.72, 0.70, 0.62), BOTH, lambda u, v, p: (p.x * UV, p.y * UV), flip=flip)
    bar(s, (0, -0.4, 0.4), (0, 0.2, 2.0), 0.1)
    s.box((0, 0.3, 2.0), (0.9, 0.3, 0.25), "metal_rust", None, BOTH, step=9)
    s.solid((0, 0.3, 0.10), (2.16, 1.8, 0.26))
    for e in (-1, 1):
        s.solid((e * 1.89, 0.3, 0.45), (1.72, 1.8, 0.26), -0.355 * e)
    s.solid((0, 0.3, 2.0), (0.9, 0.3, 0.25))
    s.pop()
    for k in (3, 4.2, 11.5, 12.7):
        a = door + 2 * math.pi * k / N
        c = pt(a, 4.55, RY)
        s.push(c.x, c.y, c.z, math.pi / 2 - a)
        s.box((0, 0.85, 0), (1.2, 1.7, 0.6), "metal_painted", [v * R.uniform(0.85, 1.1) for v in OLIVE], BOTH, True, 9)
        s.box((0, 1.25, -0.31), (0.9, 0.5, 0.03), "timber_dark", (0.12, 0.16, 0.13), NEAR, step=9)
        for i in range(5):
            s.box((-0.4 + i * 0.2, 0.75, -0.315), (0.08, 0.06, 0.03), "metal_painted", R.choice([(0.7, 0.2, 0.15), (0.75, 0.7, 0.5), (0.2, 0.2, 0.2)]), NEAR, step=9)
        s.pop()
    c = pt(door + math.pi, 3.9, RY)
    s.spot((c.x, c.y, c.z), math.pi / 2 - door, 2)
    lit = pt(door + math.pi * 0.72, 3.4, RY)
    s.lantern(lit.x, RY + 3.2, lit.z, reach=16.0)
    s.pop()
    walkway(exit_at, Vector((RX, RY, RZ)) + pt(door, 5.3, 0), 1.35)

    # --- Hangar de medio caño, con el helicóptero a medio desarmar ------------------------------------------------------------------------------------
    s.chunk("c21")
    HANGAR = (39.0, 0.0, -17.0, 0.57)
    s.push(*HANGAR)
    ARC = [(-6.5, 0.0), (-6.4, 2.5), (-5.2, 4.8), (-2.8, 6.3), (0.0, 6.8), (2.8, 6.3), (5.2, 4.8), (6.4, 2.5), (6.5, 0.0)]
    DEEP = 6.5
    s.box((0, 0.0, 0), (13.6, 0.24, 2 * DEEP + 0.6), "concrete_worn", (0.72, 0.72, 0.69), BOTH, step=2.4, skip=("-y",))
    s.solid((0, 0.0, 0), (13.6, 0.24, 2 * DEEP + 0.6))
    for i in range(7):
        z0, z1 = -DEEP + 2 * DEEP * i / 7, -DEEP + 2 * DEEP * (i + 1) / 7
        for k, ((x0, y0), (x1, y1)) in enumerate(zip(ARC, ARC[1:])):
            if (i, k) in ((2, 5), (3, 5), (5, 2), (3, 1)):
                continue
            mat, tint = R.choice(["corrugated_rust", "corrugated_grey", "corrugated_grey"]), s.tint(0.12, 0.9)
            n = Vector((-(y1 - y0), x1 - x0, 0)).normalized()
            L = math.hypot(x1 - x0, y1 - y0)
            for way, off in ((1, 0.0), (-1, -0.04)):
                q = [Vector((x0, y0, z0)) + n * off, Vector((x1, y1, z0)) + n * off, Vector((x1, y1, z1)) + n * off, Vector((x0, y0, z1)) + n * off]
                s.poly(q, n * way, [(0, k * L * UV), (0, (k + 1) * L * UV), ((z1 - z0) * UV, (k + 1) * L * UV), ((z1 - z0) * UV, k * L * UV)], mat, tint if way > 0 else [c * 0.62 for c in tint])
        for (x0, y0), (x1, y1) in zip(ARC, ARC[1:]):
            bar(s, (x0 * 0.975, y0 * 0.975, z0), (x1 * 0.975, y1 * 0.975, z0), 0.09, 0.16, "metal_rust")
    arc_missing = {(2, 5), (3, 5), (5, 2), (3, 1)}
    for k_seg, cx, cy, cw, ch in ((0, -6.48, 1.3, 0.25, 2.7), (7, 6.48, 1.3, 0.25, 2.7), (1, -5.95, 3.6, 0.9, 2.2), (6, 5.95, 3.6, 0.9, 2.2), (2, -4.2, 5.6, 2.2, 1.5), (5, 4.2, 5.6, 2.2, 1.5)):
        i0 = 0
        while i0 < 7:
            if (i0, k_seg) in arc_missing:
                i0 += 1
                continue
            i1 = i0 + 1
            while i1 < 7 and (i1, k_seg) not in arc_missing:
                i1 += 1
            za, zb = -DEEP + 2 * DEEP * i0 / 7, -DEEP + 2 * DEEP * i1 / 7
            s.solid((cx, cy, (za + zb) / 2), (cw, ch, zb - za))
            i0 = i1
    s.solid((0, 6.6, 0), (5.6, 0.6, 2 * DEEP))

    def arch(x):
        x = max(-6.49, min(6.49, x))
        for (x0, y0), (x1, y1) in zip(ARC, ARC[1:]):
            if x0 <= x <= x1:
                return max(0.4, y0 + (y1 - y0) * (x - x0) / max(1e-6, x1 - x0))
    s.sheet_wall((-6.5, -DEEP), (6.5, -DEEP), 0.1, 6, holes=[(3.6, 0, 10.6, 4.7)], out=1, rust=0.35, solid=False, top=lambda t: arch(-6.5 + 13 * t))
    s.sheet_wall((-6.5, DEEP), (6.5, DEEP), 0.1, 6, holes=[(9.4, 0, 10.5, 2.25), (4.6, 3.6, 8.4, 5.0)], out=-1, rust=0.35, solid=False, top=lambda t: arch(-6.5 + 13 * t))
    s.window((-1.9, DEEP), (1.9, DEEP), 3.6, 5.0, 4, 1, 0.6, "metal_rust")
    for x0, x1, y0, y1, z in (
        (-6.5, -2.9, 0, 4.6, -DEEP), (4.1, 6.5, 0, 4.6, -DEEP), (-6.0, 6.0, 4.7, 6.2, -DEEP),
        (-6.5, -1.9, 0, 4.6, DEEP), (-1.9, 1.9, 0, 3.6, DEEP), (1.9, 2.9, 0, 4.6, DEEP),
        (2.9, 4.0, 2.25, 4.6, DEEP), (4.0, 6.5, 0, 4.6, DEEP),
        (-4.5, -1.9, 4.6, 5.5, DEEP), (1.9, 4.5, 4.6, 5.5, DEEP), (-3.2, 3.2, 5.0, 6.4, DEEP),
    ):
        s.solid(((x0 + x1) / 2, (y0 + y1) / 2, z), (x1 - x0, y1 - y0, 0.18))
    # Un portón corrido, vencido hacia adelante.
    s.push(-4.6, 0.1, -DEEP - 0.5, 0.05, -0.10)
    s.box((0, 2.25, 0), (3.4, 4.5, 0.08), "corrugated_grey", (0.62, 0.68, 0.58), BOTH, step=1.7)
    for y in (0.3, 2.2, 4.2):
        s.box((0, y, -0.06), (3.4, 0.14, 0.05), "metal_rust", None, BOTH, step=9)
    s.pop()
    s.solid((-4.6, 2.3, -DEEP - 0.65), (3.4, 4.5, 0.5))
    s.push(1.2, 0.12, -0.6, 0.12)
    helicopter(s)
    s.spot((0.0, 0.80, 1.08), 0.0, 1)
    s.pop()
    # La cola, sobre caballetes; el motor, en su cuna; andamio y tambores.
    s.tube((-4.3, 1.25, -3.6), (-4.3, 1.45, 2.2), 0.46, 0.22, sides=12, mat="metal_painted", tint=OLIVE)
    s.box((-4.3, 2.1, 2.5), (0.09, 1.7, 0.9), "metal_painted", OLIVE, BOTH, step=9)
    s.box((-4.3, 1.45, 1.6), (1.7, 0.06, 0.5), "metal_painted", OLIVE, BOTH, step=9)
    s.tube((-4.18, 2.4, 2.55), (-4.05, 2.4, 2.55), 0.1, sides=8, mat="metal_rust")
    bar(s, (-4.05, 1.6, 2.55), (-4.05, 3.2, 2.55), 0.14, 0.04, "metal_painted", (0.35, 0.35, 0.33))
    for z in (-2.6, 0.9):
        for x in (-4.75, -3.85):
            bar(s, (x, 0.1, z), (-4.3, 0.95, z), 0.09)
        bar(s, (-4.8, 0.9, z), (-3.8, 0.9, z), 0.12)
    s.solid((-4.3, 1.0, -0.6), (1.0, 1.9, 6.4))
    s.box((4.6, 0.55, 3.6), (1.1, 0.7, 1.7), "metal_rust", (0.62, 0.6, 0.58), BOTH, True, 9)
    s.tube((4.6, 1.1, 2.9), (4.6, 1.1, 4.2), 0.34, sides=10, mat="metal_rust", tint=(0.75, 0.72, 0.68))
    for i in range(5):
        s.tube((4.3 + 0.15 * i, 1.35, 3.2 + 0.2 * (i % 3)), (4.3 + 0.15 * i, 1.6, 3.2 + 0.2 * (i % 3)), 0.04, sides=6, mat="metal_rust", lods=NEAR)
    s.solid((4.6, 1.15, 3.55), (0.8, 0.7, 1.4))
    s.box((5.2, 0.95, -1.0), (0.8, 0.08, 3.0), "planks_weathered", (0.6, 0.56, 0.48), BOTH, step=9)
    for z in (-2.3, 0.3):
        s.box((5.2, 0.5, z), (0.7, 0.8, 0.1), "metal_painted", OLIVE, BOTH, step=9)
    s.solid((5.2, 0.55, -1.0), (0.8, 0.9, 3.0))
    for i in range(7):
        s.box((5.2 + R.uniform(-0.2, 0.2), 1.05, -2.2 + i * 0.4), (R.uniform(0.1, 0.3), R.uniform(0.08, 0.2), R.uniform(0.1, 0.3)), R.choice(["metal_rust", "metal_painted"]), s.tint(0.3, 0.6), NEAR, step=9)
    for x, z in ((-5.4, 4.9), (-4.7, 5.3), (-5.3, 5.6)):
        s.drum(x, z, 0.12, mat="metal_painted", tint=(0.40, 0.45, 0.32))
    s.lantern(2.6, 4.3, -3.6, reach=18.0)
    s.pop()

    # --- Helipuerto delante del hangar -------------------------------------------------------------------------------------------------------------
    s.chunk("c22")
    s.push(28.5, 0, -34.5, 0.57)
    for i in range(3):
        for k in range(3):
            s.box((-4.1 + i * 4.1, 0.0, -4.1 + k * 4.1), (4.06, 0.24 + R.uniform(-0.02, 0.02), 4.06), "concrete_worn", s.tint(0.07, 0.78), BOTH, step=4.1, skip=("-y",))
    s.solid((0, 0.0, 0), (12.3, 0.24, 12.3))
    for c, size in (((-1.5, 0.137, 0), (0.55, 0.012, 5.0)), ((1.5, 0.137, 0), (0.55, 0.012, 5.0)), ((0, 0.137, 0), (2.4, 0.012, 0.55))):
        s.box(c, size, "whitewash", (0.9, 0.9, 0.86), BOTH, step=9)
    for i in range(24):
        a0, a1 = 2 * math.pi * i / 24, 2 * math.pi * (i + 1) / 24
        if i % 6 == 5:
            continue
        q = [pt(a0, 4.9, 0.141), pt(a1, 4.9, 0.141), pt(a1, 5.3, 0.141), pt(a0, 5.3, 0.141)]
        s.poly(q, (0, 1, 0), [(p.x * UV, p.z * UV) for p in q], "whitewash", (0.88, 0.80, 0.42))
    for x in (-5.8, 5.8):
        for z in (-5.8, 5.8):
            s.tube((x, 0.12, z), (x, 0.3, z), 0.11, 0.08, sides=8, mat="metal_rust")
    s.tube((7.4, -0.2, 4.6), (7.4, 5.4, 4.6), 0.06, 0.04, sides=6, mat="metal_painted", tint=(0.8, 0.76, 0.7))
    s.solid((7.4, 2.6, 4.6), (0.14, 5.4, 0.14))
    prev = Vector((7.4, 5.2, 4.6))
    for k in range(4):
        nxt = prev + Vector((0.5, -0.12 - 0.09 * k, 0.12))
        s.tube(prev, nxt, 0.24 - 0.04 * k, 0.20 - 0.04 * k, sides=8, mat="canvas_worn", tint=(0.85, 0.34, 0.16) if k % 2 == 0 else (0.9, 0.88, 0.82), caps=k == 3)
        prev = nxt
    s.pop()
    s.push(20.5, 0, -43.6, 1.25)
    army_truck(s)
    s.pop()
    for x, z, lying in ((36.6, -31.0, None), (37.3, -30.6, None), (36.9, -30.1, None), (35.8, -29.7, 0.7)):
        s.drum(x, z, lying=lying, mat="metal_painted", tint=(0.40, 0.45, 0.32))

    # --- Barraca: cuchetas, armarios y, detrás de la pared rota, el cuarto del oficial ---------------------------------------------------------------
    s.chunk("c23")
    s.push(-41.0, 0, -12.0, -2.03)
    BX, BZ, E, RG = 6.6, 3.0, 2.75, 4.2
    BR_, IN = (0.74, 0.72, 0.62), (0.82, 0.82, 0.74)
    s.box((0, 0.02, 0), (2 * BX + 0.4, 0.26, 2 * BZ + 0.4), "concrete_worn", (0.7, 0.7, 0.67), BOTH, step=2.4, skip=("-y",))
    s.solid((0, 0.02, 0), (2 * BX + 0.4, 0.26, 2 * BZ + 0.4))
    F = 0.15
    front = [(1.4, F, 2.5, F + 2.15), (3.4, 1.15, 5.0, 2.15), (6.2, 1.15, 7.8, 2.15), (10.6, 1.15, 12.0, 2.15)]
    rear_ = [(1.6, 1.15, 3.2, 2.15), (4.6, 1.15, 6.2, 2.15), (7.4, F, 8.4, F + 2.1)]
    masonry(s, (-BX, -BZ), (BX, -BZ), F, E, front, 0.26, "plaster_damp", BR_)
    masonry(s, (-BX, BZ), (BX, BZ), F, E, rear_, 0.26, "plaster_damp", BR_)
    for x in (-BX, BX):
        masonry(s, (x, -BZ), (x, BZ), F, E, [(2.3, 1.15, 3.7, 2.15)] if x < 0 else [], 0.26, "plaster_damp", BR_)
        for way in (1, -1):
            q = [(x + 0.12 * way, E, -BZ), (x + 0.12 * way, E, BZ), (x + 0.12 * way, RG, 0)]
            s.poly(q, (way, 0, 0), [(p[2] * UV, p[1] * UV) for p in q], "planks_weathered", (0.66, 0.62, 0.52))
        for k in range(3):
            y0_g, y1_g = lerp(E, RG, k / 3), lerp(E, RG, (k + 1) / 3)
            w_g = 2 * BZ * (1 - (k + 0.5) / 3)
            s.solid((x, (y0_g + y1_g) / 2, 0), (0.26, y1_g - y0_g, w_g))
        s.window((x, -BZ + 2.3), (x, -BZ + 3.7), 1.15, 2.15, 2, 1, 0.6) if x < 0 else None
    for h in front[1:]:
        s.window((-BX + h[0], -BZ), (-BX + h[2], -BZ), h[1], h[3], 2, 1, 0.55)
    for h in rear_[:2]:
        s.window((-BX + h[0], BZ), (-BX + h[2], BZ), h[1], h[3], 2, 1, 0.55)
    tin_roof(s, (-BX - 0.5, RG + 0.06, 0), (2 * BX + 1.0, 0, 0), (0, -(RG - E) * 1.13, -BZ * 1.13), missing=0.10, base=0.85)
    tin_roof(s, (-BX - 0.5, RG + 0.06, 0), (2 * BX + 1.0, 0, 0), (0, -(RG - E) * 1.13, BZ * 1.13), missing=0.0, base=0.85)
    for x in (-4.4, -2.2, 0.0, 2.2, 4.4):
        bar(s, (x, E, -BZ), (x, E, BZ), 0.1, 0.16, "timber_dark")
        bar(s, (x, E, 0), (x, RG - 0.05, 0), 0.1, None, "timber_dark")
    # Tabique con un boquete a mazazos: el cuarto del oficial no tiene otra entrada.
    masonry(s, (2.6, -BZ + 0.13), (2.6, BZ - 0.13), F, E, [(3.3, F + 0.25, 4.6, F + 2.3)], 0.16, "plaster_damp", IN)
    for y, z, w in ((0.5, 0.62, 0.5), (0.35, 1.5, 0.4), (0.33, 0.9, 0.3)):
        s.box((2.2 + w * 0.4, y - 0.1, z - 0.3), (w, 0.2, 0.26), "brick_red", s.tint(0.1, 0.8), NEAR, step=9)

    def bunk(x, z, yaw):
        s.push(x, F, z, yaw)
        for y in (0.42, 1.38):
            s.box((0, y, 0), (0.85, 0.05, 1.95), "metal_rust", IRONISH, BOTH, step=9)
            s.box((R.uniform(-0.05, 0.05), y + 0.09, 0), (0.8, 0.13, 1.88), "canvas_worn", [c * R.uniform(0.8, 1.05) for c in (0.62, 0.60, 0.5)], BOTH, step=9)
        for px in (-0.41, 0.41):
            for pz in (-0.96, 0.96):
                s.box((px, 0.85, pz), (0.05, 1.7, 0.05), "metal_rust", IRONISH, NEAR, step=9)
        s.solid((0, 0.29, 0), (0.85, 0.58, 1.95))
        s.solid((0, 0.965, 0), (0.85, 0.77, 1.95), open=True)
        s.solid((0, 1.455, 0), (0.85, 0.21, 1.95))
        s.pop()
    IRONISH = (0.5, 0.48, 0.45)
    for x in (-3.9, -2.2, -0.5):
        bunk(x, 1.9, 0.0)
    for x in (-0.6, 1.6):
        bunk(x, -1.9, 0.0)
    for i, x in enumerate((-6.2, -5.7, -5.2)):
        s.box((x, F + 0.95, 2.55), (0.47, 1.9, 0.5), "metal_painted", [c * R.uniform(0.9, 1.1) for c in OLIVE], BOTH, True, 9)
        if i != 1:
            s.box((x, F + 1.5, 2.29), (0.28, 0.04, 0.02), "metal_rust", None, NEAR, step=9)
    s.tube((-5.6, F, -0.2), (-5.6, F + 0.9, -0.2), 0.3, 0.26, sides=12, mat="metal_rust", tint=(0.5, 0.46, 0.44))
    s.tube((-5.6, F + 0.9, -0.2), (-5.6, RG + 0.9, -0.2), 0.07, sides=6, mat="metal_rust", caps=False)
    s.solid((-5.6, F + 0.45, -0.2), (0.55, 0.9, 0.55))
    s.box((5.3, F + 0.4, -1.9), (1.6, 0.8, 0.8), "metal_painted", OLIVE, BOTH, True, 9)
    s.box((5.3, F + 0.83, -1.9), (0.5, 0.03, 0.36), "plaster_damp", (0.95, 0.92, 0.8), NEAR, step=9)
    s.box((3.1, F + 0.95, -2.5), (0.9, 1.9, 0.6), "timber_dark", (0.6, 0.55, 0.5), BOTH, True, 9)
    s.spot((5.6, F, 1.9), math.pi / 2, 1)
    s.lantern(-1.4, 2.35, 0.0, reach=12.0)
    s.pop()
    sandbags(s, -35.6, -13.2, 1.1, 2.4, 4)

    # --- Polvorín tapado de tierra: se sube la rampa, se entra por la casamata y adentro se baja ------------------------------------------------------
    s.chunk("c24")
    MOUND = (-31.0, 0.0, 33.0, -0.756)
    s.push(*MOUND)
    W, Z0, Z1, T, CEI, SILL = 3.0, -1.6, 3.8, 0.3, 2.75, 1.75
    grey = (0.78, 0.78, 0.75)
    slab(s, (0, 0.0, 1.0), (6.6, 0.2, 6.2), "concrete_worn", (0.62, 0.62, 0.6))
    F = 0.1
    for a, b, holes in (((-W, Z1), (W, Z1), ()), ((-W, Z0), (-W, Z1), ()), ((W, Z0), (W, Z1), ()), ((-W, Z0), (W, Z0), [(1.9, F, 4.1, 2.75)])):
        masonry(s, a, b, F, CEI, holes, T, "concrete_worn", grey, 1.8)
    s.box((0, CEI + 0.2, (Z0 + Z1) / 2), (2 * W + T, 0.4, Z1 - Z0 + T), "concrete_worn", (0.7, 0.7, 0.68), BOTH, step=2)
    s.solid((0, CEI + 0.2, (Z0 + Z1) / 2), (2 * W + T, 0.4, Z1 - Z0 + T))
    # Casamata: el hueco de la escalera, con su puerta arriba.
    for e in (-1, 1):
        masonry(s, (e * 1.25, -4.9), (e * 1.25, Z0), -0.2, 4.15, (), T, "concrete_worn", grey, 1.8)
    s.box((0, 4.3, -3.3), (3.3, 0.32, 3.9), "concrete_mossy", (0.86, 0.86, 0.83), BOTH, True, 1.6)
    s.box((0, 3.45, Z0), (2.3, 1.45, T), "concrete_worn", grey, BOTH, True, 9)
    s.box((0, 4.0, -4.9), (2.3, 0.3, T), "concrete_worn", grey, BOTH, True, 9)
    slab(s, (0, SILL - 0.6, -4.75), (2.3, 1.2, 0.7), "concrete_worn", (0.7, 0.7, 0.67))
    flight(s, (0, F, -2.1), (0, SILL, -4.4), 2.1, (0, 0), "concrete_worn", (0.68, 0.68, 0.66), True)
    s.push(1.08, SILL, -5.05, math.radians(105))
    s.box((0.95, 1.05, 0), (1.9, 2.08, 0.08), "metal_rust", (0.85, 0.72, 0.62), BOTH, step=1.0)
    s.solid((0.95, 1.05, 0), (1.9, 2.08, 0.1))
    s.pop()
    # Rampa de losas entre dos muros que bajan.
    RA = 10.4
    s.hexa([(-1.15, -0.3, -RA), (1.15, -0.3, -RA), (1.15, -0.3, -5.05), (-1.15, -0.3, -5.05)], [(-1.15, 0.02, -RA), (1.15, 0.02, -RA), (1.15, SILL, -5.05), (-1.15, SILL, -5.05)], "concrete_worn", (0.7, 0.7, 0.67), 1.4, 0.02)
    for i in range(6):
        s.solid((0, SILL * (i + 0.5) / 6 - 0.4, -RA + (RA - 5.05) * (i + 0.5) / 6), (2.3, 0.8, (RA - 5.05) / 6 + 0.02))
    for e in (-1, 1):
        z0, z1 = -4.9, -RA + 1.0
        s.hexa([(e * 1.1, -0.3, z1), (e * 1.4, -0.3, z1), (e * 1.4, -0.3, z0), (e * 1.1, -0.3, z0)], [(e * 1.1, 0.75, z1), (e * 1.4, 0.75, z1), (e * 1.4, 3.7, z0), (e * 1.1, 3.7, z0)], "concrete_worn", s.tint(0.04, 0.88), 1.2, 0.04)
        for i in range(5):
            t = (i + 0.5) / 5
            s.solid((e * 1.25, (0.75 + 2.95 * t) / 2, z1 + (z0 - z1) * t), (0.32, 0.75 + 2.95 * t, (z0 - z1) / 5 + 0.02))
    # El lomo de tierra: baja del techo hasta el suelo, y deja libre la rampa.
    TOPY, RUN = 3.75, 3.5
    core = lambda x, z: math.hypot(max(0.0, abs(x) - 3.2), max(0.0, z - 3.6, -1.9 - z - 0.55 * max(0.0, 1.5 - max(0.0, abs(x) - 1.4))))

    def earth(x, z):
        t = core(x, z) / RUN
        if t >= 1:
            return 0.0
        y = TOPY * (1 - t * t * (3 - 2 * t)) if t > 0 else TOPY
        return y + 0.12 * noise.noise((x * 0.6, z * 0.6, 2.0)) * min(1.0, 3 * (1 - t))
    for lod, cell in ((0, 0.85), (1, 1.9)):
        xs, zs = spread([-7.2, -1.42, 1.42, 7.2], cell), spread([-6.2, -1.7, 7.4], cell)

        def tint(u, v, p):
            k = 0.82 + 0.2 * noise.noise((p.x * 0.4, p.z * 0.4, 7)) + 0.1 * noise.noise((p.x * 1.3, p.z * 1.3, 1))
            return (0.84 * k, 0.88 * k, 0.68 * k)
        surf(s, lambda u, v: (u, earth(u, v) - (0.08 if earth(u, v) < 0.05 else 0), v), xs, zs, GROUND, tint, (lod,), lambda u, v, p: (p.x * 0.42, p.z * 0.42),
             lambda u, v: not (abs(u) < 1.42 and v < -1.7) and max(earth(u - 0.45, v - 0.45), earth(u + 0.45, v + 0.45), earth(u - 0.45, v + 0.45), earth(u + 0.45, v - 0.45)) > 0.02, True)
    # Choque del lomo: anillos de escalones por fuera de las paredes.
    LV = 11
    for k in range(LV):
        y = TOPY * (k + 0.5) / LV
        lo_, hi_ = 0.0, 1.0
        for _ in range(20):
            m = (lo_ + hi_) / 2
            lo_, hi_ = (m, hi_) if 1 - m * m * (3 - 2 * m) > (k + 0.5) / LV else (lo_, m)
        out = RUN * lo_
        x1, zb, zf = 3.2 + out * 0.93, 3.6 + out * 0.93, -1.9 - out * 0.93
        for e in (-1, 1):
            s.solid((e * (3.15 + x1) / 2, y / 2, (zb + zf) / 2), (x1 - 3.15, y, (zb - zf) - out * 0.35))
            s.solid((e * (1.42 + 3.3) / 2, y / 2, (zf + Z0 - 0.1) / 2), (3.3 - 1.42, y, Z0 - 0.1 - zf))
        s.solid((0, y / 2, (3.95 + zb) / 2), (6.4 + out * 1.2, y, zb - 3.95))
    s.solid((0, TOPY - 0.3, 1.0), (6.6, 0.6, 5.8))
    for x in (-1.8, 1.6):
        s.tube((x, 3.5, 2.4), (x, 4.6, 2.4), 0.12, sides=8, mat="metal_rust")
        s.tube((x, 4.6, 2.4), (x, 4.75, 2.4), 0.24, 0.05, sides=8, mat="metal_rust")
    # Adentro: estantes con proyectiles, cajones y, al fondo, lo que vinieron a buscar.
    for e in (-1, 1):
        for y in (0.35, 1.0, 1.65):
            s.box((e * 2.6, F + y, 0.9), (0.6, 0.06, 3.2), "metal_rust", None, BOTH, step=9)
            for i in range(7):
                if R.random() < 0.35:
                    continue
                z = -0.45 + i * 0.44
                s.tube((e * 2.6, F + y + 0.03, z), (e * 2.6, F + y + 0.34, z), 0.075, sides=8, mat="metal_painted", tint=SHELLS, caps=False, lods=NEAR)
                s.tube((e * 2.6, F + y + 0.34, z), (e * 2.6, F + y + 0.52, z), 0.075, 0.015, sides=8, mat="metal_rust", tint=(0.8, 0.6, 0.3), caps=False, lods=NEAR)
        for z in (-0.65, 0.9, 2.45):
            s.box((e * 2.6, F + 0.95, z), (0.6, 1.9, 0.06), "metal_rust", None, NEAR, step=9)
        s.solid((e * 2.6, F + 0.95, 0.9), (0.62, 1.9, 3.2))
    crate(-1.7, F, 3.25, (1.1, 0.6, 0.7), 0.05, tint=(0.6, 0.62, 0.46))
    crate(-1.65, F + 0.61, 3.25, (0.9, 0.45, 0.6), -0.1, tint=(0.6, 0.62, 0.46))
    s.spot((0.9, F, 3.1), 0.0, 2)
    s.lantern(0.0, 2.2, 0.9, reach=10.0)
    s.lantern(0.75, SILL + 1.85, -5.35, arm=(0.0, 0.3), reach=13.0)
    s.pop()

    # --- Generadores bajo techo y tanque de combustible -----------------------------------------------------------------------------------------------
    s.chunk("c25")
    s.push(-29.5, 0, -29.5, -0.8)
    s.box((0, 0.0, 0), (7.4, 0.24, 4.6), "concrete_worn", (0.72, 0.72, 0.7), BOTH, step=2.4, skip=("-y",))
    s.solid((0, 0.0, 0), (7.4, 0.24, 4.6))
    for x in (-3.4, 0, 3.4):
        for z in (-2.0, 2.0):
            leg(s, x, z, 0.1, 3.1 if z < 0 else 2.7, 0.13, foot=False)
    s.sheet_wall((-3.5, 2.1), (3.5, 2.1), 0.12, 2.8, out=-1, rust=0.5, missing=0.06)
    s.sheet_wall((3.5, -2.1), (3.5, 2.1), 0.12, 2.8, out=1, rust=0.5, top=lambda t: 3.2 - 0.4 * t)
    tin_roof(s, (-4.0, 3.3, -2.7), (8.0, 0, 0), (0, -0.5, 5.3), missing=0.06, base=0.88)
    for x in (-1.9, 1.4):
        s.box((x, 0.75, 0.3), (2.2, 1.1, 1.0), "metal_painted", OLIVE, BOTH, True, 1.2)
        s.box((x, 0.2, 0.3), (2.5, 0.2, 1.1), "metal_rust", None, BOTH, step=9)
        s.box((x + 0.9, 1.45, 0.3), (0.5, 0.35, 0.6), "metal_painted", (0.5, 0.5, 0.45), BOTH, step=9)
        for i in range(5):
            s.box((x - 0.4, 0.45 + i * 0.14, -0.21), (1.1, 0.05, 0.03), "metal_rust", (0.4, 0.38, 0.36), NEAR, step=9)
        s.tube((x - 0.6, 1.3, 0.5), (x - 0.6, 3.7, 0.5), 0.07, sides=8, mat="metal_rust")
    s.pop()
    s.push(-24.0, 0, -31.8, -0.8)
    s.tube((-2.0, 1.5, 0), (2.0, 1.5, 0), 0.95, sides=18, mat="metal_painted", tint=(0.55, 0.58, 0.48), rows=2)
    for x in (-1.3, 1.3):
        s.box((x, 0.35, 0), (0.3, 1.1, 1.7), "concrete_worn", None, BOTH, step=9)
    s.tube((0, 2.4, 0), (0, 2.6, 0), 0.28, sides=10, mat="metal_rust")
    s.solid((0, 1.25, 0), (4.0, 2.4, 1.7))
    s.pop()
    s.cable((-27.0, 2.6, -31.5), (-13.5, 2.9, -31.0), 0.7, 0.03, 8, lods=BOTH)

    # --- La entrada: dos garitas, barrera levantada, bloques de hormigón en zigzag y parapetos ----------------------------------------------------------
    s.chunk("c26")
    for x, z, yaw in ((6.4, -51.5, math.pi / 2 + 0.2), (-10.6, -51.0, -math.pi / 2 - 0.2)):
        s.push(x, 0, z, yaw)
        booth(s)
        s.pop()
    s.tube((4.6, 0.0, -50.0), (4.6, 1.1, -50.0), 0.12, sides=8, mat="metal_painted", tint=(0.7, 0.68, 0.6))
    s.solid((4.6, 0.55, -50.0), (0.3, 1.1, 0.3))
    a, b = Vector((5.4, 0.75, -50.0)), Vector((-0.6, 5.6, -50.0))
    for i in range(8):
        bar(s, a.lerp(b, i / 8), a.lerp(b, (i + 1) / 8), 0.1, 0.13, "metal_painted", (0.78, 0.22, 0.15) if i % 2 else (0.86, 0.84, 0.78))
    for x, z, yaw in ((3.4, -55.0, 0.1), (-4.8, -54.0, -0.12), (-5.0, -48.0, 0.2), (15.8, -47.6, 0.5)):
        s.push(x, 0, z, yaw)
        ring4 = lambda w, y: [(-1.25, y, -w), (1.25, y, -w), (1.25, y, w), (-1.25, y, w)]
        s.hexa(ring4(0.36, -0.1), ring4(0.13, 0.92), "concrete_worn", s.tint(0.05, 0.85), 1.2, 0.04)
        s.solid((0, 0.42, 0), (2.5, 1.0, 0.5))
        s.pop()
    sandbags(s, -13.4, -46.4, 1.0, 2.6, 5)
    sandbags(s, 9.6, -48.0, 1.75, 2.6, 5)

    # --- Antenas chicas sobre trípodes, del lado de atrás -----------------------------------------------------------------------------------------------
    for x, z, a, r in ((41.0, 21.0, 0.6, 1.3), (45.0, 17.0, 1.0, 1.1), (-44.0, 25.0, -0.7, 1.4)):
        y = height(x, z)
        s.push(x, y, z, a)
        for q in range(3):
            t = 2 * math.pi * q / 3
            bar(s, (math.cos(t) * 0.9, -0.1, math.sin(t) * 0.9), (0, 1.6, 0), 0.08)
        s.tube((0, 1.4, 0), (0, 2.1, 0), 0.09, sides=6, mat="metal_rust")
        for flip in (False, True):
            surf(s, lambda u, v: (math.cos(u) * v * r, 2.1 + math.sin(u) * v * r + 0.35 * v * v, -0.2 - 0.45 * v * v), [2 * math.pi * i / 12 for i in range(13)], [0.02, 0.55, 1], "metal_painted",
                 (0.76, 0.73, 0.68) if flip else (0.55, 0.5, 0.45), BOTH, lambda u, v, p: (p.x * UV, p.y * UV), flip=flip)
        bar(s, (0, 2.0, -0.2), (0, 2.5, -1.1), 0.05)
        s.solid((0, 0.8, 0), (1.1, 1.6, 1.1), open=True)
        s.solid((0, 2.45, -0.42), (r * 1.75, r * 1.75, 0.45))
        s.pop()
    spool(s, 38.6, -5.2, 0.0, 0.8, 0.8)
    pallet(47.5, -8.8, 3, 0.4, 0.0)
    crate(-31.8, 0.0, 8.6, (1.1, 0.7, 0.8), 0.4, tint=(0.6, 0.62, 0.46))
    crate(-32.9, 0.0, 7.6, (0.9, 0.5, 0.7), 1.0, tint=(0.6, 0.62, 0.46))

# ==================================================================================================================================
# Hitos de silueta 2B: segundo radomo, torre de antenas alta, torre de control con mástil y panel, y plato parabólico al oeste.

with s.aside(93):
    s.chunk("c30")
    RX2, RZ2, RY2, BR2, CY2 = 24.0, 41.0, 6.4, 7.8, 10.4
    s.push(RX2, 0, RZ2)
    s.tube((0, -0.5, 0), (0, RY2 - 0.55, 0), 6.8, sides=32, mat="concrete_worn", tint=(0.82, 0.8, 0.76), caps=False, rows=3)
    s.tube((0, RY2 - 0.6, 0), (0, RY2, 0), 6.95, 6.95, sides=32, mat="concrete_mossy", tint=(0.86, 0.86, 0.82), caps=True, rows=1)
    for i in range(12):
        a = 2 * math.pi * i / 12
        s.tube((math.cos(a) * 6.86, -0.35, math.sin(a) * 6.86), (math.cos(a) * 6.86, RY2 - 0.7, math.sin(a) * 6.86), 0.09, sides=6, mat="concrete_mossy", tint=(0.74, 0.73, 0.69), caps=False, lods=NEAR)
    N2 = 16
    phi0 = math.asin((RY2 - CY2) / BR2)
    lats = [phi0 + (math.pi / 2 - phi0) * k / 8 for k in range(9)]
    ball = lambda a, f: Vector((math.cos(a) * math.cos(f) * (BR2 + 0.04), CY2 + math.sin(f) * (BR2 + 0.04), math.sin(a) * math.cos(f) * (BR2 + 0.04)))
    for i in range(N2):
        a0, a1 = 2 * math.pi * i / N2, 2 * math.pi * (i + 1) / N2
        for k, (f0, f1) in enumerate(zip(lats, lats[1:])):
            q = [ball(a0, f0), ball(a1, f0), ball(a1, f1), ball(a0, f1)]
            mid = sum(q, Vector()) / 4 - Vector((0, CY2, 0))
            n = mid.normalized()
            shade = 0.94 + 0.06 * ((i * 5 + k * 3) % 7) / 6.0
            whole = (i + k) % 6 == 0
            front = (0.93 * shade, 0.91 * shade, 0.86 * shade) if not whole else (0.86 * shade, 0.85 * shade, 0.80 * shade)
            back = [c * 0.66 for c in front]
            for way, col in ((1, front), (-1, back)):
                s.poly([p + n * (0.015 * way) for p in q], n * way, [(0.05 + i * 0.4, 0.4 + k * 0.3), (0.05 + (i + 1) * 0.4, 0.4 + k * 0.3), (0.05 + (i + 1) * 0.4, 0.4 + (k + 1) * 0.3), (0.05 + i * 0.4, 0.4 + (k + 1) * 0.3)], "metal_painted", col, BOTH)
        a = 2 * math.pi * i / N2
        for k in range(8):
            s.tube(ball(a, lats[k]), ball(a, lats[k + 1]), 0.085, sides=5, mat="metal_rust", tint=(0.78, 0.74, 0.68), caps=False, lods=BOTH if i % 2 == 0 else NEAR)
    for k in (2, 4, 6):
        yk = CY2 + math.sin(lats[k]) * BR2
        rk = math.cos(lats[k]) * (BR2 + 0.09)
        s.tube((0, yk - 0.07, 0), (0, yk + 0.07, 0), rk, sides=32, mat="metal_painted", tint=(0.58, 0.54, 0.47), caps=False, rows=1)
    topY = CY2 + BR2
    s.tube((0, topY - 0.35, 0), (0, topY + 0.45, 0), 1.5, 0.62, sides=20, mat="metal_rust", tint=(0.72, 0.64, 0.57), rows=1)
    s.tube((0, topY + 0.4, 0), (0, topY + 4.9, 0), 0.22, 0.08, sides=8, mat="metal_painted", tint=(0.82, 0.35, 0.25), rows=2)
    for y in (topY + 2.1, topY + 3.4):
        s.tube((-1.1, y, 0), (1.1, y, 0), 0.055, sides=5, mat="metal_rust", tint=(0.7, 0.62, 0.55), caps=False, lods=NEAR)
        s.tube((0, y, -1.1), (0, y, 1.1), 0.045, sides=5, mat="metal_rust", tint=(0.7, 0.62, 0.55), caps=False, lods=NEAR)
    s.tube((0, topY + 4.8, 0), (0, topY + 5.15, 0), 0.16, 0.07, sides=8, mat="lamp_glow", tint=(1, 0.33, 0.2))
    s.solid((0, 9.1, 0), (13.2, 18.2, 13.2))
    s.solid((0, 20.85, 0), (0.9, 5.1, 0.9))
    s.pop()

with s.aside(94):
    s.chunk("c27")
    MX2, MZ2 = 36.0, 26.0
    MY2 = height(MX2, MZ2)
    s.push(MX2, MY2, MZ2, 0.35)
    s.block((0, 0.25, 0), (2.8, 0.7, 2.8), "concrete_worn", (0.8, 0.8, 0.76), 0.8, 0.06, solid=True)
    s.lattice((0, 0.45, 0), 25.5, 2.0, 0.55, 13, 0.075, 4, "metal_rust", (0.84, 0.77, 0.72))
    s.solid((0, 2.75, 0), (2.3, 3.5, 2.3), open=True)
    for hy, ang, rad in ((11.4, 0.1, 2.0), (17.4, 2.5, 2.35), (22.6, 4.3, 1.6)):
        d = Vector((math.cos(ang), 0, math.sin(ang)))
        c = Vector((0, hy, 0)) + d * 0.85
        s.tube(c, c + d * 0.85 + Vector((0, 0.18, 0)), 0.1, rad, sides=20, mat="metal_painted", tint=(0.86, 0.84, 0.78), caps=True, rows=2)
        bar(s, (0, hy, 0), c, 0.12, 0.14, "metal_rust", s.tint(0.06, 0.9))
        s.tube(c + d * 0.85 + Vector((0, 0.18, 0)), c + d * 1.55 + Vector((0, 0.42, 0)), 0.04, sides=6, mat="metal_rust", caps=False, lods=NEAR)
    s.tube((0, 25.4, 0), (0, 28.6, 0), 0.06, 0.025, sides=6, mat="metal_rust", caps=False)
    for y in (26.4, 27.4):
        s.beam((-0.8, y, 0), (0.8, y, 0), 0.04, 0.04, "metal_rust", lods=NEAR)
        s.beam((0, y, -0.8), (0, y, 0.8), 0.04, 0.04, "metal_rust", lods=NEAR)
    s.tube((0, 28.4, 0), (0, 28.8, 0), 0.16, 0.07, sides=8, mat="lamp_glow", tint=(1, 0.33, 0.2))
    s.pop()

with s.aside(95):
    s.chunk("c28")
    s.push(*TOWER)
    TMX, TMZ = -1.2, 0.0
    TB, TT = 15.12, 26.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            bar(s, (TMX + sx * 0.42, TB, TMZ + sz * 0.42), (TMX + sx * 0.15, TT, TMZ + sz * 0.15), 0.11, 0.13, "metal_rust", s.tint(0.06, 0.86))
    for y in (16.8, 19.0, 21.4, 23.6, 25.2):
        w = 0.42 + (0.15 - 0.42) * (y - TB) / (TT - TB)
        pts = [Vector((TMX - w, y, TMZ - w)), Vector((TMX + w, y, TMZ - w)), Vector((TMX + w, y, TMZ + w)), Vector((TMX - w, y, TMZ + w))]
        for i in range(4):
            a, b = pts[i], pts[(i + 1) % 4]
            bar(s, a, b, 0.07, 0.08, "metal_painted", (0.74, 0.24, 0.17) if y in (19.0, 23.6) else (0.84, 0.8, 0.72), lods=NEAR)
            if y < 25.0:
                y2 = y + 1.6
                w2 = 0.42 + (0.15 - 0.42) * (y2 - TB) / (TT - TB)
                p2 = [Vector((TMX - w2, y2, TMZ - w2)), Vector((TMX + w2, y2, TMZ - w2)), Vector((TMX + w2, y2, TMZ + w2)), Vector((TMX - w2, y2, TMZ + w2))]
                bar(s, a, p2[(i + 2) % 4] if i % 2 else p2[(i + 1) % 4], 0.035, 0.045, "metal_rust", (0.7, 0.58, 0.5), lods=NEAR)
    # panel horizontal de radar en lo alto
    s.box((TMX, 22.55, TMZ), (4.7, 1.05, 0.18), "metal_painted", (0.84, 0.82, 0.74), BOTH, step=1.5)
    s.box((TMX, 22.55, TMZ + 0.11), (4.8, 1.15, 0.06), "metal_rust", (0.66, 0.55, 0.48), BOTH, step=3)
    for yy in (23.02, 22.08):
        s.box((TMX, yy, TMZ), (4.75, 0.11, 0.22), "metal_painted", (0.74, 0.24, 0.17), BOTH, step=3)
    # plato de 3,8 m en la torre
    dc = Vector((TMX, 18.9, TMZ)) + Vector((-0.55, 0, 0))
    dd = Vector((-0.78, 0.28, 0.42)).normalized()
    s.tube(dc, dc + dd * 0.8, 0.08, 1.9, sides=22, mat="metal_painted", tint=(0.86, 0.84, 0.78), caps=True, rows=2)
    bar(s, (TMX, 18.9, TMZ), dc, 0.14, 0.16, "metal_rust", s.tint(0.06, 0.9))
    s.tube(dc + dd * 0.8, dc + dd * 1.55, 0.035, sides=6, mat="metal_rust", caps=False, lods=NEAR)
    # remate y baliza
    s.tube((TMX, TT, TMZ), (TMX, TT + 2.6, TMZ), 0.07, 0.03, sides=6, mat="metal_rust", caps=False)
    for y in (TT + 1.1, TT + 2.0):
        s.beam((TMX - 0.55, y, TMZ), (TMX + 0.55, y, TMZ), 0.04, 0.04, "metal_rust", lods=NEAR)
    s.tube((TMX, TT + 2.4, TMZ), (TMX, TT + 2.75, TMZ), 0.16, 0.07, sides=8, mat="lamp_glow", tint=(1, 0.33, 0.2))
    s.solid((TMX, 18.575, TMZ), (0.45, 6.75, 0.45))
    s.solid((TMX, 22.55, TMZ), (4.76, 1.1, 0.28))
    s.solid((TMX, 24.575, TMZ), (0.36, 2.85, 0.36))
    s.solid((TMX, TT + 1.3, TMZ), (0.18, 2.5, 0.18))
    s.pop()

with s.aside(96):
    s.chunk("c29")
    s.push(-43.0, 0, 5.0)
    RAD, FOC = 3.6, 3.4
    s.tube((0, -0.4, 0), (0, 0.9, 0), 3.65, 3.6, sides=28, mat="concrete_worn", tint=(0.8, 0.79, 0.75), rows=1)
    s.tube((0, 0.85, 0), (0, 1.05, 0), 3.75, sides=28, mat="concrete_mossy", tint=(0.86, 0.85, 0.81), rows=1)
    s.tube((0, 0.95, 0), (0, 7.4, 0), 1.0, 0.78, sides=20, mat="metal_painted", tint=(0.62, 0.6, 0.54), caps=False, rows=4)
    for i in range(8):
        a = 2 * math.pi * i / 8 + 0.2
        s.tube((math.cos(a) * 1.08, 1.0, math.sin(a) * 1.08), (math.cos(a) * 0.84, 7.35, math.sin(a) * 0.84), 0.07, sides=5, mat="metal_rust", tint=(0.72, 0.6, 0.52), caps=False, lods=NEAR)
    s.tube((0, 7.2, 0), (0, 7.7, 0), 0.95, 1.15, sides=18, mat="metal_rust", tint=(0.7, 0.58, 0.5), rows=1)
    for e in (-1, 1):
        bar(s, (e * 0.85, 7.6, 0), (e * 0.62, 9.55, 0), 0.18, 0.22, "metal_painted", (0.62, 0.6, 0.54))
        bar(s, (e * 0.62, 9.55, 0), (e * 0.25, 10.0, 0), 0.16, 0.2, "metal_painted", (0.62, 0.6, 0.54))
    s.tube((-0.7, 9.55, 0), (0.7, 9.55, 0), 0.2, sides=12, mat="metal_rust")
    tilt = math.radians(-41)
    s.push(0, 9.95, 0, 0, tilt)
    ringY = RAD * RAD / (4 * FOC)
    fn = lambda u, v: (math.cos(v * 2 * math.pi) * u, u * u / (4 * FOC), math.sin(v * 2 * math.pi) * u)
    us = [0.15, 1.05, 1.95, 2.85, RAD]
    vs = [i / 28 for i in range(29)]
    tint_d = lambda u, v, p: (0.86 * (0.92 + 0.12 * math.sin(v * 13.0)), 0.83 * (0.92 + 0.12 * math.sin(v * 13.0)), 0.75 * (0.92 + 0.12 * math.sin(v * 13.0)))
    surf(s, lambda u, v: (math.cos(v * 2 * math.pi) * u * 0.985, u * u / (4 * FOC) - 0.09, math.sin(v * 2 * math.pi) * u * 0.985), us, vs, "metal_painted", (0.5, 0.47, 0.42), BOTH, lambda u, v, p: (v * 4.0, u * UV))
    surf(s, fn, us, vs, "metal_painted", tint_d, BOTH, lambda u, v, p: (v * 4.0, u * UV), flip=True)
    ring = [Vector((math.cos(2 * math.pi * i / 20) * RAD, ringY, math.sin(2 * math.pi * i / 20) * RAD)) for i in range(21)]
    for a, b in zip(ring, ring[1:]):
        s.tube(a, b, 0.11, sides=6, mat="metal_rust", tint=(0.72, 0.62, 0.55), caps=False)
    for i in range(8):
        a = 2 * math.pi * i / 8
        s.tube((0, -0.02, 0), (math.cos(a) * (RAD - 0.15), ringY - 0.1, math.sin(a) * (RAD - 0.15)), 0.045, sides=5, mat="metal_rust", tint=(0.66, 0.55, 0.47), caps=False, lods=NEAR)
    s.tube((0, -0.1, 0), (0, FOC, 0), 0.06, sides=6, mat="metal_rust", caps=False)
    s.box((0, FOC + 0.16, 0), (0.36, 0.42, 0.36), "metal_painted", (0.84, 0.82, 0.74), BOTH)
    for i in (0, 1, 2):
        a = 2 * math.pi * i / 3 + 0.4
        s.tube((math.cos(a) * (RAD - 0.2), ringY, math.sin(a) * (RAD - 0.2)), (0, FOC + 0.1, 0), 0.03, sides=5, mat="metal_rust", caps=False, lods=NEAR)
    s.pop()
    s.solid((0, 0.32, 0), (7.3, 1.45, 7.3))
    s.solid((0, 4.2, 0), (1.7, 6.3, 1.7))
    s.solid((0, 10.6, 0.6), (7.0, 2.4, 5.6))
    s.pop()

s.spot((-9.2, 0.0, -45.2), 0.4)
# El orden no cambia lo que hay en cada una: el sexto lugar sigue siendo el de la entrada.
s.spots.insert(5, s.spots.pop())

# --- Texturas propias ---------------------------------------------------------------------------------------------------
def save_image(name, rgba):
    side = rgba.shape[0]
    img = bpy.data.images.new(name, side, side, alpha=True)
    img.pixels.foreach_set(np.clip(rgba, 0, 1).astype(np.float32).ravel())
    img.filepath_raw = os.path.join(OUT, f"{name}.color.png")
    img.file_format = "PNG"
    img.save()


grain = np.random.default_rng(3)
q = np.ones((64, 64, 4))
q[..., :3] = 0.86 + 0.1 * grain.random((1, 64, 1)) + 0.04 * grain.random((64, 64, 1))
save_image(TUFT, q)
# Tejido romboidal: 8 rombos por repeticion, alambre oxidado con brillo en el lomo.
N = 512
yy, xx = np.mgrid[0:N, 0:N] / N * 8
wire = np.minimum(np.abs(((xx + yy) % 1) - 0.5), np.abs(((xx - yy) % 1) - 0.5))
alpha = np.clip((0.085 - wire) / 0.03, 0, 1)
tone = 0.42 + 0.35 * np.clip(1 - wire / 0.06, 0, 1) + 0.1 * grain.random((N, N))
q = np.stack([tone * 0.95, tone * 0.84, tone * 0.74, alpha], -1)
save_image(FENCE, q)
ph = os.path.join(CACHE, "polyhaven", "sparse_grass")
for src, dst in ((os.path.join(ph, "Diffuse_2k.jpg"), f"{GROUND}.color.jpg"), (os.path.join(ph, "nor_gl_2k.jpg"), f"{GROUND}.normal.jpg"),
                 (os.path.join(ROCK_SCAN, "textures", "rock_moss_set_01_diff_2k.jpg"), f"{ROCK}.color.jpg"),
                 (os.path.join(ROCK_SCAN, "textures", "rock_moss_set_01_nor_gl_2k.jpg"), f"{ROCK}.normal.jpg")):
    shutil.copyfile(src, os.path.join(OUT, dst))
s.save(OUT, DATA, "base de radar")
