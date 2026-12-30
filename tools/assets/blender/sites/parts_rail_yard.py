"""La playa de la estación: el tren de la evacuación detenido (coches, uno montado sobre otro, el vagón blindado), el puente sobre
las vías con la garita de señales, el tanque de agua, el depósito de locomotoras, el galpón de cargas y el campamento.

Ejes del juego (x derecha, y arriba, el frente hacia −Z). `build()` devuelve el `Site` con la geometría, el choque, los faroles y el
botín; `rail_station.py` lo suma a lo suyo.

Cómo se recorre: el coche trepado es la rampa al techo del tren; de techo en techo, con un salto de más de dos metros, se llega a la
escotilla del blindado, y adentro hay cajones para volver a salir. A la garita solo se llega por el puente, al que le falta un tramo.
"""
import math

from mathutils import Vector

from common_site import BOTH, FAR, NEAR, UV, Site
from parts_climb import (CANVAS, CREAM, DARK, IRON, MAROON, NAVY, OLIVE, PAINT, WOOD, bag, cot, crate, deck, flat_sheets, lamp_post, railing, sandbags,
                         slope_roof, solids, stairs, suitcase, tent, truck, truss, wheel)
from parts_rail_station import subtract
from parts_road import letters, pallet, tyres

RAIL = 0.36
TRAIN = -6.0                 # vía del tren detenido
FL, EAVE, TOP = 1.25, 3.42, 3.92  # coche: piso, alero y lomo del techo
HATCH = (0.5, 3.35)          # escotilla del blindado: de z a z, en su marco
BR_Y, BR_Z = 5.3, -32.4      # puente


def track(s, x, z0, z1):
    """Vía recta: balasto, durmientes (algunos faltan) y rieles."""
    prof = [(-2.0, -0.04), (-1.3, 0.13), (1.3, 0.13), (2.0, -0.04)]
    n = max(1, round((z1 - z0) / 2.5))
    for i in range(n):
        a, b = z0 + (z1 - z0) * i / n, z0 + (z1 - z0) * (i + 1) / n
        for (p, h), (q, k) in zip(prof, prof[1:]):
            s.poly([(x + p, h, a), (x + q, k, a), (x + q, k, b), (x + p, h, b)], (h - k, 1.0, 0), [((x + p) * UV, a * UV), ((x + q) * UV, a * UV), ((x + q) * UV, b * UV), ((x + p) * UV, b * UV)],
                   "gravel_ballast", s.tint(0.08, 0.6), BOTH)
    k = round((z1 - z0) / 0.64)
    for i in range(k):
        if s.rng.random() < 0.06:
            continue
        s.push(x + s.rng.uniform(-0.04, 0.04), 0.15, z0 + 0.3 + i * (z1 - z0 - 0.6) / k, s.rng.uniform(-0.03, 0.03))
        s.box((0, 0, 0), (2.35, 0.14, 0.24), "wood_sleeper", s.tint(0.15, 0.7), NEAR, step=3.0, skip=("-y",))
        s.pop()
    for e in (-0.7525, 0.7525):
        for w, h, y in ((0.13, 0.03, 0.235), (0.025, 0.09, 0.29), (0.07, 0.035, 0.343)):
            s.box((x + e, y, (z0 + z1) / 2), (w, h, z1 - z0), IRON, (0.75, 0.68, 0.64), BOTH if w == 0.07 else NEAR, step=6.0)


def buffer_stop(s, x, z, face):
    for e in (-0.75, 0.75):
        s.beam((x + e, 0.1, z), (x + e, 1.35, z), 0.16, 0.16, "wood_sleeper")
        s.beam((x + e, 0.1, z - face * 1.3), (x + e, 1.1, z), 0.13, 0.15, "wood_sleeper")
    s.box((x, 1.15, z + face * 0.12), (2.3, 0.34, 0.2), DARK, (0.8, 0.5, 0.42), BOTH)
    s.solid((x, 0.7, z), (2.3, 1.4, 0.5))


def bogie(s, z, w=2.1):
    s.box((0, 0.62, z), (w, 0.2, 2.3), IRON, (0.42, 0.37, 0.35), BOTH, step=3.0)
    for q in (z - 0.82, z + 0.82):
        for e in (-0.72, 0.72):
            s.tube((e - 0.06, 0.8, q), (e + 0.06, 0.8, q), 0.44, sides=14, mat=IRON, tint=(0.5, 0.44, 0.42))
        s.tube((-0.95, 0.8, q), (0.95, 0.8, q), 0.07, sides=6, mat=IRON, lods=NEAR)


def coach(s, L=14.0, paint=MAROON, wheels=True, seg=99.0, lost=(), side_doors=((-1, -1), (1, -1), (-1, 1), (1, 1)), furnish=None, seats=5):
    """Coche de pasajeros a lo largo de z, con el centro en el origen. Con `seg` chico y el marco inclinado, el piso choca como una
    escalera. `side_doors` = (lado, punta) de las puertas abiertas; `lost` = bancos que faltan (lado, tramo)."""
    W, H = 1.42, L / 2
    dark, cream = [c * 0.7 for c in paint], CREAM
    s.box((0, FL - 0.2, 0), (2.7, 0.3, L), IRON, (0.42, 0.37, 0.35), BOTH, step=2.0)
    s.box((0, FL - 0.02, 0), (2.76, 0.05, L - 0.04), WOOD, (0.5, 0.46, 0.42), BOTH, step=1.4)
    if wheels:
        for q in (-H + 2.2, H - 2.2):
            bogie(s, q)
            s.solid((0, 0.45, q), (2.0, 0.9, 2.6))
        for f in (-1, 1):
            for e in (-0.85, 0.85):
                s.tube((e, FL - 0.2, f * H), (e, FL - 0.2, f * (H + 0.32)), 0.09, sides=8, mat=IRON)
                s.tube((e, FL - 0.2, f * (H + 0.32)), (e, FL - 0.2, f * (H + 0.38)), 0.2, sides=12, mat=IRON)
    # costados: zócalo pintado, faja de ventanas crema y friso
    bay = (L - 2.8) / seats
    glass = [(-H + 1.4 + bay * i + 0.22, 2.05, -H + 1.4 + bay * (i + 1) - 0.22, 2.95) for i in range(seats)]
    for e in (-1, 1):
        doors = [(q - 0.48, FL, q + 0.48, 3.25) for q in [f * (H - 0.68) for side, f in side_doors if side == e]]
        for lo, hi, tint in ((FL - 0.36, 2.02, paint), (2.02, 2.98, cream), (2.98, EAVE, paint)):
            for z0, y0, z1, y1 in subtract([(-H, lo, H, hi)], glass + doors):
                s.box((e * (W - 0.035), (y0 + y1) / 2, (z0 + z1) / 2), (0.07, y1 - y0, z1 - z0), PAINT, [c * s.rng.uniform(0.92, 1.06) for c in tint], BOTH, step=1.6)
        s.box((e * (W + 0.012), 2.02, 0), (0.03, 0.05, L), IRON, (0.7, 0.6, 0.55), NEAR, step=4.0) if not doors else None
        for z0, y0, z1, y1 in glass:
            s.window((e * (W - 0.035), z0), (e * (W - 0.035), z1), y0, y1, 2, 1, 0.6, IRON)
        for z0, y0, z1, y1 in subtract([(-H, FL, H, EAVE)], glass + doors):
            solids(s, e * W - 0.05, e * W + 0.05, y0, y1, z0, z1, seg)
        for d in doors:
            q = (d[0] + d[2]) / 2
            for y, o in ((0.42, 0.46), (0.84, 0.15)) if wheels else ():  # estribos
                s.box((e * (W + o), y - 0.025, q), (0.32, 0.05, 0.92), IRON, None, BOTH)
                s.solid((e * (W + o), y - 0.1, q), (0.34, 0.2, 0.92))
            for d in (-0.48, 0.48) if wheels else ():
                s.beam((e * (W + 0.62), 0.38, q + d), (e * (W + 0.02), 1.2, q + d), 0.03, 0.12, IRON)
            s.box((e * (W - 0.11), FL + 0.98, q + 0.93 * (-1 if q > 0 else 1)), (0.05, 1.92, 0.86), PAINT, dark, BOTH, step=1.5)  # hoja corrida
    # testeros con puerta de paso
    for f in (-1, 1):
        for x0, x1, y0, y1 in ((-W, -0.5, FL - 0.36, EAVE), (0.5, W, FL - 0.36, EAVE), (-0.5, 0.5, 3.3, EAVE), (-0.5, 0.5, FL - 0.36, FL - 0.05)):
            s.box(((x0 + x1) / 2, (y0 + y1) / 2, f * (H - 0.04)), (x1 - x0, y1 - y0, 0.08), PAINT, paint, BOTH, step=1.4)
            if y1 > FL:
                s.solid(((x0 + x1) / 2, (max(y0, FL) + y1) / 2, f * (H - 0.04)), (x1 - x0, y1 - max(y0, FL), 0.1))
        for x in (-0.53, 0.53):
            s.box((x, FL + 1.02, f * (H + 0.04)), (0.07, 2.06, 0.12), IRON, (0.6, 0.52, 0.48), BOTH, step=2.5)
    # techo curvo con torpedos de ventilación
    arc = [(-W - 0.08, EAVE - 0.03), (-1.1, 3.68), (-0.55, 3.86), (0, TOP), (0.55, 3.86), (1.1, 3.68), (W + 0.08, EAVE - 0.03)]
    for (a, h), (b, k) in zip(arc, arc[1:]):
        for d, up, t in ((0.0, 1, (0.62, 0.58, 0.54)), (-0.05, -1, (0.72, 0.7, 0.62))):
            s.plane((a, h + d, -H - 0.12), (b - a, k - h, 0), (0, 0, L + 0.24), PAINT if up < 0 else IRON, t, BOTH, 2.4, (0, up, 0))
    for f in (-1, 1):
        s.poly([(a, h - 0.02, f * (H - 0.02)) for a, h in arc], (0, 0, f), [(a * UV, h * UV) for a, h in arc], PAINT, paint)
        s.poly([(a, h - 0.02, f * (H - 0.06)) for a, h in arc], (0, 0, -f), [(a * UV, h * UV) for a, h in arc], PAINT, cream)
        for (a, h), (b, k) in zip(arc, arc[1:]):
            s.beam((a, h - 0.02, f * (H + 0.12)), (b, k - 0.02, f * (H + 0.12)), 0.03, 0.06, IRON)
    solids(s, -0.85, 0.85, 3.72, TOP, -H - 0.1, H + 0.1, seg)
    for e in (-1, 1):
        solids(s, min(e * 0.85, e * 1.48), max(e * 0.85, e * 1.48), 3.44, 3.66, -H - 0.1, H + 0.1, seg)
    solids(s, -W, W, FL - 0.36, FL, -H, H, seg)
    for i in range(3 if wheels else 0):
        q = -H * 0.6 + i * H * 0.6
        s.tube((0, TOP - 0.05, q), (0, TOP + 0.16, q), 0.09, sides=8, mat=IRON)
        s.tube((0, TOP + 0.16, q), (0, TOP + 0.24, q), 0.2, 0.08, sides=10, mat=IRON)
        s.solid((0, TOP + 0.1, q), (0.3, 0.24, 0.3))
    # adentro: tabiques, bancos enfrentados y portaequipajes
    for f in (-1, 1):
        q = f * (H - 1.36)
        for e in (-1, 1):
            s.box((e * 0.94, (FL + EAVE) / 2, q), (0.84, EAVE - FL, 0.05), WOOD, (0.62, 0.5, 0.38), BOTH, step=1.2)
            s.solid((e * 0.94, (FL + EAVE) / 2, q), (0.84, EAVE - FL, 0.08))
    for i in range(seats):
        c = -H + 1.4 + bay * (i + 0.5)
        for e in (-1, 1):
            s.beam((e * 1.12, 2.98, c - bay / 2), (e * 1.12, 2.98, c + bay / 2), 0.03, 0.03, IRON, lods=NEAR)
            s.beam((e * 1.3, 2.96, c - bay / 2), (e * 1.3, 2.96, c + bay / 2), 0.03, 0.03, IRON, lods=NEAR)
            if s.rng.random() < 0.4:
                suitcase(s, e * 1.18, 3.0, c + s.rng.uniform(-0.4, 0.4), math.pi / 2, True, 0.8)
            if (e, i) in lost:
                continue
            for d in (-1, 1):
                q = c + d * (bay / 2 - 0.12)
                s.box((e * 0.95, FL + 0.42, q - d * 0.24), (0.78, 0.1, 0.5), WOOD, (0.62, 0.38, 0.24), BOTH, step=1.0)
                s.box((e * 0.95, FL + 0.2, q - d * 0.24), (0.7, 0.36, 0.4), WOOD, (0.45, 0.36, 0.28), NEAR, step=1.0)
                s.box((e * 0.95, FL + 0.8, q), (0.78, 0.72, 0.09), WOOD, (0.62, 0.38, 0.24), BOTH, step=1.0)
                s.solid((e * 0.95, FL + 0.24, q - d * 0.24), (0.78, 0.48, 0.5))
                s.solid((e * 0.95, FL + 0.58, q), (0.78, 1.16, 0.1))
    if furnish:
        furnish()


