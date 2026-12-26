"""Lamina del jugador: un cuadro representativo de cada clip."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy

out, path = sys.argv[sys.argv.index("--") + 1:]
CLIPS = ["idle", "walk", "run", "crouch_idle", "crouch_walk", "jump", "aim", "swing", "hurt", "death"]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = 24
for i, clip in enumerate(CLIPS):
    before = set(bpy.data.objects)
    known = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    rig = next(o for o in new if o.type == "ARMATURE")
    action = next(a for a in bpy.data.actions if a not in known and a.name.split(".")[0] == clip)
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    rig.animation_data.action = action
    rig.animation_data.action_slot = action.slots[0]
    lo, hi = action.frame_range
    # Todos los clips se muestran en el cuadro 10: se corre cada accion.
    at = {"death": hi, "jump": hi, "aim": lo}.get(clip, lo + (hi - lo) * 0.3)
    strip = rig.animation_data.nla_tracks.new().strips.new("s", 1, action)
    strip.action_frame_start, strip.action_frame_end = max(lo, at - 0.01), at + 0.01
    strip.frame_end = 20
    rig.animation_data.action = None
    holder = bpy.data.objects.new("h", None)
    sc.collection.objects.link(holder)
    rig.parent = holder
    holder.location = (i * 1.35, 0, 0)
    holder.rotation_euler = (0, 0, math.radians(180 + 38))
    for o in new:
        if o.type == "MESH" and o.parent != rig:
            bpy.data.objects.remove(o)
sc.frame_set(10)
bpy.ops.mesh.primitive_plane_add(size=100)
g = bpy.data.materials.new("g")
g.use_nodes = True
g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.2, 0.2, 0.18, 1)
bpy.context.object.data.materials.append(g)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 4
sun.rotation_euler = (math.radians(48), 0, math.radians(30))
sc.collection.objects.link(sun)
w = bpy.data.worlds.new("w")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.65, 0.78, 1)
sc.world = w
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.type = "ORTHO"
cam.data.ortho_scale = 13.9
cam.location = (6.1, -30, 4.2)
cam.rotation_euler = (math.radians(84), 0, 0)
sc.collection.objects.link(cam)
sc.camera = cam
sc.render.engine = "CYCLES"
sc.cycles.samples = 12
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1800, 430
sc.view_settings.exposure = 0.3
sc.render.image_settings.file_format = "JPEG"
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
