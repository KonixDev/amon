"""Naufragio: un pesquero de altura de 30 m encallado en la playa y partido en dos. La proa quedó en seco y se sube por un contenedor
caído; la bodega se entra por la rotura; al puente se llega saltando de una mitad a la otra.

    blender -b --factory-startup -P shipwreck.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, NEAR, UV, Site, lerp
from parts_rock import buoy, coil, fbm, stone, surf
from parts_wreck import (IRON, PAINT, PLANKS, RUST, STEEL, TIMBER, cable, cells, chain, clamp, cloth, coast, container, crate, fish_box, net,
    pad, railing, rope, sacks, settle, smooth, treads)

CLEAN = "concrete_worn"   # la pintura que aguantó: más pareja que `metal_painted`
OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("shipwreck", seed=29)
R = s.rng
coast(s)

# El barco se escribe derecho: proa hacia -z, estribor hacia +x, quilla en y = 0, cubierta principal en 4,4.
DECK, FLOOR, FORE, RAIL = 4.4, 0.75, 6.55, 5.35
BREAK = (-2.0, 1.0)
RED, BLUE, CREAM = (0.62, 0.27, 0.20), (0.30, 0.55, 0.78), (0.95, 0.92, 0.82)
GRIME, HOLD = (0.62, 0.54, 0.48), (0.50, 0.43, 0.38)
AT, TURN = (0.5, 6.0), -0.616


def frame(part):
    """El marco de cada mitad: la proa, apenas volcada a babor; la popa, más caída, hundida de atrás y torcida."""
    if part == "bow":
        s.push(AT[0], -0.62, AT[1], TURN, math.radians(1.6), math.radians(8))
    else:
        s.push(AT[0], -0.78, AT[1], TURN)
        s.push(0.55, 0, 0.6, -0.13, math.radians(3.6), math.radians(11.5))


def leave(part):
    s.pop()
    if part != "bow":
        s.pop()


def top(z):
    """Borde de arriba del casco: regala en el medio, y el castillo de proa, que sube hacia la roda."""
    k = smooth((-9.9 - z) / 0.9)
    return RAIL + k * (1.75 + 0.75 * clamp((-10.8 - z) / 4.6) ** 1.6) + 0.25 * clamp((z - 9) / 6) ** 1.5


def stem(y):
    return -13.3 - 2.2 * clamp(y / 6.5, 0, 1.4) ** 1.4


def stern(y):
    return 14.6 - 2.6 * clamp(1 - y / 2.8) ** 1.2


def half(z, y):
    """Media manga del casco a esa altura."""
    q = max(0.0, 1 - y / 1.1)
    w = 3.0 + 0.7 * math.sqrt(max(0.0, 1 - q * q))
    w *= math.sin(math.pi / 2 * clamp((z - stem(y)) / (7.8 - 0.35 * y))) ** 0.8
    fine = 0.60 * smooth((y - 0.8) / 2.6)
    return w * lerp(fine, 1.0, math.sin(math.pi / 2 * clamp((stern(y) - z) / 4.6)) ** 0.7)


def tear(part, y, side):
    """Por dónde se rasgó la chapa: dos bordes que no encajan del todo."""
    jag = 0.42 * noise.noise((y * 1.3, side * 7.1, 0.3)) + 0.22 * noise.noise((y * 3.1, side * 3.3, 4.0))
    return BREAK[0] + jag + 0.10 * (y - 2) if part == "bow" else BREAK[1] + jag * 0.9 - 0.13 * (y - 2)


def skin(part, u, v, side, inset=0.0):
    """Punto del casco: `u` de proa a popa, `v` = altura a la mitad del barco (0 a RAIL); arriba se estira con la regala."""
    a, b = (-15.4, BREAK[0]) if part == "bow" else (BREAK[1], 14.6)
    z = lerp(a, b, u)
    y = v if v <= DECK else DECK + (v - DECK) * (top(z) - DECK) / (RAIL - DECK)
    if part == "bow":
        z = lerp(stem(y), BREAK[0], u) + (tear(part, y, side) - BREAK[0]) * clamp((u - 0.9) / 0.1)
    else:
        z = lerp(BREAK[1], stern(y), u) + (tear(part, y, side) - BREAK[1]) * clamp((0.1 - u) / 0.1)
    return Vector((side * max(0.0, half(z, y) - inset), y, z))


# Chapas que faltan: lado, desde y hasta en z, desde y hasta en altura.
GONE = {"bow": ((1, -7.7, -6.3, 1.4, 3.1), (1, -4.0, -3.3, 2.6, 3.7), (-1, -6.7, -5.1, 4.4, 5.35), (1, -12.2, -11.6, 5.2, 5.9)),
        "stern": ((1, 4.2, 5.6, 1.6, 2.9), (-1, 2.6, 3.9, 4.4, 5.35), (1, 8.0, 8.7, 2.9, 3.6))}


def whole(part, side):
    def keep(u, v):
        p = skin(part, u, v, side)
        return not any(e == side and z0 < p.z < z1 and y0 < v < y1 for e, z0, z1, y0, y1 in GONE[part])
    return keep


def paint(base):
    """Pintura vieja: manchas anchas y chorreaduras de óxido que bajan."""
    def tone(u, v, p):
        n = 0.92 + 0.34 * fbm((p.x * 0.5, p.y * 0.5, p.z * 0.5), 3)
        run = clamp(1.6 * noise.noise((p.x * 2.1, p.y * 0.35, p.z * 2.1)) - 0.12)
        return [lerp(c, r, run * 0.8) * n for c, r in zip(base, (0.62, 0.36, 0.22))]
    return tone


def hull(part):
    n = 26 if part == "bow" else 24
    us = [i / n for i in range(n + 1)]
    far = [i / 7 for i in range(8)]
    bands = (([-0.9, 0, 0.35, 0.8, 1.35, 1.9], RED), ([1.9, 2.06], CREAM), ([2.06, 2.6, 3.2, 3.8, DECK], BLUE), ([DECK, 4.85, RAIL], CREAM))
    for side in (-1, 1):
        keep = whole(part, side)
        # Chapa por chapa: la que aguantó, la que se pela y la que ya no tiene pintura.
        def state(u, v, e=side):
            n0 = noise.noise((math.floor(u * n / 4) * 1.7 + 9.1 * e, math.floor(v / 1.3) * 2.3, 2.0 if part == "bow" else 8.0))
            return RUST if n0 > 0.40 else PAINT if n0 > 0.10 else CLEAN
        for vs, color in bands:
            uv = lambda u, v, p: (p.z * UV, p.y * UV)
            for mat, tone in ((CLEAN, color), (PAINT, [min(1.0, c * 1.25) for c in color]), (RUST, (0.90, 0.78, 0.70))):
                surf(s, lambda u, v: skin(part, u, v, side), us, vs, mat, paint(tone), (0,), uv, keep=lambda u, v: keep(u, v) and state(u, v) == mat, flip=side > 0)
            surf(s, lambda u, v: skin(part, u, v, side), far, [vs[0], vs[-1]], CLEAN, paint([c * 0.85 for c in color]), (1,), uv, flip=side > 0)
        inner = [FLOOR, 1.35, 1.9, 2.6, 3.2, 3.8, DECK, 4.85, RAIL]
        for lod, grid, rows in ((0, us, inner), (1, far, [FLOOR, DECK, RAIL])):
            surf(s, lambda u, v: skin(part, u, v, side, 0.07), grid, rows, RUST, paint(HOLD), (lod,), lambda u, v, p: (p.z * UV, p.y * UV), keep=keep if lod == 0 else None, flip=side < 0)
        # El canto de la rotura y la tapa de la regala.
        end = 1.0 if part == "bow" else 0.0
        rows = [FLOOR - 0.6 + 0.35 * i for i in range(16)]
        rows = [v for v in rows if v < RAIL] + [RAIL]
        for a, b in zip(rows, rows[1:]):
            q = [skin(part, end, a, side), skin(part, end, b, side), skin(part, end, b, side, 0.07), skin(part, end, a, side, 0.07)]
            s.poly(q, (0, 0, 1 if part == "bow" else -1), [(p.x * UV, p.y * UV) for p in q], RUST, (1, 0.85, 0.7), NEAR)
            if R.random() < 0.28:
                # Una lengua de chapa doblada.
                m = (q[0] + q[1]) / 2 + Vector((side * R.uniform(-0.25, 0.3), R.uniform(-0.2, 0.1), (0.5 if part == "bow" else -0.5) * R.uniform(0.3, 1.2)))
                for way in (1, -1):
                    s.poly([q[0], q[1], m], (side * way, 0, 0.1), [(0, 0), (0.17, 0), (0.1, 0.2)], RUST, (0.9, 0.72, 0.6), NEAR)
        for lod, grid in ((0, us), (1, far)):
            for a, b in zip(grid, grid[1:]):
                if keep((a + b) / 2, 5.0):
                    s.beam(skin(part, a, RAIL, side, 0.04), skin(part, b, RAIL, side, 0.04), 0.17, 0.06, PAINT, (0.60, 0.45, 0.36), (lod,))
                if lod == 0:
                    s.beam(skin(part, a, DECK, side, -0.03), skin(part, b, DECK, side, -0.03), 0.07, 0.13, PAINT, (0.45, 0.36, 0.32), NEAR)
        # Cuadernas y palmejares, a la vista desde la bodega.
        z = -12.4 if part == "bow" else 1.7
        while z < (BREAK[0] - 0.5 if part == "bow" else 9):
            line = [Vector((side * (half(z, y) - 0.15), y, z)) for y in (FLOOR, 1.3, 2.4, 3.4, DECK - 0.1)]
            for a, b in zip(line, line[1:]):
                s.beam(a, b, 0.05, 0.17, RUST, (0.60, 0.50, 0.44), NEAR)
            z += 1.05
        a, b = (0.32, 0.97) if part == "bow" else (0.05, 0.56)
        for y in (2.2, 3.5):
            for i in range(6):
                s.beam(skin(part, lerp(a, b, i / 6), y, side, 0.24), skin(part, lerp(a, b, (i + 1) / 6), y, side, 0.24), 0.12, 0.05, RUST, (0.55, 0.46, 0.40), NEAR)


def slab(part, y, xs, z0, z1, mat, tint, keep=None, under=HOLD, thick=0.14, reach=0.05, ragged=True, step=0.8):
    """Cubierta de borda a borda, de `z0` a `z1`; `xs` va de -1 a 1 y se estira con la manga. La punta del lado de la rotura sale rasgada."""
    end = 1 if part == "bow" else 0
    n = max(1, round((z1 - z0) / step))

    def fn(x, t, drop=0.0):
        z = lerp(z0, z1, t)
        if ragged and t == end:
            z += 0.55 * noise.noise((x * 2.3, 1.7, y + (0 if part == "bow" else 5)))
        return Vector((x * (half(z, y) - reach) if abs(x) >= 0.5 else x / 0.5 * min(1.75, half(z, y) - reach), y - drop, z))
    for lod, ts, xx in ((0, [i / n for i in range(n + 1)], xs), (1, [0, 0.5, 1], [xs[0], -0.5, 0.5, xs[-1]] if keep else [xs[0], xs[-1]])):
        ok = (lambda x, t: keep(fn(x, t).x, fn(x, t).z)) if keep else None
        uv = lambda x, t, p: (p.x * UV, p.z * UV)
        surf(s, fn, xx, ts, mat, paint(tint), (lod,), uv, keep=ok, flip=True)
        surf(s, lambda x, t: fn(x, t, thick), xx, ts, RUST, under, (lod,), uv, keep=ok)
    for a, b in zip(xs, xs[1:]):
        if keep and not keep(fn((a + b) / 2, abs(end - 0.02)).x, fn((a + b) / 2, abs(end - 0.02)).z):
            continue
        q = [fn(a, end), fn(b, end), fn(b, end, thick), fn(a, end, thick)]
        s.poly(q, (0, 0, 1 if end else -1), [(p.x * UV, p.y * UV) for p in q], RUST, (1, 0.8, 0.66), NEAR)


def side_boxes(rows, part=None):
    """Choque del casco: tramos (z0, z1, y0, y1, lado) que siguen la manga, en dos o tres alturas por la escora."""
    for z0, z1, y0, y1, side in rows:
        holes = [h for h in GONE[part] if h[0] == side and h[2] > z0 and h[1] < z1 and h[4] > y0 and h[3] < y1] if part else []
        z_cuts = sorted({z0, z1, *(min(max(z, z0), z1) for _, hz0, hz1, _, _ in holes for z in (hz0, hz1))})
        for sz0, sz1 in zip(z_cuts, z_cuts[1:]):
            if sz1 - sz0 <= 0.05:
                continue
            zm = (sz0 + sz1) / 2
            spans = [(y0, y1)]
            for _, hz0, hz1, hy0, hy1 in holes:
                if hz0 - 1e-6 < zm < hz1 + 1e-6:
                    spans = [t for a0, a1 in spans for t in ((a0, min(a1, hy0)), (max(a0, hy1), a1)) if t[1] - t[0] > 0.05]
            for sy0, sy1 in spans:
                for lo, hi in ((sy0, (sy0 + sy1) / 2), ((sy0 + sy1) / 2, sy1)) if sy1 - sy0 > 1.6 else ((sy0, sy1),):
                    m = (lo + hi) / 2
                    za, zb = max(sz0, stem(m) + 0.05), min(sz1, stern(m) - 0.05)
                    if zb - za <= 0.05:
                        continue
                    a, b = Vector((side * (half(za, m) - 0.06), m, za)), Vector((side * (half(zb, m) - 0.06), m, zb))
                    c = (a + b) / 2
                    s.solid(c, (0.24, hi - lo, math.hypot(b.x - a.x, zb - za) + 0.06), math.atan2(b.x - a.x, zb - za))


def bulkhead(part, z, y0, y1, mat, tint, way, door=None, step=0.7):
    """Mamparo de borda a borda en `z`, visto del lado `way`; `door` = (x0, x1, alto)."""
    rows = sorted({y0, y1, *[y0 + (y1 - y0) * i / 5 for i in range(6)], *([y0 + door[2]] if door else [])})
    for lo, hi in zip(rows, rows[1:]):
        for a, b in (((-1, door[0]), (door[1], 1)) if door and hi <= y0 + door[2] + 1e-6 else ((-1, 1),)):
            edge = lambda e, y: e * (half(z, y) - 0.08) if abs(e) == 1 else e
            n = max(1, math.ceil((edge(b, hi) - edge(a, hi)) / step))
            for lod in BOTH:
                k = n if lod == 0 else 1
                for i in range(k):
                    q = [Vector((lerp(edge(a, y), edge(b, y), (i + j) / k), y, z)) for j, y in ((0, lo), (1, lo), (1, hi), (0, hi))]
                    s.poly(q, (0, 0, way), [(p.x * UV, p.y * UV) for p in q], mat, tint, (lod,))


def porthole(part, z, y, side, r=0.17):
    p = Vector((side * half(z, y), y, z))
    q = Vector((side * half(z + 0.1, y), y, z + 0.1))
    up = Vector((side * half(z, y + 0.1), y + 0.1, z))
    n = (q - p).cross(up - p).normalized()
    n = -n if n.x * side < 0 else n
    s.tube(p - n * 0.02, p + n * 0.035, r + 0.045, sides=14, mat=PAINT, tint=(0.75, 0.70, 0.60), lods=NEAR)
    s.tube(p + n * 0.03, p + n * 0.042, r, sides=14, mat=TIMBER, tint=(0.25, 0.30, 0.32), lods=NEAR)


# --- Mitad de proa: casco, bodega y castillo --------------------------------------------------------------------------------------
s.chunk("c00")
frame("bow")
hull("bow")
for z in (-13.3, -12.2, -11.1):
    for side in (-1, 1):
        porthole("bow", z, 5.55, side)
# Ancla en su escobén, cadena y nombre borrado.
for side in (-1, 1):
    p = Vector((side * half(-13.6, 4.9), 4.9, -13.6))
    s.tube(p - Vector((side * 0.2, 0, 0)), p + Vector((side * 0.09, -0.04, -0.03)), 0.23, sides=14, mat=RUST, tint=(0.6, 0.5, 0.42), lods=NEAR)
# Fondo de la bodega, con la chapa rota que asoma hacia la otra mitad.
slab("bow", FLOOR, [-1, -0.8, -0.5, -0.2, 0.2, 0.5, 0.8, 1], -11.0, BREAK[0] + 0.3, RUST, (0.70, 0.60, 0.52), thick=0.5)
leave("bow")

s.chunk("c01")
frame("bow")
X = [-1, -0.85, -0.7, -0.5, -0.25, 0, 0.25, 0.5, 0.7, 0.85, 1]
HATCH = (-9.3, -3.2)
open_hatch = lambda x, z: not (abs(x) < 1.7 and HATCH[0] < z < HATCH[1])
slab("bow", DECK, X, -10.6, BREAK[0], PAINT, (0.62, 0.52, 0.45), open_hatch, step=0.61)
slab("bow", FORE, X, -14.9, -10.5, PLANKS, (0.86, 0.80, 0.72), under=(0.7, 0.66, 0.6), ragged=False)
z = -10.2
while z < BREAK[0]:
    for a, b in (((-3.5, -1.7), (1.7, 3.5)) if HATCH[0] < z < HATCH[1] else ((-3.5, 3.5),)):
        s.beam((a, DECK - 0.24, z), (b, DECK - 0.24, z), 0.06, 0.20, RUST, (0.55, 0.46, 0.4), NEAR)
    z += 1.05
# Brazola de la escotilla y las tapas que quedan.
for side in (-1, 1):
    s.box((side * 1.75, DECK + 0.26, (HATCH[0] + HATCH[1]) / 2), (0.10, 0.62, HATCH[1] - HATCH[0] + 0.1), PAINT, (0.80, 0.62, 0.30), BOTH, step=1.2)
    cells(s, (side * 1.75 - 0.09, DECK - 0.1, HATCH[0]), (side * 1.75 + 0.09, DECK + 0.58, HATCH[1]))
for z in HATCH:
    s.box((0, DECK + 0.26, z), (3.6, 0.62, 0.10), PAINT, (0.80, 0.62, 0.30), BOTH, step=1.2)
    cells(s, (-1.8, DECK - 0.1, z - 0.09), (1.8, DECK + 0.58, z + 0.09), (2, 1, 1))
for i in range(6):
    s.box((R.uniform(-0.05, 0.05), DECK + 0.60, HATCH[0] + 0.22 + i * 0.41), (3.62, 0.07, 0.38), PLANKS, s.tint(0.16, 0.88), BOTH, step=1.3)
cells(s, (-1.8, DECK + 0.46, HATCH[0]), (1.8, DECK + 0.64, HATCH[0] + 2.45), (2, 1, 1))
s.push(0.7, DECK + 0.05, HATCH[0] + 3.3, 0.5, 0.45, 0.1)
s.box((0, 0, 0), (3.3, 0.07, 0.38), PLANKS, s.tint(0.1, 0.8), BOTH, step=1.3)
s.pop()
# Mamparo del castillo, con su puerta.
DOOR = (-1.35, -0.05)
z = -10.5
bulkhead("bow", z, DECK, FORE, CLEAN, CREAM, 1, (*DOOR, 2.02))
bulkhead("bow", z - 0.07, DECK, FORE, PAINT, GRIME, -1, (*DOOR, 2.02))
for x in DOOR:
    s.box((x, DECK + 1.0, z - 0.03), (0.09, 2.05, 0.17), PAINT, (0.60, 0.48, 0.40), NEAR)
s.box((sum(DOOR) / 2, DECK + 2.02, z - 0.03), (1.4, 0.09, 0.17), PAINT, (0.60, 0.48, 0.40), NEAR)
s.push(DOOR[0] - 0.02, DECK + 0.03, z + 0.06, 0.35)
s.box((-0.62, 1.0, 0), (1.2, 1.98, 0.05), PAINT, (0.36, 0.56, 0.74), BOTH, step=0.7)
s.tube((-0.62, 1.45, 0), (-0.62, 1.45, 0.05), 0.17, sides=14, mat=RUST, tint=STEEL, lods=NEAR)
s.solid((-0.62, 1.0, 0), (1.2, 1.98, 0.08))
s.pop()
cells(s, (-3.6, DECK - 0.1, z - 0.12), (DOOR[0], FORE - 0.1, z + 0.05))
cells(s, (DOOR[1], DECK - 0.1, z - 0.12), (3.6, FORE - 0.1, z + 0.05), (2, 1, 1))
# Cubiertas: tiras a lo largo, cada una un poco más alta que la de al lado.
for side in (-1, 1):
    cells(s, (min(side * 1.75, side * 3.65), DECK - 0.2, -10.6), (max(side * 1.75, side * 3.65), DECK, BREAK[0] + 0.05), (2, 1, 1))
cells(s, (-1.75, DECK - 0.2, -14.2), (1.75, DECK, HATCH[0]), (3, 1, 1))
cells(s, (-1.75, DECK - 0.2, HATCH[1]), (1.75, DECK, BREAK[0]), (3, 1, 1))
for z0, z1, w in ((-12.4, -10.45, 3.2), (-13.9, -12.4, 2.2), (-15.1, -13.9, 1.1)):
    cells(s, (-w, FORE - 0.2, z0), (w, FORE, z1), (3 if w > 2 else 1, 1, 1))
cells(s, (-3.0, FLOOR - 0.6, -11.0), (3.2, FLOOR, BREAK[0] + 0.2), (5, 1, 1))
# Casco: abajo hasta la cubierta y arriba la borda, que en babor falta junto al contenedor.
for side in (-1, 1):
    rows = [(-15.2, -13.2), (-13.2, -10.6), (-10.6, -6.7), (-6.7, BREAK[0] - 0.1)]
    side_boxes([(z0, z1, -0.6, DECK, side) for z0, z1 in rows[1:] if (side, z0) != (1, -6.7)], "bow")
    side_boxes([(-15.2, -13.2, 1.6, 7.6, side), (-13.2, -10.6, DECK, 7.2, side), (-10.6, -6.7, DECK, RAIL, side), (-5.1 if side < 0 else -6.7, BREAK[0] - 0.1, DECK, RAIL, side)], "bow")
side_boxes([(-6.7, BREAK[0] - 0.1, -0.6, DECK, 1)], "bow")
cells(s, (-3.2, FLOOR, -11.05), (3.2, DECK - 0.1, -10.9), (2, 1, 1))
bulkhead("bow", -10.9, FLOOR, DECK, RUST, HOLD, 1)
leave("bow")

# --- Sobre la cubierta de proa: escalera al castillo, molinete, palo y pluma ---------------------------------------------------------
s.chunk("c02")
frame("bow")
treads(s, (2.55, DECK, -7.9), (2.55, FORE, -10.45), 0.85, 0.37, RUST, (0.62, 0.52, 0.45), rail=-1, sides=RUST)
s.box((0.0, FORE + 0.16, -12.6), (1.5, 0.32, 0.7), RUST, (0.6, 0.5, 0.42), BOTH)
s.tube((-0.8, FORE + 0.52, -12.6), (0.8, FORE + 0.52, -12.6), 0.24, sides=16, mat=PAINT, tint=(0.35, 0.50, 0.42))
for x in (-0.86, -0.3, 0.3, 0.86):
    s.tube((x - 0.05, FORE + 0.52, -12.6), (x + 0.05, FORE + 0.52, -12.6), 0.36, sides=16, mat=RUST, tint=(0.6, 0.5, 0.42), lods=NEAR)
s.solid((0, FORE + 0.42, -12.6), (1.9, 0.9, 0.75))
for x, z in ((-1.3, -11.6), (1.3, -11.6), (-0.55, -14.0), (0.55, -14.0)):
    s.tube((x, FORE, z), (x, FORE + 0.42, z), 0.10, sides=10, mat=RUST, tint=(0.55, 0.46, 0.4), lods=NEAR)
    s.tube((x, FORE + 0.40, z), (x, FORE + 0.46, z), 0.15, sides=10, mat=RUST, tint=(0.55, 0.46, 0.4), lods=NEAR)
chain(s, [(0.5, FORE + 0.70, -12.75), (0.6, FORE + 0.45, -13.3), (0.95, FORE + 0.06, -13.7)], 0.2, 0.02)
coil(s, -1.5, FORE, -12.9, 0.34, 4)
MAST = (0.0, -10.95)
s.tube((MAST[0], FORE - 0.05, MAST[1]), (MAST[0], 12.4, MAST[1]), 0.21, 0.16, sides=14, mat=PAINT, tint=(0.86, 0.66, 0.34), rows=5)
s.tube((MAST[0], 12.2, MAST[1]), (MAST[0], 15.4, MAST[1]), 0.10, 0.06, sides=10, mat=PAINT, tint=(0.86, 0.80, 0.68), rows=2)
s.tube((MAST[0], FORE, MAST[1]), (MAST[0], FORE + 0.5, MAST[1]), 0.32, 0.26, sides=14, mat=RUST, tint=(0.6, 0.5, 0.42), lods=NEAR)
s.beam((-1.5, 12.3, MAST[1]), (1.5, 12.3, MAST[1]), 0.12, 0.14, PAINT, (0.80, 0.62, 0.34))
s.tube((0, 15.4, MAST[1]), (0, 15.6, MAST[1]), 0.10, sides=8, mat=RUST, lods=NEAR)
cells(s, (-0.2, FORE, MAST[1] - 0.2), (0.2, 10.0, MAST[1] + 0.2))
TIP = Vector((1.35, 11.9, -3.4))
HEEL = Vector((0.0, FORE + 0.75, MAST[1] + 0.3))
s.tube(HEEL, TIP, 0.13, 0.08, sides=12, mat=PAINT, tint=(0.86, 0.66, 0.34), rows=4)
s.box(HEEL - Vector((0, 0.06, 0.12)), (0.36, 0.30, 0.30), RUST, (0.6, 0.5, 0.42), NEAR)
cable(s, (0, 12.2, MAST[1] + 0.1), TIP, 0.10, 0.013, 5, lods=BOTH)
for x in (-1.4, 1.4):
    cable(s, (x, 12.3, MAST[1]), (x * 1.85, FORE + 0.5, -10.7), 0, 0.014, lods=BOTH)
    cable(s, (x, 12.3, MAST[1]), (x * 2.5, DECK + 0.9, -8.6), 0, 0.014, lods=BOTH)
cable(s, (0, 15.2, MAST[1]), (0, 8.0, -15.3), 0.15, 0.012, 6, lods=BOTH)
cable(s, (0, 14.6, MAST[1]), (-0.9, 9.4, -7.4), 0.5, 0.012, 8)
s.box(TIP - Vector((0, 0.22, 0)), (0.16, 0.34, 0.22), RUST, (0.6, 0.5, 0.42), NEAR)
leave("bow")
# De la pluma cuelga, a plomo, una lingada con la red de carga.
frame("bow")
hang = s.M @ (TIP - Vector((0, 0.35, 0)))
leave("bow")
low = 5.3
cable(s, hang, (hang.x, low + 1.25, hang.z), 0, 0.014, lods=BOTH)
s.tube((hang.x, low + 1.05, hang.z), (hang.x, low + 1.3, hang.z), 0.06, sides=8, mat=RUST, tint=IRON, lods=NEAR)


def bag(u, v):
    a, r = 2 * math.pi * u, 0.62 * math.sin(math.pi * clamp(v * 0.94 + 0.05)) ** 0.7
    return (hang.x + math.cos(a) * r, low + 1.05 - v * 1.35, hang.z + math.sin(a) * r)


net(s, bag, 9, 6, 0.010, (0.70, 0.62, 0.46))
for i in range(4):
    crate(s, hang.x + (-0.2, 0.22, -0.18, 0.16)[i], low + (-0.18, -0.16, 0.22, 0.26)[i], hang.z + (-0.18, 0.16, 0.18, -0.2)[i], (0.42, 0.38, 0.40), 0.4 * i, True, lod=NEAR if i else BOTH)

# --- Bodega de proa: carga corrida contra la banda de abajo ---------------------------------------------------------------------------
s.chunk("c03")
frame("bow")
for x, y, z, size, yaw, roll in ((-1.6, FLOOR, -9.5, (1.1, 1.0, 1.1), 0.1, 0), (-1.65, FLOOR + 1.0, -9.45, (0.9, 0.8, 0.9), -0.2, 0), (-0.45, FLOOR, -9.8, (1.0, 0.9, 0.9), -0.12, 0),
                                 (-2.3, FLOOR, -8.3, (1.0, 0.8, 1.1), 0.25, 0), (1.35, FLOOR, -9.7, (1.2, 1.1, 1.1), 0.04, 0)):
    crate(s, x, y, z, size, yaw, roll=roll)
sacks(s, -2.0, FLOOR, -5.6, ((3, 0), (2, 1), (1, 2)), math.pi / 2 + 0.1)
for x, z, lying in ((2.5, -8.1, None), (2.45, -7.4, None), (1.2, -5.0, 0.6)):
    s.drum(x, z, FLOOR, lying, tint=R.choice([(0.45, 0.60, 0.72), (0.78, 0.40, 0.28), (0.80, 0.70, 0.40)]))
for i in range(7):
    fish_box(s, 2.55 + R.uniform(-0.1, 0.1), FLOOR + 0.27 * (i % 4), -4.3 - 0.8 * (i // 4), R.uniform(-0.12, 0.12) + 1.57)
s.solid((2.55, FLOOR + 0.55, -4.6), (0.5, 1.1, 1.4))
net(s, lambda u, v: (lerp(1.6, 0.9, u), DECK - 0.1 - 2.4 * v + 0.2 * math.sin(u * 5), -4.0 - 2.2 * u + 0.25 * math.sin(v * 4 + u * 3)), 8, 8, 0.007, (0.36, 0.56, 0.50), gone=0.08)
# Pañol del castillo: estantes, cabos y la caja.
s.box((1.9, DECK + 0.8, -11.7), (0.5, 0.04, 2.0), PLANKS, s.tint(0.1, 0.8), NEAR)
s.box((1.9, DECK + 1.4, -11.7), (0.5, 0.04, 2.0), PLANKS, s.tint(0.1, 0.8), NEAR)
for z in (-12.65, -10.8):
    s.box((1.9, DECK + 0.8, z), (0.46, 1.6, 0.05), PLANKS, s.tint(0.1, 0.7), BOTH, step=9)
for i in range(6):
    s.tube((1.88, DECK + (0.82 if i % 2 else 1.42), -12.4 + 0.28 * i), (1.88, DECK + (0.82 if i % 2 else 1.42) + 0.2, -12.4 + 0.28 * i), 0.085, sides=10, mat=PAINT, tint=s.tint(0.4, 0.75), lods=NEAR)
s.solid((1.9, DECK + 0.8, -11.7), (0.5, 1.6, 2.0))
coil(s, 0.9, DECK, -12.9, 0.3, 5)
settle(s, (-0.7, DECK + 0.05, -12.65), 0.0, 0)
leave("bow")

# --- Mitad de popa: casco, cubierta y bodega honda --------------------------------------------------------------------------------------
s.chunk("c04")
frame("stern")
hull("stern")
for z in (10.2, 11.4):
    for side in (-1, 1):
        porthole("stern", z, 3.55, side)
slab("stern", FLOOR, [-1, -0.8, -0.5, -0.2, 0.2, 0.5, 0.8, 1], BREAK[1] - 0.2, 9.2, RUST, (0.70, 0.60, 0.52), thick=0.5)
slab("stern", DECK, X, BREAK[1], 14.4, PAINT, (0.62, 0.52, 0.45))
z = 1.9
while z < 9:
    s.beam((-3.5, DECK - 0.24, z), (3.5, DECK - 0.24, z), 0.06, 0.20, RUST, (0.55, 0.46, 0.4), NEAR)
    z += 1.05
# Espejo de popa.
rows = [0.8, 1.6, 2.4, 3.2, DECK, RAIL]
for lod in BOTH:
    for a, b in zip(rows, rows[1:]):
        q = [skin("stern", 1, a, -1), skin("stern", 1, a, 1), skin("stern", 1, b, 1), skin("stern", 1, b, -1)]
        for way in (1, -1):
            s.poly([p + Vector((0, 0, 0.0 if way > 0 else -0.06)) for p in q], (0, 0, way), [(p.x * UV, p.y * UV) for p in q], PAINT, (RED if b < 2 else BLUE if b <= DECK else CREAM) if way > 0 else GRIME, (lod,))
s.box((0, -1.4, 6.5), (3.2, 2.4, 10.5), RUST, (0.5, 0.42, 0.36), BOTH, step=3)
bulkhead("stern", 9.0, FLOOR, DECK, RUST, HOLD, -1)
cells(s, (-3.5, FLOOR, 9.0), (3.5, DECK - 0.1, 9.2), (2, 1, 1))
cells(s, (-3.2, FLOOR - 0.6, BREAK[1] - 0.1), (3.2, FLOOR, 9.1), (5, 1, 2))
cells(s, (-3.65, DECK - 0.25, BREAK[1] - 0.05), (3.65, DECK, 5.4), (5, 1, 1))
cells(s, (-3.65, DECK - 0.25, 5.4), (3.65, DECK, 9.6), (5, 1, 1))
cells(s, (-3.3, DECK - 0.25, 9.6), (3.3, DECK, 14.2), (4, 1, 1))
for side in (-1, 1):
    rows = [(BREAK[1] + 0.1, 5.2), (5.2, 10.2), (10.2, 14.4)]
    side_boxes([(z0, z1, -0.6, DECK, side) for z0, z1 in rows[:2]] + [(*rows[2], -0.6, 2.9, side), (*rows[2], 2.9, DECK, side)], "stern")
    side_boxes([(z0 if (side, z0) != (-1, BREAK[1] + 0.1) else 3.9, z1, DECK, RAIL, side) for z0, z1 in rows], "stern")
cells(s, (-1.5, 1.5, 13.8), (1.5, 3.0, 14.3), (1, 1, 1))
cells(s, (-2.2, 3.0, 14.3), (2.2, RAIL, 14.6), (2, 1, 1))
# La caja buena, contra el mamparo de máquinas, detrás de la carga volcada.
settle(s, (1.55, FLOOR + 0.05, 8.3), math.pi, 1)
for x, y, z, size, yaw in ((-0.5, FLOOR, 7.9, (1.0, 0.95, 1.1), 0.1), (-2.2, FLOOR, 7.6, (1.2, 1.0, 1.1), -0.1), (-2.1, FLOOR + 1.0, 7.7, (0.9, 0.8, 0.8), 0.3)):
    crate(s, x, y, z, size, yaw)
for x, z, lying in ((2.6, 5.9, None), (-1.9, 5.0, 0.9)):
    s.drum(x, z, FLOOR, lying, tint=R.choice([(0.45, 0.60, 0.72), (0.78, 0.40, 0.28)]))
s.lantern(0.9, DECK - 1.0, 7.0, reach=11.0)
cable(s, (0.9, DECK - 0.58, 7.0), (0.9, DECK - 0.14, 7.0), 0, 0.008)
leave("stern")

# --- Casillaje: comedor abajo, puente arriba -------------------------------------------------------------------------------------------
s.chunk("c05")
frame("stern")
WHITE, TRIM = (0.98, 0.95, 0.86), (0.36, 0.56, 0.74)
WING = 6.95


def panel(a, b, y0, y1, holes=(), solid=True, parts=2, shut=False, inner=GRIME, color=WHITE, band=None):
    """Pared de chapa de `a` a `b` (x, z), con huecos (desde, abajo, hasta, arriba); lo de afuera queda a la izquierda de a->b."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    n = Vector((-d.z, 0, d.x))
    xs = sorted({0.0, L, *[x for h in holes for x in (h[0], h[2])]})
    ys = sorted({y0, y1, *[y for h in holes for y in (h[1], h[3])], *([band] if band else [])})
    for x0, x1 in zip(xs, xs[1:]):
        for lo, hi in zip(ys, ys[1:]):
            if any(h[0] < (x0 + x1) / 2 < h[2] and h[1] < (lo + hi) / 2 < h[3] for h in holes):
                continue
            tone = TRIM if band and hi <= band else color
            for off, way, t in ((0.04, 1, tone), (-0.04, -1, inner)):
                s.plane(a + d * x0 + n * off + Vector((0, lo, 0)), d * (x1 - x0), (0, hi - lo, 0), CLEAN if way > 0 and not (band and hi <= band) else PAINT, t, BOTH, 0.7, n * way)
    for h in holes:
        for p, q in (((h[0], h[1]), (h[2], h[1])), ((h[0], h[3]), (h[2], h[3])), ((h[0], h[1]), (h[0], h[3])), ((h[2], h[1]), (h[2], h[3]))):
            s.beam(a + d * p[0] + Vector((0, p[1], 0)), a + d * q[0] + Vector((0, q[1], 0)), 0.12, 0.09, PAINT, (0.55, 0.44, 0.36), NEAR)
    if not solid:
        return
    yaw = math.atan2(-d.z, d.x)
    level = abs(d.x) > 0.5
    for x0, x1 in zip(xs, xs[1:]):
        spans = [(y0, y1)]
        for h in holes:
            if h[0] < (x0 + x1) / 2 < h[2]:
                spans = [t for lo, hi in spans for t in ((lo, h[1]), (h[3], hi)) if t[1] - t[0] > 0.06]
        for lo, hi in spans:
            m = max(1, round((x1 - x0) / 1.6)) if level else 1
            k = parts if hi - lo > 1.2 and not level else 1
            for i in range(m):
                for j in range(k):
                    c = a + d * (x0 + (x1 - x0) * (i + 0.5) / m)
                    s.solid((c.x, lo + (hi - lo) * (j + 0.5) / k, c.z), ((x1 - x0) / m, (hi - lo) / k, 0.14), yaw)
    if shut:
        # Las ventanas frenan el cuerpo pero dejan pasar disparos y visión (`open=True`).
        for h in holes:
            if h[3] - h[1] <= 1.5:
                c = a + d * ((h[0] + h[2]) / 2)
                s.solid((c.x, (h[1] + h[3]) / 2, c.z), (h[2] - h[0], h[3] - h[1], 0.14), yaw, open=True)


