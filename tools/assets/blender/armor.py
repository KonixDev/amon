"""La armadura del guardia pesado: casco cerrado con careta, placas de acero y protecciones, a medida sobre su uniforme.

    blender -b -P armor.py -- <uniforme> <salida> <persona> <telas>

`uniforme` = carpeta de `outfits.py heavy` (sin cabeza); `persona`, la de `people.py` de donde sale la cabeza que va adentro del
casco; `telas`, `canvas.color.*` y `knit.color.*`. La armadura queda en una malla con un solo material y se junta con el uniforme."""
import math
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import Builder, cli, decimate, duplicate, export, only, pixels, save_pixels, triangles
from skeleton import hang

UNIFORM, OUT, PERSON, CLOTHS = cli()
SIDE = 1024
LODS = (5200, 1500, 420)
# Tela y brillo de cada material: textura, tono (sRGB), metros por repeticion, rugosidad, metal, relieve, desgaste.
CLOTH, PLATE, STEEL, RUBBER, LENS, KNIT, BAND, WEB = range(8)
TONES = {
    CLOTH: (0.135, 0.14, 0.145), PLATE: (0.300, 0.312, 0.322), KNIT: (0.10, 0.10, 0.105), WEB: (0.21, 0.215, 0.22),
    STEEL: (0.42, 0.42, 0.42), RUBBER: (0.085, 0.085, 0.085), LENS: (0.05, 0.06, 0.07), BAND: (0.42, 0.10, 0.07),
}
FINISH = {
    CLOTH: ("cordura", 0.075, 0.90, 0.0, 0.5, 0.35), WEB: ("cordura", 0.06, 0.86, 0.0, 0.6, 0.30), BAND: ("cordura", 0.10, 0.88, 0.0, 0.5, 0.25),
    KNIT: ("wool", 0.12, 0.95, 0.0, 0.8, 0.0), PLATE: ("paint", 0.35, 0.58, 0.0, 0.15, 1.0), STEEL: ("paint", 0.25, 0.45, 0.9, 0.15, 0.6),
    RUBBER: ("paint", 0.20, 0.80, 0.0, 0.1, 0.3), LENS: ("paint", 0.40, 0.22, 1.0, 0.0, 0.0),
}

bpy.ops.wm.open_mainfile(filepath=os.path.join(UNIFORM, "body.blend"))
uniform = [bpy.data.objects[f"LOD{i}"] for i in range(3)]
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
rig.data.pose_position = "REST"
rig.rotation_euler = (0, 0, 0)


def skull():
    """La cabeza de la persona, sin pelo, y a qué altura mira."""
    with bpy.data.libraries.load(os.path.join(PERSON, "body.blend")) as (_, here):
        here.objects = ["LOD0"]
    obj = here.objects[0]
    bpy.context.scene.collection.objects.link(obj)
    names = [m.name.split(".")[0] for m in obj.data.materials]
    layer = obj.data.uv_layers[0].data
    eyes = [obj.data.vertices[v].co.z for p in obj.data.polygons if names[p.material_index] == "head" and min(layer[i].uv.x + layer[i].uv.y for i in p.loop_indices) > 1.69 for v in p.vertices]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] != "head"], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    return obj, sum(eyes) / len(eyes)


# Donde se apoya todo: el uniforme con la cabeza puesta.
head_only, EYES = skull()
body = duplicate(uniform[0], "measure")
bpy.ops.object.select_all(action="DESELECT")
for o in (head_only, body):
    o.parent = None
    o.modifiers.clear()
    o.matrix_world = Matrix.Identity(4)
    o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
bpy.context.view_layer.update()
print("OJOS", round(EYES, 3))


def tall(z):
    """La careta se dibujó para una persona con los ojos a 1,666 m: del cuello para arriba, a la medida de esta."""
    return z if z < 1.50 else 1.50 + (z - 1.50) * (EYES - 1.50) / 0.166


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
torso = Surface(lambda t: Vector((0, 0.022, t)), FRONT, LEFT, 0.90, 1.47, 0.30, blur=4)
head = Surface(lambda t: Vector((0, -0.020 + 0.010 * (t - tall(1.62)) / 0.1, t)), FRONT, LEFT, 1.455, tall(1.75), 0.155, blur=2, cells=(80, 60))
# El cuello del pasamontanas va por adentro del de la campera.
for j, z in enumerate(np.linspace(1.455, tall(1.75), 60)):
    head.table[j] = np.minimum(head.table[j], 0.070 + max(0, z - tall(1.522)) * 4)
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


