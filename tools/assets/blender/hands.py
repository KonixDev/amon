"""Mano derecha con su antebrazo, para la primera persona. La izquierda es la misma, espejada al dibujarla.

La forma es la de un cuerpo esculpido (`hands_body.py`), el color de la piel sale de una foto (`hands_skin.py`), la manga es
tela simulada (`hands_sleeve.py`) y cada agarre cierra los dedos hasta que tocan el mango (`hands_grips.py`, `hands_rig.py`).
Acá se viste (mitones, guantes, vendas o nada), se despliega y se pintan las texturas a 2048.
Uso: blender -b -P hands.py -- <carpeta de originales> <salida> <mitones|guantes|desnuda|vendas>
"""
import math
import os
import struct
import sys
import time
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hands_rig  # noqa: E402
import hands_sleeve  # noqa: E402
from common import export, only, reset, triangles  # noqa: E402
from hands_body import ZONES, Body, step, unit  # noqa: E402
from hands_skin import photo  # noqa: E402

TEXTURE = int(os.environ.get("LADO", "2048"))
WORKERS = 6
HAND_TRIANGLES = 9400
SLEEVE_UV = 0.52            # la manga lleva menos textura por metro que la mano
END = -0.125                # hasta dónde sigue la mano adentro de la manga
SKIN, CLOTH, SLEEVE = 0, 1, 2
# Dónde termina lo que cubre cada dedo: falange (0 = la primera) y qué parte de ella.
DRESS = {
    "mitones": {"thumb": (1, 0.62), "index": (0, 0.90), "middle": (0, 0.90), "ring": (0, 0.90), "pinky": (0, 0.90)},
    "vendas": {"thumb": (0, 0.80), "index": (0, 0.56), "middle": (0, 0.56), "ring": (0, 0.56), "pinky": (0, 0.56)},
    "guantes": {},
    "desnuda": None,
}
THICK = {"mitones": 0.0019, "guantes": 0.0030, "vendas": 0.0017}
# Colores en sRGB de 0 a 255
MUD, DIRT, DRIED = (72, 60, 46), (44, 35, 28), (84, 38, 30)


def cut_of(body, name, kind):
    """Plano donde termina el guante en un dedo: punto y dirección hacia la punta."""
    part, t = DRESS[kind][name]
    a, b = body.chains[name][part], body.chains[name][part + 1]
    return a + (b - a) * t, unit(b - a)


def finger_of(body, p):
    """Para cada punto, el dedo más cercano (o −1, la palma) y cuánto avanzó por él."""
    best, which = np.full(len(p), 9.0), np.full(len(p), -1)
    for k, name in enumerate(ZONES):
        c, r = body.chains[name], body.radii[name]
        for i in range(3):
            way = c[i + 1] - c[i]
            t = np.clip(((p - c[i]) @ way) / (way @ way), 0, 1)
            d = np.linalg.norm(p - c[i] - t[:, None] * way, axis=1) - (r[i] * (1 - t) + r[i + 1] * t)
            better = d < best
            best[better], which[better] = d[better], k
    return which


def smooth(points, faces, rounds, rate=0.5, held=None):
    a, b = faces.ravel(), np.roll(faces, -1, axis=1).ravel()
    count = np.bincount(a, minlength=len(points)) + np.bincount(b, minlength=len(points))
    out = points.copy()
    for _ in range(rounds):
        total = np.stack([np.bincount(a, out[b, k], len(points)) + np.bincount(b, out[a, k], len(points)) for k in range(out.shape[1])], axis=1)
        moved = out + rate * (total / np.maximum(count, 1)[:, None] - out)
        out = moved if held is None else np.where(held[:, None], points, moved)
    return out


def fours(faces):
    """Las caras que dejó el corte, todas de cuatro lados: las de cinco se parten y las de tres repiten un vértice."""
    out = []
    for f in faces:
        for i in range(1, len(f) - 1, 2):
            out.append((f[0], f[i], f[i + 1], f[min(i + 2, len(f) - 1)]))
    return np.array(out)


def normals_of(points, faces):
    d1, d2 = points[faces[:, 2]] - points[faces[:, 0]], points[faces[:, 3]] - points[faces[:, 1]]
    n = np.cross(d1, d2)
    out = np.stack([np.bincount(faces.ravel(), np.repeat(n[:, k], 4), len(points)) for k in range(3)], axis=1)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def wraps(p):
    """Vendas: cuánto sobresale cada vuelta (0 a 1) y a qué distancia queda su borde, en metros."""
    a, b, c = p[..., 0], p[..., 1], p[..., 2]
    turn = np.arctan2(c * 1.4, b)
    
    def layer(slope, wide, shift):
        s = (a + slope * 0.030 * np.sin(turn + shift) + 0.0022 * np.sin(turn * 2 + shift * 3)) / wide + shift
        f = s - np.floor(s)
        return f, np.minimum(f, 1 - f) * wide
    one, edge1 = layer(0.75, 0.021, 0.3)
    two, edge2 = layer(-0.95, 0.026, 1.7)
    over = step(-0.15, 0.15, np.sin(a * 62 + 1.4 * np.sin(turn)))
    return one * (1 - over) + two * over, np.where(over > 0.5, edge2, edge1), np.where(over > 0.5, -0.95, 0.75)


