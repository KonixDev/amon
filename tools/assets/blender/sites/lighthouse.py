"""Faro abandonado: torre de mampostería pintada con escalera caracol hasta el balcón, casa del farero, galpón de
combustible, tanque de agua, bote dado vuelta y muro de piedra.

    blender -b --factory-startup -P lighthouse.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_secure import GREEN, LOOSE_FUSE, PICKUP
from parts_rock import buoy, coil, fbm, lathe, peeled, quad, stone, surf

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("lighthouse", seed=23)
R = s.rng
WHITE, RED, RUST, COPPER = (0.98, 0.97, 0.92), (0.60, 0.20, 0.14), (0.62, 0.40, 0.26), (0.36, 0.66, 0.54)

# --- La torre -----------------------------------------------------------------------------------------------------------
TX, TZ, FL = 4.5, 4.0, 0.2
IN, NEWEL, RISE, TURN, STEPS = 2.0, 0.6, 0.2, 20.0, 98
START = 40.0
B = FL + RISE * STEPS
SKIN = 18.7
BAND = (7.2, 11.6)
DOOR_W, DOOR_H = 1.1, 2.35
EXIT = 240.0
WINDOWS = [(-40, 4.7), (180, 6.9), (60, 9.3), (0, 12.3), (180, 14.1), (-80, 15.1), (40, 16.4)]


def out_r(y):
    return 3.5 - 1.05 * (max(0.0, min(1.0, y / SKIN)) ** 0.85)


def dir_of(deg):
    a = math.radians(deg)
    return Vector((math.sin(a), 0, -math.cos(a)))


def merge(base, special):
    gap = (base[1] - base[0]) * 0.4
    return sorted([b for b in base if all(abs(b - q) > gap for q in special)] + list(special))


def holes_at(radius):
    """Huecos (grados desde, alto desde, grados hasta, alto hasta) para una pared de ese radio."""
    rows = []
    half = math.degrees(math.asin(DOOR_W / 2 / radius(1.2)))
    rows.append((-half, FL - 0.5, half, FL + DOOR_H))
    for a, y in WINDOWS:
        a = (a + 180) % 360 - 180
        half = math.degrees(math.asin(0.3 / radius(y)))
        rows.append((a - half, y - 0.5, a + half, y + 0.5))
    return rows


def split(holes, seam=None):
    # La costura va a 197 grados: ahí no hay ventana.
    lo, hi = -163.0, 197.0
    rows = []
    for a0, y0, a1, y1 in holes:
        if a1 < lo + 12:
            a0, a1 = a0 + 360, a1 + 360
        rows.append((a0, y0, a1, y1))
    return lo, hi, rows


def cut(rows):
    return lambda u, v: not any(a0 < u < a1 and y0 < v < y1 for a0, y0, a1, y1 in rows)


def streaks(u, y):
    d = dir_of(u)
    run = max(0.0, fbm((d.x * 9, y * 0.10, d.z * 9), 3) - 0.05) * 2.6
    return min(1.0, run * (0.35 + 0.9 * max(0.0, (y - 9) / 9.5) ** 1.4 + 0.5 * max(0.0, 1 - abs(y - BAND[0] + 1.6) / 1.8)))


def paint(u, y):
    d = dir_of(u)
    base = RED if BAND[0] < y < BAND[1] else WHITE
    k = 0.90 + 0.22 * fbm((d.x * 2.1, y * 0.5, d.z * 2.1 + 7), 3)
    g = streaks(u, y)
    low = max(0.0, 1 - y / 3.4) * (0.55 + 0.5 * noise.noise((d.x * 3, y, d.z * 3)))
    c = [base[i] * k * (1 - g * (1 - RUST[i])) for i in range(3)]
    return (c[0] * (1 - 0.42 * low), c[1] * (1 - 0.30 * low), c[2] * (1 - 0.50 * low))


def fallen(u, y):
    d = dir_of(u)
    n = fbm((d.x * 1.7 + 3.1, y * 0.42, d.z * 1.7), 5)
    windy = 0.10 * d.x
    base = 0.17 * max(0.0, 1 - y / 3.0)
    edge = 0.10 * max(0.0, 1 - min(abs(y - BAND[0]), abs(y - BAND[1])) / 0.7)
    return n + windy + base + edge - 0.30


s.push(TX, 0, TZ)
s.chunk("c00")
lo, hi, rows = split(holes_at(out_r))
us = merge([lo + (hi - lo) * i / 84 for i in range(85)], [a for h in rows for a in (h[0], h[2])])
vs = merge([FL - 0.4 + (SKIN - FL + 0.4) * i / 84 for i in range(85)], sorted({q for h in rows for q in (h[1], h[3])} | {e + w for e in BAND for w in (-0.008, 0.008)}))
around = round(2 * math.pi * 3.0 * UV) / 360
at_tower = lambda u, y: dir_of(u) * out_r(y) + Vector((0, y, 0))
peeled(s, at_tower, lambda u, y: dir_of(u) + Vector((0, 0.055, 0)), us, vs, fallen, lambda u, y: (u * around, y * UV), "whitewash", "brick_red",
       paint, lambda u, y: (0.80, 0.80, 0.78), 0.03, cut(rows))
surf(s, at_tower, [lo + 15 * i for i in range(25)], [-0.2, 2.5, 5, BAND[0] - 0.01, BAND[0] + 0.01, BAND[1] - 0.01, BAND[1] + 0.01, 14, 16.5, SKIN], "whitewash",
     lambda u, y, p: paint(u, y), FAR, lambda u, y, p: (u * around, y * UV), flip=True)
# Zócalo de piedra.
lathe(s, [(3.95, -0.5), (3.93, 0.06), (3.84, FL), (3.45, FL)], "concrete_mossy", 48, (0.86, 0.86, 0.82))
s.box((0, 0.02, -4.15), (1.9, 0.18, 0.9), "concrete_mossy", (0.8, 0.8, 0.76), step=0.4)
s.solid((0, 0.02, -4.15), (1.9, 0.18, 0.9))
for i in range(12):
    s.push(yaw=-math.radians(15 * i))
    s.solid((0, FL / 2 - 0.1, 0), (1.05, FL + 0.2, 7.7))
    s.pop()

# Puerta: túnel en el muro, marco de piedra y hoja de tablas abierta.
x = DOOR_W / 2
for sx in (-1, 1):
    s.plane((sx * x, FL, -3.52), (0, 0, 1.62), (0, DOOR_H, 0), "plaster_damp", (0.72, 0.72, 0.68), step=0.5, normal=(-sx, 0, 0))
    s.box((sx * (x + 0.14), FL + 1.2, -3.47), (0.30, 2.42, 0.22), "concrete_worn", (0.86, 0.84, 0.78), BOTH, step=0.5)
    s.solid((sx * (x + 0.60), (FL + DOOR_H) / 2, -2.66), (1.2, FL + DOOR_H, 1.72))
s.plane((-x, FL + DOOR_H, -3.52), (DOOR_W, 0, 0), (0, 0, 1.62), "plaster_damp", (0.6, 0.6, 0.57), step=0.5, normal=(0, -1, 0))
s.box((0, FL + DOOR_H + 0.16, -3.45), (1.75, 0.34, 0.30), "concrete_worn", (0.84, 0.82, 0.76), BOTH, step=0.4)
s.box((0, FL + DOOR_H + 0.37, -3.50), (1.95, 0.09, 0.46), "concrete_mossy", (0.84, 0.84, 0.78), BOTH, step=0.4)
s.plank_door((-x + 0.03, -3.60), 1.04, 2.24, 1.95, y=FL + 0.02)
s.lantern(0.95, FL + 2.45, -3.95, arm=(0.0, 0.55), reach=13.0)

for a, y in WINDOWS:
    s.push(yaw=-math.radians(a))
    ro = out_r(y) + 0.02
    for sx in (-1, 1):
        s.plane((sx * 0.3, y - 0.5, -ro), (0, 0, ro - IN + 0.05), (0, 1.0, 0), "plaster_damp", (0.62, 0.62, 0.58), NEAR, normal=(-sx, 0, 0))
        s.plane((-0.3, y + sx * 0.5, -ro), (0.6, 0, 0), (0, 0, ro - IN + 0.05), "plaster_damp", (0.55, 0.55, 0.52), NEAR, normal=(0, -sx, 0))
    s.box((0, y - 0.55, -ro - 0.03), (0.86, 0.11, 0.26), "concrete_mossy", (0.85, 0.85, 0.80), BOTH)
    s.box((0, y + 0.56, -ro + 0.0), (0.86, 0.14, 0.14), "concrete_worn", (0.85, 0.83, 0.77), BOTH)
    s.window((-0.3, -ro + 0.2), (0.3, -ro + 0.2), y - 0.5, y + 0.5, cols=2, rows=3, broken=0.5)
    s.pop()

# Choque del muro: anillos de cajas, del interior al revoque.
LEVELS = [(-0.1, FL + DOOR_H), (FL + DOOR_H, 6.5), (6.5, 11.0), (11.0, 15.2), (15.2, B - 0.1)]
for j, (y0, y1) in enumerate(LEVELS):
    r = out_r((y0 + y1) / 2)
    for i in range(20):
        if j == 0 and i in (0, 1, 19):
            continue
        s.push(yaw=-math.radians(18 * i))
        s.solid((0, (y0 + y1) / 2, -(IN + r) / 2), (2 * r * math.tan(math.pi / 20), y1 - y0, r - IN))
        s.pop()

# Adentro: muro, pilar y escalones de piedra.
s.chunk("c01")
lo, hi, rows = split(holes_at(lambda y: IN))
us = merge([lo + (hi - lo) * i / 40 for i in range(41)], [a for h in rows for a in (h[0], h[2])])
vs = merge([FL + (B - FL) * i / 40 for i in range(41)], sorted({q for h in rows for q in (h[1], h[3]) if q > FL}))
damp = lambda u, y, p: [c * (0.80 + 0.30 * fbm((p.x * 0.8, y * 0.35, p.z * 0.8), 3)) * (0.75 + 0.25 * min(1, y / 4)) for c in (0.95, 0.95, 0.9)]
surf(s, lambda u, y: dir_of(u) * IN + Vector((0, y, 0)), us, vs, "plaster_damp", damp, NEAR, lambda u, y, p: (u / 60, y * UV), cut(rows))
lathe(s, [(NEWEL, FL + (B + 0.9 - FL) * i / 14) for i in range(15)], "brick_red", 20, (0.72, 0.70, 0.68), NEAR)
s.solid((0, (B + 0.9) / 2, 0), (0.84, B + 0.9, 0.84))
s.push(yaw=math.pi / 4)
s.solid((0, (B + 0.9) / 2, 0), (0.84, B + 0.9, 0.84))
s.pop()
lathe(s, [(3.4, FL), (0.02, FL)], "concrete_worn", 32, (0.62, 0.62, 0.60), NEAR)


def wedge(mid, half, r0, r1, y0, y1, mat, tint, lods=NEAR, parts=2):
    """Escalón o piso en gajo: tapa, abajo, frente, espalda y bordes."""
    us = [mid - half + 2 * half * i / parts for i in range(parts + 1)]
    ring = [r0, (r0 + r1) / 2, r1]
    pick = R.random()
    for y, up in ((y1, True), (y0, False)):
        surf(s, lambda u, r: dir_of(u) * r + Vector((0, y, 0)), us, ring, mat, (lambda u, r, p: [c * (0.82 if r == ring[1] else 1.0) for c in tint]) if up else [c * 0.7 for c in tint],
             lods, lambda u, r, p: (p.x * UV + pick, p.z * UV), flip=up, smooth=False)
    for u, sg in ((us[0], -1), (us[-1], 1)):
        d = dir_of(u)
        side = Vector((-d.z, 0, d.x)) * sg
        s.poly([d * r0 + Vector((0, y0, 0)), d * r1 + Vector((0, y0, 0)), d * r1 + Vector((0, y1, 0)), d * r0 + Vector((0, y1, 0))], side,
               [(r0 * UV, y0 * UV), (r1 * UV, y0 * UV), (r1 * UV, y1 * UV), (r0 * UV, y1 * UV)], mat, [c * 0.8 for c in tint], lods)


for k in range(STEPS):
    a = START + TURN * k
    top = FL + RISE * (k + 1)
    low = FL if k < 10 else top - 0.25
    tint = s.tint(0.10, 0.80)
    wedge(a, TURN / 2 + 1.0, NEWEL - 0.05, IN + 0.02, low, top, "concrete_worn", tint)
    s.push(yaw=-math.radians(a))
    s.solid((0, (low + top) / 2, -(NEWEL + IN) / 2), (0.40, top - low, IN - NEWEL + 0.1))
    s.pop()
# Descanso en lo alto y baranda en su canto.
for k in range(5):
    a = START + TURN * (STEPS + k)
    wedge(a, TURN / 2 + 0.2, NEWEL - 0.05, IN + 0.12, B - 0.22, B, "concrete_worn", s.tint(0.06, 0.78))
    s.push(yaw=-math.radians(a))
    s.solid((0, B - 0.11, -(NEWEL + IN) / 2), (0.62, 0.22, IN - NEWEL + 0.2))
    s.pop()
edge = dir_of(START + TURN * (STEPS + 4.5))
for h in (0.5, 1.0):
    s.tube(edge * 0.62 + Vector((0, B + h, 0)), edge * 1.98 + Vector((0, B + h, 0)), 0.02, sides=8, mat="metal_rust", lods=NEAR)
for r in (0.7, 1.3, 1.92):
    s.tube(edge * r + Vector((0, B, 0)), edge * r + Vector((0, B + 1.0, 0)), 0.018, sides=8, mat="metal_rust", lods=NEAR)
s.push(yaw=-math.radians(START + TURN * (STEPS + 4.5)))
s.solid((0, B + 0.5, -1.3), (0.06, 1.0, 1.4))
s.pop()
# Pasamanos de caño contra el muro.
prev = None
for k in range(0, STEPS + 1):
    p = dir_of(START + TURN * k) * 1.90 + Vector((0, FL + RISE * (k + 1) + 0.92, 0))
    if prev:
        s.tube(prev, p, 0.019, sides=6, mat="metal_rust", caps=False, lods=NEAR)
    if k % 5 == 0:
        s.tube(p, dir_of(START + TURN * k) * 2.0 + Vector((0, p.y - 0.06, 0)), 0.012, sides=5, mat="metal_rust", caps=False, lods=NEAR)
    prev = p
s.lamp(dir_of(20) * 1.3 + Vector((0, 3.0, 0)), 7.0)
s.lantern(*(dir_of(200) * 1.55 + Vector((0, 12.35, 0))), reach=8.0)

# --- Balcón y linterna -----------------------------------------------------------------------------------------------------
s.chunk("c02")
stained = lambda u, v, p: [c * (0.78 + 0.35 * fbm((p.x * 1.3, p.y * 0.6, p.z * 1.3), 3)) for c in (0.92, 0.88, 0.80)]
lathe(s, [(out_r(SKIN) - 0.02, SKIN - 0.25), (2.56, SKIN - 0.05), (2.72, SKIN + 0.12), (2.66, SKIN + 0.24), (2.84, SKIN + 0.42), (3.28, SKIN + 0.72), (3.40, SKIN + 0.78), (3.40, B - 0.04), (3.34, B), (2.6, B), (IN - 0.03, B)],
      "concrete_worn", 60, stained)
for i in range(20):
    s.push(yaw=-math.radians(18 * i + 9))
    s.box((0, SKIN + 0.38, -2.80), (0.20, 0.62, 0.50), "concrete_worn", s.tint(0.08, 0.86), BOTH)
    s.box((0, SKIN + 0.60, -3.05), (0.18, 0.24, 0.46), "concrete_worn", s.tint(0.08, 0.86), NEAR)
    s.solid((0, B - 0.16, -2.65), (1.1, 0.32, 1.45))
    s.pop()
RAIL = 3.24
for i in range(20):
    a0, a1 = 18 * i, 18 * (i + 1)
    p0, p1 = dir_of(a0) * RAIL, dir_of(a1) * RAIL
    up = lambda h: Vector((0, B + h, 0))
    lean = R.uniform(-0.03, 0.05)
    s.tube(p0 + up(-0.05), p0 * (1 + lean) + up(1.10), 0.026, sides=8, mat="metal_rust", tint=s.tint(0.1, 0.9))
    s.tube(p0 * (1 + lean) + up(1.10), p0 * (1 + lean) + up(1.18), 0.042, 0.02, sides=8, mat="metal_rust", lods=NEAR)
    for h, r in ((1.08, 0.024), (0.74, 0.014), (0.40, 0.014), (0.10, 0.014)):
        # Un tramo tiene los caños vencidos hacia afuera.
        sag = 0.22 if i == 7 and h > 0.3 else 0.0
        mid = (p0 + p1) / 2 * (1 + sag * 0.5) + up(h - sag)
        if i == 13 and h == 0.40:
            continue
        s.tube(p0 + up(h), mid, r, sides=6, mat="metal_rust", caps=False, lods=BOTH if h > 1 else NEAR)
        s.tube(mid, p1 + up(h), r, sides=6, mat="metal_rust", caps=False, lods=BOTH if h > 1 else NEAR)
    for q in range(1, 6):
        if R.random() < 0.10:
            continue
        p = p0.lerp(p1, q / 6)
        s.tube(p + up(0.10), p + up(1.08), 0.009, sides=5, mat="metal_rust", caps=False, lods=NEAR)
    s.push(yaw=-math.radians(a0 + 9))
    s.solid((0, B + 0.56, -RAIL), (1.06, 1.12, 0.08))
    s.pop()

s.chunk("c03")
GLASS, APO = B + 2.78, 2.12
corner = APO / math.cos(math.pi / 10)
for i in range(10):
    a = EXIT + 36 * i
    c = dir_of(a + 18) * corner
    s.tube(c + Vector((0, B, 0)), c + Vector((0, GLASS + 0.05, 0)), 0.055, sides=10, mat="metal_rust", tint=(0.9, 0.86, 0.82))
    s.push(yaw=-math.radians(a))
    half = APO * math.tan(math.pi / 10)
    s.box((0, GLASS + 0.02, -APO), (2 * half, 0.16, 0.14), "metal_rust", (0.85, 0.82, 0.8), BOTH)
    if i:
        s.box((0, B + 0.42, -APO), (2 * half, 0.84, 0.10), "metal_painted", (0.86, 0.84, 0.78), BOTH, step=0.4)
        s.box((0, B + 0.87, -APO), (2 * half, 0.07, 0.20), "metal_rust", (0.9, 0.86, 0.82), BOTH)
        for q in range(-3, 4):
            s.tube((q * 0.2, B + 0.76, -APO - 0.05), (q * 0.2, B + 0.76, -APO - 0.066), 0.014, sides=6, mat="metal_rust", lods=NEAR)
        s.window((-half + 0.04, -APO), (half - 0.04, -APO), B + 0.90, GLASS - 0.05, cols=2, rows=3, broken=0.62, mat="metal_rust")
        s.solid((0, (B + GLASS) / 2, -APO), (2 * half + 0.05, GLASS - B, 0.14))
    s.pop()
# Hoja de hierro de la salida al balcón, abierta contra los vidrios.
s.push(yaw=-math.radians(EXIT))
s.push(-0.62, B + 0.02, -APO - 0.07, 2.55)
s.box((0.5, 1.02, 0), (0.98, 2.04, 0.045), "metal_painted", (0.55, 0.60, 0.56), BOTH, step=0.4)
for yy in (0.12, 1.02, 1.92):
    s.box((0.5, yy, -0.03), (0.96, 0.08, 0.03), "metal_rust", lods=NEAR)
s.tube((0.9, 1.0, -0.09), (0.9, 1.16, -0.09), 0.014, sides=6, mat="metal_rust", lods=NEAR)
s.solid((0.5, 1.02, 0), (0.98, 2.04, 0.07))
s.pop()
s.pop()
# Lente: anillos de prisma alrededor del foco, en su armazón.
s.tube((0, B + 0.9, 0), (0, B + 1.02, 0), 0.66, sides=24, mat="metal_rust")
L0, L1 = B + 1.02, B + 2.42
for j in range(13):
    y0, y1 = L0 + (L1 - L0) * j / 13, L0 + (L1 - L0) * (j + 1) / 13
    r = 0.36 + 0.20 * math.sin(math.pi * (j + 0.5) / 13)
    lathe(s, [(r - 0.05, y0 + 0.004), (r + 0.035, (y0 + y1) / 2), (r - 0.05, y1 - 0.004)], "glass_dirty", 20, (1, 1, 1), NEAR, smooth=False)
for i in range(6):
    prev = None
    for j in range(8):
        t = j / 7
        p = dir_of(60 * i) * (0.40 + 0.21 * math.sin(math.pi * t)) + Vector((0, L0 + (L1 - L0) * t, 0))
        if prev:
            s.tube(prev, p, 0.016, sides=6, mat="metal_rust", tint=(0.95, 0.8, 0.5), caps=False, lods=NEAR)
        prev = p
s.tube((0, L1, 0), (0, L1 + 0.10, 0), 0.40, 0.12, sides=20, mat="metal_rust")
lathe(s, [(0.02, L0 + 0.30)] + [(0.21 * math.sin(math.pi * t / 8), L0 + 0.70 - 0.40 * math.cos(math.pi * t / 8)) for t in range(1, 8)] + [(0.02, L0 + 1.10)], "lamp_glow", 16)
s.lamp((0, L0 + 0.7, 0), 46.0, 0xFFE9C4)

# Cúpula de cobre verde con costillas, sombrerete y pararrayos.
s.chunk("c04")
dome = [(2.30, GLASS + 0.06), (2.56, GLASS + 0.05), (2.58, GLASS + 0.12), (2.40, GLASS + 0.26), (2.16, GLASS + 0.52), (1.80, GLASS + 0.86), (1.36, GLASS + 1.16), (0.86, GLASS + 1.38), (0.36, GLASS + 1.50), (0.30, GLASS + 1.62)]
verdigris = lambda u, v, p: [c * (0.80 + 0.5 * fbm((p.x * 1.6, p.y * 0.8, p.z * 1.6), 4)) for c in COPPER]
lathe(s, dome, "metal_painted", 40, verdigris)
lathe(s, [(r - 0.06, y - 0.03) for r, y in dome[1:]], "timber_dark", 24, (0.8, 0.8, 0.8), NEAR, inside=True)
for i in range(10):
    for (r0, y0), (r1, y1) in zip(dome[2:8], dome[3:9]):
        d = dir_of(EXIT + 18 + 36 * i)
        s.tube(d * r0 + Vector((0, y0 + 0.01, 0)), d * r1 + Vector((0, y1 + 0.01, 0)), 0.030, sides=6, mat="metal_painted", tint=[c * 0.85 for c in COPPER], caps=False, lods=NEAR)
top = GLASS + 1.62
lathe(s, [(0.24, top - 0.05), (0.24, top + 0.10), (0.42, top + 0.14), (0.40, top + 0.24), (0.28, top + 0.42), (0.10, top + 0.52), (0.02, top + 0.54)], "metal_painted", 24, verdigris)
s.tube((0, top + 0.5, 0), (0, top + 1.9, 0), 0.018, 0.008, sides=6, mat="metal_rust")
# Veleta.
s.beam((-0.42, top + 1.25, 0.1), (0.46, top + 1.25, -0.1), 0.02, 0.03, "metal_rust")
s.poly([(-0.42, top + 1.12, 0.1), (-0.16, top + 1.2, 0.04), (-0.16, top + 1.3, 0.04), (-0.42, top + 1.40, 0.1)], (0, 0, -1), [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)], "metal_rust")
s.poly([(-0.42, top + 1.12, 0.1), (-0.16, top + 1.2, 0.04), (-0.16, top + 1.3, 0.04), (-0.42, top + 1.40, 0.1)], (0, 0, 1), [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)], "metal_rust")
s.solid((0, GLASS + 0.45, 0), (3.6, 0.7, 3.6))
s.pop()

# --- Casa del farero ----------------------------------------------------------------------------------------------------------
X0, X1, Z0, Z1, EAVE, RIDGE, HF, TH = -13.4, -4.8, 1.6, 7.4, 2.75, 4.75, 0.2, 0.34
MID = (Z0 + Z1) / 2


def gable(t):
    return EAVE + (RIDGE - EAVE) * (1 - abs(t - 0.5) * 2)


def masonry(a, b, holes, out, seed, peak=False):
    """Pared de ladrillo revocado de `a` a `b` (x, z): afuera descascarada, adentro con humedad, y los derrames de los huecos."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    n = Vector((d.z, 0, -d.x)) * out
    top = RIDGE if peak else EAVE

    def high(u, v):
        return v if v <= EAVE else EAVE + (v - EAVE) / (RIDGE - EAVE) * (gable(u / L) - EAVE)
    cols = merge([L * i / round(L / 0.24) for i in range(round(L / 0.24) + 1)], [c for h in holes for c in (h[0], h[2])])
    rows = merge([-0.25 + (top + 0.25) * i / round(top / 0.24) for i in range(round(top / 0.24) + 1)], sorted({c for h in holes for c in (h[1], h[3])} | ({EAVE} if peak else set())))
    free = lambda u, v: not any(h[0] < u < h[2] and h[1] < v < h[3] for h in holes)
    face = lambda k: (lambda u, v: a + d * u + n * (TH / 2 * k) + Vector((0, high(u, v), 0)))

    def bare(u, v):
        near = min([1.0] + [max(abs(u - (h[0] + h[2]) / 2) - (h[2] - h[0]) / 2, abs(v - (h[1] + h[3]) / 2) - (h[3] - h[1]) / 2) for h in holes])
        return fbm((u * 0.55 + seed, v * 0.7, seed * 3.1), 5) + 0.20 * max(0.0, 1 - v / 0.7) + 0.10 * max(0.0, 1 - max(near, 0) / 0.4) - 0.27

    def tone(u, v):
        k = 0.88 + 0.25 * fbm((u * 0.8, v * 0.5, seed), 3)
        low = max(0.0, 1 - v / 1.0) * 0.35
        g = max(0.0, fbm((u * 3.2, v * 0.12, seed + 5), 3)) * 0.7
        return (0.95 * k * (1 - low) * (1 - 0.25 * g), 0.94 * k * (1 - 0.8 * low) * (1 - 0.4 * g), 0.88 * k * (1 - low * 1.2) * (1 - 0.55 * g))
    peeled(s, face(1), lambda u, v: n, cols, rows, bare, lambda u, v: (u * UV + seed, high(u, v) * UV), "whitewash", "brick_red", tone, lambda u, v: (0.82, 0.80, 0.78), 0.025, free)
    surf(s, face(1), [L * i / 4 for i in range(5)], [-0.2, EAVE] + ([RIDGE] if peak else []), "whitewash", lambda u, v, p: tone(u, v), FAR, lambda u, v, p: (u * UV + seed, high(u, v) * UV), flip=out > 0, smooth=False)
    surf(s, face(-1), cols[::2] if not holes else cols, rows, "plaster_damp", lambda u, v, p: [c * 0.95 for c in tone(u, v)], NEAR, lambda u, v, p: (u * UV + seed, high(u, v) * UV), free, flip=out < 0, smooth=False)
    for h in holes:
        for u, sg in ((h[0], 1), (h[2], -1)):
            s.plane(a + d * u + n * (TH / 2) + Vector((0, h[1], 0)), -n * TH, (0, h[3] - h[1], 0), "plaster_damp", (0.72, 0.71, 0.67), NEAR, normal=d * sg)
        for v, sg in ((h[1], 1), (h[3], -1)):
            s.plane(a + d * h[0] + n * (TH / 2) + Vector((0, v, 0)), d * (h[2] - h[0]), -n * TH, "concrete_worn", (0.72, 0.71, 0.67), NEAR, normal=(0, sg, 0))
        c = a + d * ((h[0] + h[2]) / 2) + n * (TH / 2)
        w = h[2] - h[0] + 0.34
        s.beam(c - d * w / 2 + Vector((0, h[3] + 0.09, 0)), c + d * w / 2 + Vector((0, h[3] + 0.09, 0)), 0.10, 0.18, "timber_dark")
        if h[1] > HF + 0.3:
            s.beam(c - d * w / 2 + n * 0.03 + Vector((0, h[1] - 0.05, 0)), c + d * w / 2 + n * 0.03 + Vector((0, h[1] - 0.05, 0)), 0.18, 0.09, "concrete_mossy")
            p, q = a + d * h[0] + n * 0.04, a + d * h[2] + n * 0.04
            s.window((p.x, p.z), (q.x, q.z), h[1], h[3], cols=2, rows=3, broken=0.35)
            # Postigos: uno abierto y otro vencido.
            for u, sg in ((h[0], -1), (h[2], 1)):
                if R.random() < 0.25:
                    continue
                w2 = (h[2] - h[0]) / 2
                e = a + d * (u + sg * (w2 / 2 + 0.05)) + n * (TH / 2 + 0.035)
                drop = R.uniform(-0.04, 0.0)
                for t in range(3):
                    o = e + d * ((t - 1) * w2 / 3)
                    s.beam(o + Vector((0, h[1] + drop, 0)), o + Vector((0, h[3] + drop, 0)), w2 / 3 - 0.008 if abs(d.x) > 0.5 else 0.025, 0.025 if abs(d.x) > 0.5 else w2 / 3 - 0.008, "planks_weathered", (0.42, 0.58, 0.56), BOTH)
    s.wall_boxes(a, d, L, -0.1, EAVE, holes, TH)


