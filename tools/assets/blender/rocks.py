"""Rocas: escaneo CC0 -> tres niveles, con el detalle horneado en el mapa de normales."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from common import cli, decimate, duplicate, export, join_all, only, pixels, reset, save_pixels, triangles, weld

SRC, OUT, NAME = cli()

# Origen, alto total en metros, parte enterrada (y = 0 es el piso) y veta de los nodos:
# color lineal, metal, rugosidad y umbral de cobertura (mas alto = menos veta).
ROCKS = {
    "rock_small": dict(source="namaqualand_boulder_05", height=0.62, sink=0.18),
    "rock_medium": dict(source="boulder_01", height=1.55, sink=0.27),
    "rock_large": dict(source="namaqualand_boulder_04", height=3.0, sink=0.06),
    "stone_node": dict(source="namaqualand_boulder_06", height=1.45, sink=0.16, vein=((0.50, 0.50, 0.48), 0.0, 0.6, 0.60), base=0.62),
    "metal_node": dict(source="namaqualand_boulder_03", height=1.4, sink=0.08, vein=((0.29, 0.088, 0.030), 0.25, 0.6, 0.555), base=0.5),
    "sulfur_node": dict(source="namaqualand_boulder_02", height=1.2, sink=0.05, vein=((0.62, 0.50, 0.085), 0.0, 0.75, 0.575), base=0.6),
}
SIZE = 1024
spec = ROCKS[NAME]


def scan_map(nt, *keys):
    """El importador nombra el mapa ARM a veces `_arm` y a veces `_rough`."""
    return next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and any(k in n.image.name for k in keys))


def bake(obj, kind, high=None):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    sc.render.bake.margin = 8
    image = bpy.data.images.new(kind, SIZE, SIZE, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    nt = obj.data.materials[0].node_tree
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = image
    nt.nodes.active = node
    only(obj)
    if high:
        high.select_set(True)
        size = max(obj.dimensions)
        bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=size * 0.03, max_ray_distance=size * 0.08, margin=8)
    else:
        bpy.ops.object.bake(type=kind, margin=8)
    data = pixels(image).copy()
    nt.nodes.remove(node)
    return data[..., :3]


def vein_material(mat, spec):
    """Vetas en 3D (sin costuras de uv): bandas finas de ruido deformado, solo en parte de la roca."""
    color, metal, rough, cover = spec["vein"]
    nt = mat.node_tree
    N, L = nt.nodes.new, nt.links.new
    base = scan_map(nt, "diff")
    arm = scan_map(nt, "arm", "rough")
    coord = N("ShaderNodeNewGeometry")
    # Bandas: cerca de 0.5 del ruido; manchas: ruido grande que elige donde hay veta.
    noise, patch = N("ShaderNodeTexNoise"), N("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 2.6, 6
    noise.inputs["Distortion"].default_value = 1.1
    patch.inputs["Scale"].default_value, patch.inputs["Detail"].default_value = 1.7, 4
    L(coord.outputs["Position"], noise.inputs["Vector"])
    L(coord.outputs["Position"], patch.inputs["Vector"])

    def math(op, a, b=None):
        n = N("ShaderNodeMath")
        n.operation = op
        L(a, n.inputs[0])
        if isinstance(b, (int, float)):
            n.inputs[1].default_value = b
        elif b is not None:
            L(b, n.inputs[1])
        return n.outputs[0]

    def ramp(value, low, high, invert=False):
        n = N("ShaderNodeMapRange")
        n.interpolation_type = "SMOOTHSTEP"
        n.inputs["From Min"].default_value, n.inputs["From Max"].default_value = low, high
        if invert:
            n.inputs["To Min"].default_value, n.inputs["To Max"].default_value = 1, 0
        L(value, n.inputs["Value"])
        return n.outputs["Result"]
    line = ramp(math("ABSOLUTE", math("SUBTRACT", noise.outputs["Fac"], 0.5)), 0.018, 0.05, True)
    blob = ramp(patch.outputs["Fac"], cover, cover + 0.13)
    mask = math("MAXIMUM", line, blob)
    grey = N("ShaderNodeRGBToBW")
    L(base.outputs["Color"], grey.inputs[0])

    def mix(factor, a, b, mode="MIX"):
        n = N("ShaderNodeMix")
        n.data_type, n.blend_type = "RGBA", mode
        for value, socket in ((factor, n.inputs["Factor"]), (a, n.inputs[6]), (b, n.inputs[7])):
            if isinstance(value, (int, float)):
                socket.default_value = value
            elif isinstance(value, tuple):
                socket.default_value = (*value, 1)
            else:
                L(value, socket)
        return n.outputs[2]
    dark = mix(1.0, base.outputs["Color"], (spec["base"],) * 3, "MULTIPLY")
    # La veta conserva la luz y sombra del escaneo.
    lum = math("ADD", math("MULTIPLY", grey.outputs[0], 1.6), 0.45)
    tinted = mix(1.0, color, lum, "MULTIPLY")
    final = mix(mask, dark, tinted)
    sep, comb = N("ShaderNodeSeparateColor"), N("ShaderNodeCombineColor")
    L(arm.outputs["Color"], sep.inputs[0])
    L(sep.outputs[0], comb.inputs[0])
    for i, target in ((1, rough), (2, metal)):
        n = N("ShaderNodeMix")
        n.inputs[3].default_value = target
        L(mask, n.inputs[0])
        if i == 1:
            L(sep.outputs[1], n.inputs[2])
        else:
            n.inputs[2].default_value = 0
        L(n.outputs[0], comb.inputs[i])
    return final, comb.outputs[0]


def bake_emit(obj, socket):
    nt = obj.data.materials[0].node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    old = out.inputs["Surface"].links[0].from_socket
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(socket, em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    data = bake(obj, "EMIT")
    nt.links.new(old, out.inputs["Surface"])
    return data


reset()
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, spec["source"], "1k", f"{spec['source']}.gltf"))
high = weld(join_all())
co = np.array([v.co for v in high.data.vertices])
low, top = co.min(0), co.max(0)
scale = spec["height"] / (top[2] - low[2])
center = (low + top) / 2
for v in high.data.vertices:
    v.co = Vector(((v.co.x - center[0]) * scale, (v.co.y - center[1]) * scale, (v.co.z - low[2]) * scale - spec["sink"] * spec["height"]))
high.data.update()
high.name = "high"

lod0 = decimate(duplicate(high, "LOD0"), 5000)
bpy.ops.object.select_all(action="DESELECT")
lod0.data.shade_smooth()
mat = high.data.materials[0].copy()
lod0.data.materials[0] = mat
save_pixels(bake(lod0, "NORMAL", high), os.path.join(OUT, f"{NAME}.normal.png"), "Non-Color")

nt = mat.node_tree
if "vein" in spec:
    color, orm = vein_material(mat, spec)
else:
    color = scan_map(nt, "diff").outputs["Color"]
    orm = scan_map(nt, "arm", "rough").outputs["Color"]
rgb = np.clip(bake_emit(lod0, color), 0, 1)
rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.maximum(rgb, 1e-6) ** (1 / 2.4) - 0.055)
# Paleta fria: los escaneos son del desierto y tiran a naranja.
if "vein" not in spec:
    grey = rgb.mean(axis=2, keepdims=True)
    rgb = grey + (rgb - grey) * 0.25
else:
    grey = rgb.mean(axis=2, keepdims=True)
    strong = np.clip((rgb.max(2, keepdims=True) - rgb.min(2, keepdims=True)) * 4 - 0.6, 0, 1)
    rgb = grey + (rgb - grey) * (0.3 + 0.7 * strong)
save_pixels(rgb, os.path.join(OUT, f"{NAME}.color.png"))
save_pixels(bake_emit(lod0, orm), os.path.join(OUT, f"{NAME}.orm.png"), "Non-Color")

final = bpy.data.materials.new(NAME)
lod0.data.materials[0] = final
lod1 = decimate(duplicate(lod0, "LOD1"), 1200)
lod2 = decimate(duplicate(lod0, "LOD2"), 250)
bpy.data.objects.remove(high)
print("TRIS", NAME, [triangles(o) for o in (lod0, lod1, lod2)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
