"""Lo que se sumó al frigorífico para recorrerlo por dentro, por arriba y por atrás. Se arma en el marco girado de `meat_plant.py`.

El recorrido: del entrepiso sale una pasarela sobre la nave de faena (con un tramo caído) que llega a las dos cintas y a la escalera
del nido, colgado de las cabriadas; del nido se sale al techo por la claraboya rota, del techo a la viga de la grúa por unos
tablones, y al suelo por la escalera de incendio. La cinta de la derecha da al techo de la sala de máquinas, donde un tanque tiene
escalera caracol. La sala de máquinas se comunica por un túnel con la de calderas, al pie de la chimenea grande.
"""
import math

from mathutils import Vector

from common_site import BOTH, FAR, NEAR, UV
from parts_climb import CANVAS, CREAM, DARK, IRON, MAROON, NAVY, PAINT, UP, WOOD, crate, deck, railing, slope_roof, stairs, truck

BRICK, WORN, MOSSY = "brick_red", "concrete_worn", "concrete_mossy"
LAND = (-8.0, -6.5)           # llegada de la escalera al techo de la sala de máquinas (z)
WALK = 4.72                   # pasarela baja
NEST = 9.42                   # piso del nido, sobre las cabriadas


def carcass(s, x, z, top, k=1.0, solid=True):
    """Media res envuelta en lienzo, colgada de un gancho."""
    a = s.rng.uniform(0, 3.1)
    s.push(x, top, z, a, 0.0, s.rng.uniform(-0.03, 0.03))
    t = s.tint(0.08, 0.8)
    s.tube((0, 0, 0), (0, -0.35, 0), 0.014, sides=5, mat=IRON, lods=NEAR)
    rings = [(0.3, 0.05, 0.05), (0.55, 0.12, 0.1), (1.0, 0.24, 0.17), (1.5, 0.27, 0.2), (1.9, 0.2, 0.15), (2.1, 0.07, 0.06)]
    n = 9
    at = lambda r, i: Vector((math.cos(2 * math.pi * i / n) * r[1] * k, -r[0] * k, math.sin(2 * math.pi * i / n) * r[2] * k))
    for lod, use in ((0, rings), (1, (rings[0], rings[3], rings[5]))):
        for p, q in zip(use, use[1:]):
            for i in range(n):
                d0, d1 = (Vector((math.cos(2 * math.pi * j / n), 0.15, math.sin(2 * math.pi * j / n))) for j in (i, i + 1))
                s.poly([at(p, i), at(p, i + 1), at(q, i + 1), at(q, i)], d0 + d1, [(i / n * 1.6, p[0] * 1.2), ((i + 1) / n * 1.6, p[0] * 1.2), ((i + 1) / n * 1.6, q[0] * 1.2), (i / n * 1.6, q[0] * 1.2)], CANVAS, t, (lod,), [d0, d1, d1, d0])
    for r in (0.6, 1.2, 1.75):
        s.tube((0, -r * k - 0.012, 0), (0, -r * k + 0.012, 0), (0.15 if r < 1 else 0.27 if r < 1.5 else 0.25) * k, sides=9, mat=DARK, tint=(0.5, 0.42, 0.34), caps=False, lods=NEAR)
    if solid:
        s.solid((0, -1.2 * k, 0), (0.44 * k, 1.8 * k, 0.34 * k))
    s.pop()


def hangers(s, points, y0, y1):
    for x, z in points:
        s.beam((x, y0 - 0.1, z), (x, y1, z), 0.05, 0.05, IRON)


def catwalks(s, g):
    """Pasarelas sobre la nave: del entrepiso a las dos cintas y al nido."""
    s.chunk("c18")
    x0, x1 = -2.8, -1.4
    gap = (-8.4, -6.7)
    metal = dict(mat=IRON, board=0.45, tint=0.72)
    deck(s, x0, x1, -11.0, gap[0], WALK, along="x", **metal)
    deck(s, x0, x1, gap[1], -0.6, WALK, along="x", **metal)
    deck(s, x1, 1.0, -5.6, -2.6, WALK, along="x", **metal)
    for e in (-0.1, 0.25):  # lo que cuelga del tramo caído
        s.beam((x0 + 0.1, WALK - 0.1, gap[0] + e), (x0 + 0.5, WALK - 1.5, gap[0] + 0.6 + e), 0.09, 0.12, IRON)
    s.push(-2.1, 0.75, gap[0] + 1.3, 0.3, 0.55)
    s.box((0, 0, 0), (1.3, 0.05, 1.6), IRON, None, BOTH)
    s.pop()
    s.solid((-2.1, 0.7, gap[0] + 1.3), (1.3, 1.1, 1.3))
    railing(s, [(x1, WALK, -10.95), (x1, WALK, gap[0])])
    railing(s, [(x1, WALK, gap[1]), (x1, WALK, -5.6), (1.0, WALK, -5.6), (1.0, WALK, -2.6), (x1, WALK, -2.6), (x1, WALK, -0.6)])
    # sube a la altura de las cintas
    hi, far = 6.25, 6.62
    stairs(s, -2.1, WALK, -0.6, hi - WALK, 0.0, 1.2, rails=(False, True))
    deck(s, x0, -1.2, 0.6, 5.7, hi, along="x", **metal)
    deck(s, -1.2, 7.0, 4.5, 5.7, hi, along="z", **metal)
    deck(s, 7.0, 8.8, 0.9, 5.7, far, along="x", **metal)
    railing(s, [(-1.42, hi, 0.6), (-1.2, hi, 0.62), (-1.2, hi, 4.5), (7.0, hi, 4.5)])
    railing(s, [(7.0, far, 4.5), (7.0, far, 0.9), (8.8, far, 0.9)])
    hangers(s, ((-1.2, 3.4), (7.0, 3.4)), hi, 9.3)
    for x, z, y in ((-1.4, -10.9, WALK), (-1.4, -0.7, WALK), (0.9, -4.1, WALK), (-1.2, 0.8, hi), (7.05, 1.0, far)):
        s.beam((x, y - 0.12, z), (-2.95 if x < 3 else 8.95, y - 1.3, z), 0.07, 0.09, IRON, lods=BOTH)
    # escalera al nido, a lo ancho de la nave
    stairs(s, 1.5 - 13 * 0.27, WALK, -4.2, NEST - WALK, math.pi / 2, 1.0, rise=0.365, run=0.27)


