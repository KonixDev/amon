"""Gente vestida de grab3d.com (CC0) sobre el esqueleto del juego: los guardias y, de sus prendas, la ropa de los jugadores.

    blender -b -P outfits.py -- <originales> <salida> <qué> <clips.glb> <hombre> <mujer>

`qué` = un rango (`lookout`, `soldier`, `heavy`) o una prenda (`coat`, `pants`, `boots`). `hombre` y `mujer` = carpetas de
`people.py`. A los guardias les prestan las manos: las del original son un guante tieso, sin dedos que se cierren. La prenda sale
dos veces, `coat_m` y `coat_f`, cada una por fuera de su cuerpo."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from common import cli, decimate, duplicate, export, material, only, pixels, reset, save_pixels, triangles, weld
from skeleton import FINGERS, bind, hang, load_skeleton, moves, settle, spine_marks, top4
from texels import blur, clouds, step, texels

SRC, OUT, WHAT, CLIPS, MAN, WOMAN = cli()
BONES = {
    "Hips": "pelvis", "Spine02": "spine_01", "Spine01": "spine_02", "Spine": "spine_03", "neck": "neck_01", "Head": "Head", "head_end": "Head", "headfront": "Head",
    "Shoulder": "clavicle", "Arm": "upperarm", "ForeArm": "lowerarm", "Hand": "hand", "UpLeg": "thigh", "Leg": "calf", "Foot": "foot", "ToeBase": "ball",
}
# source: el modelo. limits: triángulos por nivel, con las manos. gloves: color del guante; sin él, la piel de la persona.
# tone: cuánto color queda y cuánta luz. band: el brazalete rojo de la guardia.
WHOLE = {
    "lookout": dict(source="female-pilot", hands=WOMAN, flesh=(0.80, 0.66, 0.56), head=0.94, limits=(14500, 4200, 1200), tone=(0.80, 0.86)),
    "soldier": dict(source="soldier", hands=MAN, limits=(14500, 4200, 1200), tone=(0.62, 0.74), gloves=(0.13, 0.14, 0.12)),
    "heavy": dict(source="soldier", hands=MAN, limits=(9500, 2700, 800), tone=(0.10, 0.42), gloves=(0.075, 0.075, 0.08)),
}
# Una prenda suelta: entre qué alturas del original está (con el cuello a 1,488 m) y de qué color queda.
PIECES = {
    "coat": dict(source="female-pilot", limits=(6500, 1000), above=1.028, tone=(0.55, 1.0), dye=(1.30, 1.10, 0.90)),
    "pants": dict(source="female-soldier", limits=(4600, 640), above=0.243, below=1.083, tone=(0.30, 0.86), dye=(1.04, 0.96, 0.84)),
    "boots": dict(source="female-soldier", limits=(3600, 560), below=0.226, tone=(0.70, 0.66), dye=(1.0, 0.86, 0.74)),
}
PIECE = WHAT in PIECES
SPEC = PIECES[WHAT] if PIECE else WHOLE[WHAT]
SIDE = 1024 if PIECE else 2048
RED = np.array((0.42, 0.07, 0.05), np.float32)

reset()
rig, to, tail = load_skeleton(CLIPS, False)
known_objects = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, f"{SPEC['source']}-rigged.glb"))
fresh = [o for o in bpy.data.objects if o not in known_objects]
donor = next(o for o in fresh if o.type == "ARMATURE")
high = next(o for o in fresh if o.type == "MESH" and o.vertex_groups)
donor.animation_data_clear()
donor.data.pose_position = "REST"
bpy.context.view_layer.update()


def bone_of(name):
    for side, e in (("Left", "l"), ("Right", "r")):
        if name.startswith(side):
            return f"{BONES[name[len(side):]]}_{e}"
    return BONES[name]


at = {bone_of(b.name): donor.matrix_world @ b.head_local for b in donor.data.bones if b.name not in ("head_end", "headfront")}
grow = to["neck_01"].z / at["neck_01"].z
high.data.transform(Matrix.Scale(grow, 4) @ high.matrix_world)
at = {k: v * grow for k, v in at.items()}
high.parent = None
high.matrix_world = Matrix.Identity(4)
high.modifiers.clear()
for o in fresh:
    if o != high:
        bpy.data.objects.remove(o)
for group in list(high.vertex_groups):
    group.name = f"old {group.name}"
hips = (at["thigh_l"] + at["thigh_r"]) / 2
at |= spine_marks(Vector((0, hips.y, hips.z)), at["neck_01"], to)
move = moves(at, to, tail)
names = sorted(move)
column = {n: i for i, n in enumerate(names)}


def points_of(obj):
    co = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3).astype(float)


def table_of(obj):
    out = np.zeros((len(obj.data.vertices), len(names)))
    index = {g.index: column[bone_of(g.name[4:])] for g in obj.vertex_groups if g.name.startswith("old ")}
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group in index:
                out[v.index, index[g.group]] += g.weight
    out[out.sum(axis=1) < 1e-6, column["spine_02"]] = 1
    return top4(out / out.sum(axis=1, keepdims=True))


def cut(obj, doomed):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.flatnonzero(doomed)], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def slice_off(obj, point, way, where=None):
    """Corta derecho con un plano y tira lo que queda del lado de `way`; `where(centro)` = en qué zona."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    geom = [g for g in (*bm.verts, *bm.edges, *bm.faces) if where is None or where(g.co if isinstance(g, bmesh.types.BMVert) else sum((v.co for v in g.verts), Vector()) / len(g.verts))]
    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=point, plane_no=way)
    gone = [f for f in bm.faces if (where is None or where(f.calc_center_median())) and (f.calc_center_median() - Vector(point)).dot(Vector(way)) > 0]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def biggest(obj, share=0.02):
    """Saca las migas que dejan los cortes."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    seen, islands = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        stack, island = [v], []
        seen.add(v)
        while stack:
            q = stack.pop()
            island.append(q)
            for e in q.link_edges:
                o = e.other_vert(q)
                if o not in seen:
                    seen.add(o)
                    stack.append(o)
        islands.append(island)
    few = len(bm.verts) * share
    bmesh.ops.delete(bm, geom=[v for i in islands if len(i) < few for v in i], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


# 1. La malla liviana, sin manos, con todo el detalle de la original en la textura.
low = duplicate(high, "low")
weld(low)
if PIECE:
    if WHAT == "coat":
        weights = table_of(low)
        co = points_of(low)
        axis = np.array(at["neck_01"])
        reach = np.hypot(co[:, 0] - axis[0], co[:, 1] - axis[1] + (co[:, 2] - axis[2]).clip(0, 1) * 0.25)
        cut(low, (weights[:, column["Head"]] > 0.5) | ((co[:, 2] > axis[2] - 0.02) & (reach < 0.072)))
        for e, s in (("l", 1), ("r", -1)):
            way = (at[f"hand_{e}"] - at[f"lowerarm_{e}"]).normalized()
            slice_off(low, at[f"hand_{e}"] + way * 0.033, way, lambda c, s=s: s * c.x > 0.28)
        slice_off(low, (0, 0, SPEC["above"]), (0, 0, -1), lambda c: abs(c.x) < 0.28)
    else:
        if "above" in SPEC:
            slice_off(low, (0, 0, SPEC["above"]), (0, 0, -1))
        # Las manos cuelgan a la altura del pantalón.
        slice_off(low, (0, 0, SPEC["below"]), (0, 0, 1))
        cut(low, table_of(low)[:, [column[f"{n}_{e}"] for n in ("hand", "lowerarm", "upperarm") for e in "lr"]].sum(axis=1) > 0.3)
    biggest(low)
else:
    co = points_of(low)
    doomed = np.zeros(len(co), bool)
    for e, s in (("l", 1), ("r", -1)):
        wrist, way = np.array(at[f"hand_{e}"]), np.array((at[f"hand_{e}"] - at[f"lowerarm_{e}"]).normalized())
        along = (co - wrist) @ way
        doomed |= (along > (0.030 if "gloves" in SPEC else 0.012)) & (s * co[:, 0] > 0.25) & (co[:, 2] > 0.5)
    if WHAT == "heavy":
        # La cabeza va adentro del casco cerrado de `armor.py`.
        doomed |= co[:, 2] > at["neck_01"].z + 0.045
    cut(low, doomed)
bpy.ops.object.select_all(action="DESELECT")
SKIN_NAME = f"{WHAT}_cloth" if PIECE else "uniform"
HANDS = (1500, 420, 130)
decimate(low, SPEC["limits"][0] - (260 if PIECE else HANDS[0]))
low.data.materials.clear()
low.data.materials.append(material(SKIN_NAME))
while low.data.uv_layers:
    low.data.uv_layers.remove(low.data.uv_layers[0])
low.data.uv_layers.new(name="UVMap")
only(low)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.002, area_weight=0.3)
bpy.ops.uv.pack_islands(margin=0.002)
bpy.ops.object.mode_set(mode="OBJECT")
low.data.shade_smooth()


def bake():
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", 1
    sc.render.bake.use_selected_to_active, sc.render.bake.margin = True, 8
    sc.render.bake.cage_extrusion, sc.render.bake.max_ray_distance = 0.012, 0.035
    nodes = low.data.materials[0].node_tree.nodes
    target = nodes.new("ShaderNodeTexImage")
    nodes.active = target
    tree = high.data.materials[0].node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    end = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low

    def shoot(kind):
        img = bpy.data.images.new(kind, SIDE, SIDE, alpha=False, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        target.image = img
        bpy.ops.object.bake(type=kind)
        return pixels(img)[..., :3].copy()

    normal = shoot("NORMAL")
    glow = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(glow.outputs[0], end.inputs["Surface"])
    maps = []
    for plug in ("Base Color", "Roughness"):
        tree.links.new(shader.inputs[plug].links[0].from_socket, glow.inputs["Color"])
        maps.append(shoot("EMIT"))
    return maps[0], maps[1][..., 0], normal


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


color, rough, normal = bake()
color = srgb(color).astype(np.float32)

# 2. Al esqueleto del juego.
table = table_of(low)
source = points_of(low)
placed = settle(source, table, names, move)
if "head" in SPEC:
    # Los del original tienen la cabeza grande.
    k = 1 - (1 - SPEC["head"]) * table[:, column["Head"]][:, None]
    placed = np.array(to["Head"]) + (placed - np.array(to["Head"])) * k
low.data.vertices.foreach_set("co", placed.astype(np.float32).ravel())
low.data.update()
bind(low, table, names)

# 3. Los colores: menos juguete, más barro, y el brazalete.
uv = np.empty(len(low.data.loops) * 2, np.float32)
low.data.uv_layers[0].data.foreach_get("uv", uv)
uv = uv.reshape(-1, 2)
corners = [list(p.vertices) for p in low.data.polygons]
spots = [list(p.loop_indices) for p in low.data.polygons]
arms = table[:, [column[f"{n}_{e}"] for n in ("upperarm", "lowerarm") for e in "lr"]].sum(axis=1)
head = table[:, column["Head"]]
where, known = texels(SIDE, uv, corners, spots, np.concatenate([placed, arms[:, None], head[:, None]], axis=1))
x, y, z, arm, face = (where[..., i] for i in range(5))
dull = color @ np.array([0.2126, 0.7152, 0.0722], np.float32)
red_skin = (color[..., 0] - color[..., 2] > 0.10) & (dull > 0.30)
flesh = blur((step(0.4, 0.8, face) * red_skin).astype(np.float32), 3)[..., None]
left, light = SPEC["tone"]
toned = (dull[..., None] * (1 - left) + color * left) * light
# La cara conserva su color, un poco menos rosa.
color = toned * (1 - flesh) + (dull[..., None] * 0.18 + color * 0.82) * 0.90 * flesh
if PIECE:
    # El corderito queda como está: se tiñe lo oscuro.
    dark = step(0.42, 0.26, dull)[..., None] if WHAT == "coat" else 1.0
    color = color * (1 - dark) + color * np.array(SPEC["dye"], np.float32) * dark
patches, grain = clouds(SIDE, 9, 3), clouds(SIDE, 140, 5)
mud = known * step(0.62, 0.04, z + (patches - 0.5) * 0.5) * step(0.34, 0.66, patches * 0.5 + grain * 0.5)
color = color * (1 - 0.6 * mud[..., None]) + np.array((0.20, 0.165, 0.125), np.float32) * (0.6 * mud * (0.75 + 0.5 * grain))[..., None]
band = step(0.5, 0.8, arm) * step(0.315, 0.319, np.abs(x)) * step(0.385, 0.381, np.abs(x)) * known
if WHAT in ("lookout", "soldier"):
    color = color * (1 - band[..., None]) + (RED * (0.55 + 1.3 * dull[..., None])) * band[..., None]
rough = np.clip(np.maximum(rough, 0.55) + 0.18 * mud, 0.05, 1)
save_pixels(np.clip(color, 0, 1), os.path.join(OUT, f"{SKIN_NAME}.color.png"))
save_pixels(normal, os.path.join(OUT, f"{SKIN_NAME}.normal.png"), "Non-Color")
save_pixels(np.stack([np.ones_like(rough), rough, np.zeros_like(rough)], axis=2), os.path.join(OUT, f"{SKIN_NAME}.orm.png"), "Non-Color")


def body_of(folder):
    """La malla de cerca de una persona, suelta."""
    with bpy.data.libraries.load(os.path.join(folder, "body.blend")) as (_, here):
        here.objects = ["LOD0"]
    obj = here.objects[0]
    obj.name = obj.data.name = "person"
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = None
    obj.modifiers.clear()
    obj.matrix_world = Matrix.Identity(4)
    return obj


def hem(obj, way=None):
    """El borde se mete para adentro (de cerca no se ve una hoja de papel) o, con `way`, sigue un poco más para allá."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    edge = [e for e in bm.edges if e.is_boundary]
    normal = {v: v.normal.copy() for e in edge for v in e.verts}
    made = bmesh.ops.extrude_edge_only(bm, edges=edge)["geom"]
    place = {tuple(round(c, 6) for c in v.co): n for v, n in normal.items()}
    for v in made:
        if isinstance(v, bmesh.types.BMVert):
            out = place.get(tuple(round(c, 6) for c in v.co), Vector())
            v.co += way - out * 0.004 if way else out * -0.016
    bm.to_mesh(obj.data)
    bm.free()


