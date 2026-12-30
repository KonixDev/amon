"""Pala cargadora vieja para `quarry.py`, armada por código: chasis articulado, cabina con vidrios, brazos con su palanca,
balde con dientes apoyado en el piso y cuatro ruedas con taco. Mide unos 3 x 3,3 x 8,4 m, con el balde hacia -Z."""
import math

from mathutils import Vector, noise

from common_site import BOTH, NEAR, UV
from parts_rock import lathe, surf

PAINT, RUST, RUBBER, GLASS = "metal_painted", "metal_rust", "timber_dark", "glass_dirty"
YELLOW, DARK, BLACK, STEEL = (0.80, 0.56, 0.16), (0.40, 0.38, 0.36), (0.40, 0.40, 0.40), (1.0, 0.97, 0.94)
R_WHEEL = 0.84


def worn(color, dirt=0.35):
    """Pintura vieja: manchas anchas, y barro de la mitad para abajo."""
    def tone(_u, _v, p):
        k = 0.90 + 0.28 * noise.noise(Vector(p) * 0.9) + 0.12 * noise.noise(Vector(p) * 3.1)
        mud = dirt * max(0.0, 1 - p[1] / 1.5)
        return (color[0] * k * (1 - mud), color[1] * k * (1 - mud * 1.05), color[2] * k * (1 - mud * 0.9))
    return tone


def patch(s, a, b, c, d, out, mat=PAINT, tone=YELLOW, lods=BOTH, step=0.45):
    """Cuadrilátero `a b c d` partido para que la sombra horneada tenga dónde caer; se ve del lado de `out`."""
    a, b, c, d, out = (Vector(p) for p in (a, b, c, d, out))
    face = (c - a).cross(d - b)
    axis = max(range(3), key=lambda i: abs(face[i]))
    uv = lambda _u, _v, p: ((p.z if axis == 0 else p.x) * UV, (p.z if axis == 1 else p.y) * UV)
    for lod in lods:
        nu = 1 if lod else max(1, math.ceil(max((b - a).length, (c - d).length) / step))
        nv = 1 if lod else max(1, math.ceil(max((d - a).length, (c - b).length) / step))
        surf(s, lambda u, v: a.lerp(b, u).lerp(d.lerp(c, u), v), [i / nu for i in range(nu + 1)], [k / nv for k in range(nv + 1)],
             mat, tone, (lod,), uv, flip=face.dot(out) < 0, smooth=False)


def loft(s, sections, mat=PAINT, tone=YELLOW, lods=BOTH, caps=True):
    """Cuerpo macizo que pasa por `sections` = [(z, [(x, y)…])…], todas con la misma cantidad de puntos y convexas."""
    rings = [[Vector((x, y, z)) for x, y in ring] for z, ring in sections]
    mids = [sum(ring, Vector()) / len(ring) for ring in rings]
    n = len(rings[0])
    for (r0, m0), (r1, m1) in zip(zip(rings, mids), zip(rings[1:], mids[1:])):
        for i in range(n):
            k = (i + 1) % n
            quad_mid = (r0[i] + r0[k] + r1[i] + r1[k]) / 4
            patch(s, r0[i], r0[k], r1[k], r1[i], quad_mid - (m0 + m1) / 2, mat, tone, lods)
    if caps:
        for ring, way in ((rings[0], rings[0][0].z - rings[-1][0].z), (rings[-1], rings[-1][0].z - rings[0][0].z)):
            mid = sum(ring, Vector()) / n
            s.poly(ring, (0, 0, way), [(p.x * UV, p.y * UV) for p in ring], mat, tone(0, 0, mid) if callable(tone) else tone, lods)


def chamfered(w, y0, y1, cut, low=0.0):
    """Media sección espejada: ancho `2w`, de `y0` a `y1`, con las esquinas de arriba (y las de abajo) cortadas."""
    half = [(w - low, y0), (w, y0 + low), (w, y1 - cut), (w - cut * 1.3, y1)] if low else [(w, y0), (w, y1 - cut), (w - cut * 1.3, y1)]
    return half + [(-x, y) for x, y in reversed(half)]


