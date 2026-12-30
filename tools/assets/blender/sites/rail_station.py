"""Estación de tren abandonada: modelo por trozos con dos niveles, cajas de choque, faroles y lugares de botín.

  blender -b -P rail_station.py -- <carpeta de modelos de Poly Haven> <carpeta de salida> <rail_station.blood>

Deja en la salida `rail_station.glb` crudo, los mapas de lo escaneado y `rail_station.blend` para `rail_station_view.py`.
Ejes: X = lado de la estación, Y = frente (en el juego, -Z), Z = arriba. El círculo plano tiene 42 m de radio.
"""
import math
import os
import random
import shutil
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_site import FIXTURES_ARE, ROOMS_ARE  # noqa: E402
from parts_secure import (BLUE, GREEN, MILITARY, PICKUP, SCRAP, STEEL_DARK, SWITCH, door_fixtures, frame_parts)  # noqa: E402
import parts_rail_yard  # noqa: E402
from parts_rail_station import (PITCH, RAIL_TOP, Builder, locomotive, pebble, rail, rot, shade, sleeper, subtract, wagon)  # noqa: E402

SOURCES, OUT, BLOOD = sys.argv[sys.argv.index("--") + 1:][:3]
os.makedirs(OUT, exist_ok=True)

FLOOR = 0.75                      # piso del andén y del edificio
XF, XB, YN, YS = 5.4, 11.4, 6.2, -6.0  # paredes: andén, fondo, frente y contrafrente
XR = (XF + XB) / 2
EAVE, RIDGE = FLOOR + 3.0, FLOOR + 5.25
PITCH_TAN = (RIDGE - EAVE) / (XR - XF)
EDGE = 1.74                       # borde del andén
PY0, PY1 = -10.4, 8.6             # largo del andén
AX0, AX1, AY = 7.3, 12.9, YN + 2.7  # anexo
DOOR = (-0.25, 1.15)              # puerta principal (y)
BACK = (-4.6, -3.3)               # puerta del fondo (y)
SIDING = 5.4                      # segunda vía, detrás del andén
BOXES, OPEN_BOXES, LAMPS, SPOTS, FIXTURES, ROOMS = [], [], [], [], [], []
SWITCH_SEC = 10.0                 # lo que dura el interruptor del vagón: uno solo llega corriendo, con apuro (lo mide sites_tests.blood)


def solid(x0, x1, y0, y1, z0, z1, yaw=0.0, open=False):
    (OPEN_BOXES if open else BOXES).append(((x0 + x1) / 2, (z0 + z1) / 2, -(y0 + y1) / 2, abs(x1 - x0) / 2, abs(z1 - z0) / 2, abs(y1 - y0) / 2, yaw))


def siding_x(y):
    t = min(1.0, max(0.0, (-23.5 - y) / 18.0))
    return SIDING * (1 - t * t * (3 - 2 * t))


def roof_z(x):
    """Altura del faldón: pendiente fuerte hasta la pared y suave sobre la galería."""
    if x < XF:
        return EAVE - (XF - x) * 0.21
    return RIDGE - abs(x - XR) * PITCH_TAN


# ---------- edificio ----------
def cladding(b, o, u, width, z0, z1, holes, top, seed, lost=(), split=None):
    """Paños de chapa clavados: cada uno con su tono, su corte de abajo y su solape."""
    rng = random.Random(seed)
    w = PITCH * 7
    tiers = split or [z0, z0 + 1.75, z1]
    n = math.ceil(width / w)
    for t, (a, c) in enumerate(zip(tiers, tiers[1:])):
        for k in range(n):
            u0, u1 = k * w, min(width, (k + 1) * w + 0.03)
            rusty = rng.random() < 0.3
            tint = shade(rng, 0.78, 1.12)
            ragged = rng.uniform(-0.05, 0.02) if t == 0 else -0.06
            curl = rng.choice((0, 0, 0, 0, 0.1, 0.2)) if t == 0 else rng.choice((0, 0, 0, 0.05))
            lift = 0.016 + (k % 2) * 0.005 + t * 0.007
            if (t, k) in lost or u1 - u0 < 0.05:
                continue
            b.sheet(o, u, (0, 0, 1), (u0, a + ragged, u1, c), "corrugated_rust" if rusty else "corrugated_grey", tint, holes, top, 3, "flat", 0.016, rng.uniform(-0.008, 0.008), curl, lift)
            if b.hi:
                nrm = Vector(u).cross(Vector((0, 0, 1)))
                for h in (a + 0.12, (a + c) / 2, c - 0.12):
                    for j in (1, 3, 5):
                        q = u0 + (j + 0.25) * PITCH
                        if q < u1 and (not top or h < top(q)) and not any(p[0] - 0.02 < q < p[2] + 0.02 and p[1] < h < p[3] for p in holes):
                            b.rivet(Vector(o) + Vector(u) * q + Vector((0, 0, h)) + nrm * (lift + 0.012), nrm, 0.011, "metal_rust", (0.6, 0.5, 0.45))


def lining(b, o, u, width, z0, z1, holes, seed, lost=0.12):
    """Forro interior: zócalo de tablas y revoque húmedo encima; donde falta se ven los parantes."""
    rng = random.Random(seed)
    o, u = Vector(o), Vector(u)
    n = u.cross(Vector((0, 0, 1)))
    r = Matrix((u, n * -1, Vector((0, 0, 1)))).transposed()
    k = 0
    x = 0.0
    step = 0.2 if b.hi else 1.0
    while x < width - 0.02:
        w = min(step - 0.002, width - x)
        for u0, a, u1, c in subtract([(x, z0, x + w, z0 + 1.02)], holes):
            if rng.random() > 0.05:
                b.box(o + u * (u0 + u1) / 2 + Vector((0, 0, (a + c) / 2)) + n * 0.012, (u1 - u0 - 0.006, 0.018, c - a), "planks_weathered", r, shade(rng, 0.62, 0.95), 0.0, 0.003, along=2)
        x += step
        k += 1
    for u0, a, u1, c in subtract([(0, z0 + 1.0, width, z0 + 1.09)], holes):
        b.box(o + u * (u0 + u1) / 2 + Vector((0, 0, (a + c) / 2)) + n * 0.022, (u1 - u0, 0.045, c - a), "timber_dark", r, (0.75, 0.7, 0.66), 0.008)
    x = 0.0
    while x < width - 0.02:
        w = min(0.6, width - x)
        for z in (z0 + 1.09, z0 + 1.7, z0 + 2.35):
            zt = min(z1, z + (0.61 if z < z0 + 1.2 else 0.65))
            gone = rng.random() < lost
            tint = shade(rng, 0.8, 1.02, 0.02)
            for u0, a, u1, c in subtract([(x, z, x + w, zt)], holes):
                if not gone:
                    b.box(o + u * (u0 + u1) / 2 + Vector((0, 0, (a + c) / 2)) + n * 0.006, (u1 - u0, 0.02, c - a), "plaster_damp", r, tint, 0.0, along=2, uv=((u0 + u1) / 4, (a + c) / 4))
        x += 0.6


def studs(b, o, u, width, z0, z1, holes, top=None):
    o, u = Vector(o), Vector(u)
    n = u.cross(Vector((0, 0, 1)))
    r = Matrix((u, n * -1, Vector((0, 0, 1)))).transposed()
    k = max(1, round(width / 0.75))
    for i in range(k + 1):
        x = min(width - 0.05, max(0.05, width * i / k))
        zt = min(z1, top(x) - 0.05) if top else z1
        for u0, a, u1, c in subtract([(x - 0.04, z0, x + 0.04, zt)], holes):
            b.box(o + u * (u0 + u1) / 2 + Vector((0, 0, (a + c) / 2)) - n * 0.05, (u1 - u0, 0.08, c - a), "timber_dark", r, shade(b.rng, 0.6, 0.85), 0.0)


def opening(b, o, u, x0, x1, z0, z1, sill=True, tint=(0.72, 0.68, 0.62)):
    """Marco con jambas, dintel con goterón y alféizar."""
    o, u = Vector(o), Vector(u)
    n = u.cross(Vector((0, 0, 1)))
    r = Matrix((u, n * -1, Vector((0, 0, 1)))).transposed()
    at = lambda a, z, d: o + u * a + Vector((0, 0, z)) + n * d
    for s, x in ((-1, x0), (1, x1)):
        b.box(at(x + s * 0.045, (z0 + z1) / 2, 0.035), (0.11, 0.05, z1 - z0 + 0.06), "planks_weathered", r @ rot(y=b.rng.uniform(-0.006, 0.006)), tint, 0.01, 0.004)
        b.box(at(x - s * 0.012, (z0 + z1) / 2, -0.05), (0.03, 0.14, z1 - z0), "planks_weathered", r, tint, 0.006)
    b.box(at((x0 + x1) / 2, z1 + 0.06, 0.04), (x1 - x0 + 0.3, 0.07, 0.13), "planks_weathered", r @ rot(y=b.rng.uniform(-0.008, 0.008)), tint, 0.012, 0.005)
    b.box(at((x0 + x1) / 2, z1 + 0.135, 0.06), (x1 - x0 + 0.36, 0.12, 0.025), "planks_weathered", r @ rot(x=0.12), tint, 0.006)
    if sill:
        b.box(at((x0 + x1) / 2, z0 - 0.035, 0.05), (x1 - x0 + 0.32, 0.14, 0.055), "planks_weathered", r @ rot(x=0.06), tint, 0.012, 0.004)


