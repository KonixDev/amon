"""El esqueleto y los clips del juego (Universal Animation Library, CC0), y como se le pone un cuerpo ajeno.

Los cuerpos vienen con los brazos a media altura y el esqueleto los tiene en cruz. Mover cada punto con sus huesos aplasta
los hombros y las axilas; aca se hace al reves: se busca el punto que, cuando la animacion baje los brazos, cae justo donde
estaba en el original."""
import math

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

CLIPS = {
    "Idle_Loop": "idle", "Walk_Loop": "walk", "Sprint_Loop": "run", "Crouch_Idle_Loop": "crouch_idle",
    "Crouch_Fwd_Loop": "crouch_walk", "Jump_Start": "jump", "Pistol_Aim_Neutral": "aim", "Death01": "death",
    "Sword_Attack": "swing", "Hit_Chest": "hurt",
}
FINGERS = ("thumb", "index", "middle", "ring", "pinky")
# Los clips son de un maniquí con los hombros a la altura del cuello: a una persona la dejan encogida.
SHOULDERS_DOWN = math.radians(13)
SPINE = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01")


def load_skeleton(path, clips):
    """El esqueleto en reposo, dónde empieza y termina cada hueso, y sus clips con los nombres del juego (o ninguno)."""
    bpy.ops.import_scene.gltf(filepath=path)
    rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in list(bpy.data.objects):
        if o != rig:
            bpy.data.objects.remove(o)
    for action in list(bpy.data.actions):
        if clips and action.name in CLIPS:
            action.name = CLIPS[action.name]
        else:
            bpy.data.actions.remove(action)
    if clips:
        for action in bpy.data.actions:
            drop_shoulders(rig, action)
    else:
        rig.animation_data_clear()
    rig.data.pose_position = "REST"
    bpy.context.view_layer.update()
    to = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}
    tail = {b.name: rig.matrix_world @ b.tail_local for b in rig.data.bones}
    return rig, to, tail


def drop_shoulders(rig, action):
    """Baja las clavículas en todo el clip; los brazos siguen apuntando adonde apuntaban."""
    curves = {(c.data_path, c.array_index): c for c in action.fcurves}
    for e, side in (("l", 1), ("r", -1)):
        collar, arm = rig.data.bones[f"clavicle_{e}"], rig.data.bones[f"upperarm_{e}"]
        axis = (rig.matrix_world.to_3x3() @ collar.matrix_local.to_3x3()).inverted() @ Vector((0, 1, 0))
        turn = Quaternion(axis, SHOULDERS_DOWN * side)
        between = (collar.matrix_local.inverted() @ arm.matrix_local).to_quaternion()
        undo = between.inverted() @ turn.inverted() @ between
        for bone, fix in ((collar, lambda q: q @ turn), (arm, lambda q: undo @ q)):
            four = [curves[(f'pose.bones["{bone.name}"].rotation_quaternion', i)] for i in range(4)]
            for keys in zip(*(c.keyframe_points for c in four)):
                for key, value in zip(keys, fix(Quaternion([k.co[1] for k in keys]))):
                    key.co[1] = value
            for c in four:
                c.update()


def stretch(direction, amount):
    """Alarga solo a lo largo del hueso: el grosor queda."""
    d = direction.normalized()
    return Matrix.Identity(3) + (amount - 1) * Matrix([[d[i] * d[j] for j in range(3)] for i in range(3)])


def frame(along, side):
    x = along.normalized()
    z = x.cross(side).normalized()
    return Matrix((x, z.cross(x), z)).transposed()


def spine_marks(low, high, to):
    """Las articulaciones de la espalda de un cuerpo, entre su pelvis y su cuello, en la proporción del esqueleto."""
    a, b = to["pelvis"], to["neck_01"]
    return {n: low.lerp(high, (to[n].z - a.z) / (b.z - a.z)) for n in SPINE}


