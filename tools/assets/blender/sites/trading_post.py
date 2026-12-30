"""Puesto de intercambio: un patio cercado con chapas y contenedores, el portón con dos torres, cuatro mostradores abiertos en
contenedores al fondo, la casilla de los encargos con su cartelera, el taller techado y el fogón en el medio.

Las defensas, la mesa, el reciclador, el fogón y quienes atienden los pone el servidor: sus lugares están en `blood/sites/fittings.blood`
y acá se les deja el piso, la altura y el hueco justos.

    blender -b --factory-startup --disable-autoexec -P trading_post.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from common_site import BOTH, FAR, NEAR, UV, WAVE, Site
from parts_rock import coil

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("trading_post", seed=84)
R = s.rng
CL, CH, CD = 6.06, 2.6, 2.44
GREEN, ORANGE, RED, BLUE, SAND = (0.58, 0.82, 0.54), (1.0, 0.68, 0.30), (0.92, 0.34, 0.25), (0.48, 0.72, 0.94), (1.0, 0.92, 0.68)


def ribbed(a, b, y0, y1, tint, lods=BOTH):
    """Costado de contenedor de `a` a `b` (x, z): chapa trapezoidal, visible de los dos lados."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    d = b - a
    L = d.length
    d = d / L
    n = Vector((d.z, 0, -d.x))
    count = max(2, round(L / 0.28))
    w = L / count
    tone = [c * R.uniform(0.94, 1.06) for c in tint]
    prof = []
    for i in range(count):
        x = i * w
        prof += [(x, 0.0), (x + w * 0.3, 0.0), (x + w * 0.42, 0.035), (x + w * 0.88, 0.035)]
    prof.append((L, 0.0))
    rows = max(1, math.ceil((y1 - y0) / 0.9))
    for (x0, k0), (x1, k1) in zip(prof, prof[1:]):
        face = Vector((0, 0, 0)) + n * (x1 - x0) - d * (k1 - k0)
        for q in range(rows):
            u0, u1 = y0 + (y1 - y0) * q / rows, y0 + (y1 - y0) * (q + 1) / rows
            pts = [a + d * x0 + n * k0 + Vector((0, u0, 0)), a + d * x1 + n * k1 + Vector((0, u0, 0)), a + d * x1 + n * k1 + Vector((0, u1, 0)), a + d * x0 + n * k0 + Vector((0, u1, 0))]
            uv = [(x0 * UV, u0 * UV), (x1 * UV, u0 * UV), (x1 * UV, u1 * UV), (x0 * UV, u1 * UV)]
            s.poly(pts, face, uv, "metal_painted", tone, NEAR)
            s.poly([p - n * 0.004 for p in pts], -face, uv, "metal_painted", [c * 0.7 for c in tone], NEAR)
    pts = [a + Vector((0, y0, 0)), b + Vector((0, y0, 0)), b + Vector((0, y1, 0)), a + Vector((0, y1, 0))]
    uv = [(0, y0 * UV), (L * UV, y0 * UV), (L * UV, y1 * UV), (0, y1 * UV)]
    s.poly([p + n * 0.02 for p in pts], n, uv, "metal_painted", tone, FAR)
    s.poly(pts, -n, uv, "metal_painted", [c * 0.7 for c in tone], FAR)


def container(x, z, tint, yaw=0.0, y=0.0, open_front=False, solid=True):
    """Contenedor de 20 pies, largo en X. Con `open_front`, el costado de -Z queda abierto."""
    s.push(x, y, z, yaw)
    hx, hz = CL / 2, CD / 2
    dark = [c * 0.8 for c in tint]
    for px in (-hx + 0.08, hx - 0.08):
        for pz in (-hz + 0.08, hz - 0.08):
            s.box((px, CH / 2, pz), (0.16, CH, 0.16), "metal_painted", dark, BOTH)
            for py in (0.06, CH - 0.06):
                s.box((px, py, pz), (0.19, 0.13, 0.19), "metal_rust", lods=NEAR)
    for py in (0.09, CH - 0.07):
        for pz in (-hz + 0.06, hz - 0.06):
            s.box((0, py, pz), (CL - 0.3, 0.14, 0.12), "metal_painted", dark, BOTH)
        for px in (-hx + 0.06, hx - 0.06):
            s.box((px, py, 0), (0.12, 0.14, CD - 0.3), "metal_painted", dark, BOTH)
    ribbed((hx - 0.1, hz - 0.06), (-hx + 0.1, hz - 0.06), 0.14, CH - 0.12, tint)
    ribbed((-hx + 0.06, hz - 0.1), (-hx + 0.06, -hz + 0.1), 0.14, CH - 0.12, tint)
    ribbed((hx - 0.06, -hz + 0.1), (hx - 0.06, hz - 0.1), 0.14, CH - 0.12, tint)
    if not open_front:
        ribbed((-hx + 0.1, -hz + 0.06), (hx - 0.1, -hz + 0.06), 0.14, CH - 0.12, tint)
    s.box((0, CH - 0.03, 0), (CL - 0.1, 0.05, CD - 0.1), "metal_painted", [c * 0.9 for c in tint], BOTH, step=0.8)
    s.box((0, 0.13, 0), (CL - 0.2, 0.05, CD - 0.2), "planks_weathered", (0.7, 0.66, 0.6), BOTH, step=0.8)
    if solid and not open_front:
        s.solid((0, CH / 2, 0), (CL, CH, CD))
    s.pop()


