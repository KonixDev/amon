"""Estacion de servicio abandonada: galpon de chapa, alero sobre dos surtidores viejos, tanque, tambores y un cartel sin marca.

    blender -b --factory-startup -P fuel_stop.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from common_site import BOTH, FAR, NEAR, Site
from parts_secure import GREEN, LOOSE_FUSE, PICKUP, planter_box

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("fuel_stop", seed=11)
R = s.rng

# El galpon: x de -8 a 4, z de 7 a 16. La cumbrera corre a lo ancho, a 5,3 m; los aleros, a 3,3.
X0, X1, Z0, Z1, EAVE, RIDGE, FLOOR = -8.0, 4.0, 7.0, 16.0, 3.3, 5.3, 0.14
MID = (Z0 + Z1) / 2


def pump(x, z):
    """Surtidor de los de antes: cuerpo alto con hombros, visor redondo arriba y manguera."""
    s.push(x, 0.30, z, math.pi + R.uniform(-0.05, 0.05), roll=R.uniform(-0.02, 0.03))
    red = (0.62, 0.24, 0.17)
    pale = (0.80, 0.78, 0.68)
    s.box((0, 0.05, 0), (0.62, 0.10, 0.50), "metal_rust", lods=BOTH)
    s.box((0, 0.62, 0), (0.54, 1.04, 0.42), "metal_painted", red, lods=BOTH, step=0.4)
    for sx in (-1, 1):
        s.box((sx * 0.272, 0.62, 0), (0.02, 1.0, 0.36), "metal_rust", lods=NEAR)
    s.box((0, 0.60, -0.216), (0.40, 0.70, 0.012), "metal_painted", [c * 0.72 for c in red], lods=NEAR)
    s.box((0.15, 0.62, -0.23), (0.02, 0.10, 0.02), "metal_rust", lods=NEAR)
    s.box((0, 1.17, 0), (0.60, 0.06, 0.48), "metal_rust", lods=BOTH)
    s.box((0, 1.42, 0), (0.50, 0.46, 0.34), "metal_painted", pale, lods=BOTH, step=0.3)
    # Visor: aro, esfera, numeros gastados y aguja.
    for side in (-1, 1):
        s.tube((0, 1.44, side * 0.165), (0, 1.44, side * 0.195), 0.185, sides=24, mat="metal_rust", lods=NEAR)
        s.tube((0, 1.44, side * 0.19), (0, 1.44, side * 0.200), 0.160, sides=24, mat="plaster_damp", tint=(1.0, 0.98, 0.9), lods=NEAR)
        for k in range(12):
            a = k * math.pi / 6
            c = Vector((math.sin(a) * 0.128, 1.44 + math.cos(a) * 0.128, side * 0.2015))
            s.box(c, (0.012, 0.03 if k % 3 == 0 else 0.016, 0.002), "timber_dark", (0.3, 0.3, 0.3), lods=NEAR)
        s.beam((0, 1.44, side * 0.203), (0.085, 1.50, side * 0.203), 0.010, 0.003, "metal_rust", lods=NEAR)
        s.tube((0, 1.44, side * 0.205), (0, 1.44, side * 0.208), 0.168, sides=24, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
    s.box((0, 1.68, 0), (0.56, 0.06, 0.40), "metal_rust", lods=BOTH)
    s.tube((0, 1.71, 0), (0, 1.79, 0), 0.05, sides=10, mat="metal_rust", lods=NEAR)
    s.tube((0, 1.93, -0.05), (0, 1.93, 0.05), 0.17, sides=22, mat="metal_painted", tint=pale, lods=BOTH)
    s.tube((0, 1.93, -0.056), (0, 1.93, 0.056), 0.185, sides=22, mat="metal_rust", caps=False, lods=NEAR)
    # Manguera: sale del costado, cuelga y vuelve al pico.
    prev = None
    for i in range(15):
        t = i / 14
        p = Vector((0.30 + 0.17 * math.sin(t * math.pi), 1.28 - 1.02 * math.sin(t * math.pi) ** 0.8 - 0.34 * t, 0.04 - 0.16 * t))
        if prev:
            s.tube(prev, p, 0.019, sides=7, mat="timber_dark", tint=(0.22, 0.22, 0.22), caps=False, lods=NEAR)
        prev = p
    s.beam((0.31, 0.90, -0.12), (0.31, 1.10, -0.16), 0.035, 0.05, "metal_rust", lods=NEAR)
    s.box((0.30, 1.00, -0.13), (0.06, 0.20, 0.09), "metal_rust", lods=NEAR)
    s.solid((0, 0.95, 0), (0.62, 1.95, 0.5))
    s.pop()


# --- Suelo: playon de hormigon, isla de los surtidores y contrapiso ---------------------------------------------------
s.chunk("c00")
for i, (x0, x1) in enumerate(((-8.6, -5.4), (-5.37, -1.9), (-1.87, 1.7), (1.73, 5.2))):
    for k, (z0, z1) in enumerate(((-2.2, 0.9), (0.93, 3.9), (3.93, 7.0))):
        if (i, k) == (3, 0):
            continue
        dy = R.uniform(-0.035, 0.0)
        s.push((x0 + x1) / 2, dy, (z0 + z1) / 2, tilt=R.uniform(-0.006, 0.006), roll=R.uniform(-0.006, 0.006))
        s.box((0, -0.08, 0), (x1 - x0, 0.42, z1 - z0), "concrete_worn", s.tint(0.10, 0.92), BOTH, step=0.8, skip=("-y",))
        s.pop()
s.solid((-1.7, 0.02, 2.4), (13.8, 0.20, 9.2))
s.box((0, 0.20, 2.2), (4.6, 0.24, 1.15), "concrete_mossy", s.tint(0.05, 1.0), BOTH, step=0.6)
for sx in (-1, 1):
    s.tube((sx * 2.3, 0.20 - 0.12, 2.2), (sx * 2.3, 0.319, 2.2), 0.575, sides=24, mat="concrete_mossy", lods=BOTH)
s.solid((0, 0.17, 2.2), (5.6, 0.30, 1.15))
pump(-1.15, 2.2)
pump(1.15, 2.2)
for x in (-2.55, 2.55):
    s.tube((x, 0.3, 2.2), (x, 1.15, 2.2), 0.055, sides=12, mat="metal_painted", tint=(0.75, 0.62, 0.25))
    s.solid((x, 0.7, 2.2), (0.14, 0.95, 0.14))

# --- Alero: postes de madera con riostras, vigas y chapas -------------------------------------------------------------
s.chunk("c01")
POSTS = (-7.2, -3.4, 0.35, 3.6)
HIGH, LOW, FRONT = 3.18, 2.86, -0.9
for x in POSTS:
    s.beam((x, -0.2, FRONT + 0.5), (x, LOW, FRONT + 0.5), 0.17, 0.17, "timber_dark")
    s.box((x, 0.22, FRONT + 0.5), (0.34, 0.36, 0.34), "concrete_worn", lods=BOTH)
    s.solid((x, 1.4, FRONT + 0.5), (0.2, 2.9, 0.2))
    for sx in (-1, 1):
        s.beam((x, LOW - 0.78, FRONT + 0.5), (x + sx * 0.72, LOW - 0.04, FRONT + 0.5), 0.09, 0.09, "timber_dark")
    s.beam((x, LOW - 0.78, FRONT + 0.5), (x, LOW + 0.0, FRONT + 1.25), 0.09, 0.09, "timber_dark")
    s.beam((x, LOW + 0.05, FRONT - 0.12), (x, HIGH + 0.02, Z0), 0.11, 0.16, "timber_dark")
s.beam((X0 + 0.4, LOW + 0.0, FRONT + 0.5), (X1 + 0.1, LOW + 0.0, FRONT + 0.5), 0.14, 0.18, "timber_dark")
for k in range(5):
    t = (k + 0.4) / 5
    z = FRONT - 0.1 + (Z0 - FRONT) * t
    s.beam((X0 + 0.2, LOW + 0.17 + (HIGH - LOW) * t, z), (X1 + 0.3, LOW + 0.17 + (HIGH - LOW) * t, z), 0.07, 0.07, "timber_dark")
s.sheet_roof((X0 + 0.1, HIGH + 0.14, Z0 - 0.05), (X1 - X0 + 0.3, 0, 0), (0, LOW - HIGH, FRONT - Z0 - 0.3), rust=0.7, length=2.8, skip=((9, 1), (10, 1), (3, 2)))
s.beam((X0 + 0.1, LOW + 0.10, FRONT - 0.30), (X1 + 0.4, LOW + 0.05, FRONT - 0.30), 0.035, 0.20, "planks_weathered")
for x0, x1 in ((X0 + 0.1, X1 + 0.4),):
    s.solid(((x0 + x1) / 2, (LOW + HIGH) / 2 + 0.15, (Z0 + FRONT) / 2), (x1 - x0, 0.3, Z0 - FRONT + 0.3))
s.lantern(-1.6, 2.62, 1.0, reach=15.0)

# --- Galpon -----------------------------------------------------------------------------------------------------------
s.chunk("c02")
s.box(((X0 + X1) / 2, FLOOR / 2 - 0.15, MID), (X1 - X0, FLOOR + 0.3, Z1 - Z0), "concrete_worn", (0.82, 0.82, 0.80), BOTH, step=0.8, skip=("-y",))
s.solid(((X0 + X1) / 2, FLOOR / 2 - 0.1, MID), (X1 - X0, FLOOR + 0.2, Z1 - Z0))


def gable(t):
    return EAVE + (RIDGE - EAVE) * (1 - abs(t - 0.5) * 2)


# Frente: porton, puerta y ventana. Adelante es -Z: la pared va de X0 a X1 y su afuera queda del lado de -Z.
front = [(1.1, 0, 4.5, 2.75), (6.5, 0, 7.5, 2.15), (8.9, 1.05, 10.7, 2.2)]
s.sheet_wall((X0, Z0), (X1, Z0), FLOOR, EAVE + 0.05, holes=front, out=1, rust=0.6)
back = [(3.2, 1.2, 4.8, 2.2)]
s.sheet_wall((X0, Z1), (X1, Z1), FLOOR, EAVE + 0.05, holes=back, out=-1, rust=0.7, missing=0.05)
s.chunk("c03")
s.sheet_wall((X0, Z0), (X0, Z1), FLOOR, EAVE, holes=[(3.6, 1.1, 5.4, 2.2)], out=-1, rust=0.55, top=gable)
s.sheet_wall((X1, Z0), (X1, Z1), FLOOR, EAVE, holes=[(3.4, 1.1, 5.2, 2.2)], out=1, rust=0.65, top=gable, missing=0.04)
s.window((X0 + 8.9, Z0), (X0 + 10.7, Z0), 1.05, 2.2)
s.window((X0 + 3.2, Z1), (X0 + 4.8, Z1), 1.2, 2.2, broken=0.7)
s.window((X0, Z0 + 3.6), (X0, Z0 + 5.4), 1.1, 2.2)
s.window((X1, Z0 + 3.4), (X1, Z0 + 5.2), 1.1, 2.2, broken=0.6)
s.plank_door((X0 + 6.53, Z0 + 0.02), 0.94, 2.05, -1.95, y=FLOOR)
# Porton corredizo de chapa, a medio abrir y salido del riel.
s.beam((X0 + 0.6, 2.95, Z0 - 0.13), (X0 + 7.4, 2.95, Z0 - 0.13), 0.05, 0.09, "metal_rust")
s.push(X0 + 4.25, FLOOR + 0.02, Z0 - 0.15, roll=-0.028)
for i in range(4):
    s.sheet((i * 0.46, 0, 0), (0.48, 0, 0), (0, 2.72, 0), s.pick_sheet(0.8), s.tint(0.15))
for y in (0.12, 1.35, 2.6):
    s.beam((0, y, 0.035), (1.86, y, 0.035), 0.05, 0.10, "timber_dark")
s.solid((0.93, 1.36, 0), (1.86, 2.72, 0.1))
s.pop()
# Techo a dos aguas: cabriadas, correas y chapas; faltan algunas y se ve la madera.
s.chunk("c04")
for k in range(6):
    x = X0 + 0.15 + (X1 - X0 - 0.3) * k / 5
    for z in (Z0 - 0.05, Z1 + 0.05):
        s.beam((x, EAVE + 0.02, z), (x, RIDGE - 0.02, MID), 0.08, 0.15, "timber_dark")
    s.beam((x, EAVE + 0.04, Z0 + 0.05), (x, EAVE + 0.04, Z1 - 0.05), 0.08, 0.14, "timber_dark")
    if 0 < k < 5:
        s.beam((x, EAVE + 0.1, MID), (x, RIDGE - 0.1, MID), 0.07, 0.10, "timber_dark", lods=NEAR)
for sz in (-1, 1):
    for k in range(5):
        t = k / 4.3
        z = MID + sz * ((Z1 - Z0) / 2 * t)
        s.beam((X0 - 0.35, RIDGE + 0.09 - (RIDGE - EAVE) * t, z), (X1 + 0.35, RIDGE + 0.09 - (RIDGE - EAVE) * t, z), 0.06, 0.07, "timber_dark")
fall, half = RIDGE - EAVE, (Z1 - Z0) / 2
over = 1.10
s.sheet_roof((X0 - 0.4, RIDGE + 0.15, MID), (X1 - X0 + 0.8, 0, 0), (0, -fall * over, -half * over), rust=0.65, skip=((4, 1), (5, 1), (5, 2), (11, 0)))
s.sheet_roof((X0 - 0.4, RIDGE + 0.15, MID), (X1 - X0 + 0.8, 0, 0), (0, -fall * over, half * over), rust=0.75, missing=0.06)
for i in range(6):
    x = X0 - 0.4 + (X1 - X0 + 0.8) * i / 6
    for sz in (-1, 1):
        s.sheet((x, RIDGE + 0.20, MID), (2.18, 0, 0), (0, -0.10, sz * 0.24), "corrugated_grey", s.tint(0.12, 0.85), wavy=False)
for sx, x in ((-1, X0 - 0.42), (1, X1 + 0.42)):
    for sz in (-1, 1):
        s.beam((x, RIDGE + 0.10, MID), (x, RIDGE + 0.10 - fall * over, MID + sz * half * over), 0.03, 0.20, "planks_weathered")
for k in range(4):
    # El faldon, en escalones: para las balas y para que abajo no crezca pasto.
    t = (k + 0.5) / 4
    for sz in (-1, 1):
        s.solid(((X0 + X1) / 2, RIDGE - fall * t + 0.05, MID + sz * half * t), (X1 - X0 + 0.6, 0.35, half / 4 + 0.05))
s.tube((2.4, 4.2, 13.6), (2.4, 5.9, 13.6), 0.10, sides=14, mat="metal_rust")
s.tube((2.4, 5.95, 13.6), (2.4, 6.05, 13.6), 0.17, 0.03, sides=14, mat="metal_rust")

# --- Adentro: banco de trabajo, estanteria, cubiertas ------------------------------------------------------------------
s.chunk("c05")
s.push(-4.2, FLOOR, 15.4)
for i in range(4):
    s.box((0, 0.88, -0.27 + i * 0.18), (2.8, 0.05, 0.172), "planks_weathered", s.tint(0.15, 0.85), lods=BOTH)
for x in (-1.3, 0, 1.3):
    for z in (-0.28, 0.28):
        s.box((x, 0.43, z), (0.09, 0.86, 0.09), "timber_dark", lods=BOTH)
s.box((0, 0.22, 0), (2.6, 0.04, 0.5), "planks_weathered", lods=NEAR)
s.box((0.9, 0.98, 0.0), (0.34, 0.16, 0.22), "metal_painted", (0.45, 0.2, 0.15), lods=NEAR)
s.tube((-0.8, 0.91, 0.1), (-0.8, 1.13, 0.1), 0.085, sides=14, mat="metal_rust", lods=NEAR)
s.tube((-0.5, 0.91, -0.05), (-0.5, 1.06, -0.05), 0.06, sides=12, mat="metal_painted", lods=NEAR)
s.solid((0, 0.46, 0), (2.8, 0.92, 0.72))
s.pop()
s.push(3.6, FLOOR, 14.2)
for y in (0.25, 0.85, 1.45, 2.05):
    s.box((0, y, 0), (0.45, 0.035, 2.2), "metal_rust", lods=BOTH)
for z in (-1.07, 1.07):
    for x in (-0.2, 0.2):
        s.box((x, 1.1, z), (0.04, 2.2, 0.04), "metal_rust", lods=BOTH)
for k in range(9):
    y = (0.25, 0.85, 1.45)[k % 3] + 0.02
    z = -0.9 + 0.22 * k
    if k % 4 == 3:
        s.box((0, y + 0.12, z), (0.3, 0.24, 0.26), "planks_weathered", lods=NEAR)
    else:
        s.tube((0, y, z), (0, y + 0.20, z), 0.08, sides=12, mat="metal_painted", tint=s.tint(0.35, 0.75), lods=NEAR)
s.solid((0, 1.1, 0), (0.48, 2.2, 2.2))
s.pop()


def tyre(x, y, z, r=0.33, w=0.2, standing=None):
    s.push(x, y, z, standing or 0.0)
    if standing is not None:
        s.M = s.M @ __import__("mathutils").Matrix.Rotation(math.pi / 2 - 0.2, 4, "X")
    rubber = (0.20, 0.20, 0.21)
    for a, b, ra, rb in ((0.0, 0.03, r - 0.05, r), (0.03, w - 0.03, r, r), (w - 0.03, w, r, r - 0.05)):
        s.tube((0, a, 0), (0, b, 0), ra, rb, sides=22, mat="timber_dark", tint=rubber, caps=False)
    for y0 in (0.001, w - 0.001):
        for i in range(22):
            a0, a1 = 2 * math.pi * i / 22, 2 * math.pi * (i + 1) / 22
            pts = [(math.cos(a) * q, y0, math.sin(a) * q) for a, q in ((a0, r - 0.05), (a1, r - 0.05), (a1, r * 0.58), (a0, r * 0.58))]
            s.poly(pts, (0, 1 if y0 > 0.1 else -1, 0), [(p[0], p[2]) for p in pts], "timber_dark", rubber, NEAR)
            pts = [(math.cos(a) * r * 0.58, y, math.sin(a) * r * 0.58) for a, y in ((a0, 0), (a1, 0), (a1, w), (a0, w))]
            s.poly(pts, (-math.cos(a0), 0, -math.sin(a0)), [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)], "timber_dark", [c * 0.7 for c in rubber], NEAR)
    s.pop()


for k in range(4):
    tyre(-7.35 + R.uniform(-0.05, 0.05), FLOOR + 0.205 * k, 14.6 + R.uniform(-0.05, 0.05))
s.solid((-7.35, FLOOR + 0.41, 14.6), (0.6, 0.82, 0.6))
tyre(-8.55, 0.32, 9.4, standing=math.pi / 2)
s.lantern(-2.0, 2.75, 11.4, reach=12.0)

# --- Tanque sobre caballetes, tambores, tarimas -------------------------------------------------------------------------
s.chunk("c06")
s.push(9.6, 0, 10.2, 0.22)
for z in (-1.35, 1.35):
    s.box((0, 0.28, z), (1.7, 0.75, 0.32), "concrete_mossy", lods=BOTH, step=0.4)
    s.solid((0, 0.5, z), (1.7, 1.2, 0.34))
s.tube((0, 1.55, -2.1), (0, 1.55, 2.1), 0.98, sides=36, mat="metal_rust", tint=(1.0, 0.95, 0.9), caps=False, rows=5)
for sz in (-1, 1):
    s.tube((0, 1.55, sz * 2.1), (0, 1.55, sz * 2.28), 0.98, 0.70, sides=36, mat="metal_rust", tint=(0.95, 0.9, 0.86), caps=False)
    s.tube((0, 1.55, sz * 2.28), (0, 1.55, sz * 2.36), 0.70, 0.30, sides=36, mat="metal_rust", tint=(0.9, 0.86, 0.82))
for z in (-2.08, -0.7, 0.7, 2.08):
    s.tube((0, 1.55, z - 0.03), (0, 1.55, z + 0.03), 0.995, sides=36, mat="metal_rust", tint=(0.72, 0.66, 0.62), lods=NEAR)
s.tube((0, 2.5, 0.2), (0, 2.68, 0.2), 0.24, sides=18, mat="metal_rust")
s.tube((0, 2.68, 0.2), (0, 2.72, 0.2), 0.29, sides=18, mat="metal_rust", lods=NEAR)
s.tube((-0.75, 0.95, -1.9), (-0.75, 0.25, -1.9), 0.035, sides=8, mat="metal_rust", lods=NEAR)
s.tube((-0.75, 0.25, -1.9), (-3.4, 0.12, -2.6), 0.035, sides=8, mat="metal_rust", lods=NEAR)
for k in range(8):
    s.beam((1.02, 0.35 + k * 0.29, -0.24), (1.02, 0.35 + k * 0.29, 0.24), 0.022, 0.022, "metal_rust", lods=NEAR)
for z in (-0.24, 0.24):
    s.beam((1.02, 0.1, z), (1.02, 2.75, z), 0.035, 0.035, "metal_rust")
s.solid((0, 1.55, 0), (1.75, 1.75, 4.6))
s.pop()
for x, z, lying in ((5.0, 7.9, None), (5.65, 8.3, None), (5.05, 8.6, None), (5.75, 9.0, None), (6.5, 7.2, 0.7), (-9.1, 8.0, None), (-9.0, 11.6, 2.1)):
    s.drum(x, z, lying=lying, mat="metal_rust" if R.random() < 0.45 else "metal_painted", tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6), (0.5, 0.56, 0.42)]))
for k in range(3):
    s.push(-9.6 + R.uniform(-0.06, 0.06), 0.13 * k, 14.0 + R.uniform(-0.06, 0.06), R.uniform(-0.1, 0.1))
    for i in range(6):
        s.box((-0.5 + i * 0.2, 0.115, 0), (0.12, 0.022, 1.0), "planks_weathered", lods=NEAR if i % 2 else BOTH)
    for z in (-0.45, 0, 0.45):
        s.box((0, 0.055, z), (1.12, 0.09, 0.09), "planks_weathered", lods=BOTH)
    s.pop()
s.solid((-9.6, 0.2, 14.0), (1.15, 0.4, 1.05))

# --- Cartel junto al camino: dos postes de caño y un panel despintado ------------------------------------------------------
s.chunk("c07")
s.push(-7.6, 0, -11.5, 0.32, roll=0.035)
for x in (-0.95, 0.95):
    s.tube((x, -0.5, 0), (x, 5.3, 0), 0.06, sides=14, mat="metal_rust", rows=5)
    s.solid((x, 2.6, 0), (0.16, 5.4, 0.16))
s.box((0, 4.35, 0), (2.5, 1.55, 0.09), "metal_painted", (0.86, 0.80, 0.64), BOTH, step=0.4)
s.box((0, 4.83, -0.049), (2.44, 0.50, 0.008), "metal_painted", (0.56, 0.20, 0.14), NEAR, step=0.4)
s.box((0, 4.83, 0.049), (2.44, 0.50, 0.008), "metal_painted", (0.56, 0.20, 0.14), NEAR, step=0.4)
for y in (3.55, 5.15):
    s.beam((-1.29, y, 0), (1.29, y, 0), 0.13, 0.05, "metal_rust")
for x in (-1.27, 1.27):
    s.beam((x, 3.55, 0), (x, 5.15, 0), 0.05, 0.13, "metal_rust")
s.box((0.35, 3.18, 0), (1.15, 0.42, 0.04), "metal_painted", (0.82, 0.78, 0.66), BOTH)
s.pop()
# Alambrado viejo hacia el fondo.
for k in range(8):
    x, z = 7.2 + k * 1.75, 18.4 - 0.25 * k
    s.beam((x, -0.3, z), (x + R.uniform(-0.12, 0.12), 1.25, z + R.uniform(-0.1, 0.1)), 0.10, 0.10, "timber_dark")
    s.solid((x, 0.6, z), (0.14, 1.3, 0.14))
    if k:
        for y in (0.4, 0.8, 1.15):
            s.tube((x - 1.75, y, z + 0.25), (x, y - R.uniform(0, 0.05), z), 0.005, sides=4, mat="metal_rust", caps=False, lods=NEAR)

# La tarjeta verde, sobre el banco de trabajo; un fusible, en un cajon del otro lado.
s.fixture(PICKUP, GREEN, (-4.0, FLOOR + 0.92, 15.22), 0.35)
with s.aside(41):
    s.chunk("c05")
    planter_box(s, -0.9, FLOOR, 15.45, (0.7, 0.6, 0.55), 0.12)
s.fixture(PICKUP, LOOSE_FUSE, (-0.9, FLOOR + 0.6, 15.42), 0.8)

s.spot((-6.6, FLOOR, 11.6), math.pi / 2)
s.spot((1.9, FLOOR, 15.1), 0.0)
s.spot((6.6, 0.0, 14.6), 0.5)
s.save(OUT, DATA, "estación de servicio")
