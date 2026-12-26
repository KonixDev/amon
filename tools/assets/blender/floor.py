"""Tronco caido y tocon escaneados: decoracion del bosque, sin choque. Tres niveles con las uv y los mapas del escaneo."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from common import cli, copy_maps, decimate, duplicate, export, join_all, reset, triangles, weld

SRC, OUT, NAME = cli()
# Escaneo, escala y cuanto se hunde en el piso, en metros.
PIECES = {"fallen_log": ("dead_tree_trunk_02", 1.0, 0.16), "stump": ("tree_stump_01", 0.82, 0.06)}
source, scale, sink = PIECES[NAME]
reset()
root = os.path.join(SRC, source, "2k")
bpy.ops.import_scene.gltf(filepath=os.path.join(root, f"{source}.gltf"))
obj = weld(join_all())
co = np.array([v.co for v in obj.data.vertices])
co[:, :2] -= (co[:, :2].min(0) + co[:, :2].max(0)) / 2
base = np.percentile(co[:, 2], 6)
obj.data.vertices.foreach_set("co", ((co - np.array([0, 0, base])) * scale - np.array([0, 0, sink])).astype(np.float32).ravel())
obj.data.update()
obj.data.materials.clear()
obj.data.materials.append(bpy.data.materials.new(NAME))
lods = [decimate(duplicate(obj, f"LOD{i}"), n) for i, n in enumerate((12000, 2500, 400))]
bpy.data.objects.remove(obj)
for o in lods:
    o.data.shade_smooth()
copy_maps(os.path.join(root, "textures"), OUT, NAME)
print("TRIS", NAME, [triangles(o) for o in lods])
export(os.path.join(OUT, f"{NAME}.glb"), colors=False)