def nest(s, g):
    """El nido: alguien vivió acá arriba, entre las cabriadas, mirando el camino por la claraboya."""
    s.chunk("c19")
    x0, x1, z0, z1 = 1.5, 5.3, -4.9, -0.95
    deck(s, x0, x1, z0, z1, NEST, tint=0.66, along="z", lost=(7,))
    railing(s, [(x0, NEST, -3.65), (x0, NEST, z1)], mat=WOOD)
    railing(s, [(x0, NEST, z1), (x1, NEST, z1), (x1, NEST, z0), (x0, NEST, z0)], mat=WOOD)
    # de la claraboya baja una escalera de tablas
    stairs(s, 2.3, NEST, -1.72, 11.36 - NEST, -math.pi / 2, 1.0, rise=0.39, run=0.32, mat=WOOD, side=DARK, rails=(False, False))
    s.box((0.52, 11.3, -2.25), (0.5, 0.08, 2.2), WOOD, None, BOTH)
    s.solid((0.5, 11.26, -2.25), (0.5, 0.2, 2.1))
    # bolsa de dormir, cajón de mesa, radio y latas
    s.box((4.15, NEST + 0.07, -4.42), (1.9, 0.12, 0.75), CANVAS, (0.32, 0.36, 0.26), BOTH, step=0.6)
    s.box((3.4, NEST + 0.16, -4.42), (0.34, 0.12, 0.55), CANVAS, (0.62, 0.58, 0.48), NEAR)
    crate(s, 2.85, -4.55, NEST, 0.5, 0.45, 0.4, 0.1)
    s.box((2.85, NEST + 0.58, -4.55), (0.34, 0.22, 0.16), PAINT, (0.3, 0.34, 0.26), NEAR)
    s.beam((2.98, NEST + 0.68, -4.55), (3.1, NEST + 1.3, -4.6), 0.008, 0.008, IRON, lods=NEAR)
    for i in range(6):
        x, z = 3.2 + s.rng.uniform(-0.3, 0.3), -1.4 + s.rng.uniform(-0.25, 0.25)
        s.tube((x, NEST, z), (x, NEST + 0.12, z), 0.04, sides=8, mat=IRON, lods=NEAR)
    s.spot((4.65, NEST, -2.9), math.pi / 2, grade=2)
    s.lantern(3.6, NEST + 1.75, -4.0, (0.0, -0.95), reach=16.0)


