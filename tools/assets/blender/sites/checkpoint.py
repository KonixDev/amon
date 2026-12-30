"""Retén militar abandonado al lado del camino: barreras en zigzag, casilla con la valla rota, torre con reflector, contenedor-oficina
con un nido de bolsas en el techo, carpa con catres, camión quemado y la cola que nunca pasó.

    blender -b --factory-startup -P checkpoint.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_road import (CLOTH, ENAMEL, KHAKI, OLIVE, PAINT, RUBBER, RUST, STEEL, WOOD, aged, apron, barrel_fire, cable, car, chair, container, cot, crate,
                        fbm, generator, grid, jersey, letters, locker, pallet, radio, rag, railing, sandbags, skin, stairs, stretch, suitcase, table, truck, tyres, wire)

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("checkpoint", seed=61)
R = s.rng
RED, WHITE = (0.72, 0.16, 0.10), (0.84, 0.82, 0.76)

# --- Suelo: el carril y la playa de grava --------------------------------------------------------------------------------------
s.chunk("c00")
apron(s, 0, -6.2, 4.6, 8.6, "asphalt_cracked", 0.065, 9.0, step=1.5, tint=0.92)
s.solid((0, -0.02, -6.2), (8.2, 0.16, 15.6))

# --- Zigzag ------------------------------------------------------------------------------------------------------------------------
Q = math.pi / 2
G = 0.06
for x, z, yaw, stripes, chip in ((-3.25, -12.1, Q + 0.03, RED, 0), (-1.15, -12.15, Q - 0.04, RED, 0), (1.15, -8.5, Q + 0.02, None, 0), (3.3, -8.35, Q - 0.10, RED, 0.8),
                                 (-3.2, -5.0, Q - 0.03, None, 0), (-1.1, -4.9, Q + 0.07, RED, 0)):
    jersey(s, x, z, yaw, stripes=stripes, chip=chip, y=G - 0.02)
# Una corrida por algo que no frenó.
jersey(s, 4.9, -11.6, 0.55, stripes=RED, y=0.0)
tyres(s, 5.0, -8.4, 3)
tyres(s, -5.0, -12.2, 4)
tyres(s, -5.1, -5.2, 2)
s.push(-4.9, 0, -13.3, 0.12)
for x in (-0.72, 0.72):
    s.tube((x, -0.3, 0), (x, 2.55, 0), 0.035, sides=8, mat=RUST)
    s.solid((x, 1.2, 0), (0.09, 2.6, 0.09))
s.box((0, 1.95, -0.05), (1.75, 0.95, 0.035), PAINT, RED, BOTH, step=0.4)
s.box((0, 1.95, -0.02), (1.70, 0.90, 0.03), RUST, lods=NEAR)
letters(s, "ALTO", (0, 1.95, -0.069), 0.52, wide=0.28, thick=0.19, deep=0.006, lods=BOTH)
s.solid((0, 1.95, -0.035), (1.75, 0.95, 0.08))
s.pop()

# El auto que quedó en la requisa.
s.chunk("c01")
s.push(3.05, G, -4.3, math.pi + 0.16)
car(s, "sedan", (0.55, 0.66, 0.62), seed=11, doors=(("r", 1.05),), trunk=1.05, load=True, glass=0.6, wheels=(1, 1, 1, 1))
s.pop()
# Mesa de revisión y valijas abiertas en fila: nadie volvió a buscarlas.
table(s, 3.9, 0.03, 0.7, 0.12, (1.9, 0.78, 0.75), tint=(0.50, 0.52, 0.40))
suitcase(s, 3.45, 0.81, 0.72, 0.25, (0.62, 0.12, 0.42), (0.46, 0.30, 0.20))
s.push(3.45, 0.81, 0.97, 0.25, -1.1)
s.box((0, 0.21, 0.03), (0.62, 0.42, 0.05), CLOTH, (0.42, 0.28, 0.19), NEAR)
s.pop()
suitcase(s, 4.35, 0.81, 0.66, -0.3, (0.50, 0.16, 0.36), (0.26, 0.34, 0.36))
for i, (x, z, a, size, tint, up) in enumerate(((-1.75, -3.15, 0.1, (0.66, 0.22, 0.44), (0.50, 0.34, 0.22), 1), (-1.05, -3.2, -0.15, (0.55, 0.20, 0.40), (0.30, 0.38, 0.36), 1), (-0.45, -3.05, 0.5, (0.70, 0.22, 0.46), (0.60, 0.50, 0.36), 0),
                                                (0.25, -3.2, 0.1, (0.52, 0.2, 0.38), (0.44, 0.20, 0.16), 1), (4.95, 1.6, 0.8, (0.62, 0.2, 0.42), (0.52, 0.42, 0.30), 0))):
    suitcase(s, x, G + 0.01, z, a, size, tint, standing=bool(up))
for k in range(5):
    # Ropa tirada.
    x, z = -0.2 + 0.55 * k, -2.75 + 0.3 * math.sin(k * 2.2)
    c = [(0.5, 0.2, 0.18), (0.3, 0.36, 0.5), (0.66, 0.62, 0.52), (0.28, 0.32, 0.26), (0.6, 0.5, 0.3)][k]
    skin(s, lambda u, v: (x + u * 0.3 + 0.06 * math.sin(v * 5 + k), G + 0.045 + 0.05 * noise.noise((u * 2.2 + k, v * 2.2, 0.3)) - 0.03 * max(abs(u), abs(v)) ** 3, z + v * 0.24 + 0.05 * math.sin(u * 4)), [-1, -0.5, 0, 0.5, 1], [-1, -0.4, 0.4, 1], CLOTH, c, (0, 1, 0), NEAR)

# --- Casilla y valla -----------------------------------------------------------------------------------------------------------------
s.chunk("c02")
s.push(-4.35, 0, -1.55, 0.04)
w = 0.88
booth = aged((0.98, 0.95, 0.84), 0.45, 0.16, 21)
s.box((0, 0.05, 0), (2.0, 0.22, 2.0), "concrete_worn", s.tint(0.05, 0.9), BOTH, step=0.8)
s.solid((0, 0.04, 0), (2.0, 0.22, 2.0))
from parts_loader import pane, patch


def panel(x0, z0, x1, z1, y0, y1, out, lods=BOTH):
    n = Vector(out)
    for k, tone, l in ((0.025, booth, lods), (-0.025, (0.55, 0.56, 0.50), NEAR)):
        o = n * k
        patch(s, Vector((x0, y0, z0)) + o, Vector((x1, y0, z1)) + o, Vector((x1, y1, z1)) + o, Vector((x0, y1, z0)) + o, n * (1 if k > 0 else -1), ENAMEL, tone, l)
    s.beam((x0, y1, z0), (x1, y1, z1), 0.07, 0.05, ENAMEL, (0.7, 0.68, 0.6), NEAR)


F0 = 0.15
for sx in (-1, 1):
    for sz in (-1, 1):
        s.box((sx * w, 1.28, sz * w), (0.09, 2.28, 0.09), ENAMEL, (0.78, 0.76, 0.66), BOTH, step=0.8)
    panel(sx * w, -w, sx * w, w, F0, 1.10, (sx, 0, 0))
    panel(sx * w, -w, sx * w, w, 2.05, 2.40, (sx, 0, 0))
    s.solid((sx * w, 0.62, 0), (0.09, 0.98, 2 * w))
    s.solid((sx * w, 2.23, 0), (0.09, 0.36, 2 * w))
panel(-w, -w, w, -w, F0, 1.10, (0, 0, -1))
panel(-w, -w, w, -w, 2.05, 2.40, (0, 0, -1))
s.solid((0, 0.62, -w), (2 * w, 0.98, 0.09))
s.solid((0, 2.23, -w), (2 * w, 0.36, 0.09))
panel(-w, w, -0.30, w, F0, 2.40, (0, 0, 1))
s.solid((-0.60, 1.28, w), (0.60, 2.26, 0.09))
panel(-0.30, w, w, w, 2.18, 2.40, (0, 0, 1))
pane(s, (-w + .05, 1.12, -w), (w - .05, 1.12, -w), (w - .05, 2.03, -w), (-w + .05, 2.03, -w), (0, 0, -1), 0.4)
pane(s, (-w, 1.12, -w + .05), (-w, 1.12, w - .05), (-w, 2.03, w - .05), (-w, 2.03, -w + .05), (-1, 0, 0))
s.box((0, 2.46, 0), (2.25, 0.10, 2.25), ENAMEL, (0.66, 0.24, 0.16), BOTH, step=0.8)
s.solid((0, 2.46, 0), (2.25, 0.12, 2.25))
s.box((0, 1.06, -0.62), (1.6, 0.04, 0.42), WOOD, (0.55, 0.5, 0.45), NEAR)
s.box((0.3, 1.095, -0.62), (0.30, 0.03, 0.22), CLOTH, (0.62, 0.56, 0.42), NEAR)
s.tube((-0.45, 1.08, -0.6), (-0.45, 1.17, -0.6), 0.04, sides=8, mat=ENAMEL, tint=(0.8, 0.8, 0.75), lods=NEAR)
chair(s, -0.35, F0, 0.15, 2.6, True)
s.pop()
# La valla: contrapeso, brazo a rayas quebrado en la punta.
s.push(-2.85, 0, -1.75)
s.box((0, 0.5, 0), (0.30, 1.1, 0.34), PAINT, (0.60, 0.56, 0.42), BOTH, step=0.6)
s.solid((0, 0.5, 0), (0.32, 1.1, 0.36))
tip = Vector((3.7, 2.05, 0))
a = Vector((-0.65, 0.72, -0.02))
for i in range(8):
    p, q = a.lerp(tip, i / 8), a.lerp(tip, (i + 1) / 8)
    s.beam(p, q, 0.07, 0.10, PAINT, RED if i % 2 else WHITE, BOTH)
s.beam(tip + Vector((0.02, 0, 0)), tip + Vector((0.55, -1.25, 0.12)), 0.07, 0.10, PAINT, RED, BOTH)
s.beam(tip + Vector((0.55, -1.25, 0.12)), tip + Vector((0.80, -1.85, 0.18)), 0.07, 0.10, PAINT, WHITE, BOTH)
s.box((-0.66, 0.66, 0), (0.34, 0.36, 0.26), "concrete_worn", lods=BOTH)
s.pop()
sandbags(s, (-5.7, -3.35), (-3.2, -3.3), 6, ragged=0.35)
# Nido junto al carril.
sandbags(s, (3.5, -1.55), (5.8, -1.65), 6, ragged=0.3)
sandbags(s, (5.95, -1.35), (5.9, 0.2), 5, ragged=0.4)

# --- Torre de vigilancia ------------------------------------------------------------------------------------------------------------------
s.chunk("c03")
TOP = 3.2
s.push(8.6, 0, -5.4)
for sx in (-1, 1):
    for sz in (-1, 1):
        s.beam((sx * 1.62, -0.2, sz * 1.62), (sx * 1.42, TOP, sz * 1.42), 0.18, 0.18, "timber_dark", lods=BOTH)
        s.box((sx * 1.60, 0.02, sz * 1.60), (0.46, 0.24, 0.46), "concrete_worn", lods=BOTH)
        s.solid((sx * 1.52, TOP / 2, sz * 1.52), (0.26, TOP, 0.26))
        s.beam((sx * 1.42, TOP, sz * 1.42), (sx * 1.42, 5.35 if sz < 0 else 5.1, sz * 1.42), 0.12, 0.12, "timber_dark", lods=BOTH)
for sx in (-1, 1):
    s.beam((sx * 1.60, 0.35, -1.6), (sx * 1.46, 2.95, 1.46), 0.05, 0.13, "timber_dark", lods=BOTH)
    s.beam((sx * 1.60, 0.35, 1.6), (sx * 1.46, 2.95, -1.46), 0.05, 0.13, "timber_dark", lods=BOTH)
s.beam((-1.60, 0.35, -1.6), (1.46, 2.95, -1.46), 0.05, 0.13, "timber_dark", lods=BOTH)
s.beam((1.60, 0.35, -1.6), (-1.46, 2.95, -1.46), 0.05, 0.13, "timber_dark", lods=BOTH)
for z in (-1.42, 0, 1.42):
    s.beam((-1.6, TOP - 0.17, z), (1.6, TOP - 0.17, z), 0.12, 0.20, "timber_dark", lods=BOTH)
for i in range(15):
    s.box((-1.55 + 3.1 * (i + 0.5) / 15, TOP - 0.03, 0), (3.1 / 15 - 0.012, 0.06, 3.2), WOOD, s.tint(0.16, 0.72), NEAR, step=1.7)
s.box((0, TOP - 0.03, 0), (3.1, 0.06, 3.2), WOOD, (0.7, 0.7, 0.68), FAR)
s.solid((0, TOP - 0.10, 0), (3.1, 0.20, 3.2))
# Antepecho de tablas y bolsas; atrás queda el hueco de la escalera.
for a, b in (((-1.5, -1.52), (1.5, -1.52)), ((-1.5, -1.5), (-1.5, 1.5)), ((1.5, -1.5), (1.5, 1.5)), ((-1.5, 1.52), (-0.76, 1.52)), ((0.76, 1.52), (1.5, 1.52))):
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    for k in range(4):
        if L > 2 and k == 3 and a[0] == b[0] == 1.5:
            continue
        s.beam((a[0], TOP + 0.13 + 0.25 * k, a[1]), (b[0], TOP + 0.13 + 0.25 * k + R.uniform(-.02, .02), b[1]), 0.03, 0.21, WOOD, s.tint(0.16, 0.7), BOTH)
    h = 0.75 if L > 2 and a[0] == b[0] == 1.5 else 1.0
    s.solid(((a[0] + b[0]) / 2, TOP + h / 2, (a[1] + b[1]) / 2), (max(0.08, abs(b[0] - a[0])), h, max(0.08, abs(b[1] - a[1]))))
sandbags(s, (-1.35, -1.28), (1.35, -1.28), 6, TOP, ragged=0.4)
s.sheet_roof((-1.95, 5.62, -2.0), (3.9, 0, 0), (0, -0.40, 4.0), rust=0.6, length=2.1, skip=((3, 1),))
for z in (-1.42, 1.42):
    s.beam((-1.8, 5.40 - 0.1 * (z > 0) * 2.6, z), (1.8, 5.40 - 0.1 * (z > 0) * 2.6, z), 0.09, 0.12, "timber_dark", lods=BOTH)
for x in (-1.42, 0, 1.42):
    s.beam((x, 5.56, -1.9), (x, 5.17, 1.9), 0.07, 0.09, "timber_dark", lods=NEAR)
# Techo de la torre en 3 tramos respetando el hueco de la chapa faltante (3, 1) (x in [0.39, 1.17], z in [0, 2]).
s.solid((0, 5.52, -1.0), (3.9, 0.20, 2.0))
s.solid((-0.78, 5.32, 1.0), (2.34, 0.20, 2.0))
s.solid((1.56, 5.32, 1.0), (0.78, 0.20, 2.0))
stairs(s, 0, 0, 1.6 + 8 * 0.29, 0, 8, TOP / 8, 0.29, 1.42, mat="timber_dark", tread_mat=WOOD, tint=(0.62, 0.56, 0.5))
# Reflector, apuntado al carril.
s.push(-1.30, TOP + 1.02, -1.50, 0.75, -0.30)
s.tube((0, 0, 0), (0, 0.34, 0), 0.03, sides=8, mat=RUST, lods=BOTH)
s.tube((0, 0.52, 0.22), (0, 0.52, -0.12), 0.17, 0.26, sides=16, mat=PAINT, tint=OLIVE)
s.tube((0, 0.52, -0.12), (0, 0.52, -0.17), 0.275, sides=16, mat=RUST, tint=STEEL)
s.tube((0, 0.52, -0.171), (0, 0.52, -0.185), 0.23, sides=16, mat="lamp_glow", tint=(1, 0.93, 0.78))
s.lamp((0, 0.50, -0.45), 20.0, 0xFFDFA8)
s.pop()
s.spot((0.98, TOP, -0.35), math.pi / 2, grade=2)
crate(s, -1.1, TOP, 1.2, (0.55, 0.34, 0.4), 0.2, (0.42, 0.46, 0.30))
s.tube((-1.0, TOP + 0.34, 1.2), (-1.0, TOP + 0.56, 1.2), 0.06, sides=10, mat=PAINT, tint=OLIVE, lods=NEAR)
# Al pie, municiones vacías.
crate(s, 1.0, 0.03, -0.7, (0.95, 0.42, 0.5), 0.1, (0.40, 0.44, 0.28))
crate(s, 1.05, 0.45, -0.72, (0.9, 0.36, 0.45), -0.12, (0.44, 0.46, 0.30))
crate(s, 0.95, 0.03, 0.15, (0.8, 0.4, 0.5), 0.35, (0.38, 0.42, 0.28))
s.pop()

# --- Contenedor-oficina ----------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
s.push(-8.6, 0.03, 4.9, -1.36)
container(s, (0.56, 0.66, 0.38), doors=(1.95, 2.35), holes=((-1, -0.7, 1.05, 0.9, 1.95),), seed=3, inside=(0.80, 0.86, 0.72), inside_mat="plaster_damp")
F = 0.17
s.chunk("c05")
table(s, 0.72, F, 0.45, math.pi / 2, (1.7, 0.76, 0.68), tint=(0.52, 0.48, 0.42))
radio(s, 0.80, F + 0.76, 0.85, math.pi / 2, (0.56, 0.36, 0.34))
radio(s, 0.84, F + 0.76, 0.22, math.pi / 2 - 0.2, (0.36, 0.24, 0.28), (0.44, 0.44, 0.38))
for k in range(3):
    s.push(0.62 + 0.05 * k, F + 0.768 + 0.006 * k, -0.15 + 0.03 * k, 0.4 * k)
    s.box((0, 0, 0), (0.22, 0.005, 0.30), "plaster_damp", (0.92, 0.88, 0.74), NEAR)
    s.pop()
chair(s, 0.10, F, 0.35, -1.9, True)
# El mapa: costa, caminos y lo que habían marcado en rojo.
s.push(1.128, 1.58, 0.45, math.pi / 2)
s.box((0, 0, 0.012), (1.70, 1.02, 0.03), WOOD, (0.5, 0.45, 0.4), BOTH, step=0.6)
s.box((0, 0, -0.006), (1.60, 0.92, 0.006), "plaster_damp", (0.60, 0.72, 0.74), NEAR, step=0.4)
isle = [Vector(((0.52 + 0.10 * fbm((math.cos(t) * 1.7, math.sin(t) * 1.7, 5), 4) * 3) * math.cos(t), (0.30 + 0.07 * fbm((math.cos(t) * 1.7, math.sin(t) * 1.7, 5), 4) * 3) * math.sin(t), -0.0125)) for t in [2 * math.pi * i / 28 for i in range(28)]]
for p, q in zip(isle, isle[1:] + isle[:1]):
    s.poly([(0, 0, -0.0125), p, q], (0, 0, -1), [(0, 0), (p.x * UV, p.y * UV), (q.x * UV, q.y * UV)], "plaster_damp", (0.90, 0.72, 0.40), NEAR)
for p, q in (((-0.40, -0.05), (-0.10, 0.08)), ((-0.10, 0.08), (0.18, -0.02)), ((0.18, -0.02), (0.42, 0.10)), ((-0.10, 0.08), (-0.02, 0.24)), ((0.18, -0.02), (0.14, -0.20))):
    s.beam((*p, -0.014), (*q, -0.014), 0.004, 0.012, RUBBER, (0.35, 0.30, 0.26), NEAR)
for x, y in ((-0.33, 0.02), (0.10, 0.02), (0.36, 0.08), (0.10, -0.18)):
    for k in range(8):
        t0, t1 = k * math.pi / 4, (k + 1) * math.pi / 4
        s.beam((x + math.cos(t0) * 0.055, y + math.sin(t0) * 0.055, -0.016), (x + math.cos(t1) * 0.055, y + math.sin(t1) * 0.055, -0.016), 0.004, 0.010, PAINT, (0.85, 0.10, 0.06), NEAR)
s.pop()
locker(s, -0.93, F, 1.75, math.pi / 2, (0.44, 0.48, 0.38), 2, 0.9)
crate(s, 0.85, F, 1.72, (0.6, 0.42, 0.5), 0.1, (0.42, 0.44, 0.30))
s.spot((0.10, F, 2.48), 0.0, grade=1)
s.lantern(-0.35, 2.02, -0.9, reach=9.0)
# Nido en el techo: se sube por los cajones de al lado y se sale por arriba.
for a, b in (((-0.98, -2.7), (0.98, -2.7)), ((-1.0, -2.6), (-1.0, -0.5))):
    sandbags(s, a, b, 5, 2.59, ragged=0.45)
s.box((0.35, 2.64, -1.2), (0.75, 0.10, 1.85), CLOTH, (0.40, 0.42, 0.28), BOTH, step=0.8)
s.tube((0.95, 2.55, 2.7), (0.95, 6.6, 2.7), 0.022, 0.008, sides=6, mat=RUST)
s.tube((0.95, 3.4, 2.7), (0.2, 2.6, 2.6), 0.006, sides=4, mat=RUST, caps=False, lods=NEAR)
crate(s, 1.80, -0.03, 2.35, (1.0, 0.86, 1.0), 0.05, (0.46, 0.50, 0.32))
crate(s, 1.85, -0.03, 1.20, (1.1, 0.86, 1.1), -0.05, (0.60, 0.55, 0.48))
crate(s, 1.82, 0.83, 1.20, (0.95, 0.84, 0.95), 0.08, (0.46, 0.50, 0.32))
s.pop()

# --- Camión quemado --------------------------------------------------------------------------------------------------------------------------------
s.chunk("c06")
s.push(-9.0, -0.02, -5.5, 2.72)
truck(s, 2.0)
s.spot((0.35, 1.16, 0.45), 0.12, grade=0)
crate(s, 0.45, 0.02, 4.45, (1.0, 0.40, 0.62), 0.1, (0.40, 0.36, 0.32))
crate(s, 0.40, 0.02, 3.78, (1.05, 0.78, 0.66), -0.06, (0.44, 0.46, 0.32))
s.pop()
# El suelo tiznado.
apron(s, -9.0, -5.6, 2.6, 3.5, "gravel_ballast", 0.035, 2.0, step=1.6, tint=0.26, wobble=0.35, power=2.0, fall=0.08)

# --- Carpa ----------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c07")
s.push(7.9, 0, 6.0, 0.62)
HW, HL, EAVE, RIDGE = 2.3, 2.75, 1.60, 2.78
olive = lambda u, v, p: [c * (0.85 + 0.35 * noise.noise(p * 0.8) + 0.12 * noise.noise(p * 4)) for c in (0.46, 0.50, 0.30)]
under = (0.25, 0.27, 0.17)
zs = grid(-HL, HL, 0.55)
for sg in (-1, 1):
    slope = lambda z, t: (sg * (HW + 0.12) * t, RIDGE + (EAVE - 0.04 - RIDGE) * t - 0.10 * math.sin((z + HL) / 1.833 % 1 * math.pi) * math.sin(t * math.pi), z)
    hole = (lambda z, t: fbm((z * 1.1 + 4, t * 2.2, 1.0), 3) - 0.13) if sg > 0 else (lambda z, t: -1.0)
    rag(s, slope, zs, [0, 0.25, 0.5, 0.75, 1.0], hole, CLOTH, olive, (sg * 0.5, 1, 0), under)
    skin(s, slope, [-HL, HL], [0, 1.0], CLOTH, (0.46, 0.50, 0.30), (sg * 0.5, 1, 0), FAR)
    wall = lambda z, t: (sg * (HW + 0.05 * math.sin(z * 5) * t), EAVE * (1 - t) + 0.02, z)
    skin(s, wall, grid(-HL, HL, 0.45), [0, 0.5, 1], CLOTH, olive, (sg, 0, 0), NEAR, back=under, gap=0.02)
    skin(s, wall, [-HL, HL], [0, 1], CLOTH, (0.42, 0.46, 0.28), (sg, 0, 0), FAR)
    s.solid((sg * HW, EAVE / 2, 0), (0.08, EAVE, 2 * HL))
    if sg < 0:
        for k in range(3):
            t = (k + 0.5) / 3
            s.solid((sg * HW * t, RIDGE + (EAVE - RIDGE) * t, 0), (HW / 3 + 0.02, 0.30 if k else 0.24, 2 * HL))
    else:
        ts = [0.0, 0.25, 0.5, 0.75, 1.0]
        F = {(z, t): hole(z, t) for z in zs for t in ts}
        for t0, t1 in zip(ts, ts[1:]):
            tm = (t0 + t1) / 2
            runs = []
            for z0, z1 in zip(zs, zs[1:]):
                if F[z0, t0] + F[z1, t0] + F[z1, t1] + F[z0, t1] < 0.0:
                    if runs and abs(runs[-1][1] - z0) < 1e-4:
                        runs[-1] = (runs[-1][0], z1)
                    else:
                        runs.append((z0, z1))
            for z0, z1 in runs:
                s.solid((HW * tm, RIDGE + (EAVE - RIDGE) * tm, (z0 + z1) / 2), (HW * (t1 - t0) + 0.02, 0.24, z1 - z0))
    for z in (-HL, 0, HL):
        # Vientos y estacas.
        s.tube((sg * HW, EAVE - 0.02, z), (sg * (HW + 1.15), 0.05, z * 1.06), 0.008, sides=4, mat=WOOD, tint=(0.7, 0.62, 0.45), caps=False, lods=NEAR)
        s.beam((sg * (HW + 1.2), -0.1, z * 1.06), (sg * (HW + 1.12), 0.22, z * 1.06), 0.04, 0.04, "timber_dark", lods=NEAR)
        s.tube((sg * (HW - 0.04), 0, z), (sg * (HW - 0.04), EAVE, z), 0.03, sides=6, mat="timber_dark", lods=NEAR)
gable = [(-HW, 0.02, HL), (HW, 0.02, HL), (HW, EAVE, HL), (0, RIDGE, HL), (-HW, EAVE, HL)]
s.poly(gable, (0, 0, 1), [(p[0] * UV, p[1] * UV) for p in gable], CLOTH, (0.46, 0.50, 0.30), BOTH)
s.poly([(p[0], p[1], HL - 0.02) for p in gable], (0, 0, -1), [(p[0] * UV, p[1] * UV) for p in gable], CLOTH, under, NEAR)
s.solid((0, EAVE / 2 + 0.3, HL), (2 * HW, EAVE + 0.6, 0.08))
for z in (-HL + 0.05, 0.0, HL - 0.1):
    s.tube((0, 0, z), (0, RIDGE + 0.12, z), 0.045, sides=8, mat="timber_dark")
    s.solid((0, 1.3, z), (0.12, 2.6, 0.12)) if z < 0.1 and z != 0.0 else None
s.solid((0, 1.3, 0), (0.12, 2.6, 0.12))
# La boca: un paño atado y el otro caído.
for sg in (-1, 1):
    fold = lambda t, y: (sg * (HW - 0.65 * t * (1 - 0.35 * math.sin(y * math.pi))), 0.03 + y * (EAVE + (RIDGE - EAVE) * 0.28 * t - 0.05), -HL + 0.10 * math.sin(t * 9))
    skin(s, fold, [0, 0.25, 0.5, 0.75, 1], [0, 0.33, 0.66, 1], CLOTH, olive, (0, 0, -1), BOTH, back=under, gap=0.02)
    s.solid((sg * (HW - 0.28), EAVE / 2, -HL), (0.56, EAVE, 0.10))
for i in range(9):
    s.box((-1.0 + 0.25 * i, 0.035, -0.2), (0.235, 0.05, 4.6), WOOD, s.tint(0.16, 0.6), NEAR if i % 2 else BOTH, step=2.4)
s.solid((0, 0.02, -0.2), (2.25, 0.08, 4.6))
s.chunk("c08")
cot(s, -1.75, 0.0, -1.45, 0.03)
cot(s, -1.72, 0.0, 0.80, -0.04, (0.46, 0.42, 0.28))
cot(s, 1.72, 0.0, 1.0, 0.02)
cot(s, 1.55, 0.0, -1.35, 0.5, OLIVE, True)
for x, y, z, a in ((-1.75, 0.42, -2.05, 0.1), (-1.72, 0.42, 0.25, -0.2)):
    s.box((x, y + 0.02, z), (0.5, 0.10, 0.34), CLOTH, (0.62, 0.60, 0.52), NEAR)
skin(s, lambda u, v: (-1.72 + u * 0.36, 0.44 + 0.03 * noise.noise((u * 2, v * 3, 0)) - 0.30 * max(0, u - 0.75) * 4, 1.15 + v * 0.55), [-1, -0.3, 0.3, 0.8, 1], [-1, -0.5, 0, 0.5, 1], CLOTH, (0.36, 0.30, 0.22), (0, 1, 0), NEAR, back=(0.2, 0.17, 0.13))
s.spot((0.75, 0.06, 2.10), 0.0, grade=0)
crate(s, -0.62, 0.06, 2.25, (0.75, 0.42, 0.45), 0.1, (0.72, 0.70, 0.62))
s.box((-0.62, 0.484, 2.25), (0.09, 0.006, 0.28), PAINT, (0.78, 0.12, 0.08), NEAR)
s.box((-0.62, 0.484, 2.25), (0.28, 0.006, 0.09), PAINT, (0.78, 0.12, 0.08), NEAR)
s.lantern(0.0, 1.98, 1.2, reach=8.0)
s.pop()

# --- Patio: fogón, mástil, grupo electrógeno -------------------------------------------------------------------------------------------------------------------
s.chunk("c09")
barrel_fire(s, 1.0, 4.4)
crate(s, -0.25, 0.02, 4.9, (0.7, 0.42, 0.45), 0.6, (0.44, 0.46, 0.30))
s.push(1.9, 0.02, 5.3, 2.2)
crate(s, 0, 0, 0, (0.8, 0.40, 0.45), 0, (0.58, 0.52, 0.44))
s.pop()
chair(s, 2.1, 0.03, 3.9, -2.0)
s.push(-1.4, 0, 9.4)
s.box((0, 0.10, 0), (1.3, 0.36, 1.3), "concrete_worn", s.tint(0.05, 0.9), BOTH, step=0.7)
s.solid((0, 0.10, 0), (1.3, 0.36, 1.3))
s.tube((0, 0.2, 0), (0, 8.6, 0), 0.06, 0.035, sides=10, mat=PAINT, tint=(0.78, 0.76, 0.7), rows=4)
s.tube((0, 8.6, 0), (0, 8.72, 0), 0.07, 0.02, sides=8, mat=RUST)
s.solid((0, 4.3, 0), (0.14, 8.4, 0.14))
# La bandera amarilla de cuarentena, hecha jirones.
wave = lambda u, v: (0.06 + 1.75 * u, 8.35 - 1.05 * v - 0.42 * u * u, 0.16 * math.sin(u * 6.0 + v) * u)
rag(s, wave, [i / 10 for i in range(11)], [i / 5 for i in range(6)], lambda u, v: fbm((u * 3.0, v * 4.5, 2.0), 3) + 0.55 * u - 0.52, CLOTH, (0.95, 0.72, 0.16), (0, 0, -1), (0.8, 0.6, 0.14), lods=BOTH)
s.tube((0.07, 8.4, 0), (0.09, 1.2, 0), 0.006, sides=3, mat=WOOD, tint=(0.8, 0.75, 0.6), caps=False, lods=NEAR)
s.pop()
generator(s, -6.2, 0.02, 9.0, 0.25)
s.drum(-4.5, 9.6, mat=PAINT, tint=(0.44, 0.50, 0.30))
s.drum(-4.6, 8.7, lying=0.9, mat=RUST, tint=(0.8, 0.7, 0.6))
cable(s, (-6.6, 1.0, 8.6), (-9.0, 2.6, 6.2), 0.25, 0.014, 7, RUBBER, (0.16, 0.16, 0.16))
cable(s, (-5.6, 2.62, 3.4), (7.2, 4.9, -3.9), 0.8, 0.014, 12, RUBBER, (0.16, 0.16, 0.16), BOTH)
pallet(s, 3.4, 9.6, 3, 0.3)
crate(s, 3.35, 0.42, 9.55, (0.9, 0.55, 0.7), 0.4, (0.46, 0.50, 0.32))
sandbags(s, (-3.4, 1.5), (-1.0, 1.7), 5, ragged=0.35)
# Los que murieron acá quedaron tapados.
for i in range(3):
    s.push(5.6 + 0.95 * i, 0.03, 10.6 - 0.35 * i, 0.25 + 0.05 * i)
    body = lambda u, v: (0.30 * math.cos(v) * (1 - 0.45 * abs(u) ** 3), 0.02 + 0.27 * math.sin(v) * (0.85 + 0.25 * math.exp(-((u + 0.72) / 0.16) ** 2) + 0.22 * math.exp(-((u - 0.82) / 0.12) ** 2) - 0.75 * abs(u) ** 9), u * 0.96)
    skin(s, body, [-1, -0.86, -0.72, -0.5, 0, 0.45, 0.7, 0.84, 1], [math.pi * k / 6 for k in range(7)], CLOTH, (0.60, 0.58, 0.50), (0, 1, 0), BOTH)
    for u in (-0.5, 0.05, 0.6):
        for k in range(4):
            p, q = [Vector(body(u, math.pi * j / 4)) * 1.02 for j in (k, k + 1)]
            s.tube(p, q, 0.012, sides=4, mat=RUBBER, tint=(0.4, 0.34, 0.24), caps=False, lods=NEAR)
    s.pop()

# --- Alambrado de rollo ------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c10")
for a, b in (((-6.3, -12.7), (-9.8, -10.3)), ((-12.2, -8.0), (-13.4, -3.6)), ((-13.6, -1.4), (-13.6, 3.0))):
    wire(s, a, b, turns=2.0)
s.chunk("c11")
for a, b in (((5.9, -12.9), (9.6, -10.2)), ((9.9, -9.9), (12.7, -5.2)), ((13.3, -3.0), (13.7, 1.6))):
    wire(s, a, b, turns=2.0)
s.chunk("c12")
for a, b in (((-9.0, 10.3), (-4.6, 12.8)), ((2.6, 13.4), (7.4, 12.0))):
    wire(s, a, b, turns=2.0)
stretch(s)
s.save(OUT, DATA, "retén")