# 3. Cabeza.

def balaclava(top, slit):
    """Lana ajustada desde el cuello; `slit` = abertura de los ojos (abajo, arriba y medio ancho en radianes)."""
    part = Part("skin")
    around = 40
    low, high, half = slit
    levels = [*map(tall, (1.464, 1.484, 1.500, 1.515, 1.527, 1.535, 1.546, 1.562, 1.580, 1.600, 1.622)), low]
    if top > high:
        levels += [EYES, high] + [high + (top - high) * k / 3 for k in (1, 2, 3)]
    thick = lambda t, a: 0.0055 + 0.006 * math.exp(-((t - tall(1.512)) / 0.014) ** 2) * (1 + 0.5 * math.sin(3 * a + 1))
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


HEAD_MIDDLE = Vector((0, -0.018, tall(1.660)))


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


balaclava(tall(1.72), (tall(1.645), tall(1.690), math.radians(54)))
helmet = Dome(0.127, 0.147, 0.144, 0.153)
rim = wave([(0, 0.40), (50, 0.34), (75, -0.10), (100, -0.52), (180, -0.60)])
part = Part("Head")
shell(part, helmet, rim, PLATE)
trim = [helmet.at(2 * math.pi * i / 40, rim(2 * math.pi * i / 40), 0.0) for i in range(42)]
part.tube(trim, [0.0042] * 42, 6, RUBBER, cap=False)
# Rieles, soporte de adelante y velcro.
for s in (-1, 1):
    for k in range(4):
        block(part, helmet.frame(s * math.radians(78 + 11 * k), 0.36), (0.026, 0.020, 0.011), RUBBER, bevel=0.003, corner=0.004)
block(part, helmet.frame(0, 0.66), (0.044, 0.046, 0.013), RUBBER, bevel=0.004, corner=0.006)
# Careta blindada: placa que tapa toda la cara, con una ventana angosta de vidrio oscuro.
mask = Part("Head")

def face(a, z, lift=0.0):
    """Curva por delante de la nariz; arriba y a los costados se pega al casco."""
    fit = math.sqrt(1 - min(max((z - HEAD_MIDDLE.z) / helmet.z, 0), 0.95) ** 2)
    x = min(0.126, helmet.x * fit + 0.006)
    y = min(0.143 - 0.016 * min(max((tall(1.640) - z) / 0.09, 0), 1), helmet.fore * fit + 0.007)
    return Vector((math.sin(a) * (x + lift), -0.018 - math.cos(a) * (y + lift), z))

chin_line = wave([(0, tall(1.546)), (40, tall(1.552)), (85, tall(1.590))])
rows = []
for k, lift in ((0, -0.012), (0, 0.0), (0.04, 0.005), (0.25, 0.005), (0.45, 0.005), (0.62, 0.005), (0.80, 0.005), (0.96, 0.005), (1, 0.0), (1, -0.012)):
    rows.append([face(a, chin_line(a) + (tall(1.738) - chin_line(a)) * k, lift - (0.016 if i in (0, 22) else 0)) for i, a in enumerate(np.radians([-88, *np.linspace(-88, 88, 21), 88]))])
mask.solid(rows, PLATE)
rows = []
for y, lift in ((-1, 0.0), (-1, 0.010), (-0.8, 0.012), (0.8, 0.012), (1, 0.010), (1, 0.0)):
    rows.append([face(a, EYES + 0.002 + y * 0.025 * (1 if 0 < i < 14 else 0.6), lift) for i, a in enumerate(np.radians(np.linspace(-56, 56, 15)))])
mask.solid(rows, LENS)
for y in (-0.031, 0.035):
    mask.tube([face(a, EYES + y, 0.007) for a in np.radians(np.linspace(-62, 62, 15))], [0.006] * 15, 6, PLATE)
for s in (-1, 1):
    hinge = face(s * math.radians(86), tall(1.700), 0.0)
    block(mask, (hinge, Vector((0, -s, 0)), UP, Vector((s, 0, 0))), (0.036, 0.036, 0.016), STEEL, bevel=0.004, corner=0.017, sides=4, back=0.02)