def pane(a, b, y0, y1, broken=0.4, cols=1):
    s.window(a, b, y0, y1, cols, 1, broken, PAINT)


# Comedor: 5 x 7 m; adelante la puerta y una ventana, y ojos de buey a los lados.
panel((2.5, 5.6), (-2.5, 5.6), DECK, WING - 0.1, ((2.9, DECK + 0.02, 4.1, DECK + 2.05), (4.3, DECK + 1.0, 4.8, DECK + 1.7)), shut=True, band=DECK + 0.9)
panel((-2.5, 5.6), (-2.5, 12.6), DECK, WING - 0.1, ((0.9, DECK + 1.0, 1.6, DECK + 1.6), (2.4, DECK + 1.0, 3.1, DECK + 1.6), (5.0, DECK + 1.0, 5.7, DECK + 1.6)), shut=True, band=DECK + 0.9)
panel((2.5, 12.6), (2.5, 5.6), DECK, WING - 0.1, ((1.3, DECK + 1.0, 2.0, DECK + 1.6), (3.9, DECK + 1.0, 4.6, DECK + 1.6), (5.4, DECK + 1.0, 6.1, DECK + 1.6)), shut=True, band=DECK + 0.9)
panel((-2.5, 12.6), (2.5, 12.6), DECK, WING - 0.1, shut=True, band=DECK + 0.9)
panel((2.45, 9.4), (-2.45, 9.4), DECK, WING - 0.1, color=GRIME)
for x, z0 in ((-2.5, 6.5), (-2.5, 8.0), (-2.5, 10.6), (2.5, 6.5), (2.5, 8.0), (2.5, 10.6)):
    pane((x, z0), (x, z0 + 0.7), DECK + 1.0, DECK + 1.6)
