"""La ropa que se ponen los jugadores, a medida de los cuerpos de `people.py` y con sus mismos huesos.

    blender -b -P clothes.py -- <texturas y salida> <carpeta con lo de `people.py` y `outfits.py`> <persona...>

Cada prenda es un nodo por nivel, y las que siguen al cuerpo, además, uno para hombre y otro para mujer: `coat_m_0`, `coat_f_1`,
`wool_hat_0`. `blood/entities/wardrobe.blood` dibuja las que lleva puestas. La campera, el pantalón y los borceguíes vienen de
`outfits.py`; los sombreros y el chaleco de chapa se arman acá, con rayos sobre la piel."""

import math
import os
import random
import shutil
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import Builder, decimate, duplicate, export, only, reset, triangles
from skeleton import hang

OUT, RAW, *PEOPLE = sys.argv[sys.argv.index("--") + 1:]
MATS = ["wool", "straw", "band", "sherpa", "plate", "strap", "canvas"]
M = {name: i for i, name in enumerate(MATS)}
GARMENTS = ["wool_hat", "straw_hat", "coat", "metal_vest", "pants", "boots"]
CUT = ("coat", "pants", "boots")
BODIES = {"m": "player", "f": "person_2"}
NEAR = {"wool_hat": 3800, "straw_hat": 2600, "metal_vest": 4600}
FAR = {"wool_hat": 380, "straw_hat": 380, "coat": 1000, "metal_vest": 760, "pants": 640, "boots": 560}
rng = random.Random(7)

reset()


def bring(folder, file, names):
    with bpy.data.libraries.load(os.path.join(RAW, folder, file)) as (_, here):
        here.objects = list(names)
    for obj in here.objects:
        bpy.context.scene.collection.objects.link(obj)
        for slot in obj.material_slots:
            # Lo que se trae dos veces queda como `coat_cloth.001`, y las texturas se buscan por nombre.
            slot.material = bpy.data.materials.get(slot.material.name.split(".")[0]) or slot.material
    return here.objects


def part(person, keep):
    """La piel de una persona: solo las partes de `keep`, suelta y en los ejes de la ropa (el frente es -Y)."""
    obj = bring(person, "body.blend", ["LOD0"])[0]
    names = [m.name.split(".")[0] for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] not in keep], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.parent = None
    obj.modifiers.clear()
    obj.matrix_world = Matrix.Identity(4)
    return obj


rig = next(o for o in bring("player", "body.blend", ["Armature"]) if o.type == "ARMATURE")
rig.animation_data_clear()
rig.rotation_mode, rig.rotation_euler = "XYZ", (0, 0, 0)
rig.data.pose_position = "REST"
FRONT = -1
skins = {sex: part(person, {"torso", "hands", "legs", "shins", "feet"}) for sex, person in BODIES.items()}
skin = skins["m"]
# Un gorro para todos: por fuera de la cabeza más grande en cada punto.
heads = [part(person, {"head"}) for person in PEOPLE]
bpy.ops.object.select_all(action="DESELECT")
for o in heads:
    o.select_set(True)
bpy.context.view_layer.objects.active = scalp = heads[0]
bpy.ops.object.join()
bpy.context.view_layer.update()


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


def padding(b):
    """El chaleco de lona donde se atornillan las chapas: la propia forma del cuerpo, engordada."""
    names = {g.index: g.name for g in skin.vertex_groups}
    size = {}
    for v in skin.data.vertices:
        arm = sum(g.weight for g in v.groups if names[g.group].startswith(("upperarm", "lowerarm", "hand")))
        size[v.index] = 0.985 < v.co.z < 1.475 and arm < 0.30 and abs(v.co.x) < 0.175 and (v.co.z < 1.40 or abs(v.co.x) > 0.062)
    mesh, made = skin.data, {}
    for p in mesh.polygons:
        if not all(size[i] for i in p.vertices):
            continue
        for i in p.vertices:
            if i not in made:
                v = mesh.vertices[i]
                turn = math.atan2(v.co.x, -v.co.y)
                made[i] = b.vert(v.co + v.normal * 0.006, (turn * 0.8, v.co.z * 5.0), v.normal)
        b.face([made[i] for i in p.vertices], M["canvas"])