def dress(body, points, faces, zones, kind, rounds):
    """La mano vestida: vértices, su lugar sin vestir (para pesos y texturas), caras y qué es cada una."""
    keep = points[faces].mean(axis=1)[:, 0] > END
    used = np.unique(faces[keep])
    place = np.full(len(points), -1)
    place[used] = np.arange(len(used))
    p, f, z = points[used], place[faces[keep]], zones[keep]
    if DRESS[kind] is None:
        return p, p, [tuple(q) for q in f.tolist()], np.zeros(len(f), int)
    soft = smooth(p, f, rounds)
    n = normals_of(soft, f)
    work = bmesh.new()
    rest, out = work.verts.layers.float_vector.new("rest"), work.verts.layers.float_vector.new("out")
    soft_at = work.verts.layers.float_vector.new("soft")
    # Las capas van todas antes que las caras: sumar una deja sin valor lo que ya se tomó de la malla.
    mark, side = work.faces.layers.int.new("zone"), work.faces.layers.int.new("side")
    verts = []
    for q, m, s in zip(p, n, soft):
        v = work.verts.new(q)
        v[rest], v[out], v[soft_at] = q, m, s
        verts.append(v)
    for q, one in zip(f.tolist(), z.tolist()):
        work.faces.new([verts[i] for i in q])[mark] = one
    bare = []
    for name in DRESS[kind]:
        at, way = cut_of(body, name, kind)
        part = DRESS[kind][name][0]
        # El corte puede caer un poco antes de donde la escultura separa el dedo de la palma.
        near = [g for g in work.faces if g[mark] in ZONES[name][:3] or (g[mark] == 10 and part == 0 and (g.calc_center_median() - Vector(at)).length < 0.020)]
        geometry = near + list({e for g in near for e in g.edges}) + list({v for g in near for v in g.verts})
        bmesh.ops.bisect_plane(work, geom=geometry, dist=1e-6, plane_co=at, plane_no=way)
        for g in work.faces:
            if g[mark] in ZONES[name] and (g.calc_center_median() - Vector(at)).dot(Vector(way)) > 0:
                bare.append(g)
    open_ = set(bare)
    border = [e for e in work.edges if len(e.link_faces) == 2 and (e.link_faces[0] in open_) != (e.link_faces[1] in open_)]
    for g in work.faces:
        g[side] = SKIN if g in open_ else CLOTH
    if border:
        bmesh.ops.split_edges(work, edges=border)
    thick = THICK[kind]
    covered = {v for g in work.faces if g[side] == CLOTH for v in g.verts}
    for v in covered:
        lift = thick
        if kind == "vendas":
            lift += 0.0011 * float(wraps(np.array(v[rest])[None])[0][0])
        v.co = v[soft_at] + v[out].normalized() * lift
    # El borde se enrolla para adentro, hasta meterse bajo la piel.
    if border:
        rim = [e for e in work.edges if len(e.link_faces) == 1 and e.link_faces[0][side] == CLOTH and min(v.co.x for v in e.verts) > END + 0.02]
        for depth, along in ((thick * 0.45, 0.0007), (-0.0012, 0.0003)):
            made = bmesh.ops.extrude_edge_only(work, edges=rim)["geom"]
            fresh = [g for g in made if isinstance(g, bmesh.types.BMVert)]
            for v in fresh:
                name = min(DRESS[kind], key=lambda k: (v[rest] - Vector(cut_of(body, k, kind)[0])).length)
                v.co = v[rest] + v[out].normalized() * depth + Vector(cut_of(body, name, kind)[1]) * along
            for g in made:
                if isinstance(g, bmesh.types.BMFace):
                    g[side] = CLOTH
            rim = [e for e in made if isinstance(e, bmesh.types.BMEdge) and len(e.link_faces) == 1]
    work.verts.index_update()
    got = (np.array([v.co for v in work.verts]), np.array([v[rest] for v in work.verts]),
           [tuple(v.index for v in g.verts) for g in work.faces], np.array([g[side] for g in work.faces]))
    work.free()
    return got


def sleeve(grid, every):
    """La manga con su puño: una banda cosida y doblada para adentro. `every`: cada cuántas filas y columnas se toma."""
    rows, columns = grid.shape[:2]
    first = grid[0]
    centre = first.mean(axis=0)
    out = first - centre
    out[:, 0] = 0
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    turn = np.arange(columns) / columns * 2 * math.pi
    # Medidas desde el puño, en la tela sin correr.
    profile = ((-0.066, -0.0034), (-0.050, -0.0026), (-0.036, -0.0022), (-0.0312, -0.0014), (-0.0300, 0.0002), (-0.0306, 0.0018), (-0.033, 0.0024),
               (-0.044, 0.0022), (-0.056, 0.0022), (-0.0660, 0.0024), (-0.0682, 0.0014))
    bands = []
    for a, d in profile:
        ring = first + out * d
        ring[:, 0] = a + hands_sleeve.FORWARD + 0.0008 * np.sin(turn * 2 + 0.7)
        bands.append(ring)
    body_rows = grid[np.unique(np.r_[0, np.arange(1, rows - 1, every), rows - 1])]
    whole = np.concatenate([np.stack(bands), body_rows])[:, ::every]
    n, m = whole.shape[:2]
    faces = [(i * m + j, (i + 1) * m + j, (i + 1) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(n - 1) for j in range(m)]
    # Desplegada como lo que es, un rectángulo de tela: ancho por largo, en metros.
    long_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(whole, axis=0), axis=2).mean(axis=1))])
    round_ = np.linalg.norm(whole - np.roll(whole, 1, axis=1), axis=2).sum(axis=1).mean() / m
    flat = [(c * round_, long_[r]) for i in range(n - 1) for j in range(m) for r, c in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
    return whole.reshape(-1, 3), faces, np.array(flat)


def to_mesh(name, points, faces, kinds):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points[:, [2, 0, 1]].tolist(), [], faces)
    for slot in ("skin", "cloth", "sleeve"):
        mesh.materials.append(bpy.data.materials.get(slot) or bpy.data.materials.new(slot))
    mesh.polygons.foreach_set("material_index", np.asarray(kinds, np.int32))
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def join(name, parts):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    parts[0].name = name
    return parts[0]