# Adentro: dos cuchetas, mesa atornillada, bancos y la cocina.
for y in (0.35, 1.35):
    s.box((1.95, DECK + y, 8.2), (0.95, 0.08, 1.95), PLANKS, s.tint(0.1, 0.8), NEAR, step=9)
    pad(s, (1.95, DECK + y + 0.10, 8.2), (0.86, 0.13, 1.85), (0.62, 0.70, 0.76))
for z in (7.2, 9.2):
    s.box((1.5, DECK + 0.85, z), (0.06, 1.7, 0.06), PLANKS, s.tint(0.1, 0.7), NEAR)
s.solid((1.95, DECK + 0.78, 8.2), (0.95, 1.56, 2.0))
s.box((-1.75, DECK + 0.74, 7.6), (0.85, 0.05, 1.5), PLANKS, s.tint(0.1, 0.9), NEAR)
s.box((-1.75, DECK + 0.36, 7.6), (0.10, 0.72, 0.9), RUST, s.tint(0.1, 0.8), NEAR)
s.solid((-1.75, DECK + 0.38, 7.6), (0.85, 0.78, 1.5))
s.tube((-1.6, DECK + 0.77, 7.4), (-1.6, DECK + 0.87, 7.4), 0.045, sides=9, mat=PAINT, tint=(0.8, 0.3, 0.24), lods=NEAR)
s.push(0.3, DECK, 9.05)
s.box((0, 0.42, 0), (0.75, 0.84, 0.55), RUST, (0.45, 0.42, 0.42), BOTH, step=9)
s.tube((0.2, 0.84, 0.1), (0.2, 2.45, 0.1), 0.07, sides=9, mat=RUST, lods=NEAR)
s.solid((0, 0.42, 0), (0.75, 0.84, 0.55))
s.pop()