def metal_vest():
    b = Builder()
    padding(b)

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
                y = 0.035 + way * ((max(deep) * 0.75 + sum(deep) / len(deep) * 0.25 if deep else 0) + lift - 0.55 * max(0, abs(x) - 0.10) ** 1.3 + 0.004 * noise.noise(Vector((x * 14, z * 14, seed))))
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
        lift = 0.034 if way == FRONT else 0.026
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
                    path.append(hit[1] + hit[2] * 0.020)
            b.tube(path, [lambda a: 0.015 * abs(math.cos(a)) + 0.0035] * len(path), 8, M["strap"], v_scale=5, cap=False)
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


def sewn(name):
    """Lo que devuelve la función de la prenda, ya hecho malla."""
    shape = globals()[name]()
    for mat in range(len(MATS)):
        shape.face_outwards(mat)
    obj = shape.build(name, MATS)
    while obj.data.color_attributes:
        obj.data.color_attributes.remove(obj.data.color_attributes[0])
    bpy.context.view_layer.update()
    if triangles(obj) > NEAR[name]:
        obj = decimate(obj, NEAR[name])
    obj.data.shade_smooth()
    return obj


def two_levels(obj, name):
    obj.name = obj.data.name = f"{name}_0"
    far = decimate(duplicate(obj, f"{name}_1"), FAR[name.removesuffix("_m").removesuffix("_f")])
    far.name = far.data.name = f"{name}_1"
    print("TRIS", name, triangles(obj), triangles(far))
    return [obj, far]


made = []
icons = []
for name in GARMENTS:
    if name in CUT:
        pair = {sex: bring(name, "cloth.blend", [f"{name}_{sex}_{i}" for i in (0, 1)]) for sex in BODIES}
        icon = duplicate(pair["m"][0], f"icon_{name}")
        made += [o for objects in pair.values() for o in objects]
        for file in os.listdir(os.path.join(RAW, name)):
            if file.startswith(f"{name}_cloth."):
                shutil.copy(os.path.join(RAW, name, file), OUT)
    elif name.endswith("hat"):
        obj = sewn(name)
        icon = duplicate(obj, f"icon_{name}")
        weigh(obj, "Head")
        made += two_levels(obj, name)
    else:
        for sex in BODIES:
            skin = skins[sex]
            obj = sewn(name)
            if sex == "m":
                icon = duplicate(obj, f"icon_{name}")
            weigh(obj)
            made += two_levels(obj, f"{name}_{sex}")
    icon.modifiers.clear()
    icon.parent = None
    icon.vertex_groups.clear()
    if name == "coat":
        # Colgada, con las mangas caídas: en cruz no se lee a 48 px.
        for v in icon.data.vertices:
            side = math.copysign(1, v.co.x)
            pivot = Vector((side * 0.165, v.co.y, 1.40))
            k = max(0, min(1, (abs(v.co.x) - 0.150) / 0.055)) if v.co.z > 1.24 else 0
            v.co = pivot + Matrix.Rotation(math.radians(74) * k * side, 3, "Y") @ (v.co - pivot)
    icons.append(icon)


def clean(objs):
    for o in objs:
        only(o)
        bpy.ops.object.material_slot_remove_unused()


clean(made + icons)
for o in (*skins.values(), scalp):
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
    obj.parent = None
    obj.modifiers.clear()
    obj.matrix_world = Matrix.Identity(4)
hang(rig, made)
rig.rotation_euler = (0, 0, math.pi)
export(os.path.join(OUT, "clothes.glb"), colors=False, animations=False)
