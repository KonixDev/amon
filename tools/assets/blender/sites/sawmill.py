"""Aserradero: galpón abierto con la sierra parada a mitad de un tronco, carro sobre rieles, montañas de troncos, grúa de palos,
camión cargado, elevador de aserrín con su tolva y la casilla de herramientas clavada por afuera.

    blender -b --factory-startup -P sawmill.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_monte import (CANVAS, CUT, DARK, IRON, PAINT, PLANK, cable, chair, chest, deck, dry_tree, hue, log, log_stack, lying, mound, painted, plank_wall,
                         rail, roof_solid, stump, table, tin, tin_roof, tyre)
from parts_rock import coil, lathe, stone

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("sawmill", seed=61)
R = s.rng
FRESH, DUST, STEEL = (1.0, 0.80, 0.56), (1.0, 0.90, 0.58), (1.0, 0.95, 0.90)

# --- Galpón: x de -6,5 a 6,5 y z de 1 a 10; la cumbrera corre a lo ancho --------------------------------------------------------------------
s.chunk("c00")
X0, X1, Z0, Z1, EAVE, RIDGE = -6.5, 6.5, 1.0, 10.0, 4.2, 6.6
MID, HALF = (Z0 + Z1) / 2, (Z1 - Z0) / 2
SLOPE = (RIDGE - EAVE) / HALF
for i in range(4):
    x = lerp(X0, X1, i / 3)
    for z in (Z0, Z1):
        s.tube((x, -0.3, z), (x, EAVE, z), 0.19, 0.16, sides=9, mat="bark_log", tint=(0.9, 0.85, 0.8), caps=False)
        s.solid((x, EAVE / 2, z), (0.34, EAVE, 0.34))
        for e in (-1, 1):
            if X0 <= x + e <= X1:
                s.beam((x, EAVE - 0.95, z), (x + e * 0.9, EAVE - 0.05, z), 0.10, 0.12, DARK, lods=BOTH if z == Z0 else NEAR)
    s.beam((x, EAVE + 0.08, Z0 - 0.3), (x, EAVE + 0.08, Z1 + 0.3), 0.15, 0.22, DARK)
    s.beam((x, EAVE + 0.1, MID), (x, RIDGE - 0.1, MID), 0.13, 0.15, DARK)
    for e in (-1, 1):
        s.beam((x, EAVE + 0.15, MID + e * 0.2), (x, RIDGE - SLOPE * 2.2 - 0.1, MID + e * 2.2), 0.10, 0.12, DARK, lods=NEAR)
        s.beam((x, RIDGE - 0.06, MID), (x, EAVE - 0.28, MID + e * (HALF + 0.42)), 0.12, 0.18, DARK)
for i in range(6):
    x = lerp(X0, X1, (i + 0.5) / 6)
    for e in (-1, 1):
        s.beam((x, RIDGE - 0.04, MID), (x, EAVE - 0.26, MID + e * (HALF + 0.42)), 0.07, 0.12, DARK, lods=NEAR)
for z in (Z0, Z1):
    s.beam((X0 - 0.3, EAVE - 0.02, z), (X1 + 0.3, EAVE - 0.02, z), 0.15, 0.20, DARK)
OVER = HALF + 0.55
for e in (-1, 1):
    for t in (0.04, 0.35, 0.66, 0.96):
        q = OVER * t
        s.beam((X0 - 0.35, RIDGE + 0.09 - SLOPE * q, MID + e * q), (X1 + 0.35, RIDGE + 0.09 - SLOPE * q, MID + e * q), 0.07, 0.07, DARK, lods=NEAR)
    tin_roof(s, (X0 - 0.45, RIDGE + 0.15, MID), (X1 - X0 + 0.9, 0, 0), (0, -SLOPE * OVER, e * OVER), rust=0.7, width=0.93, length=2.6, skip=((3, 0), (3, 1), (10, 1)) if e < 0 else ((12, 1), (13, 1), (6, 0)))
for i in range(8):
    for e in (-1, 1):
        tin(s, (X0 - 0.48 + 1.74 * i, RIDGE + 0.23, MID), (0, -0.12, e * 0.24), (1.80, 0, 0), "corrugated_grey", s.tint(0.1, 0.8))
roof_solid(s, (0, MID), X1 - X0 + 0.8, OVER, RIDGE - SLOPE * OVER, RIDGE, steps=5, thick=0.22)
plank_wall(s, (X0, Z1 - 0.05), (X1, Z1 - 0.05), -0.05, EAVE - 0.1, [(1.6, 1.3, 3.2, 2.4), (9.2, -0.05, 10.8, 2.5)], base=0.95, wide=0.26)
for i in range(4):
    s.beam((X0, 0.8 + i * 1.0, Z1 + 0.02), (X0 + 1.55 if i in (1,) else X0 + 9.0, 0.8 + i * 1.0, Z1 + 0.02), 0.05, 0.10, DARK, lods=NEAR)

# --- La sierra, el carro y el motor -----------------------------------------------------------------------------------------------------------------
s.chunk("c01")
RZ = 3.45
for i in range(21):
    x = -13.6 + i * 0.96
    s.box((x, 0.03, RZ + R.uniform(-0.05, 0.05)), (0.20, 0.13, R.uniform(1.35, 1.6)), "wood_sleeper", lods=BOTH if i % 2 == 0 else NEAR, step=2, skip=("-y",))
for z in (RZ - 0.45, RZ + 0.45):
    s.box((-4.0, 0.12, z), (20.2, 0.03, 0.11), IRON, STEEL, NEAR, step=4)
    s.box((-4.0, 0.16, z), (20.2, 0.08, 0.05), IRON, STEEL, BOTH, step=4)
s.solid((-4.0, 0.06, RZ), (20.2, 0.12, 1.3))
s.box((6.3, 0.42, RZ), (0.28, 0.7, 1.4), DARK, lods=BOTH, step=2)
s.solid((6.3, 0.42, RZ), (0.28, 0.75, 1.4))
# Carro: bastidor sobre ruedas, con los topes que sujetan el tronco a medio cortar.
for z in (RZ - 0.42, RZ + 0.36):
    s.box((-2.1, 0.45, z), (5.2, 0.17, 0.13), DARK, lods=BOTH, step=3)
for x in (-4.4, -2.9, -1.4, 0.2):
    s.box((x, 0.58, RZ - 0.04), (0.16, 0.12, 1.05), DARK, lods=NEAR, step=2)
    s.box((x, 0.98, RZ - 0.50), (0.12, 0.78, 0.10), IRON, (0.9, 0.85, 0.8), BOTH, step=2)
    s.beam((x, 0.62, RZ - 0.92), (x, 1.3, RZ - 0.54), 0.06, 0.06, IRON, lods=NEAR)
for x in (-4.1, -0.2):
    for z in (RZ - 0.45, RZ + 0.45):
        s.tube((x, 0.36, z - 0.05), (x, 0.36, z + 0.05), 0.17, sides=12, mat=IRON, lods=BOTH)
log(s, (-4.75, 1.05, RZ - 0.02), (0.75, 1.05, RZ - 0.02), 0.41, 14, (1, 0.96, 0.9), taper=0.97)
s.solid((-2.0, 0.36, RZ - 0.05), (5.5, 0.5, 1.1))
s.solid((-2.0, 1.02, RZ - 0.05), (5.5, 0.86, 0.82))
# Mesa de la sierra y disco.
SX, SY, BZ = 0.55, 1.02, RZ + 0.27
for x in (-0.6, 2.5):
    for z in (RZ + 0.72, RZ + 1.55):
        s.box((x, 0.42, z), (0.17, 0.90, 0.17), DARK, lods=BOTH, step=2)
for z in (RZ + 0.72, RZ + 1.55):
    s.box((0.95, 0.84, z), (3.5, 0.16, 0.16), DARK, lods=BOTH, step=2)
for i in range(5):
    s.box((0.95, 0.945, RZ + 0.72 + i * 0.205), (3.6, 0.045, 0.195), PLANK, hue(s, 0.12, FRESH), NEAR, step=2)
s.box((0.95, 0.945, RZ + 1.13), (3.6, 0.045, 1.0), PLANK, FRESH, FAR)
s.solid((0.95, 0.48, RZ + 1.13), (3.6, 0.96, 1.05))
BLADE = (1.0, 0.93, 0.86)
s.tube((SX, SY, BZ - 0.006), (SX, SY, BZ + 0.006), 0.74, sides=36, mat=IRON, tint=BLADE)
s.tube((SX, SY, BZ - 0.03), (SX, SY, BZ + 0.03), 0.16, sides=14, mat=IRON, tint=(0.7, 0.65, 0.6), lods=NEAR)
for i in range(36):
    a, b = 2 * math.pi * i / 36, 2 * math.pi * (i + 0.75) / 36
    p = [Vector((SX + math.cos(q) * r, SY + math.sin(q) * r, BZ)) for q, r in ((a, 0.735), (b, 0.735), (a + 0.02, 0.81))]
    for e in (-1, 1):
        s.poly([v + Vector((0, 0, e * 0.005)) for v in p], (0, 0, e), [(v.x * UV, v.y * UV) for v in p], IRON, BLADE, NEAR)
# Disco de sierra circular (r=0,74..0,81) en dos cajas cruzadas inscritas.
s.solid((SX, SY, BZ), (0.74, 1.44, 0.08))
s.solid((SX, SY, BZ), (1.44, 0.74, 0.08))
s.tube((SX, SY - 0.02, BZ), (SX, SY - 0.02, RZ + 2.2), 0.045, sides=9, mat=IRON)
for z in (RZ + 0.62, RZ + 1.75):
    s.box((SX, SY - 0.07, z), (0.24, 0.2, 0.14), IRON, lods=NEAR)
s.tube((SX, SY - 0.02, RZ + 1.98), (SX, SY - 0.02, RZ + 2.16), 0.30, sides=18, mat=PAINT, tint=(0.45, 0.42, 0.40))
# Motor de un cilindro con dos volantes, y la correa.
EX, EZ = 4.7, RZ + 2.07
s.box((EX, 0.2, EZ + 0.55), (1.9, 0.55, 1.0), "concrete_mossy", lods=BOTH, step=1)
s.box((EX - 0.05, 0.72, EZ + 0.55), (0.75, 0.52, 0.55), PAINT, (0.34, 0.46, 0.38), BOTH, step=1)
s.tube((EX + 0.3, 0.82, EZ + 0.55), (EX + 1.0, 0.82, EZ + 0.55), 0.24, sides=14, mat=PAINT, tint=(0.34, 0.46, 0.38))
for k in range(4):
    s.tube((EX + 0.42 + k * 0.15, 0.82, EZ + 0.55), (EX + 0.46 + k * 0.15, 0.82, EZ + 0.55), 0.29, sides=14, mat=IRON, lods=NEAR)
s.tube((EX - 0.1, 0.95, EZ - 0.12), (EX - 0.1, 0.95, EZ + 1.15), 0.05, sides=8, mat=IRON)
for z in (EZ, EZ + 1.1):
    s.push(EX - 0.1, 0.95, z, 0, math.pi / 2)
    lathe(s, [(0.50, -0.07), (0.60, -0.07), (0.60, 0.07), (0.50, 0.07), (0.50, -0.07)], IRON, 22, (0.85, 0.72, 0.62), BOTH, smooth=False)
    for i in range(5):
        a = 2 * math.pi * i / 5
        s.beam((0, 0, 0), (math.cos(a) * 0.52, 0, math.sin(a) * 0.52), 0.06, 0.06, IRON, (0.85, 0.72, 0.62), NEAR)
    s.pop()
s.tube((EX + 0.75, 1.05, EZ + 0.55), (EX + 0.75, 5.9, EZ + 0.55), 0.055, sides=8, mat=IRON, caps=False)
s.solid((EX, 0.55, EZ + 0.55), (2.0, 1.1, 1.35))
for y0, y1 in ((SY + 0.28, 1.55), (SY - 0.32, 0.35)):
    s.beam((SX, y0, EZ), (EX - 0.1, y1, EZ), 0.13, 0.014, "timber_dark", (0.75, 0.55, 0.42), BOTH)
s.solid(((SX + EX) / 2 - 0.1, 0.95, EZ), (3.0, 0.9, 0.16), open=True)
mound(s, 1.5, 6.9, 1.7, 1.5, 0.80, "rock_quarry", DUST, seed=2.0, sides=16, rings=4)
mound(s, -0.6, 6.0, 0.8, 0.7, 0.28, "rock_quarry", DUST, seed=5.0, sides=12, rings=3, sharp=0.6, solid=False)

# Banco del afilador, el almuerzo sin tocar, y la pila de costaneros.
s.chunk("c02")
table(s, -3.9, 0, 9.35, 2.4, 0.75, 0.86, base=0.9)
s.push(-4.6, 0.86, 9.3, 0.3)
s.box((0, 0.09, 0), (0.42, 0.18, 0.2), PAINT, (0.62, 0.22, 0.16), NEAR)
s.pop()
s.push(-3.2, 0.885, 9.35, 0, 0, 0)
s.tube((0, 0, 0), (0, 0.008, 0), 0.34, sides=24, mat=IRON, tint=BLADE, lods=NEAR)
s.pop()
s.tube((-3.95, 0.86, 9.2), (-3.95, 1.12, 9.2), 0.045, sides=9, mat=PAINT, tint=(0.30, 0.42, 0.36), lods=NEAR)
chair(s, -4.2, 0, 8.5, math.pi - 0.3, fallen=True)
s.tube((-5.5, 0, 9.2), (-5.5, 0.85, 9.2), 0.26, sides=14, mat=IRON)
s.solid((-5.5, 0.43, 9.2), (0.5, 0.86, 0.5))
for i in range(16):
    k = i // 4
    y = 0.07 + 0.13 * k
    z = 7.6 + (i % 4) * 0.27 + (k % 2) * 0.12
    d = R.uniform(-0.2, 0.2)
    s.box((-5.0 + d, y, z), (2.7, 0.10, 0.24), "bark_log", s.tint(0.15, 0.95), BOTH if k == 3 or i % 4 == 0 else NEAR, step=3)
s.solid((-5.0, 0.28, 8.05), (2.8, 0.56, 1.15))
s.lantern(0.3, 3.35, 5.3, reach=17.0)

# --- Elevador de aserrín, cortado por el medio, y la tolva -----------------------------------------------------------------------------------------------
s.chunk("c03")
LZ = 6.4


def elevator(a, b, legs=()):
    """Un pedazo de la cinta entre dos puntos: cajón de tablas con paletas."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    side = d.cross(Vector((0, 1, 0))).normalized()
    up = side.cross(d).normalized()
    s.beam(a, b, 0.72, 0.05, DARK, (0.8, 0.7, 0.6))
    for e in (-1, 1):
        s.beam(a + side * e * 0.39 + up * 0.10, b + side * e * 0.39 + up * 0.10, 0.045, 0.34, PLANK, hue(s, 0.1, 0.95))
    n = int((b - a).length / 0.55)
    for i in range(n):
        c = a.lerp(b, (i + 0.5) / n) + up * 0.08
        s.beam(c - side * 0.34, c + side * 0.34, 0.05, 0.12, PLANK, hue(s, 0.1, 0.8), NEAR)
    for t in legs:
        c = a.lerp(b, t)
        for e in (-1, 1):
            s.beam(c + side * e * 0.44, Vector((c.x, -0.1, c.z)) + side * e * 0.62, 0.11, 0.11, DARK)
        s.beam(Vector((c.x, c.y * 0.45, c.z)) - side * 0.52, Vector((c.x, c.y * 0.45, c.z)) + side * 0.52, 0.07, 0.10, DARK, lods=NEAR)


