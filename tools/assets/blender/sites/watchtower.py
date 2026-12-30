"""Torre de vigía: torre de madera de patas cruzadas con escalera en tramos, cabina con balcón y reflector; abajo, el campamento
de los que miraban. El balcón está roto de los dos lados: a la caja militar se llega por un tablón o de un salto.

    blender -b --factory-startup -P watchtower.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, Site, lerp
from parts_monte import (CANVAS, DARK, IRON, PAINT, PLANK, bunk, cable, campfire, chair, chest, cloth, cut_floor, deck, firewood, log,
                         plank_wall, rail, roof_solid, sandbag, stairs, stump, table, tin, tin_roof)
from parts_rock import coil, lathe

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("watchtower", seed=29)
R = s.rng

RISE, RUN, N = 0.34, 0.30, 7
LEVEL = (N + 1) * RISE
FLOOR = LEVEL * 4
FOOT, HEAD = 3.0, 2.45
OXIDE = (1.0, 0.60, 0.46)


def half(y):
    """Media planta de la torre a esa altura, por el eje de las patas."""
    return lerp(FOOT, HEAD, min(1.0, max(0.0, y / (FLOOR - 0.2))))


# --- Torre: patas, anillos y cruces -----------------------------------------------------------------------------------------
s.chunk("c00")
for sx in (-1, 1):
    for sz in (-1, 1):
        cuts = (-0.3, LEVEL, LEVEL * 2, LEVEL * 3, FLOOR - 0.22)
        for y0, y1 in zip(cuts, cuts[1:]):
            s.beam((sx * half(y0), y0, sz * half(y0)), (sx * half(y1), y1, sz * half(y1)), 0.27, 0.27, DARK, s.tint(0.08, 1.0))
            m = (max(y0, 0) + y1) / 2
            s.solid((sx * half(m), m, sz * half(m)), (0.34, y1 - max(y0, 0), 0.34))
        s.box((sx * FOOT, 0.14, sz * FOOT), (0.66, 0.46, 0.66), "concrete_mossy", lods=BOTH, step=2)
        s.solid((sx * FOOT, 0.18, sz * FOOT), (0.66, 0.36, 0.66))
for face in range(4):
    s.push(yaw=face * math.pi / 2)
    for k in range(1, 5):
        y = LEVEL * k - (0.30 if k < 4 else 0.24)
        h = half(y)
        s.beam((-h - 0.3, y, -h - 0.02), (h + 0.3, y, -h - 0.02), 0.13, 0.22, DARK, s.tint(0.08, 0.95))
    for lo, hi in ((0.35, LEVEL * 2 - 0.45), (LEVEL * 2 - 0.15, FLOOR - 0.45)):
        a, b = half(lo), half(hi)
        for e in (-1, 1):
            q = 0.16 * e - 0.02
            s.beam((-e * a, lo, -a + q), (e * b, hi, -b + q), 0.07, 0.17, DARK, s.tint(0.08, 0.9))
            if lo > 1:
                continue
            for i in range(4):
                # Hasta donde llega la cabeza: más arriba la cruz pasa por encima.
                y = lo + 0.24 + i * 0.44
                t = (y - lo) / (hi - lo)
                s.solid((lerp(-e * a, e * b, t), y, lerp(-a, -b, t) + q), (0.62, 0.46, 0.12))
        s.tube((0, (lo + hi) / 2 + 0.03, -(a + b) / 2 - 0.24), (0, (lo + hi) / 2 + 0.03, -(a + b) / 2 + 0.24), 0.045, sides=8, mat=IRON, lods=NEAR)
    s.pop()

# --- Escalera: cuatro tramos ida y vuelta, con descansos ------------------------------------------------------------------------
s.chunk("c01")
LANE = (0.575, 1.725)
for k in range(4):
    left = k % 2 == 0
    s_yaw = math.pi / 2 if left else -math.pi / 2
    x0 = 1.05 if left else -1.05
    # Baranda de los dos lados; la del medio la comparten los dos carriles.
    stairs(s, x0, LEVEL * k, LANE[k % 2], s_yaw, N, RISE, RUN, 1.06, rails=(1, 1))
    if k == 3:
        break
    y = LEVEL * (k + 1)
    a, b = (-2.12, -1.05) if left else (1.05, 2.12)
    deck(s, a, b, 0.0, 2.28, y, along="z", solid=0.2)
    for z in (0.02, 2.26):
        s.beam((a, y - 0.12, z), (b, y - 0.12, z), 0.08, 0.14, DARK)
    for x in (a + 0.05, b - 0.05):
        s.beam((x, y - 0.22, -half(y)), (x, y - 0.22, half(y)), 0.09, 0.16, DARK, lods=BOTH)
    out = a if left else b
    rail(s, [(out, 0.02), (out, 2.28)], y)
    inner = b if left else a
    rail(s, [(out, 0.02), (inner, 0.02)], y, gap=2)
    rail(s, [(out, 2.28), (inner, 2.28)], y, gap=2)

# --- Piso de arriba: cabina y balcón, con la trampa de la escalera y dos pedazos caídos --------------------------------------------
s.chunk("c02")
WIDE = 3.62
HATCH = (-1.52, 1.05, 1.12, 2.30)
GAP = (2.46, WIDE, -1.35, 0.35)
CORNER = (-WIDE, -1.1, 2.46, WIDE)
SIDE = (-WIDE, -2.46, 0.9, 2.46)
deck(s, -WIDE, WIDE, -WIDE, WIDE, FLOOR, along="x", holes=(HATCH, GAP, CORNER, SIDE), solid=0.2, base=0.92)
for i in range(9):
    x = -WIDE + 0.12 + (2 * WIDE - 0.24) * i / 8
    z1 = 2.4 if x < -1.1 else WIDE
    if -1.6 < x < 1.1:
        for a, b in ((-WIDE, 1.08), (2.34, z1)):
            s.beam((x, FLOOR - 0.14, a), (x, FLOOR - 0.14, b), 0.09, 0.17, DARK, lods=BOTH)
    else:
        s.beam((x, FLOOR - 0.14, -WIDE), (x, FLOOR - 0.14, z1 if x > -2.5 else 0.9), 0.09, 0.17, DARK, lods=BOTH)
# El tablón que quedó cruzado sobre el agujero, y las puntas rotas.
s.beam((2.94, FLOOR - 0.005, -1.75), (2.98, FLOOR + 0.0, 0.75), 0.40, 0.05, PLANK, (1.0, 0.92, 0.78))
s.solid((2.96, FLOOR - 0.03, -0.5), (0.40, 0.10, 2.5))
s.beam((-3.3, FLOOR - 0.1, 0.9), (-3.15, FLOOR - 1.2, 1.35), 0.2, 0.05, PLANK, lods=NEAR)
s.beam((-1.2, FLOOR - 0.05, 2.9), (-1.7, FLOOR - 0.9, 3.0), 0.2, 0.05, PLANK, lods=NEAR)
for face in range(4):
    s.push(yaw=face * math.pi / 2)
    for x in (-HEAD, HEAD):
        s.beam((x, FLOOR - 1.35, -half(FLOOR - 1.35)), (x, FLOOR - 0.24, -WIDE + 0.12), 0.11, 0.13, DARK)
    s.pop()
# Baranda del balcón: sigue el borde y se corta en los agujeros.
E = WIDE - 0.06
rail(s, [(-E, 0.85), (-E, -E), (E, -E), (E, -1.4)], FLOOR, mids=2)
rail(s, [(E, 0.4), (E, E), (-1.05, E)], FLOOR, mids=2)
s.beam((E, FLOOR + 0.95, -1.4), (E - 0.15, FLOOR + 0.1, -0.6), 0.07, 0.07, DARK, lods=NEAR)
# Baranda de la trampa: por el lado del cuarto y por la punta baja.
rail(s, [(1.0, 1.08), (-1.56, 1.08), (-1.56, 2.30)], FLOOR, high=0.95)

s.chunk("c03")
C, TOP = 2.4, FLOOR + 2.55
RIDGE = TOP + 1.15
front = [(0.5, FLOOR + 1.0, 2.7, FLOOR + 2.0), (3.35, FLOOR, 4.35, FLOOR + 2.1)]
wide = [(0.6, FLOOR + 1.0, 2.2, FLOOR + 2.0), (2.6, FLOOR + 1.0, 4.2, FLOOR + 2.0)]
plank_wall(s, (-C, -C), (C, -C), FLOOR, TOP, front, base=OXIDE)
plank_wall(s, (-C, C), (C, C), FLOOR, TOP, [(1.2, FLOOR + 1.1, 3.6, FLOOR + 2.0)], base=OXIDE, missing=0.03)
gable = lambda x: TOP + 1.08 * (1 - abs(x - C) / C)
plank_wall(s, (-C, -C), (-C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
plank_wall(s, (C, -C), (C, C), FLOOR, TOP, wide, top=gable, base=OXIDE)
s.window((-C + 0.5, -C), (-C + 2.7, -C), FLOOR + 1.0, FLOOR + 2.0, cols=4, broken=0.5)
s.window((-C + 1.2, C), (-C + 3.6, C), FLOOR + 1.1, FLOOR + 2.0, cols=4, broken=0.6)
for x in (-C, C):
    for a, b in ((0.6, 2.2), (2.6, 4.2)):
        s.window((x, -C + a), (x, -C + b), FLOOR + 1.0, FLOOR + 2.0, cols=3, broken=0.55)
s.plank_door((-C + 3.38, -C - 0.02), 0.94, 2.04, 1.95 + math.pi / 2 - 0.25, y=FLOOR, solid=True)
for sx in (-1, 1):
    for sz in (-1, 1):
        s.box((sx * C, FLOOR + 1.2, sz * C), (0.16, 2.4, 0.16), DARK, lods=BOTH, step=3)
# Techo a dos aguas: tapa el balcón.
OVER = 3.80
fall = (RIDGE - TOP) / C
for i in range(7):
    x = -3.4 + 6.8 * i / 6
    for e in (-1, 1):
        s.beam((x, RIDGE - 0.02, 0), (x, RIDGE - fall * OVER - 0.02, e * OVER), 0.07, 0.13, DARK, lods=BOTH if i in (0, 3, 6) else NEAR)
for e in (-1, 1):
    for t in (0.12, 0.45, 0.78, 0.98):
        s.beam((-3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), (3.55, RIDGE + 0.07 - fall * OVER * t, e * OVER * t), 0.06, 0.06, DARK, lods=NEAR)
    tin_roof(s, (-3.6, RIDGE + 0.12, 0), (7.2, 0, 0), (0, -fall * OVER, e * OVER), rust=0.7, length=2.2, skip=((6, 1),) if e > 0 else ((1, 1),))
for i in range(4):
    x = -3.65 + 1.82 * i
    for e in (-1, 1):
        tin(s, (x, RIDGE + 0.19, 0), (0, -0.10, e * 0.22), (1.88, 0, 0), "corrugated_grey", s.tint(0.1, 0.8))
# Choque del techo en 4 escalones por faldón (2 en fila alta y 2 en fila baja), respetando las 2 chapas faltantes: (6, 1) en e>0 y (1, 1) en e<0.
for k in range(4):
    t = (k + 0.5) / 4
    y = lerp(RIDGE, RIDGE - fall * OVER, t) - 0.2 / 2 + 0.05
    w = OVER / 4 + 0.03
    for e in (-1, 1):
        z = e * OVER * t
        if k < 2:
            s.solid((0, y, z), (7.2, 0.2, w))
        else:
            gap = (1.24, 2.00) if e > 0 else (-2.76, -2.00)
            for x0, x1 in ((-3.6, gap[0]), (gap[1], 3.6)):
                s.solid(((x0 + x1) / 2, y, z), (x1 - x0, 0.2, w))

# --- Adentro -----------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
bunk(s, -1.88, FLOOR, -1.35, long=1.85, wide=0.8, blanket=(0.38, 0.44, 0.34))
table(s, -0.35, FLOOR, -1.98, w=1.7, d=0.62)
chair(s, -0.2, FLOOR, -1.25, 0.5)
s.push(-0.75, FLOOR + 0.78, -2.02, math.pi - 0.15)
s.box((0, 0.17, 0), (0.56, 0.34, 0.32), PAINT, (0.44, 0.50, 0.38), NEAR, step=1)
for q in (-0.17, 0.02):
    s.tube((q, 0.22, -0.16), (q, 0.22, -0.185), 0.055, sides=10, mat="glass_dirty", lods=NEAR)
for q in (-0.2, -0.1, 0.0, 0.1, 0.2):
    s.tube((q, 0.08, -0.16), (q, 0.08, -0.19), 0.022, sides=7, mat=DARK, lods=NEAR)
s.pop()
s.box((0.12, FLOOR + 0.79, -1.95), (0.42, 0.012, 0.30), CANVAS, (1.0, 0.98, 0.9), NEAR)
s.tube((0.38, FLOOR + 0.78, -1.86), (0.38, FLOOR + 0.88, -1.86), 0.04, sides=9, mat=PAINT, tint=(0.8, 0.8, 0.75), lods=NEAR)
# Estufita de tambor con el caño por el techo.
s.push(0.86, FLOOR, 0.62)
s.tube((0, 0.14, 0), (0, 0.72, 0), 0.20, sides=14, mat=IRON, tint=(0.62, 0.52, 0.48))
s.box((0, 0.012, 0), (0.7, 0.02, 0.7), IRON, (0.55, 0.5, 0.48), NEAR)
for a in (0.5, 2.6, 4.7):
    s.beam((math.cos(a) * 0.17, 0, math.sin(a) * 0.17), (math.cos(a) * 0.15, 0.18, math.sin(a) * 0.15), 0.035, 0.035, IRON, lods=NEAR)
s.box((0, 0.36, -0.195), (0.20, 0.18, 0.03), IRON, (0.4, 0.36, 0.34), NEAR)
s.tube((0, 0.72, 0), (0, 3.55, 0), 0.06, sides=8, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
s.tube((0, 3.55, 0), (0, 3.68, 0), 0.13, 0.02, sides=9, mat=IRON, lods=NEAR)
s.solid((0, 0.4, 0), (0.42, 0.8, 0.42))
s.pop()
for i in range(7):
    s.beam((-2.30, FLOOR + 0.5, 0.42 + i * 0.045), (-2.30, FLOOR + 0.78 + 0.01 * (i % 2), 0.42 + i * 0.045), 0.018, 0.018, DARK, lods=NEAR)
s.box((-0.02, FLOOR + 2.22, -2.35), (1.1, 0.26, 0.015), PLANK, (1.0, 0.9, 0.7), NEAR)
s.box((-2.33, FLOOR + 1.45, 0.0), (0.015, 0.75, 0.50), CANVAS, (1.0, 0.96, 0.82), NEAR)
s.box((-2.318, FLOOR + 1.52, -0.05), (0.012, 0.16, 0.14), PAINT, (0.75, 0.20, 0.14), NEAR)
s.box((-2.2, FLOOR + 2.08, 1.5), (0.26, 0.03, 1.2), PLANK, lods=NEAR)
for i in range(5):
    s.tube((-2.2, FLOOR + 2.095, 1.05 + i * 0.2), (-2.2, FLOOR + 2.22, 1.05 + i * 0.2), 0.05, sides=8, mat=PAINT, tint=s.tint(0.3, 0.75), lods=NEAR)
s.tube((0.62, FLOOR, -2.1), (0.62, FLOOR + 0.42, -2.1), 0.15, sides=12, mat=PAINT, tint=(0.5, 0.55, 0.42), lods=NEAR)
s.lantern(0.2, FLOOR + 1.86, -0.4, reach=15.0)

# --- Reflector en la esquina, pluma con roldana y mástil ------------------------------------------------------------------------------
s.push(-3.02, FLOOR, -3.02, math.pi / 4)
s.tube((0, 0, 0), (0, 1.0, 0), 0.07, sides=9, mat=IRON)
s.tube((0, 0, 0), (0, 0.05, 0), 0.22, sides=12, mat=IRON, lods=NEAR)
for e in (-1, 1):
    s.beam((e * 0.36, 0.98, 0), (e * 0.36, 1.42, 0), 0.05, 0.03, IRON)
s.beam((-0.38, 1.0, 0), (0.38, 1.0, 0), 0.05, 0.05, IRON)
s.push(0, 1.42, 0, 0, -math.pi / 2 - 0.30)
lathe(s, [(0.02, -0.30), (0.20, -0.24), (0.33, -0.05), (0.36, 0.16), (0.33, 0.16)], PAINT, 18, (0.52, 0.56, 0.44))
lathe(s, [(0.33, 0.13), (0.01, 0.10)], "lamp_glow", 18, (1, 1, 1), smooth=False)
lathe(s, [(0.37, 0.12), (0.37, 0.19), (0.33, 0.19)], IRON, 18, (0.8, 0.75, 0.7), NEAR)
s.pop()
s.lamp((0, 1.35, -0.55), 24.0, 0xFFE2A8)
s.solid((0, 0.85, 0), (0.6, 1.7, 0.6))
s.pop()
s.beam((-1.9, TOP + 0.15, -0.55), (-4.9, TOP - 0.05, -0.55), 0.13, 0.16, DARK)
s.beam((-2.45, FLOOR + 1.1, -0.55), (-4.1, TOP - 0.05, -0.55), 0.09, 0.10, DARK)
s.tube((-4.72, TOP - 0.28, -0.61), (-4.72, TOP - 0.28, -0.49), 0.15, sides=12, mat=IRON)
s.tube((-4.60, TOP - 0.28, -0.55), (-4.58, 1.0, -0.55), 0.016, sides=5, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
s.tube((-4.86, TOP - 0.28, -0.55), (-3.42, FLOOR + 0.9, -0.55), 0.016, sides=5, mat=PLANK, tint=(0.8, 0.7, 0.5), caps=False)
s.tube((2.6, RIDGE - 0.3, 0), (2.6, RIDGE + 3.4, 0), 0.05, 0.03, sides=8, mat=IRON)
for y, w in ((2.6, 0.75), (2.9, 0.6), (3.2, 0.45)):
    s.beam((2.6 - w, RIDGE + y, 0), (2.6 + w, RIDGE + y, 0), 0.03, 0.03, IRON, lods=BOTH)
for p in ((-3.3, RIDGE + 0.15, 0), (3.2, RIDGE - 1.9, 3.5), (3.2, RIDGE - 1.9, -3.5)):
    cable(s, (2.6, RIDGE + 2.3, 0), p, 0.05, 0.01, 3, lods=BOTH)


def flag(u, v):
    w = 0.10 * math.sin(u * 7 + v) * u
    return (2.6 + u * 1.15, RIDGE + 2.2 - v * 0.62 - 0.28 * u * u, w)


cloth(s, flag, 9, 5, tint=(0.62, 0.20, 0.15), keep=lambda u, v: not (u > 0.55 and abs(v - 0.5) < 0.12 + (u - 0.55) * 0.5))

# --- Abajo: carpa rota, fogón, leña, letrina y la carga que se soltó --------------------------------------------------------------------
s.chunk("c05")
s.push(-5.6, 0, -3.6, 0.55)


def tent(side):
    def fn(u, v):
        z = -1.5 + 3.0 * u
        top = 1.85 - (0.95 * max(0.0, u - 0.45) ** 1.3 * 2) - 0.07 * math.sin(u * math.pi)
        x = side * (1.35 * v + 0.09 * math.sin(v * math.pi) * -1)
        y = lerp(top, 0.02, v) - 0.12 * math.sin(v * math.pi) * (0.6 + 0.6 * u) + 0.03 * noise.noise(Vector((u * 5, v * 4, side * 3)))
        return (x, y, z)
    return fn


OLIVE = (0.50, 0.53, 0.38)
cloth(s, tent(-1), 12, 8, tint=OLIVE)
cloth(s, tent(1), 12, 8, tint=[c * 0.94 for c in OLIVE], keep=lambda u, v: not (0.30 < u < 0.52 + 0.15 * v and 0.25 < v < 0.85))
s.beam((0, 0, -1.48), (0, 1.9, -1.48), 0.06, 0.06, DARK)
s.beam((0, 0, 1.40), (0.35, 0.95, 1.30), 0.06, 0.06, DARK, lods=NEAR)
s.beam((0, 1.86, -1.55), (0, 1.80, 0.1), 0.05, 0.05, DARK, lods=NEAR)
for e in (-1, 1):
    cable(s, (0, 1.85, -1.5), (e * 0.7, 0.02, -2.6), 0.03, 0.01, 2, PLANK, (0.8, 0.7, 0.5))
# Choque de la carpa: faldón izquierdo intacto, derecho partido alrededor de la rasgadura (z in [-0.50, 0.35], v in [0.25, 0.85]) y cumbrera escalonada.
s.solid((-1.18, 0.24, 0.0), (0.34, 0.48, 3.0))
s.solid((-0.80, 0.65, -0.625), (0.46, 0.42, 1.75))
s.solid((-0.80, 0.54, 0.875), (0.46, 0.30, 1.25))
s.solid((-0.41, 1.12, -0.625), (0.38, 0.56, 1.75))
s.solid((-0.41, 0.88, 0.875), (0.38, 0.44, 1.25))
s.solid((1.18, 0.24, -1.00), (0.34, 0.48, 1.00))
s.solid((0.80, 0.65, -1.00), (0.46, 0.42, 1.00))
s.solid((0.41, 1.12, -1.00), (0.38, 0.56, 1.00))
s.solid((1.25, 0.11, -0.075), (0.22, 0.22, 0.85))
s.solid((1.18, 0.24, 0.925), (0.34, 0.48, 1.15))
s.solid((0.80, 0.54, 0.925), (0.47, 0.30, 1.15))
s.solid((0.40, 0.88, 0.925), (0.36, 0.44, 1.15))
s.solid((0.0, 1.61, -0.625), (0.52, 0.46, 1.75))
s.solid((0.0, 1.31, 0.575), (0.52, 0.50, 0.65))
s.solid((0.0, 1.04, 1.20), (0.52, 0.32, 0.60))
s.solid((0, 0.55, 1.25), (1.9, 1.1, 0.4))
s.box((0, 0.015, -0.1), (2.2, 0.03, 2.9), CANVAS, (0.42, 0.40, 0.32), BOTH, step=1.5)
s.spot((0, 0.03, -0.55), 0.0, 0)
s.pop()
campfire(s, -2.6, -6.2)
s.beam((-3.35, 0, -6.2), (-3.1, 1.15, -6.2), 0.05, 0.05, DARK, lods=NEAR)
s.beam((-1.85, 0, -6.2), (-2.1, 1.15, -6.2), 0.05, 0.05, DARK, lods=NEAR)
s.beam((-3.25, 1.08, -6.2), (-1.95, 1.08, -6.2), 0.04, 0.04, IRON, lods=NEAR)
s.tube((-2.6, 0.55, -6.2), (-2.6, 0.80, -6.2), 0.14, 0.16, sides=12, mat=IRON, tint=(0.4, 0.38, 0.37), lods=NEAR)
s.tube((-2.6, 0.80, -6.2), (-2.6, 1.08, -6.2), 0.008, sides=4, mat=IRON, lods=NEAR)
log(s, (-3.6, 0.2, -7.4), (-1.7, 0.2, -7.55), 0.2, 9)
s.solid((-2.65, 0.2, -7.48), (1.9, 0.4, 0.36), 0.08)
log(s, (-0.95, 0.2, -6.9), (-0.8, 0.2, -5.4), 0.2, 9)
s.solid((-0.88, 0.2, -6.15), (0.36, 0.4, 1.5), 0.1)
s.lantern(1.1, 2.05, -3.45, arm=(0.0, 0.5), reach=13.0)

s.chunk("c06")
firewood(s, 5.4, 0.6, math.pi / 2 + 0.05, long=2.6, high=1.15)
stump(s, 5.9, -1.9, 0.32, 0.45, axe=True)
for i in range(7):
    a = R.uniform(0, 6.28)
    x, z = 5.7 + math.cos(a) * R.uniform(0.6, 1.1), -1.9 + math.sin(a) * R.uniform(0.6, 1.1)
    s.tube((x, 0.06, z), (x + math.cos(a * 3) * 0.4, 0.07, z + math.sin(a * 3) * 0.4), 0.07, sides=5, mat="bark_log", lods=NEAR)
# Letrina, con la puerta colgando.
s.push(5.6, 0, 5.2, 0.7 + math.pi / 2, roll=0.045)
w, d, h = 0.62, 0.65, 2.1
plank_wall(s, (-w, -d), (w, -d), 0.02, h + 0.18, [(0.14, 0, 1.10, 1.95)], wide=0.16)
plank_wall(s, (-w, d), (w, d), 0.02, h - 0.08, wide=0.16)
plank_wall(s, (-w, -d), (-w, d), 0.02, h, wide=0.16)
plank_wall(s, (w, -d), (w, d), 0.02, h, wide=0.16)
tin(s, (-w - 0.15, h + 0.30, -d - 0.25), (2 * w + 0.3, 0, 0), (0, -0.34, 2 * d + 0.5))
s.solid((0, h + 0.15, 0), (2 * w + 0.2, 0.2, 2 * d + 0.4))
s.box((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5), PLANK, lods=NEAR)
s.solid((0, 0.24, 0.36), (2 * w - 0.06, 0.48, 0.5))
s.tube((0, 0.48, 0.34), (0, 0.486, 0.34), 0.14, sides=12, mat=DARK, tint=(0.15, 0.14, 0.13), lods=NEAR)
s.plank_door((-w + 0.16, -d - 0.02), 0.92, 1.88, 2.2, y=0.06)
s.pop()
# La carga que se soltó de la pluma: cajones reventados y la soga.
chest(s, -4.7, 0, -0.35, 0.95, 0.6, 0.6, 0.5, broken=True, solid=False)
s.solid((-4.7, 0.2, -0.35), (0.9, 0.4, 0.6), 0.5)
chest(s, -5.5, 0, 0.45, 0.7, 0.5, 0.5, -0.3)
chest(s, -5.42, 0.5, 0.5, 0.55, 0.36, 0.4, 0.4)
coil(s, -4.0, 0, 0.6, 0.30, 3)
for i in range(9):
    a = R.uniform(0, 6.28)
    q = R.uniform(0.5, 1.2)
    s.tube((-4.7 + math.cos(a) * q, 0.045, -0.35 + math.sin(a) * q), (-4.7 + math.cos(a) * q + 0.08, 0.045, -0.35 + math.sin(a) * q + 0.07), 0.045, sides=8, mat=PAINT, tint=(0.8, 0.76, 0.66), lods=NEAR)
s.drum(4.7, 3.3, tint=(0.44, 0.50, 0.38))
s.drum(5.1, 2.75, tint=(0.55, 0.28, 0.2))
# Parapeto de bolsas mirando al camino.
for k in range(3):
    for i in range(6 - k):
        a = -0.62 + (i + k * 0.5) * 0.235
        sandbag(s, 3.6 + math.sin(a) * 2.4, k * 0.20, -4.4 - math.cos(a) * 2.4 + 0.6, -a + R.uniform(-0.08, 0.08))
for i in range(3):
    a = -0.62 + (0.5 + i * 2) * 0.235
    s.solid((3.6 + math.sin(a) * 2.4, 0.32, -3.8 - math.cos(a) * 2.4), (1.16, 0.64, 0.38), -a)

# Botín: el catre de la cabina, la carpa (arriba) y la punta rota del balcón.
s.spot((-1.74, FLOOR, 0.42), 0.0, 0)
s.spot((3.05, FLOOR, 2.45), math.pi / 2, 2)
s.save(OUT, DATA, "torre de vigía")
