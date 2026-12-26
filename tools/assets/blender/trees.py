"""Arboles de AMON: tronco con corteza escaneada y ramas planas con aguja dibujada aca mismo."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import (Builder, bleed, cli, copy_maps, export, flat_scene, render_pixels, reset, save_pixels, to_srgb,
                    triangles, write_json)

SRC, OUT, *ONLY = cli()
TMP = os.path.join(OUT, f"_tmp{os.getpid()}.exr")


# --- Textura de follaje ------------------------------------------------------------------------------------------
# Lamina de 1024 = 2 x 2 unidades. Abajo, dos ramitas de cerca (1 x 1,25); arriba, dos ramas enteras acostadas
# (1 x 0,75) para los niveles lejanos. Cada pieza se dibuja en metros propios y `Cards.m` la lleva a su lugar.

SPRAY, BOUGH = 0, 2
# Esquina, eje del ancho y eje del largo de cada pieza, en uv.
TILES = (((0.0, 0.0), (0.5, 0.0), (0.0, 0.625)), ((0.5, 0.0), (0.5, 0.0), (0.0, 0.625)),
         ((0.0, 1.0), (0.0, -0.375), (0.5, 0.0)), ((0.5, 1.0), (0.0, -0.375), (0.5, 0.0)))


def tile_uv(tile, x, t):
    (u, v), (ax, ay), (bx, by) = TILES[tile]
    return (u + ax * x + bx * t, v + ay * x + by * t)


def turn2(angle):
    return Matrix.Rotation(angle, 3, "Z")


class Cards:
    """Tiras finas con color y normal propios: agujas, ramitas y hojas."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []
        self.m, self.thin = Matrix.Identity(4), 1.0

    def strip(self, a, b, w0, w1, color, normal):
        a, b = self.m @ Vector(a), self.m @ Vector(b)
        d = (b - a)
        s = Vector((-d.y, d.x, 0)).normalized()
        i = len(self.v)
        k = self.m.to_scale().x * self.thin
        w0, w1 = w0 * k, w1 * k
        self.v += [a - s * w0, a + s * w0, b + s * w1, b - s * w1]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c += [color] * 4
        self.n += [(normal + s * q).normalized() for q in (-0.6, 0.6, 0.6, -0.6)]

    def leaf(self, a, d, length, width, color, normal):
        a, k = self.m @ Vector(a), self.m.to_scale().x
        d = (self.m.to_3x3() @ Vector(d)).normalized()
        s = Vector((-d.y, d.x, 0))
        length, width = length * k, width * k * self.thin
        i = len(self.v)
        self.v += [a, a + d * length * 0.45 + s * width, a + d * length, a + d * length * 0.45 - s * width]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c += [color, color, tuple(x * 1.15 for x in color), color]
        self.n += [normal, (normal + s * 0.4).normalized(), normal, (normal - s * 0.4).normalized()]


def shade(rng, base, spread=0.25):
    k = 1 + rng.uniform(-spread, spread)
    return tuple(max(0.0, x * k * (1 + rng.uniform(-0.07, 0.07))) for x in base)


WOOD = (0.062, 0.046, 0.034)


def needles(cards, rng, a, b, spec, color, z, start=0.0, fan=False):
    """Ramita con agujas finas alrededor: cortas y parejas en el abeto, largas y en penacho en el pino."""
    a, b = Vector(a), Vector(b)
    d = b - a
    if d.length < 0.01:
        return
    u = d.normalized()
    ln0, wide = spec["needle"], spec["width"]
    cards.strip((*a.xy, z), (*b.xy, z), 0.0042, 0.002, shade(rng, WOOD), Vector((0, 0, 1)))
    n = max(5, int(d.length * (1 - start) * spec["density"] * cards_density(cards)))
    for i in range(n):
        t = start + (1 - start) * (i + rng.random()) / n
        p = a + d * t
        for side in (-1, 1, 0):
            # Las que apuntan a la camara se ven cortas, encima de la ramita.
            low, high = spec["angle"]
            ang = math.radians((side or rng.choice((-1, 1))) * rng.uniform(low, high) * (1 - 0.45 * t))
            ln = ln0 * rng.uniform(0.65, 1.1) * (0.55 if side == 0 else 1.0) * (1 - 0.25 * t)
            dirn = turn2(ang) @ u
            normal = Vector((dirn.x * 0.45, dirn.y * 0.45, 0.8 if side else 1.0)).normalized()
            h = z + rng.uniform(0.001, 0.02)
            # Punta clara, base oscura: de cerca se lee aguja por aguja.
            tone = shade(rng, color, 0.38)
            cards.strip((p.x, p.y, h), (p.x + dirn.x * ln, p.y + dirn.y * ln, h), wide, wide * 0.35, tone, normal)
    if fan:
        for _ in range(int(22 * cards_density(cards))):
            dirn = turn2(math.radians(rng.gauss(0, 34))) @ u
            ln = ln0 * rng.uniform(0.7, 1.1)
            normal = Vector((dirn.x * 0.4, dirn.y * 0.4, 0.85)).normalized()
            cards.strip((b.x, b.y, z + 0.02), (b.x + dirn.x * ln, b.y + dirn.y * ln, z + 0.02), wide, wide * 0.35, shade(rng, [c * 1.15 for c in color], 0.35), normal)


def cards_density(cards):
    return 1.0 / cards.thin


def spray_spruce(cards, rng, spec):
    """Ramita de abeto: base en (0, 0), punta en y = 1,2, medio ancho 0,46. Ramitas finas y separadas."""
    bend = rng.uniform(-0.05, 0.05)
    stem = [Vector((bend * math.sin(3 * i / 12) + rng.uniform(-0.006, 0.006), 1.14 * i / 12, 0)) for i in range(13)]
    for p, q in zip(stem, stem[1:]):
        cards.strip((*p.xy, 0.03), (*q.xy, 0.03), 0.0075 * (1.1 - p.y * 0.7), 0.0075 * (1.1 - q.y * 0.7), shade(rng, WOOD, 0.1), Vector((0, 0, 1)))
    for i in range(4, 12):
        needles(cards, rng, stem[i], stem[i + 1], spec, spec["color"], 0.035)
    count = 25
    for i in range(count):
        t = 0.05 + 0.90 * (i + rng.uniform(-0.3, 0.3)) / count
        if rng.random() < spec["bare"]:
            continue
        p = stem[min(12, max(0, int(t * 12)))]
        side = 1 if i % 2 else -1
        reach = 0.52 * min(1, 0.5 + 1.8 * t) * (1 - t) ** 0.62 * rng.uniform(0.6, 1.12) + 0.06
        ang = math.radians(rng.uniform(40, 62) - 14 * t)
        tip = p + Vector((side * math.sin(ang), math.cos(ang), 0)) * reach
        tip.x, tip.y = max(-0.44, min(0.44, tip.x)), min(1.18, tip.y)
        color = (0.095, 0.066, 0.040) if rng.random() < spec["dead"] else [c * (0.82 + 0.34 * t) for c in spec["color"]]
        z = rng.uniform(0, 0.05)
        mid = p.lerp(tip, 0.5) + Vector((0, 0.03 * reach, 0))
        needles(cards, rng, p, mid, spec, [c * 0.85 for c in color], z, start=0.18)
        needles(cards, rng, mid, tip, spec, color, z)
        for k in range(int(reach * 9)):
            s = rng.uniform(0.25, 0.85)
            q = p.lerp(tip, s)
            sub = q + turn2(rng.choice((-1, 1)) * rng.uniform(0.5, 0.85)) @ (tip - p).normalized() * (0.05 + 0.16 * (1 - s))
            if abs(sub.x) < 0.46 and sub.y < 1.2:
                needles(cards, rng, q, sub, spec, color, z + 0.012)


