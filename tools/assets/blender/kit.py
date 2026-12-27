"""Piezas sueltas para armar objetos: cajas con canto, caños, perfiles, tornos, telas y escaneos ya orientados."""
import math
import os
import random
import shutil

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from common import Builder, decimate, duplicate, material, only, triangles, weld

SRC = OUT = ""
rng = random.Random(1)
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


def setup(src, out, name):
    global SRC, OUT
    SRC, OUT = src, out
    rng.seed(name)


def rot(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 3, axis)


def flat(name, color, rough=0.6, metal=0.0, emission=None):
    """Material de un solo color, sin textura."""
    mat = material(name)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return name


def shade(obj, angle=38):
    obj.data.shade_smooth()
    obj.data.set_sharp_from_angle(angle=math.radians(angle))
    return obj


def place(obj, at=(0, 0, 0), turn=None, scale=1.0):
    s = Vector((scale,) * 3) if isinstance(scale, (int, float)) else Vector(scale)
    obj.data.transform(Matrix.Translation(Vector(at)) @ (turn or Matrix.Identity(3)).to_4x4() @ Matrix.Diagonal((*s, 1)))
    if s.x * s.y * s.z < 0:
        obj.data.flip_normals()
    return obj


def finish(bm, mat, at, turn, uv, round_axis=False, angle=38):
    """Textura proyectada en metros sobre la pieza sin girar: la veta corre por el lado mas largo."""
    bm.normal_update()
    size = [max(v.co[i] for v in bm.verts) - min(v.co[i] for v in bm.verts) for i in range(3)]
    longest = max(range(3), key=lambda i: size[i])
    layer = bm.loops.layers.uv.new("UVMap")
    off = (rng.random(), rng.random())
    for f in bm.faces:
        n = f.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        if round_axis and abs(n.z) < 0.75:
            mid = f.calc_center_median()
            base = math.atan2(mid.y, mid.x)
            for loop in f.loops:
                p = loop.vert.co
                r = math.hypot(p.x, p.y)
                d = (math.atan2(p.y, p.x) - base + math.pi) % (2 * math.pi) - math.pi if r > 1e-6 else 0
                loop[layer].uv = (off[0] + (base + d) * max(math.hypot(mid.x, mid.y), 0.004) * uv, off[1] + p.z * uv)
            continue
        a, b = [i for i in range(3) if i != axis]
        if a == longest:
            a, b = b, a
        for loop in f.loops:
            loop[layer].uv = (off[0] + loop.vert.co[a] * uv, off[1] + loop.vert.co[b] * uv)
    mesh = bpy.data.meshes.new("parte")
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material(mat))
    obj = bpy.data.objects.new("parte", mesh)
    bpy.context.scene.collection.objects.link(obj)
    shade(obj, angle)
    return place(obj, at, turn)


def box(size, at, mat, turn=None, bevel=0.0, uv=3.0, jitter=0.0, taper=None):
    """`taper` achica la cara de arriba (x, y)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if taper and v.co.z > 0 else (1, 1)
        v.co = Vector((v.co.x * size[0] * k[0], v.co.y * size[1] * k[1], v.co.z * size[2]))
        if jitter:
            v.co += Vector([rng.uniform(-jitter, jitter) for _ in range(3)])
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect="EDGES", profile=0.5)
    return finish(bm, mat, at, turn, uv)


def cyl(a, b, r, mat, r2=None, sides=14, bevel=0.0, uv=4.0, cap=True):
    """Caño macizo de `a` a `b`."""
    a, b = Vector(a), Vector(b)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=sides, radius1=r, radius2=r if r2 is None else r2, depth=(b - a).length)
    if bevel:
        rims = [e for e in bm.edges if any(len(f.verts) > 4 for f in e.link_faces)]
        bmesh.ops.bevel(bm, geom=rims, offset=bevel, segments=1, affect="EDGES", profile=0.5)
    return finish(bm, mat, (a + b) / 2, (b - a).to_track_quat("Z", "Y").to_matrix(), uv, True)


def pipe(a, b, r, bore, mat, sides=16, uv=4.0, depth=0.03, dark="bore"):
    """Caño con boca hueca en `b`."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    turn = d.to_track_quat("Z", "Y").to_matrix()
    ln = (b - a).length
    flat("bore", (0.012, 0.011, 0.010), 0.95)
    lathe([(0, 0), (r, 0), (r, ln - r * 0.12), (r * 0.93, ln), (bore, ln)], mat, a, turn, sides, uv)
    lathe([(bore, ln), (bore, ln - depth), (0, ln - depth)], dark, a, turn, sides, uv)


