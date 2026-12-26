"""Láminas de la estación con luz nublada, para compararla con la referencia sin abrir el juego.

  blender -b -P rail_station_view.py -- <rail_station.blend> <carpeta de texturas <material>_color.webp> <carpeta de salida> [vista...]
"""
import math
import os
import sys

import bpy
from mathutils import Vector

BLEND, TEX, OUT, *WANT = sys.argv[sys.argv.index("--") + 1:]
RAW = os.path.dirname(BLEND)
LOD = 1 if "lod1" in WANT else 0
WANT = [w for w in WANT if w != "lod1"]
# cámara, punto mirado, distancia focal (mm sobre 36)
VIEWS = {
    "lamina": ((-6.2, 21.0, 1.75), (1.6, 0.0, 2.2), 27),
    "anden": ((3.2, 7.9, 2.4), (3.0, -8.0, 1.9), 22),
    "sala": ((7.0, -1.6, 2.4), (9.2, 4.6, 1.75), 18),
    "boleteria": ((9.6, 3.6, 2.4), (8.6, -4.0, 1.7), 19),
    "loco": ((-4.4, -1.6, 1.8), (0.3, -8.2, 2.0), 27),
    "vagon": ((2.6, -13.2, 2.4), (5.6, -18.6, 2.1), 20),
    "fondo": ((18.0, -10.0, 2.2), (8.0, 1.0, 2.4), 24),
    "deposito": ((10.4, 13.0, 1.7), (9.6, 6.0, 1.7), 24),
}

bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False)
sc = bpy.context.scene
for o in sc.objects:
    o.hide_render = not o.name.endswith(f"LOD{LOD}")


def image(nodes, path, data=False):
    node = nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(path, check_existing=True)
    if data:
        node.image.colorspace_settings.name = "Non-Color"
    return node


def find(name, kind):
    for folder, sep in ((TEX, "_"), (RAW, ".")):
        for ext in ("png", "webp", "jpg"):
            path = os.path.join(folder, f"{name}{sep}{kind}.{ext}")
            if os.path.exists(path):
                return path
    return None


for mat in bpy.data.materials:
    mat.use_nodes = True
    n, l = mat.node_tree.nodes, mat.node_tree.links
    n.clear()
    out, bsdf = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeBsdfPrincipled")
    l.new(bsdf.outputs[0], out.inputs[0])
    if mat.name == "lamp_glow":
        bsdf.inputs["Emission Color"].default_value = (1, 0.55, 0.2, 1)
        bsdf.inputs["Emission Strength"].default_value = 14
        continue
    col = n.new("ShaderNodeVertexColor")
    col.layer_name = "Col"
    mix = n.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.clamp_result = False
    l.new(col.outputs[0], mix.inputs[7])
    path = find(mat.name, "color")
    if path:
        l.new(image(n, path).outputs[0], mix.inputs[6])
    else:
        print("SIN TEXTURA", mat.name)
        mix.inputs[6].default_value = (0.5, 0.5, 0.5, 1)
    l.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.75
    path = find(mat.name, "normal")
    if path:
        nm = n.new("ShaderNodeNormalMap")
        l.new(image(n, path, True).outputs[0], nm.inputs["Color"])
        l.new(nm.outputs[0], bsdf.inputs["Normal"])
    path = find(mat.name, "orm")
    if path:
        sep = n.new("ShaderNodeSeparateColor")
        l.new(image(n, path, True).outputs[0], sep.inputs[0])
        l.new(sep.outputs[1], bsdf.inputs["Roughness"])
    if mat.name == "glass_dirty":
        bsdf.inputs["Alpha"].default_value = 0.45
        bsdf.inputs["Roughness"].default_value = 0.25

# suelo provisorio y cielo nublado: en el juego los pone el mundo
ground = bpy.data.meshes.new("ground")
ground.from_pydata([(-300, -300, 0), (300, -300, 0), (300, 300, 0), (-300, 300, 0)], [], [(0, 1, 2, 3)])
g = bpy.data.objects.new("ground", ground)
sc.collection.objects.link(g)
m = bpy.data.materials.new("ground")
m.use_nodes = True
m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.045, 0.05, 0.022, 1)
m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
ground.materials.append(m)
world = bpy.data.worlds.new("sky")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.58, 0.66, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.data.angle, sun.data.color = 1.1, 0.6, (1, 0.93, 0.84)
sun.rotation_euler = (math.radians(52), 0, math.radians(-40))
sc.collection.objects.link(sun)
for p, e in (((3.9, 1.75, 2.85), 170), ((8.4, -1.2, 2.95), 60)):
    lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
    lamp.location, lamp.data.energy, lamp.data.color, lamp.data.shadow_soft_size = p, e, (1, 0.6, 0.28), 0.08
    sc.collection.objects.link(lamp)

sc.render.engine = "BLENDER_EEVEE_NEXT"
sc.eevee.taa_render_samples = 24
sc.eevee.use_raytracing = False
sc.render.resolution_x, sc.render.resolution_y = 1600, 900
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 88
sc.view_settings.view_transform = "AgX"
sc.view_settings.exposure = 0.35
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.clip_start = 0.05
os.makedirs(OUT, exist_ok=True)
for name in WANT or VIEWS:
    p, t, f = VIEWS[name]
    cam.location = p
    cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = f
    sc.render.filepath = os.path.join(OUT, name + ("_lod1" if LOD else "") + ".jpg")
    bpy.ops.render.render(write_still=True)
    print("LISTO", name)
