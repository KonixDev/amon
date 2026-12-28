"""Lo suelto del campo (`models/wild`): rocas grandes de escaneos, acantilados con formas de GeoloJS, y tambores, chatarra, autos, postes y botes por codigo.

Cada modelo termina en un solo material con su lamina propia: se arma con piezas marcadas por tipo (`paint`, `rubber`...),
se despliega entero y se pinta punto por punto con su posicion en metros (`COATS`): el oxido sabe donde junta agua.
Frente = +Y de Blender = -Z en el juego; origen en el centro de la base; lo que baja de z=0 queda enterrado."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
import kit
from common import bleed, cli, decimate, duplicate, export, join_all, material, only, pixels, reset, save_pixels, to_srgb, triangles, weld
from kit import X, Y, Z, bounds, box, cyl, fit, lathe, place, rng, rot, scan, smooth_path, tube

SRC, OUT, NAME, LIMITS = cli()
LIMITS = [int(n) for n in LIMITS.split(",")]


# -- Lamina: despliegue, horneado y pintura ----------------------------------------------------------------------------

def island_uv(low, weights, chunk=None, angle=62):
    """Despliega cada tipo por separado y reparte la lamina segun cuanto se mira (`weights`). `chunk`: cada cuantos
    metros se corta a lo largo, para que una pieza larga no deje la lamina vacia."""
    mesh = low.data
    layer = mesh.uv_layers.get("atlas") or mesh.uv_layers.new(name="atlas")
    mesh.uv_layers.active = layer
    only(low)
    lo, hi = bounds(low)
    axis = max(range(3), key=lambda i: hi[i] - lo[i])
    groups = {}
    for f in mesh.polygons:
        groups.setdefault((f.material_index, int((f.center[axis] - lo[axis]) / chunk) if chunk else 0), []).append(f.index)
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    for faces in groups.values():
        flags = np.zeros(len(mesh.polygons), bool)
        flags[faces] = True
        for kind in (mesh.vertices, mesh.edges):
            kind.foreach_set("select", np.zeros(len(kind), bool))
        mesh.polygons.foreach_set("select", flags)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=0, area_weight=0.3, scale_to_bounds=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    layer = mesh.uv_layers["atlas"]
    layer.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    scale = np.ones(len(mesh.loops), np.float32)
    for p in mesh.polygons:
        scale[p.loop_start:p.loop_start + p.loop_total] = weights.get(mesh.materials[p.material_index].name, 1.0)
    layer.data.foreach_set("uv", (uv * scale[:, None]).ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=0.002, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def cycles(samples):
    sc = bpy.context.scene
    sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", samples
    if not sc.world:
        sc.world = bpy.data.worlds.new("w")


def bake(low, size, kind="EMIT", pick=None, margin=0, **options):
    """Hornea sobre la capa `atlas`. `pick(nombre, nodos)` da el enchufe o el valor que emite cada material."""
    image = bpy.data.images.new("bake", size, size, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.zeros(size * size * 4, np.float32))
    made = []
    for mat in low.data.materials:
        nt = mat.node_tree
        target = nt.nodes.new("ShaderNodeTexImage")
        target.image = image
        nt.nodes.active = target
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        old = out.inputs["Surface"].links[0].from_socket if out.inputs["Surface"].links else None
        made.append((nt, target, out, old))
        if pick:
            em = nt.nodes.new("ShaderNodeEmission")
            value = pick(mat.name, nt)
            if isinstance(value, tuple):
                em.inputs["Color"].default_value = (*value, 1)
            else:
                nt.links.new(value, em.inputs["Color"])
            nt.links.new(em.outputs[0], out.inputs["Surface"])
    if not options.get("use_selected_to_active"):
        only(low)
    low.data.uv_layers.active = low.data.uv_layers["atlas"]
    bpy.ops.object.bake(type=kind, margin=margin, **options)
    data = pixels(image).copy()
    for nt, target, out, old in made:
        nt.nodes.remove(target)
        if pick and old:
            nt.links.new(old, out.inputs["Surface"])
    bpy.data.images.remove(image)
    return data


def packed(nt, name):
    """Posicion (en 40 m) o normal llevadas a 0..1: lo emitido no puede ser negativo."""
    geo, math_node = nt.nodes.new("ShaderNodeNewGeometry"), nt.nodes.new("ShaderNodeVectorMath")
    math_node.operation = "MULTIPLY_ADD"
    k = 1 / 40 if name == "Position" else 0.5
    math_node.inputs[1].default_value, math_node.inputs[2].default_value = (k,) * 3, (0.5,) * 3
    nt.links.new(geo.outputs[name], math_node.inputs[0])
    return math_node.outputs[0]


def dress(mat):
    """Le devuelve al material de un escaneo sus mapas, sobre su propio despliegue."""
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    where = nt.nodes.new("ShaderNodeUVMap")
    where.uv_map = "UVMap"
    for kind in ("color", "orm", "normal"):
        path = os.path.join(OUT, f"{mat.name}.{kind}.jpg")
        if not os.path.exists(path):
            continue
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.name = f"map_{kind}"
        tex.image = bpy.data.images.load(path)
        tex.image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
        nt.links.new(where.outputs[0], tex.inputs[0])
        if kind == "normal":
            bump = nt.nodes.new("ShaderNodeNormalMap")
            bump.uv_map = "UVMap"
            nt.links.new(tex.outputs[0], bump.inputs["Color"])
            nt.links.new(bump.outputs[0], bsdf.inputs["Normal"])


def linear(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, k):
    k = k[:, None] if np.ndim(a) == 2 or np.ndim(b) == 2 or np.shape(a) == (3,) else k
    return np.asarray(a) * (1 - k) + np.asarray(b) * k


tiles = {}


def tile(name):
    if name not in tiles:
        img = bpy.data.images.load(os.path.join(OUT, f"tile_{name}.color.jpg"))
        tiles[name] = linear(pixels(img)[..., :3]).astype(np.float32)
    return tiles[name]


def sample(img, u, v):
    h, w = img.shape[:2]
    x, y = np.mod(u, 1) * w - 0.5, np.mod(v, 1) * h - 0.5
    i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = (x - i)[:, None], (y - j)[:, None]
    a, b, c, d = (img[(j + q) % h, (i + p) % w] for q, p in ((0, 0), (0, 1), (1, 0), (1, 1)))
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def cast(name, p, n, size, grain=None, shift=0.0):
    """Textura proyectada por los tres ejes, en metros. `grain`: por que eje corre la veta (el alto de la foto)."""
    img = tile(name) if isinstance(name, str) else name
    w = np.abs(n) ** 4 + 1e-6
    w /= w.sum(1, keepdims=True)
    out = 0
    for a in range(3):
        b, c = [i for i in range(3) if i != a]
        if b == grain:
            b, c = c, b
        out = out + w[:, a:a + 1] * sample(img, p[:, b] / size + a * 0.37 + shift, p[:, c] / size + a * 0.19 + shift * 1.7)
    return out


lattice = np.random.default_rng(1266).random((64, 64, 64)).astype(np.float32)


def grain_noise(p, freq, seed=0, octaves=4):
    """Ruido de valor, de 0 a 1. `freq` puede ser distinta por eje."""
    total, weight, amp = 0, 0, 1.0
    q = p * np.asarray(freq, np.float32) + seed * 7.31
    for _ in range(octaves):
        i = np.floor(q).astype(np.int32)
        f = q - i
        f = f * f * (3 - 2 * f)
        value = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    k = np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
                    value = value + k * lattice[(i[:, 0] + dx) & 63, (i[:, 1] + dy) & 63, (i[:, 2] + dz) & 63]
        total, weight, amp = total + value * amp, weight + amp, amp * 0.5
        q = q * 2.03 + 11.7
    return np.clip((total / weight - 0.5) * 1.7 + 0.5, 0, 1)


def finish_maps(rgb, orm, normal, cover, size):
    """De la lamina doble a la final, con el color estirado mas alla de cada isla."""
    k = cover.shape[0] // size

    def shrink(a):
        w = cover.reshape(size, k, size, k).sum((1, 3))
        s = (a * cover[..., None]).reshape(size, k, size, k, 3).sum((1, 3))
        return s / np.maximum(w, 1)[..., None], w > 0
    rgb, known = shrink(rgb)
    orm, _ = shrink(orm)
    normal, _ = shrink(normal)
    steps = 10 if size > 1024 else 7
    normal = normal / np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-5)
    save_pixels(to_srgb(bleed(rgb, known, steps)), os.path.join(OUT, f"{NAME}.color.png"))
    save_pixels(np.clip(bleed(orm, known, steps), 0, 1), os.path.join(OUT, f"{NAME}.orm.png"), "Non-Color")
    save_pixels(bleed(normal * 0.5 + 0.5, known, steps), os.path.join(OUT, f"{NAME}.normal.png"), "Non-Color")
    print("TRIS", NAME, "lamina ocupada", round(float(known.mean()), 2))


def slope(h, p, cover):
    """Cuanto sube `h` por metro, por columna y por fila; en los bordes de cada isla, nada."""
    out = []
    for axis in (1, 0):
        step = np.linalg.norm(np.roll(p, -1, axis) - np.roll(p, 1, axis), axis=2)
        rise = np.roll(h, -1, axis) - np.roll(h, 1, axis)
        inside = cover & np.roll(cover, -1, axis) & np.roll(cover, 1, axis)
        usual = np.median(step[inside][::97])
        good = inside & (step > 1e-7) & (step < usual * 6)
        out.append(np.where(good, rise / np.maximum(step, 1e-7), 0))
    return out


def paint(low, coats, weights, size=1024, ground=True, unwrap=True, chunk=None):
    """Hornea lo que sabe la geometria y deja que cada tipo de pieza se pinte con eso."""
    big = size * 2
    # En triangulos desde ya: si cada programa parte los paños a su modo, lo pintado se quiebra en zigzag.
    only(low)
    mod = low.modifiers.new("t", "TRIANGULATE")
    mod.keep_custom_normals = True
    bpy.ops.object.modifier_apply(modifier="t")
    if unwrap:
        island_uv(low, weights, chunk)
    for mat in low.data.materials:
        if mat.name.startswith("m_"):
            dress(mat)
    cycles(1)
    names = [m.name for m in low.data.materials]
    which = np.rint(bake(low, big, pick=lambda name, nt: ((names.index(name) + 1) / 64,) * 3)[..., 0] * 64).astype(int)
    p = (bake(low, big, pick=lambda name, nt: packed(nt, "Position"))[..., :3] - 0.5) * 40
    n = bake(low, big, pick=lambda name, nt: packed(nt, "Normal"))[..., :3] * 2 - 1
    scans = any(name.startswith("m_") for name in names)
    if scans:
        def mapped(kind, other):
            return lambda name, nt: nt.nodes[f"map_{kind}"].outputs[0] if f"map_{kind}" in nt.nodes else other
        src = bake(low, big, pick=mapped("color", (0.2, 0.2, 0.2)))[..., :3]
        src_orm = bake(low, big, pick=mapped("orm", (1.0, 0.7, 0.0)))[..., :3]
        normal = bake(low, big, "NORMAL")[..., :3] * 2 - 1
    else:
        normal = np.zeros((big, big, 3), np.float32)
        normal[..., 2] = 1
    floor = None
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=30)
        floor = bpy.context.object
    cycles(24)
    bpy.context.scene.world.light_settings.distance = 1.2
    ao = bake(low, big, "AO")[..., 0]
    if floor:
        bpy.data.objects.remove(floor)
    cover = which > 0
    rgb, orm = np.zeros((big, big, 3), np.float32), np.zeros((big, big, 3), np.float32)
    h = np.zeros((big, big), np.float32)
    for i, name in enumerate(names):
        at = which == i + 1
        if not at.any():
            continue
        q, m, dark = p[at].astype(np.float32), n[at].astype(np.float32), ao[at]
        m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-5)
        if name.startswith("m_"):
            color, rough, metal, bump = coats[name](q, m, dark, src[at], src_orm[at])
        else:
            color, rough, metal, bump = coats[name](q, m, dark)
        rgb[at] = np.clip(color, 0.004, 0.9) * (0.45 + 0.55 * np.clip(dark, 0, 1))[:, None]
        orm[at] = np.stack([np.clip(dark, 0, 1), np.broadcast_to(np.clip(rough, 0.05, 1), dark.shape), np.broadcast_to(np.clip(metal, 0, 1), dark.shape)], 1)
        h[at] = bump
    du, dv = slope(h, p, cover)
    normal[..., 0] -= np.clip(du, -1.5, 1.5)
    normal[..., 1] -= np.clip(dv, -1.5, 1.5)
    finish_maps(rgb, orm, normal, cover, size)
    for layer in [layer.name for layer in low.data.uv_layers if layer.name != "atlas"]:
        low.data.uv_layers.remove(low.data.uv_layers[layer])
    low.data.materials.clear()
    low.data.materials.append(material(NAME))
    low.data.polygons.foreach_set("material_index", [0] * len(low.data.polygons))
    return low


# -- Niveles -----------------------------------------------------------------------------------------------------------

def corner_normals(mesh):
    n = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get("vector", n)
    return n.reshape(-1, 3)


def borrow_normals(obj, source, faces=None):
    """Le copia a `obj` la luz de `source`: cortar o reducir una chapa curva no tiene que notarse."""
    mesh = source.data
    mesh.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in mesh.loop_triangles]
    loops = [tuple(t.loops) for t in mesh.loop_triangles]
    light = corner_normals(mesh)
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], tris, all_triangles=True)
    own = corner_normals(obj.data).copy()
    for f in obj.data.polygons:
        if faces and not faces(f):
            continue
        mid = f.center
        for k in f.loop_indices:
            co = obj.data.vertices[obj.data.loops[k].vertex_index].co
            at = co.lerp(mid, 0.02)
            best = None
            near = tree.find_nearest_range(at, (tree.find_nearest(at)[3] or 0) + 0.03)
            for spot, flat, i, d in near:
                score = d - 0.05 * flat.dot(f.normal)
                if flat.dot(f.normal) > 0.35 and (best is None or score < best[0]):
                    best = (score, spot, i)
            if not best:
                continue
            a, b, c = (mesh.vertices[v].co for v in tris[best[2]])
            v0, v1, v2 = b - a, c - a, best[1] - a
            d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
            den = d00 * d11 - d01 * d01
            if abs(den) < 1e-14:
                continue
            s, t = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
            la, lb, lc = loops[best[2]]
            mixed = light[la] * (1 - s - t) + light[lb] * s + light[lc] * t
            size = np.linalg.norm(mixed)
            if size > 1e-4:
                own[k] = mixed / size
    obj.data.normals_split_custom_set(own.tolist())


def levels(low, far=None):
    """LOD1 y LOD2 desde LOD0, con la misma lamina. `far(vertices)` marca lo que de lejos no hace falta."""
    low.name = low.data.name = "LOD0"
    for i, limit in enumerate(LIMITS[1:], 1):
        if i == 2 and NAME in FAR_PARTS:
            thin = thin_parts(low, limit, FAR_PARTS[NAME])
            thin.name = thin.data.name = f"LOD{i}"
            borrow_normals(thin, low)
            continue
        copy = duplicate(low, f"LOD{i}")
        if far:
            drop(copy, lambda lo, hi, mid, i=i: far(i, lo, hi, mid))
        thin = kit.reduce(copy, limit, f"LOD{i}")
        bpy.data.meshes.remove(copy.data)
        thin.name = thin.data.name = f"LOD{i}"
        borrow_normals(thin, low)
    # Al reducir, algun punto de la lamina se corre afuera por una cifra: adentro se puede guardar en enteros.
    for o in [o for o in bpy.data.objects if o.name.startswith("LOD")]:
        layer = o.data.uv_layers[0]
        uv = np.empty(len(o.data.loops) * 2, np.float32)
        layer.data.foreach_get("uv", uv)
        layer.data.foreach_set("uv", np.clip(uv, 0, 1))
    print("TRIS", NAME, [triangles(o) for o in sorted((o for o in bpy.data.objects if o.name.startswith("LOD")), key=lambda o: o.name)],
          [tuple(round(x, 2) for x in q) for q in bounds(low)])


def far_vehicle(hull, cab, tyre):
    """Lo que hace la silueta de lejos: casco, cabina, tapas, paragolpes y ruedas."""
    def share(lo, hi, _):
        size, span = (hi - lo).length, hi - lo
        if hi.z > 1.42 and span.y > 1.9:
            return cab
        if span.y > 3.9:
            return hull
        if lo.z < 0.03 and 0.6 < size < 1.1 and span.x > 0.15:
            return tyre
        if 0.40 < size < 0.72 and span.z > 0.3 and hi.z < 0.55 and min(abs(lo.x), abs(hi.x)) > 0.55:
            return 10
        if span.x > 1.6 and hi.z < 0.62:
            return 14
        if size > 1.25 and span.y > 0.1 and max(span.x, span.y) > 0.6 and span.z > 0.3 and hi.z > 1.25:
            # La hoja de atras del furgon lleva ventana: con menos queda un triangulo.
            return 32 if hi.z > 1.7 and span.x > 0.6 else 16
        return 0
    return share


# El nivel mas lejano, armado pieza por pieza: cuantos triangulos le tocan a cada una (minimo, maximo).
FAR_PARTS = {
    # Solo el tronco y la cruceta: el cable, a esa distancia, no llega a un punto.
    "pole": lambda lo, hi, _: 30 if hi.z - lo.z > 8 else 14 if hi.x - lo.x > 1.8 else 0,
    "car": far_vehicle(170, 110, 26),
    "van": far_vehicle(164, 100, 30),
}


def thin_parts(low, limit, shares):
    """El nivel mas lejano por piezas: con tan pocos triangulos, reducir todo junto se come la mitad."""
    copy = duplicate(low, "lejos")
    drop(copy, lambda lo, hi, mid: not shares(lo, hi, mid))
    weld(copy)
    before = set(bpy.data.objects)
    bpy.ops.mesh.separate(type="LOOSE")
    parts = [copy, *(o for o in bpy.data.objects if o not in before)]
    for o in parts:
        want = shares(*bounds(o), None)
        for _ in range(4):
            decimate(o, want)
    # Lo que se paso alguna pieza chica lo pagan las mas cargadas.
    for _ in range(12):
        over = sum(map(triangles, parts)) - limit
        if over <= 0:
            break
        big = max(parts, key=triangles)
        decimate(big, triangles(big) - min(over + 2, 24))
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = copy
    bpy.ops.object.join()
    if triangles(copy) > limit:
        raise RuntimeError(f"{NAME}: {triangles(copy)} triangulos en el nivel lejano y el tope es {limit}")
    return kit.shade(copy, 50)


def drop(obj, doomed):
    """Saca las piezas sueltas que `doomed(minimo, maximo, centro)` elija."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    seen, out = set(), []
    for start in bm.verts:
        if start in seen:
            continue
        island, queue = [start], [start]
        seen.add(start)
        while queue:
            for e in queue.pop().link_edges:
                for v in e.verts:
                    if v not in seen:
                        seen.add(v)
                        island.append(v)
                        queue.append(v)
        lo, hi = (Vector([pick(v.co[i] for v in island) for i in range(3)]) for pick in (min, max))
        if doomed(lo, hi, (lo + hi) / 2):
            out += island
    bmesh.ops.delete(bm, geom=out, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


# -- Piezas ------------------------------------------------------------------------------------------------------------

def made(bm, tag, angle=None):
    if not bm.loops.layers.uv:
        bm.loops.layers.uv.new("UVMap")
    mesh = bpy.data.meshes.new("parte")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material(tag))
    obj = bpy.data.objects.new("parte", mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.shade_smooth()
    if angle:
        obj.data.set_sharp_from_angle(angle=math.radians(angle))
    return obj


def skin(rings, tag, angle=None, closed=True):
    """Cuerpo cerrado por anillos de igual cantidad de puntos."""
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(rows[0])
    for a, b in zip(rows, rows[1:]):
        for i in range(n if closed else n - 1):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if closed:
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return made(bm, tag, angle)


def plate(rows, thick, tag, angle=30):
    """Chapa: una grilla de puntos con espesor hacia abajo de su normal."""
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(len(a) - 1):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    bm.normal_update()
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thick)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return made(bm, tag, angle)


