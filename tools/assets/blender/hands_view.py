"""Cada objeto en la mano, visto desde la cámara del juego, sin abrir el juego. Sirve para corregir los agarres:
lee la tabla de `blood/entities/hands.blood` y las posturas de `viewmodel.blood`.
Uso: blender -b -P hands_view.py -- <hands.glb sin comprimir> <carpeta con las armas sin comprimir> <salida.png> [objeto ...]
`APUNTANDO=1` dibuja la postura de apuntar; `LEJOS=1`, desde el costado."""
import math
import os
import re
import sys

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
BLOOD = os.path.join(HERE, "../../../blood/entities")
MODEL, WEAPONS, OUT, *WANTED = sys.argv[sys.argv.index("--") + 1:]
AIM, FAR = "APUNTANDO" in os.environ, os.environ.get("LEJOS")
FILES = {"PISTOL_9MM": "pistol", "STONE_HATCHET": "hatchet", "ROCK": "rock_tool"}
SIZE = tuple(int(v) for v in os.environ.get("TAMANO", "640x400").split("x"))

table = open(os.path.join(BLOOD, "hands.blood")).read()
holds = open(os.path.join(BLOOD, "viewmodel.blood")).read()
NUMBER = r"(-?\d+(?:\.\d+)?)"
poses = re.search(r"pub const POSES.*?= \[(.*?)\]", table).group(1).replace('"', "").split(", ")
codes = {name: poses[int(k)] for name, k in re.findall(r"const (\w+): u64 = (\d+)", table)}
SCALE = float(re.search(r"HAND_SIZE: f64 = " + NUMBER, table).group(1))
LIMIT = float(re.search(r"WRIST_LIMIT: f64 = " + NUMBER, table).group(1))
ways = {name: Vector([float(v) for v in xyz]) for name, *xyz in re.findall(rf"const (DOWN|BRACED|AIMED|LEFT|SWUNG|PAIRED|PAIRED_LEFT|LOW|LOW_LEFT)\b.*?x: {NUMBER}, y: {NUMBER}, z: {NUMBER}", table)}


# Los que no siguen a los demás: a dónde va el antebrazo en la cadera y apuntando.
FIXED = {"left": ("LEFT", "LEFT"), "swing": ("SWUNG", "SWUNG"), "paired": ("LOW", "PAIRED"), "cupped": ("LOW_LEFT", "PAIRED_LEFT")}


def grips(section):
    body = re.search(rf"pub fn {section}\(.*?\n}}", table, re.S).group(0)
    out = {}
    for item, side, pose, numbers in re.findall(r"ItemId\.(\w+) => (?:\.Some\()?(at|braced|left|swing|paired|cupped)\((\w+), ([^)]*)\)", body):
        out[item] = (side, codes[pose], [float(v) for v in numbers.split(",")])
    return out


main, support = grips("grip_of"), grips("support_of")
sights = {n: [float(v) for v in xs] for n, *xs in re.findall(rf"ItemId\.(\w+) => sights_at\({NUMBER}, {NUMBER}, {NUMBER}, {NUMBER}, {NUMBER}\)", holds)}


def hold(item):
    line = re.search(rf"ItemId\.{item} => (.*?(?:Hold \{{|resting|sight_line).*?)\n(?:        amon|        //|        _)", holds[holds.index("pub fn hold_of"):], re.S).group(1)
    found = re.search(rf"(?:resting|gun|swung)\(([^)]*)\)", line)
    if found:
        v = [float(x) for x in found.group(1).split(",")] + [0.0]
        v = v[:6]
    else:
        v = [float(re.search(rf"\b{k}: {NUMBER}", line).group(1)) for k in ("x", "y", "z", "rx", "ry", "rz")]
    if AIM and item in sights:
        ry_, rz_, fx, fy, fz = sights[item]
        distance = float(re.search(rf"sight_line\(item, {NUMBER}", line).group(1))
        ry, rx = math.atan2(fx, rz_ - fz), math.atan2(ry_ - fy, math.hypot(fx, fz - rz_))
        lifted = ry_ * math.sin(rx) + rz_ * math.cos(rx)
        return [-(lifted * math.sin(ry)), -(ry_ * math.cos(rx) - rz_ * math.sin(rx)), -distance, rx, ry, 0.0]
    if AIM:
        if found:
            return [v[0] * 0.84, v[1] * 0.98, v[2] * 1.12, v[3] * 1.3, v[4], v[5]]
        return [float((re.search(rf"\baim_{k}: {NUMBER}", line) or [0, 0])[1]) for k in ("x", "y", "z", "rx", "ry", "rz")]
    return v