# Cubierta del puente con sus alerones.
s.box((0, WING - 0.06, 7.55), (7.1, 0.12, 4.3), PLANKS, (0.84, 0.78, 0.70), BOTH, step=0.9)
s.box((0, WING - 0.06, 11.2), (5.3, 0.12, 3.0), PAINT, (0.62, 0.52, 0.45), BOTH, step=0.9)
for x0, x1, z0, z1, n in ((-3.55, 3.55, 5.4, 9.7, 5), (-2.65, 2.65, 9.7, 12.7, 3)):
    cells(s, (x0, WING - 0.2, z0), (x1, WING, z1), (n, 1, 1))
for side in (-1, 1):
    for z in (5.55, 9.5):
        s.tube((side * 3.4, DECK, z), (side * 3.4, WING - 0.1, z), 0.05, sides=8, mat=PAINT, tint=WHITE, lods=BOTH)
treads(s, (1.75, DECK, 3.1), (1.75, WING, 5.42), 0.95, 0.37, RUST, (0.62, 0.52, 0.45), rail=2, sides=RUST)
rails = [[(1.2, WING, 5.45), (-3.5, WING, 5.45), (-3.5, WING, 9.65)], [(2.3, WING, 5.45), (3.5, WING, 5.45), (3.5, WING, 9.65), (2.6, WING, 9.65), (2.6, WING, 12.65)]]
for path in rails:
    railing(s, path, 0.95)

