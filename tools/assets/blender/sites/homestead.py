"""Puesto de estancia: casa de chapa con galería, cocina, dormitorio y altillo; galpón de esquila con entrepiso, molino con su
tanque australiano, corral con manga y tranquera. Atrás de la casa hay tres tumbas y una pala: alguien quedó hasta el final.

    blender -b --factory-startup -P homestead.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from common_site import BOTH, FAR, NEAR, Site, lerp
from parts_monte import (CANVAS, DARK, IRON, PAINT, PLANK, bones, bunk, cable, chair, chest, cross, cut_floor, deck, dry_tree, firewood,
                         gable_solid, log, mound, painted, plank_wall, poles, rail, roof_solid, spoked, stairs, stove, stump, table, tin, tin_roof, tyre)
from parts_rock import coil, lathe, stone

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("homestead", seed=47)
R = s.rng
CREAM, OXIDE, GREEN = (1.0, 0.92, 0.70), (0.98, 0.52, 0.40), (0.50, 0.66, 0.54)

# --- Casa: x de -13 a -3, z de 1 a 8; la cumbrera corre a lo ancho -----------------------------------------------------------------
X0, X1, Z0, Z1, FL, LOFT, EAVE, RIDGE = -13.0, -3.0, 1.0, 8.0, 0.30, 2.95, 3.10, 6.25
MID, HALF = (Z0 + Z1) / 2, (Z1 - Z0) / 2
SLOPE = (RIDGE - EAVE) / HALF
s.chunk("c00")
s.box(((X0 + X1) / 2, 0.02, (Z0 + Z1) / 2), (X1 - X0 + 0.06, 0.50, Z1 - Z0 + 0.06), "stone_rubble", (1, 0.96, 0.9), BOTH, step=2.5, skip=("-y",))
deck(s, X0, X1, Z0, Z1, FL, along="x", wide=0.24, base=(1.0, 0.86, 0.70), solid=0.3, skip=("-y", "-z", "+z"))
with painted(s, CREAM):
    s.sheet_wall((X0, Z0), (X1, Z0), FL - 0.06, EAVE, holes=[(1.6, 1.2, 3.0, 2.25), (5.4, FL - 0.06, 6.4, 2.42), (7.6, 1.2, 9.0, 2.25)], out=1, rust=0.3)
    s.sheet_wall((X0, Z1), (X1, Z1), FL - 0.06, EAVE, holes=[(1.8, 1.3, 3.0, 2.25), (5.1, FL - 0.06, 6.1, 2.42), (7.0, 1.3, 8.2, 2.2)], out=-1, rust=0.45)
    s.chunk("c01")
    s.sheet_wall((X0, Z0), (X0, Z1), FL - 0.06, EAVE - 0.05, holes=[(2.7, 1.2, 4.3, 2.25)], out=-1, rust=0.35)
    s.sheet_wall((X1, Z0), (X1, Z1), FL - 0.06, EAVE - 0.05, out=1, rust=0.4)
top = lambda x: EAVE + (RIDGE - EAVE - 0.05) * (1 - abs(x - HALF) / HALF)
plank_wall(s, (X0, Z0), (X0, Z1), EAVE - 0.06, 4.0, [(3.0, 3.75, 4.0, 4.65)], top=top, base=(0.95, 0.86, 0.68), solid=False)
plank_wall(s, (X1, Z0), (X1, Z1), EAVE - 0.06, 4.0, top=top, base=(0.95, 0.86, 0.68), solid=False, missing=0.04)
for x in (X0, X1):
    gable_solid(s, (x, Z0), (x, Z1), EAVE, EAVE, RIDGE - 0.2, holes=[(3.0, 3.75, 4.0, 4.65)] if x == X0 else ())
s.window((X0, MID - 0.5), (X0, MID + 0.5), 3.75, 4.65, cols=2, broken=0.4)
for a, b, y0, y1 in ((1.6, 3.0, 1.2, 2.25), (7.6, 9.0, 1.2, 2.25)):
    s.window((X0 + a, Z0), (X0 + b, Z0), y0, y1, cols=3, broken=0.5, mat=PLANK)
for a, b, y0, y1 in ((1.8, 3.0, 1.3, 2.25), (7.0, 8.2, 1.3, 2.2)):
    s.window((X0 + a, Z1), (X0 + b, Z1), y0, y1, cols=2, broken=0.5, mat=PLANK)
s.window((X0, Z0 + 2.7), (X0, Z0 + 4.3), 1.2, 2.25, cols=3, broken=0.6, mat=PLANK)
# Postigos: uno cuelga de una sola bisagra.
for x, lean in ((X0 + 1.22, 0.0), (X0 + 3.38, 0.0), (X0 + 7.22, 0.0), (X0 + 9.36, 0.16)):
    s.push(x, 1.72, Z0 - 0.10, 0, 0, lean)
    for i in range(3):
        s.box((-0.22 + i * 0.22, 0, 0), (0.21, 1.10, 0.03), PLANK, tuple(c * k for c, k in zip(GREEN, s.tint(0.12, 1.25))), NEAR, step=2)
    s.box((0, 0, 0), (0.66, 1.1, 0.03), PLANK, GREEN, FAR)
    s.pop()
s.plank_door((X0 + 5.44, Z0 + 0.04), 0.94, 2.06, -1.95, y=FL)
# Con angle=0.55 en homestead.glb la hoja queda a 0.355 m de la jamba derecha (-6.9, 7.91) vs diámetro jugador 0.70 m; queda sin sólido hasta corregir el ángulo del .glb.
s.plank_door((X0 + 5.14, Z1 + 0.04), 0.94, 2.06, 0.55, y=FL, solid=False)

# Techo y altillo.
s.chunk("c02")
for i in range(8):
    x = X0 + 0.1 + (X1 - X0 - 0.2) * i / 7
    for e, o in ((-1, 0.10), (1, 0.42)):
        s.beam((x, RIDGE - 0.04, MID), (x, EAVE - SLOPE * o - 0.04, MID + e * (HALF + o)), 0.07, 0.13, DARK, lods=NEAR)
    s.beam((x, RIDGE - 1.02, MID - 1.05), (x, RIDGE - 1.02, MID + 1.05), 0.05, 0.10, DARK, lods=NEAR)
for e, o in ((-1, 0.10), (1, 0.42)):
    for t in (0.05, 0.36, 0.68, 0.97):
        q = (HALF + o) * t
        s.beam((X0 - 0.2, RIDGE + 0.06 - SLOPE * q, MID + e * q), (X1 + 0.2, RIDGE + 0.06 - SLOPE * q, MID + e * q), 0.05, 0.05, DARK, lods=NEAR)
    with painted(s, (1.0, 0.62, 0.52)):
        tin_roof(s, (X0 - 0.3, RIDGE + 0.11, MID), (X1 - X0 + 0.6, 0, 0), (0, -SLOPE * (HALF + o), e * (HALF + o)), rust=0.35, skip=((9, 0),) if e > 0 else ((5, 1),))
for i in range(6):
    for e in (-1, 1):
        tin(s, (X0 - 0.34 + 1.78 * i, RIDGE + 0.19, MID), (0, -0.17, e * 0.22), (1.86, 0, 0), "corrugated_grey", s.tint(0.1, 0.75))
for x in (X0 - 0.3, X1 + 0.3):
    for e, o in ((-1, 0.10), (1, 0.42)):
        s.beam((x, RIDGE + 0.05, MID), (x, EAVE - SLOPE * o + 0.03, MID + e * (HALF + o)), 0.03, 0.20, PLANK, (0.9, 0.82, 0.66))
roof_solid(s, ((X0 + X1) / 2, MID), X1 - X0 + 0.5, HALF + 0.1, EAVE - SLOPE * 0.1, RIDGE, steps=6, thick=0.16)
s.chunk("c03")
WELL = (-4.26, -3.0, 4.75, 7.10)
HOLE = (-8.35, -7.05, 3.1, 6.2)
deck(s, X0 + 0.05, X1 - 0.05, Z0 + 0.05, Z1 - 0.05, LOFT, along="z", wide=0.26, holes=(WELL, HOLE), base=(0.95, 0.84, 0.70), solid=0.16)
for i in range(9):
    x = X0 + 0.6 + i * 1.1
    if WELL[0] < x < WELL[1]:
        s.beam((x, LOFT - 0.13, Z0), (x, LOFT - 0.13, WELL[2]), 0.07, 0.15, DARK, lods=NEAR)
        continue
    s.beam((x, LOFT - 0.13, Z0), (x, LOFT - 0.13, Z1), 0.07, 0.15, DARK, lods=NEAR)
s.beam((-8.95, LOFT + 0.005, 4.42), (-6.4, LOFT + 0.01, 4.50), 0.42, 0.045, PLANK, (1.0, 0.92, 0.76))
s.solid((-7.7, LOFT - 0.03, 4.46), (2.5, 0.10, 0.42))
for x, z, y1 in ((-8.2, 3.25, 2.2), (-7.2, 5.9, 2.0)):
    s.beam((x, LOFT - 0.05, z), (x + 0.2, y1, z + 0.3), 0.2, 0.04, PLANK, lods=NEAR)
stairs(s, -3.68, FL, 6.85, 0.0, 7, (LOFT - FL) / 8, 0.30, 1.0, rails=(1, 0), posts=True)
rail(s, [(-4.30, 4.8), (-4.30, 7.10), (-3.1, 7.10)], LOFT, high=0.9)

# --- Adentro ------------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
plank_wall(s, (-8.6, Z0 + 0.06), (-8.6, Z1 - 0.06), FL, LOFT - 0.10, [(2.4, FL, 3.45, 2.38)], base=(0.86, 0.92, 0.80), wide=0.24)
stove(s, -8.10, FL, 6.55, -math.pi / 2, pipe=5.2)
table(s, -5.75, FL, 3.35, 1.7, 0.85)
chair(s, -5.4, FL, 2.55, math.pi - 0.2)
chair(s, -6.3, FL, 4.15, 0.25)
chair(s, -4.45, FL, 3.2, 1.3, fallen=True)
for x, z in ((-6.3, 3.15), (-5.7, 3.6), (-5.25, 3.1)):
    s.tube((x, FL + 0.785, z), (x, FL + 0.80, z), 0.11, 0.125, sides=12, mat=PAINT, tint=(0.95, 0.95, 0.9), lods=NEAR)
s.tube((-5.95, FL + 0.78, 3.3), (-5.95, FL + 1.0, 3.3), 0.045, 0.02, sides=9, mat="glass_dirty", tint=(0.4, 0.6, 0.4), lods=NEAR)
# Aparador con latas y platos.
s.push(-3.32, FL, 2.5)
for y in (0.45, 0.9, 1.35, 1.8):
    s.box((0, y, 0), (0.40, 0.035, 1.5), PLANK, (0.9, 0.8, 0.62), BOTH if y in (0.9, 1.8) else NEAR, step=2)
for z in (-0.76, 0.76):
    s.box((0, 0.95, z), (0.42, 1.9, 0.04), PLANK, (0.9, 0.8, 0.62), BOTH, step=2)
for i in range(12):
    y = (0.467, 0.917, 1.367)[i % 3]
    z = -0.62 + 0.11 * i
    s.tube((R.uniform(-0.06, 0.06), y, z), (0, y + R.uniform(0.10, 0.22), z), R.uniform(0.04, 0.06), sides=8, mat=PAINT, tint=R.choice([(0.7, 0.3, 0.2), (0.85, 0.8, 0.65), (0.4, 0.5, 0.45)]), lods=NEAR)
s.solid((0, 0.95, 0), (0.44, 1.9, 1.56))
s.pop()
s.lantern(-5.8, 2.16, 3.4, reach=12.0)
# Dormitorio: cama grande, cuna de tablas, ropero abierto y la valija a medio hacer.
bunk(s, -12.0, FL, 6.75, math.pi / 2, long=1.95, wide=1.45, blanket=(0.62, 0.26, 0.22))
bunk(s, -9.6, FL, 7.15, math.pi / 2, long=1.45, wide=0.75, blanket=(0.34, 0.44, 0.56), high=0.36)
s.push(-9.12, FL, 2.0, math.pi / 2)
for x in (-0.55, 0.55):
    s.box((x, 0.95, 0), (0.04, 1.9, 0.5), PLANK, (0.62, 0.42, 0.30), BOTH, step=2)
s.box((0, 0.95, 0.23), (1.1, 1.9, 0.03), PLANK, (0.55, 0.38, 0.28), BOTH, step=2)
for y in (0.06, 1.88):
    s.box((0, y, 0), (1.14, 0.04, 0.5), PLANK, (0.62, 0.42, 0.30), BOTH, step=2)
s.beam((-0.5, 1.65, 0), (0.5, 1.65, 0), 0.03, 0.03, IRON, lods=NEAR)
for x, c in ((-0.3, (0.35, 0.32, 0.28)), (0.05, (0.6, 0.5, 0.36)), (0.22, (0.30, 0.36, 0.44))):
    s.box((x, 1.18, 0), (0.07, 0.9, 0.38), CANVAS, c, NEAR, step=2)
s.plank_door((-0.56, -0.27), 0.52, 1.8, 2.0, y=0.06, solid=True)
s.solid((0, 0.95, 0), (1.18, 1.9, 0.52))
s.pop()
s.push(-11.7, FL + 0.6, 6.2, 0.3)
s.box((0, 0.09, 0), (0.62, 0.16, 0.42), "timber_dark", (0.75, 0.45, 0.3), NEAR)
s.push(0, 0.17, 0.21, 0, 0.35)
s.box((0, 0.21, 0.02), (0.62, 0.42, 0.05), "timber_dark", (0.75, 0.45, 0.3), NEAR)
s.pop()
s.box((0.05, 0.2, 0), (0.42, 0.08, 0.3), CANVAS, (0.8, 0.8, 0.85), NEAR)
s.pop()
# Altillo: cuarto de chicos, contra la ventana.
s.box((-10.4, LOFT + 0.09, 5.9), (1.7, 0.16, 0.75), CANVAS, (0.85, 0.80, 0.68), BOTH, step=2)
s.solid((-10.4, LOFT + 0.09, 5.9), (1.7, 0.18, 0.75))
chest(s, -10.3, LOFT, 2.95, 0.8, 0.42, 0.45, 0.1, tint=(0.75, 0.55, 0.4))
chest(s, -5.2, LOFT, 3.0, 0.7, 0.5, 0.5, -0.2)
for i in range(4):
    s.box((-9.5 + i * 0.16, LOFT + 0.05, 5.1 + 0.05 * (i % 2)), (0.09, 0.09, 0.09), PAINT, R.choice([(0.75, 0.25, 0.2), (0.3, 0.42, 0.6), (0.8, 0.68, 0.3)]), NEAR)

# --- Galería ----------------------------------------------------------------------------------------------------------------------------
s.chunk("c05")
deck(s, X0, X1, -1.35, Z0 - 0.05, FL, along="z", wide=0.22, missing=0.03, solid=0.3, skip=("-y",))
s.box(((X0 + X1) / 2, 0.12, -1.33), (X1 - X0, 0.26, 0.06), DARK, lods=BOTH, step=3)
COLS = (-12.9, -10.45, -8.05, -6.1, -3.1)
for x in COLS:
    s.box((x, 1.42, -1.24), (0.13, 2.3, 0.13), PLANK, (0.92, 0.84, 0.66), BOTH, step=2)
    s.solid((x, 1.42, -1.24), (0.16, 2.3, 0.16))
    for e in (-1, 1):
        if X0 < x + e * 0.4 < X1:
            s.beam((x, 2.12, -1.24), (x + e * 0.42, 2.52, -1.24), 0.06, 0.07, PLANK, (0.92, 0.84, 0.66), NEAR)
s.beam((X0 - 0.1, 2.56, -1.24), (X1 + 0.1, 2.56, -1.24), 0.10, 0.14, DARK)
for i in range(9):
    x = X0 + 0.1 + (X1 - X0 - 0.2) * i / 8
    s.beam((x, 2.93, Z0 - 0.02), (x, 2.52, -1.62), 0.05, 0.09, DARK, lods=NEAR)
with painted(s, (1.0, 0.62, 0.52)):
    tin_roof(s, (X0 - 0.2, 2.98, Z0 - 0.03), (X1 - X0 + 0.4, 0, 0), (0, -0.44, -2.72), rust=0.5, length=2.9, skip=((10, 0),))
for a, b in ((-1.72, 2.62), (-0.35, 2.84)):
    s.solid(((X0 + X1) / 2, b, a + 0.68), (X1 - X0 + 0.3, 0.12, 1.36))
rail(s, [(-12.85, 0.9), (-12.85, -1.24), (-8.05, -1.24)], FL, high=0.85, mat=PLANK, size=0.07)
rail(s, [(-6.1, -1.24), (-3.15, -1.24), (-3.15, 0.9)], FL, high=0.85, mat=PLANK, size=0.07)
s.box((-7.08, 0.06, -1.72), (1.5, 0.24, 0.62), "concrete_mossy", lods=BOTH, step=1)
s.solid((-7.08, 0.08, -1.72), (1.5, 0.18, 0.62))
s.lantern(-8.6, 2.18, -0.4, reach=15.0)
# Banco, mecedora y las valijas que quedaron en el escalón.
s.box((-11.4, FL + 0.43, 0.62), (1.9, 0.05, 0.36), PLANK, (0.9, 0.78, 0.6), BOTH, step=2)
for x in (-12.2, -10.6):
    s.box((x, FL + 0.21, 0.62), (0.06, 0.42, 0.32), DARK, lods=NEAR)
s.solid((-11.4, FL + 0.23, 0.62), (1.9, 0.46, 0.36))
chair(s, -4.4, FL + 0.05, 0.1, 0.5)
for e in (-1, 1):
    for i in range(5):
        a, b = -0.5 + i * 0.2, -0.3 + i * 0.2
        s.push(-4.4, FL, 0.1, 0.5)
        s.beam((e * 0.18, 0.03 + a * a * 0.25, a), (e * 0.18, 0.03 + b * b * 0.25, b), 0.03, 0.05, DARK, lods=NEAR)
        s.pop()
for x, z, w, c, a in ((-6.45, -0.55, 0.66, (0.55, 0.32, 0.22), 0.2), (-6.25, -0.15, 0.5, (0.34, 0.36, 0.30), -0.4)):
    s.push(x, FL, z, a)
    s.box((0, 0.22, 0), (w, 0.42, 0.20), CANVAS, c, NEAR, step=2)
    for e in (-1, 1):
        s.box((e * w * 0.3, 0.22, 0), (0.05, 0.43, 0.21), DARK, (0.8, 0.55, 0.4), NEAR)
    s.beam((-0.09, 0.47, 0), (0.09, 0.47, 0), 0.025, 0.03, DARK, lods=NEAR)
    s.pop()

# Leñera con techito, contra el costado de la casa.
s.chunk("c06")
firewood(s, -2.52, 4.1, -math.pi / 2, long=3.4, high=1.35, deep=0.5, back=False)
for z in (2.3, 5.9):
    s.beam((-2.05, -0.2, z), (-2.05, 1.95, z), 0.10, 0.10, DARK)
    s.solid((-2.05, 0.9, z), (0.12, 1.9, 0.12))
    s.beam((-2.05, 1.95, z), (-2.95, 2.25, z), 0.08, 0.10, DARK, lods=NEAR)
tin_roof(s, (-2.95, 2.34, 2.1), (0, 0, 4.0), (1.15, -0.38, 0), rust=0.8, length=1.4)
s.solid((-2.4, 2.18, 4.1), (1.1, 0.14, 4.0))
stump(s, -1.2, 6.9, 0.32, 0.46, axe=True)
# Tres tumbas atrás de la casa; la última quedó a medio tapar, con la pala.
EARTH = (0.62, 0.48, 0.36)
for i, (x, h, c) in enumerate(((-6.9, 0.30, 1.05), (-5.5, 0.26, 0.95), (-4.3, 0.17, 0.7))):
    k = 1.0 if i < 2 else 0.68
    mound(s, x, 10.75, 0.50 * k, 1.05 * k, h, "gravel_ballast", EARTH, seed=i * 3.0, sides=12, rings=3, sharp=0.55, solid=False)
    cross(s, x, 11.95 - (1 - k) * 0.5, c, 0.0, R.uniform(-0.08, 0.08), R.uniform(-0.05, 0.05), mat=PLANK, size=0.08)
mound(s, -3.1, 10.6, 0.6, 0.8, 0.42, "gravel_ballast", EARTH, seed=11, sides=12, rings=3, sharp=0.55, solid=False)
s.beam((-3.1, 0.28, 10.5), (-2.75, 1.45, 10.35), 0.035, 0.035, PLANK, (1.0, 0.85, 0.6), NEAR)
s.box((-3.13, 0.22, 10.51), (0.20, 0.26, 0.02), IRON, lods=NEAR)

# --- Galpón de esquila: x de 3,5 a 13, z de 2,5 a 10 --------------------------------------------------------------------------------------
s.chunk("c07")
GX0, GX1, GZ0, GZ1, GE, GR, LOW = 3.5, 13.0, 2.5, 10.0, 3.6, 6.0, 2.62
GM, GH = (GZ0 + GZ1) / 2, (GZ1 - GZ0) / 2
GS = (GR - GE) / GH
peak = lambda t: GE + (GR - GE) * (1 - abs(t - 0.5) * 2)
s.sheet_wall((GX0, GZ0), (GX1, GZ0), -0.06, GE + 0.05, holes=[(1.5, -0.06, 6.0, 3.2)], out=1, rust=0.75, width=0.95)
s.sheet_wall((GX0, GZ1), (GX1, GZ1), -0.06, GE + 0.05, holes=[(2.0, 1.4, 3.6, 2.4), (6.6, 2.9, 7.8, 3.5)], out=-1, rust=0.75, width=0.95)
s.chunk("c08")
s.sheet_wall((GX0, GZ0), (GX0, GZ1), -0.06, GE, holes=[(2.9, 1.3, 4.5, 2.3)], out=-1, rust=0.7, top=peak, width=0.95)
s.sheet_wall((GX1, GZ0), (GX1, GZ1), -0.06, GE, holes=[(3.05, 3.3, 4.45, 4.6)], out=1, rust=0.7, top=peak, width=0.95)
s.window((GX0 + 2.0, GZ1), (GX0 + 3.6, GZ1), 1.4, 2.4, broken=0.7)
s.window((GX0, GZ0 + 2.9), (GX0, GZ0 + 4.5), 1.3, 2.3, broken=0.6)
# Portones: uno abierto de par en par, el otro caído en el pasto.
s.push(GX0 + 1.5, 0.05, GZ0 - 0.08, math.pi - 0.35)
for i in range(3):
    tin(s, (0.02 + i * 0.73, 0, 0), (0.75, 0, 0), (0, 3.05, 0), "corrugated_rust")
for y in (0.2, 1.5, 2.9):
    s.beam((0, y, 0.05), (2.2, y, 0.05), 0.05, 0.12, DARK)
s.beam((0.1, 0.3, 0.05), (2.1, 2.8, 0.05), 0.04, 0.12, DARK, lods=NEAR)
s.solid((1.1, 1.55, 0.02), (2.2, 3.05, 0.12))
s.pop()
s.push(10.9, 0.10, 1.15, 0.25, 0.03)
for i in range(3):
    tin(s, (-1.1 + i * 0.73, 0, -1.4), (0.75, 0, 0), (0, 0, 2.6), "corrugated_rust")
for z in (-1.2, 0, 1.0):
    s.beam((-1.1, 0.05, z), (1.1, 0.05, z), 0.12, 0.05, DARK, lods=NEAR)
s.solid((0, 0, -0.1), (2.2, 0.2, 2.6))
s.pop()
s.chunk("c09")
for i in range(6):
    x = GX0 + 0.12 + (GX1 - GX0 - 0.24) * i / 5
    for e in (-1, 1):
        s.beam((x, GR - 0.04, GM), (x, GE - 0.10, GM + e * (GH + 0.15)), 0.08, 0.16, DARK, lods=BOTH if i in (0, 2, 5) else NEAR)
    s.beam((x, GE + 0.02, GZ0), (x, GE + 0.02, GZ1), 0.08, 0.16, DARK, lods=NEAR)
    s.beam((x, GE, GM), (x, GR - 0.1, GM), 0.07, 0.10, DARK, lods=NEAR)
for e in (-1, 1):
    for t in (0.05, 0.36, 0.67, 0.97):
        q = (GH + 0.3) * t
        s.beam((GX0 - 0.25, GR + 0.08 - GS * q, GM + e * q), (GX1 + 0.25, GR + 0.08 - GS * q, GM + e * q), 0.06, 0.06, DARK, lods=NEAR)
    tin_roof(s, (GX0 - 0.35, GR + 0.13, GM), (GX1 - GX0 + 0.7, 0, 0), (0, -GS * (GH + 0.35), e * (GH + 0.35)), rust=0.75, width=0.93, skip=((2, 1), (3, 1), (3, 0)) if e < 0 else ((7, 0), (6, 1)))
for i in range(6):
    for e in (-1, 1):
        tin(s, (GX0 - 0.4 + 1.72 * i, GR + 0.20, GM), (0, -0.12, e * 0.24), (1.80, 0, 0), "corrugated_grey", s.tint(0.1, 0.8))
roof_solid(s, ((GX0 + GX1) / 2, GM), GX1 - GX0 + 0.6, GH + 0.3, GE - GS * 0.3, GR, steps=5, thick=0.2)

# Entrepiso al fondo, al que se trepa por los fardos.
s.chunk("c10")
MX = 9.55
deck(s, MX, GX1 - 0.08, GZ0 + 0.08, GZ1 - 0.08, LOW, along="x", wide=0.25, base=(0.95, 0.86, 0.72), missing=0.02, solid=0.18)
for z in (GZ0 + 0.4, 5.1, 7.3, GZ1 - 0.4):
    s.beam((MX, LOW - 0.15, z), (GX1, LOW - 0.15, z), 0.09, 0.18, DARK, lods=NEAR)
for z in (GZ0 + 0.4, 4.9, 7.4, GZ1 - 0.4):
    s.box((MX + 0.1, LOW / 2 - 0.05, z), (0.16, LOW, 0.16), DARK, lods=BOTH, step=2)
    s.solid((MX + 0.1, LOW / 2, z), (0.18, LOW, 0.18))
s.beam((MX + 0.05, LOW - 0.12, GZ0 + 0.1), (MX + 0.05, LOW - 0.12, GZ1 - 0.1), 0.10, 0.22, DARK)
rail(s, [(MX + 0.05, GZ0 + 0.15), (MX + 0.05, 5.35)], LOW)
rail(s, [(MX + 0.05, 6.85), (MX + 0.05, GZ1 - 0.15)], LOW)


def bale(x, y, z, yaw=0.0, solid=True, k=1.0):
    """Fardo de lana: arpillera gorda con zunchos."""
    s.push(x, y, z, yaw)
    tone = s.tint(0.10, 0.98)
    stone(s, (0, 0.425, 0), (0.88 * k, 0.88, 1.08 * k), CANVAS, tone, BOTH, 0.035, 1)
    for q in (-0.26, 0.26):
        s.box((0, 0.425, q * k), (0.93 * k, 0.885, 0.035), IRON, (0.7, 0.62, 0.55), NEAR, step=2)
    if solid:
        s.solid((0, 0.425, 0), (0.88 * k, 0.85, 1.06 * k))
    s.pop()


bale(8.13, 0, 6.10, 0.05)
for y in (0, 0.85):
    bale(9.06, y, 6.12, R.uniform(-0.04, 0.04))
bale(9.0, 0, 7.4, 0.3)
bale(12.3, LOW, 8.0, 0.1)
bale(12.35, LOW, 4.0, -0.12)
bale(11.2, LOW, 3.7, 0.5)
bale(12.2, 0, 8.9, 0.0)
bale(11.1, 0, 9.0, 0.15)
bale(12.2, 0.85, 8.95, 0.12)
# Bretes de tablas debajo del entrepiso.
plank_wall(s, (MX + 0.1, 5.0), (GX1 - 0.1, 5.0), 0.05, 1.1, base=(0.9, 0.76, 0.6), trim=None, missing=0.05)
bones(s, 11.8, 3.7, 0.9)
# Mesada de esquilar: tablado levantado con rejas, eje con poleas y tijeras colgando.
s.chunk("c11")
deck(s, 3.65, 8.3, 7.15, 9.85, 0.36, along="z", wide=0.16, base=(1.0, 0.88, 0.74), missing=0.06, solid=0.36, skip=("-y",))
s.box((5.97, 0.17, 7.16), (4.65, 0.34, 0.05), PLANK, lods=BOTH, step=2)
s.tube((3.6, 3.05, 8.4), (9.4, 3.05, 8.4), 0.035, sides=8, mat=IRON)
for x in (4.4, 5.9, 7.4):
    s.tube((x - 0.04, 3.05, 8.4), (x + 0.04, 3.05, 8.4), 0.20, sides=14, mat=IRON, lods=BOTH)
    s.beam((x + 0.12, 3.6, 8.4), (x + 0.12, 3.02, 8.4), 0.05, 0.08, DARK, lods=NEAR)
    s.beam((x, 2.95, 8.36), (x - 0.18, 2.1, 8.1), 0.035, 0.035, IRON, lods=NEAR)
    s.beam((x - 0.18, 2.1, 8.1), (x - 0.05, 1.45, 7.95), 0.03, 0.03, IRON, lods=NEAR)
    s.box((x - 0.05, 1.42, 7.95), (0.07, 0.16, 0.05), IRON, (0.9, 0.9, 0.95), NEAR)
s.push(4.65, 0.0, 4.6, math.pi / 2)
table(s, 0, 0, 0, 2.0, 1.0, 0.85, base=(1.0, 0.86, 0.7))
stone(s, (0.2, 0.95, 0.0), (0.9, 0.28, 0.7), CANVAS, (1.0, 0.97, 0.88), NEAR, 0.22, 2)
s.pop()
s.lantern(7.3, 2.75, 5.4, reach=15.0)

# --- Molino y tanque australiano ---------------------------------------------------------------------------------------------------------------
s.chunk("c12")
MXX, MZZ, HUB = -10.2, -9.2, 8.7
STEEL = (1.0, 0.92, 0.86)


def tower(y):
    return lerp(1.05, 0.13, y / HUB)


for sx in (-1, 1):
    for sz in (-1, 1):
        s.beam((MXX + sx * tower(-0.2), -0.2, MZZ + sz * tower(-0.2)), (MXX + sx * tower(HUB - 0.2), HUB - 0.2, MZZ + sz * tower(HUB - 0.2)), 0.075, 0.075, IRON, STEEL)
        for y in (0.6, 1.8):
            s.solid((MXX + sx * tower(y), y, MZZ + sz * tower(y)), (0.18, 1.2, 0.18))
s.solid((MXX, 3.95, MZZ), (1.26, 3.1, 1.26), open=True)
s.solid((MXX, 7.05, MZZ), (0.60, 3.1, 0.60), open=True)
LEV = (0.25, 2.2, 4.0, 5.6, 7.0, 8.2)
for k, y in enumerate(LEV):
    q = tower(y)
    if k:
        for a, b in (((-q, -q), (q, -q)), ((q, -q), (q, q)), ((q, q), (-q, q)), ((-q, q), (-q, -q))):
            s.beam((MXX + a[0], y, MZZ + a[1]), (MXX + b[0], y, MZZ + b[1]), 0.045, 0.045, IRON, STEEL)
    if k + 1 < len(LEV):
        y1, q1 = LEV[k + 1], tower(LEV[k + 1])
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            for f, g in ((a, b), (b, a)):
                s.tube((MXX + f[0] * q, y, MZZ + f[1] * q), (MXX + g[0] * q1, y1, MZZ + g[1] * q1), 0.014, sides=4, mat=IRON, tint=STEEL, caps=False, lods=NEAR if k else BOTH)
s.tube((MXX, 0, MZZ), (MXX, HUB, MZZ), 0.03, sides=6, mat=IRON, caps=False)
s.push(MXX, HUB, MZZ, 0.45)
s.tube((0, -0.3, 0), (0, 0.18, 0), 0.14, sides=10, mat=IRON)
s.tube((0, 0, 0.45), (0, 0, -0.72), 0.07, sides=8, mat=IRON)
WR = 1.45
for i in range(18):
    if i in (4, 5, 11):
        continue
    a = 2 * math.pi * i / 18
    c, q = math.cos(a), math.sin(a)
    u, v = Vector((-q, c, 0)), Vector((c, q, 0))
    o = Vector((0, 0, -0.62))
    w0, w1 = 0.10, 0.20
    tw = Vector((0, 0, 0.13))
    p = [o + v * 0.45 - u * w0 - tw * 0.5, o + v * 0.45 + u * w0 + tw * 0.5, o + v * WR + u * w1 + tw, o + v * WR - u * w1 - tw]
    tone = s.tint(0.15, 1.0)
    uv = [(0, 0), (0.1, 0), (0.15, 0.5), (0, 0.5)]
    s.poly(p, (0, 0, -1), uv, "corrugated_grey", tone)
    s.poly([x + Vector((0, 0, 0.012)) for x in p], (0, 0, 1), uv, "corrugated_grey", tone)
for rr in (0.62, 1.22):
    for i in range(18):
        a0, a1 = 2 * math.pi * i / 18, 2 * math.pi * (i + 1) / 18
        s.beam((math.cos(a0) * rr, math.sin(a0) * rr, -0.60), (math.cos(a1) * rr, math.sin(a1) * rr, -0.60), 0.025, 0.035, IRON, STEEL, NEAR)
for i in range(6):
    a = 2 * math.pi * i / 6
    s.beam((0, 0, -0.6), (math.cos(a) * 1.25, math.sin(a) * 1.25, -0.6), 0.03, 0.03, IRON, STEEL, BOTH)
s.beam((0, 0.05, 0.4), (0, 0.10, 2.0), 0.05, 0.06, IRON, STEEL)
s.push(0, 0.1, 2.0)
s.box((0, 0.05, 0.45), (0.025, 0.85, 1.05), PAINT, (0.80, 0.34, 0.24), BOTH, step=1)
s.pop()
s.pop()
# El tanque, seco: se entra por los bloques.
s.chunk("c13")
TX, TZ, TR, TH = -13.0, -5.0, 2.15, 1.02
lathe(s, [(TR, 0.0), (TR, TH)], "corrugated_grey", 36, (1.0, 0.95, 0.9), center=(TX, TZ))
lathe(s, [(TR - 0.03, 0.0), (TR - 0.03, TH)], "corrugated_rust", 36, (0.85, 0.8, 0.75), center=(TX, TZ), inside=True)
for y in (0.34, 0.68, TH):
    lathe(s, [(TR - 0.05, y - 0.025), (TR + 0.035, y - 0.025), (TR + 0.035, y + 0.025), (TR - 0.05, y + 0.025), (TR - 0.05, y - 0.025)], IRON, 36, (0.9, 0.85, 0.8), BOTH if y == TH else NEAR, center=(TX, TZ), smooth=False)
lathe(s, [(TR - 0.03, 0.05), (0.02, 0.05)], "concrete_mossy", 24, (0.72, 0.66, 0.52), center=(TX, TZ), smooth=False)
s.solid((TX, 0.0, TZ), (TR * 1.4, 0.10, TR * 1.4))
for i in range(14):
    a = 2 * math.pi * i / 14
    s.solid((TX + math.sin(a) * TR, TH / 2, TZ - math.cos(a) * TR), (2 * math.pi * TR / 14 + 0.04, TH, 0.12), -a)
for x, z, a in ((TX + TR + 0.42, TZ - 0.15, 0.1), (TX + TR - 0.52, TZ + 0.05, -0.12)):
    s.push(x, 0, z, a)
    for y, w, h in ((0.12, 0.62, 0.23), (0.32, 0.58, 0.17)):
        s.box((0, y, 0), (w, h, 0.9 - (y > 0.2) * 0.06), "concrete_mossy", lods=BOTH, step=1)
    s.solid((0, 0.20, 0), (0.62, 0.40, 0.9))
    s.pop()
s.tube((MXX, 0.95, MZZ), (MXX, 1.25, MZZ), 0.05, sides=7, mat=IRON, lods=NEAR)
s.tube((MXX, 1.22, MZZ), (TX + 0.9, 1.22, TZ - 1.5), 0.04, sides=7, mat=IRON, tint=(0.9, 0.85, 0.8))
s.tube((TX + 0.9, 1.24, TZ - 1.5), (TX + 0.85, 0.95, TZ - 1.4), 0.04, sides=7, mat=IRON, lods=NEAR)
s.beam((TX + 1.3, 0, TZ - 2.3), (TX + 1.3, 1.2, TZ - 2.3), 0.06, 0.06, DARK, lods=NEAR)
bones(s, TX - 1.1, TZ - 0.9, 2.1)

# --- Corral, manga y tranquera --------------------------------------------------------------------------------------------------------------------------
s.chunk("c14")
CX0, CX1, CZ0, CZ1 = 4.3, 12.6, -10.4, -2.3
poles(s, [(CX0, CZ1), (6.3, CZ1)], high=1.35, bars=4, gap=2.0)
poles(s, [(7.55, CZ1), (CX1, CZ1)], high=1.35, bars=4, gap=2.5)
poles(s, [(CX1, CZ1), (CX1, CZ0)], high=1.35, bars=4, gap=2.7)
poles(s, [(CX1, CZ0), (CX0, CZ0)], high=1.35, bars=4, gap=2.75)
poles(s, [(CX0, CZ0), (CX0, -5.6)], high=1.35, bars=4, gap=2.4)
poles(s, [(CX0, -4.3), (CX0, CZ1)], high=1.35, bars=4, gap=2.0)
poles(s, [(6.3, CZ1), (6.3, 1.2)], high=1.35, bars=4, gap=1.75)
poles(s, [(7.55, CZ1), (7.55, 1.2)], high=1.35, bars=4, gap=1.75)
s.push(CX0, 0, -5.6, math.pi * 0.72)
for y in (0.3, 0.65, 1.0, 1.3):
    s.beam((0.05, y, 0), (1.25, y - 0.06, 0), 0.05, 0.10, PLANK, lods=BOTH if y in (0.3, 1.3) else NEAR)
s.beam((0.1, 0.3, 0.04), (1.2, 1.2, 0.04), 0.04, 0.10, PLANK, lods=NEAR)
s.solid((0.65, 0.7, 0), (1.3, 1.35, 0.1), open=True)
s.pop()
# Bebedero de medio tronco, osamentas.
s.box((10.6, 0.24, -3.3), (2.6, 0.42, 0.62), PLANK, (0.8, 0.7, 0.56), BOTH, step=2, skip=("+y",))
s.box((10.6, 0.33, -3.3), (2.46, 0.02, 0.50), "gravel_ballast", (0.35, 0.36, 0.28), NEAR)
s.solid((10.6, 0.24, -3.3), (2.6, 0.45, 0.62))
bones(s, 9.6, -6.4, 0.6)
bones(s, 10.9, -8.0, 2.4, 1.1)
bones(s, 6.4, -8.7, -0.8, 0.95)
stump(s, 6.0, -6.2, 0.22, 0.5)

s.chunk("c15")
for x in (-2.05, 2.05):
    s.tube((x, -0.3, -16.0), (x + R.uniform(-0.05, 0.05), 3.85, -16.0), 0.15, 0.12, sides=9, mat="bark_log", tint=(0.85, 0.8, 0.76))
    s.solid((x, 1.9, -16.0), (0.28, 3.8, 0.28))
log(s, (-2.75, 3.75, -16.0), (2.75, 3.70, -16.0), 0.12, 8, (0.85, 0.8, 0.76))
for x in (-0.75, 0.75):
    cable(s, (x, 3.62, -16.0), (x, 3.2, -16.0), 0.0, 0.012, 1, lods=NEAR)
s.push(0, 2.95, -16.0, 0, 0, 0.05)
s.box((0, 0, 0), (2.0, 0.46, 0.05), PLANK, (1.0, 0.86, 0.64), BOTH, step=2)
s.box((0, 0, -0.03), (1.7, 0.05, 0.012), PAINT, (0.35, 0.2, 0.16), NEAR, step=2)
s.pop()
s.lantern(1.45, 3.15, -16.0, reach=14.0)
s.push(-1.92, 0, -16.0, -1.15)
for y in (0.25, 0.55, 0.85, 1.15):
    s.beam((0.05, y, 0), (3.5, y - 0.12, 0), 0.045, 0.11, PLANK, lods=BOTH if y in (0.25, 1.15) else NEAR)
for a, b in (((0.1, 0.25), (1.7, 1.1)), ((1.7, 1.1), (3.4, 0.1))):
    s.beam((*a, 0.04), (*b, 0.04), 0.04, 0.10, PLANK, lods=NEAR)
s.solid((1.75, 0.65, 0), (3.5, 1.2, 0.1), open=True)
s.pop()
poles(s, [(-2.3, -16.0), (-7.2, -14.9)], high=1.15, bars=3, gap=2.4)
poles(s, [(2.3, -16.0), (7.2, -14.9)], high=1.15, bars=3, gap=2.4)

# --- Tractor viejo y carro ------------------------------------------------------------------------------------------------------------------------------
s.chunk("c16")
s.push(0.75, 0, 4.4, 0.16)
RED = (0.72, 0.24, 0.17)
for e in (-1, 1):
    tyre(s, e * 0.72, 0.66, 0.78, 0.68, 0.30, 0.0 if e > 0 else math.pi, hub_tint=(0.78, 0.66, 0.3))
    tyre(s, e * 0.50, 0.33, -1.12, 0.35, 0.17, 0.12 if e > 0 else math.pi + 0.12, hub_tint=(0.78, 0.66, 0.3))
    s.push(e * 0.72, 1.40, 0.72)
    s.box((0, 0, 0), (0.36, 0.035, 0.75), PAINT, RED, BOTH, step=2)
    s.box((e * -0.17, -0.18, 0), (0.03, 0.38, 0.72), PAINT, RED, NEAR, step=2)
    s.pop()
s.box((0, 0.78, 0.05), (0.42, 0.44, 2.05), IRON, (0.65, 0.58, 0.54), BOTH, step=1)
s.tube((-0.75, 0.66, 0.78), (0.75, 0.66, 0.78), 0.10, sides=9, mat=IRON)
s.beam((-0.5, 0.36, -1.12), (0.5, 0.36, -1.12), 0.08, 0.10, IRON)
s.box((0, 0.6, -1.05), (0.24, 0.4, 0.24), IRON, lods=NEAR)
s.box((0, 1.22, -0.50), (0.50, 0.50, 1.15), PAINT, RED, BOTH, step=0.6)
s.box((0, 1.12, -1.12), (0.46, 0.66, 0.10), IRON, (0.75, 0.7, 0.65), BOTH, step=1)
for i in range(6):
    s.box((-0.17 + i * 0.068, 1.12, -1.175), (0.02, 0.56, 0.02), IRON, (0.4, 0.36, 0.33), NEAR)
s.tube((0.14, 1.45, -0.75), (0.14, 2.05, -0.75), 0.035, sides=8, mat=IRON)
s.tube((0, 1.42, 0.05), (0, 1.62, 0.36), 0.022, sides=6, mat=IRON, lods=NEAR)
s.push(0, 1.63, 0.38, 0, 0.6)
lathe(s, [(0.20, -0.015), (0.225, 0.0), (0.20, 0.015), (0.18, 0.0), (0.20, -0.015)], DARK, 16, (0.6, 0.6, 0.6), NEAR)
for a in (0.3, 2.4, 4.5):
    s.beam((0, 0, 0), (math.cos(a) * 0.2, 0, math.sin(a) * 0.2), 0.02, 0.015, IRON, lods=NEAR)
s.pop()
s.beam((0, 0.95, 0.75), (0, 1.22, 0.98), 0.10, 0.03, IRON, lods=NEAR)
s.push(0, 1.25, 0.95, 0, 0.12)
s.box((0, 0, 0), (0.46, 0.04, 0.38), IRON, (0.9, 0.82, 0.75), BOTH)
s.box((0, 0.13, 0.19), (0.44, 0.24, 0.04), IRON, (0.9, 0.82, 0.75), NEAR)
s.pop()
s.solid((0, 0.75, 0.78), (1.75, 1.36, 1.3))
s.solid((0, 0.85, -0.6), (0.62, 1.3, 1.4))
s.solid((0, 0.33, -1.12), (1.2, 0.66, 0.66))
s.pop()
# Carro volcado sobre su rueda rota, con la carga desparramada.
s.push(-1.7, 0, -8.6, 0.55)
s.push(0, 0.62, 0, 0, 0, 0.24)
deck(s, -0.75, 0.75, -1.35, 1.35, 0.06, along="z", wide=0.21, base=(1.0, 0.82, 0.62), solid=0)
for e in (-1, 1):
    s.box((e * 0.76, 0.20, 0), (0.04, 0.34, 2.7), PLANK, (0.62, 0.40, 0.28), BOTH, step=2)
s.box((0, 0.20, 1.35), (1.5, 0.34, 0.04), PLANK, (0.62, 0.40, 0.28), BOTH, step=2)
s.beam((-0.95, -0.06, 0.15), (0.95, -0.06, 0.15), 0.09, 0.09, DARK)
for e in (-1, 1):
    s.beam((e * 0.42, 0.0, -1.3), (e * 0.30, -0.42, -3.3), 0.07, 0.08, DARK)
s.pop()
spoked(s, 0.92, 0.66, 0.15, 0.66, 0.08, 10, 0.0, 0.10)
s.solid((0.05, 0.48, 0), (1.7, 0.9, 2.8))
s.pop()
spoked(s, -3.4, 0.10, -8.0, 0.66, 0.08, 10, 0.5, 1.45)
chest(s, -3.6, 0, -9.3, 0.8, 0.5, 0.5, 0.4, broken=True)
chest(s, 0.2, 0, -8.0, 0.6, 0.42, 0.42, -0.5)
coil(s, -0.2, 0, -7.2, 0.26, 3)

# --- Álamos secos: la cortina contra el viento ------------------------------------------------------------------------------------------------------------
for i, (x, z, h) in enumerate(((-13.4, 9.9, 9.5), (-10.9, 12.2, 12.5), (-8.3, 13.3, 11.4), (-1.4, 14.4, 13.0), (1.4, 14.2, 11.0), (12.2, 11.9, 10.0))):
    s.chunk("c17" if i < 3 else "c18")
    dry_tree(s, x, z, h, 0.23, spread=0.30, limbs=17, start=0.12, rise=0.80, lean=0.04, twigs=2)
s.chunk("c18")
s.tube((4.0, 0.0, 13.4), (4.05, 1.3, 13.4), 0.24, 0.20, sides=9, mat="bark_log", tint=(0.8, 0.78, 0.76))
s.solid((4.0, 0.65, 13.4), (0.4, 1.3, 0.4))
log(s, (4.15, 1.2, 13.35), (10.6, 0.14, 12.2), 0.18, 9, (0.8, 0.78, 0.76), taper=0.45)
for t in (0.3, 0.45, 0.6, 0.75, 0.88):
    p = Vector((4.15, 1.2, 13.35)).lerp(Vector((10.6, 0.14, 12.2)), t)
    s.tube(p, p + Vector((0.9, 0.7 - t * 0.3, R.uniform(-0.8, 0.8))), 0.04, 0.01, sides=4, mat="bark_log", tint=(0.8, 0.78, 0.76), caps=False, lods=NEAR)
for t in (0.18, 0.5, 0.82):
    p = Vector((4.15, 1.2, 13.35)).lerp(Vector((10.6, 0.14, 12.2)), t)
    s.solid((p.x, p.y, p.z), (2.2, 0.62 - t * 0.2, 0.36), 0.177)

s.spot((-12.1, LOFT, 4.5), math.pi / 2, 1)
s.spot((12.3, LOW, 6.1), math.pi / 2, 0)
s.spot((-12.2, FL, 1.72), 0.0, 0)
s.spot((TX - 0.25, 0.05, TZ + 0.75), 0.3, 0)
s.save(OUT, DATA, "puesto de estancia")
