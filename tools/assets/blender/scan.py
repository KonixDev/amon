"""Pinta con el color y el relieve de un original de afuera las mallas livianas que dejo `externo.ts` (`LOD0..2`, sin lamina).

Las tres se despliegan en la misma lamina, cada una con su lugar, y se hornean por separado: ningun nivel hereda recortes rotos de otro."""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import kit
from common import bleed, cli, decimate, export, material, only, pixels, reset, save_pixels, to_srgb, triangles
from grain import cast, linear, luma, slope, unlit, weathered

# `STONE`: `null`, o cuanto lleva de la piedra del mundo (`StoneLook` en `externo.ts`). `REMESH`: `null`, o rehacer la malla antes de bajarla.
SOURCE, OUT, NAME, SIZE, REACH, TINT, STONE, REMESH = cli()
STONE, REMESH = json.loads(STONE), json.loads(REMESH)
SIZE, REACH = int(SIZE), float(REACH)
TINT = np.array([float(n) for n in TINT.split(",")], np.float32)
# Cuanta lamina le toca a cada nivel, por metro, y cuanto mas lejos se busca el original.
SHARE, FARTHER = (1, 0.45, 0.3), (1, 1.6, 3)
# Se hornea mas grande que la lamina final; a 2048 ya sobra para cualquier original.
OVER = 1 if SIZE > 1024 else 2


def together(objs, action):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    action()
    bpy.ops.object.mode_set(mode="OBJECT")


def reshape(whole):
    """Una sola piel cerrada alrededor de lo que encierra `whole`, y de ella los tres niveles."""
    only(whole)
    whole.data.remesh_voxel_size = REMESH["voxel"]
    bpy.ops.object.voxel_remesh()
    soft = whole.modifiers.new("s", "SMOOTH")
    soft.factor, soft.iterations = 0.5, 3
    bpy.ops.object.modifier_apply(modifier=soft.name)
    levels = []
    for i, limit in enumerate(REMESH["limits"]):
        level = whole.copy()
        level.data = whole.data.copy()
        bpy.context.collection.objects.link(level)
        decimate(level, limit)
        levels.append(level)
    # Con su malla: si queda en memoria, la nueva se guarda como «LOD0.001».
    bpy.data.meshes.remove(whole.data)
    for i, level in enumerate(levels):
        level.name = level.data.name = f"LOD{i}"
    return levels