GAME = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def turn(rx, ry, rz):
    return Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(ry, 4, "Y")


def hand(grip, base):
    """Pone una mano: `base` = del objeto al ojo, en ejes del juego."""
    side, pose, (x, y, z, rx, ry, rz) = grip
    fresh = load(MODEL)
    rig = next(o for o in fresh if o.type == "ARMATURE")
    # Sin comprimir viene sin texturas: un tono de cuero, para leer las formas.
    for slot in (s for o in fresh for s in o.material_slots if s.material and not any(n.type == "TEX_IMAGE" for n in s.material.node_tree.nodes)):
        slot.material.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.20, 0.12, 0.08, 1)
    rig.animation_data_clear()
    action = next(a for a in bpy.data.actions if a.name.split(".")[0].replace("_rig", "") == pose)
    rig.animation_data_create()
    rig.animation_data.action = action
    if action.slots:
        rig.animation_data.action_slot = action.slots[0]
    mirror = Matrix.Diagonal((-1 if side in ("left", "cupped") else 1, 1, 1, 1))
    local = Matrix.Translation((x, y, z)) @ mirror @ turn(rx, ry, rz) @ Matrix.Scale(SCALE, 4)
    whole = base @ local
    rig.matrix_world = GAME @ whole @ GAME.inverted()
    bpy.context.view_layer.update()
    # El antebrazo mira para donde dice la tabla, sin quebrar la muñeca.
    way = ways[FIXED[side][AIM] if side in FIXED else "AIMED" if AIM else "BRACED" if side == "braced" else "DOWN"].normalized()
    bone = rig.pose.bones["forearm"]
    now = rig.matrix_world @ bone.matrix
    along = (now.to_3x3() @ Vector((0, 1, 0))).normalized()
    want = (GAME.to_3x3() @ way).normalized()
    angle = along.angle(want)
    if math.cos(angle) < LIMIT:
        want = Quaternion(along.cross(want).normalized(), math.acos(LIMIT)) @ along
    print(item_name, side, pose, "muñeca", round(math.degrees(angle)))
    spin = along.rotation_difference(want).to_matrix().to_4x4()
    place = Matrix.Translation(now.translation) @ spin @ Matrix.Translation(-now.translation) @ now
    rig.animation_data.action = None
    bone.matrix = rig.matrix_world.inverted() @ place
    return rig


# Lo que en el juego se arma con formas simples: medidas, centro y lugar (`fit_of`).
BOXES = {
    "ROCK": None, "MEDKIT": ((0.2, 0.13, 0.08), (-0.05, 0.035, -0.07)), "BANDAGE": ((0.07, 0.06, 0.06), (-0.015, 0.03, -0.03)),
    "BUILDING_PLAN": ((0.18, 0.003, 0.126), (-0.06, 0.03, -0.055)), "WOOD": ((0.12, 0.09, 0.12), (0.0, 0.02, -0.03)),
}


def box(size, centre, base):
    bpy.ops.mesh.primitive_cube_add(size=1)
    one = bpy.context.object
    one.matrix_world = GAME @ base @ Matrix.Translation(centre) @ Matrix.Diagonal((*size, 1)) @ GAME.inverted()