def coords(obj):
    co = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)[:, [1, 2, 0]]


# --- Ruido y muestras de tela -----------------------------------------------------------------------------------------
def noise(p, size, seed=0):
    """Ruido de valores entre 0 y 1, con una celda de `size` metros (uno o tres números)."""
    q = p / np.asarray(size)
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = ((i[..., 0] + dx) * 73856093) ^ ((i[..., 1] + dy) * 19349663) ^ ((i[..., 2] + dz) * 83492791) ^ (seed * 2654435)
                h = (h ^ (h >> 13)) * 1274126177 & 0x7FFFFFFF
                h = (h ^ (h >> 16)) & 0xFFFF
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * h / 65535.0
    return out


def fbm(p, size, seed=0, octaves=4):
    size = np.asarray(size, dtype=np.float64)
    total, weight = 0.0, 0.0
    for k in range(octaves):
        total = total + noise(p, size / 2 ** k, seed + k) * 0.5 ** k
        weight += 0.5 ** k
    return total / weight


def ridge(p, size, seed=0, octaves=3):
    return 1 - np.abs(2 * fbm(p, size, seed, octaves) - 1)


def bump(x, width):
    return np.exp(-(x / width) ** 2)


def spread(work, *arrays):
    """Corre `work` por tandas de puntos en varios hilos: a 2048 no entra de una sola vez en la memoria."""
    size = 60000
    with ThreadPoolExecutor(WORKERS) as pool:
        parts = list(pool.map(lambda i: work(*(x[i:i + size] for x in arrays)), range(0, len(arrays[0]), size)))
    return [np.concatenate(group) for group in zip(*parts) if group[0] is not None]


class Swatch:
    """Una tela escaneada, que se lee por tres lados. `size`: metros que cubre la foto."""

    def __init__(self, path, size, color=False):
        image = bpy.data.images.load(path)
        if not color:
            image.colorspace_settings.name = "Non-Color"
        w, h = image.size
        data = np.empty(w * h * 4, np.float32)
        image.pixels.foreach_get(data)
        self.data = data.reshape(h, w, 4)[..., :3 if color else 1].astype(np.float32)
        bpy.data.images.remove(image)
        self.size = size
        if not color:
            self.data = (self.data - self.data.mean()) / max(float(self.data.std()), 1e-5)

    def flat(self, u, v):
        h, w = self.data.shape[:2]
        x, y = (u / self.size % 1.0) * w - 0.5, (v / self.size % 1.0) * h - 0.5
        i, j = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
        fx, fy = (x - i)[:, None].astype(np.float32), (y - j)[:, None].astype(np.float32)
        d = self.data
        top = d[(j + 1) % h, i % w] * (1 - fx) + d[(j + 1) % h, (i + 1) % w] * fx
        low = d[j % h, i % w] * (1 - fx) + d[j % h, (i + 1) % w] * fx
        return low * (1 - fy) + top * fy

    def read(self, p, n):
        w = np.maximum(np.abs(n) - 0.25, 0) ** 2 + 1e-6
        w = (w / w.sum(axis=1, keepdims=True)).astype(np.float32)
        return self.flat(p[:, 0], p[:, 1]) * w[:, 2:3] + self.flat(p[:, 0], p[:, 2] + 0.13) * w[:, 1:2] + self.flat(p[:, 1] + 0.07, p[:, 2]) * w[:, 0:1]


tone = lambda rgb: (np.array(rgb) / 255.0) ** 2.2  # noqa: E731


def mix(x, y, t):
    return x + (y - x) * np.clip(t, 0, 1)[..., None]