def moves(at, to, tail):
    """Por hueso, la matriz que lleva el cuerpo de `at` (sus articulaciones, con los nombres del juego) al reposo de `to`.

    Lo que no está en `at` sigue al hueso de arriba: un cuerpo sin dedos trae la mano entera."""
    out = {}

    def put(bone, turn):
        out[bone] = Matrix.Translation(to[bone]) @ turn.to_4x4() @ Matrix.Translation(-at[bone])

    still = Matrix.Identity(3)
    for a, b in zip(SPINE, SPINE[1:]):
        put(a, stretch(at[b] - at[a], (to[b] - to[a]).length / (at[b] - at[a]).length))
    put("neck_01", stretch(at["Head"] - at["neck_01"], (to["Head"] - to["neck_01"]).length / (at["Head"] - at["neck_01"]).length))
    put("Head", still)
    for e in "lr":
        out[f"clavicle_{e}"] = Matrix.Translation(to[f"upperarm_{e}"] - at[f"upperarm_{e}"])
        turn = still
        for a, b in ((f"upperarm_{e}", f"lowerarm_{e}"), (f"lowerarm_{e}", f"hand_{e}")):
            way, goal = at[b] - at[a], to[b] - to[a]
            turn = (turn @ way).rotation_difference(goal).to_matrix() @ turn
            put(a, turn @ stretch(way, goal.length / way.length))
        if f"middle_01_{e}" in at:
            # La mano, por la palma: del nudillo del medio y del índice al meñique.
            way, goal = at[f"middle_01_{e}"] - at[f"hand_{e}"], to[f"middle_01_{e}"] - to[f"hand_{e}"]
            turn = frame(goal, to[f"pinky_01_{e}"] - to[f"index_01_{e}"]) @ frame(way, at[f"pinky_01_{e}"] - at[f"index_01_{e}"]).transposed()
            put(f"hand_{e}", turn @ stretch(way, goal.length / way.length))
            for finger in FINGERS:
                bend = turn
                for k in (1, 2, 3):
                    bone = f"{finger}_0{k}_{e}"
                    way = at[f"{finger}_0{k + 1}_{e}"] - at[bone]
                    goal = tail[bone] - to[bone]
                    bend = (bend @ way).rotation_difference(goal).to_matrix() @ bend
                    put(bone, bend @ stretch(way, min(1.35, goal.length / way.length)))
        else:
            put(f"hand_{e}", turn)
        for a, b in ((f"thigh_{e}", f"calf_{e}"), (f"calf_{e}", f"foot_{e}")):
            way, goal = at[b] - at[a], to[b] - to[a]
            put(a, way.rotation_difference(goal).to_matrix() @ stretch(way, goal.length / way.length))
        # El pie solo gira de costado: la suela sigue apoyada.
        way, goal = at[f"ball_{e}"] - at[f"foot_{e}"], to[f"ball_{e}"] - to[f"foot_{e}"]
        turn = Vector((way.x, way.y, 0)).rotation_difference(Vector((goal.x, goal.y, 0))).to_matrix()
        spot = to[f"foot_{e}"].copy()
        spot.z = at[f"foot_{e}"].z
        out[f"foot_{e}"] = out[f"ball_{e}"] = Matrix.Translation(spot) @ turn.to_4x4() @ Matrix.Translation(-at[f"foot_{e}"])
    return out


def top4(table):
    """Hasta cuatro huesos por punto, sumando 1."""
    out = table.copy()
    if out.shape[1] > 4:
        floor = np.sort(out, axis=1)[:, -4][:, None]
        out[out < floor] = 0
    return out / np.maximum(out.sum(axis=1, keepdims=True), 1e-9)


def settle(points, table, names, move):
    """Los puntos en el reposo del esqueleto. `table` = peso de cada hueso de `names` por punto."""
    back = np.array([np.array(move[n].inverted()) for n in names])
    mixed = np.einsum("vb,bij->vij", table, back)
    turn, shift = mixed[:, :3, :3], mixed[:, :3, 3]
    return np.linalg.solve(turn, (points - shift)[:, :, None])[:, :, 0]


def bind(obj, table, names):
    """Los pesos como grupos de vértices. El objeto queda sin colgar: de eso se encarga `hang`."""
    obj.vertex_groups.clear()
    for k, name in enumerate(names):
        used = np.flatnonzero(table[:, k] > 1e-4)
        if len(used):
            group = obj.vertex_groups.new(name=name)
            for i in used:
                group.add([int(i)], float(table[i, k]), "REPLACE")


def hang(rig, objects):
    for obj in objects:
        obj.parent = rig
        obj.modifiers.new("Armature", "ARMATURE").object = rig
    rig.data.pose_position = "POSE"