def prism(points, axis, a, b, tag):
    """Contorno en los otros dos ejes, de `a` a `b` por `axis`."""
    others = [i for i in range(3) if i != axis]

    def at(p, k):
        v = [0, 0, 0]
        v[axis], v[others[0]], v[others[1]] = k, p[0], p[1]
        return v
    return skin([[at(p, a) for p in points], [at(p, b) for p in points]], tag)


def cut(obj, cutter):
    only(obj)
    mod = obj.modifiers.new("b", "BOOLEAN")
    mod.operation, mod.solver, mod.object = "DIFFERENCE", "EXACT", cutter
    mod.material_mode = "TRANSFER"
    bpy.ops.object.modifier_apply(modifier="b")
    bpy.data.objects.remove(cutter)
    return obj


def lerp(a, b, t):
    return a + (b - a) * t


def curve(points, x):
    """Interpola por tramos (x creciente)."""
    return float(np.interp(x, [p[0] for p in points], [p[1] for p in points]))


# -- Rocas -------------------------------------------------------------------------------------------------------------

# Gris medio, lineal, y cuanto queda del color del escaneo: los de las rocas chicas (`rocks.py`), para que sean del mismo lugar.
GREY, KEEP = 0.225, 0.14

ROCKS = {
    # Escaneo, giro (x, y, z), medida y centro de la base. Lo que baja de cero queda enterrado.
    "boulder": dict(size=(6.0, 6.0, 4.2), sink=0.7, parts=[
        ("namaqualand_boulder_04", (0, 0, 25), (5.6, 5.5, 4.9), (0.0, 0.1, -0.7)),
        ("namaqualand_boulder_03", (0, 0, 130), (3.4, 2.6, 2.2), (-1.35, -1.6, -0.7)),
        ("namaqualand_boulder_03", (0, 0, 20), (2.2, 2.6, 1.7), (1.9, 1.3, -0.7)),
    ]),
    "crag": dict(size=(5.2, 5.2, 8.0), sink=0.8, parts=[
        ("boulder_01", (0, 0, 90), (5.0, 4.2, 4.6), (0.0, 0.0, -0.8)),
        ("boulder_01", (0, 0, 275), (3.6, 3.4, 5.0), (0.35, 0.2, 1.4)),
        ("boulder_01", (0, 0, 70), (2.3, 2.1, 3.6), (0.1, 0.25, 4.4)),
        ("boulder_01", (0, 0, 180), (2.4, 2.6, 3.4), (-1.35, -0.9, -0.8)),
        ("boulder_01", (0, 0, 200), (3.0, 3.0, 4.4), (1.05, -1.0, -0.8)),
        ("namaqualand_boulder_03", (0, 0, 40), (2.4, 2.2, 1.9), (1.4, 1.35, -0.8)),
    ]),
    "slab": dict(size=(6.8, 6.8, 1.0), sink=0.6, flat=0.86, parts=[
        ("namaqualand_boulder_03", (0, 0, 10), (5.6, 6.6, 1.66), (0.45, 0.0, -0.6)),
        ("namaqualand_boulder_03", (0, 0, 115), (5.6, 5.4, 1.58), (-0.6, 0.5, -0.6)),
        ("namaqualand_boulder_03", (0, 0, 200), (4.6, 4.4, 1.50), (-0.75, -1.1, -0.6)),
        ("namaqualand_boulder_03", (0, 0, 290), (3.4, 3.2, 1.36), (1.6, -1.6, -0.6)),
    ]),
}


def raw_scan(source, turn, size, at):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, source, "2k", f"{source}.gltf"))
    fresh = [o for o in bpy.data.objects if o not in before]
    obj = next(o for o in fresh if o.type == "MESH")
    only(obj)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in fresh:
        if o != obj:
            bpy.data.objects.remove(o)
    fit(obj, size, rot("Z", turn[2]) @ rot("Y", turn[1]) @ rot("X", turn[0]))
    return place(obj, at)


def rock():
    spec = ROCKS[NAME]
    parts = [raw_scan(*p) for p in spec["parts"]]
    # A la medida del choque: lo que sobra se arrima, sin tocar lo enterrado.
    lo = Vector([min(bounds(o)[0][i] for o in parts) for i in range(3)])
    hi = Vector([max(bounds(o)[1][i] for o in parts) for i in range(3)])
    k = Vector((spec["size"][0] / (hi.x - lo.x), spec["size"][1] / (hi.y - lo.y), spec["size"][2] / hi.z))
    mid = (lo + hi) / 2
    for o in parts:
        for v in o.data.vertices:
            v.co = Vector(((v.co.x - mid.x) * k.x, (v.co.y - mid.y) * k.y, v.co.z * (k.z if v.co.z > 0 else 1)))
            if "flat" in spec and v.co.z > spec["flat"]:
                # Arriba se camina: el choque es un disco parejo.
                v.co.z = spec["flat"] + (v.co.z - spec["flat"]) * 0.35
        if "flat" in spec:
            place(o, scale=(1, 1, spec["size"][2] / (spec["flat"] + (spec["size"][2] - spec["flat"]) * 0.35)))
    only(parts[0])
    copies = [duplicate(o, "union") for o in parts]
    bpy.ops.object.select_all(action="DESELECT")
    for o in copies:
        o.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    bpy.ops.object.join()
    low = bpy.context.view_layer.objects.active
    # Los escaneos no tienen piso: se cierran bajo tierra para que la union sea maciza.
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    rims = [e for e in bm.edges if e.is_boundary]
    bmesh.ops.holes_fill(bm, edges=rims, sides=0)
    bm.to_mesh(low.data)
    bm.free()
    low.data.remesh_voxel_size = max(spec["size"]) / 130
    only(low)
    bpy.ops.object.voxel_remesh()
    drop(low, lambda a, b, c: (b - a).length < max(spec["size"]) * 0.3)
    bm = bmesh.new()
    bm.from_mesh(low.data)
    # Lo de abajo no lo ve nadie.
    floor = -spec["sink"] + 0.12
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < floor], context="FACES")
    bm.to_mesh(low.data)
    bm.free()
    decimate(low, LIMITS[0])
    low.data.shade_smooth()
    low.data.materials.clear()
    low.data.materials.append(material(NAME))
    low.data.polygons.foreach_set("material_index", [0] * len(low.data.polygons))
    for layer in [layer.name for layer in low.data.uv_layers]:
        low.data.uv_layers.remove(low.data.uv_layers[layer])
    island_uv(low, {}, None, 80)

    size = 2048
    reach = dict(use_selected_to_active=True, cage_extrusion=0.22, max_ray_distance=0.6)

    def from_scans(kind, pick=None, **more):
        made = []
        for o in parts:
            for mat in o.data.materials:
                nt = mat.node_tree
                out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
                old = out.inputs["Surface"].links[0].from_socket
                if pick:
                    em = nt.nodes.new("ShaderNodeEmission")
                    nt.links.new(pick(nt), em.inputs["Color"])
                    nt.links.new(em.outputs[0], out.inputs["Surface"])
                made.append((nt, old, out))
        bpy.ops.object.select_all(action="DESELECT")
        for o in parts:
            o.select_set(True)
        low.select_set(True)
        bpy.context.view_layer.objects.active = low
        data = bake(low, size, kind, **reach, **more)
        for nt, old, out in made:
            nt.links.new(old, out.inputs["Surface"])
        return data

    def map_of(*keys):
        return lambda nt: next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and any(k in n.image.name for k in keys)).outputs["Color"]
    cycles(4)
    seen = from_scans("EMIT", map_of("diff"))
    rgb, orm = seen[..., :3], from_scans("EMIT", map_of("arm", "rough"))[..., :3]
    normal = from_scans("NORMAL")[..., :3] * 2 - 1
    cycles(1)
    cover = bake(low, size, pick=lambda name, nt: (1.0, 1.0, 1.0))[..., 0] > 0.5
    p = (bake(low, size, pick=lambda name, nt: packed(nt, "Position"))[..., :3] - 0.5) * 40
    n = bake(low, size, pick=lambda name, nt: packed(nt, "Normal"))[..., :3] * 2 - 1
    for o in parts:
        bpy.data.objects.remove(o)
    cycles(24)
    bpy.context.scene.world.light_settings.distance = 2.0
    ao = bake(low, size, "AO")[..., 0]
    hit = cover & (seen[..., 3] > 0.5) & (rgb.mean(2) > 0.003)
    print("TRIS", NAME, "sin escaneo detras", round(1 - float(hit.sum()) / float(cover.sum()), 4))
    rgb, orm, normal = (bleed(a, hit, 24) for a in (rgb, orm, normal))
    q, m = p[cover].astype(np.float32), n[cover].astype(np.float32)
    color = rgb[cover]
    grey = color.mean(1, keepdims=True)
    # Cada escaneo trae su luz: se empareja por zonas grandes antes de llevarlo al gris.
    color = (color * KEEP + grey * (1 - KEEP)) * GREY / grey.mean()
    color = GREY * np.power(np.clip(color / GREY, 0.02, 6), 1.25)
    damp = grain_noise(q, 0.55, 3)[:, None]
    color *= 0.82 + 0.36 * damp
    # Liquen: costras claras donde da el sol, y la humedad que sube del suelo.
    crust = smooth(0.60, 0.70, grain_noise(q, 2.2, 5, 5)) * smooth(0.1, 0.6, m[:, 2] + 0.25)
    color = mix(color, color * 0.35 + np.array((0.30, 0.31, 0.25)) * 0.65, crust * 0.55)
    foot = smooth(0.9, -0.1, q[:, 2] + (damp[:, 0] - 0.5) * 0.9)
    color = color * (1 - 0.42 * foot[:, None]) * np.array((1.0, 1.0, 0.97))
    rgb[cover] = np.clip(color, 0.004, 0.8) * (0.38 + 0.62 * np.clip(ao[cover], 0, 1))[:, None]
    orm[..., 0] = np.clip(np.minimum(orm[..., 0], 1) * (0.25 + 0.75 * ao), 0, 1)
    orm[..., 1] = np.clip(orm[..., 1], 0.62, 1)
    orm[..., 2] = 0
    finish_maps(rgb, orm, normal, cover, size)
    levels(low)