def unwrap(objs):
    for o, share in zip(objs, SHARE):
        o.data.uv_layers.new(name="atlas")
        together([o], lambda: (bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=0, area_weight=0.3, scale_to_bounds=False), bpy.ops.uv.average_islands_scale()))
        uv = np.empty(len(o.data.loops) * 2, np.float32)
        o.data.uv_layers[0].data.foreach_get("uv", uv)
        # De lamina a metros: los tres arrancan con la misma medida, y de ahi lo que le toca a cada uno.
        o.data.calc_loop_triangles()
        corners = uv.reshape(-1, 2)[np.array([t.loops[:] for t in o.data.loop_triangles])]
        (ax, ay), (bx, by) = (corners[:, 1] - corners[:, 0]).T, (corners[:, 2] - corners[:, 0]).T
        flat, real = np.abs(ax * by - ay * bx).sum() / 2, sum(t.area for t in o.data.loop_triangles)
        o.data.uv_layers[0].data.foreach_set("uv", uv * math.sqrt(real / flat) * share)
    together(objs, lambda: bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY" if not STONE else "CARDINAL", scale=True, margin_method="FRACTION", margin=0.0025, shape_method="CONCAVE"))


def bake(low, farther, kind, pick=None):
    """Lo que el original muestra delante de cada punto de `low`, a `OVER` veces la lamina final."""
    side = SIZE * OVER
    image = bpy.data.images.new("bake", side, side, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.zeros(side * side * 4, np.float32))
    nt = low.data.materials[0].node_tree
    target = nt.nodes.new("ShaderNodeTexImage")
    target.image = image
    nt.nodes.active = target
    undo = []
    for mat in high.data.materials if kind == "EMIT" else []:
        tree = mat.node_tree
        out = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
        undo.append((tree, out, out.inputs["Surface"].links[0].from_socket))
        glow = tree.nodes.new("ShaderNodeEmission")
        socket = pick and next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED").inputs[pick]
        if socket and socket.links:
            tree.links.new(socket.links[0].from_socket, glow.inputs["Color"])
        elif socket:
            value = socket.default_value
            glow.inputs["Color"].default_value = tuple(value) if hasattr(value, "__len__") else (value, value, value, 1)
        else:
            glow.inputs["Color"].default_value = (1, 1, 1, 1)
        tree.links.new(glow.outputs[0], out.inputs["Surface"])
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    reach = REACH * farther
    bpy.ops.object.bake(type=kind, margin=0, use_clear=False, use_selected_to_active=True, cage_extrusion=reach, max_ray_distance=reach * 2.5)
    data = pixels(image)[..., :3].copy()
    nt.nodes.remove(target)
    bpy.data.images.remove(image)
    for tree, out, old in undo:
        tree.links.new(old, out.inputs["Surface"])
    return data


def own(low, kind):
    """De la propia malla liviana, punto por punto: donde esta (`Position`, en metros), hacia donde mira (`Normal`) o cuanto cielo ve (`AO`)."""
    side = SIZE * OVER
    image = bpy.data.images.new("own", side, side, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.zeros(side * side * 4, np.float32))
    nt = low.data.materials[0].node_tree
    target, glow, geo = (nt.nodes.new(n) for n in ("ShaderNodeTexImage", "ShaderNodeEmission", "ShaderNodeNewGeometry"))
    move = nt.nodes.new("ShaderNodeVectorMath")
    move.operation = "MULTIPLY_ADD"
    k = 1 / 40 if kind == "Position" else 0.5
    move.inputs[1].default_value, move.inputs[2].default_value = (k,) * 3, (0.5,) * 3
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    old = out.inputs["Surface"].links[0].from_socket
    if kind != "AO":
        nt.links.new(geo.outputs[kind], move.inputs[0])
        nt.links.new(move.outputs[0], glow.inputs["Color"])
        nt.links.new(glow.outputs[0], out.inputs["Surface"])
    target.image = image
    nt.nodes.active = target
    for o in (high, *lows):
        o.hide_render = o != low
    only(low)
    sc.cycles.samples = 8 if kind == "AO" else 1
    bpy.ops.object.bake(type="AO" if kind == "AO" else "EMIT", margin=0, use_clear=False)
    data = pixels(image).copy()
    nt.links.new(old, out.inputs["Surface"])
    for node in (target, glow, geo, move):
        nt.nodes.remove(node)
    bpy.data.images.remove(image)
    for o in (high, *lows):
        o.hide_render = False
    return data[..., 0] if kind == "AO" else (data[..., :3] - 0.5) * (40 if kind == "Position" else 2)


def petrify(rgb, rough, normal, known, place, facing, sky):
    """La piedra del original con el gris, el liquen, la humedad y el grano de la del mundo, que es la del terreno."""
    tile = bpy.data.images.load(STONE["tile"])
    tile = linear(pixels(tile)[..., :3]).astype(np.float32)
    p, n, ao = place[known], facing[known], np.clip(sky[known], 0, 1)
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-5)
    color = weathered(unlit(rgb[known], n), p, n, ao, STONE["grey"], STONE["keep"], STONE["contrast"])
    broad, fine = luma(cast(tile, p, n, 2.6)), luma(cast(tile, p, n, 0.95, shift=0.31))
    grit = np.clip(broad / broad.mean() * 0.5 + fine / fine.mean() * 0.5, 0.35, 2.2)
    color = color * np.power(grit, STONE["grain"])[:, None]
    rgb[known] = np.clip(color * STONE["level"] / color.mean() if "level" in STONE else color, 0.004, 0.8)
    height = np.zeros(known.shape, np.float32)
    height[known] = 0.014 * STONE["grain"] * (grit - 1)
    du, dv = slope(height, place, known)
    normal[..., 0] -= np.clip(du, -1, 1)
    normal[..., 1] -= np.clip(dv, -1, 1)
    return np.where(known, 0.25 + 0.75 * sky, 1), np.clip(rough, 0.62, 1)