s.chunk("c05")
s.box(((X0 + X1) / 2, HF / 2 - 0.15, MID), (X1 - X0 + 0.5, HF + 0.28, Z1 - Z0 + 0.5), "concrete_mossy", (0.80, 0.80, 0.76), BOTH, step=0.8, skip=("-y",))
s.solid(((X0 + X1) / 2, HF / 2 - 0.1, MID), (X1 - X0 + 0.5, HF + 0.2, Z1 - Z0 + 0.5))
for i in range(28):
    z = Z0 + 0.17 + (Z1 - Z0 - 0.34) * (i + 0.5) / 28
    s.box(((X0 + X1) / 2, HF + 0.005, z), (X1 - X0 - 0.3, 0.03, (Z1 - Z0 - 0.34) / 28 - 0.006), "planks_weathered", s.tint(0.16, 0.62), NEAR, step=1.4, skip=("-y",))
DOOR = (4.1, HF, 5.15, HF + 2.1)
masonry((X0, Z0), (X1, Z0), [(1.3, 1.05, 2.4, 2.2), DOOR, (6.3, 1.05, 7.4, 2.2)], 1, 1.7)
masonry((X0, Z1), (X1, Z1), [(5.6, 1.15, 6.6, 2.15)], -1, 5.2)
s.chunk("c06")
masonry((X0, Z0), (X0, Z1), [(2.3, 1.05, 3.4, 2.2)], -1, 9.4, True)
masonry((X1, Z0), (X1, Z1), [], 1, 13.9, True)
s.plank_door((X0 + DOOR[0] + 0.02, Z0 - 0.10), 1.0, 2.04, 2.0, y=HF + 0.02)
s.box((X0 + 4.62, 0.06, Z0 - 0.62), (1.7, 0.16, 0.75), "concrete_mossy", (0.82, 0.82, 0.78), BOTH, step=0.4)
s.solid((X0 + 4.62, 0.06, Z0 - 0.62), (1.7, 0.16, 0.75))
s.chunk("c07")
for k in range(7):
    x = X0 + 0.1 + (X1 - X0 - 0.2) * k / 6
    for z in (Z0 - 0.1, Z1 + 0.1):
        s.beam((x, EAVE + 0.02, z), (x, RIDGE - 0.02, MID), 0.08, 0.14, "timber_dark")
    s.beam((x, EAVE - 0.02, Z0 + 0.1), (x, EAVE - 0.02, Z1 - 0.1), 0.09, 0.15, "timber_dark", lods=NEAR)
