"""Parador de ruta abandonado: marquesina con dos islas de surtidores y techo al que se sube, tienda con mostrador y depósito, gomería con
rampa y altillo, colectivo, baños, contenedor, cartel de once metros y la cola de autos que se quedó esperando nafta.

    blender -b --factory-startup -P fuel_stop.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_road import (BUS_FLOOR, CLOTH, ENAMEL, PAINT, RUBBER, RUST, STEEL, WOOD, aged, apron, bus, cable, car, chair, container, crate, fbm, grid,
                        letters, masonry, pallet, railing, rag, skin, stairs, stretch, suitcase, table, tyres, wheel)
from parts_secure import GREEN, LOOSE_FUSE, PICKUP, planter_box

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("fuel_stop", seed=11)
R = s.rng
CREAM, BLUE, RED = (0.95, 0.90, 0.76), (0.18, 0.40, 0.62), (0.72, 0.20, 0.13)


def pump(x, z, y=0.30, fallen=False):
    """Surtidor de los de antes: cuerpo alto con hombros, visor redondo arriba y manguera. `fallen` = arrancado de la isla."""
    if fallen:
        s.push(x, y, z, 0.5)
        s.M = s.M @ Matrix.Translation((0, 0.25, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    else:
        s.push(x, y, z, math.pi / 2 + R.uniform(-0.05, 0.05), roll=R.uniform(-0.02, 0.03))
    red, pale = (0.72, 0.26, 0.17), (0.92, 0.89, 0.76)
    s.box((0, 0.05, 0), (0.62, 0.10, 0.50), RUST, lods=BOTH)
    s.box((0, 0.62, 0), (0.54, 1.04, 0.42), ENAMEL, red, lods=BOTH, step=0.5)
    for sx in (-1, 1):
        s.box((sx * 0.272, 0.62, 0), (0.02, 1.0, 0.36), RUST, lods=NEAR)
    s.box((0, 0.60, -0.216), (0.40, 0.70, 0.012), PAINT, [c * 0.72 for c in red], lods=NEAR)
    s.box((0.15, 0.62, -0.23), (0.02, 0.10, 0.02), RUST, lods=NEAR)
    s.box((0, 1.17, 0), (0.60, 0.06, 0.48), RUST, lods=BOTH)
    s.box((0, 1.42, 0), (0.50, 0.46, 0.34), ENAMEL, pale, lods=BOTH, step=0.5)
    for side in (-1, 1):
        s.tube((0, 1.44, side * 0.165), (0, 1.44, side * 0.195), 0.185, sides=18, mat=RUST, lods=NEAR)
        s.tube((0, 1.44, side * 0.19), (0, 1.44, side * 0.200), 0.160, sides=18, mat="plaster_damp", tint=(1.0, 0.98, 0.9), lods=NEAR)
        for k in range(12):
            a = k * math.pi / 6
            c = Vector((math.sin(a) * 0.128, 1.44 + math.cos(a) * 0.128, side * 0.2015))
            s.box(c, (0.012, 0.03 if k % 3 == 0 else 0.016, 0.002), RUBBER, (0.3, 0.3, 0.3), lods=NEAR)
        s.beam((0, 1.44, side * 0.203), (0.085, 1.50, side * 0.203), 0.010, 0.003, RUST, lods=NEAR)
        s.tube((0, 1.44, side * 0.205), (0, 1.44, side * 0.208), 0.168, sides=18, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
    s.box((0, 1.68, 0), (0.56, 0.06, 0.40), RUST, lods=BOTH)
    s.tube((0, 1.71, 0), (0, 1.79, 0), 0.05, sides=10, mat=RUST, lods=NEAR)
    s.tube((0, 1.93, -0.05), (0, 1.93, 0.05), 0.17, sides=18, mat=PAINT, tint=pale, lods=BOTH)
    s.tube((0, 1.93, -0.056), (0, 1.93, 0.056), 0.185, sides=18, mat=RUST, caps=False, lods=NEAR)
    prev = None
    for i in range(13):
        t = i / 12
        p = Vector((0.30 + 0.17 * math.sin(t * math.pi), 1.28 - 1.02 * math.sin(t * math.pi) ** 0.8 - 0.34 * t, 0.04 - 0.16 * t))
        if prev and not fallen:
            s.tube(prev, p, 0.019, sides=6, mat=RUBBER, tint=(0.22, 0.22, 0.22), caps=False, lods=NEAR)
        prev = p
    s.beam((0.31, 0.90, -0.12), (0.31, 1.10, -0.16), 0.035, 0.05, RUST, lods=NEAR)
    s.box((0.30, 1.00, -0.13), (0.06, 0.20, 0.09), RUST, lods=NEAR)
    if not fallen:
        s.solid((0, 0.95, 0), (0.62, 1.95, 0.5))
    s.pop()
    if fallen:
        s.push(x, y, z, 0.5)
        s.solid((0, 0.25, 0.95), (0.62, 0.52, 2.0))
        s.pop()


# --- Playón ----------------------------------------------------------------------------------------------------------------------------------
s.chunk("c00")
apron(s, 0, -7.5, 19.5, 13.8, "asphalt_cracked", 0.06, 3.0, step=2.2, tint=0.90, wobble=0.12)
s.chunk("c01")
G = 0.12
for i in range(4):
    for k in range(3):
        if (i, k) == (3, 0):
            continue
        x0, z0 = -7.6 + 3.8 * i, -7.6 + 3.8 * k
        s.push(x0 + 1.9, G + R.uniform(-0.022, 0.0), z0 + 1.9, tilt=R.uniform(-0.004, 0.004), roll=R.uniform(-0.004, 0.004))
        s.box((0, -0.15, 0), (3.77, 0.30, 3.77), "concrete_worn", s.tint(0.10, 0.92), BOTH, step=1.3, skip=("-y",))
        s.pop()
s.solid((0, 0.02, -1.9), (15.2, 0.18, 11.4))
for sx in (-1, 1):
    x = sx * 3.3
    s.box((x, 0.20, -3.1), (1.15, 0.26, 6.0), "concrete_mossy", s.tint(0.05, 1.0), BOTH, step=0.9)
    for z in (-6.1, -0.1):
        s.tube((x, 0.10, z), (x, 0.329, z), 0.575, sides=18, mat="concrete_mossy", lods=BOTH)
    s.solid((x, 0.20, -3.1), (1.15, 0.26, 7.0))
    for z in (-6.45, 0.25):
        s.tube((x, 0.3, z), (x, 1.05, z), 0.055, sides=10, mat=PAINT, tint=(0.90, 0.72, 0.22))
        s.solid((x, 0.68, z), (0.14, 0.8, 0.14))
pump(-3.3, -4.3)
pump(-3.3, -2.0)
pump(3.3, -4.3)
pump(3.3, -1.2, 0.33, True)
s.box((3.3, 0.36, -2.0), (0.40, 0.08, 0.34), RUST, (0.5, 0.45, 0.4), NEAR)
cable(s, (3.4, 0.4, -2.0), (3.1, 0.62, -1.3), -0.1, 0.02, 5, RUBBER, (0.5, 0.2, 0.14))

# --- Marquesina ---------------------------------------------------------------------------------------------------------------------------------
s.chunk("c02")
MX, M0, M1, LOW, DECK = 7.4, -7.4, 3.6, 4.28, 4.85
for sx in (-1, 1):
    for z in (-5.5, -0.75):
        x = sx * 3.3
        s.box((x, (0.3 + LOW) / 2, z), (0.30, LOW - 0.3, 0.30), ENAMEL, CREAM, BOTH, step=1.1)
        s.box((x, 0.95, z), (0.33, 0.9, 0.33), ENAMEL, BLUE, BOTH, step=0.9)
        s.solid((x, (0.3 + LOW) / 2, z), (0.34, LOW - 0.3, 0.34))
for z in (M0 + 0.4, -5.5, -3.1, -0.75, M1 - 0.4):
    s.beam((-MX + 0.1, LOW + 0.30, z), (MX - 0.1, LOW + 0.30, z), 0.12, 0.28, RUST, (0.6, 0.55, 0.5), NEAR)
for x in (-MX + 0.4, -3.3, 0, 3.3, MX - 0.4):
    s.beam((x, LOW + 0.12, M0 + 0.1), (x, LOW + 0.12, M1 - 0.1), 0.10, 0.14, RUST, (0.55, 0.5, 0.46), NEAR)
# Cielorraso de chapas pintadas: faltan varias y se ve la estructura.
for i in range(8):
    for k in range(6):
        x0, z0 = -MX + 0.05 + (2 * MX - 0.1) * i / 8, M0 + 0.05 + (M1 - M0 - 0.1) * k / 6
        if (i * 7 + k * 5) % 9 == 4 or (i in (5, 6) and k in (1, 2)):
            continue
        hang = 0.45 if (i, k) in ((4, 1), (1, 4)) else 0.0
        s.push(x0, LOW + 0.03, z0, roll=-hang)
        s.box(((2 * MX - 0.1) / 16, 0, (M1 - M0 - 0.1) / 12), ((2 * MX - 0.1) / 8 - 0.02, 0.025, (M1 - M0 - 0.1) / 6 - 0.02), "concrete_worn", [c * R.uniform(0.86, 1.0) for c in (0.90, 0.88, 0.78)], NEAR, step=2.5)
        s.pop()
s.box((0, LOW + 0.03, (M0 + M1) / 2), (2 * MX - 0.1, 0.03, M1 - M0 - 0.1), ENAMEL, (0.80, 0.78, 0.70), FAR)
# Cubierta y frentines, con la franja de color; al de la izquierda se le soltó una punta.
for i in range(17):
    x0 = -MX + 0.05 + (2 * MX - 0.1) * i / 17
    s.sheet((x0, DECK - 0.01 + 0.004 * (i % 2), M1 - 0.05), ((2 * MX - 0.1) / 17 * 1.05, 0, 0), (0, 0, M0 - M1 + 0.1), s.pick_sheet(0.45), s.tint(0.12, 0.95), wavy=i % 4 == 1, both=False)
s.box((0, DECK - 0.09, (M0 + M1) / 2), (2 * MX - 0.2, 0.10, M1 - M0 - 0.2), RUST, (0.45, 0.42, 0.4), NEAR, step=3, skip=("+y",))
s.solid((0, (LOW + DECK) / 2, (M0 + M1) / 2), (2 * MX, DECK - LOW, M1 - M0))
for (x0, z0), (x1, z1), n in (((-MX, M0), (MX, M0), 6), ((MX, M0), (MX, M1), 4), ((MX, M1), (-MX, M1), 6), ((-MX, M1), (-MX, M0), 4)):
    a, b = Vector((x0, 0, z0)), Vector((x1, 0, z1))
    for i in range(n):
        p, q = a.lerp(b, i / n), a.lerp(b, (i + 1) / n)
        drop = 0.42 if (x0, i) == (-MX, 2) and z0 == M1 else 0.0
        for y, h, c, o in ((LOW + 0.42, 0.86, CREAM, 0.0), (LOW + 0.24, 0.20, BLUE, 0.012), (LOW + 0.08, 0.07, RED, 0.012)):
            s.beam(p + Vector((0, y, 0)), q + Vector((0, y - drop, 0)), 0.05 + 2 * o, h, "concrete_worn" if h > 0.5 else PAINT, [k * R.uniform(0.9, 1.05) for k in c], NEAR)
    for y, h, c, o in ((LOW + 0.42, 0.86, CREAM, 0.0), (LOW + 0.20, 0.27, BLUE, 0.012)):
        s.beam(a + Vector((0, y, 0)), b + Vector((0, y, 0)), 0.05 + 2 * o, h, "concrete_worn" if h > 0.5 else PAINT, c, FAR)
    m, d = (a + b) / 2, b - a
    s.solid((m.x, LOW + 0.42, m.z), (max(0.09, abs(d.x)), 0.86, max(0.09, abs(d.z))))
letters(s, "NAFTA", (0, LOW + 0.60, M0 - 0.045), 0.44, tint=(0.62, 0.14, 0.09), deep=0.012, lods=BOTH)
s.lantern(0.0, 3.62, -3.1, reach=17.0)
s.tube((0, 4.0, -3.1), (0, LOW + 0.1, -3.1), 0.006, sides=4, mat=RUST, lods=NEAR)
# El refugio de alguien, arriba de todo.
s.push(3.4, DECK, -6.35, 0.06)
for x in (-1.3, 1.3):
    s.beam((x, 0, 0), (x, 1.55, 0), 0.06, 0.06, RUBBER, lods=BOTH)
fly = lambda u, v: (1.35 * u, 1.5 - 1.42 * v + 0.10 * math.sin(v * math.pi) * -1 + 0.05 * noise.noise((u * 3, v * 4, 1)), 2.1 * v)
rag(s, fly, [i / 5 - 1 for i in range(11)], [i / 6 for i in range(7)], lambda u, v: fbm((u * 1.7, v * 2.4, 7.0), 3) - 0.20, CLOTH, (0.36, 0.50, 0.56), (0, 1, 0.6), (0.22, 0.30, 0.34), lods=BOTH)
s.pop()
s.box((-1.2, DECK + 0.07, -6.2), (1.8, 0.13, 0.8), CLOTH, (0.62, 0.52, 0.42), BOTH, step=1)
crate(s, -2.6, DECK, -6.4, (0.6, 0.38, 0.45), 0.3)
s.tube((0.4, DECK, -6.1), (0.4, DECK + 0.26, -6.1), 0.13, sides=10, mat=RUST, tint=(0.3, 0.25, 0.22), lods=NEAR)
s.spot((4.6, DECK, -3.4), math.pi / 2, grade=1)

# --- Tienda y depósito ------------------------------------------------------------------------------------------------------------------------------
X0, X1, Z0, Z1, F, H = -9.0, 5.2, 6.4, 15.2, 0.16, 3.45
s.chunk("c03")
s.box(((X0 + X1) / 2, F / 2 - 0.15, (Z0 + Z1) / 2), (X1 - X0 + 0.3, F + 0.3, Z1 - Z0 + 0.3), "concrete_worn", (0.86, 0.85, 0.82), BOTH, step=1.2, skip=("-y",))
s.solid(((X0 + X1) / 2, F / 2 - 0.1, (Z0 + Z1) / 2), (X1 - X0 + 0.3, F + 0.2, Z1 - Z0 + 0.3))
s.box((-3.0, 0.05, 5.55), (12.0, 0.20, 1.5), "concrete_mossy", (0.86, 0.86, 0.82), BOTH, step=1.0)
s.solid((-3.0, 0.05, 5.55), (12.0, 0.20, 1.5))
# Damero del piso.
for i in range(13):
    for k in range(12):
        if (i + k) % 2 and R.random() > 0.12:
            s.box((X0 + 0.45 + 0.68 * i, F + 0.004, Z0 + 0.45 + 0.70 * k), (0.67, 0.012, 0.69), "plaster_damp", [c * R.uniform(0.85, 1.05) for c in (0.55, 0.24, 0.18)], NEAR, step=3, skip=("-y",))
band = (BLUE, 1.0)
masonry(s, (X0, Z0), (X1, Z0), F, H, [(0.7, 0.85, 3.7, 2.7), (4.5, F, 5.65, 2.4), (6.4, 0.85, 8.6, 2.7), (10.6, 1.3, 12.6, 2.4)], 1, seed=1.3, coat="whitewash", tint=CREAM, band=band)
s.chunk("c04")
masonry(s, (X0, Z1), (X1, Z1), F, H, [(2.4, 1.5, 3.8, 2.4), (11.2, 1.6, 12.4, 2.4)], -1, seed=4.1, coat="whitewash", tint=CREAM, band=band, bare=0.05)
masonry(s, (X0, Z0), (X0, Z1), F, H, [(5.2, 1.2, 6.8, 2.4)], -1, seed=7.7, coat="whitewash", tint=CREAM, band=band)
masonry(s, (X1, Z0), (X1, Z1), F, H, [(1.4, F, 2.6, 2.35)], 1, seed=9.2, coat="whitewash", tint=CREAM, band=band, bare=0.06)
# Medianera entre la tienda y el depósito.
masonry(s, (0.3, Z0 + 0.12), (0.3, Z1 - 0.12), F, H, [(6.2, F, 7.3, 2.3)], -1, thick=0.16, seed=12.4, tint=(0.84, 0.84, 0.76), bare=-0.05, step=0.6)
s.window((X0 + 0.7, Z0), (X0 + 3.7, Z0), 0.85, 2.7, cols=3, rows=1, broken=0.55, mat=RUST)
s.window((X0 + 6.4, Z0), (X0 + 8.6, Z0), 0.85, 2.7, cols=2, rows=1, broken=0.9, mat=RUST)
s.window((X0 + 10.6, Z0), (X0 + 12.6, Z0), 1.3, 2.4, cols=4, rows=2, mat=RUST)
s.window((X0 + 2.4, Z1), (X0 + 3.8, Z1), 1.5, 2.4, cols=2, rows=2, mat=RUST)
s.window((X0 + 11.2, Z1), (X0 + 12.4, Z1), 1.6, 2.4, cols=2, rows=2, mat=RUST)
s.window((X0, Z0 + 5.2), (X0, Z0 + 6.8), 1.2, 2.4, cols=2, rows=2, mat=RUST)
s.plank_door((X1 + 0.12, Z0 + 2.62), 1.1, 2.1, -0.25, y=F)
for k in range(3):
    # Tablones cruzados sobre la vidriera: alguien quiso aguantar acá.
    s.beam((X0 + 6.2 + 0.15 * k, 1.05 + 0.55 * k, Z0 - 0.16), (X0 + 8.8 - 0.1 * k, 1.25 + 0.50 * k - 0.25 * (k == 1), Z0 - 0.17), 0.03, 0.17, WOOD, s.tint(0.15, 0.85), BOTH)
# Toldo de la entrada, caído de un lado.
rag(s, lambda u, v: (X0 + 5.08 + 1.25 * u, 2.95 - 0.55 * v - 0.30 * v * max(0, u), Z0 - 0.13 - 1.15 * v), [i / 4 - 1 for i in range(9)], [0, 0.35, 0.7, 1.0], lambda u, v: fbm((u * 2.1, v * 2.0, 3.0), 3) - 0.22, CLOTH, lambda u, v, p: (0.80, 0.24, 0.16) if int((u + 1) * 4) % 2 else (0.95, 0.9, 0.78), (0, 1, -0.5), (0.4, 0.3, 0.24), lods=BOTH)
s.beam((X0 + 3.83, 2.95, Z0 - 0.12), (X0 + 3.83, 2.40, Z0 - 1.28), 0.03, 0.03, RUST, lods=NEAR)
s.beam((X0 + 6.33, 2.95, Z0 - 0.12), (X0 + 6.33, 2.10, Z0 - 1.28), 0.03, 0.03, RUST, lods=NEAR)

# Techo plano: se sube por la escalera del costado.
s.chunk("c05")
ROOF = H + 0.27
s.box(((X0 + X1) / 2, H + 0.13, (Z0 + Z1) / 2), (X1 - X0 + 0.5, 0.26, Z1 - Z0 + 0.5), "concrete_mossy", (0.90, 0.90, 0.86), BOTH, step=1.4)
s.solid(((X0 + X1) / 2, H + 0.13, (Z0 + Z1) / 2), (X1 - X0 + 0.5, 0.28, Z1 - Z0 + 0.5))
gate = (10.55, 11.9)
for a, b in (((X0 - 0.15, Z0 - 0.15), (X1 + 0.15, Z0 - 0.15)), ((X0 - 0.15, Z1 + 0.15), (X1 + 0.15, Z1 + 0.15)), ((X0 - 0.15, Z0), (X0 - 0.15, Z1)), ((X1 + 0.15, Z0), (X1 + 0.15, gate[0])), ((X1 + 0.15, gate[1]), (X1 + 0.15, Z1))):
    size = (max(0.18, abs(b[0] - a[0])), 0.42, max(0.18, abs(b[1] - a[1])))
    c = ((a[0] + b[0]) / 2, ROOF + 0.20, (a[1] + b[1]) / 2)
    s.box(c, size, "plaster_damp", CREAM, BOTH, step=1.2)
    s.box((c[0], ROOF + 0.44, c[2]), (size[0] + 0.05, 0.07, size[2] + 0.05), "concrete_mossy", s.tint(0.06, 0.9), BOTH, step=2.5)
    s.solid((c[0], ROOF + 0.22, c[2]), (size[0], 0.5, size[2]))
stairs(s, 6.05, 0.0, gate[1] + 10 * 0.30, 0, 10, 0.372, 0.30, 1.0, rails=(False, True))
s.box((6.0, ROOF - 0.03, (gate[0] + gate[1]) / 2), (1.24, 0.06, gate[1] - gate[0]), RUST, (0.7, 0.65, 0.6), BOTH)
s.solid((6.0, ROOF - 0.08, (gate[0] + gate[1]) / 2), (1.24, 0.16, gate[1] - gate[0]))
railing(s, [(6.6, ROOF, gate[0]), (6.6, ROOF, gate[1] - 0.1)], 0.95)
railing(s, [(5.45, ROOF, gate[0]), (6.6, ROOF, gate[0])], 0.95)
for z in (gate[0] + 0.1, gate[1] - 0.1):
    s.beam((6.55, 0, z), (6.55, ROOF - 0.05, z), 0.08, 0.08, RUST, lods=BOTH)
    s.solid((6.55, ROOF / 2, z), (0.1, ROOF - 0.1, 0.1))
# Equipo de aire: el escalón para cruzar por el tablón hasta la marquesina.
s.push(-2.4, ROOF, 7.35)
s.box((0, 0.48, 0), (1.5, 0.94, 1.0), PAINT, (0.84, 0.84, 0.78), BOTH, step=0.6)
for k in range(5):
    s.box((0, 0.24 + 0.13 * k, -0.505), (1.3, 0.05, 0.02), RUST, (0.5, 0.48, 0.45), NEAR)
s.tube((0, 0.945, 0.05), (0, 0.965, 0.05), 0.36, sides=16, mat=RUST, tint=(0.4, 0.38, 0.36), lods=NEAR)
s.solid((0, 0.48, 0), (1.5, 0.95, 1.0))
s.pop()
for x, dy in ((-2.62, 0.0), (-2.22, 0.015)):
    s.beam((x, ROOF + 0.985 + dy, 7.55), (x + 0.05, DECK + 0.485 + dy, 3.35), 0.36, 0.05, WOOD, s.tint(0.1, 0.8), BOTH)
for k in range(4):
    t = (k + 0.5) / 4
    s.solid((-2.42, ROOF + 0.985 + (DECK + 0.49 - ROOF - 0.985) * t - 0.03, 7.55 - 4.2 * t), (0.78, 0.10, 1.07))
s.push(1.6, ROOF, 9.6)
for k in range(3):
    s.beam((-0.45, 0, -0.45 + 0.45 * k), (-0.45, 0.5, -0.45 + 0.45 * k), 0.08, 0.08, RUBBER, lods=NEAR)
    s.beam((0.45, 0, -0.45 + 0.45 * k), (0.45, 0.5, -0.45 + 0.45 * k), 0.08, 0.08, RUBBER, lods=NEAR)
s.box((0, 0.52, 0), (1.2, 0.07, 1.2), WOOD, lods=BOTH)
s.tube((0, 0.55, 0), (0, 1.65, 0), 0.56, sides=20, mat=PAINT, tint=(0.70, 0.76, 0.80))
s.tube((0, 1.65, 0), (0, 1.85, 0), 0.56, 0.2, sides=20, mat=PAINT, tint=(0.66, 0.72, 0.76))
s.solid((0, 0.9, 0), (1.15, 1.8, 1.15))
s.pop()
s.push(-5.9, ROOF + 0.03, 11.6, 0.08, math.pi / 2)
letters(s, "SOS", (0, 0, 0), 2.0, 1.25, thick=0.13, tint=(0.95, 0.95, 0.90), deep=0.02, lods=BOTH)
s.pop()
s.tube((3.6, ROOF, 14.2), (3.6, ROOF + 3.4, 14.2), 0.025, sides=6, mat=RUST)
for k in range(5):
    s.beam((3.0 + 0.06 * k, ROOF + 2.4 + 0.2 * k, 14.2), (4.2 - 0.06 * k, ROOF + 2.4 + 0.2 * k, 14.2), 0.014, 0.014, RUST, lods=NEAR)

# Adentro de la tienda.
s.chunk("c06")
table_top = F + 1.02
s.push(-6.9, F, 12.5)
s.box((0, 0.48, 0), (3.2, 0.96, 0.62), WOOD, (0.62, 0.55, 0.46), BOTH, step=0.8)
s.box((0, 0.99, 0), (3.36, 0.06, 0.74), PAINT, (0.66, 0.28, 0.20), BOTH, step=1)
s.solid((0, 0.51, 0), (3.36, 1.02, 0.74))
s.box((1.0, 1.10, 0), (0.42, 0.16, 0.40), PAINT, (0.46, 0.50, 0.50), NEAR)
s.box((1.0, 1.25, 0.10), (0.40, 0.20, 0.12), PAINT, (0.46, 0.50, 0.50), NEAR)
s.box((1.0, 1.05, -0.36), (0.38, 0.09, 0.34), RUST, (0.5, 0.48, 0.45), NEAR)
for k in range(5):
    s.tube((-1.2 + 0.17 * k, 1.02, 0.1 - 0.05 * (k % 2)), (-1.2 + 0.17 * k, 1.20, 0.1 - 0.05 * (k % 2)), 0.055, sides=8, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
s.pop()
chair(s, -7.4, F, 13.4, 0.5, True)


def shelf(x, y, z, yaw, long=2.4, levels=4, deep=0.36, full=0.6, back=True):
    """Estante de pared con mercadería que quedó."""
    s.push(x, y, z, yaw)
    high = 0.42 * levels + 0.1
    if back:
        s.box((0, high / 2, deep / 2 - 0.01), (long, high, 0.02), ENAMEL, (0.72, 0.72, 0.66), BOTH, step=1.5)
    for e in (-1, 1):
        s.box((e * long / 2, high / 2, 0), (0.03, high, deep), ENAMEL, (0.66, 0.66, 0.60), NEAR, step=2)
    for i in range(levels):
        yy = 0.10 + 0.42 * i
        s.box((0, yy, 0), (long, 0.03, deep), ENAMEL, (0.74, 0.74, 0.68), BOTH, step=2)
        goods(-long / 2 + 0.15, yy + 0.015, 0, long - 0.3, full)
    s.solid((0, high / 2, 0), (long, high, deep))
    s.pop()


def goods(x, y, z, long, full):
    q = 0.0
    while q < long:
        w = R.uniform(0.09, 0.26)
        if R.random() < full:
            c = R.choice([(0.72, 0.26, 0.18), (0.86, 0.76, 0.44), (0.30, 0.46, 0.40), (0.80, 0.78, 0.70), (0.26, 0.36, 0.52)])
            if R.random() < 0.5:
                s.tube((x + q + w / 2, y, z + R.uniform(-.06, .06)), (x + q + w / 2, y + R.uniform(0.10, 0.17), z + R.uniform(-.06, .06)), 0.05, sides=7, mat=ENAMEL, tint=c, lods=NEAR)
            else:
                h = R.uniform(0.12, 0.27)
                s.box((x + q + w / 2, y + h / 2, z), (w * 0.9, h, 0.2), ENAMEL, c, NEAR, step=2)
        q += w + R.uniform(0.02, 0.16)


def gondola(x, z, yaw, fallen=False):
    s.push(x, F, z, yaw)
    if fallen:
        s.M = s.M @ Matrix.Translation((0.80, 0.40, 0)) @ Matrix.Rotation(math.pi / 2 - 0.12, 4, "Z")
    s.box((0, 0.80, 0), (0.03, 1.6, 2.4), ENAMEL, (0.74, 0.74, 0.68), BOTH, step=1)
    s.box((0, 0.09, 0), (0.74, 0.18, 2.4), ENAMEL, BLUE, BOTH, step=1.2)
    for i, w in enumerate((0.36, 0.32, 0.28)):
        yy = 0.55 + 0.40 * i
        s.box((0, yy, 0), (2 * w, 0.025, 2.36), ENAMEL, (0.80, 0.80, 0.74), NEAR, step=2)
        if not fallen:
            for sg in (-1, 1):
                s.push(sg * 0.18, yy + 0.012, 0, math.pi / 2)
                goods(-1.1, 0, 0, 2.2, 0.30)
                s.pop()
    for e in (-1, 1):
        s.box((0, 0.80, e * 1.19), (0.42, 1.6, 0.03), ENAMEL, (0.66, 0.66, 0.60), NEAR, step=2)
    if not fallen:
        s.solid((0, 0.8, 0), (0.72, 1.6, 2.42))
    s.pop()
    if fallen:
        s.push(x, F, z, yaw)
        s.solid((0, 0.36, 0), (1.62, 0.74, 2.42))
        s.pop()


shelf(-7.2, F, 14.85, 0.0, 3.0, 5, full=0.35)
shelf(-3.6, F, 14.85, 0.0, 2.4, 4, full=0.25)
gondola(-2.3, 9.35, 0.0)
gondola(-5.6, 9.6, 0.10, True)
for k in range(16):
    # Lo que se cayó al piso.
    x, z = R.uniform(-6.8, -3.0), R.uniform(7.2, 11.6)
    if R.random() < 0.6:
        a = R.uniform(0, 6.28)
        s.tube((x, F + 0.05, z), (x + 0.15 * math.cos(a), F + 0.05, z + 0.15 * math.sin(a)), 0.045, sides=7, mat=PAINT, tint=R.choice([(0.72, 0.26, 0.18), (0.86, 0.76, 0.44), (0.80, 0.78, 0.70)]), lods=NEAR)
    else:
        s.push(x, F + 0.05, z, R.uniform(0, 3))
        s.box((0, 0, 0), (0.22, 0.09, 0.16), ENAMEL, R.choice([(0.72, 0.26, 0.18), (0.86, 0.76, 0.44), (0.30, 0.46, 0.40)]), NEAR)
        s.pop()
# Heladeras contra la medianera.
for i in range(3):
    s.push(-0.20, F, 7.35 + 0.95 * i, math.pi / 2)
    s.box((0, 0.98, 0.03), (0.92, 1.96, 0.62), ENAMEL, (0.88, 0.90, 0.88), BOTH, step=0.9)
    s.box((0, 1.12, -0.285), (0.76, 1.40, 0.02), RUBBER, (0.10, 0.11, 0.12), NEAR)
    for y in (0.75, 1.15, 1.55):
        s.box((0, y, -0.298), (0.74, 0.015, 0.012), RUST, STEEL, NEAR)
    if i != 1:
        s.box((0, 1.12, -0.31), (0.78, 1.42, 0.008), "glass_dirty", (1, 1, 1), NEAR)
    s.solid((0, 0.98, 0), (0.92, 1.96, 0.62))
    s.pop()
s.lantern(-4.4, 2.45, 10.6, reach=12.0)
s.tube((-4.4, 2.86, 10.6), (-4.4, H, 10.6), 0.005, sides=4, mat=RUST, lods=NEAR)

# Depósito: banco con la tarjeta, cajón con el fusible y estanterías.
s.chunk("c07")
table(s, 3.35, F, 14.55, 0, (2.4, 0.86, 0.68), tint=(0.60, 0.54, 0.46))
s.box((2.55, F + 0.94, 14.6), (0.34, 0.16, 0.22), PAINT, (0.60, 0.24, 0.17), NEAR)
s.tube((4.2, F + 0.86, 14.6), (4.2, F + 1.05, 14.6), 0.085, sides=10, mat=RUST, lods=NEAR)
s.fixture(PICKUP, GREEN, (3.35, F + 0.86, 14.42), 0.35)
planter_box(s, 1.35, F, 14.55, (0.7, 0.6, 0.55), 0.12)
s.fixture(PICKUP, LOOSE_FUSE, (1.35, F + 0.6, 14.52), 0.8)
shelf(0.62, F, 9.2, math.pi / 2 * -1, 2.6, 4, 0.4, 0.5)
pallet(s, 4.35, 10.4, 2, 0.05, F)
for i, (dx, dz, dy) in enumerate(((-0.2, -0.2, 0), (0.22, 0.15, 0), (0.0, -0.05, 0.36))):
    crate(s, 4.35 + dx, F + 0.28 + dy, 10.4 + dz, (0.42, 0.34, 0.50), 0.1 * i, solid=i == 2)
s.solid((4.35, F + 0.46, 10.4), (0.95, 0.36, 0.95))
for x, z in ((2.2, 7.15), (2.8, 7.05), (2.4, 7.72)):
    s.drum(x, z, F, mat=RUST if x > 2.5 else PAINT, tint=(0.70, 0.36, 0.26))
s.spot((4.35, F, 12.9), math.pi / 2, grade=0)

# --- Gomería --------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c08")
GX0, GX1, GZ0, GZ1, HF, HB = 10.2, 18.8, 4.6, 13.4, 4.3, 5.1
s.box(((GX0 + GX1) / 2, -0.06, (GZ0 + GZ1) / 2), (GX1 - GX0 + 0.3, 0.32, GZ1 - GZ0 + 0.3), "concrete_worn", (0.66, 0.64, 0.60), BOTH, step=1.4, skip=("-y",))
s.solid(((GX0 + GX1) / 2, -0.02, (GZ0 + GZ1) / 2), (GX1 - GX0 + 0.3, 0.24, GZ1 - GZ0 + 0.3))
T = 0.10
s.sheet_wall((GX0, GZ0), (GX1, GZ0), T, HF, holes=[(1.6, 0, 6.3, 3.3)], out=1, rust=0.5)
s.sheet_wall((GX0, GZ1), (GX1, GZ1), T, HB, holes=[(6.6, 1.2, 8.0, 2.2)], out=-1, rust=0.7, missing=0.05)
s.sheet_wall((GX0, GZ0), (GX0, GZ1), T, HF, holes=[(2.2, 0, 3.35, 2.2)], out=-1, rust=0.6, top=lambda t: HF + (HB - HF) * t)
s.sheet_wall((GX1, GZ0), (GX1, GZ1), T, HF, holes=[(3.0, 1.2, 4.8, 2.3)], out=1, rust=0.65, top=lambda t: HF + (HB - HF) * t, missing=0.04)
s.window((GX1, GZ0 + 3.0), (GX1, GZ0 + 4.8), 1.2, 2.3, broken=0.7)
s.window((GX0 + 6.6, GZ1), (GX0 + 8.0, GZ1), 1.2, 2.2, broken=0.5)
s.chunk("c09")
for k in range(5):
    x = GX0 + 0.1 + (GX1 - GX0 - 0.2) * k / 4
    s.beam((x, HF + 0.05, GZ0 - 0.4), (x, HB + 0.05, GZ1 + 0.3), 0.09, 0.20, "timber_dark")
for k in range(6):
    t = k / 5
    s.beam((GX0 - 0.3, HF + 0.17 + (HB - HF) * t, GZ0 - 0.3 + (GZ1 - GZ0 + 0.5) * t), (GX1 + 0.3, HF + 0.17 + (HB - HF) * t, GZ0 - 0.3 + (GZ1 - GZ0 + 0.5) * t), 0.06, 0.08, "timber_dark", lods=NEAR)
cols = 11
for i in range(cols):
    for k in range(3):
        if (i, k) in ((3, 1), (4, 1), (8, 0), (8, 2)):
            continue
        t0, t1 = k / 3 - 0.02, (k + 1) / 3
        w = (GX1 - GX0 + 0.7) / cols
        at = lambda t: Vector((GX0 - 0.35 + w * i, HF + 0.20 + (HB - HF) * t + 0.012 * k + 0.006 * (i % 2), GZ0 - 0.5 + (GZ1 - GZ0 + 0.9) * t))
        s.sheet(at(t0), (w * 1.05, R.uniform(-0.01, 0.01), 0), at(t1) - at(t0), s.pick_sheet(0.65), wavy=(i + k) % 5 == 0)
w_roof = (GX1 - GX0 + 0.7) / cols
missing_roof = {(3, 1), (4, 1), (8, 0), (8, 2)}
for k in range(3):
    t = (k + 0.5) / 3
    cy = HF + 0.16 + (HB - HF) * t
    cz = GZ0 - 0.5 + (GZ1 - GZ0 + 0.9) * t
    dz = (GZ1 - GZ0 + 0.9) / 3
    i0 = None
    for i in range(cols + 1):
        present = i < cols and (i, k) not in missing_roof
        if present and i0 is None:
            i0 = i
        elif not present and i0 is not None:
            x0, x1 = GX0 - 0.35 + w_roof * i0, GX0 - 0.35 + w_roof * i
            s.solid(((x0 + x1) / 2, cy, cz), (x1 - x0, 0.32, dz))
            i0 = None
s.box(((GX0 + GX1) / 2, HF + 0.02, GZ0 - 0.52), (6.4, 0.72, 0.06), ENAMEL, (0.90, 0.74, 0.30), BOTH, step=0.8)
s.solid(((GX0 + GX1) / 2, HF + 0.02, GZ0 - 0.52), (6.4, 0.72, 0.08))
letters(s, "GOMERIA", ((GX0 + GX1) / 2, HF + 0.02, GZ0 - 0.552), 0.46, tint=(0.12, 0.11, 0.11), mat=PAINT, deep=0.01, lods=BOTH)
# Hoja corrediza corrida hacia un lado.
s.beam((GX0 + 0.3, 3.42, GZ0 - 0.14), (GX1 - 0.2, 3.42, GZ0 - 0.14), 0.05, 0.09, RUST)
s.push(GX0 + 6.45, T + 0.02, GZ0 - 0.16, roll=0.02)
for i in range(3):
    s.sheet((i * 0.62, 0, 0), (0.64, 0, 0), (0, 3.25, 0), s.pick_sheet(0.8), s.tint(0.15), wavy=False)
s.solid((0.93, 1.6, 0), (1.86, 3.2, 0.1))
s.pop()
# Rampa de engrase: dos carriles de hormigón con el auto arriba, a medio desarmar.
s.chunk("c10")
RX, UP, RA, RB, RC = 14.2, 1.24, 4.9, 7.3, 12.0
for sg in (-1, 1):
    x = RX + sg * 0.74
    s.box((x, T + UP / 2, (RB + RC) / 2), (0.62, UP, RC - RB), "concrete_worn", s.tint(0.05, 0.82), BOTH, step=0.9)
    s.solid((x, T + UP / 2, (RB + RC) / 2), (0.62, UP, RC - RB))
    prof = [(x - 0.31, T, RA), (x + 0.31, T, RA), (x + 0.31, T + UP, RB), (x - 0.31, T + UP, RB)]
    s.poly(prof, (0, 1, -0.5), [(p[0] * UV, p[2] * UV) for p in prof], "concrete_worn", (0.8, 0.78, 0.74), BOTH)
    for q in (-1, 1):
        tri = [(x + q * 0.31, T, RA), (x + q * 0.31, T, RB), (x + q * 0.31, T + UP, RB)]
        s.poly(tri, (q, 0, 0), [(p[2] * UV, p[1] * UV) for p in tri], "concrete_worn", (0.72, 0.70, 0.66), BOTH)
    for k in range(4):
        s.solid((x, T + UP * (k + 0.75) / 8, RA + (RB - RA) * (k + 0.75) / 4), (0.62, UP * (k + 0.75) / 4, (RB - RA) / 4 * 0.98))
    for e in (-1, 1):
        s.beam((x + e * 0.29, T + UP + 0.04, RB), (x + e * 0.29, T + UP + 0.04, RC), 0.04, 0.09, RUST, lods=BOTH)
s.box((RX, T + 0.35, 11.6), (0.86, 0.7, 0.3), "concrete_worn", (0.6, 0.58, 0.55), BOTH)
s.solid((RX, T + 0.35, 11.6), (0.86, 0.7, 0.3))
s.push(RX, T + UP + 0.03, 9.66, math.pi)
car(s, "sedan", (0.74, 0.66, 0.44), seed=31, hood=None, wheels=(0, 0, 1, 1), glass=0.35)
s.pop()
for sg in (-1, 1):
    s.box((RX + sg * 0.72, T + UP + 0.14, 11.0), (0.24, 0.22, 0.24), WOOD, lods=NEAR)
wheel(s, RX - 1.75, T + 0.10, 6.6, 0.31, 0.19, 0.3, 1, lying=True)
wheel(s, RX + 1.72, T + 0.31, 7.9, 0.31, 0.19, 0.0, 1)
# El capot, apoyado contra la pared.
s.push(GX0 + 0.62, T, 10.6, math.pi / 2, -0.22)
s.box((0, 0.68, 0), (1.45, 1.3, 0.03), ENAMEL, (0.74, 0.66, 0.44), BOTH, step=0.5)
for k in range(2):
    s.solid((0, 0.03 + (k + 0.5) * 0.65, 0), (1.45, 0.64, 0.18))
s.pop()
# Altillo de tablas, contra el fondo: se llega saltando del techo del auto.
LOFT, L0 = 2.86, 12.05
for x in (GX0 + 0.35, 14.2, GX1 - 0.35):
    s.beam((x, T, L0 + 0.08), (x, LOFT - 0.16, L0 + 0.08), 0.14, 0.14, "timber_dark")
    s.solid((x, LOFT / 2, L0 + 0.08), (0.16, LOFT - 0.2, 0.16))
s.beam((GX0 + 0.1, LOFT - 0.14, L0 + 0.08), (GX1 - 0.1, LOFT - 0.14, L0 + 0.08), 0.12, 0.18, "timber_dark")
n = 26
for i in range(n):
    if i in (17, 18):
        continue
    s.box((GX0 + 0.1 + (GX1 - GX0 - 0.2) * (i + 0.5) / n, LOFT - 0.025, (L0 + GZ1) / 2), ((GX1 - GX0 - 0.2) / n - 0.014, 0.05, GZ1 - L0 - 0.02), WOOD, s.tint(0.16, 0.74), BOTH if i % 2 else NEAR, step=1.5)
gap0, gap1 = GX0 + 0.1 + (GX1 - GX0 - 0.2) * 17 / n, GX0 + 0.1 + (GX1 - GX0 - 0.2) * 19 / n
for a, b in ((GX0 + 0.1, gap0), (gap1, GX1 - 0.1)):
    s.solid(((a + b) / 2, LOFT - 0.10, (L0 + GZ1) / 2), (b - a, 0.20, GZ1 - L0))
s.spot((11.9, LOFT, 12.92), 0.0, grade=1)
tyres(s, 10.75, 12.9, 4, LOFT)
tyres(s, 17.6, 12.85, 3, LOFT)
tyres(s, 18.25, 12.75, 2, LOFT)
# Banco, compresor y desarmadora, debajo.
table(s, 12.2, T, 12.95, 0, (2.6, 0.88, 0.66), tint=(0.46, 0.42, 0.38))
s.box((11.4, T + 0.98, 13.0), (0.44, 0.2, 0.26), PAINT, (0.70, 0.22, 0.14), NEAR)
s.box((12.6, T + 0.96, 12.9), (0.16, 0.16, 0.3), RUST, lods=NEAR)
for k in range(7):
    s.beam((11.2 + 0.28 * k, 1.95, 13.27), (11.2 + 0.28 * k, 1.95 - R.uniform(0.18, 0.4), 13.27), 0.02, 0.035, RUST, lods=NEAR)
s.push(17.3, T, 12.6, 0.0)
s.tube((-0.62, 0.55, 0), (0.62, 0.55, 0), 0.30, sides=16, mat=PAINT, tint=(0.72, 0.24, 0.15))
s.box((0.1, 0.98, 0), (0.5, 0.28, 0.3), RUST, (0.5, 0.48, 0.46), BOTH)
for x in (-0.4, 0.4):
    s.box((x, 0.14, 0), (0.08, 0.28, 0.4), RUST, lods=NEAR)
s.solid((0, 0.5, 0), (1.3, 1.0, 0.62))
s.pop()
s.push(17.7, T, 6.3)
s.box((0, 0.35, 0), (0.7, 0.7, 0.7), PAINT, (0.30, 0.44, 0.60), BOTH, step=0.6)
s.tube((0, 0.7, 0), (0, 0.78, 0), 0.36, sides=14, mat=RUST)
s.tube((0.28, 0.7, 0.28), (0.28, 1.65, 0.28), 0.05, sides=8, mat=RUST)
s.beam((0.28, 1.6, 0.28), (0.0, 1.6, 0.0), 0.05, 0.08, RUST, lods=NEAR)
s.solid((0, 0.4, 0), (0.72, 0.8, 0.72))
s.pop()
tyres(s, 11.0, 6.1, 5, T)
tyres(s, 11.0, 6.9, 3, T)
s.lantern(16.2, 3.35, 6.6, reach=12.0)
s.tube((16.2, 3.76, 6.6), (16.2, 4.4, 6.6), 0.006, sides=4, mat=RUST, lods=NEAR)
# Afuera: cubiertas pintadas y la muestra parada.
tyres(s, 9.4, 3.6, 3)
s.push(19.6, 0, 3.7)
for r0, w in ((0.62, 0.36),):
    wheel(s, 0, r0, 0, r0, w, math.pi / 2 + 0.2, -1, tint=(0.62, 0.60, 0.54), sides=18, solid=True)
s.pop()

# --- Colectivo ------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c11")
s.push(-15.4, 0.04, -4.6, 0.42)
bus(s, seed=5)
s.spot((-0.55, BUS_FLOOR, 4.0), 0.0, grade=0)
suitcase(s, 1.75, -0.02, -2.1, 0.7, (0.62, 0.2, 0.42), (0.52, 0.36, 0.24))
suitcase(s, 2.0, -0.02, -1.2, 0.1, (0.54, 0.2, 0.38), (0.28, 0.38, 0.38), standing=True)
s.pop()

# --- Baños ----------------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c12")
BX0, BX1, BZ0, BZ1, BH = -17.2, -12.4, 8.6, 12.4, 2.7
s.box(((BX0 + BX1) / 2, -0.04, (BZ0 + BZ1) / 2 - 0.4), (BX1 - BX0 + 0.3, 0.32, BZ1 - BZ0 + 1.1), "concrete_worn", (0.82, 0.82, 0.78), BOTH, step=1.2, skip=("-y",))
s.solid(((BX0 + BX1) / 2, 0.0, (BZ0 + BZ1) / 2 - 0.4), (BX1 - BX0 + 0.3, 0.24, BZ1 - BZ0 + 1.1))
BF = 0.12
masonry(s, (BX0, BZ0), (BX1, BZ0), BF, BH, [(0.65, BF, 1.65, 2.15), (3.1, BF, 4.1, 2.15)], 1, thick=0.2, seed=21.0, tint=(0.80, 0.88, 0.84), band=(BLUE, 1.0))
masonry(s, (BX0, BZ1), (BX1, BZ1), BF, BH, [(0.8, 1.7, 1.5, 2.2), (3.3, 1.7, 4.0, 2.2)], -1, thick=0.2, seed=23.0, tint=(0.80, 0.88, 0.84), band=(BLUE, 1.0), bare=0.06)
masonry(s, (BX0, BZ0), (BX0, BZ1), BF, BH, [], -1, thick=0.2, seed=25.0, tint=(0.80, 0.88, 0.84), band=(BLUE, 1.0))
masonry(s, (BX1, BZ0), (BX1, BZ1), BF, BH, [], 1, thick=0.2, seed=27.0, tint=(0.80, 0.88, 0.84), band=(BLUE, 1.0))
BM = (BX0 + BX1) / 2
s.box((BM, BF + 1.3, (BZ0 + BZ1) / 2), (0.12, 2.6, BZ1 - BZ0 - 0.2), "plaster_damp", (0.78, 0.84, 0.80), BOTH, step=0.9)
s.solid((BM, BF + 1.3, (BZ0 + BZ1) / 2), (0.12, 2.6, BZ1 - BZ0 - 0.2))
s.box((BM, BH + 0.09, (BZ0 + BZ1) / 2), (BX1 - BX0 + 0.7, 0.18, BZ1 - BZ0 + 0.7), "concrete_mossy", (0.88, 0.88, 0.84), BOTH, step=1.2)
s.solid((BM, BH + 0.09, (BZ0 + BZ1) / 2), (BX1 - BX0 + 0.7, 0.18, BZ1 - BZ0 + 0.7))
s.plank_door((BX0 + 0.67, BZ0 - 0.12), 0.95, 2.0, 1.95, y=BF)
s.push(BX0 + 4.35, BF, BZ0 - 1.0, 0.7)
s.box((0, 0.04, 0), (0.95, 0.05, 1.95), WOOD, (0.6, 0.68, 0.70), BOTH, step=1)
s.pop()


def toilet(x, z, yaw, tank=True):
    s.push(x, BF, z, yaw)
    white = (0.94, 0.94, 0.90)
    s.tube((0, 0, 0), (0, 0.36, -0.03), 0.13, 0.20, sides=12, mat=ENAMEL, tint=white)
    s.tube((0, 0.36, -0.03), (0, 0.40, -0.03), 0.23, sides=14, mat=ENAMEL, tint=white, lods=NEAR)
    s.tube((0, 0.401, -0.03), (0, 0.406, -0.03), 0.15, sides=12, mat=RUBBER, tint=(0.14, 0.12, 0.09), lods=NEAR)
    if tank:
        s.box((0, 0.62, 0.26), (0.42, 0.40, 0.18), ENAMEL, white, BOTH)
    s.solid((0, 0.3, 0.05), (0.46, 0.6, 0.6))
    s.pop()


def basin(x, z, yaw):
    s.push(x, BF, z, yaw)
    s.box((0, 0.82, 0), (0.5, 0.14, 0.40), ENAMEL, (0.94, 0.94, 0.90), BOTH)
    s.box((0, 0.892, -0.01), (0.38, 0.006, 0.28), RUST, (0.36, 0.34, 0.32), NEAR)
    s.tube((0, 0, 0.05), (0, 0.76, 0.05), 0.07, sides=8, mat=ENAMEL, tint=(0.9, 0.9, 0.86), lods=NEAR)
    s.box((0, 1.55, 0.21), (0.46, 0.62, 0.012), "glass_dirty", (1, 1, 1), NEAR)
    s.solid((0, 0.5, 0), (0.5, 0.9, 0.42))
    s.pop()


toilet(BX0 + 0.55, BZ1 - 0.50, 0.0)
toilet(BX0 + 1.65, BZ1 - 0.52, 0.15, False)
basin(BX0 + 0.32, BZ0 + 1.6, -math.pi / 2)
basin(BX1 - 0.32, BZ0 + 1.5, math.pi / 2)
toilet(BX1 - 0.55, BZ1 - 0.50, 0.0)
s.spot((BM + 0.75, BF, BZ1 - 0.60), 0.0, grade=0)
s.push(BX0 + 1.0, BH + 0.18, BZ1 - 1.0)
s.tube((0, 0.02, 0), (0, 0.95, 0), 0.48, sides=18, mat=PAINT, tint=(0.60, 0.68, 0.74))
s.tube((0, 0.95, 0), (0, 1.08, 0), 0.48, 0.18, sides=18, mat=PAINT, tint=(0.56, 0.64, 0.70))
s.solid((0, 0.5, 0), (0.9, 1.05, 0.9))
s.pop()
# Cabina de teléfono con el tubo colgando.
s.push(-10.6, 0, 7.9, 0.3)
s.box((0, 0.05, 0), (1.05, 0.2, 1.05), "concrete_worn", lods=BOTH)
for sx in (-1, 1):
    for sz in (-1, 1):
        s.box((sx * 0.46, 1.22, sz * 0.46), (0.06, 2.2, 0.06), PAINT, RED, BOTH, step=1.5)
s.box((0, 2.38, 0), (1.06, 0.18, 1.06), PAINT, RED, BOTH)
for sx, sz in ((-1, 0), (1, 0), (0, 1)):
    s.box((sx * 0.46, 0.45, sz * 0.46), (0.03 if sx else 0.88, 0.66, 0.03 if sz else 0.88), PAINT, RED, BOTH, step=1)
    s.solid((sx * 0.46, 0.45, sz * 0.46), (0.06 if sx else 0.94, 0.66, 0.06 if sz else 0.94))
    if sx < 1:
        s.box((sx * 0.46, 1.53, sz * 0.46), (0.012 if sx else 0.86, 1.48, 0.012 if sz else 0.86), "glass_dirty", (1, 1, 1), BOTH, step=2)
        s.solid((sx * 0.46, 1.53, sz * 0.46), (0.06 if sx else 0.94, 1.48, 0.06 if sz else 0.94), open=True)
s.box((0, 1.42, 0.36), (0.34, 0.5, 0.14), RUST, (0.42, 0.42, 0.42), NEAR)
cable(s, (-0.14, 1.3, 0.28), (-0.05, 0.62, 0.15), 0.12, 0.008, 6, RUBBER, (0.2, 0.2, 0.2))
s.beam((-0.05, 0.62, 0.15), (-0.02, 0.42, 0.12), 0.045, 0.045, RUBBER, (0.15, 0.15, 0.15), NEAR)
s.solid((0, 0.05, 0), (1.05, 0.2, 1.05))
s.solid((0, 2.38, 0), (1.06, 0.2, 1.06))
s.pop()

# --- Cartel -------------------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c13")
s.push(13.6, 0, -14.2, 0.10)
for x in (-1.25, 1.25):
    s.tube((x, -0.5, 0), (x, 11.6, 0), 0.15, 0.12, sides=12, mat=RUST, tint=(0.95, 0.85, 0.78), rows=5)
    s.solid((x, 5.5, 0), (0.30, 11.4, 0.30))
s.box((0, 0.12, 0), (3.6, 0.5, 1.4), "concrete_mossy", (0.9, 0.9, 0.86), BOTH, step=0.9)
s.solid((0, 0.12, 0), (3.6, 0.5, 1.4))
for k in range(5):
    y0 = 1.0 + 1.35 * k
    s.beam((-1.2, y0, 0.0), (1.2, y0 + 1.25 * (1 if k % 2 else -1) + (1.25 if k % 2 == 0 else 0), 0.0), 0.05, 0.07, RUST, lods=BOTH)
s.box((0, 9.9, 0), (5.2, 2.5, 0.34), "concrete_worn", (1.0, 0.96, 0.84), BOTH, step=0.9)
s.solid((0, 9.9, 0), (5.28, 2.56, 0.38))
for z in (-0.176, 0.176):
    s.box((0, 11.0, z), (5.18, 0.30, 0.012), PAINT, BLUE, BOTH, step=1.5)
    s.box((0, 8.78, z), (5.18, 0.24, 0.012), PAINT, RED, BOTH, step=1.5)
    letters(s, "NAFTA", (0, 9.86, z * 1.03), 1.35, 0.74, thick=0.17, tint=(0.62, 0.14, 0.09), deep=0.016, lods=BOTH, facing=-1 if z < 0 else 1, lost=() if z < 0 else (3,))
for x in (-2.62, 2.62):
    s.box((x, 9.9, 0), (0.08, 2.6, 0.42), RUST, lods=BOTH, step=2)
s.box((0.0, 7.75, 0), (2.9, 1.15, 0.16), PAINT, (0.20, 0.24, 0.28), BOTH, step=0.8)
s.solid((0.0, 7.75, 0), (2.9, 1.15, 0.18))
s.box((0, 7.75, -0.086), (2.6, 0.9, 0.008), ENAMEL, (0.86, 0.84, 0.74), NEAR, step=0.8)
for k in range(2):
    letters(s, ("GASOIL", "AGUA")[k], (0.55, 7.95 - 0.40 * k, -0.092), 0.24, tint=(0.16, 0.16, 0.18), deep=0.005) if k == 0 else letters(s, "BAR", (0.92, 7.55, -0.092), 0.24, tint=(0.16, 0.16, 0.18), deep=0.005)
s.tube((0, 11.2, -0.5), (0, 11.45, -0.62), 0.16, 0.07, sides=12, mat=RUST, lods=BOTH)
s.beam((0, 11.4, -0.62), (0, 11.4, 0), 0.04, 0.04, RUST, lods=NEAR)
s.tube((0, 11.17, -0.49), (0, 11.23, -0.515), 0.12, sides=12, mat="lamp_glow", tint=(1, 0.95, 0.8))
s.lamp((0, 11.0, -0.75), 24.0, 0xFFD9A0)
s.pop()

# --- Autos: la cola --------------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c14")
s.push(5.55, G, -2.9, math.pi - 0.04)
car(s, "sedan", seed=41, doors=(("l", 0.95),), glass=0.6)
s.pop()
s.push(5.7, 0.06, -9.3, math.pi + 0.05)
car(s, "pickup", (0.74, 0.26, 0.17), seed=43, glass=0.7)
crate(s, 0.35, 0.62, 1.1, (0.7, 0.5, 0.6), 0.2, solid=True)
crate(s, -0.38, 0.62, 1.8, (0.6, 0.62, 0.55), -0.1, solid=True)
suitcase(s, -0.4, 0.62, 1.05, 0.5, (0.6, 0.24, 0.42), (0.34, 0.40, 0.36))
s.pop()
s.chunk("c15")
s.push(4.9, 0.05, -15.4, math.pi + 0.22)
car(s, "wagon", (0.86, 0.70, 0.36), seed=45, doors=(("l", 1.0), ("r", 0.8)), load=True, glass=0.4)
s.pop()
suitcase(s, 2.2, 0.05, -14.5, 0.6, (0.62, 0.2, 0.42), (0.40, 0.26, 0.20))
s.push(-8.6, 0.04, -15.4, 1.05)
car(s, "sedan", wreck=True, seed=47, doors=(("r", 0.7),))
s.pop()
# Bidones vacíos: los fueron dejando los que venían a pie.
for k in range(7):
    x, z = 2.05 + 0.34 * (k % 3) + R.uniform(-.08, .08), -5.2 + 0.36 * (k // 3) + R.uniform(-.06, .06)
    s.push(x - 0.6, G + 0.02, z, R.uniform(0, 3), math.pi / 2 if k in (2, 5) else 0.0)
    c = R.choice([(0.74, 0.22, 0.14), (0.34, 0.44, 0.30), (0.88, 0.80, 0.40)])
    s.box((0, 0.17 if k not in (2, 5) else 0.0, 0 if k not in (2, 5) else -0.08), (0.30, 0.34, 0.16), PAINT, c, NEAR, step=2)
    s.pop()

# --- Atrás: tanques, contenedor, alambrado --------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c16")
s.push(-5.2, 0, 19.3, math.pi / 2 + 0.05)
for z in (-1.35, 1.35):
    s.box((0, 0.28, z), (1.7, 0.75, 0.32), "concrete_mossy", lods=BOTH, step=0.8)
    s.solid((0, 0.5, z), (1.7, 1.2, 0.34))
s.tube((0, 1.55, -2.1), (0, 1.55, 2.1), 0.98, sides=26, mat=RUST, tint=(1.0, 0.95, 0.9), caps=False, rows=3)
for sz in (-1, 1):
    s.tube((0, 1.55, sz * 2.1), (0, 1.55, sz * 2.28), 0.98, 0.70, sides=26, mat=RUST, tint=(0.95, 0.9, 0.86), caps=False)
    s.tube((0, 1.55, sz * 2.28), (0, 1.55, sz * 2.36), 0.70, 0.30, sides=26, mat=RUST, tint=(0.9, 0.86, 0.82))
for z in (-2.08, -0.7, 0.7, 2.08):
    s.tube((0, 1.55, z - 0.03), (0, 1.55, z + 0.03), 0.995, sides=26, mat=RUST, tint=(0.72, 0.66, 0.62), lods=NEAR)
s.tube((0, 2.5, 0.2), (0, 2.72, 0.2), 0.26, sides=14, mat=RUST)
s.tube((-0.75, 0.95, -1.9), (-0.75, 0.25, -1.9), 0.035, sides=8, mat=RUST, lods=NEAR)
s.tube((-0.75, 0.25, -1.9), (-2.8, 0.12, -2.4), 0.035, sides=8, mat=RUST, lods=NEAR)
s.solid((0, 1.55, 0), (1.75, 1.75, 4.6))
s.pop()
for x, z, lying in ((-1.8, 18.6, None), (-1.2, 18.9, None), (-1.7, 19.3, None), (-9.4, 18.4, 0.7), (7.6, 14.4, None), (8.2, 14.0, None), (-10.4, 14.2, 2.1), (9.2, 1.8, None)):
    s.drum(x, z, lying=lying, mat=RUST if R.random() < 0.45 else PAINT, tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6), (0.5, 0.56, 0.42)]))
s.chunk("c17")
s.push(7.2, 0.02, 18.9, math.pi / 2 - 0.10)
container(s, (0.72, 0.34, 0.20), doors=(2.0, 1.25), seed=51, rust=0.24)
s.spot((-0.2, 0.17, 2.35), 0.0, grade=0)
crate(s, 0.7, 0.17, 0.6, (0.7, 0.55, 0.7), 0.1)
s.pop()
pallet(s, 0.9, 17.4, 3, 0.2)
s.chunk("c18")
for k in range(9):
    a = math.radians(196 + 8.5 * k) if k < 5 else math.radians(142 - 9 * (k - 5))
    x, z = math.sin(a) * 23.2, -math.cos(a) * 23.2
    s.beam((x, -0.3, z), (x + R.uniform(-0.12, 0.12), 1.25, z + R.uniform(-0.1, 0.1)), 0.10, 0.10, "timber_dark")
    s.solid((x, 0.6, z), (0.14, 1.3, 0.14))
    if k not in (0, 5):
        for y in (0.4, 0.8, 1.15):
            s.tube((prev_x, y, prev_z), (x, y - R.uniform(0, 0.05), z), 0.005, sides=4, mat=RUST, caps=False, lods=NEAR)
    prev_x, prev_z = x, z

# --- Pasada de detalle: pilar de ruta, chimenea, marquesina y vida del parador ----------------------------------------------
# Pilar de identidad a la izquierda, en espejo del cartel de NAFTA de la derecha.
s.chunk("c19")
s.push(-12.8, 0, -18.6, 0.10)
for x in (-1.32, 1.32):
    s.tube((x, -0.4, 0), (x, 8.35, 0), 0.16, 0.12, sides=12, mat=RUST, tint=(0.92, 0.84, 0.76), rows=5)
    s.solid((x, 4.1, 0), (0.34, 8.5, 0.34))
for k in range(5):
    y0 = 1.0 + 1.38 * k
    s.beam((-1.24, y0, 0.0), (1.24, y0 + (1.15 if k % 2 == 0 else -1.15), 0.0), 0.05, 0.07, RUST, lods=BOTH)
s.box((0, 0.10, 0), (3.6, 0.5, 1.4), "concrete_mossy", (0.88, 0.88, 0.84), BOTH, step=0.9)
s.solid((0, 0.12, 0), (3.6, 0.52, 1.4))
# Tablero principal: ESTACION, y abajo CAFE / TALLER.
s.box((0, 7.55, 0), (4.9, 1.62, 0.30), PAINT, (0.16, 0.34, 0.52), BOTH, step=0.9)
s.solid((0, 7.55, 0), (4.96, 1.68, 0.34))
for z in (-0.156, 0.156):
    s.box((0, 8.24, z), (4.86, 0.16, 0.012), PAINT, CREAM, BOTH, step=1.5)
    s.box((0, 6.86, z), (4.86, 0.14, 0.012), PAINT, RED, BOTH, step=1.5)
    letters(s, "ESTACION", (0, 7.55, z * 1.03), 0.62, wide=0.40, thick=0.17, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.016, lods=BOTH, facing=-1 if z < 0 else 1)
s.box((0, 5.86, 0), (2.3, 1.02, 0.18), PAINT, (0.64, 0.22, 0.14), BOTH, step=0.8)
s.solid((0, 5.86, 0), (2.26, 1.05, 0.22))
for bx in (-1.23, 1.23):
    s.box((bx, 5.86, 0), (0.16, 0.10, 0.22), RUST, lods=NEAR)
for z in (-0.096, 0.096):
    letters(s, "CAFE TALLER", (0, 5.86, z * 1.04), 0.24, wide=0.145, thick=0.16, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.008, lods=BOTH, facing=-1 if z < 0 else 1)
for x in (-2.5, 2.5):
    s.box((x, 7.55, 0), (0.09, 1.7, 0.36), RUST, lods=BOTH, step=2)
s.tube((0, 8.4, 0.0), (0, 9.15, 0.0), 0.07, sides=8, mat=RUST)
s.tube((0, 9.15, 0), (0, 9.26, 0), 0.28, 0.10, sides=14, mat=RUST)
s.tube((0, 9.21, 0), (0, 9.27, 0), 0.18, 0.06, sides=14, mat="lamp_glow", tint=(1, 0.94, 0.78))
s.lamp((0, 9.2, 0.0), 20.0, 0xFFD9A0)
s.pop()
# Chimenea de ladrillo y caños de ventilación sobre el techo de la tienda.
s.chunk("c20")
s.push(-6.9, ROOF, 13.7)
s.box((0, 1.05, 0), (0.84, 2.1, 0.84), "brick_red", (0.76, 0.72, 0.68), BOTH, step=0.45)
s.box((0, 2.17, 0), (1.02, 0.16, 1.02), "concrete_mossy", (0.80, 0.80, 0.76), BOTH, step=0.8)
s.tube((0, 2.2, 0), (0, 2.75, 0), 0.22, 0.16, sides=14, mat="metal_rust", tint=(0.62, 0.55, 0.5))
s.tube((0, 2.75, 0), (0, 2.86, 0), 0.36, 0.28, sides=14, mat="metal_rust")
s.solid((0, 1.05, 0), (0.88, 2.1, 0.88))
s.pop()
for px, pz, ph in ((-7.9, 8.6, 0.9), (3.9, 12.7, 1.15), (-1.4, 14.1, 0.75)):
    s.push(px, ROOF, pz)
    s.tube((0, 0, 0), (0, ph + 0.45, 0), 0.10, 0.08, sides=10, mat="metal_rust")
    s.tube((0, ph + 0.42, 0), (0, ph + 0.62, 0), 0.10, 0.20, sides=12, mat="metal_rust")
    s.tube((0, ph + 0.62, 0), (0, ph + 0.68, 0), 0.18, 0.03, sides=12, mat="metal_rust")
    s.solid((0, 0.5, 0), (0.22, 1.0, 0.22))
    s.pop()
# Antena y cableado entre el techo y la marquesina; cartel CAFE sobre la fachada de la tienda.
s.tube((-3.9, ROOF, 9.0), (-3.9, ROOF + 4.6, 9.0), 0.032, 0.018, sides=8, mat="metal_rust")
for k in range(5):
    s.beam((-4.5 + 0.05 * k, ROOF + 3.6 + 0.18 * k, 9.0), (-3.3 - 0.05 * k, ROOF + 3.6 + 0.18 * k, 9.0), 0.015, 0.015, RUST, lods=NEAR)
s.chunk("c21")
s.push(X0 + 2.55, 3.13, Z0 - 0.17, 0.0)
s.box((0, 0, 0), (2.05, 0.52, 0.05), PAINT, (0.64, 0.22, 0.14), BOTH, step=0.9)
letters(s, "CAFE", (0, 0, -0.032), 0.34, wide=0.25, thick=0.17, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.010, lods=BOTH)
s.pop()
# Cuatro brazos con lampara bajo la marquesina.
for lx, lz in ((-4.9, -4.7), (4.9, -4.7), (-4.9, -0.7), (4.9, -0.7)):
    s.tube((lx, LOW + 0.02, lz), (lx, LOW - 0.32, lz), 0.045, 0.025, sides=8, mat=RUST, lods=NEAR)
    s.tube((lx, LOW - 0.40, lz), (lx, LOW - 0.32, lz), 0.20, 0.07, sides=14, mat=RUST, lods=NEAR)
    s.tube((lx, LOW - 0.40, lz), (lx, LOW - 0.36, lz), 0.16, 0.05, sides=14, mat="lamp_glow", tint=(1, 0.94, 0.82), lods=NEAR)
s.lamp((-4.9, LOW - 0.45, -4.7), 11.0, 0xFFCF8C)
s.lamp((4.9, LOW - 0.45, -0.7), 11.0, 0xFFCF8C)
# Vending vieja junto a la tienda y depósito del parador.
s.push(X0 + 1.25, 0.0, Z0 - 0.50, 0.0)
s.box((0, 0.90, 0), (0.92, 1.80, 0.72), PAINT, (0.30, 0.48, 0.56), BOTH, step=0.7)
s.box((0, 1.35, -0.37), (0.74, 0.86, 0.02), "glass_dirty", (1, 1, 1), NEAR)
for k in range(4):
    s.box((-0.26 + 0.17 * k, 1.14, -0.40), (0.11, 0.26, 0.045), PAINT, R.choice([(0.72, 0.26, 0.18), (0.86, 0.76, 0.44), (0.30, 0.46, 0.40)]), NEAR)
s.box((0, 0.44, -0.37), (0.76, 0.34, 0.03), RUST, (0.42, 0.40, 0.38), NEAR)
s.box((0, 0.75, -0.37), (0.32, 0.16, 0.02), RUST, (0.14, 0.14, 0.14), NEAR)
s.solid((0, 0.9, 0), (0.94, 1.8, 0.74))
s.pop()
# Pallets, cajones, tambores y cubiertas en el fondo izquierdo.
pallet(s, -9.4, 17.1, 3, 0.25)
crate(s, -9.4, 0.42, 17.12, (0.9, 0.62, 0.72), 0.15, (0.68, 0.60, 0.48))
crate(s, -9.36, 1.04, 17.15, (0.66, 0.46, 0.58), -0.1, (0.56, 0.52, 0.44))
crate(s, -10.2, 0.0, 17.8, (0.72, 0.55, 0.62), 0.4, (0.74, 0.66, 0.52))
s.drum(-8.3, 17.9, mat=PAINT, tint=(0.70, 0.36, 0.26))
s.drum(-7.25, 17.35, lying=0.4, mat=RUST)
tyres(s, -8.2, 16.0, 4)
tyres(s, -7.45, 16.0, 2)
# Postes de banquina y una pila de neumáticos viejos frente al playón.
for px, pz in ((-15.6, -19.8), (-9.0, -22.2), (9.4, -21.8), (16.6, -19.6), (20.5, -13.4)):
    s.push(px, 0, pz, R.uniform(-0.1, 0.1))
    s.beam((0, -0.3, 0), (0, 1.15, 0), 0.12, 0.12, "timber_dark")
    s.box((0, 0.92, -0.055), (0.16, 0.22, 0.02), PAINT, (0.94, 0.86, 0.42), NEAR)
    s.box((0, 0.92, -0.07), (0.07, 0.11, 0.02), PAINT, (0.70, 0.18, 0.14), NEAR)
    s.solid((0, 0.55, 0), (0.16, 1.1, 0.16))
    s.pop()
tyres(s, 18.4, -16.4, 4)
tyres(s, 19.0, -17.1, 2)

stretch(s)
s.save(OUT, DATA, "estación de servicio")
