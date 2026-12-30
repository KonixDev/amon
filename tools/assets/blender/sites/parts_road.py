"""Piezas de camino para `checkpoint.py`, `fuel_stop.py`, `lighthouse.py` y `radio_mast.py`: autos abandonados, colectivo, camión
quemado, contenedor, barreras de hormigón, bolsas de arena, alambre de púa, escaleras de caño, letras y muebles.

Los vehículos miran a -Z y se arman en el origen del marco local: `s.push(x, y, z, giro)` antes y `s.pop()` después. Todo trae
sus cajas de choque, que son las de lo que se ve: por una ventanilla rota se pasa."""
import math

from mathutils import Matrix, Vector, noise

from common_site import BOTH, FAR, NEAR, UV
from parts_loader import chamfered, loft, pane, patch
from parts_rock import clip, fbm, lathe, peeled, quad, surf

PAINT, RUST, RUBBER, CLOTH, WOOD, GLASS = "metal_painted", "metal_rust", "timber_dark", "canvas_worn", "planks_weathered", "glass_dirty"
# Esmalte de carrocería: la pintura gastada de la textura de chapa ya viene comida de óxido; esta deja ver el color.
ENAMEL = "plaster_damp"
OLIVE, KHAKI, BLACK, STEEL = (0.44, 0.49, 0.28), (0.92, 0.82, 0.60), (0.26, 0.26, 0.27), (0.78, 0.76, 0.73)


# --- pintura y superficies ---------------------------------------------------------------------------------------------------
def aged(color, dirt=0.35, rust=0.18, seed=0.0, high=1.0):
    """Pintura vieja: decolorada arriba, barro abajo y óxido en manchas. `rust` = cuánto ocupa."""
    def tone(_u, _v, p):
        q = Vector((p[0] + seed, p[1], p[2] - seed))
        k = 0.92 + 0.22 * noise.noise(q * 0.8) + 0.10 * noise.noise(q * 3.3)
        mud = dirt * max(0.0, 1 - p[1] / high) ** 1.2
        bite = max(0.0, min(1.0, (noise.noise(q * 1.7) + 0.5 * noise.noise(q * 5.1) + rust - 0.62 + 0.25 * mud) * 5))
        c = [color[i] * k * (1 - mud * (0.9, 1.0, 1.1)[i]) for i in range(3)]
        return tuple(min(1.0, a + (b - a) * bite * 0.8) for a, b in zip(c, (0.52, 0.33, 0.21)))
    return tone


def burnt(seed=0.0):
    """Chapa quemada: óxido anaranjado con hollín, sobre `metal_rust`."""
    def tone(_u, _v, p):
        q = Vector((p[0] + seed, p[1], p[2]))
        k = 0.62 + 0.55 * noise.noise(q * 1.1) + 0.25 * noise.noise(q * 4.0)
        k = max(0.22, min(1.0, k))
        return (k, k * 0.93, k * 0.86)
    return tone


def stretch(s, mat=ENAMEL, k=0.55):
    """Agranda la textura de un material en todo el sitio. Se llama una vez, antes de `save`: las manchas del revoque se repetían
    cada 2 m y de lejos parecían camuflaje."""
    if mat not in s.mats:
        return
    m = s.mats.index(mat)
    for pair in s.chunks.values():
        for b in pair:
            for f, q in zip(b.f, b.m):
                if q == m:
                    for i in f:
                        b.uv[i] = (b.uv[i][0] * k, b.uv[i][1] * k)


def block(s, center, size, mat="stone_rubble", tint=None, lods=BOTH, solid=True, step=0.9, bottom=False):
    """Como `Site.box`, pero las hiladas quedan siempre acostadas: para mampostería de piedra."""
    c, h = Vector(center), Vector(size) / 2
    tint = tint or s.tint(0.05, 0.95)
    off = (s.rng.random(), 0.0)
    for sx, sz in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        u = Vector((0, 0, size[2])) if sx else Vector((size[0], 0, 0))
        o = Vector((c.x + sx * h.x if sx else c.x - h.x, c.y - h.y, c.z + sz * h.z if sz else c.z - h.z))
        s.plane(o, u, (0, size[1], 0), mat, tint, lods, step, (sx, 0, sz), off)
    for sy in (-1, 1) if bottom else (1,):
        s.plane((c.x - h.x, c.y + sy * h.y, c.z - h.z), (size[0], 0, 0), (0, 0, size[2]), mat, tint, lods, step, (0, sy, 0), off)
    if solid:
        s.solid(center, size)


def tone_at(tone, p=(0, 1, 0)):
    return tone(0, 0, Vector(p)) if callable(tone) else tone


def flat_uv(out, mat=None):
    axis = max(range(3), key=lambda i: abs(out[i]))
    if mat in (PAINT, ENAMEL):
        # La pintura de la textura viene muy picada: más grande, las manchas parecen de chapa y no de granito.
        k = 0.3 if mat == PAINT else 0.55
        return (lambda u, v, p: (p.z * k, p.y * k)) if axis == 0 else (lambda u, v, p: (p.x * k, p.z * k)) if axis == 1 else (lambda u, v, p: (p.x * k, p.y * k))
    if mat == CLOTH:
        return (lambda u, v, p: (p.z, p.y)) if axis == 0 else (lambda u, v, p: (p.x, p.z)) if axis == 1 else (lambda u, v, p: (p.x, p.y))
    return (lambda u, v, p: (p.z * UV, p.y * UV)) if axis == 0 else (lambda u, v, p: (p.x * UV, p.z * UV)) if axis == 1 else (lambda u, v, p: (p.x * UV, p.y * UV))


def skin(s, fn, us, vs, mat, tint, out, lods=BOTH, uv=None, keep=None, smooth=True, back=None, gap=0.012):
    """`surf` que mira hacia `out` sin pensar en el orden. `back` = tono de la cara de adentro (si se ve de los dos lados)."""
    out = Vector(out)
    i, k = (len(us) - 1) // 2, (len(vs) - 1) // 2
    a, b, c, d = (Vector(fn(us[i + p], vs[k + q])) for p, q in ((0, 0), (1, 0), (1, 1), (0, 1)))
    flip = (c - a).cross(d - b).dot(out) < 0
    uv = uv or flat_uv(out, mat)
    surf(s, fn, us, vs, mat, tint, lods, uv, keep, flip=flip, smooth=smooth)
    if back:
        n = out.normalized() * gap
        surf(s, lambda u, v: Vector(fn(u, v)) - n, us, vs, mat, back, NEAR, uv, keep, flip=not flip, smooth=smooth)


def rag(s, fn, us, vs, field, mat, tint, out, back, uv=None, lods=NEAR, gap=0.008):
    """Lona rota: queda donde `field(u, v) < 0`, con el borde cortado al sesgo y no en cuadrados. Se ve de los dos lados."""
    uv = uv or flat_uv(out, mat)
    n = Vector(out).normalized()
    at = {(u, v): Vector(fn(u, v)) for u in us for v in vs}
    F = {(u, v): field(u, v) for u in us for v in vs}
    tone = tint if callable(tint) else (lambda u, v, p: tint)
    for u0, u1 in zip(us, us[1:]):
        for v0, v1 in zip(vs, vs[1:]):
            part = clip([(u, v, F[u, v]) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))], -1)
            if len(part) < 3:
                continue
            place = lambda u, v: (at[u0, v0].lerp(at[u1, v0], (u - u0) / (u1 - u0))).lerp(at[u0, v1].lerp(at[u1, v1], (u - u0) / (u1 - u0)), (v - v0) / (v1 - v0))
            pts = [place(u, v) for u, v, _ in part]
            face = (at[u1, v1] - at[u0, v0]).cross(at[u0, v1] - at[u1, v0]).normalized()
            if face.length < 0.5:
                continue
            face = -face if face.dot(n) < 0 else face
            uvs = [uv(u, v, p) for (u, v, _), p in zip(part, pts)]
            quad(s, pts, face, uvs, mat, [tone(u, v, p) for (u, v, _), p in zip(part, pts)], lods)
            if back:
                quad(s, [p - face * gap for p in pts], -face, uvs, mat, [back] * len(pts), lods)


def grid(a, b, step, *extra):
    n = max(1, math.ceil(abs(b - a) / step))
    base = [a + (b - a) * i / n for i in range(n + 1)]
    lo, hi = min(a, b), max(a, b)
    extra = [e for e in extra if lo < e < hi]
    out = sorted([q for q in base if q in (a, b) or all(abs(q - e) > step * 0.35 for e in extra)] + extra)
    return [q for i, q in enumerate(out) if i == 0 or q - out[i - 1] > 1e-4]


def cable(s, a, b, sag=0.2, r=0.01, parts=7, mat=RUST, tint=(0.4, 0.38, 0.36), lods=NEAR):
    a, b = Vector(a), Vector(b)
    prev = a
    for i in range(1, parts + 1):
        t = i / parts
        p = a.lerp(b, t) - Vector((0, sag * 4 * t * (1 - t), 0))
        s.tube(prev, p, r, sides=4, mat=mat, tint=tint, caps=False, lods=lods)
        prev = p


def ring(s, center, r, thick, axis="y", sides=12, mat=RUST, tint=None, lods=NEAR):
    c = Vector(center)
    at = {"y": lambda a: Vector((math.cos(a), 0, math.sin(a))), "x": lambda a: Vector((0, math.cos(a), math.sin(a))), "z": lambda a: Vector((math.cos(a), math.sin(a), 0))}[axis]
    for i in range(sides):
        s.tube(c + at(2 * math.pi * i / sides) * r, c + at(2 * math.pi * (i + 1) / sides) * r, thick, sides=5, mat=mat, tint=tint, caps=False, lods=lods)


STROKES = {
    "A": [(0, 0, .5, 1), (.5, 1, 1, 0), (.2, .38, .8, .38)], "B": [(0, 0, 0, 1), (0, 1, .8, .9), (.8, .9, .8, .6), (0, .52, .8, .6), (.8, .6, .95, .35), (.95, .35, .8, .05), (.8, .05, 0, 0)],
    "C": [(.95, .85, .6, 1), (.6, 1, .15, .85), (.15, .85, 0, .5), (0, .5, .15, .15), (.15, .15, .6, 0), (.6, 0, .95, .15)], "D": [(0, 0, 0, 1), (0, 1, .6, .95), (.6, .95, 1, .5), (1, .5, .6, .05), (.6, .05, 0, 0)],
    "E": [(0, 0, 0, 1), (0, 1, .9, 1), (0, .52, .7, .52), (0, 0, .9, 0)], "F": [(0, 0, 0, 1), (0, 1, .9, 1), (0, .52, .7, .52)],
    "G": [(.95, .85, .6, 1), (.6, 1, .15, .85), (.15, .85, 0, .5), (0, .5, .15, .15), (.15, .15, .6, 0), (.6, 0, .95, .12), (.95, .12, .95, .45), (.95, .45, .55, .45)],
    "I": [(.5, 0, .5, 1)], "L": [(0, 1, 0, 0), (0, 0, .85, 0)], "M": [(0, 0, 0, 1), (0, 1, .5, .4), (.5, .4, 1, 1), (1, 1, 1, 0)], "N": [(0, 0, 0, 1), (0, 1, .95, 0), (.95, 0, .95, 1)],
    "O": [(.5, 1, .1, .82), (.1, .82, 0, .5), (0, .5, .1, .18), (.1, .18, .5, 0), (.5, 0, .9, .18), (.9, .18, 1, .5), (1, .5, .9, .82), (.9, .82, .5, 1)],
    "R": [(0, 0, 0, 1), (0, 1, .85, .92), (.85, .92, .85, .58), (.85, .58, 0, .5), (.35, .5, .95, 0)], "S": [(.9, .88, .5, 1), (.5, 1, .05, .82), (.05, .82, .15, .56), (.15, .56, .85, .42), (.85, .42, .92, .15), (.92, .15, .5, 0), (.5, 0, .05, .12)],
    "T": [(.5, 0, .5, 1), (0, 1, 1, 1)], "U": [(0, 1, 0, .25), (0, .25, .5, 0), (.5, 0, 1, .25), (1, .25, 1, 1)],
}


def letters(s, text, center, high, wide=None, thick=0.16, deep=0.03, mat="plaster_damp", tint=(0.95, 0.92, 0.82), lods=NEAR, lost=(), facing=-1):
    """Letras de chapa sobre un cartel que mira a -Z (`facing` = 1: a +Z). `lost` = las que se cayeron."""
    wide = wide or high * 0.62
    pitch = wide * 1.42
    x0 = -pitch * (len(text) - 1) / 2 - wide / 2
    cx, cy, cz = center
    for i, ch in enumerate(text):
        if i in lost or ch not in STROKES:
            continue
        for ax, ay, bx, by in STROKES[ch]:
            # Quien mira de frente a -Z tiene su derecha en -X.
            a, b = [Vector((cx + facing * (x0 + i * pitch + px * wide), cy + (py - 0.5) * high, cz)) for px, py in ((ax, ay), (bx, by))]
            d = (b - a).normalized() * thick * high * 0.22
            a, b = a - d, b + d
            n = d.cross(Vector((0, 0, 1))).normalized() * thick * high / 2
            front = Vector((0, 0, facing * deep))
            pts = [a - n + front, b - n + front, b + n + front, a + n + front]
            s.poly(pts, front, [(p.x * UV, p.y * UV) for p in pts], mat, tint, lods)