for sz in (-1, 1):
    for k in range(4):
        t = k / 3.2
        s.beam((X0 - 0.3, RIDGE + 0.08 - (RIDGE - EAVE) * t, MID + sz * (Z1 - Z0) / 2 * t), (X1 + 0.3, RIDGE + 0.08 - (RIDGE - EAVE) * t, MID + sz * (Z1 - Z0) / 2 * t), 0.06, 0.07, "timber_dark", lods=NEAR)
fall, half, over = RIDGE - EAVE, (Z1 - Z0) / 2, 1.15
s.sheet_roof((X0 - 0.35, RIDGE + 0.14, MID), (X1 - X0 + 0.7, 0, 0), (0, -fall * over, -half * over), rust=0.75, length=2.1, skip=((7, 1),))
s.sheet_roof((X0 - 0.35, RIDGE + 0.14, MID), (X1 - X0 + 0.7, 0, 0), (0, -fall * over, half * over), rust=0.8, length=2.1, missing=0.05)
for i in range(4):
    x = X0 - 0.35 + (X1 - X0 + 0.7) * i / 4
    for sz in (-1, 1):
        s.sheet((x, RIDGE + 0.19, MID), (2.35, 0, 0), (0, -0.12, sz * 0.24), "corrugated_grey", s.tint(0.12, 0.8), wavy=False)