def bottle(x, y, z, tint, h=0.24):
    s.tube((x, y, z), (x, y + h * 0.68, z), 0.035, sides=9, mat="metal_painted", tint=tint, lods=NEAR)
    s.tube((x, y + h * 0.68, z), (x, y + h, z), 0.032, 0.012, sides=9, mat="metal_painted", tint=tint, lods=NEAR)


def crate(x, y, z, size=(0.6, 0.4, 0.42), yaw=0.0, tint=None, solid=False):
    s.push(x, y, z, yaw)
    w, h, d = size
    tint = tint or s.tint(0.14)
    s.box((0, h / 2, 0), (w - 0.04, h - 0.04, d - 0.04), "planks_weathered", [c * 0.7 for c in tint], BOTH)
    for sz in (-1, 1):
        for k in range(3):
            s.box((0, h * (k + 0.5) / 3, sz * (d / 2 - 0.01)), (w, h / 3 - 0.02, 0.022), "planks_weathered", [c * R.uniform(0.85, 1.1) for c in tint], NEAR)
        for sx in (-1, 1):
            s.box((sx * (w / 2 - 0.035), h / 2, sz * (d / 2 + 0.008)), (0.06, h, 0.02), "timber_dark", lods=NEAR)
    for sx in (-1, 1):
        s.box((sx * (w / 2 - 0.01), h / 2, 0), (0.022, h - 0.03, d - 0.03), "planks_weathered", tint, NEAR)
    if solid:
        s.solid((0, h / 2, 0), size)
    s.pop()


def sack(x, y, z, yaw, tint=(0.78, 0.70, 0.54)):
    s.push(x, y, z, yaw)
    s.tube((-0.30, 0.11, 0), (0.0, 0.13, 0), 0.10, 0.15, sides=10, mat="plaster_damp", tint=tint, lods=NEAR)
    s.tube((0.0, 0.13, 0), (0.30, 0.11, 0), 0.15, 0.09, sides=10, mat="plaster_damp", tint=tint, lods=NEAR)
    s.box((0, 0.12, 0), (0.56, 0.2, 0.26), "plaster_damp", tint, FAR)
    s.pop()


# --- Patio: losas gastadas en el centro y el camino de entrada ---------------------------------------------------------------------
s.chunk("c00")
for i in range(8):
    for k in range(7):
        if (i in (0, 7) and k in (0, 6)) or R.random() < 0.05:
            continue
        x, z = -14.0 + i * 4.0, -13.4 + k * 4.0
        s.box((x, 0.02 + R.uniform(-0.012, 0.012), z), (3.94, 0.09, 3.94), "concrete_worn", s.tint(0.09, 0.95), BOTH, step=1.0, skip=("-y",))
s.solid((0, 0.0, -1.4), (31.8, 0.12, 27.6))
for k in range(3):
    s.box((0, 0.02, -17.6 - k * 3.4), (6.6, 0.08, 3.34), "asphalt_cracked", s.tint(0.06), BOTH, step=1.0, skip=("-y",))
s.solid((0, 0.0, -21.0), (6.6, 0.11, 10.2))

# Ronda del fogón: cuatro troncos partidos y dos mesas de carretel.
for a in (0.4, 1.95, 3.5, 5.1):
    s.push(math.sin(a) * 2.9, 0.06, -1.5 + math.cos(a) * 2.9, a)
    s.tube((-0.95, 0.24, 0), (0.95, 0.24, 0), 0.21, 0.19, sides=14, mat="timber_dark", rows=3)
    s.box((0, 0.40, 0), (1.86, 0.05, 0.36), "planks_weathered", lods=BOTH)
    for x in (-0.6, 0.6):
        s.box((x, 0.06, 0), (0.18, 0.14, 0.46), "timber_dark", lods=NEAR)
    s.solid((0, 0.22, 0), (1.9, 0.44, 0.42))
    s.pop()
