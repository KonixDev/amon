"""Cantera abandonada: tres bancos de piedra que se suben por rampas, montañas de grava, trituradora con tolva y cinta, silo, pala cargadora,
vagonetas, oficina de chapa, balanza de camiones y reflectores en postes. Al final del archivo, lo que se trepa: la excavadora de cable,
el volcador, la trituradora de tres pisos con su cinta al silo, el taller y la casilla del borde.

    blender -b --factory-startup --disable-autoexec -P quarry.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys
from contextlib import nullcontext

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_heavy import (bar, catwalk, container, deck, derrick, dragline, drill_rig, flight, haul_truck, heap as mound, leg, pipes, rails, spool, tin_roof, tyre, wire)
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


# --- Frentes de piedra: tres bancos en herradura, al fondo, con rampas para subir de uno al otro ---------------------------------
# Lo que gastaba el azar de los frentes de antes: así no se mueve nada de lo que ya estaba en el patio.
for _ in range(882):
    R.random()
FEET = (39.0, 45.5, 51.5, 55.6)
LOW, MID, HIGH = 4.6, 9.2, 13.6
A0, A1 = 66.0, 294.0
# Por banco: (hasta qué grado, metros que el frente se mete o sale, alto, alto al final si es rampa).
CUTS = [
    [(92, 0.0, 0.0, LOW), (104, 0.7, LOW), (111, 1.2, LOW), (126, -0.2, LOW), (131, -0.9, LOW), (149, -0.5, LOW), (154, 0.8, LOW), (170, 1.1, LOW),
     (182, 0.0, LOW), (187, -0.6, LOW), (203, -1.0, LOW), (212, 0.5, LOW), (217, 1.3, LOW), (236, 0.2, LOW), (249, 0.6, LOW), (263, 0.0, LOW),
     (273, 0.9, LOW, 4.0), (281, 1.1, 3.9, 2.9), (294, 0.5, 2.7, 0.2)],
    [(77, 1.0, 1.6, 6.4), (85, 0.4, 6.8, 8.0), (92, 0.2, 8.2, 8.9), (118, 5.6, LOW), (146, 0.0, LOW, MID), (157, 0.5, MID), (161.6, 5.6, LOW), (172, 0.0, MID),
     (177, 0.9, MID), (193, 0.4, MID), (198, -0.6, MID), (211, -0.3, MID), (225, 0.9, MID), (230, -0.4, MID), (246, 0.0, MID), (259, 0.7, MID), (264, -0.4, MID),
     (271, 0.5, MID, 8.0), (281, 0.9, 7.6, 5.2), (294, 0.4, 5.0, 0.8)],
    [(74, 1.2, 2.0, 7.6), (87, 0.7, 8.0, 11.2), (95, 0.2, 11.6, 11.0), (110, 0.8, 12.6, 14.6), (124, 0.3, 14.8, 13.4), (131, 1.1, 12.2, 12.8), (148, 0.6, 13.2, 11.8), (155, 0.1, 13.2, 14.6),
     (170, 0.6, 14.8, 13.2), (178, 0.0, 12.0, 10.6), (204, 0.0, MID, HIGH), (234, 0.0, HIGH), (239, 0.8, 14.8, 15.0), (254, 0.3, 14.8, 12.6), (260, 1.0, 11.8, 12.0),
     (273, 0.4, 12.2, 9.4), (283, 1.0, 8.8, 6.0), (294, 0.7, 5.6, 1.2)],
]


def cut_at(j, g):
    """El tramo del banco `j` que toca a los `g` grados: (desde, hasta, corrido, alto, alto al final)."""
    a = A0
    for c in CUTS[j]:
        if g < c[0] or c is CUTS[j][-1]:
            return a, c[0], c[1], c[2], c[3] if len(c) > 3 else c[2]
        a = c[0]


def top_of(j, g):
    a, b, _, h0, h1 = cut_at(j, g)
    h = h0 + (h1 - h0) * max(0.0, min(1.0, (g - a) / (b - a)))
    if j == 2 and not 178 <= g <= 234:
        # El borde que no se pisa sigue mordido, sin llegar a ningún lado.
        h += min(1.0, h / 4) * (1.1 * noise.noise((g * 0.16, 3.0, 1.0)) + 0.6 * noise.noise((g * 0.55, 8.0, 1.0)))
    return h


def foot_of(j, g):
    a, b, out, h0, h1 = cut_at(j, g)
    # Cara cortada a plano, no redonda; los tramos largos van en varios paños.
    n = max(1, round((b - a) / 9))
    w = (b - a) / n
    mid = a + (min(n - 1, int((g - a) / w)) + 0.5) * w
    return (FEET[j] + out) / math.cos(math.radians(g - mid))


def is_jump(j, g):
    """¿Cae justo en un quiebre donde cambia la altura? Ahí la tapa del banco es una pared."""
    return any(abs(g - c[0]) < 0.05 and abs(top_of(j, c[0] - 0.06) - top_of(j, c[0] + 0.06)) > 0.4 for c in CUTS[j][:-1])


def broken(g, y, seed):
    """Cuánto sale o entra la roca, en metros: bloques que se soltaron por las vetas."""
    d = dir_of(g) * 40
    cell = noise.voronoi(Vector((d.x * 0.30, y * 0.42, d.z * 0.30 + seed)))[0]
    return 0.95 * (cell[1] - cell[0]) + 0.55 * noise.noise((d.x * 0.22, y * 0.9, d.z * 0.22 + seed)) - 0.25


def rock_tone(p, seed):
    k = 0.90 + 0.30 * fbm((p.x * 0.12, p.y * 0.5, p.z * 0.12), 3) + 0.08 * math.sin(p.y * 2.3 + noise.noise((p.x * 0.05, p.z * 0.05, seed)) * 5)
    wet = max(0.0, fbm((p.x * 0.5 + seed, p.y * 0.04, p.z * 0.5), 2)) * 0.55
    return (k * (1 - wet) * 1.0, k * (1 - wet * 0.95) * 0.97, k * (1 - wet * 0.9) * 0.91)


def bench(j, g0, g1, step, rows, lod):
    marks = {g0, g1}
    # Los quiebres de los tres bancos: el pie de cada uno sigue el borde del de abajo.
    for c in CUTS[0] + CUTS[1] + CUTS[2]:
        for e in (-0.05, 0.05):
            if g0 < c[0] + e < g1:
                marks.add(c[0] + e)
    us = sorted(marks)
    for a, b in list(zip(us, us[1:])):
        n = max(1, math.ceil((b - a) / step))
        us += [a + (b - a) * i / n for i in range(1, n)]
    us = sorted(us)

    def low(g):
        return -0.5 if j == 0 else min(top_of(j - 1, g), top_of(j, g)) - 0.5

    def face(g, v):
        h, base = top_of(j, g), low(g)
        y = base + (h - base) * v
        give = broken(g, y, j * 9) * min(1.0, max(0.0, h - base - 0.5) / 2.0) * (1.0 if v < 0.99 else 0.35)
        return dir_of(g) * (foot_of(j, g) + 0.45 * v - give) + Vector((0, y, 0))

    def back(g):
        return foot_of(j + 1, g) + 0.8 if j < 2 else FEET[3] + 0.5 * noise.noise((g * 0.3, 1, 1))

    def flat(g, v):
        h = top_of(j, g)
        r = foot_of(j, g) + 0.45 - broken(g, h, j * 9) * 0.35 * min(1.0, max(0.0, h - low(g) - 0.5) / 2.0)
        r += (back(g) - r) * v
        d = dir_of(g) * r
        bump = 0.05 if g < 264 else 0.18
        return d + Vector((0, h + (bump * noise.noise((d.x * 0.5, d.z * 0.5, j)) if 0 < v < 1 else 0.0), 0))

    def outside(g, v):
        h = top_of(2, g)
        y = h - (h + 0.6) * v
        # Contrafuertes y una repisa a media altura: de atrás también es un cerro cortado, no una pared.
        lump = 1.5 * noise.noise((g * 0.09, 0.4 + y * 0.05, 5.0)) + 0.6 * broken(g, y, 40)
        r = back(g) + (0.5 if v < 0.45 else 1.5) * min(1.0, v * 4) - lump * (1 if 0 < v < 1 else 0)
        return dir_of(g) * min(r, 57.6) + Vector((0, y, 0))
    at = lambda g, v, p: ((math.radians(g) * FEET[j] + foot_of(j, g)) * UV * 0.5, p.y * UV * 0.5)
    tone = lambda g, v, p: rock_tone(p, j)
    surf(s, face, us, [k / rows for k in range(rows + 1)], "rock_quarry", tone, (lod,), at, flip=False, smooth=False)
    # Los costados de los bloques quedan torcidos por la roca: se ven de los dos lados.
    edge = lambda g, v: any(abs(g - c[0]) < 0.05 for c in CUTS[j])
    surf(s, face, us, [k / rows for k in range(rows + 1)], "rock_quarry", tone, (lod,), at, edge, True, False)
    lay = [0, 0.33, 0.66, 1] if lod == 0 else [0, 1]
    # Se pisa grava; donde el banco se desmoronó, y en el borde, piedra.
    loose = lambda g: j < 2 and g < 264
    ground = lambda g, v, p: [c * (0.92 + 0.25 * fbm((p.x * 0.2, p.z * 0.2, j), 2)) for c in (0.95, 0.92, 0.86)]
    plan = lambda g, v, p: ((p.x + p.y * 0.7) * UV * 0.6, (p.z + p.y * 0.7) * UV * 0.6)
    surf(s, flat, us, lay, "gravel_ballast", ground, (lod,), plan, lambda g, v: loose(g) and not is_jump(j, g), smooth=False)
    surf(s, flat, us, lay, "rock_quarry", tone, (lod,), plan, lambda g, v: not loose(g) or is_jump(j, g), smooth=False)
    surf(s, flat, us, lay, "rock_quarry", tone, (lod,), plan, edge, True, False)
    if j == 2:
        wide = lambda g, v, p: (math.radians(g) * 56 * UV * 0.33, p.y * UV * 0.33)
        dim = lambda g, v, p: [c * (0.86 + 0.5 * noise.noise((g * 0.07, p.y * 0.12, 7.0))) for c in tone(g, v, p)]
        surf(s, outside, us, [0, 0.12, 0.3, 0.42, 0.5, 0.75, 1] if lod == 0 else [0, 0.45, 1], "rock_quarry", dim, (lod,), wide, flip=False, smooth=False)


for part in range(6):
    s.chunk(f"c{part:02d}")
    g0, g1 = A0 + (A1 - A0) * part / 6, A0 + (A1 - A0) * (part + 1) / 6
    for j in range(3):
        bench(j, g0, g1, 1.5, (6, 6, 5)[j], 0)
        bench(j, g0, g1, 6.0, 2, 1)
# Las dos puntas de la herradura, cortadas a pique.
for g, part, way in ((A0, 0, -1), (A1, 5, 1)):
    s.chunk(f"c{part:02d}")
    e = 0.01 * way
    for j in range(3):
        h, r0, r1 = top_of(j, g - e), foot_of(j, g - e) + 0.3, (foot_of(j + 1, g - e) + 0.9 if j < 2 else FEET[3] + 0.9)
        if h > 0.05:
            out = Vector((math.cos(math.radians(g)), 0, math.sin(math.radians(g)))) * way
            p0, p1 = dir_of(g) * r0, dir_of(g) * r1
            up = Vector((0, h, 0))
            s.poly([p0 - Vector((0, 0.5, 0)), p1 - Vector((0, 0.5, 0)), p1 + up, p0 + up], out, [(0, 0), (r1 * 0.25 - r0 * 0.25, 0), (r1 * 0.25 - r0 * 0.25, h * 0.25), (0, h * 0.25)], "rock_quarry", (0.8, 0.78, 0.74))
# Choques: cada tramo de cada banco, y las rampas en escalones de menos de 0,33 m.
for j in range(3):
    a = A0
    for c in CUTS[j]:
        b, h0, h1 = c[0], c[2], c[3] if len(c) > 3 else c[2]
        n = max(max(1, round((b - a) / 9)), math.ceil(abs(h1 - h0) / 0.33))
        for i in range(n):
            g = a + (b - a) * (i + 0.5) / n
            h = h0 + (h1 - h0) * (i + 0.5) / n
            r0 = foot_of(j, g) + 0.1
            r1 = foot_of(j + 1, g) + 1.2 if j < 2 else FEET[3] + 0.6
            wide = 2 * (r0 + r1) / 2 * math.tan(math.radians((b - a) / n / 2)) + 0.12
            s.push(yaw=-math.radians(g))
            s.solid((0, (h - 0.6) / 2, -(r0 + r1) / 2), (wide, h + 0.6, r1 - r0))
            s.pop()
        a = b


# --- Montañas de grava ------------------------------------------------------------------------------------------------------------
def heap(x, z, r, h, seed, tint=(0.9, 0.9, 0.88)):
    def shape(a, t):
        wob = 1 + 0.16 * noise.noise((math.cos(a) * 1.4 + seed, math.sin(a) * 1.4, seed))
        q = r * t * wob
        y = h * (1 - t) ** 1.08 - 0.12 + 0.10 * h * noise.noise((math.cos(a) * q * 0.7 + seed, math.sin(a) * q * 0.7, seed)) * min(1, 3 * t)
        return (x + math.cos(a) * q, y if t < 0.999 else -0.25, z + math.sin(a) * q)
    for lod, n, m in ((0, 40, 11), (1, 14, 4)):
        surf(s, shape, [2 * math.pi * i / n for i in range(n + 1)], [k / m for k in range(m + 1)], "gravel_ballast",
             lambda a, t, p: [c * (0.80 + 0.3 * fbm((p.x * 0.4, p.y, p.z * 0.4), 3)) for c in tint], (lod,), lambda a, t, p: (p.x * UV, p.z * UV + p.y * 0.2))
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
             tint, BOTH, lambda u, v, p: ((p.x + p.z) * UV, p.y * UV), flip=side > 0, smooth=False)
    s.beam(d, c, 0.14, 0.16, "metal_rust")
    for q in (0.2, 0.5, 0.8):
        s.beam(a.lerp(b, q) + n.normalized() * 0.07, d.lerp(c, q) + n.normalized() * 0.07, 0.07, 0.09, "metal_rust", lods=NEAR)
s.solid((0, 4.38, 0), (2.2, 0.76, 1.95))
s.solid((0, 5.14, 0), (3.4, 0.77, 3.00))
s.solid((0, 5.91, 0), (4.8, 0.78, 4.25))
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
            top_pt = p + side * sg * wide / 2
            s.beam(foot, top_pt, 0.13, 0.13, "metal_rust")
            segs = max(2, math.ceil(p.y / 2.2))
            for i in range(segs):
                m_leg = foot.lerp(top_pt, (i + 0.5) / segs)
                s.solid((m_leg.x, m_leg.y, m_leg.z), (0.2, p.y / segs + 0.04, 0.2))
        for h in (0.35, 0.75):
            q = Vector((p.x, p.y * h, p.z))
            s.beam(q - side * (wide / 2 + 0.10 * p.y * (1 - h)), q + side * (wide / 2 + 0.10 * p.y * (1 - h)), 0.07, 0.07, "metal_rust")
    steps = round(L / 1.4)
    yaw = math.atan2(d.x, d.z)
    step_len = L / steps + 0.04
    for i in range(steps):
        p = a.lerp(b, (i + 0.5) / steps)
        q_truss = p + up * 0.31
        q_belt = p + up * 0.70
        s.solid((q_truss.x, q_truss.y, q_truss.z), (wide + 0.12, 0.58, step_len), yaw, open=True)
        s.solid((q_belt.x, q_belt.y, q_belt.z), (wide + 0.06, 0.20, step_len), yaw)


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
for a in (0.0, math.pi / 4):
    s.solid((0, 11.15, 0), (2.7, 0.60, 2.7), a)
s.solid((0, 11.70, 0), (1.5, 0.50, 1.5))
s.solid((0, 12.08, 0), (0.68, 0.28, 0.68))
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
    if tipped:
        s.push(at.x, 0, at.z, yaw)
        s.solid((-0.58, 0.75, 0.0), (1.24, 1.35, 1.75))
        s.pop()
    else:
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
    # Los que caen donde ahora hay algo no van, pero gastan su azar igual.
    taken = any((p - Vector((x, 0, z))).length < r for x, z, r in ((-31, -30.5, 8.5), (-15, -39, 7.5), (31, -28, 7.5), (-20.5, -21.8, 4.5), (27, 0, 5), (13.5, -14.5, 6), (3, 28, 7)))
    with s.discard() if taken else nullcontext():
        yaw = R.uniform(0, 3)
        stone(s, (p.x, big * 0.24, p.z), (big * 1.3, big * 0.75, big), cuts=2 if big > 0.8 else 1, rough=0.14, yaw=yaw, lods=BOTH if big > 0.8 else NEAR)
        if big > 0.6:
            s.solid((p.x, big * 0.2, p.z), (big * 1.1, big * 0.75, big * 0.85), yaw)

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

# ==================================================================================================================================
# Lo que hace que valga la pena ir: la excavadora de cable, la trituradora de tres pisos, la cinta techada hasta el silo, el volcador
# gigante, el taller y lo que quedó arriba, en los bancos. Todo con su propio azar: no mueve nada de lo de antes.


def on_bench(g, r, y, turn=0.0):
    """Marco a los `g` grados y `r` metros: +X sigue la herradura y -Z sale del pozo."""
    s.push(yaw=-math.radians(g))
    s.push(0, y, -r, turn)


def off_bench():
    s.pop()
    s.pop()


def track(points, wide, seed):
    """Huella de grava: apenas levantada, con los bordes hundidos en el suelo."""
    pts = [Vector((x, 0, z)) for x, z in points]
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + (b - a).length)

    def at(u):
        for i in range(len(pts) - 1):
            if u <= cum[i + 1] or i == len(pts) - 2:
                return pts[i].lerp(pts[i + 1], (u - cum[i]) / (cum[i + 1] - cum[i]))

    def fn(u, v):
        p, d = at(u), at(min(cum[-1], u + 1.5)) - at(max(0.0, u - 1.5))
        side = Vector((-d.z, 0, d.x)).normalized()
        w = wide * (1 + 0.22 * noise.noise((u * 0.2, seed, 0)))
        rut = 0.075 - (0.05 if 0.4 < abs(v) < 0.6 else 0.0) + 0.02 * noise.noise((u * 0.7, v * 3, seed))
        edge = min(1.0, 6 * min(u, cum[-1] - u) / cum[-1])
        return p + side * v * w / 2 + Vector((0, (rut if abs(v) < 0.99 else -0.12) * edge - 0.03 * (1 - edge), 0))
    for lod, step, vs in ((0, 2.2, [-1, -0.82, -0.62, -0.42, 0, 0.42, 0.62, 0.82, 1]), (1, 7.0, [-1, -0.8, 0.8, 1])):
        n = max(2, round(cum[-1] / step))
        surf(s, fn, [cum[-1] * i / n for i in range(n + 1)], vs, "gravel_ballast", lambda u, v, p: [c * (0.66 if 0.4 < abs(v) < 0.65 else 0.86) for c in (0.92, 0.88, 0.8)], (lod,),
             lambda u, v, p: (p.x * UV, p.z * UV), flip=True)


def cut_block(x, y, z, size, yaw=0.0, solid=True):
    """Bloque cortado a máquina, con las marcas de los barrenos en un costado."""
    s.push(x, y, z, yaw)
    w, h, d = size
    t = s.tint(0.08, 0.98)
    s.box((0, h / 2, 0), size, "rock_quarry", t, BOTH, step=1.1)
    for i in range(int(w / 0.3)):
        s.box((-w / 2 + 0.2 + i * 0.3, h / 2, -d / 2 - 0.008), (0.045, h * 0.94, 0.02), "rock_quarry", [c * 0.55 for c in t], NEAR, step=9)
    if solid:
        s.solid((0, h / 2, 0), size)
    s.pop()


with s.aside(90):
    # --- La excavadora de cable, con la pluma cruzada sobre el camino de entrada -------------------------------------------------------
    s.chunk("c18")
    s.push(31.0, 0, -28.0, math.pi / 2 + 0.15)
    dragline(s)
    s.lamp((0, 19.6, -25.9), 22.0, 0xFF6A3C)
    s.tube((0, 18.3, -26.0), (0, 19.5, -26.0), 0.03, sides=5, mat="metal_rust")
    s.tube((0, 19.5, -26.0), (0, 19.75, -26.0), 0.09, sides=8, mat="lamp_glow", tint=(1, 0.5, 0.3))
    s.spot((0.35, 18.3, -25.35), 0.0, 2)
    s.pop()

    # --- El volcador gigante ------------------------------------------------------------------------------------------------------------
    s.chunk("c19")
    s.push(-15.0, 0, -39.0, -0.64)
    haul_truck(s)
    s.spot((0.9, 3.1, 0.6), 0.25, 1)
    s.pop()

    # --- La trituradora de tres pisos, al fondo ---------------------------------------------------------------------------------------
    s.chunk("c20")
    MX, MZ, F1, F2 = 3.0, 28.0, LOW, 8.4
    s.push(MX, 0, MZ)
    for x in (-3.5, 3.5):
        for z in (-3.4, 3.4):
            leg(s, x, z, 0.0, 11.4 + (0.5 if z < 0 else 0.0), 0.26)
        for y0, y1 in ((0.4, 4.2), (F1 + 0.2, F2 - 0.3)):
            bar(s, (x, y0, -3.4), (x, y1, 3.4), 0.1, None)
            bar(s, (x, y0, 3.4), (x, y1, -3.4), 0.1, None)
    bar(s, (-3.5, 0.4, 3.4), (3.5, 4.2, 3.4), 0.1, None)
    bar(s, (3.5, 0.4, 3.4), (-3.5, 4.2, 3.4), 0.1, None)
    # Boca de salida, entre las patas, con lo último que molió.
    s.box((-1.3, 3.4, 0.2), (2.0, 2.2, 2.0), "metal_painted", YELLOW, BOTH, True, 1.2)
    s.tube((-1.3, 2.4, 0.2), (-1.3, 1.7, 0.2), 0.85, 0.5, sides=12, mat="metal_rust", caps=False)
    s.solid((-1.3, 2.0, 0.2), (1.1, 0.7, 1.1))
    mound(s, -1.3, 0.2, 2.4, 1.5)
    # Primer piso: la trituradora de cono y sus volantes.
    deck(s, -3.7, 3.7, -3.6, 3.6, F1)
    s.box((-1.5, F1 + 0.55, 0.3), (2.0, 1.1, 2.0), "metal_painted", YELLOW, BOTH, True, 1.2)
    s.tube((-1.5, F1 + 1.1, 0.3), (-1.5, F1 + 2.1, 0.3), 0.7, 1.05, sides=16, mat="metal_rust", tint=(0.8, 0.74, 0.7))
    s.solid((-1.5, F1 + 1.6, 0.3), (1.7, 1.1, 1.7))
    for x in (-2.72, -0.28):
        s.tube((x - 0.07, F1 + 0.8, 0.3), (x + 0.07, F1 + 0.8, 0.3), 0.75, sides=18, mat="metal_rust", tint=(0.62, 0.57, 0.53))
    s.box((-2.9, F1 + 0.6, 2.7), (1.1, 1.2, 0.8), "metal_painted", (0.42, 0.48, 0.42), BOTH, True, 9)
    # Escalera de afuera, por el frente, y la de adentro.
    flight(s, (4.55, 0.0, -4.35), (-0.55, F1, -4.35), 1.25)
    s.box((-1.35, F1 - 0.05, -4.3), (1.6, 0.1, 1.45), "metal_rust", None, BOTH, step=9)
    s.solid((-1.35, F1 - 0.1, -4.3), (1.6, 0.2, 1.45))
    rails(s, [(-0.55, F1, -4.98), (-2.12, F1, -4.98), (-2.12, F1, -3.6), (-3.62, F1, -3.52)])
    rails(s, [(-0.55, F1, -3.55), (3.62, F1, -3.52)])
    flight(s, (2.95, F1, -2.7), (2.95, F2, 1.5), 1.2, (1, 0))
    # Segundo piso: la zaranda y el tambor de la cinta.
    deck(s, -3.7, 2.25, -3.6, 3.6, F2)
    deck(s, 2.25, 3.7, 1.5, 3.6, F2, beams=False)
    deck(s, 2.25, 3.7, -3.6, -2.95, F2, beams=False)
    rails(s, [(2.28, F2, 1.5), (2.28, F2, -2.95), (3.55, F2, -2.95)])
    s.push(-0.5, F2 + 0.85, 0.45, 0.0, 0.0, 0.16)
    s.box((0, 0, 0), (2.7, 0.7, 1.5), "metal_painted", (0.55, 0.60, 0.56), BOTH, step=1.2)
    s.box((0, 0.37, 0), (2.5, 0.06, 1.3), "metal_rust", (0.4, 0.38, 0.36), BOTH, step=9)
    s.pop()
    s.solid((-0.5, F2 + 0.65, 0.45), (2.7, 1.3, 1.5))
    s.spot((-2.75, F2, 2.75), 0.0, 1)
    s.lantern(1.2, F2 + 2.45, -2.6, reach=13.0)
    # Chapas y techo: faltan paños a propósito, para que se vea la gente de afuera.
    s.sheet_wall((-3.6, 3.6), (3.6, 3.6), F2, 11.2, holes=[(1.2, F2 + 1.0, 3.0, F2 + 2.0)], out=-1, rust=0.75, missing=0.05)
    s.sheet_wall((3.6, -3.6), (3.6, 3.6), F1, 11.2, holes=[(2.2, F1 + 4.8, 4.6, F1 + 6.0)], out=1, rust=0.75, missing=0.04, top=lambda t: 11.7 - 0.5 * t)
    s.sheet_wall((-3.6, -3.6), (3.6, -3.6), F2, 11.6, holes=[(0.7, F2 + 1.0, 3.0, F2 + 2.1), (4.4, F2 + 1.0, 6.2, F2 + 2.1)], out=1, rust=0.75, missing=0.04)
    s.sheet_wall((-3.6, 0.5), (-3.6, 3.6), F2, 11.2, out=-1, rust=0.75, top=lambda t: 11.4 - 0.2 * t)
    s.sheet_wall((-3.6, 3.6), (3.6, 3.6), F1, F2 - 0.2, holes=[(3.0, F1, 5.0, F1 + 2.4)], out=-1, rust=0.75, missing=0.08)
    tin_roof(s, (-4.0, 11.85, -4.0), (8.0, 0, 0), (0, -0.62, 8.0), base=0.9)
    # Puente al primer banco: por ahí descargaban los camiones.
    rails(s, [(-3.62, F1, -3.52), (-3.62, F1, 3.4)])
    catwalk(s, (0.4, F1, 3.6), (0.4, F1, 11.9), 1.7)
    for z in (6.3, 9.0):
        for x in (-0.35, 1.15):
            leg(s, x, z, 0.0, F1 - 0.3, 0.14)
        bar(s, (-0.35, 0.5, z), (1.15, F1 - 0.4, z), 0.07, None)
    s.pop()

    # --- Cinta techada de la trituradora al silo -------------------------------------------------------------------------------------------
    s.chunk("c21")
    ST = 10.62
    ga, gb = Vector((MX - 3.45, F2, MZ - 1.75)), Vector((-22.5 + math.sin(math.radians(137)) * 3.75, ST, 4.5 - math.cos(math.radians(137)) * 3.75))
    gd = (gb - ga)
    gs = Vector((-gd.z, 0, gd.x)).normalized()
    walk = gs * -0.55
    catwalk(s, ga + walk, gb + walk, 1.15, (0, 0), "metal_rust")
    # La goma, al lado de donde se camina, con lo que quedó arriba.
    for flip in (False, True):
        surf(s, lambda u, v: ga.lerp(gb, u) + gs * (0.62 + v * 0.45) + Vector((0, 0.42 + 0.10 * v * v, 0)), [i / 14 for i in range(15)], [-1, 0, 1], "asphalt_cracked", (0.4, 0.4, 0.4), BOTH, lambda u, v, p: (v * 0.25, u * 14), flip=flip)
    for e in (0.12, 1.12):
        bar(s, ga + gs * e + Vector((0, 0.30, 0)), gb + gs * e + Vector((0, 0.30, 0)), 0.08, 0.16)
        bar(s, ga + gs * e - Vector((0, 0.16, 0)), gb + gs * e - Vector((0, 0.16, 0)), 0.08, 0.2)
    m = 9
    gy = math.atan2(-gd.z, gd.x)
    for i in range(m):
        c = ga.lerp(gb, (i + 0.5) / m) + gs * 0.62
        s.solid((c.x, c.y + 0.12, c.z), (Vector((gd.x, 0, gd.z)).length / m + 0.03, 0.80, 1.05), gy)
    for i in range(16):
        c = ga.lerp(gb, R.uniform(0.05, 0.95)) + gs * R.uniform(0.35, 0.9)
        big = R.uniform(0.14, 0.32)
        stone(s, (c.x, c.y + 0.48 + big * 0.2, c.z), (big, big * 0.8, big), "rock_quarry", cuts=0, yaw=R.uniform(0, 3))
    for sg in (-1.16, 1.2):
        rails(s, [ga + gs * sg + gd * 0.03, gb + gs * sg - gd * 0.02], every=3.4)
    # Techo de medio punto, a tramos: donde falta se ve el cielo y se la reconoce de lejos.
    for i in range(12):
        if i in (3, 7, 8):
            continue
        a, b = ga.lerp(gb, i / 12), ga.lerp(gb, (i + 1) / 12)
        for q in (a, b):
            for e in (-1.16, 1.2):
                bar(s, q + gs * e + Vector((0, 1.0, 0)), q + gs * e + Vector((0, 2.15, 0)), 0.06, None)
        prof = [(-1.25, 2.1), (-0.65, 2.55), (0.65, 2.55), (1.25, 2.1)]
        mat, t = R.choice(["corrugated_rust", "corrugated_grey"]), s.tint(0.12, 0.92)
        for (x0, y0), (x1, y1) in zip(prof, prof[1:]):
            for k, up in ((0.0, 1), (-0.03, -1)):
                q = [a + gs * x0 + Vector((0, y0 + k, 0)), a + gs * x1 + Vector((0, y1 + k, 0)), b + gs * x1 + Vector((0, y1 + k, 0)), b + gs * x0 + Vector((0, y0 + k, 0))]
                L = (b - a).length * UV
                s.poly(q, (gs * -(y1 - y0) + Vector((0, x1 - x0, 0))) * up, [(0, 0), (0.4, 0), (0.4, L), (0, L)], mat, t if up > 0 else [c * 0.7 for c in t])
        mid = (a + b) / 2
        seg_len = Vector((gd.x, 0, gd.z)).length / 12 + 0.04
        s.solid((mid.x, mid.y + 2.56, mid.z), (seg_len, 0.14, 1.32), gy)
        for e in (-1, 1):
            eave = mid + gs * (e * 0.95)
            s.solid((eave.x, eave.y + 2.34, eave.z), (seg_len, 0.36, 0.64), gy)
    for t in (0.36, 0.70):
        c = ga.lerp(gb, t)
        for e in (-1, 1):
            top, base = c + gs * e * 0.9 - Vector((0, 0.3, 0)), Vector((c.x, -0.2, c.z)) + gs * e * 1.9
            bar(s, base, top, 0.2, None)
            segs = 4
            dy = (top.y - base.y) / segs
            for k in range(segs):
                m_leg = base.lerp(top, (k + 0.5) / segs)
                s.solid((m_leg.x, m_leg.y, m_leg.z), (0.28, dy + 0.04, 0.28))
        for h in (0.3, 0.6, 0.85):
            w = 1.9 - h
            y = -0.2 + (c.y - 0.1) * h
            bar(s, Vector((c.x, y, c.z)) - gs * w, Vector((c.x, y, c.z)) + gs * w, 0.12, None)

    # --- El silo: escalera en espiral y balcón ------------------------------------------------------------------------------------------------
    s.chunk("c22")
    s.push(-22.5, 0, 4.5)
    N, T0, T1 = 31, 18.0, 258.0
    for i in range(N):
        g, y = T0 + (T1 - T0) * (i + 0.5) / N, ST * (i + 1) / N
        s.push(yaw=-math.radians(g))
        s.box((0, y - 0.03, -3.12), (0.44, 0.06, 1.05), "metal_rust", s.tint(0.08, 0.8), BOTH if i % 2 else NEAR, step=9)
        s.solid((0, y - 0.08, -3.12), (0.47, 0.16, 1.1))
        if i % 3 == 0:
            bar(s, (0, y - 0.05, -2.45), (0, y - 0.05, -3.6), 0.07, 0.1, lods=NEAR)
        s.pop()
    ringed = lambda g, r, y: dir_of(g) * r + Vector((0, y, 0))
    for i in range(0, N, 3):
        a, b = T0 + (T1 - T0) * i / N, T0 + (T1 - T0) * min(N, i + 3) / N
        rails(s, [ringed(a, 3.68, ST * i / N + 0.2), ringed(b, 3.68, ST * min(N, i + 3) / N)], every=1.6)
        bar(s, ringed(a, 3.66, ST * i / N), ringed(b, 3.66, ST * min(N, i + 3) / N - 0.1), 0.05, 0.22)
    P0, P1, M = 258.0, 547.0, 16
    for i in range(M):
        g0, g1 = P0 + (P1 - P0) * i / M, P0 + (P1 - P0) * (i + 1) / M
        q = [ringed(g0, 2.45, ST), ringed(g1, 2.45, ST), ringed(g1, 3.95, ST), ringed(g0, 3.95, ST)]
        for way, k in ((1, 0.0), (-1, -0.08)):
            s.poly([p + Vector((0, k, 0)) for p in q], (0, way, 0), [(p.x * UV, p.z * UV) for p in q], "metal_rust", (0.72, 0.66, 0.6) if way > 0 else (0.4, 0.37, 0.34))
        s.poly([q[2], q[3], q[3] - Vector((0, 0.16, 0)), q[2] - Vector((0, 0.16, 0))], dir_of((g0 + g1) / 2), [(0, 0), (0.8, 0), (0.8, 0.08), (0, 0.08)], "metal_rust", (0.7, 0.64, 0.58))
        s.push(yaw=-math.radians((g0 + g1) / 2))
        s.solid((0, ST - 0.1, -3.2), (2 * 3.95 * math.tan(math.radians((g1 - g0) / 2)) - 0.02, 0.2, 1.6))
        s.pop()
        bar(s, ringed(g0, 2.45, ST - 1.0), ringed(g0, 3.85, ST - 0.1), 0.07, None, lods=NEAR)
        if not (g0 < 497 + 12 and g1 > 497 - 12):
            rails(s, [ringed(g0, 3.88, ST), ringed(g1, 3.88, ST)], every=1.8)
    rails(s, [ringed(P1, 2.6, ST), ringed(P1, 3.88, ST)])
    s.lantern(0.0, ST + 2.1, -3.0, arm=(0.0, 0.7), reach=20.0)
    at = ringed(167, 3.2, ST)
    s.spot((at.x, ST, at.z), -math.radians(167), 1)
    s.pop()

    # --- Taller ---------------------------------------------------------------------------------------------------------------------------------
    s.chunk("c23")
    s.push(-31.0, 0, -30.5, -1.12)
    s.box((0, 0.02, 0), (12.6, 0.2, 8.6), "concrete_worn", (0.72, 0.72, 0.69), BOTH, step=2.0, skip=("-y",))
    s.solid((0, 0.02, 0), (12.6, 0.2, 8.6))
    G = 0.12
    slope = lambda t: 5.9 - 0.8 * t
    s.sheet_wall((-6, -4), (6, -4), G, 5.9, holes=[(0.7, G, 5.4, 4.2), (6.6, G, 11.3, 4.2)], out=1, rust=0.55)
    s.sheet_wall((-6, 4), (6, 4), G, 5.1, holes=[(7.4, 3.4, 9.6, 4.5)], out=-1, rust=0.6)
    s.sheet_wall((-6, -4), (-6, 4), G, 5.1, holes=[(3.0, 1.4, 5.2, 2.6)], out=-1, rust=0.6, top=slope)
    s.sheet_wall((6, -4), (6, 4), G, 5.1, holes=[(1.4, G, 2.6, G + 2.15)], out=1, rust=0.6, top=slope)
    s.window((-6, -1.0), (-6, 1.2), 1.4, 2.6)
    s.window((1.4, 4), (3.6, 4), 3.4, 4.5)
    tin_roof(s, (-6.5, 6.02, -4.6), (13.0, 0, 0), (0, -0.92, 9.2), missing=0.08, base=0.9)
    # Un portón a medio bajar.
    s.box((2.95, 3.45, -3.96), (4.7, 1.6, 0.06), "corrugated_grey", (0.62, 0.70, 0.66), BOTH, step=1.5)
    s.solid((2.95, 3.45, -3.96), (4.7, 1.6, 0.1))
    s.tube((0.6, 4.35, -3.85), (5.3, 4.35, -3.85), 0.24, sides=10, mat="metal_rust")
    # Entrepiso con su escalera.
    deck(s, 1.4, 5.85, 0.4, 3.85, 2.9, "planks_weathered")
    leg(s, 1.5, 0.5, G, 2.7, 0.14)
    leg(s, 5.7, 0.5, G, 2.7, 0.14)
    flight(s, (-2.5, G, 3.15), (1.4, 2.9, 3.15), 1.35, (1, 0), "planks_weathered")
    rails(s, [(1.45, 2.9, 2.44), (1.45, 2.9, 0.45), (5.8, 2.9, 0.45)])
    s.spot((4.9, 2.9, 2.9), 0.0, 0)
    tyre(s, 4.9, 3.05, 1.2, 0.5, 0.3, None, 14, True)
    # Banco de trabajo, motor en su caballete y estantes.
    s.box((-4.75, G + 0.86, 3.4), (2.1, 0.08, 0.8), "planks_weathered", (0.66, 0.6, 0.52), BOTH, step=9)
    for x in (-5.65, -3.85):
        s.box((x, G + 0.42, 3.4), (0.1, 0.82, 0.7), "metal_rust", None, NEAR, step=9)
    s.solid((-4.75, G + 0.45, 3.4), (2.1, 0.9, 0.8))
    for i in range(7):
        s.box((-5.6 + i * 0.28, G + 0.96, 3.3 + R.uniform(-0.2, 0.2)), (R.uniform(0.1, 0.26), R.uniform(0.06, 0.2), R.uniform(0.1, 0.24)), R.choice(["metal_rust", "metal_painted"]), s.tint(0.3, 0.6), NEAR, step=9)
    s.box((-4.75, 2.2, 3.86), (2.1, 1.1, 0.04), "planks_weathered", (0.5, 0.46, 0.4), NEAR, step=9)
    for i in range(9):
        bar(s, (-5.6 + i * 0.21, 2.5, 3.8), (-5.6 + i * 0.21, 1.9 + 0.1 * (i % 3), 3.8), 0.03, 0.05, lods=NEAR)
    s.push(-3.4, G, -0.4, 0.3)
    s.box((0, 0.75, 0), (1.0, 0.8, 1.7), "metal_painted", (0.45, 0.42, 0.38), BOTH, True, 0.9)
    for i in range(4):
        s.tube((-0.3, 1.15, -0.6 + i * 0.4), (-0.3, 1.35, -0.6 + i * 0.4), 0.1, sides=8, mat="metal_rust", lods=NEAR)
    for x in (-0.6, 0.6):
        bar(s, (x, 0.05, -0.9), (x, 0.05, 0.9), 0.1)
        bar(s, (x, 0.1, 0), (x * 0.6, 0.5, 0), 0.1)
    s.pop()
    bar(s, (-5.9, 5.0, -1.2), (5.9, 5.0, -1.2), 0.18, 0.3)
    wire(s, (-3.4, 4.9, -1.2), (-3.4, 2.2, -0.9), r=0.02)
    s.lantern(-1.0, 4.0, -1.4, reach=14.0)
    for x, z, q in ((3.2, 1.6, None), (3.9, 1.9, None), (2.6, 2.1, None)):
        s.drum(x, z, G, q, tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.55, 0.52, 0.4)]))
    s.pop()

    # --- El patio: huellas, montones, contenedores, caños y bloques en fila ------------------------------------------------------------------------
    s.chunk("c24")
    track([(0.5, -57), (2.0, -44), (0.5, -32), (1.5, -18), (3.0, -6), (1.0, 6), (-3.0, 20)], 6.5, 1.0)
    track([(1.0, -34), (12, -20), (22, -14), (31, -15), (38.5, -18.0)], 6.0, 2.0)
    track([(0.5, -30), (-9, -29), (-19, -29), (-25, -28.5)], 5.5, 3.0)
    container(s, -20.5, -21.8, 0.35, (0.34, 0.46, 0.60))
    container(s, 27.5, -1.2, -0.5, (0.66, 0.32, 0.22), open_end=False)
    container(s, 26.9, 1.9, -0.42, (0.50, 0.54, 0.44))
    mound(s, 13.5, -14.5, 3.4, 1.9, (0.80, 0.76, 0.70), 1.7, 0.4)
    mound(s, 32.0, 3.5, 3.0, 1.8, (0.95, 0.90, 0.82))
    mound(s, -4.5, 31.5, 3.4, 2.4, (0.88, 0.87, 0.84))
    mound(s, -14.5, 27.0, 4.2, 2.8, (0.72, 0.70, 0.66), 1.4, 0.7)
    s.chunk("c25")
    pipes(s, 13.0, -31.5, 1.35, 0.36, 5.4)
    pipes(s, -31.0, 13.5, 0.5, 0.18, 6.0, (6, 5, 4), "metal_rust", (0.8, 0.72, 0.64))
    for i, (x, z) in enumerate(((13.0, -40.0), (16.2, -41.2), (19.4, -42.4), (14.4, -43.6), (17.8, -45.0))):
        cut_block(x, -0.05, z, (2.4, 1.35, 1.5), 0.36 + R.uniform(-0.06, 0.06))
        if i in (1, 3):
            cut_block(x + 0.1, 1.31, z - 0.05, (2.2, 1.2, 1.4), 0.36 + R.uniform(-0.1, 0.1))
    for x, z, k in ((-23.5, -40.5, 3), (-24.9, -39.2, 2), (-9.0, -31.5, 1)):
        for i in range(k):
            tyre(s, x + R.uniform(-.08, .08), 0.42 + i * 0.86, z + R.uniform(-.08, .08), 1.3, 0.85, None, 18, True)
        s.solid((x, k * 0.43, z), (2.2, k * 0.86, 2.2))
    spool(s, 7.5, -9.5, 0.0, 0.9, 0.9)
    spool(s, -12.0, -20.5, 0.0, 0.7, 0.7)
    for x, z in ((20.5, -17.5), (21.2, -17.9), (20.4, -18.3), (-25.6, -35.8), (-26.3, -36.3)):
        s.drum(x, z, tint=R.choice([(0.45, 0.55, 0.62), (0.70, 0.36, 0.26), (0.75, 0.72, 0.6)]))

    # --- Arriba, en los bancos --------------------------------------------------------------------------------------------------------------------
    # Escaleras de chapa del lado del silo: del patio al primer banco y de ahí al segundo.
    s.chunk("c26")
    on_bench(256, 38.15, 0.0)
    flight(s, (-6.6, 0, 0), (-1.2, LOW, 0), 1.25)
    s.box((-0.4, LOW - 0.06, -0.3), (1.7, 0.12, 2.0), "metal_rust", None, BOTH, step=9)
    s.solid((-0.4, LOW - 0.1, -0.3), (1.7, 0.2, 2.0))
    rails(s, [(-1.2, LOW, 0.66), (0.42, LOW, 0.66), (0.42, LOW, -1.0)])
    for x in (-1.1, 0.35):
        leg(s, x, 0.55, 0, LOW - 0.15, 0.12)
    off_bench()
    on_bench(238, 44.65, 0.0)
    flight(s, (5.4, LOW, 0), (0.2, MID, 0), 1.25)
    s.box((-0.6, MID - 0.06, -0.35), (1.7, 0.12, 2.0), "metal_rust", None, BOTH, step=9)
    s.solid((-0.6, MID - 0.1, -0.35), (1.7, 0.2, 2.0))
    rails(s, [(0.2, MID, 0.62), (-1.42, MID, 0.62), (-1.42, MID, -1.0)])
    for x in (-1.35, 0.1):
        leg(s, x, 0.5, LOW, MID - 0.15, 0.12)
    off_bench()
    # La grúa de los bloques, en la plaza de la primera rampa, y los que ya habían cortado.
    s.chunk("c27")
    on_bench(110.5, 46.8, LOW)
    derrick(s, 15.0, 12.0, math.pi - 0.75, 0.6)
    off_bench()
    for g, r, w in ((97, 48.6, 2.3), (99.8, 48.9, 2.2), (102.6, 48.7, 2.4), (98.4, 46.9, 2.0)):
        on_bench(g, r, LOW - 0.04)
        cut_block(0, 0, 0, (w, 1.3, 1.4), R.uniform(-0.12, 0.12))
        if g > 102:
            cut_block(0, 1.3, 0, (w * 0.9, 1.1, 1.3), 0.1)
        off_bench()
    # Pasarela de tablones sobre el tajo del segundo banco.
    a, b = dir_of(156.4) * 48.0 + Vector((0, MID, 0)), dir_of(162.2) * 48.0 + Vector((0, MID, 0))
    catwalk(s, a, b, 1.35, (1, 1), "planks_weathered", (0.72, 0.66, 0.58))
    # Barrenos: la perforadora, su compresor y la fila de agujeros marcada con estacas.
    s.chunk("c28")
    on_bench(192, 49.2, MID, 0.5)
    drill_rig(s)
    off_bench()
    on_bench(198.5, 49.6, MID, 1.4)
    s.box((0, 0.85, 0), (1.5, 0.9, 2.4), "metal_painted", (0.70, 0.36, 0.20), BOTH, True, 1.2)
    for x in (-0.75, 0.75):
        tyre(s, x, 0.36, 0.3, 0.37, 0.2, sides=14)
    s.tube((0, 0.5, -1.2), (0, 0.45, -2.2), 0.05, sides=6, mat="metal_rust")
    off_bench()
    for i in range(9):
        q = dir_of(182 + i * 2.6) * 46.6
        s.tube((q.x, MID - 0.1, q.z), (q.x + 0.05, MID + 0.75, q.z), 0.025, sides=4, mat="planks_weathered", lods=NEAR)
        s.box((q.x + 0.05, MID + 0.66, q.z), (0.16, 0.12, 0.02), "canvas_worn", (0.8, 0.25, 0.15), NEAR, step=9)
    # Polvorines chicos del segundo banco, contra la pared.
    for g in (252.0, 258.0):
        on_bench(g, 50.1, MID, math.pi)
        s.box((0, 0.85, 0), (1.7, 1.7, 1.4), "concrete_worn", (0.8, 0.8, 0.77), BOTH, True, 1.0)
        s.box((0, 1.78, 0), (2.0, 0.16, 1.7), "concrete_mossy", (0.85, 0.85, 0.82), BOTH, True, 9)
        s.box((0, 0.8, -0.72), (0.9, 1.4, 0.05), "metal_painted", (0.62, 0.16, 0.12), BOTH, step=9)
        off_bench()
    # La casilla del borde: lo más alto a lo que se llega, con vista a todo el pozo.
    on_bench(222, 53.9, HIGH)
    s.box((0, 0.02, 0), (3.6, 0.16, 3.0), "concrete_worn", (0.75, 0.75, 0.72), BOTH, True, 9, ("-y",))
    s.sheet_wall((-1.7, 1.35), (1.7, 1.35), 0.1, 2.5, holes=[(1.1, 0.1, 2.3, 2.2)], out=-1, rust=0.7)
    s.sheet_wall((-1.7, -1.35), (1.7, -1.35), 0.1, 2.3, holes=[(0.8, 1.2, 2.6, 1.9)], out=1, rust=0.7)
    s.sheet_wall((-1.7, -1.35), (-1.7, 1.35), 0.1, 2.3, holes=[(0.8, 1.2, 1.9, 1.9)], out=-1, rust=0.7)
    s.sheet_wall((1.7, -1.35), (1.7, 1.35), 0.1, 2.3, out=1, rust=0.7)
    tin_roof(s, (-2.1, 2.72, 1.75), (4.2, 0, 0), (0, -0.4, -3.5), base=0.9)
    s.spot((0.4, 0.1, -0.72), 0.0, 2)
    s.tube((2.3, -0.3, 0.9), (2.3, 6.2, 0.9), 0.06, sides=6, mat="metal_rust")
    s.solid((2.3, 3.0, 0.9), (0.16, 6.4, 0.16))
    s.tube((2.3, 6.2, 0.9), (2.3, 6.5, 0.9), 0.14, sides=8, mat="lamp_glow", tint=(1, 0.95, 0.8))
    s.lamp((2.3, 6.4, 0.9), 26.0, 0xFFDDAA)
    off_bench()
    pts = [dir_of(g) * 55.4 + Vector((0, HIGH, 0)) for g in (206, 212, 218)]
    rails(s, pts, every=3.0)
    rails(s, [dir_of(g) * 55.4 + Vector((0, HIGH, 0)) for g in (226, 230, 233.5)], every=3.0)
    # Peñascos: al pie de los frentes y en el tajo, sin tapar las escaleras ni el puente.
    s.chunk("c29")
    for g, r, big in ((97, 37.2, 1.9), (103, 38.0, 1.3), (113, 37.4, 2.2), (124, 38.2, 1.6), (131, 37.0, 2.4), (134, 36.0, 1.2), (147, 37.6, 1.8), (156, 38.2, 1.4), (165, 37.4, 2.0), (188, 37.6, 2.1), (196, 38.4, 1.5),
                      (206, 37.2, 2.3), (211, 36.2, 1.3), (219, 37.8, 1.7), (228, 37.3, 2.0), (268, 38.4, 1.4), (290, 37.8, 2.0), (285, 38.6, 1.3)):
        c = dir_of(g) * r
        yaw = R.uniform(0, 3)
        stone(s, (c.x, big * 0.22, c.z), (big * 1.25, big * 0.85, big), cuts=1, rough=0.2, yaw=yaw, lods=BOTH)
        s.solid((c.x, big * 0.2, c.z), (big, big * 0.8, big * 0.85), yaw)
    for g, r, y, big in ((158.2, 47.0, LOW, 1.7), (160.5, 49.6, LOW, 2.1), (158.0, 50.2, LOW, 1.3), (138, 43.2, LOW, 1.2), (207, 43.8, LOW, 1.5), (216, 49.8, MID, 1.6), (171, 49.9, MID, 1.4), (232, 54.6, HIGH, 1.5)):
        c = dir_of(g) * r
        yaw = R.uniform(0, 3)
        stone(s, (c.x, y + big * 0.25, c.z), (big * 1.2, big * 0.85, big), cuts=1, rough=0.2, yaw=yaw, lods=BOTH)
        s.solid((c.x, y + big * 0.22, c.z), (big, big * 0.8, big * 0.85), yaw)
    for i in range(46):
        g = R.uniform(94, 290)
        r, y = R.choice([(R.uniform(34.5, 38.2), 0.0), (R.uniform(43.0, 44.8), LOW), (R.uniform(49.2, 50.6), MID)])
        if y > 0 and (g > 262 or (y == MID and (g < 148 or 155 < g < 163))):
            y, r = 0.0, R.uniform(35.5, 38.2)
        big = R.uniform(0.2, 0.55)
        c = dir_of(g) * r
        stone(s, (c.x, y + big * 0.2, c.z), (big * 1.2, big * 0.8, big), cuts=0, yaw=R.uniform(0, 3))

    # --- Hitos 2B: torre de trituración con tolva gigante y castillete, y acopios jerárquicos -----------------------------------------------
    s.chunk("c30")
    TRX, TRZ = 3.0, 28.0
    with s.aside(96):
        s.push(TRX, 0, TRZ)
        UP = Vector((0, 1, 0))
        ROOF, TOP = 11.92, 26.0
        # Cuatro columnas nuevas sobre las de la trituradora, de 12,15 a 26 m (choque nuevo sin tocar lo de abajo).
        for x in (-3.55, 3.55):
            for z in (-3.5, 3.5):
                bar(s, (x, 11.95, z), (x, TOP, z), 0.5, 0.55, "metal_rust", s.tint(0.08, 0.9))
                s.solid((x, (12.15 + TOP) / 2, z), (0.52, TOP - 12.15, 0.52))
        for y0, y1 in ((12.6, 17.4), (17.4, 22.2), (22.2, 25.4)):
            for sx in (-3.55, 3.55):
                bar(s, (sx, y0, -3.5), (sx, y1, 3.5), 0.13, 0.16, "metal_rust", s.tint(0.08, 0.86))
                bar(s, (sx, y1, -3.5), (sx, y0, 3.5), 0.11, 0.13, "metal_rust", s.tint(0.08, 0.82), lods=NEAR)
            for sz in (-3.5, 3.5):
                bar(s, (-3.55, y0, sz), (3.55, y1, sz), 0.13, 0.16, "metal_rust", s.tint(0.08, 0.86))
                bar(s, (3.55, y0, sz), (-3.55, y1, sz), 0.11, 0.13, "metal_rust", s.tint(0.08, 0.82), lods=NEAR)
        # Tolva enorme: tronco de pirámide invertido, de 1,7 m de medio lado abajo a 5,05 arriba.
        YB, YT, WB, WT = 15.8, 25.4, 1.7, 5.05
        dy = YT - YB

        def hopper_side(axis, sign):
            def at(u, v):
                half = WB + (WT - WB) * v
                y = YB + dy * v
                if axis == 0:
                    return Vector((sign * half, y, u * half))
                return Vector((u * half, y, sign * half))
            nrm = Vector((0, 1, 0))
            if axis == 0:
                nrm = Vector((sign * dy, -(WT - WB), 0)).normalized()
            else:
                nrm = Vector((0, -(WT - WB), sign * dy)).normalized()
            us_, vs_ = [-1, 0, 1], [0, 1 / 3, 2 / 3, 1]
            for i in range(len(us_) - 1):
                for k in range(len(vs_) - 1):
                    a, b = us_[i], us_[i + 1]
                    c, d = vs_[k], vs_[k + 1]
                    pts = [at(a, c), at(b, c), at(b, d), at(a, d)]
                    tone = (0.84 * R.uniform(0.9, 1.06), 0.63 * R.uniform(0.9, 1.06), 0.2 * R.uniform(0.9, 1.06))
                    uvs = [(a * 2.5, c * 5.0), (b * 2.5, c * 5.0), (b * 2.5, d * 5.0), (a * 2.5, d * 5.0)]
                    s.poly(pts, nrm, uvs, "metal_painted", tone, BOTH)
                    s.poly([p - nrm * 0.08 for p in pts], -nrm, uvs, "metal_painted", [c * 0.72 for c in tone], BOTH)
            # Refuerzos horizontales y verticales sobre la cara.
            for v in (0.0, 1 / 3, 2 / 3, 1.0):
                half = WB + (WT - WB) * v
                y = YB + dy * v
                p0, p1 = (at(-1, v), at(1, v))
                bar(s, p0 + nrm * 0.08, p1 + nrm * 0.08, 0.16, 0.2, "metal_rust", (0.72, 0.58, 0.5))
            for u in (-1, -0.5, 0.0, 0.5, 1):
                bar(s, at(u, 0.0) + nrm * 0.06, at(u, 1.0) + nrm * 0.06, 0.12, 0.14, "metal_rust", (0.68, 0.55, 0.47), lods=NEAR)

        for axis in (0, 1):
            for sign in (-1, 1):
                hopper_side(axis, sign)
        # Boca de descarga hacia el techo de la trituradora.
        s.box((0, 13.7, 0), (2.7, 4.3, 2.7), "metal_painted", (0.62, 0.58, 0.52), BOTH, step=1.4)
        for y in (12.4, 14.1, 15.4):
            s.box((0, y, 0), (2.9, 0.16, 2.9), "metal_rust", (0.7, 0.58, 0.5), BOTH, step=3)
        # Collarín y marco superior de la tolva, con parrilla de vigas.
        for axis in (0, 1):
            for sign in (-1, 1):
                side = Vector((sign * (WT + 0.16), 0, 0)) if axis == 0 else Vector((0, 0, sign * (WT + 0.16)))
                other = Vector((0, 0, 1)) if axis == 0 else Vector((1, 0, 0))
                nrm = Vector((sign * 1.0, 0, 0)) if axis == 0 else Vector((0, 0, sign * 1.0))
                a, b = side - other * (WT + 0.16) + UP * YT, side + other * (WT + 0.16) + UP * YT
                c, d = side + other * (WT + 0.16) + UP * (TOP + 0.15), side - other * (WT + 0.16) + UP * (TOP + 0.15)
                s.poly([a, b, c, d], nrm, [(0, 0), (1, 0), (1, 0.6), (0, 0.6)], "metal_rust", (0.72, 0.58, 0.5), BOTH)
                s.poly([p - nrm * 0.16 for p in (a, b, c, d)], -nrm, [(0, 0), (1, 0), (1, 0.6), (0, 0.6)], "metal_rust", (0.55, 0.45, 0.4), BOTH)
        for i in (-1, 0, 1):
            bar(s, (-WT, TOP + 0.2, i * 2.4), (WT, TOP + 0.2, i * 2.4), 0.22, 0.26, "metal_rust", (0.66, 0.54, 0.47))
            bar(s, (i * 2.4, TOP + 0.2, -WT), (i * 2.4, TOP + 0.2, WT), 0.18, 0.22, "metal_rust", (0.66, 0.54, 0.47), lods=NEAR)
        s.solid((0, (YB + TOP) / 2, 0), (6.0, TOP - YB, 6.0))
        # Castillete: dos arcos en A sobre el collarín, con polea, cable y baliza.
        for z in (-1.9, 1.9):
            for sx in (-1, 1):
                bar(s, (sx * 4.1, TOP + 0.25, z), (sx * 0.55, 32.0, z * 0.45), 0.26, 0.3, "metal_rust", s.tint(0.08, 0.88))
        for y in (28.4, 30.4):
            t = (y - (TOP + 0.25)) / (32.0 - TOP - 0.25)
            x = 4.1 + (0.55 - 4.1) * t
            z = 1.9 + (0.855 - 1.9) * t
            bar(s, (-x, y, z), (x, y, z), 0.16, 0.18, "metal_rust", (0.68, 0.56, 0.48))
            bar(s, (-x, y, -z), (x, y, -z), 0.16, 0.18, "metal_rust", (0.68, 0.56, 0.48), lods=NEAR)
            bar(s, (-x, y, -z), (-x, y, z), 0.12, 0.14, "metal_rust", (0.64, 0.54, 0.46), lods=NEAR)
            bar(s, (x, y, -z), (x, y, z), 0.12, 0.14, "metal_rust", (0.64, 0.54, 0.46), lods=NEAR)
        bar(s, (0, 32.0, -1.9), (0, 32.0, 1.9), 0.3, 0.34, "metal_rust", (0.7, 0.58, 0.5))
        s.tube((-0.55, 32.35, 0), (0.55, 32.35, 0), 1.35, sides=22, mat="metal_painted", tint=(0.66, 0.58, 0.52), rows=2)
        for q in range(6):
            a = 2 * math.pi * q / 6
            s.tube((-0.55, 32.35 + math.sin(a) * 1.2, math.cos(a) * 1.2), (0.55, 32.35 + math.sin(a) * 1.2, math.cos(a) * 1.2), 0.045, sides=5, mat="metal_rust", tint=(0.65, 0.54, 0.47), caps=False, lods=NEAR)
        s.tube((0, 32.35, 0), (0, 30.8, 0), 0.06, sides=6, mat="timber_dark", tint=(0.18, 0.16, 0.15), caps=False, lods=NEAR)
        s.tube((0, 32.35, 0), (0, 33.9, 0), 0.04, 0.03, sides=6, mat="metal_rust", caps=False)
        s.tube((0, 33.75, 0), (0, 34.0, 0), 0.15, 0.07, sides=8, mat="lamp_glow", tint=(1, 0.34, 0.2))
        s.solid((0, 29.5, 0), (4.4, 4.6, 3.4))
        s.pop()

    # Acopios jerárquicos frente a la trituradora, del grande al chico.
    s.chunk("c32")
    with s.aside(97):
        heap(22.0, -12.0, 6.0, 8.8, 11.3, (0.93, 0.90, 0.83))
        heap(29.0, -15.0, 3.2, 4.2, 12.7, (0.86, 0.82, 0.75))
        heap(31.6, -18.2, 1.9, 2.4, 13.9, (0.90, 0.86, 0.78))

s.spot((-17.53, OF, -13.82), -0.32)
s.spot((8.4, 0.0, 18.6), 0.2)
s.save(OUT, DATA, "cantera")