def lathe(profile, mat, at=(0, 0, 0), turn=None, sides=16, uv=4.0, angle=38):
    """Torno alrededor de Z con perfil (radio, altura) de abajo hacia arriba."""
    bm = bmesh.new()
    rows = []
    for r, z in profile:
        if r < 1e-6:
            rows.append([bm.verts.new((0, 0, z))])
        else:
            rows.append([bm.verts.new((r * math.cos(k / sides * 2 * math.pi), r * math.sin(k / sides * 2 * math.pi), z)) for k in range(sides)])
    for p, q in zip(rows, rows[1:]):
        for k in range(sides):
            n = (k + 1) % sides
            if len(p) == 1 and len(q) == 1:
                continue
            if len(p) == 1:
                bm.faces.new((p[0], q[n], q[k]))
            elif len(q) == 1:
                bm.faces.new((p[k], p[n], q[0]))
            else:
                bm.faces.new((p[k], p[n], q[n], q[k]))
    return finish(bm, mat, at, turn, uv, True, angle)


def prism(points, width, mat, at=(0, 0, 0), turn=None, bevel=0.0, uv=4.0, segments=1):
    """Perfil (y, z) con espesor en x."""
    bm = bmesh.new()
    face = bm.faces.new([bm.verts.new((-width / 2, y, z)) for y, z in points])
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    for v in out["geom"]:
        if isinstance(v, bmesh.types.BMVert):
            v.co.x += width
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel:
        rims = [e for e in bm.edges if any(len(f.verts) == len(points) and abs(f.normal.x) > 0.9 for f in e.link_faces)]
        bmesh.ops.bevel(bm, geom=rims, offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    return finish(bm, mat, at, turn, uv)


def from_builder(b, mats, angle=60):
    obj = b.build("parte", mats)
    weld(obj)
    return shade(obj, angle)


def tube(path, r, mat, sides=8, uv=6.0, cap=True, u=0.25):
    b = Builder()
    radii = r if isinstance(r, (list, tuple)) else [r] * len(path)
    b.tube([Vector(p) for p in path], radii, sides, 0, v_scale=uv, u_repeat=u, cap=cap)
    return from_builder(b, [mat])


def loft(stations, mat, sides=16, power=2.6, uv=3.0, u=0.35, lump=0.0, angle=50):
    """Forma redondeada: cada estacion es (centro, medio ancho en x, medio alto)."""
    b = Builder()
    radii = []
    for i, (_, w, h) in enumerate(stations):
        def radius(a, w=w, h=h, i=i):
            r = (abs(math.cos(a) / w) ** power + abs(math.sin(a) / h) ** power) ** (-1 / power)
            return r * (1 + lump * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, i * 0.45 + 5))))
        radii.append(radius)
    b.tube([Vector(s[0]) for s in stations], radii, sides, 0, v_scale=uv, u_repeat=u)
    return from_builder(b, [mat], angle)


def smooth_path(points, steps=6):
    """Curva suave (Catmull-Rom) por los puntos."""
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        a, b, c, d = pts[i - 1:i + 3]
        for s in range(steps):
            t = s / steps
            out.append(((b * 2) + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (b * 3 - a - c * 3 + d) * t ** 3) / 2)
    return out + [pts[-2]]


def bind(center, axis, rx, ry, turns, pitch, thick, mat, seed=0, sides=5):
    """Atadura enroscada."""
    from common import wrap
    b = Builder()
    wrap(b, Vector(center), Vector(axis), rx, ry, turns, pitch, thick, 0, seed)
    return from_builder(b, [mat])


def strap(ring, y0, y1, mat, thick=0.0012, turn=None, at=(0, 0, 0), uv=9):
    """Cinta cerrada alrededor de un contorno (x, z), de `y0` a `y1`."""
    b = Builder()
    ring = list(ring) + [ring[0]]
    cx = sum(p[0] for p in ring) / len(ring)
    cz = sum(p[1] for p in ring) / len(ring)
    dist = [0.0]
    for p, q in zip(ring, ring[1:]):
        dist.append(dist[-1] + math.dist(p, q))
    rows = []
    for y, out in ((y0, 0), (y0, thick), (y1, thick), (y1, 0)):
        row = []
        for (x, z), d in zip(ring, dist):
            n = Vector((x - cx, 0, z - cz)).normalized()
            row.append(b.vert(Vector((x, y, z)) + n * out, (d * uv, y * uv + out * uv), n))
        rows.append(row)
    b.grid(rows, 0)
    obj = from_builder(b, [mat], 40)
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return place(obj, at, turn)


def bolt(at, normal, r, mat, sides=6):
    n = Vector(normal).normalized()
    return cyl(Vector(at) - n * r * 0.3, Vector(at) + n * r * 0.7, r, mat, sides=sides, bevel=r * 0.18)