def spray_pine(cards, rng, spec):
    """Ramita de pino: madera a la vista y penachos de aguja larga en las puntas."""
    def arm(p, d, length, depth):
        q = p + d * length
        q.x, q.y = max(-0.40, min(0.40, q.x)), min(1.10, q.y)
        w = 0.0052 * (depth + 1)
        mid = p.lerp(q, 0.5) + Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.01, 0.02), 0))
        for a, b in ((p, mid), (mid, q)):
            cards.strip((*a.xy, 0.02), (*b.xy, 0.02), w, w * 0.8, shade(rng, WOOD, 0.12), Vector((0, 0, 1)))
        color = (0.105, 0.072, 0.042) if rng.random() < spec["dead"] else shade(rng, spec["color"], 0.18)
        z = rng.uniform(0.02, 0.07)
        needles(cards, rng, mid if depth else p.lerp(q, 0.25), q, spec, color, z, fan=True)
        if depth == 0:
            return
        for k in range(spec["forks"]):
            s = 0.30 + 0.66 * (k + rng.random()) / spec["forks"]
            nd = (turn2((1 if k % 2 else -1) * rng.uniform(0.45, 0.95)) @ d).normalized()
            arm(p.lerp(q, s), nd, length * rng.uniform(0.34, 0.52), depth - 1)
    arm(Vector((0, 0, 0)), Vector((rng.uniform(-0.08, 0.08), 1, 0)).normalized(), 0.98, 2)


def spray_shrub(cards, rng, spec):
    """Ramita de arbusto: horquetas a la vista y hoja chica."""
    def grow(p, d, length, depth):
        q = p + d * length
        if abs(q.x) > 0.42 or q.y > 1.16:
            d = Vector((-0.5 * d.x, abs(d.y), 0)).normalized()
            q = p + d * length * 0.5
        if abs(q.x) > 0.44 or q.y > 1.18:
            return
        w = 0.0036 * (depth + 1)
        cards.strip((*p.xy, 0.01 * depth), (*q.xy, 0.01 * depth), w, w * 0.7, shade(rng, (0.082, 0.064, 0.050)), Vector((0, 0, 1)))
        if depth <= 1:
            for _ in range(int(length * 150)):
                s = p.lerp(q, rng.random())
                dd = turn2(rng.uniform(-1.3, 1.3)) @ d
                n = Vector((rng.uniform(-0.55, 0.55), rng.uniform(-0.55, 0.55), 1)).normalized()
                base = spec["color"] if rng.random() > spec["dead"] else (0.125, 0.082, 0.045)
                cards.leaf((s.x, s.y, rng.uniform(0.02, 0.1)), dd, rng.uniform(0.026, 0.046), rng.uniform(0.0055, 0.009), shade(rng, base, 0.4), n)
        if depth:
            for _ in range(4):
                s = rng.uniform(0.35, 1.0)
                grow(p.lerp(q, s), (turn2(rng.uniform(-0.85, 0.85)) @ d).normalized(), length * rng.uniform(0.45, 0.68), depth - 1)
    for a in (-0.34, 0.03, 0.30):
        grow(Vector((a * 0.12, 0, 0)), Vector((math.sin(a), math.cos(a), 0)), 0.46, 3)


def draw_bough(cards, rng, spec, place):
    """La rama entera, armada con las mismas ramitas que el modelo de cerca. Largo 1, ancho 0,75."""
    cards.m, cards.thin = place, 1.0
    for i in range(10):
        cards.strip((0, 0.92 * i / 10, 0), (0, 0.92 * (i + 1) / 10, 0), 0.006 * (1.1 - i / 10), 0.006 * (1 - i / 10), shade(rng, WOOD, 0.1), Vector((0, 0, 1)))
    n = 9
    cards.thin = 1.9
    for i in range(n):
        t = spec["from"] + (0.72 - spec["from"]) * i / (n - 1)
        last = i == n - 1
        ang = 0 if last else (1 if i % 2 else -1) * rng.uniform(0.6, 0.95)
        size = 0.33 * (1.05 - 0.45 * t) * rng.uniform(0.85, 1.1)
        cards.m = place @ Matrix.Translation((0, t, 0.05 + 0.02 * i)) @ Matrix.Rotation(ang, 4, "Z") @ Matrix.Scale(size, 4)
        spec["fn"](cards, rng, spec)


FOLIAGE = {
    # Colores lineales: apagados a proposito, entre oliva y verde azulado. El tono de cada arbol lo pone el shader.
    "needles_spruce": dict(fn=spray_spruce, needle=0.041, width=0.0021, density=150, angle=(38, 74), bare=0.10, dead=0.05, color=(0.050, 0.064, 0.046), **{"from": 0.10}),
    "needles_pine": dict(fn=spray_pine, needle=0.105, width=0.0020, density=150, angle=(22, 62), forks=5, dead=0.05, color=(0.058, 0.072, 0.047), **{"from": 0.28}),
    "leaves_bush": dict(fn=spray_shrub, dead=0.09, color=(0.046, 0.057, 0.035), **{"from": 0.12}),
}