def armoured(s, L=10.0):
    """Vagón blindado: chapas de acero, troneras, torreta y una escotilla en el techo. Se sale por los cajones que hay abajo."""
    W, H, roof = 1.5, L / 2, 3.75
    steel, dark = (0.36, 0.38, 0.33), (0.24, 0.25, 0.23)
    s.box((0, FL - 0.2, 0), (2.8, 0.32, L), IRON, (0.4, 0.36, 0.34), BOTH, step=2.0)
    s.box((0, FL - 0.02, 0), (2.86, 0.05, L - 0.04), IRON, (0.5, 0.46, 0.44), BOTH, step=1.4)
    solids(s, -W, W, FL - 0.4, FL, -H, H)
    for q in (-H + 2.0, H - 2.0):
        bogie(s, q)
        s.solid((0, 0.45, q), (2.0, 0.9, 2.6))
    for f in (-1, 1):
        for e in (-0.85, 0.85):
            s.tube((e, FL - 0.2, f * H), (e, FL - 0.2, f * (H + 0.36)), 0.12, sides=8, mat=IRON)
    slit = [(-H + 1.3 + i * 1.85, 2.5, -H + 1.95 + i * 1.85, 2.66) for i in range(5)]
    for e in (-1, 1):
        for i in range(5):
            z0, z1 = -H + i * L / 5, -H + (i + 1) * L / 5
            for a, lo, b, hi in subtract([(z0 + 0.012, FL - 0.5, z1 - 0.012, roof - 0.02)], slit):
                s.box((e * (W - 0.04), (lo + hi) / 2, (a + b) / 2), (0.08 + 0.02 * (i % 2), hi - lo, b - a), PAINT, [c * s.rng.uniform(0.88, 1.08) for c in steel], BOTH, step=1.0)
            for y in (1.0, 1.7, 2.3, 2.9, 3.55):
                for q in (z0 + 0.12, z1 - 0.12):
                    s.box((e * (W + 0.02), y, q), (0.03, 0.05, 0.05), IRON, (0.6, 0.55, 0.5), NEAR)
        for a, _, b, _ in slit:
            s.box((e * (W + 0.05), 2.74, (a + b) / 2), (0.08, 0.05, b - a + 0.12), PAINT, dark, BOTH)
        s.solid((e * (W - 0.03), (FL + 2.5) / 2, 0), (0.12, 2.5 - FL, L))
        s.solid((e * (W - 0.03), (2.66 + roof) / 2, 0), (0.12, roof - 2.66, L))
        for z0, y0, z1, y1 in subtract([(-H, 2.5, H, 2.66)], slit):
            s.solid((e * (W - 0.03), (y0 + y1) / 2, (z0 + z1) / 2), (0.12, y1 - y0, z1 - z0))
        # puerta soldada con un planchón y su cordón de soldadura
        s.box((e * (W + 0.05), 2.2, 0.9), (0.05, 1.7, 1.25), PAINT, dark, BOTH, step=0.8)
        for y in (1.55, 2.95):
            s.box((e * (W + 0.09), y, 0.9), (0.05, 0.12, 1.6), IRON, (0.75, 0.6, 0.52), BOTH)
    for f in (-1, 1):
        s.box((0, (FL - 0.5 + roof) / 2, f * (H - 0.04)), (W * 2 - 0.1, roof - FL + 0.48, 0.09), PAINT, steel, BOTH, step=1.0)
        s.solid((0, (FL + roof) / 2, f * (H - 0.03)), (W * 2, roof - FL, 0.12))
    z0, z1 = HATCH
    for x0, x1, a, b in ((-W, W, -H, z0), (-W, W, z1, H), (-W, -0.65, z0, z1), (0.65, W, z0, z1)):
        s.box(((x0 + x1) / 2, roof - 0.05, (a + b) / 2), (x1 - x0, 0.1, b - a), PAINT, steel, BOTH, step=1.2)
        s.solid(((x0 + x1) / 2, roof - 0.08, (a + b) / 2), (x1 - x0, 0.16, b - a))
    for c, size in (((-0.7, roof + 0.03, (z0 + z1) / 2), (0.08, 0.08, z1 - z0 + 0.16)), ((0.7, roof + 0.03, (z0 + z1) / 2), (0.08, 0.08, z1 - z0 + 0.16)), ((0, roof + 0.03, z0 - 0.04), (1.4, 0.08, 0.08)), ((0, roof + 0.03, z1 + 0.04), (1.4, 0.08, 0.08))):
        s.box(c, size, IRON, (0.7, 0.62, 0.56), BOTH)
    s.push(-0.76, roof + 0.06, (z0 + z1) / 2, 0.0, 0.0, 0.22)  # tapa, echada para atrás
    s.box((0, 0.55, 0), (0.05, 1.1, z1 - z0), PAINT, dark, BOTH, step=1.0)
    s.pop()
    s.solid((-0.92, roof + 0.55, (z0 + z1) / 2), (0.3, 1.1, z1 - z0))
    s.tube((0, roof, -3.0), (0, roof + 0.5, -3.0), 0.8, 0.7, sides=14, mat=PAINT, tint=steel)
    s.tube((0.6, roof + 0.3, -3.1), (2.2, roof + 0.5, -3.7), 0.045, sides=8, mat=IRON, tint=(0.4, 0.38, 0.36))
    s.solid((0, roof + 0.25, -3.0), (1.35, 0.5, 1.35))
    # adentro: cajones para salir, mamparo, literas, armero vacío y la mesa de la radio
    for q, h, d in ((1.5, 0.42, 0.5), (2.09, 0.84, 0.66), (2.8, 1.66, 0.74)):
        crate(s, 0.12, q, FL, 0.95, h, d)
    for x0, x1 in ((-W + 0.08, -0.5), (0.52, W - 0.08)):
        s.box(((x0 + x1) / 2, (FL + roof) / 2, -0.9), (x1 - x0, roof - FL - 0.1, 0.07), PAINT, dark, BOTH, step=1.0)
        s.solid(((x0 + x1) / 2, (FL + roof) / 2, -0.9), (x1 - x0, roof - FL, 0.1))
    for y in (FL + 0.42, FL + 1.35):
        s.box((-1.08, y, -2.1), (0.66, 0.07, 1.8), CANVAS, (0.5, 0.48, 0.4), BOTH, step=1.0)
    s.solid((-1.08, FL + 0.7, -2.1), (0.68, 1.42, 1.85))
    for i in range(6):
        s.beam((1.36, FL + 0.1, -1.4 - i * 0.22), (1.3, FL + 1.1, -1.4 - i * 0.22), 0.03, 0.04, DARK, (0.4, 0.34, 0.3), NEAR)
    s.box((1.3, FL + 0.95, -1.95), (0.1, 0.08, 1.4), DARK, None, NEAR)
    s.box((1.1, FL + 0.74, 3.9), (0.62, 0.05, 1.3), PAINT, dark, BOTH)
    s.box((1.18, FL + 0.96, 4.0), (0.4, 0.38, 0.6), PAINT, (0.3, 0.34, 0.28), BOTH)
    s.solid((1.1, FL + 0.55, 3.9), (0.62, 1.1, 1.3))