def rooftop(s, g):
    """Techo de la nave: se pisa entero. Escalera de incendio, tablones hasta la grúa y viga con baranda."""
    X0, X1, Z0, Z1 = g.X0, g.X1, g.Z0, g.Z1
    slope_roof(s, -3.8, 0.5, Z0 - 0.6, Z1 + 0.6, 9.83, 11.3, "x", 8, 0.1)
    slope_roof(s, 9.8, 5.5, Z0 - 0.6, Z1 + 0.6, 9.83, 11.3, "x", 4)
    slope_roof(s, 6.1, 3.0, Z0 - 0.9, Z1 + 0.9, 12.85, 14.3, "x", 4)
    for a, b in ((Z0 - 0.9, -3.45), (-1.05, Z1 + 0.9)):  # deja el agujero de la claraboya
        slope_roof(s, -0.1, 3.0, a, b, 12.85, 14.3, "x", 4)
    s.solid((2.4, 13.95, -2.25), (1.2, 0.5, 2.4))
    glass = [(1.2 + i * 3.1, g.LLOW + 0.45, 3.3 + i * 3.1, g.LHIGH - 0.35) for i in range(8)]
    s.wall_boxes(Vector((g.LX1, 0, Z1)), Vector((0, 0, -1)), Z1 - Z0, g.LLOW - 0.15, g.LHIGH, glass, 0.14)
    left_holes = [*glass[:5], (glass[5][0], g.LLOW - 0.15, glass[5][2], g.LHIGH), *glass[6:]]
    s.wall_boxes(Vector((g.LX0, 0, Z0)), Vector((0, 0, 1)), Z1 - Z0, g.LLOW - 0.15, g.LHIGH, left_holes, 0.14)
    for z in (Z0 - 0.05, Z1 + 0.05):
        s.wall_boxes(Vector((g.LX0, 0, z)), Vector((1, 0, 0)), g.LX1 - g.LX0, g.EAVE + 0.3, g.LHIGH, [(1.2, 11.2, 4.0, 13.0)], 0.16)
        s.solid((3.0, 13.3, z), (3.9, 0.6, 0.16))
        s.solid((3.0, 13.88, z), (1.5, 0.55, 0.16))
        s.solid((-2.15, 9.91, z), (1.7, 0.42, 0.16))
        s.solid((-0.45, 10.28, z), (1.7, 1.16, 0.16))
        s.solid((6.45, 10.28, z), (1.7, 1.16, 0.16))
        s.solid((8.15, 9.91, z), (1.7, 0.42, 0.16))
    for z, h, r in ((2.0, 1.5, 0.17), (-8.0, 1.2, 0.3), (-15.0, 1.3, 0.22)):
        s.solid((3.6, g.RIDGE + h / 2, z), (r * 1.8, h, r * 1.8))
    # los techos de abajo: quien se cae no los atraviesa
    slope_roof(s, g.AX0 - 0.4, g.AX1 + 0.5, 12.2, 6.3, 3.5, 5.12, "z")
    for e in (-1, 1):
        for a, b, off in ((g.SZ0 - 0.5, g.SZ1 + 0.5, 0),) if e < 0 else ((g.SZ0 - 0.5, 0.2, 0), (0.2, 2.5, 2), (2.5, g.SZ1 + 0.5, 0)):
            # donde entra la cinta, el alero está abierto
            slope_roof(s, g.SM + e * (5.3 - off * 0.6625), g.SM, a, b, 4.95 + off * 0.3625, 7.85, "x")
        slope_roof(s, g.HX0 - 0.7, g.HX1 + 0.7, g.HM + e * 4.5, g.HM, g.HR + 0.1 - 4.5 * g.tan, g.HR + 0.1, "z", None, 0.1)
        slope_roof(s, -10.8 + e * 2.4, -10.8, 13.9, 20.5, g.PH + 2.8, g.PH + 3.75, "x", None, 0.1)
    s.chunk("c20")
    # escalera de incendio por la pared de la izquierda
    x, w = -4.42, 1.1
    a = stairs(s, x, 0, -19.6, 4.9, 0.0, w)
    z = -19.6 + a
    deck(s, x - 0.62, x + 0.72, z, z + 1.3, 4.9, along="x", mat=IRON, board=0.45, tint=0.72)
    b = stairs(s, x, 4.9, z + 1.3, 4.95, 0.0, w, rise=0.385)
    e = z + 1.3 + b
    deck(s, x - 0.62, x + 0.8, e, e + 1.5, 9.85, along="x", mat=IRON, board=0.45, tint=0.72)
    railing(s, [(x - 0.62, 4.9, z), (x - 0.62, 4.9, z + 1.3)])
    railing(s, [(x + 0.6, 4.9, z), (x + 0.6, 4.9, z + 1.3)])
    railing(s, [(x - 0.62, 9.85, e), (x - 0.62, 9.85, e + 1.5), (x + 0.4, 9.85, e + 1.5)])
    for q, y in ((z + 0.08, 4.8), (z + 1.22, 4.8), (e + 0.1, 9.7), (e + 1.4, 9.7)):
        s.beam((x - 0.55, 0, q), (x - 0.55, y, q), 0.11, 0.11, IRON)
        s.solid((x - 0.55, y / 2, q), (0.14, y, 0.14))
        s.beam((x - 0.55, y, q), (-3.2, y, q), 0.08, 0.1, IRON)
    # tablones por el frente, de la punta del techo a la viga de la grúa
    y = 9.84
    deck(s, -3.6, 3.62, 6.62, 7.5, y, along="x", board=0.29, tint=0.7, joists=False, lost=())
    for q in (-3.2, -1.5, 0.3, 2.0, 3.4):
        s.beam((q, y - 0.12, 6.3), (q, y - 0.12, 7.5), 0.09, 0.11, DARK)
        s.beam((q, y - 0.95, 6.35), (q, y - 0.16, 7.35), 0.06, 0.08, DARK, lods=NEAR)
    railing(s, [(-3.6, y, 6.62), (-3.6, y, 7.5), (3.4, y, 7.5)], mat=WOOD, high=0.95)
    # viga: pasarelas de los dos lados con su baranda, y una plataforma entre el malacate y la casilla
    GX, GY, top = g.GX, g.GY, 9.6
    for e in (-1, 1):
        s.solid((GX + e * 1.0, top - 0.1, 14.9), (1.0, 0.2, 17.4))
        if e > 0:
            s.solid((GX + e * 1.52, top + 0.5, 14.9), (0.08, 1.1, 17.4), open=True)
        else:
            s.solid((GX + e * 1.52, top + 0.5, 15.5), (0.08, 1.1, 16.0), open=True)
        s.solid((GX + e * 0.75, GY, 14.9), (0.36, 0.9, 17.4))
    s.solid((GX, top + 0.4, g.hook.z), (1.2, 0.95, 1.3))
    s.solid((GX, top + 0.95, g.hut), (2.1, 1.75, 2.6))
    s.solid((g.cab.x, g.cab.y - 0.535, g.cab.z), (1.5, 0.71, 1.82))
    s.solid((g.cab.x - 0.72, g.cab.y + 0.315, g.cab.z), (0.08, 0.99, 1.78))
    s.solid((g.cab.x + 0.04, g.cab.y + 0.315, g.cab.z), (1.42, 0.99, 1.80), open=True)
    s.solid((g.cab.x, g.cab.y + 0.855, g.cab.z), (1.6, 0.10, 1.9))
    deck(s, GX - 0.62, GX + 0.62, 13.2, 16.25, top + 0.03, along="x", tint=0.66)
    s.spot((GX, top + 0.03, 15.5), 0.0, grade=2)