def blade(s, top, bottom, x, thick, mat=PAINT, tone=YELLOW, lods=BOTH):
    """Chapa gruesa parada en el plano YZ entre dos bordes de `(z, y)` con la misma cantidad de puntos."""
    up = [[Vector((x + e, y, z)) for z, y in top] for e in (-thick / 2, thick / 2)]
    dn = [[Vector((x + e, y, z)) for z, y in bottom] for e in (-thick / 2, thick / 2)]
    for i in range(len(top) - 1):
        for e, out in ((0, (-1, 0, 0)), (1, (1, 0, 0))):
            patch(s, dn[e][i], dn[e][i + 1], up[e][i + 1], up[e][i], out, mat, tone, lods)
        mid = (up[0][i] + dn[0][i] + up[0][i + 1] + dn[0][i + 1]) / 4
        for edge in (up, dn):
            patch(s, edge[0][i], edge[0][i + 1], edge[1][i + 1], edge[1][i], (edge[0][i] + edge[0][i + 1]) / 2 - mid, mat, tone, lods)
    for i, k in ((0, 1), (-1, -2)):
        patch(s, dn[0][i], up[0][i], up[1][i], dn[1][i], up[0][i] - up[0][k] + dn[0][i] - dn[0][k], mat, tone, lods)


def fender(s, path, x0, x1, tone):
    """Guardabarros: chapa doblada que sigue `path` = [(z, y)…], con pollera del lado de afuera."""
    outer = x1 if abs(x1) > abs(x0) else x0
    for (z0, y0), (z1, y1) in zip(path, path[1:]):
        up = Vector((0, abs(z1 - z0), (y0 - y1) * (1 if z1 > z0 else -1)))
        a, b, c, d = Vector((x0, y0, z0)), Vector((x1, y0, z0)), Vector((x1, y1, z1)), Vector((x0, y1, z1))
        patch(s, a, b, c, d, up, PAINT, tone)
        drop = up.normalized() * -0.035
        patch(s, a + drop, b + drop, c + drop, d + drop, -up, RUST, (0.55, 0.52, 0.5))
        for way in (1, -1):
            e, f = Vector((outer, y0, z0)), Vector((outer, y1, z1))
            low = up.normalized() * -0.09
            patch(s, e, f, f + low, e + low, (math.copysign(way, outer * way), 0, 0), PAINT, tone, BOTH if way > 0 else NEAR)


def wheel(s, x, z, turn=0.0):
    """Cubierta con taco en espiga, llanta honda y bulones. `x` con signo: de qué lado va."""
    out = math.copysign(1, x)
    s.push(x, R_WHEEL - 0.03, z, 0.0, 0.0, -out * math.pi / 2)
    s.push(yaw=turn)
    dusty = lambda _u, _v, p: [c * (0.92 + 0.35 * noise.noise(Vector(p) * 2.3)) for c in BLACK]
    lathe(s, [(0.45, -0.21), (0.60, -0.28), (0.73, -0.275), (0.80, -0.21), (0.82, 0.0), (0.80, 0.21), (0.73, 0.275), (0.60, 0.28), (0.45, 0.21)], RUBBER, 36, dusty)
    lathe(s, [(0.47, 0.20), (0.46, 0.245), (0.43, 0.24), (0.41, 0.06), (0.24, 0.02), (0.22, 0.12), (0.15, 0.17), (0.01, 0.175)], PAINT, 28, worn((0.72, 0.52, 0.18), 0.0), smooth=False)
    lathe(s, [(0.01, -0.12), (0.30, -0.10), (0.45, -0.21)], RUST, 20, (0.6, 0.57, 0.54), smooth=False)
    for i in range(10):
        a = 2 * math.pi * i / 10
        s.tube((math.sin(a) * 0.32, 0.03, -math.cos(a) * 0.32), (math.sin(a) * 0.32, 0.075, -math.cos(a) * 0.32), 0.022, sides=6, mat=RUST, tint=STEEL, lods=NEAR)
    for i in range(44):
        side = 1 if i % 2 else -1
        s.push(yaw=2 * math.pi * i / 44)
        # Cada taco va del medio al hombro, inclinado: los de un lado y los del otro forman la espiga.
        s.push(0, side * 0.135, -0.825, 0, side * 0.10, side * 0.55)
        s.box((0, 0, 0), (0.075, 0.31, 0.075), RUBBER, tuple(c * s.rng.uniform(0.85, 1.12) for c in BLACK), NEAR, step=9)
        s.pop()
        s.pop()
    s.pop()
    s.pop()