def flat_wagon(s, L=8.0):
    """Vagón playo con un nido de bolsas de arena."""
    H = L / 2
    s.box((0, 1.05, 0), (2.7, 0.24, L), IRON, (0.45, 0.4, 0.38), BOTH, step=2.0)
    for i in range(round(L / 0.28)):
        s.box((0, 1.2, -H + 0.14 + i * 0.28), (2.74, 0.06, 0.265), WOOD, s.tint(0.15, 0.66), NEAR if i % 2 else BOTH, step=3.0)
    s.solid((0, 1.0, 0), (2.74, 0.46, L))
    for q in (-H + 1.8, H - 1.8):
        bogie(s, q)
        s.solid((0, 0.45, q), (2.0, 0.9, 2.6))
    for q, yaw in ((-H + 0.4, 0.0),):
        sandbags(s, 0, q, 2.4, 4, yaw, 1.23)
    for e in (-1, 1):
        sandbags(s, e * 1.12, -H + 1.9, 2.4, 4, math.pi / 2, 1.23)
    crate(s, 0.7, 0.3, 1.23, 0.8, 0.5, 0.6, 0.2)


def bridge(s):
    """Puente peatonal: escalera a la derecha, un tramo caído sobre la vía y la garita del otro lado."""
    y, z = BR_Y, BR_Z
    x0, x1, half = -11.2, 7.6, 0.95
    lattice = ((6.6, 3), (2.9, 3), (-3.4, 1), (-9.0, 3))
    for x, _ in lattice:
        for e in (-1, 1):
            s.beam((x, 0, z + e * 1.05), (x, y - 0.2, z + e * 0.95), 0.2, 0.2, IRON)
            s.box((x, 0.12, z + e * 1.05), (0.6, 0.3, 0.6), "concrete_worn", None, BOTH)
            s.solid((x, y / 2 - 0.1, z + e), (0.26, y - 0.2, 0.26))
        for a, b in ((0.5, 2.6), (2.6, y - 0.4)):
            s.beam((x, a, z - 1.0), (x, b, z + 1.0), 0.06, 0.06, IRON, lods=NEAR)
            s.beam((x, a, z + 1.0), (x, b, z - 1.0), 0.06, 0.06, IRON, lods=NEAR)
            s.beam((x, b, z - 1.0), (x, b, z + 1.0), 0.09, 0.1, IRON)
    gap = (-2.9, -0.6)
    deck(s, gap[1], x1, z - half, z + half, y, along="z", tint=0.72, lost=(9, 17))
    deck(s, x0, gap[0], z - half, z + half, y, along="z", tint=0.72, lost=(12,))
    for a, b in ((gap[1], x1), (x0, gap[0])):
        for e in (-1, 1):
            q = z + e * (half + 0.04)
            s.beam((a, y - 0.26, q), (b, y - 0.26, q), 0.1, 0.3, IRON)
            n = round((b - a) / 1.45)
            for i in range(n):  # celosía de la baranda
                p, r = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
                s.beam((p, y, q), (r, y + 1.1, q), 0.03, 0.05, IRON, lods=NEAR)
                s.beam((p, y + 1.1, q), (r, y, q), 0.03, 0.05, IRON, lods=NEAR)
    # lo que cuelga y lo que cayó
    for e in (-1, 1):
        s.beam((gap[1], y - 0.26, z + e * 0.98), (gap[1] - 1.1, y - 1.5, z + e * 0.9), 0.1, 0.28, IRON)
    s.beam((-2.6, 0.32, z - 0.6), (-0.4, 0.55, z + 0.8), 0.1, 0.28, IRON)
    for i in range(4):
        s.push(-1.7 + 0.35 * i, 0.4 + 0.03 * i, z + 0.2 * (-1) ** i, 0.3 * i, 0.05, 0.08)
        s.box((0, 0, 0), (0.26, 0.05, 1.8), WOOD, s.tint(0.15, 0.7), NEAR, step=2.0)
        s.pop()
    # escalera: sube hacia el frente por el costado de la vía y dobla en el descanso
    top = z + half
    long = stairs(s, x1 - 0.85, 0, top + 14 * 0.3, y, math.pi, 1.4, tint=(0.66, 0.58, 0.54))
    assert abs(long - 14 * 0.3) < 1e-6
    railing(s, [(x1 - 1.62, y, top + 0.04), (gap[1], y, top + 0.04)])
    railing(s, [(x1, y, top + 0.04), (x1, y, z - half - 0.04), (gap[1], y, z - half - 0.04)])
    railing(s, [(gap[0], y, top + 0.04), (x0, y, top + 0.04)])
    railing(s, [(gap[0], y, z - half - 0.04), (x0, y, z - half - 0.04)])


def signal_box(s):
    """Garita de señales: base de ladrillo tapiada y, arriba, el cuarto vidriado de las palancas."""
    x0, x1, z0, z1, y = -15.4, -11.2, -34.4, -30.4, BR_Y
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    s.box((cx, y / 2 - 0.1, cz), (x1 - x0, y - 0.2, z1 - z0), "brick_red", (0.82, 0.8, 0.78), BOTH, step=1.2)
    s.solid((cx, y / 2, cz), (x1 - x0, y, z1 - z0))
    for a, b in ((x0, z0), (x1, z0), (x0, z1), (x1, z1)):
        s.box((a, y / 2 - 0.1, b), (0.5, y - 0.2, 0.5), "brick_red", (0.68, 0.64, 0.62), BOTH, step=2.0)
    for yy, h, g in ((0.35, 0.7, 0.2), (y - 0.3, 0.24, 0.34)):
        s.box((cx, yy, cz), (x1 - x0 + g, h, z1 - z0 + g), "concrete_worn", (0.7, 0.7, 0.68), BOTH, step=2.0)
    s.box((cx, 1.35, z0 - 0.06), (1.1, 2.1, 0.08), WOOD, (0.6, 0.57, 0.53), BOTH)
    for h, a in ((0.8, 0.1), (1.5, -0.14), (2.0, 0.06)):
        s.push(cx, h, z0 - 0.13, 0, 0, a)
        s.box((0, 0, 0), (1.5, 0.16, 0.04), WOOD, s.tint(0.1, 0.8), NEAR)
        s.pop()
    s.box((cx, y - 0.05, cz), (x1 - x0, 0.1, z1 - z0), WOOD, (0.55, 0.5, 0.46), BOTH, step=1.2)
    # cuarto: antepecho de tablas, ventanas todo alrededor, paso hacia el puente
    lo, hi, eave = y + 0.85, y + 2.15, y + 2.45
    paint = (0.58, 0.60, 0.50)
    mid = BR_Z
    for a, b, holes in (((x0, z0), (x1, z0), 3), ((x1, z1), (x0, z1), 3), ((x0, z1), (x0, z0), 3)):
        d = Vector((b[0] - a[0], 0, b[1] - a[1]))
        L = d.length
        along_x = abs(d.x) > 0.1
        c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        for ya, yb in ((y, lo), (hi, eave)):
            s.box((c[0], (ya + yb) / 2, c[1]), (L, yb - ya, 0.1) if along_x else (0.1, yb - ya, L), WOOD, paint, BOTH, step=1.2)
        s.solid((c[0], (y + lo) / 2, c[1]), (L, lo - y, 0.12) if along_x else (0.12, lo - y, L))
        s.solid((c[0], (hi + eave) / 2, c[1]), (L, eave - hi, 0.12) if along_x else (0.12, eave - hi, L))
        s.solid((c[0], (lo + hi) / 2, c[1]), (L - 0.16, hi - lo, 0.12) if along_x else (0.12, hi - lo, L - 0.16), open=True)
        s.window(a, b, lo, hi, 6, 2, 0.5, WOOD)
    for px, pz in ((x0, z0), (x0, z1)):
        s.solid((px, (lo + hi) / 2, pz), (0.14, hi - lo, 0.14))
    for a, b in ((z0, mid - 0.55), (mid + 0.55, z1)):
        s.box((x1, (y + eave) / 2, (a + b) / 2), (0.1, eave - y, b - a), WOOD, paint, BOTH, step=1.2, solid=True)
    s.box((x1, y + 2.28, mid), (0.1, 0.34, 1.1), WOOD, paint, BOTH, solid=True)
    s.plank_door((x1 - 0.08, mid + 0.52), 1.0, 2.05, math.pi - 0.15, y, solid=True)
    # techo a cuatro aguas con alero
    o, peak = 0.7, eave + 1.5
    ring = [(x0 - o, z0 - o), (x1 + o, z0 - o), (x1 + o, z1 + o), (x0 - o, z1 + o)]
    for i in range(4):
        a, b = ring[i], ring[(i + 1) % 4]
        out = Vector((a[0] + b[0] - 2 * cx, 3.0, a[1] + b[1] - 2 * cz))
        w = 2.6
        s.poly([(a[0], eave - 0.12, a[1]), (b[0], eave - 0.12, b[1]), (cx, peak, cz)], out, [(0, 0), (w, 0), (w / 2, 1.7)], "corrugated_rust", (0.9, 0.86, 0.84))
        s.poly([(a[0], eave - 0.16, a[1]), (b[0], eave - 0.16, b[1]), (cx, peak - 0.05, cz)], -out, [(0, 0), (w, 0), (w / 2, 1.7)], WOOD, (0.6, 0.56, 0.5))
        s.beam((a[0], eave - 0.16, a[1]), (b[0], eave - 0.16, b[1]), 0.05, 0.2, WOOD, (0.7, 0.66, 0.58))
    for k in range(4):
        g = 1 - k / 4.4
        s.solid((cx, eave + 0.05 + k * 0.36, cz), ((x1 - x0 + 1.2) * g, 0.34, (z1 - z0 + 1.2) * g))
    s.tube((cx, peak - 0.1, cz), (cx, peak + 1.6, cz), 0.03, sides=6, mat=IRON)
    s.box((cx + 0.3, peak + 1.35, cz), (0.7, 0.26, 0.03), IRON, (0.8, 0.5, 0.4), BOTH)
    # marco de palancas, mesa del plano, estufa y silla
    s.box((-13.0, y + 0.2, z0 + 0.55), (2.5, 0.4, 0.5), IRON, (0.42, 0.4, 0.4), BOTH, step=1.0)
    for i in range(9):
        t = (0.55, 0.14, 0.12) if i % 3 == 0 else (0.2, 0.3, 0.45) if i % 3 == 1 else (0.7, 0.7, 0.66)
        a = s.rng.choice((-0.22, 0.22, 0.22))
        q = -14.05 + i * 0.26
        s.beam((q, y + 0.4, z0 + 0.55), (q, y + 1.25, z0 + 0.55 + a), 0.035, 0.05, PAINT, t, BOTH)
        s.beam((q, y + 1.25, z0 + 0.55 + a), (q, y + 1.42, z0 + 0.55 + a * 1.2), 0.025, 0.025, IRON, (0.9, 0.85, 0.8), NEAR)
    s.solid((-13.0, y + 0.6, z0 + 0.55), (2.5, 1.2, 0.7))
    s.box((-12.3, y + 0.8, z1 - 0.42), (1.6, 0.06, 0.7), WOOD, None, BOTH)
    for e in (-0.7, 0.7):
        s.box((-12.3 + e, y + 0.39, z1 - 0.42), (0.07, 0.78, 0.6), WOOD, None, NEAR)
    s.box((-12.2, y + 0.835, z1 - 0.44), (0.9, 0.006, 0.5), CANVAS, (0.9, 0.86, 0.7), NEAR)
    s.solid((-12.3, y + 0.42, z1 - 0.42), (1.6, 0.84, 0.7))
    s.lantern(cx, eave - 0.55, cz - 0.2, reach=20.0)
    s.spot((-14.65, y, z1 - 0.95), math.pi / 2, grade=2)