def machine_hall(s, g):
    """Sala de máquinas: compresores de amoníaco con sus volantes, tablero y cañerías. Por atrás sigue el túnel."""
    s.chunk("c21")
    X0, X1, Z0, Z1, H = g.BX0, g.BX1, g.BZ0, g.BZ1, g.BH
    cx, cz, f = (X0 + X1) / 2, (Z0 + Z1) / 2, 0.12
    s.box((cx, 0.02, cz), (X1 - X0 - 0.3, 0.2, Z1 - Z0 - 0.3), WORN, (0.55, 0.54, 0.5), BOTH, step=1.4, skip=("-y",))
    s.solid((cx, -0.04, cz), (X1 - X0, 0.32, Z1 - Z0))
    s.box((cx, H - 0.03, cz), (X1 - X0 - 0.3, 0.06, Z1 - Z0 - 0.3), WORN, (0.62, 0.62, 0.6), BOTH, step=2.0, skip=("+y",))
    for z in (-4.2, -7.2, -10.2):
        s.box((cx, H - 0.24, z), (X1 - X0 - 0.4, 0.36, 0.24), IRON, (0.7, 0.6, 0.56), BOTH, step=3.0)
    for z in (-4.2, -10.2):
        s.tube((17.7, f, z), (17.7, H - 0.4, z), 0.12, sides=12, mat=IRON)
        s.solid((17.7, H / 2, z), (0.26, H - 0.4, 0.26))
    green = (0.30, 0.40, 0.36)
    for x, z, broken in ((12.9, -5.6, False), (12.9, -9.9, True), (20.0, -6.4, False)):
        s.push(x, f, z, 0.0 if x < 15 else math.pi)
        s.box((0, 0.22, 0), (2.0, 0.44, 2.7), WORN, None, BOTH)
        s.box((-0.1, 0.95, -0.4), (0.95, 1.05, 1.3), PAINT, green, BOTH, step=0.7)
        for q in (-0.75, -0.05):  # cilindros
            s.tube((-0.1, 1.45, q), (-0.1, 2.15, q), 0.27, sides=14, mat=PAINT, tint=green)
            s.tube((-0.1, 2.15, q), (-0.1, 2.27, q), 0.32, sides=14, mat=IRON)
            for i in range(4):
                s.tube((-0.1, 1.58 + i * 0.13, q), (-0.1, 1.61 + i * 0.13, q), 0.33, sides=14, mat=IRON, lods=NEAR)
        s.tube((-0.1, 1.0, 0.2), (-0.1, 1.0, 1.0), 0.08, sides=8, mat=IRON)
        if broken:  # el volante se salió y quedó contra la pared
            s.push(-1.15, 1.05, 1.1, 0.0, 0.0, 0.16)
        else:
            s.push(-0.1, 1.12, 0.95, math.pi / 2)
        n = 20
        for i in range(n):  # volante: llanta y rayos
            a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
            p, q = (Vector((0, math.sin(a), math.cos(a))) * 0.95 for a in (a0, a1))
            s.beam(p, q, 0.2, 0.1, IRON, (0.6, 0.5, 0.45))
        for i in range(3):
            d = Vector((0, math.sin(i * math.pi / 3 + 0.2), math.cos(i * math.pi / 3 + 0.2))) * 0.92
            s.beam(-d, d, 0.07, 0.1, IRON, (0.6, 0.5, 0.45))
        s.pop()
        s.box((0.62, 0.8, 0.75), (0.7, 0.72, 0.8), PAINT, (0.34, 0.36, 0.38), BOTH, step=0.6)
        s.solid((-0.05, 1.15, 0.1), (1.8, 2.3, 2.5))
        s.pop()
        if broken:
            s.solid((x - 1.1, 1.05, z + 1.1), (0.35, 1.9, 1.9))
    # caños por el techo, tablero y un tanque acostado
    for x, y in ((12.6, 3.45), (13.1, 3.45), (19.6, 3.5)):
        s.tube((x, y, -12.7), (x, y, -1.4), 0.12, sides=10, mat=IRON)
        for z in (-5.7, -9.8):
            s.tube((x, y, z), (x, 2.4, z), 0.08, sides=8, mat=IRON)
    s.tube((14.2, 2.9, -11.6), (17.0, 0.25, -10.7), 0.12, sides=10, mat=IRON)  # uno que se cayó
    s.solid((16.4, 0.5, -10.9), (1.0, 0.9, 0.5))
    s.box((21.55, 1.25, -9.6), (0.35, 2.2, 2.6), PAINT, (0.42, 0.46, 0.44), BOTH, step=0.7, solid=True)
    for i in range(4):
        for y in (1.55, 1.95):
            s.tube((21.37, y, -8.6 - i * 0.65), (21.34, y, -8.6 - i * 0.65), 0.11, sides=12, mat=PAINT, tint=(0.95, 0.9, 0.82), lods=NEAR)
        s.box((21.35, 1.1, -8.6 - i * 0.65), (0.05, 0.24, 0.09), IRON, (0.7, 0.2, 0.16), NEAR)
    s.tube((19.0, 0.85, -12.2), (21.2, 0.85, -12.2), 0.55, sides=18, mat=IRON, tint=(0.8, 0.66, 0.58))
    for x in (19.4, 20.8):
        s.box((x, 0.3, -12.2), (0.2, 0.5, 0.9), WORN, None, BOTH)
    s.solid((20.1, 0.75, -12.2), (2.3, 1.3, 1.1))
    s.spot((11.75, f, -12.25), 0.0, grade=0)
    # techo: escalera, tanques, ciclón
    s.chunk("c22")
    top = H + 0.22
    stairs(s, 23.35, 0, LAND[0] - 12 * 0.3, top, 0.0, 1.5)
    deck(s, 22.2, 24.15, LAND[0], LAND[1], top, along="x", mat=IRON, board=0.4, tint=0.72)
    railing(s, [(24.15, top, LAND[0]), (24.15, top, LAND[1]), (22.2, top, LAND[1])])
    for z in (LAND[0] + 0.1, LAND[1] - 0.1):
        s.beam((24.05, 0, z), (24.05, top - 0.1, z), 0.11, 0.11, IRON)
        s.solid((24.05, top / 2, z), (0.14, top, 0.14))
    for x, z, r, h in ((18.9, -4.3, 1.95, 6.0), (14.4, -4.9, 1.85, 5.4), (19.1, -9.6, 1.8, 5.2)):
        for a in (0.0, math.pi / 4):
            s.solid((x, H + 0.4 + h / 2, z), (r * 1.42, h + 0.5, r * 1.42), a)
    s.solid((13.6, H + 0.85, -1.95), (3.1, 1.4, 1.2))
    for z in (-3.2, -6.5):
        s.solid((16.9, H + 2.3, z), (0.4, 4.4, 0.4))
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.solid((g.CYX + sx * 1.25, H + 2.3, g.CYZ + sz * 1.25), (0.24, 4.2, 0.24))
    s.solid((g.CYX, H + 1.85, g.CYZ), (1.05, 1.5, 1.05))
    s.solid((g.CYX, H + 3.4, g.CYZ), (1.85, 1.6, 1.85))
    s.solid((g.CYX, H + 5.75, g.CYZ), (2.2, 3.1, 2.2))
    # pasarela desde la cinta
    y = 4.62
    deck(s, 13.0, 14.45, -0.5, 1.15, y, along="x", mat=IRON, board=0.4, tint=0.72)
    railing(s, [(13.0, y, -0.45), (13.0, y, 1.1)])
    railing(s, [(14.45, y, -0.45), (14.45, y, 1.1)])
    # escalera caracol del tanque grande
    tx, tz, r, y0, high = 18.9, -4.3, 1.95, H + 0.22, 6.4
    n = 16
    start, turn = math.radians(236), math.radians(15.6)
    prev = None
    for i in range(n):
        a = start + turn * (i + 0.5)
        y = y0 + high * (i + 1) / n
        s.push(tx + math.cos(a) * (r + 0.52), y, tz + math.sin(a) * (r + 0.52), -a)
        s.box((0, -0.03, 0), (0.98, 0.05, 0.78), IRON, (0.72, 0.64, 0.6), BOTH, step=2.0)
        s.solid((0, -0.13, 0), (0.98, 0.26, 0.82))
        s.beam((-0.45, -0.1, 0), (0.45, -0.06, 0), 0.05, 0.1, IRON, lods=NEAR)
        if i > 1:  # por los dos primeros se entra
            s.beam((0.47, -0.05, 0), (0.47, 1.0, 0), 0.04, 0.04, IRON)
            s.solid((0.5, 0.5, 0), (0.06, 1.2, 0.84), open=True)
        s.pop()
        edge = Vector((tx + math.cos(a) * (r + 0.99), y + 1.0, tz + math.sin(a) * (r + 0.99)))
        if prev:
            s.beam(prev, edge, 0.045, 0.05, IRON)
            s.beam(prev - UP * 0.5, edge - UP * 0.5, 0.03, 0.03, IRON, lods=NEAR)
        prev = edge if i > 1 else None
    a = start + turn * n + 0.16
    y = y0 + high
    c = Vector((tx + math.cos(a) * (r + 0.5), y, tz + math.sin(a) * (r + 0.5)))
    s.push(c.x, y, c.z, -a)
    s.box((0, -0.03, 0.05), (1.05, 0.05, 0.95), IRON, (0.72, 0.64, 0.6), BOTH, step=2.0)
    s.solid((-0.1, -0.13, 0.05), (1.2, 0.26, 0.95))
    s.box((0.5, 0.5, 0.05), (0.05, 1.0, 0.95), IRON, None, FAR)
    railing(s, [(0.5, 0, -0.4), (0.5, 0, 0.5), (-0.45, 0, 0.5)])
    s.pop()
    # plataforma de inspección arriba del tanque: el cono asoma apenas
    s.box((tx, y0 + high + 0.35, tz), (2.3, 0.06, 1.9), IRON, (0.74, 0.62, 0.56), BOTH, step=0.8)
    for ex in (-1.0, 1.0):
        for ez in (-0.8, 0.8):
            s.beam((tx + ex, y0 + high - 0.05, tz + ez), (tx + ex, y0 + high + 0.31, tz + ez), 0.07, 0.07, IRON)
    s.solid((tx, y0 + high + 0.22, tz), (2.3, 0.32, 1.9))
    s.solid((tx, y0 + high - 0.05, tz), (3.0, 0.2, 3.0))
    s.spot((tx + 0.35, y0 + high + 0.38, tz), 0.0, grade=1)


