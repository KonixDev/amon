"""Rocas: escaneos CC0 con liquen -> tres niveles. Cada piedra pasa de la lamina comun a un mapa propio de 2048."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector, noise
from common import cli, decimate, duplicate, export, only, pixels, reset, save_pixels, to_srgb, triangles, weld

SRC, OUT, NAME = cli()
SET = "rock_moss_set_02"

# Piedra del juego de escaneos, medio ancho y alto visible en metros (los del choque de `sim/props.blood`), parte
# enterrada y, en los nodos, la veta: color claro y oscuro (lineales), metal, rugosidad y umbral (mas alto = menos).
ROCKS = {
    "rock_small": dict(scan="rock08", half=0.56, high=0.42, sink=0.14),
    "rock_medium": dict(scan="rock10", half=1.14, high=1.10, sink=0.20),
    "rock_large": dict(scan="rock11", half=1.86, high=2.62, sink=0.35),
    "stone_node": dict(scan="rock12", half=0.98, high=1.18, sink=0.18, vein=((0.56, 0.55, 0.52), (0.32, 0.32, 0.31), 0.0, 0.55, 0.60), base=0.62),
    "metal_node": dict(scan="rock13", half=1.24, high=1.24, sink=0.20, vein=((0.42, 0.155, 0.052), (0.115, 0.036, 0.016), 0.35, 0.42, 0.52), base=0.50),
    "sulfur_node": dict(scan="rock07", half=1.18, high=1.10, sink=0.16, vein=((0.66, 0.52, 0.10), (0.33, 0.235, 0.035), 0.0, 0.62, 0.54), base=0.55),
}
SIZE = 2048
spec = ROCKS[NAME]
# Gris medio, lineal, y cuanto queda del color del escaneo. Las sueltas, gris claro; los nodos, mas oscuros que su veta.
GREY, KEEP = (0.150, 0.45) if "vein" in spec else (0.225, 0.22)
# Grietas y vetas marcadas: cuanto se separa lo oscuro de lo claro.
CONTRAST = 1.35


def bake(obj, socket):
    """Pasa `socket` del material a un mapa nuevo, sobre las uv activas."""
    nt = obj.data.materials[0].node_tree
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(socket, em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    image = bpy.data.images.new("bake", SIZE, SIZE, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    node = nt.nodes.new("ShaderNodeTexImage")
    node.image = image
    nt.nodes.active = node
    only(obj)
    bpy.ops.object.bake(type="EMIT", margin=24)
    data = pixels(image).copy()
    nt.nodes.remove(node)
    return data[..., :3]


def scan_map(nt, *keys):
    return next(n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image and any(k in n.image.name for k in keys))


reset()
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, SET, "2k", f"{SET}.gltf"))
rock = next(o for o in bpy.data.objects if o.type == "MESH" and spec["scan"] in o.name)
for o in [o for o in bpy.data.objects if o != rock]:
    bpy.data.objects.remove(o)
only(rock)
bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
rock = weld(rock)
co = np.array([v.co for v in rock.data.vertices])
low, top = co.min(0), co.max(0)
# A la medida del choque: se acerca lo ancho a lo largo, a mitad de camino.
wide = (top - low)[:2] / 2
fit = np.array([spec["half"] / w for w in wide])
fit = (fit * fit.min()) ** 0.5
rise = (spec["high"] + spec["sink"]) / (top[2] - low[2])
co = (co - np.array([*(low + top)[:2] / 2, low[2]])) * np.array([*fit, rise]) - np.array([0, 0, spec["sink"]])
rock.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
rock.data.update()

# La isla de esta piedra, estirada a todo el mapa.
old = rock.data.uv_layers[0]
uv = np.empty(len(rock.data.loops) * 2, np.float32)
old.data.foreach_get("uv", uv)
uv = uv.reshape(-1, 2)
a, b = uv.min(0), uv.max(0)
print("TRIS", NAME, "isla", (b - a).round(2))
new = rock.data.uv_layers.new(name="Own")
new.data.foreach_set("uv", ((uv - a) / (b - a) * 0.98 + 0.01).astype(np.float32).ravel())
old.active_render = True
rock.data.uv_layers.active = new

sc = bpy.context.scene
sc.render.engine, sc.cycles.device, sc.cycles.samples = "CYCLES", "CPU", 2
nt = rock.data.materials[0].node_tree
diff, arm = scan_map(nt, "diff"), scan_map(nt, "arm", "rough")
bump = scan_map(nt, "nor")
rgb, orm, normal = (bake(rock, n.outputs["Color"]) for n in (diff, arm, bump))
geo = nt.nodes.new("ShaderNodeNewGeometry")
place = bake(rock, geo.outputs["Position"])

grey = rgb.mean(axis=2, keepdims=True)
used = grey[grey > 0.004]
rgb = (rgb * KEEP + grey * (1 - KEEP)) * np.array((1.0, 1.0, 1.0)) * GREY / used.mean()
if "vein" not in spec:
    rgb = GREY * np.power(np.clip(rgb / GREY, 0.02, 6), CONTRAST)
if "vein" in spec:
    light, dark, metal, rough, cover = spec["vein"]
    # Veta en 3D, sin costuras: vetas finas que serpentean y nidos de cristal donde se juntan. Sigue las grietas del escaneo.
    small = place[::4, ::4]
    vein, nest = np.zeros(small.shape[:2], np.float32), np.zeros(small.shape[:2], np.float32)
    seed = Vector((sum(map(ord, NAME)) % 89 * 0.37, 1.7, 4.1))
    for y in range(small.shape[0]):
        for x in range(small.shape[1]):
            p = Vector(small[y, x]) + seed
            q = p + noise.noise_vector(p * 1.9) * 0.30
            band = abs(noise.noise(q * 1.55)) + 0.35 * abs(noise.noise(q * 5.1))
            vein[y, x] = band
            nest[y, x] = noise.fractal(p * 1.25, 1.0, 2.0, 4) * 0.5 + 0.5

    def grow(img):
        h = np.linspace(0, img.shape[0] - 1, SIZE)
        i, f = np.minimum(h.astype(int), img.shape[0] - 2), 0
        f = (h - i)[:, None]
        img = img[i] * (1 - f) + img[i + 1] * f
        f = f.T
        return img[:, i] * (1 - f) + img[:, i + 1] * f
    vein, nest = grow(vein), grow(nest)
    crack = np.clip((1 - orm[..., 0]) * 1.2, 0, 1)
    rough_grain = (rgb.mean(axis=2) / GREY - 1) * 0.05
    line = 1 - np.clip((vein + rough_grain - 0.045 - 0.05 * np.clip(nest - 0.4, 0, 1)) / 0.045, 0, 1)
    blob = np.clip((nest + rough_grain * 1.6 + crack * 0.10 - cover) / 0.05, 0, 1)
    strong = np.clip(np.maximum(line * np.clip((nest - 0.36) * 8, 0, 1), blob), 0, 1)[..., None]
    lum = np.clip(rgb.mean(axis=2, keepdims=True) / GREY, 0.2, 2.2)
    tone = np.array(dark) + (np.array(light) - np.array(dark)) * np.clip(lum - 0.45, 0, 1)
    # La piedra de al lado se tiñe un poco: la veta sale de adentro, no esta pintada encima.
    halo = np.clip((nest + 0.10 - cover) / 0.22, 0, 1)[..., None] * 0.30
    rgb = rgb * spec["base"] / 0.55 * (1 - halo) + rgb * np.array(light) / max(light) * 1.1 * halo
    rgb = rgb * (1 - strong) + tone * (0.55 + 0.45 * lum) * strong
    orm[..., 1] = orm[..., 1] * (1 - strong[..., 0]) + rough * strong[..., 0]
    orm[..., 2] = metal * strong[..., 0]
else:
    orm[..., 2] = 0
save_pixels(to_srgb(rgb), os.path.join(OUT, f"{NAME}.color.png"))
save_pixels(orm, os.path.join(OUT, f"{NAME}.orm.png"), "Non-Color")
save_pixels(normal, os.path.join(OUT, f"{NAME}.normal.png"), "Non-Color")

rock.data.uv_layers.remove(rock.data.uv_layers["Own" if False else old.name])
rock.data.materials[0] = bpy.data.materials.new(NAME)
rock.name = rock.data.name = "LOD0"
lod1 = decimate(duplicate(rock, "LOD1"), 3000)
lod2 = decimate(duplicate(rock, "LOD2"), 600)
for o in (rock, lod1, lod2):
    o.data.shade_smooth()
print("TRIS", NAME, [triangles(o) for o in (rock, lod1, lod2)])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