def cylinder(s, a, b, r=0.07, split=0.6):
    """Cilindro hidráulico: camisa, vástago y las dos orejas."""
    a, b = Vector(a), Vector(b)
    m = a.lerp(b, split)
    s.tube(a, m, r, sides=14, mat=RUST, tint=(0.62, 0.58, 0.55))
    s.tube(m - (m - a).normalized() * 0.06, m + (b - m).normalized() * 0.02, r * 1.18, sides=14, mat=RUST, tint=(0.5, 0.47, 0.45), lods=NEAR)
    s.tube(m, b, r * 0.55, sides=10, mat=RUST, tint=STEEL)
    for p in (a, b):
        s.tube(p - Vector((r * 1.1, 0, 0)), p + Vector((r * 1.1, 0, 0)), r * 1.05, sides=12, mat=RUST, tint=(0.7, 0.66, 0.62), lods=NEAR)


def pane(s, a, b, c, d, out, broken=None):
    """Vidrio con su burlete; `broken` = hasta dónde llega lo que quedó (0 a 1), desde abajo."""
    pts = [Vector(p) for p in (a, b, c, d)]
    frame = list(pts)
    if broken is not None:
        pts = [pts[0], pts[1], pts[1].lerp(pts[2], broken), pts[0].lerp(pts[1], 0.55) + (pts[3] - pts[0]) * broken * 0.35, pts[0].lerp(pts[3], broken * 0.8)]
    s.poly(pts, out, [((p.x + p.z) * UV, p.y * UV) for p in pts], GLASS, (1, 1, 1), BOTH)
    for p, q in zip(frame, frame[1:] + frame[:1]):
        s.beam(p, q, 0.03, 0.03, RUBBER, (0.3, 0.3, 0.3), NEAR)


