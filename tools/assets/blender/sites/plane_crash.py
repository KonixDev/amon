"""Avión caído: un bimotor de transporte partido en el monte. A la cabina se entra por la rotura; a la bodega, solo por el techo, subiendo
por el ala arrancada. La carga que largó quedó colgada del paracaídas, entre los troncos quebrados.

    blender -b --factory-startup -P plane_crash.py -- <carpeta de salida> <carpeta blood/sites>
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Matrix, Vector, noise
from common_site import BOTH, FAR, NEAR, UV, Site, lerp
from parts_rock import fbm, lathe, stone, surf
from parts_wreck import BARK, PAINT, PLANKS, RUST, STEEL, TIMBER, cable, clamp, cloth, crate, mound, net, pad, rope, sacks, settle, smooth, trunk

OUT, DATA = sys.argv[sys.argv.index("--") + 1:][:2]
s = Site("plane_crash", seed=71)
R = s.rng

# El avión se escribe con la nariz hacia -z y el ala derecha hacia +x. La franja corre bajo las ventanillas.
SKIN = "concrete_worn"
ALU, STRIPE, DARK, EARTH = (1.0, 1.0, 0.98), (0.95, 0.34, 0.20), (0.46, 0.47, 0.47), (0.56, 0.47, 0.38)
AT, TURN, LEAN = (2.5, 1.0), -1.22, math.radians(3)
MID, WIDE, HIGH, FLOOR = 1.30, 1.50, 1.55, 0.40
NOSE, BACK, WALL, COCKPIT = -9.0, 3.5, -0.8, -5.2
HOLE = (-4.0, -1.4)
# Grados desde la panza: los cortes caen en los bordes de la franja, las ventanillas y el agujero del techo.
HALF = [0, 11, 22, 32, 42, 51, 60, 68, 76, 84, 92, 98, 107, 117, 125, 133, 142, 152, 159, 166, 173, 180]
RING = HALF + [360 - a for a in reversed(HALF[:-1])]


def plane_frame():
    s.push(AT[0], 0, AT[1], TURN, 0.0, LEAN)


def section(z):
    """Centro, medio ancho y medio alto del fuselaje: la nariz se cierra y baja."""
    k = math.sqrt(max(0.0, 1 - clamp((-5.4 - z) / 3.6) ** 2.2))
    return MID - 0.28 * (1 - k), WIDE * k, HIGH * k


def body(z, deg, inset=0.0):
    y, w, h = section(z)
    a = math.radians(deg)
    return Vector((math.sin(a) * max(0.0, w - inset), y - math.cos(a) * max(0.0, h - inset), z))


def tail(z, deg, inset=0.0):
    """La cola: se afina hacia atrás y sube la panza."""
    t = clamp(z / 6.6)
    w, h = lerp(1.46, 0.20, t ** 1.25), lerp(1.50, 0.34, t ** 1.1)
    a = math.radians(deg)
    return Vector((math.sin(a) * max(0.0, w - inset), MID + 0.62 * t ** 1.3 - math.cos(a) * max(0.0, h - inset), z))


def metal(u, v, p):
    """Aluminio: paños apenas distintos, tierra abajo y óxido en las costuras."""
    n = 0.88 + 0.26 * fbm((p.x * 0.6, p.y * 0.6, p.z * 0.6), 3) + 0.05 * noise.cell(Vector((math.floor(p.z / 0.9), math.floor(v / 40) if abs(v) > 2 else 0, 3.0)))
    return n


def skinned(fn, zs, windows, lods_z, ragged=None, gone=None, stripe=True):
    """Fuselaje: afuera pintado con su franja, adentro oscuro, con los huecos de `windows(z, grados)` y `gone(z, grados)`."""
    def at(z, a, inset=0.0):
        p = fn(z, a, inset)
        if ragged and abs(z - ragged[0]) < 1e-6:
            p.z += ragged[1] * (0.45 * noise.noise((math.sin(math.radians(a)) * 1.9 + 7, math.cos(math.radians(a)) * 1.9, 2.0)) + 0.35 * noise.noise((a * 0.11, 5.0, 1.0)))
        return p
    band = lambda a: 76 < a < 92 or 268 < a < 284
    cut = lambda z, a: bool(windows(z, a) or (gone and gone(z, a)))
    patch = lambda z, a: noise.noise((math.floor(z / 0.9) * 1.3 + 0.7, math.floor(a / 46) * 2.1, 6.0)) > 0.30
    uv = lambda z, a, p: (a / 360 * 5, p.z * UV)
    white = lambda z, a, p: [c * metal(z, a, p) * (1 - 0.35 * clamp((0.5 - p.y) / 0.9)) for c in ALU]
    red = lambda z, a, p: [c * metal(z, a, p) for c in STRIPE]
    kinds = ((SKIN, white, lambda z, a: not (stripe and band(a)) and not patch(z, a)), (PAINT, white, lambda z, a: not (stripe and band(a)) and patch(z, a)), (SKIN, red, lambda z, a: stripe and band(a)))
    for mat, tone, mine in kinds:
        surf(s, at, zs, RING, mat, tone, NEAR, uv, keep=lambda z, a: mine(z, a) and not cut(z, a), flip=True)
    surf(s, at, zs, RING, "glass_dirty", (1, 1, 1), NEAR, uv, keep=lambda z, a: bool(windows(z, a)), flip=True)
    surf(s, lambda z, a: at(z, a, 0.06), zs, RING, SKIN, lambda z, a, p: [c * metal(z, a, p) for c in DARK], NEAR, uv, keep=lambda z, a: not cut(z, a))
    ring = [0, 50, 73, 76, 92, 95, 152, 180, 208, 265, 268, 284, 287, 310, 360]
    surf(s, at, lods_z, ring, SKIN, lambda z, a, p: red(z, a, p) if stripe and a in (76, 92, 268, 284) else white(z, a, p), FAR, uv, keep=(lambda z, a: not gone(z, a)) if gone else None, flip=True)
    surf(s, lambda z, a: at(z, a, 0.06), lods_z, ring, SKIN, DARK, FAR, uv, keep=(lambda z, a: not gone(z, a)) if gone else None)
    if ragged:
        # Canto de la rotura y lenguas de chapa.
        for a, b in zip(RING, RING[1:]):
            q = [at(ragged[0], a), at(ragged[0], b), at(ragged[0], b, 0.06), at(ragged[0], a, 0.06)]
            s.poly(q, (0, 0, ragged[1]), [(p.x * UV, p.y * UV) for p in q], SKIN, (0.8, 0.8, 0.78), NEAR)
            if R.random() < 0.45:
                tip = (q[0] + q[1]) / 2 + Vector((R.uniform(-0.15, 0.15), R.uniform(-0.1, 0.12), ragged[1] * R.uniform(0.15, 0.55)))
                out = ((q[0] + q[1]) / 2 - Vector((0, MID, ragged[0])))
                for way in (1, -1):
                    s.poly([q[0], q[1], tip], out * way, [(0, 0), (0.2, 0), (0.1, 0.25)], SKIN, ALU if way > 0 else DARK, NEAR)


RIB = [22, 42, 60, 76, 92, 117, 133, 152, 166, 180, 194, 208, 227, 243, 268, 284, 300, 318, 338]


def frames(fn, zs, skip=lambda z, a: False):
    """Cuadernas del fuselaje, por dentro."""
    for z in zs:
        for a, b in zip(RIB, RIB[1:]):
            if not skip(z, (a + b) / 2):
                s.beam(fn(z, a, 0.10), fn(z, b, 0.10), 0.05, 0.07, SKIN, (0.52, 0.54, 0.50), NEAR)


def wing(length, c0, c1, thick=0.15, sweep=0.3, tip=STRIPE, torn=(True, False), n=9):
    """Ala: la raíz en x = 0 y la punta en x = -length; el borde de ataque hacia -z."""
    prof = [(0.0, 0.0), (0.06, 0.42), (0.25, 0.50), (0.55, 0.40), (0.82, 0.18), (1.0, 0.02), (0.82, -0.10), (0.55, -0.24), (0.25, -0.34), (0.06, -0.28), (0.0, 0.0)]

    def shape(t, k):
        c = lerp(c0, c1, t)
        x, y = prof[int(k)]
        if tip and not torn[1] and t > 0.94:
            c *= 0.86
        off = 0.0
        if (t == 0 and torn[0]) or (t == 1 and torn[1]):
            off = 0.30 * noise.noise((x * 5 + 11, 3.0 + t, c0)) + 0.12 * noise.noise((k * 2.7, 1.0, t))
        return Vector((-length * t + off, y * c * thick, (x - 0.38) * c + sweep * t))
    ks = list(range(len(prof)))
    for lod, ts, kk in ((0, [i / n for i in range(n + 1)], ks), (1, [0, 0.5, 1], [0, 2, 5, 8, 10])):
        surf(s, shape, ts, kk, SKIN, lambda t, k, p: [c * (0.90 + 0.28 * fbm((p.x * 0.5, k * 0.2, p.z * 0.5), 3)) for c in (tip if tip and not torn[1] and t > 0.85 else ALU)], (lod,),
             lambda t, k, p: (t * length * UV, (k if k < 6 else 10 - k) * c0 * 0.18 * UV))
        for t, way in ((0, 1), (1, -1)):
            ring = [shape(t, k) for k in kk[:-1]]
            s.poly(ring, (way, 0, 0), [(p.z * UV, p.y * UV) for p in ring], SKIN, DARK if torn[0 if t == 0 else 1] else (tip or ALU), (lod,))
    # Alerón: la ranura y los remaches de las costillas.
    for t in (0.12, 0.34, 0.56, 0.78):
        a, b = shape(t, 2), shape(t, 4)
        s.beam(a + Vector((0, 0.004, 0)), b + Vector((0, 0.004, 0)), 0.035, 0.012, SKIN, (0.62, 0.64, 0.62), NEAR)
    s.beam(shape(0.45, 4) + Vector((0, 0.004, 0)), shape(0.92, 4) + Vector((0, 0.004, 0)), 0.03, 0.012, SKIN, (0.3, 0.3, 0.3), NEAR)
    if torn[0]:
        for i in range(5):
            p = shape(0, (1, 2, 3, 7, 8)[i])
            s.beam(p, p + Vector((R.uniform(0.25, 0.7), R.uniform(-0.2, 0.12), R.uniform(-0.1, 0.1))), 0.05, 0.05, SKIN, (0.7, 0.7, 0.68), NEAR)


def engine(prop=0.0, stopped=True):
    """Motor en estrella con su capó, mirando a -z: el eje en el origen."""
    cowl = [(0.50, -0.46), (0.60, -0.44), (0.68, -0.30), (0.70, 0.0), (0.66, 0.40), (0.52, 0.62)]
    s.stack.append(s.M.copy())
    s.M = s.M @ Matrix.Rotation(math.pi / 2, 4, "X")
    for lod, n in ((0, 20), (1, 8)):
        lathe(s, cowl, SKIN, n * (1 if lod == 0 else 2), lambda u, v, p: [c * (0.85 + 0.3 * noise.noise(p * 1.5)) for c in (STRIPE if v <= 2 else ALU)], (lod,), smooth=True)
    lathe(s, [(0.60, -0.42), (0.62, 0.55)], RUST, 20, (0.42, 0.38, 0.36), NEAR, inside=True)
    s.pop()
    s.tube((0, 0, 0.5), (0, 0, 0.0), 0.56, sides=14, mat=RUST, tint=(0.40, 0.36, 0.34))
    s.tube((0, 0, 0.1), (0, 0, -0.34), 0.20, sides=12, mat=RUST, tint=(0.55, 0.50, 0.46), lods=NEAR)
    for i in range(9):
        a = 2 * math.pi * i / 9
        d = Vector((math.cos(a), math.sin(a), 0))
        s.tube(d * 0.18 + Vector((0, 0, -0.10)), d * 0.50 + Vector((0, 0, -0.10)), 0.095, sides=8, mat=RUST, tint=(0.52, 0.47, 0.43), lods=NEAR)
    s.tube((0, 0, -0.34), (0, 0, -0.66), 0.15, 0.04, sides=12, mat=PAINT, tint=(0.9, 0.88, 0.8), lods=NEAR)
    for i in range(3):
        a = prop + 2 * math.pi * i / 3
        d, e = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        # Las palas, dobladas hacia atrás por el golpe.
        path = [(0.10, -0.50, 0.10), (0.55, -0.52, 0.17), (1.00, -0.42, 0.18), (1.32, -0.12, 0.15), (1.48, 0.25, 0.09)]
        for (r0, z0, w0), (r1, z1, w1) in zip(path, path[1:]):
            q = [d * r0 + e * w0 * 0.6 + Vector((0, 0, z0 - 0.04)), d * r0 - e * w0 * 0.6 + Vector((0, 0, z0 + 0.04)), d * r1 - e * w1 * 0.6 + Vector((0, 0, z1 + 0.04)), d * r1 + e * w1 * 0.6 + Vector((0, 0, z1 - 0.04))]
            for way in (1, -1):
                s.poly([p + Vector((0, 0, 0.012 * way)) for p in q], (0, 0, way), [(0, 0), (0.1, 0), (0.1, 0.4), (0, 0.4)], PAINT if r1 < 1.4 else SKIN, (0.36, 0.36, 0.36) if r1 < 1.4 else (1.0, 0.72, 0.2), BOTH if way < 0 else NEAR)


def disc(z, fn, way, mat, tint, inset=0.07, lods=BOTH):
    ring = [fn(z, a, inset) for a in range(0, 360, 24)]
    s.poly(ring, (0, 0, way), [(p.x * UV, p.y * UV) for p in ring], mat, tint, lods)


# --- El surco que abrió al caer, la tierra amontonada y el campo de restos ------------------------------------------------------------------
s.chunk("c00")
s.push(AT[0], 0, AT[1], TURN)


def bed(u, v):
    z = lerp(-9.0, 17.2, v)
    w = 1.9 + 0.45 * noise.noise((z * 0.4, 1.0, 0)) + 0.35 * noise.noise((z * 1.3, 4.0, 0))
    return (lerp(-w, w, u) + 0.35 * math.sin(z * 0.22), 0.035 + 0.02 * noise.noise((u * 4, z, 0)), z)


mound(s, bed, 6, 22, tint=(0.42, 0.35, 0.29))
for side, runs in ((-1, ((3.9, 9.4), (10.4, 16.8))), (1, ((4.4, 7.6), (9.0, 16.2)))):
    for z0, z1 in runs:
        def ridge(u, v, side=side, z0=z0, z1=z1):
            z = lerp(z0, z1, v)
            lift = 0.62 * math.sin(math.pi * u) ** 1.2 * smooth(min(v, 1 - v) * 5) * (1 + 0.6 * noise.noise((z * 0.9, u * 2, side * 5)))
            return (side * (1.75 + 1.7 * u + 0.25 * noise.noise((z * 0.7, side, 1))) + 0.35 * math.sin(z * 0.22), lift - 0.03, z)
        mound(s, ridge, 7, max(6, round((z1 - z0) * 2.2)), tint=EARTH)
        n = max(1, round((z1 - z0) / 3.2))
        for i in range(n):
            z = lerp(z0 + 0.4, z1 - 0.4, (i + 0.5) / n)
            s.solid((side * 2.55 + 0.35 * math.sin(z * 0.22), 0.17, z), (0.9, 0.38, (z1 - z0 - 0.8) / n))


def nose_heap(u, v):
    a, r = 2 * math.pi * u, 3.1 * v
    lift = 1.35 * (1 - v) ** 1.1 * (1 + 0.35 * noise.noise((math.cos(a) * 1.5, math.sin(a) * 1.5, v * 2)))
    return (math.cos(a) * r * 1.05, lift - 0.04, -9.3 + math.sin(a) * r * 0.62)


mound(s, nose_heap, 22, 8, tint=EARTH)
s.solid((0, 0.2, -9.3), (3.6, 0.44, 2.2))
s.solid((0, 0.55, -9.3), (1.9, 0.8, 1.2))
for i in range(26):
    z, side = R.uniform(-10.5, 16.5), R.choice((-1, 1))
    big = R.uniform(0.14, 0.42)
    stone(s, (side * R.uniform(1.7, 3.7), big * 0.2, z), (big * 1.2, big * 0.8, big), "rock_quarry", (0.56, 0.46, 0.36), cuts=1, yaw=R.uniform(0, 3))
s.pop()

# --- Fuselaje: cabina, bodega y nariz ----------------------------------------------------------------------------------------------------------
s.chunk("c01")
plane_frame()
PANES = [2.55, 1.65, 0.75, -0.15, -1.05, -1.95, -2.85, -3.75]
zs = sorted({NOSE, -8.92, -8.7, -8.3, -7.8, -7.3, -6.75, -6.1, -5.5, COCKPIT, HOLE[0], HOLE[1], BACK, 3.05, *[z + e for z in PANES for e in (-0.19, 0.19)]})
side_pane = lambda a: 98 < a < 117 or 243 < a < 262
shield = lambda z, a: -6.75 < z < -6.1 and 98 < a < 262 or -6.1 < z < -5.5 and (98 < a < 133 or 227 < a < 262)
opened = lambda z, a: HOLE[0] < z < HOLE[1] and 152 < a < 208
skinned(body, zs, lambda z, a: shield(z, a) or (side_pane(a) and any(abs(z - q) < 0.19 for q in PANES)), [NOSE, -8.3, -6.75, -5.4, HOLE[0], HOLE[1], BACK], (BACK, 1), opened)
s.chunk("c02")
frames(body, (3.0, 2.1, 1.2, 0.3, -1.45, -2.4, -3.3, -4.2), opened)
def seams(fn, zs, angles, span):
    """Costuras del forro: tiras finas alrededor y a lo largo."""
    for z in zs:
        for a, b in zip(angles, angles[1:]):
            s.beam(fn(z, a, -0.004), fn(z, b, -0.004), 0.030, 0.012, SKIN, (0.70, 0.72, 0.70), NEAR)
    for a in (42, 133, 227, 318):
        cuts = [lerp(*span, i / 5) for i in range(6)]
        for z0, z1 in zip(cuts, cuts[1:]):
            if not opened(z0 + 0.01, a) or fn is tail:
                s.beam(fn(z0, a, -0.004), fn(z1, a, -0.004), 0.030, 0.012, SKIN, (0.70, 0.72, 0.70), NEAR)


seams(body, (3.3, 1.2, -0.6, -4.6, -5.5), [42, 60, 76, 92, 98, 117, 133, 152, 180, 208, 227, 243, 262, 268, 284, 300, 318], (BACK - 0.6, -5.4))
seams(body, (-2.4,), [42, 60, 76, 92, 98, 117, 133, 152], (BACK - 0.6, -5.4))
# Labios de chapa del agujero, hacia afuera.
for z0 in (HOLE[0], HOLE[1]):
    for a in (152, 166, 180, 194):
        q = [body(z0, a), body(z0, a + 14)]
        way = -1 if z0 == HOLE[0] else 1
        up = [p + Vector((R.uniform(-0.05, 0.05), R.uniform(0.10, 0.32), way * R.uniform(0.05, 0.25))) for p in q]
        for face in (1, -1):
            s.poly([q[0], q[1], up[1], up[0]], (0, 0.5, face), [(0, 0), (0.2, 0), (0.2, 0.2), (0, 0.2)], SKIN, ALU if face == way else DARK, NEAR)
for a in (152, 208):
    n = 6
    for i in range(n):
        z0, z1 = [lerp(HOLE[0], HOLE[1], k / n) for k in (i, i + 1)]
        q = [body(z0, a), body(z1, a)]
        lift = [Vector((math.copysign(R.uniform(0.02, 0.16), 180 - a), R.uniform(0.06, 0.26), 0)) for _ in q]
        for face in (1, -1):
            s.poly([q[0], q[1], q[1] + lift[1], q[0] + lift[0]], (face, 0.2, 0), [(0, 0), (0.2, 0), (0.2, 0.15), (0, 0.15)], SKIN, ALU if (face > 0) == (a < 180) else DARK, NEAR)
edge = 1.20
s.plane((-edge, FLOOR, COCKPIT), (2 * edge, 0, 0), (0, 0, BACK - COCKPIT - 0.1), PAINT, (0.60, 0.62, 0.58), BOTH, 0.8, (0, 1, 0))
s.plane((-edge, FLOOR - 0.05, BACK - 0.1), (2 * edge, 0, 0), (0, 0.05, 0), PAINT, (0.5, 0.5, 0.48), NEAR, 9, (0, 0, 1))
for x in (-0.55, 0.0, 0.55):
    s.box((x, FLOOR + 0.012, (WALL + COCKPIT) / 2), (0.07, 0.024, WALL - COCKPIT - 0.1), RUST, STEEL, NEAR, step=9)
for z, ways in ((WALL, (1, -1)), (COCKPIT, (1,))):
    for way in ways:
        disc(z + 0.03 * way, body, way, SKIN, (0.62, 0.66, 0.60))
# La puerta de la bodega, trabada: del otro lado se corrió la carga.
s.box((0, FLOOR + 0.93, WALL + 0.06), (0.78, 1.84, 0.05), PAINT, (0.66, 0.70, 0.62), BOTH, step=0.7)
s.tube((0.28, FLOOR + 0.95, WALL + 0.08), (0.28, FLOOR + 0.95, WALL + 0.15), 0.05, sides=8, mat=RUST, tint=STEEL, lods=NEAR)
s.beam((-0.7, FLOOR + 0.6, WALL + 0.12), (0.6, FLOOR + 1.35, WALL + 0.12), 0.05, 0.09, RUST, STEEL, NEAR)
# Choque.
s.solid((0, FLOOR / 2 - 0.1, (COCKPIT + BACK) / 2), (2.5, FLOOR + 0.2, BACK - COCKPIT - 0.1))
for e in (-1, 1):
    s.solid((e * 1.40, 1.17, (COCKPIT + BACK) / 2 - 0.1), (0.16, 2.44, BACK - COCKPIT))
    s.solid((e * 1.13, 2.46, (COCKPIT + BACK) / 2 - 0.1), (0.56, 0.26, BACK - COCKPIT))
    s.solid((e * 0.82, 2.66, sum(HOLE) / 2), (0.10, 0.24, HOLE[1] - HOLE[0]))
s.solid((0, 2.74, (HOLE[1] + BACK) / 2 - 0.1), (1.74, 0.20, BACK - HOLE[1]))
s.solid((0, 2.74, (HOLE[0] - 5.6) / 2), (1.74, 0.20, HOLE[0] + 5.6))
s.solid((0, 1.4, WALL), (2.7, 2.6, 0.14))
s.solid((0, 1.1, -6.3), (2.5, 2.6, 2.2))
s.solid((0, 0.9, -8.0), (1.7, 1.6, 1.4))
# Mástil de la antena y el cable cortado.
s.tube((0, 2.8, 2.7), (0, 3.5, 2.85), 0.035, 0.02, sides=6, mat=SKIN, tint=ALU, lods=BOTH)
cable(s, (0, 3.45, 2.85), (-1.3, 0.8, 4.2), 0.25, 0.008, 7)

# --- Adentro: asientos en la cabina; en la bodega, la carga que hace de escalera y la caja militar ---------------------------------------------------
s.chunk("c03")


def seat(x, z, y=FLOOR, yaw=0.0, tilt=0.0, roll=0.0):
    s.push(x, y, z, yaw, tilt, roll)
    cloth_tint = (0.40, 0.46, 0.44)
    pad(s, (0, 0.42, 0), (0.50, 0.13, 0.50), cloth_tint, lods=BOTH)
    s.push(0, 0.46, 0.24, 0, 0.18)
    pad(s, (0, 0.36, 0), (0.50, 0.72, 0.11), cloth_tint, lods=BOTH)
    pad(s, (0, 0.62, -0.06), (0.34, 0.16, 0.05), (0.80, 0.74, 0.62))
    s.pop()
    for e in (-0.22, 0.22):
        s.beam((e, 0, -0.18), (e, 0.36, -0.2), 0.03, 0.03, RUST, STEEL, NEAR)
        s.beam((e, 0, 0.22), (e, 0.36, 0.2), 0.03, 0.03, RUST, STEEL, NEAR)
        s.box((e * 1.18, 0.66, 0.0), (0.05, 0.04, 0.42), RUST, STEEL, NEAR)
    s.pop()


for z in (2.6, 1.7, 0.8):
    for x in (-0.84, 0.84):
        if (x > 0, z) != (True, 2.6):
            seat(x, z, yaw=R.uniform(-0.06, 0.06))
s.solid((-0.84, FLOOR + 0.55, 1.75), (0.52, 1.1, 2.5))
s.solid((0.84, FLOOR + 0.55, 1.3), (0.52, 1.1, 1.6))
for e in (-1, 1):
    # Portaequipaje de red.
    s.tube((e * 0.92, 2.05, -0.6), (e * 0.92, 2.05, 3.0), 0.018, sides=5, mat=RUST, tint=STEEL, caps=False, lods=NEAR)
settle(s, (-0.55, FLOOR, -0.22), 0.0, 0)
crate(s, 0.78, FLOOR, -0.32, (0.6, 0.5, 0.6), 0.1, lod=NEAR)
# Bodega.
crate(s, 0.18, FLOOR, -2.62, (0.80, 0.76, 0.76), 0.03)
crate(s, 0.18, FLOOR, -3.42, (0.84, 0.80, 0.80), -0.04)
crate(s, 0.18, FLOOR + 0.80, -3.42, (0.78, 0.74, 0.76), 0.05)
settle(s, (-0.35, FLOOR, -4.68), 0.0, 2)
sacks(s, 0.78, FLOOR, -1.3, ((1, 0), (1, 1)), math.pi / 2, solid=False)
s.solid((0.85, FLOOR + 0.2, -1.3), (0.6, 0.42, 0.7))
s.tube((0.85, FLOOR, -4.4), (0.85, FLOOR + 0.85, -4.4), 0.24, sides=12, mat=PAINT, tint=(0.46, 0.56, 0.36), lods=NEAR)
s.solid((0.85, FLOOR + 0.42, -4.5), (0.46, 0.86, 0.5))
net(s, lambda u, v: (-1.22 + 0.10 * math.sin(math.pi * v) + 0.12 * v, 2.15 - 1.55 * v, lerp(-4.6, -1.2, u)), 11, 5, 0.008, (0.80, 0.72, 0.42))
s.lantern(-0.55, 2.05, -4.35, reach=9.0)
s.pop()

# --- Alas y motores -------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c04")
plane_frame()
# La izquierda, arrancada: la raíz quedó sobre el techo y la punta en la tierra. Es la subida.
RAMP, RISE = 8.1, math.radians(20.5)
s.push(-0.55, 3.02, 1.15, 0.0, 0.0, RISE - LEAN)
wing(RAMP, 2.8, 1.75)
s.pop()
s.pop()
s.push(AT[0], 0, AT[1], TURN)
n = 9
for i in range(n):
    t = (i + 0.5) / n
    x = -0.55 - RAMP * math.cos(RISE) * t
    y = 3.02 - 0.03 - RAMP * math.sin(RISE) * t + 0.13
    low = max(-0.05, y - 0.5)
    s.solid((x, (y + low) / 2, 1.15 + 0.3 * t), (RAMP * math.cos(RISE) / n + 0.03, y - low, lerp(2.5, 1.55, t)))
s.pop()
plane_frame()
s.push(1.15, 0.62, 0.6, math.pi, 0.0, math.radians(5))
wing(4.7, 2.9, 2.35, sweep=-0.1, tip=None, torn=(False, True), n=6)
s.pop()
s.solid((3.4, 0.36, 0.35), (4.6, 0.78, 2.5))
s.chunk("c05")
# Góndola con el motor derecho todavía en su lugar.
s.push(3.5, 0.62, -1.75, 0.0, 0.05, 0.10)
engine(0.5)
for lod, m in ((0, 14), (1, 6)):
    surf(s, lambda z, a: Vector((math.sin(a) * lerp(0.62, 0.24, z ** 1.6), -math.cos(a) * lerp(0.62, 0.22, z ** 1.6) - 0.05 * z, 0.4 + 2.5 * z)), [0, 0.25, 0.5, 0.75, 1], [2 * math.pi * i / m for i in range(m + 1)], SKIN,
         lambda z, a, p: [c * (0.9 + 0.3 * noise.noise(p * 1.4)) for c in ALU], (lod,), lambda z, a, p: (a / 3, z))
s.solid((0, 0, -0.1), (1.25, 1.25, 1.3))
s.solid((0, -0.02, 1.15), (1.10, 1.10, 1.20))
s.solid((0, -0.04, 2.325), (0.72, 0.70, 1.15))
s.pop()
s.pop()
# El otro motor, que siguió de largo, en su propio pozo.
s.push(-6.3, 0.42, -7.6, 2.3, -0.32, 0.4)
engine(1.4)
s.solid((0, 0, 0), (1.3, 1.1, 1.2))
s.pop()
mound(s, lambda u, v: (-6.3 + math.cos(2 * math.pi * u) * (0.5 + 1.5 * v), 0.50 * math.sin(math.pi * clamp(v * 1.05)) * (0.15 + 0.85 * max(0.0, math.sin(2 * math.pi * u + 2.4)) + 0.5 * noise.noise((math.cos(2 * math.pi * u) * 2, v * 3, math.sin(2 * math.pi * u) * 2))) - 0.02, -7.6 + math.sin(2 * math.pi * u) * (0.5 + 1.5 * v)), 20, 5, tint=EARTH, solid=(3, 3))
# La punta del ala derecha, dada vuelta más allá.
s.push(6.4, 0.16, 10.8, 0.9, 0.06, 0.05)
wing(4.2, 2.3, 1.6, torn=(True, False), n=6)
s.solid((-2.1, 0.0, 0.25), (4.0, 0.36, 1.7), 0.07)
s.pop()

# --- La cola, cruzada sobre el surco ------------------------------------------------------------------------------------------------------------------------
s.chunk("c06")
s.push(-8.6, -0.06, 2.6, 0.55, 0.0, math.radians(-9))
zs = [0, 0.45, 0.95, 1.33, 1.85, 2.4, 3.1, 3.9, 4.8, 5.7, 6.4, 6.6]
skinned(tail, zs, lambda z, a: side_pane(a) and 0.95 < z < 1.33, [0, 2.4, 4.8, 6.6], (0, -1))
frames(tail, (0.7, 1.6, 2.5))
seams(tail, (1.6, 3.4, 5.2), [42, 60, 76, 92, 98, 117, 133, 152, 180, 208, 227, 243, 262, 268, 284, 300, 318], (0.8, 6.3))
disc(6.6, tail, 1, SKIN, STRIPE, 0.0)
disc(3.1, tail, -1, SKIN, (0.62, 0.66, 0.60))
s.plane((-1.15, FLOOR, 0.05), (2.3, 0, 0), (0, 0, 3.05), PAINT, (0.60, 0.62, 0.58), BOTH, 0.8, (0, 1, 0))
s.solid((0, FLOOR / 2 - 0.1, 1.55), (2.3, FLOOR + 0.2, 3.0))
for e in (-1, 1):
    s.solid((e * 1.32, 1.25, 1.55), (0.16, 2.1, 3.1))
s.solid((0, 2.72, 1.6), (2.3, 0.2, 3.1))
s.solid((0, 1.6, 3.15), (2.3, 2.2, 0.14))
s.solid((0, 1.85, 4.8), (1.3, 1.5, 3.2))
settle(s, (0.1, FLOOR, 2.35), 0.0, 0)
# Deriva con su timón y los dos planos de cola, uno quebrado.
s.push(0, 2.12, 5.0, 0.0, 0.0, -math.pi / 2)
wing(3.4, 2.6, 1.35, 0.11, 0.85, n=6, torn=(False, False))
s.pop()
s.solid((0, 4.0, 5.4), (0.3, 3.0, 1.8))
for e, long, droop in ((1, 2.9, 0.0), (-1, 1.5, 0.35)):
    s.push(e * 0.35, 2.0, 5.6, math.pi if e > 0 else 0.0, 0.0, droop)
    wing(long, 1.5, 1.0 if e > 0 else 1.25, 0.11, -0.25 if e > 0 else 0.15, n=5, torn=(False, e < 0))
    if e < 0:
        s.solid((-0.375, 0.0, 0.21), (0.76, 0.22, 1.35))
        s.solid((-1.125, 0.0, 0.27), (0.76, 0.22, 1.20))
    s.pop()
s.solid((1.7, 2.0, 5.75), (2.6, 0.2, 1.2))
s.pop()

# --- La carga lanzada: tarima trabada entre troncos, paracaídas colgando y el tronco por donde se sube ---------------------------------------------------------
s.chunk("c07")
TX, TZ, HI = 8.4, -9.4, 2.55
for x, z, top, r in ((TX - 0.95, TZ + 1.05, HI + 0.5, 0.25), (TX + 1.1, TZ + 0.95, HI + 1.0, 0.27), (TX + 1.05, TZ - 1.1, 7.0, 0.32), (TX - 1.0, TZ - 1.1, HI - 0.12, 0.24)):
    trunk(s, (x, -0.5, z), (x + R.uniform(-0.12, 0.12), top, z + R.uniform(-0.12, 0.12)), r, r * 0.72, 12, twigs=2 if top < 5 else 4)
for z in (-0.85, 0, 0.85):
    s.box((TX, HI - 0.12, TZ + z), (2.5, 0.14, 0.16), TIMBER, None, BOTH, step=9)
for i in range(9):
    s.box((TX - 0.96 + 0.24 * i, HI - 0.025, TZ + R.uniform(-0.04, 0.04)), (0.20, 0.05, 2.0), PLANKS, s.tint(0.14, 0.95), BOTH if i % 2 else NEAR, step=9)
s.solid((TX, HI - 0.10, TZ), (2.3, 0.20, 2.05))
settle(s, (TX + 0.25, HI, TZ - 0.25), 0.12, 1)
for e in (-1, 1):
    rope(s, (TX + 0.25 + e * 0.6, HI + 0.02, TZ + 0.55), (TX + 0.95, 5.9, TZ - 1.0), 0.0, 0.014)
    rope(s, (TX + 0.25 + e * 0.6, HI + 0.02, TZ - 0.9), (TX + 0.95, 5.9, TZ - 1.0), 0.0, 0.014)
s.lantern(TX - 0.85, HI + 1.05, TZ + 1.0, arm=(-0.1, 0.05), reach=20.0)
# El tronco caído: ocho escalones de choque sobre el lomo.
A, B = Vector((2.2, -0.12, -12.2)), Vector((TX - 1.0, HI - 0.32, TZ - 0.15))
trunk(s, A, B, 0.38, 0.30, 14, solid=False, broken=(True, True), bow=0.03)
d = B - A
turn = math.atan2(d.x, d.z)
for i in range(8):
    p = A + d * ((i + 0.5) / 8)
    s.solid((p.x, p.y + 0.10, p.z), (0.62, 0.44, math.hypot(d.x, d.z) / 8 + 0.04), turn)
TOP = Vector((TX + 1.1, 7.05, TZ - 1.15))


def chute(u, v):
    """Cae del tronco alto hacia afuera, en pliegues, y el ruedo se desparrama en el suelo."""
    a = -2.35 + u * 3.5
    fold = 1 + 0.26 * math.sin(a * 11) * smooth(v * 1.5)
    r = 0.14 + (2.1 * v ** 0.8 + 1.3 * smooth((v - 0.72) / 0.28)) * fold
    drop = 7.3 * smooth(v * 1.18) ** 0.9 * (1 + 0.10 * math.sin(a * 2.3))
    return (TOP.x + math.cos(a) * r, max(0.05 + 0.16 * abs(math.sin(a * 11 + v * 5)), TOP.y - drop), TOP.z + math.sin(a) * r)


gores = lambda u, v, p: [c * (0.92 + 0.22 * noise.noise(p * 1.5)) for c in ((1.0, 0.98, 0.92) if math.floor(u * 11) % 2 else (1.0, 0.50, 0.24))]
cloth(s, chute, 44, 12, gores, keep=lambda u, v: not (0.58 < u < 0.64 and v > 0.45), scale=1.6)
for i in range(7):
    rope(s, chute(i / 6, 0.62), (TX + 0.45, HI + 0.9, TZ - 0.6), 0.35, 0.008, 6)

# --- Monte quebrado ---------------------------------------------------------------------------------------------------------------------------------------------
s.chunk("c08")
for x, z, top, r in ((-12.2, 1.6, 2.6, 0.30), (-11.0, 9.8, 1.5, 0.34), (-14.3, 5.0, 3.6, 0.26), (-4.4, 8.6, 0.9, 0.36), (12.9, 2.4, 1.8, 0.32), (12.4, -5.4, 4.2, 0.28), (0.6, 10.4, 5.2, 0.27), (-9.6, -5.8, 3.0, 0.28)):
    trunk(s, (x, -0.5, z), (x + 0.10 * top * R.uniform(-0.6, 1.0), top, z - 0.06 * top), r * 1.12, r * 0.8, 12, twigs=R.randint(3, 6))
for a, b, r in (((-11.6, 0.30, 2.6), (-5.6, 0.26, -1.9), 0.27), ((-10.4, 1.35, 9.2), (-6.0, 0.30, 12.6), 0.28), ((13.0, 1.55, 2.9), (11.2, 0.25, 8.6), 0.27), ((1.2, 0.26, 10.9), (4.4, 0.24, 14.4), 0.24)):
    trunk(s, a, b, r, r * 0.6, 12, broken=(True, False), bits=3 if a[1] > 0.6 else 1)
    a, b = Vector(a), Vector(b)
    for i in range(6):
        p = a.lerp(b, 0.42 + 0.10 * i)
        q = p + Vector((R.uniform(-1.0, 1.0), R.uniform(0.35, 1.25), R.uniform(-1.0, 1.0))) + (b - a).normalized() * 0.7
        s.tube(p, q, 0.055, 0.012, sides=5, mat=BARK, tint=(0.75, 0.70, 0.62), caps=False, lods=NEAR if i % 2 else BOTH)
# Ramas y astillas sueltas.
for i in range(16):
    a, r = R.uniform(0, 6.28), R.uniform(5.5, 14.5)
    x, z, t = math.cos(a) * r, math.sin(a) * r, R.uniform(0, 3.14)
    s.tube((x, 0.05, z), (x + math.cos(t) * R.uniform(0.6, 1.5), 0.12, z + math.sin(t) * 0.9), 0.05, 0.015, sides=5, mat=BARK, tint=(0.8, 0.74, 0.64), caps=False, lods=NEAR)

# --- Lo que quedó tirado: asientos, valijas, chapas y las bengalas que nadie vio --------------------------------------------------------------------------------------
s.chunk("c09")
s.push(AT[0], 0, AT[1], TURN)
seat(-1.1, 5.4, 0.05, 2.2, -1.45)
seat(1.2, 7.2, 0.0, 0.7, 0.0, 0.12)
s.solid((1.2, 0.35, 7.2), (0.55, 0.75, 0.55))
for i, (x, z, size, yaw, tint) in enumerate(((-0.6, 4.7, (0.62, 0.20, 0.42), 0.6, (0.62, 0.36, 0.24)), (0.5, 5.6, (0.5, 0.18, 0.36), 1.9, (0.36, 0.44, 0.52)), (-2.9, 6.0, (0.7, 0.24, 0.45), 2.6, (0.72, 0.62, 0.36)), (0.9, 4.4, (0.45, 0.30, 0.35), 0.2, (0.40, 0.50, 0.34)))):
    s.push(x, 0.05, z, yaw)
    pad(s, (0, size[1] / 2, 0), size, tint, 4)
    s.tube((-0.07, size[1] / 2, -size[2] / 2 - 0.03), (0.07, size[1] / 2, -size[2] / 2 - 0.03), 0.012, sides=4, mat=RUST, lods=NEAR)
    s.pop()
s.pop()
# Una rueda del tren y carga de la bodega.
s.push(3.9, 0.36, -5.4, 0.7, 0.0, 1.25)
lathe(s, [(0.24, -0.13), (0.40, -0.15), (0.47, -0.09), (0.48, 0.0), (0.47, 0.09), (0.40, 0.15), (0.24, 0.13)], TIMBER, 22, (0.22, 0.22, 0.23), BOTH)
lathe(s, [(0.02, -0.08), (0.18, -0.07), (0.24, -0.13)], SKIN, 16, (0.7, 0.7, 0.68), NEAR, inside=True)
lathe(s, [(0.24, 0.13), (0.18, 0.07), (0.02, 0.08)], SKIN, 16, (0.7, 0.7, 0.68), NEAR, inside=True)
s.tube((0, -0.1, 0), (0.1, -0.95, 0.1), 0.055, sides=9, mat=RUST, tint=STEEL)
s.pop()
s.solid((3.9, 0.3, -5.4), (0.8, 0.6, 0.8))
for x, z, size, yaw, roll in ((-3.6, 7.6, (0.95, 0.8, 0.9), 0.5, 0.0), (-5.9, 9.8, (0.8, 0.7, 0.8), 1.1, 0.35), (-1.6, -4.2, (0.85, 0.7, 0.7), 0.3, 0.22)):
    crate(s, x, -0.04, z, size, yaw, roll=roll)
for x, z, lying in ((-3.2, 8.9, None), (-12.0, 6.4, 0.7), (7.6, -4.6, 2.0)):
    s.drum(x, z, lying=lying, tint=(0.46, 0.56, 0.36))
sacks(s, -4.6, 0, 7.0, ((2, 0), (1, 1)), 0.7)
for i in range(13):
    # Chapas del fuselaje, dobladas.
    a, r = 2.2 + R.uniform(-1.5, 1.5), R.uniform(4.0, 12.5)
    x, z = math.cos(a) * r * 1.05, math.sin(a) * r * 0.8
    w, h, bend = R.uniform(0.5, 1.3), R.uniform(0.4, 0.9), R.uniform(0.1, 0.4)
    turn = R.uniform(0, 6.28)
    tone = STRIPE if i % 4 == 0 else ALU
    cloth(s, lambda u, v: (x + math.cos(turn) * (u - 0.5) * w - math.sin(turn) * (v - 0.5) * h, 0.07 + bend * (u - 0.4) ** 2 * 1.6 + 0.05 * v, z + math.sin(turn) * (u - 0.5) * w + math.cos(turn) * (v - 0.5) * h), 5, 1, tone, SKIN, NEAR)
# Refugio bajo el ala: lona, cama y fogón.
s.push(AT[0], 0, AT[1], TURN)
cloth(s, lambda u, v: (lerp(-3.0, -5.3, u), lerp(1.72 - 0.86 * u, 0.05, v) + 0.12 * math.sin(math.pi * v) * math.sin(u * 7), 2.55 + 1.15 * v + 0.10 * math.sin(u * 9)), 9, 6, (0.50, 0.56, 0.40))
s.push(-3.0, 0, 4.4)
for i in range(8):
    a = 2 * math.pi * i / 8
    stone(s, (math.cos(a) * 0.42, 0.06, math.sin(a) * 0.42), (0.22, 0.18, 0.18), "rock_quarry", (0.6, 0.58, 0.56), cuts=1, yaw=a)
for i in range(4):
    a = 1.6 * i
    s.beam((math.cos(a) * 0.3, 0.03, math.sin(a) * 0.3), (0, 0.2, 0), 0.06, 0.06, TIMBER, (0.35, 0.33, 0.32), NEAR)
s.pop()
s.pop()
s.lantern(-0.2, 1.42, 4.35, reach=15.0)
s.tube((-0.2, -0.3, 4.62), (-0.2, 1.84, 4.62), 0.035, sides=6, mat=PLANKS, tint=(0.8, 0.72, 0.6))
s.beam((-0.2, 1.80, 4.66), (-0.2, 1.80, 4.30), 0.04, 0.04, PLANKS, (0.8, 0.72, 0.6), NEAR)
# Bengalas clavadas: una todavía arde.
for i, (x, z) in enumerate(((-5.6, -11.4), (-7.6, -11.6), (-9.0, -10.6), (-8.4, -9.4))):
    s.tube((x, -0.05, z), (x + 0.05, 0.30, z + 0.02), 0.022, sides=7, mat=PAINT, tint=(0.95, 0.22, 0.16), lods=NEAR)
    if i == 1:
        s.tube((x + 0.05, 0.30, z + 0.02), (x + 0.055, 0.38, z + 0.02), 0.028, 0.008, sides=7, mat="lamp_glow", tint=(1.0, 0.35, 0.25), lods=BOTH)
        s.lamp((x + 0.05, 0.6, z), 18.0, 0xFF4A38)
s.save(OUT, DATA, "avión caído")