# --- defensas -----------------------------------------------------------------------------------------------------------------
def jersey(s, x, z, yaw=0.0, length=2.0, stripes=None, chip=0.0, y=0.0, tint=None):
    """Barrera de hormigón de `length` m a lo largo de su Z local. `stripes` = color de las franjas; `chip` = punta rota (0 a 1)."""
    s.push(x, y, z, yaw)
    half = [(0.29, 0.0), (0.29, 0.08), (0.165, 0.30), (0.09, 0.82)]
    side = lambda k: [(w, h * k if h > 0.3 else h) for w, h in half] + [(-w, h * k if h > 0.3 else h) for w, h in reversed(half)]
    tone0 = tint or s.tint(0.10, 0.92)

    def tone(_u, _v, p):
        k = 0.9 + 0.3 * noise.noise(Vector(p) * 1.4 + Vector((x, 0, z)))
        return tuple(c * k for c in tone0)
    a, b = -length / 2, length / 2
    rows = [(a, side(1)), (b - 0.45, side(1)), (b, side(1 - 0.5 * chip))] if chip else [(a, side(1)), (0, side(1)), (b, side(1))]
    loft(s, rows, "concrete_worn", tone, NEAR)
    loft(s, [rows[0], rows[-1]], "concrete_worn", tone0, FAR)
    if stripes:
        for sg in (-1, 1):
            n = max(2, round(length / 0.5))
            for i in range(n):
                z0 = a + 0.12 + (length - 0.3 - 0.5 * bool(chip)) * i / n
                at = lambda zz, t: (sg * (0.165 + (0.09 - 0.165) * t + 0.006), 0.30 + 0.52 * t + 0.002, zz)
                pts = [at(z0, 0.12), at(z0 + 0.2, 0.12), at(z0 + 0.36, 0.86), at(z0 + 0.16, 0.86)]
                s.poly(pts, (sg, 0.15, 0), [(p[2] * UV, p[1] * UV) for p in pts], PAINT, stripes if i % 2 else (0.82, 0.80, 0.74), NEAR)
    for q in (-0.28, 0.28):
        zz = q * length
        for p0, p1 in (((-0.05, 0.80, zz), (-0.04, 0.90, zz)), ((-0.04, 0.90, zz), (0.04, 0.90, zz)), ((0.04, 0.90, zz), (0.05, 0.80, zz))):
            s.tube(p0, p1, 0.011, sides=5, mat=RUST, caps=False, lods=NEAR)
    if chip:
        for k in range(3):
            s.tube((-0.05 + 0.05 * k, 0.32 + 0.1 * k, b - 0.05), (-0.05 + 0.06 * k, 0.40 + 0.13 * k, b + 0.12 + 0.05 * k), 0.008, sides=4, mat=RUST, caps=False, lods=NEAR)
    s.solid((0, 0.15, 0), (0.58, 0.32, length))
    s.solid((0, 0.41, -0.2 * chip), (0.28, 0.82, length - 0.4 * chip))
    s.pop()


def sandbag(s, x, y, z, yaw=0.0, tint=None, tilt=0.0):
    """Una bolsa de arena (0,60 x 0,17 x 0,34 m) apoyada en `y`."""
    k = s.rng.uniform(0.94, 1.08)
    s.push(x, y + 0.085, z, yaw, tilt)
    secs = [(-0.32, 0.66, 0.25), (-0.24, 0.97, 0.93), (0.02, 1.0, 1.0), (0.26, 0.95, 0.90), (0.33, 0.62, 0.22)]
    rim = [(1.0, 0.45), (0.66, 1.0), (-0.66, 1.0), (-1.0, 0.45), (-1.0, -0.5), (-0.66, -1.0), (0.66, -1.0), (1.0, -0.5), (1.0, 0.45)]
    sag = s.rng.uniform(-0.014, 0.014)

    def fn(u, v):
        x0, w, h = secs[int(u)]
        c, d = rim[int(v)]
        return (x0 * k, 0.092 * h * d + (sag if u == 2 else 0), 0.18 * w * c)
    surf(s, fn, list(range(5)), list(range(9)), CLOTH, tint or s.tint(0.14, 0.92), NEAR, lambda u, v, p: (p.x * UV * 2.4, (p.z + p.y) * UV * 2.4), flip=False)
    s.pop()


def sandbags(s, a, b, rows=5, y=0.0, solid=True, ragged=0.0, color=KHAKI):
    """Parapeto de bolsas trabadas de `a` a `b` (x, z). `ragged` = cuántas faltan en la hilada de arriba."""
    a, b = Vector((a[0], y, a[1])), Vector((b[0], y, b[1]))
    L = (b - a).length
    d = (b - a) / L
    yaw = math.atan2(-d.z, d.x)
    n = max(1, round(L / 0.56))
    for r in range(rows):
        off = 0.5 if r % 2 else 0.0
        for i in range(n + (0 if r % 2 == 0 else -1)):
            if r == rows - 1 and s.rng.random() < ragged:
                continue
            p = a + d * ((i + 0.5 + off) * L / n)
            t = s.tint(0.13, 0.95)
            sandbag(s, p.x + s.rng.uniform(-.015, .015), y + r * 0.155, p.z + s.rng.uniform(-.02, .02), yaw + s.rng.uniform(-0.05, 0.05), [c * k for c, k in zip(color, t)])
    h = rows * 0.155 + 0.015
    m = (a + b) / 2
    s.push(m.x, y, m.z, yaw)
    s.box((0, h / 2, 0), (L, h, 0.32), CLOTH, [c * 0.9 for c in color], FAR)
    if solid:
        s.solid((0, h / 2, 0), (L, h, 0.36))
    s.pop()


def wire(s, a, b, r=0.38, turns=3.4, solid=True, y=0.0, squash=1.0):
    """Rollo de alambre de púa estirado de `a` a `b` (x, z), con tres estacas."""
    a, b = Vector((a[0], y, a[1])), Vector((b[0], y, b[1]))
    L = (b - a).length
    d = (b - a) / L
    side = Vector((-d.z, 0, d.x))
    n = round(L * turns)
    seg = 7
    prev = None
    for i in range(n * seg + 1):
        t = i / (n * seg)
        an = 2 * math.pi * i / seg
        k = r * (1 + 0.10 * noise.noise((t * 9, a.x, 0)))
        p = a + d * (t * L + 0.09 * math.sin(an * 0.5)) + side * (math.cos(an) * k) + Vector((0, r * squash + math.sin(an) * k * squash, 0))
        if prev:
            s.tube(prev, p, 0.0075, sides=3, mat=RUST, tint=(0.62, 0.56, 0.50), caps=False, lods=NEAR)
        prev = p
    for i in range(0, n * 2):
        t = (i + 0.5) / (n * 2)
        an = 2 * math.pi * 0.5 * i + 0.8
        p = a + d * (t * L) + side * (math.cos(an) * r) + Vector((0, r * squash + math.sin(an) * r * squash, 0))
        s.tube(p - side * 0.03 + d * 0.02, p + side * 0.03 - d * 0.02, 0.005, sides=3, mat=RUST, caps=False, lods=NEAR)
    for i in range(max(2, round(L / 2.2)) + 1):
        p = a + d * (L * i / max(2, round(L / 2.2)))
        s.tube(p - Vector((0, 0.2, 0)), p + Vector((s.rng.uniform(-.05, .05), r * 2 * squash + 0.18, s.rng.uniform(-.05, .05))), 0.02, sides=5, mat=RUST)
    for h in (0.5, 1.7):
        s.tube(a + Vector((0, r * squash * h, 0)), b + Vector((0, r * squash * h, 0)), 0.006, sides=3, mat=RUST, caps=False, lods=BOTH)
    if solid:
        m = (a + b) / 2
        s.solid((m.x, y + r * squash, m.z), (L, 2 * r * squash, r * 1.3), math.atan2(-d.z, d.x), open=True)


# --- escaleras y barandas --------------------------------------------------------------------------------------------------------
def railing(s, points, high=1.0, mat=RUST, tint=None, bars=2, solid=True, post=1.2, r=0.024, toe=False, yaw_only=True):
    """Baranda de caño por `points` = [(x, y, z)…]."""
    pts = [Vector(p) for p in points]
    up = Vector((0, high, 0))
    for a, b in zip(pts, pts[1:]):
        L = (b - a).length
        n = max(1, round(L / post))
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            s.tube(p, p + up, r, sides=6, mat=mat, tint=tint, caps=False, lods=BOTH if i in (0, n) else NEAR)
        for k in range(bars + 1):
            h = Vector((0, high * (k + 1) / (bars + 1), 0))
            s.tube(a + h, b + h, r if k == bars else r * 0.7, sides=6, mat=mat, tint=tint, caps=False, lods=BOTH if k == bars else NEAR)
        if toe:
            s.beam(a + Vector((0, 0.06, 0)), b + Vector((0, 0.06, 0)), 0.012, 0.12, mat, tint, NEAR)
        if solid:
            m = (a + b) / 2
            flat = Vector((b.x - a.x, 0, b.z - a.z))
            s.solid((m.x, m.y + high / 2, m.z), (flat.length, high + abs(b.y - a.y), 0.05), math.atan2(-flat.z, flat.x), open=True)


def stairs(s, x, y, z, yaw=0.0, steps=8, rise=0.36, deep=0.29, wide=1.0, mat=RUST, tint=None, rails=(True, True), high=0.95, block=False, tread_mat=None, open_top=0):
    """Escalera derecha que sube hacia -Z local. El primer escalón arranca en z = 0; termina `steps * deep` m más allá, a
    `steps * rise`. `rails` = baranda de la izquierda (-x) y de la derecha. `block` = maciza hasta el piso."""
    s.push(x, y, z, yaw)
    tread_mat = tread_mat or mat
    H, L = steps * rise, steps * deep
    for i in range(steps):
        top, mid = (i + 1) * rise, -(i + 0.5) * deep
        t = tint or s.tint(0.10, 0.9)
        if block:
            s.box((0, top / 2, mid), (wide, top, deep), tread_mat, t, BOTH if steps < 9 else NEAR, step=0.6, skip=("-y",))
            s.solid((0, top / 2, mid), (wide, top, deep))
        else:
            s.box((0, top - 0.022, mid - 0.01), (wide, 0.044, deep + 0.03), tread_mat, t, BOTH, step=2.0)
            s.box((0, top - 0.05, mid + deep / 2 - 0.0), (wide, 0.05, 0.02), mat, [c * 0.8 for c in t], NEAR, step=2.0)
            s.solid((0, top - 0.11, mid), (wide, 0.22, deep))
    if not block:
        for sg in (-1, 1):
            s.beam((sg * (wide / 2 + 0.02), 0.02, 0.05), (sg * (wide / 2 + 0.02), H - rise + 0.06, -L + deep * 0.6), 0.04, 0.20, mat, tint, BOTH)
    for sg, on in zip((-1, 1), rails):
        if not on:
            continue
        xx = sg * (wide / 2 + 0.03)
        a, b = Vector((xx, rise, -deep * 0.5)), Vector((xx, H, -L + deep * 0.5))
        n = max(1, round((b - a).length / 1.1))
        for i in range(n + 1):
            p = a.lerp(b, i / n)
            s.tube(p - Vector((0, 0.1, 0)), p + Vector((0, high, 0)), 0.02, sides=5, mat=mat, tint=tint, caps=False, lods=NEAR)
        for h, r in ((high, 0.024), (high * 0.5, 0.014)):
            s.tube(a + Vector((0, h, 0)), b + Vector((0, h, 0)), r, sides=6, mat=mat, tint=tint, caps=False, lods=BOTH if h == high else NEAR)
        for i in range(0, steps, 2):
            k = min(2, steps - i)
            s.solid((xx, (i + 1) * rise + (high + (k - 1) * rise) / 2, -(i + k / 2) * deep), (0.05, high + (k - 1) * rise, deep * k), open=True)
    s.pop()


def grate(s, center, size, bars=9, mat=RUST, tint=None, solid=True, along="x"):
    """Piso de rejilla: marco, planchuelas y, de lejos, una chapa. `center` es el medio de la cara de arriba."""
    x, y, z = center
    w, d = size
    tint = tint or s.tint(0.08, 0.8)
    for e in (-1, 1):
        s.box((x + e * (w / 2 - 0.025), y - 0.045, z), (0.05, 0.09, d), mat, tint, NEAR, step=3.0)
        s.box((x, y - 0.045, z + e * (d / 2 - 0.025)), (w, 0.09, 0.05), mat, tint, NEAR, step=3.0)
    for i in range(bars):
        t = (i + 0.5) / bars - 0.5
        if along == "x":
            s.box((x, y - 0.018, z + t * (d - 0.08)), (w - 0.06, 0.035, (d - 0.08) / bars * 0.62), mat, tint, NEAR, step=3.0)
        else:
            s.box((x + t * (w - 0.08), y - 0.018, z), ((w - 0.08) / bars * 0.62, 0.035, d - 0.06), mat, tint, NEAR, step=3.0)
    s.box((x, y - 0.045, z), (w, 0.09, d), mat, tint, FAR)
    if solid:
        s.solid((x, y - 0.06, z), (w, 0.12, d), open=True)


