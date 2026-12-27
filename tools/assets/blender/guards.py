"""Ropa de los guardias: chaleco, casco, cara cubierta y protecciones, hechas a medida sobre el cuerpo del jugador.

Argumentos: carpeta del cuerpo (`body.blend`, de `player.py`), carpeta de salida y rango. Todo lo del rango queda en
una sola malla con un solo material, y con el mismo esqueleto que el jugador: el juego manda los huesos una vez."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector, noise
from common import Builder, cli, decimate, duplicate, export, only, pixels, save_pixels, triangles

BODY, OUT, RANK = cli()
LOOKOUT, SOLDIER, HEAVY = (RANK == name for name in ("lookout", "soldier", "heavy"))
SIDE = 1024
LODS = (6400, 1900, 620)
# Tela y brillo de cada material: textura, tono (sRGB), metros por repeticion, rugosidad, metal, relieve, desgaste.
CLOTH, PLATE, STEEL, RUBBER, LENS, KNIT, BAND, WEB = range(8)
TONES = {
    "lookout": {CLOTH: (0.47, 0.43, 0.33), PLATE: (0.32, 0.32, 0.27), KNIT: (0.29, 0.30, 0.25), WEB: (0.52, 0.47, 0.36)},
    "soldier": {CLOTH: (0.17, 0.18, 0.18), PLATE: (0.23, 0.25, 0.25), KNIT: (0.13, 0.135, 0.14), WEB: (0.25, 0.26, 0.255)},
    "heavy": {CLOTH: (0.135, 0.14, 0.145), PLATE: (0.345, 0.36, 0.37), KNIT: (0.10, 0.10, 0.105), WEB: (0.21, 0.215, 0.22)},
}[RANK] | {STEEL: (0.42, 0.42, 0.42), RUBBER: (0.085, 0.085, 0.085), LENS: (0.05, 0.06, 0.07), BAND: (0.55, 0.145, 0.10)}
FINISH = {
    CLOTH: ("cordura", 0.075, 0.90, 0.0, 0.5, 0.35), WEB: ("cordura", 0.06, 0.86, 0.0, 0.6, 0.30), BAND: ("cordura", 0.10, 0.88, 0.0, 0.5, 0.25),
    KNIT: ("wool", 0.12, 0.95, 0.0, 0.8, 0.0), PLATE: ("paint", 0.35, 0.58, 0.0, 0.15, 1.0), STEEL: ("paint", 0.25, 0.45, 0.9, 0.15, 0.6),
    RUBBER: ("paint", 0.20, 0.80, 0.0, 0.1, 0.3), LENS: ("paint", 0.40, 0.22, 1.0, 0.0, 0.0),
}

bpy.ops.wm.open_mainfile(filepath=os.path.join(BODY, "body.blend"))
body = next(o for o in bpy.data.objects if o.type == "MESH")
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
UP = Vector((0, 0, 1))


# 1. El cuerpo como superficies: radio segun el angulo y el largo, alrededor de un eje.
class Surface:
    """`axis(t)` = punto del eje; `a` = angulo desde el frente (hacia la izquierda del cuerpo). Alisado, y nunca adentro."""

    def __init__(self, axis, front, side, t0, t1, limit, blur=2, cells=(64, 33)):
        self.axis, self.front, self.side, self.t0, self.t1, self.cells = axis, front, side, t0, t1, cells
        around, along = cells
        raw = np.zeros((along, around))
        for j in range(along):
            o = axis(t0 + (t1 - t0) * j / (along - 1))
            for i in range(around):
                d = self.way(2 * math.pi * i / around)
                far = limit(d) if callable(limit) else limit
                hit, where, _, _ = body.ray_cast(o + d * far, -d, distance=far)
                raw[j, i] = (where - o).length if hit else 0
        for row in raw:
            known = np.flatnonzero(row)
            if len(known):
                row[:] = np.interp(np.arange(around), known, row[known], period=around)
        # Lo mas salido de cada zona: entre punto y punto tampoco asoma lo de abajo.
        tall = np.vstack([raw[:1], raw, raw[-1:]])
        raw = np.maximum.reduce([np.roll(tall[1 + j:len(tall) - 1 + j], i, 1) for i in (-1, 0, 1) for j in (-1, 0, 1)])
        soft = raw.copy()
        for _ in range(blur):
            soft = (np.roll(soft, 1, 1) + 2 * soft + np.roll(soft, -1, 1)) / 4
            edge = np.vstack([soft[:1], soft, soft[-1:]])
            soft = (edge[:-2] + 2 * soft + edge[2:]) / 4
        self.table = np.maximum(soft, raw)

    def way(self, a):
        return self.front * math.cos(a) + self.side * math.sin(a)

    def radius(self, a, t):
        along, around = self.table.shape
        y = min(max((t - self.t0) / (self.t1 - self.t0), 0), 1) * (along - 1)
        x = a / (2 * math.pi) * around
        j, i = min(int(y), along - 2), math.floor(x)
        v, u = y - j, x - i
        row = lambda k: self.table[k, i % around] * (1 - u) + self.table[k, (i + 1) % around] * u
        return row(j) * (1 - v) + row(j + 1) * v

    def at(self, a, t, lift=0.0):
        return self.axis(t) + self.way(a) * (self.radius(a, t) + lift)

    def frame(self, a, t):
        """Punto, costado, arriba y afuera."""
        p = self.at(a, t)
        up = (self.at(a, t + 0.02) - self.at(a, t - 0.02)).normalized()
        across = (self.at(a + 0.08, t) - self.at(a - 0.08, t)).normalized()
        out = across.cross(up)
        out = (out if out.dot(self.way(a)) > 0 else -out).normalized()
        return p, up.cross(out).normalized(), up, out


FRONT, LEFT = Vector((0, -1, 0)), Vector((1, 0, 0))
torso = Surface(lambda t: Vector((0, 0.022, t)), FRONT, LEFT, 0.90, 1.47, 0.235, blur=4)
head = Surface(lambda t: Vector((0, -0.020 + 0.010 * (t - 1.62) / 0.1, t)), FRONT, LEFT, 1.455, 1.75, 0.155, blur=2, cells=(80, 60))
# El cuello del pasamontanas va por adentro del de la campera.
for j, z in enumerate(np.linspace(1.455, 1.75, 60)):
    head.table[j] = np.minimum(head.table[j], 0.070 + max(0, z - 1.522) * 4)
limb = {}
for s, e in ((1, "l"), (-1, "r")):
    limb[f"arm_{e}"] = Surface(lambda t, s=s: Vector((s * t, 0.064, 1.415)), UP, FRONT, 0.19, 0.72, 0.16, cells=(32, 24))
    limb[f"leg_{e}"] = Surface(lambda t, s=s: Vector((s * 0.092, 0.020, t)), FRONT, LEFT * s, 0.14, 0.86, lambda d, s=s: min(0.145, 0.088 / max(-d.x * s, 1e-6)), cells=(40, 40))


# 2. De que hueso cuelga cada cosa.
def spine_weights():
    """Lo que pesa cada vertebra segun la altura, promediado en el pecho y la espalda."""
    names = ["pelvis", "spine_01", "spine_02", "spine_03"]
    index = {g.index: g.name for g in body.vertex_groups}
    levels = np.linspace(0.92, 1.44, 27)
    table = np.zeros((len(levels), 4))
    for v in body.data.vertices:
        if abs(v.co.x) > 0.13 or not 0.88 < v.co.z < 1.46:
            continue
        near = np.exp(-((levels - v.co.z) / 0.022) ** 2)
        for g in v.groups:
            if index[g.group] in names:
                table[:, names.index(index[g.group])] += near * g.weight
    table /= table.sum(axis=1, keepdims=True)
    return lambda z: {n: float(np.interp(z, levels, table[:, k])) for k, n in enumerate(names)}


spine = spine_weights()
parts = []


class Part(Builder):
    """Una pieza y su peso: un hueso, `spine` (cada punto con su altura), `rigid` (entera, con la altura de `anchor`) o `skin` (como la tela de abajo)."""

    def __init__(self, hold, anchor=None):
        super().__init__()
        self.hold, self.anchor = hold, anchor
        parts.append(self)

    def solid(self, rows, mat, closed=False):
        """Malla entre filas de puntos; las normales las pone Blender."""
        ids = [[self.vert(p, (0, 0), UP) for p in row] for row in rows]
        for a, b in zip(ids, ids[1:]):
            n = len(a)
            for i in range(n if closed else n - 1):
                self.face((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]), mat)
        return ids

    def lid(self, ids, mat):
        c = self.vert(sum((Vector(self.verts[i]) for i in ids), Vector()) / len(ids), (0, 0), UP)
        for i in range(len(ids)):
            self.face((c, ids[i], ids[(i + 1) % len(ids)]), mat)


def sheet(part, surface, t0, t1, sides, thick, mat, nu=10, nv=8, soft=0.012, sink=0.006):
    """Panel acolchado sobre una superficie. `sides(k)` = angulos de los dos bordes, con k de 0 (abajo) a 1."""
    def steps(n, size):
        e = min(soft / max(size, 1e-6), 0.3)
        return [0.0, 0.0, e * 0.4, e] + [e + (1 - 2 * e) * i / n for i in range(1, n)] + [1 - e, 1 - e * 0.4, 1.0, 1.0]

    rise = lambda n: [-1.0, 0.0, 0.70, 1.0] + [1.0] * (n - 1) + [1.0, 0.70, 0.0, -1.0]
    rows = []
    for k, up in zip(steps(nv, t1 - t0), rise(nv)):
        a0, a1 = sides(k)
        t = t0 + (t1 - t0) * k
        row = []
        for u, across in zip(steps(nu, abs(a1 - a0) * 0.15), rise(nu)):
            h = min(up, across)
            extra = thick(u, k) if callable(thick) else thick
            row.append(surface.at(a0 + (a1 - a0) * u, t, -sink if h < 0 else extra * h))
        rows.append(row)
    part.solid(rows, mat)


def band(part, surface, t0, t1, thick, mat, around=36, rows=1, gap=None):
    """Cinta que da toda la vuelta."""
    e = min(0.006, (t1 - t0) * 0.25)
    ts = [(t0, -0.006), (t0, thick * 0.5), (t0 + e, thick)] + [(t0 + (t1 - t0) * i / rows, thick) for i in range(1, rows)] + [(t1 - e, thick), (t1, thick * 0.5), (t1, -0.006)]
    part.solid([[surface.at(2 * math.pi * i / around, t, lift) for i in range(around)] for t, lift in ts], mat, closed=True)


def block(part, frame, size, mat, bevel=0.008, corner=0.010, taper=1.0, shift=(0, 0, 0), sides=3, puff=0.0, back=0.006):
    """Bulto de esquinas redondas apoyado en `frame`: ancho, alto y cuanto sale."""
    p, right, up, out = frame
    p = p + right * shift[0] + up * shift[1] + out * shift[2]
    w, h, d = size

    def loop(depth, inset, grow=1.0):
        x, y = (w / 2 - inset) * grow, (h / 2 - inset) * grow
        r = min(corner, x * 0.95, y * 0.95)
        pts = []
        for cx, cy, start in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
            for k in range(sides):
                a = (start + k / (sides - 1)) * math.pi / 2
                pts.append(p + right * (cx * (x - r) + r * math.cos(a)) + up * (cy * (y - r) + r * math.sin(a)) + out * depth)
        return pts

    rows = [loop(-back, 0), loop(d * 0.5, 0, 1 + puff), loop(d - bevel, bevel * 0.15, taper), loop(d, bevel, taper)]
    ids = part.solid(rows, mat, closed=True)
    part.lid(ids[-1], mat)


def pouch(surface, a, t, size, flap=0.42, magazine=False, hold=None, lift=0.0):
    """Portacargador: bolsillo, tapa con hebilla y, si se ve, el cargador."""
    frame = surface.frame(a, t)
    part = Part(hold or "rigid", frame[0].z)
    w, h, d = size
    block(part, frame, size, CLOTH, puff=0.03, shift=(0, 0, lift))
    if magazine:
        block(part, frame, (w * 0.74, h * 0.62, d * 0.58), RUBBER, bevel=0.004, corner=0.006, shift=(0, h * 0.36, lift + d * 0.16))
        block(part, frame, (w * 0.30, h * 0.62, 0.006), WEB, bevel=0.002, corner=0.003, shift=(0, h * 0.24, lift + d * 0.86))
    else:
        block(part, frame, (w * 1.05, h * flap, d + 0.007), CLOTH, bevel=0.006, corner=0.008, shift=(0, h * (0.5 - flap / 2) + 0.004, lift))
        block(part, frame, (w * 0.26, h * flap * 0.75, 0.007), WEB, bevel=0.002, corner=0.003, shift=(0, h * (0.5 - flap * 0.85), lift + d + 0.004))
    return part


def strap(part, path, half, thick, mat, out=None):
    part.tube(path, [lambda a: half * abs(math.cos(a)) + thick] * len(path), 8, mat)


def shoulder_path(x_front, x_back, lift, low=1.40, back_low=1.40):
    """Del pecho a la espalda por arriba del hombro, apoyado en la tela."""
    path = []
    for i in range(17):
        k = i / 16
        x = x_front + (x_back - x_front) * k
        a = math.radians(200 * k - 10)
        o = Vector((x, 0.045, low))
        d = Vector((0, -math.cos(a), math.sin(a)))
        hit, where, _, _ = body.ray_cast(o + d * 0.5, -d, distance=0.5)
        if hit:
            path.append(where + d * lift)
    for _ in range(3):
        path = [path[0]] + [(a + b * 2 + c) / 4 for a, b, c in zip(path, path[1:], path[2:])] + [path[-1]]
    return path


def tape(part, path, side, half, thick, mat):
    """Cinta plana y ancha a lo largo de `side`: las correas de los hombros."""
    rows = []
    for i, p in enumerate(path):
        way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        out = way.cross(side).normalized()
        out = out if out.dot(p - Vector((p.x, 0.045, 1.38))) > 0 else -out
        rows.append([p + side * (half * x) + out * (thick * y) for x, y in ((-1, -0.9), (-1, 0.55), (-0.8, 1), (0.8, 1), (1, 0.55), (1, -0.9))])
    part.solid(rows, mat)


# 3. Cabeza.
EYES = 1.666


def balaclava(top, slit):
    """Lana ajustada desde el cuello; `slit` = abertura de los ojos (abajo, arriba y medio ancho en radianes)."""
    part = Part("skin")
    around = 40
    low, high, half = slit
    levels = [1.464, 1.484, 1.500, 1.515, 1.527, 1.535, 1.546, 1.562, 1.580, 1.600, 1.622, low]
    if top > high:
        levels += [EYES, high] + [high + (top - high) * k / 3 for k in (1, 2, 3)]
    thick = lambda t, a: 0.0055 + 0.006 * math.exp(-((t - 1.512) / 0.014) ** 2) * (1 + 0.5 * math.sin(3 * a + 1))
    point = lambda t, i, lift=0.0: head.at(2 * math.pi * i / around, t, thick(t, 2 * math.pi * i / around) + lift)
    ids = [[part.vert(point(t, i), (0, 0), UP) for i in range(around)] for t in levels]
    open_at = lambda i: min(i, around - i) * 2 * math.pi / around <= half + 1e-6
    for j in range(len(levels) - 1):
        for i in range(around):
            if top > high and low - 1e-6 <= levels[j] < high - 1e-6 and open_at(i) and open_at((i + 1) % around):
                continue
            part.face((ids[j][i], ids[j][(i + 1) % around], ids[j + 1][(i + 1) % around], ids[j + 1][i]), KNIT)
    # El borde de la abertura es un rollito, para que la tela tenga grosor.
    n = int(half / (2 * math.pi / around) + 1e-6)
    if top > high:
        edge = [point(low, i) for i in range(-n, n + 1)] + [point(EYES, n)] + [point(high, i) for i in range(n, -n - 1, -1)] + [point(EYES, -n), point(low, -n), point(low, 1 - n)]
        part.tube(edge, [0.0042] * len(edge), 6, KNIT, cap=False)
    else:
        edge = [point(low, i) for i in range(around + 2)]
        part.tube(edge, [0.0045] * len(edge), 6, KNIT, cap=False)


HEAD_MIDDLE = Vector((0, -0.018, 1.660))


class Dome:
    """Casco o gorra: elipsoide alrededor de la cabeza. `a` desde el frente, `t` = inclinacion en radianes."""

    def __init__(self, x, front, back, z, middle=HEAD_MIDDLE):
        self.x, self.fore, self.back, self.z, self.middle = x, front, back, z, middle

    def at(self, a, t, lift=0.0):
        d = Vector((math.sin(a) * math.cos(t), -math.cos(a) * math.cos(t), math.sin(t)))
        y = self.fore if d.y < 0 else self.back
        r = 1 / math.sqrt((d.x / self.x) ** 2 + (d.y / y) ** 2 + (d.z / self.z) ** 2)
        return self.middle + d * (r + lift)

    def frame(self, a, t):
        p = self.at(a, t)
        up = (self.at(a, t + 0.05) - self.at(a, t - 0.05)).normalized()
        across = (self.at(a + 0.05, t) - self.at(a - 0.05, t)).normalized()
        out = across.cross(up)
        out = (out if out.dot(p - self.middle) > 0 else -out).normalized()
        return p, up.cross(out).normalized(), up, out


def shell(part, dome, edge, mat, around=40, rows=9, lip=0.007, depth=0.028):
    """Cascaron con borde: `edge(a)` = inclinacion del borde de abajo. Por adentro sube un poco, asi no se ve hueco."""
    angles = [2 * math.pi * i / around for i in range(around)]
    lines = [[dome.at(a, edge(a) + depth / 0.13, -lip - 0.004) for a in angles], [dome.at(a, edge(a) + 0.02, -lip) for a in angles], [dome.at(a, edge(a), -lip * 0.4) for a in angles]]
    for r in range(rows):
        lines.append([dome.at(a, edge(a) + 0.02 + (math.pi / 2 - edge(a) - 0.02) * (r / rows) ** 0.9) for a in angles])
    ids = part.solid(lines, mat, closed=True)
    part.lid(ids[-1], mat)


def wave(points):
    """Interpola suave entre pares (angulo en grados, valor), igual de los dos lados."""
    xs, ys = zip(*points)
    def f(a):
        a = abs(math.degrees(math.atan2(math.sin(a), math.cos(a))))
        for x0, x1, y0, y1 in zip(xs, xs[1:], ys, ys[1:]):
            if a <= x1:
                k = (a - x0) / (x1 - x0)
                return y0 + (y1 - y0) * k * k * (3 - 2 * k)
        return ys[-1]
    return f


def earcups(dome_x, z=1.652, y=0.004, size=(0.052, 0.074, 0.030)):
    part = Part("Head")
    for s in (-1, 1):
        frame = (Vector((s * dome_x, y, z)), Vector((0, -s, 0)), UP, Vector((s, 0, 0)))
        block(part, frame, size, RUBBER, bevel=0.010, corner=0.022, back=0.030, sides=4)
        block(part, frame, (size[0] * 0.66, size[1] * 0.66, 0.006), PLATE, bevel=0.003, corner=0.014, shift=(0, 0, size[2]))
    return part


if LOOKOUT:
    balaclava(0, (1.640, 1.640, 0))
    # Gorra de visera blanda, con el vuelo de atras mas bajo.
    cap = Dome(0.103, 0.121, 0.126, 0.135, Vector((0, -0.020, 1.665)))
    cap.hem = wave([(0, 0.26), (60, 0.20), (110, -0.02), (180, -0.20)])
    part = Part("Head")
    around, crown = 40, 1.792
    lines = []
    # Vincha, costado casi derecho, y la copa chata que se hunde apenas.
    for up, wide in [(0, -0.006), (0, 0.004), (0.004, 0.006), (0.026, 0.006), (0.029, 0.003)]:
        lines.append([cap.at(2 * math.pi * i / around, cap.hem(2 * math.pi * i / around), wide) + UP * up for i in range(around)])
    for k, shrink in ((0.35, 1.0), (0.7, 0.99), (0.93, 0.97), (1.0, 0.92), (0.99, 0.62), (0.97, 0.30)):
        row = []
        for i in range(around):
            a = 2 * math.pi * i / around
            low = cap.at(a, cap.hem(a), 0.003) + UP * 0.029
            wide = Vector((math.sin(a) * 0.106, -0.018 - math.cos(a) * (0.120 if math.cos(a) > 0 else 0.124), 0))
            p = Vector(((low.x if k < 0.5 else wide.x) * shrink, (low.y + 0.018 if k < 0.5 else wide.y + 0.018) * shrink - 0.018, low.z + (crown + 0.008 * math.cos(a) - low.z) * k))
            row.append(p + (p - HEAD_MIDDLE).normalized() * 0.005 * noise.noise(p * 34))
        lines.append(row)
    part.lid(part.solid(lines, CLOTH, closed=True)[-1], CLOTH)
    rows = []
    for k, (reach, low) in enumerate(((0, 0), (0.35, 0.002), (0.7, 0.007), (1.0, 0.015), (1.0, 0.019), (0.7, 0.012), (0.35, 0.007), (0, 0.005))):
        row = []
        for i in range(15):
            a = math.radians(-68 + 136 * i / 14)
            p = cap.at(a, cap.hem(a) + 0.03, 0.002)
            out = Vector((math.sin(a) * 0.45, -math.cos(a) ** 0.6, 0))
            row.append(p + out * (0.066 * reach * math.cos(a * 1.25) ** 0.5) - UP * (low + 0.014 * reach * (math.sin(a) ** 2)))
        rows.append(row)
    part.solid(rows, CLOTH)
    earcups(0.100)
    arc = Part("Head")
    path = [Vector((math.sin(a) * 0.117, 0.006, 1.672 + math.cos(a) * 0.134)) for a in np.radians(np.linspace(-92, 92, 19))]
    arc.tube(path, [0.0055] * len(path), 6, RUBBER)
    # Microfono del auricular.
    path = [Vector((0.112, -0.012, 1.636)), Vector((0.108, -0.055, 1.612)), Vector((0.082, -0.105, 1.597)), Vector((0.045, -0.136, 1.594))]
    arc.tube(path, [0.003] * 4, 6, RUBBER)
    arc.tube([path[-1] + Vector((0.012, 0.004, 0)), path[-1] - Vector((0.012, 0.004, 0))], [0.007] * 2, 8, RUBBER)

if SOLDIER or HEAVY:
    balaclava(1.72, (1.645, 1.690, math.radians(54)))
    grow = 0.010 if HEAVY else 0.0
    helmet = Dome(0.117 + grow, 0.137 + grow, 0.134 + grow, 0.143 + grow)
    rim = wave([(0, 0.40), (45, 0.36), (75, 0.12), (100, -0.24), (180, -0.36)]) if SOLDIER else wave([(0, 0.40), (50, 0.34), (75, -0.10), (100, -0.52), (180, -0.60)])
    part = Part("Head")
    shell(part, helmet, rim, PLATE)
    trim = [helmet.at(2 * math.pi * i / 40, rim(2 * math.pi * i / 40), 0.0) for i in range(42)]
    part.tube(trim, [0.0042] * 42, 6, RUBBER, cap=False)
    # Rieles, soporte de adelante y velcro.
    for s in (-1, 1):
        for k in range(4):
            block(part, helmet.frame(s * math.radians(78 + 11 * k), 0.36), (0.026, 0.020, 0.011), RUBBER, bevel=0.003, corner=0.004)
    block(part, helmet.frame(0, 0.66), (0.044, 0.046, 0.013), RUBBER, bevel=0.004, corner=0.006)
    if SOLDIER:
        # Antiparras subidas al casco, con su elastico.
        for width, height, deep, mat in ((0.158, 0.064, 0.028, RUBBER), (0.140, 0.048, 0.033, LENS)):
            rows = []
            for y, d in ((-1.0, -0.006), (-1.0, deep * 0.7), (-0.86, deep), (0, deep + 0.004), (0.86, deep), (1.0, deep * 0.7), (1.0, -0.006)):
                rows.append([helmet.at(x * width / 0.27, 0.60 + y * height / 0.29 * (0.86 + 0.14 * math.cos(x * 3)), d * (1 if 0 < i < 10 else 0.2)) for i, x in enumerate(np.linspace(-1, 1, 11))])
            part.solid(rows, mat)
        belt = [helmet.at(a, 0.60 - 0.42 * (1 - math.cos(a)) / 2, 0.003) for a in np.linspace(0.5, 2 * math.pi - 0.5, 28)]
        strap(part, belt, 0.0, 0.004, WEB)
        for row in (-0.009, 0.009):
            strap(part, [p + UP * row for p in belt], 0.0, 0.004, WEB)
        earcups(0.104, 1.640, 0.006, (0.048, 0.066, 0.024))
        # Barbijo: baja pegado a la cara y pasa por debajo del menton.
        chin = Part("Head")
        half = [(82, 1.665), (76, 1.640), (69, 1.615), (60, 1.590), (47, 1.570), (32, 1.558), (16, 1.553)]
        path = [head.at(math.radians(-a), z, 0.0095) for a, z in half] + [head.at(0, 1.552, 0.0095)] + [head.at(math.radians(a), z, 0.0095) for a, z in reversed(half)]
        strap(chin, path, 0.005, 0.0022, WEB)
    else:
        # Careta blindada: placa que tapa toda la cara, con una ventana angosta de vidrio oscuro.
        mask = Part("Head")

        def face(a, z, lift=0.0):
            """Curva por delante de la nariz; arriba y a los costados se pega al casco."""
            fit = math.sqrt(1 - min(max((z - HEAD_MIDDLE.z) / helmet.z, 0), 0.95) ** 2)
            x = min(0.126, helmet.x * fit + 0.006)
            y = min(0.143 - 0.016 * min(max((1.640 - z) / 0.09, 0), 1), helmet.fore * fit + 0.007)
            return Vector((math.sin(a) * (x + lift), -0.018 - math.cos(a) * (y + lift), z))

        chin_line = wave([(0, 1.546), (40, 1.552), (85, 1.590)])
        rows = []
        for k, lift in ((0, -0.012), (0, 0.0), (0.04, 0.005), (0.25, 0.005), (0.45, 0.005), (0.62, 0.005), (0.80, 0.005), (0.96, 0.005), (1, 0.0), (1, -0.012)):
            rows.append([face(a, chin_line(a) + (1.738 - chin_line(a)) * k, lift - (0.016 if i in (0, 22) else 0)) for i, a in enumerate(np.radians([-88, *np.linspace(-88, 88, 21), 88]))])
        mask.solid(rows, PLATE)
        rows = []
        for y, lift in ((-1, 0.0), (-1, 0.010), (-0.8, 0.012), (0.8, 0.012), (1, 0.010), (1, 0.0)):
            rows.append([face(a, EYES + 0.002 + y * 0.025 * (1 if 0 < i < 14 else 0.6), lift) for i, a in enumerate(np.radians(np.linspace(-56, 56, 15)))])
        mask.solid(rows, LENS)
        for y in (-0.031, 0.035):
            mask.tube([face(a, EYES + y, 0.007) for a in np.radians(np.linspace(-62, 62, 15))], [0.006] * 15, 6, PLATE)
        for s in (-1, 1):
            hinge = face(s * math.radians(86), 1.700, 0.0)
            block(mask, (hinge, Vector((0, -s, 0)), UP, Vector((s, 0, 0))), (0.036, 0.036, 0.016), STEEL, bevel=0.004, corner=0.017, sides=4, back=0.02)
        # Respiraderos.
        for s in (-1, 1):
            for k in range(3):
                a = s * math.radians(20 + 9 * k)
                p = face(a, 1.594, 0.003)
                out = Vector((math.sin(a), -math.cos(a), 0))
                block(mask, (p, out.cross(UP) * -1, UP, out), (0.007, 0.030, 0.005), RUBBER, bevel=0.002, corner=0.003)


# 4. Torso.
def belt(z, half=0.022):
    part = Part("spine")
    band(part, torso, z - half, z + half, 0.009, WEB, around=40)
    block(part, torso.frame(0, z), (0.052, 0.050, 0.014), RUBBER, bevel=0.004, corner=0.006, shift=(0, 0, 0.006))


belt(0.985)
if LOOKOUT:
    # Pechera liviana: tres portacargadores chatos, correas en H y los prismaticos colgados.
    rig_part = Part("spine")
    sheet(rig_part, torso, 1.135, 1.245, lambda k: (math.radians(-66), math.radians(66)), 0.012, CLOTH, nu=14, nv=3)
    band(rig_part, torso, 1.165, 1.200, 0.006, WEB, around=40)
    for a in (-44, -15, 15, 44):
        pouch(torso, math.radians(a), 1.178, (0.064, 0.100, 0.026), lift=0.010)
    straps = Part("skin")
    for s in (-1, 1):
        path = [torso.at(s * math.radians(38), t, 0.007) for t in (1.235, 1.27, 1.31, 1.35)] + shoulder_path(s * 0.108, s * 0.092, 0.011)[1:-1] + [torso.at(math.pi - s * math.radians(26 - k * 8), t, 0.007) for k, t in enumerate((1.36, 1.30, 1.24, 1.19))]
        tape(straps, path, LEFT, 0.019, 0.004, WEB)
    glass = Part("rigid", 1.315)
    p, right, up, out = torso.frame(0, 1.315)
    for s in (-1, 1):
        o = p + right * (s * 0.032) + out * 0.036
        glass.tube([o + up * z for z in (0.052, 0.034, 0.030, -0.020, -0.026, -0.058)], [0.017, 0.018, 0.021, 0.021, 0.026, 0.026], 12, RUBBER)
        glass.tube([o - up * 0.0585, o - up * 0.060], [0.021, 0.021], 12, LENS)
        glass.tube([o + up * 0.0525, o + up * 0.054], [0.012, 0.012], 10, LENS)
    block(glass, (p + out * 0.030, right, up, out), (0.046, 0.034, 0.016), RUBBER)
    cord = Part("skin")
    for s in (-1, 1):
        path = [p + right * (s * 0.036) + out * 0.030 + up * 0.040] + [torso.at(s * math.radians(a), t, 0.008) for a, t in ((20, 1.385), (30, 1.415), (42, 1.440))] + [Vector((s * 0.062, -0.030, 1.492))]
        cord.tube(path, [0.0035] * len(path), 6, WEB)
    pouch(torso, math.radians(112), 1.035, (0.105, 0.125, 0.050))
    pouch(torso, math.radians(-118), 1.030, (0.085, 0.110, 0.045))
else:
    deep = 0.040 if HEAVY else 0.026
    top = 1.432
    front_side = lambda k: 62 - 20 * max(0, (k - 0.55) / 0.45) ** 1.3 if SOLDIER else 68 - 18 * max(0, (k - 0.6) / 0.4) ** 1.3
    plates = Part("spine")
    for turn in (0, math.pi):
        half = lambda k, turn=turn: math.radians(front_side(k)) * (1 if turn == 0 else 1.02)
        sheet(plates, torso, 1.075 if SOLDIER else 1.030, top, lambda k, h=half, c=turn: (c - h(k), c + h(k)), deep, CLOTH, nu=12, nv=10, soft=0.020)
    # Faja que cierra los costados.
    sides = Part("spine")
    for s in (-1, 1):
        c = s * math.pi / 2
        sheet(sides, torso, 1.085, 1.235 if SOLDIER else 1.265, lambda k: (c - math.radians(44), c + math.radians(44)), 0.014 if SOLDIER else 0.026, CLOTH, nu=8, nv=4)
    straps = Part("skin")
    wide = 0.036 if HEAVY else 0.029
    for s in (-1, 1):
        path = shoulder_path(s * 0.105, s * 0.100, 0.012 if SOLDIER else 0.018)
        tape(straps, path, LEFT, wide, 0.011 if SOLDIER else 0.016, CLOTH)
    if SOLDIER:
        # Cinchas a lo ancho, cargadores, bolsillo del pecho y radio.
        webbing = Part("spine")
        for z in (1.125, 1.165, 1.205, 1.335):
            for turn in (0, math.pi):
                sheet(webbing, torso, z - 0.010, z + 0.010, lambda k, c=turn: (c - math.radians(56), c + math.radians(56)), deep + 0.003, WEB, nu=12, nv=1, soft=0.003, sink=-deep)
        for a in (-33, 0, 33):
            pouch(torso, math.radians(a), 1.150, (0.078, 0.125, 0.034), magazine=True, lift=deep - 0.004)
        pouch(torso, math.radians(-16), 1.300, (0.110, 0.080, 0.018), lift=deep - 0.004)
        block(Part("rigid", 1.31), torso.frame(math.radians(27), 1.305), (0.062, 0.040, 0.004), BAND, bevel=0.001, corner=0.003, shift=(0, 0.02, deep))
        pouch(torso, math.radians(90), 1.130, (0.085, 0.120, 0.036), lift=0.012)
        pouch(torso, math.radians(-92), 1.130, (0.080, 0.110, 0.040), lift=0.012)
        radio = Part("rigid", 1.33)
        frame = torso.frame(math.radians(180 - 34), 1.330)
        block(radio, frame, (0.062, 0.135, 0.034), CLOTH, shift=(0, 0, deep))
        block(radio, frame, (0.052, 0.050, 0.026), RUBBER, bevel=0.004, corner=0.006, shift=(0, 0.080, deep + 0.004))
        base = frame[0] + frame[3] * (deep + 0.018) + UP * 0.10 + frame[1] * 0.014
        radio.tube([base, base + UP * 0.03, base + Vector((0.002, 0.004, 0.13)), base + Vector((0.006, 0.014, 0.23))], [0.006, 0.0035, 0.003, 0.002], 6, RUBBER)
        back = Part("spine")
        sheet(back, torso, 1.110, 1.300, lambda k: (math.pi - math.radians(30), math.pi + math.radians(30)), lambda u, k: deep + 0.040 * (math.sin(math.pi * min(max(u, 0.04), 0.96)) ** 0.35), CLOTH, nu=8, nv=6, soft=0.018)
    else:
        # Placas de acero atornilladas sobre la tela, cuello alto y mochila de municion.
        steel = Part("spine")
        rounded = lambda k: 50 - 16 * max(0, (k - 0.62) / 0.38) ** 1.4
        for turn in (0, math.pi):
            sheet(steel, torso, 1.185, 1.405, lambda k, c=turn: (c - math.radians(rounded(k)), c + math.radians(rounded(k))), deep + 0.018, PLATE, nu=12, nv=8, soft=0.012, sink=-deep + 0.01)
        sheet(steel, torso, 1.045, 1.170, lambda k: (-math.radians(50), math.radians(50)), deep + 0.013, PLATE, nu=12, nv=4, soft=0.010, sink=-deep + 0.01)
        for a, z in ((-38, 1.215), (38, 1.215), (-26, 1.378), (26, 1.378), (-42, 1.062), (42, 1.062), (-42, 1.152), (42, 1.152)):
            block(Part("rigid", z), torso.frame(math.radians(a), z), (0.017, 0.017, 0.005), STEEL, bevel=0.0015, corner=0.0084, shift=(0, 0, deep + 0.016), sides=3)
        for a in (-24, 24):
            pouch(torso, math.radians(a), 1.105, (0.098, 0.115, 0.046), lift=deep + 0.008)
        for a in (90, -90):
            pouch(torso, math.radians(a), 1.150, (0.110, 0.135, 0.050), lift=0.022)
        block(Part("rigid", 1.34), torso.frame(math.radians(20), 1.335), (0.070, 0.034, 0.004), BAND, bevel=0.001, corner=0.003, shift=(0, 0, deep + 0.018))
        pack = Part("rigid", 1.24)
        frame = torso.frame(math.pi, 1.235)
        block(pack, frame, (0.240, 0.250, 0.105), CLOTH, bevel=0.022, corner=0.030, shift=(0, 0, deep + 0.012), sides=4)
        block(pack, frame, (0.252, 0.070, 0.112), CLOTH, bevel=0.016, corner=0.022, shift=(0, 0.098, deep + 0.012), sides=4)
        for x in (-0.070, 0.070):
            block(pack, frame, (0.026, 0.180, 0.122), WEB, bevel=0.004, corner=0.005, shift=(x, 0.020, deep + 0.004))
        collar = Part("bone", "spine_03")
        rows = []
        for z, lift in ((1.440, 0.030), (1.470, 0.040), (1.505, 0.044), (1.535, 0.046), (1.541, 0.040), (1.535, 0.032), (1.480, 0.024)):
            row = []
            for i in range(29):
                a = math.radians(38 + 284 * i / 28)
                r = 0.078 + lift
                row.append(Vector((math.sin(a) * r * 1.12, 0.004 - math.cos(a) * r, z - 0.030 * max(0, -math.cos(a - math.pi)) * (1 if z > 1.5 else 0.3))))
            rows.append(row)
        collar.solid(rows, CLOTH)

# 5. Brazos y piernas.
for e, s in (("l", 1), ("r", -1)):
    arm, leg = limb[f"arm_{e}"], limb[f"leg_{e}"]
    band(Part("skin"), arm, 0.312, 0.392, 0.005, BAND, around=20)
    if HEAVY:
        part = Part("bone", f"upperarm_{e}")
        for t0, t1, lift, half in ((0.200, 0.305, 0.030, 92), (0.285, 0.375, 0.022, 84)):
            sheet(part, arm, t0, t1, lambda k, h=half: (-math.radians(h), math.radians(h)), lambda u, k, l=lift: l + 0.008 * math.sin(math.pi * u), PLATE, nu=10, nv=3, soft=0.010)
        part = Part("bone", f"lowerarm_{e}")
        sheet(part, arm, 0.520, 0.690, lambda k: (-math.radians(82 - 14 * k), math.radians(82 - 14 * k)), 0.014, PLATE, nu=8, nv=4, soft=0.010)
        part = Part("bone", f"thigh_{e}")
        sheet(part, leg, 0.640, 0.840, lambda k: (-math.radians(30), math.radians(100)), 0.018, PLATE, nu=10, nv=5, soft=0.012)
        for t in (0.665, 0.735):
            band(part, leg, t - 0.013, t + 0.013, 0.006, WEB, around=24)
        part = Part("bone", f"calf_{e}")
        sheet(part, leg, 0.200, 0.425, lambda k: (-math.radians(40 + 6 * k), math.radians(66 + 12 * k)), 0.015, PLATE, nu=8, nv=5, soft=0.012)
        for t in (0.245, 0.375):
            band(part, leg, t - 0.012, t + 0.012, 0.006, WEB, around=24)
    if SOLDIER or HEAVY:
        # Rodillera y correa siguen a la tela: con la rodilla doblada, un solo hueso las deja en el aire.
        part = Part("skin")
        sheet(part, leg, 0.450, 0.572, lambda k: (-math.radians(40), math.radians(62)), lambda u, k: 0.012 + 0.012 * math.sin(math.pi * min(max(u, 0), 1)) * math.sin(math.pi * min(max(k, 0), 1)), PLATE, nu=8, nv=5, soft=0.016)
        band(part, leg, 0.462, 0.480, 0.005, WEB, around=24)
if SOLDIER or LOOKOUT:
    leg = limb["leg_r"]
    part = Part("bone", "thigh_r")
    frame = leg.frame(math.radians(88), 0.745)
    block(part, frame, (0.070, 0.165, 0.034), CLOTH, taper=0.94)
    block(part, frame, (0.032, 0.075, 0.026), RUBBER, bevel=0.006, corner=0.008, shift=(-0.012, 0.100, 0.004))
    for t in (0.680, 0.740):
        band(part, leg, t - 0.012, t + 0.012, 0.005, WEB, around=24)


# 6. Todo a una malla con los huesos del cuerpo.
def nearest_weights(obj):
    only(obj)
    mod = obj.modifiers.new("w", "DATA_TRANSFER")
    mod.object = body
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.datalayout_transfer(modifier="w")
    bpy.ops.object.modifier_apply(modifier="w")


def weigh(obj, part):
    if part.hold == "skin":
        nearest_weights(obj)
        return
    for v in obj.data.vertices:
        if part.hold in ("spine", "rigid"):
            mine = spine(v.co.z if part.hold == "spine" else part.anchor)
        else:
            mine = {part.anchor if part.hold == "bone" else part.hold: 1.0}
        for bone, w in mine.items():
            if w > 0.01:
                (obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)).add([v.index], w, "REPLACE")


objects = []
for i, part in enumerate(parts):
    obj = part.build(f"part{i}", [f"m{k}" for k in range(8)])
    obj.data.color_attributes.remove(obj.data.color_attributes[0])
    bpy.context.view_layer.update()
    weigh(obj, part)
    only(obj)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0002)
    bpy.ops.mesh.dissolve_degenerate(threshold=0.0002)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    objects.append(obj)
bpy.ops.object.select_all(action="DESELECT")
for o in objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = gear = objects[0]
bpy.ops.object.join()
gear.data.validate()
gear.name = gear.data.name = "LOD0"
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(48))
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, scale_to_bounds=False)
bpy.ops.uv.select_all(action="SELECT")
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=3 / SIDE, rotate=True)
bpy.ops.object.mode_set(mode="OBJECT")
print("TRIS antes", RANK, triangles(gear))


# 7. Una sola textura horneada: tela o pintura, sombra de los rincones, bordes gastados y mugre.
def source(name):
    stem = os.path.join(BODY, f"{name}.color")
    img = bpy.data.images.load(next(p for p in (stem + ".png", stem + ".jpg") if os.path.exists(p)), check_existing=True)
    img.colorspace_settings.name = "Non-Color"
    return img


SWATCH = {"cordura": "canvas", "wool": "knit", "paint": None}
to_linear = lambda c: tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
targets = {}
for kind in ("color", "orm", "normal"):
    targets[kind] = bpy.data.images.new(kind, SIDE, SIDE, float_buffer=True)
    targets[kind].colorspace_settings.name = "Non-Color"
baking = []
for k in range(8):
    swatch, metres, rough, metal, bump, wear = FINISH[k]
    mat = bpy.data.materials[f"m{k}"]
    nt = mat.node_tree
    nt.nodes.clear()
    node = lambda kind, **values: [n := nt.nodes.new(kind), [setattr(n, a, v) for a, v in values.items()]][0]
    link = nt.links.new

    def maths(op, a, b, c=None):
        n = node("ShaderNodeMath", operation=op, use_clamp=op == "MULTIPLY_ADD" or op == "SMOOTH_MIN")
        for slot, value in zip(n.inputs, (a, b, c)):
            if value is None:
                continue
            if isinstance(value, (int, float)):
                slot.default_value = value
            else:
                link(value, slot)
        return n.outputs[0]

    where = node("ShaderNodeTexCoord").outputs["Object"]
    clouds = node("ShaderNodeTexNoise")
    clouds.inputs["Scale"].default_value, clouds.inputs["Detail"].default_value = 14, 6
    link(where, clouds.inputs["Vector"])
    fine = node("ShaderNodeTexNoise")
    fine.inputs["Scale"].default_value, fine.inputs["Detail"].default_value = 90, 4
    link(where, fine.inputs["Vector"])
    if SWATCH[swatch]:
        scale = node("ShaderNodeMapping")
        scale.inputs["Scale"].default_value = (1 / metres,) * 3
        link(where, scale.inputs["Vector"])
        tile = node("ShaderNodeTexImage", image=source(SWATCH[swatch]), projection="BOX", projection_blend=0.3)
        link(scale.outputs[0], tile.inputs["Vector"])
        average = float(pixels(tile.image)[..., :3].mean())
        grey = node("ShaderNodeRGBToBW")
        grain = maths("DIVIDE", grey.outputs[0], average)
        link(tile.outputs[0], grey.inputs[0])
    else:
        # Rayones largos y golpes sobre la pintura.
        long = node("ShaderNodeMapping")
        long.inputs["Scale"].default_value = (9, 9, 60)
        long.inputs["Rotation"].default_value = (0.5, 0.9, 0)
        link(where, long.inputs["Vector"])
        scratch = node("ShaderNodeTexNoise")
        scratch.inputs["Scale"].default_value, scratch.inputs["Detail"].default_value = 3, 8
        link(long.outputs[0], scratch.inputs["Vector"])
        grain = maths("MULTIPLY_ADD", scratch.outputs[0], 0.7, maths("MULTIPLY_ADD", fine.outputs[0], 0.4, 0.45))
    corner = node("ShaderNodeAmbientOcclusion", samples=12)
    corner.inputs["Distance"].default_value = 0.05
    shade = maths("POWER", corner.outputs["AO"], 1.3)
    # Un borde es donde la normal redondeada se aparta de la de verdad.
    soft = node("ShaderNodeBevel", samples=6)
    soft.inputs["Radius"].default_value = 0.005
    plain = node("ShaderNodeNewGeometry")
    dot = node("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    link(soft.outputs[0], dot.inputs[0])
    link(plain.outputs["Normal"], dot.inputs[1])
    edge = maths("MULTIPLY_ADD", maths("SUBTRACT", 1.0, dot.outputs["Value"]), 7.0, maths("MULTIPLY_ADD", fine.outputs[0], 1.6, -1.05))
    worn = maths("MULTIPLY", maths("MINIMUM", maths("MAXIMUM", edge, 0.0), 1.0), wear)
    worn = maths("MULTIPLY", worn, maths("GREATER_THAN", shade, 0.35))
    # Color: tono por grano, por rincon, con manchas; el borde muestra lo de abajo.
    tone = node("ShaderNodeRGB")
    tone.outputs[0].default_value = (*to_linear(TONES[k]), 1)
    under = node("ShaderNodeRGB")
    under.outputs[0].default_value = (*(to_linear((0.50, 0.50, 0.49)) if swatch == "paint" and k not in (RUBBER, LENS) else tuple(min(1, 2.1 * c + 0.012) for c in to_linear(TONES[k]))), 1)
    value = maths("MULTIPLY", maths("MULTIPLY", grain, maths("MULTIPLY_ADD", shade, 0.62, 0.38)), maths("MULTIPLY_ADD", clouds.outputs[0], 0.90, 0.52) if k != LENS else 1.0)
    lit = node("ShaderNodeVectorMath", operation="SCALE")
    link(tone.outputs[0], lit.inputs[0])
    link(value, lit.inputs["Scale"])
    mix = node("ShaderNodeMix", data_type="RGBA")
    link(worn, mix.inputs["Factor"])
    link(lit.outputs[0], mix.inputs["A"])
    link(under.outputs[0], mix.inputs["B"])
    pack = node("ShaderNodeCombineColor")
    link(shade, pack.inputs[0])
    link(maths("MULTIPLY_ADD", clouds.outputs[0], 0.30 if k != LENS else 0.05, rough - 0.15 if k != LENS else rough), pack.inputs[1])
    link(maths("MULTIPLY_ADD", worn, 0.7 if swatch == "paint" and k not in (RUBBER, LENS) else 0.0, metal), pack.inputs[2])
    raised = node("ShaderNodeBump")
    raised.inputs["Strength"].default_value, raised.inputs["Distance"].default_value = bump, 0.0015
    link(grain, raised.inputs["Height"])
    link(soft.outputs[0], raised.inputs["Normal"])
    glow = node("ShaderNodeEmission")
    surface = node("ShaderNodeBsdfDiffuse")
    link(raised.outputs[0], surface.inputs["Normal"])
    out = node("ShaderNodeOutputMaterial")
    target = node("ShaderNodeTexImage")
    nt.nodes.active = target
    baking.append((nt, mix.outputs["Result"], pack.outputs[0], glow, surface, out, target))
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 16
scene.render.bake.margin = 8
only(gear)
for kind in ("color", "orm", "normal"):
    for nt, color, orm, glow, surface, out, target in baking:
        target.image = targets[kind]
        if kind != "normal":
            nt.links.new(color if kind == "color" else orm, glow.inputs[0])
        nt.links.new((surface if kind == "normal" else glow).outputs[0], out.inputs[0])
    bpy.ops.object.bake(type="NORMAL" if kind == "normal" else "EMIT")
    data = pixels(targets[kind])[..., :3].copy()
    if kind == "color":
        data = np.where(data <= 0.0031308, data * 12.92, 1.055 * np.maximum(data, 1e-6) ** (1 / 2.4) - 0.055)
    save_pixels(np.clip(data, 0, 1), os.path.join(OUT, f"gear.{kind}.png"), "sRGB" if kind == "color" else "Non-Color")

# 8. Niveles.
gear.data.materials.clear()
one = bpy.data.materials.new("gear")
one.use_nodes = True
gear.data.materials.append(one)
gear.data.polygons.foreach_set("material_index", [0] * len(gear.data.polygons))
levels = [decimate(gear, LODS[0])]
levels += [decimate(duplicate(gear, f"LOD{i}"), LODS[i]) for i in (1, 2)]
for obj in levels:
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "guard.blend"), copy=True)
bpy.data.objects.remove(body)
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
rig.data.pose_position = "POSE"
rig.rotation_mode = "XYZ"
rig.rotation_euler = (0, 0, math.pi)
print("TRIS guardia", RANK, [triangles(o) for o in levels])
export(os.path.join(OUT, "guard.glb"), colors=False, animations=False)
