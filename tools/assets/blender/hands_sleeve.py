"""La manga: un tubo de tela más largo que el brazo, juntado con la simulación de Blender sobre el antebrazo de verdad.
Las arrugas salen de ahí. Devuelve la malla como una grilla: filas del puño al codo, columnas alrededor."""
import math
import os

import bpy
import numpy as np

AROUND, ALONG = 72, 100
CUFF, ELBOW = -0.030, -0.40     # dónde empieza y dónde termina, sobre el antebrazo
FORWARD = 0.020                 # la tela se simula corrida para atrás y después sube a tapar la muñeca
BAND = 0.040                    # ancho del puño
EXTRA = 1.15                    # cuánta tela de más se junta
FRAMES = 36


def around(body, a):
    """Centro, medio ancho y medio alto de la manga en `a`: el antebrazo de verdad más una holgura."""
    p = body.points
    near = p[np.abs(p[:, 0] - max(a, -0.235)) < 0.008][:, 1:]
    low, high = near.min(axis=0), near.max(axis=0)
    slack = 0.0075 + 0.0060 * np.clip((CUFF - a) / 0.20, 0, 1)
    return (low + high) / 2, (high - low) / 2 + slack


def ring(centre, half, a):
    t = np.arange(AROUND) / AROUND * 2 * math.pi
    return np.stack([np.full(AROUND, a), centre[0] + half[0] * np.cos(t), centre[1] + half[1] * np.sin(t)], axis=1)


def simulate(body, cache):
    path = os.path.join(cache, "manga.npz")
    if os.path.exists(path):
        return np.load(path)["v"]
    scene = bpy.context.scene
    arm = bpy.data.meshes.new("brazo")
    arm.from_pydata(body.points[:, [2, 0, 1]].tolist(), [], body.faces.tolist())
    arm = bpy.data.objects.new("brazo", arm)
    scene.collection.objects.link(arm)
    thin = arm.modifiers.new("d", "DECIMATE")
    thin.ratio = 0.08
    arm.modifiers.new("c", "COLLISION")
    arm.collision.thickness_outer, arm.collision.cloth_friction = 0.003, 12.0
    length = CUFF - BAND - ELBOW
    rows = []
    for i in range(ALONG):
        t = i / (ALONG - 1)
        back = BAND + t * length
        rows.append(ring(*around(body, CUFF - back), CUFF - BAND - t * length * EXTRA))
    points = np.concatenate(rows)
    # Un pelo desparejo: si no, la tela se junta en anillos perfectos.
    turn = np.tile(np.arange(AROUND) / AROUND * 2 * math.pi, ALONG)
    away = np.stack([np.zeros(len(points)), np.cos(turn), np.sin(turn)], axis=1)
    at = -points[:, 0]
    wave = np.sin(at * 95 + 2 * turn + 0.6) + 0.8 * np.sin(at * 150 - 3 * turn + 2.1) + 0.7 * np.sin(at * 61 + turn + 4.0)
    points += away * (0.0011 * wave)[:, None]
    faces = [(i * AROUND + j, i * AROUND + (j + 1) % AROUND, (i + 1) * AROUND + (j + 1) % AROUND, (i + 1) * AROUND + j) for i in range(ALONG - 1) for j in range(AROUND)]
    mesh = bpy.data.meshes.new("tela")
    mesh.from_pydata(points[:, [2, 0, 1]].tolist(), [], faces)
    cloth = bpy.data.objects.new("tela", mesh)
    scene.collection.objects.link(cloth)
    pins = cloth.vertex_groups.new(name="pin")
    pins.add(list(range(AROUND)) + list(range((ALONG - 1) * AROUND, ALONG * AROUND)), 1.0, "REPLACE")
    # El extremo del codo se corre hacia el puño y retuerce apenas.
    basis = cloth.shape_key_add(name="Basis")
    moved = cloth.shape_key_add(name="junta")
    last = points[(ALONG - 1) * AROUND:].copy()
    spin = 0.35
    centre = last[:, 1:].mean(axis=0)
    turned = (last[:, 1:] - centre) @ np.array(((math.cos(spin), math.sin(spin)), (-math.sin(spin), math.cos(spin)))) + centre
    for k in range(AROUND):
        v = (ALONG - 1) * AROUND + k
        moved.data[v].co = (turned[k, 1], ELBOW, turned[k, 0])
    del basis
    moved.value = 0.0
    moved.keyframe_insert("value", frame=1)
    moved.value = 1.0
    moved.keyframe_insert("value", frame=int(FRAMES * 0.62))
    mod = cloth.modifiers.new("t", "CLOTH")
    s = mod.settings
    s.quality, s.mass, s.air_damping = 4, 0.35, 2.0
    s.tension_stiffness = s.compression_stiffness = 45
    s.shear_stiffness, s.bending_stiffness = 14, 45.0
    s.vertex_group_mass = "pin"
    s.effector_weights.gravity = 0.35
    c = mod.collision_settings
    c.collision_quality, c.distance_min, c.use_self_collision, c.self_distance_min = 2, 0.003, True, 0.0025
    scene.gravity = (0, 0, -9.8)
    mod.point_cache.frame_start, mod.point_cache.frame_end = 1, FRAMES
    scene.frame_start, scene.frame_end = 1, FRAMES
    for frame in range(1, FRAMES + 1):
        scene.frame_set(frame)
        if frame % 6 == 0:
            print("tela", frame, flush=True)
    held = cloth.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = np.empty(len(points) * 3)
    held.to_mesh().vertices.foreach_get("co", out)
    held.to_mesh_clear()
    out = out.reshape(-1, 3)[:, [1, 2, 0]].reshape(ALONG, AROUND, 3)
    for o in (arm, cloth):
        bpy.data.objects.remove(o)
    np.savez(path, v=out)
    return out
