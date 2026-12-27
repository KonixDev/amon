"""Lamina de revision: cada modelo con su LOD0 y su nivel mas lejano al lado, y una persona de 1,8 m."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector

out, person, close, *paths = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


def bounds(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return [min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]


def drop_vertex_color():
    """El color de vertice guarda viento y oclusion: no es un tinte."""
    for mat in bpy.data.materials:
        nodes = mat.node_tree.nodes if mat.use_nodes else []
        bsdf = next((n for n in nodes if n.type == "BSDF_PRINCIPLED"), None)
        tex = next((n for n in nodes if n.type == "TEX_IMAGE" and n.image and "color" in n.image.name), None)
        if bsdf and tex and any(n.type in ("VERTEX_COLOR", "ATTRIBUTE") for n in nodes):
            links = mat.node_tree.links
            links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            if mat.name.startswith(("leaves", "needles")):
                # El azul de su mapa de normales es espesor: aca no sirve. Y el color lo termina el tinte del juego.
                for link in list(bsdf.inputs["Normal"].links):
                    links.remove(link)
                if mat.name.startswith("leaves"):
                    tint = nodes.new("ShaderNodeMix")
                    tint.data_type, tint.blend_type, tint.inputs["Factor"].default_value = "RGBA", "MULTIPLY", 1
                    tint.inputs[7].default_value = (0.66, 0.78, 0.46, 1)
                    links.new(tex.outputs["Color"], tint.inputs[6])
                    links.new(tint.outputs[2], bsdf.inputs["Base Color"])


x, top, gap = 0.0, 0.0, None
for path in paths:
    objs = [o for o in load(path) if o.type == "MESH" and o.name.startswith("LOD")]
    objs.sort(key=lambda o: o.name)
    show = [objs[0]] + ([objs[-1]] if len(objs) > 1 else [])
    for o in objs:
        if o not in show:
            bpy.data.objects.remove(o)
    for o in show:
        if close == "side":
            o.rotation_mode = "XYZ"
            o.rotation_euler = (0, 0, -math.pi / 2)
        bpy.context.view_layer.update()
        lo, hi = bounds(o)
        size = max(hi[0] - lo[0], 0.02)
        gap = gap or size * 0.12
        o.location.x += x - lo[0]
        if close == "side":
            o.location.z -= lo[2]
        x += size + gap
        top = max(top, hi[2] - (lo[2] if close == "side" else 0))
drop_vertex_color()
if person == "1":
    mat = bpy.data.materials.new("ref")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.6, 0.12, 0.05, 1)
    x += 0.3
    for z, r, s in ((0.45, 0.16, (1, 1, 2.8)), (1.15, 0.22, (1, 0.7, 1.7)), (1.66, 0.14, (0.85, 0.9, 1.0))):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=(x, 0, z))
        bpy.context.object.scale = s
        bpy.context.object.data.materials.append(mat)
    x += 0.4
    top = max(top, 1.8)

bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
ground = bpy.data.materials.new("g")
ground.use_nodes = True
ground.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.16, 0.16, 0.14, 1)
bpy.context.object.data.materials.append(ground)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy, sun.data.angle = 4.0, 0.02
sun.rotation_euler = (math.radians(48), 0, math.radians(38))
sc.collection.objects.link(sun)
world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.78, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
sc.world = world
width = x + (gap or 0)
W = 1600
H = max(420, min(1300, int(W * (top * 1.18) / width)))
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
cam.data.sensor_fit = "HORIZONTAL"
cam.data.ortho_scale = max(width, top * 1.18 * W / H)
cam.data.clip_end = 1000
pitch = math.radians(8 if close != "side" else 12)
mid = Vector((width / 2 - gap / 2, 0, top * 0.5))
cam.location = mid + Vector((0, -math.cos(pitch), math.sin(pitch))) * 100
cam.rotation_euler = (math.pi / 2 - pitch, 0, 0)
sc.collection.objects.link(cam)
sc.camera = cam
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 12
sc.cycles.use_denoising = True
sc.cycles.transparent_max_bounces = 48
sc.cycles.max_bounces = 3
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.view_settings.view_transform = "AgX"
sc.view_settings.exposure = 0.3
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 88
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