for x, z in ((6.2, 2.6), (-6.4, 3.2)):
    s.push(x, 0.06, z)
    s.tube((0, 0.68, 0), (0, 0.76, 0), 0.62, sides=24, mat="planks_weathered")
    s.tube((0, 0.0, 0), (0, 0.07, 0), 0.62, sides=24, mat="planks_weathered")
    s.tube((0, 0.07, 0), (0, 0.68, 0), 0.24, sides=14, mat="planks_weathered", tint=(0.7, 0.66, 0.6), caps=False)
    s.solid((0, 0.38, 0), (1.05, 0.76, 1.05))
    bottle(0.2, 0.76, 0.1, (0.3, 0.5, 0.34))
    bottle(-0.1, 0.76, -0.25, (0.55, 0.36, 0.2), 0.2)
    s.tube((-0.22, 0.76, 0.16), (-0.22, 0.85, 0.16), 0.045, sides=10, mat="metal_rust", lods=NEAR)
    s.pop()
    for a in (0.7, 2.8, 4.7):
        s.drum(x + math.sin(a) * 1.15, z + math.cos(a) * 1.15, y=-0.42, tint=R.choice([GREEN, BLUE, SAND]))

# --- Cerco: chapas altas, contenedores en las esquinas y una salida al costado ----------------------------------------------------------
s.chunk("c01")
for (x, z), tint in (((-23.0, -19.6), BLUE), ((23.0, -19.6), ORANGE)):
    container(x, z, tint)
s.sheet_wall((-19.95, -20.6), (-7.55, -20.6), 0.0, 3.05, out=-1)
s.sheet_wall((7.55, -20.6), (19.95, -20.6), 0.0, 3.05, out=-1)
s.chunk("c02")
for (x, z), tint in (((-23.0, 19.6), RED), ((23.0, 19.6), GREEN)):
    container(x, z, tint)
s.sheet_wall((19.95, 20.6), (-19.95, 20.6), 0.0, 3.05, out=-1)
s.chunk("c03")
s.sheet_wall((-25.7, 18.3), (-25.7, -18.3), 0.0, 3.05, holes=[(11.0, 0.0, 13.6, 2.35)], out=-1)
s.chunk("c04")
s.sheet_wall((25.7, -18.3), (25.7, 18.3), 0.0, 3.05, out=-1)
for x, zs in ((-25.7, range(-16, 18, 4)), (25.7, range(-16, 18, 4))):
    s.chunk("c03" if x < 0 else "c04")
    for z in zs:
        if x < 0 and 3 < z < 9:
            continue
        # Riostras de adentro y púas arriba.
        d = 1 if x < 0 else -1
        s.beam((x + d * 0.12, 2.6, z), (x + d * 1.3, 0.0, z), 0.09, 0.09, "timber_dark")
        s.beam((x, 3.0, z), (x - d * 0.34, 3.5, z), 0.05, 0.05, "metal_rust", lods=NEAR)
        for q in range(3):
            s.tube((x - d * (0.1 + q * 0.11), 3.15 + q * 0.16, z - 2), (x - d * (0.1 + q * 0.11), 3.12 + q * 0.16, z + 2), 0.008, sides=4, mat="metal_rust", caps=False, lods=NEAR)

# --- Portón: dos torres de tirantes con plataforma, arco y cartel ------------------------------------------------------------------------
s.chunk("c05")
for sx in (-1, 1):
    s.push(sx * 6.6, 0, -20.6)
    for x in (-0.82, 0.82):
        for z in (-0.82, 0.82):
            s.box((x, 1.6, z), (0.18, 3.24, 0.18), "timber_dark", lods=BOTH)
    for y in (0.35, 1.75, 3.05):
        for q in (-0.82, 0.82):
            s.box((0, y, q), (1.7, 0.14, 0.08), "timber_dark", lods=BOTH)
            s.box((q, y, 0), (0.08, 0.14, 1.7), "timber_dark", lods=BOTH)
    for q in (-0.86, 0.86):
        s.sheet((-0.8, 0.05, q), (1.6, 0, 0), (0, 2.95, 0), s.pick_sheet(0.4), both=True)
        s.sheet((q, 0.05, -0.8), (0, 0, 1.6), (0, 2.95, 0), s.pick_sheet(0.4), both=True)
    for i in range(8):
        s.box((-0.91 + i * 0.26, 3.235, 0), (0.245, 0.07, 2.08), "planks_weathered", lods=BOTH if i % 2 else NEAR)
    s.box((0, 3.235, 0), (2.08, 0.06, 2.08), "planks_weathered", lods=FAR)
    s.solid((0, 1.63, 0), (1.9, 3.28, 1.9))
    s.pop()
    s.lantern(sx * 4.6, 4.1, -20.7, reach=16.0)
    s.beam((sx * 5.6, 3.2, -20.6), (sx * 5.6, 5.5, -20.6), 0.16, 0.16, "timber_dark")
    s.solid((sx * 5.6, 4.35, -20.6), (0.18, 2.3, 0.18))
    # Hoja del portón, abierta contra el cerco.
    s.push(sx * 5.55, 0, -21.6, 0.0)
    s.pop()