def water_tower(s, cx=-14.5, cz=-15.5):
    """Tanque de agua sobre patas de hierro: escalera en dos tramos y pasarela alrededor."""
    y, h = 6.1, 3.1
    for ex in (-1, 1):
        for ez in (-1, 1):
            s.beam((cx + ex * 2.7, 0, cz + ez * 2.7), (cx + ex * 2.1, y - 0.35, cz + ez * 2.1), 0.24, 0.24, IRON)
            s.box((cx + ex * 2.7, 0.2, cz + ez * 2.7), (0.8, 0.5, 0.8), "concrete_mossy", None, BOTH)
            for k in range(3):
                r = 2.6 - 0.2 * k
                s.solid((cx + ex * r, 1.0 + 1.95 * k, cz + ez * r), (0.34, 2.0, 0.34))
    for a, b, r0, r1 in ((0.5, 3.0, 2.65, 2.4), (3.0, y - 0.4, 2.4, 2.12)):
        for e in (-1, 1):
            for f in (-1, 1):
                s.beam((cx - f * r0, a, cz + e * r0), (cx + f * r1, b, cz + e * r1), 0.07, 0.07, IRON, lods=BOTH if f > 0 else NEAR)
                s.beam((cx + e * r0, a, cz - f * r0), (cx + e * r1, b, cz + f * r1), 0.07, 0.07, IRON, lods=BOTH if f > 0 else NEAR)
            s.beam((cx - r1, b, cz + e * r1), (cx + r1, b, cz + e * r1), 0.14, 0.18, IRON)
            s.beam((cx + e * r1, b, cz - r1), (cx + e * r1, b, cz + r1), 0.14, 0.18, IRON)
    deck(s, cx - h, cx + h, cz - h, cz + h, y, tint=0.66, along="x")
    for k in range(4):
        q = -1.5 + k
        s.box((cx + q, y + 0.08, cz), (0.2, 0.16, 2 * math.sqrt(1.9 ** 2 - q * q)), DARK, None, NEAR, step=4.0)
    s.tube((cx, y + 0.16, cz), (cx, y + 3.5, cz), 1.95, sides=28, mat=IRON, tint=(0.95, 0.8, 0.72), caps=False, rows=4)
    s.tube((cx, y + 0.16, cz), (cx, y + 0.18, cz), 1.95, sides=20, mat=IRON)
    s.tube((cx, y + 3.5, cz), (cx, y + 4.35, cz), 2.12, 0.12, sides=28, mat="corrugated_rust", tint=(0.9, 0.82, 0.78))
    for k in range(5):
        q = y + 0.4 + k * 0.72
        s.tube((cx, q, cz), (cx, q + 0.06, cz), 1.968, sides=28, mat=IRON, tint=(0.6, 0.5, 0.46), caps=False, lods=NEAR)
    for r, half in ((0.0, 1.94), (math.pi / 4, 1.94)):
        s.solid((cx, y + 2.0, cz), (half * 1.42, 3.8, half * 1.42), r)
    # cañería: baja por el medio y sale el brazo que cargaba las locomotoras
    s.tube((cx, 0, cz), (cx, y, cz), 0.2, sides=12, mat=IRON)
    s.solid((cx, y / 2, cz), (0.42, y, 0.42))
    s.tube((cx, 3.6, cz), (cx - 5.2, 3.6, cz + 0.6), 0.13, sides=10, mat=IRON)
    s.tube((cx - 5.2, 3.72, cz + 0.6), (cx - 5.2, 2.5, cz + 0.6), 0.15, 0.2, sides=10, mat=CANVAS, tint=(0.4, 0.36, 0.3))
    # escalera
    X, run = cx + h + 0.68, 0.3
    low = stairs(s, X, 0, cz + 4.9, 3.05, math.pi, 1.15)
    m = cz + 4.9 - low
    deck(s, X - 0.62, X + 0.62, m - 1.2, m, 3.05, along="x", tint=0.66)
    high = stairs(s, X, 3.05, m - 1.2, 3.05, math.pi, 1.15)
    e = m - 1.2 - high
    deck(s, X - 0.62, X + 0.62, e - 1.2, e, y, along="x", tint=0.66)
    for px, pz, py in ((X + 0.55, m - 0.1, 3.0), (X + 0.55, m - 1.1, 3.0), (X + 0.55, e - 0.1, 6.0), (X + 0.55, e - 1.1, 6.0)):
        s.beam((px, 0, pz), (px, py - 0.1, pz), 0.12, 0.12, IRON)
        s.solid((px, py / 2, pz), (0.14, py, 0.14))
    railing(s, [(X + 0.64, 3.05, m), (X + 0.64, 3.05, m - 1.2)])
    railing(s, [(X - 0.64, 3.05, m), (X - 0.64, 3.05, m - 1.2)])
    railing(s, [(X + 0.64, y, e), (X + 0.64, y, e - 1.2), (X - 0.62, y, e - 1.2)])
    left, back, front = cx - h, cz + h, cz - h
    side = cx + h
    # deja libre el paso del descanso
    railing(s, [(side, y, e - 1.2), (side, y, front), (left, y, front), (left, y, back), (side, y, back), (side, y, e)]) if e - 1.2 > front else railing(s, [(side - 0.02, y, front), (left, y, front), (left, y, back), (side, y, back), (side, y, e)])
    s.spot((left + 0.72, y, back - 0.62), 0.0, grade=1)
    s.lantern(side - 0.4, y + 2.4, back - 0.4, (-1.36, -1.36), reach=18.0)