def window(b, o, u, x0, x1, z0, z1, nx, nz, seed):
    """Hojas con varillas y vidrios rotos: queda la astilla agarrada al marco."""
    opening(b, o, u, x0, x1, z0, z1)
    rng = random.Random(seed)
    o, u = Vector(o), Vector(u)
    n = u.cross(Vector((0, 0, 1)))
    r = Matrix((u, n * -1, Vector((0, 0, 1)))).transposed()
    at = lambda a, z, d=-0.05: o + u * a + Vector((0, 0, z)) + n * d
    t = (0.68, 0.64, 0.58)
    for k in range(nx + 1):
        x = x0 + 0.03 + (x1 - x0 - 0.06) * k / nx
        edge = k in (0, nx)
        if edge or rng.random() > 0.15:
            b.box(at(x, (z0 + z1) / 2), (0.05 if edge else 0.024, 0.035, z1 - z0), "planks_weathered", r, t, 0.005)
    for k in range(nz + 1):
        z = z0 + 0.03 + (z1 - z0 - 0.06) * k / nz
        edge = k in (0, nz) or (nz % 2 == 0 and k == nz // 2)
        b.box(at((x0 + x1) / 2, z), (x1 - x0, 0.036, 0.05 if edge else 0.024), "planks_weathered", r, t, 0.005)
    for i in range(nx):
        for j in range(nz):
            a0, a1 = x0 + 0.04 + (x1 - x0 - 0.08) * i / nx, x0 + 0.04 + (x1 - x0 - 0.08) * (i + 1) / nx
            c0, c1 = z0 + 0.04 + (z1 - z0 - 0.08) * j / nz, z0 + 0.04 + (z1 - z0 - 0.08) * (j + 1) / nz
            kind = rng.random()
            q = lambda s, v: at(a0 + (a1 - a0) * s, c0 + (c1 - c0) * v)
            g = (0.8, 0.85, 0.85)
            if kind < 0.3:
                b.patch([q(0, 0), q(1, 0), q(1, 1), q(0, 1)], "glass_dirty", g)
            elif kind < 0.8:
                b.patch([q(0, 0), q(rng.uniform(0.6, 1), 0), q(rng.uniform(0.3, 0.6), rng.uniform(0.1, 0.3)), q(rng.uniform(0.12, 0.3), rng.uniform(0.35, 0.5)), q(0, rng.uniform(0.6, 1))], "glass_dirty", g)
                if rng.random() < 0.6:
                    b.patch([q(1, 1), q(rng.uniform(0.4, 0.7), 1), q(rng.uniform(0.75, 0.9), rng.uniform(0.6, 0.8)), q(1, rng.uniform(0.3, 0.6))], "glass_dirty", g)


H_FRONT = [(YN - DOOR[1], 0, YN - DOOR[0], FLOOR + 2.3), (YN - 4.35, FLOOR + 0.85, YN - 3.25, FLOOR + 2.35), (YN + 3.1, FLOOR + 0.85, YN + 4.2, FLOOR + 2.35)]
H_BACK = [(BACK[0] - YS, 0, BACK[1] - YS, FLOOR + 2.3), (1.6 - YS, FLOOR + 1.0, 2.7 - YS, FLOOR + 2.2)]
H_SOUTH = [(2.4, FLOOR + 0.9, 3.6, FLOOR + 2.2)]
VENT = (XB - XR - 0.36, EAVE + 0.55, XB - XR + 0.36, EAVE + 1.35)
A_FLOOR, A_MID = 0.12, 8.75        # piso del depósito y medio de su puerta
A_DOOR, A_SLAT, A_WIN = (AX1 - A_MID - 0.6, 0, AX1 - A_MID + 0.6, A_FLOOR + 2.2), (AX1 - 10.62, 0, AX1 - 10.0, 2.45), (AX1 - 12.3, 1.0, AX1 - 11.25, 1.85)
WALL_F = ((XF, YN, 0), (0, -1, 0), YN - YS)
WALL_B = ((XB, YS, 0), (0, 1, 0), YN - YS)
WALL_N = ((XB, YN, 0), (-1, 0, 0), XB - XF)
WALL_S = ((XF, YS, 0), (1, 0, 0), XB - XF)
WALL_A = ((AX1, AY, 0), (-1, 0, 0), AX1 - AX0)


def annex_z(x):
    return 3.55 - (x - AX0) * 0.215


def shell(b):
    base = FLOOR - 0.06
    gable = lambda x: RIDGE - 0.06 - abs(x - (XB - XF) / 2) * PITCH_TAN
    cladding(b, *WALL_F, base, EAVE + 0.02, H_FRONT, None, 11, {(0, 9)})
    cladding(b, *WALL_B, 0.25, EAVE + 0.02, H_BACK, None, 12, {(1, 4)}, [0.25, 2.1, EAVE + 0.02])
    tiers = [0.12, 1.95, EAVE + 0.02, RIDGE]
    cladding(b, *WALL_N, 0, 0, [VENT], gable, 13, (), tiers)
    cladding(b, *WALL_S, 0, 0, H_SOUTH, gable, 14, {(0, 5)}, tiers)
    for w, holes, z0 in ((WALL_F, H_FRONT, FLOOR), (WALL_B, H_BACK, FLOOR), (WALL_N, [VENT], 0.1), (WALL_S, H_SOUTH, 0.1)):
        studs(b, *w, z0, EAVE if w in (WALL_F, WALL_B) else RIDGE, holes, None if w in (WALL_F, WALL_B) else gable)
    # esquineros
    for x, y in ((XF, YN), (XF, YS), (XB, YN), (XB, YS)):
        sx, sy = (1 if x == XB else -1), (1 if y == YN else -1)
        b.box((x + sx * 0.035, y + sy * 0.005, (0.1 + EAVE) / 2), (0.03, 0.17, EAVE - 0.1), "planks_weathered", None, (0.74, 0.7, 0.64), 0.008, 0.005)
        b.box((x + sx * 0.0, y + sy * 0.04, (0.1 + EAVE) / 2), (0.17, 0.03, EAVE - 0.1), "planks_weathered", None, (0.74, 0.7, 0.64), 0.008, 0.005)
    # zócalo de piedra bajo las paredes que no dan al andén
    for x0, x1, y0, y1 in ((XB - 0.12, XB + 0.05, YS, YN), (XF, XB, YS - 0.05, YS + 0.12), (XF, XB, YN - 0.12, YN + 0.05)):
        n = max(1, round(max(x1 - x0, y1 - y0) / 0.6))
        for k in range(n):
            for z in (0.12, 0.36, 0.6):
                if x1 - x0 < 0.5:
                    a, c = y0 + (y1 - y0) * k / n, y0 + (y1 - y0) * (k + 1) / n
                    b.box(((x0 + x1) / 2, (a + c) / 2, z - 0.03), (x1 - x0, c - a - 0.015, 0.23), "concrete_worn", None, shade(b.rng, 0.6, 0.9), 0.015, 0.008)
                else:
                    a, c = x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n
                    b.box(((a + c) / 2, (y0 + y1) / 2, z - 0.03), (c - a - 0.015, y1 - y0, 0.23), "concrete_worn", None, shade(b.rng, 0.6, 0.9), 0.015, 0.008)
    # aberturas
    opening(b, WALL_F[0], WALL_F[1], *[H_FRONT[0][i] for i in (0, 2)], FLOOR, H_FRONT[0][3], False)
    window(b, WALL_F[0], WALL_F[1], H_FRONT[1][0], H_FRONT[1][2], H_FRONT[1][1], H_FRONT[1][3], 2, 2, 5)
    window(b, WALL_F[0], WALL_F[1], H_FRONT[2][0], H_FRONT[2][2], H_FRONT[2][1], H_FRONT[2][3], 2, 2, 8)
    opening(b, WALL_B[0], WALL_B[1], *[H_BACK[0][i] for i in (0, 2)], FLOOR, H_BACK[0][3], False)
    window(b, WALL_B[0], WALL_B[1], H_BACK[1][0], H_BACK[1][2], H_BACK[1][1], H_BACK[1][3], 2, 2, 9)
    window(b, WALL_S[0], WALL_S[1], *[H_SOUTH[0][i] for i in (0, 2, 1, 3)], 3, 2, 10)
    # respiradero con tablillas
    opening(b, WALL_N[0], WALL_N[1], VENT[0], VENT[2], VENT[1], VENT[3])
    for k in range(7):
        b.box((XR, YN - 0.03, VENT[1] + 0.07 + k * 0.11), (0.7, 0.09, 0.016), "timber_dark", rot(x=0.6, y=b.rng.uniform(-0.03, 0.03)), (0.55, 0.52, 0.5), 0.003)
    # hojas de puerta, abiertas hacia adentro
    for x, y, ang, w in ((XF + 0.1, DOOR[1] - 0.03, 0.2 - math.pi / 2, 1.3), (XB - 0.1, BACK[1] - 0.02, 1.2 + math.pi, 1.2)):
        door_leaf(b, (x, y, FLOOR + 0.03), ang + math.pi / 2, w)
    # carteles con marco a los lados de la puerta
    for y0, y1, t in ((1.5, 2.75, (1.0, 0.86, 0.66)), (-2.55, -0.75, (0.85, 0.76, 0.62))):
        yc, w = (y0 + y1) / 2, y1 - y0
        b.box((XF - 0.05, yc, FLOOR + 1.62), (0.02, w, 1.15), "plaster_damp", None, t, 0.004, along=1)
        for y in (y0, y1):
            b.box((XF - 0.06, y, FLOOR + 1.62), (0.045, 0.06, 1.24), "timber_dark", None, (0.7, 0.62, 0.55), 0.008)
        for z in (FLOOR + 1.03, FLOOR + 2.21):
            b.box((XF - 0.06, yc, z), (0.045, w + 0.06, 0.06), "timber_dark", None, (0.7, 0.62, 0.55), 0.008)


def door_leaf(b, hinge, yaw, w, h=2.2):
    """Puerta de tablas con travesaños en Z. La hoja sale de la bisagra en la dirección `yaw`."""
    keep = b.M
    b.M = Matrix.Translation(hinge) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(0.015, 4, "Y")
    n = 7
    for k in range(n):
        b.box(((k + 0.5) * w / n, 0, h / 2), (w / n - 0.006, 0.028, h - b.rng.uniform(0, 0.03)), "planks_weathered", None, shade(b.rng, 0.6, 0.85), 0.005, 0.003)
    for z in (0.25, 1.05, h - 0.25):
        b.box((w / 2, 0.028, z), (w - 0.06, 0.03, 0.12), "timber_dark", None, (0.66, 0.62, 0.58), 0.008)
    b.beam((0.1, 0.028, 0.32), (w - 0.1, 0.028, 0.98), 0.028, 0.11, "timber_dark", (0.66, 0.62, 0.58), 0.008, up=(0, 1, 0))
    for z in (0.25, h - 0.25):
        b.box((0.2, -0.018, z), (0.42, 0.008, 0.045), "metal_rust", None, (0.5, 0.42, 0.38), 0.002)
    if b.hi:
        b.tube([(w - 0.09, -0.02, 1.0), (w - 0.09, -0.06, 1.0), (w - 0.09, -0.06, 1.12), (w - 0.09, -0.02, 1.12)], 0.008, "metal_rust", 6, (0.5, 0.42, 0.38))
    b.M = keep


def annex(b):
    rng = b.rng
    top = lambda u: annex_z(AX1 - u) - 0.04
    cladding(b, *WALL_A, 0, 0, [A_DOOR, A_SLAT, A_WIN], top, 21, {(0, 6)}, [0.08, 1.8, 3.6])
    side_r = ((AX0, AY, 0), (0, -1, 0), AY - YN)
    side_l = ((AX1, YN - 1.2, 0), (0, 1, 0), AY - YN + 1.2)
    cladding(b, *side_r, 0, 0, [], lambda u: annex_z(AX0) - 0.04, 22, (), [0.08, 1.8, 3.6])
    cladding(b, *side_l, 0, 0, [], lambda u: annex_z(AX1) - 0.04, 23, {(0, 2)}, [0.08, 1.6, 2.4])
    cladding(b, (AX1, YN - 1.2, 0), (-1, 0, 0), 0.01, 0, 0, [], None, 24, (), [0.1, 0.2])
    b.sheet((XB, YN - 1.2, 0), (1, 0, 0), (0, 0, 1), (0, 0.08, AX1 - XB, 2.5), "corrugated_rust", (0.8, 0.8, 0.8), (), lambda u: annex_z(XB + u) - 0.04)
    for w, h, t in ((WALL_A, [A_DOOR, A_SLAT, A_WIN], top), (side_r, [], lambda u: annex_z(AX0)), (side_l, [], lambda u: annex_z(AX1))):
        studs(b, *w, 0.1, 3.6, h, t)
    opening(b, WALL_A[0], WALL_A[1], A_DOOR[0], A_DOOR[2], 0.1, A_DOOR[3], False)
    opening(b, WALL_A[0], WALL_A[1], A_SLAT[0], A_SLAT[2], 0.1, A_SLAT[3] - 0.1, False)
    window(b, WALL_A[0], WALL_A[1], A_WIN[0], A_WIN[2], A_WIN[1], A_WIN[3], 4, 2, 31)
    # portón angosto roto, tapado con tablas cruzadas
    for z, a in ((0.45, 0.05), (1.05, -0.12), (1.3, 0.1)):
        b.box((10.31, AY + 0.03, z), (0.78, 0.025, 0.14), "planks_weathered", rot(y=a), shade(rng, 0.7, 0.95), 0.006, 0.006)
    b.box((10.12, AY - 0.02, 0.75), (0.13, 0.025, 1.3), "planks_weathered", rot(y=0.06), shade(rng, 0.7, 0.9), 0.006, 0.006)
    # La hoja de tablas que ya no va gasta su azar igual: lo que sigue queda donde estaba.
    old = Builder(b.lod, "old")
    old.rng = rng
    door_leaf(old, (8.24, AY - 0.1, 0.13), -1.42, 1.05, 2.1)
    secure(b)
    # piso y zócalo
    for i in range(4):
        for j in range(3 if True else 1):
            b.box((AX0 + 0.7 + i * 1.4, YN + 0.45 + j * 0.9, 0.05), (1.38, 0.88, 0.14), "concrete_worn", rot(rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01)), shade(rng, 0.6, 0.85), 0.012)
    # techo: cabios, correas y chapas sueltas
    slope = math.atan(0.215)
    for k in range(5):
        y = YN - 0.05 + k * (AY - YN + 0.1) / 4
        b.beam((AX0 - 0.25, y, annex_z(AX0 - 0.25) - 0.05), (AX1 + 0.3, y, annex_z(AX1 + 0.3) - 0.05), 0.06, 0.1, "timber_dark", (0.66, 0.62, 0.58), 0.008, jit=0.006)
    for k in range(6):
        x = AX0 - 0.15 + k * (AX1 - AX0 + 0.35) / 5
        b.box((x, (YN + AY) / 2 + 0.12, annex_z(x) + 0.02), (0.07, AY - YN + 0.5, 0.05), "timber_dark", rot(y=slope), (0.6, 0.56, 0.52), 0.006)
    d = Vector((-math.cos(slope), 0, math.sin(slope)))
    rust_roof(b, (AX1 + 0.4, YN - 0.02, annex_z(AX1 + 0.4) + 0.06), (0, 1, 0), d, AY - YN + 0.42, [0, 2.1, 4.15, 6.15], 41, {(1, 1)}, {(0, 2): 0.05, (1, 2): -0.04})
    b.beam((AX0 - 0.3, AY + 0.4, annex_z(AX0 - 0.3) - 0.02), (AX1 + 0.42, AY + 0.4, annex_z(AX1 + 0.42) - 0.02), 0.035, 0.2, "planks_weathered", (0.76, 0.72, 0.66), 0.01, jit=0.008)
    b.beam((AX0 - 0.3, YN + 0.05, annex_z(AX0 - 0.3) + 0.07), (AX0 - 0.3, AY + 0.42, annex_z(AX0 - 0.3) + 0.07), 0.16, 0.04, "metal_rust", (0.7, 0.58, 0.52), 0.006)


def secure(b):
    """El depósito cerrado: marco de acero, chapa detrás del portón roto, reja en la ventana y la mesa de la tarjeta."""
    keep, b.rng = b.rng, random.Random(83)
    at = lambda p: (A_MID + p[0], AY - p[2], A_FLOOR + p[1])
    for c, (w, h, d), mat, tint in frame_parts(GREEN, 0.04, 0.14):
        if b.hi or max(w, h, d) > 1.0:
            b.box(at(c), (w, d, h), mat, None, tint, 0.004)
    x0, x1 = AX1 - A_SLAT[2], AX1 - A_SLAT[0]
    b.box(((x0 + x1) / 2, AY - 0.12, 1.24), (x1 - x0 + 0.24, 0.02, 2.4), "metal_painted", None, STEEL_DARK, 0.004)
    for z in (0.3, 1.24, 2.2) if b.hi else ():
        b.box(((x0 + x1) / 2, AY - 0.10, z), (x1 - x0 + 0.24, 0.03, 0.07), "metal_rust", None, (0.6, 0.55, 0.5), 0.004)
    x0, x1 = AX1 - A_WIN[2], AX1 - A_WIN[0]
    n = 9 if b.hi else 4
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        b.tube([(x, AY + 0.07, A_WIN[1] - 0.06), (x, AY + 0.07, A_WIN[3] + 0.06)], 0.011, "metal_rust", 6, (0.62, 0.56, 0.52))
    for z in (A_WIN[1] - 0.02, (A_WIN[1] + A_WIN[3]) / 2, A_WIN[3] + 0.02):
        b.box(((x0 + x1) / 2, AY + 0.075, z), (x1 - x0 + 0.1, 0.012, 0.04), "metal_rust", None, (0.62, 0.56, 0.52), 0.002)
    # el rincón que sigue detrás del edificio queda tapiado con tablas: nadie se esconde ahí
    n = 7 if b.hi else 1
    for k in range(n):
        x, w = XB + 0.05 + (k + 0.5) * (AX1 - XB - 0.1) / n, (AX1 - XB - 0.1) / n
        b.box((x, YN + 0.03, (A_FLOOR + annex_z(x)) / 2 - 0.05), (w - 0.006, 0.03, annex_z(x) - A_FLOOR - 0.12), "planks_weathered", None, shade(b.rng, 0.55, 0.85), 0.005, 0.003)
    for z in (0.6, 1.7):
        b.box(((XB + AX1) / 2, YN + 0.06, z), (AX1 - XB - 0.06, 0.03, 0.12), "timber_dark", None, (0.62, 0.58, 0.54), 0.006)
    # el costado al que le falta una chapa y el agujero del techo, entablados por adentro
    n = 9 if b.hi else 1
    for k in range(n):
        w = (AY - YN - 0.12) / n
        b.box((AX1 - 0.125, YN + 0.08 + (k + 0.5) * w, 1.2), (0.03, w - 0.006, 2.1), "planks_weathered", None, shade(b.rng, 0.5, 0.82), 0.005, 0.003)
    for k in range(8 if b.hi else 0):
        y = YN + 0.35 + k * 0.3
        b.beam((8.6, y, annex_z(8.6) - 0.13), (12.2, y, annex_z(12.2) - 0.13), 0.29, 0.025, "planks_weathered", shade(b.rng, 0.5, 0.8), 0.005, jit=0.003)
    # mesa de chapa
    x, y, w, d, top = *TABLE, 1.0, 0.55, A_FLOOR + 0.8
    b.box((x, y, top - 0.02), (w, d, 0.04), "metal_painted", None, (0.46, 0.49, 0.5), 0.004)
    b.box((x, y, top - 0.07), (w - 0.06, d - 0.06, 0.06), "metal_painted", None, STEEL_DARK, 0.0)
    for sx in (-1, 1) if b.hi else ():
        for sy in (-1, 1):
            b.box((x + sx * (w / 2 - 0.04), y + sy * (d / 2 - 0.04), (A_FLOOR + top) / 2 - 0.02), (0.04, 0.04, 0.76), "metal_rust", None, (0.6, 0.55, 0.5), 0.0)
    # chapa del interruptor, en el vagón
    fl = RAIL_TOP + 1.16
    b.box((SIDING + 1.18, WAGON_OPEN, fl + 1.22), (0.04, 0.6, 0.85), "metal_painted", None, STEEL_DARK, 0.004)
    b.rng = keep