s.beam((-5.7, 5.45, -20.6), (5.7, 5.45, -20.6), 0.2, 0.22, "timber_dark")
s.solid((0, 5.45, -20.6), (11.4, 0.22, 0.22))
s.beam((-5.7, 4.55, -20.6), (5.7, 4.55, -20.6), 0.14, 0.16, "timber_dark")
s.solid((0, 4.55, -20.6), (11.4, 0.16, 0.16))
s.box((0, 5.0, -20.62), (5.6, 0.84, 0.07), "whitewash", (1.0, 0.95, 0.80), BOTH, step=0.4)
s.solid((0, 5.0, -20.62), (5.6, 0.84, 0.10))
# Dos manos que cambian: dos flechas enfrentadas, sin letras.
for d, y in ((1, 5.17), (-1, 4.83)):
    s.box((0, y, -20.67), (2.6, 0.11, 0.02), "timber_dark", (0.34, 0.10, 0.07), BOTH)
    tip = d * 1.3
    s.poly([(tip, y - 0.17, -20.682), (tip + d * 0.34, y, -20.682), (tip, y + 0.17, -20.682)], (0, 0, -1), [(0, 0), (0.2, 0.1), (0, 0.2)], "timber_dark", (0.34, 0.10, 0.07), BOTH)
for sx in (-1, 1):
    for k in range(3):
        s.box((sx * (3.9 + 0.02 * k), 0.36 + 0.0 * k, -23.4 - k * 1.5), (0.62, 0.72, 1.3), "concrete_mossy", lods=BOTH, step=0.4)
        s.solid((sx * 3.9, 0.36, -23.4 - k * 1.5), (0.62, 0.74, 1.3))