for x in (X0 - 0.37, X1 + 0.37):
    for sz in (-1, 1):
        s.beam((x, RIDGE + 0.08, MID), (x, RIDGE + 0.08 - fall * over, MID + sz * half * over), 0.03, 0.18, "planks_weathered")
for k in range(4):
    t = (k + 0.5) / 4
    for sz in (-1, 1):
        s.solid(((X0 + X1) / 2, RIDGE - fall * t + 0.05, MID + sz * half * t), (X1 - X0 + 0.6, 0.3, half / 4 + 0.05))
# Canaleta, bajada y chimenea.
s.tube((X0 - 0.3, EAVE - 0.18, Z0 - half * 0.15 - 0.06), (X1 + 0.3, EAVE - 0.24, Z0 - half * 0.15 - 0.06), 0.06, sides=8, mat="metal_rust")
s.tube((X1 + 0.15, EAVE - 0.24, Z0 - 0.35), (X1 + 0.15, 0.1, Z0 - 0.28), 0.045, sides=8, mat="metal_rust")
s.box((X1 - 1.5, RIDGE - 0.1, MID + 1.0), (0.72, 2.3, 0.62), "brick_red", (0.80, 0.78, 0.76), BOTH, step=0.4)
s.box((X1 - 1.5, RIDGE + 1.05, MID + 1.0), (0.86, 0.14, 0.76), "concrete_mossy", (0.8, 0.8, 0.75), BOTH)
s.tube((X1 - 1.5, RIDGE + 1.1, MID + 1.0), (X1 - 1.5, RIDGE + 1.55, MID + 1.0), 0.15, 0.12, sides=14, mat="metal_rust")
s.solid((X1 - 1.5, RIDGE + 0.5, MID + 1.0), (0.75, 1.6, 0.65))