# -- Acantilados -------------------------------------------------------------------------------------------------------

# Medida visible (ancho, fondo, alto) y cuanto baja de cero, siempre enterrado. El frente es +Y; lo de atras queda metido en la
# ladera. `ends`: cuanto se van para atras y para abajo las puntas, que GeoloJS corta a plano. `dip`: metros que baja cada capa por metro de ancho. `parts`: donde va cada piedra de un monton (x, y, giro, medida).
CLIFFS = {
    "cliff_blocks": dict(size=(8.4, 4.2, 4.8), sink=0.9, dip=0.04),
    "cliff_beds": dict(size=(7.6, 4.0, 5.2), sink=0.9, dip=0.03, ends=0.86),
    "cliff_slate": dict(size=(7.6, 4.0, 5.0), sink=0.9, dip=0.70, ends=0.86),
    "cliff_alcove": dict(size=(5.4, 4.6, 5.4), sink=0.9, dip=0.05),
    "cliff_pillar": dict(size=(3.8, 3.4, 7.2), sink=0.9, dip=0.03),
    "fallen_block": dict(size=(3.6, 2.7, 1.9), sink=0.55, dip=0.25),
    "rubble": dict(size=(5.4, 3.8, 1.25), sink=0.45, dip=0.1, parts=[
        (-1.55, 0.30, 20, (1.9, 1.5, 1.45)), (0.35, 0.75, 75, (1.6, 1.3, 1.0)), (1.75, -0.35, 130, (1.9, 1.5, 1.7)), (0.1, -0.95, 200, (2.2, 1.5, 1.25)),
        (-1.0, 1.45, 250, (0.9, 0.8, 0.7)), (1.35, 1.35, 310, (1.0, 0.7, 0.75)), (-2.2, -0.95, 160, (1.0, 0.9, 0.8)), (0.95, 0.35, 15, (0.8, 0.7, 1.05)),
    ]),
    "sea_arch": dict(size=(13.0, 5.2, 8.6), sink=2.4, dip=0.12),
}


def cliff_shape(part):
    bpy.ops.wm.ply_import(filepath=os.path.join(OUT, f"{NAME}.{part}.ply"))
    return bpy.context.object


def tuck_ends(obj, amount):
    """Las dos puntas doblan hacia la ladera y bajan, a los mordiscos: el corte plano queda enterrado."""
    lo, hi = bounds(obj)
    half, mid = (hi.x - lo.x) / 2, (hi.x + lo.x) / 2
    for v in obj.data.vertices:
        rough = noise.noise(Vector((v.co.x * 0.9, 3.0, v.co.z * 0.8))) * 0.16 + noise.noise(Vector((v.co.x * 2.6, 7.0, v.co.z * 2.1))) * 0.06
        k = float(smooth(0.42, 1.0, abs(v.co.x - mid) / half + rough * min(1.0, abs(v.co.x - mid) / half * 1.5))) * amount
        v.co.y = lo.y + (v.co.y - lo.y) * (1 - k)
        v.co.z = lo.z + (v.co.z - lo.z) * (1 - k * 0.42)
    obj.data.update()


def cliff():
    spec = CLIFFS[NAME]
    (wide, deep, high), sink = spec["size"], spec["sink"]
    total = (wide, deep, high + sink)
    if "parts" in spec:
        stones = []
        for i, (x, y, turn, size) in enumerate(spec["parts"]):
            stone = cliff_shape(i % 4)
            fit(stone, size, rot("Z", turn) @ rot("X", (i * 37) % 24 - 12) @ rot("Y", (i * 53) % 20 - 10))
            stones.append(place(stone, (x, y, -sink * 0.7)))
        raw = join_all()
        raw = fit(raw, total)
    else:
        # El frente de GeoloJS mira a -Y.
        raw = fit(cliff_shape(0), total, rot("Z", 180))
        if "ends" in spec:
            tuck_ends(raw, spec["ends"])
            raw = fit(raw, total)
    place(raw, (0, 0, -sink))
    raw = weld(raw)
    raw.data.materials.clear()
    raw.data.materials.append(material("raw"))
    low = duplicate(raw, "low")
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if max(v.co.z for v in f.verts) < -sink + 0.12], context="FACES")
    bm.to_mesh(low.data)
    bm.free()
    decimate(low, LIMITS[0])
    low.data.shade_smooth()
    low.data.set_sharp_from_angle(angle=math.radians(58))
    low.data.materials.clear()
    low.data.materials.append(material(NAME))
    island_uv(low, {}, None, 72)
    size = 2048
    cycles(4)
    # El relieve de la malla entera, sobre la liviana.
    bpy.ops.object.select_all(action="DESELECT")
    raw.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    normal = bake(low, size, "NORMAL", use_selected_to_active=True, cage_extrusion=0.12, max_ray_distance=0.35)
    hit = normal[..., 3] > 0.5
    normal = normal[..., :3] * 2 - 1
    normal[~hit] = (0, 0, 1)
    bpy.data.objects.remove(raw)
    cycles(1)
    cover = bake(low, size, pick=lambda name, nt: (1.0, 1.0, 1.0))[..., 0] > 0.5
    p = (bake(low, size, pick=lambda name, nt: packed(nt, "Position"))[..., :3] - 0.5) * 40
    n = bake(low, size, pick=lambda name, nt: packed(nt, "Normal"))[..., :3] * 2 - 1
    cycles(24)
    bpy.context.scene.world.light_settings.distance = 1.6
    ao = bake(low, size, "AO")[..., 0]
    q, m, dark = p[cover].astype(np.float32), n[cover].astype(np.float32), np.clip(ao[cover], 0, 1)
    m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-5)
    # La roca del terreno, proyectada en metros, dos veces: la mancha grande y el grano.
    broad, fine = luma(cast("marble_cliff_02", q, m, 4.6)), luma(cast("marble_cliff_02", q, m, 1.7, shift=0.31))
    grit = (broad / broad.mean()) * 0.55 + (fine / fine.mean()) * 0.45
    # Capas: a que altura de la pila esta cada punto. Unas claras y otras oscuras, con la junta entre dos hundida.
    warp = (grain_noise(q, 0.45, 41) - 0.5) * 0.7 + (grain_noise(q, 2.4, 42, 3) - 0.5) * 0.12
    level = q[:, 2] + q[:, 0] * spec["dip"] + warp
    layer = grain_noise(np.stack([level * 0, level * 0, level], 1), 1.9, 43, 3)
    thin = np.abs((level * 1.55 + grain_noise(q, 0.8, 44, 2) * 0.5) % 1 - 0.5)
    wall = smooth(0.95, 0.5, np.abs(m[:, 2]))
    seam = smooth(0.075, 0.0, thin) * smooth(0.40, 0.62, grain_noise(q, 0.7, 45, 3)) * wall
    # Grietas paradas: finas, a los saltos.
    along = q[:, 0] * np.abs(m[:, 1]) + q[:, 1] * np.abs(m[:, 0]) + (grain_noise(q, 1.1, 46, 3) - 0.5) * 0.9
    split = smooth(0.030, 0.0, np.abs((along * 0.62) % 1 - 0.5)) * smooth(0.45, 0.62, grain_noise(q, 0.9, 47, 3)) * wall
    crack = np.clip(np.maximum(seam * 0.8, split), 0, 1)
    tone = 0.182 * np.power(np.clip(grit, 0.25, 2.6), 1.15) * (0.80 + 0.42 * layer)
    color = tone[:, None] * np.array((1.02, 1.0, 0.965))
    # Hierro en alguna capa y chorreaduras oscuras donde baja el agua.
    rust = smooth(0.60, 0.78, grain_noise(np.stack([q[:, 0] * 0.3, q[:, 1] * 0.3, level * 1.2], 1), 1.0, 48, 3)) * wall
    color = mix(color, color * np.array((1.22, 0.98, 0.74)), rust * 0.45)
    drip = smooth(0.56, 0.78, grain_noise(q, np.array((2.1, 2.1, 0.22)), 49, 4)) * wall
    color = mix(color, color * 0.62, drip * 0.55)
    crust = smooth(0.60, 0.70, grain_noise(q, 2.2, 5, 5)) * smooth(0.1, 0.6, m[:, 2] + 0.25)
    color = mix(color, color * 0.4 + np.array((0.27, 0.28, 0.23)) * 0.6, crust * 0.45)
    foot = smooth(0.8, -0.1, q[:, 2])
    color = color * (1 - 0.35 * foot[:, None]) * (1 - 0.72 * crack[:, None]) * (0.34 + 0.66 * dark)[:, None]
    rgb, orm, h = np.zeros((size, size, 3), np.float32), np.zeros((size, size, 3), np.float32), np.zeros((size, size), np.float32)
    rgb[cover] = np.clip(color, 0.004, 0.8)
    orm[cover] = np.stack([dark * (1 - 0.6 * crack), np.clip(0.80 + 0.10 * (1 - grit), 0.62, 1), dark * 0], 1)
    h[cover] = 0.016 * (np.clip(grit, 0.3, 2.0) - 1) - 0.030 * crack + 0.02 * layer * wall
    du, dv = slope(h, p, cover)
    normal[..., 0] -= np.clip(du, -1.3, 1.3)
    normal[..., 1] -= np.clip(dv, -1.3, 1.3)
    finish_maps(rgb, orm, normal, cover, size)
    levels(low)


# -- Pinturas ----------------------------------------------------------------------------------------------------------

def luma(img):
    return img.mean(axis=-1)


def rust_color(p, n, size=1.1):
    a, b = cast("rust_coarse_01", p, n, size), cast("rusty_metal_04", p, n, 0.9, shift=0.3)
    ground = np.array((0.150, 0.062, 0.030))
    k = 0.55 + 0.45 * luma(a)[:, None] / 0.075
    spot = grain_noise(p, 5.0, 9)[:, None]
    base = ground * k * (0.55 + 0.8 * spot)
    orange = np.array((0.30, 0.115, 0.036)) * k
    return base * (1 - 0.45 * smooth(0.62, 0.8, grain_noise(p, 9.0, 4))[:, None]) + orange * 0.45 * smooth(0.6, 0.8, grain_noise(p, 9.0, 4))[:, None] + 0.10 * (b - b.mean(0)) * 0.6


def peel(size=1.0):
    """Donde el escaneo todavia tiene pintura: 1 = pintura, 0 = oxido."""
    if "peel" not in tiles:
        img = tile("rusty_metal_04")
        tiles["peel"] = smooth(0.30, 0.95, img[..., 2:3] / np.maximum(img[..., 0:1], 1e-3))
    return tiles["peel"]


def painted(p, n, ao, color, worn=0.35, edge=None, scale=1.0, mud=0.35, top=0.16):
    """Chapa pintada que se oxida: por las juntas, los bajos y donde junta agua. `edge`: 0..1 cerca de un borde."""
    keep = cast(peel(), p, n, 0.95 * scale)[:, 0]
    wide = grain_noise(p, 1.5 / scale, 2)
    fine = grain_noise(p, 14 / scale, 6, 3)
    low = smooth(mud + 0.12, mud * 0.35, p[:, 2])
    need = worn + 0.75 * (wide - 0.5) + 0.42 * low + top * smooth(0.55, 0.95, n[:, 2]) + 0.16 * (1 - ao)
    if edge is not None:
        need = need + 0.55 * edge
    level = (1 - keep) * 0.55 + fine * 0.45
    rust = smooth(-0.05, 0.05, need - 0.30 - (1 - level) * 0.62)
    # Chorreaduras: el oxido baja lavado por la lluvia.
    wall = 1 - np.abs(n[:, 2])
    run = smooth(0.52, 0.80, grain_noise(p, np.array((9, 9, 0.75)) / scale, 8, 3)) * wall * smooth(0.1, 0.5, need)
    chalk = grain_noise(p, 0.9 / scale, 12)[:, None]
    base = np.array(color) * (0.80 + 0.34 * chalk) * (0.90 + 0.10 * luma(cast("green_metal_rust", p, n, 1.4))[:, None] / 0.05)
    # Arriba el sol la dejo blancuzca; abajo, barro.
    base = mix(base, base * 0.72 + luma(base)[:, None] * 0.28 + 0.035, 0.75 * smooth(0.3, 0.95, n[:, 2]))
    base = mix(base, base * np.array((0.78, 0.55, 0.38)), 0.65 * run)
    dirt = np.clip(low * (0.35 + 0.65 * grain_noise(p, 6.0, 15)), 0, 1)
    base = mix(base, np.array((0.105, 0.083, 0.058)), 0.72 * dirt)
    # Borde de la cascara: una linea clara de fondo antes del oxido.
    rim = smooth(-0.16, -0.05, need - 0.30 - (1 - level) * 0.62) * (1 - rust)
    base = mix(base, base * np.array((0.66, 0.45, 0.32)), 0.75 * rim)
    metal = rust_color(p, n)
    out = mix(base, metal, rust)
    rough = 0.50 + 0.14 * chalk[:, 0] + 0.25 * dirt + rust * 0.34
    bump = -0.0007 * rust + 0.0010 * rust * (fine - 0.5)
    return out, rough, 0.05 * rust, bump