# --- Cuatro mostradores ---------------------------------------------------------------------------------------------------------------------
STALLS = ((-14.4, GREEN, "c06"), (-4.8, ORANGE, "c07"), (4.8, RED, "c08"), (14.4, BLUE, "c09"))
for n, (cx, tint, chunk) in enumerate(STALLS):
    s.chunk(chunk)
    container(cx, 14.6, tint, open_front=True)
    s.push(cx, 0, 14.6)
    hx, hz = CL / 2, CD / 2
    # Choque: paredes, techo, piso y mostrador.
    s.solid((0, 0.08, 0), (CL, 0.16, CD))
    s.solid((0, CH / 2, hz - 0.05), (CL, CH, 0.12))
    for sx in (-1, 1):
        s.solid((sx * (hx - 0.06), CH / 2, 0), (0.14, CH, CD))
    s.solid((0, CH - 0.04, 0), (CL, 0.1, CD))
    s.solid((0, 0.56, -hz + 0.02), (CL - 0.2, 1.0, 0.56))
    # Mostrador de tablones sobre un frente de chapa.
    for k in range(3):
        s.box((0, 1.04, -hz - 0.16 + k * 0.19), (CL - 0.24, 0.05, 0.18), "planks_weathered", s.tint(0.12), BOTH, step=0.6)
    s.sheet((-hx + 0.16, 0.16, -hz - 0.16), (CL - 0.32, 0, 0), (0, 0.85, 0), "corrugated_grey", tint=[c * 1.25 for c in tint])
    for x in (-2.8, -0.95, 0.95, 2.8):
        s.box((x, 0.58, -hz - 0.03), (0.09, 0.86, 0.16), "timber_dark", lods=NEAR)
    # Toldo: el costado del contenedor levantado, con dos puntales.
    s.push(0, CH - 0.1, -hz, 0.0, 0.16)
    ribbed_from = -1.75
    s.box((0, 0.0, ribbed_from / 2), (CL - 0.3, 0.045, 1.75), "metal_painted", tint, BOTH, step=0.5)
    for k in range(17):
        s.box((-hx + 0.36 + k * 0.335, 0.035, ribbed_from / 2), (0.14, 0.03, 1.72), "metal_painted", [c * 1.08 for c in tint], NEAR, step=0.9)
    for k in range(3):
        s.solid((0, 0.01, -1.75 * (k + 0.5) / 3), (CL - 0.3, 0.10, 1.75 * math.cos(0.16) / 3 + 0.02))
    s.pop()
    for sx in (-1, 1):
        s.beam((sx * (hx - 0.3), 1.06, -hz - 0.05), (sx * (hx - 0.3), CH + 0.16, -hz - 1.6), 0.05, 0.05, "metal_rust")
    s.lantern(-1.7, 2.1, -hz - 0.7, reach=9.0)
    s.lantern(1.7, 2.1, 0.1, reach=8.0)
    # Forro claro: con el toldo encima, la chapa sola queda negra.
    s.box((0, 1.36, hz - 0.105), (CL - 0.34, 2.3, 0.03), "whitewash", (1.0, 0.96, 0.86), BOTH, step=0.5)
    for sx in (-1, 1):
        s.box((sx * (hx - 0.13), 1.36, 0.0), (0.03, 2.3, CD - 0.34), "whitewash", (1.0, 0.96, 0.86), BOTH, step=0.5)
    s.box((0, CH - 0.11, 0), (CL - 0.34, 0.03, CD - 0.3), "whitewash", (1.0, 0.96, 0.86), BOTH, step=0.5)
    # Estantes al fondo.
    for y in (0.72, 1.28, 1.84):
        s.box((0, y, hz - 0.32), (CL - 0.5, 0.04, 0.38), "planks_weathered", s.tint(0.1), BOTH, step=0.8)
    for x in (-2.7, -0.9, 0.9, 2.7):
        s.box((x, 1.02, hz - 0.32), (0.06, 1.75, 0.36), "timber_dark", lods=NEAR)
    for y in (0.16, 0.74, 1.30, 1.86):
        x = -2.55
        while x < 2.5:
            step = R.uniform(0.24, 0.62)
            if n == 0:
                kind = R.random()
                if kind < 0.45:
                    for q in range(3):
                        bottle(x + q * 0.09, y, hz - 0.36 + R.uniform(-0.06, 0.06), R.choice([(0.32, 0.5, 0.36), (0.6, 0.4, 0.22), (0.86, 0.86, 0.8)]), R.uniform(0.17, 0.26))
                elif kind < 0.8:
                    s.box((x + 0.12, y + 0.09, hz - 0.33), (0.26, 0.18, 0.2), "metal_painted", R.choice([(0.86, 0.84, 0.78), (0.72, 0.24, 0.2), (0.5, 0.6, 0.5)]), NEAR)
                else:
                    sack(x + 0.2, y, hz - 0.33, 0.1)
            elif n == 1:
                if R.random() < 0.5:
                    s.box((x + 0.14, y + 0.08, hz - 0.33), (0.34, 0.16, 0.2), "metal_painted", R.choice([RED, BLUE, (0.7, 0.62, 0.3)]), NEAR)
                    s.beam((x, y + 0.2, hz - 0.33), (x + 0.28, y + 0.2, hz - 0.33), 0.02, 0.02, "metal_rust", lods=NEAR)
                else:
                    coil(s, x + 0.15, y + 0.02, hz - 0.33, 0.13, 3, 0.012, (0.5, 0.32, 0.22))
            elif n == 2:
                s.box((x + 0.14, y + 0.07, hz - 0.33), (0.3, 0.14, 0.18), "metal_painted", R.choice([(0.36, 0.42, 0.28), (0.44, 0.46, 0.34), (0.3, 0.32, 0.3)]), NEAR)
                if R.random() < 0.5:
                    s.box((x + 0.14, y + 0.2, hz - 0.33), (0.26, 0.11, 0.16), "metal_painted", (0.40, 0.44, 0.3), NEAR)
            elif y < 1.4:
                sack(x + 0.25, y, hz - 0.33, R.uniform(-0.1, 0.1), R.choice([(0.78, 0.70, 0.54), (0.62, 0.6, 0.55)]))
                step = 0.62
            else:
                crate(x + 0.2, y, hz - 0.33, (0.4, 0.26, 0.3))
                step = 0.5
            x += step
    # Lo que está a mano, sobre el mostrador: deja libre el medio, por donde se ve a quien atiende.
    for x in (-2.35, 2.2):
        crate(x, 1.065, -hz + 0.03, (0.46, 0.22, 0.34), R.uniform(-0.2, 0.2))
        for q in range(4):
            bottle(x - 0.14 + q * 0.09, 1.2, -hz + 0.03 + R.uniform(-0.05, 0.05), tint, 0.2)
    if n == 3:
        # Balanza de plataforma.
        s.box((1.3, 1.10, -hz + 0.02), (0.42, 0.07, 0.34), "metal_rust", lods=BOTH)
        s.beam((1.46, 1.1, -hz + 0.14), (1.46, 1.66, -hz + 0.14), 0.04, 0.04, "metal_rust")
        s.tube((1.46, 1.66, -hz + 0.08), (1.46, 1.66, -hz + 0.18), 0.14, sides=18, mat="metal_painted", tint=(0.86, 0.84, 0.76))
    # Cartel de arriba, con la figura de lo que se vende.
    s.box((0, CH + 0.42, -hz + 0.1), (2.3, 0.80, 0.06), "whitewash", (1.0, 0.95, 0.80), BOTH, step=0.4)
    s.solid((0, CH + 0.42, -hz + 0.1), (2.3, 0.80, 0.08))
    for x in (-0.95, 0.95):
        s.box((x, CH + 0.2, -hz + 0.16), (0.08, 0.9, 0.08), "timber_dark", lods=BOTH)
    z = -hz + 0.055
    ink = [c * 0.55 for c in tint]
    y = CH + 0.42
    if n == 0:
        s.box((0, y, z), (0.52, 0.17, 0.03), "plaster_damp", ink, BOTH)
        s.box((0, y, z), (0.17, 0.52, 0.031), "plaster_damp", ink, BOTH)
    elif n == 1:
        s.beam((-0.35, y - 0.25, z), (0.2, y + 0.16, z), 0.03, 0.09, "plaster_damp", ink)
        s.beam((0.05, y + 0.30, z), (0.36, y - 0.02, z), 0.032, 0.18, "plaster_damp", ink)
    elif n == 2:
        for x in (-0.3, 0.0, 0.3):
            s.box((x, y - 0.07, z), (0.15, 0.32, 0.03), "plaster_damp", ink, BOTH)
            s.poly([(x - 0.075, y + 0.09, z - 0.016), (x + 0.075, y + 0.09, z - 0.016), (x, y + 0.29, z - 0.016)], (0, 0, -1), [(0, 0), (0.1, 0), (0.05, 0.1)], "plaster_damp", ink, BOTH)
    else:
        for x, h in ((-0.36, 0.2), (0.0, 0.34), (0.36, 0.48)):
            s.box((x, y - 0.27 + h / 2, z), (0.24, h, 0.03), "plaster_damp", ink, BOTH)
    s.pop()