# --- ruedas -----------------------------------------------------------------------------------------------------------------------
def wheel(s, x, y, z, r=0.31, w=0.19, yaw=0.0, side=1, tyre=True, tint=None, rim=None, sides=14, solid=False, lying=False):
    """Rueda con el eje en X (`lying` = acostada); `side` = para qué lado va la cara linda."""
    s.push(x, y, z, yaw)
    s.M = s.M @ (Matrix.Identity(4) if lying else Matrix.Rotation(-math.pi / 2 * side, 4, "Z"))
    h = w / 2
    rubber = tint or [c * s.rng.uniform(0.85, 1.1) for c in BLACK]
    if tyre:
        lathe(s, [(0.60 * r, -h * 0.9), (0.90 * r, -h), (r, -h * 0.72), (r, h * 0.72), (0.90 * r, h), (0.62 * r, h * 0.92), (0.59 * r, h * 0.5)], RUBBER, sides, rubber, NEAR)
    rim = rim or (0.62, 0.58, 0.54)
    lathe(s, [(0.64 * r, h * (0.95 if not tyre else 0.80)), (0.56 * r, h * 0.55), (0.36 * r, h * 0.35), (0.22 * r, h * 0.62), (0.0005, h * 0.66)], RUST, sides, rim, NEAR)
    if not tyre:
        lathe(s, [(0.62 * r, -h), (0.55 * r, -h * 0.3), (0.55 * r, h * 0.3), (0.64 * r, h)], RUST, sides, rim, NEAR)
        lathe(s, [(0.0005, -h * 0.4), (0.55 * r, -h * 0.4)], RUST, sides, [c * 0.6 for c in rim], NEAR)
    k = r if tyre else r * 0.63
    s.tube((0, -h * 0.9, 0), (0, h * 0.9, 0), k, sides=14, mat=RUBBER if tyre else RUST, tint=[c * 0.9 for c in rubber] if tyre else rim, lods=FAR)
    s.pop()
    if solid:
        s.solid((x, y, z), (2 * r * 0.9, w, 2 * r * 0.9) if lying else (w, 2 * r, 2 * r * 0.8), yaw)


def tyres(s, x, z, count=4, y=0.0, r=0.33, w=0.2):
    """Pila de cubiertas."""
    for k in range(count):
        s.push(x + s.rng.uniform(-.05, .05), y + w * (k + 0.5), z + s.rng.uniform(-.05, .05))
        rubber = [c * s.rng.uniform(0.8, 1.15) for c in BLACK]
        lathe(s, [(0.60 * r, w * 0.40), (0.58 * r, 0), (0.60 * r, -w * 0.40)], RUBBER, 14, [c * 0.7 for c in rubber], NEAR, inside=True)
        lathe(s, [(0.60 * r, -w * 0.45), (0.9 * r, -w * 0.5), (r, -w * 0.34), (r, w * 0.34), (0.9 * r, w * 0.5), (0.60 * r, w * 0.45)], RUBBER, 14, rubber, NEAR)
        s.pop()
    s.tube((x, y, z), (x, y + w * count, z), r * 0.97, sides=14, mat=RUBBER, tint=BLACK, lods=FAR)
    s.solid((x, y + w * count / 2, z), (1.7 * r, w * count, 1.7 * r))


# --- autos --------------------------------------------------------------------------------------------------------------------------
# L largo, W ancho; `cowl` y `wind` = base y tope del parabrisas; `back` y `tail` = tope y base de la luneta; en z, con el frente en -L/2.
CARS = {
    "sedan": dict(L=4.30, W=1.66, roof=1.38, cowl=-0.72, wind=-0.18, back=0.92, tail=1.42, axles=(-1.34, 1.28)),
    "wagon": dict(L=4.40, W=1.68, roof=1.44, cowl=-0.76, wind=-0.24, back=1.86, tail=2.12, axles=(-1.36, 1.30)),
    "pickup": dict(L=4.75, W=1.74, roof=1.56, cowl=-0.92, wind=-0.46, back=0.46, tail=0.56, axles=(-1.50, 1.42)),
}