def leaves(p, n, color, rough, k=1.0):
    """Tierra, hojas y musgo que se juntan en lo chato."""
    pile = smooth(0.52, 0.66, grain_noise(p, 2.6, 21)) * smooth(0.75, 0.97, n[:, 2]) * k
    crumbs = grain_noise(p, 30, 22, 2)[:, None]
    soil = np.array((0.070, 0.062, 0.034)) * (0.5 + crumbs) + np.array((0.02, 0.035, 0.004)) * smooth(0.4, 0.7, grain_noise(p, 5, 23))[:, None]
    return mix(color, soil, pile * 0.85), rough + (0.95 - rough) * pile


def coat(color, rough, metal=0.0, wear=0.25, freq=5.0, dust=0.3):
    """Material liso con manchas y polvo arriba."""
    def apply(p, n, ao, *_):
        k = grain_noise(p, freq, 31)[:, None]
        c = np.array(color) * (1 - wear + 2 * wear * k)
        c = mix(c, np.array((0.12, 0.105, 0.08)), dust * smooth(0.2, 0.95, n[:, 2]) * (0.4 + 0.6 * k[:, 0]))
        return c, rough + 0.12 * (k[:, 0] - 0.5), metal, 0.0006 * k[:, 0]
    return apply


def bare_rust(p, n, ao, *_):
    k = grain_noise(p, 16, 33, 3)
    return rust_color(p, n) * (0.75 + 0.5 * k[:, None]), 0.88, 0.1, 0.0012 * k


def chrome(p, n, ao):
    """Cromado picado."""
    k = smooth(0.46, 0.62, grain_noise(p, 7.0, 35, 5) + 0.25 * (1 - ao))
    base = np.array((0.36, 0.36, 0.35)) * (0.8 + 0.4 * grain_noise(p, 20, 36, 2))[:, None]
    return mix(base, rust_color(p, n), k), 0.34 + 0.5 * k, 0.75 * (1 - k), -0.0006 * k


def timber(grain, tint=(1.0, 0.97, 0.92), bright=1.0, size=1.4, worn=0.0):
    """Madera a la intemperie, con la veta por el eje `grain`."""
    def apply(p, n, ao, *_):
        c = cast("rough_wood", p, n, size, grain)
        lum = luma(c)[:, None]
        c = (c * 0.35 + lum * 0.65) * np.array(tint) * bright * (0.75 + 0.5 * grain_noise(p, 1.7, 41)[:, None])
        damp = smooth(0.5, 0.0, p[:, 2])
        c = mix(c, c * np.array((0.55, 0.56, 0.48)), damp * 0.8)
        return c, 0.86, 0.0, 0.006 * lum[:, 0]
    return apply


def rubber(p, n, ao, *_):
    k = grain_noise(p, 12, 43, 3)
    c = np.array((0.026, 0.025, 0.024)) * (0.8 + 0.6 * k)[:, None]
    dust = smooth(0.35, 0.75, grain_noise(p, 3.0, 44) + 0.25 * smooth(0.25, -0.05, p[:, 2]))
    return mix(c, np.array((0.115, 0.098, 0.074)), dust * 0.62), 0.9, 0.0, 0.0012 * k


# -- Vehiculos ---------------------------------------------------------------------------------------------------------

class Shell:
    """Carroceria por medidas: `low` es el casco hasta la cintura (con capo y baul) y `cab` la cabina de los vidrios."""

    def __init__(self, ends, width, top, floor, belt, cab, tuck=0.03, corner=0.13, droop=0.6):
        self.ends, self.width, self.top, self.floor, self.belt, self.cab, self.tuck, self.corner, self.droop = ends, width, top, floor, belt, cab, tuck, corner, droop

    def half(self, y):
        """Media seccion (x, z), del medio de abajo al medio de arriba."""
        w, top, low, r = curve(self.width, y), curve(self.top, y), self.floor, 0.11
        d = min(y - self.ends[0], self.ends[1] - y)
        if d < r:
            e = r * (1 - math.sqrt(max(0.0, 1 - (1 - max(d, 0) / r) ** 2)))
            w, top, low = w - e, top - e * self.droop, low + e * 0.4
        c = min(self.belt, top - 0.09)
        return [(0, low), (w * 0.6, low), (w - 0.07, low), (w - self.tuck, low + 0.05), (w - 0.006, low + 0.17), (w, lerp(low, c, 0.62)),
                (w - 0.004, c - 0.012), (w - 0.020, c + 0.006), (w - 0.030, lerp(c, top, 0.6)), (w - 0.058, top - 0.016), (w - 0.115, top), (w * 0.5, top + 0.018), (0, top + 0.026)]

    def side(self, y, z):
        """Hasta donde llega el costado a esa altura."""
        pts = self.half(y)[3:10]
        if z > pts[-1][1]:
            return self.plan(z)[2]
        return curve([(p[1], p[0]) for p in pts], z)

    def roof(self, x, y):
        pts = self.half(y)[9:][::-1]
        return curve(pts, abs(x))

    def plan(self, z, inset=0.0):
        """Borde de adelante, de atras y medio ancho de la cabina a la altura `z`."""
        front, back, wide = (curve([(row[0], row[i]) for row in self.cab], z) for i in (1, 2, 3))
        return front - inset, back + inset, wide - inset

    def ring(self, z, inset=0.0, arc=5):
        """Contorno a la altura `z`: esquinas redondas de radio fijo y el frente apenas combado, como un parabrisas."""
        front, back, wide = self.plan(z, inset)
        r = min(self.corner, wide * 0.6, (front - back) * 0.3)
        out = []
        for cx, cy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for k in range(arc):
                a = math.radians(start + 90 * k / (arc - 1))
                out.append((cx * (wide - r) + r * math.cos(a), (front - r if cy > 0 else back + r) + r * math.sin(a)))
            # Puntos sueltos en cada lado, para que la curva no sea de cuatro planos.
            for k in (0.25, 0.5, 0.75):
                if start in (0, 180):
                    out.append((cx * lerp(wide - r, -(wide - r), k), front if cy > 0 else back))
                else:
                    out.append((cx * wide, lerp(front - r, back + r, k) if cy > 0 else lerp(back + r, front - r, k)))
        bow = 0.045
        return [(x, y + (bow * (1 - (x / wide) ** 2) - bow if y > 0 else bow * 0.5 - bow * 0.5 * (1 - (x / wide) ** 2)) * (1 if abs(y - (front + back) / 2) > (front - back) * 0.3 else 0), z) for x, y in out]

    def build(self, steps):
        y0, y1 = self.ends
        stops = sorted({*(y0 + e for e in (0, 0.008, 0.03, 0.065, 0.11)), *(y1 - e for e in (0, 0.008, 0.03, 0.065, 0.11)),
                        *(lerp(y0 + 0.11, y1 - 0.11, k / steps) for k in range(1, steps))})
        rings = []
        for y in stops:
            half = self.half(y)
            rings.append([(x, y, z) for x, z in half] + [(-x, y, z) for x, z in half[-2:0:-1]])
        low = skin(rings, "paint")
        cab = skin([self.ring(row[0]) for row in self.cab], "paint")
        return low, cab

    def hollow(self, inset, drop):
        """Lo de adentro de la cabina, para restar."""
        rows = [row[0] for row in self.cab]
        hi = rows[-1] - drop
        rows = [rows[0] - 0.1] + [z for z in rows if z < hi - 0.01] + [hi]
        return skin([self.ring(z, inset, 4) for z in rows], "lining")


def well(at, r, inner, outer, tag="well", sides=22):
    """Paso de rueda para restar, de `inner` a `outer` en x."""
    ring = [(at[0] + r * math.cos(k / sides * 2 * math.pi), at[1] + r * math.sin(k / sides * 2 * math.pi)) for k in range(sides)]
    return prism(ring, 0, inner, outer, tag)


def lip(shell, side, at, r, floor, reach=0.028):
    """Reborde del guardabarros."""
    rows = []
    for k in range(15):
        a = math.radians(lerp(-7, 187, k / 14))
        d = Vector((0, math.cos(a), math.sin(a)))
        c = Vector((0, at[0], at[1])) + d * r
        c.z = max(c.z, floor)
        x = shell.side(c.y, max(c.z, floor + 0.06))
        rows.append([Vector((side * (x + out), 0, 0)) + c + d * up for out, up in ((-0.05, -0.006), (reach * 0.5, -0.008), (reach, 0.004), (reach * 0.8, 0.022), (-0.004, 0.05))])
    if side < 0:
        rows = [row[::-1] for row in rows]
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(4):
            bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
    return made(bm, "paint")


def wheel(at, r, wide, side, squash=0.05, tyre=True, steer=0.0, sides=17):
    """Rueda con el eje en x; `squash`: cuanto se aplasto la goma contra el piso."""
    turn = rot("Z", steer) @ rot("Y", 90 * side)
    hub = r * 0.60
    out = []
    if tyre:
        h = wide / 2
        out.append(lathe([(hub, -h * 0.80), (hub * 1.10, -h), (r * 0.86, -h * 1.04), (r * 0.97, -h * 0.80), (r, -h * 0.4), (r, h * 0.4), (r * 0.97, h * 0.80),
                          (r * 0.86, h * 1.04), (hub * 1.10, h), (hub, h * 0.80)], "rubber", (0, 0, 0), None, sides, angle=50))
    out.append(lathe([(0, -wide * 0.30), (hub * 1.02, -wide * 0.38), (hub * 1.03, wide * 0.42), (hub * 0.93, wide * 0.40), (hub * 0.86, wide * 0.12), (hub * 0.52, wide * 0.20),
                      (hub * 0.40, wide * 0.36), (hub * 0.16, wide * 0.40), (0, wide * 0.40)], "rim", (0, 0, 0), None, sides, angle=30))
    for o in out:
        place(o, turn=turn)
        if tyre and squash:
            for v in o.data.vertices:
                over = -(r - squash) - v.co.z
                near = max(0.0, 1 - (v.co.z + r) / (r * 0.7))
                v.co.x *= 1 + 0.35 * near * (squash / 0.06)
                if over > 0:
                    v.co.z += over
        place(o, at)
    return out


def shards(outline, seed, depth=(0.03, 0.20), step=0.14, gaps=0.3):
    """Restos de vidrio agarrados al marco. `outline`: esquinas del hueco, en orden."""
    pts = [Vector(p) for p in outline]
    mid = sum(pts, Vector()) / len(pts)
    facing = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized() * 0.002
    bm = bmesh.new()
    pick = __import__("random").Random(seed)
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n = max(2, round((b - a).length / step))
        cuts = sorted([0.0, 1.0] + [(k + pick.uniform(-0.35, 0.35)) / n for k in range(1, n)])
        for s, t in zip(cuts, cuts[1:]):
            if pick.random() < gaps:
                continue
            p, q = a.lerp(b, s), a.lerp(b, t)
            into = (mid - (p + q) / 2)
            # Casi todos cortitos; cada tanto queda un pedazo grande.
            tip = p.lerp(q, pick.uniform(-0.1, 1.1)) + into.normalized() * min(into.length * 0.8, lerp(*depth, pick.random() ** 2.6))
            p, q = (v - into.normalized() * 0.012 for v in (p, q))
            for sign in (1, -1):
                tri = [bm.verts.new(v + facing * sign) for v in ((p, q, tip) if sign > 0 else (q, p, tip))]
                bm.faces.new(tri)
    return made(bm, "glass")


def bar(points, half, tag, angle=45):
    """Paragolpes o moldura: seccion chata que sigue un camino en x."""
    rings = []
    for p in points:
        d, h = half
        rings.append([Vector(p) + Vector((0, a * d, b * h)) for a, b in ((-1, -0.7), (-0.2, -1), (0.8, -0.8), (1, 0), (0.8, 0.8), (-0.2, 1), (-1, 0.7))])
    return skin(rings, tag, angle)


def bowl(at, r, lens=True, facing=1):
    """Faro redondo: aro, cuenco y, si no lo rompieron, el vidrio."""
    turn = rot("X", -90 * facing)
    lathe([(r * 0.94, -0.03), (r * 1.10, -0.01), (r * 1.16, 0.012), (r * 1.06, 0.022), (r * 0.98, 0.012), (r * 0.92, 0.004)], "chrome", at, turn, 14)
    if lens:
        lathe([(r * 1.0, 0.002), (r * 0.6, 0.020), (0, 0.028)], "lens", at, turn, 14, angle=70)
    else:
        lathe([(r * 1.0, 0.006), (r * 0.7, -0.035), (0, -0.06)], "bowl", at, turn, 14, angle=70)


def sheet(shell, y0, y1, z0, z1, side, out, tag="paint", ny=6, nz=6, thick=0.02):
    """Paño que copia el costado, corrido `out` hacia afuera."""
    rows = []
    for i in range(nz + 1):
        z = lerp(z0, z1, i / nz)
        rows.append([(side * (shell.side(lerp(y0, y1, k / ny), z) + out), lerp(y0, y1, k / ny), z) for k in range(ny + 1)])
    if side > 0:
        rows = [row[::-1] for row in rows]
    return plate(rows, thick, tag)


def near_lines(u, v, lines):
    """Distancia de cada punto (u, v) a unas quebradas."""
    best = np.full(u.shape, 9.0, np.float32)
    for line in lines:
        for (ax, ay), (bx, by) in zip(line, line[1:]):
            dx, dy = bx - ax, by - ay
            t = np.clip(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy), 0, 1)
            best = np.minimum(best, np.hypot(u - ax - t * dx, v - ay - t * dy))
    return best


def bodywork(color, sides, tops, dents, worn=0.30, mud=0.45, fronts=()):
    """Pintura de carroceria con las juntas de puertas y tapas, y los golpes, dibujados en metros."""
    def apply(p, n, ao):
        gap = np.full(len(p), 9.0, np.float32)
        wall, flat, face = np.abs(n[:, 0]) > 0.55, n[:, 2] > 0.55, np.abs(n[:, 1]) > 0.6
        for where, lines, u, v in ((wall & (p[:, 0] > 0), sides[0], 1, 2), (wall & (p[:, 0] < 0), sides[1], 1, 2), (flat, tops, 0, 1), (face & (p[:, 1] < 0), fronts, 0, 2)):
            if lines:
                gap[where] = near_lines(p[where, u], p[where, v], lines)
        dent = np.zeros(len(p), np.float32)
        for at, r, deep in dents:
            d = np.linalg.norm(p - np.array(at, np.float32), axis=1) / r
            dent -= deep * np.exp(-d * d * 2) * (1 + 0.5 * grain_noise(p, 7, 51))
        base = color(p) if callable(color) else np.asarray(color)
        near = smooth(0.075, 0.0, gap) + 0.5 * smooth(0.2, 0.6, -dent / 0.02)
        c, rough, metal, bump = painted(p, n, ao, base, worn, near, mud=mud)
        slit = smooth(0.0085, 0.003, gap)
        c, rough = leaves(p, n, c, rough, 0.8)
        c = mix(c, np.array((0.012, 0.010, 0.008)), slit)
        return c, rough + 0.2 * slit, metal, bump + dent - 0.004 * slit + 0.0016 * smooth(0.022, 0.010, gap) * (1 - slit)
    return apply