for x, z, stack in ((-9.6, 15.0, 3), (0.0, 15.3, 2), (9.6, 15.0, 3), (18.9, 14.6, 2), (-18.7, 14.8, 2)):
    s.chunk("c07" if x < 1 else "c08")
    for k in range(stack):
        crate(x + R.uniform(-0.08, 0.08), 0.0 + k * 0.62, z + R.uniform(-0.08, 0.08), (1.1, 0.62, 0.9), R.uniform(-0.1, 0.1))
    s.solid((x, stack * 0.31, z), (1.15, stack * 0.62, 0.95))
    s.drum(x + 1.1, z - 0.2, tint=R.choice([RED, BLUE, SAND]))

# --- Casilla de los encargos: tablones, mostrador hacia el patio y la cartelera al lado ----------------------------------------------------------
s.chunk("c10")
s.push(-19.4, 0, -5.0, -math.pi / 2)
# En este marco, -Z es hacia el patio (+X del mundo) y quien atiende está en el origen.
for i in range(12):
    s.box((-1.65 + i * 0.3, 0.13, 0.35), (0.285, 0.06, 3.0), "planks_weathered", lods=BOTH if i % 3 == 0 else NEAR)
s.box((0, 0.08, 0.35), (3.6, 0.12, 3.0), "timber_dark", lods=BOTH)
s.solid((0, 0.08, 0.35), (3.6, 0.16, 3.0))
for x in (-1.72, 1.72):
    for z in (-1.08, 1.78):
        s.box((x, 1.35, z), (0.14, 2.5, 0.14), "timber_dark", lods=BOTH)
for i in range(12):
    s.box((-1.65 + i * 0.3, 1.32, 1.80), (0.285, 2.36, 0.035), "planks_weathered", lods=BOTH if i % 3 == 0 else NEAR)
s.box((0, 1.32, 1.80), (3.5, 2.36, 0.03), "planks_weathered", lods=FAR)
for sx in (-1, 1):
    for i in range(9):
        s.box((sx * 1.74, 1.32, -0.95 + i * 0.32), (0.035, 2.36, 0.305), "planks_weathered", lods=BOTH if i % 3 == 0 else NEAR)
    s.box((sx * 1.74, 1.32, 0.35), (0.03, 2.36, 2.85), "planks_weathered", lods=FAR)
    s.solid((sx * 1.74, 1.32, 0.35), (0.12, 2.5, 2.95))
s.solid((0, 1.32, 1.80), (3.55, 2.5, 0.12))
for k in range(3):
    s.box((0, 1.05, -1.38 + k * 0.17), (3.3, 0.045, 0.16), "planks_weathered", s.tint(0.1), BOTH, step=0.6)
for i in range(11):
    s.box((-1.5 + i * 0.3, 0.58, -1.16), (0.285, 0.86, 0.03), "planks_weathered", s.tint(0.14, 0.85), BOTH if i % 3 == 0 else NEAR)
s.solid((0, 0.55, -1.18), (3.4, 1.04, 0.5))
s.sheet_roof((-2.0, 2.95, 1.95), (4.0, 0, 0), (0, -0.40, -4.1), missing=0.0, rust=0.5)
for k in range(4):
    t = (k + 0.5) / 4
    s.solid((0, 2.95 - 0.40 * t, 1.95 - 4.1 * t), (4.0, 0.12, 4.1 / 4 + 0.02))
