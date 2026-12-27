"""El lobo gris y el oso polar vienen sin huesos y con el lomo torcido: se los endereza y se los lleva a la pose de reposo del
lobo blanco y del oso pardo, que si tienen.

`joints` son sus articulaciones, marcadas mirando la malla ya girada (mira a +Y, metros del original). Cada hueso lleva su
giro, su lugar y el largo que le toca, como en `skeleton.py`; asi los movimientos del otro le sirven tal cual."""
import math

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree


def legs(names, right, left):
    return {**{n: p for n, p in zip(names[0], right)}, **{n: p for n, p in zip(names[1], left)}}


WOLF_REAR = [[f"{n}.{s}" for n in ("rearUpr", "rearLwr", "rearHorselink", "rearFoot", "rearToe")] for s in "RL"]
WOLF_FRONT = [[f"{n}.{s}" for n in ("clavicle", "frontUpr", "frontLwr", "frontHorselink", "frontToe")] for s in "RL"]
BEAR_REAR = [["rearUpr.R", "rearLwr.R", "rearLeg.R_03", "rearFoot.R", "rearToe.R"], ["rearUpr.L", "rearLwr.L", "rearHorselink.L", "rearFoot.L", "rearToe.L"]]
BEAR_FRONT = [[f"{n}.{s}" for n in ("clavicle", "frontLwr", "frontHorselink", "frontFoot", "frontToe")] for s in "RL"]

# De quien toma los huesos, cuanto se gira la malla, tamaño respecto del otro y hacia donde mira la cabeza (costado, abajo).
DRESSED = {
    "wolf": {
        "donor": "arctic-wolf-rigged", "straighten": 35, "size": 1.12, "head": (30, 0),
        "joints": {
            "root": (0.10, -0.558, 0.843), "hips": (0.10, -0.283, 0.748), "spine2": (0.10, -0.108, 0.843), "chest": (0.10, 0.075, 0.726),
            "neck_01": (0.10, 0.205, 0.88), "neck1": (0.08, 0.385, 0.98), "neck2": (0.01, 0.545, 1.05), "head": (-0.08, 0.68, 1.01),
            **legs(WOLF_REAR, [(0.21, -0.55, 0.83), (0.25, -0.43, 0.49), (0.26, -0.60, 0.31), (0.28, -0.585, 0.07), (0.29, -0.51, 0.02)],
                   [(0.01, -0.55, 0.83), (-0.03, -0.43, 0.49), (-0.04, -0.60, 0.31), (-0.06, -0.585, 0.07), (-0.07, -0.51, 0.02)]),
            **legs(WOLF_FRONT, [(0.17, 0.25, 0.93), (0.20, 0.33, 0.80), (0.235, 0.28, 0.41), (0.245, 0.335, 0.075), (0.245, 0.40, 0.025)],
                   [(0.03, 0.25, 0.93), (0.00, 0.33, 0.80), (-0.04, 0.28, 0.41), (-0.05, 0.335, 0.075), (-0.05, 0.40, 0.025)]),
            "tail1": (0.10, -0.60, 0.87), "tail2": (0.09, -0.69, 0.78), "tail3": (0.08, -0.765, 0.59), "tail4": (0.07, -0.82, 0.44), "tail_05": (0.06, -0.88, 0.32), "tail_06": (0.06, -0.91, 0.26),
        },
    },
    "polar_bear": {
        "donor": "grizzly-bear-rigged", "straighten": -30, "size": 0.98, "head": (-30, -20),
        "joints": {
            "root": (-0.05, -0.80, 1.08), "hips": (-0.05, -0.80, 0.87), "spine2": (-0.05, -0.76, 1.09), "spine_03": (-0.08, -0.30, 1.08), "spine_04": (-0.12, 0.15, 1.13),
            "chest": (-0.12, 0.24, 0.90), "neck_01": (-0.11, 0.38, 1.08), "neck1": (-0.02, 0.68, 1.03), "head": (0.07, 0.93, 0.98),
            **legs(BEAR_REAR, [(0.22, -0.90, 0.82), (0.25, -0.80, 0.42), (0.26, -0.97, 0.12), (0.27, -0.90, 0.055), (0.27, -0.80, 0.02)],
                   [(-0.34, -0.90, 0.82), (-0.33, -0.80, 0.42), (-0.32, -0.97, 0.12), (-0.32, -0.90, 0.055), (-0.32, -0.80, 0.02)]),
            **legs(BEAR_FRONT, [(0.14, 0.18, 0.86), (0.12, 0.10, 0.45), (0.07, 0.12, 0.14), (0.05, 0.22, 0.06), (0.05, 0.30, 0.02)],
                   [(-0.36, 0.40, 0.86), (-0.36, 0.50, 0.42), (-0.32, 0.62, 0.15), (-0.31, 0.78, 0.06), (-0.31, 0.90, 0.02)]),
        },
    },
}


