"""Faro abandonado: torre de mampostería pintada con escalera caracol hasta el balcón y otra de hierro hasta la linterna, casa del
farero, casa de máquinas, cobertizo de botes con altillo, mirador de piedra sobre una bóveda, aljibe, grúa y muro de piedra.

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
from parts_road import PAINT, block, cable, crate, generator, letters, masonry as rendered, pallet, ring as hoop, skin, stretch, table, tyres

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

# Choque del muro: anillos de cajas de 20° (alineados a las 7 ventanas), del interior al revoque.
LEVELS = [(-0.1, FL + DOOR_H), (FL + DOOR_H, 6.5), (6.5, 11.0), (11.0, 15.2), (15.2, B - 0.1)]
for j, (y0, y1) in enumerate(LEVELS):
    r = out_r((y0 + y1) / 2)
    seg_w = 2 * r * math.tan(math.pi / 18)
    for i in range(18):
        if j == 0 and i in (0, 1, 17):
            continue
        deg = (20 * i) % 360
        wins = sorted([(max(y0, wy - 0.5), min(y1, wy + 0.5)) for wa, wy in WINDOWS if wa % 360 == deg and min(y1, wy + 0.5) > max(y0, wy - 0.5)])
        s.push(yaw=-math.radians(20 * i))
        cur = y0
        for w0, w1 in wins:
            if w0 - cur > 0.02:
                s.solid((0, (cur + w0) / 2, -(IN + r) / 2), (seg_w, w0 - cur, r - IN))
            pier = (seg_w - 0.6) / 2
            if pier > 0.04:
                for sx in (-1, 1):
                    s.solid((sx * (0.3 + pier / 2), (w0 + w1) / 2, -(IN + r) / 2), (pier, w1 - w0, r - IN))
            s.solid((0, (w0 + w1) / 2, -(IN + r) / 2), (0.6, w1 - w0, r - IN), open=True)
            cur = w1
        if y1 - cur > 0.02:
            s.solid((0, (cur + y1) / 2, -(IN + r) / 2), (seg_w, y1 - cur, r - IN))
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
s.solid((0, B + 0.5, -1.3), (0.06, 1.0, 1.4), open=True)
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
    s.solid((0, B + 0.56, -RAIL), (1.06, 1.12, 0.08), open=True)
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
        s.solid((0, B + 0.45, -APO), (2 * half + 0.05, 0.90, 0.14))
        s.solid((0, (B + 0.90 + GLASS - 0.06) / 2, -APO), (2 * half + 0.05, GLASS - 0.06 - (B + 0.90), 0.14), open=True)
        s.solid((0, GLASS + 0.02, -APO), (2 * half + 0.05, 0.16, 0.14))
    s.pop()
# Hoja de hierro de la salida al balcón, abierta contra los vidrios.
s.push(yaw=-math.radians(EXIT))
s.pop()
s.push(yaw=-math.radians(EXIT + 36))
s.push(-0.66, B + 0.02, -APO - 0.15, 0.0)
s.box((0.5, 1.02, 0), (0.98, 2.04, 0.045), "metal_painted", (0.55, 0.60, 0.56), BOTH, step=0.4)
for yy in (0.12, 1.02, 1.92):
    s.box((0.5, yy, -0.03), (0.96, 0.08, 0.03), "metal_rust", lods=NEAR)
s.tube((0.9, 1.0, -0.09), (0.9, 1.16, -0.09), 0.014, sides=6, mat="metal_rust", lods=NEAR)
s.solid((0.5, 1.02, 0), (0.98, 2.04, 0.07))
s.pop()
s.pop()
# La máquina de relojería que hacía girar la lente: tambor con su cable, engranajes y manivela.
s.tube((0, B + 0.9, 0), (0, B + 1.0, 0), 0.62, sides=20, mat="metal_rust")
for sg in (-1, 1):
    s.box((0, B + 1.36, sg * 0.30), (0.66, 0.74, 0.04), "metal_painted", (0.40, 0.50, 0.44), BOTH, step=0.5)
s.tube((0.06, B + 1.32, -0.26), (0.06, B + 1.32, 0.26), 0.20, sides=16, mat="planks_weathered", tint=(0.8, 0.72, 0.6), lods=NEAR)
for k in range(7):
    s.tube((0.06, B + 1.32, -0.22 + 0.065 * k), (0.06, B + 1.32, -0.18 + 0.065 * k), 0.215, sides=14, mat="metal_rust", tint=(0.5, 0.46, 0.42), lods=NEAR)
for x, y, rr, z in ((0.06, 1.32, 0.25, -0.345), (-0.20, 1.55, 0.13, -0.345), (0.24, 1.58, 0.10, -0.35)):
    s.tube((x, B + y, z), (x, B + y, z - 0.03), rr, sides=18, mat="metal_rust", tint=(0.95, 0.78, 0.42), lods=NEAR)
    for k in range(18):
        a = k * math.pi / 9
        s.box((x + math.cos(a) * (rr + 0.012), B + y + math.sin(a) * (rr + 0.012), z - 0.015), (0.022, 0.022, 0.028), "metal_rust", (0.9, 0.74, 0.4), NEAR)
s.beam((0.06, B + 1.32, 0.34), (0.32, B + 1.12, 0.36), 0.03, 0.04, "metal_rust", lods=NEAR)
s.tube((0.32, B + 1.12, 0.34), (0.32, B + 1.12, 0.50), 0.022, sides=6, mat="timber_dark", lods=NEAR)
s.tube((0, B + 1.7, 0), (0, GLASS + 0.2, 0), 0.05, sides=8, mat="metal_rust")
s.solid((0, B + 1.35, 0), (0.7, 0.9, 0.7))

# --- La linterna: por afuera, una escalera de hierro pegada al muro sube del balcón a la galería de arriba ----------------------------
s.chunk("c17")
UP, STEP_UP, WIDE_DEG, FOOT = 3.05, 8, 6.3, 220.0
U = B + UP
HEAD = FOOT - STEP_UP * WIDE_DEG
OUTER, GAP = 3.18, 252.0 - 360.0
slab = lambda r0, r1, a0, a1, y0, y1, n, lods=BOTH: [
    (surf(s, lambda u, q: dir_of(u) * q + Vector((0, y, 0)), [a0 + (a1 - a0) * i / n for i in range(n + 1)], [r0, r1], "metal_rust", (0.66, 0.60, 0.55) if up else (0.42, 0.38, 0.35), lods, lambda u, q, p: (p.x * UV, p.z * UV), flip=not up, smooth=False))
    for y, up in ((y1, True), (y0, False))] + [
    (surf(s, lambda u, q: dir_of(u) * r1 + Vector((0, q, 0)), [a0 + (a1 - a0) * i / n for i in range(n + 1)], [y0, y1], "metal_rust", (0.6, 0.55, 0.5), lods, lambda u, q, p: (u * 0.03, q * UV), flip=True, smooth=False))]
slab(0.02, 2.24, 0, 360, U - 0.14, U, 20)
slab(2.24, OUTER, GAP, HEAD, U - 0.14, U, 20)
for i in range(12):
    s.push(yaw=-math.radians(15 * i))
    s.solid((0, U - 0.07, 0), (0.62, 0.14, 4.46))
    s.pop()
n = 18
for i in range(n):
    a = GAP + (HEAD - GAP) * (i + 0.5) / n
    s.push(yaw=-math.radians(a))
    s.solid((0, U - 0.07, -(2.15 + OUTER) / 2), (2 * OUTER * math.tan(math.radians((HEAD - GAP) / n / 2)) + 0.02, 0.14, OUTER - 2.15))
    s.beam((0, U - 0.16, -2.2), (0, U - 0.16, -OUTER + 0.04), 0.05, 0.10, "metal_rust", lods=NEAR)
    s.beam((0, U - 0.85, -2.2), (0, U - 0.18, -OUTER + 0.1), 0.04, 0.05, "metal_rust", lods=BOTH if i % 2 else NEAR)
    s.pop()
high = lambda h: Vector((0, U + h, 0))
for i in range(n):
    a0, a1 = GAP + (HEAD - GAP) * i / n, GAP + (HEAD - GAP) * (i + 1) / n
    p0, p1 = dir_of(a0) * (OUTER - 0.05), dir_of(a1) * (OUTER - 0.05)
    s.tube(p0 + high(0), p0 + high(1.06), 0.024, sides=6, mat="metal_rust", caps=False)
    for h in (1.05, 0.70, 0.35):
        if (i, h) not in ((5, 0.70), (12, 0.35)):
            s.tube(p0 + high(h), p1 + high(h), 0.022 if h > 1 else 0.013, sides=6, mat="metal_rust", caps=False, lods=BOTH if h > 1 else NEAR)
    s.push(yaw=-math.radians((a0 + a1) / 2))
    s.solid((0, U + 0.54, -(OUTER - 0.05)), ((p1 - p0).length + 0.02, 1.08, 0.06), open=True)
    s.pop()
# Cierre de la galería, del lado del hueco.
e0, e1 = dir_of(GAP) * 2.24, dir_of(GAP) * (OUTER - 0.05)
for h in (1.05, 0.55):
    s.tube(e0 + high(h), e1 + high(h), 0.02, sides=6, mat="metal_rust", caps=False)
s.push(yaw=-math.radians(GAP))
s.solid((0, U + 0.54, -(2.24 + OUTER) / 2), (0.06, 1.08, OUTER - 2.24), open=True)
s.pop()
for k in range(STEP_UP):
    a = FOOT - WIDE_DEG * (k + 0.5)
    yt = B + UP * (k + 1) / STEP_UP
    wedge(a, WIDE_DEG / 2 + 0.6, 2.22, 3.12, yt - 0.05, yt, "metal_rust", s.tint(0.06, 0.78), BOTH, 1)
    s.push(yaw=-math.radians(a))
    s.solid((0, yt - 0.11, -2.67), (0.31, 0.22, 0.92))
    if k % 2 == 0:
        s.solid((-0.17, yt + 0.66, -3.15), (0.68, 1.32, 0.05), open=True)
    s.pop()
    p = dir_of(a) * 3.14
    s.tube(p + Vector((0, yt - 0.12, 0)), p + Vector((0, yt + 1.0, 0)), 0.018, sides=5, mat="metal_rust", caps=False, lods=NEAR)
for r0 in (2.26, 3.12):
    prev = None
    for k in range(STEP_UP + 1):
        q = dir_of(FOOT - WIDE_DEG * k) * r0 + Vector((0, B + UP * max(0.15, k - 0.2) / STEP_UP, 0))
        if prev:
            s.beam(prev, q, 0.035, 0.16, "metal_rust", (0.62, 0.56, 0.5), BOTH)
            if r0 > 3:
                for h, rr in ((1.05, 0.022), (0.55, 0.013)):
                    s.tube(prev + Vector((0, h, 0)), q + Vector((0, h, 0)), rr, sides=6, mat="metal_rust", caps=False, lods=BOTH if h > 1 else NEAR)
        prev = q

# Los vidrios de la linterna y su puerta.
s.chunk("c18")
CROWN, WAY = U + 2.75, 7
for i in range(10):
    a = EXIT + 36 * i
    c = dir_of(a + 18) * corner
    s.tube(c + Vector((0, U, 0)), c + Vector((0, CROWN + 0.05, 0)), 0.055, sides=10, mat="metal_rust", tint=(0.9, 0.86, 0.82))
    s.push(yaw=-math.radians(a))
    half = APO * math.tan(math.pi / 10)
    s.box((0, CROWN + 0.02, -APO), (2 * half, 0.16, 0.14), "metal_rust", (0.85, 0.82, 0.8), BOTH)
    if i != WAY:
        s.box((0, U + 0.30, -APO), (2 * half, 0.60, 0.08), "metal_painted", (0.92, 0.88, 0.80), BOTH, step=0.5)
        s.box((0, U + 0.63, -APO), (2 * half, 0.06, 0.16), "metal_rust", (0.9, 0.86, 0.82), BOTH)
        s.window((-half + 0.04, -APO), (half - 0.04, -APO), U + 0.66, CROWN - 0.05, cols=2, rows=4, broken=0.30, mat="metal_rust")
        s.solid((0, U + 0.33, -APO), (2 * half + 0.05, 0.66, 0.10))
        s.solid((0, (U + 0.66 + CROWN - 0.06) / 2, -APO), (2 * half + 0.05, CROWN - 0.06 - (U + 0.66), 0.10), open=True)
        s.solid((0, CROWN + 0.02, -APO), (2 * half + 0.05, 0.16, 0.14))
    s.pop()
s.push(yaw=-math.radians(EXIT + 36 * (WAY + 1)))
s.push(-0.60, U + 0.02, -APO - 0.13, 0.0)
s.box((0.45, 1.02, 0), (0.88, 2.04, 0.04), "metal_painted", (0.55, 0.60, 0.56), BOTH, step=0.5)
s.box((0.45, 1.42, -0.025), (0.60, 0.9, 0.012), "glass_dirty", (1, 1, 1), NEAR)
s.solid((0.45, 1.02, 0), (0.88, 2.04, 0.06))
s.pop()
s.pop()
# La gran lente: anillos de prisma alrededor del foco, en su armazón de bronce, sobre el carro que giraba.
BRASS = (0.98, 0.80, 0.44)
L0, L1 = U + 0.55, U + 2.35
s.tube((0, U, 0), (0, U + 0.30, 0), 0.34, 0.28, sides=16, mat="metal_painted", tint=(0.40, 0.50, 0.44))
s.tube((0, U + 0.30, 0), (0, U + 0.42, 0), 0.60, sides=24, mat="metal_rust", tint=BRASS)
s.tube((0, U + 0.42, 0), (0, L0, 0), 0.50, 0.56, sides=24, mat="metal_rust", tint=(0.6, 0.56, 0.5))
belly = lambda t: 0.40 + 0.27 * math.sin(math.pi * t) ** 0.8
for j in range(17):
    if 7 <= j <= 9:
        continue
    y0, y1 = L0 + (L1 - L0) * j / 17, L0 + (L1 - L0) * (j + 1) / 17
    rr = belly((j + 0.5) / 17)
    lathe(s, [(rr - 0.05, y0 + 0.006), (rr + 0.045, (y0 + y1) / 2), (rr - 0.05, y1 - 0.006)], "glass_dirty", 24, (1, 1, 1), NEAR, smooth=False)
for i in range(8):
    d = dir_of(45 * i + 10)
    side = Vector((-d.z, 0, d.x))
    prev = None
    for j in range(9):
        t = j / 8
        q = d * (belly(t) + 0.055) + Vector((0, L0 + (L1 - L0) * t, 0))
        if prev:
            s.tube(prev, q, 0.018, sides=6, mat="metal_rust", tint=BRASS, caps=False, lods=NEAR)
        prev = q
    # Ojo de buey: lente redonda con sus aros.
    c = dir_of(45 * i + 32.5) * 0.70 + Vector((0, (L0 + L1) / 2, 0))
    out = dir_of(45 * i + 32.5)
    if i == 5:
        continue
    for rr, k in ((0.22, 0.0), (0.15, 0.03), (0.08, 0.05)):
        s.tube(c + out * (k - 0.03), c + out * k, rr, rr * 0.86, sides=14, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)
    side = Vector((-out.z, 0, out.x))
    for k in range(12):
        q0, q1 = [c + side * math.cos(w) * 0.235 + Vector((0, math.sin(w) * 0.235, 0)) for w in (k * math.pi / 6, (k + 1) * math.pi / 6)]
        s.tube(q0, q1, 0.016, sides=5, mat="metal_rust", tint=BRASS, caps=False, lods=NEAR)
s.tube((0, L0, 0), (0, L1, 0), 0.56, sides=16, mat="glass_dirty", tint=(1, 1, 1), caps=False, lods=FAR)
s.tube((0, L1, 0), (0, L1 + 0.12, 0), 0.44, 0.14, sides=20, mat="metal_rust", tint=BRASS)
lathe(s, [(0.02, L0 + 0.45)] + [(0.22 * math.sin(math.pi * t / 8), (L0 + L1) / 2 - 0.42 * math.cos(math.pi * t / 8)) for t in range(1, 8)] + [(0.02, L1 - 0.45)], "lamp_glow", 16)
for turn in (0, math.pi / 4):
    s.push(yaw=turn)
    s.solid((0, (U + L1) / 2, 0), (1.12, L1 - U, 1.12))
    s.pop()
s.lamp((0, (L0 + L1) / 2, 0), 46.0, 0xFFE9C4)
# Lo que quedó del último que subió.
q = dir_of(30) * 1.55
s.push(q.x, U, q.z, -math.radians(30))
s.box((0, 0.05, 0), (0.62, 0.09, 1.0), "canvas_worn", (0.55, 0.50, 0.38), BOTH)
s.pop()
q = dir_of(75) * 1.75
s.tube(q + high(0), q + high(0.22), 0.05, sides=8, mat="glass_dirty", tint=(1, 1, 1), lods=NEAR)

# Cúpula de cobre verde con costillas, sombrerete y pararrayos.
s.chunk("c04")
GLASS = CROWN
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
    if peak:
        yaw = math.atan2(-d.z, d.x)
        for k in range(4):
            y0_g, y1_g = EAVE + (RIDGE - EAVE) * k / 4, EAVE + (RIDGE - EAVE) * (k + 1) / 4
            w_g = L * (1 - (k + 0.5) / 4)
            c = a + d * (L / 2)
            s.solid((c.x, (y0_g + y1_g) / 2, c.z), (w_g, y1_g - y0_g, TH), yaw)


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
for x in (-0.75, 0.75):
    for z in (-0.75, 0.75):
        s.solid((x, 0.42, z), (0.38, 1.16, 0.38))
s.solid((0, 2.15, 0), (2.1, 2.3, 2.1))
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
             lambda u, t, p: [c * q * (0.82 + 0.4 * fbm((p.x * 1.4, p.z * 3, j), 3)) for c, q in zip(colour, tone)], BOTH, lambda u, t, p: (t * 0.5 + j * 0.13, p.x * UV), flip=sg > 0)
        surf(s, lambda u, t: Vector(strake(u, t)) * 0.97, [i / 6 for i in range(7)], [t0, t1], "timber_dark", (0.7, 0.68, 0.64), NEAR, lambda u, t, p: (t * 0.5, p.x * UV), flip=sg < 0)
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
for part, (a0, a1) in enumerate(((20, 82), (96, 158), (208, 262), (274, 338))):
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
s.solid((0.72, 0.5, 0), (1.45, 1.0, 0.1), open=True)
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

# --- Casa de máquinas -----------------------------------------------------------------------------------------------------------------------
s.chunk("c19")
s.push(6.5, 0, 12.2)
EW, ED, EF = 2.6, 2.0, 0.16
s.box((0, 0.0, 0), (2 * EW + 0.4, 0.32, 2 * ED + 0.4), "concrete_worn", (0.8, 0.8, 0.78), BOTH, step=1.0, skip=("-y",))
s.solid((0, 0.0, 0), (2 * EW + 0.4, 0.32, 2 * ED + 0.4))
s.box((-0.95, -0.02, -2.6), (1.7, 0.18, 0.7), "concrete_mossy", (0.82, 0.82, 0.78), BOTH)
s.solid((-0.95, -0.02, -2.6), (1.7, 0.18, 0.7))
wash = dict(coat="whitewash", tint=(0.96, 0.95, 0.90), band=((0.60, 0.20, 0.14), 0.7), step=0.4)
rendered(s, (-EW, -ED), (EW, -ED), EF, 3.7, [(1.1, EF, 2.2, 2.3), (3.3, 1.2, 4.5, 2.3)], 1, seed=31.0, **wash)
rendered(s, (-EW, ED), (EW, ED), EF, 3.0, [(1.4, 1.5, 3.8, 2.4)], -1, seed=33.0, **wash)
s.chunk("c20")
rendered(s, (-EW, -ED), (-EW, ED), EF, 3.0, [], -1, seed=35.0, bare=0.05, **wash)
rendered(s, (EW, -ED), (EW, ED), EF, 3.0, [(1.5, 1.2, 2.6, 2.2)], 1, seed=37.0, **wash)
for x, out in ((-EW, -1), (EW, 1)):
    for k, way in ((0.12, 1), (-0.12, -1)):
        tri = [(x + out * k, 3.0, -ED), (x + out * k, 3.0, ED), (x + out * k, 3.7, -ED)]
        s.poly(tri, (out * way, 0, 0), [(q[2] * UV, q[1] * UV) for q in tri], "whitewash" if way > 0 else "plaster_damp", (0.9, 0.89, 0.84), BOTH if way > 0 else NEAR)
    for k in range(2):
        y0_t, y1_t = 3.0 + 0.7 * k / 2, 3.0 + 0.7 * (k + 1) / 2
        z_len = 2 * ED * (1 - (k + 0.5) / 2)
        s.solid((x, (y0_t + y1_t) / 2, -ED + z_len / 2), (0.24, y1_t - y0_t, z_len))
s.window((0.7, -ED), (1.9, -ED), 1.2, 2.3, cols=2, rows=2, mat="metal_rust")
s.window((EW, -0.5), (EW, 0.6), 1.2, 2.2, cols=2, rows=2, mat="metal_rust")
for k in range(7):
    s.beam((-1.2, 1.56 + 0.13 * k, ED + 0.02), (1.2, 1.56 + 0.13 * k, ED + 0.02), 0.10, 0.02, "metal_rust", lods=NEAR)
s.solid((0, 1.95, ED), (2.4, 0.9, 0.10))
for x in (-2.2, -0.75, 0.75, 2.2):
    s.beam((x, 3.66, -ED - 0.3), (x, 2.96, ED + 0.3), 0.08, 0.14, "timber_dark", lods=NEAR)
for i in range(7):
    if i == 5:
        s.sheet((-EW - 0.25 + 0.81 * i, 3.80, -ED - 0.35), (0.85, 0, 0), (0, -0.36, 2.2), s.pick_sheet(0.7), wavy=False)
        continue
    s.sheet((-EW - 0.25 + 0.81 * i, 3.80 + 0.006 * (i % 2), -ED - 0.35), (0.85, 0, 0), (0, -0.78, 2 * ED + 0.75), s.pick_sheet(0.7), wavy=i % 3 == 0)
for k in range(2):
    s.solid((0, 3.62 - 0.38 * k, -1.05 + 2.2 * k), (2 * EW + 0.5, 0.30, 2.3))
s.plank_door((-1.48, -ED - 0.18), 1.05, 2.05, 2.95, y=EF)
generator(s, 0.5, EF - 0.02, 0.15, 0.0, (0.40, 0.50, 0.44))
s.tube((-0.05, 1.7, 0.27), (-0.05, 4.3, 0.27), 0.06, sides=8, mat="metal_rust", tint=(0.6, 0.45, 0.38))
s.tube((-0.05, 4.3, 0.27), (-0.05, 4.42, 0.27), 0.12, 0.03, sides=10, mat="metal_rust")
s.push(-EW + 0.16, 0, 0.9, -math.pi / 2)
s.box((0, 1.35, 0), (1.5, 1.3, 0.10), "concrete_worn", (0.36, 0.37, 0.38), BOTH, step=0.6)
for k in range(3):
    s.tube((-0.45 + 0.45 * k, 1.72, -0.05), (-0.45 + 0.45 * k, 1.72, -0.09), 0.13, sides=14, mat="metal_rust", tint=(0.95, 0.78, 0.42), lods=NEAR)
    s.tube((-0.45 + 0.45 * k, 1.72, -0.09), (-0.45 + 0.45 * k, 1.72, -0.095), 0.11, sides=14, mat="plaster_damp", tint=(0.96, 0.94, 0.84), lods=NEAR)
    s.beam((-0.45 + 0.45 * k, 1.20, -0.06), (-0.45 + 0.45 * k, 1.40 if k != 1 else 1.05, -0.20), 0.03, 0.04, "metal_rust", (0.95, 0.78, 0.42), NEAR)
s.pop()
table(s, 1.55, EF, 1.55, 0, (1.7, 0.84, 0.56))
s.box((1.2, EF + 0.92, 1.55), (0.36, 0.16, 0.22), "metal_painted", (0.60, 0.24, 0.17), NEAR)
s.spot((-1.75, EF, 1.42), 0.0, grade=0)
cable(s, (-1.0, 3.5, -2.1), (-1.6, 5.2, -5.0), 0.25, 0.014, 6, "timber_dark", (0.2, 0.2, 0.2))
s.pop()
for x, z in ((10.55, 11.0), (10.75, 12.5)):
    s.box((x, 0.12, z), (1.3, 0.4, 1.3), "concrete_mossy", lods=BOTH)
    s.tube((x, 0.3, z), (x, 2.5, z), 0.58, sides=20, mat="metal_rust", tint=(1.0, 0.92, 0.86), rows=2)
    s.tube((x, 2.5, z), (x, 2.68, z), 0.58, 0.16, sides=20, mat="metal_rust", tint=(0.9, 0.82, 0.76))
    for y in (0.9, 1.7):
        s.tube((x, y - 0.025, z), (x, y + 0.025, z), 0.595, sides=20, mat="metal_rust", tint=(0.7, 0.64, 0.6), caps=False, lods=NEAR)
    s.solid((x, 1.3, z), (1.08, 2.7, 1.08))
    s.tube((x - 0.5, 0.5, z), (9.2, 0.45, z - 0.1), 0.03, sides=6, mat="metal_rust", lods=NEAR)

# --- Cobertizo de botes, con la rampa hacia el agua ---------------------------------------------------------------------------------------------
s.chunk("c21")
s.push(-6.0, 0, 11.9)
BW, BD, EH, RH, LF = 2.2, 2.7, 3.1, 5.5, 2.35
posts = [(x, z) for x in (-BW, BW) for z in (-BD, -0.9, 0.9, BD)]
for x, z in posts:
    s.beam((x, -0.2, z), (x, EH, z), 0.16, 0.16, "timber_dark")
s.sheet_wall((-BW, -BD), (BW, -BD), 0.05, EH, holes=[(2.9, 0, 3.95, 2.15)], out=1, rust=0.7, top=lambda t: EH + (RH - EH) * (1 - abs(t - 0.5) * 2))
s.sheet_wall((-BW, -BD), (-BW, BD), 0.05, EH, out=-1, rust=0.6, missing=0.10)
s.sheet_wall((BW, -BD), (BW, BD), 0.05, EH, out=1, rust=0.75, missing=0.06)
s.chunk("c22")
for z in (-BD, -0.9, 0.9, BD):
    for sg in (-1, 1):
        s.beam((sg * (BW + 0.25), EH - 0.2, z), (0, RH + 0.03, z), 0.08, 0.15, "timber_dark")
    s.beam((-BW, EH + 0.02, z), (BW, EH + 0.02, z), 0.10, 0.14, "timber_dark", lods=NEAR) if z > 0.5 else None
for sg in (-1, 1):
    for i in range(7):
        if (sg, i) in ((1, 4), (-1, 5)):
            continue
        z0 = -BD - 0.25 + 0.845 * i
        s.sheet((0, RH + 0.12 + 0.006 * (i % 2), z0 if sg > 0 else z0 + 0.88), (0, 0, 0.88 * sg), (sg * (BW + 0.35), -(RH - EH) * (BW + 0.35) / BW, 0), s.pick_sheet(0.72), wavy=i % 3 == 0)
    for k in range(6):
        t = (k + 0.5) / 6
        s.solid((sg * (BW + 0.3) * t, RH + 0.14 - (RH - EH) * (BW + 0.3) / BW * t, 0), ((BW + 0.3) / 6 + 0.02, 0.26, 2 * BD + 0.4))
# Altillo: ahí guardaban lo que el mar traía.
s.beam((-BW, LF - 0.16, -0.55), (BW, LF - 0.16, -0.55), 0.12, 0.18, "timber_dark")
s.beam((-BW, LF - 0.16, -1.7), (BW, LF - 0.16, -1.7), 0.10, 0.16, "timber_dark", lods=NEAR)
for i in range(15):
    s.box((-BW + 0.05 + (2 * BW - 0.1) * (i + 0.5) / 15, LF - 0.03, (-BD - 0.5) / 2 + 0.02), ((2 * BW - 0.1) / 15 - 0.012, 0.05, BD - 0.5), "planks_weathered", s.tint(0.16, 0.72), BOTH if i % 2 else NEAR, step=2.4)
s.solid((0, LF - 0.10, (-BD - 0.5) / 2), (2 * BW, 0.20, BD - 0.5))
s.spot((-0.95, LF, -2.12), 0.0, grade=1)
coil(s, 0.9, LF, -2.1, 0.30, 5)
buoy(s, 1.5, LF, -1.5, 0.30, (0.80, 0.72, 0.42), 0.4, 1.1)
# Estante de redes: el escalón entre el bote y el altillo.
for x in (1.05, 1.95):
    for z in (-0.35, 0.95):
        s.beam((x, 0, z), (x, 1.62, z), 0.09, 0.09, "timber_dark")
for y in (0.55, 1.10, 1.62):
    s.box((1.5, y, 0.3), (1.0, 0.06, 1.45), "planks_weathered", s.tint(0.1, 0.7), BOTH, step=1.5)
s.solid((1.5, 0.825, 0.3), (1.0, 1.65, 1.45))
for y, c in ((0.58, (0.42, 0.50, 0.44)), (1.13, (0.62, 0.50, 0.34))):
    heap = lambda u, v: (1.5 + 0.42 * u, y + 0.30 * (1 - u * u) ** 0.6 * (1 - v * v) ** 0.6 * (0.8 + 0.5 * noise.noise((u * 3, v * 3, y))), 0.3 + 0.62 * v)
    skin(s, heap, [-1, -0.6, -0.2, 0.2, 0.6, 1], [-1, -0.6, -0.2, 0.2, 0.6, 1], "canvas_worn", c, (0, 1, 0), NEAR)
# El bote en su cuna, derecho: se le ve el fondo y las bancadas.
s.push(-0.35, 0.34, 0.75, math.pi / 2)
BL, BB = 4.3, 0.80
wide_at = lambda u: BB * (min(1.0, 0.70 + 1.3 * u) if u < 0.23 else (1 - max(0.0, (u - 0.42) / 0.58) ** 2.2)) + 0.02
deep_at = lambda u: 0.60 + 0.16 * max(0.0, u - 0.55) * 2
for sg in (-1, 1):
    for j in range(6):
        t0, t1 = j / 6, (j + 1) / 6 + 0.02
        c, tone = ((0.30, 0.46, 0.50) if j > 0 else (0.86, 0.80, 0.66)), s.tint(0.08)

        def plank(u, t):
            w, h = min(t, 1.0) ** 0.62, 1 - (1 - min(t, 1.0)) ** 2.6
            lap = 0.012 * (t1 - t) / (t1 - t0)
            # t = 0 es la quilla.
            return ((u - 0.5) * BL, deep_at(u) * (1 - (1 - min(t, 1.0) ** 1.9)) + 0.10 * max(0.0, u - 0.7), sg * (w * wide_at(u) + lap))
        us = [i / 12 for i in range(13)]
        skin(s, plank, us, [t0, (t0 + t1) / 2, t1], "planks_weathered", lambda u, t, p: [a * b * (0.85 + 0.4 * fbm((p.x * 1.4, p.z * 3, j), 3)) for a, b in zip(c, tone)], (0, -0.2, sg), NEAR, lambda u, t, p: (t * 0.5 + j * 0.13, p.x * UV))
        skin(s, lambda u, t: Vector(plank(u, t)) * 0.975 + Vector((0, 0.012, 0)), us[::2], [t0, t1], "planks_weathered", (0.62, 0.60, 0.55), (0, 1, -sg), NEAR, lambda u, t, p: (t * 0.5, p.x * UV))
    skin(s, lambda u, t: ((u - 0.5) * BL, deep_at(u) * t + 0.10 * max(0.0, u - 0.7), sg * wide_at(u) * t ** 0.5), [0, 0.3, 0.7, 1], [0, 0.4, 1], "planks_weathered", (0.34, 0.48, 0.50), (0, -0.2, sg), FAR)
    prev = None
    for i in range(11):
        u = i / 10
        q = Vector(((u - 0.5) * BL, deep_at(u) + 0.10 * max(0.0, u - 0.7), sg * (wide_at(u) + 0.02)))
        if prev:
            s.beam(prev, q, 0.05, 0.06, "timber_dark", lods=NEAR)
        prev = q
stern = [(-BL / 2, deep_at(0) * (k / 4) ** 1.9, sg * (k / 4) ** 0.62 * wide_at(0)) for sg, ks in ((-1, range(4, -1, -1)), (1, range(1, 5))) for k in ks]
for way in (-1, 1):
    s.poly([(x + 0.02 * (way > 0), y, z) for x, y, z in stern], (way, 0, 0), [(z * UV, y * UV) for _, y, z in stern], "planks_weathered", (0.34, 0.48, 0.50), BOTH if way < 0 else NEAR)
s.beam((-BL / 2, -0.03, 0), (BL / 2, 0.06, 0), 0.06, 0.10, "timber_dark", lods=BOTH)
s.beam((BL / 2, 0.04, 0), (BL / 2 + 0.06, 0.95, 0), 0.06, 0.09, "timber_dark", lods=BOTH)
for u in (0.16, 0.42, 0.68):
    s.box(((u - 0.5) * BL, 0.50, 0), (0.24, 0.035, 2 * wide_at(u) * 0.94), "planks_weathered", (0.72, 0.68, 0.6), NEAR)
s.beam((-1.6, 0.56, 0.3), (1.2, 0.62, 0.15), 0.05, 0.05, "planks_weathered", lods=NEAR)
s.solid((-0.15, 0.31, 0), (3.7, 0.66, 1.4))
s.pop()
for z in (-0.65, 0.75, 2.05):
    s.box((-0.35, 0.16, z), (1.7, 0.22, 0.18), "timber_dark", lods=BOTH)
    for e in (-1, 1):
        s.beam((-0.35 + e * 0.75, 0.25, z), (-0.35 + e * 0.60, 0.62, z), 0.10, 0.14, "timber_dark", lods=NEAR)
# Remos y chalecos contra la pared; rampa de durmientes con su malacate.
for k in range(3):
    s.beam((-2.06, 0.05, -2.2 + 0.22 * k), (-2.10, 2.1, -2.0 + 0.2 * k), 0.045, 0.045, "planks_weathered", lods=NEAR)
s.box((1.4, 0.36, -2.25), (1.1, 0.72, 0.6), "planks_weathered", (0.6, 0.55, 0.48), BOTH, solid=True)
s.chunk("c23")
for k in range(13):
    z = -1.2 + 0.78 * k
    s.box((-0.35 + s.rng.uniform(-.05, .05), 0.0, z), (2.3, 0.14, 0.22), "wood_sleeper", s.tint(0.14, 0.9), BOTH if k % 2 else NEAR, step=2.4)
for e in (-1, 1):
    s.beam((-0.35 + e * 0.62, 0.11, -1.4), (-0.35 + e * 0.62, 0.09, 8.5), 0.10, 0.10, "metal_rust", (0.8, 0.7, 0.62), BOTH)
s.push(-0.35, 0, -2.05)
s.tube((-0.42, 0.55, 0), (0.42, 0.55, 0), 0.16, sides=14, mat="planks_weathered")
for e in (-1, 1):
    s.box((e * 0.48, 0.4, 0), (0.09, 0.8, 0.5), "timber_dark", lods=BOTH)
    s.tube((e * 0.44, 0.55, 0), (e * 0.52, 0.55, 0), 0.30, sides=14, mat="metal_rust", lods=NEAR)
s.solid((0, 0.42, 0), (1.05, 0.84, 0.6))
s.pop()
s.pop()

# --- Mirador de piedra: abajo una bóveda, arriba la campana de niebla ------------------------------------------------------------------------------
s.chunk("c24")
s.push(8.4, 0, -10.6)
RUB = "stone_rubble"
CW, CD, TOP1, TOP2 = 2.2, 2.0, 1.2, 2.56


def wall(c, size, tint=None, mat=RUB, step=0.9, bottom=False):
    block(s, c, size, mat, tint, step=step, bottom=bottom)


# Muros de la bóveda; la boca mira a la torre.
wall((-CW + 0.35, TOP2 / 2 - 0.25, 0), (0.7, TOP2 + 0.0, 2 * CD))
wall((CW - 0.35, TOP2 / 2 - 0.25, 0), (0.7, TOP2 + 0.0, 2 * CD))
wall((0, TOP2 / 2 - 0.25, -CD + 0.35), (2 * CW - 1.4, TOP2 + 0.0, 0.7))
for sg in (-1, 1):
    x0, x1 = 0.55, CW - 0.7
    wall((sg * (x0 + x1) / 2, TOP2 / 2 - 0.25, CD - 0.30), (x1 - x0, TOP2 + 0.0, 0.6))
wall((0, 2.22, CD - 0.30), (1.1, 0.30, 0.6), mat="concrete_mossy", bottom=True)
s.box((0, 2.16, CD + 0.02), (1.5, 0.24, 0.10), "concrete_mossy", lods=BOTH)
wall((0, TOP2 - 0.12, 0), (2 * CW + 0.16, 0.26, 2 * CD + 0.16), (0.86, 0.86, 0.80), "concrete_mossy", bottom=True)
arch = lambda a, z: (math.sin(a) * 1.5, 1.55 + math.cos(a) * 0.72, z)
surf(s, arch, [math.radians(-90 + 22.5 * i) for i in range(9)], [-CD + 0.7, -0.4, 0.5, CD - 0.6], "brick_red", (0.62, 0.58, 0.55), NEAR, lambda u, v, p: (u * 0.75, p.z * UV), flip=False)
s.box((0, 0.03, 0.05), (2 * CW - 1.4, 0.08, 2 * CD - 1.2), "concrete_mossy", (0.6, 0.6, 0.56), NEAR, skip=("-y",))
s.spot((-0.75, 0.07, -0.85), 0.0, grade=1)
s.drum(0.95, -0.85, 0.07, mat="metal_painted", tint=(0.5, 0.56, 0.42))
s.box((1.15, 0.30, 0.25), (0.55, 0.46, 0.8), "planks_weathered", (0.6, 0.55, 0.48), NEAR)
s.solid((1.15, 0.30, 0.25), (0.55, 0.46, 0.8))
s.tube((-0.95, 0.07, 0.55), (-0.95, 0.24, 0.55), 0.05, sides=8, mat="metal_rust", lods=NEAR)
s.plank_door((0.52, CD + 0.03), 1.0, 1.95, -1.15, y=0.0)
# Terraza baja y sus escalones.
s.chunk("c25")
TX0, TX1 = -CW - 2.3, -CW
wall(((TX0 + TX1) / 2, TOP1 / 2 - 0.15, 0), (TX1 - TX0, TOP1 + 0.1, 2 * CD))
s.box(((TX0 + TX1) / 2, TOP1 - 0.05, 0), (TX1 - TX0 + 0.08, 0.10, 2 * CD + 0.08), "concrete_mossy", (0.88, 0.88, 0.82), BOTH, step=0.8)
for k in range(3):
    h = TOP1 * (k + 1) / 4
    wall((TX0 + 0.75, h / 2 - 0.1, CD + 1.02 - 0.34 * k - 0.17), (1.5, h + 0.2, 0.36), mat="concrete_mossy", step=1.0)
for k in range(3):
    h = (TOP2 - TOP1) * (k + 1) / 4
    wall((TX1 - 1.05 + 0.35 * k + 0.175, TOP1 + h / 2, -CD + 0.6), (0.36, h, 1.2), mat="concrete_mossy", step=1.0)
# Parapetos, comidos en las puntas.
for a, b, hs in (((TX0, -CD), (TX1, -CD), (0.9, 0.95, 0.6)), ((TX0, -CD), (TX0, CD), (0.9, 0.9, 0.35, 0.0, 0.5))):
    n = len(hs)
    for k, h in enumerate(hs):
        if h:
            c = ((a[0] + (b[0] - a[0]) * (k + 0.5) / n), TOP1 + h / 2, (a[1] + (b[1] - a[1]) * (k + 0.5) / n))
            wall((c[0] + (0.17 if a[0] == b[0] else 0), c[1], c[2] + (0.17 if a[1] == b[1] else 0)), (abs(b[0] - a[0]) / n if a[0] != b[0] else 0.34, h, abs(b[1] - a[1]) / n if a[1] != b[1] else 0.34), step=1.0)
for a, b, hs in (((-CW, -CD), (CW, -CD), (0.55, 1.0, 1.0, 0.6, 1.0)), ((CW, -CD), (CW, CD), (1.0, 1.0, 0.45, 0.0, 0.7)), ((-CW + 0.3, CD), (CW, CD), (0.8, 0.9, 0.9, 0.7))):
    n = len(hs)
    for k, h in enumerate(hs):
        if h:
            c = ((a[0] + (b[0] - a[0]) * (k + 0.5) / n), TOP2 + h / 2, (a[1] + (b[1] - a[1]) * (k + 0.5) / n))
            zz = c[2] + (0.17 if a[1] == b[1] == -CD else -0.17 if a[1] == b[1] else 0)
            wall((c[0] - (0.17 if a[0] == b[0] else 0), c[1], zz), (abs(b[0] - a[0]) / n if a[0] != b[0] else 0.34, h, abs(b[1] - a[1]) / n if a[1] != b[1] else 0.34), step=1.0)
for k in range(9):
    stone(s, (CW + s.rng.uniform(0.2, 0.9), 0.10, 0.4 + s.rng.uniform(-0.9, 1.0)), (s.rng.uniform(0.25, 0.5), 0.26, s.rng.uniform(0.22, 0.42)), cuts=1, yaw=s.rng.uniform(0, 3))
# Campana de niebla en su horca, y el largavistas de chapa.
for x in (-0.75, 0.75):
    s.beam((x + 0.35, TOP2, 0.9), (x + 0.35, TOP2 + 2.3, 0.9), 0.14, 0.14, "timber_dark")
    s.solid((x + 0.35, TOP2 + 1.15, 0.9), (0.16, 2.3, 0.16))
s.beam((-0.65, TOP2 + 2.3, 0.9), (1.35, TOP2 + 2.3, 0.9), 0.16, 0.16, "timber_dark")
s.push(0.35, TOP2, 0.9)
lathe(s, [(0.36, 1.35), (0.33, 1.42), (0.27, 1.60), (0.24, 1.85), (0.20, 1.98), (0.05, 2.06), (0.02, 2.07)], "metal_painted", 20, (0.42, 0.62, 0.50))
lathe(s, [(0.34, 1.36), (0.25, 1.60), (0.02, 1.95)], "metal_rust", 16, (0.3, 0.3, 0.28), NEAR, inside=True)
s.tube((0, 1.85, 0), (0, 1.28, 0.05), 0.02, sides=6, mat="metal_rust", lods=NEAR)
s.tube((0, 2.05, 0), (0, 2.25, 0), 0.03, sides=6, mat="metal_rust", lods=NEAR)
s.pop()
s.push(-0.7, TOP2, -1.15, 0.25)
s.tube((0, 0, 0), (0, 1.15, 0), 0.05, sides=8, mat="metal_rust")
s.tube((0, 1.22, 0.32), (0, 1.30, -0.42), 0.075, 0.10, sides=12, mat="metal_painted", tint=(0.42, 0.52, 0.46))
s.solid((0, 0.6, 0), (0.16, 1.2, 0.16))
s.pop()
s.pop()

# --- Aljibe -----------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c26")
s.push(-1.9, 0, -2.9, 0.4)
lathe(s, [(0.92, -0.2), (0.90, 0.80), (0.94, 0.80), (0.94, 0.94), (0.62, 0.94), (0.62, 0.80)], RUB, 20, (0.95, 0.94, 0.88))
lathe(s, [(0.62, 0.05), (0.62, 0.90)], RUB, 16, (0.5, 0.5, 0.46), NEAR, inside=True)
s.tube((0, 0.10, 0), (0, 0.16, 0), 0.62, sides=16, mat="glass_dirty", tint=(0.2, 0.25, 0.25), lods=NEAR)
s.tube((0, 0.02, 0), (0, 0.10, 0), 0.62, sides=16, mat="timber_dark", tint=(0.10, 0.12, 0.12))
for sg in (-1, 1):
    s.beam((sg * 0.80, 0.9, 0), (sg * 0.80, 2.15, 0), 0.12, 0.12, "timber_dark")
s.beam((-1.05, 2.18, 0), (1.05, 2.18, 0), 0.12, 0.14, "timber_dark")
s.tube((-0.85, 1.72, 0), (0.85, 1.72, 0), 0.085, sides=10, mat="planks_weathered")
s.beam((0.85, 1.72, 0), (0.95, 1.45, 0.05), 0.03, 0.03, "metal_rust", lods=NEAR)
s.tube((0.1, 1.64, 0.08), (0.1, 1.18, 0.08), 0.012, sides=4, mat="planks_weathered", tint=(0.78, 0.7, 0.5), lods=NEAR)
s.tube((0.1, 0.92, 0.08), (0.1, 1.16, 0.08), 0.11, 0.14, sides=12, mat="metal_rust")
for i in range(4):
    s.box((-0.48 + 0.16 * i, 0.965, 0.0), (0.15, 0.04, 1.45), "planks_weathered", s.tint(0.15, 0.8), NEAR if i % 2 else BOTH)
for turn in (0, math.pi / 4):
    s.push(yaw=turn)
    s.solid((0, 0.4, 0), (1.5, 1.1, 1.5))
    s.pop()
s.pop()

# --- Grúa de carga y lo que nunca se despachó ------------------------------------------------------------------------------------------------------------------
s.chunk("c27")
s.push(1.8, 0, 15.2, math.pi - 0.22)
block(s, (0, 0.25, 0), (1.6, 0.9, 1.6), RUB, (0.95, 0.94, 0.88), solid=False)
s.box((0, 0.73, 0), (1.7, 0.12, 1.7), "concrete_mossy", lods=BOTH)
s.solid((0, 0.35, 0), (1.7, 0.90, 1.7))
s.tube((0, 0.7, 0), (0, 0.85, 0), 0.5, sides=16, mat="metal_rust")
head = Vector((0, 4.6, 0.12))
s.beam((0, 0.8, 0), head, 0.22, 0.22, "timber_dark")
jib0, jib1 = Vector((0, 1.15, -0.2)), Vector((0, 5.0, -5.0))
s.beam(jib0, jib1, 0.16, 0.20, "timber_dark")
s.beam(head + Vector((0, 0, 0)), Vector((0, 0.9, 1.1)), 0.06, 0.06, "metal_rust")
s.tube(head, jib1, 0.016, sides=5, mat="metal_rust", caps=False)
s.beam((0, 2.6, 0.06), jib0.lerp(jib1, 0.42), 0.10, 0.12, "timber_dark")
s.tube((-0.09, 5.0, -5.0), (0.09, 5.0, -5.0), 0.17, sides=14, mat="metal_rust")
s.push(0, 1.15, 0.45)
s.tube((-0.36, 0, 0), (0.36, 0, 0), 0.15, sides=12, mat="metal_rust")
hoop(s, (0.44, 0, 0), 0.32, 0.018, "x", 14)
for k in range(3):
    a = k * math.pi / 3
    s.tube((0.44, math.cos(a) * 0.32, math.sin(a) * 0.32), (0.44, -math.cos(a) * 0.32, -math.sin(a) * 0.32), 0.012, sides=4, mat="metal_rust", caps=False, lods=NEAR)
s.pop()
s.tube((0, 4.85, -5.12), (0, 2.75, -5.12), 0.012, sides=4, mat="metal_rust", caps=False)
s.beam((0, 2.75, -5.12), (0, 2.45, -5.12), 0.07, 0.10, "metal_rust")
hoop(s, (0, 2.36, -5.12), 0.09, 0.018, "x", 8)
for dx, dz in ((-0.45, -0.35), (0.45, -0.35), (0.45, 0.35), (-0.45, 0.35)):
    s.tube((0, 2.30, -5.12), (dx, 1.62, -5.12 + dz), 0.010, sides=4, mat="planks_weathered", tint=(0.8, 0.7, 0.5), caps=False, lods=NEAR)
crate(s, 0, 0.95, -5.12, (1.0, 0.68, 0.8), 0.0)
s.pop()
crate(s, -1.35, 0, 15.3, (2.5, 0.84, 1.35), 0.08, (0.66, 0.60, 0.52))
crate(s, -1.95, 0.84, 15.32, (1.25, 0.80, 1.15), 0.02, (0.74, 0.66, 0.54))
s.drum(0.3, 14.0, mat="metal_painted", tint=(0.45, 0.55, 0.62))
coil(s, -3.0, 0.0, 16.2, 0.34, 5)


# --- Señalización, faroles y vida del puerto (pasada de detalle) -------------------------------------------------------------
# Letrero de entrada: cartel propio de tablas con el nombre del faro, farol de bienvenida y mástil con la bandera deshilachada.
s.chunk("c28")
s.push(4.2, 0, -14.2, -0.14)
for sx in (-1.35, 1.35):
    s.beam((sx, -0.3, 0.08), (sx, 2.75, 0.08), 0.16, 0.16, "timber_dark")
    s.solid((sx, 1.2, 0.08), (0.18, 3.0, 0.18))
s.box((0, 0.25, 0.08), (3.4, 0.24, 0.30), "concrete_mossy", (0.82, 0.82, 0.78), BOTH, step=0.7)
s.beam((-1.55, 2.8, 0.08), (1.55, 2.8, 0.08), 0.26, 0.18, "timber_dark")
for i in range(4):
    yy = 1.62 + 0.28 * i
    s.box((0, yy, 0.0), (2.86, 0.26, 0.05), "planks_weathered", s.tint(0.12, 0.86), BOTH, step=1.2)
s.box((0, 2.04, -0.03), (2.94, 0.08, 0.015), "timber_dark", lods=NEAR)
s.box((0, 2.05, -0.062), (2.76, 1.08, 0.024), PAINT, (0.17, 0.32, 0.36), BOTH, step=0.9)
s.box((0, 2.63, -0.07), (2.82, 0.08, 0.02), PAINT, (0.62, 0.20, 0.14), BOTH, step=1.2)
s.box((0, 1.47, -0.07), (2.82, 0.07, 0.02), PAINT, (0.62, 0.20, 0.14), BOTH, step=1.2)
letters(s, "FARO", (0, 2.28, -0.082), 0.44, wide=0.40, thick=0.16, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.012, lods=BOTH)
letters(s, "CABO NORTE", (0, 1.82, -0.082), 0.17, wide=0.15, thick=0.19, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.010, lods=BOTH)
s.lantern(0.0, 3.28, -0.20, arm=(0.0, 0.30), reach=12.0)
s.tube((0, 2.9, 0.08), (0, 3.35, 0.08), 0.045, sides=8, mat="metal_rust")
s.tube((0, 3.33, 0.08), (0, 3.33, -0.20), 0.03, sides=6, mat="metal_rust", lods=NEAR)
s.pop()
# Mástil: bandera de dos colores propia del faro, deshilachada en la punta.
for k in range(6):
    x0, x1 = 11.4 - 0.24 * k, 11.4 - 0.24 * (k + 1)
    for band, lo, hi, mat, col in ((0, 7.12, 7.08, PAINT, (0.74, 0.22, 0.16)), (1, 6.80, 6.76, "plaster_damp", (0.90, 0.88, 0.80))):
        drop0 = 0.12 if band == 1 and k == 5 else 0.0
        drop1 = 0.08 if band == 1 and k == 5 else 0.0
        pts = [Vector((x0, lo, 8.6)), Vector((x1, hi, 8.6)), Vector((x1, hi - 0.32 - drop0 * 0.5, 8.6)), Vector((x0, lo - 0.32 + drop1 * 0.5, 8.6))]
        for side in (-1, 1):
            p = [q + Vector((0, 0, side * 0.004)) for q in pts]
            s.poly(p, (0, 0, side), [(q[0] * UV, q[1] * UV) for q in p], mat, col, BOTH)
    pts = [Vector((x0, 6.46, 8.6)), Vector((x1, 6.42, 8.6)), Vector((x1, 6.12, 8.6 - (0.10 if k == 5 else 0))), Vector((x0, 6.16 + (0.08 if k == 5 else 0), 8.6))]
    for side in (-1, 1):
        p = [q + Vector((0, 0, side * 0.004)) for q in pts]
        s.poly(p, (0, 0, side), [(q[0] * UV, q[1] * UV) for q in p], PAINT, (0.74, 0.22, 0.16), BOTH)
# Veleta y anemómetro sobre la cumbrera de la casa del farero: se recorta contra el cielo.
s.push(-11.9, RIDGE, MID)
s.tube((0, 0, 0), (0, 2.55, 0), 0.035, 0.022, sides=8, mat="metal_rust")
s.beam((-0.52, 2.0, 0.0), (0.52, 2.0, 0.0), 0.028, 0.028, "metal_rust")
for dx in (-0.46, 0.0, 0.46):
    s.tube((dx, 2.0, 0), (dx, 2.12, 0), 0.018, sides=6, mat="metal_rust", lods=NEAR)
    lathe(s, [(0.065, 0.0), (0.065, 0.11), (0.04, 0.18), (0.0, 0.2)], "metal_painted", 10, (0.62, 0.60, 0.54), center=(dx, 2.12, 0), lods=NEAR)
s.beam((-0.36, 2.36, 0), (0.42, 2.36, 0.04), 0.018, 0.03, "metal_rust")
s.poly([(-0.36, 2.26, 0.0), (-0.14, 2.32, 0.01), (-0.14, 2.40, 0.01), (-0.36, 2.48, 0.03)], (0, 0, -1), [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)], "metal_rust", (0.64, 0.52, 0.42), BOTH)
s.poly([(-0.36, 2.26, 0.0), (-0.14, 2.32, 0.01), (-0.14, 2.40, 0.01), (-0.36, 2.48, 0.03)], (0, 0, 1), [(0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)], "metal_rust", (0.64, 0.52, 0.42), BOTH)
s.pop()
# Faroles de la senda: tres postes de hierro con su farol colgado.
s.chunk("c29")
for px, pz, ph in ((-4.6, -14.6, 3.5), (8.9, -13.4, 3.7), (-12.5, 10.8, 3.4), (12.4, 9.2, 3.3)):
    s.push(px, 0, pz, R.uniform(0, 6.28))
    s.box((0, 0.13, 0), (0.34, 0.26, 0.34), "concrete_mossy", (0.74, 0.74, 0.70), BOTH, step=0.5)
    s.tube((0, 0.2, 0), (0, ph, 0), 0.055, 0.038, sides=10, mat="metal_rust", rows=2)
    s.beam((0, ph - 0.12, 0), (0.52, ph - 0.04, 0), 0.045, 0.045, "metal_rust")
    s.beam((0, ph - 0.72, 0), (0.38, ph - 0.10, 0), 0.025, 0.025, "metal_rust", lods=NEAR)
    s.lantern(0.52, ph - 0.10, 0.0, reach=12.0)
    s.solid((0, 0.2, 0), (0.36, 0.42, 0.36))
    s.pop()
# Pila de leña y hachuela junto a la casa; pallets, cajones y bidones junto a la grúa.
s.chunk("c30")
for row in range(4):
    for k in range(5 - row):
        s.box((-11.6 + 0.25 * row + 0.035 * k, 0.12 + row * 0.17, 8.9), (0.24, 0.15, 1.25), "planks_weathered", s.tint(0.16, 0.72), BOTH if row == 3 else NEAR, step=2)
s.beam((-11.6, 0.02, 8.28), (-11.6, 0.08, 9.52), 0.16, 0.12, "timber_dark", lods=NEAR)
s.beam((-11.6, 0.02, 8.28), (-11.6, 0.08, 9.52), 0.16, 0.12, "timber_dark", lods=NEAR)
s.solid((-11.55, 0.34, 8.9), (1.15, 0.68, 1.3))
s.tube((-10.55, 0.02, 8.55), (-10.55, 0.48, 8.55), 0.26, sides=14, mat="timber_dark")
s.beam((-10.75, 0.46, 8.55), (-10.48, 0.78, 8.62), 0.025, 0.11, "metal_rust", lods=NEAR)
pallet(s, 3.6, 16.6, 3, 0.3)
crate(s, 3.7, 0.0, 17.45, (0.8, 0.62, 0.66), 0.15, (0.70, 0.64, 0.52))
crate(s, 3.78, 1.0, 17.4, (0.52, 0.44, 0.48), 0.2)
s.drum(4.75, 16.5, mat="metal_painted", tint=(0.44, 0.52, 0.58))
s.drum(4.8, 17.15, mat="metal_rust", tint=(0.68, 0.38, 0.28))
for k in range(2):
    s.push(3.35 + 0.38 * k, 0.0, 17.9, 0.4 * k)
    s.box((0, 0.17, 0), (0.30, 0.34, 0.16), PAINT, (0.78, 0.30, 0.18) if k else (0.62, 0.60, 0.42), NEAR, step=2)
    s.pop()
# Red de pesca tendida en un tendedero y dos postes de amarre al final de la rampa.
s.push(-9.7, 0, 12.7, 0.45)
for sx in (-1.1, 1.1):
    s.beam((sx, -0.15, 0), (sx, 1.65, 0.05), 0.08, 0.08, "timber_dark")
    s.solid((sx, 0.75, 0), (0.12, 1.65, 0.12))
s.beam((-1.15, 1.62, 0.05), (1.15, 1.62, 0.05), 0.06, 0.07, "timber_dark")
web = lambda u, v: (2.0 * u, 1.56 - 1.1 * v + 0.12 * math.sin(u * math.pi) * v, 0.05 + 0.05 * math.sin(v * 2.0) + 0.1 * v)
skin(s, web, [i / 7 for i in range(8)], [i / 4 for i in range(5)], "canvas_worn", (0.30, 0.44, 0.42), (0, 0, 1), NEAR, lambda u, v, p: (u * 2, v * 2), gap=0.012, back=(0.22, 0.32, 0.30))
for k in range(3):
    s.tube((-0.8 + 0.65 * k, 1.5, 0.07), (-0.76 + 0.65 * k, 0.9 - 0.1 * (k % 2), 0.13), 0.018, sides=5, mat="planks_weathered", tint=(0.82, 0.72, 0.48), lods=NEAR)
s.pop()
s.push(-0.35, 0, 20.35)
for sx in (-1.15, 1.15):
    s.tube((sx, -0.4, 0), (sx, 1.15, 0), 0.13, 0.09, sides=10, mat="timber_dark", rows=2)
    s.tube((sx, 1.15, 0), (sx, 1.28, 0), 0.18, 0.12, sides=12, mat="metal_rust")
    s.solid((sx, 0.55, 0), (0.26, 1.1, 0.26))
s.tube((-1.15, 0.85, 0), (1.15, 0.72, 0), 0.03, sides=6, mat="planks_weathered", tint=(0.78, 0.68, 0.5), lods=NEAR)
s.tube((-1.15, 0.9, 0), (1.15, 0.78, 0), 0.03, sides=6, mat="planks_weathered", tint=(0.74, 0.64, 0.48), lods=NEAR)
s.pop()
tyres(s, -1.4, -13.0, 3)

s.spot((X0 + 1.0, HF + 0.02, Z0 + 0.85), 0.0)
s.push(TX, 0, TZ)
# La del balcón va primera: el guardia arma su ronda con los primeros lugares de botín, y así sube a mirar.
s.spot(dir_of(60) * 2.70 + Vector((0, B, 0)), -math.radians(60))
s.spots.insert(0, s.spots.pop())
p = dir_of(312) * 1.50 + Vector((0, U, 0))
s.spot(p, -math.radians(312), grade=2)
s.pop()
stretch(s)
s.save(OUT, DATA, "faro")