def steam_engine(s):
    """Locomotora a vapor a medio desarmar, con la trompa hacia −z."""
    black = (0.30, 0.29, 0.28)
    s.box((0, 0.98, 0), (1.3, 0.34, 9.0), IRON, (0.42, 0.38, 0.36), BOTH, step=2.0)
    s.box((0, 1.24, -0.6), (2.6, 0.08, 7.8), IRON, (0.6, 0.52, 0.48), BOTH, step=2.0)
    s.solid((0, 0.75, 0), (2.4, 1.06, 9.0))
    s.tube((0, 2.15, -2.9), (0, 2.15, 1.7), 0.8, sides=22, mat=IRON, tint=(0.6, 0.5, 0.46), rows=3)
    s.tube((0, 2.15, -4.3), (0, 2.15, -2.9), 0.86, sides=22, mat=PAINT, tint=black, rows=1)
    s.tube((0, 2.15, -4.38), (0, 2.15, -4.3), 0.62, 0.7, sides=18, mat=IRON, tint=(0.5, 0.45, 0.42))
    s.tube((0, 2.15, -4.44), (0, 2.15, -4.36), 0.1, sides=8, mat=IRON, lods=NEAR)
    for q in (-2.2, -1.0, 0.2, 1.3):
        s.tube((0, 2.15, q - 0.03), (0, 2.15, q + 0.03), 0.83, sides=22, mat=IRON, tint=(0.8, 0.64, 0.5), caps=False, lods=NEAR)
    s.tube((0, 2.9, -3.6), (0, 3.85, -3.6), 0.2, 0.26, sides=14, mat=IRON, tint=black)
    s.tube((0, 3.85, -3.6), (0, 3.98, -3.6), 0.34, 0.3, sides=14, mat=IRON, tint=(0.6, 0.5, 0.46))
    s.tube((0, 2.85, -1.6), (0, 3.4, -1.6), 0.36, 0.22, sides=14, mat=IRON, tint=(0.75, 0.55, 0.36))
    s.tube((0, 2.85, 0.3), (0, 3.25, 0.3), 0.25, 0.2, sides=12, mat=IRON)
    s.solid((0, 2.15, -1.3), (1.6, 1.7, 6.0))
    for e in (-1, 1):
        for i, q in enumerate((-1.9, -0.35, 1.2)):
            if e > 0 and i == 1:
                continue  # rueda sacada, apoyada contra la pared
            s.tube((e * 0.68, 0.98, q), (e * 0.8, 0.98, q), 0.64, sides=20, mat=IRON, tint=(0.62, 0.5, 0.45))
            for k in range(5):
                a = k * math.pi / 5
                d = Vector((0, math.sin(a), math.cos(a))) * 0.56
                s.beam(Vector((e * 0.82, 0.98, q)) - d, Vector((e * 0.82, 0.98, q)) + d, 0.03, 0.07, IRON, (0.4, 0.35, 0.33), NEAR)
        for q in (-3.9, -3.1):
            s.tube((e * 0.68, 0.72, q), (e * 0.78, 0.72, q), 0.36, sides=14, mat=IRON, tint=(0.62, 0.5, 0.45))
        s.beam((e * 0.9, 0.86, -3.3), (e * 0.9, 0.86, 1.3), 0.06, 0.12, IRON, (0.75, 0.68, 0.62), BOTH)
        s.tube((e * 0.98, 1.0, -3.7), (e * 0.98, 1.0, -2.7), 0.27, sides=12, mat=IRON, tint=(0.55, 0.45, 0.42))
        s.tube((e * 0.85, 1.05, -4.5), (e * 0.85, 1.05, -4.85), 0.11, sides=8, mat=IRON)
        s.box((e * 1.22, 2.0, 2.5), (0.07, 1.5, 1.7), PAINT, black, BOTH, step=1.0)
        s.box((e * 1.22, 3.35, 2.5), (0.07, 0.35, 1.7), PAINT, black, BOTH, step=1.0)
        s.solid((e * 1.22, 2.0, 2.5), (0.1, 1.5, 1.7))
    s.box((0, 2.2, 1.7), (2.5, 2.0, 0.1), PAINT, black, BOTH, step=1.0, solid=True)
    s.box((0, 3.6, 2.5), (2.8, 0.08, 2.1), PAINT, black, BOTH, step=1.0, solid=True)
    s.box((0, 1.05, -4.45), (2.4, 0.34, 0.14), PAINT, (0.5, 0.16, 0.13), BOTH)
    s.box((0, 1.6, 2.15), (0.9, 0.7, 0.8), IRON, (0.36, 0.32, 0.3), BOTH, solid=True)


def engine_shed(s):
    """Depósito de locomotoras: la vapor adentro, un entrepiso con escalera y otro al que se cruza por la viga del puente grúa."""
    x0, x1, z0, z1, eave, ridge = -30.0, -16.0, -5.0, 15.0, 6.2, 8.8
    mx = (x0 + x1) / 2
    s.chunk("c17")
    top = lambda t: ridge - abs(t - 0.5) * 2 * (ridge - eave)
    gate = (4.4, 0, 9.6, 4.9)
    s.sheet_wall((x0, z0), (x1, z0), 0.5, 0, [gate, (1.4, 1.9, 3.2, 3.6), (10.8, 1.9, 12.6, 3.6)], rust=0.55, top=top)
    s.sheet_wall((x1, z1), (x0, z1), 0.5, 0, [(1.2, 0, 2.6, 2.3), (4.4, 2.2, 6.4, 4.2), (7.6, 2.2, 9.6, 4.2)], rust=0.6, top=top)
    side = [(1.6 + i * 3.6, 2.6, 4.0 + i * 3.6, 4.6) for i in range(5)]
    s.sheet_wall((x1, z0), (x1, z1), 0.5, eave, side, rust=0.5)
    s.sheet_wall((x0, z1), (x0, z0), 0.5, eave, side, rust=0.6)
    for a in (1.4, 10.8):
        s.window((x0 + a, z0), (x0 + a + 1.8, z0), 1.9, 3.6, 4, 3, 0.6, IRON)
    for a in (4.4, 7.6):
        s.window((x1 - a, z1), (x1 - a - 2.0, z1), 2.2, 4.2, 4, 4, 0.6, IRON)
    for h in side:
        s.window((x1, z0 + h[0]), (x1, z0 + h[2]), h[1], h[3], 5, 4, 0.6, IRON)
        s.window((x0, z1 - h[0]), (x0, z1 - h[2]), h[1], h[3], 5, 4, 0.6, IRON)
    for a, b, z in ((x0, x0 + 4.4, z0), (x0 + 9.6, x1, z0), (x0, x1 - 2.6, z1), (x1 - 1.2, x1, z1)):
        s.box(((a + b) / 2, 0.28, z), (b - a, 0.62, 0.3), "brick_red", (0.75, 0.72, 0.7), BOTH, step=1.6, solid=True)
    for x in (x0, x1):
        s.box((x, 0.28, (z0 + z1) / 2), (0.3, 0.62, z1 - z0), "brick_red", (0.75, 0.72, 0.7), BOTH, step=1.6, solid=True)
    # frontones por arriba del choque de la pared
    for z in (z0, z1):
        for k in range(3):
            g = 1 - (k + 0.5) / 3
            s.solid((mx, eave + (k + 0.5) * (ridge - eave) / 3, z), ((x1 - x0) * g, (ridge - eave) / 3, 0.18))
    # portón de dos hojas, una caída
    for i in range(3):
        s.sheet((x0 + 4.2 - i * 0.86, 0.12, z0 - 0.14), (-0.86, 0, 0), (0, 4.7, 0), s.pick_sheet(0.5))
    for y in (0.4, 2.4, 4.6):
        s.box((x0 + 2.95, y, z0 - 0.18), (2.55, 0.12, 0.05), DARK, None, BOTH)
    s.solid((x0 + 2.95, 2.45, z0 - 0.16), (2.6, 4.7, 0.1))
    s.beam((x0 + 1.4, 5.0, z0 - 0.16), (x1 - 1.4, 5.0, z0 - 0.16), 0.06, 0.12, IRON)
    s.push(x1 - 3.0, 0.1, z0 - 2.0, 0.25, 0.06)
    for i in range(3):
        s.sheet((-1.3 + i * 0.86, 0.02, -2.2), (0.86, 0, 0), (0, 0.0, 4.6), s.pick_sheet(0.5))
    s.pop()
    s.chunk("c18")
    for e in (-1, 1):
        s.sheet_roof((mx, ridge + 0.12, z0 - 0.5), (0, 0, z1 - z0 + 1.0), (e * 7.6, (eave - ridge) * 7.6 / 7.0, 0), length=2.6, missing=0.05, rust=0.62, skip=((8, 1), (9, 1), (8, 2)) if e < 0 else ((17, 0),))
        slope_roof(s, mx + e * 7.6, mx, z0 - 0.5, z1 + 0.5, eave - 0.1, ridge + 0.1, "x", 7)
    s.beam((mx, ridge + 0.16, z0 - 0.5), (mx, ridge + 0.16, z1 + 0.5), 0.4, 0.05, IRON)
    for i in range(6):
        truss(s, x0 + 0.1, x1 - 0.1, z0 + 0.3 + i * (z1 - z0 - 0.6) / 5, eave - 0.05, ridge - eave - 0.05)
    for e in (-1, 1):
        for k in range(4):
            t = 0.1 + k * 0.28
            s.beam((mx + e * 7 * t, ridge - (ridge - eave) * t + 0.02, z0 - 0.3), (mx + e * 7 * t, ridge - (ridge - eave) * t + 0.02, z1 + 0.3), 0.08, 0.1, DARK, lods=NEAR)
    for q in (1.0, 9.0):  # sombreretes del humo
        s.tube((mx, ridge - 0.2, q), (mx, ridge + 1.1, q), 0.38, sides=12, mat=IRON)
        s.tube((mx, ridge + 1.25, q), (mx, ridge + 1.6, q), 0.7, 0.06, sides=12, mat=IRON)
    s.box((mx, 0.03, (z0 + z1) / 2), (x1 - x0 - 0.3, 0.12, z1 - z0 - 0.3), "concrete_worn", (0.5, 0.49, 0.47), BOTH, step=1.6, skip=("-y",))
    s.solid((mx, -0.05, (z0 + z1) / 2), (x1 - x0, 0.28, z1 - z0))
    s.chunk("c19")
    s.push(mx, 0.02, 6.0)
    steam_engine(s)
    s.pop()
    # rueda suelta, banco de trabajo, fragua y tambores
    s.push(-17.0, 0.7, 7.2, 0.0, 0.0, 0.2)
    s.tube((0, 0, 0), (0.12, 0, 0), 0.64, sides=20, mat=IRON, tint=(0.62, 0.5, 0.45))
    s.pop()
    s.solid((-17.0, 0.7, 7.2), (0.4, 1.3, 1.3))
    s.box((-16.7, 0.95, 1.2), (0.9, 0.08, 3.2), DARK, None, BOTH)
    s.box((-16.7, 0.5, 1.2), (0.8, 0.8, 2.9), WOOD, (0.5, 0.46, 0.42), BOTH, step=1.4)
    s.solid((-16.7, 0.55, 1.2), (0.9, 0.95, 3.2))
    s.box((-16.75, 1.12, 0.4), (0.24, 0.26, 0.4), IRON, (0.4, 0.4, 0.42), NEAR)
    for i in range(7):
        s.beam((-16.22, 1.7, -0.1 + i * 0.4), (-16.22, 2.1 + 0.1 * (i % 3), -0.1 + i * 0.4), 0.03, 0.05, IRON, lods=NEAR)
    for x, z, lie in ((-17.0, -3.6, None), (-17.7, -3.9, None), (-28.9, 13.6, None), (-28.2, 13.9, 0.4)):
        s.drum(x, z, 0.09, lie, IRON)
    # entrepiso izquierdo con escalera y el derecho, sin ninguna
    y = 3.5
    deck(s, x0 + 0.12, x0 + 2.9, 3.2, 14.8, y, tint=0.7, along="z")
    deck(s, x1 - 2.6, x1 - 0.12, 8.2, 14.8, y, tint=0.7, along="z")
    for x, zs in ((x0 + 2.75, (3.4, 7.2, 11.0, 14.6)), (x1 - 2.45, (8.4, 11.4, 14.6))):
        for z in zs:
            s.beam((x, 0.05, z), (x, y - 0.2, z), 0.17, 0.17, DARK)
            s.solid((x, y / 2, z), (0.2, y - 0.2, 0.2))
        s.beam((x, y - 0.3, zs[0] - 0.2), (x, y - 0.3, zs[-1] + 0.15), 0.14, 0.22, DARK)
    stairs(s, x0 + 0.82, 0.09, 3.2 - 9 * 0.3, y - 0.09, 0.0, 1.2, mat=WOOD, side=DARK, rails=(False, True))
    # viga del puente grúa: el único paso, de medio metro
    q = 12.2
    s.box((mx, y - 0.02, q), (x1 - x0 - 5.3, 0.06, 0.5), IRON, (0.75, 0.62, 0.56), BOTH, step=1.5)
    s.box((mx, y - 0.24, q), (x1 - x0 - 0.3, 0.4, 0.09), IRON, (0.75, 0.62, 0.56), BOTH, step=1.5)
    s.box((mx, y - 0.45, q), (x1 - x0 - 0.3, 0.05, 0.4), IRON, (0.75, 0.62, 0.56), BOTH, step=1.5)
    s.solid((mx, y - 0.22, q), (x1 - x0 - 5.3, 0.46, 0.5))
    s.box((mx + 1.9, y - 0.62, q), (0.6, 0.3, 0.5), IRON, (0.8, 0.6, 0.3), BOTH)
    s.tube((mx + 1.9, y - 0.7, q), (mx + 1.9, 1.7, q), 0.02, sides=5, mat=IRON, lods=NEAR)
    railing(s, [(x0 + 2.9, y, 3.2), (x0 + 2.9, y, q - 0.55)], mat=DARK)
    railing(s, [(x0 + 2.9, y, q + 0.55), (x0 + 2.9, y, 14.8)], mat=DARK)
    railing(s, [(x0 + 1.5, y, 3.2), (x0 + 2.9, y, 3.2)], mat=DARK)
    railing(s, [(x1 - 2.6, y, q - 0.55), (x1 - 2.6, y, 8.2), (x1 - 0.2, y, 8.2)], mat=DARK)
    crate(s, x0 + 0.7, 13.9, y, 1.0, 0.8, 0.8, 0.1)
    crate(s, x0 + 0.65, 12.9, y, 0.8, 0.6, 0.7, -0.1)
    for i in range(3):
        s.box((x0 + 0.4, y + 0.5 + i * 0.5, 8.5), (0.5, 0.04, 2.4), WOOD, None, BOTH, step=2.0)
    s.solid((x0 + 0.4, y + 0.8, 8.5), (0.55, 1.6, 2.4))
    s.spot((x1 - 0.75, y, 14.1), math.pi / 2, grade=1)


