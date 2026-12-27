"""La ropa que se ponen los jugadores, a medida del cuerpo de `player.glb` y con sus mismos huesos.

    blender -b -P clothes.py -- <carpeta con las texturas> <salida> <player.glb sin comprimir>

Cada prenda es un nodo por nivel (`coat_0`, `coat_1`): `blood/entities/players.blood` dibuja solo las que lleva puestas. Se
arma con rayos desde adentro del cuerpo hacia afuera: así queda siempre por fuera, y los pesos salen de la piel de abajo.
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Builder, decimate, duplicate, export, only, reset, triangles

RAW, OUT, BODY = sys.argv[sys.argv.index("--") + 1:][:3]
MATS = ["coat", "sherpa", "wool", "straw", "band", "quilt", "patch", "boot", "sole", "plate", "strap"]
M = {name: i for i, name in enumerate(MATS)}
GARMENTS = ["wool_hat", "straw_hat", "coat", "metal_vest", "pants", "boots"]
NEAR = {"wool_hat": 3800, "straw_hat": 2600, "coat": 7000, "metal_vest": 3600, "pants": 4200, "boots": 4200}
FAR = {"wool_hat": 380, "straw_hat": 380, "coat": 1000, "metal_vest": 520, "pants": 620, "boots": 560}
rng = random.Random(7)

reset()
bpy.ops.import_scene.gltf(filepath=BODY)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
rig.animation_data_clear()
rig.data.pose_position = "REST"
body = bpy.data.objects["LOD0"]
for o in list(bpy.data.objects):
    if o.type == "MESH" and o is not body:
        bpy.data.objects.remove(o)
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
bpy.context.view_layer.update()

# Sin la rotación del esqueleto: acá el frente del cuerpo es -Y, y se devuelve igual que vino.
FRONT = -1


def part(name, keep):
    """Copia del cuerpo con solo algunos materiales."""
    obj = duplicate(body, name)
    names = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] not in keep], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.modifiers.clear()
    # Sin el giro del esqueleto: los puntos ya están en los ejes de la ropa, y los pesos se copian por cercanía.
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()
    return obj


skin = part("skin", {"body", "leather"})
scalp = part("scalp", {"head", "knit"})


def out(obj, origin, direction, low, high):
    """Hasta dónde llega el cuerpo desde `origin`, entre dos topes. Se mira desde adentro: la primera cara es la piel."""
    ok, where, _, _ = obj.ray_cast(Vector(origin), Vector(direction), distance=high)
    return max(low, min(high, (where - Vector(origin)).length if ok else high))


def soften(table, times, wrap=True):
    rows, cols = len(table), len(table[0])
    for _ in range(times):
        table = [[(table[r][c] * 2 + table[max(r - 1, 0)][c] + table[min(r + 1, rows - 1)][c]
                   + table[r][(c - 1) % cols if wrap else max(c - 1, 0)] + table[r][(c + 1) % cols if wrap else min(c + 1, cols - 1)]) / 6
                  for c in range(cols)] for r in range(rows)]
    return table


def sleeve(b, axis, side, length, table, thick, mat, repeat, scale, cap=()):
    """Tubo de tela: `axis(t)` da el centro de cada vuelta; `side(a)`, la dirección de cada gajo."""
    rows, cols = len(table), len(table[0])
    grid = []
    for r in range(rows):
        t = r / (rows - 1)
        line = []
        for c in range(cols + 1):
            a = 2 * math.pi * c / cols
            d = side(a)
            line.append(b.vert(axis(t) + d * (table[r][c % cols] + thick(t, a)), (c / cols * repeat, t * length * scale), d))
        grid.append(line)
    b.grid(grid, mat)
    # El dobladillo entra: de cerca no se ve una hoja de papel.
    for r, step in ((0, -1), (rows - 1, 1)):
        if r in cap:
            rim = []
            for c in range(cols + 1):
                p = Vector(b.verts[grid[r][c]])
                centre = axis(r / (rows - 1))
                rim.append(b.vert(p + (centre - p).normalized() * 0.022, b.uvs[grid[r][c]], b.normals[grid[r][c]]))
            pair = (grid[r], rim) if step > 0 else (rim, grid[r])
            b.grid(pair, mat)
    return grid


def fuzzy(b, path, size, mat, sides=10, lump=0.35, scale=5.0, close=True):
    """Rollo de corderito: un tubo con bultos."""
    seed = rng.random() * 50
    radii = [(lambda a, i=i: size * (1 + lump * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7 + seed, i * 0.7))))) for i in range(len(path))]
    b.tube(path, radii, sides, mat, v_scale=scale, u_repeat=2.0, cap=not close)


flat_side = lambda a: Vector((math.sin(a), FRONT * math.cos(a), 0))


def torso_table(tops, middle, rows, cols, high, obj=None):
    table = []
    for r in range(rows):
        z = tops[0] + (tops[1] - tops[0]) * r / (rows - 1)
        line = []
        for c in range(cols):
            a = 2 * math.pi * c / cols
            d = flat_side(a)
            # A la altura de los brazos el rayo de costado se iría por la manga.
            limit = high - (0.05 * abs(d.x) if z > 1.36 else 0)
            line.append(out(obj or skin, (0, middle(z), z), d, 0.07, limit))
        table.append(line)
    return table


def coat():
    b = Builder()
    middle = lambda z: 0.035
    cols, rows, low, high = 44, 34, 0.70, 1.475
    hem = 0.93
    table = torso_table((high, low), middle, rows, cols, 0.215)
    at = lambda r: high + (low - high) * r / (rows - 1)
    # Del cinto para abajo cuelga: sigue la cadera y se abre, sin meterse entre las piernas.
    belt = min(range(rows), key=lambda r: abs(at(r) - hem))
    for r in range(belt, rows):
        drop = (at(belt) - at(r)) / (hem - low)
        for c in range(cols):
            table[r][c] = max(table[belt][c], table[belt][c] * (1.02 + 0.10 * drop))
    # Los hombros se cierran hacia el cuello.
    for r in range(rows):
        up = max(0.0, (at(r) - 1.43) / (high - 1.43))
        for c in range(cols):
            table[r][c] = table[r][c] * (1 - 0.42 * up)
    table = soften(table, 3)
    fold = lambda t, a: 0.021 + 0.012 * max(0, math.cos(a)) * (1 - min(1, abs(t - 0.28) / 0.34)) + 0.004 * noise.noise(Vector((math.sin(a) * 3, math.cos(a) * 3, t * 9))) + 0.010 * max(0, t - 0.65) * math.sin(a * 7 + 1.3)
    cinch = lambda t: -0.010 * math.exp(-((high + (low - high) * t - 1.03) / 0.022) ** 2)
    sleeve(b, lambda t: Vector((0, middle(0), high + (low - high) * t)), flat_side, high - low, table, lambda t, a: fold(t, a) + cinch(t), M["coat"], 3.4, 4.2, cap=(rows - 1,))

    def skirt(a, z, push):
        r = (z - high) / (low - high) * (rows - 1)
        i = min(int(r), rows - 2)
        c = a / (2 * math.pi) * cols
        j = int(c) % cols
        k = r - i
        u = c - int(c)
        near = lambda q: table[q][j] * (1 - u) + table[q][(j + 1) % cols] * u
        t = r / (rows - 1)
        return Vector((0, middle(z), z)) + flat_side(a) * (near(i) * (1 - k) + near(i + 1) * k + fold(t, a) + cinch(t) + push)

    # Ruedo, tapeta y cuello de corderito: es lo que la distingue de lejos.
    ring = [i / 40 * 2 * math.pi for i in range(41)]
    fuzzy(b, [skirt(a % (2 * math.pi), low + 0.010, -0.002) for a in ring], 0.015, M["sherpa"], 9)
    fuzzy(b, [skirt(0.0, low + 0.03 + (1.40 - low - 0.03) * i / 22, 0.004) for i in range(23)], 0.012, M["sherpa"], 8, close=False)
    neck = lambda a, z, r: Vector((math.sin(a) * r, 0.012 + FRONT * math.cos(a) * r * 1.02, z + 0.030 * (1 - math.cos(a)) / 2))
    fuzzy(b, [neck(a, 1.462, 0.122) for a in ring], 0.040, M["sherpa"], 12, 0.25)
    fuzzy(b, [neck(a, 1.505, 0.112) for a in ring], 0.032, M["sherpa"], 12, 0.25)
    # Fuelle de la axila: ahí la manga y el cuerpo no llegan a tocarse.
    for s in (-1, 1):
        lines = []
        for r in range(9):
            tilt = -math.pi / 2 + math.pi * r / 8
            lines.append([b.vert(Vector((s * 0.196, 0.045, 1.368)) + Vector((math.sin(a) * math.cos(tilt) * 0.064, -math.cos(a) * math.cos(tilt) * 0.112, math.sin(tilt) * 0.060)), (c / 16 * 1.4, r / 8 * 0.7), (math.sin(a) * math.cos(tilt), -math.cos(a) * math.cos(tilt), math.sin(tilt))) for c, a in enumerate([k / 16 * 2 * math.pi for k in range(17)])])
        b.grid(lines, M["coat"])
    # Botones de madera y bolsillos con tapa.
    for i in range(5):
        p = skirt(0.13, 0.86 + i * 0.115, 0.004)
        b.tube([p, p + Vector((0, FRONT * 0.010, 0))], [0.013, 0.011], 10, M["strap"])
    for s in (-1, 1):
        for z, tall in ((0.905, 0.12), (1.26, 0.085)):
            wide = 0.075 if z < 1 else 0.055
            mid = s * (0.60 if z < 1 else 0.55)
            for lift, push, size in ((0, 0.008, tall), (tall * 0.36, 0.014, tall * 0.42)):
                lines = []
                for r in range(5):
                    zz = z + lift + size * (0.5 - r / 4)
                    line = []
                    for c in range(7):
                        a = (mid + (c / 6 - 0.5) * wide * 2 / 0.17) % (2 * math.pi)
                        edge = 0.010 if r in (0, 4) or c in (0, 6) else 0
                        line.append(b.vert(skirt(a, zz, push - edge), (c / 6 * 0.5, r / 4 * 0.4), flat_side(a)))
                    lines.append(line)
                b.grid(lines, M["coat"])
    for s in (-1, 1):
        cols2, rows2 = 20, 26
        start, end = 0.105, 0.735
        spin = lambda a: Vector((0, math.sin(a) * s * FRONT * -1, math.cos(a)))
        centre = lambda t: Vector((s * (start + (end - start) * t), 0.067, 1.437))
        rows_ = [[out(skin, centre(r / (rows2 - 1)), spin(2 * math.pi * c / cols2), 0.035, 0.128 - 0.058 * min(1, r / (rows2 - 1) * 1.6)) for c in range(cols2)] for r in range(rows2)]
        rows_ = soften(rows_, 3)
        puff = lambda t, a: 0.017 + 0.005 * noise.noise(Vector((math.sin(a) * 2, math.cos(a) * 2, t * 11 + s))) + 0.004 * math.sin(t * 40) * math.exp(-((t - 0.52) / 0.16) ** 2)
        sleeve(b, centre, spin, end - start, rows_, puff, M["coat"], 1.6, 4.2, cap=(rows2 - 1,))
        cuff = [centre(0.985) + spin(a) * (rows_[-1][int(a / (2 * math.pi) * cols2) % cols2] + 0.016) for a in [i / 20 * 2 * math.pi for i in range(21)]]
        fuzzy(b, cuff, 0.013, M["sherpa"], 8)
    return b


def pants():
    b = Builder()
    cols, rows = 40, 7
    top, crotch = 0.955, 0.80
    table = soften(torso_table((top, crotch), lambda z: 0.02, rows, cols, 0.20), 1)
    sleeve(b, lambda t: Vector((0, 0.02, top + (crotch - top) * t)), flat_side, top - crotch, table, lambda t, a: 0.004 + 0.012 * t, M["quilt"], 3.0, 4.0)
    for s in (-1, 1):
        cols2, rows2, high, low = 24, 40, 0.86, 0.315
        centre = lambda t: Vector((s * 0.092, 0.012 + 0.018 * t, high + (low - high) * t))
        rows_ = soften([[out(skin, centre(r / (rows2 - 1)), flat_side(2 * math.pi * c / cols2), 0.04, 0.088 if flat_side(2 * math.pi * c / cols2).x * s < -0.5 else 0.115) for c in range(cols2)] for r in range(rows2)], 3)

        def puff(t, a):
            # Acolchado en franjas: abriga y se nota de lejos.
            stripe = abs(math.sin(t * math.pi * 9)) ** 0.6
            tuck = max(0, (t - 0.93) / 0.07)
            return 0.008 + 0.015 * stripe * (1 - tuck) + 0.003 * noise.noise(Vector((math.sin(a) * 2, math.cos(a) * 2, t * 8 + s)))

        sleeve(b, centre, flat_side, high - low, rows_, puff, M["quilt"], 1.8, 4.0, cap=(rows2 - 1,))
        # Rodillera cosida.
        lines = []
        for r in range(9):
            t = 0.50 + 0.22 * r / 8
            line = []
            for c in range(9):
                a = (c / 8 - 0.5) * 1.7
                k = a % (2 * math.pi) / (2 * math.pi) * cols2
                base = rows_[int(t * (rows2 - 1))][int(round(k)) % cols2]
                edge = 0.014 if r in (0, 8) or c in (0, 8) else 0
                line.append(b.vert(centre(t) + flat_side(a) * (base + 0.031 - edge), (c / 8, r / 8), flat_side(a)))
            lines.append(line)
        b.grid(lines, M["patch"])
    return b


def boots():
    b = Builder()
    for s in (-1, 1):
        cols, rows, high, low = 22, 14, 0.400, 0.115
        centre = lambda t: Vector((s * 0.093, 0.036, high + (low - high) * t))
        rows_ = soften([[out(skin, centre(r / (rows - 1)), flat_side(2 * math.pi * c / cols), 0.035, 0.085) for c in range(cols)] for r in range(rows)], 2)
        sleeve(b, centre, flat_side, high - low, rows_, lambda t, a: 0.011 + 0.003 * noise.noise(Vector((math.sin(a) * 2, math.cos(a) * 2, t * 5 + s))), M["boot"], 1.6, 4.0)
        cuff = [centre(0.03) + flat_side(a) * (rows_[0][int(a / (2 * math.pi) * cols) % cols] + 0.012) for a in [i / 24 * 2 * math.pi for i in range(25)]]
        fuzzy(b, cuff, 0.019, M["sherpa"], 10)
        # Cordones cruzados por delante.
        lace = lambda a, t: centre(t) + flat_side(a % (2 * math.pi)) * (rows_[int(t * (rows - 1))][int(a % (2 * math.pi) / (2 * math.pi) * cols) % cols] + 0.016)
        for i in range(5):
            t = 0.28 + i * 0.14
            for k in (-1, 1):
                b.tube([lace(k * 0.42 * q, min(t + 0.07 * (0.5 - q / 2), 0.99)) for q in (-1, -0.5, 0, 0.5, 1)], [0.0035] * 5, 5, M["strap"], v_scale=6, cap=False)
    return b


def boot_feet():
    """El pie sale de la bota de goma, engordado: es la única forma que no conviene inventar."""
    obj = duplicate(skin, "feet")
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.19 or abs(v.co.x) > 0.25], context="VERTS")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008)
    bm.normal_update()
    layer = bm.loops.layers.uv.active
    for v, co in {v: v.co + v.normal * (0.010 if v.co.z > 0.03 else 0.014) for v in bm.verts}.items():
        v.co = Vector((co.x, co.y, max(co.z, 0.0)))
    marks = []
    for f in bm.faces:
        marks.append(sum(v.co.z for v in f.verts) / len(f.verts) < 0.028)
        for loop in f.loops:
            c = loop.vert.co
            loop[layer].uv = (c.y * 4.0 + abs(c.x) * 1.5, c.z * 4.0)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.materials.clear()
    for name in MATS:
        obj.data.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    for f, low in zip(obj.data.polygons, marks):
        f.material_index = M["sole"] if low else M["boot"]
    obj.vertex_groups.clear()
    print("PIES", len(obj.data.polygons))
    return obj


CROWN = max(v.co.z for v in scalp.data.vertices)
high_ones = [v.co for v in scalp.data.vertices if v.co.z > CROWN - 0.12]
SKULL = Vector((0, (min(p.y for p in high_ones) + max(p.y for p in high_ones)) / 2, CROWN - 0.125))


def dome(b, edge, thick, rows, cols, mat, repeat, tall, relax=3, power=1.0):
    """Copa sobre la cabeza, por fuera del gorro que ya trae. `edge(a)` = desde qué inclinación."""
    table = []
    look = lambda a, tilt: Vector((math.sin(a) * math.cos(tilt), FRONT * math.cos(a) * math.cos(tilt), math.sin(tilt)))
    tilt_of = lambda r, c: edge(2 * math.pi * c / cols) + (math.pi / 2 - edge(2 * math.pi * c / cols)) * (r / (rows - 1)) ** power
    for r in range(rows):
        line = []
        for c in range(cols):
            d = look(2 * math.pi * c / cols, tilt_of(r, c))
            hit = scalp.ray_cast(SKULL + d * 0.4, -d, distance=0.4)
            line.append((hit[1] - SKULL).length if hit[0] else 0.11)
        table.append(line)
    table = soften(table, relax)
    grid = []
    for r in range(rows):
        line = []
        for c in range(cols + 1):
            a = 2 * math.pi * (c % cols) / cols
            tilt = tilt_of(r, c % cols)
            d = look(a, tilt)
            line.append(b.vert(SKULL + d * (table[r][c % cols] + thick(r / (rows - 1), a)), (c / cols * repeat, r / (rows - 1) * tall), d))
        grid.append(line)
    b.grid(grid, mat)
    rim = [b.vert(Vector(b.verts[i]) + (SKULL - Vector(b.verts[i])).normalized() * 0.014, b.uvs[i], b.normals[i]) for i in grid[0]]
    b.grid([rim, grid[0]], mat)
    return lambda a, tilt, r: SKULL + look(a, tilt) * (table[min(int(r * (rows - 1)), rows - 1)][int(a % (2 * math.pi) / (2 * math.pi) * cols) % cols])


def wool_hat():
    b = Builder()
    # Baja sobre las orejas y la nuca; la frente queda libre.
    ears = lambda a: abs(math.sin(a)) ** 5
    edge = lambda a: 0.20 - 0.86 * ears(a) - 0.34 * max(0, -math.cos(a)) ** 2
    rib = lambda t, a: 0.012 + 0.0034 * abs(math.sin(a * 16)) + (0.007 if t < 0.10 else 0)
    dome(b, edge, rib, 18, 96, M["wool"], 5.0, 2.4, 2)
    look = lambda a, tilt: Vector((math.sin(a) * math.cos(tilt), FRONT * math.cos(a) * math.cos(tilt), math.sin(tilt)))
    ring = []
    for i in range(61):
        a = i / 60 * 2 * math.pi
        d = look(a, edge(a) + 0.03)
        hit = scalp.ray_cast(SKULL + d * 0.4, -d, distance=0.4)
        ring.append(SKULL + d * (((hit[1] - SKULL).length if hit[0] else 0.11) + 0.013))
    for _ in range(2):
        ring = [(ring[i - 1 if i else -2] + ring[i] * 2 + ring[(i + 1) % 61 if i < 60 else 1]) / 4 for i in range(61)]
    fuzzy(b, ring, 0.013, M["sherpa"], 8, 0.3)
    for s in (-1, 1):
        start = min(ring, key=lambda p: (p - Vector((s * 0.2, SKULL.y, SKULL.z - 0.2))).length)
        path = [start + Vector((s * 0.004, FRONT * 0.012 * i, -0.022 * i)) for i in range(5)]
        b.tube(path, [0.0045] * 5, 6, M["wool"], v_scale=6)
        b.tube([path[-1], path[-1] + Vector((0, 0, -0.014)), path[-1] + Vector((0, 0, -0.028))], [0.006, 0.012, 0.005], 8, M["sherpa"], v_scale=6)
    return b


def straw_hat():
    b = Builder()
    level = 0.20
    dome(b, lambda a: level, lambda t, a: 0.016 + 0.010 * t + 0.0012 * math.sin(t * 60), 18, 40, M["straw"], 3.2, 1.6, 4)
    ring = []
    for i in range(49):
        a = i / 48 * 2 * math.pi
        d = Vector((math.sin(a) * math.cos(level), FRONT * math.cos(a) * math.cos(level), math.sin(level)))
        hit = scalp.ray_cast(SKULL + d * 0.4, -d, distance=0.4)
        ring.append((a, SKULL + d * (((hit[1] - SKULL).length if hit[0] else 0.11) + 0.012)))
    # Ala ancha, trenzada en vueltas y algo vencida.
    def brim(under):
        lines = []
        for r in range(9):
            t = r / 8
            line = []
            for a, p in ring:
                flat = Vector((math.sin(a), FRONT * math.cos(a), 0))
                sag = -0.030 * t * t + 0.010 * t * math.sin(a * 2 + 0.6) + 0.004 * t * noise.noise(flat * 4)
                line.append(b.vert(p + flat * (0.135 * t) + Vector((0, 0, sag + 0.0010 * math.sin(t * 50) - (0.004 if under else 0))), (a / (2 * math.pi) * (3 + t * 3), t * 0.8), Vector((0, 0, -1 if under else 1))))
            lines.append(line)
        b.grid(lines[::-1] if not under else lines, M["straw"])
        return lines[-1]
    up, down = brim(False), brim(True)
    b.grid([down, up], M["straw"])
    b.tube([p + Vector((math.sin(a) * 0.003, FRONT * math.cos(a) * 0.003, 0.016)) for a, p in ring], [lambda a: 0.0045 + 0.012 * abs(math.sin(a)) ** 2] * len(ring), 8, M["band"], v_scale=4, cap=False)
    return b


def metal_vest():
    b = Builder()

    def plate(way, x0, x1, z0, z1, lift, seed, tilt=0.0, cols=11, rows=6):
        """Chapa que sigue el pecho o la espalda, con canto."""
        front, back = [], []
        for r in range(rows):
            f, k = [], []
            for c in range(cols):
                u, v = c / (cols - 1), r / (rows - 1)
                x, z = x0 + (x1 - x0) * u, z1 + (z0 - z1) * v + tilt * (u - 0.5)
                hits = [skin.ray_cast(Vector((max(-0.13, min(0.13, x + dx)), 0.035, z + dz)), Vector((0, way, 0)), distance=0.3) for dx in (-0.03, 0, 0.03) for dz in (-0.03, 0, 0.03)]
                deep = [abs(h[1].y - 0.035) for h in hits if h[0]]
                y = 0.035 + way * (sum(deep) / max(1, len(deep)) + lift - 0.55 * max(0, abs(x) - 0.10) ** 1.3 + 0.004 * noise.noise(Vector((x * 14, z * 14, seed))))
                n = Vector((x * 2.2, way, 0.1))
                f.append(b.vert((x, y, z), (x * 3 + seed, z * 3), n))
                k.append(b.vert((x, y - way * 0.007, z), (x * 3 + seed, z * 3), -n))
            front.append(f)
            back.append(k)
        order = 1 if way == FRONT else -1
        b.grid([row[::order] for row in front], M["plate"])
        b.grid([row[::-order] for row in back], M["plate"])
        loop = [row[0] for row in front] + front[-1][1:] + [row[-1] for row in front[::-1]][1:] + front[0][::-1][1:]
        inner = [row[0] for row in back] + back[-1][1:] + [row[-1] for row in back[::-1]][1:] + back[0][::-1][1:]
        for i in range(len(loop) - 1):
            quad = (loop[i], inner[i], inner[i + 1], loop[i + 1])
            b.face(quad if order > 0 else quad[::-1], M["plate"])
        for r, c in ((0, 0), (0, cols - 1), (rows - 1, 0), (rows - 1, cols - 1), (0, cols // 2), (rows - 1, cols // 2)):
            p = Vector(b.verts[front[r][c]])
            p += Vector((-math.copysign(0.012, p.x) if abs(p.x) > 0.02 else 0, 0, 0.012 if r else -0.012))
            b.tube([p - Vector((0, way * 0.002, 0)), p + Vector((0, way * 0.004, 0)), p + Vector((0, way * 0.007, 0))], [0.0075, 0.0075, 0.003], 8, M["strap"])

    for way in (FRONT, -FRONT):
        lift = 0.024 if way == FRONT else 0.012
        plate(way, -0.150, 0.150, 1.235, 1.425, lift + 0.008, 1 + way, 0.004)
        plate(way, -0.160, 0.160, 1.120, 1.255, lift + 0.002, 4 + way, -0.006)
        plate(way, -0.155, 0.155, 1.000, 1.140, lift - 0.002, 7 + way, 0.005)
    for s in (-1, 1):
        # Por arriba del hombro y por los costados.
        for x in (0.085, 0.120):
            path = []
            for i in range(15):
                y = 0.035 + (FRONT * 0.135) * (1 - 2 * i / 14)
                hit = skin.ray_cast(Vector((s * x, y, 1.75)), Vector((0, 0, -1)), distance=0.42)
                if hit[0]:
                    path.append(hit[1] + hit[2] * 0.016)
            b.tube(path, [lambda a: 0.015 * abs(math.cos(a)) + 0.0035] * len(path), 8, M["strap"], v_scale=5, cap=False)
        for z in (1.18, 1.07):
            path = []
            for i in range(11):
                a = s * (0.75 + 1.65 * i / 10)
                d = flat_side(a)
                path.append(Vector((0, 0.035, z)) + d * (out(skin, (0, 0.035, z), d, 0.08, 0.20) + 0.012))
            b.tube(path, [lambda a: 0.0035 + 0.013 * abs(math.sin(a))] * len(path), 8, M["strap"], v_scale=5, cap=False)
    return b


def weigh(obj, bone=None):
    if bone:
        obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")
        return
    source = skin
    only(obj)
    mod = obj.modifiers.new("w", "DATA_TRANSFER")
    mod.object = source
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.datalayout_transfer(modifier="w")
    bpy.ops.object.modifier_apply(modifier="w")
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)


made = []
icons = []
for name in GARMENTS:
    shape = globals()[name]()
    for mat in range(len(MATS)):
        shape.face_outwards(mat)
    obj = shape.build(name, MATS)
    while obj.data.color_attributes:
        obj.data.color_attributes.remove(obj.data.color_attributes[0])
    if name == "boots":
        feet = boot_feet()
        for layer in list(feet.data.uv_layers):
            if layer.name != feet.data.uv_layers.active.name:
                feet.data.uv_layers.remove(layer)
        feet.data.uv_layers.active.name = "UVMap"
        bpy.ops.object.select_all(action="DESELECT")
        for o in (obj, feet):
            o.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.join()
    bpy.context.view_layer.update()
    # Los materiales que no usa no viajan.
    used = sorted({p.material_index for p in obj.data.polygons})
    if triangles(obj) > NEAR[name]:
        obj = decimate(obj, NEAR[name])
    obj.data.shade_smooth()
    icon = duplicate(obj, f"icon_{name}")
    if name == "coat":
        # Colgada, con las mangas caídas: en cruz no se lee a 48 px.
        for v in icon.data.vertices:
            side = math.copysign(1, v.co.x)
            pivot = Vector((side * 0.165, v.co.y, 1.40))
            k = max(0, min(1, (abs(v.co.x) - 0.150) / 0.055)) if v.co.z > 1.28 else 0
            v.co = pivot + Matrix.Rotation(math.radians(74) * k * side, 3, "Y") @ (v.co - pivot)
    icons.append(icon)
    weigh(obj, "Head" if name.endswith("hat") else None)
    obj.name = obj.data.name = f"{name}_0"
    far = decimate(duplicate(obj, f"{name}_1"), FAR[name])
    far.name = far.data.name = f"{name}_1"
    made += [obj, far]
    print("TRIS", name, triangles(obj), triangles(far), [MATS[i] for i in used])


def clean(objs):
    for o in objs:
        only(o)
        bpy.ops.object.material_slot_remove_unused()


clean(made + icons)
for o in (body, skin, scalp):
    bpy.data.objects.remove(o)
# Cada ícono, quieto y suelto.
for icon, name in zip(icons, GARMENTS):
    only(icon)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"icon_{name}.glb"), export_format="GLB", export_image_format="NONE", export_yup=True,
                              use_selection=True, export_vertex_color="NONE", export_animations=False)
# Y en miniatura, para llevarla en la mano: apoyada en su base, como los colocables.
for icon, name in zip(icons, GARMENTS):
    low = [min(v.co[i] for v in icon.data.vertices) for i in range(3)]
    high = [max(v.co[i] for v in icon.data.vertices) for i in range(3)]
    size = 0.145 / max(b - a for a, b in zip(low, high))
    # De cara a quien la lleva.
    icon.data.transform(Matrix.Rotation(math.radians(-25), 4, "Z") @ Matrix.Scale(size, 4) @ Matrix.Translation((-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2])))
    minis = [icon] + [decimate(duplicate(icon, f"LOD{i}"), limit) for i, limit in ((1, FAR[name]), (2, 240))]
    bpy.data.orphans_purge()
    for i, o in enumerate(minis):
        o.name = o.data.name = f"LOD{i}"
    bpy.ops.object.select_all(action="DESELECT")
    for o in minis:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f"mini_{name}.glb"), export_format="GLB", export_image_format="NONE", export_yup=True,
                              use_selection=True, export_vertex_color="NONE", export_animations=False)
    for o in minis:
        bpy.data.objects.remove(o)
for obj in made:
    obj.parent = rig
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.modifiers.new("Armature", "ARMATURE").object = rig
rig.data.pose_position = "POSE"
export(os.path.join(OUT, "clothes.glb"), colors=False, animations=False)