def boilers(s, g):
    """Túnel de cañerías hasta la sala de calderas, y la chimenea que se ve de lejos."""
    s.chunk("c23")
    xa, xb, z0, z1 = 15.2, 16.8, -17.55, -13.35
    zc, L = (z0 + z1) / 2, z1 - z0
    for x in (xa - 0.12, xb + 0.12):
        s.box((x, 1.25, zc), (0.24, 2.6, L), MOSSY, (0.75, 0.75, 0.72), BOTH, step=1.0, solid=True)
    s.box(((xa + xb) / 2, 2.62, zc), (xb - xa + 0.6, 0.26, L), MOSSY, (0.75, 0.75, 0.72), BOTH, step=1.0, solid=True)
    s.box(((xa + xb) / 2, 0.02, zc), (xb - xa, 0.2, L + 0.5), WORN, (0.5, 0.5, 0.47), BOTH, step=1.4, skip=("-y",))
    s.solid(((xa + xb) / 2, -0.04, zc), (xb - xa, 0.32, L + 0.6))
    for x, y in ((xb - 0.13, 2.1), (xb - 0.13, 1.8)):
        s.tube((x, y, z0 - 0.6), (x, y, z1 + 0.6), 0.09, sides=9, mat=IRON)
    X0, X1, Z0, Z1, H = 13.3, 21.3, -24.2, -17.7, 4.4
    wide = dict(grid=(4, 3), broken=0.5)
    g.wall((X0, Z1), (X1, Z1), 0, H, [(4.9, 1.6, 6.7, 3.2)], [(xa - X0, 0, xb - X0, 2.4)], **wide)
    g.wall((X1, Z1), (X1, Z0), 0, H, [(0.9, 1.6, 2.7, 3.2)], [(3.7, 0, 5.3, 2.4)], **wide)
    g.wall((X1, Z0), (X0, Z0), 0, H, [], [], **wide)
    g.wall((X0, Z0), (X0, Z1), 0, H, [(1.2, 1.6, 3.0, 3.2)], [], **wide)
    cx, cz = (X0 + X1) / 2, (Z0 + Z1) / 2
    for a, b in (((X0, Z1), (X1, Z1)), ((X1, Z1), (X1, Z0)), ((X1, Z0), (X0, Z0)), ((X0, Z0), (X0, Z1))):
        s.box(((a[0] + b[0]) / 2, H + 0.08, (a[1] + b[1]) / 2), (abs(a[0] - b[0]) + 0.6 if a[0] != b[0] else 0.6, 0.2, abs(a[1] - b[1]) + 0.6 if a[1] != b[1] else 0.6), WORN, (0.72, 0.7, 0.68), BOTH, step=2.0)
    s.box((cx, H - 0.05, cz), (X1 - X0 - 0.3, 0.16, Z1 - Z0 - 0.3), WORN, (0.6, 0.6, 0.57), BOTH, step=1.6)
    s.solid((cx, H + 0.02, cz), (X1 - X0 + 0.5, 0.32, Z1 - Z0 + 0.5))
    s.box((cx, 0.02, cz), (X1 - X0 - 0.3, 0.2, Z1 - Z0 - 0.3), WORN, (0.46, 0.45, 0.43), BOTH, step=1.4, skip=("-y",))
    s.solid((cx, -0.04, cz), (X1 - X0, 0.32, Z1 - Z0))
    # dos calderas embutidas en ladrillo
    for x in (15.1, 18.4):
        s.box((x, 0.65, -22.2), (2.2, 1.1, 3.4), BRICK, (0.8, 0.76, 0.74), BOTH, step=0.8)
        s.tube((x, 1.75, -23.9), (x, 1.75, -20.4), 1.02, sides=22, mat=IRON, tint=(0.62, 0.5, 0.45), rows=3)
        s.tube((x, 1.75, -20.4), (x, 1.75, -20.3), 0.94, sides=22, mat=PAINT, tint=(0.3, 0.3, 0.3))
        for e in (-0.38, 0.38):  # bocas del hogar
            s.box((x + e, 0.72, -20.47), (0.52, 0.5, 0.06), IRON, (0.4, 0.34, 0.32), BOTH)
            s.box((x + e, 0.72, -20.43), (0.36, 0.05, 0.05), IRON, None, NEAR)
        s.tube((x, 2.15, -20.3), (x, 2.15, -20.24), 0.17, sides=14, mat=PAINT, tint=(0.85, 0.82, 0.75), lods=NEAR)
        s.tube((x, 2.7, -22.8), (x, 3.9, -22.8), 0.3, sides=12, mat=IRON)
        s.solid((x, 1.4, -22.2), (2.2, 2.7, 3.5))
    s.beam((14.6, 3.75, -22.8), (19.4, 3.75, -22.8), 0.6, 0.55, IRON, (0.7, 0.58, 0.52))
    # carbón y la caja, atrás de la segunda caldera
    for i in range(16):
        a, r = s.rng.uniform(0, 6.28), s.rng.uniform(0, 0.75)
        k = s.rng.uniform(0.2, 0.42)
        s.push(14.6 + math.cos(a) * r, 0.1 + (0.75 - r) * 0.5, -18.7 + math.sin(a) * r * 0.7, a, a, 0.4)
        s.box((0, 0, 0), (k, k * 0.8, k), "rock_quarry", (0.13, 0.13, 0.14), BOTH if k > 0.3 else NEAR)
        s.pop()
    s.solid((14.6, 0.3, -18.7), (1.3, 0.45, 1.0))
    s.spot((20.45, 0.12, -22.9), math.pi / 2, grade=1)
    # chimenea grande
    s.chunk("c24")
    x, z, high = 17.0, -27.4, 38.0
    s.box((x, 1.3, z), (4.4, 2.6, 4.4), BRICK, (0.82, 0.8, 0.78), BOTH, step=1.0, solid=True)
    s.box((x, 2.7, z), (4.7, 0.22, 4.7), WORN, (0.72, 0.7, 0.68), BOTH, step=2.0)
    s.box((x, 1.5, (z + 2.2 + g.BZ0 - 11.2) / 2), (1.8, 1.9, 1.4), BRICK, (0.76, 0.72, 0.7), BOTH, solid=True)
    r = lambda y: 1.95 - 0.8 * (y - 2.7) / (high - 2.7)
    rows = 12
    for k in range(rows):
        a, b = 2.7 + (high - 2.7) * k / rows, 2.7 + (high - 2.7) * (k + 1) / rows
        s.tube((x, a, z), (x, b, z), r(a), r(b), sides=22, mat=BRICK, tint=s.tint(0.06, 0.86 - 0.02 * k), caps=False, rows=2)
        if k % 2:
            s.tube((x, b - 0.09, z), (x, b + 0.09, z), r(b) + 0.05, sides=22, mat=IRON, tint=(0.62, 0.5, 0.45), caps=False)
    for y, w in ((high - 0.9, 0.16), (high - 0.6, 0.26), (high - 0.3, 0.34)):
        s.tube((x, y, z), (x, y + 0.32, z), r(y) + w, sides=22, mat=BRICK, tint=(0.66, 0.6, 0.57))
    s.tube((x, high + 0.03, z), (x, high - 1.5, z), 0.82, sides=16, mat=DARK, tint=(0.1, 0.1, 0.1), caps=False)
    for i in range(11):  # la corona quedó mordida
        if i in (2, 3, 7):
            continue
        a = 2 * math.pi * i / 11
        s.push(x + math.cos(a) * 1.18, high + 0.15 + 0.1 * (i % 3), z + math.sin(a) * 1.18, -a)
        s.box((0, 0, 0), (0.34, 0.36 + 0.2 * (i % 3), 0.62), BRICK, s.tint(0.12, 0.8), BOTH)
        s.pop()
    s.tube((x, high + 0.1, z), (x, high + 1.7, z), 0.035, 0.02, sides=6, mat=IRON, tint=(0.7, 0.6, 0.55), caps=False)
    s.tube((x, high + 1.55, z), (x, high + 1.8, z), 0.12, 0.05, sides=8, mat="lamp_glow", tint=(1, 0.32, 0.2))
    s.solid((x, high + 0.85, z), (0.2, 1.7, 0.2))
    span = (high - 4.45) / 3
    for k in range(3):
        a, b = 4.45 + span * k, 4.45 + span * (k + 1)
        for t in (0.0, math.pi / 4):
            s.solid((x, (a + b) / 2, z), (r((a + b) / 2) * 1.5, b - a, r((a + b) / 2) * 1.5), t)
    for e in (-0.2, 0.2):
        s.beam((x + e, 3.0, z + r(3.0) + 0.16), (x + e, high, z + r(high) + 0.4), 0.03, 0.05, IRON)
    for i in range(34):
        y = 3.4 + i * 0.8
        s.beam((x - 0.2, y, z + r(y) + 0.17 + 0.2 * y / high), (x + 0.2, y, z + r(y) + 0.17 + 0.2 * y / high), 0.025, 0.025, IRON, lods=NEAR)
    keep_rng = s.rng.getstate()
    for i in range(34, int((high - 3.4) / 0.8) + 1):
        y = 3.4 + i * 0.8
        s.beam((x - 0.2, y, z + r(y) + 0.17 + 0.2 * y / high), (x + 0.2, y, z + r(y) + 0.17 + 0.2 * y / high), 0.025, 0.025, IRON, tint=(0.7, 0.6, 0.55), lods=NEAR)
    s.rng.setstate(keep_rng)


