"""Láminas de la base de radar con luz nublada, para compararla con la referencia sin abrir el juego.

  blender -b -P radar_base_view.py -- <radar_base.blend> <carpeta de texturas <material>_color.webp> <carpeta de salida> [vista...]
"""
import math
import os
import sys

import bpy
from mathutils import Vector

BLEND, TEX, OUT, *WANT = sys.argv[sys.argv.index("--") + 1:]
RAW = os.path.dirname(BLEND)
# Cámara, punto mirado (ejes del juego: x, y, z) y distancia focal (mm sobre 36).
VIEWS = {
    "lamina": ((2.0, 1.75, -63.0), (1.0, 4.6, 0.0), 26),
    "boca": ((-4.5, 1.8, -42.0), (-4.2, 1.9, -29.0), 24),
    "antena": ((-9.0, 7.0, 2.0), (3.0, 12.0, 23.0), 24),
    "casilla": ((15.0, 6.4, 1.0), (19.5, 6.4, 13.0), 24),
    "sala": ((-7.0, 1.7, -20.0), (-9.5, 1.3, -13.5), 17),
}
bpy.ops.wm.open_mainfile(filepath=BLEND, load_ui=False)
sc = bpy.context.scene
for o in sc.objects:
    o.hide_render = not o.name.endswith("LOD0")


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
    bsdf.inputs["Roughness"].default_value = 0.8
    if mat.name == "lamp_glow":
        bsdf.inputs["Emission Color"].default_value = (1, 0.55, 0.2, 1)
        bsdf.inputs["Emission Strength"].default_value = 14
        continue
    col, mix = n.new("ShaderNodeVertexColor"), n.new("ShaderNodeMix")
    col.layer_name = "Col"
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1
    l.new(col.outputs[0], mix.inputs[7])
    l.new(mix.outputs[2], bsdf.inputs["Base Color"])
    path = find(mat.name, "color")
    if path:
        tex = n.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path, check_existing=True)
        l.new(tex.outputs[0], mix.inputs[6])
        if mat.name == "radar_fence":
            l.new(tex.outputs[1], bsdf.inputs["Alpha"])
    else:
        print("SIN TEXTURA", mat.name)
        mix.inputs[6].default_value = (0.5, 0.5, 0.5, 1)
    path = find(mat.name, "normal")
    if path:
        tex, nm = n.new("ShaderNodeTexImage"), n.new("ShaderNodeNormalMap")
        tex.image = bpy.data.images.load(path, check_existing=True)
        tex.image.colorspace_settings.name = "Non-Color"
        l.new(tex.outputs[0], nm.inputs["Color"])
        l.new(nm.outputs[0], bsdf.inputs["Normal"])

ground = bpy.data.meshes.new("ground")
ground.from_pydata([(-300, -300, 0), (300, -300, 0), (300, 300, 0), (-300, 300, 0)], [], [(0, 1, 2, 3)])
sc.collection.objects.link(bpy.data.objects.new("ground", ground))
m = bpy.data.materials.new("ground")
m.use_nodes = True
m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.05, 0.028, 1)
m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
ground.materials.append(m)
sc.world = bpy.data.worlds.new("sky")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.58, 0.66, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.data.angle = 1.1, 0.6
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
sc.collection.objects.link(sun)
for (x, y, z), e in (((-5.6, 2.4, -30.0), 160), ((-5.5, 2.0, -22.0), 60), ((-8.8, 2.0, -17.5), 90)):
    lamp = bpy.data.objects.new("lamp", bpy.data.lights.new("lamp", "POINT"))
    lamp.location, lamp.data.energy, lamp.data.color = (x, -z, y), e, (1, 0.55, 0.24)
    sc.collection.objects.link(lamp)
sc.render.engine = "BLENDER_EEVEE_NEXT"
sc.eevee.taa_render_samples = 12
sc.render.resolution_x, sc.render.resolution_y = 1600, 900
sc.render.image_settings.file_format = "JPEG"
sc.view_settings.view_transform = "AgX"
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.clip_start = 0.05
os.makedirs(OUT, exist_ok=True)
for name in WANT or VIEWS:
    p, t, f = VIEWS[name]
    p, t = Vector((p[0], -p[2], p[1])), Vector((t[0], -t[2], t[1]))
    cam.location = p
    cam.rotation_euler = (t - p).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = f
    sc.render.filepath = os.path.join(OUT, f"blender_{name}.jpg")
    bpy.ops.render.render(write_still=True)
    print("LISTO", name)