def goods_shed(s):
    """Galpón de cargas: portones abiertos hacia el andén y un altillo al que se trepa por la estiba."""
    x0, x1, z0, z1, eave, ridge = 19.5, 30.5, -1.0, 14.0, 5.6, 7.9
    mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
    s.chunk("c20")
    top = lambda t: ridge - abs(t - 0.5) * 2 * (ridge - eave)
    s.sheet_wall((x0, z0), (x1, z0), 0.4, 0, [(1.3, 0, 4.1, 3.4), (7.0, 2.6, 9.4, 4.4)], rust=0.4, top=top)
    s.sheet_wall((x1, z1), (x0, z1), 0.4, 0, [(6.6, 0, 9.4, 3.4)], rust=0.5, top=top)
    s.sheet_wall((x1, z0), (x1, z1), 0.4, eave, [(2.0, 2.4, 4.4, 4.2), (9.0, 2.4, 11.4, 4.2)], rust=0.45)
    s.sheet_wall((x0, z1), (x0, z0), 0.4, eave, [(2.6, 0, 6.0, 3.6), (9.0, 0, 12.4, 3.6)], rust=0.35)
    s.window((x0 + 7.0, z0), (x0 + 9.4, z0), 2.6, 4.4, 5, 3, 0.5, IRON)
    for a in (2.0, 9.0):
        s.window((x1, z0 + a), (x1, z0 + a + 2.4), 2.4, 4.2, 5, 3, 0.5, IRON)
    for z in (z0, z1):
        for k in range(3):
            g = 1 - (k + 0.5) / 3
            s.solid((mx, eave + (k + 0.5) * (ridge - eave) / 3, z), ((x1 - x0) * g, (ridge - eave) / 3, 0.18))
    for e in (-1, 1):
        s.sheet_roof((mx, ridge + 0.12, z0 - 0.5), (0, 0, z1 - z0 + 1.0), (e * 6.2, (eave - ridge) * 6.2 / 5.5, 0), length=2.4, missing=0.04, rust=0.5)
        slope_roof(s, mx + e * 6.2, mx, z0 - 0.5, z1 + 0.5, eave - 0.1, ridge + 0.1, "x", 7)
    s.beam((mx, ridge + 0.16, z0 - 0.5), (mx, ridge + 0.16, z1 + 0.5), 0.4, 0.05, IRON)
    for i in range(5):
        truss(s, x0 + 0.1, x1 - 0.1, z0 + 0.3 + i * (z1 - z0 - 0.6) / 4, eave - 0.05, ridge - eave - 0.05)
    for a, b, c, d in ((x0, x0 + 1.3, z0, z0), (x0 + 4.1, x1, z0, z0), (x0, x0 + 1.6, z1, z1), (x1 - 6.6, x1, z1, z1), (x1, x1, z0, z1), (x0, x0, z0, z1 - 12.4), (x0, x0, z1 - 9.0, z1 - 6.0), (x0, x0, z1 - 2.6, z1)):
        s.box(((a + b) / 2, 0.24, (c + d) / 2), (max(b - a, 0.28), 0.5, max(d - c, 0.28)), "concrete_mossy", (0.7, 0.7, 0.68), BOTH, step=1.8, solid=True)
    # portón corrido y alero sobre la entrada del andén
    for i in range(3):
        s.sheet((x0 - 0.16, 0.12, z1 - 6.1 - i * 0.86), (0, 0, -0.86), (0, 3.5, 0), s.pick_sheet(0.4))
    s.solid((x0 - 0.16, 1.85, z1 - 7.4), (0.1, 3.6, 2.6))
    s.beam((x0 - 0.18, 3.75, z0 + 0.8), (x0 - 0.18, 3.75, z1 - 0.8), 0.05, 0.12, IRON)
    s.box((mx, 0.02, mz), (x1 - x0 - 0.2, 0.16, z1 - z0 - 0.2), "concrete_worn", (0.52, 0.5, 0.47), BOTH, step=1.6, skip=("-y",))
    s.solid((mx, -0.05, mz), (x1 - x0, 0.3, z1 - z0))
    s.chunk("c21")
    f, y = 0.1, 3.55
    deck(s, x1 - 4.2, x1 - 0.12, 6.4, z1 - 0.12, y, tint=0.72, along="x")
    for x, z in ((x1 - 4.1, 6.5), (x1 - 4.1, 10.0), (x1 - 4.1, 13.6), (x1 - 0.3, 6.5)):
        s.beam((x, f, z), (x, y - 0.2, z), 0.18, 0.18, DARK)
        s.solid((x, y / 2, z), (0.2, y - 0.2, 0.2))
    s.beam((x1 - 4.1, y - 0.3, 6.4), (x1 - 4.1, y - 0.3, z1 - 0.1), 0.14, 0.24, DARK)
    # estiba: 0,9 / 1,8 / 2,65 y de ahí al altillo
    for x, z, h, w, d in ((x1 - 5.6, 3.6, 0.9, 1.3, 1.3), (x1 - 4.2, 3.6, 1.8, 1.3, 1.3), (x1 - 2.8, 3.6, 1.8, 1.3, 1.3), (x1 - 2.6, 5.2, 2.7, 1.5, 1.4)):
        k = round(h / 0.9)
        for i in range(k):
            crate(s, x, z, f + i * h / k, w, h / k, d, s.rng.uniform(-0.02, 0.02), tint=s.rng.uniform(0.75, 1.0))
    railing(s, [(x1 - 4.2, y, 6.4), (x1 - 4.2, y, z1 - 0.15)], mat=DARK)
    railing(s, [(x1 - 4.2, y, 6.4), (x1 - 3.5, y, 6.4)], mat=DARK)
    # bultos con lona, bolsas, balanza
    for x, z, w, h, d, a in ((x0 + 4.0, 6.8, 1.6, 1.2, 1.2, 0.06), (x0 + 5.0, 9.6, 1.2, 0.95, 1.9, -0.05)):
        s.push(x, f, z, a)
        s.box((0, h / 2, 0), (w, h, d), CANVAS, s.rng.choice((OLIVE, (0.5, 0.46, 0.36))), BOTH, step=0.6, solid=True)
        for e in (-0.3, 0.3):
            s.box((e * w, h / 2, 0), (0.03, h + 0.02, d + 0.02), DARK, None, NEAR)
        s.pop()
    for r in range(3):
        for i in range(4 - r):
            for k in range(2):
                bag(s, x0 + 1.0 + k * 0.5, f + r * 0.2, 5.6 + i * 0.6 + r * 0.3, 0.0, None, CANVAS, 0.5, 0.56, 0.22)
    s.solid((x0 + 1.25, f + 0.3, 6.5), (1.0, 0.6, 2.4))
    crate(s, x1 - 1.0, 12.9, y, 0.9, 0.75, 0.75, 0.15)
    s.spot((x1 - 0.95, y, 11.6), math.pi / 2, grade=1)


