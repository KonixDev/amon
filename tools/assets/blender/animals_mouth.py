"""La boca de los animales: los originales la traen cerrada y pintada. Aca se corta la malla por la linea de los labios, se le
arma un adentro (paladar, piso, garganta, lengua y dientes) y se suma un hueso, `jawbone`, que baja la mandibula.

El adentro no lleva textura: va marcado en el color de vertice. Verde 1 = boca; azul = 0 garganta, 0,5 encia y lengua, 1 diente
(`entities/animals.blood` tiene los colores). Cerrada no se ve nada: todo queda metido en la cabeza."""
import math

import bmesh
import numpy as np
from mathutils import Vector

JAW = "jawbone"

# La linea de los labios vista de costado, en metros (y hacia adelante, z arriba), de la comisura a la punta; donde articula la
# mandibula; y dientes: largo del colmillo respecto del largo de la boca, y si tiene incisivos arriba y muelas a la vista.
MOUTHS = {
    "wolf": (((0.586, 0.690), (0.600, 0.677), (0.612, 0.667), (0.625, 0.660), (0.640, 0.6555), (0.72, 0.6545)), (0.556, 0.702), 0.20, True),
    "white_wolf": (((0.568, 0.695), (0.585, 0.689), (0.600, 0.6825), (0.615, 0.677), (0.630, 0.6742), (0.642, 0.6752), (0.72, 0.678)), (0.538, 0.708), 0.20, True),
    "bear": (((0.838, 0.781), (0.850, 0.772), (0.870, 0.763), (0.890, 0.757), (0.910, 0.754), (0.925, 0.7555), (1.05, 0.757)), (0.785, 0.806), 0.22, True),
    "polar_bear": (((1.120, 0.909), (1.150, 0.906), (1.173, 0.899), (1.190, 0.889), (1.205, 0.880), (1.225, 0.869), (1.35, 0.850)), (1.050, 0.935), 0.20, True),
    "boar": (((0.606, 0.430), (0.630, 0.414), (0.650, 0.402), (0.664, 0.394), (0.676, 0.385), (0.75, 0.360)), (0.556, 0.446), 0.0, True),
    "doe": (((0.733, 1.097), (0.745, 1.0915), (0.760, 1.088), (0.775, 1.0885), (0.795, 1.0875), (0.88, 1.085)), (0.640, 1.135), 0.0, False),
    "stag": (((0.828, 1.239), (0.842, 1.234), (0.858, 1.231), (0.875, 1.231), (0.895, 1.2285), (1.00, 1.226)), (0.725, 1.283), 0.0, False),
}


def smooth(a, b, x):
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def add_jaw(names, parents, rest, levels, kind):
    """Corta la boca en los niveles que se ven de cerca. Devuelve los huesos con `jawbone` al final."""
    line, hinge, _, _ = MOUTHS[kind]
    lips = [v for v in levels[0].data.vertices if v.co.y > line[0][0] and v.co.z > np.interp(v.co.y, *zip(*line))]
    total = {}
    for v in lips:
        for g in v.groups:
            name = levels[0].vertex_groups[g.group].name
            total[name] = total.get(name, 0) + g.weight
    holder = max(total, key=total.get)
    middle = float(np.mean([v.co.x for v in lips]))
    for level in levels[:2]:
        before = len(level.data.polygons)
        cut(level, kind, holder)
        print("MOUTH", kind, level.name, "cuelga de", holder, "triangulos", before, "->", len(level.data.polygons))
    for level in levels[2:]:
        level.vertex_groups.new(name=JAW)
    return [*names, JAW], [*parents, list(names).index(holder)], np.vstack([rest, [middle, *hinge]])


