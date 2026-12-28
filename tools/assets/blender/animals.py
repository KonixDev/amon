"""Un animal: la malla y los clips de grab3d.com (CC0) llevados a la escala, los niveles y los movimientos del juego.

`blender -b -P animals.py -- <originales> <salida> <animal> [malla|clips]`. En dos pasos: `malla` reduce, desenvuelve y
hornea color, relieve y brillo sobre la reducida, y anota cuanto pelo lleva cada vertice; `clips` arma el esqueleto y los
movimientos (`animals_clips.py`), abre la boca (`animals_mouth.py`) y exporta. Los originales miran a -Y; aca todo mira a +Y, que en el juego es -Z."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from animals_clips import FPS, clips
from animals_dress import DRESSED, dress
from animals_mouth import add_jaw
from animals_rig import Rig, Skin
from common import cli, decimate, duplicate, export, material, only, pixels, reset, save_pixels, triangles, weld

SRC, OUT, KIND, *STAGE = cli()
STAGE = STAGE[0] if STAGE else "todo"

# origen, alto de la cruz en metros, triangulos por nivel, largo del pelo en metros, corrimiento de las manos al trotar
SPECS = {
    "stag": ("red-deer-stag-rigged", 1.22, (15000, 4800, 1300), 0.016),
    "doe": ("red-deer-stag-rigged", 1.08, (12500, 4000, 1000), 0.014),
    "boar": ("wild-boar-rigged", 0.86, (12500, 4000, 1000), 0.045),
    "wolf": ("wolf", 0.82, (13500, 4200, 1100), 0.040),
    "white_wolf": ("arctic-wolf-rigged", 0.84, (13500, 4200, 1100), 0.046),
    "bear": ("grizzly-bear-rigged", 1.18, (13500, 4200, 1100), 0.060),
    "polar_bear": ("polar-bear", 1.34, (13500, 4200, 1100), 0.052),
}
SOURCE, WITHERS, LIMITS, FUR = SPECS[KIND]
HALF = Matrix.Rotation(math.pi, 4, "Z")
BLEND = os.path.join(OUT, f"{KIND}.blend")
SIDE = 2048
# Base de cada asta en la malla original (la cabeza esta un poco girada), hacia donde sale, y radio de la roseta.
STUMPS = (((-0.182, 0.668, 1.665), (-0.28, -0.15, 0.90)), ((-0.022, 0.735, 1.665), (0.27, 0.10, 0.90)))
CROWN = 0.078


def vertices(mesh):
    co = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", co)
    return co.reshape(-1, 3).astype(float)


def put_vertices(mesh, co):
    mesh.vertices.foreach_set("co", co.astype(np.float32).ravel())
    mesh.update()


def bone_weights(obj):
    """Peso de cada hueso en cada vertice: tabla densa y nombres."""
    names = [g.name for g in obj.vertex_groups]
    table = np.zeros((len(obj.data.vertices), len(names)), np.float32)
    for v in obj.data.vertices:
        for g in v.groups:
            table[v.index, g.group] = g.weight
    return table, names


def load(source=SOURCE):
    """El original: malla soldada, huesos (nombre, padre, articulacion) y `walk`/`run` como giros en los ejes del mundo."""
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, f"{source}.glb"))
    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    body = next(o for o in bpy.data.objects if o.type == "MESH" and (rig is None or o.vertex_groups))
    for o in list(bpy.data.objects):
        if o not in (rig, body):
            bpy.data.objects.remove(o)
    bones, moves = [], {}
    if rig:
        order = []

        def visit(b):
            order.append(b)
            for c in b.children:
                visit(c)

        for b in rig.data.bones:
            if b.parent is None:
                visit(b)
        place = rig.matrix_world
        bones = [(b.name, b.parent.name if b.parent else "", tuple(HALF @ (place @ b.head_local))) for b in order]
        world = [HALF @ place @ b.matrix_local for b in order]
        rest = [m.inverted() for m in world]
        scene = bpy.context.scene
        body.hide_viewport = True
        for action in bpy.data.actions:
            if action.name not in ("walk", "run"):
                continue
            rig.animation_data_create()
            rig.animation_data.action = action
            rig.animation_data.action_slot = action.slots[0]
            first, last = (int(f) for f in action.frame_range)
            frames = []
            for f in range(first, last + 1):
                scene.frame_set(f)
                poses = [rig.pose.bones[b.name].matrix for b in order]
                frames.append([np.array(HALF @ place @ m @ r) for m, r in zip(poses, rest)])
            moves[action.name] = np.array(frames)
        body.hide_viewport = False
        rig.data.pose_position = "REST"
        bpy.context.view_layer.update()
    body.data.transform(HALF @ body.matrix_world)
    body.parent = None
    body.matrix_world = Matrix.Identity(4)
    for m in list(body.modifiers):
        body.modifiers.remove(m)
    if rig:
        bpy.data.objects.remove(rig)
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    return body, bones, moves


def withers(points, front):
    """Alto del lomo encima de las manos."""
    near = np.abs(points[:, 1] - front) < 0.05
    return points[near, 2].max()


def face_of(points, rig):
    """0 en la nuca, 1 de las cejas para adelante: por lugar, porque los huesos de la cara no cubren los ojos."""
    head = rig.rest[rig.at["head"]]
    nose = points[:, 1].max()
    along = (points[:, 1] - head[1]) / max(nose - head[1], 1e-6)
    return np.clip(along / 0.16, 0, 1) * (points[:, 2] > head[2] - 0.32 * WITHERS)


def fur_of(points, table, names, rig, size):
    """0 a 1 por vertice: nada en el hocico, los ojos, las pezuñas y las astas; largo en la crin, el cuello y la cola."""
    at = {n: i for i, n in enumerate(names)}
    total = np.zeros(len(points))
    zone = {
        "head": 0.20, "neck": 1.0, "tail": 1.0, "ear": 0.12, "jaw": 0.20, "clavicle": 0.9, "chest": 1.0, "spine": 0.9, "root": 0.85, "hips": 0.85,
        "Upr": 0.75, "Lwr": 0.38, "Horselink": 0.12, "Foot": 0.05, "Toe": 0.0, "Leg": 0.35,
    }
    wide = {"stag": {"neck": 2.1, "tail": 0.8}, "doe": {"neck": 0.9, "tail": 0.8}, "wolf": {"neck": 1.45, "tail": 1.5}, "white_wolf": {"neck": 1.45, "tail": 1.5},
            "boar": {"tail": 0.35, "Lwr": 0.5}, "bear": {"Lwr": 0.8, "Horselink": 0.45, "neck": 1.05, "tail": 0.8}, "polar_bear": {"Lwr": 0.8, "Horselink": 0.5, "neck": 0.9, "tail": 0.8}}[KIND]
    zone.update(wide)
    for name, i in at.items():
        key = "ear" if name.startswith("ear") else next((k for k in ("tail", "jaw", "head", "neck", "clavicle", "chest", "spine", "hips", "root", "Horselink", "Foot", "Toe", "Upr", "Lwr", "Leg") if k in name), "spine")
        total += table[:, i] * zone[key]
    head = rig.rest[rig.at["head"]]
    nose = points[:, 1].max()
    # De la nuca a la nariz, cada vez mas corto.
    along = (points[:, 1] - head[1]) / max(nose - head[1], 1e-6)
    # De las cejas a la nariz el pelo es tan corto que alcanza con el pintado; y nunca encima de los ojos.
    total *= 1 - face_of(points, rig) * np.clip(along * 3.2, 0, 1)
    if "wolf" in KIND:
        # Sus orejas no tienen hueso propio: son lo mas alto de todo.
        total *= 1 - 0.92 * np.clip((points[:, 2] / points[:, 2].max() - 0.885) / 0.04, 0, 1)
    if KIND == "stag":
        total *= np.clip((rig.rest[rig.at["head"]][2] * 0.925 - points[:, 2]) / (0.03 * size), 0, 1)
    if KIND == "boar":
        # La crin: una franja parada a lo largo del lomo.
        ridge = np.clip(1 - np.abs(points[:, 0] - points[:, 0].mean()) / (0.075 * size), 0, 1) * (points[:, 2] > 0.72 * size)
        total += ridge * 0.9 * (1 - np.clip(along * 2, 0, 1)) * (points[:, 1] > rig.rest[0][1] - 0.2)
    return np.clip(total / 2.1, 0, 1)


def paint(obj, value, crown=None, head=None):
    mesh = obj.data
    for layer in list(mesh.color_attributes):
        mesh.color_attributes.remove(layer)
    layer = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    data = np.ones((len(mesh.vertices), 4), np.float32)
    data[:, :3] = np.stack([value, value * 0 if crown is None else crown, value * 0 if head is None else head], axis=1)
    layer.data.foreach_set("color", data.ravel())
    mesh.color_attributes.active_color = layer


def bake(high, low, maps, reach):
    """Pasa color, brillo y relieve de la malla original a la reducida."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 1
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = reach
    sc.render.bake.max_ray_distance = reach * 2.6
    sc.render.bake.margin = 12
    mat = low.data.materials[0]
    nodes = mat.node_tree.nodes
    target = nodes.new("ShaderNodeTexImage")
    nodes.active = target
    source = high.data.materials[0]
    tree = source.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    output = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
    result = {}
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low

    def shoot(kind, side, what):
        img = bpy.data.images.new(what, side, side, alpha=False, float_buffer=True)
        img.colorspace_settings.name = "Non-Color"
        target.image = img
        bpy.ops.object.bake(type=kind)
        result[what] = pixels(img)[..., :3].copy()

    for what in maps:
        if what == "normal":
            tree.links.new(shader.outputs[0], output.inputs["Surface"])
            shoot("NORMAL", SIDE // 2, what)
            continue
        glow = tree.nodes.new("ShaderNodeEmission")
        plug = shader.inputs["Base Color" if what == "color" else "Roughness"]
        if plug.links:
            tree.links.new(plug.links[0].from_socket, glow.inputs["Color"])
        tree.links.new(glow.outputs[0], output.inputs["Surface"])
        shoot("EMIT", SIDE if what == "color" else SIDE // 2, what)
    return result


def shade(low):
    """Cuanto cielo ve cada punto: la panza y entre las patas quedan mas oscuras."""
    sc = bpy.context.scene
    sc.render.bake.use_selected_to_active = False
    sc.cycles.samples = 24
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 0.5
    img = bpy.data.images.new("ao", SIDE // 4, SIDE // 4, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    low.data.materials[0].node_tree.nodes.active.image = img
    only(low)
    bpy.ops.object.bake(type="AO")
    data = pixels(img)[..., 0]
    return np.repeat(np.repeat(data, 2, 0), 2, 1)


def stain(low):
    """Que parte de la textura es lomo con pelo (rojo) cual es la coronilla sin astas (verde) y cual la cara (azul)."""
    sc = bpy.context.scene
    sc.cycles.samples = 1
    mat = low.data.materials[0]
    tree = mat.node_tree
    attribute, glow = tree.nodes.new("ShaderNodeVertexColor"), tree.nodes.new("ShaderNodeEmission")
    attribute.layer_name = "Col"
    tree.links.new(attribute.outputs[0], glow.inputs[0])
    tree.links.new(glow.outputs[0], next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    img = bpy.data.images.new("fur", SIDE, SIDE, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    tree.nodes.active.image = img
    only(low)
    bpy.ops.object.bake(type="EMIT")
    return pixels(img)[..., :3].copy()


def blur(x, radius):
    for axis in (0, 1):
        for _ in range(2):
            total = np.cumsum(np.concatenate([np.zeros_like(np.take(x, [0], axis)), np.pad(x, [(radius, radius) if a == axis else (0, 0) for a in range(x.ndim)], mode="wrap")], axis), axis)
            n = x.shape[axis]
            hi, lo = np.take(total, np.arange(n) + 2 * radius + 1, axis), np.take(total, np.arange(n), axis)
            x = (hi - lo) / (2 * radius + 1)
    return x


def heal(color, furry, crown):
    """El dorso de los mechones esculpidos viene negro: se tapa con el color de alrededor."""
    light = color @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    known = (light > 0.004).astype(np.float32)
    around = blur(light * known, 64) / np.maximum(blur(known, 64), 1e-3)
    bad = ((furry > 0.10) & (light < 0.42 * around)) | (crown > 0.25)
    good = ((~bad) & (light > 0.004)).astype(np.float32)
    fill, weight = np.zeros_like(color), np.zeros_like(light)
    for radius in (4, 14, 48):
        k = blur(good, radius)
        c = blur(color * good[..., None], radius) / np.maximum(k, 1e-4)[..., None]
        use = np.clip(k * 6, 0, 1) * (1 - weight)
        fill += c * use[..., None]
        weight += use
    # La coronilla toma el pardo del cuello, no el blanco de adentro de la oreja.
    fill *= 1 - np.clip(crown, 0, 1)[..., None] * np.array([0.18, 0.34, 0.45], np.float32)
    soft = np.clip(blur(bad.astype(np.float32), 2) * 2, 0, 1)[..., None] * (weight > 0.5)[..., None]
    print("ISLANDS", KIND, "tapado", round(float(bad.mean()), 4))
    return color * (1 - soft) + fill * soft


def linear_to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def slim_neck(points, table, names, rig):
    """La cierva: el cuello mas fino y sin barba."""
    neck = np.zeros(len(points))
    for i, n in enumerate(names):
        if "neck" in n:
            neck += table[:, i]
    chain = [rig.rest[b] for b in [rig.at["chest"], *rig.neck, rig.at["head"]]]
    middle = np.array([(a + b) / 2 for a, b in zip(chain, chain[1:])])
    out = points.copy()
    path = np.concatenate([np.linspace(a, b, 12) for a, b in zip(chain, chain[1:])])
    near = path[np.argmin(((points[:, None, 1:] - path[None, :, 1:]) ** 2).sum(-1), axis=1)]
    # La cabeza no se toca: algunos huesos del cuello le llegan a la frente.
    neck = np.clip(neck, 0, 1) * np.clip((1.18 * WITHERS - points[:, 2]) / (0.12 * WITHERS), 0, 1)
    amount = neck[:, None] * np.array([0.30, 0.26, 0.26])
    out += (near - points) * amount
    return out


def make_mesh():
    if KIND in DRESSED:
        body, bones, moves = dress(KIND, SOURCE, load, vertices, bone_weights, decimate)
    else:
        body, bones, moves = load()
    body.name = "high"
    weld(body)
    rig = Rig([b[0] for b in bones], [next((i for i, c in enumerate(bones) if c[0] == b[1]), -1) for b in bones], [b[2] for b in bones])
    points = vertices(body.data)
    front = np.mean([rig.rest[rig.legs[l][0][-1]][1] for l in ("fL", "fR")])
    scale = WITHERS / withers(points[np.abs(points[:, 0]) < 0.2], front)
    points *= scale
    points[:, 2] -= np.sort(points[:, 2])[20]
    put_vertices(body.data, points)
    rig = Rig(rig.names, rig.parents, rig.rest * scale)
    for name in moves:
        moves[name][:, :, :3, 3] *= scale
    table, names = bone_weights(body)
    if KIND == "doe":
        put_vertices(body.data, slim_neck(points, table, names, rig))
    low = duplicate(body, "LOD0")
    # Los originales traen pozos y puntas abiertas entre los mechones: se los envuelve en una piel cerrada.
    only(low)
    mod = low.modifiers.new("v", "REMESH")
    mod.mode, mod.voxel_size, mod.use_smooth_shade = "VOXEL", 0.0065 if KIND == "boar" else 0.0052, True
    bpy.ops.object.modifier_apply(modifier="v")
    low.vertex_groups.clear()
    mod = low.modifiers.new("w", "DATA_TRANSFER")
    mod.object, mod.use_vert_data, mod.data_types_verts, mod.vert_mapping = body, True, {"VGROUP_WEIGHTS"}, "POLYINTERP_NEAREST"
    bpy.ops.object.datalayout_transfer(modifier="w")
    bpy.ops.object.modifier_apply(modifier="w")
    drop_crumbs(low)
    if KIND == "doe":
        for obj in (body, low):
            shear(obj, vertices(obj.data), scale)
        drop_crumbs(low)
    points = vertices(low.data)
    table, names = bone_weights(low)
    # Los mechones esculpidos se alisan: el pelo lo pone el juego. La cara y las patas quedan como son.
    if KIND not in ("stag", "doe"):
        fluff = fur_of(points, table, names, rig, WITHERS)
        fluff *= 1 - face_of(points, rig)
        group = low.vertex_groups.new(name="_soft")
        for level in range(1, 11):
            chosen = np.nonzero(np.round(np.clip(fluff * 2.2, 0, 1) * 10).astype(int) == level)[0]
            if len(chosen):
                group.add(chosen.tolist(), level / 10, "REPLACE")
        only(low)
        mod = low.modifiers.new("s", "SMOOTH")
        mod.vertex_group, mod.factor, mod.iterations = "_soft", 0.5, 60
        bpy.ops.object.modifier_apply(modifier="s")
        low.vertex_groups.remove(low.vertex_groups["_soft"])
    # La cara se lleva mas triangulos que el lomo.
    table, names = bone_weights(low)
    face = sum(table[:, i] for i, n in enumerate(names) if n.startswith("ear") or any(k in n for k in ("head", "jaw", "Toe", "Foot")))
    group = low.vertex_groups.new(name="_keep")
    for level in range(0, 11):
        chosen = np.nonzero(np.round(np.clip(face, 0, 1) * 10).astype(int) == level)[0]
        if len(chosen):
            group.add(chosen.tolist(), 1 - 0.72 * level / 10, "REPLACE")
    # De a poco: de una sola vez desarma las patas.
    for step in (60000, LIMITS[0]):
        only(low)
        mod = low.modifiers.new("d", "DECIMATE")
        mod.ratio = min(1.0, step * 0.985 / triangles(low))
        mod.use_collapse_triangulate = True
        if step == LIMITS[0]:
            mod.vertex_group, mod.vertex_group_factor = "_keep", 0.6
        bpy.ops.object.modifier_apply(modifier="d")
    low.vertex_groups.remove(low.vertex_groups["_keep"])
    decimate(low, LIMITS[0])
    print("TRIS", KIND, triangles(low))
    only(low)
    low.data.materials.clear()
    low.data.materials.append(material(KIND))
    while low.data.uv_layers:
        low.data.uv_layers.remove(low.data.uv_layers[0])
    low.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.0025, area_weight=0.3, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    low.data.shade_smooth()
    table, names = bone_weights(low)
    feet = sum(table[:, i] for i, n in enumerate(names) if any(k in n for k in ("Toe", "Foot", "frontHorselink")))
    mine = vertices(low.data)
    crown = np.zeros(len(mine))
    if KIND == "doe":
        for base, _ in STUMPS:
            crown = np.maximum(crown, np.clip(4 - 3 * np.linalg.norm(mine - (np.array(base) - [0, 0, 0.045]) * scale, axis=1) / (CROWN * scale), 0, 1))
    paint(low, fur_of(mine, table, names, rig, WITHERS), crown, face_of(mine, rig))
    maps = bake(body, low, ("color", "rough", "normal"), 0.055 * WITHERS)
    ao = shade(low)
    zones = stain(low)
    color = heal(maps["color"], zones[..., 0] * (1 - np.clip(zones[..., 2] * 3 - 1, 0, 1)), zones[..., 1])
    save_pixels(linear_to_srgb(color), os.path.join(OUT, f"{KIND}.color.png"))
    save_pixels(np.clip(maps["normal"], 0, 1), os.path.join(OUT, f"{KIND}.normal.png"), "Non-Color")
    rough = maps["rough"][..., 0]
    save_pixels(np.stack([np.clip(0.35 + 0.65 * ao, 0, 1), np.clip(rough, 0.12, 1), np.zeros_like(rough)], axis=2), os.path.join(OUT, f"{KIND}.orm.png"), "Non-Color")
    levels = [low]
    for i in (1, 2):
        levels.append(decimate(duplicate(low, f"LOD{i}"), LIMITS[i]))
    for obj in levels:
        table, names = bone_weights(obj)
        table /= np.maximum(table.sum(1, keepdims=True), 1e-6)
        paint(obj, fur_of(vertices(obj.data), table, names, rig, WITHERS))
        obj.data.shade_smooth()
    bpy.data.objects.remove(body)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    # El material del horneado emite luz: al archivo va uno limpio.
    bpy.data.materials.remove(low.data.materials[0])
    clean = material(KIND)
    for obj in levels:
        obj.data.materials.clear()
        obj.data.materials.append(clean)
    np.savez(os.path.join(OUT, f"{KIND}.npz"), names=np.array(rig.names), parents=np.array(rig.parents), rest=rig.rest, **moves)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)


def drop_crumbs(obj):
    """Pelos y astillas sueltos: cada uno vale un triangulo que no se puede reducir. Quedan los pedazos grandes (cuerpo, ojos, colmillos)."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    seen, gone, sizes = set(), [], []
    for v in bm.verts:
        if v in seen:
            continue
        island, stack = [], [v]
        seen.add(v)
        while stack:
            at = stack.pop()
            island.append(at)
            for e in at.link_edges:
                other = e.other_vert(at)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        sizes.append(len(island))
        if len(island) < 5000:
            gone += island
    print("ISLANDS", KIND, len(sizes), sorted(sizes)[-6:], "sacados", len(gone))
    bmesh.ops.delete(bm, geom=gone, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def shear(body, points, scale):
    """Saca las astas por un plano en la base de cada una y tapa el corte con el pelo de alrededor. Las orejas quedan."""
    import bmesh
    bases = [(np.array(base) * scale, np.array(way)) for base, way in STUMPS]
    middle = np.mean([base[0] for base, _ in bases])
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    above = np.zeros(len(points), bool)
    for side, (base, way) in zip((-1, 1), bases):
        above |= ((points - base) @ way > 0.03 * scale) & ((points[:, 0] - middle) * side >= 0)
    # Los candiles de adelante salen por encima de las orejas.
    above |= points[:, 2] > 1.738 * scale
    # Lo que se alcanza desde las puntas sin cruzar el plano.
    gone, stack = set(), [bm.verts[i] for i in np.nonzero(points[:, 2] > 1.92 * scale)[0]]
    while stack:
        v = stack.pop()
        if v.index in gone:
            continue
        gone.add(v.index)
        stack += [w for w in (e.other_vert(v) for e in v.link_edges) if above[w.index] and w.index not in gone]
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context="VERTS")
    old = set(bm.faces)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    layer = bm.loops.layers.uv.active
    for f in bm.faces:
        if f in old or layer is None:
            continue
        near = next((l[layer].uv.copy() for v in f.verts for l in v.link_loops if l.face in old), None)
        for l in f.loops:
            mine = next((k[layer].uv.copy() for k in l.vert.link_loops if k.face in old), near)
            if mine:
                l[layer].uv = mine
    # La roseta que queda se aplana contra el craneo y se redondea, sin tocar las orejas.
    bm.verts.ensure_lookup_table()
    for base, way in bases:
        normal, base, near = Vector((way[0] * 0.8, way[1] * 0.8, 0.95)).normalized(), Vector(base - [0, 0, 0.052 * scale]), []
        for v in bm.verts:
            d = v.co - base
            up = d.dot(normal)
            if (d - normal * up).length < CROWN * scale and -0.03 * scale < up:
                near.append(v)
                # Una loma suave, no un corte.
                if up > 0:
                    v.co -= normal * up * 0.93
        print("ISLANDS", KIND, "coronilla", len(near))
        for _ in range(40):
            bmesh.ops.smooth_vert(bm, verts=near, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(body.data)
    bm.free()


def make_clips():
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    data = np.load(os.path.join(OUT, f"{KIND}.npz"))
    levels = [bpy.data.objects[f"LOD{i}"] for i in range(3)]
    rig = Rig(*add_jaw(data["names"], data["parents"], data["rest"], levels, KIND))
    table, names = bone_weights(levels[1])
    order = np.argsort(-table, axis=1)[:, :4]
    weight = np.take_along_axis(table, order, 1)
    weight /= weight.sum(1, keepdims=True)
    skin = Skin(rig, vertices(levels[1].data), np.array([rig.at[n] for n in names])[order], weight.astype(float))
    source = {"trot_delay": TROT.get(KIND, 0.25)}
    for name in ("walk", "run"):
        frames = []
        for deltas in data[name]:
            pose = rig.pose()
            # La mandibula es nuestra: el original no la mueve.
            for i, p in enumerate(rig.parents[:len(deltas)]):
                turn = deltas[i][:3, :3]
                pose.turn[i] = turn if p < 0 else deltas[p][:3, :3].T @ turn
            at = deltas[0] @ np.append(rig.rest[0], 1)
            pose.move = at[:3] - rig.rest[0]
            frames.append(pose)
        source[name] = frames
    made = clips(KIND, rig, skin, source)

    arm = bpy.data.armatures.new("rig")
    obj = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(obj)
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    for i, name in enumerate(rig.names):
        bone = arm.edit_bones.new(name)
        bone.head = rig.rest[i]
        bone.tail = Vector(rig.rest[i]) + Vector((0, 0.06, 0))
        bone.roll = 0
        if rig.parents[i] >= 0:
            bone.parent = arm.edit_bones[rig.names[rig.parents[i]]]
    bpy.ops.object.mode_set(mode="POSE")
    local = [np.array(obj.data.bones[n].matrix_local)[:3, :3] for n in rig.names]
    for mesh in levels:
        mesh.parent = obj
        mesh.modifiers.new("Armature", "ARMATURE").object = obj
    bpy.context.scene.render.fps = FPS
    obj.animation_data_create()
    for name in rig.names:
        obj.pose.bones[name].rotation_mode = "QUATERNION"
    from mathutils import Quaternion
    for clip, (frames, _) in made.items():
        action = bpy.data.actions.new(clip)
        slot = action.slots.new(id_type="OBJECT", name="rig")
        bag = action.layers.new("l").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        for i, name in enumerate(rig.names):
            quats, last = [], None
            for f in frames:
                q = Matrix((local[i].T @ f.turn[i] @ local[i]).tolist()).to_quaternion()
                if last is not None and q.dot(last) < 0:
                    q.negate()
                quats.append(q)
                last = q
            tracks = [(f'pose.bones["{name}"].rotation_quaternion', k, [q[k] for q in quats]) for k in range(4)]
            if i == 0:
                tracks += [(f'pose.bones["{name}"].location', k, [(local[i].T @ f.move)[k] for f in frames]) for k in range(3)]
            for path, k, values in tracks:
                curve = bag.fcurves.new(path, index=k)
                curve.keyframe_points.add(len(values))
                curve.keyframe_points.foreach_set("co", np.stack([np.arange(len(values)), values], 1).ravel())
                curve.keyframe_points.foreach_set("interpolation", [1] * len(values))
        track = obj.animation_data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 0, action)
        track.mute = True
    bpy.ops.object.mode_set(mode="OBJECT")
    low = {clip: float(min(skin(f)[:, 2].min() for f in frames)) for clip, (frames, _) in made.items()}
    print("PACE", KIND, " ".join(f"{c}={s:.2f}" for c, (_, s) in made.items() if s))
    print("LOW", KIND, " ".join(f"{c}={v:.3f}" for c, v in low.items()))
    export(os.path.join(OUT, f"{KIND}.glb"), colors=True, animations=True)


TROT = {}
if STAGE in ("todo", "malla"):
    make_mesh()
if STAGE in ("todo", "clips"):
    make_clips()