class Look:
    """Color, relieve y rugosidad de cada material, punto por punto sobre la mano abierta."""

    def __init__(self, body, kind, folder):
        self.body, self.kind = body, kind
        at = lambda cloth, kind: os.path.join(folder, "polyhaven", cloth, f"{kind}_2k.jpg")  # noqa: E731
        self.grain = Swatch(at("brown_leather", "Displacement"), 0.115)
        self.hide = Swatch(at("brown_leather", "Diffuse"), 0.23, True)
        self.hide_height = Swatch(at("brown_leather", "Displacement"), 0.23)
        self.linen = Swatch(at("rough_linen", "Diffuse"), 0.105, True)
        self.linen_height = Swatch(at("rough_linen", "Displacement"), 0.105)
        self.canvas = Swatch(at("denim_fabric", "Diffuse"), 0.12, True)
        self.canvas_height = Swatch(at("denim_fabric", "Displacement"), 0.12)

    def fingers(self, p):
        """Por punto: dedo, avance por cada falange y si mira al dorso."""
        which = finger_of(self.body, p)
        ahead = np.full((len(p), 3), -1.0)
        turn, back = np.zeros(len(p)), np.zeros(len(p))
        for k, name in enumerate(ZONES):
            mine = which == k
            if not mine.any():
                continue
            c = self.body.chains[name]
            q = p[mine]
            for i in range(3):
                ahead[mine, i] = (q - c[i]) @ unit(c[i + 1] - c[i])
            way = unit(c[2] - c[1])
            side = unit(np.cross((0, 0, 1.0), way))
            top = np.cross(way, side)
            d = q - c[1]
            turn[mine], back[mine] = np.arctan2(d @ top, d @ side), np.clip((d @ top) / 0.004, -1, 1)
        return which, ahead, turn, back

    def skin(self, p, n, color=True):
        which, ahead, turn, back = self.fingers(p)
        on = which >= 0
        wobble = 0.0016 * (noise(p, 0.005, 31) - 0.5)
        crease = np.zeros(len(p))
        for i, at in ((1, (-0.0040, -0.0022, -0.0006, 0.0010, 0.0028)), (2, (-0.0024, -0.0009, 0.0006, 0.0021))):
            for k, off in enumerate(at):
                bow = off + 0.0011 * np.cos(turn * 2 + math.pi) * np.sign(off + 1e-9)
                crease = np.maximum(crease, on * np.clip(back, 0, 1) * bump(ahead[:, i] - bow + wobble, 0.00034) * (0.55 + 0.45 * np.sin(turn * 4 + k * 2.1)))
            for off in (-0.0009, 0.0010):
                crease = np.maximum(crease, on * np.clip(-back, 0, 1) * bump(ahead[:, i] - off + wobble, 0.00042) * 0.9)
        grain = self.grain.read(p, n)[:, 0]
        pores = noise(p, 0.0007, 7) - 0.5
        height = 0.000042 * grain + 0.000030 * pores - 0.00022 * crease
        if not color:
            return height
        return height, crease, on * bump(ahead[:, 1], 0.007) * np.clip(back, 0, 1), on * bump(ahead[:, 2], 0.006) * np.clip(back, 0, 1), on * np.clip((ahead[:, 2] - 0.008) / 0.012, 0, 1), grain

    def seams(self, p):
        """Costuras del guante: por el costado de cada dedo, alrededor del pulgar y tres nervios en el dorso."""
        line = np.full(len(p), 9.0)
        along = p[:, 0].copy()
        which = finger_of(self.body, p)
        for k, name in enumerate(ZONES):
            mine = which == k
            if not mine.any():
                continue
            c = self.body.chains[name]
            q = p[mine]
            part = np.clip(((q - c[1]) @ unit(c[2] - c[1])) > 0, 0, 1)
            centre = np.where(part[:, None], c[1] + ((q - c[1]) @ unit(c[2] - c[1]))[:, None] * unit(c[2] - c[1]), c[0] + ((q - c[0]) @ unit(c[1] - c[0]))[:, None] * unit(c[1] - c[0]))
            line[mine] = np.abs(q[:, 2] - centre[:, 2] + 0.001)
            line[mine & (p[:, 0] < 0.092)] = 9.0
        for b0, slope in ((0.0245, 0.10), (0.004, 0.02), (-0.0165, -0.06)):
            ribs = np.abs(p[:, 1] - b0 - slope * (p[:, 0] - 0.05)) + 9.0 * ((p[:, 2] < 0) | (p[:, 0] < 0.030) | (p[:, 0] > 0.082))
            line = np.minimum(line, ribs)
        thumb = self.body.chains["thumb"]
        ring = (p - thumb[0]) @ unit(thumb[1] - thumb[0]) - 0.022
        near = np.linalg.norm(p - thumb[0] - unit(thumb[1] - thumb[0]) * 0.022, axis=1) < 0.027
        line = np.where(near, np.minimum(line, np.abs(ring)), line)
        return line, along

    def cloth(self, p, n, color=True):
        if self.kind == "vendas":
            over, edge, slope = wraps(p)
            turn = np.arctan2(p[:, 2] * 1.4, p[:, 1])
            q = np.stack([p[:, 0] + slope * 0.030 * np.sin(turn), p[:, 1], p[:, 2]], axis=1)
            weave = self.linen_height.read(q, n)[:, 0]
            fray = noise(p, (0.0016, 0.0006, 0.0006), 17)
            height = 0.00011 * weave + 0.0009 * over + 0.00035 * (fbm(p, 0.009, 5, 2) - 0.5) - 0.0005 * bump(edge, 0.0006) * (0.6 + 0.8 * fray)
            if not color:
                return height
            patch, stain = fbm(p, 0.020, 71, 4), fbm(p, 0.034, 83, 4)
            base = np.clip(self.linen.read(q, n), 0, 1) ** 2.2
            light = base.mean(axis=1, keepdims=True)
            base = light / light.mean() * tone((156, 140, 112)) * (0.78 + 0.44 * patch)[:, None]
            base = mix(base, tone(MUD), np.clip(stain - 0.46, 0, 1) * 3.4)
            base = mix(base, tone(DRIED), np.clip(fbm(p, 0.026, 97, 3) - 0.64, 0, 1) * 5.0)
            base = base * (1 - 0.55 * bump(edge, 0.0010))[:, None]
            # En la palma y los nudillos, lo que más toca, junta mugre.
            base = mix(base, tone(DIRT), np.clip(-n[:, 2], 0, 1) * (0.25 + 0.5 * patch))
            return height, base, 0.93 + 0.05 * patch, np.zeros(len(p))
        line, along = self.seams(p)
        grain = self.hide_height.read(p, n)[:, 0]
        fold = np.clip(ridge(p, (0.006, 0.011, 0.011), 51) - 0.84, 0, 1) / 0.16 * np.clip(fbm(p, 0.025, 29, 2) * 2 - 0.8, 0, 1)
        which, ahead, turn, back = self.fingers(p)
        bend = np.zeros(len(p))
        for i in (1, 2):
            for off in (-0.0045, -0.0012, 0.0022):
                bend = np.maximum(bend, (which >= 0) * bump(ahead[:, i] - off + 0.004 * (noise(p, 0.006, 9 + i) - 0.5), 0.0009) * (0.45 + 0.55 * np.clip(-back, 0, 1)))
        pinch = bump(line, 0.0011)
        stitch = bump(line - 0.0023, 0.00042) * np.clip(1.7 * np.sin(along * 2 * math.pi / 0.0031) + 0.7, 0, 1)
        height = 0.00010 * grain - 0.00028 * fold - 0.0008 * bend + 0.0008 * bump(line, 0.0007) - 0.0006 * bump(line - 0.0016, 0.0007) + 0.00030 * stitch
        hem = np.full(len(p), 9.0)
        for k, name in enumerate(ZONES):
            if DRESS[self.kind] and name in DRESS[self.kind]:
                at, way = cut_of(self.body, name, self.kind)
                hem = np.where(which == k, np.abs((p - at) @ way), hem)
        hemline = bump(hem - 0.0042, 0.00045) * np.clip(1.7 * np.sin(turn * 11) + 0.7, 0, 1)
        height = height - 0.0005 * bump(hem - 0.0042, 0.0010) + 0.0003 * hemline
        if not color:
            return height
        patch, stain = fbm(p, 0.022, 71, 4), fbm(p, 0.040, 81, 4)
        base = np.clip(self.hide.read(p, n), 0, 1) ** 2.2
        dye = tone((108, 96, 76)) if self.kind == "guantes" else tone((66, 50, 38))
        light = base.mean(axis=1, keepdims=True)
        base = (0.92 * light / light.mean() + 0.08 * base / base.mean()) * dye * (0.72 + 0.55 * patch)[:, None]
        knuckle = np.zeros(len(p))
        for name in ("index", "middle", "ring", "pinky"):
            knuckle = np.maximum(knuckle, bump(np.linalg.norm(p - self.body.chains[name][0] - np.array((0.004, 0, 0.013)), axis=1), 0.013))
        rub = np.clip(knuckle + (which >= 0) * bump(ahead[:, 1], 0.008) * np.clip(back, 0, 1) + 0.6 * np.clip(-n[:, 2], 0, 1) * patch, 0, 1)
        worn = tone((150, 137, 112)) if self.kind == "guantes" else tone((118, 96, 74))
        base = mix(base, worn, rub * np.clip(patch * 1.7 - 0.45, 0, 1) * 0.75)
        base = mix(base, tone(DIRT), np.clip(stain - 0.50, 0, 1) * 2.4 + 0.50 * np.maximum(0.45 * fold, bend) + 0.45 * pinch)
        base = mix(base, tone((150, 128, 92)), np.maximum(stitch, hemline) * 0.75)
        return height, base, np.clip(0.60 + 0.16 * patch - 0.14 * rub + 0.12 * fold, 0.4, 0.95), rub

    def sleeve(self, p, n, color=True):
        back = hands_sleeve.CUFF + hands_sleeve.FORWARD - p[:, 0]
        turn = np.arctan2(p[:, 2], p[:, 1])
        girth = turn * 0.046
        q = np.stack([p[:, 0], girth], axis=1)
        weave = self.canvas_height.flat(q[:, 0], q[:, 1])[:, 0]
        hem, dent = np.zeros(len(p)), np.zeros(len(p))
        for at in (0.0040, 0.0068, 0.0330, 0.0356):
            hem = np.maximum(hem, bump(back - at, 0.00050) * np.clip(1.7 * np.sin(girth * 2 * math.pi / 0.0036) + 0.8, 0, 1))
            dent = np.maximum(dent, bump(back - at, 0.0012))
        seam = girth + 0.030
        long_ = (back > 0.039) * bump(seam, 0.0011)
        for off in (0.0030, 0.0058):
            hem = np.maximum(hem, (back > 0.039) * bump(seam - off, 0.00045) * np.clip(1.7 * np.sin(p[:, 0] * 2 * math.pi / 0.0036) + 0.8, 0, 1))
        small = np.clip(ridge(p, (0.010, 0.013, 0.013), 57) - 0.80, 0, 1) / 0.2
        height = 0.00005 * weave - 0.00045 * dent - 0.0006 * long_ + 0.00025 * hem + 0.0003 * small
        if not color:
            return height
        patch, stain = fbm(p, 0.026, 71, 4), fbm(p, 0.060, 81, 4)
        base = np.clip(self.canvas.flat(q[:, 0], q[:, 1]), 0, 1) ** 2.2
        light = base.mean(axis=1, keepdims=True)
        base = (0.55 + 0.45 * light / light.mean()) * tone((80, 77, 58)) * (0.78 + 0.44 * patch)[:, None]
        base = mix(base, tone((122, 118, 96)), small * 0.22 + 0.5 * bump(back, 0.0030) + np.clip(patch - 0.60, 0, 1) * 0.9)
        base = mix(base, tone(MUD) * 0.8, np.clip(stain - 0.52, 0, 1) * 2.2 + 0.40 * bump(back, 0.018) * patch)
        base = mix(base, tone((38, 38, 30)), 0.5 * dent + 0.6 * long_)
        base = mix(base, tone((136, 130, 104)), hem * 0.65)
        return height, base, 0.88 + 0.08 * patch, small


