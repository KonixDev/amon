"""Salas cerradas: el marco de acero de la puerta, lo que cuelga de la pared, mesas y el polvorin de la cantera.

Los lectores, puertas, tableros, interruptores, cajas y tarjetas no son parte del edificio: los pone el servidor, y aca solo
se anota donde van. Las medidas de cada pieza estan en `blood/game/pieces.blood`.
"""
import math

from mathutils import Vector, noise

from common_site import BOTH, FAR, NEAR, UV
from parts_rock import fbm, surf

# PieceKind
SCRAP, MILITARY, ELITE, READER, DOOR, FUSE_BOX, SWITCH, EXIT, PICKUP, BEACON = 65, 66, 67, 68, 69, 70, 71, 72, 73, 74
GREEN, BLUE, RED, LOOSE_FUSE = 1, 2, 3, 4
FUSE_SEC, DOOR_SEC = 200.0, 15.0
WIDE, HIGH = 1.2, 2.2
STEEL, STEEL_DARK = (0.46, 0.49, 0.50), (0.30, 0.32, 0.33)
PAINT = {GREEN: (0.16, 0.50, 0.22), BLUE: (0.13, 0.32, 0.66), RED: (0.68, 0.13, 0.10)}


def door_fixtures(add, level, front, back, reader_sec, reader_x=0.95, exit_x=0.95):
    """Puerta, luz, lector y boton de una pared: `add(pieza, color, (x, y, z), giro, segundos)` recibe metros desde el medio del
    vano, con el piso en y = 0 y afuera hacia -z. `front` y `back` son lo que sobresale la pared para cada lado."""
    # La hoja cierra al ras de adentro: abierta no roza la jamba.
    add(DOOR, level, (-WIDE / 2, 0, back - 0.05), 0.0, DOOR_SEC)
    add(BEACON, level, (0, HIGH + 0.16, -front - 0.10), 0.0, 0.0)
    add(READER, level, (reader_x, 1.05, -front - 0.05), 0.0, reader_sec)
    add(EXIT, level, (exit_x, 1.05, back + 0.04), math.pi, 0.0)


def frame_parts(level, front, back, wide=0.14):
    """Cajas del marco (centro, tamano, material, tono), en los mismos metros. El vano queda libre: 1,2 x 2,2."""
    deep, mid = front + back + 0.05, (back - front) / 2
    side = WIDE / 2 + wide / 2
    out = [((0, HIGH + 0.07, mid), (WIDE + wide * 2, 0.14, deep), "metal_painted", STEEL)]
    for e in (-1, 1):
        out.append(((e * side, HIGH / 2, mid), (wide, HIGH, deep), "metal_painted", STEEL))
        # Franja del color de la tarjeta: se reconoce de lejos aunque la luz este apagada.
        out.append(((e * side, 1.35, -front - 0.03), (wide * 0.62, 1.3, 0.012), "metal_painted", PAINT[level]))
        for y in (0.12, 0.78, 1.9):
            out.append(((e * side, y, -front - 0.035), (wide * 0.7, 0.05, 0.02), "metal_rust", (0.6, 0.56, 0.52)))
    out.append(((0, HIGH + 0.07, -front - 0.03), (WIDE * 0.92, 0.075, 0.012), "metal_painted", PAINT[level]))
    out.append(((0, 0.01, mid), (WIDE, 0.022, deep), "metal_rust", (0.62, 0.58, 0.54)))
    return out


def doorway(s, level, front, back, reader_sec, reader_x=0.95, exit_x=0.95, wide=0.14):
    """Marco y piezas de una puerta de seguridad. El origen del marco local es el medio del vano, al ras del piso; afuera es -z."""
    for c, size, mat, tint in frame_parts(level, front, back, wide):
        s.box(c, size, mat, tint, BOTH if max(size) > 1.0 else NEAR, step=0.5)
    door_fixtures(s.fixture, level, front, back, reader_sec, reader_x, exit_x)