s.chunk("c06")
B0, B1, TOP = 6.45, 9.55, 9.3
wide = 2.05
front = [(0.12 + i * 0.80, WING + 1.0, 0.12 + i * 0.80 + 0.68, WING + 1.85) for i in range(5)]
panel((wide, B0), (-wide, B0), WING, TOP, front, solid=False, band=WING + 0.35)
for lo, hi in ((WING, WING + 1.0), (WING + 1.85, TOP)):
    cells(s, (-wide, lo, B0 - 0.07), (wide, hi, B0 + 0.07), (2, 1, 1))
panel((-wide, B0), (-wide, B1), WING, TOP, ((0.25, WING + 1.0, 1.25, WING + 1.85), (1.7, WING + 0.02, 2.75, WING + 2.22)), shut=True, band=WING + 0.35)
panel((wide, B1), (wide, B0), WING, TOP, ((0.5, WING + 1.0, 1.4, WING + 1.85), (1.7, WING + 1.0, 2.8, WING + 1.85)), shut=True, band=WING + 0.35)
panel((-wide, B1), (wide, B1), WING, TOP, band=WING + 0.35)
for h in front:
    pane((wide - h[0], B0), (wide - h[2], B0), h[1], h[3], 0.5)
pane((-wide, B0 + 0.25), (-wide, B0 + 1.25), WING + 1.0, WING + 1.85)
pane((wide, B1 - 0.5), (wide, B1 - 1.4), WING + 1.0, WING + 1.85)
pane((wide, B1 - 1.7), (wide, B1 - 2.8), WING + 1.0, WING + 1.85, 0.6)
s.box((0, TOP + 0.05, (B0 + B1) / 2 - 0.1), (2 * wide + 0.7, 0.10, B1 - B0 + 0.9), PAINT, (0.75, 0.70, 0.62), BOTH, step=0.8)
cells(s, (-wide - 0.35, TOP, B0 - 0.55), (wide + 0.35, TOP + 0.12, B1 + 0.35), (2, 1, 1))
s.push(-wide - 0.06, WING + 0.03, B0 + 2.78, 1.25)
s.box((0.5, 1.0, 0), (1.0, 1.96, 0.05), PAINT, (0.36, 0.56, 0.74), BOTH, step=0.7)
# Sin s.solid: con yaw=1.25 la hoja cruza el vano del puente (deja 0,29 m); requiere re-exportar .glb antes de darle choque.
s.pop()
# Consola, timón, telégrafo de máquinas, mesa de cartas y la caja militar.
s.box((0.1, WING + 0.45, B0 + 0.42), (2.7, 0.9, 0.45), PAINT, (0.52, 0.62, 0.52), BOTH, step=0.6)
s.box((0.1, WING + 0.93, B0 + 0.40), (2.8, 0.05, 0.55), PLANKS, s.tint(0.1, 0.8), NEAR)
s.solid((0.1, WING + 0.45, B0 + 0.42), (2.7, 0.95, 0.5))
for i in range(5):
    x = -0.9 + 0.45 * i
    s.tube((x, WING + 0.95, B0 + 0.4), (x, WING + 1.04, B0 + 0.44), 0.09, sides=12, mat=PAINT if i % 2 else RUST, tint=(0.85, 0.82, 0.74), lods=NEAR)