def cold_room(s, g):
    """Cámara fría chica, abierta, bajo el entrepiso; y las reses que quedaron en los rieles."""
    s.chunk("c25")
    f, h = g.FLOOR, 2.75
    x0, x1, z0, z1 = 5.5, 8.78, -19.75, -14.6
    white = (0.86, 0.9, 0.9)
    for c, w in (((x0, f + h / 2, (z0 + z1) / 2), (0.24, h, z1 - z0)), ((6.0, f + h / 2, z1), (1.2, h, 0.24)), ((8.35, f + h / 2, z1), (0.9, h, 0.24)), ((7.25, f + h - 0.3, z1), (1.3, 0.6, 0.24))):
        s.box(c, w, "plaster_damp", white, BOTH, step=0.8, solid=True)
    s.box(((x0 + x1) / 2, f + h + 0.08, (z0 + z1) / 2), (x1 - x0 + 0.3, 0.16, z1 - z0 + 0.2), "plaster_damp", white, BOTH, step=1.2, solid=True)
    s.push(7.86, f, z1 + 0.16, -2.2)  # puerta gruesa abierta
    s.box((-0.62, 1.08, 0), (1.24, 2.12, 0.16), PAINT, (0.8, 0.84, 0.84), BOTH, step=0.7, solid=True)
    s.box((-1.05, 1.05, 0.12), (0.08, 0.5, 0.08), IRON, None, NEAR)
    s.pop()
    for x in (6.35, 7.9):
        s.beam((x, f + h - 0.12, z0 + 0.2), (x, f + h - 0.12, z1 - 0.3), 0.05, 0.1, IRON)
    for x, z in ((6.35, -18.7), (6.35, -17.6), (6.35, -16.1), (7.9, -18.9), (7.9, -17.1)):
        carcass(s, x, z, f + h - 0.16, 0.98)
    for z in (2.7, -2.3, -7.2):
        carcass(s, 4.4, z, 3.9, 1.05)