A, B = Vector((2.3, 0.32, LZ)), Vector((10.5, 6.05, LZ))
line = lambda x: A.lerp(B, (x - A.x) / (B.x - A.x))
elevator(A, line(6.75), (0.55, 0.96))
elevator(line(8.75), B, (0.10,))
n = 9
for i in range(n):
    x = lerp(2.3, 6.75, (i + 0.5) / n)
    y = line(x).y
    s.solid((x, y - 0.10, LZ), (4.45 / n + 0.02, 0.36, 0.82))
for x in (line(4.75), line(6.57)):
    for e in (-1, 1):
        s.solid((x.x, x.y / 2, LZ + e * 0.55), (0.14, x.y, 0.16))
for i in range(3):
    x = lerp(8.75, 10.5, (i + 0.5) / 3)
    s.solid((x, line(x).y - 0.05, LZ), (0.6, 0.5, 0.82))
for e in (-1, 1):
    s.solid((8.92, 2.3, LZ + e * 0.55), (0.14, 4.6, 0.16))
s.tube((10.5, 6.08, LZ - 0.42), (10.5, 6.08, LZ + 0.42), 0.16, sides=12, mat=IRON)
# El pedazo que cayó quedó acostado al costado.
s.push(8.0, 0.0, 8.75, 0.35)
elevator((-1.1, 0.14, 0), (1.2, 0.42, 0.1))
s.solid((0.05, 0.26, 0.05), (2.4, 0.5, 0.84))
s.pop()
s.chunk("c04")
HX0, HX1, HZ0, HZ1, HB, HT, FILL = 10.0, 12.7, 4.95, 7.6, 3.45, 5.25, 4.55
for x in (HX0 + 0.05, HX1 - 0.05):
    for z in (HZ0 + 0.05, HZ1 - 0.05):
        s.beam((x, -0.3, z), (x, HT, z), 0.20, 0.20, DARK)
        s.solid((x, HB / 2, z), (0.22, HB, 0.22))
