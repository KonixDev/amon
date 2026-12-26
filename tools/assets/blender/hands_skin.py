"""El color de la piel: sale de la foto del cuerpo de MakeHuman (CC0). Su mano se acomoda hueso por hueso sobre la nuestra y
cada punto toma el color del más cercano."""
import json
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from hands_body import unit

NAMES = {"thumb": 1, "index": 2, "middle": 3, "ring": 4, "pinky": 5}


def read_obj(path):
    points, uvs, corners, coords, group = [], [], [], [], ""
    for line in open(path, encoding="utf-8"):
        kind, _, rest = line.partition(" ")
        if kind == "v":
            points.append([float(x) for x in rest.split()[:3]])
        elif kind == "vt":
            uvs.append([float(x) for x in rest.split()[:2]])
        elif kind == "g":
            group = rest.strip()
        elif kind == "f" and group == "body":
            face = [c.split("/") for c in rest.split()]
            corners.append([int(c[0]) - 1 for c in face])
            coords.append([int(c[1]) - 1 for c in face])
    return np.array(points), np.array(uvs), np.array(corners), np.array(coords)


def basis(way, back):
    way = unit(way)
    side = unit(np.cross(back, way))
    return np.stack([way, side, np.cross(way, side)], axis=1)


def photo(body, folder, picture, points):
    """Color (0 a 1, sRGB) de cada punto del marco de la mano."""
    verts, uvs, faces, coords = read_obj(os.path.join(folder, "base.obj"))
    bones = json.load(open(os.path.join(folder, "default.mhskel"), encoding="utf-8"))
    table = json.load(open(os.path.join(folder, "weights.mhw"), encoding="utf-8"))["weights"]
    joint = lambda bone, end: verts[bones["joints"][f"{bone}.R____{end}"]].mean(axis=0)  # noqa: E731
    wrist = joint("wrist", "head")
    knuckle = {n: joint(f"finger{k}-1", "head") for n, k in NAMES.items()}
    a = unit(knuckle["middle"] - wrist)
    b = knuckle["index"] - knuckle["pinky"]
    back = np.cross(a, unit(b - a * (b @ a)))
    weights = np.zeros((len(verts), 17))
    moves = []

    def move(slot, bone_names, start, end, to_start, to_end, wide):
        """Giro, largo y ancho propios de cada hueso."""
        for bone in bone_names:
            for v, w in table.get(bone + ".R", []):
                weights[v, slot] += w
        source, target = basis(end - start, back), basis(np.asarray(to_end) - to_start, np.array((0, 0, 1.0)))
        size = np.linalg.norm(np.asarray(to_end) - to_start) / np.linalg.norm(end - start)
        turn = target @ np.diag((size, wide or size, wide or size)) @ source.T
        moves.append((turn, np.asarray(to_start) - turn @ start))

    move(0, ("wrist", "metacarpal1", "metacarpal2", "metacarpal3", "metacarpal4"), wrist, knuckle["middle"], np.zeros(3), body.chains["middle"][0], None)
    move(1, ("lowerarm01", "lowerarm02"), joint("lowerarm01", "head"), wrist, np.array((-0.25, 0, 0)), np.zeros(3), None)
    for i, (name, k) in enumerate(NAMES.items()):
        for part in range(3):
            bone = f"finger{k}-{part + 1}"
            chain = body.chains[name]
            move(2 + i * 3 + part, (bone,), joint(bone, "head"), joint(bone, "tail"), chain[part], chain[part + 1], None)
    mine = np.nonzero(weights.sum(axis=1) > 0.4)[0]
    total = weights[mine] / weights[mine].sum(axis=1, keepdims=True)
    fitted = np.zeros((len(mine), 3))
    for k, (turn, shift) in enumerate(moves):
        fitted += total[:, k:k + 1] * (verts[mine] @ turn.T + shift)
    place = np.full(len(verts), -1)
    place[mine] = np.arange(len(mine))
    use = (place[faces] >= 0).all(axis=1)
    quads, texture = place[faces[use]], coords[use]
    tree = BVHTree.FromPolygons([Vector(p) for p in fitted], [tuple(int(i) for i in q) for q in quads])
    image = bpy.data.images.load(picture)
    wide, high = image.size
    pixels = np.empty(wide * high * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(high, wide, 4)[..., :3]
    # Lectura repartida entre las cuatro puntas de la cara más cercana.
    uv = np.empty((len(points), 2))
    for i, p in enumerate(points):
        _, _, face, _ = tree.find_nearest(p)
        corner = fitted[quads[face]]
        w = 1 / (np.linalg.norm(corner - p, axis=1) ** 2 + 1e-9)
        uv[i] = (w[:, None] * uvs[texture[face]]).sum(axis=0) / w.sum()
    x, y = uv[:, 0] * wide - 0.5, uv[:, 1] * high - 0.5
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - i)[:, None], (y - j)[:, None]
    at = lambda di, dj: pixels[np.clip(j + dj, 0, high - 1), np.clip(i + di, 0, wide - 1)]  # noqa: E731
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy


