"""Arboles de AMON: tronco con corteza escaneada y ramas planas con aguja dibujada aca mismo."""
import heapq
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from common import (Builder, bleed, cli, copy_maps, decimate, export, flat_scene, material, pixels, render_pixels, reset, save_pixels, to_srgb,
                    triangles, weld, write_json)

SRC, OUT, *ONLY = cli()
TMP = os.path.join(OUT, f"_tmp{os.getpid()}.exr")


# --- Textura de follaje ------------------------------------------------------------------------------------------
# Lamina cuadrada de 2 x 2 unidades (`SHEET` pixeles de lado). Abajo, dos ramitas de cerca (1 x 1,25); arriba, dos ramas enteras acostadas
# (1 x 0,75) para los niveles lejanos. Cada pieza se dibuja en metros propios y `Cards.m` la lleva a su lugar.

SPRAY, BOUGH = 0, 2
# Esquina, eje del ancho y eje del largo de cada pieza, en uv.
TILES = (((0.0, 0.0), (0.5, 0.0), (0.0, 0.625)), ((0.5, 0.0), (0.5, 0.0), (0.0, 0.625)),
         ((0.0, 1.0), (0.0, -0.375), (0.5, 0.0)), ((0.5, 1.0), (0.0, -0.375), (0.5, 0.0)))


def tile_uv(tile, x, t):
    (u, v), (ax, ay), (bx, by) = TILES[tile]
    return (u + ax * x + bx * t, v + ay * x + by * t)


def turn2(angle):
    return Matrix.Rotation(angle, 3, "Z")


class Cards:
    """Tiras finas con color y normal propios: agujas, ramitas y hojas."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], []
        self.m, self.thin = Matrix.Identity(4), 1.0

    def strip(self, a, b, w0, w1, color, normal):
        a, b = self.m @ Vector(a), self.m @ Vector(b)
        d = (b - a)
        s = Vector((-d.y, d.x, 0)).normalized()
        i = len(self.v)
        k = self.m.to_scale().x * self.thin
        w0, w1 = w0 * k, w1 * k
        self.v += [a - s * w0, a + s * w0, b + s * w1, b - s * w1]
        self.f.append((i, i + 1, i + 2, i + 3))
        self.c += [color] * 4
        self.n += [(normal + s * q).normalized() for q in (-0.6, 0.6, 0.6, -0.6)]


def shade(rng, base, spread=0.25):
    k = 1 + rng.uniform(-spread, spread)
    return tuple(max(0.0, x * k * (1 + rng.uniform(-0.07, 0.07))) for x in base)


WOOD = (0.062, 0.046, 0.034)


def needles(cards, rng, a, b, spec, color, z, start=0.0, fan=False):
    """Ramita con agujas finas alrededor: cortas y parejas en el abeto, largas y en penacho en el pino."""
    a, b = Vector(a), Vector(b)
    d = b - a
    if d.length < 0.01:
        return
    u = d.normalized()
    ln0, wide = spec["needle"], spec["width"]
    cards.strip((*a.xy, z), (*b.xy, z), 0.0042, 0.002, shade(rng, WOOD), Vector((0, 0, 1)))
    n = max(5, int(d.length * (1 - start) * spec["density"] * cards_density(cards)))
    for i in range(n):
        t = start + (1 - start) * (i + rng.random()) / n
        p = a + d * t
        for side in (-1, 1, 0):
            # Las que apuntan a la camara se ven cortas, encima de la ramita.
            low, high = spec["angle"]
            ang = math.radians((side or rng.choice((-1, 1))) * rng.uniform(low, high) * (1 - 0.45 * t))
            ln = ln0 * rng.uniform(0.65, 1.1) * (0.55 if side == 0 else 1.0) * (1 - 0.25 * t)
            dirn = turn2(ang) @ u
            normal = Vector((dirn.x * 0.45, dirn.y * 0.45, 0.8 if side else 1.0)).normalized()
            h = z + rng.uniform(0.001, 0.02)
            # Punta clara, base oscura: de cerca se lee aguja por aguja.
            tone = shade(rng, color, 0.38)
            cards.strip((p.x, p.y, h), (p.x + dirn.x * ln, p.y + dirn.y * ln, h), wide, wide * 0.35, tone, normal)
    if fan:
        for _ in range(int(22 * cards_density(cards))):
            dirn = turn2(math.radians(rng.gauss(0, 34))) @ u
            ln = ln0 * rng.uniform(0.7, 1.1)
            normal = Vector((dirn.x * 0.4, dirn.y * 0.4, 0.85)).normalized()
            cards.strip((b.x, b.y, z + 0.02), (b.x + dirn.x * ln, b.y + dirn.y * ln, z + 0.02), wide, wide * 0.35, shade(rng, [c * 1.15 for c in color], 0.35), normal)


def cards_density(cards):
    return 1.0 / cards.thin


def spray_spruce(cards, rng, spec):
    """Ramita de abeto: base en (0, 0), punta en y = 1,2, medio ancho 0,46. Ramitas finas y separadas."""
    bend = rng.uniform(-0.05, 0.05)
    stem = [Vector((bend * math.sin(3 * i / 12) + rng.uniform(-0.006, 0.006), 1.14 * i / 12, 0)) for i in range(13)]
    for p, q in zip(stem, stem[1:]):
        cards.strip((*p.xy, 0.03), (*q.xy, 0.03), 0.0075 * (1.1 - p.y * 0.7), 0.0075 * (1.1 - q.y * 0.7), shade(rng, WOOD, 0.1), Vector((0, 0, 1)))
    for i in range(4, 12):
        needles(cards, rng, stem[i], stem[i + 1], spec, spec["color"], 0.035)
    count = 25
    for i in range(count):
        t = 0.05 + 0.90 * (i + rng.uniform(-0.3, 0.3)) / count
        if rng.random() < spec["bare"]:
            continue
        p = stem[min(12, max(0, int(t * 12)))]
        side = 1 if i % 2 else -1
        reach = 0.52 * min(1, 0.5 + 1.8 * t) * (1 - t) ** 0.62 * rng.uniform(0.6, 1.12) + 0.06
        ang = math.radians(rng.uniform(40, 62) - 14 * t)
        tip = p + Vector((side * math.sin(ang), math.cos(ang), 0)) * reach
        tip.x, tip.y = max(-0.44, min(0.44, tip.x)), min(1.18, tip.y)
        color = (0.095, 0.066, 0.040) if rng.random() < spec["dead"] else [c * (0.82 + 0.34 * t) for c in spec["color"]]
        z = rng.uniform(0, 0.05)
        mid = p.lerp(tip, 0.5) + Vector((0, 0.03 * reach, 0))
        needles(cards, rng, p, mid, spec, [c * 0.85 for c in color], z, start=0.18)
        needles(cards, rng, mid, tip, spec, color, z)
        for k in range(int(reach * 9)):
            s = rng.uniform(0.25, 0.85)
            q = p.lerp(tip, s)
            sub = q + turn2(rng.choice((-1, 1)) * rng.uniform(0.5, 0.85)) @ (tip - p).normalized() * (0.05 + 0.16 * (1 - s))
            if abs(sub.x) < 0.46 and sub.y < 1.2:
                needles(cards, rng, q, sub, spec, color, z + 0.012)


def spray_pine(cards, rng, spec):
    """Ramita de pino: madera a la vista y penachos de aguja larga en las puntas."""
    def arm(p, d, length, depth):
        q = p + d * length
        q.x, q.y = max(-0.40, min(0.40, q.x)), min(1.10, q.y)
        w = 0.0052 * (depth + 1)
        mid = p.lerp(q, 0.5) + Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.01, 0.02), 0))
        for a, b in ((p, mid), (mid, q)):
            cards.strip((*a.xy, 0.02), (*b.xy, 0.02), w, w * 0.8, shade(rng, WOOD, 0.12), Vector((0, 0, 1)))
        color = (0.105, 0.072, 0.042) if rng.random() < spec["dead"] else shade(rng, spec["color"], 0.18)
        z = rng.uniform(0.02, 0.07)
        needles(cards, rng, mid if depth else p.lerp(q, 0.25), q, spec, color, z, fan=True)
        if depth == 0:
            return
        for k in range(spec["forks"]):
            s = 0.30 + 0.66 * (k + rng.random()) / spec["forks"]
            nd = (turn2((1 if k % 2 else -1) * rng.uniform(0.45, 0.95)) @ d).normalized()
            arm(p.lerp(q, s), nd, length * rng.uniform(0.34, 0.52), depth - 1)
    arm(Vector((0, 0, 0)), Vector((rng.uniform(-0.08, 0.08), 1, 0)).normalized(), 0.98, 2)


def draw_bough(cards, rng, spec, place):
    """La rama entera, armada con las mismas ramitas que el modelo de cerca. Largo 1, ancho 0,75."""
    cards.m, cards.thin = place, 1.0
    for i in range(10):
        cards.strip((0, 0.92 * i / 10, 0), (0, 0.92 * (i + 1) / 10, 0), 0.006 * (1.1 - i / 10), 0.006 * (1 - i / 10), shade(rng, WOOD, 0.1), Vector((0, 0, 1)))
    n = 9
    cards.thin = 1.9
    for i in range(n):
        t = spec["from"] + (0.72 - spec["from"]) * i / (n - 1)
        last = i == n - 1
        ang = 0 if last else (1 if i % 2 else -1) * rng.uniform(0.6, 0.95)
        size = 0.33 * (1.05 - 0.45 * t) * rng.uniform(0.85, 1.1)
        cards.m = place @ Matrix.Translation((0, t, 0.05 + 0.02 * i)) @ Matrix.Rotation(ang, 4, "Z") @ Matrix.Scale(size, 4)
        spec["fn"](cards, rng, spec)


FOLIAGE = {
    # Colores lineales: apagados a proposito, entre oliva y verde azulado. El tono de cada arbol lo pone el shader.
    "needles_spruce": dict(fn=spray_spruce, needle=0.041, width=0.0021, density=150, angle=(38, 74), bare=0.10, dead=0.05, color=(0.050, 0.064, 0.046), **{"from": 0.10}),
    "needles_pine": dict(fn=spray_pine, needle=0.105, width=0.0020, density=150, angle=(22, 62), forks=5, dead=0.05, color=(0.058, 0.072, 0.047), **{"from": 0.28}),
}


# --- Hoja ancha: hojas escaneadas (ambientCG) puestas en ramitas ---------------------------------------------------

# Color medio de toda hoja ancha: ni verde ni naranja. De ahi la llevan a su color los `BROAD_*` de `trees.blood`.
NEUTRAL = np.array((0.200, 0.160, 0.050))
# Hojas de cada lamina: columnas, filas (cortes desde arriba, en fracciones) y para donde apunta la punta.
LEAF_SETS = {
    "LeafSet007": dict(cols=(0.0, 0.5, 1.0), rows=(0.0, 0.405, 0.68, 1.0), tip="right"),
    # La tercera fila no: son hojas comidas por bichos, y a dos metros parecen un recorte mal hecho.
    "LeafSet024": dict(cols=(0.0, 0.335, 0.665, 1.0), rows=(0.0, 0.337, 0.670), tip="up"),
}
BROADLEAF = {
    # Abedul: hojas chicas y sueltas que cuelgan de varillas finas.
    "leaves_birch": dict(leaves="LeafSet007", size=(0.056, 0.092), count=300, forks=13, fan=1.0, wood=(0.060, 0.036, 0.030), vary=0.30, hue=0.22),
    # Copa redonda: ramita tupida, casi sin claros.
    "leaves_broad": dict(leaves="LeafSet024", size=(0.056, 0.092), count=300, forks=13, fan=0.95, wood=(0.070, 0.055, 0.042), vary=0.34, hue=0.12),
    "leaves_bush": dict(leaves="LeafSet024", size=(0.052, 0.084), count=240, forks=13, fan=0.95, wood=(0.080, 0.062, 0.048), vary=0.36, hue=0.14),
    # Zona seca: hojitas de a pares a los lados de un nervio, con mucho aire entre medio.
    "leaves_acacia": dict(draw="pinnate", leaves="LeafSet024", size=(0.034, 0.048), count=46, wood=(0.080, 0.060, 0.044), vary=0.30, hue=0.10),
    # Mata seca: casi todo ramita, con alguna hoja chica.
    "leaves_dry": dict(draw="twiggy", leaves="LeafSet024", size=(0.036, 0.062), count=120, wood=(0.150, 0.112, 0.074), vary=0.36, hue=0.16),
}


def leaf_atlas(name):
    """La lamina en `NEUTRAL`, con su recorte, y las esquinas uv de cada hoja: (tallo izq., tallo der., punta der., punta izq.)."""
    folder = os.path.join(SRC, "..", "ambientcg", name)
    load = lambda kind: pixels(bpy.data.images.load(os.path.join(folder, f"{name}_1K-JPG_{kind}.jpg")))
    rgb, alpha = load("Color")[..., :3].astype(np.float64), load("Opacity")[..., 0]
    rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    mask = alpha > 0.6
    grey = rgb @ np.array((0.3, 0.6, 0.1))
    # Queda el dibujo de cada hoja (nervios, manchas) y algo de su diferencia de color con las demas.
    level = np.clip(grey / grey[mask].mean(), 0.25, 1.9) ** 0.85
    hue = rgb / np.maximum(grey, 1e-3)[..., None]
    hue = np.clip(hue / hue[mask].mean(axis=0), 0.6, 1.7) ** 0.55
    out = bleed((NEUTRAL * level[..., None] * hue).astype(np.float32), mask, 10)
    path = os.path.join(OUT, f"_{name}{os.getpid()}.png")
    save_pixels(np.dstack([to_srgb(out), np.clip((alpha - 0.35) / 0.4, 0, 1)]).astype(np.float32), path)
    spec, (h, w), cells = LEAF_SETS[name], mask.shape, []
    for x0, x1 in zip(spec["cols"], spec["cols"][1:]):
        for y0, y1 in zip(spec["rows"], spec["rows"][1:]):
            # Las filas de la imagen, en Blender, van de abajo para arriba.
            box = np.zeros_like(mask)
            box[int((1 - y1) * h):int((1 - y0) * h), int(x0 * w):int(x1 * w)] = True
            part = mask & box
            ys, xs = np.nonzero(part & (np.convolve(part.sum(axis=1), np.ones(5), "same") > 12)[:, None])
            a, b, c, d = xs.min() / w, xs.max() / w, ys.min() / h, ys.max() / h
            corners = ((a, c), (b, c), (b, d), (a, d)) if spec["tip"] == "up" else ((a, d), (a, c), (b, c), (b, d))
            wide, tall = (b - a, d - c) if spec["tip"] == "up" else (d - c, b - a)
            cells.append((corners, wide / tall))
    return path, cells


class LeafCards(Cards):
    """Ademas de tiras, hojas con foto: dos mitades plegadas por el nervio."""

    def __init__(self, cells):
        super().__init__()
        self.cells, self.uv, self.kind = cells, [], []
        # Hasta donde puede llegar una hoja: (x0, x1, y0, y1). Afuera hay otra pieza o el borde de la tarjeta.
        self.box = (-9.0, 9.0, -9.0, 9.0)

    def strip(self, *args):
        super().strip(*args)
        self.uv += [(0, 0)] * 4
        self.kind.append(0)

    def photo(self, rng, a, d, length, normal, tint, squeeze):
        (p0, p1, p2, p3), wide = self.cells[rng.randrange(len(self.cells))]
        a, d = self.m @ Vector(a), (self.m.to_3x3() @ Vector(d)).normalized()
        k = self.m.to_scale().x
        s = Vector((d.y, -d.x, 0))
        length *= k
        half = length * wide * 0.5 * squeeze
        x0, x1, y0, y1 = self.box
        if any(not (x0 + half < p.x < x1 - half and y0 + half < p.y < y1 - half) for p in (a, a + d * length)):
            return
        up = Vector((0, 0, 1))
        mid = lambda u, v: ((u[0] + v[0]) / 2, (u[1] + v[1]) / 2)
        for side, u0, u1 in ((-1, p0, p3), (1, p1, p2)):
            i = len(self.v)
            self.v += [a, a + s * half * side, a + s * half * side + d * length, a + d * length]
            self.uv += [mid(p0, p1), u0, u1, mid(p3, p2)]
            self.f.append((i, i + 1, i + 2, i + 3) if side > 0 else (i, i + 3, i + 2, i + 1))
            self.c += [tint] * 4
            n = (normal + s * 0.42 * side).normalized()
            self.n += [n] * 4
            self.kind.append(1)


def spray_leaves(cards, rng, spec):
    """Ramita de hoja ancha: base en (0, 0), punta en y = 1,15. Varilla, horquetas y hojas con su cabito."""
    bend = rng.uniform(-0.08, 0.08)
    stem = [Vector((bend * math.sin(3 * i / 10), 1.02 * i / 10, 0)) for i in range(11)]
    twigs = list(zip(stem, stem[1:]))
    for p, q in twigs:
        cards.strip((*p.xy, 0.05), (*q.xy, 0.05), 0.0075 * (1.1 - p.y * 0.7), 0.0075 * (1.1 - q.y * 0.7), shade(rng, spec["wood"], 0.12), Vector((0, 0, 1)))
    spots = [(stem[k], (stem[min(10, k + 1)] - stem[k - 1]).normalized()) for k in range(3, 11)]
    for i in range(spec["forks"]):
        t = 0.10 + 0.82 * (i + rng.uniform(-0.3, 0.3)) / spec["forks"]
        p = stem[min(10, max(0, int(t * 10)))]
        d = turn2((1 if i % 2 else -1) * rng.uniform(0.55, spec["fan"])) @ Vector((0, 1, 0))
        reach = (0.20 + 0.34 * math.sin(math.pi * min(1, 0.22 + t * 0.85))) * rng.uniform(0.75, 1.15)
        tip = p + d * reach
        tip.x, tip.y = max(-0.40, min(0.40, tip.x)), min(1.08, tip.y)
        cards.strip((*p.xy, 0.04), (*tip.xy, 0.04), 0.0036, 0.0016, shade(rng, spec["wood"], 0.15), Vector((0, 0, 1)))
        spots += [(p.lerp(tip, k), d) for k in (0.35, 0.55, 0.75, 0.9, 1.0)]
    low, high = spec["size"]
    for i in range(spec["count"]):
        p, d = spots[i % len(spots)] if i < len(spots) * 2 else rng.choice(spots)
        dd = turn2(rng.gauss(0, 0.85)) @ d
        size = rng.uniform(low, high)
        z = 0.06 + 0.10 * i / spec["count"] + rng.uniform(0, 0.02)
        q = p + Vector((rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.02), 0))
        end = q + dd * size
        if abs(end.x) > 0.475 or end.y > 1.21 or end.y < 0.01:
            continue
        normal = Vector((dd.x * 0.35 + rng.gauss(0, 0.32), dd.y * 0.35 + rng.gauss(0, 0.32), 1)).normalized()
        k, h = 1 + rng.uniform(-spec["vary"], spec["vary"]), rng.uniform(-1, 1) * spec["hue"]
        # Las de abajo de la ramita, en sombra.
        k *= 0.62 + 0.42 * i / spec["count"]
        cards.photo(rng, (q.x, q.y, z), dd, size, normal, (k * (1 + h * 0.35), k * (1 - h * 0.55), k * (1 - h * 0.4)), rng.uniform(0.72, 1.12))


def spray_pinnate(cards, rng, spec):
    """Ramita de espinillo: base en (0, 0), punta en y = 1,1. Varilla en zigzag y hojas compuestas, de foliolos chicos."""
    stem = [Vector(((0.022 if i % 2 else -0.022) * (i > 0) + rng.uniform(-0.01, 0.01), 0.90 * i / 9, 0)) for i in range(10)]
    wood = lambda p, q, w0, w1: cards.strip((*p.xy, 0.05), (*q.xy, 0.05), w0, w1, shade(rng, spec["wood"], 0.14), Vector((0, 0, 1)))
    for p, q in zip(stem, stem[1:]):
        wood(p, q, 0.0085 * (1.1 - p.y * 0.7), 0.0085 * (1.1 - q.y * 0.7))
    spots = [(stem[k], (stem[min(9, k + 1)] - stem[k - 1]).normalized(), 1) for k in range(2, 10)]
    for i in range(8):
        t = 0.10 + 0.78 * (i + rng.uniform(-0.2, 0.2)) / 8
        p, side = stem[min(9, max(0, round(t * 9)))], 1 if i % 2 else -1
        d = turn2(side * rng.uniform(0.75, 1.15)) @ Vector((0, 1, 0))
        reach = (0.16 + 0.24 * math.sin(math.pi * min(1, 0.25 + t * 0.8))) * rng.uniform(0.8, 1.15)
        knee = p + d * reach * 0.5 + Vector((0, 0.018 * side, 0))
        tip = p + turn2(side * -0.2) @ d * reach
        wood(p, knee, 0.0046, 0.0036)
        wood(knee, tip, 0.0036, 0.0018)
        spots += [(knee, d, 1), (tip, d, 0), (p.lerp(knee, 0.6), d, 1), (knee.lerp(tip, 0.6), d, 1)]
    low, high = spec["size"]
    for i in range(spec["count"]):
        p, d, bent = spots[i % len(spots)]
        way = turn2((1 if i % 2 else -1) * rng.uniform(0.5, 1.15) * bent + rng.gauss(0, 0.25)) @ d
        long, curl = rng.uniform(0.15, 0.25), rng.uniform(-0.5, 0.5)
        z, pairs = 0.06 + 0.12 * i / spec["count"], rng.randint(7, 10)
        k = (1 + rng.uniform(-spec["vary"], spec["vary"])) * (0.66 + 0.40 * i / spec["count"])
        h = rng.uniform(-1, 1) * spec["hue"]
        q = p.copy()
        for j in range(pairs + 1):
            u = j / pairs
            turned = turn2(curl * u) @ way
            nxt = q + turned * (long / pairs)
            if abs(nxt.x) > 0.44 or nxt.y > 1.17 or nxt.y < 0.03:
                break
            cards.strip((*q.xy, z), (*nxt.xy, z), 0.0024, 0.0020, shade(rng, [c * 1.6 for c in spec["wood"]], 0.1), Vector((0, 0, 1)))
            size = rng.uniform(low, high) * (0.72 + 0.42 * math.sin(math.pi * (0.15 + 0.75 * u)))
            for side in (-1, 1) if j < pairs else (0,):
                dd = turn2(side * rng.uniform(0.95, 1.25)) @ turned
                normal = Vector((dd.x * 0.35 + rng.gauss(0, 0.25), dd.y * 0.35 + rng.gauss(0, 0.25), 1)).normalized()
                tone = k * rng.uniform(0.86, 1.14)
                cards.photo(rng, (nxt.x, nxt.y, z + 0.004), dd, size, normal, (tone * (1 + h * 0.35), tone * (1 - h * 0.55), tone * (1 - h * 0.4)), rng.uniform(0.50, 0.68))
            q = nxt


def spray_twiggy(cards, rng, spec):
    """Ramita de mata seca: horquetas finas y quebradas, y pocas hojas, chicas, en las puntas."""
    spots = []

    def fork(p, d, length, width, depth):
        steps = 4
        for s in range(steps):
            # Hacia afuera, pero buscando la luz: asi no se sale de la lamina.
            d = (turn2(rng.gauss(0, 0.17)) @ d + Vector((-0.55 * p.x, 0.10, 0))).normalized()
            q = p + d * (length / steps)
            if abs(q.x) > 0.45 or not 0 <= q.y < 1.17:
                break
            w = width * (1 - 0.16 * s)
            cards.strip((*p.xy, 0.05 - 0.01 * depth), (*q.xy, 0.05 - 0.01 * depth), w, w * 0.84, shade(rng, spec["wood"], 0.22), Vector((0, 0, 1)))
            p = q
            if depth >= 1:
                spots.append((p.copy(), d.copy()))
            if depth < 3 and s < steps - 1 or (depth < 2 and s == steps - 1):
                side = 1 if (s + depth) % 2 else -1
                fork(p, turn2(side * rng.uniform(0.45, 0.95)) @ d, length * rng.uniform(0.42, 0.60), width * 0.62, depth + 1)
    fork(Vector((0, 0, 0)), Vector((rng.uniform(-0.06, 0.06), 1, 0)).normalized(), 0.86, 0.0125, 0)
    low, high = spec["size"]
    for i in range(spec["count"]):
        p, d = rng.choice(spots)
        dd = turn2(rng.gauss(0, 0.8)) @ d
        size = rng.uniform(low, high)
        end = p + dd * size
        if abs(end.x) > 0.47 or end.y > 1.21 or end.y < 0.02:
            continue
        normal = Vector((dd.x * 0.35 + rng.gauss(0, 0.32), dd.y * 0.35 + rng.gauss(0, 0.32), 1)).normalized()
        k, h = 1 + rng.uniform(-spec["vary"], spec["vary"]), rng.uniform(-1, 1) * spec["hue"]
        k *= 0.70 + 0.36 * i / spec["count"]
        cards.photo(rng, (p.x, p.y, 0.06 + 0.10 * i / spec["count"]), dd, size, normal, (k * (1 + h * 0.35), k * (1 - h * 0.55), k * (1 - h * 0.4)), rng.uniform(0.55, 0.85))


def contact(depth, cover, mask):
    """Sombra de lo que hay encima: la hoja tapada se oscurece junto al borde de la que la tapa. Sin esto, dos hojas del
    mismo color se funden en una mancha. `depth` = altura en unidades de la lamina; las ramas de arriba van mas chicas."""
    n = depth.shape[0]
    high = np.where(cover > 0.05, depth, 0.0)

    def under(scale):
        total, weight = np.zeros((n, n), np.float32), 0.0
        for reach, power in ((0.0045, 1.0), (0.011, 0.9), (0.024, 0.7)):
            step = reach * scale * n / 2
            for k in range(8):
                a = math.tau * (k + 0.5 * (reach > 0.01)) / 8
                move = (round(math.sin(a) * step), round(math.cos(a) * step))
                above = np.roll(high, move, (0, 1)) - high
                total += power * np.clip(above / (0.030 * scale), 0, 1)
                weight += power
        return total / weight
    near, far = under(1.0), under(0.42)
    # En Blender la fila 0 es la de abajo: las ramas enteras arrancan en 0,625.
    cut = int(n * 0.625)
    return np.where(mask, np.concatenate([near[:cut], far[cut:]]), 0.0)


def even(rgb, mask, tone):
    """Lleva cada franja (ramitas y ramas enteras) al mismo tono medio: si no, la copa se oscurece al cambiar de nivel."""
    cut, out = int(rgb.shape[0] * 0.625), rgb.copy()
    for part in (slice(None, cut), slice(cut, None)):
        out[part] *= tone / rgb[part][mask[part]].mean()
    return out


def leaf_material(path, view):
    mat = bpy.data.materials.new(view)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, em, tex, at = N("ShaderNodeOutputMaterial"), N("ShaderNodeEmission"), N("ShaderNodeTexImage"), N("ShaderNodeAttribute")
    tex.image = bpy.data.images.load(path, check_existing=True)
    tex.image.alpha_mode = "CHANNEL_PACKED"
    at.attribute_name = view
    if view == "col":
        mul = N("ShaderNodeMix")
        mul.data_type, mul.blend_type, mul.inputs["Factor"].default_value = "RGBA", "MULTIPLY", 1
        L(tex.outputs["Color"], mul.inputs[6])
        L(at.outputs["Color"], mul.inputs[7])
        L(mul.outputs[2], em.inputs["Color"])
    else:
        L(at.outputs["Color"], em.inputs["Color"])
    clear, mix = N("ShaderNodeBsdfTransparent"), N("ShaderNodeMixShader")
    L(tex.outputs["Alpha"], mix.inputs[0])
    L(clear.outputs[0], mix.inputs[1])
    L(em.outputs[0], mix.inputs[2])
    L(mix.outputs[0], out.inputs["Surface"])
    return mat


def leaf_foliage(name, spec):
    """La misma lamina que las otras (dos ramitas y dos ramas enteras), con hojas de foto."""
    reset()
    path, cells = leaf_atlas(spec["leaves"])
    rng = random.Random(name)
    spray = dict(pinnate=spray_pinnate, twiggy=spray_twiggy).get(spec.get("draw"), spray_leaves)
    cards = LeafCards(cells)
    for cx in (0.5, 1.5):
        cards.m = Matrix.Translation((cx, 0.012, 0))
        spray(cards, rng, spec)
    for x in (0.01, 1.01):
        # Una rama: cinco ramitas mas chicas sobre un eje, con menos hojas: se pisan, y tiene que tapar lo mismo que la ramita.
        bough = Matrix.Translation((x, 1.625, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z")
        cards.m, cards.box = bough, (x, x + 0.985, 1.255, 1.995)
        cards.strip((0, 0, 0), (0, 0.8, 0), 0.007, 0.003, spec["wood"], Vector((0, 0, 1)))
        for k, (y, turn, size) in enumerate(((0.06, 0.75, 0.40), (0.14, -0.72, 0.42), (0.34, 0.62, 0.42), (0.42, -0.60, 0.40), (0.46, 0.0, 0.44))):
            cards.m = bough @ Matrix.Translation((0, y, 0.2 * k)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4)
            spray(cards, rng, dict(spec, count=round(spec["count"] * 0.72)))
    mesh = bpy.data.meshes.new("cards")
    mesh.from_pydata(cards.v, [], cards.f)
    # La normal en rojo y verde; en el azul, el espesor: lo de abajo, mas tapado.
    deep = np.clip(0.75 - np.array([v.z for v in cards.v]) * 3.2, 0.25, 0.75)
    tall = np.repeat(np.array([[v.z] for v in cards.v]), 3, axis=1)
    for key, data in (("col", np.array(cards.c)), ("nrm", np.array([(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, 0) for n in cards.n])), ("alt", tall)):
        if key == "nrm":
            data[:, 2] = deep
        attr = mesh.color_attributes.new(key, "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", np.concatenate([data, np.ones((len(data), 1))], 1).astype(np.float32).ravel())
    loops = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(cards.uv, np.float32)[loops].ravel())
    obj = bpy.data.objects.new("cards", mesh)
    bpy.context.scene.collection.objects.link(obj)
    cam = flat_scene(SHEET, SHEET, 2.0, 12)
    cam.location = (1.0, 1.0, 10)
    shots = []
    for view in ("col", "nrm", "alt"):
        mesh.materials.clear()
        mesh.materials.append(emission(f"wood_{view}", view))
        mesh.materials.append(leaf_material(path, view))
        mesh.polygons.foreach_set("material_index", cards.kind)
        shots.append(render_pixels(TMP))
    color, normal, high = shots
    os.remove(path)
    mask = color[..., 3] > 0.25
    rgb, level = color[..., :3], color[..., :3][mask].mean()
    # La sombra no cambia el tono medio: ese lo pone el shader.
    rgb = rgb * (1 - 0.78 * contact(high[..., 0], color[..., 3], mask) ** 0.7)[..., None]
    rgb = even(rgb, mask, level)
    save_pixels(np.dstack([to_srgb(bleed(rgb, mask, 24)), np.clip(color[..., 3] * 1.15, 0, 1)]), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(bleed(normal[..., :3], mask, 24), os.path.join(OUT, f"{name}.normal.png"), "Non-Color")
    print("TRIS", name, "cubre", round(float((color[..., 3] > 0.5).mean()), 3))


def birch_bark():
    """Corteza de abedul: el escaneo claro, casi blanco, con sus rayitas acostadas, papel que se despega y cicatrices negras."""
    reset()
    folder = os.path.join(SRC, "..", "ambientcg", "Bark009")
    load = lambda kind: pixels(bpy.data.images.load(os.path.join(folder, f"Bark009_1K-JPG_{kind}.jpg")))[..., :3].astype(np.float64)
    rgb, nrm, rough = load("Color"), load("NormalGL"), load("Roughness")[..., 0]
    rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    n = rgb.shape[0]
    grey = rgb.mean(axis=2)
    paper = np.array((0.56, 0.53, 0.47)) * np.clip(grey / grey.mean(), 0.45, 1.5)[..., None] ** 0.55
    rng = np.random.default_rng(9)
    yy, xx = np.mgrid[0:n, 0:n] / n
    wrap = lambda d: (d + 0.5) % 1 - 0.5
    dark, low = np.zeros((n, n)), np.zeros((n, n))

    def mark(x, y, w, h, power, sag=0.0):
        nonlocal dark
        dx = wrap(xx - x)
        dy = wrap(yy - y + sag * np.abs(dx) / w * h)
        # Borde roto: la mancha sigue el dibujo del escaneo.
        d = (dx / w) ** 2 + (dy / h) ** 2 + (grey / grey.mean() - 1) * 0.5
        dark = np.maximum(dark, np.clip((1.05 - d) * 2.2, 0, 1) * power)
    for _ in range(170):
        mark(rng.random(), rng.random(), rng.uniform(0.012, 0.055), rng.uniform(0.0012, 0.0030), rng.uniform(0.45, 0.9))
    for _ in range(7):
        # Donde hubo una rama: una ceja negra.
        mark(rng.random(), rng.random(), rng.uniform(0.06, 0.13), rng.uniform(0.014, 0.034), 1.0, 1.6)
    dark = np.clip(dark, 0, 1)
    blush = np.clip(np.sin(yy * math.tau * 3 + np.sin(xx * math.tau * 2) * 1.2) * 0.5, 0, 1)[..., None]
    paper = paper * (1 - blush * np.array((0.02, 0.14, 0.26)))
    ink = np.array((0.030, 0.026, 0.024))
    color = paper * (1 - dark[..., None]) + ink * dark[..., None]
    slope = lambda axis: (np.roll(dark, -1, axis) - np.roll(dark, 1, axis)) * 1.4
    flat = nrm * 2 - 1
    flat = np.dstack([flat[..., 0] * 0.6 + slope(1), flat[..., 1] * 0.6 + slope(0), np.maximum(flat[..., 2], 0.3)])
    flat /= np.linalg.norm(flat, axis=2, keepdims=True)
    save_pixels(to_srgb(color).astype(np.float32), os.path.join(OUT, "bark_birch.color.png"))
    save_pixels((flat * 0.5 + 0.5).astype(np.float32), os.path.join(OUT, "bark_birch.normal.png"), "Non-Color")
    save_pixels(np.dstack([1 - dark * 0.35, np.clip(rough * 0.5 + 0.42 + dark * 0.2, 0, 1), np.zeros((n, n))]).astype(np.float32), os.path.join(OUT, "bark_birch.orm.png"), "Non-Color")


# La piel del cardon: cuatro costillas por lamina, con sus areolas parejas a lo alto.
CACTUS_RIBS, CACTUS_AREOLES = 4, 14


def cactus_skin():
    """Piel de cardon: la corteza verde y lisa del escaneo, con el valle entre costillas en sombra y una fila de espinas por filo."""
    reset()
    load = lambda kind: pixels(bpy.data.images.load(os.path.join(OUT, f"skin.{kind}")))[..., :3].astype(np.float64)
    rgb, nrm, orm = load("color.jpg"), load("normal.jpg"), load("orm.png")
    rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    n = rgb.shape[0]
    grey = rgb @ np.array((0.3, 0.6, 0.1))
    level = np.clip(grey / grey.mean(), 0.45, 1.7)
    # Lo que en el escaneo tira a pardo son cicatrices: quedan de corcho.
    scar = np.clip((rgb[..., 0] / np.maximum(rgb[..., 1], 1e-3) - 0.95) * 3.0, 0, 1) * 0.5
    # Fuera las ondas grandes del escaneo: la forma la da la costilla.
    wide = nrm.copy()
    for axis in (0, 1):
        wide = sum(np.roll(wide, k * 8, axis) for k in range(-8, 9)) / 17
    nrm = np.clip(nrm - wide + np.array((0.5, 0.5, 1.0)), 0, 1)
    yy, xx = np.mgrid[0:n, 0:n] / n
    rib = np.abs(np.sin(math.pi * xx * CACTUS_RIBS))
    bloom = 0.5 + 0.5 * np.sin(yy * math.tau * 2 + np.sin(xx * math.tau) * 1.1) * np.sin(yy * math.tau * 5 + 1.3)
    # Verde agrisado: ceroso en el filo, mas hondo y frio en el valle.
    deep, waxy = np.array((0.070, 0.098, 0.056)), np.array((0.172, 0.196, 0.118))
    color = deep + (waxy - deep) * (rib ** 0.9 * (0.80 + 0.28 * bloom))[..., None]
    color = color * (level ** 0.62)[..., None]
    color = color * (1 - scar[..., None]) + np.array((0.215, 0.165, 0.105)) * (level ** 0.4)[..., None] * scar[..., None]
    bump, felt, spine, tone = (np.zeros((n, n)) for _ in range(4))
    rng = np.random.default_rng(31)

    def window(cx, cy, half):
        iy, ix = np.arange(int(cy) - half, int(cy) + half + 1), np.arange(int(cx) - half, int(cx) + half + 1)
        return np.ix_(iy % n, ix % n), (ix - cx)[None, :], (iy - cy)[:, None]
    for k in range(CACTUS_RIBS):
        for j in range(CACTUS_AREOLES):
            cx = (k + 0.5) / CACTUS_RIBS * n + rng.uniform(-3, 3)
            cy = (j + 0.5 + 0.10 * math.sin(k * 2.1)) / CACTUS_AREOLES * n + rng.uniform(-2, 2)
            at, dx, dy = window(cx, cy, 13)
            blob = np.clip(1.25 - np.hypot(dx / 9.0, dy / 7.5), 0, 1)
            felt[at] = np.maximum(felt[at], blob)
            for _ in range(rng.integers(9, 13)):
                a, long = rng.uniform(0, math.tau), rng.uniform(15, 44)
                ex, ey = math.cos(a) * long * 0.92, math.sin(a) * long
                at, dx, dy = window(cx, cy, int(long) + 4)
                u = np.clip((dx * ex + dy * ey) / (long * long), 0, 1)
                far = np.hypot(dx - ex * u, dy - ey * u)
                line = np.clip(1.6 - 0.9 * u - far + 0.55, 0, 1)
                better = line > spine[at]
                spine[at] = np.where(better, line, spine[at])
                tone[at] = np.where(better, rng.uniform(0.7, 1.15) * (1 - 0.45 * u), tone[at])
                # La sombrita de la espina en la piel.
                at, dx, dy = window(cx + 3, cy - 4, int(long) + 4)
                far = np.hypot(dx - ex * u, dy - ey * u)
                bump[at] = np.maximum(bump[at], np.clip(2.4 - far, 0, 1) * 0.5)
    color *= (1 - 0.45 * bump * (1 - spine))[..., None]
    color = color * (1 - felt[..., None]) + np.array((0.34, 0.29, 0.20)) * felt[..., None]
    color = color * (1 - spine[..., None]) + np.array((0.52, 0.44, 0.29)) * tone[..., None] * spine[..., None]
    high = np.maximum(felt * 0.9, spine)
    slope = lambda axis: (np.roll(high, -1, axis) - np.roll(high, 1, axis)) * 0.5
    flat = nrm * 2 - 1
    flat = np.dstack([flat[..., 0] * 0.8 - slope(1), flat[..., 1] * 0.8 - slope(0), np.maximum(flat[..., 2], 0.3)])
    flat /= np.linalg.norm(flat, axis=2, keepdims=True)
    ao = np.clip((0.58 + 0.42 * rib ** 0.7) * (0.6 + 0.4 * orm[..., 0]), 0, 1)
    rough = np.clip(0.60 + 0.12 * (1 - rib) + 0.25 * np.maximum(np.maximum(felt, spine), scar) + (orm[..., 1] - orm[..., 1].mean()) * 0.4, 0, 1)
    save_pixels(to_srgb(color).astype(np.float32), os.path.join(OUT, "cactus.color.png"))
    save_pixels((flat * 0.5 + 0.5).astype(np.float32), os.path.join(OUT, "cactus.normal.png"), "Non-Color")
    save_pixels(np.dstack([ao, rough, np.zeros((n, n))]).astype(np.float32), os.path.join(OUT, "cactus.orm.png"), "Non-Color")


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


# Renovales escaneados que se dibujan como ramitas: vistos de costado y en una tajada finita son una rama con sus ramas.
# (modelo, letra, giro en grados, desde que alto se corta, media tajada en largos)
SCANS = {
    "needles_spruce": dict(model="fir_sapling", wood="branches", tone=0.046, green=(0.90, 1.0, 0.86),
                           sweep=0.62, spray=(("a", 20, 0.10, 0.17), ("b", 75, 0.06, 0.18)), bough=(("a", 110, 0.08, 0.22), ("b", 10, 0.04, 0.24))),
    "needles_pine": dict(model="pine_sapling_small", wood="bark", tone=0.050, green=(0.94, 1.0, 0.80),
                         sweep=0.30, spray=(("a", 0, 0.18, 0.22), ("c", 60, 0.12, 0.24)), bough=(("a", 95, 0.12, 0.26), ("b", 30, 0.10, 0.28))),
}
SHEET = 2048


def scan_material(path_color, kind):
    mat = bpy.data.materials.new(kind)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    out, em = N("ShaderNodeOutputMaterial"), N("ShaderNodeEmission")
    if kind == "color":
        tex = N("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path_color, check_existing=True)
        L(tex.outputs["Color"], em.inputs["Color"])
    elif kind == "normal":
        geo, mul, add = N("ShaderNodeNewGeometry"), N("ShaderNodeVectorMath"), N("ShaderNodeVectorMath")
        mul.operation, add.operation = "SCALE", "ADD"
        mul.inputs["Scale"].default_value, add.inputs[1].default_value = 0.5, (0.5, 0.5, 0.5)
        L(geo.outputs["Normal"], mul.inputs[0])
        L(mul.outputs[0], add.inputs[0])
        L(add.outputs[0], em.inputs["Color"])
    elif kind == "high":
        geo, sep = N("ShaderNodeNewGeometry"), N("ShaderNodeSeparateXYZ")
        L(geo.outputs["Position"], sep.inputs[0])
        L(sep.outputs["Z"], em.inputs["Color"])
    else:
        # Cada aguja suma un poco y deja ver la de atras: al final, cuantas hay una encima de la otra.
        clear, both = N("ShaderNodeBsdfTransparent"), N("ShaderNodeAddShader")
        em.inputs["Color"].default_value = (0.09, 0.09, 0.09, 1)
        L(clear.outputs[0], both.inputs[0])
        L(em.outputs[0], both.inputs[1])
        L(both.outputs[0], out.inputs["Surface"])
        return mat
    L(em.outputs[0], out.inputs["Surface"])
    return mat


def scan_piece(source, turn, cut, slab, sweep, place, length, half):
    """Una tajada del renoval, con el tallo en (0, 0) y la punta en (0, `length`), puesta con `place`."""
    data = source.data
    co = np.empty(len(data.vertices) * 3, np.float32)
    data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) @ np.array(source.matrix_world.to_3x3()).T + np.array(source.matrix_world.translation)
    foot = co[co[:, 2] < co[:, 2].min() + 0.03]
    co = co - np.array((foot[:, 0].mean(), foot[:, 1].mean(), 0))
    high = co[:, 2].max()
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    k = length / (high * (1 - cut))
    # El tallo se dobla: la tajada lo sigue.
    x, y, z = (co[:, 0] * c - co[:, 1] * s) * k, (co[:, 0] * s + co[:, 1] * c) * k, (co[:, 2] - high * cut) * k
    stem = np.zeros(len(data.vertices), bool)
    wood = [i for i, m in enumerate(data.materials) if "twig" not in m.name]
    bins = np.clip((z / length * 24).astype(int), 0, 23)
    loops, starts, totals, mats = (np.empty(n, np.int32) for n in (len(data.loops), len(data.polygons), len(data.polygons), len(data.polygons)))
    data.loops.foreach_get("vertex_index", loops)
    data.polygons.foreach_get("loop_start", starts)
    data.polygons.foreach_get("loop_total", totals)
    data.polygons.foreach_get("material_index", mats)
    stem[loops[np.repeat(np.isin(mats, wood), totals)]] = True
    near = stem & (np.hypot(x, y) < 0.10 * length)
    mid_x, mid_y = np.zeros(24), np.zeros(24)
    for b in range(24):
        m = near & (bins == b)
        mid_x[b], mid_y[b] = (np.median(x[m]), np.median(y[m])) if m.sum() > 8 else (mid_x[b - 1], mid_y[b - 1]) if b else (0, 0)
    at = np.clip(z / length * 24 - 0.5, 0, 23)
    x, y = x - np.interp(at, range(24), mid_x) * 0.8, y - np.interp(at, range(24), mid_y)
    # Las ramas de un arbolito salen derecho; las de una rama, barridas hacia la punta.
    z = z + sweep * np.abs(x) * np.clip(1.15 - z / length, 0.15, 1)
    good = (z > 0) & (z < length * 1.004) & (np.abs(x) < half) & (np.abs(y) < slab * length)
    face = np.logical_and.reduceat(good[loops], starts)
    keep = np.repeat(face, totals)
    # Lo de adelante, hacia el ojo.
    pts = np.stack([x, z, -y], 1)
    used, index = np.unique(loops[keep], return_inverse=True)
    mesh = bpy.data.meshes.new("piece")
    mesh.vertices.add(len(used))
    mesh.vertices.foreach_set("co", pts[used].astype(np.float32).ravel())
    mesh.loops.add(int(keep.sum()))
    mesh.loops.foreach_set("vertex_index", index.astype(np.int32))
    n = totals[face]
    mesh.polygons.add(len(n))
    mesh.polygons.foreach_set("loop_start", np.concatenate([[0], np.cumsum(n)[:-1]]).astype(np.int32))
    uv = np.empty(len(data.loops) * 2, np.float32)
    data.uv_layers[0].data.foreach_get("uv", uv)
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.reshape(-1, 2)[keep].ravel())
    for m in data.materials:
        mesh.materials.append(m)
    mesh.polygons.foreach_set("material_index", mats[face])
    mesh.polygons.foreach_set("use_smooth", np.ones(len(n), bool))
    mesh.update()
    mesh.validate()
    obj = bpy.data.objects.new("piece", mesh)
    obj.matrix_world = place
    bpy.context.scene.collection.objects.link(obj)
    return obj


def scan_foliage(name, spec):
    """Lamina de 2048: color y mascara, y en el otro mapa la normal (rojo y verde) con el espesor (azul)."""
    reset()
    root = os.path.join(SRC, spec["model"], "2k")
    bpy.ops.import_scene.gltf(filepath=os.path.join(root, f"{spec['model']}.gltf"))
    bpy.context.view_layer.update()
    source = {o.name.split(".")[0][-1]: o for o in bpy.data.objects if o.type == "MESH"}
    pieces = [scan_piece(source[k], turn, cut, slab, spec["sweep"], Matrix.Translation((x, 0.008, 0)), 1.215, 0.485)
              for x, (k, turn, cut, slab) in zip((0.5, 1.5), spec["spray"])]
    pieces += [scan_piece(source[k], turn, cut, slab, spec["sweep"], Matrix.Translation((x, 1.625, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z"), 0.975, 0.365)
               for x, (k, turn, cut, slab) in zip((0.008, 1.008), spec["bough"])]
    for o in source.values():
        bpy.data.objects.remove(o)
    names = [m.name for m in pieces[0].data.materials]
    maps = {n: os.path.join(root, "textures", f"{n}_diff_2k.jpg") for n in names}
    cam = flat_scene(SHEET, SHEET, 2.0, 14)
    cam.location = (1.0, 1.0, 10)
    shots = {}
    for kind in ("color", "normal", "thick", "high"):
        for n in names:
            look = scan_material(maps[n], kind)
            for o in pieces:
                o.data.materials[names.index(n)] = look
        shots[kind] = render_pixels(TMP)
    color, normal, thick = shots["color"], shots["normal"], shots["thick"]
    cover = color[..., 3]
    mask = cover > 0.3
    rgb = color[..., :3]
    # Verde apagado y frio, con el dibujo del escaneo: el tono de cada arbol lo pone el shader.
    grey = rgb.mean(axis=2, keepdims=True)
    leaf = (rgb[..., 1:2] > rgb[..., 0:1] * 0.98)
    level = grey[mask].mean()
    rgb = np.where(leaf, (rgb * 0.45 + grey * 0.55) * np.array(spec["green"]), rgb * 0.6 + grey * 0.4) * (spec["tone"] / level)
    # Espesor en cobertura: lo de atras oscurece un poco, como adentro de una rama tupida.
    deep = np.clip(thick[..., 0] * cover, 0, 1)
    # Y aguja por aguja: la que mira al cielo, clara; la de costado, casi negra. Sin eso, de lejos la ramita es una hoja.
    face = np.clip(normal[..., 2] * 2 - 1, 0, 1)
    rgb = rgb * ((0.30 + 1.05 * face ** 1.5) * (1.15 - 0.55 * np.clip(deep * 1.3, 0, 1)))[..., None]
    # La ramita de adelante se despega de la de atras.
    high = shots["high"][..., 0]
    rgb = rgb * (1 - 0.72 * contact(high - high[mask].min(), cover, mask) ** 0.7)[..., None]
    rgb = even(rgb, mask, spec["tone"])
    nrm = normal[..., :3].copy()
    nrm[..., 2] = np.clip(deep, 0, 1)
    save_pixels(np.dstack([to_srgb(bleed(rgb, mask, 24)), np.clip(cover, 0, 1)]), os.path.join(OUT, f"{name}.color.png"))
    save_pixels(bleed(nrm, mask, 24), os.path.join(OUT, f"{name}.normal.png"), "Non-Color")
    print("TRIS", name, "cubre", round(float((cover > 0.5).mean()), 3), "nivel", round(float(level), 3))


def draw_foliage(name, spec):
    reset()
    rng = random.Random(name)
    cards = Cards()
    for cx in (0.5, 1.5):
        cards.m, cards.thin = Matrix.Translation((cx, 0.012, 0)), 1.0
        spec["fn"](cards, rng, spec)
    for x in (0.01, 1.01):
        draw_bough(cards, rng, spec, Matrix.Translation((x, 1.625, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z"))
    mesh = bpy.data.meshes.new("cards")
    mesh.from_pydata(cards.v, [], cards.f)
    for key, data in (("col", cards.c), ("nrm", [(n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5) for n in cards.n])):
        attr = mesh.color_attributes.new(key, "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", np.concatenate([np.array(data, np.float32), np.ones((len(data), 1), np.float32)], 1).ravel())
    obj = bpy.data.objects.new("cards", mesh)
    bpy.context.scene.collection.objects.link(obj)
    cam = flat_scene(1024, 1024, 2.0, 24)
    cam.location = (1.0, 1.0, 10)
    mesh.materials.append(emission("c", "col"))
    color = render_pixels(TMP)
    mesh.materials[0] = emission("n", "nrm")
    normal = render_pixels(TMP)
    # Apenas engordado: lo que se pierde de lejos lo repone el corte por nivel de mip del shader.
    alpha = np.clip(color[..., 3] * 1.2, 0, 1)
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
    # Abeto denso: cono irregular, ramas bajas caidas, huecos chicos.
    "pine_a": dict(kind="conifer", foliage="needles_spruce", height=14.5, radius=0.21, crown=0.11, spread=2.75, lean=0.25, seed=11,
                   branches=190, layers=0, sprays=5.6, spray=0.84, rise=(-0.34, 0.95), droop=(0.36, 0.06), lift=0.20, ragged=0.60, hole=0.14, stubs=9),
    # Pino torcido por el viento: tronco en S, copa abierta corrida hacia un lado, penachos en las puntas.
    "pine_b": dict(kind="conifer", foliage="needles_pine", height=10.5, radius=0.19, crown=0.24, spread=2.75, lean=0.9, wind=0.55, twist=0.85, seed=23,
                   branches=84, layers=0, sprays=6.6, spray=0.92, rise=(0.02, 0.75), droop=(0.06, 0.0), lift=0.16, ragged=0.55, hole=0.18, crook=0.26, stubs=7),
    # Pino alto y ralo: medio tronco pelado, pisos de ramas separados y cielo entre medio.
    "pine_c": dict(kind="conifer", foliage="needles_pine", height=15.5, radius=0.26, crown=0.36, spread=2.9, lean=0.7, seed=37,
                   branches=88, layers=13, sprays=6.0, spray=0.95, rise=(-0.10, 0.70), droop=(0.12, 0.0), lift=0.14, ragged=0.7, hole=0.14, crook=0.18, stubs=15),
    "dead_tree": dict(kind="dead", bark="bark_dead", foliage=None, height=9.5, radius=0.22, lean=0.8, seed=41),
    # Un seco de «Dead Trees Demo» (Quadra3D): de las cuatro formas, la unica con un solo tronco hasta los 3,5 m, que es hasta donde llegan el
    # hacha y el punto marcado en el arbol mas chico. `bend`: por donde pasa el medio del tronco a cada altura (alto, x, y), medido en la malla.
    "dead_tree_1": dict(kind="found", bark="bark_dead", foliage=None, source="9bdd36641ef541adb51f0d01ddb07b2c", node="Object_10", floor=0.25, axis=(1.69, -0.01), scale=1.1, limits=(6200,), plump=0.032,
                        bend=((0.1, 0.014, -0.009), (0.3, 0.015, 0.010), (0.5, 0.005, 0.013), (0.6, 0.012, 0.005), (0.7, 0.041, -0.027), (0.8, 0.100, -0.073), (0.9, 0.171, -0.128), (1.0, 0.266, -0.193),
                              (1.1, 0.364, -0.245), (1.2, 0.465, -0.293), (1.3, 0.561, -0.326), (1.4, 0.635, -0.337), (1.5, 0.690, -0.337), (1.6, 0.702, -0.320), (1.8, 0.694, -0.281), (2.0, 0.683, -0.217),
                              (2.2, 0.659, -0.129), (2.4, 0.619, -0.015), (2.6, 0.575, 0.085), (2.8, 0.532, 0.164), (3.0, 0.494, 0.224), (3.2, 0.457, 0.279), (3.4, 0.423, 0.328), (3.7, 0.317, 0.347))),
    "bush": dict(kind="bush", foliage="leaves_bush", height=1.9, seed=53),
    # Abedul: caña fina y clara, ramas que suben y puntas que cuelgan, mucho cielo entre medio.
    "birch": dict(kind="broad", bark="bark_birch", foliage="leaves_birch", height=12.0, radius=0.17, crown=0.24, spread=2.35, lean=0.9, seed=67,
                  branches=44, tip=0.95, round=0.95, rise=(0.80, 1.45), sag=0.36, twigs=4, sprays=4, spray=0.90, hang=0.66, hole=0.22, rib=0.0, v=0.72),
    # Copa redonda: tronco corto que se abre en brazos gruesos y una cupula de hojas con bultos.
    "broadleaf": dict(kind="broad", bark="bark_broad", foliage="leaves_broad", height=9.8, radius=0.25, crown=0.20, spread=3.55, lean=0.7, seed=71,
                      branches=36, tip=0.90, round=0.78, rise=(0.30, 1.05), sag=0.12, twigs=6, sprays=4, spray=1.12, hang=0.08, hole=0.05, rib=0.06, v=0.5),
    # Espinillo: tronco corto y torcido que se abre en cuatro o cinco brazos, y una copa ancha, chata y rala.
    "acacia": dict(kind="umbrella", bark="bark_acacia", foliage="leaves_acacia", height=5.4, radius=0.20, fork=1.25, spread=2.95, dome=0.85, seed=83,
                   arms=5, points=350, spray=0.90, v=0.8),
    "cactus": dict(kind="cactus", bark="cactus", foliage=None, height=4.9, radius=0.268, seed=97,
                   arms=((1.25, 0.4, 0.62, 2.35, 0.160), (1.95, 2.7, 0.56, 2.05, 0.150), (1.60, 4.75, 0.60, 1.25, 0.145))),
    "dry_shrub": dict(kind="shrub", bark="bark_dead", foliage="leaves_dry", height=0.92, seed=101, stems=15),
}


def card(b, path, width, up, segs, cols, tile, wind, phase, occl, center, fold=0.16):
    """Tarjeta que sigue `path(t)`. Con tres columnas se pliega en V. `wind` y `occl` son funciones de t."""
    rows = []
    for i in range(segs + 1):
        t = i / segs
        mid = path(t)
        d = (path(min(1, t + 0.05)) - path(max(0, t - 0.05))).normalized()
        side = d.cross(up)
        side = side.normalized() if side.length > 1e-3 else Vector((1, 0, 0))
        lift = side.cross(d).normalized()
        row = []
        for c in range(cols):
            x = c / (cols - 1) * 2 - 1
            p = mid + side * (x * width / 2) - lift * (abs(x) * width * fold if cols == 3 else 0)
            n = (p - center(p)).normalized() * 0.8 + Vector((0, 0, 0.45)) + lift * 0.25
            row.append(b.vert(p, tile_uv(tile, x * 0.5 + 0.5, t), n, (wind(t), phase, max(0.0, min(1, occl(t))))))
        rows.append(row)
    b.grid(rows, 1)


def flat(base, d, length, droop=0.0):
    d = d.normalized()
    return lambda t: base + d * (length * t) - Vector((0, 0, droop * length * t * t))


def trunk_axis(spec, rng):
    nx, ny = smooth_noise(rng, 4, spec["lean"] * 0.4), smooth_noise(rng, 4, spec["lean"] * 0.4)
    la = rng.uniform(0, 6.28)
    x0, y0, H = nx(0), ny(0), spec["height"]

    def axis(z):
        t = max(0, z / H)
        k = spec["lean"] * t * t
        # La torsion empieza por arriba de la cabeza: abajo el tronco sigue donde choca.
        s = spec.get("twist", 0) * max(0, t - 0.22)
        return Vector((nx(t) - x0 + math.cos(la) * k + s * math.sin(t * 9), ny(t) - y0 + math.sin(la) * k + s * math.cos(t * 7.5) * 0.8, z))
    return axis, la


def branches(spec, rng, axis, la):
    """Las ramas, una sola vez para los tres niveles: asi la silueta no salta al cambiar."""
    H, crown = spec["height"], spec["crown"] * spec["height"]
    seed, out = spec["seed"] * 1.7, []
    for i in range(spec["branches"]):
        r = [rng.random() for _ in range(12)]
        f = (i + r[0]) / spec["branches"]
        if spec["layers"]:
            # Pisos: las ramas se juntan de a cuatro o cinco y dejan aire entre piso y piso.
            k = f * spec["layers"]
            f = (math.floor(k) + 0.5 + (k - math.floor(k) - 0.5) * 0.45 + 0.35 * math.sin(math.floor(k) * 2.7)) / spec["layers"]
        f = max(0.0, min(0.97, f)) ** 0.94
        a = i * 2.39996 + (r[1] - 0.5) * 1.1
        if "wind" in spec:
            a -= 0.55 * math.sin(a - la)
        z = crown + (H * 0.975 - crown) * f
        lump = noise.noise(Vector((math.cos(a) * 1.1 + seed, math.sin(a) * 1.1, z * 0.42)))
        if (r[2] < spec["hole"] or lump < -0.42) and f < 0.9:
            continue
        body = (1 - f) ** 0.86 * min(1, 0.62 + f * 2.2) if not spec.get("crook") else (1 - f ** 2.2) ** 0.8 * min(1, 0.55 + f * 1.5)
        reach = spec["spread"] * body * (0.74 + 0.36 * r[3] + spec["ragged"] * lump) + 0.34
        if "wind" in spec:
            reach *= 1 + spec["wind"] * math.cos(a - la)
        reach = max(0.42, reach)
        rise = spec["rise"][0] + (spec["rise"][1] - spec["rise"][0]) * f ** 1.4 + (r[4] - 0.5) * 0.4
        droop = spec["droop"][0] + (spec["droop"][1] - spec["droop"][0]) * f
        origin, out_dir = axis(z), Vector((math.cos(a), math.sin(a), 0))
        across, crook = Vector((-out_dir.y, out_dir.x, 0)), spec.get("crook", 0.07) * (r[5] - 0.5) * 2

        def path(t, o=origin, d=out_dir, s=across, reach=reach, rise=rise, droop=droop, crook=crook, k=r[6] * 6):
            wave = crook * reach * (t * t + 0.35 * math.sin(t * 6 + k) * t)
            up = rise * t - droop * t * t * 1.6 + spec["lift"] * t ** 3 + crook * 0.4 * math.sin(t * 7 + k) * t
            return o + d * (reach * t) + s * wave + Vector((0, 0, reach * up))
        out.append(dict(path=path, f=f, z=z, reach=reach, r=r, origin=origin, side=across, phase=r[7],
                        # Adentro de la copa y abajo, oscuro; las puntas, abiertas al cielo.
                        open=min(1.0, 0.50 + 0.28 * f + 0.22 * min(1, reach / spec["spread"]) + 0.25 * lump)))
    return out


def sprays(spec, one):
    """Ramitas de una rama: (t, direccion, largo, inclinacion, pieza)."""
    rng = random.Random(int(one["phase"] * 1e6))
    pine = "crook" in spec
    n = max(3, min(16 if pine else 12, round(one["reach"] * spec["sprays"])))
    start = 0.36 if pine else 0.14 + 0.10 * (1 - one["f"])
    for i in range(n):
        t = start + (0.93 - start) * (i / (n - 1)) ** 0.9
        tangent = (one["path"](min(1, t + 0.06)) - one["path"](t - 0.06)).normalized()
        last = i == n - 1
        turn = 0 if last else (1 if i % 2 else -1) * rng.uniform(0.65, 1.1) * (1.1 - 0.35 * t)
        d = Matrix.Rotation(turn, 3, "Z") @ tangent
        d.z += rng.uniform(-0.05, 0.5) if pine else rng.uniform(-0.42, 0.02) * (1 - 0.7 * one["f"])
        size = spec["spray"] * min(1, 0.42 + 0.34 * one["reach"]) * (1.05 - 0.36 * t) * rng.uniform(0.8, 1.15)
        yield t, d.normalized(), size, rng.uniform(-0.75, 0.75), rng.randrange(2)


def conifer(spec, level):
    rng = random.Random(spec["seed"])
    H, R = spec["height"], spec["radius"]
    axis, la = trunk_axis(spec, rng)
    b = Builder()
    rings, sides = ((44, 28), (16, 12), (6, 6))[level]
    path, radii = [], []
    toes = [rng.uniform(0, 6.28) for _ in range(3)]
    for i in range(rings + 1):
        # Los anillos se juntan al pie, donde se abren las raices.
        t = (i / rings) ** 1.9
        z = -0.35 + t * (H * 0.985 + 0.35)
        path.append(axis(max(0.0, z)))
        path[-1].z = z
        up = max(0.0, z)
        body = max(0.010, R * (1 - up / H) ** 0.9 * (1 + 0.32 * math.exp(-up / 0.55)))
        foot = math.exp(-max(0.0, z + 0.12) / 0.21)

        def ring(a, body=body, foot=foot, z=z):
            """Raices que salen del pie y bultos suaves: un tronco nunca es un canio."""
            toe = max(0.0, math.sin(5 * a + toes[0]) * 0.6 + math.sin(3 * a + toes[1]) * 0.5) ** 1.4
            lump = noise.noise(Vector((math.cos(a) * 1.3 + toes[2], math.sin(a) * 1.3, z * 0.9))) * 0.10
            ridge = noise.noise(Vector((math.cos(a) * 5 + toes[2], math.sin(a) * 5, z * 2.2))) * (0.045 if level == 0 else 0.0)
            return body * (1 + lump + ridge + foot * (0.18 + 0.95 * toe))
        radii.append(ring if level < 2 else body * (1 + 0.45 * foot))
    b.tube(path, radii, sides, 0, v_scale=0.72, u_repeat=1, cap=False,
           color=lambda p, t: (0.35 * max(0, p.z / H) ** 2, 0.0, (0.55 + 0.45 * min(1, abs(p.z) / H * 2)) * (0.55 + 0.45 * min(1, max(0, p.z + 0.05) / 0.5))))
    pine = "crook" in spec
    for k, one in enumerate(branches(spec, rng, axis, la)):
        reach, r, phase, way = one["reach"], one["r"], one["phase"], one["path"]
        calm = 0.35 + 0.65 * one["z"] / H

        def center(p, o=one["origin"], reach=reach):
            return Vector((o.x, o.y, p.z - 0.25 * reach))

        def wind(t, calm=calm):
            return calm * (0.12 + 0.88 * t)

        def occl(t, top=one["open"]):
            return top * (0.34 + 0.66 * t ** 0.8)
        thick = R * 0.19 * min(1, 0.45 + reach / 4) * (1.3 if pine else 1)
        up = Vector((0, 0, 1)) + one["side"] * ((r[8] - 0.5) * 0.7)
        if level == 0:
            segs = 6 if pine else 4
            if reach > 0.5:
                # Curva de la rama hasta donde empieza la ultima ramita.
                b.tube([way(0.9 * i / segs) for i in range(segs + 1)], [thick * (1 - 0.8 * i / segs) * (1.5 if i == 0 else 1) for i in range(segs + 1)], 6 if pine else 5, 0, v_scale=1, u_repeat=1, cap=False,
                       color=lambda p, t, phase=phase: (wind(0.9 * t), phase, 0.45 + 0.35 * t))
            for t, d, size, roll, tile in sprays(spec, one):
                tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * roll
                # Dos ramitas cruzadas y plegadas: de cualquier lado se ve volumen y no una placa.
                for turn, share, other in ((0, 1.0, tile), (1.15 if tile else -1.15, 0.82, 1 - tile)):
                    card(b, flat(way(t) - d * size * 0.05, d, size * share, 0.10 if pine else 0.24), size * share * 0.80, Matrix.Rotation(turn, 3, d) @ tilt, 2, 3 if not turn else 2,
                         SPRAY + other, lambda s, t=t: wind(min(1, t + s * 0.4)), phase, lambda s, t=t: occl(min(1, t + s * 0.45)), center, 0.12)
        else:
            tile, wide = BOUGH + int(r[9] * 2), min(1.75, 0.74 * reach + 0.12)
            long = lambda t: way(t * 1.06)
            if level == 1:
                card(b, long, wide * (0.82 if pine else 0.95), up, 2, 3, tile, wind, phase, occl, center)
                if pine or r[11] < 0.85:
                    card(b, long, wide * (0.55 if pine else 0.68), up.cross(way(1) - way(0)).normalized() + Vector((0, 0, 0.7 if r[10] > 0.5 else -0.7)), 2 if pine else 1, 2, BOUGH + 1 - tile % 2, wind, phase, occl, center)
                if True:
                    for t, d, size, roll, small in list(sprays(spec, one))[1::3]:
                        tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * roll
                        card(b, flat(way(t), d, size * 1.15), size * 1.0, tilt, 1, 2, SPRAY + small, lambda s, t=t: wind(min(1, t + s * 0.4)), phase, lambda s, t=t: occl(min(1, t + s * 0.45)), center)
            else:
                roll = up + one["side"] * (0.9 if k % 2 else -0.9)
                if not pine and k % 5 == 2:
                    continue
                card(b, long, wide * (0.95 if pine else 1.15), roll, 1, 2, tile, wind, phase, occl, center)
                if k % (2 if pine else 6) == 0:
                    card(b, long, wide * 0.8, up - one["side"] * (0.9 if k % 2 else -0.9), 1, 2, BOUGH + 1 - tile % 2, wind, phase, occl, center)
                if pine:
                    t, d, size, _, small = list(sprays(spec, one))[len(r) % 3 + 1 if reach > 1.2 else 0]
                    card(b, flat(way(t), d, size * 1.1), size * 1.0, Vector((0.3, 0.2, 1)), 1, 2, SPRAY + small, wind, phase, occl, center)
    # Punta: fina y torcida, con ramitas que suben.
    top = axis(H * 0.945)
    for k in range((7, 4, 2)[level]):
        a = k * 2.1
        lead = k < 2
        d = Vector((0.03, 0.02, 1)) if lead else Vector((math.cos(a), math.sin(a), 0.9 if pine else 0.55))
        side = Vector((math.cos(k * 1.57), math.sin(k * 1.57), 0.05)) if lead else Vector((0, 0, 1)) - d * 0.3
        size = (H * 0.055 + 0.25) if lead else 0.62 + 0.1 * (k % 3)
        card(b, flat(top - Vector((0, 0, 0 if lead else 0.12 * (k % 4))), d, size), size * (0.55 if lead else 0.8), side, 1, 2, SPRAY + k % 2,
             lambda t: 1.0, 0.5, lambda t: 1.0, lambda p: Vector((top.x, top.y, p.z - 0.4)))
    # Ramas secas en la parte baja: finas, quebradas, algunas con horqueta.
    if level < 2:
        dry = random.Random(spec["seed"] + 5)
        for s in range(spec["stubs"]):
            z = H * (0.10 + (spec["crown"] + 0.10) * (s + dry.random()) / spec["stubs"])
            a, ln = s * 2.4 + dry.uniform(-0.4, 0.4), dry.choice((0.3, 0.6, 1.0, 1.5)) * dry.uniform(0.8, 1.2)
            p, d = axis(z), Vector((math.cos(a), math.sin(a), 0))
            mid = p + d * ln * 0.55 + Vector((0, 0, dry.uniform(-0.12, 0.10) * ln))
            tip = mid + (Matrix.Rotation(dry.uniform(-0.7, 0.7), 3, "Z") @ d) * ln * 0.5 - Vector((0, 0, dry.uniform(0.0, 0.35) * ln))
            b.tube([p, mid, tip], [0.032, 0.017, 0.004], 3, 0, v_scale=1, cap=False, color=lambda q, t: (0.12 * t, 0, 0.6))
            if level == 0 and ln > 0.7:
                fork = mid + (Matrix.Rotation(dry.choice((-0.9, 0.9)), 3, "Z") @ d) * ln * 0.4 + Vector((0, 0, -0.1))
                b.tube([mid, fork], [0.012, 0.003], 3, 0, v_scale=1, cap=False, color=lambda q, t: (0.12, 0, 0.6))
    return b


def broad_skeleton(spec):
    """Ramas, varillas y ramitas, una sola vez para los tres niveles: la silueta no salta al cambiar."""
    rng = random.Random(spec["seed"])
    axis, _ = trunk_axis(spec, rng)
    H, low = spec["height"], spec["crown"] * spec["height"]
    high = H * spec["tip"]
    limbs, sprays = [], []
    middle = low + (high - low) * 0.45

    def shine(p, z0):
        """Oclusion: el corazon de la copa, oscuro; las puntas y lo de arriba, a la luz."""
        c = axis(min(max(p.z, 0), H))
        out = math.hypot(p.x - c.x, p.y - c.y) / spec["spread"]
        return min(1.0, 0.30 + 0.52 * min(1, out) ** 1.2 + 0.30 * max(0, (p.z - middle) / (H - middle)))

    def spray(p, d, size, phase):
        hang = spec["hang"]
        d = (d.normalized() + Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(-0.15, 0.25) - hang * rng.uniform(0.5, 1.3)))).normalized()
        sprays.append(dict(p=p, d=d, size=size * rng.uniform(0.78, 1.18), roll=rng.uniform(-0.9, 0.9), tile=rng.randrange(2), phase=phase,
                           wind=min(1.0, 0.30 + 0.6 * p.z / H + 0.1), light=shine(p + d * size * 0.5, 0)))
    for i in range(spec["branches"]):
        f = (i + rng.random()) / spec["branches"]
        z = low + (high - low) * f ** 0.92
        a = i * 2.39996 + rng.uniform(-0.45, 0.45)
        lump = noise.noise(Vector((math.cos(a) * 1.2 + spec["seed"], math.sin(a) * 1.2, z * 0.5)))
        if rng.random() < spec["hole"] and 0.1 < f < 0.85:
            continue
        # Cupula: lo mas ancho cerca de la mitad de abajo.
        dome = max(0.0, 1 - ((f - 0.30) / (0.74 if f > 0.30 else 0.62)) ** 2) ** spec["round"]
        reach = spec["spread"] * dome * (0.86 + 0.55 * lump + rng.uniform(-0.10, 0.10)) + 0.28
        rise = spec["rise"][0] + (spec["rise"][1] - spec["rise"][0]) * f + rng.uniform(-0.12, 0.12)
        o, d = axis(z), Vector((math.cos(a), math.sin(a), 0))
        across, phase, k = Vector((-d.y, d.x, 0)), rng.random(), rng.uniform(0, 6)
        bow = rng.uniform(-0.16, 0.16)

        def way(t, o=o, d=d, across=across, reach=reach, rise=rise, bow=bow, k=k):
            up = rise * t - spec["sag"] * t ** 2.4 * (1 + rise)
            return o + d * (reach * t) + across * (reach * (bow * t * t + 0.05 * math.sin(t * 7 + k) * t)) + Vector((0, 0, reach * up + 0.05 * math.sin(t * 9 + k) * t))
        # Las de abajo son brazos; arriba, varas.
        thick = spec["radius"] * (0.46 - 0.30 * f) * min(1, 0.35 + reach / spec["spread"])
        limbs.append(dict(way=way, r=thick, depth=1, phase=phase, wind=0.25 + 0.5 * z / H, light=0.55))
        n = max(1, round(spec["twigs"] * min(1.15, 0.35 + reach / spec["spread"])))
        for j in range(n):
            t = 0.34 + 0.58 * (j + rng.uniform(0.2, 0.8)) / n
            p, along = way(t), (way(min(1, t + 0.08)) - way(t - 0.08)).normalized()
            turn = Matrix.Rotation((1 if j % 2 else -1) * rng.uniform(0.55, 1.15), 3, "Z") @ along
            turn.z += rng.uniform(-0.25, 0.55)
            long = reach * rng.uniform(0.30, 0.52) * (1.15 - 0.45 * t) + 0.18

            def twig(s, p=p, turn=turn.normalized(), long=long):
                return p + turn * (long * s) - Vector((0, 0, spec["sag"] * 0.6 * long * s * s))
            limbs.append(dict(way=twig, r=thick * 0.34, depth=2, phase=phase, wind=0.45 + 0.4 * z / H, light=0.6))
            m = max(2, round(spec["sprays"] * min(1.3, 0.55 + long)))
            for q in range(m):
                s = 0.30 + 0.70 * q / (m - 1)
                side = Matrix.Rotation((0 if q == m - 1 else (1 if q % 2 else -1)) * rng.uniform(0.5, 1.0), 3, "Z") @ turn
                spray(twig(s), side, spec["spray"] * (0.72 + 0.28 * min(1, reach / spec["spread"])), phase)
        for q in range(3):
            t = 0.72 + 0.14 * q
            along = (way(min(1, t + 0.05)) - way(t - 0.05)).normalized()
            spray(way(t), Matrix.Rotation((0.7, -0.7, 0)[q], 3, "Z") @ along, spec["spray"] * 0.95, phase)
    # Corona: el tronco se pierde entre ramitas que suben.
    for q in range(12):
        a = q * 2.4
        spray(axis(high - 0.28 * (q % 4)), Vector((math.cos(a) * 0.8, math.sin(a) * 0.8, 0.9 + spec["hang"])), spec["spray"] * 0.85, 0.5)
    return axis, limbs, sprays


def broad(spec, level):
    axis, limbs, sprays = broad_skeleton(spec)
    b, H, R = Builder(), spec["height"], spec["radius"]
    rings, sides = ((30, 18), (12, 9), (5, 5))[level]
    high, toe = H * spec["tip"], spec["seed"] % 6
    path, radii = [], []
    for i in range(rings + 1):
        t = (i / rings) ** 1.7
        z = -0.35 + t * (high + 0.35)
        path.append(axis(max(0.0, z)))
        path[-1].z = z
        up = max(0.0, z)
        body = max(0.012, R * (1 - up / (high * 1.03)) ** 0.85 * (1 + 0.28 * math.exp(-up / 0.5)))
        foot = math.exp(-max(0.0, z + 0.12) / 0.20)

        def ring(a, body=body, foot=foot, z=z):
            flare = max(0.0, math.sin(4 * a + toe) * 0.6 + math.sin(3 * a + toe * 2) * 0.5) ** 1.4
            lump = noise.noise(Vector((math.cos(a) * 1.3 + toe, math.sin(a) * 1.3, z * 0.8))) * 0.10
            return body * (1 + lump + spec["rib"] * math.sin(5 * a + z * 0.8) + foot * (0.15 + 0.75 * flare))
        radii.append(ring if level < 2 else body * (1 + 0.4 * foot))
    b.tube(path, radii, sides, 0, v_scale=spec["v"], u_repeat=1, cap=False,
           color=lambda p, t: (0.35 * max(0, p.z / H) ** 2, 0.0, (0.62 + 0.38 * min(1, max(0, p.z + 0.05) / 0.5)) * (1 - 0.35 * min(1, max(0, p.z / H - spec["crown"]) * 2))))
    for one in limbs:
        if (level == 1 and one["depth"] == 2) or level == 2:
            continue
        segs, around = ((6, 6), (3, 3))[one["depth"] - 1] if level == 0 else (3, 3)
        b.tube([one["way"](0.96 * i / segs) for i in range(segs + 1)], [max(0.004, one["r"] * (1 - 0.82 * i / segs) * (1.35 if i == 0 else 1)) for i in range(segs + 1)],
               around, 0, v_scale=1, u_repeat=1, cap=False, color=lambda p, t, one=one: (one["wind"] * (0.2 + 0.8 * t), one["phase"], one["light"]))
    middle = Vector((0, 0, H * (spec["crown"] + spec["tip"]) * 0.47))
    step, grow = ((1, 1.0), (4, 1.72), (11, 2.75))[level]
    # De lejos hay menos tarjetas y mas grandes: llevan la rama entera, no la ramita estirada, y la hoja queda de su tamano.
    piece = BOUGH if level else SPRAY
    for k, one in enumerate(sprays):
        if k % step != step // 2 and step > 1:
            continue
        size, d = one["size"] * grow, one["d"]
        tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * one["roll"]
        if tilt.cross(d).length < 0.2:
            tilt = d.orthogonal()
        center = lambda p: Vector((middle.x, middle.y, middle.z * 0.6 + p.z * 0.4 - 0.5))
        way = flat(one["p"] - d * size * (0.06 if level == 0 else 0.32), d, size, 0.12)
        occl = lambda s, top=one["light"]: top * (0.80 + 0.20 * s)
        for turn, share, other in ((0, 1.0, one["tile"]), (1.25 if one["tile"] else -1.25, 0.86, 1 - one["tile"])):
            fold = level < 2 and not turn
            card(b, way, size * share * 0.80, Matrix.Rotation(turn, 3, d) @ tilt, 2 if fold and level == 0 else 1, 3 if fold else 2, piece + other,
                 lambda s, w=one["wind"]: w * (0.6 + 0.4 * s), one["phase"], occl, center, 0.14)
    return b


def dead(spec, level):
    rng = random.Random(spec["seed"])
    b = Builder()
    H = spec["height"]

    def limb(p, d, length, radius, depth, t0):
        segs = ((12, 6, 4, 3), (6, 3, 2, 1), (4, 1, 1, 1))[level][depth]
        sides = ((10, 6, 4, 3), (6, 4, 3, 3), (4, 3, 3, 3))[level][depth]
        steps = 12
        pts, dirs, q, dd = [p.copy()], [d.copy()], p.copy(), d.copy()
        for step in range(steps):
            # Tronco torcido por anios de viento; las ramas, quebradas y con la punta caida.
            # Abajo el tronco va derecho: tiene que verse donde choca.
            wob = (0.05 if step < 3 else 0.19) if depth == 0 else 0.13 + 0.09 * depth
            dd = (dd + Vector((rng.gauss(0, wob), rng.gauss(0, wob), rng.gauss((0.02, -0.02, -0.05, -0.05)[depth] if depth else 0.06, wob * 0.7)))).normalized()
            q = q + dd * (length / steps)
            pts.append(q.copy())
            dirs.append(dd.copy())
        broken = 0.30 if depth == 0 else 0.10

        def rad(t):
            flare = 1 + (0.8 * math.exp(-t * 14) if depth == 0 else 0.45 * math.exp(-t * 10))
            return radius * (1 - (1 - broken) * t) * flare

        def knotted(t):
            """El tronco muerto se retuerce sobre si mismo: costillas en espiral, mas hondas al pie."""
            if depth or level == 2:
                return rad(t)
            deep = 0.10 + 0.10 * math.exp(-t * 9)
            return lambda a: rad(t) * (1 + deep * math.sin(3 * a + t * 9) + 0.06 * math.sin(5 * a - t * 14))
        idx = [round(i * steps / segs) for i in range(segs + 1)]
        path = [pts[i].copy() for i in idx]
        if depth == 0:
            path[0].z = -0.35
        phase = rng.random()
        if not (level == 2 and depth >= 2) and not (level == 1 and depth == 3):
            b.tube(path, [knotted(i / steps) for i in idx], sides, 0, v_scale=0.6, u_repeat=2 if depth == 0 else 1, cap=depth == 0 and level < 2,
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
    """Mata ramosa: varas que salen del pie, se abren en horquetas y llevan la hoja en las puntas."""
    rng = random.Random(spec["seed"])
    b, H = Builder(), spec["height"]

    def center(p):
        return Vector((0, 0, p.z - 0.4))
    stems = 16
    for i in range(stems):
        a = i * 2.39996 + rng.uniform(-0.4, 0.4)
        tilt = 0.12 + 1.02 * math.sqrt((i + 0.5) / stems)
        ln = H * rng.uniform(0.60, 0.92) * (1.05 - 0.18 * tilt)
        d = Vector((math.cos(a) * math.sin(tilt), math.sin(a) * math.sin(tilt), math.cos(tilt)))
        base, phase = Vector((math.cos(a) * 0.10, math.sin(a) * 0.10, -0.06)), rng.random()
        bow = Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(0.0, 0.22)))

        def stem(t, base=base, d=d, ln=ln, bow=bow):
            return base + d * (ln * t) + bow * (ln * t * t)
        if level < 2:
            segs = 3 - level
            b.tube([stem(0.92 * k / segs) for k in range(segs + 1)], [0.020 * (1 - 0.75 * k / segs) for k in range(segs + 1)], 3, 0, v_scale=1, cap=False,
                   color=lambda p, t, phase=phase: (0.5 * t, phase, 0.35 + 0.4 * t))
        for k in range(12):
            t = 0.22 + 0.76 * (k + rng.random() * 0.6) / 12
            side = Matrix.Rotation(k * 2.4 + rng.uniform(-0.4, 0.4), 3, d) @ d.orthogonal().normalized()
            nd = (d * rng.uniform(0.5, 1.1) + side * rng.uniform(0.6, 1.0) + Vector((0, 0, 0.15))).normalized()
            size, tile, roll = H * rng.uniform(0.27, 0.42) * (1.15 - 0.3 * t), rng.randrange(2), rng.uniform(-1, 1)
            if (level == 1 and k % 2 == 0) or (level == 2 and k % 3 != i % 3):
                continue
            grow, tilt_up = (1.0, 1.45, 2.0)[level], Vector((roll, -roll * 0.6, 0.8))
            shade_in = 0.38 + 0.5 * t
            card(b, flat(stem(t), nd, size * grow, 0.10), size * grow * 0.82, tilt_up, 2 if level == 0 else 1, 2, (BOUGH if level else SPRAY) + tile,
                 lambda s, t=t: 0.9 * (0.3 * t + 0.7 * s), phase, lambda s, o=shade_in: o + 0.22 * s, center)
            if level == 0:
                card(b, flat(stem(t), nd, size * 0.9, 0.05), size * 0.7, tilt_up.cross(nd), 1, 2, SPRAY + 1 - tile,
                     lambda s, t=t: 0.9 * (0.3 * t + 0.7 * s), phase, lambda s, o=shade_in: o + 0.22 * s, center)
    # Varas secas que asoman, quebradas.
    if level == 0:
        for k in range(8):
            a, high = k * 2.2, H * rng.uniform(0.55, 0.92)
            side = Vector((math.cos(a), math.sin(a), 0)) * rng.uniform(0.35, 1.0)
            path = [Vector((0, 0, 0)), side * 0.35 + Vector((0, 0, high * 0.5)), side * 0.8 + Vector((0.05 * (k % 3), 0, high * 0.8)), side * 1.1 + Vector((0, 0.06, high))]
            b.tube(path, [0.012, 0.009, 0.005, 0.0015], 3, 0, v_scale=1, cap=False, color=lambda p, t: (0.7 * t, 0.3, 0.6))
    return b


def carried(path):
    """Un marco por punto que acompania la curva sin girar de golpe: (direccion, costado, el otro costado)."""
    side, out = None, []
    for i in range(len(path)):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        side = (side - d * side.dot(d)).normalized() if side else (Vector((1, 0, 0)) - d * d.x).normalized()
        out.append((d, side.copy(), d.cross(side)))
    return out


def rod(b, path, radii, sides, v_scale, color):
    """Como `Builder.tube`, para ramas que cambian mucho de rumbo: `tube` las estrangula al pasar de paradas a acostadas."""
    rows, dist = [], 0.0
    for i, (p, (_, s, o)) in enumerate(zip(path, carried(path))):
        dist += (p - path[i - 1]).length if i else 0
        row = []
        for k in range(sides + 1):
            a = math.tau * k / sides
            out = s * math.cos(a) + o * math.sin(a)
            row.append(b.vert(p + out * (radii[i](a) if callable(radii[i]) else radii[i]), (k / sides, dist * v_scale), out, color(p)))
        rows.append(row)
    b.grid(rows, 0)


def umbrella_skeleton(spec):
    """La copa llama a las ramas: cada punto de luz tira de la punta mas cercana, y de ahi salen solas las horquetas."""
    rng = random.Random(spec["seed"])
    H, S, step = spec["height"], spec["spread"], 0.17
    lights = []
    while len(lights) < spec["points"]:
        a, r = rng.uniform(0, math.tau), math.sqrt(rng.random())
        edge = S * (0.90 + 0.30 * noise.noise(Vector((math.cos(a) * 1.4 + spec["seed"], math.sin(a) * 1.4, 0))))
        x, y = math.cos(a) * r * edge, math.sin(a) * r * edge
        # Manchones: la copa son varias bandejas, con cielo entre medio.
        if noise.noise(Vector((x * 0.62 + 7, y * 0.62, spec["seed"]))) < -0.16:
            continue
        top = H - spec["dome"] * r ** 2.2 + 0.45 * noise.noise(Vector((x * 0.7, y * 0.7, 3.0)))
        lights.append(Vector((x, y, top - rng.random() ** 1.5 * 0.55)))
    # (punto, padre)
    nodes, parent = [Vector((0, 0, -0.35)), Vector((0, 0, 0)), Vector((0.01, 0.0, 0.20))], [-1, 0, 1]
    p, d = nodes[-1].copy(), Vector((0.16, 0.06, 1)).normalized()

    def grow(at, d, length, wobble, lift):
        p, last = nodes[at].copy(), at
        for _ in range(max(1, round(length / step))):
            d = (d + Vector((rng.gauss(0, wobble), rng.gauss(0, wobble), rng.gauss(lift, wobble * 0.6)))).normalized()
            p = p + d * step
            nodes.append(p.copy())
            parent.append(last)
            last = len(nodes) - 1
        return last
    head = grow(2, d, spec["fork"] - 0.2, 0.19, 0.03)
    for k in range(spec["arms"]):
        a = k * math.tau / spec["arms"] + rng.uniform(-0.35, 0.35)
        lean = rng.uniform(0.80, 1.55)
        way = Vector((math.cos(a) * lean, math.sin(a) * lean, 1)).normalized()
        knee = grow(head - k % 3, way, rng.uniform(0.8, 1.4), 0.17, -0.02)
        # Y cada brazo se abre en dos.
        for side in (-1, 1):
            grow(knee, (Matrix.Rotation(side * rng.uniform(0.35, 0.75), 3, "Z") @ way + Vector((0, 0, rng.uniform(-0.15, 0.25)))).normalized(), rng.uniform(0.4, 0.8), 0.17, 0.0)
    alive = list(lights)
    for _ in range(70):
        pull = {}
        for q in alive:
            near = min(range(3, len(nodes)), key=lambda i: (nodes[i] - q).length_squared)
            pull.setdefault(near, []).append(q)
        if not pull:
            break
        for near, mine in pull.items():
            way = sum(((q - nodes[near]).normalized() for q in mine), Vector())
            way = way.normalized() if way.length > 1e-3 else (mine[0] - nodes[near]).normalized()
            way = (way + Vector((rng.gauss(0, 0.22), rng.gauss(0, 0.22), rng.gauss(0.04, 0.16)))).normalized()
            nodes.append(nodes[near] + way * step)
            parent.append(near)
        alive = [q for q in alive if min((q - p).length_squared for p in nodes) > 0.27 ** 2]
    kids = [[] for _ in nodes]
    for i, k in enumerate(parent):
        if k >= 0:
            kids[k].append(i)
    tips = [0] * len(nodes)
    for i in reversed(range(len(nodes))):
        tips[i] = sum(tips[k] for k in kids[i]) or 1
    whole = tips[0]
    thick = [max(0.0065, spec["radius"] * (n / whole) ** 0.47) for n in tips]
    chains = []

    def follow(i, start):
        path = ([start] if start is not None else []) + [i]
        while kids[path[-1]]:
            best, *rest = sorted(kids[path[-1]], key=lambda k: -tips[k])
            for k in rest:
                follow(k, path[-1])
            path.append(best)
        chains.append(path)
    follow(0, None)
    return nodes, parent, kids, tips, thick, chains


def umbrella(spec, level):
    """Arbol de sombrilla (espinillo, algarrobo): se ve la madera desde abajo y el cielo por la copa."""
    nodes, parent, kids, tips, thick, chains = umbrella_skeleton(spec)
    rng = random.Random(spec["seed"] + 1)
    b, H = Builder(), spec["height"]
    toe, ends = spec["seed"] % 6, []
    shine = lambda p: max(0.0, min(1.0, 0.52 + 0.34 * (p.z - (H - spec["dome"] - 0.4)) / (spec["dome"] + 0.4) + 0.24 * math.hypot(p.x, p.y) / spec["spread"]))
    for path in chains:
        first = path[1] if len(path) > 1 else path[0]
        # Un brazo que no llego a la luz se seco y se cayo.
        if thick[first] < (0.0, 0.034, 0.070)[level] or nodes[path[-1]].z < H - spec["dome"] - 1.6:
            continue
        trunk = path[0] == 0
        if level:
            path = [i for i in path if thick[i] >= (0, 0.020, 0.046)[level]]
        # Los nudos de mas se saltean: quedan los que tuercen la rama.
        skip = (1 if trunk else 2, 3, 7)[level]
        keep = path[:2] if trunk else path[:1]
        keep += path[len(keep):-1][::skip] + path[-1:]
        if trunk and level == 0:
            keep = path
        if len(keep) < 2:
            continue
        ends.append((nodes[keep[-1]], (nodes[keep[-1]] - nodes[keep[-2]]).normalized()))
        size = thick[first]
        sides = (16 if trunk else 9 if size > 0.07 else 6 if size > 0.035 else 4 if size > 0.014 else 3, 8 if trunk else 4 if size > 0.06 else 3, 5 if trunk else 3)[level]
        points, radii = [nodes[i] for i in keep], []
        for k, i in enumerate(keep):
            body = thick[i] if k or trunk else min(thick[i], size * 1.25)
            z = nodes[i].z
            if trunk and i < 3:
                # Al pie, raices que apenas asoman.
                foot = math.exp(-max(0.0, z + 0.15) / 0.16)

                def ring(a, body=body, foot=foot):
                    return body * (1.04 + 0.05 * math.sin(3 * a + toe) + foot * (0.12 + 0.55 * max(0.0, math.sin(4 * a + toe)) ** 1.4))
                radii.append(ring if level < 2 else body * (1.05 + 0.3 * foot))
            elif size > 0.05 and level < 2:
                # Madera vieja: bultos y costillas que giran con el tronco.
                radii.append(lambda a, body=body, z=z: body * (1 + 0.09 * math.sin(3 * a + z * 2.6 + toe) + 0.07 * math.sin(2 * a - z * 3.7)))
            else:
                radii.append(body * (0.55 if i == path[-1] else 1))
        phase = (path[1] * 0.618) % 1
        rod(b, points, radii, sides, spec["v"], lambda p, phase=phase, trunk=trunk: (
            0.55 * max(0, p.z / H) ** 2, 0.0 if trunk else phase,
            (0.62 + 0.38 * min(1, max(0, p.z + 0.05) / 0.5)) * (1 - 0.30 * min(1, max(0, p.z / H - 0.45) * 2))))
    # Ramitas: en cada punta y a lo largo de las varas finas.
    sprays = []
    for i, n in enumerate(tips):
        if i < 4 or thick[i] > 0.034 or nodes[i].z < H - spec["dome"] - 1.25:
            continue
        along = (nodes[i] - nodes[parent[i]]).normalized()
        for turn in ((0.0,) if not kids[i] else (rng.choice((-1, 1)) * rng.uniform(0.6, 1.2),)):
            if kids[i] and rng.random() < 0.34:
                continue
            d = Matrix.Rotation(turn, 3, "Z") @ along
            d = Vector((d.x, d.y, d.z * 0.40 + rng.uniform(-0.18, 0.22))).normalized()
            size = spec["spray"] * rng.uniform(0.70, 1.12)
            p = nodes[i]
            sprays.append(dict(p=p, d=d, size=size, roll=rng.uniform(-0.55, 0.55), tile=rng.randrange(2), phase=(i * 0.377) % 1,
                               wind=min(1.0, 0.36 + 0.58 * p.z / H), light=shine(p + d * size * 0.5)))
    step, grow = ((1, 1.0), (5, 1.95), (14, 3.0))[level]
    middle = H - spec["dome"] - 1.3
    if level:
        # De lejos queda una de cada tantas, y una donde se corta cada rama: ninguna termina pelada.
        sprays = sprays[step // 2::step] + [
            dict(p=p, d=Vector((d.x, d.y, d.z * 0.4)).normalized(), size=spec["spray"] * 0.8, roll=0.4 * (-1) ** k, tile=k % 2, phase=(k * 0.377) % 1,
                 wind=min(1.0, 0.36 + 0.58 * p.z / H), light=shine(p)) for k, (p, d) in enumerate(ends)]
    for one in sprays:
        size, d = one["size"] * grow, one["d"]
        tilt = Vector((0, 0, 1)) + d.cross(Vector((0, 0, 1))) * one["roll"]
        center = lambda p: Vector((p.x * 0.35, p.y * 0.35, middle))
        # De lejos, las de la orilla se corren hacia adentro: no queda ninguna suelta en el aire.
        base = one["p"] if level < 2 else Vector((one["p"].x * 0.92, one["p"].y * 0.92, one["p"].z))
        way = flat(base - d * size * (0.05, 0.34, 0.45)[level], d, size, 0.10)
        occl = lambda s, top=one["light"]: top * (0.82 + 0.18 * s)
        for turn, share, other in ((0, 1.0, one["tile"]), (1.1 if one["tile"] else -1.1, 0.80, 1 - one["tile"])):
            fold = level < 2 and not turn
            card(b, way, size * share * 0.80, Matrix.Rotation(turn, 3, d) @ tilt, 2 if fold and level == 0 else 1, 3 if fold else 2, (BOUGH if level else SPRAY) + other,
                 lambda s, w=one["wind"]: w * (0.6 + 0.4 * s), one["phase"], occl, center, 0.12)
    return b


def cactus(spec, level):
    """Cardon: columna acanalada y brazos que salen de costado y doblan para arriba."""
    rng = random.Random(spec["seed"])
    b, H = Builder(), spec["height"]
    felt = (0.5 / CACTUS_RIBS, 0.5 / CACTUS_AREOLES)

    def column(path, radius, turns, phase, sway, shade_foot):
        """`turns` laminas alrededor. El giro acompania la curva: las costillas no saltan en el codo."""
        ribs = turns * CACTUS_RIBS
        around = (ribs * 4, ribs * 2, max(5, ribs // 2))[level]
        frames = carried(path)
        rows, dist = [], 0.0
        length = sum((q - p).length for p, q in zip(path, path[1:]))
        for i, p in enumerate(path):
            dist += (p - path[i - 1]).length if i else 0
            d, s, o = frames[i]
            size, slope = radius(dist, length)
            row = []
            for k in range(around + 1):
                a, x = math.tau * k / around, k / around * ribs
                crest = abs(math.sin(math.pi * x)) ** 0.8
                out = s * math.cos(a) + o * math.sin(a)
                across = o * math.cos(a) - s * math.sin(a)
                deep = 0.24 if level < 2 else 0.0
                r = size * (1 - deep * (1 - crest)) if level < 2 else size * 0.93
                # Cuanto cae la costilla a cada lado del filo.
                fall = -deep * math.cos(math.pi * x) * (1 if math.sin(math.pi * x) > 0 else -1) * math.pi * ribs / math.tau if x % 1 > 1e-6 else 0.0
                normal = out + across * max(-1.1, min(1.1, fall)) * 0.9 - d * slope
                light = (0.72 + 0.28 * crest) * (shade_foot + (1 - shade_foot) * min(1, dist / 0.5))
                row.append(b.vert(p + out * r, (turns * k / around, dist / 0.6), normal, (sway * max(0, p.z / H) ** 2, phase, light)))
            rows.append(row)
        b.grid(rows, 0)
        if level == 0:
            # Espinas de verdad en el filo: apenas se ven, pero la silueta deja de ser un canio liso.
            gap, z = 0.6 / CACTUS_AREOLES * 2, 0.12
            while z < length - 0.05:
                i = min(range(len(path)), key=lambda i: abs(i / (len(path) - 1) * length - z))
                along, at = 0.0, 0
                while at < len(path) - 2 and along + (path[at + 1] - path[at]).length < z:
                    along += (path[at + 1] - path[at]).length
                    at += 1
                f = (z - along) / max(1e-4, (path[at + 1] - path[at]).length)
                p, (d, s, o) = path[at].lerp(path[at + 1], min(1, f)), frames[at]
                size, _ = radius(z, length)
                for rib in range(ribs):
                    if rng.random() < 0.30:
                        continue
                    a = math.tau * (rib + 0.5) / ribs
                    out, across = s * math.cos(a) + o * math.sin(a), o * math.cos(a) - s * math.sin(a)
                    base = p + out * size * 0.985 + d * rng.uniform(-0.02, 0.02)
                    for _ in range(2):
                        way = (out + across * rng.uniform(-0.9, 0.9) + d * rng.uniform(-0.6, 0.9)).normalized()
                        wide = way.cross(d).normalized() * 0.0013
                        tip = base + way * rng.uniform(0.022, 0.050)
                        # Dos caras con vertices propios: con los mismos, el exportador deja una sola.
                        for corners in ((base - wide, base + wide, tip), (tip, base + wide, base - wide)):
                            b.face([b.vert(q, felt, out, (sway * max(0, p.z / H) ** 2, phase, 1.0)) for q in corners], 0)
                z += gap

    def dome(r, foot, end):
        """Radio a lo largo: pie angosto, cuerpo parejo con algun anio flaco, y punta redonda."""
        def radius(s, length):
            left = (length - s) / (r * 1.25)
            cap = math.sqrt(max(0.0, 1 - (1 - left) ** 2)) if left < 1 else 1.0
            neck = 1 - foot * math.exp(-s / end)
            years = 1 + 0.030 * math.sin(s * 4.3 + r * 40) + 0.018 * math.sin(s * 9.1)
            return max(0.012, r * cap * neck * years), (1 - left) * 1.2 if left < 1 else 0.0
        return radius

    def spaced(way, count, tail):
        """Puntos parejos, mas juntos en la punta redonda."""
        ts = [i / count for i in range(count)]
        last = 1 - 1 / count
        ts = [t for t in ts if t < 1 - tail] + [1 - tail * (1 - math.sin(math.pi / 2 * k / 5)) for k in range(6)] if level == 0 else ([t * (1 - tail) for t in (i / count for i in range(count + 1))] + [1 - tail * 0.45, 1 - tail * 0.10, 1.0])
        return [way(t) for t in ts]
    R = spec["radius"]
    lean = (rng.uniform(-0.10, 0.10), rng.uniform(-0.10, 0.10))
    stem = lambda t: Vector((lean[0] * max(0, t) ** 2 + 0.035 * math.sin(t * 5), lean[1] * max(0, t) ** 2 + 0.03 * math.sin(t * 4), -0.3 + (H + 0.3) * t))
    path = spaced(stem, (30, 9, 3)[level], R * 1.25 / (H + 0.3))
    path[0].x = path[0].y = 0.0
    column(path, dome(R, 0.10, 0.35), 3, 0.0, 0.05, 0.55)
    for z, a, out, up, r in spec["arms"]:
        a += rng.uniform(-0.15, 0.15)
        d = Vector((math.cos(a), math.sin(a), 0))
        root = stem((z + 0.3) / (H + 0.3)) + d * R * 0.55
        # Sale casi derecho, dobla en un codo y sube con una vuelta suave.
        bend, drift = rng.uniform(0.30, 0.40), Vector((rng.uniform(-0.12, 0.12), rng.uniform(-0.12, 0.12), 0))
        run = out - bend
        lengths = (run, bend * math.pi / 2, up)
        total = sum(lengths)

        def arm(t, root=root, d=d, bend=bend, run=run, lengths=lengths, total=total, drift=drift, up=up):
            s = t * total
            if s < lengths[0]:
                return root + d * s + Vector((0, 0, 0.10 * s))
            base = root + d * run + Vector((0, 0, 0.10 * run))
            s -= lengths[0]
            if s < lengths[1]:
                k = s / bend
                return base + d * (bend * math.sin(k)) + Vector((0, 0, bend * (1 - math.cos(k))))
            s -= lengths[1]
            return base + d * (bend - 0.05 * s) + drift * (s / up) ** 2 + Vector((0, 0, bend + s))
        column(spaced(arm, (26, 10, 5)[level], r * 1.25 / total), dome(r, 0.30, 0.16), 2, rng.random(), 0.09, 0.8)
    return b


def shrub(spec, level):
    """Mata seca: varas finas y quebradas desde el pie, abiertas, con ramitas ralas en las puntas."""
    rng = random.Random(spec["seed"])
    b, H, n = Builder(), spec["height"], spec["stems"]
    center = lambda p: Vector((0, 0, p.z - 0.25))
    for i in range(n):
        a = i * 2.39996 + rng.uniform(-0.45, 0.45)
        tilt = 0.08 + 0.86 * math.sqrt((i + 0.5) / n)
        long = H * rng.uniform(0.62, 0.98) * (1.02 - 0.10 * tilt)
        d = Vector((math.cos(a) * math.sin(tilt), math.sin(a) * math.sin(tilt), math.cos(tilt)))
        base, phase = Vector((math.cos(a) * 0.045, math.sin(a) * 0.045, -0.05)), rng.random()
        kinks = [Vector((rng.gauss(0, 0.035), rng.gauss(0, 0.035), rng.gauss(0.012, 0.02))) * H for _ in range(5)]
        lift = rng.uniform(0.05, 0.30)

        def stem(t, base=base, d=d, long=long, kinks=kinks, lift=lift):
            x = max(0.0, min(3.999, t * 4))
            k = kinks[int(x)].lerp(kinks[int(x) + 1], x - int(x)) * min(1, t * 3)
            return base + d * (long * t) + k + Vector((0, 0, lift * long * t * t))
        if level < 2:
            segs = 5 - 3 * level
            b.tube([stem(0.95 * k / segs) for k in range(segs + 1)], [(0.0105 if level == 0 else 0.013) * (1 - 0.72 * k / segs) for k in range(segs + 1)], 3, 0, v_scale=2, cap=False,
                   color=lambda p, t, phase=phase: (0.45 * t, phase, 0.42 + 0.42 * t))
        for k in range(6):
            t = 0.20 + 0.72 * (k + rng.random() * 0.7) / 6
            side = Matrix.Rotation(k * 2.4 + rng.uniform(-0.5, 0.5), 3, d) @ d.orthogonal().normalized()
            nd = (d * rng.uniform(0.55, 1.1) + side * rng.uniform(0.5, 0.95) + Vector((0, 0, 0.12))).normalized()
            size, tile, roll = H * rng.uniform(0.36, 0.54) * (1.12 - 0.3 * t), rng.randrange(2), rng.uniform(-1, 1)
            if (level == 1 and k % 3 == 0) or (level == 2 and k % 2 != i % 2):
                continue
            grow, tilt_up = (1.0, 1.25, 1.45)[level], Vector((roll, -roll * 0.6, 0.8))
            card(b, flat(stem(t), nd, size * grow, 0.06), size * grow * 0.80, tilt_up, 2 if level == 0 else 1, 2, SPRAY + tile,
                 lambda s, t=t: 0.8 * (0.3 * t + 0.7 * s), phase, lambda s, t=t: 0.46 + 0.34 * t + 0.20 * s, center)
            if level == 0:
                card(b, flat(stem(t), nd, size * 0.9, 0.04), size * 0.72, tilt_up.cross(nd), 1, 2, SPRAY + 1 - tile,
                     lambda s, t=t: 0.8 * (0.3 * t + 0.7 * s), phase, lambda s, t=t: 0.46 + 0.34 * t + 0.20 * s, center)
    return b


# --- Impostor ----------------------------------------------------------------------------------------------------

# Luz que queda en el corazon de la copa, y tono de la rama mas oscura y la mas clara (`LEAF_INNER`, `LEAF_BRANCH`).
INNER, BRANCH_TONE = 0.64, (0.78, 1.22)


def limbs_of(obj):
    """Cada rama de un arbol ajeno es un tubo suelto: su eje, del lado grueso al fino, y su radio a lo largo."""
    n = len(obj.data.vertices)
    co = np.array([v.co for v in obj.data.vertices])
    near, far = [[] for _ in range(n)], []
    for e in obj.data.edges:
        a, b = e.vertices
        far.append(float(np.linalg.norm(co[a] - co[b])))
        near[a].append((b, far[-1]))
        near[b].append((a, far[-1]))

    def spread(start, thick=0.0):
        """Anillos de `thick` metros por encima de la corteza desde el arranque. Contando aristas salen torcidos: de un lado la malla es mas fina."""
        away, heap, order = {start: 0.0}, [(0.0, start)], []
        while heap:
            d, i = heapq.heappop(heap)
            if d > away[i]:
                continue
            order.append(i)
            for k, step in near[i]:
                if d + step < away.get(k, math.inf):
                    away[k] = d + step
                    heapq.heappush(heap, (d + step, k))
        thick = thick or max(0.04, away[order[-1]] / 48)
        rings = [[] for _ in range(int(away[order[-1]] / thick) + 1)]
        for i in order:
            rings[int(away[i] / thick)].append(i)
        return rings

    def split(ring):
        """Donde la rama se abre, el anillo son dos: cada uno sigue por su lado."""
        left, parts = set(ring), []
        while left:
            part, edge = [], [left.pop()]
            while edge:
                i = edge.pop()
                part.append(i)
                for k, _ in near[i]:
                    if k in left:
                        left.remove(k)
                        edge.append(k)
            parts.append(part)
        return parts
    done, limbs = np.zeros(n, bool), []
    for i in range(n):
        if done[i]:
            continue
        rings = spread(i)
        for ring in rings:
            done[ring] = True
        rings = spread(rings[-1][-1])
        # El arranque es la punta gruesa.
        size = [float(np.linalg.norm(co[r] - co[r].mean(0), axis=1).mean()) for r in rings]
        if sum(size[: len(size) // 4 + 1]) < sum(size[-(len(size) // 4 + 1):]):
            rings = spread(rings[-1][-1])
        of, open_ = {}, []
        for ring in rings:
            heirs, fresh = set(), {}
            for part in sorted((q for q in split(ring) if len(q) > 2), key=len, reverse=True):
                before = next((of[k] for v in part for k, _ in near[v] if k in of), None)
                c = co[part].mean(0)
                r = float(np.linalg.norm(co[part] - c, axis=1).mean())
                if before is None or before in heirs:
                    limb = ([open_[before][0][-1], c], [r, r]) if before is not None else ([c], [r])
                    open_.append(limb)
                    at = len(open_) - 1
                else:
                    at = before
                    open_[at][0].append(c)
                    open_[at][1].append(r)
                heirs.add(at)
                fresh.update((v, at) for v in part)
            of.update(fresh)
        for path, radii in open_:
            if len(path) > 2:
                length = sum(float(np.linalg.norm(b - a)) for a, b in zip(path, path[1:]))
                # Un anillo suelto mal medido no infla la rama.
                radii = [float(np.median(radii[max(0, k - 2): k + 3])) for k in range(len(radii))]
                limbs.append((length * float(np.mean(radii)), path, radii))
    return [(path, radii) for _, path, radii in sorted(limbs, key=lambda one: -one[0])]


def tubes(limbs, level, top):
    """Los niveles lejanos de un arbol ajeno: las ramas que se notan, como tubos de pocas caras."""
    b = Builder()
    for i, (path, radii) in enumerate(limbs[: (64, 24)[level - 1]]):
        big = i < 4
        if path[0][2] < 0.7 and i < 2:
            # La medida arranca en un punto del borde, como una punta: el pie va parejo y entra en la tierra.
            path, radii = [np.array((path[3][0], path[3][1], -0.5)), *path[3:]], [float(np.median(radii[2:8])) * 0.95] + radii[3:]
        segs, sides = ((9, 6) if big else (4, 3)) if level == 1 else ((5, 4) if big else (2, 3))
        idx = [round(k * (len(path) - 1) / segs) for k in range(segs + 1)]
        # De lejos lo fino se pierde entre pixeles: se engorda lo justo.
        b.tube([Vector(path[k]) for k in idx], [max(radii[k], (0.012, 0.022)[level - 1] * (1 - 0.6 * k / len(path))) for k in idx], sides, 0, v_scale=0.6, u_repeat=2 if big else 1, cap=False,
               color=lambda p, t: (min(1, 0.6 * max(0, p.z) / top * (0.35 + 0.65 * min(1, math.hypot(p.x, p.y) / 1.5))), (i * 0.37) % 1, 0.7 + 0.3 * min(1, math.hypot(p.x, p.y) / 1.2)))
    return b.build(f"LOD{level}", ["bark_dead"])


def found(spec, name):
    """Un arbol seco escaneado de afuera: se queda con su forma, y toma la corteza, el viento y los niveles de los de aca."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, "..", "objaverse", f"{spec['source']}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    whole = next(o for o in new if o.type == "MESH" and o.parent and spec["node"] in (o.name, o.parent.name))
    world = whole.matrix_world.copy()
    whole.parent = None
    whole.data.transform(world)
    whole.matrix_world = Matrix.Identity(4)
    # Lo importado gira por cuaternion, y las ocho vistas de `impostor` giran por angulos: sin esto salian las ocho iguales.
    whole.rotation_mode = "XYZ"
    for o in new:
        if o != whole:
            bpy.data.objects.remove(o)
    weld(whole)
    co = np.array([v.co for v in whole.data.vertices])
    # Parado donde las raices se juntan en tronco, con el eje del tronco en el origen; lo que queda mas hondo no se ve nunca.
    ring = co[np.abs(co[:, 2] - spec["floor"] - 0.5) < 0.08]
    near = ring[np.hypot(*(ring[:, :2] - np.array(spec["axis"])).T) < 0.6]
    at = (near[:, :2].max(0) + near[:, :2].min(0)) / 2
    k = spec["scale"]
    whole.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation((-at[0], -at[1], -spec["floor"])))
    bm = bmesh.new()
    bm.from_mesh(whole.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.55], context="VERTS")
    bm.to_mesh(whole.data)
    bm.free()
    # El tronco del original se va medio metro para un costado a la altura del hacha, y el choque es un cilindro derecho: se le saca
    # esa vuelta a los primeros dos metros y lo de arriba se corre entero.
    co = np.array([v.co for v in whole.data.vertices])
    high = co[:, 2].copy()
    table = np.array(spec["bend"])
    for k in (0, 1):
        co[:, k] -= np.interp(high, table[:, 0], table[:, k + 1])
    # Donde iba inclinado, el corte a nivel es un ovalo: derecho, queda un bulto. Se lo aprieta en esa direccion, y cada vez menos hacia las ramas.
    mid = (table[1:, 0] + table[:-1, 0]) / 2
    lean = np.stack([np.interp(high, mid, np.diff(table[:, k]) / np.diff(table[:, 0]), left=0, right=0) for k in (1, 2)], 1)
    steep = np.linalg.norm(lean, axis=1)
    way = lean / np.maximum(steep, 1e-6)[:, None]
    near = np.clip((0.75 - np.hypot(co[:, 0], co[:, 1])) / 0.4, 0, 1)
    tight = (1 - 1 / np.sqrt(1 + steep ** 2)) * near * near * (3 - 2 * near)
    co[:, :2] -= way * (np.sum(co[:, :2] * way, axis=1) * tight)[:, None]
    whole.data.vertices.foreach_set("co", co.astype(np.float32).ravel())
    whole.data.update()
    while len(whole.data.uv_layers) > 1:
        whole.data.uv_layers.remove(whole.data.uv_layers[1])
    whole.data.materials.clear()
    whole.data.materials.append(material(spec["bark"]))
    lods, limbs = [], limbs_of(whole)
    for level, limit in enumerate(spec["limits"]):
        o = whole.copy()
        o.data = whole.data.copy()
        bpy.context.scene.collection.objects.link(o)
        decimate(o, limit)
        o.name = o.data.name = f"LOD{level}"
        o.data.shade_smooth()
        z = np.array([v.co for v in o.data.vertices])
        far, high = np.hypot(z[:, 0], z[:, 1]), np.maximum(z[:, 2], 0)
        top = high.max()
        # Como en `dead`: la raiz no se mueve, las puntas algo; y hacia el corazon, menos cielo.
        sway = np.minimum(1, 0.6 * (high / top) * (0.35 + 0.65 * np.minimum(1, far / 1.5)))
        color = np.stack([sway, np.modf(np.arctan2(z[:, 1], z[:, 0]) / math.tau * 3 + 1)[0], 0.7 + 0.3 * np.minimum(1, far / 1.2), np.ones(len(z))], 1)
        for old in list(o.data.color_attributes):
            o.data.color_attributes.remove(old)
        layer = o.data.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", color.astype(np.float32).ravel())
        o.data.color_attributes.active_color = layer
        o.data.update()
        lods.append(o)
    bpy.data.objects.remove(whole)
    return lods + [tubes(limbs, level, top) for level in (1, 2)]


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
        # Lo mismo que hace `trees.blood` de cerca: si cambia uno, cambia el otro.
        dark, tone, both = N("ShaderNodeMath"), N("ShaderNodeMapRange"), N("ShaderNodeMath")
        dark.operation, both.operation = "MULTIPLY_ADD", "MULTIPLY"
        dark.inputs[1].default_value, dark.inputs[2].default_value = 1 - INNER, INNER
        tone.inputs["To Min"].default_value, tone.inputs["To Max"].default_value = BRANCH_TONE if cutout else (1, 1)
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
            obj.data.materials[slot] = impostor_material(f"imp{normal}{slot}", path, m.startswith(("leaves", "needles")), normal)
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
if job == "bark_birch":
    birch_bark()
elif job == "cactus_skin":
    cactus_skin()
elif job in BROADLEAF:
    leaf_foliage(job, BROADLEAF[job])
elif job in SCANS:
    scan_foliage(job, SCANS[job])
elif job in FOLIAGE:
    draw_foliage(job, FOLIAGE[job])
else:
    spec = SPECIES[job]
    reset()
    if spec["kind"] == "found":
        lods = found(spec, job)
        mats = [spec["bark"]]
    else:
        make = dict(conifer=conifer, dead=dead, bush=bush, broad=broad, umbrella=umbrella, cactus=cactus, shrub=shrub)[spec["kind"]]
        mats = [spec.get("bark", "bark")] + ([spec["foliage"]] if spec["foliage"] else [])
        lods = []
        for level in range(3):
            builder = make(spec, level)
            builder.face_outwards(1)
            lods.append(builder.build(f"LOD{level}", mats))
    print("TRIS", job, [triangles(o) for o in lods])
    export(os.path.join(OUT, f"{job}.glb"))
    # La imagen de un arbol ajeno sale de su nivel mas lejano, que es lo que se ve justo antes: con todas las ramitas, de lejos es una mata
    # cerrada. Y mas gruesa: desde los 170 m una rama de 5 cm no llega a un pixel.
    seen = lods[2] if spec["kind"] == "found" else lods[0]
    for o in lods:
        if o != seen:
            bpy.data.objects.remove(o)
    if spec["kind"] == "found":
        co, out = (np.empty(len(seen.data.vertices) * 3, np.float32) for _ in range(2))
        seen.data.vertices.foreach_get("co", co)
        seen.data.vertices.foreach_get("normal", out)
        seen.data.vertices.foreach_set("co", co + out * spec["plump"])
        seen.data.update()
    impostor(job, seen, mats)