def rust_roof(b, o, u, v, width, tiers, seed, lost=(), turned=None):
    """Faldón de chapas solapadas, con faltantes y chapas corridas (`turned`: giro por chapa)."""
    rng = random.Random(seed)
    w = PITCH * 7
    n = math.ceil(width / w - 0.05)
    o, u, v = Vector(o), Vector(u), Vector(v)
    for t, (a, c) in enumerate(zip(tiers, tiers[1:])):
        for k in range(n):
            tint = shade(rng, 0.75, 1.1)
            grey = rng.random() < 0.34
            curl = rng.choice((0, 0, 0, 0.12, 0.22)) if t == 0 else rng.choice((0, 0, 0.05))
            slide = rng.uniform(-0.07, 0.05)
            if (t, k) in lost:
                continue
            ang = (turned or {}).get((t, k), rng.uniform(-0.008, 0.008))
            uu, vv = u * math.cos(ang) + v * math.sin(ang), v * math.cos(ang) - u * math.sin(ang)
            oo = o + u * (k * w) + v * (a - 0.14 + slide)
            b.sheet(oo, uu, vv, (0, 0, w + 0.05, c - a + 0.14), "corrugated_grey" if grey else "corrugated_rust", tint, (), None, 3, "wave", 0.018, 0, curl, 0.004 + (k % 2) * 0.007 + (len(tiers) - t) * 0.012)
            if b.hi:
                nn = u.cross(v)
                for h in (0.25, (c - a) * 0.6):
                    for j in (1, 3, 5):
                        b.rivet(oo + uu * ((j + 0.25) * PITCH) + vv * h + nn * (0.03 + (len(tiers) - t) * 0.012), nn, 0.013, "metal_rust", (0.5, 0.42, 0.38))


def roof(b):
    rng = b.rng
    y0, y1 = YS - 0.45, YN + 0.5
    ang = math.atan(PITCH_TAN)
    wood = (0.66, 0.62, 0.58)
    # cabriadas
    for k in range(9):
        y = YS + 0.05 + k * (YN - YS - 0.1) / 8
        for s in (-1, 1):
            b.beam((XR, y, RIDGE - 0.12), (XR + s * (XR - XF + 0.35), y, RIDGE - 0.12 - (XR - XF + 0.35) * PITCH_TAN), 0.07, 0.14, "timber_dark", shade(rng, 0.55, 0.8), 0.008, jit=0.006)
        if k % 2 == 0:
            b.beam((XF, y + 0.07, EAVE - 0.05), (XB, y + 0.07, EAVE - 0.05), 0.07, 0.16, "timber_dark", shade(rng, 0.55, 0.8), 0.01, jit=0.008)
            b.beam((XR, y + 0.07, EAVE), (XR, y + 0.07, RIDGE - 0.15), 0.08, 0.1, "timber_dark", wood, 0.008, up=(0, 1, 0))
            for s in (-1, 1):
                b.beam((XR, y + 0.07, EAVE + 0.15), (XR + s * 1.4, y + 0.07, RIDGE - 0.2 - 1.4 * PITCH_TAN), 0.05, 0.08, "timber_dark", wood, 0.006)
    # correas
    for s in (-1, 1):
        for k in range(6):
            d = 0.15 + k * 0.62
            x = XR + s * d
            broken = s < 0 and k in (2, 3)
            spans = [(y0, y1)] if not broken else [(y0, 1.7 + k * 0.3), (2.6 + k * 0.2, y1)]
            for a, c in spans:
                b.box((x, (a + c) / 2, RIDGE - d * PITCH_TAN - 0.025), (0.09, c - a, 0.05), "timber_dark", rot(rng.uniform(-0.004, 0.004), s * ang), shade(rng, 0.55, 0.85), 0.006, 0.006)
    b.beam((XR - 0.6, 1.9, RIDGE - 0.75), (XF + 0.7, 3.4, EAVE + 0.2), 0.05, 0.09, "timber_dark", wood, 0.008)  # correa caída
    run = (XR - XF + 0.12) / math.cos(ang)
    down = Vector((math.cos(ang), 0, math.sin(ang)))
    tiers = [0, run * 0.5, run]
    lost_f = {(1, 8), (1, 9), (0, 8), (0, 10), (1, 5), (0, 4)}
    turned_f = {(0, 9): 0.11, (1, 10): -0.05, (0, 7): 0.035, (0, 5): -0.03}
    # lado del andén: u × v hacia afuera (arriba)
    rust_roof(b, (XF - 0.12, y1, EAVE - 0.12 * PITCH_TAN + 0.04), (0, -1, 0), down, y1 - y0, tiers, 51, {(t, 15 - k) for t, k in lost_f}, {(t, 15 - k): a for (t, k), a in turned_f.items()})
    back = Vector((-math.cos(ang), 0, math.sin(ang)))
    run2 = (XB + 0.45 - XR) / math.cos(ang)
    rust_roof(b, (XB + 0.45, y0, EAVE - 0.45 * PITCH_TAN + 0.04), (0, 1, 0), back, y1 - y0, [0, run2 * 0.5, run2], 52, {(1, 6), (0, 11), (0, 3)}, {(0, 10): -0.06})
    # cumbrera en tramos
    k = 0
    y = y0
    while y < y1:
        l = min(1.9, y1 - y)
        if k != 4:
            for s in (-1, 1):
                b.box((XR + s * 0.11, y + l / 2, RIDGE + 0.045 - 0.11 * PITCH_TAN + 0.02), (0.25, l + 0.06, 0.012), "corrugated_rust", rot(rng.uniform(-0.006, 0.006), s * ang), shade(rng, 0.8, 1.0), 0.003)
            b.tube([(XR, y, RIDGE + 0.065), (XR, y + l + 0.03, RIDGE + 0.06)], 0.035, "metal_rust", 8, shade(rng, 0.75, 0.95))
        y += l
        k += 1
    # tapas laterales y remate
    for y, s in ((y1 + 0.02, 1), (y0 - 0.02, -1)):
        for side, xe in ((-1, XF - 0.05), (1, XB + 0.45)):
            ze = RIDGE - abs(xe - XR) * PITCH_TAN
            b.beam((XR, y, RIDGE - 0.07), (xe, y, ze - 0.07), 0.04, 0.24, "planks_weathered", (0.78, 0.74, 0.68), 0.012, jit=0.008)
            b.beam((XR, y + s * 0.03, RIDGE + 0.04), (xe, y + s * 0.03, ze + 0.04), 0.05, 0.06, "planks_weathered", (0.72, 0.68, 0.62), 0.008, jit=0.006)
        b.box((XR, y + s * 0.05, RIDGE + 0.1), (0.09, 0.09, 1.0), "timber_dark", rot(0.015, 0.02), (0.62, 0.55, 0.5), 0.014)
        b.lathe([(0.0, 0.18), (0.055, 0.02), (0.07, 0)], (XR, y + s * 0.05, RIDGE + 0.6), (0, 0, 1), "timber_dark", 6, (0.62, 0.55, 0.5))
    # chimenea de ladrillo, trabada y con corona
    cx, cy, w, d = XR + 0.55, -3.0, 0.78, 0.62
    z = RIDGE - 0.82
    rows = 20 if b.hi else 0
    for r in range(rows):
        grow = 0.05 if r >= rows - 4 else 0.0
        if r == rows - 1:
            grow = 0.02
        zz = z + r * 0.082
        off = 0.12 if r % 2 else 0.0
        for s in (-1, 1):
            for k in range(4):
                a, c = max(-w / 2 - grow, -w / 2 - grow + k * 0.27 - off), min(w / 2 + grow, -w / 2 - grow + (k + 1) * 0.27 - off)
                if c - a > 0.05 and not (r == rows - 1 and rng.random() < 0.15):
                    b.box((cx + (a + c) / 2, cy + s * (d / 2 + grow - 0.055), zz), (c - a - 0.012, 0.11, 0.07), "brick_red", rot(z=rng.uniform(-0.02, 0.02)), shade(rng, 0.7, 1.1), 0.008, 0.004)
            for k in range(3):
                a, c = max(-d / 2 - grow + 0.11, -d / 2 - grow + k * 0.27 - off + 0.05), min(d / 2 + grow - 0.11, -d / 2 - grow + (k + 1) * 0.27 - off + 0.05)
                if c - a > 0.05:
                    b.box((cx + s * (w / 2 + grow - 0.055), cy + (a + c) / 2, zz), (0.11, c - a - 0.012, 0.07), "brick_red", rot(z=rng.uniform(-0.02, 0.02)), shade(rng, 0.7, 1.1), 0.008, 0.004)
    b.box((cx, cy, z + 0.6), (w - 0.06, d - 0.06, 1.8), "brick_red", None, (0.5, 0.46, 0.44), 0)
    for s in (-1, 1):
        b.box((cx, cy + s * 0.36, RIDGE - 0.55 * PITCH_TAN + 0.05), (1.1, 0.14, 0.012), "metal_rust", rot(0, ang), (0.55, 0.52, 0.5), 0.003)


def gallery(b):
    rng = b.rng
    y0, y1 = YS - 0.45, YN + 0.5
    x_post, x_out = 2.62, 2.02
    wood = (0.8, 0.74, 0.66)
    slope = math.atan(0.21)
    d = Vector((math.cos(slope), 0, math.sin(slope)))
    run = (XF + 0.1 - x_out) / math.cos(slope)
    rust_roof(b, (x_out, y1, roof_z(x_out) + 0.045), (0, -1, 0), d, y1 - y0, [0, run * 0.5, run], 61, {(1, 6)}, {(0, 3): 0.03, (0, 10): -0.035, (1, 11): 0.03})
    for k in range(13):
        y = y0 + 0.1 + k * (y1 - y0 - 0.2) / 12
        b.beam((XF, y, roof_z(XF) - 0.09), (x_out + 0.05, y, roof_z(x_out + 0.05) - 0.08), 0.06, 0.11, "timber_dark", shade(rng, 0.62, 0.85), 0.008, jit=0.005)
    for x in (2.2, 2.95, 3.7, 4.45, 5.15):
        b.box((x, (y0 + y1) / 2, roof_z(x) - 0.005), (0.07, y1 - y0, 0.045), "timber_dark", rot(y=-slope), shade(rng, 0.6, 0.8), 0.006)
    zb = roof_z(x_post) - 0.23
    ys = [5.75, 2.05, -1.85, -5.55]
    for a, c in zip([y1 - 0.05, *ys[1:3], y0 + 0.05], [*ys[1:3], y0 + 0.05]):
        b.beam((x_post, a, zb + rng.uniform(-0.02, 0.01)), (x_post, c, zb + rng.uniform(-0.02, 0.01)), 0.14, 0.18, "planks_weathered", wood, 0.014, jit=0.006)
    for y in ys:
        lean = rot(rng.uniform(-0.012, 0.012), rng.uniform(-0.012, 0.012))
        b.box((x_post, y, (FLOOR + zb) / 2 - 0.03), (0.17, 0.17, zb - FLOOR - 0.06), "planks_weathered", lean, shade(rng, 0.78, 1.0), 0.022, 0.004)
        b.box((x_post, y, FLOOR + 0.42), (0.225, 0.225, 0.06), "planks_weathered", lean, wood, 0.018)
        b.box((x_post, y, FLOOR + 0.22), (0.21, 0.21, 0.42), "planks_weathered", lean, wood, 0.014)
        b.box((x_post, y, FLOOR + 0.03), (0.34, 0.34, 0.1), "concrete_mossy", rot(z=0.05), shade(rng, 0.7, 0.9), 0.02)
        b.box((x_post, y, zb - 0.5), (0.2, 0.2, 0.05), "planks_weathered", lean, wood, 0.012)
        for dx, dy in ((0, 1), (0, -1), (1, 0), (-0.5, 0)):
            l = 0.72
            end = (x_post + dx * l, y + dy * l, zb - 0.06 if dy else roof_z(x_post + dx * l) - 0.13)
            mid = (x_post + dx * l * 0.42, y + dy * l * 0.42, zb - 0.42)
            start = (x_post + dx * 0.07, y + dy * 0.07, zb - 0.85)
            if y == ys[2] and dy == -1:
                b.beam((x_post + 0.3, y - 0.9, FLOOR + 0.05), (x_post + 0.75, y - 0.2, FLOOR + 0.09), 0.08, 0.1, "planks_weathered", wood, 0.012)
                continue
            b.beam(start, mid, 0.075, 0.1, "planks_weathered", wood, 0.012, up=(0, 0, 1) if dx or dy else (1, 0, 0))
            b.beam(mid, end, 0.075, 0.1, "planks_weathered", wood, 0.012)
        solid(x_post - 0.12, x_post + 0.12, y - 0.12, y + 0.12, FLOOR, zb)
    # viga corta de la punta y cenefa de tablitas en pico
    def picket(x, y, zt, l, along_x):
        w, t = 0.135, 0.02
        u = Vector((1, 0, 0)) if along_x else Vector((0, 1, 0))
        n = Vector((0, 1, 0)) if along_x else Vector((-1, 0, 0))
        o = Vector((x, y, 0))
        tint = shade(rng, 0.72, 1.05)
        ou = (rng.randrange(7) + 0.64) / 7
        shape = [(-w / 2, zt), (-w / 2, zt - l + 0.07), (0, zt - l), (w / 2, zt - l + 0.07), (w / 2, zt)]
        for s in (1, -1):
            ids = [b.vert(o + u * a + Vector((0, 0, z)) + n * s * t / 2, (ou + a / 2, z / 2), tint, n * s) for a, z in shape]
            for f in ((0, 1, 4), (1, 3, 4), (1, 2, 3)):
                b.face([ids[i] for i in f], "planks_weathered", d=n * s)
        if b.hi:
            for i in range(4):
                (a, z), (c, q) = shape[i], shape[i + 1]
                nn = (u * (z - q) * -1 + Vector((0, 0, a - c)) * 1)
                nn = nn if nn.dot(u * ((a + c) / 2) + Vector((0, 0, (z + q) / 2 - zt + l / 2))) > 0 else -nn
                ids = [b.vert(o + u * p[0] + Vector((0, 0, p[1])) + n * e, (ou, p[1] / 2), tint, nn) for p, e in (((a, z), t / 2), ((c, q), t / 2), ((c, q), -t / 2), ((a, z), -t / 2))]
                b.face(ids, "planks_weathered", d=nn)
    for yy in (y1 - 0.02, y0 + 0.02):
        b.beam((XF, yy, roof_z(XF) - 0.05), (x_out - 0.02, yy, roof_z(x_out) - 0.05), 0.045, 0.24, "planks_weathered", wood, 0.014, jit=0.008)
        k = 0
        x = x_out + 0.1
        while x < XF - 0.02:
            if k not in (9, 17):
                picket(x, yy - 0.035 * (1 if yy > 0 else -1), roof_z(x) - 0.12 + rng.uniform(-0.01, 0.01), (0.62 if x > x_post else 0.4) + rng.uniform(-0.05, 0.05), True)
            x += 0.145
            k += 1
    y = y0 + 0.1
    while y < y1 - 0.1:
        if rng.random() > 0.12:
            picket(x_out + 0.03, y, roof_z(x_out) - 0.03, 0.25 + rng.uniform(-0.03, 0.03), False)
        y += 0.145 if b.hi else 0.29
    # canaleta colgada, cortada y con una punta caída, y bajadas
    n = 8 if b.hi else 3
    for a, c, za, zc in ((y1 + 0.05, 1.6, 0.0, -0.05), (1.5, -3.2, -0.03, -0.03), (-3.25, y0 - 0.1, -0.03, -0.17)):
        rows = []
        for yy, zz in ((a, za), (c, zc)):
            rows.append([(x_out - 0.075 + 0.07 * math.cos(t), yy, roof_z(x_out) + 0.0 + zz + 0.075 * math.sin(t)) for t in [math.pi + math.pi * k / n for k in range(n + 1)]])
        for s in (1, -1):
            ids = [[b.vert(p, (p[1] / 2, k / 20), (0.62, 0.55, 0.5)) for k, p in enumerate(r)] for r in rows]
            mid = Vector((x_out - 0.075, (a + c) / 2, roof_z(x_out)))
            for k in range(n):
                q = [ids[0][k], ids[0][k + 1], ids[1][k + 1], ids[1][k]]
                m = sum((b.v[i] for i in q), Vector()) / 4
                b.face(q, "metal_rust", d=(m - mid) * s)
    for y in (ys[0] + 0.02, ys[3] - 0.02):
        zt = roof_z(x_out) - 0.06
        b.tube([(x_out - 0.07, y + 0.12, zt), (x_out - 0.05, y + 0.12, zt - 0.13), (x_post - 0.2, y + 0.12, zt - 0.5), (x_post - 0.14, y + 0.11, zt - 0.7), (x_post - 0.13, y + 0.1, FLOOR + 0.12), (x_post - 0.28, y + 0.12, FLOOR + 0.04)], 0.042, "metal_rust", 9, (0.72, 0.62, 0.56))
        for z in (FLOOR + 0.7, FLOOR + 1.5):
            b.lathe([(0.044, 0), (0.054, 0.005), (0.054, 0.035), (0.044, 0.04)], (x_post - 0.13, y + 0.1, z), (0, 0, 1), "metal_rust", 9, (0.5, 0.42, 0.38))


