"""Utilidades compartidas por los scripts que corren con `blender -b -P`."""
import json
import math
import os
import random
import shutil
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector


def cli():
    """Argumentos despues de `--`: carpeta de originales y carpeta de salida."""
    args = sys.argv[sys.argv.index("--") + 1:]
    os.makedirs(args[1], exist_ok=True)
    return args


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name):
    found = bpy.data.materials.get(name)
    if found:
        return found
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    return mat


class Builder:
    """Junta vertices, caras, uv, normales y color de vertice en una sola malla."""

    def __init__(self):
        self.verts, self.faces, self.uvs, self.normals, self.colors, self.mats = [], [], [], [], [], []

    def vert(self, p, uv, n, c=(0.0, 0.0, 1.0)):
        self.verts.append(tuple(p))
        self.uvs.append(uv)
        n = Vector(n)
        self.normals.append(tuple(n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))))
        self.colors.append((c[0], c[1], c[2], 1.0))
        return len(self.verts) - 1

    def face(self, idx, mat=0):
        self.faces.append(tuple(idx))
        self.mats.append(mat)

    def grid(self, rows, mat=0):
        for a, b in zip(rows, rows[1:]):
            for i in range(len(a) - 1):
                self.face((a[i], a[i + 1], b[i + 1], b[i]), mat)

    def tube(self, path, radii, sides, mat=0, v_scale=1.0, u_repeat=1.0, color=None, cap=True):
        """Tubo que sigue un camino. La costura duplica vertices para que la uv repita bien."""
        rows, dist = [], 0.0
        up = Vector((0, 0, 1))
        for i, p in enumerate(path):
            p = Vector(p)
            if i:
                dist += (p - Vector(path[i - 1])).length
            t = (Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])).normalized()
            ref = Vector((1, 0, 0)) if abs(t.dot(up)) > 0.9 else up
            side = t.cross(ref).normalized()
            other = side.cross(t).normalized()
            row = []
            for s in range(sides + 1):
                a = -2 * math.pi * s / sides
                n = side * math.cos(a) + other * math.sin(a)
                r = radii[i](a) if callable(radii[i]) else radii[i]
                c = color(p, i / (len(path) - 1)) if color else (0, 0, 1)
                row.append(self.vert(p + n * r, (u_repeat * s / sides, dist * v_scale), n, c))
            rows.append(row)
        self.grid(rows, mat)
        if cap:
            for row, flip in ((rows[0], True), (rows[-1], False)):
                pts = [Vector(self.verts[i]) for i in row[:-1]]
                c = sum(pts, Vector()) / len(pts)
                n = Vector(path[0]) - Vector(path[1]) if flip else Vector(path[-1]) - Vector(path[-2])
                col = self.colors[row[0]]
                ids = [self.vert(p, (0.5 + (p - c).dot(Vector((1, 0, 0))) * 2, 0.5 + (p - c).y * 2), n, col) for p in pts]
                self.face(ids[::-1] if flip else ids, mat)

    def box(self, center, size, mat=0, rot=None, uv=1.0, offset=(0, 0), jitter=0.0, rng=None):
        """Tabla: la veta (v) corre por el lado mas largo de la caja."""
        rot = rot or Matrix.Identity(3)
        h = Vector(size) / 2
        corner = {}
        for x in (-1, 1):
            for y in (-1, 1):
                for z in (-1, 1):
                    j = Vector([rng.uniform(-jitter, jitter) for _ in range(3)]) if jitter else Vector()
                    corner[(x, y, z)] = Vector((x * h.x, y * h.y, z * h.z)) + j
        longest = max(range(3), key=lambda i: size[i])
        for axis in range(3):
            a, b = [i for i in range(3) if i != axis]
            if b != longest and a == longest:
                a, b = b, a
            for s in (-1, 1):
                quad = []
                for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    k = [0, 0, 0]
                    k[axis], k[a], k[b] = s, u, v
                    quad.append(corner[tuple(k)])
                n = Vector((0, 0, 0))
                n[axis] = s
                if (quad[1] - quad[0]).cross(quad[2] - quad[0]).dot(n) < 0:
                    quad.reverse()
                n = (quad[1] - quad[0]).cross(quad[2] - quad[0]).normalized()
                ids = [self.vert(Vector(center) + rot @ q, (offset[0] + q[a] * uv, offset[1] + q[b] * uv), rot @ n) for q in quad]
                self.face(ids, mat)

    def face_outwards(self, mat):
        """Doble cara: el motor invierte la normal en el reverso, asi que el frente tiene que ser el lado de afuera."""
        for i, f in enumerate(self.faces):
            if self.mats[i] != mat:
                continue
            a, b, c = (Vector(self.verts[k]) for k in f[:3])
            n = sum((Vector(self.normals[k]) for k in f), Vector())
            if (b - a).cross(c - a).dot(n) < 0:
                self.faces[i] = f[::-1]

    def build(self, name, materials):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for m in materials:
            mesh.materials.append(material(m))
        mesh.polygons.foreach_set("material_index", self.mats)
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        loops = np.empty(len(mesh.loops), dtype=np.int32)
        mesh.loops.foreach_get("vertex_index", loops)
        layer = mesh.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", np.array(self.uvs, dtype=np.float32)[loops].ravel())
        col = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        col.data.foreach_set("color", np.array(self.colors, dtype=np.float32).ravel())
        mesh.color_attributes.active_color = col
        mesh.update()
        mesh.normals_split_custom_set_from_vertices(self.normals)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def wrap(b, center, axis, rx, ry, turns, pitch, thick, mat, seed=0):
    """Tiento enroscado alrededor de un mango."""
    rng = random.Random(seed)
    axis = axis.normalized()
    s = axis.orthogonal().normalized()
    o = axis.cross(s)
    steps = int(turns * 12)
    path = []
    for i in range(steps + 1):
        a = i / 12 * 2 * math.pi
        k = 1 + rng.uniform(-0.03, 0.03)
        path.append(center + axis * (pitch * (i / 12 - turns / 2)) + s * math.cos(a) * rx * k + o * math.sin(a) * ry * k)
    b.tube(path, [thick] * len(path), 5, mat, v_scale=4, cap=False)