def hide_loft(s, g):
    """Donde desemboca la cinta de la izquierda: un piso alto en el galpón del fondo, sin escalera."""
    s.chunk("c14")
    y = 2.42
    x0, x1, z0, z1 = -15.9, -12.75, -0.35, 3.6
    deck(s, x0, x1, z0, z1, y, tint=0.68, along="x")
    for x in (x0 + 0.1, x1 - 0.1):
        for z in (z0 + 0.1, z1 - 0.1):
            s.beam((x, 0.1, z), (x, y - 0.2, z), 0.17, 0.17, DARK)
            s.solid((x, y / 2, z), (0.2, y - 0.2, 0.2))
    railing(s, [(x0, y, 1.7), (x0, y, z0), (x1, y, z0)], mat=WOOD)
    for i in range(4):  # cueros apilados
        s.box((-13.35, y + 0.07 + i * 0.13, 0.05), (1.0 - 0.05 * i, 0.12, 0.62 - 0.03 * i), CANVAS, s.rng.choice(((0.42, 0.26, 0.17), (0.3, 0.2, 0.15), (0.55, 0.42, 0.3))), BOTH, step=0.6)
    s.solid((-13.35, y + 0.3, 0.05), (1.0, 0.55, 0.6))
    s.spot((-15.2, y, 3.05), 0.0, grade=1)