def car(s, kind="sedan", color=(0.42, 0.60, 0.74), wreck=False, flat=0.05, doors=(), hood=0.0, trunk=0.0, glass=0.5, wheels=(1, 1, 1, 1), rust=0.16, seed=0.0, load=False, parts=True):
    """Auto de los setenta, genérico. `wreck` = quemado, sobre las llantas. `doors` = puertas abiertas: ('l', 0,9 rad)…
    `hood` y `trunk` = capot y baúl levantados (radianes; None = lo sacaron). `wheels` = qué ruedas tiene (adelante izq, der, atrás izq, der)."""
    c = CARS[kind]
    L, W, roof, cowl, wind, back, tail = (c[k] for k in ("L", "W", "roof", "cowl", "wind", "back", "tail"))
    a, b = -L / 2, L / 2
    mat = RUST if wreck else ENAMEL
    tone = burnt(seed) if wreck else aged(color, 0.45, rust, seed, 0.9)
    dark = (0.34, 0.31, 0.29) if wreck else (0.36, 0.35, 0.34)
    bed = kind == "pickup"
    s.push(0, -(0.14 if wreck else flat), 0)
    ra, wy, sill = 0.385, 0.32, 0.27
    low_end = lambda z: sill + 0.10 * max(0.0, (abs(z) - L / 2 + 0.45) / 0.45) ** 2

    def low(z):
        for q in c["axles"]:
            if abs(z - q) < ra - 1e-6:
                return max(low_end(z), wy + math.sqrt(ra * ra - (z - q) ** 2))
        return low_end(z)
    belt = lambda z: (0.80 + 0.09 * (z - a) / (cowl - a) if z < cowl else 0.90 if z < tail or bed else 0.90 - 0.05 * ((z - tail) / (b - tail)) ** 2)
    girth = lambda z: W / 2 * (1 - 0.13 * max(0.0, (abs(z) - L / 2 + 0.75) / 0.75) ** 2.2)
    half = lambda z, y: girth(z) - 0.045 * max(0.0, (0.60 - y) / 0.35) ** 2 - 0.055 * max(0.0, (y - 0.60) / 0.30) ** 1.6
    marks = [q + ra * math.cos(math.radians(k)) for q in c["axles"] for k in range(0, 181, 30)]
    opened = {name: ang for name, ang in doors}
    d0, d1 = cowl + 0.06, cowl + (1.06 if kind != "sedan" else 1.0)
    stations = grid(a, b, 0.42, d0, d1, *marks)
    rows = [0.0, 0.42, 0.72, 1.0]
    for sg, name in ((-1, "l"), (1, "r")):
        side = lambda z, t: (sg * half(z, low(z) + (belt(z) - low(z)) * t), low(z) + (belt(z) - low(z)) * t, z)
        keep = (lambda z, t: not (d0 < z < d1 and t > 0.01)) if name in opened else None
        skin(s, side, stations, rows, mat, tone, (sg, 0, 0), NEAR, keep=keep, back=dark)
        skin(s, lambda z, t: (sg * half(z, 0.6), low_end(z) + (belt(z) - low_end(z)) * t, z), [a, a + 0.6, 0, b - 0.6, b], [0, 1], mat, tone, (sg, 0, 0), FAR)
        if name in opened:
            # La hoja: mismo perfil, girada en su bisagra.
            hx = sg * half(d0, 0.6)
            s.push(hx, 0, d0, sg * opened[name])
            leaf = lambda z, t: (sg * (half(z, sill + (0.9 - sill) * t) - abs(hx)), sill + 0.03 + (0.87 - sill) * t, z - d0)
            skin(s, leaf, [d0, (d0 + d1) / 2, d1], [0, 0.42, 0.72, 1], mat, tone, (sg, 0, 0), NEAR)
            skin(s, lambda z, t: Vector(leaf(z, t)) - Vector((sg * 0.07, 0, 0)), [d0, (d0 + d1) / 2, d1], [0, 0.5, 1], CLOTH if not wreck else RUST, (0.42, 0.34, 0.28) if not wreck else dark, (-sg, 0, 0), NEAR)
            s.box((-sg * 0.035, 0.58, d1 - d0 - 0.005), (0.07, 0.60, 0.012), mat, tone_at(tone), NEAR)
            s.box((-sg * 0.035, 0.905, (d1 - d0) / 2), (0.08, 0.03, d1 - d0), mat, tone_at(tone), NEAR)
            for z0, y0, z1, y1 in ((0.03, 0.9, wind + 0.12 - d0, roof - 0.06), (wind + 0.12 - d0, roof - 0.06, d1 - d0 - 0.02, roof - 0.06), (d1 - d0 - 0.02, 0.9, d1 - d0 - 0.02, roof - 0.06)):
                s.beam((-sg * (0.03 + 0.12 * (y0 > 1)), y0, z0), (-sg * (0.03 + 0.12 * (y1 > 1)), y1, z1), 0.03, 0.035, mat, tone_at(tone), NEAR)
            s.solid((-sg * 0.04, 0.6, (d1 - d0) / 2), (0.12, 0.62, d1 - d0))
            s.pop()
        elif not wreck:
            for z in (d0, d1):
                s.beam((sg * (half(z, 0.45) + 0.002), sill + 0.06, z), (sg * (half(z, 0.88) + 0.002), 0.88, z), 0.006, 0.010, RUBBER, (0.12, 0.12, 0.12), NEAR)
            s.box((sg * (half(d1, 0.78) + 0.012), 0.76, d1 - 0.14), (0.02, 0.028, 0.13), RUST, STEEL, NEAR)
        if not wreck and parts:
            s.box((sg * (half(0, 0.55) + 0.006), 0.55, 0), (0.014, 0.035, c["axles"][1] - c["axles"][0] - 2 * ra), RUST, STEEL, NEAR)
            s.beam((sg * half(cowl, 0.9), 0.93, cowl + 0.16), (sg * (half(cowl, 0.9) + 0.13), 0.98, cowl + 0.10), 0.015, 0.02, RUST, STEEL, NEAR)
            s.box((sg * (half(cowl, 0.9) + 0.15), 1.0, cowl + 0.09), (0.15, 0.10, 0.04), RUST, STEEL, NEAR)
        # Guardabarros por dentro.
        for q in c["axles"]:
            arch = [math.radians(k) for k in range(0, 181, 30)]
            skin(s, lambda t, k: (sg * (W / 2 - 0.05 - k * 0.32), wy + math.sin(t) * ra, q + math.cos(t) * ra), arch, [0, 1], RUBBER, (0.14, 0.14, 0.14), (0, -1, 0), NEAR, smooth=True)
            s.poly([(sg * (W / 2 - 0.37), wy + math.sin(t) * ra, q + math.cos(t) * ra) for t in arch], (sg, 0, 0), [(0, 0)] * len(arch), RUBBER, (0.12, 0.12, 0.12), NEAR)
    # Capot y baúl, con su comba.
    lid = lambda z, t: (girth(z) * t * 0.94, belt(z) + 0.045 * (1 - t * t) - 0.004, z)
    across = [-1, -0.5, 0, 0.5, 1]

    def cover(z0, z1, lift, hinge):
        # `None` = no está.
        zs = grid(z0, z1, 0.35)
        if lift:
            h = Vector((0, belt(hinge), hinge))
            way = 1 if hinge > (z0 + z1) / 2 else -1
            rot = Matrix.Rotation(way * lift, 3, "X")
            up = rot @ Vector((0, 1, 0))
            turned = lambda z, t: rot @ (Vector(lid(z, t)) - h) + h
            skin(s, turned, zs, across, mat, tone, up, NEAR, back=dark, gap=0.03)
            skin(s, turned, [z0, z1], [-1, 1], mat, tone, up, FAR)
            w_lid = girth((z0 + z1) / 2) * 1.88
            p0 = rot @ (Vector((0, belt(z0), z0)) - h) + h
            p1 = rot @ (Vector((0, belt(z1), z1)) - h) + h
            dp = p1 - p0
            for k in range(2):
                c_lid = p0.lerp(p1, (k + 0.5) / 2)
                s.solid((c_lid.x, c_lid.y, c_lid.z), (w_lid, max(0.08, abs(dp.y) / 2), max(0.08, abs(dp.z) / 2)))
        elif lift is not None:
            skin(s, lid, zs, across, mat, tone, (0, 1, 0), NEAR)
            skin(s, lid, [z0, z1], [-1, 1], mat, tone, (0, 1, 0), FAR)
    cover(a + 0.03, cowl, hood, cowl)
    if hood != 0.0:
        s.box((0, 0.50, (a + cowl) / 2), (W * 0.8, 0.03, cowl - a - 0.1), RUBBER, (0.2, 0.2, 0.2), NEAR)
        s.box((0, 0.64, (a + cowl) / 2 + 0.05), (0.42, 0.34, 0.62), RUST, (0.42, 0.40, 0.38), NEAR)
        s.tube((0.0, 0.82, (a + cowl) / 2), (0.0, 0.92, (a + cowl) / 2), 0.17, sides=12, mat=RUST, tint=(0.5, 0.3, 0.22), lods=NEAR)
        s.box((0.52, 0.66, a + 0.5), (0.24, 0.20, 0.18), RUBBER, (0.2, 0.2, 0.2), NEAR)
        s.box((0, 0.62, a + 0.16), (0.66, 0.36, 0.05), RUST, (0.35, 0.33, 0.32), NEAR)
        for k in range(3):
            cable(s, (0.12, 0.80, a + 0.6 + 0.12 * k), (0.42, 0.74, a + 0.45 + 0.1 * k), -0.06, 0.008, 4, RUBBER, (0.15, 0.15, 0.15))
    if bed:
        # Caja: piso, costados por dentro y tapa.
        z0 = tail + 0.02
        s.box((0, 0.60, (z0 + b) / 2), (W - 0.12, 0.04, b - z0 - 0.04), WOOD if not wreck else RUST, (0.6, 0.56, 0.5), BOTH, step=0.8)
        for sg in (-1, 1):
            s.box((sg * (W / 2 - 0.10), 0.905, (z0 + b) / 2), (0.10, 0.03, b - z0 - 0.04), mat, tone_at(tone), NEAR)
            patch(s, (sg * (W / 2 - 0.15), 0.60, z0), (sg * (W / 2 - 0.15), 0.60, b - 0.05), (sg * (W / 2 - 0.15), 0.90, b - 0.05), (sg * (W / 2 - 0.15), 0.90, z0), (-sg, 0, 0), mat, tone, NEAR)
        patch(s, (-W / 2 + 0.1, 0.60, b - 0.06), (W / 2 - 0.1, 0.60, b - 0.06), (W / 2 - 0.1, 0.90, b - 0.06), (-W / 2 + 0.1, 0.90, b - 0.06), (0, 0, -1), mat, tone, NEAR)
        patch(s, (-W / 2 + 0.08, 0.3, z0), (W / 2 - 0.08, 0.3, z0), (W / 2 - 0.08, 0.92, z0), (-W / 2 + 0.08, 0.92, z0), (0, 0, 1), mat, tone, BOTH)
    elif kind == "sedan":
        cover(tail, b - 0.03, trunk, tail)
    # Trompa y cola: panel, parrilla, faros y paragolpes.
    for end, z in ((-1, a), (1, b)):
        g, top = girth(z), belt(z)
        patch(s, (-g, low_end(z), z), (g, low_end(z), z), (g * 0.97, top, z), (-g * 0.97, top, z), (0, 0, end), mat, tone, BOTH)
        s.box((0, 0.42, z + end * 0.075), (W * 0.94, 0.12, 0.06), RUST, (0.60, 0.60, 0.60), BOTH, step=0.6)
        for x in (-0.45, 0.45):
            s.box((x, 0.42, z + end * 0.04), (0.06, 0.08, 0.1), RUST, lods=NEAR)
        if end < 0:
            s.box((0, 0.66, z - 0.012), (0.80, 0.17, 0.02), RUBBER, (0.10, 0.10, 0.10), NEAR)
            for k in range(5):
                s.box((0, 0.60 + k * 0.03, z - 0.028), (0.78, 0.009, 0.012), RUST, STEEL, NEAR)
            for x in (-0.55, 0.55):
                s.tube((x, 0.66, z + 0.01), (x, 0.66, z - 0.035), 0.098, sides=12, mat=RUST, tint=STEEL, lods=NEAR)
                s.tube((x, 0.66, z - 0.03), (x, 0.66, z - 0.042), 0.082, 0.07, sides=12, mat=GLASS if not wreck else RUBBER, tint=(1, 1, 1) if not wreck else (0.1, 0.1, 0.1), lods=NEAR)
        elif not bed:
            for x in (-0.60, 0.60):
                s.box((x, 0.68, z + 0.012), (0.26, 0.11, 0.024), PAINT if not wreck else RUBBER, (0.55, 0.10, 0.07) if not wreck else (0.1, 0.1, 0.1), NEAR)
            s.box((0, 0.62, z + 0.012), (0.34, 0.13, 0.014), PAINT, (0.12, 0.12, 0.12), NEAR)
    # Cabina: techo, parantes, vidrios.
    top_w, base_w = W / 2 - 0.22, W / 2 - 0.09
    crown = lambda z, t: (top_w * t, roof - 0.05 * t * t - 0.02 * ((z - (wind + back) / 2) / (back - wind) * 2) ** 2, z)
    skin(s, crown, grid(wind, back, 0.5), across, mat, tone, (0, 1, 0), NEAR, back=[c * 0.8 for c in dark], gap=0.03)
    skin(s, crown, [wind, back], [-1, 1], mat, tone, (0, 1, 0), FAR)
    post = lambda p, q, k, l=BOTH: s.beam(p, q, k, 0.05, mat, tone_at(tone, p), l)
    ry = roof - 0.055
    mids = [d1 + 0.02] + ([d1 + 0.95] if kind == "wagon" else [])
    for sg in (-1, 1):
        name = "l" if sg < 0 else "r"
        lo = lambda z: Vector((sg * base_w, 0.89, z))
        hi = lambda z: Vector((sg * top_w, ry, z))
        post(lo(cowl + 0.02), hi(wind), 0.05)
        post(lo(tail - 0.02), hi(back), 0.13 if kind == "sedan" else 0.08)
        post(hi(wind), hi(back), 0.05, NEAR)
        if not bed:
            for z in mids:
                post(lo(z), hi(z), 0.06, NEAR)
        ends = [(cowl + 0.04, wind + 0.03)] + [(z, z) for z in (mids if not bed else [])] + [(tail - 0.06, back - 0.03)]
        for (z0, t0), (z1, t1) in zip(ends, ends[1:]):
            if (name in opened and z0 < d1 - 0.2) or wreck or s.rng.random() > glass:
                continue
            pane(s, lo(z0), lo(z1), hi(t1) - Vector((0, 0.02, 0)), hi(t0) - Vector((0, 0.02, 0)), (sg, 0.2, 0), s.rng.uniform(0.25, 0.7) if s.rng.random() < 0.4 else None)
    if not wreck:
        for z0, t0, way in ((cowl + 0.01, wind, -1), (tail - 0.01, back, 1)):
            broken = s.rng.random() > glass + 0.15
            pane(s, (-base_w, 0.90, z0), (base_w, 0.90, z0), (top_w, ry, t0), (-top_w, ry, t0), (0, 0.4, way), 0.3 if broken else None)
    # Adentro: piso, butacas, tablero y volante.
    seat = (0.50, 0.36, 0.27) if not wreck else (0.40, 0.36, 0.33)
    stuff = ENAMEL if not wreck else RUST
    s.box((0, sill + 0.02, (cowl + min(tail, 1.4)) / 2), (W - 0.16, 0.04, min(tail, 1.4) - cowl + 0.1), RUBBER if not wreck else RUST, dark, NEAR, step=2)
    s.box((0, 0.74, cowl + 0.12), (W - 0.24, 0.28, 0.24), RUBBER if not wreck else RUST, (0.24, 0.22, 0.2), NEAR, step=2)
    ring(s, (-0.36, 0.86, cowl + 0.34), 0.17, 0.012, "z", 10, RUBBER, (0.16, 0.16, 0.16))
    s.tube((-0.36, 0.76, cowl + 0.2), (-0.36, 0.86, cowl + 0.34), 0.02, sides=5, mat=RUBBER, lods=NEAR)
    benches = [cowl + 0.86] if bed else [cowl + 0.86, cowl + 1.70]
    for i, z in enumerate(benches):
        for x in ((-0.38, 0.38) if i == 0 and not bed else (0,)):
            w = 0.56 if x else W - 0.36
            s.box((x, 0.47, z - 0.08), (w, 0.16, 0.50), stuff, seat, NEAR, step=2)
            s.beam((x, 0.50, z + 0.17), (x, 1.02, z + 0.30), w, 0.12, stuff, seat, NEAR)
    # Ruedas.
    for i, on in enumerate(wheels):
        sg, z = (-1 if i % 2 == 0 else 1), c["axles"][i // 2]
        if on:
            turn = 0.18 if i < 2 and not wreck else 0.0
            wheel(s, sg * (W / 2 - 0.12), 0.31 if not wreck else 0.32, z, 0.31, 0.19, turn, sg, tyre=not wreck, sides=14)
        else:
            s.tube((sg * (W / 2 - 0.30), 0.31, z), (sg * (W / 2 - 0.16), 0.31, z), 0.12, sides=10, mat=RUST, lods=NEAR)
    if load:
        # Portaequipaje con valijas atadas.
        for z in (wind + 0.25, back - 0.2):
            s.beam((-top_w, roof + 0.05, z), (top_w, roof + 0.05, z), 0.03, 0.03, RUST, STEEL, NEAR)
        suitcase(s, -0.25, roof + 0.07, (wind + back) / 2 - 0.12, 0.05, (0.62, 0.22, 0.42), (0.52, 0.34, 0.22), solid=True)
        suitcase(s, 0.30, roof + 0.07, (wind + back) / 2 + 0.05, 1.5, (0.55, 0.18, 0.38), (0.30, 0.36, 0.34), solid=True)
        suitcase(s, -0.12, roof + 0.29, (wind + back) / 2 - 0.02, 0.2, (0.70, 0.16, 0.44), (0.60, 0.52, 0.38), solid=True)
    if bed:
        s.solid((0, 0.575, (a + tail) / 2), (W, 0.67, tail - a))
        s.solid((0, 0.44, (tail + b) / 2), (W, 0.38, b - tail))
        for sg in (-1, 1):
            s.solid((sg * (W / 2 - 0.08), 0.76, (tail + b) / 2), (0.16, 0.32, b - tail))
        s.solid((0, 0.76, b - 0.04), (W, 0.32, 0.1))
    else:
        s.solid((0, 0.575, 0), (W, 0.67, L))
    # Cabina: zona vidriada abierta a tiros (`open=True`), techo y parantes sólidos.
    win_h = max(0.10, roof - 0.07 - 0.91)
    s.solid((0, 0.91 + win_h / 2, (wind + back) / 2), (2 * top_w + 0.06, win_h, back - wind + 0.10), open=True)
    s.solid((0, roof - 0.03, (wind + back) / 2), (2 * top_w + 0.10, 0.08, back - wind + 0.16))
    for sg in (-1, 1):
        px = sg * (base_w + top_w) / 2
        s.solid((px, 0.91 + win_h / 2, (cowl + 0.02 + wind) / 2), (0.09, win_h, 0.10))
        s.solid((px, 0.91 + win_h / 2, (tail - 0.02 + back) / 2), (0.09, win_h, 0.14 if kind == "sedan" else 0.10))
    s.pop()


def suitcase(s, x, y, z, yaw, size=(0.62, 0.2, 0.42), tint=(0.5, 0.34, 0.22), solid=False, standing=False):
    w, h, d = size
    s.push(x, y + (d / 2 if standing else h / 2), z, yaw, math.pi / 2 if standing else 0.0)
    s.box((0, 0, 0), (w, h, d), ENAMEL, tint, NEAR, step=2)
    for e in (-1, 1):
        s.box((e * w * 0.32, 0, 0), (0.035, h + 0.012, d + 0.012), RUBBER, (0.3, 0.22, 0.16), NEAR, step=2)
    s.box((0, 0, -d / 2 - 0.02), (0.15, 0.025, 0.035), RUBBER, (0.25, 0.2, 0.16), NEAR)
    s.pop()
    if solid:
        s.solid((x, y + (d / 2 if standing else h / 2), z), (w, d if standing else h, h if standing else d), yaw)


# --- colectivo -----------------------------------------------------------------------------------------------------------------------
BUS_FLOOR = 0.80


def bus(s, color=(0.26, 0.48, 0.74), band=(0.86, 0.80, 0.64), seed=0.0, sag=0.0):
    """Colectivo trompudo de 9,6 m: se sube por la puerta de adelante o la de atrás (lado +X), se camina por el pasillo y se sale por
    las ventanillas rotas. El piso queda a 0,80 m; al fondo, contra la luneta, hay lugar para una caja en (-0,55, 0,80, 4,02)."""
    W, F, B, HIGH = 2.46, -3.85, 4.65, 3.18
    half, waist, sash, eave, axles, ra, wy = W / 2, 1.52, 2.42, 2.78, (-1.95, 2.05), 0.54, 0.48
    base = aged(color, 0.5, 0.18, seed, 1.0)
    cream = aged(band, 0.25, 0.14, seed + 3, 1.0)
    inner = aged((0.82, 0.84, 0.76), 0.2, 0.14, seed + 7, 1.6)
    paint = lambda u, v, p: (cream if 1.02 < p[1] < 1.30 or p[1] > 2.40 else base)(u, v, p)
    fronts, backs = (-3.62, -2.64), (3.14, 4.12)
    s.push(0, -sag, 0)

    def low(z):
        for q in axles:
            if abs(z - q) < ra - 1e-6:
                return wy + math.sqrt(ra * ra - (z - q) ** 2)
        return 0.36
    marks = [q + ra * math.cos(math.radians(k)) for q in axles for k in range(0, 181, 30)]
    pillars = [F + 0.05, -2.50, -1.40, -0.30, 0.80, 1.90, 3.00, B - 0.05]
    ys = [0.0, 1.02, 1.024, 1.30, 1.304, waist]
    for sg in (-1, 1):
        gaps = (fronts, backs) if sg > 0 else ()
        free = lambda z, _t: not any(g0 < z < g1 for g0, g1 in gaps)
        edges = [e for g in gaps for e in g]
        stations = grid(F, B, 0.7, *marks, *edges)
        side = lambda z, y: (sg * half, max(y, low(z)) if y > 0 else low(z), z)
        skin(s, side, stations, ys, ENAMEL, paint, (sg, 0, 0), NEAR, keep=free, smooth=False)
        skin(s, lambda z, y: (sg * (half - 0.05), y, z), grid(F, B, 1.1, *edges), [BUS_FLOOR, waist], ENAMEL, inner, (-sg, 0, 0), NEAR, keep=free, smooth=False)
        skin(s, lambda z, y: (sg * half, y, z), sorted({F, B, *edges}), [0.42, 1.02, 1.024, waist], ENAMEL, paint, (sg, 0, 0), FAR, keep=free, smooth=False)
        # Banda de arriba y curva del techo.
        # Sobre las puertas no hay banda: si no, al subir el estribo se golpea la cabeza.
        skin(s, lambda z, y: (sg * half, y, z), grid(F, B, 1.2, *edges), [sash, eave], ENAMEL, paint, (sg, 0, 0), BOTH, back=(0.5, 0.5, 0.46), gap=0.05, keep=free, smooth=False)
        for z in pillars:
            s.beam((sg * (half - 0.025), waist, z), (sg * (half - 0.025), sash, z), 0.055, 0.07, ENAMEL, tone_at(cream, (sg, 1.9, z)), BOTH)
        runs = [(F + 0.05, fronts[0]), (fronts[1], backs[0]), (backs[1], B - 0.05)] if gaps else [(F + 0.05, B - 0.05)]
        for y, spans in ((waist, runs), (sash, runs)):
            for z0, z1 in spans:
                s.beam((sg * (half - 0.02), y, z0), (sg * (half - 0.02), y, z1), 0.05, 0.05, ENAMEL, tone_at(base, (sg, y, 0)), BOTH)
        for z0, z1 in zip(pillars, pillars[1:]):
            if sg > 0 and any(g0 < (z0 + z1) / 2 < g1 for g0, g1 in gaps) or s.rng.random() < 0.40:
                continue
            q = sg * (half - 0.03)
            pane(s, (q, waist + 0.03, z0 + 0.04), (q, waist + 0.03, z1 - 0.04), (q, sash - 0.03, z1 - 0.04), (q, sash - 0.03, z0 + 0.04), (sg, 0, 0), s.rng.uniform(0.2, 0.8) if s.rng.random() < 0.45 else None)
        for g0, g1 in gaps:
            # Vano: marco, hoja plegada contra el lado y estribo.
            for z in (g0, g1):
                s.beam((sg * (half - 0.03), 0.40, z), (sg * (half - 0.03), eave, z), 0.07, 0.07, ENAMEL, tone_at(base, (sg, 1, z)), BOTH)
            s.beam((sg * (half - 0.03), eave - 0.05, g0), (sg * (half - 0.03), eave - 0.05, g1), 0.06, 0.09, ENAMEL, tone_at(cream, (sg, 2.7, g0)), BOTH)
            s.push(sg * (half - 0.09), 0.44, g0 + 0.05, sg * 0.25)
            s.box((-sg * 0.21, 0.42, 0), (0.42, 0.84, 0.03), ENAMEL, tone_at(base, (sg, 0.8, g0)), NEAR, step=0.5)
            s.box((-sg * 0.21, 1.84, 0), (0.42, 0.05, 0.03), ENAMEL, tone_at(base, (sg, 0.8, g0)), NEAR)
            for x in (0.02, 0.40):
                s.box((-sg * x, 1.3, 0), (0.04, 1.05, 0.03), ENAMEL, tone_at(base, (sg, 0.8, g0)), NEAR)
            s.pop()
            s.box((sg * (half - 0.19), 0.38, (g0 + g1) / 2), (0.42, 0.05, g1 - g0 - 0.04), RUST, (0.5, 0.46, 0.42), BOTH, step=0.6)
            s.box((sg * (half - 0.41), 0.59, (g0 + g1) / 2), (0.03, 0.40, g1 - g0 - 0.04), RUST, (0.42, 0.40, 0.38), NEAR)
            for z, way in ((g0 + 0.02, 1), (g1 - 0.02, -1)):
                patch(s, (sg * (half - 0.41), 0.38, z), (sg * half, 0.38, z), (sg * half, BUS_FLOOR, z), (sg * (half - 0.41), BUS_FLOOR, z), (0, 0, way), RUST, (0.42, 0.40, 0.38), NEAR)
            s.solid((sg * (half - 0.19), 0.29, (g0 + g1) / 2), (0.44, 0.22, g1 - g0))
            s.tube((sg * (half - 0.36), 0.8, g1 - 0.06), (sg * (half - 0.36), 2.4, g1 - 0.06), 0.018, sides=6, mat=RUST, tint=STEEL, caps=False, lods=NEAR)
        for q in axles:
            arch = [math.radians(k) for k in range(0, 181, 30)]
            skin(s, lambda t, k: (sg * (half - k * 0.42), wy + math.sin(t) * ra, q + math.cos(t) * ra), arch, [0, 1], RUBBER, (0.14, 0.14, 0.14), (0, -1, 0), NEAR)
            s.poly([(sg * (half - 0.42), wy + math.sin(t) * ra, q + math.cos(t) * ra) for t in arch], (sg, 0, 0), [(0, 0)] * len(arch), RUBBER, (0.12, 0.12, 0.12), NEAR)
            wheel(s, sg * (half - 0.16), wy, q, 0.46, 0.26, 0, sg, tint=(0.24, 0.24, 0.24), sides=16)
        # Choque del costado: zócalo y banda de arriba; la ventanilla rota se pasa.
        cuts = [F] + [e for g in gaps for e in g] + [B]
        for z0, z1 in zip(cuts[::2], cuts[1::2]):
            s.solid((sg * (half - 0.03), (0.36 + waist) / 2, (z0 + z1) / 2), (0.08, waist - 0.36, z1 - z0))
            s.solid((sg * (half - 0.03), (sash + eave) / 2, (z0 + z1) / 2), (0.08, eave - sash, z1 - z0))
    # Techo.
    bow = lambda z, a: (math.sin(a) * half, eave + math.cos(a) * (HIGH - eave) if abs(a) < 1.571 else eave, z)
    turns = [math.radians(k) for k in (-90, -66, -42, -15, 15, 42, 66, 90)]
    roof = lambda u, v, p: [c * 0.95 for c in cream(u, v, p)]
    skin(s, bow, grid(F, B, 1.1), turns, ENAMEL, roof, (0, 1, 0), NEAR, back=(0.52, 0.52, 0.47), gap=0.05)
    skin(s, bow, [F, B], turns[::2] + [turns[-1]], ENAMEL, roof, (0, 1, 0), FAR)
    for z in (-1.2, 2.2):
        s.box((0, HIGH + 0.02, z), (0.62, 0.09, 0.62), ENAMEL, tone_at(cream, (0, 2, z)), NEAR)
    s.solid((0, HIGH - 0.05, (F + B) / 2), (1.7, 0.18, B - F))
    for sg in (-1, 1):
        s.solid((sg * 1.02, (eave + HIGH) / 2 - 0.05, (F + B) / 2), (0.36, HIGH - eave - 0.1, B - F))
    # Piso: queda libre el pozo de cada estribo.
    for x0, x1, zs in ((-half + 0.05, half - 0.41, ((F, B),)), (half - 0.41, half - 0.05, ((F, fronts[0]), (fronts[1], backs[0]), (backs[1], B)))):
        for z0, z1 in zs:
            s.box(((x0 + x1) / 2, BUS_FLOOR - 0.03, (z0 + z1) / 2), (x1 - x0, 0.06, z1 - z0), RUBBER, (0.46, 0.43, 0.40), BOTH, step=1.2)
            s.solid(((x0 + x1) / 2, BUS_FLOOR - 0.10, (z0 + z1) / 2), (x1 - x0, 0.20, z1 - z0))
    s.solid((0, 0.55, (F + B) / 2 + 0.2), (1.4, 0.36, B - F - 0.6))
    s.box((0, 0.56, (F + B) / 2), (1.3, 0.34, B - F - 0.4), RUST, (0.35, 0.32, 0.3), BOTH, step=3)
    # Frente: parabrisas partido y cartel de recorrido. Trompa con parrilla.
    for z, way, lo in ((F, -1, 1.40), (B, 1, waist)):
        patch(s, (-half, 0.42, z), (half, 0.42, z), (half, lo, z), (-half, lo, z), (0, 0, way), ENAMEL, paint, BOTH, step=0.3)
        patch(s, (-half + 0.05, BUS_FLOOR, z - way * 0.05), (half - 0.05, BUS_FLOOR, z - way * 0.05), (half - 0.05, lo, z - way * 0.05), (-half + 0.05, lo, z - way * 0.05), (0, 0, -way), ENAMEL, inner, NEAR)
        ends = [bow(z, a) for a in turns]
        for zz, w2 in ((z, way), (z - way * 0.05, -way)):
            face = [(-half, sash, zz), (half, sash, zz)] + [(x, y, zz) for x, y, _ in reversed(ends)]
            s.poly(face, (0, 0, w2), [(p[0] * UV, p[1] * UV) for p in face], ENAMEL, tone_at(cream, (0, 2.4, z)), BOTH if w2 == way else NEAR)
        for x in (-half + 0.04, 0, half - 0.04):
            s.beam((x, lo, z - way * 0.02), (x, sash, z - way * 0.02), 0.07, 0.05, ENAMEL, tone_at(cream, (x, 1.9, z)), BOTH)
        for x0, x1 in ((-half + 0.07, -0.04), (0.04, half - 0.07)):
            if way < 0 and x0 > 0:
                pane(s, (x0, lo + 0.02, z - way * 0.02), (x1, lo + 0.02, z - way * 0.02), (x1, sash - 0.02, z - way * 0.02), (x0, sash - 0.02, z - way * 0.02), (0, 0, way), 0.35)
            else:
                pane(s, (x0, lo + 0.02, z - way * 0.02), (x1, lo + 0.02, z - way * 0.02), (x1, sash - 0.02, z - way * 0.02), (x0, sash - 0.02, z - way * 0.02), (0, 0, way))
        s.solid((0, (0.36 + lo) / 2, z - way * 0.04), (W, lo - 0.36, 0.1))
        for x in (-half + 0.04, 0, half - 0.04):
            s.solid((x, (lo + sash) / 2, z - way * 0.03), (0.08, sash - lo, 0.08))
        for x0, x1 in ((-half + 0.08, -0.04), (0.04, half - 0.08)):
            s.solid(((x0 + x1) / 2, (lo + sash) / 2, z - way * 0.03), (x1 - x0, sash - lo, 0.06), open=True)
        s.solid((0, (sash + eave) / 2, z - way * 0.03), (W, eave - sash, 0.08))
        s.box((0, 0.50, z + way * 0.10), (W + 0.04, 0.20, 0.09), RUST, STEEL, BOTH, step=0.8)
    s.box((0, 2.62, F - 0.03), (1.30, 0.24, 0.06), RUBBER, (0.16, 0.16, 0.16), BOTH, step=0.7)
    letters(s, "TERMINAL", (0, 2.62, F - 0.05), 0.13, tint=(0.80, 0.70, 0.38), deep=0.014)
    nose = lambda w, y1: chamfered(w, 0.50, y1, 0.20, 0.05)
    loft(s, [(F + 0.02, nose(0.98, 1.42)), (F - 0.55, nose(0.92, 1.34)), (F - 0.86, nose(0.82, 1.20))], ENAMEL, base, BOTH)
    s.box((0, 0.88, F - 0.875), (0.92, 0.50, 0.03), RUBBER, (0.10, 0.10, 0.10), NEAR)
    for k in range(6):
        s.box((0, 0.67 + k * 0.085, F - 0.90), (0.94, 0.022, 0.02), RUST, STEEL, NEAR)
    for x in (-0.66, 0.66):
        s.tube((x, 0.88, F - 0.80), (x, 0.88, F - 0.90), 0.135, sides=14, mat=RUST, tint=STEEL)
        s.tube((x, 0.88, F - 0.90), (x, 0.88, F - 0.915), 0.11, 0.09, sides=14, mat=GLASS, tint=(1, 1, 1), lods=NEAR)
    s.box((0, 0.52, F - 0.98), (2.0, 0.17, 0.08), RUST, STEEL, BOTH, step=0.8)
    s.solid((0, 0.88, F - 0.44), (1.92, 1.04, 0.94))
    # Asientos: dobles a la izquierda y simples a la derecha; el pasillo queda de 1 m.
    leather = (0.52, 0.25, 0.17)

    def seat(x, z, w, broken=False):
        s.push(x, BUS_FLOOR, z)
        s.box((0, 0.42, 0), (w, 0.10, 0.42), ENAMEL, [q * s.rng.uniform(0.85, 1.15) for q in leather], NEAR, step=2)
        if not broken:
            s.beam((0, 0.46, 0.20), (0, 0.98, 0.29), w, 0.07, ENAMEL, [q * s.rng.uniform(0.85, 1.15) for q in leather], NEAR)
        s.tube((-w / 2 + 0.03, 1.02, 0.29), (w / 2 - 0.03, 1.02, 0.29), 0.016, sides=5, mat=RUST, tint=STEEL, caps=False, lods=NEAR)
        for e in (-1, 1):
            s.tube((e * (w / 2 - 0.03), 0, -0.12), (e * (w / 2 - 0.03), 0.40, -0.12), 0.014, sides=5, mat=RUST, caps=False, lods=NEAR)
            s.tube((e * (w / 2 - 0.03), 0, 0.20), (e * (w / 2 - 0.03), 1.02, 0.29), 0.014, sides=5, mat=RUST, caps=False, lods=NEAR)
        s.solid((0, 0.24, 0.03), (w, 0.48, 0.48))
        if not broken:
            s.solid((0, 0.74, 0.25), (w, 0.52, 0.12))
        s.pop()
    for i, z in enumerate((-2.05, -1.23, -0.41, 0.41, 1.23, 2.05, 2.87)):
        if i != 3:
            seat(-0.76, z, 0.82, i == 5)
        if i not in (4, 6):
            seat(0.96, z, 0.42, i == 1)
    seat(-0.66, -3.10, 0.5)
    ring(s, (-0.66, 1.62, -3.52), 0.24, 0.016, "y", 14, RUBBER, (0.16, 0.16, 0.16))
    s.tube((-0.66, 0.8, -3.66), (-0.66, 1.62, -3.52), 0.025, sides=6, mat=RUBBER, lods=NEAR)
    s.box((-0.3, 1.18, F + 0.20), (1.7, 0.42, 0.28), RUBBER, (0.26, 0.25, 0.24), NEAR, step=1)
    s.solid((-0.3, 1.10, F + 0.20), (1.7, 0.6, 0.30))
    for x in (-0.28, 0.52):
        s.tube((x, 2.52, -2.4), (x, 2.52, 4.2), 0.017, sides=5, mat=RUST, tint=STEEL, caps=False, lods=NEAR)
        for z in (-2.4, -0.2, 2.0, 4.2):
            s.tube((x, 2.52, z), (x, 3.02, z), 0.012, sides=4, mat=RUST, caps=False, lods=NEAR)
    s.pop()


# --- camión militar --------------------------------------------------------------------------------------------------------------------
def truck(s, seed=0.0, ruined=True):
    """Camión del ejército quemado, de 6,7 m. La caja queda a 1,16 m con lugar para un botín en (0, 1,16, 0,55); la compuerta
    de atrás (z = 3,3) está caída."""
    W, FLOOR = 2.30, 1.16
    mat, tone = (RUST, burnt(seed)) if ruined else (PAINT, aged(OLIVE, 0.5, 0.3, seed))
    dark = (0.30, 0.27, 0.25)
    for sg in (-1, 1):
        s.beam((sg * 0.42, 0.78, -3.2), (sg * 0.42, 0.78, 3.25), 0.09, 0.20, RUST, (0.45, 0.4, 0.37), BOTH)
    for z in (-2.45, 0.95, 2.15):
        s.tube((-0.9, 0.50, z), (0.9, 0.50, z), 0.075, sides=8, mat=RUST, tint=(0.45, 0.4, 0.37), caps=False, lods=NEAR)
        s.tube((-0.17, 0.5, z), (0.17, 0.5, z), 0.2, sides=10, mat=RUST, tint=(0.5, 0.45, 0.4), lods=NEAR)
        for sg in (-1, 1):
            # Una rueda se quemó entera y quedó la llanta.
            wheel(s, sg * (W / 2 - 0.17), 0.46, z, 0.48, 0.28, 0.0, sg, tyre=not (ruined and (z < 0 or (sg > 0 and z > 2))), tint=(0.2, 0.19, 0.18), sides=16, solid=(z > 0))
    # Capot y guardabarros.
    loft(s, [(-3.22, chamfered(0.52, 0.86, 1.46, 0.12)), (-2.3, chamfered(0.60, 0.86, 1.62, 0.14)), (-1.72, chamfered(0.66, 0.86, 1.70, 0.14))], mat, tone)
    s.box((0, 1.12, -3.235), (0.80, 0.50, 0.03), RUBBER, (0.10, 0.10, 0.10), NEAR)
    for k in range(7):
        s.box((-0.36 + 0.12 * k, 1.12, -3.26), (0.035, 0.52, 0.03), mat, tone_at(tone, (k, 1, 0)), NEAR)
    s.box((0, 0.72, -3.42), (2.2, 0.20, 0.12), mat, tone_at(tone, (0, 0.7, -3)), BOTH, step=0.6)
    for sg in (-1, 1):
        rim = [(-3.12, 0.92), (-2.98, 1.08), (-2.0, 1.10), (-1.76, 0.88), (-1.70, 0.60)]
        skin(s, lambda i, k: (sg * (0.50 + 0.65 * k), rim[int(i)][1], rim[int(i)][0]), list(range(5)), [0, 0.5, 1], mat, tone, (0, 1, 0), BOTH, back=dark, smooth=False)
        s.tube((sg * 0.86, 1.24, -3.05), (sg * 0.86, 1.24, -3.2), 0.12, sides=12, mat=mat, tint=tone_at(tone, (sg, 1, -3)))
        s.box((sg * 0.86, 1.12, -3.08), (0.05, 0.1, 0.05), mat, lods=NEAR)
        s.solid((sg * 0.86, 0.6, -2.42), (0.6, 1.0, 1.4))
    s.solid((0, 1.0, -2.45), (1.3, 1.36, 1.7))
    # Cabina: puerta izquierda arrancada.
    y0, y1, y2, z0, z1 = 0.80, 1.62, 2.36, -1.72, -0.52
    for sg in (-1, 1):
        q = sg * (W / 2 - 0.08)
        if sg > 0:
            patch(s, (q, y0, z0), (q, y0, z1), (q, y1, z1), (q, y1, z0), (sg, 0, 0), mat, tone, BOTH)
            patch(s, (q - sg * .04, y0, z0), (q - sg * .04, y0, z1), (q - sg * .04, y1, z1), (q - sg * .04, y1, z0), (-sg, 0, 0), RUST, dark, NEAR)
        for z in (z0, z1):
            s.beam((q, y0, z), (q, y2, z + (0.12 if z == z0 else 0)), 0.07, 0.07, mat, tone_at(tone, (sg, 1, z)), BOTH)
        s.beam((q, y2, z0 + 0.12), (q, y2, z1), 0.07, 0.07, mat, tone_at(tone, (sg, 2, 0)), BOTH)
    g = W / 2 - 0.08
    patch(s, (-g, y0, z0), (g, y0, z0), (g, y1 + 0.02, z0), (-g, y1 + 0.02, z0), (0, 0, -1), mat, tone, BOTH)
    patch(s, (-g, y0, z0 + .04), (g, y0, z0 + .04), (g, y1, z0 + .04), (-g, y1, z0 + .04), (0, 0, 1), RUST, dark, NEAR)
    for way, zz in ((1, z1), (-1, z1 - 0.04)):
        patch(s, (-g, y0, zz), (g, y0, zz), (g, 1.75, zz), (-g, 1.75, zz), (0, 0, way), mat if way > 0 else RUST, tone if way > 0 else dark, BOTH if way > 0 else NEAR)
    s.beam((-g, y1, z0), (g, y1, z0), 0.06, 0.06, mat, tone_at(tone, (0, 1.6, z0)), BOTH)
    s.beam((0, y1, z0), (0, y2, z0 + 0.12), 0.05, 0.05, mat, tone_at(tone, (0, 2, z0)), NEAR)
    skin(s, lambda z, t: (g * t, y2 + 0.04 + 0.06 * (1 - t * t), z), [z0 + 0.05, (z0 + z1) / 2, z1 + 0.04], [-1, -0.5, 0, 0.5, 1], mat, tone, (0, 1, 0), BOTH, back=dark, gap=0.04)
    s.box((0, y0 + 0.02, (z0 + z1) / 2), (2 * g, 0.05, z1 - z0), RUST, dark, NEAR, step=2)
    for x in (-0.55, 0.45):
        for k in range(4):
            s.tube((x - 0.2 + 0.13 * k, 1.1, -1.25), (x - 0.2 + 0.13 * k, 1.55, -0.72), 0.012, sides=4, mat=RUST, caps=False, lods=NEAR)
        s.box((x, 1.08, -1.0), (0.5, 0.05, 0.48), RUST, dark, NEAR)
    ring(s, (-0.55, 1.55, -1.42), 0.22, 0.013, "z", 12, RUST, (0.4, 0.37, 0.34))
    s.tube((-0.55, 1.1, -1.65), (-0.55, 1.55, -1.42), 0.02, sides=5, mat=RUST, lods=NEAR)
    # Cabina: piso/asientos, frente, espalda y puerta derecha sólidos; puerta izquierda arrancada y ventanillas abiertas.
    s.solid((0, y0 + 0.15, (z0 + z1) / 2), (2 * g, 0.30, z1 - z0))
    s.solid((0, (y0 + y1) / 2, z0 + 0.04), (2 * g, y1 - y0, 0.10))
    s.solid((0, (y0 + 1.75) / 2, z1 - 0.04), (2 * g, 1.75 - y0, 0.10))
    s.solid((g, (y0 + y1) / 2, (z0 + z1) / 2), (0.10, y1 - y0, z1 - z0))
    s.solid((0, y2 + 0.05, (z0 + z1) / 2 + 0.05), (W - 0.16, 0.14, z1 - z0))
    # Caja: piso de tablas, barandas de costado y arcos.
    b0, b1 = -0.36, 3.30
    s.box((0, FLOOR - 0.13, (b0 + b1) / 2), (W - 0.06, 0.10, b1 - b0), RUST, (0.42, 0.38, 0.35), BOTH, step=1)
    n = 9
    for i in range(n):
        x = -W / 2 + 0.1 + (W - 0.2) * (i + 0.5) / n
        cut = 0.5 * s.rng.random() if i in (1, 6) else 0.0
        s.box((x, FLOOR - 0.04, (b0 + b1 - cut) / 2), ((W - 0.2) / n - 0.012, 0.08, b1 - b0 - cut), WOOD, s.tint(0.18, 0.42), NEAR, step=1.2)
    s.box((0, FLOOR - 0.04, (b0 + b1) / 2), (W - 0.1, 0.08, b1 - b0), WOOD, (0.42, 0.4, 0.38), FAR)
    s.solid((0, FLOOR - 0.12, (b0 + b1) / 2), (W, 0.24, b1 - b0))
    for sg in (-1, 1):
        q = sg * (W / 2 - 0.03)
        for y, w in ((FLOOR + 0.12, 0.17), (FLOOR + 0.35, 0.15), (FLOOR + 0.57, 0.15)):
            gone = sg > 0 and y > FLOOR + 0.5
            s.box((q, y, (b0 + b1) / 2 - (0.8 if gone else 0)), (0.04, w, b1 - b0 - (1.6 if gone else 0)), WOOD, s.tint(0.15, 0.5), BOTH, step=1.2)
        for z in (b0 + 0.1, 0.85, 2.05, b1 - 0.1):
            s.box((q + sg * 0.035, FLOOR + 0.30, z), (0.05, 0.74, 0.07), RUST, (0.6, 0.55, 0.5), NEAR)
        if sg < 0:
            s.solid((q, FLOOR + 0.32, (b0 + b1) / 2), (0.08, 0.66, b1 - b0), open=True)
        else:
            s.solid((q, FLOOR + 0.32, (b0 + b1 - 1.6) / 2), (0.08, 0.66, b1 - b0 - 1.6), open=True)
            s.solid((q, FLOOR + 0.22, b1 - 0.8), (0.08, 0.44, 1.6), open=True)
    s.box((0, FLOOR + 0.33, b0 + 0.02), (W - 0.1, 0.64, 0.05), mat, tone_at(tone, (0, 1.4, 0)), BOTH, step=0.5)
    s.solid((0, FLOOR + 0.33, b0 + 0.02), (W, 0.66, 0.07))
    # Compuerta colgando (empalma debajo del piso de la caja para no crear un escalón que trabe la subida).
    s.push(0, FLOOR - 0.08, b1 + 0.03, 0, -0.10)
    s.box((0, -0.31, 0), (W - 0.12, 0.60, 0.05), mat, tone_at(tone, (1, 1.2, 3)), BOTH, step=0.5)
    s.solid((0, -0.39, 0), (W - 0.12, 0.46, 0.06))
    s.pop()
    bows = [b0 + 0.1, 0.85, 2.05, b1 - 0.1]
    arc = lambda t: Vector(((W / 2 - 0.02) * math.copysign(min(1.0, abs(t) * 1.35), t), FLOOR + 0.64 + 1.16 * (1 - max(0.0, abs(t) - 0.45) / 0.55) ** (0.7 if abs(t) > 0.45 else 1), 0))
    ts = [-1, -0.86, -0.72, -0.45, 0, 0.45, 0.72, 0.86, 1]
    for i, z in enumerate(bows):
        lean = 0.10 * (i == 3)
        for t0, t1 in zip(ts, ts[1:]):
            if i == 2 and t0 >= 0.45:
                continue
            s.tube(arc(t0) + Vector((0, 0, z + lean * arc(t0).y)), arc(t1) + Vector((0, 0, z + lean * arc(t1).y)), 0.02, sides=5, mat=RUST, caps=False)
    # Lo que quedó de la lona, sobre la mitad de adelante.
    torn = lambda z, t: fbm((z * 0.9 + seed, t * 1.6, 3.3), 3) - 0.12 + 0.17 * (z - b0)
    rag(s, lambda z, t: arc(t) * 1.012 + Vector((0, -0.05 * math.sin((z - b0) / 1.2 * math.pi) ** 2, z)), grid(b0 + 0.1, 2.05, 0.3), [-1, -0.86, -0.72, -0.45, -0.2, 0, 0.2, 0.45, 0.72, 0.86, 1], torn, CLOTH,
        lambda u, v, p: [c * (0.8 + 0.5 * noise.noise(p * 1.5)) for c in (0.42, 0.44, 0.28)], (0, 1, 0), (0.24, 0.24, 0.17), lambda u, v, p: (v * 1.4, p.z * UV))


# --- contenedor ---------------------------------------------------------------------------------------------------------------------------
BOX_FLOOR = 0.17


def container(s, color=(0.50, 0.58, 0.36), length=6.06, doors=(1.9, 2.4), holes=(), seed=0.0, rust=0.16, inside=None, inside_mat=PAINT):
    """Contenedor de `length` x 2,44 x 2,59 m, a lo largo de Z, con la boca en -Z. `doors` = cuánto abre cada hoja (izq, der; None = no
    está; 0 = cerrada). `holes` = ventanas cortadas: (lado -1/1, desde z, abajo, hasta z, arriba). El piso queda a 0,17 m."""
    W, H, a, b = 2.44, 2.59, -length / 2, length / 2
    x, lo, hi = W / 2 - 0.03, 0.15, H - 0.10
    tone = aged(color, 0.4, rust, seed, 1.0)
    lining = aged(inside or [c * 0.5 + 0.28 for c in color], 0.3, rust * 0.8, seed + 5, 1.0)
    frame = tone_at(tone, (0, 1.4, 0))
    shape = ((0.0, 0.0), (0.075, 0.0), (0.110, -0.038), (0.185, -0.038), (0.22, 0.0))

    def ribs(z0, z1, extra=()):
        n = max(1, round((z1 - z0) / 0.30))
        pitch = (z1 - z0) / n
        out = [(z0 + pitch * (i + u / 0.24), d * 1.1) for i in range(n) for u, d in shape] + [(z1, 0.0)]
        for e in extra:
            k = next(i for i, (z, _) in enumerate(out) if z >= e)
            (za, da), (zb, db) = out[k - 1], out[k]
            if e - za > 1e-3 and zb - e > 1e-3:
                out.insert(k, (e, da + (db - da) * (e - za) / (zb - za)))
        return out

    def panel(columns, rows, at, out, keep=None):
        zs = [c[0] for c in columns]
        depth = dict(columns)
        # Se corta en caras chatas: el canto de cada pliegue tiene que quedar vivo.
        fn = lambda z, y: at(z, y, depth[z])
        skin(s, fn, zs, rows, PAINT, tone, out, NEAR, keep=keep, smooth=False)
        n = Vector(out) * 0.006
        skin(s, lambda z, y: Vector(at(z, y, depth[z])) - n, zs, rows, inside_mat, lining, -Vector(out), NEAR, keep=keep, smooth=False)
        skin(s, lambda z, y: at(z, y, 0), sorted({zs[0], zs[-1], *(e for e in keep_edges)}), sorted({rows[0], rows[-1], *keep_rows}), PAINT, tone, out, FAR, keep=keep, smooth=False)
    for sg in (-1, 1):
        mine = [h for h in holes if h[0] == sg]
        keep_edges = [e for h in mine for e in (h[1], h[3])]
        keep_rows = [e for h in mine for e in (h[2], h[4])]
        free = (lambda z, y: not any(h[1] < z < h[3] and h[2] < y < h[4] for h in mine)) if mine else None
        panel(ribs(a + 0.08, b - 0.08, keep_edges), sorted({lo, 1.3, hi, *keep_rows}), lambda z, y, d: (sg * (x + d), y, z), (sg, 0, 0), free)
        z = a
        for h in sorted(mine, key=lambda q: q[1]):
            for y in (h[2], h[4]):
                s.beam((sg * (x - 0.02), y, h[1]), (sg * (x - 0.02), y, h[3]), 0.09, 0.05, RUST, (0.6, 0.55, 0.5), BOTH)
            for zz in (h[1], h[3]):
                s.beam((sg * (x - 0.02), h[2], zz), (sg * (x - 0.02), h[4], zz), 0.09, 0.05, RUST, (0.6, 0.55, 0.5), BOTH)
            s.solid((sg * (x - 0.02), H / 2, (z + h[1]) / 2), (0.09, H, h[1] - z))
            s.solid((sg * (x - 0.02), h[2] / 2, (h[1] + h[3]) / 2), (0.09, h[2], h[3] - h[1]))
            s.solid((sg * (x - 0.02), (h[4] + H) / 2, (h[1] + h[3]) / 2), (0.09, H - h[4], h[3] - h[1]))
            z = h[3]
        s.solid((sg * (x - 0.02), H / 2, (z + b) / 2), (0.09, H, b - z))
    keep_edges, keep_rows = [], []
    panel(ribs(-x + 0.08, x - 0.08), [lo, 1.3, hi], lambda q, y, d: (q, y, b - 0.03 + d), (0, 0, 1))
    s.solid((0, H / 2, b - 0.05), (W, H, 0.09))
    roof = lambda z, q, d: (q, H - 0.03 + d * 0.5, z)
    panel(ribs(a + 0.08, b - 0.08), [-x, 0, x], roof, (0, 1, 0))
    s.solid((0, H - 0.045, 0), (W, 0.09, length))
    # Marco, esquineros y piso.
    for sx in (-1, 1):
        for y, h in ((0.075, 0.15), (H - 0.05, 0.10)):
            s.box((sx * (W / 2 - 0.04), y, 0), (0.08, h, length), PAINT, frame, BOTH, step=1.6)
        for z in (a + 0.05, b - 0.05):
            s.box((sx * (W / 2 - 0.06), H / 2, z), (0.12, H, 0.10), PAINT, frame, BOTH, step=0.9)
            for y in (0.06, H - 0.05):
                s.box((sx * (W / 2 - 0.08), y, z + (0.02 if z < 0 else -0.02)), (0.17, 0.12, 0.18), RUST, (0.6, 0.56, 0.52), NEAR)
    for z in (a + 0.05, b - 0.05):
        for y, h in ((0.075, 0.15), (H - 0.06, 0.12)):
            s.box((0, y, z), (W - 0.2, h, 0.10), PAINT, frame, BOTH, step=0.9)
    n = 8
    for i in range(n):
        s.box((-x + 0.06 + (2 * x - 0.12) * (i + 0.5) / n, BOX_FLOOR - 0.02, 0), ((2 * x - 0.12) / n - 0.006, 0.04, length - 0.14), WOOD, s.tint(0.12, 0.5), NEAR, step=1.6)
    s.box((0, BOX_FLOOR - 0.02, 0), (2 * x - 0.1, 0.04, length - 0.14), WOOD, (0.5, 0.48, 0.45), FAR)
    s.solid((0, BOX_FLOOR - 0.10, 0), (W, 0.20, length))
    # Hojas con sus trabas.
    for sg, turn in zip((-1, 1), doors):
        if turn is None:
            continue
        wide = W / 2 - 0.10
        s.push(sg * (W / 2 - 0.09), 0, a - 0.01, sg * turn)
        leaf = lambda q, y, d: (-sg * q, y, d * 0.7)
        cols = ribs(0.06, wide - 0.05)
        depth = dict(cols)
        for out, tn, off in ((-1, tone, -0.03), (1, lining, 0.008)):
            skin(s, lambda q, y: (-sg * q, y, off + (depth[q] * 0.6 if out < 0 else depth[q] * 0.6)), [q for q, _ in cols], [0.24, 1.3, H - 0.18], PAINT, tn, (0, 0, out), NEAR, smooth=False)
            skin(s, lambda q, y: (-sg * q, y, off), [0.06, wide - 0.05], [0.24, H - 0.18], PAINT, tn, (0, 0, out), FAR, smooth=False)
        for y in (0.21, H - 0.15):
            s.box((-sg * wide / 2, y, -0.01), (wide, 0.10, 0.06), PAINT, frame, BOTH, step=1.2)
        for q in (0.03, wide - 0.02):
            s.box((-sg * q, H / 2, -0.01), (0.06, H - 0.24, 0.06), PAINT, frame, BOTH, step=1.2)
        for q in (wide * 0.35, wide * 0.72):
            s.tube((-sg * q, 0.2, -0.075), (-sg * q, H - 0.14, -0.075), 0.017, sides=6, mat=RUST, tint=STEEL, lods=NEAR)
            s.box((-sg * (q - 0.07), 1.15, -0.09), (0.22, 0.035, 0.03), RUST, STEEL, NEAR)
            for y in (0.5, 1.3, 2.1):
                s.box((-sg * q, y, -0.06), (0.08, 0.06, 0.05), RUST, lods=NEAR)
        s.solid((-sg * wide / 2, H / 2, -0.02), (wide, H - 0.2, 0.09))
        s.pop()


# --- muebles y restos ------------------------------------------------------------------------------------------------------------------------
def crate(s, x, y, z, size=(0.9, 0.55, 0.6), yaw=0.0, tint=None, solid=True, mat=WOOD):
    """Cajón de tablas con zunchos."""
    w, h, d = size
    t = tint or s.tint(0.12, 0.82)
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0), (w - 0.03, h - 0.02, d - 0.03), mat, [c * 0.85 for c in t], BOTH, step=1.2)
    n = max(2, round(h / 0.17))
    for i in range(n):
        yy = (i + 0.5) * h / n
        for e in (-1, 1):
            s.box((0, yy, e * d / 2), (w, h / n - 0.014, 0.02), mat, [c * s.rng.uniform(0.86, 1.12) for c in t], NEAR, step=2)
            s.box((e * w / 2, yy, 0), (0.02, h / n - 0.014, d), mat, [c * s.rng.uniform(0.86, 1.12) for c in t], NEAR, step=2)
    for ex in (-1, 1):
        s.box((ex * w * 0.36, h / 2, 0), (0.07, h + 0.02, d + 0.045), RUBBER, [c * 0.8 for c in t], NEAR, step=2)
    if solid:
        s.solid((0, h / 2, 0), size)
    s.pop()