# --- Despliegue y pintura ---------------------------------------------------------------------------------------------
def unwrap(hand):
    """La mano, por zonas. Devuelve cuánto de la textura ocupa un metro."""
    only(hand)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    layer = hand.data.uv_layers.active
    layer.name = "UVMap"
    real = drawn = 0.0
    for f in hand.data.polygons:
        t = np.array([layer.data[i].uv for i in f.loop_indices])
        real += f.area
        drawn += 0.5 * abs(float((t[:, 0] * np.roll(t[:, 1], -1) - t[:, 1] * np.roll(t[:, 0], -1)).sum()))
    return math.sqrt(drawn / real)


def pack(obj):
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.003)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(low, high):
    """Del modelo detallado al del juego: relieve, color de la foto, uña, hueco y sombra propia."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = "CPU", 1, False
    bpy.ops.object.select_all(action="DESELECT")
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    settings = {"use_selected_to_active": True, "cage_extrusion": 0.0016, "max_ray_distance": 0.0050, "margin": 6}
    out = {}
    for name, kind, samples in (("normal", "NORMAL", 1), ("photo", "EMIT", 1), ("marks", "EMIT", 1), ("shade", "AO", 24)):
        image = bpy.data.images.new(name, TEXTURE, TEXTURE, float_buffer=True, is_data=True)
        for slot in low.material_slots:
            tree = slot.material.node_tree
            node = tree.nodes.get("hornear") or tree.nodes.new("ShaderNodeTexImage")
            node.name, node.image = "hornear", image
            tree.nodes.active = node
        if kind == "EMIT":
            for slot in high.material_slots:
                tree = slot.material.node_tree
                tree.nodes.clear()
                end, glow, value = tree.nodes.new("ShaderNodeOutputMaterial"), tree.nodes.new("ShaderNodeEmission"), tree.nodes.new("ShaderNodeVertexColor")
                value.layer_name = name
                tree.links.new(value.outputs[0], glow.inputs[0])
                tree.links.new(glow.outputs[0], end.inputs[0])
        scene.cycles.samples = samples
        bpy.ops.object.bake(type=kind, **settings)
        data = np.empty(TEXTURE * TEXTURE * 4, np.float32)
        image.pixels.foreach_get(data)
        out[name] = data.reshape(TEXTURE, TEXTURE, 4)[..., :3].copy()
        bpy.data.images.remove(image)
    return out


def rasterize(mesh, rest):
    """Por píxel: lugar sin vestir, normal, material y cuánto se avanza sobre la malla al moverse un píxel."""
    n = TEXTURE
    shape = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("normal", shape)
    normals = shape.reshape(-1, 3)[:, [1, 2, 0]]
    uv = np.empty(len(mesh.loops) * 2)
    mesh.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * n
    where, facing, right, upward = (np.zeros((n, n, 3), np.float32) for _ in range(4))
    material = np.full((n, n), -1, np.int8)
    full = np.zeros((n, n), dtype=bool)
    for f in mesh.polygons:
        t, corner = uv[list(f.loop_indices)], list(f.vertices)
        m = np.array(((t[1, 0] - t[0, 0], t[2, 0] - t[0, 0]), (t[1, 1] - t[0, 1], t[2, 1] - t[0, 1])))
        det = m[0, 0] * m[1, 1] - m[0, 1] * m[1, 0]
        if abs(det) < 1e-9:
            continue
        inv = np.array(((m[1, 1], -m[0, 1]), (-m[1, 0], m[0, 0]))) / det
        lo, hi = np.maximum(np.floor(t.min(axis=0) - 3).astype(int), 0), np.minimum(np.ceil(t.max(axis=0) + 3).astype(int), n)
        if (hi <= lo).any():
            continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
        w1 = (x - t[0, 0]) * inv[0, 0] + (y - t[0, 1]) * inv[0, 1]
        w2 = (x - t[0, 0]) * inv[1, 0] + (y - t[0, 1]) * inv[1, 1]
        w0 = 1 - w1 - w2
        # Con un margen de un par de píxeles, que no pisa lo ya pintado de verdad.
        slack = 2.2 / math.sqrt(abs(det)) + 1e-4
        inside = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
        rows, cols = slice(lo[1], hi[1]), slice(lo[0], hi[0])
        use = inside | ((w0 >= -slack) & (w1 >= -slack) & (w2 >= -slack) & ~full[rows, cols])
        w = np.stack([w0, w1, w2], axis=-1)[use]
        where[rows, cols][use] = w @ rest[corner]
        facing[rows, cols][use] = w @ normals[corner]
        e1, e2 = rest[corner[1]] - rest[corner[0]], rest[corner[2]] - rest[corner[0]]
        right[rows, cols][use] = e1 * inv[0, 0] + e2 * inv[1, 0]
        upward[rows, cols][use] = e1 * inv[0, 1] + e2 * inv[1, 1]
        material[rows, cols][use] = f.material_index
        full[rows, cols] |= inside
    facing /= np.maximum(np.linalg.norm(facing, axis=-1, keepdims=True), 1e-9)
    return where, facing, right, upward, material


def write_png(path, pixels):
    """`pixels`: alto × ancho × 3, de 0 a 1, la primera fila arriba."""
    data = np.clip(pixels * 255 + 0.5, 0, 255).astype(np.uint8)
    rows = b"".join(b"\0" + row.tobytes() for row in data)
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))  # noqa: E731
    with open(path, "wb") as out:
        out.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", data.shape[1], data.shape[0], 8, 2, 0, 0, 0)))
        out.write(chunk(b"IDAT", zlib.compress(rows, 5)) + chunk(b"IEND", b""))


def paint(obj, rest, look, baked, folder):
    where, facing, right, upward, material = rasterize(obj.data, rest)
    n = TEXTURE
    color, rough = np.ones((n, n, 3), np.float32) * 0.2, np.full((n, n), 0.85, np.float32)
    slope = np.zeros((n, n, 2), np.float32)
    cavity, nail = baked["marks"][..., 0], np.clip(baked["marks"][..., 1], 0, 1)
    for kind, surface in ((SKIN, look.skin), (CLOTH, look.cloth), (SLEEVE, look.sleeve)):
        use = material == kind
        if not use.any():
            continue
        p, up, du, dv = (x[use].astype(np.float64) for x in (where, facing, right, upward))
        got = spread(lambda *a: surface(*a), p, up)  # noqa: PLW0108
        height = got[0]
        size_u, size_v = np.linalg.norm(du, axis=-1), np.linalg.norm(dv, axis=-1)
        soft = 1 - 0.85 * nail[use] if kind == SKIN else 1.0
        for k, (way, size) in enumerate(((du, size_u), (dv, size_v))):
            there = spread(lambda q, m: (surface(q, m, False),), p + way, up)[0]
            slope[use, k] = np.clip((there - height) / np.maximum(size, 1e-7), -1.0, 1.0) * soft
        if kind != SKIN:
            base, hard = got[1], got[2]
            # Donde la tela hace lomo se gasta; donde se hunde, junta sombra y polvo.
            crest = np.clip(-cavity[use], 0, 1)
            wear, dust = (0.16, 0.12) if kind == SLEEVE else (0.40, 0.38)
            base = base * (1 + wear * crest - dust * np.clip(cavity[use], 0, 1))[:, None]
            color[use], rough[use] = np.clip(base, 0, 1), hard
            continue
        _, crease, knuckle, last, tip, grain = got
        flesh = np.clip(baked["photo"][use].astype(np.float64), 0, 1)
        patch, stain, fine = (spread(lambda q, s=s, k=k: (fbm(q, s, k, 3),), p)[0] for s, k in ((0.018, 71), (0.013, 83), (0.0024, 97)))
        nails = nail[use]
        # Frío y trabajo: nudillos y yemas rojos, y la mugre donde no llega el agua.
        flesh = flesh * np.array((0.66, 0.675, 0.70))
        flesh = mix(flesh, flesh * np.array((1.06, 0.74, 0.70)), (0.60 * np.maximum(knuckle, last) + 0.25 * tip + 0.5 * np.clip(patch - 0.5, 0, 1)) * (1 - nails))
        flesh = flesh * (0.86 + 0.28 * fine + 0.05 * grain * (1 - nails))[:, None]
        hollow = np.clip(cavity[use], 0, 1)
        dirty = np.clip(0.55 * crease + 0.80 * hollow + np.clip(stain - 0.52, 0, 1) * 1.6, 0, 1) * (0.45 + 0.9 * patch)
        flesh = mix(flesh, tone(DIRT), np.clip(dirty, 0, 0.80) * (1 - 0.5 * nails))
        flesh = mix(flesh, flesh * np.array((1.12, 1.02, 0.96)), nails)
        color[use] = np.clip(flesh, 0, 1)
        rough[use] = np.clip(0.62 + 0.10 * (fine - 0.5) + 0.12 * dirty - 0.24 * nails, 0.3, 1)
    base = baked["normal"] * 2 - 1
    empty = np.linalg.norm(base, axis=-1) < 0.3
    base[empty] = (0, 0, 1)
    bent = np.stack([base[..., 0] - slope[..., 0], base[..., 1] - slope[..., 1], np.maximum(base[..., 2], 0.15)], axis=-1)
    bent /= np.linalg.norm(bent, axis=-1, keepdims=True)
    shade = np.clip(baked["shade"][..., 0], 0, 1) ** 1.1
    shade = np.where(material < 0, 1, np.clip(0.25 + 0.75 * shade, 0, 1) * (1 - np.where(material == SLEEVE, 0.12, 0.35) * np.clip(cavity, 0, 1)))
    write_png(os.path.join(folder, "hands.color.png"), (np.clip(color, 0, 1) ** (1 / 2.2))[::-1])
    write_png(os.path.join(folder, "hands.normal.png"), (bent * 0.5 + 0.5)[::-1])
    write_png(os.path.join(folder, "hands.orm.png"), np.stack([shade, rough, np.zeros((n, n))], axis=-1)[::-1])


def nearest(tree, faces, points, values):
    """Valor de `values` (por vértice de `faces`) en el lugar más cercano a cada punto."""
    out = np.empty((len(points), values.shape[1]))
    home = tree["points"]
    for i, p in enumerate(points):
        _, _, face, _ = tree["bvh"].find_nearest(p)
        corner = faces[face]
        w = 1 / (np.linalg.norm(home[corner] - p, axis=1) ** 2 + 1e-10)
        out[i] = w @ values[corner] / w.sum()
    return out


def marks(points, faces):
    """Hueco (positivo) o lomo (negativo) en cada vértice."""
    quads = fours(faces)
    n = normals_of(points, quads)
    near, far = smooth(points, quads, 5), smooth(points, quads, 28)
    deep = ((near - points) * n).sum(axis=1) / 0.00025 * 0.5 + ((far - points) * n).sum(axis=1) / 0.0014 * 0.5
    return np.clip(deep, -1, 1)


def unpacked(source, bundle, folder, name):
    """Un solo archivo de los que vienen en un zip, sacado la primera vez."""
    folder = os.path.join(source, "humanos", folder)
    path = os.path.join(folder, name)
    if not os.path.exists(path):
        with zipfile.ZipFile(os.path.join(source, "humanos", bundle)) as pack:
            pack.extract(name, folder)
    return path


def main():
    source, folder, kind = sys.argv[sys.argv.index("--") + 1:][:3]
    os.makedirs(folder, exist_ok=True)
    # Lo que comparten las cuatro versiones: el brazo leído, la manga simulada, los pesos y los agarres.
    shared = os.path.join(source, "humanos", "listo")
    os.makedirs(shared, exist_ok=True)
    clock = time.time()
    tick = lambda what: print(f"· {what} {time.time() - clock:.0f} s", flush=True)  # noqa: E731
    reset()
    blend = unpacked(source, "studio/bundle.zip", "studio", "human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend")
    picture = unpacked(source, "mh/sys.zip", "mh/sys", "skins/middleage_caucasian_male/middleage_lightskinned_male_diffuse.png")
    skins = os.path.join(source, "humanos/mh")
    body = Body(blend, shared)
    names, table = weights(body, shared)
    grid = hands_sleeve.simulate(body, shared) + np.array((hands_sleeve.FORWARD, 0, 0))

    # El detallado, que solo sirve para hornear.
    p, rest, faces, kinds = dress(body, body.fine, body.fine_faces, body.fine_zones, kind, 24)
    tint = photo(body, skins, picture, rest)
    tint = smooth(tint, fours(faces), 3) ** 2.2
    nails = np.zeros(len(body.fine))
    nails[np.unique(body.fine_faces[np.isin(body.fine_zones, [z[3] for z in ZONES.values()])])] = 1
    tree = {"bvh": BVHTree.FromPolygons([Vector(q) for q in body.fine], [tuple(int(i) for i in q) for q in body.fine_faces]), "points": body.fine}
    nail = nearest(tree, body.fine_faces, rest, nails[:, None])[:, 0]
    hand = to_mesh("detalle", p, faces, kinds)
    paint_vertices(hand, {"photo": tint, "marks": np.stack([marks(p, faces), nail, np.zeros(len(p))], axis=1)})
    sp, sf, _ = sleeve(grid, 1)
    arm = to_mesh("detalle_manga", sp, sf, np.full(len(sf), SLEEVE))
    paint_vertices(arm, {"photo": np.full((len(sp), 3), 0.2), "marks": np.stack([marks(sp, sf), np.zeros(len(sp)), np.zeros(len(sp))], axis=1)})
    high = join("detalle", [hand, arm])

    tick("detalle")
    # El del juego.
    p, rest, faces, kinds = dress(body, body.points, body.faces, body.zones, kind, 6)
    hand = to_mesh("LOD0", p, faces, kinds)
    base = hand.data.attributes.new("rest", "FLOAT_VECTOR", "POINT")
    base.data.foreach_set("vector", rest.ravel())
    only(hand)
    mod = hand.modifiers.new("d", "DECIMATE")
    mod.ratio = HAND_TRIANGLES / triangles(hand)
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="d")
    metre = unwrap(hand)
    sp, sf, flat = sleeve(grid, 2)
    arm = to_mesh("manga", sp, sf, np.full(len(sf), SLEEVE))
    base = arm.data.attributes.new("rest", "FLOAT_VECTOR", "POINT")
    base.data.foreach_set("vector", sp.ravel())
    layer = arm.data.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", (flat * metre * SLEEVE_UV).ravel())
    obj = join("LOD0", [hand, arm])
    only(obj)
    mod = obj.modifiers.new("t", "TRIANGULATE")
    mod.keep_custom_normals = True
    bpy.ops.object.modifier_apply(modifier="t")
    obj.data.shade_smooth()
    pack(obj)
    tick("desplegado")
    for slot in [*obj.material_slots, *high.material_slots]:
        slot.material.use_nodes = True
    for slot in high.material_slots:
        slot.material = slot.material.copy()
    baked = bake(obj, high)
    tick("horneado")
    rest = np.empty(len(obj.data.vertices) * 3)
    obj.data.attributes["rest"].data.foreach_get("vector", rest)
    rest = rest.reshape(-1, 3)
    paint(obj, rest, Look(body, kind, source), baked, folder)
    bpy.data.objects.remove(high)
    tick("pintado")

    # Pesos: los de la mano entera, leídos en el lugar que cada punto tenía sin vestir. La manga va con el antebrazo.
    is_sleeve = np.zeros(len(rest), bool)
    for f in obj.data.polygons:
        if f.material_index == SLEEVE:
            is_sleeve[list(f.vertices)] = True
    tree = {"bvh": BVHTree.FromPolygons([Vector(q) for q in body.points], [tuple(int(i) for i in q) for q in body.faces]), "points": body.points}
    own = nearest(tree, body.faces, rest, table)
    own[is_sleeve] = 0
    own[is_sleeve, names.index("forearm")] = 1
    obj.data.attributes.remove(obj.data.attributes["rest"])
    material = bpy.data.materials.new("hands")
    obj.data.materials.clear()
    obj.data.materials.append(material)
    obj.data.polygons.foreach_set("material_index", np.zeros(len(obj.data.polygons), np.int32))
    rig = hands_rig.skeleton(body, True)
    hands_rig.bind(obj, rig, hands_rig.with_helpers(names, own))
    hands_rig.animate(rig, body, cache=shared)
    print(f"TRIS hands {triangles(obj)}")
    export(os.path.join(folder, "hands.glb"), colors=False, animations=True)


def paint_vertices(obj, layers):
    for name, values in layers.items():
        layer = obj.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.concatenate([values, np.ones((len(values), 1))], axis=1).astype(np.float32).ravel())


def weights(body, shared):
    path = os.path.join(shared, "pesos.npz")
    if not os.path.exists(path):
        names, table = hands_rig.heat(body, body.points, body.faces)
        np.savez(path, n=names, w=table)
    d = np.load(path)
    return [str(n) for n in d["n"]], d["w"]


main()
