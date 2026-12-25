"""Jugador: cuerpo, esqueleto y clips CC0 de Quaternius, vestido con ropa de abrigo."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, noise
from common import Builder, cli, decimate, duplicate, export, material, only, reset, triangles

SRC, OUT = cli()
CLIPS = {
    "Idle_Loop": "idle", "Walk_Loop": "walk", "Sprint_Loop": "run", "Crouch_Idle_Loop": "crouch_idle",
    "Crouch_Fwd_Loop": "crouch_walk", "Jump_Start": "jump", "Pistol_Aim_Neutral": "aim", "Death01": "death",
}

reset()
bpy.ops.import_scene.gltf(filepath=SRC)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
body = next(o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig)
for o in list(bpy.data.objects):
    if o not in (rig, body):
        bpy.data.objects.remove(o)
for action in list(bpy.data.actions):
    if action.name in CLIPS:
        action.name = CLIPS[action.name]
    else:
        bpy.data.actions.remove(action)

rig.data.pose_position = "REST"
bpy.context.view_layer.update()
only(body)
if body.data.has_custom_normals:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
for m in list(body.modifiers):
    body.modifiers.remove(m)
body.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=0.0002)
bpy.ops.object.mode_set(mode="OBJECT")
names = {g.index: g.name for g in body.vertex_groups}
H = max(v.co.z for v in body.data.vertices)
toe = [v.co.y for v in body.data.vertices if v.co.z < H * 0.03]
front = 1 if abs(max(toe)) > abs(min(toe)) else -1


def region(v):
    bone = names[max(v.groups, key=lambda g: g.weight).group] if v.groups else "spine_01"
    if bone in ("Head", "neck_01"):
        return "knit"
    if bone.startswith(("spine", "clavicle", "upperarm", "lowerarm")):
        return "jacket"
    if bone.startswith(("pelvis", "thigh")):
        return "jacket" if v.co.z > H * 0.475 else "trousers"
    if bone.startswith("calf"):
        return "boots" if v.co.z < H * 0.17 else "trousers"
    if bone.startswith(("foot", "ball")):
        return "boots"
    return "gloves"


def drop(obj, kill):
    """Borra las caras cuyos vertices cumplen la condicion."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if kill(v.index)], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


# 1. Manos: quedan las del cuerpo original, con un guante apenas mas grueso.
hands = duplicate(body, "hands")
tags = [region(v) for v in hands.data.vertices]
for v in hands.data.vertices:
    v.co += v.normal * 0.004
drop(hands, lambda i: tags[i] != "gloves")
decimate(hands, 2300)

# 2. Ropa: se infla el cuerpo, se funde en un solo volumen y se alisa para borrar los musculos.
suit = duplicate(body, "suit")
INFLATE = {"jacket": 0.030, "trousers": 0.010, "boots": 0.013, "knit": 0.008, "gloves": -0.004}
moves = [v.normal * INFLATE[region(v)] for v in suit.data.vertices]
for v, m in zip(suit.data.vertices, moves):
    v.co += m
only(suit)
for name, kind, args in (("r", "REMESH", dict(mode="VOXEL", voxel_size=0.009)), ("s", "SMOOTH", dict(factor=0.5, iterations=18))):
    mod = suit.modifiers.new(name, kind)
    for key, value in args.items():
        setattr(mod, key, value)
    bpy.ops.object.modifier_apply(modifier=name)
suit.vertex_groups.clear()


def take_weights(obj):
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