def pallet(s, x, z, count=2, yaw=0.0, y=0.0):
    for k in range(count):
        s.push(x + s.rng.uniform(-.04, .04), y + 0.14 * k, z + s.rng.uniform(-.04, .04), yaw + s.rng.uniform(-.07, .07))
        for i in range(6):
            s.box((-0.5 + i * 0.2, 0.128, 0), (0.13, 0.022, 1.02), WOOD, s.tint(0.2, 0.75), NEAR if i % 2 else BOTH, step=2)
        for q in (-0.44, 0, 0.44):
            s.box((0, 0.058, q), (1.12, 0.11, 0.09), WOOD, s.tint(0.2, 0.62), BOTH, step=2)
        s.pop()
    s.solid((x, y + 0.07 * count, z), (1.12, 0.14 * count, 1.02), yaw)


def table(s, x, y, z, yaw=0.0, size=(1.4, 0.76, 0.7), mat=WOOD, tint=(0.62, 0.56, 0.48), solid=True):
    w, h, d = size
    s.push(x, y, z, yaw)
    s.box((0, h - 0.025, 0), (w, 0.05, d), mat, tint, BOTH, step=0.8)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.box((sx * (w / 2 - 0.05), h / 2 - 0.02, sz * (d / 2 - 0.05)), (0.055, h - 0.04, 0.055), RUBBER, lods=NEAR)
        s.box((sx * (w / 2 - 0.05), h - 0.1, 0), (0.03, 0.1, d - 0.12), RUBBER, lods=NEAR)
    if solid:
        s.solid((0, h - 0.04, 0), (w, 0.08, d))
    s.pop()