def camp(s):
    """El puesto que ordenaba la evacuación: carpas, parapeto, camión y las valijas que quedaron en la fila."""
    s.chunk("c22")
    tent(s, 17.5, -17.0, math.pi * 0.62, 4.0, 5.5, torn=((1, 1),))
    tent(s, 27.5, -14.5, math.pi * 0.55, 4.0, 5.0, tint=(0.52, 0.50, 0.40), torn=((-1, 2),))
    s.push(17.5, 0, -17.0, math.pi * 0.62)
    for x, z in ((-1.4, 1.2), (1.4, 1.2), (1.4, -1.1)):
        cot(s, x, z)
    s.pop()
    s.push(27.5, 0, -14.5, math.pi * 0.55)
    s.box((1.35, 0.76, 0.6), (0.8, 0.05, 2.0), WOOD, None, BOTH, step=2.0)
    s.solid((1.35, 0.4, 0.6), (0.8, 0.78, 2.0))
    s.box((1.35, 0.95, 0.2), (0.45, 0.34, 0.5), PAINT, OLIVE, BOTH)
    cot(s, -1.4, 1.0)
    s.pop()
    truck(s, 24.5, -22.5, -2.2, OLIVE, long=5.4, kind="army", ramp=2)
    sandbags(s, 10.4, -29.2, 4.2, 5, 0.25)
    sandbags(s, 13.6, -27.4, 2.6, 5, -0.9)
    sandbags(s, 11.0, -18.2, 3.0, 4, 1.35)
    # vallas de la fila y valijas
    for i in range(5):
        x, z = 9.4 + 0.2 * i, -26.0 + i * 2.7
        s.push(x + s.rng.uniform(-0.2, 0.2), 0, z, math.pi / 2 + s.rng.uniform(-0.15, 0.15), -1.45 if i == 2 else 0.0)
        for e in (-1.0, 1.0):
            s.beam((e, 0, 0), (e, 1.1, 0), 0.05, 0.05, IRON)
            s.beam((e, 0.03, -0.35), (e, 0.03, 0.35), 0.05, 0.05, IRON)
        for y in (0.3, 1.08):
            s.beam((-1.0, y, 0), (1.0, y, 0), 0.045, 0.045, IRON)
        for k in range(9):
            s.beam((-0.8 + k * 0.2, 0.3, 0), (-0.8 + k * 0.2, 1.08, 0), 0.016, 0.016, IRON, lods=NEAR)
        if i != 2:
            s.solid((0, 0.55, 0), (2.05, 1.1, 0.12), open=True)
        s.pop()
    for x, z, a, flat in ((8.2, -24.4, 0.4, False), (8.6, -23.4, 1.9, True), (7.9, -20.6, 0.2, False), (8.5, -18.7, 2.4, True), (8.1, -17.9, 1.0, False), (7.2, -15.2, 0.7, True), (-3.6, -9.5, 0.3, True), (-3.4, -8.6, 1.7, False), (-3.7, -3.0, 0.9, True),
                          (-3.5, 4.4, 2.0, False), (-3.8, 5.3, 0.2, True), (-8.6, -4.2, 0.5, True), (-8.9, 9.6, 1.1, False), (-3.4, 12.6, 0.4, True)):
        suitcase(s, x, 0.01, z, a, flat, s.rng.uniform(0.9, 1.2))
    lamp_post(s, 9.0, -12.6, 4.8)
    for x, z, w, h, a in ((14.6, -21.6, 1.0, 0.7, 0.3), (15.5, -22.3, 0.8, 0.6, 1.2), (14.9, -21.7, 0.7, 0.55, 0.0)):
        crate(s, x, z, 0.7 if h == 0.55 else 0, w, h, w * 0.8, a)


def poles(s):
    """Línea del telégrafo por el borde de la vía, con los hilos cortados en un tramo."""
    s.chunk("c23")
    at = [(9.6, -36.6), (14.0, 22.0), (12.4, 34.0)]
    for i, (x, z) in enumerate(at):
        lean = s.rng.uniform(-0.02, 0.02)
        s.push(x, 0, z, 0.0, lean, lean)
        s.tube((0, -0.3, 0), (0, 7.4, 0), 0.13, 0.09, sides=8, mat="bark_log")
        for y in (6.6, 7.0):
            s.box((0, y, 0), (1.7, 0.1, 0.09), WOOD, None, BOTH)
            for e in (-0.7, -0.35, 0.35, 0.7):
                s.tube((e, y + 0.05, 0), (e, y + 0.17, 0), 0.035, sides=6, mat="glass_dirty", lods=NEAR)
        s.pop()
        s.solid((x, 3.6, z), (0.28, 7.2, 0.28))
    (xa, za), (xb, zb) = at[1], at[2]
    for e in (-0.7, 0.7):
        prev = None
        for k in range(9):
            t = k / 8
            p = Vector((xa + (xb - xa) * t + e, 7.1 - 3.2 * t * (1 - t), za + (zb - za) * t))
            if prev:
                s.beam(prev, p, 0.012, 0.012, DARK, (0.3, 0.3, 0.3), NEAR)
            prev = p
    # reloj del andén, parado a las cuatro y diez
    x, z = 2.35, 9.5
    s.tube((x, 0.75, z), (x, 3.5, z), 0.07, 0.055, sides=10, mat=IRON, tint=(0.4, 0.42, 0.4))
    s.tube((x, 0.75, z), (x, 1.05, z), 0.14, 0.09, sides=10, mat=IRON, tint=(0.4, 0.42, 0.4))
    s.tube((x - 0.12, 3.8, z), (x + 0.12, 3.8, z), 0.4, sides=22, mat=IRON, tint=(0.34, 0.36, 0.35))
    for e in (-1, 1):
        s.tube((x + e * 0.121, 3.8, z), (x + e * 0.128, 3.8, z), 0.34, sides=22, mat=PAINT, tint=(1.0, 0.97, 0.88))
        for a, l, w in ((2.18, 0.2, 0.04), (1.05, 0.29, 0.028)):
            d = Vector((0, math.cos(a), math.sin(a) * e))
            s.beam(Vector((x + e * 0.14, 3.8, z)) - d * 0.04, Vector((x + e * 0.14, 3.8, z)) + d * l, 0.01, w, DARK, (0.1, 0.1, 0.1), BOTH)
        for k in range(12):
            d = Vector((0, math.cos(k * math.pi / 6), math.sin(k * math.pi / 6)))
            s.beam(Vector((x + e * 0.133, 3.8, z)) + d * 0.27, Vector((x + e * 0.133, 3.8, z)) + d * 0.32, 0.008, 0.02, DARK, (0.1, 0.1, 0.1), NEAR)
    s.solid((x, 2.2, z), (0.18, 2.9, 0.18))