for x in (-1.72, 1.72):
    s.beam((x, 2.92, 1.8), (x, 2.55, -1.95), 0.08, 0.12, "timber_dark")
s.lantern(0.95, 2.05, -1.5, reach=11.0)
# Papeles y un cuaderno en el mostrador; un mapa clavado atrás.
s.box((-0.9, 1.085, -1.2), (0.34, 0.03, 0.26), "plaster_damp", (0.92, 0.88, 0.74), NEAR)
s.box((0.0, 1.5, 1.775), (1.5, 0.95, 0.012), "plaster_damp", (0.86, 0.80, 0.62), BOTH)
for k in range(7):
    s.box((R.uniform(-0.65, 0.65), R.uniform(1.15, 1.85), 1.765), (0.05, 0.05, 0.012), "metal_painted", RED, NEAR)
# Cartelera: a la derecha del mostrador, mirando al patio.
s.push(3.4, 0, -0.9)
for x in (-1.1, 1.1):
    s.box((x, 1.2, 0), (0.14, 2.5, 0.14), "timber_dark", lods=BOTH)
    s.solid((x, 1.2, 0), (0.16, 2.5, 0.16))
for k in range(6):
    s.box((0, 0.95 + k * 0.24, 0), (2.2, 0.225, 0.04), "planks_weathered", s.tint(0.12), BOTH if k % 2 else NEAR)
s.box((0, 1.55, 0.005), (2.2, 1.4, 0.03), "planks_weathered", lods=FAR)
s.solid((0, 1.55, 0), (2.2, 1.45, 0.08))
s.sheet((-1.35, 2.42, 0.42), (2.7, 0, 0), (0, 0.2, -0.85), "corrugated_rust")
for x, y, w, h, t in ((-0.72, 1.85, 0.36, 0.48, 0.05), (-0.22, 1.72, 0.42, 0.55, -0.04), (0.34, 1.86, 0.34, 0.44, 0.06), (0.78, 1.66, 0.4, 0.52, -0.05), (-0.6, 1.24, 0.44, 0.36, -0.03), (0.12, 1.16, 0.34, 0.42, 0.04), (0.66, 1.12, 0.3, 0.38, 0.02)):
    s.push(x, y, -0.028, 0.0, 0.0, t)
    s.box((0, 0, 0), (w, h, 0.008), "plaster_damp", R.choice([(0.95, 0.91, 0.78), (0.88, 0.84, 0.72), (0.95, 0.86, 0.6)]), BOTH)
    for q in range(4):
        s.box((-w * 0.05, h * (0.28 - q * 0.15), -0.006), (w * R.uniform(0.5, 0.78), 0.018, 0.004), "timber_dark", (0.3, 0.28, 0.26), NEAR)
    s.box((0, h * 0.44, -0.01), (0.03, 0.03, 0.012), "metal_painted", RED, NEAR)
    s.pop()
s.pop()
s.pop()

# --- Taller techado: piso de hormigón, postes, techo de chapa y lo que hay contra la pared ---------------------------------------------------------
s.chunk("c11")
s.box((19.6, 0.05, -7.0), (7.4, 0.18, 10.6), "concrete_worn", lods=BOTH, step=0.9, skip=("-y",))
s.solid((19.6, 0.05, -7.0), (7.4, 0.18, 10.6))
for x in (16.2, 23.0):
    for z in (-12.0, -7.0, -2.0):
        h = 3.35 if x > 20 else 2.75
        s.box((x, h / 2, z), (0.18, h, 0.18), "timber_dark", lods=BOTH)
        s.solid((x, h / 2, z), (0.2, h, 0.2))
for z in (-12.0, -7.0, -2.0):
    s.beam((15.8, 2.72, z), (23.4, 3.38, z), 0.12, 0.18, "timber_dark")
s.sheet_roof((23.7, 3.55, -12.6), (0, 0, 11.2), (-8.4, -0.74, 0), rust=0.45)
for k in range(6):
    t = (k + 0.5) / 6
    s.solid((23.7 - 8.4 * t, 3.55 - 0.74 * t, -7.0), (8.4 / 6 + 0.02, 0.15, 11.2))
s.lantern(18.0, 2.35, -9.4, reach=12.0)
s.lantern(18.0, 2.35, -4.6, reach=12.0)
for y in (0.95, 1.6):
    s.box((23.1, y, -7.0), (0.4, 0.05, 7.6), "planks_weathered", lods=BOTH, step=0.8)