def cab(s, tone):
    floor, sill, top, w = 1.28, 1.92, 3.06, 0.74
    # (z abajo, z arriba): el parabrisas se tira para atrás.
    front, back = (-0.52, -0.30), (0.92, 0.86)
    lo = lambda x, z: Vector((x, floor, z))
    at = lambda x, ends, y: Vector((x, y, ends[0] + (ends[1] - ends[0]) * (y - floor) / (top - floor)))
    s.box((0, floor - 0.05, 0.2), (1.72, 0.10, 1.62), RUST, (0.6, 0.57, 0.54), BOTH, step=0.5)
    for sg in (-1, 1):
        for ends in (front, back):
            s.beam(at(sg * w, ends, floor), at(sg * w, ends, top), 0.09, 0.09, PAINT, YELLOW, BOTH)
        s.beam((sg * w, floor, 0.30), (sg * w, top, 0.30), 0.06, 0.07, PAINT, YELLOW, BOTH)
        # Puerta y costado: chapa hasta la cintura y vidrio arriba.
        for z0, z1 in ((at(0, front, floor).z, 0.30), (0.30, at(0, back, floor).z)):
            patch(s, lo(sg * w, z0), lo(sg * w, z1), (sg * w, sill, min(z1, at(0, back, sill).z)), (sg * w, sill, max(z0, at(0, front, sill).z)), (sg, 0, 0), PAINT, tone)
        pane(s, at(sg * w, front, sill), (sg * w, sill, 0.27), (sg * w, top - 0.05, 0.27), at(sg * w, front, top - 0.05), (sg, 0, 0), 0.45 if sg > 0 else None)
        pane(s, (sg * w, sill, 0.33), at(sg * w, back, sill), at(sg * w, back, top - 0.05), (sg * w, top - 0.05, 0.33), (sg, 0, 0))
        s.box((sg * (w + 0.03), sill - 0.12, 0.20), (0.05, 0.035, 0.16), RUST, (0.5, 0.48, 0.46), NEAR)
        # Espejo.
        s.beam((sg * w, 2.75, -0.36), (sg * (w + 0.30), 2.80, -0.50), 0.022, 0.022, RUST, lods=NEAR)
        s.box((sg * (w + 0.32), 2.62, -0.50), (0.17, 0.32, 0.03), RUBBER, (0.35, 0.35, 0.35), NEAR)
    for ends, z_out, low in ((front, -1, 1.62), (back, 1, sill)):
        patch(s, at(-w, ends, floor), at(w, ends, floor), at(w, ends, low), at(-w, ends, low), (0, 0, z_out), PAINT, tone)
        pane(s, at(-w, ends, low), at(w, ends, low), at(w, ends, top - 0.05), at(-w, ends, top - 0.05), (0, 0, z_out))
        s.beam(at(-w, ends, top), at(w, ends, top), 0.08, 0.09, PAINT, YELLOW, BOTH)
        s.beam(at(-w, ends, low), at(w, ends, low), 0.05, 0.05, PAINT, YELLOW, BOTH)
    for sg in (-1, 1):
        s.beam((sg * w, top, front[1]), (sg * w, top, back[1]), 0.08, 0.09, PAINT, YELLOW, BOTH)
    ring = lambda w0, z0, z1: [(-w0, z0), (w0, z0), (w0, z1), (-w0, z1)]
    # Techo con alero, a dos alturas.
    low, high = ring(0.86, -0.50, 1.00), ring(0.76, -0.40, 0.92)
    for (x0, z0), (x1, z1), (x2, z2), (x3, z3) in zip(low, low[1:] + low[:1], high[1:] + high[:1], high):
        out = (x0 + x1, 0, z0 + z1 - 0.5)
        patch(s, (x0, 3.10, z0), (x1, 3.10, z1), (x1, 3.17, z1), (x0, 3.17, z0), out, PAINT, tone)
        patch(s, (x0, 3.17, z0), (x1, 3.17, z1), (x2, 3.25, z2), (x3, 3.25, z3), (out[0], 2, out[2]), PAINT, tone)
    patch(s, *[(x, 3.25, z) for x, z in high], (0, 1, 0), PAINT, tone)
    patch(s, *[(x, 3.10, z) for x, z in low], (0, -1, 0), RUST, (0.5, 0.48, 0.46))
    for x in (-0.62, 0.62):
        for z, way in ((-0.52, -1), (1.02, 1)):
            s.box((x, 3.33, z), (0.20, 0.15, 0.12), RUBBER, (0.3, 0.3, 0.3), NEAR)
            s.box((x, 3.33, z + way * 0.062), (0.16, 0.11, 0.01), GLASS, (1, 1, 1), NEAR)
            s.beam((x, 3.18, z * 0.9), (x, 3.28, z), 0.03, 0.03, RUST, lods=NEAR)
    # Butaca, columna, volante y palancas.
    s.box((0, 1.62, 0.42), (0.50, 0.14, 0.48), RUBBER, (0.34, 0.30, 0.27), NEAR)
    s.beam((0, 1.68, 0.62), (0, 2.28, 0.74), 0.46, 0.12, RUBBER, (0.34, 0.30, 0.27), NEAR)
    s.box((0, 1.42, 0.42), (0.34, 0.28, 0.34), RUST, (0.5, 0.48, 0.46), NEAR)
    s.tube((0, floor, -0.18), (0, 1.95, -0.02), 0.045, sides=8, mat=RUBBER, tint=(0.3, 0.3, 0.3), lods=NEAR)
    ring = [Vector((math.cos(a) * 0.21, 1.97 + math.sin(a) * 0.09, -0.02 + math.sin(a) * 0.19)) for a in [2 * math.pi * i / 14 for i in range(15)]]
    for p, q in zip(ring, ring[1:]):
        s.tube(p, q, 0.016, sides=5, mat=RUBBER, tint=(0.25, 0.25, 0.25), caps=False, lods=NEAR)
    for x in (0.34, 0.42):
        s.tube((x, 1.55, 0.18), (x, 1.92, 0.10), 0.012, sides=5, mat=RUST, lods=NEAR)
    # Choque por componente: cintura y piso sólidos, vidrios abiertos (`see_through`) y techo sólido.
    s.solid((0, 1.58, 0.20), (1.56, 0.68, 1.44))
    s.solid((0, 2.50, 0.28), (1.52, 1.16, 1.26), open=True)
    s.solid((0, 3.17, 0.25), (1.72, 0.18, 1.50))