for z in (HZ0 + 0.05, HZ1 - 0.05):
    for a, b in ((HX0, HX1), (HX1, HX0)):
        s.beam((a, 0.4, z + 0.06 * (a < b)), (b, 3.2, z + 0.06 * (a < b)), 0.06, 0.13, DARK)
for x in (HX0 + 0.05, HX1 - 0.05):
    s.beam((x, 0.4, HZ0), (x, 3.2, HZ1), 0.06, 0.13, DARK)
WALL = dict(base=(1.0, 0.88, 0.72), trim=None, wide=0.24, thick=0.045)
plank_wall(s, (HX0, HZ0), (HX1, HZ0), HB, 4.98, top=lambda x: 4.98 + (0.28 if x < 0.55 or x > 2.3 else 0.0), **WALL)
plank_wall(s, (HX0, HZ1), (HX1, HZ1), HB, HT, **WALL)
plank_wall(s, (HX0, HZ0), (HX0, HZ1), HB, HT, **WALL)
plank_wall(s, (HX1, HZ0), (HX1, HZ1), HB, HT, **WALL)
for y in (HB + 0.1, HT - 0.45):
    for z in (HZ0 - 0.06, HZ1 + 0.06):
        s.beam((HX0 - 0.08, y, z), (HX1 + 0.08, y, z), 0.08, 0.14, DARK, lods=BOTH if y < 4 else NEAR)
    for x in (HX0 - 0.06, HX1 + 0.06):
        s.beam((x, y, HZ0 - 0.08), (x, y, HZ1 + 0.08), 0.08, 0.14, DARK, lods=BOTH if y < 4 else NEAR)