def cushion(p, n, ao):
    """Tapizado cuarteado, con la goma espuma a la vista."""
    k = grain_noise(p, 9, 61, 4)
    torn = smooth(0.66, 0.70, k + 0.12 * smooth(0.5, 1, n[:, 2]))
    seam = np.abs(np.mod(p[:, 0] * 11, 1) - 0.5) * 2
    c = np.array((0.150, 0.085, 0.052)) * (0.6 + 0.8 * grain_noise(p, 3, 62))[:, None]
    return mix(c, np.array((0.30, 0.22, 0.11)) * (0.6 + 0.6 * k[:, None]), torn), 0.7 + 0.2 * torn, 0, 0.004 * smooth(0, 0.4, seam) - 0.004 * torn


def machine(p, n, ao, *_):
    k = grain_noise(p, 11, 63, 4)
    grease = np.array((0.068, 0.060, 0.052)) * (0.6 + 0.9 * k)[:, None]
    return mix(grease, rust_color(p, n), smooth(0.52, 0.66, k)), 0.75, 0.15, 0.002 * k


def pane(p, n, ao, *_):
    """Vidrio opaco de mugre: verdoso, liso y con barro seco en los bordes."""
    k = grain_noise(p, 8, 64, 4)
    c = mix(np.array((0.075, 0.098, 0.092)), np.array((0.21, 0.20, 0.165)), smooth(0.42, 0.75, k))
    return c, 0.12 + 0.6 * smooth(0.4, 0.75, k), 0.0, 0


def rims(p, n, ao):
    k = smooth(0.42, 0.60, grain_noise(p, 9, 65, 4))
    return mix(np.array((0.20, 0.20, 0.19)) * (0.7 + 0.5 * grain_noise(p, 20, 66))[:, None], rust_color(p, n), k), 0.55 + 0.35 * k, 0.35 * (1 - k), 0.0008 * k


CAR_COATS = {
    "rubber": rubber, "rim": rims, "chrome": chrome, "glass": pane, "seat": cushion, "engine": machine, "rust": bare_rust,
    "well": coat((0.085, 0.064, 0.048), 0.92, 0, 0.5, 6, 0.1),
    "inner": coat((0.150, 0.112, 0.082), 0.85, 0, 0.4, 5, 0.5),
    "lining": coat((0.215, 0.185, 0.145), 0.9, 0, 0.35, 4, 0.2),
    "seal": coat((0.030, 0.028, 0.026), 0.8, 0, 0.3, 9, 0.35),
    "dark": coat((0.022, 0.020, 0.018), 0.85, 0, 0.4, 9, 0.2),
    "trim": coat((0.035, 0.032, 0.030), 0.62, 0, 0.35, 8, 0.45),
    "bowl": coat((0.19, 0.16, 0.12), 0.45, 0.4, 0.5, 18, 0.1),
    "lens": coat((0.34, 0.35, 0.33), 0.16, 0, 0.3, 14, 0.1),
    "red": coat((0.21, 0.018, 0.012), 0.30, 0, 0.35, 12, 0.3),
    "amber": coat((0.40, 0.135, 0.016), 0.30, 0, 0.3, 12, 0.3),
    "wood": timber(1, (1.0, 0.95, 0.86), 1.5), "tank": coat((0.30, 0.30, 0.27), 0.6, 0, 0.3, 10, 0.4),
}
CAR_WEIGHTS = {"well": 0.30, "inner": 0.42, "lining": 0.38, "seal": 0.45, "rubber": 0.62, "rim": 0.80, "engine": 0.55, "seat": 0.55, "dark": 0.4, "glass": 0.5, "wood": 0.5, "rust": 0.6}


def seat(x, y, z, wide):
    box((wide, 0.50, 0.17), (x, y, z), "seat", rot("X", 4), 0.045)
    box((wide, 0.13, 0.52), (x, y - 0.27, z + 0.28), "seat", rot("X", 14), 0.045)


def steering(at, r=0.19, tilt=28):
    turn = rot("X", 90 - tilt)
    ring = [Vector(at) + turn @ Vector((r * math.cos(k / 14 * 2 * math.pi), r * math.sin(k / 14 * 2 * math.pi), 0)) for k in range(15)]
    tube(ring, 0.011, "trim", 5, cap=False)
    for a in (20, 160, 270):
        d = turn @ Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0)) * r
        cyl(Vector(at), Vector(at) + d, 0.009, "trim", sides=4)
    cyl(Vector(at), Vector(at) + turn @ Vector((0, 0, -0.34)), 0.022, "trim", sides=6)


def hull_of(shell, steps, cutters, openings):
    """Casco y cabina con sus huecos restados, sin que se note en la luz."""
    low, cab = shell.build(steps)
    plain = [duplicate(low, "entero"), duplicate(cab, "entera")]
    for c in cutters:
        cut(low, c)
    cut(cab, shell.hollow(0.045, 0.035))
    for c in openings:
        cut(cab, c)
    for obj, source in zip((low, cab), plain):
        obj.data.shade_smooth()
        obj.data.set_sharp_from_angle(angle=math.radians(35))
        painted_slots = {i for i, m in enumerate(obj.data.materials) if m.name == "paint"}
        borrow_normals(obj, source, lambda f: f.material_index in painted_slots)
        bpy.data.objects.remove(source)
    return low, cab


def settle(turn, keep):
    """La carroceria se inclina hacia la rueda que falta; lo de `keep` ya esta en el suelo."""
    for o in bpy.data.objects:
        if o.type == "MESH" and o not in keep:
            normals = corner_normals(o.data) if o.data.has_custom_normals else None
            o.data.transform(turn.to_4x4())
            if normals is not None:
                o.data.normals_split_custom_set((normals @ np.array(turn.transposed())).tolist())


def car():
    """Sedan de los setenta: tres cuerpos, capo abierto, una rueda menos."""
    axles, hub, arch = (1.28, -1.27), 0.245, 0.365
    shell = Shell(
        ends=(-2.02, 2.02), floor=0.165, belt=0.745,
        width=[(-2.02, 0.800), (-1.7, 0.842), (-1.2, 0.868), (-0.5, 0.882), (0.5, 0.882), (1.2, 0.868), (1.7, 0.842), (2.02, 0.795)],
        top=[(-2.02, 0.800), (-1.92, 0.838), (-1.4, 0.880), (-0.9, 0.902), (0.6, 0.905), (0.85, 0.895), (1.5, 0.850), (1.88, 0.808), (2.02, 0.765)],
        # Alto, borde de adelante, de atras y medio ancho.
        cab=[(0.84, 0.77, -1.45, 0.802), (0.94, 0.655, -1.35, 0.792), (1.08, 0.485, -1.20, 0.755), (1.22, 0.320, -1.04, 0.708), (1.335, 0.190, -0.905, 0.664),
             (1.375, 0.130, -0.850, 0.640), (1.408, 0.050, -0.780, 0.600), (1.430, -0.050, -0.690, 0.535), (1.445, -0.18, -0.57, 0.42), (1.450, -0.30, -0.45, 0.24)])
    a, c = (lambda z: curve([(r[0], r[1]) for r in shell.cab], z)), (lambda z: curve([(r[0], r[2]) for r in shell.cab], z))
    wells = [well((y, hub), arch, s * 0.62, s * 1.0) for y in axles for s in (1, -1)]
    cuts = wells + [
        prism([(-0.735, 0.285), (0.735, 0.285), (0.735, 1.1), (-0.735, 1.1)], 1, -0.89, 0.66, "inner"),
        prism([(-0.735, 0.60), (0.735, 0.60), (0.735, 1.1), (-0.735, 1.1)], 1, -1.32, -0.88, "inner"),
        prism([(-0.60, 0.26), (0.60, 0.26), (0.60, 1.1), (-0.60, 1.1)], 1, 0.84, 1.88, "well"),
        prism([(-0.735, 0.515), (0.735, 0.515), (0.735, 0.715), (-0.735, 0.715)], 1, 1.965, 2.2, "dark"),
    ]
    front_window = [(a(0.945) - 0.13, 0.945), (a(1.325) - 0.12, 1.325), (-0.265, 1.325), (-0.265, 0.945)]
    rear_window = [(-0.335, 0.945), (-0.335, 1.325), (c(1.325) + 0.115, 1.325), (c(0.945) + 0.17, 0.945)]
    shield = [(-0.655, 0.955), (0.655, 0.955), (0.545, 1.330), (-0.545, 1.330)]
    back = [(-0.625, 0.985), (0.625, 0.985), (0.520, 1.320), (-0.520, 1.320)]
    openings = [prism(front_window, 0, -1.2, 1.2, "seal"), prism(rear_window, 0, -1.2, 1.2, "seal"),
                prism(shield, 1, -0.1, 1.2, "seal"), prism(back, 1, -0.65, -1.9, "seal")]
    hull_of(shell, 22, cuts, openings)
    for y in axles:
        for s in (1, -1):
            lip(shell, s, (y, hub), arch, 0.165)
    # Vidrios: el parabrisas y la luneta quedaron en dientes; de los costados, uno y medio.
    depth = lambda z, f, k: f(z) - k
    shards([(x, depth(z, a, 0.022), z) for x, z in shield], 3, (0.03, 0.30), 0.15, 0.3)
    shards([(x, depth(z, c, -0.022), z) for x, z in back][::-1], 5, (0.03, 0.24), 0.14, 0.3)
    for s, outline, seed in ((1, front_window, 7), (-1, rear_window, 8), (1, rear_window, 9)):
        shards([(s * (shell.plan(z)[2] - 0.022), y, z) for y, z in outline], seed, (0.02, 0.20), 0.13, 0.35)
    # Capo levantado, con la bisagra atras.
    hinge = Vector((0, 0.80, shell.roof(0, 0.80)))
    rows = [[Vector((x, y, shell.roof(x, y) + 0.004)) for x in (-0.665, -0.60, -0.40, -0.16, 0, 0.16, 0.40, 0.60, 0.665)] for y in (0.81, 0.9, 1.1, 1.3, 1.5, 1.7, 1.85, 1.92)]
    hood = plate(rows, 0.022, "paint")
    lo = rot("X", 24.5) @ rot("Y", 1.5)
    place(hood, hinge - lo @ hinge, lo)
    cyl((0.56, 1.62, 0.80), (0.55, 1.45, 1.17), 0.006, "rust", sides=4)
    # Motor.
    box((0.34, 0.56, 0.30), (0.02, 1.27, 0.50), "engine", None, 0.02)
    box((0.20, 0.50, 0.09), (0.02, 1.27, 0.69), "engine", None, 0.025)
    cyl((0.10, 1.33, 0.74), (0.10, 1.33, 0.82), 0.135, "engine", sides=14, bevel=0.01)
    box((0.64, 0.05, 0.34), (0, 1.82, 0.62), "engine", None, 0.008)
    box((0.17, 0.24, 0.18), (0.44, 1.60, 0.62), "trim", None, 0.01)
    box((0.13, 0.16, 0.17), (-0.46, 1.62, 0.66), "tank", None, 0.03)
    tube(smooth_path([(0.12, 1.55, 0.64), (0.14, 1.66, 0.74), (0.18, 1.80, 0.76)], 3), 0.022, "trim", 6)
    tube(smooth_path([(-0.30, 0.90, 0.80), (-0.22, 1.05, 0.70), (-0.12, 1.14, 0.62)], 3), 0.015, "trim", 5)
    # Adentro.
    box((1.38, 0.24, 0.20), (0, 0.55, 0.80), "trim", rot("X", -12), 0.035)
    steering((0.36, 0.33, 0.90))
    for x in (-0.36, 0.36):
        seat(x, -0.02, 0.44, 0.50)
    seat(0, -0.74, 0.44, 1.30)
    # Trompa.
    for x, whole in ((-0.62, True), (-0.44, False), (0.44, True), (0.62, False)):
        bowl((x, 1.985, 0.615), 0.074, whole)
    for z in (0.545, 0.580, 0.615, 0.650, 0.685):
        box((0.64, 0.016, 0.011), (0, 1.990, z), "chrome")
    box((0.022, 0.02, 0.19), (0, 1.994, 0.615), "chrome")
    for k, y, z, drop_side in ((1, 2.085, 0.385, 0.035), (-1, -2.085, 0.405, 0.0)):
        bar([(x, y - k * 0.13 * abs(x / 0.87) ** 5, z - drop_side * (x / 0.87)) for x in (-0.87, -0.80, -0.68, -0.45, -0.15, 0.15, 0.45, 0.68, 0.80, 0.87)], (0.040, 0.062), "chrome")
        for s in (-1, 1):
            bar([(s * 0.84 + 0.0, y - k * 0.12, z), (s * 0.84 + 0.02 * s, y - k * 0.40, z + 0.01)], (0.02, 0.055), "chrome")
            box((0.05, 0.05, 0.16), (s * 0.40, y + k * 0.03, z - drop_side * s * 0.46), "trim", None, 0.012)
    for s in (-1, 1):
        box((0.16, 0.03, 0.055), (s * 0.62, 2.005, 0.462), "amber", None, 0.008)
        # Cola.
        box((0.24, 0.035, 0.115), (s * 0.60, -2.012, 0.660), "red" if s > 0 else "dark", None, 0.010)
        box((0.09, 0.034, 0.115), (s * 0.43, -2.012, 0.660), "amber", None, 0.010)
        sheet(shell, -0.86, 0.90, 0.500, 0.532, s, 0.010, "trim", 8, 1, 0.02)
        for y in (-0.20, -0.96):
            box((0.018, 0.13, 0.020), (s * (shell.side(y, 0.70) + 0.012), y, 0.700), "chrome", None, 0.005)
    box((0.62, 0.012, 0.055), (0, -2.024, 0.745), "chrome", None, 0.004)
    cyl((0.45, -1.7, 0.17), (0.46, -2.12, 0.155), 0.022, "rust", sides=7)
    # Espejo descolgado y antena doblada.
    box((0.03, 0.05, 0.03), (0.86, 0.47, 0.925), "chrome", None, 0.006)
    box((0.035, 0.022, 0.095), (0.885, 0.445, 0.885), "chrome", rot("X", 20) @ rot("Y", 25), 0.006)
    tube([(-0.77, 0.92, 0.88), (-0.775, 0.90, 1.12), (-0.80, 0.82, 1.27), (-0.83, 0.66, 1.33)], 0.004, "trim", 3)
    # Ruedas: la delantera derecha no esta; el tambor quedo sobre una piedra.
    keep = []
    keep += wheel((-0.755, axles[0], hub), 0.312, 0.185, -1, 0.062, steer=14)
    keep += wheel((0.765, axles[1], hub), 0.312, 0.185, 1, 0.062)
    keep += wheel((-0.765, axles[1], hub), 0.312, 0.185, -1, 0.040)
    lathe([(0, -0.03), (0.13, -0.03), (0.135, 0.05), (0.05, 0.055), (0.045, 0.10), (0, 0.10)], "rust", (0.72, axles[0], hub - 0.01), rot("Y", 90), 14)
    keep.append(box((0.30, 0.34, 0.22), (0.70, axles[0], 0.02), "stone", rot("Z", 24) @ rot("X", 5), 0.04, jitter=0.03))
    settle(rot("Y", 1.1) @ rot("X", -0.5), keep)
    door = [[(0.60, 0.232), (0.60, 0.70), (0.655, 0.93)], [(-0.300, 0.232), (-0.300, 0.93)], [(-1.09, 0.93), (-1.07, 0.70), (-0.955, 0.54), (-0.83, 0.40), (-0.80, 0.232)], [(-0.80, 0.232), (0.60, 0.232)]]
    flap = [[(-1.62 + 0.065 * math.cos(k), 0.665 + 0.065 * math.sin(k)) for k in np.linspace(0, 2 * math.pi, 13)]]
    trunk = [[(-0.62, -1.50), (0.62, -1.50)], [(-0.62, -1.50), (-0.62, -2.1)], [(0.62, -1.50), (0.62, -2.1)], [(-0.68, 1.98), (0.68, 1.98)]]
    coats = {**CAR_COATS, "stone": coat((0.13, 0.125, 0.115), 0.95, 0, 0.4, 7, 0.1), "paint": bodywork(
        (0.46, 0.345, 0.150), (door + flap, door), trunk,
        [((0.88, 0.25, 0.45), 0.34, 0.030), ((0.86, -1.75, 0.55), 0.26, 0.035), ((-0.88, -0.55, 0.50), 0.30, 0.026), ((0.2, -0.25, 1.45), 0.35, 0.030), ((-0.5, -1.75, 0.87), 0.28, 0.022), ((-0.84, 1.75, 0.55), 0.22, 0.030)],
        fronts=[[(-0.62, 0.9), (-0.62, 0.58), (0.62, 0.58), (0.62, 0.9)]])}
    return coats, CAR_WEIGHTS