s.push(0.1, WING + 1.0, B0 + 0.95)
s.tube((0, 0, -0.25), (0, 0, 0.03), 0.05, sides=8, mat=RUST, tint=STEEL, lods=NEAR)
for i in range(16):
    a, b = [2 * math.pi * k / 16 for k in (i, i + 1)]
    s.tube((math.cos(a) * 0.34, math.sin(a) * 0.34, 0), (math.cos(b) * 0.34, math.sin(b) * 0.34, 0), 0.022, sides=6, mat=PLANKS, tint=(0.8, 0.58, 0.40), caps=False, lods=NEAR)
    if i % 2 == 0:
        s.tube((0, 0, 0), (math.cos(a) * 0.46, math.sin(a) * 0.46, 0), 0.016, sides=6, mat=PLANKS, tint=(0.8, 0.58, 0.40), lods=NEAR)
s.pop()
s.box((-1.15, WING + 0.86, B1 - 0.35), (1.5, 0.05, 0.55), PLANKS, s.tint(0.1, 0.9), NEAR)
s.box((-1.15, WING + 0.42, B1 - 0.33), (1.4, 0.82, 0.45), PLANKS, s.tint(0.1, 0.7), BOTH, step=9)
s.solid((-1.15, WING + 0.44, B1 - 0.33), (1.5, 0.88, 0.5))
pad(s, (-1.1, WING + 0.89, B1 - 0.36), (0.8, 0.01, 0.42), (1.0, 0.98, 0.88), 6)
settle(s, (1.25, WING + 0.05, B1 - 0.75), math.pi / 2, 2)
s.lantern(0.35, TOP - 0.55, B0 + 1.3, reach=24.0)
# Techo del puente: palo del radar, reflector y antenas.
s.tube((0.6, TOP + 0.1, B1 - 0.5), (0.6, TOP + 3.2, B1 - 0.5), 0.09, 0.05, sides=10, mat=PAINT, tint=WHITE, rows=2)
s.box((0.6, TOP + 2.0, B1 - 0.75), (0.30, 0.22, 0.40), PAINT, WHITE, NEAR)
s.push(0.6, TOP + 2.2, B1 - 0.75, 0.7)
s.box((0, 0.05, 0), (1.7, 0.16, 0.12), PAINT, (0.85, 0.82, 0.74), BOTH, step=9)
s.pop()
for x, h in ((-1.4, 2.8), (1.7, 2.2)):
    s.tube((x, TOP + 0.1, B1 - 0.2), (x * 1.06, TOP + h, B1 + 0.2), 0.014, 0.006, sides=5, mat=RUST, tint=IRON, lods=NEAR)
