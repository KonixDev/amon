"""Iconos de lo que deja un animal: carne cruda, cuero y grasa. Forma y materiales por codigo, con la luz de los demas iconos."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector, noise
from common import Builder, cli, only, reset

_, OUT, *_ = cli()


def link(tree, a, b):
    tree.links.new(a, b)


def look(name, build, rough, bump=0.0, grain=40.0, soft=0.0, shine=0.4):
    """Material: `build(tree, coordenadas)` devuelve la salida de color."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    place = tree.nodes.new("ShaderNodeTexCoord").outputs["Object"]
    link(tree, build(tree, place), shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Specular IOR Level"].default_value = shine
    if soft:
        shader.inputs["Subsurface Weight"].default_value = 0.35
        shader.inputs["Subsurface Radius"].default_value = (soft, soft * 0.35, soft * 0.2)
    if bump:
        rock = tree.nodes.new("ShaderNodeTexNoise")
        rock.inputs["Scale"].default_value, rock.inputs["Detail"].default_value = grain, 8
        lift = tree.nodes.new("ShaderNodeBump")
        lift.inputs["Strength"].default_value, lift.inputs["Distance"].default_value = bump, 0.02
        link(tree, place, rock.inputs["Vector"])
        link(tree, rock.outputs[0], lift.inputs["Height"])
        link(tree, lift.outputs[0], shader.inputs["Normal"])
    return mat


def ramp(tree, source, *stops):
    node = tree.nodes.new("ShaderNodeValToRGB")
    while len(node.color_ramp.elements) < len(stops):
        node.color_ramp.elements.new(0.5)
    for element, (at, color) in zip(node.color_ramp.elements, stops):
        element.position, element.color = at, (*color, 1)
    link(tree, source, node.inputs[0])
    return node.outputs[0]


def clouds(tree, place, scale, detail=6, stretch=None, warp=0.0):
    node = tree.nodes.new("ShaderNodeTexNoise")
    node.inputs["Scale"].default_value, node.inputs["Detail"].default_value, node.inputs["Distortion"].default_value = scale, detail, warp
    if stretch:
        turn = tree.nodes.new("ShaderNodeMapping")
        turn.inputs["Scale"].default_value = stretch
        link(tree, place, turn.inputs["Vector"])
        place = turn.outputs[0]
    link(tree, place, node.inputs["Vector"])
    return node.outputs[0]


def blend(tree, factor, a, b):
    node = tree.nodes.new("ShaderNodeMix")
    node.data_type = "RGBA"
    link(tree, factor, node.inputs["Factor"])
    for value, slot in ((a, 6), (b, 7)):
        if isinstance(value, tuple):
            node.inputs[slot].default_value = (*value, 1)
        else:
            link(tree, value, node.inputs[slot])
    return node.outputs[2]


def smooth(obj, levels=2):
    obj.data.shade_smooth()
    mod = obj.modifiers.new("s", "SUBSURF")
    mod.levels = mod.render_levels = levels
    return obj


def steak(cooked=False):
    def outline(a, k=1.0):
        # Bife ancho de un lado, con cintura y cola.
        r = 1.0 + 0.16 * math.cos(a - 0.5) + 0.15 * math.cos(2 * a + 0.9) + 0.07 * math.sin(3 * a) + 0.025 * math.sin(7 * a)
        return Vector((math.cos(a) * r * 1.18 * k, math.sin(a) * r * 0.80 * k, 0))

    def flesh(tree, place):
        deep = ramp(tree, clouds(tree, place, 3.2, 5), *(((0.3, (0.060, 0.022, 0.010)), (0.7, (0.20, 0.075, 0.028))) if cooked else ((0.3, (0.27, 0.012, 0.014)), (0.7, (0.50, 0.035, 0.035)))))
        grain = ramp(tree, clouds(tree, place, 9, 6, (1.0, 5.0, 1.0)), (0.35, (0.70, 0.62, 0.62)), (0.65, (1.0, 1.0, 1.0)))
        mixed = tree.nodes.new("ShaderNodeMix")
        mixed.data_type, mixed.blend_type = "RGBA", "MULTIPLY"
        mixed.inputs["Factor"].default_value = 1
        link(tree, deep, mixed.inputs[6])
        link(tree, grain, mixed.inputs[7])
        veins = ramp(tree, clouds(tree, place, 3.6, 3, (1.0, 2.2, 1.0), 1.6), (0.475, (0, 0, 0)), (0.50, (0.8, 0.8, 0.8)), (0.525, (0, 0, 0)))
        return blend(tree, veins, mixed.outputs[2], (0.34, 0.17, 0.07) if cooked else (0.80, 0.58, 0.50))

    meat = look("carne", flesh, 0.30, 0.35, 16, 0.10, 0.5)
    fat = look("borde", lambda t, p: ramp(t, clouds(t, p, 7), *(((0.3, (0.24, 0.10, 0.035)), (0.7, (0.55, 0.30, 0.11))) if cooked else ((0.3, (0.80, 0.62, 0.47)), (0.7, (0.92, 0.82, 0.68))))), 0.42, 0.3, 14, 0.12, 0.45)
    bone = look("hueso", lambda t, p: ramp(t, clouds(t, p, 22), (0.35, (0.60, 0.45, 0.34)), (0.65, (0.88, 0.80, 0.68))), 0.6, 0.5, 40)
    N, high = 96, 0.17

    def slab(name, mat, grow, rows):
        b = Builder()
        rings = []
        for k, z in rows:
            rings.append([b.vert(outline(2 * math.pi * i / N, k * grow) + Vector((0, 0, z + 0.03 * math.sin(4 * math.pi * i / N))), (0, 0), (0, 0, 1)) for i in range(N)] )
        for r, s in zip(rings, rings[1:]):
            for i in range(N):
                b.face((r[i], r[(i + 1) % N], s[(i + 1) % N], s[i]))
        for ring, z, flip in ((rings[0], rows[0][1], True), (rings[-1], rows[-1][1], False)):
            c = b.vert((0, 0, z), (0, 0), (0, 0, 1))
            for i in range(N):
                f = (ring[i], ring[(i + 1) % N], c)
                b.face(f[::-1] if flip else f)
        obj = b.build(name, [mat.name])
        obj.data.materials.clear()
        obj.data.materials.append(mat)
        for v in obj.data.vertices:
            v.co += Vector((0, 0, 1)) * 0.05 * noise.noise(v.co * 1.7)
        if obj.data.has_custom_normals:
            only(obj)
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        return smooth(obj)

    slab("grasa", fat, 1.0, [(0.90, -high), (0.98, -high * 0.8), (1.0, 0), (0.99, high * 0.62), (0.95, high * 0.92), (0.90, high)])
    slab("carne", meat, 0.90, [(0.5, high * 0.9), (0.99, high * 0.95), (1.0, high * 1.10), (0.96, high * 1.22), (0.8, high * 1.27), (0.4, high * 1.28)])
    if cooked:
        # Marcas de la parrilla.
        coal = look("marca", lambda t, p: ramp(t, clouds(t, p, 12), (0.3, (0.010, 0.006, 0.004)), (0.7, (0.030, 0.014, 0.008))), 0.7, 0.3, 30)
        for k in range(5):
            x = -0.66 + k * 0.33
            half = 0.80 * 0.72 * math.sqrt(max(0.05, 1 - (x / 1.2) ** 2))
            bpy.ops.mesh.primitive_cube_add(location=(x, 0, high * 1.27), scale=(0.040, half, 0.030), rotation=(0, 0, 0.35))
            bpy.context.object.data.materials.append(coal)
    at = outline(2.75, 0.60)
    for mat, major, z in ((bone, 0.165, high * 1.30),):
        bpy.ops.mesh.primitive_torus_add(location=(at.x, at.y, z), major_radius=major, minor_radius=0.055, major_segments=40)
        bpy.context.object.data.materials.append(mat)
        bpy.context.object.scale = (1.15, 0.95, 0.9)
        bpy.context.object.data.shade_smooth()
    bpy.ops.mesh.primitive_uv_sphere_add(location=(at.x, at.y, high * 1.22), radius=0.15)
    core = bpy.context.object
    core.scale = (1.15, 0.95, 0.35)
    core.data.materials.append(look("tuetano", lambda t, p: ramp(t, clouds(t, p, 14), (0.3, (0.42, 0.08, 0.05)), (0.7, (0.72, 0.42, 0.30))), 0.4, 0.4, 20))
    core.data.shade_smooth()


def hide():
    outside = look("cuero", lambda t, p: ramp(t, clouds(t, p, 5, 8), (0.25, (0.20, 0.085, 0.034)), (0.5, (0.36, 0.17, 0.072)), (0.75, (0.48, 0.255, 0.12))), 0.52, 0.55, 26, 0, 0.45)
    inside = look("carnaza", lambda t, p: ramp(t, clouds(t, p, 9, 8), (0.3, (0.40, 0.25, 0.14)), (0.7, (0.60, 0.42, 0.26))), 0.95, 0.8, 60, 0, 0.1)
    cord = look("tiento", lambda t, p: ramp(t, clouds(t, p, 20), (0.3, (0.05, 0.025, 0.012)), (0.7, (0.12, 0.06, 0.03))), 0.7, 0.4, 30)
    # Enrollado: una espiral a lo largo de X, con las puntas desparejas.
    turns, steps, wide, thick = 3.1, 190, 44, 0.045
    b = Builder()

    def place(s, u, lift):
        a = s * turns * 2 * math.pi
        r = 0.13 + 0.125 * a / (2 * math.pi) + lift + 0.012 * math.sin(a * 2.3)
        ragged = 1.0 + 0.055 * math.sin(s * 37) + 0.05 * math.sin(s * 13 + 1) + 0.03 * math.sin(s * 71)
        x = u * 1.12 * ragged
        r += 0.022 * noise.noise(Vector((x * 2, a * 0.8, 3)))
        # El borde de afuera cae y se apoya.
        flap = max(0.0, s - 0.93) / 0.07
        return Vector((x, math.cos(a) * r + 0.02 * flap, math.sin(a) * r))

    sheets = []
    for lift, flip in ((0.0, False), (thick, True)):
        rows = [[b.vert(place(i / steps, k / wide * 2 - 1, lift), (0, 0), (0, 0, 1)) for k in range(wide + 1)] for i in range(steps + 1)]
        sheets.append(rows)
        for r, q in zip(rows, rows[1:]):
            for k in range(wide):
                f = (r[k], r[k + 1], q[k + 1], q[k])
                b.face(f if flip else f[::-1], 0 if flip else 1)
    low, top = sheets
    for i in range(steps):
        for k, turn in ((0, False), (wide, True)):
            f = (low[i][k], low[i + 1][k], top[i + 1][k], top[i][k])
            b.face(f if turn else f[::-1], 1)
    for i in (0, steps):
        for k in range(wide):
            f = (low[i][k], low[i][k + 1], top[i][k + 1], top[i][k])
            b.face(f if i == 0 else f[::-1], 1)
    obj = b.build("cuero", ["cuero", "carnaza"])
    obj.data.materials.clear()
    for m in (outside, inside):
        obj.data.materials.append(m)
    # Builder deja normales propias (hacia arriba): se recalculan desde las caras.
    only(obj)
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.data.shade_smooth()
    outer = 0.13 + 0.125 * turns + thick
    for x in (-0.42, 0.44):
        for d in (-0.024, 0.026):
            bpy.ops.mesh.primitive_torus_add(location=(x + d, 0, 0), rotation=(0, math.pi / 2, 0.03 * d * 40), major_radius=outer + 0.012, minor_radius=0.021, major_segments=90)
            bpy.context.object.data.materials.append(cord)
            bpy.context.object.data.shade_smooth()
        for tip in ((0.10, 0.26), (-0.09, 0.22)):
            path = [(x, -outer * 0.62, outer * 0.86), (x + tip[0] * 0.6, -outer * 0.86, outer * 0.86), (x + tip[0], -outer * 1.12, outer * 0.86 - tip[1])]
            c = Builder()
            c.tube(path, [0.02, 0.019, 0.013], 8)
            tail = smooth(c.build("punta", ["t"]), 2)
            tail.data.materials.clear()
            tail.data.materials.append(cord)
        bpy.ops.mesh.primitive_uv_sphere_add(location=(x, -outer * 0.64, outer * 0.84), radius=0.048)
        bpy.context.object.data.materials.append(cord)
        bpy.context.object.data.shade_smooth()


def tallow():
    def color(tree, place):
        base = ramp(tree, clouds(tree, place, 2.4, 6), (0.25, (0.80, 0.66, 0.43)), (0.55, (0.93, 0.86, 0.68)), (0.8, (0.97, 0.94, 0.83)))
        red = ramp(tree, clouds(tree, place, 3.3, 4, (1, 2, 1), 1.4), (0.56, (0, 0, 0)), (0.66, (0.55, 0.55, 0.55)))
        return blend(tree, red, base, (0.60, 0.20, 0.15))

    mat = look("grasa", color, 0.34, 0.45, 9, 0.16, 0.5)
    for seed, (x, y, z, size, squash) in enumerate(((0.0, 0.05, 0.40, 0.66, (1.25, 0.95, 0.78)), (-0.78, -0.42, 0.22, 0.43, (1.1, 1.0, 0.72)), (0.72, -0.50, 0.24, 0.46, (1.0, 1.15, 0.74)), (0.16, -0.84, 0.13, 0.26, (1.2, 0.9, 0.7)))):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=6, radius=size)
        lump = bpy.context.object
        shift = Vector((seed * 7.3, seed * 3.1, 1.7))
        for v in lump.data.vertices:
            n = v.co.normalized()
            grow = 1 + 0.24 * noise.noise(n * 1.5 + shift) + 0.12 * noise.noise(n * 3.4 + shift) + 0.03 * noise.noise(n * 9 + shift)
            v.co = Vector(c * k for c, k in zip(n * size * grow, squash))
            v.co.z = max(v.co.z, -size * squash[2] * 0.72)
        lump.location = (x, y, z)
        lump.data.shade_smooth()
        lump.data.materials.append(mat)


