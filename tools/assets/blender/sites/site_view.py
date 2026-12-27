"""Láminas de cualquier sitio con luz de día, para mirarlo sin abrir el juego. Lee el modelo crudo que deja `src/sites.ts`.

  blender -b --factory-startup -P site_view.py -- <sitio.glb crudo> <assets/models/sites/textures/1k> <carpeta> vista:px,py,pz:tx,ty,tz:lente …

Cámara y punto mirado en los ejes del juego (x derecha, y arriba, el frente hacia -Z). `lente` en mm (24 = gran angular). Con
`mar` como última palabra dibuja el agua a y = -1,2 y la orilla en z = 10. `choque:archivo.blood` dibuja las cajas de choque en rojo.
"""
import math
import os
import re
import sys

import bpy
from mathutils import Vector

GLB, TEX, OUT, *WANT = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
for o in list(sc.objects):
    if o.type == "MESH" and "LOD1" in o.name:
        bpy.data.objects.remove(o)


def image(name, kind, data=False):
    path = os.path.join(TEX, f"{name}_{kind}.webp")
    if not os.path.exists(path):
        return None
    img = bpy.data.images.load(path, check_existing=True)
    if data:
        img.colorspace_settings.name = "Non-Color"
    return img


for mat in bpy.data.materials:
    mat.use_nodes = True
    n, l = mat.node_tree.nodes, mat.node_tree.links
    if any(x.type == "TEX_IMAGE" and x.image for x in n):
        continue
    n.clear()
    out, bsdf = n.new("ShaderNodeOutputMaterial"), n.new("ShaderNodeBsdfPrincipled")
    l.new(bsdf.outputs[0], out.inputs[0])
    bsdf.inputs["Roughness"].default_value = 0.8
    if mat.name == "lamp_glow":
        bsdf.inputs["Emission Color"].default_value = (1, 0.55, 0.2, 1)
        bsdf.inputs["Emission Strength"].default_value = 8
        continue
    col, mix = n.new("ShaderNodeVertexColor"), n.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1
    l.new(col.outputs[0], mix.inputs[7])
    l.new(mix.outputs[2], bsdf.inputs["Base Color"])
    color = image(mat.name, "color")
    if color:
        tex = n.new("ShaderNodeTexImage")
        tex.image = color
        l.new(tex.outputs[0], mix.inputs[6])
        if mat.name == "glass_dirty":
            l.new(tex.outputs[1], bsdf.inputs["Alpha"])
    else:
        print("SIN TEXTURA", mat.name)
        mix.inputs[6].default_value = (0.5, 0.5, 0.5, 1)
    bump = image(mat.name, "normal", True)
    if bump:
        tex, nm = n.new("ShaderNodeTexImage"), n.new("ShaderNodeNormalMap")
        tex.image = bump
        l.new(tex.outputs[0], nm.inputs["Color"])
        l.new(nm.outputs[0], bsdf.inputs["Normal"])


def plain(name, color, rough=0.95):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*color, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = rough
    return m


def slab(name, rows, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x, -z, y) for x, y, z in rows], [], [(0, 1, 2, 3)])
    mesh.materials.append(mat)
    sc.collection.objects.link(bpy.data.objects.new(name, mesh))


sea = "mar" in WANT
grass, sand = plain("pasto", (0.10, 0.105, 0.05)), plain("arena", (0.24, 0.2, 0.14))
if sea:
    slab("tierra", [(-200, 0, -200), (200, 0, -200), (200, 0, 2), (-200, 0, 2)], sand)
    slab("playa", [(-200, 0, 2), (200, 0, 2), (200, -1.2, 10), (-200, -1.2, 10)], sand)
    slab("fondo", [(-200, -1.2, 10), (200, -1.2, 10), (200, -8, 100), (-200, -8, 100)], sand)
    slab("agua", [(-200, -1.2, 9), (200, -1.2, 9), (200, -1.2, 300), (-200, -1.2, 300)], plain("agua", (0.02, 0.06, 0.08), 0.15))
else:
    slab("tierra", [(-300, 0, -300), (300, 0, -300), (300, 0, 300), (-300, 0, 300)], grass)
for w in WANT:
    if not w.startswith("choque:"):
        continue
    red = plain("choque", (0.9, 0.05, 0.05))
    red.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.45
    text = open(w[7:], encoding="utf-8").read()
    body = re.search(r"_BOXES: .*?= \[(.*?)\n\]\n", text, re.S).group(1)
    for row in re.findall(r"\[([^\[\]]+)\]", body):
        x, y, z, hx, hy, hz, yaw = [float(v) for v in row.split(",")]
        bpy.ops.mesh.primitive_cube_add(size=2, location=(x, -z, y), rotation=(0, 0, yaw))
        cube = bpy.context.object
        cube.scale = (hx + 0.01, hz + 0.01, hy + 0.01)
        cube.data.materials.append(red)
    for row in re.findall(r"\[([^\[\]]+)\]", re.search(r"_SPOTS: .*?= \[(.*?)\n?\]\n", text, re.S).group(1)):
        x, y, z, yaw, *_ = [float(v) for v in row.split(",")]
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -z, y + 0.4), rotation=(0, 0, yaw))
        bpy.context.object.scale = (1.1, 0.8, 0.8)
        bpy.context.object.data.materials.append(plain("botin", (0.05, 0.7, 0.1)))

sc.world = bpy.data.worlds.new("cielo")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.62, 0.78, 1)
sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
sun = bpy.data.objects.new("sol", bpy.data.lights.new("sol", "SUN"))
sun.data.energy, sun.data.angle, sun.data.color = 3.4, 0.02, (1, 0.94, 0.85)
sun.rotation_euler = (math.radians(48), 0, math.radians(-40))
sc.collection.objects.link(sun)
sc.render.engine = "BLENDER_EEVEE_NEXT"
sc.eevee.taa_render_samples = 16
sc.render.resolution_x, sc.render.resolution_y = 1280, 720
sc.render.image_settings.file_format = "JPEG"
sc.view_settings.view_transform = "AgX"
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.clip_start = 0.05
os.makedirs(OUT, exist_ok=True)
for w in WANT:
    if w == "mar" or w.startswith("choque:"):
        continue
    name, p, t, lens = w.split(":")
    p, t = [Vector((v[0], -v[2], v[1])) for v in ([float(k) for k in q.split(",")] for q in (p, t))]
    cam.location = p
    cam.rotation_euler = (t - p).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = float(lens)
    sc.render.filepath = os.path.join(OUT, f"{name}.jpg")
    bpy.ops.render.render(write_still=True)
    print("LISTO", name)