take_weights(suit)
names = {g.index: g.name for g in suit.vertex_groups}
tags = [region(v) for v in suit.data.vertices]
normals = [v.normal.copy() for v in suit.data.vertices]
for v, tag, n in zip(suit.data.vertices, tags, normals):
    p, z = v.co.copy(), v.co.z / H
    a = 0.0
    if tag in ("jacket", "trousers"):
        # Pliegues: mas marcados en codos, cintura, rodillas y tobillos.
        bend = math.exp(-((z - 0.60) / 0.05) ** 2) + math.exp(-((z - 0.285) / 0.05) ** 2) + math.exp(-((z - 0.19) / 0.03) ** 2)
        if abs(p.x) > 0.24:
            bend = math.exp(-((abs(p.x) - 0.46) / 0.07) ** 2) + 0.4
            a += 0.011 * (0.35 + bend) * noise.noise(Vector((p.x * 38, p.y * 10, p.z * 10)))
        else:
            a += 0.013 * (0.35 + bend) * noise.noise(Vector((p.x * 9 + 3, p.y * 9, p.z * 36)))
        a += 0.010 * noise.noise(Vector((p.x * 7, p.y * 7, p.z * 7 + 4)))
    if tag == "jacket" and abs(p.x) < 0.24:
        # Faldon recto que cae por fuera del pantalon.
        a += 0.022 * max(0, min(1, (0.60 - z) / 0.08))
    if tag == "trousers":
        a += 0.012 * math.exp(-((z - 0.19) / 0.03) ** 2) - 0.010 * max(0, min(1, (z - 0.42) / 0.05))
    if tag == "boots":
        a += 0.006 if z < 0.035 else 0.004
    if tag == "trousers" and p.x * n.x > 0:
        a += 0.010
    if tag == "knit" and z > 0.945:
        a += 0.006
    v.co += n * a
drop(suit, lambda i: tags[i] == "gloves")
MATS = ["jacket", "trousers", "leather", "knit"]
SLOT = {"jacket": 0, "trousers": 1, "boots": 2, "gloves": 2, "knit": 3}


def paint(obj, slots):
    obj.data.materials.clear()
    for m in MATS:
        obj.data.materials.append(material(m))
    for poly in obj.data.polygons:
        votes = [slots[i] for i in poly.vertices]
        poly.material_index = max(set(votes), key=votes.count)
        poly.use_smooth = True


tags = [region(v) for v in suit.data.vertices]
paint(suit, [SLOT[t] for t in tags])
decimate(suit, 7300)
paint(hands, [2] * len(hands.data.vertices))

# 3. Detalles: cuello alto, puños, gorro, antiparras, bolsillos y cierre, apoyados sobre la ropa.
b = Builder()


def hit(origin, direction):
    ok, where, normal, _ = suit.ray_cast(Vector(origin), Vector(direction), distance=1.0)
    return (where, normal) if ok else (None, None)


def ring(z, size, mat, sides=22, lift=0.0):
    """Rollo de tela que rodea el cuerpo a una altura."""
    path = []
    for i in range(sides + 1):
        a = 2 * math.pi * i / sides
        d = Vector((math.sin(a), math.cos(a) * front, 0))
        where, _ = hit(Vector((0, mid_y(z), z)) + d * 0.5, -d)
        if where:
            path.append(where + d * size * 0.35 + Vector((0, 0, lift * (1 - math.cos(a)) / 2)))
    b.tube(path, [size] * len(path), 7, mat, v_scale=2.4, cap=False)


def mid_y(z):
    near = [v.co.y for v in suit.data.vertices if abs(v.co.z - z) < 0.015 and abs(v.co.x) < 0.13]
    return (min(near) + max(near)) / 2 if near else 0


def patch(cx, cz, w, h, thick, mat, face=front, cols=4, rows=4):
    grid = []
    for r in range(rows + 1):
        line = []
        for c in range(cols + 1):
            x, z = cx + w * (c / cols - 0.5), cz + h * (r / rows - 0.5)
            where, normal = hit((x, face * 0.6, z), (0, -face, 0))
            if where is None:
                return
            edge = r in (0, rows) or c in (0, cols)
            line.append(b.vert(where + normal * (-0.004 if edge else thick), (x * 2.4, z * 2.4), normal))
        grid.append(line)
    b.grid(grid, mat)


ring(H * 0.850, 0.026, 0, lift=0.018)
ring(H * 0.868, 0.020, 0, lift=0.015)
ring(H * 0.952, 0.008, 3, lift=-0.010)
patch(0, H * 0.655, 0.05, H * 0.36, 0.007, 0, cols=2, rows=14)
for s in (-1, 1):
    patch(s * 0.095, H * 0.745, 0.095, 0.115, 0.014, 0)
    patch(s * 0.095, H * 0.79, 0.105, 0.035, 0.019, 0, rows=2)
    patch(s * 0.115, H * 0.545, 0.115, 0.125, 0.017, 0)
    patch(s * 0.115, H * 0.588, 0.125, 0.035, 0.022, 0, rows=2)