def van():
    """Furgon de reparto: puerta corrediza abierta, una hoja de atras arrancada y la carga revuelta."""
    axles, hub, arch = (1.55, -1.45), 0.265, 0.395
    shell = Shell(
        ends=(-2.50, 2.50), floor=0.27, belt=0.96, tuck=0.035, corner=0.11, droop=0.1,
        width=[(-2.5, 0.955), (-2.2, 0.975), (1.4, 0.975), (2.0, 0.955), (2.3, 0.925), (2.5, 0.880)],
        top=[(-2.5, 1.12), (1.80, 1.12), (2.0, 1.105), (2.25, 1.055), (2.42, 0.995), (2.5, 0.935)],
        cab=[(1.06, 2.06, -2.500, 0.972), (1.20, 1.955, -2.498, 0.962), (1.40, 1.830, -2.492, 0.945), (1.60, 1.705, -2.485, 0.925), (1.80, 1.580, -2.476, 0.900), (1.90, 1.505, -2.462, 0.880),
             (1.975, 1.415, -2.430, 0.840), (2.03, 1.30, -2.370, 0.775), (2.07, 1.13, -2.26, 0.66), (2.092, 0.90, -2.08, 0.46), (2.10, 0.6, -1.8, 0.22)])
    a = lambda z: curve([(r[0], r[1]) for r in shell.cab], z)
    slide = [(0.52, 0.40), (0.52, 1.80), (-0.62, 1.80), (-0.62, 0.40)]
    tail = [(-0.80, 0.42), (0.80, 0.42), (0.76, 1.82), (-0.76, 1.82)]
    cuts = [well((y, hub), arch, s * 0.62, s * 1.1) for y in axles for s in (1, -1)] + [
        prism([(-0.90, 0.40), (0.90, 0.40), (0.90, 1.4), (-0.90, 1.4)], 1, -2.43, 1.80, "inner"),
        prism(slide, 0, 0.5, 1.2, "seal"), prism(tail, 1, -2.2, -2.8, "seal"),
        prism([(-0.80, 0.60), (0.80, 0.60), (0.80, 0.835), (-0.80, 0.835)], 1, 2.445, 2.7, "dark"),
    ]
    window = [(a(1.18) - 0.17, 1.18), (a(1.74) - 0.15, 1.74), (0.72, 1.74), (0.72, 1.18)]
    shield = [(-0.80, 1.205), (0.80, 1.205), (0.735, 1.765), (-0.735, 1.765)]
    openings = [prism(window, 0, -1.2, 1.2, "seal"), prism(shield, 1, 1.35, 2.4, "seal"), prism(slide, 0, 0.5, 1.2, "seal"), prism(tail, 1, -2.2, -2.8, "seal")]
    hull_of(shell, 24, cuts, openings)
    for y in axles:
        for s in (1, -1):
            lip(shell, s, (y, hub), arch, 0.27)
            # Caja de rueda, por dentro.
            arc = [(math.cos(k), math.sin(k)) for k in np.linspace(0.15, math.pi - 0.15, 9)]
            ring = [(y + (arch + 0.03) * u, hub + (arch + 0.03) * v) for u, v in arc] + [(y + (arch + 0.008) * u, hub + (arch + 0.008) * v) for u, v in arc[::-1]]
            prism(ring, 0, s * 0.60, s * 0.93, "inner")
            prism([(y + (arch + 0.03) * u, hub + (arch + 0.03) * v) for u, v in arc], 0, s * 0.585, s * 0.61, "inner")
    shards([(x, a(z) - 0.022, z) for x, z in shield], 13, (0.03, 0.42), 0.17, 0.35)
    for s, seed in ((1, 14), (-1, 15)):
        shards([(s * (shell.plan(z)[2] - 0.022), y, z) for y, z in window], seed, (0.03, 0.28), 0.15, 0.35)
    # Corrediza corrida hacia atras, con su riel.
    sheet(shell, -1.80, -0.66, 0.40, 1.80, 1, 0.050, "paint", 8, 10, 0.035)
    sheet(shell, -1.95, 0.52, 0.985, 1.020, 1, 0.018, "trim", 6, 1, 0.02)
    box((0.03, 0.05, 0.14), (1.035, -0.76, 1.03), "chrome", None, 0.008)
    # Hoja izquierda de atras, con su ventanita rota; la otra no esta.
    leaf = plate([[(x, -2.505 + 0.012 * (z - 1), z) for x in (-0.79, -0.6, -0.4, -0.2, -0.012)] for z in (0.42, 0.7, 0.98, 1.2, 1.5, 1.80)][::-1], 0.03, "paint")
    cut(leaf, prism([(-0.66, 1.26), (-0.14, 1.26), (-0.14, 1.64), (-0.66, 1.64)], 1, -2.3, -2.7, "seal"))
    leaf.data.set_sharp_from_angle(angle=math.radians(35))
    shards([(x, -2.49, z) for x, z in ((-0.66, 1.26), (-0.66, 1.64), (-0.14, 1.64), (-0.14, 1.26))], 17, (0.03, 0.2), 0.14, 0.3)
    turn = rot("Z", 9)
    at = Vector((-0.80, -2.50, 0))
    for o in [o for o in bpy.data.objects if o.type == "MESH"][-2:]:
        place(o, at - turn @ at, turn)
    # Cabina.
    box((1.70, 0.30, 0.24), (0, 1.66, 1.04), "trim", rot("X", -10), 0.04)
    steering((0.45, 1.38, 1.16), 0.22, 50)
    for x in (-0.45, 0.45):
        seat(x, 0.98, 0.68, 0.56)
        box((0.5, 0.44, 0.24), (x, 0.98, 0.50), "inner", None, 0.01)
    box((1.78, 0.03, 0.92), (0, 0.60, 0.88), "lining", None, 0.006)
    # Carga: cajones, una estanteria y una goma.
    for size, spot, yaw, tilt in (((0.62, 0.48, 0.42), (-0.48, -0.35, 0.61), 12, 0), ((0.50, 0.42, 0.34), (-0.42, -0.42, 0.99), -16, 0), ((0.60, 0.44, 0.40), (-0.10, -2.02, 0.64), 34, 11)):
        for o in crate(size):
            place(o, spot, rot("Z", yaw) @ rot("X", tilt))
    for y in (-0.9, -1.9):
        box((0.035, 0.035, 1.40), (-0.55, y, 1.10), "rust")
    for z in (0.92, 1.30, 1.66):
        box((0.34, 1.06, 0.022), (-0.71, -1.4, z), "rust", rot("Y", 2 if z < 1.5 else -4))
    for spot, r in (((-0.70, -1.15, 1.40), 0.085), ((-0.72, -1.62, 1.40), 0.085), ((-0.70, -1.40, 1.02), 0.09)):
        cyl(Vector(spot) - Z * 0.10, Vector(spot) + Z * 0.10, r, "tank" if r < 0.09 else "engine", sides=10, bevel=0.006)
    # Trompa.
    for x, whole in ((-0.66, True), (0.66, False)):
        bowl((x, 2.470, 0.718), 0.098, whole)
    for z in (0.635, 0.677, 0.719, 0.761, 0.803):
        box((0.96, 0.018, 0.016), (0, 2.476, z), "chrome")
    for k, y, z, sag in ((1, 2.555, 0.44, 0.05), (-1, -2.555, 0.38, 0.0)):
        bar([(x, y - k * 0.16 * abs(x / 0.97) ** 5, z + sag * (x / 0.97)) for x in (-0.97, -0.90, -0.76, -0.5, -0.17, 0.17, 0.5, 0.76, 0.90, 0.97)], (0.042, 0.072), "chrome" if k > 0 else "rust")
    for s in (-1, 1):
        box((0.10, 0.04, 0.07), (s * 0.82, 2.455, 0.885), "amber", None, 0.012)
        box((0.10, 0.035, 0.26), (s * 0.875, -2.505, 0.80), "red" if s < 0 else "dark", None, 0.012)
        sheet(shell, -1.02, 1.12, 0.60, 0.64, s, 0.010, "trim", 6, 1, 0.02) if s < 0 else None
        box((0.02, 0.16, 0.026), (s * (shell.side(0.80, 0.97) + 0.014), 0.80, 0.985), "chrome", None, 0.006)
        # Espejos de brazo.
        tube([(s * 0.945, 1.62, 1.16), (s * 0.985, 1.70, 1.22), (s * 0.99, 1.70, 1.44)], 0.008, "trim", 4)
        box((0.030, 0.11, 0.19), (s * 0.992, 1.68, 1.36), "trim", rot("Z", s * 78) if s > 0 else rot("Z", -80) @ rot("X", 24), 0.010)
    # Limpiaparabrisas, cada uno por su lado.
    for x, lean in ((-0.45, 14), (0.30, 52)):
        foot = Vector((x, a(1.18) + 0.015, 1.18))
        d = Vector((math.sin(math.radians(lean)), 0, math.cos(math.radians(lean)))) * 0.42
        cyl(foot, foot + d + Vector((0, a(1.18 + d.z) - a(1.18), 0)), 0.007, "trim", sides=4)
    keep = []
    keep += wheel((-0.835, axles[0], hub), 0.345, 0.205, -1, 0.080, steer=-10)
    keep += wheel((0.835, axles[0], hub), 0.345, 0.205, 1, 0.080, steer=-10)
    keep += wheel((0.835, axles[1], hub), 0.345, 0.205, 1, 0.050)
    lathe([(0, -0.03), (0.15, -0.03), (0.155, 0.06), (0.06, 0.065), (0.05, 0.12), (0, 0.12)], "rust", (-0.79, axles[1], hub - 0.01), rot("Y", -90), 14)
    keep += [box((0.34, 0.24, 0.11), (-0.80, axles[1], z), "wood", rot("Z", yaw), 0.012, jitter=0.008) for z, yaw in ((-0.02, 10), (0.085, -14))]
    settle(rot("Y", -1.2) @ rot("X", -0.6), keep)
    cab_door = [[(1.12, 0.36), (1.22, 0.62), (1.62, 0.74), (1.74, 1.12), (1.40, 1.80)], [(0.635, 0.36), (0.635, 1.82)], [(0.635, 0.36), (1.12, 0.36)], [(0.635, 1.82), (1.40, 1.82)]]
    ribs = [[(-0.10, 1.20), (-0.10, 1.80)], [(-1.0, 1.20), (-1.0, 1.80)], [(-1.9, 1.20), (-1.9, 1.80)]]
    hood = [[(-0.72, 2.02), (0.72, 2.02)], [(-0.72, 2.02), (-0.66, 2.46)], [(0.72, 2.02), (0.66, 2.46)]]

    def color(p):
        teal, white = np.array((0.075, 0.205, 0.215)), np.array((0.47, 0.455, 0.395))
        c = mix(teal, white, smooth(0.954, 0.960, p[:, 2]))
        # Franja fina del reparto, sin nombre: lo que habia escrito lo comio el sol.
        return mix(c, np.array((0.36, 0.10, 0.045)), smooth(0.006, 0.0, np.abs(p[:, 2] - 1.035) - 0.020) * 0.9)
    return {**CAR_COATS, "paint": bodywork(
        color, (cab_door, cab_door + ribs), hood,
        [((-0.97, -0.7, 0.62), 0.42, 0.036), ((-0.95, 0.1, 1.5), 0.40, 0.030), ((0.95, -2.2, 0.75), 0.30, 0.034), ((0.3, 2.3, 1.05), 0.30, 0.030), ((0.2, -0.6, 2.10), 0.6, 0.030), ((1.02, -1.2, 0.8), 0.30, 0.030)],
        worn=0.27, mud=0.60)}, CAR_WEIGHTS