def outside(obj, body, gap):
    """Empuja la prenda hasta quedar a `gap(altura)` por fuera del cuerpo, repartiendo el empujón entre los vecinos."""
    skin = BVHTree.FromPolygons([v.co.copy() for v in body.data.vertices], [list(p.vertices) for p in body.data.polygons])
    co = points_of(obj)
    ends = np.array([e.vertices[:] for e in obj.data.edges])
    many = np.maximum(np.bincount(ends.ravel(), minlength=len(co)), 1)[:, None]
    for _ in range(3):
        push = np.zeros_like(co)
        for i, p in enumerate(co):
            near, way, _, far = skin.find_nearest(Vector(p))
            if near is None or far > 0.12:
                continue
            deep, room = (Vector(p) - near).dot(way), gap(p[2])
            if deep < room:
                push[i] = np.array(way) * (room - deep)
        for _ in range(14):
            total = np.zeros_like(push)
            np.add.at(total, ends[:, 0], push[ends[:, 1]])
            np.add.at(total, ends[:, 1], push[ends[:, 0]])
            soft = total / many
            size, mine = (np.linalg.norm(q, axis=1, keepdims=True) for q in (soft, push))
            push = np.where(size > mine, soft, push * 0.5 + soft * 0.5)
        co += push
    obj.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
    obj.data.update()