def emission(name, attribute, view=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out, em = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeEmission")
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = attribute
    nt.links.new(at.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


# Renovales escaneados que se dibujan como ramitas: vistos de costado y en una tajada finita son una rama con sus ramas.
# (modelo, letra, giro en grados, desde que alto se corta, media tajada en largos)
SCANS = {
    "needles_spruce": dict(model="fir_sapling", wood="branches", tone=0.046, green=(0.90, 1.0, 0.86),
                           sweep=0.62, spray=(("a", 20, 0.10, 0.17), ("b", 75, 0.06, 0.18)), bough=(("a", 110, 0.08, 0.22), ("b", 10, 0.04, 0.24))),
    "needles_pine": dict(model="pine_sapling_small", wood="bark", tone=0.050, green=(0.94, 1.0, 0.80),
                         sweep=0.30, spray=(("a", 0, 0.18, 0.22), ("c", 60, 0.12, 0.24)), bough=(("a", 95, 0.12, 0.26), ("b", 30, 0.10, 0.28))),
}
SHEET = 2048


def scan_material(path_color, kind):
    mat = bpy.data.materials.new(kind)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, em = N("ShaderNodeOutputMaterial"), N("ShaderNodeEmission")
    if kind == "color":
        tex = N("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path_color, check_existing=True)
        L(tex.outputs["Color"], em.inputs["Color"])
    elif kind == "normal":
        geo, mul, add = N("ShaderNodeNewGeometry"), N("ShaderNodeVectorMath"), N("ShaderNodeVectorMath")
        mul.operation, add.operation = "SCALE", "ADD"
        mul.inputs["Scale"].default_value, add.inputs[1].default_value = 0.5, (0.5, 0.5, 0.5)
        L(geo.outputs["Normal"], mul.inputs[0])
        L(mul.outputs[0], add.inputs[0])
        L(add.outputs[0], em.inputs["Color"])
    else:
        # Cada aguja suma un poco y deja ver la de atras: al final, cuantas hay una encima de la otra.
        clear, both = N("ShaderNodeBsdfTransparent"), N("ShaderNodeAddShader")
        em.inputs["Color"].default_value = (0.09, 0.09, 0.09, 1)
        L(clear.outputs[0], both.inputs[0])
        L(em.outputs[0], both.inputs[1])
        L(both.outputs[0], out.inputs["Surface"])
        return mat
    L(em.outputs[0], out.inputs["Surface"])
    return mat


def scan_piece(source, turn, cut, slab, sweep, place, length, half):
    """Una tajada del renoval, con el tallo en (0, 0) y la punta en (0, `length`), puesta con `place`."""
    data = source.data
    co = np.empty(len(data.vertices) * 3, np.float32)
    data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ np.array(source.matrix_world.to_3x3()).T + np.array(source.matrix_world.translation)
    foot = co[co[:, 2] < co[:, 2].min() + 0.03]
    co = co - np.array((foot[:, 0].mean(), foot[:, 1].mean(), 0))
    high = co[:, 2].max()
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    k = length / (high * (1 - cut))
    # El tallo se dobla: la tajada lo sigue.
    x, y, z = (co[:, 0] * c - co[:, 1] * s) * k, (co[:, 0] * s + co[:, 1] * c) * k, (co[:, 2] - high * cut) * k
    stem = np.zeros(len(data.vertices), bool)
    wood = [i for i, m in enumerate(data.materials) if "twig" not in m.name]
    bins = np.clip((z / length * 24).astype(int), 0, 23)
    loops, starts, totals, mats = (np.empty(n, np.int32) for n in (len(data.loops), len(data.polygons), len(data.polygons), len(data.polygons)))
    data.loops.foreach_get("vertex_index", loops)
    data.polygons.foreach_get("loop_start", starts)
    data.polygons.foreach_get("loop_total", totals)
    data.polygons.foreach_get("material_index", mats)
    stem[loops[np.repeat(np.isin(mats, wood), totals)]] = True
    near = stem & (np.hypot(x, y) < 0.10 * length)
    mid_x, mid_y = np.zeros(24), np.zeros(24)
    for b in range(24):
        m = near & (bins == b)
        mid_x[b], mid_y[b] = (np.median(x[m]), np.median(y[m])) if m.sum() > 8 else (mid_x[b - 1], mid_y[b - 1]) if b else (0, 0)
    at = np.clip(z / length * 24 - 0.5, 0, 23)
    x, y = x - np.interp(at, range(24), mid_x) * 0.8, y - np.interp(at, range(24), mid_y)
    # Las ramas de un arbolito salen derecho; las de una rama, barridas hacia la punta.
    z = z + sweep * np.abs(x) * np.clip(1.15 - z / length, 0.15, 1)
    good = (z > 0) & (z < length * 1.004) & (np.abs(x) < half) & (np.abs(y) < slab * length)
    face = np.logical_and.reduceat(good[loops], starts)
    keep = np.repeat(face, totals)
    # Lo de adelante, hacia el ojo.
    pts = np.stack([x, z, -y], 1)
    used, index = np.unique(loops[keep], return_inverse=True)
    mesh = bpy.data.meshes.new("piece")
    mesh.vertices.add(len(used))
    mesh.vertices.foreach_set("co", pts[used].astype(np.float32).ravel())
    mesh.loops.add(int(keep.sum()))
    mesh.loops.foreach_set("vertex_index", index.astype(np.int32))
    n = totals[face]
    mesh.polygons.add(len(n))
    mesh.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(n)[:-1]]).astype(np.int32))
    uv = np.empty(len(data.loops) * 2, np.float32)
    data.uv_layers[0].data.foreach_get("uv", uv)
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.reshape(-1, 2)[keep].ravel())
    for m in data.materials:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", mats[face])
    mesh.polygons.foreach_set("use_smooth", np.ones(len(n), bool))
    mesh.update()
    mesh.validate()
    obj = bpy.data.objects.new("piece", mesh)
    obj.matrix_world = place
    bpy.context.scene.collection.objects.link(obj)
    return obj