s.box((23.32, 1.3, -7.0), (0.05, 2.1, 7.8), "planks_weathered", (0.66, 0.62, 0.56), BOTH, step=0.8)
for k in range(12):
    z = -10.5 + k * 0.62
    if k % 3 == 0:
        crate(23.08, 0.98, z, (0.34, 0.24, 0.4))
    elif k % 3 == 1:
        s.tube((23.08, 0.98, z), (23.08, 1.2, z), 0.1, sides=12, mat="metal_painted", tint=R.choice([RED, BLUE, SAND]), lods=NEAR)
    else:
        coil(s, 23.08, 1.0, z, 0.15, 3, 0.02, (0.25, 0.25, 0.25))
    s.beam((23.27, 1.75, z), (23.27, 2.1 + 0.1 * (k % 2), z + 0.05), 0.02, 0.05, "metal_rust", lods=NEAR)
s.solid((23.15, 0.85, -7.0), (0.5, 1.7, 7.8))
s.drum(16.9, -11.3, y=0.14, tint=BLUE)
s.drum(17.6, -11.5, y=0.14, tint=RED)

# --- Tanque de agua sobre patas y bidones: se ve desde el camino -------------------------------------------------------------------------------------
s.chunk("c12")
s.push(20.6, 0, 6.2)
for x in (-1.15, 1.15):
    for z in (-1.15, 1.15):
        s.beam((x * 1.18, 0, z * 1.18), (x, 4.6, z), 0.16, 0.16, "timber_dark")
        s.solid((x * 1.09, 2.3, z * 1.09), (0.3, 4.6, 0.3))
for y in (1.6, 3.2):
    for q in (-1.15, 1.15):
        k = 1.18 - 0.18 * y / 4.6
        s.beam((-1.15 * k, y, q * k), (1.15 * k, y, q * k), 0.07, 0.12, "timber_dark")
        s.beam((q * k, y, -1.15 * k), (q * k, y, 1.15 * k), 0.07, 0.12, "timber_dark")
s.box((0, 4.68, 0), (3.1, 0.12, 3.1), "planks_weathered", lods=BOTH, step=0.8)
s.tube((0, 4.74, 0), (0, 7.0, 0), 1.36, sides=30, mat="metal_painted", tint=(0.74, 0.80, 0.80), caps=False, rows=3)
for y in (4.78, 5.5, 6.25, 6.96):
    s.tube((0, y - 0.03, 0), (0, y + 0.03, 0), 1.385, sides=30, mat="metal_rust", lods=NEAR)
s.tube((0, 7.0, 0), (0, 7.55, 0), 1.45, 0.12, sides=30, mat="corrugated_rust")
s.tube((0.9, 4.7, -0.9), (0.9, 1.0, -1.5), 0.04, sides=8, mat="metal_rust")
s.solid((0, 6.0, 0), (2.7, 2.8, 2.7))
s.pop()
for x, z in ((17.4, 9.6), (18.2, 10.1), (17.5, 10.6), (22.8, 1.0), (22.9, 1.8)):
    s.drum(x, z, tint=R.choice([(0.45, 0.55, 0.62), RED, SAND]))
for k in range(4):
    for i in range(6):
        s.box((-22.0, 0.13 * k + 0.115, 9.5 + i * 0.2), (1.2, 0.022, 0.12), "planks_weathered", lods=NEAR)
    for x in (-22.5, -22.0, -21.5):
        s.box((x, 0.13 * k + 0.055, 10.0), (0.09, 0.09, 1.14), "planks_weathered", lods=BOTH if x == -22.0 else NEAR)
s.solid((-22.0, 0.26, 10.0), (1.2, 0.52, 1.16))

# --- Postes con guirnalda de faroles sobre el patio --------------------------------------------------------------------------------------------------
s.chunk("c13")
POLES = [Vector((-10.5, 4.3, 7.6)), Vector((10.5, 4.3, 7.6)), Vector((-10.5, 4.3, -10.6)), Vector((10.5, 4.3, -10.6))]
for p in POLES:
    s.tube((p.x, -0.4, p.z), (p.x, 4.5, p.z), 0.10, 0.07, sides=12, mat="timber_dark", rows=4)
    s.solid((p.x, 2.2, p.z), (0.24, 4.5, 0.24))
for a, b in ((0, 1), (2, 3), (0, 2), (1, 3)):
    prev = POLES[a]
    for i in range(1, 17):
        t = i / 16
        c = POLES[a].lerp(POLES[b], t) - Vector((0, 0.8 * 4 * t * (1 - t), 0))
        s.tube(prev, c, 0.011, sides=4, mat="timber_dark", tint=(0.2, 0.2, 0.2), caps=False, lods=NEAR)
        if i % 4 == 2:
            s.tube((c.x, c.y - 0.16, c.z), (c.x, c.y - 0.02, c.z), 0.045, 0.03, sides=8, mat="lamp_glow", tint=(1, 1, 1), lods=BOTH)
        prev = c
for x, z in ((-5.2, 7.35), (5.2, 7.35), (-5.2, -10.35), (5.2, -10.35)):
    s.lamp((x, 3.4, z), 15.0, 0xFFB561)

s.save(OUT, DATA, "puesto de intercambio")