if PIECE:
    made = []
    for sex, folder in (("m", MAN), ("f", WOMAN)):
        body = body_of(folder)
        cut(body, points_of(body)[:, 2] > to["neck_01"].z + 0.03)
        cloth = duplicate(low, f"{WHAT}_{sex}")
        # La campera cae por fuera del cinturón, y la botamanga deja lugar para la caña.
        room = {"coat": lambda z: 0.010 + 0.030 * float(step(1.15, 1.07, z)), "pants": lambda z: 0.007 + 0.014 * float(step(0.52, 0.40, z)), "boots": lambda z: 0.008}[WHAT]
        outside(cloth, body, room)
        if WHAT == "boots":
            # La caña sigue por adentro de la botamanga.
            hem(cloth, Vector((0, 0, 0.045)))
        hem(cloth)
        bpy.data.objects.remove(body)
        for i, limit in enumerate(SPEC["limits"]):
            made.append(decimate(duplicate(cloth, f"{WHAT}_{sex}_{i}"), limit))
            made[-1].name = made[-1].data.name = f"{WHAT}_{sex}_{i}"
            only(made[-1])
            bpy.ops.object.vertex_group_limit_total(limit=4)
            bpy.ops.object.vertex_group_normalize_all(lock_active=False)
        bpy.data.objects.remove(cloth)
    for o in (low, high):
        bpy.data.objects.remove(o)
    print("TRIS", WHAT, [triangles(o) for o in made])
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "cloth.blend"), copy=True)
    hang(rig, made)
    rig.rotation_mode, rig.rotation_euler = "XYZ", (0, 0, math.pi)
    export(os.path.join(OUT, "cloth.glb"), colors=False, animations=False)
    sys.exit(0)