def crate(size, rows=2, tag="wood"):
    """Cajon de tablas, alrededor del origen."""
    x, y, z = size
    out = [box((x - 0.03, y - 0.03, z - 0.03), (0, 0, 0), "dark")]
    for k in range(rows):
        for s in (-1, 1):
            zz = (k - (rows - 1) / 2) * z / rows
            out.append(box((x, 0.018, z / rows * 0.92), (0, s * y / 2, zz), tag, rot("Y", rng.uniform(-1.5, 1.5))))
            out.append(box((0.018, y, z / rows * 0.92), (s * x / 2, 0, zz), tag, rot("X", rng.uniform(-1.5, 1.5))))
    for k in range(3):
        out.append(box((x, y * 0.31, 0.018), (0, (k - 1) * y * 0.335, z / 2), tag, rot("X", rng.uniform(-2, 2))))
    return out


def soil(p, n, ao):
    """Tierra revuelta con pasto seco y cascaras de oxido."""
    k = grain_noise(p, 14, 91, 5)
    c = np.array((0.078, 0.062, 0.042)) * (0.5 + 1.0 * k)[:, None]
    grass = smooth(0.50, 0.72, grain_noise(p, 4.5, 92, 5))
    c = mix(c, np.array((0.082, 0.077, 0.040)) * (0.4 + 1.2 * grain_noise(p, 40, 94, 2))[:, None], grass * 0.75)
    return mix(c, np.array((0.120, 0.060, 0.032)), 0.6 * smooth(0.78, 0.84, grain_noise(p, 26, 93, 2))), 0.96, 0.0, 0.012 * k


# -- Poste, bote, tambor y chatarra --------------------------------------------------------------------------------------

def pole():
    """Poste de luz con la linea cortada. La cruceta va en x: el cable corre a lo largo de z del juego."""
    lean = lambda z: Vector((0.05 * (z / 8.5) ** 2, -0.09 * (z / 8.5) ** 2, 0))
    path = [lean(max(z, 0)) + Z * z for z in (-0.8, -0.1, 0.25, 0.9, 1.8, 2.9, 4.0, 5.1, 6.2, 7.2, 8.0, 8.46, 8.50)]
    radii = [0.170, 0.170, 0.168, 0.163, 0.158, 0.152, 0.146, 0.140, 0.134, 0.128, 0.124, 0.120, 0.095]
    tube(path, radii, "trunk", 10)
    arm = lean(7.75) + Z * 7.75 + Y * 0.165
    tilt = rot("Y", -3.2)
    box((2.10, 0.095, 0.125), arm, "beam", tilt, 0.010)
    for s in (-1, 1):
        # Tirantes, bulon y zunchos.
        cyl(arm + tilt @ Vector((s * 0.62, 0.055, -0.03)), arm + Vector((s * 0.02, 0.03, -0.62)), 0.014, "rust", sides=5)
    cyl(arm - Y * 0.34, arm + Y * 0.075, 0.014, "rust", sides=6)
    for z in (7.13, 7.98):
        kit.strap([(0.142 * math.cos(k / 10 * 2 * math.pi), 0.142 * math.sin(k / 10 * 2 * math.pi)) for k in range(10)], -0.022, 0.022, "rust", 0.006, rot("X", 90), lean(z) + Z * z)
    tops = []
    for x in (-0.94, -0.42, 0.42, 0.94):
        foot = arm + tilt @ Vector((x, 0, 0.06))
        cyl(foot, foot + Z * 0.12, 0.013, "rust", sides=6)
        if x == 0.42:
            # A este se lo llevaron de un hondazo.
            lathe([(0.030, 0.07), (0.036, 0.10), (0.020, 0.135), (0, 0.12)], "glaze", foot, None, 9)
            continue
        lathe([(0.018, 0.07), (0.056, 0.085), (0.034, 0.115), (0.050, 0.145), (0.030, 0.170), (0.034, 0.20), (0.022, 0.225), (0, 0.23)], "glaze", foot, None, 6)
        tops.append(foot + Z * 0.178)
    # Un cabo largo que cuelga hasta la altura de la mano, otro corto y una vuelta suelta.
    a = tops[0]
    long = [a + Vector(d) for d in ((0.034, 0.0, 0), (0.05, 0.34, -0.02), (0.05, 0.62, -0.30), (0.04, 0.74, -1.0), (0.05, 0.78, -2.1), (0.03, 0.80, -3.4), (0.06, 0.79, -4.7), (0.03, 0.83, -5.7), (0.08, 0.96, -6.08))]
    tube(smooth_path(long, 2), 0.011, "cable", 3, cap=False)
    short = [tops[0] + Vector(d) for d in ((0.034, 0.0, 0), (0.04, -0.22, -0.02), (0.05, -0.40, -0.28), (0.03, -0.46, -0.85))]
    tube(smooth_path(short, 2), 0.011, "cable", 3, cap=False)
    other = [tops[2] + Vector(d) for d in ((0.034, 0.0, 0), (0.05, -0.30, 0.02), (0.02, -0.52, -0.25), (0.05, -0.60, -1.1), (0.02, -0.57, -2.3), (0.06, -0.66, -2.75))]
    tube(smooth_path(other, 2), 0.011, "cable", 3, cap=False)
    # Peldaños de hierro para el que subia, y la chapa del numero, borrada.
    for k in range(8):
        z = 3.2 + k * 0.48
        s = 1 if k % 2 else -1
        c = lean(z) + Z * z
        cyl(c + X * s * 0.10, c + X * s * 0.29, 0.011, "rust", sides=4)
    box((0.15, 0.008, 0.20), lean(2.2) + Vector((0.01, 0.160, 2.2)), "sign", rot("Z", 4) @ rot("Y", 6), 0.002)

    def trunk(p, n, ao):
        c, rough, metal, bump = timber(2, (1.0, 0.95, 0.88), 1.15, 1.1)(p, n, ao)
        # Creosota abajo y rajaduras a lo largo.
        tar = smooth(1.9, 0.2, p[:, 2] + 0.8 * (grain_noise(p, 2.5, 71) - 0.5))
        crack = smooth(0.70, 0.76, grain_noise(p, np.array((16, 16, 0.7)), 72, 2))
        c = mix(c, np.array((0.040, 0.033, 0.026)), tar * 0.62)
        return c * (1 - 0.75 * crack[:, None]), rough, metal, bump - 0.006 * crack
    return {"trunk": trunk, "beam": timber(0, (1.0, 0.96, 0.9), 0.95), "rust": bare_rust, "cable": coat((0.030, 0.029, 0.028), 0.7, 0.2, 0.3, 12),
            "glaze": coat((0.085, 0.034, 0.018), 0.18, 0, 0.3, 20, 0.1), "sign": coat((0.34, 0.33, 0.28), 0.6, 0, 0.35, 14)}, {"cable": 0.6, "beam": 1.5, "glaze": 1.6, "sign": 1.3, "trunk": 1.15}


def boat():
    """Bote de tingladillo varado: tablas solapadas, cuadernas, bancos y los remos adentro."""
    half, strakes = 1.84, 6

    def beam(t):
        return 0.715 * (1 - max(0.0, t - 0.10) ** 2.3 * 1.24) if t > 0.10 else 0.715 * (1 - 0.30 * ((0.10 - t) / 1.1) ** 2)

    def sheer(t):
        return 0.65 + 0.25 * max(0.0, t) ** 2.2 + 0.07 * max(0.0, -t) ** 2

    def keel(t):
        return 0.0 + 0.30 * max(0.0, t - 0.55) ** 1.9 / 0.45 ** 1.9 * 0.55 + 0.05 * max(0.0, -t) ** 3

    def point(t, k, out=0.0):
        """`t` de popa (-1) a proa (1); `k` de la quilla (0) a la borda (1)."""
        b, top, bottom = max(beam(t), 0.012), sheer(t), keel(t)
        full = lerp(0.62, 1.0, max(0.0, (t - 0.2) / 0.8) ** 1.3)
        a = k * math.pi / 2
        x = b * math.sin(a) ** full * (0.93 + 0.07 * k)
        z = bottom + (top - bottom) * lerp(1 - math.cos(a), k, 0.35 + 0.4 * max(0.0, t))
        return Vector((x + out * math.sin(max(a, 0.2)), t * half, z - out * math.cos(a) * 0.8))
    stops = [-1, -0.82, -0.62, -0.40, -0.18, 0.04, 0.24, 0.42, 0.58, 0.72, 0.84, 0.93, 1.0]
    for s in (1, -1):
        rows = []
        for j in range(strakes):
            for edge, out in ((j, 0.016), (j + 1, 0.0)):
                rows.append([point(t, edge / strakes, out) * 1.0 for t in stops])
        inner = [[point(t, j / 5, -0.014) for t in stops] for j in range(5, -1, -1)]
        bm = bmesh.new()
        for group, tag_flip in ((rows, False), (inner, False)):
            grid = [[bm.verts.new(Vector((s * p.x, p.y, p.z))) for p in row] for row in group]
            for a, b in zip(grid, grid[1:]):
                for i in range(len(a) - 1):
                    f = (a[i], b[i], b[i + 1], a[i + 1])
                    bm.faces.new(f if s < 0 else f[::-1])
        out = made(bm, "hull", 24)
        # Adentro va otra pintura.
        out.data.materials.append(material("inside"))
        count = (len(rows) - 1) * (len(stops) - 1)
        for i, f in enumerate(out.data.polygons):
            f.material_index = 0 if i < count else 1
        rail = [point(t, 1.0, 0.006) for t in stops]
        rings = [[Vector((s * (p.x + dx), p.y, p.z + dz)) for dx, dz in ((-0.040, -0.030), (0.022, -0.030), (0.026, 0.010), (0.018, 0.020), (-0.036, 0.020))] for p in rail]
        skin(rings, "rail", 40)
        # Tolete de hierro.
        p = point(0.10, 1.0)
        for d in (-0.035, 0.035):
            cyl((s * p.x, p.y + d, p.z), (s * p.x, p.y + d * 1.3, p.z + 0.085), 0.009, "rust", sides=5)
    # Espejo de popa, quilla y roda.
    edge = [point(-1, k / 6, 0.010) for k in range(7)]
    outline = [(p.x, p.z) for p in edge] + [(-p.x, p.z) for p in edge[::-1][:-1]]
    prism([(x, z) for x, z in outline], 1, -half - 0.018, -half + 0.022, "hull")
    spine = [Vector((0, t * half, keel(t) - 0.028)) for t in stops[:-1]] + [Vector((0, half + 0.005, keel(1.0) - 0.01)), Vector((0, half + 0.030, lerp(keel(1.0), sheer(1.0), 0.5))), Vector((0, half + 0.035, sheer(1.0) + 0.055))]
    rings = []
    for i, p in enumerate(spine):
        d = (spine[min(i + 1, len(spine) - 1)] - spine[max(i - 1, 0)]).normalized()
        up = Vector((0, -d.z, d.y))
        rings.append([p + X * a * 0.024 + up * b for a, b in ((-1, -0.035), (1, -0.035), (1, 0.040), (-1, 0.040))])
    skin(rings, "rail", 40)
    # Cuadernas, bancos y enjaretado.
    for t in (-0.72, -0.46, -0.20, 0.10, 0.36, 0.60, 0.78):
        for s in (1, -1):
            path = [point(t, k, -0.026) for k in (0.0, 0.18, 0.42, 0.70, 0.97)]
            bm = bmesh.new()
            rows = [[bm.verts.new((s * p.x - s * dx, p.y + dy, p.z + dz)) for dx, dy, dz in ((0, -0.019, 0), (0.020, -0.019, 0.012), (0.020, 0.019, 0.012), (0, 0.019, 0))] for p in path]
            for a, b in zip(rows, rows[1:]):
                for i in range(3):
                    bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]) if s > 0 else (b[i], b[i + 1], a[i + 1], a[i]))
            made(bm, "inside", 40)
    for t, wide, k in ((-0.72, 0.34, 0.74), (-0.08, 0.24, 0.72), (0.52, 0.23, 0.74)):
        p = point(t, k, -0.02)
        q = point(t - 0.06, k, -0.02)
        box((min(p.x, q.x) * 2 - 0.01, wide, 0.030), (0, t * half, p.z), "bench", rot("X", rng.uniform(-1, 1)) @ rot("Y", rng.uniform(-1, 1)), 0.005)
    # Lo lleno la arena: tapa el fondo, que queda bajo tierra.
    rows = []
    for t in (-0.985, -0.80, -0.55, -0.30, -0.05, 0.20, 0.42, 0.60, 0.75, 0.87):
        row = []
        for u in (-1, -0.75, -0.45, -0.15, 0.15, 0.45, 0.75, 1):
            z = 0.245 + 0.045 * noise.noise(Vector((u * 1.6, t * 4, 3))) + 0.055 * abs(u) + 0.05 * max(0, t)
            k = next((k / 40 for k in range(40) if point(t, k / 40).z >= z), 1.0)
            row.append(Vector((u * (point(t, k).x + 0.004), t * half, z)))
        rows.append(row)
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in row] for row in rows]
    for a, b in zip(grid, grid[1:]):
        for i in range(7):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    made(bm, "soil")
    for x, y, yaw in ((-0.20, -0.62, 4), (0.16, 0.42, -7)):
        box((0.17, 0.95, 0.020), (x, y, 0.275), "bench", rot("Z", yaw) @ rot("X", 3), 0.003)
    # Remos: cruzados sobre los bancos.
    for a, b, spin in ((Vector((-0.30, -1.60, 0.625)), Vector((0.10, 0.96, 0.665)), 20), (Vector((0.34, -1.35, 0.620)), Vector((-0.02, 1.20, 0.765)), -35)):
        d = (b - a).normalized()
        turn = d.to_track_quat("Y", "Z").to_matrix() @ rot("Y", spin)
        n = (b - a).length
        tube([a, a + d * 0.12, a + d * 0.13, a.lerp(b, 0.4), a.lerp(b, 0.72)], [0.016, 0.016, 0.023, 0.024, 0.019], "oar", 7)
        rings = [[a + d * (n * k) + turn @ Vector((w * u, 0, h * v)) for u, v in ((-1, 0), (0, 1), (1, 0), (0, -1))] for k, w, h in ((0.71, 0.019, 0.018), (0.78, 0.050, 0.013), (0.90, 0.064, 0.009), (0.985, 0.060, 0.007), (1.0, 0.045, 0.006))]
        skin(rings, "oar", 50)
    # Tumbado sobre un pantoque, con la quilla en la arena.
    lay = rot("Y", 8) @ rot("X", -1.4)
    for o in bpy.data.objects:
        if o.type == "MESH":
            place(o, (-0.09, 0, -0.115), lay)

    def flaking(color, under, k, seed):
        def apply(p, n, ao):
            wood, rough, _, bump = timber(1, (1.0, 0.96, 0.9), 1.25, 1.1)(p, n, ao)
            keep = luma(cast("wood_peeling_paint_weathered", p, n, 0.85, 2))
            lost = smooth(0.0, 0.06, (keep - 0.045) * 1.2 + (grain_noise(p, 2.2, seed) - k) * 0.62 + 0.12 * smooth(0.35, 0.05, p[:, 2]))
            base = np.asarray(color(p) if callable(color) else color)
            coatd = base * (0.78 + 0.4 * grain_noise(p, 1.4, seed + 1))[:, None]
            # Debajo de la mano de arriba asoma la anterior.
            older = smooth(-0.07, 0.0, (keep - 0.045) * 1.2 + (grain_noise(p, 2.2, seed) - k) * 0.62) * (1 - lost)
            c = mix(mix(coatd, np.array(under), older * 0.8), wood, lost)
            slime = smooth(0.16, -0.02, p[:, 2] + 0.15 * (grain_noise(p, 5, seed + 2) - 0.5))
            c = mix(c, np.array((0.060, 0.066, 0.035)), slime * 0.6)
            return c, 0.62 + 0.25 * lost, 0.0, bump * lost + 0.0012 * (1 - lost)
        return apply

    def topsides(p):
        # Franja blanca arriba, celeste abajo.
        up = p[:, 2] - 0.012 * p[:, 1] ** 2
        return mix(np.array((0.060, 0.175, 0.260)), np.array((0.52, 0.50, 0.43)), smooth(0.375, 0.382, up))
    return {"hull": flaking(topsides, (0.30, 0.13, 0.08), 0.66, 81), "inside": flaking((0.33, 0.36, 0.30), (0.20, 0.22, 0.2), 0.60, 85), "rail": flaking((0.36, 0.085, 0.045), (0.30, 0.28, 0.22), 0.58, 89),
            "bench": timber(1, (1.0, 0.95, 0.86), 1.2, 0.9), "oar": timber(1, (1.0, 0.90, 0.72), 1.45, 0.8), "rust": bare_rust, "soil": soil}, {"soil": 0.7, "inside": 0.72, "bench": 0.85, "oar": 0.9, "rail": 0.9}