# Adentro: catre, mesa con sillas, estufa con caño, repisa y perchero.
s.chunk("c08")
s.push(X0 + 1.0, HF, Z1 - 1.35)
for z in (-0.95, 0.95):
    for x in (-0.42, 0.42):
        s.tube((x, 0, z), (x, 0.92 if z > 0 else 0.7, z), 0.022, sides=8, mat="metal_rust", lods=NEAR)
    h = 0.92 if z > 0 else 0.7
    s.tube((-0.42, h, z), (0.42, h, z), 0.022, sides=8, mat="metal_rust", lods=NEAR)
    for q in range(1, 5):
        s.tube((-0.42 + q * 0.168, 0.32, z), (-0.42 + q * 0.168, h, z), 0.010, sides=6, mat="metal_rust", lods=NEAR)
for x in (-0.42, 0.42):
    s.beam((x, 0.33, -0.95), (x, 0.33, 0.95), 0.035, 0.05, "metal_rust", lods=NEAR)
puff = lambda w, h, l, y, z0, n: (lambda u, v: (math.copysign(abs(math.sin(u)) ** 0.5, math.sin(u)) * w * (1 + 0.03 * noise.noise((v * 5, u, n))), y + h * math.copysign(abs(math.cos(u)) ** 0.55, math.cos(u)) + 0.02 * noise.noise((v * 4, u * 1.5, n)), z0 + v * l))
ring = [2 * math.pi * i / 16 for i in range(17)]
surf(s, puff(0.43, 0.075, 0.94, 0.42, 0.0, 1), ring, [-1 + 2 * i / 8 for i in range(9)], "plaster_damp", (0.80, 0.72, 0.58), NEAR, lambda u, v, p: (p.x * 0.8, p.z * 0.8), flip=False)
surf(s, puff(0.45, 0.06, 0.52, 0.47, -0.36, 5), ring, [-1 + 2 * i / 6 for i in range(7)], "concrete_worn", (0.42, 0.26, 0.20), NEAR, lambda u, v, p: (p.x * 0.9, p.z * 0.9), flip=False)
surf(s, puff(0.30, 0.07, 0.17, 0.55, 0.70, 9), ring, [-1, -0.8, 0, 0.8, 1], "plaster_damp", (0.9, 0.86, 0.76), NEAR, lambda u, v, p: (p.x, p.z), flip=False)
s.solid((0, 0.28, 0), (0.92, 0.56, 1.96))
s.pop()
s.push(X0 + 3.6, HF, Z1 - 1.5, 0.12)
for i in range(5):
    s.box((0, 0.75, -0.32 + i * 0.16), (1.5, 0.04, 0.152), "planks_weathered", s.tint(0.12, 0.75), NEAR)