# ---------- interior ----------
def inside(b):
    rng = b.rng
    # piso de tablas a lo largo, con faltantes y el entramado abajo
    n = 29 if b.hi else 7
    for i in range(n):
        x = XF + 0.13 + i * (XB - XF - 0.24) / (n - 1)
        y = YS + 0.05
        while y < YN - 0.1:
            l = min(rng.uniform(1.8, 3.4), YN - 0.05 - y)
            hole = (i, y) and 7 <= i <= 9 and 3.2 < y + l / 2 < 4.8
            cut = 0.55 if hole else 0.0
            b.box((x, y + (l - cut) / 2, FLOOR - 0.018), (5.74 / (n - 1) - 0.007, l - 0.008 - cut, 0.036), "planks_weathered", rot(rng.uniform(-0.002, 0.002), rng.uniform(-0.01, 0.01)), shade(rng, 0.55, 0.9), 0.006, 0.003, along=1)
            y += l
    b.box((XR, (YN + YS) / 2, FLOOR - 0.12), (XB - XF - 0.15, YN - YS - 0.15, 0.05), "timber_dark", None, (0.25, 0.23, 0.21), 0)
    # forro de las paredes
    for (o, u, w), holes, seed in ((WALL_F, H_FRONT, 71), (WALL_B, H_BACK, 72), (WALL_N, [], 73), (WALL_S, H_SOUTH, 74)):
        o2 = Vector(o) + Vector(u) * w - Vector(u).cross(Vector((0, 0, 1))) * 0.1
        inner = [(w - h[2], h[1], w - h[0], h[3]) for h in holes]
        lining(b, o2, -Vector(u), w, FLOOR, EAVE - 0.1, inner, seed)
        n2 = Vector(u).cross(Vector((0, 0, 1)))
        for h in holes:  # contramarco
            for a in (h[0] - 0.05, h[2] + 0.05):
                p = Vector(o) + Vector(u) * a - n2 * 0.125
                z0 = max(FLOOR, h[1])
                b.box(p + Vector((0, 0, (z0 + h[3]) / 2)), (0.1 if abs(u[0]) else 0.03, 0.03 if abs(u[0]) else 0.1, h[3] - z0 + 0.1), "timber_dark", None, (0.62, 0.58, 0.54), 0.008)
            p = Vector(o) + Vector(u) * (h[0] + h[2]) / 2 - n2 * 0.125
            l = h[2] - h[0] + 0.24
            b.box(p + Vector((0, 0, h[3] + 0.05)), (l if abs(u[0]) else 0.034, 0.034 if abs(u[0]) else l, 0.11), "timber_dark", None, (0.62, 0.58, 0.54), 0.008)
    # tabique de la boletería: ventanilla con mostrador y paso
    y = -2.3
    holes = [(0.55, 0, 1.8, FLOOR + 2.25), (3.0, FLOOR + 1.0, 4.4, FLOOR + 1.95)]
    lining(b, (XB - 0.12, y + 0.05, 0), (-1, 0, 0), XB - XF - 0.24, FLOOR, EAVE - 0.15, holes, 75, 0.05)
    lining(b, (XF + 0.12, y - 0.05, 0), (1, 0, 0), XB - XF - 0.24, FLOOR, EAVE - 0.15, [(XB - XF - 0.24 - h[2], h[1], XB - XF - 0.24 - h[0], h[3]) for h in holes], 76, 0.05)
    studs(b, (XB - 0.12, y + 0.04, 0), (-1, 0, 0), XB - XF - 0.24, FLOOR, EAVE - 0.15, holes)
    opening(b, (XB - 0.12, y + 0.05, 0), (-1, 0, 0), 0.55, 1.8, FLOOR, FLOOR + 2.25, False, (0.66, 0.62, 0.58))
    opening(b, (XB - 0.12, y + 0.05, 0), (-1, 0, 0), 3.0, 4.4, FLOOR + 1.0, FLOOR + 1.95, False, (0.66, 0.62, 0.58))
    b.box((XB - 0.12 - 3.7, y + 0.1, FLOOR + 0.98), (1.75, 0.55, 0.05), "timber_dark", rot(0.01), (0.7, 0.6, 0.52), 0.014)
    for k in range(9):
        if k not in (3, 4):
            b.tube([(XB - 3.2 - k * 0.15, y, FLOOR + 1.0), (XB - 3.2 - k * 0.15, y, FLOOR + 1.95)], 0.008, "metal_rust", 6, (0.6, 0.5, 0.45))
    for x0, x1, z0, z1 in ((XF, XB - 1.92, 0, 1.0), (XF, XB - 4.52, 1.0, 1.95), (XB - 3.12, XB - 1.92, 1.0, 1.95), (XF, XB - 1.92, 1.95, 2.9), (XB - 0.67, XB, 0, 2.9), (XB - 1.92, XB - 0.67, 2.25, 2.9)):
        solid(x0, x1, y - 0.08, y + 0.08, FLOOR + z0, FLOOR + z1)
    solid(XB - 4.7, XB - 2.95, y - 0.18, y + 0.38, FLOOR, FLOOR + 1.0)
    # mostrador, estantes caídos y banco largo de la sala
    for k in range(3):
        b.box((XB - 0.3, 3.6 - 0.02 * k, FLOOR + 0.42 + k * 0.45), (0.36, 1.9, 0.03), "planks_weathered", rot(x=0.05 * k), shade(rng, 0.6, 0.85), 0.006)
    for yy in (2.7, 4.5):
        b.box((XB - 0.3, yy, FLOOR + 0.75), (0.36, 0.03, 1.5), "planks_weathered", None, shade(rng, 0.6, 0.85), 0.006)
    solid(XB - 0.48, XB - 0.1, 2.65, 4.55, FLOOR, FLOOR + 1.45)
    # escombros: tablas, chapas caídas bajo el hueco del techo, revoque
    for _ in range(16):
        x, yy = rng.uniform(XF + 0.6, XB - 0.7), rng.uniform(-1.6, YN - 0.6)
        if abs(yy - 0.45) < 0.9:
            continue
        b.box((x, yy, FLOOR + 0.025), (rng.uniform(0.1, 0.2), rng.uniform(0.5, 1.6), 0.025), "planks_weathered", rot(rng.uniform(-0.03, 0.03), 0, rng.uniform(0, 3)), shade(rng, 0.5, 0.85), 0.005, 0.006)
    for x, yy, a in ((6.9, 3.2, 0.5), (7.6, 2.2, -0.4)):
        b.sheet((x, yy, FLOOR + 0.05), (math.cos(a), math.sin(a), 0.05), (-math.sin(a), math.cos(a), 0.1), (0, 0, PITCH * 7, 1.5), "corrugated_rust", (0.8, 0.78, 0.75), (), None, 3, "wave", 0.018, 0, 0.25)
    for _ in range(40 if b.hi else 0):
        pebble(b, (rng.uniform(XF + 0.3, XB - 0.3), rng.uniform(YS + 0.3, YN - 0.3), FLOOR + 0.012), rng.uniform(0.015, 0.05), "plaster_damp", shade(rng, 0.7, 0.95))


# ---------- andén ----------
def platform(b):
    rng = b.rng
    # frente de piedra: tres hiladas trabadas
    for r in range(3):
        y = PY0 - rng.uniform(0, 0.2)
        while y < PY1 + 0.02:
            l = min(rng.uniform(0.32, 0.6), PY1 + 0.05 - y)
            if l > 0.08:
                b.box((EDGE + 0.17 + rng.uniform(-0.012, 0.012), y + l / 2, 0.09 + r * 0.195), (0.26, l - 0.014, 0.185), "concrete_worn", rot(z=rng.uniform(-0.02, 0.02)), shade(rng, 0.5, 0.85), 0.022, 0.012)
            y += l
    b.box((EDGE + 0.36, (PY0 + PY1) / 2, 0.3), (0.2, PY1 - PY0, 0.62), "concrete_worn", None, (0.25, 0.25, 0.24), 0)
    # cordón de losas de piedra
    y = PY0 - 0.03
    while y < PY1:
        l = min(rng.uniform(0.85, 1.25), PY1 - y)
        if l > 0.1:
            b.box((EDGE + 0.2 + rng.uniform(-0.02, 0.02), y + l / 2, FLOOR - 0.075 + rng.uniform(-0.012, 0.006)), (0.5, l - 0.018, 0.15), rng.choice(("concrete_worn", "concrete_worn", "concrete_mossy")), rot(rng.uniform(-0.008, 0.008), rng.uniform(-0.02, 0.01), rng.uniform(-0.012, 0.012)), shade(rng, 0.72, 1.02), 0.026, 0.01)
        y += l
    # losas del piso
    def slabs(x0, x1, y0, y1, nx, ny):
        for i in range(nx):
            for j in range(ny):
                xa, xc = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx
                ya, yc = y0 + (y1 - y0) * j / ny, y0 + (y1 - y0) * (j + 1) / ny
                mat = "concrete_mossy" if rng.random() < 0.13 else ("asphalt_cracked" if rng.random() < 0.18 else "concrete_worn")
                split = rng.random() < 0.3
                parts = [(xa, xc, ya, yc)] if not split else [(xa, xc, ya, ya + (yc - ya) * 0.45), (xa, xc, ya + (yc - ya) * 0.45, yc)]
                for a, c, e, g in parts:
                    b.box(((a + c) / 2, (e + g) / 2, FLOOR - 0.05 + rng.uniform(-0.014, 0.004)), (c - a - 0.014, g - e - 0.014, 0.1), mat, rot(rng.uniform(-0.01, 0.01), rng.uniform(-0.01, 0.01), rng.uniform(-0.006, 0.006)), shade(rng, 0.7, 1.0), 0.014, 0.008)
    slabs(EDGE + 0.44, XF + 0.02, PY0, PY1, 3, 16)
    slabs(XF + 0.02, 7.1, YN + 0.08, PY1, 2, 2)
    slabs(XF + 0.02, 7.6, PY0, YS - 0.08, 2, 4)
    b.box(((EDGE + XF) / 2 + 0.2, (PY0 + PY1) / 2, FLOOR - 0.17), (XF - EDGE - 0.2, PY1 - PY0 - 0.06, 0.12), "concrete_worn", None, (0.2, 0.2, 0.18), 0)
    # muros de los otros bordes
    for x0, x1, y in ((EDGE + 0.1, 3.9, PY1), (3.9, 7.1, PY1), (EDGE + 0.1, 7.6, PY0)):
        n = round((x1 - x0) / 0.5)
        for k in range(n):
            for z in (0.12, 0.38, 0.6):
                a, c = x0 + (x1 - x0) * k / n, x0 + (x1 - x0) * (k + 1) / n
                b.box(((a + c) / 2, y - 0.1 * (1 if y > 0 else -1), z), (c - a - 0.014, 0.2, 0.24), "concrete_worn", None, shade(rng, 0.5, 0.8), 0.02, 0.01)
    # rampa quebrada hacia el frente: losas inclinadas con cordón de piedra
    L = 3.6
    slope = FLOOR / L
    for k in range(5):
        ya, yc = PY1 + L * k / 5, PY1 + L * (k + 1) / 5
        for i in range(2):
            x = EDGE + 0.72 + i * 0.95
            zc = FLOOR - slope * ((ya + yc) / 2 - PY1) - 0.05
            broken = (k, i) in ((1, 1), (3, 0))
            b.box((x, (ya + yc) / 2, zc - (0.05 if broken else 0)), (0.94, L / 5 - 0.012, 0.12), "asphalt_cracked" if (k + i) % 3 == 0 else "concrete_worn", rot(-math.atan(slope) + (0.09 if broken else 0) * (1 if i else -1), rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03)), shade(rng, 0.7, 0.98), 0.018, 0.014)
        b.box((EDGE + 0.14, (ya + yc) / 2, FLOOR - slope * ((ya + yc) / 2 - PY1) - 0.09), (0.32, L / 5 - 0.01, 0.3), "concrete_mossy" if k in (1, 2) else "concrete_worn", rot(-math.atan(slope), 0, rng.uniform(-0.03, 0.03)), shade(rng, 0.8, 1.02), 0.03, 0.014)
        z = FLOOR - slope * (ya - PY1) - 0.22
        if z > 0.06:
            b.box((EDGE + 0.16, (ya + yc) / 2, z / 2), (0.26, L / 5 - 0.02, z), "concrete_worn", None, shade(rng, 0.5, 0.75), 0.02, 0.01)
        solid(EDGE, EDGE + 1.95, ya, yc, -0.3, FLOOR - slope * (ya - PY1) - 0.06 * (k > 0))
    # escalones al lado de la rampa, comidos, con tablones encima
    for k in range(3):
        z = FLOOR - 0.19 * (k + 1)
        y = PY1 + 0.2 + k * 0.42
        for i in range(3):
            b.box((4.05 + i * 0.62, y, z / 2 - 0.02), (0.61, 0.44, z + 0.04), "concrete_worn", rot(rng.uniform(-0.02, 0.02), rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03)), shade(rng, 0.65, 0.95), 0.03, 0.02)
        solid(3.74, 5.6, y - 0.22, y + 0.22, -0.3, z)
    b.beam((5.0, PY1 - 0.4, FLOOR + 0.03), (4.5, PY1 + 2.5, 0.06), 0.2, 0.045, "planks_weathered", (0.8, 0.78, 0.72), 0.008, jit=0.01)
    b.beam((4.2, PY1 - 0.1, FLOOR + 0.03), (5.3, PY1 + 2.2, 0.1), 0.18, 0.04, "planks_weathered", (0.7, 0.68, 0.62), 0.008, jit=0.01)
    # escalera del contrafrente y de la puerta del fondo
    for k in range(3):
        z = FLOOR - 0.19 * (k + 1)
        b.box((3.4, PY0 - 0.2 - k * 0.34, z / 2), (1.5, 0.36, z), "concrete_worn", None, shade(rng, 0.65, 0.9), 0.025, 0.012)
        solid(2.65, 4.15, PY0 - 0.37 - k * 0.34, PY0 - k * 0.34, -0.3, z)
        b.box((XB + 0.28 + k * 0.34, (BACK[0] + BACK[1]) / 2, z / 2), (0.36, 1.7, z), "concrete_worn", None, shade(rng, 0.65, 0.9), 0.025, 0.012)
        solid(XB + 0.08 + k * 0.34, XB + 0.46 + k * 0.34, BACK[0] - 0.2, BACK[1] + 0.2, -0.3, z)
    for x0, x1, y0, y1 in ((EDGE, XB + 0.08, YS - 0.05, YN + 0.05), (EDGE, 7.1, YN, PY1), (EDGE, 7.6, PY0, YS)):
        solid(x0, x1, y0, y1, -0.3, FLOOR)
    # tablones sueltos sobre el andén
    for x, y, a, l in ((3.0, 7.6, 1.2, 1.9), (4.4, 7.3, 1.9, 1.5), (3.6, -3.2, 0.4, 1.3), (5.0, 7.9, 1.45, 2.4), (6.2, 8.3, 1.5, 2.2)):
        b.box((x, y, FLOOR + 0.035), (0.17, l, 0.035), "planks_weathered", rot(rng.uniform(-0.02, 0.02), 0, a), shade(rng, 0.65, 0.95), 0.007, 0.01)