s.tube((-1.2, TOP + 0.1, B0 + 0.3), (-1.2, TOP + 0.45, B0 + 0.3), 0.04, sides=8, mat=RUST, lods=NEAR)
s.tube((-1.2, TOP + 0.58, B0 + 0.1), (-1.2, TOP + 0.58, B0 + 0.45), 0.20, 0.13, sides=14, mat=PAINT, tint=(0.8, 0.76, 0.66), lods=BOTH)
# Chimenea con franja.
F = [(0.0, 0.0), (0.9, 0.02), (2.2, 0.10), (2.75, 0.13), (3.5, 0.2)]
for (y0, b0), (y1, b1), color in zip(F, F[1:], (WHITE, WHITE, (0.80, 0.30, 0.22), (0.30, 0.28, 0.28))):
    for lod, n in ((0, 20), (1, 8)):
        surf(s, lambda u, v: (math.cos(2 * math.pi * u) * 0.72, WING + lerp(y0, y1, v), 11.1 + lerp(b0, b1, v) + math.sin(2 * math.pi * u) * 1.05), [i / n for i in range(n + 1)], [0, 1], PAINT, paint(color), (lod,),
             lambda u, v, p: (u * 3, p.y * UV), flip=True)
s.poly([(math.cos(2 * math.pi * i / 12) * 0.72, WING + 3.44, 11.3 + math.sin(2 * math.pi * i / 12) * 1.05) for i in range(12)], (0, 1, 0), [(0, 0)] * 12, RUST, (0.2, 0.2, 0.2), BOTH)
s.tube((0.25, WING + 3.4, 11.0), (0.25, WING + 4.1, 11.1), 0.11, sides=9, mat=RUST, tint=IRON, lods=NEAR)
cells(s, (-0.7, WING, 10.15), (0.7, WING + 3.5, 12.1))
# Los pescantes del bote salvavidas, vacíos: alguien se fue.
for z in (10.2, 12.2):
    prev = Vector((2.35, WING, z))
    for q in ((2.35, WING + 1.3, z), (2.6, WING + 1.8, z), (3.1, WING + 2.0, z), (3.6, WING + 1.9, z)):
        s.tube(prev, q, 0.055, sides=8, mat=PAINT, tint=WHITE, lods=BOTH if z < 11 else NEAR)
        prev = Vector(q)
    s.box(prev - Vector((0, 0.15, 0)), (0.10, 0.22, 0.14), RUST, IRON, NEAR)
leave("stern")
frame("stern")
ends = [s.M @ Vector((3.6, WING + 1.7, z)) for z in (10.2, 12.2)]
leave("stern")
for i, p in enumerate(ends):
    rope(s, p, (p.x + 0.1, (-0.7, 1.4)[i], p.z + 0.15), 0.0)

# --- Entre las dos mitades: el fondo que quedó colgando y lo que se derramó ----------------------------------------------------------------
s.chunk("c07")
s.push(AT[0], 0, AT[1], TURN)
for x0, x1, z0, z1, y, tilt, roll in ((-2.8, -0.9, -2.0, 0.0, -0.12, 0.05, 0.05), (-1.0, 1.1, -2.1, 0.3, 0.04, -0.03, 0.07), (0.9, 2.8, -2.0, 0.1, 0.28, 0.02, 0.10), (-2.4, 0.3, -0.2, 1.5, -0.34, 0.04, 0.04), (0.2, 2.6, 0.0, 1.5, -0.08, 0.05, 0.09)):
    s.push((x0 + x1) / 2, y, (z0 + z1) / 2, R.uniform(-0.06, 0.06), tilt, roll)
    s.box((0, -0.06, 0), (x1 - x0, 0.12, z1 - z0), RUST, s.tint(0.12, 0.85), BOTH, step=0.7)
    s.solid((0, -0.5, 0), (x1 - x0, 1.0, z1 - z0))
    s.pop()
for a, b in (((-2.9, 0.5, -2.3), (-3.3, 0.1, -0.7)), ((3.0, 1.5, -2.1), (3.5, 1.0, -0.5)), ((2.9, 3.0, -2.2), (3.3, 2.4, -1.2)), ((-3.6, 2.6, -2.3), (-4.1, 1.9, -1.3))):
    s.beam(a, b, 0.07, 0.20, RUST, (0.8, 0.62, 0.5), NEAR)
for i, (x, y, z) in enumerate(((0.9, 3.4, -2.2), (1.4, 3.6, -2.1), (-1.4, 3.1, -2.2))):
    # Caños y cables que cuelgan de la cubierta rota.
    cable(s, (x, y, z), (x + 0.3, y - (1.4, 0.9, 1.7)[i], z + (1.1, 0.8, 0.7)[i]), 0.25, 0.022, 7)
s.pop()

