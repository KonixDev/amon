"""Esqueleto, pesos y clips de la mano. Un hueso de más en cada articulación gira la mitad: sin él, el dedo se afina al
doblarse, porque el juego mezcla los huesos en línea recta."""
import hashlib
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

import hands_grips
from common import only
from hands_body import step
from hands_grips import POSES

TO_BLENDER = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
# Del juego a Blender: (X, Y, Z) = (x, -z, y).
GAME_TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def joints(body):
    """Hueso: (padre, comienzo, fin) en el marco de la mano."""
    out = {"hand": (None, (0, 0, 0), (0.07, 0, 0)), "forearm": ("hand", (-0.004, 0, 0), (-0.24, 0, 0))}
    for name, points in body.chains.items():
        for i in range(3):
            out[f"{name}_{i + 1}"] = ("hand" if i == 0 else f"{name}_{i}", tuple(points[i]), tuple(points[i + 1]))
    return out


def skeleton(body, helpers):
    data = bpy.data.armatures.new("rig")
    rig = bpy.data.objects.new("rig", data)
    bpy.context.scene.collection.objects.link(rig)
    only(rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (parent, head, tail) in joints(body).items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = TO_BLENDER @ Vector(head), TO_BLENDER @ Vector(tail)
        if parent:
            bone.parent = data.edit_bones[parent]
        if helpers and name not in ("hand", "forearm"):
            half = data.edit_bones.new(name + "h")
            half.head, half.tail, half.parent = bone.head, bone.tail, bone.parent
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def heat(body, points, faces):
    """Pesos por cercanía sobre una malla entera de la mano (marco de la mano): hueso → peso por vértice."""
    mesh = bpy.data.meshes.new("pesos")
    mesh.from_pydata(points[:, [2, 0, 1]].tolist(), [], faces.tolist())
    obj = bpy.data.objects.new("pesos", mesh)
    bpy.context.scene.collection.objects.link(obj)
    rig = skeleton(body, False)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    names = [g.name for g in obj.vertex_groups]
    out = np.zeros((len(points), len(names)))
    for v in mesh.vertices:
        for g in v.groups:
            out[v.index, g.group] = g.weight
    bpy.data.objects.remove(obj)
    bpy.data.objects.remove(rig)
    # La muñeca dobla a lo largo de varios centímetros.
    wrist = step(0.016, -0.040, points[:, 0])
    hand, arm = names.index("hand"), names.index("forearm")
    both = out[:, hand] + out[:, arm]
    out[:, hand], out[:, arm] = both * (1 - wrist), both * wrist
    out[points[:, 0] < -0.02] *= 0
    out[points[:, 0] < -0.02, hand] = 1 - wrist[points[:, 0] < -0.02]
    out[points[:, 0] < -0.02, arm] = wrist[points[:, 0] < -0.02]
    out /= np.maximum(out.sum(axis=1, keepdims=True), 1e-9)
    # Se suaviza sobre la malla: que ningún pliegue corte de golpe.
    a, b = faces[:, [0, 1, 2, 3]].ravel(), faces[:, [1, 2, 3, 0]].ravel()
    for _ in range(4):
        total, count = np.zeros_like(out), np.zeros(len(points))
        for i, j in ((a, b), (b, a)):
            for k in range(out.shape[1]):
                total[:, k] += np.bincount(i, out[j, k], len(points))
            count += np.bincount(i, minlength=len(points))
        out = 0.5 * out + 0.5 * total / np.maximum(count, 1)[:, None]
    return names, out


def with_helpers(names, table):
    """Reparte cada par padre–hijo entre los dos y el hueso del medio."""
    out = {n: table[:, k].copy() for k, n in enumerate(names)}
    for finger in ("thumb", "index", "middle", "ring", "pinky"):
        for i in (3, 2, 1):
            child, parent = f"{finger}_{i}", "hand" if i == 1 else f"{finger}_{i - 1}"
            a, b = out[parent], out[child]
            both = a + b
            t = np.divide(b, both, out=np.zeros_like(b), where=both > 1e-6)
            # Solo cerca de la articulación: donde manda uno de los dos, queda como está.
            middle = both * (1 - np.abs(2 * t - 1))
            out[child + "h"] = middle
            out[parent], out[child] = both * np.maximum(1 - 2 * t, 0), both * np.maximum(2 * t - 1, 0)
    return out


def bind(obj, rig, table):
    names = list(table)
    every = np.stack([table[n] for n in names], axis=1)
    keep = np.argsort(-every, axis=1)[:, :4]
    groups = {n: obj.vertex_groups.new(name=n) for n in names}
    for v in range(len(every)):
        total = every[v, keep[v]].sum()
        for k in keep[v]:
            if every[v, k] / total > 0.004:
                groups[names[k]].add([v], float(every[v, k] / total), "REPLACE")
    obj.parent = rig
    obj.modifiers.new("rig", "ARMATURE").object = rig


def half_way(whole, part, pivot):
    """La mitad del giro de `part` respecto de `whole`, alrededor de `pivot` (en reposo)."""
    turn = (Matrix(np.linalg.inv(whole).tolist()) @ Matrix(part.tolist())).to_quaternion()
    half = Matrix.Identity(3).to_quaternion().slerp(turn, 0.5).to_matrix().to_4x4()
    at = Vector(pivot)
    return np.array(Matrix(whole.tolist()) @ Matrix.Translation(at) @ half @ Matrix.Translation(-at))


def solved(body, name, pose, cache):
    """Los agarres tardan: se guardan, y se rehacen si cambia la cuenta, la mano o el agarre."""
    source = open(hands_grips.__file__, "rb").read().split(b"POSES = {")
    recipe = repr({k: v if k != "handle" else (tuple(v.half), v.r, v.bottom, v.top) for k, v in vars(pose).items()})
    shape = np.concatenate([p.ravel() for p in body.chains.values()]).round(6).tobytes()
    key = hashlib.sha1(source[0] + source[1].split(b"def solve")[1] + recipe.encode() + shape).hexdigest()[:12]
    path = os.path.join(cache, f"agarre-{name}-{key}.npz") if cache else ""
    if path and os.path.exists(path):
        d = np.load(path)
        return {k: d[k] for k in d.files if k != "left"}, float(d["left"])
    frames, left = hands_grips.solve(body, pose)
    if path:
        np.savez(path, left=left, **frames)
    return frames, left


def animate(rig, body, only_these=None, cache=None):
    rig.animation_data_create()
    rest = {b.name: b.matrix_local.copy() for b in rig.data.bones}
    for name, pose in POSES.items():
        if only_these and name not in only_these:
            continue
        frames, left = solved(body, name, pose, cache)
        for finger, points in body.chains.items():
            for i in range(3):
                frames[f"{finger}_{i + 1}h"] = half_way(frames["hand" if i == 0 else f"{finger}_{i}"], frames[f"{finger}_{i + 1}"], points[i])
        # `frames` va de la mano al juego; acá, de Blender a Blender.
        moved = {k: GAME_TO_BLENDER @ Matrix(m.tolist()) @ TO_BLENDER.inverted() @ rest[k] for k, m in frames.items()}
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        rig.animation_data.action = action
        for bone in rig.pose.bones:
            bone.rotation_mode = "QUATERNION"
            if bone.parent:
                base = (moved[bone.parent.name] @ rest[bone.parent.name].inverted() @ rest[bone.name]).inverted() @ moved[bone.name]
            else:
                base = rest[bone.name].inverted() @ moved[bone.name]
            bone.location, bone.rotation_quaternion, _ = base.decompose()
            for frame in (1, 2):
                bone.keyframe_insert("rotation_quaternion", frame=frame)
                bone.keyframe_insert("location", frame=frame)
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, action)
        track.mute = True
        rig.animation_data.action = None
        print(f"AGARRE {name}: {left:.4f}")