def chair(s, x, y, z, yaw=0.0, fallen=False, tint=(0.40, 0.42, 0.38)):
    s.push(x, y + (0.21 if fallen else 0), z, yaw, math.pi / 2 if fallen else 0.0)
    s.box((0, 0.45, 0), (0.40, 0.035, 0.40), PAINT, tint, NEAR)
    s.box((0, 0.78, 0.20), (0.40, 0.26, 0.025), PAINT, tint, NEAR)
    for px in (-0.18, 0.18):
        s.tube((px, 0, -0.18), (px, 0.44, -0.18), 0.013, sides=5, mat=RUST, caps=False, lods=NEAR)
        s.tube((px, 0, 0.20), (px, 0.90, 0.20), 0.013, sides=5, mat=RUST, caps=False, lods=NEAR)
    s.pop()


def cot(s, x, y, z, yaw=0.0, tint=OLIVE, fallen=False, solid=True):
    """Catre de campaña de 1,9 m, a lo largo de Z."""
    s.push(x, y, z, yaw)
    if fallen:
        s.M = s.M @ Matrix.Translation((0, 0.36, 0)) @ Matrix.Rotation(1.35, 4, "Z") @ Matrix.Translation((0, -0.36, 0))
    sag = lambda q, t: (0.34 * t, 0.40 - 0.05 * (1 - t * t), q)
    skin(s, sag, [-0.94, -0.3, 0.3, 0.94], [-1, 0, 1], CLOTH, tint, (0, 1, 0), BOTH, back=[c * 0.7 for c in tint], gap=0.015)
    for e in (-1, 1):
        s.tube((e * 0.35, 0.41, -0.97), (e * 0.35, 0.41, 0.97), 0.02, sides=6, mat=RUBBER, lods=NEAR)
        for q in (-0.75, 0, 0.75):
            s.beam((e * 0.33, 0.40, q), (-e * 0.30, 0.0, q + 0.05 * e), 0.03, 0.03, RUBBER, lods=NEAR)
    if solid:
        s.solid((0, 0.36 if fallen else 0.21, 0), (0.45 if fallen else 0.74, 0.72 if fallen else 0.42, 1.94))
    s.pop()