# ---------- vías ----------
def tracks(b, part):
    rng = random.Random(90 + part)
    b.rng = rng
    ys = (0.0, 40.6) if part == 0 else (-40.6, 0.0)
    y = ys[0] + 0.3
    while y < ys[1]:
        end = max(0.0, abs(y) - 38.5)
        if rng.random() > 0.04 + end * 0.25:
            sleeper(b, 0, y, 0)
        y += 0.62
    for x in (-0.7525, 0.7525):
        y = ys[0]
        while y < ys[1] - 0.5:
            l = min(8.1, ys[1] - y)
            m = 4 if b.hi else 1
            dz = rng.uniform(-0.006, 0.003)
            pts = [(x + rng.uniform(-0.006, 0.006), y + (l - 0.012) * k / m, RAIL_TOP - 0.146 + dz + (rng.uniform(-0.008, 0.0) if 0 < k < m else 0)) for k in range(m + 1)]
            if abs(y + l) > 40 and x > 0 and part == 0:
                pts[-1] = (x + 0.12, pts[-1][1], pts[-1][2] - 0.06)
            rail(b, pts)
            for s in (-1, 1):  # eclisa
                b.box((x + s * 0.03, y, RAIL_TOP - 0.08), (0.022, 0.5, 0.07), "metal_rust", None, (0.55, 0.48, 0.45), 0.005)
                for k in (-0.18, -0.06, 0.06, 0.18):
                    b.rivet((x + s * 0.042, y + k, RAIL_TOP - 0.08), (s, 0, 0), 0.02)
            y += l
    if part == 1:
        y = -12.6
        while y > -40:
            x = siding_x(y)
            yaw = math.atan2(siding_x(y - 0.3) - siding_x(y + 0.3), 0.6)
            if abs(x) > 1.9:
                sleeper(b, x, y, yaw)
            elif abs(x) > 0.5:
                sleeper(b, x / 2, y - 0.31, yaw / 2, 2.5 + x)
            y -= 0.62
        for s in (-0.7525, 0.7525):
            step = 1.3 if b.hi else 3.0
            pts, y = [], -12.1
            while y > -40.4:
                yaw = math.atan2(siding_x(y - 0.3) - siding_x(y + 0.3), 0.6)
                pts.append((siding_x(y) + s * math.cos(yaw), y + s * math.sin(yaw), RAIL_TOP - 0.146))
                y -= step
            rail(b, pts)
        # contrarrieles, palanca de cambio y tirantes
        for s in (-1, 1):
            rail(b, [(s * 0.62, -33.5, RAIL_TOP - 0.146), (s * 0.66, -31.5, RAIL_TOP - 0.146), (s * 0.66, -29.8, RAIL_TOP - 0.146), (s * 0.6, -28.6, RAIL_TOP - 0.146)])
        b.box((-1.9, -39.2, 0.28), (0.5, 0.7, 0.12), "wood_sleeper", None, (0.8, 0.8, 0.8), 0.015)
        b.box((-1.9, -39.2, 0.42), (0.24, 0.34, 0.2), "metal_painted", None, (0.7, 0.6, 0.55), 0.02)
        b.tube([(-1.9, -39.2, 0.5), (-2.15, -39.35, 1.35)], 0.022, "metal_rust", 8)
        b.lathe([(0, 0), (0.09, 0), (0.09, 0.08), (0, 0.08)], (-2.13, -39.34, 1.28), (-0.27, -0.16, 0.95), "metal_rust", 10, (0.8, 0.5, 0.4))
        b.tube([(-1.7, -39.2, 0.3), (0.7, -39.2, 0.27)], 0.02, "metal_rust", 6)
        bumper(b, SIDING, -12.0)
        signal(b, 3.35, -13.5)


def bumper(b, x, y):
    """Parachoques de rieles doblados con travesaño de quebracho."""
    for s in (-0.7525, 0.7525):
        rail(b, [(x + s, y - 1.5, RAIL_TOP), (x + s, y - 0.5, RAIL_TOP + 0.35), (x + s, y - 0.12, RAIL_TOP + 1.05)], (0.75, 0.6, 0.55))
        b.beam((x + s, y + 0.9, 0.12), (x + s, y - 0.1, RAIL_TOP + 0.95), 0.12, 0.14, "metal_rust", (0.7, 0.56, 0.5), 0.012)
    b.box((x, y - 0.22, RAIL_TOP + 0.72), (2.4, 0.26, 0.32), "timber_dark", rot(0.02, 0.012), (0.8, 0.72, 0.66), 0.03, 0.012)
    for s in (-0.8, 0.8):
        b.box((x + s, y - 0.37, RAIL_TOP + 0.72), (0.4, 0.05, 0.36), "metal_painted", rot(0.02), (0.95, 0.7, 0.6), 0.012)
        for i in (-0.13, 0.13):
            b.rivet((x + s + i, y - 0.395, RAIL_TOP + 0.8), (0, -1, 0), 0.025)
    solid(x - 1.2, x + 1.2, y - 0.5, y + 0.3, 0, RAIL_TOP + 0.95)


def signal(b, x, y):
    """Señal de brazo: poste reticulado, brazo caído, lentes y escalerilla."""
    h = 6.4
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.beam((x + sx * 0.16, y + sy * 0.16, 0), (x + sx * 0.07, y + sy * 0.07, h), 0.035, 0.035, "metal_rust", (0.8, 0.68, 0.62), 0.004, up=(0, 1, 0))
    n = 13 if b.hi else 6
    for k in range(n):
        z0, z1 = h * k / n, h * (k + 1) / n
        r0, r1 = 0.16 - 0.09 * z0 / h, 0.16 - 0.09 * z1 / h
        f = 1 if k % 2 else -1
        for s in (-1, 1):
            b.beam((x - f * r0, y + s * r0, z0), (x + f * r1, y + s * r1, z1), 0.02, 0.02, "metal_rust", (0.75, 0.62, 0.56), 0, up=(0, 1, 0))
            b.beam((x + s * r0, y - f * r0, z0), (x + s * r1, y + f * r1, z1), 0.02, 0.02, "metal_rust", (0.75, 0.62, 0.56), 0, up=(1, 0, 0))
    b.box((x, y, 0.1), (0.62, 0.62, 0.3), "concrete_mossy", None, (0.8, 0.8, 0.8), 0.03)
    b.lathe([(0.1, 0), (0.1, 0.05), (0.03, 0.12), (0.045, 0.2), (0, 0.32)], (x, y, h), (0, 0, 1), "metal_rust", 10)
    a = -0.62
    b.box((x + 0.62 * math.cos(a), y + 0.12, h - 0.75 + 0.62 * math.sin(a)), (1.25, 0.018, 0.24), "metal_painted", rot(y=-a), (1.1, 0.75, 0.65), 0.004)
    b.box((x + 1.02 * math.cos(a), y + 0.132, h - 0.75 + 1.02 * math.sin(a)), (0.1, 0.012, 0.24), "plaster_damp", rot(y=-a), (1.1, 1.1, 1.05), 0)
    for k in (0.12, 0.34):
        b.lathe([(0.1, 0), (0.1, 0.03), (0.08, 0.035), (0, 0.02)], (x - k * math.cos(a), y + 0.11, h - 0.75 - k * math.sin(a)), (0, 1, 0), "metal_rust", 12)
    for s in (-0.15, 0.15):
        b.tube([(x + s, y - 0.42, 0.1), (x + s, y - 0.2, h - 1.1)], 0.012, "metal_rust", 5)
    for k in range(16 if b.hi else 0):
        yy = y - 0.42 + 0.22 * (k + 1) / 17
        b.tube([(x - 0.15, yy, 0.1 + (h - 1.2) * (k + 1) / 17), (x + 0.15, yy, 0.1 + (h - 1.2) * (k + 1) / 17)], 0.009, "metal_rust", 5)
    solid(x - 0.2, x + 0.2, y - 0.4, y + 0.2, 0, h, open=True)


def ballast(b, part):
    rng = random.Random(190 + part)
    b.rng = rng
    lo, hi = (0, 41.2) if part == 0 else (-41.2, 0)
    prof = [(-2.05, -0.06), (-1.6, 0.05), (-1.25, 0.15), (-0.75, 0.2), (0, 0.19), (0.75, 0.2), (1.25, 0.16), (1.6, 0.06), (2.05, -0.06)]
    def strip(center, y0, y1, half=1):
        n = max(2, round((y1 - y0) / (0.5 if b.hi else 2.0)))
        rows = []
        for j in range(n + 1):
            y = y0 + (y1 - y0) * j / n
            fade = min(1.0, (41.2 - abs(y)) / 2.5)
            row = []
            for px, pz in prof:
                x = center(y) + px * 1.0
                nz = noise.noise((x * 1.3, y * 1.3, 0.0)) * 0.045 if b.hi else 0
                row.append(b.vert((x, y, (pz + nz) * fade - 0.02), (x / 2, y / 2), shade(rng, 0.7, 0.95, 0.03)))
            rows.append(row)
        for r, s in zip(rows, rows[1:]):
            for k in range(len(prof) - 1):
                b.face((r[k], r[k + 1], s[k + 1], s[k]), "gravel_ballast", d=(0, 0, 1))
    strip(lambda y: 0, lo, hi)
    if part == 1:
        strip(siding_x, -39.5, -11.0)
    if not b.hi:
        return
    for _ in range(620):
        y = rng.uniform(lo, hi) * 0.985
        cx = siding_x(y) if part == 1 and y < -12 and rng.random() < 0.4 else 0
        x = rng.gauss(0, 0.85)
        if abs(x) > 2.4 or abs(abs(x) - 0.7525) < 0.09 or (cx == 0 and x > 1.68 and PY0 < y < PY1 + 3.6):
            continue
        z = 0.17 if abs(x) < 1.1 else max(0.0, 0.17 - (abs(x) - 1.1) * 0.19)
        pebble(b, (cx + x, y, z), rng.uniform(0.02, 0.055), "gravel_ballast", shade(rng, 0.65, 1.1, 0.04))


# ---------- alrededores ----------
def yard(b):
    rng = b.rng
    # cerco caído a la izquierda del anexo
    x = AX1 + 0.6
    tops = []
    for k in range(7):
        lean = rot(rng.uniform(-0.1, 0.1), rng.uniform(-0.12, 0.12) if k != 3 else 0.7)
        y = AY - 0.5 + k * 0.25
        b.box((x, y, 0.5), (0.12, 0.12, 1.15), "timber_dark", lean, shade(rng, 0.65, 0.95), 0.014, 0.01)
        tops.append((x, y))
        x += 1.75
    for k, ((xa, ya), (xc, yc)) in enumerate(zip(tops, tops[1:])):
        for z in (0.35, 0.65, 0.95):
            if rng.random() < 0.8:
                drop = rng.choice((0, 0, 0, 0.3)) if k != 2 else 0.3
                b.beam((xa - 0.1, ya + 0.08, z + rng.uniform(-0.03, 0.03)), (xc + 0.1, yc + 0.08, max(0.05, z - drop)), 0.03, 0.14, "planks_weathered", shade(rng, 0.65, 0.95), 0.007, jit=0.012)
    f1_x0, f1_y0 = tops[0]
    f1_x1, f1_y1 = tops[-1]
    f1_len = math.hypot(f1_x1 - f1_x0, f1_y1 - f1_y0) + 0.16
    f1_cx, f1_cy = (f1_x0 + f1_x1) / 2, (f1_y0 + f1_y1) / 2 + 0.04
    solid(f1_cx - f1_len / 2, f1_cx + f1_len / 2, f1_cy - 0.12, f1_cy + 0.12, 0, 1.05, yaw=math.atan2(f1_y1 - f1_y0, f1_x1 - f1_x0), open=True)
    # segundo tramo hacia el fondo, junto a la vía muerta
    for k in range(6):
        y = -13.0 - k * 1.9
        b.box((9.3 + 0.1 * k, y, 0.48), (0.12, 0.12, 1.1), "timber_dark", rot(rng.uniform(-0.12, 0.12), rng.uniform(-0.2, 0.2)), shade(rng, 0.65, 0.95), 0.014, 0.01)
        if k < 5:
            for z in (0.4, 0.8):
                if rng.random() < 0.75:
                    b.beam((9.36 + 0.1 * k, y + 0.1, z), (9.46 + 0.1 * k, y - 2.0, max(0.06, z - rng.choice((0, 0, 0.35)))), 0.03, 0.14, "planks_weathered", shade(rng, 0.65, 0.95), 0.007, jit=0.012)
    f2_len = math.hypot(0.5, 9.5) + 0.16
    solid(9.58 - 0.12, 9.58 + 0.12, -17.75 - f2_len / 2, -17.75 + f2_len / 2, 0, 1.0, yaw=math.atan2(0.5, 9.5), open=True)
    # pila de durmientes y tablones
    for r in range(3):
        for k in range(4 - r):
            b.box((13.4 + (k + r * 0.5) * 0.28, -1.0 + rng.uniform(-0.1, 0.1), 0.09 + r * 0.17), (0.24, 2.4, 0.16), "wood_sleeper", rot(0, 0, rng.uniform(-0.04, 0.04)), shade(rng, 0.6, 0.95), 0.018, 0.012)
    solid(13.2, 14.5, -2.2, 0.2, 0, 0.55)
    for _ in range(10):
        b.box((rng.uniform(12.2, 15), rng.uniform(1.5, 5), 0.03), (0.17, rng.uniform(0.9, 2.2), 0.035), "planks_weathered", rot(rng.uniform(-0.03, 0.03), 0, rng.uniform(0, 3)), shade(rng, 0.6, 0.95), 0.007, 0.01)
    # chapas y tablones tirados frente al anexo y al vagón
    b.sheet((10.6, AY + 1.2, 0.06), (0.95, 0.3, 0.03), (-0.3, 0.94, 0.08), (0, 0, PITCH * 7, 1.9), "corrugated_rust", (0.85, 0.82, 0.8), (), None, 3, "wave", 0.018, 0, 0.3)
    # escalones de durmientes hasta la puerta del vagón
    for k in range(4):
        z = 0.305 * (k + 1)
        x = 2.74 + k * 0.34
        layers = 2 * (k + 1)
        for j in range(layers):
            b.box((x + 0.17, -17.15 + rng.uniform(-0.04, 0.04), 0.076 + j * 0.1525), (0.33, 1.35, 0.148), "wood_sleeper", rot(z=rng.uniform(-0.02, 0.02)), shade(rng, 0.65, 0.95), 0.016, 0.008)
        solid(x, x + 0.34, -17.82, -16.48, 0, z)