# Mochila chica: volumen redondeado contra la espalda.
rows = []
back = -front
for i in range(9):
    t = i / 8
    z = H * (0.60 + 0.215 * t)
    swell = math.sin(math.pi * (0.06 + 0.88 * t)) ** 0.45
    line = []
    for k in range(17):
        a = math.pi * k / 16
        ex = math.copysign(abs(math.cos(a)) ** 0.55, math.cos(a)) * 0.145 * (0.72 + 0.28 * swell)
        ey = math.sin(a) ** 0.55 * 0.125 * swell * (1.12 - 0.3 * t)
        base, _ = hit((0, back * 0.6, z), (0, -back, 0))
        y = (base.y if base else 0) - back * 0.045 + back * (ey + 0.004 * noise.noise(Vector((ex * 20, t * 9, 2))))
        line.append(b.vert((ex, y, z), (ex * 2.4 + a, z * 2.4), Vector((math.cos(a), back * math.sin(a), (t - 0.5) * 1.2))))
    rows.append(line)
b.grid(rows, 1)
for line, up in ((rows[0], -1), (rows[-1], 1)):
    c = sum((Vector(b.verts[i]) for i in line), Vector()) / len(line)
    ids = [b.vert(b.verts[i], (b.verts[i][0] * 2.4, b.verts[i][1] * 2.4), (0, 0, up)) for i in line]
    m = b.vert(c, (0, 0), (0, 0, up))
    for p, q in zip(ids, ids[1:]):
        b.face((m, p, q), 1)
for s in (-1, 1):
    # Correas de la mochila.
    path = []
    for i in range(12):
        t = i / 11
        if t < 0.72:
            z = H * (0.66 + 0.17 * t / 0.72)
            where, normal = hit((s * (0.105 + 0.012 * t), front * 0.6, z), (0, -front, 0))
        else:
            k = (t - 0.72) / 0.28
            where, normal = hit((s * 0.115, front * (0.06 - 0.14 * k), H * 1.0), (0, 0, -1))
        if where:
            path.append(where + normal * 0.004)
    if len(path) > 3:
        b.tube(path, [lambda a: 0.016 * abs(math.cos(a)) + 0.007] * len(path), 6, 2, v_scale=2.4, cap=False)
# Antiparras.
head = [v.co for v, t in zip(suit.data.vertices, [region(v) for v in suit.data.vertices]) if v.co.z > H * 0.90 and v.co.z < H * 0.95]
lo, hi = [min(p[i] for p in head) for i in range(3)], [max(p[i] for p in head) for i in range(3)]
c0 = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, H * 0.922))
rx, ry = (hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2
rows = [[], [], [], []]
for i in range(25):
    a = 2 * math.pi * i / 24
    k = max(0.0, min(1.0, math.cos(a) * 2.2))
    half, out = 0.011 + 0.021 * k, 0.004 + 0.017 * k
    d = Vector((math.sin(a), front * math.cos(a), 0))
    for row, (dz, extra) in zip(rows, ((-half, -0.002), (-half * 0.75, out), (half * 0.75, out), (half, -0.002))):
        row.append(b.vert(c0 + Vector((d.x * (rx + extra), d.y * (ry + extra), dz)), (a * 0.25, dz * 2.4), d + Vector((0, 0, dz * 20))))
b.grid(rows, 2)
extra = b.build("extra", MATS)
bpy.context.view_layer.update()
take_weights(extra)

bpy.data.objects.remove(body)
bpy.ops.object.select_all(action="DESELECT")
for o in (extra, hands, suit):
    o.select_set(True)
    for name in [a.name for a in o.data.color_attributes]:
        o.data.color_attributes.remove(o.data.color_attributes[name])
bpy.context.view_layer.objects.active = suit
bpy.ops.object.join()
body = suit
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.uv.cube_project(cube_size=0.42)
bpy.ops.object.mode_set(mode="OBJECT")
if body.data.has_custom_normals:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
body.data.shade_smooth()
only(body)
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
body.parent = rig
body.modifiers.new("Armature", "ARMATURE").object = rig
rig.data.pose_position = "POSE"
# El cuerpo tiene que mirar a +Y de Blender (-Z del juego).
if front < 0:
    rig.rotation_mode = "XYZ"
    rig.rotation_euler = (0, 0, math.pi)
body.name = body.data.name = "LOD0"
print("TRIS player", triangles(body), "frente", front, sorted(a.name for a in bpy.data.actions))
export(os.path.join(OUT, "player.glb"), colors=False, animations=True)