COLUMNS = int(os.environ.get("COLUMNAS", "3"))
items = WANTED or [k for k in main if os.path.exists(os.path.join(WEAPONS, f"{FILES.get(k, k.lower())}.glb"))]
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.sensor_fit = "VERTICAL"
cam.data.angle = math.radians(float(re.search(r"LENS: f64 = " + NUMBER, holds).group(1)))
cam.data.clip_start = 0.02
cam.rotation_euler = (math.pi / 2, 0, 0)
for rotation, power in (((0.7, 0.3, 0.4), 2.4), ((1.1, -0.5, -0.9), 0.7)):
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN"))
    sun.data.energy, sun.data.angle, sun.rotation_euler = power, 0.4, rotation
    scene.collection.objects.link(sun)
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.42, 0.47, 0.52, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.eevee.taa_render_samples = 16
scene.view_settings.view_transform = "AgX"
scene.render.resolution_x, scene.render.resolution_y = SIZE
paths = []
for item_name in items:
    for o in list(bpy.data.objects):
        if o is not cam and o.type != "LIGHT":
            bpy.data.objects.remove(o)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    x, y, z, rx, ry, rz = hold(item_name)
    base = Matrix.Translation((x, y, z)) @ Euler((0, 0, 0)).to_matrix().to_4x4() @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(rz, 4, "Z")
    moved = re.search(rf"ItemId\.{item_name} => shift\({NUMBER}, {NUMBER}, {NUMBER}\)", holds)
    fit = Matrix.Translation([float(v) for v in moved.groups()]) if moved and not BOXES.get(item_name) else Matrix.Identity(4)
    if item_name == "ROCK":
        fit = Matrix.Translation((0.0, 0.012, 0.0)) @ Matrix.Rotation(1.42, 4, "X")
    if BOXES.get(item_name):
        box(*BOXES[item_name], base)
    for o in [] if BOXES.get(item_name) or item_name == "NONE" else load(os.path.join(WEAPONS, f"{FILES.get(item_name, item_name.lower())}.glb")):
        if o.parent is None:
            o.matrix_world = GAME @ base @ fit @ GAME.inverted() @ o.matrix_world
    hand(main[item_name], base)
    if item_name == "BOW" and AIM:
        # La que tensa, con la cuerda atrás del todo (`REST` y `PULL`).
        numbers = re.search(r"drawer_grip\(\).*?at\(DRAW, ([^)]*)\)", table).group(1)
        x, y, z = (float(re.search(rf"const REST.*?{k}: {NUMBER}", holds).group(1)) for k in "xyz")
        pull = float(re.search(rf"const PULL: f64 = {NUMBER}", holds).group(1))
        hand(("at", "draw", [float(v) for v in numbers.split(",")]), base @ Matrix.Translation((x, y, z + pull)))
        for o in load(os.path.join(WEAPONS, "arrow.glb")):
            if o.parent is None:
                o.matrix_world = GAME @ base @ Matrix.Translation((x, y, z + pull)) @ GAME.inverted() @ o.matrix_world
    if item_name in support:
        hand(support[item_name], base)
    if FAR:
        centre = GAME @ Vector((x, y, z))
        yaw = {"1": 0.0, "2": math.pi / 2, "3": -math.pi / 2, "4": math.pi}[FAR]
        cam.data.angle = math.radians(40)
        cam.location = centre + Matrix.Rotation(yaw, 3, "Z") @ Vector((0, -0.45, 0.06))
        cam.rotation_euler = (math.pi / 2 - 0.13, 0, yaw)
    path = f"{OUT[:-4]}-{item_name}.png"
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    paths.append(path)

import numpy as np  # noqa: E402

rows = (len(paths) + COLUMNS - 1) // COLUMNS
sheet = np.zeros((rows * SIZE[1], COLUMNS * SIZE[0], 4), dtype=np.float32)
for i, path in enumerate(paths):
    image = bpy.data.images.load(path)
    pixels = np.empty(SIZE[0] * SIZE[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    r, c = rows - 1 - i // COLUMNS, i % COLUMNS
    sheet[r * SIZE[1]:(r + 1) * SIZE[1], c * SIZE[0]:(c + 1) * SIZE[0]] = pixels.reshape(SIZE[1], SIZE[0], 4)
    os.remove(path)
image = bpy.data.images.new("lamina", COLUMNS * SIZE[0], rows * SIZE[1])
image.pixels.foreach_set(sheet.ravel())
image.filepath_raw, image.file_format = OUT, "PNG"
image.save()
print("LISTO", OUT)