VIEWS = {"raw_meat": (steak, 1.5, 28), "roast_meat": (lambda: steak(True), 1.5, 28), "leather": (hide, 0.55, 32), "animal_fat": (tallow, 0.55, 0)}
for name, (make, height, turn) in VIEWS.items():
    reset()
    make()
    bpy.context.view_layer.update()
    pivot = bpy.data.objects.new("p", None)
    bpy.context.scene.collection.objects.link(pivot)
    solid = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in solid:
        o.parent = pivot
    pivot.rotation_euler = (0, 0, math.radians(turn))
    bpy.context.view_layer.update()
    corners = np.array([o.matrix_world @ Vector(c) for o in solid for c in o.bound_box])
    middle, radius = Vector((corners.min(0) + corners.max(0)) / 2), float(np.linalg.norm(corners.max(0) - corners.min(0)) / 2)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device, sc.cycles.samples, sc.cycles.use_denoising = "CPU", 96, True
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.view_settings.view_transform = "Standard"
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.78, 0.84, 0.92, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.42
    for kind, where, power, size in (("AREA", (-1.4, -1.5, 2.2), 105, 1.2), ("AREA", (1.9, 1.2, 1.1), 40, 0.9)):
        lamp = bpy.data.objects.new("l", bpy.data.lights.new("l", kind))
        lamp.data.energy, lamp.data.size = power * radius ** 2, size * radius
        lamp.location = middle + Vector(where) * radius * 1.6
        lamp.rotation_euler = (middle - lamp.location).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(lamp)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    cam.data.angle = math.radians(24)
    cam.location = middle + Vector((0, -1, height)).normalized() * radius * 5.2
    cam.rotation_euler = (middle - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam
    sc.render.image_settings.file_format, sc.render.image_settings.color_mode = "PNG", "RGBA"
    sc.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
