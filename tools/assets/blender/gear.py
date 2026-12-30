"""Armas, bolsa y piezas de madera. Frente del objeto = +Y de Blender = -Z en el juego."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import Builder, cli, copy_maps, decimate, export, join_all, material, only, reset, triangles, weld, wrap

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
    half = 0.69

    def limb(s):
        t = abs(s)
        # Curva suave hacia el arquero y recurva en la punta, con un lomo de madera trabajada.
        y = -0.165 * t ** 2.05 + 0.078 * max(0, t - 0.73) / 0.27 + 0.012 * math.sin(t * 7.3) * t
        return Vector((0.0, y, s * half))

    # Brida (riser) y palas en una sola pieza de madera, más gruesa en el centro.
    n = 76
    path = [limb(i / n * 2 - 1) for i in range(n + 1)]
    radii = []
    for i in range(n + 1):
        s = i / n * 2 - 1
        t = abs(s)
        if t < 0.115:
            k = math.exp(-(t / 0.075) ** 2)
            w, d = 0.0205 + 0.0085 * k, 0.0175 + 0.0095 * k
            # La brida se angosta donde apoya la mano y se ensancha en las repisas.
            shelf = 1 + 0.32 * math.exp(-((t - 0.14) / 0.05) ** 2)
            w *= shelf
        else:
            q = (t - 0.115) / 0.885
            w, d = 0.0205 * (1 - 0.66 * q ** 1.45), 0.0175 * (1 - 0.58 * q ** 1.2)
        knot = 1 + 0.045 * math.sin(i * 2.1) + 0.02 * math.sin(i * 0.7)
        radii.append(lambda a, w=w * knot, d=d * knot: 1 / math.sqrt((math.cos(a) / w) ** 2 + (math.sin(a) / d) ** 2))
    b.tube(path, radii, 14, 0, v_scale=2, u_repeat=0.35)

    # Lomo de tendón atado en la mitad exterior de cada pala.
    for s in (-1, 1):
        pts = [limb(s * (0.52 + 0.47 * k / 8)) + Vector((0, -0.003, 0)) for k in range(9)]
        b.tube(pts, [0.0046 * (0.7 + 0.3 * k / 8) for k in range(9)], 6, 1, v_scale=4)

    # Refuerzos de cuero cosido y punta: refuerzo, atadura y muesca.
    for s in (-1, 1):
        tip = limb(s)
        prev = limb(s * 0.90)
        wrap(b, tip.lerp(prev, 0.18), (prev - tip), 0.0115, 0.0105, 4, 0.0052, 0.0032, 1, 6 + (s > 0))
        wrap(b, tip.lerp(prev, 0.42), (prev - tip), 0.0092, 0.0085, 3, 0.0048, 0.0028, 1, 8 + (s > 0))
        # Refuerzo córneo (cuero oscuro) en la punta y la muesca de la cuerda.
        cap = [tip.lerp(prev, 0.44), tip.lerp(prev, 0.26), tip.lerp(prev, 0.08), tip]
        b.tube(cap, [0.0072, 0.0086, 0.0078, 0.004], 8, 1, v_scale=3)
        notch = tip + Vector((0, 0.012, s * 0.006))
        b.tube([tip.lerp(prev, 0.12), notch], [0.0042, 0.0036], 6, 1, v_scale=3)

    # Agarre de cuero cosido, con refuerzos en los bordes y la costura al frente.
    wrap(b, Vector((0, 0, 0)), Vector((0, 0, 1)), 0.0258, 0.0228, 8, 0.0115, 0.0042, 1, 5)
    for z in (-0.098, -0.086, 0.086, 0.098):
        wrap(b, Vector((0, 0, z)), Vector((0, 0, 1)), 0.0215, 0.0195, 2, 0.006, 0.0026, 1, 10 + int(z * 100))
    for k in range(8):
        z = -0.078 + k * 0.022
        x = 0.0185 if k % 2 == 0 else -0.0185
        a = Vector((x, 0.0205, z - 0.004))
        c = Vector((x, 0.0205, z + 0.004))
        b.tube([a, c], [0.0016, 0.0016], 4, 2, v_scale=6)
        b.tube([Vector((x * 0.4, 0.0215, z)), Vector((x, 0.0205, z + 0.004))], [0.0013, 0.0013], 4, 2, v_scale=6)

    # Cuerda de fibra: va de punta a punta con la vuelta central reforzada.
    a, z = limb(-0.975), limb(0.975)
    m = a.lerp(z, 0.5)
    b.tube([a, a.lerp(z, 0.22), a.lerp(z, 0.42), m, a.lerp(z, 0.58), a.lerp(z, 0.78), z], [0.0024] * 7, 8, 2, v_scale=4)
    wrap(b, m, z - a, 0.0032, 0.0032, 9, 0.0017, 0.0011, 1, 14)
    b.build("LOD0", ["wood", "hide", "string"])
    return join_all()


def arrow():
    b = Builder()
    ln = 0.755
    # Asta de madera lijada, levemente más fina hacia la punta.
    shaft = [Vector((0.0015 * math.sin(i * 0.7), ln * i / 9, 0)) for i in range(10)]
    b.tube(shaft, [0.0046 - 0.0008 * i / 9 for i in range(10)], 8, 0, v_scale=2, u_repeat=0.2)

    # Punta de piedra tallada con barbas, doble filo y nervadura central.
    tip = Vector((0, ln + 0.095, 0))
    neck = Vector((0, ln - 0.012, 0))
    ring = [
        Vector((0.0175, ln + 0.006, 0)), Vector((0.006, ln + 0.034, 0.0085)),
        Vector((0.0, ln + 0.028, 0.003)), Vector((-0.006, ln + 0.034, 0.0085)),
        Vector((-0.0175, ln + 0.006, 0)), Vector((-0.006, ln + 0.034, -0.0085)),
        Vector((0.0, ln + 0.028, -0.003)), Vector((0.006, ln + 0.034, -0.0085)),
    ]
    def tri(p, q, r, mat):
        nrm = (q - p).cross(r - p)
        if nrm.length < 1e-8:
            return
        cen = (p + q + r) / 3
        if nrm.dot(cen - Vector((0, ln + 0.03, 0))) < 0:
            p, q, r, nrm = q, p, r, -nrm
        b.face([b.vert(v, (0.5 + v.x * 9, 0.5 + v.y * 5), nrm) for v in (p, q, r)], mat)
    for i in range(8):
        p, q = ring[i], ring[(i + 1) % 8]
        tri(p, q, tip, 2)
        tri(q, p, neck, 2)
        # Cara plana de la punta hasta la barba.
        tri(neck, tip, q, 2)
    # Atadura cruzada de la punta: dos vueltas y el amarre al asta.
    for y in (ln - 0.020, ln - 0.004, ln + 0.006):
        wrap(b, Vector((0, y, 0)), Vector((0, 1, 0)), 0.0066, 0.0066, 3, 0.0036, 0.0018, 1, 7 + int(y * 100))
    for s in (-1, 1):
        b.tube([Vector((s * 0.004, ln - 0.026, 0.004 * s)), Vector((-s * 0.004, ln + 0.004, -0.004 * s))], [0.0013, 0.0013], 5, 1, v_scale=6)

    # Culote con muesca y atadura de hilo.
    for y in (0.012, 0.022):
        wrap(b, Vector((0, y, 0)), Vector((0, 1, 0)), 0.0053, 0.0053, 2, 0.0038, 0.0013, 1, 11 + int(y * 100))
    b.tube([Vector((0, 0.001, 0.0026)), Vector((0, 0.018, 0.0026))], [0.0012, 0.0011], 4, 1, v_scale=6)
    b.tube([Vector((0, 0.001, -0.0026)), Vector((0, 0.018, -0.0026))], [0.0012, 0.0011], 4, 1, v_scale=6)

    # Tres plumas curvas, con su atadura delantera y trasera.
    prof = [(0.022, 0.0038), (0.030, 0.016), (0.052, 0.025), (0.078, 0.027), (0.112, 0.022), (0.148, 0.012), (0.174, 0.0032)]
    for k in range(3):
        base_a = k * 2 * math.pi / 3 + math.pi / 2
        for sgn in (1, -1):
            prev = None
            for idx, (y0, h0) in enumerate(prof):
                a = base_a + 0.15 * idx
                d = Matrix.Rotation(a, 3, "Y") @ Vector((1, 0, 0))
                side = d.cross(Vector((0, 1, 0)))
                x = d.x * h0 + 0.003 * sgn
                z = d.z * h0
                p0 = Vector((0.0032 * d.x * sgn + d.x * 0.0, y0, 0.0032 * d.z * sgn))
                p1 = Vector((x, y0, z))
                uv0 = (y0 * 4, 0.05 * (idx / 6))
                uv1 = (y0 * 4, 0.05 + h0 * 5)
                nrm = side * sgn
                v0 = b.vert(p0, uv0, nrm)
                v1 = b.vert(p1, uv1, nrm)
                if prev is not None:
                    a0, a1 = prev
                    quad = [a0, a1, v1, v0]
                    n = nrm
                    if (Vector(b.verts[a1]) - Vector(b.verts[a0])).cross(Vector(b.verts[v1]) - Vector(b.verts[a0])).dot(n) < 0:
                        quad.reverse()
                    b.face(quad, 3)
                prev = (v0, v1)
    for y in (0.020, 0.170):
        wrap(b, Vector((0, y, 0)), Vector((0, 1, 0)), 0.0052, 0.0052, 2, 0.0038, 0.0013, 1, 13 + int(y * 100))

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


reset()
obj = globals()[NAME]()
if triangles(obj) > 25000:
    decimate(obj, 24500)
obj.name = obj.data.name = "LOD0"
print("TRIS", NAME, triangles(obj))
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