def scan(source, keep=None, limit=None, at=(0, 0, 0), turn=None, scale=1.0, glass=True):
    """Escaneo de Poly Haven con los mapas a su lado. Sin `glass`, saca los vidrios: opacos, taparian lo de atras."""
    before = set(bpy.data.objects)
    folder = os.path.join(SRC, source, "1k")
    bpy.ops.import_scene.gltf(filepath=os.path.join(folder, f"{source}.gltf"))
    objs = [o for o in bpy.data.objects if o not in before]
    for o in objs:
        o.data = o.data.copy() if o.data else None
    bpy.context.view_layer.update()
    meshes = [o for o in objs if o.type == "MESH" and o.data.materials and (keep is None or keep(o.name))]
    for o in [o for o in objs if o.type == "MESH" and o not in meshes]:
        bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if not glass:
        panes = {i for i, m in enumerate(obj.data.materials) if "lass" in m.name}
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in panes], context="FACES")
        bm.to_mesh(obj.data)
        bm.free()
    for i, slot in enumerate(obj.data.materials):
        name = slot.name.split(".")[0]
        obj.data.materials[i] = material(f"m_{name}")
        for kind, key in (("color", "diff"), ("normal", "nor_gl"), ("orm", "arm")):
            # Casi siempre el mapa se llama como el material; si no, como el modelo.
            paths = [os.path.join(folder, "textures", f"{n}_{key}_1k.jpg") for n in (name, source)]
            path = next((p for p in paths if os.path.exists(p)), None)
            if path and "lass" not in name:
                shutil.copy(path, os.path.join(OUT, f"m_{name}.{kind}.jpg"))
    if limit and triangles(obj) > limit:
        shade(decimate(weld(obj), limit), 45)
    return place(obj, at, turn, scale)


def bounds(obj):
    pts = [v.co for v in obj.data.vertices]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


def fit(obj, size, turn=None):
    """Lo lleva a la medida pedida, apoyado y centrado."""
    if turn:
        place(obj, turn=turn)
    lo, hi = bounds(obj)
    k = [size[i] / (hi[i] - lo[i]) for i in range(3)]
    mid = (lo + hi) / 2
    return place(obj, (-mid.x * k[0], -mid.y * k[1], -lo.z * k[2]), None, k)


def rest(obj, on, x, y, top=3.0):
    """Apoya `obj` sobre lo que haya debajo de (x, y)."""
    bpy.context.view_layer.update()
    lo, _ = bounds(obj)
    hit, point, *_ = on.ray_cast(Vector((x, y, top)), Vector((0, 0, -1)))
    return place(obj, (x, y, (point.z if hit else 0) - lo.z))


def handle(mat, bottom, top, r, seed=0, bend=0.012, sides=14):
    """Mango de rama trabajada, con nudos."""
    path, radii = [], []
    n = 20
    for i in range(n + 1):
        t = i / n
        path.append(Vector((0.004 * math.sin(t * 5 + seed), bend * math.sin(t * 3.4 + 0.4), bottom + (top - bottom) * t)))
        k = r * (1 + 0.26 * math.exp(-t * 9) + 0.12 * math.sin(t * 8 + seed))
        radii.append(lambda a, k=k, t=t: k * (1 + 0.14 * math.cos(2 * a) + 0.05 * math.sin(5 * a + t * 7)))
    b = Builder()
    b.tube(path, radii, sides, 0, v_scale=2, u_repeat=0.25)
    return from_builder(b, [mat])