# Embudo.
CX, CZ = (HX0 + HX1) / 2, (HZ0 + HZ1) / 2
for e, axis in ((-1, 0), (1, 0), (-1, 1), (1, 1)):
    hx, hz = (HX1 - HX0) / 2, (HZ1 - HZ0) / 2
    if axis:
        p = [(CX - hx, HB, CZ + e * hz), (CX + hx, HB, CZ + e * hz), (CX + 0.3, 2.35, CZ + e * 0.3), (CX - 0.3, 2.35, CZ + e * 0.3)]
        n_ = (0, -0.8, e)
        uv = [(q[0] * UV, q[1] * UV * 1.6) for q in p]
    else:
        p = [(CX + e * hx, HB, CZ - hz), (CX + e * hx, HB, CZ + hz), (CX + e * 0.3, 2.35, CZ + 0.3), (CX + e * 0.3, 2.35, CZ - 0.3)]
        n_ = (e, -0.8, 0)
        uv = [(q[2] * UV, q[1] * UV * 1.6) for q in p]
    s.poly(p, n_, uv, PLANK, (0.92, 0.80, 0.66))
s.tube((CX, 1.75, CZ), (CX, 2.45, CZ), 0.26, 0.40, sides=12, mat=IRON, caps=False)
s.solid((CX, 2.9, CZ), (1.5, 1.1, 1.5))
mound(s, CX, CZ, 1.45, 1.35, 1.35, "rock_quarry", DUST, seed=8.0, sides=16, rings=4)
# El aserrín que quedó arriba tapa a medias la caja.
s.box((CX, FILL - 0.06, CZ), (HX1 - HX0 - 0.06, 0.10, HZ1 - HZ0 - 0.06), "rock_quarry", DUST, BOTH, step=0.7, skip=("-y",))
s.solid((CX, FILL - 0.35, CZ), (HX1 - HX0 - 0.05, 0.70, HZ1 - HZ0 - 0.05))
mound(s, HX0 + 0.62, HZ1 - 0.65, 0.62, 0.62, 0.55, "rock_quarry", DUST, seed=12.0, sides=12, rings=3, solid=False, y=FILL)
mound(s, HX1 - 0.5, HZ0 + 0.55, 0.45, 0.45, 0.22, "rock_quarry", DUST, seed=14.0, sides=10, rings=2, solid=False, y=FILL, lods=NEAR)
# Pasarela delante de la tolva: se llega saltando desde la punta de la pila.
WY = 4.20
deck(s, HX0 - 0.1, HX1 + 0.1, 3.75, HZ0 - 0.08, WY, along="z", solid=0.16)
for x in (HX0 + 0.05, CX, HX1 - 0.05):
    s.beam((x, WY - 0.13, 3.75), (x, WY - 0.13, HZ0), 0.10, 0.15, DARK, lods=NEAR)
    s.beam((x, WY - 0.2, 3.85), (x, 3.0, HZ0), 0.09, 0.11, DARK)