def plate(s, x, y, z, w, h, yaw=0.0, tint=STEEL_DARK, solid=False):
    """Chapa abulonada donde se cuelga un tablero: su cara de adelante (-z) queda en `z`."""
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0.02), (w, h, 0.04), "metal_painted", tint, BOTH, step=0.3)
    for sx in (-1, 1):
        for sy in (0.06, h - 0.06):
            s.tube((sx * (w / 2 - 0.05), sy, 0.0), (sx * (w / 2 - 0.05), sy, -0.014), 0.014, sides=6, mat="metal_rust", lods=NEAR)
    if solid:
        s.solid((0, h / 2, 0.03), (w, h, 0.06))
    s.pop()


def conduit(s, points, r=0.016):
    """Caño de electricidad con grampas."""
    points = [Vector(p) for p in points]
    for a, b in zip(points, points[1:]):
        s.tube(a, b, r, sides=7, mat="metal_rust", tint=(0.7, 0.68, 0.64), caps=False, lods=NEAR)
        n = max(1, round((b - a).length / 1.1))
        for i in range(n):
            p = a.lerp(b, (i + 0.5) / n)
            d = (b - a).normalized() * 0.018
            s.tube(p - d, p + d, r * 1.6, sides=7, mat="metal_rust", lods=NEAR)


def table(s, x, y, z, w=1.0, d=0.6, h=0.8, yaw=0.0):
    """Mesa de chapa. Devuelve el alto de la tapa, donde apoya lo suelto."""
    s.push(x, y, z, yaw)
    s.box((0, h - 0.02, 0), (w, 0.04, d), "metal_painted", STEEL, BOTH, step=0.3)
    s.box((0, h - 0.07, 0), (w - 0.06, 0.06, d - 0.06), "metal_painted", STEEL_DARK, NEAR)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * (w / 2 - 0.04), h / 2 - 0.04, sz * (d / 2 - 0.04)), (0.04, h - 0.08, 0.04), "metal_rust", lods=NEAR)
    s.box((0, 0.2, 0), (w - 0.08, 0.025, d - 0.08), "metal_rust", lods=NEAR)
    s.solid((0, h / 2, 0), (w, h, d))
    s.pop()
    return y + h


def planter_box(s, x, y, z, size, yaw=0.0, solid=True):
    """Cajon de tablas cerrado."""
    w, h, d = size
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0), (w - 0.03, h - 0.02, d - 0.03), "planks_weathered", s.tint(0.08, 0.6), BOTH)
    n = max(2, round(h / 0.14))
    for i in range(n):
        yy = (i + 0.5) * h / n
        for e in (-1, 1):
            s.box((0, yy, e * d / 2), (w, h / n - 0.012, 0.022), "planks_weathered", s.tint(0.14, 0.82), NEAR)
            s.box((e * w / 2, yy, 0), (0.022, h / n - 0.012, d), "planks_weathered", s.tint(0.14, 0.82), NEAR)
    for ex in (-1, 1):
        for e in (-1, 1):
            s.box((ex * (w / 2 - 0.06), h / 2, e * (d / 2 + 0.018)), (0.09, h, 0.02), "timber_dark", lods=NEAR)
    if solid:
        s.solid((0, h / 2, 0), size)
    s.pop()