def corrals(s, g):
    """Corrales de quebracho con la pasarela de los arreadores por arriba, la manga hacia el galpón y lo que quedó del ganado."""
    s.chunk("c26")
    tall = 1.5

    def fence(a, b, gone=()):
        a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
        n = max(1, round((b - a).length / 2.3))
        d = (b - a).normalized()
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            s.push(p.x, 0, p.z, 0.0, s.rng.uniform(-0.03, 0.03), s.rng.uniform(-0.03, 0.03))
            s.tube((0, -0.2, 0), (0, tall + 0.1, 0), 0.1, 0.085, sides=7, mat="bark_log")
            s.pop()
            if i == n or i in gone:
                continue
            q = a.lerp(b, (i + 1) / n)
            for y in (0.35, 0.72, 1.08, 1.42):
                if s.rng.random() > 0.07:
                    s.beam(p + UP * (y + s.rng.uniform(-0.03, 0.03)), q + UP * (y + s.rng.uniform(-0.03, 0.03)), 0.05, 0.16, WOOD, s.tint(0.15, 0.7), BOTH if y in (0.72, 1.42) else NEAR)
            s.solid((p + q) / 2 + UP * tall / 2, ((q - p).length, tall, 0.14), math.atan2(-d.z, d.x), open=True)

    x0, xm, x1, z0, zm, z1 = -43.0, -35.0, -27.0, -15.0, -6.0, 5.0
    fence((x0, z1), (xm - 0.9, z1), (1,))
    fence((xm + 0.9, z1), (x1, z1))
    fence((x0, z0), (x0, z1))
    fence((x0, z0), (x1, z0))
    fence((x1, z1), (x1, -11.4))
    fence((x0, zm), (xm - 0.7, zm), (2,))
    fence((xm + 0.7, zm), (x1, zm), (0,))
    # manga: dos cercos que se angostan hasta la puerta de atrás del galpón
    fence((x1, -11.4), (-19.6, -12.4))
    fence((x1, z0), (-19.6, -14.0))
    # pasarela alta sobre el cerco del medio
    y = 2.3
    deck(s, xm - 0.65, xm + 0.65, z0 + 0.4, z1 - 0.6, y, tint=0.72, along="x", board=0.3, lost=(21, 40))
    for i in range(7):
        z = z0 + 0.6 + i * (z1 - z0 - 1.4) / 6
        for e in (-1, 1):
            s.beam((xm + e * 0.55, -0.2, z), (xm + e * 0.55, y - 0.12, z), 0.16, 0.16, "bark_log")
            s.solid((xm + e * 0.55, y / 2, z), (0.18, y - 0.1, 0.18))
        s.beam((xm - 0.5, 0.4, z), (xm + 0.5, y - 0.2, z), 0.05, 0.1, WOOD, lods=NEAR)
    stairs(s, xm, 0, z1 - 0.6 + 7 * 0.3, y, math.pi, 1.2, mat=WOOD, side=DARK)
    railing(s, [(xm - 0.65, y, z1 - 0.6), (xm - 0.65, y, z0 + 2.9)], mat=WOOD, gap=2.2)
    railing(s, [(xm + 0.65, y, z1 - 0.6), (xm + 0.65, y, z0 + 0.4)], mat=WOOD, gap=2.2)
    # casilla del pesador, colgada de la punta
    cx, cz = xm - 1.5, z0 + 1.65
    deck(s, cx - 1.1, cx + 0.85, cz - 1.25, cz + 1.25, y, tint=0.68, along="x")
    for ex in (-1.0, 0.7):
        for ez in (-1.15, 1.15):
            s.beam((cx + ex, 0, cz + ez), (cx + ex, y + 2.15, cz + ez), 0.13, 0.13, DARK)
            s.solid((cx + ex, y / 2, cz + ez), (0.16, y, 0.16))
    for c, w in (((cx - 1.08, y + 0.5, cz), (0.05, 1.0, 2.4)), ((cx - 0.15, y + 0.5, cz - 1.22), (1.8, 1.0, 0.05)), ((cx - 0.15, y + 1.05, cz + 1.22), (1.8, 2.1, 0.05))):
        s.box(c, w, WOOD, s.tint(0.1, 0.7), BOTH, step=1.0, solid=True)
    g.full_sheet((cx - 1.4, y + 2.3, cz - 1.6), (3.0, 0, 0), (0, -0.25, 3.2), "corrugated_rust", None, False)
    s.solid((cx + 0.1, y + 2.18, cz), (3.0, 0.3, 3.2))
    s.spot((cx - 0.55, y, cz - 0.1), math.pi / 2, grade=0)
    # bebederos y huesos
    for x, z in ((-41.6, -10.0), (-29.0, 0.5)):
        s.box((x, 0.28, z), (0.9, 0.56, 3.0), MOSSY, (0.8, 0.8, 0.78), BOTH, step=1.0, solid=True)
        s.box((x, 0.575, z), (0.62, 0.02, 2.7), "rock_quarry", (0.12, 0.14, 0.12), NEAR)
    for x, z, a, k in ((-39.0, -2.2, 0.4, 1.0), (-31.2, -10.6, 2.1, 1.05), (-38.4, -11.8, 1.2, 0.9), (-24.2, -13.0, 1.7, 0.9), (-31.5, 2.4, 2.8, 0.8)):
        skeleton(s, x, z, a, k)


def skeleton(s, x, z, yaw, k=1.0):
    """Esqueleto de vaca echado: espinazo, costillas y cráneo."""
    bone = (1.0, 0.97, 0.84)
    s.push(x, 0, z, yaw)
    spine = [Vector((-0.95 + 0.38 * i, 0.3 + 0.1 * math.sin(i * 0.8), 0.05 * math.sin(i))) * k for i in range(6)]
    for p, q in zip(spine, spine[1:]):
        s.tube(p, q, 0.045 * k, sides=6, mat="concrete_worn", tint=bone, lods=BOTH)
    for i in range(7):
        c = spine[1].lerp(spine[4], i / 6)
        for e in (-1, 1):
            pts = [c, c + Vector((0.03, 0.1, e * 0.24)) * k, c + Vector((0.05, -0.08, e * 0.4)) * k, c + Vector((0.05, -0.28, e * 0.34)) * k]
            for p, q in zip(pts, pts[1:]):
                s.tube(p, q, 0.018 * k, sides=5, mat="concrete_worn", tint=bone, caps=False, lods=NEAR)
    head = Vector((1.35, 0.14, 0.12)) * k
    s.beam(head - Vector((0.24, -0.05, 0)) * k, head + Vector((0.3, -0.04, 0.05)) * k, 0.2 * k, 0.18 * k, "concrete_worn", bone, BOTH)
    for e in (-1, 1):
        s.beam(head + Vector((-0.2, 0.12, e * 0.08)) * k, head + Vector((-0.28, 0.24, e * 0.36)) * k, 0.045 * k, 0.045 * k, "concrete_worn", (0.6, 0.55, 0.46), NEAR)
        for q in (-0.75, 0.65):
            s.beam(Vector((q, 0.2, e * 0.12)) * k, Vector((q + 0.25, 0.04, e * 0.75)) * k, 0.05 * k, 0.05 * k, "concrete_worn", bone, NEAR)
    s.pop()


def trucks(s, g):
    """El camión frigorífico contra el muelle, con la caja abierta, y otro que no llegó a irse."""
    s.chunk("c27")
    truck(s, -20.25, 18.6, math.pi / 2, MAROON, long=7.0, floor=0.94)
    s.push(-20.25, 0, 18.6, math.pi / 2)
    for x, z in ((0.55, 3.4), (-0.5, 4.6)):
        carcass(s, x, z, 3.24, 0.95)
    s.spot((0.0, 0.94, 0.85), 0.0, grade=0)
    s.pop()
    s.chunk("c28")
    truck(s, -14.0, 36.5, 2.5, NAVY, long=6.0, floor=1.08, ramp=2)
    s.push(-14.0, 0, 36.5, 2.5)
    carcass(s, 0.5, 2.2, 3.38, 0.95)
    s.pop()


def build(s, g):
    s.rng.seed(97)
    for part in (catwalks, nest, rooftop, machine_hall, boilers, cold_room, hide_loft, corrals, trucks):
        part(s, g)