rail(s, [(HX0 - 0.05, HZ0 - 0.1), (HX0 - 0.05, 3.80), (HX0 + 0.62, 3.80)], WY)
rail(s, [(HX1 - 0.62, 3.80), (HX1 + 0.05, 3.80), (HX1 + 0.05, HZ0 - 0.1)], WY)
s.beam((HX1 - 0.05, HT - 0.1, HZ1), (HX1 - 0.05, HT + 1.6, HZ1), 0.08, 0.08, DARK)
s.lantern(HX1 - 0.45, HT + 1.1, HZ1, arm=(0.4, 0.0), reach=18.0)

# --- Troncos: dos montañas ------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c05")
log_stack(s, 11.35, 0.95, 0.0, [5, 4, 3, 2, 1], 0.42, 5.0)
s.chunk("c06")
log_stack(s, -10.9, -1.55, math.pi / 2, [6, 5, 4, 3], 0.42, 5.4)
# Los que se resbalaron.
lying(s, (-6.9, -3.4), (-6.2, 0.9), 0.36)
lying(s, (7.7, -2.9), (8.3, 1.6), 0.33)

# --- Grúa de palos: el hito ----------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c07")
MX, MZ, MH = -6.6, -6.3, 11.4
WOOD = (0.92, 0.86, 0.80)
s.tube((MX, -0.3, MZ), (MX, MH, MZ), 0.25, 0.17, sides=10, mat="bark_log", tint=WOOD, rows=3)
s.solid((MX, 3.0, MZ), (0.5, 6.0, 0.5))
for fx, fz in ((-3.2, -9.3), (-2.9, -4.2)):
    top, foot = Vector((MX, MH - 0.5, MZ)), Vector((fx, 0.0, fz))
    s.tube(foot, top, 0.17, 0.13, sides=8, mat="bark_log", tint=WOOD, caps=False)
    s.box((fx, 0.12, fz), (0.7, 0.36, 0.7), "concrete_mossy", lods=BOTH, step=2)
    s.solid((fx, 0.15, fz), (0.7, 0.3, 0.7))
    for i in range(4):
        p = foot.lerp(top, (0.35 + i * 0.6) / top.y)
        s.solid((p.x, p.y, p.z), (0.40, 0.62, 0.40))
    s.beam((MX, 0.35, MZ), (fx, 0.30, fz), 0.16, 0.18, DARK)
    s.solid(((MX + fx) / 2, 0.24, (MZ + fz) / 2), (math.hypot(MX - fx, MZ - fz) - 0.5, 0.40, 0.18), math.atan2(-(fz - MZ), fx - MX))
TIP = Vector((-10.2, 9.4, -3.1))
heel = Vector((MX - 0.25, 1.15, MZ + 0.2))
s.tube(heel, TIP, 0.18, 0.12, sides=9, mat="bark_log", tint=WOOD)
for i in range(3):
    p = heel.lerp(TIP, (0.4 + i * 0.7) / (TIP.y - heel.y))
    s.solid((p.x, p.y, p.z), (0.5, 0.7, 0.5))
cable(s, (MX, MH - 0.2, MZ), TIP, 0.05, 0.022, 3, lods=BOTH)
cable(s, (MX, MH - 0.35, MZ), TIP - Vector((0, 0.15, 0)), 0.12, 0.018, 3)
for y in (MH - 0.25, MH - 0.6):
    s.tube((MX, y - 0.05, MZ), (MX, y + 0.05, MZ), 0.22, sides=10, mat=IRON, lods=NEAR)
s.tube((TIP.x, TIP.y - 0.3, TIP.z - 0.06), (TIP.x, TIP.y - 0.3, TIP.z + 0.06), 0.18, sides=12, mat=IRON)
HANG = Vector((TIP.x, 6.35, TIP.z))
s.tube(TIP - Vector((0.1, 0.3, 0)), HANG, 0.018, sides=5, mat=IRON, caps=False)
a_log, b_log = HANG + Vector((-2.1, -0.75, 0.55)), HANG + Vector((1.9, 0.05, -0.55))
log(s, a_log, b_log, 0.33, 11)
d_log = b_log - a_log
log_len, log_yaw = math.hypot(d_log.x, d_log.z), math.atan2(-d_log.z, d_log.x)
for i in range(3):
    p_log = a_log.lerp(b_log, (i + 0.5) / 3)
    s.solid((p_log.x, p_log.y, p_log.z), (log_len / 3 + 0.04, 0.64, 0.64), log_yaw)
for e in (-1, 1):
    s.beam(HANG, HANG + Vector((0.12 * e, -0.35, 0.36 * e)), 0.05, 0.05, IRON, lods=BOTH)
    s.beam(HANG + Vector((0.12 * e, -0.35, 0.36 * e)), HANG + Vector((0.05 * e, -0.75, 0.26 * e)), 0.05, 0.05, IRON, lods=NEAR)
# Malacate de mano.
s.push(MX + 0.35, 0, MZ - 0.75, 0.6)
for e in (-1, 1):
    s.beam((e * 0.42, 0, -0.25), (e * 0.42, 1.0, 0), 0.08, 0.09, DARK)
    s.beam((e * 0.42, 0, 0.25), (e * 0.42, 1.0, 0), 0.08, 0.09, DARK)
s.tube((-0.40, 0.85, 0), (0.40, 0.85, 0), 0.15, sides=12, mat=PLANK, tint=(0.8, 0.66, 0.5))
s.tube((-0.22, 0.85, 0), (0.22, 0.85, 0), 0.19, sides=12, mat=IRON, tint=(0.55, 0.52, 0.5), lods=NEAR)
s.tube((0.40, 0.85, 0), (0.62, 0.85, 0), 0.025, sides=6, mat=IRON, lods=NEAR)
s.beam((0.6, 0.85, 0), (0.6, 0.52, 0.18), 0.03, 0.03, IRON, lods=NEAR)
s.solid((0, 0.5, 0), (1.0, 1.0, 0.55))
s.pop()
s.tube((MX + 0.3, 0.98, MZ - 0.7), (MX + 0.05, MH - 0.6, MZ - 0.2), 0.014, sides=4, mat=IRON, caps=False, lods=NEAR)
s.lantern(MX + 0.6, 3.6, MZ, arm=(-0.5, 0.0), reach=14.0)