def magazine(s):
    """Polvorin de hormigon tapado de grava por tres lados. Origen en el medio de la sala, al nivel del patio; el frente mira a -z."""
    W, D, T, F, H = 3.0, 2.5, 0.3, 0.16, 2.6
    top = F + H
    front = -D - T / 2
    grey = lambda k=0.9: s.tint(0.05, k)
    s.box((0, F / 2 - 0.2, 0), (2 * W + 2 * T, F + 0.4, 2 * D + 2 * T), "concrete_worn", (0.66, 0.66, 0.64), BOTH, step=0.7, skip=("-y",))
    s.solid((0, F / 2 - 0.2, 0), (2 * W + 2 * T, F + 0.4, 2 * D + 2 * T))
    s.box((0, -0.12, front - 1.15), (3.2, 0.36, 2.0), "concrete_worn", (0.78, 0.78, 0.75), BOTH, step=0.6, skip=("-y",))
    s.solid((0, -0.12, front - 1.15), (3.2, 0.36, 2.0))
    # Paredes de paños con junta, como salen del encofrado.
    def wall(x0, x1, y0, y1, z, along="x"):
        n = max(1, round((x1 - x0) / 1.5))
        for i in range(n):
            a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
            for q0, q1 in ((y0, (y0 + y1) / 2), ((y0 + y1) / 2, y1)) if y1 - y0 > 1.5 else ((y0, y1),):
                c, size = ((a + b) / 2, (q0 + q1) / 2, z), (b - a - 0.012, q1 - q0 - 0.012, T + s.rng.uniform(-0.012, 0.012))
                if along == "z":
                    c, size = (z, c[1], c[0]), (size[2], size[1], size[0])
                s.box(c, size, "concrete_worn", grey(), NEAR, step=0.45)
        c, size = ((x0 + x1) / 2, (y0 + y1) / 2, z), (x1 - x0, y1 - y0, T - 0.04)
        if along == "z":
            c, size = (z, c[1], c[0]), (size[2], size[1], size[0])
        s.box(c, size, "concrete_worn", (0.42, 0.42, 0.40), NEAR, step=4.0)
        s.box(c, size, "concrete_worn", (0.86, 0.86, 0.84), FAR)
        s.solid(c, [v if v > 0.5 else T for v in size])
    half = WIDE / 2
    wall(-W - T, -half, 0.0, top, front)
    wall(half, W + T, 0.0, top, front)
    wall(-half, half, F + HIGH, top, front)
    wall(-W - T, W + T, 0.0, top, D + T / 2)
    wall(-D - 0.1, D + 0.1, 0.0, top, -W - T / 2, "z")
    wall(-D - 0.1, D + 0.1, 0.0, top, W + T / 2, "z")
    # Zocalo y encuentro con la losa: tapan la junta, por donde se colaba el sol.
    for y, h in ((F + 0.05, 0.12), (top - 0.05, 0.12)):
        for c, size in (((0, y, D - 0.03), (2 * W, h, 0.08)), ((-W + 0.03, y, 0), (0.08, h, 2 * D)), ((W - 0.03, y, 0), (0.08, h, 2 * D))):
            s.box(c, size, "concrete_worn", (0.62, 0.62, 0.6), NEAR, step=0.8)
    for e in (-1, 1):
        s.box((e * (W - 0.03), top / 2, D - 0.03), (0.09, top, 0.09), "concrete_worn", (0.6, 0.6, 0.58), NEAR)
        s.box((e * (W - 0.03), top / 2, -D + 0.03), (0.09, top, 0.09), "concrete_worn", (0.6, 0.6, 0.58), NEAR)
    # Losa con goteron, y grava encima que baja por los costados.
    s.box((0, top + 0.19, -0.12), (2 * W + 1.1, 0.38, 2 * D + 1.25), "concrete_mossy", (0.9, 0.9, 0.88), BOTH, step=0.6)
    s.solid((0, top + 0.19, -0.12), (2 * W + 1.1, 0.38, 2 * D + 1.25))
    s.box((0, top - 0.02, front - 0.28), (2 * W + 0.9, 0.06, 0.06), "concrete_worn", (0.6, 0.6, 0.58), NEAR)
    for e in (-1, 1):
        # Muros de ala: aguantan la grava a los lados de la entrada.
        for k, (h, wide) in enumerate(((2.25, 0.95), (1.55, 0.95), (0.85, 0.95))):
            x = e * (W + T + wide * (k + 0.5))
            s.box((x, h / 2 - 0.1, front), (wide - 0.012, h + 0.2, T), "concrete_worn", grey(0.88), BOTH, step=0.5)
            s.box((x, h + 0.05, front), (wide, 0.10, T + 0.12), "concrete_mossy", grey(0.9), BOTH)
            s.solid((x, h / 2, front), (wide, h + 0.2, T))
    # Talud: rodea los lados y el fondo.
    ring = [(-W - T, front), (-W - T, D + T), (W + T, D + T), (W + T, front)]
    path = []
    for (ax, az), (bx, bz) in zip(ring, ring[1:]):
        n = max(2, round(math.hypot(bx - ax, bz - az) / 0.8))
        path += [(ax + (bx - ax) * i / n, az + (bz - az) * i / n, ((az - bz) / math.hypot(bx - ax, bz - az), (bx - ax) / math.hypot(bx - ax, bz - az))) for i in range(n + 1)]
    path = [(x, z, (nx, nz)) for x, z, (nx, nz) in path]

    def bank(u, v):
        x, z, (nx, nz) = path[int(u)]
        y = 2.35 * (1 - v) ** 1.12 - 0.06 + 0.16 * fbm((x * 0.7 + nx * v * 2, v * 3, z * 0.7 + nz * v * 2), 3) * (1 if v < 0.99 else 0)
        out = 2.85 * v * (1 + 0.12 * noise.noise((x * 0.5, z * 0.5, 4)))
        return (x + nx * out, y if v < 0.99 else -0.15, z + nz * out)
    tone = lambda u, v, p: [c * (0.78 + 0.32 * fbm((p.x * 0.5, p.y, p.z * 0.5), 3)) for c in (0.90, 0.88, 0.82)]
    us = list(range(len(path)))
    for lods, vs, pick in ((NEAR, [i / 8 for i in range(9)], us), (FAR, [0, 0.5, 1], us[::3] + [us[-1]])):
        surf(s, bank, pick, vs, "gravel_ballast", tone, lods, lambda u, v, p: (p.x * UV, p.z * UV + p.y * 0.3), flip=True)
    for k in range(5):
        out, h = 2.85 * (k + 1) / 5, 2.25 * (1 - (k + 0.5) / 5)
        for e in (-1, 1):
            s.solid((e * (W + T + out / 2), h / 2 - 0.05, (front + D + T) / 2 + 0.1), (out, h, D + T - front))
        s.solid((0, h / 2 - 0.05, D + T + out / 2), (2 * (W + T) + out * 1.5, h, out))
    # Respiraderos.
    for x in (-1.7, 1.7):
        s.tube((x, top + 0.3, 0.9), (x, top + 0.85, 0.9), 0.09, sides=12, mat="metal_rust")
        s.tube((x, top + 0.9, 0.9), (x, top + 1.0, 0.9), 0.17, 0.03, sides=12, mat="metal_rust")
        s.tube((x, top - 0.05, 0.9), (x, top + 0.02, 0.9), 0.11, sides=12, mat="metal_rust", lods=NEAR)
    s.push(0, F, front)
    doorway(s, GREEN, T / 2, T / 2, FUSE_SEC)
    s.pop()
    s.lantern(0.0, F + 2.05, 0.2, reach=9.0)
    s.lantern(2.3, F + 2.0, front - 0.62, arm=(0.0, 0.42), reach=12.0)
    # Adentro: dos cajas comunes, una militar y la mesa con la tarjeta azul.
    s.fixture(SCRAP, 1, (-2.35, F, 2.08), 0.0)
    s.fixture(SCRAP, 1, (2.35, F, 2.08), 0.0)
    s.fixture(MILITARY, 1, (0.0, F, 2.12), 0.0)
    high = table(s, 2.6, F, -0.7, 1.1, 0.62, 0.8, math.pi / 2)
    s.fixture(PICKUP, BLUE, (2.55, high, -0.6), 1.2)
    for i, (x, z, size, a) in enumerate(((-2.55, -1.75, (0.8, 0.5, 0.7), 0.06), (-2.6, -0.95, (0.75, 0.45, 0.6), -0.05))):
        planter_box(s, x, F, z, size, a)
    planter_box(s, -2.57, F + 0.5, -1.72, (0.62, 0.4, 0.5), 0.2)
    for z in (0.35, 1.2):
        s.box((-2.8, F + 1.5, z), (0.36, 0.03, 0.8), "metal_rust", lods=NEAR)
        s.tube((-2.8, F + 1.515, z - 0.2), (-2.8, F + 1.72, z - 0.2), 0.08, sides=12, mat="metal_painted", tint=s.tint(0.3, 0.6), lods=NEAR)
    s.room((0, F + H / 2, 0), (2 * W, H, 2 * D))