def scan_foliage(name, spec):
    """Lamina de 2048: color y mascara, y en el otro mapa la normal (rojo y verde) con el espesor (azul)."""
    reset()
    root = os.path.join(SRC, spec["model"], "2k")
    bpy.ops.import_scene.gltf(filepath=os.path.join(root, f"{spec['model']}.gltf"))
    bpy.context.view_layer.update()
    source = {o.name.split(".")[0][-1]: o for o in bpy.data.objects if o.type == "MESH"}
    pieces = [scan_piece(source[k], turn, cut, slab, spec["sweep"], Matrix.Translation((x, 0.008, 0)), 1.215, 0.485)
              for x, (k, turn, cut, slab) in zip((0.5, 1.5), spec["spray"])]
    pieces += [scan_piece(source[k], turn, cut, slab, spec["sweep"], Matrix.Translation((x, 1.625, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z"), 0.975, 0.365)
               for x, (k, turn, cut, slab) in zip((0.008, 1.008), spec["bough"])]
    for o in source.values():
        bpy.data.objects.remove(o)
    names = [m.name for m in pieces[0].data.materials]
    maps = {n: os.path.join(root, "textures", f"{n}_diff_2k.jpg") for n in names}
    cam = flat_scene(SHEET, SHEET, 2.0, 14)
    cam.location = (1.0, 1.0, 10)
    shots = {}
    for kind in ("color", "normal", "thick"):
        for n in names:
            look = scan_material(maps[n], kind)
            for o in pieces:
                o.data.materials[names.index(n)] = look
        shots[kind] = render_pixels(TMP)
    color, normal, thick = shots["color"], shots["normal"], shots["thick"]
    cover = color[..., 3]
    mask = cover > 0.3
    rgb = color[..., :3]
    # Verde apagado y frio, con el dibujo del escaneo: el tono de cada arbol lo pone el shader.
    grey = rgb.mean(axis=2, keepdims=True)
    leaf = (rgb[..., 1:2] > rgb[..., 0:1] * 0.98)
    level = grey[mask].mean()
    rgb = np.where(leaf, (rgb * 0.45 + grey * 0.55) * np.array(spec["green"]), rgb * 0.6 + grey * 0.4) * (spec["tone"] / level)
    # Espesor en cobertura: lo de atras oscurece un poco, como adentro de una rama tupida.
    deep = np.clip(thick[..., 0] * cover, 0, 1)
    # Y aguja por aguja: la que mira al cielo, clara; la de costado, casi negra. Sin eso, de lejos la ramita es una hoja.
    face = np.clip(normal[..., 2] * 2 - 1, 0, 1)
    rgb = rgb * ((0.30 + 1.05 * face ** 1.5) * (1.15 - 0.55 * np.clip(deep * 1.3, 0, 1)))[..., None]
    rgb = rgb * spec["tone"] / rgb.mean(axis=2)[mask].mean()
    nrm = normal[..., :3].copy()
    nrm[..., 2] = np.clip(deep, 0, 1)
    save_pixels(np.dstack([to_srgb(bleed(rgb, mask, 24)), np.clip(cover, 0, 1)]), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(bleed(nrm, mask, 24), os.path.join(OUT, f"{name}.normal.png"), "Non-Color")
    print("TRIS", name, "cubre", round(float((cover > 0.5).mean()), 3), "nivel", round(float(level), 3))


def draw_foliage(name, spec):
    reset()
    rng = random.Random(name)
    cards = Cards()
    for cx in (0.5, 1.5):
        cards.m, cards.thin = Matrix.Translation((cx, 0.012, 0)), 1.0
        spec["fn"](cards, rng, spec)
    for x in (0.01, 1.01):
        draw_bough(cards, rng, spec, Matrix.Translation((x, 1.625, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z"))
    mesh = bpy.data.meshes.new("cards")
    mesh.from_pydata(cards.v, [], cards.f)
    for key, data in (("col", cards.c), ("nrm", [(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5) for n in cards.n])):
        attr = mesh.color_attributes.new(key, "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", np.concatenate([np.array(data, np.float32), np.ones((len(data), 1), np.float32)], 1).ravel())
    obj = bpy.data.objects.new("cards", mesh)
    bpy.context.scene.collection.objects.link(obj)
    cam = flat_scene(1024, 1024, 2.0, 24)
    cam.location = (1.0, 1.0, 10)
    mesh.materials.append(emission("c", "col"))
    color = render_pixels(TMP)
    mesh.materials[0] = emission("n", "nrm")
    normal = render_pixels(TMP)
    # Apenas engordado: lo que se pierde de lejos lo repone el corte por nivel de mip del shader.
    alpha = np.clip(color[..., 3] * 1.2, 0, 1)
    mask = color[..., 3] > 0.25
    rgb = bleed(color[..., :3], mask, 24)
    nrm = bleed(normal[..., :3], mask, 24)
    save_pixels(np.dstack([to_srgb(rgb), alpha]), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(nrm, os.path.join(OUT, f"{name}.normal.png"), "Non-Color")


# --- Geometria ---------------------------------------------------------------------------------------------------

def smooth_noise(rng, n, amp):
    keys = [rng.uniform(-amp, amp) for _ in range(n + 2)]

    def at(t):
        x = max(0, min(0.9999, t)) * n
        i = int(x)
        f = x - i
        f = f * f * (3 - 2 * f)
        return keys[i] * (1 - f) + keys[i + 1] * f
    return at


SPECIES = {
    # Abeto denso: cono irregular, ramas bajas caidas, huecos chicos.
    "pine_a": dict(kind="conifer", foliage="needles_spruce", height=14.5, radius=0.21, crown=0.11, spread=2.75, lean=0.25, seed=11,
                   branches=190, layers=0, sprays=5.6, spray=0.84, rise=(-0.34, 0.95), droop=(0.36, 0.06), lift=0.20, ragged=0.60, hole=0.14, stubs=9),
    # Pino torcido por el viento: tronco en S, copa abierta corrida hacia un lado, penachos en las puntas.
    "pine_b": dict(kind="conifer", foliage="needles_pine", height=10.5, radius=0.19, crown=0.24, spread=2.75, lean=0.9, wind=0.55, twist=0.85, seed=23,
                   branches=84, layers=0, sprays=6.6, spray=0.92, rise=(0.02, 0.75), droop=(0.06, 0.0), lift=0.16, ragged=0.55, hole=0.18, crook=0.26, stubs=7),
    # Pino alto y ralo: medio tronco pelado, pisos de ramas separados y cielo entre medio.
    "pine_c": dict(kind="conifer", foliage="needles_pine", height=15.5, radius=0.26, crown=0.36, spread=2.9, lean=0.7, seed=37,
                   branches=88, layers=13, sprays=6.0, spray=0.95, rise=(-0.10, 0.70), droop=(0.12, 0.0), lift=0.14, ragged=0.7, hole=0.14, crook=0.18, stubs=15),
    "dead_tree": dict(kind="dead", bark="bark_dead", foliage=None, height=9.5, radius=0.22, lean=0.8, seed=41),
    "bush": dict(kind="bush", foliage="leaves_bush", height=1.9, seed=53),
}


def card(b, path, width, up, segs, cols, tile, wind, phase, occl, center, fold=0.16):
    """Tarjeta que sigue `path(t)`. Con tres columnas se pliega en V. `wind` y `occl` son funciones de t."""
    rows = []
    for i in range(segs + 1):
        t = i / segs
        mid = path(t)
        d = (path(min(1, t + 0.05)) - path(max(0, t - 0.05))).normalized()
        side = d.cross(up)
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        lift = side.cross(d).normalized()
        row = []
        for c in range(cols):
            x = c / (cols - 1) * 2 - 1
            p = mid + side * (x * width / 2) - lift * (abs(x) * width * fold if cols == 3 else 0)
            n = (p - center(p)).normalized() * 0.8 + Vector((0, 0, 0.45)) + lift * 0.25
            row.append(b.vert(p, tile_uv(tile, x * 0.5 + 0.5, t), n, (wind(t), phase, max(0.0, min(1, occl(t))))))
        rows.append(row)
    b.grid(rows, 1)


def flat(base, d, length, droop=0.0):
    d = d.normalized()
    return lambda t: base + d * (length * t) - Vector((0, 0, droop * length * t * t))


def trunk_axis(spec, rng):
    nx, ny = smooth_noise(rng, 4, spec["lean"] * 0.4), smooth_noise(rng, 4, spec["lean"] * 0.4)
    la = rng.uniform(0, 6.28)
    x0, y0, H = nx(0), ny(0), spec["height"]

    def axis(z):
        t = max(0, z / H)
        k = spec["lean"] * t * t
        # La torsion empieza por arriba de la cabeza: abajo el tronco sigue donde choca.
        s = spec.get("twist", 0) * max(0, t - 0.22)
        return Vector((nx(t) - x0 + math.cos(la) * k + s * math.sin(t * 9), ny(t) - y0 + math.sin(la) * k + s * math.cos(t * 7.5) * 0.8, z))
    return axis, la


def branches(spec, rng, axis, la):
    """Las ramas, una sola vez para los tres niveles: asi la silueta no salta al cambiar."""
    H, crown = spec["height"], spec["crown"] * spec["height"]
    seed, out = spec["seed"] * 1.7, []
    for i in range(spec["branches"]):
        r = [rng.random() for _ in range(12)]
        f = (i + r[0]) / spec["branches"]
        if spec["layers"]:
            # Pisos: las ramas se juntan de a cuatro o cinco y dejan aire entre piso y piso.
            k = f * spec["layers"]
            f = (math.floor(k) + 0.5 + (k - math.floor(k) - 0.5) * 0.45 + 0.35 * math.sin(math.floor(k) * 2.7)) / spec["layers"]
        f = max(0.0, min(0.97, f)) ** 0.94
        a = i * 2.39996 + (r[1] - 0.5) * 1.1
        if "wind" in spec:
            a -= 0.55 * math.sin(a - la)
        z = crown + (H * 0.975 - crown) * f
        lump = noise.noise(Vector((math.cos(a) * 1.1 + seed, math.sin(a) * 1.1, z * 0.42)))
        if (r[2] < spec["hole"] or lump < -0.42) and f < 0.9:
            continue
        body = (1 - f) ** 0.86 * min(1, 0.62 + f * 2.2) if not spec.get("crook") else (1 - f ** 2.2) ** 0.8 * min(1, 0.55 + f * 1.5)
        reach = spec["spread"] * body * (0.74 + 0.36 * r[3] + spec["ragged"] * lump) + 0.34
        if "wind" in spec:
            reach *= 1 + spec["wind"] * math.cos(a - la)
        reach = max(0.42, reach)
        rise = spec["rise"][0] + (spec["rise"][1] - spec["rise"][0]) * f ** 1.4 + (r[4] - 0.5) * 0.4
        droop = spec["droop"][0] + (spec["droop"][1] - spec["droop"][0]) * f
        origin, out_dir = axis(z), Vector((math.cos(a), math.sin(a), 0))
        across, crook = Vector((-out_dir.y, out_dir.x, 0)), spec.get("crook", 0.07) * (r[5] - 0.5) * 2

        def path(t, o=origin, d=out_dir, s=across, reach=reach, rise=rise, droop=droop, crook=crook, k=r[6] * 6):
            wave = crook * reach * (t * t + 0.35 * math.sin(t * 6 + k) * t)
            up = rise * t - droop * t * t * 1.6 + spec["lift"] * t ** 3 + crook * 0.4 * math.sin(t * 7 + k) * t
            return o + d * (reach * t) + s * wave + Vector((0, 0, reach * up))
        out.append(dict(path=path, f=f, z=z, reach=reach, r=r, origin=origin, side=across, phase=r[7],
                        # Adentro de la copa y abajo, oscuro; las puntas, abiertas al cielo.
                        open=min(1.0, 0.50 + 0.28 * f + 0.22 * min(1, reach / spec["spread"]) + 0.25 * lump)))
    return out


def sprays(spec, one):
    """Ramitas de una rama: (t, direccion, largo, inclinacion, pieza)."""
    rng = random.Random(int(one["phase"] * 1e6))
    pine = "crook" in spec
    n = max(3, min(16 if pine else 12, round(one["reach"] * spec["sprays"])))
    start = 0.36 if pine else 0.14 + 0.10 * (1 - one["f"])
    for i in range(n):
        t = start + (0.93 - start) * (i / (n - 1)) ** 0.9
        tangent = (one["path"](min(1, t + 0.06)) - one["path"](t - 0.06)).normalized()
        last = i == n - 1
        turn = 0 if last else (1 if i % 2 else -1) * rng.uniform(0.65, 1.1) * (1.1 - 0.35 * t)
        d = Matrix.Rotation(turn, 3, "Z") @ tangent
        d.z += rng.uniform(-0.05, 0.5) if pine else rng.uniform(-0.42, 0.02) * (1 - 0.7 * one["f"])
        size = spec["spray"] * min(1, 0.42 + 0.34 * one["reach"]) * (1.05 - 0.36 * t) * rng.uniform(0.8, 1.15)
        yield t, d.normalized(), size, rng.uniform(-0.75, 0.75), rng.randrange(2)


def conifer(spec, level):
    rng = random.Random(spec["seed"])
    H, R = spec["height"], spec["radius"]
    axis, la = trunk_axis(spec, rng)
    b = Builder()
    rings, sides = ((44, 28), (16, 12), (6, 6))[level]
    path, radii = [], []
    toes = [rng.uniform(0, 6.28) for _ in range(3)]
    for i in range(rings + 1):
        # Los anillos se juntan al pie, donde se abren las raices.
        t = (i / rings) ** 1.9
        z = -0.35 + t * (H * 0.985 + 0.35)
        path.append(axis(max(0.0, z)))
        path[-1].z = z
        up = max(0.0, z)
        body = max(0.010, R * (1 - up / H) ** 0.9 * (1 + 0.32 * math.exp(-up / 0.55)))
        foot = math.exp(-max(0.0, z + 0.12) / 0.21)

        def ring(a, body=body, foot=foot, z=z):
            """Raices que salen del pie y bultos suaves: un tronco nunca es un canio."""
            toe = max(0.0, math.sin(5 * a + toes[0]) * 0.6 + math.sin(3 * a + toes[1]) * 0.5) ** 1.4
            lump = noise.noise(Vector((math.cos(a) * 1.3 + toes[2], math.sin(a) * 1.3, z * 0.9))) * 0.10
            ridge = noise.noise(Vector((math.cos(a) * 5 + toes[2], math.sin(a) * 5, z * 2.2))) * (0.045 if level == 0 else 0.0)
            return body * (1 + lump + ridge + foot * (0.18 + 0.95 * toe))
        radii.append(ring if level < 2 else body * (1 + 0.45 * foot))
    b.tube(path, radii, sides, 0, v_scale=0.72, u_repeat=1, cap=False,
           color=lambda p, t: (0.35 * max(0, p.z / H) ** 2, 0.0, (0.55 + 0.45 * min(1, abs(p.z) / H * 2)) * (0.55 + 0.45 * min(1, max(0, p.z + 0.05) / 0.5))))
    pine = "crook" in spec
    for k, one in enumerate(branches(spec, rng, axis, la)):
        reach, r, phase, way = one["reach"], one["r"], one["phase"], one["path"]
        calm = 0.35 + 0.65 * one["z"] / H

        def center(p, o=one["origin"], reach=reach):
            return Vector((o.x, o.y, p.z - 0.25 * reach))

        def wind(t, calm=calm):
            return calm * (0.12 + 0.88 * t)

        def occl(t, top=one["open"]):
            return top * (0.34 + 0.66 * t ** 0.8)
        thick = R * 0.19 * min(1, 0.45 + reach / 4) * (1.3 if pine else 1)
        up = Vector((0, 0, 1)) + one["side"] * ((r[8] - 0.5) * 0.7)
        if level == 0:
            segs = 6 if pine else 4
            if reach > 0.5:
                # Curva de la rama hasta donde empieza la ultima ramita.
                b.tube([way(0.9 * i / segs) for i in range(segs + 1)], [thick * (1 - 0.8 * i / segs) * (1.5 if i == 0 else 1) for i in range(segs + 1)], 6 if pine else 5, 0, v_scale=1, u_repeat=1, cap=False,
                       color=lambda p, t, phase=phase: (wind(0.9 * t), phase, 0.45 + 0.35 * t))
            for t, d, size, roll, tile in sprays(spec, one):
                tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * roll
                # Dos ramitas cruzadas y plegadas: de cualquier lado se ve volumen y no una placa.
                for turn, share, other in ((0, 1.0, tile), (1.15 if tile else -1.15, 0.82, 1 - tile)):
                    card(b, flat(way(t) - d * size * 0.05, d, size * share, 0.10 if pine else 0.24), size * share * 0.80, Matrix.Rotation(turn, 3, d) @ tilt, 2, 3 if not turn else 2,
                         SPRAY + other, lambda s, t=t: wind(min(1, t + s * 0.4)), phase, lambda s, t=t: occl(min(1, t + s * 0.45)), center, 0.12)
        else:
            tile, wide = BOUGH + int(r[9] * 2), min(1.75, 0.74 * reach + 0.12)
            long = lambda t: way(t * 1.06)
            if level == 1:
                card(b, long, wide * (0.82 if pine else 0.95), up, 2, 3, tile, wind, phase, occl, center)
                if pine or r[11] < 0.85:
                    card(b, long, wide * (0.55 if pine else 0.68), up.cross(way(1) - way(0)).normalized() + Vector((0, 0, 0.7 if r[10] > 0.5 else -0.7)), 2 if pine else 1, 2, BOUGH + 1 - tile % 2, wind, phase, occl, center)
                if True:
                    for t, d, size, roll, small in list(sprays(spec, one))[1::3]:
                        tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * roll
                        card(b, flat(way(t), d, size * 1.15), size * 1.0, tilt, 1, 2, SPRAY + small, lambda s, t=t: wind(min(1, t + s * 0.4)), phase, lambda s, t=t: occl(min(1, t + s * 0.45)), center)
            else:
                roll = up + one["side"] * (0.9 if k % 2 else -0.9)
                if not pine and k % 5 == 2:
                    continue
                card(b, long, wide * (0.95 if pine else 1.15), roll, 1, 2, tile, wind, phase, occl, center)
                if k % (2 if pine else 6) == 0:
                    card(b, long, wide * 0.8, up - one["side"] * (0.9 if k % 2 else -0.9), 1, 2, BOUGH + 1 - tile % 2, wind, phase, occl, center)
                if pine:
                    t, d, size, _, small = list(sprays(spec, one))[len(r) % 3 + 1 if reach > 1.2 else 0]
                    card(b, flat(way(t), d, size * 1.1), size * 1.0, Vector((0.3, 0.2, 1)), 1, 2, SPRAY + small, wind, phase, occl, center)
    # Punta: fina y torcida, con ramitas que suben.
    top = axis(H * 0.945)
    for k in range((7, 4, 2)[level]):
        a = k * 2.1
        lead = k < 2
        d = Vector((0.03, 0.02, 1)) if lead else Vector((math.cos(a), math.sin(a), 0.9 if pine else 0.55))
        side = Vector((math.cos(k * 1.57), math.sin(k * 1.57), 0.05)) if lead else Vector((0, 0, 1)) - d * 0.3
        size = (H * 0.055 + 0.25) if lead else 0.62 + 0.1 * (k % 3)
        card(b, flat(top - Vector((0, 0, 0 if lead else 0.12 * (k % 4))), d, size), size * (0.55 if lead else 0.8), side, 1, 2, SPRAY + k % 2,
             lambda t: 1.0, 0.5, lambda t: 1.0, lambda p: Vector((top.x, top.y, p.z - 0.4)))
    # Ramas secas en la parte baja: finas, quebradas, algunas con horqueta.
    if level < 2:
        dry = random.Random(spec["seed"] + 5)
        for s in range(spec["stubs"]):
            z = H * (0.10 + (spec["crown"] + 0.10) * (s + dry.random()) / spec["stubs"])
            a, ln = s * 2.4 + dry.uniform(-0.4, 0.4), dry.choice((0.3, 0.6, 1.0, 1.5)) * dry.uniform(0.8, 1.2)
            p, d = axis(z), Vector((math.cos(a), math.sin(a), 0))
            mid = p + d * ln * 0.55 + Vector((0, 0, dry.uniform(-0.12, 0.10) * ln))
            tip = mid + (Matrix.Rotation(dry.uniform(-0.7, 0.7), 3, "Z") @ d) * ln * 0.5 - Vector((0, 0, dry.uniform(0.0, 0.35) * ln))
            b.tube([p, mid, tip], [0.032, 0.017, 0.004], 3, 0, v_scale=1, cap=False, color=lambda q, t: (0.12 * t, 0, 0.6))
            if level == 0 and ln > 0.7:
                fork = mid + (Matrix.Rotation(dry.choice((-0.9, 0.9)), 3, "Z") @ d) * ln * 0.4 + Vector((0, 0, -0.1))
                b.tube([mid, fork], [0.012, 0.003], 3, 0, v_scale=1, cap=False, color=lambda q, t: (0.12, 0, 0.6))
    return b


def dead(spec, level):
    rng = random.Random(spec["seed"])
    b = Builder()
    H = spec["height"]

    def limb(p, d, length, radius, depth, t0):
        segs = ((12, 6, 4, 3), (6, 3, 2, 1), (4, 1, 1, 1))[level][depth]
        sides = ((10, 6, 4, 3), (6, 4, 3, 3), (4, 3, 3, 3))[level][depth]
        steps = 12
        pts, dirs, q, dd = [p.copy()], [d.copy()], p.copy(), d.copy()
        for step in range(steps):
            # Tronco torcido por anios de viento; las ramas, quebradas y con la punta caida.
            # Abajo el tronco va derecho: tiene que verse donde choca.
            wob = (0.05 if step < 3 else 0.19) if depth == 0 else 0.13 + 0.09 * depth
            dd = (dd + Vector((rng.gauss(0, wob), rng.gauss(0, wob), rng.gauss((0.02, -0.02, -0.05, -0.05)[depth] if depth else 0.06, wob * 0.7)))).normalized()
            q = q + dd * (length / steps)
            pts.append(q.copy())
            dirs.append(dd.copy())
        broken = 0.30 if depth == 0 else 0.10

        def rad(t):
            flare = 1 + (0.8 * math.exp(-t * 14) if depth == 0 else 0.45 * math.exp(-t * 10))
            return radius * (1 - (1 - broken) * t) * flare

        def knotted(t):
            """El tronco muerto se retuerce sobre si mismo: costillas en espiral, mas hondas al pie."""
            if depth or level == 2:
                return rad(t)
            deep = 0.10 + 0.10 * math.exp(-t * 9)
            return lambda a: rad(t) * (1 + deep * math.sin(3 * a + t * 9) + 0.06 * math.sin(5 * a - t * 14))
        idx = [round(i * steps / segs) for i in range(segs + 1)]
        path = [pts[i].copy() for i in idx]
        if depth == 0:
            path[0].z = -0.35
        phase = rng.random()
        if not (level == 2 and depth >= 2) and not (level == 1 and depth == 3):
            b.tube(path, [knotted(i / steps) for i in idx], sides, 0, v_scale=0.6, u_repeat=2 if depth == 0 else 1, cap=depth == 0 and level < 2,
                   color=lambda p, t: (min(1, (t0 + 0.3 * t * (depth > 0)) * 0.6 * max(0, p.z) / H), phase if depth else 0.0, 0.65 + 0.35 * min(1, t + 0.3 * depth)))
        kids = (11, 5, 3, 0)[depth]
        for k in range(kids):
            t = (0.28 + 0.70 * (k + rng.random()) / kids) if depth == 0 else rng.uniform(0.25, 0.95)
            i = min(steps, int(t * steps))
            side = dirs[i].orthogonal().normalized()
            side = Matrix.Rotation(k * 2.4 + rng.uniform(-0.5, 0.5), 3, dirs[i]) @ side
            nd = (dirs[i] * rng.uniform(0.25, 0.8) + side).normalized()
            ln = length * ((0.42 * (1.15 - 0.7 * t)) if depth == 0 else rng.uniform(0.35, 0.6)) * rng.uniform(0.6, 1.2)
            limb(pts[i], nd, ln, rad(i / steps) * rng.uniform(0.35, 0.5), depth + 1, t)
    limb(Vector((0, 0, 0)), Vector((0.06, 0.03, 1)).normalized(), H, spec["radius"], 0, 0.0)
    return b


def bush(spec, level):
    """Mata ramosa: varas que salen del pie, se abren en horquetas y llevan la hoja en las puntas."""
    rng = random.Random(spec["seed"])
    b, H = Builder(), spec["height"]

    def center(p):
        return Vector((0, 0, p.z - 0.4))
    stems = 16
    for i in range(stems):
        a = i * 2.39996 + rng.uniform(-0.4, 0.4)
        tilt = 0.12 + 1.02 * math.sqrt((i + 0.5) / stems)
        ln = H * rng.uniform(0.60, 0.92) * (1.05 - 0.18 * tilt)
        d = Vector((math.cos(a) * math.sin(tilt), math.sin(a) * math.sin(tilt), math.cos(tilt)))
        base, phase = Vector((math.cos(a) * 0.10, math.sin(a) * 0.10, -0.06)), rng.random()
        bow = Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(0.0, 0.22)))

        def stem(t, base=base, d=d, ln=ln, bow=bow):
            return base + d * (ln * t) + bow * (ln * t * t)
        if level < 2:
            segs = 3 - level
            b.tube([stem(0.92 * k / segs) for k in range(segs + 1)], [0.020 * (1 - 0.75 * k / segs) for k in range(segs + 1)], 3, 0, v_scale=1, cap=False,
                   color=lambda p, t, phase=phase: (0.5 * t, phase, 0.35 + 0.4 * t))
        for k in range(12):
            t = 0.22 + 0.76 * (k + rng.random() * 0.6) / 12
            side = Matrix.Rotation(k * 2.4 + rng.uniform(-0.4, 0.4), 3, d) @ d.orthogonal().normalized()
            nd = (d * rng.uniform(0.5, 1.1) + side * rng.uniform(0.6, 1.0) + Vector((0, 0, 0.15))).normalized()
            size, tile, roll = H * rng.uniform(0.21, 0.35) * (1.15 - 0.3 * t), rng.randrange(2), rng.uniform(-1, 1)
            if (level == 1 and k % 2 == 0) or (level == 2 and k % 3 != i % 3):
                continue
            grow, tilt_up = (1.0, 1.45, 2.0)[level], Vector((roll, -roll * 0.6, 0.8))
            shade_in = 0.38 + 0.5 * t
            card(b, flat(stem(t), nd, size * grow, 0.10), size * grow * 0.82, tilt_up, 2 if level == 0 else 1, 2, SPRAY + tile,
                 lambda s, t=t: 0.9 * (0.3 * t + 0.7 * s), phase, lambda s, o=shade_in: o + 0.22 * s, center)
            if level == 0:
                card(b, flat(stem(t), nd, size * 0.9, 0.05), size * 0.7, tilt_up.cross(nd), 1, 2, SPRAY + 1 - tile,
                     lambda s, t=t: 0.9 * (0.3 * t + 0.7 * s), phase, lambda s, o=shade_in: o + 0.22 * s, center)
    # Varas secas que asoman, quebradas.
    if level == 0:
        for k in range(8):
            a, high = k * 2.2, H * rng.uniform(0.55, 0.92)
            side = Vector((math.cos(a), math.sin(a), 0)) * rng.uniform(0.35, 1.0)
            path = [Vector((0, 0, 0)), side * 0.35 + Vector((0, 0, high * 0.5)), side * 0.8 + Vector((0.05 * (k % 3), 0, high * 0.8)), side * 1.1 + Vector((0, 0.06, high))]
            b.tube(path, [0.012, 0.009, 0.005, 0.0015], 3, 0, v_scale=1, cap=False, color=lambda p, t: (0.7 * t, 0.3, 0.6))
    return b


# --- Impostor ----------------------------------------------------------------------------------------------------

# Luz que queda en el corazon de la copa, y tono de la rama mas oscura y la mas clara (`LEAF_INNER`, `LEAF_BRANCH`).
INNER, BRANCH_TONE = 0.30, (0.78, 1.22)


def impostor_material(name, color_path, cutout, normal):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, em = N("ShaderNodeOutputMaterial"), N("ShaderNodeEmission")
    tex = N("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(color_path, check_existing=True)
    if normal:
        at, tr = N("ShaderNodeAttribute"), N("ShaderNodeVectorTransform")
        at.attribute_name = "nrm"
        tr.vector_type, tr.convert_from, tr.convert_to = "VECTOR", "OBJECT", "WORLD"
        L(at.outputs["Vector"], tr.inputs[0])
        L(tr.outputs[0], em.inputs["Color"])
    else:
        at, sep, mul = N("ShaderNodeAttribute"), N("ShaderNodeSeparateColor"), N("ShaderNodeMix")
        at.attribute_name = "Col"
        mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
        mul.inputs["Factor"].default_value = 1
        L(at.outputs["Color"], sep.inputs[0])
        L(tex.outputs["Color"], mul.inputs[6])
        # Lo mismo que hace `trees.blood` de cerca: si cambia uno, cambia el otro.
        dark, tone, both = N("ShaderNodeMath"), N("ShaderNodeMapRange"), N("ShaderNodeMath")
        dark.operation, both.operation = "MULTIPLY_ADD", "MULTIPLY"
        dark.inputs[1].default_value, dark.inputs[2].default_value = 1 - INNER, INNER
        tone.inputs["To Min"].default_value, tone.inputs["To Max"].default_value = BRANCH_TONE if cutout else (1, 1)
        L(sep.outputs[2], dark.inputs[0])
        L(sep.outputs[1], tone.inputs["Value"])
        L(dark.outputs[0], both.inputs[0])
        L(tone.outputs["Result"], both.inputs[1])
        L(both.outputs[0], mul.inputs[7])
        L(mul.outputs[2], em.inputs["Color"])
    if cutout:
        clip, tp, mix = N("ShaderNodeMath"), N("ShaderNodeBsdfTransparent"), N("ShaderNodeMixShader")
        clip.operation = "GREATER_THAN"
        clip.inputs[1].default_value = 0.4
        L(tex.outputs["Alpha"], clip.inputs[0])
        L(clip.outputs[0], mix.inputs[0])
        L(tp.outputs[0], mix.inputs[1])
        L(em.outputs[0], mix.inputs[2])
        L(mix.outputs[0], out.inputs["Surface"])
    else:
        L(em.outputs[0], out.inputs["Surface"])
    return mat


def impostor(name, obj, mats):
    """Ocho vistas en una tira. La vista i mira al arbol girado i*45 grados."""
    co = np.array([v.co for v in obj.data.vertices])
    radius = float(np.hypot(co[:, 0], co[:, 1]).max()) * 1.03
    top, bottom = float(co[:, 2].max()) * 1.02, 0.0
    width, height = radius * 2, top - bottom
    tile_h = 512
    tile_w = min(512, max(64, int(round(tile_h * width / height / 16)) * 16))
    width = height * tile_w / tile_h if tile_w < 512 else width
    if tile_w == 512:
        height = width
    nrm = obj.data.attributes.new("nrm", "FLOAT_VECTOR", "CORNER")
    data = np.empty(len(obj.data.loops) * 3, np.float32)
    obj.data.corner_normals.foreach_get("vector", data)
    nrm.data.foreach_set("vector", data)
    objs = [obj]
    for i in range(1, 8):
        o = obj.copy()
        bpy.context.scene.collection.objects.link(o)
        objs.append(o)
    for i, o in enumerate(objs):
        o.location = ((i - 3.5) * width, 0, 0)
        o.rotation_euler = (0, 0, -i * math.pi / 4)
    cam = flat_scene(tile_w * 8, tile_h, width * 8, 16)
    cam.location = (0, -100, bottom + height / 2)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    passes = []
    for normal in (False, True):
        for slot, m in enumerate(mats):
            path = next(os.path.join(OUT, f"{m}.color.{e}") for e in ("png", "jpg") if os.path.exists(os.path.join(OUT, f"{m}.color.{e}")))
            obj.data.materials[slot] = impostor_material(f"imp{normal}{slot}", path, not m.startswith("bark"), normal)
        passes.append(render_pixels(TMP))
    color, normal = passes
    mask = color[..., 3] > 0.3
    rgb = bleed(to_srgb(color[..., :3]), mask, 12)
    w = normal[..., :3]
    # Mundo de Blender -> espacio de la vista: x derecha, y arriba, z hacia la camara.
    view = np.dstack([w[..., 0], w[..., 2], -w[..., 1]])
    view[..., 2] = np.maximum(view[..., 2], 0.05)
    view /= np.maximum(np.linalg.norm(view, axis=2, keepdims=True), 1e-4)
    view = bleed(view * 0.5 + 0.5, mask, 12)
    save_pixels(np.dstack([rgb, np.clip(color[..., 3] * 1.3, 0, 1)]), os.path.join(OUT, f"{name}_impostor.png"))
    save_pixels(view, os.path.join(OUT, f"{name}_impostor_normal.png"), "Non-Color")
    write_json(os.path.join(OUT, f"{name}_impostor.json"), dict(width=round(width, 3), height=round(height, 3), bottom=bottom))


job = ONLY[0]
if job in SCANS:
    scan_foliage(job, SCANS[job])
elif job in FOLIAGE:
    draw_foliage(job, FOLIAGE[job])
else:
    spec = SPECIES[job]
    reset()
    make = dict(conifer=conifer, dead=dead, bush=bush)[spec["kind"]]
    mats = [spec.get("bark", "bark")] + ([spec["foliage"]] if spec["foliage"] else [])
    lods = []
    for level in range(3):
        builder = make(spec, level)
        builder.face_outwards(1)
        lods.append(builder.build(f"LOD{level}", mats))
    print("TRIS", job, [triangles(o) for o in lods])
    export(os.path.join(OUT, f"{job}.glb"))
    for o in lods[1:]:
        bpy.data.objects.remove(o)
    impostor(job, lods[0], mats)
