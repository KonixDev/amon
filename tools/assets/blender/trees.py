"""Arboles de AMON: tronco con corteza escaneada y ramas planas con aguja dibujada aca mismo."""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from common import (Builder, bleed, cli, copy_maps, export, flat_scene, render_pixels, reset, save_pixels, to_srgb,
                    triangles, write_json)

SRC, OUT, *ONLY = cli()
TMP = os.path.join(OUT, f"_tmp{os.getpid()}.exr")


# --- Textura de follaje ------------------------------------------------------------------------------------------

class Cards:
    """Tiras finas con color y normal propios: agujas, ramitas y hojas."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []

    def strip(self, a, b, w0, w1, color, normal):
        a, b = Vector(a), Vector(b)
        d = (b - a)
        s = Vector((-d.y, d.x, 0)).normalized()
        i = len(self.v)
        self.v += [a - s * w0, a + s * w0, b + s * w1, b - s * w1]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c += [color] * 4
        self.n += [(normal + s * k).normalized() for k in (-0.5, 0.5, 0.5, -0.5)]

    def leaf(self, a, d, length, width, color, normal):
        a, d = Vector(a), Vector(d).normalized()
        s = Vector((-d.y, d.x, 0))
        i = len(self.v)
        self.v += [a, a + d * length * 0.45 + s * width, a + d * length, a + d * length * 0.45 - s * width]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c += [color, color, tuple(x * 1.15 for x in color), color]
        self.n += [normal, (normal + s * 0.4).normalized(), normal, (normal - s * 0.4).normalized()]


def shade(rng, base, spread=0.25):
    k = 1 + rng.uniform(-spread, spread)
    return tuple(max(0.0, x * k * (1 + rng.uniform(-0.07, 0.07))) for x in base)


def needles(cards, rng, a, b, length, density, color, z):
    """Ramita con agujas a los dos lados, mas cortas en la punta."""
    a, b = Vector(a), Vector(b)
    d = b - a
    n = max(4, int(d.length * density))
    u = d.normalized()
    cards.strip((*a.xy, z), (*b.xy, z), 0.0035, 0.0015, shade(rng, (0.075, 0.045, 0.028)), Vector((0, 0, 1)))
    for i in range(n):
        t = i / n
        p = a + d * t
        for side in (-1, 1, rng.choice((-1, 1))):
            ang = side * math.radians(rng.uniform(28, 68) * (1 - 0.35 * t))
            dirn = Matrix.Rotation(ang, 3, "Z") @ u
            ln = length * (1 - 0.5 * t ** 2) * rng.uniform(0.7, 1.1)
            normal = Vector((dirn.x * 0.38, dirn.y * 0.38, 0.85)).normalized()
            h = z + rng.uniform(0.001, 0.02)
            cards.strip((p.x, p.y, h), (p.x + dirn.x * ln, p.y + dirn.y * ln, h), 0.0021, 0.0007, shade(rng, color, 0.4), normal)


def conifer_bough(cards, rng, cx, spec):
    """Rama entera: base abajo en y=0, punta arriba en y=2, ancho +-0.48."""
    main, bend = [], rng.uniform(-0.05, 0.05)
    for i in range(24):
        t = i / 23
        main.append(Vector((cx + bend * math.sin(t * 3) + 0.012 * math.sin(t * 17), 1.95 * t, 0)))
    for i in range(23):
        cards.strip((*main[i].xy, 0.03), (*main[i + 1].xy, 0.03), 0.011 * (1 - i / 25), 0.011 * (1 - (i + 1) / 25),
                    shade(rng, (0.085, 0.055, 0.035), 0.1), Vector((0, 0, 1)))
    twigs = spec["twigs"]
    for i in range(twigs):
        t = 0.05 + 0.93 * i / twigs + rng.uniform(-0.015, 0.015)
        if t < 0.3 and rng.random() < spec["bare"]:
            continue
        p = main[min(22, max(0, int(t * 23)))]
        side = 1 if i % 2 else -1
        reach = 0.44 * min(1, (0.32 + 2.6 * t)) * (1 - max(0, t - 0.45) / 0.62) * rng.uniform(0.7, 1.08) + 0.05
        ang = math.radians(rng.uniform(38, 60))
        tip = p + Vector((side * math.sin(ang), math.cos(ang), 0)) * reach
        tip.x = max(cx - 0.47, min(cx + 0.47, tip.x))
        tip.y = min(1.97, tip.y)
        color = [c * (1 + 0.25 * t) for c in spec["color"]]
        if rng.random() < spec["dead"]:
            color = (0.16, 0.10, 0.05)
        z = rng.uniform(0, 0.06)
        needles(cards, rng, p, tip, spec["needle"], spec["density"], color, z)
        for k in range(spec["sub"]):
            s = rng.uniform(0.25, 0.8)
            q = p.lerp(tip, s)
            sub = q + (Matrix.Rotation(math.radians(rng.choice((-1, 1)) * rng.uniform(28, 50)), 3, "Z") @ (tip - p)) * (0.5 * (1 - s) + 0.12)
            sub.x = max(cx - 0.485, min(cx + 0.485, sub.x))
            sub.y = min(1.98, sub.y)
            needles(cards, rng, q, sub, spec["needle"] * 0.9, spec["density"], color, z + 0.01)
    needles(cards, rng, main[17], main[23], spec["needle"], spec["density"], [c * 1.25 for c in spec["color"]], 0.05)


def shrub_bough(cards, rng, cx, spec):
    def grow(p, d, length, depth):
        q = p + d * length
        if abs(q.x - cx) > 0.40 or q.y > 1.88:
            d = Vector((-0.5 * d.x, abs(d.y), 0)).normalized()
            q = p + d * length * 0.6
        if abs(q.x - cx) > 0.44 or q.y > 1.92:
            return
        w = 0.004 * (depth + 1)
        cards.strip((*p.xy, 0.01 * depth), (*q.xy, 0.01 * depth), w, w * 0.7, shade(rng, (0.10, 0.07, 0.05)), Vector((0, 0, 1)))
        if depth <= 1:
            for _ in range(int(length * 95)):
                s = p.lerp(q, rng.random())
                a = rng.uniform(-1.5, 1.5)
                dd = Matrix.Rotation(a, 3, "Z") @ d
                n = Vector((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), 1)).normalized()
                base = spec["color"] if rng.random() > spec["dead"] else (0.20, 0.13, 0.06)
                cards.leaf((s.x, s.y, rng.uniform(0.02, 0.1)), (dd.x, dd.y, 0), rng.uniform(0.035, 0.06), rng.uniform(0.009, 0.014), shade(rng, base, 0.35), n)
        if depth:
            for _ in range(4):
                s = rng.uniform(0.35, 1.0)
                grow(p.lerp(q, s), (Matrix.Rotation(rng.uniform(-0.85, 0.85), 3, "Z") @ d).normalized(), length * rng.uniform(0.42, 0.66), depth - 1)
    for a in (-0.30, 0.04, 0.27):
        grow(Vector((cx + a * 0.15, 0, 0)), Vector((math.sin(a), math.cos(a), 0)), 0.72, 3)


FOLIAGE = {
    "needles_spruce": dict(fn=conifer_bough, twigs=46, sub=3, needle=0.040, density=150, bare=0.35, dead=0.025, color=(0.058, 0.076, 0.046)),
    "needles_pine": dict(fn=conifer_bough, twigs=26, sub=3, needle=0.085, density=120, bare=0.75, dead=0.04, color=(0.078, 0.094, 0.056)),
    "leaves_bush": dict(fn=shrub_bough, dead=0.22, color=(0.082, 0.092, 0.045)),
}


def emission(name, attribute, view=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out, em = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeEmission")
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = attribute
    nt.links.new(at.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return mat


def draw_foliage(name, spec):
    reset()
    rng = random.Random(name)
    cards = Cards()
    for cx in (-0.5, 0.5):
        spec["fn"](cards, rng, cx, spec)
    mesh = bpy.data.meshes.new("cards")
    mesh.from_pydata(cards.v, [], cards.f)
    for key, data in (("col", cards.c), ("nrm", [(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5) for n in cards.n])):
        attr = mesh.color_attributes.new(key, "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", np.concatenate([np.array(data, np.float32), np.ones((len(data), 1), np.float32)], 1).ravel())
    obj = bpy.data.objects.new("cards", mesh)
    bpy.context.scene.collection.objects.link(obj)
    cam = flat_scene(1024, 1024, 2.0, 24)
    cam.location = (0, 1.0, 10)
    mesh.materials.append(emission("c", "col"))
    color = render_pixels(TMP)
    mesh.materials[0] = emission("n", "nrm")
    normal = render_pixels(TMP)
    # Se engorda un poco el alfa: con mipmaps las agujas finas desaparecen a lo lejos.
    alpha = np.clip(color[..., 3] * 1.25, 0, 1)
    mask = color[..., 3] > 0.25
    rgb = bleed(color[..., :3], mask, 24)
    nrm = bleed(normal[..., :3], mask, 24)
    save_pixels(np.dstack([to_srgb(rgb), alpha]), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(nrm, os.path.join(OUT, f"{name}.normal.png"), "Non-Color")


# --- Geometria ---------------------------------------------------------------------------------------------------

def smooth_noise(rng, n, amp):
    keys = [rng.uniform(-amp, amp) for _ in range(n + 2)]

    def at(t):
        x = max(0, min(0.9999, t)) * n
        i = int(x)
        f = x - i
        f = f * f * (3 - 2 * f)
        return keys[i] * (1 - f) + keys[i + 1] * f
    return at


SPECIES = {
    # Abeto angosto y tupido.
    "pine_a": dict(kind="conifer", foliage="needles_spruce", height=14.5, radius=0.21, crown=0.10, spread=2.6, power=0.85, whorls=36, per=(6, 9), lean=0.25, far=2, droop=0.42, gap=0.10, seed=11),
    # Abeto golpeado por el viento: copa corrida hacia un lado, con huecos.
    "pine_b": dict(kind="conifer", foliage="needles_spruce", height=10.5, radius=0.19, crown=0.14, spread=2.7, power=0.65, whorls=28, per=(7, 10), lean=0.9, far=1, droop=0.25, gap=0.20, wind=0.5, seed=23),
    # Pino viejo: tronco pelado y copa alta en penachos.
    "pine_c": dict(kind="conifer", foliage="needles_pine", height=15.5, radius=0.26, crown=0.42, spread=3.3, power=0.42, whorls=21, per=(8, 11), lean=0.7, far=1, droop=-0.02, gap=0.22, stubs=16, seed=37),
    "dead_tree": dict(kind="dead", bark="bark_dead", foliage=None, height=9.5, radius=0.22, lean=0.8, seed=41),
    "bush": dict(kind="bush", foliage="leaves_bush", height=1.9, seed=53),
}


def card(b, base, direction, length, width, up, level, tile, wind, phase, occl, droop, center, vfold=0.18):
    """Rama plana curvada. nivel 0: pliegue en V y tres tramos; 1: dos tramos; 2: un solo cuadro."""
    segs, cols = ((3, 3), (2, 2), (1, 2))[level]
    d = direction.normalized()
    side = d.cross(up)
    side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
    lift = side.cross(d).normalized()
    u0 = 0.0 if tile == 0 else 0.5
    rows = []
    for i in range(segs + 1):
        t = i / segs
        mid = base + d * (length * t) - Vector((0, 0, 1)) * (droop * length * t * t)
        row = []
        for c in range(cols):
            x = c / (cols - 1) * 2 - 1
            p = mid + side * (x * width / 2) - lift * (abs(x) * width * vfold if cols == 3 else 0)
            out = p - center(p)
            n = out.normalized() * 0.8 + Vector((0, 0, 0.45)) + lift * 0.25
            o = occl * (0.55 + 0.45 * t)
            row.append(b.vert(p, (u0 + (x * 0.5 + 0.5) * 0.5, t), n, (wind * (0.15 + 0.85 * t), phase, min(1, o))))
        rows.append(row)
    b.grid(rows, 1)


def conifer(spec, level):
    rng = random.Random(spec["seed"])
    H, R = spec["height"], spec["radius"]
    nx, ny = smooth_noise(rng, 4, spec["lean"] * 0.4), smooth_noise(rng, 4, spec["lean"] * 0.4)
    la = rng.uniform(0, 6.28)
    x0, y0 = nx(0), ny(0)

    def axis(z):
        t = max(0, z / H)
        k = spec["lean"] * t * t
        return Vector((nx(t) - x0 + math.cos(la) * k, ny(t) - y0 + math.sin(la) * k, z))

    b = Builder()
    rings, sides = ((16, 10), (8, 6), (4, 4))[level]
    path, radii = [], []
    for i in range(rings + 1):
        t = (i / rings) ** 1.25
        path.append(axis(t * H * 0.985))
        flare = 1 + 0.75 * math.exp(-t * H / 0.28)
        radii.append(max(0.012, R * (1 - t) ** 0.9 * flare))
    path[0].z = -0.35
    b.tube(path, radii, sides, 0, v_scale=0.5, u_repeat=2, cap=False,
           color=lambda p, t: (0.35 * max(0, p.z / H) ** 2, 0.0, 0.55 + 0.45 * min(1, abs(p.z) / H * 2)))

    crown = spec["crown"] * H
    count = 0
    for w in range(spec["whorls"]):
        f = (w + rng.uniform(-0.35, 0.35)) / spec["whorls"]
        f = max(0, min(0.985, f))
        z0 = crown + (H - crown) * f
        per = rng.randint(*spec["per"])
        spin = rng.uniform(0, 6.28)
        layer = rng.uniform(0.75, 1.12)
        for k in range(per):
            # El azar se consume igual en los tres niveles: asi la silueta no salta al cambiar.
            r = [rng.random() for _ in range(12)]
            count += 1
            if r[0] < spec["gap"]:
                continue
            a = spin + 6.283 * k / per + (r[1] - 0.5) * 0.9
            z = z0 + (r[2] - 0.5) * 0.5
            reach = spec["spread"] * ((1 - f) ** spec["power"]) * layer * (0.7 + 0.5 * r[3]) + 0.28
            if f < 0.18 and spec["power"] > 0.5:
                reach *= 0.62 + f * 2.1
            if "wind" in spec:
                reach *= 1 + spec["wind"] * math.cos(a - la)
            origin = axis(min(z, H * 0.985))
            slope = (-0.28 + 1.0 * f ** 1.5 + (r[4] - 0.5) * 0.35) if spec["power"] > 0.5 else (0.15 + 0.7 * f + (r[4] - 0.5) * 0.5)
            d = Vector((math.cos(a), math.sin(a), slope)).normalized()
            width = reach * (0.62 + 0.18 * r[5])
            wind, phase = 0.35 + 0.65 * z / H, r[6]
            occl = 0.45 + 0.5 * min(1, reach / 2.5) * (0.6 + 0.4 * f)
            if z > H * 0.86:
                occl = 0.95
            tilt = Vector((0, 0, 1)) + Vector((-math.sin(a), math.cos(a), 0)) * ((r[7] - 0.5) * 0.9)

            def center(p, o=origin, reach=reach):
                return Vector((o.x, o.y, p.z - 0.25 * reach))
            args = (tilt, level, int(r[8] * 2), wind, phase)
            if level == 0:
                card(b, origin, d, reach, width, *args, occl, spec["droop"], center)
                # Ramitas que cuelgan o se levantan: rompen el plano visto de frente.
                for s in range(3):
                    q, e = rng_pair(r, s)
                    t = 0.28 + 0.22 * s + 0.12 * q
                    base = origin + d * reach * t - Vector((0, 0, spec["droop"] * reach * t * t))
                    sd = Matrix.Rotation((1 if s % 2 else -1) * (0.45 + 0.5 * e), 3, "Z") @ d
                    sd.z += (0.35 if spec["droop"] < 0.1 else -0.32) * (0.5 + q)
                    up2 = tilt.cross(sd) + Vector((0, 0, 0.35))
                    card(b, base, sd, reach * (0.62 - 0.1 * s), width * 0.62, up2, 1, (s + int(r[8] * 2)) % 2, wind, phase, occl * 0.95, spec["droop"] * 0.7, center)
            elif level == 1:
                card(b, origin, d, reach, width * 1.08, *args, occl, spec["droop"], center)
                up2 = tilt.cross(d) + Vector((0, 0, 0.45))
                card(b, origin + d * reach * 0.3, d + Vector((0, 0, -0.12)), reach * 0.66, width * 0.7, up2, 2, 1 - int(r[8] * 2), wind, phase, occl, spec["droop"], center)
            elif count % spec["far"] == 0 or f > 0.9:
                roll = tilt + Vector((-math.sin(a), math.cos(a), 0)) * (1.1 if count % 4 else -1.1)
                card(b, origin, d + Vector((0, 0, -spec["droop"] * 0.6)), reach * 1.04, width * 1.5, roll, 2, args[2], wind, phase, occl, 0, center)
    # Punta.
    top = axis(H * 0.93)
    for k in range((4, 3, 2)[level]):
        side = Vector((math.cos(k * 1.57), math.sin(k * 1.57), 0.05))
        card(b, top, Vector((0.02, 0.01, 1)), H * 0.085 + 0.25, 0.55, side, min(level + 1, 2), k % 2, 1.0, 0.5, 1.0, 0, lambda p: Vector((top.x, top.y, p.z - 0.4)))
    # Muñones de ramas secas en el tronco pelado.
    if level < 2:
        for s in range(spec.get("stubs", 6)):
            z = H * (0.10 + (spec["crown"] + 0.05) * s / spec.get("stubs", 6))
            a = s * 2.4
            p = axis(z)
            ln = 0.35 + 0.8 * ((s * 7) % 5) / 5
            tip = p + Vector((math.cos(a) * ln, math.sin(a) * ln, 0.1 * ln))
            b.tube([p, p.lerp(tip, 0.6) + Vector((0, 0, 0.03)), tip], [0.03, 0.018, 0.005], (4, 3)[level], 0, v_scale=1, cap=False, color=lambda q, t: (0.05, 0, 0.6))
    return b


def rng_pair(r, s):
    return r[9 + s], (r[9 + s] * 7.13) % 1.0


def dead(spec, level):
    rng = random.Random(spec["seed"])
    b = Builder()
    H = spec["height"]

    def limb(p, d, length, radius, depth, t0):
        segs = ((9, 6, 4, 3), (5, 3, 2, 1), (3, 1, 1, 1))[level][depth]
        sides = ((11, 6, 4, 3), (6, 4, 3, 3), (4, 3, 3, 3))[level][depth]
        steps = 12
        pts, dirs, q, dd = [p.copy()], [d.copy()], p.copy(), d.copy()
        for _ in range(steps):
            wob = 0.10 + 0.09 * depth
            dd = (dd + Vector((rng.gauss(0, wob), rng.gauss(0, wob), rng.gauss(0.02 if depth else 0.05, wob * 0.7)))).normalized()
            q = q + dd * (length / steps)
            pts.append(q.copy())
            dirs.append(dd.copy())
        broken = 0.42 if depth == 0 else 0.12

        def rad(t):
            flare = 1 + (0.8 * math.exp(-t * 14) if depth == 0 else 0.35 * math.exp(-t * 10))
            return radius * (1 - (1 - broken) * t) * flare
        idx = [round(i * steps / segs) for i in range(segs + 1)]
        path = [pts[i].copy() for i in idx]
        if depth == 0:
            path[0].z = -0.35
        phase = rng.random()
        if not (level == 2 and depth >= 2) and not (level == 1 and depth == 3):
            b.tube(path, [rad(i / steps) for i in idx], sides, 0, v_scale=0.6, u_repeat=2 if depth == 0 else 1, cap=depth == 0 and level < 2,
                   color=lambda p, t: (min(1, (t0 + 0.3 * t * (depth > 0)) * 0.6 * max(0, p.z) / H), phase if depth else 0.0, 0.65 + 0.35 * min(1, t + 0.3 * depth)))
        kids = (11, 5, 3, 0)[depth]
        for k in range(kids):
            t = (0.28 + 0.70 * (k + rng.random()) / kids) if depth == 0 else rng.uniform(0.25, 0.95)
            i = min(steps, int(t * steps))
            side = dirs[i].orthogonal().normalized()
            side = Matrix.Rotation(k * 2.4 + rng.uniform(-0.5, 0.5), 3, dirs[i]) @ side
            nd = (dirs[i] * rng.uniform(0.25, 0.8) + side).normalized()
            ln = length * ((0.42 * (1.15 - 0.7 * t)) if depth == 0 else rng.uniform(0.35, 0.6)) * rng.uniform(0.6, 1.2)
            limb(pts[i], nd, ln, rad(i / steps) * rng.uniform(0.35, 0.5), depth + 1, t)
    limb(Vector((0, 0, 0)), Vector((0.06, 0.03, 1)).normalized(), H, spec["radius"], 0, 0.0)
    return b


def bush(spec, level):
    rng = random.Random(spec["seed"])
    b = Builder()
    n = 120
    for i in range(n):
        r = [rng.random() for _ in range(9)]
        a = i * 2.39996 + (r[0] - 0.5)
        tilt = 0.15 + 1.15 * math.sqrt((i + 0.5) / n)
        d = Vector((math.cos(a) * math.sin(tilt), math.sin(a) * math.sin(tilt), math.cos(tilt)))
        ln = spec["height"] * (0.62 + 0.35 * r[1]) * (1.12 - 0.25 * tilt)
        base = Vector((math.cos(a) * 0.14 * r[2], math.sin(a) * 0.14 * r[2], -0.04))
        if (level == 1 and i % 3 == 2) or (level == 2 and i % 3 != 0):
            continue
        up = Vector((r[3] - 0.5, r[4] - 0.5, 0.35))
        occl = 0.5 + 0.5 * r[6]
        width = ln * (0.66, 0.85, 1.15)[level]
        card(b, base, d, ln, width, up, level, int(r[7] * 2), 0.9, r[5], occl, 0.12, lambda p: Vector((0, 0, p.z - 0.35)))
        if level == 0:
            card(b, base + d * ln * 0.25, d, ln * 0.75, width * 0.75, d.cross(up), 1, 1 - int(r[7] * 2), 0.9, r[5], occl, 0.12, lambda p: Vector((0, 0, p.z - 0.35)))
        if i % 6 == 0:
            b.tube([base, base + d * ln * 0.55], [0.014, 0.004], (4, 3, 3)[level], 0, cap=False, color=lambda p, t: (0.3 * t, 0, 0.5))
    return b


# --- Impostor ----------------------------------------------------------------------------------------------------

def impostor_material(name, color_path, cutout, normal):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, em = N("ShaderNodeOutputMaterial"), N("ShaderNodeEmission")
    tex = N("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(color_path, check_existing=True)
    if normal:
        at, tr = N("ShaderNodeAttribute"), N("ShaderNodeVectorTransform")
        at.attribute_name = "nrm"
        tr.vector_type, tr.convert_from, tr.convert_to = "VECTOR", "OBJECT", "WORLD"
        L(at.outputs["Vector"], tr.inputs[0])
        L(tr.outputs[0], em.inputs["Color"])
    else:
        at, sep, mul = N("ShaderNodeAttribute"), N("ShaderNodeSeparateColor"), N("ShaderNodeMix")
        at.attribute_name = "Col"
        mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
        mul.inputs["Factor"].default_value = 1
        L(at.outputs["Color"], sep.inputs[0])
        L(tex.outputs["Color"], mul.inputs[6])
        # De lejos no hay sombra entre ramas: se marca con mas oclusion y un tono distinto por rama.
        dark, tone, both = N("ShaderNodeMath"), N("ShaderNodeMapRange"), N("ShaderNodeMath")
        dark.operation, both.operation = "POWER", "MULTIPLY"
        dark.inputs[1].default_value = 1.2
        tone.inputs["To Min"].default_value, tone.inputs["To Max"].default_value = (0.75, 1.35) if cutout else (1, 1)
        L(sep.outputs[2], dark.inputs[0])
        L(sep.outputs[1], tone.inputs["Value"])
        L(dark.outputs[0], both.inputs[0])
        L(tone.outputs["Result"], both.inputs[1])
        L(both.outputs[0], mul.inputs[7])
        L(mul.outputs[2], em.inputs["Color"])
    if cutout:
        clip, tp, mix = N("ShaderNodeMath"), N("ShaderNodeBsdfTransparent"), N("ShaderNodeMixShader")
        clip.operation = "GREATER_THAN"
        clip.inputs[1].default_value = 0.4
        L(tex.outputs["Alpha"], clip.inputs[0])
        L(clip.outputs[0], mix.inputs[0])
        L(tp.outputs[0], mix.inputs[1])
        L(em.outputs[0], mix.inputs[2])
        L(mix.outputs[0], out.inputs["Surface"])
    else:
        L(em.outputs[0], out.inputs["Surface"])
    return mat


def impostor(name, obj, mats):
    """Ocho vistas en una tira. La vista i mira al arbol girado i*45 grados."""
    co = np.array([v.co for v in obj.data.vertices])
    radius = float(np.hypot(co[:, 0], co[:, 1]).max()) * 1.03
    top, bottom = float(co[:, 2].max()) * 1.02, 0.0
    width, height = radius * 2, top - bottom
    tile_h = 512
    tile_w = min(512, max(64, int(round(tile_h * width / height / 16)) * 16))
    width = height * tile_w / tile_h if tile_w < 512 else width
    if tile_w == 512:
        height = width
    nrm = obj.data.attributes.new("nrm", "FLOAT_VECTOR", "CORNER")
    data = np.empty(len(obj.data.loops) * 3, np.float32)
    obj.data.corner_normals.foreach_get("vector", data)
    nrm.data.foreach_set("vector", data)
    objs = [obj]
    for i in range(1, 8):
        o = obj.copy()
        bpy.context.scene.collection.objects.link(o)
        objs.append(o)
    for i, o in enumerate(objs):
        o.location = ((i - 3.5) * width, 0, 0)
        o.rotation_euler = (0, 0, -i * math.pi / 4)
    cam = flat_scene(tile_w * 8, tile_h, width * 8, 16)
    cam.location = (0, -100, bottom + height / 2)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    passes = []
    for normal in (False, True):
        for slot, m in enumerate(mats):
            path = next(os.path.join(OUT, f"{m}.color.{e}") for e in ("png", "jpg") if os.path.exists(os.path.join(OUT, f"{m}.color.{e}")))
            obj.data.materials[slot] = impostor_material(f"imp{normal}{slot}", path, not m.startswith("bark"), normal)
        passes.append(render_pixels(TMP))
    color, normal = passes
    mask = color[..., 3] > 0.3
    rgb = bleed(to_srgb(color[..., :3]), mask, 12)
    w = normal[..., :3]
    # Mundo de Blender -> espacio de la vista: x derecha, y arriba, z hacia la camara.
    view = np.dstack([w[..., 0], w[..., 2], -w[..., 1]])
    view[..., 2] = np.maximum(view[..., 2], 0.05)
    view /= np.maximum(np.linalg.norm(view, axis=2, keepdims=True), 1e-4)
    view = bleed(view * 0.5 + 0.5, mask, 12)
    save_pixels(np.dstack([rgb, np.clip(color[..., 3] * 1.3, 0, 1)]), os.path.join(OUT, f"{name}_impostor.png"))
    save_pixels(view, os.path.join(OUT, f"{name}_impostor_normal.png"), "Non-Color")
    write_json(os.path.join(OUT, f"{name}_impostor.json"), dict(width=round(width, 3), height=round(height, 3), bottom=bottom))


job = ONLY[0]
if job in FOLIAGE:
    draw_foliage(job, FOLIAGE[job])
else:
    spec = SPECIES[job]
    reset()
    make = dict(conifer=conifer, dead=dead, bush=bush)[spec["kind"]]
    mats = [spec.get("bark", "bark")] + ([spec["foliage"]] if spec["foliage"] else [])
    lods = []
    for level in range(3):
        builder = make(spec, level)
        builder.face_outwards(1)
        lods.append(builder.build(f"LOD{level}", mats))
    print("TRIS", job, [triangles(o) for o in lods])
    export(os.path.join(OUT, f"{job}.glb"))
    for o in lods[1:]:
        bpy.data.objects.remove(o)
    impostor(job, lods[0], mats)
