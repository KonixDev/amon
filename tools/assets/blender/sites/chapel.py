"""Capilla en ruinas: nave de piedra con medio techo caído, campanario al que se sube por adentro, y atrás el cementerio con un
panteón abierto. Cinco cruces de tabla iguales, todas nuevas, y arriba, entre las campanas, alguien que hizo guardia.

    blender -b --factory-startup -P chapel.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_monte import (CANVAS, DARK, IRON, PAINT, PLANK, cable, chest, cross, deck, dry_tree, masonry, mound, plank_wall, quoins, rail,
                         roof_solid, rubble, sandbag, stairs, tin, tin_roof)
from parts_rock import lathe, stone

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("chapel", seed=83)
R = s.rng
ROCK, TRIM = (1.0, 0.99, 0.96), "concrete_worn"

# --- Nave: por afuera x de -5,4 a 1,8 y z de -8,5 a 3; la cumbrera corre a lo largo del z ---------------------------------------------
XC, W, EAVE, RIDGE, F = -1.8, 3.6, 4.0, 7.1, 0.08
s.chunk("c00")
gable = lambda x: EAVE + (RIDGE - EAVE) * (1 - abs(x - 3.0) / W)
masonry(s, (-4.8, -8.2), (1.2, -8.2), -0.1, gable, [(2.1, -0.1, 3.9, 2.0, 0.9), (2.45, 4.45, 3.55, 4.95, 0.55)], tint=ROCK, chop=0.8, caps=(False, False))
masonry(s, (-4.8, 2.7), (1.2, 2.7), -0.1, gable, [(2.45, 2.5, 3.55, 4.2, 0.55)], tint=ROCK, chop=0.8, caps=(False, False))
# Piedras del arco de la puerta y del ojo de buey.
for r, cy, n, d in ((1.02, 2.0, 11, 0.30), (0.68, 4.95, 9, 0.22)):
    for i in range(n):
        a = math.pi * (i + 0.5) / n
        s.push(XC - math.cos(a) * r, cy + math.sin(a) * r * (0.9 if r > 1 else 1), -8.52, 0, 0, math.pi / 2 - a)
        s.box((0, 0, 0), (math.pi * r / n - 0.02, d, 0.14), TRIM, s.tint(0.12, 1.0), BOTH if i % 2 == 0 else NEAR, step=2)
        s.pop()
for e in (-1, 1):
    y = -0.1
    for h in (0.52, 0.40, 0.48, 0.42, 0.28):
        s.box((XC + e * 1.03, y + h / 2, -8.52), (0.30 + 0.10 * (h > 0.45), h - 0.02, 0.14), TRIM, s.tint(0.12, 1.0), BOTH, step=2)
        y += h
s.box((XC, 0.03, -8.5), (2.4, 0.12, 1.0), TRIM, lods=BOTH, step=1)

s.chunk("c01")


def left_top(x):
    """Muro de la izquierda, desde el frente: comido por el medio de la parte sin techo."""
    return EAVE - 1.9 * max(0.0, 1 - abs(x - 3.6) / 2.6)


def right_top(x):
    """Muro de la derecha, desde la torre: el derrumbe que da al cementerio."""
    if x < 3.0:
        return lerp(EAVE, 0.30, min(1.0, max(0.0, (x - 0.5) / 1.9)))
    return lerp(0.30, EAVE, min(1.0, max(0.0, (x - 4.2) / 1.5)))


WIN = (1.5, 2.8, 0.45)
masonry(s, (-5.1, -8.5), (-5.1, 3.0), -0.1, left_top, [(a, WIN[0], a + 0.95, WIN[1], WIN[2]) for a in (0.75, 6.0, 8.8)], tint=ROCK, jag=0.34, grain=0.45, chop=1.6)
masonry(s, (1.5, -5.0), (1.5, 3.0), -0.1, right_top, [(6.35, WIN[0], 7.3, WIN[1], WIN[2])], tint=ROCK, jag=0.42, grain=0.36, chop=0.8, caps=(False, True))
for x, zs in ((-5.1, (-7.75 + 0.475, -2.5 + 0.475, 0.3 + 0.475)), (1.5, (1.35 + 0.475,))):
    for z in zs:
        for k in (-0.25, 0, 0.25):
            s.tube((x, WIN[0], z + k), (x, WIN[1] + 0.42 - abs(k) * 0.4, z + k), 0.014, sides=5, mat=IRON, caps=False, lods=NEAR)
        s.box((x - 0.02 if x < 0 else x + 0.02, WIN[0] + 0.02, z), (0.74, 0.10, 1.15), TRIM, lods=BOTH, step=2)
quoins(s, -5.4, 3.0, 0, EAVE, sx=1, sz=-1)
quoins(s, 1.8, 3.0, 0, EAVE, sx=-1, sz=-1)
quoins(s, -5.4, -8.5, 0, EAVE - 0.2, sx=1, sz=1)
# Contrafuertes.
for z, h in ((-5.4, 1.7), (-0.75, 2.7), (2.2, 2.7)):
    s.box((-5.68, h / 2, z), (0.62, h, 0.7), "stone_rubble", ROCK, BOTH, step=1.2)
    s.push(-5.68, h + 0.12, z, 0, 0, 0.5)
    s.box((0, 0, 0), (0.8, 0.16, 0.76), TRIM, lods=BOTH, step=2)
    s.pop()
    s.solid((-5.68, h / 2, z), (0.62, h, 0.7))

# Piso de lajas.
s.chunk("c02")
for i in range(5):
    for k in range(8):
        w, d = 6.0 / 5, 10.9 / 8
        dy = R.uniform(-0.03, 0.0)
        s.box((-4.8 + (i + 0.5) * w, F - 0.05 + dy, -8.5 + (k + 0.5) * d), (w - 0.025, 0.10, d - 0.025), "concrete_mossy" if R.random() < 0.35 else TRIM, s.tint(0.13, 0.9), NEAR, step=3, skip=("-y",))
s.box((XC, F - 0.06, -3.05), (6.0, 0.10, 10.9), TRIM, (0.85, 0.85, 0.82), FAR, step=9, skip=("-y",))
s.solid((XC, F - 0.15, -3.05), (6.0, 0.30, 10.9))
s.box((XC, 0.17, 1.25), (5.0, 0.24, 2.2), TRIM, lods=BOTH, step=1, skip=("-y",))
s.box((XC, 0.08, 0.05), (4.2, 0.18, 0.5), TRIM, lods=BOTH, step=2, skip=("-y",))
s.solid((XC, 0.12, 1.25), (5.0, 0.34, 2.2))

# Cabriadas: las del fondo sostienen lo que queda del techo; adelante están peladas, y dos se vinieron abajo.
s.chunk("c03")
SLOPE = (RIDGE - EAVE) / W
for z in (-7.4, -5.75, -2.3, -0.6, 1.0, 2.35):
    half = 2.98 if z < -5 else W - 0.1
    for e in (-1, 1):
        h = 2.98 if (z < -5 and e > 0) else W - 0.1
        if z == -5.75 and e < 0:
            s.beam((XC - 0.1, RIDGE - 0.1, z), (XC - 1.5, RIDGE - 0.1 - SLOPE * 1.5, z), 0.13, 0.20, DARK)
            continue
        s.beam((XC, RIDGE - 0.06, z), (XC + e * h, RIDGE - 0.06 - SLOPE * h, z), 0.13, 0.20, DARK)
        s.beam((XC + e * 0.08, EAVE + 0.35, z), (XC + e * 1.35, RIDGE - 0.15 - SLOPE * 1.35, z), 0.09, 0.12, DARK, lods=NEAR)
    if z != -5.75:
        s.beam((XC - half - 0.2, EAVE + 0.18, z), (XC + min(half, 3.0) + 0.05, EAVE + 0.18, z), 0.14, 0.20, DARK)
        s.beam((XC, EAVE + 0.2, z), (XC, RIDGE - 0.1, z), 0.12, 0.12, DARK)
s.beam((XC, RIDGE - 0.02, -8.0), (XC, RIDGE - 0.02, 2.9), 0.10, 0.18, DARK)
for e in (-1, 1):
    for q, z0 in ((1.1, -7.6 if e < 0 else -5.9), (2.2, -2.7), (3.2, -2.5)):
        s.beam((XC + e * q, RIDGE + 0.08 - SLOPE * q, z0), (XC + e * q, RIDGE + 0.08 - SLOPE * q, 2.95), 0.07, 0.09, DARK, lods=BOTH if q < 2 else NEAR)
Z_ROOF = -2.6
tin_roof(s, (XC, RIDGE + 0.17, Z_ROOF), (0, 0, 5.75), (-3.85, -SLOPE * 3.85, 0), rust=0.75, width=0.96, skip=((0, 1), (3, 0)))
tin_roof(s, (XC, RIDGE + 0.17, Z_ROOF + 1.9), (0, 0, 3.85), (3.85, -SLOPE * 3.85, 0), rust=0.75, width=0.96, skip=((0, 0), (0, 1)))
for i in range(3):
    for e in (-1, 1):
        tin(s, (XC, RIDGE + 0.25, Z_ROOF + 0.1 + 1.9 * i), (e * 0.24, -0.2, 0), (0, 0, 1.98), "corrugated_grey", s.tint(0.1, 0.8))
roof_solid(s, (XC, Z_ROOF + 2.87), 5.7, 3.85, RIDGE - SLOPE * 3.85, RIDGE, steps=5, thick=0.24, sides=(-1,), axis="z")
roof_solid(s, (XC, Z_ROOF + 3.85), 3.8, 3.85, RIDGE - SLOPE * 3.85, RIDGE, steps=5, thick=0.24, sides=(1,), axis="z")
# Lo que cayó: vigas apoyadas en el muro, chapas y cascotes.
for a, b in (((-4.7, 3.0, -4.6), (-2.6, 0.25, -6.9)), ((-4.3, 0.5, -7.4), (-1.9, 0.9, -5.3)), ((-4.75, 2.55, -5.3), (-3.3, 0.2, -3.9))):
    s.beam(a, b, 0.14, 0.20, DARK)
mound(s, -3.75, -5.7, 1.25, 1.75, 0.85, "stone_rubble", (0.85, 0.82, 0.78), seed=4.0, sides=14, rings=4)
rubble(s, -3.6, -5.6, 1.7, 14, 0.48, 0.12)
tin(s, (-4.4, 0.95, -6.6), (0.9, 0.05, 0.25), (0.5, -0.45, 2.0), "corrugated_rust")
s.solid((-3.70, 0.75, -5.48), (0.92, 0.36, 2.0), 0.245)
tin(s, (-3.3, 0.35, -4.2), (0.84, 0.28, 0.1), (0.2, -0.25, 1.7), "corrugated_rust")
s.solid((-2.78, 0.36, -3.30), (0.85, 0.28, 1.70), 0.117)
rubble(s, 1.7, -1.7, 1.6, 16, 0.55, 0.0)
rubble(s, 2.7, -1.5, 1.2, 9, 0.42, 0.0)


# Bancos: dos filas; varios volcados y corridos.
def pew(x, z, yaw=0.0, wide=2.0, roll=0.0):
    s.push(x, F, z, yaw)
    if roll:
        s.push(0, 0.24, 0, 0, roll)
        s.push(0, -0.24, 0)
    tone = (0.96, 0.72, 0.52)
    s.box((0, 0.45, 0), (wide, 0.045, 0.38), PLANK, tuple(c * k for c, k in zip(tone, s.tint(0.12))), BOTH, step=3)
    for y in (0.68, 0.90):
        s.box((0, y, 0.21), (wide, 0.15, 0.035), PLANK, tuple(c * k for c, k in zip(tone, s.tint(0.12))), BOTH if y > 0.8 else NEAR, step=3)
    for e in (-1, 1):
        s.box((e * (wide / 2 - 0.03), 0.24, 0), (0.05, 0.48, 0.42), DARK, lods=NEAR)
        s.box((e * (wide / 2 - 0.03), 0.72, 0.20), (0.05, 0.56, 0.06), DARK, lods=NEAR)
    if roll:
        s.pop()
        s.pop()
        s.solid((0, 0.24, 0.32 if roll > 0 else -0.1), (wide, 0.48, 0.95))
    else:
        s.solid((0, 0.24, 0), (wide, 0.48, 0.42))
        s.solid((0, 0.72, 0.21), (wide, 0.52, 0.07))
    s.pop()


s.chunk("c04")
for z, yaw, roll in ((-2.95, 0.05, 0), (-1.85, -0.03, 0), (-0.75, 0.02, 0)):
    pew(-3.55, z, yaw, 2.1, roll)
pew(-0.55, -3.6, -0.12, 1.5, 1.45)
pew(-0.45, -2.2, 0.04, 1.4)
pew(-0.46, -1.1, 0.02, 1.4)
pew(0.45, -7.35, math.pi / 2 - 0.12, 1.5, 0)
# Altar de piedra con lo que quedó de la última misa, y la cruz grande apoyada en la pared.
s.box((XC, 0.72, 1.45), (1.9, 0.86, 0.62), "whitewash", (1.0, 0.97, 0.92), BOTH, step=0.7)
s.box((XC, 1.20, 1.45), (2.25, 0.12, 0.85), TRIM, (1, 1, 0.98), BOTH, step=1)
s.solid((XC, 0.76, 1.45), (2.2, 1.0, 0.8))
s.box((XC - 0.1, 1.268, 1.43), (1.2, 0.012, 0.90), CANVAS, (0.95, 0.9, 0.82), NEAR)
s.box((XC - 0.1, 1.08, 0.985), (1.2, 0.38, 0.012), CANVAS, (0.95, 0.9, 0.82), NEAR)
for x, h in ((-0.75, 0.16), (-0.6, 0.10), (0.7, 0.20), (0.82, 0.07)):
    s.tube((XC + x, 1.26, 1.5), (XC + x, 1.26 + h, 1.5), 0.028, sides=7, mat="plaster_damp", tint=(1, 0.97, 0.88), lods=NEAR)
s.push(XC - 1.75, 0.28, 2.28, 0.0, 0.10, 0.12)
s.box((0, 1.15, 0), (0.17, 2.5, 0.12), DARK, (1, 0.9, 0.78), BOTH, step=2)
s.box((0, 1.72, 0), (1.35, 0.17, 0.11), DARK, (1, 0.9, 0.78), BOTH, step=2)
s.pop()
s.lantern(XC + 1.35, 3.1, 0.95, reach=14.0)

# --- Campanario: 4 x 4 m por afuera, x de 1,2 a 5,2 y z de -9 a -5 ----------------------------------------------------------------------
s.chunk("c05")
TX, TZ, TT = 3.2, -7.0, 10.2
RISE, RUN, LANE = 0.36, 0.30, 0.95
BELL = RISE * 20
SILL, ARC = BELL + 0.85, (BELL + 1.95, 0.6)
masonry(s, (1.5, -9.0), (1.5, -5.0), -0.1, TT, [(2.4, -0.1, 3.42, 2.05, 0.4), (1.2, SILL, 2.8, *ARC)], tint=ROCK)
masonry(s, (4.9, -9.0), (4.9, -5.0), -0.1, TT, [(1.7, 3.6, 2.2, 4.9, 0.22), (1.2, SILL, 2.8, *ARC)], tint=ROCK)
masonry(s, (1.8, -8.7), (4.6, -8.7), -0.1, TT, [(1.15, 5.0, 1.65, 6.2, 0.22), (0.6, SILL, 2.2, *ARC)], tint=ROCK, caps=(False, False))
masonry(s, (1.8, -5.3), (4.6, -5.3), -0.1, TT, [(1.15, 2.6, 1.65, 3.8, 0.22), (0.6, SILL, 2.2, *ARC)], tint=ROCK, caps=(False, False))
s.chunk("c06")
for sx in (-1, 1):
    for sz in (-1, 1):
        quoins(s, TX + sx * 2.0, TZ + sz * 2.0, 0 if not (sx < 0 < sz) else EAVE + 0.6, TT, sx=-sx, sz=-sz)
for y, k in ((BELL - 0.08, 0.10), (TT + 0.06, 0.18)):
    for e in (-1, 1):
        s.box((TX, y, TZ + e * (2.0 + k / 2)), (4.0 + 2 * k, 0.20, k), TRIM, lods=BOTH, step=1.5)
        s.box((TX + e * (2.0 + k / 2), y, TZ), (k, 0.20, 4.0), TRIM, lods=BOTH, step=1.5)
s.box((TX, 0.0, TZ), (2.8, 0.16, 2.8), TRIM, lods=BOTH, step=1.5, skip=("-y",))
s.solid((TX, -0.05, TZ), (2.8, 0.26, 2.8))
# La escalera: cinco tramitos pegados a las paredes, con un descanso en cada esquina.
a, b = 1.8 + LANE / 2, 4.6 - LANE / 2
c, d = -8.4 + LANE / 2, -5.6 - LANE / 2
CORNERS = [(a, d), (b, d), (b, c), (a, c), (a, d), (b, d)]
WAY = [-math.pi / 2, 0.0, math.pi / 2, math.pi, -math.pi / 2]
STARTS = [(a + LANE / 2, d), (b, d - LANE / 2), (b - LANE / 2, c), (a, c + LANE / 2), (a + LANE / 2, d)]
for k in range(5):
    y = RISE * 4 * k
    stairs(s, STARTS[k][0], y, STARTS[k][1], WAY[k], 3, RISE, RUN, LANE - 0.04, rails=(1, 0), posts=False)
    if k:
        x, z = CORNERS[k]
        deck(s, x - LANE / 2, x + LANE / 2, z - LANE / 2, z + LANE / 2, y, along="x", solid=0.2, wide=0.19)
        for q in (-1, 1):
            s.beam((x - 0.55, y - 0.12, z + q * 0.38), (x + 0.55, y - 0.12, z + q * 0.38), 0.09, 0.13, DARK, lods=NEAR)
# Postes del ojo de la escalera, de piso a campanas.
for x in (a + LANE / 2 + 0.02, b - LANE / 2 - 0.02):
    for z in (c + LANE / 2 + 0.02, d - LANE / 2 - 0.02):
        s.beam((x, 0, z), (x, BELL - 0.1, z), 0.11, 0.11, DARK)
        s.solid((x, BELL / 2, z), (0.10, BELL, 0.10))
s.chunk("c07")
deck(s, 1.8, 4.6, -8.4, -5.6, BELL, along="x", holes=((1.8, 2.75, -8.4, -5.6), (2.75, 3.65, -6.55, -5.6)), solid=0.2, base=0.95)
rail(s, [(2.72, -8.38), (2.72, -6.52), (3.62, -6.52)], BELL, high=0.9)
for z in (-8.1, -7.4, -6.7):
    s.beam((2.75, BELL - 0.13, z), (4.6, BELL - 0.13, z), 0.10, 0.15, DARK, lods=NEAR)
# La campana, su yugo y la soga que baja por el ojo.
s.beam((1.75, TT - 0.22, TZ), (4.65, TT - 0.22, TZ), 0.20, 0.24, DARK)
s.push(TX, 0, TZ, 0.4, 0.10)
BRONZE = (0.78, 0.74, 0.46)
lathe(s, [(0.50, BELL + 1.90), (0.46, BELL + 2.0), (0.36, BELL + 2.18), (0.31, BELL + 2.42), (0.27, BELL + 2.55), (0.12, BELL + 2.62), (0.01, BELL + 2.63)], IRON, 22, BRONZE)
lathe(s, [(0.50, BELL + 1.90), (0.43, BELL + 1.95), (0.30, BELL + 2.40), (0.01, BELL + 2.5)], IRON, 18, (0.4, 0.38, 0.3), BOTH, inside=True)
s.tube((0, BELL + 2.45, 0), (0.04, BELL + 1.86, 0), 0.022, sides=6, mat=IRON, lods=NEAR)
lathe(s, [(0.01, BELL + 1.78), (0.07, BELL + 1.85), (0.01, BELL + 1.92)], IRON, 9, (0.7, 0.65, 0.6), NEAR, center=(0.04, 0))
s.solid((0, BELL + 2.26, 0), (0.82, 0.72, 0.82))
s.pop()
s.tube((TX + 0.34, TT - 0.3, TZ), (TX + 0.30, BELL, TZ + 0.2), 0.016, sides=5, mat=PLANK, tint=(0.85, 0.72, 0.5), caps=False, lods=NEAR)
s.tube((TX, BELL - 0.1, TZ), (TX + 0.05, 1.0, TZ + 0.05), 0.018, sides=5, mat=PLANK, tint=(0.85, 0.72, 0.5), caps=False)
s.tube((TX + 0.05, 0.86, TZ + 0.05), (TX + 0.05, 1.06, TZ + 0.05), 0.035, sides=6, mat=PLANK, tint=(0.85, 0.72, 0.5), lods=NEAR)
# El puesto de guardia: bolsas en los dos vanos que miran al camino, manta y vainas.
for i in range(3):
    sandbag(s, 2.72 + i * 0.50, SILL, -8.72, R.uniform(-0.1, 0.1), 0.84)
    if i < 2:
        sandbag(s, 4.92, SILL, -7.4 + i * 0.52, math.pi / 2 + R.uniform(-0.1, 0.1), 0.84)
s.solid((3.2, SILL + 0.1, -8.7), (1.55, 0.2, 0.36))
s.solid((4.9, SILL + 0.1, -7.14), (0.36, 0.2, 1.1))
s.box((4.05, BELL + 0.02, -7.2), (0.6, 0.03, 0.5), CANVAS, (0.42, 0.44, 0.36), NEAR)
for i in range(8):
    x, z = R.uniform(3.9, 4.5), R.uniform(-8.3, -7.7)
    s.tube((x, BELL + 0.012, z), (x + 0.05, BELL + 0.012, z + 0.03), 0.009, sides=5, mat=IRON, tint=(1.0, 0.85, 0.4), lods=NEAR)
# Techo en punta, con un faldón arrancado.
s.chunk("c08")
APEX, B0, HW = Vector((TX, 13.0, TZ)), TT + 0.17, 2.34
for face in range(4):
    ang = face * math.pi / 2
    f, g = Vector((math.sin(ang), 0, -math.cos(ang))), Vector((math.cos(ang), 0, math.sin(ang)))
    rows = 4
    slant = math.hypot(HW, APEX.y - B0)
    out = Vector((f.x * (APEX.y - B0), HW, f.z * (APEX.y - B0))).normalized()
    for k in range(rows):
        for m in range(4):
            if face == 1 and (k, m) in ((0, 2), (0, 3), (1, 1), (1, 2), (1, 3), (2, 2), (2, 3), (3, 3)):
                continue
            pts, uv = [], []
            for q, t in ((m, k), (m + 1, k), (m + 1, k + 1), (m, k + 1)):
                w = HW * (1 - t / rows)
                base = Vector((TX, B0, TZ)) + f * w + Vector((0, (APEX.y - B0) * t / rows, 0))
                p = base + g * (w * (q / 2 - 1))
                pts.append(p)
                uv.append(((w * (q / 2 - 1)) * UV, slant * t / rows * UV))
            if k == rows - 1:
                pts, uv = pts[:3], uv[:3]
            tone = s.tint(0.12, 0.95)
            s.poly(pts, out, uv, "corrugated_rust", tone)
            s.poly([p - out * 0.02 for p in pts], -out, uv, "corrugated_rust", [x * 0.7 for x in tone])
    s.beam(Vector((TX, B0 - 0.08, TZ)) + (f + g) * (HW - 0.08), APEX - Vector((0, 0.1, 0)), 0.10, 0.12, DARK)
    s.beam(Vector((TX, B0 - 0.05, TZ)) + f * (HW - 0.1), APEX - Vector((0, 0.15, 0)), 0.08, 0.10, DARK, lods=NEAR)
# Paneles de la aguja solo donde hay chapa: la cara este (+X, mitad +Z) está arrancada y deja pasar balas.
s.solid((TX, 10.90, TZ - 1.85), (3.70, 1.10, 0.24))
s.solid((TX, 10.90, TZ + 1.85), (3.70, 1.10, 0.24))
s.solid((TX - 1.85, 10.90, TZ), (0.24, 1.10, 3.70))
s.solid((TX + 1.85, 10.90, TZ - 1.05), (0.24, 1.10, 1.60))
s.solid((TX, 12.05, TZ - 0.45), (1.80, 1.20, 0.90))
s.solid((TX, 12.05, TZ + 0.85), (1.80, 1.20, 0.20))
s.solid((TX - 0.85, 12.05, TZ + 0.45), (0.20, 1.20, 0.90))
s.push(TX, 12.85, TZ, 0.0, 0.05, -0.10)
s.beam((0, 0, 0), (0, 1.45, 0), 0.07, 0.07, IRON, lods=BOTH)
s.beam((-0.42, 0.98, 0), (0.42, 0.98, 0), 0.07, 0.07, IRON, lods=BOTH)
s.pop()
s.lantern(3.45, 9.05, -6.15, reach=20.0)

# --- Cementerio --------------------------------------------------------------------------------------------------------------------------
s.chunk("c09")
EARTH = (0.60, 0.46, 0.34)


def headstone(x, z, yaw, h, w, lean, tip, kind):
    s.push(x, 0, z, yaw, tip, lean)
    mat = "concrete_mossy" if kind % 2 else TRIM
    tone = s.tint(0.12, 1.0)
    s.box((0, h / 2 - 0.15, 0), (w, h + 0.3, 0.13), mat, tone, BOTH, step=2)
    s.tube((0, h, -0.065), (0, h, 0.065), w / 2, sides=14, mat=mat, tint=tone)
    s.box((0, h * 0.62, -0.07), (w * 0.62, h * 0.34, 0.012), TRIM, (0.62, 0.62, 0.60), NEAR)
    s.pop()
    s.solid((x, (h + w / 2) / 2, z), (w, h + w / 2, 0.18), yaw)


# Las cinco nuevas, iguales, en fila; la sexta quedó sin cruz y con la pala.
for i in range(6):
    x, z = -4.6 + i * 1.45, 5.2 + 0.06 * (i % 2)
    if i < 5:
        mound(s, x, z + 0.95, 0.46, 1.0, 0.30, "gravel_ballast", EARTH, seed=i * 2.1, sides=14, rings=4, sharp=0.55, solid=False)
        cross(s, x, z - 0.12, 1.05, R.uniform(-0.06, 0.06), R.uniform(-0.05, 0.05), 0, mat=PLANK, size=0.09, tint=(1.0, 0.86, 0.62))
    else:
        mound(s, x + 0.75, z + 0.95, 0.42, 0.95, 0.45, "gravel_ballast", EARTH, seed=9.0, sides=14, rings=4, sharp=0.55, solid=False)
        s.box((x - 0.10, 0.012, z + 0.9), (0.75, 0.02, 1.8), "gravel_ballast", (0.24, 0.19, 0.15), BOTH, step=2)
        s.beam((x + 0.75, 0.32, z + 0.8), (x + 0.45, 1.5, z + 0.55), 0.035, 0.035, PLANK, (1.0, 0.85, 0.6), NEAR)
        s.box((x + 0.77, 0.26, z + 0.81), (0.20, 0.26, 0.02), IRON, lods=NEAR)
for i, (x, z, kind) in enumerate(((-3.9, 7.95, 0), (-2.1, 7.85, 1), (-0.3, 8.05, 2), (1.6, 7.9, 1), (-4.3, 10.2, 3), (-2.6, 10.25, 0), (-0.8, 10.35, 2), (1.0, 10.3, 1), (2.7, 10.1, 4), (-9.6, 4.6, 0), (-8.6, 2.4, 2), (-9.8, 0.4, 1))):
    yaw = R.uniform(-0.15, 0.15)
    if kind in (0, 1, 3):
        headstone(x, z, yaw, R.uniform(0.55, 0.95), R.uniform(0.5, 0.68), R.uniform(-0.18, 0.18), R.uniform(-0.16, 0.12), i)
    else:
        cross(s, x, z, R.uniform(1.0, 1.5), yaw, R.uniform(-0.22, 0.22), R.uniform(-0.1, 0.1), mat=IRON if kind == 2 else TRIM, size=0.07 if kind == 2 else 0.16)
    s.box((x, 0.03, z + 1.05), (0.85, 0.16, 1.75), "concrete_mossy", s.tint(0.12, 0.95), BOTH, step=2, skip=("-y",))
dry_tree(s, -7.6, 8.0, 7.6, 0.40, spread=0.62, limbs=11, start=0.30, rise=0.42, lean=0.10, twigs=4)

# Panteón, abierto: ataúdes en los nichos.
s.chunk("c10")
s.push(6.6, 0, 7.5, 0.45)
PALE = (1.0, 0.98, 0.93)
H = 2.75
masonry(s, (-1.7, -1.75), (1.7, -1.75), -0.1, H, [(1.12, -0.1, 2.28, 2.12, 0.30)], 0.35, "plaster_damp", PALE, 0.9)
masonry(s, (-1.7, 1.75), (1.7, 1.75), -0.1, H, (), 0.35, "plaster_damp", PALE, 0.9)
masonry(s, (-1.525, -1.575), (-1.525, 1.575), -0.1, H, (), 0.35, "plaster_damp", PALE, 0.9, caps=(False, False))
masonry(s, (1.525, -1.575), (1.525, 1.575), -0.1, H, [(1.3, 1.7, 1.85, 2.25)], 0.35, "plaster_damp", PALE, 0.9, caps=(False, False))
s.box((0, H + 0.09, 0), (3.8, 0.20, 4.3), TRIM, lods=BOTH, step=1.5)
s.solid((0, H + 0.25, 0), (3.6, 0.5, 4.1))
s.solid((0, H + 0.64, 0), (1.82, 0.28, 4.1))
s.solid((0, H + 0.92, 0), (0.68, 0.28, 4.1))
for e in (-1, 1):
    pts = [(-1.8, H + 0.19, e * 2.0), (1.8, H + 0.19, e * 2.0), (0, H + 1.0, e * 2.0)]
    s.poly(pts, (0, 0, e), [(p[0] * UV, p[1] * UV) for p in pts], "plaster_damp", PALE)
    s.push(0, 0, 0)
    q = Vector((e * 1.95, H + 0.16, 0))
    o = Vector((0, H + 1.06, 0))
    s.plane((0, H + 1.06, -2.15), (0, 0, 4.3), q - o, TRIM, s.tint(0.05, 0.95), BOTH, 1.2, (e * 0.5, 1, 0))
    s.plane((0, H + 0.97, -2.15), (0, 0, 4.3), q - o, TRIM, (0.7, 0.7, 0.68), BOTH, 5, (-e * 0.5, -1, 0))
    for z in (-2.15, 2.15):
        s.poly([(0, H + 1.06, z), (0, H + 0.97, z), (e * 1.95, H + 0.07, z), (e * 1.95, H + 0.16, z)], (0, 0, z), [(0, 0), (0, 0.05), (1, 0.05), (1, 0)], TRIM, (0.95, 0.95, 0.92))
    s.pop()
    s.box((e * 0.92, 1.05, -1.98), (0.30, 2.3, 0.16), TRIM, lods=BOTH, step=2)
s.box((0, 2.42, -1.97), (2.2, 0.16, 0.14), TRIM, lods=BOTH, step=2)
s.push(0, H + 1.0, -1.9, 0, 0, 0.06)
s.box((0, 0.42, 0), (0.13, 0.9, 0.10), TRIM, lods=BOTH)
s.box((0, 0.58, 0), (0.56, 0.13, 0.10), TRIM, lods=NEAR)
s.pop()
s.box((0, 0.0, 0), (2.8, 0.12, 3.2), "concrete_mossy", lods=BOTH, step=2, skip=("-y",))
# Reja de hierro, fuera de quicio.
s.push(-0.58, 0.06, -1.60, -2.2, 0, 0.05)
for i in range(6):
    s.tube((0.04 + i * 0.20, 0.05, 0), (0.04 + i * 0.20, 2.0 + 0.10 * (i % 2), 0), 0.014, sides=5, mat=IRON, lods=BOTH if i in (0, 5) else NEAR)
for y in (0.12, 1.1, 1.85):
    s.beam((0.02, y, 0), (1.06, y, 0), 0.02, 0.05, IRON, lods=BOTH)
s.pop()
for y in (0.55, 1.30):
    s.box((-0.95, y, 0.25), (0.78, 0.09, 2.6), TRIM, lods=BOTH, step=2)
for z in (-0.95, 1.45):
    s.box((-0.95, 0.65, z), (0.78, 1.3, 0.12), TRIM, lods=NEAR, step=2)
s.solid((-0.95, 0.67, 0.25), (0.8, 1.35, 2.6))


def coffin(x, y, z, yaw, open_=False):
    s.push(x, y, z, yaw)
    tone = tuple(c * k for c, k in zip((0.95, 0.66, 0.46), s.tint(0.1)))
    prof = [(-0.95, 0.20), (-0.55, 0.32), (0.95, 0.19)]
    for (z0, w0), (z1, w1) in zip(prof, prof[1:]):
        for e in (-1, 1):
            p = [(e * w0, 0, z0), (e * w1, 0, z1), (e * w1, 0.34, z1), (e * w0, 0.34, z0)]
            s.poly(p, (e, 0, 0), [(q[2] * UV, q[1] * UV) for q in p], DARK, tone)
        lid = [(-w0, 0.34, z0), (w0, 0.34, z0), (w1, 0.34, z1), (-w1, 0.34, z1)]
        s.poly([(a_, b_ - (0.10 if open_ else 0), c_) for a_, b_, c_ in lid], (0, 1, 0), [(q[0] * UV, q[2] * UV) for q in lid], DARK, [c * (0.3 if open_ else 1) for c in tone])
    for z0, w0, e in ((-0.95, 0.20, -1), (0.95, 0.19, 1)):
        p = [(-w0, 0, z0), (w0, 0, z0), (w0, 0.34, z0), (-w0, 0.34, z0)]
        s.poly(p, (0, 0, e), [(q[0] * UV, q[1] * UV) for q in p], DARK, tone)
    s.pop()


coffin(-0.95, 0.60, 0.25, 0.0)
coffin(-0.95, 1.35, 0.30, math.pi + 0.04)
coffin(-0.95, 0.10, 0.22, 0.02, True)
s.tube((0.9, 1.62, 1.50), (0.9, 1.74, 1.50), 0.03, sides=7, mat="plaster_damp", tint=(1, 0.97, 0.88), lods=NEAR)
s.box((0.7, 1.58, 1.46), (0.9, 0.07, 0.24), TRIM, lods=NEAR)
s.lantern(0.35, 2.12, 0.1, reach=9.0)
s.spot((0.66, 0.06, 0.92), 0.0, 0)
s.pop()

# --- Muro bajo de piedra, con portal al frente -------------------------------------------------------------------------------------------------
s.chunk("c11")
RING = [(-0.3, -13.0), (5.2, -12.0), (9.8, -8.8), (12.5, -3.6), (13.0, 2.2), (11.0, 7.6), (6.8, 11.5), (1.2, 13.1), (-4.6, 12.4), (-9.3, 9.4), (-12.3, 4.6), (-13.0, -1.0), (-11.3, -6.8), (-7.6, -10.8), (-3.3, -13.0)]
FALLEN = {2: (0.45, 0.30), 5: (0.6, 0.35), 9: (0.35, 0.28), 11: (0.7, 0.34)}
for i, (p, q) in enumerate(zip(RING, RING[1:])):
    if i == 5:
        s.chunk("c12")
    if i == 10:
        s.chunk("c13")
    L = math.hypot(q[0] - p[0], q[1] - p[1])
    if i in FALLEN:
        at, wide = FALLEN[i]
        top = lambda x, L=L, at=at, wide=wide: 0.98 - 0.88 * max(0.0, 1 - (abs(x / L - at) / wide) ** 2)
        masonry(s, p, q, -0.2, top, thick=0.5, tint=ROCK, grain=0.55, jag=0.12, chop=1.0)
        t = at
        rubble(s, lerp(p[0], q[0], t) * 0.96, lerp(p[1], q[1], t) * 0.96, 1.0, 8, 0.42)
    else:
        masonry(s, p, q, -0.2, 0.98, thick=0.5, tint=ROCK, grain=0.8, jag=0.10)
s.chunk("c14")
for x in (-0.55, -3.05):
    s.box((x, 1.25, -13.0), (0.66, 2.9, 0.66), "stone_rubble", ROCK, BOTH, step=0.9)
    s.box((x, 2.76, -13.0), (0.84, 0.16, 0.84), TRIM, lods=BOTH, step=2)
    s.solid((x, 1.4, -13.0), (0.7, 2.8, 0.7))
prev = None
for i in range(9):
    a_ = math.pi * i / 8
    p = Vector((XC - math.cos(a_) * 1.25, 2.84 + math.sin(a_) * 0.72, -13.0))
    if prev:
        s.beam(prev, p, 0.05, 0.05, IRON, lods=BOTH)
        s.beam(prev - Vector((0, 0.22, 0)), p - Vector((0, 0.22, 0)), 0.03, 0.03, IRON, lods=NEAR)
    prev = p
cross(s, XC, -13.0, 0.75, y=3.55, mat=IRON, size=0.055, solid=False)
s.push(-2.68, 0.05, -12.9, -1.9, 0, 0.04)
for i in range(6):
    s.tube((0.05 + i * 0.19, 0.05, 0), (0.05 + i * 0.19, 1.75 + 0.12 * math.sin(i * 0.6), 0), 0.015, sides=5, mat=IRON, lods=BOTH if i % 2 == 0 else NEAR)
for y in (0.2, 1.0, 1.65):
    s.beam((0.02, y, 0), (1.05, y, 0), 0.025, 0.05, IRON, lods=BOTH)
s.solid((0.53, 0.9, 0), (1.06, 1.8, 0.06), open=True)
s.pop()
# Camino de lajas hasta la puerta.
for i in range(9):
    z = -12.3 + i * 0.42
    s.box((XC + R.uniform(-0.25, 0.25), 0.015, z), (R.uniform(0.7, 1.2), 0.05, 0.36), TRIM, s.tint(0.15, 0.85), BOTH if i % 2 else NEAR, step=2, skip=("-y",))
s.box((-4.6, 0.16, -10.1), (0.55, 0.5, 1.7), "stone_rubble", ROCK, BOTH, step=1)
s.box((-4.6, 0.44, -10.1), (0.7, 0.09, 1.9), TRIM, lods=BOTH, step=2)
s.solid((-4.6, 0.24, -10.1), (0.68, 0.48, 1.9))

s.spot((3.40, BELL, -7.95), 0.0, 2)
s.spot((0.12, 0.29, 1.72), 0.0, 0)
s.save(OUT, DATA, "capilla en ruinas")