# Respiraderos.
for s in (-1, 1):
    for k in range(3):
        a = s * math.radians(20 + 9 * k)
        p = face(a, tall(1.594), 0.003)
        out = Vector((math.sin(a), -math.cos(a), 0))
        block(mask, (p, out.cross(UP) * -1, UP, out), (0.007, 0.030, 0.005), RUBBER, bevel=0.002, corner=0.003)


# 4. Torso: placas de acero atornilladas sobre el chaleco y cuello alto.
steel = Part("spine")
rounded = lambda k: 50 - 16 * max(0, (k - 0.62) / 0.38) ** 1.4
for turn in (0, math.pi):
    sheet(steel, torso, 1.205, 1.405, lambda k, c=turn: (c - math.radians(rounded(k)), c + math.radians(rounded(k))), 0.016, PLATE, nu=12, nv=8, soft=0.012)
for a, z in ((-38, 1.232), (38, 1.232), (-26, 1.378), (26, 1.378)):
    block(Part("rigid", z), torso.frame(math.radians(a), z), (0.017, 0.017, 0.005), STEEL, bevel=0.0015, corner=0.0084, shift=(0, 0, 0.015), sides=3)
collar = Part("bone", "spine_03")
rows = []
for z, out in ((1.440, 0.030), (1.470, 0.040), (1.505, 0.044), (1.535, 0.046), (1.541, 0.040), (1.535, 0.032), (1.480, 0.024)):
    row = []
    for i in range(29):
        a = math.radians(38 + 284 * i / 28)
        r = 0.078 + out
        row.append(Vector((math.sin(a) * r * 1.12, 0.004 - math.cos(a) * r, tall(z) - 0.030 * max(0, -math.cos(a - math.pi)) * (1 if z > 1.5 else 0.3))))
    rows.append(row)
collar.solid(rows, CLOTH)

# 5. Brazos y piernas.
for e, s in (("l", 1), ("r", -1)):
    arm, leg = limb[f"arm_{e}"], limb[f"leg_{e}"]
    band(Part("skin"), arm, 0.312, 0.392, 0.005, BAND, around=20)
    part = Part("bone", f"upperarm_{e}")
    for t0, t1, lift, half in ((0.200, 0.305, 0.030, 92), (0.285, 0.375, 0.022, 84)):
        sheet(part, arm, t0, t1, lambda k, h=half: (-math.radians(h), math.radians(h)), lambda u, k, l=lift: l + 0.008 * math.sin(math.pi * u), PLATE, nu=10, nv=3, soft=0.010)
    part = Part("bone", f"lowerarm_{e}")
    sheet(part, arm, 0.520, 0.690, lambda k: (-math.radians(82 - 14 * k), math.radians(82 - 14 * k)), 0.014, PLATE, nu=8, nv=4, soft=0.010)
    part = Part("bone", f"thigh_{e}")
    sheet(part, leg, 0.640, 0.840, lambda k: (-math.radians(30), math.radians(80)), 0.008, PLATE, nu=10, nv=5, soft=0.012)
    part = Part("bone", f"calf_{e}")
    sheet(part, leg, 0.200, 0.425, lambda k: (-math.radians(40 + 6 * k), math.radians(66 + 12 * k)), 0.015, PLATE, nu=8, nv=5, soft=0.012)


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
print("TRIS antes", triangles(gear))


# 7. Una sola textura horneada: tela o pintura, sombra de los rincones, bordes gastados y mugre.
def source(name):
    stem = os.path.join(CLOTHS, f"{name}.color")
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
# El uniforme se guardó horneando de una malla a otra.
scene.render.bake.use_selected_to_active = False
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
bpy.data.objects.remove(body)
done = []
for i, (cloth, armor) in enumerate(zip(uniform, levels)):
    cloth.parent = None
    cloth.modifiers.clear()
    cloth.matrix_world = Matrix.Identity(4)
    bpy.ops.object.select_all(action="DESELECT")
    armor.select_set(True)
    cloth.select_set(True)
    bpy.context.view_layer.objects.active = cloth
    bpy.ops.object.join()
    cloth.name = cloth.data.name = f"LOD{i}"
    done.append(cloth)
hang(rig, done)
rig.rotation_mode, rig.rotation_euler = "XYZ", (0, 0, math.pi)
print("TRIS heavy", [triangles(o) for o in done])
for file in os.listdir(UNIFORM):
    if file.endswith(".png"):
        shutil.copy(os.path.join(UNIFORM, file), OUT)
export(os.path.join(OUT, "guard.glb"), colors=False, animations=False)