def bench(b, x, y, yaw):
    """Banco de andén: patas de hierro fundido y listones."""
    keep = b.M
    b.M = Matrix.Translation((x, y, FLOOR)) @ Matrix.Rotation(yaw, 4, "Z")
    for s in (-0.82, 0.0, 0.82):
        t = (0.5, 0.42, 0.38)
        b.tube([(s, 0.28, 0.0), (s, 0.24, 0.12), (s, 0.27, 0.3), (s, 0.24, 0.42), (s, -0.18, 0.4), (s, -0.26, 0.55), (s, -0.36, 0.95)], 0.02, "metal_rust", 8, t, curve=3)
        b.tube([(s, -0.34, 0.0), (s, -0.26, 0.15), (s, -0.2, 0.4)], 0.02, "metal_rust", 8, t, curve=3)
        if s:
            b.tube([(s, 0.25, 0.42), (s, 0.27, 0.6), (s, 0.1, 0.66), (s, -0.28, 0.64)], 0.016, "metal_rust", 7, t, curve=3)
    for k in range(5):
        b.box((0, 0.22 - k * 0.1, 0.44 - k * 0.004), (1.95, 0.085, 0.032), "planks_weathered", rot(0, b.rng.uniform(-0.006, 0.006)), tuple(v * w for v, w in zip(shade(b.rng, 0.9, 1.15), (1.1, 0.74, 0.5))), 0.009, 0.003)
    for k in range(4):
        if k != 2:
            b.box((0, -0.225 - k * 0.036, 0.56 + k * 0.105), (1.95, 0.03, 0.085), "planks_weathered", rot(0.33, b.rng.uniform(-0.008, 0.008)), tuple(v * w for v, w in zip(shade(b.rng, 0.9, 1.15), (1.1, 0.74, 0.5))), 0.009, 0.003)
    b.M = keep


def furniture(b):
    bench(b, XF - 0.5, 3.85, math.pi / 2)
    bench(b, XB - 0.7, 0.9, math.pi / 2 + 0.05)
    solid(XF - 0.88, XF - 0.2, 2.85, 4.85, FLOOR, FLOOR + 0.5)
    solid(XB - 1.05, XB - 0.35, -0.1, 1.9, FLOOR, FLOOR + 0.5)
    # cadena y gancho del farol
    for x, y, z, top in ((LX, LY, LZ, roof_z(LX) - 0.12), (XR, 1.2, LZ, RIDGE - 0.15)):
        b.tube([(x, y, top), (x, y, z + 0.33)], 0.006, "metal_rust", 5, (0.4, 0.35, 0.3))
        b.lathe([(0.03, 0), (0.042, 0.03), (0.036, 0.1), (0.02, 0.12), (0, 0.12)], (x, y, z + 0.09), (0, 0, 1), "lamp_glow", 12, (1.0, 0.78, 0.45))


LX, LY, LZ = 3.9, 1.75, FLOOR + 1.98