BLUE = (0.052, 0.165, 0.340)
# Perfil del tambor (radio, alto) de abajo hacia la tapa: aros, reborde y tapa hundida. Cada nivel usa algunos puntos.
DRUM = [(0.0, -0.06), (0.300, -0.06), (0.312, -0.05), (0.299, -0.02), (0.298, 0.25), (0.309, 0.268), (0.320, 0.286), (0.309, 0.304), (0.298, 0.322), (0.298, 0.555), (0.309, 0.573),
        (0.320, 0.591), (0.309, 0.609), (0.298, 0.627), (0.298, 0.868), (0.309, 0.880), (0.310, 0.897), (0.300, 0.900), (0.295, 0.872), (0.0, 0.870)]
DRUM_LEVELS = (range(20), (0, 1, 4, 6, 8, 9, 11, 13, 16, 18, 19), (0, 1, 9, 16, 19))
DRUM_DENTS = ((Vector((0.30, 0.14, 0.52)), 0.24, 0.060), (Vector((-0.24, 0.24, 0.24)), 0.20, 0.040), (Vector((-0.1, -0.33, 0.70)), 0.18, 0.035), (Vector((0.2, -0.25, 0.92)), 0.14, 0.035))


def drum(level, sides, tag="drum"):
    """Tambor con su lamina ya repartida: los tres niveles la comparten sin que se corra nada."""
    long = [0.0]
    for p, q in zip(DRUM, DRUM[1:]):
        long.append(long[-1] + math.dist(p, q))
    first, last = long[1], long[17]
    bm = bmesh.new()
    layer, _ = bm.loops.layers.uv.new("atlas"), bm.loops.layers.uv.new("UVMap")
    keys = list(DRUM_LEVELS[level])

    def dented(r, z, a):
        v = Vector((r * math.cos(a), r * math.sin(a), z))
        for at, wide, deep in DRUM_DENTS:
            v -= Vector((at.x, at.y, 0)).normalized() * deep * math.exp(-((v - at).length / wide) ** 2 * 2)
        return v
    rows = [[bm.verts.new(dented(*DRUM[i], k / sides * 2 * math.pi)) for k in range(sides if DRUM[i][0] else 1)] for i in keys]

    def spot(i, k):
        if 1 <= i <= 17:
            return (0.005 + 0.99 * k / sides, 0.462 + 0.53 * (long[i] - first) / (last - first))
        return None
    for (i, p), (j, q) in zip(zip(keys, rows), zip(keys[1:], rows[1:])):
        for k in range(sides):
            n = (k + 1) % sides
            corners = [(i, p[k], k), (i, p[n], k + 1), (j, q[n], k + 1), (j, q[k], k)] if len(p) > 1 and len(q) > 1 else [(i, p[0], k), (j, q[n], k + 1), (j, q[k], k)] if len(p) == 1 else [(i, p[k], k), (i, p[n], k + 1), (j, q[0], k)]
            face = bm.faces.new([c[1] for c in corners])
            flat_part = i == 0 or j >= 18
            for loop, (row, _, turn) in zip(face.loops, corners):
                r, a = DRUM[row][0], turn / sides * 2 * math.pi
                if flat_part:
                    # Tapa a la izquierda, fondo a la derecha.
                    cx, k0 = (0.228, 0.70) if j >= 18 else (0.70, 0.62)
                    loop[layer].uv = (cx + r * k0 * math.cos(a) * (1 if j >= 18 else -1), 0.228 + r * k0 * math.sin(a))
                else:
                    loop[layer].uv = spot(row, turn)
    return made(bm, tag, 42)


def drum_coat(worn, upright=True):
    def apply(p, n, ao):
        c, rough, metal, bump = painted(p, n, ao, np.array(BLUE), worn, None, 0.55, 0.16 if upright else 0.40, 0.30)
        if upright:
            lid = (n[:, 2] > 0.6) & (p[:, 2] > 0.8)
            plug = np.minimum(np.abs(np.hypot(p[:, 0] - 0.18, p[:, 1] - 0.04) - 0.034), np.abs(np.hypot(p[:, 0] + 0.17, p[:, 1] + 0.10) - 0.020))
            ring = smooth(0.007, 0.002, plug) * lid
            c, bump = c * (1 - 0.55 * ring)[:, None], bump - 0.003 * ring
        return c, rough, metal, bump
    return apply


def bent_sheet(size, at, turn, wave=0.012, curl=0.12, nx=22, ny=4):
    """Chapa acanalada, doblada por el viento."""
    w, d = size
    rows = []
    for j in range(ny + 1):
        v = j / ny - 0.5
        rows.append([Vector((w * (i / nx - 0.5), d * v, wave * (1 if i % 2 else -1) + curl * (v * v * 1.6 + 0.6 * (i / nx - 0.5) ** 2) + 0.012 * noise.noise(Vector((i * 0.4, j * 1.3, w))))) for i in range(nx + 1)])
    return place(plate(rows, 0.006, "sheet", 60), at, turn)


def junk():
    """Monton de chatarra: gomas, un tambor acostado, un cajon roto, chapas y caños sobre tierra revuelta."""
    # Tierra: tapa lo que queda debajo y entra en la ladera.
    rows = [[(0.0, 0.0, 0.20)] * 20]
    for r, z in ((0.32, 0.18), (0.60, 0.10), (0.82, 0.01), (0.93, -0.12), (0.95, -0.35)):
        rows.append([(r * k * math.cos(a), r * k * math.sin(a), z + (0.07 * noise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, r * 3))) if z > -0.2 else 0))
                     for a, k in ((i / 20 * 2 * math.pi, 1 + 0.05 * noise.noise(Vector((i * 0.7, r * 4, 1)))) for i in range(20))])
    bm = bmesh.new()
    grid = [[bm.verts.new(p) for p in row] for row in rows[1:]]
    top = bm.verts.new((0, 0, 0.22))
    for i in range(20):
        j = (i + 1) % 20
        bm.faces.new((top, grid[0][i], grid[0][j]))
        for a, b in zip(grid, grid[1:]):
            bm.faces.new((a[i], b[i], b[j], a[j]))
    made(bm, "soil")

    def tyre(at, turn, limit=330, scale=1.04):
        obj = scan("old_tyre")
        decimate(weld(obj), limit)
        lo, hi = bounds(obj)
        place(obj, -(lo + hi) / 2)
        return kit.shade(place(obj, at, turn, scale), 50)
    tyre((-0.50, 0.34, 0.20), rot("X", 90) @ rot("Z", 20))
    tyre((-0.46, 0.38, 0.37), rot("X", 84) @ rot("Z", 70))
    tyre((-0.52, 0.30, 0.54), rot("Z", 30) @ rot("X", 98))
    tyre((0.40, -0.62, 0.33), rot("Z", 28) @ rot("X", 22), 360)
    d = drum(1, 18)
    place(d, (0, 0, -0.40), None, 0.94)
    place(d, (0.18, 0.22, 0.42), rot("Z", 62) @ rot("X", 86) @ rot("Z", 140))
    # Cajon roto: la mitad de las tablas por el piso.
    parts = crate((0.52, 0.40, 0.36), 3)
    lost = {3, 6, 11, 13}
    for i, o in enumerate(parts):
        if i in lost:
            bpy.data.objects.remove(o)
        else:
            place(o, (-0.28, -0.46, 0.30), rot("Z", 24) @ rot("X", -13) @ rot("Y", 9))
    for at, yaw, tilt in (((-0.66, -0.30, 0.13), 70, 12), ((-0.05, -0.80, 0.10), 8, -6), ((0.28, 0.72, 0.16), -30, 14)):
        box((0.56, 0.085, 0.018), at, "wood", rot("Z", yaw) @ rot("Y", tilt), 0.003)
    bent_sheet((0.62, 0.92), (0.52, 0.16, 0.42), rot("Z", -22) @ rot("Y", 52))
    bent_sheet((0.50, 0.80), (-0.02, -0.12, 0.66), rot("Z", 38) @ rot("X", 14) @ rot("Y", -16), curl=0.20, nx=18)
    bent_sheet((0.46, 0.60), (-0.10, 0.72, 0.24), rot("Z", 12) @ rot("X", 40), curl=0.1, nx=16)
    for a, b, r in (((-0.80, -0.16, 0.12), (0.52, 0.42, 0.88), 0.024), ((0.66, -0.58, 0.10), (-0.24, 0.30, 0.84), 0.017), ((0.10, 0.90, 0.10), (0.06, -0.40, 0.80), 0.020), ((0.78, 0.40, 0.06), (0.36, -0.44, 0.60), 0.030)):
        kit.pipe(a, b, r, r * 0.74, "rust", 9, dark="dark")
    tube(smooth_path([(0.2, -0.3, 0.70), (0.42, -0.42, 0.72), (0.56, -0.30, 0.52), (0.72, -0.34, 0.30), (0.88, -0.22, 0.06)], 3), 0.010, "rust", 5)
    # Radiador y una llanta.
    box((0.44, 0.07, 0.34), (0.22, -0.30, 0.58), "engine", rot("Z", -20) @ rot("X", 58), 0.012)
    rim = wheel((0, 0, 0), 0.30, 0.18, 1, 0, False, 0, 14)[0]
    place(rim, (-0.50, 0.32, 0.655), rot("Y", -78) @ rot("Z", 12))

    def corrugated(p, n, ao):
        c, rough, metal, bump = painted(p, n, ao, np.array((0.30, 0.31, 0.30)), 0.47, None, 0.6, 0.12)
        return c, rough, metal + 0.1, bump

    def tyre_coat(p, n, ao, src, orm):
        c, rough, metal, bump = rubber(p, n, ao)
        return c * np.clip(luma(src)[:, None] / max(luma(src).mean(), 1e-3), 0.4, 1.8) ** 0.7, rough, metal, 0.0
    return {"m_old_tyre": tyre_coat, "drum": drum_coat(0.40, False), "soil": soil, "wood": timber(0, (1.0, 0.95, 0.86), 1.15, 0.8), "dark": CAR_COATS["dark"],
            "sheet": corrugated, "rust": bare_rust, "engine": machine, "rim": rims}, {"soil": 0.55, "dark": 0.3, "m_old_tyre": 0.9}


# -- Armado ------------------------------------------------------------------------------------------------------------

def far(level, lo, hi, mid):
    """Que piezas sueltas desaparecen en cada nivel, ademas de las que el reductor no puede con ellas."""
    size = (hi - lo).length
    if NAME in ("car", "van"):
        inside = NAME == "car" and mid.y < 1.9 and abs(mid.x) < 0.5 and mid.z < 0.85 and size < 1.0
        return size < (0.12 if level == 1 else 0.60) or (level == 2 and inside)
    if NAME == "pole":
        return size < (0.10 if level == 1 else 0.5)
    if NAME == "boat":
        return size < (0.11 if level == 1 else 1.0)
    if NAME == "junk":
        return size < (0.2 if level == 1 else 0.5)
    return False


reset()
kit.setup(SRC, OUT, NAME)
if NAME in ROCKS:
    rock()
elif NAME in CLIFFS:
    cliff()
elif NAME == "barrel":
    low = drum(0, 32)
    paint(low, {"drum": drum_coat(0.32)}, {}, unwrap=False)
    low.name = low.data.name = "LOD0"
    for i, sides in ((1, 18), (2, 12)):
        thin = drum(i, sides, NAME)
        thin.data.uv_layers.remove(thin.data.uv_layers["UVMap"])
        thin.name = thin.data.name = f"LOD{i}"
    print("TRIS", NAME, [triangles(o) for o in bpy.data.objects if o.name.startswith("LOD")], [tuple(round(x, 2) for x in q) for q in bounds(low)])
else:
    coats, weights = globals()[NAME]()
    low = join_all()
    if NAME == "junk":
        # Nada sale del cilindro del choque.
        for v in low.data.vertices:
            r = math.hypot(v.co.x, v.co.y)
            if r > 0.95:
                v.co.x, v.co.y = v.co.x * 0.95 / r, v.co.y * 0.95 / r
            v.co.z = min(v.co.z, 0.90)
    print("TRIS", NAME, "armado", triangles(low), [tuple(round(x, 2) for x in q) for q in bounds(low)])
    if triangles(low) > LIMITS[0]:
        raise RuntimeError(f"{NAME}: {triangles(low)} triangulos y el tope es {LIMITS[0]}")
    paint(low, coats, weights, chunk={"pole": 2.0, "boat": 1.3}.get(NAME))
    levels(low, far)
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