# --- Tablas estibadas, con listones entre camada y camada ------------------------------------------------------------------------------------------------------------
s.chunk("c08")


def lumber(x, z, yaw, wide, long, high, tone=FRESH):
    s.push(x, 0, z, yaw)
    for q in (-long * 0.36, 0, long * 0.36):
        s.box((0, 0.06, q), (wide, 0.14, 0.14), DARK, lods=NEAR, step=3)
    rows = int((high - 0.12) / 0.075)
    for k in range(rows):
        s.box((R.uniform(-0.02, 0.02), 0.155 + k * 0.075, R.uniform(-0.05, 0.05)), (wide, 0.045, long * R.uniform(0.97, 1.0)), PLANK, hue(s, 0.14, tone), NEAR, step=5)
    s.box((0, 0.06 + high / 2, 0), (wide - 0.12, high - 0.20, long - 0.12), DARK, (0.5, 0.42, 0.34), NEAR, step=5)
    s.box((0, 0.06 + high / 2, 0), (wide, high - 0.12, long), PLANK, [c * 0.8 for c in tone], FAR)
    s.solid((0, high / 2, 0), (wide, high, long))
    s.pop()


lumber(-0.9, -4.0, 0.06, 1.2, 3.6, 0.95)
lumber(0.55, -3.9, -0.03, 1.2, 3.6, 1.80)
lumber(-1.6, -9.3, 0.5, 1.2, 3.4, 0.60, (0.95, 0.80, 0.62))
lumber(3.0, 8.3, 0.0, 1.1, 2.6, 0.75)
for i in range(7):
    s.push(-2.9 + R.uniform(-0.3, 0.3), 0.03 + 0.03 * i, -6.4 + R.uniform(-0.3, 0.3), R.uniform(0, 3))
    s.box((0, 0, 0), (0.18, 0.035, 2.6), PLANK, hue(s, 0.14, FRESH), NEAR, step=3)
    s.pop()

# --- Camión con su carga ------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c09")
s.push(4.9, 0, -8.2, 0.10)
BLUE = (0.42, 0.58, 0.62)
for x in (-0.42, 0.42):
    s.box((x, 0.78, 0.4), (0.12, 0.20, 7.4), IRON, (0.6, 0.52, 0.48), BOTH, step=3)
for z, r in ((-2.75, 0.48), (1.55, 0.50), (2.75, 0.50)):
    for e in (-1, 1):
        flat = z < 0 and e < 0
        tyre(s, e * 0.95, r - (0.10 if flat else 0.02), z, r, 0.28 if z < 0 else 0.42, 0.0 if e > 0 else math.pi, hub_tint=(0.72, 0.68, 0.58))
    s.tube((-0.9, r, z), (0.9, r, z), 0.08, sides=8, mat=IRON, lods=NEAR)
# Trompa, guardabarros, parrilla.
s.box((0, 1.28, -2.85), (1.05, 0.62, 1.55), PAINT, BLUE, BOTH, step=0.6)
s.box((0, 1.64, -2.85), (0.80, 0.12, 1.5), PAINT, BLUE, BOTH, step=1)
s.box((0, 1.18, -3.66), (0.92, 0.72, 0.08), IRON, (0.8, 0.75, 0.7), BOTH, step=1)
for i in range(8):
    s.box((-0.35 + i * 0.10, 1.18, -3.71), (0.03, 0.62, 0.03), PAINT, (0.8, 0.8, 0.76), NEAR)