def drop_small(obj, size):
    """Saca las piezas sueltas cuya diagonal no llega a `size`: de lejos no se ven y el reductor no puede juntarlas."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    seen, doomed = set(), []
    for start in bm.verts:
        if start in seen:
            continue
        island, queue = [start], [start]
        seen.add(start)
        while queue:
            for e in queue.pop().link_edges:
                for v in e.verts:
                    if v not in seen:
                        seen.add(v)
                        island.append(v)
                        queue.append(v)
        span = [max(v.co[i] for v in island) - min(v.co[i] for v in island) for i in range(3)]
        if Vector(span).length < size:
            doomed += island
    bmesh.ops.delete(bm, geom=doomed, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def reduce(source, limit, name):
    """Copia de `source` con `limit` triangulos o menos, sin puntas que se escapen del original."""
    lo, hi = bounds(source)
    size = (hi - lo).length
    best, escape = None, float("inf")
    for share in (0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.25, 0.3, 0.4):
        copy = weld(duplicate(source, name))
        if share:
            drop_small(copy, size * share)
        for _ in range(4):
            decimate(copy, limit)
        if not 0 < triangles(copy) <= limit:
            bpy.data.meshes.remove(copy.data)
            continue
        low, high = bounds(copy)
        out = max(max(lo[i] - low[i], high[i] - hi[i]) for i in range(3))
        if out < escape:
            if best:
                bpy.data.meshes.remove(best.data)
            best, escape = copy, out
        else:
            bpy.data.meshes.remove(copy.data)
        if escape < size * 0.006:
            break
    if not best:
        raise RuntimeError(f"No se pudo llevar {name} a {limit}")
    for v in best.data.vertices:
        v.co = Vector([min(hi[i], max(lo[i], v.co[i])) for i in range(3)])
    best.name = best.data.name = name
    return shade(best, 50)


def levels(obj, limits, name="LOD"):
    """`name`0 y sus reducciones."""
    if triangles(obj) > limits[0]:
        shade(decimate(weld(obj), limits[0]), 45)
    obj.name = obj.data.name = f"{name}0"
    count = triangles(obj)
    for i, limit in enumerate(limits[1:], 1):
        # Siempre baja de verdad: dos niveles iguales se fundirian en uno al empaquetar.
        count = min(limit, int(count * 0.45))
        reduce(obj, count, f"{name}{i}")


def gather(build):
    """Une en un objeto todo lo que arma `build`."""
    before = set(bpy.data.objects)
    build()
    parts = [o for o in bpy.data.objects if o not in before]
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def far(build, limit, name="LOD2"):
    """El nivel mas lejano armado aparte, cuando reducir el original lo rompe."""
    obj = gather(build)
    if triangles(obj) > limit:
        shade(decimate(weld(obj), limit), 45)
    obj.name = obj.data.name = name


# --- Con tapa ----------------------------------------------------------------------------------------------------------
def fit_all(objs, size, turn=None):
    """`fit` de varias partes como si fueran una."""
    if turn:
        for o in objs:
            place(o, turn=turn)
    ends = [bounds(o) for o in objs]
    lo = Vector([min(e[0][i] for e in ends) for i in range(3)])
    hi = Vector([max(e[1][i] for e in ends) for i in range(3)])
    k = [size[i] / (hi[i] - lo[i]) for i in range(3)]
    mid = (lo + hi) / 2
    move = (-mid.x * k[0], -mid.y * k[1], -lo.z * k[2])
    for o in objs:
        place(o, move, None, k)
    return lambda p: Vector([p[i] * k[i] + move[i] for i in range(3)])


def rings(loops, mat, first=False, last=False, uv=1.3):
    """Rectangulos (ancho, fondo, altura, ochava) unidos en orden. De abajo hacia arriba por afuera y de arriba hacia abajo por
    adentro, las caras miran para donde tienen que mirar. `first` y `last` cierran las puntas."""
    bm = bmesh.new()
    rows = []
    for w, d, z, *cut in loops:
        x, y, c = w / 2, d / 2, cut[0] if cut else 0
        pts = [(x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c), (-x + c, -y), (x - c, -y)] if c else [(x, -y), (x, y), (-x, y), (-x, -y)]
        rows.append([bm.verts.new((*p, z)) for p in pts])
    n = len(rows[0])
    for p, q in zip(rows, rows[1:]):
        for k in range(n):
            bm.faces.new((p[k], p[(k + 1) % n], q[(k + 1) % n], q[k]))
    if first:
        bm.faces.new(rows[0][::-1])
    if last:
        bm.faces.new(rows[-1])
    return finish(bm, mat, (0, 0, 0), None, uv)


def painted_as(obj, scanned):
    """`obj` liso, del color que tiene el medio de la cara mas grande de un escaneo."""
    mesh = scanned.data
    face = max((p for p in mesh.polygons if abs(p.normal.z) < 0.5), key=lambda p: p.area)
    uvs = [mesh.uv_layers.active.data[i].uv for i in face.loop_indices]
    mid = sum(uvs[1:], uvs[0].copy()) / len(uvs)
    for loop in obj.data.uv_layers.active.data:
        loop.uv = mid
    obj.data.uv_layers.active.name = mesh.uv_layers.active.name
    obj.data.materials[0] = mesh.materials[face.material_index]
    return obj


def lidded(body, lid, axis, limits, share, far_body=None, far_lid=None):
    """Cajon y tapa por separado: `LOD0..2`, `LID0..2` y el vacio `hinge` en el eje. `share` = triangulos de la tapa por nivel; el
    resto del tope es del cajon."""
    for obj, name, tops, own in ((body, "LOD", [a - b for a, b in zip(limits, share)], far_body), (lid, "LID", list(share), far_lid)):
        levels(obj, tops[:2] if own else tops, name)
        if own:
            far(own, tops[2], f"{name}2")
    hinge = bpy.data.objects.new("hinge", None)
    hinge.location = (0, axis[1], axis[2])
    bpy.context.scene.collection.objects.link(hinge)
    print("TRIS", {o.name: triangles(o) for o in bpy.data.objects if o.type == "MESH"}, [round(c, 4) for c in hinge.location])