def locker(s, x, y, z, yaw=0.0, tint=(0.40, 0.44, 0.38), doors=1, ajar=0.0):
    s.push(x, y, z, yaw)
    w = 0.42 * doors
    s.box((0, 0.90, 0.0), (w, 1.80, 0.44), PAINT, tint, BOTH, step=0.7)
    for i in range(doors):
        xx = -w / 2 + 0.42 * (i + 0.5)
        s.push(xx - 0.19, 0, -0.225, ajar * (1 if i == doors - 1 else 0))
        s.box((0.19, 0.92, -0.008), (0.38, 1.66, 0.016), PAINT, [c * 0.9 for c in tint], NEAR, step=0.9)
        for k in range(3):
            s.box((0.19, 1.58 - 0.05 * k, -0.02), (0.22, 0.014, 0.01), RUBBER, (0.15, 0.15, 0.15), NEAR)
        s.box((0.33, 0.95, -0.025), (0.02, 0.10, 0.02), RUST, lods=NEAR)
        s.pop()
    s.solid((0, 0.9, 0), (w, 1.8, 0.46))
    s.pop()


def radio(s, x, y, z, yaw=0.0, size=(0.52, 0.30, 0.34), tint=OLIVE, lit=False):
    """Equipo de radio de mesa: frente con perillas, dial y rejilla."""
    w, h, d = size
    s.push(x, y, z, yaw)
    s.box((0, h / 2, 0), size, PAINT, tint, BOTH if w > 0.5 else NEAR, step=0.6)
    f = -d / 2 - 0.004
    s.box((0, h / 2, f), (w * 0.94, h * 0.9, 0.008), PAINT, [c * 0.72 for c in tint], NEAR)
    s.tube((-w * 0.26, h * 0.60, f), (-w * 0.26, h * 0.60, f - 0.012), h * 0.24, sides=12, mat="lamp_glow" if lit else GLASS, tint=(0.9, 0.7, 0.4) if lit else (1, 1, 1), lods=NEAR)
    for k in range(4):
        s.box((w * 0.22, h * (0.42 + 0.12 * k), f - 0.006), (w * 0.34, 0.014, 0.008), RUBBER, (0.12, 0.12, 0.12), NEAR)
    for k in range(5):
        s.tube((-w * 0.40 + k * w * 0.2, h * 0.17, f), (-w * 0.40 + k * w * 0.2, h * 0.17, f - 0.028), 0.018, sides=7, mat=RUBBER, tint=(0.18, 0.18, 0.18), lods=NEAR)
    s.pop()