s.box((0, 0.66, -3.85), (2.1, 0.22, 0.12), IRON, (0.75, 0.7, 0.66), BOTH, step=2)
for e in (-1, 1):
    for (z0, y0), (z1, y1) in zip(((-3.55, 0.72), (-3.30, 1.08), (-2.75, 1.20), (-2.20, 1.05), (-1.85, 0.62)), ((-3.30, 1.08), (-2.75, 1.20), (-2.20, 1.05), (-1.85, 0.62))):
        s.beam((e * 0.86, y0, z0), (e * 0.86, y1, z1), 0.52, 0.04, PAINT, BLUE)
    s.tube((e * 0.78, 1.22, -3.72), (e * 0.78, 1.22, -3.42), 0.15, 0.10, sides=12, mat=PAINT, tint=(0.8, 0.8, 0.76), lods=NEAR)
    s.tube((e * 0.78, 1.22, -3.725), (e * 0.78, 1.22, -3.735), 0.12, sides=12, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
    s.box((e * 0.98, 0.55, -1.35), (0.28, 0.06, 1.0), IRON, lods=BOTH)
# Cabina: caja de abajo, parantes, techo y vidrios; la puerta del conductor quedó abierta.
s.box((0, 1.20, -1.30), (1.86, 0.80, 1.45), PAINT, BLUE, BOTH, step=0.8)
s.box((0, 2.46, -1.28), (1.86, 0.10, 1.55), PAINT, BLUE, BOTH, step=1)
for e in (-1, 1):
    s.beam((e * 0.88, 1.55, -2.02), (e * 0.86, 2.44, -1.86), 0.09, 0.09, PAINT, BLUE, BOTH)
    s.beam((e * 0.88, 1.55, -0.62), (e * 0.88, 2.44, -0.62), 0.10, 0.10, PAINT, BLUE, BOTH)
    if e > 0:
        s.poly([(e * 0.90, 1.6, -1.98), (e * 0.90, 1.6, -0.65), (e * 0.89, 2.42, -0.65), (e * 0.89, 2.42, -1.85)], (e, 0, 0), [(0, 0), (0.6, 0), (0.6, 0.4), (0, 0.4)], "glass_dirty")
s.box((0, 2.0, -0.60), (1.7, 0.9, 0.06), PAINT, BLUE, BOTH, step=1)
s.poly([(-0.84, 1.6, -2.03), (0.84, 1.6, -2.03), (0.82, 2.42, -1.87), (-0.82, 2.42, -1.87)], (0, 0, -1), [(0, 0), (0.8, 0), (0.8, 0.4), (0, 0.4)], "glass_dirty")
s.push(-0.95, 1.2, -1.98, 1.15)
s.box((-0.02, -0.02, 0.02), (0.05, 0.76, 0.05), PAINT, BLUE, NEAR)
s.box((-0.62, 0.0, 0), (1.22, 0.76, 0.06), PAINT, BLUE, BOTH, step=1)
s.solid((-0.62, 0.0, 0), (1.22, 0.76, 0.08))
s.pop()
s.box((0.1, 1.68, -0.85), (1.5, 0.16, 0.42), CANVAS, (0.5, 0.36, 0.26), NEAR)
s.push(-0.42, 1.86, -1.62, 0, -0.5)
lathe(s, [(0.19, -0.015), (0.215, 0.0), (0.19, 0.015), (0.17, 0.0), (0.19, -0.015)], DARK, 14, (0.5, 0.5, 0.5), NEAR)
s.pop()
# Trompa baja y guardabarros (hasta y=1,16) + capó central (hasta y=1,68).
s.solid((0, 0.68, -2.92), (2.10, 0.96, 1.75))
s.solid((0, 1.42, -2.88), (1.06, 0.52, 1.65))
# Cabina: parte baja sólida hasta antepecho, pared trasera y techo sólidos; ventanales/parabrisas permeables.
s.solid((0, 0.90, -1.30), (1.90, 1.40, 1.45))
s.solid((0, 2.00, -0.60), (1.86, 0.90, 0.12))
s.solid((0, 2.46, -1.28), (1.88, 0.12, 1.55))
s.solid((0, 2.00, -1.34), (1.88, 0.80, 1.36), open=True)
# Caja con estacas y troncos.
deck(s, -1.15, 1.15, -0.45, 4.15, 1.02, along="x", wide=0.24, solid=0)
s.solid((0, 0.62, 1.85), (2.3, 0.82, 4.6))
for z in (0.0, 1.3, 2.5, 3.8):
    for e in (-1, 1):
        s.beam((e * 1.12, 0.85, z), (e * 1.14, 2.15, z), 0.10, 0.10, DARK)
log_stack(s, 0, 1.95, 0.0, [3, 3, 2], 0.33, 5.0, y=1.02, posts=False)
s.pop()
lying(s, (3.9, -2.9), (6.9, -1.7), 0.31)

# --- Casilla de herramientas: la puerta está clavada; se entra por la ventana del costado -----------------------------------------------------------------------------------
s.chunk("c10")
KX0, KX1, KZ0, KZ1, KH, KF = -11.9, -7.6, 6.9, 10.3, 3.2, 0.14
TAR = (0.98, 0.82, 0.64)
s.box(((KX0 + KX1) / 2, KF / 2 - 0.08, (KZ0 + KZ1) / 2), (KX1 - KX0, KF + 0.14, KZ1 - KZ0), DARK, lods=BOTH, step=2, skip=("-y",))
s.solid(((KX0 + KX1) / 2, KF / 2 - 0.05, (KZ0 + KZ1) / 2), (KX1 - KX0, KF + 0.10, KZ1 - KZ0))
plank_wall(s, (KX0, KZ0), (KX1, KZ0), 0.0, KH + 0.32, base=TAR)
plank_wall(s, (KX0, KZ1), (KX1, KZ1), 0.0, KH, base=TAR)
plank_wall(s, (KX0, KZ0), (KX0, KZ1), 0.0, KH, top=lambda x: KH + 0.32 * (1 - x / 3.4), base=TAR)
plank_wall(s, (KX1, KZ0), (KX1, KZ1), 0.0, KH, [(1.1, 0.80, 2.25, 2.86)], top=lambda x: KH + 0.32 * (1 - x / 3.4), base=TAR)
for x in (KX0, KX1):
    for z in (KZ0, KZ1):
        s.box((x, KH / 2, z), (0.13, KH, 0.13), DARK, lods=BOTH, step=2)
tin_roof(s, (KX0 - 0.3, KH + 0.46, KZ0 - 0.35), (KX1 - KX0 + 0.6, 0, 0), (0, -0.42, 4.15), rust=0.8, width=0.96, length=2.2)
s.solid(((KX0 + KX1) / 2, KH + 0.22, (KZ0 + KZ1) / 2), (KX1 - KX0 + 0.5, 0.22, KZ1 - KZ0 + 0.6))
# La puerta clavada con tablas cruzadas y una advertencia pintada.
s.push(-9.7, 0, KZ0 - 0.05)
s.box((0, 1.12, 0), (1.05, 2.0, 0.05), PLANK, (0.72, 0.34, 0.26), BOTH, step=2)
for y, a in ((0.6, 0.10), (1.15, -0.14), (1.72, 0.06)):
    s.push(0, y, -0.05, 0, 0, a)
    s.box((0, 0, 0), (1.62, 0.19, 0.035), PLANK, hue(s, 0.1, FRESH), BOTH, step=2)
    s.pop()
for i in range(2):
    s.push(-1.25, 1.55, -0.02, 0, 0, 0.78 - i * 1.56)
    s.box((0, 0, 0), (0.62, 0.09, 0.012), PAINT, (0.72, 0.16, 0.12), NEAR)
    s.pop()
s.pop()
# Afuera, tablas para subir a la ventana; el postigo está en el pasto.
WZ = KZ0 + 1.67
for k in range(5):
    s.box((KX1 + 0.42, 0.045 + k * 0.08, WZ + R.uniform(-0.04, 0.04)), (0.62, 0.07, 1.5 - 0.03 * k), PLANK, hue(s, 0.13, FRESH), BOTH if k in (0, 4) else NEAR, step=2)
s.solid((KX1 + 0.42, 0.20, WZ), (0.62, 0.40, 1.45))
s.push(-6.3, 0.05, WZ + 1.3, 0.5, 0.04)
for i in range(4):
    s.box((-0.4 + i * 0.27, 0, 0), (0.26, 0.035, 1.9), PLANK, hue(s, 0.13, TAR), NEAR if i % 2 else BOTH, step=2)
s.pop()
# Adentro: banco bajo la ventana, tablero con herramientas, estante.
s.box((KX1 - 0.42, KF + 0.36, WZ), (0.46, 0.05, 1.5), PLANK, hue(s, 0.1, 0.9), BOTH, step=2)
for z in (-0.6, 0.6):
    s.box((KX1 - 0.42, KF + 0.17, WZ + z), (0.38, 0.34, 0.06), DARK, lods=NEAR)
s.solid((KX1 - 0.42, KF + 0.19, WZ), (0.46, 0.38, 1.5))
table(s, -9.9, KF, KZ1 - 0.42, 2.2, 0.62, 0.86, base=0.9)
s.box((-10.3, KF + 0.94, KZ1 - 0.4), (0.4, 0.16, 0.26), PAINT, (0.3, 0.4, 0.5), NEAR)
for i in range(4):
    s.tube((-9.7 + i * 0.2, KF + 0.86, KZ1 - 0.45), (-9.7 + i * 0.2, KF + 1.0 + 0.04 * (i % 2), KZ1 - 0.45), 0.05, sides=8, mat=PAINT, tint=R.choice([(0.7, 0.3, 0.2), (0.8, 0.75, 0.6), (0.35, 0.45, 0.4)]), lods=NEAR)


def crosscut(x, y, z, yaw):
    """Serrucho de dos manos colgado."""
    s.push(x, y, z, yaw)
    n = 14
    for i in range(n):
        a, b = -0.75 + 1.5 * i / n, -0.75 + 1.5 * (i + 1) / n
        h = lambda q: 0.16 + 0.05 * (1 - (q / 0.75) ** 2)
        m = (a + b) / 2
        s.poly([(a, 0, 0), (m, -0.04, 0), (b, 0, 0), (b, h(b), 0), (a, h(a), 0)], (0, 0, -1), [(a * UV, 0), (m * UV, -0.02), (b * UV, 0), (b * UV, 0.1), (a * UV, 0.1)], IRON, BLADE, NEAR)
    for e in (-1, 1):
        s.tube((e * 0.78, 0.0, 0), (e * 0.80, 0.34, 0), 0.02, sides=6, mat=PLANK, tint=(1, 0.8, 0.55), lods=NEAR)
    s.pop()


crosscut(-10.1, 1.75, KZ1 - 0.05, 0.0)
crosscut(-9.6, 2.25, KZ1 - 0.05, 0.0)
for i in range(3):
    z = KZ0 + 0.5 + i * 0.42
    s.beam((KX0 + 0.08, 1.2, z), (KX0 + 0.08, 2.1, z + 0.05), 0.035, 0.05, PLANK, (1.0, 0.82, 0.58), NEAR)
    s.box((KX0 + 0.09, 2.08, z + 0.08), (0.04, 0.14, 0.24), IRON, (0.9, 0.85, 0.85), NEAR)
coil(s, -8.4, KF, 9.7, 0.26, 3)
chest(s, -11.3, KF, 9.6, 0.62, 0.5, 0.45, 0.1)
s.lantern(-9.6, 2.42, 8.4, reach=9.0)

# --- Alrededores: tocones, árboles secos, tambores -----------------------------------------------------------------------------------------------------------------------------
s.chunk("c11")
for x, z, r in ((-12.6, -8.6, 0.34), (-9.8, -11.4, 0.30), (9.8, -8.6, 0.36), (12.6, -5.4, 0.28), (-1.2, -13.6, 0.30), (8.8, 11.2, 0.32)):
    stump(s, x, z, r, R.uniform(0.32, 0.5), axe=(x == 9.8))
dry_tree(s, 12.4, -11.2, 9.0, 0.26, spread=0.34, limbs=11, start=0.25, rise=0.45, twigs=3)
dry_tree(s, -14.6, 7.0, 8.0, 0.24, spread=0.34, limbs=10, start=0.25, rise=0.45, twigs=3)
for x, z, tint in ((5.75, 9.0, (0.6, 0.28, 0.2)), (6.0, 8.3, (0.42, 0.5, 0.42))):
    s.drum(x, z, tint=tint)
s.drum(6.9, -11.6, lying=0.9, tint=(0.5, 0.45, 0.36))

s.spot((CX + 0.42, FILL, HZ1 - 0.72), 0.0, 1)
s.spot((-11.25, KF, 7.75), math.pi / 2, 1)
s.spot((-11.2, 0.42 * 0.9 + 0.42 + 0.42 * math.sqrt(3) * 3 + 0.02, -1.55), 0.0, 0)
s.spot((-1.7, 0.0, 9.2), 0.0, 0)
s.save(OUT, DATA, "aserradero")