for x in (-0.66, 0.66):
    for z in (-0.31, 0.31):
        s.box((x, 0.365, z), (0.07, 0.73, 0.07), "timber_dark", lods=NEAR)
    s.box((x, 0.66, 0), (0.04, 0.12, 0.56), "timber_dark", lods=NEAR)
s.box((0, 0.66, -0.31), (1.26, 0.12, 0.03), "timber_dark", lods=NEAR)
s.tube((0.45, 0.77, 0.1), (0.45, 0.86, 0.1), 0.045, sides=12, mat="metal_painted", tint=(0.8, 0.8, 0.75), lods=NEAR)
s.tube((-0.1, 0.77, -0.05), (-0.1, 0.785, -0.05), 0.12, 0.14, sides=18, mat="metal_painted", tint=(0.85, 0.85, 0.8), lods=NEAR)
s.tube((-0.5, 0.77, 0.12), (-0.5, 0.99, 0.12), 0.04, sides=12, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
s.push(0.12, 0.775, 0.18, 0.4)
s.box((0, 0.012, 0), (0.42, 0.012, 0.30), "plaster_damp", (0.95, 0.9, 0.72), NEAR)
s.pop()
s.solid((0, 0.39, 0), (1.5, 0.78, 0.82))
s.pop()


def chair(x, z, yaw, fallen=False):
    s.push(x, HF + (0.22 if fallen else 0), z, yaw, math.pi / 2 if fallen else 0.0)
    s.box((0, 0.45, 0), (0.42, 0.035, 0.40), "planks_weathered", s.tint(0.1, 0.7), NEAR)
    for sx in (-0.18, 0.18):
        s.box((sx, 0.22, -0.17), (0.035, 0.44, 0.035), "timber_dark", lods=NEAR)
        s.box((sx, 0.46, 0.18), (0.035, 0.92, 0.035), "timber_dark", lods=NEAR)
    for y in (0.62, 0.76, 0.88):
        s.box((0, y, 0.18), (0.36, 0.07, 0.018), "timber_dark", lods=NEAR)
    s.pop()


chair(X0 + 3.5, Z1 - 2.55, math.pi + 0.3)
chair(X0 + 5.4, Z1 - 1.9, 1.1, True)
s.push(X1 - 1.5, HF, MID + 1.0)
s.box((0, 0.03, 0), (1.1, 0.06, 1.1), "brick_red", (0.6, 0.55, 0.52), NEAR)
for x in (-0.22, 0.22):
    for z in (-0.2, 0.2):
        s.tube((x, 0.06, z), (x, 0.24, z), 0.03, 0.022, sides=6, mat="metal_rust", tint=(0.5, 0.45, 0.42), lods=NEAR)
lathe(s, [(0.30, 0.22), (0.33, 0.26), (0.33, 0.34), (0.29, 0.38), (0.31, 0.62), (0.29, 0.86), (0.34, 0.90), (0.34, 0.95), (0.10, 0.98)], "metal_rust", 22, (0.50, 0.46, 0.44), NEAR)
s.box((0, 0.56, -0.31), (0.26, 0.24, 0.05), "metal_rust", (0.42, 0.38, 0.36), NEAR)
s.box((0, 0.56, -0.342), (0.15, 0.05, 0.012), "lamp_glow", (1, 0.55, 0.25), NEAR)
s.tube((0, 0.95, 0), (0, 3.6, 0), 0.075, sides=12, mat="metal_rust", tint=(0.6, 0.55, 0.52), lods=NEAR)
s.tube((0.02, 0.97, 0.0), (0.02, 1.13, 0.0), 0.11, 0.09, sides=14, mat="metal_painted", tint=(0.5, 0.6, 0.62), lods=NEAR)
s.solid((0, 0.5, 0), (0.68, 1.0, 0.68))
s.pop()
s.push(X1 - 0.36, HF, Z0 + 1.55)
for y in (0.55, 1.05, 1.55):
    s.box((0, y, 0), (0.30, 0.035, 1.7), "planks_weathered", s.tint(0.1, 0.7), NEAR)
for z in (-0.82, 0.82):
    s.box((0, 0.86, z), (0.30, 1.72, 0.04), "timber_dark", lods=NEAR)
for k in range(13):
    y = (0.57, 1.07, 1.57)[k % 3]
    z = -0.7 + 0.112 * k
    if k % 5 == 1:
        s.box((0, y + 0.10, z), (0.2, 0.2, 0.07), "timber_dark", (0.8, 0.45, 0.35), NEAR)
    else:
        s.tube((R.uniform(-0.05, 0.05), y, z), (0, y + R.uniform(0.1, 0.2), z), R.uniform(0.035, 0.05), sides=10, mat=R.choice(["metal_rust", "metal_painted", "glass_dirty"]), tint=s.tint(0.3, 0.75), lods=NEAR)
s.solid((0, 0.86, 0), (0.32, 1.72, 1.7))
s.pop()
s.lantern(X0 + 3.9, 2.12, MID, reach=11.0)
s.lantern(X0 + 5.75, 2.35, Z0 - 0.55, arm=(0.0, 0.42), reach=13.0)

# --- Tanque de agua sobre pilares ----------------------------------------------------------------------------------------------
s.chunk("c09")
s.push(-2.4, 0, 9.4, 0.2)
for x in (-0.75, 0.75):
    for z in (-0.75, 0.75):
        s.box((x, 0.42, z), (0.38, 1.16, 0.38), "brick_red", (0.72, 0.70, 0.68), BOTH, step=0.4)
for i in range(7):
    s.box((-0.99 + i * 0.33, 1.05, 0), (0.30, 0.10, 2.3), "timber_dark", lods=BOTH)
wave = []
for i in range(41):
    wave.append((1.10 + 0.018 * math.cos(i * math.pi), 1.10 + 2.0 * i / 40))
lathe(s, wave, "corrugated_rust", 36, stained, NEAR)
s.tube((0, 1.10, 0), (0, 3.10, 0), 1.10, sides=20, mat="corrugated_rust", tint=(0.85, 0.8, 0.74), lods=FAR)
lathe(s, [(1.17, 3.08), (1.18, 3.14), (0.6, 3.36), (0.14, 3.50), (0.02, 3.52)], "metal_rust", 32, (0.86, 0.82, 0.78))
for y in (1.5, 2.1, 2.7):
    s.tube((0, y - 0.02, 0), (0, y + 0.02, 0), 1.13, sides=36, mat="metal_rust", caps=False, lods=NEAR)
s.tube((0, 1.25, -1.1), (0, 1.25, -1.34), 0.035, sides=8, mat="metal_rust", lods=NEAR)
s.tube((0, 1.25, -1.34), (0, 0.55, -1.34), 0.03, sides=8, mat="metal_rust", lods=NEAR)
s.solid((0, 1.6, 0), (2.1, 3.4, 2.1))
s.pop()

# --- Galpón de combustible -------------------------------------------------------------------------------------------------------
s.chunk("c10")
s.push(13.2, 0, -3.6, 0.62)
s.box((0, -0.02, 0), (3.9, 0.26, 3.2), "concrete_worn", (0.8, 0.8, 0.78), BOTH, step=0.7, skip=("-y",))
s.solid((0, 0.0, 0), (3.9, 0.22, 3.2))
s.sheet_wall((-1.8, -1.45), (1.8, -1.45), 0.1, 2.55, holes=[(1.2, 0, 2.35, 2.1)], out=1, rust=0.7)
s.sheet_wall((-1.8, 1.45), (1.8, 1.45), 0.1, 2.05, out=-1, rust=0.75, missing=0.06)
s.sheet_wall((-1.8, -1.45), (-1.8, 1.45), 0.1, 2.05, out=-1, rust=0.6, top=lambda t: 2.55 - 0.5 * t)
s.sheet_wall((1.8, -1.45), (1.8, 1.45), 0.1, 2.05, out=1, rust=0.7, top=lambda t: 2.55 - 0.5 * t)
s.plank_door((-0.58, -1.52), 1.1, 1.98, 2.2, y=0.12)
s.sheet_roof((-2.1, 2.72, -1.8), (4.2, 0, 0), (0, -0.62, 3.6), rust=0.8, length=1.9)
s.solid((0, 2.42, 0), (4.1, 0.28, 3.4))
for x, z in ((-1.3, 0.9), (-0.65, 1.0), (1.3, 0.95)):
    s.drum(x, z, y=0.11, mat="metal_rust" if x > 0 else "metal_painted", tint=(0.7, 0.36, 0.26) if x < -1 else (0.5, 0.56, 0.42))
s.box((1.35, 0.42, -0.3), (0.6, 0.62, 0.9), "planks_weathered", s.tint(0.1, 0.7), NEAR, solid=True)
for k in range(3):
    s.tube((1.3, 0.73, -0.58 + k * 0.27), (1.3, 0.98, -0.58 + k * 0.27), 0.10, sides=12, mat="metal_painted", tint=s.tint(0.3, 0.7), lods=NEAR)
s.pop()
for x, z, lying in ((10.6, -5.4, None), (10.2, -4.7, None), (15.8, -1.7, 1.1), (9.2, 1.4, None)):
    s.drum(x, z, lying=lying, mat=R.choice(["metal_rust", "metal_painted"]), tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6)]))