def rack(s, x, y, z, yaw=0.0, high=1.95, units=6, tint=(0.38, 0.42, 0.42), gone=0.25):
    """Armario de equipos con módulos, algunos arrancados."""
    s.push(x, y, z, yaw)
    w, d = 0.62, 0.55
    s.box((0, high / 2, 0.03), (w, high, d - 0.06), ENAMEL, tint, BOTH, step=0.7)
    for sx in (-1, 1):
        s.box((sx * (w / 2 - 0.02), high / 2, -d / 2 + 0.01), (0.04, high, 0.06), ENAMEL, [c * 0.85 for c in tint], NEAR, step=1)
    for k in range(units):
        h = (high - 0.16) / units
        yy = 0.1 + h * (k + 0.5)
        if s.rng.random() < gone:
            s.box((0, yy, -d / 2 + 0.065), (w - 0.09, h - 0.02, 0.01), RUBBER, (0.08, 0.08, 0.08), NEAR)
            cable(s, (-0.1, yy + h * 0.3, -d / 2 + 0.05), (0.12, yy - h * 0.7, -d / 2 - 0.06), 0.05, 0.007, 4, RUBBER, (0.4, 0.16, 0.12))
            continue
        s.box((0, yy, -d / 2 + 0.03), (w - 0.09, h - 0.025, 0.03), ENAMEL, s.tint(0.2, 0.55), NEAR)
        for j in range(4):
            s.tube((-0.18 + 0.12 * j, yy, -d / 2 + 0.015), (-0.18 + 0.12 * j, yy, -d / 2 - 0.012), 0.02, sides=6, mat=RUBBER, tint=s.rng.choice([(0.2, 0.2, 0.2), (0.6, 0.2, 0.15), (0.65, 0.6, 0.4)]), lods=NEAR)
    s.solid((0, high / 2, 0), (w, high, d))
    s.pop()


def generator(s, x, y, z, yaw=0.0, tint=(0.42, 0.46, 0.30), base=True):
    """Grupo electrógeno de 2,1 x 0,9 m sobre patines."""
    s.push(x, y, z, yaw)
    if base:
        s.box((0, 0.05, 0), (2.3, 0.14, 1.15), "concrete_worn", (0.8, 0.8, 0.78), BOTH, step=0.8)
    for q in (-0.34, 0.34):
        s.box((0, 0.19, q), (2.05, 0.14, 0.09), RUST, (0.55, 0.5, 0.46), BOTH, step=2)
    s.box((-0.42, 0.72, 0), (1.05, 0.72, 0.60), PAINT, [c * 0.9 for c in tint], BOTH, step=0.5)
    s.box((-0.42, 1.12, 0), (0.95, 0.10, 0.36), RUST, (0.5, 0.45, 0.4), NEAR)
    s.tube((0.12, 0.62, 0), (0.88, 0.62, 0), 0.31, sides=16, mat=PAINT, tint=tint)
    s.tube((0.88, 0.62, 0), (0.95, 0.62, 0), 0.24, sides=12, mat=RUST, lods=NEAR)
    for k in range(6):
        s.box((-0.80 + k * 0.15, 0.74, -0.31), (0.07, 0.52, 0.03), RUST, (0.45, 0.42, 0.4), NEAR, step=2)
    s.box((-0.99, 0.72, 0), (0.09, 0.78, 0.66), RUST, (0.45, 0.42, 0.4), BOTH, step=2)
    s.tube((-0.55, 1.15, 0.12), (-0.55, 1.62, 0.12), 0.05, sides=8, mat=RUST, tint=(0.6, 0.45, 0.38))
    s.tube((-0.55, 1.62, 0.12), (-0.42, 1.72, 0.12), 0.05, sides=8, mat=RUST, tint=(0.6, 0.45, 0.38), lods=NEAR)
    s.box((0.52, 1.10, 0), (0.46, 0.34, 0.26), PAINT, [c * 1.1 for c in tint], BOTH, step=2)
    for k in range(3):
        s.tube((0.38 + 0.14 * k, 1.16, -0.13), (0.38 + 0.14 * k, 1.16, -0.145), 0.045, sides=10, mat=GLASS, tint=(1, 1, 1), lods=NEAR)
    s.solid((0, 0.56, 0), (2.1, 1.12, 0.92))
    s.pop()


def barrel_fire(s, x, z, y=0.0):
    """Medio tambor agujereado con leña quemada."""
    s.tube((x, y, z), (x, y + 0.62, z), 0.29, sides=14, mat=RUST, tint=(0.62, 0.5, 0.42), caps=False)
    lathe(s, [(0.275, y + 0.02), (0.275, y + 0.62)], RUST, 14, (0.25, 0.2, 0.18), NEAR, (x, z), inside=True)
    s.tube((x, y + 0.42, z), (x, y + 0.44, z), 0.27, sides=12, mat=RUBBER, tint=(0.10, 0.09, 0.09))
    for k in range(4):
        a = k * 1.7 + x
        s.beam((x + math.cos(a) * 0.05, y + 0.42, z + math.sin(a) * 0.05), (x + math.cos(a) * 0.26, y + 0.72 + 0.05 * k, z + math.sin(a) * 0.26), 0.06, 0.06, RUBBER, (0.22, 0.20, 0.19), NEAR)
    s.solid((x, y + 0.31, z), (0.54, 0.62, 0.54))


def slabs(s, rows, mat="asphalt_cracked", thick=0.10, top=0.03, lost=0.0, solid=False, base=0.95):
    """Playón de paños: `rows` = [(x0, z0, x1, z1)…], cada uno apenas corrido y hundido."""
    for x0, z0, x1, z1 in rows:
        if s.rng.random() < lost:
            continue
        dy = s.rng.uniform(-0.012, 0.004)
        s.push((x0 + x1) / 2, top + dy, (z0 + z1) / 2, tilt=s.rng.uniform(-0.003, 0.003), roll=s.rng.uniform(-0.003, 0.003))
        s.box((0, -thick / 2 - 0.1, 0), (x1 - x0 - 0.02, thick + 0.2, z1 - z0 - 0.02), mat, s.tint(0.07, base), BOTH, step=1.3, skip=("-y",))
        s.pop()


def apron(s, cx, cz, rx, rz, mat="asphalt_cracked", y=0.03, seed=0.0, power=3.2, step=1.3, hole=None, tint=0.95, wobble=0.10, fall=0.16):
    """Suelo de asfalto (o grava) con el borde comido, en una sola malla: superelipse de `rx` x `rz` con bordes que se hunden."""
    n = max(20, round(2 * math.pi * max(rx, rz) / (step * 0.8)))
    rows = max(3, round(max(rx, rz) / step))
    edge = lambda a: (abs(math.cos(a)) ** power + abs(math.sin(a)) ** power) ** (-1 / power) * (1 + wobble * fbm((math.cos(a) * 2.3 + seed, math.sin(a) * 2.3, seed), 4))
    rad = [i / rows for i in range(1, rows)] + [0.97, 1.0]

    def fn(a, t):
        r = edge(a) * t
        p = Vector((cx + math.cos(a) * rx * r, 0, cz + math.sin(a) * rz * r))
        return (p.x, y - (fall if t == 1.0 else 0.0) + 0.008 * noise.noise((p.x * 0.4, p.z * 0.4, seed)), p.z)
    tone = lambda u, v, p: [tint * (0.86 + 0.30 * noise.noise((p.x * 0.35, p.z * 0.35, seed)))] * 3
    around = [2 * math.pi * i / n for i in range(n + 1)]
    for lods, us, vs in ((NEAR, around, rad), (FAR, around[::3] if around[::3][-1] == around[-1] else around[::3] + [around[-1]], [rad[0], 1.0])):
        skin(s, fn, us, vs, mat, tone, (0, 1, 0), lods, keep=hole)
        mid = fn(0, 0.0)
        for a0, a1 in zip(us, us[1:]):
            pts = [mid, fn(a0, vs[0]), fn(a1, vs[0])]
            s.poly(pts, (0, 1, 0), [(q[0] * UV, q[2] * UV) for q in pts], mat, tone(0, 0, Vector(mid)), lods)


# --- albañilería ---------------------------------------------------------------------------------------------------------------------------------
def masonry(s, a, b, y0, y1, holes=(), out=1, thick=0.24, seed=1.0, coat="plaster_damp", tint=(0.95, 0.92, 0.80), band=None, under="brick_red", inner=(0.86, 0.86, 0.78), bare=0.0, step=0.34, solid=True, sills=True):
    """Pared recta de `a` a `b` (x, z) revocada, con el ladrillo a la vista donde se cayó, sus huecos (desde, abajo, hasta, arriba) y
    derrames. `out` = 1 si afuera queda a la izquierda de a->b. `band` = (color, alto): zócalo pintado. `bare` = cuánto revoque perdió."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    L = (b - a).length
    d = (b - a) / L
    n = Vector((d.z, 0, -d.x)) * out
    us = grid(0, L, step, *[c for h in holes for c in (h[0], h[2])])
    vs = grid(y0 - 0.15, y1, step, *{c for h in holes for c in (h[1], h[3])}, *([band[1], band[1] + 0.004] if band else []))
    free = lambda u, v: not any(h[0] < u < h[2] and h[1] < v < h[3] for h in holes)
    face = lambda k: (lambda u, v: a + d * u + n * (thick / 2 * k) + Vector((0, v, 0)))

    def lost(u, v):
        near = min([1.0] + [max(abs(u - (h[0] + h[2]) / 2) - (h[2] - h[0]) / 2, abs(v - (h[1] + h[3]) / 2) - (h[3] - h[1]) / 2) for h in holes])
        return fbm((u * 0.55 + seed * 7.3, v * 0.7, seed * 3.1), 4) + 0.16 * max(0.0, 1 - (v - y0) / 0.7) + 0.08 * max(0.0, 1 - max(near, 0) / 0.4) - 0.30 + bare

    def tone(u, v, base=None):
        base = base or (band[0] if band and v <= band[1] + 0.001 else tint)
        k = 0.90 + 0.22 * fbm((u * 0.8, v * 0.5, seed), 3)
        low = max(0.0, 1 - (v - y0) / 0.9) * 0.32
        g = max(0.0, fbm((u * 3.2, v * 0.12, seed + 5), 3)) * 0.6
        return (base[0] * k * (1 - low) * (1 - 0.25 * g), base[1] * k * (1 - 0.8 * low) * (1 - 0.4 * g), base[2] * k * (1 - low * 1.2) * (1 - 0.55 * g))
    peeled(s, face(1), lambda u, v: n, us, vs, lost, lambda u, v: (u * UV + seed, v * UV), coat, under, tone, lambda u, v: (0.82, 0.80, 0.78), 0.022, free)
    far = sorted({0, L, *[c for h in holes for c in (h[0], h[2])]})
    high = sorted({y0 - 0.15, y1, *[c for h in holes for c in (h[1], h[3])], *([band[1], band[1] + 0.004] if band else [])})
    skin(s, face(1), far, high, coat, lambda u, v, p: tone(u, v), n, FAR, lambda u, v, p: (u * UV + seed, v * UV), free, smooth=False)
    coarse = grid(0, L, 0.9, *[c for h in holes for c in (h[0], h[2])])
    rows = grid(y0, y1, 0.8, *{c for h in holes for c in (h[1], h[3])})
    skin(s, face(-1), coarse, rows, "plaster_damp", lambda u, v, p: tone(u, v, inner), -n, NEAR, lambda u, v, p: (u * UV + seed, v * UV), free, smooth=False)
    for h in holes:
        for u, sg in ((h[0], 1), (h[2], -1)):
            s.plane(a + d * u + n * (thick / 2) + Vector((0, h[1], 0)), -n * thick, (0, h[3] - h[1], 0), "plaster_damp", (0.72, 0.71, 0.67), NEAR, normal=d * sg)
        for v, sg in ((h[1], 1), (h[3], -1)):
            if v > y0 + 0.02:
                s.plane(a + d * h[0] + n * (thick / 2) + Vector((0, v, 0)), d * (h[2] - h[0]), -n * thick, "concrete_worn", (0.72, 0.71, 0.67), NEAR, normal=(0, sg, 0))
        c = a + d * ((h[0] + h[2]) / 2) + n * (thick / 2)
        w = h[2] - h[0] + 0.3
        s.beam(c - d * w / 2 + Vector((0, h[3] + 0.08, 0)), c + d * w / 2 + Vector((0, h[3] + 0.08, 0)), 0.07, 0.16, "concrete_worn", (0.8, 0.78, 0.72))
        if sills and h[1] > y0 + 0.3:
            s.beam(c - d * w / 2 + n * 0.02 + Vector((0, h[1] - 0.04, 0)), c + d * w / 2 + n * 0.02 + Vector((0, h[1] - 0.04, 0)), 0.13, 0.08, "concrete_mossy")
    for u in (0, L):
        # Canto de la pared.
        e = a + d * u
        s.plane(e + n * (thick / 2) + Vector((0, y0 - 0.15, 0)), -n * thick, (0, y1 - y0 + 0.15, 0), "concrete_worn", (0.75, 0.73, 0.68), NEAR, normal=d * (1 if u else -1))
    s.plane(a + n * (thick / 2) + Vector((0, y1, 0)), d * L, -n * thick, "concrete_mossy", (0.8, 0.8, 0.76), BOTH, normal=(0, 1, 0), step=2.0)
    if solid:
        s.wall_boxes(a, d, L, y0 - 0.15, y1, holes, thick)