# --- En la arena: contenedores, carga y el campamento ----------------------------------------------------------------------------------------
s.chunk("c08")
s.push(AT[0], 0, AT[1], TURN)
ORANGE, GREEN = (0.98, 0.52, 0.30), (0.52, 0.74, 0.58)
container(s, -5.75, -5.9, 0.02, GREEN, y=-0.05, length=3.4)
s.pop()
# Los cajones que hacen de escalera al contenedor, y de ahí a la borda rota.
s.push(AT[0], 0, AT[1], TURN)
crate(s, -7.5, 0, -6.35, (1.0, 0.85, 1.0), 0.06)
crate(s, -7.52, 0.85, -6.35, (0.9, 0.82, 0.9), -0.08)
crate(s, -7.55, 0, -5.25, (1.05, 0.82, 1.05), 0.12)
crate(s, -8.6, 0, -5.6, (0.7, 0.45, 0.8), 0.5)
s.pop()
container(s, -11.6, 0.6, 2.75, ORANGE, y=-0.06, open_end=True, roll=0.02)
s.push(-11.6, -0.06, 0.6, 2.75)
settle(s, (0.35, 0.16, 2.1), 0.0, 0)
crate(s, -0.75, 0.15, 1.9, (0.7, 0.65, 0.7), 0.1)
crate(s, -0.72, 0.8, 1.95, (0.55, 0.5, 0.55), 0.3, lod=NEAR)
fish_box(s, 0.6, 0.16, 0.7, 0.4)
sacks(s, -0.7, 0.15, -0.4, ((1, 0),), 0.3)
s.pop()
# Cadena y ancla, tiradas para sostener la proa.
frame("bow")
hawse = s.M @ Vector((-half(-13.6, 4.9) - 0.1, 4.75, -13.6))
leave("bow")
s.push(4.6, 0.1, -11.6, 0.9, 0.0, 0.0)
s.tube((0, 0.12, -1.0), (0, 0.30, 0.9), 0.075, sides=10, mat=RUST, tint=(0.6, 0.48, 0.40))
s.box((0, 0.08, -1.05), (0.42, 0.26, 0.30), RUST, (0.6, 0.48, 0.40), BOTH, step=9)
for e in (-1, 1):
    s.beam((e * 0.15, 0.08, -1.05), (e * 0.62, 0.22, -0.35), 0.12, 0.10, RUST, (0.6, 0.48, 0.40))
    s.beam((e * 0.62, 0.22, -0.45), (e * 0.60, 0.42, 0.05), 0.24, 0.05, RUST, (0.6, 0.48, 0.40))
eye = s.M @ Vector((0, 0.32, 0.95))
s.pop()
chain(s, [hawse, (hawse.x - 0.15, 0.9, hawse.z - 0.1), (hawse.x - 0.5, 0.08, hawse.z - 0.45), (lerp(hawse.x, eye.x, 0.55), 0.07, lerp(hawse.z, eye.z, 0.62)), eye], 0.24, 0.024)

s.chunk("c09")
# Refugio de los que quedaron: lona contra la proa, fogón, cama de bolsas.
s.push(1.6, 0, -8.6, -0.35)
for x in (-1.5, 1.5):
    s.tube((x, -0.3, -1.1), (x * 1.02, 1.75, -1.1), 0.04, sides=7, mat=PLANKS, tint=(0.8, 0.7, 0.56), lods=BOTH)
    s.solid((x, 0.8, -1.1), (0.10, 1.8, 0.10))
cloth(s, lambda u, v: (lerp(-1.75, 1.75, u), lerp(1.78, 2.75, v) - 0.55 * math.sin(math.pi * u) * math.sin(math.pi * v) * 0.6 - 0.12 * math.sin(math.pi * u), lerp(-1.25, 1.6, v)), 12, 8, (0.96, 0.62, 0.40))
for x in (-1.5, 1.5):
    rope(s, (x, 1.75, -1.1), (x * 1.5, 0.02, -2.3))
for i in range(3):
    s.box((-1.0 + 0.36 * i, 0.06, 0.35), (0.34, 0.05, 1.9), PLANKS, s.tint(0.15, 0.85), NEAR, step=9)
pad(s, (-0.65, 0.13, 0.35), (0.85, 0.10, 1.75), (0.56, 0.60, 0.50))
sacks(s, 1.0, 0, 0.7, ((2, 0), (1, 1)), 0.4)
crate(s, 1.2, 0, -0.5, (0.55, 0.42, 0.5), 0.3, False, lod=NEAR)
s.lantern(0.0, 1.48, -0.9, reach=14.0)
s.push(-0.3, 0, -2.6)
for i in range(9):
    a = 2 * math.pi * i / 9
    stone(s, (math.cos(a) * 0.48, 0.07, math.sin(a) * 0.48), (0.24, 0.20, 0.20), "rock_quarry", cuts=1, yaw=a, tint=(0.62, 0.60, 0.58))
for i in range(5):
    a = 1.3 * i
    s.beam((math.cos(a) * 0.34, 0.03, math.sin(a) * 0.34), (-math.cos(a) * 0.05, 0.22, -math.sin(a) * 0.05), 0.07, 0.07, TIMBER, (0.35, 0.33, 0.32), NEAR)
s.pop()
s.pop()
# Auxilio, con tablas en la arena: se lee desde el aire y desde la cubierta.
STROKES = {"S": ((0.7, 0, 0, 0), (0, 0, 0, 0.6), (0, 0.6, 0.7, 0.6), (0.7, 0.6, 0.7, 1.2), (0.7, 1.2, 0, 1.2)), "O": ((0, 0, 0.7, 0), (0.7, 0, 0.7, 1.2), (0.7, 1.2, 0, 1.2), (0, 1.2, 0, 0))}
s.push(-5.2, 0, -12.4, math.pi - 0.12)
for k, letter in enumerate("SOS"):
    for x0, z0, x1, z1 in STROKES[letter]:
        a, b = Vector((-1.9 + 1.5 * k + x0 * 1.35, 0.03, z0 * 1.35 - 0.8)), Vector((-1.9 + 1.5 * k + x1 * 1.35, 0.045, z1 * 1.35 - 0.8))
        s.beam(a, b, 0.17, 0.05, PLANKS, s.tint(0.12, 1.0), BOTH)
s.pop()
for x, z, y, lying in ((-13.2, -6.2, 0, 0.4), (-13.9, -2.6, 0, None), (-3.2, 0.6, 0, 1.2), (-6.4, 4.6, -0.12, 2.2)):
    s.drum(x, z, y, lying, tint=R.choice([(0.45, 0.60, 0.72), (0.78, 0.40, 0.28), (0.80, 0.70, 0.40)]))
crate(s, -4.4, -0.05, 1.8, (0.9, 0.8, 0.9), 0.7, roll=0.12)
for i in range(5):
    fish_box(s, (-9.8, -9.2, -9.5, -8.2, -2.7)[i], (0, 0, 0.26, 0, 0)[i], (-4.6, -4.3, -4.5, -3.4, 2.0)[i], R.uniform(0, 3), tilt=0.0)
# La red de arrastre, desparramada, con sus boyas.
net(s, lambda u, v: (-12.4 + 5.2 * u + 0.5 * math.sin(v * 6), 0.07 + 0.42 * max(0, noise.noise((u * 3, v * 3, 1.0))) + 0.22 * math.sin(math.pi * v) * math.sin(math.pi * u), -8.6 + 2.6 * v + 0.6 * math.sin(u * 4)), 13, 7, 0.011, (0.34, 0.58, 0.50), 0.022)
for i in range(6):
    x, z = -12.1 + i * 0.95, -8.7 + 0.6 * math.sin(i * 0.8)
    s.tube((x, 0.11, z), (x + 0.16, 0.12, z + 0.05), 0.09, sides=9, mat=PAINT, tint=(1.0, 0.56, 0.26), lods=NEAR)
buoy(s, -7.4, 0.0, 2.6, 0.40)

# --- Las piedras que lo partieron, del lado del mar ------------------------------------------------------------------------------------------
s.chunk("c10")
for x, y, z, size, yaw in ((6.6, -0.9, 8.6, (3.0, 2.0, 2.4), 0.4), (9.0, -1.2, 10.8, (2.4, 1.9, 2.8), 1.2), (4.9, -1.3, 11.2, (1.8, 1.4, 1.7), 2.0), (7.8, -1.6, 14.0, (3.2, 2.2, 2.4), 0.2), (-3.4, -1.9, 21.6, (2.6, 1.9, 2.2), 0.9)):
    stone(s, (x, y, z), size, "rock_quarry", (0.62, 0.60, 0.56), BOTH, 0.22, 3, yaw=yaw)
    s.solid((x, y - 0.1, z), (size[0] * 0.8, size[1] * 0.9, size[2] * 0.8), yaw)
# Un contenedor a medio hundir, mar adentro.
container(s, 3.4, 19.5, 0.8, (0.40, 0.58, 0.78), y=-2.1, tilt=0.16, roll=0.10)
s.save(OUT, DATA, "naufragio")
