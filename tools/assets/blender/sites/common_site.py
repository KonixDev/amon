"""Piezas para armar los edificios de los sitios. Se escribe en los ejes del juego: x a la derecha, y arriba, el frente
(por donde entra el camino) hacia -Z, `y = 0` en el suelo, en metros. Un `Site` junta la geometria en trozos con dos
niveles de detalle, las cajas de choque, los faroles y los lugares de botin, y los guarda:

    s = Site("fuel_stop", seed=3)
    s.chunk("c00")
    s.sheet_wall((-6, 0), (6, 0), 0.1, 3.4, holes=[(1.0, 0.0, 2.0, 2.1)])
    s.save(out_dir, blood_dir)

Las texturas las pone el juego por el nombre del material, 1 unidad de UV = 2 m; aca no se carga ninguna.
"""
import math
import os
import random
from contextlib import contextmanager

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

UV = 0.5
# La chapa de la textura tiene 19 ondas en 2 m: la geometria usa el mismo paso y asi coinciden.
WAVE = 2.0 / 19.0
WAVE_DEEP = 0.011
BOTH = (0, 1)
NEAR = (0,)
FAR = (1,)
FIXTURES_ARE = "Lo que va en la sala cerrada: pieza (`PieceKind`), color, x, y, z, giro y segundos que dura prendido o abierto."
ROOMS_ARE = "Salas: centro x, y, z; medio ancho, medio alto, medio fondo; giro y radiación por segundo. La primera es la que se cierra."


def lerp(a, b, t):
    return a + (b - a) * t


class Buffer:
    def __init__(self):
        self.v, self.n, self.uv, self.c, self.f, self.m = [], [], [], [], [], []


