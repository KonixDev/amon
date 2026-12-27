"""Cantera abandonada: frentes de piedra escalonados, montañas de grava, trituradora con tolva y cinta, silo, pala cargadora,
vagonetas, oficina de chapa, balanza de camiones y reflectores en postes.

    blender -b --factory-startup --disable-autoexec -P quarry.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_loader import loader
from parts_rock import coil, fbm, lathe, stone, surf
from parts_secure import FUSE_BOX, FUSE_SEC, GREEN, conduit, magazine, plate

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("quarry", seed=31)
R = s.rng
# Polvorin: al pie del frente de piedra, mirando al patio.
MAGAZINE = (-28.6, 0, -6.0, -math.pi / 2)
YELLOW, GREY = (0.80, 0.56, 0.16), (0.62, 0.66, 0.66)


def dir_of(deg):
    a = math.radians(deg)
    return Vector((math.sin(a), 0, -math.cos(a)))


# --- Frentes de piedra: dos bancos en herradura, al fondo -----------------------------------------------------------------------
# (radio del pie, alto de abajo, alto de arriba, grados desde, hasta)
BENCHES = [(39.0, 0.0, 6.2, 68, 292), (46.5, 6.2, 12.6, 84, 276)]


def rough(deg, y, seed):
    """Cuánto sale o entra la roca, en metros: planos partidos más que ondas."""
    d = dir_of(deg) * 40
    cell = noise.voronoi(Vector((d.x * 0.16, y * 0.22, d.z * 0.16 + seed)))[0]
    fine = noise.voronoi(Vector((d.x * 0.5, y * 0.8, d.z * 0.5 + seed)))[0]
    return 2.6 * (cell[1] - cell[0]) + 0.8 * (fine[1] - fine[0]) + 1.3 * fbm((d.x * 0.05, y * 0.1, d.z * 0.05 + seed), 3)


for j, (rad, y0, y1, a0, a1) in enumerate(BENCHES):
    pieces = 6
    for part in range(pieces):
        s.chunk(f"c{part:02d}")
        g0, g1 = a0 + (a1 - a0) * part / pieces, a0 + (a1 - a0) * (part + 1) / pieces

        def high(g):
            end = min(1.0, (g - a0) / 14, (a1 - g) / 14)
            return y0 + (y1 - y0) * max(0.02, end) ** 0.7 * (1 + 0.10 * noise.noise((g * 0.11, j, 3)))

        def cliff(g, v):
            y = y0 - 0.6 + (high(g) - y0 + 0.6) * min(v, 1.0)
            r = rad + 1.5 * min(v, 1.0) - rough(g, y, j * 9) * (1 if v < 0.999 else 0.75)
            if v > 1:
                r += (v - 1) * 7.5
                y += 0.35 * fbm((g * 0.2, v * 3, j), 3)
            return dir_of(g) * r + Vector((0, y, 0))

        def tone(g, v, p):
            k = 0.86 + 0.30 * fbm((p.x * 0.12, p.y * 0.35, p.z * 0.12), 3)
            wet = max(0.0, fbm((g * 0.9, p.y * 0.05, j), 2)) * 0.6
            return (k * (1 - wet) * 0.98, k * (1 - wet * 0.95) * 0.96, k * (1 - wet * 0.9) * 0.92)
        at = lambda g, v, p: (math.radians(g) * rad * UV * 0.5, (p.y if v <= 1 else p.y + (v - 1) * 7.5) * UV * 0.5)
        for lod, step, rows in ((0, 0.95, 9), (1, 3.4, 3)):
            n = max(2, round(math.radians(g1 - g0) * rad / step))
            us = [g0 + (g1 - g0) * i / n for i in range(n + 1)]
            surf(s, cliff, us, [i / rows for i in range(rows + 1)], "rock_quarry", tone, (lod,), at, flip=False, smooth=False)
            surf(s, cliff, us, [1.0, 1.3, 1.65, 2.1] if lod == 0 else [1.0, 2.1], "gravel_ballast" if j == 0 else "rock_quarry", tone, (lod,), at, flip=False, smooth=False)
        n = max(2, round(math.radians(g1 - g0) * rad / 3.0))
        for i in range(n):
            g = g0 + (g1 - g0) * (i + 0.5) / n
            h = high(g)
            if h - y0 < 0.4:
                continue
            s.push(yaw=-math.radians(g))
            s.solid((0, (y0 + h) / 2 - 0.3, -(rad + 3.2)), (3.4, h - y0 + 0.6, 8.0))
            s.pop()
        # Pedregullo caído al pie.
        for i in range(16 if j == 0 else 5):
            g = R.uniform(g0, g1)
            big = R.uniform(0.35, 1.5) * (0.8 if j else 1)
            c = dir_of(g) * (rad - 1.8 - R.uniform(0.2, 2.8) * (1.4 - big / 1.5))
            stone(s, (c.x, y0 + big * 0.22, c.z), (big * 1.2, big * 0.85, big), cuts=2 if big > 0.7 else 1, rough=0.22, yaw=R.uniform(0, 3), lods=BOTH if big > 0.9 else NEAR)
            if big > 0.9 and j == 0:
                s.solid((c.x, big * 0.2, c.z), (big, big * 0.8, big * 0.85))


# --- Montañas de grava ------------------------------------------------------------------------------------------------------------
def heap(x, z, r, h, seed, tint=(0.9, 0.9, 0.88)):
    def shape(a, t):
        wob = 1 + 0.16 * noise.noise((math.cos(a) * 1.4 + seed, math.sin(a) * 1.4, seed))
        q = r * t * wob
        y = h * (1 - t) ** 1.08 - 0.12 + 0.10 * h * noise.noise((math.cos(a) * q * 0.7 + seed, math.sin(a) * q * 0.7, seed)) * min(1, 3 * t)
        return (x + math.cos(a) * q, y if t < 0.999 else -0.25, z + math.sin(a) * q)
    for lod, n, m in ((0, 40, 11), (1, 14, 4)):
        surf(s, shape, [2 * math.pi * i / n for i in range(n + 1)], [k / m for k in range(m + 1)], "gravel_ballast",
             lambda a, t, p: [c * (0.80 + 0.3 * fbm((p.x * 0.4, p.y, p.z * 0.4), 3)) for c in tint], (lod,), lambda a, t, p: (p.x * UV, p.z * UV + p.y * 0.2), flip=True)
    for i in range(14):
        a = R.uniform(0, 6.28)
        q = r * R.uniform(0.85, 1.15)
        big = R.uniform(0.12, 0.34)
        stone(s, (x + math.cos(a) * q, big * 0.2, z + math.sin(a) * q), (big * 1.2, big * 0.8, big), "rock_quarry", cuts=1, yaw=R.uniform(0, 3))
    for k in range(6):
        t = (k + 0.5) / 6
        w = r * (1 - t) * 1.45
        s.solid((x, h * t * 0.5 - 0.1, z), (w, h * t + 0.05, w))


s.chunk("c06")
heap(-9.5, 12.5, 6.2, 4.6, 1.3)
heap(-20.5, 17.0, 5.0, 3.4, 4.1, (0.78, 0.76, 0.72))
s.chunk("c07")
heap(21.0, 20.0, 7.0, 4.9, 7.7, (0.96, 0.92, 0.85))
heap(29.0, 9.0, 4.0, 2.5, 2.9)


# --- Trituradora: tolva sobre estructura, mandíbula, cinta inclinada y silo ---------------------------------------------------------
def frame_leg(x, z, y0, y1, w=0.22):
    """Perfil doble T."""
    for dx in (-w / 2, w / 2):
        s.box((x + dx, (y0 + y1) / 2, z), (0.025, y1 - y0, w), "metal_rust", s.tint(0.08, 0.9), BOTH, step=1.2)
    s.box((x, (y0 + y1) / 2, z), (w, y1 - y0, 0.022), "metal_rust", s.tint(0.08, 0.85), NEAR, step=1.2)
    s.box((x, y0 + 0.12, z), (0.5, 0.5, 0.5), "concrete_worn", lods=BOTH)
    s.solid((x, (y0 + y1) / 2, z), (w + 0.04, y1 - y0, w))


s.chunk("c08")
s.push(4.0, 0, 15.0, 0.18)
for x in (-1.9, 1.9):
    for z in (-1.7, 1.7):
        frame_leg(x, z, 0.0, 4.2)
for z in (-1.7, 1.7):
    s.beam((-2.1, 4.2, z), (2.1, 4.2, z), 0.20, 0.26, "metal_rust")
    s.beam((-1.9, 0.6, z), (1.9, 4.0, z), 0.10, 0.10, "metal_rust")
    s.beam((1.9, 0.6, z), (-1.9, 4.0, z), 0.10, 0.10, "metal_rust")
for x in (-1.9, 1.9):
    s.beam((x, 4.2, -2.0), (x, 4.2, 2.0), 0.20, 0.26, "metal_rust")
    s.beam((x, 0.6, -1.7), (x, 4.0, 1.7), 0.08, 0.08, "metal_rust")
rim, neck = [(-2.6, -2.3), (2.6, -2.3), (2.6, 2.3), (-2.6, 2.3)], [(-0.8, -0.7), (0.8, -0.7), (0.8, 0.7), (-0.8, 0.7)]
for i in range(4):
    k = (i + 1) % 4
    a, b, c, d = Vector((neck[i][0], 4.0, neck[i][1])), Vector((neck[k][0], 4.0, neck[k][1])), Vector((rim[k][0], 6.3, rim[k][1])), Vector((rim[i][0], 6.3, rim[i][1]))
    n = Vector(((rim[i][0] + rim[k][0]) / 2, -1.6, (rim[i][1] + rim[k][1]) / 2))
    for side, tint in ((1, YELLOW), (-1, (0.7, 0.66, 0.62))):
        surf(s, lambda u, v: (a.lerp(b, u)).lerp(d.lerp(c, u), v) + n.normalized() * 0.03 * side, [q / 5 for q in range(6)], [q / 4 for q in range(5)], "metal_painted" if side > 0 else "metal_rust",
             tint, BOTH, lambda u, v, p: ((p.x + p.z) * UV, p.y * UV), flip=side < 0, smooth=False)
    s.beam(d, c, 0.14, 0.16, "metal_rust")
    for q in (0.2, 0.5, 0.8):
        s.beam(a.lerp(b, q) + n.normalized() * 0.07, d.lerp(c, q) + n.normalized() * 0.07, 0.07, 0.09, "metal_rust", lods=NEAR)
s.solid((0, 5.2, 0), (4.6, 2.2, 4.0))
s.box((0, 3.1, 0), (1.9, 1.7, 1.6), "metal_painted", YELLOW, BOTH, step=0.4)
for x in (-0.98, 0.98):
    s.tube((x, 3.2, 0), (x + math.copysign(0.22, x), 3.2, 0), 0.78, sides=30, mat="metal_rust", tint=(0.8, 0.76, 0.72))
    for q in range(6):
        a = q * math.pi / 3
        s.beam((x + math.copysign(0.235, x), 3.2, 0), (x + math.copysign(0.235, x), 3.2 + math.sin(a) * 0.7, math.cos(a) * 0.7), 0.03, 0.08, "metal_rust", lods=NEAR)
for y in (2.5, 3.1, 3.7):
    s.box((0, y, -0.83), (1.94, 0.07, 0.07), "metal_rust", lods=NEAR)
s.solid((0, 3.1, 0), (2.4, 1.8, 1.7))
s.box((0, 0.7, 1.2), (1.0, 1.0, 0.8), "metal_painted", GREY, BOTH, step=0.4, solid=True)
s.lantern(-2.4, 3.6, -1.9, arm=(0.4, 0.0), reach=16.0)
s.pop()


def conveyor(a, b, wide=0.95, legs=3):
    """Cinta: dos cabriadas de perfiles, rodillos, goma con grava y patas."""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    side = Vector((d.z, 0, -d.x)).normalized()
    up = d.normalized().cross(side)
    up = up if up.y > 0 else -up
    n = round(L / 1.5)
    for sg in (-1, 1):
        o = side * sg * wide / 2
        for h in (0, 0.62):
            s.beam(a + o + up * h, b + o + up * h, 0.08, 0.10, "metal_rust")
        for i in range(n):
            p, q = a.lerp(b, i / n), a.lerp(b, (i + 1) / n)
            s.beam(p + o, p + o + up * 0.62, 0.05, 0.05, "metal_rust", lods=NEAR)
            s.beam(p + o + up * (0.62 if i % 2 else 0), q + o + up * (0 if i % 2 else 0.62), 0.045, 0.045, "metal_rust")
    for i in range(n * 2):
        p = a.lerp(b, (i + 0.5) / (n * 2)) + up * 0.60
        s.tube(p - side * wide * 0.46, p + side * wide * 0.46, 0.055, sides=8, mat="metal_rust", lods=NEAR)
    def belt(u, v):
        return a.lerp(b, u) + side * v * wide * 0.45 + up * (0.67 + 0.14 * v * v - 0.02 * abs(math.sin(u * n * 2 * math.pi)))
    for flip in (False, True):
        surf(s, belt, [i / (n * 2) for i in range(n * 2 + 1)], [-1, -0.5, 0, 0.5, 1], "asphalt_cracked", (0.42, 0.42, 0.42), BOTH, lambda u, v, p: (v * 0.25, u * L * UV), flip=flip)
    for i in range(round(L * 2.2)):
        p = belt(R.uniform(0.02, 0.75), R.uniform(-0.55, 0.55))
        big = R.uniform(0.08, 0.2)
        stone(s, (p.x, p.y + big * 0.25, p.z), (big, big * 0.8, big), "rock_quarry", cuts=1, yaw=R.uniform(0, 3))
    for e in (a, b):
        s.tube(e + up * 0.42 - side * wide * 0.5, e + up * 0.42 + side * wide * 0.5, 0.24, sides=18, mat="metal_rust")
    for k in range(1, legs + 1):
        p = a.lerp(b, k / (legs + 0.35))
        for sg in (-1, 1):
            foot = Vector((p.x, 0, p.z)) + side * sg * (wide / 2 + 0.10 * p.y)
            s.beam(foot, p + side * sg * wide / 2, 0.13, 0.13, "metal_rust")
            s.solid((foot.x, p.y / 2, foot.z), (0.2, p.y, 0.2))
        for h in (0.35, 0.75):
            q = Vector((p.x, p.y * h, p.z))
            s.beam(q - side * (wide / 2 + 0.10 * p.y * (1 - h)), q + side * (wide / 2 + 0.10 * p.y * (1 - h)), 0.07, 0.07, "metal_rust")
    steps = round(L / 1.4)
    yaw = math.atan2(d.x, d.z)
    for i in range(steps):
        p = a.lerp(b, (i + 0.5) / steps)
        s.solid((p.x, p.y + 0.35, p.z), (wide + 0.15, 0.95, 1.5), yaw)


s.chunk("c09")
conveyor((4.8, 0.7, 12.4), (-6.4, 7.6, 12.4 - 0.9), legs=4)
s.chunk("c10")
conveyor((6.6, 0.8, 16.0), (17.6, 7.9, 17.6), legs=4)
# Silo de chapa sobre patas, con cono, escalera y techo.
s.chunk("c11")
s.push(-22.5, 0, 4.5)
for i in range(6):
    d = dir_of(60 * i + 30) * 2.15
    frame_leg(d.x, d.z, 0, 4.4, 0.2)
    e = dir_of(60 * i + 90) * 2.15
    s.beam(d + Vector((0, 0.7, 0)), e + Vector((0, 3.9, 0)), 0.08, 0.08, "metal_rust")
    s.beam(d + Vector((0, 4.1, 0)), e + Vector((0, 4.1, 0)), 0.16, 0.22, "metal_rust")
rusty = lambda u, v, p: [c * (0.76 + 0.45 * max(-0.4, fbm((math.sin(u * 6.283) * 5, p.y * 0.18, math.cos(u * 6.283) * 5), 4))) for c in (0.96, 0.93, 0.88)]
lathe(s, [(0.30, 1.9), (0.42, 1.95), (2.42, 4.35), (2.46, 4.45)], "metal_rust", 40, rusty)
wall = [(2.42 + 0.022 * math.cos(i * math.pi), 4.4 + 6.2 * i / 62) for i in range(63)]
lathe(s, wall, "corrugated_grey", 44, rusty, NEAR)
s.tube((0, 4.4, 0), (0, 10.6, 0), 2.42, sides=26, mat="corrugated_grey", tint=(0.85, 0.82, 0.78), lods=FAR, rows=1)
for y in (4.45, 6.5, 8.55, 10.6):
    s.tube((0, y - 0.05, 0), (0, y + 0.05, 0), 2.48, sides=44, mat="metal_rust", caps=False, lods=NEAR)
lathe(s, [(2.62, 10.55), (2.62, 10.66), (1.2, 11.45), (0.34, 11.9), (0.34, 12.15), (0.02, 12.2)], "metal_rust", 40, rusty)
for x in (-0.24, 0.24):
    s.tube((x, 0.3, -2.62), (x, 11.6, -2.62), 0.024, sides=6, mat="metal_rust")
for k in range(37):
    s.tube((-0.24, 0.6 + k * 0.3, -2.62), (0.24, 0.6 + k * 0.3, -2.62), 0.012, sides=5, mat="metal_rust", lods=NEAR)
for k in range(9):
    y = 3.0 + k * 0.95
    pts = [Vector((math.sin(a) * 0.42, y, -2.62 - 0.36 + 0.36 * math.cos(a))) for a in [math.radians(40 + 280 * q / 8) for q in range(9)]]
    for p, q in zip(pts, pts[1:]):
        s.beam(p, q, 0.008, 0.045, "metal_rust", lods=NEAR)
s.solid((0, 7.6, 0), (4.3, 6.6, 4.3))
s.solid((0, 3.4, 0), (2.6, 2.2, 2.6))
s.pop()

# --- Oficina de chapa -----------------------------------------------------------------------------------------------------------------
s.chunk("c12")
s.push(-16.0, 0, -15.0, -0.32)
OX0, OX1, OZ0, OZ1, OF = -3.6, 3.6, -2.2, 2.2, 0.42
s.box((0, OF - 0.06, 0), (7.2, 0.12, 4.4), "planks_weathered", (0.7, 0.68, 0.64), BOTH, step=0.8)
for x in (-3.2, 0, 3.2):
    for z in (-1.8, 1.8):
        s.box((x, 0.13, z), (0.4, 0.5, 0.4), "concrete_worn", lods=BOTH)
s.solid((0, OF / 2, 0), (7.2, OF, 4.4))
s.sheet_wall((OX0, OZ0), (OX1, OZ0), OF, 3.0, holes=[(0.8, 1.35, 2.3, 2.35), (3.2, 0, 4.2, OF + 2.1), (5.0, 1.35, 6.5, 2.35)], out=1, rust=0.5)
s.sheet_wall((OX0, OZ1), (OX1, OZ1), OF, 2.7, holes=[(2.8, 1.4, 4.2, 2.3)], out=-1, rust=0.65)
s.sheet_wall((OX0, OZ0), (OX0, OZ1), OF, 2.7, out=-1, rust=0.6, top=lambda t: 3.0 - 0.3 * t)
s.sheet_wall((OX1, OZ0), (OX1, OZ1), OF, 2.7, holes=[(1.4, 1.35, 2.8, 2.3)], out=1, rust=0.6, top=lambda t: 3.0 - 0.3 * t)
s.window((OX0 + 0.8, OZ0), (OX0 + 2.3, OZ0), 1.35, 2.35)
s.window((OX0 + 5.0, OZ0), (OX0 + 6.5, OZ0), 1.35, 2.35, broken=0.7)
s.window((OX0 + 2.8, OZ1), (OX0 + 4.2, OZ1), 1.4, 2.3)
s.window((OX1, OZ0 + 1.4), (OX1, OZ0 + 2.8), 1.35, 2.3)
s.plank_door((OX0 + 3.23, OZ0 - 0.04), 0.94, 2.04, 1.9, y=OF)
for k, y in enumerate((0.14, 0.28)):
    s.box((0.1, y - 0.08, OZ0 - 0.85 + k * 0.32), (1.3, 0.16, 0.36), "timber_dark", lods=BOTH, solid=True)
s.sheet_roof((OX0 - 0.35, 3.24, OZ0 - 0.6), (7.9, 0, 0), (0, -0.42, 5.4), rust=0.7, length=2.8, missing=0.04)
s.solid((0, 2.98, 0), (7.6, 0.26, 5.2))
s.push(1.9, OF, 1.55)
s.box((0, 0.76, 0), (1.7, 0.05, 0.78), "planks_weathered", (0.7, 0.62, 0.5), NEAR)
for x in (-0.6, 0.6):
    s.box((x, 0.38, 0), (0.4, 0.74, 0.7), "metal_painted", (0.5, 0.56, 0.5), NEAR)
s.box((0.3, 0.80, 0.0), (0.32, 0.03, 0.24), "plaster_damp", (0.95, 0.9, 0.75), NEAR)
s.solid((0, 0.4, 0), (1.7, 0.8, 0.8))
s.pop()
for x in (-3.1, -2.55):
    s.box((x, OF + 0.92, 1.85), (0.5, 1.84, 0.5), "metal_painted", (0.52, 0.58, 0.55), NEAR, step=0.5, solid=True)
    s.box((x, OF + 1.5, 1.592), (0.3, 0.02, 0.012), "metal_rust", lods=NEAR)
s.lantern(0.2, 2.55, 0.2, reach=11.0)
s.lantern(-0.9, 2.55, OZ0 - 0.4, arm=(0.0, 0.36), reach=14.0)
s.pop()

# --- Balanza de camiones: plataforma de chapa rayada en foso de hormigón, con rampas y casilla de lectura ----------------------------------
s.chunk("c13")
s.push(-4.5, 0, -22.0, 0.12)
for sx in (-1, 1):
    s.box((sx * 1.85, 0.12, 0), (0.35, 0.62, 12.4), "concrete_worn", (0.82, 0.82, 0.78), BOTH, step=0.9)
    s.box((sx * 1.85, 0.52, 0), (0.12, 0.18, 12.0), "metal_painted", YELLOW, BOTH, step=0.9)
    s.solid((sx * 1.85, 0.3, 0), (0.35, 0.62, 12.4))
for i in range(6):
    s.box((0, 0.31, -5.0 + 2.0 * i), (3.3, 0.06, 1.97), "metal_rust", s.tint(0.12, 0.85), BOTH, step=0.8)
    for q in range(5):
        s.box((0, 0.345, -5.8 + 2.0 * i + q * 0.4), (3.2, 0.012, 0.03), "metal_rust", s.tint(0.1, 0.7), NEAR, step=3)
s.solid((0, 0.17, 0), (3.4, 0.34, 12.0))
for sz in (-1, 1):
    s.plane((-1.7, 0.33, sz * 6.0), (3.4, 0, 0), (0, -0.40, sz * 2.6), "concrete_worn", (0.8, 0.8, 0.76), step=0.8, normal=(0, 1, sz * 0.15))
    s.solid((0, 0.05, sz * 6.9), (3.4, 0.24, 1.6))
s.box((3.1, 0.85, 0.4), (0.7, 1.7, 0.5), "metal_painted", GREY, BOTH, step=0.4, solid=True)
s.tube((2.74, 1.35, 0.4), (2.70, 1.35, 0.4), 0.24, sides=22, mat="metal_rust", lods=NEAR)
s.tube((2.71, 1.35, 0.4), (2.69, 1.35, 0.4), 0.20, sides=22, mat="plaster_damp", tint=(1, 0.97, 0.88), lods=NEAR)
s.beam((2.68, 1.35, 0.4), (2.68, 1.48, 0.32), 0.012, 0.012, "timber_dark", lods=NEAR)
s.pop()

# --- Vía angosta con vagonetas ----------------------------------------------------------------------------------------------------------------
s.chunk("c14")
A, C = Vector((26.0, 0, -8.0)), Vector((12.5, 0, 31.0))
along = (C - A).normalized()
cross = Vector((along.z, 0, -along.x))
LONG = (C - A).length
for i in range(round(LONG / 0.72)):
    p = A + along * (i * 0.72 + R.uniform(-0.04, 0.04))
    if R.random() < 0.05:
        continue
    q = cross * R.uniform(0.56, 0.64)
    s.beam(p - q + Vector((0, 0.03, 0)), p + q + Vector((0, 0.03, 0)), 0.17, 0.12, "wood_sleeper", lods=BOTH)
for sg in (-1, 1):
    n = 14
    for i in range(n):
        p, q = A.lerp(C, i / n) + cross * sg * 0.31, A.lerp(C, (i + 1) / n) + cross * sg * 0.31
        s.beam(p + Vector((0, 0.10, 0)), q + Vector((0, 0.10, 0)), 0.09, 0.02, "metal_rust")
        s.beam(p + Vector((0, 0.14, 0)), q + Vector((0, 0.14, 0)), 0.02, 0.08, "metal_rust", lods=NEAR)
        s.beam(p + Vector((0, 0.19, 0)), q + Vector((0, 0.19, 0)), 0.045, 0.028, "metal_rust", (0.95, 0.9, 0.86))


def tub(at, yaw, tint, full=True, tipped=False):
    """Vagoneta volcadora: cuna en V, bastidor y cuatro ruedas."""
    s.push(at.x, 0.20 if not tipped else 0.62, at.z, yaw, 0.0, 1.45 if tipped else 0.0)
    for x in (-0.31, 0.31):
        for z in (-0.42, 0.42):
            s.tube((x - 0.035, 0.17, z), (x + 0.035, 0.17, z), 0.17, sides=18, mat="metal_rust", tint=(0.7, 0.66, 0.62))
        s.box((x * 0.8, 0.30, 0), (0.09, 0.12, 1.7), "metal_rust", lods=BOTH)
    for z in (-0.42, 0.42):
        s.tube((-0.36, 0.17, z), (0.36, 0.17, z), 0.03, sides=8, mat="metal_rust", lods=NEAR)
    for z in (-0.80, 0.80):
        s.beam((-0.26, 0.36, z), (0, 0.80, z), 0.06, 0.05, "metal_rust")
        s.beam((0.26, 0.36, z), (0, 0.80, z), 0.06, 0.05, "metal_rust")
        s.box((0, 0.30, z * 1.12), (0.24, 0.16, 0.10), "metal_rust", lods=NEAR)
    prof = [(-0.66, 1.12), (-0.56, 0.72), (-0.22, 0.46), (0.22, 0.46), (0.56, 0.72), (0.66, 1.12)]
    for (x0, y0), (x1, y1) in zip(prof, prof[1:]):
        nrm = Vector((y1 - y0, x0 - x1, 0)).normalized()
        for k, t in ((0.0, tint), (-0.02, (0.6, 0.56, 0.52))):
            s.plane(Vector((x0, y0, -0.76)) + nrm * k, (0, 0, 1.52), (x1 - x0, y1 - y0, 0), "metal_painted" if k == 0 else "metal_rust", t, step=0.4, normal=nrm if k == 0 else -nrm)
    for z in (-0.76, 0.76):
        for sg in (1, -1):
            s.poly([(x, y, z + 0.012 * sg * math.copysign(1, z)) for x, y in prof], (0, 0, sg * math.copysign(1, z)), [(x * UV, y * UV) for x, y in prof], "metal_painted" if sg > 0 else "metal_rust", tint if sg > 0 else (0.6, 0.56, 0.52))
        s.beam((-0.68, 1.12, z), (0.68, 1.12, z), 0.05, 0.05, "metal_rust")
    for x in (-0.68, 0.68):
        s.beam((x, 1.12, -0.78), (x, 1.12, 0.78), 0.05, 0.05, "metal_rust")
    if full:
        surf(s, lambda u, v: (u * 0.62, 1.02 + 0.22 * (1 - u * u) * (1 - v * v) + 0.05 * noise.noise((u * 3, v * 3, at.x)), v * 0.74), [-1 + q / 3 for q in range(7)], [-1 + q / 3 for q in range(7)], "gravel_ballast", (0.85, 0.85, 0.82), BOTH,
             lambda u, v, p: (p.x * UV, p.z * UV), flip=True)
    s.pop()
    s.solid((at.x, 0.68, at.z), (1.35, 1.35, 1.75), yaw)


turn = math.atan2(along.x, along.z)
for i, (t, full) in enumerate(((0.30, True), (0.355, True), (0.41, False), (0.70, True))):
    tub(A.lerp(C, t), turn, R.choice([(0.62, 0.30, 0.20), (0.50, 0.56, 0.52), YELLOW]), full)
tub(A.lerp(C, 0.56) - cross * 1.8, turn + 0.5, (0.62, 0.30, 0.20), False, True)

# --- Pala cargadora vieja ------------------------------------------------------------------------------------------------------------------------
s.chunk("c15")
# Con su propio azar: cambiar la pala no mueve nada de lo que viene después.
before = R.getstate()
R.seed(15)
s.push(11.5, 0, -3.5, 2.5)
s.solid((-0.7, 1.7, 0.4), (3.2, 3.2, 8.6))
s.push(-0.7, 0, 0.4)
loader(s)
s.pop()
s.pop()
R.setstate(before)

# --- Reflectores en postes, tambores y bidones ------------------------------------------------------------------------------------------------------
s.chunk("c16")


def floodlight(x, z, yaw, high=7.2):
    s.push(x, 0, z, yaw)
    s.tube((0, -0.5, 0), (0, high, 0), 0.13, 0.09, sides=12, mat="planks_weathered", tint=(0.75, 0.72, 0.66), rows=6)
    s.box((0, 0.12, 0), (0.6, 0.5, 0.6), "concrete_worn", lods=BOTH)
    s.beam((-0.75, high - 0.25, 0), (0.75, high - 0.25, 0), 0.09, 0.09, "metal_rust")
    for dx in (-0.5, 0.5):
        s.push(dx, high + 0.02, -0.18, 0.0, -0.45)
        s.box((0, 0, 0.08), (0.52, 0.40, 0.14), "metal_painted", GREY, BOTH)
        s.box((0, 0, -0.01), (0.58, 0.46, 0.05), "metal_rust", lods=BOTH)
        s.box((0, 0, -0.04), (0.46, 0.34, 0.02), "lamp_glow", (1, 0.95, 0.8), BOTH)
        s.pop()
    s.lamp((0, high - 0.1, -0.55), 26.0, 0xFFDDAA)
    for q in range(7):
        s.beam((0.10, 1.4 + q * 0.75, -0.18 if q % 2 else 0.18), (0.10, 1.4 + q * 0.75, 0), 0.02, 0.02, "metal_rust", lods=NEAR)
    s.solid((0, high / 2, 0), (0.28, high, 0.28))
    s.pop()


floodlight(-10.0, -6.0, 3.6)
floodlight(18.5, 3.0, 2.2)
floodlight(-12.5, 22.5, 0.5)
POLES = [Vector((-10.0, 6.9, -6.0)), Vector((18.5, 6.9, 3.0)), Vector((-12.5, 6.9, 22.5)), Vector((-13.0, 3.1, -13.6))]
for p, q in ((POLES[0], POLES[1]), (POLES[0], POLES[2]), (POLES[0], POLES[3])):
    prev = p
    for i in range(1, 15):
        t = i / 14
        c = p.lerp(q, t) - Vector((0, 1.1 * 4 * t * (1 - t), 0))
        s.tube(prev, c, 0.012, sides=4, mat="timber_dark", tint=(0.2, 0.2, 0.2), caps=False, lods=NEAR)
        prev = c
for x, z, lying in ((-9.8, -12.6, None), (-9.2, -12.0, None), (-10.0, -11.7, None), (0.6, 11.0, 0.8), (8.8, 13.0, None), (9.4, 13.5, None), (16.6, -4.2, 2.0), (-19.0, 2.0, None)):
    s.drum(x, z, lying=lying, mat=R.choice(["metal_rust", "metal_painted"]), tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6)]))
for x, z in ((-11.4, -12.4), (-11.1, -12.0), (15.6, -5.0), (8.2, 12.2)):
    # Bidón de 20 litros, con manija.
    s.push(x, 0, z, R.uniform(0, 3))
    s.box((0, 0.22, 0), (0.34, 0.42, 0.17), "metal_painted", R.choice([(0.42, 0.50, 0.36), (0.66, 0.26, 0.18)]), BOTH, step=0.2)
    s.box((0, 0.24, 0), (0.24, 0.28, 0.185), "metal_painted", (0.4, 0.46, 0.34), NEAR)
    s.beam((-0.10, 0.49, 0), (0.08, 0.49, 0), 0.025, 0.025, "metal_rust", lods=NEAR)
    s.tube((0.12, 0.42, 0), (0.15, 0.50, 0), 0.028, sides=8, mat="metal_rust", lods=NEAR)
    s.pop()
coil(s, 8.0, 0.0, 10.8, 0.4, 4, 0.03, (0.3, 0.3, 0.3))
for i in range(26):
    # Bloques cortados que quedaron en el patio.
    p = Vector((R.uniform(-30, 30), 0, R.uniform(-30, 26)))
    if min((p - Vector(q)).length for q in ((-9.5, 0, 12.5), (4, 0, 15), (-16, 0, -15), (-4.5, 0, -22), (11.5, 0, -3.5), (-22.5, 0, 4.5), (21, 0, 20), (-20.5, 0, 17))) < 8 or abs(p.x) < 4:
        continue
    big = R.uniform(0.4, 1.5)
    stone(s, (p.x, big * 0.24, p.z), (big * 1.3, big * 0.75, big), cuts=2 if big > 0.8 else 1, rough=0.14, yaw=R.uniform(0, 3), lods=BOTH if big > 0.8 else NEAR)
    if big > 0.6:
        s.solid((p.x, big * 0.2, p.z), (big * 1.1, big * 0.75, big * 0.85))

# --- Sala cerrada: el polvorin, y el tablero que le da corriente, en la trituradora ------------------------------------------------------------
with s.aside(52):
    s.chunk("c17")
    s.push(*MAGAZINE)
    magazine(s)
    s.pop()
    s.chunk("c08")
    s.push(4.0, 0, 15.0, 0.18)
    for y in (1.0, 1.75):
        s.beam((-1.98, y, -1.7), (-1.98, y, 1.7), 0.05, 0.08, "metal_rust")
    plate(s, -2.05, 0.8, 0.0, 0.95, 1.1, math.pi / 2, solid=True)
    conduit(s, [(-2.03, 1.9, 0.0), (-2.03, 4.05, 0.0)])
    s.fixture(FUSE_BOX, GREEN, (-2.05 - 0.09, 0.95, 0.0), math.pi / 2, FUSE_SEC)
    s.pop()

s.spot((-17.53, OF, -13.82), -0.32)
s.spot((-15.4, 0.0, 7.6), 0.4)
s.spot((8.4, 0.0, 18.6), 0.2)
s.spot((24.5, 0.0, -4.0), 1.1)
s.spot((-0.6, 0.0, -14.6), 0.1)
s.spot((-26.5, 0.0, 9.0), 0.9)
s.spot((13.6, 0.0, 27.0), 0.4)
s.save(OUT, DATA, "cantera")
