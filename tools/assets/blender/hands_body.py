"""La mano humana de la que salen las de la primera persona: el brazo derecho del cuerpo esculpido «Realistic Male» de
Blender Studio (CC0), llevado al marco de la mano: a = hacia los dedos, b = hacia el pulgar, c = hacia el dorso, en metros,
con el origen en la muñeca. El antebrazo queda derecho sobre −a. Trae también las articulaciones, medidas en la malla."""
import os

import bpy
import numpy as np

# Zonas pintadas en la escultura: palma, antebrazo y, por dedo, las tres falanges y la uña.
PALM, FOREARM = 10, 11
ZONES = {"thumb": (84, 85, 86, 87), "index": (88, 89, 90, 91), "middle": (92, 93, 94, 95), "ring": (96, 97, 98, 99), "pinky": (100, 101, 102, 103)}
# Una mano de trabajo: más ancha y gruesa que la de la escultura.
SIZE = np.array((1.03, 1.10, 1.16))
# Del pliegue donde empieza cada dedo al centro de su nudillo, adentro de la palma.
KNUCKLE = {"index": 0.019, "middle": 0.021, "ring": 0.019, "pinky": 0.016}


def unit(v):
    v = np.asarray(v, dtype=np.float64)
    return v / np.linalg.norm(v)


def step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def read(blend, level):
    """Vértices, caras de cuatro lados y zona de cada cara, del brazo derecho a un nivel de detalle (1 a 3)."""
    with bpy.data.libraries.load(blend) as (_, wanted):
        wanted.objects = ["GEO-body_male_realistic"]
    body = wanted.objects[0]
    bpy.context.scene.collection.objects.link(body)
    body.location = (0, 0, 0)
    body.modifiers[0].levels = body.modifiers[0].render_levels = level
    bpy.context.view_layer.update()
    held = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = held.to_mesh()
    points, corners, zones = np.empty(len(mesh.vertices) * 3), np.empty(len(mesh.loops), np.int32), np.empty(len(mesh.polygons), np.int32)
    mesh.vertices.foreach_get("co", points)
    mesh.loops.foreach_get("vertex_index", corners)
    mesh.attributes[".sculpt_face_set"].data.foreach_get("value", zones)
    held.to_mesh_clear()
    bpy.data.objects.remove(body)
    points, corners = points.reshape(-1, 3), corners.reshape(-1, 4)
    # La figura mira a −Y: su derecha es −X.
    mine = np.isin(zones, [PALM, FOREARM, *[z for four in ZONES.values() for z in four]]) & (points[corners].mean(axis=1)[:, 0] < 0)
    used = np.unique(corners[mine])
    place = np.full(len(points), -1)
    place[used] = np.arange(len(used))
    return points[used], place[corners[mine]], zones[mine]


class Body:
    """`points` a nivel de juego y `fine` a nivel de detalle, con sus caras y zonas; `chains`: nudillo, media, última y punta."""

    def __init__(self, blend, cache, level=2, fine=3):
        def load(n):
            path = os.path.join(cache, f"brazo{n}.npz")
            if not os.path.exists(path):
                v, f, z = read(blend, n)
                np.savez(path, v=v, f=f, z=z)
            d = np.load(path)
            return d["v"].astype(np.float64), d["f"], d["z"]

        v1, f1, z1 = load(1)
        zone = {i: np.unique(f1[z1 == i]) for i in np.unique(z1)}
        ring = lambda a, b: v1[np.intersect1d(zone[a], zone[b])]  # noqa: E731
        wrist = ring(PALM, FOREARM).mean(axis=0)
        roots = {n: ring(PALM, z[0]).mean(axis=0) for n, z in ZONES.items() if n != "thumb"}
        a = unit(np.mean(list(roots.values()), axis=0) - wrist)
        b = roots["index"] - roots["pinky"]
        b = unit(b - a * (b @ a))
        self.axes, self.wrist = np.stack([a, b, np.cross(a, b)], axis=1), wrist
        elbow = v1[zone[FOREARM]]
        far = (elbow - wrist) @ self.axes
        self.back = unit(np.median(far[(far[:, 0] < -0.12) & (far[:, 0] > -0.20)], axis=0))
        self.points, self.faces, self.zones = load(level)
        self.fine, self.fine_faces, self.fine_zones = load(fine)
        self.points, self.fine = self.frame(self.points), self.frame(self.fine)
        self.chains, self.radii = {}, {}
        for name, (first, second, third, _) in ZONES.items():
            root, middle, last = (self.frame(ring(*pair)) for pair in ((PALM, first), (first, second), (second, third)))
            tip = self.frame(v1[zone[third]])
            way = unit(last.mean(axis=0) - middle.mean(axis=0))
            reach = ((tip - last.mean(axis=0)) @ way).max()
            end = last.mean(axis=0) + unit(tip[np.argsort(-(tip @ way))[:8]].mean(axis=0) - last.mean(axis=0)) * reach
            size = [np.linalg.norm(r - r.mean(axis=0), axis=1).mean() for r in (root, middle, last)]
            if name == "thumb":
                # La base del pulgar no se ve en la malla: está al lado de la muñeca.
                points = [np.array((0.016, 0.026, -0.016)), middle.mean(axis=0), last.mean(axis=0), end]
                size = [0.0165, size[1], size[2]]
            else:
                start = root.mean(axis=0)
                start = start - unit(middle.mean(axis=0) - start) * KNUCKLE[name]
                points = [start, middle.mean(axis=0), last.mean(axis=0), end]
            self.chains[name], self.radii[name] = np.array(points), (*size, size[2] * 0.80)

    def frame(self, points):
        """Al marco de la mano, con el antebrazo enderezado."""
        q = (np.asarray(points) - self.wrist) @ self.axes
        axis, angle = np.cross(self.back, (-1.0, 0, 0)), np.arccos(np.clip(-self.back[0], -1, 1))
        if np.linalg.norm(axis) > 1e-6:
            axis = unit(axis)
            t = (step(0.012, -0.045, q[:, 0]) * angle)[:, None]
            q = q * np.cos(t) + np.cross(axis, q) * np.sin(t) + axis * (q @ axis)[:, None] * (1 - np.cos(t))
        return q * SIZE
