"""Caleta de pescadores: casillas de colores sobre pilotes, pasarelas, un muelle roto que se salta y la casilla de la punta. Se entra
por un arco de quijadas de ballena.

    blender -b --factory-startup -P fishing_cove.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys
from contextlib import contextmanager

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_rock import buoy, coil, stone, surf
from parts_wreck import CANVAS, PAINT, PLANKS, RUST, TIMBER, boat, cable, cloth, coast, crate, fish_box, net, oar, pad, railing, rope, settle, treads

SHEET, BONE = "corrugated_grey", "concrete_worn"
OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("fishing_cove", seed=53)
R = s.rng
coast(s)

BLUE = (0.42, 0.62, 1.0)
RED, OCHRE, TEAL, WHITE = (1.0, 0.42, 0.32), (1.0, 0.76, 0.32), (0.42, 0.86, 0.84), (1.0, 0.98, 0.92)
WALK, PIER = 0.62, 0.30


@contextmanager
def painted(mat, color):
    """`sheet_wall` elige chapa y tono sola: acá se le dicta la tabla o la chapa y el color de la casilla."""
    pick, tint = s.pick_sheet, s.tint
    s.pick_sheet = lambda rust=0.6: mat

    def toned(spread=0.12, base=1.0):
        t = tint(spread, base)
        # Alguna tabla repuesta, o que ya perdió la pintura.
        return tuple(min(1.0, a * b) for a, b in zip(t, (0.95, 0.92, 0.88) if R.random() < 0.10 else color))
    s.tint = toned
    yield
    del s.pick_sheet, s.tint


def slope(o, along, down, color, mat=SHEET, skip=(), width=0.9):
    """Faldón de chapas planas encimadas, a dos caras: el relieve lo pone la textura."""
    o, along, down = Vector(o), Vector(along), Vector(down)
    n = max(1, round(along.length / width))
    up = along.cross(down).normalized()
    up = -up if up.y < 0 else up
    for i in range(n):
        if i in skip:
            continue
        t = [min(1.0, a * b) for a, b in zip(s.tint(0.16), color)]
        slip = down.normalized() * R.uniform(-0.03, 0.06)
        s.sheet(o + along * (i / n) + up * (0.012 * (i % 2)) + slip, along * (1.05 / n), down, mat if R.random() < 0.7 else "corrugated_rust", t, wavy=False)


def shack(x0, x1, z0, z1, floor, eave, ridge, mat, color, roof, front=(), back=(), left=(), right=(), along="x", foot=-0.6, over=0.35, skip=((), ()), width=0.42, brace=False):
    """Casilla a dos aguas sobre pilotes. Los huecos van por pared: (desde, abajo, hasta, arriba), de menos a más x o z."""
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    gable = lambda t: eave + (ridge - eave) * (1 - abs(t - 0.5) * 2)
    with painted(mat, color):
        s.sheet_wall((x0, z0), (x1, z0), floor, eave, front, 1, width, top=gable if along == "z" else None)
        s.sheet_wall((x0, z1), (x1, z1), floor, eave, back, -1, width, top=gable if along == "z" else None)
        s.sheet_wall((x0, z0), (x0, z1), floor, eave, left, -1, width, top=gable if along == "x" else None)
        s.sheet_wall((x1, z0), (x1, z1), floor, eave, right, 1, width, top=gable if along == "x" else None)
    s.box((cx, floor - 0.05, cz), (x1 - x0 + 0.1, 0.10, z1 - z0 + 0.1), PLANKS, (0.78, 0.72, 0.64), BOTH, step=1.0)
    s.solid((cx, floor - 0.12, cz), (x1 - x0 + 0.16, 0.24, z1 - z0 + 0.16))
    nx, nz = max(1, round((x1 - x0) / 2.4)), max(1, round((z1 - z0) / 2.4))
    for i in range(nx + 1):
        for k in range(nz + 1):
            x, z = lerp(x0 + 0.12, x1 - 0.12, i / nx), lerp(z0 + 0.12, z1 - 0.12, k / nz)
            s.tube((x + R.uniform(-0.05, 0.05), foot, z), (x, floor - 0.08, z), 0.11, 0.10, sides=8, mat=TIMBER, lods=BOTH if floor > 2 or i in (0, nx) else NEAR)
            lo, hi = foot, floor - 0.08
            s.solid((x, (lo + hi) / 2, z), (0.22, hi - lo, 0.22))
    for z in (z0 + 0.1, z1 - 0.1):
        s.beam((x0 - 0.1, floor - 0.2, z), (x1 + 0.1, floor - 0.2, z), 0.10, 0.20, TIMBER, lods=NEAR)
    if along == "x":
        run, a, b = (x1 - x0) + 2 * over, Vector((x0 - over, ridge + 0.09, cz)), (z1 - z0) / 2
        arms = [(Vector((run, 0, 0)), Vector((0, -(ridge - eave) * (1 + over / b), e * (b + over)))) for e in (-1, 1)]
    else:
        run, a, b = (z1 - z0) + 2 * over, Vector((cx, ridge + 0.09, z0 - over)), (x1 - x0) / 2
        arms = [(Vector((0, 0, run)), Vector((e * (b + over), -(ridge - eave) * (1 + over / b), 0))) for e in (-1, 1)]
    for (u, v), gone in zip(arms, skip):
        slope(a, u, v, roof, skip=gone)
        # Tirantes, a la vista de adentro, y el choque del faldón en dos escalones.
        n = max(2, round(run / 1.3))
        for i in range(n + 1):
            p = a + u * lerp(0.02, 0.98, i / n) - Vector((0, 0.09, 0))
            s.beam(p, p + v * 0.98, 0.06, 0.10, TIMBER, lods=NEAR)
        s.beam(a + v - Vector((0, 0.02, 0)), a + v + u - Vector((0, 0.02, 0)), 0.03, 0.16, PLANKS, [c * 0.9 for c in color], BOTH)
        n_sheets = max(1, round(u.length / 0.9))
        spans = []
        i0 = None
        for i in range(n_sheets + 1):
            present = i < n_sheets and i not in gone
            if present and i0 is None:
                i0 = i
            elif not present and i0 is not None:
                spans.append((i0 / n_sheets, i / n_sheets))
                i0 = None
        for t in (0.25, 0.75):
            for f0, f1 in spans:
                c = a + u * ((f0 + f1) / 2) + v * t
                seg = run * (f1 - f0)
                s.solid((c.x, c.y - 0.12, c.z), (seg, 0.34, abs(v.z) / 2 + 0.04) if along == "x" else (abs(v.x) / 2 + 0.04, 0.34, seg))
        for q in (a, a + u):
            s.beam(q, q + v, 0.035, 0.18, PLANKS, WHITE, BOTH)
    s.beam(a + Vector((0, 0.04, 0)), a + arms[0][0] + Vector((0, 0.04, 0)), 0.26, 0.05, SHEET, roof, BOTH)
    for (p0, p1), holes, axis in (((x0, z0), front, 0), ((x0, z1), back, 0), ((x0, z0), left, 1), ((x1, z0), right, 1)):
        for h in holes:
            if h[1] > floor + 0.3:
                q0, q1 = ((p0 + h[0], p1), (p0 + h[2], p1)) if axis == 0 else ((p0, p1 + h[0]), (p0, p1 + h[2]))
                s.window(q0, q1, h[1], h[3], 2, 2, 0.4)


def deck(x0, x1, z0, z1, y, along="z", gone=(), posts=2.6, foot=-2.5, wide=0.19, solid=True, rail=()):
    """Tablado sobre pilotes; `along` = hacia dónde se camina: las tablas van cruzadas. `gone` = tablas que faltan."""
    L, W = (z1 - z0, x1 - x0) if along == "z" else (x1 - x0, z1 - z0)
    s.push((x0 + x1) / 2 if along == "z" else x0, y, z0 if along == "z" else (z0 + z1) / 2, 0.0 if along == "z" else math.pi / 2)
    n = round(L / wide)
    for i in range(n):
        if i in gone:
            continue
        s.push(R.uniform(-0.04, 0.04), R.uniform(-0.008, 0.008), (i + 0.5) * L / n, R.uniform(-0.012, 0.012), 0, R.uniform(-0.008, 0.008))
        s.box((0, -0.025, 0), (W + R.uniform(-0.02, 0.10), 0.05, L / n - 0.018), PLANKS, s.tint(0.16, 0.86), NEAR, step=9, skip=("-y",))
        s.pop()
    s.box((0, -0.03, L / 2), (W, 0.05, L), PLANKS, (0.84, 0.80, 0.74), FAR)
    s.plane((-W / 2, -0.056, 0), (W, 0, 0), (0, 0, L), PLANKS, (0.4, 0.38, 0.35), NEAR, 2.0, (0, -1, 0))
    for e in (-1, 1):
        s.box((e * (W / 2 - 0.12), -0.16, L / 2), (0.11, 0.20, L), TIMBER, None, BOTH, step=2)
    m = max(1, round(L / posts))
    for i in range(m + 1):
        z = lerp(0.12, L - 0.12, i / m)
        for e in (-1, 1):
            up = 0.95 if (e, i) in rail else -0.05
            s.tube((e * (W / 2 + 0.05) + R.uniform(-0.1, 0.1), foot, z), (e * (W / 2 + 0.05), up, z), 0.12, 0.10, sides=9, mat=TIMBER, tint=(0.95, 0.9, 0.84), lods=BOTH)
            if up > 0:
                s.solid((e * (W / 2 + 0.05), up / 2, z), (0.2, up, 0.2))
        s.beam((-W / 2 - 0.15, -0.32, z), (W / 2 + 0.15, -0.32, z), 0.12, 0.16, TIMBER, lods=NEAR)
        if foot < -3 and i % 2 == 0:
            s.beam((-W / 2, -0.4, z + 0.1), (W / 2, -1.7, z + 0.1), 0.05, 0.12, TIMBER, lods=NEAR)
    if solid:
        s.solid((0, -0.15, L / 2), (W, 0.30, L))
    s.pop()


def trap(x, y, z, yaw=0.0, roll=0.0, solid=True):
    """Trampa de centolla: jaula de caño en cono cortado, con su red."""
    s.push(x, y, z, yaw, 0.0, roll)
    rings = ((0.62, 0.03), (0.52, 0.32), (0.34, 0.60))
    n = 12
    at = lambda r, h, i: (math.cos(2 * math.pi * i / n) * r, h, math.sin(2 * math.pi * i / n) * r)
    for r, h in rings:
        for i in range(n):
            s.tube(at(r, h, i), at(r, h, i + 1), 0.014, sides=4, mat=RUST, tint=(0.75, 0.58, 0.5), caps=False, lods=NEAR)
    for i in range(0, n, 2):
        s.tube(at(*rings[0], i), at(*rings[2], i), 0.014, sides=4, mat=RUST, tint=(0.75, 0.58, 0.5), caps=False, lods=NEAR)
    for (r0, h0), (r1, h1) in zip(rings, rings[1:]):
        for i in range(n):
            s.tube(at(r0, h0, i), at(r1, h1, i + 1), 0.006, sides=3, mat=CANVAS, tint=(0.95, 0.55, 0.30), caps=False, lods=NEAR)
            s.tube(at(r0, h0, i + 1), at(r1, h1, i), 0.006, sides=3, mat=CANVAS, tint=(0.95, 0.55, 0.30), caps=False, lods=NEAR)
    if solid:
        s.solid((0, 0.3, 0), (0.95, 0.6, 0.95), open=True)
    s.pop()


def fish(p, size=0.5, yaw=0.0):
    """Pescado abierto, colgado de la cola."""
    s.push(p[0], p[1], p[2], yaw)
    t = s.tint(0.2, 0.9)
    tone = (t[0], t[1] * 0.86, t[2] * 0.66)
    w = size * 0.17
    for e in (-1, 1):
        ring = [(0, 0, 0), (w * 0.35, -size * 0.12, 0.01), (w, -size * 0.45, 0.025), (w * 0.8, -size * 0.8, 0.02), (0, -size, 0), (-w * 0.8, -size * 0.8, 0.02), (-w, -size * 0.45, 0.025), (-w * 0.35, -size * 0.12, 0.01)]
        s.poly([(a, b, c * e) for a, b, c in ring], (0, 0, e), [(a * 1.5, b * 1.5) for a, b, _ in ring], CANVAS, tone, NEAR)
        s.poly([(0, 0, 0.004 * e), (w * 0.9, size * 0.14, 0.004 * e), (-w * 0.9, size * 0.14, 0.004 * e)], (0, 0, e), [(0, 0), (0.1, 0.1), (0, 0.1)], CANVAS, [c * 0.8 for c in tone], NEAR)
    s.pop()


def rack(x, z, yaw, length=4.6, count=26):
    """Secadero: dos caballetes, varas y el pescado que quedó."""
    s.push(x, 0, z, yaw)
    for e in (-1, 1):
        for w in (-1, 1):
            s.tube((e * length / 2, -0.4, w * 0.75), (e * length / 2, 2.35, -w * 0.12), 0.05, 0.04, sides=7, mat=PLANKS, tint=(0.75, 0.68, 0.58), lods=BOTH)
        s.beam((e * length / 2, 1.1, -0.5), (e * length / 2, 1.1, 0.5), 0.05, 0.06, PLANKS, (0.7, 0.64, 0.55), NEAR)
        s.solid((e * length / 2, 0.8, 0), (0.12, 1.6, 0.9), open=True)
    lines = ((2.14, 0.0), (1.55, 0.32), (1.55, -0.32))
    for y, w in lines:
        s.tube((-length / 2 - 0.2, y, w), (length / 2 + 0.2, y, w), 0.028, sides=6, mat=PLANKS, tint=(0.78, 0.7, 0.6), lods=BOTH)
    for i in range(count):
        y, w = lines[i % 3]
        if R.random() < 0.85:
            fish((lerp(-length / 2 + 0.25, length / 2 - 0.25, (i + R.uniform(-0.3, 0.3)) / count), y - 0.09, w + 0.01), R.uniform(0.42, 0.62), R.uniform(-0.5, 0.5))
    s.pop()


# --- Entrada: arco de quijadas y sendero de tablas --------------------------------------------------------------------------------
s.chunk("c00")
s.push(-0.6, 0, -12.4, 0.06)
for e in (-1, 1):
    def jaw(u, v, e=e):
        """Un hueso curvo que se afina: `u` da la vuelta y `v` sube."""
        c = Vector((e * (1.75 + 0.35 * math.sin(math.pi * v) - 1.70 * v ** 2.6), -0.4 + 4.9 * v ** 0.86, 0.12 * math.sin(3 * v)))
        r, a = (0.24 * (1 - 0.70 * v) + 0.02) * (1 + 0.16 * noise.noise((e * 3.0, v * 5, 0))), 2 * math.pi * u
        return c + Vector((math.cos(a) * r * 0.75, 0.25 * r * math.cos(a) * e, math.sin(a) * r * 1.15))
    for lod, n, m in ((0, 12, 14), (1, 6, 5)):
        surf(s, jaw, [i / n for i in range(n + 1)], [k / m for k in range(m + 1)], BONE, lambda u, v, p: [c * (0.9 + 0.35 * noise.noise(p * 1.7)) for c in (1.0, 0.95, 0.82)], (lod,), lambda u, v, p: (u, p.y * UV), flip=True)
    s.solid((e * 1.85, 1.2, 0), (0.42, 2.6, 0.42))
rope(s, (-1.4, 3.1, 0.05), (1.4, 3.1, 0.05), 0.35, 0.02)
s.lantern(0.0, 2.32, 0.05, reach=16.0)
s.pop()
for i in range(15):
    s.push(-0.5 + 0.35 * math.sin(i * 0.5), 0.02, -11.2 + i * 0.72, R.uniform(-0.10, 0.10))
    s.box((0, 0, 0), (1.25, 0.05, 0.30), PLANKS, s.tint(0.16, 0.85), NEAR, step=9, skip=("-y",))
    s.pop()
rack(-6.6, -8.6, 0.16)
rack(4.4, -9.2, -0.22, 4.2, 24)
for i, (x, z, yaw) in enumerate(((-3.6, -9.9, 0.4), (-3.5, -9.3, 0.2), (-3.55, -9.6, 0.3))):
    fish_box(s, x, 0.27 * (i // 2), z, yaw)
s.solid((-3.55, 0.27, -9.6), (0.78, 0.54, 1.08), 0.3)

# --- Casilla roja: la que tiene quien duerma -----------------------------------------------------------------------------------------
s.chunk("c01")
A = (-10.6, -5.2, -3.9, 0.3, 0.75)
shack(*A[:4], A[4], 3.15, 4.55, PLANKS, RED, (0.70, 0.74, 0.76), front=((1.2, 1.65, 2.2, 2.6), (3.35, 0.75, 4.4, 2.85)), back=((2.0, 1.65, 3.4, 2.6),), right=((1.5, 0.75, 2.6, 2.85),), left=((1.5, 1.65, 2.6, 2.6),))
s.push(-6.7, 0, -5.0)
deck(-1.6, 1.4, 0.0, 1.05, 0.75, "z", foot=-0.6, posts=1.2)
treads(s, (0, 0, -0.85), (0, 0.75, 0.0), 1.2, 0.36, PLANKS, sides=TIMBER)
s.pop()
s.plank_door((-7.24, -3.92), 1.02, 2.05, -1.9, y=0.76)
# Catre, mesa, silla, estufa con caño, repisa y la caja abajo de la ventana del fondo.
s.chunk("c02")
F = 0.75
s.push(-9.85, F, -1.3)
s.box((0, 0.34, 0), (0.90, 0.06, 2.0), PLANKS, s.tint(0.1, 0.8), NEAR, step=9)
for sx in (-0.4, 0.4):
    for sz in (-0.92, 0.92):
        s.box((sx, 0.24 if sz < 0 else 0.4, sz), (0.07, 0.48 if sz < 0 else 0.8, 0.07), TIMBER, None, NEAR)
pad(s, (0, 0.44, 0), (0.84, 0.15, 1.9), (0.72, 0.70, 0.62))
pad(s, (0.02, 0.53, -0.3), (0.92, 0.06, 1.25), (0.70, 0.30, 0.26))
pad(s, (0, 0.56, 0.7), (0.62, 0.12, 0.36), (0.95, 0.92, 0.85))
s.solid((0, 0.28, 0), (0.9, 0.56, 2.0))
s.pop()
s.push(-7.6, F, -0.35)
s.box((0, 0.74, 0), (1.25, 0.05, 0.75), PLANKS, s.tint(0.1, 0.9), NEAR, step=9)
for sx in (-0.54, 0.54):
    for sz in (-0.3, 0.3):
        s.box((sx, 0.36, sz), (0.06, 0.72, 0.06), PLANKS, s.tint(0.1, 0.75), NEAR)
s.tube((0.25, 0.77, 0.05), (0.25, 0.80, 0.05), 0.12, sides=14, mat=PAINT, tint=(0.95, 0.94, 0.9), lods=NEAR)
s.tube((-0.05, 0.77, 0.16), (-0.05, 0.87, 0.16), 0.042, sides=9, mat=PAINT, tint=(0.35, 0.5, 0.7), lods=NEAR)
s.box((-0.4, 0.87, 0.1), (0.34, 0.20, 0.16), TIMBER, (1, 0.8, 0.6), NEAR)
s.solid((0, 0.38, 0), (1.25, 0.78, 0.75))
s.push(0.1, 0, -0.75, 0.5)
s.box((0, 0.44, 0), (0.42, 0.04, 0.42), PLANKS, s.tint(0.1, 0.8), NEAR)
s.box((0, 0.76, -0.2), (0.42, 0.34, 0.03), PLANKS, s.tint(0.1, 0.8), NEAR)
for sx in (-0.18, 0.18):
    for sz in (-0.18, 0.18):
        s.box((sx, 0.22 if sz > 0 else 0.46, sz), (0.04, 0.44 if sz > 0 else 0.92, 0.04), PLANKS, s.tint(0.1, 0.75), NEAR)
s.pop()
s.pop()
s.push(-9.85, F, -3.3)
s.tube((0, 0.12, 0), (0, 0.72, 0), 0.27, 0.25, sides=14, mat=RUST, tint=(0.40, 0.36, 0.35), lods=BOTH)
s.tube((0, 0.72, 0), (0, 0.76, 0), 0.30, sides=14, mat=RUST, tint=(0.34, 0.31, 0.30), lods=NEAR)
for a in (0.5, 2.6, 4.7):
    s.tube((math.cos(a) * 0.2, 0, math.sin(a) * 0.2), (math.cos(a) * 0.2, 0.14, math.sin(a) * 0.2), 0.02, sides=5, mat=RUST, lods=NEAR)
s.tube((0, 0.76, 0), (0, 4.3, 0), 0.075, sides=10, mat=RUST, tint=(0.55, 0.45, 0.40))
s.tube((0, 4.35, 0), (0, 4.42, 0), 0.16, 0.03, sides=10, mat=RUST, tint=(0.55, 0.45, 0.40), lods=NEAR)
s.solid((0, 0.38, 0), (0.6, 0.78, 0.6))
s.pop()
s.box((-7.4, F + 1.75, 0.12), (1.6, 0.035, 0.24), PLANKS, s.tint(0.1, 0.8), NEAR)
for i in range(6):
    s.tube((-8.05 + i * 0.25, F + 1.77, 0.12), (-8.05 + i * 0.25, F + 1.77 + (0.13, 0.2, 0.1)[i % 3], 0.12), (0.05, 0.035, 0.06)[i % 3], sides=8, mat=PAINT, tint=s.tint(0.4, 0.75), lods=NEAR)
settle(s, (-6.0, F, -0.35), math.pi / 2, 0)
s.lantern(-8.1, F + 1.95, -1.9, reach=10.0)

# --- Pasarelas y casilla ocre: depósito de redes --------------------------------------------------------------------------------------------
s.chunk("c03")
deck(-5.15, 0.05, -2.5, -1.2, WALK, "x", gone=(9, 17), foot=-0.6)
deck(-3.7, -2.4, -1.2, 8.3, WALK, "z", gone=(20, 33, 34), foot=-3.2)
s.push(-0.35, 0, 0)
treads(s, (1.25, 0, -1.85), (0.40, WALK, -1.85), 1.2, 0.36, PLANKS)
s.pop()
B = (-8.4, -3.85, 4.0, 8.0, 0.72)
shack(*B[:4], B[4], 2.95, 4.15, SHEET, OCHRE, (0.62, 0.70, 0.74), right=((1.3, 0.72, 2.6, 2.75),), left=((1.2, 1.5, 2.6, 2.4),), front=((1.6, 1.5, 2.8, 2.4),), foot=-3.4, skip=((2,), ()), width=0.84)
settle(s, (-7.6, B[4], 7.2), 0.15, 0)
for i in range(3):
    s.tube((-8.2 + 0.05 * i, B[4] + 1.9 - 0.1 * i, 4.5 + i), (-8.2 + 0.05 * i, B[4] + 1.9 - 0.1 * i, 4.6 + i), 0.05, sides=6, mat=PLANKS, lods=NEAR)
net(s, lambda u, v: (-8.18 + 0.25 * math.sin(math.pi * v) + 0.10 * math.sin(u * 9), B[4] + 1.9 - 1.5 * v - 0.18 * math.sin(math.pi * u * 2) ** 2, 4.4 + 2.2 * u), 10, 7, 0.007, (0.30, 0.62, 0.52))
for i in range(5):
    fish_box(s, -4.5 + R.uniform(-0.04, 0.04), B[4] + 0.27 * (i % 3), 7.3 - 0.62 * (i // 3), math.pi / 2 + R.uniform(-0.1, 0.1))
s.solid((-4.5, B[4] + 0.4, 7.3), (0.5, 0.8, 0.75))
s.solid((-4.5, B[4] + 0.27, 6.68), (0.5, 0.54, 0.72))
coil(s, -5.6, B[4], 4.7, 0.3, 5)
buoy(s, -6.6, B[4], 4.65, 0.26, (0.95, 0.45, 0.2), 0.7, 0.6)

# --- Muelle: 22 m, con un tramo caído que se salta ----------------------------------------------------------------------------------------------
s.chunk("c04")
PX, HALF = 1.2, 1.0
G0, G1 = 14.4, 16.9
deck(PX - HALF, PX + HALF, 2.6, G0, PIER, "z", gone=(21, 38, 39, 55, 61), foot=-4.6, rail=((-1, 1), (-1, 2), (-1, 3), (1, 4)))
s.chunk("c05")
deck(PX - HALF, PX + HALF, G1, 24.4, PIER, "z", gone=(1, 2, 13, 27), foot=-5.3, rail=((-1, 1), (-1, 2), (1, 0)))
deck(PX - 2.6, PX + 2.6, 24.4, 28.6, PIER, "z", gone=(19,), foot=-5.3, posts=2.1, rail=((-1, 0), (1, 0), (1, 2), (-1, 2)))
for i in range(2):
    rope(s, (PX - HALF - 0.05, PIER + 0.85, 5.2 + 2.95 * i), (PX - HALF - 0.05, PIER + 0.85, 8.15 + 2.95 * i), 0.22, 0.02)
rope(s, (PX - HALF - 0.05, PIER + 0.85, G1 + 2.5), (PX - HALF - 0.05, PIER + 0.85, G1 + 5.0), 0.2, 0.02)
# El tramo caído: largueros quebrados, tablas que cuelgan y pilotes solos.
for a, b in (((PX - 0.85, PIER - 0.15, G0 - 0.1), (PX - 0.7, -2.0, G0 + 1.9)), ((PX + 0.85, PIER - 0.15, G1 + 0.1), (PX + 1.1, -1.9, G1 - 1.6)), ((PX + 0.9, PIER - 0.18, G0 - 0.1), (PX + 1.0, PIER - 0.5, G0 + 0.7))):
    s.beam(a, b, 0.11, 0.20, TIMBER, lods=BOTH)
for i in range(6):
    z = G0 + 0.15 + i * 0.24
    s.push(PX - 0.35 + R.uniform(-0.2, 0.2), PIER - 0.35 - i * 0.27, z, R.uniform(-0.3, 0.3), -0.8, R.uniform(-0.2, 0.2))
    s.box((0, 0, 0), (1.5 - 0.12 * i, 0.045, 0.17), PLANKS, s.tint(0.16, 0.75), NEAR, step=9)
    s.pop()
for e, up in ((-1, -0.5), (1, -0.1)):
    s.tube((PX + e * 1.05, -4.8, 15.7), (PX + e * 1.0 + 0.08, up, 15.6), 0.12, 0.09, sides=9, mat=TIMBER)

# --- La casilla de la punta: balanza, ganchos y lo que valía la pena guardar ----------------------------------------------------------------------
s.chunk("c06")
D = (PX - 1.55, PX + 1.55, 25.6, 28.3, PIER + 0.12)
shack(*D[:4], D[4], 2.75, 3.75, PLANKS, BLUE, (0.86, 0.40, 0.30), front=((0.95, D[4], 2.1, 2.5),), left=((0.8, 1.3, 1.9, 2.15),), right=((0.8, 1.3, 1.9, 2.15),), foot=-4.0, over=0.3)
s.plank_door((PX - 0.62, 25.57), 1.05, 2.0, 2.25, y=D[4], solid=True)
settle(s, (PX + 0.55, D[4], 27.75), 0.0, 1)
fish_box(s, PX - 1.1, D[4], 27.9, 0.2)
fish_box(s, PX - 1.1, D[4] + 0.27, 27.9, 0.1)
s.solid((PX - 1.1, D[4] + 0.27, 27.9), (0.72, 0.54, 0.46), 0.15)
s.lantern(PX, 2.78, 25.15, arm=(0.0, 0.45), reach=26.0)
s.tube((PX + 2.45, PIER, 28.4), (PX + 2.45, 4.6, 28.4), 0.05, 0.035, sides=8, mat=PLANKS, tint=(0.9, 0.85, 0.78))
cloth(s, lambda u, v: (PX + 2.45 + 1.0 * u, 4.5 - 0.62 * v - 0.18 * u * u, 28.4 + 0.10 * math.sin(u * 7 + v)), 8, 4, (0.95, 0.24, 0.18), scale=3)
# Pescante de la punta, con el gancho.
s.tube((PX - 2.3, PIER - 0.1, 25.0), (PX - 2.3, 2.6, 25.0), 0.07, sides=9, mat=RUST, tint=(0.7, 0.58, 0.5))
s.beam((PX - 2.3, 2.55, 25.0), (PX - 3.9, 2.95, 25.0), 0.08, 0.10, RUST, (0.7, 0.58, 0.5))
s.solid((PX - 2.3, 1.4, 25.0), (0.2, 2.4, 0.2))
cable(s, (PX - 3.85, 2.9, 25.0), (PX - 3.85, 0.6, 25.0), 0, 0.012, lods=BOTH)
for x, y, z in ((PX + 1.95, PIER, 24.95), (PX + 1.95, PIER + 0.62, 24.98), (PX - 2.0, PIER, 27.6)):
    trap(x, y, z, R.uniform(0, 1), solid=y < 0.5)

# --- Casilla celeste en lo alto: la del vigía -------------------------------------------------------------------------------------------------------
s.chunk("c07")
H = 2.9
C = (6.6, 10.4, -3.4, 0.2, H)
shack(*C[:4], H, H + 2.35, H + 3.4, PLANKS, TEAL, (0.80, 0.46, 0.34), front=((0.8, H + 0.85, 2.9, H + 1.75),), left=((1.9, H, 3.0, H + 2.1),), back=((1.0, H + 0.85, 2.8, H + 1.75),), right=((1.2, H + 0.85, 2.4, H + 1.75),), along="z", foot=-0.8, brace=True)
s.box((5.95, H - 0.05, -1.35), (1.4, 0.10, 4.0), PLANKS, s.tint(0.1, 0.85), BOTH, step=1)
s.solid((5.95, H - 0.12, -1.35), (1.4, 0.24, 4.0))
for z in (-3.2, 0.5):
    s.tube((5.4, -0.5, z), (5.4, H - 0.1, z), 0.10, sides=8, mat=TIMBER)
    s.solid((5.4, H / 2, z), (0.22, H, 0.22))
treads(s, (5.9, 0, -6.35), (5.9, H, -3.35), 1.0, 0.37, PLANKS, rail=1, sides=TIMBER)
railing(s, [(6.5, H, 0.6), (5.3, H, 0.6), (5.3, H, -3.3)], 0.95, 0.035, 1.3, PLANKS, (0.85, 0.80, 0.72), bars=2)
for a, b in (((6.75, 0.3, -3.28), (10.25, H - 0.3, -3.28)), ((10.28, 0.3, -3.2), (10.28, H - 0.3, 0.0)), ((10.25, 0.3, 0.08), (6.75, H - 0.3, 0.08))):
    s.beam(a, b, 0.06, 0.14, TIMBER, lods=BOTH)
# Adentro: mesa con radio frente a la ventana, banco y la caja.
s.box((8.9, H + 0.74, -3.0), (1.7, 0.05, 0.6), PLANKS, s.tint(0.1, 0.9), NEAR, step=9)
for x in (8.1, 9.7):
    s.box((x, H + 0.36, -3.0), (0.06, 0.72, 0.5), PLANKS, s.tint(0.1, 0.75), NEAR)
s.solid((8.9, H + 0.38, -3.0), (1.7, 0.78, 0.6))
s.box((9.2, H + 0.93, -3.05), (0.55, 0.32, 0.30), PAINT, (0.45, 0.52, 0.42), NEAR)
s.tube((8.5, H + 0.77, -3.0), (8.5, H + 0.93, -3.0), 0.06, sides=9, mat=PAINT, tint=(0.8, 0.35, 0.25), lods=NEAR)
s.tube((8.9, H, -2.35), (8.9, H + 0.44, -2.35), 0.17, sides=10, mat="bark_log", lods=NEAR)
settle(s, (9.6, H, -0.45), 0.0, 0)
s.lantern(6.1, H + 2.0, 0.3, arm=(0.45, -0.2), reach=22.0)
# Veleta con forma de pez.
s.tube((8.5, H + 3.4, -1.6), (8.5, H + 4.7, -1.6), 0.02, sides=5, mat=RUST, lods=BOTH)
for e in (-1, 1):
    ring = [(-0.55, 0, 0), (-0.2, 0.16, 0), (0.25, 0.13, 0), (0.5, 0.02, 0), (0.75, 0.18, 0), (0.75, -0.18, 0), (0.5, -0.02, 0), (0.25, -0.13, 0), (-0.2, -0.16, 0)]
    for part in (ring[:4] + ring[6:], ring[3:7]):
        s.poly([(8.5 + a, H + 4.55 + b, -1.6 + 0.01 * e) for a, b, _ in part], (0, 0, e), [(a, b) for a, b, _ in part], RUST, (0.9, 0.7, 0.55), BOTH)

# Debajo: un bote a medio calafatear, trampas y tambores.
s.chunk("c08")
s.push(8.6, 0.30, -1.5, 0.12)
boat(s, 4.0, 1.45, 0.58, (0.62, 0.60, 0.55), (0.62, 0.60, 0.55), rows=6, cols=10)
s.pop()
for z in (-2.6, -0.4):
    s.box((8.6, 0.14, z), (1.3, 0.28, 0.18), TIMBER, None, BOTH, step=9)
for x, y, z in ((11.6, 0, -2.6), (11.7, 0.62, -2.55), (11.5, 0, -1.2), (12.2, 0, 0.4)):
    trap(x, y, z, R.uniform(0, 1))
net(s, lambda u, v: (11.0 - 0.15 * math.sin(math.pi * v) + 0.9 * u, 2.5 - 2.1 * v - 0.35 * math.sin(math.pi * u), 1.2 + 3.4 * u + 0.4 * v), 13, 8, 0.008, (0.88, 0.50, 0.28))
for a, b in (((10.95, -0.4, 1.1), (10.95, 2.7, 1.1)), ((11.95, -0.8, 4.7), (11.95, 2.6, 4.7))):
    s.tube(a, b, 0.055, sides=7, mat=PLANKS, tint=(0.75, 0.68, 0.58))
    s.solid(((a[0] + b[0]) / 2, 1.1, a[2]), (0.14, 3.0, 0.14))
rope(s, (10.95, 2.55, 1.1), (11.95, 2.5, 4.7), 0.35, 0.02)

# --- Varadero y botes ------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c09")
fall = lambda z: 0.10 - 0.145 * (z - 2.6)
for e in (-0.6, 0.6):
    s.beam((7.6 + e, fall(2.6), 2.6), (7.6 + e, fall(14.0), 14.0), 0.16, 0.18, TIMBER, lods=BOTH)
for i in range(9):
    z = 3.0 + i * 1.3
    s.box((7.6 + R.uniform(-0.1, 0.1), fall(z) - 0.16, z), (2.1, 0.16, 0.22), TIMBER, None, NEAR, step=9)
    if i % 2:
        for e in (-0.8, 0.8):
            s.tube((7.6 + e, fall(z) - 2.4, z), (7.6 + e, fall(z) - 0.1, z), 0.08, sides=7, mat=TIMBER, lods=NEAR)
s.push(7.6, fall(6.4) + 0.12, 6.4, 0.0, 0.144)
boat(s, 4.9, 1.75, 0.70, (0.96, 0.46, 0.34), (0.94, 0.90, 0.80))
s.pop()
# Malacate para subirlo.
s.push(7.6, 0, 1.7)
for e in (-0.45, 0.45):
    s.beam((e, -0.2, 0.2), (e, 0.85, 0), 0.10, 0.12, TIMBER)
    s.beam((e, -0.2, -0.3), (e, 0.85, 0), 0.08, 0.10, TIMBER, lods=NEAR)
s.tube((-0.6, 0.72, 0), (0.6, 0.72, 0), 0.13, sides=12, mat=PLANKS, tint=(0.7, 0.62, 0.5))
s.tube((0.62, 0.72, 0), (0.62, 1.05, 0.1), 0.02, sides=6, mat=RUST, lods=NEAR)
s.solid((0, 0.45, 0), (1.2, 0.9, 0.5))
s.pop()
rope(s, (7.6, 0.72, 1.85), (7.6, fall(3.9) + 0.7, 3.95), 0.06, 0.02)
# Uno dado vuelta sobre caballetes, y otro en la arena con sus remos.
s.push(1.6, 1.02, -6.0, 1.35, 0.0, math.pi)
boat(s, 4.2, 1.55, 0.6, (0.42, 0.80, 0.80), (0.95, 0.92, 0.84), solid=False)
s.pop()
s.push(1.6, 0, -6.0, 1.35)
for z in (-1.1, 1.2):
    s.box((0, 0.36, z), (1.5, 0.10, 0.12), TIMBER, None, NEAR, step=9)
    for e in (-0.6, 0.6):
        s.beam((e, -0.1, z - 0.2), (e, 0.36, z), 0.07, 0.07, TIMBER, lods=NEAR)
        s.beam((e, -0.1, z + 0.2), (e, 0.36, z), 0.07, 0.07, TIMBER, lods=NEAR)
s.solid((0, 0.52, 0.1), (1.35, 1.0, 3.6))
s.pop()
s.push(-11.6, 0.02, 3.2, -0.5, 0.0, 0.16)
boat(s, 4.4, 1.6, 0.62, (1.0, 0.74, 0.30), (0.40, 0.58, 0.74))
oar(s, (0.3, 0.55, -1.2), (0.45, 0.62, 1.6))
s.pop()
# La lancha grande, amarrada cerca de la punta.
s.push(PX + 2.55, -1.72, 20.6, math.pi + 0.05, 0.0, 0.05)
boat(s, 6.4, 2.2, 0.98, (0.96, 0.94, 0.88), (0.90, 0.36, 0.28), solid=False)
s.box((0, 1.25, -0.75), (1.35, 1.15, 1.5), PLANKS, (0.96, 0.94, 0.88), BOTH, step=0.8)
s.box((0, 1.86, -0.72), (1.6, 0.07, 1.8), PLANKS, (0.90, 0.36, 0.28), BOTH, step=0.9)
for e in (-1, 1):
    s.box((e * 0.684, 1.42, -0.75), (0.012, 0.42, 0.95), "glass_dirty", (1, 1, 1), NEAR)
s.box((0, 1.42, -1.508), (1.0, 0.42, 0.012), "glass_dirty", (1, 1, 1), NEAR)
s.tube((0, 1.9, -0.4), (0, 3.4, -0.4), 0.04, sides=7, mat=PLANKS, tint=(0.8, 0.72, 0.6))
s.solid((0, 0.52, 0.2), (1.9, 1.0, 5.2))
s.solid((0, 1.45, -0.75), (1.4, 0.9, 1.5))
s.pop()
rope(s, (PX + 2.5, -0.55, 17.7), (PX + 1.05, PIER + 0.5, 17.1), 0.12, 0.022)
rope(s, (PX + 2.55, -0.7, 23.5), (PX + 2.6, PIER + 0.5, 24.5), 0.10, 0.022)

# --- Vida de todos los días: tendedero, leña, boyas --------------------------------------------------------------------------------------------------------
s.chunk("c10")
for x, z in ((-13.0, -5.2), (-12.2, -9.2)):
    s.tube((x, -0.4, z), (x, 2.1, z), 0.05, sides=7, mat=PLANKS, tint=(0.75, 0.68, 0.58))
    s.solid((x, 0.9, z), (0.12, 2.4, 0.12))
rope(s, (-13.0, 2.0, -5.2), (-12.2, 2.0, -9.2), 0.18, 0.010)
for t, wide, high, color in ((0.2, 0.7, 0.8, (0.42, 0.52, 0.66)), (0.45, 0.5, 0.95, (0.94, 0.90, 0.82)), (0.72, 0.8, 0.62, (0.90, 0.42, 0.30))):
    a = Vector((lerp(-13.0, -12.2, t), 2.0 - 0.72 * t * (1 - t), lerp(-5.2, -9.2, t)))
    cloth(s, lambda u, v: (a.x + 0.2 * (u - 0.5) * wide + 0.14 * v * v, a.y - high * v, a.z - (u - 0.5) * wide + 0.02 * math.sin(v * 5)), 5, 5, color, scale=4)
for i in range(11):
    row = i // 5
    x = -11.9 + 0.24 * (i % 5) + 0.12 * row
    s.tube((x, 0.12 + 0.21 * row, -4.4), (x, 0.12 + 0.21 * row, -3.75), 0.12, sides=8, mat="bark_log", tint=(0.9, 0.82, 0.7), lods=NEAR)
s.solid((-11.4, 0.3, -4.1), (1.2, 0.6, 0.7))
for x, y, z, r, color in ((-1.3, 0, -3.9, 0.36, (0.95, 0.42, 0.2)), (-1.9, 0, -4.5, 0.28, (0.95, 0.82, 0.3)), (3.6, 0, -1.0, 0.40, (0.85, 0.28, 0.2))):
    buoy(s, x, y, z, r, color, R.uniform(0.3, 1.0), R.uniform(0, 3))
for x, z in ((3.5, 0.9), (4.15, 0.6)):
    s.drum(x, z, tint=R.choice([(0.45, 0.60, 0.72), (0.80, 0.70, 0.40)]))
crate(s, 3.0, 0, 2.2, (0.9, 0.7, 0.8), 0.3)
for i in range(6):
    fish_box(s, (2.7, 2.75, 2.72, -4.4, -4.35, -4.42)[i], (0, 0.27, 0.54, 0, 0.27, 0.54)[i], (-3.0, -3.02, -2.98, -5.2, -5.24, -5.2)[i], R.uniform(-0.1, 0.1) + (0.3 if i < 3 else 1.2))
s.solid((2.72, 0.40, -3.0), (0.74, 0.80, 0.48), 0.3)
s.solid((-4.39, 0.40, -5.21), (0.74, 0.80, 0.48), 1.2)
for x, z, size in ((12.6, 5.0, 1.5), (13.4, 3.4, 1.0), (-13.3, 6.6, 1.7), (-12.2, 8.6, 1.2), (4.4, 12.6, 1.1)):
    y = -0.15 if z < 4 else -0.15 - 0.17 * (z - 4)
    stone(s, (x, y, z), (size * 1.3, size * 0.9, size), "rock_quarry", (0.62, 0.60, 0.56), BOTH, 0.2, 2, yaw=R.uniform(0, 3))
    s.solid((x, y, z), (size, size * 0.75, size * 0.8))
s.save(OUT, DATA, "caleta de pescadores")