# 4. Las manos de la persona, con guante o sin él.
# El juego le pone luz de piel a una y de tela a la otra.
PALM = "gloves" if "gloves" in SPEC else "hands"


def hands():
    obj = body_of(SPEC["hands"])
    mine = points_of(obj)
    cuff = to["hand_l"].x - 0.035
    skin = {i for i, m in enumerate(obj.data.materials) if m.name.split(".")[0] in ("torso", "hands")}
    keep = np.zeros(len(mine), bool)
    for p in obj.data.polygons:
        if p.material_index in skin and min(abs(mine[i][0]) for i in p.vertices) > cuff:
            keep[list(p.vertices)] = True
    cut(obj, ~keep)
    spot = np.empty(len(obj.data.loops) * 2, np.float32)
    layer = obj.data.uv_layers[0]
    layer.name = "UVMap"
    layer.data.foreach_get("uv", spot)
    spot = spot.reshape(-1, 2)
    # Solo el pedazo de la textura donde están las manos (y no el del antebrazo, que es otra isla).
    low_uv, high_uv = np.array((0.345, 0.0)), np.array((0.785, 0.22))
    layer.data.foreach_set("uv", ((spot - low_uv) / (high_uv - low_uv)).clip(0, 1).astype(np.float32).ravel())
    if "gloves" in SPEC:
        obj.data.update()
        for v, n in [(v, v.normal.copy()) for v in obj.data.vertices]:
            v.co += n * 0.0028
    obj.data.materials.clear()
    obj.data.materials.append(material(PALM))
    for p in obj.data.polygons:
        p.material_index = 0
    a, b = (low_uv * SIDE).astype(int), (high_uv * SIDE).astype(int)

    def crop(kind):
        img = bpy.data.images.load(os.path.join(SPEC["hands"], f"head.{kind}.png"))
        img.colorspace_settings.name = "Non-Color"
        return pixels(img)[a[1] : b[1], a[0] : b[0], :3].copy()

    tone, relief, orm = crop("color"), crop("normal"), crop("orm")
    if "gloves" in SPEC:
        shade = tone.mean(axis=2)
        shade = np.clip(shade / np.maximum(blur(shade, 40), 0.05), 0.5, 1.5)
        noisy = clouds(SIDE, 170, 8)[: tone.shape[0], : tone.shape[1]]
        tone = np.array(SPEC["gloves"], np.float32) * (shade * (0.8 + 0.4 * noisy))[..., None]
        orm[..., 1] = 0.82
    else:
        tone = tone * np.array(SPEC["flesh"], np.float32)
    save_pixels(np.clip(tone, 0, 1), os.path.join(OUT, f"{PALM}.color.png"))
    save_pixels(relief, os.path.join(OUT, f"{PALM}.normal.png"), "Non-Color")
    save_pixels(orm, os.path.join(OUT, f"{PALM}.orm.png"), "Non-Color")
    return obj


palms = hands()
levels = []
for i, limit in enumerate(SPEC["limits"]):
    cloth = decimate(duplicate(low, "a"), limit - HANDS[i])
    fists = decimate(duplicate(palms, "b"), HANDS[i])
    bpy.ops.object.select_all(action="DESELECT")
    cloth.select_set(True)
    fists.select_set(True)
    bpy.context.view_layer.objects.active = cloth
    bpy.ops.object.join()
    cloth.name = cloth.data.name = f"LOD{i}"
    only(cloth)
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    levels.append(cloth)
for o in (low, high, palms):
    bpy.data.objects.remove(o)
hang(rig, levels)
print("TRIS", WHAT, [triangles(o) for o in levels], "alto", round(max(v.co.z for v in levels[0].data.vertices), 3))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "body.blend"), copy=True)
rig.rotation_mode = "XYZ"
rig.rotation_euler = (0, 0, math.pi)
export(os.path.join(OUT, "guard.glb"), colors=False, animations=False)