def plants(b):
    """Yuyos y enredadera de geometría: hojas y hierbas con el material `leaf_weed`."""
    rng = b.rng
    def tuft(x, y, z, h, n, dry):
        for _ in range(n if b.hi else max(2, n // 5)):
            a = rng.uniform(0, 6.283)
            d = Vector((math.cos(a), math.sin(a), 0))
            s = Vector((-d.y, d.x, 0)) * (0.006 if b.hi else 0.014)
            l, bow = h * rng.uniform(0.55, 1.1), rng.uniform(0.15, 0.6)
            o = Vector((x, y, z)) + d * rng.uniform(0, 0.09)
            t = (0.95, 0.82, 0.45) if rng.random() < dry else (0.5, 0.66, 0.26)
            k = rng.uniform(0.7, 1.1)
            c0, c1 = tuple(v * k * 0.45 for v in t), tuple(v * k for v in t)
            pts = [o + d * (bow * l * t2 * t2) + Vector((0, 0, l * (t2 - 0.25 * bow * t2 * t2))) for t2 in (0, 0.45, 0.8, 1)]
            nn = (Vector((0, 0, 1)) + d * -0.4).normalized()
            rows = [(b.vert(p - s * w, (0.3, i / 6), c0 if i == 0 else c1, nn), b.vert(p + s * w, (0.5, i / 6), c0 if i == 0 else c1, nn)) for i, (p, w) in enumerate(zip(pts[:3], (1, 0.9, 0.55)))]
            tip = b.vert(pts[3], (0.4, 0.5), c1, nn)
            first = len(b.v) - 7
            for sgn in (1, -1):
                k = 0 if sgn > 0 else len(b.v) - first
                if k:
                    for i in range(first, first + 7):
                        for seq in (b.v, b.uv, b.c, b.n):
                            seq.append(seq[i])
                for (p, q), (r, v) in zip(rows, rows[1:]):
                    b.face((p + k, q + k, v + k, r + k), LEAF, d=s.cross(Vector((0, 0, 1))) * sgn)
                b.face((rows[-1][0] + k, rows[-1][1] + k, tip + k), LEAF, d=s.cross(Vector((0, 0, 1))) * sgn)
    def leaf(p, n, size, tint):
        n = n.normalized()
        u = n.orthogonal().normalized()
        u = Matrix.Rotation(rng.uniform(0, 6.283), 3, n) @ u
        v = n.cross(u)
        pts = [p - u * size * 0.5, p + v * size * 0.42 - u * size * 0.1 - n * size * 0.12, p + u * size * 0.6 - n * size * 0.1, p - v * size * 0.42 - u * size * 0.1 - n * size * 0.12]
        ids = [b.vert(q, (0.5 + 0.2 * i, 0.5), tint, n) for i, q in enumerate(pts)]
        b.face((ids[0], ids[1], ids[2]), LEAF, d=n)
        b.face((ids[0], ids[2], ids[3]), LEAF, d=n)
    def vine(start, n, up, length, spread):
        """Rama que trepa pegada a un plano, con hojas alrededor."""
        p, n, up = Vector(start), Vector(n), Vector(up)
        side = n.cross(up)
        path, a = [p.copy()], rng.uniform(-0.3, 0.3)
        for k in range(int(length / 0.16)):
            a = max(-1.1, min(1.1, a + rng.uniform(-0.45, 0.45)))
            p = p + up * math.cos(a) * 0.16 + side * math.sin(a) * 0.16
            path.append(p + n * rng.uniform(0.0, 0.03))
        r = [0.014 * (1 - 0.75 * i / len(path)) for i in range(len(path))]
        if b.hi:
            b.tube(path, r, "timber_dark", 5, (0.5, 0.42, 0.34), False)
        for i, q in enumerate(path):
            for _ in range(5 if b.hi else 1):
                g = rng.uniform(0.6, 1.1)
                t = (0.36 * g, 0.55 * g, 0.2 * g) if rng.random() < 0.85 else (0.75 * g, 0.5 * g, 0.22 * g)
                off = side * rng.gauss(0, spread) + up * rng.gauss(0, spread) + n * rng.uniform(0.01, 0.07)
                leaf(q + off, n + Vector([rng.uniform(-0.5, 0.5) for _ in range(3)]), rng.uniform(0.06, 0.12) * (1 if b.hi else 2.2), t)
    # enredadera: junto a la esquina del andén, techo del anexo, frente de piedra y canaleta
    for k in range(5):
        vine((6.0 + k * 0.28, YN + 0.05, 0.75), (0, 1, 0), (rng.uniform(-0.25, 0.1), 0, 1), rng.uniform(1.3, 2.7), 0.07)
    for k in range(4):
        vine((AX1 - 0.4 - k * 0.3, AY + 0.45, annex_z(AX1 - 0.4 - k * 0.3) + 0.08), (0, 1, 0), (0.05, 0, -1), rng.uniform(0.7, 2.0), 0.08)
        vine((AX1 - 0.3 - k * 0.6, AY + 0.3 - 0.3 * k, annex_z(AX1 - 0.3 - k * 0.6) + 0.12), (0.2, 0, 1), (-0.95, -0.2, 0.2), 1.6, 0.1)
    for y in (6.6, 7.1, 3.0, 2.6, -2.0, -6.8, -7.2):
        vine((EDGE - 0.02, y, FLOOR), (-1, 0, 0), (0, 0.1, -1), rng.uniform(0.5, 0.95), 0.08)
        vine((EDGE + 0.1, y, FLOOR + 0.03), (0, 0, 1), (0.4, 0.9, 0), rng.uniform(0.5, 1.1), 0.08)
    for y in (4.4, 1.0, -2.6, -4.5):
        vine((2.3, y, roof_z(2.3) + 0.09), (-0.2, 0, 1), (0.1, 1, 0.02), rng.uniform(1.0, 1.9), 0.09)
    for y in (YN - 1.0, 0.0, YS + 0.45):
        vine((XB + 0.06, y, 0.1), (1, 0, 0), (0, 0, 1), rng.uniform(1.8, 3.2), 0.1)
    # yuyos contra las paredes, el andén, los postes y entre durmientes
    spots = []
    for _ in range(26):
        spots.append((rng.uniform(AX0 - 0.1, AX1 + 0.3), AY + rng.uniform(0.1, 0.55), 0, 0.6))
    for _ in range(14):
        spots.append((rng.uniform(EDGE - 0.4, EDGE - 0.05), rng.uniform(PY0, PY1), 0.02, 0.38))
    for _ in range(12):
        spots.append((rng.uniform(7.2, 7.6), rng.uniform(YN + 0.2, AY + 0.4), 0, 0.5))
    for y in (5.75, 2.05, -1.85, -5.55):
        spots += [(2.62 + rng.uniform(-0.2, 0.2), y + rng.choice((-0.2, 0.2)), FLOOR, 0.22) for _ in range(3)]
    for _ in range(34):
        spots.append((rng.uniform(-0.6, 0.6), rng.uniform(-7, 39), 0.17, 0.32))
    for _ in range(16):
        spots.append((XB + rng.uniform(0.1, 0.5), rng.uniform(YS, YN), 0, 0.55))
    for _ in range(12):
        spots.append((SIDING + rng.uniform(-1.6, 1.6), rng.uniform(-27, -12), 0.12, 0.45))
    for x, y, z, h in spots:
        if A_DOOR[0] - 0.1 < AX1 - x < A_DOOR[2] + 0.1 and y > AY:
            h *= 0.35
        tuft(x, y, z, h, 11, 0.55)


LEAF = "leaf_weed"

# ---------- objetos escaneados ----------
#   modelo: (triángulos LOD0, LOD1 o 0 si no se dibuja lejos, prefijo de los mapas por material)
PROPS = {
    "Barrel_01": (680, 110), "Barrel_02": (680, 110), "barrel_03": (680, 110), "wooden_crate_01": (640, 90), "wooden_crate_02": (680, 100),
    "Lantern_01": (1500, 110), "vintage_suitcase": (1100, 0), "drawer_cabinet": (1700, 0), "utility_box_01": (800, 90), "painted_wooden_chair_01": (900, 0),
    "WoodenTable_01": (700, 0), "wooden_bookshelf_worn": (1300, 0), "old_tyre": (600, 60), "hand_truck": (1300, 0),
}
# Pintura vieja: cuánto color queda y hacia qué tono va (los tambores vienen de rojo y azul vivos).
FADED = {"Barrel_01": (0.3, (0.75, 0.5, 0.38)), "Barrel_02": (0.22, (0.72, 0.6, 0.5)), "barrel_03": (0.3, (0.7, 0.55, 0.45)), "utility_box_01": (0.3, (0.75, 0.74, 0.66)),
         "wooden_crate_01": (0.6, (0.72, 0.68, 0.62)), "wooden_crate_02": (0.5, (0.8, 0.78, 0.72)), "vintage_suitcase_01": (0.6, (0.8, 0.75, 0.68)), "WoodenTable_01": (0.6, (0.75, 0.68, 0.6)),
         "drawer_cabinet": (0.5, (0.72, 0.66, 0.58)), "wooden_bookshelf_worn": (0.6, (0.75, 0.7, 0.62)), "painted_wooden_chair_01": (0.4, (0.7, 0.64, 0.56)), "hand_truck": (0.4, (0.8, 0.6, 0.48))}
#   modelo, x, y, z, giro Z, volcado X, volcado Y, escala
PLACED = [
    ("Lantern_01", LX, LY, LZ, 0.4, 0, 0, 1.15), ("Lantern_01", XR, 1.2, LZ, 1.1, 0, 0, 1.15),
    ("Barrel_01", 4.95, -2.3, FLOOR, 0.3, 0, 0, 1), ("barrel_03", 4.8, -4.95, FLOOR, 1.1, 0, 0, 1), ("Barrel_02", 13.6, AY - 1.2, 0, 0.6, 0, 0, 1),
    ("Barrel_01", 13.1, AY + 0.5, 0.28, 1.2, math.pi / 2, 0, 1), ("barrel_03", 8.35, -9.4, 0, 0.2, 0, 0, 1), ("Barrel_02", 3.9, -14.4, 0.3, 2.0, math.pi / 2, 0, 1),
    ("wooden_crate_02", 5.0, -3.4, FLOOR, 1.5, 0, 0, 1), ("wooden_crate_01", 4.95, -3.3, FLOOR + 0.47, 1.35, 0, 0, 1), ("wooden_crate_02", 4.7, -6.8, FLOOR, 0.5, 0, 0, 1.05),
    ("hand_truck", 5.05, -5.85, FLOOR, -1.4, -0.0, 0, 1), ("old_tyre", 14.8, -0.9, 0.0, 0, 0, 0, 1.2),
    ("vintage_suitcase", 7.2, 5.4, FLOOR, 0.4, 0, 0, 0.9), ("painted_wooden_chair_01", 7.0, -1.15, FLOOR, 0.7, math.pi / 2, 0, 1), ("painted_wooden_chair_01", 9.0, 4.4, FLOOR, 2.4, 0, 0, 1),
    ("WoodenTable_01", 9.0, 5.35, FLOOR, 0.1, 0, 0, 1), ("drawer_cabinet", XB - 0.45, -5.2, FLOOR, -math.pi / 2, 0, 0, 0.85), ("wooden_bookshelf_worn", 7.0, YS + 0.45, FLOOR, math.pi, 0, 0, 0.95),
    ("painted_wooden_chair_01", 7.9, -3.6, FLOOR, 0.3, 0, 0, 1), ("wooden_crate_01", 10.6, -4.95, FLOOR, 0.3, 0, 0, 1),
    ("wooden_crate_02", 12.2, YN + 0.6, 0.12, 0.1, 0, 0, 1), ("wooden_crate_01", 12.1, YN + 0.65, 0.59, 0.5, 0, 0, 1), ("Barrel_02", 11.2, YN + 0.45, 0.12, 0.6, 0, 0, 1), ("old_tyre", 11.7, YN + 1.5, 0.12, 0, 0, 0, 1.1),
    ("utility_box_01", 5.15, -8.2, FLOOR, -math.pi / 2, 0, 0, 1), ("wooden_crate_02", SIDING + 0.3, -14.4, RAIL_TOP + 1.17, 0.3, 0, 0, 1.1), ("wooden_crate_01", SIDING - 0.5, -19.6, RAIL_TOP + 1.17, 1.2, 0, 0, 1.1), ("Barrel_01", SIDING + 0.7, -19.4, RAIL_TOP + 1.17, 0.4, 0, 0, 1),
]
BLOCKING = {"Barrel_01": (0.28, 0.88), "Barrel_02": (0.25, 0.88), "barrel_03": (0.32, 0.93), "wooden_crate_01": (0.41, 0.35), "wooden_crate_02": (0.27, 0.47), "drawer_cabinet": (0.45, 1.6), "wooden_bookshelf_worn": (0.5, 1.9), "utility_box_01": (0.27, 1.1), "WoodenTable_01": (0.6, 0.55), "old_tyre": (0.3, 0.2)}


def fade(source, target, keep, tone):
    img = bpy.data.images.load(source)
    img.scale(512, 512)
    px = np.empty(512 * 512 * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    grey = px[:, :3] @ np.array([0.3, 0.55, 0.15], np.float32)
    px[:, :3] = np.clip((px[:, :3] * keep + grey[:, None] * (1 - keep)) * np.array(tone, np.float32) * 1.1, 0, 1)
    out = bpy.data.images.new("faded", 512, 512)
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw, out.file_format = target, "PNG"
    out.save()


def load_props():
    out = {}
    for name, budgets in PROPS.items():
        before = set(bpy.data.objects)
        home = next(d for d in (os.path.join(SOURCES, name, "1k"), os.path.join(SOURCES, name)) if os.path.exists(os.path.join(d, name + ".gltf")))
        bpy.ops.import_scene.gltf(filepath=os.path.join(home, name + ".gltf"))
        new = [o for o in bpy.data.objects if o not in before]
        meshes = [o for o in new if o.type == "MESH"]
        empties = [o for o in new if o.type != "MESH"]
        bpy.ops.object.select_all(action="DESELECT")
        for o in meshes:
            o.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        if len(meshes) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        for o in empties:
            bpy.data.objects.remove(o)
        if obj.data.has_custom_normals:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.remove_doubles(threshold=0.0002)
        bpy.ops.object.mode_set(mode="OBJECT")
        lo = min(v.co.z for v in obj.data.vertices)
        cx = (min(v.co.x for v in obj.data.vertices) + max(v.co.x for v in obj.data.vertices)) / 2
        cy = (min(v.co.y for v in obj.data.vertices) + max(v.co.y for v in obj.data.vertices)) / 2
        obj.data.transform(Matrix.Translation((-cx, -cy, -lo)))
        for slot in obj.material_slots:
            mat = slot.material
            stem = {"Lantern_01_brass": "Lantern_01_brass", "Lantern_01_glass": None}.get(mat.name, mat.name)
            if mat.name == "Lantern_01_glass":
                slot.material = bpy.data.materials.get("lamp_glow") or bpy.data.materials.new("lamp_glow")
                continue
            folder = os.path.join(home, "textures")
            for f in os.listdir(folder):
                for kind, key in (("color", "_diff_"), ("normal", "_nor_gl_"), ("orm", "_arm_")):
                    if f.startswith(stem) and key in f:
                        if kind == "color" and mat.name in FADED:
                            fade(os.path.join(folder, f), os.path.join(OUT, f"{mat.name}.color.png"), *FADED[mat.name])
                        else:
                            shutil.copy(os.path.join(folder, f), os.path.join(OUT, f"{mat.name}.{kind}.{f.rsplit('.', 1)[1]}"))
        levels = []
        for limit in budgets:
            if not limit:
                levels.append(None)
                continue
            copy = obj.copy()
            copy.data = obj.data.copy()
            bpy.context.scene.collection.objects.link(copy)
            count = sum(len(p.vertices) - 2 for p in copy.data.polygons)
            bpy.ops.object.select_all(action="DESELECT")
            copy.select_set(True)
            bpy.context.view_layer.objects.active = copy
            if count > limit:
                mod = copy.modifiers.new("d", "DECIMATE")
                mod.ratio = limit / count
                bpy.ops.object.modifier_apply(modifier="d")
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(42))
            mesh = copy.data
            bpy.data.objects.remove(copy)
            levels.append(mesh)
        bpy.data.objects.remove(obj)
        out[name] = levels
    return out


def place_props(props, lod, only):
    objs = []
    for name, x, y, z, a, tx, ty, s in PLACED:
        if (name == "Lantern_01") != only or props[name][lod] is None:
            continue
        mesh = props[name][lod].copy()
        lift = 0.0
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(tx, 4, "X") @ Matrix.Rotation(ty, 4, "Y") @ Matrix.Scale(s, 4)
        mesh.transform(m)
        if tx:
            lift = z - min(v.co.z for v in mesh.vertices)
            mesh.transform(Matrix.Translation((0, 0, lift)))
        tint = mesh.attributes.new("Col", "FLOAT_COLOR", "POINT")
        tint.data.foreach_set("color", [0.82, 0.8, 0.78, 1.0] * len(mesh.vertices))
        o = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(o)
        objs.append(o)
    return objs


# ---------- choque ----------
def colliders():
    t = 0.09
    def wall(o, u, w, z0, z1, holes):
        o, u = Vector(o), Vector(u)
        n = u.cross(Vector((0, 0, 1)))
        for u0, a, u1, c in subtract([(0, z0, w, z1)], holes):
            p, q = o + u * u0 + n * 0.04, o + u * u1 - n * (t + 0.05)
            solid(min(p.x, q.x), max(p.x, q.x), min(p.y, q.y), max(p.y, q.y), a, c)
    wall(*WALL_F, FLOOR, EAVE, H_FRONT)
    wall(*WALL_B, FLOOR, EAVE, H_BACK)
    wall(*WALL_N, 0, EAVE, [])
    wall(*WALL_S, 0, EAVE, H_SOUTH)
    # hastiales norte y sur hasta la cumbrera
    for y0_g, y1_g in ((YN - t - 0.05, YN + 0.04), (YS - 0.04, YS + t + 0.05)):
        for k in range(4):
            z0_g = EAVE + k * (RIDGE - EAVE) / 4
            z1_g = EAVE + (k + 1) * (RIDGE - EAVE) / 4
            hw = (XB - XF) / 2 * (1 - (k + 0.5) / 4)
            solid(XR - hw, XR + hw, y0_g, y1_g, z0_g, z1_g)
    # hojas de puerta abiertas de la estación
    for hx, hy, ang, w in ((XF + 0.1, DOOR[1] - 0.03, 0.2 - math.pi / 2, 1.3), (XB - 0.1, BACK[1] - 0.02, 1.2 + math.pi, 1.2)):
        yaw = (ang + math.pi / 2 + math.pi) % (2 * math.pi) - math.pi
        cx, cy = hx + w / 2 * math.cos(yaw), hy + w / 2 * math.sin(yaw)
        solid(cx - w / 2, cx + w / 2, cy - 0.04, cy + 0.04, FLOOR + 0.03, FLOOR + 2.23, yaw)
    # la ventana tiene reja: choca entera
    wall(*WALL_A, 0, 2.6, [A_DOOR])
    solid(XB, AX1, YN - 0.06, YN + 0.075, 0, 2.6)
    # la pared del frente sigue hasta el techo, que baja
    for k in range(5):
        x0, x1 = max(AX0 - 0.04, AX0 - 0.3 + k * 1.26), min(AX1, AX0 - 0.3 + (k + 1) * 1.26)
        high = annex_z(AX0 - 0.3 + (k + 0.5) * 1.26) - 0.05
        if high > 2.6:
            solid(x0, x1, AY - 0.14, AY + 0.04, 2.6, high)
    solid(TABLE[0] - 0.5, TABLE[0] + 0.5, TABLE[1] - 0.275, TABLE[1] + 0.275, A_FLOOR, A_FLOOR + 0.8)
    wall((AX0, AY, 0), (0, -1, 0), AY - YN, 0, 3.4, [])
    wall((AX1, YN - 1.2, 0), (0, 1, 0), AY - YN + 1.2, 0, 2.3, [])
    wall((XB, YN - 1.2, 0), (1, 0, 0), AX1 - XB, 0, 2.5, [])
    solid(AX0, AX1, YN, AY, -0.3, 0.12)
    # techos: escalones horizontales; se puede caminar por arriba
    for s in (-1, 1):
        for k in range(6):
            d0, d1 = k * 0.58, (k + 1) * 0.58
            z = RIDGE - (d0 + d1) / 2 * PITCH_TAN
            solid(XR + s * d0, XR + s * d1, YS - 0.45, YN + 0.5, z - 0.12, z + 0.08)
    for k in range(4):
        x0, x1 = 2.0 + k * 0.85, 2.0 + (k + 1) * 0.85
        solid(x0, x1, YS - 0.45, YN + 0.5, roof_z((x0 + x1) / 2) - 0.12, roof_z((x0 + x1) / 2) + 0.07)
    for k in range(5):
        x0, x1 = AX0 - 0.3 + k * 1.26, AX0 - 0.3 + (k + 1) * 1.26
        # más gruesa que el salto entre escalones: no queda luz por donde mirar
        solid(x0, x1, YN, AY + 0.4, annex_z((x0 + x1) / 2) - 0.19, annex_z((x0 + x1) / 2) + 0.1)
    solid(XR + 0.14, XR + 0.96, -3.33, -2.67, RIDGE - 1, RIDGE + 0.85)
    # locomotora: plataforma, capós, cabina (antepecho, pilares y techo sólidos; ventanales y puertas abiertos) y topes
    y, zr = LOCO_Y, RAIL_TOP
    deck = zr + 1.27
    ze, ridge = deck + 1.98, deck + 2.42
    c0, c1 = y - 1.12, y + 0.88
    solid(-1.34, 1.34, y - 4.6, y + 4.6, zr + 0.1, zr + 1.28)
    solid(-0.98, 0.98, y + 0.85, y + 4.05, zr + 1.28, zr + 2.9)
    solid(-0.94, 0.94, y - 4.0, y - 1.1, zr + 1.28, zr + 2.7)
    # cabina: antepecho delantero/trasero, costados fuera de las puertas y consola interior
    for yy in (c0, c1):
        solid(-1.31, 1.31, yy - 0.06, yy + 0.06, deck, deck + 1.02)
        solid(-0.97, 0.97, yy - 0.06, yy + 0.06, deck + 1.02, deck + 1.32)
        solid(-0.30, 0.30, yy - 0.06, yy + 0.06, deck + 1.32, ridge - 0.05)
        for sx in (-1, 1):
            solid(*sorted((sx * 0.86, sx * 0.97)), yy - 0.06, yy + 0.06, deck + 1.02, ze + 0.2)
    solid(-0.85, 0.85, c1 - 0.51, c1 - 0.09, deck, deck + 1.0)
    for sx in (-1, 1):
        x0_c, x1_c = sorted((sx * 1.25, sx * 1.32))
        solid(x0_c, x1_c, c0, y - 0.36, deck, deck + 1.05)
        solid(x0_c, x1_c, y + 0.14, c1, deck, deck + 1.05)
        solid(*sorted((sx * 1.21, sx * 1.32)), c0, c0 + 0.14, deck + 1.02, ze)
        solid(*sorted((sx * 1.21, sx * 1.32)), c1 - 0.14, c1, deck + 1.02, ze)
        solid(x0_c, x1_c, y - 0.44, y - 0.36, deck + 1.05, ze)
        solid(x0_c, x1_c, y + 0.14, y + 0.26, deck + 1.05, ze)
        solid(x0_c, x1_c, c0, c1, deck + 1.84, ze)
        solid(*sorted((sx * 0.86, sx * 1.40)), c0 - 0.17, c1 + 0.20, ze - 0.05, deck + 2.20)
    solid(-0.86, 0.86, c0 - 0.17, c1 + 0.20, deck + 2.08, ridge + 0.05)
    for f in (1, -1):
        solid(-1.2, 1.2, y + f * 4.6, y + f * 5.0, zr + 0.75, zr + 1.3)
    # vagones: uno cerrado y dos abiertos que se pueden pisar, cada uno con la puerta de su lado (`s`)
    solid(-1.38, 1.38, WAGONS[0] - 3.6, WAGONS[0] + 3.6, zr + 0.25, zr + 3.55)
    fl = zr + 1.16
    for x, y, s in ((SIDING, WAGON_OPEN, -1), (0, WAGONS[1], 1)):
        solid(x - 1.27, x + 1.27, y - 3.6, y + 3.6, fl - 0.35, fl)
        solid(x - 1.0, x + 1.0, y - 3.0, y + 3.0, 0, fl - 0.35)
        solid(x - 1.4, x + 1.4, y - 3.68, y + 3.68, fl + 2.25, fl + 2.5)
        for f in (-1, 1):
            solid(x - 1.3, x + 1.3, y + f * 3.52, y + f * 3.64, fl, fl + 2.25)
        solid(*sorted((x - s * 1.2, x - s * 1.36)), y - 3.6, y + 3.6, fl, fl + 2.25)
        solid(*sorted((x + s * 1.2, x + s * 1.32)), y - 3.6, y - 0.86, fl, fl + 2.25)
        solid(*sorted((x + s * 1.2, x + s * 1.42)), y + 0.86, y + 3.6, fl, fl + 2.25)
    for name, px, py, pz, a, tx, _, s in PLACED:
        if name in BLOCKING:
            r, h = BLOCKING[name]
            if tx:
                cx = px + (h * s / 2) * math.sin(a)
                cy = py - (h * s / 2) * math.cos(a)
                solid(cx - r * s, cx + r * s, cy - h * s / 2, cy + h * s / 2, pz, pz + 2 * r * s, a)
            else:
                deep = {"wooden_crate_01": 0.20, "wooden_crate_02": 0.58, "drawer_cabinet": 0.22, "wooden_bookshelf_worn": 0.28, "utility_box_01": 0.22, "WoodenTable_01": 0.33}.get(name, r)
                wide = {"wooden_crate_02": 0.27, "WoodenTable_01": 0.9}.get(name, r)
                solid(px - wide * s, px + wide * s, py - deep * s, py + deep * s, pz, pz + h * s, a)


LOCO_Y, WAGONS, WAGON_OPEN = -11.4, (-20.8, -29.0), -17.2
TABLE = (10.95, 8.38)             # la mesa del depósito


def secured():
    """Lo que pone el servidor (`parts_secure.py`), de los ejes de acá a los del juego."""
    add = lambda piece, level, p, yaw=0.0, seconds=0.0: FIXTURES.append((piece, level, *p, (yaw + math.pi) % (2 * math.pi) - math.pi, seconds))
    door_fixtures(lambda piece, level, p, yaw, seconds: add(piece, level, (A_MID + p[0], A_FLOOR + p[1], -AY + p[2]), yaw, seconds), GREEN, 0.04, 0.14, SWITCH_SEC)
    add(SCRAP, 1, (8.0, A_FLOOR, -YN - 0.46))
    add(SCRAP, 1, (9.12, A_FLOOR, -YN - 0.46))
    add(MILITARY, 1, (10.28, A_FLOOR, -YN - 0.46))
    add(PICKUP, BLUE, (TABLE[0] - 0.1, A_FLOOR + 0.8, -TABLE[1] + 0.02), 0.4)
    add(SWITCH, GREEN, (SIDING + 1.16 - 0.08, RAIL_TOP + 1.16 + 1.0, -WAGON_OPEN), math.pi / 2, SWITCH_SEC)
    ROOMS.append(((AX0 + AX1) / 2, A_FLOOR + 1.6, -(YN + AY - 0.1) / 2, (AX1 - AX0) / 2, 1.6, (AY - YN - 0.1) / 2, 0.0, 0.0))


def check_walk():
    """Un jugador de 0,35 m de radio y 1,8 de alto: camino de la calle al andén, a la sala, a la boletería, al fondo y al vagón."""
    all_boxes = BOXES + OPEN_BOXES
    def blocked(x, y, z):
        for cx, cz, cy, hx, hz, hy, a in all_boxes:
            dx, dy = x - cx, y + cy
            c, s = math.cos(-a), math.sin(-a)
            lx, ly = dx * c - dy * s, dx * s + dy * c
            if abs(lx) < hx + 0.33 and abs(ly) < hy + 0.33 and cz - hz < z + 1.8 and cz + hz > z + 0.32:
                return True
        return False
    def ground(x, y, z):
        best = 0.0
        for cx, cz, cy, hx, hz, hy, a in all_boxes:
            dx, dy = x - cx, y + cy
            c, s = math.cos(-a), math.sin(-a)
            if abs(dx * c - dy * s) < hx + 0.1 and abs(dx * s + dy * c) < hy + 0.1 and cz + hz <= z + 0.32:
                best = max(best, cz + hz)
        return best
    routes = {
        "rampa, andén y sala": [(2.7, 14), (2.7, 8), (3.9, 6), (3.9, 0.45), (6.4, 0.45), (8.6, 0.9)],
        "escalones": [(4.6, 11.5), (4.6, 7.5)],
        "boletería y puerta del fondo": [(8.6, 0.9), (10.15, -1.3), (10.15, -4.22), (13.2, -4.22)],
        "depósito": [(8.75, 11.5), (8.75, 7.4)],
        "andén al contrafrente y vagón": [(3.9, 0.45), (3.6, -3), (3.4, -9.5), (3.4, -12.0), (1.95, -12.6), (1.95, -17.15), (5.2, -17.15), (5.4, -18.5)],
    }
    z_end = {}
    for name, pts in routes.items():
        z = FLOOR if name.startswith(("boletería", "andén")) else 0.0
        for (xa, ya), (xc, yc) in zip(pts, pts[1:]):
            n = max(1, int(math.hypot(xc - xa, yc - ya) / 0.08))
            for k in range(n + 1):
                x, y = xa + (xc - xa) * k / n, ya + (yc - ya) * k / n
                z = ground(x, y, z)
                if blocked(x, y, z):
                    hit = [tuple(round(v, 2) for v in q) for q in all_boxes if abs(x - q[0]) < q[3] + 0.33 and abs(y + q[2]) < q[5] + 0.33 and q[1] + q[4] > z + 0.32 and q[1] - q[4] < z + 1.8]
                    raise SystemExit(f"No se pasa: {name} en ({x:.2f}, {y:.2f}, {z:.2f}) por {hit[:3]}")
        z_end[name] = round(z, 2)
    # cada pared tapa: rayos de afuera hacia adentro que no crucen por una abertura
    holes = 0
    for (o, u, w), openings, z0 in ((WALL_F, H_FRONT, FLOOR), (WALL_B, H_BACK, FLOOR), (WALL_N, [], 0.2), (WALL_S, H_SOUTH, 0.2), (WALL_A, [A_DOOR], 0.2)):
        for i in range(1, 40):
            for z in (z0 + 0.3, z0 + 1.0, z0 + 1.7, z0 + 2.2):
                a = w * i / 40
                if any(h[0] - 0.02 < a < h[2] + 0.02 and h[1] - 0.02 < z < h[3] + 0.02 for h in openings):
                    continue
                p = Vector(o) + Vector(u) * a - Vector(u).cross(Vector((0, 0, 1))) * 0.04
                if not any(abs(p.x - q[0]) <= q[3] and abs(p.y + q[2]) <= q[5] and abs(z - q[1]) <= q[4] for q in BOXES):
                    holes += 1
    assert holes == 0, f"{holes} puntos de pared sin caja"
    print("CHOQUE bien:", len(BOXES), "cajas;", z_end)


# ---------- armado ----------
def rolling(b, x, y, fn, lean=0.0):
    b.M = Matrix.Translation((x, y, 0)) @ Matrix.Translation((0, 0, RAIL_TOP)) @ Matrix.Rotation(lean, 4, "Y") @ Matrix.Translation((0, 0, -RAIL_TOP))
    fn(b)


def chunks(lod):
    def make(index, seed, *parts):
        b = Builder(lod, f"c{index:02d}_LOD{lod}", seed)
        for part in parts:
            b.rng = random.Random(seed * 31 + len(b.v) * 0)
            part(b)
        return b
    return [
        make(0, 3, shell),
        make(1, 5, roof),
        make(2, 7, gallery, furniture),
        make(3, 9, annex, yard),
        make(4, 11, inside),
        make(5, 13, platform),
        make(6, 15, lambda b: tracks(b, 0), lambda b: ballast(b, 0)),
        make(7, 17, lambda b: tracks(b, 1), lambda b: ballast(b, 1)),
        make(8, 19, lambda b: rolling(b, 0, LOCO_Y, locomotive, 0.006)),
        make(9, 23, lambda b: rolling(b, 0, WAGONS[0], lambda q: wagon(q, 7.2, 0, {(1, 1, 6)}, door_open=0.12), -0.008)),
        make(10, 27, lambda b: rolling(b, 0, WAGONS[1], lambda q: wagon(q, 7.2, 1, {(-1, 0, 4), (-1, 3, 8), (1, 4, 7)}, (0.92, 0.46, 0.36)), 0.01)),
        make(11, 29, lambda b: rolling(b, SIDING, WAGON_OPEN, lambda q: wagon(q, 7.2, -1, {(1, 0, 5), (1, 3, 2)}, (0.95, 0.56, 0.42)), 0.012)),
        make(12, 33, plants),
    ]


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


METAL = {"corrugated_rust", "corrugated_grey", "metal_rust", "metal_painted"}


def weather(obj):
    """COLOR_0 = tinte × oclusión, con suciedad y verdín abajo y óxido corrido en la chapa."""
    mesh = obj.data
    ao = [0.0] * (len(mesh.vertices) * 4)
    mesh.attributes["AO"].data.foreach_get("color", ao)
    tint = [0.0] * (len(mesh.vertices) * 4)
    mesh.attributes["Col"].data.foreach_get("color", tint)
    mat_of = [""] * len(mesh.vertices)
    names = [m.name for m in mesh.materials]
    for p in mesh.polygons:
        for i in p.vertices:
            mat_of[i] = names[p.material_index]
    out = []
    for i, v in enumerate(mesh.vertices):
        p, m = v.co, mat_of[i]
        r, g, b = tint[i * 4:i * 4 + 3]
        occ = 0.34 + 0.66 * min(1.0, ao[i * 4] * 1.12) ** 0.9
        if m == "lamp_glow":
            out += [r, g, b, 1.0]
            continue
        big = noise.noise(p * 0.7)
        k = 1.0 + 0.16 * big
        if m == "corrugated_grey":
            streak = noise.noise((p.x * 5.2, p.y * 5.2, p.z * 0.55)) * 0.75 + big * 0.55 + 0.12
            rust = smooth(0.2, 0.6, streak) * 0.5
            r, g, b = r * (1 + 0.35 * rust), g * (1 - 0.38 * rust), b * (1 - 0.62 * rust)
        elif m == "planks_weathered":
            r, g, b = r * 1.08, g * 0.98, b * 0.86
        elif m == "gravel_ballast":
            r, g, b = r * 0.74, g * 0.72, b * 0.66
        elif m in METAL:
            if m == "corrugated_rust":
                r, g, b = r * 1.18, g * 0.86, b * 0.74
            if m == "metal_rust":
                r, g, b = r * 1.22, g * 1.3, b * 1.38
            s = noise.noise((p.x * 4.0, p.y * 4.0, p.z * 0.6))
            r, g, b = r * (1 + 0.08 * s), g * (1 - 0.14 * s), b * (1 - 0.24 * s)
        base = FLOOR if (EDGE < p.x < XB and PY0 < p.y < PY1 and p.z > FLOOR - 0.03) else 0.0
        dirt = (1 - smooth(0.0, 0.75, p.z - base + 0.25 * noise.noise(p * 2.3))) * 0.62 if m != LEAF else 0
        if m in ("gravel_ballast", "wood_sleeper"):
            dirt *= 0.3
        r, g, b = r * (1 - 0.42 * dirt), g * (1 - 0.38 * dirt), b * (1 - 0.55 * dirt)
        out += [r * occ * k, g * occ * k, b * occ * k, 1.0]
    mesh.attributes["Col"].data.foreach_set("color", [min(1.6, max(0.0, c)) for c in out])
    mesh.attributes.remove(mesh.attributes["AO"])
    mesh.attributes.active_color = mesh.attributes["Col"]
    mesh.attributes.render_color_index = mesh.attributes.active_color_index


def bake(objs, samples):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.render.bake.target = "VERTEX_COLORS"
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 1.5
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        a = o.data.attributes.new("AO", "FLOAT_COLOR", "POINT")
        o.data.attributes.active_color = a
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def write_blood():
    f = lambda v: f"{v:.3f}".rstrip("0").rstrip(".") + ("" if "." in f"{v:.3f}".rstrip("0").rstrip(".") else ".0")
    row = lambda q: "    [" + ", ".join(f(0.0 if abs(v) < 0.0005 else v) for v in q) + "],"
    lines = [
        "/// Estación de tren: lo que choca, lo que alumbra y dónde aparecen cajas. Metros, origen en el centro del sitio, frente en −Z.",
        "/// Lo escribe `tools/assets/blender/sites/rail_station.py` junto con `models/sites/rail_station.glb`: no se edita a mano.",
        "namespace amon.sites", "",
        "/// Centro x, y, z; medio ancho, medio alto, medio fondo; giro sobre Y en radianes (antihorario visto de arriba).",
        f"pub const RAIL_STATION_BOXES: [[f64; 7]; {len(BOXES)}] = [", *map(row, BOXES), "]", "",
        "/// Igual que BOXES, pero frena el cuerpo y deja pasar balas, visión, explosiones y luz (`see_through`).",
        f"pub const RAIL_STATION_OPEN_BOXES: [[f64; 7]; {len(OPEN_BOXES)}] = [", *map(row, OPEN_BOXES), "]", "",
        "/// Lugar x, y, z; alcance en metros; color 0xRRGGBB.",
        f"pub const RAIL_STATION_LAMPS: [[f64; 5]; {len(LAMPS)}] = [", *map(row, LAMPS), "]", "",
        "/// Lugar x, y, z del piso, giro y calidad de cada caja de botín: 0 chatarra, 1 buena, 2 militar.",
        f"pub const RAIL_STATION_SPOTS: [[f64; 5]; {len(SPOTS)}] = [", *map(row, SPOTS), "]", "",
        "/// " + FIXTURES_ARE,
        f"pub const RAIL_STATION_FIXTURES: [[f64; 7]; {len(FIXTURES)}] = [", *map(row, FIXTURES), "]", "",
        "/// " + ROOMS_ARE,
        f"pub const RAIL_STATION_ROOMS: [[f64; 8]; {len(ROOMS)}] = [", *map(row, ROOMS), "]", "",
    ]
    os.makedirs(os.path.dirname(BLOOD), exist_ok=True)
    with open(BLOOD, "w", encoding="utf-8", newline="\n") as out:
        out.write("\n".join(lines))


def main():
    global BOXES, OPEN_BOXES
    bpy.ops.wm.read_factory_settings(use_empty=True)
    built = [[b.object() for b in chunks(0)]]
    BOXES = list(dict.fromkeys(BOXES))
    OPEN_BOXES = list(dict.fromkeys(OPEN_BOXES))
    solids = list(BOXES)
    open_solids = list(OPEN_BOXES)
    built.append([b.object() for b in chunks(1)])
    BOXES[:] = solids
    OPEN_BOXES[:] = open_solids
    colliders()
    LAMPS.extend([(LX, LZ + 0.12, -LY, 11.0, float(0xFFB060)), (XR, LZ + 0.12, -1.2, 6.0, float(0xFFA850))])
    # Las de la estación misma son de chatarra; las buenas y las militares están en la playa (`parts_rail_yard.py`).
    SPOTS.extend([(x, z, -y, a, grade) for x, y, z, a, grade in (
        (10.55, 5.4, FLOOR, 0.0, 0), (6.1, -4.9, FLOOR, 1.57, 0), (-0.55, WAGONS[1] - 2.2, RAIL_TOP + 1.16, 1.57, 0))])
    yard = parts_rail_yard.build()
    BOXES.extend(tuple(b) for b in yard.boxes)
    OPEN_BOXES.extend(tuple(b) for b in yard.open_boxes)
    LAMPS.extend(tuple(float(v) for v in lamp) for lamp in yard.lamps)
    SPOTS.extend(tuple(p) for p in yard.spots)
    secured()
    check_walk()
    write_blood()
    if "--solo-choque" in sys.argv:
        return
    props = load_props()
    for lod in (0, 1):
        extra = place_props(props, lod, True)
        rest = place_props(props, lod, False)
        for host, more in ((built[lod][2], extra), (built[lod][4], rest)):
            bpy.ops.object.select_all(action="DESELECT")
            for o in [host, *more]:
                o.select_set(True)
            bpy.context.view_layer.objects.active = host
            bpy.ops.object.join()
            host.data.validate(clean_customdata=False)
    ground = bpy.data.meshes.new("ground")
    ground.from_pydata([(-60, -60, -0.01), (60, -60, -0.01), (60, 60, -0.01), (-60, 60, -0.01)], [], [(0, 1, 2, 3)])
    floor = bpy.data.objects.new("ground", ground)
    bpy.context.scene.collection.objects.link(floor)
    for lod, objs in enumerate(built):
        for o in built[1 - lod]:
            o.hide_render = True
        for o in objs:
            o.hide_render = False
        bake(objs, 20 if lod == 0 else 12)
        for o in objs:
            weather(o)
            print("TRIS", o.name, tris(o), [m.name for m in o.data.materials])
        print("TRIS total LOD", lod, sum(tris(o) for o in objs))
    bpy.data.objects.remove(floor)
    # hoja y pasto: un mapa chico propio, sin recorte (la forma la da la geometría)
    img = bpy.data.images.new("leaf", 64, 64)
    px = []
    for y in range(64):
        for x in range(64):
            v = 0.62 + 0.2 * noise.noise((x * 0.35, y * 0.06, 0)) + 0.08 * noise.noise((x * 0.9, y * 0.9, 3))
            px += [v, v, v * 0.92, 1]
    img.pixels = px
    img.filepath_raw = os.path.join(OUT, LEAF + ".color.png")
    img.file_format = "PNG"
    img.save()
    # La playa trae su propia sombra por vértice; va después de hornear para no mezclar las dos.
    yard.bake(rays=20, far=7.0, dark=0.5)
    yard.objects()
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "rail_station.glb"), export_format="GLB", export_image_format="NONE", export_yup=True,
                              export_apply=True, export_vertex_color="ACTIVE", export_animations=False, export_tangents=False, export_normals=True, export_materials="EXPORT")
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "rail_station.blend"), compress=True)


main()
