"""Armas, bolsa y piezas de madera. Frente del objeto = +Y de Blender = -Z en el juego."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import Builder, cli, copy_maps, decimate, export, join_all, material, only, reset, triangles, weld

SRC, OUT, NAME = cli()


def scan(source, keep=None):
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, source, "1k", f"{source}.gltf"))
    if keep:
        for o in list(bpy.data.objects):
            if o.type == "MESH" and not keep(o.name):
                bpy.data.objects.remove(o)
    obj = join_all()
    copy_maps(os.path.join(SRC, source, "1k", "textures"), OUT, source)
    obj.data.materials.clear()
    obj.data.materials.append(material(source))
    return obj


def move(obj, fn):
    """Mueve vertices y deja que las normales se recalculen."""
    for v in obj.data.vertices:
        v.co = fn(v.co.copy())
    obj.data.update()


def wrap(b, center, axis, rx, ry, turns, pitch, thick, mat, seed=0):
    """Tiento enroscado alrededor de un mango."""
    rng = random.Random(seed)
    axis = axis.normalized()
    s = axis.orthogonal().normalized()
    o = axis.cross(s)
    steps = int(turns * 12)
    path = []
    for i in range(steps + 1):
        a = i / 12 * 2 * math.pi
        k = 1 + rng.uniform(-0.03, 0.03)
        path.append(center + axis * (pitch * (i / 12 - turns / 2)) + s * math.cos(a) * rx * k + o * math.sin(a) * ry * k)
    b.tube(path, [thick] * len(path), 5, mat, v_scale=4, cap=False)


def pistol():
    obj = scan("service_pistol", lambda n: n.endswith("_a"))
    # El caño del escaneo mira a +X: se gira a +Y. Origen en el centro de la empuñadura.
    turn = Matrix.Rotation(math.pi / 2, 4, "Z")
    obj.data.transform(turn @ Matrix.Translation((0.02, 0, 0.005)))
    return obj


def hatchet():
    head = scan("rock_09")
    decimate(weld(head), 2400)

    def shape(p):
        # Largo del canto rodado hacia adelante, afinado hasta el filo.
        f = (p.y + 0.084) / 0.145
        thin = 1.25 - 1.12 * max(0, f - 0.35) / 0.65
        tall = 0.80 + 0.42 * f
        return Vector(((p.z - 0.016) * thin * 1.15, p.y * 1.12 + 0.045, 0.335 + p.x * tall * 1.15))
    move(head, shape)
    only(head)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    b = Builder()
    path, radii = [], []
    for i in range(23):
        t = i / 22
        z = -0.115 + 0.52 * t
        path.append(Vector((0.004 * math.sin(t * 5), 0.012 * math.sin(t * 3.4 + 0.4), z)))
        bulge = 0.0155 + 0.004 * math.exp(-t * 9) + 0.0022 * math.sin(t * 8) + (0.004 if t > 0.8 else 0)
        radii.append(lambda a, r=bulge, t=t: r * (1 + 0.14 * math.cos(2 * a) + 0.05 * math.sin(5 * a + t * 7)))
    b.tube(path, radii, 14, 0, v_scale=2, u_repeat=0.25)
    top = Vector((0, 0.008, 0.335))
    for sx, seed in ((0.75, 1), (-0.75, 2)):
        wrap(b, top, Vector((0, sx, 1)), 0.030, 0.027, 4.5, 0.0075, 0.0032, 1, seed)
    wrap(b, Vector((0, 0.006, 0.292)), Vector((0, 0, 1)), 0.0195, 0.0195, 4, 0.006, 0.003, 1, 3)
    wrap(b, Vector((0, 0.008, 0.0)), Vector((0, 0, 1)), 0.0185, 0.0185, 15, 0.0085, 0.0045, 1, 4)
    b.build("mango", ["wood", "hide"])
    return join_all()


def rock_tool():
    obj = scan("rock_07")
    decimate(weld(obj), 3000)
    co = np.array([v.co for v in obj.data.vertices])
    mid = Vector((co.min(0) + co.max(0)) / 2)
    move(obj, lambda p: (p - mid) * 0.46)
    return obj


def bow():
    b = Builder()
    half = 0.72

    def limb(s):
        t = abs(s)
        # Se curva hacia el arquero (-Y) y recurva en la punta.
        y = -0.20 * t ** 2.1 + 0.055 * max(0, t - 0.78) / 0.22
        return Vector((0.004 * math.sin(s * 9), y, s * half))
    n = 44
    path = [limb(i / n * 2 - 1) for i in range(n + 1)]
    radii = []
    for i in range(n + 1):
        t = abs(i / n * 2 - 1)
        w, d = 0.0165 * (1 - 0.62 * t ** 1.6), 0.0145 * (1 - 0.55 * t)
        if t < 0.12:
            w, d = 0.0145, 0.018
        knot = 1 + 0.05 * math.sin(i * 2.3)
        radii.append(lambda a, w=w * knot, d=d * knot: 1 / math.sqrt((math.cos(a) / w) ** 2 + (math.sin(a) / d) ** 2))
    b.tube(path, radii, 12, 0, v_scale=2, u_repeat=0.25)
    wrap(b, Vector((0, 0, 0)), Vector((0, 0, 1)), 0.0195, 0.0175, 15, 0.0098, 0.0052, 1, 5)
    for s in (-1, 1):
        wrap(b, limb(s * 0.955), limb(s) - limb(s * 0.9), 0.0085, 0.0085, 6, 0.004, 0.0022, 1, 6)
    a, z = limb(-0.955), limb(0.955)
    b.tube([a, a.lerp(z, 0.5), z], [0.0016] * 3, 6, 2, v_scale=4)
    b.build("LOD0", ["wood", "hide", "string"])
    return join_all()


def arrow():
    b = Builder()
    ln = 0.74
    b.tube([Vector((0, ln * i / 6, 0)) for i in range(7)], [0.0042] * 7, 8, 0, v_scale=2, u_repeat=0.1)
    # Punta de piedra tallada, con facetas.
    tip = Vector((0, ln + 0.062, 0))
    ring = [Vector((x, ln + y, z)) for x, y, z in ((0.0145, 0.004, 0), (0.004, 0.012, 0.0055), (-0.0145, 0.004, 0), (-0.004, 0.012, -0.0055))]
    back = Vector((0, ln - 0.014, 0))
    for i in range(4):
        p, q = ring[i], ring[(i + 1) % 4]
        for tri in ((p, q, tip), (q, p, back)):
            nrm = (tri[1] - tri[0]).cross(tri[2] - tri[0])
            if nrm.dot(sum(tri, Vector()) / 3 - Vector((0, ln + 0.015, 0))) < 0:
                tri, nrm = (tri[1], tri[0], tri[2]), -nrm
            b.face([b.vert(v, (0.5 + v.x * 8, 0.5 + v.y * 8), nrm) for v in tri], 2)
    wrap(b, Vector((0, ln - 0.012, 0)), Vector((0, 1, 0)), 0.0056, 0.0056, 5, 0.004, 0.0016, 1, 7)
    wrap(b, Vector((0, 0.135, 0)), Vector((0, 1, 0)), 0.005, 0.005, 3, 0.003, 0.0011, 1, 8)
    wrap(b, Vector((0, 0.022, 0)), Vector((0, 1, 0)), 0.005, 0.005, 3, 0.003, 0.0011, 1, 9)
    for k in range(3):
        d = Matrix.Rotation(k * 2 * math.pi / 3 + math.pi / 2, 3, "Y") @ Vector((1, 0, 0))
        side = d.cross(Vector((0, 1, 0)))
        prof = [(0.026, 0.004), (0.034, 0.018), (0.06, 0.0195), (0.095, 0.014), (0.13, 0.0045)]
        for sgn in (1, -1):
            for (y0, h0), (y1, h1) in zip(prof, prof[1:]):
                pts = [(0.003, y0), (h0, y0), (h1, y1), (0.003, y1)]
                ids = [b.vert(d * h + Vector((0, y, 0)) + side * 0.0003 * sgn, (y * 4, h * 6), side * sgn) for h, y in pts]
                quad = [Vector(b.verts[i]) for i in ids]
                if (quad[1] - quad[0]).cross(quad[2] - quad[0]).dot(side * sgn) < 0:
                    ids.reverse()
                b.face(ids, 3)
    b.build("LOD0", ["wood", "hide", "flint", "feather"])
    return join_all()


def loot_bag():
    b = Builder()
    prof = [(0.0, 0.0), (0.15, 0.004), (0.215, 0.035), (0.245, 0.10), (0.25, 0.17), (0.225, 0.245), (0.17, 0.31),
            (0.105, 0.352), (0.058, 0.378), (0.047, 0.392), (0.060, 0.412), (0.092, 0.442), (0.105, 0.468), (0.070, 0.462), (0.03, 0.43)]
    sides, rows, dist = 48, [], 0.0
    for i, (r, z) in enumerate(prof):
        if i:
            dist += math.dist(prof[i], prof[i - 1])
        row = []
        for s in range(sides + 1):
            a = 2 * math.pi * (s % sides) / sides
            d = Vector((math.cos(a), math.sin(a), 0))
            neck = math.exp(-((z - 0.385) / 0.07) ** 2)
            fold = 1 + neck * 0.20 * math.sin(a * 11 + 1.3 * math.sin(a * 3))
            lump = noise.noise(Vector((d.x * 1.6, d.y * 1.6, z * 7))) * 0.055 + noise.noise(Vector((d.x * 4, d.y * 4, z * 15 + 9))) * 0.018
            crease = -0.012 * abs(math.sin(a * 5 + z * 14)) * (1 - neck) * min(1, z * 10)
            rr = r * fold + (lump * (1 - 0.8 * neck) + crease) * min(1, r / 0.15)
            p = d * rr * Vector((1.12, 0.92, 1)).x + Vector((0, 0, max(0, z + (lump * 0.35 if 0.05 < z < 0.33 else 0))))
            p.y *= 0.86
            p.x += 0.05 * max(0, z - 0.3)
            row.append(b.vert(p, (s / sides * 5, dist * 3.4), d))
        rows.append(row)
    b.grid(rows, 0)
    bag = b.build("bolsa", ["sack"])
    only(bag)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    # Se sueldan los polos y la costura para que la luz no marque un corte.
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bag.data.shade_smooth()
    r = Builder()
    wrap(r, Vector((0.005, 0, 0.39)), Vector((0, 0, 1)), 0.062, 0.054, 3, 0.009, 0.0055, 0, 11)
    r.tube([Vector((0.06, -0.02, 0.39)), Vector((0.10, -0.05, 0.375)), Vector((0.13, -0.07, 0.33)), Vector((0.155, -0.095, 0.27))], [0.0055] * 4, 6, 0, v_scale=4)
    r.build("soga", ["string"])
    return join_all()


def plank(b, rng, center, size, rot=None):
    b.box(center, [size[0] - rng.uniform(0.004, 0.012) if size[0] < 1 else size[0], size[1], size[2]], 0, rot, uv=1.0,
          offset=(rng.random(), rng.random()), jitter=0.0025, rng=rng)


def foundation_wood():
    rng = random.Random(3)
    b = Builder()
    top = 0.30
    n = 12
    w = 3 / n
    for i in range(n):
        z = top - 0.0275 + rng.uniform(-0.004, 0.0)
        x = -1.5 + w * (i + 0.5)
        if i % 3 == 1:
            cut = rng.uniform(-0.6, 0.6)
            plank(b, rng, (x, (-1.5 + cut) / 2, z), (w, cut + 1.496, 0.055))
            plank(b, rng, (x, (1.5 + cut) / 2, z), (w, 1.496 - cut, 0.055))
        else:
            plank(b, rng, (x, 0, z), (w, 3.0, 0.055))
    for y in (-1.44, -0.48, 0.48, 1.44):
        plank(b, rng, (0, y, 0.12), (2.99, 0.10, 0.24))
    for x in (-1.455, 1.455):
        plank(b, rng, (x, 0, 0.12), (0.085, 2.98, 0.238))
    for x in (-1.32, 0, 1.32):
        for y in (-1.32, 0, 1.32):
            if x == 0 and y == 0:
                continue
            plank(b, rng, (x, y, -0.65), (0.19, 0.19, 1.70))
    # Riostras cruzadas: se ven cuando el terreno cae.
    for y in (-1.44, 1.44):
        for s in (-1, 1):
            plank(b, rng, (0, y, -0.42), (2.75, 0.045, 0.13), Matrix.Rotation(s * 0.30, 3, "Y"))
    b.build("LOD0", ["planks"])
    return join_all()


def wall_wood():
    rng = random.Random(8)
    b = Builder()
    n = 13
    w = 3 / n
    for i in range(n):
        x = -1.5 + w * (i + 0.5)
        y = 0.045 + rng.uniform(-0.004, 0.004)
        if i % 4 == 2:
            cut = rng.uniform(0.9, 2.1)
            plank(b, rng, (x, y, cut / 2), (w, 0.045, cut - 0.006))
            plank(b, rng, (x, y, (3 + cut) / 2), (w, 0.045, 3 - cut - 0.002))
        else:
            plank(b, rng, (x, y, 1.5), (w, 0.045, 2.998))
    # Bastidor del lado de adentro.
    for z in (0.07, 1.5, 2.93):
        plank(b, rng, (0, -0.04, z), (2.998, 0.115, 0.14))
    for x in (-1.43, 0, 1.43):
        for z in (0.785, 2.215):
            plank(b, rng, (x, -0.04, z), (0.14, 0.112, 1.288))
    for s, z in ((1, 0.785), (-1, 2.215)):
        for x in (-0.715, 0.715):
            plank(b, rng, (x, -0.03, z), (0.11, 0.05, 1.78), Matrix.Rotation(s * math.copysign(0.79, x), 3, "Y"))
    # Tabla de remate del lado de afuera.
    for z in (0.10, 2.90):
        plank(b, rng, (0, 0.083, z), (2.998, 0.032, 0.17))
    obj = b.build("LOD0", ["planks"])
    return obj


reset()
obj = globals()[NAME]()
if triangles(obj) > 25000:
    decimate(obj, 24500)
obj.name = obj.data.name = "LOD0"
print("TRIS", NAME, triangles(obj))
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