def rear(s, tone):
    grime = worn(DARK, 0.5)
    loft(s, [(0.25, chamfered(0.46, 0.62, 1.22, 0.05)), (3.6, chamfered(0.46, 0.66, 1.22, 0.05))], RUST, grime)
    # Capó: baja y se angosta hacia la cola.
    loft(s, [(0.98, chamfered(0.64, 1.15, 2.20, 0.16)), (2.5, chamfered(0.64, 1.15, 2.14, 0.17)), (3.5, chamfered(0.62, 1.12, 1.94, 0.20)), (3.86, chamfered(0.58, 1.10, 1.72, 0.20))], PAINT, tone)
    # Contrapeso.
    loft(s, [(3.10, chamfered(0.70, 0.60, 1.30, 0.08, 0.06)), (3.36, chamfered(1.12, 0.58, 1.32, 0.10, 0.08)), (3.98, chamfered(1.12, 0.58, 1.32, 0.12, 0.10)), (4.20, chamfered(0.98, 0.70, 1.22, 0.10, 0.08))], PAINT, worn((0.36, 0.34, 0.31), 0.4))
    # Radiador con persianas y dos faros de atrás.
    s.box((0, 1.49, 3.865), (0.92, 0.36, 0.03), RUBBER, (0.2, 0.2, 0.2), BOTH)
    for i in range(6):
        s.push(0, 1.35 + i * 0.058, 3.89, 0, 0.5)
        s.box((0, 0, 0), (0.90, 0.045, 0.012), RUST, s.tint(0.12, 0.75), NEAR)
        s.pop()
    for x in (-0.82, 0.82):
        s.box((x, 1.02, 4.19), (0.20, 0.10, 0.06), RUST, (0.8, 0.30, 0.22), NEAR)
    # Costado del motor: tapas, rejillas y bisagras.
    for sg in (-1, 1):
        for z0, z1 in ((1.10, 1.95), (2.02, 2.86)):
            s.box((sg * 0.648, 1.72, (z0 + z1) / 2), (0.016, 0.50, z1 - z0), PAINT, tuple(c * s.rng.uniform(0.82, 1.05) for c in YELLOW), NEAR, step=0.4)
            for z in (z0 + 0.12, z1 - 0.12):
                s.box((sg * 0.662, 1.96, z), (0.025, 0.05, 0.10), RUST, lods=NEAR)
        for i in range(7):
            s.box((sg * 0.662, 1.56 + i * 0.045, 2.44), (0.014, 0.018, 0.56), RUBBER, (0.25, 0.25, 0.25), NEAR)
        fender(s, [(0.72, 1.18), (0.92, 1.72), (1.22, 1.90), (2.26, 1.90), (2.60, 1.66), (2.80, 1.28)], sg * 0.62, sg * 1.38, tone)
        # Tanque y caja de baterías entre las ruedas, con la escalera.
        s.box((sg * 0.80, 0.92, 0.36), (0.56, 0.62, 0.62), PAINT, tuple(c * 0.8 for c in YELLOW), BOTH, step=0.35)
        for z in (0.12, 0.60):
            s.tube((sg * 1.13, 0.46, z), (sg * 1.13, 1.30, z), 0.020, sides=7, mat=RUST, lods=NEAR)
        for y in (0.50, 0.78, 1.06):
            s.box((sg * 1.13, y, 0.36), (0.12, 0.025, 0.48), RUST, lods=NEAR)
        # Pasamanos del techo del motor.
        rail = [Vector((sg * 0.60, y, z)) for y, z in ((2.12, 1.25), (2.62, 1.25), (2.62, 2.35), (2.10, 2.45))]
        for p, q in zip(rail, rail[1:]):
            s.tube(p, q, 0.019, sides=7, mat=RUST, tint=(0.6, 0.57, 0.54), lods=NEAR)
        s.tube((sg * 0.84, 1.34, -0.30), (sg * 0.84, 2.45, -0.22), 0.017, sides=7, mat=RUST, lods=NEAR)
        wheel(s, sg * 1.09, 1.76, 0.4 + sg * 0.3)
    s.tube((-0.8, R_WHEEL - 0.03, 1.76), (0.8, R_WHEEL - 0.03, 1.76), 0.19, sides=14, mat=RUST, tint=(0.5, 0.48, 0.46))
    # Escape con silenciador y toma de aire.
    s.tube((0.32, 2.14, 1.42), (0.32, 2.46, 1.42), 0.105, sides=16, mat=RUST, tint=(0.75, 0.66, 0.60))
    s.tube((0.32, 2.46, 1.42), (0.32, 2.86, 1.42), 0.052, sides=12, mat=RUST, tint=(0.55, 0.50, 0.46), caps=False)
    s.tube((0.32, 2.86, 1.42), (0.32, 2.99, 1.52), 0.052, 0.058, sides=12, mat=RUST, tint=(0.55, 0.50, 0.46), caps=False)
    s.tube((-0.30, 2.12, 1.70), (-0.30, 2.40, 1.70), 0.050, sides=12, mat=RUBBER, tint=(0.35, 0.35, 0.35), lods=NEAR)
    s.tube((-0.30, 2.38, 1.70), (-0.30, 2.52, 1.70), 0.13, 0.10, sides=16, mat=RUBBER, tint=(0.35, 0.35, 0.35))
    # Choque por componente: chasis trasero, tanques, ruedas/guardabarros, capó escalonado y contrapeso.
    s.solid((0, 0.88, 1.92), (1.00, 0.70, 3.36))
    s.solid((0, 0.92, 0.36), (2.16, 0.62, 0.62))
    for sg in (-1, 1):
        s.solid((sg * 1.09, 0.84, 1.76), (0.60, 1.68, 1.68))
        s.solid((sg * 1.00, 1.82, 1.74), (0.76, 0.16, 1.12))
    s.solid((0, 1.66, 1.94), (1.28, 1.02, 1.92))
    s.solid((0, 1.52, 3.38), (1.20, 0.84, 0.96))
    s.solid((0, 0.95, 3.68), (2.22, 0.74, 0.96))