class Site:
    def __init__(self, name, seed=1):
        self.name = name
        self.rng = random.Random(seed)
        self.chunks = {}
        self.current = None
        self.mats = []
        self.M = Matrix.Identity(4)
        self.stack = []
        self.boxes, self.open_boxes, self.lamps, self.spots = [], [], [], []
        self.fixtures, self.rooms = [], []
        self.bevel = 0.0
        self.chunk("c00")

    # --- marco local -------------------------------------------------------------------------------------------
    def chunk(self, name):
        """Los trozos son la unidad que se recorta y cambia de detalle: uno por cuerpo del edificio."""
        self.current = self.chunks.setdefault(name, (Buffer(), Buffer()))

    def push(self, x=0.0, y=0.0, z=0.0, yaw=0.0, tilt=0.0, roll=0.0):
        self.stack.append(self.M.copy())
        self.M = self.M @ Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Y") @ Matrix.Rotation(tilt, 4, "X") @ Matrix.Rotation(roll, 4, "Z")

    def pop(self):
        self.M = self.stack.pop()

    def yaw(self):
        d = self.M.to_3x3() @ Vector((0, 0, -1))
        return math.atan2(-d.x, -d.z)

    # --- datos para el juego -------------------------------------------------------------------------------------
    def solid(self, center, size, yaw=0.0, open=False):
        """Caja de choque: centro y tamano en el marco local. Solo gira alrededor de Y.
        `open=True` frena el cuerpo pero deja pasar balas, vision, explosiones y luz (`OPEN_BOXES`)."""
        p = self.M @ Vector(center)
        row = [p.x, p.y, p.z, abs(size[0]) / 2, abs(size[1]) / 2, abs(size[2]) / 2, self.yaw() + yaw]
        (self.open_boxes if open else self.boxes).append(row)

    def lamp(self, at, reach=14.0, color=0xFFB561):
        p = self.M @ Vector(at)
        self.lamps.append([p.x, p.y, p.z, reach, color])

    def spot(self, at, yaw=0.0, grade=0):
        """Donde va una caja de botin (1,1 x 0,8 m): sobre un piso o el suelo, sin nada encima. `grade`: 0 chatarra, 1 buena, 2 militar."""
        p = self.M @ Vector(at)
        self.spots.append([p.x, p.y, p.z, self.yaw() + yaw, grade])

    def fixture(self, piece, level, at, yaw=0.0, seconds=0.0):
        """Una pieza de la sala cerrada, que pone el servidor: `piece` = PieceKind, `level` = color (1 verde, 2 azul, 3 roja; 4 = fusible
        suelto) y `at` = el medio de su base. El orden en que se llaman es su numero en la partida: se agrega al final."""
        p = self.M @ Vector(at)
        a = self.yaw() + yaw
        self.fixtures.append([piece, level, p.x, p.y, p.z, (a + math.pi) % (2 * math.pi) - math.pi, seconds])

    def room(self, center, size, radiation=0.0):
        """Una sala: centro y tamano en el marco local. La primera de un sitio con puerta es la que se cierra."""
        p = self.M @ Vector(center)
        self.rooms.append([p.x, p.y, p.z, size[0] / 2, size[1] / 2, size[2] / 2, self.yaw(), radiation])

    @contextmanager
    def beveled(self, amount):
        """Activa biselado real con normales suaves en cantos para `box`/`beam` en LOD0 (default 0 = sin cambios)."""
        prev = self.bevel
        self.bevel = amount
        yield
        self.bevel = prev

    @contextmanager
    def aside(self, seed):
        """Lo de adentro usa su propio azar: sumarlo o cambiarlo no mueve nada de lo que viene despues."""
        before = self.rng.getstate()
        self.rng.seed(seed)
        yield
        self.rng.setstate(before)

    @contextmanager
    def discard(self):
        """Arma algo que ya no va: solo gasta el azar que gastaba, asi lo que viene despues no se mueve."""
        chunk, boxes, open_boxes, mats = self.current, len(self.boxes), len(self.open_boxes), len(self.mats)
        self.current = (Buffer(), Buffer())
        yield
        self.current = chunk
        del self.boxes[boxes:], self.open_boxes[open_boxes:], self.mats[mats:]

    # --- geometria -------------------------------------------------------------------------------------------------
    def mat(self, name):
        if name not in self.mats:
            self.mats.append(name)
        return self.mats.index(name)

    def tint(self, spread=0.12, base=1.0):
        k = base * (1 + self.rng.uniform(-spread, spread))
        w = self.rng.uniform(-0.03, 0.03)
        return (k * (1 + w), k, k * (1 - w))

    def poly(self, points, normal, uvs, mat, tint=(1, 1, 1), lods=BOTH, normals=None):
        """Un poligono. `normal` dice de que lado se ve."""
        pts = [self.M @ Vector(p) for p in points]
        R = self.M.to_3x3()
        n = (R @ Vector(normal)).normalized()
        a = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        if a.length < 1e-9 and len(pts) > 3:
            a = (pts[2] - pts[0]).cross(pts[3] - pts[0])
        order = list(range(len(pts)))
        if a.dot(n) < 0:
            order.reverse()
        ns = [(R @ Vector(q)).normalized() for q in normals] if normals else [n] * len(pts)
        for lod in lods:
            b = self.current[lod]
            base = len(b.v)
            for i in order:
                b.v.append(pts[i][:])
                b.n.append(ns[i][:])
                b.uv.append(uvs[i])
                b.c.append(tint)
            b.f.append(tuple(range(base, base + len(pts))))
            b.m.append(self.mat(mat))

    def plane(self, o, u, v, mat, tint=(1, 1, 1), lods=BOTH, step=1.0, normal=None, uv0=(0, 0), swap=False):
        """Paralelogramo `o + u*a + v*b`, partido para que la sombra horneada tenga donde caer. La veta corre por `v`."""
        o, u, v = Vector(o), Vector(u), Vector(v)
        n = Vector(normal) if normal is not None else u.cross(v)
        for lod in lods:
            s = step if lod == 0 else 4.0
            nu, nv = max(1, math.ceil(u.length / s)), max(1, math.ceil(v.length / s))
            for i in range(nu):
                for k in range(nv):
                    cs = [(i / nu, k / nv), ((i + 1) / nu, k / nv), ((i + 1) / nu, (k + 1) / nv), (i / nu, (k + 1) / nv)]
                    uvs = [(uv0[0] + a * u.length * UV, uv0[1] + b * v.length * UV) for a, b in cs]
                    if swap:
                        uvs = [(b, a) for a, b in uvs]
                    self.poly([o + u * a + v * b for a, b in cs], n, uvs, mat, tint, (lod,))

    def _flat_box(self, c, size, mat, tint, lods, step, skip, longest, off):
        h = size / 2
        for axis in range(3):
            a, b = [i for i in range(3) if i != axis]
            if a == longest:
                a, b = b, a
            for s in (-1, 1):
                if ("-+"[s > 0] + "xyz"[axis]) in skip:
                    continue
                n = Vector((0, 0, 0))
                n[axis] = s
                o = c.copy()
                o[axis] += s * h[axis]
                o[a] -= h[a]
                o[b] -= h[b]
                u, v = Vector((0, 0, 0)), Vector((0, 0, 0))
                u[a], v[b] = size[a], size[b]
                self.plane(o, u, v, mat, tint, lods, step, n, off)

    def _bevel_box_near(self, c, size, mat, tint, step, skip, longest, off, bevel):
        """Caja biselada en LOD0 con face-weighted normals: caras planas limpias y cantos suaves sin aristas vivas."""
        h = size / 2
        b = min(bevel, h.x * 0.36, h.y * 0.36, h.z * 0.36)
        if b < 1e-4:
            self._flat_box(c, size, mat, tint, NEAR, step, skip, longest, off)
            return
        inn = Vector((h.x - b, h.y - b, h.z - b))
        for axis in range(3):
            a, b_ax = [i for i in range(3) if i != axis]
            if a == longest:
                a, b_ax = b_ax, a
            for sg in (-1, 1):
                if ("-+"[sg > 0] + "xyz"[axis]) in skip:
                    continue
                n = Vector((0, 0, 0))
                n[axis] = sg
                o = c.copy()
                o[axis] += sg * h[axis]
                o[a] -= inn[a]
                o[b_ax] -= inn[b_ax]
                u, v = Vector((0, 0, 0)), Vector((0, 0, 0))
                u[a], v[b_ax] = 2 * inn[a], 2 * inn[b_ax]
                self.plane(o, u, v, mat, tint, NEAR, step, n, (off[0] + b * UV, off[1] + b * UV))
        bw = b * math.sqrt(2.0) * UV
        for e1, e2 in ((0, 1), (0, 2), (1, 2)):
            e3 = 3 - e1 - e2
            n3 = max(1, math.ceil((2 * inn[e3]) / step))
            for s1 in (-1, 1):
                k1 = "-+"[s1 > 0] + "xyz"[e1]
                for s2 in (-1, 1):
                    k2 = "-+"[s2 > 0] + "xyz"[e2]
                    if k1 in skip and k2 in skip:
                        continue
                    n1 = Vector((0, 0, 0))
                    n1[e1] = s1
                    n2 = Vector((0, 0, 0))
                    n2[e2] = s2
                    nf = (n1 + n2).normalized()
                    for k in range(n3):
                        t0 = lerp(-inn[e3], inn[e3], k / n3)
                        t1 = lerp(-inn[e3], inn[e3], (k + 1) / n3)
                        p0, p1, p2, p3 = c.copy(), c.copy(), c.copy(), c.copy()
                        p0[e1], p0[e2], p0[e3] = c[e1] + s1 * h[e1], c[e2] + s2 * inn[e2], c[e3] + t0
                        p1[e1], p1[e2], p1[e3] = c[e1] + s1 * inn[e1], c[e2] + s2 * h[e2], c[e3] + t0
                        p2[e1], p2[e2], p2[e3] = c[e1] + s1 * inn[e1], c[e2] + s2 * h[e2], c[e3] + t1
                        p3[e1], p3[e2], p3[e3] = c[e1] + s1 * h[e1], c[e2] + s2 * inn[e2], c[e3] + t1
                        v0 = off[1] + (t0 + h[e3]) * UV
                        v1 = off[1] + (t1 + h[e3]) * UV
                        u0, u1 = off[0], off[0] + bw
                        uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
                        if e3 != longest:
                            uvs = [(v, u) for u, v in uvs]
                        self.poly([p0, p1, p2, p3], nf, uvs, mat, tint, NEAR, [n1, n2, n2, n1])
        for sx in (-1, 1):
            kx = "-+"[sx > 0] + "x"
            for sy in (-1, 1):
                ky = "-+"[sy > 0] + "y"
                for sz in (-1, 1):
                    kz = "-+"[sz > 0] + "z"
                    if kx in skip and ky in skip and kz in skip:
                        continue
                    px = Vector((c.x + sx * h.x, c.y + sy * inn.y, c.z + sz * inn.z))
                    py = Vector((c.x + sx * inn.x, c.y + sy * h.y, c.z + sz * inn.z))
                    pz = Vector((c.x + sx * inn.x, c.y + sy * inn.y, c.z + sz * h.z))
                    nx, ny, nz = Vector((sx, 0, 0)), Vector((0, sy, 0)), Vector((0, 0, sz))
                    nf = (nx + ny + nz).normalized()
                    uvs = [(off[0], off[1]), (off[0] + bw, off[1]), (off[0] + bw * 0.5, off[1] + bw)]
                    self.poly([px, py, pz], nf, uvs, mat, tint, NEAR, [nx, ny, nz])

    def box(self, center, size, mat, tint=None, lods=None, solid=False, step=1.0, skip=(), bevel=None):
        """Caja en el marco local; la veta corre por el lado mas largo. `skip`: caras que nadie ve ('-y', '+x')."""
        c, sz = Vector(center), Vector(size)
        tint = tint or self.tint(0.08)
        if lods is None:
            lods = BOTH if max(size) > 0.7 else NEAR
        longest = max(range(3), key=lambda i: size[i])
        off = (self.rng.random(), self.rng.random())
        bev = self.bevel if bevel is None else bevel
        if bev > 0.0 and 0 in lods:
            self._bevel_box_near(c, sz, mat, tint, step, skip, longest, off, bev)
            if 1 in lods:
                self._flat_box(c, sz, mat, tint, FAR, step, skip, longest, off)
        else:
            self._flat_box(c, sz, mat, tint, lods, step, skip, longest, off)
        if solid:
            self.solid(center, size)

    def beam(self, a, b, wide, high, mat, tint=None, lods=None, bevel=None):
        """Viga entre dos puntos; `high` queda hacia arriba."""
        a, b = Vector(a), Vector(b)
        d = b - a
        z = d.normalized()
        ref = Vector((0, 1, 0)) if abs(z.y) < 0.95 else Vector((1, 0, 0))
        x = ref.cross(z).normalized()
        y = z.cross(x)
        self.stack.append(self.M.copy())
        self.M = self.M @ (Matrix.Translation((a + b) / 2) @ Matrix((x, y, z)).transposed().to_4x4())
        self.box((0, 0, 0), (wide, high, d.length), mat, tint, lods, bevel=bevel)
        self.pop()

    def tube(self, a, b, r0, r1=None, sides=16, mat="metal_rust", tint=None, caps=True, lods=BOTH, rows=1):
        a, b = Vector(a), Vector(b)
        r1 = r0 if r1 is None else r1
        z = (b - a).normalized()
        x = z.orthogonal().normalized()
        y = z.cross(x)
        tint = tint or self.tint(0.08)
        around = max(1, round(2 * math.pi * max(r0, r1) * UV)) if max(r0, r1) > 0.2 else 2 * math.pi * max(r0, r1) * UV
        for lod in lods:
            n = sides if lod == 0 else max(5, sides // 2)
            rr = rows if lod == 0 else 1
            for k in range(rr):
                t0, t1 = k / rr, (k + 1) / rr
                for i in range(n):
                    a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
                    d0, d1 = x * math.cos(a0) + y * math.sin(a0), x * math.cos(a1) + y * math.sin(a1)
                    p0, p1, q0, q1 = a.lerp(b, t0), a.lerp(b, t1), lerp(r0, r1, t0), lerp(r0, r1, t1)
                    L = (b - a).length * UV
                    self.poly([p0 + d0 * q0, p0 + d1 * q0, p1 + d1 * q1, p1 + d0 * q1], d0 + d1,
                              [(i / n * around, t0 * L), ((i + 1) / n * around, t0 * L), ((i + 1) / n * around, t1 * L), (i / n * around, t1 * L)],
                              mat, tint, (lod,), [d0, d1, d1, d0])
            if caps:
                for p, r, s in ((a, r0, -1), (b, r1, 1)):
                    if r < 1e-3:
                        continue
                    ds = [x * math.cos(2 * math.pi * i / n) + y * math.sin(2 * math.pi * i / n) for i in range(n)]
                    self.poly([p + d * r for d in ds], z * s, [(d.dot(x) * r * UV, d.dot(y) * r * UV) for d in ds], mat, tint, (lod,))

    def sheet(self, o, u, v, mat="corrugated_rust", tint=None, wavy=True, curl=0.0, both=True):
        """Una chapa acanalada: `u` a lo ancho (las ondas), `v` a lo largo. Se ve de los dos lados y tiene canto."""
        o, u, v = Vector(o), Vector(u), Vector(v)
        n = u.cross(v).normalized()
        tint = tint or self.tint(0.16)
        first = self.rng.randrange(19)
        v0 = self.rng.random()
        L = v.length
        w = u.length
        cols = max(2, round(w / WAVE * 4)) if wavy else 1
        rows = max(1, math.ceil(L / 1.2))
        corner = self.rng.random()

        def at(i, k, lod_wavy):
            a, b = i / cols, k / rows
            lift = WAVE_DEEP * math.cos(a * w / WAVE * 2 * math.pi) if lod_wavy else 0.0
            # Un borde levantado por el viento.
            lift += curl * max(0.0, b - 0.55) ** 2 * 5 * (a if corner > 0.5 else 1 - a)
            return o + u * a + v * b + n * lift
        for i in range(cols):
            for k in range(rows):
                p = [at(i, k, wavy), at(i + 1, k, wavy), at(i + 1, k + 1, wavy), at(i, k + 1, wavy)]
                uv = [(first * WAVE * UV + x / cols * w * UV, v0 + y / rows * L * UV) for x, y in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
                self.poly(p, n, uv, mat, tint, NEAR)
                if both:
                    self.poly([q - n * 0.003 for q in p], -n, uv, mat, [c * 0.8 for c in tint], NEAR)
        uv = [(first * WAVE * UV + a * w * UV, v0 + b * L * UV) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
        self.poly([o, o + u, o + u + v, o + v], n, uv, mat, tint, FAR)
        if both:
            self.poly([q - n * 0.01 for q in (o, o + u, o + u + v, o + v)], -n, uv, mat, [c * 0.8 for c in tint], FAR)

    def pick_sheet(self, rust=0.6):
        return "corrugated_rust" if self.rng.random() < rust else "corrugated_grey"

    def sheet_roof(self, o, along, down, width=0.84, length=2.4, missing=0.0, rust=0.6, over=0.12, skip=()):
        """Faldon de chapas encimadas: `o` es una punta de la cumbrera, `along` la recorre y `down` baja hasta el alero."""
        o, along, down = Vector(o), Vector(along), Vector(down)
        n = along.cross(down).normalized()
        if n.y < 0:
            n = -n
        cols = max(1, round(along.length / width))
        rows = max(1, math.ceil(down.length / length))
        ua, da = along / cols, down / rows
        for i in range(cols):
            for k in reversed(range(rows)):
                if (i, k) in skip or self.rng.random() < missing:
                    continue
                slip = self.rng.uniform(-0.03, 0.05) + (0.35 * self.rng.random() if self.rng.random() < 0.06 else 0)
                turn = self.rng.uniform(-0.012, 0.012)
                p = o + ua * i + da * k + n * (0.012 * (rows - k) + 0.006 * (i % 2)) + down.normalized() * slip
                u = ua * 1.06 + down.normalized() * turn * ua.length
                v = da * (1 + over / da.length)
                if u.cross(v).dot(n) < 0:
                    p, u = p + u, -u
                self.sheet(p, u, v, self.pick_sheet(rust), curl=self.rng.uniform(0.02, 0.12) if self.rng.random() < 0.2 else 0.0)

    def sheet_wall(self, a, b, y0, y1, holes=(), out=1, width=0.84, rust=0.55, missing=0.0, frame="timber_dark", solid=True, top=None, thick=0.1):
        """Pared de chapa sobre bastidor de `a` a `b` (x, z). `holes` = (desde, abajo, hasta, arriba) a lo largo de la pared.
        `out` = 1 si afuera queda a la izquierda de a->b. `top(t)` = alto del borde de arriba, para los hastiales."""
        a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
        L = (b - a).length
        d = (b - a) / L
        n = Vector((d.z, 0, -d.x)) * out
        roof = top or (lambda t: y1)
        cuts = sorted({0.0, L, *[x for h in holes for x in (h[0], h[2])]})
        count = max(1, round(L / width))
        edges = sorted({*[L * i / count for i in range(count + 1)], *cuts})
        present = []
        for x0, x1 in zip(edges, edges[1:]):
            if x1 - x0 < 0.03:
                continue
            mid = (x0 + x1) / 2
            spans = [(y0, None)]
            for h in holes:
                if h[0] - 1e-6 <= mid <= h[2] + 1e-6:
                    spans = [s for lo, hi in spans for s in ((lo, h[1]), (h[3], hi)) if s[1] is None or s[1] - s[0] > 0.05]
            for lo, hi in spans:
                if self.rng.random() < missing:
                    continue
                t0, t1 = (roof(x0 / L), roof(x1 / L)) if hi is None else (hi, hi)
                present.append((x0, lo, x1, hi is None, t0, t1))
                m, tint = self.pick_sheet(rust), self.tint(0.16)
                low = lo + (self.rng.uniform(-0.02, 0.05) if lo == y0 else 0)
                off = n * (thick / 2 + 0.004 * (self.rng.random()))
                p, q = a + d * x0 + off, a + d * (x1 + (0.03 if x1 < L - 0.05 and hi is None else 0)) + off
                u0 = self.rng.randrange(19) * WAVE * UV
                v0 = self.rng.random()
                steps = max(1, math.ceil((max(t0, t1) - low) / 0.9))
                for side in (1, -1):
                    s = n * (0 if side > 0 else -0.006)
                    for lod in BOTH:
                        ss = steps if lod == 0 else 1
                        for k in range(ss):
                            f0, f1 = k / ss, (k + 1) / ss
                            ys = (lerp(low, t0, f0), lerp(low, t1, f0), lerp(low, t1, f1), lerp(low, t0, f1))
                            pts = [Vector((c.x, y, c.z)) + s for c, y in zip((p, q, q, p), ys)]
                            uv = [(u0 + (0 if i in (0, 3) else (x1 - x0) * UV), v0 + y * UV) for i, y in enumerate(ys)]
                            self.poly(pts, n * side, uv, m, tint if side > 0 else [c * 0.85 for c in tint], (lod,))
        # Bastidor: parantes cada 1,2 m y dos travesanos, a la vista desde adentro.
        inside = -n * 0.03
        for x in sorted({round(L * i / max(1, round(L / 1.2)), 3) for i in range(max(1, round(L / 1.2)) + 1)} | {c for c in cuts}):
            blocked = [h for h in holes if h[0] + 0.02 < x < h[2] - 0.02]
            x = min(max(x, 0.05), L - 0.05)
            spans = [(y0, roof(x / L) - 0.04)]
            for h in blocked:
                spans = [s for lo, hi in spans for s in ((lo, h[1]), (h[3], hi)) if s[1] - s[0] > 0.1]
            for lo, hi in spans:
                self.beam(a + d * x + inside + Vector((0, lo, 0)), a + d * x + inside + Vector((0, hi, 0)), 0.08, 0.09, frame, lods=NEAR)
        for h in holes:
            for y in (h[1], h[3]):
                if y > y0 + 0.05:
                    self.beam(a + d * h[0] + Vector((0, y, 0)), a + d * h[2] + Vector((0, y, 0)), thick + 0.07, 0.07, frame)
            for x in (h[0], h[2]):
                self.beam(a + d * x + Vector((0, h[1], 0)), a + d * x + Vector((0, h[3], 0)), 0.07, thick + 0.07, frame)
        for y in (0.35, 0.72):
            x0 = 0.0
            hy = lerp(y0, min(roof(0), roof(1)), y)
            for h in sorted(holes) + [(L, 0, L, 9)]:
                if h[1] < hy < h[3] or h[0] == L:
                    if h[0] - x0 > 0.2:
                        self.beam(a + d * x0 + inside + Vector((0, hy, 0)), a + d * h[0] + inside + Vector((0, hy, 0)), 0.05, 0.09, frame, lods=NEAR)
                    x0 = max(x0, h[2])
        if solid:
            w_thick = thick + 0.08
            if top is None and missing <= 0.0:
                self.wall_boxes(a, d, L, y0, y1, holes, w_thick)
            else:
                self._sheet_wall_boxes(a, d, L, roof, present, top is not None, w_thick)

    def _sheet_wall_boxes(self, a, d, L, roof, present, sloped, thick):
        """Emite cajas de choque desde los paños presentes de `sheet_wall`, respetando `missing` y escalonando `top(t)`."""
        if not present:
            return
        yaw = math.atan2(-d.z, d.x)
        roof_panels = [p for p in present if p[3]]
        y_min = min((min(p[4], p[5]) for p in roof_panels), default=0.0)
        y_max = max((max(p[4], p[5]) for p in roof_panels), default=0.0)
        strips = []
        if not sloped or not roof_panels or y_max - y_min <= 0.05:
            for x0, lo, x1, _is_r, t0, t1 in present:
                hi = (t0 + t1) / 2
                if hi - lo > 0.05:
                    strips.append((x0, lo, x1, hi))
        else:
            bands = max(1, min(6, math.ceil((y_max - y_min) / 0.8)))
            for x0, lo, x1, is_r, t0, t1 in present:
                if not is_r:
                    if t0 - lo > 0.05:
                        strips.append((x0, lo, x1, t0))
                    continue
                if y_min - lo > 0.05:
                    strips.append((x0, lo, x1, y_min))
                for k in range(bands):
                    b0 = lerp(y_min, y_max, k / bands)
                    b1 = lerp(y_min, y_max, (k + 1) / bands)
                    bm = (b0 + b1) / 2
                    top_lo = max(lo, b0)
                    if b1 - top_lo <= 0.05:
                        continue
                    if t0 >= bm and t1 >= bm:
                        strips.append((x0, top_lo, x1, b1))
                    elif t0 >= bm or t1 >= bm:
                        frac = (bm - t0) / (t1 - t0)
                        xc = lerp(x0, x1, frac)
                        if t0 >= bm:
                            strips.append((x0, top_lo, xc, b1))
                        else:
                            strips.append((xc, top_lo, x1, b1))
                    elif roof((x0 + x1) / (2 * L)) >= bm:
                        strips.append((x0, top_lo, x1, b1))
        self._emit_wall_strips(a, d, yaw, strips, thick)

    def _emit_wall_strips(self, a, d, yaw, strips, thick, open=False):
        """Une franjas contiguas en X con el mismo rango vertical y emite una caja por tramo."""
        ordered = sorted(strips, key=lambda s: (round(s[1], 4), round(s[3], 4), s[0]))
        merged = []
        for x0, lo, x1, hi in ordered:
            if merged and abs(merged[-1][1] - lo) < 1e-4 and abs(merged[-1][3] - hi) < 1e-4 and abs(merged[-1][2] - x0) < 1e-4:
                merged[-1] = (merged[-1][0], lo, x1, hi)
            else:
                merged.append((x0, lo, x1, hi))
        for x0, lo, x1, hi in sorted(merged, key=lambda s: (s[0], s[1])):
            if x1 - x0 > 0.05 and hi - lo > 0.05:
                c = a + d * ((x0 + x1) / 2)
                self.solid((c.x, (lo + hi) / 2, c.z), (x1 - x0, hi - lo, thick), yaw, open=open)

    def wall_boxes(self, a, d, L, y0, y1, holes, thick, open=False):
        """Choque de una pared recta con sus huecos: descompone en franjas X entre todos los cortes (soporta huecos solapados en X)."""
        yaw = math.atan2(-d.z, d.x)
        cuts = sorted({0.0, L, *(min(max(x, 0.0), L) for h in holes for x in (h[0], h[2]))})
        strips = []
        for x0, x1 in zip(cuts, cuts[1:]):
            if x1 - x0 <= 0.05:
                continue
            mid = (x0 + x1) / 2
            spans = [(y0, y1)]
            for h in holes:
                if h[0] - 1e-6 <= mid <= h[2] + 1e-6:
                    next_spans = []
                    for lo, hi in spans:
                        if h[3] <= lo or h[1] >= hi:
                            next_spans.append((lo, hi))
                        else:
                            if h[1] > lo:
                                next_spans.append((lo, h[1]))
                            if h[3] < hi:
                                next_spans.append((h[3], hi))
                    spans = next_spans
            for lo, hi in spans:
                if hi - lo > 0.05:
                    strips.append((x0, lo, x1, hi))
        self._emit_wall_strips(a, d, yaw, strips, thick, open=open)

    def window(self, a, b, y0, y1, cols=3, rows=2, broken=0.45, mat="timber_dark"):
        """Ventana de `a` a `b` (x, z): marco, parteluces y vidrios sucios, algunos rotos o faltantes."""
        a, b = Vector((a[0], y0, a[1])), Vector((b[0], y0, b[1]))
        d = b - a
        up = Vector((0, y1 - y0, 0))
        n = d.cross(up).normalized()
        for i in range(cols + 1):
            k = 0.07 if i in (0, cols) else 0.035
            self.beam(a + d * (i / cols), a + d * (i / cols) + up, k, k, mat, lods=BOTH if k > 0.05 else NEAR)
        for i in range(rows + 1):
            k = 0.07 if i in (0, rows) else 0.035
            self.beam(a + up * (i / rows), b + up * (i / rows), k, k, mat, lods=BOTH if k > 0.05 else NEAR)
        for i in range(cols):
            for k in range(rows):
                p = [a + d * (x / cols) + up * (y / rows) for x, y in ((i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1))]
                uv = [(self.rng.random() * 0.01 + q.x * UV + q.z * UV, q.y * UV) for q in p]
                r = self.rng.random()
                if r < broken * 0.4:
                    continue
                if r < broken:
                    # Queda un pedazo en una esquina.
                    j = self.rng.randrange(4)
                    q, prev, nxt = p[j], p[j - 1], p[(j + 1) % 4]
                    e, f = self.rng.uniform(0.35, 0.95), self.rng.uniform(0.35, 0.95)
                    m = q + (prev - q) * e * 0.45 + (nxt - q) * f * 0.4
                    p = [q, q.lerp(nxt, f), m, q.lerp(prev, e)]
                    uv = [(v.x * UV + v.z * UV, v.y * UV) for v in p]
                self.poly(p, n, uv, "glass_dirty", (1, 1, 1), NEAR)
        self.poly([a, b, b + up, a + up], n, [(0, 0), (1, 0), (1, 1), (0, 1)], "glass_dirty", (1, 1, 1), FAR)

    def plank_door(self, hinge, width, high, angle, y=0.0, mat="planks_weathered", solid=True):
        """Puerta de tablas abierta `angle` radianes desde +X, con la bisagra en `hinge` (x, z)."""
        self.push(hinge[0], y, hinge[1], angle)
        count = max(3, round(width / 0.16))
        for i in range(count):
            w = width / count
            self.box(((i + 0.5) * w, high / 2 + self.rng.uniform(-0.01, 0.01), 0), (w - 0.006, high - self.rng.uniform(0.02, 0.05), 0.03), mat, self.tint(0.14), lods=NEAR)
        self.box((width / 2, high / 2, 0), (width, high, 0.03), mat, lods=FAR)
        for yy in (0.25, high - 0.3):
            self.box((width / 2, yy, 0.03), (width * 0.96, 0.12, 0.028), mat, self.tint(0.1, 0.85), lods=NEAR)
        self.beam((0.06, 0.3, 0.032), (width - 0.08, high - 0.36, 0.032), 0.026, 0.11, mat, lods=NEAR)
        self.box((width - 0.09, high * 0.48, 0.035), (0.03, 0.16, 0.05), "metal_rust", lods=NEAR)
        if solid:
            self.solid((width / 2, high / 2, 0), (width, high, 0.08))
        self.pop()

    def drum(self, x, z, y=0.0, lying=None, mat="metal_painted", tint=None):
        """Tambor de 200 litros, parado o acostado (`lying` = giro)."""
        tint = tint or self.tint(0.2, 0.8)
        self.push(x, y + (0.0 if lying is None else 0.29), z, lying or 0.0)
        if lying is not None:
            self.M = self.M @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Translation((0, -0.44, 0))
        self.tube((0, 0, 0), (0, 0.88, 0), 0.285, sides=20, mat=mat, tint=tint, caps=False)
        for yy in (0.015, 0.3, 0.585, 0.865):
            self.tube((0, yy - 0.014, 0), (0, yy + 0.014, 0), 0.297, sides=20, mat=mat, tint=tint, lods=NEAR)
        self.tube((0, 0.0, 0), (0, 0.862, 0), 0.284, sides=20, mat="metal_rust", tint=[c * 0.8 for c in tint])
        self.tube((0.14, 0.86, 0.08), (0.14, 0.885, 0.08), 0.035, sides=8, mat="metal_rust", lods=NEAR)
        self.pop()
        self.solid((x, y + (0.44 if lying is None else 0.29), z), (0.52, 0.88, 0.52) if lying is None else (0.52, 0.56, 0.86), lying or 0.0)

    def lantern(self, x, y, z, arm=(0.0, 0.0), reach=14.0, color=0xFFB561):
        """Farol colgado: `arm` = de donde sale el brazo respecto del farol (x, z)."""
        self.tube((x, y + 0.12, z), (x, y + 0.42, z), 0.006, sides=5, mat="metal_rust", lods=NEAR)
        if arm != (0.0, 0.0):
            self.beam((x + arm[0], y + 0.42, z + arm[1]), (x, y + 0.42, z), 0.03, 0.03, "metal_rust", lods=NEAR)
        self.tube((x, y + 0.02, z), (x, y + 0.14, z), 0.17, 0.05, sides=16, mat="metal_rust", caps=False)
        self.tube((x, y + 0.015, z), (x, y + 0.138, z), 0.165, 0.045, sides=16, mat="metal_painted", tint=(1.1, 1.05, 0.9), caps=False, lods=NEAR)
        self.tube((x, y - 0.10, z), (x, y - 0.02, z), 0.035, 0.055, sides=12, mat="lamp_glow", tint=(1, 1, 1))
        self.tube((x, y - 0.02, z), (x, y + 0.05, z), 0.055, 0.03, sides=12, mat="lamp_glow", tint=(1, 1, 1))
        self.lamp((x, y - 0.08, z), reach, color)

    # --- horneado y salida -------------------------------------------------------------------------------------------
    def bake(self, rays=28, far=9.0, dark=0.42, ground=True):
        """Oclusion por vertice contra todo el edificio, mas mugre y humedad cerca del suelo."""
        verts, faces = [], []
        for near, _ in self.chunks.values():
            base = len(verts)
            verts += near.v
            faces += [tuple(i + base for i in f) for f, m in zip(near.f, near.m) if self.mats[m] not in ("glass_dirty", "lamp_glow")]
        if ground:
            base = len(verts)
            verts += [(-90, -0.02, -90), (90, -0.02, -90), (90, -0.02, 90), (-90, -0.02, 90)]
            faces.append((base, base + 3, base + 2, base + 1))
        tree = BVHTree.FromPolygons(verts, faces)
        golden = math.pi * (3 - math.sqrt(5))
        dirs = []
        for i in range(rays):
            r = math.sqrt((i + 0.5) / rays)
            dirs.append((r * math.cos(i * golden), r * math.sin(i * golden), math.sqrt(1 - r * r)))
        seen = {}
        for near_far in self.chunks.values():
            for b in near_far:
                for i, (p, n) in enumerate(zip(b.v, b.n)):
                    key = (round(p[0], 2), round(p[1], 2), round(p[2], 2), round(n[0], 1), round(n[1], 1), round(n[2], 1))
                    ao = seen.get(key)
                    if ao is None:
                        N = Vector(n)
                        X = N.orthogonal().normalized()
                        Y = N.cross(X)
                        o = Vector(p) + N * 0.025
                        hit = 0.0
                        for x, y, z in dirs:
                            dist = tree.ray_cast(o, X * x + Y * y + N * z, far)[3]
                            if dist is not None:
                                hit += 1 - (dist / far) ** 1.5 * 0.6
                        ao = seen[key] = dark + (1 - dark) * (1 - hit / rays) ** 0.85
                    low = max(0.0, 1 - max(p[1], 0) / 0.7) * max(0.0, 1 - abs(n[1]))
                    c = b.c[i]
                    b.c[i] = (c[0] * ao * (1 - 0.30 * low), c[1] * ao * (1 - 0.26 * low), c[2] * ao * (1 - 0.36 * low))

    def objects(self):
        for name in self.mats:
            if name not in bpy.data.materials:
                m = bpy.data.materials.new(name)
                m.use_nodes = True
        made = []
        for chunk, pair in self.chunks.items():
            for lod, b in enumerate(pair):
                if not b.f:
                    continue
                mesh = bpy.data.meshes.new(f"{chunk}_LOD{lod}")
                # Juego (x, y, z) -> Blender (x, -z, y): el exportador lo vuelve a dar vuelta.
                mesh.from_pydata([(v[0], -v[2], v[1]) for v in b.v], [], b.f)
                for name in self.mats:
                    mesh.materials.append(bpy.data.materials[name])
                mesh.polygons.foreach_set("material_index", b.m)
                mesh.polygons.foreach_set("use_smooth", [True] * len(b.f))
                loops = np.empty(len(mesh.loops), dtype=np.int32)
                mesh.loops.foreach_get("vertex_index", loops)
                uv = mesh.uv_layers.new(name="UVMap")
                uv.data.foreach_set("uv", np.array(b.uv, dtype=np.float32)[loops].ravel())
                col = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
                rgba = np.ones((len(b.c), 4), dtype=np.float32)
                rgba[:, :3] = np.clip(np.array(b.c, dtype=np.float32), 0, 1)
                col.data.foreach_set("color", rgba.ravel())
                mesh.color_attributes.active_color = col
                mesh.update()
                mesh.normals_split_custom_set_from_vertices([(n[0], -n[2], n[1]) for n in b.n])
                o = bpy.data.objects.new(f"{chunk}_LOD{lod}", mesh)
                bpy.context.scene.collection.objects.link(o)
                made.append(o)
                print(f"TRIS {self.name} {o.name} {sum(len(f) - 2 for f in b.f)}")
        return made

    def write_data(self, blood_dir, title):
        up = self.name.upper()

        def table(name, width, rows, about, hexa=None):
            body = "".join("    [" + ", ".join(f"{float(int(v)) if hexa == i else round(v, 3) + 0.0}" for i, v in enumerate(r)) + "],\n" for r in rows)
            return f"/// {about}\npub const {up}_{name}: [[f64; {width}]; {len(rows)}] = [{chr(10) if rows else ''}{body}]\n"
        text = (f"/// Datos del sitio «{title}». Los escribe tools/assets/blender/sites/{self.name}.py junto con el modelo: no se editan a mano.\n"
                "namespace amon.sites\n\n"
                + table("BOXES", 7, self.boxes, "x, y, z del centro, medio ancho, medio alto, medio fondo y giro.")
                + table("OPEN_BOXES", 7, self.open_boxes, "Igual que BOXES, pero frena el cuerpo y deja pasar balas, visión, explosiones y luz (`see_through`).")
                + table("LAMPS", 5, self.lamps, "x, y, z, alcance y color 0xRRGGBB.", 4)
                + table("SPOTS", 5, self.spots, "x, y, z, giro y calidad de cada caja de botín: 0 chatarra, 1 buena, 2 militar.")
                + "\n" + table("FIXTURES", 7, self.fixtures, FIXTURES_ARE)
                + "\n" + table("ROOMS", 8, self.rooms, ROOMS_ARE))
        with open(os.path.join(blood_dir, f"{self.name}.blood"), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        print(f"TRIS {self.name} cajas {len(self.boxes)} abiertas {len(self.open_boxes)} faroles {len(self.lamps)} botin {len(self.spots)}")

    def save(self, out_dir, blood_dir, title):
        """Hornea, guarda `<sitio>.glb` crudo (lo empaqueta src/sites.ts) y los datos para el juego."""
        if os.environ.get("AMON_SOLO_DATOS") == "1":
            self.write_data(blood_dir, title)
            return
        self.bake()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.objects()
        os.makedirs(out_dir, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, f"{self.name}.glb"), export_format="GLB", export_image_format="NONE", export_yup=True,
                                  export_vertex_color="ACTIVE", export_animations=False, export_tangents=False, export_normals=True, export_materials="EXPORT")
        self.write_data(blood_dir, title)