# --- Bote dado vuelta, sogas y boyas ------------------------------------------------------------------------------------------------
s.chunk("c11")
s.push(-8.6, 0.30, -6.4, 0.55, roll=0.05)
LEN, BEAM, DEEP = 4.7, 0.86, 0.66
wide = lambda u: BEAM * (min(1.0, 0.66 + 1.4 * u) if u < 0.25 else (1 - max(0.0, (u - 0.42) / 0.58) ** 2.3)) + 0.015
tall = lambda u: DEEP * (0.86 + 0.14 * math.sin(u * math.pi)) + 0.18 * max(0.0, u - 0.6)
flat = lambda t: (t ** 0.62, 1 - t ** 2.6)
PLANKS = 7
for sg in (-1, 1):
    for j in range(PLANKS):
        t0, t1 = j / PLANKS, (j + 1) / PLANKS + 0.02
        tone = s.tint(0.10)
        colour = (0.62, 0.30, 0.22) if j < 5 else (0.72, 0.80, 0.80)

        def strake(u, t):
            w, h = flat(min(t, 1.0))
            lap = 0.014 * (t - t0) / (t1 - t0)
            return ((u - 0.5) * LEN, h * tall(u) + lap, sg * (w * wide(u) + lap))
        surf(s, strake, [i / 16 for i in range(17)], [t0, (t0 + t1) / 2, t1], "planks_weathered",
             lambda u, t, p: [c * q * (0.82 + 0.4 * fbm((p.x * 1.4, p.z * 3, j), 3)) for c, q in zip(colour, tone)], BOTH, lambda u, t, p: (t * 0.5 + j * 0.13, p.x * UV), flip=sg < 0)
        surf(s, lambda u, t: Vector(strake(u, t)) * 0.97, [i / 6 for i in range(7)], [t0, t1], "timber_dark", (0.7, 0.68, 0.64), NEAR, lambda u, t, p: (t * 0.5, p.x * UV), flip=sg > 0)
stern = [strake for strake in [(-LEN / 2 + 0.01, flat(t)[1] * tall(0), flat(t)[0] * wide(0)) for t in [i / 8 for i in range(9)]]]
hull = stern + [(x, y, -z) for x, y, z in reversed(stern[1:])]
s.poly(hull, (-1, 0, 0), [(z * UV, y * UV) for _, y, z in hull], "planks_weathered", (0.62, 0.68, 0.68))
prev = None
for i in range(13):
    u = i / 12
    p = Vector(((u - 0.5) * LEN, tall(u) + 0.02, 0))
    if prev:
        s.beam(prev, p, 0.05, 0.09, "timber_dark")
    prev = p
for sg in (-1, 1):
    prev = None
    for i in range(13):
        u = i / 12
        p = Vector(((u - 0.5) * LEN, 0.01, sg * (wide(u) + 0.03)))
        if prev:
            s.beam(prev, p, 0.05, 0.07, "planks_weathered", (0.55, 0.62, 0.62))
        prev = p
s.solid((-0.3, 0.25, 0), (3.9, 0.95, 1.5))
s.solid((1.75, 0.25, 0), (1.1, 0.9, 0.8))
s.pop()
for dx in (-1.3, 1.1):
    s.push(-8.6, 0, -6.4, 0.55)
    s.box((dx, 0.14, 0), (0.2, 0.34, 1.9), "timber_dark", lods=BOTH)
    s.pop()