def transforms(bones, spec):
    """Matriz de cada hueso: del reposo del que presta los huesos a la pose de este."""
    at = {name: Vector(head) for name, _, head in bones}
    joints, size = spec["joints"], spec["size"]
    turns, out = {}, {}
    for name, parent, _ in bones:
        if name not in joints:
            # Orejas, mandibula, cola del oso: van con su padre.
            turns[name], out[name] = turns[parent], out[parent]
            continue
        limb = name.startswith(("rear", "front", "clavicle", "neck", "tail"))
        turn = turns.get(parent, Matrix.Identity(3)) if limb else Matrix.Identity(3)
        shape = Matrix.Identity(3) * size
        child = next((n for n, p, _ in bones if p == name and n in joints), None) if limb else None
        if child:
            way, goal = at[child] - at[name], Vector(joints[child]) - Vector(joints[name])
            turn = (turn @ way).rotation_difference(goal).to_matrix() @ turn
            d = way.normalized()
            shape = shape + (goal.length / way.length - size) * Matrix([[d[i] * d[j] for j in range(3)] for i in range(3)])
        if name == "head":
            side, down = (math.radians(a) for a in spec["head"])
            turn = Matrix.Rotation(side, 3, "Z") @ Matrix.Rotation(down, 3, "X")
        turns[name] = turn
        out[name] = np.array(Matrix.Translation(joints[name]) @ (turn @ shape).to_4x4() @ Matrix.Translation(-at[name]))
    return out


def dress(kind, source, load, vertices, bone_weights, decimate):
    spec = DRESSED[kind]
    donor, bones, moves = load(spec["donor"])
    from common import weld
    weld(donor)
    decimate(donor, 40000)
    table, names = bone_weights(donor)
    table /= np.maximum(table.sum(1, keepdims=True), 1e-6)
    points = vertices(donor.data)
    move = transforms(bones, spec)
    stack = np.array([move[n] for n in names])
    homogeneous = np.concatenate([points, np.ones((len(points), 1))], 1)
    posed = np.einsum("vb,bij,vj->vi", table, stack, homogeneous)[:, :3]

    body, _, _ = load(source)
    weld(body)
    body.data.transform(Matrix.Rotation(math.radians(spec["straighten"]), 4, "Z"))
    mine = vertices(body.data)
    tree = KDTree(len(posed))
    for i, p in enumerate(posed):
        tree.insert(p, i)
    tree.balance()
    weights = np.zeros((len(mine), len(names)), np.float32)
    far = []
    for i, p in enumerate(mine):
        near = tree.find_n(p, 8)
        far.append(near[0][2])
        k = np.array([1 / (d + 0.004) ** 2 for _, _, d in near])
        weights[i] = (table[[j for _, j, _ in near]] * (k / k.sum())[:, None]).sum(0)
    print("ISLANDS vestido", kind, "distancia mediana y peor", np.median(far).round(3), np.max(far).round(3))
    weights[weights < 0.02] = 0
    weights /= weights.sum(1, keepdims=True)
    back = np.linalg.inv(np.einsum("vb,bij->vij", weights, stack))
    rest = np.einsum("vij,vj->vi", back, np.concatenate([mine, np.ones((len(mine), 1))], 1))[:, :3]
    body.data.vertices.foreach_set("co", rest.astype(np.float32).ravel())
    body.data.update()
    body.vertex_groups.clear()
    for b, name in enumerate(names):
        group = body.vertex_groups.new(name=name)
        for i in np.nonzero(weights[:, b])[0]:
            group.add([int(i)], float(weights[i, b]), "REPLACE")
    return body, bones, moves