def shrink(data, known):
    """De la lamina grande a la final, y el color estirado mas alla de cada isla."""
    w = known.reshape(SIZE, OVER, SIZE, OVER).sum((1, 3))
    small = (data * known[..., None]).reshape(SIZE, OVER, SIZE, OVER, 3).sum((1, 3)) / np.maximum(w, 1)[..., None]
    return bleed(small, w > 0, 12)


reset()
bpy.ops.import_scene.gltf(filepath=SOURCE)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
high = bpy.data.objects["original"]
lows = [bpy.data.objects[f"LOD{i}"] for i in range(3)]
if REMESH:
    for low in lows[1:]:
        bpy.data.meshes.remove(low.data)
    lows = reshape(lows[0])
for mat in high.data.materials:
    mat.use_backface_culling = False
for low in lows:
    only(low)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    kit.shade(low, STONE["crease"] if STONE else 50)
    low.data.materials.clear()
    low.data.materials.append(material(NAME))
unwrap(lows)

sc = bpy.context.scene
sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", 4
sc.world = sc.world or bpy.data.worlds.new("w")
side = SIZE * OVER
known = np.zeros((side, side), bool)
maps = {kind: np.zeros((side, side, 3), np.float32) for kind in ("Base Color", "Roughness", "Metallic", "NORMAL")}
if STONE:
    place, facing, sky, cover = np.zeros((side, side, 3), np.float32), np.zeros((side, side, 3), np.float32), np.ones((side, side), np.float32), np.zeros((side, side), bool)
for low, farther in zip(lows, FARTHER):
    # El fondo queda negro: donde hubo original se sabe horneando blanco.
    hit = bake(low, farther, "EMIT")[..., 0] > 0.25
    for kind, data in maps.items():
        if STONE and kind == "Metallic":
            continue
        data[hit] = (bake(low, farther, "NORMAL") if kind == "NORMAL" else bake(low, farther, "EMIT", kind))[hit]
    known |= hit
    if STONE:
        where = own(low, "Position")
        mine = where[..., 0] > -19.9
        place[mine], facing[mine], sky[mine] = where[mine], own(low, "Normal")[mine], own(low, "AO")[mine]
        cover |= mine
        sc.cycles.samples = 4
normal, sheen, shade = maps["NORMAL"] * 2 - 1, maps["Roughness"][..., 0], np.ones((side, side), np.float32)
if STONE:
    normal[~known] = (0, 0, 1)
    print("TRIS", NAME, "sin original detras", round(1 - float((known & cover).sum()) / float(cover.sum()), 4))
    # Lo que el escaneo no vio se completa con lo de al lado, y la veta del mundo lo cubre igual.
    maps["Base Color"][:], sheen = bleed(maps["Base Color"], known, 24), bleed(maps["Roughness"], known, 24)[..., 0]
    known = cover
    shade, sheen = petrify(maps["Base Color"], sheen, normal, known, place, facing, sky)
normal = shrink(normal, known)
normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-5)
orm = np.stack([shade, sheen, maps["Metallic"][..., 0]], 2)
save_pixels(to_srgb(np.clip(shrink(maps["Base Color"] * TINT, known), 0, 1)), os.path.join(OUT, f"{NAME}.color.png"))
save_pixels(normal * 0.5 + 0.5, os.path.join(OUT, f"{NAME}.normal.png"), "Non-Color")
save_pixels(np.clip(shrink(orm, known), 0, 1), os.path.join(OUT, f"{NAME}.orm.png"), "Non-Color")
print("TRIS", NAME, "original", triangles(high), "niveles", [triangles(o) for o in lows], "lamina ocupada", round(float(known.mean()), 2))
bpy.data.objects.remove(high)
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