def cut(obj, kind, holder):
    line, hinge, fang, chews = MOUTHS[kind]
    ys, zs = (np.array(c) for c in zip(*line))
    corner = ys[0]
    lip = lambda y: float(np.interp(y, ys, zs))
    jaw_group = obj.vertex_groups.new(name=JAW).index
    hold_group = obj.vertex_groups[holder].index
    heads = {g.index for g in obj.vertex_groups if any(k in g.name for k in ("head", "jaw", "ear"))}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    deform, paint, uv = bm.verts.layers.deform.active, bm.verts.layers.float_color["Col"], bm.loops.layers.uv.active
    # Al nivel del medio le faltan puntos en el hocico: con siete no se dibuja una boca.
    for _ in range(3):
        coarse = [e for e in bm.edges if e.calc_length() > 0.24 * (ys[-2] - corner) and all(v.co.y > corner - 0.02 for v in e.verts)
                  and min(abs(v.co.z - lip(v.co.y)) for v in e.verts) < 0.12 * (ys[-2] - corner)]
        if not coarse:
            break
        bmesh.ops.subdivide_edges(bm, edges=coarse, cuts=1)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    above = {v: v.co.z - lip(v.co.y) for v in bm.verts}

    # Los triangulos que cruza la linea se parten justo ahi; si pasa cerca de una punta, se corre la punta.
    def crossing(e):
        a, b = e.verts
        return min(a.co.y, b.co.y) > corner - 1e-6 and above[a] * above[b] < 0

    for e in [e for e in bm.edges if crossing(e)]:
        a, b = e.verts
        if above[a] * above[b] >= 0:
            continue
        t = above[a] / (above[a] - above[b])
        near = a if t < 0.22 else b if t > 0.78 else None
        if near:
            near.co = a.co.lerp(b.co, t)
            above[near] = 0.0
    for e in [e for e in bm.edges if crossing(e)]:
        a, b = e.verts
        _, v = bmesh.utils.edge_split(e, a, above[a] / (above[a] - above[b]))
        above[v] = 0.0
    for f in [f for f in bm.faces if sum(above[v] == 0.0 for v in f.verts) >= 2]:
        on = [v for v in f.verts if above[v] == 0.0]
        for i, a in enumerate(on):
            b = on[(i + 1) % len(on)]
            if a is not b and not bm.edges.get((a, b)) and f.is_valid and a in f.verts and b in f.verts:
                bmesh.utils.face_split(f, a, b)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

    # El corte es una sola tira, de una comisura a la otra.
    seam = [e for e in bm.edges if all(above[v] == 0.0 for v in e.verts) and len({above_side(f, above) for f in e.link_faces}) == 2]
    path = longest(seam)
    normals = {tuple(v.co): v.normal.copy() for v in path}
    print("MOUTH", kind, obj.name, "labio de", len(path), "puntos, de x", round(path[0].co.x, 3), "a", round(path[-1].co.x, 3), "comisuras en y", round(path[0].co.y, 3), round(path[-1].co.y, 3))
    places = [v.co.copy() for v in path]
    skins = [tuple(next(l for l in v.link_loops)[uv].uv) for v in path]
    bmesh.ops.split_edges(bm, edges=[bm.edges.get(pair) for pair in zip(path, path[1:])])
    seat = {tuple(p) for p in places}
    lower_lip = set()
    for v in bm.verts:
        if (tuple(v.co) in seat or (v.co.y > corner and abs(v.co.z - lip(v.co.y)) < 2e-4)) and v.link_faces and all(above_side(f, above, lip) < 0 for f in v.link_faces):
            lower_lip.add(v)

    front = max(p.y for p in places)
    long = front - corner
    under = [v for v in bm.verts if v.co.y > corner and v.co.z < lip(v.co.y) + 1e-5]
    def thickness(y):
        near = [v.co.z for v in under if abs(v.co.y - y) < 0.18 * long]
        return max(lip(y) - min(near), 0.004) if near else 0.004

    # Cuanto acompaña cada punto a la mandibula.
    slope = (zs[0] - hinge[1]) / (corner - hinge[0])
    deep = 0.6 * thickness(corner + 0.1 * long)
    for v in bm.verts:
        y, z = v.co.y, v.co.z
        if y <= hinge[0]:
            continue
        if y >= corner:
            down = lip(y) - z
            if v not in lower_lip and (down < 1e-5 or tuple(v.co) in seat):
                share = 0.0
                if tuple(v.co) in (tuple(places[0]), tuple(places[-1])):
                    share = 0.35
            else:
                share = max(smooth(0, deep, down), 0.35 + 0.65 * smooth(corner, corner + 0.25 * long, y))
        else:
            down = hinge[1] + slope * (y - hinge[0]) - z
            share = smooth(0, deep * 1.6, down) * smooth(hinge[0], corner, y)
            if "wolf" in kind:
                # Mas abajo cuelga la melena: esa es del cuello.
                share *= min(1.0, 1.6 * sum(w for g, w in v[deform].items() if g in heads))
        if share > 0.004:
            for g in list(v[deform].keys()):
                v[deform][g] *= 1 - share
            v[deform][jaw_group] = share

    # --- el adentro ---------------------------------------------------------------------------------------------
    inside = []

    def point(co, share, tone, skin):
        v = bm.verts.new(co)
        v[deform][hold_group], v[deform][jaw_group] = 1 - share, share
        v[paint] = (0.0, 1.0, tone, 1.0)
        inside.append((v, skin))
        return v

    def face(*corners, toward):
        """Mirando hacia `toward`; los que quedarian en nada se saltean."""
        if len(set(corners)) < 3 or bm.faces.get(corners):
            return
        f = bm.faces.new(corners)
        f.normal_update()
        f.smooth = True
        if f.normal.dot(Vector(toward) - f.calc_center_median()) < 0:
            f.normal_flip()

    n = len(places)
    middle = np.mean([p.x for p in places])
    def center(y):
        """La cabeza no siempre mira derecho: el medio de la boca a esa altura."""
        left = np.interp(y, *side(places[: n // 2 + 1]))
        right = np.interp(y, *side(places[n // 2:]))
        return (left + right) / 2, abs(right - left) / 2
    rise, sink = 0.10 * long, min(0.10 * long, 0.45 * thickness(front - 0.15 * long))
    skin = skins[n // 2]
    throat = [point((middle + (p.x - middle) * 0.62, corner - 0.30 * long, p.z + 0.02 * long), 0.35, 0.0, skin) for p in (places[0], places[-1])]
    hollow = Vector((middle, corner + 0.45 * long, lip(corner + 0.45 * long)))
    for up in (True, False):
        rim = [point(p, 0.35 if i in (0, n - 1) else (0.0 if up else 0.35 + 0.65 * smooth(corner, corner + 0.25 * long, p.y)), 0.30, skins[i]) for i, p in enumerate(places)]
        ring = [throat[0]]
        for i, p in enumerate(places[1:-1], 1):
            x = middle + (p.x - middle) * 0.80
            y = corner + (p.y - corner) * 0.90
            share = 0.0 if up else 0.35 + 0.65 * smooth(corner, corner + 0.25 * long, p.y)
            ring.append(point((x, y, p.z + (rise if up else -sink)), share, 0.24, skins[i]))
        ring.append(throat[1])
        for i in range(n - 1):
            face(rim[i], rim[i + 1], ring[i + 1], toward=hollow)
            face(rim[i], ring[i + 1], ring[i], toward=hollow)
        # El paladar (o el piso) se cose de un lado al otro, de la garganta a la punta.
        i, j = 0, n - 1
        look = hollow + Vector((0, 0, -long if up else long))
        while j - i > 1:
            if ring[i + 1].co.y <= ring[j - 1].co.y:
                face(ring[i], ring[j], ring[i + 1], toward=look)
                i += 1
            else:
                face(ring[i], ring[j], ring[j - 1], toward=look)
                j -= 1

    def cone(y, across, base, tip, wide, share, lean=0.0, sides=5):
        """Un diente. `across` = -1 a 1, de un lado al otro de la boca; `base` y `tip`, respecto de la linea."""
        mid, half = center(y)
        x = mid + across * half
        foot = [point((x + wide * math.cos(a), y + wide * math.sin(a), lip(y) + base), share, 0.82, skin) for a in (2 * math.pi * k / sides for k in range(sides))]
        top = point((x - 0.1 * across * wide, y + lean, lip(y) + tip), share, 1.0, skin)
        core = Vector((x, y, lip(y) + (base + tip) / 2))
        for k in range(sides):
            a, b = foot[k], foot[(k + 1) % sides]
            face(a, b, top, toward=(a.co + b.co) - core)

    detailed = obj.name == "LOD0"
    if fang:
        # Los de arriba van apenas adelante o atras de los de abajo: al cerrar se cruzan sin tocarse.
        size = fang * long
        y = front - 0.20 * long
        for s in (-1, 1):
            cone(y - 0.10 * long, 0.76 * s, rise * 1.1, -min(size * 0.75, thickness(y) * 0.5), size * 0.24, 0.0, -0.1 * size)
            cone(y, 0.68 * s, -sink * 0.7, size * 0.8, size * 0.21, 1.0, -0.15 * size)
    if detailed:
        small = 0.055 * long
        for k in range(6):
            across = (k - 2.5) / 2.5
            if fang:
                cone(front - (0.10 + 0.05 * across ** 2) * long, 0.52 * across, rise * 1.05, -min(small * 0.9, thickness(front - 0.12 * long) * 0.4), small * 0.36, 0.0, 0.0, 4)
            cone(front - (0.12 + 0.05 * across ** 2) * long, 0.48 * across, -sink * 0.6, small * (0.9 if fang else 0.5), small * 0.36, 1.0, 0.0, 4)
        if chews:
            for k in range(4):
                y = corner + (0.16 + 0.15 * k) * long
                for s in (-1, 1):
                    big = small * (1.5 - 0.15 * k)
                    cone(y, 0.80 * s, rise * 1.1, -min(big * 0.6, thickness(y) * 0.45), big * 0.55, 0.0, 0.0, 4)
                    cone(y + 0.07 * long, 0.70 * s, -sink * 0.7, big * 0.6, big * 0.50, 0.35 + 0.65 * smooth(corner, corner + 0.25 * long, y + 0.07 * long), 0.0, 4)
        # La lengua: una lonja con un surco al medio.
        rows = []
        for k in range(7):
            t = k / 6
            y = corner - 0.22 * long + t * 1.04 * long
            mid, half = center(max(y, corner + 0.05 * long))
            wide = half * 0.55 * (1 - 0.75 * max(0, t - 0.72) / 0.28)
            base = lip(max(y, corner)) - sink * 0.95
            top = base + (0.9 * sink + 0.05 * long) * (1 - 0.55 * smooth(0.7, 1, t))
            share = 0.35 + 0.65 * smooth(corner, corner + 0.25 * long, y)
            rows.append([point((mid + wide * a, y, base if abs(a) == 1 else top - (0.012 * long if a == 0 else 0)), share, 0.46, skin) for a in (-1, -0.55, 0, 0.55, 1)])
        below = Vector((middle, corner + 0.4 * long, lip(corner) - 10 * long))
        for a, b in zip(rows, rows[1:]):
            for k in range(4):
                up = (a[k].co + b[k + 1].co) - below
                face(a[k], a[k + 1], b[k + 1], toward=up)
                face(a[k], b[k + 1], b[k], toward=up)

    spot = dict(inside)
    for v, where in spot.items():
        for l in v.link_loops:
            l[uv].uv = where
    bm.normal_update()
    bm.verts.index_update()
    # Los labios guardan la normal de antes del corte: cerrada, la costura no se nota.
    fresh = {v.index: normals[tuple(v.co)] for v in bm.verts if v not in spot and tuple(v.co) in normals}
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.validate()
    obj.data.shade_smooth()
    all_normals = [fresh.get(v.index, v.normal.copy()) for v in obj.data.vertices]
    obj.data.normals_split_custom_set_from_vertices(all_normals)
    obj.data.update()


def above_side(face, above, lip=None):
    """De que lado de los labios esta: por sus puntas que no son del corte y, si las tres lo son, por el medio."""
    total = sum(above.get(v, 0.0) for v in face.verts)
    if total == 0 and lip:
        middle = face.calc_center_median()
        total = middle.z - lip(middle.y)
    return 1 if total > 0 else -1


def side(points):
    """Ancho a cada altura de la boca, para interpolar: de la comisura a la punta."""
    pairs = sorted((p.y, p.x) for p in points)
    return [a for a, _ in pairs], [b for _, b in pairs]


def longest(edges):
    """Los puntos de la tira mas larga de aristas, en orden."""
    links = {}
    for e in edges:
        a, b = e.verts
        links.setdefault(a, []).append(b)
        links.setdefault(b, []).append(a)
    best = []
    for start in [v for v, near in links.items() if len(near) == 1]:
        path, seen = [start], {start}
        while True:
            onward = [v for v in links[path[-1]] if v not in seen]
            if not onward:
                break
            path.append(onward[0])
            seen.add(onward[0])
        if len(path) > len(best):
            best = path
    if len(best) < 6:
        raise SystemExit("MOUTH: la linea de los labios no cruza la malla")
    return best if best[0].co.x < best[-1].co.x else best[::-1]
