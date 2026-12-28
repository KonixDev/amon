"""Las personas que le tocan a cada jugador: cuerpos de MakeHuman (CC0) en ropa interior, sobre el esqueleto del juego.

    blender -b -P people.py -- <originales> <salida> <persona> <clips.glb>

Del cuello para abajo hay un solo cuerpo de hombre y uno de mujer: así cada prenda se corta una vez y le queda a todos. Cambian
la cara, la piel, el pelo y la barba. La piel va en partes (`head`, `torso`, `hands`, `legs`, `shins`, `feet`) con una sola textura: lo
que tapa la ropa no se dibuja y nunca la atraviesa."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from common import cli, decimate, duplicate, export, material, only, pixels, reset, save_pixels, triangles
from makehuman import MakeHuman
from skeleton import FINGERS, bind, hang, load_skeleton, moves, settle, spine_marks, top4
from texels import blur, clouds, step, texels

SRC, OUT, WHO, CLIPS = cli()
SIDE = 2048
PARTS = ["head", "torso", "hands", "legs", "feet", "hair", "hair_low", "shins"]
LIMITS = ((16000, 5200), (4300, 900), (1250, 260))
# Donde va cada cosa en la textura del pelo: x, y, ancho, alto.
HAIR_ROOM, BEARD_ROOM, LASH_ROOM, BROW_ROOM = (0, 0.25, 1, 0.75), (0.25, 0, 0.75, 0.25), (0, 0, 0.25, 0.125), (0, 0.125, 0.25, 0.125)
# Y el ojo, en una esquina que la piel no usa.
EYE_ROOM = (0.845, 0.845, 0.15, 0.15)

BODIES = {
    "male": dict(age=0.5, muscle=0.80, weight=0.46, race={"caucasian": 0.6, "african": 0.4}),
    "female": dict(age=0.5, muscle=0.66, weight=0.44, race={"caucasian": 0.6, "african": 0.4}, cup=0.36, firm=0.8),
}
# race/age/details: la cara. skin/eye/hair: que textura y que malla. beard: largo en metros. hair_color: el del pelo, la barba y las cejas.
# calm: a la foto le sobra rojo (`less_red`).
PEOPLE = {
    "player": dict(sex="male", age=0.58, race={"caucasian": 1}, skin="skins02/skins/jartur69_middleage_slavic_male_with_genitals_and_beard", eye="blue", brow="eyebrow006", hair="short02",
                   details={"nose-hump-incr": 0.35, "head-rectangular": 0.4, "chin-width-incr": 0.35, "chin-jaw-drop-incr": 0.2}, hair_color=(0.2, 0.145, 0.1), cloth=(0.33, 0.35, 0.37)),
    "person_1": dict(sex="male", age=0.55, race={"african": 1}, skin="skins02/skins/mindfront_skin_male_african_middleage", eye="brown", calm=True,
                     details={"head-square": 0.4, "chin-width-incr": 0.2}, cloth=(0.52, 0.50, 0.45)),
    "person_2": dict(sex="female", age=0.52, race={"caucasian": 1}, skin="sys/skins/young_caucasian_female", eye="green", brow="eyebrow001", hair="ponytail01",
                     details={"head-oval": 0.4, "chin-prominent-incr": 0.2, "nose-scale-horiz-decr": 0.2}, hair_color=(0.34, 0.17, 0.09), cloth=(0.24, 0.27, 0.30)),
    "person_3": dict(sex="male", age=0.60, race={"asian": 0.75, "caucasian": 0.25}, skin="skins02/skins/mindfront_aksel_skin", eye="brown", hair="short04",
                     details={"head-oval": 0.3, "head-fat-decr": 0.4}, hair_color=(0.075, 0.065, 0.06), cloth=(0.20, 0.22, 0.27)),
    "person_4": dict(sex="female", age=0.52, race={"african": 1}, skin="sys/skins/young_african_female", eye="brown", hair="afro01", calm=True,
                     details={"mouth-lowerlip-volume-incr": 0.2, "head-diamond": 0.3}, hair_color=(0.07, 0.055, 0.05), cloth=(0.45, 0.40, 0.33)),
    "person_5": dict(sex="male", age=0.80, race={"caucasian": 1}, skin="sys/skins/old_caucasian_male", eye="grey", brow="eyebrow009", hair="short04", beard=0.055,
                     details={"nose-volume-incr": 0.4, "head-square": 0.3}, hair_color=(0.55, 0.54, 0.52), cloth=(0.40, 0.38, 0.33)),
    "person_6": dict(sex="female", age=0.62, race={"asian": 0.7, "caucasian": 0.3}, skin="skins01/skins/onlytheghosts_middle_aged_eurasian_female", eye="brownlight", brow="eyebrow004", hair="braid01",
                     details={"head-round": 0.2, "head-fat-decr": 0.3}, hair_color=(0.085, 0.065, 0.055), cloth=(0.33, 0.24, 0.22)),
    "person_7": dict(sex="male", age=0.52, race={"caucasian": 1}, skin="skins02/skins/toigo_light_skin_male_ginger", eye="bluegreen", brow="eyebrow010", hair="short01", beard=0.040,
                     details={"head-triangular": 0.3, "nose-point-up": 0.3}, hair_color=(0.46, 0.21, 0.08), cloth=(0.28, 0.32, 0.25)),
}
SPEC = PEOPLE[WHO]
MALE = SPEC["sex"] == "male"

reset()
rig, to, tail = load_skeleton(CLIPS, WHO == "player")
people = MakeHuman(SRC)

# 1. El cuerpo de todos y la cara de este, unidos en el cuello.
shared = people.shape(gender=SPEC["sex"], **BODIES[SPEC["sex"]])
own = people.shape(SPEC["details"], gender=SPEC["sex"], **{**BODIES[SPEC["sex"]], "age": SPEC["age"], "race": SPEC["race"], "muscle": 0.62, "weight": 0.5})
own += people.joint(shared, "neck") - people.joint(own, "neck")
# El esqueleto mide 1,80: con la cabeza a tamaño real quedaba chica al lado del pecho.
own = people.joint(own, "neck") + (own - people.joint(own, "neck")) * 1.05
FACE = ("head", "jaw", "eye", "levator", "oculi", "orbicularis", "oris", "risorius", "special", "temporalis", "tongue")


def bone_of(name):
    """El hueso del juego que le toca a cada uno de los 160 de MakeHuman."""
    base, _, side = name.partition(".")
    e = side.lower()
    if base.startswith(FACE):
        return "Head"
    if base.startswith("neck"):
        return "neck_01"
    if base.startswith("finger"):
        return f"{FINGERS[int(base[6]) - 1]}_0{base[8]}_{e}"
    for start, bone in (("clavicle", "clavicle"), ("shoulder", "clavicle"), ("upperarm", "upperarm"), ("lowerarm", "lowerarm"), ("wrist", "hand"), ("metacarpal", "hand"),
                        ("upperleg", "thigh"), ("lowerleg", "calf"), ("foot", "foot"), ("toe", "ball")):
        if base.startswith(start):
            return f"{bone}_{e}"
    return {"spine05": "pelvis", "spine04": "spine_01", "spine03": "spine_02", "spine02": "spine_03", "spine01": "spine_03", "breast": "spine_03"}.get(base, "pelvis")


names = sorted({bone_of(n) for n in people.weights})
column_of = {n: i for i, n in enumerate(names)}
table = np.zeros((len(people.rest), len(names)))
for name, pairs in people.weights.items():
    pairs = np.array(pairs, float).reshape(-1, 2)
    np.add.at(table, (pairs[:, 0].astype(int), column_of[bone_of(name)]), pairs[:, 1])
table[table.sum(axis=1) < 1e-6, column_of["Head"]] = 1
table /= table.sum(axis=1, keepdims=True)

neck, chin = people.joint(shared, "neck"), people.joint(shared, "head")
up = np.clip((shared[:, 2] - neck[2]) / (chin[2] - neck[2]), 0, 1)
up = (up * up * (3 - 2 * up)) * (table[:, column_of["Head"]] + table[:, column_of["neck_01"]])
points = shared + (own - shared) * up[:, None]

at = {n: Vector(people.joint(points, j)) for n, j in (("Head", "head"),)}
at |= spine_marks(Vector(people.joint(shared, "pelvis")), Vector(neck), to)
for e in "lr":
    for bone, joint in (("upperarm", "shoulder"), ("lowerarm", "elbow"), ("hand", "hand"), ("thigh", "upper-leg"), ("calf", "knee"), ("foot", "ankle"), ("ball", "toe-2-1")):
        at[f"{bone}_{e}"] = Vector(people.joint(shared, f"{e}-{joint}"))
    for i, finger in enumerate(FINGERS):
        for k in (1, 2, 3, 4):
            at[f"{finger}_0{k}_{e}"] = Vector(people.joint(shared, f"{e}-finger-{i + 1}-{k}"))
move = moves(at, to, tail)

# 2. De que parte es cada cara, y que tapa la ropa interior.
main = np.array(names)[table[: people.count].argmax(axis=1)]
low_skin = shared[: people.count]
hips = np.isin(main, ["pelvis", "spine_01", "thigh_l", "thigh_r"])
CROTCH = low_skin[hips & (np.abs(low_skin[:, 0]) < 0.012), 2].min()
WAIST = CROTCH + 0.175
print("ENTREPIERNA", round(CROTCH, 3), "CUELLO", neck.round(3))


def part_of(corners):
    bones = [main[i] for i in corners]
    z = low_skin[corners, 2].mean()
    if sum(b in ("Head", "neck_01") for b in bones) * 2 > len(bones):
        return 0
    if sum(b.startswith(("hand", *FINGERS)) for b in bones) * 2 > len(bones):
        return 2
    if any(b.startswith(("clavicle", "upperarm", "lowerarm", "hand")) for b in bones):
        return 1
    if z < 0.25:
        # El tobillo es de los dos: se ve con borceguíes y sin pantalón, y al revés.
        return 4 if z < 0.155 else PARTS.index("shins")
    return 3 if z < WAIST + 0.035 else 1


faces = [f for f in people.faces if max(f[0]) < people.count]
kinds = [part_of(f[0]) for f in faces]


def underwear(x, y, z, arm):
    """0 a 1: cuánto tapa. En metros, sobre el cuerpo común."""
    sway = 0.004 * np.sin(x * 60) + 0.003 * np.sin(y * 45 + 1)
    leg = 0.115 if MALE else 0.045
    shorts = step(CROTCH - leg - 0.0016, CROTCH - leg + 0.0016, z + sway) * step(WAIST + 0.0516, WAIST + 0.0484, z)
    cover = shorts * (arm < 0.35)
    if not MALE:
        # Corpiño deportivo: escote redondo, breteles anchos y sisa curva.
        under, pit, top = neck[2] - 0.300, neck[2] - 0.150, neck[2] - 0.060
        side = np.abs(x)
        rise = np.clip((z - pit) / (top - pit), 0, 1)
        edge = 0.150 - 0.054 * np.sqrt(rise * (2 - rise))
        wide = np.where(z < pit, (side < 0.19) * step(0.52, 0.48, arm), step(edge + 0.0014, edge - 0.0014, side))
        scoop = neck[2] - 0.150 + 0.034 * np.clip(side / 0.056, 0, 1) ** 3
        chest = np.maximum(step(scoop + 0.0014, scoop - 0.0014, z), step(0.0546, 0.0574, side))
        cover = np.maximum(cover, step(under - 0.0014, under + 0.0014, z) * wide * chest * step(neck[2] + 0.03, neck[2] + 0.02, z))
    return cover


cover = underwear(*shared[:, :3].T, table[:, [i for i, n in enumerate(names) if n.startswith(("upperarm", "lowerarm", "hand", *FINGERS))]].sum(axis=1))
cover[people.count :] = 0


# 3. Las mallas: piel con los ojos, y pelo con barba y pestañas.
def mesh(name, p, uv, corner_faces, slots):
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(q) for q in p], [], [f[0] for f in corner_faces])
    layer = data.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", np.array([uv[i] for f in corner_faces for i in f[1]], np.float32).ravel())
    for m in PARTS:
        data.materials.append(material(m))
    data.polygons.foreach_set("material_index", slots)
    data.shade_smooth()
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def room(uv, box):
    return np.stack([box[0] + np.clip(uv[:, 0], 0, 1) * box[2], box[1] + np.clip(uv[:, 1], 0, 1) * box[3]], axis=1)


def normals(p):
    n = np.zeros_like(p)
    for f, _ in faces:
        a, b, c = p[f[0]], p[f[1]], p[f[2]]
        n[f] += np.cross(b - a, c - a)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# La tela tiene grosor y no copia cada pliegue de abajo.
worn = points.copy()
near = [set() for _ in range(people.count)]
for f, _ in faces:
    for i, k in zip(f, f[1:] + f[:1]):
        near[i].add(k)
        near[k].add(i)
soft = np.flatnonzero(cover[: people.count] > 0.5)
for _ in range(6):
    worn[soft] = np.array([worn[list(near[i])].mean(axis=0) for i in soft]) * 0.6 + worn[soft] * 0.4
# Solo hacia afuera: si los puntos se corrieran de costado, el dibujo de la tela se ondularía con ellos.
out = normals(points)[: people.count]
low = step(WAIST + 0.09, WAIST + 0.07, shared[: people.count, 2:3])
worn[: people.count] = points[: people.count] + out * ((worn - points)[: people.count] * out).sum(axis=1, keepdims=True).clip(-0.004, 0.02) * low + out * (cover[: people.count, None] * (0.0012 + 0.0033 * low))
weights = top4(table)
skin = mesh("skin", settle(worn[: people.count], weights[: people.count], names, move), people.uv, faces, kinds)
bind(skin, weights[: people.count], names)


def wear(name, folder, box, slot):
    p, uv, corner_faces, under, share = people.dress(folder, points)
    mine = np.maximum(np.einsum("vk,vkb->vb", share, table[under]), 0)
    mine = top4(mine / mine.sum(axis=1, keepdims=True))
    slots = [slot(p[f[0]].mean(axis=0)) for f in corner_faces]
    obj = mesh(name, settle(p[: len(mine)], mine, names, move), room(uv, box), corner_faces, slots)
    bind(obj, mine, names)
    return obj


# La punta de la nariz es lo más salido de la cara; la boca, 3,7 cm más abajo.
nose = points[: people.count][main == "Head"]
nose = nose[nose[:, 1].argmin()]
lips = nose + np.array((0, 0.014, -0.037))
print("BOCA", lips.round(3), people.joint(points, "mouth").round(3))
skull = people.joint(points, "head")


def bearded(x, y, z):
    """0 a 1: donde crece la barba. De la patilla al mentón, con bigote y sin los labios."""
    # Hacia la oreja sube: adelante no pasa de la boca, y la mejilla queda libre.
    back = np.clip((y - lips[1] - 0.012) / (skull[1] - lips[1] - 0.012), 0, 1)
    top = lips[2] + 0.002 + 0.075 * back ** 1.8
    jaw = step(top + 0.006, top - 0.004, z) * step(lips[2] - 0.072, lips[2] - 0.056, z) * step(skull[1] - 0.004, skull[1] - 0.016, y)
    mouth = step(0.031, 0.026, np.abs(x)) * step(lips[2] - 0.016, lips[2] - 0.012, z)
    lip = step(0.038, 0.030, np.abs(x)) * step(lips[2] + 0.007, lips[2] + 0.010, z) * step(lips[2] + 0.021, lips[2] + 0.016, z) * (y < lips[1] + 0.02)
    return np.maximum(jaw * (1 - mouth), lip)


def beard(length):
    """Mechones: tiras angostas que nacen en la piel, caen y se afinan."""
    rng = np.random.default_rng(4)
    way = normals(points)
    spots = [f for f, _ in faces if main[f[0]] == "Head" and bearded(*points[f].mean(axis=0)) > 0.5]
    area = np.array([np.linalg.norm(np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]])) for f in spots])
    p, uv, corner_faces = [], [], []
    for f in (spots[i] for i in rng.choice(len(spots), 700, p=area / area.sum())):
        a, b = rng.random(2)
        root = (points[f[0]] * (1 - a) + points[f[1]] * a) * (1 - b) + (points[f[3 % len(f)]] * (1 - a) + points[f[2]] * a) * b
        out = way[f].mean(axis=0)
        out /= max(np.linalg.norm(out), 1e-6)
        chin = float(step(0.045, 0.010, abs(root[0])) * step(lips[2] + 0.004, lips[2] - 0.02, root[2]))
        long = length * (0.40 + 0.60 * chin) * rng.uniform(0.75, 1.15) * (0.55 if root[2] > lips[2] else 1)
        fall = np.array((np.sign(root[0]) * 0.18 * (root[2] > lips[2]), -0.10, -1.0))
        across = np.cross(out, fall)
        across = across / max(np.linalg.norm(across), 1e-6) * rng.uniform(0.0045, 0.0075)
        column = rng.integers(0, 6) / 6
        first = len(p)
        for k, (lift, drop, wide) in enumerate(((0.0, 0.0, 1.0), (0.30, 0.42, 0.9), (0.38, 1.0, 0.35))):
            middle = root - out * 0.002 + (out * lift + fall * drop) * long * (0.75 if k else 1)
            for s_ in (-1, 1):
                p.append(middle + across * s_ * wide)
                uv.append((column + (0.5 + s_ * 0.46) / 6, 1 - k / 2))
        # De frente, hacia afuera: el juego ilumina los dos lados con la normal del frente.
        for low_ in (first, first + 2):
            quad = [low_, low_ + 1, low_ + 3, low_ + 2]
            if np.cross(p[quad[1]] - p[quad[0]], p[quad[3]] - p[quad[0]]) @ (out + np.array((0, 0, 0.3))) < 0:
                quad.reverse()
            corner_faces.append((quad, quad))
    p, uv = np.array(p), np.array(uv)
    rows = np.zeros((len(p), len(names)))
    rows[:, column_of["Head"]] = 1
    obj = mesh("beard", settle(p, rows, names, move), room(uv, BEARD_ROOM), corner_faces, [PARTS.index("hair_low")] * len(corner_faces))
    bind(obj, rows, names)
    return obj


eyes = wear("eyes", "sys/eyes/low-poly", EYE_ROOM, lambda c: 0)
jaw = at["Head"].z - 0.035
# Con gorro puesto se dibuja solo lo que cuelga por debajo.
hairy = [wear("lashes", "sys/eyelashes/eyelashes01", LASH_ROOM, lambda c: PARTS.index("hair_low"))]
if "brow" in SPEC:
    hairy.append(wear("brows", f"sys/eyebrows/{SPEC['brow']}", BROW_ROOM, lambda c: PARTS.index("hair_low")))
if "beard" in SPEC:
    hairy.append(beard(SPEC["beard"]))
if "hair" in SPEC:
    hairy.append(wear("hair", f"sys/hair/{SPEC['hair']}", HAIR_ROOM, lambda c: PARTS.index("hair_low" if c[2] < jaw else "hair")))

# 4. La piel: foto, ropa interior, mugre, y relieve de músculos y poros.
arms = table[:, [i for i, n in enumerate(names) if n.startswith(("upperarm", "lowerarm", "hand", *FINGERS))]].sum(axis=1)
where, known = texels(SIDE, people.uv, [f[0] for f in faces], [f[1] for f in faces], np.concatenate([shared, arms[:, None]], axis=1))


def picture(path, side=SIDE, channels=3):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    if tuple(img.size) != (side, side):
        img.scale(side, side)
    data = pixels(img)
    if channels == 4 and data.shape[2] == 3:
        data = np.concatenate([data, np.ones(data.shape[:2] + (1,), np.float32)], axis=2)
    out = data[..., :channels].copy()
    bpy.data.images.remove(img)
    return out


def first(folder, skip=("NRM", "SPEC")):
    folder = os.path.join(people.packs, folder)
    return os.path.join(folder, next(f for f in sorted(os.listdir(folder)) if f.lower().endswith(".png") and not any(s in f for s in skip)))


def less_red(photo):
    """Las fotos de piel oscura vienen color ladrillo (en luz, rojo / verde de 2,7 a 3,2; una de verdad ronda 2) y al sol se veían
    naranjas. Se achica solo lo que se pasa, con la misma claridad: palmas, plantas y uñas quedan como estaban."""
    light = np.where(photo <= 0.04045, photo / 12.92, ((photo + 0.055) / 1.055) ** 2.4) + 0.002
    weight = np.array([0.2126, 0.7152, 0.0722], np.float32)
    red, green = light[..., 0] / light[..., 1], light[..., 1] / light[..., 2]
    red = np.where(red > 1.9, 1.9 * (np.maximum(red, 1.9) / 1.9) ** 0.25, red)
    green = np.where(green > 1.4, 1.4 * (np.maximum(green, 1.4) / 1.4) ** 0.35, green)
    out = np.stack([red, np.ones_like(red), 1 / green], axis=2)
    out = np.clip(out * ((light @ weight) / (out @ weight))[..., None] - 0.002, 0, 1)
    return np.where(out <= 0.0031308, out * 12.92, 1.055 * np.maximum(out, 0.0031308) ** (1 / 2.4) - 0.055).astype(np.float32)


photo = picture(first(SPEC["skin"]))
if SPEC.get("calm"):
    photo = less_red(photo)
lit = photo @ np.array([0.2126, 0.7152, 0.0722], np.float32)
x, y, z, arm = (where[..., i] for i in range(4))
fabric = underwear(x, y, z, arm) * known
patches, grain = clouds(SIDE, 7, 3), clouds(SIDE, 150, 5)
weave = np.sin(np.arange(SIDE) * math.pi / 2.5)[None, :] * np.sin(np.arange(SIDE) * math.pi / 2.5)[:, None]
soft_edge = blur(fabric, 5)
hem = np.clip(1 - np.abs(soft_edge - 0.80) / 0.16, 0, 1) * (fabric > 0.5)
elastic = step(WAIST + 0.020, WAIST + 0.024, z) * (z < WAIST + 0.06)
if not MALE:
    elastic = np.maximum(elastic, step(neck[2] - 0.274, neck[2] - 0.278, z) * (z > neck[2] - 0.30))
cloth = np.array(SPEC["cloth"], np.float32) * (0.80 + 0.30 * patches + 0.18 * (grain - 0.5) + 0.05 * weave)[..., None]
cloth *= (1 - 0.30 * hem + 0.16 * elastic)[..., None]
# Pies, rodillas y manos con tierra: nadie llega limpio a la isla.
ends = np.maximum(step(0.16, 0.0, z), 0.55 * step(0.35, 0.95, arm) * step(1.05, 0.85, z))
dirt = known * np.clip(ends * 0.75 + 0.18 * step(0.62, 0.30, z), 0, 1) * step(0.36, 0.66, patches * 0.6 + grain * 0.4) * (1 - fabric)
color = photo * (1 - 0.5 * dirt[..., None]) + np.array((0.20, 0.155, 0.11), np.float32) * (0.5 * dirt[..., None])
color = color * (1 - fabric[..., None]) + cloth * fabric[..., None]
if "beard" in SPEC:
    face_at, on_face = texels(SIDE, people.uv, [f[0] for f in faces], [f[1] for f in faces], np.concatenate([points, table[:, [column_of["Head"]]]], axis=1))
    stubble = bearded(*(face_at[..., i] for i in range(3))) * on_face * (face_at[..., 3] > 0.5) * (0.72 + 0.28 * grain)
    color = color * (1 - 0.62 * stubble[..., None]) + np.array(SPEC["hair_color"], np.float32) * 0.75 * (0.62 * stubble)[..., None]
bx, by, bw, bh = (int(round(v * SIDE)) for v in EYE_ROOM)
iris = picture(os.path.join(people.packs, f"sys/eyes/materials/{SPEC['eye']}_eye.png"), bw)
color[by : by + bh, bx : bx + bw] = iris * 0.92

relief = picture(os.path.join(people.packs, "skins02/skins/mindfront_skin_male_african_middleage/skin_male_african_middleage_NRM.png"))[..., :2] * 2 - 1
# Un relieve de verdad no tiene rotor: si da negativo, su verde mira para abajo.
if float((np.gradient(relief[..., 0], axis=0) * np.gradient(relief[..., 1], axis=1)).sum()) < 0:
    relief[..., 1] *= -1
relief *= (0.75 if MALE else 0.28) * (1 - fabric[..., None])
pores = lit - blur(lit, 3)
folds = blur(clouds(SIDE, 26, 11), 6) * 26 + soft_edge * 5 + weave * 0.10 - elastic * 0.8 * np.sin(z * 900)
bumps = pores * 5.5 * (1 - fabric) + folds * fabric
relief[..., 0] -= np.gradient(bumps, axis=1)
relief[..., 1] -= np.gradient(bumps, axis=0)
relief[by : by + bh, bx : bx + bw] = 0
length = np.sqrt((relief ** 2).sum(axis=2, keepdims=True) + 1)
normal = np.concatenate([relief, np.ones((SIDE, SIDE, 1), np.float32)], axis=2) / length * 0.5 + 0.5

# Pelo pintado (cuero cabelludo, barba, vello): mate. El ojo, liso.
strands = step(0.02, 0.10, blur(np.abs(pores), 6) * 4) * step(0.45, 0.20, lit)
rough = 0.50 + 0.10 * patches + 0.28 * strands + 0.22 * dirt
rough = rough * (1 - fabric) + 0.92 * fabric
rough[by : by + bh, bx : bx + bw] = 0.08
save_pixels(np.clip(color, 0, 1), os.path.join(OUT, "head.color.png"))
save_pixels(normal, os.path.join(OUT, "head.normal.png"), "Non-Color")
save_pixels(np.stack([np.ones_like(rough), np.clip(rough, 0.05, 1), np.zeros_like(rough)], axis=2), os.path.join(OUT, "head.orm.png"), "Non-Color")

HAIR = 1024
sheet = np.zeros((HAIR, HAIR, 4), np.float32)


def paste(path, box, shade):
    data = picture(path, HAIR, 4)
    x0, y0, w, h = (int(round(v * HAIR)) for v in box)
    # Promedio de a bloques: achicar salteando puntos corta las hebras finas.
    ys, xs = (np.linspace(0, HAIR, n + 1).astype(int) for n in (h, w))
    data[..., :3] *= data[..., 3:]
    small = np.add.reduceat(np.add.reduceat(data, ys[:-1], 0), xs[:-1], 1) / (np.diff(ys)[:, None, None] * np.diff(xs)[None, :, None])
    tone = small[..., :3] / np.maximum(small[..., 3:], 1e-3)
    # De la foto quedan las hebras; el color es el de la persona. Lo transparente lleva el promedio: si no, de lejos el
    # borde se pone negro.
    light, seen = tone.mean(axis=2, keepdims=True), small[..., 3:]
    middle = float((light * seen).sum() / max(float(seen.sum()), 1e-3))
    strand = np.where(seen > 0.02, np.clip(light / max(middle, 1e-3), 0.25, 2.2), 1.0)
    sheet[y0 : y0 + h, x0 : x0 + w] = np.concatenate([np.clip(np.array(shade, np.float32) * strand, 0, 1), seen], axis=2)


if "hair" in SPEC:
    paste(first(f"sys/hair/{SPEC['hair']}", ("NRM", "normal", "bump", "spec")), HAIR_ROOM, SPEC["hair_color"])
if "beard" in SPEC:
    # Seis mechones distintos: macizos donde nacen y deshilachados en la punta. Hechos solo de hebras, de lejos se borran.
    x0, y0, w, h = (int(round(v * HAIR)) for v in BEARD_ROOM)
    rng = np.random.default_rng(9)
    lock = np.zeros((h, w, 4), np.float32)
    lock[..., :3] = SPEC["hair_color"]
    across = np.arange(w) * 6 / w % 1
    which = np.arange(w) * 6 // w
    # Cada columna es una hebra: su tono y hasta dónde llega (0 = la punta).
    shade = np.repeat(rng.uniform(0.45, 1.55, w // 2 + 1), 2)[:w]
    reach = np.repeat(rng.uniform(0.0, 0.62, w // 3 + 1), 3)[:w] + np.abs(across - 0.5) * 0.7
    tall = (np.arange(h) / h)[:, None]
    solid = (tall > reach[None, :]) & (np.abs(across[None, :] - 0.5) < 0.47)
    lock[..., :3] *= (shade * (0.9 + 0.2 * (which % 2)))[None, :, None] * (0.92 + 0.12 * (1 - tall))[..., None]
    lock[..., 3] = solid
    lock = lock.clip(0, 1)
    sheet[y0 : y0 + h, x0 : x0 + w] = lock
if "brow" in SPEC:
    paste(first(f"sys/eyebrows/{SPEC['brow']}"), BROW_ROOM, np.array(SPEC["hair_color"]) * 0.7)
paste(first("sys/eyelashes/eyelashes01"), LASH_ROOM, (0.05, 0.04, 0.035))
save_pixels(sheet, os.path.join(OUT, "hair.color.png"))


# 5. Niveles: la cara conserva sus caras hasta el final.
def keep_face(obj, limit):
    count = triangles(obj)
    if count <= limit:
        return obj
    group = obj.vertex_groups.new(name="keep")
    head = obj.vertex_groups["Head"].index
    hands = {g.index for g in obj.vertex_groups if g.name.startswith((*FINGERS, "hand"))}
    for v in obj.data.vertices:
        face = max((g.weight for g in v.groups if g.group == head), default=0)
        hand = sum(g.weight for g in v.groups if g.group in hands)
        # De frente: la nuca y la coronilla no hacen falta.
        front = step(0.02, -0.04, v.co.y - at["Head"].y) * step(at["Head"].z + 0.16, at["Head"].z + 0.12, v.co.z)
        group.add([v.index], float(max(0.55 * face * front, 0.06 * hand)), "REPLACE")
    only(obj)
    mod = obj.modifiers.new("d", "DECIMATE")
    mod.ratio, mod.use_collapse_triangulate = limit * 0.985 / count, True
    mod.vertex_group, mod.invert_vertex_group, mod.vertex_group_factor = "keep", True, 1.0
    bpy.ops.object.modifier_apply(modifier="d")
    obj.vertex_groups.remove(obj.vertex_groups["keep"])
    return obj


def joined(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    return objects[0]


levels = []
for i, (flesh, strands_) in enumerate(LIMITS):
    pieces = [keep_face(duplicate(skin, "a"), flesh), duplicate(eyes, "b")]
    if i == 2:
        pieces[1] = decimate(pieces[1], 40)
    many = hairy if i == 0 else hairy[1:]
    total = sum(triangles(o) for o in many)
    for o in many:
        pieces.append(decimate(duplicate(o, "c"), max(60, int(strands_ * triangles(o) / total))))
    obj = joined(pieces, f"LOD{i}")
    if i == 2:
        # De lejos no hace falta el tobillo aparte: un dibujo menos.
        slot = {m.name: k for k, m in enumerate(obj.data.materials)}
        for p in obj.data.polygons:
            if p.material_index == slot["shins"]:
                p.material_index = slot["legs"]
    only(obj)
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    bpy.ops.object.material_slot_remove_unused()
    levels.append(obj)
for o in (skin, eyes, *hairy):
    bpy.data.objects.remove(o)
hang(rig, levels)
high = max(v.co.z for v in levels[0].data.vertices)
print("TRIS", WHO, [triangles(o) for o in levels], "alto", round(high, 3))
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "body.blend"), copy=True)
# El cuerpo tiene que mirar a +Y de Blender (-Z del juego).
rig.rotation_mode = "XYZ"
rig.rotation_euler = (0, 0, math.pi)
export(os.path.join(OUT, "player.glb"), colors=False, animations=WHO == "player")
