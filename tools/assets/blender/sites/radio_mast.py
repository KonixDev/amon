"""Antena de radio en lo alto de una loma: torre reticulada de 34 m con tensores, que se sube por adentro en diez tramos hasta un mirador a
24 m; a mitad de camino, una plataforma suelta a la que hay que saltar. Abajo, la casilla de equipos, el grupo, paneles y el cerco caído.

    blender -b --factory-startup -P radio_mast.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site
from parts_rock import lathe
from parts_road import (CLOTH, ENAMEL, PAINT, RUBBER, RUST, STEEL, WOOD, apron, cable, chair, crate, fbm, generator, grate, grid, masonry, pallet, rack, radio,
                        rag, ring, skin, stretch, table)

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("radio_mast", seed=83)
R = s.rng
RED, WHITE = (0.70, 0.17, 0.11), (0.86, 0.84, 0.78)
GREY = (0.72, 0.70, 0.66)

s.chunk("c00")

# --- La torre --------------------------------------------------------------------------------------------------------------------------------
# Tramos de 6 escalones de 0,40 x 0,30 que van y vienen a lo largo de X, cada uno por su carril; descansos de rejilla en las puntas.
BASE, FLIGHTS, STEPS, RISE, DEEP = 0.25, 10, 6, 0.40, 0.30
UPR = STEPS * RISE
HX, HZ, LANE, REST = 2.08, 1.30, 0.58, 1.02
TOP = BASE + FLIGHTS * UPR
PEAK = 34.0
s.box((0, BASE / 2 - 0.15, 0), (5.0, BASE + 0.3, 3.4), "concrete_worn", s.tint(0.04, 0.88), BOTH, step=1.0, skip=("-y",))
s.solid((0, BASE / 2 - 0.1, 0), (5.0, BASE + 0.2, 3.4))


def level(k):
    return BASE + UPR * k


def paint(y):
    return RED if int((y - BASE) / (UPR * 2)) % 2 == 0 else WHITE


for part in range(4):
    # Un trozo cada seis o siete metros: de lejos se ve entera, de cerca se recorta.
    s.chunk(f"c{1 + part:02d}")
    ks = [k for k in range(FLIGHTS) if k * 4 // FLIGHTS == part]
    for k in ks:
        y0, y1 = level(k), level(k + 1)
        c = paint(y0 + 0.1)
        for sx in (-1, 1):
            for sz in (-1, 1):
                s.beam((sx * HX, y0 - (0.2 if k == 0 else 0), sz * HZ), (sx * HX, y1, sz * HZ), 0.13, 0.13, ENAMEL, c, BOTH)
        # Diagonales y travesaños. En la base queda abierta la cara de -X, por donde se entra.
        for sz in (-1, 1):
            for a, b in (((-HX, y0), (HX, y1)), ((HX, y0), (-HX, y1))):
                s.beam((a[0], a[1], sz * HZ), (b[0], b[1], sz * HZ), 0.05, 0.05, ENAMEL, c, BOTH if (a[0] < 0) == (sz < 0) else NEAR)
            s.beam((-HX, y1, sz * HZ), (HX, y1, sz * HZ), 0.06, 0.09, ENAMEL, c, BOTH)
        for sx in (-1, 1):
            s.beam((sx * HX, y1, -HZ), (sx * HX, y1, HZ), 0.06, 0.09, ENAMEL, c, BOTH)
            if (k, sx) not in ((0, -1), (6, -1)):
                way = 1 if (k + sx) % 2 else -1
                s.beam((sx * HX, y0, -HZ * way), (sx * HX, y1, HZ * way), 0.05, 0.05, ENAMEL, c, BOTH)
        # El tramo: sube hacia +X por el carril de adelante o hacia -X por el de atrás.
        way = 1 if k % 2 == 0 else -1
        z = -LANE * way
        lead = lambda t: -way * STEPS * DEEP / 2 + way * t
        for i in range(STEPS):
            yt, x = y0 + RISE * (i + 1), lead((i + 0.5) * DEEP)
            if i == STEPS - 1:
                # El último escalón es el borde del descanso.
                s.solid((x, yt - 0.06, z), (DEEP, 0.12, 1.06))
            else:
                s.solid((x, yt - 0.09, z), (DEEP, 0.18, 1.06))
            s.box((x, yt - 0.02, z), (DEEP + 0.02, 0.04, 1.06), RUST, s.tint(0.08, 0.80), NEAR, step=3)
            s.box((x - way * DEEP / 2, yt - 0.05, z), (0.02, 0.07, 1.06), RUST, (0.5, 0.46, 0.42), NEAR, step=3)
        s.beam((lead(0), y0 + 0.2, z), (lead(STEPS * DEEP), y1 - 0.02, z), 1.0, 0.04, RUST, (0.6, 0.55, 0.5), FAR)
        for e in (-1, 1):
            s.beam((lead(0.02), y0 + 0.16, z + e * 0.545), (lead(STEPS * DEEP - 0.06), y1 - 0.14, z + e * 0.545), 0.035, 0.17, RUST, (0.62, 0.56, 0.5), NEAR)
        # Barandas del tramo: la de afuera y la que separa los dos carriles.
        for zz in (z - 0.60 * way, z + 0.555 * way):
            a, b = Vector((lead(DEEP / 2), y0 + RISE, zz)), Vector((lead((STEPS - 0.5) * DEEP), y1, zz))
            for h, r in ((0.98, 0.021), (0.52, 0.013)):
                s.tube(a + Vector((0, h, 0)), b + Vector((0, h, 0)), r, sides=5, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=NEAR)
            for q in (0, 0.5, 1):
                p = a.lerp(b, q)
                s.tube(p - Vector((0, 0.08, 0)), p + Vector((0, 0.98, 0)), 0.016, sides=4, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=NEAR)
            for q in range(2):
                s.solid((lead((1.5 + 3 * q) * DEEP), y0 + RISE * (3 * q + 2) + 0.42, zz), (3 * DEEP, 1.7, 0.05), open=True)
        # Descanso del final, salvo el último, que ya es el mirador.
        if k == FLIGHTS - 1:
            continue
        x = way * (STEPS * DEEP / 2 + REST / 2)
        grate(s, (x, y1, 0), (REST, 2.36), 14, RUST, s.tint(0.05, 0.72))
        jump = k == 5
        sides = [((x + way * (REST / 2 - 0.02), -1.18), (x + way * (REST / 2 - 0.02), 1.18))] if not jump else []
        sides += [((x - REST / 2, sz * 1.18), (x + REST / 2, sz * 1.18)) for sz in (-1, 1)]
        for (xa, za), (xb, zb) in sides:
            for h, r in ((1.0, 0.022), (0.55, 0.013)):
                s.tube((xa, y1 + h, za), (xb, y1 + h, zb), r, sides=5, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=NEAR)
            for q in (0.0, 1.0):
                s.tube((xa + (xb - xa) * q, y1, za + (zb - za) * q), (xa + (xb - xa) * q, y1 + 1.0, za + (zb - za) * q), 0.018, sides=4, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=NEAR)
            s.solid(((xa + xb) / 2, y1 + 0.5, (za + zb) / 2), (max(0.05, abs(xb - xa)), 1.0, max(0.05, abs(zb - za))), open=True)
    if part == 0:
        for sx in (-1, 1):
            for sz in (-1, 1):
                s.box((sx * HX, 0.36, sz * HZ), (0.42, 0.26, 0.42), "concrete_mossy", lods=BOTH)
                s.solid((sx * HX, 1.3, sz * HZ), (0.16, 2.2, 0.16))

# --- La plataforma de la antena de plato: se le cayó la pasarela y quedaron las dos vigas -------------------------------------------------------------
s.chunk("c05")
YM = level(6)
PX0, PX1 = -5.60, -3.20
grate(s, ((PX0 + PX1) / 2, YM, 0), (PX1 - PX0, 2.0), 12, RUST, (0.72, 0.66, 0.6), along="z")
for z in (-0.80, 0.80):
    s.beam((-HX, YM - 0.16, z), (PX0 + 0.05, YM - 0.16, z), 0.12, 0.16, RUST, (0.78, 0.70, 0.62), BOTH)
    s.solid(((-HX + PX1) / 2, YM - 0.16, z), (PX1 + HX - 0.02, 0.16, 0.12))
    s.beam((-HX, YM - 2.3, z), (PX0 + 0.3, YM - 0.2, z), 0.07, 0.07, RUST, (0.78, 0.70, 0.62), BOTH)
s.beam((-HX - 0.25, YM - 0.02, 0.15), (-HX - 0.05, YM - 1.5, 0.45), 0.7, 0.04, RUST, (0.6, 0.54, 0.5), NEAR)
for (xa, za), (xb, zb) in (((PX0, -0.98), (PX1, -0.98)), ((PX0, 0.98), (PX1, 0.98)), ((PX0 + 0.02, -0.98), (PX0 + 0.02, 0.98))):
    for h, r in ((1.0, 0.022), (0.55, 0.013)):
        s.tube((xa, YM + h, za), (xb, YM + h, zb), r, sides=5, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=BOTH if h == 1.0 else NEAR)
    for q in (0.0, 0.5, 1.0):
        s.tube((xa + (xb - xa) * q, YM, za + (zb - za) * q), (xa + (xb - xa) * q, YM + 1.0, za + (zb - za) * q), 0.018, sides=4, mat=RUST, tint=(0.8, 0.72, 0.64), caps=False, lods=NEAR)
    s.solid(((xa + xb) / 2, YM + 0.5, (za + zb) / 2), (max(0.05, abs(xb - xa)), 1.0, max(0.05, abs(zb - za))), open=True)
s.spot((-5.05, YM, 0.0), math.pi / 2, grade=1)


def dish(r, deep, tint=WHITE, sides=22, horn=True):
    """Plato de antena mirando a -Z local."""
    s.stack.append(s.M.copy())
    s.M = s.M @ Matrix.Rotation(-math.pi / 2, 4, "X")
    prof = [(r * t, deep * t * t) for t in (0.04, 0.35, 0.65, 0.88, 1.0)]
    lathe(s, prof, ENAMEL, sides, [c * 0.9 for c in tint], BOTH, inside=True)
    lathe(s, [(q, y - 0.03) for q, y in prof], ENAMEL, sides, [c * 0.7 for c in tint], BOTH)
    ring(s, (0, deep, 0), r, 0.022, "y", sides, RUST, (0.7, 0.62, 0.56))
    if horn:
        for k in range(3):
            a = 2 * math.pi * k / 3 + 0.4
            s.tube((math.cos(a) * r * 0.9, deep * 0.82, math.sin(a) * r * 0.9), (0, r * 0.95, 0), 0.014, sides=4, mat=RUST, caps=False, lods=NEAR)
        s.tube((0, r * 0.85, 0), (0, r * 1.05, 0), 0.07, 0.05, sides=8, mat=PAINT, tint=GREY, lods=NEAR)
    for k in range(6):
        a = math.pi * k / 3
        s.beam((math.cos(a) * 0.1, -0.05, math.sin(a) * 0.1), (math.cos(a) * r * 0.85, deep * 0.66, math.sin(a) * r * 0.85), 0.03, 0.05, RUST, lods=NEAR)
    s.pop()


s.push(PX0 - 0.55, YM + 1.05, -0.25, 1.35, 0.10)
s.tube((0, 0, 0.4), (0, 0, 0.0), 0.07, sides=8, mat=RUST)
dish(0.95, 0.24)
s.pop()
s.push(PX0 - 0.55, YM + 1.05, -0.25, 1.35)
s.solid((0, 0, -0.12), (1.80, 1.80, 0.30))
s.pop()
s.beam((PX0 + 0.02, YM + 1.0, -0.3), (PX0 - 0.35, YM + 1.05, -0.28), 0.08, 0.08, RUST, lods=BOTH)

# --- El mirador --------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c06")
MX, MZ = 3.2, 2.5
# El hueco: el carril de atrás, donde llega el último tramo.
VX0, VX1, VZ0, VZ1 = -0.90, 1.35, 0.02, 1.16
for x0, x1, z0, z1, along in ((-MX, MX, -MZ, VZ0, "x"), (-MX, VX0, VZ0, MZ, "x"), (VX1, MX, VZ0, MZ, "x"), (VX0, VX1, VZ1, MZ, "x")):
    grate(s, ((x0 + x1) / 2, TOP, (z0 + z1) / 2), (x1 - x0, z1 - z0), max(5, round((z1 - z0) / 0.15)), RUST, s.tint(0.04, 0.74), along=along)
for sx in (-1, 1):
    for sz in (-1, 1):
        s.beam((sx * HX, TOP - 1.9, sz * HZ), (sx * (MX - 0.15), TOP - 0.12, sz * (MZ - 0.15)), 0.08, 0.08, ENAMEL, WHITE, BOTH)
for x in (-MX + 0.1, -HX, HX, MX - 0.1):
    s.beam((x, TOP - 0.17, -MZ), (x, TOP - 0.17, MZ), 0.08, 0.16, RUST, (0.7, 0.62, 0.55), BOTH)
edge = [(-MX, -MZ), (MX, -MZ), (MX, MZ), (-MX, MZ)]
for (xa, za), (xb, zb) in zip(edge, edge[1:] + edge[:1]):
    a, b = Vector((xa, TOP, za)), Vector((xb, TOP, zb))
    n = max(2, round((b - a).length / 1.3))
    for i in range(n):
        p = a.lerp(b, i / n)
        s.tube(p, p + Vector((0, 1.08, 0)), 0.024, sides=5, mat=RUST, tint=(0.82, 0.74, 0.66), caps=False)
    for h in (1.06, 0.70, 0.36):
        s.tube(a + Vector((0, h, 0)), b + Vector((0, h, 0)), 0.024 if h > 1 else 0.014, sides=5, mat=RUST, tint=(0.82, 0.74, 0.66), caps=False, lods=BOTH if h > 1 else NEAR)
    s.beam(a + Vector((0, 0.07, 0)), b + Vector((0, 0.07, 0)), 0.012, 0.14, RUST, (0.62, 0.56, 0.5), NEAR)
    s.solid(((xa + xb) / 2, TOP + 0.54, (za + zb) / 2), (max(0.06, abs(xb - xa)), 1.08, max(0.06, abs(zb - za))), open=True)
for (xa, za), (xb, zb) in (((VX0, VZ0), (VX1, VZ0)), ((VX1, VZ0), (VX1, VZ1)), ((VX0 + 0.3, VZ1), (VX1, VZ1))):
    for h in (1.0, 0.52):
        s.tube((xa, TOP + h, za), (xb, TOP + h, zb), 0.02 if h == 1.0 else 0.013, sides=5, mat=RUST, tint=(0.82, 0.74, 0.66), caps=False, lods=NEAR)
    for q in (0.0, 1.0):
        s.tube((xa + (xb - xa) * q, TOP, za + (zb - za) * q), (xa + (xb - xa) * q, TOP + 1.0, za + (zb - za) * q), 0.018, sides=4, mat=RUST, caps=False, lods=NEAR)
    s.solid(((xa + xb) / 2, TOP + 0.5, (za + zb) / 2), (max(0.05, abs(xb - xa)), 1.0, max(0.05, abs(zb - za))), open=True)
s.spot((2.35, TOP, -1.95), 0.0, grade=2)
# El último operador durmió acá: lona contra el viento, colchón, prismáticos.
fly = lambda u, v: (-1.95 + 1.15 * u, TOP + 1.62 - 0.72 * v - 0.10 * math.sin(math.pi * v) * (1 - u * u), -2.42 + 1.75 * v)
rag(s, fly, [i / 4 - 1 for i in range(9)], [i / 5 for i in range(6)], lambda u, v: fbm((u * 1.8, v * 2.2, 9.0), 3) - 0.24, CLOTH, (0.52, 0.56, 0.34), (0, 1, 0.3), (0.28, 0.30, 0.19), lods=BOTH)
for x in (-3.0, -0.85):
    s.tube((x, TOP + 1.0, -2.45), (x, TOP + 1.64, -2.45), 0.02, sides=5, mat=RUST, lods=NEAR)
    s.tube((x, TOP, -0.70), (x, TOP + 0.92, -0.70), 0.02, sides=5, mat=RUST, lods=NEAR)
s.box((-1.95, TOP + 0.06, -1.85), (1.75, 0.11, 0.72), CLOTH, (0.62, 0.54, 0.42), BOTH, step=1)
crate(s, -2.75, TOP, 1.75, (0.62, 0.42, 0.48), 0.2, (0.62, 0.56, 0.48))
radio(s, -2.75, TOP + 0.42, 1.75, 0.35, (0.40, 0.26, 0.28), (0.44, 0.49, 0.28))
s.tube((2.95, TOP, 1.0), (2.95, TOP + 1.25, 1.0), 0.03, sides=6, mat=RUST, lods=NEAR)
for q in (-0.05, 0.05):
    s.tube((2.80, TOP + 1.32, 1.0 + q), (3.10, TOP + 1.30, 1.0 + q), 0.035, 0.05, sides=8, mat=PAINT, tint=(0.30, 0.34, 0.24), lods=NEAR)

# Tramo de arriba: reticulado fino, dipolos y la luz roja.
s.chunk("c07")
LZ = -0.66
bays = 7
half = lambda t: 0.46 - 0.22 * t
for i in range(bays):
    t0, t1 = i / bays, (i + 1) / bays
    y0, y1 = TOP + (PEAK - TOP) * t0, TOP + (PEAK - TOP) * t1
    c = RED if i % 2 else WHITE
    h0, h1 = half(t0), half(t1)
    at = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for j, (sx, sz) in enumerate(at):
        nx, nz = at[(j + 1) % 4]
        s.beam((sx * h0, y0, LZ + sz * h0), (sx * h1, y1, LZ + sz * h1), 0.07, 0.07, ENAMEL, c, BOTH)
        s.beam((sx * h1, y1, LZ + sz * h1), (nx * h1, y1, LZ + nz * h1), 0.04, 0.04, ENAMEL, c, NEAR)
        s.beam((sx * h0, y0, LZ + sz * h0), (nx * h1, y1, LZ + nz * h1), 0.035, 0.035, ENAMEL, c, BOTH)
s.solid((0, TOP + 2.0, LZ), (0.92, 4.0, 0.92), open=True)
for k in range(4):
    a = k * math.pi / 2 + 0.6
    d = Vector((math.cos(a), 0, math.sin(a)))
    y = TOP + 4.4 + 1.15 * k
    root = Vector((0, y, LZ))
    s.tube(root, root + d * 1.35, 0.03, sides=5, mat=RUST, caps=False)
    s.tube(root + d * 1.35 - Vector((0, 1.0, 0)), root + d * 1.35 + Vector((0, 1.0, 0)), 0.035, sides=6, mat=PAINT, tint=WHITE)
s.push(0.75, TOP + 3.3, LZ - 0.15, -0.9)
dish(0.55, 0.15, sides=16)
s.pop()
s.push(-0.62, TOP + 5.2, LZ + 0.35, 2.3)
dish(0.42, 0.12, sides=14, horn=False)
s.pop()
s.tube((0, PEAK, LZ), (0, PEAK + 0.35, LZ), 0.05, sides=8, mat=RUST)
s.box((0, PEAK + 0.02, LZ), (0.6, 0.04, 0.6), RUST, lods=BOTH)
s.tube((0, PEAK + 0.35, LZ), (0, PEAK + 0.75, LZ), 0.15, 0.13, sides=12, mat="lamp_glow", tint=(1.0, 0.10, 0.05))
s.tube((0, PEAK + 0.75, LZ), (0, PEAK + 0.82, LZ), 0.17, 0.06, sides=12, mat=RUST)
s.lamp((0, PEAK + 0.55, LZ), 34.0, 0xFF2614)
s.tube((0.28, PEAK, LZ + 0.2), (0.28, PEAK + 2.4, LZ + 0.2), 0.018, 0.006, sides=5, mat=RUST, caps=False)
# Bajadas de coaxil, sueltas por el costado.
for j, x in enumerate((-0.10, 0.0, 0.12)):
    prev = None
    for i in range(12):
        t = i / 11
        y = TOP + 5.5 - (TOP + 5.2) * t
        p = Vector((HX + 0.12 + 0.05 * j, y, -0.5 + x + 0.25 * math.sin(t * 9 + j) * t)) if y < TOP else Vector((x, y, LZ + 0.4))
        if prev:
            s.tube(prev, p, 0.016, sides=4, mat=RUBBER, tint=(0.16, 0.16, 0.16), caps=False, lods=NEAR)
        prev = p

# --- Tensores -------------------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c08")
for k, (gx, gz) in enumerate(((0.0, 9.1), (-7.9, -4.6), (7.9, -4.6))):
    s.push(gx, 0, gz, math.atan2(-gx, -gz))
    s.box((0, 0.22, 0), (0.9, 0.75, 0.9), "concrete_mossy", (0.9, 0.9, 0.86), BOTH, step=0.8)
    s.solid((0, 0.2, 0), (0.9, 0.8, 0.9))
    s.box((0, 0.68, 0), (0.10, 0.22, 0.34), RUST, lods=BOTH)
    s.pop()
    foot = Vector((gx, 0.75, gz))
    flat = Vector((gx, 0, gz)).normalized()
    for y in (14.6, 24.0, 31.5):
        if y < 25:
            top = Vector((max(-HX, min(HX, flat.x * 3)), y, max(-HZ, min(HZ, flat.z * 3))))
        else:
            top = Vector((flat.x * 0.3, y, LZ + flat.z * 0.3))
        if k == 2 and y == 14.6:
            # Éste se cortó: cuelga contra la torre.
            cable(s, top, (HX + 0.7, 5.5, -HZ - 0.5), -0.4, 0.014, 6, RUST, (0.45, 0.42, 0.4), BOTH)
            ring(s, (6.6, 0.06, -3.4), 0.55, 0.014, "y", 14, RUST, (0.45, 0.42, 0.4))
            ring(s, (6.5, 0.09, -3.3), 0.48, 0.014, "y", 14, RUST, (0.45, 0.42, 0.4))
            continue
        cable(s, top, foot, 0.30, 0.014, 5, RUST, (0.45, 0.42, 0.4), BOTH)
        m = top.lerp(foot, 0.93) - Vector((0, 0.07, 0))
        s.tube(m, m + (foot - top).normalized() * 0.45, 0.035, sides=6, mat=RUST, lods=NEAR)

# --- Casilla de equipos -----------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c09")
s.push(-5.6, 0, 3.3, 0.10)
CX, CZ, CF, CH = 1.95, 1.55, 0.18, 2.75
s.box((0, 0.0, -0.3), (2 * CX + 0.4, 2 * CF, 2 * CZ + 1.0), "concrete_worn", (0.84, 0.84, 0.80), BOTH, step=1.0, skip=("-y",))
s.solid((0, 0.0, -0.3), (2 * CX + 0.4, 2 * CF, 2 * CZ + 1.0))
look = dict(thick=0.2, tint=(0.84, 0.86, 0.80), band=((0.62, 0.20, 0.13), 0.75), step=0.42)
masonry(s, (-CX, -CZ), (CX, -CZ), CF, CH, [(0.5, CF, 1.55, 2.2), (2.35, 1.2, 3.35, 2.0)], 1, seed=41.0, **look)
masonry(s, (-CX, CZ), (CX, CZ), CF, CH, [], -1, seed=43.0, bare=0.05, **look)
masonry(s, (-CX, -CZ), (-CX, CZ), CF, CH, [], -1, seed=45.0, **look)
masonry(s, (CX, -CZ), (CX, CZ), CF, CH, [(1.1, 1.9, 1.7, 2.3)], 1, seed=47.0, **look)
s.box((0, CH + 0.10, 0), (2 * CX + 0.8, 0.20, 2 * CZ + 0.8), "concrete_mossy", (0.9, 0.9, 0.86), BOTH, step=1.0)
s.solid((0, CH + 0.10, 0), (2 * CX + 0.8, 0.20, 2 * CZ + 0.8))
s.window((-CX + 2.35, -CZ), (-CX + 3.35, -CZ), 1.2, 2.0, cols=2, rows=1, broken=0.8, mat=RUST)
# La puerta de chapa, arrancada de una bisagra.
s.push(-CX + 0.50, CF, -CZ - 0.14, 2.15, roll=-0.05)
s.box((0.50, 1.0, 0), (1.0, 2.0, 0.045), ENAMEL, (0.44, 0.54, 0.50), BOTH, step=0.6)
s.box((0.86, 1.0, -0.04), (0.10, 0.05, 0.05), RUST, lods=NEAR)
s.solid((0.50, 1.0, 0), (1.0, 2.0, 0.07))
s.pop()
rack(s, 0.35, CF, CZ - 0.42, 0.0)
rack(s, 1.02, CF, CZ - 0.42, 0.0, gone=0.6)
rack(s, 1.60, CF, 0.25, math.pi / 2, gone=0.4)
table(s, 1.15, CF, -0.98, 0.0, (1.2, 0.78, 0.6), PAINT, (0.50, 0.52, 0.48))
radio(s, 0.95, CF + 0.78, -0.95, math.pi - 0.2, (0.50, 0.30, 0.32), (0.50, 0.52, 0.48), True)
s.box((1.45, CF + 0.80, -1.0), (0.24, 0.02, 0.32), "plaster_damp", (0.95, 0.9, 0.74), NEAR)
chair(s, 0.75, CF, -0.25, 2.7, True)
for k in range(6):
    x, z = -0.9 + 0.32 * k, 0.1 + 0.4 * math.sin(k * 1.9)
    s.push(x, CF + 0.03, z, k * 1.1)
    s.box((0, 0, 0), (0.20, 0.03, 0.14), PAINT if k % 2 else RUBBER, s.tint(0.2, 0.5), NEAR)
    s.pop()
cable(s, (0.35, 2.1, CZ - 0.6), (-0.6, 0.25, 0.4), 0.3, 0.010, 7, RUBBER, (0.5, 0.16, 0.12))
cable(s, (1.0, 2.1, CZ - 0.6), (0.2, 0.22, 0.2), 0.2, 0.010, 7, RUBBER, (0.2, 0.2, 0.2))
s.spot((-1.25, CF, 0.95), 0.0, grade=0)
s.lantern(0.1, 2.25, -0.1, reach=10.0)
s.tube((0.1, 2.66, -0.1), (0.1, CH, -0.1), 0.005, sides=4, mat=RUST, lods=NEAR)
s.push(-1.0, CH + 0.20, 0.7, 0.5, 0.5)
dish(0.5, 0.14, sides=14)
s.pop()
s.box((-1.0, CH + 0.3, 0.8), (0.4, 0.2, 0.4), RUST, lods=NEAR)
s.pop()
# Bandeja de cables entre la casilla y la torre.
s.beam((-3.75, 2.62, 2.0), (-HX, 2.80, 0.9), 0.34, 0.05, RUST, (0.72, 0.65, 0.58), BOTH)
for k in range(3):
    s.tube((-3.75, 2.66, 1.92 + 0.08 * k), (-HX, 2.84, 0.82 + 0.08 * k), 0.022, sides=5, mat=RUBBER, tint=(0.16, 0.16, 0.16), caps=False, lods=NEAR)

# --- Grupo electrógeno bajo su tinglado, tambores y paneles -----------------------------------------------------------------------------------------------------------------
s.chunk("c10")
s.push(5.0, 0, 3.6, -0.35)
for x in (-1.45, 1.45):
    for z, y in ((-1.0, 2.55), (1.0, 2.2)):
        s.beam((x, -0.2, z), (x, y, z), 0.10, 0.10, "timber_dark")
        s.solid((x, y / 2, z), (0.12, y, 0.12))
    s.beam((x, 2.62, -1.25), (x, 2.18, 1.25), 0.08, 0.12, "timber_dark")
for i in range(4):
    if i != 2:
        s.sheet((-1.75 + 0.88 * i, 2.74, -1.35), (0.92, 0, 0), (0, -0.48, 2.7), s.pick_sheet(0.6), wavy=i == 0)
s.sheet((0.05, 1.95, -1.25), (0.88, 0.1, 0), (0.1, -1.9, 0.15), "corrugated_rust", wavy=False)
# Techo en 2 tramos respetando el hueco de la chapa faltante i == 2 (x in [0.01, 0.91]) + chapa caída.
s.solid((-0.87, 2.50, 0), (1.76, 0.40, 2.7))
s.solid((1.36, 2.50, 0), (0.90, 0.40, 2.7))
s.solid((0.54, 1.05, -1.18), (0.96, 1.95, 0.14))
generator(s, 0, 0.02, 0.1, 0.0)
s.pop()
s.drum(6.9, 1.7, mat=PAINT, tint=(0.75, 0.72, 0.6))
s.drum(6.3, 1.4, mat=RUST, tint=(0.8, 0.7, 0.6))
s.drum(7.2, 0.8, lying=0.6, mat=PAINT, tint=(0.70, 0.36, 0.26))
cable(s, (3.9, 1.2, 3.2), (HX, 2.8, 1.0), 0.25, 0.014, 6, RUBBER, (0.16, 0.16, 0.16))
s.push(4.6, 0, -2.2, 0.18 + math.pi)
for i, broken in enumerate((False, True, False)):
    x = -1.25 + 1.22 * i
    s.push(x, 0.92, 0, 0, 0.62 if i < 2 else 0.95)
    s.box((0, 0, 0), (1.14, 0.05, 1.5), RUST, STEEL, BOTH, step=2)
    for a in range(3):
        for b in range(4):
            if broken and (a + b) % 3 == 0:
                continue
            s.box((-0.36 + 0.36 * a, 0.03, -0.53 + 0.355 * b), (0.33, 0.012, 0.325), ENAMEL, (0.07, 0.10, 0.20), NEAR, step=2)
    s.pop()
    s.box((x, 0.42, 0.35), (0.07, 1.1, 0.07), RUST, lods=NEAR)
    s.box((x, 0.2, -0.45), (0.07, 0.6, 0.07), RUST, lods=NEAR)
# Paneles inclinados (z<0 sube, z>0 baja): i=0,1 (pitch=0.62, y=0.48..1.36) e i=2 (pitch=0.95, y=0.31..1.53).
s.solid((-0.64, 1.14, -0.31), (2.36, 0.44, 0.62))
s.solid((-0.64, 0.70, 0.31), (2.36, 0.44, 0.62))
s.solid((1.19, 1.22, -0.22), (1.14, 0.62, 0.44))
s.solid((1.19, 0.62, 0.22), (1.14, 0.62, 0.44))
s.pop()

# El plato grande que se vino abajo, clavado de canto.
s.chunk("c11")
s.push(-3.6, 0.72, -5.4, 2.3, -0.75, 0.2)
dish(1.45, 0.40, sides=26)
s.pop()
s.push(-3.6, 0, -5.4, 2.3)
s.solid((0, 0.45, -0.12), (2.84, 0.90, 1.05))
s.solid((0, 1.21, -0.80), (2.40, 0.62, 0.90))
s.pop()
s.beam((-2.6, 0.08, -4.6), (-1.1, 0.10, -3.3), 0.09, 0.09, PAINT, RED, BOTH)
pallet(s, 2.3, 5.2, 2, 0.3)
crate(s, 2.25, 0.28, 5.2, (0.8, 0.5, 0.6), 0.5)

# --- Cerco: postes de caño y alambres, la mitad en el piso -----------------------------------------------------------------------------------------------------------------------
s.chunk("c12")
posts = []
for k in range(17):
    a = math.radians(200 + 20 * k)
    if 0 < k < 16 and k in (8,):
        posts.append(None)
        continue
    r = 9.35
    lean = R.uniform(-0.05, 0.05) if k % 5 != 2 else R.choice((-1, 1)) * R.uniform(0.6, 1.15)
    x, z = math.sin(a) * r, -math.cos(a) * r
    d = Vector((math.sin(a), 0, -math.cos(a)))
    top = Vector((x, 0, z)) + (Vector((0, 1, 0)) + d * lean * -1).normalized() * 1.75
    s.tube((x, -0.2, z), top, 0.035, sides=6, mat=RUST, tint=(0.82, 0.74, 0.68), caps=False)
    if abs(lean) < 0.2:
        s.solid((x, 0.85, z), (0.10, 1.75, 0.10))
    posts.append((Vector((x, 0, z)), top))
for a, b in zip(posts, posts[1:]):
    if not a or not b:
        continue
    for h in (0.25, 0.5, 0.75, 0.97):
        if R.random() < 0.2:
            continue
        cable(s, a[0].lerp(a[1], h), b[0].lerp(b[1], h), R.uniform(0.02, 0.12), 0.006, 3, RUST, (0.6, 0.54, 0.5), BOTH if h == 0.97 else NEAR)
# Hoja del portón, tirada.
s.push(1.5, 0.06, -8.1, 0.5)
for x in (-0.95, 0, 0.95):
    s.tube((x, 0, -0.7), (x, 0, 0.7), 0.025, sides=5, mat=RUST, caps=False)
for z in (-0.7, 0.7):
    s.tube((-0.95, 0, z), (0.95, 0, z), 0.025, sides=5, mat=RUST, caps=False)
s.beam((-0.95, 0, -0.7), (0.95, 0, 0.7), 0.03, 0.03, RUST, lods=NEAR)
s.box((0.3, 0.03, 0.1), (0.62, 0.02, 0.44), ENAMEL, (0.92, 0.78, 0.24), BOTH)
s.pop()
stretch(s)
s.save(OUT, DATA, "antena")