def triangles(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def export(path, colors=True, animations=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", export_image_format="NONE", export_yup=True, export_apply=not animations,
        export_vertex_color="ACTIVE" if colors else "NONE", export_animations=animations,
        export_tangents=False, export_normals=True, export_materials="EXPORT",
    )


def copy_maps(source, target_dir, name, prefix=None):
    """Copia los mapas de un modelo o textura de Poly Haven con el nombre del material."""
    kinds = {"color": ("diff", "Diffuse"), "normal": ("nor_gl",), "orm": ("arm",)}
    for file in os.listdir(source):
        if prefix and not file.startswith(prefix):
            continue
        for kind, keys in kinds.items():
            if any(f"{k}_" in file for k in keys) and file.endswith(".jpg"):
                shutil.copy(os.path.join(source, file), os.path.join(target_dir, f"{name}.{kind}.jpg"))


def join_all():
    objs = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(objs) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return bpy.context.view_layer.objects.active


def only(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def decimate(obj, limit):
    count = triangles(obj)
    if count > limit:
        only(obj)
        mod = obj.modifiers.new("d", "DECIMATE")
        mod.ratio = limit * 0.985 / count
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="d")
    return obj


def weld(obj):
    """glTF corta los vertices en cada costura; sin soldarlos, el reductor no puede pasar de ahi."""
    only(obj)
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=max(obj.dimensions) * 1e-5)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.data.shade_smooth()
    return obj


def duplicate(obj, name):
    copy = obj.copy()
    copy.data = obj.data.copy()
    copy.name = copy.data.name = name
    bpy.context.scene.collection.objects.link(copy)
    return copy


def pixels(image):
    data = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], image.channels)


def save_pixels(data, path, colorspace="sRGB"):
    h, w = data.shape[:2]
    if data.shape[2] == 3:
        data = np.concatenate([data, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new("out", w, h, alpha=True)
    img.colorspace_settings.name = colorspace
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(data.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def bleed(rgb, mask, steps):
    """Extiende el color hacia lo transparente para que el mipmap no traiga halos."""
    rgb, known = rgb.copy(), mask.copy()
    fallback = rgb[mask].mean(axis=0) if mask.any() else np.zeros(3)
    for _ in range(steps):
        acc, num = np.zeros_like(rgb), np.zeros(known.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            num += k
        grow = (~known) & (num > 0)
        rgb[grow] = acc[grow] / num[grow][:, None]
        known |= grow
    rgb[~known] = fallback
    return rgb


def flat_scene(width, height, ortho, samples):
    """Camara ortografica sin luces ni correccion de color: lo emitido es lo que se guarda."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.transparent_max_bounces = 64
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.view_settings.view_transform = "Raw"
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    sc.render.image_settings.color_mode = "RGBA"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = ortho
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.clip_end = 500
    sc.collection.objects.link(cam)
    sc.camera = cam
    return cam


def render_pixels(tmp):
    bpy.context.scene.render.filepath = tmp
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(tmp)
    data = pixels(img).copy()
    bpy.data.images.remove(img)
    os.remove(tmp)
    a = data[..., 3:4]
    data[..., :3] = np.where(a > 1e-4, data[..., :3] / np.maximum(a, 1e-4), 0)
    return data


def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def write_json(path, data):
    with open(path, "w") as f:
        json.dump(data, f)
