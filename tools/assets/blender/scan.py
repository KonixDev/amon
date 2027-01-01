"""Pinta con el color y el relieve de un original de afuera las mallas livianas que dejo `externo.ts` (`LOD0..2`, sin lamina).

Las tres se despliegan en la misma lamina, cada una con su lugar, y se hornean por separado: ningun nivel hereda recortes rotos de otro."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import kit
from common import bleed, cli, export, material, only, pixels, reset, save_pixels, to_srgb, triangles

SOURCE, OUT, NAME, SIZE, REACH, TINT = cli()
SIZE, REACH = int(SIZE), float(REACH)
TINT = np.array([float(n) for n in TINT.split(",")], np.float32)
# Cuanta lamina le toca a cada nivel, por metro, y cuanto mas lejos se busca el original.
SHARE, FARTHER = (1, 0.45, 0.3), (1, 1.6, 3)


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
    together(objs, lambda: bpy.ops.uv.pack_islands(rotate=True, rotate_method="ANY", scale=True, margin_method="FRACTION", margin=0.0025, shape_method="CONCAVE"))


def bake(low, farther, kind, pick=None):
    """Lo que el original muestra delante de cada punto de `low`, al doble de la lamina final."""
    side = SIZE * 2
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


def shrink(data, known):
    """De la lamina doble a la final, y el color estirado mas alla de cada isla."""
    w = known.reshape(SIZE, 2, SIZE, 2).sum((1, 3))
    small = (data * known[..., None]).reshape(SIZE, 2, SIZE, 2, 3).sum((1, 3)) / np.maximum(w, 1)[..., None]
    return bleed(small, w > 0, 12)


reset()
bpy.ops.import_scene.gltf(filepath=SOURCE)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
high = bpy.data.objects["original"]
lows = [bpy.data.objects[f"LOD{i}"] for i in range(3)]
for mat in high.data.materials:
    mat.use_backface_culling = False
for low in lows:
    only(low)
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    kit.shade(low, 50)
    low.data.materials.clear()
    low.data.materials.append(material(NAME))
unwrap(lows)

sc = bpy.context.scene
sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", 4
sc.world = sc.world or bpy.data.worlds.new("w")
known = np.zeros((SIZE * 2, SIZE * 2), bool)
maps = {kind: np.zeros((SIZE * 2, SIZE * 2, 3), np.float32) for kind in ("Base Color", "Roughness", "Metallic", "NORMAL")}
for low, farther in zip(lows, FARTHER):
    # El fondo queda negro: donde hubo original se sabe horneando blanco.
    hit = bake(low, farther, "EMIT")[..., 0] > 0.25
    for kind, data in maps.items():
        data[hit] = (bake(low, farther, "NORMAL") if kind == "NORMAL" else bake(low, farther, "EMIT", kind))[hit]
    known |= hit
normal = shrink(maps["NORMAL"] * 2 - 1, known)
normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-5)
orm = np.stack([np.ones((SIZE, SIZE), np.float32), shrink(maps["Roughness"], known)[..., 0], shrink(maps["Metallic"], known)[..., 0]], 2)
save_pixels(to_srgb(np.clip(shrink(maps["Base Color"] * TINT, known), 0, 1)), os.path.join(OUT, f"{NAME}.color.png"))
save_pixels(normal * 0.5 + 0.5, os.path.join(OUT, f"{NAME}.normal.png"), "Non-Color")
save_pixels(np.clip(orm, 0, 1), os.path.join(OUT, f"{NAME}.orm.png"), "Non-Color")
print("TRIS", NAME, "original", triangles(high), "niveles", [triangles(o) for o in lows], "lamina ocupada", round(float(known.mean()), 2))
bpy.data.objects.remove(high)
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