# Balde: el perfil de la chapa, de la punta de la cuchilla al labio de arriba, en (z, y).
BUCKET = [(-4.06, 0.035), (-3.50, 0.04), (-3.02, 0.06), (-2.78, 0.20), (-2.66, 0.46), (-2.68, 0.78), (-2.84, 1.06), (-3.06, 1.24)]
HALF = 1.46


def bucket(s, tone):
    # Choque propio: quebrada en la articulación, la punta izquierda sale de la caja de la pala. De la cuchilla al
    # lomo, sin los dientes (se pisan) y sin llegar a las ruedas.
    s.solid((0, 0.63, -3.40), (2 * HALF + 0.04, 1.26, 1.60))
    inside = worn((0.86, 0.80, 0.74), 0.15)
    n = len(BUCKET)
    normal = []
    for i in range(n):
        (z0, y0), (z1, y1) = BUCKET[max(i - 1, 0)], BUCKET[min(i + 1, n - 1)]
        normal.append(Vector((0, z0 - z1, y1 - y0)).normalized())
    skin = [Vector((0, y, z)) for z, y in BUCKET]
    lined = [p - q * 0.045 for p, q in zip(skin, normal)]
    # Las normales apuntan hacia afuera: si no, se dan vuelta.
    if (skin[4] - Vector((0, 0.6, -3.2))).dot(normal[4]) < 0:
        lined = [p + q * 0.045 for p, q in zip(skin, normal)]
    core = Vector((0, 0.62, -3.25))
    for row, way, mat, color in ((skin, 1, PAINT, tone), (lined, -1, RUST, inside)):
        for a, b in zip(row, row[1:]):
            x = Vector((HALF, 0, 0))
            patch(s, a - x, a + x, b + x, b - x, ((a + b) / 2 - core) * way, mat, color)
    for sg in (-1, 1):
        for k, mat, color in ((0.0, PAINT, tone), (-0.05, RUST, inside)):
            ring = [Vector((sg * (HALF + k), p.y, p.z)) for p in skin] + [Vector((sg * (HALF + k), 0.62, -3.62))]
            s.poly(ring, (sg if k == 0 else -sg, 0, 0), [(p.z * UV, p.y * UV) for p in ring], mat, color(0, 0, ring[4]), BOTH)
        for a, b in ((skin[0], Vector((0, 0.62, -3.62))), (Vector((0, 0.62, -3.62)), skin[-1])):
            x = Vector((sg * (HALF - 0.025), 0, 0))
            s.beam(a + x, b + x, 0.085, 0.06, RUST, (0.8, 0.76, 0.72), BOTH)
    s.beam(lined[-1] - Vector((HALF, 0, 0)), lined[-1] + Vector((HALF, 0, 0)), 0.09, 0.07, PAINT, YELLOW, BOTH)
    s.box((0, 0.045, -4.05), (2 * HALF, 0.05, 0.30), RUST, STEEL, BOTH, step=0.5)
    for i in range(8):
        # Diente: cuña que se afina hacia adelante; falta uno.
        if i == 5:
            continue
        x = -HALF + 0.12 + i * (2 * HALF - 0.24) / 7
        block = lambda w, y0, y1: [(x - w, y0), (x + w, y0), (x + w, y1), (x - w, y1)]
        loft(s, [(-4.02, block(0.065, 0.02, 0.15)), (-4.20, block(0.055, 0.02, 0.12)), (-4.38, block(0.035, 0.02, 0.045))], RUST, STEEL)
    # Lo último que cargó.
    def load(u, v):
        x, z = u * (HALF - 0.07), -3.32 + v * 0.60
        ridge = 0.40 * (1 - u * u) ** 0.5 * max(0.0, 1 - v * v) ** 0.6
        return (x, 0.06 + ridge * (0.85 + 0.5 * noise.noise((x * 1.7, z * 1.7, 4.0))) + 0.22 * max(0.0, v), z)
    for lod, m in ((0, 14), (1, 5)):
        ts = [-1 + 2 * i / m for i in range(m + 1)]
        surf(s, load, ts, ts, "gravel_ballast", (0.80, 0.78, 0.74), (lod,), lambda u, v, p: (p.x * UV, p.z * UV), flip=True)