def station_life(s):
    """Carteles de la estación, faroles del andén, bancos, equipaje y depósito del patio."""
    rng = s.rng
    FLOOR = 0.75
    # Cartel principal en la pared del edificio, frente al andén, y otro de cargas en el galpón.
    s.chunk("c24")
    s.push(1.94, 2.86, 0.35, math.pi / 2)
    s.box((0, 0, 0), (2.75, 0.44, 0.05), PAINT, (0.16, 0.32, 0.42), BOTH, step=0.9)
    s.box((0, 0.235, 0), (2.84, 0.07, 0.06), PAINT, MAROON, BOTH, step=1.4)
    s.box((0, -0.235, 0), (2.84, 0.07, 0.06), PAINT, MAROON, BOTH, step=1.4)
    letters(s, "ESTACION", (0, 0, -0.042), 0.29, wide=0.19, thick=0.17, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.012, lods=BOTH)
    for e in (-1, 1):
        s.beam((e * 1.25, 0.28, 0.03), (e * 1.25, 0.95, 0.03), 0.028, 0.028, IRON, (0.46, 0.42, 0.38), lods=NEAR)
        s.tube((e * 1.25, 0.15, 0.02), (e * 1.25, 0.15, 0.07), 0.03, sides=7, mat=IRON, tint=(0.5, 0.46, 0.42), lods=NEAR)
        s.tube((e * 1.25, -0.15, 0.02), (e * 1.25, -0.15, 0.07), 0.03, sides=7, mat=IRON, tint=(0.5, 0.46, 0.42), lods=NEAR)
    s.pop()
    s.push(19.43, 4.45, 6.7, math.pi / 2)
    s.box((0, 0, 0), (2.5, 0.46, 0.05), PAINT, (0.62, 0.20, 0.14), BOTH, step=0.9)
    s.box((0, 0.26, 0), (2.6, 0.07, 0.06), PAINT, CREAM, BOTH, step=1.4)
    s.box((0, -0.26, 0), (2.6, 0.07, 0.06), PAINT, CREAM, BOTH, step=1.4)
    letters(s, "CARGAS", (0, 0, -0.04), 0.32, wide=0.215, thick=0.17, mat="whitewash", tint=(0.94, 0.90, 0.78), deep=0.012, lods=BOTH)
    s.pop()
    # Faroles del andén: cuatro postes de hierro con brazo hacia la vía.
    s.chunk("c25")
    for z in (-9.55, -3.7, 3.8, 7.9):
        x = 2.0
        s.box((x, FLOOR + 0.13, z), (0.30, 0.26, 0.30), "concrete_mossy", s.tint(0.06, 0.86), BOTH, step=0.5)
        s.tube((x, FLOOR + 0.15, z), (x, FLOOR + 3.55, z), 0.070, 0.048, sides=10, mat=IRON, tint=(0.42, 0.40, 0.36), rows=2)
        s.beam((x, FLOOR + 3.46, z), (x + 0.46, FLOOR + 3.5, z), 0.045, 0.045, IRON, (0.42, 0.40, 0.36))
        s.beam((x, FLOOR + 2.95, z), (x + 0.34, FLOOR + 3.44, z), 0.024, 0.024, IRON, (0.42, 0.40, 0.36), lods=NEAR)
        s.lantern(x + 0.46, FLOOR + 3.36, z, arm=(-0.46, 0.0), reach=13.0)
        s.solid((x, FLOOR + 0.4, z), (0.30, 0.8, 0.30))
    # Banco de listones contra la pared, a la vista del andén.
    s.chunk("c26")
    for zc in (-3.85, 5.15):
        x = 4.86
        for dz in (-0.76, 0.0, 0.76):
            s.box((x, FLOOR + 0.46, zc + dz), (0.46, 0.055, 0.17), "planks_weathered", s.tint(0.12, 0.86), NEAR)
            s.box((x + 0.21, FLOOR + 0.74, zc + dz), (0.055, 0.17, 0.12), "planks_weathered", s.tint(0.12, 0.82), NEAR)
            s.beam((x - 0.16, FLOOR, zc + dz), (x - 0.16, FLOOR + 0.44, zc + dz), 0.09, 0.055, IRON, (0.36, 0.34, 0.32), lods=NEAR)
            s.beam((x + 0.18, FLOOR, zc + dz), (x + 0.18, FLOOR + 0.86, zc + dz), 0.09, 0.055, IRON, (0.36, 0.34, 0.32), lods=NEAR)
        s.beam((x, FLOOR + 0.53, zc - 0.84), (x, FLOOR + 0.53, zc + 0.84), 0.05, 0.07, IRON, (0.38, 0.36, 0.34), lods=NEAR)
        s.solid((x, FLOOR + 0.26, zc), (0.54, 0.54, 1.82))
    # Equipaje olvidado en las puntas del andén y un par de bultos junto a la columna.
    s.chunk("c27")
    crate(s, 4.9, 7.55, FLOOR, 0.44, 0.58, 0.50, 0.08, True, 0.9)
    crate(s, 4.9, 7.52, FLOOR + 0.58, 0.40, 0.42, 0.44, -0.14, True, 0.84)
    suitcase(s, 4.88, FLOOR + 0.02, 8.12, 0.8, False, 0.95)
    # En el patio: estiba de durmientes, tambores, pallets y un carro de equipajes.
    s.chunk("c28")
    for i in range(3):
        for k in range(3):
            s.box((14.4 + 0.28 * i, 0.10 + 0.17 * k, -8.2 + 0.02 * i), (0.26, 0.16, 2.2), "wood_sleeper", s.tint(0.14, 0.72), BOTH if k == 2 else NEAR, step=2.6)
    s.solid((14.55, 0.28, -7.7), (0.95, 0.56, 2.2))
    pallet(s, 16.0, -9.2, 3, 0.25)
    crate(s, 16.1, -9.0, 0.0, 0.9, 0.68, 0.72, 0.15, True, 0.92)
    crate(s, 16.15, -8.95, 0.68, 0.66, 0.48, 0.58, -0.12, True, 0.84)
    crate(s, 16.9, -8.3, 0.0, 0.72, 0.56, 0.60, 0.35, True, 0.95)
    for x, z, lie in ((13.4, -6.7, None), (13.9, -6.4, None), (13.5, -6.15, 0.5), (15.5, -6.2, None)):
        s.drum(x, z, mat="metal_painted" if x > 14 else "metal_rust", tint=(0.52, 0.42, 0.30) if x > 14 else (0.66, 0.34, 0.26), lying=lie)
    tyres(s, 17.5, -10.3, 4)
    tyres(s, 17.95, -9.6, 2)
    # Carrito de equipajes con valijas, junto al andén derecho.
    s.push(4.74, FLOOR, 9.9, 0.25)
    s.box((0, 0.56, 0), (0.72, 0.06, 1.25), "planks_weathered", s.tint(0.12, 0.74), BOTH, step=0.8)
    for dz in (-0.62, 0.62):
        s.beam((0, 0.26, dz), (0, 1.05, dz), 0.045, 0.045, IRON, (0.34, 0.32, 0.30), lods=NEAR)
    s.beam((0, 1.08, -0.66), (0, 1.08, 0.66), 0.045, 0.045, IRON, (0.34, 0.32, 0.30))
    for dz in (-0.4, 0.4):
        s.tube((-0.34, 0.20, dz), (-0.26, 0.20, dz), 0.18, sides=12, mat="timber_dark")
        s.tube((0.34, 0.20, dz), (0.26, 0.20, dz), 0.18, sides=12, mat="timber_dark")
    crate(s, -0.04, -0.32, 0.60, 0.56, 0.42, 0.62, 0.08, True, 0.88)
    crate(s, 0.0, 0.34, 0.60, 0.58, 0.36, 0.44, -0.1, True, 0.92)
    s.solid((0, 0.55, 0), (0.82, 0.9, 1.42))
    s.pop()
    # Chimenea de ventilación del galpón de cargas: se recorta sobre el techo.
    s.chunk("c29")
    s.push(25.2, 7.85, 6.4)
    s.box((0, 0.42, 0), (0.66, 0.84, 0.66), "brick_red", (0.74, 0.70, 0.66), BOTH, step=0.4)
    s.tube((0, 0.84, 0), (0, 1.9, 0), 0.17, 0.13, sides=12, mat="metal_rust", tint=(0.6, 0.52, 0.46))
    s.tube((0, 1.9, 0), (0, 2.06, 0), 0.33, 0.26, sides=12, mat="metal_rust")
    s.pop()


def build():
    s = Site("rail_station", seed=61)
    flat_sheets(s)
    s.chunk("c13")
    track(s, TRAIN, -38.0, 37.0)
    track(s, -23.0, -27.0, 13.5)
    buffer_stop(s, -23.0, -26.6, 1)
    bridge(s)
    signal_box(s)
    water_tower(s)
    # tren: el último coche se le montó encima al anterior
    s.chunk("c14")
    s.push(TRAIN, 0, -8.45)
    coach(s, lost=((1, 1), (-1, 3)), side_doors=((-1, -1), (1, 1), (-1, 1)))
    s.pop()
    tilt = math.asin(3.5 / 14.0)
    s.push(TRAIN + 0.05, 2.32, -22.2, 0.0, -tilt)
    s.push(0, -FL, 0)
    coach(s, paint=NAVY, wheels=False, seg=1.17, lost=((1, 0), (-1, 0), (1, 2), (-1, 4), (1, 4)), side_doors=())
    s.pop()
    s.pop()
    s.box((TRAIN, 0.14, -29.45), (1.3, 0.28, 0.6), WOOD, None, BOTH, solid=True)
    s.push(TRAIN + 4.0, -0.35, -25.6, 0.5, 0.0, 0.0)  # bogie arrancado
    bogie(s, 0)
    s.solid((0, 0.8, 0), (1.7, 0.9, 2.4))
    s.pop()
    s.chunk("c15")
    s.push(TRAIN, 0, 6.45)
    coach(s, paint=NAVY, lost=((-1, 2), (1, 3), (-1, 0)), side_doors=((-1, 1), (1, 1), (1, -1)))
    s.spot((-0.92, FL, 0.0), math.pi / 2, grade=0)
    for x, z, a in ((0.1, 3.9, 0.3), (-0.2, -4.6, 1.2), (0.95, 2.3, 0.9)):
        suitcase(s, x, FL, z, a)
    s.pop()
    s.chunk("c16")
    s.push(TRAIN, 0, 21.0)
    armoured(s)
    s.spot((0.86, FL, -4.2), math.pi / 2, grade=2)
    s.pop()
    s.push(TRAIN, 0, 31.4)
    flat_wagon(s)
    s.pop()
    for k in range(4):  # escalones de durmientes al vagón que quedó abierto en el fondo
        h = 0.38 * (k + 1)
        for j in range(2 * (k + 1)):
            s.box((2.62 - k * 0.34, 0.095 + j * 0.19, 29.0 + s.rng.uniform(-0.04, 0.04)), (0.33, 0.185, 1.35), "wood_sleeper", s.tint(0.15, 0.75), BOTH if j > 2 * k else NEAR, step=3.0)
        s.solid((2.62 - k * 0.34, h / 2, 29.0), (0.34, h, 1.35))
    engine_shed(s)
    goods_shed(s)
    camp(s)
    poles(s)
    station_life(s)
    return s
