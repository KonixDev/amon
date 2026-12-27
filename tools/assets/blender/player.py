"""Jugador: persona de Microsoft Rocketbox (MIT) sobre el esqueleto y los clips CC0 de Quaternius, con ropa de isla fria.

La malla se acomoda hueso por hueso a la pose de reposo del esqueleto de los clips: asi los clips no se tocan y los
nombres de los huesos son los de siempre."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import Builder, cli, decimate, duplicate, export, material, only, pixels, reset, save_pixels, triangles

SRC, OUT, DONOR = cli()
CLIPS = {
    "Idle_Loop": "idle", "Walk_Loop": "walk", "Sprint_Loop": "run", "Crouch_Idle_Loop": "crouch_idle",
    "Crouch_Fwd_Loop": "crouch_walk", "Jump_Start": "jump", "Pistol_Aim_Neutral": "aim", "Death01": "death",
    "Sword_Attack": "swing", "Hit_Chest": "hurt",
}
MATS = ["body", "leather", "head", "knit", "canvas"]
LOD1, LOD2 = 4200, 1300

reset()
bpy.ops.import_scene.gltf(filepath=SRC)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in list(bpy.data.objects):
    if o != rig:
        bpy.data.objects.remove(o)
for action in list(bpy.data.actions):
    if action.name in CLIPS:
        action.name = CLIPS[action.name]
    else:
        bpy.data.actions.remove(action)
clips = set(bpy.data.actions)
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
to = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}
tail = {b.name: rig.matrix_world @ b.tail_local for b in rig.data.bones}

known = set(bpy.data.objects)
pace = bpy.context.scene.render.fps, bpy.context.scene.render.fps_base
bpy.ops.import_scene.fbx(filepath=os.path.join(DONOR, os.path.basename(DONOR.rstrip("/\\")) + ".fbx"), use_anim=False)
# El FBX cambia los cuadros por segundo de la escena, y con eso el largo de los clips.
bpy.context.scene.render.fps, bpy.context.scene.render.fps_base = pace
fresh = [o for o in bpy.data.objects if o not in known]
donor = next(o for o in fresh if o.type == "ARMATURE")
body = next(o for o in fresh if o.type == "MESH")
at = {b.name.replace("Bip01 ", ""): donor.matrix_world @ b.head_local for b in donor.data.bones}


# 1. De un esqueleto al otro: cada hueso lleva su giro, su lugar y el largo que le toca.
def stretch(direction, amount):
    """Alarga solo a lo largo del hueso: el grosor queda."""
    d = direction.normalized()
    return Matrix.Identity(3) + (amount - 1) * Matrix([[d[i] * d[j] for j in range(3)] for i in range(3)])


def place(turn, source, target):
    return Matrix.Translation(target) @ turn.to_4x4() @ Matrix.Translation(-source)


def frame(along, side):
    x = along.normalized()
    z = x.cross(side).normalized()
    return Matrix((x, z.cross(x), z)).transposed()


still = Matrix.Identity(3)
move, name_of = {}, {}


def put(source, target, turn, end=None, target_end=None, whole=False):
    if end is not None:
        a, b = end - at[source], target_end - to[target]
        k = b.length / a.length
        turn = turn @ (still * k if whole else stretch(a, k))
    move[source] = place(turn, at[source], to[target])
    name_of[source] = target


put("Pelvis", "pelvis", still, at["Spine"], to["spine_01"])
put("Spine", "spine_01", still, at["Spine1"], to["spine_02"])
put("Spine1", "spine_02", still, at["Spine2"], to["spine_03"])
put("Spine2", "spine_03", still, at["Neck"], to["neck_01"])
put("Neck", "neck_01", still)
put("Head", "Head", still)
for s, e in (("L", "l"), ("R", "r")):
    shoulder = to[f"upperarm_{e}"] - at[f"{s} UpperArm"]
    move[f"{s} Clavicle"], name_of[f"{s} Clavicle"] = Matrix.Translation(shoulder), f"clavicle_{e}"
    turn = still
    for a, b, c, d in (("UpperArm", "Forearm", "upperarm", "lowerarm"), ("Forearm", "Hand", "lowerarm", "hand")):
        way, goal = at[f"{s} {b}"] - at[f"{s} {a}"], to[f"{d}_{e}"] - to[f"{c}_{e}"]
        turn = (turn @ way).rotation_difference(goal).to_matrix() @ turn
        put(f"{s} {a}", f"{c}_{e}", turn, at[f"{s} {b}"], to[f"{d}_{e}"])
    # La mano, por la palma: del nudillo del medio y del indice al meñique.
    way, goal = at[f"{s} Finger2"] - at[f"{s} Hand"], to[f"middle_01_{e}"] - to[f"hand_{e}"]
    palm = frame(goal, to[f"pinky_01_{e}"] - to[f"index_01_{e}"]) @ frame(way, at[f"{s} Finger4"] - at[f"{s} Finger1"]).transposed()
    put(f"{s} Hand", f"hand_{e}", palm @ stretch(way, goal.length / way.length))
    for finger, name in enumerate(("thumb", "index", "middle", "ring", "pinky")):
        turn = palm
        joints = [f"{s} Finger{finger}", f"{s} Finger{finger}1", f"{s} Finger{finger}2"]
        for k, joint in enumerate(joints):
            way = at[joints[k + 1]] - at[joint] if k < 2 else at[joint] - at[joints[1]]
            goal = tail[f"{name}_0{k + 1}_{e}"] - to[f"{name}_0{k + 1}_{e}"]
            turn = (turn @ way).rotation_difference(goal).to_matrix() @ turn
            put(joint, f"{name}_0{k + 1}_{e}", turn @ stretch(way, min(1.35, goal.length / way.length)))
    for a, b, c, d in (("Thigh", "Calf", "thigh", "calf"), ("Calf", "Foot", "calf", "foot")):
        way, goal = at[f"{s} {b}"] - at[f"{s} {a}"], to[f"{d}_{e}"] - to[f"{c}_{e}"]
        put(f"{s} {a}", f"{c}_{e}", way.rotation_difference(goal).to_matrix(), at[f"{s} {b}"], to[f"{d}_{e}"])
    # El pie solo gira de costado: la suela sigue apoyada.
    way, goal = at[f"{s} Toe0"] - at[f"{s} Foot"], to[f"ball_{e}"] - to[f"foot_{e}"]
    turn = Vector((way.x, way.y, 0)).rotation_difference(Vector((goal.x, goal.y, 0))).to_matrix()
    goal = to[f"foot_{e}"].copy()
    goal.z = at[f"{s} Foot"].z
    foot = place(turn, at[f"{s} Foot"], goal)
    move[f"{s} Foot"] = move[f"{s} Toe0"] = foot
    name_of[f"{s} Foot"], name_of[f"{s} Toe0"] = f"foot_{e}", f"ball_{e}"

groups = {g.index: g.name.replace("Bip01 ", "") for g in body.vertex_groups}
world = body.matrix_world.copy()
points, weights = [], []
for v in body.data.vertices:
    p, out, total, mine = world @ v.co, Vector(), 0.0, {}
    for g in v.groups:
        bone = groups[g.group] if groups[g.group] in move else "Head"
        if g.weight > 0:
            out += (move[bone] @ p) * g.weight
            total += g.weight
            mine[name_of[bone]] = mine.get(name_of[bone], 0) + g.weight
    points.append(out / total)
    weights.append({k: w / total for k, w in mine.items()})
for m in list(body.modifiers):
    body.modifiers.remove(m)
body.parent = None
body.matrix_world = Matrix.Identity(4)
body.vertex_groups.clear()
only(body)
if body.data.has_custom_normals:
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
if body.data.shape_keys:
    body.shape_key_clear()
for v, p in zip(body.data.vertices, points):
    v.co = p
for v, mine in zip(body.data.vertices, weights):
    for bone, w in mine.items():
        (body.vertex_groups.get(bone) or body.vertex_groups.new(name=bone)).add([v.index], w, "REPLACE")
for o in fresh:
    if o != body:
        bpy.data.objects.remove(o)
for action in list(bpy.data.actions):
    if action not in clips:
        bpy.data.actions.remove(action)

# 2. Materiales: cuerpo, guantes y cabeza. Las tarjetas de pelo se van: van debajo del gorro.
old = [m.name.lower() for m in body.data.materials]
main = [max(w, key=w.get) for w in weights]
HAND = ("hand", "index", "middle", "ring", "pinky", "thumb")
slots = []
for poly in body.data.polygons:
    name = old[poly.material_index]
    if "head" in name:
        slots.append(2)
    elif "body" in name:
        slots.append(1 if sum(main[i].startswith(HAND) for i in poly.vertices) * 2 > len(poly.vertices) else 0)
    else:
        slots.append(-1)
body.data.materials.clear()
for m in MATS:
    body.data.materials.append(material(m))
for poly, slot in zip(body.data.polygons, slots):
    poly.material_index = max(slot, 0)
    poly.use_smooth = True
    poly.select = False
layer = body.data.uv_layers.active
layer.name = "UVMap"

# 3. Texturas: el mismo relieve y las mismas costuras, con otra ropa.
JACKET, TROUSERS, BOOTS, GLOVES = 1, 2, 3, 4
HEM = 0.98


def islands():
    """Altura media de cada pedazo de tela: la costura del uv separa la campera del pantalon."""
    root = list(range(len(body.data.polygons)))

    def top(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    seen = {}
    for poly in body.data.polygons:
        for loop, vert in zip(poly.loop_indices, poly.vertices):
            key = (vert, *(round(c, 4) for c in layer.data[loop].uv))
            root[top(poly.index)] = top(seen.setdefault(key, poly.index))
    sums = {}
    for poly in body.data.polygons:
        z, n = sums.get(top(poly.index), (0.0, 0))
        sums[top(poly.index)] = (z + poly.center.z, n + 1)
    return [sums[top(p.index)][0] / sums[top(p.index)][1] for p in body.data.polygons]


body.data.update()
piece = islands()


def cloth(poly):
    if slots[poly.index] == 1:
        return GLOVES
    bones = [main[i] for i in poly.vertices]
    if any(b.startswith(("foot", "ball")) for b in bones):
        return BOOTS
    if any(b.startswith(("calf", "thigh")) for b in bones):
        return TROUSERS
    return JACKET if piece[poly.index] > HEM else TROUSERS


SIDE = 1024
mask = np.zeros((SIDE, SIDE), np.uint8)
height = np.zeros((SIDE, SIDE), np.float32)
for poly in body.data.polygons:
    if slots[poly.index] not in (0, 1):
        continue
    kind = cloth(poly)
    uv = [np.array(layer.data[i].uv) % 1.0001 * SIDE for i in poly.loop_indices]
    zs = [body.data.vertices[i].co.z for i in poly.vertices]
    for k in range(1, len(uv) - 1):
        (ax, ay), (bx, by), (cx, cy) = uv[0], uv[k], uv[k + 1]
        area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(area) < 1e-6:
            continue
        x0, x1 = int(max(min(ax, bx, cx) - 2, 0)), int(min(max(ax, bx, cx) + 3, SIDE))
        y0, y1 = int(max(min(ay, by, cy) - 2, 0)), int(min(max(ay, by, cy) + 3, SIDE))
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        v = ((gx - ax) * (cy - ay) - (cx - ax) * (gy - ay)) / area
        w = ((bx - ax) * (gy - ay) - (gx - ax) * (by - ay)) / area
        inside = (v > -0.05) & (w > -0.05) & (v + w < 1.05)
        mask[y0:y1, x0:x1][inside] = kind
        height[y0:y1, x0:x1][inside] = (zs[0] * (1 - v - w) + zs[k] * v + zs[k + 1] * w)[inside]


def load(kind):
    stem = next(f for f in sorted(os.listdir(DONOR)) if f.endswith(f"_{kind}.tga"))
    img = bpy.data.images.load(os.path.join(DONOR, stem))
    img.colorspace_settings.name = "Non-Color"
    return pixels(img)[..., :3]


def clouds(side, cell, seed):
    """Ruido suave que se repite, entre 0 y 1."""
    rng = np.random.default_rng(seed)
    total, weight = np.zeros((side, side), np.float32), 0.0
    for octave in range(5):
        n = cell * 2 ** octave
        grid = rng.random((n, n), np.float32)
        t = np.arange(side) / side * n
        i, f = t.astype(int) % n, (t % 1).astype(np.float32)
        f = f * f * (3 - 2 * f)
        rows = grid[i] * (1 - f)[:, None] + grid[(i + 1) % n] * f[:, None]
        total += (rows[:, i] * (1 - f) + rows[:, (i + 1) % n] * f) * 0.5 ** octave
        weight += 0.5 ** octave
    return total / weight


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


color, shine, bump = load("body_color"), load("body_specular"), load("body_normal")
S = color.shape[0]
grow = S // SIDE
mask, height = (np.repeat(np.repeat(a, grow, 0), grow, 1) for a in (mask, height))
light = color.max(axis=2)
yellow = (color[..., 0] - color[..., 2] > 0.28) & (light > 0.35)
mask = np.where(yellow & np.isin(mask, (TROUSERS, JACKET)), BOOTS, mask)
shirt = (light > 0.42) & ~yellow & (mask != GLOVES)
patches, grain, fine = clouds(S, 6, 3), clouds(S, 90, 5), clouds(S, 220, 9)
weave = 0.5 + 0.5 * np.sin(np.arange(S) * math.pi / 2)[None, :] * np.sin(np.arange(S) * math.pi / 2)[:, None]
out = np.zeros_like(color)
rough = np.full((S, S), 0.86, np.float32)
TONES = {JACKET: (0.318, 0.312, 0.236), TROUSERS: (0.232, 0.218, 0.196), BOOTS: (0.150, 0.158, 0.146), GLOVES: (0.300, 0.262, 0.215)}
for kind, tone in TONES.items():
    here = mask == kind
    base = max(float(np.median(light[here & ~shirt])) if here.any() else 0.2, 0.05)
    shade = np.clip(light / base, 0.35, 1.9)[..., None] ** (0.55 if kind in (BOOTS, GLOVES) else 0.9)
    out = np.where(here[..., None], np.array(tone, np.float32) * shade, out)
out = np.where(shirt[..., None], np.array((0.40, 0.37, 0.32), np.float32) * (light / 0.62)[..., None], out)
# Encerado gastado: aclara en los bordes del relieve, manchas de humedad y barro que sube desde los pies.
slope = np.abs(bump[..., 0] - 0.5) + np.abs(bump[..., 1] - 0.5)
worn = step(0.12, 0.42, slope) * step(0.44, 0.66, fine) * (mask == JACKET)
out = out * (0.88 + 0.24 * patches + 0.16 * (grain - 0.5) + 0.05 * (weave - 0.5))[..., None]
out = out + worn[..., None] * np.array((0.055, 0.053, 0.043), np.float32)
mud = step(0.62, 0.05, height + (patches - 0.5) * 0.7) * step(0.30, 0.62, grain * 0.5 + patches * 0.5) * np.isin(mask, (TROUSERS, BOOTS))
out = out * (1 - 0.72 * mud[..., None]) + np.array((0.215, 0.175, 0.130), np.float32) * (0.72 * mud * (0.75 + 0.5 * grain))[..., None]
rough = np.where(mask == JACKET, 0.74 + 0.20 * patches, rough)
rough = np.where(mask == BOOTS, 0.50 + 0.25 * patches, rough)
rough = np.where(mask == GLOVES, 0.80, rough) + 0.22 * mud
rough = np.clip(rough - 0.10 * worn, 0.05, 1)
hollow = np.clip(0.55 + 0.45 * np.clip(light / 0.22, 0, 1), 0, 1)
# El azul dice que se tiñe en cada jugador (el metal es cero): 1 = campera, 0,5 = pantalon.
tint = np.where(shirt | yellow, 0, np.where(mask == JACKET, 1.0, np.where(mask == TROUSERS, 0.5, 0.0)))
relief = bump.copy()
relief[..., :2] = np.clip(0.5 + (relief[..., :2] - 0.5) * 1.15, 0, 1)
for name in ("body", "leather"):
    save_pixels(np.clip(out, 0, 1), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(relief, os.path.join(OUT, f"{name}.normal.png"), "Non-Color")
    # El cuero, apenas mas liso; si fuera identico, el empaquetado lo juntaria con el cuerpo.
    save_pixels(np.stack([hollow, rough * (0.9 if name == "leather" else 1), tint], axis=2), os.path.join(OUT, f"{name}.orm.png"), "Non-Color")
face, gloss = load("head_color"), load("head_specular").max(axis=2)
grey = face.mean(axis=2, keepdims=True)
save_pixels(np.clip((grey + (face - grey) * 0.86) * np.array((0.90, 0.88, 0.88), np.float32), 0, 1), os.path.join(OUT, "head.color.png"))
save_pixels(load("head_normal"), os.path.join(OUT, "head.normal.png"), "Non-Color")
save_pixels(np.stack([np.ones_like(gloss), np.clip(0.68 - gloss * 0.55, 0.12, 1), np.zeros_like(gloss)], axis=2), os.path.join(OUT, "head.orm.png"), "Non-Color")
# Para saber si el verde del relieve mira para arriba: un relieve de verdad no tiene rotor.
gx, gy = bump[..., 0] - 0.5, bump[..., 1] - 0.5
print("RELIEVE", float((np.gradient(gx, axis=0) * np.gradient(gy, axis=1)).sum()))


# 4. Gorro, cuello, mochila y manta: se apoyan sobre el cuerpo con rayos.
def drop(obj, kill):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if kill(f)], context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


drop(body, lambda f: slots[f.index] < 0)
# Entero y sin gorro: sobre este se arma la ropa de los guardias (`guards.py`).
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "body.blend"), copy=True)
bpy.context.view_layer.update()
FRONT = -1
skull = duplicate(body, "skull")
drop(skull, lambda f: f.material_index != 2)
bpy.context.view_layer.update()
CROWN = max(v.co.z for v in skull.data.vertices)
high = [v.co for v in skull.data.vertices if v.co.z > CROWN - 0.12]
centre = Vector((0, (min(p.y for p in high) + max(p.y for p in high)) / 2, CROWN - 0.115))


def cast(obj, origin, direction, reach=1.0):
    ok, where, normal, _ = obj.ray_cast(Vector(origin), Vector(direction), distance=reach)
    return (where, normal) if ok else (None, None)


def skull_at(a, tilt):
    d = Vector((math.sin(a) * math.cos(tilt), FRONT * math.cos(a) * math.cos(tilt), math.sin(tilt)))
    where, _ = cast(skull, centre + d * 0.4, -d, 0.4)
    return d, (where - centre).length if where else 0.10


cap = Builder()
AROUND, UP = 40, 13
edge = [0.02 + 0.19 * math.cos(2 * math.pi * i / AROUND) for i in range(AROUND)]
table = np.zeros((UP, AROUND))
for r in range(UP):
    for i in range(AROUND):
        low = edge[i]
        table[r, i] = skull_at(2 * math.pi * i / AROUND, low + (math.pi / 2 - low) * r / (UP - 1))[1]
# La lana no copia las orejas: se alisa y queda siempre por fuera.
soft = np.minimum.reduce([np.roll(table, k, 1) for k in (-3, -2, -1, 0, 1, 2, 3)])
# Solo a los costados: la frente y la nuca van como son.
ears = np.clip((np.abs(np.sin(np.arange(AROUND) / AROUND * 2 * math.pi)) - 0.80) / 0.12, 0, 1)[None, :]
soft = table * (1 - ears) + soft * ears
for _ in range(3):
    soft = (np.roll(soft, 1, 1) + soft * 2 + np.roll(soft, -1, 1)) / 4
rows = []
for r, thick in [(0, -0.002), (0, 0.011), (1, 0.015), (2, 0.015), (3, 0.012), (3, 0.008)] + [(r, 0.009) for r in range(4, UP)]:
    line = []
    for i in range(AROUND + 1):
        k = i % AROUND
        a, tilt = 2 * math.pi * k / AROUND, edge[k] + (math.pi / 2 - edge[k]) * r / (UP - 1)
        d = Vector((math.sin(a) * math.cos(tilt), FRONT * math.cos(a) * math.cos(tilt), math.sin(tilt)))
        slack = 0.007 * max(0, math.sin(tilt)) ** 2 + 0.003 * noise.noise(d * 5)
        line.append(cap.vert(centre + d * (soft[r, k] + thick + slack), (i / AROUND * 1.6, (r + thick * 30) / UP * 0.7), d))
    rows.append(line)
cap.grid(rows, 3)
drop(body, lambda f: f.material_index == 2 and all((v.co - centre).length > 0.06 and math.asin(max(-1, min(1, (v.co - centre).normalized().z))) > 0.02 + 0.19 * FRONT * (v.co - centre).normalized().y + 0.16 for v in f.verts))


def ring(b, z, size, mat, sides=30, lift=0.0, out=0.35):
    """Rollo de tela que rodea el cuello a una altura."""
    near = [v.co.y for v in body.data.vertices if abs(v.co.z - z) < 0.02 and abs(v.co.x) < 0.10]
    middle = (min(near) + max(near)) / 2
    path = []
    for i in range(sides + 2):
        a = 2 * math.pi * i / sides + math.pi
        d = Vector((math.sin(a), math.cos(a) * FRONT, 0))
        where, _ = cast(body, Vector((0, middle, z)) + d * 0.16, -d, 0.16)
        reach = (where - Vector((0, middle, z))).length if where else 0.06
        path.append(Vector((0, middle, z)) + d * (min(reach, 0.095) + size * out) + Vector((0, 0, lift * (1 - math.cos(a)) / 2 + 0.004 * noise.noise(d * 3 + Vector((z * 9, 0, 0))))))
    b.tube(path, [size] * len(path), 9, mat, v_scale=2.4, cap=False)


scarf = Builder()
NECK = to["neck_01"].z
ring(scarf, NECK + 0.012, 0.027, 3, lift=0.030)
ring(scarf, NECK + 0.046, 0.022, 3, lift=0.026)


# La mochila: lona con tapa, bolsillo y una manta enrollada arriba.
pack = Builder()
BACK = -FRONT


def spine_y(z):
    where, _ = cast(body, (0, BACK * 0.6, z), (0, -BACK, 0))
    return where.y if where else 0.1


def bag(b, cx, low, top, half, deep, base, mat, power=0.45, seed=0):
    """Bulto redondeado contra algo que queda a la altura `base(z)`."""
    rows = []
    for i in range(11):
        t = i / 10
        z = low + (top - low) * t
        swell = math.sin(math.pi * (0.05 + 0.90 * t)) ** power
        line = []
        for k in range(21):
            a = math.pi * k / 20
            ex = math.copysign(abs(math.cos(a)) ** 0.5, math.cos(a)) * half * (0.80 + 0.20 * swell)
            ey = math.sin(a) ** 0.5 * deep * swell * (1.10 - 0.22 * t) + 0.007 * noise.noise(Vector((ex * 16, t * 7, seed)))
            line.append(b.vert((cx + ex, base(z) + BACK * ey, z), ((cx + ex) * 5.0 + math.sin(a) * 0.3, z * 5.0), Vector((math.cos(a), BACK * math.sin(a), (t - 0.5) * 1.2))))
        rows.append(line)
    b.grid(rows, mat)
    for line, up in ((rows[0], -1), (rows[-1], 1)):
        c = sum((Vector(b.verts[i]) for i in line), Vector()) / len(line)
        ids = [b.vert(b.verts[i], (b.verts[i][0] * 5.0, b.verts[i][1] * 5.0), (0, 0, up)) for i in line]
        m = b.vert(c, (c.x * 5.0, c.y * 5.0), (0, 0, up))
        for p, q in zip(ids, ids[1:]):
            b.face((m, p, q), mat)


LOW, TOP = 1.055, 1.415
rest = lambda z: spine_y(max(1.12, min(1.36, z))) - BACK * 0.02
bag(pack, 0, LOW, TOP, 0.150, 0.150, rest, 4)
bag(pack, 0, LOW + 0.03, LOW + 0.20, 0.105, 0.050, lambda z: rest(z) + BACK * 0.135, 4, seed=4)
bag(pack, 0, TOP - 0.115, TOP + 0.022, 0.158, 0.172, rest, 4, power=0.25, seed=8)
for s in (-1, 1):
    bag(pack, s * 0.150, LOW + 0.03, LOW + 0.19, 0.036, 0.095, lambda z: rest(z) + BACK * 0.025, 4, seed=s)
    pack.tube([Vector((s * 0.075, rest(1.2) + BACK * y, z)) for y, z in ((0.183, TOP - 0.10), (0.190, TOP - 0.14), (0.182, LOW + 0.20), (0.188, LOW + 0.15))], [lambda a: 0.011 * abs(math.cos(a)) + 0.004] * 4, 6, 4, v_scale=5.0)
roll = Vector((0, rest(TOP) + BACK * 0.075, TOP + 0.068))
path = [roll + Vector((x, 0.004 * noise.noise(Vector((x * 9, 1, 2))), 0.006 * noise.noise(Vector((x * 7, 5, 2))))) for x in np.linspace(-0.215, 0.215, 13)]
pack.tube(path, [0.056 + 0.004 * math.cos(i * 1.7) - (0.008 if i in (0, 12) else 0) - (0.007 if i in (3, 9) else 0) for i in range(13)], 16, 4, v_scale=5.0, u_repeat=1.8)
for x in (-0.108, 0.108):
    circle = [roll + Vector((x, math.sin(a) * 0.053, math.cos(a) * 0.053)) for a in np.linspace(0, 2 * math.pi, 17)]
    pack.tube(circle, [lambda a: 0.010 * abs(math.cos(a)) + 0.003] * 17, 6, 4, v_scale=5.0, cap=False)

straps = Builder()
for s in (-1, 1):
    path = []
    for i in range(19):
        t = i / 18
        if t < 0.30:
            k = t / 0.30
            origin, ray = (s * (0.165 - 0.045 * k), FRONT * 0.6, 1.16 + 0.10 * k), (0, -FRONT, 0)
        elif t < 0.62:
            k = (t - 0.30) / 0.32
            origin, ray = (s * (0.120 - 0.010 * k), FRONT * 0.6, 1.26 + 0.16 * k), (0, -FRONT, 0)
        else:
            k = (t - 0.62) / 0.38
            origin, ray = (s * (0.110 + 0.004 * k), FRONT * (0.045 - 0.155 * k), 1.75), (0, 0, -1)
        where, normal = cast(body, origin, ray)
        if where and (where - Vector((0, 0, 1.3))).length < 0.35:
            path.append(where + normal * 0.006)
    for _ in range(4):
        path = [path[0]] + [(a + b * 2 + c) / 4 for a, b, c in zip(path, path[1:], path[2:])] + [path[-1]]
    if len(path) > 3:
        straps.tube(path, [lambda a: 0.021 * abs(math.cos(a)) + 0.005] * len(path), 8, 4, v_scale=5.0, cap=False)
bpy.data.objects.remove(skull)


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


extra = []
for name, b, bone in (("cap", cap, "Head"), ("scarf", scarf, None), ("pack", pack, "spine_03"), ("straps", straps, None)):
    obj = b.build(name, MATS)
    obj.data.color_attributes.remove(obj.data.color_attributes[0])
    bpy.context.view_layer.update()
    if bone:
        obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    else:
        take_weights(obj)
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    obj.data.shade_smooth()
    extra.append(obj)
for name in [a.name for a in body.data.color_attributes]:
    body.data.color_attributes.remove(body.data.color_attributes[name])
bpy.ops.object.select_all(action="DESELECT")
for o in [body] + extra:
    o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body.data.shade_smooth()
only(body)
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
print("ALTO", max(v.co.z for v in body.data.vertices), min(v.co.z for v in body.data.vertices))

# 5. Niveles: los tres comparten esqueleto y materiales.
body.name = body.data.name = "LOD0"
levels = [body]
for i, limit in ((1, LOD1), (2, LOD2)):
    levels.append(decimate(duplicate(body, f"LOD{i}"), limit))
for obj in levels:
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig
rig.data.pose_position = "POSE"
# El cuerpo tiene que mirar a +Y de Blender (-Z del juego).
rig.rotation_mode = "XYZ"
rig.rotation_euler = (0, 0, math.pi)
print("TRIS player", [triangles(o) for o in levels], sorted(a.name for a in bpy.data.actions))
export(os.path.join(OUT, "player.glb"), colors=False, animations=True)