def front(s, tone):
    """Todo lo que cuelga de la articulación hacia adelante; el origen es el perno."""
    loft(s, [(-0.12, chamfered(0.34, 0.58, 1.22, 0.05)), (-0.55, chamfered(0.46, 0.55, 1.30, 0.06)), (-2.15, chamfered(0.44, 0.55, 1.12, 0.08))], RUST, worn(DARK, 0.5))
    s.tube((-0.8, R_WHEEL - 0.03, -1.55), (0.8, R_WHEEL - 0.03, -1.55), 0.19, sides=14, mat=RUST, tint=(0.5, 0.48, 0.46))
    for sg in (-1, 1):
        # Torre, brazo y cilindro de levante.
        blade(s, [(-0.28, 1.20), (-0.36, 2.02), (-0.62, 2.20), (-0.88, 2.02), (-1.42, 1.10)], [(-0.28, 0.95), (-0.55, 1.05), (-0.72, 1.05), (-0.90, 1.02), (-1.42, 0.90)], sg * 0.40, 0.06, PAINT, tone)
        blade(s, [(-0.46, 2.06), (-0.62, 2.20), (-1.15, 2.10), (-1.70, 1.78), (-2.20, 1.20), (-2.56, 0.74), (-2.74, 0.58)],
              [(-0.50, 1.92), (-0.66, 1.88), (-1.12, 1.74), (-1.56, 1.42), (-1.98, 0.86), (-2.38, 0.40), (-2.66, 0.34)], sg * 0.56, 0.11, PAINT, tone)
        s.tube((sg * 0.34, 2.05, -0.62), (sg * 0.65, 2.05, -0.62), 0.085, sides=14, mat=RUST, tint=STEEL)
        s.tube((sg * 0.44, 0.48, -2.58), (sg * 0.68, 0.48, -2.58), 0.075, sides=14, mat=RUST, tint=STEEL)
        cylinder(s, (sg * 0.46, 1.02, -0.70), (sg * 0.46, 1.34, -1.74), 0.075, 0.62)
        fender(s, [(-0.62, 1.22), (-0.80, 1.66), (-1.12, 1.84), (-1.92, 1.84), (-2.28, 1.62)], sg * 0.72, sg * 1.38, tone)
        s.beam((sg * 0.42, 1.24, -1.30), (sg * 0.80, 1.80, -1.50), 0.06, 0.05, RUST, lods=NEAR)
        # Farol de trabajo sobre el guardabarros.
        s.tube((sg * 0.95, 1.84, -1.30), (sg * 0.95, 2.02, -1.30), 0.022, sides=7, mat=RUST, lods=NEAR)
        s.box((sg * 0.95, 2.11, -1.32), (0.26, 0.18, 0.15), RUBBER, (0.32, 0.32, 0.32), BOTH)
        s.box((sg * 0.95, 2.11, -1.402), (0.21, 0.13, 0.012), GLASS, (1, 1, 1), NEAR)
        s.box((sg * 0.40, 0.72, -2.62), (0.06, 0.52, 0.20), RUST, (0.62, 0.58, 0.55), NEAR)
        # Mangueras.
        hose = [Vector((sg * 0.28, y, z)) for y, z in ((1.30, -0.45), (1.62, -0.75), (1.50, -1.10), (1.22, -1.30))]
        for p, q in zip(hose, hose[1:]):
            s.tube(p, q, 0.022, sides=6, mat=RUBBER, tint=(0.25, 0.25, 0.25), caps=False, lods=NEAR)
        wheel(s, sg * 1.09, -1.55, 1.0 + sg * 0.4)
    s.tube((-0.56, 1.30, -1.86), (0.56, 1.30, -1.86), 0.095, sides=16, mat=PAINT, tint=YELLOW)
    # Volteo: cilindro, palanca que gira en el travesaño y biela hasta el balde.
    cylinder(s, (0, 2.02, -0.66), (0, 1.94, -1.72), 0.085, 0.62)
    blade(s, [(-1.62, 2.02), (-1.78, 2.02), (-1.98, 1.32), (-2.10, 0.72)], [(-1.62, 1.88), (-1.72, 1.60), (-1.76, 1.28), (-1.98, 0.64)], 0.0, 0.12, PAINT, tone)
    s.beam((0, 0.72, -2.02), (0, 0.94, -2.72), 0.09, 0.11, RUST, (0.7, 0.66, 0.62), BOTH)
    s.box((0, 0.92, -2.72), (0.24, 0.24, 0.12), RUST, (0.62, 0.58, 0.55), NEAR)
    for x in (-0.36, 0.36):
        s.beam((x, 1.30, -0.62), (x, 1.98, -0.62), 0.05, 0.05, RUST, lods=NEAR)
    # Choque por componente: chasis delantero, ruedas/guardabarros, torres, brazos y palanca de volteo.
    s.solid((0, 0.90, -1.14), (0.94, 0.74, 2.04))
    for sg in (-1, 1):
        s.solid((sg * 1.09, 0.84, -1.55), (0.60, 1.68, 1.68))
        s.solid((sg * 1.05, 1.78, -1.52), (0.66, 0.16, 1.00))
        s.solid((sg * 0.44, 1.64, -0.72), (0.24, 1.12, 0.88))
        s.solid((sg * 0.56, 1.64, -1.52), (0.16, 0.56, 0.84))
        s.solid((sg * 0.56, 0.86, -2.28), (0.16, 0.62, 0.82))
    s.solid((0, 1.38, -1.86), (1.12, 0.24, 0.24))
    s.solid((0, 1.44, -1.86), (0.18, 1.24, 0.36))
    bucket(s, tone)


def loader(s, bend=0.14):
    """La pala entera, con el origen en el piso y en el medio. `bend` = cuánto quedó quebrada en la articulación."""
    tone = worn(YELLOW)
    rear(s, tone)
    cab(s, tone)
    for y in (0.70, 1.14):
        s.box((0, y, 0.18), (0.46, 0.07, 0.44), RUST, (0.62, 0.58, 0.55), BOTH)
    s.tube((0, 0.56, 0.06), (0, 1.28, 0.06), 0.085, sides=14, mat=RUST, tint=STEEL)
    for sg in (-1, 1):
        cylinder(s, (sg * 0.36, 0.92, 0.55), (sg * 0.38, 0.92, -0.42), 0.055, 0.55)
    s.solid((0, 0.92, 0.06), (0.86, 0.72, 0.48))
    s.push(0, 0, 0.06, bend)
    front(s, tone)
    s.pop()