s.push(-8.6, 0, -6.4, 0.55)
s.beam((-1.9, 0.04, -1.35), (1.3, 0.05, -1.25), 0.10, 0.03, "planks_weathered")
s.beam((-1.6, 0.05, -1.55), (1.5, 0.04, -1.42), 0.05, 0.05, "planks_weathered")
s.pop()
coil(s, -5.6, 0.0, -5.2)
coil(s, -4.6, 0.0, 0.7, 0.28, 5)
coil(s, 2.0, 0.08, -0.4, 0.26, 4)
buoy(s, -5.3, 0, -7.4, 0.44, (0.74, 0.24, 0.15), 0.6, 0.8)
buoy(s, -4.4, 0, -6.7, 0.36, (0.80, 0.72, 0.42), -0.8, 2.1)
buoy(s, 1.0, 0, 9.2, 0.42, (0.74, 0.24, 0.15), 0.9, 4.0)
for k in range(4):
    # Nasas de red: aros de caño y listones.
    s.push(-11.7 + 0.85 * (k % 2) + 0.2 * (k // 2), 0.42 * (k // 2) * 1.0, -3.6 + 0.1 * k, 0.1 * k)
    for y in (0.02, 0.38):
        for a, b in (((-0.38, -0.26), (0.38, -0.26)), ((0.38, -0.26), (0.38, 0.26)), ((0.38, 0.26), (-0.38, 0.26)), ((-0.38, 0.26), (-0.38, -0.26))):
            s.beam((a[0], y, a[1]), (b[0], y, b[1]), 0.03, 0.03, "timber_dark", lods=BOTH if k < 2 else BOTH)
    for q in range(9):
        x = -0.38 + 0.095 * q
        for z in (-0.26, 0.26):
            s.beam((x, 0.02, z), (x, 0.38, z), 0.012, 0.03, "planks_weathered", lods=NEAR)
        s.beam((x, 0.39, -0.26), (x, 0.39, 0.26), 0.03, 0.012, "planks_weathered", lods=NEAR)
    s.solid((0, 0.2, 0), (0.8, 0.42, 0.56))
    s.pop()

# --- Muro de piedra seca y senda de lajas ---------------------------------------------------------------------------------------------
for part, (a0, a1) in enumerate(((20, 82), (96, 158), (202, 262), (274, 338))):
    s.chunk(f"c{12 + part}")
    n = round(math.radians(a1 - a0) * 17.6 / 1.6)
    for i in range(n):
        m = a0 + (a1 - a0) * (i + 0.5) / n
        tall_here = 0.92 - 0.75 * max(0.0, noise.noise((m * 0.09, part * 3.0, 1.0)) * 2.4 - 0.35)
        tall_here = min(0.92, tall_here) * (0.55 if i in (0, n - 1) else 1.0)
        c = dir_of(m) * 17.6
        s.push(c.x, 0, c.z, -math.radians(m))
        y = -0.22
        while y < tall_here - 0.08:
            h = R.uniform(0.20, 0.30)
            x = -0.8 + R.uniform(-0.1, 0.1)
            while x < 0.78:
                w = R.uniform(0.34, 0.72)
                deep = 0.62 - 0.18 * max(y, 0)
                stone(s, (x + w / 2, y + h / 2, R.uniform(-0.05, 0.05)), (w * 1.06, h * 1.12, deep * R.uniform(0.9, 1.08)), tint=s.tint(0.20, 0.88), cuts=1, rough=0.12, yaw=R.uniform(-0.06, 0.06))
                x += w
            y += h
        if tall_here > 0.3:
            s.box((0, tall_here / 2 - 0.1, 0), (1.66, tall_here + 0.1, 0.52), "rock_quarry", s.tint(0.1, 0.8), FAR)
            s.solid((0, tall_here / 2 - 0.1, 0), (1.66, tall_here + 0.15, 0.6))
        if R.random() < 0.6:
            stone(s, (R.uniform(-0.6, 0.6), 0.05, R.choice([-1, 1]) * R.uniform(0.6, 1.1)), (R.uniform(0.25, 0.5), 0.26, R.uniform(0.25, 0.4)), cuts=1, yaw=R.uniform(0, 3))
        s.pop()
s.chunk("c16")
for i in range(30):
    t = i / 29
    p = Vector((0.6, 0, -19)).lerp(Vector((TX, 0, TZ - 5.0)), t) if i % 3 else Vector((0.6, 0, -13)).lerp(Vector((-8.8, 0, 0.4)), t)
    stone(s, (p.x + R.uniform(-0.35, 0.35), -0.035, p.z), (R.uniform(0.6, 1.0), 0.16, R.uniform(0.45, 0.75)), tint=s.tint(0.12, 0.82), lods=NEAR, cuts=1, rough=0.07, yaw=R.uniform(0, 3))
for sx in (-1, 1):
    # Pilares de la entrada; un portón vencido.
    s.box((0.6 + sx * 1.9, 0.55, -17.6), (0.62, 1.7, 0.62), "whitewash", (0.80, 0.80, 0.74), BOTH, step=0.4)
    s.box((0.6 + sx * 1.9, 1.45, -17.6), (0.78, 0.14, 0.78), "concrete_mossy", (0.85, 0.85, 0.8), BOTH)
    s.solid((0.6 + sx * 1.9, 0.6, -17.6), (0.7, 1.8, 0.7))
s.push(-0.95, 0.10, -17.75, -2.0, roll=-0.05)
for y in (0.12, 0.48, 0.90):
    s.beam((0, y, 0), (1.45, y, 0), 0.03, 0.10, "planks_weathered", (0.7, 0.78, 0.76))
for x in (0.04, 1.40):
    s.beam((x, 0, 0), (x, 1.0, 0), 0.10, 0.03, "planks_weathered", (0.7, 0.78, 0.76))
s.beam((0.06, 0.14, 0.02), (1.38, 0.88, 0.02), 0.03, 0.09, "planks_weathered")
s.solid((0.72, 0.5, 0), (1.45, 1.0, 0.1))
s.pop()
# Mástil de señales.
s.push(11.4, 0, 8.6)
s.tube((0, -0.4, 0), (0, 7.6, 0), 0.085, 0.05, sides=12, mat="planks_weathered", tint=(0.9, 0.9, 0.86), rows=5)
s.beam((-1.3, 5.6, 0), (1.3, 5.6, 0), 0.07, 0.07, "planks_weathered")
for sx in (-1, 1):
    s.tube((sx * 1.25, 5.6, 0), (0, 7.3, 0), 0.008, sides=4, mat="metal_rust", caps=False, lods=NEAR)
    s.tube((sx * 2.4, 0, 1.2), (0, 5.4, 0), 0.008, sides=4, mat="metal_rust", caps=False, lods=NEAR)
s.solid((0, 3.5, 0), (0.2, 7.6, 0.2))
s.pop()

# La tarjeta verde, sobre los papeles de la mesa; un fusible, en un tambor del galpon de combustible.
s.push(X0 + 3.6, HF, Z1 - 1.5, 0.12)
s.fixture(PICKUP, GREEN, (0.16, 0.795, 0.17), 0.5)
s.pop()
s.push(13.2, 0, -3.6, 0.62)
s.fixture(PICKUP, LOOSE_FUSE, (-0.65, 0.995, 1.0), 0.6)
s.pop()

s.spot((X0 + 1.0, HF + 0.02, Z0 + 0.85), 0.0)
s.spot((X1 - 3.4, HF + 0.02, Z1 - 0.65), 0.0)
p = dir_of(60) * 2.70 + Vector((TX, B, TZ))
s.spot(p, -math.radians(60))
s.spot((-6.3, 0.0, -9.6), 0.9)
s.spot((11.6, 0.0, 0.3), 1.2)
s.spot((-5.0, 0.0, 10.2), 0.1)
s.spot((7.6, 0.0, 9.6), 0.5)
s.save(OUT, DATA, "faro")
